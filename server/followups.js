import { tx } from './db.js';
import { existing, optionalDate, projectId, text } from './input.js';

/** Adds a follow up, or changes the one with this `id`. `person` can be anyone, not only an engineer. */
export function saveFollowUp(db, { id, text: value, person, due, itemId }) {
  tx(db, () => {
    const row = [text(value, 'text', 'Tulis yang perlu di-follow up.'), text(person, 'person', 'Isi nama orang atau tim.'), optionalDate(due, 'due'), projectId(db, itemId, 'itemId')];
    if (!id) {
      db.prepare('INSERT INTO followups (text, person, due, item_id) VALUES (?, ?, ?, ?)').run(...row);
      return;
    }
    existing(db, 'followups', id);
    db.prepare('UPDATE followups SET text = ?, person = ?, due = ?, item_id = ? WHERE id = ?').run(...row, id);
  });
}

export function toggleFollowUp(db, { id, done }, today) {
  tx(db, () => {
    existing(db, 'followups', id);
    db.prepare('UPDATE followups SET done_on = ? WHERE id = ?').run(done ? today : null, id);
  });
}

export function deleteFollowUp(db, { id }) {
  tx(db, () => {
    existing(db, 'followups', id);
    db.prepare('DELETE FROM followups WHERE id = ?').run(id);
  });
}
