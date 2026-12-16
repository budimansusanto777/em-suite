import test from 'node:test';
import assert from 'node:assert/strict';
import { renderDashboard } from '../public/js/pages/dashboard.js';
import { emptyState, hold, sampleState, TODAY } from './fixture.js';

const VIEW = { semesterId: 1, engineerId: null, filter: null };
const render = (state, view) => renderDashboard(state, { ...VIEW, ...view }, TODAY);
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
const count = (html, key) => Number(html.match(new RegExp(`data-act="dashFilter" data-v="${key}"[^>]*>.*?<b[^>]*>(\\d+)</b>`))[1]);
const ids = (html) => [...html.matchAll(/data-act="detail" data-v="(\d+)"/g)].map((m) => Number(m[1]));
/** Items in the table, and those in the list that needs attention. */
const rows = (html) => ids(html.split('<table>')[1] ?? '');
const urgent = (html) => ids(html.split('<table>')[0]);

test('angka keseluruhan, hanya project OKR', () => {
  const html = render(sampleState());
  // Steps: 2/3, 2/4, 1/3, 1/3. Item 3 has no checklist. Adhoc items 2 and 5 are left out.
  assert.equal(heading(html), 'Progress 46%, 1 project meleset, 2 tertinggal');
  assert.match(html, /6 dari 13 langkah checklist selesai\. 1 project tanpa checklist belum terhitung\. 1 OKR belum punya project\./);
  assert.deepEqual(['Selesai', 'Ongoing', 'Blocked', 'Belum mulai', 'Deprio'].map((k) => count(html, k)), [0, 4, 0, 1, 0]);
  assert.deepEqual(rows(html).sort(), [1, 10, 3, 4, 6]);
});

test('yang perlu perhatian tampil paling atas, meleset dulu, dengan alasannya', () => {
  const html = render(sampleState());
  assert.deepEqual(urgent(html), [1, 6, 4]);
  assert.match(html, /Tergeser Adhoc: Perbaiki laporan harian/);
  assert.match(html, /Baru 1 dari 3 langkah selesai, waktu terpakai 64%/);
  assert.ok(html.indexOf('board alert') < html.indexOf('<table>'));
});

test('alasan blocked disebut di daftar perhatian, dan pergeseran yang dibatalkan tidak', () => {
  const state = sampleState(), item = state.items.find((i) => i.id === 1);
  hold(item, 'blocked', 'Tunggu <vendor>');
  item.history[0].cancelled = true;
  const list = render(state).split('<table>')[0];
  assert.match(list, /Blocked sejak 9 Des: Tunggu &lt;vendor&gt;/);
  assert.doesNotMatch(list, /Tergeser Adhoc/);
});

test('tanpa masalah, daftar perhatian tidak ada', () => {
  const state = sampleState();
  state.items = state.items.filter((i) => i.id === 10);
  assert.equal(heading(render(state)), 'Progress 33%, tidak ada yang tertinggal');
  assert.deepEqual(urgent(render(state)), []);
});

test('deprio keluar dari persentase, tertinggal, dan meleset', () => {
  const state = sampleState();
  hold(state.items.find((i) => i.id === 1), 'deprio', 'Fokus <lain>');
  const html = render(state);
  assert.equal(heading(html), 'Progress 44%, 2 project tertinggal');
  assert.deepEqual(['Deprio', 'Ongoing'].map((k) => count(html, k)), [1, 3]);
  assert.deepEqual(urgent(html), [6, 4]);
  assert.match(html, /1 project deprio tidak dihitung/);
  assert.match(html, /Fokus &lt;lain&gt;, sejak 9 Des/);
});

test('menyaring tabel menurut status', () => {
  assert.deepEqual(rows(render(sampleState(), { filter: 'Belum mulai' })), [3]);
  assert.match(render(sampleState(), { filter: 'Blocked' }), /Tidak ada project dengan status ini/);
  assert.match(render(sampleState(), { filter: 'Ongoing' }), /data-v="Ongoing" aria-pressed="true"/);
});

test('menyaring menurut engineer mengubah semua angka', () => {
  const html = render(sampleState(), { engineerId: 3 });
  assert.equal(heading(html), 'Progress 50%, 1 project tertinggal');
  assert.deepEqual(rows(html).sort(), [10, 6]);
  assert.doesNotMatch(html, /OKR belum punya project/);
});

test('batang per engineer memakai skala yang sama dan jumlahnya tertulis', () => {
  const html = render(sampleState());
  assert.deepEqual([...html.matchAll(/class="stack thin" style="width:([\d.]+)%"/g)].map((m) => Number(m[1])), [100, 50, 100]);
  assert.match(html, /Engineer A.*1 Ongoing, 1 Belum mulai/s);
});

test('semester atau engineer yang sudah dihapus kembali ke semua', () => {
  const html = render(sampleState(), { semesterId: 99, engineerId: 99 });
  assert.equal(rows(html).length, 5);
  assert.match(html, /2 OKR belum punya project/);
});

test('belum ada project', () => {
  assert.equal(heading(render(emptyState(), { semesterId: null })), 'Belum ada project OKR');
  assert.equal(heading(render(sampleState(), { semesterId: 2 })), 'Belum ada project di pilihan ini');
  assert.doesNotMatch(render(emptyState(), { semesterId: null }), /NaN|undefined/);
});

test('semua project tanpa checklist: progress tidak bisa dihitung', () => {
  const state = sampleState();
  state.items.forEach((i) => { i.steps = []; });
  assert.match(heading(render(state)), /^Progress belum bisa dihitung, /);
});

test('project tiap engineer urut menurut priority', () => {
  const state = sampleState();
  assert.deepEqual(rows(render(state, { engineerId: 1 })), [1, 3]);
  state.items.find((i) => i.id === 3).priority = 'high';
  const html = render(state, { engineerId: 1 });
  assert.deepEqual(rows(html), [3, 1]);
  assert.match(html, /<td>High<\/td>.*<td>Normal<\/td>/s);
});
