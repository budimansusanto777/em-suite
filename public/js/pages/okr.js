import {
  actualDays, awayRanges, byPriority, condition, exceedsSemester, LAG_POINTS, okrCondition, okrProgress, openHold, PRIORITIES, progress, usedPercent,
} from '../../../shared/calc.js';
import { legend, ruler, spanOf, staticBar, track } from '../axis.js';
import { byId, conditionText, esc, fmt, headline, okrName, opts, projectsOf, resultText, semesterOf } from '../ui.js';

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
    const value = progress(i), hold = openHold(i), used = `<small>Waktu ${usedPercent(i, today, away(i))}%</small><small>${actualDays(i, today, away(i))} dari ${i.estimate} hari</small>`;
    return `<div class="row project${i.doneOn ? ' old' : ''}"><div><button class="link name" data-act="detail" data-v="${i.id}">${esc(i.title)}</button>
        <small class="muted">${esc(byId(state.engineers, i.engineerId).name)}, ${PRIORITIES[i.priority]}. ${fmt(i.start)} sampai ${fmt(endOf(i))}</small>${exceedsSemester(i, semesterOf(state, i)) ? '<small class="late">lewat akhir semester</small>' : ''}${resultText(i)}</div>
      ${track(ax, staticBar(state, i, ax))}
      <div class="num"><span class="hide">Progress </span>${value === null ? '<small>Belum ada checklist</small>' : `${value}%`}${i.start > today ? '' : used}</div>
      <div class="state">${conditionText(condition(i, today, away(i)))}${hold?.kind === 'blocked' ? '<small class="muted">Blocked</small>' : ''}</div></div>`;
  }

  function group(okr) {
    const projects = projectsOf(state, okr), { percent, uncounted } = okrProgress(projects), last = projects.map(endOf).sort().at(-1);
    return `<section><div class="row head"><div><h2>${esc(okrName(okr))}</h2><div class="acts">${canAdd ? `<button class="link" data-act="addProject" data-v="${okr.id}" aria-label="Tambah project ke ${esc(okr.code)}">Tambah project</button>` : ''}<button class="link" data-act="editOkr" data-v="${okr.id}" aria-label="Ubah ${esc(okr.code)}">Ubah OKR</button></div></div>
      ${track(ax, '')}
      <div class="num">${percent === null ? '' : `<span class="hide">Progress </span><b>${percent}%</b>`}${percent !== null && uncounted ? `<small>${uncounted} project tanpa checklist, belum dihitung</small>` : ''}</div>
      <div class="state">${conditionText(conditionOf(okr))}${last ? `<small class="muted">Sampai ${fmt(last)}</small>` : ''}</div></div>${inOrder(projects).map(project).join('')}</section>`;
  }

  const counts = [['Meleset', 'meleset'], ['Tertinggal', 'tertinggal'], ['Belum dijadwalkan', 'belum dijadwalkan']]
    .map(([c, text]) => [okrs.filter((o) => conditionOf(o) === c).length, text]).filter(([n]) => n);
  const title = okrs.length ? headline(counts.map(([n, text], at) => `${n} ${at ? '' : 'OKR '}${text}`), 'Semua OKR sesuai rencana')
    : semesterId && state.okrs.length ? 'Belum ada OKR di semester ini' : 'Belum ada OKR';

  return `<div class="top"><h1>${title}</h1><div class="tools">
      <label class="f">Semester<select id="okrSemester"><option value="">Semua semester</option>${opts(state.semesters.map((s) => [s.id, s.name]), semesterId)}</select></label>
      <button class="btn" data-act="semesters">Kelola semester</button><button class="btn main" data-act="addOkr">Tambah OKR</button></div></div>
    ${okrs.length ? `<div class="board okr"><div class="row ruler"><div>OKR dan project</div>${ruler(ax)}<div class="num">Progress</div><div class="state">Kondisi</div></div>${okrs.map(group).join('')}</div>
      ${legend(state.types.filter((t) => t.builtin))}
      <p class="hint">Progress dihitung dari checklist, tanpa project deprio. Tertinggal berarti waktu terpakai minimal ${LAG_POINTS} poin di atas progress. Kondisi OKR mengikuti project yang paling bermasalah.</p>`
    : `<p class="muted">Tambah OKR${state.okrs.length ? ' atau pilih semester lain' : ' untuk mulai'}</p>`}`;
}
