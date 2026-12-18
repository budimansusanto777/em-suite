import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleState, TODAY } from './fixture.js';
import * as forms from '../public/js/forms.js';
import { renderOkr } from '../public/js/pages/okr.js';
import { renderReport } from '../public/js/pages/report.js';

/** Project 1 finished on 11 December, with this result. */
function finished(result = '') {
  const s = sampleState();
  Object.assign(s.items.find((i) => i.id === 1), { doneOn: '2026-12-11', result });
  return s;
}
const find = (s, id) => s.items.find((i) => i.id === id);
const results = (s, o) => renderReport(s, { from: '2026-12-01', to: '2026-12-14', engineerId: null, ...o }, TODAY).split('<section>').find((part) => part.includes('<h2>Project results</h2>'));

test('the OKR page shows the result, or a button to add it', () => {
  assert.match(renderOkr(finished('Shorter wait'), { semesterId: 1 }, TODAY), /Shorter wait/);
  const html = renderOkr(finished(), { semesterId: 1 }, TODAY);
  assert.equal(html.match(/data-act="result"/g).length, 1);
  assert.match(html, /No result yet.*data-act="result" data-v="1"/);
});

test('the result of a reopened project is not shown', () => {
  const s = finished('Shorter wait');
  find(s, 1).doneOn = null;
  assert.doesNotMatch(renderOkr(s, { semesterId: 1 }, TODAY), /Shorter wait/);
  assert.doesNotMatch(forms.itemDetail(s, find(s, 1), TODAY), /Shorter wait|Add result/);
});

test('the detail of a done project shows the result', () => {
  const detail = (s, id) => forms.itemDetail(s, find(s, id), TODAY);
  assert.match(detail(finished('Shorter wait'), 1), /Shorter wait.*Edit result/s);
  assert.match(detail(finished(), 1), /Not filled in yet.*Add result/s);
  assert.doesNotMatch(detail(finished(), 2), /Add result/); // Adhoc.
});

test('the done form and the result form', () => {
  const s = finished('Shorter wait');
  assert.match(forms.finishForm(find(s, 1), TODAY), /name="result"[^>]*>\nShorter wait<\/textarea>/);
  assert.doesNotMatch(forms.finishForm(find(s, 2), TODAY), /name="result"/);
  assert.match(forms.resultForm(find(s, 1)), /data-form="result" data-id="1".*Shorter wait/s);
});

test('the report lists OKR projects done in its range', () => {
  const s = finished('Shorter wait');
  assert.match(results(s), /Change the approval flow.*Shorter wait.*Done 11 Dec/s);
  assert.doesNotMatch(results(s), /Fix the daily report/);
  assert.match(results(s, { to: '2026-12-10' }), /None/);
  assert.match(results(s, { engineerId: 2 }), /None/);
  assert.match(results(finished()), /data-act="result" data-v="1"/);
});

test('a result typed by the user does not become HTML', () => {
  const s = finished('<img src=x></textarea>');
  for (const html of [renderOkr(s, { semesterId: 1 }, TODAY), results(s), forms.itemDetail(s, find(s, 1), TODAY), forms.resultForm(find(s, 1))]) assert.doesNotMatch(html, /<img/);
});
