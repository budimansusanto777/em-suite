/** The date ruler that every page shares, with one line for today, and the bars drawn on it. */
import { awayRanges, condition, isAway, isDeprio, itemLabel, openHold, progress, shift } from '../../shared/calc.js';
import { addDays, addWeekdays, diffDays, mondayOf } from '../../shared/dates.js';
import { ALERTS, byId, esc, fmt } from './ui.js';

const DAY_WIDTH = 17, CHAR_WIDTH = 7.2, LANE = 52;
/** Above this many days the ruler marks months instead of weeks. */
const MONTHS_FROM = 85;
/** Share of the ruler kept free around "Hari ini": a tick's text runs to the right, so more of it before than after. */
const BEFORE = 0.15, AFTER = 0.06;
const monthName = new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' });
const latest = (a, b) => (a > b ? a : b);

/** `dayWidth` is the least width of a day in pixels, used to keep labels apart. */
export function axis(start, days, today, dayWidth = DAY_WIDTH) {
  const end = addDays(start, days - 1);
  return {
    start, days, end, today, dayWidth,
    left: (date) => diffDays(start, date) / days * 100,
    width: (n) => n / days * 100,
    /** Middle of the day. */
    at: (date) => (diffDays(start, date) + 0.5) / days * 100,
    seesToday: start <= today && today <= end,
  };
}

/** Last day a bar reaches: open work runs at least to today. */
export const visibleEnd = (item, today) => item.doneOn ?? latest(item.currentEnd, today);

/** Whole weeks around today and all of `items`. */
export function spanOf(items, today) {
  const start = mondayOf([today, ...items.map((i) => i.start)].sort()[0]);
  const end = [today, ...items.map((i) => visibleEnd(i, today))].sort().at(-1);
  return axis(start, Math.max(4, Math.ceil((diffDays(start, end) + 1) / 7)) * 7, today);
}

const open = (ax, extra = '') => `<div class="track" style="--weeks:${ax.days / 7}"${extra}>`;
const todayLine = (ax) => (ax.seesToday ? `<span class="today" style="left:${ax.at(ax.today)}%"></span>` : '');

export function ruler(ax, bands = '') {
  const monthly = ax.days >= MONTHS_FROM, days = Array.from({ length: ax.days }, (_, n) => addDays(ax.start, n));
  const free = (day) => {
    const gap = diffDays(ax.today, day) / ax.days;
    return !ax.seesToday || (gap < 0 ? -gap > BEFORE : gap > AFTER);
  };
  const ticks = days.filter((day, n) => (monthly ? day.endsWith('-01') : n % 7 === 0) && free(day))
    .map((day) => `<span class="tick" style="left:${ax.left(day)}%">${monthly ? monthName.format(new Date(`${day}T00:00:00Z`)) : fmt(day)}</span>`).join('');
  return `${open(ax)}${bands}${ticks}${ax.seesToday ? `<span class="flag" style="left:${ax.at(ax.today)}%">Hari ini</span>` : ''}</div>`;
}

/** A row without controls. Screen readers skip it, so its facts must also be written next to it. */
export const track = (ax, html) => `${open(ax, ' aria-hidden="true"')}${html}${todayLine(ax)}</div>`;

/** The parts of a bar, and how many days it covers. */
function body(item, today) {
  const total = diffDays(item.start, visibleEnd(item, today)) + 1, hold = openHold(item);
  const upTo = (date) => Math.max(0, Math.min(diffDays(item.start, date) + 1, total));
  const part = (name, from, n) => (n > 0 ? `<i class="${name}" style="left:${from / total * 100}%;width:${n / total * 100}%"></i>` : '');
  if (isDeprio(item)) return { total, html: part('rest', 0, total) };

  const { leave, held } = shift(item), planned = upTo(item.plannedEnd);
  const excused = Math.max(planned, upTo(addWeekdays(item.plannedEnd, leave + held)));
  const stopped = hold ? Math.max(0, diffDays(item.start, hold.from)) : planned;
  return {
    total,
    html: part('plan', 0, planned) + part('fill', 0, item.doneOn ? 0 : planned * (progress(item) ?? 0) / 100) + part('stop', stopped, planned - stopped)
      + part('leave', planned, excused - planned) + part('over', excused, total - excused),
  };
}

const typeOf = (state, item) => byId(state.types, item.typeId);
const look = (state, item) => `bar${item.doneOn ? ' is-done' : ''}${typeOf(state, item).builtin ? '' : ' is-extra'}`;
const place = (state, item, total, ax) => `--c:${esc(typeOf(state, item).color)};left:${ax.left(item.start)}%;width:${ax.width(total)}%`;

/** One bar in the middle of its row, for a row that already names the work. */
export function staticBar(state, item, ax) {
  const { total, html } = body(item, ax.today);
  return `<div class="${look(state, item)}" style="${place(state, item, total, ax)}"><span class="body">${html}</span></div>`;
}

const note = (item) => (item.doneOn ? ' (selesai)' : openHold(item) ? ` (${openHold(item).kind})` : '');

function spoken(state, item, today) {
  const away = isAway(state, item), value = item.doneOn || away ? null : progress(item), verdict = condition(item, today, awayRanges(state, item.engineerId));
  return esc([
    `${itemLabel(state, item)}${note(item)}`, `${fmt(item.start)} sampai ${fmt(item.doneOn ?? item.currentEnd)}`,
    value !== null && `progress ${value}%`, !away && ALERTS.includes(verdict) && verdict.toLowerCase(),
  ].filter(Boolean).join(', '));
}

/** Work of one engineer as buttons. A label that would touch another one goes to the next lane. `attrs` go on the row. */
export function lanes(state, items, ax, { attrs = '', under = '' } = {}) {
  const shown = items.filter((i) => i.start <= ax.end && (isAway(state, i) ? i.currentEnd : visibleEnd(i, ax.today)) >= ax.start);
  const hidden = (i) => Math.max(0, diffDays(i.start, ax.start));
  const button = (i, name, total, style, inner) => `<button class="${name}" data-act="detail" data-v="${i.id}" aria-label="${spoken(state, i, ax.today)}" style="${place(state, i, total, ax)}${style}">
    <span class="text" style="margin-left:${hidden(i) / total * 100}%">${esc(itemLabel(state, i))}${note(i)}</span>${inner}</button>`;

  const away = shown.filter((i) => isAway(state, i)).map((i) => button(i, 'away', diffDays(i.start, i.currentEnd) + 1, '', '')).join('');
  const free = [];
  const bars = shown.filter((i) => !isAway(state, i)).map((i) => {
    const { total, html } = body(i, ax.today), from = diffDays(ax.start, i.start), seen = Math.max(0, from);
    let lane = free.findIndex((day) => day <= seen);
    if (lane < 0) lane = free.length;
    free[lane] = Math.max(from + total, seen + (itemLabel(state, i).length + note(i).length) * CHAR_WIDTH / ax.dayWidth + 1);
    return button(i, look(state, i), total, `;top:${8 + lane * LANE}px`, `<span class="body">${html}</span>`);
  }).join('');
  return `<div class="track" ${attrs} style="--weeks:${ax.days / 7};min-height:${Math.max(64, free.length * LANE + (away ? 32 : 12))}px">${under}${away}${todayLine(ax)}${bars}</div>`;
}

const KEYS = [['s-done', 'Selesai'], ['s-stop', 'Blocked'], ['s-rest', 'Deprio'], ['s-leave', 'Mundur karena cuti atau deprio'], ['s-over', 'Lewat dari rencana awal']];

/** Explains the bars. `types` are the kinds of schedule that the page shows. */
export function legend(types) {
  const kinds = types.map((t) => `<span style="--c:${esc(t.color)}"><i class="key ${t.away ? 's-away' : t.builtin ? 's-going' : 's-extra'}"></i>${esc(t.name)}${t.builtin ? ', isi batang adalah progress' : ''}</span>`).join('');
  return `<div class="legend">${kinds}${KEYS.map(([key, text]) => `<span><i class="key ${key}"></i>${text}</span>`).join('')}</div>`;
}
