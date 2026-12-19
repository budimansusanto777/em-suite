import { test, mock } from 'node:test';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import assert from 'node:assert/strict';
import { conduit, searchAll, ALLOWED, PhabError } from '../server/phab/conduit.js';
import { startFakePhab } from './fake-phab.js';

const TOKEN = 'test-token-not-real';

test('refuses a method outside the allowlist without calling', async () => {
  const fake = await startFakePhab(); const config = { url: fake.url, token: TOKEN };
  await assert.rejects(conduit(config, 'maniphest.edit', {}), { name: 'PhabError', message: 'EM-Suite does not use maniphest.edit.' });
  assert.equal(fake.calls.length, 0); await fake.close();
});
test('follows paging up to the end', async () => {
  const tasks = Array.from({ length: 230 }, (_, n) => ({ id: n + 1, title: `t${n}`, created: 1, modified: 1 }));
  const fake = await startFakePhab({ tasks });
  const data = await searchAll({ url: fake.url, token: TOKEN }, 'maniphest.search', { constraints: {} });
  assert.equal(data.length, 230); assert.equal(fake.calls.length, 3); await fake.close();
});
test('a hang times out as not reachable', async () => {
  const fake = await startFakePhab(); fake.fail('hang');
  await assert.rejects(conduit({ url: fake.url, token: TOKEN }, 'conduit.query', {}, { timeoutMs: 50 }), { message: 'Phabricator could not be reached.' });
  await fake.close();
});
test('errors never carry the token', async () => {
  const fake = await startFakePhab(); fake.fail('error');
  const err = await conduit({ url: fake.url, token: TOKEN }, 'user.search', {}).catch((e) => e);
  assert.ok(!String(err.message).includes(TOKEN) && !String(err.stack).includes(TOKEN));
  const bad = await conduit({ url: fake.url, token: 'wrong' }, 'user.search', {}).catch((e) => e);
  assert.match(bad.message, /^Phabricator refused the request/); await fake.close();
});
test('a missing config is a PhabError', async () => {
  await assert.rejects(conduit(null, 'user.search', {}), { name: 'PhabError' });
  await assert.rejects(conduit(undefined, 'user.search', {}), PhabError);
});
test('too many pages is refused', async () => {
  const tasks = Array.from({ length: 2100 }, (_, n) => ({ id: n + 1, title: 't', created: 1, modified: 1 }));
  const fake = await startFakePhab({ tasks });
  await assert.rejects(searchAll({ url: fake.url, token: TOKEN }, 'maniphest.search', { constraints: {} }), { message: 'Phabricator returned too many results.' });
  assert.equal(fake.calls.length, 20); await fake.close();
});
test('fake filters, and the request URL carries no query or token', async () => {
  const users = [{ phid: 'PHID-USER-1', username: 'ann' }, { phid: 'PHID-USER-2', username: 'bob' }];
  const tasks = [
    { id: 1, title: 'a', owner: 'PHID-USER-1', created: 1, modified: 1 },
    { id: 2, title: 'b', owner: 'PHID-USER-2', status: 'resolved', created: 1, modified: 1, closed: 5 },
    { id: 3, title: 'c', parent: 1, owner: 'PHID-USER-1', created: 1, modified: 1 },
  ];
  const fake = await startFakePhab({ users, tasks }); const config = { url: fake.url, token: TOKEN };
  const u = await conduit(config, 'user.search', { constraints: { usernames: ['bob'] } });
  assert.deepEqual(u.data.map((x) => x.phid), ['PHID-USER-2']);
  const u2 = await conduit(config, 'user.search', { constraints: { phids: ['PHID-USER-1'] } });
  assert.equal(u2.data[0].fields.username, 'ann');
  const t = await searchAll(config, 'maniphest.search', { constraints: { assigned: ['PHID-USER-1'], statuses: ['open'] } });
  assert.deepEqual(t.map((x) => x.id), [1, 3]);
  const t2 = await searchAll(config, 'maniphest.search', { constraints: { ids: [2] } });
  assert.equal(t2[0].fields.status.value, 'resolved'); assert.equal(t2[0].fields.dateClosed, 5);
  const e = await searchAll(config, 'edge.search', { sourcePHIDs: ['PHID-TASK-1'], types: ['task.subtask'] });
  assert.deepEqual(e, [{ sourcePHID: 'PHID-TASK-1', edgeType: 'task.subtask', destinationPHID: 'PHID-TASK-3' }]);
  const q = await conduit(config, 'maniphest.query', { phids: ['PHID-TASK-1'] });
  assert.deepEqual(q['PHID-TASK-1'].dependsOnTaskPHIDs, ['PHID-TASK-3']);
  const s = await conduit(config, 'maniphest.querystatuses', {});
  assert.deepEqual(s.openStatuses, ['open', 'inprogress']);
  assert.ok(fake.calls.every((c) => !('__conduit__' in c.params)));
  assert.ok(fake.calls.every((c) => c.url === `/api/${c.method}` && !c.url.includes(TOKEN) && !c.url.includes('?')));
  await fake.close();
});
test('conduit.query lists only the methods given', async () => {
  const fake = await startFakePhab({ methods: ['user.search'] });
  const r = await conduit({ url: fake.url, token: TOKEN }, 'conduit.query', {});
  assert.deepEqual(Object.keys(r), ['user.search']);
  assert.ok(ALLOWED.has('edge.search')); await fake.close();
});

const listen = (handler) => new Promise((resolve) => {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1', () => resolve(server));
});
const closeServer = (server) => { server.closeAllConnections(); return new Promise((r) => server.close(r)); };

test('a redirect is not followed and nothing reaches the other host', async () => {
  let hits = 0;
  const target = await listen((req, res) => { hits++; res.end('{}'); });
  const redirector = await listen((req, res) => {
    res.statusCode = 307;
    res.setHeader('location', `http://127.0.0.1:${target.address().port}/api/user.search`);
    res.end();
  });
  const config = { url: `http://127.0.0.1:${redirector.address().port}`, token: TOKEN };
  await assert.rejects(conduit(config, 'user.search', {}), { name: 'PhabError', message: 'Phabricator could not be reached.' });
  assert.equal(hits, 0);
  await closeServer(redirector); await closeServer(target);
});

test('a page without a data array is not treated as empty', async () => {
  const server = await listen((req, res) => { res.end(JSON.stringify({ result: { cursor: { after: null } }, error_code: null })); });
  const config = { url: `http://127.0.0.1:${server.address().port}`, token: TOKEN };
  await assert.rejects(searchAll(config, 'maniphest.search', {}), { name: 'PhabError', message: 'Phabricator could not be reached.' });
  await closeServer(server);
});

test('a redirect, an HTTP error and a hang each say why', async () => {
  const redirector = await listen((req, res) => { res.statusCode = 302; res.setHeader('location', '/login'); res.end(); });
  const r = await conduit({ url: `http://127.0.0.1:${redirector.address().port}`, token: TOKEN }, 'user.search', {}).catch((e) => e);
  assert.equal(r.reason, 'redirect');
  const broken = await listen((req, res) => { res.statusCode = 500; res.end('no'); });
  const b = await conduit({ url: `http://127.0.0.1:${broken.address().port}`, token: TOKEN }, 'user.search', {}).catch((e) => e);
  assert.equal(b.reason, 'HTTP 500');
  const fake = await startFakePhab(); fake.fail('hang');
  const h = await conduit({ url: fake.url, token: TOKEN }, 'conduit.query', {}, { timeoutMs: 50 }).catch((e) => e);
  assert.equal(h.reason, 'timeout');
  await fake.close(); await closeServer(redirector); await closeServer(broken);
});

test('the client certificate and key go to the TLS connection, and nothing else changes', async () => {
  const https = (await import('node:https')).default;
  const seen = [];
  const request = mock.method(https, 'request', (url, options) => {
    seen.push({ url: String(url), options });
    const req = new EventEmitter();
    req.end = () => queueMicrotask(() => req.emit('error', Object.assign(new Error('stop'), { code: 'ECONNREFUSED' })));
    return req;
  });
  try {
    const cert = Buffer.from('FAKE CERT'), key = Buffer.from('FAKE KEY');
    const error = await conduit({ url: 'https://p.example.com', token: TOKEN, cert, key }, 'user.search', {}).catch((e) => e);
    assert.equal(error.message, 'Phabricator could not be reached.');
    assert.equal(error.reason, 'ECONNREFUSED');
    assert.equal(seen[0].url, 'https://p.example.com/api/user.search');
    assert.equal(seen[0].options.cert, cert);
    assert.equal(seen[0].options.key, key);
    await conduit({ url: 'https://p.example.com', token: TOKEN }, 'user.search', {}).catch(() => {});
    assert.ok(!('cert' in seen[1].options) && !('key' in seen[1].options));
  } finally {
    request.mock.restore();
  }
});
