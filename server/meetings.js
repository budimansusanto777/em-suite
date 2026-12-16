import { awayRanges, isAway, itemLabel, meetingItems, progress, statusOf, usedPercent } from '../shared/calc.js';
import { nextMeetingDate } from '../shared/dates.js';
import { InputError, tx } from './db.js';
import { date, existing, optionalDate, projectId, text } from './input.js';
import { reopenItem } from './schedule.js';
import { readState } from './state.js';

const OUTCOMES = ['ok', 'late', 'done'];

function openMeeting(db, id) {
  const meeting = existing(db, 'meetings', id);
  if (meeting.closed) throw new InputError('1 on 1 ini sudah ditutup. Muat ulang halaman.');
  return meeting;
}

const currentMeeting = (db, engineerId) => db.prepare('SELECT * FROM meetings WHERE engineer_id = ? AND closed = 0').get(engineerId);

const saveTopic = (db, meetingId, itemId, outcome) => db.prepare(`
  INSERT INTO topics (meeting_id, item_id, outcome) VALUES (?, ?, ?)
  ON CONFLICT (meeting_id, item_id) DO UPDATE SET outcome = excluded.outcome`).run(meetingId, itemId, outcome);

export function discuss(db, { itemId, outcome }) {
  tx(db, () => {
    const item = existing(db, 'items', itemId);
    if (!OUTCOMES.includes(outcome)) throw new InputError('Hasil bahasan tidak dikenal.');
    if (isAway(readState(db), { typeId: item.type_id })) throw new InputError('Jadwal ini bukan pekerjaan.');
    if (outcome === 'ok' && item.done_on) reopenItem(db, { id: itemId });
    saveTopic(db, currentMeeting(db, item.engineer_id).id, itemId, outcome);
  });
}

export function setMeetingDate(db, { id, date: value }) {
  tx(db, () => {
    openMeeting(db, id);
    db.prepare('UPDATE meetings SET date = ? WHERE id = ?').run(date(value, 'date'), id);
  });
}

export function setNote(db, { id, note }) {
  tx(db, () => {
    openMeeting(db, id);
    db.prepare('UPDATE meetings SET note = ? WHERE id = ?').run(String(note ?? ''), id);
  });
}

/** Freezes what was discussed, then opens the next weekly meeting. */
export function closeMeeting(db, { id }, today) {
  tx(db, () => {
    const { engineer_id: engineerId, date: held } = openMeeting(db, id);
    const before = readState(db);
    for (const item of meetingItems(before, before.meetings.find((m) => m.id === id)).doneBetween) {
      saveTopic(db, id, item.id, 'done_between');
    }

    const state = readState(db);
    for (const topic of state.meetings.find((m) => m.id === id).topics) {
      const item = state.items.find((i) => i.id === topic.itemId);
      let { outcome } = topic;
      if (item.doneOn && outcome !== 'done_between') outcome = 'done';
      if (!item.doneOn && outcome === 'done') outcome = 'ok';
      db.prepare('UPDATE topics SET outcome = ?, label = ?, progress = ?, used = ?, status = ? WHERE meeting_id = ? AND item_id = ?')
        .run(outcome, itemLabel(state, item), progress(item), usedPercent(item, today, awayRanges(state, item.engineerId)), statusOf(item, today), id, item.id);
      if (item.doneOn) db.prepare('UPDATE items SET done_reported = 1 WHERE id = ?').run(item.id);
    }

    db.prepare('UPDATE meetings SET closed = 1 WHERE id = ?').run(id);
    db.prepare('INSERT INTO meetings (engineer_id, date) VALUES (?, ?)').run(engineerId, nextMeetingDate(held, today));
  });
}

export function addAction(db, { engineerId, text: value }) {
  tx(db, () => {
    existing(db, 'engineers', engineerId);
    db.prepare('INSERT INTO actions (engineer_id, text, from_meeting_id) VALUES (?, ?, ?)')
      .run(engineerId, text(value, 'text', 'Tulis action item-nya.'), currentMeeting(db, engineerId).id);
  });
}

/** An action item that no closed meeting reports as done. */
function openAction(db, id) {
  const action = existing(db, 'actions', id);
  if (action.done_meeting_id) openMeeting(db, action.done_meeting_id);
  return action;
}

export function updateAction(db, { id, text: value, due, itemId }) {
  tx(db, () => {
    openAction(db, id);
    db.prepare('UPDATE actions SET text = ?, due = ?, item_id = ? WHERE id = ?')
      .run(text(value, 'text', 'Tulis action item-nya.'), optionalDate(due, 'due'), projectId(db, itemId, 'itemId'), id);
  });
}

export function toggleAction(db, { id, done }) {
  tx(db, () => {
    const action = openAction(db, id);
    db.prepare('UPDATE actions SET done_meeting_id = ? WHERE id = ?').run(done ? currentMeeting(db, action.engineer_id).id : null, id);
  });
}
