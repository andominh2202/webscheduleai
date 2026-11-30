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

/** OCR must provide a weekday label, never an ambiguous numeric index. */
export function parseOcrDay(value: unknown): number | null {
  const text = String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (['cn', 'chủ nhật', 'chu nhat'].includes(text)) return 0;
  const match = text.match(/^(?:thứ|thu|t)\s*([2-7])$/);
  return match ? Number(match[1]) - 1 : null;
}

/** Accept ISO YYYY-MM-DD or Vietnamese DD/MM/YYYY, not US MM/DD/YYYY. */
export function parseImportedDate(value: unknown): string | null {
  return parseDateToIso(value);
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
