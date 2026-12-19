import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InputError } from '../server/db.js';
import { PhabError } from '../server/phab/conduit.js';
import { phabSettings } from '../server/phab/settings.js';

/** A fake home and data folder. Nothing here is a real secret. */
function setup({ arcrc, saved, env = {}, check = async () => ({}) } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'em-set-'));
  const file = join(home, 'phabricator.json');
  if (arcrc) writeFileSync(join(home, '.arcrc'), JSON.stringify(arcrc));
  if (saved) writeFileSync(file, JSON.stringify(saved));
  return { home, file, settings: phabSettings({ env, home, file, check }) };
}
const ARC = { hosts: { 'https://p.example.com/api/': { token: 'cli-fake' } } };

test('off by default with only ~/.arcrc, on by default with both environment values', () => {
  assert.equal(setup({ arcrc: ARC }).settings.config, null);
  assert.equal(setup({ arcrc: ARC }).settings.view().enabled, false);
  const env = { PHABRICATOR_URL: 'https://p.example.com', PHABRICATOR_TOKEN: 'env-token' };
  assert.equal(setup({ env }).settings.config.token, 'env-token');
  assert.equal(setup({ env, saved: { enabled: false } }).settings.config, null, 'a saved choice wins');
});

test('turning it on with ~/.arcrc needs no typed values and checks the connection', async () => {
  const checked = [];
  const { settings, file } = setup({ arcrc: ARC, check: async (config) => { checked.push(config.url); } });
  assert.deepEqual(await settings.save({ enabled: true, url: '', token: '', cert: '', key: '' }), { connected: true });
  assert.deepEqual(checked, ['https://p.example.com']);
  assert.equal(settings.config.token, 'cli-fake');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { enabled: true });
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('the view tells where each value comes from and never holds the token', async () => {
  const { settings } = setup({ arcrc: ARC, saved: { enabled: true, token: 'saved-secret' } });
  const view = settings.view();
  assert.deepEqual(view.url, { value: '', from: 'arcrc', shown: 'https://p.example.com/api/' });
  assert.deepEqual(view.token, { saved: true, from: 'saved' });
  assert.ok(!JSON.stringify(view).includes('saved-secret') && !JSON.stringify(view).includes('cli-fake'));
});

test('an empty token field keeps the saved token, a typed one replaces it', async () => {
  const { settings, file } = setup({ saved: { enabled: true, url: 'https://p.example.com', token: 'old' } });
  await settings.save({ enabled: true, url: 'https://p.example.com', token: '' });
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).token, 'old');
  await settings.save({ enabled: true, url: 'https://p.example.com', token: 'new' });
  assert.equal(settings.config.token, 'new');
});

test('a failed check still saves, and says why', async () => {
  const check = async () => { throw Object.assign(new PhabError('Phabricator could not be reached.'), { reason: 'redirect' }); };
  const { settings } = setup({ check });
  const result = await settings.save({ enabled: true, url: 'https://p.example.com', token: 't' });
  assert.equal(result.connected, false);
  assert.match(result.message, /sign-in page/);
  assert.equal(settings.config.url, 'https://p.example.com');
});

test('bad values are refused with the field, and nothing is saved', async () => {
  const { settings, file } = setup();
  await assert.rejects(settings.save({ enabled: true, url: '', token: '' }), (e) => e instanceof InputError && e.field === 'url' && /address and the Conduit token/.test(e.message));
  await assert.rejects(settings.save({ enabled: true, url: 'http://p.example.com', token: 't' }), (e) => e.field === 'url' && /must start with https/.test(e.message));
  await assert.rejects(settings.save({ enabled: true, url: 'https://p.example.com', token: 't', cert: '/no/such.crt' }), (e) => e.field === 'cert');
  assert.throws(() => readFileSync(file));
});

test('turning it off keeps the saved values and checks nothing', async () => {
  let calls = 0;
  const { settings, file } = setup({ saved: { enabled: true, url: 'https://p.example.com', token: 't' }, check: async () => { calls++; } });
  assert.deepEqual(await settings.save({ enabled: false, url: 'https://p.example.com', token: '' }), { connected: null });
  assert.equal(settings.config, null);
  assert.equal(calls, 0);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { enabled: false, url: 'https://p.example.com', token: 't' });
});

test('a broken settings file is reported and treated as empty', () => {
  const { home } = setup();
  const file = join(home, 'phabricator.json');
  writeFileSync(file, '{ nope');
  const settings = phabSettings({ env: {}, home, file, check: async () => ({}) });
  assert.equal(settings.config, null);
  assert.equal(settings.view().problem, 'The saved Phabricator settings could not be read, so they were left out.');
});

import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';

/** Serves a fresh database with an epic project whose copy holds one subtask of its engineer. */
async function serve(settings) {
  const db = openDb(':memory:');
  db.exec(`
    INSERT INTO engineers (name, phab_username, phab_phid) VALUES ('Ann', 'ann', 'PHID-USER-ann');
    INSERT INTO okrs (code, name) VALUES ('OKR-1', 'Payments');
    INSERT INTO items (id, type_id, okr_id, title, engineer_id, start, planned_end, current_end, estimate, phab_task, phab_checklist) VALUES
      (1, 1, 1, 'Epic Ann', 1, '2026-12-01', '2026-12-20', '2026-12-20', 5, 'T1000', 'epic');
    INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on) VALUES
      (1000, 'PHID-TASK-1000', 'Epic', 'open', 'Open', 1, NULL, '2026-12-01T03:00:00.000Z', '2026-12-10T03:00:00.000Z'),
      (1001, 'PHID-TASK-1001', 'Leaf', 'open', 'Open', 1, 'PHID-USER-ann', '2026-12-01T03:00:00.000Z', '2026-12-10T03:00:00.000Z');
    INSERT INTO phab_subtasks (epic_id, task_id, depth, leaf) VALUES (1000, 1001, 1, 1);`);
  const server = createApp(db, { phabSettings: settings });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (path, { body, origin = base } = {}) => fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(origin ? { Origin: origin } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const close = () => { server.closeAllConnections(); server.close(); db.close(); };
  return { call, close };
}

test('the settings endpoints: own page only, no token out, and off hides the Phabricator checklist', async () => {
  const { settings } = setup({ saved: { enabled: false, url: 'https://p.example.com', token: 'saved-secret' } });
  const { call, close } = await serve(settings);
  try {
    assert.equal((await call('/api/phab/settings', { origin: 'http://evil.example' })).status, 403);
    assert.equal((await call('/api/phab/settings', { origin: null })).status, 200, 'a same-origin GET carries no Origin');
    assert.equal((await call('/api/phab/settings', { body: { enabled: false }, origin: null })).status, 403);
    const view = await (await call('/api/phab/settings')).text();
    assert.ok(!view.includes('saved-secret'));
    assert.equal(JSON.parse(view).enabled, false);

    const off = await (await call('/api/state')).json();
    assert.deepEqual(off.items[0].steps, []);
    assert.equal(off.phab.configured, false);

    const on = await (await call('/api/phab/settings', { body: { enabled: true, url: 'https://p.example.com', token: '' } })).json();
    assert.deepEqual(on.result, { connected: true });
    assert.equal(on.state.phab.configured, true);
    assert.deepEqual(on.state.items[0].steps.map((s) => s.id), ['T1001']);
    assert.ok(!JSON.stringify(on).includes('saved-secret'));

    const bad = await call('/api/phab/settings', { body: { enabled: true, url: 'http://p.example.com', token: 't' } });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).field, 'url');
    assert.equal((await call('/api/phab/settings', { body: [1] })).status, 400);
  } finally {
    close();
  }
});
