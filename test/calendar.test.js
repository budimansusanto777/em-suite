import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.document = { addEventListener() {} };
globalThis.addEventListener = () => {};
const { calendarHtml, shiftMonth } = await import('../public/js/calendar.js');

const draw = (props) => calendarHtml({ month: '2026-12', value: '2026-12-02', today: '2026-12-15', ...props });
const days = (html) => [...html.matchAll(/<td><button[^>]*data-day="(.*?)"[^>]*>/g)].map(([tag, day]) => ({ tag, day }));
const dayTag = (html, day) => days(html).find((d) => d.day === day).tag;

test('kalender berbahasa Indonesia dan mulai hari Senin', () => {
  const html = draw();
  assert.match(html, /Desember 2026/);
  assert.deepEqual([...html.matchAll(/<th scope.*?>(.*?)<\/th>/g)].map((m) => m[1]), ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min']);
  assert.equal(days(html)[0].day, '2026-11-30');
  assert.equal(days(html).length, 42);
});

test('tanggal terpilih dan hari ini ditandai', () => {
  const html = draw();
  assert.match(dayTag(html, '2026-12-02'), /aria-pressed="true"/);
  assert.match(dayTag(html, '2026-12-15'), /aria-current="date"/);
  assert.equal(html.match(/aria-pressed="true"/g).length, 1);
});

test('tanggal di luar batas tidak bisa dipilih', () => {
  const html = draw({ min: '2026-12-02', max: '2026-12-10' });
  assert.match(dayTag(html, '2026-12-01'), / disabled/);
  assert.doesNotMatch(dayTag(html, '2026-12-02'), / disabled/);
  assert.doesNotMatch(dayTag(html, '2026-12-10'), / disabled/);
  assert.match(dayTag(html, '2026-12-11'), / disabled/);
  assert.match(html, /data-today[^>]* disabled/);
});

test('pindah bulan melewati batas tahun', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});
