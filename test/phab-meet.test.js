import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyPhab, hold, sampleState, TODAY } from './fixture.js';
import { doneDate, phabPrompt } from '../shared/phab.js';
import { finishForm } from '../public/js/forms.js';
import { lastLine, promptBox } from '../public/js/phab.js';
import { renderMeet } from '../public/js/pages/meet.js';

const step = (id, status, resolvedOn = null) => ({
  id, text: `Subtask ${id}`, done: status === 'resolved',
  phab: { task: id, status, statusName: status === 'resolved' ? 'Resolved' : 'Open', resolvedOn, modifiedOn: resolvedOn ?? '2026-12-14' },
});
const withSteps = (s, steps, phabLast = null) => {
  const item = s.items.find((i) => i.id === 1);
  Object.assign(item, { phabTask: 'T1000', phabChecklist: 'epic', steps, phabLast });
  return item;
};
const view = () => ({ engineerId: null, drafts: {}, newAction: '' });

test('all resolved prompts with the last date', () => {
  const item = withSteps(sampleState(), [step('T1001', 'resolved', '2026-12-08'), step('T1002', 'resolved', '2026-12-10')]);
  assert.deepEqual(phabPrompt(item, TODAY), { kind: 'resolved', on: '2026-12-10', count: 2 });
  item.steps[0].phab.resolvedOn = item.steps[1].phab.resolvedOn = null;
  item.phabLast = { on: '2026-12-11', task: 'T1002' };
  assert.equal(phabPrompt(item, TODAY).on, '2026-12-11');
  item.phabLast = null;
  assert.equal(phabPrompt(item, TODAY).on, TODAY);
});

test('quiet after seven days of ongoing work', () => {
  const item = withSteps(sampleState(), [step('T1001', 'open')], { on: '2026-12-08', task: 'T1001' });
  assert.deepEqual(phabPrompt(item, '2026-12-15'), { kind: 'quiet', days: 7, task: 'T1001' });
  item.phabLast.on = '2026-12-09';
  assert.equal(phabPrompt(item, '2026-12-15'), null);
});

test('no prompt for done or held work', () => {
  const done = withSteps(sampleState(), [step('T1001', 'resolved', '2026-12-10')], { on: '2026-12-01', task: 'T1001' });
  done.doneOn = '2026-12-11';
  assert.equal(phabPrompt(done, TODAY), null);
  const held = hold(withSteps(sampleState(), [step('T1001', 'open')], { on: '2026-12-01', task: 'T1001' }), 'blocked');
  assert.equal(phabPrompt(held, TODAY), null);
  assert.equal(phabPrompt(withSteps(sampleState(), [{ id: 1, text: 'x', done: true }]), TODAY), null);
});

test('prompt boxes and the last line', () => {
  const item = withSteps(sampleState(), [step('T1001', 'resolved', '2026-12-08'), step('T1002', 'resolved', '2026-12-10')], { on: '2026-12-10', task: 'T1002' });
  assert.match(promptBox(item, TODAY), /^<div class="box act">All 2 Phabricator steps are done, the last on 10 Dec\. Mark it done\?<\/div>$/);
  assert.match(promptBox(item, TODAY, true), /data-act="finishItem"[^>]*data-done="2026-12-10">Mark done/);
  const quiet = withSteps(sampleState(), [step('T1004', 'open')], { on: '2026-12-04', task: 'T1004' });
  assert.equal(promptBox(quiet, TODAY), '<div class="box"><b>No update in Phabricator for 11 days.</b> Last on 4 Dec, T1004</div>');
  assert.match(lastLine(quiet, TODAY), /Last update in Phabricator on 4 Dec, T1004/);
  assert.match(lastLine({ phabLast: { on: '2026-12-14', task: 'T1' } }, TODAY), /Phabricator yesterday, T1/);
  assert.match(lastLine({ phabLast: { on: TODAY, task: 'T1' } }, TODAY), /Phabricator today, T1/);
});

test('the 1 on 1 shows the list, last update and prompt', () => {
  const s = sampleState();
  s.phab = { ...emptyPhab(), configured: true };
  withSteps(s, [step('T1001', 'resolved', '2026-12-08'), step('T1002', 'resolved', '2026-12-10')], { on: '2026-12-10', task: 'T1002' });
  const html = renderMeet(s, view(), TODAY);
  assert.match(html, /Last update in Phabricator/);
  assert.match(html, /class="phab"/);
  assert.match(html, /All 2 Phabricator steps are done/);
  assert.match(html, /data-act="finishItem"[^>]*data-done="2026-12-10"/);
  s.phab.configured = false;
  assert.doesNotMatch(renderMeet(s, view(), TODAY), /Last update in Phabricator|All 2 subtasks/);
});

test('mark done from the prompt starts at the resolved date', () => {
  const item = withSteps(sampleState(), [step('T1001', 'resolved', '2026-12-10')]);
  assert.match(finishForm(item, TODAY, '2026-12-10'), /name="doneOn"[^>]*value="2026-12-10"/);
  assert.match(finishForm(item, TODAY), new RegExp(`name="doneOn"[^>]*value="${TODAY}"`));
});

test('count is the Phabricator steps, and manual steps must be done too', () => {
  const item = withSteps(sampleState(), [{ id: 1, text: 'Manual', done: true }, step('T1001', 'resolved', '2026-12-10')]);
  assert.deepEqual(phabPrompt(item, TODAY), { kind: 'resolved', on: '2026-12-10', count: 1 });
  item.steps[0].done = false;
  assert.equal(phabPrompt(item, TODAY), null);
});

test('the done date is capped by today and floored at the start', () => {
  const item = withSteps(sampleState(), [step('T1001', 'resolved', '2026-12-10')]);
  const p = phabPrompt(item, TODAY);
  item.start = '2026-12-12';
  assert.equal(doneDate(p, item, TODAY), '2026-12-12');
  assert.match(promptBox(item, TODAY, true), /data-done="2026-12-12"/);
  item.start = '2026-12-01';
  assert.equal(doneDate(p, item, TODAY), '2026-12-10');
  assert.equal(doneDate({ kind: 'resolved', on: '2027-01-01', count: 1 }, item, TODAY), TODAY);
  assert.equal(doneDate(null, item, TODAY), undefined);
});

test('resolved wins over quiet, and the quiet box shows in the 1 on 1', () => {
  const item = withSteps(sampleState(), [step('T1001', 'resolved', '2026-12-01')], { on: '2026-12-01', task: 'T1001' });
  assert.equal(phabPrompt(item, TODAY).kind, 'resolved');
  const s = sampleState();
  s.phab = { ...emptyPhab(), configured: true };
  withSteps(s, [step('T1004', 'open')], { on: '2026-12-04', task: 'T1004' });
  assert.match(renderMeet(s, view(), TODAY), /<div class="box"><b>No update in Phabricator for 11 days\./);
});

test('ticked steps count as done, and their tick date can be the last', () => {
  const ticked = { ...step('T1002', 'open'), done: true };
  ticked.phab.tickedOn = '2026-12-12';
  const item = withSteps(sampleState(), [step('T1001', 'resolved', '2026-12-08'), ticked], { on: '2026-12-10', task: 'T1002' });
  assert.deepEqual(phabPrompt(item, TODAY), { kind: 'resolved', on: '2026-12-12', count: 2 });
});
