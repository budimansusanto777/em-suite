import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, sampleState, TODAY } from './fixture.js';
import { defaultSemester, renderOkr } from '../public/js/pages/okr.js';

const heading = (html) => html.match(/<h1>(.*?)<\/h1>/)[1];
/** Markup of one OKR with its projects. */
const group = (html, code) => html.split('<tbody>').find((part) => part.includes(`${code} `)) ?? '';

test('ringkasan OKR per semester', () => {
  const s = sampleState();
  assert.equal(heading(renderOkr(s, { semesterId: 1 }, TODAY)), '1 OKR meleset. 2 OKR tertinggal. 1 OKR belum dijadwalkan.');
  assert.equal(heading(renderOkr(s, { semesterId: 2 }, TODAY)), '1 OKR belum dijadwalkan.');
});

test('OKR menggabungkan progress semua project-nya', () => {
  const html = group(renderOkr(sampleState(), { semesterId: 1 }, TODAY), 'OKR-1');
  const [head] = html.split('</tr>');
  assert.match(head, /43%/);
  assert.match(head, /Meleset/);
  assert.match(head, /18 Des/);
  assert.match(html, /Ubah alur approval.*Engineer A.*50%.*122%.*11 dari 9 hari/s);
  assert.match(html, /Halaman approval.*Engineer C.*33%.*40%.*Sesuai/s);
});

test('project yang melewati akhir semester ditandai', () => {
  const html = renderOkr(sampleState(), { semesterId: 1 }, TODAY);
  assert.match(group(html, 'OKR-4'), /lewat akhir semester/);
  assert.doesNotMatch(group(html, 'OKR-1'), /lewat akhir semester/);
});

test('project tanpa checklist disebut belum dihitung', () => {
  const s = sampleState();
  s.items.find((i) => i.id === 10).steps = [];
  const html = group(renderOkr(s, { semesterId: 1 }, TODAY), 'OKR-1');
  assert.match(html, /50%/);
  assert.match(html, /1 project tanpa checklist, belum dihitung/);
});

test('OKR tanpa semester tampil di semua semester', () => {
  const s = sampleState();
  s.okrs[4].semesterId = null;
  assert.equal(group(renderOkr(s, { semesterId: 1 }, TODAY), 'OKR-5'), '');
  assert.match(group(renderOkr(s, { semesterId: null }, TODAY), 'OKR-5'), /Migrasi cron lama/);
});

test('semester bawaan adalah yang memuat hari ini', () => {
  assert.equal(defaultSemester(sampleState(), TODAY), 1);
  assert.equal(defaultSemester(sampleState(), '2027-01-01'), 2);
  assert.equal(defaultSemester(sampleState(), '2028-01-01'), null);
});

test('tanpa OKR', () => {
  const html = renderOkr(emptyState(), { semesterId: null }, TODAY);
  assert.equal(heading(html), 'Belum ada OKR.');
  assert.match(html, /Tambah OKR/);
  const s = sampleState();
  s.okrs = s.okrs.slice(0, 1);
  assert.equal(heading(renderOkr(s, { semesterId: 2 }, TODAY)), 'Belum ada OKR di semester ini.');
});

test('teks OKR tidak menjadi HTML, dan project tidak bisa ditambah tanpa engineer', () => {
  const s = sampleState();
  s.okrs[0].name = '<img src=x>';
  s.items[1].title = '<img src=y>';
  assert.doesNotMatch(renderOkr(s, { semesterId: 1 }, TODAY), /<img/);
  s.engineers.forEach((e) => { e.active = false; });
  assert.doesNotMatch(renderOkr(s, { semesterId: 1 }, TODAY), /Tambah project/);
});

test('semester terpilih yang sudah dihapus kembali ke semua semester', () => {
  assert.match(renderOkr(sampleState(), { semesterId: 99 }, TODAY), /OKR-1 /);
});

test('project dalam satu OKR urut menurut priority, lalu tanggal mulai', () => {
  const s = sampleState(), titles = () => [...group(renderOkr(s, { semesterId: 1 }, TODAY), 'OKR-1').matchAll(/data-act="detail"[^>]*>([^<]*)<\/button><\/td><td>(\w+)</g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(titles(), [['Ubah alur approval', 'Normal'], ['Halaman approval', 'Normal']]);
  s.items.find((i) => i.id === 10).priority = 'high';
  s.items.find((i) => i.id === 1).priority = 'low';
  assert.deepEqual(titles(), [['Halaman approval', 'High'], ['Ubah alur approval', 'Low']]);
});
