import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, sampleState, TODAY } from './fixture.js';
import { renderFollow } from '../public/js/pages/follow.js';
import { followUpForm, itemDetail } from '../public/js/forms.js';

const view = (o) => ({ status: 'open', group: 'due', person: '', just: new Set(), ...o });
const follow = (id, o) => ({ id, text: `Topic ${id}`, person: 'PM', due: null, itemId: null, doneOn: null, ...o });
const withFollowUps = (...followUps) => ({ ...sampleState(), actions: [], followUps });
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
/** Group names with the texts listed under each. */
const groups = (html) => html.split('<section>').slice(1).map((part) => [part.match(/<h2>(.*?)<\/h2>/)[1], ...[...part.matchAll(/data-act="tickFollow"[^>]*><span>(.*?)</g)].map((m) => m[1])]);

test('follow ups are grouped by due date', () => {
  const s = withFollowUps(follow(1), follow(2, { due: '2026-12-21' }), follow(3, { due: '2026-12-20' }), follow(4, { due: TODAY }), follow(5, { due: '2026-12-11' }), follow(6, { due: '2026-12-10' }));
  const html = renderFollow(s, view(), TODAY);
  assert.equal(heading(html), '2 follow ups overdue, 1 due today');
  assert.deepEqual(groups(html), [['Overdue', 'Topic 6', 'Topic 5'], ['Today', 'Topic 4'], ['This week', 'Topic 3'], ['Later', 'Topic 2'], ['No due date', 'Topic 1']]);
  assert.match(html, /2 workdays overdue/);
});

test('the due date is marked on the ruler, and lateness runs up to today', () => {
  const draw = (due, o) => renderFollow(withFollowUps(follow(1, { due, ...o })), view({ status: o?.doneOn ? 'done' : 'open' }), TODAY);
  const at = (n) => `${(n + 0.5) / 35 * 100}%`; // The ruler starts on 30 November.
  assert.match(draw('2026-12-11'), new RegExp(`class="lag" style="left:${at(11)};width:${4 / 35 * 100}%"></i><i class="due late" style="left:${at(11)}"`));
  assert.match(draw(TODAY), /class="due now"/);
  assert.doesNotMatch(draw('2026-12-18'), /class="lag"/);
  assert.match(draw('2026-12-11', { doneOn: TODAY }), /class="due done"/);
  assert.doesNotMatch(draw('2026-12-11', { doneOn: TODAY }), /class="lag"/);
});

test('a due date outside the ruler is not marked on the wrong date', () => {
  const draw = (due) => renderFollow(withFollowUps(follow(1, { due })), view(), TODAY);
  assert.doesNotMatch(draw('2027-03-01'), /class="due /);
  assert.doesNotMatch(draw('2026-10-01'), /class="due /);
  assert.match(draw('2026-10-01'), /class="lag" style="left:0%/);
});

test('a Friday due date seen on Saturday is not called 0 workdays overdue', () => {
  const html = renderFollow(withFollowUps(follow(1, { due: '2026-12-18' })), view(), '2026-12-19');
  assert.match(html, /Overdue<\/span>/);
  assert.doesNotMatch(html, />0 workdays overdue/);
});

test('action items show with their source, and lock once the 1 on 1 is closed', () => {
  const open = renderFollow(sampleState(), view(), TODAY);
  assert.equal(heading(open), '3 open follow ups, none overdue');
  assert.match(open, /Write the approval release steps<small>For Engineer A\. From the 1 on 1 of 1 Dec</);
  const done = renderFollow(sampleState(), view({ status: 'done' }), TODAY);
  assert.deepEqual(groups(done), [['Done', 'Ask for staging access']]);
  assert.match(done, /data-v="a3" checked disabled/);
  assert.match(done, /Done in the 1 on 1 of 8 Dec/);
  assert.doesNotMatch(done, /data-act="editFollow"/);
});

test('by person puts engineers and other people together', () => {
  const s = sampleState();
  s.followUps = [follow(1), follow(2, { person: 'Engineer A' })];
  assert.deepEqual(groups(renderFollow(s, view({ group: 'person' }), TODAY)).map(([name, ...list]) => [name, list.length]), [['Engineer A', 3], ['Engineer B', 1], ['PM', 1]]);
});

test('a filter on a person who is gone is ignored', () => {
  const s = withFollowUps(follow(1), follow(2, { person: 'QA' }));
  assert.deepEqual(groups(renderFollow(s, view({ person: 'QA' }), TODAY)), [['No due date', 'Topic 2']]);
  assert.equal(groups(renderFollow(s, view({ person: 'Left the team' }), TODAY))[0].length, 3);
});

test('what was just ticked stays visible in its place', () => {
  const s = withFollowUps(follow(1, { doneOn: TODAY }), follow(2));
  assert.deepEqual(groups(renderFollow(s, view(), TODAY)), [['No due date', 'Topic 2']]);
  assert.deepEqual(groups(renderFollow(s, view({ just: new Set(['f1']) }), TODAY)), [['No due date', 'Topic 1', 'Topic 2']]);
  assert.deepEqual(groups(renderFollow(s, view({ status: 'done', just: new Set(['f2']) }), TODAY)), [['Done', 'Topic 1', 'Topic 2']]);
});

test('empty page', () => {
  const html = renderFollow(emptyState(), view(), TODAY);
  assert.equal(heading(html), 'No open follow ups');
  assert.match(html, /data-act="addFollow"/);
  assert.match(renderFollow(emptyState(), view({ status: 'done' }), TODAY), /Nothing done yet/);
});

test('follow up form', () => {
  const s = sampleState();
  s.items.find((i) => i.id === 10).doneOn = TODAY;
  s.followUps = [follow(1, { due: '2026-12-18', itemId: 10 })];
  const blank = followUpForm(s, null, 1);
  assert.match(blank, /data-form="followUp" data-id=""/);
  assert.match(blank, /<option value="1" selected>OKR-1: Change the approval flow/);
  assert.doesNotMatch(blank, /Approval page|Fix the daily report|deleteFollow/);
  assert.match(blank, /<option value="Engineer A">/);
  const edit = followUpForm(s, 'f1');
  assert.match(edit, /name="due" value="2026-12-18"/);
  assert.match(edit, /<option value="10" selected>OKR-1: Approval page/); // Finished, but already chosen.
  assert.match(edit, /data-act="deleteFollow" data-v="1"/);
  const action = followUpForm(s, 'a1');
  assert.match(action, /data-form="actionItem" data-id="1"/);
  assert.match(action, /name="person"[^>]*disabled/);
  assert.doesNotMatch(action, /deleteFollow/);
});

test('project detail shows only its own follow ups', () => {
  const s = sampleState();
  s.followUps = [follow(1, { itemId: 10 }), follow(2)];
  s.actions[0].itemId = 10;
  const detail = (id) => itemDetail(s, s.items.find((i) => i.id === id), TODAY);
  assert.match(detail(10), /Topic 1/);
  assert.match(detail(10), /Write the approval release steps/);
  assert.doesNotMatch(detail(10), /Topic 2/);
  assert.match(detail(10), /data-act="addFollow" data-v="10"/);
  assert.doesNotMatch(detail(2), /Follow up/);
});

test('user text in follow ups does not become HTML', () => {
  const s = withFollowUps(follow(1, { text: '<img src=x>', person: '<img src=y>', itemId: 1 }));
  s.items.find((i) => i.id === 1).title = '<img src=z>';
  for (const group of ['due', 'person']) assert.doesNotMatch(renderFollow(s, view({ group }), TODAY), /<img/);
  assert.doesNotMatch(followUpForm(s, 'f1'), /<img/);
});
