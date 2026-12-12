import { addVnDays, getVnDayOfWeek, parseVnDate, toVnDateString } from './timezone';

export type HolidayType = 'NATIONAL' | 'TET' | 'CUSTOM';
export type NationalDayAdjacent = 'none' | 'before' | 'after';

export interface HolidayRecord {
  id: string;
  name: string;
  startDate: string | Date;
  endDate: string | Date;
  type: HolidayType | string;
  isActive: boolean;
  autoShift?: boolean;
  systemKey?: string | null;
}

export interface HolidayTemplate {
  systemKey: string;
  name: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  type: HolidayType;
  autoShift: boolean;
  lunarNote?: string;
}

export const HOLIDAY_TYPE_LABELS: Record<HolidayType, string> = {
  NATIONAL: 'Lễ Quốc gia',
  TET: 'Tết Nguyên Đán',
  CUSTOM: 'Nghỉ tùy chỉnh',
};

// ============================================================================
// Thuật toán quy đổi Âm lịch -> Dương lịch Việt Nam (múi giờ UTC+7 / Asia/Ho_Chi_Minh)
// Dựa trên thuật toán thiên văn chuẩn (Jean Meeus / Hồ Ngọc Đức)
// ============================================================================

const PI = Math.PI;
const VN_TZ = 7;

function intFloor(d: number): number {
  return Math.floor(d);
}

function jdFromDate(dd: number, mm: number, yy: number): number {
  const a = intFloor((14 - mm) / 12);
  const y = yy + 4800 - a;
  const m = mm + 12 * a - 3;
  let jd =
    dd +
    intFloor((153 * m + 2) / 5) +
    365 * y +
    intFloor(y / 4) -
    intFloor(y / 100) +
    intFloor(y / 400) -
    32045;
  if (jd < 2299161) {
    jd = dd + intFloor((153 * m + 2) / 5) + 365 * y + intFloor(y / 4) - 32083;
  }
  return jd;
}

function jdToDate(jd: number): { day: number; month: number; year: number } {
  let a: number;
  let b: number;
  let c: number;
  if (jd > 2299160) {
    a = jd + 32044;
    b = intFloor((4 * a + 3) / 146097);
    c = a - intFloor((b * 146097) / 4);
  } else {
    b = 0;
    c = jd + 32082;
  }
  const d = intFloor((4 * c + 3) / 1461);
  const e = c - intFloor((1461 * d) / 4);
  const m = intFloor((5 * e + 2) / 153);
  const day = e - intFloor((153 * m + 2) / 5) + 1;
  const month = m + 3 - 12 * intFloor(m / 10);
  const year = b * 100 + d - 4800 + intFloor(m / 10);
  return { day, month, year };
}

function newMoon(k: number): number {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const dr = PI / 180;
  let Jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * T2 - 0.000000155 * T3;
  Jd1 = Jd1 + 0.00033 * Math.sin((166.56 + 132.87 * T - 0.009173 * T2) * dr);
  const M = 359.2242 + 29.10535608 * k - 0.0000333 * T2 - 0.00000347 * T3;
  const Mpr = 306.0253 + 385.81691806 * k + 0.0107306 * T2 + 0.00001236 * T3;
  const F = 21.2964 + 390.67050646 * k - 0.0016528 * T2 - 0.00000239 * T3;
  let C1 = (0.1734 - 0.000393 * T) * Math.sin(M * dr) + 0.0021 * Math.sin(2 * dr * M);
  C1 = C1 - 0.4068 * Math.sin(Mpr * dr) + 0.0161 * Math.sin(dr * 2 * Mpr);
  C1 = C1 - 0.0004 * Math.sin(dr * 3 * Mpr);
  C1 = C1 + 0.0104 * Math.sin(dr * 2 * F) - 0.0051 * Math.sin(dr * (M + Mpr));
  C1 = C1 - 0.0074 * Math.sin(dr * (M - Mpr)) + 0.0004 * Math.sin(dr * (2 * F + M));
  C1 = C1 - 0.0004 * Math.sin(dr * (2 * F - M)) - 0.0006 * Math.sin(dr * (2 * F + Mpr));
  C1 = C1 + 0.001 * Math.sin(dr * (2 * F - Mpr)) + 0.0005 * Math.sin(dr * (2 * Mpr + M));

  let deltat: number;
  if (T < -11) {
    deltat = 0.001 + 0.000839 * T + 0.0002261 * T2 - 0.00000845 * T3 - 0.000000081 * T * T3;
  } else {
    deltat = -0.000278 + 0.000265 * T + 0.000262 * T2;
  }
  return Jd1 + C1 - deltat;
}

function getNewMoonDay(k: number, timeZone: number = VN_TZ): number {
  return intFloor(newMoon(k) + 0.5 + timeZone / 24);
}

function sunLongitude(jdn: number): number {
  const T = (jdn - 2451545.0) / 36525;
  const T2 = T * T;
  const dr = PI / 180;
  const M = 357.5291 + 35999.0503 * T - 0.0001559 * T2 - 0.00000048 * T * T2;
  const L0 = 280.46645 + 36000.76983 * T + 0.0003032 * T2;
  let DL = (1.9146 - 0.004817 * T - 0.000014 * T2) * Math.sin(dr * M);
  DL = DL + (0.019993 - 0.000101 * T) * Math.sin(dr * 2 * M) + 0.00029 * Math.sin(dr * 3 * M);
  let L = L0 + DL;
  L = L * dr;
  L = L - PI * 2 * intFloor(L / (PI * 2));
  return L;
}

function getSunLongitude(dayNumber: number, timeZone: number = VN_TZ): number {
  return intFloor((sunLongitude(dayNumber - 0.5 - timeZone / 24) / PI) * 6);
}

function getLunarMonth11(yy: number, timeZone: number = VN_TZ): number {
  const off = jdFromDate(31, 12, yy) - 2415021;
  const k = intFloor(off / 29.530588853);
  let nm = getNewMoonDay(k, timeZone);
  const sunLong = getSunLongitude(nm, timeZone);
  if (sunLong >= 9) {
    nm = getNewMoonDay(k - 1, timeZone);
  }
  return nm;
}

function getLeapMonthOffset(a11: number, timeZone: number = VN_TZ): number {
  const k = intFloor((a11 - 2415021.076998695) / 29.530588853 + 0.5);
  let last = 0;
  let i = 1;
  let arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  do {
    last = arc;
    i++;
    arc = getSunLongitude(getNewMoonDay(k + i, timeZone), timeZone);
  } while (arc !== last && i < 14);
  return i - 1;
}

/**
 * Quy đổi ngày Âm lịch -> Dương lịch theo múi giờ Việt Nam (UTC+7).
 */
export function lunarToSolarVn(
  lunarDay: number,
  lunarMonth: number,
  lunarYear: number,
  isLeapMonth = false
): { year: number; month: number; day: number; iso: string } {
  let a11: number;
  let b11: number;
  if (lunarMonth < 11) {
    a11 = getLunarMonth11(lunarYear - 1, VN_TZ);
    b11 = getLunarMonth11(lunarYear, VN_TZ);
  } else {
    a11 = getLunarMonth11(lunarYear, VN_TZ);
    b11 = getLunarMonth11(lunarYear + 1, VN_TZ);
  }
  const k = intFloor(0.5 + (a11 - 2415021.076998695) / 29.530588853);
  let off = lunarMonth - 11;
  if (off < 0) {
    off += 12;
  }
  if (b11 - a11 > 365) {
    const leapOff = getLeapMonthOffset(a11, VN_TZ);
    let leapMonth = leapOff - 2;
    if (leapMonth < 0) {
      leapMonth += 12;
    }
    if (isLeapMonth && lunarMonth !== leapMonth) {
      throw new Error(`Năm âm lịch ${lunarYear} không có tháng ${lunarMonth} nhuận`);
    }
    if (isLeapMonth || off >= leapOff) {
      off += 1;
    }
  }
  const monthStart = getNewMoonDay(k + off, VN_TZ);
  const { day, month, year } = jdToDate(monthStart + lunarDay - 1);
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, iso };
}

// ============================================================================
// Danh sách ngày nghỉ lễ chính thức & gợi ý kỳ nghỉ Tết Việt Nam
// ============================================================================

/**
 * Tạo danh sách ngày lễ quốc gia Việt Nam cho 1 năm dương lịch:
 * 1. Tết Dương lịch (01/01)
 * 2. Giỗ Tổ Hùng Vương (10/03 Âm lịch -> quy đổi Dương lịch)
 * 3. Giải phóng miền Nam & Quốc tế Lao động (30/04 - 01/05)
 * 4. Quốc Khánh (02/09 + tùy chọn ngày liền kề 01/09 hoặc 03/09)
 */
export function getNationalHolidaysForYear(
  year: number,
  options?: { nationalDayAdjacent?: NationalDayAdjacent }
): HolidayTemplate[] {
  const adjacent = options?.nationalDayAdjacent ?? 'none';
  const hungKings = lunarToSolarVn(10, 3, year);

  let nationalDayStart = `${year}-09-02`;
  let nationalDayEnd = `${year}-09-02`;
  let nationalDayName = `Quốc Khánh 2/9 (${year})`;

  if (adjacent === 'before') {
    nationalDayStart = `${year}-09-01`;
    nationalDayEnd = `${year}-09-02`;
    nationalDayName = `Nghỉ lễ Quốc Khánh 1/9 - 2/9 (${year})`;
  } else if (adjacent === 'after') {
    nationalDayStart = `${year}-09-02`;
    nationalDayEnd = `${year}-09-03`;
    nationalDayName = `Nghỉ lễ Quốc Khánh 2/9 - 3/9 (${year})`;
  }

  return [
    {
      systemKey: `vn-${year}-new-year`,
      name: `Tết Dương lịch ${year}`,
      startDate: `${year}-01-01`,
      endDate: `${year}-01-01`,
      type: 'NATIONAL',
      autoShift: true,
    },
    {
      systemKey: `vn-${year}-hung-kings`,
      name: `Giỗ Tổ Hùng Vương ${year}`,
      startDate: hungKings.iso,
      endDate: hungKings.iso,
      type: 'NATIONAL',
      autoShift: true,
      lunarNote: `10/03 Âm lịch (${hungKings.day}/${hungKings.month}/${hungKings.year} DL)`,
    },
    {
      systemKey: `vn-${year}-reunification-labor`,
      name: `Giải phóng miền Nam & Quốc tế Lao động ${year}`,
      startDate: `${year}-04-30`,
      endDate: `${year}-05-01`,
      type: 'NATIONAL',
      autoShift: true,
    },
    {
      systemKey: `vn-${year}-national-day`,
      name: nationalDayName,
      startDate: nationalDayStart,
      endDate: nationalDayEnd,
      type: 'NATIONAL',
      autoShift: true,
    },
  ];
}

/**
 * Gợi ý kỳ nghỉ Tết Nguyên Đán cho 1 năm dương lịch (từ 28 tháng Chạp đến hết Mùng 5 Tết).
 * Người dùng có thể chỉnh lại ngày bắt đầu & kết thúc theo lịch thực tế của trường.
 */
export function getSuggestedTetBreakForYear(year: number): HolidayTemplate {
  const tetDay1 = lunarToSolarVn(1, 1, year);
  const tetDate = parseVnDate(tetDay1.iso);
  const start = addVnDays(tetDate, -2); // ~28/29 Tết
  const end = addVnDays(tetDate, 4); // Mùng 5 Tết
  return {
    systemKey: `vn-${year}-tet`,
    name: `Nghỉ Tết Nguyên Đán ${year}`,
    startDate: toVnDateString(start),
    endDate: toVnDateString(end),
    type: 'TET',
    autoShift: true,
    lunarNote: `Mùng 1 Tết: ${tetDay1.day}/${tetDay1.month}/${tetDay1.year} DL`,
  };
}

// ============================================================================
// Tra cứu ngày nghỉ & Tính toán giãn lịch tự động (Auto-skip / Auto-shift)
// ============================================================================

export function normalizeHolidayRange(holiday: HolidayRecord): {
  startYmd: string;
  endYmd: string;
} {
  const startYmd = toVnDateString(holiday.startDate);
  const endYmd = toVnDateString(holiday.endDate);
  return startYmd <= endYmd
    ? { startYmd, endYmd }
    : { startYmd: endYmd, endYmd: startYmd };
}

/**
 * Tìm tất cả kỳ nghỉ đang kích hoạt (isActive = true) bao phủ ngày dateYmd (YYYY-MM-DD).
 */
export function findHolidaysForDate<T extends HolidayRecord>(
  dateInput: string | Date,
  holidays: T[]
): T[] {
  const ymd =
    typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput)
      ? dateInput
      : toVnDateString(dateInput);

  return holidays.filter((h) => {
    if (!h.isActive) return false;
    const { startYmd, endYmd } = normalizeHolidayRange(h);
    return ymd >= startYmd && ymd <= endYmd;
  });
}

function getWeekNumberFromStart(currentDate: Date, startDate: Date): number {
  const startKey = toVnDateString(startDate);
  const currentKey = toVnDateString(currentDate);
  const s = new Date(`${startKey}T12:00:00+07:00`).getTime();
  const c = new Date(`${currentKey}T12:00:00+07:00`).getTime();
  const diffDays = Math.round((c - s) / 86400000);
  return Math.floor(diffDays / 7) + 1;
}

export interface HolidayAwareSessionPlan {
  /** Các buổi học thực tế (gồm buổi gốc không trùng lễ + buổi dời bù sau endDate) */
  regularDates: Date[];
  /** Các buổi gốc rơi vào ngày nghỉ lễ/Tết (được đánh dấu status = 'holiday') */
  holidayDates: Date[];
  /** Các buổi được tự động giãn lịch bù sau ngày kết thúc gốc */
  shiftedDates: Date[];
}

/**
 * Tính danh sách ngày học có xét đến ngày nghỉ lễ & kỳ nghỉ Tết:
 * - Buổi học rơi vào [startDate, endDate] của ngày nghỉ active -> đưa vào `holidayDates`.
 * - Nếu kỳ nghỉ đó bật `autoShift !== false` -> tự động giãn lịch bù thêm 1 buổi tương ứng
 *   sau `schedule.endDate` (cùng thứ trong tuần, giữ weekType và bỏ qua nếu ngày bù lại trùng lễ).
 */
export function computeHolidayAwareSessionPlan(params: {
  startDate: Date | string;
  endDate: Date | string;
  dayOfWeek: number;
  weekType: string;
  holidays: HolidayRecord[];
}): HolidayAwareSessionPlan {
  const startDate = parseVnDate(params.startDate);
  const endDate = parseVnDate(params.endDate);
  const activeHolidays = params.holidays.filter((h) => h.isActive);

  const plannedDates: Date[] = [];
  let current = parseVnDate(startDate);

  while (getVnDayOfWeek(current) !== params.dayOfWeek && current <= endDate) {
    current = addVnDays(current, 1);
  }

  const seenDateKeys = new Set<string>();
  while (current <= endDate) {
    const weekNumber = getWeekNumberFromStart(current, startDate);
    let shouldAdd = true;
    if (params.weekType === 'even' && weekNumber % 2 !== 0) shouldAdd = false;
    if (params.weekType === 'odd' && weekNumber % 2 === 0) shouldAdd = false;

    const dateKey = toVnDateString(current);
    if (shouldAdd && !seenDateKeys.has(dateKey)) {
      seenDateKeys.add(dateKey);
      plannedDates.push(parseVnDate(dateKey));
    }

    current = addVnDays(current, 7);
  }

  const regularDates: Date[] = [];
  const holidayDates: Date[] = [];
  let shiftsNeeded = 0;

  for (const planned of plannedDates) {
    const matchedHolidays = findHolidaysForDate(planned, activeHolidays);
    if (matchedHolidays.length > 0) {
      holidayDates.push(planned);
      if (matchedHolidays.some((h) => h.autoShift !== false)) {
        shiftsNeeded += 1;
      }
    } else {
      regularDates.push(planned);
    }
  }

  // Giãn lịch tự động sang các tuần kế tiếp sau endDate
  const shiftedDates: Date[] = [];
  if (shiftsNeeded > 0) {
    let cursor =
      plannedDates.length > 0
        ? addVnDays(plannedDates[plannedDates.length - 1], 7)
        : addVnDays(endDate, 1);

    while (getVnDayOfWeek(cursor) !== params.dayOfWeek) {
      cursor = addVnDays(cursor, 1);
    }

    let guard = 0;
    const MAX_EXTRA_WEEKS = 52;
    while (shiftedDates.length < shiftsNeeded && guard < MAX_EXTRA_WEEKS) {
      guard += 1;
      const weekNumber = getWeekNumberFromStart(cursor, startDate);
      let matchesWeekType = true;
      if (params.weekType === 'even' && weekNumber % 2 !== 0) matchesWeekType = false;
      if (params.weekType === 'odd' && weekNumber % 2 === 0) matchesWeekType = false;

      const dateKey = toVnDateString(cursor);
      if (
        matchesWeekType &&
        !seenDateKeys.has(dateKey) &&
        findHolidaysForDate(dateKey, activeHolidays).length === 0
      ) {
        seenDateKeys.add(dateKey);
        const shiftedDate = parseVnDate(dateKey);
        shiftedDates.push(shiftedDate);
        regularDates.push(shiftedDate);
      }

      cursor = addVnDays(cursor, 7);
    }
  }

  return { regularDates, holidayDates, shiftedDates };
}
