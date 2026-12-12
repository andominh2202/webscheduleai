import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import {
  ensureHolidayTable,
  recalculateUserSchedulesForHolidays,
  requireAuth,
} from '@/lib/api-helpers';
import { handleApiError } from '@/lib/route-error';
import { parseVnDate, toVnDateString } from '@/lib/timezone';
import { holidaySchema } from '@/lib/validations';
import {
  getNationalHolidaysForYear,
  getSuggestedTetBreakForYear,
  type NationalDayAdjacent,
} from '@/lib/vn-holidays';

const syncNationalSchema = z.object({
  action: z.literal('sync-national'),
  year: z.number().int().min(2000).max(2100),
  enable: z.boolean().default(true),
  nationalDayAdjacent: z.enum(['none', 'before', 'after']).default('none'),
  applyToSchedules: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  try {
    const userId = await requireAuth();
    await ensureHolidayTable();
    const { searchParams } = new URL(req.url);
    const yearParam = Number(searchParams.get('year'));
    const currentYear = Number(toVnDateString(new Date()).slice(0, 4));
    const targetYear =
      Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100
        ? yearParam
        : currentYear;

    const holidays = await prisma.holiday.findMany({
      where: { userId },
      orderBy: [{ startDate: 'asc' }, { name: 'asc' }],
    });

    const nationalTemplates = getNationalHolidaysForYear(targetYear);
    const tetSuggestion = getSuggestedTetBreakForYear(targetYear);

    return NextResponse.json({
      holidays,
      year: targetYear,
      nationalTemplates,
      tetSuggestion,
    });
  } catch (error) {
    return handleApiError(error, 'Không thể tải danh sách ngày nghỉ lễ');
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await requireAuth();
    await ensureHolidayTable();
    const body = await req.json();

    // Branch 1: Đồng bộ / bật tắt danh sách ngày lễ quốc gia Việt Nam theo năm
    if (body && body.action === 'sync-national') {
      const parsed = syncNationalSchema.parse(body);
      const templates = getNationalHolidaysForYear(parsed.year, {
        nationalDayAdjacent: parsed.nationalDayAdjacent as NationalDayAdjacent,
      });

      const synced = await prisma.$transaction(
        templates.map((tpl) =>
          prisma.holiday.upsert({
            where: {
              userId_systemKey: {
                userId,
                systemKey: tpl.systemKey,
              },
            },
            create: {
              userId,
              systemKey: tpl.systemKey,
              name: tpl.name,
              startDate: parseVnDate(tpl.startDate),
              endDate: parseVnDate(tpl.endDate),
              type: tpl.type,
              isActive: parsed.enable,
              autoShift: true,
            },
            update: {
              name: tpl.name,
              startDate: parseVnDate(tpl.startDate),
              endDate: parseVnDate(tpl.endDate),
              isActive: parsed.enable,
            },
          })
        )
      );

      const recalculatedSchedules = parsed.applyToSchedules
        ? await recalculateUserSchedulesForHolidays(userId)
        : 0;

      return NextResponse.json(
        {
          holidays: synced,
          recalculatedSchedules,
        },
        { status: 200 }
      );
    }

    // Branch 2: Tạo mới kỳ nghỉ Tết / ngày nghỉ tùy chỉnh / ngày nghỉ bù
    const parsed = holidaySchema.parse(body);
    const applyToSchedules = body?.applyToSchedules !== false;

    const created = await prisma.holiday.create({
      data: {
        userId,
        name: parsed.name,
        startDate: parseVnDate(parsed.startDate),
        endDate: parseVnDate(parsed.endDate),
        type: parsed.type,
        isActive: parsed.isActive,
        autoShift: parsed.autoShift,
      },
    });

    const recalculatedSchedules = applyToSchedules
      ? await recalculateUserSchedulesForHolidays(userId)
      : 0;

    return NextResponse.json(
      {
        holiday: created,
        recalculatedSchedules,
      },
      { status: 201 }
    );
  } catch (error) {
    return handleApiError(error, 'Không thể lưu ngày nghỉ lễ');
  }
}
