import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { hashPassword, verifyPassword } from '@/lib/password';
import { invalidateUserAuthCache } from '@/lib/auth-cache';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-helpers';
import { handleApiError } from '@/lib/route-error';

const updateAccountSchema = z.object({
  name: z.string().trim().min(2, 'Tên phải có ít nhất 2 ký tự').optional(),
  currentPassword: z.string().optional(),
  newPassword: z
    .string()
    .min(8, 'Mật khẩu mới ít nhất 8 ký tự')
    .max(128, 'Mật khẩu tối đa 128 ký tự')
    .optional(),
  regenerateCalendarToken: z.boolean().optional(),
});

export async function GET() {
  try {
    const userId = await requireAuth();
    let user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true, username: true, calendarToken: true },
    });

    if (!user) {
      return NextResponse.json({ error: 'Không tìm thấy tài khoản' }, { status: 404 });
    }

    if (!user.calendarToken) {
      const token = crypto.randomBytes(16).toString('hex');
      user = await prisma.user.update({
        where: { id: userId },
        data: { calendarToken: token },
        select: { id: true, name: true, email: true, username: true, calendarToken: true },
      });
    }

    return NextResponse.json(user);
  } catch (error) {
    return handleApiError(error, 'Không thể tải thông tin tài khoản');
  }
}

export async function PUT(req: NextRequest) {
  try {
    const userId = await requireAuth();
    const body = await req.json();

    if (body && typeof body === 'object' && 'username' in body && body.username !== undefined) {
      return NextResponse.json(
        { error: 'Tên đăng nhập không thể thay đổi sau khi đăng ký.' },
        { status: 400 }
      );
    }

    const parsed = updateAccountSchema.parse(body);

    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      return NextResponse.json({ error: 'Không tìm thấy tài khoản' }, { status: 404 });
    }

    if (parsed.newPassword) {
      // OAuth-only accounts (!existing.password) are intentionally allowed to set an initial password without currentPassword.
      if (
        existing.password &&
        !(await verifyPassword(parsed.currentPassword || '', existing.password)).valid
      ) {
        return NextResponse.json(
          { error: 'Mật khẩu hiện tại không đúng' },
          { status: 400 }
        );
      }
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(parsed.name !== undefined ? { name: parsed.name } : {}),
        ...(parsed.newPassword ? { password: await hashPassword(parsed.newPassword) } : {}),
        ...(parsed.regenerateCalendarToken
          ? { calendarToken: crypto.randomBytes(16).toString('hex') }
          : {}),
      },
      select: { id: true, name: true, email: true, username: true, calendarToken: true },
    });

    if (parsed.newPassword) {
      invalidateUserAuthCache(userId);
    }

    return NextResponse.json({
      ...updated,
      passwordChanged: Boolean(parsed.newPassword),
    });
  } catch (error) {
    return handleApiError(error, 'Không thể cập nhật tài khoản');
  }
}
