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
  okr = saveOkr(db, { code: 'OKR-1', name: 'Satu', semesterId: null });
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

test('menutup pertemuan membuka pertemuan baru seminggu kemudian', () => {
  setNote(db, { id: openOf(A).id, note: 'Catatan\n  apa adanya ' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.equal(closedOf(A)[0].note, 'Catatan\n  apa adanya ');
  assert.deepEqual([openOf(A).date, openOf(A).note], ['2026-12-22', '']);
  assert.equal(openOf(B).date, TODAY);
});

test('pertemuan yang ditutup terlambat tidak menjadwalkan ke masa lalu', () => {
  setMeetingDate(db, { id: openOf(A).id, date: '2026-12-01' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.equal(openOf(A).date, '2026-12-22');
});

test('bahasan tersimpan apa adanya saat pertemuan ditutup', () => {
  const p = project();
  toggleStep(db, { id: get(p).steps[0].id, done: true });
  discuss(db, { itemId: p, outcome: 'ok' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  toggleStep(db, { id: get(p).steps[1].id, done: true });
  assert.deepEqual(closedOf(A)[0].topics, [{ itemId: p, label: 'OKR-1: Project', outcome: 'ok', progress: 50, used: 40, status: 'Ongoing' }]);
});

test('hasil bahasan bisa diganti sebelum ditutup', () => {
  const p = project();
  discuss(db, { itemId: p, outcome: 'ok' });
  discuss(db, { itemId: p, outcome: 'late' });
  assert.deepEqual(openOf(A).topics.map((t) => t.outcome), ['late']);
  fails(() => discuss(db, { itemId: p, outcome: 'bagus' }));
  fails(() => discuss(db, { itemId: leave(), outcome: 'ok' }));
});

test('Sesuai pada pekerjaan selesai membukanya lagi', () => {
  const p = project();
  finishItem(db, { id: p, doneOn: TODAY }, TODAY);
  discuss(db, { itemId: p, outcome: 'ok' });
  assert.equal(get(p).doneOn, null);
});

test('action item yang belum selesai terbawa, yang selesai terkunci setelah ditutup', () => {
  addAction(db, { engineerId: A, text: ' Satu ' });
  addAction(db, { engineerId: A, text: 'Dua' });
  fails(() => addAction(db, { engineerId: A, text: ' ' }));
  const first = openOf(A).id, [one, two] = readState(db).actions;
  assert.deepEqual([one.text, one.fromMeetingId, one.doneMeetingId], ['Satu', first, null]);
  toggleAction(db, { id: one.id, done: true });
  toggleAction(db, { id: two.id, done: true });
  toggleAction(db, { id: two.id, done: false });
  closeMeeting(db, { id: first }, TODAY);
  assert.deepEqual(readState(db).actions.map((a) => a.doneMeetingId), [first, null]);
  fails(() => toggleAction(db, { id: one.id, done: false }));
  toggleAction(db, { id: two.id, done: true });
  assert.equal(readState(db).actions[1].doneMeetingId, openOf(A).id);
});

test('daftar pekerjaan di pertemuan', () => {
  const now = project(), soon = project({ start: '2026-12-22', end: '2026-12-24' });
  project({ start: '2026-12-23', end: '2026-12-24' });
  project({ engineerId: B });
  leave();
  assert.deepEqual(listed(), { open: [now, soon], doneBetween: [] });
});

test('pekerjaan selesai di luar pertemuan muncul sekali', () => {
  const p = project();
  finishItem(db, { id: p, doneOn: TODAY }, TODAY);
  assert.deepEqual(listed(), { open: [], doneBetween: [p] });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.deepEqual(closedOf(A)[0].topics.map((t) => [t.itemId, t.outcome, t.progress]), [[p, 'done_between', 100]]);
  assert.deepEqual(listed(), { open: [], doneBetween: [] });
});

test('pekerjaan yang diselesaikan di pertemuan tetap tampil sampai ditutup', () => {
  const p = project();
  finishItem(db, { id: p, doneOn: TODAY }, TODAY);
  discuss(db, { itemId: p, outcome: 'done' });
  assert.deepEqual(listed(), { open: [p], doneBetween: [] });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.deepEqual(listed(), { open: [], doneBetween: [] });
});

test('bahasan mengikuti keadaan pekerjaan saat ditutup', () => {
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

test('pekerjaan yang belum dibahas tidak menghalangi dan tidak tercatat', () => {
  const p = project();
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.deepEqual(closedOf(A)[0].topics, []);
  assert.deepEqual(listed().open, [p]);
});

test('pertemuan tertutup tidak bisa diubah', () => {
  const { id } = openOf(A);
  closeMeeting(db, { id }, TODAY);
  const before = readState(db);
  fails(() => setNote(db, { id, note: 'x' }));
  fails(() => setMeetingDate(db, { id, date: '2026-12-20' }));
  fails(() => closeMeeting(db, { id }, TODAY));
  assert.deepEqual(readState(db), before);
});

test('bahasan lama bertahan setelah jadwalnya dihapus', () => {
  const p = project(), q = project();
  discuss(db, { itemId: p, outcome: 'ok' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  discuss(db, { itemId: q, outcome: 'ok' });
  deleteItem(db, { id: p, revertPushes: false });
  deleteItem(db, { id: q, revertPushes: false });
  assert.deepEqual(closedOf(A)[0].topics.map((t) => [t.itemId, t.label]), [[null, 'OKR-1: Project']]);
  assert.deepEqual(openOf(A).topics, []);
});

test('Meleset tercatat bersama targetnya', () => {
  const p = project();
  setTarget(db, { id: p, to: '2026-12-21', reason: 'x', causeItemId: null });
  discuss(db, { itemId: p, outcome: 'late' });
  closeMeeting(db, { id: openOf(A).id }, TODAY);
  assert.equal(closedOf(A)[0].topics[0].outcome, 'late');
});
