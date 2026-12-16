import { isAway, isDeprio, itemLabel, openHold, PRIORITIES, statusOf, workdays } from '../../shared/calc.js';
import { addDays, addWeekdays } from '../../shared/dates.js';
import { ruler, spanOf, staticBar, track } from './axis.js';
import {
  allFollowUps, byId, dueText, esc, fmt, followCheck, followPeople, okrName, opts, progressLine, projectsOf, resultText, statusLine, statusText, stepCount, stepList,
} from './ui.js';

const title = (text) => `<h2 id="dlgT">${esc(text)}</h2>`;
const error = '<p class="late" role="alert" data-error hidden></p>';
const buttons = (text) => `${error}<div class="end"><button type="button" class="btn" data-act="close">Batal</button><button class="btn main">${text}</button></div>`;
const form = (name, id, inner, submit) => `<form data-form="${name}" data-id="${id ?? ''}">${inner}${buttons(submit)}</form>`;

const activeHistory = (item) => item.history.filter((h) => !h.cancelled);
const lines = (item) => item?.steps.map((s) => s.text).join('\n') ?? '';

const okrField = (state, selected) => `<label class="f" id="okrF">OKR<select name="okrId" required>${opts(state.okrs
  .map((o) => [o.id, okrName(o) + (projectsOf(state, o).length ? '' : ' (belum dijadwalkan)')]), selected)}</select></label>`;

const priorityField = (selected = 'medium') => `<label class="f" id="priorityF">Priority<select name="priority" required>${opts(Object.entries(PRIORITIES), selected)}</select></label>`;

const engineerField = (state, selected) => `<label class="f">Engineer<select name="engineerId" required>${opts(state.engineers
  .filter((e) => e.active || e.id === selected).map((e) => [e.id, e.name]), selected)}</select></label>`;

const bodyFields = (item) => `<div id="body" class="fields"><label class="f">Deskripsi (opsional)<textarea name="description" rows="2">${esc(item?.description)}</textarea></label>
  <label class="f">Checklist (opsional)<textarea name="steps" rows="3" placeholder="Satu langkah per baris">${esc(lines(item))}</textarea></label></div>`;

export function itemForm(state, { okrId, engineerId, start, end }) {
  const types = state.types.filter((t) => !t.builtin || state.okrs.length);
  const type = okrId ? types.find((t) => t.builtin) : types.find((t) => !t.builtin && !t.away) ?? types[0];
  const open = state.items.filter((i) => i.okrId && !i.doneOn && !isDeprio(i));
  return form('item', null, `${title(okrId ? 'Tambah project' : 'Tambah jadwal')}
    <label class="f">Jenis<select name="typeId" id="type">${opts(types.map((t) => [t.id, t.name]), type?.id)}</select></label>
    ${okrField(state, okrId)}
    <label class="f"><span id="titleL">Nama pekerjaan</span><input name="title" required></label>
    ${priorityField()}
    ${engineerField(state, engineerId)}
    ${bodyFields()}
    <div class="two"><label class="f">Mulai<input type="date" name="start" value="${esc(start)}" required></label>
      <label class="f">Target selesai<input type="date" name="end" value="${esc(end)}" required></label></div>
    <div class="two" id="push"><label class="f">Menggeser project<select name="pushItemId"><option value="">Tidak ada</option>${opts(open.map((i) => [i.id, itemLabel(state, i)]))}</select></label>
      <label class="f">Mundur (hari kerja)<input type="number" name="pushDays" min="1" max="250" value="3" required></label></div>`, 'Tambah');
}

export function editItemForm(state, item) {
  const away = isAway(state, item), locked = activeHistory(item).length > 0;
  const off = locked ? ' disabled' : '';
  return form('edit', item.id, `${title(away ? 'Ubah jadwal' : 'Ubah pekerjaan')}
    <label class="f">${away ? 'Keterangan (opsional)' : 'Nama pekerjaan'}<input name="title" value="${esc(item.title)}"${away ? '' : ' required'}></label>
    ${item.okrId ? okrField(state, item.okrId) + priorityField(item.priority) : ''}
    ${engineerField(state, item.engineerId)}
    ${away ? '' : bodyFields(item)}
    <div class="two"><label class="f">Mulai<input type="date" name="start" value="${item.start}" required${off}></label>
      <label class="f">${away ? 'Sampai' : 'Target awal'}<input type="date" name="plannedEnd" value="${item.plannedEnd}" required${off}></label></div>
    ${locked ? '<p class="muted">Tanggal terkunci karena target sudah pernah diubah. Pakai "Ubah target" supaya alasannya tercatat.</p>' : ''}`, 'Simpan');
}

const historyList = (item) => `<h3>Riwayat target</h3><ol class="hist">${item.history.map((h) => `
  <li>${fmt(h.from)} menjadi ${fmt(h.to)}. ${esc(h.reason)}${h.cancelled ? ' <span class="muted">(Dibatalkan)</span>' : ''}</li>`).join('')}</ol>`;

const resultSection = (item) => `<h3>Hasil</h3>${item.result ? resultText(item) : '<p class="muted">Belum diisi.</p>'}
  <button class="link" data-act="result" data-v="${item.id}">${item.result ? 'Ubah hasil' : 'Isi hasil'}</button>`;

function followUpList(state, item, today) {
  const list = allFollowUps(state).filter((f) => f.itemId === item.id);
  return `<h3>Follow up</h3>${list.length ? `<ul class="list follow">${list.map((f) => `<li>${followCheck(state, f, { person: true })}<span>${dueText(f, today)}</span></li>`).join('')}</ul>` : '<p class="muted">Belum ada.</p>'}
    <button class="link" data-act="addFollow" data-v="${item.id}">Tambah follow up</button>`;
}

export function itemDetail(state, item, today) {
  const button = (act, text, main) => `<button class="btn${main ? ' main' : ''}" data-act="${act}" data-v="${item.id}">${text}</button>`;
  const away = isAway(state, item), okr = byId(state.okrs, item.okrId);
  const head = `${title(itemLabel(state, item))}<p>${esc(byId(state.engineers, item.engineerId).name)}, ${fmt(item.start)} sampai ${fmt(item.doneOn ?? item.currentEnd)}</p>`;
  const close = '<button class="btn" data-act="close">Tutup</button>';
  if (away) return `${head}${error}<div class="end">${close}${button('deleteItem', 'Hapus')}${button('edit', 'Ubah', true)}</div>`;

  const ax = spanOf([item], today), board = `<div class="board one"><div class="row ruler">${ruler(ax)}</div><div class="row">${track(ax, staticBar(state, item, ax))}</div></div>`;
  const planned = !item.doneOn && !isDeprio(item), undo = planned && activeHistory(item).length;
  const actions = item.doneOn
    ? button('finishItem', 'Ubah tanggal selesai') + button('reopen', 'Buka lagi')
    : button('finishItem', 'Tandai selesai') + (planned ? button('target', 'Ubah target', true) : '');
  return `${head}${okr ? `<p>Bagian dari ${esc(okrName(okr))}</p><p>Priority: ${PRIORITIES[item.priority]}</p>` : ''}
    ${statusLine(item, today)}<p>${statusText(state, item, today)}</p>${progressLine(state, item, today)}${board}
    <p class="muted">${item.phabTask ? `Phabricator ${esc(item.phabTask)}` : 'Belum ada task Phabricator'}. ${`<button class="link" data-act="phab" data-v="${item.id}">${item.phabTask ? 'Ubah nomor task' : 'Isi nomor task'}</button>`}</p>
    ${item.description ? `<p class="desc">${esc(item.description)}</p>` : ''}
    ${item.steps.length ? `<h3>Checklist, ${stepCount(item)}</h3>${stepList(item)}` : ''}
    ${okr && item.doneOn ? resultSection(item) : ''}
    ${okr ? followUpList(state, item, today) : ''}
    ${item.history.length ? historyList(item) : ''}
    ${undo ? button('cancelTarget', 'Batalkan perubahan terakhir') : ''}
    ${error}<div class="end">${close}${button('deleteItem', 'Hapus')}${button('edit', 'Ubah isi')}${actions}</div>`;
}

export function targetForm(state, item, today) {
  const causes = state.items.filter((i) => i.engineerId === item.engineerId && !i.okrId && i.id !== item.id);
  const from = item.currentEnd < today ? today : item.currentEnd;
  return form('target', item.id, `${title(`Ubah target ${item.title}`)}
    <p class="muted">Target sekarang ${fmt(item.currentEnd)}. Rencana awal ${fmt(item.plannedEnd)} tetap tersimpan.</p>
    <label class="f">Target baru<input type="date" name="to" min="${item.start}" value="${addWeekdays(from, 3)}" required></label>
    <label class="f">Tergeser oleh<select name="causeItemId"><option value="">Tidak ada</option>${opts(causes.map((i) => [i.id, itemLabel(state, i)]))}</select></label>
    <label class="f">Alasan<textarea name="reason" rows="2" placeholder="Wajib diisi kalau tidak tergeser jadwal lain"></textarea></label>`, 'Simpan target baru');
}

/** The new target when a deprio ends: the old one plus the weekdays on hold, unless the deprio only started today. */
function resumeTarget(item, hold, today) {
  const days = workdays(hold.from, addDays(today, -1), []), moved = addWeekdays(item.currentEnd, days);
  if (!days) return item.currentEnd;
  return moved < today ? today : moved;
}

export function statusForm(item, today) {
  const hold = openHold(item), kind = hold?.kind ?? '', auto = statusOf({ ...item, holds: [] }, today);
  const choice = (value, name, hint) => `<label><input type="radio" name="kind" value="${value}"${kind === value ? ' checked autofocus' : ''}><span>${name}<small>${hint}</small></span></label>`;
  return form('status', item.id, `${title(`Ubah status ${item.title}`)}
    <fieldset class="choice"><legend>Status</legend>
      ${choice('', `Otomatis, sekarang ${auto}`, 'Mengikuti tanggal mulai dan tombol Selesai.')}
      ${choice('blocked', 'Blocked', 'Tertahan pihak lain. Target tetap berlaku.')}
      ${choice('deprio', 'Deprio', 'Sengaja ditunda. Tidak masuk persentase, tertinggal, atau meleset.')}</fieldset>
    <label class="f" id="whyF">Alasan<textarea name="reason" rows="2" required>${esc(hold?.reason)}</textarea></label>
    ${kind === 'deprio' ? `<label class="f" id="resumeF">Target setelah dilanjutkan<input type="date" name="to" min="${item.start}" value="${resumeTarget(item, hold, today)}" required>
      <small class="muted">Target lama ${fmt(item.currentEnd)}. Mundurnya tercatat karena deprio, bukan meleset.</small></label>` : ''}`, 'Simpan status');
}

const resultField = (item) => `<label class="f">Hasil (opsional)<textarea name="result" rows="4" placeholder="Apa yang berubah setelah project ini selesai?">
${esc(item.result)}</textarea></label>`;

export const resultForm = (item) => form('result', item.id, `${title(`Hasil ${item.title}`)}${resultField(item)}`, 'Simpan hasil');

export const finishForm = (item, today) => form('finish', item.id, `${title(`${item.title} selesai`)}
  <p class="muted">Tanggal ini dipakai untuk menghitung hari aktual di Laporan.</p>
  <label class="f">Tanggal selesai<input type="date" name="doneOn" min="${item.start}" max="${today}" value="${item.doneOn ?? today}" required></label>
  ${item.okrId ? `${resultField(item)}<p class="muted">Hasil bisa diisi atau diubah nanti.</p>` : ''}`, 'Simpan');

export function deleteItemForm(state, item) {
  const pushed = state.items.filter((i) => !i.doneOn && activeHistory(i).at(-1)?.causeItemId === item.id);
  const back = pushed.map((i) => `${itemLabel(state, i)} ke ${fmt(activeHistory(i).at(-1).from)}`).join(', ');
  return form('delete', item.id, `${title(`Hapus ${itemLabel(state, item)}?`)}
    <p>Jadwal, checklist, ${item.result ? 'hasil, ' : ''}dan riwayat targetnya ikut terhapus dan tidak bisa dikembalikan.${allFollowUps(state).some((f) => f.itemId === item.id) ? ' Follow up-nya tetap ada.' : ''}</p>
    ${back ? `<label class="check"><input type="checkbox" name="revertPushes" checked><span>Kembalikan target ${esc(back)}</span></label>` : ''}`, 'Hapus');
}

/** For a new follow up `key` is null, and `itemId` the project to start with. */
export function followUpForm(state, key, itemId = null) {
  const all = allFollowUps(state), f = all.find((x) => x.key === key), chosen = f ? f.itemId : itemId;
  const projects = state.items.filter((i) => i.okrId && (!i.doneOn || i.id === chosen));
  const people = followPeople([...all, ...state.engineers.filter((e) => e.active).map((e) => ({ person: e.name }))]);
  return form(f?.from ? 'actionItem' : 'followUp', f?.id, `${title(f ? 'Ubah follow up' : 'Tambah follow up')}
    ${f?.from ? `<p class="muted">Action item dari 1 on 1 ${fmt(f.from.date)}. Tetap tampil juga di halaman 1 on 1.</p>` : ''}
    <label class="f">Yang perlu di-follow up<input name="text" value="${esc(f?.text)}" required></label>
    <label class="f">Untuk<input name="person" list="people" value="${esc(f?.person)}" placeholder="Nama orang atau tim" autocomplete="off" required${f?.from ? ' disabled' : ''}></label>
    <datalist id="people">${people.map((name) => `<option value="${esc(name)}">`).join('')}</datalist>
    <div class="two"><label class="f">Tenggat (opsional)<input type="date" name="due" value="${f?.due ?? ''}"></label>
      <label class="f">Project (opsional)<select name="itemId"><option value="">Tidak ada</option>${opts(projects.map((i) => [i.id, itemLabel(state, i)]), chosen)}</select></label></div>
    ${f && !f.from ? `<div><button type="button" class="btn" data-act="deleteFollow" data-v="${f.id}">Hapus follow up</button></div>` : ''}`, f ? 'Simpan' : 'Tambah');
}

export const phabForm =(item) => form('phab', item.id, `${title('Task Phabricator')}
  <label class="f">Nomor task<input name="task" value="${esc(item.phabTask)}" placeholder="T12345"></label>
  <p class="muted">Kosongkan untuk menghapus nomornya.</p>`, 'Simpan');

export function okrForm(state, okr, semesterId) {
  const free = okr && !projectsOf(state, okr).length;
  return form('okr', okr?.id, `${title(okr ? 'Ubah OKR' : 'Tambah OKR')}
    <label class="f">Kode<input name="code" value="${esc(okr?.code)}" placeholder="OKR-7" required></label>
    <label class="f">Nama OKR<input name="name" value="${esc(okr?.name)}" required></label>
    <label class="f">Semester<select name="semesterId"><option value="">Belum dipetakan</option>${opts(state.semesters.map((s) => [s.id, s.name]), okr ? okr.semesterId : semesterId)}</select></label>
    ${free ? `<div><button type="button" class="btn" data-act="deleteOkr" data-v="${okr.id}">Hapus OKR</button></div>` : ''}`, 'Simpan');
}

const removeButton = (name, used) => `<button type="button" class="btn" data-act="removeRow" aria-label="Hapus ${name}"${used ? ' disabled' : ''}>Hapus</button>`;
const addButton = (kind, text) => `<div><button type="button" class="btn" data-act="addRow" data-v="${kind}">${text}</button></div>`;
const nameInput = (value, label) => `<input type="text" data-field="name" value="${esc(value)}" required aria-label="${label}" placeholder="${label}">`;

/** Rows of the list forms. Without an entry they are blank, for adding a new one. */
export const rows = {
  engineer(state, e, today) {
    if (e) {
      return `<div class="types engs" data-id="${e.id}">${nameInput(e.name, 'Nama engineer')}
        <select data-field="active" aria-label="Status ${esc(e.name)}">${opts([['1', 'Aktif'], ['0', 'Nonaktif']], e.active ? '1' : '0')}</select></div>`;
    }
    return `<div class="types engs new">${nameInput('', 'Nama engineer')}
      <label class="f">1 on 1 berikutnya<input type="date" data-field="meetingDate" value="${addDays(today, 7)}" required></label>${removeButton('engineer baru')}</div>`;
  },
  semester(state, s) {
    const name = esc(s?.name ?? 'semester baru');
    return `<div class="types sems" data-id="${s?.id ?? ''}">${nameInput(s?.name, 'Nama semester')}
      <input type="date" data-field="start" value="${s?.start ?? ''}" required aria-label="Mulai ${name}"><input type="date" data-field="end" value="${s?.end ?? ''}" required aria-label="Akhir ${name}">
      ${removeButton(name, s && state.okrs.some((o) => o.semesterId === s.id))}</div>`;
  },
  type(state, t) {
    const name = esc(t?.name ?? 'jenis baru'), used = t && (t.builtin || state.items.some((i) => i.typeId === t.id));
    return `<div class="types" data-id="${t?.id ?? ''}">${nameInput(t?.name, 'Nama jenis')}
      <input type="color" data-field="color" value="${esc(t?.color ?? '#8a4f7d')}" aria-label="Warna ${name}">
      <select data-field="away" aria-label="Sifat ${name}"${used ? ' disabled' : ''}>${opts([['0', 'Pekerjaan'], ['1', 'Tidak tersedia']], t?.away ? '1' : '0')}</select>
      ${removeButton(name, used)}</div>`;
  },
};

export const engineerForm = (state, today) => form('engineers', null, `${title('Kelola engineer')}
  <p class="muted">Engineer nonaktif tidak tampil di Timeline dan 1 on 1. Riwayatnya tetap tersimpan.</p>
  ${state.engineers.map((e) => rows.engineer(state, e)).join('') || rows.engineer(state, null, today)}${addButton('engineer', 'Tambah engineer')}`, 'Simpan');

export const semesterForm = (state) => form('semesters', null, `${title('Kelola semester')}
  <p class="muted">Isi tanggal mulai dan akhir. Semester yang sudah dipakai OKR tidak bisa dihapus.</p>
  ${state.semesters.map((s) => rows.semester(state, s)).join('')}${addButton('semester', 'Tambah semester')}`, 'Simpan');

export const typeForm = (state) => form('types', null, `${title('Kelola jenis')}
  <p class="muted">Pekerjaan dibahas di 1 on 1 dan bisa meleset. Tidak tersedia, misalnya cuti, hanya menandai hari kosong. Jenis yang sudah dipakai tidak bisa dihapus.</p>
  ${state.types.map((t) => rows.type(state, t)).join('')}${addButton('type', 'Tambah jenis')}`, 'Simpan');
