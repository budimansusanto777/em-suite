import { addDays, isWeekday, weekdaysAfter } from './dates.js';

/** Percentage points by which used time may lead progress before an item counts as lagging. */
export const LAG_POINTS = 20;

/** Worst first. */
export const CONDITIONS = ['Meleset', 'Tertinggal', 'Belum ada checklist', 'Sesuai', 'Belum mulai', 'Selesai'];

/** In the order the Dashboard shows them. */
export const STATUSES = ['Selesai', 'Ongoing', 'Blocked', 'Belum mulai', 'Deprio'];

const typeOf = (state, item) => state.types.find((t) => t.id === item.typeId);

export const isAway = (state, item) => Boolean(typeOf(state, item)?.away);

export function itemLabel(state, item) {
  const okr = state.okrs.find((o) => o.id === item.okrId);
  if (okr) return `${okr.code}: ${item.title}`;
  const type = typeOf(state, item).name;
  return item.title ? `${type}: ${item.title}` : type;
}

export const awayRanges = (state, engineerId) => state.items
  .filter((i) => i.engineerId === engineerId && isAway(state, i))
  .map((i) => ({ start: i.start, end: i.currentEnd }));

export function workdays(start, end, away) {
  let n = 0;
  for (let day = start; day <= end; day = addDays(day, 1)) {
    if (isWeekday(day) && !away.some((r) => r.start <= day && day <= r.end)) n++;
  }
  return n;
}

export const estimateFor = (start, plannedEnd, away) => Math.max(1, workdays(start, plannedEnd, away));

export const openHold = (item) => (item.doneOn ? undefined : item.holds.find((h) => !h.to));

export const isDeprio = (item) => openHold(item)?.kind === 'deprio';

export function statusOf(item, today) {
  if (item.doneOn) return 'Selesai';
  const hold = openHold(item);
  if (hold) return hold.kind === 'deprio' ? 'Deprio' : 'Blocked';
  return item.start > today ? 'Belum mulai' : 'Ongoing';
}

/** Days under deprio. Work resumes on `to`, so that day counts again. */
const pauses = (item) => item.holds.filter((h) => h.kind === 'deprio')
  .map((h) => ({ start: h.from, end: h.to ? addDays(h.to, -1) : '9999-12-31' }));

export const actualDays = (item, today, away) => workdays(item.start, item.doneOn ?? today, [...away, ...pauses(item)]);

export const usedPercent = (item, today, away) => Math.round(actualDays(item, today, away) / item.estimate * 100);

const doneSteps = (item) => (item.doneOn ? item.steps.length : item.steps.filter((s) => s.done).length);

export function progress(item) {
  if (item.doneOn) return 100;
  return item.steps.length ? Math.round(doneSteps(item) / item.steps.length * 100) : null;
}

/** Weekdays an item moved past its original target, split into leave, deprio and everything else. */
export function shift(item) {
  const total = weekdaysAfter(item.plannedEnd, item.doneOn ?? item.currentEnd);
  const active = item.history.filter((h) => !h.cancelled);
  const byLeave = active.filter((h) => h.causeAway).reduce((n, h) => n + weekdaysAfter(h.from, h.to), 0);
  const byHold = active.reduce((n, h) => n + (h.causeHold ?? 0), 0);
  const leave = Math.min(total, byLeave), held = Math.min(total - leave, byHold);
  return { total, leave, held, late: total - leave - held };
}

export function condition(item, today, away) {
  if (item.doneOn) return 'Selesai';
  if (isDeprio(item)) return 'Deprio';
  if (item.currentEnd < today || shift(item).late > 0) return 'Meleset';
  if (item.start > today) return 'Belum mulai';
  const done = progress(item);
  if (done === null) return 'Belum ada checklist';
  return usedPercent(item, today, away) - done >= LAG_POINTS ? 'Tertinggal' : 'Sesuai';
}

/** Deprio items are left out, as if they were not planned. */
export function okrProgress(items) {
  const planned = items.filter((i) => !isDeprio(i)), counted = planned.filter((i) => i.steps.length);
  const total = counted.reduce((n, i) => n + i.steps.length, 0);
  const done = counted.reduce((n, i) => n + doneSteps(i), 0);
  return {
    done,
    total,
    percent: total ? Math.round(done / total * 100) : null,
    uncounted: planned.filter((i) => !i.steps.length && !i.doneOn).length,
  };
}

export function okrCondition(conditions) {
  if (!conditions.length) return 'Belum dijadwalkan';
  const rest = conditions.filter((c) => c !== 'Deprio');
  if (rest.length < conditions.length && rest.every((c) => c === 'Selesai')) return 'Deprio';
  const worst = CONDITIONS.find((c) => rest.includes(c));
  return worst === 'Belum mulai' && conditions.includes('Selesai') ? 'Sesuai' : worst;
}

export const exceedsSemester = (item, semester) => Boolean(semester) && (item.doneOn ?? item.currentEnd) > semester.end;

/** What a 1 on 1 lists: work to discuss, and work finished outside a meeting since the last one. */
export function meetingItems(state, meeting) {
  const mine = state.items.filter((i) => i.engineerId === meeting.engineerId && !isAway(state, i));
  const discussed = (i) => meeting.topics.some((t) => t.itemId === i.id);
  const horizon = addDays(meeting.date, 7);
  return {
    open: mine.filter((i) => discussed(i) || (!i.doneOn && i.start <= horizon)),
    doneBetween: mine.filter((i) => i.doneOn && !i.doneReported && !discussed(i)),
  };
}
