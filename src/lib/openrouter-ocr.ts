import { extractJsonArrayFromLlm } from '@/lib/exam-ocr';

export const DEFAULT_OCR_MAX_TOKENS = 6000;
export const OCR_ATTEMPT_TIMEOUT_MS = 19_000;
export const OCR_TOTAL_TIMEOUT_MS = 52_000;
export const OCR_RATE_LIMIT_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes
export const OCR_TRANSIENT_COOLDOWN_MS = 3 * 60 * 1000; // 3 minutes
const OCR_MAX_COOLDOWN_MS = 60 * 60 * 1000; // cap Retry-After at 60 minutes

export const DEFAULT_FREE_VISION_MODELS = [
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'openrouter/free',
] as const;

export const DEFAULT_GEMINI_OCR_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
] as const;

export type OcrProvider = 'openrouter' | 'gemini';

export interface OcrModelCandidate {
  provider: OcrProvider;
  model: string;
  key: string;
}

export function isAllowedFreeOcrModel(model: string): boolean {
  return model === 'openrouter/free' || model.endsWith(':free');
}

export function getOcrModelKey(provider: OcrProvider, model: string): string {
  return `${provider}:${model}`;
}

// Singleton in-memory cooldown map persisted across hot-reloads on long-lived PM2 Node servers.
const globalForOcrCooldown = globalThis as unknown as {
  __wsOcrCooldownMap?: Map<string, number>;
};

const ocrCooldownStore: Map<string, number> =
  globalForOcrCooldown.__wsOcrCooldownMap ??
  (globalForOcrCooldown.__wsOcrCooldownMap = new Map<string, number>());

export function clearOcrCooldowns(): void {
  ocrCooldownStore.clear();
}

export function getOcrModelCooldownUntil(key: string, now = Date.now()): number {
  const blockedUntil = ocrCooldownStore.get(key);
  if (blockedUntil === undefined) return 0;
  if (blockedUntil <= now) {
    ocrCooldownStore.delete(key);
    return 0;
  }
  return blockedUntil;
}

export function markOcrModelCooldown(
  key: string,
  durationMs: number,
  now = Date.now()
): number {
  const clamped = Math.max(1_000, Math.min(OCR_MAX_COOLDOWN_MS, Math.round(durationMs)));
  const blockedUntil = now + clamped;
  ocrCooldownStore.set(key, blockedUntil);
  return blockedUntil;
}

export function clearOcrModelCooldown(key: string): void {
  ocrCooldownStore.delete(key);
}

export interface OcrImagePart {
  type: 'image_url';
  image_url: { url: string };
}

export interface OpenRouterOcrSuccess {
  ok: true;
  parsed: unknown[];
  modelUsed: string;
}

export interface OpenRouterOcrFailure {
  ok: false;
  status: number;
  error: string;
}

export type OpenRouterOcrResult = OpenRouterOcrSuccess | OpenRouterOcrFailure;

function dedupeStrings(items: readonly string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (item && !seen.has(item)) {
      seen.add(item);
      unique.push(item);
    }
  }
  return unique;
}

/**
 * Resolve Tier 1 (OpenRouter) free vision candidate models.
 * Priority:
 *  1) `OPENROUTER_OCR_MODELS` (comma-separated explicit free list)
 *  2) Fallback to `OPENROUTER_MODEL` + `OPENROUTER_FALLBACK_MODELS` + `DEFAULT_FREE_VISION_MODELS`
 */
export function getOcrCandidateModels(
  envPrimary = process.env.OPENROUTER_MODEL,
  envFallbacks = process.env.OPENROUTER_FALLBACK_MODELS,
  envOcrModels = process.env.OPENROUTER_OCR_MODELS
): { models: string[]; configError?: string } {
  const configuredList = (envOcrModels || '')
    .split(',')
    .map((m) => m.trim())
    .filter((m) => m.length > 0);

  if (configuredList.length > 0) {
    const disallowed = configuredList.find((m) => !isAllowedFreeOcrModel(m));
    if (disallowed) {
      return {
        models: [],
        configError:
          'Hệ thống OCR hiện chỉ cho phép sử dụng mô hình AI miễn phí (:free hoặc openrouter/free).',
      };
    }
    return { models: dedupeStrings(configuredList) };
  }

  const primary = envPrimary?.trim() || '';
  if (primary && !isAllowedFreeOcrModel(primary)) {
    return {
      models: [],
      configError:
        'Hệ thống OCR hiện chỉ cho phép sử dụng mô hình AI miễn phí (:free hoặc openrouter/free).',
    };
  }

  const parsedFallbacks = (envFallbacks || '')
    .split(',')
    .map((m) => m.trim())
    .filter((m) => m.length > 0 && isAllowedFreeOcrModel(m));

  return {
    models: dedupeStrings([
      ...(primary ? [primary] : []),
      ...parsedFallbacks,
      ...DEFAULT_FREE_VISION_MODELS,
    ]),
  };
}

/**
 * Resolve Tier 2 (Google AI Studio / Gemini API Free Tier) model list.
 * Reads comma-separated `GEMINI_OCR_MODELS`, falling back to `DEFAULT_GEMINI_OCR_MODELS`.
 */
export function getGeminiCandidateModels(
  envGeminiModels = process.env.GEMINI_OCR_MODELS
): string[] {
  const parsed = (envGeminiModels || '')
    .split(',')
    .map((m) => m.trim().replace(/^models\//i, ''))
    .filter((m) => /^[a-zA-Z0-9._-]+$/.test(m));

  if (parsed.length > 0) {
    return dedupeStrings(parsed);
  }
  return [...DEFAULT_GEMINI_OCR_MODELS];
}

export function selectCandidatesWithCooldown(
  candidates: readonly OcrModelCandidate[],
  now = Date.now()
): {
  active: OcrModelCandidate[];
  skipped: Array<{ candidate: OcrModelCandidate; blockedUntil: number }>;
  allCooledDownFallback: boolean;
} {
  const active: OcrModelCandidate[] = [];
  const skipped: Array<{ candidate: OcrModelCandidate; blockedUntil: number }> = [];

  for (const candidate of candidates) {
    const blockedUntil = getOcrModelCooldownUntil(candidate.key, now);
    if (blockedUntil > now) {
      skipped.push({ candidate, blockedUntil });
    } else {
      active.push(candidate);
    }
  }

  if (active.length === 0 && skipped.length > 0) {
    // Safe fallback: never lock out 100%; probe the model whose cooldown expires soonest.
    const sorted = [...skipped].sort((a, b) => a.blockedUntil - b.blockedUntil);
    const earliest = sorted[0];
    return {
      active: [earliest.candidate],
      skipped: sorted.slice(1),
      allCooledDownFallback: true,
    };
  }

  return { active, skipped, allCooledDownFallback: false };
}

function shouldAttachReasoningOff(model: string): boolean {
  return /reasoning|nemotron/i.test(model);
}

function parseRetryAfterHeaderMs(headerValue: string | null, now: number): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.round(seconds * 1000);
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate) && parsedDate > now) {
    return parsedDate - now;
  }

  return null;
}

function parseGoogleRetryDelayMs(errorBody: unknown): number | null {
  if (!errorBody || typeof errorBody !== 'object') return null;
  const details = (errorBody as { error?: { details?: unknown[] } }).error?.details;
  if (!Array.isArray(details)) return null;
  for (const entry of details) {
    if (entry && typeof entry === 'object' && 'retryDelay' in entry) {
      const raw = String((entry as { retryDelay?: unknown }).retryDelay ?? '').trim();
      const match = raw.match(/^(\d+(?:\.\d+)?)s$/i);
      if (match) {
        const sec = Number(match[1]);
        if (Number.isFinite(sec) && sec > 0) return Math.round(sec * 1000);
      }
    }
  }
  return null;
}

function parseDataUrl(url: string): { mimeType: string; data: string } | null {
  const match = url.match(/^data:([^;,]+);base64,([\s\S]+)$/);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

interface SingleModelAttemptResult {
  ok: boolean;
  retryable: boolean;
  providerFailed?: boolean;
  status: number;
  error: string;
  parsed?: unknown[];
  cooldownMs?: number;
  reason?: string;
}

async function callSingleOpenRouterModel(params: {
  apiKey: string;
  model: string;
  prompt: string;
  images: OcrImagePart[];
  maxTokens: number;
  mode: 'schedule' | 'exam';
  timeoutMs: number;
  includeReasoningOff: boolean;
  fetchImpl: typeof fetch;
  now: () => number;
}): Promise<SingleModelAttemptResult> {
  const {
    apiKey,
    model,
    prompt,
    images,
    maxTokens,
    timeoutMs,
    includeReasoningOff,
    fetchImpl,
    now,
  } = params;

  const requestBody: Record<string, unknown> = {
    model,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              prompt +
              ' Không giải thích, không suy luận thành lời. Xuất ngay JSON array hợp lệ.',
          },
          ...images,
        ],
      },
    ],
    temperature: 0,
    max_tokens: maxTokens,
  };

  if (includeReasoningOff) {
    requestBody.reasoning = { effort: 'none' };
  }

  const referer =
    process.env.AUTH_URL?.trim() ||
    process.env.NEXTAUTH_URL?.trim() ||
    'https://webscheduleai.app';

  try {
    const res = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        'HTTP-Referer': referer,
        'X-Title': 'WebScheduleAI',
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const errorBody = (await res.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      const reason = (errorBody?.error?.message || `HTTP ${res.status}`).slice(0, 200);

      if (res.status === 401 || res.status === 403 || res.status === 402) {
        return {
          ok: false,
          retryable: true,
          providerFailed: true,
          status: 503,
          cooldownMs: OCR_RATE_LIMIT_COOLDOWN_MS,
          reason,
          error:
            res.status === 402
              ? 'Dịch vụ nhận diện ảnh AI tạm hết hạn mức. Vui lòng thử lại sau hoặc nhập bằng Excel/CSV.'
              : 'Dịch vụ nhận diện ảnh AI đang gặp lỗi xác thực. Vui lòng thử lại sau hoặc nhập bằng Excel/CSV.',
        };
      }

      // If model rejected `reasoning` parameter with HTTP 400, retry this same model once without it
      if (res.status === 400 && includeReasoningOff && /reasoning/i.test(reason)) {
        return callSingleOpenRouterModel({
          ...params,
          includeReasoningOff: false,
        });
      }

      if (res.status === 429) {
        const retryAfterMs = parseRetryAfterHeaderMs(res.headers.get('retry-after'), now());
        return {
          ok: false,
          retryable: true,
          status: 429,
          cooldownMs: retryAfterMs ?? OCR_RATE_LIMIT_COOLDOWN_MS,
          reason,
          error:
            'Hệ thống AI OCR đang quá tải tạm thời. Vui lòng đợi vài giây rồi nhấn "Thử lại".',
        };
      }

      const isTransient = [408, 500, 502, 503, 504].includes(res.status);
      return {
        ok: false,
        retryable: [400, 404, 408, 500, 502, 503, 504].includes(res.status),
        status: res.status === 408 || res.status === 504 ? 504 : 503,
        cooldownMs:
          res.status === 404
            ? OCR_RATE_LIMIT_COOLDOWN_MS
            : isTransient
              ? OCR_TRANSIENT_COOLDOWN_MS
              : undefined,
        reason,
        error:
          'Máy chủ AI nhận diện ảnh đang bận hoặc tạm gián đoạn. Hãy nhấn "Thử lại" sau vài giây.',
      };
    }

    const result = (await res.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string | Array<{ text?: string }> };
      }>;
      error?: { message?: string };
    };

    const choice = result.choices?.[0];
    const content = choice?.message?.content;
    const rawText =
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((p) => p.text || '').join('')
          : '';

    if (!rawText.trim()) {
      return {
        ok: false,
        retryable: true,
        status: 503,
        reason: `empty completion (${choice?.finish_reason || 'unknown'})`,
        error:
          choice?.finish_reason === 'length'
            ? 'Ảnh có quá nhiều dòng khiến AI bị cắt ngắn kết quả. Hãy cắt ảnh theo từng phần nhỏ rồi thử lại.'
            : 'AI chưa đọc được dữ liệu từ ảnh này. Hãy nhấn "Thử lại" hoặc dùng ảnh rõ nét hơn.',
      };
    }

    const parsed = extractJsonArrayFromLlm(rawText);
    if (!parsed) {
      return {
        ok: false,
        retryable: true,
        status: 503,
        reason: `invalid JSON (${choice?.finish_reason || 'unknown'}, len=${rawText.length})`,
        error:
          choice?.finish_reason === 'length'
            ? 'Dữ liệu bảng trong ảnh quá dài nên bị cắt. Hãy cắt ảnh thành 2 phần nhỏ hơn rồi thử lại.'
            : 'AI chưa trích xuất đúng định dạng bảng từ ảnh. Hãy nhấn "Thử lại" hoặc chụp rõ vùng bảng hơn.',
      };
    }

    return { ok: true, retryable: false, status: 200, error: '', parsed };
  } catch (error) {
    const isTimeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return {
      ok: false,
      retryable: true,
      status: isTimeout ? 504 : 503,
      cooldownMs: OCR_TRANSIENT_COOLDOWN_MS,
      reason: isTimeout
        ? 'timeout'
        : error instanceof Error
          ? error.message.slice(0, 160)
          : String(error).slice(0, 160),
      error: isTimeout
        ? 'Quá thời gian xử lý AI OCR. Hãy cắt gọn vùng bảng hoặc nhấn "Thử lại".'
        : 'Không thể kết nối tới dịch vụ AI OCR. Vui lòng nhấn "Thử lại" sau vài giây.',
    };
  }
}

async function callSingleGeminiModel(params: {
  apiKey: string;
  model: string;
  prompt: string;
  images: OcrImagePart[];
  maxTokens: number;
  timeoutMs: number;
  fetchImpl: typeof fetch;
  now: () => number;
}): Promise<SingleModelAttemptResult> {
  const { apiKey, model, prompt, images, maxTokens, timeoutMs, fetchImpl, now } = params;

  const inlineParts = images
    .map((img) => parseDataUrl(img.image_url.url))
    .filter((p): p is { mimeType: string; data: string } => Boolean(p))
    .map((p) => ({
      inline_data: {
        mime_type: p.mimeType,
        data: p.data,
      },
    }));

  if (inlineParts.length === 0) {
    return {
      ok: false,
      retryable: false,
      status: 400,
      reason: 'no valid base64 image parts',
      error: 'Ảnh tải lên không hợp lệ. Vui lòng chọn ảnh PNG, JPEG hoặc WebP.',
    };
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  const requestBody = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            text:
              prompt +
              ' Không giải thích, không suy luận thành lời. Xuất ngay JSON array hợp lệ.',
          },
          ...inlineParts,
        ],
      },
    ],
    generationConfig: {
      temperature: 0,
      maxOutputTokens: maxTokens,
    },
  };

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      const errorBody = (await res.json().catch(() => null)) as {
        error?: { message?: string; details?: unknown[] };
      } | null;
      const reason = (errorBody?.error?.message || `HTTP ${res.status}`).slice(0, 200);

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          retryable: true,
          providerFailed: true,
          status: 503,
          cooldownMs: OCR_RATE_LIMIT_COOLDOWN_MS,
          reason,
          error:
            'Dịch vụ nhận diện ảnh AI dự phòng đang gặp lỗi xác thực. Vui lòng thử lại sau hoặc nhập bằng Excel/CSV.',
        };
      }

      if (res.status === 429) {
        const retryAfterMs =
          parseRetryAfterHeaderMs(res.headers.get('retry-after'), now()) ??
          parseGoogleRetryDelayMs(errorBody);
        return {
          ok: false,
          retryable: true,
          status: 429,
          cooldownMs: retryAfterMs ?? OCR_RATE_LIMIT_COOLDOWN_MS,
          reason,
          error:
            'Hệ thống AI OCR đang quá tải tạm thời. Vui lòng đợi vài giây rồi nhấn "Thử lại".',
        };
      }

      const isTransient = [408, 500, 502, 503, 504].includes(res.status);
      return {
        ok: false,
        retryable: [400, 404, 408, 500, 502, 503, 504].includes(res.status),
        status: res.status === 408 || res.status === 504 ? 504 : 503,
        cooldownMs:
          res.status === 404
            ? OCR_RATE_LIMIT_COOLDOWN_MS
            : isTransient
              ? OCR_TRANSIENT_COOLDOWN_MS
              : undefined,
        reason,
        error:
          'Máy chủ AI nhận diện ảnh đang bận hoặc tạm gián đoạn. Hãy nhấn "Thử lại" sau vài giây.',
      };
    }

    const result = (await res.json()) as {
      candidates?: Array<{
        finishReason?: string;
        content?: {
          parts?: Array<{ text?: string; thought?: boolean }>;
        };
      }>;
    };

    const candidate = result.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const nonThoughtText = parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text || '')
      .join('');
    const rawText =
      nonThoughtText.trim() ||
      parts
        .filter((p) => typeof p.text === 'string')
        .map((p) => p.text || '')
        .join('');

    if (!rawText.trim()) {
      return {
        ok: false,
        retryable: true,
        status: 503,
        reason: `empty completion (${candidate?.finishReason || 'unknown'})`,
        error:
          candidate?.finishReason === 'MAX_TOKENS'
            ? 'Ảnh có quá nhiều dòng khiến AI bị cắt ngắn kết quả. Hãy cắt ảnh theo từng phần nhỏ rồi thử lại.'
            : 'AI chưa đọc được dữ liệu từ ảnh này. Hãy nhấn "Thử lại" hoặc dùng ảnh rõ nét hơn.',
      };
    }

    const parsed = extractJsonArrayFromLlm(rawText);
    if (!parsed) {
      return {
        ok: false,
        retryable: true,
        status: 503,
        reason: `invalid JSON (${candidate?.finishReason || 'unknown'}, len=${rawText.length})`,
        error:
          candidate?.finishReason === 'MAX_TOKENS'
            ? 'Dữ liệu bảng trong ảnh quá dài nên bị cắt. Hãy cắt ảnh thành 2 phần nhỏ hơn rồi thử lại.'
            : 'AI chưa trích xuất đúng định dạng bảng từ ảnh. Hãy nhấn "Thử lại" hoặc chụp rõ vùng bảng hơn.',
      };
    }

    return { ok: true, retryable: false, status: 200, error: '', parsed };
  } catch (error) {
    const isTimeout =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return {
      ok: false,
      retryable: true,
      status: isTimeout ? 504 : 503,
      cooldownMs: OCR_TRANSIENT_COOLDOWN_MS,
      reason: isTimeout
        ? 'timeout'
        : error instanceof Error
          ? error.message.slice(0, 160)
          : String(error).slice(0, 160),
      error: isTimeout
        ? 'Quá thời gian xử lý AI OCR. Hãy cắt gọn vùng bảng hoặc nhấn "Thử lại".'
        : 'Không thể kết nối tới dịch vụ AI OCR. Vui lòng nhấn "Thử lại" sau vài giây.',
    };
  }
}

export async function callOpenRouterVisionOcr(params: {
  apiKey?: string;
  geminiApiKey?: string;
  prompt: string;
  images: OcrImagePart[];
  maxTokens?: number;
  mode: 'schedule' | 'exam';
  totalTimeoutMs?: number;
  attemptTimeoutMs?: number;
  openRouterModels?: string[];
  geminiModels?: string[];
  fetchImpl?: typeof fetch;
  now?: () => number;
}): Promise<OpenRouterOcrResult> {
  const now = params.now ?? Date.now;
  const fetchImpl = params.fetchImpl ?? fetch;
  const openRouterApiKey = (params.apiKey ?? '').trim();
  const geminiApiKey = (params.geminiApiKey ?? process.env.GEMINI_API_KEY ?? '').trim();

  const allCandidates: OcrModelCandidate[] = [];
  let openRouterConfigError: string | undefined;

  if (openRouterApiKey) {
    if (params.openRouterModels) {
      for (const model of params.openRouterModels) {
        if (isAllowedFreeOcrModel(model)) {
          allCandidates.push({
            provider: 'openrouter',
            model,
            key: getOcrModelKey('openrouter', model),
          });
        }
      }
    } else {
      const { models, configError } = getOcrCandidateModels();
      if (configError) {
        openRouterConfigError = configError;
      } else {
        for (const model of models) {
          allCandidates.push({
            provider: 'openrouter',
            model,
            key: getOcrModelKey('openrouter', model),
          });
        }
      }
    }
  }

  if (geminiApiKey) {
    const geminiList = params.geminiModels ?? getGeminiCandidateModels();
    for (const model of geminiList) {
      allCandidates.push({
        provider: 'gemini',
        model,
        key: getOcrModelKey('gemini', model),
      });
    }
  }

  if (allCandidates.length === 0) {
    return {
      ok: false,
      status: 503,
      error:
        openRouterConfigError ||
        'Dịch vụ nhận diện ảnh AI tạm thời chưa sẵn sàng. Bạn vẫn có thể nhập bằng Excel/CSV hoặc nhập thủ công.',
    };
  }

  const startTs = now();
  const selection = selectCandidatesWithCooldown(allCandidates, startTs);

  if (selection.allCooledDownFallback) {
    console.warn('[OCR] all models in cooldown; probing earliest expiry', {
      mode: params.mode,
      target: selection.active[0]?.key,
      skippedCount: selection.skipped.length,
    });
  } else if (selection.skipped.length > 0) {
    console.info('[OCR] skipping cooled-down models', {
      mode: params.mode,
      skipped: selection.skipped.map((entry) => ({
        target: entry.candidate.key,
        retryInSec: Math.max(1, Math.ceil((entry.blockedUntil - startTs) / 1000)),
      })),
    });
  }

  const maxTokens = params.maxTokens ?? DEFAULT_OCR_MAX_TOKENS;
  const perAttemptCap = params.attemptTimeoutMs ?? OCR_ATTEMPT_TIMEOUT_MS;
  const deadline = startTs + (params.totalTimeoutMs ?? OCR_TOTAL_TIMEOUT_MS);

  let lastFailure: SingleModelAttemptResult = {
    ok: false,
    retryable: false,
    status: 503,
    error: 'Máy chủ AI nhận diện ảnh đang bận. Vui lòng nhấn "Thử lại" sau vài giây.',
  };
  let sawRateLimit = false;
  let sawTimeout = false;
  const failedProviders = new Set<OcrProvider>();

  for (const candidate of selection.active) {
    if (failedProviders.has(candidate.provider)) {
      continue;
    }

    const currentTs = now();
    const remainingMs = deadline - currentTs;
    if (remainingMs < 3_500) {
      sawTimeout = true;
      break;
    }

    const timeoutMs = Math.min(perAttemptCap, remainingMs);
    const attemptStart = now();

    const attempt =
      candidate.provider === 'openrouter'
        ? await callSingleOpenRouterModel({
            apiKey: openRouterApiKey,
            model: candidate.model,
            prompt: params.prompt,
            images: params.images,
            maxTokens,
            mode: params.mode,
            timeoutMs,
            includeReasoningOff: shouldAttachReasoningOff(candidate.model),
            fetchImpl,
            now,
          })
        : await callSingleGeminiModel({
            apiKey: geminiApiKey,
            model: candidate.model,
            prompt: params.prompt,
            images: params.images,
            maxTokens,
            timeoutMs,
            fetchImpl,
            now,
          });

    if (attempt.ok && attempt.parsed) {
      clearOcrModelCooldown(candidate.key);
      console.info('[OCR] success', {
        target: candidate.key,
        mode: params.mode,
        rows: attempt.parsed.length,
        ms: Math.max(0, now() - attemptStart),
      });
      return { ok: true, parsed: attempt.parsed, modelUsed: candidate.key };
    }

    lastFailure = attempt;
    const afterAttemptTs = now();

    if (attempt.cooldownMs && attempt.cooldownMs > 0) {
      markOcrModelCooldown(candidate.key, attempt.cooldownMs, afterAttemptTs);
    }

    console.warn('[OCR] attempt failed', {
      target: candidate.key,
      mode: params.mode,
      status: attempt.status,
      reason: attempt.reason || 'unknown',
      cooldownSec: attempt.cooldownMs ? Math.round(attempt.cooldownMs / 1000) : 0,
    });

    if (attempt.status === 429) sawRateLimit = true;
    if (attempt.status === 504) sawTimeout = true;

    if (attempt.providerFailed) {
      failedProviders.add(candidate.provider);
      // Also put remaining models of the failed provider on cooldown so subsequent requests skip straight to healthy tier
      for (const peer of selection.active) {
        if (peer.provider === candidate.provider && peer.key !== candidate.key) {
          markOcrModelCooldown(peer.key, OCR_RATE_LIMIT_COOLDOWN_MS, afterAttemptTs);
        }
      }
      continue;
    }

    if (!attempt.retryable) {
      return { ok: false, status: attempt.status, error: attempt.error };
    }
  }

  if (sawRateLimit) {
    return {
      ok: false,
      status: 429,
      error:
        'Hệ thống AI OCR miễn phí đang tạm quá tải lượt gọi. Vui lòng đợi vài giây rồi nhấn "Thử lại".',
    };
  }

  if (sawTimeout && lastFailure.status === 504) {
    return {
      ok: false,
      status: 504,
      error:
        'Quá thời gian xử lý AI OCR. Hãy cắt gọn sát vùng bảng trong ảnh hoặc nhấn "Thử lại".',
    };
  }

  return {
    ok: false,
    status: lastFailure.status === 429 || lastFailure.status === 504 ? lastFailure.status : 503,
    error: lastFailure.error,
  };
}
