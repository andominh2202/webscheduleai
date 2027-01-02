'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarOff,
  Check,
  Edit3,
  Loader2,
  PartyPopper,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { VnDateInput } from '@/components/ui/vn-date-input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/components/ui/toast';
import { toVnDateString } from '@/lib/timezone';
import { cn, formatShortDate } from '@/lib/utils';
import {
  getNationalHolidaysForYear,
  getSuggestedTetBreakForYear,
  HOLIDAY_TYPE_LABELS,
  type HolidayRecord,
  type HolidayType,
  type NationalDayAdjacent,
} from '@/lib/vn-holidays';

interface HolidayManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged?: () => void | Promise<void>;
}

const DEFAULT_FORM = {
  id: '' as string,
  name: '',
  startDate: '',
  endDate: '',
  type: 'TET' as HolidayType,
  isActive: true,
  autoShift: true,
};

export function HolidayManagerDialog({
  open,
  onOpenChange,
  onChanged,
}: HolidayManagerDialogProps) {
  const currentYear = useMemo(() => Number(toVnDateString(new Date()).slice(0, 4)), []);
  const yearOptions = useMemo(
    () => [currentYear - 1, currentYear, currentYear + 1, currentYear + 2],
    [currentYear]
  );

  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [nationalDayAdjacent, setNationalDayAdjacent] = useState<NationalDayAdjacent>('none');
  const [holidays, setHolidays] = useState<HolidayRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingNational, setSyncingNational] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'manage' | 'national'>('manage');
  const [form, setForm] = useState(DEFAULT_FORM);
  const [formErrors, setFormErrors] = useState<{
    name?: string;
    startDate?: string;
    endDate?: string;
  }>({});

  const fetchHolidays = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/holidays?year=${selectedYear}`);
      if (!res.ok) throw new Error('Không thể tải danh sách ngày nghỉ');
      const data = await res.json();
      setHolidays(Array.isArray(data.holidays) ? data.holidays : []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi tải ngày nghỉ');
    } finally {
      setLoading(false);
    }
  }, [selectedYear]);

  useEffect(() => {
    if (open) {
      void fetchHolidays();
    }
  }, [open, fetchHolidays]);

  const nationalTemplates = useMemo(
    () => getNationalHolidaysForYear(selectedYear, { nationalDayAdjacent }),
    [selectedYear, nationalDayAdjacent]
  );

  const tetSuggestion = useMemo(
    () => getSuggestedTetBreakForYear(selectedYear),
    [selectedYear]
  );

  const nationalForYearInDb = useMemo(() => {
    const prefix = `vn-${selectedYear}-`;
    return holidays.filter(
      (h) => h.systemKey?.startsWith(prefix) && h.type === 'NATIONAL'
    );
  }, [holidays, selectedYear]);

  const isNationalEnabledForYear = useMemo(() => {
    return (
      nationalForYearInDb.length >= 4 &&
      nationalForYearInDb.every((h) => h.isActive)
    );
  }, [nationalForYearInDb]);

  const handleSyncNational = async (
    enable: boolean,
    adjacentOverride?: NationalDayAdjacent
  ) => {
    setSyncingNational(true);
    try {
      const res = await fetch('/api/holidays', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sync-national',
          year: selectedYear,
          enable,
          nationalDayAdjacent: adjacentOverride ?? nationalDayAdjacent,
          applyToSchedules: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể đồng bộ ngày lễ Việt Nam');

      toast.success(
        enable
          ? `Đã bật ngày lễ Việt Nam năm ${selectedYear} và đồng bộ ${data.recalculatedSchedules ?? 0} lịch học.`
          : `Đã tắt ngày lễ mặc định năm ${selectedYear} và cập nhật lại lịch học.`
      );
      await fetchHolidays();
      await onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi đồng bộ ngày lễ');
    } finally {
      setSyncingNational(false);
    }
  };

  const handleApplyTetSuggestionToForm = () => {
    setForm({
      id: '',
      name: tetSuggestion.name,
      startDate: tetSuggestion.startDate,
      endDate: tetSuggestion.endDate,
      type: 'TET',
      isActive: true,
      autoShift: true,
    });
    setFormErrors({});
    setActiveTab('manage');
    toast.success(`Đã điền gợi ý ${tetSuggestion.name}. Bạn có thể chỉnh ngày rồi nhấn Lưu.`);
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: { name?: string; startDate?: string; endDate?: string } = {};
    if (!form.name.trim()) {
      nextErrors.name = 'Vui lòng nhập tên kỳ nghỉ.';
    }
    if (!form.startDate) {
      nextErrors.startDate = 'Vui lòng chọn ngày bắt đầu nghỉ.';
    }
    if (!form.endDate) {
      nextErrors.endDate = 'Vui lòng chọn ngày kết thúc nghỉ.';
    } else if (form.startDate && form.endDate < form.startDate) {
      nextErrors.endDate = 'Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.';
    }

    setFormErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast.error(
        nextErrors.name || nextErrors.startDate || nextErrors.endDate || 'Kiểm tra lại thông tin kỳ nghỉ'
      );
      return;
    }

    setSaving(true);
    try {
      const isEditing = Boolean(form.id);
      const url = isEditing ? `/api/holidays/${form.id}` : '/api/holidays';
      const method = isEditing ? 'PATCH' : 'POST';

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name.trim(),
          startDate: form.startDate,
          endDate: form.endDate,
          type: form.type,
          isActive: form.isActive,
          autoShift: form.autoShift,
          applyToSchedules: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể lưu kỳ nghỉ');

      toast.success(
        isEditing
          ? `Đã cập nhật kỳ nghỉ và đồng bộ ${data.recalculatedSchedules ?? 0} lịch học.`
          : `Đã thêm kỳ nghỉ và tự động giãn ${data.recalculatedSchedules ?? 0} lịch học.`
      );
      setForm(DEFAULT_FORM);
      setFormErrors({});
      await fetchHolidays();
      await onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi lưu kỳ nghỉ');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (holiday: HolidayRecord, nextActive: boolean) => {
    setBusyId(holiday.id);
    try {
      const res = await fetch(`/api/holidays/${holiday.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: nextActive, applyToSchedules: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể cập nhật trạng thái');

      toast.success(
        nextActive
          ? `Đã bật "${holiday.name}" và cập nhật lịch học.`
          : `Đã tắt "${holiday.name}" và khôi phục lịch học.`
      );
      await fetchHolidays();
      await onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi cập nhật');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (holiday: HolidayRecord) => {
    setBusyId(holiday.id);
    try {
      const res = await fetch(`/api/holidays/${holiday.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không thể xóa ngày nghỉ');

      toast.success(`Đã xóa "${holiday.name}" và cập nhật lại lịch học.`);
      if (form.id === holiday.id) {
        setForm(DEFAULT_FORM);
      }
      await fetchHolidays();
      await onChanged?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Lỗi xóa ngày nghỉ');
    } finally {
      setBusyId(null);
    }
  };

  const handleStartEdit = (holiday: HolidayRecord) => {
    setForm({
      id: holiday.id,
      name: holiday.name,
      startDate: toVnDateString(holiday.startDate),
      endDate: toVnDateString(holiday.endDate),
      type: (holiday.type as HolidayType) || 'CUSTOM',
      isActive: holiday.isActive,
      autoShift: holiday.autoShift !== false,
    });
    setActiveTab('manage');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <PartyPopper className="w-5 h-5 text-rose-500" />
            <span>Quản lý Ngày nghỉ lễ &amp; Kỳ nghỉ Tết</span>
          </DialogTitle>
          <DialogDescription>
            Cấu hình ngày lễ Việt Nam và kỳ nghỉ Tết của trường. Hệ thống sẽ tự động đánh dấu Nghỉ lễ và giãn lịch học sang các tuần kế tiếp.
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as 'manage' | 'national')}
          className="space-y-4"
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="manage" className="gap-1.5 text-xs sm:text-sm">
              <CalendarOff className="w-4 h-4" />
              <span>Kỳ nghỉ Tết &amp; Danh sách ({holidays.length})</span>
            </TabsTrigger>
            <TabsTrigger value="national" className="gap-1.5 text-xs sm:text-sm">
              <Sparkles className="w-4 h-4" />
              <span>Ngày lễ Việt Nam (Âm/Dương lịch)</span>
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: Custom & Tet Break Form + Saved List */}
          <TabsContent value="manage" className="space-y-4">
            <form
              onSubmit={handleSubmitForm}
              noValidate
              className="rounded-xl border bg-muted/30 p-3.5 sm:p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-sm font-semibold">
                  {form.id ? 'Chỉnh sửa kỳ nghỉ' : 'Thêm kỳ nghỉ Tết / Ngày nghỉ mới'}
                </h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleApplyTetSuggestionToForm}
                  className="h-7 text-xs gap-1"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                  <span>Gợi ý Tết {selectedYear}</span>
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <Label htmlFor="holiday-name" className="text-xs">
                    Tên kỳ nghỉ
                  </Label>
                  <Input
                    id="holiday-name"
                    placeholder="VD: Nghỉ Tết Nguyên Đán 2026, Nghỉ bù..."
                    aria-invalid={Boolean(formErrors.name)}
                    value={form.name}
                    onChange={(e) => {
                      setForm((f) => ({ ...f, name: e.target.value }));
                      if (formErrors.name) setFormErrors((prev) => ({ ...prev, name: undefined }));
                    }}
                  />
                  {formErrors.name && (
                    <p role="alert" className="text-xs text-destructive">
                      {formErrors.name}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="holiday-type" className="text-xs">
                    Phân loại
                  </Label>
                  <Select
                    value={form.type}
                    onValueChange={(v) => setForm((f) => ({ ...f, type: v as HolidayType }))}
                  >
                    <SelectTrigger id="holiday-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="TET">Tết Nguyên Đán</SelectItem>
                      <SelectItem value="NATIONAL">Lễ Quốc gia</SelectItem>
                      <SelectItem value="CUSTOM">Nghỉ tùy chỉnh / Bù</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="holiday-start" className="text-xs">
                    Ngày bắt đầu nghỉ (dd/mm/yyyy)
                  </Label>
                  <VnDateInput
                    id="holiday-start"
                    value={form.startDate}
                    onChange={(iso) => {
                      setForm((f) => ({
                        ...f,
                        startDate: iso,
                        endDate: f.endDate && f.endDate >= iso ? f.endDate : iso,
                      }));
                      setFormErrors((prev) => ({ ...prev, startDate: undefined, endDate: undefined }));
                    }}
                  />
                  {formErrors.startDate && (
                    <p role="alert" className="text-xs text-destructive">
                      {formErrors.startDate}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="holiday-end" className="text-xs">
                    Ngày kết thúc nghỉ (dd/mm/yyyy)
                  </Label>
                  <VnDateInput
                    id="holiday-end"
                    value={form.endDate}
                    min={form.startDate || undefined}
                    onChange={(iso) => {
                      setForm((f) => ({ ...f, endDate: iso }));
                      setFormErrors((prev) => ({ ...prev, endDate: undefined }));
                    }}
                  />
                  {formErrors.endDate && (
                    <p role="alert" className="text-xs text-destructive">
                      {formErrors.endDate}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                <label className="flex items-center gap-2.5 text-xs sm:text-sm cursor-pointer">
                  <Switch
                    checked={form.autoShift}
                    onCheckedChange={(checked) => setForm((f) => ({ ...f, autoShift: checked }))}
                  />
                  <span>
                    <strong>Tự động giãn lịch</strong>{' '}
                    <span className="text-muted-foreground">(dời buổi bị trùng sang tuần kế tiếp)</span>
                  </span>
                </label>

                <div className="flex items-center gap-2">
                  {form.id && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setForm(DEFAULT_FORM)}
                    >
                      Hủy sửa
                    </Button>
                  )}
                  <Button type="submit" size="sm" disabled={saving} className="gap-1.5">
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : form.id ? (
                      <Check className="w-4 h-4" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span>{form.id ? 'Lưu thay đổi' : 'Thêm & Áp dụng'}</span>
                  </Button>
                </div>
              </div>
            </form>

            {/* Saved Holidays List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Danh sách ngày nghỉ đã lưu</h3>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => void fetchHolidays()}
                  disabled={loading}
                >
                  <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
                  <span>Làm mới</span>
                </Button>
              </div>

              {loading && holidays.length === 0 ? (
                <div className="py-8 flex items-center justify-center text-sm text-muted-foreground gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang tải...</span>
                </div>
              ) : holidays.length === 0 ? (
                <div className="rounded-xl border border-dashed p-6 text-center space-y-2">
                  <p className="text-sm text-muted-foreground">
                    Chưa có ngày nghỉ nào được thiết lập.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setActiveTab('national')}
                    className="gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Bật nhanh ngày lễ Việt Nam {selectedYear}</span>
                  </Button>
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {holidays.map((h) => {
                    const startText = formatShortDate(h.startDate);
                    const endText = formatShortDate(h.endDate);
                    const isBusy = busyId === h.id;
                    return (
                      <div
                        key={h.id}
                        className={cn(
                          'flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors',
                          h.isActive ? 'bg-card' : 'bg-muted/40 opacity-70'
                        )}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium text-sm truncate">{h.name}</span>
                            <Badge variant="secondary" className="text-[10px]">
                              {HOLIDAY_TYPE_LABELS[(h.type as HolidayType) || 'CUSTOM'] ?? h.type}
                            </Badge>
                            {h.autoShift !== false && (
                              <Badge
                                variant="outline"
                                className="text-[10px] text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                              >
                                Tự giãn lịch
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {startText === endText ? startText : `${startText} → ${endText}`}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <Switch
                            checked={h.isActive}
                            disabled={isBusy}
                            onCheckedChange={(checked) => void handleToggleActive(h, checked)}
                            aria-label={`Bật hoặc tắt ${h.name}`}
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            disabled={isBusy}
                            onClick={() => handleStartEdit(h)}
                            title="Sửa"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 text-destructive hover:text-destructive"
                            disabled={isBusy}
                            onClick={() => void handleDelete(h)}
                            title="Xóa"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </TabsContent>

          {/* TAB 2: Vietnam Official National Holidays (Solar + Lunar) */}
          <TabsContent value="national" className="space-y-4">
            <div className="rounded-xl border bg-card p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-semibold">
                    Tự động áp dụng ngày lễ chính thức Việt Nam
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Tự động tính Giỗ Tổ Hùng Vương (10/3 Âm lịch) theo múi giờ Việt Nam (UTC+7).
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Select
                    value={String(selectedYear)}
                    onValueChange={(v) => setSelectedYear(Number(v))}
                  >
                    <SelectTrigger className="min-w-[126px] w-auto h-8 text-xs whitespace-nowrap">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {yearOptions.map((y) => (
                        <SelectItem key={y} value={String(y)}>
                          Năm {y}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Switch
                    checked={isNationalEnabledForYear}
                    disabled={syncingNational}
                    onCheckedChange={(checked) => void handleSyncNational(checked)}
                    aria-label="Bật tắt ngày lễ Việt Nam mặc định"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg bg-muted/40 p-3">
                <div className="text-xs">
                  <span className="font-medium">Ngày nghỉ liền kề Quốc Khánh 2/9:</span>
                </div>
                <Select
                  value={nationalDayAdjacent}
                  onValueChange={(v) => {
                    const next = v as NationalDayAdjacent;
                    setNationalDayAdjacent(next);
                    if (isNationalEnabledForYear) {
                      void handleSyncNational(true, next);
                    }
                  }}
                >
                  <SelectTrigger className="w-full sm:w-[200px] h-8 text-xs bg-background">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Chỉ ngày 02/09</SelectItem>
                    <SelectItem value="before">01/09 – 02/09 (liền trước)</SelectItem>
                    <SelectItem value="after">02/09 – 03/09 (liền sau)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                {nationalTemplates.map((tpl) => (
                  <div
                    key={tpl.systemKey}
                    className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm"
                  >
                    <div className="space-y-0.5">
                      <p className="font-medium text-xs sm:text-sm">{tpl.name}</p>
                      {tpl.lunarNote && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-400">
                          {tpl.lunarNote}
                        </p>
                      )}
                    </div>
                    <Badge variant="outline" className="font-mono text-xs shrink-0">
                      {tpl.startDate === tpl.endDate
                        ? formatShortDate(tpl.startDate)
                        : `${formatShortDate(tpl.startDate)} – ${formatShortDate(tpl.endDate)}`}
                    </Badge>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleApplyTetSuggestionToForm}
                  className="gap-1.5 text-xs"
                >
                  <PartyPopper className="w-3.5 h-3.5 text-rose-500" />
                  <span>
                    Gợi ý Tết Nguyên Đán {selectedYear} ({formatShortDate(tetSuggestion.startDate)} –{' '}
                    {formatShortDate(tetSuggestion.endDate)})
                  </span>
                </Button>

                <Button
                  type="button"
                  size="sm"
                  disabled={syncingNational}
                  onClick={() => void handleSyncNational(true)}
                  className="gap-1.5 text-xs"
                >
                  {syncingNational ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>Áp dụng lễ VN {selectedYear}</span>
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
