'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { signOut, useSession } from 'next-auth/react';
import { useTheme } from 'next-themes';
import {
  Bell,
  BookOpen,
  Calculator,
  Calendar,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Loader2,
  LogOut,
  Moon,
  Plus,
  Search,
  Settings,
  StickyNote,
  Sun,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { BrandLogo } from '@/components/ui/brand-logo';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { toast } from '@/components/ui/toast';
import { cn, formatRoomLabel, formatShortDate } from '@/lib/utils';
import { formatVnClock, THEME_MODE_STORAGE_KEY } from '@/lib/timezone';
import { getCached, setCached, invalidateCache } from '@/lib/client-cache';
import { MobileMenuButton } from './sidebar';

function VnLiveClock() {
  const [clock, setClock] = useState<ReturnType<typeof formatVnClock> | null>(null);

  useEffect(() => {
    const update = () => setClock(formatVnClock(new Date()));
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (!clock) return null;

  return (
    <div
      className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/40 px-2.5 h-9 text-xs tabular-nums select-none shrink-0"
      title={`Giờ Việt Nam (UTC+7): ${clock.weekday}, ${clock.date} ${clock.time} — Tự động sáng 06:00–18:00, tối 18:00–06:00`}
      aria-label={`Giờ Việt Nam ${clock.time}, ${clock.weekday} ngày ${clock.date}`}
    >
      <Clock
        className={cn(
          'w-3.5 h-3.5 shrink-0',
          clock.isNight ? 'text-indigo-400' : 'text-amber-500'
        )}
      />
      <span className="font-semibold text-foreground xl:hidden">{clock.shortTime}</span>
      <span className="hidden xl:inline font-semibold text-foreground">{clock.time}</span>
      <span className="hidden 2xl:inline text-muted-foreground/60">·</span>
      <span className="hidden 2xl:inline text-muted-foreground">
        {clock.weekday}, {clock.date}
      </span>
    </div>
  );
}

interface Semester {
  id: string;
  name: string;
  isActive: boolean;
}

interface SearchResults {
  courses: { id: string; name: string; courseCode: string; color: string }[];
  sessions?: {
    id: string;
    date: string;
    startTime: string;
    endTime: string;
    room?: string | null;
    course: { name: string; courseCode?: string; color: string };
  }[];
  notes: {
    id: string;
    date: string;
    content?: string | null;
    course: { name: string; color: string };
  }[];
  assignments: { id: string; title: string; dueDate: string; course: { name: string } }[];
  exams: { id: string; title: string; date: string; course: { name: string } }[];
}

interface CommandItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  meta?: string;
  href: string;
  icon: 'nav' | 'course' | 'session' | 'note' | 'assignment' | 'exam';
  color?: string;
  navIcon?: React.ComponentType<{ className?: string }>;
}

const QUICK_NAV_ITEMS: Array<{
  id: string;
  title: string;
  subtitle: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'nav-dashboard', title: 'Tổng quan', subtitle: 'Bảng điều khiển học tập hôm nay', href: '/dashboard', icon: LayoutDashboard },
  { id: 'nav-schedule', title: 'Thời khóa biểu', subtitle: 'Lịch tuần, ngày, tháng & học bù', href: '/schedule', icon: Calendar },
  { id: 'nav-courses', title: 'Môn học', subtitle: 'Danh sách học phần & cơ cấu điểm', href: '/courses', icon: BookOpen },
  { id: 'nav-assignments', title: 'Bài tập', subtitle: 'Theo dõi deadline & ưu tiên', href: '/assignments', icon: ClipboardList },
  { id: 'nav-exams', title: 'Lịch thi', subtitle: 'Ngày thi, phòng thi & OCR lịch thi', href: '/exams', icon: GraduationCap },
  { id: 'nav-notes', title: 'Ghi chú buổi học', subtitle: 'Tổng hợp ghi chép & bài giảng', href: '/notes', icon: StickyNote },
  { id: 'nav-gpa', title: 'Tính GPA / CPA', subtitle: 'Quy đổi điểm & mục tiêu tốt nghiệp', href: '/gpa', icon: Calculator },
  { id: 'nav-settings', title: 'Cài đặt', subtitle: 'Tài khoản, đồng bộ & sao lưu', href: '/settings', icon: Settings },
];

interface NotificationItem {
  id: string;
  kind: 'session' | 'assignment_overdue' | 'assignment_upcoming' | 'exam';
  title: string;
  subtitle: string;
  href: string;
  time: string;
  urgent: boolean;
  color?: string;
}

interface TopbarProps {
  onMobileMenuClick: () => void;
}

const PAGE_LABELS: Record<string, string> = {
  '/dashboard': 'Tổng quan',
  '/schedule': 'Thời khóa biểu',
  '/courses': 'Môn học',
  '/notes': 'Ghi chú',
  '/assignments': 'Bài tập',
  '/exams': 'Lịch thi',
  '/gpa': 'Tính GPA',
  '/settings': 'Cài đặt',
};

export const Topbar = memo(function Topbar({ onMobileMenuClick }: TopbarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const pageTitle =
    Object.entries(PAGE_LABELS).find(
      ([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    )?.[1] || 'WebSchedule';
  const { data: session } = useSession();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  const cachedSemesters = getCached<Semester[]>('/api/semesters');
  const [semesters, setSemesters] = useState<Semester[]>(() => cachedSemesters || []);
  const [activeSemester, setActiveSemester] = useState<string>(() => {
    if (cachedSemesters && cachedSemesters.length > 0) {
      const active = cachedSemesters.find((s) => s.isActive);
      return active ? active.id : cachedSemesters[0].id;
    }
    return '';
  });

  // Command Palette / Global Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [commandOpen, setCommandOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [activeCommandIdx, setActiveCommandIdx] = useState(0);
  const commandInputRef = useRef<HTMLInputElement | null>(null);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortSearchRef = useRef<AbortController | null>(null);

  // Notifications state
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [urgentCount, setUrgentCount] = useState(0);
  const [notifyPermission, setNotifyPermission] = useState<
    NotificationPermission | 'unsupported'
  >('default');
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const fetchingNotificationsRef = useRef(false);
  const abortSemestersRef = useRef<AbortController | null>(null);
  const abortNotificationsRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setMounted(true);
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifyPermission(Notification.permission);
    } else {
      setNotifyPermission('unsupported');
    }
  }, []);

  const openCommandPalette = useCallback(() => {
    setCommandOpen(true);
    setActiveCommandIdx(0);
    setTimeout(() => commandInputRef.current?.focus(), 30);
  }, []);

  // Keyboard shortcut Ctrl+K / Cmd+K opens global Command Palette on all viewports
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => {
          const next = !prev;
          if (next) {
            setActiveCommandIdx(0);
            setTimeout(() => commandInputRef.current?.focus(), 30);
          }
          return next;
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const fetchSemesters = useCallback(async () => {
    abortSemestersRef.current?.abort();
    abortSemestersRef.current = new AbortController();

    try {
      const res = await fetch('/api/semesters', {
        signal: abortSemestersRef.current.signal,
      });
      if (res.ok) {
        const data = await res.json();
        const list: Semester[] = Array.isArray(data) ? data : [];
        setSemesters(list);
        setCached('/api/semesters', list);
        const active = list.find((s: Semester) => s.isActive);
        if (active) setActiveSemester(active.id);
        else if (list.length > 0) setActiveSemester(list[0].id);
      }
    } catch (e: unknown) {
      if ((e as Error)?.name !== 'AbortError') {
        // ignore network error
      }
    }
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (fetchingNotificationsRef.current) return;
    fetchingNotificationsRef.current = true;
    abortNotificationsRef.current?.abort();
    abortNotificationsRef.current = new AbortController();

    try {
      const res = await fetch('/api/notifications', {
        signal: abortNotificationsRef.current.signal,
      });
      if (res.ok) {
        const data = await res.json();
        const list: NotificationItem[] = Array.isArray(data.items) ? data.items : [];
        setNotifications(list);
        setUrgentCount(Number(data.urgentCount ?? 0));

        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          const now = Date.now();
          for (const item of list) {
            if (item.kind !== 'session') continue;
            const startMs = new Date(item.time).getTime();
            const diffMins = Math.round((startMs - now) / 60000);
            if (diffMins >= 0 && diffMins <= 30 && !notifiedIdsRef.current.has(item.id)) {
              notifiedIdsRef.current.add(item.id);
              new Notification(`Nhắc lịch học (${diffMins} phút nữa)`, {
                body: `${item.title} — ${item.subtitle}`,
              });
            }
          }
        }
      }
    } catch (e: unknown) {
      if ((e as Error)?.name !== 'AbortError') {
        // ignore
      }
    } finally {
      fetchingNotificationsRef.current = false;
    }
  }, []);

  useEffect(() => {
    fetchSemesters();
    fetchNotifications();

    const interval = setInterval(fetchNotifications, 60000);
    const onSemUpdate = () => fetchSemesters();
    window.addEventListener('semesters-updated', onSemUpdate);
    window.addEventListener('semester-changed', onSemUpdate);

    return () => {
      clearInterval(interval);
      abortSemestersRef.current?.abort();
      abortNotificationsRef.current?.abort();
      window.removeEventListener('semesters-updated', onSemUpdate);
      window.removeEventListener('semester-changed', onSemUpdate);
    };
  }, [fetchSemesters, fetchNotifications]);

  // Global search debounce with AbortController cleanup (active when Command Palette is open)
  useEffect(() => {
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    abortSearchRef.current?.abort();

    const q = searchQuery.trim();
    if (!commandOpen || !q) {
      setIsSearching(false);
      if (!q) setSearchResults(null);
      setActiveCommandIdx(0);
      return;
    }

    setIsSearching(true);
    searchTimerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      abortSearchRef.current = controller;
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
        });
        if (res.ok) {
          const data: SearchResults = await res.json();
          setSearchResults(data);
          setActiveCommandIdx(0);
        }
      } catch (e: unknown) {
        if ((e as Error)?.name !== 'AbortError') {
          // ignore
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearching(false);
        }
      }
    }, 220);

    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      abortSearchRef.current?.abort();
    };
  }, [searchQuery, commandOpen]);

  const handleSemesterChange = async (value: string) => {
    setActiveSemester(value);
    invalidateCache();
    try {
      const res = await fetch(`/api/semesters/${value}/activate`, { method: 'POST' });
      if (res.ok) {
        toast.success('Đã chuyển học kỳ hiện tại');
        window.dispatchEvent(new CustomEvent('semester-changed', { detail: value }));
      }
    } catch {
      toast.error('Không thể đổi học kỳ');
    }
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setSearchResults(null);
    setActiveCommandIdx(0);
    commandInputRef.current?.focus();
  };

  const handleNavigateFromSearch = useCallback(
    (href: string) => {
      setCommandOpen(false);
      setSearchQuery('');
      setSearchResults(null);
      router.push(href);
    },
    [router]
  );

  const commandItems = useMemo<CommandItem[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return QUICK_NAV_ITEMS.map((nav) => ({
        id: nav.id,
        group: 'Điều hướng nhanh',
        title: nav.title,
        subtitle: nav.subtitle,
        href: nav.href,
        icon: 'nav',
        navIcon: nav.icon,
      }));
    }

    const items: CommandItem[] = [];
    if (searchResults) {
      for (const c of searchResults.courses || []) {
        items.push({
          id: `course-${c.id}`,
          group: 'Môn học',
          title: c.name,
          meta: c.courseCode || undefined,
          href: `/courses?search=${encodeURIComponent(c.courseCode || c.name)}`,
          icon: 'course',
          color: c.color,
        });
      }
      for (const s of searchResults.sessions || []) {
        items.push({
          id: `session-${s.id}`,
          group: 'Buổi học',
          title: s.course.name,
          subtitle: [
            `${s.startTime}–${s.endTime}`,
            formatRoomLabel(s.room),
          ]
            .filter(Boolean)
            .join(' • '),
          meta: formatShortDate(s.date),
          href: '/schedule',
          icon: 'session',
          color: s.course.color,
        });
      }
      for (const n of searchResults.notes || []) {
        items.push({
          id: `note-${n.id}`,
          group: 'Ghi chú buổi học',
          title: n.course.name,
          meta: formatShortDate(n.date),
          href: `/notes?search=${encodeURIComponent(searchQuery.trim())}`,
          icon: 'note',
        });
      }
      for (const a of searchResults.assignments || []) {
        items.push({
          id: `assignment-${a.id}`,
          group: 'Bài tập',
          title: a.title,
          subtitle: a.course.name,
          meta: formatShortDate(a.dueDate),
          href: '/assignments',
          icon: 'assignment',
        });
      }
      for (const ex of searchResults.exams || []) {
        items.push({
          id: `exam-${ex.id}`,
          group: 'Lịch thi',
          title: ex.title,
          subtitle: ex.course.name,
          meta: formatShortDate(ex.date),
          href: '/exams',
          icon: 'exam',
        });
      }
    }

    for (const nav of QUICK_NAV_ITEMS) {
      if (
        nav.title.toLowerCase().includes(q) ||
        nav.subtitle.toLowerCase().includes(q)
      ) {
        items.push({
          id: nav.id,
          group: 'Trang & Chức năng',
          title: nav.title,
          subtitle: nav.subtitle,
          href: nav.href,
          icon: 'nav',
          navIcon: nav.icon,
        });
      }
    }

    return items;
  }, [searchQuery, searchResults]);

  const groupedCommandItems = useMemo(() => {
    const groups: Array<{ label: string; items: Array<CommandItem & { flatIndex: number }> }> = [];
    const map = new Map<string, Array<CommandItem & { flatIndex: number }>>();
    commandItems.forEach((item, flatIndex) => {
      const existing = map.get(item.group);
      const indexed = { ...item, flatIndex };
      if (existing) {
        existing.push(indexed);
      } else {
        const list = [indexed];
        map.set(item.group, list);
        groups.push({ label: item.group, items: list });
      }
    });
    return groups;
  }, [commandItems]);

  const handleCommandKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (commandItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveCommandIdx((prev) => (prev + 1) % commandItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveCommandIdx((prev) => (prev - 1 + commandItems.length) % commandItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = commandItems[activeCommandIdx] ?? commandItems[0];
      if (target) handleNavigateFromSearch(target.href);
    }
  };

  const handleRequestBrowserNotify = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifyPermission('unsupported');
      toast.error(
        'Trình duyệt này không hỗ trợ thông báo đẩy (hoặc cần mở qua kết nối HTTPS).'
      );
      return;
    }

    const current = Notification.permission;
    setNotifyPermission(current);

    if (current === 'granted') {
      toast.info('Nhắc giờ học (trước 30 phút) đã được bật và đang hoạt động.');
      return;
    }

    if (current === 'denied') {
      toast.warning(
        'Trình duyệt đang chặn thông báo. Hãy nhấn biểu tượng ổ khóa trên thanh địa chỉ → Cho phép Thông báo, sau đó tải lại trang.'
      );
      return;
    }

    try {
      const perm = await Notification.requestPermission();
      setNotifyPermission(perm);
      if (perm === 'granted') {
        toast.success('Đã bật nhắc lịch học trước giờ lên lớp 30 phút.');
      } else if (perm === 'denied') {
        toast.warning(
          'Bạn đã từ chối quyền thông báo. Để bật lại, hãy đổi quyền Thông báo trong biểu tượng ổ khóa trên thanh địa chỉ.'
        );
      } else {
        toast.info('Bạn chưa chọn cấp quyền thông báo. Nhấn lại "Bật nhắc giờ" khi sẵn sàng.');
      }
    } catch {
      toast.error('Không thể yêu cầu quyền thông báo trên trình duyệt này.');
    }
  };

  const isDark = mounted && resolvedTheme === 'dark';

  const userInitial =
    session?.user?.name?.[0]?.toUpperCase() ||
    session?.user?.email?.[0]?.toUpperCase() ||
    'U';

  return (
    <header className="h-14 border-b border-border/80 bg-card/90 backdrop-blur-md flex items-center justify-between px-3 sm:px-5 gap-2 sticky top-0 z-30">
      <div className="flex items-center gap-2 flex-1 min-w-0 overflow-hidden">
        <MobileMenuButton onClick={onMobileMenuClick} />

        <Link
          href="/dashboard"
          aria-label="Trang chủ WebSchedule"
          className="lg:hidden flex items-center gap-2 shrink-0 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <BrandLogo size={28} className="w-7 h-7" />
        </Link>

        <nav
          aria-label="Breadcrumb"
          className="hidden 2xl:flex items-center gap-1.5 text-sm shrink-0 pr-1"
        >
          <Link
            href="/dashboard"
            className="text-muted-foreground hover:text-foreground transition-colors whitespace-nowrap"
          >
            WebSchedule
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/60 shrink-0" />
          <span className="font-semibold tracking-tight text-foreground whitespace-nowrap">
            {pageTitle}
          </span>
        </nav>

        <span className="hidden lg:inline 2xl:hidden font-semibold tracking-tight text-sm text-foreground truncate max-w-[130px] xl:max-w-[160px] shrink-0 pr-0.5">
          {pageTitle}
        </span>

        {/* Mobile search trigger */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Mở tìm kiếm nhanh (Ctrl+K)"
          className="sm:hidden h-9 w-9 text-muted-foreground hover:text-foreground shrink-0"
          onClick={openCommandPalette}
        >
          <Search className="w-5 h-5" />
        </Button>

        {/* Desktop & Tablet Command Palette Trigger */}
        <button
          type="button"
          onClick={openCommandPalette}
          aria-label="Mở hộp thoại tìm kiếm nhanh (Ctrl+K)"
          aria-keyshortcuts="Control+K Meta+K"
          className="hidden sm:flex items-center justify-between gap-2 h-9 flex-1 min-w-0 max-w-[260px] xl:max-w-[320px] rounded-lg border border-input bg-background/70 px-2.5 sm:px-3 text-sm text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Search className="w-4 h-4 shrink-0" />
            <span className="truncate text-xs sm:text-sm">
              Tìm kiếm nhanh...
            </span>
          </span>
          <kbd className="inline-flex shrink-0 items-center rounded border border-border bg-muted/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground select-none whitespace-nowrap">
            Ctrl K
          </kbd>
        </button>
      </div>

      <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
        {/* Semester selector */}
        {semesters.length > 0 && (
          <Select value={activeSemester} onValueChange={handleSemesterChange}>
            <SelectTrigger
              aria-label="Chọn học kỳ hiện tại"
              className="w-[140px] xl:w-[180px] h-9 hidden md:flex shrink-0 rounded-lg bg-background/70 text-xs sm:text-sm [&>span]:truncate"
            >
              <SelectValue placeholder="Chọn học kỳ" />
            </SelectTrigger>
            <SelectContent>
              {semesters.map((sem) => (
                <SelectItem key={sem.id} value={sem.id}>
                  {sem.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        {/* Vietnam live date & time */}
        <VnLiveClock />

        {/* Quick add */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              aria-label="Thêm mới"
              title="Thêm mới"
              className="h-9 gap-1.5 px-2.5 xl:px-3 shrink-0"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">Thêm mới</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52 rounded-xl p-1.5">
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              Tạo nhanh
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => router.push('/courses?action=new')}
              className="gap-2 rounded-lg cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-primary" />
              Môn học & Lịch học
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => router.push('/assignments?action=new')}
              className="gap-2 rounded-lg cursor-pointer"
            >
              <ClipboardList className="w-4 h-4 text-amber-500" />
              Bài tập mới
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => router.push('/exams?action=new')}
              className="gap-2 rounded-lg cursor-pointer"
            >
              <FileText className="w-4 h-4 text-rose-500" />
              Lịch thi mới
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Theme toggle */}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 text-muted-foreground hover:text-foreground"
          onClick={() => {
            try {
              window.localStorage.setItem(THEME_MODE_STORAGE_KEY, 'manual');
            } catch {
              // ignore storage errors
            }
            setTheme(isDark ? 'light' : 'dark');
          }}
          aria-label={isDark ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}
        >
          {isDark ? (
            <Sun className="w-[18px] h-[18px] text-amber-500" />
          ) : (
            <Moon className="w-[18px] h-[18px]" />
          )}
        </Button>

        {/* Notifications */}
        <Popover open={notifyOpen} onOpenChange={setNotifyOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="relative h-9 w-9 text-muted-foreground hover:text-foreground"
              aria-label={
                notifications.length > 0
                  ? `Thông báo (${notifications.length} mục)`
                  : 'Thông báo'
              }
            >
              <Bell className="w-[18px] h-[18px]" />
              {notifications.length > 0 && (
                <span
                  className={cn(
                    'absolute top-0.5 right-0.5 min-w-[17px] h-[17px] rounded-full text-[10px] font-bold flex items-center justify-center px-1 text-white ring-2 ring-card',
                    urgentCount > 0 ? 'bg-rose-600' : 'bg-primary'
                  )}
                >
                  {notifications.length > 9 ? '9+' : notifications.length}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 sm:w-[340px] max-w-[calc(100vw-1rem)] rounded-xl p-0 overflow-hidden shadow-elevated">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-muted/30">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-foreground">
                  Nhắc lịch & Deadline
                </span>
                {urgentCount > 0 && (
                  <Badge variant="destructive" className="text-[10px] px-1.5 py-0 h-4">
                    {urgentCount} gấp
                  </Badge>
                )}
              </div>
              {notifyPermission === 'granted' ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px] px-2 text-emerald-600 dark:text-emerald-400 hover:text-emerald-700"
                  onClick={handleRequestBrowserNotify}
                >
                  Đã bật nhắc giờ
                </Button>
              ) : notifyPermission === 'denied' ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px] px-2 text-amber-600 dark:text-amber-400 hover:text-amber-700"
                  onClick={handleRequestBrowserNotify}
                >
                  Đang bị chặn
                </Button>
              ) : notifyPermission === 'unsupported' ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px] px-2 text-muted-foreground"
                  onClick={handleRequestBrowserNotify}
                >
                  Không hỗ trợ
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px] px-2 text-primary hover:text-primary"
                  onClick={handleRequestBrowserNotify}
                >
                  Bật nhắc giờ
                </Button>
              )}
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-border/70">
              {notifications.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-1.5">
                  <Bell className="w-6 h-6 text-muted-foreground/50 mx-auto" />
                  <p className="text-xs font-medium text-foreground">
                    Không có thông báo mới
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Lịch học sắp tới và deadline bài tập sẽ xuất hiện tại đây.
                  </p>
                </div>
              ) : (
                notifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setNotifyOpen(false);
                      router.push(item.href);
                    }}
                    className="w-full text-left px-4 py-3 hover:bg-accent/60 transition-colors flex items-start gap-3"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 ring-2 ring-background"
                      style={{ backgroundColor: item.color || '#3b82f6' }}
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-foreground truncate">
                          {item.title}
                        </p>
                        {item.urgent && (
                          <Badge
                            variant="destructive"
                            className="text-[9px] px-1.5 py-0 h-4 shrink-0"
                          >
                            Gấp
                          </Badge>
                        )}
                      </div>
                      <p className="text-[11px] text-muted-foreground truncate">
                        {item.subtitle}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </PopoverContent>
        </Popover>

        {/* User profile */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Tài khoản cá nhân"
              className="h-9 w-9 rounded-full"
            >
              <Avatar className="w-8 h-8 ring-1 ring-border">
                <AvatarFallback className="text-xs font-semibold bg-primary/10 text-primary dark:text-blue-400">
                  {userInitial}
                </AvatarFallback>
              </Avatar>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 rounded-xl p-1.5">
            <DropdownMenuLabel className="px-2.5 py-2">
              <p className="font-semibold text-sm text-foreground truncate">
                {session?.user?.name || 'Sinh viên'}
              </p>
              <p className="text-xs text-muted-foreground font-normal truncate">
                {session?.user?.email}
              </p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => router.push('/dashboard')}
              className="rounded-lg cursor-pointer"
            >
              <LayoutDashboard className="w-4 h-4 mr-2 text-muted-foreground" />
              Tổng quan
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => router.push('/schedule')}
              className="rounded-lg cursor-pointer"
            >
              <Calendar className="w-4 h-4 mr-2 text-muted-foreground" />
              Thời khóa biểu
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => router.push('/settings')}
              className="rounded-lg cursor-pointer"
            >
              <Settings className="w-4 h-4 mr-2 text-muted-foreground" />
              Cài đặt & Dữ liệu
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => setLogoutConfirmOpen(true)}
              className="rounded-lg cursor-pointer text-destructive focus:text-destructive focus:bg-destructive/10"
            >
              <LogOut className="w-4 h-4 mr-2" />
              Đăng xuất
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Global Command Palette / Quick Search Modal */}
      <Dialog
        open={commandOpen}
        onOpenChange={(next) => {
          setCommandOpen(next);
          if (!next) {
            setActiveCommandIdx(0);
          }
        }}
      >
        <DialogContent className="p-0 gap-0 overflow-hidden max-w-xl [&>button]:top-3 [&>button]:right-3">
          <DialogTitle className="sr-only">Tìm kiếm nhanh</DialogTitle>
          <DialogDescription className="sr-only">
            Tìm nhanh môn học, buổi học, bài tập, lịch thi, ghi chú hoặc chuyển trang
          </DialogDescription>

          <div className="flex items-center border-b border-border px-3.5 pr-12">
            <Search className="w-4 h-4 text-muted-foreground shrink-0" />
            <Input
              ref={commandInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleCommandKeyDown}
              placeholder="Tìm môn học, buổi học, bài tập, lịch thi, ghi chú..."
              aria-label="Tìm kiếm toàn cục"
              className="h-12 border-0 bg-transparent px-3 text-sm shadow-none focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            {isSearching ? (
              <Loader2 className="w-4 h-4 animate-spin text-muted-foreground shrink-0" />
            ) : searchQuery ? (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="Xóa từ khóa tìm kiếm"
                className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : null}
          </div>

          <div
            role="listbox"
            aria-label="Danh sách kết quả tìm kiếm nhanh"
            className="max-h-[60vh] overflow-y-auto p-2 space-y-3"
          >
            {searchQuery.trim() && isSearching && commandItems.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang tìm kiếm...</span>
              </div>
            ) : groupedCommandItems.length === 0 ? (
              <div className="py-10 px-4 text-center space-y-1">
                <p className="text-sm font-medium text-foreground">
                  Không tìm thấy kết quả cho &ldquo;{searchQuery.trim()}&rdquo;
                </p>
                <p className="text-xs text-muted-foreground">
                  Thử tìm theo tên môn học, mã học phần, phòng học, tiêu đề bài tập, lịch thi hoặc nội dung ghi chú.
                </p>
              </div>
            ) : (
              groupedCommandItems.map((group) => (
                <div key={group.label} className="space-y-1">
                  <p className="px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {group.label}
                  </p>
                  {group.items.map((item) => {
                    const isHighlighted = item.flatIndex === activeCommandIdx;
                    const NavIcon = item.navIcon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="option"
                        aria-selected={isHighlighted}
                        onMouseEnter={() => setActiveCommandIdx(item.flatIndex)}
                        onClick={() => handleNavigateFromSearch(item.href)}
                        className={cn(
                          'w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors',
                          isHighlighted
                            ? 'bg-accent text-accent-foreground'
                            : 'hover:bg-accent/60'
                        )}
                      >
                        {item.icon === 'nav' && NavIcon && (
                          <NavIcon className="w-4 h-4 shrink-0 text-muted-foreground" />
                        )}
                        {item.icon === 'course' && (
                          <BookOpen
                            className="w-4 h-4 shrink-0"
                            style={{ color: item.color || '#3b82f6' }}
                          />
                        )}
                        {item.icon === 'session' && (
                          <Calendar
                            className="w-4 h-4 shrink-0"
                            style={{ color: item.color || '#3b82f6' }}
                          />
                        )}
                        {item.icon === 'note' && (
                          <StickyNote className="w-4 h-4 shrink-0 text-amber-500" />
                        )}
                        {item.icon === 'assignment' && (
                          <ClipboardList className="w-4 h-4 shrink-0 text-primary" />
                        )}
                        {item.icon === 'exam' && (
                          <FileText className="w-4 h-4 shrink-0 text-rose-500" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium text-foreground">{item.title}</p>
                          {item.subtitle && (
                            <p className="truncate text-[11px] text-muted-foreground">
                              {item.subtitle}
                            </p>
                          )}
                        </div>
                        {item.meta && (
                          <span className="text-xs text-muted-foreground ml-auto shrink-0 tabular-nums">
                            {item.meta}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-3.5 py-2 text-[11px] text-muted-foreground">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border bg-background px-1 py-0.5 text-[10px]">↑↓</kbd>
                di chuyển
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border bg-background px-1 py-0.5 text-[10px]">Enter</kbd>
                mở
              </span>
              <span className="inline-flex items-center gap-1">
                <kbd className="rounded border bg-background px-1 py-0.5 text-[10px]">Esc</kbd>
                đóng
              </span>
            </div>
            <span className="hidden sm:inline">Tìm nhanh WebSchedule</span>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={logoutConfirmOpen}
        onOpenChange={setLogoutConfirmOpen}
        title="Xác nhận đăng xuất"
        description="Bạn có chắc chắn muốn đăng xuất khỏi tài khoản hiện tại không?"
        confirmLabel="Đăng xuất"
        cancelLabel="Ở lại"
        variant="destructive"
        onConfirm={() => signOut({ callbackUrl: '/login' })}
      />
    </header>
  );
});
