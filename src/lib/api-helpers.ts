import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { getCachedUserAuth } from '@/lib/auth-cache';
import { prisma } from '@/lib/prisma';
import {
  addVnDays,
  getVnDayOfWeek,
  parseVnDate,
  toVnDateString,
} from '@/lib/timezone';
import { computeHolidayAwareSessionPlan } from '@/lib/vn-holidays';

export class AuthError extends Error {
  constructor(message = 'Unauthorized') {
    super(message);
    this.name = 'AuthError';
  }
}

export async function getAuthUserId(): Promise<string | null> {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;

  const state = await getCachedUserAuth(userId);
  return state.exists ? userId : null;
}

export async function requireAuth(): Promise<string> {
  const userId = await getAuthUserId();
  if (!userId) {
    throw new AuthError('Unauthorized');
  }
  return userId;
}

export async function getActiveSemester(userId: string, tx?: Prisma.TransactionClient) {
  const db = tx ?? prisma;
  let semester = await db.semester.findFirst({
    where: { userId, isActive: true },
  });

  if (!semester) {
    semester = await db.semester.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  return semester;
}

function getWeekNumberFromStart(date: Date, startDate: Date): number {
  const d1 = parseVnDate(toVnDateString(startDate));
  const d2 = parseVnDate(toVnDateString(date));
  const diffDays = Math.round((d2.getTime() - d1.getTime()) / 86400000);
  return Math.floor(diffDays / 7) + 1;
}

function hasSessionUserData(sess: {
  content: string | null;
  personalNote: string | null;
  _count: { checklist: number; resources: number; assignments: number };
}) {
  return Boolean(
    sess.content?.trim() ||
      sess.personalNote?.trim() ||
      sess._count.checklist > 0 ||
      sess._count.resources > 0 ||
      sess._count.assignments > 0
  );
}

/**
 * Sinh các buổi học (CourseSession) cho lịch lặp (Schedule) theo múi giờ Asia/Ho_Chi_Minh.
 * - Khóa PostgreSQL Advisory Lock trước mọi thao tác đọc/tính toán để loại trừ race condition.
 * - Không tạo bản ghi trùng ngày cho cùng một schedule.
 * - Bảo toàn ghi chú, checklist, tài liệu, bài tập và trạng thái của các buổi đã có.
 * - Không xóa bản ghi nào nếu cả hai session trùng đều chứa dữ liệu người dùng.
 * - Hỗ trợ truyền Prisma TransactionClient để hoạt động nguyên tử trong transaction import.
 */
let holidayTableReadyPromise: Promise<void> | null = null;

/**
 * Đảm bảo bảng "Holiday" đã tồn tại trên PostgreSQL (idempotent, chỉ chạy 1 lần mỗi process).
 * Tránh lỗi P2021 làm hỏng transaction import/schedule nếu DB chưa chạy migration thủ công.
 */
export async function ensureHolidayTable(): Promise<void> {
  if (!holidayTableReadyPromise) {
    holidayTableReadyPromise = (async () => {
      await prisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "Holiday" (
          "id" TEXT NOT NULL,
          "name" TEXT NOT NULL,
          "startDate" TIMESTAMP(3) NOT NULL,
          "endDate" TIMESTAMP(3) NOT NULL,
          "type" TEXT NOT NULL DEFAULT 'CUSTOM',
          "isActive" BOOLEAN NOT NULL DEFAULT true,
          "autoShift" BOOLEAN NOT NULL DEFAULT true,
          "systemKey" TEXT,
          "userId" TEXT NOT NULL,
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "Holiday_pkey" PRIMARY KEY ("id")
        );
      `);
      await prisma.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS "Holiday_userId_systemKey_key" ON "Holiday"("userId", "systemKey");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "Holiday_userId_idx" ON "Holiday"("userId");`
      );
      await prisma.$executeRawUnsafe(
        `CREATE INDEX IF NOT EXISTS "Holiday_startDate_endDate_idx" ON "Holiday"("startDate", "endDate");`
      );
      await prisma.$executeRawUnsafe(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'Holiday_userId_fkey'
          ) THEN
            ALTER TABLE "Holiday"
            ADD CONSTRAINT "Holiday_userId_fkey"
            FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
          END IF;
        END $$;
      `);
    })().catch((err) => {
      holidayTableReadyPromise = null;
      throw err;
    });
  }
  await holidayTableReadyPromise;
}

export async function generateSessions(scheduleId: string, tx?: Prisma.TransactionClient): Promise<number> {
  await ensureHolidayTable();

  const runGeneration = async (client: Prisma.TransactionClient): Promise<number> => {
    // 1. LẤY ADVISORY LOCK ĐẦU TIÊN: Tuần tự hóa các yêu cầu tạo/sửa đồng thời trước khi đọc
    await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`schedule:${scheduleId}`}))`;

    // 2. ĐỌC DỮ LIỆU BÊN TRONG TRANSACTION ĐÃ CÓ KHÓA
    const schedule = await client.schedule.findUnique({
      where: { id: scheduleId },
      include: { course: true },
    });

    if (!schedule) return 0;

    // Đọc danh sách ngày nghỉ lễ / kỳ nghỉ Tết đang bật của người dùng
    const activeHolidays = await client.holiday.findMany({
      where: {
        userId: schedule.course.userId,
        isActive: true,
      },
      select: {
        id: true,
        name: true,
        startDate: true,
        endDate: true,
        type: true,
        isActive: true,
        autoShift: true,
      },
    });

    const plan = computeHolidayAwareSessionPlan({
      startDate: schedule.startDate,
      endDate: schedule.endDate,
      dayOfWeek: schedule.dayOfWeek,
      weekType: schedule.weekType,
      holidays: activeHolidays,
    });

    const holidayDateKeys = new Set(plan.holidayDates.map((d) => toVnDateString(d)));
    const targetDates: Date[] = [...plan.regularDates, ...plan.holidayDates];

    // 3. ĐỌC EXISTING SESSIONS TRONG TRANSACTION ĐÃ KHÓA
    const existingSessions = await client.courseSession.findMany({
      where: { scheduleId },
      include: {
        _count: {
          select: { checklist: true, resources: true, assignments: true },
        },
      },
    });

    // 4. TÍNH TOÁN DEDUPLICATION VÀ CÁC MẢNG THAY ĐỔI
    const existingByDate = new Map<string, (typeof existingSessions)[number]>();
    const duplicateIdsToDelete: string[] = [];

    for (const sess of existingSessions) {
      const key = toVnDateString(sess.date);
      if (existingByDate.has(key)) {
        const existing = existingByDate.get(key)!;
        const existingHasData = hasSessionUserData(existing);
        const sessHasData = hasSessionUserData(sess);

        if (!existingHasData && sessHasData) {
          duplicateIdsToDelete.push(existing.id);
          existingByDate.set(key, sess);
        } else if (existingHasData && !sessHasData) {
          duplicateIdsToDelete.push(sess.id);
        } else if (!existingHasData && !sessHasData) {
          duplicateIdsToDelete.push(sess.id);
        }
        // NẾU CẢ HAI ĐỀU CÓ DỮ LIỆU NGƯỜI DÙNG:
        // Tuyệt đối không xóa bất kỳ session nào, giữ nguyên cả hai để bảo vệ ghi chú/checklist!
      } else {
        existingByDate.set(key, sess);
      }
    }

    const todayKey = toVnDateString(new Date());
    const toCreate: {
      date: Date;
      startTime: string;
      endTime: string;
      room: string | null;
      location: string | null;
      courseId: string;
      scheduleId: string;
      type: string;
      status: string;
    }[] = [];

    const toUpdateIds: string[] = [];
    const toMarkHolidayIds: string[] = [];
    const toRestoreUpcomingIds: string[] = [];
    const toRestoreCompletedIds: string[] = [];

    for (const targetDate of targetDates) {
      const key = toVnDateString(targetDate);
      const isHolidayDate = holidayDateKeys.has(key);
      const existing = existingByDate.get(key);
      if (existing) {
        if (existing.type === 'regular') {
          if (isHolidayDate) {
            toMarkHolidayIds.push(existing.id);
          } else if (existing.status === 'holiday') {
            if (key < todayKey) {
              toRestoreCompletedIds.push(existing.id);
            } else {
              toRestoreUpcomingIds.push(existing.id);
            }
          } else {
            toUpdateIds.push(existing.id);
          }
        }
        existingByDate.delete(key);
      } else {
        toCreate.push({
          date: targetDate,
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          room: schedule.room,
          location: schedule.location,
          courseId: schedule.courseId,
          scheduleId: schedule.id,
          type: 'regular',
          status: isHolidayDate ? 'holiday' : key < todayKey ? 'completed' : 'upcoming',
        });
      }
    }

    const idsToDelete = [...duplicateIdsToDelete];
    const idsToDetach: string[] = [];

    for (const sess of Array.from(existingByDate.values())) {
      if (
        sess.type === 'regular' &&
        !hasSessionUserData(sess) &&
        (sess.status === 'upcoming' || sess.status === 'holiday')
      ) {
        idsToDelete.push(sess.id);
      } else {
        idsToDetach.push(sess.id);
      }
    }

    // 5. THỰC THI GHI VÀO DB BÊN TRONG TRANSACTION
    if (idsToDelete.length > 0) {
      await client.courseSession.deleteMany({
        where: { id: { in: idsToDelete } },
      });
    }
    if (idsToDetach.length > 0) {
      await client.courseSession.updateMany({
        where: { id: { in: idsToDetach } },
        data: { scheduleId: null },
      });
    }
    if (toUpdateIds.length > 0) {
      await client.courseSession.updateMany({
        where: { id: { in: toUpdateIds } },
        data: {
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          room: schedule.room,
          location: schedule.location,
        },
      });
    }
    if (toMarkHolidayIds.length > 0) {
      await client.courseSession.updateMany({
        where: { id: { in: toMarkHolidayIds } },
        data: {
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          room: schedule.room,
          location: schedule.location,
          status: 'holiday',
        },
      });
    }
    if (toRestoreUpcomingIds.length > 0) {
      await client.courseSession.updateMany({
        where: { id: { in: toRestoreUpcomingIds } },
        data: {
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          room: schedule.room,
          location: schedule.location,
          status: 'upcoming',
        },
      });
    }
    if (toRestoreCompletedIds.length > 0) {
      await client.courseSession.updateMany({
        where: { id: { in: toRestoreCompletedIds } },
        data: {
          startTime: schedule.startTime,
          endTime: schedule.endTime,
          room: schedule.room,
          location: schedule.location,
          status: 'completed',
        },
      });
    }
    if (toCreate.length > 0) {
      await client.courseSession.createMany({
        data: toCreate,
      });
    }

    return plan.regularDates.length;
  };

  if (tx) {
    return await runGeneration(tx);
  } else {
    return await prisma.$transaction(runGeneration);
  }
}

/**
 * Đồng bộ lại toàn bộ lịch học lặp lại của người dùng khi có thay đổi ngày nghỉ lễ / kỳ nghỉ Tết.
 */
export async function recalculateUserSchedulesForHolidays(userId: string): Promise<number> {
  const schedules = await prisma.schedule.findMany({
    where: {
      course: { userId },
    },
    select: { id: true },
  });

  for (const s of schedules) {
    await generateSessions(s.id);
  }

  return schedules.length;
}

export function timeOverlaps(
  start1: string,
  end1: string,
  start2: string,
  end2: string
): boolean {
  const toMinutes = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return 0;
    return h * 60 + m;
  };

  const s1 = toMinutes(start1);
  const e1 = toMinutes(end1);
  const s2 = toMinutes(start2);
  const e2 = toMinutes(end2);

  return s1 < e2 && s2 < e1;
}

export function weekTypesOverlap(type1: string, type2: string): boolean {
  if (type1 === 'all' || type2 === 'all') return true;
  return type1 === type2;
}

export function dateRangesOverlap(s1: Date, e1: Date, s2: Date, e2: Date): boolean {
  return s1.getTime() <= e2.getTime() && s2.getTime() <= e1.getTime();
}

export interface ConflictCheckOptions {
  userId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  startDate?: Date;
  endDate?: Date;
  weekType?: string;
  excludeScheduleId?: string;
}

export async function checkScheduleConflicts(
  userIdOrOpts: string | ConflictCheckOptions,
  dayOfWeekArg?: number,
  startTimeArg?: string,
  endTimeArg?: string,
  excludeScheduleIdArg?: string,
  tx?: Prisma.TransactionClient
) {
  const opts: ConflictCheckOptions =
    typeof userIdOrOpts === 'string'
      ? {
          userId: userIdOrOpts,
          dayOfWeek: dayOfWeekArg!,
          startTime: startTimeArg!,
          endTime: endTimeArg!,
          excludeScheduleId: excludeScheduleIdArg,
        }
      : userIdOrOpts;

  const db = tx ?? prisma;
  const existingSchedules = await db.schedule.findMany({
    where: {
      course: { userId: opts.userId },
      dayOfWeek: opts.dayOfWeek,
      ...(opts.excludeScheduleId ? { id: { not: opts.excludeScheduleId } } : {}),
    },
    include: { course: true },
  });

  return existingSchedules.filter((s) => {
    if (!timeOverlaps(opts.startTime, opts.endTime, s.startTime, s.endTime)) {
      return false;
    }
    if (opts.weekType && !weekTypesOverlap(opts.weekType, s.weekType)) {
      return false;
    }
    if (opts.startDate && opts.endDate) {
      const sStart = parseVnDate(s.startDate);
      const sEnd = parseVnDate(s.endDate);
      if (!dateRangesOverlap(opts.startDate, opts.endDate, sStart, sEnd)) {
        return false;
      }
    }
    return true;
  });
}

export async function checkSessionConflicts(
  userId: string,
  date: Date,
  startTime: string,
  endTime: string,
  excludeSessionId?: string
) {
  const dateKey = toVnDateString(date);
  const startBound = new Date(`${dateKey}T00:00:00.000+07:00`);
  const endBound = new Date(`${dateKey}T23:59:59.999+07:00`);

  const sameDaySessions = await prisma.courseSession.findMany({
    where: {
      course: { userId },
      status: { notIn: ['cancelled', 'holiday'] },
      date: { gte: startBound, lte: endBound },
      ...(excludeSessionId ? { id: { not: excludeSessionId } } : {}),
    },
    include: { course: true },
  });

  return sameDaySessions.filter((s) =>
    timeOverlaps(startTime, endTime, s.startTime, s.endTime)
  );
}
