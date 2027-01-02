import assert from 'node:assert/strict';
import {
  deriveCourseCode,
  detectShiftFromTime,
  getDateRangeFromWeekRange,
  getWeekOfYearFromIsoDate,
  makeCourseMatchKey,
  mergeOcrScheduleRows,
  normalizeCourseMatchName,
  parseImportedDate,
  parseImportedDay,
  parseImportedTime,
  parseOcrDay,
  parseWeekType,
} from '../src/lib/schedule-import';

const cases: Array<[string, unknown, unknown]> = [
  ['ocr: Monday', parseOcrDay('Thứ 2'), 1],
  ['ocr: Monday spelled', parseOcrDay('Thứ Hai'), 1],
  ['ocr: Tuesday', parseOcrDay('Thứ 3'), 2],
  ['ocr: Thursday spelled', parseOcrDay('Thứ Năm'), 4],
  ['ocr: Saturday', parseOcrDay('Thứ 7'), 6],
  ['ocr: Sunday', parseOcrDay('CN'), 0],
  ['ocr: reject numeric', parseOcrDay('3'), null],
  ['import: numeric internal index', parseImportedDay('3'), 3],
  ['import: Sunday numeric', parseImportedDay(0), 0],
  ['import: weekday text', parseImportedDay('Thứ 3'), 2],
  ['import: reject numeric 7', parseImportedDay('7'), null],
  ['import: Sunday', parseImportedDay('CN'), 0],
  ['date: Jan 4', parseImportedDate('04/01/2027'), '2027-01-04'],
  ['date: May 16', parseImportedDate('16/05/2027'), '2027-05-16'],
  ['date: April 4', parseImportedDate('04/04/2027'), '2027-04-04'],
  ['date: ISO', parseImportedDate('2027-01-04'), '2027-01-04'],
  ['date: year end', parseImportedDate('31/12/2026'), '2026-12-31'],
  ['date: new year', parseImportedDate('01/01/2027'), '2027-01-01'],
  ['date: leap year', parseImportedDate('29/02/2028'), '2028-02-29'],
  ['date: non leap year', parseImportedDate('29/02/2027'), null],
  ['date: invalid April', parseImportedDate('31/04/2027'), null],
  ['date: invalid ISO', parseImportedDate('2027-04-31'), null],
  ['date: invalid month', parseImportedDate('01/13/2027'), null],
  ['date: short year', parseImportedDate('04-01-27'), null],
  ['time: normalize hour', parseImportedTime('7:00'), '07:00'],
  ['time: last minute', parseImportedTime('23:59'), '23:59'],
  ['time: invalid hour', parseImportedTime('24:00'), null],
  ['time: invalid minute', parseImportedTime('12:70'), null],
  ['courseKey: normalized diacritics', normalizeCourseMatchName('Đồ án tốt nghiệp '), 'do an tot nghiep'],
  ['courseKey: same code different name stay separate', makeCourseMatchKey('1-1-26(N04)', 'Lập trình Web') !== makeCourseMatchKey('1-1-26(N04)', 'Phân tích thiết kế yêu cầu'), true],
  ['courseKey: same code & name match', makeCourseMatchKey('1-1-26(N04)', 'Lập trình Web') === makeCourseMatchKey('1-1-26(n04)', 'lập trình web '), true],
  ['deriveCourseCode: initials from name', deriveCourseCode('Lập trình Web', 0), 'LTW'],
  ['deriveCourseCode: includes đ -> d', deriveCourseCode('Đồ án 1', 2), 'DA1'],
  ['shift: Ca 1 exact', detectShiftFromTime('07:00', '09:25'), 1],
  ['shift: Ca 2 exact', detectShiftFromTime('09:35', '12:00'), 2],
  ['shift: Ca 2 band (08:35-12:00)', detectShiftFromTime('08:35', '12:00'), 2],
  ['shift: Ca 3 exact', detectShiftFromTime('13:00', '15:25'), 3],
  ['shift: Ca 4 exact', detectShiftFromTime('15:35', '18:00'), 4],
  ['shift: Ca 5 evening exact', detectShiftFromTime('18:15', '21:00'), 5],
  ['shift: multi-shift returns 0', detectShiftFromTime('07:00', '12:00'), 0],
  ['weekOfYear: 2026-01-01 is W1', getWeekOfYearFromIsoDate('2026-01-01'), 1],
  ['weekOfYear: 2026-11-30 is W49', getWeekOfYearFromIsoDate('2026-11-30'), 49],
  ['weekOfYear: 2026-12-31 is W53', getWeekOfYearFromIsoDate('2026-12-31'), 53],
  ['dateRangeFromWeek: W49-W50 2026', JSON.stringify(getDateRangeFromWeekRange(49, 50, 2026)), JSON.stringify({ startDate: '2026-11-30', endDate: '2026-12-13' })],
  ['dateRangeFromWeek: cross-year W52-W2', JSON.stringify(getDateRangeFromWeekRange(52, 2, 2026)), JSON.stringify({ startDate: '2026-12-21', endDate: '2027-01-17' })],
  ['weekType: even lowercase', parseWeekType('even'), 'even'],
  ['weekType: EVEN uppercase', parseWeekType('EVEN'), 'even'],
  ['weekType: Vietnamese Tuần chẵn', parseWeekType('Tuần chẵn'), 'even'],
  ['weekType: explicit list with label 2,4,6,8 (Chẵn)', parseWeekType('2,4,6,8 (Chẵn)'), 'even'],
  ['weekType: explicit even list 2,4,6,8', parseWeekType('2,4,6,8'), 'even'],
  ['weekType: explicit odd list 1,3,5,7', parseWeekType('1,3,5,7'), 'odd'],
  ['weekType: Vietnamese Tuần lẻ', parseWeekType('Tuần lẻ'), 'odd'],
  ['weekType: ODD uppercase', parseWeekType('ODD'), 'odd'],
  ['weekType: hyphen range 2-8 stays all', parseWeekType('2-8'), 'all'],
  ['weekType: Tất cả stays all', parseWeekType('Tất cả'), 'all'],
  ['weekType: empty stays all', parseWeekType(''), 'all'],
];

for (const [name, actual, expected] of cases) {
  assert.equal(actual, expected, name);
}

// Multi-image OCR merge tests (weekly grid + date/week list)
const merged = mergeOcrScheduleRows([
  {
    name: 'Tiếng Anh chuyên ngành',
    courseCode: '1-1-26(N27)',
    credits: 0,
    dayOfWeek: 1,
    ca: 4,
    room: 'ORA-01403',
    startDate: '',
    endDate: '',
    firstWeek: 0,
    lastWeek: 0,
    startTime: '15:35',
    endTime: '18:00',
  },
  {
    name: 'Tiếng Anh chuyên ngành',
    courseCode: '1-1-26(N27.BT1)',
    credits: 0,
    dayOfWeek: 4,
    ca: 2,
    room: 'ORA-01403',
    startDate: '',
    endDate: '',
    firstWeek: 0,
    lastWeek: 0,
    startTime: '09:35',
    endTime: '12:00',
  },
  {
    name: 'Tiếng Anh chuyên ngành',
    courseCode: '1-1-26(N27)',
    credits: 3,
    dayOfWeek: -1,
    ca: 0,
    room: '',
    startDate: '2026-08-17',
    endDate: '2026-12-06',
    firstWeek: 34,
    lastWeek: 49,
    weekType: 'even',
    startTime: '',
    endTime: '',
  },
]);
assert.equal(merged.length, 2, 'mergeOcrScheduleRows drops matched date-only row');
assert.equal(merged[0].startDate, '2026-08-17', 'mergeOcrScheduleRows enriches primary slot startDate');
assert.equal(merged[0].lastWeek, 49, 'mergeOcrScheduleRows enriches primary slot lastWeek');
assert.equal(merged[0].weekType, 'even', 'mergeOcrScheduleRows enriches primary slot weekType');
assert.equal(merged[1].startDate, '2026-08-17', 'mergeOcrScheduleRows enriches lab slot (.BT1) startDate');
assert.equal(merged[1].weekType, 'even', 'mergeOcrScheduleRows enriches lab slot (.BT1) weekType');
assert.equal(merged[1].credits, 3, 'mergeOcrScheduleRows enriches credits');

console.log(`PASS ${cases.length + 7} timetable import tests`);
