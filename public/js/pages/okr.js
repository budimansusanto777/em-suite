import {
  actualDays, awayRanges, byPriority, condition, exceedsSemester, LAG_POINTS, okrCondition, okrProgress, PRIORITIES, progress, usedPercent,
} from '../../../shared/calc.js';
import { byId, esc, fmt, meter, okrName, opts, projectsOf, resultText, semesterOf } from '../ui.js';

export const defaultSemester = (state, today) => state.semesters.find((s) => s.start <= today && today <= s.end)?.id ?? null;

const TONE = { Meleset: 'late', Tertinggal: 'warn', Deprio: 'muted' };
const tag = (text) => `<span class="${TONE[text] ?? ''}">${text}</span>`;
const endOf = (item) => item.doneOn ?? item.currentEnd;

export function renderOkr(state, view, today) {
  const away = (item) => awayRanges(state, item.engineerId);
  const conditionOf = (okr) => okrCondition(projectsOf(state, okr).map((i) => condition(i, today, away(i))));
  const semesterId = byId(state.semesters, view.semesterId)?.id;
  const okrs = state.okrs.filter((o) => !semesterId || o.semesterId === semesterId);
  const canAdd = state.engineers.some((e) => e.active);

  function project(i) {
    const value = progress(i), used = usedPercent(i, today, away(i)), days = actualDays(i, today, away(i));
    return `<tr><td><button class="link" data-act="detail" data-v="${i.id}">${esc(i.title)}</button>${resultText(i)}</td><td>${PRIORITIES[i.priority]}</td><td>${esc(byId(state.engineers, i.engineerId).name)}</td>
      <td>${value === null ? 'Belum ada checklist' : `${value}%${meter(value, used)}`}</td>
      <td>${i.start > today ? 'Belum mulai' : `${used}%<small>${days} dari ${i.estimate} hari</small>`}</td>
      <td>${fmt(endOf(i))}${exceedsSemester(i, semesterOf(state, i)) ? '<small class="late">lewat akhir semester</small>' : ''}</td><td>${tag(condition(i, today, away(i)))}</td></tr>`;
  }

  function group(okr) {
    const projects = projectsOf(state, okr), { percent, uncounted } = okrProgress(projects);
    const last = projects.map(endOf).sort().at(-1);
    const value = percent === null ? (projects.length ? 'Belum ada checklist' : '') : `<b>${percent}%</b>${meter(percent)}`;
    return `<tbody><tr class="g"><th scope="rowgroup" colspan="3">${esc(okrName(okr))}<br>${canAdd ? `<button class="link" data-act="addProject" data-v="${okr.id}">Tambah project</button>` : ''}<button class="link" data-act="editOkr" data-v="${okr.id}">Ubah OKR</button></th>
      <td>${value}${percent !== null && uncounted ? `<small>${uncounted} project tanpa checklist, belum dihitung</small>` : ''}</td><td></td><td>${last ? fmt(last) : ''}</td><td>${tag(conditionOf(okr))}</td></tr>
      ${byPriority(projects).map(project).join('')}</tbody>`;
  }

  const say = ['Meleset', 'Tertinggal', 'Belum dijadwalkan']
    .map((c) => [okrs.filter((o) => conditionOf(o) === c).length, c.toLowerCase()])
    .filter(([n]) => n).map(([n, text]) => `${n} OKR ${text}.`).join(' ');
  const empty = semesterId && state.okrs.length ? 'Belum ada OKR di semester ini.' : 'Belum ada OKR.';

  return `<div class="top"><h1>${okrs.length ? say || 'Semua OKR sesuai rencana.' : empty}</h1><div class="actions"><button class="btn main" data-act="addOkr">Tambah OKR</button></div></div>
    <div class="viewbar"><label class="f">Semester<select id="okrSemester"><option value="">Semua semester</option>${opts(state.semesters.map((s) => [s.id, s.name]), semesterId)}</select></label>
      <button class="btn" data-act="semesters">Kelola semester</button></div>
    ${okrs.length ? `<div class="report" tabindex="0" role="region" aria-label="Progress OKR"><table><thead><tr><th>OKR dan project</th><th>Priority</th><th>Engineer</th><th>Progress</th><th>Waktu terpakai</th><th>Target</th><th>Kondisi</th></tr></thead>${okrs.map(group).join('')}</table></div>
      <p class="muted footnote">Progress dihitung dari checklist, tanpa project deprio. Garis tegak menandai waktu terpakai. Tertinggal berarti waktu terpakai minimal ${LAG_POINTS} poin di atas progress. Kondisi OKR mengikuti project yang paling bermasalah.</p>`
    : `<p class="muted">Tambah OKR${state.okrs.length ? ' atau pilih semester lain' : ' untuk mulai'}.</p>`}`;
}
