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
const OCR_IMAGE_MAX_EDGE = 1600;
const OCR_IMAGE_COMPRESS_THRESHOLD_BYTES = 450 * 1024;
const OCR_IMAGE_JPEG_QUALITY = 0.85;

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không thể giải mã ảnh để tối ưu kích thước'));
    };
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

/**
 * Client-side zero-dependency image optimization via HTML5 Canvas before OCR upload:
 * - Leaves crisp small images (max edge <= 1600px and <= 450 KB) untouched.
 * - Resizes only when the longest edge exceeds 1600px, preserving text legibility.
 * - Compresses large files to JPEG (0.85) on white background and keeps the smaller result.
 * - Falls back silently to the original File on any unsupported browser or error.
 */
export async function optimizeOcrImageFile(
  file: File,
  options?: { maxEdge?: number; compressThresholdBytes?: number; quality?: number }
): Promise<File> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return file;
  }
  if (!file.type.startsWith('image/')) {
    return file;
  }

  const maxEdge = options?.maxEdge ?? OCR_IMAGE_MAX_EDGE;
  const threshold = options?.compressThresholdBytes ?? OCR_IMAGE_COMPRESS_THRESHOLD_BYTES;
  const quality = options?.quality ?? OCR_IMAGE_JPEG_QUALITY;

  let bitmap: ImageBitmap | null = null;
  try {
    let srcWidth = 0;
    let srcHeight = 0;
    let source: CanvasImageSource;

    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      srcWidth = bitmap.width;
      srcHeight = bitmap.height;
      source = bitmap;
    } else {
      const img = await loadImageElement(file);
      srcWidth = img.naturalWidth || img.width;
      srcHeight = img.naturalHeight || img.height;
      source = img;
    }

    if (srcWidth <= 0 || srcHeight <= 0) {
      return file;
    }

    const longestEdge = Math.max(srcWidth, srcHeight);
    const needsResize = longestEdge > maxEdge;
    const isLargeFile = file.size > threshold;

    if (!needsResize && !isLargeFile) {
      return file;
    }

    const scale = needsResize ? maxEdge / longestEdge : 1;
    const targetWidth = Math.max(1, Math.round(srcWidth * scale));
    const targetHeight = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return file;
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, targetWidth, targetHeight);

    const blob = await canvasToBlob(canvas, 'image/jpeg', quality);
    if (!blob || blob.size === 0) {
      return file;
    }

    // Keep the optimized image when resized or strictly smaller than original
    if (!needsResize && blob.size >= file.size) {
      return file;
    }
    if (needsResize && blob.size >= file.size && file.size <= threshold) {
      return file;
    }

    const baseName = (file.name || 'ocr-image').replace(/\.[^.]+$/, '');
    return new File([blob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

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
