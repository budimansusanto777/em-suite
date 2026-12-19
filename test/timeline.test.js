import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, leaveShifted, sampleState, TODAY } from './fixture.js';
import { renderTimeline, timelineRange } from '../public/js/pages/timeline.js';
import { editItemForm } from '../public/js/forms.js';
import { statusText } from '../public/js/ui.js';

const VIEW = { semesterId: null };
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
/** The markup of one timeline bar. */
const bar = (html, id) => html.match(new RegExp(`<button class="(?:bar|away)[^>]*data-v="${id}".*?</button>`, 's'))?.[0] ?? '';
/** The markup of one engineer's row. */
const row = (html, name) => html.split('<div class="who">').find((part) => part.includes(`>${name}<`)) ?? '';

test('the timeline heading names the state today', () => {
  assert.equal(heading(renderTimeline(sampleState(), VIEW, TODAY)), '2 items slipped, 2 behind');
});

test('the heading when everything is on track or there is no work yet', () => {
  const s = sampleState();
  s.items = s.items.filter((i) => i.id === 10);
  assert.equal(heading(renderTimeline(s, VIEW, TODAY)), 'All work on track');
  s.items = [];
  assert.equal(heading(renderTimeline(s, VIEW, TODAY)), 'No work scheduled yet');
});

test('an engineer free next week is marked on their row', () => {
  const html = renderTimeline(sampleState(), VIEW, TODAY);
  assert.match(row(html, 'Engineer C'), /Free next week/);
  assert.doesNotMatch(row(html, 'Engineer A'), /Free next week/);
});

test('default range, four weeks, and semester', () => {
  const s = sampleState();
  assert.deepEqual(timelineRange({ semesterId: null }, s, TODAY), { start: '2026-11-30', days: 56 });
  assert.deepEqual(timelineRange({ semesterId: null, weeks: 4 }, s, TODAY), { start: '2026-12-07', days: 28 });
  assert.deepEqual(timelineRange({ semesterId: 1 }, s, TODAY), { start: '2026-06-29', days: 189 });
  assert.deepEqual(timelineRange({ semesterId: 99 }, s, TODAY), { start: '2026-11-30', days: 56 });
});

test('the range picker marks the one in use', () => {
  const s = sampleState();
  assert.match(renderTimeline(s, VIEW, TODAY), /<option value="w8" selected>/);
  assert.match(renderTimeline(s, { semesterId: null, weeks: 4 }, TODAY), /<option value="w4" selected>/);
  assert.match(renderTimeline(s, { semesterId: 2 }, TODAY), /<option value="2" selected>Semester 1 2027/);
});

test('settings live in the header on every page, not in the Timeline', () => {
  const header = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8').match(/<header>.*?<\/header>/s)[0];
  const menu = header.match(/<details class="menu" id="settings"><summary class="hbtn">Settings<\/summary>.*?<\/details>/s)[0];
  assert.deepEqual([...menu.matchAll(/data-act="(\w+)"/g)].map((m) => m[1]), ['engineers', 'semesters', 'types', 'phabSettings', 'theme']);
  assert.match(menu, /<button type="button" class="link switch" id="theme" data-act="theme" role="switch" aria-checked="false"><span>Dark mode<\/span>/);
  assert.doesNotMatch(renderTimeline(sampleState(), VIEW, TODAY), /class="menu"|Manage/);
});

test('semester boundaries stay visible', () => {
  const html = renderTimeline(sampleState(), VIEW, TODAY);
  assert.equal(html.match(/class="sem"/g).length, 2);
  assert.equal(html.match(/class="semline"/g).length, 3); // One per engineer, at 1 January.
});

test('user text does not become HTML', () => {
  const s = sampleState();
  s.engineers[0].name = '<img src=x onerror=alert(1)>"';
  s.items[1].title = '</span><script>x</script>';
  s.okrs[4].name = '<img src=y>';
  s.semesters[0].name = '<img src=z>';
  s.types[1].name = '<img src=t>';
  const html = renderTimeline(s, VIEW, TODAY) + editItemForm(s, s.items[1]);
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /&lt;script&gt;/);
});

test('without engineers, the timeline is replaced by a prompt', () => {
  const html = renderTimeline(emptyState(), VIEW, TODAY);
  assert.equal(heading(html), 'No engineers yet');
  assert.match(html, /data-act="engineers"/);
  assert.doesNotMatch(html, /class="track"/);
});

test('inactive engineers are not shown or counted', () => {
  const s = sampleState();
  s.engineers[1].active = false;
  const html = renderTimeline(s, VIEW, TODAY);
  assert.doesNotMatch(html, /Engineer B/);
  assert.equal(heading(html), '1 item slipped, 1 behind');
});

test('pushed back by leave is drawn differently from late', () => {
  const s = leaveShifted(), html = renderTimeline(s, VIEW, TODAY);
  assert.match(bar(html, 1), /class="leave"/);
  assert.doesNotMatch(bar(html, 1), /class="over"/);
  assert.match(statusText(s, s.items.find((i) => i.id === 1), TODAY), /Pushed back 2 workdays for leave/);
  assert.match(bar(renderTimeline(sampleState(), VIEW, TODAY), 1), /class="over"/);
});

test('work past its target is drawn up to today', () => {
  const html = bar(renderTimeline(sampleState(), VIEW, TODAY), 5);
  assert.match(html, /class="over"/);
  assert.match(html, new RegExp(`width:${7 / 56 * 100}%`));
  assert.match(html, /aria-label="[^"]*slipped"/);
});

test('leave is drawn as a block, and schedules outside the range are not shown', () => {
  const s = sampleState();
  assert.match(bar(renderTimeline(s, VIEW, TODAY), 9), /class="away"/);
  assert.equal(bar(renderTimeline(s, { semesterId: 2 }, TODAY), 1), '');
  assert.notEqual(bar(renderTimeline(s, { semesterId: 2 }, TODAY), 3), '');
});

test('the status names everything that needs attention', () => {
  const s = sampleState(), text = (id) => statusText(s, s.items.find((i) => i.id === id), TODAY).replace(/<[^>]+>/g, '');
  assert.equal(text(1), 'Pushed back 5 workdays from 11 Dec');
  assert.equal(text(2), 'Done 11 Dec');
  assert.equal(text(3), 'Past the end of Semester 2 2026');
  assert.equal(text(4), 'Behind schedule, 2 workdays lost to time away');
  assert.equal(text(5), '1 workday past target');
  assert.equal(text(10), 'On plan');
});
