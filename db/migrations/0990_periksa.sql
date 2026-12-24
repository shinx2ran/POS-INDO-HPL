-- 0990_periksa.sql: periksa_aturan(p_lingkungan) (spec 2.5, 1.5, 4.1, Appendix B). Applied last; terapkan-sql
-- runs it at the end of every run and rolls the whole run back when ok is false. tools/periksa.mjs prints it.
-- Returns jsonb {ok boolean, hilang text[]}; each entry of hilang names one missing or wrong thing:
--   tabel:<t>                 a table of 2.3 is missing
--   pemicu:<name>             a guard / row-rule trigger is missing, disabled, or its pg_get_triggerdef()
--                             differs from the expected text (timing, events, UPDATE OF, WHEN, function, arguments)
--   pemicu_lain:<t>.<name>    a trigger on one of the 46 tables that no migration defines (it could rewrite
--                             NEW after the guard, or veto a write the rules allow)
--   fungsi_beda:<signature>   _penjaga() / _tanpa_truncate() is not the body 0030 defines (md5 pinned below),
--                             or a _cek_<t>() no longer raises any ATURAN:<t>: code (replaced by a no-op)
--   fungsi_search_path:<sig>  a guard or row-rule function lost its SET search_path = public, pg_temp
--   daftar_penjaga:<t>        _daftar_penjaga() (0030) and the literal table list below disagree
--   fungsi:<signature>        a function of Appendix B is missing
--   indeks:<name>             a unique index (indexName of 2.3) or a 2.4 index is missing
--   indeks_beda:<name>        a 2.4 index exists with another definition (pg_get_indexdef differs)
--   baris:pelanggan_umum      the built-in customer Umum (0900) is missing
--   hak:<role>:<signature>    a function is executable by PUBLIC or by a role beyond 4.1's allowlist
--   hak_kurang:<role>:<sig>   an allowlisted function is not executable by the writer role
--   lingkungan:<...>          an unknown p_lingkungan, or _jalankan_aksi_pada present on produksi
-- The expected names are literal arrays here (2.5), so a reconcile that removes something cannot also
-- remove the expectation.
--
-- Scope of this build (milestones 1a and 1b). Checked: the 46 tables, every guard and row-rule trigger
-- (exact definition, enabled, no unknown trigger beside them) plus the route B trigger
-- permintaan_aksi_a_proses (0300_amplop.sql), the guard bodies, the functions that exist after milestone
-- 1b (Appendix B: the payload readers, the 0200 helpers, the envelope and entry points, the action bodies
-- and their public entries, pasang_awal), the 38 unique indexes (rev 3.4), the 33 indexes of 2.4 with
-- their exact text, the Umum row, the privileges of every function, and the environment rule for
-- _jalankan_aksi_pada: absent on produksi, present on lokal / latihan (db/latihan/9000_waktu_uji.sql).
-- Its owner-only right is covered by the privilege check below, which refuses any grant beyond 4.1.
-- Later milestones add their bodies and entries to c_fungsi.
--
-- [Builder decision] Privileges are checked for every role of 4.1 that exists on the server: the writer
-- firebasewriter_posdb_public or its local stand-in pos_penulis_uji (10.2), the reader
-- firebasereader_posdb_public, and pos_peran_fungsi. Extension functions (uuid-ossp) are outside the
-- check, as in 0980_hak.sql (the reason is there).
-- [Builder decision] Bodies: the two guard functions are pinned by md5(prosrc) (c_md5_* below). They are
-- small and change rarely; whoever edits _penjaga() or _tanpa_truncate() in 0030 updates the pinned value
-- here (terapkan-sql fails with fungsi_beda:<sig> until then; the new value is
-- SELECT md5(prosrc) FROM pg_proc WHERE oid = '_penjaga()'::regprocedure). The 45 row-rule bodies change
-- with every milestone, so they are not pinned; each must still raise its own ATURAN:<t>: codes.
-- Re-runnable: CREATE OR REPLACE FUNCTION; its own EXECUTE right is revoked at the end of this file,
-- because 0980 runs before this file creates or replaces it.

CREATE OR REPLACE FUNCTION periksa_aturan(p_lingkungan text) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE
  -- the 46 tables of 2.3 (45 managed + rahasia_pengguna)
  c_tabel CONSTANT text[] := ARRAY[
    'toko', 'pengaturan_pajak', 'pengguna', 'keanggotaan_toko', 'rahasia_pengguna', 'penghitung_nota',
    'barang', 'barang_toqoo', 'satuan_jual', 'harga', 'pelanggan', 'syarat_pelanggan_toko',
    'piutang_awal', 'nota', 'baris_nota', 'pembayaran', 'kejadian_nota', 'nota_ditahan',
    'lapisan_stok', 'mutasi_stok', 'sesi_kas', 'mutasi_uang', 'permintaan_aksi', 'permintaan_persetujuan',
    'log_audit', 'daftar_galat', 'antrian_cetak', 'batch_saldo_awal', 'supplier', 'syarat_supplier_toko',
    'pembelian', 'baris_pembelian', 'faktur_masukan', 'pembagian_ongkir', 'baris_pembagian_ongkir', 'penyelesaian_stok',
    'pembayaran_supplier', 'alokasi_utang_supplier', 'stok_opname', 'kejadian_opname', 'tautan_hitung', 'baris_hitung',
    'hasil_opname', 'kategori_biaya', 'kategori_mutasi_uang', 'keputusan_ppn_masukan',
    'aset_tetap', 'pinjaman', 'saldo_awal_neraca', 'posisi_awal_lain', 'cek_faktur_masukan', 'pindah_uang',
    'pesanan_pembelian', 'baris_pesanan_pembelian', 'kejadian_po', 'karyawan', 'slip_gaji', 'slip_gaji_batal',
    'proyek',   -- [rev 3.52]
    'bayar_komisi',   -- [rev 3.53]
    'kunci_urut'];   -- [rev 3.56] hand-written (0020), 2.3.57
  -- tables without row rules (no <t>_cek trigger): rahasia_pengguna has its own CHECK (2.3.5), and so has
  -- [rev 3.56] kunci_urut (2.3.57)
  c_tanpa_cek CONSTANT text[] := ARRAY['rahasia_pengguna', 'kunci_urut'];
  -- Appendix B functions that exist after this milestone (later milestones add theirs)
  c_fungsi CONSTANT text[] := ARRAY[
    -- [rev 3.45] 8.6 L1 (0480) and its public entries (0300)
    '_sisa_pinjaman(uuid)', '_tulis_uang_pemilik(jsonb,text,text,uuid,bigint,text,uuid,uuid,text,text)',
    '_aksi_catat_uang_pemilik(jsonb,jsonb)', 'catat_uang_pemilik(text,uuid,uuid,jsonb)',
    '_aksi_simpan_aset_tetap(jsonb,jsonb)', 'simpan_aset_tetap(text,uuid,uuid,jsonb)',
    '_aksi_lepas_aset_tetap(jsonb,jsonb)', 'lepas_aset_tetap(text,uuid,uuid,jsonb)',
    '_aksi_simpan_pinjaman(jsonb,jsonb)', 'simpan_pinjaman(text,uuid,uuid,jsonb)',
    '_aksi_simpan_saldo_awal_neraca(jsonb,jsonb)', 'simpan_saldo_awal_neraca(text,uuid,uuid,jsonb)',
    'tanggal_wib(timestamp with time zone)', 'bagi_bulat(numeric,numeric)', 'pesan_kode(text)',
    '_tolak(text,jsonb,text)', '_kode_dari_sqlstate(text)', '_jsonb_aman(text)',
    '_muatan_stub(jsonb)', '_m_uuid_aman(jsonb,text)', '_iso(timestamp with time zone)',
    '_nama_kunci(text)', 'pecah_ppn(bigint,jsonb)', 'bagi_proporsional(bigint,numeric[])',
    'hitung_nota(jsonb)', 'hitung_pembelian(jsonb)', '_daftar_penjaga()',
    '_penjaga()', '_tanpa_truncate()', 'periksa_aturan(text)',
    -- milestone 1b: payload readers (0010)
    '_m_jenis(jsonb,text)', '_m_uuid(jsonb,text,boolean,text)', '_m_uang(jsonb,text,boolean,text,bigint,bigint)',
    '_m_int(jsonb,text,boolean,text,integer,integer)', '_m_qty(jsonb,text,text)', '_m_teks(jsonb,text,boolean,text,integer)',
    '_m_pilihan(jsonb,text,boolean,text,text[])', '_m_bool(jsonb,text,text,boolean)', '_m_versi(jsonb,integer)',
    '_m_tanggal(jsonb,text,boolean,text)', '_desimal_teks(jsonb,integer,numeric,numeric)',
    '_m_desimal(jsonb,text,boolean,text,integer,numeric,numeric)', '_json_baris(jsonb)',
    -- helpers (0200)
    '_matriks_aksi()', '_aksi_dikenal(text)', '_peran_boleh(text)', '_jalur_boleh(text)', '_aksi_rahasia(text)',
    '_peran_di(text,uuid)', '_cek_pemanggil(jsonb,uuid)', '_kunci_toko(uuid)', '_kunci_urut(integer,integer)',
    '_nomor_nota_berikut(uuid,date,text,timestamp with time zone)', '_pengaturan_pajak_berlaku(uuid,date)',
    '_harga_berlaku(uuid,text,timestamp with time zone)', '_saldo_tempo(uuid,uuid,date,uuid)', '_dibayar(uuid)',
    '_ambil_stok_fifo(jsonb,uuid,numeric,text,uuid,uuid,jsonb)', '_audit(jsonb,uuid,text,text,jsonb,jsonb)',
    '_catat_galat(uuid,text,text,uuid,text,text,text,text,jsonb,text,jsonb,uuid,timestamp with time zone)',
    -- the envelope and the entry points (0300)
    '_jalankan_badan(jsonb,jsonb)', '_proses_aksi(uuid,timestamp with time zone,text,text,text,uuid,uuid,jsonb)',
    '_jalankan(timestamp with time zone,text,text,text,uuid,uuid,jsonb)',
    'jalankan_aksi(text,text,uuid,uuid,jsonb)', 'jalankan_aksi_server(text,text,uuid,uuid,jsonb)',
    'jalankan_aksi_pipa(text,text,uuid,uuid,jsonb)', '_permintaan_aksi_proses()', 'pasang_awal(text,text,jsonb)',
    -- the bodies of milestone 1b (0410, 0420) and their public entries (0300)
    '_aksi_buka_sesi_kas(jsonb,jsonb)', '_aksi_simpan_toko(jsonb,jsonb)', '_aksi_tambah_pengaturan_pajak(jsonb,jsonb)',
    '_aksi_simpan_barang(jsonb,jsonb)', '_aksi_ubah_harga(jsonb,jsonb)', '_aksi_impor_barang(jsonb,jsonb)',
    '_aksi_simpan_pelanggan(jsonb,jsonb)', '_aksi_simpan_syarat_pelanggan(jsonb,jsonb)',
    '_aksi_impor_pelanggan(jsonb,jsonb)', '_aksi_ubah_keanggotaan(jsonb,jsonb)', '_aksi_simpan_pengguna(jsonb,jsonb)',
    '_aksi_simpan_pin(jsonb,jsonb)', '_aksi_catat_coba_pin(jsonb,jsonb)',
    '_peringatan(text,jsonb)', '_galat_baris(text,integer,text,text,text)', '_sel(jsonb,text)', '_ya_tidak(text)',
    '_contoh(text,text,text)', '_kode_toko_label(text)', '_pasang_toqoo(jsonb,uuid,text)', '_id16(text,text)',
    'buka_sesi_kas(text,uuid,uuid,jsonb)', 'simpan_toko(text,uuid,uuid,jsonb)',
    'tambah_pengaturan_pajak(text,uuid,uuid,jsonb)', 'simpan_barang(text,uuid,uuid,jsonb)',
    'ubah_harga(text,uuid,uuid,jsonb)', 'impor_barang(text,uuid,uuid,jsonb)', 'simpan_pelanggan(text,uuid,uuid,jsonb)',
    'simpan_syarat_pelanggan(text,uuid,uuid,jsonb)', 'impor_pelanggan(text,uuid,uuid,jsonb)',
    'ubah_keanggotaan(text,uuid,uuid,jsonb)', 'simpan_pengguna(text,uuid,uuid,jsonb)',
    'simpan_pin(text,uuid,uuid,jsonb)', 'catat_coba_pin(text,uuid,uuid,jsonb)',
    -- the selling part of the cashier core (0400, 0410, 0440) and their public entries (0300)
    '_baca_muatan_nota(jsonb,jsonb)', '_aksi_simpan_nota(jsonb,jsonb)', '_simpan_satu_nota(jsonb,uuid,jsonb,jsonb)',
    '_nota_json(uuid)', '_sesi_hari_ini(jsonb,uuid)', '_uang_seharusnya_sesi(uuid)', '_ringkasan_sesi(uuid)', '_kwitansi_json(uuid)',
    '_pakai_persetujuan(jsonb,uuid,text,bigint)', '_pakai_persetujuan(jsonb,uuid,text,bigint,jsonb)',
    '_aksi_tutup_sesi_kas(jsonb,jsonb)', '_aksi_catat_kas_masuk(jsonb,jsonb)', '_aksi_catat_kas_keluar(jsonb,jsonb)',
    '_aksi_setor_bank(jsonb,jsonb)', '_aksi_terima_pembayaran_tempo(jsonb,jsonb)', '_aksi_minta_cetak(jsonb,jsonb)',
    '_aksi_tandai_cetak(jsonb,jsonb)',
    'simpan_nota(text,uuid,uuid,jsonb)', 'tutup_sesi_kas(text,uuid,uuid,jsonb)', 'catat_kas_masuk(text,uuid,uuid,jsonb)',
    'catat_kas_keluar(text,uuid,uuid,jsonb)', 'setor_bank(text,uuid,uuid,jsonb)',
    'terima_pembayaran_tempo(text,uuid,uuid,jsonb)', 'minta_cetak(text,uuid,uuid,jsonb)', 'tandai_cetak(text,uuid,uuid,jsonb)',
    -- part 2 of the cashier core: the 4.7 helpers (0200), held notas, Koreksi, Batalkan (0400), approvals (0440)
    '_biaya_lapisan(lapisan_stok)', '_sisa_terbuka(uuid)', '_kembali_ke_lapisan(jsonb,mutasi_stok,text)',
    '_balik_terbuka(jsonb,mutasi_stok,text)', '_selesaikan_stok_minus(jsonb,uuid)',
    '_bayar_koreksi(bigint,jsonb)', '_nomor_pengganti(uuid,text)', '_balik_stok_nota(jsonb,uuid,text)',
    '_kembalikan_uang(jsonb,nota,bigint,text,text)', '_nota_untuk_diakhiri(uuid,uuid)',
    '_akhiri_nota(jsonb,nota,text,uuid,text,uuid)',
    '_aksi_tahan_nota(jsonb,jsonb)', '_aksi_lanjutkan_nota_ditahan(jsonb,jsonb)', '_aksi_minta_persetujuan(jsonb,jsonb)',
    '_aksi_putuskan_persetujuan(jsonb,jsonb)', '_aksi_koreksi_nota(jsonb,jsonb)', '_aksi_batalkan_nota(jsonb,jsonb)',
    'tahan_nota(text,uuid,uuid,jsonb)', 'lanjutkan_nota_ditahan(text,uuid,uuid,jsonb)',
    'minta_persetujuan(text,uuid,uuid,jsonb)', 'putuskan_persetujuan(text,uuid,uuid,jsonb)',
    'koreksi_nota(text,uuid,uuid,jsonb)', 'batalkan_nota(text,uuid,uuid,jsonb)',
    -- Supplier and Pembelian (0200 helpers of 4.7, 0440 approvals, 0450) and their public entries (0300)
    '_lapisan_dibalik(uuid)', '_biaya_terakhir(uuid)', '_buat_lapisan(jsonb,uuid,numeric,bigint,text,uuid)',
    '_mutasi_masuk(jsonb,uuid,text,jsonb)', '_masuk_lapisan(jsonb,uuid,numeric,bigint,text,jsonb)',
    '_minta_persetujuan_pembelian(jsonb,jsonb,text,text)', '_cek_masa_terbuka(uuid,date)',
    '_cek_senior_pembelian(jsonb,text)', '_cek_admin_bukan_laci(text,text)', '_kunci_dokumen_supplier(uuid,text,text)', '_nama_supplier(text)', '_nama_mirip(text)', '_npwp_digit(text)',
    '_m_npwp(jsonb,text,text)', '_sisa_utang(uuid,uuid)', '_kredit_ppn_efektif(uuid,uuid)', '_m_tagihan(jsonb,text)',
    '_tagihan(uuid,uuid,uuid)', '_alokasi_supplier(jsonb,uuid,uuid,jsonb,bigint,text,uuid,uuid,jsonb)',
    '_tulis_pembayaran_supplier(jsonb,uuid,uuid,text,text,uuid,bigint,text,text,text,uuid)',
    '_baca_lampiran(jsonb,text)', '_cek_lampiran(jsonb,uuid,bigint,jsonb)',
    '_tulis_lampiran(jsonb,uuid,uuid,jsonb,jsonb,uuid)', '_faktur_berlaku(uuid,uuid)', '_keputusan_ppn_aktif(uuid,uuid)',
    '_tulis_keputusan_ppn(jsonb,uuid,uuid,uuid,text,bigint,text,uuid)', '_balik_keputusan_ppn(jsonb,uuid,uuid,uuid,text)',
    '_baca_faktur(jsonb,text,boolean)', '_catat_faktur(jsonb,uuid,uuid,uuid,jsonb)',
    '_supplier_dipakai_toko_lain(uuid,uuid)', '_tautkan_barang_supplier(jsonb,uuid,text,uuid)', '_baca_muatan_pembelian(jsonb,text)', '_pembelian_json(uuid)',
    '_simpan_satu_pembelian(jsonb,uuid,jsonb,jsonb)', '_balik_pembelian(jsonb,uuid,text,uuid,text,bigint,jsonb)',
    '_aksi_simpan_supplier(jsonb,jsonb)', '_aksi_simpan_syarat_supplier(jsonb,jsonb)',
    '_aksi_impor_supplier(jsonb,jsonb)', '_aksi_simpan_pembelian(jsonb,jsonb)',
    '_aksi_catat_faktur_masukan(jsonb,jsonb)', '_aksi_koreksi_pembelian(jsonb,jsonb)',
    '_aksi_batalkan_pembelian(jsonb,jsonb)', '_aksi_simpan_pembagian_ongkir(jsonb,jsonb)',
    '_aksi_batalkan_pembagian_ongkir(jsonb,jsonb)', '_aksi_kaitkan_kas_pembelian(jsonb,jsonb)',
    '_aksi_bayar_supplier(jsonb,jsonb)', '_aksi_batalkan_pembayaran_supplier(jsonb,jsonb)',
    '_aksi_putuskan_ppn_masukan(jsonb,jsonb)', 'simpan_supplier(text,uuid,uuid,jsonb)',
    'simpan_syarat_supplier(text,uuid,uuid,jsonb)', 'impor_supplier(text,uuid,uuid,jsonb)',
    'simpan_pembelian(text,uuid,uuid,jsonb)', 'catat_faktur_masukan(text,uuid,uuid,jsonb)',
    'koreksi_pembelian(text,uuid,uuid,jsonb)', 'batalkan_pembelian(text,uuid,uuid,jsonb)',
    'simpan_pembagian_ongkir(text,uuid,uuid,jsonb)', 'batalkan_pembagian_ongkir(text,uuid,uuid,jsonb)',
    'kaitkan_kas_pembelian(text,uuid,uuid,jsonb)', 'bayar_supplier(text,uuid,uuid,jsonb)',
    'batalkan_pembayaran_supplier(text,uuid,uuid,jsonb)', 'putuskan_ppn_masukan(text,uuid,uuid,jsonb)',
    -- the rest of the cashier core: the paper nota (0400), the stock adjustment and the opening load (0430)
    '_aksi_simpan_nota_kertas(jsonb,jsonb)', '_aksi_sesuaikan_stok(jsonb,jsonb)', '_aksi_muat_saldo_awal(jsonb,jsonb)',
    'simpan_nota_kertas(text,uuid,uuid,jsonb)', 'sesuaikan_stok(text,uuid,uuid,jsonb)', 'muat_saldo_awal(text,uuid,uuid,jsonb)',
    -- the two-store cart (0400 part 4) and its public entry (0300)
    '_aksi_simpan_keranjang(jsonb,jsonb)', '_tolak_bagian(uuid,text,text,text)', 'simpan_keranjang(text,uuid,uuid,jsonb)',
    -- the stock count and the count links (0200 helpers of 4.7, 0460) and their public entries (0300)
    '_stok_pada(uuid,timestamp with time zone)', '_nilai_fifo_pratinjau(uuid,numeric)', '_status_opname(uuid)',
    '_baris_hitung_berlaku(uuid)', '_m_waktu(jsonb,text,boolean,text)', '_m_hash(jsonb,text,text)', '_m_area(jsonb,text)',
    '_cek_tautan(jsonb,uuid,text)',
    '_aksi_mulai_opname(jsonb,jsonb)', '_aksi_buat_tautan_hitung(jsonb,jsonb)', '_aksi_tarik_tautan_hitung(jsonb,jsonb)',
    '_aksi_buka_tautan_hitung(jsonb,jsonb)', '_aksi_kirim_hitung(jsonb,jsonb)', '_aksi_kirim_hitung_pc(jsonb,jsonb)', '_aksi_tutup_hitung_opname(jsonb,jsonb)',
    '_aksi_setujui_opname(jsonb,jsonb)', '_aksi_batalkan_opname(jsonb,jsonb)',
    'mulai_opname(text,uuid,uuid,jsonb)', 'buat_tautan_hitung(text,uuid,uuid,jsonb)', 'tarik_tautan_hitung(text,uuid,uuid,jsonb)',
    'buka_tautan_hitung(text,uuid,uuid,jsonb)', 'kirim_hitung(text,uuid,uuid,jsonb)', 'kirim_hitung_pc(text,uuid,uuid,jsonb)', 'tutup_hitung_opname(text,uuid,uuid,jsonb)',
    'setujui_opname(text,uuid,uuid,jsonb)', 'batalkan_opname(text,uuid,uuid,jsonb)',
    -- the Coretax record of a faktur nota (0400 part 5) and its public entry (0300)
    '_aksi_catat_coretax(jsonb,jsonb)', '_buka_tugas_coretax(jsonb,nota)', 'catat_coretax(text,uuid,uuid,jsonb)',
    -- [rev 3.48] the faktur check (0455) and its public entry (0300)
    '_selisih_faktur(uuid)', '_aksi_cek_faktur_masukan(jsonb,jsonb)', 'cek_faktur_masukan(text,uuid,uuid,jsonb)',
    -- [rev 3.49] the office cash (0480) and the transfer's public entry (0300)
    '_saldo_kas(uuid)', '_cek_saldo_kas(uuid,bigint)', '_aksi_pindah_uang(jsonb,jsonb)', 'pindah_uang(text,uuid,uuid,jsonb)',
    '_pasangan_pindah_uang()',   -- [rev 3.49] decision 349: the deferred pair rule (0040)
    -- [rev 3.49] the office expenses and the categories (0470) and their public entries (0300)
    '_aksi_catat_biaya(jsonb,jsonb)', '_aksi_batalkan_biaya(jsonb,jsonb)', '_aksi_simpan_kategori_biaya(jsonb,jsonb)',
    '_aksi_tandai_kategori_biaya(jsonb,jsonb)', 'catat_biaya(text,uuid,uuid,jsonb)', 'batalkan_biaya(text,uuid,uuid,jsonb)',
    'simpan_kategori_biaya(text,uuid,uuid,jsonb)', 'tandai_kategori_biaya(text,uuid,uuid,jsonb)',
    -- [rev 3.50] the purchase order (0465) and its public entries (0300)
    '_diterima_po_baris(uuid)', '_status_po(uuid)', '_nomor_po_berikut(uuid,date)', '_po_json(uuid)',
    '_po_toko(uuid,uuid)', '_catat_kejadian_po(jsonb,pesanan_pembelian,text,text)',
    '_aksi_simpan_po(jsonb,jsonb)', '_aksi_putuskan_po(jsonb,jsonb)', '_aksi_batalkan_po(jsonb,jsonb)', '_aksi_tutup_po(jsonb,jsonb)',
    'simpan_po(text,uuid,uuid,jsonb)', 'putuskan_po(text,uuid,uuid,jsonb)', 'batalkan_po(text,uuid,uuid,jsonb)',
    'tutup_po(text,uuid,uuid,jsonb)',
    -- [rev 3.51] the payroll (0475) and its public entries (0300)
    '_cek_pemanggil_gaji(jsonb)', '_status_slip(uuid)', '_nomor_slip_berikut(uuid,text)', '_slip_json(uuid)',
    '_aksi_simpan_karyawan(jsonb,jsonb)', '_aksi_simpan_slip_gaji(jsonb,jsonb)', '_aksi_batalkan_slip_gaji(jsonb,jsonb)',
    'simpan_karyawan(text,uuid,uuid,jsonb)', 'simpan_slip_gaji(text,uuid,uuid,jsonb)', 'batalkan_slip_gaji(text,uuid,uuid,jsonb)',
    '_m_slip_ids(jsonb,text,text)', '_jumlah_slip_bayar(uuid,uuid[],text)', '_aksi_bayar_gaji(jsonb,jsonb)',
    'bayar_gaji(text,uuid,uuid,jsonb)',
    -- [rev 3.52] projects and the computed commission (0100, 0200, 0420) and the public entry (0300)
    'hitung_komisi(jsonb)', '_harga_dasar_komisi(uuid,text,timestamp with time zone)',
    '_aksi_simpan_proyek(jsonb,jsonb)', 'simpan_proyek(text,uuid,uuid,jsonb)',
    -- [rev 3.53] the commission payment (0100, 0485) and its public entries (0300)
    'potong_komisi(bigint,integer,integer)', '_saldo_komisi(uuid,uuid)', '_aksi_bayar_komisi(jsonb,jsonb)',
    '_aksi_batalkan_bayar_komisi(jsonb,jsonb)', 'bayar_komisi(text,uuid,uuid,jsonb)', 'batalkan_bayar_komisi(text,uuid,uuid,jsonb)',
    -- [rev 3.54] (decisions 400, 403, 414) what was paid for a nota and since it, and the warning of an overpaid commission (0485)
    '_komisi_dibayar_nota(uuid)', '_komisi_dibayar_sejak_nota(uuid)', '_peringatan_komisi_lebih(uuid,uuid)'];
  -- triggers beside the guards and row rules (2.5): {table, name, exact pg_get_triggerdef()}
  c_pemicu_lain CONSTANT text[] := ARRAY[
    ['permintaan_aksi', 'permintaan_aksi_a_proses',
     'CREATE TRIGGER permintaan_aksi_a_proses BEFORE INSERT ON public.permintaan_aksi FOR EACH ROW EXECUTE FUNCTION _permintaan_aksi_proses()'],
    -- [rev 3.49] (decision 349) the deferred pair rule of a transfer (0040)
    ['pindah_uang', 'pindah_uang_pasangan',
     'CREATE CONSTRAINT TRIGGER pindah_uang_pasangan AFTER INSERT ON public.pindah_uang DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION _pasangan_pindah_uang()'],
    ['mutasi_uang', 'mutasi_uang_pindah_pasangan',
     'CREATE CONSTRAINT TRIGGER mutasi_uang_pindah_pasangan AFTER INSERT ON public.mutasi_uang DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.pindah_uang_id IS NOT NULL)) EXECUTE FUNCTION _pasangan_pindah_uang()']];
  -- every indexName of 2.3 (the @unique indexes of schema.gql, created by SQL Connect)
  c_uidx CONSTANT text[] := ARRAY[
    'barang_kembaran_uidx', 'barang_kode_kunci_uidx', 'baris_hitung_tautan_no_uidx', 'baris_nota_nota_no_uidx',
    'baris_pembagian_ongkir_uidx', 'baris_pembelian_lapisan_uidx', 'baris_pembelian_pembelian_no_uidx',
    'batch_saldo_awal_toko_jenis_nomor_uidx', 'harga_satuan_tingkat_dibuat_uidx', 'hasil_opname_opname_barang_uidx',
    'kategori_biaya_toko_nama_uidx', 'kejadian_nota_nota_akhir_uidx', 'kejadian_opname_akhir_uidx',
    'posisi_awal_lain_saldo_no_uidx', 'saldo_awal_neraca_toko_versi_uidx',
    'keputusan_ppn_masukan_membalik_uidx', 'mutasi_stok_membalik_uidx', 'mutasi_uang_membalik_uidx', 'mutasi_uang_pindah_tempat_uidx', 'mutasi_uang_slip_dibayar_uidx',
    'mutasi_uang_bayar_komisi_dibayar_uidx',   -- [rev 3.53]
    'nota_mengganti_nota_uidx',
    'nota_toko_keranjang_uidx', 'nota_toko_kunci_uidx', 'nota_toko_nomor_uidx',
    'nota_toko_tanggal_urut_uidx', 'pelanggan_kode_kunci_uidx',
    'pembagian_ongkir_membalik_uidx', 'pembagian_ongkir_toko_kunci_uidx', 'pembayaran_supplier_membalik_uidx',
    'pembelian_membalik_uidx', 'pembelian_mengganti_uidx', 'pembelian_toko_kunci_uidx',
    'pengaturan_pajak_toko_berlaku_dibuat_uidx', 'penyelesaian_stok_membalik_uidx', 'permintaan_aksi_kunci_tetap_uidx',
    'permintaan_persetujuan_pakai_uidx', 'permintaan_persetujuan_putusan_uidx', 'piutang_awal_toko_nomor_asal_uidx',
    'proyek_tukang_nama_uidx',   -- [rev 3.52]
    'satuan_jual_barang_satuan_uidx', 'sesi_kas_toko_terbuka_uidx', 'slip_gaji_batal_slip_uidx', 'slip_gaji_toko_nomor_uidx',
    'supplier_nama_kunci_uidx',
    'tautan_hitung_kode_hash_uidx', 'toko_awalan_nota_uidx', 'toko_kode_uidx'];
  -- every index of 2.4 (0050_indeks.sql) and its pg_get_indexdef() text
  c_indeks CONSTANT text[] := ARRAY[
    ['alokasi_utang_kas_idx', 'CREATE INDEX alokasi_utang_kas_idx ON public.alokasi_utang_supplier USING btree (mutasi_uang_id) WHERE (mutasi_uang_id IS NOT NULL)'],
    ['alokasi_utang_ongkir_idx', 'CREATE INDEX alokasi_utang_ongkir_idx ON public.alokasi_utang_supplier USING btree (pembagian_ongkir_id) WHERE (pembagian_ongkir_id IS NOT NULL)'],
    ['alokasi_utang_pembelian_idx', 'CREATE INDEX alokasi_utang_pembelian_idx ON public.alokasi_utang_supplier USING btree (pembelian_id) WHERE (pembelian_id IS NOT NULL)'],
    ['antrian_cetak_menunggu_idx', 'CREATE INDEX antrian_cetak_menunggu_idx ON public.antrian_cetak USING btree (toko_id, diminta_pada) WHERE (status = ''menunggu''::text)'],
    ['baris_hitung_opname_barang_idx', 'CREATE INDEX baris_hitung_opname_barang_idx ON public.baris_hitung USING btree (stok_opname_id, barang_id)'],
    ['daftar_galat_toko_waktu_idx', 'CREATE INDEX daftar_galat_toko_waktu_idx ON public.daftar_galat USING btree (toko_id, waktu)'],
    ['kategori_mutasi_uang_mutasi_idx', 'CREATE INDEX kategori_mutasi_uang_mutasi_idx ON public.kategori_mutasi_uang USING btree (mutasi_uang_id, dibuat_pada)'],
    ['keputusan_ppn_masukan_ongkir_idx', 'CREATE INDEX keputusan_ppn_masukan_ongkir_idx ON public.keputusan_ppn_masukan USING btree (pembagian_ongkir_id, dibuat_pada) WHERE (pembagian_ongkir_id IS NOT NULL)'],
    ['keputusan_ppn_masukan_pembelian_idx', 'CREATE INDEX keputusan_ppn_masukan_pembelian_idx ON public.keputusan_ppn_masukan USING btree (pembelian_id, dibuat_pada) WHERE (pembelian_id IS NOT NULL)'],
    ['lapisan_stok_fifo_idx', 'CREATE INDEX lapisan_stok_fifo_idx ON public.lapisan_stok USING btree (barang_id, tanggal_masuk, dibuat_pada, id) WHERE (qty_sisa > (0)::numeric)'],
    ['log_audit_toko_waktu_idx', 'CREATE INDEX log_audit_toko_waktu_idx ON public.log_audit USING btree (toko_id, waktu)'],
    ['mutasi_stok_barang_dibuat_idx', 'CREATE INDEX mutasi_stok_barang_dibuat_idx ON public.mutasi_stok USING btree (barang_id, dibuat_pada)'],
    ['mutasi_stok_barang_qty_idx', 'CREATE INDEX mutasi_stok_barang_qty_idx ON public.mutasi_stok USING btree (barang_id) INCLUDE (qty)'],
    ['mutasi_stok_barang_tanggal_idx', 'CREATE INDEX mutasi_stok_barang_tanggal_idx ON public.mutasi_stok USING btree (barang_id, tanggal) INCLUDE (qty, nilai)'],
    ['mutasi_stok_barang_waktu_idx', 'CREATE INDEX mutasi_stok_barang_waktu_idx ON public.mutasi_stok USING btree (barang_id, waktu) INCLUDE (qty)'],
    ['mutasi_stok_lapisan_idx', 'CREATE INDEX mutasi_stok_lapisan_idx ON public.mutasi_stok USING btree (lapisan_stok_id) WHERE ((lapisan_stok_id IS NOT NULL) AND (qty < (0)::numeric))'],
    ['mutasi_stok_membalik_idx', 'CREATE INDEX mutasi_stok_membalik_idx ON public.mutasi_stok USING btree (membalik_mutasi_id) WHERE (membalik_mutasi_id IS NOT NULL)'],
    ['mutasi_stok_terbuka_idx', 'CREATE INDEX mutasi_stok_terbuka_idx ON public.mutasi_stok USING btree (toko_id, barang_id) WHERE terbuka'],
    ['mutasi_stok_terbuka_waktu_idx', 'CREATE INDEX mutasi_stok_terbuka_waktu_idx ON public.mutasi_stok USING btree (barang_id, waktu, id) WHERE (terbuka AND (qty < (0)::numeric))'],
    ['mutasi_uang_toko_tanggal_idx', 'CREATE INDEX mutasi_uang_toko_tanggal_idx ON public.mutasi_uang USING btree (toko_id, tanggal)'],
    ['nota_pelanggan_toko_idx', 'CREATE INDEX nota_pelanggan_toko_idx ON public.nota USING btree (pelanggan_id, toko_id)'],
    ['nota_toko_tanggal_idx', 'CREATE INDEX nota_toko_tanggal_idx ON public.nota USING btree (toko_id, tanggal)'],
    ['pembagian_ongkir_supplier_nomor_idx', 'CREATE INDEX pembagian_ongkir_supplier_nomor_idx ON public.pembagian_ongkir USING btree (supplier_id, nomor_tagihan)'],
    ['pembayaran_nota_jenis_idx', 'CREATE INDEX pembayaran_nota_jenis_idx ON public.pembayaran USING btree (nota_id, jenis)'],
    ['pembayaran_piutang_awal_idx', 'CREATE INDEX pembayaran_piutang_awal_idx ON public.pembayaran USING btree (piutang_awal_id) WHERE (piutang_awal_id IS NOT NULL)'],
    ['pembelian_supplier_nomor_idx', 'CREATE INDEX pembelian_supplier_nomor_idx ON public.pembelian USING btree (supplier_id, nomor_nota_kunci)'],
    ['pembelian_toko_supplier_nomor_idx', 'CREATE INDEX pembelian_toko_supplier_nomor_idx ON public.pembelian USING btree (toko_id, supplier_id, nomor_nota_kunci)'],
    ['penyelesaian_stok_barang_tanggal_idx', 'CREATE INDEX penyelesaian_stok_barang_tanggal_idx ON public.penyelesaian_stok USING btree (barang_id, tanggal)'],
    ['penyelesaian_stok_lapisan_idx', 'CREATE INDEX penyelesaian_stok_lapisan_idx ON public.penyelesaian_stok USING btree (lapisan_stok_id, mutasi_stok_id)'],
    ['penyelesaian_stok_mutasi_idx', 'CREATE INDEX penyelesaian_stok_mutasi_idx ON public.penyelesaian_stok USING btree (mutasi_stok_id) WHERE (mutasi_stok_id IS NOT NULL)'],
    ['permintaan_aksi_kunci_idx', 'CREATE INDEX permintaan_aksi_kunci_idx ON public.permintaan_aksi USING btree (kunci)'],
    ['permintaan_aksi_toko_waktu_idx', 'CREATE INDEX permintaan_aksi_toko_waktu_idx ON public.permintaan_aksi USING btree (toko_id, dibuat_pada)'],
    ['piutang_awal_pelanggan_idx', 'CREATE INDEX piutang_awal_pelanggan_idx ON public.piutang_awal USING btree (pelanggan_id, toko_id)']];
  -- 4.1 "Privileges" item 2: the writer's allowlist (by name)
  c_izin_penulis CONSTANT text[] := ARRAY[
    'jalankan_aksi', 'jalankan_aksi_server', 'tanggal_wib', 'bagi_bulat', '_saldo_tempo', '_iso',
    '_sisa_utang', '_sisa_terbuka', '_stok_pada', '_biaya_terakhir', '_baris_hitung_berlaku',
    '_nilai_fifo_pratinjau', '_status_opname', '_kredit_ppn_efektif', '_selisih_faktur', '_saldo_kas',
    '_diterima_po_baris', '_status_po', '_status_slip', '_saldo_komisi',   -- '_saldo_komisi': [rev 3.53]
    '_komisi_dibayar_nota'];   -- [rev 3.54]
  c_penulis CONSTANT text[] := ARRAY['firebasewriter_posdb_public', 'pos_penulis_uji'];
  c_pembaca CONSTANT text[] := ARRAY['firebasereader_posdb_public'];
  c_umum    CONSTANT uuid := '00000000-0000-0000-0000-000000000001';
  -- md5(prosrc) of the guard functions of 0030_penjaga.sql (see the header)
  c_md5_penjaga        CONSTANT text := '0f38644c507ec651f7681927c009f5ef';
  c_md5_tanpa_truncate CONSTANT text := 'db4d7f1019354751410f766f790a43f1';
  c_search_path        CONSTANT text[] := ARRAY['search_path=public, pg_temp'];

  v_hilang  text[] := '{}';
  v_t       text;
  v_rel     regclass;
  v_nama    text;
  v_def     text;
  v_peran   text;
  v_ada     boolean;
  v_penjaga oid := to_regprocedure('_penjaga()');
  v_trunc   oid := to_regprocedure('_tanpa_truncate()');
  v_daftar  boolean := to_regprocedure('_daftar_penjaga()') IS NOT NULL;
  v_harap   record;
  v_kenal   text[];
  v_oid     oid;
  v_pasang  text[];
  f         record;
BEGIN
  IF p_lingkungan IS NULL OR p_lingkungan NOT IN ('lokal', 'latihan', 'produksi') THEN
    RETURN jsonb_build_object('ok', false, 'hilang', to_jsonb(ARRAY['lingkungan:' || coalesce(p_lingkungan, 'NULL')]));
  END IF;

  -- tables and their triggers (2.5), each compared with its exact pg_get_triggerdef() text and enabled ('O'):
  --   <t>_penjaga         BEFORE INSERT OR DELETE OR UPDATE FOR EACH ROW _penjaga(<kebijakan>, <kolom>)
  --                       with the arguments of _daftar_penjaga() (0030)
  --   <t>_tanpa_truncate  BEFORE TRUNCATE FOR EACH STATEMENT _tanpa_truncate()
  --   <t>_cek             BEFORE INSERT OR UPDATE FOR EACH ROW _cek_<t>()
  -- plus the triggers of c_pemicu_lain (permintaan_aksi_a_proses, 0300; [rev 3.49] the two pair triggers of a transfer,
  -- 0040), and no other (non-internal)
  -- trigger on the table.
  FOREACH v_t IN ARRAY c_tabel LOOP
    v_rel := to_regclass(format('public.%I', v_t));
    IF v_rel IS NULL THEN
      v_hilang := v_hilang || ('tabel:' || v_t);
      CONTINUE;
    END IF;

    v_harap := NULL;
    IF v_daftar THEN
      SELECT d.kebijakan, coalesce(d.kolom, '') AS kolom INTO v_harap FROM _daftar_penjaga() d WHERE d.tabel = v_t;
      IF NOT FOUND THEN v_hilang := v_hilang || ('daftar_penjaga:' || v_t); END IF;
    END IF;
    v_kenal := ARRAY[v_t || '_penjaga', v_t || '_tanpa_truncate'];
    IF NOT (v_t = ANY (c_tanpa_cek)) THEN v_kenal := v_kenal || (v_t || '_cek'); END IF;
    FOREACH v_pasang SLICE 1 IN ARRAY c_pemicu_lain LOOP
      CONTINUE WHEN v_pasang[1] <> v_t;
      v_kenal := v_kenal || v_pasang[2];
      SELECT pg_get_triggerdef(g.oid) INTO v_def FROM pg_trigger g
       WHERE g.tgrelid = v_rel AND g.tgname = v_pasang[2] AND g.tgenabled = 'O';
      IF NOT FOUND OR v_def IS DISTINCT FROM v_pasang[3] THEN
        v_hilang := v_hilang || ('pemicu:' || v_pasang[2]);
      END IF;
    END LOOP;

    SELECT pg_get_triggerdef(g.oid) INTO v_def FROM pg_trigger g
     WHERE g.tgrelid = v_rel AND g.tgname = v_t || '_penjaga' AND g.tgenabled = 'O';
    IF NOT FOUND OR v_harap.kebijakan IS NULL OR v_def IS DISTINCT FROM format(
         'CREATE TRIGGER %I BEFORE INSERT OR DELETE OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION _penjaga(%L, %L)',
         v_t || '_penjaga', v_t, v_harap.kebijakan, v_harap.kolom) THEN
      v_hilang := v_hilang || ('pemicu:' || v_t || '_penjaga');
    END IF;
    SELECT pg_get_triggerdef(g.oid) INTO v_def FROM pg_trigger g
     WHERE g.tgrelid = v_rel AND g.tgname = v_t || '_tanpa_truncate' AND g.tgenabled = 'O';
    IF NOT FOUND OR v_def IS DISTINCT FROM format(
         'CREATE TRIGGER %I BEFORE TRUNCATE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION _tanpa_truncate()',
         v_t || '_tanpa_truncate', v_t) THEN
      v_hilang := v_hilang || ('pemicu:' || v_t || '_tanpa_truncate');
    END IF;
    IF NOT (v_t = ANY (c_tanpa_cek)) THEN
      SELECT pg_get_triggerdef(g.oid) INTO v_def FROM pg_trigger g
       WHERE g.tgrelid = v_rel AND g.tgname = v_t || '_cek' AND g.tgenabled = 'O';
      IF NOT FOUND OR to_regprocedure(format('%I()', '_cek_' || v_t)) IS NULL OR v_def IS DISTINCT FROM format(
           'CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION %I()',
           v_t || '_cek', v_t, '_cek_' || v_t) THEN
        v_hilang := v_hilang || ('pemicu:' || v_t || '_cek');
      END IF;
    END IF;
    FOR v_nama IN SELECT g.tgname FROM pg_trigger g
                   WHERE g.tgrelid = v_rel AND NOT g.tgisinternal AND NOT (g.tgname = ANY (v_kenal)) ORDER BY 1 LOOP
      v_hilang := v_hilang || ('pemicu_lain:' || v_t || '.' || v_nama);
    END LOOP;
  END LOOP;

  -- _daftar_penjaga() names no table outside the literal list
  IF v_daftar THEN
    FOR v_t IN SELECT d.tabel FROM _daftar_penjaga() d WHERE NOT (d.tabel = ANY (c_tabel)) ORDER BY 1 LOOP
      v_hilang := v_hilang || ('daftar_penjaga:' || v_t);
    END LOOP;
  END IF;

  -- functions (Appendix B, this milestone's part), and one _cek_<t>() per table with rules
  FOREACH v_nama IN ARRAY c_fungsi LOOP
    IF to_regprocedure(v_nama) IS NULL THEN v_hilang := v_hilang || ('fungsi:' || v_nama); END IF;
  END LOOP;
  FOREACH v_t IN ARRAY c_tabel LOOP
    CONTINUE WHEN v_t = ANY (c_tanpa_cek);
    v_oid := to_regprocedure(format('%I()', '_cek_' || v_t));
    IF v_oid IS NULL THEN
      v_hilang := v_hilang || ('fungsi:_cek_' || v_t || '()');
      CONTINUE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND strpos(p.prosrc, format('''ATURAN:%s:', v_t)) > 0) THEN
      v_hilang := v_hilang || ('fungsi_beda:_cek_' || v_t || '()');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_oid AND p.proconfig = c_search_path) THEN
      v_hilang := v_hilang || ('fungsi_search_path:_cek_' || v_t || '()');
    END IF;
  END LOOP;
  -- the guard functions: pinned bodies and search_path
  IF v_penjaga IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_penjaga AND md5(p.prosrc) = c_md5_penjaga) THEN
      v_hilang := v_hilang || 'fungsi_beda:_penjaga()'::text;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_penjaga AND p.proconfig = c_search_path) THEN
      v_hilang := v_hilang || 'fungsi_search_path:_penjaga()'::text;
    END IF;
  END IF;
  IF v_trunc IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_trunc AND md5(p.prosrc) = c_md5_tanpa_truncate) THEN
      v_hilang := v_hilang || 'fungsi_beda:_tanpa_truncate()'::text;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_trunc AND p.proconfig = c_search_path) THEN
      v_hilang := v_hilang || 'fungsi_search_path:_tanpa_truncate()'::text;
    END IF;
  END IF;

  -- unique indexes (2.3 indexName)
  FOREACH v_nama IN ARRAY c_uidx LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
                    WHERE c.relname = v_nama AND c.relnamespace = 'public'::regnamespace AND i.indisunique) THEN
      v_hilang := v_hilang || ('indeks:' || v_nama);
    END IF;
  END LOOP;

  -- 2.4 indexes, with their exact definition
  FOREACH v_pasang SLICE 1 IN ARRAY c_indeks LOOP
    SELECT pg_get_indexdef(c.oid) INTO v_def
      FROM pg_class c WHERE c.relname = v_pasang[1] AND c.relnamespace = 'public'::regnamespace AND c.relkind = 'i';
    IF NOT FOUND THEN
      v_hilang := v_hilang || ('indeks:' || v_pasang[1]);
    ELSIF v_def IS DISTINCT FROM v_pasang[2] THEN
      v_hilang := v_hilang || ('indeks_beda:' || v_pasang[1]);
    END IF;
  END LOOP;

  -- the built-in customer Umum (0900_isi_awal.sql)
  IF to_regclass('public.pelanggan') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM pelanggan WHERE id = $1 AND kode = ''UMUM'' AND jenis = ''umum'')'
       INTO v_ada USING c_umum;
    IF NOT v_ada THEN v_hilang := v_hilang || 'baris:pelanggan_umum'::text; END IF;
  END IF;

  -- privileges (4.1): PUBLIC nothing; the writer exactly the allowlist; the reader nothing;
  -- pos_peran_fungsi only jalankan_aksi
  FOR f IN
    SELECT p.oid, p.oid::regprocedure::text AS sig, p.proname
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND NOT EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
     ORDER BY 2
  LOOP
    IF has_function_privilege('public', f.oid, 'EXECUTE') THEN
      v_hilang := v_hilang || ('hak:PUBLIC:' || f.sig);
    END IF;
    FOREACH v_peran IN ARRAY c_penulis LOOP
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_peran);
      v_ada := has_function_privilege(v_peran, f.oid, 'EXECUTE');
      IF v_ada AND NOT (f.proname = ANY (c_izin_penulis)) THEN
        v_hilang := v_hilang || ('hak:' || v_peran || ':' || f.sig);
      ELSIF NOT v_ada AND f.proname = ANY (c_izin_penulis) THEN
        v_hilang := v_hilang || ('hak_kurang:' || v_peran || ':' || f.sig);
      END IF;
    END LOOP;
    FOREACH v_peran IN ARRAY c_pembaca LOOP
      CONTINUE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_peran);
      IF has_function_privilege(v_peran, f.oid, 'EXECUTE') THEN
        v_hilang := v_hilang || ('hak:' || v_peran || ':' || f.sig);
      END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pos_peran_fungsi')
       AND has_function_privilege('pos_peran_fungsi', f.oid, 'EXECUTE')
       AND f.sig <> 'jalankan_aksi(text,text,uuid,uuid,jsonb)' THEN
      v_hilang := v_hilang || ('hak:pos_peran_fungsi:' || f.sig);
    END IF;
  END LOOP;

  -- environment (1.5, 9): the time-shifted entry never exists on produksi
  IF p_lingkungan = 'produksi'
     AND EXISTS (SELECT 1 FROM pg_proc p WHERE p.proname = '_jalankan_aksi_pada' AND p.pronamespace = 'public'::regnamespace) THEN
    v_hilang := v_hilang || 'lingkungan:produksi:_jalankan_aksi_pada'::text;
  END IF;
  IF p_lingkungan IN ('lokal', 'latihan')
     AND to_regprocedure('_jalankan_aksi_pada(timestamp with time zone,text,text,uuid,uuid,jsonb)') IS NULL THEN
    v_hilang := v_hilang || ('lingkungan:' || p_lingkungan || ':_jalankan_aksi_pada');
  END IF;

  RETURN jsonb_build_object('ok', cardinality(v_hilang) = 0, 'hilang', to_jsonb(v_hilang));
END $$;

-- Owner only (4.1 item 5). 0980 ran before this file, so the right is set here.
DO $$
DECLARE v_peran text;
BEGIN
  REVOKE ALL ON FUNCTION periksa_aturan(text) FROM PUBLIC;
  FOREACH v_peran IN ARRAY ARRAY['firebasewriter_posdb_public', 'pos_penulis_uji', 'firebasereader_posdb_public', 'pos_peran_fungsi'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_peran) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION periksa_aturan(text) FROM %I', v_peran);
    END IF;
  END LOOP;
END $$;
