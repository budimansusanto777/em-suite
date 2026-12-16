import test from 'node:test';
import assert from 'node:assert/strict';
import { renderDashboard } from '../public/js/pages/dashboard.js';
import { emptyState, hold, sampleState, TODAY } from './fixture.js';

const VIEW = { semesterId: 1, engineerId: null, filter: null };
const render = (state, view) => renderDashboard(state, { ...VIEW, ...view }, TODAY);
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
const count = (html, key) => Number(html.match(new RegExp(`<button class="btn" data-act="dashFilter" data-v="${key}"[^>]*>.*?<b>(\\d+)</b>`))[1]);
const rows = (html) => [...html.matchAll(/data-act="detail" data-v="(\d+)"/g)].map((m) => Number(m[1]));

test('angka keseluruhan, hanya project OKR', () => {
  const html = render(sampleState());
  // Steps: 2/3, 2/4, 1/3, 1/3. Item 3 has no checklist. Adhoc items 2 and 5 are left out.
  assert.equal(heading(html), 'Progress 46%. 1 project meleset, 2 tertinggal.');
  assert.match(html, /6 dari 13 langkah checklist selesai\. 1 project tanpa checklist belum terhitung\. 1 OKR belum punya project\./);
  assert.deepEqual(['Selesai', 'Ongoing', 'Blocked', 'Belum mulai', 'Deprio', 'Tertinggal', 'Meleset'].map((k) => count(html, k)), [0, 4, 0, 1, 0, 2, 1]);
  assert.deepEqual(rows(html).sort(), [1, 10, 3, 4, 6]);
});

test('deprio keluar dari persentase, tertinggal, dan meleset', () => {
  const state = sampleState();
  hold(state.items.find((i) => i.id === 1), 'deprio', 'Fokus <lain>');
  const html = render(state);
  assert.equal(heading(html), 'Progress 44%. 2 tertinggal.');
  assert.deepEqual(['Deprio', 'Ongoing', 'Meleset'].map((k) => count(html, k)), [1, 3, 0]);
  assert.match(html, /1 project deprio tidak dihitung/);
  assert.match(html, /Fokus &lt;lain&gt;, sejak 9 Des/);
});

test('menyaring menurut status dan menurut kondisi', () => {
  assert.deepEqual(rows(render(sampleState(), { filter: 'Belum mulai' })), [3]);
  assert.deepEqual(rows(render(sampleState(), { filter: 'Meleset' })), [1]);
  assert.match(render(sampleState(), { filter: 'Blocked' }), /Tidak ada project dengan pilihan ini/);
  assert.match(render(sampleState(), { filter: 'Meleset' }), /data-v="Meleset" aria-pressed="true"/);
});

test('menyaring menurut engineer mengubah semua angka', () => {
  const html = render(sampleState(), { engineerId: 3 });
  assert.equal(heading(html), 'Progress 50%. 1 tertinggal.');
  assert.deepEqual(rows(html).sort(), [10, 6]);
  assert.doesNotMatch(html, /OKR belum punya project/);
});

test('grafik: potongan per status, batang per engineer dengan skala sama', () => {
  const html = render(sampleState());
  assert.equal(html.match(/<path /g).length, 2);
  assert.match(html, /<title>Ongoing: 4 dari 5 project \(80%\)<\/title>/);
  const bars = [...html.matchAll(/class="stack" style="width:([\d.]+)%"/g)].map((m) => Number(m[1]));
  assert.deepEqual(bars, [100, 50, 100]);
});

test('satu status saja tetap tergambar penuh', () => {
  const html = render(sampleState(), { engineerId: 2 });
  assert.equal(html.match(/<path /g).length, 1);
  assert.doesNotMatch(html, /NaN/);
});

test('semester atau engineer yang sudah dihapus kembali ke semua', () => {
  const html = render(sampleState(), { semesterId: 99, engineerId: 99 });
  assert.equal(rows(html).length, 5);
  assert.match(html, /2 OKR belum punya project/);
});

test('belum ada project', () => {
  assert.equal(heading(render(emptyState(), { semesterId: null })), 'Belum ada project OKR.');
  assert.equal(heading(render(sampleState(), { semesterId: 2 })), 'Belum ada project di pilihan ini.');
  assert.doesNotMatch(render(emptyState(), { semesterId: null }), /NaN|undefined/);
});

test('semua project tanpa checklist: progress tidak bisa dihitung', () => {
  const state = sampleState();
  state.items.forEach((i) => { i.steps = []; });
  assert.match(heading(render(state)), /^Progress belum bisa dihitung\. /);
});

test('batang menyebut apakah saringannya aktif', () => {
  const html = render(sampleState(), { filter: 'Ongoing' });
  assert.match(html, /id="bar-1-1"[^>]*aria-pressed="true"/);
  assert.doesNotMatch(html, /id="bar-\d+-3"[^>]*aria-pressed="true"/);
});

test('project tiap engineer urut menurut priority', () => {
  const state = sampleState();
  assert.deepEqual(rows(render(state, { engineerId: 1 })), [1, 3]);
  state.items.find((i) => i.id === 3).priority = 'high';
  const html = render(state, { engineerId: 1 });
  assert.deepEqual(rows(html), [3, 1]);
  assert.match(html, /<td>High<\/td>.*<td>Normal<\/td>/s);
});
