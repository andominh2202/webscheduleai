import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-helpers';
import { detectImageMime } from '@/lib/image-validation';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { handleApiError } from '@/lib/route-error';
import {
  parseExamOcrRows,
  VIETNAMESE_EXAM_OCR_PROMPT,
} from '@/lib/exam-ocr';
import { callOpenRouterVisionOcr, DEFAULT_OCR_MAX_TOKENS } from '@/lib/openrouter-ocr';

export const runtime = 'nodejs';
export const maxDuration = 60;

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

    const openRouterApiKey = process.env.OPENROUTER_API_KEY?.trim() || '';
    const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
    if (!openRouterApiKey && !geminiApiKey) {
      return NextResponse.json(
        {
          error:
            'Dịch vụ nhận diện lịch thi bằng AI tạm thời chưa sẵn sàng. Vui lòng thử lại sau hoặc thêm lịch thi thủ công.',
        },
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

    const bytes = Buffer.from(await file.arrayBuffer());
    const detectedMime = detectImageMime(bytes);
    if (bytes.length === 0 || bytes.length > 5 * 1024 * 1024 || !detectedMime) {
      return NextResponse.json(
        { error: 'Ảnh không hợp lệ. Chỉ chấp nhận tệp PNG, JPEG hoặc WebP thực sự (≤ 5 MB).' },
        { status: 400 }
      );
    }

    const ocrResult = await callOpenRouterVisionOcr({
      apiKey: openRouterApiKey,
      geminiApiKey,
      prompt: VIETNAMESE_EXAM_OCR_PROMPT,
      images: [
        {
          type: 'image_url',
          image_url: { url: `data:${detectedMime};base64,${bytes.toString('base64')}` },
        },
      ],
      maxTokens: DEFAULT_OCR_MAX_TOKENS,
      mode: 'exam',
    });

    if (!ocrResult.ok) {
      return NextResponse.json({ error: ocrResult.error }, { status: ocrResult.status });
    }

    const rows = parseExamOcrRows(ocrResult.parsed, 60);
    if (rows.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy dòng lịch thi nào trong ảnh. Hãy thử ảnh rõ hơn hoặc cắt sát vùng bảng.' },
        { status: 422 }
      );
    }

    return NextResponse.json({ rows });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return NextResponse.json(
        { error: 'Quá thời gian xử lý AI OCR. Hãy cắt gọn vùng bảng hoặc nhấn "Thử lại".' },
        { status: 504 }
      );
    }
    return handleApiError(error, 'Không thể nhận diện lịch thi từ ảnh');
  }
}
