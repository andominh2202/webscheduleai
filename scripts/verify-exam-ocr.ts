import assert from 'node:assert/strict';
import {
  detectSuspiciousCourseName,
  extractJsonArrayFromLlm,
  matchExamCourse,
  parseExamOcrRows,
  parseExamTimeRange,
  type ExamCourseCandidate,
} from '../src/lib/exam-ocr';
import {
  DEFAULT_FREE_VISION_MODELS,
  getOcrCandidateModels,
  isAllowedFreeOcrModel,
} from '../src/lib/openrouter-ocr';
import { formatExamRoom, formatRoomLabel } from '../src/lib/utils';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  [PASS] ${name}`);
}

console.log('Running Vietnamese Exam OCR parser & course matching tests...\n');

test('extractJsonArrayFromLlm handles markdown fences and leading prose', () => {
  const sample = `Kết quả:\n\`\`\`json\n[{"maMon":"IT3080","tenMon":"Mạng máy tính","ngayThi":"25/12/2026"}]\n\`\`\``;
  const arr = extractJsonArrayFromLlm(sample);
  assert.ok(arr && arr.length === 1);
  assert.equal((arr[0] as Record<string, string>).tenMon, 'Mạng máy tính');
});

test('extractJsonArrayFromLlm strips <think> blocks and ignores trailing brackets', () => {
  const withThink = `<think>Kiểm tra [Thứ 2, Ca 1] trước khi xuất JSON</think>\n[{"name":"Mạng máy tính","dayText":"Thứ 2"}]\nLưu ý: [đã lọc hàng tiêu đề]`;
  const arr = extractJsonArrayFromLlm(withThink);
  assert.ok(arr && arr.length === 1);
  assert.equal((arr[0] as Record<string, string>).name, 'Mạng máy tính');
});

test('getOcrCandidateModels includes particle-1:free & openrouter/free and blocks paid models', () => {
  assert.equal(isAllowedFreeOcrModel('particle-ai/particle-1:free'), true);
  assert.equal(isAllowedFreeOcrModel('openrouter/free'), true);
  assert.equal(isAllowedFreeOcrModel('openai/gpt-4o'), false);

  const def = getOcrCandidateModels('', '');
  assert.equal(def.configError, undefined);
  assert.ok(def.models.includes('particle-ai/particle-1:free'));
  assert.ok(def.models.includes('openrouter/free'));
  assert.equal(def.models[0], DEFAULT_FREE_VISION_MODELS[0]);

  const routerPrimary = getOcrCandidateModels('openrouter/free', '');
  assert.equal(routerPrimary.configError, undefined);
  assert.equal(routerPrimary.models[0], 'openrouter/free');

  const paidRejected = getOcrCandidateModels('openai/gpt-4o-mini', '');
  assert.ok(paidRejected.configError);
  assert.equal(paidRejected.models.length, 0);
});

test('formatRoomLabel & formatExamRoom avoid doubling P./Phòng prefixes', () => {
  assert.equal(formatExamRoom('Hội trường A2'), 'Hội trường A2');
  assert.equal(formatRoomLabel('Hội trường A2', 'long'), 'Hội trường A2');
  assert.equal(formatExamRoom('Giảng đường C1'), 'Giảng đường C1');
  assert.equal(formatExamRoom('Lab 302'), 'Lab 302');
  assert.equal(formatExamRoom('P.405'), 'P.405');
  assert.equal(formatExamRoom('Phòng B201'), 'Phòng B201');
  assert.equal(formatExamRoom('A2.301'), 'P.A2.301');
  assert.equal(formatRoomLabel('A2.301', 'long'), 'Phòng A2.301');
  assert.equal(formatExamRoom('   '), null);
  assert.equal(formatExamRoom(null), null);
});

test('parseExamTimeRange handles 7h30-9h00, 07:30–09:00, and Ca 2 (09:35 - 12:00)', () => {
  assert.deepEqual(parseExamTimeRange('', '', '7h30 - 9h00'), {
    startTime: '07:30',
    endTime: '09:00',
  });
  assert.deepEqual(parseExamTimeRange('7:5', '9:30'), {
    startTime: '07:05',
    endTime: '09:30',
  });
  assert.deepEqual(parseExamTimeRange('', '', 'Ca 2 (09:35 - 12:00)'), {
    startTime: '09:35',
    endTime: '12:00',
  });
  assert.deepEqual(parseExamTimeRange('15:00', '13:00'), {
    startTime: '15:00',
    endTime: '',
  });
});

test('parseExamOcrRows parses Vietnamese university exam table payload with diacritics & format', () => {
  const rawTable = [
    {
      maMon: 'CSE703001',
      tenMon: 'Lập trình Web',
      ngayThi: '20/12/2026',
      caThi: 'Ca 1',
      gioThi: '07h30 - 09h00',
      phongThi: 'A2.301',
      diaDiem: 'Cơ sở 1',
      hinhThucThi: 'Thực hành máy tính',
      loaiKyThi: 'Cuối kỳ',
      ghiChu: 'SBD 142',
    },
    {
      maMon: 'CSE702010',
      tenMon: 'Đồ án công nghệ phần mềm',
      ngayThi: '22/12/2026',
      gioBatDau: '13:30',
      gioKetThuc: '15:00',
      phongThi: 'Hội trường B',
      hinhThucThi: 'Vấn đáp',
      loaiKyThi: 'final',
      ghiChu: '',
    },
  ];

  const rows = parseExamOcrRows(rawTable);
  assert.equal(rows.length, 2);

  assert.equal(rows[0].courseCode, 'CSE703001');
  assert.equal(rows[0].courseName, 'Lập trình Web');
  assert.equal(rows[0].date, '2026-12-20');
  assert.equal(rows[0].startTime, '07:30');
  assert.equal(rows[0].endTime, '09:00');
  assert.equal(rows[0].room, 'A2.301');
  assert.equal(rows[0].type, 'final');
  assert.equal(rows[0].needsReview, false);
  assert.ok(rows[0].notes.includes('Thực hành máy tính'));
  assert.ok(rows[0].notes.includes('SBD 142'));

  assert.equal(rows[1].courseName, 'Đồ án công nghệ phần mềm');
  assert.equal(rows[1].date, '2026-12-22');
  assert.equal(rows[1].needsReview, false);
});

test('detectSuspiciousCourseName flags room codes, class codes, dates, and exam formats without erasing OCR text', () => {
  assert.ok(detectSuspiciousCourseName('ORA-01403', '1-1-26(N04)', 'ORA-01403'));
  assert.ok(detectSuspiciousCourseName('1-1-26(N04)', '1-1-26(N04)'));
  assert.ok(detectSuspiciousCourseName('Tự luận'));
  assert.ok(detectSuspiciousCourseName('20/12/2026'));
  assert.ok(detectSuspiciousCourseName('Ca 2'));
  assert.equal(detectSuspiciousCourseName('Phân tích thiết kế yêu cầu', '1-1-26(N04)', 'ORA-01403'), null);

  const [corrupted] = parseExamOcrRows([
    { maMon: 'IT3080', tenMon: 'A2.301', ngayThi: '20/12/2026', phongThi: 'A2.301' },
  ]);
  assert.equal(corrupted.courseName, 'A2.301'); // preserves raw OCR text for manual edit
  assert.equal(corrupted.needsReview, true);
});

test('matchExamCourse separates courses sharing cohort code (1-1-26(N04)) and preserves đ/Đ', () => {
  const dbCourses: ExamCourseCandidate[] = [
    { id: 'c1', name: 'Lập trình Web', courseCode: '1-1-26(N04)' },
    { id: 'c2', name: 'Phân tích thiết kế yêu cầu', courseCode: '1-1-26(N04)' },
    { id: 'c3', name: 'Đồ án công nghệ phần mềm', courseCode: 'CSE401' },
  ];

  const m1 = matchExamCourse({ courseCode: '1-1-26(N04)', courseName: 'Lập trình Web' }, dbCourses);
  assert.equal(m1.courseId, 'c1');
  assert.equal(m1.matchStatus, 'exact');

  const m2 = matchExamCourse(
    { courseCode: '1-1-26(N04)', courseName: 'Phân tích thiết kế yêu cầu' },
    dbCourses
  );
  assert.equal(m2.courseId, 'c2');
  assert.equal(m2.matchStatus, 'exact');

  const m3 = matchExamCourse({ courseCode: '', courseName: 'Do an cong nghe phan mem' }, dbCourses);
  assert.equal(m3.courseId, 'c3');
  assert.equal(m3.matchStatus, 'exact');

  // Shared cohort code with completely different unknown subject MUST NOT attach to c1!
  const mUnknown = matchExamCourse(
    { courseCode: '1-1-26(N04)', courseName: 'Trí tuệ nhân tạo' },
    dbCourses
  );
  assert.equal(mUnknown.courseId, '');
  assert.equal(mUnknown.matchStatus, 'ambiguous');
});

test('matchExamCourse NEVER forces low-confidence match or single-course fallback', () => {
  const singleCourseDb: ExamCourseCandidate[] = [
    { id: 'only1', name: 'Giải tích 1', courseCode: 'MI1111' },
  ];

  // Unrelated course must remain unmatched even if DB has only 1 course
  const res = matchExamCourse({ courseCode: 'IT3080', courseName: 'Mạng máy tính' }, singleCourseDb);
  assert.equal(res.courseId, '');
  assert.equal(res.matchStatus, 'unmatched');

  // Conflicting code vs name must require manual review instead of silent overwrite
  const conflict = matchExamCourse(
    { courseCode: 'MI1111', courseName: 'Lập trình hướng đối tượng' },
    singleCourseDb
  );
  assert.equal(conflict.courseId, '');
  assert.equal(conflict.matchStatus, 'unmatched');
});

console.log(`\nPASS ${passed} exam OCR & course matching tests`);
