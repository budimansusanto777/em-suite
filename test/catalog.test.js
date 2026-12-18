import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InputError, openDb, tx } from '../server/db.js';
import { deleteOkr, saveEngineers, saveOkr, saveSemesters, saveTypes } from '../server/catalog.js';
import { readState } from '../server/state.js';

let db;
beforeEach(() => { db = openDb(':memory:'); });
const fails = (fn, field) => assert.throws(fn, (e) => e instanceof InputError && (field === undefined || e.field === field));
const S1 = { name: 'Semester 2 2026', start: '2026-07-01', end: '2026-12-31' };
const S2 = { name: 'Semester 1 2027', start: '2027-01-01', end: '2027-06-30' };

test('a new database has only three types', () => {
  const s = readState(db);
  assert.deepEqual(s.types.map((t) => [t.name, t.away, t.builtin]), [['OKR', false, true], ['Adhoc', false, false], ['Leave', true, false]]);
  for (const key of ['engineers', 'semesters', 'okrs', 'items', 'meetings', 'actions']) assert.deepEqual(s[key], []);
});

test('opening the same file twice keeps the data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ems-'));
  const path = join(dir, 'a.db');
  const first = openDb(path);
  saveOkr(first, { code: 'OKR-1', name: 'One', semesterId: null });
  first.close();
  const second = openDb(path);
  assert.equal(readState(second).types.length, 3);
  assert.equal(readState(second).okrs[0].name, 'One');
  second.close();
  rmSync(dir, { recursive: true });
});

test('a transaction is rolled back completely', () => {
  assert.throws(() => tx(db, () => {
    saveOkr(db, { code: 'OKR-1', name: 'One', semesterId: null });
    throw new Error('broken');
  }), /broken/);
  assert.deepEqual(readState(db).okrs, []);
});

test('a new engineer gets an open meeting', () => {
  saveEngineers(db, { list: [{ name: ' Engineer A ', active: true, meetingDate: '2026-12-15' }] });
  const s = readState(db);
  assert.deepEqual(s.engineers, [{ id: s.engineers[0].id, name: 'Engineer A', active: true, phabUsername: null }]);
  assert.equal(s.meetings.length, 1);
  assert.deepEqual(s.meetings[0], { id: s.meetings[0].id, engineerId: s.engineers[0].id, date: '2026-12-15', note: '', closed: false, topics: [] });
});

test('engineers left out of the list stay', () => {
  saveEngineers(db, { list: [{ name: 'A', active: true, meetingDate: '2026-12-15' }, { name: 'B', active: true, meetingDate: '2026-12-16' }] });
  const [a] = readState(db).engineers;
  saveEngineers(db, { list: [{ id: a.id, name: 'A2', active: false }] });
  assert.deepEqual(readState(db).engineers.map((e) => [e.name, e.active]), [['A2', false], ['B', true]]);
  assert.equal(readState(db).meetings.length, 2);
});

test('a new engineer without a 1 on 1 date is rejected', () => {
  fails(() => saveEngineers(db, { list: [{ name: 'A', active: true }] }), 'meetingDate');
  fails(() => saveEngineers(db, { list: [{ name: 'A', active: true, meetingDate: '2026-02-31' }] }), 'meetingDate');
  assert.deepEqual(readState(db).engineers, []);
});

test('overlapping or reversed semesters are rejected and the old list stays whole', () => {
  saveSemesters(db, { list: [S1] });
  const old = readState(db).semesters;
  fails(() => saveSemesters(db, { list: [...old, { ...S2, start: '2026-12-31' }] }), 'end');
  fails(() => saveSemesters(db, { list: [{ ...S1, end: '2026-06-01' }] }), 'end');
  assert.deepEqual(readState(db).semesters, old);
});

test('semesters are sorted and can be deleted when unused', () => {
  saveSemesters(db, { list: [S2, S1] });
  const [one, two] = readState(db).semesters;
  assert.equal(one.name, S1.name);
  saveOkr(db, { code: 'OKR-1', name: 'One', semesterId: one.id });
  fails(() => saveSemesters(db, { list: [two] }));
  saveSemesters(db, { list: [one] });
  assert.deepEqual(readState(db).semesters, [one]);
});

test('OKR codes are unique, ignoring case and spaces', () => {
  saveSemesters(db, { list: [S1, S2] });
  const [a, b] = readState(db).semesters;
  const id = saveOkr(db, { code: 'OKR-1', name: 'One', semesterId: a.id });
  fails(() => saveOkr(db, { code: 'okr-1 ', name: 'Two', semesterId: b.id }), 'code');
  saveOkr(db, { id, code: 'OKR-1', name: 'One renamed', semesterId: b.id });
  assert.deepEqual(readState(db).okrs, [{ id, code: 'OKR-1', name: 'One renamed', semesterId: b.id }]);
});

test('OKRs are sorted by the number in their code', () => {
  for (const n of [10, 2, 1]) saveOkr(db, { code: `OKR-${n}`, name: 'x', semesterId: null });
  assert.deepEqual(readState(db).okrs.map((o) => o.code), ['OKR-1', 'OKR-2', 'OKR-10']);
});

test('OKRs can be deleted, and a missing id is rejected', () => {
  const id = saveOkr(db, { code: 'OKR-1', name: 'One', semesterId: null });
  deleteOkr(db, { id });
  assert.deepEqual(readState(db).okrs, []);
  fails(() => deleteOkr(db, { id }));
  fails(() => saveOkr(db, { id, code: 'OKR-1', name: 'One', semesterId: null }));
});

test('the OKR type is locked, other types can change', () => {
  const [okr, adhoc, leave] = readState(db).types;
  fails(() => saveTypes(db, { list: [adhoc, leave] }));
  fails(() => saveTypes(db, { list: [{ ...okr, away: true }, adhoc, leave] }));
  saveTypes(db, { list: [{ ...okr, color: '#111111' }, { name: 'Training', color: '#8a4f7d', away: true }] });
  assert.deepEqual(readState(db).types.map((t) => [t.name, t.color, t.away]), [['OKR', '#111111', false], ['Training', '#8a4f7d', true]]);
});

test('a type color must be a color code', () => {
  const list = readState(db).types;
  fails(() => saveTypes(db, { list: [{ ...list[0], color: 'red;x:url(//a)' }, list[1], list[2]] }), 'color');
});

test('empty names are rejected', () => {
  fails(() => saveEngineers(db, { list: [{ name: '  ', active: true, meetingDate: '2026-12-15' }] }), 'name');
  fails(() => saveSemesters(db, { list: [{ ...S1, name: '' }] }), 'name');
  fails(() => saveOkr(db, { code: 'OKR-1', name: ' ', semesterId: null }), 'name');
  fails(() => saveOkr(db, { code: ' ', name: 'x', semesterId: null }), 'code');
  fails(() => saveTypes(db, { list: [...readState(db).types, { name: ' ', color: '#111111', away: false }] }), 'name');
});

test('deleted ids are not reused', () => {
  const id = saveOkr(db, { code: 'OKR-1', name: 'Old', semesterId: null });
  deleteOkr(db, { id });
  assert.notEqual(saveOkr(db, { code: 'OKR-2', name: 'New', semesterId: null }), id);
  fails(() => saveOkr(db, { id, code: 'OKR-1', name: 'Old', semesterId: null }));

  saveSemesters(db, { list: [S1] });
  const semester = readState(db).semesters[0].id;
  saveSemesters(db, { list: [S2] });
  assert.notEqual(readState(db).semesters[0].id, semester);

  const [okr, , leave] = readState(db).types;
  saveTypes(db, { list: [okr] });
  saveTypes(db, { list: [okr, { name: 'New', color: '#111111', away: false }] });
  assert.ok(readState(db).types[1].id > leave.id);
});

test('an obviously mistyped year is rejected', () => {
  fails(() => saveSemesters(db, { list: [{ ...S1, start: '0026-07-01' }] }), 'start');
  fails(() => saveSemesters(db, { list: [{ ...S1, end: '2226-12-31' }] }), 'end');
});
