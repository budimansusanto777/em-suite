import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveShifted, sampleState, TODAY } from './fixture.js';
import { defaultRange, rangeError, renderReport, reportRows } from '../public/js/pages/report.js';

const DEC = { from: '2026-12-01', to: '2026-12-14', engineerId: null };
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
const row = (html, title) => html.split('<tr>').find((part) => part.includes(title)) ?? '';
const section = (html, title) => html.split('<section>').find((part) => part.includes(`<h2>${title}</h2>`)) ?? '';

test('report summary', () => {
  assert.equal(heading(renderReport(sampleState(), DEC, TODAY)), '2 of 6 items over estimate, 2 items outside OKRs');
});

test('an engineer row gives the count and percent of work done', () => {
  const s = sampleState(), engineer = (name) => row(renderReport(s, DEC, TODAY), `rowgroup" colspan="6">${name}`).split('</tr>')[0];
  const own = s.items.filter((i) => [1, 2, 6].includes(i.id));
  own.forEach((i, at) => { i.engineerId = 1; i.doneOn = at < 2 ? '2026-12-11' : null; });
  s.items.filter((i) => !own.includes(i)).forEach((i) => { i.engineerId = 2; i.doneOn = null; });
  assert.match(engineer('Engineer A'), /2 \/ 3 done, 67%/);
  assert.match(engineer('Engineer B'), /0 \/ 3 done, 0%/);
});

test('estimate against actual', () => {
  const html = renderReport(sampleState(), DEC, TODAY);
  assert.match(row(html, 'Change the approval flow'), /9 days.*11 days.*to date.*2 days over.*Running, target 18 Dec.*50%.*2 of 4 steps/s);
  assert.match(row(html, 'Fix the daily report'), /5 days.*5 days.*On estimate.*Done 11 Dec.*100%/s);
  assert.match(row(html, 'Approval page'), /Within estimate so far/);
});

test('adhoc names the project it pushed back, unless the push was cancelled', () => {
  const s = sampleState(), extra = () => section(renderReport(s, DEC, TODAY), 'Extra work outside OKRs');
  assert.match(extra(), /Fix the daily report.*OKR-1: Change the approval flow pushed back 5 workdays/s);
  s.items.find((i) => i.id === 1).history[0].cancelled = true;
  assert.doesNotMatch(extra(), /pushed back/);
});

test('a project pushed back by leave stays on estimate', () => {
  const s = leaveShifted();
  s.items.find((i) => i.id === 1).doneOn = '2026-12-22';
  assert.match(row(renderReport(s, { ...DEC, to: '2026-12-22' }, '2026-12-22'), 'Change the approval flow'), /10 days.*10 days.*On estimate/s);
});

test('done early and not started', () => {
  const s = sampleState();
  s.items.find((i) => i.id === 2).doneOn = '2026-12-09';
  const html = renderReport(s, { ...DEC, to: '2026-12-31' }, TODAY);
  assert.match(row(html, 'Fix the daily report'), /2 days early/);
  assert.match(row(html, 'Remove old alerts'), /Not started/);
  assert.doesNotMatch(row(html, 'Remove old alerts'), /0 days|Within estimate/);
});

test('schedules that fall in the range', () => {
  const ids = (o) => {
    const { work, extra, away } = reportRows(sampleState(), { ...DEC, ...o }, TODAY);
    return [work, extra, away].map((list) => list.map((i) => i.id));
  };
  assert.deepEqual(ids({ from: '2026-12-21', to: '2026-12-22', engineerId: 2 }), [[4], [], [9]]);
  assert.deepEqual(ids({ from: '2026-12-12', to: '2026-12-13' })[0], [6, 1, 4, 5]);
  assert.deepEqual(ids({ from: '2026-12-15', to: '2026-12-15' })[1], [5]); // Past its target but still running.
  assert.match(section(renderReport(sampleState(), { from: '2026-12-21', to: '2026-12-22', engineerId: 2 }, TODAY), 'Unavailable'), /Engineer B, Leave.*21 Dec to 22 Dec/s);
});

test('empty, reversed and default ranges', () => {
  assert.equal(heading(renderReport(sampleState(), { from: '2025-01-01', to: '2025-01-31', engineerId: null }, TODAY)), 'No work in this range');
  assert.equal(rangeError({ from: '2026-12-02', to: '2026-12-01' }), 'The end date must be after the start date.');
  assert.equal(rangeError({ from: '', to: '2026-12-01' }), 'Fill in both dates.');
  assert.equal(rangeError({ from: '0002-12-01', to: '2026-12-01' }), 'Fill in both dates.'); // A year that is still being typed.
  assert.equal(rangeError(DEC), null);
  assert.deepEqual(defaultRange(TODAY), { from: '2026-12-02', to: TODAY });
});

test('user text in the report does not become HTML', () => {
  const s = sampleState();
  s.items.forEach((i) => { i.title = '<img src=x>'; i.description = '<img src=y>'; });
  s.engineers[0].name = '<img src=z>';
  assert.doesNotMatch(renderReport(s, DEC, TODAY), /<img/);
});
