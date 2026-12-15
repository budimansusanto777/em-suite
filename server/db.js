import { DatabaseSync } from 'node:sqlite';

/** A problem the user can fix. `field` names the form field, `row` the line in a list form. */
export class InputError extends Error {
  constructor(message, field, row) {
    super(message);
    this.field = field;
    this.row = row;
  }
}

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
INSERT INTO types (name, color, away, builtin) VALUES ('OKR', '#0f5c4d', 0, 1), ('Adhoc', '#d39a2d', 0, 0), ('Cuti', '#66788a', 1, 0);
PRAGMA user_version = 1;
`;

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  if (db.prepare('PRAGMA user_version').get().user_version === 0) tx(db, () => db.exec(SCHEMA));
  return db;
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
