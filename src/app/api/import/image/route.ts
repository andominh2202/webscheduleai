import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/api-helpers';
import { detectImageMime } from '@/lib/image-validation';
import { checkRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { handleApiError } from '@/lib/route-error';
import {
  isValidDateRange,
  parseDateToIso,
} from '@/lib/date-time-validation';
import {
  detectShiftFromTime,
  getWeekOfYearFromIsoDate,
  mergeOcrScheduleRows,
  parseOcrDay,
  parseWeekType,
} from '@/lib/schedule-import';
import {
  parseExamOcrRows,
  parseExamTimeRange,
  VIETNAMESE_EXAM_OCR_PROMPT,
} from '@/lib/exam-ocr';
import {
  callOpenRouterVisionOcr,
  DEFAULT_OCR_MAX_TOKENS,
  type OcrImagePart,
} from '@/lib/openrouter-ocr';

export const runtime = 'nodejs';
export const maxDuration = 60;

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
- weekType: "all" (học tất cả các tuần, mặc định), "even" (chỉ học tuần chẵn, VD: "Chẵn", "Tuần chẵn", "2,4,6,8"), hoặc "odd" (chỉ học tuần lẻ, VD: "Lẻ", "Tuần lẻ", "1,3,5,7")
Hỗ trợ cả bảng đầy đủ có chuỗi như "Thứ 3,ca 1,tuần 1-19,D6.205" hoặc "tuần 2,4,6,8 (Chẵn)" lẫn bảng danh sách đăng ký học phần chỉ có Mã lớp, Tên lớp, Ngày bắt đầu, Ngày kết thúc (không có Thứ/Ca/Phòng). Tuyệt đối không đảo ngày và tháng, không chuyển ngày sang định dạng Mỹ (ví dụ 04/01/2027 là ngày 4 tháng 1 năm 2027). Chỉ lấy dòng môn học, bỏ hàng tiêu đề và hàng hủy.`;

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

    const openRouterApiKey = process.env.OPENROUTER_API_KEY?.trim() || '';
    const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
    if (!openRouterApiKey && !geminiApiKey) {
      return NextResponse.json(
        {
          error:
            'Dịch vụ nhận diện ảnh AI tạm thời chưa sẵn sàng. Bạn vẫn có thể nhập lịch bằng tệp Excel/CSV hoặc nhập thủ công.',
        },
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
    const encodedImages: OcrImagePart[] = [];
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

    const ocrResult = await callOpenRouterVisionOcr({
      apiKey: openRouterApiKey,
      geminiApiKey,
      prompt,
      images: encodedImages,
      maxTokens: DEFAULT_OCR_MAX_TOKENS,
      mode,
    });

    if (!ocrResult.ok) {
      return NextResponse.json({ error: ocrResult.error }, { status: ocrResult.status });
    }

    const parsed = ocrResult.parsed;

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
      .filter((item) => Boolean(item) && typeof item === 'object' && !Array.isArray(item))
      .map((item) => {
        const name = String(item.name ?? item.tenMon ?? item.tenHocPhan ?? '')
          .trim()
          .slice(0, 150);
        const courseCode = String(item.courseCode ?? item.maMon ?? item.maHocPhan ?? '')
          .trim()
          .slice(0, 80);
        const dayOfWeek = parseOcrDay(item.dayText ?? item.thu ?? item.day) ?? -1;
        const startDate = parseDateToIso(item.startDate ?? item.tuNgay) || '';
        let endDate = parseDateToIso(item.endDate ?? item.denNgay) || '';
        if (startDate && endDate && !isValidDateRange(startDate, endDate)) {
          // Keep row editable in step "3. Kiểm tra & Sửa" instead of aborting the whole batch
          endDate = '';
        }
        const { startTime, endTime } = parseExamTimeRange(
          item.startTime ?? item.gioBatDau,
          item.endTime ?? item.gioKetThuc,
          item.time ?? item.gioHoc
        );
        const rawCa = Number(item.ca ?? item.caHoc) || 0;
        const ca = rawCa >= 1 && rawCa <= 5 ? rawCa : detectShiftFromTime(startTime, endTime);
        const startWeekFromDate = getWeekOfYearFromIsoDate(startDate) ?? 0;
        const endWeekFromDate = getWeekOfYearFromIsoDate(endDate) ?? startWeekFromDate;
        const rawFirstWeek = Number(item.firstWeek) || 0;
        const rawLastWeek = Number(item.lastWeek) || 0;
        const firstWeek = startWeekFromDate > 0 ? startWeekFromDate : rawFirstWeek;
        const lastWeek = endWeekFromDate > 0 ? endWeekFromDate : rawLastWeek;
        const weekType = parseWeekType(
          item.weekType ?? item.loaiTuan ?? item.weekText ?? item.weeks ?? item.tuanHoc
        );

        return {
          name,
          courseCode,
          credits: Number(item.credits ?? item.soTinChi) || 0,
          dayOfWeek,
          ca,
          room: String(item.room ?? item.phong ?? item.phongHoc ?? '')
            .trim()
            .slice(0, 80),
          startDate,
          endDate,
          firstWeek,
          lastWeek,
          weekType,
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
