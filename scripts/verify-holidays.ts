import assert from 'node:assert/strict';
import {
  computeHolidayAwareSessionPlan,
  getNationalHolidaysForYear,
  getSuggestedTetBreakForYear,
  lunarToSolarVn,
} from '../src/lib/vn-holidays';
import { toVnDateString } from '../src/lib/timezone';

// 1. Verify exact Vietnamese Lunar -> Solar dates (UTC+7)
assert.equal(lunarToSolarVn(1, 1, 2025).iso, '2025-01-29', 'Tet 2025');
assert.equal(lunarToSolarVn(10, 3, 2025).iso, '2025-04-07', 'Hung Kings 2025');

assert.equal(lunarToSolarVn(1, 1, 2026).iso, '2026-02-17', 'Tet 2026');
assert.equal(lunarToSolarVn(10, 3, 2026).iso, '2026-04-26', 'Hung Kings 2026');

assert.equal(lunarToSolarVn(1, 1, 2027).iso, '2027-02-06', 'Tet 2027');
assert.equal(lunarToSolarVn(10, 3, 2027).iso, '2027-04-16', 'Hung Kings 2027');

assert.equal(lunarToSolarVn(1, 1, 2028).iso, '2028-01-26', 'Tet 2028');
assert.equal(lunarToSolarVn(10, 3, 2028).iso, '2028-04-04', 'Hung Kings 2028');

// 2. Verify National Holidays list & adjacent National Day option
const vn2026 = getNationalHolidaysForYear(2026, { nationalDayAdjacent: 'after' });
assert.equal(vn2026.length, 4);
assert.equal(vn2026.find((h) => h.systemKey === 'vn-2026-hung-kings')?.startDate, '2026-04-26');
assert.equal(vn2026.find((h) => h.systemKey === 'vn-2026-national-day')?.startDate, '2026-09-02');
assert.equal(vn2026.find((h) => h.systemKey === 'vn-2026-national-day')?.endDate, '2026-09-03');

const tet2026 = getSuggestedTetBreakForYear(2026);
assert.equal(tet2026.startDate, '2026-02-15');
assert.equal(tet2026.endDate, '2026-02-21');

// 3. Verify auto-skip & auto-shift schedule plan
// Mondays from 2026-02-02 to 2026-03-02 -> 5 Mondays: 02-02, 02-09, 02-16, 02-23, 03-02
// Tet break 2026-02-14 .. 2026-02-22 hits 2026-02-16 (1 Monday)
// Auto-shift adds 2026-03-09 so regularDates still has 5 actual sessions!
const plan = computeHolidayAwareSessionPlan({
  startDate: '2026-02-02',
  endDate: '2026-03-02',
  dayOfWeek: 1,
  weekType: 'all',
  holidays: [
    {
      id: 'tet',
      name: 'Nghỉ Tết 2026',
      startDate: '2026-02-14',
      endDate: '2026-02-22',
      type: 'TET',
      isActive: true,
      autoShift: true,
    },
  ],
});

assert.deepEqual(
  plan.holidayDates.map((d) => toVnDateString(d)),
  ['2026-02-16']
);
assert.deepEqual(
  plan.shiftedDates.map((d) => toVnDateString(d)),
  ['2026-03-09']
);
assert.equal(plan.regularDates.length, 5);
assert.equal(toVnDateString(plan.regularDates[4]), '2026-03-09');

// 4. Verify inactive holiday does NOT skip or shift
const planInactive = computeHolidayAwareSessionPlan({
  startDate: '2026-02-02',
  endDate: '2026-03-02',
  dayOfWeek: 1,
  weekType: 'all',
  holidays: [
    {
      id: 'tet',
      name: 'Nghỉ Tết 2026',
      startDate: '2026-02-14',
      endDate: '2026-02-22',
      type: 'TET',
      isActive: false,
      autoShift: true,
    },
  ],
});
assert.equal(planInactive.holidayDates.length, 0);
assert.equal(planInactive.shiftedDates.length, 0);
assert.equal(planInactive.regularDates.length, 5);

console.log('ALL HOLIDAY & LUNAR TESTS PASSED!');
