import { awayRanges, condition, isAway, isDeprio, itemLabel, openHold, shift } from '../../../shared/calc.js';
import { addDays, addWeekdays, diffDays, mondayOf } from '../../../shared/dates.js';
import { byId, esc, fmt, noEngineers, okrName, openMeeting, opts, projectsOf } from '../ui.js';

const WEEKS = 8;
const monthName = new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' });
const max = (a, b) => (a > b ? a : b);
const min = (a, b) => (a < b ? a : b);

export function timelineRange(view, state, today) {
  const semester = byId(state.semesters, view.semesterId);
  if (!semester) return { start: addDays(mondayOf(today), -14), days: WEEKS * 7 };
  const start = mondayOf(semester.start);
  return { start, days: Math.ceil((diffDays(start, semester.end) + 1) / 7) * 7 };
}

function isIdle(state, engineer, today) {
  const monday = addDays(mondayOf(today), 7), friday = addDays(monday, 4);
  return !state.items.some((i) => i.engineerId === engineer.id && !i.doneOn && !isDeprio(i) && i.start <= friday && i.currentEnd >= monday);
}

function summary(state, engineers, today) {
  const work = state.items.filter((i) => engineers.some((e) => e.id === i.engineerId) && !isAway(state, i));
  const count = (c) => work.filter((i) => condition(i, today, awayRanges(state, i.engineerId)) === c).length;
  const late = count('Meleset'), behind = count('Tertinggal');
  const free = state.okrs.filter((o) => !projectsOf(state, o).length).length;
  const idle = engineers.filter((e) => isIdle(state, e, today)).map((e) => e.name);
  return [
    late && `${late} pekerjaan meleset`,
    behind && `${behind} tertinggal`,
    !late && !behind && (work.length ? 'Semua pekerjaan sesuai rencana' : 'Belum ada pekerjaan terjadwal'),
    free && `${free} OKR belum dijadwalkan`,
    idle.length && `${idle.join(', ')} kosong minggu depan`,
  ].filter(Boolean).map((s) => `${s}.`).join(' ');
}

const visibleEnd = (item, today) => item.doneOn ?? (isDeprio(item) ? item.currentEnd : max(item.currentEnd, today));
const note = (item) => (item.doneOn ? ' (selesai)' : openHold(item) ? ` (${openHold(item).kind})` : '');

export function renderTimeline(state, view, today) {
  const engineers = state.engineers.filter((e) => e.active);
  if (!engineers.length) return noEngineers(state);

  const { start, days } = timelineRange(view, state, today);
  const semester = byId(state.semesters, view.semesterId), end = addDays(start, days - 1);
  const dayWidth = semester ? 9 : 17, seesToday = today >= start && today <= end;
  const left = (date) => diffDays(start, date) / days * 100;
  const width = (from, to) => (diffDays(from, to) + 1) / days * 100;
  const aria = (i, to) => `aria-label="${esc(itemLabel(state, i))}${note(i)}, ${fmt(i.start)} sampai ${fmt(to)}"`;
  const color = (i) => esc(byId(state.types, i.typeId).color);

  const block = (i) => `<button class="item away" data-act="detail" data-v="${i.id}" ${aria(i, i.currentEnd)}
    style="--c:${color(i)};left:${left(max(i.start, start))}%;width:${width(max(i.start, start), min(i.currentEnd, end))}%"><span>${esc(itemLabel(state, i))}</span></button>`;

  function bar(i, lane) {
    const from = max(i.start, start), to = visibleEnd(i, today), total = diffDays(from, to) + 1;
    const upTo = (date) => Math.max(0, Math.min(diffDays(from, date) + 1, total));
    const planned = upTo(i.plannedEnd), leave = Math.max(planned, upTo(addWeekdays(i.plannedEnd, isDeprio(i) ? total : shift(i).leave + shift(i).held)));
    const part = (n, attrs) => (n > 0 ? `<i ${attrs}width:${n / total * 100}%"></i>` : '');
    return `<button class="item${i.doneOn ? ' done' : isDeprio(i) ? ' paused' : ''}" data-act="detail" data-v="${i.id}" ${aria(i, i.doneOn ?? i.currentEnd)}
      style="left:${left(from)}%;width:${total / days * 100}%;top:${10 + lane * 50}px">
      <span>${esc(itemLabel(state, i))}${note(i)}</span>
      <b>${part(planned, `style="background:${isDeprio(i) ? 'var(--st-deprio)' : color(i)};`)}${part(leave - planned, 'class="f-leave" style="')}${part(total - leave, 'class="f-late" style="')}</b></button>`;
  }

  function row(e) {
    const shown = state.items.filter((i) => i.engineerId === e.id && i.start <= end);
    const blocks = shown.filter((i) => isAway(state, i) && i.currentEnd >= start);
    const lanes = [];
    const bars = shown.filter((i) => !isAway(state, i) && visibleEnd(i, today) >= start).map((i) => {
      const from = diffDays(start, max(i.start, start));
      const labelEnd = from + (itemLabel(state, i).length + note(i).length) * 7.1 / dayWidth + 1;
      let lane = lanes.findIndex((free) => free <= from);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = Math.max(diffDays(start, visibleEnd(i, today)) + 1, labelEnd);
      return bar(i, lane);
    }).join('');
    return `<div class="row"><div class="who"><button class="link" data-act="meet" data-v="${e.id}">${esc(e.name)}</button>
      <small class="muted">1 on 1: ${fmt(openMeeting(state, e.id).date)}</small>${isIdle(state, e, today) ? '<small>Kosong minggu depan</small>' : ''}</div>
      <div class="track" data-eng="${e.id}" style="min-height:${Math.max(84, lanes.length * 50 + (blocks.length ? 38 : 16))}px">${lines}${seesToday ? `<div class="today" style="left:${left(today)}%"></div>` : ''}${blocks.map(block).join('')}${bars}</div></div>`;
  }

  const inView = state.semesters.filter((s) => s.start <= end && s.end >= start);
  const bands = inView.map((s) => `<div class="sem" style="left:${left(max(s.start, start))}%;width:${width(max(s.start, start), min(s.end, end))}%"><span>${esc(s.name)}</span></div>`).join('');
  const lines = inView.filter((s) => s.start > start).map((s) => `<div class="semline" style="left:${left(s.start)}%"></div>`).join('');
  const marks = Array.from({ length: days }, (_, n) => addDays(start, n)).filter((day, n) => (semester ? day.endsWith('-01') : n % 7 === 0))
    .filter((day) => { // Leave room for the "Hari ini" label.
      const gap = diffDays(today, day) * dayWidth;
      return !seesToday || gap <= -58 || gap >= 72;
    })
    .map((day) => `<span class="week" style="left:${left(day)}%">${semester ? monthName.format(new Date(`${day}T00:00:00Z`)) : fmt(day)}</span>`).join('');
  const free = state.okrs.filter((o) => !projectsOf(state, o).length);

  return `<div class="top"><h1>${esc(summary(state, engineers, today))}</h1>
    <div class="actions"><button class="btn" data-act="types">Kelola jenis</button><button class="btn" data-act="engineers">Kelola engineer</button><button class="btn main" data-act="addItem">Tambah jadwal</button></div></div>
    <div class="viewbar"><label class="f">Rentang timeline<select id="timelineSemester"><option value="">8 minggu sekitar hari ini</option>${opts(state.semesters.map((s) => [s.id, s.name]), view.semesterId)}</select></label>
      <button class="btn" data-act="semesters">Kelola semester</button></div>
    <div class="legend">${state.types.map((t) => `<span><i style="background:${esc(t.color)}"></i>${esc(t.name)}</span>`).join('')}<span><i class="f-late"></i>Lewat dari rencana awal</span><span><i class="f-leave"></i>Mundur karena cuti atau deprio</span><span>Klik tanggal kosong untuk menambah jadwal, atau tarik untuk memilih rentang.</span></div>
    <div class="scroll" tabindex="0" role="region" aria-label="Timeline per engineer"><div class="gantt" style="--days:${days};min-width:${170 + days * dayWidth}px">
      <div class="row head"><div class="who"></div><div class="track">${bands}${marks}${seesToday ? `<span class="todaylab" style="left:${left(today)}%">Hari ini</span>` : ''}</div></div>${engineers.map(row).join('')}</div></div>
    <section class="backlog"><h2>OKR belum dijadwalkan</h2>${free.length ? `<ul class="list">${free.map((o) => {
      const s = byId(state.semesters, o.semesterId);
      return `<li><span>${esc(okrName(o))}<br><small class="muted">${s ? `${esc(s.name)}, sampai ${fmt(s.end)}` : 'Semester belum dipetakan'}</small></span><button class="btn" data-act="addProject" data-v="${o.id}">Tambah project</button></li>`;
    }).join('')}</ul>` : `<p class="muted">${state.okrs.length ? 'Semua OKR sudah punya project.' : 'Belum ada OKR. Tambah dari halaman OKR.'}</p>`}</section>`;
}
