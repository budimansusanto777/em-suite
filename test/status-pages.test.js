import test from 'node:test';
import assert from 'node:assert/strict';
import { editItemForm, itemDetail, itemForm, statusForm } from '../public/js/forms.js';
import { renderMeet } from '../public/js/pages/meet.js';
import { renderOkr } from '../public/js/pages/okr.js';
import { renderReport } from '../public/js/pages/report.js';
import { renderTimeline } from '../public/js/pages/timeline.js';
import { statusText } from '../public/js/ui.js';
import { hold, sampleState, TODAY } from './fixture.js';

/** Sample data with item `id` on hold. */
function held(id, kind, reason) {
  const state = sampleState();
  const item = hold(state.items.find((i) => i.id === id), kind, reason);
  return { state, item };
}
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
const bar = (html, id) => html.match(new RegExp(`<button class="bar[^>]*data-v="${id}".*?</button>`, 's'))?.[0] ?? '';

test('detail shows the status, reason and its button', () => {
  const { state, item } = held(1, 'blocked', 'Waiting for <vendor>');
  const html = itemDetail(state, item, TODAY);
  assert.match(html, /Blocked<\/span> since 9 Dec: Waiting for &lt;vendor&gt;/);
  assert.match(html, /data-act="status" data-v="1"/);
  assert.match(html, /data-act="target"/);
  assert.doesNotMatch(itemDetail(state, state.items.find((i) => i.id === 2), TODAY), /data-act="status"/);
});

test('deprio work does not offer a target change', () => {
  const { state, item } = held(1, 'deprio');
  const html = itemDetail(state, item, TODAY);
  assert.doesNotMatch(html, /data-act="(target|cancelTarget)"/);
  assert.match(statusText(state, item, TODAY), /On hold, not counted/);
  assert.doesNotMatch(itemForm(state, { start: TODAY, end: TODAY }), /<option value="1">OKR-1: Change the approval flow/);
  assert.match(editItemForm(state, item), /Edit work/);
});

test('status form names the automatic status and fills in the resumed target', () => {
  const { state, item } = held(10, 'deprio', 'Other focus');
  const html = statusForm(item, TODAY);
  assert.match(html, /Automatic, now Ongoing/);
  assert.match(html, /value="deprio" checked/);
  assert.match(html, /Other focus/);
  // Four weekdays of deprio, 9 to 14 December, added to the target of 18 December.
  assert.match(html, /name="to"[^>]*value="2026-12-24"/);
  assert.doesNotMatch(statusForm(state.items.find((i) => i.id === 1), TODAY), /name="to"/);
});

test('the resumed target is never in the past, and stays the same if deprio only started today', () => {
  const { item } = held(10, 'deprio');
  item.currentEnd = '2026-12-04';
  assert.match(statusForm(item, TODAY), /name="to"[^>]*value="2026-12-15"/);
  item.holds[0].from = TODAY;
  assert.match(statusForm(item, TODAY), /name="to"[^>]*value="2026-12-04"/);
});

test('push back from deprio is named on its own', () => {
  const state = sampleState(), item = state.items.find((i) => i.id === 10);
  item.currentEnd = '2026-12-23';
  item.history = [{ id: 9, from: '2026-12-18', to: '2026-12-23', reason: 'Deprio: x', causeItemId: null, causeAway: false, causeHold: 3, cancelled: false }];
  assert.match(statusText(state, item, TODAY), /Pushed back 3 workdays for deprio/);
  assert.doesNotMatch(statusText(state, item, TODAY), /class="late"/);
  assert.match(bar(renderTimeline(state, { semesterId: null }, '2026-12-18'), 10), /class="leave"/);
});

test('timeline does not count deprio', () => {
  const { state } = held(1, 'deprio');
  const html = renderTimeline(state, { semesterId: null }, TODAY);
  assert.match(heading(html), /^1 item slipped,/);
  assert.match(bar(html, 1), /class="rest"/);
  assert.match(bar(html, 1), /\(deprio\)/);
  assert.doesNotMatch(bar(html, 1), /class="over"/);
  assert.equal(html.match(/Free next week/g).length, 1);
  hold(state.items.find((i) => i.id === 3), 'deprio');
  assert.equal(renderTimeline(state, { semesterId: null }, TODAY).match(/Free next week/g).length, 2);
});

test('timeline marks blocked', () => {
  const { state } = held(4, 'blocked');
  assert.match(bar(renderTimeline(state, { semesterId: null }, TODAY), 4), /\(blocked\)/);
});

test('OKR page uses the deprio rules', () => {
  const { state } = held(1, 'deprio');
  const group = renderOkr(state, { semesterId: 1 }, TODAY).split('<section>').find((part) => part.includes('OKR-1 '));
  const [head] = group.split('<div class="row project');
  assert.match(head, /33%/);
  assert.match(head, /On track/);
  assert.match(group, />Deprio</);
});

test('1 on 1 shows the status and disables Slipped during deprio', () => {
  const { state } = held(1, 'deprio', 'Other focus');
  const view = { engineerId: 1, drafts: {}, newAction: '' };
  const html = renderMeet(state, view, TODAY);
  assert.match(html, /Deprio<\/span> since 9 Dec: Other focus/);
  assert.match(html, /data-act="status" data-v="1"/);
  assert.match(html, /data-act="target" data-v="1"[^>]*disabled/);
  state.meetings[1].topics[0].status = 'Blocked';
  assert.match(renderMeet(state, view, TODAY), /Change the approval flow: Slipped, Blocked, progress 25%/);
});

test('report shows the status and does not count the deprio period', () => {
  const { state } = held(1, 'deprio');
  const row = renderReport(state, {}, TODAY).split('<tr>').find((r) => r.includes('Change the approval flow'));
  assert.match(row, /Deprio, target 18 Dec/);
  assert.match(row, /6 days/); // 1 to 8 December.
});

test('deprio work whose target passed long ago still shows on the timeline', () => {
  const { state, item } = held(1, 'deprio');
  Object.assign(item, { start: '2026-09-01', plannedEnd: '2026-09-18', currentEnd: '2026-09-18', history: [] });
  const html = bar(renderTimeline(state, { semesterId: null }, TODAY), 1);
  assert.match(html, /class="rest"/);
  assert.doesNotMatch(html, /class="over"/);
});

test('leave inside a deprio period is not said to cut time', () => {
  const state = sampleState(), item = hold(state.items.find((i) => i.id === 10), 'deprio');
  Object.assign(item, { start: '2026-12-07' });
  item.holds[0].to = '2026-12-15';
  state.items = state.items.filter((i) => i === item || i.typeId !== 3);
  const type = state.types.find((t) => t.away);
  state.items.push({ ...item, id: 99, typeId: type.id, okrId: null, title: '', start: '2026-12-10', plannedEnd: '2026-12-11', currentEnd: '2026-12-11', holds: [], history: [] });
  assert.doesNotMatch(statusText(state, item, TODAY), /lost to time away/);
});

test('status form focuses the current choice', () => {
  assert.match(statusForm(held(1, 'deprio').item, TODAY), /value="deprio" checked autofocus/);
});
