import test from 'node:test';
import assert from 'node:assert/strict';
import { editItemForm, itemDetail, itemForm, statusForm } from '../public/js/forms.js';
import { renderMeet } from '../public/js/pages/meet.js';
import { renderOkr } from '../public/js/pages/okr.js';
import { renderReport } from '../public/js/pages/report.js';
import { renderTimeline } from '../public/js/pages/timeline.js';
import { statusText } from '../public/js/ui.js';
import { hold, sampleState, TODAY } from './fixture.js';

/** Sample data with item `id` on hold. */
function held(id, kind, reason) {
  const state = sampleState();
  const item = hold(state.items.find((i) => i.id === id), kind, reason);
  return { state, item };
}
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
const bar = (html, id) => html.match(new RegExp(`<button class="bar[^>]*data-v="${id}".*?</button>`, 's'))?.[0] ?? '';

test('detail menampilkan status, alasan, dan tombolnya', () => {
  const { state, item } = held(1, 'blocked', 'Tunggu <vendor>');
  const html = itemDetail(state, item, TODAY);
  assert.match(html, /Blocked<\/span> sejak 9 Des: Tunggu &lt;vendor&gt;/);
  assert.match(html, /data-act="status" data-v="1"/);
  assert.match(html, /data-act="target"/);
  assert.doesNotMatch(itemDetail(state, state.items.find((i) => i.id === 2), TODAY), /data-act="status"/);
});

test('pekerjaan deprio tidak menawarkan ubah target', () => {
  const { state, item } = held(1, 'deprio');
  const html = itemDetail(state, item, TODAY);
  assert.doesNotMatch(html, /data-act="(target|cancelTarget)"/);
  assert.match(statusText(state, item, TODAY), /Ditunda, tidak dihitung/);
  assert.doesNotMatch(itemForm(state, { start: TODAY, end: TODAY }), /<option value="1">OKR-1: Ubah alur approval/);
  assert.match(editItemForm(state, item), /Ubah pekerjaan/);
});

test('form status menyebut status otomatis dan mengisi target lanjutan', () => {
  const { state, item } = held(10, 'deprio', 'Fokus lain');
  const html = statusForm(item, TODAY);
  assert.match(html, /Otomatis, sekarang Ongoing/);
  assert.match(html, /value="deprio" checked/);
  assert.match(html, /Fokus lain/);
  // Four weekdays of deprio, 9 to 14 December, added to the target of 18 December.
  assert.match(html, /name="to"[^>]*value="2026-12-24"/);
  assert.doesNotMatch(statusForm(state.items.find((i) => i.id === 1), TODAY), /name="to"/);
});

test('target lanjutan tidak pernah di masa lalu, dan tetap kalau deprio baru mulai hari ini', () => {
  const { item } = held(10, 'deprio');
  item.currentEnd = '2026-12-04';
  assert.match(statusForm(item, TODAY), /name="to"[^>]*value="2026-12-15"/);
  item.holds[0].from = TODAY;
  assert.match(statusForm(item, TODAY), /name="to"[^>]*value="2026-12-04"/);
});

test('mundur karena deprio disebut sendiri', () => {
  const state = sampleState(), item = state.items.find((i) => i.id === 10);
  item.currentEnd = '2026-12-23';
  item.history = [{ id: 9, from: '2026-12-18', to: '2026-12-23', reason: 'Deprio: x', causeItemId: null, causeAway: false, causeHold: 3, cancelled: false }];
  assert.match(statusText(state, item, TODAY), /Mundur 3 hari kerja karena deprio/);
  assert.doesNotMatch(statusText(state, item, TODAY), /class="late"/);
  assert.match(bar(renderTimeline(state, { semesterId: null }, '2026-12-18'), 10), /class="leave"/);
});

test('timeline tidak menghitung deprio', () => {
  const { state } = held(1, 'deprio');
  const html = renderTimeline(state, { semesterId: null }, TODAY);
  assert.match(heading(html), /^1 pekerjaan meleset,/);
  assert.match(bar(html, 1), /class="rest"/);
  assert.match(bar(html, 1), /\(deprio\)/);
  assert.doesNotMatch(bar(html, 1), /class="over"/);
  assert.equal(html.match(/Kosong minggu depan/g).length, 1);
  hold(state.items.find((i) => i.id === 3), 'deprio');
  assert.equal(renderTimeline(state, { semesterId: null }, TODAY).match(/Kosong minggu depan/g).length, 2);
});

test('timeline menandai blocked', () => {
  const { state } = held(4, 'blocked');
  assert.match(bar(renderTimeline(state, { semesterId: null }, TODAY), 4), /\(blocked\)/);
});

test('halaman OKR memakai aturan deprio', () => {
  const { state } = held(1, 'deprio');
  const group = renderOkr(state, { semesterId: 1 }, TODAY).split('<section>').find((part) => part.includes('OKR-1 '));
  const [head] = group.split('<div class="row project');
  assert.match(head, /33%/);
  assert.match(head, /Sesuai/);
  assert.match(group, />Deprio</);
});

test('1 on 1 menampilkan status dan mematikan Meleset selama deprio', () => {
  const { state } = held(1, 'deprio', 'Fokus lain');
  const view = { engineerId: 1, drafts: {}, newAction: '' };
  const html = renderMeet(state, view, TODAY);
  assert.match(html, /Deprio<\/span> sejak 9 Des: Fokus lain/);
  assert.match(html, /data-act="status" data-v="1"/);
  assert.match(html, /data-act="target" data-v="1"[^>]*disabled/);
  state.meetings[1].topics[0].status = 'Blocked';
  assert.match(renderMeet(state, view, TODAY), /Ubah alur approval: Meleset, Blocked, progress 25%/);
});

test('laporan menampilkan status dan tidak menghitung masa deprio', () => {
  const { state } = held(1, 'deprio');
  const row = renderReport(state, {}, TODAY).split('<tr>').find((r) => r.includes('Ubah alur approval'));
  assert.match(row, /Deprio, target 18 Des/);
  assert.match(row, /6 hari/); // 1 to 8 December.
});

test('pekerjaan deprio yang targetnya lama lewat tetap tampil di timeline', () => {
  const { state, item } = held(1, 'deprio');
  Object.assign(item, { start: '2026-09-01', plannedEnd: '2026-09-18', currentEnd: '2026-09-18', history: [] });
  const html = bar(renderTimeline(state, { semesterId: null }, TODAY), 1);
  assert.match(html, /class="rest"/);
  assert.doesNotMatch(html, /class="over"/);
});

test('cuti di dalam masa deprio tidak disebut memotong waktu', () => {
  const state = sampleState(), item = hold(state.items.find((i) => i.id === 10), 'deprio');
  Object.assign(item, { start: '2026-12-07' });
  item.holds[0].to = '2026-12-15';
  state.items = state.items.filter((i) => i === item || i.typeId !== 3);
  const type = state.types.find((t) => t.away);
  state.items.push({ ...item, id: 99, typeId: type.id, okrId: null, title: '', start: '2026-12-10', plannedEnd: '2026-12-11', currentEnd: '2026-12-11', holds: [], history: [] });
  assert.doesNotMatch(statusText(state, item, TODAY), /Terpotong/);
});

test('form status memfokuskan pilihan yang sedang berlaku', () => {
  assert.match(statusForm(held(1, 'deprio').item, TODAY), /value="deprio" checked autofocus/);
});
