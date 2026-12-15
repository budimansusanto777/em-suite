import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, leaveShifted, sampleState, TODAY } from './fixture.js';
import { renderTimeline, timelineRange } from '../public/js/pages/timeline.js';
import { editItemForm } from '../public/js/forms.js';
import { statusText } from '../public/js/ui.js';

const VIEW = { semesterId: null };
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
/** The markup of one timeline bar. */
const bar = (html, id) => html.match(new RegExp(`<button class="item[^>]*data-v="${id}".*?</button>`, 's'))?.[0] ?? '';

test('ringkasan timeline', () => {
  assert.equal(heading(renderTimeline(sampleState(), VIEW, TODAY)),
    '2 pekerjaan meleset. 2 tertinggal. 2 OKR belum dijadwalkan. Engineer C kosong minggu depan.');
});

test('ringkasan saat semuanya lancar atau belum ada pekerjaan', () => {
  const s = sampleState();
  s.okrs = s.okrs.slice(0, 1);
  s.engineers = s.engineers.slice(2);
  s.items = s.items.filter((i) => i.id === 10);
  assert.equal(heading(renderTimeline(s, VIEW, TODAY)), 'Semua pekerjaan sesuai rencana. Engineer C kosong minggu depan.');
  s.items = [];
  s.okrs = [];
  assert.equal(heading(renderTimeline(s, VIEW, TODAY)), 'Belum ada pekerjaan terjadwal. Engineer C kosong minggu depan.');
});

test('rentang bawaan dan semester', () => {
  const s = sampleState();
  assert.deepEqual(timelineRange({ semesterId: null }, s, TODAY), { start: '2026-11-30', days: 56 });
  assert.deepEqual(timelineRange({ semesterId: 1 }, s, TODAY), { start: '2026-06-29', days: 189 });
  assert.deepEqual(timelineRange({ semesterId: 99 }, s, TODAY), { start: '2026-11-30', days: 56 });
});

test('teks pengguna tidak menjadi HTML', () => {
  const s = sampleState();
  s.engineers[0].name = '<img src=x onerror=alert(1)>"';
  s.items[1].title = '</span><script>x</script>';
  s.okrs[4].name = '<img src=y>';
  s.semesters[0].name = '<img src=z>';
  const html = renderTimeline(s, VIEW, TODAY) + editItemForm(s, s.items[1]);
  assert.doesNotMatch(html, /<img|<script/);
  assert.match(html, /&lt;script&gt;/);
});

test('tanpa engineer, timeline diganti ajakan', () => {
  const html = renderTimeline(emptyState(), VIEW, TODAY);
  assert.match(html, /Belum ada engineer\. Tambah engineer untuk mulai\./);
  assert.match(html, /Kelola engineer/);
  assert.doesNotMatch(html, /class="gantt"/);
});

test('engineer nonaktif tidak tampil dan tidak dihitung', () => {
  const s = sampleState();
  s.engineers[1].active = false;
  const html = renderTimeline(s, VIEW, TODAY);
  assert.doesNotMatch(html, /Engineer B/);
  assert.match(heading(html), /^1 pekerjaan meleset\. 1 tertinggal\./);
});

test('mundur karena cuti digambar berbeda dari telat', () => {
  const s = leaveShifted(), html = renderTimeline(s, VIEW, TODAY);
  assert.match(bar(html, 1), /f-leave/);
  assert.doesNotMatch(bar(html, 1), /f-late/);
  assert.match(statusText(s, s.items.find((i) => i.id === 1), TODAY), /Mundur 2 hari kerja karena cuti/);
  assert.match(bar(renderTimeline(sampleState(), VIEW, TODAY), 1), /f-late/);
});

test('pekerjaan lewat target digambar sampai hari ini', () => {
  const html = bar(renderTimeline(sampleState(), VIEW, TODAY), 5);
  assert.match(html, /f-late/);
  assert.match(html, new RegExp(`width:${7 / 56 * 100}%`));
});

test('cuti digambar sebagai blok, dan jadwal di luar rentang tidak tampil', () => {
  const s = sampleState();
  assert.match(bar(renderTimeline(s, VIEW, TODAY), 9), /class="item away"/);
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
