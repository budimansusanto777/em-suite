import test from 'node:test';
import assert from 'node:assert/strict';
import { mapPhab } from '../shared/phab.js';
import { openDb } from '../server/db.js';
import { readState } from '../server/state.js';

const A = 'PHID-USER-a';
const B = 'PHID-USER-b';
let n = 0;
const task = (id, o = {}) => ({
  id, title: `Task ${id}`, status: 'open', statusName: 'Open', open: true, ownerPhid: null,
  createdOn: `2026-12-0${1 + (n++ % 5)}T03:00:00.000Z`, modifiedOn: '2026-12-10T03:00:00.000Z', closedOn: null, ...o,
});
const resolved = (id, o) => task(id, { status: 'resolved', statusName: 'Resolved', open: false, closedOn: '2026-12-12T03:00:00.000Z', ...o });
const leaf = (taskId) => ({ epicId: 1000, taskId, depth: 1, leaf: true });

function world(o = {}) {
  return {
    engineers: [{ id: 1, phid: A }, { id: 2, phid: B }],
    items: [{ id: 1, engineerId: 1, typeId: 1, okrId: 1, phabTask: 'T1000', phabChecklist: 'epic', doneOn: null, steps: [] }],
    tasks: [task(1000), resolved(1001, { ownerPhid: A }), task(1002, { ownerPhid: A, modifiedOn: '2026-12-14T03:00:00.000Z' }), task(1003, { ownerPhid: A }), task(1004, { ownerPhid: B })],
    subtasks: [leaf(1001), leaf(1002), { epicId: 1000, taskId: 1003, depth: 1, leaf: false }, leaf(1004)],
    pins: [], hidden: [], doneStatuses: ['resolved'], ...o,
  };
}
const ids = (steps) => steps.map((s) => s.id);

test('epic project gets its engineer leaf tasks', () => {
  const { steps } = mapPhab(world());
  assert.deepEqual(ids(steps.get(1)), ['T1001', 'T1002']);
  assert.deepEqual(steps.get(1).map((s) => s.done), [true, false]);
  assert.equal(steps.get(1)[0].phab.resolvedOn.length, 10);
  assert.equal(steps.get(1)[1].phab.resolvedOn, null);
});

test('a reassignment moves the step', () => {
  const w = world();
  w.tasks.find((t) => t.id === 1002).ownerPhid = B;
  w.items.push({ id: 2, engineerId: 2, phabTask: 'T1000', phabChecklist: 'epic', steps: [] });
  const { steps } = mapPhab(w);
  assert.ok(ids(steps.get(2)).includes('T1002'));
  assert.ok(!ids(steps.get(1)).includes('T1002'));
});

test('closed but not done is left out', () => {
  const w = world();
  w.tasks.push(task(1005, { status: 'wontfix', statusName: 'Wontfix', open: false, ownerPhid: A }), task(1006, { status: 'done', statusName: 'Done', open: false, ownerPhid: A, closedOn: '2026-12-13T03:00:00.000Z' }));
  w.subtasks.push(leaf(1005), leaf(1006));
  assert.ok(!ids(mapPhab(w).steps.get(1)).includes('T1005'));
  assert.ok(!ids(mapPhab(w).steps.get(1)).includes('T1006'));
  const s = mapPhab({ ...w, doneStatuses: ['resolved', 'done'] }).steps.get(1);
  assert.equal(s.find((x) => x.id === 'T1006').done, true);
});

test('task item is its own one step', () => {
  const w = world({ items: [{ id: 3, engineerId: 1, phabTask: 'T1101', phabChecklist: 'task', steps: [{ id: 9, text: 'm', done: false }] }], tasks: [task(1101)], subtasks: [] });
  assert.deepEqual(ids(mapPhab(w).steps.get(3)), ['T1101']);
});

test('pins add after manual steps', () => {
  const w = world({ items: [{ id: 4, engineerId: 1, phabTask: null, phabChecklist: null, steps: [{ id: 5, text: 'Rota', done: true }] }], tasks: [task(1101)], subtasks: [], pins: [{ taskId: 1101, itemId: 4 }] });
  assert.deepEqual(ids(mapPhab(w).steps.get(4)), [5, 'T1101']);
});

test('items without checklist or pins are absent', () => {
  const w = world({ items: [{ id: 4, engineerId: 1, phabTask: 'T7', phabChecklist: null, steps: [] }] });
  assert.equal(mapPhab(w).steps.has(4), false);
});

test('group A: engineer task outside linked trees', () => {
  const w = world({ items: [], tasks: [task(1101, { ownerPhid: A })], subtasks: [] });
  const { outside } = mapPhab(w).notMapped;
  assert.equal(outside.length, 1);
  assert.deepEqual({ task: outside[0].task, engineerId: outside[0].engineerId, assigned: outside[0].assigned, epic: outside[0].epic }, { task: 'T1101', engineerId: 1, assigned: true, epic: null });
});

test('group A leaves out item tasks, tree tasks, pins and hidden', () => {
  const w = world({
    items: [{ id: 1, engineerId: 1, phabTask: 'T1000', phabChecklist: 'epic', steps: [] }, { id: 2, engineerId: 1, phabTask: 'T1101', phabChecklist: null, steps: [] }],
    tasks: [task(1000), task(1101, { ownerPhid: A }), task(1102, { ownerPhid: A }), task(1103, { ownerPhid: A }), task(1104, { ownerPhid: A })],
    subtasks: [leaf(1102)], pins: [{ taskId: 1103, itemId: 2 }], hidden: [{ taskId: 1104, hiddenOn: '2026-12-15' }],
  });
  const { notMapped } = mapPhab(w);
  assert.deepEqual(notMapped.outside, []);
  assert.deepEqual(notMapped.hidden.map((r) => r.task), ['T1104']);
  assert.equal(notMapped.hidden[0].hiddenOn, '2026-12-15');
});

test('group B: open leaf with no assignee, a non-engineer, or an engineer without a project', () => {
  const w = world({
    tasks: [task(1000), task(2001), task(2002, { ownerPhid: 'PHID-USER-x' }), task(2003, { ownerPhid: B })],
    subtasks: [leaf(2001), leaf(2002), leaf(2003)],
  });
  const { noAssignee } = mapPhab(w).notMapped;
  assert.equal(noAssignee.length, 3);
  assert.ok(noAssignee.every((r) => r.epic === 'T1000'));
  assert.deepEqual(noAssignee.map((r) => [r.task, r.assigned]).sort(), [['T2001', false], ['T2002', true], ['T2003', true]]);
});

test('last update is the latest modified step', () => {
  const { last } = mapPhab(world());
  assert.equal(last.get(1).task, 'T1002');
  assert.match(last.get(1).on, /^2026-12-1[34]$/);
});

test('steps come from the copy even when not configured', () => {
  const db = openDb(':memory:');
  db.exec(`
    INSERT INTO engineers (name, phab_phid) VALUES ('E', 'PHID-USER-a');
    INSERT INTO types (name, color) VALUES ('OKR', '#000');
    INSERT INTO items (type_id, title, engineer_id, start, planned_end, current_end, estimate, phab_task, phab_checklist)
      VALUES (1, 'P', 1, '2026-12-01', '2026-12-20', '2026-12-20', 5, 'T1000', 'epic');
    INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on, closed_on)
      VALUES (1001, 'PHID-TASK-1', 'Leaf', 'resolved', 'Resolved', 0, 'PHID-USER-a', '2026-12-01T03:00:00.000Z', '2026-12-10T03:00:00.000Z', '2026-12-10T03:00:00.000Z');
    INSERT INTO phab_subtasks VALUES (1000, 1001, 1, 1);
  `);
  const state = readState(db, { configured: false });
  assert.equal(state.phab.configured, false);
  assert.deepEqual(state.items[0].steps.map((s) => s.id), ['T1001']);
  assert.equal(state.items[0].phabLast.task, 'T1001');
  assert.ok(!JSON.stringify(state).includes('PHID-USER-a'));
});

const leafIn = (epicId, taskId) => ({ epicId, taskId, depth: 1, leaf: true });
const twoTrees = (o = {}) => world({
  items: [
    { id: 1, engineerId: 1, phabTask: 'T1000', phabChecklist: 'epic', steps: [] },
    { id: 2, engineerId: 2, phabTask: 'T1500', phabChecklist: 'epic', steps: [] },
  ],
  tasks: [task(1000), task(1500), task(3001, { ownerPhid: B })],
  subtasks: [leafIn(1000, 3001), leafIn(1500, 3001)], ...o,
});

test('a task in two trees is mapped when the owner has a project on the second', () => {
  const { steps, notMapped } = mapPhab(twoTrees());
  assert.deepEqual(notMapped.noAssignee, []);
  assert.deepEqual(ids(steps.get(2)), ['T3001']);
});

test('a task in two trees with no project on either goes to group B with the first epic', () => {
  const { notMapped } = mapPhab(twoTrees({ items: [{ id: 1, engineerId: 1, phabTask: 'T1000', phabChecklist: 'epic', steps: [] }, { id: 2, engineerId: 1, phabTask: 'T1500', phabChecklist: 'epic', steps: [] }] }));
  assert.deepEqual(notMapped.noAssignee.map((r) => [r.task, r.epic]), [['T3001', 'T1000']]);
});

test('a pinned leaf, a container and closed tasks stay out of the groups', () => {
  const w = world({
    tasks: [task(1000), task(2001), task(2002), resolved(2003), resolved(2004, { ownerPhid: A }), task(2005)],
    subtasks: [leaf(2001), { epicId: 1000, taskId: 2002, depth: 1, leaf: false }, leaf(2003)],
    pins: [{ taskId: 2001, itemId: 1 }],
  });
  const { notMapped } = mapPhab(w);
  assert.deepEqual(notMapped.noAssignee, []);
  assert.deepEqual(notMapped.outside, []);
});

test('rows are sorted by creation date and then task number', () => {
  const at = (id, createdOn) => task(id, { ownerPhid: A, createdOn });
  const w = world({ items: [], tasks: [at(1203, '2026-12-02T03:00:00.000Z'), at(1202, '2026-12-03T03:00:00.000Z'), at(1201, '2026-12-03T03:00:00.000Z')], subtasks: [] });
  assert.deepEqual(mapPhab(w).notMapped.outside.map((r) => r.task), ['T1203', 'T1201', 'T1202']);
});

test('a manual item with no pins keeps its manual steps through readState', () => {
  const db = openDb(':memory:');
  db.exec(`
    INSERT INTO engineers (name) VALUES ('E');
    INSERT INTO types (name, color) VALUES ('OKR', '#000');
    INSERT INTO items (type_id, title, engineer_id, start, planned_end, current_end, estimate) VALUES (1, 'M', 1, '2026-12-01', '2026-12-20', '2026-12-20', 5);
    INSERT INTO steps (item_id, text, done, position) VALUES (1, 'Manual', 0, 1);
  `);
  assert.deepEqual(readState(db).items[0].steps.map((s) => s.text), ['Manual']);
});

test('group B leaves out a leaf that is an item task', () => {
  const w = world({
    items: [{ id: 1, engineerId: 1, phabTask: 'T1000', phabChecklist: 'epic', steps: [] }, { id: 2, engineerId: 2, phabTask: 'T2001', phabChecklist: 'task', steps: [] }],
    tasks: [task(1000), task(2001)], subtasks: [leaf(2001)],
  });
  assert.deepEqual(mapPhab(w).notMapped.noAssignee, []);
});

test('an epic leaf that is an adhoc task counts on the adhoc only', () => {
  const w = world();
  w.items.push({ id: 2, engineerId: 1, phabTask: 'T1002', phabChecklist: 'task', steps: [] });
  const { steps } = mapPhab(w);
  assert.deepEqual(ids(steps.get(1)), ['T1001']);
  assert.deepEqual(ids(steps.get(2)), ['T1002']);
});

test('a plain task link does not take a leaf off the epic checklist', () => {
  const w = world();
  w.items.push({ id: 2, engineerId: 1, phabTask: 'T1002', phabChecklist: null, steps: [] });
  assert.deepEqual(ids(mapPhab(w).steps.get(1)), ['T1001', 'T1002']);
});

test('only a task added by hand is marked pinned', () => {
  const w = world({
    items: [
      { id: 1, engineerId: 1, phabTask: 'T1000', phabChecklist: 'epic', steps: [] },
      { id: 2, engineerId: 1, phabTask: 'T1101', phabChecklist: 'task', steps: [] },
    ],
    tasks: [task(1000), task(1001, { ownerPhid: A }), task(1005), task(1101), task(1102)],
    subtasks: [leaf(1001), leaf(1005)],
    pins: [{ taskId: 1005, itemId: 1 }, { taskId: 1102, itemId: 2 }],
  });
  const pinned = (itemId) => mapPhab(w).steps.get(itemId).map((s) => [s.id, s.phab.pinned === true]);
  assert.deepEqual(pinned(1), [['T1001', false], ['T1005', true]]);
  assert.deepEqual(pinned(2), [['T1101', false], ['T1102', true]]);
});

test('a tick marks an open step done for that project only', () => {
  const w = world({ ticks: [{ itemId: 1, taskId: 1002, tickedOn: '2026-12-14' }] });
  const { steps } = mapPhab(w);
  assert.deepEqual(steps.get(1).map((s) => s.done), [true, true]);
  assert.equal(steps.get(1)[1].phab.tickedOn, '2026-12-14');
  assert.equal(steps.get(1)[0].phab.tickedOn, undefined);
});

test('a reassigned step arrives unticked, and the tick returns with the task', () => {
  const w = world({ ticks: [{ itemId: 1, taskId: 1002, tickedOn: '2026-12-14' }] });
  w.tasks.find((t) => t.id === 1002).ownerPhid = B;
  w.items.push({ id: 2, engineerId: 2, phabTask: 'T1000', phabChecklist: 'epic', steps: [] });
  let { steps } = mapPhab(w);
  assert.deepEqual(ids(steps.get(1)), ['T1001']);
  assert.deepEqual(steps.get(2).map((s) => [s.id, s.done]), [['T1002', false], ['T1004', false]]);
  w.tasks.find((t) => t.id === 1002).ownerPhid = A;
  ({ steps } = mapPhab(w));
  assert.deepEqual(steps.get(1).map((s) => [s.id, s.done]), [['T1001', true], ['T1002', true]]);
});

test('a pinned step keeps its tick when the assignee changes', () => {
  const w = world({ pins: [{ taskId: 1004, itemId: 1 }], ticks: [{ itemId: 1, taskId: 1004, tickedOn: '2026-12-13' }] });
  w.tasks.find((t) => t.id === 1004).ownerPhid = null;
  const { steps } = mapPhab(w);
  assert.deepEqual(steps.get(1).find((s) => s.id === 'T1004').done, true);
});
