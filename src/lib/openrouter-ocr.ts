import { extractJsonArrayFromLlm } from '@/lib/exam-ocr';

export const DEFAULT_OCR_MAX_TOKENS = 6000;

export const DEFAULT_FREE_VISION_MODELS = [
  'particle-ai/particle-1:free',
  'google/gemma-4-31b-it:free',
  'google/gemma-4-26b-a4b-it:free',
  'openrouter/free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
] as const;

export function isAllowedFreeOcrModel(model: string): boolean {
  return model === 'openrouter/free' || model.endsWith(':free');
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

export function getOcrCandidateModels(
  envPrimary = process.env.OPENROUTER_MODEL,
  envFallbacks = process.env.OPENROUTER_FALLBACK_MODELS
): { models: string[]; configError?: string } {
  const primary = envPrimary?.trim() || '';
  if (primary && !isAllowedFreeOcrModel(primary)) {
    return {
      models: [],
      configError: 'Hệ thống OCR hiện chỉ cho phép sử dụng mô hình AI miễn phí (:free hoặc openrouter/free).',
    };
  }

  const parsedFallbacks = (envFallbacks || '')
    .split(',')
    .map((m) => m.trim())
    .filter((m) => m.length > 0 && isAllowedFreeOcrModel(m));

  const combined = [
    ...(primary ? [primary] : []),
    ...parsedFallbacks,
    ...DEFAULT_FREE_VISION_MODELS,
  ];

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const model of combined) {
    if (!seen.has(model)) {
      seen.add(model);
      unique.push(model);
    }
  }

  return { models: unique };
}

function shouldAttachReasoningOff(model: string): boolean {
  return /reasoning|nemotron/i.test(model);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface SingleModelAttemptResult {
  ok: boolean;
  retryable: boolean;
  status: number;
  error: string;
  parsed?: unknown[];
  retryAfterMs?: number;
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
}): Promise<SingleModelAttemptResult> {
  const { apiKey, model, prompt, images, maxTokens, mode, timeoutMs, includeReasoningOff } = params;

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
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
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
        error?: {
          message?: string;
          metadata?: { retry_after_seconds?: number; raw?: string };
        };
      } | null;
      const reason = (errorBody?.error?.message || '').slice(0, 300);
      console.error('[OpenRouter OCR] upstream failure', {
        model,
        mode,
        status: res.status,
        reason,
      });

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          retryable: false,
          status: 503,
          error:
            'Dịch vụ nhận diện ảnh AI đang gặp lỗi xác thực. Vui lòng thử lại sau hoặc nhập bằng Excel/CSV.',
        };
      }

      if (res.status === 402) {
        return {
          ok: false,
          retryable: false,
          status: 503,
          error:
            'Dịch vụ nhận diện ảnh AI tạm hết hạn mức. Vui lòng thử lại sau hoặc nhập bằng Excel/CSV.',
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
        const metaRetry = Number(errorBody?.error?.metadata?.retry_after_seconds);
        const headerRetry = Number(res.headers.get('retry-after'));
        const retrySec =
          Number.isFinite(metaRetry) && metaRetry > 0
            ? metaRetry
            : Number.isFinite(headerRetry) && headerRetry > 0
              ? headerRetry
              : 1.5;
        return {
          ok: false,
          retryable: true,
          status: 429,
          retryAfterMs: Math.min(2_500, Math.max(1_200, Math.round(retrySec * 1000))),
          error:
            'Hệ thống AI OCR đang quá tải tạm thời. Vui lòng chờ vài giây rồi nhấn "Thử lại".',
        };
      }

      return {
        ok: false,
        retryable: [400, 404, 408, 500, 502, 503, 504].includes(res.status),
        status: 503,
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
      console.error('[OpenRouter OCR] empty completion', {
        model,
        mode,
        finishReason: choice?.finish_reason,
        upstreamError: result.error?.message,
      });
      return {
        ok: false,
        retryable: true,
        status: 503,
        error:
          choice?.finish_reason === 'length'
            ? 'Ảnh có quá nhiều dòng khiến AI bị cắt ngắn kết quả. Hãy cắt ảnh theo từng phần nhỏ rồi thử lại.'
            : 'AI chưa đọc được dữ liệu từ ảnh này. Hãy nhấn "Thử lại" hoặc dùng ảnh rõ nét hơn.',
      };
    }

    const parsed = extractJsonArrayFromLlm(rawText);
    if (!parsed) {
      console.error('[OpenRouter OCR] invalid completion JSON', {
        model,
        mode,
        finishReason: choice?.finish_reason,
        length: rawText.length,
        preview: rawText.slice(0, 120),
      });
      return {
        ok: false,
        retryable: true,
        status: 503,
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
    console.error('[OpenRouter OCR] request exception', {
      model,
      mode,
      isTimeout,
      message: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      retryable: true,
      status: isTimeout ? 504 : 503,
      error: isTimeout
        ? 'Quá thời gian xử lý AI OCR. Hãy cắt gọn vùng bảng hoặc nhấn "Thử lại".'
        : 'Không thể kết nối tới dịch vụ AI OCR. Vui lòng nhấn "Thử lại" sau vài giây.',
    };
  }
}

export async function callOpenRouterVisionOcr(params: {
  apiKey: string;
  prompt: string;
  images: OcrImagePart[];
  maxTokens?: number;
  mode: 'schedule' | 'exam';
  totalTimeoutMs?: number;
}): Promise<OpenRouterOcrResult> {
  const { models, configError } = getOcrCandidateModels();
  if (configError || models.length === 0) {
    return {
      ok: false,
      status: 503,
      error:
        configError ||
        'Dịch vụ nhận diện ảnh AI tạm thời chưa sẵn sàng. Vui lòng thử lại sau.',
    };
  }

  const maxTokens = params.maxTokens ?? DEFAULT_OCR_MAX_TOKENS;
  const deadline = Date.now() + (params.totalTimeoutMs ?? 52_000);
  let lastFailure: SingleModelAttemptResult = {
    ok: false,
    retryable: false,
    status: 503,
    error: 'Máy chủ AI nhận diện ảnh đang bận. Vui lòng nhấn "Thử lại" sau vài giây.',
  };
  let sawRateLimit = false;
  let sawTimeout = false;
  const rateLimitedModels: string[] = [];
  let maxRetryAfterMs = 1_500;

  for (const model of models) {
    const remainingMs = deadline - Date.now();
    if (remainingMs < 4_000) {
      sawTimeout = true;
      break;
    }

    const attemptTimeoutMs = Math.min(24_000, remainingMs);
    const attempt = await callSingleOpenRouterModel({
      apiKey: params.apiKey,
      model,
      prompt: params.prompt,
      images: params.images,
      maxTokens,
      mode: params.mode,
      timeoutMs: attemptTimeoutMs,
      includeReasoningOff: shouldAttachReasoningOff(model),
    });

    if (attempt.ok && attempt.parsed) {
      return { ok: true, parsed: attempt.parsed, modelUsed: model };
    }

    lastFailure = attempt;
    if (attempt.status === 429) {
      sawRateLimit = true;
      rateLimitedModels.push(model);
      if (attempt.retryAfterMs && attempt.retryAfterMs > maxRetryAfterMs) {
        maxRetryAfterMs = attempt.retryAfterMs;
      }
    }
    if (attempt.status === 504) sawTimeout = true;

    if (!attempt.retryable) {
      return { ok: false, status: attempt.status, error: attempt.error };
    }
  }

  // Round 2: brief backoff retry for upstream 429-limited models (shared free pool bursts)
  if (rateLimitedModels.length > 0 && deadline - Date.now() >= 10_000) {
    await sleep(Math.min(2_500, Math.max(1_200, maxRetryAfterMs)));

    for (const model of rateLimitedModels) {
      const remainingMs = deadline - Date.now();
      if (remainingMs < 5_000) {
        sawTimeout = true;
        break;
      }

      const attempt = await callSingleOpenRouterModel({
        apiKey: params.apiKey,
        model,
        prompt: params.prompt,
        images: params.images,
        maxTokens,
        mode: params.mode,
        timeoutMs: Math.min(20_000, remainingMs),
        includeReasoningOff: shouldAttachReasoningOff(model),
      });

      if (attempt.ok && attempt.parsed) {
        return { ok: true, parsed: attempt.parsed, modelUsed: model };
      }

      lastFailure = attempt;
      if (attempt.status === 504) sawTimeout = true;
      if (!attempt.retryable) {
        return { ok: false, status: attempt.status, error: attempt.error };
      }
    }
  }

  if (sawRateLimit) {
    return {
      ok: false,
      status: 429,
      error:
        'Hệ thống AI OCR miễn phí đang quá tải tạm thời. Vui lòng đợi khoảng vài giây rồi nhấn "Thử lại".',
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
