import { InputError } from './db.js';

const GONE = 'Data ini sudah dihapus. Muat ulang halaman.';

export function text(value, field, message, row) {
  const clean = String(value ?? '').trim();
  if (!clean) throw new InputError(message, field, row);
  return clean;
}

export function date(value, field, row) {
  const valid = /^20\d{2}-\d{2}-\d{2}$/.test(value ?? '')
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
  if (!valid) throw new InputError('Isi tanggal yang benar.', field, row);
  return value;
}

const TABLES = new Set(['engineers', 'semesters', 'types', 'okrs', 'items', 'steps', 'meetings', 'actions']);

/** The row with this id, or an InputError when another tab already removed it. */
export function existing(db, table, id) {
  if (!TABLES.has(table)) throw new Error(`unknown table ${table}`);
  const row = Number.isInteger(id) ? db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) : undefined;
  if (!row) throw new InputError(GONE);
  return row;
}
