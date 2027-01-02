export interface SendPasswordResetEmailParams {
  to: string;
  name?: string | null;
  resetUrl: string;
}

export function isPasswordResetEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendPasswordResetEmail(
  params: SendPasswordResetEmailParams
): Promise<{ ok: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { ok: false, error: 'EMAIL_NOT_CONFIGURED' };
  }

  const from =
    process.env.EMAIL_FROM?.trim() || 'WebSchedule <onboarding@resend.dev>';
  const greetingName = params.name?.trim() || 'bạn';
  const safeName = escapeHtml(greetingName);
  const safeUrl = escapeHtml(params.resetUrl);

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#0f172a;line-height:1.6;">
      <h2 style="margin:0 0 12px;font-size:20px;color:#0f172a;">Đặt lại mật khẩu WebSchedule</h2>
      <p style="margin:0 0 12px;">Chào ${safeName},</p>
      <p style="margin:0 0 16px;">Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản WebSchedule gắn với email này. Nhấn vào nút bên dưới để tạo mật khẩu mới (liên kết có hiệu lực trong <strong>30 phút</strong>):</p>
      <p style="margin:20px 0;">
        <a href="${safeUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:8px;">
          Đặt lại mật khẩu
        </a>
      </p>
      <p style="margin:0 0 12px;font-size:13px;color:#475569;">Nếu nút không hoạt động, hãy sao chép liên kết sau vào trình duyệt:</p>
      <p style="margin:0 0 16px;font-size:12px;word-break:break-all;color:#2563eb;">${safeUrl}</p>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0;" />
      <p style="margin:0;font-size:12px;color:#64748b;">Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này — mật khẩu hiện tại của bạn vẫn được giữ nguyên.</p>
    </div>
  `.trim();

  const text = [
    `Chào ${greetingName},`,
    '',
    'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản WebSchedule của bạn.',
    'Mở liên kết sau để đặt mật khẩu mới (hiệu lực 30 phút):',
    params.resetUrl,
    '',
    'Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.',
  ].join('\n');

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: 'Đặt lại mật khẩu tài khoản WebSchedule',
        html,
        text,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[Email] Resend API failure', {
        status: res.status,
        body: errBody.slice(0, 300),
      });
      return {
        ok: false,
        error: 'Không thể gửi email đặt lại mật khẩu lúc này. Vui lòng thử lại sau ít phút.',
      };
    }

    return { ok: true };
  } catch (error) {
    console.error('[Email] Resend request error', {
      message: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      error: 'Không thể kết nối tới dịch vụ gửi email. Vui lòng thử lại sau.',
    };
  }
}
