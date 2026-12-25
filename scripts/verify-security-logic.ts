import assert from 'node:assert/strict';
import writeXlsxFile from 'write-excel-file/node';
import { readSheet } from 'read-excel-file/node';
import {
  getPasswordFingerprint,
  hashPassword,
  verifyPassword,
} from '../src/lib/password';
import { checkRateLimit, resetRateLimit } from '../src/lib/rate-limit';
import { detectImageMime } from '../src/lib/image-validation';
import { getDefaultSemesterName } from '../src/lib/semester-defaults';
import {
  buildGoogleCalendarAddByUrlLink,
  buildKwgtFormula,
  buildWidgetApiUrl,
} from '../src/lib/android-widget';

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
}

async function main() {
  await test('hashPassword / verifyPassword accept valid scrypt and reject wrong & plaintext', async () => {
    const hash = await hashPassword('MatKhauManh123!');
    assert.ok(hash.startsWith('scrypt$'));

    const ok = await verifyPassword('MatKhauManh123!', hash);
    assert.deepEqual(ok, { valid: true, legacy: false });

    const wrong = await verifyPassword('SaiMatKhau', hash);
    assert.deepEqual(wrong, { valid: false, legacy: false });

    const plaintext = await verifyPassword('secret123', 'secret123');
    assert.deepEqual(plaintext, { valid: false, legacy: false });

    const empty = await verifyPassword('', null);
    assert.deepEqual(empty, { valid: false, legacy: false });
  });

  await test('getPasswordFingerprint is deterministic, changes on re-hash, and handles null', async () => {
    const hashA = await hashPassword('PasswordOne1!');
    const hashB = await hashPassword('PasswordOne1!');
    const fpA1 = getPasswordFingerprint(hashA);
    const fpA2 = getPasswordFingerprint(hashA);
    const fpB = getPasswordFingerprint(hashB);

    assert.equal(typeof fpA1, 'string');
    assert.equal(fpA1?.length, 16);
    assert.equal(fpA1, fpA2);
    assert.notEqual(fpA1, fpB);
    assert.equal(getPasswordFingerprint(null), null);
    assert.equal(getPasswordFingerprint(undefined), null);
  });

  await test('checkRateLimit enforces limit and resetRateLimit clears bucket', () => {
    const key = `test:rate-limit:${Date.now()}`;
    resetRateLimit(key);

    assert.equal(checkRateLimit(key, 3, 60_000).allowed, true);
    assert.equal(checkRateLimit(key, 3, 60_000).allowed, true);
    assert.equal(checkRateLimit(key, 3, 60_000).allowed, true);

    const blocked = checkRateLimit(key, 3, 60_000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.remaining, 0);
    assert.ok(blocked.retryAfterSeconds > 0);

    resetRateLimit(key);
    assert.equal(checkRateLimit(key, 3, 60_000).allowed, true);
  });

  await test('detectImageMime validates PNG, JPEG, WebP magic headers and rejects spoofed inputs', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const webp = Buffer.from('RIFF\x24\x00\x00\x00WEBP', 'binary');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const html = Buffer.from('<!doctype html><html><body>hi</body></html>');
    const tiny = Buffer.from([0xff, 0xd8]);

    assert.equal(detectImageMime(png), 'image/png');
    assert.equal(detectImageMime(jpeg), 'image/jpeg');
    assert.equal(detectImageMime(webp), 'image/webp');
    assert.equal(detectImageMime(svg), null);
    assert.equal(detectImageMime(html), null);
    assert.equal(detectImageMime(tiny), null);
    assert.equal(detectImageMime(Buffer.alloc(0)), null);
  });

  await test('getDefaultSemesterName covers all three semester windows in VN timezone', () => {
    assert.equal(getDefaultSemesterName(new Date('2026-09-15T03:00:00Z')), 'Học kỳ 1 - 2026-2027');
    assert.equal(getDefaultSemesterName(new Date('2026-12-31T18:00:00Z')), 'Học kỳ 2 - 2026-2027'); // 2027-01-01 VN time
    assert.equal(getDefaultSemesterName(new Date('2027-03-10T03:00:00Z')), 'Học kỳ 2 - 2026-2027');
    assert.equal(getDefaultSemesterName(new Date('2027-06-20T03:00:00Z')), 'Học kỳ hè - 2026-2027');
    assert.equal(getDefaultSemesterName(new Date('2027-07-31T17:30:00Z')), 'Học kỳ 1 - 2027-2028'); // 2027-08-01 VN time
  });

  await test('Excel round-trip preserves Vietnamese text, numbers, and dates', async () => {
    const sampleDate = new Date(Date.UTC(2026, 8, 7)); // 2026-09-07
    const buffer = await writeXlsxFile(
      [
        ['Tên môn học', 'Mã học phần', 'Số tín chỉ', 'Từ ngày'],
        ['Cấu trúc dữ liệu & Giải thuật', 'IT3011', 3, sampleDate],
      ],
      { sheet: 'ThoiKhoaBieu', dateFormat: 'yyyy-mm-dd' }
    ).toBuffer();

    const rows = await readSheet(buffer);
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], ['Tên môn học', 'Mã học phần', 'Số tín chỉ', 'Từ ngày']);
    assert.equal(rows[1][0], 'Cấu trúc dữ liệu & Giải thuật');
    assert.equal(rows[1][1], 'IT3011');
    assert.equal(rows[1][2], 3);
    assert.ok(rows[1][3] instanceof Date);
    const parsedDate = rows[1][3] as Date;
    assert.equal(parsedDate.getUTCFullYear(), 2026);
    assert.equal(parsedDate.getUTCMonth(), 8);
    assert.equal(parsedDate.getUTCDate(), 7);
  });

  await test('Android widget helpers build valid API URL, Google Calendar URL, and KWGT formula', () => {
    const apiUrl = buildWidgetApiUrl('https://webscheduleai.app/', 'abcdef0123456789');
    assert.equal(apiUrl, 'https://webscheduleai.app/api/widget?token=abcdef0123456789');
    assert.equal(buildWidgetApiUrl('', 'abcdef0123456789'), '');
    assert.equal(buildWidgetApiUrl('https://webscheduleai.app', ''), '');

    assert.equal(
      buildGoogleCalendarAddByUrlLink(),
      'https://calendar.google.com/calendar/u/0/r/settings/addbyurl'
    );

    const kwgt = buildKwgtFormula('https://webscheduleai.app', 'abcdef0123456789');
    assert.ok(kwgt.startsWith('$if(wg("https://webscheduleai.app/api/widget?token=abcdef0123456789"'));
    assert.ok(kwgt.endsWith('$'));
    assert.equal(buildKwgtFormula('https://webscheduleai.app', ''), '');
  });

  console.log(`PASS ${passed} security & Excel round-trip tests`);
}

main().catch((error) => {
  console.error('Security verification failed:', error);
  process.exit(1);
});
