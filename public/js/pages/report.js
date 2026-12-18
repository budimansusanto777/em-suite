import { actualDays, awayRanges, isAway, itemLabel, openHold, progress, statusOf } from '../../../shared/calc.js';
import { addDays, weekdaysAfter } from '../../../shared/dates.js';
import { byId, esc, fmt, headline, opts, plural, resultText, semesterOf, stepCount } from '../ui.js';

export const defaultRange = (today) => ({ from: addDays(today, -13), to: today });

/** A year that is still being typed, such as 0002, counts as an empty date. */
export function rangeError({ from, to }) {
  if (from < '2000' || to < '2000') return 'Fill in both dates.';
  return to < from ? 'The end date must be after the start date.' : null;
}

/** Items that touch the range: work, the part of it outside OKRs, the projects finished in it, and time away. */
export function reportRows(state, { from, to, engineerId }, today) {
  const end = (i) => i.doneOn ?? (isAway(state, i) || i.currentEnd > today ? i.currentEnd : today);
  const inRange = state.items.filter((i) => (!engineerId || i.engineerId === engineerId) && i.start <= to && end(i) >= from);
  const work = inRange.filter((i) => !isAway(state, i));
  const finished = work.filter((i) => i.okrId && i.doneOn && i.doneOn <= to);
  return { work, extra: work.filter((i) => !i.okrId), finished, away: inRange.filter((i) => isAway(state, i)) };
}

const nameOf = (state, item) => esc(byId(state.engineers, item.engineerId).name);
function doneText(items) {
  const done = items.filter((i) => i.doneOn).length;
  return `${done} / ${items.length} done, ${Math.round(done / items.length * 100)}%`;
}
const list = (items, line) => (items.length ? `<ul class="list">${items.map(line).join('')}</ul>` : '<p class="muted">None</p>');

/** Without dates in `view` the report runs to today, also when the page stays open overnight. */
export function renderReport(state, chosen, today) {
  const view = { ...defaultRange(today), ...chosen };
  const { work, extra, finished, away } = reportRows(state, view, today);
  const actual = (i) => actualDays(i, today, awayRanges(state, i.engineerId));

  function gap(i) {
    const days = actual(i) - i.estimate;
    if (i.start > today) return '';
    if (days > 0) return `<span class="late">${plural(days, 'day')} over</span>`;
    if (!i.doneOn) return 'Within estimate so far';
    return days < 0 ? `${plural(-days, 'day')} early` : 'On estimate';
  }

  function row(i) {
    const semester = semesterOf(state, i), value = progress(i);
    return `<tr><td><button class="link name" data-act="detail" data-v="${i.id}">${esc(itemLabel(state, i))}</button><small>${fmt(i.start)} to ${fmt(i.plannedEnd)}${semester ? `. ${esc(semester.name)}` : ''}</small></td>
      <td class="num">${plural(i.estimate, 'day')}</td><td class="num">${i.start > today ? 'Not started' : `${plural(actual(i), 'day')}${i.doneOn ? '' : '<small>to date</small>'}`}</td><td>${gap(i)}</td>
      <td>${i.doneOn ? `Done ${fmt(i.doneOn)}` : `${openHold(i) ? statusOf(i, today) : i.start > today ? 'Scheduled' : 'Running'}, target ${fmt(i.currentEnd)}`}</td>
      <td class="num">${value === null ? '<small>No checklist</small>' : `${value}%${i.steps.length && !i.doneOn ? `<small>${stepCount(i)} steps</small>` : ''}`}</td></tr>`;
  }

  function extraRow(i) {
    const pushed = state.items.flatMap((other) => other.history.filter((h) => h.causeItemId === i.id && !h.cancelled)
      .map((h) => `${esc(itemLabel(state, other))} pushed back ${plural(weekdaysAfter(h.from, h.to), 'workday')}`));
    return `<li><span>${esc(itemLabel(state, i))}<br><small class="muted">${nameOf(state, i)}${i.description ? `. ${esc(i.description)}` : ''}</small></span><span>${pushed.join(', ') || '<span class="muted">Did not push back OKR work</span>'}</span></li>`;
  }

  const resultRow = (i) => `<li><div><button class="link name" data-act="detail" data-v="${i.id}">${esc(itemLabel(state, i))}</button><br><small class="muted">${nameOf(state, i)}</small>${i.result ? '' : '<br>'}${resultText(i)}</div><span>Done ${fmt(i.doneOn)}</span></li>`;

  const over = work.filter((i) => actual(i) > i.estimate).length;
  const semester = state.semesters.find((s) => s.start === view.from && s.end === view.to);
  const groups = state.engineers.map((e) => [e, work.filter((i) => i.engineerId === e.id)]).filter(([, items]) => items.length);

  const title = work.length ? headline([over ? `${over} of ${plural(work.length, 'item')} over estimate` : 'no work over estimate', extra.length && `${plural(extra.length, 'item')} outside OKRs`]) : 'No work in this range';

  // The results sit apart from the form, so a new range can redraw them without touching the field in use.
  return `<div class="top"><h1>${title}</h1><form class="tools" data-form="range"><label class="f">Semester<select id="reportSemester"><option value="">Custom dates</option>${opts(state.semesters.map((s) => [s.id, s.name]), semester?.id)}</select></label>
      <label class="f">From<input type="date" name="from" value="${view.from}" required></label><label class="f">To<input type="date" name="to" value="${view.to}" required></label>
      <label class="f">Engineer<select name="engineerId"><option value="">All engineers</option>${opts(state.engineers.map((e) => [e.id, e.name]), view.engineerId)}</select></label><p class="late" id="rangeError" role="alert" hidden></p></form></div>
    <div id="results">${work.length ? `<div class="wide" tabindex="0" role="region" aria-label="Estimate and actual"><table><thead><tr><th>Work</th><th class="num">Estimate</th><th class="num">Actual</th><th>Difference</th><th>Status</th><th class="num">Progress</th></tr></thead>
      ${groups.map(([e, items]) => `<tbody><tr><th scope="rowgroup" colspan="6">${esc(e.name)} <span class="tally">${doneText(items)}</span></th></tr>${items.map(row).join('')}</tbody>`).join('')}</table></div>
      <p class="hint">Counted in workdays, without leave and deprio periods. Work that only partly falls in the range still counts in full.</p>` : '<p class="muted">Change the dates or choose all engineers</p>'}
    <section><h2>Project results</h2>${list(finished, resultRow)}</section>
    <section><h2>Extra work outside OKRs</h2>${list(extra, extraRow)}</section>
    <section><h2>Unavailable</h2>${list(away, (i) => `<li><span>${nameOf(state, i)}, ${esc(itemLabel(state, i))}</span><span>${fmt(i.start)} to ${fmt(i.currentEnd)}</span></li>`)}</section></div>`;
}
