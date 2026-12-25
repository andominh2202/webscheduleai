export type AllowedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_HEADER = [0xff, 0xd8, 0xff];
const RIFF_HEADER = [0x52, 0x49, 0x46, 0x46]; // "RIFF"
const WEBP_HEADER = [0x57, 0x45, 0x42, 0x50]; // "WEBP"

function matchesBytes(bytes: Uint8Array, expected: number[], offset = 0): boolean {
  if (bytes.length < offset + expected.length) return false;
  for (let i = 0; i < expected.length; i += 1) {
    if (bytes[offset + i] !== expected[i]) return false;
  }
  return true;
}

export function detectImageMime(bytes: Uint8Array): AllowedImageMime | null {
  if (matchesBytes(bytes, PNG_HEADER, 0)) {
    return 'image/png';
  }
  if (matchesBytes(bytes, JPEG_HEADER, 0)) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    matchesBytes(bytes, RIFF_HEADER, 0) &&
    matchesBytes(bytes, WEBP_HEADER, 8)
  ) {
    return 'image/webp';
  }
  return null;
}
