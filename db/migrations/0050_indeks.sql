-- 0050_indeks.sql: the hand-written non-unique indexes (spec 2.4). They survive the emulator's
-- reconcile [Spike: Q1]; the automatic FK indexes are not repeated. Every uniqueness rule is an
-- @unique in schema.gql, never an index here (2.1).
-- Re-runnable: CREATE INDEX IF NOT EXISTS. An index whose definition changes gets a NEW name (plus
-- DROP INDEX IF EXISTS <old name>), because IF NOT EXISTS would silently keep the old definition;
-- periksa_aturan (0990) compares pg_get_indexdef() of each index here with the expected text.
CREATE INDEX IF NOT EXISTS lapisan_stok_fifo_idx ON lapisan_stok (barang_id, tanggal_masuk, dibuat_pada, id) WHERE qty_sisa > 0;
CREATE INDEX IF NOT EXISTS nota_toko_tanggal_idx ON nota (toko_id, tanggal);
CREATE INDEX IF NOT EXISTS nota_pelanggan_toko_idx ON nota (pelanggan_id, toko_id);
CREATE INDEX IF NOT EXISTS mutasi_stok_terbuka_idx ON mutasi_stok (toko_id, barang_id) WHERE terbuka;
CREATE INDEX IF NOT EXISTS permintaan_aksi_kunci_idx ON permintaan_aksi (kunci);
CREATE INDEX IF NOT EXISTS permintaan_aksi_toko_waktu_idx ON permintaan_aksi (toko_id, dibuat_pada);
CREATE INDEX IF NOT EXISTS daftar_galat_toko_waktu_idx ON daftar_galat (toko_id, waktu);
CREATE INDEX IF NOT EXISTS log_audit_toko_waktu_idx ON log_audit (toko_id, waktu);
CREATE INDEX IF NOT EXISTS antrian_cetak_menunggu_idx ON antrian_cetak (toko_id, diminta_pada) WHERE status = 'menunggu';
CREATE INDEX IF NOT EXISTS piutang_awal_pelanggan_idx ON piutang_awal (pelanggan_id, toko_id);
CREATE INDEX IF NOT EXISTS pembayaran_nota_jenis_idx ON pembayaran (nota_id, jenis);
CREATE INDEX IF NOT EXISTS pembayaran_piutang_awal_idx ON pembayaran (piutang_awal_id) WHERE piutang_awal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mutasi_stok_barang_qty_idx ON mutasi_stok (barang_id) INCLUDE (qty);   -- index-only stock sums for VKatalog
-- rev 3
CREATE INDEX IF NOT EXISTS mutasi_stok_terbuka_waktu_idx ON mutasi_stok (barang_id, waktu, id) WHERE terbuka AND qty < 0;   -- _selesaikan_stok_minus
CREATE INDEX IF NOT EXISTS mutasi_stok_barang_waktu_idx ON mutasi_stok (barang_id, waktu) INCLUDE (qty);       -- _stok_pada (4.9)
CREATE INDEX IF NOT EXISTS mutasi_stok_barang_tanggal_idx ON mutasi_stok (barang_id, tanggal) INCLUDE (qty, nilai);   -- 8.4
CREATE INDEX IF NOT EXISTS mutasi_stok_membalik_idx ON mutasi_stok (membalik_mutasi_id) WHERE membalik_mutasi_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS penyelesaian_stok_mutasi_idx ON penyelesaian_stok (mutasi_stok_id) WHERE mutasi_stok_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS penyelesaian_stok_barang_tanggal_idx ON penyelesaian_stok (barang_id, tanggal);
CREATE INDEX IF NOT EXISTS pembelian_toko_supplier_nomor_idx ON pembelian (toko_id, supplier_id, nomor_nota_kunci);
CREATE INDEX IF NOT EXISTS alokasi_utang_pembelian_idx ON alokasi_utang_supplier (pembelian_id) WHERE pembelian_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS alokasi_utang_ongkir_idx ON alokasi_utang_supplier (pembagian_ongkir_id) WHERE pembagian_ongkir_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS alokasi_utang_kas_idx ON alokasi_utang_supplier (mutasi_uang_id) WHERE mutasi_uang_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mutasi_uang_toko_tanggal_idx ON mutasi_uang (toko_id, tanggal);
CREATE INDEX IF NOT EXISTS baris_hitung_opname_barang_idx ON baris_hitung (stok_opname_id, barang_id);
CREATE INDEX IF NOT EXISTS kategori_mutasi_uang_mutasi_idx ON kategori_mutasi_uang (mutasi_uang_id, dibuat_pada);
-- rev 3.1
CREATE INDEX IF NOT EXISTS pembelian_supplier_nomor_idx ON pembelian (supplier_id, nomor_nota_kunci);   -- DOKUMEN_ADA_DI_TOKO_LAIN (4.6 step 6)
CREATE INDEX IF NOT EXISTS pembagian_ongkir_supplier_nomor_idx ON pembagian_ongkir (supplier_id, nomor_tagihan);
CREATE INDEX IF NOT EXISTS mutasi_stok_lapisan_idx ON mutasi_stok (lapisan_stok_id) WHERE lapisan_stok_id IS NOT NULL AND qty < 0;   -- _balik_pembelian step 5b
CREATE INDEX IF NOT EXISTS penyelesaian_stok_lapisan_idx ON penyelesaian_stok (lapisan_stok_id, mutasi_stok_id);   -- _balik_pembelian step 5a
CREATE INDEX IF NOT EXISTS keputusan_ppn_masukan_pembelian_idx ON keputusan_ppn_masukan (pembelian_id, dibuat_pada) WHERE pembelian_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS keputusan_ppn_masukan_ongkir_idx ON keputusan_ppn_masukan (pembagian_ongkir_id, dibuat_pada) WHERE pembagian_ongkir_id IS NOT NULL;
-- rev 3.2
CREATE INDEX IF NOT EXISTS mutasi_stok_barang_dibuat_idx ON mutasi_stok (barang_id, dibuat_pada);   -- VKatalog.diubah_terakhir (8.3, 8.5.2)
