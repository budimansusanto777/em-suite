import { addDays, diffDays, mondayOf } from '../../../shared/dates.js';
import { axis, ruler, track } from '../axis.js';
import { allFollowUps, dueText, esc, followCheck, followPeople, headline, opts, plural } from '../ui.js';

/** Open follow ups by due date, most urgent first. */
function byDue(list, today) {
  const sunday = addDays(mondayOf(today), 6);
  return [
    ['Overdue', list.filter((f) => f.due && f.due < today)],
    ['Today', list.filter((f) => f.due === today)],
    ['This week', list.filter((f) => f.due > today && f.due <= sunday)],
    ['Later', list.filter((f) => f.due > sunday)],
    ['No due date', list.filter((f) => !f.due)],
  ];
}

const doneDate = (f) => f.doneOn ?? f.doneIn?.date ?? '';

function title(open, today) {
  const late = open.filter((f) => f.due && f.due < today).length, now = open.filter((f) => f.due === today).length;
  return headline([late && `${plural(late, 'follow up')} overdue`, now && `${late ? now : plural(now, 'follow up')} due today`],
    open.length ? `${plural(open.length, 'open follow up')}, none overdue` : 'No open follow ups');
}

/** A mark on the due date, and a bar from there to today when it has passed. Dates outside the ruler get no mark. */
function dueMark(f, ax) {
  if (!f.due) return '';
  const late = !f.done && f.due < ax.today, seen = f.due >= ax.start && f.due <= ax.end, from = seen ? ax.at(f.due) : 0;
  const lag = late ? `<i class="lag" style="left:${from}%;width:${seen ? ax.width(diffDays(f.due, ax.today)) : ax.at(ax.today)}%"></i>` : '';
  return lag + (seen ? `<i class="due${f.done ? ' done' : late ? ' late' : f.due === ax.today ? ' now' : ''}" style="left:${from}%"></i>` : '');
}

/** `view.just` holds the keys ticked since the view last changed. They stay in sight, so a wrong click is easy to undo. */
export function renderFollow(state, view, today) {
  const all = allFollowUps(state), people = followPeople(all), isDone = view.status === 'done';
  const person = people.includes(view.person) ? view.person : '';
  const shown = all.filter((f) => (f.done === isDone || view.just.has(f.key)) && (!person || f.person === person))
    .sort((a, b) => (isDone ? doneDate(b).localeCompare(doneDate(a)) : (a.due ?? '9').localeCompare(b.due ?? '9')));
  const perPerson = !isDone && view.group === 'person';
  const groups = isDone ? [['Done', shown]]
    : perPerson ? people.map((name) => [name, shown.filter((f) => f.person === name)]) : byDue(shown, today);
  const choice = (act, key, value, text) => `<button class="btn" data-act="${act}" data-v="${value}" aria-pressed="${view[key] === value}">${text}</button>`;

  const ax = axis(addDays(mondayOf(today), -14), 35, today);
  const row = (f) => `<div class="row">${followCheck(state, f, { person: !perPerson, project: true })}${track(ax, dueMark(f, ax))}<div class="when">${dueText(f, today)}</div>
    <div>${f.locked ? '' : `<button class="link" data-act="editFollow" data-v="${f.key}" aria-label="Edit: ${esc(f.text)}">Edit</button>`}</div></div>`;
  const board = `<div class="board fu"><div class="row ruler"><div>Follow up</div>${ruler(ax)}<div class="when">Due</div><div></div></div>${groups.filter(([, list]) => list.length)
    .map(([name, list]) => `<section><div class="row head"><h2>${esc(name)}</h2>${track(ax, '')}<div></div><div></div></div>${list.map(row).join('')}</section>`).join('')}</div>`;

  return `<div class="top"><h1>${title(all.filter((f) => !f.done), today)}</h1><button class="btn main" data-act="addFollow">Add follow up</button></div>
    <div class="tools filter"><div class="group" role="group" aria-label="Status">${choice('followStatus', 'status', 'open', 'Open')}${choice('followStatus', 'status', 'done', 'Done')}</div>
      ${isDone ? '' : `<div class="group" role="group" aria-label="Group by">${choice('followGroup', 'group', 'due', 'By due date')}${choice('followGroup', 'group', 'person', 'By person')}</div>`}
      <label class="f">For<select id="followPerson"><option value="">All people</option>${opts(people.map((name) => [name, name]), person)}</select></label></div>
    ${shown.length ? board : `<p class="muted">${isDone ? 'Nothing done yet' : 'Nothing to follow up'}${person ? ` for ${esc(person)}` : ''}</p>`}`;
}
