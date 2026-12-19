// Markup for the read-only Phabricator copy. Nothing here changes Phabricator.
import { diffDays, todayLocal } from '../../shared/dates.js';
import { covers, defaultTurn, doneDate, onCallTurns, phabPrompt, turnSemester } from '../../shared/phab.js';
import { form, title } from './forms.js';
import { byId, esc, fmt, itemLabel, manualStep, plural } from './ui.js';

const PROGRESS = /^in[ -]?progress$/i;
/** The stored error of a Phabricator that lacks a method EM-Suite needs. Fixing it needs an upgrade, not a retry. */
const TOO_OLD = 'This Phabricator is too old for EM-Suite.';

/** True when Phabricator itself counts the step done, so the box cannot be unticked here. */
const closedThere = ({ done, phab }) => done && !phab.tickedOn;

function tag(step) {
  const { phab } = step;
  if (closedThere(step)) return `<span class="tag res">${esc(phab.statusName)}${phab.resolvedOn ? ` ${fmt(phab.resolvedOn)}` : ''}</span>`;
  if (step.done) return `<span class="tag res">Ticked ${fmt(phab.tickedOn)}</span>`;
  const prog = PROGRESS.test(phab.status) || PROGRESS.test(phab.statusName);
  return `<span class="tag${prog ? ' prog' : ''}">${esc(phab.statusName)}</span>`;
}

const removeButton = (task) => `<button class="link" data-act="unpin" data-v="${esc(task)}" aria-label="Remove ${esc(task)} from this schedule">Remove</button>`;

/** A tick here never changes Phabricator. A step Phabricator already counts done stays ticked. */
const tickBox = (item, s) => {
  const v = `${item.id}:${esc(s.phab.task)}`;
  if (closedThere(s)) return `<input type="checkbox" data-act="tickPhab" data-v="${v}" checked disabled aria-label="${esc(s.phab.task)} is ${esc(s.phab.statusName)} in Phabricator">`;
  return `<input type="checkbox" data-act="tickPhab" data-v="${v}"${s.done ? ' checked' : ''}>`;
};

/**
 * The checklist with Phabricator steps. Each has a checkbox that only marks it done in EM-Suite.
 * Manual steps in the same list keep their own checkbox. With `removable`, a task added by hand gets a Remove button.
 */
export const phabSteps = (item, removable = false) => `<ul class="phab">${item.steps.map((s) => {
  if (!s.phab) return manualStep(s);
  const end = removable && s.phab.pinned ? `<span class="acts">${tag(s)}${removeButton(s.phab.task)}</span>` : tag(s);
  return `<li><label class="check">${tickBox(item, s)}<span><span class="tid">${esc(s.phab.task)}</span> ${esc(s.text)}</span></label>${end}</li>`;
}).join('')}</ul>`;

function since(readAt, now) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(readAt)) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  if (minutes < 24 * 60) return `${plural(Math.floor(minutes / 60), 'hour')} ago`;
  return `${plural(Math.floor(minutes / (24 * 60)), 'day')} ago`;
}

/** When the copy was read, or that the last read failed. */
export function readNote(state, now = Date.now()) {
  const { readAt, error } = state.phab;
  if (error) {
    const what = error === TOO_OLD ? TOO_OLD.slice(0, -1) : 'Phabricator could not be reached';
    return `${what}${readAt ? `. Checklist as read ${since(readAt, now)}` : ''}`;
  }
  return readAt ? `Read ${since(readAt, now)}` : 'Not read yet';
}

export const readAgain = () => '<button class="link" data-act="phabRefresh">Read again</button>';

/** The Phabricator part of a project's detail: heading, read note, list, and who else works on the epic. */
export function phabSection(state, item, now) {
  const done = item.steps.filter((s) => s.done).length, engineer = byId(state.engineers, item.engineerId);
  const note = `${esc(readNote(state, now))} · ${readAgain()}`;
  const empty = !engineer.phabUsername
    ? `${esc(engineer.name)} has no Phabricator username, so the checklist stays empty`
    : `${esc(item.phabTask)} has no subtask assigned to ${esc(engineer.phabUsername)} yet`;
  const others = item.phabChecklist === 'epic' ? state.items.filter((i) => i.id !== item.id && i.phabChecklist === 'epic' && i.phabTask === item.phabTask) : [];
  const loose = item.phabChecklist === 'epic' ? state.phab.notMapped.noAssignee.filter((r) => r.epic === item.phabTask).length : 0;
  const also = [
    others.length && `Also on ${esc(item.phabTask)}: ${others.map((i) => `${esc(byId(state.engineers, i.engineerId).name)}, ${i.steps.filter((s) => s.done).length} of ${i.steps.length}`).join('; ')}`,
    loose && `${plural(loose, 'subtask')} with no engineer, <button class="link" data-act="seeUnmapped">see Not mapped</button>`,
  ].filter(Boolean).join('. ');
  return `<h3>From Phabricator, ${esc(item.phabTask)}, ${done} of ${item.steps.length} done</h3>
    ${state.phab.error ? `<p class="box off">${note}</p>` : `<p class="muted"><small>${note}</small></p>`}
    ${item.steps.length ? phabSteps(item, state.phab.configured) : item.phabChecklist === 'epic' ? `<p class="box">${empty}</p>` : ''}
    ${also ? `<p class="muted"><small>${also}</small></p>` : ''}`;
}

/** What the Add project form shows once an epic number is read. */
export function epicPreview(state, found, engineerId) {
  const total = found.counts.reduce((sum, c) => sum + c.count, 0);
  const counts = found.counts.map((c) => `${c.username ?? 'no assignee'} ${c.count}`).join(', ');
  const engineer = byId(state.engineers, engineerId);
  let checklist = '';
  if (engineer?.phabUsername) {
    const mine = found.counts.find((c) => c.username?.toLowerCase() === engineer.phabUsername.toLowerCase())?.count ?? 0;
    checklist = `<p>Checklist: ${plural(mine, 'subtask')} assigned to ${esc(engineer.phabUsername)}</p>`;
  } else if (engineer) checklist = `<p>${esc(engineer.name)} has no Phabricator username, so the checklist stays empty</p>`;
  return `<p><b>${esc(found.task)} ${esc(found.title)}</b></p><p class="muted">${esc(found.statusName)} · ${plural(total, 'subtask')}${counts ? `: ${esc(counts)}` : ''}</p>${checklist}`;
}

/** The prompt for an item, or an empty string. In detail, a resolved prompt gets a Mark done button. */
export function promptBox(item, today, detail = false, p = phabPrompt(item, today)) {
  if (!p) return '';
  if (p.kind === 'quiet') return `<div class="box"><b>No update in Phabricator for ${plural(p.days, 'day')}.</b> Last on ${fmt(item.phabLast.on)}, ${esc(p.task)}</div>`;
  const button = detail ? ` <button class="btn" data-act="finishItem" data-v="${item.id}" data-done="${doneDate(p, item, today)}">Mark done</button>` : '';
  return `<div class="box act">All ${p.count} Phabricator steps are done, the last on ${fmt(p.on)}. Mark it done?${button}</div>`;
}

/** Under the progress line: when Phabricator last saw work on the item. */
export function lastLine(item, today) {
  if (!item.phabLast) return '';
  const days = diffDays(item.phabLast.on, today);
  const when = days <= 0 ? 'today' : days === 1 ? 'yesterday' : `on ${fmt(item.phabLast.on)}`;
  return `<p class="muted">Last update in Phabricator ${when}, ${esc(item.phabLast.task)}</p>`;
}

/** True for a Linked epic subtask with no assignee (group B). */
const inEpic = (state, row) => state.phab.notMapped.noAssignee.some((r) => r.task === row.task);

/** The projects that can take a Not mapped task: open projects on its epic, or the owner's open manual OKR projects. */
export function pinTargets(state, row) {
  if (inEpic(state, row)) {
    return state.items.filter((i) => i.phabChecklist === 'epic' && i.phabTask === row.epic && !i.doneOn);
  }
  return state.items.filter((i) => i.okrId && !i.phabChecklist && !i.doneOn && row.engineerId !== null && i.engineerId === row.engineerId);
}

/** The Not mapped row of a task, from either group. */
export const unmappedRow = (state, task) => [...state.phab.notMapped.outside, ...state.phab.notMapped.noAssignee].find((r) => r.task === task);

/** One line about a Not mapped task: who has it, where it sits, its status. */
export function rowMeta(state, row) {
  const name = byId(state.engineers, row.engineerId)?.name;
  const who = name ?? (row.assigned ? 'Assigned outside your engineers' : 'No assignee');
  return [row.epic && `Epic ${row.epic}`, who, row.statusName].filter(Boolean).map(esc).join(' · ');
}

/** The radios of the owner's on-call turns, with the default turn checked. */
function turnChoices(state, row, today) {
  const turns = onCallTurns(state, row.engineerId, today), picked = defaultTurn(turns, row.createdOn, today);
  return turns.map((turn) => {
    const { item, when, count } = turn, on = turn === picked;
    const created = covers(item, row.createdOn) ? ` · covers ${fmt(row.createdOn)}, when ${esc(row.task)} was created` : '';
    return `<label class="turn"><input type="radio" name="itemId" value="${item.id}"${on ? ' checked required' : ''}><span>${fmt(item.start)} to ${fmt(item.currentEnd)}<small>${when} · ${plural(count, 'task')}${created}</small></span></label>`;
  }).join('');
}

/** The popup that puts a Not mapped task on a project's checklist, or with `oncall` on an on-call turn of its owner. */
export function pinForm(state, task, kind, today = todayLocal()) {
  const row = unmappedRow(state, task);
  if (!row) return ''; // Another tab or a read moved it out of Not mapped.
  if (kind === 'oncall') {
    const name = esc(byId(state.engineers, row.engineerId)?.name);
    const semester = turnSemester(state, today) ? ' this semester' : '';
    return form('pin', task, `${title(`Add ${task} to On-call`)}
      <div class="box"><p><b>${esc(task)} ${esc(row.title)}</b></p><p class="muted">${rowMeta(state, row)} · created ${fmt(row.createdOn)}</p></div>
      <fieldset class="turns"><legend>${name}'s on-call turns${semester}</legend>${turnChoices(state, row, today)}</fieldset>
      <p class="muted"><small>${esc(task)} becomes a step on that turn's checklist. Phabricator is not changed.</small></p>`, 'Add to On-call');
  }
  const choices = pinTargets(state, row).map((item, n) => {
    const done = item.steps.filter((s) => s.done).length;
    const steps = item.steps.length ? `${done} of ${item.steps.length}` : 'No checklist';
    return `<label class="turn"><input type="radio" name="itemId" value="${item.id}"${n ? '' : ' checked required'}><span>${esc(byId(state.engineers, item.engineerId).name)}, ${esc(itemLabel(state, item))}<small>${steps} · target ${fmt(item.currentEnd)}</small></span></label>`;
  }).join('');
  const legend = inEpic(state, row) ? `Projects linked to ${esc(row.epic)}` : `Open projects of ${esc(byId(state.engineers, row.engineerId)?.name)} with a manual checklist`;
  return form('pin', task, `${title(`Add ${task} to a project`)}
    <div class="box"><p><b>${esc(task)} ${esc(row.title)}</b></p><p class="muted">${rowMeta(state, row)}</p></div>
    <fieldset class="turns"><legend>${legend}</legend>${choices}</fieldset>
    <p class="muted"><small>${esc(task)} becomes a step on that project's checklist. Phabricator is not changed.</small></p>`, 'Add to project');
}

const ENV_NAMES = { url: 'PHABRICATOR_URL', token: 'PHABRICATOR_TOKEN', cert: 'PHABRICATOR_CERT', key: 'PHABRICATOR_KEY' };

/** One text field. Empty, it shows what the environment or ~/.arcrc gives; a value from the environment cannot be changed here. */
function sourceField(name, label, f, type, hint) {
  const env = f.from === 'env';
  const from = f.from === 'arcrc' && !f.value ? ' <span class="src">from ~/.arcrc</span>' : hint ? ` <span class="src">${hint}</span>` : '';
  const placeholder = f.shown && !f.value ? f.shown : '';
  return `<label class="f">${label}${from}<input type="${type}" name="${name}" value="${esc(f.value)}" placeholder="${esc(placeholder)}"${env ? ' disabled' : ''}>${
    env ? `<small>Set by ${ENV_NAMES[name]}</small>` : ''}</label>`;
}

function tokenField(t) {
  const placeholder = { env: 'Set by PHABRICATOR_TOKEN', saved: 'Saved. Type a new one to replace it.', arcrc: 'Saved in ~/.arcrc' }[t.from] ?? 'api-...';
  const from = t.from === 'arcrc' ? ' <span class="src">from ~/.arcrc</span>' : '';
  return `<label class="f">Conduit token${from}<input type="password" name="token" value="" placeholder="${placeholder}" autocomplete="off"${t.from === 'env' ? ' disabled' : ''}>${
    t.from ? '' : '<small>Create one in Phabricator under Settings, Conduit API Tokens.</small>'}</label>`;
}

/** Whether Phabricator answered: the result of the last Save, a setup problem, or the last read. */
function statusBox(state, view, result) {
  if (result?.connected === false) return `<div class="box bad" role="alert"><b>Not connected</b> ${esc(result.message)}</div>`;
  if (view.enabled && view.problem) return `<div class="box bad" role="alert"><b>Not set up</b> ${esc(view.problem)}</div>`;
  if (!state.phab.configured) return '';
  if (state.phab.error) return `<div class="box bad" role="alert"><b>Not connected</b> ${esc(readNote(state))}</div>`;
  return `<div class="box ok" role="status"><b>Connected</b> ${esc(readNote(state))}</div>`;
}

/**
 * Settings, Phabricator: the on/off switch, where the address, token and certificate come from, and which closed
 * statuses count as done. `view` comes from GET /api/phab/settings; it never holds the token itself.
 */
export function settingsForm(state, view, result = null) {
  const { statuses, doneStatuses } = state.phab, closed = statuses.filter((s) => !s.open);
  const boxes = closed.map((s) => `<label><input type="checkbox" name="done" value="${esc(s.value)}"${doneStatuses.includes(s.value) ? ' checked' : ''}><span>${esc(s.name)}</span></label>`).join('');
  const done = state.phab.configured ? `<fieldset class="choice"><legend>Statuses that count as done</legend>${boxes || '<p class="muted">Read Phabricator first to see its statuses</p>'}</fieldset>
      <p class="muted"><small>A task with a closed status that is not ticked is left out of the checklist.</small></p>` : '';
  return form('phabSettings', null, `${title('Phabricator')}
    <label class="check setting"><input type="checkbox" name="enabled"${view.enabled ? ' checked' : ''}><span>Read tasks from Phabricator</span></label>
    <div class="fields" id="phabFields"${view.enabled ? '' : ' hidden'}>
      ${sourceField('url', 'Address', view.url, 'url')}
      ${tokenField(view.token)}
      <div class="pair">${sourceField('cert', 'Client certificate', view.cert, 'text', 'optional')}${sourceField('key', 'Key', view.key, 'text', 'optional')}</div>
      ${statusBox(state, view, result)}
      ${done}
    </div>
    <p class="muted"><small>EM-Suite only reads from Phabricator. Empty fields come from ~/.arcrc. The token is kept in a file only you can read, never in the database or its backups.</small></p>`, 'Save');
}
