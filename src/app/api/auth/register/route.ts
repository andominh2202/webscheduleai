import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { hashPassword } from '@/lib/password';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { handleApiError } from '@/lib/route-error';
import { addVnDays, parseVnDate } from '@/lib/timezone';
import { optionalUsernameSchema } from '@/lib/validations';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Họ và tên phải có ít nhất 2 ký tự'),
  email: z.string().trim().email('Email không hợp lệ').toLowerCase(),
  username: optionalUsernameSchema,
  password: z.string().min(6, 'Mật khẩu phải có ít nhất 6 ký tự'),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = registerSchema.parse(body);

    const existingEmail = await prisma.user.findFirst({
      where: { email: { equals: parsed.email, mode: 'insensitive' } },
      select: { id: true },
    });

    if (existingEmail) {
      return NextResponse.json(
        { error: 'Email này đã được đăng ký. Vui lòng chuyển sang tab Đăng nhập.' },
        { status: 409 }
      );
    }

    if (parsed.username) {
      const existingUsername = await prisma.user.findFirst({
        where: { username: { equals: parsed.username, mode: 'insensitive' } },
        select: { id: true },
      });

      if (existingUsername) {
        return NextResponse.json(
          { error: 'Tên đăng nhập này đã được sử dụng. Vui lòng chọn tên khác.' },
          { status: 409 }
        );
      }
    }

    const calendarToken = crypto.randomBytes(16).toString('hex');
    const now = new Date();

    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          name: parsed.name,
          email: parsed.email,
          username: parsed.username ?? null,
          password: await hashPassword(parsed.password),
          calendarToken,
        },
        select: {
          id: true,
          name: true,
          email: true,
          username: true,
          calendarToken: true,
        },
      });

      // Tạo sẵn 1 học kỳ mặc định để người dùng mới dùng được ngay
      await tx.semester.create({
        data: {
          name: 'Học kỳ 1 - 2026-2027',
          startDate: parseVnDate(addVnDays(now, -30)),
          endDate: parseVnDate(addVnDays(now, 90)),
          isActive: true,
          userId: createdUser.id,
        },
      });

      return createdUser;
    });

    return NextResponse.json(user, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json(
        { error: 'Email hoặc tên đăng nhập này đã tồn tại.' },
        { status: 409 }
      );
    }
    return handleApiError(error, 'Không thể tạo tài khoản');
  }
}

