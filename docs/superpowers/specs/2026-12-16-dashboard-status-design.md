# Dashboard dan status project

Status: disetujui pemilik pada 16 Desember 2026
Mockup: `mockup/dashboard.html`
Melanjutkan: `2026-12-15-em-suite-design.md`

## Tujuan

Pemilik ingin tahu, tanpa membuka project satu per satu:

- berapa persen OKR secara keseluruhan;
- berapa project yang belum mulai, ongoing, selesai, dan tertinggal;
- tiap engineer memegang project apa dan bagaimana statusnya;
- project mana yang tertahan (blocked) atau sengaja ditunda (deprio), dan kenapa.

## Status project

| Status | Ditentukan oleh |
|---|---|
| Selesai | Tombol Selesai |
| Deprio | Dipilih manual, alasan wajib |
| Blocked | Dipilih manual, alasan wajib |
| Belum mulai | Otomatis, tanggal mulai belum tiba |
| Ongoing | Otomatis, selain di atas |

Kalau beberapa berlaku, yang paling atas menang. Tertinggal dan Meleset bukan status. Keduanya tampil terpisah di kolom Kondisi.

- **Blocked:** target, persentase, Tertinggal, dan Meleset tetap dihitung.
- **Deprio:** tidak masuk persentase, Tertinggal, atau Meleset. Harinya tidak dihitung sebagai waktu terpakai.
- **Melanjutkan project deprio:** target baru wajib diisi. Isian awalnya target lama ditambah lama deprio dalam hari kerja. Mundurnya masuk riwayat target dengan alasan deprio dan tidak dihitung meleset.
- **Membatalkan target lanjutan** mengembalikan project ke Deprio.
- **Menandai selesai** menampilkan project sebagai Selesai. Kalau dibuka lagi, Blocked atau Deprio sebelumnya kembali berlaku.
- Status bisa diubah dari detail pekerjaan dan dari 1 on 1, juga untuk adhoc. Cuti tidak punya status.

## Dashboard

Halaman baru di menu, di antara OKR dan 1 on 1.

- Hanya project OKR. Adhoc tetap di Laporan.
- Filter semester, awalnya semester berjalan, dan filter engineer.
- Persentase: langkah checklist selesai dibagi semua langkah, tanpa project deprio. Cara hitungnya sama dengan halaman OKR.
- Di bawahnya tertulis berapa project tanpa checklist yang belum terhitung, berapa yang deprio, dan berapa OKR yang belum punya project.
- Pie chart berlubang tengah: jumlah project per status, dengan total di tengah dan daftar angka di sampingnya.
- Grafik batang per engineer: satu batang per orang, dibagi per status, skala sama untuk semua orang.
- Warna tiap status tetap di semua grafik dan daftar. Nama dan angka selalu tertulis, jadi tidak bergantung pada warna saja.
- Grafik digambar sendiri dengan SVG dan HTML, tanpa pustaka tambahan.
- Di layar ponsel, lima menu tetap muat tanpa terpotong.
- Potongan grafik, jumlah per status, Tertinggal, dan Meleset bisa diklik untuk menyaring daftar.
- Daftar dikelompokkan per engineer: project, status dan alasannya, progress, target, kondisi.

## Dampak ke halaman lain

- **OKR:** project deprio tidak ikut persentase dan kondisi OKR. Kalau semua project yang belum selesai deprio, kondisi OKR "Deprio".
- **Timeline:** project deprio abu-abu, tidak disebut meleset atau tertinggal, dan tidak membuat engineer terlihat terisi minggu depan.
- **1 on 1:** tiap pekerjaan menampilkan status dan tombol "Ubah status". Tombol Meleset mati selama deprio. Riwayat pertemuan menyimpan status saat itu.
- **Laporan:** kolom Status menampilkan Blocked dan Deprio. Hari aktual tidak menghitung masa deprio.

## Cara menyimpan

Tiga cara dipertimbangkan:

1. **Catatan masa status (dipilih):** tabel berisi project, jenis, alasan, tanggal mulai, dan tanggal berakhir. Masa deprio bisa dikurangkan dari waktu terpakai, dan riwayatnya tersimpan.
2. **Satu kolom status di project:** lebih sederhana, tapi lama deprio hilang begitu project dilanjutkan, sehingga project langsung tampil tertinggal.
3. **Status buatan sendiri, seperti jenis:** paling fleksibel, tapi aplikasi tidak tahu status mana yang harus dikeluarkan dari hitungan.

Database sekarang sudah berisi data asli. Saat pertama dijalankan, aplikasi membuat salinan database dulu, lalu menambah tabel dan kolom baru. Data lama tidak diubah. Kalau gagal, perubahan dibatalkan seluruhnya dan aplikasi tidak jalan dengan data setengah jadi.

## Tidak dikerjakan

- Status buatan sendiri.
- Grafik tren dari waktu ke waktu.
- Ekspor dashboard ke file.
