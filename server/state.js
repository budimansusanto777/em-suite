const byNumber = new Intl.Collator('en', { numeric: true });

function groupBy(rows, key) {
  const groups = new Map();
  for (const { [key]: id, ...row } of rows) groups.set(id, [...(groups.get(id) ?? []), row]);
  return (id) => groups.get(id) ?? [];
}

/** Everything the browser needs, in the shape described in the plan. */
export function readState(db, { configured = false } = {}) {
  const all = (sql) => db.prepare(sql).all().map((row) => ({ ...row }));
  const bool = (rows, ...keys) => rows.map((row) => ({ ...row, ...Object.fromEntries(keys.map((k) => [k, Boolean(row[k])])) }));

  const steps = groupBy(bool(all('SELECT item_id, id, text, done FROM steps ORDER BY position, id'), 'done'), 'item_id');
  const history = groupBy(bool(all(`
    SELECT item_id, id, from_date AS "from", to_date AS "to", reason, cause_item_id AS causeItemId, cause_away AS causeAway, cause_hold AS causeHold,
      created_at AS createdAt, cancelled FROM history ORDER BY id`), 'causeAway', 'cancelled'), 'item_id');
  const holds = groupBy(all('SELECT item_id, id, kind, reason, from_date AS "from", to_date AS "to" FROM holds ORDER BY id'), 'item_id');
  const topics = groupBy(all('SELECT meeting_id, item_id AS itemId, label, outcome, progress, used, status FROM topics ORDER BY id'), 'meeting_id');

  const meta = db.prepare('SELECT read_at, error, done_statuses, statuses FROM phab_meta WHERE id = 1').get();

  return {
    engineers: bool(all('SELECT id, name, active, phab_username AS phabUsername FROM engineers ORDER BY id'), 'active'),
    semesters: all('SELECT id, name, start, end FROM semesters ORDER BY start'),
    types: bool(all('SELECT id, name, color, away, builtin, oncall FROM types ORDER BY id'), 'away', 'builtin', 'oncall'),
    okrs: all('SELECT id, code, name, semester_id AS semesterId FROM okrs').sort((a, b) => byNumber.compare(a.code, b.code)),
    items: bool(all(`
      SELECT id, type_id AS typeId, okr_id AS okrId, title, engineer_id AS engineerId, description, start, planned_end AS plannedEnd,
        current_end AS currentEnd, estimate, done_on AS doneOn, done_reported AS doneReported, phab_task AS phabTask, phab_checklist AS phabChecklist, priority, result
      FROM items ORDER BY start, id`), 'doneReported').map((i) => ({ ...i, phabLast: null, steps: steps(i.id), history: history(i.id), holds: holds(i.id) })),
    meetings: bool(all('SELECT id, engineer_id AS engineerId, date, note, closed FROM meetings ORDER BY date, id'), 'closed')
      .map((m) => ({ ...m, topics: topics(m.id) })),
    actions: all('SELECT id, engineer_id AS engineerId, text, from_meeting_id AS fromMeetingId, done_meeting_id AS doneMeetingId, due, item_id AS itemId FROM actions ORDER BY id'),
    followUps: all('SELECT id, text, person, due, item_id AS itemId, done_on AS doneOn FROM followups ORDER BY id'),
    phab: {
      configured, readAt: meta.read_at, error: meta.error, statuses: JSON.parse(meta.statuses), doneStatuses: JSON.parse(meta.done_statuses),
      notMapped: { outside: [], noAssignee: [], hidden: [] },
    },
  };
}
