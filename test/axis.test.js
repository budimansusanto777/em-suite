import test from 'node:test';
import assert from 'node:assert/strict';
import { hold, leaveShifted, sampleState, TODAY } from './fixture.js';
import { axis, lanes, ruler, spanOf, staticBar, track } from '../public/js/axis.js';

const find = (s, id) => s.items.find((i) => i.id === id);
const EIGHT_WEEKS = axis('2026-11-30', 56, TODAY);
/** Width in percent of each part of a bar, by class. */
const parts = (html) => Object.fromEntries([...html.matchAll(/<i class="(\w+)" style="left:([\d.]+)%;width:([\d.]+)%"/g)].map((m) => [m[1], [Number(m[2]), Number(m[3])].map(Math.round)]));
const bar = (state, item) => parts(staticBar(state, item, EIGHT_WEEKS));
const ticks = (html) => [...html.matchAll(/class="tick"[^>]*>(.*?)</g)].map((m) => m[1]);

test('garis hari ini ada di tengah harinya, dan hilang di luar rentang', () => {
  assert.match(track(EIGHT_WEEKS, ''), new RegExp(`class="today" style="left:${15.5 / 56 * 100}%"`));
  assert.doesNotMatch(track(axis('2027-01-04', 56, TODAY), ''), /today/);
  assert.match(ruler(EIGHT_WEEKS), /Hari ini/);
  assert.doesNotMatch(ruler(axis('2027-01-04', 56, TODAY)), /Hari ini/);
});

test('penggaris menandai minggu, atau bulan kalau rentangnya panjang', () => {
  assert.deepEqual(ticks(ruler(axis('2027-01-04', 28, TODAY))), ['4 Jan', '11 Jan', '18 Jan', '25 Jan']);
  assert.deepEqual(ticks(ruler(axis('2027-01-04', 105, TODAY))), ['Februari', 'Maret', 'April']);
});

test('tanda tanggal yang akan tertutup label hari ini disembunyikan', () => {
  // 14 December is the day before, and 7 December leaves too little room for its own label.
  assert.deepEqual(ticks(ruler(EIGHT_WEEKS)), ['30 Nov', '21 Des', '28 Des', '4 Jan', '11 Jan', '18 Jan']);
});

test('rentang dihitung dari pekerjaannya, minimal empat minggu dan selalu memuat hari ini', () => {
  const s = sampleState(), short = spanOf([find(s, 10)], TODAY), long = spanOf([find(s, 1), find(s, 3)], TODAY);
  assert.deepEqual([short.start, short.days], ['2026-12-14', 28]);
  assert.deepEqual([long.start, long.days], ['2026-11-30', 42]);
  assert.equal(spanOf([], TODAY).days, 28);
  assert.equal(spanOf([find(s, 3)], TODAY).start, '2026-12-14');
});

test('isi batang adalah progress dari rencana awal', () => {
  const s = sampleState();
  assert.deepEqual(bar(s, find(s, 10)), { plan: [0, 100], fill: [0, 33] });
  // Planned 1 to 11 December, moved to the 18th: 11 of 18 days, half of them filled.
  assert.deepEqual(bar(s, find(s, 1)), { plan: [0, 61], fill: [0, 31], over: [61, 39] });
});

test('pekerjaan selesai tidak memakai isi progress', () => {
  const s = sampleState();
  assert.deepEqual(bar(s, find(s, 2)), { plan: [0, 100] });
  assert.match(staticBar(s, find(s, 2), EIGHT_WEEKS), /is-done/);
});

test('mundur karena cuti terpisah dari telat', () => {
  const s = leaveShifted();
  assert.deepEqual(Object.keys(bar(s, find(s, 1))), ['plan', 'fill', 'leave']);
});

test('blocked diarsir sejak tertahan sampai rencana selesai', () => {
  const s = sampleState();
  hold(find(s, 4), 'blocked');
  // 7 to 23 December, blocked since the 9th: from day 3 of 17.
  assert.deepEqual(bar(s, find(s, 4)).stop, [12, 88]);
  hold(find(s, 3), 'blocked');
  assert.deepEqual(bar(s, find(s, 3)).stop, [0, 100]); // Held before it started.
});

test('deprio digambar utuh tanpa telat', () => {
  const s = sampleState();
  hold(find(s, 1), 'deprio');
  assert.deepEqual(bar(s, find(s, 1)), { rest: [0, 100] });
});

test('warna jenis dipakai di batang', () => {
  const s = sampleState();
  s.types[1].color = '#123456';
  assert.match(staticBar(s, find(s, 5), EIGHT_WEEKS), /--c:#123456/);
});

test('label yang akan bertabrakan pindah ke baris berikutnya', () => {
  const s = sampleState(), tops = (ids) => [...lanes(s, ids.map((id) => find(s, id)), EIGHT_WEEKS).matchAll(/top:(\d+)px/g)].map((m) => Number(m[1]));
  assert.deepEqual(tops([1, 2]), [8, 60]);
  assert.deepEqual(tops([1]), [8]);
});

test('label pekerjaan yang mulai sebelum rentang tetap terlihat', () => {
  const s = sampleState();
  Object.assign(find(s, 10), { start: '2026-11-23' });
  // 7 of the 26 days to 18 December come before the range.
  assert.match(lanes(s, [find(s, 10)], EIGHT_WEEKS), new RegExp(`margin-left:${7 / 26 * 100}%`));
});
