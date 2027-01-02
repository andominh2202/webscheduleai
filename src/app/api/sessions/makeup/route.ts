import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSessionConflicts, requireAuth } from '@/lib/api-helpers';
import { handleApiError } from '@/lib/route-error';
import { parseVnDate, toVnDateString } from '@/lib/timezone';
import {
  formatIsoToVnDate,
  isValidTime24,
  parseDateToIso,
} from '@/lib/date-time-validation';

const isoDateField = z
  .string()
  .min(1, 'Chọn ngày học')
  .refine((v) => parseDateToIso(v) !== null, {
    message: 'Ngày học không hợp lệ (dd/MM/yyyy hoặc yyyy-MM-dd)',
  })
  .transform((v) => parseDateToIso(v)!);

const makeupSessionSchema = z
  .object({
    courseId: z.string().min(1, 'Chọn môn học'),
    date: isoDateField.optional(),
    dates: z.array(isoDateField).max(30, 'Tối đa 30 buổi mỗi lần thêm').optional(),
    startTime: z
      .string()
      .min(1, 'Nhập giờ bắt đầu')
      .refine((v) => isValidTime24(v), {
        message: 'Giờ bắt đầu phải đúng định dạng HH:mm',
      }),
    endTime: z
      .string()
      .min(1, 'Nhập giờ kết thúc')
      .refine((v) => isValidTime24(v), {
        message: 'Giờ kết thúc phải đúng định dạng HH:mm',
      }),
    room: z.string().optional(),
    location: z.string().optional(),
    type: z.enum(['makeup', 'moved', 'regular', 'practice']).default('makeup'),
    content: z.string().optional(),
    personalNote: z.string().optional(),
    allowConflict: z.boolean().optional().default(false),
  })
  .refine((data) => Boolean(data.date || (data.dates && data.dates.length > 0)), {
    message: 'Chọn ít nhất một ngày học',
    path: ['date'],
  });

export async function POST(req: NextRequest) {
  try {
    const userId = await requireAuth();
    const body = await req.json();
    const parsed = makeupSessionSchema.parse(body);

    if (parsed.startTime >= parsed.endTime) {
      return NextResponse.json(
        { error: 'Giờ kết thúc phải sau giờ bắt đầu' },
        { status: 400 }
      );
    }

    const course = await prisma.course.findFirst({
      where: { id: parsed.courseId, userId },
    });
    if (!course) {
      return NextResponse.json({ error: 'Môn học không tồn tại' }, { status: 404 });
    }

    const uniqueDateStrs = Array.from(
      new Set(
        (parsed.dates && parsed.dates.length > 0 ? parsed.dates : [parsed.date!]).map((d) =>
          d.trim()
        )
      )
    ).sort();

    const allConflicts = [];
    for (const dateStr of uniqueDateStrs) {
      const conflicts = await checkSessionConflicts(
        userId,
        parseVnDate(dateStr),
        parsed.startTime,
        parsed.endTime
      );
      if (conflicts.length > 0) {
        allConflicts.push(...conflicts);
      }
    }

    if (allConflicts.length > 0 && !parsed.allowConflict) {
      const firstConflict = allConflicts[0];
      const conflictDateVn = formatIsoToVnDate(toVnDateString(firstConflict.date));
      const extraCount = allConflicts.length - 1;
      const conflictDetails = allConflicts.map((c) => ({
        id: c.id,
        date: toVnDateString(c.date),
        startTime: c.startTime,
        endTime: c.endTime,
        room: c.room,
        course: {
          id: c.course.id,
          name: c.course.name,
          courseCode: c.course.courseCode,
        },
      }));

      return NextResponse.json(
        {
          error: `Trùng lịch với môn "${firstConflict.course.name}" vào ${conflictDateVn} (${firstConflict.startTime}–${firstConflict.endTime})${extraCount > 0 ? ` và ${extraCount} buổi khác` : ''}.`,
          conflicts: conflictDetails,
        },
        { status: 409 }
      );
    }

    const result = await prisma.$transaction(async (tx) => {
      const createdSessions = [];
      let skippedCount = 0;

      for (const dateStr of uniqueDateStrs) {
        const date = parseVnDate(dateStr);
        const lockKey = `makeup:${parsed.courseId}:${dateStr}:${parsed.startTime}`;
        // Use $executeRaw (not $queryRaw) because pg_advisory_xact_lock returns PostgreSQL `void`
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

        const existing = await tx.courseSession.findFirst({
          where: {
            courseId: parsed.courseId,
            date,
            startTime: parsed.startTime,
            status: { not: 'cancelled' },
          },
          include: {
            course: {
              select: { id: true, name: true, courseCode: true, color: true },
            },
          },
        });

        if (existing) {
          skippedCount += 1;
          createdSessions.push(existing);
          continue;
        }

        const created = await tx.courseSession.create({
          data: {
            courseId: parsed.courseId,
            date,
            startTime: parsed.startTime,
            endTime: parsed.endTime,
            room: parsed.room?.trim() || null,
            location: parsed.location?.trim() || null,
            type: parsed.type,
            status: 'upcoming',
            content: parsed.content?.trim() || null,
            personalNote: parsed.personalNote?.trim() || null,
          },
          include: {
            course: {
              select: { id: true, name: true, courseCode: true, color: true },
            },
          },
        });
        createdSessions.push(created);
      }

      return {
        sessions: createdSessions,
        createdCount: uniqueDateStrs.length - skippedCount,
        skippedCount,
      };
    });

    const first = result.sessions[0];
    const alreadyExists = result.createdCount === 0;

    if (alreadyExists && first) {
      const dateVn = formatIsoToVnDate(toVnDateString(first.date));
      return NextResponse.json(
        {
          error: `Buổi học môn "${course.name}" vào ${dateVn} (${parsed.startTime}–${parsed.endTime}) đã tồn tại trong lịch.`,
          alreadyExists: true,
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        ...first,
        sessions: result.sessions,
        createdCount: result.createdCount,
        skippedCount: result.skippedCount,
        conflicts: allConflicts,
        alreadyExists,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error, 'Không thể tạo buổi học');
  }
}

