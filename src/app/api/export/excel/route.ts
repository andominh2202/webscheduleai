import { NextRequest, NextResponse } from 'next/server';
import writeXlsxFile, { type Row } from 'write-excel-file/node';
import Papa from 'papaparse';
import { prisma } from '@/lib/prisma';
import { getActiveSemester, requireAuth } from '@/lib/api-helpers';
import { handleApiError } from '@/lib/route-error';
import { toVnDateString } from '@/lib/timezone';
import { getDayName } from '@/lib/utils';

const EXCEL_HEADERS = [
  'Tên môn học',
  'Mã học phần',
  'Giảng viên',
  'Số tín chỉ',
  'Thứ',
  'Tên thứ',
  'Giờ bắt đầu',
  'Giờ kết thúc',
  'Tiết bắt đầu',
  'Số tiết',
  'Phòng học',
  'Địa điểm',
  'Từ ngày',
  'Đến ngày',
  'Loại tuần',
  'Màu sắc',
] as const;

export async function GET(req: NextRequest) {
  try {
    const userId = await requireAuth();
    const { searchParams } = new URL(req.url);
    const formatType = searchParams.get('format') || 'xlsx';
    const semesterIdParam = searchParams.get('semesterId');

    let semesterId: string | undefined;
    if (semesterIdParam && semesterIdParam !== 'all') {
      semesterId = semesterIdParam;
    } else if (!semesterIdParam) {
      const active = await getActiveSemester(userId);
      if (active) semesterId = active.id;
    }

    const schedules = await prisma.schedule.findMany({
      where: {
        course: {
          userId,
          ...(semesterId ? { semesterId } : {}),
        },
      },
      include: {
        course: true,
      },
      orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
    });

    const rows = schedules.map((s) => ({
      'Tên môn học': s.course.name,
      'Mã học phần': s.course.courseCode,
      'Giảng viên': s.course.instructor || '',
      'Số tín chỉ': s.course.credits ?? '',
      'Thứ': s.dayOfWeek,
      'Tên thứ': getDayName(s.dayOfWeek),
      'Giờ bắt đầu': s.startTime,
      'Giờ kết thúc': s.endTime,
      'Tiết bắt đầu': s.startPeriod ?? '',
      'Số tiết': s.numPeriods ?? '',
      'Phòng học': s.room || '',
      'Địa điểm': s.location || '',
      'Từ ngày': toVnDateString(s.startDate),
      'Đến ngày': toVnDateString(s.endDate),
      'Loại tuần': s.weekType,
      'Màu sắc': s.course.color,
    }));

    if (formatType === 'csv') {
      const csv = '\uFEFF' + Papa.unparse(rows);
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="thoikhoabieu.csv"',
          'Cache-Control': 'private, no-store',
        },
      });
    }

    const sheetData: Row[] = [
      EXCEL_HEADERS.map((header) => header),
      ...schedules.map((s): Row => [
        s.course.name,
        s.course.courseCode,
        s.course.instructor || '',
        s.course.credits ?? null,
        s.dayOfWeek,
        getDayName(s.dayOfWeek),
        s.startTime,
        s.endTime,
        s.startPeriod ?? null,
        s.numPeriods ?? null,
        s.room || '',
        s.location || '',
        toVnDateString(s.startDate),
        toVnDateString(s.endDate),
        s.weekType,
        s.course.color,
      ]),
    ];

    const buffer = await writeXlsxFile(sheetData, {
      sheet: 'ThoiKhoaBieu',
    }).toBuffer();

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="thoikhoabieu.xlsx"',
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return handleApiError(error, 'Không thể xuất thời khóa biểu');
  }
}
