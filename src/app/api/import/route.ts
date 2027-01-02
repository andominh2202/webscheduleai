import { NextRequest, NextResponse } from 'next/server';
import { readSheet } from 'read-excel-file/node';
import Papa from 'papaparse';
import { prisma } from '@/lib/prisma';
import {
  dateRangesOverlap,
  ensureHolidayTable,
  generateSessions,
  getActiveSemester,
  requireAuth,
  timeOverlaps,
  weekTypesOverlap,
} from '@/lib/api-helpers';
import { handleApiError } from '@/lib/route-error';
import { parseVnDate, toVnDateString } from '@/lib/timezone';
import { COURSE_COLORS } from '@/lib/utils';
import {
  deriveCourseCode,
  makeCourseMatchKey,
  parseImportedDate,
  parseImportedDay,
  parseImportedTime,
} from '@/lib/schedule-import';

interface RawRow {
  [key: string]: unknown;
}

class ImportValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportValidationError';
  }
}

function getField(row: RawRow, keys: string[]): string {
  for (const k of keys) {
    const val = row[k];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function parseOptionalPositiveInt(value: string): number | null {
  if (!value) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.trunc(num);
}

const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
const MAX_IMPORT_ROWS = 2000;

function formatExcelCell(value: unknown): unknown {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, '0');
    const day = String(value.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return value;
}

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const userId = await requireAuth();
    const contentType = (req.headers.get('content-type') || '').toLowerCase();
    const isJsonImport = contentType.includes('application/json');

    let semesterIdInput = '';
    let rows: RawRow[] = [];

    if (isJsonImport) {
      let body: { rows?: unknown; semesterId?: unknown } | null = null;
      try {
        body = (await req.json()) as { rows?: unknown; semesterId?: unknown };
      } catch {
        throw new ImportValidationError('Dữ liệu thời khóa biểu gửi lên không đúng định dạng JSON.');
      }
      semesterIdInput = typeof body?.semesterId === 'string' ? body.semesterId : '';
      if (Array.isArray(body?.rows)) {
        rows = body.rows.filter(
          (item): item is RawRow => Boolean(item) && typeof item === 'object' && !Array.isArray(item)
        );
      }
      if (rows.length === 0) {
        throw new ImportValidationError('Không có dòng lịch học nào để lưu.');
      }
      if (rows.length > MAX_IMPORT_ROWS) {
        throw new ImportValidationError(
          `Số dòng nhập vượt quá giới hạn cho phép (${MAX_IMPORT_ROWS} dòng).`
        );
      }
    } else {
      const formData = await req.formData();
      const file = formData.get('file') as File | null;
      semesterIdInput = (formData.get('semesterId') as string | null) || '';

      if (!file) {
        throw new ImportValidationError('Vui lòng chọn file Excel hoặc CSV');
      }
      if (file.size === 0 || file.size > MAX_IMPORT_FILE_BYTES) {
        throw new ImportValidationError('Kích thước tệp vượt quá giới hạn 5 MB.');
      }

      const fileName = file.name.toLowerCase();
      if (fileName.endsWith('.xls')) {
        throw new ImportValidationError(
          'Định dạng .xls cũ không còn được hỗ trợ vì lý do bảo mật. Vui lòng lưu tệp thành .xlsx hoặc .csv rồi nhập lại.'
        );
      }
      const arrayBuffer = await file.arrayBuffer();

      try {
        if (fileName.endsWith('.csv')) {
          const text = new TextDecoder('utf-8').decode(arrayBuffer).replace(/^\uFEFF/, '');
          const parsed = Papa.parse<RawRow>(text, {
            header: true,
            skipEmptyLines: true,
            transformHeader: (h) => h.replace(/^\uFEFF/, '').trim(),
          });
          rows = parsed.data;
        } else {
          const rowsMatrix = await readSheet(Buffer.from(arrayBuffer));
          if (rowsMatrix.length > 1) {
            const headers = rowsMatrix[0].map((cell) => String(cell ?? '').trim());
            rows = rowsMatrix
              .slice(1)
              .filter((row) =>
                row.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '')
              )
              .map((row) => {
                const record: RawRow = {};
                for (let i = 0; i < headers.length; i += 1) {
                  const header = headers[i];
                  if (header) {
                    record[header] = formatExcelCell(row[i]);
                  }
                }
                return record;
              });
          }
        }
      } catch (err) {
        if (err instanceof ImportValidationError) throw err;
        throw new ImportValidationError('Không thể đọc file Excel/CSV. Kiểm tra lại định dạng tệp.');
      }

      if (rows.length === 0) {
        throw new ImportValidationError('File không có dữ liệu hợp lệ');
      }
      if (rows.length > MAX_IMPORT_ROWS) {
        throw new ImportValidationError(
          `Số dòng trong tệp vượt quá giới hạn cho phép (${MAX_IMPORT_ROWS} dòng).`
        );
      }
    }

    // Validate every imported row before any database write.
    // Refuse malformed dates/times/weekday rather than silently creating incorrect sessions.
    const preparedRows = rows.map((row, index) => {
      const displayRow = isJsonImport ? index + 1 : index + 2;
      const name = getField(row, ['Tên môn học', 'Ten mon hoc', 'name', 'CourseName']);
      const rawCourseCode = getField(row, ['Mã học phần', 'Ma hoc phan', 'courseCode', 'Code']);
      if (!name) {
        throw new ImportValidationError(`Dòng ${displayRow}: Thiếu tên môn học.`);
      }
      const courseCode = rawCourseCode || (isJsonImport ? deriveCourseCode(name, index) : '');
      if (!courseCode) {
        throw new ImportValidationError(`Dòng ${displayRow}: Thiếu tên môn hoặc mã học phần.`);
      }
      const dayRaw = getField(row, ['Thứ', 'Thu', 'dayOfWeek', 'Tên thứ']);
      const day = parseImportedDay(dayRaw);
      if (day === null) {
        throw new ImportValidationError(
          `Dòng ${displayRow}: Thứ học không hợp lệ (${dayRaw}). Dùng Thứ 2–Thứ 7, CN hoặc số nội bộ 0–6.`
        );
      }
      const startTime = parseImportedTime(getField(row, ['Giờ bắt đầu', 'Gio bat dau', 'startTime']));
      const endTime = parseImportedTime(getField(row, ['Giờ kết thúc', 'Gio ket thuc', 'endTime']));
      if (!startTime || !endTime || startTime >= endTime) {
        throw new ImportValidationError(
          `Dòng ${displayRow}: Giờ học không hợp lệ, dùng HH:mm và giờ kết thúc sau giờ bắt đầu.`
        );
      }
      const startRaw = getField(row, ['Từ ngày', 'Tu ngay', 'startDate']);
      const endRaw = getField(row, ['Đến ngày', 'Den ngay', 'endDate']);
      const from = startRaw ? parseImportedDate(startRaw) : null;
      const to = endRaw ? parseImportedDate(endRaw) : null;
      if ((startRaw && !from) || (endRaw && !to) || (from && to && from > to)) {
        throw new ImportValidationError(
          `Dòng ${displayRow}: Ngày không hợp lệ. Dùng DD/MM/YYYY hoặc YYYY-MM-DD.`
        );
      }
      return { row, displayRow, name, courseCode, day, startTime, endTime, from, to };
    });

    await ensureHolidayTable();

    // Toàn bộ quá trình ghi CSDL được bọc trong một Transaction duy nhất:
    // Đảm bảo tính nguyên tử (Atomicity) - nếu có lỗi ở bất kỳ dòng nào, toàn bộ sẽ được rollback sạch sẽ.
    const importResult = await prisma.$transaction(
      async (tx) => {
        let semester = semesterIdInput
          ? await tx.semester.findFirst({ where: { id: semesterIdInput, userId } })
          : await getActiveSemester(userId, tx);

        if (!semester) {
          const now = new Date();
          const end = new Date(now.getTime() + 120 * 86400000);
          semester = await tx.semester.create({
            data: {
              name: 'Học kỳ mặc định',
              startDate: parseVnDate(now),
              endDate: parseVnDate(end),
              isActive: true,
              userId,
            },
          });
        }

        let createdCourses = 0;
        let createdSchedules = 0;
        let createdSessions = 0;
        const warnings: string[] = [];

        const existingCourses = await tx.course.findMany({
          where: { userId, semesterId: semester.id },
        });
        const courseByKey = new Map(
          existingCourses.map((c) => [makeCourseMatchKey(c.courseCode, c.name), c])
        );

        const existingSchedules = await tx.schedule.findMany({
          where: { course: { userId } },
          include: { course: true },
        });

        for (const prepared of preparedRows) {
          const { row, displayRow, name, courseCode, day, startTime, endTime, from, to } = prepared;

          const instructor = getField(row, ['Giảng viên', 'Giang vien', 'instructor']);
          const credits = parseOptionalPositiveInt(getField(row, ['Số tín chỉ', 'So tin chi', 'credits']));
          const colorRaw = getField(row, ['Màu sắc', 'Mau sac', 'color']);
          const startPeriod = parseOptionalPositiveInt(
            getField(row, ['Tiết bắt đầu', 'Tiet bat dau', 'startPeriod'])
          );
          const numPeriods = parseOptionalPositiveInt(getField(row, ['Số tiết', 'So tiet', 'numPeriods']));
          const room = getField(row, ['Phòng học', 'Phong hoc', 'room']);
          const location = getField(row, ['Địa điểm', 'Dia diem', 'location']);
          const weekTypeRaw = getField(row, ['Loại tuần', 'Loai tuan', 'weekType']) || 'all';

          const courseKey = makeCourseMatchKey(courseCode, name);
          let course = courseByKey.get(courseKey);
          if (!course) {
            const color = colorRaw || COURSE_COLORS[createdCourses % COURSE_COLORS.length];
            course = await tx.course.create({
              data: {
                name,
                courseCode,
                instructor: instructor || null,
                credits,
                color,
                semesterId: semester.id,
                userId,
              },
            });
            courseByKey.set(courseKey, course);
            createdCourses++;
          }

          const dayOfWeek = day;
          const startDate = from ? parseVnDate(from) : parseVnDate(semester.startDate);
          const endDate = to ? parseVnDate(to) : parseVnDate(semester.endDate);
          if (startDate > endDate) {
            throw new ImportValidationError(
              `Dòng ${displayRow} (${name}): Khoảng ngày học vượt ngoài ngày kết thúc học kỳ.`
            );
          }
          const weekType = ['all', 'even', 'odd'].includes(weekTypeRaw) ? weekTypeRaw : 'all';
          const startDateKey = toVnDateString(startDate);
          const endDateKey = toVnDateString(endDate);

          // Kiểm tra trùng lặp lịch lặp trong cùng transaction (DB + các dòng trước đó)
          const duplicate = existingSchedules.find(
            (s) =>
              s.courseId === course.id &&
              s.dayOfWeek === dayOfWeek &&
              s.startTime === startTime &&
              s.endTime === endTime &&
              toVnDateString(s.startDate) === startDateKey &&
              toVnDateString(s.endDate) === endDateKey &&
              s.weekType === weekType &&
              (s.room || null) === (room || null) &&
              (s.location || null) === (location || null)
          );
          if (duplicate) {
            warnings.push(`Dòng ${displayRow} (${name}): Lịch đã tồn tại, đã bỏ qua để tránh trùng.`);
            continue;
          }

          const conflict = existingSchedules.find(
            (s) =>
              s.dayOfWeek === dayOfWeek &&
              timeOverlaps(startTime, endTime, s.startTime, s.endTime) &&
              weekTypesOverlap(weekType, s.weekType) &&
              dateRangesOverlap(startDate, endDate, parseVnDate(s.startDate), parseVnDate(s.endDate))
          );
          if (conflict) {
            warnings.push(
              `Dòng ${displayRow} (${name}): Trùng giờ với "${conflict.course.name}".`
            );
          }

          const schedule = await tx.schedule.create({
            data: {
              courseId: course.id,
              dayOfWeek,
              startTime,
              endTime,
              startPeriod,
              numPeriods,
              room: room || null,
              location: location || null,
              startDate,
              endDate,
              weekType,
            },
          });
          existingSchedules.push({ ...schedule, course });
          createdSchedules++;

          const count = await generateSessions(schedule.id, tx);
          if (count) createdSessions += count;
        }

        return {
          createdCourses,
          createdSchedules,
          createdSessions,
          warnings,
        };
      },
      {
        maxWait: 10000,
        timeout: 45000,
      }
    );

    return NextResponse.json({
      success: true,
      ...importResult,
    });
  } catch (error) {
    if (error instanceof ImportValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return handleApiError(error, 'Không thể nhập file thời khóa biểu');
  }
}

