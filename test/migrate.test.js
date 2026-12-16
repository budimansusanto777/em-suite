import test, { afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, UPGRADES } from '../server/db.js';
import { readState } from '../server/state.js';

let dir, path;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'ems-')); path = join(dir, 'em-suite.db'); });
afterEach(() => rmSync(dir, { recursive: true }));

function version1() {
  const db = new DatabaseSync(path);
  db.exec(`${UPGRADES[0]}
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
  assert.equal(version(path), 4);
  const copies = readdirSync(join(dir, 'backups'));
  assert.equal(copies.length, 1);
  assert.match(copies[0], /^sebelum-versi-4-\d{8}-\d{9}\.db$/);
  assert.equal(version(join(dir, 'backups', copies[0])), 1);
  openDb(path).close();
  assert.deepEqual(readdirSync(join(dir, 'backups')), copies);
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
  assert.equal(version(path), 4);
});

test('database baru tidak perlu salinan, dan versi yang lebih baru ditolak', () => {
  const db = openDb(path);
  assert.ok(!existsSync(join(dir, 'backups')));
  db.exec('PRAGMA user_version = 99');
  db.close();
  assert.throws(() => openDb(path), /versi EM-Suite yang lebih baru/);
});

test('file versi 1 yang dipulihkan disalin lagi, tanpa menimpa salinan pertama', () => {
  version1();
  openDb(path).close();
  rmSync(path);
  version1();
  openDb(path).close();
  assert.equal(readdirSync(join(dir, 'backups')).length, 2);
});

test('project dari versi 2 menjadi Normal, jadwal lain tetap tanpa priority', () => {
  version1();
  const old = new DatabaseSync(path);
  old.exec(`${UPGRADES[1]}
    INSERT INTO items (type_id, title, engineer_id, start, planned_end, current_end, estimate) VALUES (2, 'Hotfix', 1, '2026-12-08', '2026-12-08', '2026-12-08', 1);`);
  old.close();
  const db = openDb(path);
  assert.deepEqual(readState(db).items.map((i) => [i.title, i.priority]), [['P', 'medium'], ['Hotfix', null]]);
  db.close();
  assert.equal(version(path), 4);
});

test('versi 3 mendapat follow up dan hasil kosong, action item lama tetap ada', () => {
  version1();
  const old = new DatabaseSync(path);
  old.exec(`${UPGRADES[1]}${UPGRADES[2]} INSERT INTO actions (engineer_id, text, from_meeting_id) VALUES (1, 'Lama', 1);`);
  old.close();
  const db = openDb(path), state = readState(db);
  assert.deepEqual([state.items[0].result, state.followUps], ['', []]);
  assert.deepEqual(state.actions, [{ id: 1, engineerId: 1, text: 'Lama', fromMeetingId: 1, doneMeetingId: null, due: null, itemId: null }]);
  db.close();
});
