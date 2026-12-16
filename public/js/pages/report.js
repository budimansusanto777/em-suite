import { actualDays, awayRanges, isAway, itemLabel, openHold, progress, statusOf } from '../../../shared/calc.js';
import { addDays, weekdaysAfter } from '../../../shared/dates.js';
import { byId, esc, fmt, opts, resultText, semesterOf, stepCount } from '../ui.js';

export const defaultRange = (today) => ({ from: addDays(today, -13), to: today });

export const rangeError = ({ from, to }) => (to < from ? 'Tanggal akhir harus setelah tanggal awal.' : null);

/** Items that touch the range: work, the part of it outside OKRs, the projects finished in it, and time away. */
export function reportRows(state, { from, to, engineerId }, today) {
  const end = (i) => i.doneOn ?? (isAway(state, i) || i.currentEnd > today ? i.currentEnd : today);
  const inRange = state.items.filter((i) => (!engineerId || i.engineerId === engineerId) && i.start <= to && end(i) >= from);
  const work = inRange.filter((i) => !isAway(state, i));
  const finished = work.filter((i) => i.okrId && i.doneOn && i.doneOn <= to);
  return { work, extra: work.filter((i) => !i.okrId), finished, away: inRange.filter((i) => isAway(state, i)) };
}

const nameOf = (state, item) => esc(byId(state.engineers, item.engineerId).name);
const list = (items, line) => (items.length ? `<ul class="list">${items.map(line).join('')}</ul>` : '<p class="muted">Tidak ada.</p>');

/** Without dates in `view` the report runs to today, also when the page stays open overnight. */
export function renderReport(state, chosen, today) {
  const view = { ...defaultRange(today), ...chosen };
  const { work, extra, finished, away } = reportRows(state, view, today);
  const actual = (i) => actualDays(i, today, awayRanges(state, i.engineerId));

  function gap(i) {
    const days = actual(i) - i.estimate;
    if (i.start > today) return '';
    if (days > 0) return `<span class="late">Lebih ${days} hari</span>`;
    if (!i.doneOn) return 'Masih dalam estimasi';
    return days < 0 ? `Lebih cepat ${-days} hari` : 'Tepat';
  }

  function row(i) {
    const semester = semesterOf(state, i), value = progress(i);
    return `<tr><td><button class="link" data-act="detail" data-v="${i.id}">${esc(itemLabel(state, i))}</button><small>${fmt(i.start)} sampai ${fmt(i.plannedEnd)}${semester ? `. ${esc(semester.name)}` : ''}</small></td>
      <td class="num">${i.estimate} hari</td><td class="num">${i.start > today ? 'Belum mulai' : `${actual(i)} hari${i.doneOn ? '' : '<small>sampai hari ini</small>'}`}</td><td>${gap(i)}</td>
      <td>${i.doneOn ? `Selesai ${fmt(i.doneOn)}` : `${openHold(i) ? statusOf(i, today) : i.start > today ? 'Terjadwal' : 'Berjalan'}, target ${fmt(i.currentEnd)}`}</td>
      <td>${value === null ? 'Belum ada checklist' : `${value}%${i.steps.length && !i.doneOn ? `<small>${stepCount(i)} langkah</small>` : ''}`}</td></tr>`;
  }

  function extraRow(i) {
    const pushed = state.items.flatMap((other) => other.history.filter((h) => h.causeItemId === i.id && !h.cancelled)
      .map((h) => `${esc(itemLabel(state, other))} mundur ${weekdaysAfter(h.from, h.to)} hari kerja`));
    return `<li><span>${esc(itemLabel(state, i))}<br><small class="muted">${nameOf(state, i)}${i.description ? `. ${esc(i.description)}` : ''}</small></span><span>${pushed.join(', ') || '<span class="muted">Tidak menggeser OKR</span>'}</span></li>`;
  }

  const resultRow = (i) => `<li><div><button class="link" data-act="detail" data-v="${i.id}">${esc(itemLabel(state, i))}</button><br><small class="muted">${nameOf(state, i)}</small>${i.result ? '' : '<br>'}${resultText(i)}</div><span>Selesai ${fmt(i.doneOn)}</span></li>`;

  const over = work.filter((i) => actual(i) > i.estimate).length;
  const semester = state.semesters.find((s) => s.start === view.from && s.end === view.to);
  const groups = state.engineers.map((e) => [e, work.filter((i) => i.engineerId === e.id)]).filter(([, items]) => items.length);

  return `<div class="rep"><h1>${work.length ? `${over} dari ${work.length} pekerjaan lewat estimasi. ${extra.length} pekerjaan di luar OKR.` : 'Tidak ada pekerjaan di rentang ini.'}</h1>
    <form class="range" data-form="range"><label class="f">Semester<select id="reportSemester"><option value="">Pilih tanggal sendiri</option>${opts(state.semesters.map((s) => [s.id, s.name]), semester?.id)}</select></label>
      <label class="f">Dari<input type="date" name="from" value="${view.from}" required></label><label class="f">Sampai<input type="date" name="to" value="${view.to}" required></label>
      <label class="f">Engineer<select name="engineerId"><option value="">Semua</option>${opts(state.engineers.map((e) => [e.id, e.name]), view.engineerId)}</select></label><button class="btn main">Tarik data</button></form>
    ${work.length ? `<div class="report" tabindex="0" role="region" aria-label="Estimasi dan aktual"><table><thead><tr><th>Pekerjaan</th><th class="num">Estimasi</th><th class="num">Aktual</th><th>Selisih</th><th>Status</th><th>Progress</th></tr></thead>
      ${groups.map(([e, items]) => `<tbody><tr><th scope="rowgroup" colspan="6">${esc(e.name)}</th></tr>${items.map(row).join('')}</tbody>`).join('')}</table></div>
      <p class="muted footnote">Dihitung dalam hari kerja, tidak termasuk cuti dan masa deprio. Pekerjaan yang hanya sebagian masuk rentang tetap dihitung penuh.</p>` : '<p class="muted">Ubah tanggalnya atau pilih semua engineer.</p>'}
    <section><h2>Hasil project</h2>${list(finished, resultRow)}</section>
    <section><h2>Tambahan di luar OKR</h2>${list(extra, extraRow)}</section>
    <section><h2>Tidak tersedia</h2>${list(away, (i) => `<li><span>${nameOf(state, i)}, ${esc(itemLabel(state, i))}</span><span>${fmt(i.start)} sampai ${fmt(i.currentEnd)}</span></li>`)}</section></div>`;
}
