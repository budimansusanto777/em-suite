import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { InputError, openDb } from '../server/db.js';
import { deleteOkr, saveEngineers, saveOkr, saveTypes } from '../server/catalog.js';
import {
  addItem, cancelTarget, deleteItem, finishItem, reopenItem, setPhabTask, setTarget, toggleStep, updateItem,
} from '../server/schedule.js';
import { readState } from '../server/state.js';

const TODAY = '2026-12-31';
let db, A, B, okr;
beforeEach(() => {
  db = openDb(':memory:');
  saveEngineers(db, { list: ['A', 'B'].map((name) => ({ name, active: true, meetingDate: '2026-12-15' })) });
  [A, B] = readState(db).engineers.map((e) => e.id);
  okr = saveOkr(db, { code: 'OKR-1', name: 'One', semesterId: null });
});

const base = (o) => ({ okrId: null, title: '', engineerId: A, description: '', steps: [], push: null, ...o });
const project = (o) => addItem(db, base({ typeId: 1, okrId: okr, title: 'Project', ...o }));
const adhoc = (o) => base({ typeId: 2, title: 'Hotfix', ...o });
const leave = (o) => base({ typeId: 3, ...o });
const get = (id) => readState(db).items.find((i) => i.id === id);
const edit = (id, o) => {
  const i = get(id);
  updateItem(db, { ...i, steps: i.steps.map((s) => s.text), ...o });
};
const fails = (fn, field) => assert.throws(fn, (e) => e instanceof InputError && (field === undefined || e.field === field));
const DEC = { start: '2026-12-07', end: '2026-12-18' };

test('a new project saves the original target, estimate and steps', () => {
  const i = get(project({ ...DEC, title: ' Change the flow ', description: ' details ', steps: ['One', ' ', 'Two'] }));
  assert.equal(i.title, 'Change the flow');
  assert.equal(i.description, 'details');
  assert.deepEqual([i.plannedEnd, i.currentEnd, i.estimate, i.doneOn], ['2026-12-18', '2026-12-18', 10, null]);
  assert.deepEqual(i.steps.map((s) => [s.text, s.done]), [['One', false], ['Two', false]]);
});

test('leave pushes back a project without changing its estimate', () => {
  const p = project(DEC);
  addItem(db, leave({ start: '2026-12-14', end: '2026-12-15', push: { itemId: p, days: 2 } }));
  const i = get(p);
  assert.equal(i.estimate, 10);
  assert.equal(i.plannedEnd, '2026-12-18');
  assert.equal(i.currentEnd, '2026-12-22');
  assert.equal(i.history[0].causeAway, true);
  assert.equal(i.history[0].reason, 'Pushed back by Leave');
});

test('adhoc work pushes back a project with a reason that names it', () => {
  const p = project(DEC);
  const a = addItem(db, adhoc({ start: '2026-12-14', end: '2026-12-16', push: { itemId: p, days: 3 } }));
  const [h] = get(p).history;
  assert.deepEqual([h.from, h.to, h.reason, h.causeItemId, h.causeAway], ['2026-12-18', '2026-12-23', 'Pushed back by Adhoc: Hotfix', a, false]);
});

test('a failed push back does not save its new schedule', () => {
  const p = project(DEC);
  const n = () => readState(db).items.length;
  fails(() => addItem(db, leave({ ...DEC, push: { itemId: 999, days: 2 } })));
  fails(() => addItem(db, leave({ ...DEC, push: { itemId: p, days: 0 } })), 'pushDays');
  fails(() => addItem(db, leave({ ...DEC, push: { itemId: p, days: 1.5 } })), 'pushDays');
  fails(() => project({ ...DEC, push: { itemId: p, days: 2 } }));
  const a = addItem(db, adhoc(DEC));
  fails(() => addItem(db, leave({ ...DEC, push: { itemId: a, days: 2 } })));
  finishItem(db, { id: p, doneOn: '2026-12-18' }, TODAY);
  fails(() => addItem(db, leave({ ...DEC, push: { itemId: p, days: 2 } })));
  assert.equal(n(), 2);
});

test('schedule input is checked', () => {
  fails(() => project({ ...DEC, okrId: null }), 'okrId');
  fails(() => project({ ...DEC, title: ' ' }), 'title');
  fails(() => addItem(db, adhoc({ ...DEC, title: '' })), 'title');
  fails(() => project({ start: '2026-12-18', end: '2026-12-17' }), 'end');
  fails(() => project({ start: 'tomorrow', end: '2026-12-17' }), 'start');
  addItem(db, leave(DEC));
  assert.equal(readState(db).items.length, 1);
});

test('non-OKR schedules do not save a parent OKR, and leave does not save steps', () => {
  assert.equal(get(addItem(db, adhoc({ ...DEC, okrId: okr }))).okrId, null);
  assert.deepEqual(get(addItem(db, leave({ ...DEC, steps: ['x'] }))).steps, []);
});

test('existing leave lowers the estimate of a new project', () => {
  addItem(db, leave({ start: '2026-12-14', end: '2026-12-15' }));
  assert.equal(get(project(DEC)).estimate, 8);
  assert.equal(get(project({ ...DEC, engineerId: B })).estimate, 10);
});

test('changing the target records history', () => {
  const p = project(DEC);
  const a = addItem(db, adhoc(DEC));
  setTarget(db, { id: p, to: '2026-12-23', reason: ' Slow review ', causeItemId: a });
  setTarget(db, { id: p, to: '2026-12-21', reason: 'Finished sooner', causeItemId: null });
  const i = get(p);
  assert.equal(i.currentEnd, '2026-12-21');
  assert.deepEqual(i.history.map((h) => [h.from, h.to, h.reason]), [
    ['2026-12-18', '2026-12-23', 'Pushed back by Adhoc: Hotfix. Slow review'], ['2026-12-23', '2026-12-21', 'Finished sooner'],
  ]);
});

test('unreasonable target changes are rejected', () => {
  const p = project(DEC), l = addItem(db, leave(DEC));
  fails(() => setTarget(db, { id: p, to: '2026-12-23', reason: ' ', causeItemId: null }), 'reason');
  fails(() => setTarget(db, { id: p, to: '2026-12-04', reason: 'x', causeItemId: null }), 'to');
  fails(() => setTarget(db, { id: p, to: '2026-12-18', reason: 'x', causeItemId: null }), 'to');
  fails(() => setTarget(db, { id: p, to: '2026-12-23', reason: '', causeItemId: p }));
  fails(() => setTarget(db, { id: l, to: '2026-12-23', reason: 'x', causeItemId: null }));
  finishItem(db, { id: p, doneOn: '2026-12-18' }, TODAY);
  fails(() => setTarget(db, { id: p, to: '2026-12-23', reason: 'x', causeItemId: null }));
  assert.deepEqual(get(p).history, []);
});

test('undoing a target change', () => {
  const p = project(DEC);
  setTarget(db, { id: p, to: '2026-12-23', reason: 'Slow review', causeItemId: null });
  cancelTarget(db, { id: p });
  assert.equal(get(p).currentEnd, '2026-12-18');
  assert.equal(get(p).history[0].cancelled, true);
  fails(() => cancelTarget(db, { id: p }));
});

test('undo only affects the last active change', () => {
  const p = project(DEC);
  setTarget(db, { id: p, to: '2026-12-23', reason: 'one', causeItemId: null });
  setTarget(db, { id: p, to: '2026-12-24', reason: 'two', causeItemId: null });
  cancelTarget(db, { id: p });
  assert.equal(get(p).currentEnd, '2026-12-23');
  cancelTarget(db, { id: p });
  assert.equal(get(p).currentEnd, '2026-12-18');
});

test('dates can be corrected only while there is no active history', () => {
  const p = project(DEC);
  setTarget(db, { id: p, to: '2026-12-23', reason: 'x', causeItemId: null });
  fails(() => edit(p, { plannedEnd: '2026-12-23' }), 'plannedEnd');
  fails(() => edit(p, { start: '2026-12-08' }), 'start');
  edit(p, { title: 'New name' });
  assert.equal(get(p).currentEnd, '2026-12-23');
  cancelTarget(db, { id: p });
  edit(p, { start: '2026-12-14', plannedEnd: '2026-12-16' });
  assert.deepEqual([get(p).currentEnd, get(p).estimate, get(p).title], ['2026-12-16', 3, 'New name']);
  fails(() => edit(p, { plannedEnd: '2026-12-11' }), 'plannedEnd');
});

test('changing only the content does not recount the estimate', () => {
  const p = project(DEC);
  addItem(db, leave({ start: '2026-12-14', end: '2026-12-15' }));
  edit(p, { title: 'New name' });
  assert.equal(get(p).estimate, 10);
});

test('moving to another engineer recounts the estimate', () => {
  const p = project(DEC);
  addItem(db, leave({ start: '2026-12-14', end: '2026-12-15', engineerId: B }));
  edit(p, { engineerId: B });
  assert.equal(get(p).estimate, 8);
});

test('correcting leave dates', () => {
  const l = addItem(db, leave({ start: '2026-12-14', end: '2026-12-15' }));
  edit(l, { plannedEnd: '2026-12-16' });
  assert.equal(get(l).currentEnd, '2026-12-16');
});

test('the start cannot be after the done date', () => {
  const p = project(DEC);
  finishItem(db, { id: p, doneOn: '2026-12-09' }, TODAY);
  fails(() => edit(p, { start: '2026-12-10' }), 'start');
});

test('steps with the same text keep their check', () => {
  const p = project({ ...DEC, steps: ['One', 'Two', 'Two'] });
  toggleStep(db, { id: get(p).steps[1].id, done: true });
  edit(p, { steps: ['New', 'Two', 'Two'] });
  assert.deepEqual(get(p).steps.map((s) => [s.text, s.done]), [['New', false], ['Two', true], ['Two', false]]);
  toggleStep(db, { id: get(p).steps[1].id, done: false });
  assert.equal(get(p).steps[1].done, false);
});

test('finishing, changing the date and reopening', () => {
  const p = project(DEC);
  fails(() => finishItem(db, { id: p, doneOn: '2027-01-01' }, TODAY), 'doneOn');
  fails(() => finishItem(db, { id: p, doneOn: '2026-12-04' }, TODAY), 'doneOn');
  finishItem(db, { id: p, doneOn: '2026-12-18' }, TODAY);
  finishItem(db, { id: p, doneOn: '2026-12-17' }, TODAY);
  assert.equal(get(p).doneOn, '2026-12-17');
  db.prepare('UPDATE items SET done_reported = 1 WHERE id = ?').run(p);
  reopenItem(db, { id: p });
  assert.deepEqual([get(p).doneOn, get(p).doneReported], [null, false]);
  fails(() => finishItem(db, { id: addItem(db, leave(DEC)), doneOn: '2026-12-18' }, TODAY));
});

test('deleting leave can restore the target', () => {
  const push = (p) => addItem(db, leave({ start: '2026-12-14', end: '2026-12-15', push: { itemId: p, days: 2 } }));
  const p = project(DEC), q = project(DEC), r = project(DEC);
  deleteItem(db, { id: push(p), revertPushes: true });
  assert.equal(get(p).currentEnd, '2026-12-18');

  deleteItem(db, { id: push(q), revertPushes: false });
  assert.equal(get(q).currentEnd, '2026-12-22');
  assert.deepEqual([get(q).history[0].reason, get(q).history[0].causeItemId, get(q).history[0].causeAway], ['Pushed back by Leave', null, true]);

  const l = push(r);
  setTarget(db, { id: r, to: '2026-12-24', reason: 'x', causeItemId: null });
  deleteItem(db, { id: l, revertPushes: true });
  assert.equal(get(r).currentEnd, '2026-12-24');
});

test('Phabricator task number', () => {
  const p = project(DEC);
  fails(() => setPhabTask(db, { id: p, task: '123' }), 'task');
  setPhabTask(db, { id: p, task: ' t123 ' });
  assert.equal(get(p).phabTask, 'T123');
  setPhabTask(db, { id: p, task: '' });
  assert.equal(get(p).phabTask, null);
});

test('changing a schedule already deleted in another tab', () => {
  const p = project({ ...DEC, steps: ['One'] }), other = project(DEC), old = get(p);
  deleteItem(db, { id: p, revertPushes: false });
  const before = readState(db);
  const gone = (fn) => assert.throws(fn, (e) => e instanceof InputError && e.message === 'This data was deleted. Reload the page.');
  gone(() => setTarget(db, { id: p, to: '2026-12-23', reason: 'x', causeItemId: null }));
  gone(() => updateItem(db, { ...old, steps: [] }));
  gone(() => toggleStep(db, { id: old.steps[0].id, done: true }));
  gone(() => deleteItem(db, { id: p, revertPushes: false }));
  assert.deepEqual(readState(db), before);
  assert.ok(get(other));
});

test('OKRs and types used by a schedule cannot be deleted', () => {
  project(DEC);
  addItem(db, adhoc(DEC));
  fails(() => deleteOkr(db, { id: okr }));
  const { types } = readState(db);
  fails(() => saveTypes(db, { list: types.filter((t) => t.name !== 'Adhoc') }));
  fails(() => saveTypes(db, { list: types.map((t) => (t.name === 'Adhoc' ? { ...t, away: true } : t)) }), 'away');
});

test('project priority: Normal by default, can change, and is checked', () => {
  const p = project(DEC);
  assert.equal(get(p).priority, 'medium');
  assert.equal(get(project({ ...DEC, priority: 'high' })).priority, 'high');
  fails(() => project({ ...DEC, priority: 'urgent' }), 'priority');
  finishItem(db, { id: p, doneOn: '2026-12-18' }, TODAY);
  edit(p, { priority: 'low' });
  assert.equal(get(p).priority, 'low');
  fails(() => edit(p, { priority: '' }), 'priority');
  edit(p, { priority: undefined }); // A tab opened before the upgrade does not send it.
  assert.equal(get(p).priority, 'low');
});

test('schedules other than projects do not save a priority', () => {
  assert.equal(get(addItem(db, adhoc({ ...DEC, priority: 'high' }))).priority, null);
  assert.equal(get(addItem(db, leave({ ...DEC, priority: 'high' }))).priority, null);
});
