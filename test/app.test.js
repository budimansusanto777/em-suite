import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';

let dir, db, server, port;
const now = () => new Date(2026, 11, 15, 9);

async function start(phab = null) {
  db = openDb(join(dir, 'a.db'));
  server = createApp(db, { now, phab });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  port = server.address().port;
}
async function stop() {
  await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  db.close();
}
beforeEach(async () => { dir = mkdtempSync(join(tmpdir(), 'ems-')); await start(); });
afterEach(async () => { await stop(); rmSync(dir, { recursive: true }); });

function call(method, path, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: data, json: () => JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(body);
  });
}
const send = (payload, headers = {}) => call('POST', '/api/command', {
  headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}`, ...headers }, body: JSON.stringify(payload),
});
const state = async () => (await call('GET', '/api/state')).json();
const ENG = { name: 'saveEngineers', args: { list: [{ name: 'A', active: true, meetingDate: '2026-12-15' }] } };

test('state says whether Phabricator is configured', async () => { assert.equal((await state()).phab.configured, false); });

test('state shows Phabricator as configured without leaking the token', async () => {
  await stop();
  await start({ url: 'http://127.0.0.1:9', token: 'test-token-not-real' });
  const res = await call('GET', '/api/state');
  assert.equal(res.json().phab.configured, true);
  assert.ok(!res.text.includes('test-token-not-real'));
});

test('reads and changes data', async () => {
  assert.equal((await state()).types.length, 3);
  const res = await send(ENG);
  assert.equal(res.status, 200);
  assert.equal(res.json().engineers[0].name, 'A');
  assert.deepEqual(res.json(), await state());
});

test('an input error names its field', async () => {
  const res = await send({ name: 'saveOkr', args: { code: '', name: 'x', semesterId: null } });
  assert.equal(res.status, 400);
  assert.deepEqual(res.json(), { error: 'Code is required.', field: 'code' });
});

test('unknown commands and broken bodies are rejected', async () => {
  for (const name of ['deleteAll', 'constructor', '__proto__', undefined]) assert.equal((await send({ name, args: {} })).status, 400);
  const broken = await call('POST', '/api/command', { headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}` }, body: '{' });
  assert.equal(broken.status, 400);
  assert.equal((await call('POST', '/api/command', { headers: { 'Content-Type': 'application/json', Origin: `http://localhost:${port}` }, body: 'null' })).status, 400);
});

test('an unexpected error does not leak its details', async (t) => {
  t.mock.method(console, 'error', () => {});
  const res = await send({ name: 'saveEngineers', args: {} });
  assert.equal(res.status, 500);
  assert.deepEqual(res.json(), { error: 'Could not save. Try again.' });
});

test('unknown hosts and origins are rejected', async () => {
  assert.equal((await call('GET', '/api/state', { headers: { Host: 'evil.test' } })).status, 403);
  assert.equal((await call('GET', '/', { headers: { Host: `evil.test:${port}` } })).status, 403);
  assert.equal((await send(ENG, { Host: 'evil.test' })).status, 403);
  assert.equal((await send(ENG, { Origin: 'http://evil.test' })).status, 403);
  assert.equal((await send(ENG, { Origin: 'null' })).status, 403);
  const none = await call('POST', '/api/command', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ENG) });
  assert.equal(none.status, 403);
  assert.deepEqual((await state()).engineers, []);
  assert.equal((await send(ENG, { Host: `127.0.0.1:${port}`, Origin: `http://127.0.0.1:${port}` })).status, 200);
});

test('content type and size are limited', async () => {
  assert.equal((await send(ENG, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await send({ name: 'x', args: { note: 'a'.repeat(1024 * 1024 + 1) } })).status, 413);
});

test('static files do not leave the public folder', async () => {
  const home = await call('GET', '/');
  assert.equal(home.status, 200);
  assert.match(home.headers['content-type'], /text\/html/);
  assert.match(home.headers['content-security-policy'], /default-src 'self'/);
  assert.equal(home.headers['cache-control'], 'no-store');
  assert.match((await call('GET', '/shared/calc.js')).headers['content-type'], /javascript/);
  for (const path of ['/../server/db.js', '/%2e%2e/server/db.js', '/shared/../server/db.js', '/shared/%2e%2e%2fserver/db.js', '/server/db.js', '/shared', '/%', '/%00', '/package.json']) {
    assert.equal((await call('GET', path)).status, 404, path);
  }
  assert.equal((await call('DELETE', '/api/state')).status, 404);
});

test('data survives a server restart', async () => {
  await send(ENG);
  const before = await state();
  await stop();
  await start();
  assert.deepEqual(await state(), before);
});

test('changes made inside a 1 on 1 are recorded as topics', async () => {
  await send(ENG);
  await send({ name: 'saveOkr', args: { code: 'OKR-1', name: 'x', semesterId: null } });
  const { engineers: [e], okrs: [o] } = await state();
  const item = { typeId: 1, okrId: o.id, title: 'P', engineerId: e.id, description: '', steps: [], push: null, start: '2026-12-14', end: '2026-12-18' };
  await send({ name: 'addItem', args: item });
  await send({ name: 'addItem', args: item });
  const [p, q] = (await state()).items;
  const late = { to: '2026-12-21', reason: 'x', causeItemId: null };
  await send({ name: 'setTarget', args: { id: p.id, ...late } });
  assert.deepEqual((await state()).meetings[0].topics, []);
  await send({ name: 'setTarget', args: { id: q.id, ...late }, inMeeting: true });
  assert.deepEqual((await state()).meetings[0].topics.map((t) => [t.itemId, t.outcome]), [[q.id, 'late']]);
  await send({ name: 'finishItem', args: { id: q.id, doneOn: '2026-12-15' }, inMeeting: true });
  assert.deepEqual((await state()).meetings[0].topics.map((t) => t.outcome), ['done']);
  assert.equal((await send({ name: 'finishItem', args: { id: p.id, doneOn: '2026-12-16' } })).status, 400);
});
