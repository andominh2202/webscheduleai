import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-helpers';
import { detectImageMime } from '@/lib/image-validation';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { handleApiError } from '@/lib/route-error';
import {
  extractJsonArrayFromLlm,
  parseExamOcrRows,
  VIETNAMESE_EXAM_OCR_PROMPT,
} from '@/lib/exam-ocr';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const userId = await requireAuth();
    const rl = checkRateLimit(`ocr:user:${userId}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return rateLimitResponse(
        rl.retryAfterSeconds,
        'Bạn đã quét OCR quá nhiều lần. Vui lòng thử lại sau ít phút.'
      );
    }

    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Chưa cấu hình OPENROUTER_API_KEY để nhận diện ảnh.' },
        { status: 503 }
      );
    }

    const data = await req.formData();
    const file = data.get('file');
    if (!(file instanceof File) || file.size === 0 || file.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Ảnh không hợp lệ. Chỉ chấp nhận tệp PNG, JPEG hoặc WebP thực sự (≤ 5 MB).' },
        { status: 400 }
      );
    }

    const model = process.env.OPENROUTER_MODEL?.trim();
    if (!model || !model.endsWith(':free')) {
      return NextResponse.json(
        { error: 'Cấu hình OPENROUTER_MODEL bằng model :free hỗ trợ ảnh để tránh phát sinh phí.' },
        { status: 503 }
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const detectedMime = detectImageMime(bytes);
    if (bytes.length === 0 || bytes.length > 5 * 1024 * 1024 || !detectedMime) {
      return NextResponse.json(
        { error: 'Ảnh không hợp lệ. Chỉ chấp nhận tệp PNG, JPEG hoặc WebP thực sự (≤ 5 MB).' },
        { status: 400 }
      );
    }
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: VIETNAMESE_EXAM_OCR_PROMPT },
              {
                type: 'image_url',
                image_url: { url: `data:${detectedMime};base64,${bytes.toString('base64')}` },
              },
            ],
          },
        ],
        temperature: 0,
        max_tokens: 6000,
        reasoning: { effort: 'none' },
      }),
      signal: AbortSignal.timeout(60000),
    });

    if (!response.ok) {
      const errorBody = (await response.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      const reason = (errorBody?.error?.message || '').slice(0, 300);
      console.error('[OpenRouter exam OCR] upstream failure', {
        model,
        status: response.status,
        reason,
      });
      const message =
        response.status === 401 || response.status === 403
          ? 'OpenRouter từ chối API key hoặc quyền truy cập.'
          : response.status === 402
            ? 'OpenRouter yêu cầu credits hoặc hạn mức key 0 USD đang chặn yêu cầu.'
            : response.status === 404
              ? 'Không tìm thấy model OCR đã cấu hình.'
              : response.status === 429
                ? 'OpenRouter hết hạn mức miễn phí. Thử lại sau.'
                : `OpenRouter trả lỗi HTTP ${response.status}.`;
      return NextResponse.json({ error: message }, { status: response.status === 429 ? 429 : 502 });
    }

    const result = (await response.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string | Array<{ text?: string }> };
      }>;
    };
    const messageContent = result.choices?.[0]?.message?.content;
    const rawText =
      typeof messageContent === 'string'
        ? messageContent
        : Array.isArray(messageContent)
          ? messageContent.map((part) => part.text || '').join('')
          : '';
    if (!rawText.trim()) {
      return NextResponse.json(
        { error: 'Model không trả kết quả OCR. Hãy thử lại với ảnh rõ hơn.' },
        { status: 502 }
      );
    }

    const parsed = extractJsonArrayFromLlm(rawText);
    if (!parsed) {
      return NextResponse.json(
        { error: 'Kết quả OCR không đúng định dạng bảng lịch thi. Hãy thử ảnh rõ hơn.' },
        { status: 502 }
      );
    }

    const rows = parseExamOcrRows(parsed, 60);
    if (rows.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy dòng lịch thi nào trong ảnh.' },
        { status: 422 }
      );
    }

    return NextResponse.json({ rows });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return NextResponse.json(
        { error: 'Quá thời gian xử lý AI OCR (60 giây). Hãy cắt gọn vùng bảng hoặc thử lại.' },
        { status: 504 }
      );
    }
    return handleApiError(error, 'Không thể nhận diện lịch thi từ ảnh');
  }
}
