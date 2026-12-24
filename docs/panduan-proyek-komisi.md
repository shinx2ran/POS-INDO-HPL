# Panduan proyek dan komisi tukang

Dua halaman: satu untuk kasir, satu untuk pemilik. Contoh di sini memakai nama karangan.

## Untuk kasir

**Aturan singkat:** uang yang dibayar pembeli tidak berubah karena komisi. Komisi tidak pernah tercetak di struk.

### Menjual untuk proyek tukang

| Langkah | Yang ditekan |
|---|---|
| 1. Pilih barang dan harga seperti biasa | |
| 2. Ada proyek? | **Proyek**, cari nama proyek, tukang, atau pemilik rumah. Belum ada? **Proyek baru** |
| 3. Tukangnya terisi sendiri dari proyek. Tanpa proyek, pilih sendiri | **Tukang**. Belum terdaftar? **Tukang baru** |
| 4. Mau melihat nilainya | **Lihat** (tekan hanya kalau pemilik rumah tidak melihat layar) |
| 5. Simpan nota dan terima uang | **Proses** |
| 6. Bayar komisi dari laci | **Untuk tukang**, lalu **Buka**, lalu **Bayar dari laci**. Kalau belum mau: **Nanti** |

### Dari mana angka komisinya

Komisi = harga jual di nota dikurangi harga tukang itu sendiri. Angkanya dihitung aplikasi, tidak bisa diketik.

Contoh: harga tukang Rp 178.000, dijual Rp 185.000, jadi selisihnya Rp 7.000.

- Toko yang belum PKP: komisi Rp 7.000.
- Toko yang sudah PKP: PPN di dalam selisih dikeluarkan dulu, jadi komisi Rp 6.306. Pemilik bisa mengubah aturan ini di Pengaturan pajak.

Kalau komisinya 0, artinya harga jual sama dengan harga tukang itu, atau lebih murah.

### Satu dus terbagi dua baris, pembeli hanya ambil sebagian

Aplikasi bisa membagi satu dus menjadi dua baris (stok dua toko). Harga per satuan di kedua baris adalah harga dus dibagi isinya.

1. Sebelum menghapus, lihat tanda toko di samping nama barang. Hapus baris bertanda toko CV (tekan **✕**). Baris stok lama dibiarkan.
2. Isi jumlah yang diambil pembeli di baris yang tinggal. Kalau jumlahnya berubah, harga kembali sendiri ke harga eceran.
   Kalau baris CV muncul lagi, biarkan: stok lama tidak cukup untuk jumlah itu.
3. Kalau jumlahnya tetap: tekan harganya, ketik harga eceran satuannya, tekan **Pakai harga**. Komisi mengikuti harga eceran itu.

Jangan mengetik harga dus per satuan (contoh Rp 115.000 untuk dus Rp 1.150.000 isi 10). Harga itu dianggap harga ketikan, dan komisi dihitung dari harga itu, sehingga bisa menjadi 0.

### Kalau ada masalah

| Yang terlihat | Artinya dan yang dilakukan |
|---|---|
| "NIK/NPWP belum ada" | Komisi tetap dicatat, tetapi belum bisa dibayar. Minta KTP tukang, tekan **Isi NIK/NPWP** |
| Panel bayar sudah tertutup | Buka menu **Proyek & Komisi**, bagian **Belum dibayar** |
| "Badan usaha: menunggu konsultan pajak" | Komisinya dicatat, tetapi belum bisa dibayar sampai ada jawaban konsultan |
| "Belum pasti" setelah menekan Bayar | Jangan bayar dengan cara lain. Tekan **Pastikan pembayaran** (atau **Bayar** lagi di kotak yang sama); aplikasi tidak akan membayar dua kali |
| "Hari ini sudah dibayar Rp ..." berwarna kuning | Tukang ini sudah menerima komisi hari ini. Bayar lagi hanya kalau memang masih kurang |
| "Saldo ini sudah berubah, sekarang Rp ..." | Ada orang lain yang baru membayar tukang ini, atau ada nota baru. Pembayaran Anda tadi **tidak tercatat**. Lihat saldo yang baru, tanya tukangnya, lalu bayar kalau memang masih kurang |
| "... sudah dibayar dari layar lain setelah nota ini" | Ada orang lain yang membayar tukang ini setelah nota disimpan, jadi komisi nota ini tidak bisa dibayar lagi dari sini. Kalau masih ada sisa, sisanya ada di **Belum dibayar** |
| "Pembayaran untuk ... perlu dicek Pemilik" setelah nota dibatalkan atau dikoreksi | Komisinya sudah terlanjur dibayar lebih. Tidak perlu meminta uang kembali; kelebihannya dipotong dari komisi berikutnya. Beri tahu pemilik |
| Nota tempo | Pembeli belum membayar. Tanyakan ke pemilik sebelum membayar komisi |

## Untuk pemilik

### Sebelum hari jualan pertama

1. **Kumpulkan NIK tukang langganan** (16 angka, dari KTP) dan isi di menu **Pelanggan**. Tanpa NIK, komisi hanya dicatat dan belum bisa dibayar.
2. Isi **harga tukang** atau **harga langganan** barang yang sering dibeli tukang, dan tingkat harga tiap tukang. Tukang tanpa harga khusus dihitung dari harga standar.
3. Periksa **Pengaturan pajak** tiap toko: dasar dan tarif PPh 21 komisi, dan siapa yang menanggung PPN di dalam selisih.

### Melihat catatan

Semuanya ada di menu **Proyek & Komisi**.

| Bagian | Isinya |
|---|---|
| **Proyek** | Daftar proyek: tukang, pemilik rumah, alamat |
| **Komisi** | Komisi menurut tanggal nota, per hari, minggu, bulan atau tahun; per tukang, per proyek atau per kasir. Tekan judul kolom untuk mengurutkan |
| **Pembayaran** | Komisi yang sudah dibayar menurut tanggal bayar, dengan NIK, PPh 21 yang dipotong, dan yang diterima. Pembayaran yang salah dibatalkan di sini |
| **Saldo** | Sisa komisi tiap tukang. Angka minus berarti lebih bayar dan dipotong dari komisi berikutnya. Komisi yang terkumpul dari beberapa nota dibayar di sini: tekan **Bayar**, pilih laci, kas kantor atau rekening |

Di **Laporan → Penjualan**, pilih **Margin**: komisi muncul sebagai pengurang laba, di baris sendiri.

### Contoh satu komisi dari awal sampai akhir

Toko sudah PKP, harga tukang Rp 1.780.000, dijual ke pemilik rumah Rp 1.850.000.

| | Rp |
|---|---:|
| Dibayar pemilik rumah | 1.850.000 |
| Selisih harga | 70.000 |
| PPN di dalam selisih | 6.937 |
| **Komisi** | **63.063** |
| PPh 21 dipotong (50% × 5% = 2,5%) | 1.577 |
| **Diterima tukang** | **61.486** |

PPh 21 yang dipotong bukan uang toko: nilainya disetor ke negara bulan berikutnya. Tarif dan cara lapornya masih menunggu konsultan pajak
(pertanyaan 22 sampai 24 di `docs/pertanyaan-konsultan-pajak.md`).
