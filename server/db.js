import { mkdirSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** A problem the user can fix. `field` names the form field, `row` the line in a list form. */
export class InputError extends Error {
  constructor(message, field, row) {
    super(message);
    this.field = field;
    this.row = row;
  }
}

/** Version 1. Never edit: existing databases were made with it. */
const SCHEMA = `
CREATE TABLE engineers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE semesters (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL);
CREATE TABLE types (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, color TEXT NOT NULL,
  away INTEGER NOT NULL DEFAULT 0, builtin INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE okrs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
  semester_id INTEGER REFERENCES semesters(id)
);
CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT, type_id INTEGER NOT NULL REFERENCES types(id), okr_id INTEGER REFERENCES okrs(id),
  title TEXT NOT NULL, engineer_id INTEGER NOT NULL REFERENCES engineers(id), description TEXT NOT NULL DEFAULT '',
  start TEXT NOT NULL, planned_end TEXT NOT NULL, current_end TEXT NOT NULL, estimate INTEGER NOT NULL,
  done_on TEXT, done_reported INTEGER NOT NULL DEFAULT 0, phab_task TEXT
);
CREATE TABLE steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, text TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  from_date TEXT NOT NULL, to_date TEXT NOT NULL, reason TEXT NOT NULL,
  cause_item_id INTEGER REFERENCES items(id) ON DELETE SET NULL, cause_away INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, cancelled INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, engineer_id INTEGER NOT NULL REFERENCES engineers(id), date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '', closed INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX one_open_meeting ON meetings(engineer_id) WHERE closed = 0;
CREATE TABLE topics (
  id INTEGER PRIMARY KEY AUTOINCREMENT, meeting_id INTEGER NOT NULL REFERENCES meetings(id), item_id INTEGER REFERENCES items(id) ON DELETE SET NULL,
  outcome TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', progress INTEGER, used INTEGER,
  UNIQUE (meeting_id, item_id)
);
CREATE TABLE actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, engineer_id INTEGER NOT NULL REFERENCES engineers(id), text TEXT NOT NULL,
  from_meeting_id INTEGER NOT NULL REFERENCES meetings(id), done_meeting_id INTEGER REFERENCES meetings(id)
);
INSERT INTO types (name, color, away, builtin) VALUES ('OKR', '#0f5c4d', 0, 1), ('Adhoc', '#d39a2d', 0, 0), ('Leave', '#66788a', 1, 0);
PRAGMA user_version = 1;
`;

/** Blocked and Deprio periods. One runs from `from_date` up to the day before `to_date`. */
const HOLDS = `
CREATE TABLE holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, reason TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT
);
CREATE UNIQUE INDEX one_open_hold ON holds(item_id) WHERE to_date IS NULL;
ALTER TABLE history ADD COLUMN cause_hold INTEGER NOT NULL DEFAULT 0;
ALTER TABLE history ADD COLUMN hold_id INTEGER;
ALTER TABLE topics ADD COLUMN status TEXT;
PRAGMA user_version = 2;
`;

/** Only projects have a priority. */
const PRIORITY = `
ALTER TABLE items ADD COLUMN priority TEXT;
UPDATE items SET priority = 'medium' WHERE okr_id IS NOT NULL;
PRAGMA user_version = 3;
`;

/** Action items live with their meetings, so follow ups for other people have their own table. */
const FOLLOW_UPS = `
CREATE TABLE followups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL, person TEXT NOT NULL, due TEXT,
  item_id INTEGER REFERENCES items(id) ON DELETE SET NULL, done_on TEXT
);
ALTER TABLE actions ADD COLUMN due TEXT;
ALTER TABLE actions ADD COLUMN item_id INTEGER REFERENCES items(id) ON DELETE SET NULL;
ALTER TABLE items ADD COLUMN result TEXT NOT NULL DEFAULT '';
PRAGMA user_version = 4;
`;

/** Read-only copy of Phabricator tasks, plus the links the lead makes by hand. */
const PHAB = `
ALTER TABLE engineers ADD COLUMN phab_username TEXT;
ALTER TABLE engineers ADD COLUMN phab_phid TEXT;
ALTER TABLE types ADD COLUMN oncall INTEGER NOT NULL DEFAULT 0;
-- NULL: phab_task is only a link. 'epic': checklist = the epic's subtasks for this engineer. 'task': checklist = phab_task itself.
ALTER TABLE items ADD COLUMN phab_checklist TEXT;
CREATE TABLE phab_tasks (
  id INTEGER PRIMARY KEY,
  phid TEXT NOT NULL, title TEXT NOT NULL,
  status TEXT NOT NULL, status_name TEXT NOT NULL,
  open INTEGER NOT NULL,
  owner_phid TEXT,
  created_on TEXT NOT NULL, modified_on TEXT NOT NULL, closed_on TEXT
);
CREATE TABLE phab_subtasks (epic_id INTEGER NOT NULL, task_id INTEGER NOT NULL, depth INTEGER NOT NULL, leaf INTEGER NOT NULL, PRIMARY KEY (epic_id, task_id));
CREATE TABLE phab_pins (
  task_id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, created_on TEXT NOT NULL
);
CREATE TABLE phab_hidden (task_id INTEGER PRIMARY KEY, owner_phid TEXT, hidden_on TEXT NOT NULL);
-- done_statuses: JSON array of closed status values that count as done. statuses: JSON array of { value, name, open }.
CREATE TABLE phab_meta (
  id INTEGER PRIMARY KEY CHECK (id = 1), read_at TEXT, error TEXT,
  done_statuses TEXT NOT NULL DEFAULT '["resolved"]', statuses TEXT NOT NULL DEFAULT '[]'
);
INSERT INTO phab_meta (id) VALUES (1);
PRAGMA user_version = 5;
`;

/** Phabricator steps the lead ticked by hand. A tick belongs to one project, so a reassigned task arrives unticked. */
const TICKS = `
CREATE TABLE phab_ticks (
  item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, task_id INTEGER NOT NULL, ticked_on TEXT NOT NULL,
  PRIMARY KEY (item_id, task_id)
);
PRAGMA user_version = 6;
`;

/** One script per version, oldest first. */
export const UPGRADES = [SCHEMA, HOLDS, PRIORITY, FOLLOW_UPS, PHAB, TICKS];

/** Keeps a copy from right before an upgrade. Each has its own name, so none replaces another. */
function copyBefore(db, path, version) {
  const stamp = new Date().toISOString().replace(/[-:.Z]/g, '').replace('T', '-');
  const dir = join(dirname(path), 'backups'), copy = join(dir, `before-version-${version}-${stamp}.db`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  db.prepare('VACUUM INTO ?').run(`${copy}.partial`);
  renameSync(`${copy}.partial`, copy);
}

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  const version = db.prepare('PRAGMA user_version').get().user_version, latest = UPGRADES.length;
  try {
    if (version > latest) throw new Error('This database was made by a newer EM-Suite. Update EM-Suite first.');
    if (version === latest) return db;
    if (version) copyBefore(db, path, latest);
    tx(db, () => UPGRADES.slice(version).forEach((sql) => db.exec(sql)));
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Runs `fn` so that all its writes land or none do. Nested calls join the outer transaction. */
export function tx(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
