import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit';
import { handleApiError } from '@/lib/route-error';
import {
  isPasswordResetEmailConfigured,
  sendPasswordResetEmail,
} from '@/lib/email';

const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Vui lòng nhập địa chỉ email hợp lệ.').toLowerCase(),
});

const TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes
const PASSWORD_RESET_PREFIX = 'pwd-reset:';

function resolveAppOrigin(req: NextRequest): string {
  const configured = (process.env.AUTH_URL || process.env.NEXTAUTH_URL || '').trim();
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      // Fallback to request origin
    }
  }
  return req.nextUrl.origin;
}

export async function POST(req: NextRequest) {
  try {
    const ipRl = checkRateLimit(`auth:forgot:ip:${getClientIp(req)}`, 5, 15 * 60 * 1000);
    if (!ipRl.allowed) {
      return rateLimitResponse(
        ipRl.retryAfterSeconds,
        'Bạn đã gửi quá nhiều yêu cầu đặt lại mật khẩu. Vui lòng thử lại sau ít phút.'
      );
    }

    const body = await req.json();
    const { email } = forgotPasswordSchema.parse(body);

    const emailRl = checkRateLimit(`auth:forgot:email:${email}`, 3, 15 * 60 * 1000);
    if (!emailRl.allowed) {
      return rateLimitResponse(
        emailRl.retryAfterSeconds,
        'Email này vừa yêu cầu đặt lại mật khẩu gần đây. Vui lòng kiểm tra hộp thư hoặc đợi ít phút.'
      );
    }

    if (!isPasswordResetEmailConfigured()) {
      return NextResponse.json(
        {
          error:
            'Tính năng gửi email đặt lại mật khẩu hiện đang được cấu hình. Vui lòng liên hệ quản trị viên để được hỗ trợ đặt lại mật khẩu.',
        },
        { status: 503 }
      );
    }

    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } },
      select: { id: true, email: true, name: true, password: true },
    });

    if (user) {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');
      const identifier = `${PASSWORD_RESET_PREFIX}${user.id}`;
      const expires = new Date(Date.now() + TOKEN_TTL_MS);

      await prisma.$transaction(async (tx) => {
        await tx.verificationToken.deleteMany({ where: { identifier } });
        await tx.verificationToken.create({
          data: {
            identifier,
            token: hashedToken,
            expires,
          },
        });
      });

      const resetUrl = `${resolveAppOrigin(req)}/reset-password?token=${rawToken}`;
      const sent = await sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        resetUrl,
      });

      if (!sent.ok) {
        await prisma.verificationToken.deleteMany({
          where: { identifier, token: hashedToken },
        });
        return NextResponse.json(
          {
            error:
              sent.error ||
              'Không thể gửi email đặt lại mật khẩu lúc này. Vui lòng thử lại sau.',
          },
          { status: 502 }
        );
      }
    }

    return NextResponse.json({
      success: true,
      message:
        'Nếu email tồn tại trong hệ thống, liên kết đặt lại mật khẩu đã được gửi (hiệu lực 30 phút). Hãy kiểm tra cả thư mục Spam.',
    });
  } catch (error) {
    return handleApiError(error, 'Không thể xử lý yêu cầu đặt lại mật khẩu');
  }
}
