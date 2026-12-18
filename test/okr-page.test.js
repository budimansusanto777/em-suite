import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, sampleState, TODAY } from './fixture.js';
import { defaultSemester, renderOkr } from '../public/js/pages/okr.js';

const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
/** Markup of one OKR with its projects. */
const group = (html, code) => html.split('<section>').find((part) => part.includes(`${code} `)) ?? '';
const projects = (html) => html.split('<div class="row project').slice(1);

test('OKR title per semester', () => {
  const s = sampleState();
  assert.equal(heading(renderOkr(s, { semesterId: 1 }, TODAY)), '1 OKR slipped, 2 behind, 1 not scheduled');
  assert.equal(heading(renderOkr(s, { semesterId: 2 }, TODAY)), '1 OKR not scheduled');
});

test('an OKR combines the progress of all its projects', () => {
  const html = group(renderOkr(sampleState(), { semesterId: 1 }, TODAY), 'OKR-1');
  const [head] = html.split('<div class="row project');
  assert.match(head, /43%/);
  assert.match(head, /Slipped/);
  assert.match(head, /18 Dec/);
  assert.match(html, /Change the approval flow.*Engineer A.*50%.*122%.*11 of 9 days/s);
  assert.match(html, /Approval page.*Engineer C.*33%.*40%.*On track/s);
});

test('every project has a bar on the same ruler', () => {
  const html = renderOkr(sampleState(), { semesterId: 1 }, TODAY);
  assert.equal(html.match(/class="flag"/g).length, 1);
  assert.equal(projects(html).length, 5);
  assert.ok(projects(html).every((row) => /class="bar/.test(row) && /class="today"/.test(row)));
});

test('a project past the semester end is marked', () => {
  const html = renderOkr(sampleState(), { semesterId: 1 }, TODAY);
  assert.match(group(html, 'OKR-4'), /past the semester end/);
  assert.doesNotMatch(group(html, 'OKR-1'), /past the semester end/);
});

test('a project without a checklist is called not counted', () => {
  const s = sampleState();
  s.items.find((i) => i.id === 10).steps = [];
  const html = group(renderOkr(s, { semesterId: 1 }, TODAY), 'OKR-1');
  assert.match(html, /50%/);
  assert.match(html, /1 project without a checklist, not counted/);
});

test('an OKR without a semester shows under all semesters', () => {
  const s = sampleState();
  s.okrs[4].semesterId = null;
  assert.equal(group(renderOkr(s, { semesterId: 1 }, TODAY), 'OKR-5'), '');
  assert.match(group(renderOkr(s, { semesterId: null }, TODAY), 'OKR-5'), /Migrate old cron jobs/);
});

test('the default semester is the one that holds today', () => {
  assert.equal(defaultSemester(sampleState(), TODAY), 1);
  assert.equal(defaultSemester(sampleState(), '2027-01-01'), 2);
  assert.equal(defaultSemester(sampleState(), '2028-01-01'), null);
});

test('without OKRs', () => {
  const html = renderOkr(emptyState(), { semesterId: null }, TODAY);
  assert.equal(heading(html), 'No OKRs yet');
  assert.match(html, /data-act="addOkr"/);
  const s = sampleState();
  s.okrs = s.okrs.slice(0, 1);
  assert.equal(heading(renderOkr(s, { semesterId: 2 }, TODAY)), 'No OKRs in this semester');
});

test('OKR text does not become HTML, and projects cannot be added without engineers', () => {
  const s = sampleState();
  s.okrs[0].name = '<img src=x>';
  s.items[1].title = '<img src=y>';
  assert.doesNotMatch(renderOkr(s, { semesterId: 1 }, TODAY), /<img/);
  s.engineers.forEach((e) => { e.active = false; });
  assert.doesNotMatch(renderOkr(s, { semesterId: 1 }, TODAY), /Add project/);
});

test('a chosen semester that was deleted falls back to all semesters', () => {
  assert.match(renderOkr(sampleState(), { semesterId: 99 }, TODAY), /OKR-1 /);
});

test('projects sort by priority, then start date, with done ones last', () => {
  const s = sampleState(), find = (id) => s.items.find((i) => i.id === id);
  const titles = () => projects(group(renderOkr(s, { semesterId: 1 }, TODAY), 'OKR-1')).map((row) => [row.match(/data-act="detail"[^>]*>([^<]*)</)[1], row.match(/High|Normal|Low/)[0]]);
  assert.deepEqual(titles(), [['Change the approval flow', 'Normal'], ['Approval page', 'Normal']]);
  find(10).priority = 'high';
  find(1).priority = 'low';
  assert.deepEqual(titles(), [['Approval page', 'High'], ['Change the approval flow', 'Low']]);
  find(10).doneOn = TODAY;
  assert.deepEqual(titles(), [['Change the approval flow', 'Low'], ['Approval page', 'High']]);
});
