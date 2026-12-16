import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, sampleState, TODAY } from './fixture.js';
import { renderFollow } from '../public/js/pages/follow.js';
import { followUpForm, itemDetail } from '../public/js/forms.js';

const view = (o) => ({ status: 'open', group: 'due', person: '', just: new Set(), ...o });
const follow = (id, o) => ({ id, text: `Hal ${id}`, person: 'PM', due: null, itemId: null, doneOn: null, ...o });
const withFollowUps = (...followUps) => ({ ...sampleState(), actions: [], followUps });
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
/** Group names with the texts listed under each. */
const groups = (html) => html.split('<section>').slice(1).map((part) => [part.match(/<h2>(.*?)<\/h2>/)[1], ...[...part.matchAll(/data-act="tickFollow"[^>]*><span>(.*?)</g)].map((m) => m[1])]);

test('follow up dikelompokkan menurut tenggat', () => {
  const s = withFollowUps(follow(1), follow(2, { due: '2026-12-21' }), follow(3, { due: '2026-12-20' }), follow(4, { due: TODAY }), follow(5, { due: '2026-12-11' }), follow(6, { due: '2026-12-10' }));
  const html = renderFollow(s, view(), TODAY);
  assert.equal(heading(html), '2 follow up lewat tenggat, 1 untuk hari ini');
  assert.deepEqual(groups(html), [['Lewat tenggat', 'Hal 6', 'Hal 5'], ['Hari ini', 'Hal 4'], ['Minggu ini', 'Hal 3'], ['Nanti', 'Hal 2'], ['Tanpa tenggat', 'Hal 1']]);
  assert.match(html, /Lewat 2 hari kerja/);
});

test('tenggat ditandai di penggaris, dan keterlambatan ditarik sampai hari ini', () => {
  const draw = (due, o) => renderFollow(withFollowUps(follow(1, { due, ...o })), view({ status: o?.doneOn ? 'done' : 'open' }), TODAY);
  const at = (n) => `${(n + 0.5) / 35 * 100}%`; // The ruler starts on 30 November.
  assert.match(draw('2026-12-11'), new RegExp(`class="lag" style="left:${at(11)};width:${4 / 35 * 100}%"></i><i class="due late" style="left:${at(11)}"`));
  assert.match(draw(TODAY), /class="due now"/);
  assert.doesNotMatch(draw('2026-12-18'), /class="lag"/);
  assert.match(draw('2026-12-11', { doneOn: TODAY }), /class="due done"/);
  assert.doesNotMatch(draw('2026-12-11', { doneOn: TODAY }), /class="lag"/);
});

test('tenggat di luar penggaris tidak ditandai di tanggal yang salah', () => {
  const draw = (due) => renderFollow(withFollowUps(follow(1, { due })), view(), TODAY);
  assert.doesNotMatch(draw('2027-03-01'), /class="due /);
  assert.doesNotMatch(draw('2026-10-01'), /class="due /);
  assert.match(draw('2026-10-01'), /class="lag" style="left:0%/);
});

test('tenggat Jumat di hari Sabtu tidak disebut lewat 0 hari', () => {
  const html = renderFollow(withFollowUps(follow(1, { due: '2026-12-18' })), view(), '2026-12-19');
  assert.match(html, /Lewat tenggat<\/span>/);
  assert.doesNotMatch(html, /Lewat 0/);
});

test('action item ikut tampil dengan asalnya, dan terkunci setelah 1 on 1 ditutup', () => {
  const open = renderFollow(sampleState(), view(), TODAY);
  assert.equal(heading(open), '3 follow up terbuka, tidak ada yang lewat tenggat');
  assert.match(open, /Tulis langkah rilis approval<small>Untuk Engineer A\. Dari 1 on 1 1 Des</);
  const done = renderFollow(sampleState(), view({ status: 'done' }), TODAY);
  assert.deepEqual(groups(done), [['Sudah selesai', 'Minta akses staging']]);
  assert.match(done, /data-v="a3" checked disabled/);
  assert.match(done, /Selesai di 1 on 1 8 Des/);
  assert.doesNotMatch(done, /data-act="editFollow"/);
});

test('per orang menyatukan engineer dan orang lain', () => {
  const s = sampleState();
  s.followUps = [follow(1), follow(2, { person: 'Engineer A' })];
  assert.deepEqual(groups(renderFollow(s, view({ group: 'person' }), TODAY)).map(([name, ...list]) => [name, list.length]), [['Engineer A', 3], ['Engineer B', 1], ['PM', 1]]);
});

test('saringan orang yang sudah tidak ada diabaikan', () => {
  const s = withFollowUps(follow(1), follow(2, { person: 'QA' }));
  assert.deepEqual(groups(renderFollow(s, view({ person: 'QA' }), TODAY)), [['Tanpa tenggat', 'Hal 2']]);
  assert.equal(groups(renderFollow(s, view({ person: 'Sudah pergi' }), TODAY))[0].length, 3);
});

test('yang baru dicentang tetap terlihat di tempatnya', () => {
  const s = withFollowUps(follow(1, { doneOn: TODAY }), follow(2));
  assert.deepEqual(groups(renderFollow(s, view(), TODAY)), [['Tanpa tenggat', 'Hal 2']]);
  assert.deepEqual(groups(renderFollow(s, view({ just: new Set(['f1']) }), TODAY)), [['Tanpa tenggat', 'Hal 1', 'Hal 2']]);
  assert.deepEqual(groups(renderFollow(s, view({ status: 'done', just: new Set(['f2']) }), TODAY)), [['Sudah selesai', 'Hal 1', 'Hal 2']]);
});

test('halaman kosong', () => {
  const html = renderFollow(emptyState(), view(), TODAY);
  assert.equal(heading(html), 'Tidak ada follow up terbuka');
  assert.match(html, /data-act="addFollow"/);
  assert.match(renderFollow(emptyState(), view({ status: 'done' }), TODAY), /Belum ada yang selesai/);
});

test('form follow up', () => {
  const s = sampleState();
  s.items.find((i) => i.id === 10).doneOn = TODAY;
  s.followUps = [follow(1, { due: '2026-12-18', itemId: 10 })];
  const blank = followUpForm(s, null, 1);
  assert.match(blank, /data-form="followUp" data-id=""/);
  assert.match(blank, /<option value="1" selected>OKR-1: Ubah alur approval/);
  assert.doesNotMatch(blank, /Halaman approval|Perbaiki laporan|deleteFollow/);
  assert.match(blank, /<option value="Engineer A">/);
  const edit = followUpForm(s, 'f1');
  assert.match(edit, /name="due" value="2026-12-18"/);
  assert.match(edit, /<option value="10" selected>OKR-1: Halaman approval/); // Finished, but already chosen.
  assert.match(edit, /data-act="deleteFollow" data-v="1"/);
  const action = followUpForm(s, 'a1');
  assert.match(action, /data-form="actionItem" data-id="1"/);
  assert.match(action, /name="person"[^>]*disabled/);
  assert.doesNotMatch(action, /deleteFollow/);
});

test('detail project menampilkan follow up miliknya saja', () => {
  const s = sampleState();
  s.followUps = [follow(1, { itemId: 10 }), follow(2)];
  s.actions[0].itemId = 10;
  const detail = (id) => itemDetail(s, s.items.find((i) => i.id === id), TODAY);
  assert.match(detail(10), /Hal 1/);
  assert.match(detail(10), /Tulis langkah rilis approval/);
  assert.doesNotMatch(detail(10), /Hal 2/);
  assert.match(detail(10), /data-act="addFollow" data-v="10"/);
  assert.doesNotMatch(detail(2), /Follow up/);
});

test('teks pengguna di follow up tidak menjadi HTML', () => {
  const s = withFollowUps(follow(1, { text: '<img src=x>', person: '<img src=y>', itemId: 1 }));
  s.items.find((i) => i.id === 1).title = '<img src=z>';
  for (const group of ['due', 'person']) assert.doesNotMatch(renderFollow(s, view({ group }), TODAY), /<img/);
  assert.doesNotMatch(followUpForm(s, 'f1'), /<img/);
});
