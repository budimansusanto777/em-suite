import { workdays } from '../../shared/calc.js';
import { addDays, todayLocal } from '../../shared/dates.js';
import { calendarOpen } from './calendar.js';
import * as forms from './forms.js';
import { epicPreview, pinForm, settingsForm, unmappedRow } from './phab.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderFollow } from './pages/follow.js';
import { renderMeet } from './pages/meet.js';
import { defaultSemester, renderOkr } from './pages/okr.js';
import { defaultRange, rangeError, renderReport } from './pages/report.js';
import { renderTimeline, timelineRange } from './pages/timeline.js';
import { byId, esc, fmt, openMeeting } from './ui.js';

const OFFLINE = 'EM-Suite is not running. Run `npm start` in the EM-Suite folder, then try again.';
const $ = (selector) => document.querySelector(selector);
const app = $('#app'), dialog = $('#dlg'), notice = $('#notice');

const pages = {
  timeline: { name: 'Timeline', render: renderTimeline, view: { semesterId: null, weeks: 8 } },
  dash: { name: 'Dashboard', render: renderDashboard, view: { semesterId: undefined, engineerId: null, filter: null } },
  okr: { name: 'OKR', render: renderOkr, view: null },
  meet: { name: '1 on 1', render: renderMeet, view: { engineerId: null, drafts: {}, newAction: '' } },
  follow: { name: 'Follow Up', render: renderFollow, view: { status: 'open', group: 'due', person: '', just: new Set() } },
  report: { name: 'Report', render: renderReport, view: { engineerId: null } },
};

/** The page named in the address, so links, Back and a reload all work. */
function pageInAddress() {
  const id = location.hash.slice(1);
  return Object.hasOwn(pages, id) ? id : 'timeline';
}

let state = null, page = pageInAddress(), drawnOn = null;
/** The Phabricator copy is read again at most once per page load, when it is older than this. */
const FRESH_MS = 10 * 60 * 1000;
let autoRead = false;
/** Set while going to the Timeline to show the Not mapped section. */
let toUnmapped = false;
/** Item id when the dialog shows its detail, so ticking a step can refresh it. */
let detailId = null;
/** Selector of the control that opened the dialog, to give focus back to it. */
let opener = null;

// ---------- Talking to the server ----------

async function request(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    return { error: OFFLINE };
  }
  const body = await res.json().catch(() => ({ error: 'The server reply could not be read. Try again.' }));
  return res.ok ? { state: body } : body;
}

let queue = Promise.resolve();
/** How many queued requests have finished, so a read outside the queue can tell whether it is out of date. */
let finished = 0;
/** Requests run one at a time, so an older answer never replaces a newer one. */
function enqueue(path, options) {
  queue = queue.then(() => request(path, options)).then((result) => {
    finished++;
    return result;
  });
  return queue;
}

/** Sends one change. Returns `{}` on success or `{ error, field, row }`. */
export async function send(name, args, { inMeeting = false, redraw = true } = {}) {
  const result = await enqueue('/api/command', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, args, inMeeting }),
  });
  if (result.error) return result;
  state = result.state;
  showNotice('');
  if (redraw) render();
  return {};
}

async function load() {
  const result = await enqueue('/api/state');
  if (result.error && state) return showNotice(result.error, true);
  if (result.error) return showLoadError(result.error);
  const isFirst = !state;
  state = result.state;
  pages.okr.view ??= { semesterId: defaultSemester(state, todayLocal()) };
  if (pages.dash.view.semesterId === undefined) pages.dash.view.semesterId = defaultSemester(state, todayLocal());
  showNotice('');
  render();
  if (isFirst) scrollToToday();
  const { configured, readAt } = state.phab;
  if (!autoRead && configured && (!readAt || Date.now() - Date.parse(readAt) >= FRESH_MS)) {
    autoRead = true;
    readPhab(); // Not awaited: the page is already drawn from the last copy.
  }
}

/**
 * Reads Phabricator again and redraws. A read that fails still answers with the state, and the
 * failure shows from `state.phab.error`. Only a server that cannot be reached gives an error here.
 * It runs outside the queue, so a slow Phabricator never holds up a change.
 */
async function readPhab({ quiet = true } = {}) {
  const shown = detailId, before = finished;
  let result = await request('/api/phab/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  if (result.error) {
    if (!quiet && !showDialogError(result.error)) showNotice(result.error);
    return;
  }
  // A change saved meanwhile may be newer than this answer, so the state is read again in order.
  if (finished !== before) result = await enqueue('/api/state');
  if (result.error) return;
  state = result.state;
  render();
  redrawDetail(shown);
}

function showNotice(text, retry = false) {
  notice.hidden = !text;
  notice.textContent = text;
  if (retry) notice.insertAdjacentHTML('beforeend', ' <button class="btn" data-act="reload">Try again</button>');
}

/** Fills the page when there is nothing to show yet. */
function showLoadError(error) {
  drawNav();
  app.innerHTML = `<div class="blank" role="alert"><h1>Data could not be loaded</h1><p>${esc(error)}</p><button class="btn main" data-act="reload">Try again</button></div>`;
}

/** Sends a change that has no form. Errors go to the open dialog, or to the top of the page. */
async function act(name, args, options) {
  const result = await send(name, args, options);
  if (!result.error) return true;
  if (!showDialogError(result.error)) showNotice(result.error);
  render();
  return false;
}

// ---------- Drawing ----------

/** A selector that finds the same control again after a redraw. */
function keyOf(el) {
  if (!el || el === document.body) return null;
  if (el.closest('.menu')) return '.menu summary'; // Its other controls are hidden once the menu closes.
  if (el.matches('nav a')) return `[href="${el.hash}"]`;
  if (el.id) return `#${el.id}`;
  if (el.dataset.act) return `[data-act="${el.dataset.act}"]${el.dataset.v ? `[data-v="${el.dataset.v}"]` : ''}`;
  if (el.name && el.form?.dataset.form) return `[data-form="${el.form.dataset.form}"] [name="${el.name}"]`;
  return null;
}

/** Replaces the content of `root` without losing focus. */
function draw(root, html) {
  const old = root.contains(document.activeElement) ? document.activeElement : null;
  const key = keyOf(old), caret = old?.matches('textarea, input[name=text]') ? [old.selectionStart, old.selectionEnd] : null;
  root.innerHTML = html;
  const el = key && root.querySelector(key);
  if (!el) return;
  el.focus({ preventScroll: true });
  if (caret) el.setSelectionRange(...caret);
}

function drawNav() {
  document.title = `${pages[page].name}, EM-Suite`;
  draw($('#nav'), Object.entries(pages).map(([id, p]) => `<a href="#${id}"${id === page ? ' aria-current="page"' : ''}>${p.name}</a>`).join(''));
}

function render() {
  if (!state) return;
  drawnOn = todayLocal();
  const scroll = $('.scroll')?.scrollLeft ?? 0;
  draw(app, pages[page].render(state, pages[page].view, todayLocal()));
  if ($('.scroll')) $('.scroll').scrollLeft = scroll;
  drawNav();
}

/** Brings today to the middle of a board that is wider than the screen. */
function scrollToToday() {
  const board = $('.scroll'), label = $('.scroll .flag');
  if (label) board.scrollLeft += label.getBoundingClientRect().left - board.getBoundingClientRect().left - board.clientWidth / 2;
}

/** Redraws the parts of the 1 on 1 page that depend on its date. */
function redrawMeetingDate() {
  if (page !== 'meet') return;
  const fresh = document.createElement('div');
  fresh.innerHTML = renderMeet(state, pages.meet.view, todayLocal());
  for (const part of ['.sheet h1', '.people', '.sheet section', '.finish span']) $(part).innerHTML = fresh.querySelector(part).innerHTML;
}

/** Shows the page in the address. Runs after a menu link, Back or Forward. */
function showPage() {
  if (dialog.open) closeDialog();
  saveNotes();
  pages.follow.view.just.clear();
  page = pageInAddress();
  if (!state) return drawNav();
  app.innerHTML = '';
  render();
  scrollToToday();
  scrollTo(0, 0);
  app.focus({ preventScroll: true });
  if (toUnmapped) showUnmapped();
}
addEventListener('hashchange', showPage);

function showUnmapped() {
  toUnmapped = false;
  $('#unmapped')?.scrollIntoView({ block: 'start' });
}

function showTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme').ariaChecked = String(theme === 'dark');
}
showTheme(localStorage.getItem('theme') === 'dark' ? 'dark' : 'light');

// ---------- Meeting notes ----------

let noteTimer = 0;

/**
 * Moves a draft whose meeting was closed in another tab to the engineer's open meeting, so the text is not lost.
 * Returns false when the meeting is still open.
 */
async function moveDraft(id) {
  const latest = await enqueue('/api/state');
  if (latest.error) return false;
  state = latest.state;
  const meeting = byId(state.meetings, Number(id));
  if (!meeting.closed) return false;
  const { drafts } = pages.meet.view, next = openMeeting(state, meeting.engineerId);
  drafts[next.id] = [drafts[next.id] ?? next.note, drafts[id]].filter(Boolean).join('\n\n');
  delete drafts[id];
  render();
  return true;
}

/** Saves every typed note that the server does not have yet. */
async function saveNotes() {
  clearTimeout(noteTimer);
  const { drafts } = pages.meet.view;
  let message = '';
  const save = async (id) => {
    const note = drafts[id], { error } = await send('setNote', { id: Number(id), note }, { redraw: false });
    if (!error && drafts[id] === note) delete drafts[id];
    return error;
  };
  for (const id of Object.keys(drafts)) {
    const error = await save(id);
    if (error && await moveDraft(id)) {
      message = 'That 1 on 1 was closed in another tab. The unsaved note moved to the next 1 on 1.';
      for (const moved of Object.keys(drafts)) await save(moved);
    } else if (error) message = `The note is not saved. ${error}`;
  }
  if (message) showNotice(message);
  const status = $('#noteStatus');
  if (status) status.textContent = drafts[status.dataset.v] === undefined ? 'Saved' : 'Not saved';
}

// ---------- Dialog ----------

function open(html) {
  detailId = null;
  dialog.innerHTML = html;
  if (!dialog.open) return dialog.showModal();
  dialog.scrollTop = 0;
  (dialog.querySelector('[autofocus]') ?? dialog.querySelector('input:not(:disabled), select, button'))?.focus();
}

function openDetail(id) {
  open(forms.itemDetail(state, byId(state.items, id), todayLocal()));
  detailId = id;
}

function openItemForm(preset) {
  const today = todayLocal();
  epicFound = null;
  epicAsked++;
  open(forms.itemForm(state, { start: today, end: addDays(today, 3), ...preset }));
  syncType();
}

/** Shows the reason for a hold, and the new target only when a deprio ends. */
function syncStatus(form) {
  const kind = form.elements.kind.value, resume = $('#resumeF');
  $('#whyF').hidden = form.elements.reason.disabled = !kind;
  if (resume) resume.hidden = form.elements.to.disabled = kind === 'deprio';
}

/** Shows only the fields that the chosen type uses. */
function syncType() {
  const form = $('#type').form, type = byId(state.types, Number($('#type').value));
  $('#okrF').hidden = form.elements.okrId.disabled = !type.builtin;
  $('#priorityF').hidden = form.elements.priority.disabled = !type.builtin;
  $('#push').hidden = form.elements.pushItemId.disabled = form.elements.pushDays.disabled = type.builtin;
  const { epic, steps } = form.elements, box = $('#epicPreview');
  if (epic) {
    $('#epicF').hidden = epic.disabled = !type.builtin;
    if (box && (epic.disabled || !epic.value.trim())) box.hidden = true;
    // The checklist of a project with an epic comes from Phabricator. The description stays.
    $('#stepsF').hidden = steps.disabled = Boolean(!epic.disabled && epic.value.trim());
  }
  $('#body').hidden = type.away;
  $('#titleL').textContent = type.away ? 'Note (optional)' : type.builtin ? 'Project name' : 'Work name';
  form.elements.title.required = !type.away;
  const { start, end } = form.elements;
  if (type.away && start.value && end.value) form.elements.pushDays.value = Math.max(1, workdays(start.value, end.value, []));
}

function showDialogError(message) {
  const target = dialog.open && dialog.querySelector('[data-error]');
  if (!target) return false;
  target.textContent = message;
  target.hidden = false;
  target.scrollIntoView({ block: 'nearest' });
  return true;
}

function showFieldError(form, { error, field, row }) {
  const scope = row === undefined ? form : form.querySelectorAll('.types')[row];
  const input = field && scope?.querySelector(`[name="${field}"]:enabled, [data-field="${field}"]:enabled`);
  if (!input) return form.closest('dialog') ? showDialogError(error) || showNotice(error) : showNotice(error);
  input.setCustomValidity(error);
  input.reportValidity();
}

function closeDialog() {
  dialog.close();
  ghost.remove();
  dialog.innerHTML = '';
  detailId = null;
  render();
  const pinned = opener?.startsWith('[data-act="pinOpen"]');
  if (opener) $(opener)?.focus({ preventScroll: true });
  opener = null;
  if (pinned) keepUnmappedFocus();
}

/** A row that left Not mapped takes its focused button with it, so the focus goes to the section heading. */
function keepUnmappedFocus() {
  if (!app.contains(document.activeElement) && !dialog.open) $('#unmapped h2')?.focus({ preventScroll: true });
}
dialog.addEventListener('cancel', (ev) => { // Escape
  ev.preventDefault();
  closeDialog();
});

// ---------- Forms ----------

const idOrNull = (value) => (value ? Number(value) : null);
const lines = (text) => (text ?? '').split('\n');
const readRows = (form, read) => [...form.querySelectorAll('.types')].map((row) => {
  const value = Object.fromEntries([...row.querySelectorAll('[data-field]')].map((el) => [el.dataset.field, el.type === 'checkbox' ? el.checked : el.value]));
  return { id: idOrNull(row.dataset.id) ?? undefined, ...value, ...read?.(value) };
});

/** Per form: the command to send, as `[name, args]`. */
const submits = {
  item: (v) => ['addItem', {
    typeId: Number(v.typeId), okrId: idOrNull(v.okrId), priority: v.priority, title: v.title, engineerId: Number(v.engineerId), description: v.description,
    steps: lines(v.steps), start: v.start, end: v.end, push: v.pushItemId ? { itemId: Number(v.pushItemId), days: Number(v.pushDays) } : null,
    epic: v.epic || undefined, fromTask: v.fromTask || undefined,
  }],
  edit: (v, id) => {
    const { start, plannedEnd } = byId(state.items, id) ?? {};
    // `epic` and `checklist` are sent only when the form has them, that is when Phabricator is set up.
    return ['updateItem', {
      id, start, plannedEnd, ...v, okrId: idOrNull(v.okrId), engineerId: Number(v.engineerId), steps: lines(v.steps), epic: v.epic, checklist: v.checklist,
    }];
  },
  target: (v, id) => ['setTarget', { id, to: v.to, reason: v.reason, causeItemId: idOrNull(v.causeItemId) }],
  status: (v, id) => ['setStatus', { id, kind: v.kind || null, reason: v.reason, to: v.to }],
  finish: (v, id) => ['finishItem', { id, doneOn: v.doneOn, result: v.result }],
  result: (v, id) => ['setResult', { id, result: v.result }],
  followUp: (v, id) => ['saveFollowUp', { id: id ?? undefined, text: v.text, person: v.person, due: v.due, itemId: idOrNull(v.itemId) }],
  actionItem: (v, id) => ['updateAction', { id, text: v.text, due: v.due, itemId: idOrNull(v.itemId) }],
  delete: (v, id) => ['deleteItem', { id, revertPushes: Boolean(v.revertPushes) }],
  phab: (v, id) => ['setPhabTask', { id, task: v.task }],
  action: (v, id) => ['addAction', { engineerId: id, text: v.text }],
  okr: (v, id) => ['saveOkr', { id: id ?? undefined, code: v.code, name: v.name, semesterId: idOrNull(v.semesterId) }],
  // A row has `phabUsername` only when Phabricator is set up. Empty clears it.
  engineers: (v, id, form) => ['saveEngineers', { list: readRows(form, ({ active, phabUsername }) => ({ active: active !== '0', phabUsername })) }],
  semesters: (v, id, form) => ['saveSemesters', { list: readRows(form) }],
  types: (v, id, form) => ['saveTypes', { list: readRows(form, ({ away, oncall }) => ({ away: away === '1', oncall })) }],
  pin: (v, id, form) => ['pinTask', { task: form.dataset.id, itemId: Number(v.itemId) }],
};

/** Keeps the old results in sight while the range is not valid. */
function showReport({ from, to, engineerId }) {
  const error = rangeError({ from, to }), box = $('#rangeError');
  if (box) {
    box.hidden = !error;
    box.textContent = error ?? '';
  }
  if (error) return;
  const usual = defaultRange(todayLocal()), isUsual = from === usual.from && to === usual.to;
  pages.report.view = { ...(isUsual ? {} : { from, to }), engineerId: idOrNull(engineerId) };
  if (!$('#results')) return;
  // Typing a date reports every digit, so the fields are never redrawn.
  const fresh = document.createElement('div');
  fresh.innerHTML = renderReport(state, pages.report.view, todayLocal());
  for (const part of ['h1', '#results']) app.querySelector(part).innerHTML = fresh.querySelector(part).innerHTML;
  $('#reportSemester').value = fresh.querySelector('#reportSemester').value;
}

/**
 * Saves Settings, Phabricator. The server checks the connection, so the dialog stays open when Phabricator does not answer.
 * The token field is sent only when something was typed in it.
 */
async function savePhabSettings(form, button) {
  const field = (name) => (form.elements[name]?.disabled ? '' : form.elements[name]?.value ?? '');
  const body = { enabled: form.elements.enabled.checked, url: field('url'), token: field('token'), cert: field('cert'), key: field('key') };
  button.disabled = true;
  const answer = await enqueue('/api/phab/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (answer.error) {
    button.disabled = false;
    return showFieldError(form, answer);
  }
  const { result, settings, state: next } = answer.state;
  state = next;
  const done = form.querySelectorAll('[name=done]');
  if (done.length) await send('saveDoneStatuses', { list: [...done].filter((box) => box.checked).map((box) => box.value) }, { redraw: false });
  render();
  if (result.connected === false) return open(settingsForm(state, settings, result));
  closeDialog();
  if (result.connected) readPhab({ quiet: false });
}

document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const form = ev.target, button = form.querySelector('button:not([type=button])');
  const values = Object.fromEntries(new FormData(form));
  if (form.dataset.form === 'range') return showReport(values);
  if (button.disabled) return;
  if (form.dataset.form === 'phabSettings') return savePhabSettings(form, button);
  const [name, args] = submits[form.dataset.form](values, idOrNull(form.dataset.id), form);
  button.disabled = true;
  const result = await send(name, args, { inMeeting: page === 'meet', redraw: false });
  button.disabled = false;
  if (result.error) return showFieldError(form, result);
  if (name === 'saveOkr' && pages.okr.view.semesterId) pages.okr.view.semesterId = args.semesterId; // Keep it in sight.
  if (dialog.contains(form)) return closeDialog();
  if (name === 'addAction') pages.meet.view.newAction = '';
  render();
  $('#newAction')?.focus();
});

// ---------- Clicks ----------

/** Refreshes the detail that was open before a tick, unless the dialog has moved on since. */
function redrawDetail(shown) {
  if (dialog.open && shown && shown === detailId) draw(dialog, forms.itemDetail(state, byId(state.items, shown), todayLocal()));
}

function showFollow(change) {
  Object.assign(pages.follow.view, change);
  pages.follow.view.just.clear();
  render();
}

const actions = {
  reload: load,
  theme: () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('theme', next);
    showTheme(next);
  },
  close: () => closeDialog(),
  types: () => open(forms.typeForm(state)),
  semesters: () => open(forms.semesterForm(state)),
  engineers: () => open(forms.engineerForm(state, todayLocal())),
  addRow: (v, button) => {
    button.parentNode.insertAdjacentHTML('beforebegin', forms.rows[v](state, null, todayLocal()));
    button.parentNode.previousElementSibling.querySelector('input').focus();
  },
  removeRow: (v, button) => {
    const add = button.closest('form').querySelector('[data-act=addRow]');
    button.closest('.types').remove();
    add.focus();
  },
  addItem: () => openItemForm(),
  addProject: (v) => openItemForm({ okrId: Number(v) }),
  addOkr: () => open(forms.okrForm(state, null, pages.okr.view.semesterId)),
  editOkr: (v) => open(forms.okrForm(state, byId(state.okrs, Number(v)))),
  deleteOkr: async (v) => { if (await act('deleteOkr', { id: Number(v) })) closeDialog(); },
  detail: (v) => openDetail(Number(v)),
  edit: (v) => open(forms.editItemForm(state, byId(state.items, Number(v)))),
  target: (v) => open(forms.targetForm(state, byId(state.items, Number(v)), todayLocal())),
  status: (v) => {
    open(forms.statusForm(byId(state.items, Number(v)), todayLocal()));
    syncStatus(dialog.querySelector('form'));
  },
  dashFilter: (v) => {
    const { view } = pages.dash;
    view.filter = view.filter === v ? null : v;
    render();
  },
  finishItem: (v, el) => open(forms.finishForm(byId(state.items, Number(v)), todayLocal(), el?.dataset.done || undefined)),
  result: (v) => open(forms.resultForm(byId(state.items, Number(v)))),
  followStatus: (v) => showFollow({ status: v }),
  followGroup: (v) => showFollow({ group: v }),
  addFollow: (v) => open(forms.followUpForm(state, null, idOrNull(v))),
  editFollow: (v) => open(forms.followUpForm(state, v)),
  deleteFollow: async (v) => { if (await act('deleteFollowUp', { id: Number(v) })) closeDialog(); },
  tickFollow: async (v, box) => {
    const shown = detailId, command = v.startsWith('a') ? 'toggleAction' : 'toggleFollowUp';
    pages.follow.view.just.add(v);
    if (!await act(command, { id: Number(v.slice(1)), done: box.checked })) { box.checked = !box.checked; return; }
    redrawDetail(shown);
  },
  deleteItem: (v) => open(forms.deleteItemForm(state, byId(state.items, Number(v)))),
  phab: (v) => open(forms.phabForm(byId(state.items, Number(v)))),
  meet: (v) => {
    Object.assign(pages.meet.view, { engineerId: Number(v), newAction: '' });
    if (page !== 'meet') location.hash = 'meet';
    else {
      saveNotes();
      render();
      scrollTo(0, 0);
    }
  },
  discussOk: (v) => act('discuss', { itemId: Number(v), outcome: 'ok' }),
  tickAction: (v, box) => act('toggleAction', { id: Number(v), done: box.checked }),
  closeMeeting: async (v) => {
    await saveNotes();
    const saved = pages.meet.view.drafts[v] === undefined && !byId(state.meetings, Number(v)).closed;
    if (saved && await act('closeMeeting', { id: Number(v) })) scrollTo(0, 0);
  },
  cancelTarget: async (v) => { if (await act('cancelTarget', { id: Number(v) })) openDetail(Number(v)); },
  reopen: async (v) => { if (await act('reopenItem', { id: Number(v) })) openDetail(Number(v)); },
  phabRefresh: () => readPhab({ quiet: false }),
  hideTask: async (v) => { if (await act('hideTask', { task: v })) keepUnmappedFocus(); },
  unhideTask: async (v) => { if (await act('unhideTask', { task: v })) keepUnmappedFocus(); },
  unpin: async (v) => {
    const shown = detailId;
    if (!await act('unpinTask', { task: v })) return;
    redrawDetail(shown);
    // The button left with its step, so focus moves to the next Remove, or to Close.
    if (dialog.open && !dialog.contains(document.activeElement)) dialog.querySelector('[data-act="unpin"], [data-act="close"]')?.focus({ preventScroll: true });
  },
  pinOpen: (v) => {
    const [task, mode = 'project'] = v.split(':');
    const html = pinForm(state, task, mode);
    if (html) open(html);
  },
  makeAdhoc: (v) => {
    const row = unmappedRow(state, v);
    if (row) openItemForm({ fromTask: v, title: row.title, engineerId: row.engineerId, start: row.createdOn, end: '', status: row.statusName });
  },
  phabSettings: async () => {
    const result = await request('/api/phab/settings');
    if (result.error) return showNotice(result.error);
    open(settingsForm(state, result.state));
  },
  seeUnmapped: () => {
    toUnmapped = true;
    if (page !== 'timeline') location.hash = 'timeline'; // showPage closes the dialog, then scrolls.
    else {
      closeDialog();
      showUnmapped();
    }
  },
  tickPhab: async (v, box) => {
    const shown = detailId, at = v.indexOf(':');
    if (!await act('tickTask', { itemId: Number(v.slice(0, at)), task: v.slice(at + 1), done: box.checked })) { box.checked = !box.checked; return; }
    redrawDetail(shown);
  },
  check: async (v, box) => {
    const shown = detailId;
    if (!await act('toggleStep', { id: Number(v), done: box.checked })) { box.checked = !box.checked; return; }
    redrawDetail(shown);
  },
};

document.addEventListener('keydown', (ev) => {
  const menu = ev.key === 'Escape' && $('.menu[open]');
  if (!menu) return;
  menu.open = false;
  menu.querySelector('summary').focus();
});

document.addEventListener('click', async (ev) => {
  const menu = $('.menu[open]');
  // The Dark mode switch keeps the menu open, so the change can be undone at once.
  if (menu && !ev.target.closest('.menu summary, .switch')) menu.open = false;
  const el = ev.target.closest('[data-act]');
  if (!el || el.dataset.busy) return;
  // The second click of a double click lands on the next meeting's button, and closing cannot be undone.
  if (el.dataset.act === 'closeMeeting' && ev.detail > 1) return;
  if (!dialog.open) opener = keyOf(el);
  el.dataset.busy = 'true';
  try {
    await actions[el.dataset.act]?.(el.dataset.v, el);
  } finally {
    delete el.dataset.busy;
  }
});

document.addEventListener('change', (ev) => {
  if (ev.target.id === 'timelineRange') {
    const { value } = ev.target, weeks = value.startsWith('w') && Number(value.slice(1));
    Object.assign(pages.timeline.view, weeks ? { semesterId: null, weeks } : { semesterId: Number(value) });
    render();
    scrollToToday();
  }
  if (ev.target.id === 'okrSemester') {
    pages.okr.view.semesterId = idOrNull(ev.target.value);
    render();
  }
  if (ev.target.id === 'followPerson') showFollow({ person: ev.target.value });
  const dashKey ={ dashSemester: 'semesterId', dashEngineer: 'engineerId' }[ev.target.id];
  if (dashKey) {
    Object.assign(pages.dash.view, { [dashKey]: idOrNull(ev.target.value), filter: null });
    render();
  }
  if (ev.target.name === 'kind') syncStatus(ev.target.form);
  if (ev.target.name === 'enabled' && ev.target.form?.dataset.form === 'phabSettings') $('#phabFields').hidden = !ev.target.checked;
  const tick = ev.target.dataset?.field === 'away' && ev.target.closest('.types')?.querySelector('[data-field="oncall"]');
  if (tick) { // Only a work type can be on-call.
    tick.closest('label').hidden = ev.target.value === '1';
    if (ev.target.value === '1') tick.checked = false;
  }
  if (ev.target.form?.dataset.form === 'item' && ev.target.name === 'epic') {
    syncType();
    readEpic(ev.target);
  }
  if (ev.target.form?.dataset.form === 'item' && ev.target.name === 'engineerId') showEpic();
  const semester = ev.target.id === 'reportSemester' && byId(state.semesters, Number(ev.target.value));
  if (semester) {
    Object.assign(pages.report.view, { from: semester.start, to: semester.end });
    render();
  } else if (ev.target.form?.dataset.form === 'range' && ev.target.id !== 'reportSemester') showReport(Object.fromEntries(new FormData(ev.target.form)));
  // Typing a date fires this for every digit, so the field itself is never redrawn.
  if (ev.target.id === 'meetingDate' && ev.target.value >= '2000') {
    send('setMeetingDate', { id: Number(ev.target.dataset.v), date: ev.target.value }, { redraw: false })
      .then((result) => (result.error ? showNotice(result.error) : redrawMeetingDate()));
  }
});

document.addEventListener('focusout', (ev) => {
  if (ev.target.id === 'note') saveNotes();
});

document.addEventListener('input', (ev) => {
  // An error can depend on several fields, so a change in one clears them all.
  for (const el of ev.target.form?.elements ?? []) el.setCustomValidity('');
  if (ev.target.id === 'newAction') pages.meet.view.newAction = ev.target.value;
  if (ev.target.id === 'note') {
    pages.meet.view.drafts[ev.target.dataset.v] = ev.target.value;
    $('#noteStatus').textContent = 'Not saved';
    clearTimeout(noteTimer);
    noteTimer = setTimeout(saveNotes, 600);
  }
  if (ev.target.closest('[data-form=item]') && ['typeId', 'start', 'end', 'epic'].includes(ev.target.name)) syncType();
});

// ---------- Epic preview on the Add project form ----------

/** The epic last read for the open form, and a count so an older answer never replaces a newer one. */
let epicFound = null, epicAsked = 0;

async function readEpic(input) {
  const box = $('#epicPreview'), digits = input.value.trim().match(/^T?(\d{2,})$/i)?.[1], asked = ++epicAsked;
  epicFound = null;
  box.hidden = !digits;
  if (!digits) return;
  const task = `T${digits}`;
  box.textContent = `Reading ${task} from Phabricator…`;
  const result = await request(`/api/phab/task?id=${encodeURIComponent(task)}`);
  if (asked !== epicAsked || !box.isConnected) return;
  if (result.error) {
    box.textContent = result.error;
    return;
  }
  epicFound = result.state; // request() returns any good answer as `state`.
  if (!input.form.elements.title.value.trim()) input.form.elements.title.value = epicFound.title;
  showEpic();
}

/** Draws the read epic again, for example after the engineer changed. */
function showEpic() {
  const box = $('#epicPreview');
  if (box && epicFound) box.innerHTML = epicPreview(state, epicFound, Number(box.closest('form').elements.engineerId.value));
}

// ---------- Picking dates on the timeline ----------

const ghost = document.createElement('div');
ghost.className = 'pick';
let drag = null;

const range = () => timelineRange(pages.timeline.view, state, todayLocal());
function dayAt(track, x) {
  const box = track.getBoundingClientRect(), { days } = range();
  return Math.max(0, Math.min(days - 1, Math.floor((x - box.left) / box.width * days)));
}
function showPick(track, a, b) {
  const { start, days } = range(), from = Math.min(a, b), n = Math.abs(a - b) + 1;
  ghost.style.left = `${from / days * 100}%`;
  ghost.style.width = `${n / days * 100}%`;
  ghost.innerHTML = `<span>${fmt(addDays(start, from))}${n > 1 ? ` to ${fmt(addDays(start, from + n - 1))}` : ''}</span>`;
  track.append(ghost);
}
const trackUnder = (ev) => (ev.target.closest?.('.bar, .away') ? null : ev.target.closest?.('.track[data-eng]'));

document.addEventListener('pointerdown', (ev) => {
  const track = trackUnder(ev);
  if (!track || ev.button) return;
  if (ev.pointerType === 'mouse') ev.preventDefault();
  const day = dayAt(track, ev.clientX);
  drag = { track, a: day, b: day };
  showPick(track, day, day);
});
document.addEventListener('pointermove', (ev) => {
  if (drag) {
    // A redraw during the drag replaces the row.
    if (!drag.track.isConnected) drag.track = $(`.track[data-eng="${drag.track.dataset.eng}"]`);
    drag.b = dayAt(drag.track, ev.clientX);
    showPick(drag.track, drag.a, drag.b);
    return;
  }
  if (ev.pointerType !== 'mouse') return;
  const track = trackUnder(ev);
  if (track) showPick(track, dayAt(track, ev.clientX), dayAt(track, ev.clientX));
  else ghost.remove();
});
document.addEventListener('pointercancel', () => { drag = null; ghost.remove(); });
document.addEventListener('pointerup', () => {
  if (!drag) return;
  const { track, a, b } = drag, { start } = range();
  drag = null;
  opener = null;
  openItemForm({ engineerId: Number(track.dataset.eng), start: addDays(start, Math.min(a, b)), end: addDays(start, Math.max(a, b)) });
});

// ---------- Coming back to an open page ----------

/** The report filter is the only input on a page whose value a redraw would lose. */
const canRedraw = () => !dialog.open && !drag && !calendarOpen() && !document.activeElement?.closest?.('[data-form=range]');
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNotes();
  else if (canRedraw()) load();
});
// Only on a new day: a redraw on every focus could swallow the click that gave the window focus.
addEventListener('focus', () => {
  if (state && drawnOn !== todayLocal() && canRedraw()) load();
});

addEventListener('beforeunload', (ev) => {
  if (!Object.keys(pages.meet.view.drafts).length) return;
  saveNotes();
  ev.preventDefault();
});

load();
