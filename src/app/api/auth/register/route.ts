import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { hashPassword } from '@/lib/password';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { handleApiError } from '@/lib/route-error';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit';
import { getDefaultSemesterName } from '@/lib/semester-defaults';
import { addVnDays, parseVnDate } from '@/lib/timezone';
import { requiredUsernameSchema } from '@/lib/validations';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Họ và tên phải có ít nhất 2 ký tự'),
  email: z.string().trim().email('Email không hợp lệ').toLowerCase(),
  username: requiredUsernameSchema,
  password: z
    .string()
    .min(8, 'Mật khẩu phải có ít nhất 8 ký tự')
    .max(128, 'Mật khẩu tối đa 128 ký tự'),
});

export async function POST(req: NextRequest) {
  try {
    const rl = checkRateLimit(`auth:register:ip:${getClientIp(req)}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSeconds,
        'Bạn đã gửi quá nhiều yêu cầu đăng ký. Vui lòng thử lại sau ít phút.'
      );
    }

    const body = await req.json();
    const parsed = registerSchema.parse(body);

    // Combined lookup and generic error to prevent account enumeration.
    const existingAccount = await prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: parsed.email, mode: 'insensitive' } },
          { username: { equals: parsed.username, mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    });

    if (existingAccount) {
      return NextResponse.json(
        { error: 'Email hoặc tên đăng nhập này đã được sử dụng.' },
        { status: 409 }
      );
    }

    const calendarToken = crypto.randomBytes(16).toString('hex');
    const now = new Date();

    const user = await prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          name: parsed.name,
          email: parsed.email,
          username: parsed.username,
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

      // Tạo sẵn 1 học kỳ mặc định theo ngày hiện tại để người dùng mới dùng được ngay
      await tx.semester.create({
        data: {
          name: getDefaultSemesterName(now),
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
        { error: 'Email hoặc tên đăng nhập này đã được sử dụng.' },
        { status: 409 }
      );
    }
    return handleApiError(error, 'Không thể tạo tài khoản');
  }
}
