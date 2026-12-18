// Reads Phabricator, then writes the local copy in one transaction. Nothing here writes to Phabricator.
import { addDays, todayLocal } from '../../shared/dates.js';
import { tx } from '../db.js';
import { PhabError } from './conduit.js';
import { readMethods, readOpenAssigned, readStatuses, readTasks, readTree } from './read.js';

const DONE_DAYS = 14;
const BACKLOG_DAYS = 90;
const REQUIRED = ['maniphest.search', 'user.search'];

/** Statuses and methods per Phabricator URL, kept for the life of the process. */
const cache = new Map();
/** The refresh in flight per database, so a second call shares it. */
const running = new WeakMap();

export function clearPhabCache() {
  cache.clear();
}

const num = (task) => (typeof task === 'string' && /^T\d+$/.test(task) ? Number(task.slice(1)) : null);

/** This Phabricator's statuses and methods, read once per process. Refuses an install that is too old. */
export async function phabServer(config) {
  if (!cache.has(config.url)) {
    const statuses = await readStatuses(config);
    const methods = await readMethods(config);
    cache.set(config.url, { statuses, methods });
  }
  const found = cache.get(config.url);
  if (REQUIRED.some((m) => !found.methods.has(m))) throw new PhabError('This Phabricator is too old for EM-Suite.');
  return found;
}

function cutoff(db, today) {
  const semester = db.prepare('SELECT start FROM semesters WHERE start <= ? AND end >= ? ORDER BY start LIMIT 1').get(today, today);
  return semester ? semester.start : addDays(today, -BACKLOG_DAYS);
}

async function read(db, config, today) {
  const { statuses, methods } = await phabServer(config);
  const openStatuses = statuses.filter((s) => s.open).map((s) => s.value);

  const linked = db.prepare(`SELECT phab_task AS task, phab_checklist AS checklist FROM items
    WHERE phab_checklist IS NOT NULL AND (done_on IS NULL OR done_on >= ?)`).all(addDays(today, -DONE_DAYS));
  // Hidden tasks are read too, so a closed or reassigned one is seen and its hide can reset.
  const byHand = db.prepare('SELECT task_id AS id FROM phab_pins UNION SELECT task_id FROM phab_hidden').all().map((r) => r.id);
  const ids = [...new Set([...linked.map((r) => num(r.task)), ...byHand].filter((n) => n !== null))];
  const epicIds = new Set(linked.filter((r) => r.checklist === 'epic').map((r) => num(r.task)).filter((n) => n !== null));

  const tasks = new Map();
  for (const t of await readTasks(config, { ids, openStatuses })) tasks.set(t.id, t);
  const epics = [...tasks.values()].filter((t) => epicIds.has(t.id));
  const trees = await readTree(config, epics.map((t) => t.phid), methods);

  const known = new Set([...tasks.values()].map((t) => t.phid));
  const nodePhids = [...new Set([...trees.values()].flat().map((n) => n.phid))].filter((p) => !known.has(p));
  for (const t of await readTasks(config, { phids: nodePhids, openStatuses })) tasks.set(t.id, t);
  const idOf = new Map([...tasks.values()].map((t) => [t.phid, t.id]));
  const subtasks = epics.map((epic) => ({
    epicId: epic.id,
    nodes: trees.get(epic.phid).filter((n) => idOf.has(n.phid)).map((n) => ({ ...n, id: idOf.get(n.phid) })),
  }));

  const owners = db.prepare('SELECT phab_phid AS phid FROM engineers WHERE phab_phid IS NOT NULL').all().map((r) => r.phid);
  const from = cutoff(db, today);
  for (const t of await readOpenAssigned(config, owners, openStatuses)) {
    if (!tasks.has(t.id) && todayLocal(new Date(t.createdOn)) >= from) tasks.set(t.id, t);
  }
  return { statuses, openStatuses, tasks: [...tasks.values()], subtasks };
}

function write(db, { statuses, openStatuses, tasks, subtasks }) {
  tx(db, () => {
    const upsert = db.prepare(`INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on, closed_on)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET phid = excluded.phid, title = excluded.title, status = excluded.status,
        status_name = excluded.status_name, open = excluded.open, owner_phid = excluded.owner_phid,
        created_on = excluded.created_on, modified_on = excluded.modified_on, closed_on = excluded.closed_on`);
    for (const t of tasks) {
      upsert.run(t.id, t.phid, t.title, t.status, t.statusName, openStatuses.includes(t.status) ? 1 : 0,
        t.ownerPhid, t.createdOn, t.modifiedOn, t.closedOn);
    }

    const clear = db.prepare('DELETE FROM phab_subtasks WHERE epic_id = ?');
    const insert = db.prepare('INSERT INTO phab_subtasks (epic_id, task_id, depth, leaf) VALUES (?, ?, ?, ?)');
    for (const { epicId, nodes } of subtasks) {
      clear.run(epicId);
      for (const n of nodes) insert.run(epicId, n.id, n.depth, n.leaf ? 1 : 0);
    }

    db.prepare(`DELETE FROM phab_tasks WHERE id NOT IN (SELECT value FROM json_each(?))
      AND 'T' || id NOT IN (SELECT phab_task FROM items WHERE phab_task IS NOT NULL)
      AND id NOT IN (SELECT task_id FROM phab_pins)
      AND id NOT IN (SELECT task_id FROM phab_hidden)
      AND id NOT IN (SELECT task_id FROM phab_subtasks)`).run(JSON.stringify(tasks.map((t) => t.id)));

    db.prepare('UPDATE phab_meta SET read_at = ?, error = NULL, statuses = ? WHERE id = 1')
      .run(new Date().toISOString(), JSON.stringify(statuses));

    // The task follows its assignee again once that engineer has a project on an epic whose tree holds it.
    // Pins on other items, such as on-call turns, stay.
    db.prepare(`DELETE FROM phab_pins WHERE task_id IN (
      SELECT p.task_id FROM phab_pins p
      JOIN items pinned ON pinned.id = p.item_id AND pinned.phab_checklist = 'epic'
      JOIN phab_tasks t ON t.id = p.task_id
      JOIN engineers e ON e.phab_phid = t.owner_phid
      JOIN items project ON project.engineer_id = e.id AND project.phab_checklist = 'epic'
      JOIN phab_subtasks s ON s.task_id = p.task_id AND 'T' || s.epic_id = project.phab_task)`).run();

    db.prepare(`DELETE FROM phab_hidden WHERE task_id IN (
      SELECT h.task_id FROM phab_hidden h JOIN phab_tasks t ON t.id = h.task_id WHERE t.owner_phid IS NOT h.owner_phid)`).run();
  });
}

async function run(db, config, today) {
  let copy;
  try {
    copy = await read(db, config, today);
  } catch (error) {
    // Only a safe message is stored: a PhabError never holds the token, other errors might.
    const message = error instanceof PhabError ? error.message : 'Phabricator could not be reached.';
    db.prepare('UPDATE phab_meta SET error = ? WHERE id = 1').run(message);
    return;
  }
  write(db, copy);
}

/** Reads Phabricator and updates the copy. A failed read is stored in phab_meta.error and never thrown. */
export function refresh(db, config, today) {
  if (!running.has(db)) {
    running.set(db, run(db, config, today).finally(() => running.delete(db)));
  }
  return running.get(db);
}

/**
 * A refresh that reads after the latest save. One already running may have read the items before that save,
 * so it is awaited, whatever its result, and then a new one is started or joined.
 */
export async function refreshAfterSave(db, config, today) {
  await running.get(db)?.catch(() => {});
  return refresh(db, config, today);
}
