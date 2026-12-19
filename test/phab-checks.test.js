import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFakePhab } from './fake-phab.js';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';
import { clearPhabCache, refresh } from '../server/phab/refresh.js';

const A = 'PHID-USER-a';
const B = 'PHID-USER-b';
const at = (y, m, d) => new Date(y, m - 1, d, 12).getTime() / 1000;
const T = (id, o = {}) => ({ id, title: `Task ${id}`, created: at(2026, 12, 1), modified: at(2026, 12, 10), ...o });
// T1003 is a container: it has a subtask of its own, so it is never a step.
const TASKS = [T(1000, { title: 'Epic' }), T(1001, { parent: 1000, owner: A }), T(1002, { parent: 1000, owner: A }),
  T(1003, { parent: 1000, owner: A }), T(1004, { parent: 1003 }), T(2000, { title: 'Other epic' })];

let dir, db, server, port, fake;
const now = () => new Date(2026, 11, 15, 9);

async function start(withPhab = true) {
  fake = await startFakePhab({ users: [{ username: 'engineer.a', phid: A }, { username: 'engineer.b', phid: B }], tasks: TASKS });
  db = openDb(join(dir, 'a.db'));
  server = createApp(db, { now, phab: withPhab ? { url: fake.url, token: 'test-token-not-real' } : null });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  port = server.address().port;
}
beforeEach(() => {
  clearPhabCache();
  dir = mkdtempSync(join(tmpdir(), 'ems-'));
});
afterEach(async () => {
  await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  await fake.close();
  db.close();
  rmSync(dir, { recursive: true });
});

function call(method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, text: data, json: () => JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const send = (name, args) => call('POST', '/api/command', {
  headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}` }, body: JSON.stringify({ name, args }),
});
const state = async () => (await call('GET', '/api/state')).json();
const row = (name, phabUsername) => ({ name, active: true, meetingDate: '2026-12-15', ...(phabUsername === undefined ? {} : { phabUsername }) });
const PROJECT = { typeId: 1, engineerId: 1, okrId: 1, title: 'P', start: '2026-12-01', end: '2026-12-31', priority: 'medium' };
const edit = (item, extra) => ({
  id: item.id, engineerId: item.engineerId, okrId: item.okrId, title: item.title, description: item.description,
  start: item.start, plannedEnd: item.plannedEnd, priority: item.priority, steps: [], ...extra,
});
const dbSteps = (itemId) => db.prepare('SELECT text, done FROM steps WHERE item_id = ? ORDER BY position, id').all(itemId)
  .map((s) => ({ ...s }));

async function engineerAndOkr(phabUsername = 'engineer.a') {
  assert.equal((await send('saveEngineers', { list: [row('A', phabUsername)] })).status, 200);
  assert.equal((await send('saveOkr', { code: 'O1', name: 'OKR' })).status, 200);
}

test('usernames are checked per row', async () => {
  await start();
  const res = await send('saveEngineers', { list: [row('A', 'engineer.a'), row('C', 'enginer.c')] });
  assert.equal(res.status, 400);
  assert.deepEqual(res.json(), { error: 'Phabricator has no user enginer.c', field: 'phabUsername', row: 1 });
  assert.deepEqual((await state()).engineers, []);
});

test('usernames cannot be checked when Phabricator is down', async () => {
  await start();
  fake.fail('error');
  const res = await send('saveEngineers', { list: [row('A', 'engineer.a')] });
  assert.equal(res.status, 400);
  assert.equal(res.json().error, 'Phabricator could not be reached, so the usernames were not checked. Nothing was saved.');
  assert.deepEqual((await state()).engineers, []);
});

test('a known username is stored and its phid stays on the server', async () => {
  await start();
  const res = await send('saveEngineers', { list: [row('A', 'engineer.a')] });
  assert.equal(res.status, 200);
  assert.equal(res.json().engineers[0].phabUsername, 'engineer.a');
  assert.ok(!res.text.includes('PHID-USER'));
  assert.equal(db.prepare('SELECT phab_phid FROM engineers').get().phab_phid, A);
});

test('an unchanged username is not read again and an empty one clears both columns', async () => {
  await start();
  await send('saveEngineers', { list: [row('A', 'engineer.a')] });
  fake.fail('error');
  const kept = await send('saveEngineers', { list: [{ id: 1, name: 'A2', active: true, phabUsername: 'engineer.a' }] });
  assert.equal(kept.status, 200);
  assert.equal(db.prepare('SELECT phab_phid FROM engineers').get().phab_phid, A);
  const cleared = await send('saveEngineers', { list: [{ id: 1, name: 'A2', active: true, phabUsername: '' }] });
  assert.equal(cleared.status, 200);
  assert.deepEqual({ ...db.prepare('SELECT phab_username, phab_phid FROM engineers').get() }, { phab_username: null, phab_phid: null });
});

test('two engineers cannot share a username', async () => {
  await start();
  await send('saveEngineers', { list: [row('A', 'engineer.a')] });
  const res = await send('saveEngineers', { list: [{ id: 1, name: 'A', active: true }, row('B', 'engineer.a')] });
  assert.equal(res.status, 400);
  assert.deepEqual(res.json(), { error: 'engineer.a is already used by A.', field: 'phabUsername', row: 1 });
});

test('a browser cannot send a phid of its own', async () => {
  await start(false);
  await send('saveEngineers', { list: [{ ...row('A', 'x'), phab: { username: 'x', phid: 'PHID-USER-x' } }], phabChecked: true });
  assert.deepEqual({ ...db.prepare('SELECT phab_username, phab_phid FROM engineers').get() }, { phab_username: null, phab_phid: null });
});

test('an epic project gets its checklist at once', async () => {
  await start();
  await engineerAndOkr();
  const res = await send('addItem', { ...PROJECT, epic: 't1000', steps: ['manual'] });
  assert.equal(res.status, 200);
  const item = res.json().items[0];
  assert.equal(item.phabTask, 'T1000');
  assert.equal(item.phabChecklist, 'epic');
  assert.deepEqual(item.steps.map((s) => s.id), ['T1001', 'T1002']);
  assert.deepEqual(dbSteps(item.id), []);
});

test('the same epic twice for one engineer is refused', async () => {
  await start();
  await engineerAndOkr();
  await send('addItem', { ...PROJECT, epic: 'T1000' });
  const res = await send('addItem', { ...PROJECT, title: 'Q', epic: 'T1000' });
  assert.equal(res.status, 400);
  assert.deepEqual(res.json(), { error: 'T1000 is already a project of A', field: 'epic' });
});

test('an unknown epic is refused on its field', async () => {
  await start();
  await engineerAndOkr();
  const res = await send('addItem', { ...PROJECT, epic: 'T1999' });
  assert.equal(res.status, 400);
  assert.deepEqual(res.json(), { error: 'Phabricator has no task T1999', field: 'epic' });
});

test('an epic cannot be checked when Phabricator is down', async () => {
  await start();
  await engineerAndOkr();
  fake.fail('error');
  const res = await send('addItem', { ...PROJECT, epic: 'T1000' });
  assert.equal(res.status, 400);
  assert.deepEqual(res.json(), { error: 'Phabricator could not be reached. Try again, or add the project without an epic.', field: 'epic' });
  assert.deepEqual((await state()).items, []);
});

test('updateItem leaves manual steps alone on an epic project', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, epic: 'T1000' })).json().items[0];
  db.exec(`INSERT INTO steps (item_id, position, text, done) VALUES (${item.id}, 0, 'kept', 1), (${item.id}, 1, 'also kept', 0)`);
  const before = dbSteps(item.id);
  const res = await send('updateItem', edit(item, { title: 'P2', steps: ['x'] }));
  assert.equal(res.status, 200);
  assert.equal(res.json().items[0].title, 'P2');
  assert.deepEqual(dbSteps(item.id), before);
});

test('switching back to manual shows the kept steps', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, epic: 'T1000' })).json().items[0];
  db.exec(`INSERT INTO steps (item_id, position, text, done) VALUES (${item.id}, 0, 'kept', 1)`);
  const res = await send('setChecklistSource', { id: item.id, source: 'manual' });
  assert.equal(res.status, 200);
  const after = res.json().items[0];
  assert.equal(after.phabChecklist, null);
  assert.equal(after.phabTask, 'T1000');
  assert.deepEqual(after.steps.map((s) => [s.text, s.done]), [['kept', true]]);
});

test('a manual project is linked to an epic through Edit', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, steps: ['m1', 'm2'] })).json().items[0];
  const res = await send('updateItem', edit(item, { epic: 'T1000', checklist: 'epic' }));
  assert.equal(res.status, 200);
  const after = res.json().items[0];
  assert.equal(after.phabChecklist, 'epic');
  assert.deepEqual(after.steps.map((s) => s.id), ['T1001', 'T1002']);
  assert.deepEqual(dbSteps(item.id).map((s) => s.text), ['m1', 'm2']);
});

test('an engineer who already has the epic cannot get a second project on it through Edit', async () => {
  await start();
  await engineerAndOkr();
  await send('addItem', { ...PROJECT, epic: 'T1000' });
  const item = (await send('addItem', { ...PROJECT, title: 'Q' })).json().items[1];
  const res = await send('updateItem', edit(item, { epic: 'T1000', checklist: 'epic' }));
  assert.deepEqual(res.json(), { error: 'T1000 is already a project of A', field: 'epic' });
});

test('setPhabTask refuses an item whose checklist comes from Phabricator', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, epic: 'T1000' })).json().items[0];
  const res = await send('setPhabTask', { id: item.id, task: 'T2000' });
  assert.deepEqual(res.json(), { error: 'Change the epic through Edit.', field: 'task' });
});

test('an adhoc made from a task follows that task', async () => {
  await start();
  await engineerAndOkr();
  const res = await send('addItem', { typeId: 2, engineerId: 1, title: 'Fix', start: '2026-12-01', end: '2026-12-31', fromTask: 'T1004' });
  assert.equal(res.status, 200);
  const item = res.json().items[0];
  assert.equal(item.phabChecklist, 'task');
  assert.deepEqual(item.steps.map((s) => s.id), ['T1004']);
});

test('without Phabricator settings the epic is ignored', async () => {
  await start(false);
  await engineerAndOkr();
  const res = await send('addItem', { ...PROJECT, epic: 'T1000', phabChecked: true });
  assert.equal(res.status, 200);
  assert.equal(res.json().items[0].phabChecklist, null);
  assert.equal(res.json().items[0].phabTask, null);
  assert.deepEqual(fake.calls, []);
});

test('preview counts leaf tasks per username', async () => {
  await start();
  const res = await call('GET', '/api/phab/task?id=T1000');
  assert.equal(res.status, 200);
  assert.deepEqual(res.json(), {
    task: 'T1000', title: 'Epic', statusName: 'Open',
    counts: [{ username: 'engineer.a', count: 2 }, { username: null, count: 1 }],
  });
});

test('preview refuses a bad number and an unset Phabricator', async () => {
  await start();
  assert.deepEqual((await call('GET', '/api/phab/task?id=1000')).json().error, 'Write T followed by digits, such as T12345.');
  assert.equal((await call('GET', '/api/phab/task?id=T1999')).json().error, 'Phabricator has no task T1999');
  fake.fail('error');
  assert.equal((await call('GET', '/api/phab/task?id=T1000')).json().error, 'Phabricator could not be reached.');
});

test('preview without Phabricator settings', async () => {
  await start(false);
  const res = await call('GET', '/api/phab/task?id=T1000');
  assert.equal(res.status, 400);
  assert.equal(res.json().error, 'Phabricator is not set up.');
});

test('without Phabricator settings the checklist cannot switch to Phabricator', async () => {
  await start(false);
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, steps: ['m1'] })).json().items[0];
  await send('setPhabTask', { id: item.id, task: 'T1000' });
  for (const source of ['epic', 'task']) {
    const res = await send('setChecklistSource', { id: item.id, source, phabChecked: true });
    assert.equal(res.status, 400);
    assert.deepEqual(res.json(), { error: 'Phabricator is not set up.', field: 'source' });
  }
  const manual = await send('setChecklistSource', { id: item.id, source: 'manual' });
  assert.equal(manual.status, 200);
  assert.deepEqual(manual.json().items[0].steps.map((s) => s.text), ['m1']);
});

test('the refresh after a save does not reuse a read that started before it', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, steps: ['m1'] })).json().items[0];
  await send('setPhabTask', { id: item.id, task: 'T1000' });
  const cfg = { url: fake.url, token: 'test-token-not-real' };
  await refresh(db, cfg, '2026-12-15');
  fake.fail('pause');
  // This read sees no epic project yet, and waits on Phabricator.
  const stale = refresh(db, cfg, '2026-12-15');
  while (!fake.paused.length) await new Promise((resolve) => { setTimeout(resolve, 5); });
  // The epic is already stored on the item, so the check makes no call and the save goes through.
  const saving = send('updateItem', edit(item, { epic: 'T1000', checklist: 'epic' }));
  const linked = () => db.prepare('SELECT phab_checklist FROM items WHERE id = ?').get(item.id).phab_checklist === 'epic';
  while (!linked()) await new Promise((resolve) => { setTimeout(resolve, 5); });
  fake.fail(null);
  await stale;
  const res = await saving;
  assert.equal(res.status, 200);
  assert.deepEqual(res.json().items[0].steps.map((s) => s.id), ['T1001', 'T1002']);
});

test('Edit stores a checked epic even when the checklist stays manual', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, steps: ['m1'] })).json().items[0];
  const res = await send('updateItem', edit(item, { epic: 't2000', checklist: 'manual', steps: ['m1'] }));
  assert.equal(res.status, 200);
  const after = res.json().items[0];
  assert.equal(after.phabTask, 'T2000');
  assert.equal(after.phabChecklist, null);
  assert.deepEqual(after.steps.map((s) => s.text), ['m1']);
});

test('Edit with a blank epic unlinks a manual checklist and is refused for an epic one', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, epic: 'T1000' })).json().items[0];
  const refused = await send('updateItem', edit(item, { epic: '', checklist: 'epic' }));
  assert.equal(refused.status, 400);
  assert.deepEqual(refused.json(), { error: 'Write the epic number.', field: 'epic' });
  assert.equal(db.prepare('SELECT phab_task FROM items WHERE id = ?').get(item.id).phab_task, 'T1000');
  const unlinked = await send('updateItem', edit(item, { epic: '', checklist: 'manual' }));
  assert.equal(unlinked.status, 200);
  assert.equal(unlinked.json().items[0].phabTask, null);
  assert.equal(unlinked.json().items[0].phabChecklist, null);
});

test('a save that keeps the epic does not read Phabricator again', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, epic: 'T1000' })).json().items[0];
  const before = fake.calls.length;
  const res = await send('updateItem', edit(item, { title: 'P2', epic: 'T1000', checklist: 'epic' }));
  assert.equal(res.status, 200);
  assert.equal(res.json().items[0].title, 'P2');
  assert.deepEqual(fake.calls.slice(before), []);
  const same = await send('setChecklistSource', { id: item.id, source: 'epic', epic: 'T1000' });
  assert.equal(same.status, 200);
  assert.deepEqual(fake.calls.slice(before), []);
});

test('a save that changes the epic reads Phabricator again', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, epic: 'T1000' })).json().items[0];
  const before = fake.calls.length;
  const res = await send('updateItem', edit(item, { epic: 'T2000', checklist: 'epic' }));
  assert.equal(res.status, 200);
  assert.ok(fake.calls.slice(before).some((c) => c.method === 'edge.search'), 'the new tree is read');
});

test('a browser cannot claim the link changed', async () => {
  await start();
  await engineerAndOkr();
  const item = (await send('addItem', { ...PROJECT, epic: 'T1000' })).json().items[0];
  const before = fake.calls.length;
  await send('updateItem', edit(item, { epic: 'T1000', checklist: 'epic', phabLinkChanged: true }));
  assert.deepEqual(fake.calls.slice(before), []);
});

test('args that are not an object are refused', async () => {
  await start();
  for (const args of [[1, 2], 'x', 5]) {
    const res = await send('updateItem', args);
    assert.equal(res.status, 400);
    assert.deepEqual(res.json(), { error: 'The request could not be read.' });
  }
});

test('the preview refuses another origin', async () => {
  await start();
  const res = await call('GET', '/api/phab/task?id=T1000', { headers: { Origin: 'http://evil.example' } });
  assert.equal(res.status, 403);
  assert.deepEqual(fake.calls, []);
  assert.equal((await call('GET', '/api/phab/task?id=T1000', { headers: { Origin: `http://localhost:${port}` } })).status, 200);
});
