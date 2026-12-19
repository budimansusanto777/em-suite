import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPhab, sampleState, TODAY } from './fixture.js';
import * as forms from '../public/js/forms.js';
import { pinForm, settingsForm } from '../public/js/phab.js';
import { renderTimeline } from '../public/js/pages/timeline.js';
import { renderUnmapped } from '../public/js/pages/unmapped.js';

const VIEW = { semesterId: null, weeks: 8 };
const find = (s, id) => s.items.find((i) => i.id === id);
const row = (task, o = {}) => ({
  task, title: `Task ${task}`, statusName: 'Open', engineerId: null, assigned: false, epic: null, createdOn: '2026-12-14', modifiedOn: '2026-12-14', ...o,
});
const STATUSES = [
  { value: 'open', name: 'Open', open: true }, { value: 'resolved', name: 'Resolved', open: false },
  { value: 'wontfix', name: 'Wontfix', open: false }, { value: 'invalid', name: 'Invalid', open: false },
];

/** Two of Engineer A's and B's tasks outside epics, and one subtask of T1000 with no assignee. */
function configured(notMapped = {}, phab = {}) {
  const s = sampleState();
  Object.assign(find(s, 1), { phabTask: 'T1000', phabChecklist: 'epic' });
  Object.assign(find(s, 10), { phabTask: 'T1000', phabChecklist: 'epic' });
  s.phab = {
    ...emptyPhab(), configured: true, readAt: new Date(Date.now() - 10 * 60000).toISOString(), statuses: STATUSES,
    ...phab,
    notMapped: {
      outside: [row('T1101', { engineerId: 1, assigned: true, statusName: 'In Progress' }), row('T1120', { engineerId: 2, assigned: true })],
      noAssignee: [row('T1005', { epic: 'T1000' })],
      hidden: [],
      ...notMapped,
    },
  };
  return s;
}
const rowOf = (html, task) => html.match(new RegExp(`<li><div><p><span class="tid">${task}</span>[\\s\\S]*?</li>`))?.[0] ?? '';
const radios = (html) => [...html.matchAll(/<input type="radio" name="itemId" value="(\d+)"/g)].map((m) => Number(m[1]));

test('the section counts and groups tasks', () => {
  const html = renderUnmapped(configured(), TODAY);
  assert.match(html, /^<section class="sec" id="unmapped">/);
  assert.match(html, /<h2[^>]*>3 Phabricator tasks not mapped<\/h2>/);
  assert.match(html, /Engineers' tasks outside linked epics <span class="count">2<\/span>/);
  assert.match(html, /Linked epic subtasks with no assignee <span class="count">1<\/span>/);
  assert.match(html, /Read 10 minutes ago · <button class="link" data-act="phabRefresh">Read again<\/button>/);
  assert.match(rowOf(html, 'T1101'), /Task T1101<\/p><p class="muted"><small>Engineer A · In Progress · created 14 Dec<\/small>/);
  assert.match(rowOf(html, 'T1005'), /Epic T1000 · No assignee · Open/);
  assert.ok(html.indexOf('T1101') < html.indexOf('T1120') && html.indexOf('T1120') < html.indexOf('T1005'));
});

test('a group with no rows is left out', () => {
  const html = renderUnmapped(configured({ noAssignee: [] }), TODAY);
  assert.match(html, /2 Phabricator tasks not mapped/);
  assert.doesNotMatch(html, /Linked epic subtasks/);
  assert.match(renderUnmapped(configured({ outside: [row('T1101', { engineerId: 1, assigned: true })], noAssignee: [] }), TODAY), /1 Phabricator task not mapped/);
});

test('Hide is a link and rows put actions in one column', () => {
  const html = renderUnmapped(configured(), TODAY);
  const rows = html.match(/<li>[\s\S]*?<\/li>/g);
  assert.equal(rows.length, 3);
  for (const r of rows) {
    assert.match(r, /<div class="acts">/);
    assert.match(r, /<button class="link"[^>]*data-act="hideTask"[^>]*>Hide<\/button><\/div><\/li>$/);
  }
  assert.match(rowOf(html, 'T1101'), /<button class="btn" data-act="pinOpen" data-v="T1101">Add to project<\/button>/);
  assert.match(rowOf(html, 'T1005'), /<button class="btn" data-act="pinOpen" data-v="T1005">Add to project<\/button>/);
  assert.match(rowOf(html, 'T1101'), /data-act="hideTask" data-v="T1101" aria-label="Hide T1101"/);
});

test('Add to project shows only when a project can take the task', () => {
  const s = configured();
  find(s, 4).doneOn = '2026-12-14'; // Engineer B's only manual project is done.
  find(s, 1).doneOn = find(s, 10).doneOn = '2026-12-14'; // Both projects on T1000 are done.
  const html = renderUnmapped(s, TODAY);
  assert.match(rowOf(html, 'T1101'), /data-act="pinOpen"/, 'Engineer A still has Remove old alerts');
  assert.doesNotMatch(rowOf(html, 'T1120'), /data-act="pinOpen"/);
  assert.doesNotMatch(rowOf(html, 'T1005'), /data-act="pinOpen"/);
});

test('hidden tasks sit in a details list with Unhide', () => {
  const hidden = [row('T1090', { engineerId: 2, assigned: true, hiddenOn: '2026-12-02' })];
  const html = renderUnmapped(configured({ hidden }), TODAY);
  assert.match(html, /<details><summary>Show 1 hidden task<\/summary><ul class="list">/);
  assert.match(rowOf(html, 'T1090'), /Engineer B · Open · hidden 2 Dec/);
  assert.match(rowOf(html, 'T1090'), /<button class="link" data-act="unhideTask" data-v="T1090" aria-label="Unhide T1090">Unhide<\/button>/);
  assert.doesNotMatch(renderUnmapped(configured(), TODAY), /<details>/);
  assert.match(renderUnmapped(configured({ hidden: [...hidden, row('T1091', { hiddenOn: '2026-12-03' })] }), TODAY), /Show 2 hidden tasks/);
});

test('nothing to map', () => {
  const html = renderUnmapped(configured({ outside: [], noAssignee: [] }), TODAY);
  assert.match(html, /0 Phabricator tasks not mapped/);
  assert.match(html, /<p class="box">Every open Phabricator task of your engineers is in a project<\/p>/);
  assert.doesNotMatch(html, /<ul/);
});

test('before the first read the section says it is reading', () => {
  const html = renderUnmapped(configured({ outside: [], noAssignee: [] }, { readAt: null }), TODAY);
  assert.match(html, /<h2[^>]*>Phabricator tasks not mapped<\/h2>/);
  assert.doesNotMatch(html, /0 Phabricator/);
  assert.match(html, /<p class="box">Reading open tasks from Phabricator…<\/p>/);
  assert.doesNotMatch(html, /Every open Phabricator task/);
});

test('not reachable shows the note above the last copy', () => {
  const s = configured({}, { error: 'Phabricator could not be reached.', readAt: new Date(Date.now() - 2 * 86400000).toISOString() });
  const html = renderUnmapped(s, TODAY);
  assert.match(html, /<p class="box off">Phabricator could not be reached. Checklist as read 2 days ago · <button class="link" data-act="phabRefresh">Read again<\/button><\/p>/);
  assert.ok(html.indexOf('box off') < html.indexOf('T1101'));
});

test('not rendered when not configured', () => {
  const s = configured();
  s.phab.configured = false;
  assert.equal(renderUnmapped(s, TODAY), '');
  const timeline = renderTimeline(s, VIEW, TODAY);
  assert.doesNotMatch(timeline, /id="unmapped"/);
  assert.match(timeline, /data-act="phabSettings">Phabricator</, 'Manage always offers the setting, so it can be turned on');
});

test('the Timeline shows the section after Unscheduled OKRs and Manage has Phabricator', () => {
  const html = renderTimeline(configured(), VIEW, TODAY);
  assert.ok(html.indexOf('Unscheduled OKRs') < html.indexOf('id="unmapped"'));
  assert.match(html, /<li><button class="link" data-act="phabSettings">Phabricator<\/button><\/li><\/ul><\/details>/);
});

test('pin popup lists only the allowed projects', () => {
  const s = configured();
  find(s, 10).doneOn = '2026-12-14';
  const b = pinForm(s, 'T1005', 'project');
  assert.match(b, /^<form data-form="pin" data-id="T1005">/);
  assert.match(b, /<h2 id="dlgT">Add T1005 to a project<\/h2>/);
  assert.deepEqual(radios(b), [1], 'open projects on T1000 only');
  assert.match(b, /<label class="turn"><input type="radio" name="itemId" value="1" checked required><span>Engineer A, OKR-1: Change the approval flow<small>2 of 4 · target 18 Dec<\/small><\/span><\/label>/);
  assert.match(b, /<p class="muted"><small>T1005 becomes a step on that project's checklist. Phabricator is not changed.<\/small><\/p>/);
  assert.match(b, /<button class="btn main">Add to project<\/button>/);

  const a = pinForm(s, 'T1101', 'project');
  assert.deepEqual(radios(a), [3], "Engineer A's open manual OKR projects: not the epic one, not Adhoc");
  assert.match(a, /value="3" checked required><span>Engineer A, OKR-4: Remove old alerts<small>No checklist · target 8 Jan<\/small>/);
  assert.match(a, /T1101 becomes a step on that project's checklist/);
  assert.deepEqual(radios(pinForm(s, 'T1120', 'project')), [4]);
  assert.equal(pinForm(s, 'T9999', 'project'), '', 'a row that left Not mapped opens nothing');
});

test('a form escapes its id', () => {
  assert.match(forms.form('pin', 'T1"<', '', 'Add'), /^<form data-form="pin" data-id="T1&quot;&lt;">/);
});

const VIEW_ON = {
  enabled: true, problem: null,
  url: { value: '', from: 'arcrc', shown: 'https://p.example.com/api/' },
  token: { saved: false, from: 'arcrc' },
  cert: { value: '', from: 'arcrc', shown: '/home/me/me.crt' },
  key: { value: '', from: null, shown: '' },
};

test('settings list closed statuses with the done ones ticked', () => {
  const s = configured({}, { doneStatuses: ['resolved', 'invalid'] });
  const html = settingsForm(s, VIEW_ON);
  assert.match(html, /^<form data-form="phabSettings" data-id="">/);
  assert.match(html, /<h2 id="dlgT">Phabricator<\/h2>/);
  assert.match(html, /<legend>Statuses that count as done<\/legend>/);
  const boxes = [...html.matchAll(/<input type="checkbox" name="done" value="(\w+)"( checked)?>/g)].map((m) => [m[1], Boolean(m[2])]);
  assert.deepEqual(boxes, [['resolved', true], ['wontfix', false], ['invalid', true]]);
  assert.match(html, /<button class="btn main">Save<\/button>/);
});

test('settings: off shows only the switch, and the fields stay in the form for later', () => {
  const s = configured();
  s.phab.configured = false;
  const html = settingsForm(s, { ...VIEW_ON, enabled: false });
  assert.match(html, /<label class="check setting"><input type="checkbox" name="enabled"><span>Read tasks from Phabricator<\/span><\/label>/);
  assert.match(html, /<div class="fields" id="phabFields" hidden>/);
  assert.doesNotMatch(html, /Statuses that count as done/);
});

test('settings: empty fields show what ~/.arcrc gives, and the token is never filled in', () => {
  const html = settingsForm(configured(), { ...VIEW_ON, token: { saved: true, from: 'saved' } });
  assert.match(html, /<input type="checkbox" name="enabled" checked>/);
  assert.match(html, /<div class="fields" id="phabFields">/);
  assert.match(html, /Address <span class="src">from ~\/\.arcrc<\/span><input type="url" name="url" value="" placeholder="https:\/\/p\.example\.com\/api\/"/);
  assert.match(html, /<input type="password" name="token" value="" placeholder="Saved\. Type a new one to replace it\." autocomplete="off">/);
  assert.match(html, /name="cert" value="" placeholder="\/home\/me\/me\.crt"/);
  assert.match(html, /<div class="box ok" role="status"><b>Connected<\/b> Read 10 minutes ago<\/div>/);
});

test('settings: environment values are locked, and a failed check or problem is shown', () => {
  const view = { ...VIEW_ON, url: { value: '', from: 'env', shown: 'https://env.example.com' }, token: { saved: false, from: 'env' } };
  const locked = settingsForm(configured(), view);
  assert.match(locked, /<input type="url" name="url" value="" placeholder="https:\/\/env\.example\.com" disabled><small>Set by PHABRICATOR_URL<\/small>/);
  assert.match(locked, /name="token" value="" placeholder="Set by PHABRICATOR_TOKEN" autocomplete="off" disabled>/);
  const failed = settingsForm(configured(), VIEW_ON, { connected: false, message: 'Phabricator sent a sign-in page.<b>' });
  assert.match(failed, /<div class="box bad" role="alert"><b>Not connected<\/b> Phabricator sent a sign-in page\.&lt;b&gt;<\/div>/);
  const s = configured();
  s.phab.configured = false;
  const problem = settingsForm(s, { ...VIEW_ON, problem: 'No address or Conduit token yet.' });
  assert.match(problem, /<div class="box bad" role="alert"><b>Not set up<\/b> No address or Conduit token yet\.<\/div>/);
});
