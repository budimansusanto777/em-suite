import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, leaveShifted, sampleState, TODAY } from './fixture.js';
import * as forms from '../public/js/forms.js';

const find = (s, id) => s.items.find((i) => i.id === id);
const input = (html, name) => html.match(new RegExp(`<(input|select|textarea)[^>]*name="${name}"[^>]*>`))?.[0] ?? '';

test('the schedule form is filled from the clicked dates', () => {
  const html = forms.itemForm(sampleState(), { engineerId: 2, start: '2026-12-21', end: '2026-12-25' });
  assert.match(input(html, 'start'), /value="2026-12-21"/);
  assert.match(input(html, 'end'), /value="2026-12-25"/);
  assert.match(html, /<option value="2" selected>Engineer B/);
  assert.match(html, /<option value="2" selected>Adhoc/);
});

test('project form from an OKR', () => {
  const html = forms.itemForm(sampleState(), { okrId: 5, start: TODAY, end: TODAY });
  assert.match(html, /<option value="1" selected>OKR/);
  assert.match(html, /<option value="5" selected>OKR-5 Migrate old cron jobs \(not scheduled\)/);
});

test('only unfinished projects can be pushed back, and inactive engineers are not offered', () => {
  const s = sampleState();
  find(s, 4).doneOn = TODAY;
  s.engineers[1].active = false;
  const html = forms.itemForm(s, { start: TODAY, end: TODAY });
  const push = html.slice(html.indexOf('name="pushItemId"'));
  assert.match(push, /Change the approval flow/);
  assert.doesNotMatch(push, /Delivery schedule|Help with the data audit/);
  assert.doesNotMatch(html, /Engineer B/);
});

test('without OKRs, the OKR type is not offered', () => {
  const s = { ...emptyState(), engineers: sampleState().engineers };
  assert.doesNotMatch(forms.itemForm(s, { start: TODAY, end: TODAY }), />OKR<\/option>/);
});

test('dates are locked while there is active history', () => {
  const s = sampleState(), locked = forms.editItemForm(s, find(s, 1));
  assert.match(input(locked, 'start'), /disabled/);
  assert.match(input(locked, 'plannedEnd'), /disabled/);
  assert.match(locked, /Dates are locked because the target was already changed/);
  find(s, 1).history[0].cancelled = true;
  assert.doesNotMatch(input(forms.editItemForm(s, find(s, 1)), 'start'), /disabled/);
});

test('an inactive engineer stays selected when their old schedule is edited', () => {
  const s = sampleState();
  s.engineers[1].active = false;
  assert.match(forms.editItemForm(s, find(s, 4)), /<option value="2" selected>Engineer B/);
});

test('the detail offers the actions that fit its state', () => {
  const s = sampleState(), detail = (id) => forms.itemDetail(s, find(s, id), TODAY);
  assert.match(detail(1), /Undo last change/);
  assert.match(detail(1), /Part of OKR-1 Faster approval/);
  assert.match(detail(1), /11 Dec to 18 Dec/);
  assert.doesNotMatch(detail(10), /Undo last change/);
  assert.match(detail(10), /Change target/);
  assert.match(detail(2), /Change done date/);
  assert.match(detail(2), /Reopen/);
  assert.doesNotMatch(detail(2), /Change target/);
  assert.doesNotMatch(detail(9), /Mark done|Phabricator|Progress/);
});

test('cancelled history stays visible with its mark', () => {
  const s = sampleState();
  find(s, 1).history[0].cancelled = true;
  const html = forms.itemDetail(s, find(s, 1), TODAY);
  assert.match(html, /11 Dec to 18 Dec.*Cancelled/s);
  assert.doesNotMatch(html, /Undo last change/);
});

test('deleting a schedule offers a restore only for the last push', () => {
  const s = leaveShifted(), leave = find(s, 20);
  assert.match(forms.deleteItemForm(s, leave), /Restore the target of OKR-1: Change the approval flow to 18 Dec/);
  find(s, 1).history.push({ ...find(s, 1).history[0], id: 2, causeItemId: null, from: '2026-12-22', to: '2026-12-24' });
  assert.doesNotMatch(forms.deleteItemForm(s, leave), /Restore the target/);
});

test('a new target suggests three workdays after the target or today', () => {
  const s = sampleState();
  assert.match(input(forms.targetForm(s, find(s, 1), TODAY), 'to'), /value="2026-12-23"/);
  assert.match(input(forms.targetForm(s, find(s, 5), TODAY), 'to'), /value="2026-12-18"/);
  assert.match(input(forms.targetForm(s, find(s, 1), TODAY), 'to'), /min="2026-12-01"/);
  assert.match(forms.targetForm(s, find(s, 1), TODAY), /Adhoc: Fix the daily report/);
});

test('the done date is limited to the start through today', () => {
  const s = sampleState();
  assert.match(input(forms.finishForm(find(s, 1), TODAY), 'doneOn'), /min="2026-12-01" max="2026-12-15" value="2026-12-15"/);
  assert.match(input(forms.finishForm(find(s, 2), TODAY), 'doneOn'), /value="2026-12-11"/);
});

test('an OKR can only be deleted when it has no projects', () => {
  const s = sampleState();
  assert.doesNotMatch(forms.okrForm(s, s.okrs[0], null), /Delete OKR/);
  assert.match(forms.okrForm(s, s.okrs[4], null), /Delete OKR/);
  assert.match(forms.okrForm(s, null, 2), /<option value="2" selected>Semester 1 2027/);
});

test('semester, type, and engineer lists', () => {
  const s = sampleState();
  assert.equal(forms.semesterForm(s).match(/data-id="\d+"/g).length, 2);
  assert.match(forms.semesterForm(s), /aria-label="Delete Semester 2 2026" disabled/);
  assert.equal(forms.typeForm(s).match(/data-act="removeRow"[^>]*disabled/g).length, 3);
  assert.match(forms.engineerForm(s, TODAY), /value="Engineer A"/);
  assert.match(forms.engineerForm(emptyState(), TODAY), /data-field="meetingDate"/);
});

test('priority is on the project form and detail, not on other schedules', () => {
  const s = sampleState();
  find(s, 1).priority = 'high';
  assert.match(forms.itemForm(s, { okrId: 5, start: TODAY, end: TODAY }), /<option value="medium" selected>Normal/);
  assert.match(forms.editItemForm(s, find(s, 1)), /<option value="high" selected>High/);
  assert.equal(input(forms.editItemForm(s, find(s, 2)), 'priority'), '');
  assert.match(forms.itemDetail(s, find(s, 1), TODAY), /Priority: High/);
  assert.doesNotMatch(forms.itemDetail(s, find(s, 2), TODAY), /Priority/);
});
