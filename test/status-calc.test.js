import test from 'node:test';
import assert from 'node:assert/strict';
import { condition, okrCondition, okrProgress, statusOf } from '../shared/calc.js';
import { hold, sampleState, TODAY } from './fixture.js';

const item = (id) => sampleState().items.find((i) => i.id === id);

test('status otomatis dan manual', () => {
  assert.deepEqual([1, 2, 3].map((id) => statusOf(item(id), TODAY)), ['Ongoing', 'Selesai', 'Belum mulai']);
  assert.equal(statusOf(hold(item(3), 'blocked'), TODAY), 'Blocked');
  assert.equal(statusOf(hold(item(2), 'deprio'), TODAY), 'Selesai');
});

test('blocked tetap bisa meleset, deprio tidak', () => {
  assert.equal(condition(hold(item(1), 'blocked'), TODAY, []), 'Meleset');
  assert.equal(condition(hold(item(1), 'deprio'), TODAY, []), 'Deprio');
});

test('deprio keluar dari progress OKR', () => {
  const both = [item(1), item(10)];
  assert.deepEqual(okrProgress(both), { done: 3, total: 7, percent: 43, uncounted: 0 });
  assert.deepEqual(okrProgress([hold(item(1), 'deprio'), item(10)]), { done: 1, total: 3, percent: 33, uncounted: 0 });
  assert.equal(okrProgress([hold(item(3), 'deprio')]).uncounted, 0);
});

test('kondisi OKR mengabaikan deprio selama masih ada yang berjalan', () => {
  assert.equal(okrCondition(['Deprio', 'Sesuai']), 'Sesuai');
  assert.equal(okrCondition(['Deprio', 'Selesai']), 'Deprio');
  assert.equal(okrCondition(['Deprio']), 'Deprio');
});
