import { addDays, mondayOf } from '../../../shared/dates.js';
import { allFollowUps, esc, followPeople, followRow, opts } from '../ui.js';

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

function heading(open, today) {
  const late = open.filter((f) => f.due && f.due < today).length, now = open.filter((f) => f.due === today).length;
  const urgent = [late && `${late} follow up lewat tenggat.`, now && `${now} ${late ? '' : 'follow up '}untuk hari ini.`].filter(Boolean).join(' ');
  return urgent || (open.length ? `${open.length} follow up terbuka, tidak ada yang lewat tenggat.` : 'Tidak ada follow up terbuka.');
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

  return `<div class="followpage"><div class="top"><h1>${heading(all.filter((f) => !f.done), today)}</h1><button class="btn main" data-act="addFollow">Tambah follow up</button></div>
    <div class="viewbar"><div class="actions" role="group" aria-label="Status">${choice('followStatus', 'status', 'open', 'Terbuka')}${choice('followStatus', 'status', 'done', 'Selesai')}</div>
      <label class="f">Untuk<select id="followPerson"><option value="">Semua orang</option>${opts(people.map((name) => [name, name]), person)}</select></label>
      ${isDone ? '' : `<div class="actions" role="group" aria-label="Kelompokkan">${choice('followGroup', 'group', 'due', 'Per tenggat')}${choice('followGroup', 'group', 'person', 'Per orang')}</div>`}</div>
    ${groups.filter(([, list]) => list.length).map(([name, list]) => `<section><h2>${esc(name)}</h2><ul class="list follow">${list.map((f) => followRow(state, f, today, { person: !perPerson, edit: true })).join('')}</ul></section>`).join('')
      || `<p class="muted">${isDone ? 'Belum ada yang selesai' : 'Tidak ada yang perlu ditindaklanjuti'}${person ? ` untuk ${esc(person)}` : ''}.</p>`}</div>`;
}
