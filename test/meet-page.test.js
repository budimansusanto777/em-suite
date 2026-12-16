import test from 'node:test';
import assert from 'node:assert/strict';
import { nextMeetingDate } from '../shared/dates.js';
import { emptyState, sampleState, TODAY } from './fixture.js';
import { renderMeet } from '../public/js/pages/meet.js';

const view = (o) => ({ engineerId: null, drafts: {}, newAction: '', ...o });
const section = (html, title) => html.split('<section>').find((part) => part.includes(`<h2>${title}</h2>`)) ?? '';
const open = (s, engineerId = 1) => s.meetings.find((m) => m.engineerId === engineerId && !m.closed);

test('tanggal pertemuan berikutnya selalu setelah hari ini', () => {
  assert.equal(nextMeetingDate('2026-12-15', '2026-12-15'), '2026-12-22');
  assert.equal(nextMeetingDate('2026-12-01', '2026-12-15'), '2026-12-22');
  assert.equal(nextMeetingDate('2026-12-30', '2026-12-15'), '2027-01-06');
});

test('1 on 1 engineer pertama', () => {
  const html = renderMeet(sampleState(), view(), TODAY);
  assert.match(html, /<h1>1 on 1 Engineer A, 15 Des<\/h1>/);
  assert.match(html, /0 dari 2 sudah dibahas/);
  assert.match(html, /Terbawa dari 8 Des/);
  assert.match(html, /2 action item akan terbawa ke 22 Des/);
  assert.doesNotMatch(section(html, 'Action item'), /Minta akses staging/);
});

test('hasil bahasan terlihat dan terhitung', () => {
  const s = sampleState();
  open(s).topics = [{ itemId: 1, label: '', outcome: 'ok', progress: null, used: null }];
  const html = renderMeet(s, view(), TODAY);
  assert.match(html, /1 dari 2 sudah dibahas/);
  assert.match(html, /data-act="discussOk" data-v="1" aria-pressed="true"/);
  assert.match(html, /data-act="discussOk" data-v="3" aria-pressed="false"/);
});

test('pekerjaan yang selesai di pertemuan ini ditandai Selesai', () => {
  const s = sampleState();
  s.items.find((i) => i.id === 1).doneOn = TODAY;
  open(s).topics = [{ itemId: 1, label: '', outcome: 'ok', progress: null, used: null }];
  const html = renderMeet(s, view(), TODAY);
  assert.match(html, /data-act="finishItem" data-v="1" aria-pressed="true"/);
  assert.match(html, /data-act="discussOk" data-v="1" aria-pressed="false"/);
  assert.match(html, /data-act="target" data-v="1" aria-pressed="false"[^>]*disabled/);
});

test('bagian Selesai sejak 1 on 1 terakhir hanya ada kalau ada isinya', () => {
  const s = sampleState();
  assert.match(section(renderMeet(s, view(), TODAY), 'Selesai sejak 1 on 1 terakhir'), /Perbaiki laporan harian/);
  assert.equal(section(renderMeet(s, view({ engineerId: 2 }), TODAY), 'Selesai sejak 1 on 1 terakhir'), '');
});

test('pertemuan sebelumnya hanya bisa dibaca', () => {
  const html = section(renderMeet(sampleState(), view(), TODAY), 'Pertemuan sebelumnya');
  assert.match(html, /8 Des.*Approval tertahan\..*OKR-1: Ubah alur approval.*Meleset.*progress 25%.*waktu terpakai 67%.*Minta akses staging/s);
  assert.ok(html.indexOf('8 Des') < html.indexOf('1 Des<'));
  assert.doesNotMatch(html, /<button|<input|<textarea/);
});

test('catatan tampil apa adanya, dan yang belum tersimpan didahulukan', () => {
  const s = sampleState();
  open(s).note = '</textarea><b>tebal</b>';
  assert.doesNotMatch(renderMeet(s, view(), TODAY), /<b>tebal/);
  assert.match(renderMeet(s, view(), TODAY), /&lt;\/textarea&gt;&lt;b&gt;tebal/);
  // HTML drops the first line break in a textarea, so one is added to keep the note's own.
  const html = renderMeet(s, view({ drafts: { [open(s).id]: 'ketikan baru' } }), TODAY);
  assert.match(html, />\nketikan baru<\/textarea>/);
  assert.match(html, /Belum tersimpan/);
});

test('engineer nonaktif tidak bisa dipilih', () => {
  const s = sampleState();
  s.engineers[0].active = false;
  const html = renderMeet(s, view({ engineerId: 1 }), TODAY);
  assert.match(html, /<h1>1 on 1 Engineer B, 17 Des<\/h1>/);
  assert.doesNotMatch(html, /Engineer A/);
  assert.match(renderMeet(emptyState(), view(), TODAY), /<h1>Belum ada engineer<\/h1>/);
  s.engineers.forEach((e) => { e.active = false; });
  assert.match(renderMeet(s, view(), TODAY), /<h1>Semua engineer nonaktif<\/h1>/);
});

test('jadwal engineer tampil di penggaris di atas bahasannya', () => {
  const html = renderMeet(sampleState(), view(), TODAY), [strip] = html.split('<section>');
  assert.match(strip, /class="flag"/);
  assert.deepEqual([...strip.matchAll(/class="bar[^>]*data-v="(\d+)"/g)].map((m) => Number(m[1])), [1, 2, 3]);
});

test('action item yang selesai di pertemuan ini masih tampil tercentang', () => {
  const s = sampleState();
  s.actions[0].doneMeetingId = open(s).id;
  const html = renderMeet(s, view(), TODAY);
  assert.match(html, /data-act="tickAction" data-v="1" checked/);
  assert.match(html, /1 action item akan terbawa/);
});
