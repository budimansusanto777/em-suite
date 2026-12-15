/** Replaces the browser's own date popup, which looks different in every browser and cannot be styled. Typing a date still works. */
import { addDays, mondayOf, todayLocal } from '../../shared/dates.js';

const format = (options) => new Intl.DateTimeFormat('id-ID', { ...options, timeZone: 'UTC' });
const monthName = format({ month: 'long', year: 'numeric' }), dayName = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const text = (formatter, date) => formatter.format(new Date(`${date}T00:00:00Z`));

/** `month` is `YYYY-MM`. */
export function shiftMonth(month, n) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + n);
  return date.toISOString().slice(0, 7);
}

export function calendarHtml({ month, value, today, min, max }) {
  const off = (day) => ((min && day < min) || (max && day > max) ? ' disabled' : '');
  const first = mondayOf(`${month}-01`);
  const cell = (day) => `<td><button type="button" data-day="${day}" aria-label="${text(dayName, day)}" aria-pressed="${day === value}"${
    day === today ? ' aria-current="date"' : ''}${day.startsWith(month) ? '' : ' class="other"'}${off(day)}>${Number(day.slice(8))}</button></td>`;
  const week = (n) => `<tr>${[0, 1, 2, 3, 4, 5, 6].map((d) => cell(addDays(first, n * 7 + d))).join('')}</tr>`;
  return `<div class="calhead"><button type="button" data-month="-1" aria-label="Bulan sebelumnya">‹</button>
    <b aria-live="polite">${text(monthName, `${month}-01`)}</b><button type="button" data-month="1" aria-label="Bulan berikutnya">›</button></div>
    <table><thead><tr>${['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => `<th scope="col">${d}</th>`).join('')}</tr></thead>
    <tbody>${[0, 1, 2, 3, 4, 5].map(week).join('')}</tbody></table>
    <button type="button" class="caltoday" data-today data-day="${today}"${off(today)}>Hari ini</button>`;
}

const GAP = 4, EDGE = 8;
let root = null, input = null, month = '';

export const calendarOpen = () => Boolean(input);
const isDate = (el) => el.matches?.('input[type=date]') && !el.disabled;

function draw() {
  root.innerHTML = calendarHtml({ month, value: input.value, today: todayLocal(), min: input.min, max: input.max });
}

function place() {
  const field = input.getBoundingClientRect(), { offsetWidth: width, offsetHeight: height } = root;
  const below = field.bottom + GAP, above = field.top - GAP - height, lowest = innerHeight - EDGE - height;
  // On a short screen neither side may fit; the roomier one covers the least of the field.
  const under = below <= lowest || lowest - below >= above - EDGE;
  root.style.left = `${Math.max(EDGE, Math.min(field.left, innerWidth - width - EDGE))}px`;
  root.style.top = `${Math.max(EDGE, under ? Math.min(below, lowest) : above)}px`;
}

function close() {
  input = null;
  root?.remove();
  root = null;
}

function open(field) {
  // A second click on the same field has just closed the calendar, and should not open it again.
  if (input === field) return;
  close();
  input = field;
  month = (field.value || todayLocal()).slice(0, 7);
  root = document.createElement('div');
  root.className = 'cal';
  root.popover = 'auto';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Pilih tanggal');
  // Keeps the focus in the field when a button in the calendar is clicked.
  root.addEventListener('mousedown', (ev) => ev.preventDefault());
  const own = root;
  root.addEventListener('toggle', (ev) => { if (ev.newState === 'closed' && root === own) close(); });
  // Everything outside an open modal dialog is inert, so the calendar goes inside it.
  (field.closest('dialog') ?? document.body).append(root);
  draw();
  root.showPopover();
  place();
}

function pick(day) {
  const field = input;
  close();
  field.focus({ preventScroll: true });
  if (field.value === day) return;
  field.value = day;
  for (const type of ['input', 'change']) field.dispatchEvent(new Event(type, { bubbles: true }));
}

function focusDay(day) {
  month = day.slice(0, 7);
  draw();
  root.querySelector(`td [data-day="${day}"]`)?.focus();
}

document.addEventListener('click', (ev) => {
  if (isDate(ev.target)) {
    ev.preventDefault();
    open(ev.target);
    return;
  }
  const button = root?.contains(ev.target) && ev.target.closest('button');
  if (!button) return;
  if (button.dataset.day) return pick(button.dataset.day);
  const { month: step } = button.dataset;
  month = shiftMonth(month, Number(step));
  draw();
  root.querySelector(`[data-month="${step}"]`).focus();
});

document.addEventListener('keydown', (ev) => {
  if (isDate(ev.target) && (ev.key === ' ' || (ev.key === 'ArrowDown' && ev.altKey))) {
    ev.preventDefault();
    open(ev.target);
    focusDay(input.value || todayLocal());
    return;
  }
  if (ev.key === 'Escape' && input) {
    // Without this, Escape would also close the form around the field.
    ev.preventDefault();
    const field = input;
    close();
    field.focus({ preventScroll: true });
    return;
  }
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[ev.key];
  const day = step && root?.contains(ev.target) && ev.target.closest('td [data-day]')?.dataset.day;
  if (!day) return;
  ev.preventDefault();
  const next = addDays(day, step);
  if ((!input.min || next >= input.min) && (!input.max || next <= input.max)) focusDay(next);
});

// The calendar follows a date typed while it is open.
document.addEventListener('input', (ev) => {
  if (ev.target !== input || !input?.value) return;
  month = input.value.slice(0, 7);
  draw();
});
addEventListener('scroll', (ev) => { if (input && ev.target !== root) close(); }, true);
addEventListener('resize', () => { if (input) close(); });
