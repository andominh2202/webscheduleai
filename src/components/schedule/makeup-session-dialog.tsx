'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  CalendarPlus,
  Clock,
  FlaskConical,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/components/ui/toast';
import { VnDateInput, isoToVnDisplay } from '@/components/ui/vn-date-input';
import { addVnDays, parseVnDate, toVnDateString } from '@/lib/timezone';
import { cn, formatRoomLabel } from '@/lib/utils';
import type { ListViewCourse } from './list-view';

interface MakeupSessionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  courses: ListViewCourse[];
  onSaved?: () => void;
}

type SessionKind = 'makeup' | 'moved' | 'practice' | 'regular';

const SESSION_KIND_OPTIONS: Array<{
  value: SessionKind;
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    value: 'makeup',
    label: 'Học bù',
    desc: 'Bù buổi nghỉ trước',
    icon: CalendarPlus,
  },
  {
    value: 'practice',
    label: 'Thực hành',
    desc: 'Thêm từng tuần TH',
    icon: FlaskConical,
  },
  {
    value: 'moved',
    label: 'Đổi lịch',
    desc: 'Dời sang giờ khác',
    icon: RefreshCw,
  },
  {
    value: 'regular',
    label: 'Tăng cường',
    desc: 'Ôn tập / phụ đạo',
    icon: Sparkles,
  },
];

const DEFAULT_PRESET_SLOTS = [
  { label: 'Ca 1', start: '07:00', end: '09:25' },
  { label: 'Ca 2', start: '09:35', end: '12:00' },
  { label: 'Ca 3', start: '13:00', end: '15:25' },
  { label: 'Ca 4', start: '15:35', end: '18:00' },
  { label: 'Ca 5 (Tối)', start: '18:15', end: '21:00' },
];

const CLASS_PERIODS_STORAGE_KEY = 'webschedule-class-periods-v1';

function computeDurationLabel(start: string, end: string): string | null {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return null;
  const diff = eh * 60 + em - (sh * 60 + sm);
  if (diff <= 0) return null;
  const hours = Math.floor(diff / 60);
  const mins = diff % 60;
  if (hours > 0 && mins > 0) return `${hours} giờ ${mins} phút`;
  if (hours > 0) return `${hours} giờ`;
  return `${mins} phút`;
}

interface LiveConflictItem {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  courseName: string;
  room?: string | null;
}

function toMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

function timesOverlap(s1: string, e1: string, s2: string, e2: string): boolean {
  return toMinutes(s1) < toMinutes(e2) && toMinutes(s2) < toMinutes(e1);
}

export function MakeupSessionDialog({
  open,
  onOpenChange,
  courses,
  onSaved,
}: MakeupSessionDialogProps) {
  const [courseId, setCourseId] = React.useState('');
  const [date, setDate] = React.useState(() => toVnDateString(new Date()));
  const [extraDates, setExtraDates] = React.useState<string[]>([]);
  const [startTime, setStartTime] = React.useState('07:00');
  const [endTime, setEndTime] = React.useState('09:25');
  const [room, setRoom] = React.useState('');
  const [location, setLocation] = React.useState('');
  const [type, setType] = React.useState<SessionKind>('makeup');
  const [content, setContent] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [presetSlots, setPresetSlots] = React.useState(DEFAULT_PRESET_SLOTS);
  const [liveConflicts, setLiveConflicts] = React.useState<LiveConflictItem[]>([]);
  const [checkingConflicts, setCheckingConflicts] = React.useState(false);
  const [allowConflict, setAllowConflict] = React.useState(false);
  const [submitError, setSubmitError] = React.useState('');

  React.useEffect(() => {
    if (!open) return;
    setCourseId((prev) => prev || courses[0]?.id || '');

    try {
      const saved = window.localStorage.getItem(CLASS_PERIODS_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as Record<string, { start?: string; end?: string }>;
      const customSlots = [1, 2, 3, 4, 5].map((ca, idx) => {
        const p = parsed[String(ca)];
        if (p?.start && p?.end && p.start < p.end) {
          return { label: ca === 5 ? 'Ca 5 (Tối)' : `Ca ${ca}`, start: p.start, end: p.end };
        }
        return DEFAULT_PRESET_SLOTS[idx];
      });
      setPresetSlots(customSlots);
    } catch {
      // Fallback to default preset slots
    }
  }, [open, courses]);

  const allSelectedDates = React.useMemo(() => {
    const list = [date, ...extraDates].filter(Boolean);
    return Array.from(new Set(list)).sort();
  }, [date, extraDates]);

  const appendWeeksFromLast = (weeks: number) => {
    const anchor = allSelectedDates[allSelectedDates.length - 1] || date;
    if (!anchor) return;
    const nextIso = toVnDateString(addVnDays(parseVnDate(anchor), weeks * 7));
    if (nextIso === date || extraDates.includes(nextIso)) return;
    setExtraDates((prev) => [...prev, nextIso].sort());
  };

  const removeSelectedDate = (targetIso: string) => {
    if (allSelectedDates.length <= 1) return;
    if (targetIso === date) {
      const [nextPrimary, ...rest] = extraDates;
      setDate(nextPrimary || date);
      setExtraDates(rest);
    } else {
      setExtraDates((prev) => prev.filter((d) => d !== targetIso));
    }
  };

  const timeInvalid = Boolean(startTime && endTime && startTime >= endTime);
  const durationLabel = React.useMemo(
    () => computeDurationLabel(startTime, endTime),
    [startTime, endTime]
  );

  // Live conflict check inside modal whenever selected dates or time range change
  React.useEffect(() => {
    setAllowConflict(false);
    setSubmitError('');

    if (!open || allSelectedDates.length === 0 || !startTime || !endTime || startTime >= endTime) {
      setLiveConflicts([]);
      setCheckingConflicts(false);
      return;
    }

    const controller = new AbortController();
    const minDate = allSelectedDates[0];
    const maxDate = allSelectedDates[allSelectedDates.length - 1];
    const selectedSet = new Set(allSelectedDates);

    const timer = setTimeout(async () => {
      setCheckingConflicts(true);
      try {
        const res = await fetch(
          `/api/sessions?startDate=${encodeURIComponent(minDate)}&endDate=${encodeURIComponent(maxDate)}`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = (await res.json()) as Array<{
          id: string;
          date: string;
          startTime: string;
          endTime: string;
          status: string;
          room?: string | null;
          course?: { name?: string };
        }>;
        const hits: LiveConflictItem[] = [];
        for (const sess of Array.isArray(data) ? data : []) {
          if (sess.status === 'cancelled' || sess.status === 'holiday') continue;
          const sessDate = toVnDateString(sess.date);
          if (!selectedSet.has(sessDate)) continue;
          if (timesOverlap(startTime, endTime, sess.startTime, sess.endTime)) {
            hits.push({
              id: sess.id,
              date: sessDate,
              startTime: sess.startTime,
              endTime: sess.endTime,
              courseName: sess.course?.name || 'Môn học khác',
              room: sess.room,
            });
          }
        }
        if (!controller.signal.aborted) {
          setLiveConflicts(hits);
        }
      } catch (err: unknown) {
        if ((err as Error)?.name !== 'AbortError') {
          // ignore transient error; backend still validates on submit
        }
      } finally {
        if (!controller.signal.aborted) {
          setCheckingConflicts(false);
        }
      }
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, allSelectedDates, startTime, endTime]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');

    if (!courseId) {
      toast.error('Vui lòng chọn môn học');
      return;
    }
    if (allSelectedDates.length === 0) {
      toast.error('Vui lòng chọn ít nhất một ngày học');
      return;
    }
    if (startTime >= endTime) {
      toast.error('Giờ kết thúc phải sau giờ bắt đầu');
      return;
    }
    if (liveConflicts.length > 0 && !allowConflict) {
      const first = liveConflicts[0];
      const msg = `Trùng lịch với môn "${first.courseName}" vào ${isoToVnDisplay(first.date)} (${first.startTime}–${first.endTime}). Hãy đổi khung giờ khác hoặc chọn "Vẫn thêm buổi học dù bị trùng giờ".`;
      setSubmitError(msg);
      toast.error(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/sessions/makeup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          courseId,
          date: allSelectedDates[0],
          dates: allSelectedDates,
          startTime,
          endTime,
          room: room.trim() || undefined,
          location: location.trim() || undefined,
          type,
          content: content.trim() || undefined,
          allowConflict,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (Array.isArray(data?.conflicts) && data.conflicts.length > 0) {
          setLiveConflicts(
            data.conflicts.map(
              (c: {
                id: string;
                date: string;
                startTime: string;
                endTime: string;
                room?: string | null;
                course?: { name?: string };
              }) => ({
                id: c.id,
                date: c.date,
                startTime: c.startTime,
                endTime: c.endTime,
                courseName: c.course?.name || 'Môn học khác',
                room: c.room,
              })
            )
          );
        }
        throw new Error(data?.error || 'Không thể tạo buổi học');
      }

      const createdCount = Number(data.createdCount ?? 1);
      if (Array.isArray(data.conflicts) && data.conflicts.length > 0) {
        const conflictName = data.conflicts[0].course?.name || 'môn khác';
        toast.warning(
          `Đã tạo ${createdCount} buổi học, nhưng có buổi bị trùng giờ với ${conflictName}`
        );
      } else if (createdCount > 1) {
        toast.success(`Đã thêm ${createdCount} buổi học vào thời khóa biểu`);
      } else {
        toast.success('Đã thêm buổi học vào thời khóa biểu');
      }

      setExtraDates([]);
      setRoom('');
      setLocation('');
      setContent('');
      setAllowConflict(false);
      setSubmitError('');
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Tạo buổi học thất bại';
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[88dvh] overflow-y-auto pt-6 sm:pt-7 pb-6">
        <DialogHeader className="pt-0.5">
          <DialogTitle className="flex items-center gap-2">
            <CalendarPlus className="h-5 w-5 text-primary" />
            Thêm buổi Thực hành / Học bù / Đổi lịch
          </DialogTitle>
          <DialogDescription>
            Thêm 1 buổi đơn lẻ hoặc chọn nhiều tuần (thực hành từng tuần, học bù, đổi lịch) mà không ảnh hưởng lịch lặp gốc.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Course Selector */}
          <div className="space-y-1.5">
            <Label htmlFor="makeup-course-select">Môn học *</Label>
            {courses.length === 0 ? (
              <div className="rounded-lg border border-dashed border-amber-400/70 bg-amber-50/50 dark:bg-amber-950/20 p-3 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                <span>Bạn chưa có môn học nào trong học kỳ này.</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs shrink-0"
                  asChild
                >
                  <Link href="/courses?action=add" onClick={() => onOpenChange(false)}>
                    Tạo môn học
                  </Link>
                </Button>
              </div>
            ) : (
              <Select value={courseId} onValueChange={setCourseId}>
                <SelectTrigger id="makeup-course-select">
                  <SelectValue placeholder="Chọn môn học" />
                </SelectTrigger>
                <SelectContent>
                  {courses.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: c.color }}
                        />
                        <span className="font-medium">{c.name}</span>
                        {c.courseCode && (
                          <span className="text-xs text-muted-foreground">
                            ({c.courseCode})
                          </span>
                        )}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Session Kind Segmented Cards */}
          <div className="space-y-1.5">
            <Label>Loại buổi học</Label>
            <div
              role="radiogroup"
              aria-label="Chọn loại buổi học"
              className="grid grid-cols-2 sm:grid-cols-4 gap-2"
            >
              {SESSION_KIND_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const selected = type === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setType(opt.value)}
                    className={cn(
                      'flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      selected
                        ? 'border-primary bg-primary/10 text-foreground shadow-sm ring-1 ring-primary/30'
                        : 'border-border bg-card hover:bg-accent/50 text-muted-foreground'
                    )}
                  >
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Icon
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          selected ? 'text-primary' : 'text-muted-foreground'
                        )}
                      />
                      {opt.label}
                    </span>
                    <span className="text-[11px] leading-snug text-muted-foreground hidden sm:inline">
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date & Time + Quick Period Presets */}
          <div className="space-y-2 rounded-xl border bg-muted/25 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground">
                <Clock className="h-3.5 w-3.5 text-primary" />
                Chọn nhanh ca học
              </span>
              {durationLabel && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                  Thời lượng: {durationLabel}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {presetSlots.map((slot) => {
                const isSelected =
                  startTime === slot.start && endTime === slot.end;
                return (
                  <button
                    key={slot.label}
                    type="button"
                    onClick={() => {
                      setStartTime(slot.start);
                      setEndTime(slot.end);
                    }}
                    className={cn(
                      'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                      isSelected
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'
                    )}
                  >
                    {slot.label} ({slot.start}–{slot.end})
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="space-y-1">
                <Label htmlFor="makeup-date" className="text-xs">
                  Ngày học (dd/mm/yyyy) *
                </Label>
                <VnDateInput
                  id="makeup-date"
                  value={date}
                  onChange={(iso) => {
                    if (iso) setDate(iso);
                  }}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="makeup-start-time" className="text-xs">
                  Giờ bắt đầu *
                </Label>
                <Input
                  id="makeup-start-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="makeup-end-time" className="text-xs">
                  Giờ kết thúc *
                </Label>
                <Input
                  id="makeup-end-time"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  aria-invalid={timeInvalid}
                  required
                />
              </div>
            </div>

            {/* Multi-week / Practice Dates Quick Builder */}
            <div className="space-y-2 pt-2 border-t border-dashed border-border/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Thêm nhiều tuần (VD: lịch thực hành từng tuần) — đang chọn{' '}
                  <strong className="text-foreground">{allSelectedDates.length} buổi</strong>
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-[11px] gap-1 bg-background"
                    onClick={() => appendWeeksFromLast(1)}
                  >
                    <Plus className="h-3 w-3" />
                    <span>+1 tuần</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-[11px] gap-1 bg-background"
                    onClick={() => appendWeeksFromLast(2)}
                  >
                    <Plus className="h-3 w-3" />
                    <span>+2 tuần</span>
                  </Button>
                </div>
              </div>

              {allSelectedDates.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {allSelectedDates.map((iso, idx) => (
                    <span
                      key={iso}
                      className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-0.5 text-[11px] font-medium tabular-nums"
                    >
                      <span className="text-muted-foreground">B{idx + 1}:</span>
                      <span>{isoToVnDisplay(iso)}</span>
                      <button
                        type="button"
                        onClick={() => removeSelectedDate(iso)}
                        aria-label={`Bỏ ngày ${isoToVnDisplay(iso)}`}
                        className="ml-0.5 rounded hover:bg-destructive/15 hover:text-destructive p-0.5"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {timeInvalid && (
              <p
                role="alert"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-destructive"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                Giờ kết thúc phải muộn hơn giờ bắt đầu.
              </p>
            )}

            {checkingConflicts && !timeInvalid && (
              <p className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" />
                Đang kiểm tra trùng lịch...
              </p>
            )}

            {liveConflicts.length > 0 && !timeInvalid && (
              <div
                role="alert"
                className="rounded-lg border border-amber-400/70 bg-amber-50/90 dark:border-amber-700 dark:bg-amber-950/35 p-3 space-y-2 text-xs text-amber-900 dark:text-amber-200"
              >
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div className="space-y-1">
                    <p className="font-semibold">
                      Phát hiện trùng lịch ({liveConflicts.length} buổi):
                    </p>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {liveConflicts.slice(0, 4).map((c) => (
                        <li key={c.id}>
                          <strong>{c.courseName}</strong> — {isoToVnDisplay(c.date)} ({c.startTime}–{c.endTime}
                          {formatRoomLabel(c.room) ? `, ${formatRoomLabel(c.room)}` : ''})
                        </li>
                      ))}
                      {liveConflicts.length > 4 && (
                        <li>và {liveConflicts.length - 4} buổi trùng khác...</li>
                      )}
                    </ul>
                  </div>
                </div>
                <label
                  htmlFor="makeup-allow-conflict"
                  className="flex items-center gap-2 pt-1 border-t border-amber-300/60 dark:border-amber-800/60 cursor-pointer select-none font-medium"
                >
                  <Checkbox
                    id="makeup-allow-conflict"
                    checked={allowConflict}
                    onCheckedChange={(checked) => {
                      setAllowConflict(checked === true);
                      if (checked === true) setSubmitError('');
                    }}
                  />
                  <span>Vẫn thêm buổi học dù bị trùng giờ</span>
                </label>
              </div>
            )}

            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{submitError}</span>
              </div>
            )}
          </div>

          {/* Room & Location */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="makeup-room" className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                Phòng học
              </Label>
              <Input
                id="makeup-room"
                placeholder="VD: B1-205 hoặc Zoom"
                value={room}
                onChange={(e) => setRoom(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="makeup-location">Địa điểm / Cơ sở</Label>
              <Input
                id="makeup-location"
                placeholder="VD: Cơ sở 1"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>
          </div>

          {/* Content / Note */}
          <div className="space-y-1.5">
            <Label htmlFor="makeup-content">Ghi chú buổi học (tùy chọn)</Label>
            <Textarea
              id="makeup-content"
              placeholder="VD: Học bù cho buổi nghỉ tuần trước, mang theo laptop..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              className="min-h-[72px]"
            />
          </div>

          <DialogFooter className="gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={submitting || courses.length === 0 || timeInvalid}
            >
              {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {allSelectedDates.length > 1
                ? `Thêm ${allSelectedDates.length} buổi vào lịch`
                : 'Thêm vào lịch'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
