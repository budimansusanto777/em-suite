import { awayRanges, byPriority, condition, isDeprio, okrProgress, openHold, PRIORITIES, progress, STATUSES, statusOf, usedPercent } from '../../../shared/calc.js';
import { legend, ruler, spanOf, staticBar, track } from '../axis.js';
import { ALERTS, byId, conditionText, esc, fmt, headline, itemLabel, opts, projectsOf, statusClass, statusMark, statusText, stepCount } from '../ui.js';

/** Work on OKRs: what needs attention first, then the numbers, then every project. */
export function renderDashboard(state, view, today) {
  const semesterId = byId(state.semesters, view.semesterId)?.id, engineerId = byId(state.engineers, view.engineerId)?.id;
  const okrs = state.okrs.filter((o) => !semesterId || o.semesterId === semesterId);
  const projects = state.items.filter((i) => okrs.some((o) => o.id === i.okrId) && (!engineerId || i.engineerId === engineerId));
  const status = (i) => statusOf(i, today), used = (i) => usedPercent(i, today, awayRanges(state, i.engineerId));
  const alert = (i) => ALERTS.find((c) => c === condition(i, today, awayRanges(state, i.engineerId)));
  const withStatus = (key, list = projects) => list.filter((i) => status(i) === key).length;
  const nameOf = (i) => esc(byId(state.engineers, i.engineerId).name);
  const link = (i) => `<button class="link name" data-act="detail" data-v="${i.id}">${esc(itemLabel(state, i))}</button>`;
  const percent = (i) => (progress(i) === null ? 'belum ada checklist' : `progress ${progress(i)}%`);

  const urgent = projects.filter(alert).sort((a, b) => ALERTS.indexOf(alert(a)) - ALERTS.indexOf(alert(b)) || a.currentEnd.localeCompare(b.currentEnd));
  const ax = spanOf(urgent, today);

  /** The stored reasons behind a late or lagging project. */
  function reasons(i) {
    const moved = alert(i) === 'Meleset' && i.history.filter((h) => !h.cancelled).at(-1), hold = openHold(i);
    return [
      alert(i) === 'Tertinggal' && `Baru ${stepCount(i)} langkah selesai, waktu terpakai ${used(i)}%`,
      moved && moved.reason, hold && `Blocked sejak ${fmt(hold.from)}: ${hold.reason}`,
    ].filter(Boolean).map((text) => `<p>${esc(text)}</p>`).join('');
  }

  const attention = (i) => `<div class="row"><div><h2>${link(i)}</h2><p>${statusText(state, i, today)}</p>${reasons(i)}<small class="muted">${nameOf(i)}, target ${fmt(i.currentEnd)}, ${percent(i)}</small></div>
    ${track(ax, staticBar(state, i, ax))}<div class="state">${conditionText(alert(i))}</div></div>`;

  const stack = (list, extra, width) => `<div class="stack${extra}" style="width:${width}%" aria-hidden="true">${STATUSES.filter((s) => withStatus(s, list)).map((s) => `<i class="${statusClass(s)}" style="flex:${withStatus(s, list)}"></i>`).join('')}</div>`;
  const groups = state.engineers.map((e) => ({ name: esc(e.name), mine: projects.filter((i) => i.engineerId === e.id) })).filter((g) => g.mine.length);
  const most = Math.max(...groups.map((g) => g.mine.length));
  const person = ({ name, mine }) => `<li><span>${name}<small class="muted">${STATUSES.filter((s) => withStatus(s, mine)).map((s) => `${withStatus(s, mine)} ${s}`).join(', ')}</small></span>${stack(mine, ' thin', mine.length / most * 100)}</li>`;

  function row(i) {
    const hold = openHold(i), running = !i.doneOn && !isDeprio(i) && i.start <= today;
    return `<tr><td>${link(i)}</td><td>${PRIORITIES[i.priority]}</td>
      <td>${statusMark(status(i))}${hold ? `<small>${esc(hold.reason)}, sejak ${fmt(hold.from)}</small>` : ''}</td>
      <td class="num">${progress(i) === null ? '<small>Belum ada checklist</small>' : `${progress(i)}%`}${running ? `<small>Waktu ${used(i)}%</small>` : ''}</td>
      <td>${i.doneOn ? `Selesai ${fmt(i.doneOn)}` : fmt(i.currentEnd)}</td>
      <td>${alert(i) ? conditionText(alert(i)) : isDeprio(i) ? '<span class="muted">Tidak dihitung</span>' : ''}</td></tr>`;
  }

  function group({ name, mine }) {
    const shown = mine.filter((i) => !view.filter || status(i) === view.filter), all = okrProgress(mine).percent;
    if (!shown.length) return '';
    return `<tbody><tr><th scope="rowgroup" colspan="3">${name}<small>${mine.length} project${view.filter ? `, ${shown.length} ditampilkan` : ''}</small></th>
      <td class="num">${all === null ? '' : `<b>${all}%</b>`}</td><td></td><td></td></tr>${byPriority(shown).map(row).join('')}</tbody>`;
  }

  const all = okrProgress(projects), free = engineerId ? 0 : okrs.filter((o) => !projectsOf(state, o).length).length;
  const late = urgent.filter((i) => alert(i) === 'Meleset').length, behind = urgent.length - late;
  const title = projects.length
    ? headline([`Progress ${all.percent === null ? 'belum bisa dihitung' : `${all.percent}%`}`, late && `${late} project meleset`, behind && `${behind} ${late ? '' : 'project '}tertinggal`, !urgent.length && 'tidak ada yang tertinggal'])
    : state.items.some((i) => i.okrId) ? 'Belum ada project di pilihan ini' : 'Belum ada project OKR';
  const notes = [
    all.total && `${all.done} dari ${all.total} langkah checklist selesai.`,
    all.uncounted && `${all.uncounted} project tanpa checklist belum terhitung.`,
    withStatus('Deprio') && `${withStatus('Deprio')} project deprio tidak dihitung.`,
    free && `${free} OKR belum punya project.`,
  ].filter(Boolean).join(' ');
  const tables = groups.map(group).join('');

  return `<div class="top"><h1>${title}</h1><div class="tools"><label class="f">Semester<select id="dashSemester"><option value="">Semua semester</option>${opts(state.semesters.map((s) => [s.id, s.name]), semesterId)}</select></label>
      <label class="f">Engineer<select id="dashEngineer"><option value="">Semua engineer</option>${opts(state.engineers.map((e) => [e.id, e.name]), engineerId)}</select></label></div></div>
    ${urgent.length ? `<div class="board alert"><div class="row ruler"><div>Perlu perhatian</div>${ruler(ax)}<div></div></div>${urgent.map(attention).join('')}</div>${legend(state.types.filter((t) => t.builtin))}` : ''}
    ${projects.length ? `<div class="split"><section><h2>${projects.length} project menurut status</h2>${stack(projects, '', 100)}
        <div class="filters" role="group" aria-label="Saring daftar menurut status">${STATUSES.map((s) => `<button class="btn" data-act="dashFilter" data-v="${s}" aria-pressed="${view.filter === s}">${statusMark(s)}<b class="num">${withStatus(s)}</b></button>`).join('')}</div>
        ${notes ? `<p class="hint">${notes}</p>` : ''}</section>
      <section><h2>Project per engineer</h2><ul class="heads">${groups.map(person).join('')}</ul></section></div>
    ${tables ? `<div class="wide" tabindex="0" role="region" aria-label="Project per engineer"><table><thead><tr><th>${view.filter ? `Project ${view.filter.toLowerCase()}` : 'Semua project'}</th><th>Priority</th><th>Status</th><th class="num">Progress</th><th>Target</th><th>Kondisi</th></tr></thead>${tables}</table></div>
      <p class="hint">Tertinggal berarti waktu terpakai jauh di atas progress. Meleset berarti targetnya lewat atau sudah mundur dari rencana awal.</p>`
      : '<p class="muted">Tidak ada project dengan status ini</p>'}`
    : `${notes ? `<p class="muted">${notes}</p>` : ''}<p class="muted">Tambah project dari halaman OKR</p>`}`;
}
