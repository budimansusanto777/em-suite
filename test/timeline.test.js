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

test('judul timeline menyebut keadaan hari ini', () => {
  assert.equal(heading(renderTimeline(sampleState(), VIEW, TODAY)), '2 pekerjaan meleset, 2 tertinggal');
});

test('judul saat semuanya lancar atau belum ada pekerjaan', () => {
  const s = sampleState();
  s.items = s.items.filter((i) => i.id === 10);
  assert.equal(heading(renderTimeline(s, VIEW, TODAY)), 'Semua pekerjaan sesuai rencana');
  s.items = [];
  assert.equal(heading(renderTimeline(s, VIEW, TODAY)), 'Belum ada pekerjaan terjadwal');
});

test('engineer yang kosong minggu depan ditandai di barisnya', () => {
  const html = renderTimeline(sampleState(), VIEW, TODAY);
  assert.match(row(html, 'Engineer C'), /Kosong minggu depan/);
  assert.doesNotMatch(row(html, 'Engineer A'), /Kosong minggu depan/);
});

test('rentang bawaan, empat minggu, dan semester', () => {
  const s = sampleState();
  assert.deepEqual(timelineRange({ semesterId: null }, s, TODAY), { start: '2026-11-30', days: 56 });
  assert.deepEqual(timelineRange({ semesterId: null, weeks: 4 }, s, TODAY), { start: '2026-12-07', days: 28 });
  assert.deepEqual(timelineRange({ semesterId: 1 }, s, TODAY), { start: '2026-06-29', days: 189 });
  assert.deepEqual(timelineRange({ semesterId: 99 }, s, TODAY), { start: '2026-11-30', days: 56 });
});

test('pilihan rentang menandai yang sedang dipakai', () => {
  const s = sampleState();
  assert.match(renderTimeline(s, VIEW, TODAY), /<option value="w8" selected>/);
  assert.match(renderTimeline(s, { semesterId: null, weeks: 4 }, TODAY), /<option value="w4" selected>/);
  assert.match(renderTimeline(s, { semesterId: 2 }, TODAY), /<option value="2" selected>Semester 1 2027/);
});

test('engineer, semester, dan jenis dikelola dari satu menu', () => {
  const menu = renderTimeline(sampleState(), VIEW, TODAY).match(/<details class="menu">.*?<\/details>/s)[0];
  assert.deepEqual([...menu.matchAll(/data-act="(\w+)"/g)].map((m) => m[1]), ['engineers', 'semesters', 'types']);
});

test('batas semester tetap terlihat', () => {
  const html = renderTimeline(sampleState(), VIEW, TODAY);
  assert.equal(html.match(/class="sem"/g).length, 2);
  assert.equal(html.match(/class="semline"/g).length, 3); // One per engineer, at 1 January.
});

test('teks pengguna tidak menjadi HTML', () => {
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

test('tanpa engineer, timeline diganti ajakan', () => {
  const html = renderTimeline(emptyState(), VIEW, TODAY);
  assert.equal(heading(html), 'Belum ada engineer');
  assert.match(html, /data-act="engineers"/);
  assert.doesNotMatch(html, /class="track"/);
});

test('engineer nonaktif tidak tampil dan tidak dihitung', () => {
  const s = sampleState();
  s.engineers[1].active = false;
  const html = renderTimeline(s, VIEW, TODAY);
  assert.doesNotMatch(html, /Engineer B/);
  assert.equal(heading(html), '1 pekerjaan meleset, 1 tertinggal');
});

test('mundur karena cuti digambar berbeda dari telat', () => {
  const s = leaveShifted(), html = renderTimeline(s, VIEW, TODAY);
  assert.match(bar(html, 1), /class="leave"/);
  assert.doesNotMatch(bar(html, 1), /class="over"/);
  assert.match(statusText(s, s.items.find((i) => i.id === 1), TODAY), /Mundur 2 hari kerja karena cuti/);
  assert.match(bar(renderTimeline(sampleState(), VIEW, TODAY), 1), /class="over"/);
});

test('pekerjaan lewat target digambar sampai hari ini', () => {
  const html = bar(renderTimeline(sampleState(), VIEW, TODAY), 5);
  assert.match(html, /class="over"/);
  assert.match(html, new RegExp(`width:${7 / 56 * 100}%`));
  assert.match(html, /aria-label="[^"]*meleset"/);
});

test('cuti digambar sebagai blok, dan jadwal di luar rentang tidak tampil', () => {
  const s = sampleState();
  assert.match(bar(renderTimeline(s, VIEW, TODAY), 9), /class="away"/);
  assert.equal(bar(renderTimeline(s, { semesterId: 2 }, TODAY), 1), '');
  assert.notEqual(bar(renderTimeline(s, { semesterId: 2 }, TODAY), 3), '');
});

test('status menyebut semua hal yang perlu perhatian', () => {
  const s = sampleState(), text = (id) => statusText(s, s.items.find((i) => i.id === id), TODAY).replace(/<[^>]+>/g, '');
  assert.equal(text(1), 'Mundur 5 hari kerja dari 11 Des');
  assert.equal(text(2), 'Selesai 11 Des');
  assert.equal(text(3), 'Lewat akhir Semester 2 2026');
  assert.equal(text(4), 'Tertinggal dari waktu, Terpotong 2 hari kerja karena tidak tersedia');
  assert.equal(text(5), 'Lewat target 1 hari kerja');
  assert.equal(text(10), 'Sesuai rencana');
});
