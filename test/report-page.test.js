import test from 'node:test';
import assert from 'node:assert/strict';
import { leaveShifted, sampleState, TODAY } from './fixture.js';
import { defaultRange, rangeError, renderReport, reportRows } from '../public/js/pages/report.js';

const DEC = { from: '2026-12-01', to: '2026-12-14', engineerId: null };
const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
const row = (html, title) => html.split('<tr>').find((part) => part.includes(title)) ?? '';
const section = (html, title) => html.split('<section>').find((part) => part.includes(`<h2>${title}</h2>`)) ?? '';

test('ringkasan laporan', () => {
  assert.equal(heading(renderReport(sampleState(), DEC, TODAY)), '2 dari 6 pekerjaan lewat estimasi, 2 pekerjaan di luar OKR');
});

test('baris engineer menyebut jumlah dan persen pekerjaan yang selesai', () => {
  const s = sampleState(), engineer = (name) => row(renderReport(s, DEC, TODAY), `rowgroup" colspan="6">${name}`).split('</tr>')[0];
  const own = s.items.filter((i) => [1, 2, 6].includes(i.id));
  own.forEach((i, at) => { i.engineerId = 1; i.doneOn = at < 2 ? '2026-12-11' : null; });
  s.items.filter((i) => !own.includes(i)).forEach((i) => { i.engineerId = 2; i.doneOn = null; });
  assert.match(engineer('Engineer A'), /2 \/ 3 selesai, 67%/);
  assert.match(engineer('Engineer B'), /0 \/ 3 selesai, 0%/);
});

test('estimasi dibanding aktual', () => {
  const html = renderReport(sampleState(), DEC, TODAY);
  assert.match(row(html, 'Ubah alur approval'), /9 hari.*11 hari.*sampai hari ini.*Lebih 2 hari.*Berjalan, target 18 Des.*50%.*2 dari 4 langkah/s);
  assert.match(row(html, 'Perbaiki laporan harian'), /5 hari.*5 hari.*Tepat.*Selesai 11 Des.*100%/s);
  assert.match(row(html, 'Halaman approval'), /Masih dalam estimasi/);
});

test('adhoc menyebut project yang digesernya, kecuali pergeserannya dibatalkan', () => {
  const s = sampleState(), extra = () => section(renderReport(s, DEC, TODAY), 'Tambahan di luar OKR');
  assert.match(extra(), /Perbaiki laporan harian.*OKR-1: Ubah alur approval mundur 5 hari kerja/s);
  s.items.find((i) => i.id === 1).history[0].cancelled = true;
  assert.doesNotMatch(extra(), /mundur/);
});

test('project yang mundur karena cuti tetap Tepat', () => {
  const s = leaveShifted();
  s.items.find((i) => i.id === 1).doneOn = '2026-12-22';
  assert.match(row(renderReport(s, { ...DEC, to: '2026-12-22' }, '2026-12-22'), 'Ubah alur approval'), /10 hari.*10 hari.*Tepat/s);
});

test('selesai lebih cepat dan belum mulai', () => {
  const s = sampleState();
  s.items.find((i) => i.id === 2).doneOn = '2026-12-09';
  const html = renderReport(s, { ...DEC, to: '2026-12-31' }, TODAY);
  assert.match(row(html, 'Perbaiki laporan harian'), /Lebih cepat 2 hari/);
  assert.match(row(html, 'Bersihkan alert lama'), /Belum mulai/);
  assert.doesNotMatch(row(html, 'Bersihkan alert lama'), /0 hari|Masih dalam/);
});

test('jadwal yang masuk rentang', () => {
  const ids = (o) => {
    const { work, extra, away } = reportRows(sampleState(), { ...DEC, ...o }, TODAY);
    return [work, extra, away].map((list) => list.map((i) => i.id));
  };
  assert.deepEqual(ids({ from: '2026-12-21', to: '2026-12-22', engineerId: 2 }), [[4], [], [9]]);
  assert.deepEqual(ids({ from: '2026-12-12', to: '2026-12-13' })[0], [6, 1, 4, 5]);
  assert.deepEqual(ids({ from: '2026-12-15', to: '2026-12-15' })[1], [5]); // Past its target but still running.
  assert.match(section(renderReport(sampleState(), { from: '2026-12-21', to: '2026-12-22', engineerId: 2 }, TODAY), 'Tidak tersedia'), /Engineer B, Cuti.*21 Des sampai 22 Des/s);
});

test('rentang tanpa hasil, terbalik, dan bawaan', () => {
  assert.equal(heading(renderReport(sampleState(), { from: '2025-01-01', to: '2025-01-31', engineerId: null }, TODAY)), 'Tidak ada pekerjaan di rentang ini');
  assert.equal(rangeError({ from: '2026-12-02', to: '2026-12-01' }), 'Tanggal akhir harus setelah tanggal awal.');
  assert.equal(rangeError({ from: '', to: '2026-12-01' }), 'Isi kedua tanggalnya.');
  assert.equal(rangeError({ from: '0002-12-01', to: '2026-12-01' }), 'Isi kedua tanggalnya.'); // A year that is still being typed.
  assert.equal(rangeError(DEC), null);
  assert.deepEqual(defaultRange(TODAY), { from: '2026-12-02', to: TODAY });
});

test('teks pengguna di laporan tidak menjadi HTML', () => {
  const s = sampleState();
  s.items.forEach((i) => { i.title = '<img src=x>'; i.description = '<img src=y>'; });
  s.engineers[0].name = '<img src=z>';
  assert.doesNotMatch(renderReport(s, DEC, TODAY), /<img/);
});
