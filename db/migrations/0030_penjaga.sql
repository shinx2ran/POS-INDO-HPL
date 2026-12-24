-- 0030_penjaga.sql: the guard trigger on every table (spec 2.1 rule 9, 2.2, 2.5).
--   <t>_penjaga         BEFORE INSERT OR UPDATE OR DELETE, FOR EACH ROW: _penjaga(kebijakan, kolom_boleh)
--   <t>_tanpa_truncate  BEFORE TRUNCATE, FOR EACH STATEMENT: _tanpa_truncate()
-- on all 61 tables (59 managed + rahasia_pengguna + [rev 3.56] kunci_urut; [rev 3.45] the four tables of 8.6 included; [rev 3.48] cek_faktur_masukan; [rev 3.49] pindah_uang; [rev 3.50] the three PO tables; [rev 3.51] the three payroll tables; [rev 3.52] proyek; [rev 3.53] bayar_komisi). Every failure is SQLSTATE PT422 with a guard code
-- (Appendix A "Guard codes"); inside a routine _kode_dari_sqlstate reports it as ATURAN_DILANGGAR.
-- Re-runnable: CREATE OR REPLACE FUNCTION; DROP TRIGGER IF EXISTS + CREATE TRIGGER.

-- The write policy per table (2.2) and the "Mutable" column lists of 2.3, in one place: the DO block
-- below attaches the triggers from it, and periksa_aturan (0990) checks each trigger's arguments
-- against it. [Builder decision] A function rather than a literal array inside the DO block, so the
-- attached arguments and the health check cannot drift apart; periksa_aturan still holds its own
-- literal list of the 46 table names.
CREATE OR REPLACE FUNCTION _daftar_penjaga()
RETURNS TABLE (tabel text, kebijakan text, kolom text)
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT * FROM (VALUES
    -- ubah (22): only inside a routine, and only the listed columns
    ('toko', 'ubah', 'nama,nama_nota,npwp,alamat,telepon,rekening_bank,merek_cetak,pesan_nota,awalan_nota,mulai_jual,modal_awal_default,batas_persetujuan_senior,batas_kas_keluar_bebas,batas_diskon_bebas,batas_diskon_bebas_persen,batas_ongkir_bebas,ongkir_cepat,stok_minus,salinan_cetak,kunci_layar_menit,bayar_campur_boleh,transfer_aktif,tempo_aktif,laporan_pemilik_saja,pembelian_oleh_senior,admin_penuh,aktif,diubah_pada,diubah_oleh'),
    ('pengguna', 'ubah', 'nama,aktif,diubah_pada'),
    ('keanggotaan_toko', 'ubah', 'peran,aktif,diubah_pada,diubah_oleh'),
    ('rahasia_pengguna', 'ubah', 'pin_hash,salah_berturut,terkunci_sampai,diubah_pada'),
    ('kunci_urut', 'ubah', 'urut'),   -- [rev 3.56] 2.3.57: written by _kunci_urut only (0200)
    ('penghitung_nota', 'ubah', 'nomor_terakhir,diubah_pada'),
    ('barang', 'ubah', 'nama,kategori,merek,satuan_dasar,tebal_mm,ukuran_lembar,volume_m3,stok_minimum,supplier_utama_id,supplier_utama_tertunda,kode_barang_djp,qty_pecahan_boleh,aktif,diubah_pada,diubah_oleh,kembaran_id'),   -- kembaran_id: rev 3.28
    ('barang_toqoo', 'ubah', 'kode_toqoo,nama_toqoo,barang_id,diubah_pada,diubah_oleh'),
    ('satuan_jual', 'ubah', 'isi,kode_satuan_djp,urutan,aktif,diubah_pada,diubah_oleh'),
    ('pelanggan', 'ubah', 'nama,telepon,alamat,jenis,orang_badan,jenis_identitas,nomor_identitas,jenis_nota_biasa,terima_komisi,rekening_komisi,status_ptkp,catatan_kasir,aktif,diubah_pada,diubah_oleh'),
    ('syarat_pelanggan_toko', 'ubah', 'tingkat_harga,tempo_boleh,limit_tempo,lama_tempo_hari,diubah_pada,diubah_oleh'),
    ('lapisan_stok', 'ubah', 'qty_sisa,biaya_tambahan'),
    ('sesi_kas', 'ubah', 'toko_terbuka,ditutup_oleh,ditutup_pada,uang_seharusnya,uang_dihitung,selisih,catatan_tutup,tutup_otomatis'),   -- tutup_otomatis: rev 3.38
    ('nota_ditahan', 'ubah', 'status,selesai_pada,selesai_oleh'),
    ('antrian_cetak', 'ubah', 'status,dicetak_pada,dicetak_oleh'),
    ('supplier', 'ubah', 'nama,nama_kunci,npwp,pkp,alamat,telepon,tempo_hari,harga_termasuk_ppn,ekspedisi,catatan,aktif,diubah_pada,diubah_oleh'),
    ('syarat_supplier_toko', 'ubah', 'tempo_hari,catatan,diubah_pada,diubah_oleh'),
    ('tautan_hitung', 'ubah', 'perangkat_hash,dibuka_pada,dipakai_pada,perangkat_kirim_hash,ditarik_pada,ditarik_oleh'),
    ('kategori_biaya', 'ubah', 'nama,nama_kunci,urutan,aktif,diubah_pada,diubah_oleh'),
    -- [rev 3.45] 8.6 (2), (4): the fixed assets and the loans (decision 325)
    ('aset_tetap', 'ubah', 'nama,tanggal_perolehan,harga_perolehan,kelompok_fiskal,umur_komersial_bulan,metode_fiskal,akumulasi_komersial_awal,akumulasi_fiskal_awal,tanggal_dilepas,harga_jual,diubah_pada,diubah_oleh'),
    ('pinjaman', 'ubah', 'pemberi,tanggal,saldo_awal,catatan,lunas,diubah_pada,diubah_oleh'),
    -- [rev 3.51] 2.3.52 the employees of the payroll (decision 373); the store never changes
    ('karyawan', 'ubah', 'nama,jabatan,tanggal_masuk,gaji_pokok,uang_hadir_per_hari,aktif,catatan,diubah_pada,diubah_oleh'),
    -- [rev 3.52] 2.3.55 the projects (decision 385); the tukang never changes (PROYEK_TUKANG_TETAP)
    ('proyek', 'ubah', 'nama,nama_kunci,pemilik_rumah,alamat,catatan,aktif,diubah_pada,diubah_oleh'),
    -- tambah (37): append-only
    ('pengaturan_pajak', 'tambah', NULL), ('harga', 'tambah', NULL), ('piutang_awal', 'tambah', NULL),
    ('nota', 'tambah', NULL), ('baris_nota', 'tambah', NULL), ('pembayaran', 'tambah', NULL),
    ('kejadian_nota', 'tambah', NULL), ('mutasi_stok', 'tambah', NULL), ('mutasi_uang', 'tambah', NULL),
    ('permintaan_persetujuan', 'tambah', NULL), ('log_audit', 'tambah', NULL), ('daftar_galat', 'tambah', NULL),
    ('batch_saldo_awal', 'tambah', NULL),
    ('pembelian', 'tambah', NULL), ('baris_pembelian', 'tambah', NULL), ('faktur_masukan', 'tambah', NULL),
    ('pembagian_ongkir', 'tambah', NULL), ('baris_pembagian_ongkir', 'tambah', NULL),
    ('penyelesaian_stok', 'tambah', NULL), ('pembayaran_supplier', 'tambah', NULL),
    ('alokasi_utang_supplier', 'tambah', NULL), ('stok_opname', 'tambah', NULL), ('kejadian_opname', 'tambah', NULL),
    ('baris_hitung', 'tambah', NULL), ('hasil_opname', 'tambah', NULL), ('kategori_mutasi_uang', 'tambah', NULL),
    ('keputusan_ppn_masukan', 'tambah', NULL),
    ('saldo_awal_neraca', 'tambah', NULL), ('posisi_awal_lain', 'tambah', NULL),   -- [rev 3.45] 8.6 (5)
    ('cek_faktur_masukan', 'tambah', NULL),   -- [rev 3.48] 2.3.47
    ('pindah_uang', 'tambah', NULL),   -- [rev 3.49] 2.3.48
    ('pesanan_pembelian', 'tambah', NULL), ('baris_pesanan_pembelian', 'tambah', NULL), ('kejadian_po', 'tambah', NULL),   -- [rev 3.50] 2.3.49-2.3.51
    ('slip_gaji', 'tambah', NULL), ('slip_gaji_batal', 'tambah', NULL),   -- [rev 3.51] 2.3.53, 2.3.54
    ('bayar_komisi', 'tambah', NULL),   -- [rev 3.53] 2.3.56 (decision 389)
    -- bebas_tambah (1): route B inserts the request slip through SQL Connect
    ('permintaan_aksi', 'bebas_tambah', NULL)
  ) AS d(tabel, kebijakan, kolom)
$$;

-- The guard (2.5).
-- [Builder decision] Order of the checks: DELETE, then the append-only UPDATE refusal, then the
-- routine check. The 2.5 sketch checks pos.rutin before the UPDATE refusal, so an UPDATE of an
-- append-only row outside a routine would answer TULIS_LANGSUNG_DITOLAK; 2.2 says the append-only rule
-- "does not depend on" pos.rutin and that UPDATE is "refused HANYA_TAMBAH". With this order an
-- append-only UPDATE answers HANYA_TAMBAH for every caller, inside or outside a routine. Every write the
-- 2.5 sketch refuses is still refused; only the code of that one case differs.
-- SET search_path = public, pg_temp on the guard and on every _cek_<t>() (0040): unqualified names never
-- resolve to a session's temporary objects (pg_temp is otherwise searched first for relations). _penjaga
-- reads no table today; the setting keeps it so if it ever does. periksa_aturan (0990) checks the setting.
CREATE OR REPLACE FUNCTION _penjaga() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_kebijakan text   := TG_ARGV[0];                                  -- 'tambah' | 'bebas_tambah' | 'ubah'
  v_boleh     text[] := CASE WHEN TG_NARGS > 1 AND TG_ARGV[1] <> '' THEN string_to_array(TG_ARGV[1], ',') ELSE '{}'::text[] END;
  v_kolom     text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'HAPUS_DITOLAK: %', TG_TABLE_NAME USING ERRCODE = 'PT422';
  END IF;
  IF TG_OP = 'UPDATE' AND v_kebijakan IN ('tambah', 'bebas_tambah') THEN
    RAISE EXCEPTION 'HANYA_TAMBAH: %', TG_TABLE_NAME USING ERRCODE = 'PT422';
  END IF;
  IF v_kebijakan <> 'bebas_tambah' AND coalesce(current_setting('pos.rutin', true), '') = '' THEN
    RAISE EXCEPTION 'TULIS_LANGSUNG_DITOLAK: %', TG_TABLE_NAME USING ERRCODE = 'PT422';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    FOR v_kolom IN
      SELECT n.key FROM jsonb_each(to_jsonb(NEW)) AS n
       WHERE n.value IS DISTINCT FROM (to_jsonb(OLD) -> n.key)
       ORDER BY n.key
    LOOP
      IF NOT (v_kolom = ANY (v_boleh)) THEN
        RAISE EXCEPTION 'KOLOM_TIDAK_BOLEH_DIUBAH: %.%', TG_TABLE_NAME, v_kolom USING ERRCODE = 'PT422';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION _tanpa_truncate() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE_DITOLAK: %', TG_TABLE_NAME USING ERRCODE = 'PT422';
END $$;

-- Attach both triggers to every table of the list. A table that does not exist stops the run: the
-- managed tables must be created by SQL Connect (emulator start, or dataconnect:sql:migrate) first.
DO $$
DECLARE d record;
BEGIN
  FOR d IN SELECT * FROM _daftar_penjaga() LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', d.tabel || '_penjaga', d.tabel);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION _penjaga(%L, %L)',
                   d.tabel || '_penjaga', d.tabel, d.kebijakan, coalesce(d.kolom, ''));
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', d.tabel || '_tanpa_truncate', d.tabel);
    EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION _tanpa_truncate()',
                   d.tabel || '_tanpa_truncate', d.tabel);
  END LOOP;
END $$;
