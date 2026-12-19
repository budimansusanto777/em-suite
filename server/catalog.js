import { InputError, tx } from './db.js';
import { date, existing, text } from './input.js';

const newId = (result) => Number(result.lastInsertRowid);
const flag = (value) => (value ? 1 : 0);
const NAME = 'Name is required.';

/** `e.phab` is only trusted when the Phabricator check filled it in (`phabChecked`). */
export function saveEngineers(db, { list, phabChecked }) {
  tx(db, () => {
    const named = [];
    list.forEach((e, row) => {
      const name = text(e.name, 'name', NAME, row);
      let id = e.id;
      if (id) {
        existing(db, 'engineers', id);
        db.prepare('UPDATE engineers SET name = ?, active = ? WHERE id = ?').run(name, flag(e.active), id);
      } else {
        const meetingDate = date(e.meetingDate, 'meetingDate', row);
        id = newId(db.prepare('INSERT INTO engineers (name, active) VALUES (?, ?)').run(name, flag(e.active)));
        db.prepare('INSERT INTO meetings (engineer_id, date) VALUES (?, ?)').run(id, meetingDate);
      }
      if (phabChecked !== true || !e.phab) return;
      db.prepare('UPDATE engineers SET phab_username = ?, phab_phid = ? WHERE id = ?').run(e.phab.username, e.phab.phid, id);
      if (e.phab.username) named.push({ row, id, username: e.phab.username });
    });
    // Checked after every row is saved, so two engineers can swap usernames in one save.
    const other = db.prepare('SELECT name FROM engineers WHERE phab_username = ? AND id <> ?');
    for (const { row, id, username } of named) {
      const clash = other.get(username, id);
      if (clash) throw new InputError(`${username} is already used by ${clash.name}.`, 'phabUsername', row);
    }
  });
}

/** Deletes rows of `table` that are missing from `list`, refusing with `message(row)` when one is in use. */
function removeMissing(db, table, list, inUse, message) {
  const keep = new Set(list.map((x) => x.id));
  for (const row of db.prepare(`SELECT * FROM ${table}`).all()) {
    if (keep.has(row.id)) continue;
    if (inUse(row)) throw new InputError(message(row));
    db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(row.id);
  }
}

export function saveSemesters(db, { list }) {
  tx(db, () => {
    const rows = list.map((s, row) => ({
      id: s.id, row, name: text(s.name, 'name', NAME, row), start: date(s.start, 'start', row), end: date(s.end, 'end', row),
    }));
    for (const s of rows) {
      if (s.end < s.start) throw new InputError('The end date must be after the start date.', 'end', s.row);
      const clash = rows.find((o) => o !== s && o.start <= s.end && s.start <= o.end);
      if (clash) throw new InputError(`The dates overlap ${clash.name}.`, 'end', s.row);
    }
    const used = db.prepare('SELECT 1 FROM okrs WHERE semester_id = ?');
    removeMissing(db, 'semesters', list, (s) => used.get(s.id), (s) => `${s.name} is still used by an OKR, so it cannot be deleted.`);
    for (const s of rows) {
      if (s.id) {
        existing(db, 'semesters', s.id);
        db.prepare('UPDATE semesters SET name = ?, start = ?, end = ? WHERE id = ?').run(s.name, s.start, s.end, s.id);
      } else db.prepare('INSERT INTO semesters (name, start, end) VALUES (?, ?, ?)').run(s.name, s.start, s.end);
    }
  });
}

export function saveTypes(db, { list }) {
  tx(db, () => {
    const used = db.prepare('SELECT 1 FROM items WHERE type_id = ?');
    removeMissing(db, 'types', list, (t) => t.builtin || used.get(t.id), (t) => `The type ${t.name} cannot be deleted.`);
    list.forEach((t, row) => {
      const name = text(t.name, 'name', NAME, row);
      if (!/^#[0-9a-f]{6}$/i.test(t.color ?? '')) throw new InputError('Choose a valid color.', 'color', row);
      const old = t.id ? existing(db, 'types', t.id) : null;
      // The tick is on the form only when Phabricator is set up. Without it, a work type keeps its tick.
      const oncall = flag(t.oncall ?? (!t.away && old?.oncall));
      if (oncall && flag(t.away)) throw new InputError('Only a work type can be on-call.', 'oncall', row);
      if (!old) {
        db.prepare('INSERT INTO types (name, color, away, oncall) VALUES (?, ?, ?, ?)').run(name, t.color, flag(t.away), oncall);
        return;
      }
      if (old.away !== flag(t.away) && (old.builtin || used.get(t.id))) {
        throw new InputError(`The kind of ${old.name} cannot change because it is in use.`, 'away', row);
      }
      db.prepare('UPDATE types SET name = ?, color = ?, away = ?, oncall = ? WHERE id = ?').run(name, t.color, flag(t.away), oncall, t.id);
    });
  });
}

export function saveOkr(db, { id, code, name, semesterId }) {
  return tx(db, () => {
    const cleanCode = text(code, 'code', 'Code is required.');
    const cleanName = text(name, 'name', NAME);
    if (id) existing(db, 'okrs', id);
    if (semesterId) existing(db, 'semesters', semesterId);
    const same = db.prepare('SELECT id FROM okrs WHERE code = ?').get(cleanCode);
    if (same && same.id !== id) throw new InputError(`Code ${cleanCode} is already used by another OKR.`, 'code');
    if (id) {
      db.prepare('UPDATE okrs SET code = ?, name = ?, semester_id = ? WHERE id = ?').run(cleanCode, cleanName, semesterId ?? null, id);
      return id;
    }
    return newId(db.prepare('INSERT INTO okrs (code, name, semester_id) VALUES (?, ?, ?)').run(cleanCode, cleanName, semesterId ?? null));
  });
}

export function deleteOkr(db, { id }) {
  tx(db, () => {
    const okr = existing(db, 'okrs', id);
    if (db.prepare('SELECT 1 FROM items WHERE okr_id = ?').get(id)) {
      throw new InputError(`${okr.code} still has projects, so it cannot be deleted.`);
    }
    db.prepare('DELETE FROM okrs WHERE id = ?').run(id);
  });
}
