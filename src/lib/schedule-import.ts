import { normalizeTime24, parseDateToIso } from './date-time-validation';

/** Strict, timezone-independent parsing for timetable imports. */
export function parseImportedDay(value: unknown): number | null {
  const text = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (['cn', 'chủ nhật', 'chu nhat', '0', '8'].includes(text)) return 0;
  // CSV columns use the app's internal index: 1=Mon, ..., 6=Sat.
  if (/^[1-6]$/.test(text)) return Number(text);
  const match = text.match(/^(?:thứ|thu|t)\s*([2-7])$/);
  return match ? Number(match[1]) - 1 : null;
}

const OCR_SPELLED_DAYS: Record<string, number> = {
  'thứ hai': 1,
  'thu hai': 1,
  'thứ ba': 2,
  'thu ba': 2,
  'thứ tư': 3,
  'thu tu': 3,
  'thứ năm': 4,
  'thu nam': 4,
  'thứ sáu': 5,
  'thu sau': 5,
  'thứ bảy': 6,
  'thu bay': 6,
};

/** OCR must provide a weekday label, never an ambiguous numeric index. */
export function parseOcrDay(value: unknown): number | null {
  const text = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (['cn', 'chủ nhật', 'chu nhat'].includes(text)) return 0;
  if (text in OCR_SPELLED_DAYS) return OCR_SPELLED_DAYS[text];
  const match = text.match(/^(?:thứ|thu|t)\s*([2-7])$/);
  return match ? Number(match[1]) - 1 : null;
}

/** Accept ISO YYYY-MM-DD or Vietnamese DD/MM/YYYY, not US MM/DD/YYYY. */
export function parseImportedDate(value: unknown): string | null {
  return parseDateToIso(value);
}

export type ScheduleWeekType = 'all' | 'even' | 'odd';

/**
 * Normalize schedule week recurrence ("all" | "even" | "odd") from OCR text,
 * CSV cells, or API inputs (supports English/Vietnamese labels and explicit
 * alternating week lists like "2,4,6,8" or "1,3,5,7", while keeping hyphen
 * ranges like "2-8" as "all").
 */
export function parseWeekType(value: unknown): ScheduleWeekType {
  const raw = String(value ?? '').trim();
  if (!raw) return 'all';

  const normalized = raw
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  if (
    normalized === 'even' ||
    normalized === 'chan' ||
    normalized === 'tuan chan' ||
    /\b(?:even|chan)\b/.test(normalized)
  ) {
    return 'even';
  }

  if (
    normalized === 'odd' ||
    normalized === 'le' ||
    normalized === 'tuan le' ||
    /\b(?:odd|le)\b/.test(normalized)
  ) {
    return 'odd';
  }

  if (
    normalized === 'all' ||
    normalized === 'tat ca' ||
    normalized === 'hang tuan'
  ) {
    return 'all';
  }

  // Infer parity from explicit comma/semicolon-separated week lists (e.g. "2,4,6,8" or "Tuần 1,3,5,7")
  // Never infer from hyphenated ranges like "2-8" (those mean consecutive weeks).
  const stripped = normalized.replace(/^(?:tuan|week|w)\s*/i, '').trim();
  if (!/[-–—]/.test(stripped) && /^\d+(?:\s*[,;]\s*\d+)+$/.test(stripped)) {
    const nums = stripped
      .split(/[,;]/)
      .map((part) => Number(part.trim()))
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 53);
    if (nums.length >= 2) {
      if (nums.every((n) => n % 2 === 0)) return 'even';
      if (nums.every((n) => n % 2 === 1)) return 'odd';
    }
  }

  return 'all';
}

/** Normalize 24-hour clock times (e.g. 7:00 -> 07:00), rejecting invalid hours/minutes. */
export function parseImportedTime(value: unknown): string | null {
  return normalizeTime24(value);
}

/** Normalize course name for matching so cohorts sharing a tag don't collapse distinct courses. */
export function normalizeCourseMatchName(value: string): string {
  return value
    .trim()
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Build deduplication key pairing courseCode and normalized course name. */
export function makeCourseMatchKey(courseCode: string, courseName: string): string {
  return `${courseCode.trim().toLowerCase()}::${normalizeCourseMatchName(courseName)}`;
}

/** Generate a fallback course code from course name when OCR did not extract one. */
export function deriveCourseCode(courseName: string, rowIndex: number): string {
  const words = normalizeCourseMatchName(courseName).split(' ').filter(Boolean);
  const initials = words
    .slice(0, 6)
    .map((word) => (word.length <= 2 && /^\d+$/.test(word) ? word : word[0]))
    .join('')
    .toUpperCase();
  if (initials.length >= 2) return initials;
  const compact = words.join('').toUpperCase().slice(0, 8);
  return compact || `MH${rowIndex + 1}`;
}

export interface ShiftPeriod {
  start: string;
  end: string;
}

export const DEFAULT_SHIFT_PERIODS: Record<number, ShiftPeriod> = {
  1: { start: '07:00', end: '09:25' },
  2: { start: '09:35', end: '12:00' },
  3: { start: '13:00', end: '15:25' },
  4: { start: '15:35', end: '18:00' },
  5: { start: '18:15', end: '21:00' },
};

function parseMinutes(timeStr?: string | null): number | null {
  const normalized = normalizeTime24(timeStr);
  if (!normalized) return null;
  const [h, m] = normalized.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Infer class shift (Ca 1..5) from start/end time.
 * Returns 0 when the time range spans multiple shifts or doesn't match any standard shift.
 */
export function detectShiftFromTime(
  startTime?: string | null,
  endTime?: string | null,
  periods: Record<number, ShiftPeriod> = DEFAULT_SHIFT_PERIODS
): number {
  const startM = parseMinutes(startTime);
  const endM = parseMinutes(endTime);
  if (startM === null || endM === null || endM <= startM) return 0;

  // 1. Exact match against configured shift periods
  for (const ca of [1, 2, 3, 4, 5]) {
    const p = periods[ca] ?? DEFAULT_SHIFT_PERIODS[ca];
    const ps = parseMinutes(p.start);
    const pe = parseMinutes(p.end);
    if (ps !== null && pe !== null && startM === ps && endM === pe) {
      return ca;
    }
  }

  // 2. Tolerance match (±20 minutes on both boundaries)
  let bestCa = 0;
  let bestDiff = Infinity;
  for (const ca of [1, 2, 3, 4, 5]) {
    const p = periods[ca] ?? DEFAULT_SHIFT_PERIODS[ca];
    const ps = parseMinutes(p.start);
    const pe = parseMinutes(p.end);
    if (ps === null || pe === null) continue;
    const ds = Math.abs(startM - ps);
    const de = Math.abs(endM - pe);
    if (ds <= 20 && de <= 20 && ds + de < bestDiff) {
      bestDiff = ds + de;
      bestCa = ca;
    }
  }
  if (bestCa > 0) return bestCa;

  // 3. Band fallback for partial shifts (e.g., 2-period or 4-period classes within a single shift)
  if (startM >= 390 && startM < 540 && endM <= 615) return 1; // 06:30–10:15
  if (startM >= 510 && startM < 690 && endM <= 750) return 2; // 08:30–12:30
  if (startM >= 750 && startM < 900 && endM <= 960) return 3; // 12:30–16:00
  if (startM >= 900 && startM < 1050 && endM <= 1110) return 4; // 15:00–18:30
  if (startM >= 1080 && startM <= 1230 && endM <= 1290) return 5; // 18:00–21:30

  return 0;
}

export function getShiftShortLabel(ca: number): string {
  return ca >= 1 && ca <= 5 ? `Ca ${ca}` : '';
}

/** ISO-8601 week of year (1..53, Monday-based) from YYYY-MM-DD, timezone-independent. */
export function getWeekOfYearFromIsoDate(isoDate?: string | null): number | null {
  const parsed = parseDateToIso(isoDate);
  if (!parsed) return null;
  const [y, m, d] = parsed.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const dow = utc.getUTCDay() || 7;
  // Move to Thursday of the same ISO week to determine the ISO week-year
  utc.setUTCDate(utc.getUTCDate() + 4 - dow);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

function isoDateFromUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getIsoWeekMondayUtc(year: number, week: number): Date {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const dow = jan4.getUTCDay() || 7;
  const week1MonMs = jan4.getTime() - (dow - 1) * 86400000;
  return new Date(week1MonMs + (week - 1) * 7 * 86400000);
}

/** Convert an ISO week-of-year range (1..53) to Monday..Sunday YYYY-MM-DD dates. */
export function getDateRangeFromWeekRange(
  firstWeek: number,
  lastWeek: number,
  baseYear = new Date().getFullYear()
): { startDate: string; endDate: string } | null {
  if (
    !Number.isInteger(firstWeek) ||
    !Number.isInteger(lastWeek) ||
    firstWeek < 1 ||
    firstWeek > 53 ||
    lastWeek < 1 ||
    lastWeek > 53
  ) {
    return null;
  }
  const startMon = getIsoWeekMondayUtc(baseYear, firstWeek);
  const endYear = lastWeek < firstWeek ? baseYear + 1 : baseYear;
  const endMon = getIsoWeekMondayUtc(endYear, lastWeek);
  const endSun = new Date(endMon.getTime() + 6 * 86400000);
  return {
    startDate: isoDateFromUtc(startMon),
    endDate: isoDateFromUtc(endSun),
  };
}

export interface MergeableOcrRow {
  name: string;
  courseCode: string;
  credits: number;
  dayOfWeek: number;
  ca: number;
  room: string;
  startDate: string;
  endDate: string;
  firstWeek: number;
  lastWeek: number;
  weekType?: ScheduleWeekType;
  startTime: string;
  endTime: string;
  needsSchedule?: boolean;
}

function normalizeCodeForMerge(code: string): string {
  return code.trim().toLowerCase().replace(/\s+/g, '');
}

function ocrRowsReferToSameCourse(a: MergeableOcrRow, b: MergeableOcrRow): boolean {
  const codeA = normalizeCodeForMerge(a.courseCode);
  const codeB = normalizeCodeForMerge(b.courseCode);
  const nameA = normalizeCourseMatchName(a.name);
  const nameB = normalizeCourseMatchName(b.name);

  if (codeA && codeB) {
    if (codeA === codeB) return true;
    // Match lab/section suffix such as 1-1-26(N27.BT1) with parent 1-1-26(N27) when names match
    const baseA = codeA.replace(/\.[^.)]+(\)?)$/, '$1');
    const baseB = codeB.replace(/\.[^.)]+(\)?)$/, '$1');
    if (baseA === baseB && (!nameA || !nameB || nameA === nameB)) return true;
  }

  return Boolean(nameA && nameB && nameA === nameB);
}

function hasScheduleSlot(row: MergeableOcrRow): boolean {
  return row.dayOfWeek >= 0 || row.ca > 0 || Boolean(row.startTime && row.endTime);
}

function enrichTargetRow(target: MergeableOcrRow, source: MergeableOcrRow): MergeableOcrRow {
  const startDate = target.startDate || source.startDate;
  const endDate = target.endDate || source.endDate;
  const firstWeek = target.firstWeek > 0 ? target.firstWeek : source.firstWeek;
  const lastWeek = target.lastWeek > 0 ? target.lastWeek : source.lastWeek;
  const startTime = target.startTime || source.startTime;
  const endTime = target.endTime || source.endTime;
  const ca =
    target.ca >= 1 && target.ca <= 5
      ? target.ca
      : source.ca >= 1 && source.ca <= 5
        ? source.ca
        : detectShiftFromTime(startTime, endTime);

  const weekType: ScheduleWeekType =
    target.weekType && target.weekType !== 'all'
      ? target.weekType
      : source.weekType && source.weekType !== 'all'
        ? source.weekType
        : 'all';

  return {
    ...target,
    name: target.name || source.name,
    courseCode: target.courseCode || source.courseCode,
    credits: target.credits > 0 ? target.credits : source.credits,
    room: target.room || source.room,
    startDate,
    endDate,
    firstWeek,
    lastWeek,
    weekType,
    startTime,
    endTime,
    ca,
    needsSchedule: target.dayOfWeek < 0 || (!ca && (!startTime || !endTime)),
  };
}

/**
 * Merge rows extracted across multiple OCR images (e.g., weekly grid + course registration date list).
 * Copies missing date/week/credit metadata into matching scheduled rows and deduplicates identical slots.
 */
export function mergeOcrScheduleRows<T extends MergeableOcrRow>(rows: T[]): T[] {
  const scheduled: T[] = [];
  const metadataOnly: T[] = [];

  for (const row of rows) {
    if (hasScheduleSlot(row)) {
      const existingIdx = scheduled.findIndex(
        (item) =>
          ocrRowsReferToSameCourse(item, row) &&
          item.dayOfWeek === row.dayOfWeek &&
          item.startTime === row.startTime &&
          item.endTime === row.endTime
      );
      if (existingIdx >= 0) {
        scheduled[existingIdx] = enrichTargetRow(scheduled[existingIdx], row) as T;
      } else {
        scheduled.push({ ...row });
      }
    } else {
      metadataOnly.push({ ...row });
    }
  }

  const unmatchedMeta: T[] = [];
  for (const meta of metadataOnly) {
    let matched = false;
    for (let i = 0; i < scheduled.length; i++) {
      if (ocrRowsReferToSameCourse(scheduled[i], meta)) {
        scheduled[i] = enrichTargetRow(scheduled[i], meta) as T;
        matched = true;
      }
    }
    if (!matched) {
      unmatchedMeta.push(meta);
    }
  }

  return [...scheduled, ...unmatchedMeta];
}
