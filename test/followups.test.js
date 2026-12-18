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
  const okrId = saveOkr(db, { code: 'OKR-1', name: 'One', semesterId: null });
  const dates = { engineerId: A, start: '2026-12-07', end: '2026-12-18' };
  project = addItem(db, { typeId: 1, okrId, title: 'Project', ...dates });
  adhoc = addItem(db, { typeId: 2, title: 'Hotfix', ...dates });
});

const fails = (fn, field) => assert.throws(fn, (e) => e instanceof InputError && (field === undefined || e.field === field));
const all = () => readState(db).followUps;
const add = (o) => saveFollowUp(db, { text: 'Ask about scope', person: 'PM', due: '', itemId: null, ...o });
const item = (id) => readState(db).items.find((i) => i.id === id);
const action = () => readState(db).actions[0];
const openMeeting = () => readState(db).meetings.find((m) => !m.closed).id;

test('follow ups are saved trimmed, and the due date and project may be empty', () => {
  add({ text: ' Ask about scope ', person: ' PM ' });
  add({ due: '2026-12-18', itemId: project });
  assert.deepEqual(all(), [
    { id: 1, text: 'Ask about scope', person: 'PM', due: null, itemId: null, doneOn: null },
    { id: 2, text: 'Ask about scope', person: 'PM', due: '2026-12-18', itemId: project, doneOn: null },
  ]);
});

test('wrong follow up input is rejected on its field', () => {
  fails(() => add({ text: ' ' }), 'text');
  fails(() => add({ person: '' }), 'person');
  fails(() => add({ due: '2026-02-30' }), 'due');
  fails(() => add({ itemId: adhoc }), 'itemId');
  fails(() => add({ itemId: 99 }));
  fails(() => add({ id: 99 }));
  assert.deepEqual(all(), []);
});

test('changing a follow up keeps its done mark', () => {
  add();
  toggleFollowUp(db, { id: 1, done: true }, TODAY);
  add({ id: 1, text: 'New', due: '2026-12-20' });
  assert.deepEqual(all(), [{ id: 1, text: 'New', person: 'PM', due: '2026-12-20', itemId: null, doneOn: TODAY }]);
});

test('follow ups can be done, reopened and deleted', () => {
  add();
  toggleFollowUp(db, { id: 1, done: true }, TODAY);
  assert.equal(all()[0].doneOn, TODAY);
  toggleFollowUp(db, { id: 1, done: false }, TODAY);
  assert.equal(all()[0].doneOn, null);
  deleteFollowUp(db, { id: 1 });
  assert.deepEqual(all(), []);
  fails(() => deleteFollowUp(db, { id: 1 }));
});

test('deleting a project keeps its follow ups and action items', () => {
  add({ itemId: project });
  addAction(db, { engineerId: A, text: 'Write the doc' });
  updateAction(db, { id: 1, text: 'Write the doc', due: '', itemId: project });
  deleteItem(db, { id: project });
  assert.equal(all()[0].itemId, null);
  assert.equal(action().itemId, null);
});

test('action items can get a due date and project until their meeting closes', () => {
  addAction(db, { engineerId: A, text: 'Write the doc' });
  assert.deepEqual([action().due, action().itemId], [null, null]);
  updateAction(db, { id: 1, text: 'Write the release doc', due: '2026-12-17', itemId: project });
  assert.deepEqual([action().text, action().due, action().itemId], ['Write the release doc', '2026-12-17', project]);
  fails(() => updateAction(db, { id: 1, text: '', due: '', itemId: null }), 'text');
  fails(() => updateAction(db, { id: 1, text: 'x', due: '', itemId: adhoc }), 'itemId');
  toggleAction(db, { id: 1, done: true });
  closeMeeting(db, { id: openMeeting() }, TODAY);
  fails(() => updateAction(db, { id: 1, text: 'Other', due: '', itemId: null }));
  assert.equal(action().text, 'Write the release doc');
});

test('a result is filled in when the project is done or later', () => {
  assert.equal(item(project).result, '');
  fails(() => setResult(db, { id: project, result: 'Too early' }));
  finishItem(db, { id: project, doneOn: TODAY, result: ' Faster approval\nUsed by every team ' }, TODAY);
  assert.equal(item(project).result, 'Faster approval\nUsed by every team');
  setResult(db, { id: project, result: 'Correction' });
  assert.equal(item(project).result, 'Correction');
  setResult(db, { id: project, result: ' ' });
  assert.equal(item(project).result, '');
});

test('a result stays when the date changes without a result or the project reopens', () => {
  finishItem(db, { id: project, doneOn: TODAY, result: 'Finished' }, TODAY);
  finishItem(db, { id: project, doneOn: '2026-12-14' }, TODAY);
  reopenItem(db, { id: project });
  assert.deepEqual([item(project).result, item(project).doneOn], ['Finished', null]);
});

test('adhoc work has no result', () => {
  finishItem(db, { id: adhoc, doneOn: TODAY }, TODAY);
  fails(() => setResult(db, { id: adhoc, result: 'x' }));
  fails(() => finishItem(db, { id: adhoc, doneOn: TODAY, result: 'x' }, TODAY));
});
