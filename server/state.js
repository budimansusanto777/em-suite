import { mapPhab } from '../shared/phab.js';

const byNumber = new Intl.Collator('en', { numeric: true });

function groupBy(rows, key) {
  const groups = new Map();
  for (const { [key]: id, ...row } of rows) groups.set(id, [...(groups.get(id) ?? []), row]);
  return (id) => groups.get(id) ?? [];
}

/**
 * Everything the browser needs, in the shape described in the plan.
 * With `phabOff` the Phabricator copy is left out: checklists from Phabricator are empty and nothing is listed as not mapped.
 */
export function readState(db, { configured = false, phabOff = false } = {}) {
  const all = (sql) => db.prepare(sql).all().map((row) => ({ ...row }));
  const bool = (rows, ...keys) => rows.map((row) => ({ ...row, ...Object.fromEntries(keys.map((k) => [k, Boolean(row[k])])) }));

  const steps = groupBy(bool(all('SELECT item_id, id, text, done FROM steps ORDER BY position, id'), 'done'), 'item_id');
  const history = groupBy(bool(all(`
    SELECT item_id, id, from_date AS "from", to_date AS "to", reason, cause_item_id AS causeItemId, cause_away AS causeAway, cause_hold AS causeHold,
      created_at AS createdAt, cancelled FROM history ORDER BY id`), 'causeAway', 'cancelled'), 'item_id');
  const holds = groupBy(all('SELECT item_id, id, kind, reason, from_date AS "from", to_date AS "to" FROM holds ORDER BY id'), 'item_id');
  const topics = groupBy(all('SELECT meeting_id, item_id AS itemId, label, outcome, progress, used, status FROM topics ORDER BY id'), 'meeting_id');

  const meta = db.prepare('SELECT read_at, error, done_statuses, statuses FROM phab_meta WHERE id = 1').get();

  const engineers = bool(all('SELECT id, name, active, phab_username AS phabUsername, phab_phid AS phid FROM engineers ORDER BY id'), 'active');
  const items = bool(all(`
      SELECT id, type_id AS typeId, okr_id AS okrId, title, engineer_id AS engineerId, description, start, planned_end AS plannedEnd,
        current_end AS currentEnd, estimate, done_on AS doneOn, done_reported AS doneReported, phab_task AS phabTask, phab_checklist AS phabChecklist, priority, result
      FROM items ORDER BY start, id`), 'doneReported').map((i) => ({ ...i, phabLast: null, steps: steps(i.id), history: history(i.id), holds: holds(i.id) }));
  const mapped = mapPhab({
    engineers: engineers.map((e) => ({ id: e.id, phid: e.phid })),
    items,
    tasks: bool(all(`SELECT id, phid, title, status, status_name AS statusName, open, owner_phid AS ownerPhid, created_on AS createdOn,
      modified_on AS modifiedOn, closed_on AS closedOn FROM phab_tasks`), 'open'),
    subtasks: bool(all('SELECT epic_id AS epicId, task_id AS taskId, depth, leaf FROM phab_subtasks'), 'leaf'),
    pins: all('SELECT task_id AS taskId, item_id AS itemId FROM phab_pins'),
    hidden: all('SELECT task_id AS taskId, hidden_on AS hiddenOn FROM phab_hidden'),
    ticks: all('SELECT item_id AS itemId, task_id AS taskId, ticked_on AS tickedOn FROM phab_ticks'),
    doneStatuses: JSON.parse(meta.done_statuses),
  });

  return {
    engineers: engineers.map(({ phid, ...e }) => e),
    semesters: all('SELECT id, name, start, end FROM semesters ORDER BY start'),
    types: bool(all('SELECT id, name, color, away, builtin, oncall FROM types ORDER BY id'), 'away', 'builtin', 'oncall'),
    okrs: all('SELECT id, code, name, semester_id AS semesterId FROM okrs').sort((a, b) => byNumber.compare(a.code, b.code)),
    items: items.map((i) => (phabOff
      ? { ...i, steps: i.phabChecklist ? [] : i.steps }
      : { ...i, phabLast: mapped.last.get(i.id) ?? null, steps: mapped.steps.get(i.id) ?? i.steps })),
    meetings: bool(all('SELECT id, engineer_id AS engineerId, date, note, closed FROM meetings ORDER BY date, id'), 'closed')
      .map((m) => ({ ...m, topics: topics(m.id) })),
    actions: all('SELECT id, engineer_id AS engineerId, text, from_meeting_id AS fromMeetingId, done_meeting_id AS doneMeetingId, due, item_id AS itemId FROM actions ORDER BY id'),
    followUps: all('SELECT id, text, person, due, item_id AS itemId, done_on AS doneOn FROM followups ORDER BY id'),
    phab: {
      configured, readAt: meta.read_at, error: meta.error, statuses: JSON.parse(meta.statuses), doneStatuses: JSON.parse(meta.done_statuses),
      notMapped: phabOff ? { outside: [], noAssignee: [], hidden: [] } : mapped.notMapped,
    },
  };
}
