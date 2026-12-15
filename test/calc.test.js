import test from 'node:test';
import assert from 'node:assert/strict';
import {
  actualDays, awayRanges, condition, estimateFor, exceedsSemester, itemLabel, okrCondition, okrProgress,
  progress, shift, usedPercent, workdays,
} from '../shared/calc.js';

const item = (o) => ({ currentEnd: o.plannedEnd, doneOn: null, history: [], holds: [], steps: [], ...o });
const steps = (done, total) => Array.from({ length: total }, (_, i) => ({ id: i, text: 's' + i, done: i < done }));
const T = '2026-12-15';
const LEAVE = [{ start: '2026-12-21', end: '2026-12-22' }];
const rows = [
  [item({ start: '2026-12-01', plannedEnd: '2026-12-11', currentEnd: '2026-12-18', estimate: 9, steps: steps(2, 4) }), [], 9, 11, 50, 122, 'Meleset'],
  [item({ start: '2026-12-14', plannedEnd: '2026-12-18', estimate: 5, steps: steps(1, 3) }), [], 5, 2, 33, 40, 'Sesuai'],
  [item({ start: '2026-12-07', plannedEnd: '2026-12-23', estimate: 11, steps: steps(1, 3) }), LEAVE, 11, 7, 33, 64, 'Tertinggal'],
  [item({ start: '2026-11-30', plannedEnd: '2026-12-16', estimate: 13, steps: steps(2, 3) }), [], 13, 12, 67, 92, 'Tertinggal'],
];

test('angka di spesifikasi', () => {
  for (const [i, away, est, act, prog, used, cond] of rows) {
    assert.equal(estimateFor(i.start, i.plannedEnd, away), est);
    assert.equal(actualDays(i, T, away), act);
    assert.equal(progress(i), prog);
    assert.equal(usedPercent(i, T, away), used);
    assert.equal(condition(i, T, away), cond);
  }
});

test('OKR menggabungkan langkah dan mengambil kondisi terburuk', () => {
  assert.deepEqual(okrProgress([rows[0][0], rows[1][0]]), { done: 3, total: 7, percent: 43, uncounted: 0 });
  assert.equal(okrCondition(['Meleset', 'Sesuai']), 'Meleset');
  assert.equal(okrCondition(['Selesai', 'Belum mulai']), 'Sesuai');
  assert.equal(okrCondition(['Selesai', 'Selesai']), 'Selesai');
  assert.equal(okrCondition(['Belum ada checklist', 'Sesuai']), 'Belum ada checklist');
  assert.equal(okrCondition([]), 'Belum dijadwalkan');
});

test('project tanpa checklist disebut, kecuali sudah selesai', () => {
  const none = item({ start: '2026-12-07', plannedEnd: '2026-12-11' });
  assert.deepEqual(okrProgress([none]), { done: 0, total: 0, percent: null, uncounted: 1 });
  assert.deepEqual(okrProgress([{ ...none, doneOn: '2026-12-11' }, rows[1][0]]), { done: 1, total: 3, percent: 33, uncounted: 0 });
});

test('project selesai dihitung semua langkahnya selesai di OKR', () => {
  assert.deepEqual(okrProgress([{ ...rows[0][0], doneOn: T }, rows[1][0]]), { done: 5, total: 7, percent: 71, uncounted: 0 });
});

test('mundur karena cuti bukan Meleset', () => {
  const away = [{ start: '2026-12-14', end: '2026-12-15' }];
  const i = item({
    start: '2026-12-07', plannedEnd: '2026-12-18', currentEnd: '2026-12-22', estimate: 10,
    history: [{ from: '2026-12-18', to: '2026-12-22', causeAway: true, cancelled: false }],
  });
  assert.deepEqual(shift(i), { total: 2, leave: 2, held: 0, late: 0 });
  assert.notEqual(condition(i, '2026-12-22', away), 'Meleset');
  assert.equal(condition(i, '2026-12-23', away), 'Meleset');
  assert.equal(actualDays({ ...i, doneOn: '2026-12-22' }, '2026-12-22', away), 10);
  assert.equal(shift({ ...i, doneOn: '2026-12-23' }).late, 1);
});

test('riwayat yang dibatalkan tidak dihitung', () => {
  const i = item({
    start: '2026-12-07', plannedEnd: '2026-12-18', currentEnd: '2026-12-21',
    history: [{ from: '2026-12-18', to: '2026-12-22', causeAway: true, cancelled: true }],
  });
  assert.deepEqual(shift(i), { total: 1, leave: 0, held: 0, late: 1 });
});

test('cuti menutupi seluruh project', () => {
  const away = [{ start: '2026-12-01', end: '2026-12-31' }];
  const i = item({ start: '2026-12-07', plannedEnd: '2026-12-11', estimate: 1 });
  assert.equal(estimateFor(i.start, i.plannedEnd, away), 1);
  assert.equal(usedPercent(i, T, away), 0);
});

test('cuti yang bertumpuk dikurangi sekali', () => {
  const away = [{ start: '2026-12-14', end: '2026-12-16' }, { start: '2026-12-15', end: '2026-12-17' }];
  assert.equal(workdays('2026-12-14', '2026-12-18', away), 1);
});

test('belum mulai menghasilkan aktual nol', () => {
  const i = item({ start: '2026-12-21', plannedEnd: '2026-12-24', estimate: 4, steps: steps(0, 2) });
  assert.equal(actualDays(i, T, []), 0);
  assert.equal(condition(i, T, []), 'Belum mulai');
});

test('selesai berarti 100 persen walaupun langkah belum dicentang', () => {
  const i = { ...rows[0][0], doneOn: T };
  assert.equal(progress(i), 100);
  assert.equal(condition(i, T, []), 'Selesai');
});

test('tanpa langkah tidak ada angka progress', () => {
  const i = item({ start: '2026-12-14', plannedEnd: '2026-12-18', estimate: 5 });
  assert.equal(progress(i), null);
  assert.equal(condition(i, T, []), 'Belum ada checklist');
});

test('selisih tepat 20 poin sudah Tertinggal', () => {
  const i = item({ start: '2026-12-14', plannedEnd: '2026-12-18', estimate: 5, steps: steps(1, 5) });
  assert.equal(usedPercent(i, T, []) - progress(i), 20);
  assert.equal(condition(i, T, []), 'Tertinggal');
  const almost = { ...i, steps: steps(21, 100) };
  assert.equal(condition(almost, T, []), 'Sesuai');
});

test('peringatan semester', () => {
  const i = item({ start: '2026-12-21', plannedEnd: '2027-01-08' });
  assert.equal(exceedsSemester(i, { start: '2026-07-01', end: '2026-12-31' }), true);
  assert.equal(exceedsSemester({ ...i, doneOn: '2026-12-30' }, { start: '2026-07-01', end: '2026-12-31' }), false);
  assert.equal(exceedsSemester(i, null), false);
});

test('cuti hanya berlaku untuk engineer pemiliknya', () => {
  const state = {
    types: [{ id: 1, name: 'OKR', away: false }, { id: 3, name: 'Cuti', away: true }],
    items: [
      { typeId: 3, engineerId: 1, start: '2026-12-14', currentEnd: '2026-12-15' },
      { typeId: 3, engineerId: 2, start: '2026-12-16', currentEnd: '2026-12-16' },
      { typeId: 1, engineerId: 1, start: '2026-12-17', currentEnd: '2026-12-17' },
    ],
  };
  assert.deepEqual(awayRanges(state, 1), [{ start: '2026-12-14', end: '2026-12-15' }]);
});

test('label jadwal', () => {
  const state = {
    types: [{ id: 1, name: 'OKR', builtin: true }, { id: 2, name: 'Adhoc' }, { id: 3, name: 'Cuti', away: true }],
    okrs: [{ id: 9, code: 'OKR-1', name: 'Percepat approval' }],
  };
  assert.equal(itemLabel(state, { typeId: 1, okrId: 9, title: 'Ubah alur' }), 'OKR-1: Ubah alur');
  assert.equal(itemLabel(state, { typeId: 2, okrId: null, title: 'Hotfix' }), 'Adhoc: Hotfix');
  assert.equal(itemLabel(state, { typeId: 3, okrId: null, title: '' }), 'Cuti');
});
