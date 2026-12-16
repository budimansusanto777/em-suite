# Follow Up dan hasil project

Status: disetujui pemilik pada 16 Desember 2026 lewat mockup
Acuan tampilan: `mockup/follow-up.html`
Melanjutkan: `2026-12-16-priority-design.md`

## Tujuan

Pemilik ingin satu halaman untuk semua hal yang perlu ditindaklanjuti, dan catatan hasil di setiap project.

## Perilaku: Follow Up

- Follow up berisi teks, orang atau tim yang dituju, tenggat opsional, dan project OKR opsional.
- Action item 1 on 1 ikut tampil dengan keterangan asalnya. Teks, tenggat, dan project-nya bisa diubah dari sini. Orangnya tetap engineer pemilik 1 on 1 itu, dan action item tidak bisa dihapus.
- Daftar terbuka dikelompokkan per tenggat (Lewat tenggat, Hari ini, Minggu ini, Nanti, Tanpa tenggat) atau per orang, dan bisa disaring per orang. Minggu berakhir hari Minggu.
- Baris yang baru dicentang tetap terlihat sampai tampilan diganti, supaya salah klik mudah dibatalkan.
- Action item yang dicentang dari sini tercatat di 1 on 1 yang sedang terbuka. Setelah 1 on 1 itu ditutup, action item tidak bisa diubah lagi.
- Detail project menampilkan follow up miliknya. Kalau project dihapus, follow up tetap ada tanpa project.

## Perilaku: hasil project

- Hanya project OKR yang punya hasil. Bentuknya teks bebas dan opsional.
- Diisi saat menandai selesai, atau sesudahnya lewat Isi hasil.
- Kalau project dibuka lagi, hasilnya disimpan tetapi tidak ditampilkan sampai project selesai lagi.
- Tampil di detail project, di bawah nama project di halaman OKR, dan di bagian Hasil project di Laporan. Laporan memuat project yang tanggal selesainya masuk rentang.
- Project selesai tanpa hasil diberi tombol Isi hasil.

## Pendekatan

- **Dipilih:** tabel baru `followups`, kolom `due` dan `item_id` di `actions`, dan kolom `result` di `items`. Kedua sumber digabung saat ditampilkan. Database naik ke versi 4 dan disalin dulu.
- **Ditolak:** memindahkan action item ke tabel `followups`, karena riwayat 1 on 1 bergantung pada pertemuan asal dan pertemuan selesainya.
- **Ditolak:** hasil berupa angka target dan realisasi, karena pemilik memilih teks bebas.

## Tidak termasuk

Notifikasi, follow up berulang, tenggat di halaman 1 on 1, dan hasil untuk adhoc.
