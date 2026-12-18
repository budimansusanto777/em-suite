import { InputError } from './db.js';

const GONE = 'This data was deleted. Reload the page.';

export function text(value, field, message, row) {
  const clean = String(value ?? '').trim();
  if (!clean) throw new InputError(message, field, row);
  return clean;
}

export function date(value, field, row) {
  const valid = /^20\d{2}-\d{2}-\d{2}$/.test(value ?? '')
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
  if (!valid) throw new InputError('Enter a valid date.', field, row);
  return value;
}

/** A date, or null when it was left empty. */
export const optionalDate = (value, field) => (value ? date(value, field) : null);

const TABLES = new Set(['engineers', 'semesters', 'types', 'okrs', 'items', 'steps', 'meetings', 'actions', 'followups']);

/** The row with this id, or an InputError when another tab already removed it. */
export function existing(db, table, id) {
  if (!TABLES.has(table)) throw new Error(`unknown table ${table}`);
  const row = Number.isInteger(id) ? db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) : undefined;
  if (!row) throw new InputError(GONE);
  return row;
}

/** The id of an OKR project, or null when none was chosen. */
export function projectId(db, id, field) {
  if (!id) return null;
  if (!existing(db, 'items', id).okr_id) throw new InputError('Choose an OKR project.', field);
  return id;
}

/** A Phabricator task number such as T12345, trimmed and upper-cased. */
export function taskNumber(value, field) {
  const clean = String(value ?? '').trim().toUpperCase();
  if (!/^T\d+$/.test(clean)) throw new InputError('Write T followed by digits, such as T12345.', field);
  return clean;
}

/** One engineer has at most one project per epic. */
export function refuseSecondEpicProject(db, id) {
  const clash = db.prepare(`SELECT i.phab_task AS task, e.name FROM items i
    JOIN items other ON other.engineer_id = i.engineer_id AND other.phab_task = i.phab_task AND other.phab_checklist = 'epic' AND other.id <> i.id
    JOIN engineers e ON e.id = i.engineer_id
    WHERE i.id = ? AND i.phab_checklist = 'epic'`).get(id);
  if (clash) throw new InputError(`${clash.task} is already a project of ${clash.name}`, 'epic');
}
