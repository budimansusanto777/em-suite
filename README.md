# EM-Suite

Web app lokal untuk satu engineering lead: timeline per engineer, progress OKR, 1 on 1 mingguan, dan laporan estimasi dibanding aktual. Aplikasi hanya bisa dibuka dari laptop ini dan tidak mengirim data ke luar.

**Jangan isi data nasabah di sini.** Catatan 1 on 1 juga berisi data pribadi karyawan, jadi jangan bagikan file database atau backup-nya.

## Menjalankan

Butuh Node 24 atau lebih baru. Tidak ada paket yang perlu dipasang.

```bash
npm start
```

Buka http://localhost:4817. Tekan `Ctrl+C` di terminal untuk berhenti.

## Pertama kali

1. Di Timeline, buka menu **Kelola**, pilih **Engineer**, lalu isi nama serta tanggal 1 on 1 pertamanya.
2. Di menu yang sama, pilih **Semester** dan isi tanggal mulai serta akhirnya.
3. Di halaman OKR, tambah OKR satu per satu. Kode OKR tidak boleh sama, termasuk di semester lain.
4. Jadwalkan project: klik atau tarik tanggal di baris engineer, atau pilih **Tambah project** di halaman OKR. Satu OKR bisa punya beberapa project dengan engineer berbeda.

## Membaca batang

Batang jadwal dibaca dengan cara yang sama di semua halaman. Garis tebal tegak adalah hari ini, dan kolom abu-abu adalah akhir pekan.

- Isi batang adalah progress, bukan tanggal. Kalau isinya berhenti jauh sebelum garis hari ini, project itu tertinggal.
- Arsir merah adalah hari yang lewat dari rencana awal. Arsir abu-abu tegak adalah mundur karena cuti atau deprio.
- Arsir hitam berarti blocked, garis putus-putus berarti deprio, dan warna pudar berarti selesai.

Tombol **Mode gelap** di kanan atas mengganti tema. Pilihannya diingat di browser itu.

## Setiap minggu

1. Buka halaman **1 on 1** dan pilih engineer-nya.
2. Centang langkah yang sudah selesai, lalu pilih hasil setiap pekerjaan:
   - **Sesuai**: sudah dibahas dan tidak ada perubahan.
   - **Meleset**: isi target baru, beserta alasan atau jadwal yang menggesernya.
   - **Selesai**: isi tanggal selesainya.
3. Centang action item yang sudah beres dan tambah yang baru. Catatan tersimpan sendiri.
4. Pilih **Selesaikan 1 on 1**. Action item yang belum beres terbawa ke pertemuan berikutnya. Pertemuan yang sudah ditutup tidak bisa diubah.

Adhoc dan cuti ditambahkan dari Timeline. Kalau menggeser project, pilih project-nya di **Menggeser project** supaya penyebabnya tercatat.

## Priority project

Setiap project punya priority **High**, **Normal**, atau **Low**. Bawaannya Normal. Ganti lewat **Ubah isi** di detail pekerjaan. Di halaman OKR dan Dashboard, project High tampil paling atas di grupnya. Di halaman OKR, project yang sudah selesai selalu paling bawah. Priority tidak memengaruhi progress atau kondisi.

## Status project

Status mengikuti tanggal: **Belum mulai**, **Ongoing**, lalu **Selesai**. Dua status lain dipilih sendiri lewat **Ubah status**, di detail pekerjaan atau di halaman 1 on 1, dan wajib diberi alasan:

- **Blocked**: tertahan pihak lain. Target tetap berlaku, jadi project masih bisa tertinggal atau meleset.
- **Deprio**: sengaja ditunda. Project keluar dari persentase, tertinggal, dan meleset. Targetnya tidak bisa diubah sampai dilanjutkan.

Saat project deprio dilanjutkan, isi target barunya. Mundurnya tercatat karena deprio, bukan meleset. Keterlambatan dari sebelum deprio tetap dihitung. Kalau target barunya salah, pilih **Batalkan perubahan terakhir** di detail pekerjaan: project kembali deprio dan bisa dilanjutkan lagi dengan target yang benar.

## Follow Up

Halaman **Follow Up** mengumpulkan semua yang perlu ditindaklanjuti, ke engineer maupun ke orang lain. Pilih **Tambah follow up**, lalu isi untuk siapa. Tenggat dan project boleh kosong. Daftarnya bisa dikelompokkan per tenggat atau per orang. Baris yang dicentang tetap terlihat sampai tampilannya diganti.

Action item 1 on 1 ikut tampil di sini dan bisa diberi tenggat serta project. Kalau dicentang, selesainya tercatat di 1 on 1 yang sedang terbuka. Setelah 1 on 1 itu ditutup, action item-nya tidak bisa diubah lagi.

Follow up milik satu project juga tampil di detail project itu.

## Hasil project

Saat menandai project selesai, isi **Hasil** dengan apa yang berubah setelah project itu. Boleh dikosongkan dan diisi nanti lewat **Isi hasil**. Hasil tampil di detail project, halaman OKR, dan Laporan. Adhoc tidak punya hasil.

## Dashboard

Dashboard merangkum project OKR per semester dan per engineer. Adhoc tidak ikut dihitung. Project yang perlu perhatian tampil paling atas beserta sebabnya. Klik tombol status, misalnya **Blocked**, untuk menyaring daftar semua project di bawahnya. Klik sekali lagi untuk melepas saringannya.

## Laporan

Laporan langsung berubah saat semester, tanggal, atau engineer diganti.

## Arti kondisi

Progress dihitung dari checklist. Waktu terpakai adalah hari kerja yang sudah berjalan dibagi estimasi.

| Kondisi | Arti |
|---|---|
| Meleset | Target sudah lewat, atau mundur dari rencana awal karena selain cuti dan deprio |
| Tertinggal | Waktu terpakai minimal 20 poin di atas progress |
| Belum ada checklist | Sudah mulai, tetapi progress tidak bisa dihitung |
| Sesuai | Berjalan sesuai rencana |
| Belum mulai | Tanggal mulainya setelah hari ini |
| Deprio | Sengaja ditunda, jadi tidak dihitung |
| Selesai | Sudah punya tanggal selesai |

Kondisi OKR mengikuti project yang paling bermasalah. Project deprio diabaikan selama masih ada project lain yang berjalan. Target yang mundur karena cuti atau deprio diberi keterangan, tetapi tidak dihitung Meleset.

Hari kerja adalah Senin sampai Jumat. Libur nasional tidak dikenali otomatis, jadi catat sebagai jadwal berjenis Cuti untuk setiap engineer.

## Data dan backup

Semua data ada di `~/Library/Application Support/EM-Suite/`:

- `em-suite.db` adalah database-nya.
- `backups/` berisi salinan harian. Backup dibuat saat aplikasi dijalankan, dan 14 terakhir disimpan. Aplikasi yang dibiarkan menyala berhari-hari tidak membuat backup baru.
- `backups/sebelum-versi-….db` dibuat tepat sebelum database diperbarui ke versi baru, misalnya versi 3 untuk priority dan versi 4 untuk follow up dan hasil project. File ini tidak ikut terhapus.

### Memulihkan backup

1. Hentikan aplikasi dengan `Ctrl+C`.
2. Masuk ke folder data:

   ```bash
   cd ~/Library/Application\ Support/EM-Suite
   ```

3. Simpan dulu database yang sekarang ke folder baru bertanggal. Kalau langkah ini gagal, jangan lanjut:

   ```bash
   d="sebelum-pulih-$(date +%Y%m%d-%H%M%S)" && mkdir "$d" && mv em-suite.db* "$d"/
   ```

4. Salin backup yang dipilih. Ganti tanggalnya. Perintah ini tidak menimpa database yang masih ada:

   ```bash
   cp -n backups/em-suite-2026-12-15.db em-suite.db
   ```

5. Jalankan lagi dengan `npm start` dari folder EM-Suite.

## Pengembangan

```bash
npm test
```

Tes memakai folder sementara dan tidak menyentuh data asli. Untuk mencoba aplikasi dengan data terpisah, jalankan `EM_SUITE_DATA=/folder/lain npm start`.

Desain ada di [docs/superpowers/specs](docs/superpowers/specs/2026-12-15-em-suite-design.md).
