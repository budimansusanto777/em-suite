import test from 'node:test';
import assert from 'node:assert/strict';
import { saveTypes } from '../server/catalog.js';
import { openDb } from '../server/db.js';
import { pinTask } from '../server/links.js';
import { readState } from '../server/state.js';
import { covers, defaultTurn, onCallTurns, turnSemester } from '../shared/phab.js';
import { rows } from '../public/js/forms.js';
import { pinForm } from '../public/js/phab.js';
import { renderUnmapped } from '../public/js/pages/unmapped.js';
import { emptyPhab, sampleState, TODAY } from './fixture.js';

const turn = (id, start, end, o = {}) => ({
  id, typeId: 4, okrId: null, title: '', engineerId: 1, start, plannedEnd: end, currentEnd: end, estimate: 5, doneOn: null,
  phabTask: null, phabChecklist: null, phabLast: null, priority: null, steps: [], history: [], holds: [], ...o,
});
const OCT = turn(21, '2026-10-12', '2026-10-16', { doneOn: '2026-10-16', steps: [{ id: 1, text: 'T900', done: true, phab: { task: 'T900' } }, { id: 2, text: 'Log', done: true }] });
const NOV = turn(22, '2026-11-09', '2026-11-13', { doneOn: '2026-11-13' });
const DEC = turn(23, '2026-12-14', '2026-12-18');
const row = (task, o = {}) => ({
  task, title: 'Double callbacks', statusName: 'Open', engineerId: 1, assigned: true, epic: null, createdOn: '2026-12-14', modifiedOn: '2026-12-14', ...o,
});

function withTurns() {
  const s = sampleState();
  s.types.push({ id: 4, name: 'On-call', color: '#336699', away: false, builtin: false, oncall: true });
  s.items.push(DEC, OCT, NOV, turn(24, '2027-01-11', '2027-01-15'));
  s.phab = { ...emptyPhab(), configured: true, readAt: new Date().toISOString(), notMapped: { outside: [row('T1101'), row('T1102', { engineerId: 2 })], noAssignee: [], hidden: [] } };
  return s;
}

test('default turn prefers the day the task was created', () => {
  const turns = [OCT, NOV, DEC].map((item) => ({ item }));
  assert.equal(defaultTurn(turns, '2026-12-14', TODAY).item, DEC);
  assert.equal(defaultTurn(turns, '2026-11-10', TODAY).item, NOV, 'created wins over running');
  assert.equal(defaultTurn(turns, '2026-12-01', '2026-12-15').item, DEC, 'running today');
  assert.equal(defaultTurn(turns, '2026-12-01', '2026-12-21').item, DEC, 'nearest');
  assert.equal(defaultTurn(turns, '2026-10-01', '2026-10-28').item, OCT, 'a tie goes to the earlier turn');
  assert.equal(defaultTurn([], '2026-12-01', TODAY), undefined);
  assert.deepEqual([covers(DEC, '2026-12-14'), covers(DEC, '2026-12-18'), covers(DEC, '2026-12-19')], [true, true, false]);
});

test('on-call turns of this semester only', () => {
  const s = withTurns();
  assert.deepEqual(onCallTurns(s, 1, TODAY).map(({ item, when, count }) => [item.id, when, count]), [[21, 'Past', 1], [22, 'Past', 0], [23, 'Running', 0]]);
  assert.deepEqual(onCallTurns(s, 2, TODAY), []);
  assert.equal(turnSemester(s, TODAY).id, 1);
  assert.equal(turnSemester(s, '2026-06-15'), undefined);
  assert.deepEqual(onCallTurns(s, 1, '2026-06-15').map((t) => [t.item.id, t.when]), [[21, 'Upcoming'], [22, 'Upcoming'], [23, 'Upcoming'], [24, 'Upcoming']], 'no semester holds today');
});

test('the on-call tick saves on work types only', () => {
  const db = openDb(':memory:');
  const types = () => readState(db).types.map(({ id, name, color, away, oncall }) => ({ id, name, color, away, oncall }));
  saveTypes(db, { list: [...types(), { name: 'On-call', color: '#336699', away: false, oncall: true }] });
  assert.deepEqual(types().map((t) => [t.name, t.oncall]), [['OKR', false], ['Adhoc', false], ['Leave', false], ['On-call', true]]);
  saveTypes(db, { list: types().map(({ oncall, ...t }) => t) });
  assert.equal(types().at(-1).oncall, true, 'a list without the tick keeps it');
  const list = types();
  assert.throws(() => saveTypes(db, { list: [...list, { name: 'Away call', color: '#336699', away: true, oncall: true }] }),
    { message: 'Only a work type can be on-call.', field: 'oncall', row: 4 });
  saveTypes(db, { list: list.map((t) => ({ ...t, oncall: false })) });
  assert.equal(types().at(-1).oncall, false);
  saveTypes(db, { list: list.map((t) => ({ ...t, oncall: t.name === 'On-call' })) });
  saveTypes(db, { list: list.map(({ oncall, ...t }) => (t.name === 'On-call' ? { ...t, away: true } : t)) });
  assert.deepEqual(types().at(-1), { ...list.at(-1), away: true, oncall: false }, 'a ticked work type turned away without the key loses the tick');
  db.close();
});

test("a task can be pinned to its owner's on-call turn, even a past one", () => {
  const db = openDb(':memory:');
  db.exec(`
    INSERT INTO engineers (name, phab_username, phab_phid) VALUES ('Ann', 'ann', 'PHID-USER-ann');
    INSERT INTO types (name, color, oncall) VALUES ('On-call', '#336699', 1);
    INSERT INTO items (id, type_id, title, engineer_id, start, planned_end, current_end, estimate, done_on) VALUES
      (1, 4, 'Turn', 1, '2026-12-07', '2026-12-11', '2026-12-11', 5, '2026-12-11');
    INSERT INTO steps (item_id, position, text) VALUES (1, 0, 'Write the log');
    INSERT INTO phab_tasks (id, phid, title, status, status_name, open, owner_phid, created_on, modified_on) VALUES
      (1101, 'PHID-TASK-1101', 'Double callbacks', 'open', 'Open', 1, 'PHID-USER-ann', '2026-12-08T03:00:00.000Z', '2026-12-10T03:00:00.000Z');`);
  pinTask(db, { task: 'T1101', itemId: 1 }, TODAY);
  assert.deepEqual(readState(db).items[0].steps.map((s) => s.phab?.task ?? s.text), ['Write the log', 'T1101']);
  db.close();
});

test('Add to On-call shows only with a turn', () => {
  const s = withTurns();
  const html = renderUnmapped(s, TODAY);
  assert.match(html, /data-act="pinOpen" data-v="T1101:oncall">Add to On-call</);
  assert.doesNotMatch(html, /T1102:oncall/);
  s.phab.notMapped = { outside: [], noAssignee: [row('T1005', { epic: 'T1000' })], hidden: [] };
  assert.doesNotMatch(renderUnmapped(s, TODAY), /oncall/, 'not for group B');
});

test('the popup checks the default turn', () => {
  const s = withTurns();
  const html = pinForm(s, 'T1101', 'oncall', TODAY);
  assert.match(html, /Add T1101 to On-call/);
  assert.match(html, /Engineer A's on-call turns this semester/);
  assert.match(html, /<input type="radio" name="itemId" value="23" checked required><span>14 Dec to 18 Dec<small>Running · 0 tasks · covers 14 Dec, when T1101 was created<\/small>/);
  assert.match(html, /value="21"><span>12 Oct to 16 Oct<small>Past · 1 task<\/small>/);
  assert.doesNotMatch(html, /value="24"/);
  assert.match(html, /<button class="btn main">Add to On-call<\/button>/);
  assert.match(pinForm(s, 'T1101', 'project', TODAY), /Add to project<\/button>/, 'the project path stays');
});

test('the types form has the on-call tick on work types, only when configured', () => {
  const s = withTurns();
  assert.match(rows.type(s, s.types[3]), /<label class="check"><input type="checkbox" data-field="oncall" aria-label="On-call On-call" checked>On-call<\/label>/);
  assert.match(rows.type(s, null), /<label class="check"><input type="checkbox" data-field="oncall" aria-label="On-call new type">On-call/);
  assert.match(rows.type(s, { ...s.types[2], oncall: true }), /<label class="check" hidden><input type="checkbox" data-field="oncall" aria-label="On-call Leave">/, 'hidden and not ticked on Unavailable');
  s.phab.configured = false;
  assert.doesNotMatch(rows.type(s, s.types[3]), /oncall/);
});
