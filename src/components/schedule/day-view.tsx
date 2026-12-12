'use client';

import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { vi } from 'date-fns/locale';
import {
  Calendar as CalendarIcon,
  CalendarOff,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Eye,
  EyeOff,
  FilterX,
  GraduationCap,
  MapPin,
  Moon,
  PartyPopper,
  Sparkles,
  Sun,
  Sunset,
  User,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  addVnDays,
  getVnDayOfWeek,
  getVnNowHHMM,
  getVnWeekBounds,
  parseVnDate,
  toVnDateString,
} from '@/lib/timezone';
import { cn, formatShortDate, SESSION_STATUS_LABELS } from '@/lib/utils';
import {
  DEFAULT_SHIFT_PERIODS,
  detectShiftFromTime,
  type ShiftPeriod,
} from '@/lib/schedule-import';
import {
  findHolidaysForDate,
  HOLIDAY_TYPE_LABELS,
  type HolidayRecord,
  type HolidayType,
} from '@/lib/vn-holidays';
import { getCoursePalette, type WeekViewSession } from './week-view';

export interface DayViewProps {
  sessions: WeekViewSession[];
  holidays: HolidayRecord[];
  loading?: boolean;
  active?: boolean;
  selectedSessionId?: string | null;
  hasActiveFilter?: boolean;
  classPeriods?: Record<number, ShiftPeriod>;
  onClearFilter?: () => void;
  onOpenMakeup?: () => void;
  onOpenHolidays?: () => void;
  onSelectSession: (sessionId: string) => void;
  onDateRangeChange?: (startDate: Date, endDate: Date) => void;
}

type DayPeriodKey = 'morning' | 'afternoon' | 'evening';

const DAY_PERIOD_META: Record<
  DayPeriodKey,
  {
    label: string;
    subtitle: string;
    icon: typeof Sun;
    badgeClass: string;
    headerClass: string;
  }
> = {
  morning: {
    label: 'Buổi Sáng',
    subtitle: 'Trước 12:00',
    icon: Sun,
    badgeClass:
      'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
    headerClass: 'text-amber-700 dark:text-amber-300',
  },
  afternoon: {
    label: 'Buổi Chiều',
    subtitle: '12:00 – 17:59',
    icon: Sunset,
    badgeClass:
      'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
    headerClass: 'text-sky-700 dark:text-sky-300',
  },
  evening: {
    label: 'Buổi Tối',
    subtitle: 'Từ 18:00',
    icon: Moon,
    badgeClass:
      'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
    headerClass: 'text-indigo-700 dark:text-indigo-300',
  },
};

const WEEKDAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

function normalizeTime(timeStr?: string | null): string {
  if (!timeStr) return '00:00';
  const [h = '00', m = '00'] = timeStr.split(':');
  return `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
}

function classifyDayPeriod(session: WeekViewSession): DayPeriodKey {
  const sp = session.schedule?.startPeriod;
  if (typeof sp === 'number' && sp > 0) {
    if (sp <= 5) return 'morning';
    if (sp <= 10) return 'afternoon';
    return 'evening';
  }
  const t = normalizeTime(session.startTime);
  if (t < '12:00') return 'morning';
  if (t < '18:00') return 'afternoon';
  return 'evening';
}

function buildShiftAndPeriodLabel(
  session: WeekViewSession,
  classPeriods: Record<number, ShiftPeriod>
): string | null {
  const parts: string[] = [];
  const shift = detectShiftFromTime(session.startTime, session.endTime, classPeriods);
  if (shift > 0) {
    parts.push(`Ca ${shift}`);
  }
  const sp = session.schedule?.startPeriod;
  const np = session.schedule?.numPeriods;
  if (typeof sp === 'number' && sp > 0) {
    if (typeof np === 'number' && np > 1) {
      parts.push(`Tiết ${sp}–${sp + np - 1}`);
    } else {
      parts.push(`Tiết ${sp}`);
    }
  }
  return parts.length > 0 ? parts.join(' • ') : null;
}

export function DayViewSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="Đang tải lịch ngày">
      <div className="rounded-xl border bg-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="h-7 w-56 rounded bg-muted/80" />
          <div className="h-9 w-40 rounded bg-muted/70" />
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {Array.from({ length: 7 }).map((_, i) => (
            <div key={i} className="h-14 rounded-lg bg-muted/60" />
          ))}
        </div>
      </div>
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="rounded-xl border bg-card p-4 h-24" />
        ))}
      </div>
    </div>
  );
}

export function DayView({
  sessions,
  holidays,
  loading = false,
  active = true,
  selectedSessionId,
  hasActiveFilter = false,
  classPeriods = DEFAULT_SHIFT_PERIODS,
  onClearFilter,
  onOpenMakeup,
  onOpenHolidays,
  onSelectSession,
  onDateRangeChange,
}: DayViewProps) {
  const todayYmd = useMemo(() => toVnDateString(new Date()), []);
  const [selectedYmd, setSelectedYmd] = useState<string>(todayYmd);
  const [showHolidaySessions, setShowHolidaySessions] = useState<boolean>(false);

  const selectedDate = useMemo(() => parseVnDate(selectedYmd), [selectedYmd]);
  const weekBounds = useMemo(() => getVnWeekBounds(selectedDate), [selectedDate]);
  const weekStartYmd = useMemo(() => toVnDateString(weekBounds.start), [weekBounds.start]);
  const weekEndYmd = useMemo(() => toVnDateString(weekBounds.end), [weekBounds.end]);

  // Fetch the whole week containing the selected date so tapping any day in the week strip is instant
  useEffect(() => {
    if (!active || !onDateRangeChange) return;
    onDateRangeChange(parseVnDate(weekStartYmd), parseVnDate(weekEndYmd));
  }, [active, onDateRangeChange, weekStartYmd, weekEndYmd]);

  // Build 7-day strip (Mon -> Sun)
  const weekDays = useMemo(() => {
    const start = parseVnDate(weekStartYmd);
    const countsByDay = new Map<string, number>();
    for (const s of sessions) {
      if (s.status === 'holiday') continue;
      const key = toVnDateString(s.date);
      countsByDay.set(key, (countsByDay.get(key) ?? 0) + 1);
    }

    return Array.from({ length: 7 }, (_, i) => {
      const d = addVnDays(start, i);
      const ymd = toVnDateString(d);
      const dayOfWeek = getVnDayOfWeek(d);
      const dayHolidays = findHolidaysForDate(ymd, holidays);
      return {
        ymd,
        dayNumber: Number(ymd.slice(8, 10)),
        weekdayLabel: WEEKDAY_SHORT[dayOfWeek],
        isToday: ymd === todayYmd,
        isSelected: ymd === selectedYmd,
        classCount: dayHolidays.length > 0 ? 0 : countsByDay.get(ymd) ?? 0,
        hasHoliday: dayHolidays.length > 0,
      };
    });
  }, [weekStartYmd, sessions, holidays, todayYmd, selectedYmd]);

  const activeHolidaysOnDay = useMemo(
    () => findHolidaysForDate(selectedYmd, holidays),
    [selectedYmd, holidays]
  );
  const isHolidayDay = activeHolidaysOnDay.length > 0;

  // Sessions on selected date, sorted by startTime
  const daySessions = useMemo(() => {
    return sessions
      .filter((s) => toVnDateString(s.date) === selectedYmd)
      .sort((a, b) => normalizeTime(a.startTime).localeCompare(normalizeTime(b.startTime)));
  }, [sessions, selectedYmd]);

  const visibleSessions = useMemo(() => {
    if (isHolidayDay && !showHolidaySessions) {
      return [];
    }
    return daySessions;
  }, [daySessions, isHolidayDay, showHolidaySessions]);

  const groupedByPeriod = useMemo(() => {
    const groups: Record<DayPeriodKey, WeekViewSession[]> = {
      morning: [],
      afternoon: [],
      evening: [],
    };
    for (const sess of visibleSessions) {
      groups[classifyDayPeriod(sess)].push(sess);
    }
    return groups;
  }, [visibleSessions]);

  const nowHHMM = getVnNowHHMM();
  const isSelectedToday = selectedYmd === todayYmd;

  const formattedFullDate = useMemo(() => {
    const raw = format(selectedDate, "EEEE, dd 'tháng' MM, yyyy", { locale: vi });
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }, [selectedDate]);

  const goPrevDay = () => setSelectedYmd(toVnDateString(addVnDays(selectedDate, -1)));
  const goNextDay = () => setSelectedYmd(toVnDateString(addVnDays(selectedDate, 1)));
  const goToday = () => setSelectedYmd(todayYmd);

  const activeClassCount = daySessions.filter(
    (s) => s.status !== 'holiday' && s.status !== 'cancelled'
  ).length;

  return (
    <div className="space-y-4">
      {/* Date Navigation + 7-day Quick Strip */}
      <Card className="border bg-card/80 shadow-sm">
        <CardContent className="p-3.5 sm:p-4 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-lg sm:text-xl font-bold tracking-tight">
                  {formattedFullDate}
                </h2>
                {isSelectedToday && (
                  <Badge className="bg-primary/15 text-primary border-primary/30 hover:bg-primary/20">
                    Hôm nay
                  </Badge>
                )}
                {isHolidayDay && (
                  <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30">
                    Ngày nghỉ lễ
                  </Badge>
                )}
              </div>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {isHolidayDay
                  ? `Kỳ nghỉ: ${activeHolidaysOnDay.map((h) => h.name).join(' • ')}`
                  : activeClassCount > 0
                    ? `${activeClassCount} ca học (${groupedByPeriod.morning.length} sáng • ${groupedByPeriod.afternoon.length} chiều • ${groupedByPeriod.evening.length} tối)`
                    : isSelectedToday
                      ? 'Hôm nay bạn không có lịch học'
                      : 'Ngày này bạn không có lịch học'}
              </p>
            </div>

            {/* Navigation controls */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="inline-flex items-center rounded-lg border bg-background p-0.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={goPrevDay}
                  aria-label="Ngày trước"
                  title="Ngày trước"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <Button
                  type="button"
                  variant={isSelectedToday ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-8 px-2.5 text-xs font-medium"
                  onClick={goToday}
                >
                  Hôm nay
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  onClick={goNextDay}
                  aria-label="Ngày tiếp theo"
                  title="Ngày tiếp theo"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>

              <div className="relative flex items-center">
                <CalendarIcon className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 pointer-events-none" />
                <Input
                  type="date"
                  value={selectedYmd}
                  onChange={(e) => {
                    if (e.target.value) setSelectedYmd(e.target.value);
                  }}
                  aria-label="Chọn ngày xem lịch"
                  className="h-9 pl-8 pr-2.5 w-[150px] text-xs bg-background"
                />
              </div>
            </div>
          </div>

          {/* 7-day quick strip */}
          <div className="grid grid-cols-7 gap-1 sm:gap-2">
            {weekDays.map((day) => (
              <button
                key={day.ymd}
                type="button"
                onClick={() => setSelectedYmd(day.ymd)}
                className={cn(
                  'flex flex-col items-center justify-center rounded-xl py-2 px-1 border transition-all text-center',
                  day.isSelected
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : day.hasHoliday
                      ? 'bg-rose-500/5 border-rose-500/25 hover:bg-rose-500/10 text-foreground'
                      : 'bg-background/60 border-border/60 hover:bg-accent text-foreground',
                  day.isToday && !day.isSelected && 'ring-1 ring-primary/50'
                )}
              >
                <span
                  className={cn(
                    'text-[10px] sm:text-xs font-medium uppercase',
                    day.isSelected ? 'text-primary-foreground/85' : 'text-muted-foreground'
                  )}
                >
                  {day.weekdayLabel}
                </span>
                <span className="text-sm sm:text-base font-bold leading-tight mt-0.5">
                  {day.dayNumber}
                </span>
                <div className="mt-1 h-2 flex items-center justify-center gap-0.5">
                  {day.hasHoliday ? (
                    <span
                      className={cn(
                        'w-1.5 h-1.5 rounded-full',
                        day.isSelected ? 'bg-primary-foreground' : 'bg-rose-500'
                      )}
                      title="Ngày nghỉ lễ"
                    />
                  ) : day.classCount > 0 ? (
                    Array.from({ length: Math.min(day.classCount, 3) }).map((_, idx) => (
                      <span
                        key={idx}
                        className={cn(
                          'w-1.5 h-1.5 rounded-full',
                          day.isSelected ? 'bg-primary-foreground/90' : 'bg-primary/70'
                        )}
                      />
                    ))
                  ) : null}
                </div>
              </button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Holiday / Tet Banner */}
      {isHolidayDay && (
        <div className="rounded-2xl border border-rose-500/30 bg-gradient-to-r from-rose-500/10 via-amber-500/10 to-orange-500/10 p-4 sm:p-5 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <PartyPopper className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base sm:text-lg font-bold text-foreground">
                    {activeHolidaysOnDay.map((h) => h.name).join(' • ')}
                  </h3>
                  {activeHolidaysOnDay.map((h) => (
                    <Badge
                      key={h.id}
                      variant="secondary"
                      className="text-[11px] bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/20"
                    >
                      {HOLIDAY_TYPE_LABELS[(h.type as HolidayType) || 'CUSTOM'] ?? 'Ngày nghỉ'}
                    </Badge>
                  ))}
                </div>
                <p className="text-xs sm:text-sm text-muted-foreground">
                  {activeHolidaysOnDay
                    .map((h) => {
                      const s = formatShortDate(h.startDate);
                      const e = formatShortDate(h.endDate);
                      return s === e ? `Ngày ${s}` : `Từ ${s} đến ${e}`;
                    })
                    .join(' • ')}
                  {' — '}Các ca học trong ngày này được đánh dấu nghỉ lễ và tự động giãn lịch nếu đã bật.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {daySessions.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setShowHolidaySessions((prev) => !prev)}
                  className="gap-1.5 text-xs bg-background/80"
                >
                  {showHolidaySessions ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5" />
                      <span>Ẩn {daySessions.length} ca nghỉ lễ</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5" />
                      <span>Xem {daySessions.length} ca nghỉ lễ</span>
                    </>
                  )}
                </Button>
              )}
              {onOpenHolidays && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onOpenHolidays}
                  className="text-xs gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Chỉnh ngày nghỉ</span>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Loading State */}
      {loading && daySessions.length === 0 ? (
        <DayViewSkeleton />
      ) : !isHolidayDay && daySessions.length === 0 ? (
        /* Friendly Empty State */
        <Card className="border-dashed bg-card/50">
          <CardContent className="py-12 px-4 flex flex-col items-center justify-center text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <Coffee className="w-7 h-7" />
            </div>
            <div className="space-y-1 max-w-md">
              <h3 className="text-base sm:text-lg font-semibold">
                {isSelectedToday
                  ? 'Hôm nay bạn không có lịch học'
                  : 'Ngày này bạn không có lịch học'}
              </h3>
              <p className="text-xs sm:text-sm text-muted-foreground">
                {hasActiveFilter
                  ? 'Không có ca học nào khớp với bộ lọc hiện tại. Thử xóa bộ lọc để xem toàn bộ lịch.'
                  : 'Bạn có thể nghỉ ngơi, ôn tập bài cũ hoặc chuyển sang ngày khác trên thanh tuần phía trên.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {hasActiveFilter && onClearFilter && (
                <Button type="button" variant="outline" size="sm" onClick={onClearFilter} className="gap-1.5">
                  <FilterX className="w-3.5 h-3.5" />
                  <span>Xóa bộ lọc</span>
                </Button>
              )}
              {!isSelectedToday && (
                <Button type="button" variant="outline" size="sm" onClick={goToday}>
                  Về hôm nay
                </Button>
              )}
              {onOpenMakeup && (
                <Button type="button" size="sm" onClick={onOpenMakeup} className="gap-1.5">
                  <CalendarPlus className="w-3.5 h-3.5" />
                  <span>Thêm buổi học bù</span>
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      ) : visibleSessions.length > 0 ? (
        /* Grouped Sessions: Buổi Sáng / Buổi Chiều / Buổi Tối */
        <div className="space-y-5">
          {(['morning', 'afternoon', 'evening'] as DayPeriodKey[]).map((periodKey) => {
            const list = groupedByPeriod[periodKey];
            if (list.length === 0) return null;
            const meta = DAY_PERIOD_META[periodKey];
            const PeriodIcon = meta.icon;

            return (
              <section key={periodKey} className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center justify-center w-7 h-7 rounded-lg border',
                        meta.badgeClass
                      )}
                    >
                      <PeriodIcon className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className={cn('text-sm sm:text-base font-bold leading-none', meta.headerClass)}>
                        {meta.label}
                      </h3>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{meta.subtitle}</p>
                    </div>
                  </div>
                  <Badge variant="secondary" className="text-xs">
                    {list.length} ca
                  </Badge>
                </div>

                <div className="grid grid-cols-1 gap-2.5">
                  {list.map((session) => {
                    const palette = getCoursePalette(session.course.color);
                    const start = normalizeTime(session.startTime);
                    const end = normalizeTime(session.endTime);
                    const isLive =
                      isSelectedToday &&
                      session.status !== 'cancelled' &&
                      session.status !== 'holiday' &&
                      !isHolidayDay &&
                      nowHHMM >= start &&
                      nowHHMM <= end;
                    const isHolidaySession = session.status === 'holiday' || isHolidayDay;
                    const shiftPeriodText = buildShiftAndPeriodLabel(session, classPeriods);

                    return (
                      <button
                        key={session.id}
                        type="button"
                        onClick={() => onSelectSession(session.id)}
                        className={cn(
                          'w-full text-left group relative overflow-hidden rounded-xl border bg-card p-3.5 sm:p-4 transition-all hover:shadow-md hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                          selectedSessionId === session.id && 'ring-2 ring-primary border-primary',
                          (session.status === 'cancelled' || isHolidaySession) && 'opacity-70 bg-muted/30'
                        )}
                      >
                        {/* Left color bar */}
                        <span
                          className="absolute inset-y-0 left-0 w-1.5"
                          style={{ backgroundColor: palette.accent }}
                          aria-hidden="true"
                        />

                        <div className="pl-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          {/* Left: Time + Shift */}
                          <div className="flex sm:flex-col items-center sm:items-start gap-2 sm:gap-1 sm:w-36 shrink-0">
                            <div className="inline-flex items-center gap-1.5 font-mono text-sm sm:text-base font-bold text-foreground">
                              <Clock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                              <span>
                                {start} – {end}
                              </span>
                            </div>
                            {shiftPeriodText && (
                              <Badge
                                variant="outline"
                                className="text-[11px] font-medium bg-background/80"
                              >
                                {shiftPeriodText}
                              </Badge>
                            )}
                          </div>

                          {/* Middle: Course details */}
                          <div className="flex-1 min-w-0 space-y-1.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4
                                className={cn(
                                  'text-sm sm:text-base font-bold truncate group-hover:text-primary transition-colors',
                                  (session.status === 'cancelled' || isHolidaySession) &&
                                    'line-through text-muted-foreground'
                                )}
                              >
                                {session.course.name}
                              </h4>
                              {session.course.courseCode && (
                                <Badge variant="secondary" className="text-[11px] font-mono">
                                  {session.course.courseCode}
                                </Badge>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-muted-foreground">
                              {(session.room || session.location) && (
                                <span className="inline-flex items-center gap-1.5 font-medium text-foreground/85">
                                  <MapPin className="w-3.5 h-3.5 text-primary/80 shrink-0" />
                                  <span>
                                    {[session.room && `Phòng ${session.room}`, session.location]
                                      .filter(Boolean)
                                      .join(' • ')}
                                  </span>
                                </span>
                              )}

                              {session.course.instructor && (
                                <span className="inline-flex items-center gap-1.5">
                                  <User className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                  <span>GV: {session.course.instructor}</span>
                                </span>
                              )}

                              {!session.room && !session.location && !session.course.instructor && (
                                <span className="inline-flex items-center gap-1.5">
                                  <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                                  <span>Chưa cập nhật phòng học</span>
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Right: Status badges */}
                          <div className="flex sm:flex-col items-center sm:items-end gap-1.5 shrink-0">
                            {isLive && (
                              <Badge className="bg-emerald-500 text-white hover:bg-emerald-600 gap-1 text-[11px]">
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                                Đang diễn ra
                              </Badge>
                            )}
                            {isHolidaySession ? (
                              <Badge className="bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30 gap-1 text-[11px]">
                                <CalendarOff className="w-3 h-3" />
                                Nghỉ lễ
                              </Badge>
                            ) : (
                              <Badge
                                variant={
                                  session.status === 'completed'
                                    ? 'secondary'
                                    : session.status === 'cancelled'
                                      ? 'destructive'
                                      : 'outline'
                                }
                                className="text-[11px]"
                              >
                                {SESSION_STATUS_LABELS[session.status] ?? session.status}
                              </Badge>
                            )}
                            {(session.type === 'makeup' || session.type === 'moved') && (
                              <Badge
                                variant="secondary"
                                className="text-[10px] bg-violet-500/15 text-violet-700 dark:text-violet-300"
                              >
                                {session.type === 'makeup' ? 'Học bù' : 'Đổi lịch'}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
