import test from 'node:test';
import assert from 'node:assert/strict';
import { startFakePhab, DEFAULT_STATUSES } from './fake-phab.js';
import { ALLOWED } from '../server/phab/conduit.js';
import {
  readStatuses, readMethods, readUsers, readUsersByPhid, readTasks, readOpenAssigned, readTree,
} from '../server/phab/read.js';

const cfg = (fake) => ({ url: fake.url, token: 'test-token-not-real' });
const T = (id, extra = {}) => ({ id, title: `Task ${id}`, created: 1700000000, modified: 1700000100, ...extra });
const treeTasks = () => [T(1), T(10, { parent: 1 }), T(11, { parent: 1 }), T(20, { parent: 11 }),
  T(21, { parent: 11 }), T(30, { parent: 21 }), T(40, { parent: 30 })];
const expected = [
  { phid: 'PHID-TASK-10', depth: 1, leaf: true },
  { phid: 'PHID-TASK-11', depth: 1, leaf: false },
  { phid: 'PHID-TASK-20', depth: 2, leaf: true },
  { phid: 'PHID-TASK-21', depth: 2, leaf: false },
  { phid: 'PHID-TASK-30', depth: 3, leaf: true },
];

test('readTree finds a nested tree with leaves', async () => {
  const fake = await startFakePhab({ tasks: treeTasks() });
  try {
    const map = await readTree(cfg(fake), ['PHID-TASK-1'], new Set(ALLOWED));
    assert.deepEqual(map.get('PHID-TASK-1'), expected);
  } finally { await fake.close(); }
});

test('readTree uses maniphest.query when edge.search is missing', async () => {
  const fake = await startFakePhab({ tasks: treeTasks() });
  try {
    const methods = new Set([...ALLOWED].filter((m) => m !== 'edge.search'));
    const map = await readTree(cfg(fake), ['PHID-TASK-1'], methods);
    assert.deepEqual(map.get('PHID-TASK-1'), expected);
    assert.equal(fake.calls.some((c) => c.method === 'edge.search'), false);
    assert.equal(fake.calls.some((c) => c.method === 'maniphest.query'), true);
  } finally { await fake.close(); }
});

test('readTree stops on a loop', async () => {
  const fake = await startFakePhab({ tasks: [T(1, { parent: 10 }), T(10, { parent: 1 })] });
  try {
    const map = await readTree(cfg(fake), ['PHID-TASK-1'], new Set(ALLOWED));
    assert.deepEqual(map.get('PHID-TASK-1'), [{ phid: 'PHID-TASK-10', depth: 1, leaf: true }]);
  } finally { await fake.close(); }
});

test('readTasks normalizes times and the closed date', async () => {
  const fake = await startFakePhab({
    users: [{ username: 'ann', phid: 'PHID-USER-ann' }],
    tasks: [T(5, { status: 'done', closed: 1700000500, owner: 'PHID-USER-ann' }), T(6, { status: 'done' }), T(7)],
  });
  try {
    const [a, b, c] = await readTasks(cfg(fake), { ids: [5, 6, 7], openStatuses: ['open', 'inprogress'] });
    assert.equal(a.closedOn, new Date(1700000500 * 1000).toISOString());
    assert.equal(a.createdOn, new Date(1700000000 * 1000).toISOString());
    assert.equal(a.ownerPhid, 'PHID-USER-ann');
    assert.equal(a.statusName, 'Done');
    assert.equal(b.closedOn, new Date(1700000100 * 1000).toISOString());
    assert.equal(c.closedOn, null);
    assert.equal(c.ownerPhid, null);
    const calls = fake.calls.length;
    assert.deepEqual(await readTasks(cfg(fake), {}), []);
    assert.equal(fake.calls.length, calls);
  } finally { await fake.close(); }
});

test('readStatuses marks open and closed', async () => {
  const fake = await startFakePhab();
  try {
    const list = await readStatuses(cfg(fake));
    assert.equal(list.find((s) => s.value === 'done').open, false);
    assert.equal(list.find((s) => s.value === 'inprogress').open, true);
    assert.deepEqual(list.find((s) => s.value === 'done'), { value: 'done', name: 'Done', open: false });
    assert.equal(list.length, Object.keys(DEFAULT_STATUSES.statusMap).length);
  } finally { await fake.close(); }
});

test('readMethods, readUsers and readOpenAssigned', async () => {
  const fake = await startFakePhab({
    users: [{ username: 'ann', phid: 'PHID-USER-ann' }, { username: 'bob', phid: 'PHID-USER-bob' }],
    tasks: [T(1, { owner: 'PHID-USER-ann' }), T(2, { owner: 'PHID-USER-ann', status: 'done' }), T(3, { owner: 'PHID-USER-bob' })],
  });
  try {
    assert.deepEqual(await readMethods(cfg(fake)), new Set(ALLOWED));
    assert.deepEqual([...await readUsers(cfg(fake), ['ann'])], [['ann', 'PHID-USER-ann']]);
    assert.deepEqual([...await readUsersByPhid(cfg(fake), ['PHID-USER-bob'])], [['PHID-USER-bob', 'bob']]);
    const open = await readOpenAssigned(cfg(fake), ['PHID-USER-ann'], ['open', 'inprogress']);
    assert.deepEqual(open.map((t) => t.id), [1]);
    const n = fake.calls.length;
    assert.equal((await readUsers(cfg(fake), [])).size, 0);
    assert.equal((await readUsersByPhid(cfg(fake), [])).size, 0);
    assert.deepEqual(await readOpenAssigned(cfg(fake), [], ['open']), []);
    assert.equal(fake.calls.length, n);
  } finally { await fake.close(); }
});
