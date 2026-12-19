// Commands that tie items to Phabricator tasks. They only write the local database.
import { InputError, tx } from './db.js';
import { existing, refuseSecondEpicProject } from './input.js';

const SOURCES = ['manual', 'epic', 'task'];

/**
 * Where the item's checklist comes from: its manual steps, its epic's subtasks, or its own task.
 * `epic` and the Phabricator sources need `phabChecked`, set by the check. The steps table is never touched.
 */
export function setChecklistSource(db, { id, source, epic, phabChecked }) {
  tx(db, () => {
    const item = existing(db, 'items', id);
    const type = existing(db, 'types', item.type_id);
    if (type.away) throw new InputError('This schedule is not work.');
    if (!SOURCES.includes(source)) throw new InputError('Choose where the checklist comes from.', 'checklist');
    // Without Phabricator settings no check ran, so an item can only go back to its manual checklist.
    if (source !== 'manual' && phabChecked !== true) throw new InputError('Phabricator is not set up.', 'source');
    let task = item.phab_task;
    // A checked epic is always stored. A blank one unlinks a manual checklist and is refused for an epic one.
    // A missing epic (undefined) keeps the stored task.
    if (phabChecked === true && epic) task = epic;
    if (phabChecked === true && epic === null) {
      if (source === 'epic') throw new InputError('Write the epic number.', 'epic');
      if (source === 'manual') task = null;
    }
    if (source === 'epic') {
      if (!type.builtin) throw new InputError('Only OKR projects can follow an epic.', 'checklist');
      if (!task) throw new InputError('Enter the epic, such as T12345.', 'epic');
    }
    if (source === 'task') {
      if (type.builtin) throw new InputError('An OKR project follows an epic, not one task.', 'checklist');
      if (!task) throw new InputError('Add the Phabricator task first.', 'task');
    }
    db.prepare('UPDATE items SET phab_task = ?, phab_checklist = ? WHERE id = ?').run(task, source === 'manual' ? null : source, id);
    refuseSecondEpicProject(db, id);
  });
}
