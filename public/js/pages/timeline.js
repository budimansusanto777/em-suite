import { awayRanges, condition, isAway, isDeprio } from '../../../shared/calc.js';
import { addDays, diffDays, mondayOf } from '../../../shared/dates.js';
import { axis, lanes, legend, ruler } from '../axis.js';
import { byId, esc, fmt, headline, noEngineers, okrName, openMeeting, opts, projectsOf } from '../ui.js';

const WEEKS = 8, NAME_WIDTH = 168;
const max = (a, b) => (a > b ? a : b);
const min = (a, b) => (a < b ? a : b);

/** A chosen semester wins over `view.weeks`. A short range starts closer to today. */
export function timelineRange(view, state, today) {
  const semester = byId(state.semesters, view.semesterId), weeks = view.weeks ?? WEEKS;
  if (!semester) return { start: addDays(mondayOf(today), weeks < WEEKS ? -7 : -14), days: weeks * 7 };
  const start = mondayOf(semester.start);
  return { start, days: Math.ceil((diffDays(start, semester.end) + 1) / 7) * 7 };
}

function isIdle(state, engineer, today) {
  const monday = addDays(mondayOf(today), 7), friday = addDays(monday, 4);
  return !state.items.some((i) => i.engineerId === engineer.id && !i.doneOn && !isDeprio(i) && i.start <= friday && i.currentEnd >= monday);
}

function title(state, engineers, today) {
  const work = state.items.filter((i) => engineers.some((e) => e.id === i.engineerId) && !isAway(state, i));
  const count = (c) => work.filter((i) => condition(i, today, awayRanges(state, i.engineerId)) === c).length;
  const late = count('Meleset'), behind = count('Tertinggal');
  return headline([late && `${late} pekerjaan meleset`, behind && `${behind} ${late ? '' : 'pekerjaan '}tertinggal`],
    work.length ? 'Semua pekerjaan sesuai rencana' : 'Belum ada pekerjaan terjadwal');
}

function unplanned(state) {
  const free = state.okrs.filter((o) => !projectsOf(state, o).length);
  if (!free.length) return `<p class="muted">${state.okrs.length ? 'Semua OKR sudah punya project' : 'Belum ada OKR. Tambah dari halaman OKR'}</p>`;
  return `<ul class="list">${free.map((o) => {
    const s = byId(state.semesters, o.semesterId);
    return `<li><span>${esc(okrName(o))}<br><small class="muted">${s ? `${esc(s.name)}, sampai ${fmt(s.end)}` : 'Semester belum dipetakan'}</small></span><button class="link" data-act="addProject" data-v="${o.id}" aria-label="Tambah project ke ${esc(o.code)}">Tambah project</button></li>`;
  }).join('')}</ul>`;
}

export function renderTimeline(state, view, today) {
  const engineers = state.engineers.filter((e) => e.active);
  if (!engineers.length) return noEngineers(state);

  const { start, days } = timelineRange(view, state, today), semester = byId(state.semesters, view.semesterId);
  const ax = axis(start, days, today, semester ? 9 : days < WEEKS * 7 ? 34 : 17);
  const inView = state.semesters.filter((s) => s.start <= ax.end && s.end >= start);
  const bands = inView.map((s) => {
    const from = max(s.start, start);
    return `<span class="sem" style="left:${ax.left(from)}%;width:${ax.width(diffDays(from, min(s.end, ax.end)) + 1)}%"><span>${esc(s.name)}</span></span>`;
  }).join('');
  const lines = inView.filter((s) => s.start > start).map((s) => `<span class="semline" style="left:${ax.left(s.start)}%"></span>`).join('');

  const row = (e) => `<div class="row"><div class="who"><button class="link name" data-act="meet" data-v="${e.id}">${esc(e.name)}</button>
      <small class="muted">1 on 1 ${fmt(openMeeting(state, e.id).date)}</small>${isIdle(state, e, today) ? '<small>Kosong minggu depan</small>' : ''}</div>
      ${lanes(state, state.items.filter((i) => i.engineerId === e.id), ax, { attrs: `data-eng="${e.id}"`, under: lines })}</div>`;
  const ranges = [['w4', '4 minggu'], ['w8', '8 minggu'], ...state.semesters.map((s) => [s.id, s.name])];

  return `<div class="top"><h1>${title(state, engineers, today)}</h1><div class="tools">
      <label class="f">Rentang<select id="timelineRange">${opts(ranges, semester?.id ?? `w${view.weeks ?? WEEKS}`)}</select></label>
      <details class="menu"><summary class="btn">Kelola</summary><ul>
        <li><button class="link" data-act="engineers">Engineer</button></li><li><button class="link" data-act="semesters">Semester</button></li><li><button class="link" data-act="types">Jenis jadwal</button></li></ul></details>
      <button class="btn main" data-act="addItem">Tambah jadwal</button></div></div>
    <div class="board time scroll" tabindex="0" role="region" aria-label="Timeline per engineer"><div class="inner" style="--min:${NAME_WIDTH + days * ax.dayWidth}px">
      <div class="row ruler"><div class="who"></div>${ruler(ax, bands)}</div>${engineers.map(row).join('')}</div></div>
    ${legend(state.types)}<p class="hint">Klik tanggal kosong untuk menambah jadwal, atau tarik untuk memilih rentang</p>
    <section class="sec"><h2>OKR belum dijadwalkan</h2>${unplanned(state)}</section>`;
}
