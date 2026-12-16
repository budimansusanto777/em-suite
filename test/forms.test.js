import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, leaveShifted, sampleState, TODAY } from './fixture.js';
import * as forms from '../public/js/forms.js';

const find = (s, id) => s.items.find((i) => i.id === id);
const input = (html, name) => html.match(new RegExp(`<(input|select|textarea)[^>]*name="${name}"[^>]*>`))?.[0] ?? '';

test('form jadwal terisi dari tanggal yang diklik', () => {
  const html = forms.itemForm(sampleState(), { engineerId: 2, start: '2026-12-21', end: '2026-12-25' });
  assert.match(input(html, 'start'), /value="2026-12-21"/);
  assert.match(input(html, 'end'), /value="2026-12-25"/);
  assert.match(html, /<option value="2" selected>Engineer B/);
  assert.match(html, /<option value="2" selected>Adhoc/);
});

test('form project dari OKR', () => {
  const html = forms.itemForm(sampleState(), { okrId: 5, start: TODAY, end: TODAY });
  assert.match(html, /<option value="1" selected>OKR/);
  assert.match(html, /<option value="5" selected>OKR-5 Migrasi cron lama \(belum dijadwalkan\)/);
});

test('yang bisa digeser hanya project yang belum selesai, dan engineer nonaktif tidak ditawarkan', () => {
  const s = sampleState();
  find(s, 4).doneOn = TODAY;
  s.engineers[1].active = false;
  const html = forms.itemForm(s, { start: TODAY, end: TODAY });
  const push = html.slice(html.indexOf('name="pushItemId"'));
  assert.match(push, /Ubah alur approval/);
  assert.doesNotMatch(push, /Jadwal pengiriman|Bantu audit/);
  assert.doesNotMatch(html, /Engineer B/);
});

test('tanpa OKR, jenis OKR tidak ditawarkan', () => {
  const s = { ...emptyState(), engineers: sampleState().engineers };
  assert.doesNotMatch(forms.itemForm(s, { start: TODAY, end: TODAY }), />OKR<\/option>/);
});

test('tanggal terkunci saat ada riwayat berlaku', () => {
  const s = sampleState(), locked = forms.editItemForm(s, find(s, 1));
  assert.match(input(locked, 'start'), /disabled/);
  assert.match(input(locked, 'plannedEnd'), /disabled/);
  assert.match(locked, /Tanggal terkunci karena target sudah pernah diubah/);
  find(s, 1).history[0].cancelled = true;
  assert.doesNotMatch(input(forms.editItemForm(s, find(s, 1)), 'start'), /disabled/);
});

test('engineer nonaktif tetap terpilih saat jadwal lamanya diubah', () => {
  const s = sampleState();
  s.engineers[1].active = false;
  assert.match(forms.editItemForm(s, find(s, 4)), /<option value="2" selected>Engineer B/);
});

test('detail menawarkan tindakan yang sesuai keadaan', () => {
  const s = sampleState(), detail = (id) => forms.itemDetail(s, find(s, id), TODAY);
  assert.match(detail(1), /Batalkan perubahan terakhir/);
  assert.match(detail(1), /Bagian dari OKR-1 Percepat approval/);
  assert.match(detail(1), /11 Des menjadi 18 Des/);
  assert.doesNotMatch(detail(10), /Batalkan perubahan terakhir/);
  assert.match(detail(10), /Ubah target/);
  assert.match(detail(2), /Ubah tanggal selesai/);
  assert.match(detail(2), /Buka lagi/);
  assert.doesNotMatch(detail(2), /Ubah target/);
  assert.doesNotMatch(detail(9), /Tandai selesai|Phabricator|Progress/);
});

test('riwayat yang dibatalkan tetap terlihat dengan tandanya', () => {
  const s = sampleState();
  find(s, 1).history[0].cancelled = true;
  const html = forms.itemDetail(s, find(s, 1), TODAY);
  assert.match(html, /11 Des menjadi 18 Des.*Dibatalkan/s);
  assert.doesNotMatch(html, /Batalkan perubahan terakhir/);
});

test('hapus jadwal menawarkan pengembalian hanya untuk pergeseran terakhir', () => {
  const s = leaveShifted(), leave = find(s, 20);
  assert.match(forms.deleteItemForm(s, leave), /Kembalikan target OKR-1: Ubah alur approval ke 18 Des/);
  find(s, 1).history.push({ ...find(s, 1).history[0], id: 2, causeItemId: null, from: '2026-12-22', to: '2026-12-24' });
  assert.doesNotMatch(forms.deleteItemForm(s, leave), /Kembalikan target/);
});

test('target baru mengusulkan tiga hari kerja setelah target atau hari ini', () => {
  const s = sampleState();
  assert.match(input(forms.targetForm(s, find(s, 1), TODAY), 'to'), /value="2026-12-23"/);
  assert.match(input(forms.targetForm(s, find(s, 5), TODAY), 'to'), /value="2026-12-18"/);
  assert.match(input(forms.targetForm(s, find(s, 1), TODAY), 'to'), /min="2026-12-01"/);
  assert.match(forms.targetForm(s, find(s, 1), TODAY), /Adhoc: Perbaiki laporan harian/);
});

test('tanggal selesai dibatasi mulai sampai hari ini', () => {
  const s = sampleState();
  assert.match(input(forms.finishForm(find(s, 1), TODAY), 'doneOn'), /min="2026-12-01" max="2026-12-15" value="2026-12-15"/);
  assert.match(input(forms.finishForm(find(s, 2), TODAY), 'doneOn'), /value="2026-12-11"/);
});

test('OKR hanya bisa dihapus kalau tanpa project', () => {
  const s = sampleState();
  assert.doesNotMatch(forms.okrForm(s, s.okrs[0], null), /Hapus OKR/);
  assert.match(forms.okrForm(s, s.okrs[4], null), /Hapus OKR/);
  assert.match(forms.okrForm(s, null, 2), /<option value="2" selected>Semester 1 2027/);
});

test('daftar semester, jenis, dan engineer', () => {
  const s = sampleState();
  assert.equal(forms.semesterForm(s).match(/data-id="\d+"/g).length, 2);
  assert.match(forms.semesterForm(s), /aria-label="Hapus Semester 2 2026" disabled/);
  assert.equal(forms.typeForm(s).match(/data-act="removeRow"[^>]*disabled/g).length, 3);
  assert.match(forms.engineerForm(s, TODAY), /value="Engineer A"/);
  assert.match(forms.engineerForm(emptyState(), TODAY), /data-field="meetingDate"/);
});

test('priority ada di form dan detail project, tidak di jadwal lain', () => {
  const s = sampleState();
  find(s, 1).priority = 'high';
  assert.match(forms.itemForm(s, { okrId: 5, start: TODAY, end: TODAY }), /<option value="medium" selected>Medium/);
  assert.match(forms.editItemForm(s, find(s, 1)), /<option value="high" selected>High/);
  assert.equal(input(forms.editItemForm(s, find(s, 2)), 'priority'), '');
  assert.match(forms.itemDetail(s, find(s, 1), TODAY), /Priority: High/);
  assert.doesNotMatch(forms.itemDetail(s, find(s, 2), TODAY), /Priority/);
});
