import { awayRanges, estimateFor, PRIORITIES } from '../shared/calc.js';
import { addDays, addWeekdays, weekdaysAfter } from '../shared/dates.js';
import { InputError, tx } from './db.js';
import { date, existing, text } from './input.js';
import { readState } from './state.js';

const typeOf = (db, item) => existing(db, 'types', item.type_id);

const estimate = (db, engineerId, start, end) => estimateFor(start, end, awayRanges(readState(db), engineerId));

const activeHistory = (db, itemId) => db.prepare('SELECT * FROM history WHERE item_id = ? AND cancelled = 0 ORDER BY id').all(itemId);

/** A work item, as opposed to leave. */
function work(db, id) {
  const item = existing(db, 'items', id);
  if (typeOf(db, item).away) throw new InputError('Jadwal ini bukan pekerjaan.');
  return item;
}

function openWork(db, id) {
  const item = work(db, id);
  if (item.done_on) throw new InputError('Pekerjaan ini sudah selesai. Buka lagi dulu.');
  return item;
}

const openHold = (db, itemId) => db.prepare('SELECT * FROM holds WHERE item_id = ? AND to_date IS NULL').get(itemId);

/** Open work whose target counts. A deprio item gets its new target when it resumes. */
function plannedWork(db, id, field) {
  const item = openWork(db, id);
  if (openHold(db, id)?.kind === 'deprio') throw new InputError('Pekerjaan ini sedang deprio. Lanjutkan dulu lewat "Ubah status".', field);
  return item;
}

function range(start, end, endField) {
  date(start, 'start');
  date(end, endField);
  if (end < start) throw new InputError('Target selesai harus setelah tanggal mulai.', endField);
}

/** Title, description, OKR, priority and steps, checked against what this type needs. */
function content(db, type, { title, description, okrId, priority = 'medium', steps }) {
  if (type.builtin && !okrId) throw new InputError('Pilih OKR untuk project ini.', 'okrId');
  if (type.builtin) existing(db, 'okrs', okrId);
  if (type.builtin && !Object.hasOwn(PRIORITIES, priority)) throw new InputError('Pilih priority.', 'priority');
  return {
    title: type.away ? String(title ?? '').trim() : text(title, 'title', 'Nama wajib diisi.'),
    description: type.away ? '' : String(description ?? '').trim(),
    okrId: type.builtin ? okrId : null,
    priority: type.builtin ? priority : null,
    steps: type.away ? [] : (steps ?? []).map((s) => String(s).trim()).filter(Boolean),
  };
}

/** Replaces the checklist. A step whose text is unchanged keeps its tick. */
function replaceSteps(db, itemId, texts) {
  const old = db.prepare('SELECT text, done FROM steps WHERE item_id = ? ORDER BY position, id').all(itemId);
  db.prepare('DELETE FROM steps WHERE item_id = ?').run(itemId);
  const insert = db.prepare('INSERT INTO steps (item_id, position, text, done) VALUES (?, ?, ?, ?)');
  texts.forEach((t, position) => {
    const match = old.findIndex((s) => s.text === t);
    const done = match < 0 ? 0 : old.splice(match, 1)[0].done;
    insert.run(itemId, position, t, done);
  });
}

const causeText = (db, cause) => `Tergeser ${typeOf(db, cause).name}${cause.title ? `: ${cause.title}` : ''}`;

/** `hold` is the deprio that this move ends, and `days` the weekdays of the move it excuses. */
function moveTarget(db, item, to, reason, cause, { hold = null, days = 0 } = {}) {
  db.prepare(`INSERT INTO history (item_id, from_date, to_date, reason, cause_item_id, cause_away, cause_hold, hold_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(item.id, item.current_end, to, reason, cause?.id ?? null, cause ? typeOf(db, cause).away : 0, days, hold?.id ?? null, new Date().toISOString());
  db.prepare('UPDATE items SET current_end = ? WHERE id = ?').run(to, item.id);
}

function push(db, cause, { itemId, days }) {
  if (typeOf(db, cause).builtin) throw new InputError('Project OKR tidak bisa menggeser project lain.');
  const target = plannedWork(db, itemId, 'pushItemId');
  if (!typeOf(db, target).builtin) throw new InputError('Yang bisa digeser hanya project OKR.', 'pushItemId');
  if (!Number.isInteger(days) || days < 1 || days > 250) throw new InputError('Isi jumlah hari antara 1 dan 250.', 'pushDays');
  moveTarget(db, target, addWeekdays(target.current_end, days), causeText(db, cause), cause);
}

export function addItem(db, args) {
  return tx(db, () => {
    const { typeId, engineerId, start, end } = args;
    const type = existing(db, 'types', typeId);
    existing(db, 'engineers', engineerId);
    range(start, end, 'end');
    const c = content(db, type, args);
    const { lastInsertRowid } = db.prepare(`
      INSERT INTO items (type_id, okr_id, title, engineer_id, description, start, planned_end, current_end, estimate, priority)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(typeId, c.okrId, c.title, engineerId, c.description, start, end, end, estimate(db, engineerId, start, end), c.priority);
    const id = Number(lastInsertRowid);
    replaceSteps(db, id, c.steps);
    if (args.push) push(db, existing(db, 'items', id), args.push);
    return id;
  });
}

export function updateItem(db, args) {
  tx(db, () => {
    const { id, engineerId, start, plannedEnd } = args;
    const old = existing(db, 'items', id);
    existing(db, 'engineers', engineerId);
    const c = content(db, typeOf(db, old), { ...args, priority: args.priority ?? old.priority ?? undefined });
    const moved = start !== old.start ? 'start' : plannedEnd !== old.planned_end ? 'plannedEnd' : null;
    if (moved) {
      range(start, plannedEnd, 'plannedEnd');
      if (activeHistory(db, id).length) {
        throw new InputError('Target sudah pernah diubah, jadi tanggal awal tidak bisa dikoreksi.', moved);
      }
      if (old.done_on && old.done_on < start) throw new InputError('Tanggal mulai melewati tanggal selesai.', 'start');
      db.prepare('UPDATE items SET start = ?, planned_end = ?, current_end = ? WHERE id = ?').run(start, plannedEnd, plannedEnd, id);
    }
    if (moved || engineerId !== old.engineer_id) {
      db.prepare('UPDATE items SET engineer_id = ?, estimate = ? WHERE id = ?')
        .run(engineerId, estimate(db, engineerId, start, plannedEnd), id);
    }
    db.prepare('UPDATE items SET title = ?, description = ?, okr_id = ?, priority = ? WHERE id = ?').run(c.title, c.description, c.okrId, c.priority, id);
    replaceSteps(db, id, c.steps);
  });
}

function undoLast(db, itemId) {
  const last = activeHistory(db, itemId).at(-1);
  if (!last) throw new InputError('Tidak ada perubahan target yang bisa dibatalkan.');
  db.prepare('UPDATE history SET cancelled = 1 WHERE id = ?').run(last.id);
  db.prepare('UPDATE items SET current_end = ? WHERE id = ?').run(last.from_date, itemId);
  return last;
}

/** Undoing the move that ended a deprio puts the item back on deprio, so that it can resume with another target. */
export function cancelTarget(db, { id }, today) {
  tx(db, () => {
    const { hold_id: holdId } = undoLast(db, plannedWork(db, id).id);
    if (!holdId) return;
    const blocked = openHold(db, id);
    if (blocked) endHold(db, blocked, today);
    db.prepare('UPDATE holds SET to_date = NULL WHERE id = ?').run(holdId);
  });
}

export function deleteItem(db, { id, revertPushes }) {
  tx(db, () => {
    existing(db, 'items', id);
    if (revertPushes) {
      const pushed = db.prepare(`SELECT DISTINCT h.item_id AS id FROM history h JOIN items i ON i.id = h.item_id
        WHERE h.cause_item_id = ? AND h.cancelled = 0 AND i.done_on IS NULL`).all(id);
      for (const p of pushed) if (activeHistory(db, p.id).at(-1).cause_item_id === id) undoLast(db, p.id);
    }
    db.prepare('DELETE FROM topics WHERE item_id = ? AND meeting_id IN (SELECT id FROM meetings WHERE closed = 0)').run(id);
    db.prepare('DELETE FROM items WHERE id = ?').run(id);
  });
}

/** Moves the target past a deprio. Days that were already late before it started stay late. */
function moveForDeprio(db, item, hold, to) {
  const dayBefore = addDays(hold.from_date, -1);
  const excused = weekdaysAfter(item.current_end > dayBefore ? item.current_end : dayBefore, to);
  moveTarget(db, item, to, `Deprio: ${hold.reason}`, null, { hold, days: excused });
}

/** A hold that started today was a correction, so it leaves no trace. */
function endHold(db, hold, today) {
  if (hold.from_date >= today) db.prepare('DELETE FROM holds WHERE id = ?').run(hold.id);
  else db.prepare('UPDATE holds SET to_date = ? WHERE id = ?').run(today, hold.id);
}

/** `kind` is 'blocked', 'deprio', or null to let the dates decide again. `to` is the new target when a deprio ends. */
export function setStatus(db, { id, kind, reason, to }, today) {
  tx(db, () => {
    const item = openWork(db, id), hold = openHold(db, id);
    if (![null, 'blocked', 'deprio'].includes(kind)) throw new InputError('Pilih status.', 'kind');
    const why = kind && text(reason, 'reason', 'Isi alasannya.');
    if (hold?.kind === kind) {
      db.prepare('UPDATE holds SET reason = ? WHERE id = ?').run(why, hold.id);
      return;
    }
    if (hold?.kind === 'deprio') {
      date(to, 'to');
      if (to !== item.current_end) {
        if (to < today || to < item.start) throw new InputError('Target baru tidak boleh sebelum hari ini atau sebelum tanggal mulai.', 'to');
        moveForDeprio(db, item, hold, to);
      }
    }
    if (hold) endHold(db, hold, today);
    if (kind) db.prepare('INSERT INTO holds (item_id, kind, reason, from_date) VALUES (?, ?, ?, ?)').run(id, kind, why, today);
  });
}

export function setTarget(db, { id, to, reason, causeItemId }) {
  tx(db, () => {
    const item = plannedWork(db, id);
    date(to, 'to');
    if (to < item.start) throw new InputError('Target tidak boleh sebelum tanggal mulai.', 'to');
    if (to === item.current_end) throw new InputError('Target baru sama dengan target sekarang.', 'to');
    const cause = causeItemId ? existing(db, 'items', causeItemId) : null;
    if (cause && typeOf(db, cause).builtin) throw new InputError('Pilih adhoc atau cuti sebagai penyebab.', 'causeItemId');
    const why = [cause && causeText(db, cause), String(reason ?? '').trim()].filter(Boolean).join('. ');
    if (!why) throw new InputError('Isi alasan atau pilih jadwal yang menggeser.', 'reason');
    moveTarget(db, item, to, why, cause);
  });
}

/** A hold stays as it is: finished work shows as Selesai, and reopening brings the hold back. */
export function finishItem(db, { id, doneOn, result }, today) {
  tx(db, () => {
    const item = work(db, id);
    date(doneOn, 'doneOn');
    if (doneOn > today) throw new InputError('Tanggal selesai tidak boleh setelah hari ini.', 'doneOn');
    if (doneOn < item.start) throw new InputError('Tanggal selesai tidak boleh sebelum tanggal mulai.', 'doneOn');
    db.prepare('UPDATE items SET done_on = ? WHERE id = ?').run(doneOn, id);
    if (result !== undefined) setResult(db, { id, result });
  });
}

/** What a finished project achieved, in the lead's own words. */
export function setResult(db, { id, result }) {
  tx(db, () => {
    const item = work(db, id);
    if (!item.okr_id) throw new InputError('Hanya project OKR yang punya hasil.', 'result');
    if (!item.done_on) throw new InputError('Project ini belum selesai. Tandai selesai dulu.', 'result');
    db.prepare('UPDATE items SET result = ? WHERE id = ?').run(String(result ?? '').trim(), id);
  });
}

export function reopenItem(db, { id }) {
  tx(db, () => {
    work(db, id);
    db.prepare('UPDATE items SET done_on = NULL, done_reported = 0 WHERE id = ?').run(id);
  });
}

export function setPhabTask(db, { id, task }) {
  tx(db, () => {
    work(db, id);
    const clean = String(task ?? '').trim().toUpperCase();
    if (clean && !/^T\d+$/.test(clean)) throw new InputError('Tulis huruf T diikuti angka, misalnya T12345.', 'task');
    db.prepare('UPDATE items SET phab_task = ? WHERE id = ?').run(clean || null, id);
  });
}

export function toggleStep(db, { id, done }) {
  tx(db, () => {
    existing(db, 'steps', id);
    db.prepare('UPDATE steps SET done = ? WHERE id = ?').run(done ? 1 : 0, id);
  });
}
