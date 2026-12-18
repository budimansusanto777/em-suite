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
