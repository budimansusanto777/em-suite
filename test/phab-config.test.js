import test from 'node:test';
import assert from 'node:assert/strict';
import { phabConfig } from '../server/phab/config.js';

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
