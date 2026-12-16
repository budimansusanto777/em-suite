import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { InputError, openDb } from '../server/db.js';
import { saveEngineers, saveOkr } from '../server/catalog.js';
import { deleteFollowUp, saveFollowUp, toggleFollowUp } from '../server/followups.js';
import { addAction, closeMeeting, toggleAction, updateAction } from '../server/meetings.js';
import { addItem, deleteItem, finishItem, reopenItem, setResult } from '../server/schedule.js';
import { readState } from '../server/state.js';

const TODAY = '2026-12-15';
let db, A, project, adhoc;
beforeEach(() => {
  db = openDb(':memory:');
  saveEngineers(db, { list: [{ name: 'A', active: true, meetingDate: TODAY }] });
  A = readState(db).engineers[0].id;
  const okrId = saveOkr(db, { code: 'OKR-1', name: 'Satu', semesterId: null });
  const dates = { engineerId: A, start: '2026-12-07', end: '2026-12-18' };
  project = addItem(db, { typeId: 1, okrId, title: 'Project', ...dates });
  adhoc = addItem(db, { typeId: 2, title: 'Hotfix', ...dates });
});

const fails = (fn, field) => assert.throws(fn, (e) => e instanceof InputError && (field === undefined || e.field === field));
const all = () => readState(db).followUps;
const add = (o) => saveFollowUp(db, { text: 'Tanya scope', person: 'PM', due: '', itemId: null, ...o });
const item = (id) => readState(db).items.find((i) => i.id === id);
const action = () => readState(db).actions[0];
const openMeeting = () => readState(db).meetings.find((m) => !m.closed).id;

test('follow up disimpan rapi, dan tenggat serta project boleh kosong', () => {
  add({ text: ' Tanya scope ', person: ' PM ' });
  add({ due: '2026-12-18', itemId: project });
  assert.deepEqual(all(), [
    { id: 1, text: 'Tanya scope', person: 'PM', due: null, itemId: null, doneOn: null },
    { id: 2, text: 'Tanya scope', person: 'PM', due: '2026-12-18', itemId: project, doneOn: null },
  ]);
});

test('isian follow up yang salah ditolak di kolomnya', () => {
  fails(() => add({ text: ' ' }), 'text');
  fails(() => add({ person: '' }), 'person');
  fails(() => add({ due: '2026-02-30' }), 'due');
  fails(() => add({ itemId: adhoc }), 'itemId');
  fails(() => add({ itemId: 99 }));
  fails(() => add({ id: 99 }));
  assert.deepEqual(all(), []);
});

test('mengubah follow up tidak mengubah tanda selesainya', () => {
  add();
  toggleFollowUp(db, { id: 1, done: true }, TODAY);
  add({ id: 1, text: 'Baru', due: '2026-12-20' });
  assert.deepEqual(all(), [{ id: 1, text: 'Baru', person: 'PM', due: '2026-12-20', itemId: null, doneOn: TODAY }]);
});

test('follow up bisa diselesaikan, dibuka lagi, dan dihapus', () => {
  add();
  toggleFollowUp(db, { id: 1, done: true }, TODAY);
  assert.equal(all()[0].doneOn, TODAY);
  toggleFollowUp(db, { id: 1, done: false }, TODAY);
  assert.equal(all()[0].doneOn, null);
  deleteFollowUp(db, { id: 1 });
  assert.deepEqual(all(), []);
  fails(() => deleteFollowUp(db, { id: 1 }));
});

test('menghapus project tidak menghapus follow up dan action item-nya', () => {
  add({ itemId: project });
  addAction(db, { engineerId: A, text: 'Tulis dokumen' });
  updateAction(db, { id: 1, text: 'Tulis dokumen', due: '', itemId: project });
  deleteItem(db, { id: project });
  assert.equal(all()[0].itemId, null);
  assert.equal(action().itemId, null);
});

test('action item bisa diberi tenggat dan project sampai pertemuannya ditutup', () => {
  addAction(db, { engineerId: A, text: 'Tulis dokumen' });
  assert.deepEqual([action().due, action().itemId], [null, null]);
  updateAction(db, { id: 1, text: 'Tulis dokumen rilis', due: '2026-12-17', itemId: project });
  assert.deepEqual([action().text, action().due, action().itemId], ['Tulis dokumen rilis', '2026-12-17', project]);
  fails(() => updateAction(db, { id: 1, text: '', due: '', itemId: null }), 'text');
  fails(() => updateAction(db, { id: 1, text: 'x', due: '', itemId: adhoc }), 'itemId');
  toggleAction(db, { id: 1, done: true });
  closeMeeting(db, { id: openMeeting() }, TODAY);
  fails(() => updateAction(db, { id: 1, text: 'Lain', due: '', itemId: null }));
  assert.equal(action().text, 'Tulis dokumen rilis');
});

test('hasil diisi saat project selesai atau sesudahnya', () => {
  assert.equal(item(project).result, '');
  fails(() => setResult(db, { id: project, result: 'Terlalu awal' }));
  finishItem(db, { id: project, doneOn: TODAY, result: ' Approval lebih cepat\nDipakai semua tim ' }, TODAY);
  assert.equal(item(project).result, 'Approval lebih cepat\nDipakai semua tim');
  setResult(db, { id: project, result: 'Koreksi' });
  assert.equal(item(project).result, 'Koreksi');
  setResult(db, { id: project, result: ' ' });
  assert.equal(item(project).result, '');
});

test('hasil tetap tersimpan saat tanggal diubah tanpa hasil atau project dibuka lagi', () => {
  finishItem(db, { id: project, doneOn: TODAY, result: 'Beres' }, TODAY);
  finishItem(db, { id: project, doneOn: '2026-12-14' }, TODAY);
  reopenItem(db, { id: project });
  assert.deepEqual([item(project).result, item(project).doneOn], ['Beres', null]);
});

test('adhoc tidak punya hasil', () => {
  finishItem(db, { id: adhoc, doneOn: TODAY }, TODAY);
  fails(() => setResult(db, { id: adhoc, result: 'x' }));
  fails(() => finishItem(db, { id: adhoc, doneOn: TODAY, result: 'x' }, TODAY));
});
