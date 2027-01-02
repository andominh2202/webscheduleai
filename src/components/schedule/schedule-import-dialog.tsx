'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Papa from 'papaparse';
import {
  AlertCircle,
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  ClipboardPaste,
  Download,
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
  Upload,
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
import { VnDateInput } from '@/components/ui/vn-date-input';
import { toast } from '@/components/ui/toast';
import { cn, getDayName } from '@/lib/utils';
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
  parseImportedDate,
  parseImportedDay,
  parseImportedTime,
  parseWeekType,
  type ScheduleWeekType,
} from '@/lib/schedule-import';
import { optimizeOcrImageFile, postOcrImageRequest } from '@/lib/ocr-client';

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
  weekType: ScheduleWeekType;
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

interface SpreadsheetPreviewRow {
  rowNumber: number;
  name: string;
  courseCode: string;
  dayLabel: string;
  timeLabel: string;
  room: string;
  error: string | null;
}

const REQUIRED_SPREADSHEET_FIELD_GROUPS: Array<{ label: string; aliases: string[] }> = [
  { label: 'Tên môn học', aliases: ['Tên môn học', 'Ten mon hoc', 'name', 'CourseName'] },
  { label: 'Mã học phần', aliases: ['Mã học phần', 'Ma hoc phan', 'courseCode', 'Code'] },
  { label: 'Thứ', aliases: ['Thứ', 'Thu', 'dayOfWeek', 'Tên thứ'] },
  { label: 'Giờ bắt đầu', aliases: ['Giờ bắt đầu', 'Gio bat dau', 'startTime'] },
  { label: 'Giờ kết thúc', aliases: ['Giờ kết thúc', 'Gio ket thuc', 'endTime'] },
];

function getSpreadsheetCell(row: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const val = row[k];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function formatPreviewExcelCell(value: unknown): unknown {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getUTCFullYear();
    const month = String(value.getUTCMonth() + 1).padStart(2, '0');
    const day = String(value.getUTCDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return value;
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
  const [parsingSpreadsheet, setParsingSpreadsheet] = useState(false);
  const [spreadsheetError, setSpreadsheetError] = useState<string>('');
  const [missingHeaders, setMissingHeaders] = useState<string[]>([]);
  const [spreadsheetPreview, setSpreadsheetPreview] = useState<SpreadsheetPreviewRow[]>([]);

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
  const ocrAbortRef = useRef<AbortController | null>(null);
  const ocrRequestIdRef = useRef(0);

  useEffect(() => {
    selectedImagesRef.current = selectedImages;
  }, [selectedImages]);

  useEffect(() => {
    if (!open && ocrAbortRef.current) {
      ocrAbortRef.current.abort();
      ocrAbortRef.current = null;
      setImageBusy(false);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      ocrAbortRef.current?.abort();
      ocrAbortRef.current = null;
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

  const handleCancelOcr = useCallback(() => {
    if (ocrAbortRef.current) {
      ocrAbortRef.current.abort();
      ocrAbortRef.current = null;
    }
    ocrRequestIdRef.current += 1;
    setImageBusy(false);
    toast.info('Đã hủy lượt quét OCR. Ảnh đã chọn vẫn được giữ nguyên.');
  }, []);

  const handleImageRecognize = useCallback(
    async (filesToScan?: File[]) => {
      const files = filesToScan ?? selectedImagesRef.current.map((img) => img.file);
      if (files.length === 0) {
        toast.error('Vui lòng chọn hoặc dán ít nhất 1 ảnh thời khóa biểu.');
        return;
      }

      if (ocrAbortRef.current) {
        ocrAbortRef.current.abort();
      }
      const controller = new AbortController();
      ocrAbortRef.current = controller;
      const requestId = ++ocrRequestIdRef.current;

      setImageBusy(true);
      setOcrError('');
      setImportResult('');
      setImageRows([]);
      setShowImagePreview(true);

      try {
        const optimizedFiles = await Promise.all(
          files.map((file) => optimizeOcrImageFile(file))
        );
        if (requestId !== ocrRequestIdRef.current || controller.signal.aborted) return;

        const formData = new FormData();
        for (const file of optimizedFiles) {
          formData.append('files', file);
        }
        formData.append('mode', 'schedule');

        const result = await postOcrImageRequest('/api/import/image', formData, {
          externalSignal: controller.signal,
        });

        if (requestId !== ocrRequestIdRef.current) return;

        if (!result.ok) {
          if (result.aborted) return;
          throw new Error(result.error);
        }

        const rawRows = Array.isArray(result.data.rows)
          ? (result.data.rows as RecognizedImageRow[])
          : [];

        const nextRows: RecognizedImageRow[] = rawRows.map(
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
              weekType: parseWeekType(withPeriod.weekType),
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
        if (requestId !== ocrRequestIdRef.current) return;
        const msg = error instanceof Error ? error.message : 'Nhận diện ảnh thất bại';
        setOcrError(msg);
        toast.error(msg);
      } finally {
        if (ocrAbortRef.current === controller) {
          ocrAbortRef.current = null;
        }
        if (requestId === ocrRequestIdRef.current) {
          setImageBusy(false);
        }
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
        if (key === 'weekType') {
          return { ...row, weekType: parseWeekType(value), confirmed: false };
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
          weekType: row.weekType || 'all',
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

  const handleDownloadSampleCsv = () => {
    const csvContent =
      '\uFEFF' +
      [
        'Tên môn học,Mã học phần,Giảng viên,Số tín chỉ,Thứ,Giờ bắt đầu,Giờ kết thúc,Tiết bắt đầu,Số tiết,Phòng học,Địa điểm,Từ ngày,Đến ngày,Loại tuần',
        'Lập trình Web nâng cao,IT4409,TS. Trần Minh Tuấn,3,Thứ 2,07:30,09:30,1,2,B1-302,Cơ sở 1,,,all',
        'Trí tuệ nhân tạo,IT3160,PGS. Lê Thị Lan,3,Thứ 4,13:30,16:00,6,3,D3-201,Cơ sở 1,,,odd',
      ].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'mau-thoikhoabieu.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success('Đã tải tệp mẫu mau-thoikhoabieu.csv');
  };

  const clearSpreadsheetSelection = () => {
    setImportFile(null);
    setImportResult('');
    setSpreadsheetError('');
    setMissingHeaders([]);
    setSpreadsheetPreview([]);
    if (excelInputRef.current) excelInputRef.current.value = '';
  };

  const handleSelectSpreadsheet = async (file: File | null) => {
    setImportResult('');
    setSpreadsheetError('');
    setMissingHeaders([]);
    setSpreadsheetPreview([]);
    if (!file) {
      setImportFile(null);
      return;
    }

    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.xls')) {
      setImportFile(null);
      setSpreadsheetError(
        'Định dạng .xls cũ không còn được hỗ trợ vì lý do bảo mật. Vui lòng lưu tệp thành .xlsx hoặc .csv rồi chọn lại.'
      );
      return;
    }
    if (!lowerName.endsWith('.csv') && !lowerName.endsWith('.xlsx')) {
      setImportFile(null);
      setSpreadsheetError('Chỉ hỗ trợ tệp bảng tính .xlsx hoặc .csv.');
      return;
    }
    if (file.size === 0 || file.size > 5 * 1024 * 1024) {
      setImportFile(null);
      setSpreadsheetError('Tệp rỗng hoặc vượt quá giới hạn 5 MB.');
      return;
    }

    setImportFile(file);
    setParsingSpreadsheet(true);

    try {
      let headers: string[] = [];
      let rawRows: Array<Record<string, unknown>> = [];

      if (lowerName.endsWith('.csv')) {
        const text = (await file.text()).replace(/^\uFEFF/, '');
        const parsed = Papa.parse<Record<string, unknown>>(text, {
          header: true,
          skipEmptyLines: true,
          transformHeader: (h) => h.replace(/^\uFEFF/, '').trim(),
        });
        headers = (parsed.meta.fields || []).map((h) => h.trim()).filter(Boolean);
        rawRows = parsed.data;
      } else {
        const { readSheet } = await import('read-excel-file/browser');
        const matrix = await readSheet(file);
        if (matrix.length > 0) {
          headers = matrix[0].map((c) => String(c ?? '').trim()).filter(Boolean);
          const rawHeaderRow = matrix[0].map((c) => String(c ?? '').trim());
          rawRows = matrix
            .slice(1)
            .filter((row) =>
              row.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '')
            )
            .map((row) => {
              const rec: Record<string, unknown> = {};
              for (let i = 0; i < rawHeaderRow.length; i += 1) {
                if (rawHeaderRow[i]) rec[rawHeaderRow[i]] = formatPreviewExcelCell(row[i]);
              }
              return rec;
            });
        }
      }

      const headerSet = new Set(headers);
      const missing = REQUIRED_SPREADSHEET_FIELD_GROUPS.filter(
        (group) => !group.aliases.some((alias) => headerSet.has(alias))
      ).map((group) => group.label);

      setMissingHeaders(missing);

      if (rawRows.length === 0) {
        setSpreadsheetError('Tệp không có dòng dữ liệu nào để xem trước.');
        return;
      }

      const preview: SpreadsheetPreviewRow[] = rawRows.map((row, idx) => {
        const rowNumber = idx + 2;
        const name = getSpreadsheetCell(row, ['Tên môn học', 'Ten mon hoc', 'name', 'CourseName']);
        const courseCode = getSpreadsheetCell(row, ['Mã học phần', 'Ma hoc phan', 'courseCode', 'Code']);
        const dayRaw = getSpreadsheetCell(row, ['Thứ', 'Thu', 'dayOfWeek', 'Tên thứ']);
        const day = parseImportedDay(dayRaw);
        const startTime = parseImportedTime(
          getSpreadsheetCell(row, ['Giờ bắt đầu', 'Gio bat dau', 'startTime'])
        );
        const endTime = parseImportedTime(
          getSpreadsheetCell(row, ['Giờ kết thúc', 'Gio ket thuc', 'endTime'])
        );
        const startRaw = getSpreadsheetCell(row, ['Từ ngày', 'Tu ngay', 'startDate']);
        const endRaw = getSpreadsheetCell(row, ['Đến ngày', 'Den ngay', 'endDate']);
        const from = startRaw ? parseImportedDate(startRaw) : null;
        const to = endRaw ? parseImportedDate(endRaw) : null;
        const room = getSpreadsheetCell(row, ['Phòng học', 'Phong hoc', 'room']);

        let error: string | null = null;
        if (!name) error = 'Thiếu tên môn học';
        else if (!courseCode) error = 'Thiếu mã học phần';
        else if (day === null) error = `Thứ không hợp lệ (${dayRaw || 'trống'})`;
        else if (!startTime || !endTime || startTime >= endTime) {
          error = 'Giờ học không hợp lệ (HH:mm, kết thúc > bắt đầu)';
        } else if ((startRaw && !from) || (endRaw && !to) || (from && to && from > to)) {
          error = 'Khoảng ngày không hợp lệ (DD/MM/YYYY)';
        }

        return {
          rowNumber,
          name: name || '—',
          courseCode: courseCode || '—',
          dayLabel: day !== null ? getDayName(day) : dayRaw || '—',
          timeLabel: startTime && endTime ? `${startTime}–${endTime}` : '—',
          room: room || '—',
          error,
        };
      });

      setSpreadsheetPreview(preview);
    } catch {
      setSpreadsheetError('Không thể đọc tệp Excel/CSV. Hãy kiểm tra lại định dạng và bảng mã UTF-8.');
    } finally {
      setParsingSpreadsheet(false);
    }
  };

  const spreadsheetInvalidCount = useMemo(
    () => spreadsheetPreview.filter((row) => Boolean(row.error)).length,
    [spreadsheetPreview]
  );

  const canConfirmSpreadsheetImport =
    Boolean(importFile) &&
    !parsingSpreadsheet &&
    !importBusy &&
    !spreadsheetError &&
    missingHeaders.length === 0 &&
    spreadsheetPreview.length > 0 &&
    spreadsheetInvalidCount === 0;

  const handleExcelImport = async () => {
    if (!importFile || !canConfirmSpreadsheetImport) return;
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
      setSpreadsheetPreview([]);
      setMissingHeaders([]);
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
          'max-h-[94vh] overflow-y-auto w-[calc(100vw-1.5rem)]',
          imageRows.length > 0
            ? 'max-w-[1440px]'
            : importModalTab === 'excel' && spreadsheetPreview.length > 0
              ? 'max-w-4xl'
              : 'max-w-xl'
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
            <TabsTrigger value="ocr" className="gap-1.5 text-xs sm:text-sm transition-colors duration-75">
              <ImageIcon className="h-3.5 w-3.5 shrink-0" />
              <span>Ảnh TKB (OCR)</span>
            </TabsTrigger>
            <TabsTrigger value="excel" className="gap-1.5 text-xs sm:text-sm transition-colors duration-75">
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
              <span>Excel / CSV</span>
            </TabsTrigger>
            <TabsTrigger value="manual" className="gap-1.5 text-xs sm:text-sm transition-colors duration-75">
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
                          <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 rounded-lg bg-background/85 px-4 text-center backdrop-blur-[2px]">
                            <Loader2 className="h-7 w-7 animate-spin text-primary" />
                            <p className="text-xs font-medium text-primary">
                              Đang phân tích &amp; gộp {selectedImages.length} ảnh bằng AI OCR...
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              Quá trình nhận diện thường mất khoảng 10–30 giây tùy độ phức tạp của ảnh.
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs mt-1"
                              onClick={handleCancelOcr}
                            >
                              Hủy quét
                            </Button>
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
              {ocrError && !imageBusy && (
                <div
                  role="alert"
                  className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div className="space-y-1">
                      <p className="font-semibold">Không thể nhận diện ảnh</p>
                      <p>{ocrError}</p>
                      <p className="text-[11px] opacity-90">
                        Ảnh đã chọn vẫn được giữ nguyên. Bạn có thể nhấn thử lại, chụp sát vùng bảng hơn hoặc chuyển sang tab Excel / CSV.
                      </p>
                    </div>
                  </div>
                  {selectedImages.length > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={imageBusy}
                      onClick={() => void handleImageRecognize()}
                      className="h-7 shrink-0 gap-1.5 border-destructive/40 bg-background text-destructive hover:bg-destructive/10 hover:text-destructive self-end sm:self-center"
                    >
                      <RefreshCw className={cn('h-3.5 w-3.5', imageBusy && 'animate-spin')} />
                      <span>Thử lại quét OCR</span>
                    </Button>
                  )}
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
                              weekType: 'all',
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

                          {/* Row 3: Tuần học, Loại tuần & Ngày bắt đầu / kết thúc (đồng bộ 2 chiều) */}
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

                            <div className="col-span-2 sm:col-span-2 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Loại tuần
                              </label>
                              <select
                                aria-label="Loại tuần"
                                value={row.weekType || 'all'}
                                onChange={(e) => updateImageRow(index, 'weekType', e.target.value)}
                                className={cn(
                                  'h-9 w-full rounded-lg border bg-background px-2.5 text-xs font-medium',
                                  row.weekType && row.weekType !== 'all' && 'border-primary/50 text-primary'
                                )}
                              >
                                <option value="all">Tất cả</option>
                                <option value="even">Tuần chẵn</option>
                                <option value="odd">Tuần lẻ</option>
                              </select>
                            </div>

                            <div className="sm:col-span-3 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Ngày bắt đầu (dd/mm/yyyy)
                              </label>
                              <VnDateInput
                                aria-label="Ngày bắt đầu"
                                value={row.startDate}
                                onChange={(iso) => updateImageRow(index, 'startDate', iso)}
                              />
                            </div>

                            <div className="sm:col-span-3 space-y-1">
                              <label className="text-[11px] font-medium text-muted-foreground">
                                Ngày kết thúc (dd/mm/yyyy)
                              </label>
                              <VnDateInput
                                aria-label="Ngày kết thúc"
                                value={row.endDate}
                                min={row.startDate || undefined}
                                onChange={(iso) => updateImageRow(index, 'endDate', iso)}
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
            <div className="space-y-3.5 rounded-xl border bg-muted/20 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <p className="text-sm font-semibold">Nhập từ tệp Excel (.xlsx) hoặc CSV</p>
                  <p className="text-xs text-muted-foreground">
                    Hệ thống tự động xem trước, kiểm tra tên cột &amp; định dạng dữ liệu và ghi nguyên tử vào cơ sở dữ liệu.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDownloadSampleCsv}
                  className="h-8 gap-1.5 text-xs shrink-0 bg-background"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Tải file mẫu CSV</span>
                </Button>
              </div>

              <input
                ref={excelInputRef}
                type="file"
                accept=".xlsx,.csv"
                aria-label="Chọn tệp Excel hoặc CSV"
                className="hidden"
                disabled={importBusy || parsingSpreadsheet}
                onChange={(event) => {
                  const picked = event.target.files?.[0] || null;
                  event.currentTarget.value = '';
                  void handleSelectSpreadsheet(picked);
                }}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-muted-foreground/35 bg-background p-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileSpreadsheet className="h-5 w-5 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    {importFile ? (
                      <>
                        <p className="text-xs sm:text-sm font-medium truncate">
                          {importFile.name}
                        </p>
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                          {(importFile.size / 1024).toFixed(1)} KB
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="text-xs sm:text-sm font-medium text-foreground">
                          Chưa chọn tệp nào
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Hỗ trợ .xlsx và .csv (UTF-8, tối đa 5 MB)
                        </p>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={importBusy || parsingSpreadsheet}
                    onClick={() => excelInputRef.current?.click()}
                    className="h-8 gap-1.5 text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{importFile ? 'Đổi tệp khác' : 'Chọn tệp Excel / CSV'}</span>
                  </Button>
                  {importFile && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={importBusy || parsingSpreadsheet}
                      onClick={clearSpreadsheetSelection}
                      aria-label="Xóa tệp đã chọn"
                      className="h-8 w-8 text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>

              <div className="rounded-lg border bg-background p-2.5 text-xs text-muted-foreground space-y-1">
                <p>
                  <span className="font-semibold text-foreground">Cột bắt buộc:</span> Tên môn học, Mã học phần, Thứ, Giờ bắt đầu, Giờ kết thúc.
                </p>
                <p>
                  <span className="font-semibold text-foreground">Tùy chọn:</span> Giảng viên, Số tín chỉ, Phòng học, Địa điểm, Từ ngày, Đến ngày, Loại tuần.
                </p>
              </div>

              {parsingSpreadsheet && (
                <div className="flex items-center justify-center gap-2 py-3 text-xs text-primary font-medium">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Đang kiểm tra cột và xem trước dữ liệu tệp...</span>
                </div>
              )}

              {spreadsheetError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{spreadsheetError}</span>
                </div>
              )}

              {missingHeaders.length > 0 && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Thiếu cột bắt buộc trong tệp:</p>
                    <p>{missingHeaders.join(', ')}. Hãy tải file mẫu CSV để đối chiếu tên cột.</p>
                  </div>
                </div>
              )}

              {spreadsheetPreview.length > 0 && (
                <div className="space-y-2 rounded-lg border bg-background p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-foreground">
                      Xem trước dữ liệu ({spreadsheetPreview.length} dòng)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant="secondary"
                        className="text-[10px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      >
                        Hợp lệ: {spreadsheetPreview.length - spreadsheetInvalidCount}
                      </Badge>
                      {spreadsheetInvalidCount > 0 && (
                        <Badge variant="destructive" className="text-[10px]">
                          Lỗi: {spreadsheetInvalidCount}
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div
                    tabIndex={0}
                    role="region"
                    aria-label="Bảng xem trước dữ liệu Excel/CSV"
                    className="max-h-60 overflow-auto rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <table className="w-full min-w-[680px] text-left text-xs border-collapse">
                      <thead className="bg-muted/95 backdrop-blur-sm sticky top-0 z-10 text-muted-foreground">
                        <tr>
                          <th className="w-12 px-2.5 py-2 font-semibold whitespace-nowrap">Dòng</th>
                          <th className="min-w-[160px] px-2.5 py-2 font-semibold whitespace-nowrap">Môn học</th>
                          <th className="w-24 px-2.5 py-2 font-semibold whitespace-nowrap">Mã HP</th>
                          <th className="w-24 px-2.5 py-2 font-semibold whitespace-nowrap">Thứ</th>
                          <th className="w-28 px-2.5 py-2 font-semibold whitespace-nowrap">Giờ</th>
                          <th className="min-w-[160px] px-2.5 py-2 font-semibold whitespace-nowrap">Trạng thái</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {spreadsheetPreview.slice(0, 20).map((row) => (
                          <tr
                            key={row.rowNumber}
                            className={cn(row.error && 'bg-destructive/5')}
                          >
                            <td className="px-2.5 py-2 tabular-nums text-muted-foreground whitespace-nowrap">
                              {row.rowNumber}
                            </td>
                            <td
                              title={row.name}
                              className="px-2.5 py-2 font-medium max-w-[220px] truncate"
                            >
                              {row.name}
                            </td>
                            <td className="px-2.5 py-2 font-mono whitespace-nowrap">
                              {row.courseCode}
                            </td>
                            <td className="px-2.5 py-2 whitespace-nowrap">{row.dayLabel}</td>
                            <td className="px-2.5 py-2 tabular-nums whitespace-nowrap">
                              {row.timeLabel}
                            </td>
                            <td className="px-2.5 py-2 min-w-[160px]">
                              {row.error ? (
                                <span className="inline-flex items-start gap-1 text-destructive font-medium leading-snug">
                                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                  <span>{row.error}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                                  Hợp lệ
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {spreadsheetPreview.length > 20 && (
                    <p className="text-[11px] text-muted-foreground">
                      Đang hiển thị 20/{spreadsheetPreview.length} dòng đầu tiên (toàn bộ {spreadsheetPreview.length} dòng đều đã được kiểm tra).
                    </p>
                  )}
                </div>
              )}

              <Button
                disabled={!canConfirmSpreadsheetImport}
                onClick={handleExcelImport}
                className="w-full"
              >
                {importBusy
                  ? 'Đang nhập nguyên tử vào hệ thống...'
                  : spreadsheetPreview.length > 0 && spreadsheetInvalidCount === 0
                    ? `Xác nhận nhập tệp (${spreadsheetPreview.length} dòng)`
                    : 'Xác nhận nhập tệp'}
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
