import test from 'node:test';
import assert from 'node:assert/strict';
import { condition, okrCondition, okrProgress, statusOf } from '../shared/calc.js';
import { hold, sampleState, TODAY } from './fixture.js';

const item = (id) => sampleState().items.find((i) => i.id === id);

test('automatic and manual status', () => {
  assert.deepEqual([1, 2, 3].map((id) => statusOf(item(id), TODAY)), ['Ongoing', 'Done', 'Not started']);
  assert.equal(statusOf(hold(item(3), 'blocked'), TODAY), 'Blocked');
  assert.equal(statusOf(hold(item(2), 'deprio'), TODAY), 'Done');
});

test('blocked can still slip, deprio cannot', () => {
  assert.equal(condition(hold(item(1), 'blocked'), TODAY, []), 'Slipped');
  assert.equal(condition(hold(item(1), 'deprio'), TODAY, []), 'Deprio');
});

test('deprio is left out of OKR progress', () => {
  const both = [item(1), item(10)];
  assert.deepEqual(okrProgress(both), { done: 3, total: 7, percent: 43, uncounted: 0 });
  assert.deepEqual(okrProgress([hold(item(1), 'deprio'), item(10)]), { done: 1, total: 3, percent: 33, uncounted: 0 });
  assert.equal(okrProgress([hold(item(3), 'deprio')]).uncounted, 0);
});

test('OKR condition ignores deprio while other work is still running', () => {
  assert.equal(okrCondition(['Deprio', 'On track']), 'On track');
  assert.equal(okrCondition(['Deprio', 'Done']), 'Deprio');
  assert.equal(okrCondition(['Deprio']), 'Deprio');
});
