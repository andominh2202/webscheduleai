'use client';

import * as React from 'react';
import Link from 'next/link';
import { useForm, useFieldArray, useWatch, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  BookOpen,
  CalendarPlus,
  Check,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  COURSE_COLORS,
  EXAM_FORMAT_OPTIONS,
  GRADING_SCHEMES,
  type GradingComponent,
  type GradingSchemeKey,
  buildGradingBreakdown,
  cn,
  detectGradingScheme,
  extractProcessComponents,
  getDayName,
} from '@/lib/utils';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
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
import { Separator } from '@/components/ui/separator';
import { toast } from '@/components/ui/toast';
import { VnDateInput } from '@/components/ui/vn-date-input';
import { toVnDateString } from '@/lib/timezone';

export interface SemesterOption {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
}

export interface ScheduleItem {
  id?: string;
  courseId?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  startPeriod?: number | null;
  numPeriods?: number | null;
  room?: string | null;
  location?: string | null;
  startDate: string;
  endDate: string;
  weekType: 'all' | 'even' | 'odd' | string;
}

export interface CourseItem {
  id: string;
  name: string;
  courseCode: string;
  instructor?: string | null;
  color: string;
  notes?: string | null;
  credits?: number | null;
  semesterId: string;
  semester?: {
    id: string;
    name: string;
    isActive: boolean;
  };
  hasMajorAssignment?: boolean;
  majorAssignmentNote?: string | null;
  examFormat?: string | null;
  examNotes?: string | null;
  gradingBreakdown?: string | null;
  schedules?: ScheduleItem[];
  _count?: {
    schedules?: number;
    sessions?: number;
    assignments?: number;
    exams?: number;
  };
}

const GRADING_SCHEME_LIST = [GRADING_SCHEMES['4-6'], GRADING_SCHEMES['5-5']] as const;
const PROCESS_PALETTE = ['#3b82f6', '#0ea5e9', '#8b5cf6', '#f59e0b', '#ec4899'];
const FINAL_COLOR = '#10b981';

function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

const scheduleEntrySchema = z
  .object({
    id: z.string().optional(),
    dayOfWeek: z.coerce.number().int().min(0).max(6),
    startTime: z.string().min(1, 'Nhập giờ bắt đầu'),
    endTime: z.string().min(1, 'Nhập giờ kết thúc'),
    startPeriod: z.preprocess(
      (v) =>
        v === '' || v === null || v === undefined || Number.isNaN(Number(v))
          ? undefined
          : Number(v),
      z.number().int('Tiết bắt đầu phải là số nguyên').min(1, 'Tiết phải >= 1').optional()
    ),
    numPeriods: z.preprocess(
      (v) =>
        v === '' || v === null || v === undefined || Number.isNaN(Number(v))
          ? undefined
          : Number(v),
      z.number().int('Số tiết phải là số nguyên').min(1, 'Số tiết phải >= 1').optional()
    ),
    room: z.string().optional(),
    location: z.string().optional(),
    startDate: z.string().min(1, 'Chọn ngày bắt đầu'),
    endDate: z.string().min(1, 'Chọn ngày kết thúc'),
    weekType: z.enum(['all', 'even', 'odd']).default('all'),
  })
  .refine((data) => toMinutes(data.startTime) < toMinutes(data.endTime), {
    message: 'Giờ kết thúc phải sau giờ bắt đầu',
    path: ['endTime'],
  })
  .refine((data) => data.startDate <= data.endDate, {
    message: 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu',
    path: ['endDate'],
  });

const courseFormSchema = z.object({
  name: z.string().min(1, 'Tên môn học không được trống'),
  courseCode: z.string().min(1, 'Mã học phần không được trống'),
  instructor: z.string().optional(),
  color: z.string().default('#3b82f6'),
  notes: z.string().optional(),
  credits: z.preprocess(
    (v) => {
      if (v === '' || v === null || v === undefined) return undefined;
      const num = Number(v);
      return Number.isNaN(num) ? v : num;
    },
    z
      .number({ invalid_type_error: 'Số tín chỉ phải là số hợp lệ' })
      .int('Số tín chỉ phải là số nguyên')
      .min(0, 'Số tín chỉ phải lớn hơn hoặc bằng 0')
      .max(30, 'Số tín chỉ tối đa là 30')
      .optional()
  ),
  semesterId: z.string().min(1, 'Vui lòng chọn học kỳ'),
  hasMajorAssignment: z.boolean().default(false),
  majorAssignmentNote: z.string().optional(),
  examFormat: z.string().optional(),
  examNotes: z.string().optional(),
  schedules: z.array(scheduleEntrySchema).default([]),
});

type CourseFormValues = z.infer<typeof courseFormSchema>;

function formatLocalYmd(d: Date): string {
  return toVnDateString(d);
}

function toDateInputValue(dateStr?: string | null): string {
  if (!dateStr) return toVnDateString(new Date());
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return toVnDateString(new Date());
  return toVnDateString(d);
}

function timeOverlaps(s1: string, e1: string, s2: string, e2: string): boolean {
  return toMinutes(s1) < toMinutes(e2) && toMinutes(s2) < toMinutes(e1);
}

export interface CourseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  course?: CourseItem | null;
  semesters: SemesterOption[];
  existingCourses?: CourseItem[];
  onSaved?: () => void;
}

export function CourseFormDialog({
  open,
  onOpenChange,
  course,
  semesters,
  existingCourses = [],
  onSaved,
}: CourseFormDialogProps) {
  const isEdit = Boolean(course?.id);
  const [submitting, setSubmitting] = React.useState(false);
  const [loadingSchedules, setLoadingSchedules] = React.useState(false);
  const [conflictWarnings, setConflictWarnings] = React.useState<string[]>([]);
  const initialScheduleIdsRef = React.useRef<string[]>([]);
  const savedCourseIdRef = React.useRef<string | null>(null);
  const wasOpenRef = React.useRef(false);
  const activeCourseIdRef = React.useRef<string | null>(null);
  const [gradingScheme, setGradingScheme] = React.useState<GradingSchemeKey>('4-6');
  const [processItems, setProcessItems] = React.useState<GradingComponent[]>(() =>
    GRADING_SCHEMES['4-6'].presets[0].items.map((x) => ({ ...x }))
  );
  const [gradingError, setGradingError] = React.useState<string | null>(null);

  const activeSemester = React.useMemo(
    () => semesters.find((s) => s.isActive) || semesters[0],
    [semesters]
  );

  const form = useForm<CourseFormValues>({
    resolver: zodResolver(courseFormSchema),
    defaultValues: {
      name: '',
      courseCode: '',
      instructor: '',
      color: COURSE_COLORS[0],
      notes: '',
      credits: undefined,
      semesterId: activeSemester?.id || '',
      hasMajorAssignment: false,
      majorAssignmentNote: '',
      examFormat: '',
      examNotes: '',
      schedules: [],
    },
  });

  const {
    register,
    control,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = form;

  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: 'schedules',
    keyName: 'fieldKey',
  });

  const watchedSemesterId = watch('semesterId');
  const watchedColor = watch('color');
  const watchedCredits = watch('credits');
  const watchedSchedules = useWatch({ control, name: 'schedules' });
  const watchedHasMajor = watch('hasMajorAssignment');

  const liveCreditsError = React.useMemo(() => {
    const raw = watchedCredits as unknown;
    if (raw === '' || raw === null || raw === undefined) return null;
    const num = Number(raw);
    if (Number.isNaN(num)) return 'Số tín chỉ phải là số hợp lệ';
    if (!Number.isInteger(num)) return 'Số tín chỉ phải là số nguyên';
    if (num < 0) return 'Số tín chỉ phải lớn hơn hoặc bằng 0';
    if (num > 30) return 'Số tín chỉ tối đa là 30';
    return null;
  }, [watchedCredits]);

  const creditsErrorMessage = errors.credits?.message || liveCreditsError;

  const scheduleSignature = (watchedSchedules || [])
    .map((s) => `${s?.dayOfWeek ?? ''}|${s?.startTime ?? ''}|${s?.endTime ?? ''}|${s?.weekType ?? 'all'}|${s?.startDate ?? ''}|${s?.endDate ?? ''}`)
    .join(';');

  React.useEffect(() => {
    setConflictWarnings([]);
  }, [scheduleSignature, watchedSemesterId]);

  const selectedSemester = React.useMemo(
    () => semesters.find((s) => s.id === watchedSemesterId) || activeSemester,
    [semesters, watchedSemesterId, activeSemester]
  );

  React.useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }

    const nextCourseId = course?.id || null;
    if (wasOpenRef.current && activeCourseIdRef.current === nextCourseId) {
      if (!watchedSemesterId && activeSemester?.id) {
        setValue('semesterId', activeSemester.id);
      }
      return;
    }

    wasOpenRef.current = true;
    activeCourseIdRef.current = nextCourseId;
    setConflictWarnings([]);
    savedCourseIdRef.current = course?.id || null;

    if (course) {
      const mappedSchedules = (course.schedules || []).map((s) => ({
        id: s.id,
        dayOfWeek: s.dayOfWeek,
        startTime: s.startTime,
        endTime: s.endTime,
        startPeriod: s.startPeriod ?? undefined,
        numPeriods: s.numPeriods ?? undefined,
        room: s.room || '',
        location: s.location || '',
        startDate: toDateInputValue(s.startDate),
        endDate: toDateInputValue(s.endDate),
        weekType: (['all', 'even', 'odd'].includes(s.weekType) ? s.weekType : 'all') as
          | 'all'
          | 'even'
          | 'odd',
      }));

      initialScheduleIdsRef.current = (course.schedules || [])
        .map((s) => s.id)
        .filter((id): id is string => Boolean(id));

      reset({
        name: course.name,
        courseCode: course.courseCode,
        instructor: course.instructor || '',
        color: course.color || COURSE_COLORS[0],
        notes: course.notes || '',
        credits: course.credits ?? undefined,
        semesterId: course.semesterId || activeSemester?.id || '',
        hasMajorAssignment: Boolean(course.hasMajorAssignment),
        majorAssignmentNote: course.majorAssignmentNote || '',
        examFormat: course.examFormat || '',
        examNotes: course.examNotes || '',
        schedules: mappedSchedules,
      });

      const detected = detectGradingScheme(course.gradingBreakdown) ?? '4-6';
      setGradingScheme(detected);
      setProcessItems(extractProcessComponents(course.gradingBreakdown, detected));
      setGradingError(null);

      if (!course.schedules) {
        setLoadingSchedules(true);
        fetch(`/api/courses/${course.id}`)
          .then(async (res) => {
            if (!res.ok) throw new Error('Không thể tải danh sách lịch học của môn này.');
            return (await res.json()) as CourseItem | null;
          })
          .then((detail: CourseItem | null) => {
            if (detail?.schedules) {
              initialScheduleIdsRef.current = detail.schedules
                .map((s) => s.id)
                .filter((id): id is string => Boolean(id));
              replace(
                detail.schedules.map((s) => ({
                  id: s.id,
                  dayOfWeek: s.dayOfWeek,
                  startTime: s.startTime,
                  endTime: s.endTime,
                  startPeriod: s.startPeriod ?? undefined,
                  numPeriods: s.numPeriods ?? undefined,
                  room: s.room || '',
                  location: s.location || '',
                  startDate: toDateInputValue(s.startDate),
                  endDate: toDateInputValue(s.endDate),
                  weekType: (['all', 'even', 'odd'].includes(s.weekType)
                    ? s.weekType
                    : 'all') as 'all' | 'even' | 'odd',
                }))
              );
            }
          })
          .catch((err) => {
            toast.error(
              err instanceof Error ? err.message : 'Không thể tải lịch học của môn này.'
            );
          })
          .finally(() => setLoadingSchedules(false));
      }
    } else {
      initialScheduleIdsRef.current = [];
      reset({
        name: '',
        courseCode: '',
        instructor: '',
        color: COURSE_COLORS[0],
        notes: '',
        credits: undefined,
        semesterId: activeSemester?.id || '',
        hasMajorAssignment: false,
        majorAssignmentNote: '',
        examFormat: '',
        examNotes: '',
        schedules: [],
      });
      setGradingScheme('4-6');
      setProcessItems(GRADING_SCHEMES['4-6'].presets[0].items.map((x) => ({ ...x })));
      setGradingError(null);
    }
  }, [open, course, activeSemester, watchedSemesterId, setValue, reset, replace]);

  const liveConflicts = React.useMemo(() => {
    const warnings: string[] = [];
    const currentSchedules = watchedSchedules || [];
    const weekOverlap = (a?: string, b?: string) =>
      !a || !b || a === 'all' || b === 'all' || a === b;

    currentSchedules.forEach((sched, idx) => {
      if (!sched?.startTime || !sched?.endTime || sched.startTime >= sched.endTime) return;

      for (let j = idx + 1; j < currentSchedules.length; j++) {
        const other = currentSchedules[j];
        if (!other?.startTime || !other?.endTime || other.startTime >= other.endTime) continue;
        if (
          Number(sched.dayOfWeek) === Number(other.dayOfWeek) &&
          weekOverlap(sched.weekType, other.weekType) &&
          timeOverlaps(sched.startTime, sched.endTime, other.startTime, other.endTime)
        ) {
          warnings.push(
            `Buổi #${idx + 1} và Buổi #${j + 1} bị trùng giờ vào ${getDayName(Number(sched.dayOfWeek))}.`
          );
        }
      }

      existingCourses.forEach((otherCourse) => {
        if (course && otherCourse.id === course.id) return;
        if (watchedSemesterId && otherCourse.semesterId !== watchedSemesterId) return;
        (otherCourse.schedules || []).forEach((otherSched) => {
          if (
            Number(sched.dayOfWeek) === Number(otherSched.dayOfWeek) &&
            weekOverlap(sched.weekType, otherSched.weekType) &&
            timeOverlaps(sched.startTime, sched.endTime, otherSched.startTime, otherSched.endTime)
          ) {
            warnings.push(
              `Buổi #${idx + 1} (${getDayName(Number(sched.dayOfWeek))}, ${sched.startTime}–${sched.endTime}) trùng lịch với môn "${otherCourse.name}" (${otherSched.startTime}–${otherSched.endTime}).`
            );
          }
        });
      });
    });

    return warnings;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheduleSignature, existingCourses, course, watchedSemesterId]);

  const handleAddScheduleRow = () => {
    const defaultStart = selectedSemester?.startDate
      ? toDateInputValue(selectedSemester.startDate)
      : formatLocalYmd(new Date());
    const defaultEnd = selectedSemester?.endDate
      ? toDateInputValue(selectedSemester.endDate)
      : formatLocalYmd(new Date(Date.now() + 120 * 24 * 60 * 60 * 1000));

    append({
      dayOfWeek: 1,
      startTime: '07:30',
      endTime: '09:30',
      startPeriod: 1,
      numPeriods: 2,
      room: '',
      location: '',
      startDate: defaultStart,
      endDate: defaultEnd,
      weekType: 'all',
    });
  };

  const currentScheme = GRADING_SCHEMES[gradingScheme];
  const targetProcessWeight = currentScheme.processWeight;
  const finalWeight = currentScheme.finalWeight;
  const processTotal = React.useMemo(
    () => processItems.reduce((sum, item) => sum + (Number(item.weight) || 0), 0),
    [processItems]
  );
  const processDiff = targetProcessWeight - processTotal;

  const handleSchemeChange = (nextScheme: GradingSchemeKey) => {
    if (nextScheme === gradingScheme) return;
    const nextTarget = GRADING_SCHEMES[nextScheme].processWeight;
    const delta = nextTarget - processTotal;
    setGradingScheme(nextScheme);
    setGradingError(null);

    setProcessItems((prev) => {
      if (prev.length === 1) {
        return [{ ...prev[0], weight: nextTarget }];
      }
      if (processTotal === targetProcessWeight) {
        const last = prev[prev.length - 1];
        if (last && last.weight + delta >= 5) {
          return prev.map((item, idx) =>
            idx === prev.length - 1 ? { ...item, weight: item.weight + delta } : item
          );
        }
        return GRADING_SCHEMES[nextScheme].presets[0].items.map((x) => ({ ...x }));
      }
      return prev;
    });
  };

  const handleBalanceProcessWeights = () => {
    setGradingError(null);
    setProcessItems((prev) => {
      if (prev.length === 0) {
        return GRADING_SCHEMES[gradingScheme].presets[0].items.map((x) => ({ ...x }));
      }
      const last = prev[prev.length - 1];
      const nextLastWeight = (Number(last.weight) || 0) + processDiff;
      if (nextLastWeight > 0 && nextLastWeight <= targetProcessWeight) {
        return prev.map((item, idx) =>
          idx === prev.length - 1 ? { ...item, weight: nextLastWeight } : item
        );
      }
      return GRADING_SCHEMES[gradingScheme].presets[0].items.map((x) => ({ ...x }));
    });
  };

  const onSubmit = async (values: CourseFormValues) => {
    const hasUnnamedWeight = processItems.some(
      (item) => !item.label.trim() && (Number(item.weight) || 0) > 0
    );
    if (hasUnnamedWeight) {
      const msg = 'Vui lòng nhập tên cho tất cả các cột điểm quá trình có trọng số > 0';
      setGradingError(msg);
      toast.error(msg);
      return;
    }

    const validProcess = processItems.filter(
      (item) => item.label.trim().length > 0 && (Number(item.weight) || 0) > 0
    );
    const validSum = validProcess.reduce((sum, item) => sum + (Number(item.weight) || 0), 0);
    if (validProcess.length === 0 || validSum !== targetProcessWeight) {
      const msg = `Tổng điểm quá trình phải bằng ${targetProcessWeight}% cho cơ cấu ${currentScheme.ratioLabel} (hiện tại ${validSum}%)`;
      setGradingError(msg);
      toast.error(msg);
      return;
    }

    setGradingError(null);
    setSubmitting(true);
    setConflictWarnings([]);

    try {
      const coursePayload = {
        name: values.name.trim(),
        courseCode: values.courseCode.trim(),
        instructor: values.instructor?.trim() || undefined,
        color: values.color || '#3b82f6',
        notes: values.notes?.trim() || undefined,
        credits: values.credits,
        semesterId: values.semesterId,
        hasMajorAssignment: Boolean(values.hasMajorAssignment),
        majorAssignmentNote: values.majorAssignmentNote?.trim() || undefined,
        examFormat: values.examFormat?.trim() || undefined,
        examNotes: values.examNotes?.trim() || undefined,
        gradingBreakdown: JSON.stringify(buildGradingBreakdown(gradingScheme, validProcess)),
      };

      const effectiveCourseId = course?.id || savedCourseIdRef.current;
      const shouldUpdateCourse = Boolean(effectiveCourseId);

      const courseRes = await fetch(
        effectiveCourseId ? `/api/courses/${effectiveCourseId}` : '/api/courses',
        {
          method: shouldUpdateCourse ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(coursePayload),
        }
      );

      const courseData = await courseRes.json();
      if (!courseRes.ok) {
        throw new Error(courseData?.error || 'Không thể lưu thông tin môn học');
      }

      const savedCourseId: string = courseData.id || effectiveCourseId;
      savedCourseIdRef.current = savedCourseId;
      const serverConflicts: string[] = [];

      if (shouldUpdateCourse) {
        const currentIds = new Set(
          values.schedules.map((s) => s.id).filter((id): id is string => Boolean(id))
        );
        const removedIds = initialScheduleIdsRef.current.filter((id) => !currentIds.has(id));
        const deleteResults = await Promise.all(
          removedIds.map(async (schedId) => {
            const delRes = await fetch(`/api/schedules/${schedId}`, { method: 'DELETE' });
            return { schedId, ok: delRes.ok };
          })
        );
        const failedDeletes = deleteResults.filter((r) => !r.ok);
        if (failedDeletes.length > 0) {
          serverConflicts.push(`Không thể xóa ${failedDeletes.length} lịch học cũ. Vui lòng thử lại.`);
        }
        const deletedIdSet = new Set(deleteResults.filter((r) => r.ok).map((r) => r.schedId));
        initialScheduleIdsRef.current = initialScheduleIdsRef.current.filter(
          (id) => !deletedIdSet.has(id)
        );
      }

      for (let i = 0; i < values.schedules.length; i++) {
        const s = values.schedules[i];
        const schedPayload = {
          courseId: savedCourseId,
          dayOfWeek: Number(s.dayOfWeek),
          startTime: s.startTime,
          endTime: s.endTime,
          startPeriod: s.startPeriod,
          numPeriods: s.numPeriods,
          room: s.room?.trim() || undefined,
          location: s.location?.trim() || undefined,
          startDate: s.startDate,
          endDate: s.endDate,
          weekType: s.weekType,
        };

        const schedRes = await fetch(
          s.id ? `/api/schedules/${s.id}` : '/api/schedules',
          {
            method: s.id ? 'PUT' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(schedPayload),
          }
        );

        const schedData = await schedRes.json().catch(() => ({}));

        if (Array.isArray(schedData?.conflicts) && schedData.conflicts.length > 0) {
          schedData.conflicts.forEach(
            (c: { course?: { name?: string }; startTime?: string; endTime?: string }) => {
              serverConflicts.push(
                `Lịch #${i + 1} có xung đột với môn "${c.course?.name || 'khác'}" (${c.startTime || ''}-${c.endTime || ''}).`
              );
            }
          );
        }

        if (!schedRes.ok) {
          if (!Array.isArray(schedData?.conflicts) || schedData.conflicts.length === 0) {
            const msg =
              schedData?.error ||
              `Lỗi khi lưu lịch học #${i + 1} (${getDayName(Number(s.dayOfWeek))})`;
            serverConflicts.push(msg);
          }
          continue;
        }

        const createdId: string | undefined = schedData?.id || schedData?.schedule?.id;
        if (!s.id && createdId) {
          setValue(`schedules.${i}.id`, createdId);
          initialScheduleIdsRef.current.push(createdId);
        }
      }

      if (serverConflicts.length > 0) {
        setConflictWarnings(serverConflicts);
        toast.warning('Đã lưu môn học nhưng có cảnh báo trùng lịch');
        onSaved?.();
        return;
      }

      toast.success(isEdit ? 'Đã cập nhật môn học' : 'Đã thêm môn học mới');
      onSaved?.();
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Có lỗi xảy ra khi lưu môn học');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1.5rem)] max-w-2xl max-h-[90dvh] overflow-y-auto p-5 sm:p-6">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-primary shrink-0" />
            {isEdit ? 'Chỉnh sửa môn học' : 'Thêm môn học mới'}
          </DialogTitle>
          <DialogDescription>
            Nhập thông tin học phần, cơ cấu đánh giá và thiết lập các buổi học lặp lại hàng tuần.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 pt-1" noValidate>
          {/* Basic Course Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="course-name">
                Tên môn học <span className="text-destructive">*</span>
              </Label>
              <Input
                id="course-name"
                placeholder="VD: Cấu trúc dữ liệu & Giải thuật"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'course-name-error' : undefined}
                {...register('name')}
              />
              {errors.name && (
                <p id="course-name-error" role="alert" className="text-xs text-destructive">
                  {errors.name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="course-code">
                Mã học phần <span className="text-destructive">*</span>
              </Label>
              <Input
                id="course-code"
                placeholder="VD: IT3011"
                aria-invalid={Boolean(errors.courseCode)}
                aria-describedby={errors.courseCode ? 'course-code-error' : undefined}
                {...register('courseCode')}
              />
              {errors.courseCode && (
                <p id="course-code-error" role="alert" className="text-xs text-destructive">
                  {errors.courseCode.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="course-semester">
                Học kỳ <span className="text-destructive">*</span>
              </Label>
              {semesters.length === 0 ? (
                <div className="rounded-md border border-dashed border-amber-400/70 bg-amber-50/50 dark:bg-amber-950/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                  <span>Chưa có học kỳ nào.</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs shrink-0"
                    asChild
                  >
                    <Link href="/settings" onClick={() => onOpenChange(false)}>
                      Tạo học kỳ
                    </Link>
                  </Button>
                </div>
              ) : (
                <Controller
                  control={control}
                  name="semesterId"
                  render={({ field }) => (
                    <Select value={field.value} onValueChange={field.onChange}>
                      <SelectTrigger
                        id="course-semester"
                        aria-invalid={Boolean(errors.semesterId)}
                        aria-describedby={errors.semesterId ? 'course-semester-error' : undefined}
                      >
                        <SelectValue placeholder="Chọn học kỳ" />
                      </SelectTrigger>
                      <SelectContent>
                        {semesters.map((sem) => (
                          <SelectItem key={sem.id} value={sem.id}>
                            {sem.name} {sem.isActive ? '(Đang chọn)' : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              )}
              {errors.semesterId && (
                <p id="course-semester-error" role="alert" className="text-xs text-destructive">
                  {errors.semesterId.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="course-instructor">Giảng viên</Label>
              <Input
                id="course-instructor"
                placeholder="VD: TS. Nguyễn Văn A"
                {...register('instructor')}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="course-credits">Số tín chỉ</Label>
              <Input
                id="course-credits"
                type="number"
                inputMode="numeric"
                step={1}
                placeholder="VD: 3"
                aria-invalid={Boolean(creditsErrorMessage)}
                aria-describedby={creditsErrorMessage ? 'course-credits-error' : undefined}
                className={cn(
                  creditsErrorMessage &&
                    'border-destructive focus-visible:ring-destructive/30'
                )}
                {...register('credits')}
              />
              {creditsErrorMessage && (
                <p id="course-credits-error" role="alert" className="text-xs text-destructive">
                  {creditsErrorMessage}
                </p>
              )}
            </div>

            {/* Color Picker */}
            <div className="space-y-2 sm:col-span-2">
              <Label id="course-color-label">Màu nhận diện trên lịch</Label>
              <div
                role="radiogroup"
                aria-labelledby="course-color-label"
                className="flex flex-wrap gap-2.5"
              >
                {COURSE_COLORS.map((c) => {
                  const selected = watchedColor === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-label={`Chọn màu ${c}`}
                      onClick={() => setValue('color', c, { shouldDirty: true })}
                      className={cn(
                        'h-8 w-8 rounded-full flex items-center justify-center transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                        selected && 'ring-2 ring-foreground ring-offset-2 scale-110'
                      )}
                      style={{ backgroundColor: c }}
                    >
                      {selected && <Check className="h-4 w-4 text-white drop-shadow" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="course-notes">Ghi chú môn học</Label>
              <Textarea
                id="course-notes"
                placeholder="Thông tin chung, email giảng viên, tài liệu giáo trình..."
                className="min-h-[64px] resize-y"
                {...register('notes')}
              />
            </div>
          </div>

          <Separator />

          {/* Exam, Major Assignment & Grading Breakdown Section */}
          <div className="space-y-3.5">
            <div>
              <h4 className="text-sm font-semibold">Thi cử, Bài tập lớn & Cơ cấu điểm</h4>
              <p className="text-xs text-muted-foreground">
                Ghi rõ hình thức thi, bài tập lớn và tỷ trọng điểm thành phần của môn học.
              </p>
            </div>

            <div className="rounded-xl border bg-muted/25 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <Label htmlFor="has-major-assignment" className="text-sm font-medium cursor-pointer">
                    Có cần làm Bài tập lớn / Đồ án không?
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Bật nếu môn học có bài tập lớn, tiểu luận hoặc project nhóm.
                  </p>
                </div>
                <Controller
                  control={control}
                  name="hasMajorAssignment"
                  render={({ field }) => (
                    <Switch
                      id="has-major-assignment"
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  )}
                />
              </div>

              {watchedHasMajor && (
                <div className="space-y-1.5 pt-1 border-t">
                  <Label htmlFor="course-major-note" className="text-xs">
                    Chi tiết bài tập lớn / đồ án
                  </Label>
                  <Input
                    id="course-major-note"
                    placeholder="VD: Làm nhóm 3 người, nộp báo cáo và demo tuần 14"
                    className="h-9 text-xs"
                    {...register('majorAssignmentNote')}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1.5">
                <Label htmlFor="course-exam-format" className="text-xs">
                  Hình thức thi cuối kỳ
                </Label>
                <Controller
                  control={control}
                  name="examFormat"
                  render={({ field }) => {
                    const currentVal = field.value || '';
                    const formatList =
                      currentVal && !(EXAM_FORMAT_OPTIONS as readonly string[]).includes(currentVal)
                        ? [currentVal, ...EXAM_FORMAT_OPTIONS]
                        : [...EXAM_FORMAT_OPTIONS];
                    return (
                      <Select value={currentVal} onValueChange={field.onChange}>
                        <SelectTrigger id="course-exam-format" className="h-9 text-xs">
                          <SelectValue placeholder="Chọn hình thức thi" />
                        </SelectTrigger>
                        <SelectContent>
                          {formatList.map((fmt) => (
                            <SelectItem key={fmt} value={fmt}>
                              {fmt}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    );
                  }}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="course-exam-notes" className="text-xs">
                  Quy định & Lưu ý khi thi
                </Label>
                <Input
                  id="course-exam-notes"
                  placeholder="VD: 90 phút, được dùng 1 tờ A4 viết tay"
                  className="h-9 text-xs"
                  {...register('examNotes')}
                />
              </div>
            </div>

            {/* Grading Breakdown (4:6 or 5:5 with customizable ĐQT sub-components) */}
            <fieldset className="space-y-3 rounded-xl border p-3.5 bg-muted/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <legend className="sr-only">Cơ cấu điểm</legend>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold">Cơ cấu điểm</span>
                  <Badge variant="default" className="text-[10px] tabular-nums">
                    {currentScheme.ratioLabel}
                  </Badge>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  Tỷ lệ 4:6 hoặc 5:5 • Tùy chỉnh chi tiết ĐQT bên dưới
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label="Chọn cơ cấu điểm"
                className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
              >
                {GRADING_SCHEME_LIST.map((option) => {
                  const selected = gradingScheme === option.key;
                  const optProcess = option.processWeight;
                  const optFinal = option.finalWeight;

                  return (
                    <label
                      key={option.key}
                      className={cn(
                        'relative flex cursor-pointer flex-col gap-2 rounded-lg border p-3 transition-all',
                        'focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-1',
                        selected
                          ? 'border-primary bg-primary/5 shadow-sm'
                          : 'border-border bg-background hover:bg-accent/50'
                      )}
                    >
                      <input
                        type="radio"
                        name="course-grading-scheme"
                        value={option.key}
                        checked={selected}
                        onChange={() => handleSchemeChange(option.key)}
                        className="sr-only"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold tracking-tight tabular-nums text-foreground">
                          {option.ratioLabel.replace(':', ' : ')}
                        </span>
                        <span
                          aria-hidden="true"
                          className={cn(
                            'inline-flex h-4 w-4 items-center justify-center rounded-full border transition-colors',
                            selected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-muted-foreground/40 bg-background'
                          )}
                        >
                          {selected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                        </span>
                      </div>

                      <p className="text-[11px] text-muted-foreground leading-snug">
                        {option.description}
                      </p>

                      <div className="h-2 w-full rounded-full overflow-hidden flex bg-muted">
                        <div
                          className="bg-blue-500 transition-all"
                          style={{ width: `${optProcess}%` }}
                          title={`Quá trình: ${optProcess}%`}
                        />
                        <div
                          className="bg-emerald-500 transition-all"
                          style={{ width: `${optFinal}%` }}
                          title={`Cuối kỳ: ${optFinal}%`}
                        />
                      </div>
                    </label>
                  );
                })}
              </div>

              <Separator />

              {/* Editable ĐQT Sub-components */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold">Thành phần điểm quá trình</span>
                    <Badge
                      role="status"
                      variant={
                        processDiff === 0
                          ? 'success'
                          : processDiff < 0
                            ? 'destructive'
                            : 'warning'
                      }
                      className={cn(
                        'text-[10px] tabular-nums font-semibold',
                        processDiff === 0
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-400/70 dark:border-emerald-700'
                          : processDiff < 0
                            ? 'bg-red-100 text-red-800 border-red-400 dark:bg-red-500/25 dark:text-red-200 dark:border-red-500/70'
                            : 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-500/25 dark:text-amber-200 dark:border-amber-500/70'
                      )}
                    >
                      {processDiff !== 0 && (
                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      ĐQT: {processTotal}% / {targetProcessWeight}%
                      {processDiff > 0
                        ? ` (thiếu ${processDiff}%)`
                        : processDiff < 0
                          ? ` (dư ${Math.abs(processDiff)}%)`
                          : ''}
                    </Badge>
                    {processDiff !== 0 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={handleBalanceProcessWeights}
                      >
                        Cân bằng
                      </Button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {currentScheme.presets.map((preset) => (
                      <Button
                        key={preset.id}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={() => {
                          setGradingError(null);
                          setProcessItems(preset.items.map((x) => ({ ...x })));
                        }}
                      >
                        {preset.label}
                      </Button>
                    ))}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-[11px] gap-1"
                      onClick={() => {
                        setGradingError(null);
                        setProcessItems((prev) => [
                          ...prev,
                          { label: '', weight: Math.max(0, processDiff) },
                        ]);
                      }}
                    >
                      <Plus className="h-3 w-3" />
                      Thêm mục
                    </Button>
                  </div>
                </div>

                {/* 100% Proportional Stacked Bar */}
                <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-muted">
                  {processItems.map((item, i) => {
                    const w = Math.max(0, Number(item.weight) || 0);
                    if (w === 0) return null;
                    return (
                      <div
                        key={i}
                        className="transition-all"
                        style={{
                          width: `${Math.min(100, w)}%`,
                          backgroundColor: PROCESS_PALETTE[i % PROCESS_PALETTE.length],
                        }}
                        title={`${item.label || 'Mục ĐQT'}: ${w}%`}
                      />
                    );
                  })}
                  <div
                    className="ml-auto transition-all shrink-0"
                    style={{
                      width: `${finalWeight}%`,
                      backgroundColor: FINAL_COLOR,
                    }}
                    title={`Cuối kỳ: ${finalWeight}%`}
                  />
                </div>

                {/* Editable ĐQT Rows */}
                <div className="space-y-2">
                  {processItems.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: PROCESS_PALETTE[idx % PROCESS_PALETTE.length],
                        }}
                      />
                      <Input
                        value={item.label}
                        aria-label={`Tên cột điểm quá trình ${idx + 1}`}
                        onChange={(e) => {
                          const val = e.target.value;
                          setGradingError(null);
                          setProcessItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, label: val } : row))
                          );
                        }}
                        placeholder="VD: Chuyên cần, Kiểm tra, Bài tập lớn..."
                        className="h-8 text-xs flex-1"
                      />
                      <div className="flex items-center gap-1 w-24 shrink-0">
                        <Input
                          type="number"
                          min={0}
                          max={targetProcessWeight}
                          step={1}
                          value={item.weight}
                          aria-label={`Trọng số phần trăm cột điểm quá trình ${idx + 1}`}
                          onChange={(e) => {
                            const rawNum = Math.round(Number(e.target.value) || 0);
                            const val = Math.max(0, Math.min(targetProcessWeight, rawNum));
                            setGradingError(null);
                            setProcessItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, weight: val } : row))
                            );
                          }}
                          className="h-8 text-xs text-right tabular-nums"
                        />
                        <span className="text-xs text-muted-foreground">%</span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={processItems.length <= 1}
                        className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10 shrink-0 disabled:opacity-35"
                        aria-label={`Xóa cột điểm ${item.label || idx + 1}`}
                        onClick={() => {
                          setGradingError(null);
                          setProcessItems((prev) => prev.filter((_, i) => i !== idx));
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}

                  {/* Locked Final Exam Row */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-dashed bg-background/70 px-2.5 py-1.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: FINAL_COLOR }}
                      />
                      <span className="font-medium text-foreground">Cuối kỳ</span>
                      <Badge variant="outline" className="text-[10px] font-normal px-1.5 py-0">
                        Cố định
                      </Badge>
                    </div>
                    <span className="font-semibold tabular-nums text-foreground pr-10">
                      {finalWeight}%
                    </span>
                  </div>
                </div>

                {gradingError && (
                  <p role="alert" className="text-xs font-medium text-destructive">
                    {gradingError}
                  </p>
                )}
              </div>
            </fieldset>
          </div>

          <Separator />

          {/* Schedules Section */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold flex items-center gap-1.5">
                  <CalendarPlus className="h-4 w-4 text-primary" />
                  Lịch học hàng tuần ({fields.length})
                </h4>
                <p className="text-xs text-muted-foreground">
                  Hệ thống tự động sinh các buổi học dựa trên lịch lặp lại này.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddScheduleRow}
                className="gap-1.5 shrink-0"
              >
                <Plus className="h-4 w-4" />
                Thêm buổi học
              </Button>
            </div>

            {(liveConflicts.length > 0 || conflictWarnings.length > 0) && (
              <div
                role="alert"
                className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-3 space-y-1"
              >
                <div className="flex items-center gap-1.5 text-sm font-semibold text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  Cảnh báo trùng lịch học
                </div>
                <ul className="list-disc pl-5 text-xs text-amber-700 dark:text-amber-300 space-y-0.5">
                  {liveConflicts.map((w, idx) => (
                    <li key={`live-${idx}`}>{w}</li>
                  ))}
                  {conflictWarnings.map((w, idx) => (
                    <li key={`srv-${idx}`}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {loadingSchedules ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Đang tải lịch học...
              </div>
            ) : fields.length === 0 ? (
              <div className="rounded-xl border border-dashed p-5 text-center text-xs text-muted-foreground">
                Chưa có lịch học nào. Nhấn &ldquo;Thêm buổi học&rdquo; để thiết lập thời khóa biểu.
              </div>
            ) : (
              <div className="space-y-3">
                {fields.map((fieldItem, index) => {
                  const rowErr = errors.schedules?.[index];
                  const rowWatch = watchedSchedules?.[index];
                  const hasReversedTime = Boolean(
                    rowWatch?.startTime &&
                      rowWatch?.endTime &&
                      toMinutes(rowWatch.endTime) <= toMinutes(rowWatch.startTime)
                  );
                  const endTimeErrorMsg =
                    rowErr?.endTime?.message ||
                    (hasReversedTime ? 'Giờ kết thúc phải sau giờ bắt đầu' : null);
                  const prefix = `sched-${index}`;
                  return (
                    <div
                      key={fieldItem.fieldKey}
                      className={cn(
                        'rounded-xl border bg-muted/25 p-3.5 space-y-3',
                        hasReversedTime && 'border-destructive/50'
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <Badge variant="outline" className="text-xs font-medium">
                          Buổi học #{index + 1}
                        </Badge>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => remove(index)}
                          className="h-7 px-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="h-3.5 w-3.5 mr-1" />
                          Xóa
                        </Button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        <div className="space-y-1 col-span-2 sm:col-span-1">
                          <Label htmlFor={`${prefix}-day`} className="text-xs">
                            Thứ trong tuần
                          </Label>
                          <Controller
                            control={control}
                            name={`schedules.${index}.dayOfWeek`}
                            render={({ field }) => (
                              <Select
                                value={String(field.value)}
                                onValueChange={(v) => field.onChange(Number(v))}
                              >
                                <SelectTrigger id={`${prefix}-day`} className="h-9 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                                    <SelectItem key={d} value={String(d)}>
                                      {getDayName(d)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          />
                        </div>

                        <div className="space-y-1">
                          <Label htmlFor={`${prefix}-start`} className="text-xs">
                            Giờ bắt đầu
                          </Label>
                          <Input
                            id={`${prefix}-start`}
                            type="time"
                            className="h-9 text-xs"
                            aria-invalid={Boolean(rowErr?.startTime)}
                            {...register(`schedules.${index}.startTime`)}
                          />
                          {rowErr?.startTime && (
                            <p role="alert" className="text-[11px] text-destructive">
                              {rowErr.startTime.message}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1">
                          <Label htmlFor={`${prefix}-end`} className="text-xs">
                            Giờ kết thúc
                          </Label>
                          <Input
                            id={`${prefix}-end`}
                            type="time"
                            className={cn(
                              'h-9 text-xs',
                              endTimeErrorMsg &&
                                'border-destructive focus-visible:ring-destructive/30'
                            )}
                            aria-invalid={Boolean(endTimeErrorMsg)}
                            aria-describedby={endTimeErrorMsg ? `${prefix}-end-error` : undefined}
                            {...register(`schedules.${index}.endTime`)}
                          />
                          {endTimeErrorMsg && (
                            <p
                              id={`${prefix}-end-error`}
                              role="alert"
                              className="text-[11px] font-medium text-destructive"
                            >
                              {endTimeErrorMsg}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1 col-span-2 sm:col-span-1">
                          <Label htmlFor={`${prefix}-week`} className="text-xs">
                            Loại tuần
                          </Label>
                          <Controller
                            control={control}
                            name={`schedules.${index}.weekType`}
                            render={({ field }) => (
                              <Select value={field.value} onValueChange={field.onChange}>
                                <SelectTrigger id={`${prefix}-week`} className="h-9 text-xs">
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="all">Hàng tuần</SelectItem>
                                  <SelectItem value="odd">Tuần lẻ</SelectItem>
                                  <SelectItem value="even">Tuần chẵn</SelectItem>
                                </SelectContent>
                              </Select>
                            )}
                          />
                        </div>

                        <div className="space-y-1">
                          <Label htmlFor={`${prefix}-room`} className="text-xs">
                            Phòng học
                          </Label>
                          <Input
                            id={`${prefix}-room`}
                            placeholder="VD: B1-203"
                            className="h-9 text-xs"
                            {...register(`schedules.${index}.room`)}
                          />
                        </div>

                        <div className="space-y-1">
                          <Label htmlFor={`${prefix}-loc`} className="text-xs">
                            Cơ sở / Địa điểm
                          </Label>
                          <Input
                            id={`${prefix}-loc`}
                            placeholder="VD: Cơ sở 1"
                            className="h-9 text-xs"
                            {...register(`schedules.${index}.location`)}
                          />
                        </div>

                        <div className="space-y-1">
                          <Label htmlFor={`${prefix}-period`} className="text-xs">
                            Tiết bắt đầu
                          </Label>
                          <Input
                            id={`${prefix}-period`}
                            type="number"
                            min={1}
                            placeholder="1"
                            className="h-9 text-xs"
                            {...register(`schedules.${index}.startPeriod`)}
                          />
                        </div>

                        <div className="space-y-1">
                          <Label htmlFor={`${prefix}-numperiods`} className="text-xs">
                            Số tiết
                          </Label>
                          <Input
                            id={`${prefix}-numperiods`}
                            type="number"
                            min={1}
                            placeholder="2"
                            className="h-9 text-xs"
                            {...register(`schedules.${index}.numPeriods`)}
                          />
                        </div>

                        <div className="space-y-1 col-span-1 sm:col-span-2">
                          <Label htmlFor={`${prefix}-from`} className="text-xs">
                            Từ ngày
                          </Label>
                          <Controller
                            control={control}
                            name={`schedules.${index}.startDate`}
                            render={({ field }) => (
                              <VnDateInput
                                id={`${prefix}-from`}
                                value={field.value || ''}
                                onChange={field.onChange}
                                aria-label="Từ ngày"
                              />
                            )}
                          />
                          {rowErr?.startDate && (
                            <p role="alert" className="text-[11px] text-destructive">
                              {rowErr.startDate.message}
                            </p>
                          )}
                        </div>

                        <div className="space-y-1 col-span-1 sm:col-span-2">
                          <Label htmlFor={`${prefix}-to`} className="text-xs">
                            Đến ngày
                          </Label>
                          <Controller
                            control={control}
                            name={`schedules.${index}.endDate`}
                            render={({ field }) => (
                              <VnDateInput
                                id={`${prefix}-to`}
                                value={field.value || ''}
                                onChange={field.onChange}
                                aria-label="Đến ngày"
                              />
                            )}
                          />
                          {rowErr?.endDate && (
                            <p role="alert" className="text-[11px] text-destructive">
                              {rowErr.endDate.message}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <DialogFooter className="flex-col-reverse sm:flex-row gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
              className="w-full sm:w-auto"
            >
              Hủy
            </Button>
            <Button
              type="submit"
              disabled={submitting || semesters.length === 0}
              className="w-full sm:w-auto"
            >
              {submitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? 'Lưu thay đổi' : 'Tạo môn học'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
