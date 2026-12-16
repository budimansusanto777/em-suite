import { awayRanges, byPriority, condition, isDeprio, okrProgress, openHold, PRIORITIES, progress, STATUSES, statusOf, usedPercent } from '../../../shared/calc.js';
import { byId, esc, fmt, itemLabel, meter, opts, projectsOf, statusClass, statusMark } from '../ui.js';

const ALERTS = ['Tertinggal', 'Meleset'];
const TONE = { Meleset: 'late', Tertinggal: 'warn' };
/** Statuses whose colour is too light for white text. */
const ink = (status) => (['Belum mulai', 'Deprio'].includes(status) ? ' dark' : '');

/** Ring chart of `[status, count]`. The buttons next to it carry the same numbers for keyboard and screen reader. */
function ring(parts, total, dim) {
  const at = (turn, r) => {
    const angle = (turn - 0.25) * 2 * Math.PI;
    return [100 + r * Math.cos(angle), 100 + r * Math.sin(angle)].map((n) => n.toFixed(2));
  };
  let from = 0;
  const slices = parts.map(([status, n]) => {
    const size = Math.min(n / total, 0.9999), to = from + size, big = size > 0.5 ? 1 : 0; // A full circle has no arc.
    const path = `M${at(from, 98)}A98 98 0 ${big} 1 ${at(to, 98)}L${at(to, 56)}A56 56 0 ${big} 0 ${at(from, 56)}Z`;
    const [x, y] = at(from + size / 2, 77);
    from = to;
    return `<g class="${dim(status)}"><path class="${statusClass(status)}" d="${path}" data-act="dashSlice" data-v="${status}"><title>${status}: ${n} dari ${total} project (${Math.round(n / total * 100)}%)</title></path><text class="n${ink(status)}" x="${x}" y="${y}">${n}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 200 200" aria-hidden="true">${slices}<text class="total" x="100" y="93">${total}</text><text class="unit" x="100" y="119">project</text></svg>`;
}

/** Work on OKRs in numbers, charts and one list per engineer. */
export function renderDashboard(state, view, today) {
  const semesterId = byId(state.semesters, view.semesterId)?.id, engineerId = byId(state.engineers, view.engineerId)?.id;
  const okrs = state.okrs.filter((o) => !semesterId || o.semesterId === semesterId);
  const projects = state.items.filter((i) => okrs.some((o) => o.id === i.okrId) && (!engineerId || i.engineerId === engineerId));
  const status = (i) => statusOf(i, today), away = (i) => awayRanges(state, i.engineerId);
  const alert = (i) => [condition(i, today, away(i))].find((c) => ALERTS.includes(c));
  const count = (key, list = projects) => list.filter((i) => status(i) === key || alert(i) === key).length;
  const dim = (key) => (STATUSES.includes(view.filter) && view.filter !== key ? 'dim' : '');

  const toggle = (key, mark = '') => `<button class="btn" data-act="dashFilter" data-v="${key}" aria-pressed="${view.filter === key}">${mark}${key} <b>${count(key)}</b></button>`;
  const groups = state.engineers.map((e) => ({ name: esc(e.name), id: e.id, mine: projects.filter((i) => i.engineerId === e.id) })).filter((g) => g.mine.length);
  const most = Math.max(...groups.map((g) => g.mine.length));

  const bar = ({ name, id, mine }) => `<li><span>${name}</span><div class="stack" style="width:${mine.length / most * 100}%">${STATUSES
    .map((s, n) => [s, n, count(s, mine)]).filter(([, , total]) => total)
    .map(([s, n, total]) => `<button id="bar-${id}-${n}" class="${statusClass(s)}${ink(s)} ${dim(s)}" style="flex:${total}" data-act="dashSlice" data-v="${s}" aria-pressed="${view.filter === s}" title="${name}, ${s}: ${total} project" aria-label="${name}, ${s}: ${total} project">${total}</button>`).join('')}</div></li>`;

  function row(i) {
    const value = progress(i), hold = openHold(i), running = !i.doneOn && !isDeprio(i) && i.start <= today;
    return `<tr><td><button class="link" data-act="detail" data-v="${i.id}">${esc(itemLabel(state, i))}</button></td>
      <td>${PRIORITIES[i.priority]}</td>
      <td>${statusMark(status(i))}${hold ? `<small>${esc(hold.reason)}, sejak ${fmt(hold.from)}</small>` : ''}</td>
      <td>${value === null ? 'Belum ada checklist' : `${value}%${meter(value, running ? usedPercent(i, today, away(i)) : undefined)}`}</td>
      <td>${i.doneOn ? `Selesai ${fmt(i.doneOn)}` : fmt(i.currentEnd)}</td>
      <td>${alert(i) ? `<span class="${TONE[alert(i)]}">${alert(i)}</span>` : isDeprio(i) ? '<span class="muted">Tidak dihitung</span>' : ''}</td></tr>`;
  }

  function group({ name, mine }) {
    const shown = mine.filter((i) => !view.filter || status(i) === view.filter || alert(i) === view.filter), { percent } = okrProgress(mine);
    if (!shown.length) return '';
    return `<tbody><tr class="g"><th scope="rowgroup" colspan="3">${name}<small>${mine.length} project${view.filter ? `, ${shown.length} ditampilkan` : ''}</small></th>
      <td>${percent === null ? '' : `<b>${percent}%</b>${meter(percent)}`}</td><td></td><td></td></tr>${byPriority(shown).map(row).join('')}</tbody>`;
  }

  const all = okrProgress(projects), free = engineerId ? 0 : okrs.filter((o) => !projectsOf(state, o).length).length;
  const late = count('Meleset'), behind = count('Tertinggal');
  const alerts = [late && `${late} project meleset`, behind && `${behind} tertinggal`].filter(Boolean).join(', ') || 'Tidak ada yang tertinggal';
  const headline = projects.length
    ? `Progress ${all.percent === null ? 'belum bisa dihitung' : `${all.percent}%`}. ${alerts}.`
    : state.items.some((i) => i.okrId) ? 'Belum ada project di pilihan ini.' : 'Belum ada project OKR.';
  const notes = [
    all.total && `${all.done} dari ${all.total} langkah checklist selesai.`,
    all.uncounted && `${all.uncounted} project tanpa checklist belum terhitung.`,
    count('Deprio') && `${count('Deprio')} project deprio tidak dihitung.`,
    free && `${free} OKR belum punya project.`,
  ].filter(Boolean).join(' ');
  const tables = groups.map(group).join('');

  return `<div class="dash"><h1>${headline}</h1>
    <div class="viewbar"><label class="f">Semester<select id="dashSemester"><option value="">Semua semester</option>${opts(state.semesters.map((s) => [s.id, s.name]), semesterId)}</select></label>
      <label class="f">Engineer<select id="dashEngineer"><option value="">Semua</option>${opts(state.engineers.map((e) => [e.id, e.name]), engineerId)}</select></label></div>
    ${projects.length ? `<div class="charts"><section><h2>Project menurut status</h2><div class="pie">${ring(STATUSES.map((s) => [s, count(s)]).filter(([, n]) => n), projects.length, dim)}
        <div class="counts">${STATUSES.map((s) => toggle(s, `<i class="${statusClass(s)}"></i>`)).join('')}</div></div></section>
      <section class="perhead"><h2>Project per engineer</h2><ul>${groups.map(bar).join('')}</ul></section></div>
    <div class="attention"><span class="muted">Perlu perhatian:</span>${ALERTS.map((a) => toggle(a)).join('')}${view.filter ? '<button class="link" data-act="dashFilter">Tampilkan semua</button>' : ''}</div>` : ''}
    ${notes ? `<p class="muted footnote">${notes}</p>` : ''}
    ${tables ? `<div class="report" tabindex="0" role="region" aria-label="Project per engineer"><table><thead><tr><th>Project</th><th>Priority</th><th>Status</th><th>Progress</th><th>Target</th><th>Kondisi</th></tr></thead>${tables}</table></div>
      <p class="muted footnote">Garis tegak menandai waktu terpakai. Tertinggal berarti waktu terpakai jauh di atas progress. Meleset berarti targetnya lewat atau sudah mundur dari rencana awal.</p>`
    : `<p class="muted footnote">${projects.length ? 'Tidak ada project dengan pilihan ini.' : 'Tambah project dari halaman OKR.'}</p>`}</div>`;
}
