export interface OcrClientSuccess {
  ok: true;
  status: number;
  data: Record<string, unknown>;
}

export interface OcrClientFailure {
  ok: false;
  status: number;
  aborted: boolean;
  isRateLimited: boolean;
  error: string;
}

export type OcrClientResult = OcrClientSuccess | OcrClientFailure;

export const DEFAULT_OCR_CLIENT_TIMEOUT_MS = 65_000;

export function parseOcrHttpResponse(
  status: number,
  ok: boolean,
  rawText: string,
  retryAfterHeader?: string | null
): OcrClientResult {
  let parsed: Record<string, unknown> | null = null;
  if (rawText.trim()) {
    try {
      const json: unknown = JSON.parse(rawText);
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        parsed = json as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
  }

  const serverError =
    typeof parsed?.error === 'string' && parsed.error.trim()
      ? parsed.error.trim()
      : null;

  if (ok) {
    if (!parsed) {
      return {
        ok: false,
        status,
        aborted: false,
        isRateLimited: false,
        error:
          'Máy chủ trả về phản hồi không đúng định dạng JSON. Ảnh đã chọn vẫn được giữ nguyên — hãy nhấn "Thử lại".',
      };
    }
    return { ok: true, status, data: parsed };
  }

  if (status === 429) {
    const retrySec = Number(retryAfterHeader);
    const waitHint =
      Number.isFinite(retrySec) && retrySec > 0 && retrySec <= 120
        ? ` khoảng ${Math.ceil(retrySec)} giây`
        : ' vài giây';

    return {
      ok: false,
      status: 429,
      aborted: false,
      isRateLimited: true,
      error:
        serverError ||
        `Bạn thao tác quét ảnh quá nhanh. Vui lòng đợi${waitHint} rồi nhấn "Thử lại".`,
    };
  }

  if (status === 401 || status === 403) {
    return {
      ok: false,
      status,
      aborted: false,
      isRateLimited: false,
      error:
        serverError ||
        'Phiên đăng nhập đã hết hạn hoặc bạn không có quyền thực hiện thao tác này. Hãy tải lại trang và đăng nhập lại.',
    };
  }

  if (status === 408 || status === 504) {
    return {
      ok: false,
      status,
      aborted: false,
      isRateLimited: false,
      error:
        serverError ||
        'Quá thời gian xử lý AI OCR. Hãy cắt gọn vùng bảng trong ảnh hoặc nhấn "Thử lại".',
    };
  }

  if (status >= 500) {
    return {
      ok: false,
      status,
      aborted: false,
      isRateLimited: false,
      error:
        serverError ||
        'Máy chủ AI OCR đang bận hoặc tạm gián đoạn. Ảnh đã chọn vẫn được giữ nguyên — hãy nhấn "Thử lại".',
    };
  }

  return {
    ok: false,
    status,
    aborted: false,
    isRateLimited: false,
    error:
      serverError ||
      'Không thể nhận diện ảnh lúc này. Ảnh đã chọn vẫn được giữ nguyên — hãy nhấn "Thử lại".',
  };
}

export async function postOcrImageRequest(
  url: string,
  formData: FormData,
  options?: { timeoutMs?: number; externalSignal?: AbortSignal }
): Promise<OcrClientResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_OCR_CLIENT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (options?.externalSignal) {
    if (options.externalSignal.aborted) {
      return { ok: false, status: 0, aborted: true, isRateLimited: false, error: '' };
    }
    options.externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const res = await fetch(url, {
      method: 'POST',
      body: formData,
      signal: controller.signal,
    });
    const rawText = await res.text();
    return parseOcrHttpResponse(res.status, res.ok, rawText, res.headers.get('retry-after'));
  } catch (err) {
    const isAbort =
      controller.signal.aborted ||
      (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'));

    if (isAbort && !timedOut) {
      return { ok: false, status: 0, aborted: true, isRateLimited: false, error: '' };
    }

    if (timedOut) {
      return {
        ok: false,
        status: 504,
        aborted: false,
        isRateLimited: false,
        error:
          'Quá thời gian chờ phản hồi từ máy chủ AI OCR. Ảnh đã chọn vẫn được giữ nguyên — hãy nhấn "Thử lại".',
      };
    }

    return {
      ok: false,
      status: 0,
      aborted: false,
      isRateLimited: false,
      error:
        'Lỗi kết nối mạng tới máy chủ AI OCR. Vui lòng kiểm tra kết nối rồi nhấn "Thử lại".',
    };
  } finally {
    globalThis.clearTimeout(timer);
    options?.externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
