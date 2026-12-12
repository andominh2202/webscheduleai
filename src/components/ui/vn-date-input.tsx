'use client';

import { useEffect, useRef, useState } from 'react';
import { Calendar as CalendarIcon } from 'lucide-react';
import { isValidIsoDate, parseDateToIso } from '@/lib/date-time-validation';
import { cn } from '@/lib/utils';

export interface VnDateInputProps {
  id?: string;
  value: string; // ISO YYYY-MM-DD or ''
  onChange: (isoDate: string) => void;
  min?: string; // ISO YYYY-MM-DD
  max?: string; // ISO YYYY-MM-DD
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}

export function isoToVnDisplay(iso?: string | null): string {
  if (!iso || !isValidIsoDate(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Ô nhập ngày luôn hiển thị và nhập theo định dạng Việt Nam dd/mm/yyyy
 * (không phụ thuộc ngôn ngữ trình duyệt), kèm nút mở lịch chọn nhanh.
 */
export function VnDateInput({
  id,
  value,
  onChange,
  min,
  max,
  placeholder = 'dd/mm/yyyy',
  required,
  disabled,
  className,
  'aria-label': ariaLabel,
}: VnDateInputProps) {
  const [text, setText] = useState<string>(() => isoToVnDisplay(value));
  const nativePickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setText(isoToVnDisplay(value));
  }, [value]);

  const handleTextChange = (raw: string) => {
    setText(raw);
    const trimmed = raw.trim();
    if (!trimmed) {
      onChange('');
      return;
    }
    if (/^\d{1,2}[/\-.]\d{1,2}[/\-.]\d{4}$/.test(trimmed) || /^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const iso = parseDateToIso(trimmed);
      if (iso) {
        onChange(iso);
      }
    }
  };

  const handleBlur = () => {
    const trimmed = text.trim();
    if (!trimmed) {
      onChange('');
      setText('');
      return;
    }
    const iso = parseDateToIso(trimmed);
    if (iso) {
      onChange(iso);
      setText(isoToVnDisplay(iso));
    } else {
      // Khôi phục lại giá trị hợp lệ gần nhất
      setText(isoToVnDisplay(value));
    }
  };

  const openPicker = () => {
    if (disabled) return;
    const el = nativePickerRef.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === 'function') {
        el.showPicker();
      } else {
        el.focus();
        el.click();
      }
    } catch {
      el.focus();
      el.click();
    }
  };

  return (
    <div className={cn('relative flex items-center', className)}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        value={text}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={handleBlur}
        className={cn(
          'h-9 w-full rounded-lg border border-input bg-background pl-2.5 pr-8 text-xs tabular-nums ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50'
        )}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        onClick={openPicker}
        title="Chọn trên lịch"
        aria-label="Mở lịch chọn ngày"
        className="absolute right-1.5 inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none"
      >
        <CalendarIcon className="h-3.5 w-3.5" />
      </button>
      <input
        ref={nativePickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={isValidIsoDate(value) ? value : ''}
        min={min}
        max={max}
        onChange={(e) => {
          if (e.target.value) {
            onChange(e.target.value);
            setText(isoToVnDisplay(e.target.value));
          }
        }}
        className="sr-only"
      />
    </div>
  );
}
