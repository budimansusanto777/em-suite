// Async checks that run before a command, outside any transaction. Each one only reads Phabricator.
// A check sets `phabChecked`, so the command knows the Phabricator values in its args came from here.
import { InputError } from '../db.js';
import { taskNumber } from '../input.js';
import { PhabError } from './conduit.js';
import { readTasks, readTree, readUsers, readUsersByPhid } from './read.js';
import { phabServer } from './refresh.js';

const blank = (value) => String(value ?? '').trim() === '';

async function openStatuses(config) {
  const { statuses } = await phabServer(config);
  return statuses.filter((s) => s.open).map((s) => s.value);
}

/** The task with this number, or null when Phabricator has none. */
async function readTask(config, task) {
  const [found] = await readTasks(config, { ids: [Number(task.slice(1))], openStatuses: await openStatuses(config) });
  return found ?? null;
}

/** Rows with a new or changed `phabUsername` get `phab: { username, phid }`. Other rows keep what is stored. */
async function saveEngineers(db, config, args) {
  if (!Array.isArray(args.list)) return { ...args, phabChecked: true };
  const stored = db.prepare('SELECT phab_username AS username FROM engineers WHERE id = ?');
  const list = args.list.map((e) => {
    const { phab, ...rest } = e ?? {};
    return rest;
  });
  const asked = [];
  list.forEach((e, row) => {
    if (!Object.hasOwn(e, 'phabUsername')) return;
    const username = String(e.phabUsername ?? '').trim();
    const old = e.id ? stored.get(e.id)?.username ?? null : null;
    if (e.id && (username || null) === old) return;
    if (username) asked.push({ e, row, username });
    else e.phab = { username: null, phid: null };
  });
  if (asked.length) {
    let found;
    try {
      found = await readUsers(config, [...new Set(asked.map((a) => a.username))]);
    } catch (error) {
      if (!(error instanceof PhabError)) throw error;
      throw new InputError('Phabricator could not be reached, so the usernames were not checked. Nothing was saved.');
    }
    // Phabricator matches usernames without case, so the stored name is the one Phabricator gives.
    const byLower = new Map([...found].map(([username, phid]) => [username.toLowerCase(), { username, phid }]));
    for (const { e, row, username } of asked) {
      const user = byLower.get(username.toLowerCase());
      if (!user) throw new InputError(`Phabricator has no user ${username}`, 'phabUsername', row);
      e.phab = user;
    }
  }
  return { ...args, list, phabChecked: true };
}

/**
 * True when the save links a Phabricator checklist that differs from the stored one, so the copy may not hold it yet.
 * `item` is the stored row, or undefined for a new item. A switch back to manual needs no read.
 */
function linkChanged(item, args, epicTask) {
  if (!item) return Boolean(epicTask || args.fromTask);
  const source = args.checklist ?? args.source ?? (epicTask ? 'epic' : null);
  if (!['epic', 'task'].includes(source)) return false;
  return source !== item.phab_checklist || (epicTask ?? item.phab_task) !== item.phab_task;
}

/**
 * An `epic` arg becomes a checked T-number, or null when blank. A missing `epic` stays missing, so the
 * command keeps the stored task. An epic already stored on the item is not read again.
 * `phabLinkChanged` says whether the copy must be read after the save.
 */
async function epic(db, config, args, isNew) {
  const item = !isNew && Number.isInteger(args.id) ? db.prepare('SELECT phab_task, phab_checklist FROM items WHERE id = ?').get(args.id) : undefined;
  const checked = (task) => ({ ...args, ...(task === undefined ? {} : { epic: task }), phabChecked: true, phabLinkChanged: linkChanged(item, args, task) });
  if (args.epic === undefined) return checked(undefined);
  if (blank(args.epic)) return checked(null);
  const task = taskNumber(args.epic, 'epic');
  if (item?.phab_task !== task) {
    let found;
    try {
      found = await readTask(config, task);
    } catch (error) {
      if (!(error instanceof PhabError)) throw error;
      throw new InputError('Phabricator could not be reached. Try again, or add the project without an epic.', 'epic');
    }
    if (!found) throw new InputError(`Phabricator has no task ${task}`, 'epic');
  }
  return checked(task);
}

export const CHECKS = {
  saveEngineers,
  addItem: (db, config, args) => epic(db, config, args, true),
  updateItem: (db, config, args) => epic(db, config, args, false),
  setChecklistSource: (db, config, args) => epic(db, config, args, false),
};

/** Commands after which the copy is read again, so a new checklist shows at once. */
export const REFRESH_AFTER = new Set(['addItem', 'updateItem', 'setChecklistSource']);

/** What the Add project form shows for an epic: its title and how many leaf tasks each username has. */
export async function previewEpic(config, task) {
  const number = taskNumber(task, 'epic');
  const epicTask = await readTask(config, number);
  if (!epicTask) throw new InputError(`Phabricator has no task ${number}`, 'epic');
  const { statuses, methods } = await phabServer(config);
  const open = statuses.filter((s) => s.open).map((s) => s.value);
  const tree = (await readTree(config, [epicTask.phid], methods)).get(epicTask.phid);
  const leaves = await readTasks(config, { phids: tree.filter((n) => n.leaf).map((n) => n.phid), openStatuses: open });
  const owners = [...new Set(leaves.map((t) => t.ownerPhid).filter(Boolean))];
  const names = await readUsersByPhid(config, owners);
  const counts = new Map();
  for (const t of leaves) {
    const username = names.get(t.ownerPhid) ?? null;
    counts.set(username, (counts.get(username) ?? 0) + 1);
  }
  const rows = [...counts].map(([username, count]) => ({ username, count }));
  rows.sort((a, b) => (a.username === null) - (b.username === null) || String(a.username).localeCompare(String(b.username)));
  return { task: number, title: epicTask.title, statusName: epicTask.statusName, counts: rows };
}
