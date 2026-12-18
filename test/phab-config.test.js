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
