import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPhab, sampleState, TODAY } from './fixture.js';
import * as forms from '../public/js/forms.js';
import { epicPreview, phabSteps, readAgain, readNote } from '../public/js/phab.js';
import { stepList } from '../public/js/ui.js';

const find = (s, id) => s.items.find((i) => i.id === id);
const input = (html, name) => html.match(new RegExp(`<(input|select|textarea)[^>]*name="${name}"[^>]*>`))?.[0] ?? '';
const NOW = Date.parse('2026-12-15T09:00:00.000Z');
const ago = (minutes) => new Date(NOW - minutes * 60000).toISOString();

const configured = (s = sampleState(), phab = {}) => ({ ...s, phab: { ...emptyPhab(), configured: true, readAt: ago(10), ...phab } });

const phabStep = (id, text, status, statusName, resolvedOn = null) => ({
  id, text, done: status === 'resolved', phab: { task: id, status, statusName, resolvedOn, modifiedOn: resolvedOn ?? '2026-12-14' },
});

/** Project 1 follows epic T1000, and project 10 of Engineer C follows it too. */
function withEpic(s) {
  Object.assign(find(s, 1), {
    phabTask: 'T1000', phabChecklist: 'epic',
    steps: [phabStep('T1001', 'VA table schema', 'resolved', 'Resolved', '2026-12-04'), phabStep('T1004', 'Retry failed callbacks', 'inprogress', 'In Progress')],
  });
  Object.assign(find(s, 10), { phabTask: 'T1000', phabChecklist: 'epic', steps: [phabStep('T1002', 'Bank callback endpoint', 'open', 'Open')] });
  return s;
}

const checklist = (html) => html.slice(html.indexOf('<ul class="phab"'), html.indexOf('</ul>', html.indexOf('<ul class="phab"')));

test('engineer rows ask for the username only when configured', () => {
  const s = sampleState();
  s.engineers[0].phabUsername = 'engineer.a';
  assert.doesNotMatch(forms.rows.engineer(s, s.engineers[0]), /Phabricator username/);
  assert.doesNotMatch(forms.rows.engineer(s, null, TODAY), /Phabricator username/);
  const on = configured(s);
  assert.match(forms.rows.engineer(on, on.engineers[0]), /<label class="f">Phabricator username<input[^>]*data-field="phabUsername"[^>]*value="engineer\.a"/);
  assert.match(forms.rows.engineer(on, on.engineers[1]), /data-field="phabUsername"[^>]*value=""/);
  assert.match(forms.rows.engineer(on, null, TODAY), /<label class="f">Phabricator username<input[^>]*data-field="phabUsername"/);
});

test('nothing Phabricator renders when not configured', () => {
  const s = withEpic(sampleState()), none = /Phabricator username|name="epic"|From Phabricator/;
  assert.doesNotMatch(forms.itemForm(s, { okrId: 1, start: TODAY, end: TODAY }), none);
  assert.doesNotMatch(forms.itemForm(s, { start: TODAY, end: TODAY }), none);
  for (const id of [1, 5, 6]) {
    assert.doesNotMatch(forms.editItemForm(s, find(s, id)), none);
    assert.doesNotMatch(forms.itemDetail(s, find(s, id), TODAY, NOW), none);
  }
  assert.doesNotMatch(forms.editItemForm(s, find(s, 6)), /name="checklist"/);
  assert.doesNotMatch(forms.rows.engineer(s, s.engineers[0]), none);
});

test('the project form has an Epic field when configured', () => {
  const html = forms.itemForm(configured(), { okrId: 1, start: TODAY, end: TODAY });
  assert.match(input(html, 'epic'), /placeholder="T12345"/);
  assert.match(html, /<label class="f" id="epicF">Epic<input name="epic"/);
  assert.match(html, /<div id="epicPreview" class="box" hidden><\/div>/);
  assert.ok(html.indexOf('name="epic"') < html.indexOf('name="title"'), 'Epic is above Work name');
  const s = configured();
  s.okrs = [];
  assert.equal(input(forms.itemForm(s, { start: TODAY, end: TODAY }), 'epic'), '', 'no OKR type, so no epic');
});

test('an epic project\'s detail lists Phabricator steps with their status', () => {
  const s = withEpic(configured()), html = forms.itemDetail(s, find(s, 1), TODAY, NOW);
  assert.match(html, /From Phabricator, T1000, 1 of 2 done/);
  assert.match(html, /Read 10 minutes ago · <button class="link" data-act="phabRefresh">Read again<\/button>/);
  assert.match(checklist(html), /<span class="tid">T1001<\/span> VA table schema<\/span><\/label><span class="tag res">Resolved 4 Dec<\/span>/);
  assert.match(checklist(html), /<span class="tag prog">In Progress<\/span>/);
  assert.doesNotMatch(html, /Change task number/);
  assert.match(html, /Also on T1000: Engineer C, 0 of 1/);
  assert.doesNotMatch(html, /see Not mapped/);
});

test('detail links to Not mapped when the epic has subtasks with no engineer', () => {
  const row = (task, epic) => ({ task, title: 'x', statusName: 'Open', engineerId: null, assigned: false, epic, createdOn: TODAY, modifiedOn: TODAY });
  const s = withEpic(configured(sampleState(), { notMapped: { outside: [], hidden: [], noAssignee: [row('T1005', 'T1000'), row('T1006', 'T1000'), row('T2001', 'T2000')] } }));
  assert.match(forms.itemDetail(s, find(s, 1), TODAY, NOW), /2 subtasks with no engineer, <button class="link" data-act="seeUnmapped">see Not mapped<\/button>/);
});

test('detail shows the not reachable note', () => {
  const s = withEpic(configured(sampleState(), { error: 'Phabricator could not be reached.', readAt: ago(2 * 24 * 60) }));
  assert.match(forms.itemDetail(s, find(s, 1), TODAY, NOW), /Phabricator could not be reached\. Checklist as read 2 days ago/);
});

test('edit form of an epic project has no checklist textarea', () => {
  const s = withEpic(configured()), html = forms.editItemForm(s, find(s, 1));
  assert.equal(input(html, 'steps'), '');
  assert.match(input(html, 'epic'), /value="T1000"/);
  assert.match(html, /<option value="manual">Manual<\/option><option value="epic" selected>From T1000's subtasks<\/option>/);
  assert.match(input(html, 'description'), /textarea/);
});

test('edit form offers the checklist source only when a task is set', () => {
  const s = configured();
  const okr = forms.editItemForm(s, find(s, 1));
  assert.match(input(okr, 'epic'), /value="T1"/);
  assert.match(okr, /<option value="manual" selected>Manual<\/option><option value="epic">From T1's subtasks<\/option>/);
  assert.match(input(okr, 'steps'), /textarea/);
  const adhoc = forms.editItemForm(s, find(s, 5));
  assert.equal(input(adhoc, 'epic'), '', 'epic is for OKR projects only');
  assert.match(adhoc, /<option value="task">From T3<\/option>/);
  const bare = forms.editItemForm(s, find(s, 4));
  assert.match(input(bare, 'epic'), /value=""/);
  assert.equal(input(bare, 'checklist'), '');
});

test('readNote picks the unit', () => {
  const note = (readAt, error = null) => readNote(configured(sampleState(), { readAt, error }), NOW);
  assert.equal(note(ago(10)), 'Read 10 minutes ago');
  assert.equal(note(ago(3 * 60)), 'Read 3 hours ago');
  assert.equal(note(ago(2 * 24 * 60)), 'Read 2 days ago');
  assert.equal(note(ago(1)), 'Read 1 minute ago');
  assert.equal(note(ago(0.5)), 'Read just now');
  assert.equal(note(ago(0.5), 'Phabricator could not be reached.'), 'Phabricator could not be reached. Checklist as read just now');
  assert.equal(note(null), 'Not read yet');
  assert.equal(note(ago(2 * 24 * 60), 'Phabricator could not be reached.'), 'Phabricator could not be reached. Checklist as read 2 days ago');
});

test('readAgain is a link button', () => {
  assert.equal(readAgain(), '<button class="link" data-act="phabRefresh">Read again</button>');
});

test('a mixed list gives manual and Phabricator steps their own checkboxes', () => {
  const s = sampleState(), item = find(s, 2);
  item.steps.push(phabStep('T1101', 'Double callbacks', 'open', 'Open'));
  const html = stepList(item);
  assert.equal(html, phabSteps(item));
  assert.equal(html.match(/data-act="check"/g).length, 2);
  assert.equal(html.match(/data-act="tickPhab"/g).length, 1);
  assert.match(html, /<span class="tid">T1101<\/span> Double callbacks<\/span><\/label><span class="tag">Open<\/span>/);
  assert.doesNotMatch(html, /data-v="T1101"/);
  assert.match(stepList(find(s, 1)), /<ul class="steps">/, 'manual lists stay as they are');
});

test('the epic preview counts subtasks and names the checklist', () => {
  const s = configured(), found = { task: 'T1000', title: 'Migrate payments', statusName: 'Open', counts: [{ username: 'engineer.a', count: 3 }, { username: 'engineer.b', count: 2 }, { username: null, count: 1 }] };
  s.engineers[0].phabUsername = 'Engineer.A';
  const html = epicPreview(s, found, 1);
  assert.match(html, /<p><b>T1000 Migrate payments<\/b><\/p><p class="muted">Open · 6 subtasks: engineer\.a 3, engineer\.b 2, no assignee 1<\/p>/);
  assert.match(html, /Checklist: 3 subtasks assigned to Engineer\.A/);
  assert.match(epicPreview(s, found, 2), /Engineer B has no Phabricator username, so the checklist stays empty/);
  s.engineers[2].phabUsername = 'engineer.c';
  assert.match(epicPreview(s, found, 3), /Checklist: 0 subtasks assigned to engineer\.c/);
});

test('an epic project with no subtasks for its engineer says why', () => {
  const s = withEpic(configured());
  find(s, 1).steps = [];
  assert.match(forms.itemDetail(s, find(s, 1), TODAY, NOW), /Engineer A has no Phabricator username, so the checklist stays empty/);
  s.engineers[0].phabUsername = 'engineer.a';
  assert.match(forms.itemDetail(s, find(s, 1), TODAY, NOW), /T1000 has no subtask assigned to engineer\.a yet/);
});

test('with Phabricator off a project shows nothing about it, linked or not', () => {
  const s = withEpic(sampleState());
  find(s, 1).steps = []; // What readState sends for a linked project while Phabricator is off.
  for (const id of [1, 6]) assert.doesNotMatch(forms.itemDetail(s, find(s, id), TODAY, NOW), /Phabricator|task number|data-act="phab"/);
  const on = configured(withEpic(sampleState()));
  assert.match(forms.itemDetail(on, find(on, 6), TODAY, NOW), /Change task number/, 'on, a plain link can still change');
});

test('the Edit checklist text leaves out Phabricator steps', () => {
  const s = configured(), item = find(s, 2);
  item.steps.push(phabStep('T1101', 'Double callbacks', 'open', 'Open'));
  const html = forms.editItemForm(s, item);
  assert.match(html, /<textarea name="steps"[^>]*>Find the cause\nFix the query<\/textarea>/);
  assert.doesNotMatch(html, /Double callbacks/);
});

test('the manual checklist field has its own id, so it can be hidden alone', () => {
  const html = forms.itemForm(configured(), { okrId: 1, start: TODAY, end: TODAY });
  assert.match(html, /<label class="f" id="stepsF">Checklist \(optional\)<textarea name="steps"/);
});

test('readNote names a Phabricator that is too old', () => {
  const note = (readAt) => readNote(configured(sampleState(), { readAt, error: 'This Phabricator is too old for EM-Suite.' }), NOW);
  assert.equal(note(null), 'This Phabricator is too old for EM-Suite');
  assert.equal(note(ago(10)), 'This Phabricator is too old for EM-Suite. Checklist as read 10 minutes ago');
});

const REMOVE = (task) => `<button class="link" data-act="unpin" data-v="${task}" aria-label="Remove ${task} from this schedule">Remove</button>`;

test('a task added by hand can be removed in the detail, a leaf and the own task cannot', () => {
  const s = withEpic(configured()), epicItem = find(s, 1);
  epicItem.steps.push({ ...phabStep('T1009', 'Added by hand', 'open', 'Open'), phab: { ...phabStep('T1009', '', 'open', 'Open').phab, pinned: true } });
  const html = forms.itemDetail(s, epicItem, TODAY, NOW);
  assert.ok(html.includes(REMOVE('T1009')));
  assert.equal(html.match(/data-act="unpin"/g).length, 1, 'epic leaves have no Remove');
  const manual = find(s, 2);
  manual.steps.push({ ...phabStep('T1101', 'Double callbacks', 'open', 'Open'), phab: { ...phabStep('T1101', '', 'open', 'Open').phab, pinned: true } });
  assert.ok(forms.itemDetail(s, manual, TODAY, NOW).includes(REMOVE('T1101')));
  const own = find(s, 5);
  Object.assign(own, { phabTask: 'T3', phabChecklist: 'task', steps: [phabStep('T3', 'Own task', 'open', 'Open')] });
  assert.doesNotMatch(forms.itemDetail(s, own, TODAY, NOW), /data-act="unpin"/);
});

test('without settings a task added by hand has no Remove', () => {
  const s = sampleState(), manual = find(s, 2);
  manual.steps.push({ ...phabStep('T1101', 'Double callbacks', 'open', 'Open'), phab: { ...phabStep('T1101', '', 'open', 'Open').phab, pinned: true } });
  assert.doesNotMatch(forms.itemDetail(s, manual, TODAY, NOW), /data-act="unpin"/);
  assert.doesNotMatch(stepList(manual), /data-act="unpin"/, 'lists outside the detail stay read only');
});

test('Phabricator steps have a checkbox: locked when Resolved there, free otherwise', () => {
  const s = withEpic(configured());
  const item = find(s, 1);
  item.steps.push({ ...phabStep('T1006', 'Ticked by hand', 'open', 'Open'), done: true });
  item.steps.at(-1).phab.tickedOn = '2026-12-14';
  const list = checklist(forms.itemDetail(s, item, TODAY, NOW));
  assert.match(list, /<input type="checkbox" data-act="tickPhab" data-v="1:T1001" checked disabled aria-label="T1001 is Resolved in Phabricator">/);
  assert.match(list, /<input type="checkbox" data-act="tickPhab" data-v="1:T1004">/);
  assert.match(list, /<input type="checkbox" data-act="tickPhab" data-v="1:T1006" checked>/);
  assert.match(list, /<span class="tag res">Ticked 14 Dec<\/span>/);
  assert.match(list, /<span class="tag res">Resolved 4 Dec<\/span>/);
});
