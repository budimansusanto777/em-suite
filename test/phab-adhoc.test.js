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
import { emptyPhab, sampleState, TODAY } from './fixture.js';
import * as forms from '../public/js/forms.js';
import { renderUnmapped } from '../public/js/pages/unmapped.js';

const A = 'PHID-USER-a';
const at = (y, m, d) => new Date(y, m - 1, d, 12).getTime() / 1000;
const TASKS = [{ id: 1101, title: 'Double callbacks', owner: A, created: at(2026, 12, 14), modified: at(2026, 12, 14) }];

const row = (task, o = {}) => ({
  task, title: 'Double <callbacks>', statusName: 'In Progress', engineerId: 1, assigned: true, epic: null, createdOn: '2026-12-14', modifiedOn: '2026-12-14', ...o,
});
function configured(outside = [row('T1101')]) {
  const s = sampleState();
  s.engineers[0].phabUsername = 'engineer.a';
  s.phab = { ...emptyPhab(), configured: true, readAt: new Date().toISOString(), notMapped: { outside, noAssignee: [], hidden: [] } };
  return s;
}

test('make adhoc presets the form from the task', () => {
  const html = forms.itemForm(configured(), { fromTask: 'T1101', title: 'Double callbacks', engineerId: 1, start: '2026-12-14' });
  assert.match(html, /<option value="2" selected>Adhoc<\/option>/);
  assert.match(html, /value="Double callbacks"/);
  assert.match(html, /<input type="hidden" name="fromTask" value="T1101">/);
  assert.match(html, /<input type="date" name="end" value="" required>/);
  assert.match(html, /<input type="date" name="start" value="2026-12-14" required>/);
});

test('the preview names the task, the username and the status, escaped', () => {
  const s = configured();
  const html = forms.itemForm(s, { fromTask: 'T1101', title: 'Double <callbacks>', engineerId: 1, start: '2026-12-14', status: 'In Progress' });
  assert.match(html, /<b>T1101 Double &lt;callbacks&gt;<\/b>/);
  assert.match(html, /Assigned to engineer\.a · In Progress/);
});

test('Make adhoc shows only for rows of an active engineer, and only with an adhoc type', () => {
  const s = configured([row('T1101'), row('T1102', { engineerId: null, assigned: false }), row('T1103', { engineerId: 3 })]);
  s.engineers[2].active = false;
  const html = renderUnmapped(s, TODAY);
  assert.match(html, /data-act="makeAdhoc" data-v="T1101"/);
  assert.doesNotMatch(html, /data-v="T1102"[^>]*>Make adhoc|makeAdhoc" data-v="T1102"/);
  assert.doesNotMatch(html, /makeAdhoc" data-v="T1103"/);
  s.types = s.types.filter((t) => t.builtin || t.away);
  assert.doesNotMatch(renderUnmapped(s, TODAY), /makeAdhoc/);
});

let dir, db, server, port, fake;
beforeEach(() => {
  clearPhabCache();
  dir = mkdtempSync(join(tmpdir(), 'ems-'));
});
afterEach(async () => {
  if (!server) return;
  await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  await fake.close();
  db.close();
  rmSync(dir, { recursive: true });
  server = null;
});
function call(method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, json: () => JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const send = (name, args) => call('POST', '/api/command', {
  headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}` }, body: JSON.stringify({ name, args }),
});

test('an adhoc from a task has that task as its checklist', async () => {
  fake = await startFakePhab({ users: [{ username: 'engineer.a', phid: A }], tasks: TASKS });
  db = openDb(join(dir, 'a.db'));
  const phab = { url: fake.url, token: 'test-token-not-real' };
  server = createApp(db, { now: () => new Date(2026, 11, 15, 9), phab });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  port = server.address().port;
  await send('saveEngineers', { list: [{ name: 'A', active: true, meetingDate: '2026-12-15', phabUsername: 'engineer.a' }] });
  await send('saveOkr', { code: 'O1', name: 'OKR' });
  await refresh(db, phab, '2026-12-15');
  const before = (await call('GET', '/api/state')).json();
  assert.deepEqual(before.phab.notMapped.outside.map((r) => r.task), ['T1101']);
  const adhoc = before.types.find((t) => !t.builtin && !t.away && !t.oncall);
  const res = await send('addItem', { typeId: adhoc.id, engineerId: 1, title: 'Double callbacks', start: '2026-12-14', end: '2026-12-31', fromTask: 'T1101' });
  assert.equal(res.status, 200);
  const state = res.json();
  assert.equal(state.items[0].phabChecklist, 'task');
  assert.deepEqual(state.items[0].steps.map((s) => s.id), ['T1101']);
  assert.deepEqual(state.phab.notMapped.outside, []);
});

test('a task already on a schedule cannot become a second adhoc', async () => {
  fake = await startFakePhab({ users: [{ username: 'engineer.a', phid: A }], tasks: TASKS });
  db = openDb(join(dir, 'a.db'));
  server = createApp(db, { now: () => new Date(2026, 11, 15, 9), phab: { url: fake.url, token: 'test-token-not-real' } });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  port = server.address().port;
  await send('saveEngineers', { list: [{ name: 'A', active: true, meetingDate: '2026-12-15', phabUsername: 'engineer.a' }] });
  const adhoc = (await call('GET', '/api/state')).json().types.find((t) => !t.builtin && !t.away && !t.oncall);
  const args = { typeId: adhoc.id, engineerId: 1, title: 'Double callbacks', start: '2026-12-14', end: '2026-12-31', fromTask: 'T1101' };
  assert.equal((await send('addItem', args)).status, 200);
  const again = await send('addItem', args);
  assert.equal(again.status, 400);
  assert.deepEqual(again.json(), { error: 'This task is already on a schedule.' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 1);
});
