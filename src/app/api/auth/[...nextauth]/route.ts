import { NextRequest } from 'next/server';
import { handlers } from '@/lib/auth';
import { checkRateLimit, getClientIp, rateLimitResponse } from '@/lib/rate-limit';

export const GET = handlers.GET;

export async function POST(req: NextRequest) {
  const pathname = new URL(req.url).pathname;
  if (pathname.endsWith('/callback/credentials')) {
    const rl = checkRateLimit(`auth:login:ip:${getClientIp(req)}`, 15, 15 * 60 * 1000);
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSeconds,
        'Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau ít phút.'
      );
    }
  }
  return handlers.POST(req);
}
