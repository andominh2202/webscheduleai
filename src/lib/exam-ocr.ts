import {
  isValidTimeRange,
  normalizeTime24,
  parseDateToIso,
} from '@/lib/date-time-validation';
import { normalizeCourseMatchName } from '@/lib/schedule-import';

export type ExamOcrType = 'quiz' | 'midterm' | 'final' | 'other';

export interface ParsedExamOcrRow {
  courseCode: string;
  courseName: string;
  title: string;
  type: ExamOcrType;
  date: string; // ISO yyyy-MM-dd or ''
  startTime: string; // HH:mm or ''
  endTime: string; // HH:mm or ''
  examShift: string;
  room: string;
  location: string;
  examFormat: string;
  notes: string;
  needsReview: boolean;
  reviewReason?: string;
}

export interface ExamCourseCandidate {
  id: string;
  name: string;
  courseCode?: string | null;
}

export interface ExamCourseMatchResult {
  courseId: string;
  matchStatus: 'exact' | 'high' | 'ambiguous' | 'unmatched';
  reason?: string;
}

export const VIETNAMESE_EXAM_OCR_PROMPT = `Đọc ảnh bảng lịch thi đại học bằng tiếng Việt (có thể có ô gộp ngày thi/phòng thi, nhiều cột). Chỉ trả về đúng 1 JSON array hợp lệ, KHÔNG kèm markdown hay giải thích.

Mỗi phần tử trong JSON array tương ứng 1 dòng lịch thi với đúng các trường sau:
- maMon: mã học phần / mã môn học / mã lớp học phần (VD: "IT3080", "CSE703001"). Không lấy STT hay số báo danh; không có thì để "".
- tenMon: TÊN MÔN HỌC / TÊN HỌC PHẦN chính xác bằng tiếng Việt có dấu (VD: "Lập trình Web", "Cấu trúc dữ liệu và giải thuật"). TUYỆT ĐỐI KHÔNG lấy nhầm mã học phần, nhóm lớp (VD: "1-1-26(N04)", "N04", "L01"), phòng thi (VD: "A2.301", "ORA-01403"), ngày thi, ca thi hay hình thức thi để điền vào tenMon.
- title: tên kỳ thi ngắn gọn nếu ảnh có ghi rõ (VD: "Thi cuối kỳ", "Thi giữa kỳ", "Kiểm tra quá trình"); nếu bảng không ghi riêng thì để "".
- loaiKyThi: chỉ một trong "quiz" | "midterm" | "final" | "other" (cuối kỳ/kết thúc học phần -> "final", giữa kỳ -> "midterm", kiểm tra thường xuyên -> "quiz", không rõ -> "other").
- ngayThi: ngày thi, chép nguyên văn định dạng DD/MM/YYYY (tuyệt đối không đảo ngày và tháng, không chuyển sang MM/DD/YYYY). Nếu dòng nằm trong ô gộp ngày thi thì kế thừa ngày của ô gộp đó.
- caThi: ca thi nếu có (VD: "Ca 1", "Ca 2", "Sáng", "Chiều"), không có để "".
- gioBatDau: giờ bắt đầu thi dạng HH:mm (24h, VD "07:30"), không có để "".
- gioKetThuc: giờ kết thúc thi dạng HH:mm (24h, VD "09:00"), không có để "".
- gioThi: chuỗi giờ gốc nếu ảnh ghi gộp như "07:30 - 09:00" hoặc "7h30-9h00", không có để "".
- phongThi: phòng thi / giảng đường (VD: "A2.301", "P.405", "Hội trường A"), không có để "".
- diaDiem: cơ sở / tòa nhà / địa điểm thi nếu có, không có để "".
- hinhThucThi: hình thức thi nếu có (VD: "Tự luận", "Trắc nghiệm", "Vấn đáp", "Thực hành máy tính", "Đồ án"), không có để "".
- ghiChu: số báo danh (SBD), thời lượng làm bài, đề mở/đóng hoặc ghi chú khác, không có để "".

Quy tắc bắt buộc:
1. Không tự bịa hoặc suy đoán dữ liệu bị mờ/thiếu; trường không đọc được để chuỗi rỗng "".
2. Bỏ qua hàng tiêu đề cột, hàng tổng kết và ghi chú chung không phải lịch thi.
3. Giữ nguyên dấu tiếng Việt chuẩn cho tenMon, hinhThucThi, diaDiem, ghiChu.`;

const EXAM_FORMAT_ONLY_SET = new Set([
  'tu luan',
  'trac nghiem',
  'van dap',
  'thuc hanh',
  'do an',
  'tieu luan',
  'bao cao',
  'thi viet',
  'thi may',
  'online',
  'truc tuyen',
  'truc tiep',
]);

function normalizeCodeToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function tokenizeName(value: string): string[] {
  return normalizeCourseMatchName(value)
    .split(' ')
    .filter((token) => token.length > 0);
}

/**
 * Parse strings like "7h30 - 9h00", "07:30–09:00", "13h30", "Ca 1 (07:00 - 09:00)"
 * into strict 24h HH:mm startTime and endTime.
 */
export function parseExamTimeRange(
  rawStart: unknown,
  rawEnd: unknown,
  rawCombined?: unknown
): { startTime: string; endTime: string } {
  const normalizeFlexibleTime = (val: unknown): string => {
    const text = String(val ?? '').trim();
    if (!text) return '';
    const direct = normalizeTime24(text);
    if (direct) return direct;
    const hMatch = text.match(/(\d{1,2})\s*[hHgG]\s*(\d{0,2})/);
    if (hMatch) {
      const hh = hMatch[1];
      const mm = hMatch[2] ? hMatch[2].padStart(2, '0') : '00';
      return normalizeTime24(`${hh}:${mm}`) || '';
    }
    return '';
  };

  let startTime = normalizeFlexibleTime(rawStart);
  let endTime = normalizeFlexibleTime(rawEnd);

  if ((!startTime || !endTime) && rawCombined) {
    const combined = String(rawCombined).trim();
    const matches = Array.from(
      combined.matchAll(/(\d{1,2})\s*(?:[:hHgG])\s*(\d{2})|(\d{1,2})\s*[hHgG](?!\d)/g)
    )
      .map((m) => {
        const hh = m[1] ?? m[3];
        const mm = m[2] ?? '00';
        return normalizeTime24(`${hh}:${mm}`) || '';
      })
      .filter(Boolean);

    if (!startTime && matches[0]) startTime = matches[0];
    if (!endTime && matches[1]) endTime = matches[1];
  }

  if (startTime && endTime && !isValidTimeRange(startTime, endTime)) {
    endTime = '';
  }

  return { startTime, endTime };
}

export function normalizeExamOcrType(
  rawType: unknown,
  title: string,
  notes: string
): ExamOcrType {
  const t = String(rawType ?? '').trim().toLowerCase();
  if (t === 'quiz' || t === 'midterm' || t === 'final' || t === 'other') return t;
  const combined = normalizeCourseMatchName(`${t} ${title} ${notes}`);
  if (combined.includes('giua ky') || combined.includes('midterm')) return 'midterm';
  if (combined.includes('kiem tra') || combined.includes('thuong xuyen') || combined.includes('quiz')) {
    return 'quiz';
  }
  if (
    combined.includes('cuoi ky') ||
    combined.includes('ket thuc') ||
    combined.includes('het mon') ||
    combined.includes('final')
  ) {
    return 'final';
  }
  return 'final';
}

/**
 * Detect when OCR accidentally put a course/class code, room number, date, shift,
 * or exam format into the courseName field.
 */
export function detectSuspiciousCourseName(
  courseName: string,
  courseCode = '',
  room = ''
): string | null {
  const trimmed = courseName.trim();
  if (!trimmed) return 'Không đọc được tên môn học từ ảnh';

  const normalized = normalizeCourseMatchName(trimmed);
  if (!normalized || normalized.length < 2) {
    return 'Tên môn học quá ngắn hoặc không rõ';
  }

  // Matches only digits/punctuation or a date
  if (/^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(trimmed) || /^\d+$/.test(trimmed)) {
    return 'OCR đọc nhầm số thứ tự hoặc ngày thi vào tên môn';
  }

  // Matches exam shift only (e.g. "Ca 1", "Ca 2")
  if (/^ca\s*\d+$/i.test(normalized)) {
    return 'OCR đọc nhầm ca thi vào tên môn';
  }

  // Matches exam format only (e.g. "Tự luận", "Trắc nghiệm")
  if (EXAM_FORMAT_ONLY_SET.has(normalized)) {
    return 'OCR đọc nhầm hình thức thi vào tên môn';
  }

  // Matches room or courseCode identically
  if (room && normalizeCodeToken(trimmed) === normalizeCodeToken(room)) {
    return 'OCR đọc nhầm phòng thi vào tên môn';
  }
  if (courseCode && normalizeCodeToken(trimmed) === normalizeCodeToken(courseCode)) {
    return 'OCR đọc nhầm mã học phần vào tên môn';
  }

  // Looks like a pure alphanumeric code/room token with no spaces (e.g. "IT3080", "ORA-01403", "1-1-26(N04)", "A2.301")
  if (
    !/\s/.test(trimmed) &&
    /\d/.test(trimmed) &&
    /^[A-Za-z0-9._()/-]+$/.test(trimmed) &&
    trimmed.length <= 24
  ) {
    return 'Tên môn có dạng mã lớp/mã học phần hoặc phòng thi, cần kiểm tra lại';
  }

  return null;
}

function findBalancedJsonArray(text: string): unknown[] | null {
  for (let start = text.indexOf('['); start !== -1; start = text.indexOf('[', start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '[') {
        depth += 1;
      } else if (ch === ']') {
        depth -= 1;
        if (depth === 0) {
          try {
            const candidate = JSON.parse(text.slice(start, i + 1));
            if (Array.isArray(candidate)) return candidate;
          } catch {
            // Try next '[' occurrence
          }
          break;
        }
      }
    }
  }
  return null;
}

export function extractJsonArrayFromLlm(rawText: string): unknown[] | null {
  const withoutThink = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '');
  const cleaned = withoutThink
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (!cleaned) return null;

  const unwrapObjectArray = (val: unknown): unknown[] | null => {
    if (Array.isArray(val)) return val;
    if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      for (const key of ['rows', 'exams', 'courses', 'schedules', 'items', 'data']) {
        if (Array.isArray(obj[key])) {
          return obj[key] as unknown[];
        }
      }
    }
    return null;
  };

  try {
    const direct = JSON.parse(cleaned);
    const unwrapped = unwrapObjectArray(direct);
    if (unwrapped) return unwrapped;
  } catch {
    // Fall through to bracket extraction
  }

  const balanced = findBalancedJsonArray(cleaned);
  if (balanced) return balanced;

  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      const sliced = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(sliced)) return sliced;
    } catch {
      // Fall through to object extraction
    }
  }

  const objStart = cleaned.indexOf('{');
  const objEnd = cleaned.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    try {
      const slicedObj = JSON.parse(cleaned.slice(objStart, objEnd + 1));
      return unwrapObjectArray(slicedObj);
    } catch {
      return null;
    }
  }

  return null;
}

function pickStr(item: Record<string, unknown>, keys: string[], maxLen: number): string {
  for (const key of keys) {
    const val = item[key];
    if (val !== undefined && val !== null) {
      const text = String(val).trim();
      if (text) return text.slice(0, maxLen);
    }
  }
  return '';
}

export function parseExamOcrRows(rawItems: unknown[], maxRows = 80): ParsedExamOcrRow[] {
  return rawItems
    .slice(0, maxRows)
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry))
    .map((item) => {
      const courseCode = pickStr(item, ['maMon', 'courseCode', 'maHocPhan', 'code'], 80);
      const courseName = pickStr(item, ['tenMon', 'courseName', 'tenHocPhan', 'name'], 150);
      const examShift = pickStr(item, ['caThi', 'examShift', 'shift', 'ca'], 40);
      const room = pickStr(item, ['phongThi', 'room'], 80);
      const location = pickStr(item, ['diaDiem', 'location', 'coSo'], 120);
      const examFormat = pickStr(item, ['hinhThucThi', 'examFormat', 'format'], 80);
      const rawNotes = pickStr(item, ['ghiChu', 'notes', 'note'], 400);
      const rawTitle = pickStr(item, ['title', 'tenKyThi'], 150);
      const rawDate = pickStr(item, ['ngayThi', 'date'], 40);

      const { startTime, endTime } = parseExamTimeRange(
        item.gioBatDau ?? item.startTime,
        item.gioKetThuc ?? item.endTime,
        item.gioThi ?? item.time ?? examShift
      );

      const date = parseDateToIso(rawDate) || '';
      const noteParts: string[] = [];
      if (examFormat) noteParts.push(`Hình thức: ${examFormat}`);
      if (examShift && !examShift.includes(':')) noteParts.push(examShift);
      if (rawNotes) {
        const lowerExisting = noteParts.join(' ').toLowerCase();
        if (!lowerExisting.includes(rawNotes.toLowerCase())) {
          noteParts.push(rawNotes);
        }
      }
      const notes = noteParts.join(' · ').slice(0, 500);

      const type = normalizeExamOcrType(
        item.loaiKyThi ?? item.type,
        rawTitle,
        `${examFormat} ${rawNotes}`
      );

      const suspiciousReason = detectSuspiciousCourseName(courseName, courseCode, room);
      const defaultTitle =
        courseName && !suspiciousReason
          ? type === 'midterm'
            ? `Thi giữa kỳ ${courseName}`
            : type === 'quiz'
              ? `Kiểm tra ${courseName}`
              : `Thi cuối kỳ ${courseName}`
          : type === 'midterm'
            ? 'Thi giữa kỳ'
            : type === 'quiz'
              ? 'Kiểm tra'
              : 'Thi cuối kỳ';

      const title = rawTitle || defaultTitle;

      return {
        courseCode,
        courseName,
        title,
        type,
        date,
        startTime,
        endTime,
        examShift,
        room,
        location,
        examFormat,
        notes,
        needsReview: Boolean(suspiciousReason || !date),
        reviewReason: suspiciousReason || (!date ? 'Thiếu hoặc sai định dạng ngày thi' : undefined),
      };
    })
    .filter((row) => Boolean(row.courseName || row.courseCode || row.date || row.room));
}

function tokenSimilarity(aTokens: string[], bTokens: string[]): number {
  if (aTokens.length === 0 || bTokens.length === 0) return 0;
  const setA = new Set(aTokens);
  const setB = new Set(bTokens);
  let overlap = 0;
  for (const token of setA) {
    if (setB.has(token)) overlap += 1;
  }
  return (2 * overlap) / (setA.size + setB.size);
}

/**
 * Conservative course matcher for OCR exam rows:
 * - Never forces a match when confidence is low or ambiguous.
 * - Never collapses shared cohort codes (e.g. "1-1-26(N04)") onto a different subject.
 * - Never blindly selects courses[0] when DB has 1 course.
 */
export function matchExamCourse(
  ocrRow: { courseCode?: string; courseName?: string },
  courses: ExamCourseCandidate[]
): ExamCourseMatchResult {
  if (courses.length === 0) {
    return { courseId: '', matchStatus: 'unmatched', reason: 'Chưa có môn học nào trong học kỳ' };
  }

  const rawCode = String(ocrRow.courseCode ?? '').trim();
  const rawName = String(ocrRow.courseName ?? '').trim();
  const normCode = normalizeCodeToken(rawCode);
  const normName = normalizeCourseMatchName(rawName);
  const nameTokens = tokenizeName(rawName);
  const suspiciousName = rawName ? detectSuspiciousCourseName(rawName, rawCode) : null;

  // 1. Exact normalized course name match (strongest signal when name is valid)
  if (normName.length >= 3 && !suspiciousName) {
    const exactNameMatches = courses.filter(
      (c) => normalizeCourseMatchName(c.name) === normName
    );
    if (exactNameMatches.length === 1) {
      return { courseId: exactNameMatches[0].id, matchStatus: 'exact' };
    }
    if (exactNameMatches.length > 1) {
      if (normCode.length >= 3) {
        const narrowed = exactNameMatches.filter(
          (c) => normalizeCodeToken(c.courseCode || '') === normCode
        );
        if (narrowed.length === 1) {
          return { courseId: narrowed[0].id, matchStatus: 'exact' };
        }
      }
      return {
        courseId: '',
        matchStatus: 'ambiguous',
        reason: 'Có nhiều môn trùng tên trong hệ thống, hãy chọn thủ công',
      };
    }
  }

  // 2. Exact courseCode match (only when unambiguous AND consistent with OCR courseName)
  if (normCode.length >= 3) {
    const exactCodeMatches = courses.filter(
      (c) => normalizeCodeToken(c.courseCode || '') === normCode
    );
    if (exactCodeMatches.length === 1) {
      const candidate = exactCodeMatches[0];
      if (!normName || suspiciousName) {
        return { courseId: candidate.id, matchStatus: 'high' };
      }
      const sim = tokenSimilarity(nameTokens, tokenizeName(candidate.name));
      if (sim >= 0.5) {
        return { courseId: candidate.id, matchStatus: 'high' };
      }
      return {
        courseId: '',
        matchStatus: 'unmatched',
        reason: `Mã "${rawCode}" khớp "${candidate.name}" nhưng tên OCR đọc là "${rawName}" — cần xác nhận`,
      };
    }
    if (exactCodeMatches.length > 1 && normName && !suspiciousName) {
      // Shared cohort code (e.g. 1-1-26(N04)) -> disambiguate strictly by courseName similarity
      const scored = exactCodeMatches
        .map((c) => ({ course: c, score: tokenSimilarity(nameTokens, tokenizeName(c.name)) }))
        .sort((a, b) => b.score - a.score);
      const best = scored[0];
      const second = scored[1];
      if (best && best.score >= 0.8 && (!second || best.score - second.score >= 0.15)) {
        return { courseId: best.course.id, matchStatus: 'high' };
      }
      return {
        courseId: '',
        matchStatus: 'ambiguous',
        reason: 'Nhiều môn dùng chung mã học phần/nhóm lớp, hãy chọn đúng môn',
      };
    }
  }

  // 3. High-confidence token similarity on valid course name (never loose includes)
  if (normName.length >= 4 && !suspiciousName && nameTokens.length > 0) {
    const scored = courses
      .map((c) => ({ course: c, score: tokenSimilarity(nameTokens, tokenizeName(c.name)) }))
      .sort((a, b) => b.score - a.score);

    const best = scored[0];
    const second = scored[1];
    if (best && best.score >= 0.8 && (!second || best.score - second.score >= 0.15)) {
      return { courseId: best.course.id, matchStatus: 'high' };
    }
  }

  return {
    courseId: '',
    matchStatus: 'unmatched',
    reason: rawName
      ? `Chưa tìm thấy môn khớp chắc chắn cho "${rawName}", hãy chọn thủ công`
      : 'Chưa xác định được môn học, hãy chọn thủ công',
  };
}
