'use client';

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { format } from 'date-fns';
import {
  Calendar,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Filter,
  FilterX,
  HelpCircle,
  Image as ImageIcon,
  List,
  PartyPopper,
  Printer,
  RefreshCw,
  Upload,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/toast';
import { dedupeRequest, getCached, invalidateCache, setCached } from '@/lib/client-cache';
import { isValidTime24, isValidTimeRange } from '@/lib/date-time-validation';
import { cn, formatRoomLabel, SESSION_STATUS_LABELS } from '@/lib/utils';
import type { HolidayRecord } from '@/lib/vn-holidays';
import { DayViewSkeleton } from '@/components/schedule/day-view';
import { WeekViewSkeleton, type WeekViewSession } from '@/components/schedule/week-view';
import { ScheduleImportDialog } from '@/components/schedule/schedule-import-dialog';
import { HolidayManagerDialog } from '@/components/schedule/holiday-manager-dialog';
import {
  MonthViewSkeleton,
  type MonthViewAssignment,
  type MonthViewExam,
} from '@/components/schedule/month-view';
import { ListViewSkeleton, type ListViewCourse } from '@/components/schedule/list-view';

const DayView = dynamic(
  () => import('@/components/schedule/day-view').then((m) => m.DayView),
  { ssr: false, loading: () => <DayViewSkeleton /> }
);

const WeekView = dynamic(
  () => import('@/components/schedule/week-view').then((m) => m.WeekView),
  { ssr: false, loading: () => <WeekViewSkeleton /> }
);

const MonthView = dynamic(
  () => import('@/components/schedule/month-view').then((m) => m.MonthView),
  { ssr: false, loading: () => <MonthViewSkeleton /> }
);

const ListView = dynamic(
  () => import('@/components/schedule/list-view').then((m) => m.ListView),
  { ssr: false, loading: () => <ListViewSkeleton /> }
);

const SessionDetailPanel = dynamic(
  () => import('@/components/sessions/session-detail-panel').then((m) => m.SessionDetailPanel),
  { ssr: false }
);

const MakeupSessionDialog = dynamic(
  () => import('@/components/schedule/makeup-session-dialog').then((m) => m.MakeupSessionDialog),
  { ssr: false }
);

type ScheduleTab = 'day' | 'week' | 'month' | 'list';
type ScheduleSession = WeekViewSession;
type ClassPeriod = { start: string; end: string };

interface ScheduleOverviewResponse {
  courses?: ListViewCourse[];
  assignments?: MonthViewAssignment[];
  exams?: MonthViewExam[];
  sessions?: ScheduleSession[];
  holidays?: HolidayRecord[];
}

const DEFAULT_CLASS_PERIODS: Record<number, ClassPeriod> = {
  1: { start: '07:00', end: '09:25' },
  2: { start: '09:35', end: '12:00' },
  3: { start: '13:00', end: '15:25' },
  4: { start: '15:35', end: '18:00' },
  5: { start: '18:15', end: '21:00' },
};
const CLASS_PERIODS_STORAGE_KEY = 'webschedule-class-periods-v1';

function exportWeekScheduleToPng(sessions: ScheduleSession[], startDate?: Date) {
  const canvas = document.createElement('canvas');
  const width = 1280;
  const height = 820;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('THỜI KHÓA BIỂU TUẦN - WebScheduleAI', 36, 42);

  const dayLabels = ['Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7', 'CN'];
  const leftMargin = 80;
  const topMargin = 80;
  const gridWidth = width - leftMargin - 30;
  const colWidth = gridWidth / 7;
  const startHour = 6;
  const endHour = 22;
  const hourHeight = (height - topMargin - 30) / (endHour - startHour);

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(leftMargin, topMargin - 32, gridWidth, 32);
  ctx.font = 'bold 14px sans-serif';
  ctx.fillStyle = '#1e293b';
  for (let d = 0; d < 7; d++) {
    ctx.fillText(dayLabels[d], leftMargin + d * colWidth + 12, topMargin - 10);
  }

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  ctx.font = '12px sans-serif';
  ctx.fillStyle = '#64748b';

  for (let h = startHour; h <= endHour; h++) {
    const y = topMargin + (h - startHour) * hourHeight;
    ctx.beginPath();
    ctx.moveTo(leftMargin, y);
    ctx.lineTo(leftMargin + gridWidth, y);
    ctx.stroke();
    ctx.fillText(`${String(h).padStart(2, '0')}:00`, 24, y + 4);
  }

  for (let d = 0; d <= 7; d++) {
    const x = leftMargin + d * colWidth;
    ctx.beginPath();
    ctx.moveTo(x, topMargin - 32);
    ctx.lineTo(x, topMargin + (endHour - startHour) * hourHeight);
    ctx.stroke();
  }

  const toMin = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  sessions.forEach((s) => {
    if (s.status === 'cancelled') return;
    const d = new Date(s.date);
    if (startDate) {
      const diff = Math.floor((d.getTime() - startDate.getTime()) / 86400000);
      if (diff < -1 || diff > 7) return;
    }
    const dow = d.getDay();
    const colIdx = dow === 0 ? 6 : dow - 1;
    const startM = toMin(s.startTime);
    const endM = toMin(s.endTime);

    const x = leftMargin + colIdx * colWidth + 4;
    const y = topMargin + ((startM - startHour * 60) / 60) * hourHeight;
    const w = colWidth - 8;
    const h = Math.max(24, ((endM - startM) / 60) * hourHeight - 2);

    ctx.fillStyle = s.course?.color || '#3b82f6';
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 6);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText((s.course?.name || '').slice(0, 20), x + 6, y + 16);
    ctx.font = '11px sans-serif';
    ctx.fillText(`${s.startTime}-${s.endTime}`, x + 6, y + 32);
    const roomLabel = formatRoomLabel(s.room);
    if (roomLabel && h > 44) {
      ctx.fillText(roomLabel, x + 6, y + 46);
    }
  });

  const url = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.download = `thoikhoabieu-${new Date().toISOString().slice(0, 10)}.png`;
  link.href = url;
  link.click();
}

export default function SchedulePage() {
  const [activeTab, setActiveTab] = useState<ScheduleTab>('week');
  const [visitedTabs, setVisitedTabs] = useState<Record<ScheduleTab, boolean>>({
    day: false,
    week: true,
    month: false,
    list: false,
  });

  // Unified filters shared across Day, Week, Month & List views
  const [selectedCourseId, setSelectedCourseId] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');

  const [sessions, setSessions] = useState<ScheduleSession[]>([]);
  const [allSessions, setAllSessions] = useState<ScheduleSession[]>([]);
  const [courses, setCourses] = useState<ListViewCourse[]>([]);
  const [assignments, setAssignments] = useState<MonthViewAssignment[]>([]);
  const [exams, setExams] = useState<MonthViewExam[]>([]);
  const [holidays, setHolidays] = useState<HolidayRecord[]>([]);

  const [loadingSessions, setLoadingSessions] = useState<boolean>(true);
  const [loadingListSessions, setLoadingListSessions] = useState<boolean>(false);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [makeupOpen, setMakeupOpen] = useState(false);
  const [holidayOpen, setHolidayOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [classPeriods, setClassPeriods] = useState<Record<number, ClassPeriod>>(
    DEFAULT_CLASS_PERIODS
  );

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CLASS_PERIODS_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as Record<string, ClassPeriod>;
      const merged = { ...DEFAULT_CLASS_PERIODS };
      for (const ca of [1, 2, 3, 4, 5]) {
        const period = parsed[String(ca)];
        if (
          period &&
          isValidTime24(period.start) &&
          isValidTime24(period.end) &&
          isValidTimeRange(period.start, period.end)
        ) {
          merged[ca] = period;
        }
      }
      setClassPeriods(merged);
    } catch {
      // Invalid stored preferences: use defaults.
    }
  }, []);

  const handleTabChange = useCallback((value: string) => {
    const nextTab = value as ScheduleTab;
    setActiveTab(nextTab);
    setVisitedTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
  }, []);

  const updateClassPeriod = (ca: number, field: keyof ClassPeriod, value: string) => {
    setClassPeriods((previous) => ({
      ...previous,
      [ca]: { ...previous[ca], [field]: value },
    }));
  };

  const saveClassPeriods = () => {
    if (
      Object.values(classPeriods).some(
        (period) =>
          !isValidTime24(period.start) ||
          !isValidTime24(period.end) ||
          !isValidTimeRange(period.start, period.end)
      )
    ) {
      toast.error('Giờ bắt đầu phải trước giờ kết thúc và đúng định dạng HH:mm.');
      return;
    }
    window.localStorage.setItem(CLASS_PERIODS_STORAGE_KEY, JSON.stringify(classPeriods));
    toast.success('Đã lưu giờ học theo ca trên thiết bị này.');
  };

  const resetClassPeriods = () => {
    setClassPeriods(DEFAULT_CLASS_PERIODS);
    try {
      window.localStorage.removeItem(CLASS_PERIODS_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    toast.success('Đã khôi phục giờ học theo ca mặc định.');
  };

  const currentRangeRef = useRef<{ start: Date; end: Date } | null>(null);
  const requestIdRef = useRef(0);

  const applySchedulePayload = useCallback(
    (payload: ScheduleOverviewResponse, listMode: boolean) => {
      setCourses(Array.isArray(payload.courses) ? payload.courses : []);
      setAssignments(Array.isArray(payload.assignments) ? payload.assignments : []);
      setExams(Array.isArray(payload.exams) ? payload.exams : []);
      if (Array.isArray(payload.holidays)) {
        setHolidays(payload.holidays);
      }
      if (listMode) {
        setAllSessions(Array.isArray(payload.sessions) ? payload.sessions : []);
      } else {
        setSessions(Array.isArray(payload.sessions) ? payload.sessions : []);
      }
    },
    []
  );

  const loadSchedule = useCallback(
    async (startDate?: Date, endDate?: Date, listMode = false) => {
      const requestId = ++requestIdRef.current;

      const params = new URLSearchParams();
      if (listMode) params.set('allSessions', 'true');
      else if (startDate && endDate) {
        params.set('startDate', format(startDate, 'yyyy-MM-dd'));
        params.set('endDate', format(endDate, 'yyyy-MM-dd'));
      }
      const cacheKey = `/api/schedule-overview?${params.toString()}`;
      const cached = getCached<ScheduleOverviewResponse>(cacheKey);
      if (cached) {
        applySchedulePayload(cached, listMode);
        if (listMode) setLoadingListSessions(false);
        else setLoadingSessions(false);
      } else {
        if (listMode) setLoadingListSessions(true);
        else setLoadingSessions(true);
      }

      try {
        const data = await dedupeRequest<ScheduleOverviewResponse>(cacheKey, async () => {
          const res = await fetch(cacheKey);
          if (!res.ok) throw new Error('Không thể tải dữ liệu thời khóa biểu');
          return (await res.json()) as ScheduleOverviewResponse;
        });
        if (requestId !== requestIdRef.current) return;
        setCached(cacheKey, data);
        applySchedulePayload(data, listMode);
      } catch (error: unknown) {
        if (
          (error as Error)?.name !== 'AbortError' &&
          requestId === requestIdRef.current
        ) {
          toast.error(error instanceof Error ? error.message : 'Lỗi tải lịch học');
        }
      } finally {
        if (requestId === requestIdRef.current) {
          if (listMode) setLoadingListSessions(false);
          else setLoadingSessions(false);
        }
      }
    },
    [applySchedulePayload]
  );

  const fetchSessionsByRange = useCallback(
    (startDate: Date, endDate: Date) => {
      currentRangeRef.current = { start: startDate, end: endDate };
      return loadSchedule(startDate, endDate, false);
    },
    [loadSchedule]
  );

  const fetchAllSessions = useCallback(
    () => loadSchedule(undefined, undefined, true),
    [loadSchedule]
  );

  useEffect(() => {
    if (activeTab === 'list') {
      void fetchAllSessions();
    }
  }, [activeTab, fetchAllSessions]);

  const handleDateRangeChange = useCallback(
    (startDate: Date, endDate: Date) => {
      void fetchSessionsByRange(startDate, endDate);
    },
    [fetchSessionsByRange]
  );

  const handleRefresh = useCallback(() => {
    invalidateCache('/api/schedule-overview');
    invalidateCache('/api/dashboard');
    invalidateCache('session-detail:');
    if (activeTab === 'list') {
      void fetchAllSessions();
    } else if (currentRangeRef.current) {
      void fetchSessionsByRange(
        currentRangeRef.current.start,
        currentRangeRef.current.end
      );
    }
  }, [activeTab, fetchAllSessions, fetchSessionsByRange]);

  useEffect(() => {
    const handler = () => handleRefresh();
    window.addEventListener('semester-changed', handler);
    return () => {
      window.removeEventListener('semester-changed', handler);
    };
  }, [handleRefresh]);

  // Filtered datasets for Week & Month views (memoized for instant filtering)
  const filteredRangeSessions = useMemo(() => {
    if (selectedCourseId === 'all' && selectedStatus === 'all') return sessions;
    return sessions.filter((s) => {
      if (selectedCourseId !== 'all' && s.courseId !== selectedCourseId) {
        return false;
      }
      if (selectedStatus !== 'all') {
        if (selectedStatus === 'makeup') {
          return s.type === 'makeup' || s.type === 'moved';
        }
        return s.status === selectedStatus;
      }
      return true;
    });
  }, [sessions, selectedCourseId, selectedStatus]);

  const filteredAssignments = useMemo(() => {
    if (selectedCourseId === 'all') return assignments;
    return assignments.filter((a) => a.courseId === selectedCourseId);
  }, [assignments, selectedCourseId]);

  const filteredExams = useMemo(() => {
    if (selectedCourseId === 'all') return exams;
    return exams.filter((e) => e.courseId === selectedCourseId);
  }, [exams, selectedCourseId]);

  const activeFilterCount =
    (selectedCourseId !== 'all' ? 1 : 0) + (selectedStatus !== 'all' ? 1 : 0);

  const clearSharedFilters = useCallback(() => {
    setSelectedCourseId('all');
    setSelectedStatus('all');
  }, []);

  const handleSessionReschedule = useCallback(
    async (
      sessionId: string,
      payload: { date: string; startTime: string; endTime: string }
    ) => {
      const res = await fetch(`/api/sessions/${sessionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, type: 'moved' }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data?.error || 'Không thể di chuyển buổi học');
        throw new Error(data?.error);
      }

      if (Array.isArray(data.conflicts) && data.conflicts.length > 0) {
        const conflictName = data.conflicts[0].course?.name || 'môn khác';
        toast.warning(`Đã dời lịch, nhưng bị trùng với ${conflictName}`);
      } else {
        toast.success('Đã điều chỉnh lịch học');
      }
      handleRefresh();
    },
    [handleRefresh]
  );

  const isRefreshing = loadingSessions || loadingListSessions;

  return (
    <div className="space-y-4">
      {/* Page Header + Action Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight">Thời khóa biểu</h1>
            {courses.length > 0 && (
              <Badge variant="secondary" className="text-xs font-medium">
                {courses.length} học phần
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Quản lý lịch học theo ngày, tuần, tháng, danh sách, ngày nghỉ lễ &amp; ghi chép riêng cho từng buổi học
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <Button
            size="sm"
            onClick={() => setMakeupOpen(true)}
            className="gap-1.5 shadow-sm"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>Học bù / Đổi lịch</span>
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setHolidayOpen(true)}
            className="gap-1.5"
          >
            <PartyPopper className="w-4 h-4 text-rose-500" />
            <span>Ngày nghỉ &amp; Tết</span>
            {holidays.filter((h) => h.isActive).length > 0 && (
              <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                {holidays.filter((h) => h.isActive).length}
              </Badge>
            )}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setImportOpen(true)}
            className="gap-1.5"
          >
            <Upload className="w-4 h-4" />
            <span>Nhập lịch</span>
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5">
                <Download className="w-4 h-4" />
                <span>Xuất & In</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                onClick={() => {
                  window.location.href = '/api/export/excel';
                }}
                className="gap-2 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
                <span>Xuất file Excel (.xlsx)</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  window.location.href = '/api/export/excel?format=csv';
                }}
                className="gap-2 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4 text-teal-600" />
                <span>Xuất file CSV (.csv)</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  window.location.href = '/api/export/ics';
                }}
                className="gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4 text-blue-600" />
                <span>Xuất iCalendar (.ics)</span>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  exportWeekScheduleToPng(
                    filteredRangeSessions,
                    currentRangeRef.current?.start
                  )
                }
                className="gap-2 cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 text-purple-600" />
                <span>Xuất ảnh TKB (.png)</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => window.print()}
                className="gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4 text-muted-foreground" />
                <span>In / Xuất PDF</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setGuideOpen(true)}
            className="gap-1.5 text-muted-foreground hover:text-foreground"
          >
            <HelpCircle className="w-4 h-4" />
            <span className="hidden sm:inline">Chỉ dẫn</span>
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={handleRefresh}
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            title="Làm mới thời khóa biểu"
            aria-label="Làm mới thời khóa biểu"
          >
            <RefreshCw className={cn('w-4 h-4', isRefreshing && 'animate-spin')} />
          </Button>
        </div>
      </div>

      {/* Unified View Switcher + Course/Status Filter Bar */}
      <Tabs
        value={activeTab}
        onValueChange={handleTabChange}
        className="space-y-4"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 rounded-xl border bg-card/70 p-2 shadow-sm print:hidden">
          <TabsList className="grid w-full md:w-auto grid-cols-4">
            <TabsTrigger value="day" className="gap-1.5 text-xs sm:text-sm">
              <Calendar className="w-4 h-4" />
              <span>Ngày</span>
            </TabsTrigger>
            <TabsTrigger value="week" className="gap-1.5 text-xs sm:text-sm">
              <CalendarRange className="w-4 h-4" />
              <span>Tuần</span>
            </TabsTrigger>
            <TabsTrigger value="month" className="gap-1.5 text-xs sm:text-sm">
              <CalendarDays className="w-4 h-4" />
              <span>Tháng</span>
            </TabsTrigger>
            <TabsTrigger value="list" className="gap-1.5 text-xs sm:text-sm">
              <List className="w-4 h-4" />
              <span>Danh sách</span>
            </TabsTrigger>
          </TabsList>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <div className="hidden lg:inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground pl-1">
              <Filter className="w-3.5 h-3.5" />
              <span>Lọc:</span>
            </div>

            <Select value={selectedCourseId} onValueChange={setSelectedCourseId}>
              <SelectTrigger
                aria-label="Lọc theo môn học"
                className="h-9 w-full sm:w-[200px] bg-background text-xs sm:text-sm"
              >
                <SelectValue placeholder="Tất cả môn học" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả môn học</SelectItem>
                {courses.map((course) => (
                  <SelectItem key={course.id} value={course.id}>
                    <span className="inline-flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: course.color || '#3b82f6' }}
                      />
                      <span className="truncate">{course.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={selectedStatus} onValueChange={setSelectedStatus}>
              <SelectTrigger
                aria-label="Lọc theo trạng thái buổi học"
                className="h-9 w-full sm:w-[165px] bg-background text-xs sm:text-sm"
              >
                <SelectValue placeholder="Tất cả trạng thái" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tất cả trạng thái</SelectItem>
                <SelectItem value="upcoming">
                  {SESSION_STATUS_LABELS.upcoming}
                </SelectItem>
                <SelectItem value="completed">
                  {SESSION_STATUS_LABELS.completed}
                </SelectItem>
                <SelectItem value="cancelled">
                  {SESSION_STATUS_LABELS.cancelled}
                </SelectItem>
                <SelectItem value="holiday">
                  {SESSION_STATUS_LABELS.holiday}
                </SelectItem>
                <SelectItem value="makeup">Học bù / Đổi lịch</SelectItem>
              </SelectContent>
            </Select>

            {activeFilterCount > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearSharedFilters}
                className="col-span-2 sm:col-span-1 h-9 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
              >
                <FilterX className="w-3.5 h-3.5" />
                <span>Xóa lọc ({activeFilterCount})</span>
              </Button>
            )}
          </div>
        </div>

        {/* Lazy-mounted Tab Panels (kept alive once visited for 0ms switching) */}
        {visitedTabs.day && (
          <div className={activeTab === 'day' ? 'block' : 'hidden'}>
            <DayView
              sessions={filteredRangeSessions}
              holidays={holidays}
              loading={loadingSessions}
              active={activeTab === 'day'}
              selectedSessionId={selectedSessionId}
              hasActiveFilter={activeFilterCount > 0}
              classPeriods={classPeriods}
              onClearFilter={clearSharedFilters}
              onOpenMakeup={() => setMakeupOpen(true)}
              onOpenHolidays={() => setHolidayOpen(true)}
              onSelectSession={setSelectedSessionId}
              onDateRangeChange={handleDateRangeChange}
            />
          </div>
        )}

        {visitedTabs.week && (
          <div className={activeTab === 'week' ? 'block' : 'hidden'}>
            <WeekView
              sessions={filteredRangeSessions}
              holidays={holidays}
              showHolidaySessions={selectedStatus === 'holiday'}
              loading={loadingSessions}
              active={activeTab === 'week'}
              selectedSessionId={selectedSessionId}
              hasActiveFilter={activeFilterCount > 0}
              classPeriods={classPeriods}
              onUpdateClassPeriod={updateClassPeriod}
              onSaveClassPeriods={saveClassPeriods}
              onResetClassPeriods={resetClassPeriods}
              onClearFilter={clearSharedFilters}
              onOpenMakeup={() => setMakeupOpen(true)}
              onOpenImport={() => setImportOpen(true)}
              onSelectSession={setSelectedSessionId}
              onDateRangeChange={handleDateRangeChange}
              onSessionReschedule={handleSessionReschedule}
            />
          </div>
        )}

        {visitedTabs.month && (
          <div className={activeTab === 'month' ? 'block' : 'hidden'}>
            <MonthView
              sessions={filteredRangeSessions}
              holidays={holidays}
              showHolidaySessions={selectedStatus === 'holiday'}
              assignments={filteredAssignments}
              exams={filteredExams}
              loading={loadingSessions}
              active={activeTab === 'month'}
              hasActiveFilter={activeFilterCount > 0}
              onClearFilter={clearSharedFilters}
              onSelectSession={setSelectedSessionId}
              onDateRangeChange={handleDateRangeChange}
            />
          </div>
        )}

        {visitedTabs.list && (
          <div className={activeTab === 'list' ? 'block' : 'hidden'}>
            <ListView
              sessions={allSessions}
              courses={courses}
              loading={loadingListSessions}
              onSelectSession={setSelectedSessionId}
              selectedCourseId={selectedCourseId}
              onCourseChange={setSelectedCourseId}
              selectedStatus={selectedStatus}
              onStatusChange={setSelectedStatus}
              hideCourseStatusFilters={true}
            />
          </div>
        )}
      </Tabs>

      {/* Import Schedule Dialog */}
      <ScheduleImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        classPeriods={classPeriods}
        onUpdateClassPeriod={updateClassPeriod}
        onSaveClassPeriods={saveClassPeriods}
        onImported={async () => {
          invalidateCache('/api/schedule-overview');
          await handleRefresh();
        }}
        onOpenManual={() => setMakeupOpen(true)}
      />

      {/* Makeup Session Dialog */}
      {makeupOpen && (
        <MakeupSessionDialog
          open={makeupOpen}
          onOpenChange={setMakeupOpen}
          courses={courses}
          onSaved={handleRefresh}
        />
      )}

      {/* Holiday & Tet Manager Dialog (statically imported & mounted so first click opens reliably in every view) */}
      <HolidayManagerDialog
        open={holidayOpen}
        onOpenChange={setHolidayOpen}
        onChanged={handleRefresh}
      />

      {/* Quick Schedule Guide Dialog */}
      <Dialog open={guideOpen} onOpenChange={setGuideOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Chỉ dẫn sử dụng Thời khóa biểu</DialogTitle>
            <DialogDescription>
              Quy trình nhanh để thiết lập lịch học và đồng bộ ra màn hình chính điện thoại.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="rounded-xl border p-3 space-y-1">
              <p className="font-semibold">1. Tạo môn học & Lịch lặp hàng tuần</p>
              <p className="text-xs text-muted-foreground">
                Vào mục <strong>Môn học → Thêm môn học</strong> hoặc nhấn <strong>Nhập lịch</strong> để tải lên tệp Excel/CSV hoặc ảnh chụp TKB.
              </p>
            </div>
            <div className="rounded-xl border p-3 space-y-1">
              <p className="font-semibold">2. Ghi chú từng buổi & Kéo thả đổi lịch</p>
              <p className="text-xs text-muted-foreground">
                Nhấn vào bất kỳ buổi học nào để mở bảng ghi chú Markdown, checklist tiến độ, tài liệu và bài tập. Trên lịch Tuần, kéo thả khối buổi học để dời ngày/giờ nhanh.
              </p>
            </div>
            <div className="rounded-xl border p-3 space-y-1">
              <p className="font-semibold">3. Đồng bộ Widget lên iPhone / Android</p>
              <p className="text-xs text-muted-foreground">
                Vào <strong>Cài đặt → Widget lịch học</strong> để lấy liên kết iCalendar (.ics) hoặc mở trang Widget gọn nhẹ ngoài màn hình chính.
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Session Detail Slide-over Panel */}
      <SessionDetailPanel
        sessionId={selectedSessionId}
        open={Boolean(selectedSessionId)}
        onOpenChange={(isOpen) => {
          if (!isOpen) setSelectedSessionId(null);
        }}
        onClose={() => setSelectedSessionId(null)}
        onUpdated={handleRefresh}
      />
    </div>
  );
}
