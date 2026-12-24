# Panduan pembelian dan utang supplier

Untuk yang mencatat pembelian dan membayar supplier.

| Siapa | Boleh apa |
|---|---|
| Pemilik | Semua yang ada di panduan ini. |
| Kasir senior (bila **Pembelian oleh kasir senior** menyala di **Pengaturan toko**) | Catat pembelian, ongkir dan faktur, bayar supplier. Simpan pembelian, ongkir dan bayar perlu PIN pemilik. |
| Admin (bila **Admin boleh mengurus pembelian, faktur pajak dan biaya toko ini** menyala di **Pengaturan toko**) | Sama seperti kasir senior, ditambah **Supplier baru** dan **Cek faktur pajak**. Tidak pernah membayar dari laci. |

Koreksi, pembatalan pembelian, ongkir dan pembayaran, **Kaitkan** dan **Pakai kredit** hanya oleh pemilik.

## 1. Sebelum pembelian pertama

- **Barang CV masuk hanya lewat pembelian yang ada faktur pajaknya, dengan kode CV.** Jangan pernah mencatat pembelian pada kode yang berakhiran **-P**. Kode itu untuk stok lama, yang hanya boleh berkurang.
- **Stok awal toko harus sudah dimuat**, juga untuk CV yang mulai dari nol. Sebelum itu pembelian ditolak: **Stok awal toko ini belum dimuat. Muat hitungan stok awal dulu**. Beri tahu pemilik.
- Supplier harus sudah ada. Bila belum, pemilik atau admin membuka menu **Supplier**, tekan **Supplier baru**, isi **Nama**, lalu tekan **Simpan supplier**. Untuk pengangkut barang, centang **Ekspedisi (penagih ongkos angkut)**.

## 2. Mencatat pembelian

Siapkan nota supplier dan faktur pajaknya. Cek nama toko di bagian atas layar: barang dan utang tiap toko terpisah.

Barang dari pesanan pembelian (PO): buka PO itu lalu tekan **Terima barang**, formulir terisi dari PO.

1. Buka menu **Pembelian**, tekan **Pembelian baru**.
2. Pilih **Supplier**. Bila muncul **Supplier PKP? (sekali, disimpan)**, pilih **Ya, PKP** atau **Tidak**.
3. Isi **Nomor nota supplier**, **Tanggal nota** dan **Tanggal barang diterima**. Bila muncul kuning **Nota ... dari supplier ini sudah tercatat**, berhenti dan periksa daftar pembelian.
4. Pilih **Cara bayar**: **Tempo (utang)** atau **Tunai**. Untuk tempo, **Jatuh tempo** boleh dikosongkan.
5. Cek centang **Harga di nota sudah termasuk PPN** (bisa sudah terisi dari data supplier): centang bila harga di nota sudah termasuk PPN, hilangkan centangnya bila belum. Untuk barang dari PO, centang ini terkunci.
6. Ketik kode atau nama di kotak **Cari kode atau nama barang toko ini**, lalu tekan barang dengan satuan yang tertulis di nota.
7. Isi **Qty** dan **Harga satuan (nota)**, yaitu harga untuk satuan itu. Tombol **×** menghapus baris.
8. Ulangi untuk semua barang. Cocokkan **Total nota** dengan nota supplier. Bila beda, periksa qty, harga dan centang PPN.

### Faktur pajak (hanya bila supplier PKP)

9. Bila faktur sudah diterima, centang **Faktur pajak masukan sudah diterima (bisa dicatat nanti)**. Bila belum, biarkan kosong.
10. Isi **Nomor faktur**, **Tanggal faktur** dan **NPWP penjual** dari faktur.
11. Ketik **DPP faktur** dan **PPN faktur** persis seperti di faktur. Kotak itu sudah terisi angka hitungan aplikasi, jadi cocokkan satu per satu. Bila DPP di faktur memang nol, ketik 0. Kotak DPP yang kosong ditolak: **Isi DPP faktur.**

### Pembayaran

12. Bila dibayar sekarang, pilih **Bayar sekarang**: **Dari laci kasir** atau **Dari rekening bank**. Cek **Jumlah dibayar**, isi **Referensi** bila ada. Belum dibayar: biarkan **Tidak**.
13. Bila uang laci sudah keluar lebih dulu (dicatat di **Kas harian** sebagai **Pembelian tunai**), jangan bayar lagi. Centang baris uang itu di bawah **Uang laci yang sudah keluar untuk barang (kas pembelian tunai)** (31 hari terakhir), lalu cek **Jumlah dikaitkan**.
14. Tekan **Simpan pembelian**. Kasir senior dan admin melihat **Minta persetujuan & simpan**: ikuti "Persetujuan pemilik" di bawah. Pembelian dari PO yang persis sesuai tidak perlu persetujuan.
15. Muncul kotak hijau **Pembelian ... disimpan**. Baca juga peringatan kuning di bawahnya.

Bila nomor nota itu sudah ada di toko lain, simpan ditolak. Hanya pemilik yang bisa menekan **Ini nota berbeda, simpan**, dan hanya bila memang nota lain.

Pembelian **Tunai** tanpa langkah 12 atau 13 tetap tercatat sebagai utang (**Pembelian tunai belum dikaitkan dengan pembayaran**).

- Uangnya sudah keluar dari laci (**Pembelian tunai** di **Kas harian**): **jangan bayar lagi**. Pemilik membuka pembeliannya (bagian 4), memilih uang itu di **Uang laci yang sudah keluar untuk nota ini**, mengecek **Jumlah dikaitkan**, lalu menekan **Kaitkan**. Pilihan itu hanya memuat uang 31 hari terakhir.
- Belum dibayar sama sekali: bayar lewat bagian 3.

### Persetujuan pemilik

1. Di jendela **Perlu persetujuan**, isi **Alasan**, tekan **Minta persetujuan**.
2. Pemilik memilih namanya di **Penyetuju**, mengetik **PIN penyetuju**, lalu menekan **Setujui**. Berlaku 30 menit.
3. Bila pemilik menyetujui dari ponsel, tekan **Sudah disetujui dari ponsel**.

### Ongkos angkut yang ditagih ekspedisi

1. Di menu **Pembelian** tekan **Tagihan ongkir baru**.
2. Pilih **Ekspedisi**, isi **Nomor tagihan**, **Tanggal tagihan** (awalnya hari ini) dan **Jumlah tagihan**. Bila tagihan menulis PPN, isi **PPN tertera (kosong bila tidak ada)**.
3. Pilih **Cara bayar**. Bila dibayar sekarang, pilih juga **Bayar sekarang**.
4. Centang pembelian yang diangkut, lalu tekan **Simpan tagihan ongkir** (atau **Minta persetujuan & simpan**).

Faktur pajak ongkir dicatat lewat menu **Cek faktur pajak** (pemilik atau admin).

## 3. Membayar supplier belakangan

1. Buka menu **Utang supplier**, tekan **Buka** pada supplier.
2. Isi kotak **Bayar** pada tagihan yang dibayar, atau tekan **Isi semua sisa**.
3. Di **Dari** pilih **Rekening bank**, **Kas kantor** (pemilik dan admin) atau **Laci kasir (sesi hari ini)** (laci harus sudah dibuka; admin tidak bisa).
4. Isi **Referensi** dan **Catatan** bila ada.
5. Tekan **Bayar** (atau **Minta persetujuan & bayar**). Muncul **Pembayaran ... tercatat**.

Bila supplier punya kredit (kelebihan bayar), pemilik memilih **Pakai kredit dari** dan **untuk tagihan**, mengisi **Jumlah kredit**, lalu menekan **Pakai kredit**.

### Membatalkan pembayaran (pemilik)

Supplier tanpa utang dan tanpa kredit tidak muncul di daftar. Sesudah membayar lunas, **Batalkan** masih bisa ditekan selama layar belum ditinggalkan. Sesudah itu, pembayarannya baru bisa dibuka lagi bila ada tagihan baru dari supplier itu. Bila tidak ada, hubungi pembuat aplikasi.

1. Di daftar **Pembayaran (12 bulan terakhir)**, tekan **Batalkan** pada barisnya.
2. Isi **Alasan membatalkan pembayaran**, tekan **Batalkan pembayaran**, lalu setujui dengan PIN.
3. Bila muncul **Uang pembayaran ini sudah dipindah**, isi kotak **Tarik dari** sampai **Jumlah ditarik** sama dengan pembayaran itu. Kurang kotak: pakai **Tambah tagihan**.
4. Bila sebuah kotak merah (**Angka tidak terbaca**), betulkan dulu.
5. Tekan **Batalkan dengan tarik ini**.

## 4. Mengoreksi atau membatalkan pembelian (pemilik)

Buka menu **Pembelian**, atur tanggal, lalu tekan nomor nota.

### Koreksi (salah qty, harga, barang atau tanggal)

Bila pembelian punya tagihan ongkir, batalkan ongkirnya dulu (langkah 1 di bagian **Batalkan**), kalau tidak koreksi ditolak: **Batalkan dulu pembagian ongkir pada pembelian ini**. Sesudah koreksi, catat lagi tagihan ongkirnya pada pembelian pengganti. Bila ongkir itu sudah dibayar, baca bagian 7 dulu dan jangan bayar lagi.

1. Tekan **Koreksi**, lalu betulkan isinya. Supplier tidak bisa diganti.
2. Faktur yang sudah tercatat ikut pindah bila centang faktur dibiarkan kosong. Centang hanya untuk mengganti isi faktur.
3. Isi **Alasan koreksi**, tekan **Simpan koreksi**, lalu setujui dengan PIN.

Pembayaran lama pindah ke pembelian pengganti, kelebihannya menjadi kredit supplier. Jumlah yang sudah tercatat diterima dari PO tidak bisa dikurangi lewat koreksi: batalkan lalu input ulang.

### Batalkan

1. Bila pembelian punya tagihan ongkir, batalkan ongkirnya dulu: di daftar **Pembelian** tekan **Batalkan** pada baris ongkir, isi alasan, tekan **Batalkan ongkir**, setujui dengan PIN.
2. Buka pembeliannya, tekan **Batalkan…**, isi **Alasan membatalkan**.
3. Tekan **Batalkan pembelian**, lalu setujui dengan PIN.

Barang keluar dari stok. Uang yang sudah dibayar menjadi kredit supplier. Uang laci yang dikaitkan (langkah 13) dilepas, bisa dikaitkan ke pembelian yang diinput ulang.

## 5. Cek faktur pajak (pemilik dan admin)

Layar ini untuk mencatat faktur yang menyusul dan mencocokkan faktur dengan nota supplier.

1. Buka menu **Cek faktur pajak**. Pilih tab **Supplier** atau **Ekspedisi**, lalu **Bulan** (atau **4 bulan terakhir**) dan **Status**.
2. Tekan **Buka** pada baris dokumen.
3. Faktur belum dicatat: tekan **Catat faktur diterima**, isi semua kotak dari faktur, tekan **Simpan faktur**. **DPP faktur** kosong di awal dan wajib diketik (nol: ketik 0). **PPN faktur** sudah terisi, cocokkan dengan faktur.
4. Faktur sudah dicatat: bandingkan **Invoice**, **Faktur pajak** dan **Selisih**, lalu tekan **Tandai cocok** atau **Tandai beda**. Bila ada selisih, atau Anda menandai beda, isi **Catatan** dulu.
5. Faktur salah ketik: isi **Alasan membatalkan faktur**, tekan **Batalkan faktur**, lalu catat lagi.

Faktur juga bisa dicatat dari halaman pembelian, dengan tombol **Catat faktur diterima**.

## 6. Bila hasil simpan belum pasti

Kotak kuning **Pengiriman belum pasti** muncul dan isian dikunci. **Jangan mengisi ulang di tempat lain** dan jangan tutup tab.

1. Tekan **Periksa**.
2. Kotak hijau muncul: sudah tercatat. Selesai.
3. Muncul **Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).**: tekan **Kirim ulang**.
4. Muncul **Tidak ada koneksi**: tunggu internet kembali, tekan **Periksa** lagi.

Bila tertulis **Permintaan sebelumnya masih dikirim. Tunggu sebentar.**, tunggu. Bila Anda sempat pindah halaman, kembali ke halaman tadi: kotaknya masih ada, atau hasilnya ditampilkan. Tulisan **Belum tercatat:** di bawah kotak merah berarti isian itu ditolak dan harus diisi lagi.

## 7. Dua hal yang harus ditanyakan ke pemilik dulu

**Membatalkan hasil koreksi yang totalnya turun.** Bila pembelian pernah dikoreksi menjadi total lebih kecil, lalu penggantinya dibatalkan, selisihnya tetap menjadi kredit supplier di nota lama, dan uang laci yang dikaitkan di situ tidak dilepas. Tanyakan pemilik sebelum membatalkan.

**Membatalkan tagihan ongkir yang sudah dibayar.** Uangnya tidak dilepas kembali, tetapi menjadi kredit supplier pada tagihan itu. Tanyakan pemilik sebelum membatalkan.
