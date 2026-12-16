# Priority project

Status: disetujui pemilik pada 16 Desember 2026
Melanjutkan: `2026-12-16-dashboard-status-design.md`

## Tujuan

Pemilik ingin menandai project mana yang didahulukan, cukup dengan High, Normal, atau Low.

## Perilaku

- Hanya project OKR yang punya priority. Adhoc dan cuti tidak.
- Bawaannya Normal, termasuk untuk project yang sudah ada sebelum fitur ini.
- Diisi di form Tambah project dan diganti lewat Ubah isi, juga setelah project selesai.
- Tampil di detail project, halaman OKR, dan Dashboard.
- Di OKR dan Dashboard, project dalam satu grup diurutkan High, Normal, Low. Kalau sama, menurut tanggal mulai.
- Priority tidak memengaruhi progress, Tertinggal, atau Meleset.

## Pendekatan

- **Dipilih:** kolom `priority` di `items`. Nilainya `high`, `medium` (tampil sebagai Normal), `low`, atau kosong untuk jadwal selain project. Database naik ke versi 3 dan disalin dulu.
- **Ditolak:** priority di OKR, karena satu OKR bisa punya beberapa project.

## Tidak termasuk

Saringan menurut priority, tanda di Timeline, riwayat perubahan priority, dan persen per langkah checklist.
