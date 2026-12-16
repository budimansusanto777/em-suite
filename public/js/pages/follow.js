import { addDays, diffDays, mondayOf } from '../../../shared/dates.js';
import { axis, ruler, track } from '../axis.js';
import { allFollowUps, dueText, esc, followCheck, followPeople, headline, opts } from '../ui.js';

/** Open follow ups by due date, most urgent first. */
function byDue(list, today) {
  const sunday = addDays(mondayOf(today), 6);
  return [
    ['Lewat tenggat', list.filter((f) => f.due && f.due < today)],
    ['Hari ini', list.filter((f) => f.due === today)],
    ['Minggu ini', list.filter((f) => f.due > today && f.due <= sunday)],
    ['Nanti', list.filter((f) => f.due > sunday)],
    ['Tanpa tenggat', list.filter((f) => !f.due)],
  ];
}

const doneDate = (f) => f.doneOn ?? f.doneIn?.date ?? '';

function title(open, today) {
  const late = open.filter((f) => f.due && f.due < today).length, now = open.filter((f) => f.due === today).length;
  return headline([late && `${late} follow up lewat tenggat`, now && `${now} ${late ? '' : 'follow up '}untuk hari ini`],
    open.length ? `${open.length} follow up terbuka, tidak ada yang lewat tenggat` : 'Tidak ada follow up terbuka');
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
  const groups = isDone ? [['Sudah selesai', shown]]
    : perPerson ? people.map((name) => [name, shown.filter((f) => f.person === name)]) : byDue(shown, today);
  const choice = (act, key, value, text) => `<button class="btn" data-act="${act}" data-v="${value}" aria-pressed="${view[key] === value}">${text}</button>`;

  const ax = axis(addDays(mondayOf(today), -14), 35, today);
  const row = (f) => `<div class="row">${followCheck(state, f, { person: !perPerson, project: true })}${track(ax, dueMark(f, ax))}<div class="when">${dueText(f, today)}</div>
    <div>${f.locked ? '' : `<button class="link" data-act="editFollow" data-v="${f.key}" aria-label="Ubah: ${esc(f.text)}">Ubah</button>`}</div></div>`;
  const board = `<div class="board fu"><div class="row ruler"><div>Follow up</div>${ruler(ax)}<div class="when">Tenggat</div><div></div></div>${groups.filter(([, list]) => list.length)
    .map(([name, list]) => `<section><div class="row head"><h2>${esc(name)}</h2>${track(ax, '')}<div></div><div></div></div>${list.map(row).join('')}</section>`).join('')}</div>`;

  return `<div class="top"><h1>${title(all.filter((f) => !f.done), today)}</h1><button class="btn main" data-act="addFollow">Tambah follow up</button></div>
    <div class="tools filter"><div class="group" role="group" aria-label="Status">${choice('followStatus', 'status', 'open', 'Terbuka')}${choice('followStatus', 'status', 'done', 'Selesai')}</div>
      ${isDone ? '' : `<div class="group" role="group" aria-label="Kelompokkan">${choice('followGroup', 'group', 'due', 'Per tenggat')}${choice('followGroup', 'group', 'person', 'Per orang')}</div>`}
      <label class="f">Untuk<select id="followPerson"><option value="">Semua orang</option>${opts(people.map((name) => [name, name]), person)}</select></label></div>
    ${shown.length ? board : `<p class="muted">${isDone ? 'Belum ada yang selesai' : 'Tidak ada yang perlu ditindaklanjuti'}${person ? ` untuk ${esc(person)}` : ''}</p>`}`;
}
