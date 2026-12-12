import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { recalculateUserSchedulesForHolidays, requireAuth } from '@/lib/api-helpers';
import { handleApiError } from '@/lib/route-error';
import { isValidDateRange, parseDateToIso } from '@/lib/date-time-validation';
import { parseVnDate, toVnDateString } from '@/lib/timezone';

const holidayPatchSchema = z.object({
  name: z.string().trim().min(1, 'Tên kỳ nghỉ không được trống').max(120).optional(),
  startDate: z
    .string()
    .refine((v) => parseDateToIso(v) !== null, { message: 'Ngày bắt đầu không hợp lệ' })
    .transform((v) => parseDateToIso(v)!)
    .optional(),
  endDate: z
    .string()
    .refine((v) => parseDateToIso(v) !== null, { message: 'Ngày kết thúc không hợp lệ' })
    .transform((v) => parseDateToIso(v)!)
    .optional(),
  type: z.enum(['NATIONAL', 'TET', 'CUSTOM']).optional(),
  isActive: z.boolean().optional(),
  autoShift: z.boolean().optional(),
  applyToSchedules: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await requireAuth();
    const { id } = await context.params;
    const body = await req.json();
    const parsed = holidayPatchSchema.parse(body);

    const existing = await prisma.holiday.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Không tìm thấy ngày nghỉ' }, { status: 404 });
    }

    const nextStartStr = parsed.startDate ?? toVnDateString(existing.startDate);
    const nextEndStr = parsed.endDate ?? toVnDateString(existing.endDate);
    if (!isValidDateRange(nextStartStr, nextEndStr)) {
      return NextResponse.json(
        { error: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu' },
        { status: 400 }
      );
    }

    const updated = await prisma.holiday.update({
      where: { id },
      data: {
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.startDate !== undefined ? { startDate: parseVnDate(parsed.startDate) } : {}),
        ...(parsed.endDate !== undefined ? { endDate: parseVnDate(parsed.endDate) } : {}),
        ...(parsed.type !== undefined ? { type: parsed.type } : {}),
        ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
        ...(parsed.autoShift !== undefined ? { autoShift: parsed.autoShift } : {}),
      },
    });

    const applyToSchedules = parsed.applyToSchedules !== false;
    const recalculatedSchedules = applyToSchedules
      ? await recalculateUserSchedulesForHolidays(userId)
      : 0;

    return NextResponse.json({
      holiday: updated,
      recalculatedSchedules,
    });
  } catch (error) {
    return handleApiError(error, 'Không thể cập nhật ngày nghỉ');
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await requireAuth();
    const { id } = await context.params;

    const existing = await prisma.holiday.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Không tìm thấy ngày nghỉ' }, { status: 404 });
    }

    await prisma.holiday.delete({ where: { id } });
    const recalculatedSchedules = await recalculateUserSchedulesForHolidays(userId);

    return NextResponse.json({
      deleted: true,
      recalculatedSchedules,
    });
  } catch (error) {
    return handleApiError(error, 'Không thể xóa ngày nghỉ');
  }
}
