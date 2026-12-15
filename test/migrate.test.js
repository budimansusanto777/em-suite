import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, SCHEMA } from '../server/db.js';
import { readState } from '../server/state.js';

let dir, path;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ems-')); path = join(dir, 'em-suite.db'); });
afterEach(() => rmSync(dir, { recursive: true }));

function version1() {
  const db = new DatabaseSync(path);
  db.exec(`${SCHEMA}
    INSERT INTO engineers (name) VALUES ('A'); INSERT INTO okrs (code, name) VALUES ('OKR-1', 'Satu');
    INSERT INTO items (type_id, okr_id, title, engineer_id, start, planned_end, current_end, estimate) VALUES (1, 1, 'P', 1, '2026-12-07', '2026-12-18', '2026-12-21', 10);
    INSERT INTO history (item_id, from_date, to_date, reason, created_at) VALUES (1, '2026-12-18', '2026-12-21', 'x', 'y');
    INSERT INTO meetings (engineer_id, date, closed) VALUES (1, '2026-12-08', 1); INSERT INTO topics (meeting_id, item_id, outcome) VALUES (1, 1, 'ok');`);
  db.close();
}
const version = (file) => { const db = new DatabaseSync(file); try { return db.prepare('PRAGMA user_version').get().user_version; } finally { db.close(); } };

test('database lama disalin dulu, lalu ditambah tanpa mengubah isinya', () => {
  version1();
  const db = openDb(path), [item] = readState(db).items;
  assert.deepEqual([item.title, item.currentEnd, item.holds, item.history[0].causeHold], ['P', '2026-12-21', [], 0]);
  assert.equal(readState(db).meetings[0].topics[0].status, null);
  db.close();
  assert.equal(version(path), 2);
  assert.equal(version(join(dir, 'backups', 'sebelum-versi-2.db')), 1);
  openDb(path).close();
  assert.deepEqual(readdirSync(join(dir, 'backups')), ['sebelum-versi-2.db']);
});

test('upgrade yang gagal tidak meninggalkan data setengah jadi', () => {
  version1();
  const db = new DatabaseSync(path);
  db.exec('CREATE TABLE one_open_hold (x)'); // Takes the name the upgrade needs.
  db.close();
  assert.throws(() => openDb(path));
  assert.equal(version(path), 1);
  const after = new DatabaseSync(path);
  assert.equal(after.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'holds'").get().n, 0);
  after.exec('DROP TABLE one_open_hold');
  after.close();
  openDb(path).close();
  assert.equal(version(path), 2);
});

test('database baru tidak perlu salinan, dan versi yang lebih baru ditolak', () => {
  const db = openDb(path);
  assert.ok(!existsSync(join(dir, 'backups')));
  db.exec('PRAGMA user_version = 99');
  db.close();
  assert.throws(() => openDb(path), /versi EM-Suite yang lebih baru/);
});
