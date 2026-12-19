import { isDeprio, itemLabel, meetingItems } from '../../../shared/calc.js';
import { doneDate, phabPrompt } from '../../../shared/phab.js';
import { addDays, mondayOf, nextMeetingDate } from '../../../shared/dates.js';
import { axis, lanes, legend, ruler } from '../axis.js';
import { lastLine, promptBox } from '../phab.js';
import { byId, esc, fmt, noEngineers, openMeeting, plural, progressLine, statusLine, statusText, stepList } from '../ui.js';

const OUTCOMES = { ok: 'On track', late: 'Slipped', done: 'Done', done_between: 'Done outside a 1 on 1' };

function task(state, meeting, item, today) {
  const phab = state.phab.configured && item.steps.some((s) => s.phab);
  const prompt = phab ? phabPrompt(item, today) : null;
  const date = doneDate(prompt, item, today), done = date ? ` data-done="${date}"` : '';
  const outcome = item.doneOn ? 'done' : meeting.topics.find((t) => t.itemId === item.id)?.outcome;
  const button = (act, key) => `<button class="btn" data-act="${act}" data-v="${item.id}" aria-pressed="${outcome === key}" aria-label="${OUTCOMES[key]}: ${esc(item.title)}"${key === 'done' ? done : ''}${key === 'late' && (item.doneOn || isDeprio(item)) ? ' disabled' : ''}>${OUTCOMES[key]}</button>`;
  return `<article class="task"><div><h3>${esc(itemLabel(state, item))}</h3><p>Target ${fmt(item.currentEnd)}. ${statusText(state, item, today)}</p>${statusLine(item, today)}${progressLine(state, item, today)}${phab ? lastLine(item, today) : ''}
    ${item.description ? `<p class="desc">${esc(item.description)}</p>` : ''}
    <div class="group" role="group" aria-label="Outcome for ${esc(item.title)}">${button('discussOk', 'ok')}${button('target', 'late')}${button('finishItem', 'done')}</div></div>
    <div>${phab ? promptBox(item, today, false, prompt) : ''}${stepList(item)}<p class="muted">${item.phabTask ? `Phabricator ${esc(item.phabTask)}` : `No Phabricator task yet. <button class="link" data-act="phab" data-v="${item.id}">Add task number</button>`}</p></div></article>`;
}

function action(state, meeting, a) {
  const from = byId(state.meetings, a.fromMeetingId);
  return `<li><label class="check"><input type="checkbox" data-act="tickAction" data-v="${a.id}"${a.doneMeetingId ? ' checked' : ''}><span>${esc(a.text)}</span></label>
    <small class="muted">${from.id === meeting.id ? 'New' : `Carried over from ${fmt(from.date)}`}</small></li>`;
}

function past(state, meeting) {
  const percent = (value, text) => (value === null ? '' : `, ${text} ${value}%`);
  const topics = meeting.topics.map((t) => `<li>${esc(t.label)}: ${OUTCOMES[t.outcome]}${['Blocked', 'Deprio'].includes(t.status) ? `, ${t.status}` : ''}${percent(t.progress, 'progress')}${percent(t.used, 'time used')}</li>`).join('');
  const done = state.actions.filter((a) => a.doneMeetingId === meeting.id).map((a) => `<li>${esc(a.text)}</li>`).join('');
  return `<details class="past"><summary>${fmt(meeting.date)}</summary><p class="desc">${esc(meeting.note.trim() || 'No notes')}</p>
    ${topics ? `<h3>Discussed</h3><ul class="hist">${topics}</ul>` : ''}${done ? `<h3>Action items done</h3><ul class="hist">${done}</ul>` : ''}</details>`;
}

/** The engineer's own row of the Timeline, two weeks back and three ahead. */
function strip(state, engineer, today) {
  const ax = axis(addDays(mondayOf(today), -14), 35, today, 24);
  return `<div class="board one scroll" tabindex="0" role="region" aria-label="Schedule of ${esc(engineer.name)}"><div class="inner" style="--min:${35 * ax.dayWidth}px"><div class="row ruler">${ruler(ax)}</div>
    <div class="row">${lanes(state, state.items.filter((i) => i.engineerId === engineer.id), ax)}</div></div></div>${legend(state.types)}`;
}

export function renderMeet(state, view, today) {
  const engineers = state.engineers.filter((e) => e.active);
  if (!engineers.length) return noEngineers(state);
  const engineer = byId(engineers, view.engineerId) ?? engineers[0], meeting = openMeeting(state, engineer.id);
  const { open, doneBetween } = meetingItems(state, meeting);
  const discussed = open.filter((i) => meeting.topics.some((t) => t.itemId === i.id)).length;
  const actions = state.actions.filter((a) => a.engineerId === engineer.id && (!a.doneMeetingId || a.doneMeetingId === meeting.id));
  const closed = state.meetings.filter((m) => m.engineerId === engineer.id && m.closed).reverse();
  const draft = view.drafts[meeting.id];

  return `<div class="meet"><div class="people" role="group" aria-label="Choose an engineer">${engineers.map((e) => `<button class="btn" data-act="meet" data-v="${e.id}"${e === engineer ? ' aria-current="true"' : ''}>${esc(e.name)}<small>${fmt(openMeeting(state, e.id).date)}</small></button>`).join('')}</div>
    <div class="sheet"><div class="top"><h1>1 on 1 ${esc(engineer.name)}, ${fmt(meeting.date)}</h1>
      <label class="f">Meeting date<input type="date" id="meetingDate" data-v="${meeting.id}" value="${meeting.date}" required></label></div>
      ${strip(state, engineer, today)}
      <section><h2>Work progress</h2><p class="muted">${open.length ? `${discussed} of ${open.length} discussed` : 'No work this week. Schedule it from the Timeline page'}</p>
        ${open.map((i) => task(state, meeting, i, today)).join('')}</section>
      ${doneBetween.length ? `<section><h2>Done since the last 1 on 1</h2><ul class="list">${doneBetween.map((i) => `<li><button class="link name" data-act="detail" data-v="${i.id}">${esc(itemLabel(state, i))}</button><span>${statusText(state, i, today)}</span></li>`).join('')}</ul></section>` : ''}
      <section><h2>Action item</h2><ul class="list">${actions.map((a) => action(state, meeting, a)).join('') || '<li class="muted">No action items yet</li>'}</ul>
        <form class="add" data-form="action" data-id="${engineer.id}"><label class="f">New action item<input name="text" id="newAction" value="${esc(view.newAction)}" autocomplete="off" required></label><button class="btn">Add</button></form></section>
      <section><label class="f">Notes<textarea id="note" data-v="${meeting.id}" rows="6">
${esc(draft ?? meeting.note)}</textarea></label><p class="muted" id="noteStatus" data-v="${meeting.id}" role="status">${draft === undefined ? 'Saved automatically' : 'Not saved'}</p>
        <div class="finish"><button class="btn main" data-act="closeMeeting" data-v="${meeting.id}">Finish 1 on 1</button>
          <span class="muted">${plural(actions.filter((a) => !a.doneMeetingId).length, 'action item')} will carry over to ${fmt(nextMeetingDate(meeting.date, today))}</span></div></section>
      <section><h2>Earlier meetings</h2>${closed.map((m) => past(state, m)).join('') || '<p class="muted">No history yet</p>'}</section>
    </div></div>`;
}
