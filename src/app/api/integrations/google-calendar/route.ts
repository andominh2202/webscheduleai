import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/api-helpers';
import { handleApiError } from '@/lib/route-error';
import { toVnDateString, VN_TIMEZONE } from '@/lib/timezone';
import { formatRoomLabel } from '@/lib/utils';

const EXPIRED_RECONNECT_ERROR =
  'Phiên Google Calendar đã hết hạn. Vui lòng kết nối lại tài khoản Google.';

async function refreshGoogleAccessToken(account: {
  provider: string;
  providerAccountId: string;
  refresh_token: string | null;
}): Promise<string | null> {
  const clientId = process.env.AUTH_GOOGLE_ID;
  const clientSecret = process.env.AUTH_GOOGLE_SECRET;
  if (!clientId || !clientSecret || !account.refresh_token) {
    return null;
  }

  try {
    const params = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: account.refresh_token,
      grant_type: 'refresh_token',
    });

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
      signal: AbortSignal.timeout(15000),
    });

    if (!tokenRes.ok) {
      return null;
    }

    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
    };

    if (!tokenData.access_token) {
      return null;
    }

    const expiresAt =
      Math.floor(Date.now() / 1000) + Number(tokenData.expires_in || 3600);

    await prisma.account.update({
      where: {
        provider_providerAccountId: {
          provider: account.provider,
          providerAccountId: account.providerAccountId,
        },
      },
      data: {
        access_token: tokenData.access_token,
        expires_at: expiresAt,
        ...(tokenData.refresh_token ? { refresh_token: tokenData.refresh_token } : {}),
      },
    });

    return tokenData.access_token;
  } catch (error) {
    console.error('[Google Calendar Token Refresh Error]', error);
    return null;
  }
}

export async function GET() {
  try {
    const userId = await requireAuth();
    const configured = Boolean(
      process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET
    );
    const googleAccount = await prisma.account.findFirst({
      where: { userId, provider: 'google' },
      select: { providerAccountId: true, scope: true, expires_at: true },
    });

    return NextResponse.json({
      configured,
      connected: Boolean(googleAccount),
      scope: googleAccount?.scope || null,
    });
  } catch (error) {
    return handleApiError(error, 'Không thể kiểm tra cấu hình Google Calendar');
  }
}

export async function POST() {
  try {
    const userId = await requireAuth();

    if (!process.env.AUTH_GOOGLE_ID || !process.env.AUTH_GOOGLE_SECRET) {
      return NextResponse.json(
        {
          error:
            'Google OAuth chưa được cấu hình (thiếu AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET trong .env)',
        },
        { status: 400 }
      );
    }

    const googleAccount = await prisma.account.findFirst({
      where: { userId, provider: 'google' },
    });

    if (!googleAccount?.access_token) {
      return NextResponse.json(
        { error: 'Tài khoản chưa liên kết với Google Calendar' },
        { status: 400 }
      );
    }

    let accessToken = googleAccount.access_token;
    const nowEpoch = Math.floor(Date.now() / 1000);
    if (googleAccount.expires_at && googleAccount.expires_at <= nowEpoch + 60) {
      const refreshed = await refreshGoogleAccessToken(googleAccount);
      if (!refreshed) {
        return NextResponse.json({ error: EXPIRED_RECONNECT_ERROR }, { status: 401 });
      }
      accessToken = refreshed;
    }

    const sessions = await prisma.courseSession.findMany({
      where: {
        course: { userId },
        status: 'upcoming',
        date: { gte: new Date() },
      },
      include: { course: true },
      orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
      take: 200,
    });

    let syncedCount = 0;
    let failedCount = 0;
    let hasRetriedRefresh = false;

    const createEvent = async (token: string, body: string) =>
      fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body,
        signal: AbortSignal.timeout(15000),
      });

    for (const s of sessions) {
      const dateStr = toVnDateString(s.date);
      const start = `${dateStr}T${s.startTime.padStart(5, '0')}:00+07:00`;
      const end = `${dateStr}T${s.endTime.padStart(5, '0')}:00+07:00`;
      const payload = JSON.stringify({
        summary: `${s.course.name} (${s.course.courseCode})`,
        location: [formatRoomLabel(s.room, 'long'), s.location]
          .filter(Boolean)
          .join(' - '),
        start: { dateTime: start, timeZone: VN_TIMEZONE },
        end: { dateTime: end, timeZone: VN_TIMEZONE },
      });

      let res = await createEvent(accessToken, payload);

      if (res.status === 401) {
        if (hasRetriedRefresh) {
          return NextResponse.json({ error: EXPIRED_RECONNECT_ERROR }, { status: 401 });
        }
        hasRetriedRefresh = true;
        const refreshed = await refreshGoogleAccessToken(googleAccount);
        if (!refreshed) {
          return NextResponse.json({ error: EXPIRED_RECONNECT_ERROR }, { status: 401 });
        }
        accessToken = refreshed;
        res = await createEvent(accessToken, payload);
        if (res.status === 401) {
          return NextResponse.json({ error: EXPIRED_RECONNECT_ERROR }, { status: 401 });
        }
      }

      if (res.ok) {
        syncedCount += 1;
      } else {
        failedCount += 1;
      }
    }

    return NextResponse.json({
      success: true,
      syncedCount,
      failedCount,
      totalSessions: sessions.length,
    });
  } catch (error) {
    return handleApiError(error, 'Lỗi đồng bộ Google Calendar');
  }
}
