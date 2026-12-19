import { statusOf } from './calc.js';
import { diffDays, todayLocal } from './dates.js';

export const QUIET_DAYS = 7;

const day = (iso) => todayLocal(new Date(iso));
const num = (task) => (typeof task === 'string' && /^T\d+$/.test(task) ? Number(task.slice(1)) : null);

/**
 * Turns the Phabricator copy into checklist steps, the last update per item and the Not mapped groups.
 * Pure: no database, no network.
 */
export function mapPhab({ engineers, items, tasks, subtasks, pins, hidden, ticks = [], doneStatuses = ['resolved'] }) {
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const engineerByPhid = new Map(engineers.filter((e) => e.phid).map((e) => [e.phid, e.id]));
  const done = new Set(doneStatuses);
  const pinned = new Set(pins.map((p) => p.taskId));
  const hiddenIds = new Set(hidden.map((h) => h.taskId));
  const tickOn = new Map(ticks.map((t) => [`${t.itemId}:${t.taskId}`, t.tickedOn]));

  const epicItems = items.filter((i) => i.phabChecklist === 'epic' && num(i.phabTask) !== null);
  const linkedEpics = [...new Set(epicItems.map((i) => num(i.phabTask)))].sort((a, b) => a - b);
  const leavesOf = new Map();
  const leafSet = new Map();
  const treeEpic = new Map();
  for (const epic of linkedEpics) {
    const rows = subtasks.filter((s) => s.epicId === epic);
    leavesOf.set(epic, rows.filter((s) => s.leaf).map((s) => s.taskId).sort((a, b) => a - b));
    leafSet.set(epic, new Set(leavesOf.get(epic)));
    for (const s of rows) treeEpic.set(s.taskId, [...(treeEpic.get(s.taskId) ?? []), epic]);
  }
  const itemTasks = new Set(items.map((i) => num(i.phabTask)).filter((n) => n !== null));
  // A task that is an item's own checklist counts there only, never also as an epic leaf.
  const ownTasks = new Set(items.filter((i) => i.phabChecklist === 'task').map((i) => num(i.phabTask)).filter((n) => n !== null));

  // `pinned` marks a task added to the item by hand, which can be taken off again.
  // A step is done when Phabricator says so or the lead ticked it on this item.
  const toStep = (task, pinned, tickedOn) => ({
    id: `T${task.id}`, text: task.title, done: done.has(task.status) || Boolean(tickedOn),
    phab: {
      task: `T${task.id}`, status: task.status, statusName: task.statusName,
      resolvedOn: done.has(task.status) && task.closedOn ? day(task.closedOn) : null, modifiedOn: day(task.modifiedOn),
      ...(pinned ? { pinned: true } : {}),
      // Once Phabricator counts it done, that wins: the step shows its close, not the tick.
      ...(tickedOn && !done.has(task.status) ? { tickedOn } : {}),
    },
  });
  const counts = (task) => task && (task.open || done.has(task.status));

  const steps = new Map();
  const last = new Map();
  for (const item of items) {
    const taskIds = [];
    if (item.phabChecklist === 'epic') {
      const phid = engineers.find((e) => e.id === item.engineerId)?.phid;
      for (const id of leavesOf.get(num(item.phabTask)) ?? []) if (phid && !ownTasks.has(id) && taskById.get(id)?.ownerPhid === phid) taskIds.push(id);
    } else if (item.phabChecklist === 'task') {
      const id = num(item.phabTask);
      if (id !== null) taskIds.push(id);
    }
    const mine = pins.filter((p) => p.itemId === item.id).map((p) => p.taskId).sort((a, b) => a - b);
    if (!item.phabChecklist && !mine.length) continue;
    const mapped = [...new Set([...taskIds, ...mine])].map((id) => taskById.get(id)).filter(counts).map((t) => toStep(t, !taskIds.includes(t.id), tickOn.get(`${item.id}:${t.id}`)));
    steps.set(item.id, [...(item.phabChecklist ? [] : item.steps ?? []), ...mapped]);
    let latest = null;
    for (const s of mapped) {
      const at = taskById.get(Number(s.id.slice(1))).modifiedOn;
      if (!latest || at > latest.at) latest = { at, task: s.id };
    }
    if (latest) last.set(item.id, { on: day(latest.at), task: latest.task });
  }

  const hasProject = new Set(epicItems.map((i) => `${i.engineerId}:${num(i.phabTask)}`));
  const row = (task, epic = treeEpic.get(task.id)?.[0]) => {
    const engineerId = engineerByPhid.get(task.ownerPhid) ?? null;
    return {
      task: `T${task.id}`, title: task.title, statusName: task.statusName, engineerId, assigned: Boolean(task.ownerPhid),
      epic: epic === undefined ? null : `T${epic}`, createdOn: day(task.createdOn), modifiedOn: day(task.modifiedOn),
    };
  };
  const order = (rows) => rows.sort((a, b) => a.createdOn.localeCompare(b.createdOn) || num(a.task) - num(b.task));

  const outside = [];
  const noAssignee = [];
  for (const task of tasks) {
    // A task that is an item's own task is on a schedule already, in either group.
    if (!task.open || hiddenIds.has(task.id) || pinned.has(task.id) || itemTasks.has(task.id)) continue;
    const engineerId = engineerByPhid.get(task.ownerPhid);
    if (treeEpic.has(task.id)) {
      const leafEpics = treeEpic.get(task.id).filter((e) => leafSet.get(e).has(task.id));
      if (leafEpics.length && leafEpics.every((e) => engineerId === undefined || !hasProject.has(`${engineerId}:${e}`))) noAssignee.push(row(task, leafEpics[0]));
    } else if (engineerId !== undefined) outside.push(row(task));
  }
  // A hidden task that was closed since needs no attention, so it is not listed.
  const hiddenRows = hidden.filter((h) => taskById.get(h.taskId)?.open).map((h) => ({ ...row(taskById.get(h.taskId)), hiddenOn: h.hiddenOn }));
  return { steps, last, notMapped: { outside: order(outside), noAssignee: order(noAssignee), hidden: order(hiddenRows) } };
}

/**
 * What the 1 on 1 and the project detail should raise: all linked work done, or no update for a week.
 * `resolved` wins over `quiet`. A step's date is its close date, else its tick date; with none, the last update, then today.
 */
export function phabPrompt(item, today) {
  const linked = item.steps.filter((s) => s.phab);
  if (!item.doneOn && linked.length && item.steps.every((s) => s.done)) {
    const dates = linked.map((s) => s.phab.resolvedOn ?? s.phab.tickedOn).filter(Boolean).sort();
    return { kind: 'resolved', on: dates.at(-1) ?? item.phabLast?.on ?? today, count: linked.length };
  }
  if (item.phabLast && statusOf(item, today) === 'Ongoing') {
    const days = diffDays(item.phabLast.on, today);
    if (days >= QUIET_DAYS) return { kind: 'quiet', days, task: item.phabLast.task };
  }
  return null;
}

/** The date Mark done starts at: the last Resolved date, not after today and not before the project started. */
export const doneDate = (prompt, item, today) => {
  if (prompt?.kind !== 'resolved') return undefined;
  const on = prompt.on < today ? prompt.on : today;
  return on > item.start ? on : item.start;
};

const turnWhen = (item, today) => {
  if (item.currentEnd < today) return 'Past';
  return item.start > today ? 'Upcoming' : 'Running';
};

/** True when the turn runs on that day. */
export const covers = (item, day) => item.start <= day && day <= item.currentEnd;

/** The semester that contains today, which limits the on-call turns offered. Undefined when none does. */
export const turnSemester = (state, today) => state.semesters.find((s) => s.start <= today && today <= s.end);

/**
 * The engineer's on-call turns in the semester that contains today, or every turn when no semester does, sorted by start.
 * `count` is the number of Phabricator tasks already on the turn.
 */
export function onCallTurns(state, engineerId, today) {
  const oncall = new Set(state.types.filter((t) => t.oncall).map((t) => t.id));
  const semester = turnSemester(state, today);
  return state.items
    .filter((i) => oncall.has(i.typeId) && i.engineerId === engineerId && (!semester || (i.start <= semester.end && i.currentEnd >= semester.start)))
    .sort((a, b) => a.start.localeCompare(b.start) || a.id - b.id)
    .map((item) => ({ item, when: turnWhen(item, today), count: item.steps.filter((s) => s.phab).length }));
}

/** The turn picked first: the one covering the day the task was created, else the one running today, else the nearest. Ties go to the earlier turn. */
export function defaultTurn(turns, createdOn, today) {
  const on = (day) => turns.find(({ item }) => covers(item, day));
  const away = ({ item }) => (today < item.start ? diffDays(today, item.start) : Math.max(0, diffDays(item.currentEnd, today)));
  return on(createdOn) ?? on(today) ?? turns.reduce((best, t) => (!best || away(t) < away(best) ? t : best), undefined);
}
