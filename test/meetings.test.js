import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { InputError, openDb } from '../server/db.js';
import { saveEngineers, saveOkr } from '../server/catalog.js';
import { addItem, deleteItem, finishItem, reopenItem, setTarget, toggleStep } from '../server/schedule.js';
import { addAction, closeMeeting, discuss, setMeetingDate, setNote, toggleAction } from '../server/meetings.js';
import { readState } from '../server/state.js';
import { meetingItems } from '../shared/calc.js';

const TODAY = '2026-12-15';
let db, A, B, okr;
beforeEach(() => {
  db = openDb(':memory:');
  saveEngineers(db, { list: ['A', 'B'].map((name) => ({ name, active: true, meetingDate: TODAY })) });
  [A, B] = readState(db).engineers.map((e) => e.id);
  okr = saveOkr(db, { code: 'OKR-1', name: 'One', semesterId: null });
});

const fails = (fn) => assert.throws(fn, InputError);
const project = (o) => addItem(db, {
  typeId: 1, okrId: okr, title: 'Project', engineerId: A, description: '', steps: ['x', 'y'], push: null, start: '2026-12-14', end: '2026-12-18', ...o,
});
const leave = (o) => addItem(db, { typeId: 3, title: '', engineerId: A, push: null, start: '2026-12-14', end: '2026-12-14', ...o });
const openOf = (id) => readState(db).meetings.find((m) => m.engineerId === id && !m.closed);
const closedOf = (id) => readState(db).meetings.filter((m) => m.engineerId === id && m.closed);
const get = (id) => readState(db).items.find((i) => i.id === id);
const listed = (id = A) => {
  const r = meetingItems(readState(db), openOf(id));
  return { open: r.open.map((i) => i.id), doneBetween: r.doneBetween.map((i) => i.id) };
};

test('closing a meeting opens a new one a week later', () => {
  setNote(db, { id: openOf(A).id, note: 'Notes\n  kept as typed ' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.equal(closedOf(A)[0].note, 'Notes\n  kept as typed ');
  assert.deepEqual([openOf(A).date, openOf(A).note], ['2026-12-22', '']);
  assert.equal(openOf(B).date, TODAY);
});

test('a meeting closed late does not schedule into the past', () => {
  setMeetingDate(db, { id: openOf(A).id, date: '2026-12-01' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.equal(openOf(A).date, '2026-12-22');
});

test('topics are saved as they are when the meeting closes', () => {
  const p = project();
  toggleStep(db, { id: get(p).steps[0].id, done: true });
  discuss(db, { itemId: p, outcome: 'ok' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  toggleStep(db, { id: get(p).steps[1].id, done: true });
  assert.deepEqual(closedOf(A)[0].topics, [{ itemId: p, label: 'OKR-1: Project', outcome: 'ok', progress: 50, used: 40, status: 'Ongoing' }]);
});

test('a topic outcome can change before closing', () => {
  const p = project();
  discuss(db, { itemId: p, outcome: 'ok' });
  discuss(db, { itemId: p, outcome: 'late' });
  assert.deepEqual(openOf(A).topics.map((t) => t.outcome), ['late']);
  fails(() => discuss(db, { itemId: p, outcome: 'good' }));
  fails(() => discuss(db, { itemId: leave(), outcome: 'ok' }));
});

test('On track on done work reopens it', () => {
  const p = project();
  finishItem(db, { id: p, doneOn: TODAY }, TODAY);
  discuss(db, { itemId: p, outcome: 'ok' });
  assert.equal(get(p).doneOn, null);
});

test('open action items carry over, done ones lock after closing', () => {
  addAction(db, { engineerId: A, text: ' One ' });
  addAction(db, { engineerId: A, text: 'Two' });
  fails(() => addAction(db, { engineerId: A, text: ' ' }));
  const first = openOf(A).id, [one, two] = readState(db).actions;
  assert.deepEqual([one.text, one.fromMeetingId, one.doneMeetingId], ['One', first, null]);
  toggleAction(db, { id: one.id, done: true });
  toggleAction(db, { id: two.id, done: true });
  toggleAction(db, { id: two.id, done: false });
  closeMeeting(db, { id: first }, TODAY);
  assert.deepEqual(readState(db).actions.map((a) => a.doneMeetingId), [first, null]);
  fails(() => toggleAction(db, { id: one.id, done: false }));
  toggleAction(db, { id: two.id, done: true });
  assert.equal(readState(db).actions[1].doneMeetingId, openOf(A).id);
});

test('the work list in a meeting', () => {
  const now = project(), soon = project({ start: '2026-12-22', end: '2026-12-24' });
  project({ start: '2026-12-23', end: '2026-12-24' });
  project({ engineerId: B });
  leave();
  assert.deepEqual(listed(), { open: [now, soon], doneBetween: [] });
});

test('work done outside a meeting shows once', () => {
  const p = project();
  finishItem(db, { id: p, doneOn: TODAY }, TODAY);
  assert.deepEqual(listed(), { open: [], doneBetween: [p] });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.deepEqual(closedOf(A)[0].topics.map((t) => [t.itemId, t.outcome, t.progress]), [[p, 'done_between', 100]]);
  assert.deepEqual(listed(), { open: [], doneBetween: [] });
});

test('work done in a meeting stays listed until closing', () => {
  const p = project();
  finishItem(db, { id: p, doneOn: TODAY }, TODAY);
  discuss(db, { itemId: p, outcome: 'done' });
  assert.deepEqual(listed(), { open: [p], doneBetween: [] });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.deepEqual(listed(), { open: [], doneBetween: [] });
});

test('topics follow the state of the work at closing', () => {
  const p = project(), q = project();
  discuss(db, { itemId: p, outcome: 'ok' });
  finishItem(db, { id: p, doneOn: TODAY }, TODAY);
  finishItem(db, { id: q, doneOn: TODAY }, TODAY);
  discuss(db, { itemId: q, outcome: 'done' });
  reopenItem(db, { id: q });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.deepEqual(closedOf(A)[0].topics.map((t) => [t.itemId, t.outcome]), [[p, 'done'], [q, 'ok']]);
  assert.deepEqual(listed(), { open: [q], doneBetween: [] });
});

test('work not yet discussed does not block and is not recorded', () => {
  const p = project();
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.deepEqual(closedOf(A)[0].topics, []);
  assert.deepEqual(listed().open, [p]);
});

test('a closed meeting cannot change', () => {
  const { id } = openOf(A);
  closeMeeting(db, { id }, TODAY);
  const before = readState(db);
  fails(() => setNote(db, { id, note: 'x' }));
  fails(() => setMeetingDate(db, { id, date: '2026-12-20' }));
  fails(() => closeMeeting(db, { id }, TODAY));
  assert.deepEqual(readState(db), before);
});

test('old topics survive after their schedule is deleted', () => {
  const p = project(), q = project();
  discuss(db, { itemId: p, outcome: 'ok' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  discuss(db, { itemId: q, outcome: 'ok' });
  deleteItem(db, { id: p, revertPushes: false });
  deleteItem(db, { id: q, revertPushes: false });
  assert.deepEqual(closedOf(A)[0].topics.map((t) => [t.itemId, t.label]), [[null, 'OKR-1: Project']]);
  assert.deepEqual(openOf(A).topics, []);
});

test('Slipped is recorded with its target', () => {
  const p = project();
  setTarget(db, { id: p, to: '2026-12-21', reason: 'x', causeItemId: null });
  discuss(db, { itemId: p, outcome: 'late' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.equal(closedOf(A)[0].topics[0].outcome, 'late');
});
