import {
  awayRanges, condition, exceedsSemester, isAway, isDeprio, itemLabel, openHold, pauses, progress, shift, statusOf, usedPercent, workdays,
} from '../../shared/calc.js';
import { weekdaysAfter } from '../../shared/dates.js';
import { phabSteps } from './phab.js';

export { itemLabel };

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
export const fmt = (date) => dayMonth.format(new Date(`${date}T00:00:00Z`));

/** `<option>` tags for `[value, text]` pairs. */
export const opts = (pairs, selected) => pairs
  .map(([value, text]) => `<option value="${esc(value)}"${String(value) === String(selected) ? ' selected' : ''}>${esc(text)}</option>`)
  .join('');

export const byId = (list, id) => list.find((x) => x.id === id);
/** `n` with `word`, plural when `n` is not 1. */
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const okrName = (okr) => `${okr.code} ${okr.name}`;
export const projectsOf = (state, okr) => state.items.filter((i) => i.okrId === okr.id);
export const semesterOf = (state, item) => byId(state.semesters, byId(state.okrs, item.okrId)?.semesterId) ?? null;
export const openMeeting = (state, engineerId) => state.meetings.find((m) => m.engineerId === engineerId && !m.closed);

/** A page title from its parts, without the empty ones. */
export function headline(parts, fallback = '') {
  const text = parts.filter(Boolean).join(', ') || fallback;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Conditions that need attention, worst first. */
export const ALERTS = ['Slipped', 'Behind'];

/** Only lateness is red. Lagging work is not late yet, so it is bold. */
export const conditionText = (text) => (text === 'Slipped' ? `<span class="late">${text}</span>` : text === 'Behind' ? `<b>${text}</b>` : text);

const STATUS_CLASS = { Done: 's-done', Ongoing: 's-going', Blocked: 's-stop', 'Not started': 's-wait', Deprio: 's-rest' };
export const statusClass = (status) => STATUS_CLASS[status];

/** A pattern mark with the status name next to it. */
export const statusMark = (status) => `<span class="st"><i class="key ${statusClass(status)}"></i>${status}</span>`;

/** Status with its reason, and a button to change it while the work is open. */
export function statusLine(item, today) {
  const hold = openHold(item);
  return `<p>${statusMark(statusOf(item, today))}${hold ? ` since ${fmt(hold.from)}: ${esc(hold.reason)}` : ''}${
    item.doneOn ? '' : ` <button class="link" data-act="status" data-v="${item.id}">Change status</button>`}</p>`;
}

/** One sentence on what needs attention about a work item. */
export function statusText(state, item, today) {
  const { total, leave, held, late } = shift(item);
  const excused = [leave && `${plural(leave, 'workday')} for leave`, held && `${plural(held, 'workday')} for deprio`].filter(Boolean).join(', ');
  const out = [];
  if (item.doneOn) {
    out.push(`<span class="muted">Done ${fmt(item.doneOn)}</span>`);
    if (late) out.push(`<span class="late">late by ${plural(late, 'workday')}</span>`);
    if (excused) out.push(`<span>pushed back ${excused}</span>`);
    return out.join(', ');
  }
  if (isDeprio(item)) return '<span class="muted">On hold, not counted</span>';
  if (item.currentEnd < today) out.push(`<span class="late">${plural(weekdaysAfter(item.currentEnd, today), 'workday')} past target</span>`);
  if (late) {
    const part = [leave && `${leave} of them for leave`, held && `${held} of them for deprio`].filter(Boolean).map((s) => `, ${s}`).join('');
    out.push(`<span class="late">Pushed back ${plural(total, 'workday')} from ${fmt(item.plannedEnd)}${part}</span>`);
  } else if (excused) out.push(`<span>Pushed back ${excused}</span>`);
  const semester = semesterOf(state, item);
  if (exceedsSemester(item, semester)) out.push(`<span class="late">Past the end of ${esc(semester.name)}</span>`);
  const away = awayRanges(state, item.engineerId);
  if (condition(item, today, away) === 'Behind') out.push('<b>Behind schedule</b>');
  const paused = pauses(item), cut = workdays(item.start, item.currentEnd, paused) - workdays(item.start, item.currentEnd, [...paused, ...away]) - leave;
  if (cut > 0) out.push(`<span>${plural(cut, 'workday')} lost to time away</span>`);
  return out.join(', ') || '<span class="muted">On plan</span>';
}

export function progressLine(state, item, today) {
  if (isAway(state, item)) return '';
  const value = progress(item), used = usedPercent(item, today, awayRanges(state, item.engineerId));
  if (value === null) return '<p>No checklist, so progress cannot be counted</p>';
  return `<p>Progress ${value}%, time used ${used}%</p>`;
}

export const stepCount = (item) => `${item.steps.filter((s) => s.done).length} of ${item.steps.length}`;

export const manualStep = (s) => `
  <li><label class="check"><input type="checkbox" data-act="check" data-v="${s.id}"${s.done ? ' checked' : ''}><span>${esc(s.text)}</span></label></li>`;

/**
 * Steps read from Phabricator have no checkbox, so a list with any of them is drawn by `phabSteps`.
 * `removable` gives tasks added by hand a Remove button.
 */
export function stepList(item, removable = false) {
  if (!item.steps.length) return '';
  return item.steps.some((s) => s.phab) ? phabSteps(item, removable) : `<ul class="steps">${item.steps.map(manualStep).join('')}</ul>`;
}

/** What a finished project achieved, or a button to fill it in. Other work has no result. */
export function resultText(item) {
  if (!item.okrId || !item.doneOn) return '';
  return item.result ? `<p class="result">${esc(item.result)}</p>`
    : `<small class="muted">No result yet. <button class="link" data-act="result" data-v="${item.id}" aria-label="Add result for ${esc(item.title)}">Add result</button></small>`;
}

/**
 * Follow ups and 1 on 1 action items in one shape. The letter in `key` says which of the two it is.
 * `locked` means that a closed 1 on 1 reports the action item as done.
 */
export function allFollowUps(state) {
  return [
    ...state.followUps.map((f) => ({ ...f, key: `f${f.id}`, done: Boolean(f.doneOn), locked: false })),
    ...state.actions.map((a) => {
      const doneIn = byId(state.meetings, a.doneMeetingId);
      return {
        id: a.id, key: `a${a.id}`, text: a.text, person: byId(state.engineers, a.engineerId).name, due: a.due, itemId: a.itemId,
        from: byId(state.meetings, a.fromMeetingId), done: Boolean(doneIn), doneIn, locked: Boolean(doneIn?.closed),
      };
    }),
  ];
}

export const followPeople = (list) => [...new Set(list.map((f) => f.person))].sort((a, b) => a.localeCompare(b, 'en'));

export function dueText(f, today) {
  if (f.done) return f.doneIn ? `Done in the 1 on 1 of ${fmt(f.doneIn.date)}` : `Done ${fmt(f.doneOn)}`;
  if (!f.due) return '<span class="muted">No due date</span>';
  if (f.due === today) return '<b>Today</b>';
  if (f.due > today) return fmt(f.due);
  const days = weekdaysAfter(f.due, today);
  return `${fmt(f.due)}<br><span class="late">${days ? `${plural(days, 'workday')} overdue` : 'Overdue'}</span>`;
}

/** A follow up with its checkbox. `person` adds who it is for, and `project` the project it belongs to. */
export function followCheck(state, f, { person, project }) {
  const item = byId(state.items, f.itemId);
  const about = [person && `For ${esc(f.person)}`, project && item && `Project ${esc(item.title)}`, f.from && `From the 1 on 1 of ${fmt(f.from.date)}`].filter(Boolean).join('. ');
  return `<label class="check"><input type="checkbox" data-act="tickFollow" data-v="${f.key}"${f.done ? ' checked' : ''}${f.locked ? ' disabled' : ''}><span>${esc(f.text)}${about ? `<small>${about}</small>` : ''}</span></label>`;
}

/** Shown instead of a page that needs at least one active engineer. */
export const noEngineers = (state) => `<div class="blank"><h1>${state.engineers.length ? 'All engineers are inactive' : 'No engineers yet'}</h1>
  <p>${state.engineers.length ? 'Activate one to start' : 'Add an engineer, then schedule their work on the Timeline'}</p>
  <button class="btn main" data-act="engineers">Manage engineers</button></div>`;
