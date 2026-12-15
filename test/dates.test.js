import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, addWeekdays, diffDays, mondayOf, todayLocal, weekdaysAfter } from '../shared/dates.js';

test('hari kerja melewati akhir pekan', () => {
  assert.equal(weekdaysAfter('2026-12-11', '2026-12-18'), 5);
  assert.equal(weekdaysAfter('2026-12-18', '2026-12-11'), 0);
  assert.equal(addWeekdays('2026-12-18', 2), '2026-12-22');
  assert.equal(mondayOf('2026-12-20'), '2026-12-14');
  assert.equal(mondayOf('2026-12-14'), '2026-12-14');
});

test('tambah dan selisih hari melewati pergantian tahun', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(diffDays('2026-12-30', '2027-01-02'), 3);
});

test('hari ini memakai tanggal lokal, bukan UTC', () => {
  assert.equal(todayLocal(new Date(2026, 11, 15, 0, 30)), '2026-12-15');
  assert.equal(todayLocal(new Date(2026, 11, 15, 23, 30)), '2026-12-15');
});
