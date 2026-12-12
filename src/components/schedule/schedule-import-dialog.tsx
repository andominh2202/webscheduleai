'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  ClipboardPaste,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';
import {
  isValidDateRange,
  isValidIsoDate,
  isValidTime24,
  isValidTimeRange,
} from '@/lib/date-time-validation';
import {
  detectShiftFromTime,
  getDateRangeFromWeekRange,
  getWeekOfYearFromIsoDate,
} from '@/lib/schedule-import';

export interface ClassPeriod {
  start: string;
  end: string;
}

interface SelectedOcrImage {
  id: string;
  file: File;
  previewUrl: string;
}

const MAX_OCR_IMAGES = 6;

export interface RecognizedImageRow {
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
  startTime: string;
  endTime: string;
  needsSchedule?: boolean;
  confirmed?: boolean;
}

type OcrWorkflowStep =
  | 'upload'
  | 'preview'
  | 'processing'
  | 'review'
  | 'saving'
  | 'done';

const DAY_OF_WEEK_OPTIONS: Array<{ value: number; label: string }> = [
  { value: -1, label: '-- Chọn thứ --' },
  { value: 1, label: 'Thứ 2' },
  { value: 2, label: 'Thứ 3' },
  { value: 3, label: 'Thứ 4' },
  { value: 4, label: 'Thứ 5' },
  { value: 5, label: 'Thứ 6' },
  { value: 6, label: 'Thứ 7' },
  { value: 0, label: 'Chủ nhật' },
];

const WORKFLOW_STEPS: Array<{ id: OcrWorkflowStep; label: string }> = [
  { id: 'upload', label: '1. Tải ảnh' },
  { id: 'processing', label: '2. AI OCR' },
  { id: 'review', label: '3. Kiểm tra & Sửa' },
  { id: 'saving', label: '4. Xác nhận & Lưu' },
];

function applyPeriod(
  row: RecognizedImageRow,
  periods: Record<number, ClassPeriod>,
  overwrite = false
): RecognizedImageRow {
  const period = periods[row.ca];
  if (!period) return row;
  return {
    ...row,
    startTime: overwrite ? period.start : row.startTime || period.start,
    endTime: overwrite ? period.end : row.endTime || period.end,
  };
}

function getRowValidationError(row: RecognizedImageRow): string | null {
  if (!row.name.trim()) return 'Thiếu tên môn học';
  if (row.dayOfWeek < 0 || row.dayOfWeek > 6) return 'Chưa chọn Thứ học';
  if (!isValidTime24(row.startTime) || !isValidTime24(row.endTime)) {
    return 'Thiếu hoặc sai định dạng giờ (HH:mm)';
  }
  if (!isValidTimeRange(row.startTime, row.endTime)) {
    return 'Giờ bắt đầu phải trước giờ kết thúc';
  }
  if (
    row.startDate &&
    row.endDate &&
    (!isValidIsoDate(row.startDate) ||
      !isValidIsoDate(row.endDate) ||
      !isValidDateRange(row.startDate, row.endDate))
  ) {
    return 'Khoảng ngày học không hợp lệ';
  }
  return null;
}

interface ScheduleImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  classPeriods: Record<number, ClassPeriod>;
  onUpdateClassPeriod: (ca: number, field: keyof ClassPeriod, value: string) => void;
  onSaveClassPeriods: () => void;
  onImported: () => Promise<void>;
  onOpenManual: () => void;
}

export function ScheduleImportDialog({
  open,
  onOpenChange,
  classPeriods,
  onUpdateClassPeriod,
  onSaveClassPeriods,
  onImported,
  onOpenManual,
}: ScheduleImportDialogProps) {
  const [importModalTab, setImportModalTab] = useState<'ocr' | 'excel' | 'manual'>('ocr');
  const [importBusy, setImportBusy] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<string>('');

  const [imageRows, setImageRows] = useState<RecognizedImageRow[]>([]);
  const [imageBusy, setImageBusy] = useState(false);
  const [selectedImages, setSelectedImages] = useState<SelectedOcrImage[]>([]);
  const [ocrError, setOcrError] = useState<string>('');
  const [isDraggingImage, setIsDraggingImage] = useState(false);
  const [periodEditorOpen, setPeriodEditorOpen] = useState(false);
  const [showImagePreview, setShowImagePreview] = useState(true);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const selectedImagesRef = useRef<SelectedOcrImage[]>([]);

  useEffect(() => {
    selectedImagesRef.current = selectedImages;
  }, [selectedImages]);

  useEffect(() => {
    return () => {
      for (const img of selectedImagesRef.current) {
        URL.revokeObjectURL(img.previewUrl);
      }
    };
  }, []);

  const clearImageSelection = useCallback(() => {
    setSelectedImages((prev) => {
      for (const img of prev) URL.revokeObjectURL(img.previewUrl);
      return [];
    });
    setImageRows([]);
    setOcrError('');
    setImportResult('');
    setShowImagePreview(true);
    if (imageInputRef.current) imageInputRef.current.value = '';
  }, []);

  const removeSelectedImage = useCallback((id: string) => {
    setSelectedImages((prev) => {
      const target = prev.find((img) => img.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((img) => img.id !== id);
    });
  }, []);

  const addSelectedImages = useCallback((incoming: File[]) => {
    if (incoming.length === 0) return;
    const validFiles: File[] = [];
    for (const file of incoming) {
      if (!file.type.startsWith('image/')) {
        toast.error(`"${file.name || 'Tệp'}" không phải định dạng ảnh (PNG, JPEG, WebP).`);
        continue;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast.error(`"${file.name || 'Ảnh'}" vượt quá 5 MB.`);
        continue;
      }
      validFiles.push(file);
    }
    if (validFiles.length === 0) return;

    setSelectedImages((prev) => {
      const remainingSlots = Math.max(0, MAX_OCR_IMAGES - prev.length);
      if (remainingSlots === 0) {
        toast.warning(`Tối đa ${MAX_OCR_IMAGES} ảnh mỗi lần quét OCR.`);
        return prev;
      }
      const accepted = validFiles.slice(0, remainingSlots);
      if (validFiles.length > remainingSlots) {
        toast.warning(`Chỉ thêm được tối đa ${MAX_OCR_IMAGES} ảnh mỗi lần quét.`);
      }
      const added: SelectedOcrImage[] = accepted.map((file, idx) => ({
        id: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
      }));
      return [...prev, ...added];
    });
    setOcrError('');
    setImportResult('');
    setShowImagePreview(true);
    if (imageInputRef.current) imageInputRef.current.value = '';
  }, []);

  const handleImageRecognize = useCallback(
    async (filesToScan?: File[]) => {
      const files = filesToScan ?? selectedImagesRef.current.map((img) => img.file);
      if (files.length === 0) {
        toast.error('Vui lòng chọn hoặc dán ít nhất 1 ảnh thời khóa biểu.');
        return;
      }

      setImageBusy(true);
      setOcrError('');
      setImportResult('');
      setImageRows([]);
      setShowImagePreview(true);

      try {
        const formData = new FormData();
        for (const file of files) {
          formData.append('files', file);
        }
        formData.append('mode', 'schedule');
        const res = await fetch('/api/import/image', { method: 'POST', body: formData });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || 'Không thể đọc ảnh thời khóa biểu.');

        const nextRows: RecognizedImageRow[] = (data.rows || []).map(
          (row: RecognizedImageRow) => {
            const withPeriod = applyPeriod(row, classPeriods);
            const inferredCa =
              withPeriod.ca >= 1 && withPeriod.ca <= 5
                ? withPeriod.ca
                : detectShiftFromTime(withPeriod.startTime, withPeriod.endTime, classPeriods);

            const hasValidStartDate = isValidIsoDate(withPeriod.startDate);
            const hasValidEndDate =
              isValidIsoDate(withPeriod.endDate) &&
              (!hasValidStartDate || isValidDateRange(withPeriod.startDate, withPeriod.endDate));

            const startWeekFromDate = hasValidStartDate
              ? getWeekOfYearFromIsoDate(withPeriod.startDate) ?? 0
              : 0;
            const endWeekFromDate = hasValidEndDate
              ? getWeekOfYearFromIsoDate(withPeriod.endDate) ?? startWeekFromDate
              : startWeekFromDate;

            const rawFirstWeek = Number(withPeriod.firstWeek) || 0;
            const rawLastWeek = Number(withPeriod.lastWeek) || 0;

            const firstWeek = startWeekFromDate > 0 ? startWeekFromDate : rawFirstWeek;
            const lastWeek =
              endWeekFromDate > 0
                ? endWeekFromDate
                : rawLastWeek > 0
                  ? rawLastWeek
                  : firstWeek;

            let startDate = hasValidStartDate ? withPeriod.startDate : '';
            let endDate = hasValidEndDate ? withPeriod.endDate : '';
            if (!startDate && firstWeek > 0) {
              const range = getDateRangeFromWeekRange(firstWeek, lastWeek || firstWeek);
              if (range) {
                startDate = range.startDate;
                endDate = range.endDate;
              }
            }

            const normalized: RecognizedImageRow = {
              ...withPeriod,
              ca: inferredCa,
              startDate,
              endDate,
              firstWeek,
              lastWeek,
              confirmed: false,
            };
            return normalized;
          }
        );

        if (nextRows.length === 0) {
          setOcrError(
            'AI OCR không tìm thấy dòng môn học nào trong ảnh. Hãy thử ảnh rõ nét hơn, chụp thẳng bảng thời khóa biểu.'
          );
          return;
        }

        setImageRows(nextRows);
        setShowImagePreview(false);
        const missingCount = nextRows.filter((r) => Boolean(getRowValidationError(r))).length;
        if (missingCount > 0) {
          toast.warning(
            `Đã nhận diện ${nextRows.length} học phần, trong đó ${missingCount} dòng thiếu thông tin. Hãy kiểm tra và bổ sung trước khi lưu.`
          );
        } else {
          toast.success(
            `Đã nhận diện ${nextRows.length} học phần. Hãy kiểm tra và xác nhận trước khi lưu.`
          );
        }
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Nhận diện ảnh thất bại';
        setOcrError(msg);
        toast.error(msg);
      } finally {
        setImageBusy(false);
      }
    },
    [classPeriods]
  );

  useEffect(() => {
    if (!open || importModalTab !== 'ocr') return;
    const handleWindowPaste = (event: ClipboardEvent) => {
      if (imageBusy) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const pastedFile = item.getAsFile();
          if (pastedFile) pastedFiles.push(pastedFile);
        }
      }
      if (pastedFiles.length > 0) {
        event.preventDefault();
        addSelectedImages(pastedFiles);
        toast.info(
          `Đã thêm ${pastedFiles.length} ảnh từ clipboard. Bạn có thể dán thêm ảnh khác hoặc nhấn "Quét AI OCR".`
        );
      }
    };
    window.addEventListener('paste', handleWindowPaste);
    return () => window.removeEventListener('paste', handleWindowPaste);
  }, [open, importModalTab, imageBusy, addSelectedImages]);

  const updateImageRow = (index: number, key: string, value: string | boolean) => {
    setImageRows((previous) =>
      previous.map((row, i) => {
        if (i !== index) return row;
        if (key === 'confirmed') {
          return { ...row, confirmed: Boolean(value) };
        }
        if (key === 'ca') {
          const next = applyPeriod({ ...row, ca: Number(value) }, classPeriods, true);
          return {
            ...next,
            confirmed: false,
            needsSchedule:
              next.dayOfWeek < 0 ||
              !isValidTime24(next.startTime) ||
              !isValidTime24(next.endTime),
          };
        }
        if (key === 'dayOfWeek') {
          const nextDay = Number(value);
          return {
            ...row,
            dayOfWeek: nextDay,
            confirmed: false,
            needsSchedule:
              nextDay < 0 ||
              !isValidTime24(row.startTime) ||
              !isValidTime24(row.endTime),
          };
        }
        if (key === 'credits') {
          return { ...row, credits: Number(value) || 0, confirmed: false };
        }
        if (key === 'firstWeek' || key === 'lastWeek') {
          const parsedWeek = Math.max(0, Math.min(53, Math.trunc(Number(value) || 0)));
          const nextFirst = key === 'firstWeek' ? parsedWeek : row.firstWeek;
          const nextLast =
            key === 'lastWeek'
              ? parsedWeek
              : row.lastWeek > 0
                ? row.lastWeek
                : parsedWeek;
          if (nextFirst === 0 && nextLast === 0) {
            return {
              ...row,
              firstWeek: 0,
              lastWeek: 0,
              startDate: '',
              endDate: '',
              confirmed: false,
            };
          }
          const effectiveFirst = nextFirst > 0 ? nextFirst : nextLast;
          const effectiveLast = nextLast > 0 ? nextLast : effectiveFirst;
          const baseYear = isValidIsoDate(row.startDate)
            ? Number(row.startDate.slice(0, 4))
            : new Date().getFullYear();
          const range = getDateRangeFromWeekRange(effectiveFirst, effectiveLast, baseYear);
          return {
            ...row,
            firstWeek: nextFirst,
            lastWeek: nextLast,
            startDate: range?.startDate ?? row.startDate,
            endDate: range?.endDate ?? row.endDate,
            confirmed: false,
          };
        }
        if (key === 'startDate' || key === 'endDate') {
          const nextRow = { ...row, [key]: String(value), confirmed: false };
          const wStart = isValidIsoDate(nextRow.startDate)
            ? getWeekOfYearFromIsoDate(nextRow.startDate) ?? 0
            : 0;
          const wEnd = isValidIsoDate(nextRow.endDate)
            ? getWeekOfYearFromIsoDate(nextRow.endDate) ?? wStart
            : wStart;
          return {
            ...nextRow,
            firstWeek: wStart > 0 ? wStart : nextRow.firstWeek,
            lastWeek: wEnd > 0 ? wEnd : nextRow.lastWeek,
          };
        }
        const nextRow = { ...row, [key]: String(value), confirmed: false };
        const nextCa =
          key === 'startTime' || key === 'endTime'
            ? detectShiftFromTime(nextRow.startTime, nextRow.endTime, classPeriods)
            : nextRow.ca;
        return {
          ...nextRow,
          ca: nextCa,
          needsSchedule:
            nextRow.dayOfWeek < 0 ||
            !isValidTime24(nextRow.startTime) ||
            !isValidTime24(nextRow.endTime),
        };
      })
    );
  };

  const removeImageRow = (index: number) => {
    setImageRows((previous) => previous.filter((_, i) => i !== index));
  };

  const confirmAllValidRows = () => {
    setImageRows((previous) =>
      previous.map((row) =>
        getRowValidationError(row) ? row : { ...row, confirmed: true }
      )
    );
  };

  const saveImageRows = async () => {
    if (imageRows.length === 0) return;
    const invalidRow = imageRows.find((r) => Boolean(getRowValidationError(r)));
    if (invalidRow) {
      toast.error(
        `Môn "${invalidRow.name || 'Chưa đặt tên'}": ${getRowValidationError(invalidRow)}`
      );
      return;
    }

    setImportBusy(true);
    try {
      const payload = {
        rows: imageRows.map((row) => ({
          name: row.name,
          courseCode: row.courseCode,
          credits: row.credits || 0,
          dayOfWeek: row.dayOfWeek,
          startTime: row.startTime,
          endTime: row.endTime,
          room: row.room,
          startDate: row.startDate,
          endDate: row.endDate,
          firstWeek: row.firstWeek || 1,
          lastWeek: row.lastWeek || 0,
        })),
      };
      const res = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Không thể lưu lịch từ ảnh');

      const warnings: string[] = Array.isArray(data?.warnings) ? data.warnings : [];
      if ((data?.createdSchedules ?? 0) === 0 && warnings.length > 0) {
        toast.warning(warnings[0]);
      } else {
        toast.success(
          `Đã lưu ${data?.createdCourses ?? 0} môn học, ${data?.createdSchedules ?? 0} lịch (${data?.createdSessions ?? 0} buổi học).`
        );
        if (warnings.length > 0) {
          toast.warning(warnings[0]);
        }
      }
      clearImageSelection();
      onOpenChange(false);
      await onImported();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lưu lịch thất bại');
    } finally {
      setImportBusy(false);
    }
  };

  const handleExcelImport = async () => {
    if (!importFile) return;
    setImportBusy(true);
    setImportResult('');
    try {
      const formData = new FormData();
      formData.append('file', importFile);
      const res = await fetch('/api/import', { method: 'POST', body: formData });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Nhập tệp thất bại');
      const warnings: string[] = Array.isArray(data?.warnings) ? data.warnings : [];
      setImportResult(
        `Đã nhập ${data?.createdCourses ?? 0} môn học, ${data?.createdSchedules ?? 0} lịch (${data?.createdSessions ?? 0} buổi học).` +
          (warnings.length > 0 ? `\nLưu ý: ${warnings.slice(0, 5).join('; ')}` : '')
      );
      toast.success('Đã nhập thời khóa biểu từ tệp!');
      setImportFile(null);
      if (excelInputRef.current) excelInputRef.current.value = '';
      await onImported();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Nhập tệp thất bại';
      setImportResult(msg);
      toast.error(msg);
    } finally {
      setImportBusy(false);
    }
  };

  const currentWorkflowStep: OcrWorkflowStep = useMemo(() => {
    if (importBusy) return 'saving';
    if (imageBusy) return 'processing';
    if (imageRows.length > 0) return 'review';
    if (selectedImages.length > 0) return 'preview';
    return 'upload';
  }, [importBusy, imageBusy, imageRows.length, selectedImages.length]);

  const invalidCount = useMemo(
    () => imageRows.filter((r) => Boolean(getRowValidationError(r))).length,
    [imageRows]
  );
  const confirmedCount = useMemo(
    () => imageRows.filter((r) => r.confirmed && !getRowValidationError(r)).length,
    [imageRows]
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'max-h-[94vh] overflow-y-auto transition-[max-width] duration-200',
          imageRows.length > 0 ? 'w-[96vw] max-w-[1440px]' : 'max-w-xl'
        )}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Sparkles className="h-5 w-5 text-primary" />
            Tạo &amp; Nhập thời khóa biểu
          </DialogTitle>
          <DialogDescription>
            Chọn phương thức nhập phù hợp: quét ảnh TKB bằng AI OCR, nhập tệp Excel/CSV hoặc thêm thủ công.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={importModalTab}
          onValueChange={(value) => setImportModalTab(value as 'ocr' | 'excel' | 'manual')}
          className="space-y-4"
        >
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="ocr" className="gap-1.5 text-xs sm:text-sm">
              <ImageIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Ảnh TKB (OCR)</span>
            </TabsTrigger>
            <TabsTrigger value="excel" className="gap-1.5 text-xs sm:text-sm">
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
              <span>Excel / CSV</span>
            </TabsTrigger>
            <TabsTrigger value="manual" className="gap-1.5 text-xs sm:text-sm">
              <CalendarPlus className="h-3.5 w-3.5 shrink-0" />
              <span>Thêm buổi học</span>
            </TabsTrigger>
          </TabsList>

          {importModalTab === 'ocr' && (
            <div className="space-y-4">
              {/* Workflow Stepper */}
              <div className="grid grid-cols-4 gap-1.5 rounded-xl border bg-muted/30 p-2">
                {WORKFLOW_STEPS.map((step, idx) => {
                  const stepOrder = ['upload', 'processing', 'review', 'saving'];
                  const currentIdx = Math.max(
                    0,
                    stepOrder.indexOf(
                      currentWorkflowStep === 'preview' ? 'upload' : currentWorkflowStep
                    )
                  );
                  const isDone = idx < currentIdx;
                  const isActive = idx === currentIdx;
                  return (
                    <div
                      key={step.id}
                      className={cn(
                        'flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-center text-[11px] font-medium transition-colors',
                        isActive && 'bg-primary text-primary-foreground shadow-sm',
                        isDone && 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
                        !isActive && !isDone && 'text-muted-foreground'
                      )}
                    >
                      {isDone && <CheckCircle2 className="h-3 w-3 shrink-0" />}
                      <span className="truncate">{step.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Upload / Preview Zone */}
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setIsDraggingImage(true);
                }}
                onDragLeave={() => setIsDraggingImage(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setIsDraggingImage(false);
                  if (imageBusy) return;
                  const droppedFiles = Array.from(event.dataTransfer.files || []);
                  if (droppedFiles.length > 0) addSelectedImages(droppedFiles);
                }}
                className={cn(
                  'relative rounded-xl border-2 border-dashed p-4 transition-all duration-200',
                  isDraggingImage
                    ? 'scale-[1.01] border-primary bg-primary/10 ring-4 ring-primary/10'
                    : 'border-muted-foreground/25 bg-muted/15 hover:border-primary/50 hover:bg-muted/25'
                )}
              >
                <input
                  ref={imageInputRef}
                  type="file"
                  multiple
                  accept="image/png,image/jpeg,image/webp"
                  aria-label="Chọn một hoặc nhiều ảnh thời khóa biểu"
                  className="hidden"
                  disabled={imageBusy}
                  onChange={(event) => {
                    const picked = Array.from(event.target.files || []);
                    if (picked.length > 0) addSelectedImages(picked);
                  }}
                />

                {selectedImages.length > 0 ? (
                  <div className="space-y-2.5">
                    {(showImagePreview || imageBusy) && (
                      <div className="relative rounded-lg border bg-background/80 p-2 shadow-sm">
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                          {selectedImages.map((img, idx) => (
                            <div
                              key={img.id}
                              className="group relative overflow-hidden rounded-md border bg-muted/20 p-1"
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={img.previewUrl}
                                alt={`Ảnh TKB #${idx + 1}`}
                                className="h-28 w-full rounded object-contain bg-background"
                              />
                              <span className="absolute left-1.5 top-1.5 rounded bg-background/90 px-1.5 py-0.5 text-[10px] font-semibold shadow-sm">
                                #{idx + 1}
                              </span>
                              {!imageBusy && (
                                <button
                                  type="button"
                                  aria-label={`Xóa ảnh ${idx + 1}`}
                                  onClick={() => removeSelectedImage(img.id)}
                                  className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-destructive-foreground shadow-sm opacity-90 hover:opacity-100"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                              <p className="mt-1 truncate px-0.5 text-[10px] text-muted-foreground">
                                {img.file.name || `anh-${idx + 1}.png`} ({Math.round(img.file.size / 1024)} KB)
                              </p>
                            </div>
                          ))}
                          {selectedImages.length < MAX_OCR_IMAGES && !imageBusy && (
                            <button
                              type="button"
                              onClick={() => imageInputRef.current?.click()}
                              className="flex h-[138px] flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-muted-foreground/40 text-xs text-muted-foreground transition-colors hover:border-primary hover:bg-primary/5 hover:text-primary"
                            >
                              <Plus className="h-5 w-5" />
                              <span className="font-medium">Thêm ảnh</span>
                              <span className="text-[10px]">hoặc Ctrl + V</span>
                            </button>
                          )}
                        </div>
                        {imageBusy && (
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-lg bg-background/85 backdrop-blur-[2px]">
                            <Loader2 className="h-7 w-7 animate-spin text-primary" />
                            <p className="text-xs font-medium text-primary">
                              Đang phân tích &amp; gộp {selectedImages.length} ảnh bằng AI OCR...
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-background px-3 py-1.5 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <ImageIcon className="h-4 w-4 shrink-0 text-primary" />
                        <span className="truncate font-medium">
                          Đã chọn {selectedImages.length}/{MAX_OCR_IMAGES} ảnh
                        </span>
                        <span className="hidden sm:inline text-muted-foreground">
                          (Tổng {Math.round(selectedImages.reduce((sum, i) => sum + i.file.size, 0) / 1024)} KB — có thể Ctrl+V thêm ảnh ngày/tuần học)
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {imageRows.length > 0 && !imageBusy && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-xs"
                            onClick={() => setShowImagePreview((prev) => !prev)}
                          >
                            {showImagePreview ? (
                              <>
                                <EyeOff className="h-3.5 w-3.5" />
                                Ẩn ảnh
                              </>
                            ) : (
                              <>
                                <Eye className="h-3.5 w-3.5" />
                                Xem ảnh ({selectedImages.length})
                              </>
                            )}
                          </Button>
                        )}
                        {selectedImages.length < MAX_OCR_IMAGES && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-xs"
                            disabled={imageBusy}
                            onClick={() => imageInputRef.current?.click()}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Thêm ảnh
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          className="h-7 gap-1 text-xs"
                          disabled={imageBusy}
                          onClick={() => void handleImageRecognize()}
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          {imageRows.length > 0
                            ? `Quét lại (${selectedImages.length} ảnh)`
                            : `Quét AI OCR (${selectedImages.length} ảnh)`}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                          disabled={imageBusy}
                          onClick={clearImageSelection}
                        >
                          <Trash2 className="mr-1 h-3.5 w-3.5" />
                          Xóa tất cả
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 py-4 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <UploadCloud className="h-6 w-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold">
                        Kéo thả 1 hoặc nhiều ảnh thời khóa biểu vào đây
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Hoặc nhấn{' '}
                        <kbd className="rounded border bg-background px-1.5 py-0.5 text-[11px] font-semibold">
                          Ctrl + V
                        </kbd>{' '}
                        nhiều lần để dán lần lượt (VD: 1 ảnh lưới TKB + 1 ảnh ngày/tuần học, tối đa {MAX_OCR_IMAGES} ảnh)
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        disabled={imageBusy}
                        onClick={() => imageInputRef.current?.click()}
                      >
                        <ImageIcon className="h-3.5 w-3.5" />
                        Chọn ảnh từ thiết bị
                      </Button>
                      <Badge variant="secondary" className="gap-1 py-1 text-[11px] font-normal">
                        <ClipboardPaste className="h-3 w-3" />
                        Hỗ trợ Ctrl+V
                      </Badge>
                    </div>
                  </div>
                )}
              </div>

              {/* OCR Error Banner */}
              {ocrError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-semibold">Không thể nhận diện ảnh</p>
                    <p>{ocrError}</p>
                    <p className="text-[11px] opacity-90">
                      Gợi ý: Chụp rõ nét bảng thời khóa biểu, tránh bị mờ hoặc cắt chữ, sau đó chọn lại ảnh hoặc dán ảnh khác.
                    </p>
                  </div>
                </div>
              )}

              {/* Class Periods Configuration */}
              <div className="rounded-xl border bg-background p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                    <span>Giờ học theo ca (tự động điền khi thiếu giờ)</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => setPeriodEditorOpen((v) => !v)}
                  >
                    {periodEditorOpen ? 'Đóng' : 'Chỉnh giờ ca'}
                  </Button>
                </div>
                {periodEditorOpen && (
                  <div className="space-y-2 pt-2 border-t">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {[1, 2, 3, 4, 5].map((ca) => (
                        <div key={ca} className="flex items-center gap-2 text-xs">
                          <span className="w-12 font-medium">{ca === 5 ? 'Ca 5' : `Ca ${ca}`}</span>
                          <input
                            type="time"
                            value={classPeriods[ca]?.start || ''}
                            onChange={(e) => onUpdateClassPeriod(ca, 'start', e.target.value)}
                            className="h-8 rounded-md border bg-background px-2 text-xs"
                          />
                          <span>-</span>
                          <input
                            type="time"
                            value={classPeriods[ca]?.end || ''}
                            onChange={(e) => onUpdateClassPeriod(ca, 'end', e.target.value)}
                            className="h-8 rounded-md border bg-background px-2 text-xs"
                          />
                        </div>
                      ))}
                    </div>
                    <Button type="button" size="sm" onClick={onSaveClassPeriods} className="h-7 text-xs">
                      Lưu cấu hình ca
                    </Button>
                  </div>
                )}
              </div>

              {/* Data Review Section */}
              {imageRows.length > 0 && (
                <div className="space-y-3 rounded-xl border bg-muted/20 p-3 sm:p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <p className="text-sm font-semibold">
                        Kết quả nhận diện ({imageRows.length} học phần)
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Đã xác nhận:{' '}
                        <strong className="text-foreground">
                          {confirmedCount}/{imageRows.length}
                        </strong>
                        {invalidCount > 0 && (
                          <span className="ml-2 text-amber-600 dark:text-amber-400 font-medium">
                            • {invalidCount} môn thiếu thông tin cần bổ sung
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={() =>
                          setImageRows((prev) => [
                            ...prev,
                            {
                              name: '',
                              courseCode: '',
                              credits: 3,
                              dayOfWeek: 1,
                              ca: 1,
                              room: '',
                              startDate: '',
                              endDate: '',
                              firstWeek: 0,
                              lastWeek: 0,
                              startTime: classPeriods[1]?.start ?? '07:00',
                              endTime: classPeriods[1]?.end ?? '09:25',
                              needsSchedule: false,
                              confirmed: false,
                            },
                          ])
                        }
                      >
                        + Thêm môn
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        onClick={confirmAllValidRows}
                      >
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
                        Đánh dấu hợp lệ là đã kiểm tra
                      </Button>
                    </div>
                  </div>

                  {/* Card-per-course layout for effortless OCR correction */}
                  <div className="max-h-[58vh] overflow-y-auto space-y-3 pr-1">
                    {imageRows.map((row, index) => {
                      const rowError = getRowValidationError(row);
                      const isConfirmed = Boolean(row.confirmed && !rowError);

                      return (
                        <div
                          key={`${row.courseCode}-${index}`}
                          className={cn(
                            'rounded-xl border p-3.5 sm:p-4 space-y-3 transition-all',
                            rowError
                              ? 'border-amber-500/60 bg-amber-50/45 dark:bg-amber-950/20'
                              : isConfirmed
                                ? 'border-emerald-500/50 bg-emerald-50/35 dark:bg-emerald-950/20'
                                : 'border-border bg-card hover:border-primary/40'
                          )}
                        >
                          {/* Card Header */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border/60">
                            <div className="flex items-center gap-2 flex-wrap min-w-0">
                              <span
                                className={cn(
                                  'inline-flex items-center justify-center h-6 min-w-6 px-2 rounded-md text-xs font-bold tabular-nums',
                                  rowError
                                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                    : isConfirmed
                                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-primary/15 text-primary'
                                )}
                              >
                                Môn #{index + 1}
                              </span>

                              {rowError ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                                  <span>{rowError}</span>
                                </span>
                              ) : isConfirmed ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                  <span>Đã kiểm tra</span>
                                </span>
                              ) : (
                                <span className="text-xs text-muted-foreground">
                                  Kiểm tra &amp; sửa trực tiếp nếu OCR nhận diện sai
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              {!rowError && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant={isConfirmed ? 'secondary' : 'outline'}
                                  className={cn(
                                    'h-7 px-2.5 text-xs gap-1',
                                    isConfirmed &&
                                      'bg-emerald-600 text-white hover:bg-emerald-700 border-emerald-600'
                                  )}
                                  onClick={() => updateImageRow(index, 'confirmed', !isConfirmed)}
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>{isConfirmed ? 'Đã xác nhận' : 'Xác nhận'}</span>
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                title="Xóa môn này"
                                className="h-7 px-2 text-xs text-destructive hover:text-destructive hover:bg-destructive/10 gap-1"
                                onClick={() => removeImageRow(index)}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Xóa</span>
                              </Button>
                            </div>
                          </div>

                          {/* Row 1: Tên môn học, Mã HP, Phòng */}
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-6 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Tên môn học <span className="text-destructive">*</span>
                              </label>
                              <input
                                value={row.name}
                                placeholder="Nhập tên môn học"
                                onChange={(e) => updateImageRow(index, 'name', e.target.value)}
                                className={cn(
                                  'h-9 w-full rounded-lg border bg-background px-2.5 text-sm font-medium',
                                  !row.name.trim() && 'border-amber-500 ring-1 ring-amber-500/30'
                                )}
                              />
                            </div>

                            <div className="sm:col-span-4 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Mã học phần
                              </label>
                              <input
                                value={row.courseCode}
                                placeholder="VD: IT1.222.3"
                                onChange={(e) => updateImageRow(index, 'courseCode', e.target.value)}
                                className="h-9 w-full rounded-lg border bg-background px-2.5 text-xs font-mono"
                              />
                            </div>

                            <div className="sm:col-span-2 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Phòng học
                              </label>
                              <input
                                value={row.room}
                                placeholder="VD: 605-A2"
                                onChange={(e) => updateImageRow(index, 'room', e.target.value)}
                                className="h-9 w-full rounded-lg border bg-background px-2.5 text-xs font-medium"
                              />
                            </div>
                          </div>

                          {/* Row 2: Thứ, Ca học, Giờ bắt đầu, Giờ kết thúc */}
                          <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-3 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Thứ <span className="text-destructive">*</span>
                              </label>
                              <select
                                value={row.dayOfWeek}
                                onChange={(e) => updateImageRow(index, 'dayOfWeek', e.target.value)}
                                className={cn(
                                  'h-9 w-full rounded-lg border bg-background px-2.5 text-xs font-medium',
                                  row.dayOfWeek < 0 && 'border-amber-500 ring-1 ring-amber-500/30'
                                )}
                              >
                                {DAY_OF_WEEK_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="sm:col-span-3 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Ca học
                              </label>
                              <select
                                aria-label="Ca học"
                                value={row.ca}
                                onChange={(e) => updateImageRow(index, 'ca', e.target.value)}
                                className={cn(
                                  'h-9 w-full rounded-lg border bg-background px-2.5 text-xs font-medium',
                                  row.ca > 0 && 'border-primary/40 text-primary'
                                )}
                              >
                                <option value={0}>Tùy chỉnh giờ</option>
                                {[1, 2, 3, 4, 5].map((c) => (
                                  <option key={c} value={c}>
                                    {c === 5 ? 'Ca 5 (Tối)' : `Ca ${c}`}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="sm:col-span-3 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Giờ bắt đầu <span className="text-destructive">*</span>
                              </label>
                              <input
                                type="time"
                                aria-label="Giờ bắt đầu"
                                value={row.startTime}
                                onChange={(e) => updateImageRow(index, 'startTime', e.target.value)}
                                className={cn(
                                  'h-9 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums',
                                  !isValidTime24(row.startTime) &&
                                    'border-amber-500 ring-1 ring-amber-500/30'
                                )}
                              />
                            </div>

                            <div className="sm:col-span-3 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Giờ kết thúc <span className="text-destructive">*</span>
                              </label>
                              <input
                                type="time"
                                aria-label="Giờ kết thúc"
                                value={row.endTime}
                                onChange={(e) => updateImageRow(index, 'endTime', e.target.value)}
                                className={cn(
                                  'h-9 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums',
                                  !isValidTime24(row.endTime) &&
                                    'border-amber-500 ring-1 ring-amber-500/30'
                                )}
                              />
                            </div>
                          </div>

                          {/* Row 3: Tuần học & Ngày bắt đầu / kết thúc (đồng bộ 2 chiều) */}
                          <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 pt-1 border-t border-dashed border-border/60">
                            <div className="sm:col-span-2 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Tuần BĐ (1–53)
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={53}
                                placeholder="VD: 1"
                                aria-label="Tuần bắt đầu"
                                value={row.firstWeek > 0 ? row.firstWeek : ''}
                                onChange={(e) => updateImageRow(index, 'firstWeek', e.target.value)}
                                className="h-9 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums"
                              />
                            </div>

                            <div className="sm:col-span-2 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Tuần KT (1–53)
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={53}
                                placeholder="VD: 15"
                                aria-label="Tuần kết thúc"
                                value={row.lastWeek > 0 ? row.lastWeek : ''}
                                onChange={(e) => updateImageRow(index, 'lastWeek', e.target.value)}
                                className="h-9 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums"
                              />
                            </div>

                            <div className="sm:col-span-4 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Ngày bắt đầu
                              </label>
                              <input
                                type="date"
                                aria-label="Ngày bắt đầu"
                                value={row.startDate}
                                onChange={(e) => updateImageRow(index, 'startDate', e.target.value)}
                                className="h-9 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums"
                              />
                            </div>

                            <div className="sm:col-span-4 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Ngày kết thúc
                              </label>
                              <input
                                type="date"
                                aria-label="Ngày kết thúc"
                                value={row.endDate}
                                min={row.startDate || undefined}
                                onChange={(e) => updateImageRow(index, 'endDate', e.target.value)}
                                className="h-9 w-full rounded-lg border bg-background px-2.5 text-xs tabular-nums"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <Button
                    disabled={importBusy || invalidCount > 0}
                    onClick={saveImageRows}
                    className="w-full gap-2"
                  >
                    {importBusy ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" />
                        Đang lưu vào thời khóa biểu...
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-4 w-4" />
                        Xác nhận &amp; Lưu {imageRows.length} học phần
                      </>
                    )}
                  </Button>
                </div>
              )}
            </div>
          )}

          {importModalTab === 'excel' && (
            <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold">Nhập từ tệp Excel (.xlsx, .xls) hoặc CSV</p>
                <p className="text-xs text-muted-foreground">
                  Tải lên tệp bảng tính chứa danh sách môn học và lịch học để tạo hàng loạt.
                </p>
              </div>
              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                aria-label="Chọn tệp Excel hoặc CSV"
                className="block w-full text-xs sm:text-sm file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-secondary-foreground"
                onChange={(event) => {
                  setImportFile(event.target.files?.[0] || null);
                  setImportResult('');
                }}
              />
              <div className="rounded-lg border bg-background p-2.5 text-xs text-muted-foreground space-y-1">
                <p>
                  <span className="font-semibold text-foreground">Cột bắt buộc:</span> Tên môn học, Mã học phần, Thứ, Giờ bắt đầu, Giờ kết thúc.
                </p>
                <p>
                  <span className="font-semibold text-foreground">Tùy chọn:</span> Phòng học, Từ ngày, Đến ngày, Loại tuần.
                </p>
              </div>
              <Button
                disabled={!importFile || importBusy}
                onClick={handleExcelImport}
                className="w-full"
              >
                {importBusy ? 'Đang nhập...' : 'Xác nhận nhập tệp'}
              </Button>
            </div>
          )}

          {importModalTab === 'manual' && (
            <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold">Thêm buổi học thủ công / Học bù</p>
                <p className="text-xs text-muted-foreground">
                  Thêm nhanh một buổi học mới, buổi học bù hoặc đổi lịch cho môn học đã có.
                </p>
              </div>
              <Button
                type="button"
                className="w-full gap-2"
                onClick={() => {
                  onOpenChange(false);
                  onOpenManual();
                }}
              >
                <CalendarPlus className="h-4 w-4" />
                Mở biểu mẫu thêm buổi học
              </Button>
            </div>
          )}

          {importResult && (
            <p
              role="status"
              className="rounded-lg border bg-emerald-50 dark:bg-emerald-950/30 p-2.5 text-xs sm:text-sm whitespace-pre-wrap text-emerald-900 dark:text-emerald-200"
            >
              {importResult}
            </p>
          )}
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
