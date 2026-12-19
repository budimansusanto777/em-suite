import { isAway, isDeprio, itemLabel, openHold, PRIORITIES, statusOf, workdays } from '../../shared/calc.js';
import { addDays, addWeekdays } from '../../shared/dates.js';
import { ruler, spanOf, staticBar, track } from './axis.js';
import { lastLine, phabSection, promptBox } from './phab.js';
import {
  allFollowUps, byId, dueText, esc, fmt, followCheck, followPeople, okrName, opts, progressLine, projectsOf, resultText, statusLine, statusText, stepCount, stepList,
} from './ui.js';

export const title = (text) => `<h2 id="dlgT">${esc(text)}</h2>`;
const error = '<p class="late" role="alert" data-error hidden></p>';
const buttons = (text) => `${error}<div class="end"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn main">${text}</button></div>`;
export const form = (name, id, inner, submit) => `<form data-form="${name}" data-id="${esc(id)}">${inner}${buttons(submit)}</form>`;

const activeHistory = (item) => item.history.filter((h) => !h.cancelled);
/** Manual steps only: steps read from Phabricator must never be saved back as manual text. */
const lines = (item) => item?.steps.filter((s) => !s.phab).map((s) => s.text).join('\n') ?? '';

const okrField = (state, selected) => `<label class="f" id="okrF">OKR<select name="okrId" required>${opts(state.okrs
  .map((o) => [o.id, okrName(o) + (projectsOf(state, o).length ? '' : ' (not scheduled)')]), selected)}</select></label>`;

const priorityField = (selected = 'medium') => `<label class="f" id="priorityF">Priority<select name="priority" required>${opts(Object.entries(PRIORITIES), selected)}</select></label>`;

const engineerField = (state, selected) => `<label class="f">Engineer<select name="engineerId" required>${opts(state.engineers
  .filter((e) => e.active || e.id === selected).map((e) => [e.id, e.name]), selected)}</select></label>`;

/** A checklist that comes from Phabricator is not typed here. */
const bodyFields = (item) => `<div id="body" class="fields"><label class="f">Description (optional)<textarea name="description" rows="2">${esc(item?.description)}</textarea></label>
  ${item?.phabChecklist ? '' : `<label class="f" id="stepsF">Checklist (optional)<textarea name="steps" rows="3" placeholder="One step per line">${esc(lines(item))}</textarea></label>`}</div>`;

const configured = (state) => Boolean(state.phab?.configured);
const epicField = (value) => `<label class="f" id="epicF">Epic<input name="epic" value="${esc(value)}" placeholder="T12345"></label>`;

/** Where the checklist of an item with a Phabricator task comes from. */
function checklistField(item) {
  const task = esc(item.phabTask), from = item.okrId ? ['epic', `From ${task}'s subtasks`] : ['task', `From ${task}`];
  return `<label class="f">Checklist<select name="checklist">${[['manual', 'Manual'], from]
    .map(([value, text]) => `<option value="${value}"${(item.phabChecklist ?? 'manual') === value ? ' selected' : ''}>${text}</option>`).join('')}</select></label>`;
}

/** The type a task becomes: the first one that is not a project, not away and not on-call. */
export const adhocType = (state) => state.types.find((t) => !t.builtin && !t.away && !t.oncall);

/** The box that names the task an adhoc is made from. */
const taskBox = (state, { fromTask, title, engineerId, status }) => `<input type="hidden" name="fromTask" value="${esc(fromTask)}">
    <div class="box"><p><b>${esc(fromTask)} ${esc(title)}</b></p><p class="muted">Assigned to ${esc(byId(state.engineers, engineerId)?.phabUsername)} · ${esc(status)}</p></div>`;

export function itemForm(state, { okrId, engineerId, start, end, fromTask, title: taskTitle, status }) {
  const types = state.types.filter((t) => !t.builtin || state.okrs.length);
  const type = fromTask ? adhocType(state) : okrId ? types.find((t) => t.builtin) : types.find((t) => !t.builtin && !t.away) ?? types[0];
  const open = state.items.filter((i) => i.okrId && !i.doneOn && !isDeprio(i));
  return form('item', null, `${title(fromTask ? `Make adhoc from ${fromTask}` : okrId ? 'Add project' : 'Add schedule')}
    ${fromTask ? taskBox(state, { fromTask, title: taskTitle, engineerId, status }) : ''}
    <label class="f">Type<select name="typeId" id="type">${opts(types.map((t) => [t.id, t.name]), type?.id)}</select></label>
    ${okrField(state, okrId)}
    ${configured(state) && types.some((t) => t.builtin) ? `${epicField('')}<div id="epicPreview" class="box" hidden></div>` : ''}
    <label class="f"><span id="titleL">Work name</span><input name="title" value="${esc(taskTitle)}" required></label>
    ${priorityField()}
    ${engineerField(state, engineerId)}
    ${bodyFields()}
    <div class="two"><label class="f">Start<input type="date" name="start" value="${esc(start)}" required></label>
      <label class="f">Target date<input type="date" name="end" value="${esc(end)}" required></label></div>
    <div class="two" id="push"><label class="f">Pushes back project<select name="pushItemId"><option value="">None</option>${opts(open.map((i) => [i.id, itemLabel(state, i)]))}</select></label>
      <label class="f">Delay (workdays)<input type="number" name="pushDays" min="1" max="250" value="3" required></label></div>`, 'Add');
}

export function editItemForm(state, item) {
  const away = isAway(state, item), locked = activeHistory(item).length > 0;
  const off = locked ? ' disabled' : '', phab = configured(state) && !away;
  return form('edit', item.id, `${title(away ? 'Edit schedule' : 'Edit work')}
    ${phab && item.okrId ? epicField(item.phabTask) : ''}
    <label class="f">${away ? 'Note (optional)' : 'Work name'}<input name="title" value="${esc(item.title)}"${away ? '' : ' required'}></label>
    ${item.okrId ? okrField(state, item.okrId) + priorityField(item.priority) : ''}
    ${engineerField(state, item.engineerId)}
    ${phab && item.phabTask ? checklistField(item) : ''}
    ${away ? '' : bodyFields(item)}
    <div class="two"><label class="f">Start<input type="date" name="start" value="${item.start}" required${off}></label>
      <label class="f">${away ? 'Until' : 'Original target'}<input type="date" name="plannedEnd" value="${item.plannedEnd}" required${off}></label></div>
    ${locked ? '<p class="muted">Dates are locked because the target was already changed. Use "Change target" so the reason is recorded.</p>' : ''}`, 'Save');
}

const historyList = (item) => `<h3>Target history</h3><ol class="hist">${item.history.map((h) => `
  <li>${fmt(h.from)} to ${fmt(h.to)}. ${esc(h.reason)}${h.cancelled ? ' <span class="muted">(Cancelled)</span>' : ''}</li>`).join('')}</ol>`;

const resultSection = (item) => `<h3>Result</h3>${item.result ? resultText(item) : '<p class="muted">Not filled in yet.</p>'}
  <button class="link" data-act="result" data-v="${item.id}">${item.result ? 'Edit result' : 'Add result'}</button>`;

function followUpList(state, item, today) {
  const list = allFollowUps(state).filter((f) => f.itemId === item.id);
  return `<h3>Follow up</h3>${list.length ? `<ul class="list follow">${list.map((f) => `<li>${followCheck(state, f, { person: true })}<span>${dueText(f, today)}</span></li>`).join('')}</ul>` : '<p class="muted">None yet.</p>'}
    <button class="link" data-act="addFollow" data-v="${item.id}">Add follow up</button>`;
}

/** `now` is the time in milliseconds, for how long ago Phabricator was read. */
export function itemDetail(state, item, today, now = Date.now()) {
  const button = (act, text, main) => `<button class="btn${main ? ' main' : ''}" data-act="${act}" data-v="${item.id}">${text}</button>`;
  const away = isAway(state, item), okr = byId(state.okrs, item.okrId);
  const head = `${title(itemLabel(state, item))}<p>${esc(byId(state.engineers, item.engineerId).name)}, ${fmt(item.start)} to ${fmt(item.doneOn ?? item.currentEnd)}</p>`;
  const close = '<button class="btn" data-act="close">Close</button>';
  if (away) return `${head}${error}<div class="end">${close}${button('deleteItem', 'Delete')}${button('edit', 'Edit', true)}</div>`;

  const ax = spanOf([item], today), board = `<div class="board one"><div class="row ruler">${ruler(ax)}</div><div class="row">${track(ax, staticBar(state, item, ax))}</div></div>`;
  const planned = !item.doneOn && !isDeprio(item), undo = planned && activeHistory(item).length;
  const linked = configured(state) && item.phabChecklist;
  const shows = configured(state) && item.steps.some((s) => s.phab);
  // With Phabricator off nothing about it shows. A linked item cannot change its task here (setPhabTask refuses it), so it gets no button.
  const taskLine = linked || !configured(state) ? '' : item.phabChecklist ? `<p class="muted">Phabricator ${esc(item.phabTask)}</p>`
    : `<p class="muted">${item.phabTask ? `Phabricator ${esc(item.phabTask)}` : 'No Phabricator task yet'}. <button class="link" data-act="phab" data-v="${item.id}">${item.phabTask ? 'Change task number' : 'Add task number'}</button></p>`;
  const actions = item.doneOn
    ? button('finishItem', 'Change done date') + button('reopen', 'Reopen')
    : button('finishItem', 'Mark done') + (planned ? button('target', 'Change target', true) : '');
  return `${head}${okr ? `<p>Part of ${esc(okrName(okr))}</p><p>Priority: ${PRIORITIES[item.priority]}</p>` : ''}
    ${statusLine(item, today)}<p>${statusText(state, item, today)}</p>${progressLine(state, item, today)}${shows ? lastLine(item, today) + promptBox(item, today, true) : ''}${board}
    ${taskLine}
    ${item.description ? `<p class="desc">${esc(item.description)}</p>` : ''}
    ${linked ? phabSection(state, item, now) : item.steps.length ? `<h3>Checklist, ${stepCount(item)}</h3>${stepList(item, configured(state))}` : ''}
    ${okr && item.doneOn ? resultSection(item) : ''}
    ${okr ? followUpList(state, item, today) : ''}
    ${item.history.length ? historyList(item) : ''}
    ${undo ? button('cancelTarget', 'Undo last change') : ''}
    ${error}<div class="end">${close}${button('deleteItem', 'Delete')}${button('edit', 'Edit details')}${actions}</div>`;
}

export function targetForm(state, item, today) {
  const causes = state.items.filter((i) => i.engineerId === item.engineerId && !i.okrId && i.id !== item.id);
  const from = item.currentEnd < today ? today : item.currentEnd;
  return form('target', item.id, `${title(`Change target of ${item.title}`)}
    <p class="muted">Current target ${fmt(item.currentEnd)}. The original plan, ${fmt(item.plannedEnd)}, stays recorded.</p>
    <label class="f">New target<input type="date" name="to" min="${item.start}" value="${addWeekdays(from, 3)}" required></label>
    <label class="f">Pushed back by<select name="causeItemId"><option value="">None</option>${opts(causes.map((i) => [i.id, itemLabel(state, i)]))}</select></label>
    <label class="f">Reason<textarea name="reason" rows="2" placeholder="Required unless another schedule pushed it back"></textarea></label>`, 'Save new target');
}

/** The new target when a deprio ends: the old one plus the weekdays on hold, unless the deprio only started today. */
function resumeTarget(item, hold, today) {
  const days = workdays(hold.from, addDays(today, -1), []), moved = addWeekdays(item.currentEnd, days);
  if (!days) return item.currentEnd;
  return moved < today ? today : moved;
}

export function statusForm(item, today) {
  const hold = openHold(item), kind = hold?.kind ?? '', auto = statusOf({ ...item, holds: [] }, today);
  const choice = (value, name, hint) => `<label><input type="radio" name="kind" value="${value}"${kind === value ? ' checked autofocus' : ''}><span>${name}<small>${hint}</small></span></label>`;
  return form('status', item.id, `${title(`Change status of ${item.title}`)}
    <fieldset class="choice"><legend>Status</legend>
      ${choice('', `Automatic, now ${auto}`, 'Follows the start date and the Done button.')}
      ${choice('blocked', 'Blocked', 'Held up by someone else. The target still counts.')}
      ${choice('deprio', 'Deprio', 'Put off on purpose. Left out of progress, behind and slipped.')}</fieldset>
    <label class="f" id="whyF">Reason<textarea name="reason" rows="2" required>${esc(hold?.reason)}</textarea></label>
    ${kind === 'deprio' ? `<label class="f" id="resumeF">Target after resuming<input type="date" name="to" min="${item.start}" value="${resumeTarget(item, hold, today)}" required>
      <small class="muted">Old target ${fmt(item.currentEnd)}. The delay is recorded as deprio, not as slipped.</small></label>` : ''}`, 'Save status');
}

const resultField = (item) => `<label class="f">Result (optional)<textarea name="result" rows="4" placeholder="What changed once this project was done?">
${esc(item.result)}</textarea></label>`;

export const resultForm = (item) => form('result', item.id, `${title(`Result of ${item.title}`)}${resultField(item)}`, 'Save result');

export const finishForm = (item, today, doneOn = today) => form('finish', item.id, `${title(`${item.title} done`)}
  <p class="muted">This date is used to count actual days in the Report.</p>
  <label class="f">Done date<input type="date" name="doneOn" min="${item.start}" max="${today}" value="${item.doneOn ?? doneOn}" required></label>
  ${item.okrId ? `${resultField(item)}<p class="muted">You can add or change the result later.</p>` : ''}`, 'Save');

export function deleteItemForm(state, item) {
  const pushed = state.items.filter((i) => !i.doneOn && activeHistory(i).at(-1)?.causeItemId === item.id);
  const back = pushed.map((i) => `${itemLabel(state, i)} to ${fmt(activeHistory(i).at(-1).from)}`).join(', ');
  return form('delete', item.id, `${title(`Delete ${itemLabel(state, item)}?`)}
    <p>The schedule, checklist, ${item.result ? 'result, ' : ''}and target history are deleted too and cannot be restored.${allFollowUps(state).some((f) => f.itemId === item.id) ? ' Its follow ups stay.' : ''}</p>
    ${back ? `<label class="check"><input type="checkbox" name="revertPushes" checked><span>Restore the target of ${esc(back)}</span></label>` : ''}`, 'Delete');
}

/** For a new follow up `key` is null, and `itemId` the project to start with. */
export function followUpForm(state, key, itemId = null) {
  const all = allFollowUps(state), f = all.find((x) => x.key === key), chosen = f ? f.itemId : itemId;
  const projects = state.items.filter((i) => i.okrId && (!i.doneOn || i.id === chosen));
  const people = followPeople([...all, ...state.engineers.filter((e) => e.active).map((e) => ({ person: e.name }))]);
  return form(f?.from ? 'actionItem' : 'followUp', f?.id, `${title(f ? 'Edit follow up' : 'Add follow up')}
    ${f?.from ? `<p class="muted">Action item from the 1 on 1 of ${fmt(f.from.date)}. It also stays on the 1 on 1 page.</p>` : ''}
    <label class="f">What to follow up<input name="text" value="${esc(f?.text)}" required></label>
    <label class="f">For<input name="person" list="people" value="${esc(f?.person)}" placeholder="Person or team name" autocomplete="off" required${f?.from ? ' disabled' : ''}></label>
    <datalist id="people">${people.map((name) => `<option value="${esc(name)}">`).join('')}</datalist>
    <div class="two"><label class="f">Due date (optional)<input type="date" name="due" value="${f?.due ?? ''}"></label>
      <label class="f">Project (optional)<select name="itemId"><option value="">None</option>${opts(projects.map((i) => [i.id, itemLabel(state, i)]), chosen)}</select></label></div>
    ${f && !f.from ? `<div><button type="button" class="btn" data-act="deleteFollow" data-v="${f.id}">Delete follow up</button></div>` : ''}`, f ? 'Save' : 'Add');
}

export const phabForm =(item) => form('phab', item.id, `${title('Phabricator task')}
  <label class="f">Task number<input name="task" value="${esc(item.phabTask)}" placeholder="T12345"></label>
  <p class="muted">Leave empty to remove the number.</p>`, 'Save');

export function okrForm(state, okr, semesterId) {
  const free = okr && !projectsOf(state, okr).length;
  return form('okr', okr?.id, `${title(okr ? 'Edit OKR' : 'Add OKR')}
    <label class="f">Code<input name="code" value="${esc(okr?.code)}" placeholder="OKR-7" required></label>
    <label class="f">OKR name<input name="name" value="${esc(okr?.name)}" required></label>
    <label class="f">Semester<select name="semesterId"><option value="">Not assigned</option>${opts(state.semesters.map((s) => [s.id, s.name]), okr ? okr.semesterId : semesterId)}</select></label>
    ${free ? `<div><button type="button" class="btn" data-act="deleteOkr" data-v="${okr.id}">Delete OKR</button></div>` : ''}`, 'Save');
}

const removeButton = (name, used) => `<button type="button" class="btn" data-act="removeRow" aria-label="Delete ${name}"${used ? ' disabled' : ''}>Delete</button>`;
const addButton = (kind, text) => `<div><button type="button" class="btn" data-act="addRow" data-v="${kind}">${text}</button></div>`;
const nameInput = (value, label) => `<input type="text" data-field="name" value="${esc(value)}" required aria-label="${label}" placeholder="${label}">`;

/** Only a work type can be on-call, so an Unavailable row keeps the tick hidden until its kind is Work. */
const oncallTick = (name, t) => `<label class="check"${t?.away ? ' hidden' : ''}><input type="checkbox" data-field="oncall" aria-label="On-call ${name}"${t?.oncall && !t.away ? ' checked' : ''}>On-call</label>`;

/** Rows of the list forms. Without an entry they are blank, for adding a new one. */
export const rows = {
  engineer(state, e, today) {
    const username = configured(state) ? `<label class="f">Phabricator username<input type="text" data-field="phabUsername" value="${esc(e?.phabUsername)}" autocomplete="off"></label>` : '';
    if (e) {
      return `<div class="types engs" data-id="${e.id}">${nameInput(e.name, 'Engineer name')}
        <select data-field="active" aria-label="Status ${esc(e.name)}">${opts([['1', 'Active'], ['0', 'Inactive']], e.active ? '1' : '0')}</select>${username}</div>`;
    }
    return `<div class="types engs new">${nameInput('', 'Engineer name')}
      <label class="f">Next 1 on 1<input type="date" data-field="meetingDate" value="${addDays(today, 7)}" required></label>${removeButton('new engineer')}${username}</div>`;
  },
  semester(state, s) {
    const name = esc(s?.name ?? 'new semester');
    return `<div class="types sems" data-id="${s?.id ?? ''}">${nameInput(s?.name, 'Semester name')}
      <input type="date" data-field="start" value="${s?.start ?? ''}" required aria-label="Start of ${name}"><input type="date" data-field="end" value="${s?.end ?? ''}" required aria-label="End of ${name}">
      ${removeButton(name, s && state.okrs.some((o) => o.semesterId === s.id))}</div>`;
  },
  type(state, t) {
    const name = esc(t?.name ?? 'new type'), used = t && (t.builtin || state.items.some((i) => i.typeId === t.id));
    return `<div class="types" data-id="${t?.id ?? ''}">${nameInput(t?.name, 'Type name')}
      <input type="color" data-field="color" value="${esc(t?.color ?? '#8a4f7d')}" aria-label="Color of ${name}">
      <select data-field="away" aria-label="Kind of ${name}"${used ? ' disabled' : ''}>${opts([['0', 'Work'], ['1', 'Unavailable']], t?.away ? '1' : '0')}</select>
      ${removeButton(name, used)}${configured(state) ? oncallTick(name, t) : ''}</div>`;
  },
};

export const engineerForm = (state, today) => form('engineers', null, `${title('Manage engineers')}
  <p class="muted">Inactive engineers do not show on the Timeline or the 1 on 1 page. Their history is kept.</p>
  ${state.engineers.map((e) => rows.engineer(state, e)).join('') || rows.engineer(state, null, today)}${addButton('engineer', 'Add engineer')}`, 'Save');

export const semesterForm = (state) => form('semesters', null, `${title('Manage semesters')}
  <p class="muted">Fill in the start and end dates. A semester used by an OKR cannot be deleted.</p>
  ${state.semesters.map((s) => rows.semester(state, s)).join('')}${addButton('semester', 'Add semester')}`, 'Save');

export const typeForm = (state) => form('types', null, `${title('Manage types')}
  <p class="muted">Work is discussed in the 1 on 1 and can slip. Unavailable, such as leave, only marks days off. A type in use cannot be deleted.</p>
  ${state.types.map((t) => rows.type(state, t)).join('')}${addButton('type', 'Add type')}`, 'Save');
