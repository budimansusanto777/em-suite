import test from 'node:test';
import assert from 'node:assert/strict';
import { nextMeetingDate } from '../shared/dates.js';
import { emptyState, sampleState, TODAY } from './fixture.js';
import { renderMeet } from '../public/js/pages/meet.js';

const view = (o) => ({ engineerId: null, drafts: {}, newAction: '', ...o });
const section = (html, title) => html.split('<section>').find((part) => part.includes(`<h2>${title}</h2>`)) ?? '';
const open = (s, engineerId = 1) => s.meetings.find((m) => m.engineerId === engineerId && !m.closed);

test('the next meeting date is always after today', () => {
  assert.equal(nextMeetingDate('2026-12-15', '2026-12-15'), '2026-12-22');
  assert.equal(nextMeetingDate('2026-12-01', '2026-12-15'), '2026-12-22');
  assert.equal(nextMeetingDate('2026-12-30', '2026-12-15'), '2027-01-06');
});

test('1 on 1 of the first engineer', () => {
  const html = renderMeet(sampleState(), view(), TODAY);
  assert.match(html, /<h1>1 on 1 Engineer A, 15 Dec<\/h1>/);
  assert.match(html, /0 of 2 discussed/);
  assert.match(html, /Carried over from 8 Dec/);
  assert.match(html, /2 action items will carry over to 22 Dec/);
  assert.doesNotMatch(section(html, 'Action item'), /Ask for staging access/);
});

test('discussion outcomes are shown and counted', () => {
  const s = sampleState();
  open(s).topics = [{ itemId: 1, label: '', outcome: 'ok', progress: null, used: null }];
  const html = renderMeet(s, view(), TODAY);
  assert.match(html, /1 of 2 discussed/);
  assert.match(html, /data-act="discussOk" data-v="1" aria-pressed="true"/);
  assert.match(html, /data-act="discussOk" data-v="3" aria-pressed="false"/);
});

test('work finished in this meeting is marked Done', () => {
  const s = sampleState();
  s.items.find((i) => i.id === 1).doneOn = TODAY;
  open(s).topics = [{ itemId: 1, label: '', outcome: 'ok', progress: null, used: null }];
  const html = renderMeet(s, view(), TODAY);
  assert.match(html, /data-act="finishItem" data-v="1" aria-pressed="true"/);
  assert.match(html, /data-act="discussOk" data-v="1" aria-pressed="false"/);
  assert.match(html, /data-act="target" data-v="1" aria-pressed="false"[^>]*disabled/);
});

test('the Done since the last 1 on 1 section only shows when it has items', () => {
  const s = sampleState();
  assert.match(section(renderMeet(s, view(), TODAY), 'Done since the last 1 on 1'), /Fix the daily report/);
  assert.equal(section(renderMeet(s, view({ engineerId: 2 }), TODAY), 'Done since the last 1 on 1'), '');
});

test('earlier meetings are read only', () => {
  const html = section(renderMeet(sampleState(), view(), TODAY), 'Earlier meetings');
  assert.match(html, /8 Dec.*Approval is stuck\..*OKR-1: Change the approval flow.*Slipped.*progress 25%.*time used 67%.*Ask for staging access/s);
  assert.ok(html.indexOf('8 Dec') < html.indexOf('1 Dec<'));
  assert.doesNotMatch(html, /<button|<input|<textarea/);
});

test('notes show as typed, and an unsaved draft comes first', () => {
  const s = sampleState();
  open(s).note = '</textarea><b>bold</b>';
  assert.doesNotMatch(renderMeet(s, view(), TODAY), /<b>bold/);
  assert.match(renderMeet(s, view(), TODAY), /&lt;\/textarea&gt;&lt;b&gt;bold/);
  // HTML drops the first line break in a textarea, so one is added to keep the note's own.
  const html = renderMeet(s, view({ drafts: { [open(s).id]: 'new typing' } }), TODAY);
  assert.match(html, />\nnew typing<\/textarea>/);
  assert.match(html, /Not saved/);
});

test('inactive engineers cannot be chosen', () => {
  const s = sampleState();
  s.engineers[0].active = false;
  const html = renderMeet(s, view({ engineerId: 1 }), TODAY);
  assert.match(html, /<h1>1 on 1 Engineer B, 17 Dec<\/h1>/);
  assert.doesNotMatch(html, /Engineer A/);
  assert.match(renderMeet(emptyState(), view(), TODAY), /<h1>No engineers yet<\/h1>/);
  s.engineers.forEach((e) => { e.active = false; });
  assert.match(renderMeet(s, view(), TODAY), /<h1>All engineers are inactive<\/h1>/);
});

test('the engineer schedule shows on a ruler above the discussion', () => {
  const html = renderMeet(sampleState(), view(), TODAY), [strip] = html.split('<section>');
  assert.match(strip, /class="flag"/);
  assert.deepEqual([...strip.matchAll(/class="bar[^>]*data-v="(\d+)"/g)].map((m) => Number(m[1])), [1, 2, 3]);
});

test('an action item done in this meeting still shows as ticked', () => {
  const s = sampleState();
  s.actions[0].doneMeetingId = open(s).id;
  const html = renderMeet(s, view(), TODAY);
  assert.match(html, /data-act="tickAction" data-v="1" checked/);
  assert.match(html, /1 action item will carry over/);
});
