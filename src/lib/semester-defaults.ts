import { toVnDateString } from '@/lib/timezone';

export function getDefaultSemesterName(date: Date = new Date()): string {
  const dateStr = toVnDateString(date);
  const [yearStr, monthStr] = dateStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);

  if (month >= 8) {
    return `Học kỳ 1 - ${year}-${year + 1}`;
  }
  if (month >= 6) {
    return `Học kỳ hè - ${year - 1}-${year}`;
  }
  return `Học kỳ 2 - ${year - 1}-${year}`;
}
