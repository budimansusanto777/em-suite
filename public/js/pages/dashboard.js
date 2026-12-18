import { awayRanges, byPriority, condition, isDeprio, okrProgress, openHold, PRIORITIES, progress, STATUSES, statusOf, usedPercent } from '../../../shared/calc.js';
import { legend, ruler, spanOf, staticBar, track } from '../axis.js';
import { ALERTS, byId, conditionText, esc, fmt, headline, itemLabel, opts, plural, projectsOf, statusClass, statusMark, statusText, stepCount } from '../ui.js';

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
  const percent = (i) => (progress(i) === null ? 'no checklist' : `progress ${progress(i)}%`);

  const urgent = projects.filter(alert).sort((a, b) => ALERTS.indexOf(alert(a)) - ALERTS.indexOf(alert(b)) || a.currentEnd.localeCompare(b.currentEnd));
  const ax = spanOf(urgent, today);

  /** The stored reasons behind a late or lagging project. */
  function reasons(i) {
    const moved = alert(i) === 'Slipped' && i.history.filter((h) => !h.cancelled).at(-1), hold = openHold(i);
    return [
      alert(i) === 'Behind' && `Only ${stepCount(i)} steps done, time used ${used(i)}%`,
      moved && moved.reason, hold && `Blocked since ${fmt(hold.from)}: ${hold.reason}`,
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
      <td>${statusMark(status(i))}${hold ? `<small>${esc(hold.reason)}, since ${fmt(hold.from)}</small>` : ''}</td>
      <td class="num">${progress(i) === null ? '<small>No checklist</small>' : `${progress(i)}%`}${running ? `<small>Time ${used(i)}%</small>` : ''}</td>
      <td>${i.doneOn ? `Done ${fmt(i.doneOn)}` : fmt(i.currentEnd)}</td>
      <td>${alert(i) ? conditionText(alert(i)) : isDeprio(i) ? '<span class="muted">Not counted</span>' : ''}</td></tr>`;
  }

  function group({ name, mine }) {
    const shown = mine.filter((i) => !view.filter || status(i) === view.filter), all = okrProgress(mine).percent;
    if (!shown.length) return '';
    return `<tbody><tr><th scope="rowgroup" colspan="3">${name}<small>${plural(mine.length, 'project')}${view.filter ? `, ${shown.length} shown` : ''}</small></th>
      <td class="num">${all === null ? '' : `<b>${all}%</b>`}</td><td></td><td></td></tr>${byPriority(shown).map(row).join('')}</tbody>`;
  }

  const all = okrProgress(projects), free = engineerId ? 0 : okrs.filter((o) => !projectsOf(state, o).length).length;
  const late = urgent.filter((i) => alert(i) === 'Slipped').length, behind = urgent.length - late;
  const title = projects.length
    ? headline([`Progress ${all.percent === null ? 'cannot be counted yet' : `${all.percent}%`}`, late && `${plural(late, 'project')} slipped`, behind && `${late ? behind : plural(behind, 'project')} behind`, !urgent.length && 'nothing behind'])
    : state.items.some((i) => i.okrId) ? 'No projects in this selection' : 'No OKR projects yet';
  const notes = [
    all.total && `${all.done} of ${all.total} checklist steps done.`,
    all.uncounted && `${plural(all.uncounted, 'project')} without a checklist not counted yet.`,
    withStatus('Deprio') && `${plural(withStatus('Deprio'), 'deprio project')} not counted.`,
    free && `${plural(free, 'OKR')} without a project yet.`,
  ].filter(Boolean).join(' ');
  const tables = groups.map(group).join('');

  return `<div class="top"><h1>${title}</h1><div class="tools"><label class="f">Semester<select id="dashSemester"><option value="">All semesters</option>${opts(state.semesters.map((s) => [s.id, s.name]), semesterId)}</select></label>
      <label class="f">Engineer<select id="dashEngineer"><option value="">All engineers</option>${opts(state.engineers.map((e) => [e.id, e.name]), engineerId)}</select></label></div></div>
    ${urgent.length ? `<div class="board alert"><div class="row ruler"><div>Needs attention</div>${ruler(ax)}<div></div></div>${urgent.map(attention).join('')}</div>${legend(state.types.filter((t) => t.builtin))}` : ''}
    ${projects.length ? `<div class="split"><section><h2>${plural(projects.length, 'project')} by status</h2>${stack(projects, '', 100)}
        <div class="filters" role="group" aria-label="Filter the list by status">${STATUSES.map((s) => `<button class="btn" data-act="dashFilter" data-v="${s}" aria-pressed="${view.filter === s}">${statusMark(s)}<b class="num">${withStatus(s)}</b></button>`).join('')}</div>
        ${notes ? `<p class="hint">${notes}</p>` : ''}</section>
      <section><h2>Projects per engineer</h2><ul class="heads">${groups.map(person).join('')}</ul></section></div>
    ${tables ? `<div class="wide" tabindex="0" role="region" aria-label="Projects per engineer"><table><thead><tr><th>${view.filter ? `${view.filter} projects` : 'All projects'}</th><th>Priority</th><th>Status</th><th class="num">Progress</th><th>Target</th><th>Condition</th></tr></thead>${tables}</table></div>
      <p class="hint">Behind means time used is well ahead of progress. Slipped means the target has passed or moved back from the original plan.</p>`
      : '<p class="muted">No projects with this status</p>'}`
    : `${notes ? `<p class="muted">${notes}</p>` : ''}<p class="muted">Add projects from the OKR page</p>`}`;
}
