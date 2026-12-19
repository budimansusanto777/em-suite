import test from 'node:test';
import assert from 'node:assert/strict';
import { phabConfig, phabSources } from '../server/phab/config.js';

test('config needs both values and https', () => {
  assert.equal(phabConfig({}), null);
  assert.equal(phabConfig({ PHABRICATOR_URL: 'https://p.example.com/' }), null);
  assert.deepEqual(phabConfig({ PHABRICATOR_URL: 'https://p.example.com/', PHABRICATOR_TOKEN: 't' }), { url: 'https://p.example.com', token: 't' });
  assert.throws(() => phabConfig({ PHABRICATOR_URL: 'http://p.example.com', PHABRICATOR_TOKEN: 't' }), /must start with https/);
  assert.equal(phabConfig({ PHABRICATOR_URL: 'http://127.0.0.1:9', PHABRICATOR_TOKEN: 't' }).url, 'http://127.0.0.1:9');
});

test('config refuses credentials, a query, a fragment and look-alike hosts', () => {
  const url = (PHABRICATOR_URL) => phabConfig({ PHABRICATOR_URL, PHABRICATOR_TOKEN: 't' });
  assert.throws(() => url('https://user:secret@p.example.com'), /must not hold a user name, password, query or fragment/);
  assert.throws(() => url('https://user@p.example.com'), /must not hold a user name, password, query or fragment/);
  assert.throws(() => url('https://p.example.com/?x=1'), /must not hold a user name, password, query or fragment/);
  assert.throws(() => url('https://p.example.com/#top'), /must not hold a user name, password, query or fragment/);
  assert.throws(() => url('ftp://p.example.com'), /must start with https/);
  assert.throws(() => url('http://localhost.evil.com'), /must start with https/);
  assert.throws(() => url('http://127.0.0.1@evil.com'), /must start with https|must not hold/);
  assert.equal(url('https://p.example.com/phab//').url, 'https://p.example.com/phab');
  assert.equal(url('https://P.Example.com').url, 'https://p.example.com');
});

import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A fake home folder with an optional .arcrc and fake certificate files. Nothing here is a real secret. */
function fakeHome(arcrc) {
  const home = mkdtempSync(join(tmpdir(), 'em-arc-'));
  mkdirSync(join(home, 'certs'));
  writeFileSync(join(home, 'certs', 'me.crt'), 'FAKE CERT');
  writeFileSync(join(home, 'certs', 'me.key'), 'FAKE KEY');
  if (arcrc !== undefined) writeFileSync(join(home, '.arcrc'), typeof arcrc === 'string' ? arcrc : JSON.stringify(arcrc));
  return home;
}
const ARC = (home, extra = {}) => ({
  hosts: { 'https://p.example.com/api/': { token: 'cli-fake' } },
  config: { 'https.user-cert': join(home, 'certs', 'me.crt'), 'https.user-key': join(home, 'certs', 'me.key') },
  ...extra,
});

test('a trailing /api is dropped from the URL', () => {
  assert.equal(phabConfig({ PHABRICATOR_URL: 'https://p.example.com/api/', PHABRICATOR_TOKEN: 't' }).url, 'https://p.example.com');
});

test('without a home folder, ~/.arcrc is never read', () => {
  const home = fakeHome(); writeFileSync(join(home, '.arcrc'), JSON.stringify(ARC(home)));
  assert.equal(phabConfig({}), null);
});

test('URL, token and client certificate come from ~/.arcrc when the environment has none', () => {
  const home = fakeHome(); writeFileSync(join(home, '.arcrc'), JSON.stringify(ARC(home)));
  const config = phabConfig({}, { home });
  assert.equal(config.url, 'https://p.example.com');
  assert.equal(config.token, 'cli-fake');
  assert.equal(String(config.cert), 'FAKE CERT');
  assert.equal(String(config.key), 'FAKE KEY');
  assert.equal(config.certPath, join(home, 'certs', 'me.crt'));
  assert.equal(config.fromArcrc, true);
});

test('the environment wins over ~/.arcrc, and the certificate still applies to the same host', () => {
  const home = fakeHome(); writeFileSync(join(home, '.arcrc'), JSON.stringify(ARC(home)));
  const config = phabConfig({ PHABRICATOR_URL: 'https://p.example.com', PHABRICATOR_TOKEN: 'env-token' }, { home });
  assert.equal(config.token, 'env-token');
  assert.equal(String(config.cert), 'FAKE CERT');
  assert.equal(config.fromArcrc, undefined);
});

test('the arcrc certificate is never sent to another host', () => {
  const home = fakeHome(); writeFileSync(join(home, '.arcrc'), JSON.stringify(ARC(home)));
  const config = phabConfig({ PHABRICATOR_URL: 'https://other.example.com', PHABRICATOR_TOKEN: 't' }, { home });
  assert.deepEqual(config, { url: 'https://other.example.com', token: 't' });
});

test('PHABRICATOR_CERT and PHABRICATOR_KEY override the arcrc paths', () => {
  const home = fakeHome();
  writeFileSync(join(home, 'certs', 'other.crt'), 'OTHER CERT');
  const config = phabConfig({ PHABRICATOR_URL: 'https://p.example.com', PHABRICATOR_TOKEN: 't', PHABRICATOR_CERT: join(home, 'certs', 'other.crt') }, { home });
  assert.equal(String(config.cert), 'OTHER CERT');
  assert.equal(config.key, undefined);
});

test('an unreadable certificate names its path, never its contents', () => {
  const home = fakeHome();
  const missing = join(home, 'certs', 'missing.crt');
  assert.throws(() => phabConfig({ PHABRICATOR_URL: 'https://p.example.com', PHABRICATOR_TOKEN: 't', PHABRICATOR_CERT: missing }, { home }),
    (error) => error.message === `Could not read the client certificate at ${missing}`);
  const keyless = join(home, 'certs', 'missing.key');
  assert.throws(() => phabConfig({ PHABRICATOR_URL: 'https://p.example.com', PHABRICATOR_TOKEN: 't', PHABRICATOR_CERT: join(home, 'certs', 'me.crt'), PHABRICATOR_KEY: keyless }, { home }),
    (error) => error.message === `Could not read the client key at ${keyless}`);
});

test('several arcrc hosts: config.default picks one, otherwise PHABRICATOR_URL must', () => {
  const home = fakeHome();
  const hosts = { 'https://a.example.com/api/': { token: 'cli-a' }, 'https://b.example.com/api/': { token: 'cli-b' } };
  writeFileSync(join(home, '.arcrc'), JSON.stringify({ hosts }));
  assert.throws(() => phabConfig({}, { home }), /~\/\.arcrc lists several hosts\. Set PHABRICATOR_URL to pick one\./);
  assert.equal(phabConfig({ PHABRICATOR_URL: 'https://b.example.com' }, { home }).token, 'cli-b');
  writeFileSync(join(home, '.arcrc'), JSON.stringify({ hosts, config: { default: 'https://a.example.com/' } }));
  assert.equal(phabConfig({}, { home }).token, 'cli-a');
});

test('an arcrc host without a token, a broken arcrc, and no arcrc', () => {
  const home = fakeHome({ hosts: { 'https://p.example.com/api/': { user: 'me', cert: 'x' } } });
  assert.throws(() => phabConfig({}, { home }), /~\/\.arcrc has no Conduit token for https:\/\/p\.example\.com\/api\/\. Set PHABRICATOR_TOKEN\./);
  assert.throws(() => phabConfig({}, { home: fakeHome('{ not json') }), /~\/\.arcrc could not be read as JSON\./);
  assert.equal(phabConfig({}, { home: fakeHome() }), null);
  assert.equal(phabConfig({}, { home: fakeHome({ hosts: {} }) }), null);
});

test('a broken arcrc does not matter when the environment has both values', () => {
  const config = phabConfig({ PHABRICATOR_URL: 'https://p.example.com', PHABRICATOR_TOKEN: 't' }, { home: fakeHome('{ not json') });
  assert.deepEqual(config, { url: 'https://p.example.com', token: 't' });
});

test('values saved in the app come after the environment and before ~/.arcrc', () => {
  const home = fakeHome(); writeFileSync(join(home, '.arcrc'), JSON.stringify(ARC(home)));
  const saved = { url: 'https://p.example.com', token: 'saved-token' };
  assert.equal(phabConfig({}, { home, saved }).token, 'saved-token');
  assert.equal(phabConfig({ PHABRICATOR_TOKEN: 'env-token' }, { home, saved }).token, 'env-token');
  assert.equal(phabConfig({}, { home, saved: { url: 'https://p.example.com' } }).token, 'cli-fake');
  assert.equal(phabConfig({}, { saved }).url, 'https://p.example.com');
  assert.throws(() => phabConfig({}, { saved: { url: 'http://p.example.com', token: 't' } }), /^Error: The address must start with https:\/\/$/);
});

test('a saved certificate takes its key from the saved values only', () => {
  const home = fakeHome(); writeFileSync(join(home, '.arcrc'), JSON.stringify(ARC(home)));
  writeFileSync(join(home, 'certs', 'mine.crt'), 'MINE');
  const config = phabConfig({}, { home, saved: { cert: join(home, 'certs', 'mine.crt') } });
  assert.equal(String(config.cert), 'MINE');
  assert.equal(config.key, undefined);
});

test('phabSources says where each value comes from, without reading the certificate', () => {
  const home = fakeHome(); writeFileSync(join(home, '.arcrc'), JSON.stringify(ARC(home)));
  const src = phabSources({ PHABRICATOR_URL: 'https://p.example.com' }, { home, saved: { token: 'x' } });
  assert.deepEqual([src.url.from, src.token.from, src.cert.from, src.key.from], ['env', 'saved', 'arcrc', 'arcrc']);
  assert.equal(src.cert.value, join(home, 'certs', 'me.crt'));
});
