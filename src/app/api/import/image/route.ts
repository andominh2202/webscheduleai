import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-helpers';
import { detectImageMime } from '@/lib/image-validation';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { handleApiError } from '@/lib/route-error';
import {
  isValidDateRange,
  isValidTimeRange,
  normalizeTime24,
  parseDateToIso,
} from '@/lib/date-time-validation';
import {
  detectShiftFromTime,
  getWeekOfYearFromIsoDate,
  mergeOcrScheduleRows,
  parseOcrDay,
} from '@/lib/schedule-import';
import {
  extractJsonArrayFromLlm,
  parseExamOcrRows,
  VIETNAMESE_EXAM_OCR_PROMPT,
} from '@/lib/exam-ocr';

export const runtime = 'nodejs';

type OcrMode = 'schedule' | 'exam';

const SCHEDULE_PROMPT = `Đọc ảnh bảng thời khóa biểu hoặc bảng danh sách đăng ký học phần tiếng Việt. Chỉ trả JSON array (không markdown). Mỗi phần tử gồm:
- name: tên môn học / tên lớp học phần (tiếng Việt có dấu, KHÔNG lấy nhầm mã học phần hay phòng học)
- courseCode: mã học phần / mã lớp học phần (nếu không có thì để rỗng "")
- credits: số tín chỉ (số nguyên, mặc định 0)
- dayText: chép nguyên văn thứ học như "Thứ 2", "Thứ 3", "Thứ 7", "Chủ nhật"; KHÔNG đổi thành số; nếu bảng không có cột thứ học thì để ""
- ca: số ca 1/2/3/4/5 (ca 5 là ca tối 18:15-21:00, tiết 13-16) hoặc null nếu không có
- startTime: giờ bắt đầu dạng HH:mm (24h) nếu ảnh ghi rõ giờ, ngược lại để ""
- endTime: giờ kết thúc dạng HH:mm (24h) nếu ảnh ghi rõ giờ, ngược lại để ""
- room: phòng học nếu có, ngược lại để ""
- startDate: chép nguyên văn DD/MM/YYYY từ cột Từ ngày / Ngày bắt đầu (nếu không có thì để "")
- endDate: chép nguyên văn DD/MM/YYYY từ cột Đến ngày / Ngày kết thúc (nếu không có thì để "")
- firstWeek: số tuần bắt đầu (mặc định 1)
- lastWeek: số tuần kết thúc (mặc định 0)
Hỗ trợ cả bảng đầy đủ có chuỗi như "Thứ 3,ca 1,tuần 1-19,D6.205" lẫn bảng danh sách đăng ký học phần chỉ có Mã lớp, Tên lớp, Ngày bắt đầu, Ngày kết thúc (không có Thứ/Ca/Phòng). Tuyệt đối không đảo ngày và tháng, không chuyển ngày sang định dạng Mỹ (ví dụ 04/01/2027 là ngày 4 tháng 1 năm 2027). Chỉ lấy dòng môn học, bỏ hàng tiêu đề và hàng hủy.`;

const EXAM_PROMPT = VIETNAMESE_EXAM_OCR_PROMPT;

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
        { error: 'Chưa cấu hình OPENROUTER_API_KEY trên Vercel để nhận diện ảnh.' },
        { status: 503 }
      );
    }

    const data = await req.formData();
    const rawFiles = [...data.getAll('files'), ...data.getAll('file')].filter(
      (entry): entry is File => entry instanceof File
    );
    const rawMode = String(data.get('mode') || 'schedule').trim().toLowerCase();
    const mode: OcrMode = rawMode === 'exam' ? 'exam' : 'schedule';

    if (rawFiles.length === 0) {
      return NextResponse.json({ error: 'Chọn ít nhất 1 ảnh PNG/JPEG/WebP dưới 5 MB.' }, { status: 400 });
    }
    if (rawFiles.length > 6) {
      return NextResponse.json({ error: 'Tối đa 6 ảnh mỗi lần quét OCR.' }, { status: 400 });
    }

    let totalSize = 0;
    const encodedImages: Array<{ type: 'image_url'; image_url: { url: string } }> = [];
    for (const f of rawFiles) {
      if (f.size === 0 || f.size > 5 * 1024 * 1024) {
        return NextResponse.json(
          { error: 'Ảnh không hợp lệ. Chỉ chấp nhận tệp PNG, JPEG hoặc WebP thực sự (≤ 5 MB).' },
          { status: 400 }
        );
      }
      totalSize += f.size;
      if (totalSize > 20 * 1024 * 1024) {
        return NextResponse.json({ error: 'Tổng dung lượng các ảnh vượt quá 20 MB.' }, { status: 400 });
      }
      const bytes = Buffer.from(await f.arrayBuffer());
      if (bytes.length === 0 || bytes.length > 5 * 1024 * 1024) {
        return NextResponse.json(
          { error: 'Ảnh không hợp lệ. Chỉ chấp nhận tệp PNG, JPEG hoặc WebP thực sự (≤ 5 MB).' },
          { status: 400 }
        );
      }
      const detectedMime = detectImageMime(bytes);
      if (!detectedMime) {
        return NextResponse.json(
          { error: 'Ảnh không hợp lệ. Chỉ chấp nhận tệp PNG, JPEG hoặc WebP thực sự (≤ 5 MB).' },
          { status: 400 }
        );
      }
      encodedImages.push({
        type: 'image_url',
        image_url: { url: `data:${detectedMime};base64,${bytes.toString('base64')}` },
      });
    }
    const multiImageInstruction =
      mode === 'schedule' && rawFiles.length > 1
        ? ` Người dùng gửi ${rawFiles.length} ảnh cùng lúc (ví dụ: 1 ảnh lưới TKB tuần có Thứ/Giờ/Phòng và 1 ảnh bảng danh sách học phần có Từ ngày/Đến ngày/Tuần học/Tín chỉ). Hãy đối chiếu theo Mã học phần và Tên môn học để GỘP đầy đủ thông tin từ tất cả các ảnh vào cùng từng buổi học (đủ Thứ, Ca/Giờ, Phòng, Từ ngày, Đến ngày, Tuần học). Không tạo dòng riêng chỉ có ngày nếu môn đó đã có lịch ở ảnh khác.`
        : '';
    const prompt = (mode === 'exam' ? EXAM_PROMPT : SCHEDULE_PROMPT) + multiImageInstruction;
    const model = process.env.OPENROUTER_MODEL?.trim();
    if (!model || !model.endsWith(':free')) {
      return NextResponse.json(
        { error: 'Cấu hình OPENROUTER_MODEL bằng model :free hỗ trợ ảnh để tránh phát sinh phí.' },
        { status: 503 }
      );
    }

    const requestBody = {
      model,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: prompt + ' Không giải thích, không suy luận thành lời. Xuất ngay JSON array ngắn gọn hợp lệ.',
            },
            ...encodedImages,
          ],
        },
      ],
      temperature: 0,
      max_tokens: 8000,
      reasoning: { effort: 'none' },
    };

    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(60000),
    });

    if (!res.ok) {
      const errorBody = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      const reason = (errorBody?.error?.message || '').slice(0, 300);
      console.error('[OpenRouter OCR] upstream failure', { model, mode, status: res.status, reason });
      const message =
        res.status === 401 || res.status === 403
          ? 'OpenRouter từ chối API key hoặc quyền truy cập.'
          : res.status === 402
            ? 'OpenRouter yêu cầu credits hoặc hạn mức key 0 USD đang chặn yêu cầu.'
            : res.status === 404
              ? 'OpenRouter không tìm thấy model đã chọn. Kiểm tra OPENROUTER_MODEL.'
              : res.status === 429
                ? 'OpenRouter hết hạn mức miễn phí. Thử lại sau.'
                : `OpenRouter trả lỗi HTTP ${res.status}.`;
      return NextResponse.json({ error: message }, { status: res.status === 429 ? 429 : 502 });
    }

    const result = (await res.json()) as {
      choices?: Array<{ finish_reason?: string; message?: { content?: string | Array<{ text?: string }> } }>;
      error?: { message?: string };
    };
    const choice = result.choices?.[0];
    const content = choice?.message?.content;
    const rawText =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((p) => p.text || '').join('')
          : '';
    const raw = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

    if (!raw) {
      console.error('[OpenRouter OCR] empty completion', {
        model,
        mode,
        finishReason: choice?.finish_reason,
        upstreamError: result.error?.message,
      });
      return NextResponse.json(
        {
          error:
            choice?.finish_reason === 'length'
              ? 'Model đã hết token trước khi xuất kết quả OCR. Thử lại hoặc đổi model vision không suy luận.'
              : 'Model không trả nội dung nhận diện. Thử model vision khác hoặc ảnh rõ hơn.',
        },
        { status: 502 }
      );
    }

    const parsed = extractJsonArrayFromLlm(raw);
    if (!parsed) {
      console.error('[OpenRouter OCR] invalid completion JSON', {
        model,
        mode,
        finishReason: choice?.finish_reason,
        length: raw.length,
        preview: raw.slice(0, 120),
      });
      return NextResponse.json(
        {
          error:
            choice?.finish_reason === 'length'
              ? 'Model trả dữ liệu quá dài và bị cắt. Hãy thử ảnh ít dòng hơn.'
              : 'Model trả kết quả không đúng định dạng JSON. Hãy thử lại với ảnh rõ hơn.',
        },
        { status: 502 }
      );
    }

    if (mode === 'exam') {
      const rows = parseExamOcrRows(parsed, 80);

      if (rows.length === 0) {
        return NextResponse.json(
          { error: 'Không tìm thấy lịch thi nào trong ảnh. Hãy thử ảnh rõ hơn hoặc cắt sát vùng bảng.' },
          { status: 422 }
        );
      }

      return NextResponse.json({ rows });
    }

    // mode === 'schedule'
    const rawRows = (parsed as Array<Record<string, unknown>>)
      .slice(0, 120)
      .filter((item) => Boolean(item) && typeof item === 'object')
      .map((item) => {
        const name = String(item.name || '').trim().slice(0, 150);
        const courseCode = String(item.courseCode || '').trim().slice(0, 80);
        const dayOfWeek = parseOcrDay(item.dayText) ?? -1;
        const startDate = parseDateToIso(item.startDate) || '';
        const endDate = parseDateToIso(item.endDate) || '';
        const startTime = normalizeTime24(item.startTime) || '';
        let endTime = normalizeTime24(item.endTime) || '';
        if (startTime && endTime && !isValidTimeRange(startTime, endTime)) {
          endTime = '';
        }
        const rawCa = Number(item.ca) || 0;
        const ca = rawCa >= 1 && rawCa <= 5 ? rawCa : detectShiftFromTime(startTime, endTime);
        const startWeekFromDate = getWeekOfYearFromIsoDate(startDate) ?? 0;
        const endWeekFromDate = getWeekOfYearFromIsoDate(endDate) ?? startWeekFromDate;
        const rawFirstWeek = Number(item.firstWeek) || 0;
        const rawLastWeek = Number(item.lastWeek) || 0;
        const firstWeek = startWeekFromDate > 0 ? startWeekFromDate : rawFirstWeek;
        const lastWeek = endWeekFromDate > 0 ? endWeekFromDate : rawLastWeek;

        return {
          name,
          courseCode,
          credits: Number(item.credits) || 0,
          dayOfWeek,
          ca,
          room: String(item.room || '').trim().slice(0, 80),
          startDate,
          endDate,
          firstWeek,
          lastWeek,
          startTime,
          endTime,
          needsSchedule: dayOfWeek < 0 || (!ca && (!startTime || !endTime)),
        };
      })
      .filter((r) => r.name || r.courseCode);

    const rows = rawFiles.length > 1 ? mergeOcrScheduleRows(rawRows) : rawRows;

    if (rows.length === 0) {
      return NextResponse.json(
        { error: 'Không tìm thấy học phần nào trong ảnh. Hãy thử ảnh rõ hơn hoặc cắt sát vùng bảng.' },
        { status: 422 }
      );
    }

    if (rows.some((row) => row.startDate && row.endDate && !isValidDateRange(row.startDate, row.endDate))) {
      return NextResponse.json(
        { error: 'OCR đọc khoảng ngày không hợp lệ (ngày bắt đầu sau ngày kết thúc). Kiểm tra lại định dạng dd/MM/yyyy trong ảnh.' },
        { status: 422 }
      );
    }

    return NextResponse.json({
      rows,
      hasMissingSchedule: rows.some((row) => row.needsSchedule),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return NextResponse.json(
        { error: 'Quá thời gian xử lý AI OCR (60 giây). Hãy cắt gọn vùng bảng hoặc thử lại.' },
        { status: 504 }
      );
    }
    return handleApiError(error, 'Không thể nhận diện dữ liệu từ ảnh');
  }
}
