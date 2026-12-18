import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { addEventListener() {} };
globalThis.addEventListener = () => {};
const { calendarHtml, shiftMonth } = await import('../public/js/calendar.js');

const draw = (props) => calendarHtml({ month: '2026-12', value: '2026-12-02', today: '2026-12-15', ...props });
const days = (html) => [...html.matchAll(/<td><button[^>]*data-day="(.*?)"[^>]*>/g)].map(([tag, day]) => ({ tag, day }));
const dayTag = (html, day) => days(html).find((d) => d.day === day).tag;

test('the calendar is in English and starts on Monday', () => {
  const html = draw();
  assert.match(html, /December 2026/);
  assert.deepEqual([...html.matchAll(/<th scope.*?>(.*?)<\/th>/g)].map((m) => m[1]), ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
  assert.equal(days(html)[0].day, '2026-11-30');
  assert.equal(days(html).length, 42);
});

test('the selected date and today are marked', () => {
  const html = draw();
  assert.match(dayTag(html, '2026-12-02'), /aria-pressed="true"/);
  assert.match(dayTag(html, '2026-12-15'), /aria-current="date"/);
  assert.equal(html.match(/aria-pressed="true"/g).length, 1);
});

test('dates outside the limits cannot be picked', () => {
  const html = draw({ min: '2026-12-02', max: '2026-12-10' });
  assert.match(dayTag(html, '2026-12-01'), / disabled/);
  assert.doesNotMatch(dayTag(html, '2026-12-02'), / disabled/);
  assert.doesNotMatch(dayTag(html, '2026-12-10'), / disabled/);
  assert.match(dayTag(html, '2026-12-11'), / disabled/);
  assert.match(html, /data-today[^>]* disabled/);
});

test('moving months crosses the year boundary', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});
