import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatTime(time: string): string {
  return time;
}

export function formatDate(date: Date | string): string {
  const d = new Date(date);
  return d.toLocaleDateString('vi-VN', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export function formatShortDate(date: Date | string): string {
  const d = new Date(date);
  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

const NAMED_ROOM_PREFIX_RE =
  /^(p\.|phòng\b|hội\s*trường\b|giảng\s*đường\b|lab\b|xưởng\b|sân\b|nhà\b|tòa\b|khu\b|zoom\b|online\b|meet\b)/i;

/**
 * Format a room or venue name without duplicating prefixes like
 * "P.Hội trường A2" or "Phòng Hội trường A2".
 */
export function formatRoomLabel(
  room?: string | null,
  style: 'short' | 'long' = 'short'
): string | null {
  const trimmed = room?.trim();
  if (!trimmed) return null;
  if (NAMED_ROOM_PREFIX_RE.test(trimmed)) {
    return trimmed;
  }
  return style === 'long' ? `Phòng ${trimmed}` : `P.${trimmed}`;
}

export function formatExamRoom(room?: string | null): string | null {
  return formatRoomLabel(room, 'short');
}

export function getDayName(dayOfWeek: number): string {
  const days = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
  return days[dayOfWeek] || '';
}

export function getWeekNumber(date: Date): number {
  const startOfYear = new Date(date.getFullYear(), 0, 1);
  const diff = date.getTime() - startOfYear.getTime();
  const oneWeek = 7 * 24 * 60 * 60 * 1000;
  return Math.ceil(diff / oneWeek);
}

export function isEvenWeek(date: Date): boolean {
  return getWeekNumber(date) % 2 === 0;
}

export const COURSE_COLORS = [
  '#3b82f6', // blue
  '#ef4444', // red
  '#10b981', // emerald
  '#f59e0b', // amber
  '#8b5cf6', // violet
  '#ec4899', // pink
  '#06b6d4', // cyan
  '#f97316', // orange
  '#14b8a6', // teal
  '#6366f1', // indigo
  '#84cc16', // lime
  '#a855f7', // purple
];

export const PRIORITY_LABELS: Record<string, string> = {
  low: 'Thấp',
  medium: 'Trung bình',
  high: 'Cao',
  urgent: 'Khẩn cấp',
};

export const PRIORITY_COLORS: Record<string, string> = {
  low: 'text-green-600 bg-green-100',
  medium: 'text-yellow-600 bg-yellow-100',
  high: 'text-orange-600 bg-orange-100',
  urgent: 'text-red-600 bg-red-100',
};

export const SESSION_STATUS_LABELS: Record<string, string> = {
  upcoming: 'Sắp học',
  completed: 'Đã học',
  cancelled: 'Nghỉ học',
  holiday: 'Nghỉ lễ',
};

export const EXAM_TYPE_LABELS: Record<string, string> = {
  quiz: 'Kiểm tra',
  midterm: 'Giữa kỳ',
  final: 'Cuối kỳ',
  other: 'Khác',
};

export const EXAM_FORMAT_OPTIONS = [
  'Tự luận',
  'Trắc nghiệm',
  'Tự luận + Trắc nghiệm',
  'Vấn đáp',
  'Thực hành trên máy',
  'Bảo vệ đồ án / Tiểu luận',
  'Khác',
];

export interface GradingComponent {
  label: string;
  weight: number;
}

export type GradingSchemeKey = '4-6' | '5-5';

export interface GradingPreset {
  id: string;
  label: string;
  items: readonly GradingComponent[];
}

export interface GradingSchemeOption {
  key: GradingSchemeKey;
  ratioLabel: '4:6' | '5:5';
  description: string;
  processWeight: 40 | 50;
  finalWeight: 60 | 50;
  components: readonly GradingComponent[];
  presets: readonly GradingPreset[];
}

export const GRADING_SCHEMES: Record<GradingSchemeKey, GradingSchemeOption> = {
  '4-6': {
    key: '4-6',
    ratioLabel: '4:6',
    description: '40% Quá trình • 60% Cuối kỳ',
    processWeight: 40,
    finalWeight: 60,
    components: [
      { label: 'Quá trình', weight: 40 },
      { label: 'Cuối kỳ', weight: 60 },
    ],
    presets: [
      {
        id: '10-30',
        label: '10-30',
        items: [
          { label: 'Chuyên cần', weight: 10 },
          { label: 'Kiểm tra / GK', weight: 30 },
        ],
      },
      {
        id: '10-15-15',
        label: '10-15-15',
        items: [
          { label: 'Chuyên cần', weight: 10 },
          { label: 'Bài tập lớn', weight: 15 },
          { label: 'Giữa kỳ', weight: 15 },
        ],
      },
      {
        id: '40',
        label: 'Gộp 40%',
        items: [{ label: 'Quá trình', weight: 40 }],
      },
    ],
  },
  '5-5': {
    key: '5-5',
    ratioLabel: '5:5',
    description: '50% Quá trình • 50% Cuối kỳ',
    processWeight: 50,
    finalWeight: 50,
    components: [
      { label: 'Quá trình', weight: 50 },
      { label: 'Cuối kỳ', weight: 50 },
    ],
    presets: [
      {
        id: '10-40',
        label: '10-40',
        items: [
          { label: 'Chuyên cần', weight: 10 },
          { label: 'Kiểm tra / GK', weight: 40 },
        ],
      },
      {
        id: '10-20-20',
        label: '10-20-20',
        items: [
          { label: 'Chuyên cần', weight: 10 },
          { label: 'Bài tập lớn', weight: 20 },
          { label: 'Giữa kỳ', weight: 20 },
        ],
      },
      {
        id: '50',
        label: 'Gộp 50%',
        items: [{ label: 'Quá trình', weight: 50 }],
      },
    ],
  },
};

export function isFinalExamLabel(label: string): boolean {
  return /cuối\s*kỳ|final|\bck\b/i.test(label.trim());
}

export function parseGradingBreakdown(raw?: string | null): GradingComponent[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  if (trimmed === '4:6' || trimmed === '4-6') {
    return GRADING_SCHEMES['4-6'].components.map((c) => ({ ...c }));
  }
  if (trimmed === '5:5' || trimmed === '5-5') {
    return GRADING_SCHEMES['5-5'].components.map((c) => ({ ...c }));
  }
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((x) => x && typeof x.label === 'string')
        .map((x) => ({ label: String(x.label), weight: Number(x.weight) || 0 }));
    }
  } catch {
    // Fallback ignored for unrecognized plain text
  }
  return [];
}

export function detectGradingScheme(raw?: string | null): GradingSchemeKey | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  if (trimmed === '5:5' || trimmed === '5-5') return '5-5';
  if (trimmed === '4:6' || trimmed === '4-6') return '4-6';

  const grades = parseGradingBreakdown(trimmed);
  if (grades.length === 0) return null;

  if (grades.length === 2 && grades[0].weight === 50 && grades[1].weight === 50) {
    return '5-5';
  }

  const finalComponent =
    grades.find((g) => isFinalExamLabel(g.label)) ?? grades[grades.length - 1];
  if (finalComponent && finalComponent.weight === 50) {
    return '5-5';
  }
  return '4-6';
}

export function extractProcessComponents(
  raw?: string | null,
  fallbackScheme: GradingSchemeKey = '4-6'
): GradingComponent[] {
  const grades = parseGradingBreakdown(raw);
  if (grades.length === 0) {
    return [{ label: 'Quá trình', weight: GRADING_SCHEMES[fallbackScheme].processWeight }];
  }

  let finalIdx = grades.findIndex((g) => isFinalExamLabel(g.label));
  if (finalIdx === -1 && grades.length >= 2) {
    finalIdx = grades.length - 1;
  }

  const processItems = grades
    .filter((_g, idx) => idx !== finalIdx)
    .map((g) => ({
      label: g.label.trim(),
      weight: Math.max(0, Math.round(Number(g.weight) || 0)),
    }));

  if (processItems.length === 0) {
    const scheme = detectGradingScheme(raw) ?? fallbackScheme;
    return [{ label: 'Quá trình', weight: GRADING_SCHEMES[scheme].processWeight }];
  }

  return processItems;
}

export function buildGradingBreakdown(
  scheme: GradingSchemeKey,
  processItems: readonly GradingComponent[]
): GradingComponent[] {
  const validProcess = processItems
    .filter((item) => item.label.trim().length > 0 && item.weight > 0)
    .map((item) => ({
      label: item.label.trim(),
      weight: Math.round(Number(item.weight) || 0),
    }));

  return [
    ...validProcess,
    { label: 'Cuối kỳ', weight: GRADING_SCHEMES[scheme].finalWeight },
  ];
}

export function normalizeAndValidateGradingBreakdown(
  raw?: string | null
): { value: string | null; error?: string } {
  if (!raw || !raw.trim()) return { value: null };

  const scheme = detectGradingScheme(raw);
  if (!scheme) {
    return {
      value: null,
      error: 'Cơ cấu điểm chỉ hỗ trợ tỷ lệ 4:6 hoặc 5:5',
    };
  }

  const schemeOption = GRADING_SCHEMES[scheme];
  const targetProcess = schemeOption.processWeight;
  const finalWeight = schemeOption.finalWeight;

  const extracted = extractProcessComponents(raw, scheme);
  const validProcess = extracted
    .filter((item) => item.label.trim().length > 0 && item.weight > 0)
    .map((item) => ({
      label: item.label.trim(),
      weight: Math.round(Number(item.weight) || 0),
    }));

  if (validProcess.length === 0) {
    return { value: serializeGradingScheme(scheme) };
  }

  const sum = validProcess.reduce((acc, item) => acc + item.weight, 0);
  if (sum !== targetProcess) {
    return {
      value: null,
      error: `Tổng các cột điểm quá trình phải bằng ${targetProcess}% cho cơ cấu ${schemeOption.ratioLabel} (hiện tại ${sum}%)`,
    };
  }

  return {
    value: JSON.stringify([
      ...validProcess,
      { label: 'Cuối kỳ', weight: finalWeight },
    ]),
  };
}

export function serializeGradingScheme(key: GradingSchemeKey): string {
  return JSON.stringify(GRADING_SCHEMES[key].components);
}

export function formatGradingRatio(raw?: string | null): '4:6' | '5:5' | null {
  const scheme = detectGradingScheme(raw);
  return scheme ? GRADING_SCHEMES[scheme].ratioLabel : null;
}

