import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as links from '../server/links.js';
import { hideTask, pinTask, saveDoneStatuses, tickTask, unhideTask, unpinTask } from '../server/links.js';
import { openDb } from '../server/db.js';
import { deleteItem } from '../server/schedule.js';
import { readState } from '../server/state.js';

const TODAY = '2026-12-15';
const ANN = 'PHID-USER-ann';
const BOB = 'PHID-USER-bob';
const REFUSED = { message: 'This task cannot be added to that schedule.' };
const STATUSES = [
  { value: 'open', name: 'Open', open: true }, { value: 'resolved', name: 'Resolved', open: false },
  { value: 'done', name: 'Done', open: false }, { value: 'wontfix', name: 'Wontfix', open: false },
];

let db;
const notMapped = () => readState(db).phab.notMapped;
const tasks = (rows) => rows.map((r) => r.task);
const steps = (itemId) => readState(db).items.find((i) => i.id === itemId).steps.map((s) => s.phab?.task ?? s.text);
const task = (id, owner, o = '') => `(${id}, 'PHID-TASK-${id}', 'Task ${id}', 'open', 'Open', 1, ${owner ? `'${owner}'` : 'NULL'}, '2026-12-01T03:00:00.000Z', '2026-12-10T03:00:00.000Z'${o})`;

/**
 * Ann: 1 project on epic T1000, 2 manual project, 5 done manual project, 6 on-call turn.
 * Bob: 3 manual project, 4 project on epic T2000.
 * T1001 and T1005 are leaves of T1000; T1005 has no assignee. T1101 (Ann) and T1102 (Bob) are outside any epic.
 */
beforeEach(() => {
  db = openDb(':memory:');
  db.exec(`
    INSERT INTO engineers (name, phab_username, phab_phid) VALUES ('Ann', 'ann', '${ANN}'), ('Bob', 'bob', '${BOB}');
    INSERT INTO okrs (code, name) VALUES ('OKR-1', 'Payments');
    INSERT INTO types (name, color, oncall) VALUES ('On-call', '#336699', 1);
    INSERT INTO items (id, type_id, okr_id, title, engineer_id, start, planned_end, current_end, estimate, phab_task, phab_checklist, done_on) VALUES
      (1, 1, 1, 'Epic Ann', 1, '2026-12-01', '2026-12-20', '2026-12-20', 5, 'T1000', 'epic', NULL),
      (2, 1, 1, 'Manual Ann', 1, '2026-12-01', '2026-12-20', '2026-12-20', 5, NULL, NULL, NULL),
      (3, 1, 1, 'Manual Bob', 2, '2026-12-01', '2026-12-20', '2026-12-20', 5, NULL, NULL, NULL),
      (4, 1, 1, 'Epic Bob', 2, '2026-12-01', '2026-12-20', '2026-12-20', 5, 'T2000', 'epic', NULL),
      (5, 1, 1, 'Done Ann', 1, '2026-12-01', '2026-12-10', '2026-12-10', 5, NULL, NULL, '2026-12-10'),
      (6, 4, NULL, 'On-call Ann', 1, '2026-12-14', '2026-12-18', '2026-12-18', 5, NULL, NULL, NULL);
    INSERT INTO steps (item_id, position, text) VALUES (2, 0, 'Write plan'), (2, 1, 'Check data');
    INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on) VALUES
      ${[task(1000), task(2000), task(1001, ANN), task(1005), task(1101, ANN), task(1102, BOB)].join(', ')};
    INSERT INTO phab_subtasks (epic_id, task_id, depth, leaf) VALUES (1000, 1001, 1, 1), (1000, 1005, 1, 1);
    UPDATE phab_meta SET read_at = '2026-12-15T02:00:00.000Z', statuses = '${JSON.stringify(STATUSES)}';`);
});
afterEach(() => db.close());

test('links exports only commands', () => {
  assert.deepEqual(Object.keys(links).sort(), ['hideTask', 'pinTask', 'saveDoneStatuses', 'setChecklistSource', 'tickTask', 'unhideTask', 'unpinTask']);
});

test('hide and unhide move a task between groups', () => {
  assert.deepEqual(tasks(notMapped().outside), ['T1101', 'T1102']);
  hideTask(db, { task: 'T1101' }, TODAY);
  assert.deepEqual(tasks(notMapped().outside), ['T1102']);
  assert.deepEqual(notMapped().hidden.map((r) => [r.task, r.hiddenOn]), [['T1101', TODAY]]);
  assert.deepEqual({ ...db.prepare('SELECT owner_phid FROM phab_hidden').get() }, { owner_phid: ANN });
  hideTask(db, { task: 't1005' }, TODAY);
  assert.deepEqual(tasks(notMapped().noAssignee), []);
  unhideTask(db, { task: 'T1101' });
  unhideTask(db, { task: 'T1005' });
  assert.deepEqual(tasks(notMapped().outside), ['T1101', 'T1102']);
  assert.deepEqual(tasks(notMapped().noAssignee), ['T1005']);
  assert.deepEqual(notMapped().hidden, []);
});

test('only open hidden tasks are listed as hidden', () => {
  hideTask(db, { task: 'T1101' }, TODAY);
  hideTask(db, { task: 'T1102' }, TODAY);
  db.exec("UPDATE phab_tasks SET status = 'resolved', status_name = 'Resolved', open = 0 WHERE id = 1102");
  assert.deepEqual(tasks(notMapped().hidden), ['T1101']);
});

test('a task must be in the copy to be hidden or pinned', () => {
  assert.throws(() => hideTask(db, { task: 'T9999' }, TODAY), { message: 'Phabricator has no task T9999' });
  assert.throws(() => pinTask(db, { task: 'T9999', itemId: 2 }, TODAY), { message: 'Phabricator has no task T9999' });
  assert.throws(() => hideTask(db, { task: 'nine' }, TODAY), { message: 'Write T followed by digits, such as T12345.' });
});

test('a group B subtask can be added to a project on its epic', () => {
  pinTask(db, { task: 'T1005', itemId: 1 }, TODAY);
  assert.deepEqual(steps(1), ['T1001', 'T1005']);
  assert.deepEqual(notMapped().noAssignee, []);
  assert.deepEqual({ ...db.prepare('SELECT task_id, item_id, created_on FROM phab_pins').get() }, { task_id: 1005, item_id: 1, created_on: TODAY });
});

test("a group A task can be added to the owner's manual project", () => {
  pinTask(db, { task: 'T1101', itemId: 2 }, TODAY);
  assert.deepEqual(steps(2), ['Write plan', 'Check data', 'T1101']);
  assert.deepEqual(tasks(notMapped().outside), ['T1102']);
});

test('pins follow the rules', () => {
  assert.throws(() => pinTask(db, { task: 'T1101', itemId: 5 }, TODAY), REFUSED, 'a done project');
  assert.throws(() => pinTask(db, { task: 'T1101', itemId: 3 }, TODAY), REFUSED, "another engineer's manual project");
  assert.throws(() => pinTask(db, { task: 'T1005', itemId: 4 }, TODAY), REFUSED, 'a project on another epic');
  assert.throws(() => pinTask(db, { task: 'T1101', itemId: 1 }, TODAY), REFUSED, 'an epic project whose tree lacks the task');
  assert.throws(() => pinTask(db, { task: 'T1001', itemId: 2 }, TODAY), REFUSED, 'a manual project for a task in a linked tree');
  assert.throws(() => pinTask(db, { task: 'T1005', itemId: 2 }, TODAY), REFUSED, 'a manual project for a task with no owner');
  db.exec(`INSERT INTO items (id, type_id, okr_id, title, engineer_id, start, planned_end, current_end, estimate, phab_task, phab_checklist)
      VALUES (7, 1, 1, 'Epic Bob too', 2, '2026-12-01', '2026-12-20', '2026-12-20', 5, 'T1000', 'epic');
    INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on) VALUES ${task(1003)};
    INSERT INTO phab_subtasks (epic_id, task_id, depth, leaf) VALUES (1000, 1003, 1, 0);
    UPDATE items SET phab_task = 'T1101' WHERE id = 3;`);
  assert.throws(() => pinTask(db, { task: 'T1001', itemId: 7 }, TODAY), REFUSED, "another engineer's mapped leaf");
  assert.throws(() => pinTask(db, { task: 'T1003', itemId: 1 }, TODAY), REFUSED, 'a container task');
  assert.throws(() => pinTask(db, { task: 'T1001', itemId: 6 }, TODAY), REFUSED, 'an on-call pin of an already mapped leaf');
  assert.throws(() => pinTask(db, { task: 'T1101', itemId: 6 }, TODAY), REFUSED, "an item's own task");
  pinTask(db, { task: 'T1005', itemId: 7 }, TODAY);
  db.exec("UPDATE items SET done_on = '2026-12-14' WHERE id = 1");
  assert.throws(() => pinTask(db, { task: 'T1005', itemId: 1 }, TODAY), REFUSED, 'a done epic project');
  assert.deepEqual(db.prepare('SELECT task_id, item_id FROM phab_pins').all().map((r) => [r.task_id, r.item_id]), [[1005, 7]]);
});

test("an on-call turn of the owner's engineer takes any of their tasks, done or not", () => {
  pinTask(db, { task: 'T1101', itemId: 6 }, TODAY);
  assert.deepEqual(steps(6), ['T1101']);
  assert.throws(() => pinTask(db, { task: 'T1102', itemId: 6 }, TODAY), REFUSED, "another engineer's turn");
  assert.throws(() => pinTask(db, { task: 'T1005', itemId: 6 }, TODAY), REFUSED, 'a task with no owner');
  db.exec(`UPDATE items SET done_on = '2026-12-14' WHERE id = 6;
    INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on) VALUES ${task(1103, ANN)};`);
  pinTask(db, { task: 'T1103', itemId: 6 }, TODAY);
  assert.deepEqual(steps(6), ['T1101', 'T1103']);
});

test('a new pin replaces the old one', () => {
  pinTask(db, { task: 'T1101', itemId: 2 }, TODAY);
  pinTask(db, { task: 'T1101', itemId: 6 }, TODAY);
  assert.deepEqual(db.prepare('SELECT task_id, item_id FROM phab_pins').all().map((r) => [r.task_id, r.item_id]), [[1101, 6]]);
  assert.deepEqual(steps(2), ['Write plan', 'Check data']);
});

test('deleting the item frees its pins', () => {
  pinTask(db, { task: 'T1101', itemId: 2 }, TODAY);
  deleteItem(db, { id: 2 });
  assert.deepEqual(db.prepare('SELECT * FROM phab_pins').all(), []);
  assert.deepEqual(tasks(notMapped().outside), ['T1101', 'T1102']);
});

test('unpin returns the task to Not mapped', () => {
  pinTask(db, { task: 'T1005', itemId: 1 }, TODAY);
  unpinTask(db, { task: 'T1005' });
  assert.deepEqual(tasks(notMapped().noAssignee), ['T1005']);
  assert.deepEqual(steps(1), ['T1001']);
});

test('done statuses need one closed status', () => {
  db.exec("UPDATE phab_tasks SET status = 'done', status_name = 'Done', open = 0 WHERE id = 1001");
  assert.deepEqual(steps(1), [], 'a closed status that is not done is left out');
  assert.throws(() => saveDoneStatuses(db, { list: [] }), { message: 'Choose at least one status.' });
  assert.throws(() => saveDoneStatuses(db, { list: 'resolved' }), { message: 'Choose at least one status.' });
  assert.throws(() => saveDoneStatuses(db, { list: ['open'] }), { message: 'Only closed statuses can count as done.' });
  assert.throws(() => saveDoneStatuses(db, { list: ['resolved', 'gone'] }), { message: 'Only closed statuses can count as done.' });
  assert.deepEqual(readState(db).phab.doneStatuses, ['resolved']);
  saveDoneStatuses(db, { list: ['resolved', 'done'] });
  assert.deepEqual(readState(db).phab.doneStatuses, ['resolved', 'done']);
  const step = readState(db).items.find((i) => i.id === 1).steps.find((s) => s.id === 'T1001');
  assert.equal(step.done, true);
});

test('a tick is kept per project, keeps its first date, and goes with its project', () => {
  const step = () => readState(db).items.find((i) => i.id === 1).steps.find((x) => x.id === 'T1001');
  assert.equal(step().done, false);
  tickTask(db, { itemId: 1, task: 'T1001', done: true }, TODAY);
  assert.deepEqual([step().done, step().phab.tickedOn], [true, TODAY]);
  tickTask(db, { itemId: 1, task: 't1001', done: true }, '2026-12-16');
  assert.equal(step().phab.tickedOn, TODAY);
  tickTask(db, { itemId: 1, task: 'T1001', done: false }, TODAY);
  assert.equal(step().done, false);
  assert.throws(() => tickTask(db, { itemId: 1, task: 'T9999', done: true }, TODAY), { message: 'Phabricator has no task T9999' });
  assert.throws(() => tickTask(db, { itemId: 99, task: 'T1001', done: true }, TODAY));
  tickTask(db, { itemId: 1, task: 'T1001', done: true }, TODAY);
  deleteItem(db, { id: 1 });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM phab_ticks').get().n, 0);
});
