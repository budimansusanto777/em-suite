// Commands that tie items to Phabricator tasks. They only write the local database.
import { InputError, tx } from './db.js';
import { existing, refuseSecondEpicProject, taskNumber } from './input.js';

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

/** The copied task for a T-number, or an InputError when the copy does not hold it. */
function copied(db, value) {
  const task = taskNumber(value, 'task');
  const row = db.prepare('SELECT * FROM phab_tasks WHERE id = ?').get(Number(task.slice(1)));
  if (!row) throw new InputError(`Phabricator has no task ${task}`);
  return row;
}

/**
 * True when a project already holds the task: it is an item's own task, or a leaf of an epic
 * on which its owner's engineer has a project.
 */
function mapped(db, task) {
  if (db.prepare('SELECT 1 FROM items WHERE phab_task = ?').get(`T${task.id}`)) return true;
  return Boolean(task.owner_phid && db.prepare(`SELECT 1 FROM phab_subtasks s
    JOIN items i ON i.phab_checklist = 'epic' AND i.phab_task = 'T' || s.epic_id
    JOIN engineers e ON e.id = i.engineer_id AND e.phab_phid = ?
    WHERE s.task_id = ? AND s.leaf = 1`).get(task.owner_phid, task.id));
}

/**
 * Whether the item may hold the task by hand. A task that a project already holds never may. Otherwise the item is one of:
 * an on-call turn of the owner's engineer, done or not;
 * an open project on an epic whose tree holds the task as a leaf;
 * an open manual OKR project of the owner's engineer, for a task in no linked tree.
 */
function canPin(db, task, item) {
  if (mapped(db, task)) return false;
  const owner = task.owner_phid && db.prepare('SELECT id FROM engineers WHERE phab_phid = ?').get(task.owner_phid);
  const mine = Boolean(owner) && owner.id === item.engineer_id;
  if (mine && existing(db, 'types', item.type_id).oncall) return true;
  if (item.done_on) return false;
  const inTree = () => Boolean(db.prepare(`SELECT 1 FROM phab_subtasks s
    JOIN items i ON i.phab_checklist = 'epic' AND i.phab_task = 'T' || s.epic_id
    WHERE s.task_id = ?`).get(task.id));
  if (item.phab_checklist === 'epic') {
    return Boolean(db.prepare('SELECT 1 FROM phab_subtasks WHERE epic_id = ? AND task_id = ? AND leaf = 1')
      .get(Number(item.phab_task.slice(1)), task.id));
  }
  return mine && item.okr_id !== null && item.phab_checklist === null && !inTree();
}

/** Puts a task on an item's checklist. A task has one pin, so a new one replaces the old. */
export function pinTask(db, { task, itemId }, today) {
  tx(db, () => {
    const row = copied(db, task), item = existing(db, 'items', itemId);
    if (!canPin(db, row, item)) throw new InputError('This task cannot be added to that schedule.');
    db.prepare('INSERT OR REPLACE INTO phab_pins (task_id, item_id, created_on) VALUES (?, ?, ?)').run(row.id, item.id, today);
  });
}

export function unpinTask(db, { task }) {
  tx(db, () => {
    db.prepare('DELETE FROM phab_pins WHERE task_id = ?').run(Number(taskNumber(task, 'task').slice(1)));
  });
}

/** Ticks or unticks a Phabricator step on one project. Phabricator itself is never changed. A tick keeps its first date. */
export function tickTask(db, { itemId, task, done }, today) {
  tx(db, () => {
    const row = copied(db, task), item = existing(db, 'items', itemId);
    if (done) db.prepare('INSERT OR IGNORE INTO phab_ticks (item_id, task_id, ticked_on) VALUES (?, ?, ?)').run(item.id, row.id, today);
    else db.prepare('DELETE FROM phab_ticks WHERE item_id = ? AND task_id = ?').run(item.id, row.id);
  });
}

/** Hides a task from Not mapped. The owner is kept, so the task comes back when its assignee changes. */
export function hideTask(db, { task }, today) {
  tx(db, () => {
    const row = copied(db, task);
    db.prepare('INSERT OR REPLACE INTO phab_hidden (task_id, owner_phid, hidden_on) VALUES (?, ?, ?)').run(row.id, row.owner_phid, today);
  });
}

export function unhideTask(db, { task }) {
  tx(db, () => {
    db.prepare('DELETE FROM phab_hidden WHERE task_id = ?').run(Number(taskNumber(task, 'task').slice(1)));
  });
}

/** The closed statuses that count as done. The mapping reads them with the state, so no refresh is needed. */
export function saveDoneStatuses(db, { list }) {
  tx(db, () => {
    if (!Array.isArray(list) || !list.length) throw new InputError('Choose at least one status.');
    const closed = new Set(JSON.parse(db.prepare('SELECT statuses FROM phab_meta WHERE id = 1').get().statuses).filter((s) => !s.open).map((s) => s.value));
    if (!list.every((value) => closed.has(value))) throw new InputError('Only closed statuses can count as done.');
    db.prepare('UPDATE phab_meta SET done_statuses = ? WHERE id = 1').run(JSON.stringify([...new Set(list)]));
  });
}
