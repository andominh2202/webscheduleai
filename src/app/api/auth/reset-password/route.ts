import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { hashPassword } from '@/lib/password';
import { invalidateUserAuthCache } from '@/lib/auth-cache';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit';
import { handleApiError } from '@/lib/route-error';

const PASSWORD_RESET_PREFIX = 'pwd-reset:';

const resetPasswordSchema = z.object({
  token: z.string().trim().min(32, 'Liên kết đặt lại mật khẩu không hợp lệ.'),
  password: z
    .string()
    .min(8, 'Mật khẩu mới phải có ít nhất 8 ký tự.')
    .max(128, 'Mật khẩu tối đa 128 ký tự.'),
});

export async function POST(req: NextRequest) {
  try {
    const ipRl = checkRateLimit(`auth:reset:ip:${getClientIp(req)}`, 10, 15 * 60 * 1000);
    if (!ipRl.allowed) {
      return rateLimitResponse(
        ipRl.retryAfterSeconds,
        'Bạn đã thử đặt lại mật khẩu quá nhiều lần. Vui lòng thử lại sau ít phút.'
      );
    }

    const body = await req.json();
    const { token, password } = resetPasswordSchema.parse(body);

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');

    const record = await prisma.verificationToken.findFirst({
      where: {
        token: hashedToken,
        identifier: { startsWith: PASSWORD_RESET_PREFIX },
      },
    });

    if (!record) {
      return NextResponse.json(
        { error: 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã được sử dụng.' },
        { status: 400 }
      );
    }

    if (record.expires.getTime() <= Date.now()) {
      await prisma.verificationToken.deleteMany({
        where: { identifier: record.identifier, token: record.token },
      });
      return NextResponse.json(
        { error: 'Liên kết đặt lại mật khẩu đã hết hạn. Vui lòng gửi lại yêu cầu mới.' },
        { status: 400 }
      );
    }

    const userId = record.identifier.slice(PASSWORD_RESET_PREFIX.length);
    if (!userId) {
      return NextResponse.json(
        { error: 'Liên kết đặt lại mật khẩu không hợp lệ.' },
        { status: 400 }
      );
    }

    const newPasswordHash = await hashPassword(password);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { password: newPasswordHash },
      });
      await tx.verificationToken.deleteMany({
        where: { identifier: record.identifier },
      });
    });

    invalidateUserAuthCache(userId);

    return NextResponse.json({
      success: true,
      message: 'Đặt lại mật khẩu thành công! Bạn có thể đăng nhập bằng mật khẩu mới.',
    });
  } catch (error) {
    return handleApiError(error, 'Không thể đặt lại mật khẩu');
  }
}
