# EM-Suite: desain versi pertama

Tanggal: 15 Desember 2026
Status: disetujui pemilik pada 15 Desember 2026, tanpa impor Excel
Acuan tampilan dan alur: `mockup/index.html`

Keputusan yang dibuat pemilik ditandai **[Pemilik]**. Keputusan yang diusulkan Claude ditandai **[Usulan]** dan boleh dikoreksi.

## 1. Tujuan

Seorang engineering lead tahu OKR apa saja yang ada, tetapi tidak tahu kapan masing-masing dikerjakan dan sudah sampai mana. OKR dicatat di Excel. Epic dibuat di Phabricator, tetapi kadang tidak dibuat, dan progress-nya tidak di-update. Progress hanya dibahas saat 1 on 1.

EM-Suite membuat 1 on 1 menjadi tempat update progress. Hasilnya langsung terlihat di timeline, halaman OKR, dan laporan.

Versi ini berhasil kalau lead bisa menjawab empat pertanyaan tanpa bertanya ke engineer:

1. Siapa mengerjakan apa, dari tanggal berapa sampai berapa?
2. OKR ini sudah sampai mana, dan apakah akan meleset?
3. Kenapa meleset, dan adhoc mana yang menggesernya?
4. Apa saja action item yang belum selesai dari 1 on 1 sebelumnya?

## 2. Batasan lingkup

**Termasuk:** timeline per engineer, OKR dengan beberapa project, adhoc, cuti, semester, 1 on 1 mingguan, action item, laporan estimasi dan aktual.

**Tidak termasuk di versi ini:**
- **[Pemilik]** Impor dari Excel. OKR dimasukkan lewat form.
- Login, banyak pengguna, atau akses dari perangkat lain.
- Sambungan otomatis ke Phabricator, Linear, Fellow, kalender, atau Slack.
- Notifikasi dan pengingat.
- Kalender libur nasional. Libur dicatat sebagai jadwal "Tidak tersedia" per engineer.
- Perkiraan tanggal selesai otomatis. Jumlah langkah per project terlalu sedikit untuk diprediksi.

**Yang membuat versi ini gagal walaupun secara teknis jalan:**
- Mengisi data terasa seperti kerja tambahan di luar 1 on 1.
- Dipakai untuk membuat peringkat engineer. Tidak ada skor, peringkat, atau perbandingan antar engineer.
- Persen yang diketik manual. Persen selalu dihitung dari checklist.

## 3. Pendekatan

### Bentuk aplikasi

| | Cara | Konsekuensi |
|---|---|---|
| **A** | Web app lokal, dipakai lead sendiri | Cepat jadi, catatan 1 on 1 tetap privat. Engineer tidak bisa melihat sendiri |
| B | Web app tim dengan login | Engineer bisa update sendiri. Butuh server dan hak akses, dan berisiko tidak di-update seperti Phabricator |
| C | Merapikan Excel | Hampir tanpa pembuatan. Riwayat mundur dan action item yang terbawa sulit dijaga |

**[Pemilik]** memilih **A**, karena satu-satunya kebiasaan yang sudah berjalan adalah 1 on 1.

### Penyimpanan

| | Cara | Konsekuensi |
|---|---|---|
| **1** | Server Node lokal dengan satu file SQLite | Data aman walaupun data browser dihapus, mudah di-backup. Server harus dijalankan dulu |
| 2 | Satu file HTML dengan penyimpanan browser | Tanpa server. Data hilang kalau data browser dihapus |

**[Usulan]** memakai **1**. Node 24 di laptop ini sudah membawa modul `node:sqlite`, jadi tidak ada paket tambahan yang perlu dipasang.

## 4. Data

| Data | Isi | Aturan |
|---|---|---|
| **Engineer** | nama, tanggal 1 on 1 berikutnya, aktif atau tidak | Tidak dihapus, hanya dinonaktifkan supaya riwayat tetap ada |
| **Semester** | nama, tanggal mulai, tanggal akhir | Tidak boleh bertumpuk. Tidak bisa dihapus kalau dipakai OKR |
| **OKR** | kode, nama, semester (boleh kosong) | **[Pemilik]** Kode unik di semua semester. Hanya bisa dihapus kalau belum punya project |
| **Jenis** | nama, warna, sifat: Pekerjaan atau Tidak tersedia | OKR tidak bisa dihapus. Jenis yang terpakai tidak bisa dihapus atau diubah sifatnya |
| **Jadwal** | jenis, nama, engineer, deskripsi, tanggal mulai, target awal, target sekarang, estimasi, tanggal selesai, nomor task Phabricator, OKR induk | OKR induk wajib untuk jenis OKR, kosong untuk jenis lain. Jadwal berjenis OKR disebut **project** |
| **Langkah** | jadwal, teks, urutan, selesai atau belum | Checklist milik satu jadwal. Tidak dipakai untuk sifat Tidak tersedia |
| **Riwayat target** | jadwal, tanggal lama, tanggal baru, alasan, jadwal penyebab, waktu dicatat, dibatalkan atau tidak | Tidak pernah dihapus. Catatan terakhir bisa ditandai batal |
| **Pertemuan** | engineer, tanggal, catatan, status selesai | Satu pertemuan terbuka per engineer |
| **Bahasan** | pertemuan, jadwal, hasil (Sesuai, Meleset, Selesai), progress dan waktu terpakai saat itu | Salinan saat pertemuan ditutup, tidak berubah setelahnya |
| **Action item** | engineer, teks, pertemuan asal, pertemuan saat selesai | Yang belum selesai otomatis muncul di pertemuan berikutnya |

Isi awal saat pertama dijalankan: jenis OKR, Adhoc, dan Cuti. Tidak ada data contoh.

## 5. Perhitungan

Semua perhitungan ada di satu modul tanpa akses database atau tampilan, supaya mudah diuji. "Hari ini" adalah tanggal lokal laptop.

- **Hari kerja:** Senin sampai Jumat, dikurangi hari Tidak tersedia milik engineer tersebut. Tanggal awal dan akhir ikut dihitung. Hari yang tertutup dua jadwal Tidak tersedia dikurangi sekali.
- **Estimasi:** hari kerja dari mulai sampai target **awal**, minimal 1. **[Usulan]** Angkanya disimpan saat jadwal dibuat, dengan memperhitungkan cuti yang sudah tercatat saat itu. Cuti yang ditambahkan belakangan tidak mengubahnya. Estimasi dihitung ulang hanya kalau tanggal mulai, target awal, atau engineer dikoreksi.
  - Contoh: project 7 sampai 18 Des, estimasi 10 hari. Cuti 14 sampai 15 Des ditambahkan kemudian, dan project selesai 22 Des. Aktual 10 hari, jadi hasilnya Tepat.
- **Aktual:** hari kerja dari mulai sampai tanggal selesai, atau sampai hari ini kalau belum selesai. Nol kalau belum mulai. Ini durasi, bukan jam kerja.
- **Waktu terpakai:** aktual dibagi estimasi, dalam persen.
- **Progress:** langkah selesai dibagi jumlah langkah. Selesai berarti 100%. Tanpa checklist berarti tidak ada angka, bukan 0%.
- **Mundur:** jumlah hari Senin sampai Jumat dari target awal ke target sekarang, atau ke tanggal selesai. Nol kalau tidak lebih lambat.
- **Mundur karena cuti:** jumlah hari Senin sampai Jumat dari catatan riwayat yang berlaku dan penyebabnya bersifat Tidak tersedia, paling banyak sebesar Mundur.
- **Telat:** Mundur dikurangi Mundur karena cuti.

**Kondisi jadwal**, dicek berurutan:

1. **Selesai:** sudah punya tanggal selesai.
2. **Meleset:** target sekarang sudah lewat, atau Telat lebih dari nol.
3. **Belum mulai:** tanggal mulai setelah hari ini.
4. **Belum ada checklist.**
5. **Tertinggal:** waktu terpakai minimal 20 poin di atas progress. **[Usulan]** Angka 20 disimpan sebagai satu konstanta.
6. **Sesuai.**

**[Pemilik]** Mundur karena cuti tidak dihitung Meleset. Jadwal itu mendapat keterangan "Mundur 2 hari kerja karena cuti", dan kondisinya tetap mengikuti urutan di atas.

**Progress OKR:** gabungan langkah semua project. Project selesai dihitung semua langkahnya selesai. Project tanpa checklist tidak dihitung, dan jumlahnya ditampilkan.

**Kondisi OKR:** kondisi terburuk dengan urutan Meleset, Tertinggal, Belum ada checklist, Sesuai, Belum mulai, Selesai. Kalau sebagian project selesai dan sisanya belum mulai, hasilnya Sesuai. Tanpa project berarti Belum dijadwalkan.

**Peringatan semester:** muncul kalau target sekarang atau tanggal selesai melewati akhir semester OKR induk.

## 6. Halaman dan alur

Tampilan mengikuti mockup. Bagian ini menulis perilaku yang harus ada.

### Timeline
- Satu baris per engineer aktif. Rentang: 8 minggu, mulai Senin dua minggu sebelum minggu ini, atau satu semester penuh.
- Kalimat di atas menyebut jumlah yang meleset, tertinggal, OKR belum dijadwalkan, dan engineer yang kosong minggu depan.
- Klik tanggal kosong atau tarik rentang membuka form dengan engineer dan tanggal terisi.
- Klik bar membuka detail. Bar tidak bisa digeser, supaya perubahan target selalu punya alasan.
- Bagian yang telat bergaris merah. Bagian yang mundur karena cuti memakai arsir abu-abu dan digambar lebih dulu. Tidak tersedia tampil sebagai blok arsir.
- Daftar OKR belum dijadwalkan ada di bawah.

### OKR
- Daftar OKR per semester. Bawaan: semester yang memuat hari ini, atau semua semester kalau tidak ada.
- Setiap OKR menampilkan progress, target paling akhir, kondisi, dan project di bawahnya.
- Tambah, ubah, dan hapus OKR dari halaman ini.

### 1 on 1
- Menampilkan pekerjaan engineer yang belum selesai dan mulai paling lambat 7 hari setelah tanggal pertemuan.
- **[Usulan]** Perubahan dari Timeline atau halaman OKR tidak dihitung sebagai sudah dibahas. Pekerjaan yang selesai sejak pertemuan terakhir tetap tampil di bagian "Selesai sejak 1 on 1 terakhir" dan ikut tersimpan di pertemuan itu.
- **Sesuai** mencatat bahwa pekerjaan sudah dibahas.
- **Meleset** meminta target baru, dan alasan atau jadwal penyebab. Salah satunya wajib.
- **Selesai** meminta tanggal selesai, tidak boleh setelah hari ini.
- Checklist dan nomor task Phabricator bisa diisi di sini.
- Catatan tersimpan otomatis saat diketik.
- **Selesaikan 1 on 1** menyimpan bahasan, menutup pertemuan, dan membuka pertemuan baru 7 hari kemudian. Pekerjaan yang belum dibahas tidak menghalangi.
- **[Usulan]** Tanggal pertemuan yang sedang terbuka bisa diubah, untuk 1 on 1 yang ditunda.
- Pertemuan sebelumnya bisa dibuka dan hanya bisa dibaca.

### Laporan
- Saringan: rentang tanggal atau semester, dan engineer.
- Memuat jadwal yang bersinggungan dengan rentang. Estimasi dan aktual tetap dihitung penuh, dan ini ditulis di halaman.
- Kolom: estimasi, aktual, selisih, status, progress.
- Di bawahnya: tambahan di luar OKR beserta project yang digeser, lalu daftar Tidak tersedia.

### Adhoc dan cuti yang menggeser project
Saat menambah jadwal selain OKR, lead bisa memilih satu project yang tergeser dan jumlah hari kerjanya. Target project mundur, dan riwayatnya mencatat penyebabnya. Untuk sifat Tidak tersedia, jumlah hari terisi sesuai lamanya. Pergeseran tidak pernah otomatis.

### Mengoreksi data **[Usulan]**
- Nama, deskripsi, checklist, engineer, dan OKR induk selalu bisa diubah.
- **Salah mengubah target:** "Batalkan perubahan terakhir" mengembalikan target ke tanggal sebelumnya. Catatannya tetap terlihat dengan tanda batal dan tidak ikut dihitung.
- **Target boleh dimajukan** lewat "Ubah target", paling awal tanggal mulai, dengan alasan.
- **Salah menandai selesai:** tanggal selesai bisa diubah, dan pekerjaan bisa dibuka lagi.
- **Adhoc atau cuti yang dihapus:** kalau pergeserannya adalah perubahan target terakhir, aplikasi menawarkan untuk mengembalikan target project.
- Tanggal mulai dan target awal hanya bisa dikoreksi selama belum ada riwayat target yang berlaku. Ini untuk salah ketik, bukan untuk menyembunyikan keterlambatan.
- Jadwal bisa dihapus dengan konfirmasi. Riwayat project lain yang menyebut jadwal itu tetap menyimpan teks alasannya.

## 7. Privasi dan keamanan

Catatan 1 on 1 adalah data pribadi karyawan.

- Server hanya menerima koneksi dari laptop ini (`127.0.0.1`), serta menolak permintaan dengan `Host` atau `Origin` yang bukan alamatnya sendiri.
- Aplikasi tidak mengirim data ke luar dan tidak memuat apa pun dari internet.
- Database dan backup disimpan di `~/Library/Application Support/EM-Suite/`, di luar folder kode, supaya tidak ikut ter-commit.
- Isi catatan tidak ditulis ke log.
- Aplikasi ini bukan tempat data nasabah. Ini ditulis di panduan pemakaian.

## 8. Backup dan kegagalan

- Backup dibuat saat server dijalankan, paling banyak sekali sehari, dan 14 terakhir disimpan.
- Panduan pemakaian menjelaskan cara memulihkan backup.
- Perubahan yang menyentuh beberapa data, misalnya menutup pertemuan atau menggeser project, disimpan sekaligus atau tidak sama sekali.
- Kalau penyimpanan gagal, halaman menampilkan pesan dan isi form tidak hilang.
- Kalau server mati, halaman memberi tahu cara menjalankannya lagi.

## 9. Pengujian

Modul perhitungan diuji dengan data mockup, dengan hari ini 15 Desember 2026:

| Jadwal | Estimasi | Aktual | Progress | Terpakai | Kondisi |
|---|---|---|---|---|---|
| Ubah alur approval, 1 Des, target awal 11 Des, target sekarang 18 Des, 2 dari 4 langkah | 9 | 11 | 50% | 122% | Meleset |
| Halaman approval, 14 sampai 18 Des, 1 dari 3 langkah | 5 | 2 | 33% | 40% | Sesuai |
| Jadwal pengiriman, 7 sampai 23 Des, cuti 21 sampai 22 Des, 1 dari 3 langkah | 11 | 7 | 33% | 64% | Tertinggal |
| Halaman status layanan, 30 Nov sampai 16 Des, 2 dari 3 langkah | 13 | 12 | 67% | 92% | Tertinggal |

OKR-1, gabungan dua jadwal pertama, harus 43% dan Meleset.

Kasus cuti, dengan hari ini 22 Desember 2026: project 7 sampai 18 Des, cuti 14 sampai 15 Des ditambahkan setelah project dibuat dan menggeser target 2 hari ke 22 Des. Estimasi tetap 10 dan kondisinya bukan Meleset. Selesai 22 Des menghasilkan aktual 10, Telat 0, dan selisih Tepat. Selesai 23 Des menghasilkan Telat 1.

Yang juga diuji: pembatalan perubahan target, simpan dan baca ulang setelah server dimatikan, action item yang terbawa, penolakan `Host` dan `Origin` asing, serta alur utama di browser.

## 10. Diserahkan ke pembuat

Susunan file, bentuk API, skema tabel, nomor port, dan cara menata kode tampilan. Batasannya: tanpa paket tambahan, jalan di Node 24, dan dijalankan dengan satu perintah.
