import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFakePhab } from './fake-phab.js';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';
import { readState } from '../server/state.js';
import { refresh, clearPhabCache } from '../server/phab/refresh.js';

const TODAY = '2026-12-15';
const ANN = 'PHID-USER-ann';
const BOB = 'PHID-USER-bob';
const at = (y, m, d) => new Date(y, m - 1, d, 12).getTime() / 1000;
const T = (id, o = {}) => ({ id, title: `Task ${id}`, created: at(2026, 12, 1), modified: at(2026, 12, 10), ...o });
const TREE = [T(1000), T(1001, { parent: 1000, owner: ANN }), T(1002, { parent: 1000, owner: ANN }),
  T(1003, { parent: 1000, owner: ANN }), T(1004, { parent: 1003, owner: ANN })];

let dir, db, fake;
const cfg = () => ({ url: fake.url, token: 'test-token-not-real' });
const steps = (itemId = 1) => readState(db).items.find((i) => i.id === itemId).steps.map((s) => s.id);
const ids = (table) => db.prepare(`SELECT ${table === 'phab_tasks' ? 'id' : 'task_id'} AS id FROM ${table} ORDER BY id`).all().map((r) => r.id);

async function setup(fakeOptions = {}, sql = '') {
  fake = await startFakePhab({ users: [{ username: 'ann', phid: ANN }, { username: 'bob', phid: BOB }], tasks: TREE, ...fakeOptions });
  db.exec(`
    INSERT INTO engineers (name, phab_username, phab_phid) VALUES ('Ann', 'ann', '${ANN}'), ('Bob', 'bob', '${BOB}');
    INSERT INTO semesters (name, start, end) VALUES ('S2', '2026-07-01', '2026-12-31');
    INSERT INTO items (type_id, title, engineer_id, start, planned_end, current_end, estimate, phab_task, phab_checklist)
      VALUES (1, 'Epic', 1, '2026-12-01', '2026-12-20', '2026-12-20', 5, 'T1000', 'epic');
    ${sql}`);
}

beforeEach(() => {
  clearPhabCache();
  dir = mkdtempSync(join(tmpdir(), 'ems-'));
  db = openDb(join(dir, 'a.db'));
});
afterEach(async () => {
  await fake?.close();
  fake = null;
  db.close();
  rmSync(dir, { recursive: true });
});

test('refresh writes the copy and read time', async () => {
  await setup();
  await refresh(db, cfg(), TODAY);
  assert.deepEqual(steps(), ['T1001', 'T1002', 'T1004']);
  const { phab } = readState(db);
  assert.ok(phab.readAt);
  assert.equal(phab.error, null);
  assert.ok(phab.statuses.some((s) => s.value === 'resolved' && s.open === false));
  assert.ok(phab.statuses.some((s) => s.value === 'open' && s.open === true));
});

test('refresh keeps the old copy when Phabricator fails', async () => {
  await setup();
  await refresh(db, cfg(), TODAY);
  const before = readState(db).phab.readAt;
  fake.fail('error');
  await refresh(db, cfg(), TODAY);
  assert.deepEqual(steps(), ['T1001', 'T1002', 'T1004']);
  const { phab } = readState(db);
  assert.match(phab.error, /^Phabricator refused/);
  assert.equal(phab.readAt, before);
});

test('an unreachable Phabricator is recorded without throwing', async () => {
  await setup();
  await fake.close();
  await refresh(db, cfg(), TODAY);
  fake = null;
  assert.equal(readState(db).phab.error, 'Phabricator could not be reached.');
});

test('two refreshes at the same time read once', async () => {
  await setup();
  await Promise.all([refresh(db, cfg(), TODAY), refresh(db, cfg(), TODAY)]);
  assert.equal(fake.calls.filter((c) => c.method === 'maniphest.querystatuses').length, 1);
  assert.equal(fake.calls.filter((c) => c.method === 'conduit.query').length, 1);
});

test('old backlog stays out', async () => {
  await setup({ tasks: [...TREE, T(2001, { owner: ANN, created: at(2026, 6, 30) }), T(2002, { owner: ANN, created: at(2026, 7, 1) })] });
  await refresh(db, cfg(), TODAY);
  assert.ok(!ids('phab_tasks').includes(2001));
  const outside = readState(db).phab.notMapped.outside.map((r) => r.task);
  assert.ok(outside.includes('T2002'));
  assert.ok(!outside.includes('T2001'));
});

test('without a semester the backlog window is 90 days', async () => {
  await setup({ tasks: [...TREE, T(2001, { owner: ANN, created: at(2026, 9, 15) }), T(2002, { owner: ANN, created: at(2026, 9, 16) })] });
  db.exec('DELETE FROM semesters');
  await refresh(db, cfg(), TODAY);
  assert.ok(!ids('phab_tasks').includes(2001));
  assert.ok(ids('phab_tasks').includes(2002));
});

test('done items older than 14 days are not read but keep their steps', async () => {
  await setup({ tasks: [...TREE, T(3000), T(3001, { parent: 3000, owner: ANN, status: 'resolved' })] }, `
    INSERT INTO items (type_id, title, engineer_id, start, planned_end, current_end, estimate, phab_task, phab_checklist, done_on)
      VALUES (1, 'Old', 1, '2026-10-01', '2026-11-30', '2026-11-30', 5, 'T3000', 'epic', '2026-11-30');
    INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on, closed_on) VALUES
      (3000, 'PHID-TASK-3000', 'Old epic', 'open', 'Open', 1, NULL, '2026-10-01T03:00:00.000Z', '2026-11-30T03:00:00.000Z', NULL),
      (3001, 'PHID-TASK-3001', 'Old step', 'resolved', 'Resolved', 0, '${ANN}', '2026-10-01T03:00:00.000Z', '2026-11-30T03:00:00.000Z', '2026-11-30T03:00:00.000Z');
    INSERT INTO phab_subtasks VALUES (3000, 3001, 1, 1);`);
  await refresh(db, cfg(), TODAY);
  assert.deepEqual(steps(2), ['T3001']);
  const asks = (c) => [c.params.constraints?.ids, c.params.constraints?.phids, c.params.sourcePHIDs, c.params.phids]
    .some((list) => Array.isArray(list) && (list.includes(3000) || list.includes('PHID-TASK-3000')));
  assert.equal(fake.calls.some(asks), false);
});

test('a pin from group B is released when the task gets an engineer with a project there', async () => {
  await setup({ tasks: [...TREE, T(1005, { parent: 1000, owner: BOB })] }, `
    INSERT INTO items (type_id, title, engineer_id, start, planned_end, current_end, estimate, phab_task, phab_checklist)
      VALUES (1, 'Epic Bob', 2, '2026-12-01', '2026-12-20', '2026-12-20', 5, 'T1000', 'epic');
    INSERT INTO phab_pins (task_id, item_id, created_on) VALUES (1005, 1, '2026-12-10');`);
  await refresh(db, cfg(), TODAY);
  assert.deepEqual(ids('phab_pins'), []);
  assert.ok(steps(2).includes('T1005'));
  assert.ok(!steps(1).includes('T1005'));
});

test('an on-call pin stays when the task is reassigned', async () => {
  await setup({ tasks: [...TREE, T(4001, { parent: 1000, owner: BOB })] }, `
    INSERT INTO types (name, color, oncall) VALUES ('On-call', '#123456', 1);
    INSERT INTO items (type_id, title, engineer_id, start, planned_end, current_end, estimate, phab_task, phab_checklist)
      VALUES (1, 'Epic Bob', 2, '2026-12-01', '2026-12-20', '2026-12-20', 5, 'T1000', 'epic');
    INSERT INTO items (type_id, title, engineer_id, start, planned_end, current_end, estimate)
      VALUES (4, 'On-call', 1, '2026-12-07', '2026-12-11', '2026-12-11', 5);
    INSERT INTO phab_pins (task_id, item_id, created_on) VALUES (4001, 3, '2026-12-10');`);
  await refresh(db, cfg(), TODAY);
  assert.deepEqual(ids('phab_pins'), [4001]);
  assert.ok(steps(3).includes('T4001'));
});

test('a hide resets when the owner changes', async () => {
  await setup({ tasks: [...TREE, T(5001, { owner: BOB }), T(5002, { owner: ANN })] }, `
    INSERT INTO phab_hidden (task_id, owner_phid, hidden_on) VALUES (5001, '${ANN}', '2026-12-10'), (5002, '${ANN}', '2026-12-10');`);
  await refresh(db, cfg(), TODAY);
  assert.deepEqual(ids('phab_hidden'), [5002]);
});

test('hidden tasks are read again, so a closed one is updated and a hide whose owner left is reset', async () => {
  await setup({ tasks: [...TREE, T(7001, { owner: ANN, status: 'resolved' }), T(7002, { owner: null }), T(7003, { owner: 'PHID-USER-other' })] }, `
    INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on, closed_on) VALUES
      (7001, 'PHID-TASK-7001', 'Task 7001', 'open', 'Open', 1, '${ANN}', '2026-12-01T03:00:00.000Z', '2026-12-01T03:00:00.000Z', NULL),
      (7002, 'PHID-TASK-7002', 'Task 7002', 'open', 'Open', 1, '${ANN}', '2026-12-01T03:00:00.000Z', '2026-12-01T03:00:00.000Z', NULL),
      (7003, 'PHID-TASK-7003', 'Task 7003', 'open', 'Open', 1, '${ANN}', '2026-12-01T03:00:00.000Z', '2026-12-01T03:00:00.000Z', NULL);
    INSERT INTO phab_hidden (task_id, owner_phid, hidden_on) VALUES (7001, '${ANN}', '2026-12-10'), (7002, '${ANN}', '2026-12-10'), (7003, '${ANN}', '2026-12-10');`);
  await refresh(db, cfg(), TODAY);
  assert.deepEqual({ ...db.prepare('SELECT status, open FROM phab_tasks WHERE id = 7001').get() }, { status: 'resolved', open: 0 });
  assert.deepEqual(ids('phab_hidden'), [7001]);
});

test('tasks no longer read are pruned unless something refers to them', async () => {
  await setup({}, `
    INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on, closed_on) VALUES
      (6001, 'PHID-TASK-6001', 'Gone', 'open', 'Open', 1, NULL, '2026-12-01T03:00:00.000Z', '2026-12-01T03:00:00.000Z', NULL),
      (6002, 'PHID-TASK-6002', 'Hidden', 'open', 'Open', 1, NULL, '2026-12-01T03:00:00.000Z', '2026-12-01T03:00:00.000Z', NULL);
    INSERT INTO phab_hidden (task_id, owner_phid, hidden_on) VALUES (6002, NULL, '2026-12-10');
    INSERT INTO phab_subtasks VALUES (1000, 6003, 1, 1);`);
  await refresh(db, cfg(), TODAY);
  const kept = ids('phab_tasks');
  assert.ok(!kept.includes(6001));
  assert.ok(kept.includes(6002));
  assert.deepEqual(db.prepare('SELECT task_id FROM phab_subtasks WHERE epic_id = 1000 ORDER BY task_id').all().map((r) => r.task_id),
    [1001, 1002, 1003, 1004]);
});

test('too old Phabricator', async () => {
  await setup({ methods: ['conduit.query', 'maniphest.querystatuses'] });
  await refresh(db, cfg(), TODAY);
  assert.equal(readState(db).phab.error, 'This Phabricator is too old for EM-Suite.');
});

test('refresh route needs setup and the same origin checks', async () => {
  fake = await startFakePhab({ tasks: TREE });
  const call = (server, headers, body = '{}') => new Promise((resolve, reject) => {
    const port = server.address().port;
    const all = { Host: `localhost:${port}`, 'Content-Type': 'application/json', Origin: `http://localhost:${port}`, ...headers(port) };
    for (const key of Object.keys(all)) if (all[key] === null) delete all[key];
    const req = request({ host: '127.0.0.1', port, method: 'POST', path: '/api/phab/refresh', headers: all }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(body);
  });
  const listen = async (phab) => {
    const server = createApp(db, { now: () => new Date(2026, 11, 15, 9), phab });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    return server;
  };
  const stop = (server) => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });

  const off = await listen(null);
  try {
    const res = await call(off, () => ({}));
    assert.equal(res.status, 400);
    assert.deepEqual(res.json, { error: 'Phabricator is not set up.' });
  } finally { await stop(off); }

  const on = await listen(cfg());
  try {
    assert.equal((await call(on, () => ({ Origin: null }))).status, 403);
    assert.equal((await call(on, () => ({ Origin: 'http://evil.test' }))).status, 403);
    assert.equal((await call(on, (port) => ({ Origin: `http://localhost:${port}`, 'Content-Type': 'text/plain' }))).status, 415);
    assert.equal(fake.calls.length, 0);
    const res = await call(on, () => ({}));
    assert.equal(res.status, 200);
    assert.equal(res.json.phab.configured, true);
    assert.ok(res.json.phab.readAt);
    assert.equal(res.json.phab.error, null);
  } finally { await stop(on); }
});
