import {
  actualDays, awayRanges, byPriority, condition, exceedsSemester, LAG_POINTS, okrCondition, okrProgress, openHold, PRIORITIES, progress, usedPercent,
} from '../../../shared/calc.js';
import { legend, ruler, spanOf, staticBar, track } from '../axis.js';
import { byId, conditionText, esc, fmt, headline, okrName, opts, plural, projectsOf, resultText, semesterOf } from '../ui.js';

export const defaultSemester = (state, today) => state.semesters.find((s) => s.start <= today && today <= s.end)?.id ?? null;

const endOf = (item) => item.doneOn ?? item.currentEnd;
/** By priority, with finished work last. */
const inOrder = (items) => byPriority(items).toSorted((a, b) => Boolean(a.doneOn) - Boolean(b.doneOn));

export function renderOkr(state, view, today) {
  const away = (item) => awayRanges(state, item.engineerId);
  const conditionOf = (okr) => okrCondition(projectsOf(state, okr).map((i) => condition(i, today, away(i))));
  const semesterId = byId(state.semesters, view.semesterId)?.id;
  const okrs = state.okrs.filter((o) => !semesterId || o.semesterId === semesterId);
  const canAdd = state.engineers.some((e) => e.active);
  const ax = spanOf(okrs.flatMap((o) => projectsOf(state, o)), today);

  function project(i) {
    const value = progress(i), hold = openHold(i), used = `<small>Time ${usedPercent(i, today, away(i))}%</small><small>${actualDays(i, today, away(i))} of ${plural(i.estimate, 'day')}</small>`;
    return `<div class="row project${i.doneOn ? ' old' : ''}"><div><button class="link name" data-act="detail" data-v="${i.id}">${esc(i.title)}</button>
        <small class="muted">${esc(byId(state.engineers, i.engineerId).name)}, ${PRIORITIES[i.priority]}. ${fmt(i.start)} to ${fmt(endOf(i))}</small>${exceedsSemester(i, semesterOf(state, i)) ? '<small class="late">past the semester end</small>' : ''}${resultText(i)}</div>
      ${track(ax, staticBar(state, i, ax))}
      <div class="num"><span class="hide">Progress </span>${value === null ? '<small>No checklist</small>' : `${value}%`}${i.start > today ? '' : used}</div>
      <div class="state">${conditionText(condition(i, today, away(i)))}${hold?.kind === 'blocked' ? '<small class="muted">Blocked</small>' : ''}</div></div>`;
  }

  function group(okr) {
    const projects = projectsOf(state, okr), { percent, uncounted } = okrProgress(projects), last = projects.map(endOf).sort().at(-1);
    return `<section><div class="row head"><div><h2>${esc(okrName(okr))}</h2><div class="acts">${canAdd ? `<button class="link" data-act="addProject" data-v="${okr.id}" aria-label="Add project to ${esc(okr.code)}">Add project</button>` : ''}<button class="link" data-act="editOkr" data-v="${okr.id}" aria-label="Edit ${esc(okr.code)}">Edit OKR</button></div></div>
      ${track(ax, '')}
      <div class="num">${percent === null ? '' : `<span class="hide">Progress </span><b>${percent}%</b>`}${percent !== null && uncounted ? `<small>${plural(uncounted, 'project')} without a checklist, not counted</small>` : ''}</div>
      <div class="state">${conditionText(conditionOf(okr))}${last ? `<small class="muted">Until ${fmt(last)}</small>` : ''}</div></div>${inOrder(projects).map(project).join('')}</section>`;
  }

  const counts = [['Slipped', 'slipped'], ['Behind', 'behind'], ['Not scheduled', 'not scheduled']]
    .map(([c, text]) => [okrs.filter((o) => conditionOf(o) === c).length, text]).filter(([n]) => n);
  const title = okrs.length ? headline(counts.map(([n, text], at) => (at ? `${n} ${text}` : `${plural(n, 'OKR')} ${text}`)), 'All OKRs on track')
    : semesterId && state.okrs.length ? 'No OKRs in this semester' : 'No OKRs yet';

  return `<div class="top"><h1>${title}</h1><div class="tools">
      <label class="f">Semester<select id="okrSemester"><option value="">All semesters</option>${opts(state.semesters.map((s) => [s.id, s.name]), semesterId)}</select></label>
      <button class="btn" data-act="semesters">Manage semesters</button><button class="btn main" data-act="addOkr">Add OKR</button></div></div>
    ${okrs.length ? `<div class="board okr"><div class="row ruler"><div>OKRs and projects</div>${ruler(ax)}<div class="num">Progress</div><div class="state">Condition</div></div>${okrs.map(group).join('')}</div>
      ${legend(state.types.filter((t) => t.builtin))}
      <p class="hint">Progress counts checklist steps and leaves out deprio projects. Behind means time used is at least ${LAG_POINTS} points ahead of progress. An OKR takes the condition of its worst project.</p>`
    : `<p class="muted">Add an OKR${state.okrs.length ? ' or choose another semester' : ' to start'}</p>`}`;
}
