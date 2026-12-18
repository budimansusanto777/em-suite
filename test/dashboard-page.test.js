import test from 'node:test';
import assert from 'node:assert/strict';
import { renderDashboard } from '../public/js/pages/dashboard.js';
import { emptyState, hold, sampleState, TODAY } from './fixture.js';

const VIEW = { semesterId: 1, engineerId: null, filter: null };
const render = (state, view) => renderDashboard(state, { ...VIEW, ...view }, TODAY);
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
const count = (html, key) => Number(html.match(new RegExp(`data-act="dashFilter" data-v="${key}"[^>]*>.*?<b[^>]*>(\\d+)</b>`))[1]);
const ids = (html) => [...html.matchAll(/data-act="detail" data-v="(\d+)"/g)].map((m) => Number(m[1]));
/** Items in the table, and those in the list that needs attention. */
const rows = (html) => ids(html.split('<table>')[1] ?? '');
const urgent = (html) => ids(html.split('<table>')[0]);

test('overall numbers, OKR projects only', () => {
  const html = render(sampleState());
  // Steps: 2/3, 2/4, 1/3, 1/3. Item 3 has no checklist. Adhoc items 2 and 5 are left out.
  assert.equal(heading(html), 'Progress 46%, 1 project slipped, 2 behind');
  assert.match(html, /6 of 13 checklist steps done\. 1 project without a checklist not counted yet\. 1 OKR without a project yet\./);
  assert.deepEqual(['Done', 'Ongoing', 'Blocked', 'Not started', 'Deprio'].map((k) => count(html, k)), [0, 4, 0, 1, 0]);
  assert.deepEqual(rows(html).sort(), [1, 10, 3, 4, 6]);
});

test('what needs attention shows at the top, slipped first, with its reason', () => {
  const html = render(sampleState());
  assert.deepEqual(urgent(html), [1, 6, 4]);
  assert.match(html, /Pushed back by Adhoc: Fix the daily report/);
  assert.match(html, /Only 1 of 3 steps done, time used 64%/);
  assert.ok(html.indexOf('board alert') < html.indexOf('<table>'));
});

test('the blocked reason shows in the attention list, and a cancelled push does not', () => {
  const state = sampleState(), item = state.items.find((i) => i.id === 1);
  hold(item, 'blocked', 'Waiting for <vendor>');
  item.history[0].cancelled = true;
  const list = render(state).split('<table>')[0];
  assert.match(list, /Blocked since 9 Dec: Waiting for &lt;vendor&gt;/);
  assert.doesNotMatch(list, /Pushed back by Adhoc/);
});

test('without problems, there is no attention list', () => {
  const state = sampleState();
  state.items = state.items.filter((i) => i.id === 10);
  assert.equal(heading(render(state)), 'Progress 33%, nothing behind');
  assert.deepEqual(urgent(render(state)), []);
});

test('deprio is left out of the percent, behind and slipped', () => {
  const state = sampleState();
  hold(state.items.find((i) => i.id === 1), 'deprio', 'Other <focus>');
  const html = render(state);
  assert.equal(heading(html), 'Progress 44%, 2 projects behind');
  assert.deepEqual(['Deprio', 'Ongoing'].map((k) => count(html, k)), [1, 3]);
  assert.deepEqual(urgent(html), [6, 4]);
  assert.match(html, /1 deprio project not counted/);
  assert.match(html, /Other &lt;focus&gt;, since 9 Dec/);
});

test('filtering the table by status', () => {
  assert.deepEqual(rows(render(sampleState(), { filter: 'Not started' })), [3]);
  assert.match(render(sampleState(), { filter: 'Blocked' }), /No projects with this status/);
  assert.match(render(sampleState(), { filter: 'Ongoing' }), /data-v="Ongoing" aria-pressed="true"/);
});

test('filtering by engineer changes all numbers', () => {
  const html = render(sampleState(), { engineerId: 3 });
  assert.equal(heading(html), 'Progress 50%, 1 project behind');
  assert.deepEqual(rows(html).sort(), [10, 6]);
  assert.doesNotMatch(html, /OKR without a project yet/);
});

test('the bars per engineer use the same scale and show their counts', () => {
  const html = render(sampleState());
  assert.deepEqual([...html.matchAll(/class="stack thin" style="width:([\d.]+)%"/g)].map((m) => Number(m[1])), [100, 50, 100]);
  assert.match(html, /Engineer A.*1 Ongoing, 1 Not started/s);
});

test('a deleted semester or engineer falls back to all', () => {
  const html = render(sampleState(), { semesterId: 99, engineerId: 99 });
  assert.equal(rows(html).length, 5);
  assert.match(html, /2 OKRs without a project yet/);
});

test('no projects yet', () => {
  assert.equal(heading(render(emptyState(), { semesterId: null })), 'No OKR projects yet');
  assert.equal(heading(render(sampleState(), { semesterId: 2 })), 'No projects in this selection');
  assert.doesNotMatch(render(emptyState(), { semesterId: null }), /NaN|undefined/);
});

test('all projects without a checklist: progress cannot be counted', () => {
  const state = sampleState();
  state.items.forEach((i) => { i.steps = []; });
  assert.match(heading(render(state)), /^Progress cannot be counted yet, /);
});

test('projects of each engineer sort by priority', () => {
  const state = sampleState();
  assert.deepEqual(rows(render(state, { engineerId: 1 })), [1, 3]);
  state.items.find((i) => i.id === 3).priority = 'high';
  const html = render(state, { engineerId: 1 });
  assert.deepEqual(rows(html), [3, 1]);
  assert.match(html, /<td>High<\/td>.*<td>Normal<\/td>/s);
});
