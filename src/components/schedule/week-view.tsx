'use client';

import * as React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin, { type EventResizeDoneArg } from '@fullcalendar/interaction';
import viLocale from '@fullcalendar/core/locales/vi';
import type {
  DatesSetArg,
  EventClickArg,
  EventContentArg,
  EventDropArg,
  EventInput,
} from '@fullcalendar/core';
import { format } from 'date-fns';
import { vi } from 'date-fns/locale';
import { getVnNowHHMM, toVnDateString } from '@/lib/timezone';
import { findHolidaysForDate, type HolidayRecord } from '@/lib/vn-holidays';
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  CalendarPlus,
  CheckCircle2,
  Loader2,
  MapPin,
  Clock,
  GraduationCap,
  Maximize2,
  Minimize2,
  LayoutGrid,
  Rows3,
  FilterX,
  Upload,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn, formatRoomLabel, formatShortDate, SESSION_STATUS_LABELS } from '@/lib/utils';
import {
  DEFAULT_SHIFT_PERIODS,
  detectShiftFromTime,
  getShiftShortLabel,
  type ShiftPeriod,
} from '@/lib/schedule-import';

export interface WeekViewSession {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  room?: string | null;
  location?: string | null;
  status: string;
  type?: string;
  courseId: string;
  scheduleId?: string | null;
  schedule?: {
    startPeriod?: number | null;
    numPeriods?: number | null;
  } | null;
  course: {
    id: string;
    name: string;
    courseCode?: string | null;
    color: string;
    instructor?: string | null;
  };
}

export interface WeekViewProps {
  sessions: WeekViewSession[];
  holidays?: HolidayRecord[];
  showHolidaySessions?: boolean;
  loading?: boolean;
  active?: boolean;
  selectedSessionId?: string | null;
  hasActiveFilter?: boolean;
  classPeriods?: Record<number, ShiftPeriod>;
  onUpdateClassPeriod?: (ca: number, field: keyof ShiftPeriod, value: string) => void;
  onSaveClassPeriods?: () => void;
  onResetClassPeriods?: () => void;
  onClearFilter?: () => void;
  onOpenMakeup?: () => void;
  onOpenImport?: () => void;
  onSelectSession: (sessionId: string) => void;
  onDateRangeChange?: (startDate: Date, endDate: Date) => void;
  onSessionReschedule?: (
    sessionId: string,
    payload: { date: string; startTime: string; endTime: string }
  ) => Promise<void>;
}

export interface CourseColorPalette {
  accent: string;
  cssVars: React.CSSProperties;
}

const paletteCache = new Map<string, CourseColorPalette>();

function hexToHsl(hexInput?: string | null): { h: number; s: number; l: number } {
  const fallback = { h: 217, s: 91, l: 60 };
  if (!hexInput) return fallback;
  const cleaned = hexInput.trim().replace(/^#/, '');
  let r = 59;
  let g = 130;
  let b = 246;

  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    r = parseInt(cleaned[0] + cleaned[0], 16);
    g = parseInt(cleaned[1] + cleaned[1], 16);
    b = parseInt(cleaned[2] + cleaned[2], 16);
  } else if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    r = parseInt(cleaned.slice(0, 2), 16);
    g = parseInt(cleaned.slice(2, 4), 16);
    b = parseInt(cleaned.slice(4, 6), 16);
  } else {
    return fallback;
  }

  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return {
    h: Math.round(h * 360),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

/**
 * Generates WCAG AA/AAA accessible Light & Dark CSS custom properties from any course hex color.
 */
export function getCoursePalette(color?: string | null): CourseColorPalette {
  const key = (color || '#3b82f6').toLowerCase();
  const cached = paletteCache.get(key);
  if (cached) return cached;

  const { h, s, l } = hexToHsl(key);
  const sat = Math.max(s, 55);
  const accent = `hsl(${h} ${Math.min(sat, 90)}% ${Math.min(Math.max(l, 42), 55)}%)`;

  const palette: CourseColorPalette = {
    accent,
    cssVars: {
      '--c-accent': accent,
      '--c-bg': `hsl(${h} ${Math.min(sat, 88)}% 95%)`,
      '--c-bg-hover': `hsl(${h} ${Math.min(sat, 88)}% 91%)`,
      '--c-border': `hsl(${h} ${Math.min(sat, 72)}% 81%)`,
      '--c-text': `hsl(${h} ${Math.min(sat, 82)}% 19%)`,
      '--c-sub': `hsl(${h} ${Math.min(sat, 56)}% 31%)`,
      '--c-badge': `hsl(${h} ${Math.min(sat, 78)}% 88%)`,
      '--c-dark-bg': `hsl(${h} ${Math.min(sat, 62)}% 16%)`,
      '--c-dark-bg-hover': `hsl(${h} ${Math.min(sat, 64)}% 21%)`,
      '--c-dark-border': `hsl(${h} ${Math.min(sat, 52)}% 30%)`,
      '--c-dark-text': `hsl(${h} ${Math.min(sat, 88)}% 92%)`,
      '--c-dark-sub': `hsl(${h} ${Math.min(sat, 62)}% 77%)`,
      '--c-dark-badge': `hsl(${h} ${Math.min(sat, 56)}% 25%)`,
    } as React.CSSProperties,
  };

  if (paletteCache.size > 150) {
    paletteCache.clear();
  }
  paletteCache.set(key, palette);
  return palette;
}

function parseTimeToMinutes(timeStr?: string | null, fallbackMinutes = 420): number {
  if (!timeStr) return fallbackMinutes;
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return fallbackMinutes;
  return h * 60 + m;
}

function formatShortVnTime(timeStr?: string | null): string {
  if (!timeStr) return '';
  const [hStr, mStr = '00'] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return timeStr;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

const SHIFT_PERIOD_LABELS: Record<number, string> = {
  1: 'Tiết 1–3',
  2: 'Tiết 4–6',
  3: 'Tiết 7–9',
  4: 'Tiết 10–12',
  5: 'Tiết 13–16',
};

const PERIOD_HOURS: Record<number, { label: string; time?: string }> = {
  6: { label: 'Sớm', time: '06:00' },
  7: { label: 'Tiết 1–2', time: '07:00' },
  8: { label: 'Tiết 2–3', time: '08:00' },
  9: { label: 'Tiết 3–4', time: '09:00' },
  10: { label: 'Tiết 4–5', time: '10:00' },
  11: { label: 'Tiết 6', time: '11:00' },
  12: { label: 'Nghỉ trưa', time: '12:00' },
  13: { label: 'Tiết 7–8', time: '13:00' },
  14: { label: 'Tiết 8–9', time: '14:00' },
  15: { label: 'Tiết 9–10', time: '15:00' },
  16: { label: 'Tiết 10–11', time: '16:00' },
  17: { label: 'Tiết 12', time: '17:00' },
  18: { label: 'Ca 5 · T13', time: '18:15' },
  19: { label: 'Tiết 14–15', time: '19:00' },
  20: { label: 'Tiết 15–16', time: '20:00' },
  21: { label: 'Sau 21h', time: '21:00' },
};

const WEEKDAY_LABELS = [
  { dow: 1, short: 'T2', full: 'Thứ Hai' },
  { dow: 2, short: 'T3', full: 'Thứ Ba' },
  { dow: 3, short: 'T4', full: 'Thứ Tư' },
  { dow: 4, short: 'T5', full: 'Thứ Năm' },
  { dow: 5, short: 'T6', full: 'Thứ Sáu' },
  { dow: 6, short: 'T7', full: 'Thứ Bảy' },
  { dow: 0, short: 'CN', full: 'Chủ nhật' },
];

function normalizeTime(timeStr?: string | null): string {
  if (!timeStr) return '07:00';
  const [h = '07', m = '00'] = timeStr.split(':');
  return `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
}

export function WeekViewSkeleton() {
  return (
    <div
      className="rounded-xl border bg-card p-3 sm:p-4 shadow-sm space-y-3 animate-pulse"
      aria-busy="true"
      aria-label="Đang tải lịch tuần"
    >
      <div className="grid grid-cols-8 gap-2 border-b pb-2.5">
        <div className="h-5 rounded bg-muted/70" />
        {Array.from({ length: 7 }).map((_, idx) => (
          <div key={idx} className="h-5 rounded bg-muted/80" />
        ))}
      </div>
      <div className="space-y-2.5">
        {Array.from({ length: 7 }).map((_, rowIdx) => (
          <div key={rowIdx} className="grid grid-cols-8 gap-2 items-center">
            <div className="h-4 w-12 rounded bg-muted/60" />
            {Array.from({ length: 7 }).map((__, colIdx) => {
              const hasBlock = (rowIdx + colIdx * 2) % 5 === 0;
              return (
                <div
                  key={colIdx}
                  className={cn(
                    'h-12 rounded-lg border border-border/40',
                    hasBlock ? 'bg-primary/15 border-l-4 border-l-primary/50' : 'bg-muted/20'
                  )}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

export function WeekView({
  sessions,
  holidays = [],
  showHolidaySessions = false,
  loading = false,
  active = true,
  selectedSessionId = null,
  hasActiveFilter = false,
  classPeriods,
  onUpdateClassPeriod,
  onSaveClassPeriods,
  onResetClassPeriods,
  onClearFilter,
  onOpenMakeup,
  onOpenImport,
  onSelectSession,
  onDateRangeChange,
  onSessionReschedule,
}: WeekViewProps) {
  const calendarRef = useRef<FullCalendar | null>(null);
  const gridContainerRef = useRef<HTMLDivElement | null>(null);
  const [rangeLabel, setRangeLabel] = useState<string>('');
  const [currentWeekBounds, setCurrentWeekBounds] = useState<{ start: Date; end: Date } | null>(null);
  const [calendarMode, setCalendarMode] = useState<'timeGridWeek' | 'timeGridDay'>('timeGridWeek');
  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const [axisMode, setAxisMode] = useState<'hour' | 'period'>('hour');
  const [compact, setCompact] = useState(true);
  const [mobileMode, setMobileMode] = useState<'agenda' | 'grid'>('grid');
  const [shiftEditorOpen, setShiftEditorOpen] = useState(false);
  const [railGeometry, setRailGeometry] = useState<{ top: number; height: number }>({
    top: 44,
    height: 0,
  });
  const [nowInfo, setNowInfo] = useState<{ todayKey: string; hhmm: string } | null>(null);

  const effectivePeriods = useMemo<Record<number, ShiftPeriod>>(
    () => ({
      ...DEFAULT_SHIFT_PERIODS,
      ...(classPeriods ?? {}),
    }),
    [classPeriods]
  );

  const lastEmittedRangeRef = useRef<string>('');
  const latestRangeRef = useRef<{ start: Date; end: Date; key: string } | null>(null);

  const measureShiftRail = useCallback(() => {
    const el = gridContainerRef.current;
    if (!el) return;
    const slotsEl = el.querySelector('.fc-timegrid-slots') as HTMLElement | null;
    if (!slotsEl) return;
    const containerRect = el.getBoundingClientRect();
    const slotsRect = slotsEl.getBoundingClientRect();
    const top = Math.max(0, Math.round(slotsRect.top - containerRect.top));
    const height = Math.max(0, Math.round(slotsRect.height));
    setRailGeometry((prev) =>
      prev.top === top && prev.height === height ? prev : { top, height }
    );
  }, []);

  // Live current-time clock (updates once a minute, client-only to avoid hydration mismatch)
  useEffect(() => {
    const syncClock = () => {
      const now = new Date();
      setNowInfo({
        todayKey: toVnDateString(now),
        hhmm: getVnNowHHMM(now),
      });
    };
    syncClock();
    const timer = window.setInterval(syncClock, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (active && calendarRef.current) {
      calendarRef.current.getApi().updateSize();
      requestAnimationFrame(measureShiftRail);
      if (
        latestRangeRef.current &&
        lastEmittedRangeRef.current !== latestRangeRef.current.key
      ) {
        lastEmittedRangeRef.current = latestRangeRef.current.key;
        onDateRangeChange?.(latestRangeRef.current.start, latestRangeRef.current.end);
      }
    }
  }, [active, onDateRangeChange, measureShiftRail]);

  useEffect(() => {
    const el = gridContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        calendarRef.current?.getApi().updateSize();
        measureShiftRail();
      });
    });
    observer.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [compact, measureShiftRail]);

  const visibleSessions = useMemo(() => {
    if (showHolidaySessions) return sessions;
    return sessions.filter((s) => s.status !== 'holiday');
  }, [sessions, showHolidaySessions]);

  const { slotMinTime, slotMaxTime, hasEveningSession, visibleShifts, lunchGap } =
    useMemo(() => {
      const ca1StartM = parseTimeToMinutes(effectivePeriods[1]?.start, 7 * 60);
      const ca2EndM = parseTimeToMinutes(effectivePeriods[2]?.end, 12 * 60);
      const ca3StartM = parseTimeToMinutes(effectivePeriods[3]?.start, 13 * 60);
      const ca4EndM = parseTimeToMinutes(effectivePeriods[4]?.end, 18 * 60);
      const ca5StartM = parseTimeToMinutes(effectivePeriods[5]?.start, 18 * 60 + 15);
      const ca5EndM = parseTimeToMinutes(effectivePeriods[5]?.end, 21 * 60);

      let earliestSessionM = ca1StartM;
      let latestSessionM = ca4EndM;
      let hasEvening = false;

      for (const s of visibleSessions) {
        const startM = parseTimeToMinutes(normalizeTime(s.startTime), ca1StartM);
        const endM = parseTimeToMinutes(normalizeTime(s.endTime), ca4EndM);
        if (startM < earliestSessionM) earliestSessionM = startM;
        if (endM > latestSessionM) latestSessionM = endM;
        if (endM > ca4EndM || startM >= Math.min(ca5StartM, 18 * 60)) {
          hasEvening = true;
        }
      }

      const minHour = Math.max(0, Math.min(7, Math.floor(Math.min(ca1StartM, earliestSessionM) / 60)));
      const targetMaxM = hasEvening ? Math.max(ca5EndM, latestSessionM) : Math.max(ca4EndM, latestSessionM);
      const maxHour = Math.min(24, Math.max(minHour + 1, Math.ceil(targetMaxM / 60)));

      const minM = minHour * 60;
      const maxM = maxHour * 60;
      const totalSpan = Math.max(60, maxM - minM);

      const shiftIds = hasEvening ? [1, 2, 3, 4, 5] : [1, 2, 3, 4];
      const shifts = shiftIds
        .map((ca) => {
          const p = effectivePeriods[ca] ?? DEFAULT_SHIFT_PERIODS[ca];
          const sM = parseTimeToMinutes(p.start, minM);
          const eM = parseTimeToMinutes(p.end, minM + 60);
          if (eM <= sM || eM <= minM || sM >= maxM) return null;
          const clampedStart = Math.max(minM, sM);
          const clampedEnd = Math.min(maxM, eM);
          return {
            ca,
            start: p.start,
            end: p.end,
            topPct: ((clampedStart - minM) / totalSpan) * 100,
            heightPct: ((clampedEnd - clampedStart) / totalSpan) * 100,
          };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      const lunch =
        ca3StartM - ca2EndM >= 30 && ca2EndM >= minM && ca3StartM <= maxM
          ? {
              topPct: ((ca2EndM - minM) / totalSpan) * 100,
              heightPct: ((ca3StartM - ca2EndM) / totalSpan) * 100,
            }
          : null;

      return {
        slotMinTime: `${String(minHour).padStart(2, '0')}:00:00`,
        slotMaxTime: `${String(maxHour).padStart(2, '0')}:00:00`,
        minMinutes: minM,
        maxMinutes: maxM,
        hasEveningSession: hasEvening,
        visibleShifts: shifts,
        lunchGap: lunch,
      };
    }, [visibleSessions, effectivePeriods]);

  useEffect(() => {
    const id = requestAnimationFrame(measureShiftRail);
    return () => cancelAnimationFrame(id);
  }, [compact, slotMinTime, slotMaxTime, axisMode, calendarMode, visibleSessions.length, measureShiftRail]);

  const isCurrentWeekDisplayed = useMemo(() => {
    if (!currentWeekBounds || !nowInfo) return true;
    const startKey = format(currentWeekBounds.start, 'yyyy-MM-dd');
    const endKey = format(currentWeekBounds.end, 'yyyy-MM-dd');
    return nowInfo.todayKey >= startKey && nowInfo.todayKey <= endKey;
  }, [currentWeekBounds, nowInfo]);

  // Detect overlapping sessions per day for conflict badge
  const overlappingIds = useMemo(() => {
    const conflicts = new Set<string>();
    const byDate = new Map<string, Array<{ id: string; start: string; end: string }>>();
    for (const s of visibleSessions) {
      if (s.status === 'cancelled' || s.status === 'holiday') continue;
      const key = toVnDateString(s.date);
      const item = { id: s.id, start: normalizeTime(s.startTime), end: normalizeTime(s.endTime) };
      const list = byDate.get(key);
      if (list) list.push(item);
      else byDate.set(key, [item]);
    }
    for (const list of byDate.values()) {
      if (list.length < 2) continue;
      list.sort((a, b) => a.start.localeCompare(b.start));
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          if (list[j].start < list[i].end) {
            conflicts.add(list[i].id);
            conflicts.add(list[j].id);
          } else {
            break;
          }
        }
      }
    }
    return conflicts;
  }, [visibleSessions]);

  const events: EventInput[] = useMemo(() => {
    return visibleSessions.map((session) => {
      const startNorm = normalizeTime(session.startTime);
      const endNorm = normalizeTime(session.endTime);
      const dateKey = toVnDateString(session.date);
      const isOngoing =
        Boolean(nowInfo) &&
        session.status !== 'cancelled' &&
        session.status !== 'holiday' &&
        dateKey === nowInfo?.todayKey &&
        nowInfo.hhmm >= startNorm &&
        nowInfo.hhmm <= endNorm;

      return {
        id: session.id,
        title: session.course?.name || 'Buổi học',
        start: `${dateKey}T${startNorm}:00`,
        end: `${dateKey}T${endNorm}:00`,
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        extendedProps: {
          sessionId: session.id,
          room: session.room || '',
          location: session.location || '',
          courseId: session.courseId,
          courseName: session.course?.name || 'Buổi học',
          courseCode: session.course?.courseCode || '',
          instructor: session.course?.instructor || '',
          color: session.course?.color || '#3b82f6',
          startTime: startNorm,
          endTime: endNorm,
          status: session.status,
          type: session.type || 'regular',
          isOngoing,
          isOverlapping: overlappingIds.has(session.id),
          isSelected: selectedSessionId === session.id,
        },
      };
    });
  }, [visibleSessions, nowInfo, overlappingIds, selectedSessionId]);

  // Group sessions by day of week for mobile Agenda mode
  const groupedWeekDays = useMemo(() => {
    const byDate = new Map<string, WeekViewSession[]>();
    for (const s of visibleSessions) {
      const key = toVnDateString(s.date);
      const list = byDate.get(key);
      if (list) list.push(s);
      else byDate.set(key, [s]);
    }
    for (const list of byDate.values()) {
      list.sort((a, b) => normalizeTime(a.startTime).localeCompare(normalizeTime(b.startTime)));
    }

    if (!currentWeekBounds) return [];

    return WEEKDAY_LABELS.map((dayMeta, idx) => {
      const dayDate = new Date(currentWeekBounds.start.getTime() + idx * 86400000);
      const dateKey = format(dayDate, 'yyyy-MM-dd');
      return {
        ...dayMeta,
        dateKey,
        displayDate: format(dayDate, 'dd/MM'),
        isToday: nowInfo?.todayKey === dateKey,
        holidays: findHolidaysForDate(dateKey, holidays),
        items: byDate.get(dateKey) || [],
      };
    });
  }, [visibleSessions, holidays, currentWeekBounds, nowInfo]);

  const handleDatesSet = useCallback(
    (arg: DatesSetArg) => {
      const endDisplay = new Date(arg.end.getTime() - 86400000);
      if (arg.view.type === 'timeGridDay') {
        const dayLabel = format(arg.start, 'EEEE, dd/MM/yyyy', { locale: vi });
        setRangeLabel(dayLabel.charAt(0).toUpperCase() + dayLabel.slice(1));
        setSelectedDateKey(format(arg.start, 'yyyy-MM-dd'));
      } else {
        const startLabel = format(arg.start, 'dd/MM', { locale: vi });
        const endLabel = format(endDisplay, 'dd/MM/yyyy', { locale: vi });
        setRangeLabel(`Tuần ${startLabel} – ${endLabel}`);
      }
      setCurrentWeekBounds({ start: arg.start, end: endDisplay });

      const rangeKey = `${arg.startStr}_${arg.endStr}`;
      latestRangeRef.current = { start: arg.start, end: endDisplay, key: rangeKey };

      if (active && lastEmittedRangeRef.current !== rangeKey) {
        lastEmittedRangeRef.current = rangeKey;
        onDateRangeChange?.(arg.start, endDisplay);
      }
      requestAnimationFrame(measureShiftRail);
    },
    [active, onDateRangeChange, measureShiftRail]
  );

  const switchCalendarMode = useCallback((mode: 'timeGridWeek' | 'timeGridDay', targetDate?: Date) => {
    setCalendarMode(mode);
    const api = calendarRef.current?.getApi();
    if (!api) return;
    if (targetDate) {
      api.changeView(mode, targetDate);
    } else {
      api.changeView(mode);
    }
  }, []);

  const handleEventClick = useCallback(
    (info: EventClickArg) => {
      const sessionId =
        (info.event.extendedProps?.sessionId as string | undefined) || info.event.id;
      if (sessionId) {
        onSelectSession(sessionId);
      }
    },
    [onSelectSession]
  );

  const handleEventDropOrResize = useCallback(
    async (info: EventDropArg | EventResizeDoneArg) => {
      if (!onSessionReschedule || !info.event.start || !info.event.end) {
        info.revert();
        return;
      }

      const sessionId =
        (info.event.extendedProps?.sessionId as string | undefined) || info.event.id;
      const newDate = format(info.event.start, 'yyyy-MM-dd');
      const newStart = format(info.event.start, 'HH:mm');
      const newEnd = format(info.event.end, 'HH:mm');

      try {
        await onSessionReschedule(sessionId, {
          date: newDate,
          startTime: newStart,
          endTime: newEnd,
        });
      } catch {
        info.revert();
      }
    },
    [onSessionReschedule]
  );

  const renderEventContent = useCallback((eventInfo: EventContentArg) => {
    const props = eventInfo.event.extendedProps as {
      room?: string;
      location?: string;
      startTime?: string;
      endTime?: string;
      status?: string;
      type?: string;
      courseName?: string;
      courseCode?: string;
      instructor?: string;
      color?: string;
      isOngoing?: boolean;
      isOverlapping?: boolean;
      isSelected?: boolean;
    };

    const isCancelled = props.status === 'cancelled';
    const isHoliday = props.status === 'holiday';
    const isMutedCard = isCancelled || isHoliday;
    const isCompleted = props.status === 'completed';
    const palette = getCoursePalette(props.color);
    const statusLabel = props.status ? (SESSION_STATUS_LABELS[props.status] || props.status) : '';
    const shiftLabel = getShiftShortLabel(
      detectShiftFromTime(props.startTime, props.endTime, effectivePeriods)
    );
    const tooltipText = [
      props.courseCode ? `[${props.courseCode}] ${props.courseName || eventInfo.event.title}` : (props.courseName || eventInfo.event.title),
      `Thời gian: ${props.startTime}–${props.endTime}${shiftLabel ? ` (${shiftLabel})` : ''}`,
      props.room ? `Phòng: ${props.room}` : props.location ? `Địa điểm: ${props.location}` : '',
      props.instructor ? `GV: ${props.instructor}` : '',
      statusLabel ? `Trạng thái: ${statusLabel}` : '',
      props.isOverlapping ? '⚠ Trùng giờ với buổi học khác' : '',
    ]
      .filter(Boolean)
      .join('\n');

    return (
      <div
        title={tooltipText}
        style={isMutedCard ? undefined : palette.cssVars}
        className={cn(
          'group h-full w-full rounded-lg border border-l-[4px] px-1.5 py-1 overflow-hidden flex flex-col justify-between leading-tight select-none transition-all duration-150 cursor-pointer',
          isCancelled
            ? 'bg-slate-100/95 border-slate-300 border-l-rose-500 text-slate-600 dark:bg-slate-900/90 dark:border-slate-700 dark:border-l-rose-500 dark:text-slate-400'
            : isHoliday
              ? 'bg-amber-50/95 border-amber-200 border-l-amber-500 text-amber-900 dark:bg-amber-950/60 dark:border-amber-800 dark:border-l-amber-400 dark:text-amber-100'
              : 'bg-[var(--c-bg)] hover:bg-[var(--c-bg-hover)] border-[var(--c-border)] border-l-[var(--c-accent)] text-[var(--c-text)] dark:bg-[var(--c-dark-bg)] dark:hover:bg-[var(--c-dark-bg-hover)] dark:border-[var(--c-dark-border)] dark:text-[var(--c-dark-text)] shadow-sm hover:shadow-md hover:-translate-y-[1px]',
          props.isOngoing && 'ring-2 ring-rose-500/80 shadow-sm',
          props.isSelected && 'ring-2 ring-primary ring-offset-1 ring-offset-background shadow-md z-30'
        )}
      >
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-0.5 text-[9px] xl:text-[10px] font-medium tabular-nums">
            <span
              className={cn(
                'font-semibold tracking-tighter whitespace-nowrap shrink-0',
                !isMutedCard && 'text-[var(--c-sub)] dark:text-[var(--c-dark-sub)]'
              )}
            >
              {props.startTime}–{props.endTime}
            </span>

            <div className="flex items-center gap-0.5 shrink-0">
              {shiftLabel && (
                <span
                  className={cn(
                    'rounded px-1 py-[1px] text-[8.5px] xl:text-[9.5px] font-bold leading-none whitespace-nowrap',
                    isMutedCard
                      ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                      : 'bg-[var(--c-badge)] dark:bg-[var(--c-dark-badge)] text-[var(--c-text)] dark:text-[var(--c-dark-text)]'
                  )}
                >
                  {shiftLabel}
                </span>
              )}
              {props.isOverlapping && !isMutedCard && (
                <span
                  className="rounded bg-amber-500/20 text-amber-800 dark:bg-amber-500/25 dark:text-amber-200 px-1 py-0.5 text-[9px] font-semibold"
                  title="Trùng giờ"
                >
                  Trùng
                </span>
              )}
              {props.isOngoing ? (
                <span className="inline-flex items-center gap-0.5 rounded bg-rose-500 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                  <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />
                  Đang học
                </span>
              ) : isCancelled ? (
                <span className="rounded bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 px-1 py-0.5 text-[9px] font-semibold">
                  {SESSION_STATUS_LABELS.cancelled}
                </span>
              ) : isHoliday ? (
                <span className="rounded bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200 px-1 py-0.5 text-[9px] font-semibold">
                  {SESSION_STATUS_LABELS.holiday}
                </span>
              ) : props.type === 'makeup' ? (
                <span className="rounded bg-[var(--c-badge)] dark:bg-[var(--c-dark-badge)] px-1 py-0.5 text-[9px] font-semibold">
                  Học bù
                </span>
              ) : props.type === 'moved' ? (
                <span className="rounded bg-[var(--c-badge)] dark:bg-[var(--c-dark-badge)] px-1 py-0.5 text-[9px] font-semibold">
                  Đổi lịch
                </span>
              ) : isCompleted ? (
                <CheckCircle2
                  className="h-3 w-3 text-emerald-600 dark:text-emerald-400"
                  aria-label="Đã học"
                />
              ) : null}
            </div>
          </div>

          <div
            className={cn(
              'text-[11px] sm:text-xs font-semibold line-clamp-2 break-words',
              isCancelled && 'line-through opacity-80'
            )}
          >
            {props.courseName || eventInfo.event.title}
          </div>

          {props.courseCode && (
            <div className="inline-flex max-w-full">
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[9px] font-semibold tracking-wide truncate',
                  isCancelled
                    ? 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    : 'bg-[var(--c-badge)] text-[var(--c-text)] dark:bg-[var(--c-dark-badge)] dark:text-[var(--c-dark-text)]'
                )}
              >
                {props.courseCode}
              </span>
            </div>
          )}
        </div>

        {(props.room || props.location) && (
          <div
            className={cn(
              'flex items-center gap-1 mt-1 text-[10px] font-medium truncate',
              !isCancelled && 'text-[var(--c-sub)] dark:text-[var(--c-dark-sub)]'
            )}
          >
            <MapPin className="w-2.5 h-2.5 shrink-0 opacity-80" />
            <span className="truncate">
              {formatRoomLabel(props.room) || props.location}
            </span>
          </div>
        )}
      </div>
    );
  }, [effectivePeriods]);

  const slotLabelContent = useCallback(
    (arg: { date: Date }) => {
      const h = arg.date.getHours();
      const m = arg.date.getMinutes();
      if (axisMode === 'period') {
        if (m === 0 && PERIOD_HOURS[h]) {
          const info = PERIOD_HOURS[h];
          return (
            <div className="flex flex-col items-end pr-1.5 leading-tight">
              <span className="text-[10px] sm:text-[11px] font-semibold text-foreground whitespace-nowrap">
                {info.label}
              </span>
              <span className="text-[9px] sm:text-[10px] text-muted-foreground tabular-nums">
                {info.time ?? `${String(h).padStart(2, '0')}:00`}
              </span>
            </div>
          );
        }
        return '';
      }
      if (m === 0) {
        const displayTime =
          h === 18 && hasEveningSession
            ? effectivePeriods[5]?.start || '18:15'
            : `${String(h).padStart(2, '0')}:00`;
        return (
          <span className="inline-block pr-1.5 text-[10px] sm:text-[11px] font-medium text-muted-foreground tabular-nums whitespace-nowrap">
            {displayTime}
          </span>
        );
      }
      return '';
    },
    [axisMode, hasEveningSession, effectivePeriods]
  );

  const dayHeaderContent = useCallback(
    (arg: { date: Date; isToday: boolean }) => {
      const dateKey = format(arg.date, 'yyyy-MM-dd');
      const isSelected = selectedDateKey === dateKey;
      const dow = arg.date.getDay();
      const dayMeta = WEEKDAY_LABELS.find((d) => d.dow === dow);
      const dayNum = format(arg.date, 'dd/MM');
      const dayHolidays = findHolidaysForDate(dateKey, holidays);
      const hasHoliday = dayHolidays.length > 0;
      const holidayTooltip = hasHoliday
        ? `Nghỉ lễ: ${dayHolidays.map((h) => h.name).join(', ')}`
        : '';

      return (
        <button
          type="button"
          onClick={() => {
            setSelectedDateKey(dateKey);
            if (calendarMode === 'timeGridWeek') {
              switchCalendarMode('timeGridDay', arg.date);
            }
          }}
          title={
            [
              calendarMode === 'timeGridWeek'
                ? `Xem chi tiết ngày ${dayMeta?.full || ''} (${dayNum})`
                : `${dayMeta?.full || ''} (${dayNum})`,
              holidayTooltip,
            ]
              .filter(Boolean)
              .join(' — ')
          }
          className={cn(
            'w-full flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg transition-colors cursor-pointer',
            arg.isToday
              ? 'bg-primary/10 text-primary'
              : hasHoliday
                ? 'bg-amber-50/80 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200'
                : isSelected
                  ? 'bg-muted text-foreground'
                  : 'hover:bg-muted/60 text-foreground'
          )}
        >
          <span className="text-[11px] font-semibold uppercase tracking-wider opacity-80">
            {calendarMode === 'timeGridDay' ? dayMeta?.full : dayMeta?.short}
          </span>
          <span
            className={cn(
              'inline-flex items-center justify-center rounded-full px-2 py-0.5 text-xs font-bold tabular-nums',
              arg.isToday && 'bg-primary text-primary-foreground shadow-xs'
            )}
          >
            {dayNum}
          </span>
          {hasHoliday && (
            <span className="max-w-full truncate rounded bg-amber-500/15 px-1.5 py-0.2 text-[9px] font-semibold text-amber-700 dark:text-amber-300">
              {dayHolidays[0].name}
            </span>
          )}
        </button>
      );
    },
    [calendarMode, holidays, selectedDateKey, switchCalendarMode]
  );

  const showInitialSkeleton = loading && visibleSessions.length === 0;
  const showEmptyBanner = !loading && visibleSessions.length === 0;

  return (
    <div className="space-y-3">
      {/* Week Navigation & View Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 rounded-xl border bg-card px-3 py-2.5 shadow-sm">
        <div className="flex items-center justify-between sm:justify-start gap-2 flex-wrap">
          <div className="inline-flex items-center rounded-lg border bg-background p-0.5 shadow-sm">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => calendarRef.current?.getApi().prev()}
              className="h-7 w-7 p-0 rounded-md"
              aria-label="Tuần trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <Button
              variant={isCurrentWeekDisplayed ? 'ghost' : 'secondary'}
              size="sm"
              onClick={() => calendarRef.current?.getApi().today()}
              className="h-7 px-2.5 text-xs font-medium rounded-md gap-1.5"
            >
              {!isCurrentWeekDisplayed && (
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              )}
              Hôm nay
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => calendarRef.current?.getApi().next()}
              className="h-7 w-7 p-0 rounded-md"
              aria-label="Tuần sau"
            >
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          <h2 className="text-sm sm:text-base font-semibold flex items-center gap-1.5">
            <CalendarIcon className="w-4 h-4 text-primary hidden sm:inline shrink-0" />
            <span>{rangeLabel || 'Thời khóa biểu tuần'}</span>
          </h2>

          {nowInfo && isCurrentWeekDisplayed && (
            <span
              className="hidden xl:inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
              title="Vạch đỏ trên lịch biểu thị thời gian hiện tại"
            >
              <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
              Bây giờ {nowInfo.hhmm}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap print:hidden">
          {loading && sessions.length > 0 && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              <span>Đang đồng bộ...</span>
            </span>
          )}

          {/* Mobile layout switcher: Grid vs Day Agenda */}
          <div
            role="group"
            aria-label="Chế độ hiển thị trên màn hình nhỏ"
            className="inline-flex md:hidden items-center rounded-lg border bg-background p-0.5 text-xs"
          >
            <button
              type="button"
              aria-pressed={mobileMode === 'grid'}
              onClick={() => setMobileMode('grid')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors',
                mobileMode === 'grid'
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <LayoutGrid className="w-3 h-3" />
              Lưới
            </button>
            <button
              type="button"
              aria-pressed={mobileMode === 'agenda'}
              onClick={() => setMobileMode('agenda')}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors',
                mobileMode === 'agenda'
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Rows3 className="w-3 h-3" />
              Theo thứ
            </button>
          </div>

          {/* Shift Time Configuration Popover */}
          {onUpdateClassPeriod && (
            <Popover open={shiftEditorOpen} onOpenChange={setShiftEditorOpen}>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className={cn('h-8 gap-1.5 text-xs', mobileMode === 'agenda' && 'hidden md:inline-flex')}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Giờ ca</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-80 p-3 space-y-3 rounded-xl">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-foreground">
                    Cấu hình thời gian ca học theo trường
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Cột Ca bên trái TKB sẽ tự chia khoảng theo đúng giờ bạn đặt. Ca 5 tự hiện khi có lịch tối.
                  </p>
                </div>
                <div className="space-y-1.5">
                  {[1, 2, 3, 4, 5].map((ca) => (
                    <div key={ca} className="flex items-center justify-between gap-2 text-xs">
                      <span className="w-16 font-medium shrink-0">
                        {ca === 5 ? 'Ca 5 (Tối)' : `Ca ${ca}`}
                      </span>
                      <div className="flex items-center gap-1">
                        <input
                          type="time"
                          aria-label={`Giờ bắt đầu Ca ${ca}`}
                          value={effectivePeriods[ca]?.start || ''}
                          onChange={(e) => onUpdateClassPeriod(ca, 'start', e.target.value)}
                          className="h-7 w-[92px] rounded-md border bg-background px-1.5 text-xs tabular-nums"
                        />
                        <span className="text-muted-foreground">–</span>
                        <input
                          type="time"
                          aria-label={`Giờ kết thúc Ca ${ca}`}
                          value={effectivePeriods[ca]?.end || ''}
                          onChange={(e) => onUpdateClassPeriod(ca, 'end', e.target.value)}
                          className="h-7 w-[92px] rounded-md border bg-background px-1.5 text-xs tabular-nums"
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t">
                  {onResetClassPeriods ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs gap-1 text-muted-foreground"
                      onClick={onResetClassPeriods}
                    >
                      <RotateCcw className="h-3 w-3" />
                      Mặc định
                    </Button>
                  ) : (
                    <span />
                  )}
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() => {
                      onSaveClassPeriods?.();
                      setShiftEditorOpen(false);
                    }}
                  >
                    Lưu cấu hình
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
          )}

          {/* Density Toggle */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setCompact((value) => !value)}
            className={cn('h-8 gap-1.5 text-xs', mobileMode === 'agenda' && 'hidden md:inline-flex')}
            aria-pressed={!compact}
          >
            {compact ? (
              <>
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Mở rộng</span>
              </>
            ) : (
              <>
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Vừa màn hình</span>
              </>
            )}
          </Button>

          {/* Axis Mode Toggle */}
          <div
            role="group"
            aria-label="Đơn vị trục thời gian"
            className={cn(
              'inline-flex items-center rounded-lg border bg-background p-0.5 text-xs',
              mobileMode === 'agenda' && 'hidden md:inline-flex'
            )}
          >
            <button
              type="button"
              aria-pressed={axisMode === 'hour'}
              onClick={() => setAxisMode('hour')}
              className={cn(
                'inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors',
                axisMode === 'hour'
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Clock className="w-3 h-3" />
              Theo giờ
            </button>
            <button
              type="button"
              aria-pressed={axisMode === 'period'}
              onClick={() => setAxisMode('period')}
              className={cn(
                'inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-medium transition-colors',
                axisMode === 'period'
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <GraduationCap className="w-3 h-3" />
              Theo tiết
            </button>
          </div>
        </div>
      </div>

      {/* Empty State Banner (keeps FullCalendar mounted so navigation still works smoothly) */}
      {showEmptyBanner && (
        <div className="rounded-xl border border-dashed bg-card/70 px-3.5 py-2.5 flex flex-col sm:flex-row items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 text-center sm:text-left">
            <div className="hidden sm:flex h-8 w-8 items-center justify-center rounded-full bg-primary/10 text-primary shrink-0">
              <CalendarIcon className="h-4 w-4" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground">
                {hasActiveFilter
                  ? 'Không có buổi học nào khớp bộ lọc trong tuần này'
                  : 'Tuần này chưa có buổi học nào được lên lịch'}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {hasActiveFilter
                  ? 'Thử xóa bộ lọc môn học/trạng thái hoặc chuyển sang tuần khác.'
                  : 'Bạn có thể chuyển tuần, thêm buổi học bù hoặc nhập thời khóa biểu từ Excel/ảnh.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {hasActiveFilter && onClearFilter ? (
              <Button variant="outline" size="sm" onClick={onClearFilter} className="gap-1.5 text-xs">
                <FilterX className="h-3.5 w-3.5" />
                Xóa bộ lọc
              </Button>
            ) : (
              <>
                {onOpenMakeup && (
                  <Button variant="outline" size="sm" onClick={onOpenMakeup} className="gap-1.5 text-xs">
                    <CalendarPlus className="h-3.5 w-3.5" />
                    Thêm học bù
                  </Button>
                )}
                {onOpenImport && (
                  <Button variant="secondary" size="sm" onClick={onOpenImport} className="gap-1.5 text-xs">
                    <Upload className="h-3.5 w-3.5" />
                    Nhập TKB
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Mobile Day-by-Day Agenda View (optional toggle on small screens) */}
      {mobileMode === 'agenda' && (
        <div className="md:hidden space-y-2.5">
          {showInitialSkeleton ? (
            <div className="space-y-2.5 animate-pulse">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="h-24 rounded-xl border bg-card p-3" />
              ))}
            </div>
          ) : (
            groupedWeekDays.map((day) => (
              <div
                key={day.dateKey}
                className={cn(
                  'rounded-xl border bg-card p-3 space-y-2 transition-colors',
                  day.isToday && 'border-primary/60 ring-1 ring-primary/20'
                )}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center justify-center rounded-md px-2 py-0.5 text-xs font-semibold',
                        day.isToday
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-foreground'
                      )}
                    >
                      {day.full}
                    </span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {day.displayDate}
                    </span>
                    {day.isToday && (
                      <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                        Hôm nay
                      </Badge>
                    )}
                    {day.holidays.length > 0 && (
                      <Badge
                        variant="outline"
                        className="text-[10px] px-1.5 py-0 border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                      >
                        {day.holidays[0].name}
                      </Badge>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {day.items.length > 0
                      ? `${day.items.length} buổi`
                      : day.holidays.length > 0
                        ? 'Nghỉ lễ'
                        : 'Trống'}
                  </span>
                </div>

                {day.items.length > 0 && (
                  <div className="space-y-2">
                    {day.items.map((session) => {
                      const palette = getCoursePalette(session.course?.color);
                      const isCancelled = session.status === 'cancelled';
                      return (
                        <button
                          key={session.id}
                          type="button"
                          onClick={() => onSelectSession(session.id)}
                          style={isCancelled ? undefined : palette.cssVars}
                          className={cn(
                            'w-full text-left rounded-lg border border-l-4 p-2.5 transition-all',
                            isCancelled
                              ? 'bg-slate-100/90 border-slate-300 border-l-rose-500 text-slate-600 dark:bg-slate-900/80 dark:border-slate-700 dark:text-slate-400'
                              : 'bg-[var(--c-bg)] border-[var(--c-border)] border-l-[var(--c-accent)] text-[var(--c-text)] dark:bg-[var(--c-dark-bg)] dark:border-[var(--c-dark-border)] dark:text-[var(--c-dark-text)]'
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={cn(
                                'text-sm font-semibold',
                                isCancelled && 'line-through'
                              )}
                            >
                              {session.course?.name}
                            </span>
                            <span className="text-[11px] font-medium tabular-nums shrink-0">
                              {normalizeTime(session.startTime)}–{normalizeTime(session.endTime)}
                              {(() => {
                                const shift = getShiftShortLabel(
                                  detectShiftFromTime(
                                    session.startTime,
                                    session.endTime,
                                    effectivePeriods
                                  )
                                );
                                return shift ? ` · ${shift}` : '';
                              })()}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 mt-1 text-xs opacity-90">
                            <span>
                              {formatRoomLabel(session.room, 'long') ||
                                session.location ||
                                formatShortDate(session.date)}
                            </span>
                            <span className="text-[11px] font-medium">
                              {session.type === 'makeup'
                                ? 'Học bù • '
                                : session.type === 'moved'
                                  ? 'Đổi lịch • '
                                  : ''}
                              {SESSION_STATUS_LABELS[session.status] || session.status}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* FullCalendar Week Grid (kept mounted so datesSet & ref API stay active) */}
      <div
        className={cn(
          'relative rounded-xl border bg-card p-1.5 sm:p-3 shadow-sm overflow-x-auto',
          mobileMode === 'agenda' && 'hidden md:block'
        )}
      >
        {showInitialSkeleton && (
          <div className="absolute inset-0 z-20 bg-card/90 backdrop-blur-[1px] p-3">
            <WeekViewSkeleton />
          </div>
        )}

        <div
          ref={gridContainerRef}
          className={cn(
            'flex items-stretch',
            // Seamless divider between vertical Shift Rail and FullCalendar Time Axis
            '[&_.fc-scrollgrid]:!rounded-l-none [&_.fc-scrollgrid]:!border-l-0',
            // Prominent red current-time indicator line + dot clipped cleanly inside today's column
            '[&_.fc-timegrid-now-indicator-line]:border-t-2 [&_.fc-timegrid-now-indicator-line]:border-rose-500 [&_.fc-timegrid-now-indicator-line]:z-20',
            "[&_.fc-timegrid-now-indicator-line]:before:content-[''] [&_.fc-timegrid-now-indicator-line]:before:absolute [&_.fc-timegrid-now-indicator-line]:before:left-0 [&_.fc-timegrid-now-indicator-line]:before:-top-[5px] [&_.fc-timegrid-now-indicator-line]:before:h-2 [&_.fc-timegrid-now-indicator-line]:before:w-2 [&_.fc-timegrid-now-indicator-line]:before:rounded-full [&_.fc-timegrid-now-indicator-line]:before:bg-rose-500 [&_.fc-timegrid-now-indicator-line]:before:ring-2 [&_.fc-timegrid-now-indicator-line]:before:ring-rose-500/25",
            '[&_.fc-timegrid-now-indicator-arrow]:hidden',
            '[&_.fc-timegrid-cols]:overflow-hidden',
            '[&_.fc-timegrid-event_.fc-event-main]:p-0.5',
            '[&_.fc-timegrid-col.fc-day-today]:bg-primary/[0.025]',
            '[&_.fc-col-header-cell.fc-day-today]:bg-primary/10 [&_.fc-col-header-cell.fc-day-today_.fc-col-header-cell-cushion]:text-primary [&_.fc-col-header-cell.fc-day-today_.fc-col-header-cell-cushion]:font-bold',
            '[&_.fc-timegrid-axis-frame]:justify-end [&_.fc-timegrid-slot-label-frame]:text-right',
            '[&_.fc-timegrid-slots]:bg-[radial-gradient(hsl(var(--muted-foreground)/0.14)_1px,transparent_1px)] [&_.fc-timegrid-slots]:[background-size:16px_16px]',
            compact
              ? cn(
                  'w-full min-w-[680px] sm:min-w-0 [&_.fc-col-header-cell]:!py-1 [&_.fc-col-header-cell-cushion]:text-[11px] sm:[&_.fc-col-header-cell-cushion]:text-xs [&_.fc-timegrid-slot]:h-auto',
                  showEmptyBanner
                    ? 'h-[clamp(380px,calc(100dvh-260px),740px)]'
                    : 'h-[clamp(430px,calc(100dvh-205px),800px)]'
                )
              : calendarMode === 'timeGridDay'
                ? 'w-full min-w-0 [&_.fc-timegrid-slot]:h-[2.3em]'
                : 'min-w-[720px] sm:min-w-0 [&_.fc-timegrid-slot]:h-[2.2em]'
          )}
        >
          {/* Dedicated Vertical Shift Rail separated from the Time Axis by a vertical divider */}
          <div
            aria-label="Cột ca học theo khung giờ"
            className="relative w-[78px] sm:w-[94px] shrink-0 rounded-l-xl border border-r-2 border-border bg-muted/20 select-none overflow-hidden"
          >
            {/* Header cell aligned with FullCalendar day headers */}
            <button
              type="button"
              disabled={!onUpdateClassPeriod}
              onClick={() => onUpdateClassPeriod && setShiftEditorOpen(true)}
              style={{ height: `${railGeometry.top}px` }}
              title={onUpdateClassPeriod ? 'Nhấn để chỉnh giờ từng ca học' : 'Ca học'}
              className={cn(
                'w-full border-b border-border bg-muted/50 flex flex-col items-center justify-center gap-0.5 text-[11px] sm:text-xs font-semibold text-muted-foreground transition-colors',
                onUpdateClassPeriod && 'hover:bg-muted hover:text-foreground cursor-pointer'
              )}
            >
              <span>Ca học</span>
            </button>

            {/* Proportional shift bands aligned pixel-for-pixel with FullCalendar slots */}
            {railGeometry.height > 0 && (
              <div
                className="absolute inset-x-0"
                style={{
                  top: `${railGeometry.top}px`,
                  height: `${railGeometry.height}px`,
                }}
              >
                {visibleShifts.map((shift, idx) => (
                  <button
                    key={shift.ca}
                    type="button"
                    disabled={!onUpdateClassPeriod}
                    onClick={() => onUpdateClassPeriod && setShiftEditorOpen(true)}
                    style={{
                      top: `${shift.topPct}%`,
                      height: `${shift.heightPct}%`,
                    }}
                    title={`Ca ${shift.ca}: ${formatShortVnTime(shift.start)}–${formatShortVnTime(shift.end)} (${SHIFT_PERIOD_LABELS[shift.ca] || ''})${onUpdateClassPeriod ? ' — Nhấn để chỉnh giờ ca' : ''}`}
                    className={cn(
                      'absolute inset-x-0 flex flex-col items-center justify-center px-1 text-center border-y border-border/80 transition-colors gap-0.5',
                      idx % 2 === 0
                        ? 'bg-primary/[0.07] dark:bg-primary/[0.12]'
                        : 'bg-primary/[0.03] dark:bg-primary/[0.07]',
                      shift.ca === 5 && 'bg-indigo-500/10 dark:bg-indigo-500/15',
                      onUpdateClassPeriod && 'hover:bg-primary/15 cursor-pointer'
                    )}
                  >
                    <span className="text-[11px] sm:text-xs font-bold leading-none text-primary">
                      Ca {shift.ca}
                    </span>
                    <span className="text-[10.5px] sm:text-xs font-semibold leading-tight text-foreground/90 tabular-nums whitespace-nowrap">
                      {formatShortVnTime(shift.start)}–{formatShortVnTime(shift.end)}
                    </span>
                    <span className="text-[9px] sm:text-[9.5px] leading-none text-muted-foreground/85 hidden sm:inline">
                      {SHIFT_PERIOD_LABELS[shift.ca]}
                    </span>
                  </button>
                ))}

                {lunchGap && (
                  <div
                    style={{
                      top: `${lunchGap.topPct}%`,
                      height: `${lunchGap.heightPct}%`,
                    }}
                    className="absolute inset-x-0 flex flex-col items-center justify-center bg-muted/45 text-center px-1"
                  >
                    <span className="text-[9.5px] sm:text-[10px] font-semibold text-muted-foreground leading-tight">
                      Nghỉ trưa
                    </span>
                    <span className="text-[9px] sm:text-[9.5px] text-muted-foreground/80 tabular-nums leading-tight">
                      {formatShortVnTime(effectivePeriods[2]?.end)}–{formatShortVnTime(effectivePeriods[3]?.start)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="relative flex-1 min-w-0 h-full">
            {lunchGap && railGeometry.height > 0 && (
              <div
                aria-hidden="true"
                style={{
                  top: `${railGeometry.top + (railGeometry.height * lunchGap.topPct) / 100}px`,
                  height: `${(railGeometry.height * lunchGap.heightPct) / 100}px`,
                }}
                className="pointer-events-none absolute left-[48px] right-0 z-[1] flex items-center justify-center border-y border-dashed border-border/50 bg-muted/20"
              >
                <span className="rounded-full bg-background/80 px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground/75 border border-border/40">
                  Nghỉ trưa · {formatShortVnTime(effectivePeriods[2]?.end)}–{formatShortVnTime(effectivePeriods[3]?.start)}
                </span>
              </div>
            )}

            {!loading && calendarMode === 'timeGridWeek' && railGeometry.height > 0 && groupedWeekDays.length === 7 && (
              <div
                aria-hidden="true"
                style={{
                  top: `${railGeometry.top}px`,
                  height: `${railGeometry.height}px`,
                }}
                className="pointer-events-none absolute left-[48px] right-0 z-[2] grid grid-cols-7"
              >
                {groupedWeekDays.map((day) => (
                  <div
                    key={day.dateKey}
                    className="flex items-start justify-center pt-7 sm:pt-9"
                  >
                    {day.items.length === 0 && (
                      <button
                        type="button"
                        onClick={() => onOpenMakeup?.()}
                        disabled={!onOpenMakeup}
                        className={cn(
                          'pointer-events-auto rounded-lg border border-dashed border-border/60 bg-background/85 px-2 py-1 text-[10px] font-medium text-muted-foreground/80 backdrop-blur-[1px] transition-colors',
                          onOpenMakeup && 'hover:border-primary/50 hover:text-primary hover:bg-primary/5 cursor-pointer'
                        )}
                      >
                        {onOpenMakeup ? '+ Trống lịch' : 'Trống lịch'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            <FullCalendar
              ref={calendarRef}
              plugins={[timeGridPlugin, interactionPlugin]}
              initialView="timeGridWeek"
              locale={viLocale}
              firstDay={1}
              headerToolbar={false}
              slotMinTime={slotMinTime}
              slotMaxTime={slotMaxTime}
              slotDuration={compact ? '01:00:00' : '00:30:00'}
              snapDuration="00:15:00"
              slotLabelInterval="01:00:00"
              slotLabelContent={slotLabelContent}
              slotLabelFormat={{
                hour: '2-digit',
                minute: '2-digit',
                hour12: false,
              }}
              dayHeaderContent={dayHeaderContent}
              allDaySlot={false}
              nowIndicator={true}
              slotEventOverlap={false}
              editable={Boolean(onSessionReschedule)}
              eventDurationEditable={Boolean(onSessionReschedule)}
              height={compact ? '100%' : 'auto'}
              eventMinHeight={compact ? 26 : 40}
              dayHeaderClassNames={compact ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'}
              expandRows={true}
              events={events}
              eventContent={renderEventContent}
              eventClick={handleEventClick}
              eventDrop={handleEventDropOrResize}
              eventResize={handleEventDropOrResize}
              datesSet={handleDatesSet}
              eventClassNames="!bg-transparent !border-0 !shadow-none !p-0 overflow-visible"
            />
          </div>
        </div>
      </div>

      {onSessionReschedule && (
        <p className="text-xs text-muted-foreground px-1 print:hidden">
          Mẹo: Nhấn vào thẻ môn học để mở ghi chú, checklist & tài liệu; kéo thả thẻ trên lưới tuần để dời ngày hoặc đổi giờ học.
        </p>
      )}
    </div>
  );
}
