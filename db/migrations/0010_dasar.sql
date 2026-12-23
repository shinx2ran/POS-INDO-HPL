-- 0010_dasar.sql: base functions (spec 1.5 file table, 3.2, 4.3, Appendix A).
--
-- tanggal_wib, bagi_bulat, pesan_kode, _tolak (hitung build); the error-code mechanism
-- _kode_dari_sqlstate and the small envelope helpers _jsonb_aman, _muatan_stub, _m_uuid_aman, _iso,
-- plus _nama_kunci (tables-and-rules build); the payload readers _m_uuid, _m_uang, _m_int, _m_qty,
-- _m_teks, _m_pilihan, _m_bool, _m_versi (4.3) and the builder's extra readers _m_tanggal, _m_desimal,
-- plus _json_baris for answers (envelope build).
-- Re-runnable: CREATE OR REPLACE only.

-- WIB business date. The session TimeZone is UTC [Spike: Q8]; never use current_date (4.3).
CREATE OR REPLACE FUNCTION tanggal_wib(p_waktu timestamptz) RETURNS date
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$ SELECT (p_waktu AT TIME ZONE 'Asia/Jakarta')::date $$;

-- Half-up division of integers, symmetric for negatives (3.2):
--   bagi_bulat(a, b) = sign(a) * floor((2|a| + b) / (2b)), b > 0.
-- Raises PT422 when b <= 0 or an argument is not an integer value. TS twin: bagiBulat (packages/hitung).
-- NaN and ±Infinity are not integer values: numeric NaN = NaN is true and trunc(Infinity) = Infinity,
-- so `a <> trunc(a)` alone lets them through; they are tested explicitly (NaN sorts above every number,
-- so `b <= 0` does not catch it either).
-- NULL: the function is STRICT, so a NULL argument gives NULL, not PT422 [Builder decision: standard SQL
-- NULL propagation, which a LEFT JOIN in a view relies on; the routines read every money value through
-- their own NOT NULL checks before calling it. TS has no NULL: bagiBulat takes bigint only].
-- Products are formed in numeric by the callers, never bigint (3.6).
-- IMMUTABLE and raising: see the CASE-guard rule in the header of 0100_hitung.sql.
CREATE OR REPLACE FUNCTION bagi_bulat(a numeric, b numeric) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE AS $$
BEGIN
  IF a = 'NaN' OR b = 'NaN' OR a = 'Infinity' OR a = '-Infinity' OR b = 'Infinity'
     OR b <= 0 OR a <> trunc(a) OR b <> trunc(b) THEN
    RAISE EXCEPTION 'BAGI_BULAT_TIDAK_VALID: a = %, b = %', a, b USING ERRCODE = 'PT422';
  END IF;
  RETURN sign(a) * div(2 * abs(a) + b, 2 * b);
END $$;

-- Code -> Indonesian message (Appendix A; PESAN_KODE in packages/kontrak must be equal).
-- NULL for an unknown code (callers coalesce to 'Terjadi kesalahan (<kode>)').
-- Generated from the Appendix A table (rev 3.4: QTY_PECAHAN_TIDAK_VALID and the warning PECAHAN_KOSONG_TETAP
-- added, NAMA_TOQOO_GANDA removed; rev 3.28: KEMBARAN_TIDAK_VALID added;
-- rev 3.31: KEMBARAN_MASIH_ADA added): 191 codes, plus the 5 guard codes of its "Guard codes" table
-- (Appendix A is pesan_kode() = PESAN_KODE; ATURAN:<tabel>:<aturan> has no message of its own).
CREATE OR REPLACE FUNCTION pesan_kode(p_kode text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT k.pesan FROM (VALUES
    ('OK', 'Berhasil disimpan'),
    ('MUATAN_TIDAK_VALID', 'Data permintaan tidak lengkap atau salah'),
    ('MUATAN_TERLALU_BESAR', 'Data permintaan terlalu besar'),
    ('VERSI_MUATAN_TIDAK_DIDUKUNG', 'Versi aplikasi tidak cocok, muat ulang aplikasi'),
    ('AKSI_TIDAK_DIKENAL', 'Aksi tidak dikenal'),
    ('AKSI_BELUM_TERSEDIA', 'Fitur ini belum tersedia'),
    ('JALUR_TIDAK_BOLEH', 'Aksi ini tidak boleh lewat jalur ini'),
    ('KUNCI_SUDAH_DIPAKAI', 'Kunci permintaan sudah dipakai untuk data lain'),
    ('TOKO_TIDAK_DIKENAL', 'Toko tidak dikenal'),
    ('TOKO_NONAKTIF', 'Toko tidak aktif'),
    ('PENGGUNA_TIDAK_DIKENAL', 'Pengguna tidak dikenal atau tidak aktif'),
    ('BUKAN_ANGGOTA', 'Pengguna bukan anggota toko ini'),
    ('PERAN_TIDAK_BOLEH', 'Peran Anda tidak boleh melakukan ini'),
    ('BENTROK_DATA', 'Data bentrok, coba lagi'),
    ('ATURAN_DILANGGAR', 'Aturan data dilanggar, laporkan kode ini'),
    ('SIBUK', 'Sistem sibuk, coba lagi'),
    ('GALAT_SISTEM', 'Galat sistem, laporkan kode ini'),
    ('BELUM_MULAI_JUAL', 'Toko ini belum mulai berjualan di aplikasi'),
    ('PENGATURAN_PAJAK_TIDAK_ADA', 'Pengaturan pajak toko belum ada'),
    ('PENGATURAN_PAJAK_TIDAK_DIDUKUNG', 'Pengaturan pajak ini belum didukung'),
    ('TANGGAL_BERLAKU_LAMPAU', 'Tanggal berlaku tidak boleh lampau'),
    ('PELANGGAN_TIDAK_DITEMUKAN', 'Pelanggan tidak ditemukan'),
    ('PELANGGAN_NONAKTIF', 'Pelanggan tidak aktif'),
    ('FAKTUR_TOKO_NON_PKP', 'Toko ini bukan PKP, tidak bisa Faktur pajak'),
    ('FAKTUR_PERLU_PELANGGAN', 'Faktur pajak perlu pelanggan terdaftar, bukan Umum'),
    ('FAKTUR_IDENTITAS_KURANG', 'Faktur pajak perlu NPWP atau NIK 16 digit'),
    ('FAKTUR_ALAMAT_KURANG', 'Faktur pajak perlu alamat pelanggan'),
    ('PERSETUJUAN_BELUM_DIDUKUNG', 'Persetujuan belum tersedia di versi ini'),
    ('BARIS_KOSONG', 'Keranjang kosong'),
    ('BARIS_TERLALU_BANYAK', 'Baris terlalu banyak, maksimal 150'),
    ('BARANG_TIDAK_DITEMUKAN', 'Barang tidak ditemukan'),
    ('BARANG_TOKO_LAIN', 'Barang ini milik toko lain'),
    ('BARANG_NONAKTIF', 'Barang tidak aktif'),
    ('SATUAN_TIDAK_VALID', 'Satuan jual tidak valid'),
    ('QTY_TIDAK_VALID', 'Jumlah barang tidak valid'),
    ('QTY_HARUS_BULAT', 'Jumlah harus bilangan bulat'),
    ('QTY_PECAHAN_TIDAK_VALID', 'Pecahan paling kecil 0,1 (satu angka di belakang koma)'),
    ('HARGA_TIDAK_ADA', 'Harga barang belum diisi'),
    ('HARGA_TIDAK_VALID', 'Harga tidak valid'),
    ('HARGA_MANUAL_PERLU_PERSETUJUAN', 'Harga manual perlu persetujuan'),  -- [rev 3.16] no longer raised (decision 286); kept for old answers
    ('TINGKAT_PERLU_PERSETUJUAN', 'Tingkat harga lebih murah perlu persetujuan'),
    ('DISKON_TIDAK_VALID', 'Diskon tidak valid'),
    ('DISKON_PERLU_PERSETUJUAN', 'Diskon perlu persetujuan'),
    ('ONGKIR_TIDAK_VALID', 'Ongkos kirim tidak valid'),
    ('ONGKIR_PERLU_PERSETUJUAN', 'Ongkos kirim di atas batas perlu persetujuan'),
    ('TOTAL_TIDAK_VALID', 'Total nota harus lebih dari nol'),
    ('PECAHAN_NEGATIF', 'Pajak per baris jadi negatif, pisahkan nota ini'),
    ('HARGA_BERUBAH', 'Harga berubah, muat ulang'),
    ('BAYAR_CAMPUR_BELUM', 'Satu nota hanya satu cara bayar'),
    ('METODE_TIDAK_AKTIF', 'Cara bayar ini tidak aktif di toko ini'),
    ('BAYAR_TIDAK_SAMA_TOTAL', 'Jumlah bayar tidak sama dengan total'),
    ('UANG_KURANG', 'Uang diterima kurang dari jumlah'),
    ('SESI_KAS_BELUM_DIBUKA', 'Laci belum dibuka'),
    ('SESI_KAS_HARI_LALU', 'Laci hari sebelumnya belum ditutup'),
    ('TEMPO_PERLU_PELANGGAN', 'Tempo perlu pelanggan terdaftar'),
    ('TEMPO_TIDAK_DIIZINKAN', 'Pelanggan ini tidak boleh tempo di toko ini'),
    ('TEMPO_JATUH_TEMPO', 'Pelanggan punya tagihan lewat jatuh tempo, perlu persetujuan'),
    ('TEMPO_LEWAT_LIMIT', 'Tempo melebihi limit, perlu persetujuan'),
    ('KOMISI_PENERIMA_TIDAK_VALID', 'Penerima komisi tidak valid'),
    ('KOMISI_TIDAK_VALID', 'Jumlah komisi tidak valid'),
    ('STOK_TIDAK_CUKUP', 'Stok tidak cukup'),
    ('KEMBARAN_MASIH_ADA', 'Stok lama barang ini masih ada; jual stok lama dulu'),  -- [rev 3.31] decision 303
    ('HARGA_STANDAR_DIPAKAI', 'Harga Standar dipakai, tingkat ini belum ada harga'),
    ('STOK_MINUS', 'Terjual di bawah nol, biaya sementara'),
    ('BIAYA_TIDAK_DIKETAHUI', 'Biaya barang belum diketahui'),
    ('TEMPO_JATUH_TEMPO_TOKO_LAIN', 'Pelanggan punya tagihan lewat jatuh tempo di toko lain'),
    ('MODAL_BERBEDA', 'Modal awal berbeda dari biasanya'),
    ('SESI_SUDAH_DIBUKA', 'Laci toko ini sudah dibuka'),
    ('SESI_TIDAK_DITEMUKAN', 'Sesi kas tidak ditemukan'),
    ('SESI_SUDAH_DITUTUP', 'Sesi kas sudah ditutup'),
    ('SESI_SUDAH_PERNAH_ADA', 'Toko ini sudah pernah membuka laci'),
    ('KAS_KELUAR_PERLU_PERSETUJUAN', 'Kas keluar di atas batas perlu persetujuan'),
    ('ALASAN_WAJIB', 'Alasan wajib diisi'),
    ('TAGIHAN_TIDAK_DITEMUKAN', 'Tagihan tidak ditemukan'),
    ('TAGIHAN_SUDAH_LUNAS', 'Tagihan sudah lunas'),
    ('BAYAR_LEBIH_DARI_SISA', 'Pembayaran melebihi sisa tagihan'),
    ('NOTA_TIDAK_DITEMUKAN', 'Nota tidak ditemukan'),
    ('NOTA_SUDAH_BERAKHIR', 'Nota sudah diganti atau dibatalkan'),
    ('NOTA_BUKAN_FAKTUR', 'Nota ini bukan Faktur pajak'),
    ('KOREKSI_SELISIH_TIDAK_VALID', 'Selisih koreksi tidak cocok, periksa cara bayar selisih'),
    ('PENGEMBALIAN_WAJIB', 'Pilih cara pengembalian uang'),
    ('NOTA_DITAHAN_TIDAK_DITEMUKAN', 'Nota tahan tidak ditemukan'),
    ('NOTA_DITAHAN_SUDAH_SELESAI', 'Nota tahan sudah dilanjutkan atau dibuang'),
    ('DOKUMEN_TIDAK_DITEMUKAN', 'Dokumen tidak ditemukan'),
    ('ANTRIAN_TIDAK_DITEMUKAN', 'Antrian cetak tidak ditemukan'),
    ('ANTRIAN_SUDAH_SELESAI', 'Antrian cetak sudah selesai'),
    ('PERSETUJUAN_TIDAK_DITEMUKAN', 'Permintaan persetujuan tidak ditemukan'),
    ('PERSETUJUAN_BELUM_DIPUTUSKAN', 'Persetujuan belum diputuskan'),
    ('PERSETUJUAN_DITOLAK', 'Persetujuan ditolak'),
    ('PERSETUJUAN_KEDALUWARSA', 'Permintaan persetujuan sudah kedaluwarsa'),
    ('PERSETUJUAN_SUDAH_DIPUTUSKAN', 'Permintaan ini sudah diputuskan'),
    ('PERSETUJUAN_SUDAH_DIPAKAI', 'Persetujuan ini sudah dipakai'),
    ('PERSETUJUAN_TIDAK_COCOK', 'Persetujuan tidak cocok dengan permintaan ini'),
    ('BATAS_PERSETUJUAN_LEWAT', 'Di atas batas Kasir Senior, perlu Pemilik'),
    ('PERSETUJUAN_SENDIRI_DILARANG', 'Tidak boleh menyetujui permintaan sendiri'),
    ('NOMOR_KERTAS_SUDAH_ADA', 'Nomor nota kertas sudah dimasukkan'),
    ('TANGGAL_KERTAS_TIDAK_VALID', 'Tanggal nota kertas tidak valid'),
    ('BATCH_SUDAH_DIMUAT', 'Batch ini sudah pernah dimuat'),
    ('TOTAL_KONTROL_BEDA', 'Total kontrol tidak cocok dengan isi berkas'),
    ('BARIS_TIDAK_VALID', 'Ada baris berkas yang tidak valid'),
    ('AWALAN_SUDAH_DIPAKAI', 'Awalan nota sudah dipakai toko lain'),
    ('KODE_SUDAH_DIPAKAI', 'Kode sudah dipakai'),
    ('SATUAN_DASAR_WAJIB_ISI_1', 'Satuan dasar harus isi 1'),
    ('SATUAN_DASAR_TERKUNCI', 'Satuan dasar tidak bisa diubah, sudah ada mutasi stok'),
    ('HARGA_STANDAR_WAJIB', 'Harga Standar wajib diisi'),
    ('IMPOR_ADA_GALAT', 'Impor dibatalkan, ada baris yang salah'),
    ('BARIS_CONTOH', 'Baris contoh (CONTOH), hapus seluruh baris'),
    ('KODE_TOQOO_GANDA', 'ID Toqoo dipakai lebih dari sekali'),
    ('TOKO_TIDAK_BOLEH_BERUBAH', 'Toko pemilik barang tidak boleh diubah'),
    ('KEMBARAN_TIDAK_VALID', 'Barang kembaran tidak valid'),  -- [rev 3.28] decision 300
    ('PECAHAN_KOSONG_TETAP', 'Barang meter: kolom Boleh dijual pecahan kosong, tetap Tidak; isi Ya untuk mengubah'),
    ('IDENTITAS_TIDAK_VALID', 'Nomor identitas tidak valid'),
    ('UBAH_KHUSUS_PEMILIK', 'Perubahan ini khusus Pemilik'),
    ('PEMILIK_TERAKHIR', 'Tidak bisa mencabut Pemilik terakhir'),
    ('KERANJANG_TIDAK_VALID', 'Keranjang dua toko tidak valid'),
    ('SUPPLIER_TIDAK_DITEMUKAN', 'Supplier tidak ditemukan'),
    ('SUPPLIER_NONAKTIF', 'Supplier tidak aktif'),
    ('NAMA_SUPPLIER_SUDAH_ADA', 'Nama supplier sudah dipakai'),
    ('NAMA_SUPPLIER_GANDA', 'Nama supplier dua kali di berkas'),
    ('NAMA_SUPPLIER_MIRIP', 'Ada supplier dengan nama yang hampir sama, periksa lagi'),
    ('NPWP_TIDAK_VALID', 'NPWP harus 15 atau 16 digit angka'),
    ('NPWP_SEBAGAI_ANGKA', 'NPWP tersimpan sebagai angka, ketik ulang sebagai teks'),
    ('NPWP_15_DIGIT', 'NPWP 15 digit disimpan apa adanya'),
    ('SUPPLIER_PKP_BELUM_DIKETAHUI', 'Status PKP supplier belum diisi'),
    ('SUPPLIER_BUKAN_EKSPEDISI', 'Supplier ini bukan ekspedisi'),
    ('PEMBELIAN_GANDA', 'Nota supplier ini sudah pernah dimasukkan'),
    ('PEMBELIAN_TIDAK_DITEMUKAN', 'Pembelian tidak ditemukan'),
    ('PEMBELIAN_SUDAH_DIBALIK', 'Pembelian ini sudah dibatalkan atau dikoreksi'),
    ('PEMBELIAN_ADA_ONGKIR', 'Batalkan dulu pembagian ongkir pada pembelian ini'),
    ('PEMBELIAN_TUNAI_BELUM_DIBAYAR', 'Pembelian tunai belum dikaitkan dengan pembayaran'),
    ('KOREKSI_SUPPLIER_BEDA', 'Pembelian pengganti harus dari supplier yang sama'),
    ('TANGGAL_DOKUMEN_TIDAK_VALID', 'Tanggal dokumen tidak valid'),
    ('TOTAL_BEDA', 'Total berbeda dengan layar, periksa lagi'),
    ('FAKTUR_SUDAH_DITERIMA', 'Faktur pajak untuk dokumen ini sudah dicatat'),
    ('FAKTUR_BELUM_DITERIMA', 'Belum ada faktur pajak yang dicatat'),
    ('FAKTUR_SUPPLIER_NON_PKP', 'Supplier bukan PKP, tidak ada faktur pajak'),
    ('PPN_FAKTUR_BEDA', 'PPN di faktur berbeda dengan hitungan pembelian'),
    ('ONGKIR_TOKO_LAIN', 'Ongkir hanya boleh dibagi ke barang toko yang sama'),
    ('ONGKIR_NOL', 'Bagian ongkir baris ini nol'),
    ('TAGIHAN_ONGKIR_GANDA', 'Tagihan ongkir ini sudah pernah dimasukkan'),
    ('VOLUME_BARANG_KOSONG', 'Volume barang belum diisi'),
    ('PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN', 'Pembagian ongkir tidak ditemukan'),
    ('PEMBAGIAN_ONGKIR_SUDAH_DIBALIK', 'Pembagian ongkir ini sudah dibatalkan'),
    ('STOK_MINUS_DISELESAIKAN', 'Stok minus diselesaikan dengan harga beli ini'),
    ('KAS_BUKAN_PEMBELIAN_TUNAI', 'Kas keluar ini bukan pembelian tunai'),
    ('KAS_SUDAH_DIKAITKAN', 'Kas keluar ini sudah dikaitkan'),
    ('BAYAR_ALOKASI_TIDAK_SAMA', 'Jumlah bayar tidak sama dengan pembagiannya'),
    ('KREDIT_TIDAK_CUKUP', 'Saldo lebih bayar tidak cukup'),
    ('LEBIH_BAYAR_SUPPLIER', 'Pembayaran lebih dari tagihan; sisanya menjadi saldo supplier'),
    ('PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN', 'Pembayaran supplier tidak ditemukan'),
    ('PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK', 'Pembayaran supplier ini sudah dibatalkan'),
    ('JENIS_KAS_TIDAK_BOLEH', 'Jenis kas ini tidak boleh dicatat di sini'),
    ('JENIS_TIDAK_BOLEH_DI_REKENING', 'Jenis ini tidak boleh dicatat dari rekening'),
    ('OPNAME_MASIH_TERBUKA', 'Masih ada stok opname yang terbuka di toko ini'),
    ('OPNAME_TIDAK_DITEMUKAN', 'Stok opname tidak ditemukan'),
    ('OPNAME_TIDAK_TERBUKA', 'Stok opname ini tidak sedang dibuka'),
    ('OPNAME_BELUM_DITUTUP', 'Tutup penghitungan dulu sebelum disetujui'),
    ('OPNAME_SUDAH_SELESAI', 'Stok opname ini sudah disetujui atau dibatalkan'),
    ('OPNAME_BELUM_LENGKAP', 'Ada barang berstok yang belum dihitung'),
    ('OPNAME_AWAL_ADA_STOK', 'Hitung awal hanya untuk toko yang belum punya stok'),
    ('OPNAME_KOSONG', 'Belum ada hitungan yang masuk'),
    ('OPNAME_AREA_BELUM_DIHITUNG', 'Ada area yang belum dihitung. Hitung dulu, atau tandai area kosong bila memang tidak ada barangnya'),
    ('AREA_TIDAK_VALID', 'Area tidak valid'),
    ('TAUTAN_AREA_BENTROK', 'Area ini sudah ada di tautan hitung lain'),
    ('TAUTAN_TERLALU_BANYAK', 'Tautan hitung terlalu banyak'),
    ('TAUTAN_TIDAK_DITEMUKAN', 'Tautan hitung tidak ditemukan'),
    ('TAUTAN_SUDAH_DITARIK', 'Tautan hitung sudah ditarik'),
    ('TAUTAN_TIDAK_BERLAKU', 'Tautan hitung tidak berlaku'),
    ('TAUTAN_KEDALUWARSA', 'Tautan hitung sudah kedaluwarsa, minta tautan baru'),
    ('TAUTAN_SUDAH_DIPAKAI', 'Hitungan dari tautan ini sudah terkirim'),
    ('TAUTAN_PERANGKAT_LAIN', 'Tautan ini sudah dibuka di ponsel lain'),
    ('BARIS_HITUNG_TERLALU_BANYAK', 'Terlalu banyak baris dalam satu kiriman'),
    ('BARIS_HITUNG_AREA_LAIN', 'Area baris tidak ada di tautan ini'),
    ('WAKTU_PONSEL_DISESUAIKAN', 'Jam ponsel tidak cocok, waktu disesuaikan'),
    ('PEMBALIKAN_SETELAH_HITUNG', 'Ada pembatalan, koreksi, pembelian atau nota kertas yang dicatat setelah barang dihitung; periksa selisihnya'),
    ('KATEGORI_SUDAH_ADA', 'Nama kategori sudah dipakai'),
    ('KATEGORI_TIDAK_DITEMUKAN', 'Kategori tidak ditemukan atau tidak aktif'),
    ('MUTASI_BUKAN_BIAYA', 'Hanya biaya atau kas keluar lain yang diberi kategori'),
    ('DOKUMEN_ADA_DI_TOKO_LAIN', 'Nomor dokumen ini sudah dicatat di toko lain. Satu dokumen hanya untuk satu toko; kalau benar ini dokumen lain, centang konfirmasi'),
    ('STOK_AWAL_BELUM_DIMUAT', 'Stok awal toko ini belum dimuat. Muat hitungan stok awal dulu'),
    ('SUPPLIER_PKP_BERUBAH', 'Status PKP supplier baru saja diisi dengan jawaban lain, muat ulang data supplier'),
    ('PKP_TANGGAL_BEDA', 'Status PKP toko pada tanggal faktur berbeda dengan tanggal pembelian; pemilik perlu memutuskan PPN masukan'),
    ('NPWP_SUPPLIER_DIPERBARUI', 'NPWP supplier diisi dari faktur pajak ini'),
    ('NPWP_FAKTUR_BEDA', 'NPWP di faktur pajak berbeda dengan NPWP supplier'),
    ('NPWP_SUPPLIER_TIDAK_DIPERBARUI', 'NPWP dari faktur tidak disimpan ke supplier karena supplier ini juga dipakai toko lain. Pemilik dapat mengisinya di halaman Supplier.'),
    ('PENGATURAN_SURUT_TIDAK_BOLEH', 'Pengaturan pajak berlaku surut tidak boleh: sudah ada nota pada atau setelah tanggal itu, atau belum ada persetujuan pemilik'),
    ('KEPUTUSAN_PPN_SUDAH_ADA', 'Dokumen ini sudah punya keputusan PPN masukan. Batalkan dulu keputusan lama'),
    ('KEPUTUSAN_PPN_TIDAK_SESUAI', 'Keputusan PPN ini tidak sesuai dengan status dokumen'),
    ('KEPUTUSAN_TIDAK_DITEMUKAN', 'Keputusan PPN tidak ditemukan atau sudah dibatalkan'),
    ('PEMBAYARAN_SUDAH_DIPINDAH', 'Saldo dari pembayaran ini sudah dipakai untuk tagihan lain. Tentukan tagihan yang ditarik'),
    ('TARIK_TIDAK_SAMA', 'Jumlah yang ditarik tidak sama dengan saldo yang sudah dipakai'),
    ('TARIK_LEBIH_DARI_KREDIT', 'Jumlah yang ditarik lebih dari pemakaian saldo pada tagihan itu'),
    -- [rev 3.45] 8.6 L1: loans and fixed assets (decision 325)
    ('PINJAMAN_TIDAK_DITEMUKAN', 'Pinjaman tidak ditemukan'),
    ('PINJAMAN_SUDAH_LUNAS', 'Pinjaman ini sudah ditandai lunas'),
    ('PINJAMAN_LEBIH_BAYAR', 'Pembayaran melebihi sisa pinjaman'),
    ('PINJAMAN_BELUM_LUNAS', 'Sisa pinjaman belum nol, belum bisa ditandai lunas'),
    ('ASET_TIDAK_DITEMUKAN', 'Aset tetap tidak ditemukan'),
    ('ASET_SUDAH_DIBAYAR', 'Aset ini sudah dibayar atau dilepas; hanya nama yang bisa diubah'),
    ('ASET_SUDAH_DILEPAS', 'Aset ini sudah dijual atau dihapus'),
    -- [rev 3.48] the faktur check (decision 334)
    ('FAKTUR_SUDAH_DIGANTI', 'Faktur pajak ini sudah dibatalkan atau diganti. Muat ulang daftar'),
    -- [rev 3.49] the office cash (decision 338)
    ('SALDO_KAS_KURANG', 'Saldo kas kantor tidak cukup'),
    -- [rev 3.49] the office expenses (decision 345)
    ('BIAYA_TIDAK_DITEMUKAN', 'Biaya tidak ditemukan'),
    ('BIAYA_SUDAH_DIBATALKAN', 'Biaya ini sudah dibatalkan'),
    -- [rev 3.49] a transfer out of the drawer (decision 350)
    ('SALDO_LACI_KURANG', 'Uang di laci tidak cukup'),
    -- [rev 3.50] the purchase order (decision 355)
    ('PO_TIDAK_DITEMUKAN', 'PO tidak ditemukan'),
    ('PO_SUDAH_DIPUTUSKAN', 'PO ini sudah diputuskan'),
    ('PO_TIDAK_TERBUKA', 'PO ini tidak terbuka'),
    ('PO_SUDAH_DITERIMA', 'Barang PO ini sudah ada yang diterima'),
    ('PO_TIDAK_COCOK', 'Pembelian tidak cocok dengan PO'),
    -- [rev 3.51] the payroll (decision 377)
    ('KARYAWAN_TIDAK_DITEMUKAN', 'Karyawan tidak ditemukan'),
    ('KARYAWAN_TIDAK_AKTIF', 'Karyawan ini tidak aktif'),
    ('SLIP_GAJI_TIDAK_DITEMUKAN', 'Slip gaji tidak ditemukan'),
    ('SLIP_GAJI_SUDAH_ADA', 'Slip gaji karyawan ini untuk periode itu sudah ada'),
    ('SLIP_GAJI_SUDAH_DIBATALKAN', 'Slip gaji ini sudah dibatalkan'),
    ('SLIP_GAJI_SUDAH_DIBAYAR', 'Slip gaji ini sudah dibayar'),
    -- [rev 3.52] projects and the computed commission (decisions 383, 385)
    ('PROYEK_TIDAK_VALID', 'Proyek tidak ditemukan. Pilih lagi proyeknya.'),
    ('PROYEK_TUKANG_TIDAK_VALID', 'Tukang proyek tidak valid. Pilih pelanggan terdaftar (bukan Umum).'),
    ('PROYEK_SUDAH_ADA', 'Tukang ini sudah punya proyek dengan nama itu.'),
    ('PROYEK_TUKANG_TETAP', 'Tukang sebuah proyek tidak bisa diganti. Buat proyek baru.'),
    ('KOMISI_BERUBAH', 'Nilai komisi berubah. Periksa lagi, lalu simpan.'),
    -- [rev 3.53] the commission payment (decisions 389-393)
    ('KOMISI_MELEBIHI_SALDO', 'Jumlah melebihi saldo komisi tukang ini.'),
    ('KOMISI_PERLU_IDENTITAS', 'Tukang ini belum punya NIK atau NPWP 16 angka. Lengkapi dulu di data pelanggan, baru komisinya bisa dibayar.'),
    ('KOMISI_LEWAT_MENU_KOMISI', 'Komisi dibayar lewat menu Proyek & Komisi atau saat nota disimpan, supaya tercatat atas nama tukangnya.'),
    ('BAYAR_KOMISI_TIDAK_DITEMUKAN', 'Pembayaran komisi tidak ditemukan.'),
    ('BAYAR_KOMISI_SUDAH_BATAL', 'Pembayaran komisi ini sudah dibatalkan.'),
    -- [rev 3.54] decisions 401 and 403; the second is a warning whose {nama} and {lebih} _peringatan_komisi_lebih fills in
    ('KOMISI_BADAN_DITAHAN', 'Komisi untuk badan usaha belum bisa dibayar: menunggu jawaban konsultan pajak. Komisinya tetap tercatat.'),
    ('KOMISI_LEBIH_BAYAR', 'Komisi {nama} sudah terbayar lebih Rp {lebih}. Kelebihannya dipotong dari komisi berikutnya.'),
    -- [rev 3.54] decision 413
    ('KOMISI_SALDO_BERUBAH', 'Saldo komisi tukang ini sudah berubah sejak layar ini dibuka. Periksa lagi, lalu bayar.'),
    -- [rev 3.56]
    ('PELANGGAN_MASIH_BERUTANG', 'Pelanggan ini masih punya tagihan tempo yang belum lunas, jadi belum bisa dinonaktifkan.'),
    ('ISI_SATUAN_BERUBAH', 'Isi satuan di berkas berbeda dari yang tersimpan.'),
    -- the guard codes of Appendix A (PT422 messages of 0030_penjaga.sql; the device sees ATURAN_DILANGGAR,
    -- a screen showing daftar_galat.rincian.message can look these up)
    ('TULIS_LANGSUNG_DITOLAK', 'Tulis langsung ke tabel ditolak'),
    ('HANYA_TAMBAH', 'Data ini hanya boleh ditambah'),
    ('HAPUS_DITOLAK', 'Data tidak boleh dihapus'),
    ('KOLOM_TIDAK_BOLEH_DIUBAH', 'Kolom ini tidak boleh diubah'),
    ('TRUNCATE_DITOLAK', 'Pengosongan tabel ditolak')
  ) AS k(kode, pesan)
  WHERE k.kode = p_kode
$$;

-- Business refusal (4.3). Raised ONLY inside an action body (inside _proses_aksi's inner block),
-- and by the pure calculation functions of 0100_hitung.sql, which run inside those bodies.
CREATE OR REPLACE FUNCTION _tolak(p_kode text, p_rincian jsonb DEFAULT NULL, p_pesan text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'PT400', MESSAGE = p_kode,
    DETAIL = coalesce(p_pesan, pesan_kode(p_kode), 'Terjadi kesalahan (' || p_kode || ')'),
    HINT = coalesce(p_rincian::text, '');           -- jsonb::text is always valid JSON
END $$;

-- SQLSTATE -> Appendix A code (4.2), for errors caught by _proses_aksi's inner block.
-- PT422 is every guard and row rule (_penjaga, _tanpa_truncate, _cek_<tabel>): inside a routine it is a
-- bug signal, ATURAN_DILANGGAR; the original message (TULIS_LANGSUNG_DITOLAK, HANYA_TAMBAH,
-- HAPUS_DITOLAK, KOLOM_TIDAK_BOLEH_DIUBAH, TRUNCATE_DITOLAK, ATURAN:<tabel>:<aturan>) stays in
-- daftar_galat.rincian.message. Class 40 never reaches here (_proses_aksi re-raises it).
CREATE OR REPLACE FUNCTION _kode_dari_sqlstate(p_sqlstate text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN p_sqlstate IN ('23505', '23503') THEN 'BENTROK_DATA'
    WHEN p_sqlstate IN ('22P02', '22003', '22023', '22007', '22008', '2202E', '42804') THEN 'MUATAN_TIDAK_VALID'
    WHEN p_sqlstate = 'PT422' THEN 'ATURAN_DILANGGAR'
    WHEN p_sqlstate = '55P03' THEN 'SIBUK'
    ELSE 'GALAT_SISTEM'
  END
$$;

-- Envelope helpers (4.3), none of which can raise.
-- _jsonb_aman: NULL for NULL or ''; the parsed value if p is valid JSON; otherwise {"teks": p}.
CREATE OR REPLACE FUNCTION _jsonb_aman(p text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
BEGIN
  IF p IS NULL OR p = '' THEN RETURN NULL; END IF;
  BEGIN
    RETURN p::jsonb;
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('teks', p);
  END;
END $$;

-- _muatan_stub: what is kept of a payload an envelope refusal throws away (2.3.26).
CREATE OR REPLACE FUNCTION _muatan_stub(p jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_build_object('dibuang', true,
    'ukuran', coalesce(octet_length(p::text), 0),
    'sha256', encode(sha256(convert_to(coalesce(p::text, ''), 'UTF8')), 'hex'))
$$;

-- _m_uuid_aman: the uuid at o->>k (with or without dashes), or NULL if absent or malformed.
CREATE OR REPLACE FUNCTION _m_uuid_aman(o jsonb, k text) RETURNS uuid
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
BEGIN
  IF o IS NULL OR jsonb_typeof(o) <> 'object' OR jsonb_typeof(o -> k) IS DISTINCT FROM 'string' THEN
    RETURN NULL;
  END IF;
  IF (o ->> k) !~* '^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  RETURN (o ->> k)::uuid;
END $$;

-- _iso: instants in answers, independent of the session TimeZone (4.1).
CREATE OR REPLACE FUNCTION _iso(p timestamptz) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT to_char(p AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

-- _nama_kunci (2.3.29): the supplier / category name key. Only the ordinary space U+0020 is folded,
-- as Excel's and LibreOffice's TRIM do; U+00A0 and other whitespace are kept (a "mirip" name).
-- The row rules of 0040_cek.sql inline the same expression (a trigger body calls no owner-only
-- function, so a writer-role write is refused by the guard, not by a missing EXECUTE right);
-- db/tests/cek.test.ts checks that the two agree.
CREATE OR REPLACE FUNCTION _nama_kunci(p text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT lower(regexp_replace(btrim(p, ' '), ' {2,}', ' ', 'g'))
$$;

-- ---------------------------------------------------------------------------------------------------
-- Payload readers (4.3). Each refuses MUATAN_TIDAK_VALID with rincian {kolom: p_label}. Every reader
-- first looks at jsonb_typeof(o->k): a missing key and an explicit JSON null both mean "absent" (refused
-- when wajib); a value of the wrong JSON type is refused; only then is the text converted. No reader casts
-- a jsonb value directly to a scalar (PG 16 raises on a JSON null, PG 18 returns SQL NULL).
-- They call _tolak, so they are used only inside action bodies (inside _proses_aksi's inner block).

-- The JSON type at o->k, or NULL when absent or JSON null (o itself not an object counts as absent).
CREATE OR REPLACE FUNCTION _m_jenis(o jsonb, k text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN o IS NULL OR jsonb_typeof(o) <> 'object' OR jsonb_typeof(o -> k) IS NULL
                   OR jsonb_typeof(o -> k) = 'null' THEN NULL
              ELSE jsonb_typeof(o -> k) END
$$;

-- _m_uuid: a string, with or without dashes.
CREATE OR REPLACE FUNCTION _m_uuid(o jsonb, k text, wajib boolean, label text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k);
BEGIN
  IF v_j IS NULL THEN
    IF wajib THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
    RETURN NULL;
  END IF;
  IF v_j <> 'string' OR (o ->> k) !~* '^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label));
  END IF;
  RETURN (o ->> k)::uuid;
END $$;

-- _m_uang: a JSON number with an integer value, p_min..p_maks.
CREATE OR REPLACE FUNCTION _m_uang(o jsonb, k text, wajib boolean, label text,
                                   p_min bigint DEFAULT 0, p_maks bigint DEFAULT 9000000000000) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k); v_n numeric;
BEGIN
  IF v_j IS NULL THEN
    IF wajib THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
    RETURN NULL;
  END IF;
  IF v_j <> 'number' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  v_n := (o ->> k)::numeric;
  IF v_n <> trunc(v_n) OR v_n < p_min OR v_n > p_maks THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label));
  END IF;
  RETURN v_n::bigint;
END $$;

-- _m_int: a JSON number with an integer value, p_min..p_maks.
CREATE OR REPLACE FUNCTION _m_int(o jsonb, k text, wajib boolean, label text, p_min int, p_maks int) RETURNS int
LANGUAGE plpgsql AS $$
BEGIN
  RETURN _m_uang(o, k, wajib, label, p_min, p_maks)::int;
END $$;

-- _m_qty: a JSON string matching ^[0-9]{1,11}(\.[0-9]{1,3})?$, > 0 (always required).
CREATE OR REPLACE FUNCTION _m_qty(o jsonb, k text, label text) RETURNS numeric
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k); v_n numeric;
BEGIN
  IF v_j IS DISTINCT FROM 'string' OR (o ->> k) !~ '^[0-9]{1,11}(\.[0-9]{1,3})?$' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label));
  END IF;
  v_n := (o ->> k)::numeric;
  IF v_n <= 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  RETURN v_n;
END $$;

-- _m_teks: a JSON string, trimmed; '' becomes NULL (then refused when wajib); length <= p_maks.
CREATE OR REPLACE FUNCTION _m_teks(o jsonb, k text, wajib boolean, label text, p_maks int) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k); v_t text;
BEGIN
  IF v_j IS NOT NULL AND v_j <> 'string' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  v_t := nullif(btrim(o ->> k), '');
  IF v_t IS NULL THEN
    IF wajib THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
    RETURN NULL;
  END IF;
  IF char_length(v_t) > p_maks THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  RETURN v_t;
END $$;

-- _m_pilihan: a JSON string equal to one of p_pilihan (exact, as the device sends coded values).
CREATE OR REPLACE FUNCTION _m_pilihan(o jsonb, k text, wajib boolean, label text, p_pilihan text[]) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k);
BEGIN
  IF v_j IS NULL THEN
    IF wajib THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
    RETURN NULL;
  END IF;
  IF v_j <> 'string' OR NOT ((o ->> k) = ANY (p_pilihan)) THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label));
  END IF;
  RETURN o ->> k;
END $$;

-- _m_bool: a JSON boolean; absent gives p_bawaan.
CREATE OR REPLACE FUNCTION _m_bool(o jsonb, k text, label text, p_bawaan boolean) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k);
BEGIN
  IF v_j IS NULL THEN RETURN p_bawaan; END IF;
  IF v_j <> 'boolean' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  RETURN (o ->> k)::boolean;
END $$;

-- _m_versi: refuses VERSI_MUATAN_TIDAK_DIDUKUNG unless o->'versi' is the number p_versi.
CREATE OR REPLACE FUNCTION _m_versi(o jsonb, p_versi int) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF _m_jenis(o, 'versi') IS DISTINCT FROM 'number' OR (o ->> 'versi')::numeric <> p_versi THEN
    PERFORM _tolak('VERSI_MUATAN_TIDAK_DIDUKUNG', jsonb_build_object('versi', o -> 'versi', 'didukung', p_versi));
  END IF;
END $$;

-- [Builder decision] Two readers beyond the 4.3 list, same rules:
-- _m_tanggal: a JSON string YYYY-MM-DD that is a real calendar date.
CREATE OR REPLACE FUNCTION _m_tanggal(o jsonb, k text, wajib boolean, label text) RETURNS date
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k); v_d date;
BEGIN
  IF v_j IS NULL THEN
    IF wajib THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
    RETURN NULL;
  END IF;
  IF v_j <> 'string' OR (o ->> k) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label));
  END IF;
  BEGIN
    v_d := to_date(o ->> k, 'YYYY-MM-DD');
  EXCEPTION WHEN OTHERS THEN
    v_d := NULL;
  END;
  IF v_d IS NULL OR to_char(v_d, 'YYYY-MM-DD') <> (o ->> k) THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label));
  END IF;
  RETURN v_d;
END $$;

-- _desimal_teks: the decimal in a JSON number or a string (decimal point or comma, as a spreadsheet on
-- Indonesian settings shows it), with at most p_skala decimals, p_min <= x <= p_maks; NULL when it is not
-- one. Never raises. Used by _m_desimal and by the imports' row checks.
-- [Builder decision] With p_skala 0 (whole rupiah, whole counts, days) a string must be digits only: a
-- '.' or ',' in it is a thousands separator as often as a decimal one ('350,000' on English settings,
-- '325.000' on Indonesian ones), so it is refused rather than read 1000 times too small. A JSON number
-- must then have an integer value.
CREATE OR REPLACE FUNCTION _desimal_teks(v jsonb, p_skala int, p_min numeric, p_maks numeric) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE v_t text; v_n numeric;
BEGIN
  IF v IS NULL OR jsonb_typeof(v) NOT IN ('number', 'string') THEN RETURN NULL; END IF;
  IF p_skala = 0 AND jsonb_typeof(v) = 'string' AND btrim(v #>> '{}', E'  ') !~ '^[0-9]{1,15}$' THEN
    RETURN NULL;
  END IF;
  v_t := replace(btrim(v #>> '{}', E'  '), ',', '.');
  IF v_t !~ '^[0-9]{1,15}(\.[0-9]+)?$' THEN RETURN NULL; END IF;
  v_n := v_t::numeric;
  IF v_n <> round(v_n, p_skala) OR v_n < p_min OR v_n > p_maks THEN RETURN NULL; END IF;
  RETURN round(v_n, p_skala);
END $$;

-- _m_desimal: a non-negative decimal (JSON number, or a string with a decimal point), <= p_skala decimals.
CREATE OR REPLACE FUNCTION _m_desimal(o jsonb, k text, wajib boolean, label text,
                                      p_skala int, p_min numeric, p_maks numeric) RETURNS numeric
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k); v_n numeric;
BEGIN
  IF v_j IS NULL THEN
    IF wajib THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
    RETURN NULL;
  END IF;
  v_n := _desimal_teks(o -> k, p_skala, p_min, p_maks);
  IF v_n IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  RETURN v_n;
END $$;

-- _json_baris: a row's to_jsonb() made fit for an answer (4.2): every instant (a key ending in _pada or
-- _sampai, or the key waktu) through _iso, and every quantity-like numeric (isi, stok_minimum, tebal_mm,
-- volume_m3, qty*) as a string with its column's scale. Money stays a JSON integer.
-- [Builder decision] Answers carry rows through this one helper, so no answer depends on the session
-- TimeZone (to_jsonb(timestamptz) does).
CREATE OR REPLACE FUNCTION _json_baris(j jsonb) RETURNS jsonb
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN j IS NULL OR jsonb_typeof(j) <> 'object' THEN j ELSE
    coalesce((SELECT jsonb_object_agg(e.key,
        CASE
          WHEN jsonb_typeof(e.value) = 'string' AND (e.key LIKE '%\_pada' OR e.key LIKE '%\_sampai' OR e.key = 'waktu')
            THEN to_jsonb(_iso((e.value #>> '{}')::timestamptz))
          WHEN jsonb_typeof(e.value) = 'number'
               AND (e.key IN ('isi', 'stok_minimum', 'tebal_mm', 'volume_m3') OR e.key LIKE 'qty%')
            THEN to_jsonb(e.value #>> '{}')
          ELSE e.value END)
      FROM jsonb_each(j) e), '{}'::jsonb) END
$$;
