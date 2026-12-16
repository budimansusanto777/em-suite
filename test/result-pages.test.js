import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleState, TODAY } from './fixture.js';
import * as forms from '../public/js/forms.js';
import { renderOkr } from '../public/js/pages/okr.js';
import { renderReport } from '../public/js/pages/report.js';

/** Project 1 finished on 11 December, with this result. */
function finished(result = '') {
  const s = sampleState();
  Object.assign(s.items.find((i) => i.id === 1), { doneOn: '2026-12-11', result });
  return s;
}
const find = (s, id) => s.items.find((i) => i.id === id);
const results = (s, o) => renderReport(s, { from: '2026-12-01', to: '2026-12-14', engineerId: null, ...o }, TODAY).split('<section>').find((part) => part.includes('<h2>Hasil project</h2>'));

test('halaman OKR menampilkan hasil, atau tombol untuk mengisinya', () => {
  assert.match(renderOkr(finished('Lebih cepat'), { semesterId: 1 }, TODAY), /Lebih cepat/);
  const html = renderOkr(finished(), { semesterId: 1 }, TODAY);
  assert.equal(html.match(/data-act="result"/g).length, 1);
  assert.match(html, /Hasil belum diisi.*data-act="result" data-v="1"/);
});

test('hasil project yang dibuka lagi tidak ditampilkan', () => {
  const s = finished('Lebih cepat');
  find(s, 1).doneOn = null;
  assert.doesNotMatch(renderOkr(s, { semesterId: 1 }, TODAY), /Lebih cepat/);
  assert.doesNotMatch(forms.itemDetail(s, find(s, 1), TODAY), /Lebih cepat|Isi hasil/);
});

test('detail project selesai menampilkan hasil', () => {
  const detail = (s, id) => forms.itemDetail(s, find(s, id), TODAY);
  assert.match(detail(finished('Lebih cepat'), 1), /Lebih cepat.*Ubah hasil/s);
  assert.match(detail(finished(), 1), /Belum diisi.*Isi hasil/s);
  assert.doesNotMatch(detail(finished(), 2), /Isi hasil/); // Adhoc.
});

test('form selesai dan form hasil', () => {
  const s = finished('Lebih cepat');
  assert.match(forms.finishForm(find(s, 1), TODAY), /name="result"[^>]*>\nLebih cepat<\/textarea>/);
  assert.doesNotMatch(forms.finishForm(find(s, 2), TODAY), /name="result"/);
  assert.match(forms.resultForm(find(s, 1)), /data-form="result" data-id="1".*Lebih cepat/s);
});

test('laporan memuat project OKR yang selesai di rentangnya', () => {
  const s = finished('Lebih cepat');
  assert.match(results(s), /Ubah alur approval.*Lebih cepat.*Selesai 11 Des/s);
  assert.doesNotMatch(results(s), /Perbaiki laporan harian/);
  assert.match(results(s, { to: '2026-12-10' }), /Tidak ada/);
  assert.match(results(s, { engineerId: 2 }), /Tidak ada/);
  assert.match(results(finished()), /data-act="result" data-v="1"/);
});

test('hasil dari pengguna tidak menjadi HTML', () => {
  const s = finished('<img src=x></textarea>');
  for (const html of [renderOkr(s, { semesterId: 1 }, TODAY), results(s), forms.itemDetail(s, find(s, 1), TODAY), forms.resultForm(find(s, 1))]) assert.doesNotMatch(html, /<img/);
});
