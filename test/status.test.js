import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { saveEngineers, saveOkr } from '../server/catalog.js';
import { InputError, openDb } from '../server/db.js';
import { closeMeeting, discuss } from '../server/meetings.js';
import { addItem, cancelTarget, finishItem, reopenItem, setStatus, setTarget, toggleStep } from '../server/schedule.js';
import { readState } from '../server/state.js';
import { condition, shift, statusOf, usedPercent } from '../shared/calc.js';

// Monday 7 to Friday 18 December 2026: 10 weekdays.
let db, id;
const add = (o) => addItem(db, { typeId: 1, okrId: 1, title: 'P', engineerId: 1, description: '', steps: ['a', 'b'], start: '2026-12-07', end: '2026-12-18', push: null, ...o });
beforeEach(() => {
  db = openDb(':memory:');
  saveEngineers(db, { list: [{ name: 'A', active: true, meetingDate: '2026-12-15' }] });
  saveOkr(db, { code: 'OKR-1', name: 'One', semesterId: null });
  id = add();
});
const get = (item = id) => readState(db).items.find((i) => i.id === item);
const set = (kind, today, o) => setStatus(db, { id, kind, reason: 'Reason', ...o }, today);
const fails = (fn, field) => assert.throws(fn, (e) => e instanceof InputError && (field === undefined || e.field === field));

test('blocked and deprio require a reason', () => {
  fails(() => set('blocked', '2026-12-09', { reason: ' ' }), 'reason');
  fails(() => set('holiday', '2026-12-09'), 'kind');
  set('blocked', '2026-12-09', { reason: ' Waiting for vendor ' });
  assert.deepEqual(get().holds.map(({ id: _, ...h }) => h), [{ kind: 'blocked', reason: 'Waiting for vendor', from: '2026-12-09', to: null }]);
  assert.equal(statusOf(get(), '2026-12-09'), 'Blocked');
});

test('changing only the reason does not change the start date', () => {
  set('blocked', '2026-12-09');
  set('blocked', '2026-12-11', { reason: 'Other' });
  assert.deepEqual(get().holds.map((h) => [h.reason, h.from, h.to]), [['Other', '2026-12-09', null]]);
});

test('a finished blocked period does not move the target', () => {
  set('blocked', '2026-12-09');
  set(null, '2026-12-11');
  assert.equal(get().holds[0].to, '2026-12-11');
  assert.equal(get().history.length, 0);
  assert.equal(statusOf(get(), '2026-12-11'), 'Ongoing');
});

test('resuming from deprio requires a new target and the push back does not count as slipped', () => {
  toggleStep(db, { id: get().steps[0].id, done: true });
  set('deprio', '2026-12-09');
  fails(() => set(null, '2026-12-14', { to: '' }), 'to');
  fails(() => set(null, '2026-12-14', { to: '2026-12-11' }), 'to');
  set(null, '2026-12-14', { to: '2026-12-23' });
  const i = get();
  assert.equal(i.currentEnd, '2026-12-23');
  assert.deepEqual([i.history[0].causeHold, i.history[0].reason], [3, 'Deprio: Reason']);
  assert.deepEqual(shift(i), { total: 3, leave: 0, held: 3, late: 0 });
  assert.equal(condition(i, '2026-12-14', []), 'On track');
  // Worked 7, 8 and 14 December: 3 of 10 days.
  assert.equal(usedPercent(i, '2026-12-14', []), 30);
});

test('lateness from before deprio stays visible', () => {
  set('deprio', '2026-12-23'); // Three weekdays past the target, counting today.
  assert.equal(condition(get(), '2026-12-28', []), 'Deprio');
  set(null, '2026-12-28', { to: '2026-12-31' });
  assert.deepEqual(shift(get()), { total: 9, leave: 0, held: 7, late: 2 });
  assert.equal(condition(get(), '2026-12-28', []), 'Slipped');
});

test('deprio cancelled on the same day leaves no trace', () => {
  set('deprio', '2026-12-22');
  set('blocked', '2026-12-22', { to: '2026-12-18' });
  set(null, '2026-12-22');
  assert.deepEqual([get().holds, get().history], [[], []]);
  assert.equal(condition(get(), '2026-12-22', []), 'Slipped');
});

test('the target of a deprio project cannot be changed or pushed', () => {
  setTarget(db, { id, to: '2026-12-21', reason: 'x' });
  set('deprio', '2026-12-09');
  fails(() => setTarget(db, { id, to: '2026-12-22', reason: 'x' }));
  fails(() => cancelTarget(db, { id }));
  fails(() => add({ typeId: 2, okrId: null, push: { itemId: id, days: 1 } }));
});

test('the deprio period is not counted as late when done, and comes back when reopened', () => {
  set('deprio', '2026-12-16');
  finishItem(db, { id, doneOn: '2026-12-29' }, '2026-12-30');
  assert.deepEqual([shift(get()).late, shift(get()).held, statusOf(get(), '2026-12-30')], [0, 7, 'Done']);
  reopenItem(db, { id });
  assert.deepEqual([statusOf(get(), '2026-12-30'), get().currentEnd], ['Deprio', '2026-12-18']);
});

test('finishing before the resumed target does not erase lateness from before deprio', () => {
  set('deprio', '2026-12-23');
  set(null, '2026-12-28', { to: '2026-12-31' });
  finishItem(db, { id, doneOn: '2026-12-29' }, '2026-12-29');
  assert.deepEqual(shift(get()), { total: 7, leave: 0, held: 5, late: 2 });
});

test('a resumed target moved earlier and then pushed back by work still slips', () => {
  set('deprio', '2026-12-09');
  set(null, '2026-12-16', { to: '2026-12-31' });
  setTarget(db, { id, to: '2026-12-25', reason: 'Moved earlier' });
  assert.equal(shift(get()).late, 0);
  setTarget(db, { id, to: '2026-12-31', reason: 'Miscounted' });
  assert.deepEqual(shift(get()), { total: 9, leave: 0, held: 5, late: 4 });
});

test('a target moved earlier and then back to the original plan does not slip', () => {
  setTarget(db, { id, to: '2026-12-15', reason: 'Moved earlier' });
  setTarget(db, { id, to: '2026-12-18', reason: 'Back to plan' });
  assert.equal(shift(get()).late, 0);
  setTarget(db, { id, to: '2026-12-21', reason: 'Pushed back' });
  assert.equal(shift(get()).late, 1);
});

test('cancelling the resumed target restores deprio', () => {
  set('deprio', '2026-12-09');
  set('blocked', '2026-12-16', { to: '2027-01-20' });
  cancelTarget(db, { id }, '2026-12-17');
  assert.deepEqual([statusOf(get(), '2026-12-17'), get().currentEnd, get().holds.filter((h) => !h.to).length], ['Deprio', '2026-12-18', 1]);
  set(null, '2026-12-17', { to: '2026-12-25' });
  assert.deepEqual(shift(get()), { total: 5, leave: 0, held: 5, late: 0 });
});

test('correcting the done date recounts the deprio period', () => {
  set('deprio', '2026-12-16');
  finishItem(db, { id, doneOn: '2026-12-18' }, '2026-12-30');
  finishItem(db, { id, doneOn: '2026-12-29' }, '2026-12-30');
  assert.deepEqual([shift(get()).late, shift(get()).held], [0, 7]);
});

test('finishing before or on the day deprio starts is still late', () => {
  set('deprio', '2026-12-23');
  for (const [doneOn, late] of [['2026-12-30', 2], ['2026-12-22', 2], ['2026-12-23', 3]]) {
    finishItem(db, { id, doneOn }, '2026-12-30');
    assert.equal(shift(get()).late, late);
  }
});

test('status is only for work that is not done', () => {
  const leave = add({ typeId: 3, okrId: null, title: '' });
  fails(() => setStatus(db, { id: leave, kind: 'blocked', reason: 'x' }, '2026-12-09'));
  finishItem(db, { id, doneOn: '2026-12-09' }, '2026-12-09');
  fails(() => set('blocked', '2026-12-09'));
});

test('1 on 1 history keeps the status at that time', () => {
  set('blocked', '2026-12-15');
  discuss(db, { itemId: id, outcome: 'ok' });
  closeMeeting(db, { id: readState(db).meetings[0].id }, '2026-12-15');
  set(null, '2026-12-16');
  assert.equal(readState(db).meetings[0].topics[0].status, 'Blocked');
});
