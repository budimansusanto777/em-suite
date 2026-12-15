import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backupDaily } from '../server/backup.js';
import { saveOkr } from '../server/catalog.js';
import { openDb } from '../server/db.js';
import { readState } from '../server/state.js';
import { addDays } from '../shared/dates.js';

let root, dir, db;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ems-'));
  dir = join(root, 'backups');
  db = openDb(join(root, 'a.db'));
  saveOkr(db, { code: 'OKR-1', name: 'Satu', semesterId: null });
});
afterEach(() => { db.close(); rmSync(root, { recursive: true }); });

test('satu backup per hari, isinya sama', () => {
  const path = backupDaily(db, dir, '2026-12-15');
  assert.equal(path, join(dir, 'em-suite-2026-12-15.db'));
  assert.equal(backupDaily(db, dir, '2026-12-15'), null);
  assert.deepEqual(readdirSync(dir), ['em-suite-2026-12-15.db']);
  const copy = openDb(path);
  assert.deepEqual(readState(copy), readState(db));
  copy.close();
});

test('hanya 14 backup terbaru yang disimpan', () => {
  backupDaily(db, dir, '2026-12-01');
  writeFileSync(join(dir, 'catatan-saya.txt'), 'x');
  for (let n = 1; n < 15; n++) backupDaily(db, dir, addDays('2026-12-01', n));
  const files = readdirSync(dir).sort();
  assert.equal(files.filter((f) => f.endsWith('.db')).length, 14);
  assert.ok(!files.includes('em-suite-2026-12-01.db'));
  assert.ok(files.includes('em-suite-2026-12-15.db'));
  assert.ok(files.includes('catatan-saya.txt'));
});
