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

1. Di Timeline, buka **Kelola engineer** dan isi nama serta tanggal 1 on 1 pertamanya.
2. Buka **Kelola semester** dan isi tanggal mulai serta akhirnya.
3. Di halaman OKR, tambah OKR satu per satu. Kode OKR tidak boleh sama, termasuk di semester lain.
4. Jadwalkan project: klik atau tarik tanggal di baris engineer, atau pilih **Tambah project** di halaman OKR. Satu OKR bisa punya beberapa project dengan engineer berbeda.

## Setiap minggu

1. Buka halaman **1 on 1** dan pilih engineer-nya.
2. Centang langkah yang sudah selesai, lalu pilih hasil setiap pekerjaan:
   - **Sesuai**: sudah dibahas dan tidak ada perubahan.
   - **Meleset**: isi target baru, beserta alasan atau jadwal yang menggesernya.
   - **Selesai**: isi tanggal selesainya.
3. Centang action item yang sudah beres dan tambah yang baru. Catatan tersimpan sendiri.
4. Pilih **Selesaikan 1 on 1**. Action item yang belum beres terbawa ke pertemuan berikutnya. Pertemuan yang sudah ditutup tidak bisa diubah.

Adhoc dan cuti ditambahkan dari Timeline. Kalau menggeser project, pilih project-nya di **Menggeser project** supaya penyebabnya tercatat.

## Arti kondisi

Progress dihitung dari checklist. Waktu terpakai adalah hari kerja yang sudah berjalan dibagi estimasi.

| Kondisi | Arti |
|---|---|
| Meleset | Target sudah lewat, atau mundur dari rencana awal karena selain cuti |
| Tertinggal | Waktu terpakai minimal 20 poin di atas progress |
| Belum ada checklist | Sudah mulai, tetapi progress tidak bisa dihitung |
| Sesuai | Berjalan sesuai rencana |
| Belum mulai | Tanggal mulainya setelah hari ini |
| Selesai | Sudah punya tanggal selesai |

Kondisi OKR mengikuti project yang paling bermasalah. Target yang mundur karena cuti diberi keterangan, tetapi tidak dihitung Meleset.

Hari kerja adalah Senin sampai Jumat. Libur nasional tidak dikenali otomatis, jadi catat sebagai jadwal berjenis Cuti untuk setiap engineer.

## Data dan backup

Semua data ada di `~/Library/Application Support/EM-Suite/`:

- `em-suite.db` adalah database-nya.
- `backups/` berisi salinan harian. Backup dibuat saat aplikasi dijalankan, dan 14 terakhir disimpan. Aplikasi yang dibiarkan menyala berhari-hari tidak membuat backup baru.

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
