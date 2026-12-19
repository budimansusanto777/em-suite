// Timeline section: open Phabricator work that no project or on-call turn holds yet. Nothing here changes Phabricator.
import { onCallTurns } from '../../../shared/phab.js';
import { adhocType } from '../forms.js';
import { byId, esc, fmt, plural } from '../ui.js';
import { pinTargets, readAgain, readNote, rowMeta } from '../phab.js';

const button = (act, row, text) => `<button class="btn" data-act="${act}" data-v="${esc(row.task)}">${text}</button>`;
const link = (act, row, text) => `<button class="link" data-act="${act}" data-v="${esc(row.task)}" aria-label="${text} ${esc(row.task)}">${text}</button>`;

function line(state, row, when, acts) {
  return `<li><div><p><span class="tid">${esc(row.task)}</span> ${esc(row.title)}</p><p class="muted"><small>${rowMeta(state, row)} · ${when}</small></p></div><div class="acts">${acts}</div></li>`;
}

/** Add to On-call, when the owner has an on-call turn. */
const onCall = (state, row, today) => (row.engineerId !== null && onCallTurns(state, row.engineerId, today).length
  ? `<button class="btn" data-act="pinOpen" data-v="${esc(row.task)}:oncall">Add to On-call</button>` : '');

/** `oncallOn` is today for group A only: a subtask with no engineer cannot go to an on-call turn. */
function group(state, heading, rows, oncallOn = null) {
  if (!rows.length) return '';
  const adhoc = adhocType(state);
  const items = rows.map((row) => line(state, row, `created ${fmt(row.createdOn)}`,
    `${oncallOn ? onCall(state, row, oncallOn) : ''}${pinTargets(state, row).length ? button('pinOpen', row, 'Add to project') : ''}${adhoc && byId(state.engineers, row.engineerId)?.active ? button('makeAdhoc', row, 'Make adhoc') : ''}${link('hideTask', row, 'Hide')}`));
  return `<h3>${heading} <span class="count">${rows.length}</span></h3><ul class="list">${items.join('')}</ul>`;
}

/** The Not mapped section, or nothing when Phabricator is not set up. */
export function renderUnmapped(state, today) {
  if (!state.phab?.configured) return '';
  const { readAt, error, notMapped: { outside, noAssignee, hidden } } = state.phab, count = outside.length + noAssignee.length;
  const note = `${esc(readNote(state))} · ${readAgain()}`;
  let status = `<p class="muted"><small>${note}</small></p>`;
  if (error) status = `<p class="box off">${note}</p>`;
  else if (!readAt) status = '<p class="box">Reading open tasks from Phabricator…</p>';
  const empty = readAt && !count ? '<p class="box">Every open Phabricator task of your engineers is in a project</p>' : '';
  const shelf = hidden.length ? `<details><summary>Show ${plural(hidden.length, 'hidden task')}</summary><ul class="list">${hidden
    .map((row) => line(state, row, `hidden ${fmt(row.hiddenOn)}`, link('unhideTask', row, 'Unhide'))).join('')}</ul></details>` : '';
  return `<section class="sec" id="unmapped"><h2 tabindex="-1">${readAt ? `${plural(count, 'Phabricator task')} not mapped` : 'Phabricator tasks not mapped'}</h2>${status}${empty}
    ${group(state, "Engineers' tasks outside linked epics", outside, today)}
    ${group(state, 'Linked epic subtasks with no assignee', noAssignee)}${shelf}</section>`;
}
