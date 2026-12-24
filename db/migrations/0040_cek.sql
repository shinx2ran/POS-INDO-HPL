-- 0040_cek.sql: the row rules (spec 2.1 rules 2 and 8, the field comments and _cek_ notes of 2.3).
-- One function _cek_<tabel>() and one trigger <tabel>_cek (BEFORE INSERT OR UPDATE, FOR EACH ROW) per
-- managed table: 59 of the 61 tables (rahasia_pengguna and [rev 3.56] kunci_urut have their own CHECK, 2.3.5 and 2.3.57; [rev 3.45] the four of 8.6 included; [rev 3.48] cek_faktur_masukan; [rev 3.49] pindah_uang; [rev 3.50] the three PO tables; [rev 3.51] the three payroll tables; [rev 3.52] proyek; [rev 3.53] bayar_komisi). A failure raises
-- SQLSTATE PT422 with the message ATURAN:<tabel>:<aturan>; inside a routine that is a bug signal,
-- reported as ATURAN_DILANGGAR (_kode_dari_sqlstate). Routines validate first and refuse with their
-- own Appendix A codes; these triggers are the backstop.
--
-- Conventions of this file:
--  * Triggers fire in name order, so <t>_cek runs before <t>_penjaga (2.5). On an append-only table an
--    UPDATE is returned at once: the guard then refuses it with HANYA_TAMBAH, whatever the row.
--  * A body calls no owner-only function, only bagi_bulat and tanggal_wib (on the writer allowlist,
--    4.1) and built-ins: a trigger body runs with the rights of whoever writes, and a direct write by
--    the writer role must be refused by the guard, not by a missing EXECUTE right. _nama_kunci is
--    therefore inlined (same expression as 0010_dasar.sql; db/tests/cek.test.ts checks the inlined text
--    against _nama_kunci's body and runs tricky names through both rules).
--  * Every _cek_<t>() runs with search_path = public, pg_temp (set by the DO block at the end), so a
--    session's temporary table named like one of ours cannot stand in for it; periksa_aturan checks it.
--  * Money is whole rupiah, 0 <= x <= 9 000 000 000 000 unless the column is signed (2.1 rule 6).
--  * A rule that needs other rows reads them as they are at the moment of the write (the action's
--    own earlier writes included). Sums over child rows written later (nota totals over its lines,
--    pembagian_ongkir.pembulatan_nilai over its lines, over-allocation of a bill) are checked by the
--    routines under the store lock and by the tests, not here (2.3.38).
--  * [Builder decision] Rules beyond the ones 2.3 spells out are only the field-comment formats, ranges
--    and coded-value lists, "same store" (and, for stock rows, "same item") consistency between a row
--    and the rows it points to (the one-store rule of the header's hard rules), and the posting date
--    tanggal = tanggal_wib(waktu) on every dated ledger (section 9: rows are dated ctx.tanggal, the WIB
--    date of ctx.waktu; a paper nota's own date is the one exception, on nota.tanggal only). Nothing
--    here decides a business question the routines decide (roles, limits, approvals, stock levels).
--  * [rev 3.4, decisions 141 and 151] The quantity rule of 2.1 rule 7 is a row rule on the three tables
--    whose row IS an entered quantity, in the unit entered with that unit's isi: baris_nota (5.3 step 8),
--    baris_pembelian (4.6 step 9) and baris_hitung (4.9 step 3). qty_bulat: an item without
--    barang.qty_pecahan_boleh (read at the moment of the INSERT) takes a whole qty and a whole
--    qty_dasar = qty * isi; qty_pecahan: at most one decimal of the unit entered; rule 7.3 (qty_dasar exact
--    to 3 decimals) is the existing qty_dasar identity. Not on mutasi_stok, lapisan_stok or hasil_opname:
--    their rows are base-unit pieces (FIFO splits, reversals, count differences) of quantities entered
--    earlier, possibly while the switch was on; switching it off "does not touch past rows" (2.3.7), so a
--    later reversal or split of a fractional row must still save. sesuaikan_stok and the opening load
--    (muat_saldo_awal, BARIS_TIDAK_VALID, decision 152) check the entered quantity in the routine.
-- Re-runnable: CREATE OR REPLACE FUNCTION; DROP TRIGGER IF EXISTS + CREATE TRIGGER (at the end).

-- 2.3.1 toko (mutable)
CREATE OR REPLACE FUNCTION _cek_toko() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kode !~ '^[A-Z0-9]{2,10}$' THEN RAISE EXCEPTION 'ATURAN:toko:kode' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nama) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'ATURAN:toko:nama' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nama_nota) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'ATURAN:toko:nama_nota' USING ERRCODE = 'PT422'; END IF;
  IF NEW.npwp IS NOT NULL AND NEW.npwp !~ '^[0-9]{16}$' THEN RAISE EXCEPTION 'ATURAN:toko:npwp' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.alamat) > 250 THEN RAISE EXCEPTION 'ATURAN:toko:alamat' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.telepon) > 40 THEN RAISE EXCEPTION 'ATURAN:toko:telepon' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.rekening_bank) > 200 THEN RAISE EXCEPTION 'ATURAN:toko:rekening_bank' USING ERRCODE = 'PT422'; END IF;
  -- rev 3.13 (2.3.1): the printed brand is one line of at most 30; the nota message at most 300 in at most 5 lines
  -- (lines joined by a bare line feed, as simpan_toko stores them)
  IF char_length(NEW.merek_cetak) > 30 OR NEW.merek_cetak ~ '[\r\n]' THEN RAISE EXCEPTION 'ATURAN:toko:merek_cetak' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.pesan_nota) > 300 OR NEW.pesan_nota ~ '\r' OR cardinality(string_to_array(NEW.pesan_nota, E'\n')) > 5 THEN
    RAISE EXCEPTION 'ATURAN:toko:pesan_nota' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.awalan_nota !~ '^[A-Z0-9]{2,5}$' THEN RAISE EXCEPTION 'ATURAN:toko:awalan_nota' USING ERRCODE = 'PT422'; END IF;
  IF NEW.modal_awal_default NOT BETWEEN 0 AND 100000000 THEN RAISE EXCEPTION 'ATURAN:toko:modal_awal_default' USING ERRCODE = 'PT422'; END IF;
  IF NEW.batas_persetujuan_senior NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:toko:batas_persetujuan_senior' USING ERRCODE = 'PT422'; END IF;
  IF NEW.batas_kas_keluar_bebas NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:toko:batas_kas_keluar_bebas' USING ERRCODE = 'PT422'; END IF;
  IF NEW.batas_diskon_bebas NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:toko:batas_diskon_bebas' USING ERRCODE = 'PT422'; END IF;
  -- rev 3.4 (2.3.1): the free discount as a percentage of the goods subtotal, and the one-tap delivery fee
  IF NEW.batas_diskon_bebas_persen NOT BETWEEN 0 AND 100 THEN RAISE EXCEPTION 'ATURAN:toko:batas_diskon_bebas_persen' USING ERRCODE = 'PT422'; END IF;
  IF NEW.batas_ongkir_bebas NOT BETWEEN 0 AND 100000000 THEN RAISE EXCEPTION 'ATURAN:toko:batas_ongkir_bebas' USING ERRCODE = 'PT422'; END IF;
  IF NEW.ongkir_cepat NOT BETWEEN 0 AND 100000000 THEN RAISE EXCEPTION 'ATURAN:toko:ongkir_cepat' USING ERRCODE = 'PT422'; END IF;
  IF NEW.stok_minus NOT IN ('peringatan', 'blokir') THEN RAISE EXCEPTION 'ATURAN:toko:stok_minus' USING ERRCODE = 'PT422'; END IF;
  IF NEW.salinan_cetak NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'ATURAN:toko:salinan_cetak' USING ERRCODE = 'PT422'; END IF;
  IF NEW.kunci_layar_menit NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'ATURAN:toko:kunci_layar_menit' USING ERRCODE = 'PT422'; END IF;
  IF TG_OP = 'UPDATE' THEN
    -- awalan_nota may change only while the store has no nota
    IF NEW.awalan_nota IS DISTINCT FROM OLD.awalan_nota AND EXISTS (SELECT 1 FROM nota n WHERE n.toko_id = NEW.id) THEN
      RAISE EXCEPTION 'ATURAN:toko:awalan_terkunci' USING ERRCODE = 'PT422';
    END IF;
    -- mulai_jual unchanged if any nota exists with tanggal < NEW.mulai_jual
    IF NEW.mulai_jual IS DISTINCT FROM OLD.mulai_jual
       AND EXISTS (SELECT 1 FROM nota n WHERE n.toko_id = NEW.id AND n.tanggal < NEW.mulai_jual) THEN
      RAISE EXCEPTION 'ATURAN:toko:mulai_jual_terkunci' USING ERRCODE = 'PT422';
    END IF;
    -- [rev 3.45] 8.6 (1): ... nor if any money row (any jenis, any tempat) is dated before NEW.mulai_jual
    IF NEW.mulai_jual IS DISTINCT FROM OLD.mulai_jual
       AND EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.toko_id = NEW.id AND u.tanggal < NEW.mulai_jual) THEN
      RAISE EXCEPTION 'ATURAN:toko:mulai_jual_terkunci' USING ERRCODE = 'PT422';
    END IF;
    -- [rev 3.45] ... nor once the store has an asset, a loan, an opening position or an owner money row of 8.6
    -- (the day splits opening assets and loans from bought or received ones)
    IF NEW.mulai_jual IS DISTINCT FROM OLD.mulai_jual
       AND (EXISTS (SELECT 1 FROM aset_tetap a WHERE a.toko_id = NEW.id)
            OR EXISTS (SELECT 1 FROM pinjaman p WHERE p.toko_id = NEW.id)
            OR EXISTS (SELECT 1 FROM saldo_awal_neraca s WHERE s.toko_id = NEW.id)
            OR EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.toko_id = NEW.id AND u.jenis IN ('setoran_modal', 'terima_pinjaman',
                         'bayar_pinjaman', 'beli_aset', 'jual_aset', 'setor_pajak'))) THEN
      RAISE EXCEPTION 'ATURAN:toko:mulai_jual_terkunci' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- 2.3.2 pengaturan_pajak (append-only)
-- harga_termasuk_ppn: "Phase 1 accepts only true" is the routine's refusal
-- (PENGATURAN_PAJAK_TIDAK_DIDUKUNG), not a row rule, so a later phase needs no trigger change.
CREATE OR REPLACE FUNCTION _cek_pengaturan_pajak() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.tarif_ppn_bp NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:tarif_ppn_bp' USING ERRCODE = 'PT422'; END IF;
  IF NEW.dpp_pembilang NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:dpp_pembilang' USING ERRCODE = 'PT422'; END IF;
  IF NEW.dpp_penyebut NOT BETWEEN 1 AND 1000 OR NEW.dpp_penyebut < NEW.dpp_pembilang THEN
    RAISE EXCEPTION 'ATURAN:pengaturan_pajak:dpp_penyebut' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.aturan_pembulatan NOT IN ('urutan_coretax', 'urutan_brief') THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:aturan_pembulatan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.dasar_ppn_faktur NOT IN ('per_baris', 'total') THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:dasar_ppn_faktur' USING ERRCODE = 'PT422'; END IF;
  IF NEW.dasar_ppn_eceran NOT IN ('per_baris', 'total') THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:dasar_ppn_eceran' USING ERRCODE = 'PT422'; END IF;
  IF NEW.komisi_dasar_persen NOT BETWEEN 0 AND 100 THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:komisi_dasar_persen' USING ERRCODE = 'PT422'; END IF;
  IF NEW.komisi_tarif_bp NOT BETWEEN 0 AND 10000 THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:komisi_tarif_bp' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.komisi_kode_objek) > 20 THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:komisi_kode_objek' USING ERRCODE = 'PT422'; END IF;
  IF NEW.kode_transaksi_default !~ '^[0-9]{2}$' THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:kode_transaksi_default' USING ERRCODE = 'PT422'; END IF;
  IF NEW.berlaku_surut THEN
    -- an approved back-dated row (3.1): the 'pajak_surut' approval and the reason (kept in catatan)
    IF NEW.persetujuan_id IS NULL THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:surut_persetujuan' USING ERRCODE = 'PT422'; END IF;
    IF coalesce(btrim(NEW.catatan), '') = '' THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:surut_alasan' USING ERRCODE = 'PT422'; END IF;
  ELSE
    IF NEW.persetujuan_id IS NOT NULL THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:persetujuan_tanpa_surut' USING ERRCODE = 'PT422'; END IF;
    -- berlaku_mulai >= tanggal_wib(ctx.waktu); dibuat_pada is ctx.waktu
    IF NEW.berlaku_mulai < tanggal_wib(NEW.dibuat_pada) THEN RAISE EXCEPTION 'ATURAN:pengaturan_pajak:berlaku_lampau' USING ERRCODE = 'PT422'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- 2.3.3 pengguna (mutable)
CREATE OR REPLACE FUNCTION _cek_pengguna() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF char_length(NEW.uid) NOT BETWEEN 1 AND 128 THEN RAISE EXCEPTION 'ATURAN:pengguna:uid' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nama) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'ATURAN:pengguna:nama' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.4 keanggotaan_toko (mutable)
CREATE OR REPLACE FUNCTION _cek_keanggotaan_toko() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.peran NOT IN ('pemilik', 'kasir_senior', 'kasir', 'konsultan', 'admin') THEN  -- [rev 3.47] admin (decision 328)
    RAISE EXCEPTION 'ATURAN:keanggotaan_toko:peran' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.6 penghitung_nota (mutable counter)
CREATE OR REPLACE FUNCTION _cek_penghitung_nota() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.nomor_terakhir <> 1 THEN RAISE EXCEPTION 'ATURAN:penghitung_nota:nomor_awal' USING ERRCODE = 'PT422'; END IF;
  IF TG_OP = 'UPDATE' AND NEW.nomor_terakhir IS DISTINCT FROM OLD.nomor_terakhir + 1 THEN
    RAISE EXCEPTION 'ATURAN:penghitung_nota:nomor_berikut' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.7 barang (mutable). qty_pecahan_boleh (rev 3.4, decision 141) has no rule of its own here (a NOT NULL
-- boolean); it is read by the quantity rule (2.1 rule 7) of the entered lines: _cek_baris_nota,
-- _cek_baris_pembelian, _cek_baris_hitung. Switching it off does not touch past rows.
-- [rev 3.28] kembaran_id (decision 300): the twin is (a) not the item itself, (b) an item of another store, (c) with
-- the same satuan_dasar and qty_pecahan_boleh, and (d) no chain: the twin names no twin of its own and no item names
-- this one. (c) holds from both sides while linked, so neither item of a pair may change either column. One twin
-- per item is barang_kembaran_uidx. The routines refuse first (_cari_kembaran, KEMBARAN_TIDAK_VALID).
CREATE OR REPLACE FUNCTION _cek_barang() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_k barang;
BEGIN
  IF NEW.kode !~ '^\S{1,20}$' THEN RAISE EXCEPTION 'ATURAN:barang:kode' USING ERRCODE = 'PT422'; END IF;
  IF NEW.kode_kunci IS DISTINCT FROM lower(NEW.kode) THEN RAISE EXCEPTION 'ATURAN:barang:kode_kunci' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nama) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'ATURAN:barang:nama' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.kategori) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'ATURAN:barang:kategori' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.merek) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'ATURAN:barang:merek' USING ERRCODE = 'PT422'; END IF;   -- NULL = no brand [rev 3.19]
  IF char_length(NEW.satuan_dasar) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'ATURAN:barang:satuan_dasar' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tebal_mm NOT BETWEEN 0 AND 200 THEN RAISE EXCEPTION 'ATURAN:barang:tebal_mm' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.ukuran_lembar) > 40 THEN RAISE EXCEPTION 'ATURAN:barang:ukuran_lembar' USING ERRCODE = 'PT422'; END IF;
  IF NEW.volume_m3 <= 0 OR NEW.volume_m3 >= 10 THEN RAISE EXCEPTION 'ATURAN:barang:volume_m3' USING ERRCODE = 'PT422'; END IF;
  IF NEW.stok_minimum < 0 OR NEW.stok_minimum <> trunc(NEW.stok_minimum) THEN RAISE EXCEPTION 'ATURAN:barang:stok_minimum' USING ERRCODE = 'PT422'; END IF;
  IF NEW.supplier_utama_id IS NOT NULL AND NEW.supplier_utama_tertunda IS NOT NULL THEN
    RAISE EXCEPTION 'ATURAN:barang:supplier_utama_dua' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.supplier_utama_tertunda) > 100 THEN RAISE EXCEPTION 'ATURAN:barang:supplier_utama_tertunda' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.kode_barang_djp) > 20 THEN RAISE EXCEPTION 'ATURAN:barang:kode_barang_djp' USING ERRCODE = 'PT422'; END IF;
  -- satuan_dasar may change only while the item has no mutasi_stok (SATUAN_DASAR_TERKUNCI in the routine)
  IF TG_OP = 'UPDATE' AND NEW.satuan_dasar IS DISTINCT FROM OLD.satuan_dasar
     AND EXISTS (SELECT 1 FROM mutasi_stok m WHERE m.barang_id = NEW.id) THEN
    RAISE EXCEPTION 'ATURAN:barang:satuan_dasar_terkunci' USING ERRCODE = 'PT422';
  END IF;
  -- 2.3.9 "isi = 1 when satuan = barang.satuan_dasar" holds from this side too: a new base unit that
  -- is already a selling unit of the item must have isi 1 there
  IF TG_OP = 'UPDATE' AND NEW.satuan_dasar IS DISTINCT FROM OLD.satuan_dasar
     AND EXISTS (SELECT 1 FROM satuan_jual s WHERE s.barang_id = NEW.id AND s.satuan = NEW.satuan_dasar AND s.isi <> 1) THEN
    RAISE EXCEPTION 'ATURAN:barang:satuan_dasar_isi' USING ERRCODE = 'PT422';
  END IF;
  -- [rev 3.28] the twin, read as it is now (an unknown id is the foreign key's)
  IF NEW.kembaran_id IS NOT NULL THEN
    IF NEW.kembaran_id = NEW.id THEN RAISE EXCEPTION 'ATURAN:barang:kembaran_diri' USING ERRCODE = 'PT422'; END IF;
    SELECT * INTO v_k FROM barang WHERE id = NEW.kembaran_id;
    IF FOUND THEN
      IF v_k.toko_id = NEW.toko_id THEN RAISE EXCEPTION 'ATURAN:barang:kembaran_toko' USING ERRCODE = 'PT422'; END IF;
      IF (v_k.satuan_dasar, v_k.qty_pecahan_boleh) IS DISTINCT FROM (NEW.satuan_dasar, NEW.qty_pecahan_boleh) THEN
        RAISE EXCEPTION 'ATURAN:barang:kembaran_satuan' USING ERRCODE = 'PT422';
      END IF;
      IF v_k.kembaran_id IS NOT NULL THEN RAISE EXCEPTION 'ATURAN:barang:kembaran_berantai' USING ERRCODE = 'PT422'; END IF;
    END IF;
  END IF;
  -- [rev 3.28] the items that name this one as their twin (none can on an INSERT: the id is new)
  IF TG_OP = 'UPDATE' THEN
    IF NEW.kembaran_id IS NOT NULL AND EXISTS (SELECT 1 FROM barang x WHERE x.kembaran_id = NEW.id) THEN
      RAISE EXCEPTION 'ATURAN:barang:kembaran_berantai' USING ERRCODE = 'PT422';
    END IF;
    IF EXISTS (SELECT 1 FROM barang x WHERE x.kembaran_id = NEW.id
                 AND (x.satuan_dasar, x.qty_pecahan_boleh) IS DISTINCT FROM (NEW.satuan_dasar, NEW.qty_pecahan_boleh)) THEN
      RAISE EXCEPTION 'ATURAN:barang:kembaran_satuan' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- 2.3.8 barang_toqoo (mutable)
CREATE OR REPLACE FUNCTION _cek_barang_toqoo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF char_length(NEW.kode_toqoo) NOT BETWEEN 1 AND 100 OR btrim(NEW.kode_toqoo) = '' THEN
    RAISE EXCEPTION 'ATURAN:barang_toqoo:kode_toqoo' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.kode_kunci IS DISTINCT FROM lower(btrim(NEW.kode_toqoo)) THEN RAISE EXCEPTION 'ATURAN:barang_toqoo:kode_kunci' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nama_toqoo) > 100 THEN RAISE EXCEPTION 'ATURAN:barang_toqoo:nama_toqoo' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.9 satuan_jual (mutable)
CREATE OR REPLACE FUNCTION _cek_satuan_jual() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b record;
BEGIN
  SELECT toko_id, satuan_dasar INTO b FROM barang WHERE id = NEW.barang_id;
  IF NEW.toko_id IS DISTINCT FROM b.toko_id THEN RAISE EXCEPTION 'ATURAN:satuan_jual:toko_barang' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.satuan) NOT BETWEEN 1 AND 20 OR NEW.satuan <> lower(NEW.satuan) THEN
    RAISE EXCEPTION 'ATURAN:satuan_jual:satuan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.isi <= 0 THEN RAISE EXCEPTION 'ATURAN:satuan_jual:isi' USING ERRCODE = 'PT422'; END IF;
  IF NEW.satuan = b.satuan_dasar AND NEW.isi <> 1 THEN RAISE EXCEPTION 'ATURAN:satuan_jual:isi_satuan_dasar' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.kode_satuan_djp) > 20 THEN RAISE EXCEPTION 'ATURAN:satuan_jual:kode_satuan_djp' USING ERRCODE = 'PT422'; END IF;
  IF NEW.urutan < 1 THEN RAISE EXCEPTION 'ATURAN:satuan_jual:urutan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.10 harga (append-only)
CREATE OR REPLACE FUNCTION _cek_harga() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM satuan_jual s WHERE s.id = NEW.satuan_jual_id AND s.barang_id = NEW.barang_id) THEN
    RAISE EXCEPTION 'ATURAN:harga:barang_satuan' USING ERRCODE = 'PT422';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = NEW.barang_id AND b.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:harga:toko_barang' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.tingkat NOT IN ('standar', 'tukang', 'langganan') THEN RAISE EXCEPTION 'ATURAN:harga:tingkat' USING ERRCODE = 'PT422'; END IF;
  IF NEW.harga NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:harga:harga' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tingkat = 'standar' AND NEW.harga IS NULL THEN RAISE EXCEPTION 'ATURAN:harga:standar_wajib' USING ERRCODE = 'PT422'; END IF;
  IF NEW.sumber NOT IN ('layar', 'impor') THEN RAISE EXCEPTION 'ATURAN:harga:sumber' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.11 pelanggan (mutable). The built-in Umum row is made only by the seed (0900_isi_awal.sql).
CREATE OR REPLACE FUNCTION _cek_pelanggan() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_umum constant uuid := '00000000-0000-0000-0000-000000000001';
  v_id16 boolean;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.id = v_umum THEN RAISE EXCEPTION 'ATURAN:pelanggan:umum_tetap' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis = 'umum' AND NOT (TG_OP = 'INSERT' AND NEW.id = v_umum AND NEW.kode = 'UMUM'
                                 AND coalesce(current_setting('pos.rutin', true), '') = 'isi_awal') THEN
    RAISE EXCEPTION 'ATURAN:pelanggan:umum' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.kode !~ '^\S{1,20}$' THEN RAISE EXCEPTION 'ATURAN:pelanggan:kode' USING ERRCODE = 'PT422'; END IF;
  IF NEW.kode_kunci IS DISTINCT FROM lower(NEW.kode) THEN RAISE EXCEPTION 'ATURAN:pelanggan:kode_kunci' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nama) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'ATURAN:pelanggan:nama' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.telepon) > 40 THEN RAISE EXCEPTION 'ATURAN:pelanggan:telepon' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.alamat) > 250 THEN RAISE EXCEPTION 'ATURAN:pelanggan:alamat' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis NOT IN ('langganan', 'tukang', 'kontraktor', 'internal', 'umum') THEN RAISE EXCEPTION 'ATURAN:pelanggan:jenis' USING ERRCODE = 'PT422'; END IF;
  IF NEW.orang_badan NOT IN ('orang_pribadi', 'badan') THEN RAISE EXCEPTION 'ATURAN:pelanggan:orang_badan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis_identitas NOT IN ('npwp', 'nik', 'paspor', 'lainnya') THEN RAISE EXCEPTION 'ATURAN:pelanggan:jenis_identitas' USING ERRCODE = 'PT422'; END IF;
  IF NEW.nomor_identitas IS NOT NULL AND NEW.jenis_identitas IS NULL THEN RAISE EXCEPTION 'ATURAN:pelanggan:identitas_tanpa_jenis' USING ERRCODE = 'PT422'; END IF;
  IF NEW.nomor_identitas IS NOT NULL AND (
       (NEW.jenis_identitas IN ('npwp', 'nik') AND NEW.nomor_identitas !~ '^[0-9]{16}$')
       OR char_length(NEW.nomor_identitas) NOT BETWEEN 1 AND 40) THEN
    RAISE EXCEPTION 'ATURAN:pelanggan:nomor_identitas' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis_nota_biasa NOT IN ('eceran', 'faktur_pajak') THEN RAISE EXCEPTION 'ATURAN:pelanggan:jenis_nota_biasa' USING ERRCODE = 'PT422'; END IF;
  v_id16 := coalesce(NEW.jenis_identitas IN ('npwp', 'nik') AND NEW.nomor_identitas ~ '^[0-9]{16}$', false);
  IF NEW.jenis_nota_biasa = 'faktur_pajak' AND NOT (v_id16 AND coalesce(btrim(NEW.alamat), '') <> '') THEN
    RAISE EXCEPTION 'ATURAN:pelanggan:faktur_identitas' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.terima_komisi AND NOT v_id16 THEN RAISE EXCEPTION 'ATURAN:pelanggan:komisi_identitas' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan_kasir) > 200 THEN RAISE EXCEPTION 'ATURAN:pelanggan:catatan_kasir' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.12 syarat_pelanggan_toko (mutable)
CREATE OR REPLACE FUNCTION _cek_syarat_pelanggan_toko() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.pelanggan_id = '00000000-0000-0000-0000-000000000001' THEN RAISE EXCEPTION 'ATURAN:syarat_pelanggan_toko:umum' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tingkat_harga NOT IN ('standar', 'tukang', 'langganan') THEN RAISE EXCEPTION 'ATURAN:syarat_pelanggan_toko:tingkat_harga' USING ERRCODE = 'PT422'; END IF;
  IF NEW.limit_tempo NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:syarat_pelanggan_toko:limit_tempo' USING ERRCODE = 'PT422'; END IF;
  IF NEW.lama_tempo_hari NOT BETWEEN 1 AND 365 THEN RAISE EXCEPTION 'ATURAN:syarat_pelanggan_toko:lama_tempo_hari' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.13 piutang_awal (append-only)
CREATE OR REPLACE FUNCTION _cek_piutang_awal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.pelanggan_id = '00000000-0000-0000-0000-000000000001' THEN RAISE EXCEPTION 'ATURAN:piutang_awal:umum' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nomor_asal) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'ATURAN:piutang_awal:nomor_asal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jatuh_tempo < NEW.tanggal_asal THEN RAISE EXCEPTION 'ATURAN:piutang_awal:jatuh_tempo' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jumlah NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:piutang_awal:jumlah' USING ERRCODE = 'PT422'; END IF;
  -- catatan <= 250 (2.3.13 rev 3.3: the sheet's <= 200 plus the 'Belum dicek ...' prefix)
  IF char_length(NEW.catatan) > 250 THEN RAISE EXCEPTION 'ATURAN:piutang_awal:catatan' USING ERRCODE = 'PT422'; END IF;
  IF NOT EXISTS (SELECT 1 FROM batch_saldo_awal b WHERE b.id = NEW.batch_saldo_awal_id AND b.toko_id = NEW.toko_id AND b.jenis = 'piutang_awal') THEN
    RAISE EXCEPTION 'ATURAN:piutang_awal:batch' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.14 nota (append-only)
CREATE OR REPLACE FUNCTION _cek_nota() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.asal NOT IN ('kasir', 'pengganti', 'kertas') THEN RAISE EXCEPTION 'ATURAN:nota:asal' USING ERRCODE = 'PT422'; END IF;
  -- asal / nomor_urut / nomor_kertas / tanggal_dimasukkan / mengganti_nota_id consistency
  IF NEW.asal = 'kasir' AND NOT (coalesce(NEW.nomor_urut >= 1, false) AND NEW.nomor_kertas IS NULL AND NEW.tanggal_dimasukkan IS NULL
                                 AND NEW.mengganti_nota_id IS NULL) THEN
    RAISE EXCEPTION 'ATURAN:nota:asal_kasir' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.asal = 'pengganti' AND NOT (NEW.nomor_urut IS NULL AND NEW.nomor_kertas IS NULL AND NEW.tanggal_dimasukkan IS NULL
                                     AND NEW.mengganti_nota_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ATURAN:nota:asal_pengganti' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.asal = 'kertas' AND NOT (NEW.nomor_urut IS NULL AND coalesce(char_length(NEW.nomor_kertas) BETWEEN 1 AND 40, false)
                                  AND NEW.tanggal_dimasukkan IS NOT NULL AND NEW.mengganti_nota_id IS NULL) THEN
    RAISE EXCEPTION 'ATURAN:nota:asal_kertas' USING ERRCODE = 'PT422';
  END IF;
  -- tanggal = tanggal_wib(ctx.waktu); a paper nota keeps its paper date, entered on tanggal_dimasukkan
  IF NEW.asal <> 'kertas' AND NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN
    RAISE EXCEPTION 'ATURAN:nota:tanggal' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.asal = 'kertas' AND (NEW.tanggal_dimasukkan IS DISTINCT FROM tanggal_wib(NEW.waktu) OR NEW.tanggal > NEW.tanggal_dimasukkan) THEN
    RAISE EXCEPTION 'ATURAN:nota:tanggal_kertas' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.nomor) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'ATURAN:nota:nomor' USING ERRCODE = 'PT422'; END IF;
  IF NEW.sesi_kas_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sesi_kas s WHERE s.id = NEW.sesi_kas_id AND s.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:nota:sesi_toko' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.mengganti_nota_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM nota m WHERE m.id = NEW.mengganti_nota_id AND m.toko_id = NEW.toko_id AND m.id <> NEW.id) THEN
    RAISE EXCEPTION 'ATURAN:nota:mengganti' USING ERRCODE = 'PT422';
  END IF;
  IF coalesce(btrim(NEW.kasir_nama), '') = '' THEN RAISE EXCEPTION 'ATURAN:nota:kasir_nama' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis_nota NOT IN ('eceran', 'faktur_pajak') THEN RAISE EXCEPTION 'ATURAN:nota:jenis_nota' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis_nota = 'faktur_pajak' AND NOT NEW.pkp THEN RAISE EXCEPTION 'ATURAN:nota:faktur_non_pkp' USING ERRCODE = 'PT422'; END IF;
  IF NEW.kode_transaksi !~ '^[0-9]{2}$' THEN RAISE EXCEPTION 'ATURAN:nota:kode_transaksi' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tingkat_harga NOT IN ('standar', 'tukang', 'langganan') THEN RAISE EXCEPTION 'ATURAN:nota:tingkat_harga' USING ERRCODE = 'PT422'; END IF;
  -- the tax snapshot is the store's own settings row, copied
  SELECT toko_id, pkp, aturan_pembulatan, tarif_ppn_bp INTO p FROM pengaturan_pajak WHERE id = NEW.pengaturan_pajak_id;
  IF p.toko_id IS DISTINCT FROM NEW.toko_id THEN RAISE EXCEPTION 'ATURAN:nota:pengaturan_toko' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.pkp, NEW.aturan_pembulatan, NEW.tarif_ppn_bp) IS DISTINCT FROM (p.pkp, p.aturan_pembulatan, p.tarif_ppn_bp) THEN
    RAISE EXCEPTION 'ATURAN:nota:pengaturan_salinan' USING ERRCODE = 'PT422';
  END IF;
  -- money: total = subtotal - diskon + ongkir > 0; harga_jual + ppn + pembulatan = total
  IF NEW.subtotal NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:nota:subtotal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.diskon < 0 OR NEW.diskon > NEW.subtotal THEN RAISE EXCEPTION 'ATURAN:nota:diskon' USING ERRCODE = 'PT422'; END IF;
  IF NEW.ongkir NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:nota:ongkir' USING ERRCODE = 'PT422'; END IF;
  IF NEW.total <> NEW.subtotal - NEW.diskon + NEW.ongkir THEN RAISE EXCEPTION 'ATURAN:nota:total' USING ERRCODE = 'PT422'; END IF;
  IF NEW.total NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:nota:total_positif' USING ERRCODE = 'PT422'; END IF;
  IF NEW.harga_jual + NEW.ppn + NEW.pembulatan <> NEW.total THEN RAISE EXCEPTION 'ATURAN:nota:pajak' USING ERRCODE = 'PT422'; END IF;
  IF NEW.harga_jual < 0 OR NEW.dpp_nilai_lain < 0 OR NEW.ppn < 0 THEN RAISE EXCEPTION 'ATURAN:nota:pajak_negatif' USING ERRCODE = 'PT422'; END IF;
  IF NOT NEW.pkp AND NOT (NEW.harga_jual = NEW.total AND NEW.dpp_nilai_lain = 0 AND NEW.ppn = 0 AND NEW.pembulatan = 0) THEN
    RAISE EXCEPTION 'ATURAN:nota:non_pkp' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.komisi_penerima_id IS NULL) <> (NEW.komisi_jumlah IS NULL) THEN RAISE EXCEPTION 'ATURAN:nota:komisi_pasangan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.komisi_jumlah NOT BETWEEN 1 AND NEW.total THEN RAISE EXCEPTION 'ATURAN:nota:komisi_jumlah' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jatuh_tempo < NEW.tanggal THEN RAISE EXCEPTION 'ATURAN:nota:jatuh_tempo' USING ERRCODE = 'PT422'; END IF;
  IF coalesce(btrim(NEW.pembeli_nama), '') = '' OR NEW.pembeli_orang_badan NOT IN ('orang_pribadi', 'badan')
     OR NEW.pembeli_jenis_identitas NOT IN ('npwp', 'nik', 'paspor', 'lainnya') THEN
    RAISE EXCEPTION 'ATURAN:nota:pembeli' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:nota:catatan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.15 baris_nota (append-only)
CREATE OR REPLACE FUNCTION _cek_baris_nota() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM nota n WHERE n.id = NEW.nota_id AND n.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:baris_nota:toko_nota' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.no_baris < 1 THEN RAISE EXCEPTION 'ATURAN:baris_nota:no_baris' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis_baris NOT IN ('barang', 'ongkir') THEN RAISE EXCEPTION 'ATURAN:baris_nota:jenis_baris' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis_baris = 'barang' THEN
    IF NEW.barang_id IS NULL OR NEW.satuan_jual_id IS NULL OR NEW.isi IS NULL THEN
      RAISE EXCEPTION 'ATURAN:baris_nota:baris_barang' USING ERRCODE = 'PT422';
    END IF;
    -- every sale is recorded on the store that owns the item (BARANG_TOKO_LAIN)
    IF NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = NEW.barang_id AND b.toko_id = NEW.toko_id) THEN
      RAISE EXCEPTION 'ATURAN:baris_nota:barang_toko' USING ERRCODE = 'PT422';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM satuan_jual s WHERE s.id = NEW.satuan_jual_id AND s.barang_id = NEW.barang_id) THEN
      RAISE EXCEPTION 'ATURAN:baris_nota:satuan_barang' USING ERRCODE = 'PT422';
    END IF;
    IF NEW.sumber_harga NOT IN ('tingkat', 'standar_pengganti', 'manual') THEN RAISE EXCEPTION 'ATURAN:baris_nota:sumber_harga' USING ERRCODE = 'PT422'; END IF;
    IF NEW.isi <= 0 THEN RAISE EXCEPTION 'ATURAN:baris_nota:isi' USING ERRCODE = 'PT422'; END IF;
    IF NEW.qty_dasar <> NEW.qty * NEW.isi THEN RAISE EXCEPTION 'ATURAN:baris_nota:qty_dasar' USING ERRCODE = 'PT422'; END IF;
    -- the quantity rule (2.1 rule 7; 5.3 step 8 refuses first with QTY_HARUS_BULAT / QTY_PECAHAN_TIDAK_VALID)
    IF NOT (SELECT b.qty_pecahan_boleh FROM barang b WHERE b.id = NEW.barang_id)
       AND (NEW.qty <> trunc(NEW.qty) OR NEW.qty_dasar <> trunc(NEW.qty_dasar)) THEN
      RAISE EXCEPTION 'ATURAN:baris_nota:qty_bulat' USING ERRCODE = 'PT422';
    END IF;
    IF NEW.qty * 10 <> trunc(NEW.qty * 10) THEN RAISE EXCEPTION 'ATURAN:baris_nota:qty_pecahan' USING ERRCODE = 'PT422'; END IF;
  ELSE
    IF NOT (NEW.barang_id IS NULL AND NEW.satuan_jual_id IS NULL AND NEW.qty = 1 AND NEW.qty_dasar = 0
            AND NEW.diskon_bagian = 0 AND NEW.sumber_harga = 'ongkir') THEN
      RAISE EXCEPTION 'ATURAN:baris_nota:baris_ongkir' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  IF NEW.qty <= 0 THEN RAISE EXCEPTION 'ATURAN:baris_nota:qty' USING ERRCODE = 'PT422'; END IF;
  IF coalesce(btrim(NEW.nama_barang), '') = '' THEN RAISE EXCEPTION 'ATURAN:baris_nota:nama_barang' USING ERRCODE = 'PT422'; END IF;
  IF NEW.harga_satuan NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:baris_nota:harga_satuan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.bruto <> bagi_bulat(NEW.qty * 1000 * NEW.harga_satuan, 1000) THEN RAISE EXCEPTION 'ATURAN:baris_nota:bruto' USING ERRCODE = 'PT422'; END IF;
  IF NEW.diskon_bagian < 0 THEN RAISE EXCEPTION 'ATURAN:baris_nota:diskon_bagian' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jumlah <> NEW.bruto - NEW.diskon_bagian OR NEW.jumlah < 0 THEN RAISE EXCEPTION 'ATURAN:baris_nota:jumlah' USING ERRCODE = 'PT422'; END IF;
  IF NEW.harga_jual + NEW.ppn + NEW.pembulatan <> NEW.jumlah THEN RAISE EXCEPTION 'ATURAN:baris_nota:pajak' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tingkat_dipakai NOT IN ('standar', 'tukang', 'langganan') THEN RAISE EXCEPTION 'ATURAN:baris_nota:tingkat_dipakai' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.16 pembayaran (append-only)
CREATE OR REPLACE FUNCTION _cek_pembayaran() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_toko uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('pada_nota', 'pelunasan', 'pengembalian', 'pindahan') THEN RAISE EXCEPTION 'ATURAN:pembayaran:jenis' USING ERRCODE = 'PT422'; END IF;
  IF NEW.metode NOT IN ('tunai', 'transfer', 'tempo', 'pindahan') THEN RAISE EXCEPTION 'ATURAN:pembayaran:metode' USING ERRCODE = 'PT422'; END IF;
  IF NEW.metode = 'tempo' AND NEW.jenis <> 'pada_nota' THEN RAISE EXCEPTION 'ATURAN:pembayaran:tempo' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.metode = 'pindahan') <> (NEW.jenis = 'pindahan') THEN RAISE EXCEPTION 'ATURAN:pembayaran:pindahan_metode' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jumlah NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:pembayaran:jumlah' USING ERRCODE = 'PT422'; END IF;
  -- tanggal = ctx.tanggal, the day the money moved (5.3 step 20), also for a paper nota's payment
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:pembayaran:tanggal' USING ERRCODE = 'PT422'; END IF;
  -- exactly one of nota_id / piutang_awal_id; pada_nota, pengembalian and pindahan need nota_id, so a
  -- piutang_awal_id is only ever on a 'pelunasan' row
  IF (NEW.nota_id IS NULL) = (NEW.piutang_awal_id IS NULL) THEN RAISE EXCEPTION 'ATURAN:pembayaran:dokumen' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis IN ('pada_nota', 'pengembalian', 'pindahan') AND NEW.nota_id IS NULL THEN RAISE EXCEPTION 'ATURAN:pembayaran:dokumen_nota' USING ERRCODE = 'PT422'; END IF;
  IF NEW.nota_id IS NOT NULL THEN
    SELECT toko_id INTO v_toko FROM nota WHERE id = NEW.nota_id;
  ELSE
    SELECT toko_id INTO v_toko FROM piutang_awal WHERE id = NEW.piutang_awal_id;
  END IF;
  IF v_toko IS DISTINCT FROM NEW.toko_id THEN RAISE EXCEPTION 'ATURAN:pembayaran:toko_dokumen' USING ERRCODE = 'PT422'; END IF;
  -- sesi_kas_id whenever metode = 'tunai' (and only then)
  IF (NEW.metode = 'tunai') <> (NEW.sesi_kas_id IS NOT NULL) THEN RAISE EXCEPTION 'ATURAN:pembayaran:sesi_tunai' USING ERRCODE = 'PT422'; END IF;
  IF NEW.sesi_kas_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sesi_kas s WHERE s.id = NEW.sesi_kas_id AND s.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:pembayaran:sesi_toko' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.metode <> 'tunai' AND (NEW.uang_diterima IS NOT NULL OR NEW.kembalian IS NOT NULL) THEN
    RAISE EXCEPTION 'ATURAN:pembayaran:uang_tunai' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.uang_diterima IS NULL AND NEW.kembalian IS NOT NULL)
     OR (NEW.uang_diterima IS NOT NULL AND NOT (NEW.uang_diterima BETWEEN NEW.jumlah AND 9000000000000
                                                AND NEW.kembalian IS NOT DISTINCT FROM NEW.uang_diterima - NEW.jumlah)) THEN
    RAISE EXCEPTION 'ATURAN:pembayaran:kembalian' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.referensi) > 100 THEN RAISE EXCEPTION 'ATURAN:pembayaran:referensi' USING ERRCODE = 'PT422'; END IF;
  IF NEW.nota_asal_id IS NOT NULL AND NEW.jenis <> 'pindahan' THEN RAISE EXCEPTION 'ATURAN:pembayaran:nota_asal' USING ERRCODE = 'PT422'; END IF;
  -- pindahan: money already paid on the replaced nota, carried to its replacement; moves no money
  IF NEW.jenis = 'pindahan' AND NOT (NEW.nota_asal_id IS NOT NULL AND NEW.referensi IS NULL
       AND EXISTS (SELECT 1 FROM nota n WHERE n.id = NEW.nota_id AND n.mengganti_nota_id = NEW.nota_asal_id)) THEN
    RAISE EXCEPTION 'ATURAN:pembayaran:pindahan' USING ERRCODE = 'PT422';
  END IF;
  IF coalesce(btrim(NEW.kasir_nama), '') = '' THEN RAISE EXCEPTION 'ATURAN:pembayaran:kasir_nama' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.17 kejadian_nota (append-only)
CREATE OR REPLACE FUNCTION _cek_kejadian_nota() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('diganti', 'dibatalkan', 'coretax', 'tugas_coretax') THEN RAISE EXCEPTION 'ATURAN:kejadian_nota:jenis' USING ERRCODE = 'PT422'; END IF;
  IF NOT EXISTS (SELECT 1 FROM nota n WHERE n.id = NEW.nota_id AND n.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_nota:toko_nota' USING ERRCODE = 'PT422';
  END IF;
  -- nota_akhir = nota_id for diganti/dibatalkan, NULL otherwise: a nota ends at most once (unique index)
  IF NEW.nota_akhir IS DISTINCT FROM (CASE WHEN NEW.jenis IN ('diganti', 'dibatalkan') THEN NEW.nota_id END) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_nota:nota_akhir' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.jenis = 'diganti') <> (NEW.nota_pengganti_id IS NOT NULL)
     OR (NEW.nota_pengganti_id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM nota g WHERE g.id = NEW.nota_pengganti_id AND g.mengganti_nota_id = NEW.nota_id AND g.toko_id = NEW.toko_id)) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_nota:nota_pengganti' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.jenis IN ('diganti', 'dibatalkan') AND coalesce(btrim(NEW.alasan), '') = '') OR char_length(NEW.alasan) > 200 THEN
    RAISE EXCEPTION 'ATURAN:kejadian_nota:alasan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'coretax' AND NOT coalesce(char_length(NEW.coretax_nomor) BETWEEN 1 AND 40 AND NEW.coretax_tanggal IS NOT NULL
                                            AND char_length(NEW.coretax_status) BETWEEN 1 AND 40, false) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_nota:coretax' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'tugas_coretax' AND NOT (coalesce(NEW.coretax_status IN ('perlu_pengganti', 'perlu_pembatalan'), false)
                                         AND NEW.coretax_nomor IS NULL AND NEW.coretax_tanggal IS NULL) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_nota:tugas_coretax' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis IN ('diganti', 'dibatalkan')
     AND (NEW.coretax_nomor IS NOT NULL OR NEW.coretax_tanggal IS NOT NULL OR NEW.coretax_status IS NOT NULL) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_nota:coretax_kolom' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:kejadian_nota:tanggal' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.18 nota_ditahan (mutable: status once)
CREATE OR REPLACE FUNCTION _cek_nota_ditahan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status <> 'ditahan' THEN RAISE EXCEPTION 'ATURAN:nota_ditahan:sudah_selesai' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nama_tahan) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'ATURAN:nota_ditahan:nama_tahan' USING ERRCODE = 'PT422'; END IF;
  IF jsonb_typeof(NEW.muatan) <> 'object' THEN RAISE EXCEPTION 'ATURAN:nota_ditahan:muatan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.status NOT IN ('ditahan', 'dilanjutkan', 'dibuang') THEN RAISE EXCEPTION 'ATURAN:nota_ditahan:status' USING ERRCODE = 'PT422'; END IF;
  IF TG_OP = 'INSERT' AND NEW.status <> 'ditahan' THEN RAISE EXCEPTION 'ATURAN:nota_ditahan:status_awal' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.status = 'ditahan') <> (NEW.selesai_pada IS NULL) OR (NEW.selesai_pada IS NULL) <> (NEW.selesai_oleh IS NULL) THEN
    RAISE EXCEPTION 'ATURAN:nota_ditahan:selesai' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.19 lapisan_stok (mutable: qty_sisa, biaya_tambahan)
CREATE OR REPLACE FUNCTION _cek_lapisan_stok() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = NEW.barang_id AND b.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:lapisan_stok:toko_barang' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.qty_masuk <= 0 THEN RAISE EXCEPTION 'ATURAN:lapisan_stok:qty_masuk' USING ERRCODE = 'PT422'; END IF;
  IF NEW.qty_sisa < 0 OR NEW.qty_sisa > NEW.qty_masuk THEN RAISE EXCEPTION 'ATURAN:lapisan_stok:qty_sisa' USING ERRCODE = 'PT422'; END IF;
  IF TG_OP = 'INSERT' AND NEW.qty_sisa <> NEW.qty_masuk THEN RAISE EXCEPTION 'ATURAN:lapisan_stok:qty_sisa_awal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.biaya_satuan NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:lapisan_stok:biaya_satuan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.biaya_tambahan NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:lapisan_stok:biaya_tambahan' USING ERRCODE = 'PT422'; END IF;
  IF TG_OP = 'INSERT' AND NEW.biaya_tambahan <> 0 THEN RAISE EXCEPTION 'ATURAN:lapisan_stok:biaya_tambahan_awal' USING ERRCODE = 'PT422'; END IF;
  -- 'retur_jual' is reserved for Phase 2 and not accepted yet
  IF NEW.sumber NOT IN ('saldo_awal', 'penyesuaian', 'pembelian', 'opname') THEN RAISE EXCEPTION 'ATURAN:lapisan_stok:sumber' USING ERRCODE = 'PT422'; END IF;
  IF NEW.batch_saldo_awal_id IS NOT NULL AND NOT (NEW.sumber = 'saldo_awal' AND EXISTS (
       SELECT 1 FROM batch_saldo_awal b WHERE b.id = NEW.batch_saldo_awal_id AND b.toko_id = NEW.toko_id AND b.jenis = 'stok')) THEN
    RAISE EXCEPTION 'ATURAN:lapisan_stok:batch' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.20 mutasi_stok (append-only)
CREATE OR REPLACE FUNCTION _cek_mutasi_stok() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  -- reserved for Phase 2 and not accepted yet: 'retur_jual', 'retur_beli'
  IF NEW.jenis NOT IN ('penjualan', 'koreksi', 'pembatalan', 'saldo_awal', 'penyesuaian',
                       'pembelian', 'balik_pembelian', 'opname', 'pindah_lapisan') THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:jenis' USING ERRCODE = 'PT422';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = NEW.barang_id AND b.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:toko_barang' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.qty = 0 THEN RAISE EXCEPTION 'ATURAN:mutasi_stok:qty' USING ERRCODE = 'PT422'; END IF;
  -- posting date = ctx.tanggal (_ambil_stok_fifo, _buat_lapisan: every movement is dated the day it is made)
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:mutasi_stok:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.biaya_satuan NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:mutasi_stok:biaya_satuan' USING ERRCODE = 'PT422'; END IF;
  -- nilai = sign(qty) * bagi_bulat(|qty|*1000 * biaya_satuan, 1000)
  IF NEW.nilai <> sign(NEW.qty) * bagi_bulat(abs(NEW.qty) * 1000 * NEW.biaya_satuan, 1000) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:nilai' USING ERRCODE = 'PT422';
  END IF;
  -- an open movement (below zero) has no layer; every other movement has one, of the same item
  IF NEW.terbuka <> (NEW.lapisan_stok_id IS NULL) THEN RAISE EXCEPTION 'ATURAN:mutasi_stok:lapisan_terbuka' USING ERRCODE = 'PT422'; END IF;
  IF NEW.lapisan_stok_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM lapisan_stok l WHERE l.id = NEW.lapisan_stok_id AND l.barang_id = NEW.barang_id) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:lapisan_barang' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.biaya_sementara AND NOT NEW.terbuka THEN RAISE EXCEPTION 'ATURAN:mutasi_stok:biaya_sementara' USING ERRCODE = 'PT422'; END IF;
  IF NEW.retur_toqoo AND NEW.jenis <> 'penyesuaian' THEN RAISE EXCEPTION 'ATURAN:mutasi_stok:retur_toqoo' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis = 'penjualan' AND NOT (NEW.qty < 0 AND NEW.nota_id IS NOT NULL AND NEW.baris_nota_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:penjualan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'saldo_awal' AND NOT (NEW.qty > 0 AND NEW.batch_saldo_awal_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:saldo_awal' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'pembelian' AND NOT (NEW.qty > 0 AND NEW.baris_pembelian_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:pembelian' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'balik_pembelian' AND NOT (NEW.qty < 0 AND NEW.baris_pembelian_id IS NOT NULL) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:balik_pembelian' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'opname' AND NEW.hasil_opname_id IS NULL THEN RAISE EXCEPTION 'ATURAN:mutasi_stok:opname' USING ERRCODE = 'PT422'; END IF;
  -- pindah_lapisan (4.6 step 5b): both rows of the pair carry the reversed purchase line
  IF NEW.jenis = 'pindah_lapisan' AND NEW.baris_pembelian_id IS NULL THEN RAISE EXCEPTION 'ATURAN:mutasi_stok:pindah_lapisan' USING ERRCODE = 'PT422'; END IF;
  -- the rows a movement points to are of its store and its item (an open pindah_lapisan movement carries
  -- the hasil_opname_id of the count movement it moved, so that reference is not tied to jenis 'opname')
  IF NEW.hasil_opname_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM hasil_opname h WHERE h.id = NEW.hasil_opname_id AND h.toko_id = NEW.toko_id AND h.barang_id = NEW.barang_id) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:hasil_opname' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.baris_pembelian_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM baris_pembelian bp WHERE bp.id = NEW.baris_pembelian_id AND bp.toko_id = NEW.toko_id AND bp.barang_id = NEW.barang_id) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:baris_pembelian' USING ERRCODE = 'PT422';
  END IF;
  -- an opening-stock movement and its batch: the store's 'stok' batch, on jenis 'saldo_awal' only (as lapisan_stok)
  IF NEW.batch_saldo_awal_id IS NOT NULL AND NOT (NEW.jenis = 'saldo_awal' AND EXISTS (
       SELECT 1 FROM batch_saldo_awal b WHERE b.id = NEW.batch_saldo_awal_id AND b.toko_id = NEW.toko_id AND b.jenis = 'stok')) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:batch' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.nota_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM nota n WHERE n.id = NEW.nota_id AND n.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:toko_nota' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.baris_nota_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM baris_nota bn WHERE bn.id = NEW.baris_nota_id AND bn.nota_id = NEW.nota_id AND bn.barang_id = NEW.barang_id) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:baris_nota' USING ERRCODE = 'PT422';
  END IF;
  -- membalik_mutasi_id: the movement this one reverses (once, unique index): same item, opposite sign
  IF NEW.membalik_mutasi_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM mutasi_stok m WHERE m.id = NEW.membalik_mutasi_id AND m.id <> NEW.id
          AND m.barang_id = NEW.barang_id AND sign(m.qty) = -sign(NEW.qty)) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_stok:membalik' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.alasan) > 200 THEN RAISE EXCEPTION 'ATURAN:mutasi_stok:alasan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.21 sesi_kas (mutable: closing fields once)
CREATE OR REPLACE FUNCTION _cek_sesi_kas() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.ditutup_pada IS NOT NULL THEN RAISE EXCEPTION 'ATURAN:sesi_kas:sudah_ditutup' USING ERRCODE = 'PT422'; END IF;
  IF NEW.modal_awal NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:sesi_kas:modal_awal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.dibuka_pada) THEN RAISE EXCEPTION 'ATURAN:sesi_kas:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.batch_saldo_awal_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM batch_saldo_awal b WHERE b.id = NEW.batch_saldo_awal_id AND b.toko_id = NEW.toko_id AND b.jenis = 'modal_awal') THEN
    RAISE EXCEPTION 'ATURAN:sesi_kas:batch' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.ditutup_pada IS NULL THEN
    -- open: toko_terbuka = toko_id (one open drawer per store, unique index); no closing field set, tutup_otomatis false
    IF NOT (NEW.toko_terbuka IS NOT DISTINCT FROM NEW.toko_id AND NEW.ditutup_oleh IS NULL AND NEW.uang_seharusnya IS NULL
            AND NEW.uang_dihitung IS NULL AND NEW.selisih IS NULL AND NEW.catatan_tutup IS NULL
            AND NEW.tutup_otomatis IS FALSE) THEN
      RAISE EXCEPTION 'ATURAN:sesi_kas:terbuka' USING ERRCODE = 'PT422';
    END IF;
  ELSE
    -- closed: toko_terbuka NULL; uang_seharusnya set. Counted (tutup_sesi_kas): uang_dihitung set and
    -- selisih = uang_dihitung - uang_seharusnya. [rev 3.38] (decision 310) Not counted (tutup_otomatis, closed by
    -- the next day's buka_sesi_kas): uang_dihitung and selisih both NULL, never 0.
    IF NOT (NEW.toko_terbuka IS NULL AND NEW.ditutup_oleh IS NOT NULL AND NEW.ditutup_pada >= NEW.dibuka_pada
            AND NEW.uang_seharusnya IS NOT NULL
            AND CASE WHEN NEW.tutup_otomatis IS TRUE THEN NEW.uang_dihitung IS NULL AND NEW.selisih IS NULL
                     ELSE NEW.tutup_otomatis IS FALSE AND coalesce(NEW.uang_dihitung BETWEEN 0 AND 9000000000000, false)
                          AND NEW.selisih IS NOT DISTINCT FROM NEW.uang_dihitung - NEW.uang_seharusnya END) THEN
      RAISE EXCEPTION 'ATURAN:sesi_kas:tutup' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- 2.3.22 mutasi_uang (append-only). Sign rule and the kinds of 4.10; 'deposit' is reserved (Phase 2).
-- [rev 3.45] 8.6 (3) the six new kinds and their links (decision 325).
-- [rev 3.49] (decisions 337-339) place 'kas' (the office cash: no session; only the kinds of kas_jenis; never below 0,
-- rule saldo_kas, which every action checks first under the store lock with SALDO_KAS_KURANG) and kind 'pindah'
-- (exactly when pindah_uang_id is set; the row matches its header: store, date, place, sign and amount).
-- [rev 3.49] (decisions 343, 345) penerima and nomor_bukti on 'biaya' only; membalik_mutasi_id: a 'biaya' row that
-- cancels an earlier 'biaya' row (plus, the exact mirror: same store and place, kas or rekening; once, by the unique
-- index; never a cancellation of a cancellation).
-- [rev 3.51] (decisions 378-380) kind 'gaji' (the payroll payment, bayar_gaji): minus, kas or rekening, never laci;
-- slip_gaji_id set exactly on 'gaji' rows, the slip of the same store; the payment (not a mirror) is minus the slip's
-- total, of a slip not cancelled, and carries slip_gaji_dibayar = slip_gaji_id (NULL on every other row: at most one
-- payment per slip, mutasi_uang_slip_dibayar_uidx); its mirror (batalkan_slip_gaji of a paid slip) is the 'gaji' row
-- with membalik_mutasi_id, as 'biaya's, of the same slip; penerima and nomor_bukti also on 'gaji'.
-- [rev 3.53] (decisions 389, 392) kind 'komisi_dibayar' (the commission payment, bayar_komisi): bayar_komisi_id set
-- exactly on every new 'komisi_dibayar' row (an old-style row without its payment is refused: catat_kas_keluar no
-- longer writes one), the payment of the same store; the payment row (not a mirror) is minus the payment's neto, on its
-- place, session and date, and carries bayar_komisi_dibayar = bayar_komisi_id (NULL on every other row: one money row
-- per payment, mutasi_uang_bayar_komisi_dibayar_uidx); its mirror (batalkan_bayar_komisi) is the plus 'komisi_dibayar'
-- row with membalik_mutasi_id of the same payment and place (laci too: today's session), the one plus row of the kind;
-- 'komisi_dibayar' may sit on kas.
CREATE OR REPLACE FUNCTION _cek_mutasi_uang() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ps record; pj record; ast record; pu record; asal record; sg record; bk record;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.tempat NOT IN ('laci', 'rekening', 'kas') THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:tempat' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.sesi_kas_id IS NOT NULL) <> (NEW.tempat = 'laci') THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:sesi_laci' USING ERRCODE = 'PT422'; END IF;
  IF NEW.sesi_kas_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sesi_kas s WHERE s.id = NEW.sesi_kas_id AND s.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:sesi_toko' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis NOT IN ('penjualan', 'pelunasan_tempo', 'pelunasan_piutang_awal', 'kas_masuk_lain',
                       'pengembalian', 'biaya', 'pembelian_tunai', 'prive', 'komisi_dibayar', 'kas_keluar_lain',
                       'bayar_supplier', 'setor_bank',
                       -- [rev 3.45] 8.6 (3), decision 325
                       'setoran_modal', 'terima_pinjaman', 'bayar_pinjaman', 'beli_aset', 'jual_aset', 'setor_pajak',
                       'pindah',   -- [rev 3.49] decision 339
                       'gaji') THEN   -- [rev 3.51] decision 378
    RAISE EXCEPTION 'ATURAN:mutasi_uang:jenis' USING ERRCODE = 'PT422';
  END IF;
  -- [rev 3.49] (decision 337) only these kinds sit on the office cash
  IF NEW.tempat = 'kas' AND NEW.jenis NOT IN ('pindah', 'biaya', 'bayar_supplier', 'setoran_modal', 'terima_pinjaman',
                                              'bayar_pinjaman', 'setor_pajak', 'gaji',   -- 'gaji': [rev 3.51] decision 378
                                              'komisi_dibayar') THEN   -- [rev 3.53] decision 389
    RAISE EXCEPTION 'ATURAN:mutasi_uang:kas_jenis' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jumlah = 0 OR abs(NEW.jumlah) > 9000000000000 THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:jumlah' USING ERRCODE = 'PT422'; END IF;
  -- posting date = ctx.tanggal (cash moves only through the session open that day, 4.4)
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.jenis IN ('penjualan', 'pelunasan_tempo', 'pelunasan_piutang_awal', 'kas_masuk_lain',
                    'setoran_modal', 'terima_pinjaman', 'jual_aset') AND NEW.jumlah < 0)
     OR (NEW.jenis IN ('pengembalian', 'biaya', 'pembelian_tunai', 'prive', 'komisi_dibayar', 'kas_keluar_lain',
                       'bayar_pinjaman', 'beli_aset', 'setor_pajak', 'gaji') AND NEW.jumlah > 0   -- 'gaji': [rev 3.51]
         AND NOT (NEW.jenis IN ('biaya', 'gaji', 'komisi_dibayar') AND NEW.membalik_mutasi_id IS NOT NULL))   -- [rev 3.49] a cancellation is plus (rule membalik); 'komisi_dibayar': [rev 3.53] decision 392
     -- [rev 3.49] setor_bank names both its places: minus on laci, plus on rekening, never on kas
     OR (NEW.jenis = 'setor_bank' AND sign(NEW.jumlah) IS DISTINCT FROM (CASE NEW.tempat WHEN 'laci' THEN -1 WHEN 'rekening' THEN 1 END)) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:tanda' USING ERRCODE = 'PT422';
  END IF;
  -- bayar_supplier: exactly the mirror of its pembayaran_supplier row (2.3.37), same place and session
  IF NEW.jenis = 'bayar_supplier' THEN
    SELECT toko_id, tempat, sesi_kas_id, jumlah INTO ps FROM pembayaran_supplier WHERE id = NEW.pembayaran_supplier_id;
    IF NOT FOUND OR ps.toko_id <> NEW.toko_id OR ps.tempat <> NEW.tempat
       OR ps.sesi_kas_id IS DISTINCT FROM NEW.sesi_kas_id OR NEW.jumlah <> -ps.jumlah THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:bayar_supplier' USING ERRCODE = 'PT422';
    END IF;
  ELSIF NEW.pembayaran_supplier_id IS NOT NULL THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:pembayaran_supplier' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'pembelian_tunai' AND NEW.tempat <> 'laci' THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:pembelian_tunai_laci' USING ERRCODE = 'PT422'; END IF;
  IF NEW.utang_supplier_lama AND NEW.jenis <> 'kas_keluar_lain' THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:utang_supplier_lama' USING ERRCODE = 'PT422'; END IF;
  IF NEW.retur_toqoo AND NEW.jenis <> 'pengembalian' THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:retur_toqoo' USING ERRCODE = 'PT422'; END IF;
  -- [rev 3.45] 8.6 (3): each new link only on its kinds, required there, and of the same store
  IF (NEW.pinjaman_id IS NOT NULL) <> (NEW.jenis IN ('terima_pinjaman', 'bayar_pinjaman')) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:pinjaman' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.pinjaman_id IS NOT NULL THEN
    SELECT p.toko_id, p.saldo_awal INTO pj FROM pinjaman p WHERE p.id = NEW.pinjaman_id;
    IF NOT FOUND OR pj.toko_id <> NEW.toko_id THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:pinjaman_toko' USING ERRCODE = 'PT422'; END IF;
    -- the loan's balance (saldo_awal + Σ terima − Σ bayar) never goes below 0
    IF pj.saldo_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.pinjaman_id = NEW.pinjaman_id), 0) + NEW.jumlah < 0 THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:pinjaman_sisa' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  IF (NEW.aset_tetap_id IS NOT NULL) <> (NEW.jenis IN ('beli_aset', 'jual_aset')) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:aset_tetap' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.aset_tetap_id IS NOT NULL THEN
    SELECT a.toko_id, a.harga_perolehan, a.tanggal_dilepas, a.harga_jual, a.tanggal_perolehan INTO ast FROM aset_tetap a WHERE a.id = NEW.aset_tetap_id;
    IF NOT FOUND OR ast.toko_id <> NEW.toko_id THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:aset_tetap_toko' USING ERRCODE = 'PT422'; END IF;
    -- [rev 3.45] an opening asset (owned before the store's mulai_jual) is in the opening position: never paid by a beli_aset row
    IF NEW.jenis = 'beli_aset' AND ast.tanggal_perolehan < (SELECT t.mulai_jual FROM toko t WHERE t.id = NEW.toko_id) THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:aset_tetap_awal' USING ERRCODE = 'PT422';
    END IF;
    -- beli_aset pays the cost; jual_aset receives the sale price of a released asset; one row of each kind per asset
    IF (NEW.jenis = 'beli_aset' AND NEW.jumlah <> -ast.harga_perolehan)
       OR (NEW.jenis = 'jual_aset' AND (ast.tanggal_dilepas IS NULL OR NEW.jumlah IS DISTINCT FROM ast.harga_jual))
       OR EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.aset_tetap_id = NEW.aset_tetap_id AND u.jenis = NEW.jenis) THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:aset_tetap_jumlah' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  IF NEW.jenis = 'setor_pajak' THEN
    IF NEW.jenis_pajak IS NULL OR NEW.jenis_pajak NOT IN ('ppn', 'pph21', 'pph23', 'pph25', 'pph29', 'pph_final_umkm', 'pph4_2', 'sanksi')
       OR NEW.masa IS NULL OR NEW.masa !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:pajak' USING ERRCODE = 'PT422';
    END IF;
  ELSIF NEW.jenis_pajak IS NOT NULL OR NEW.masa IS NOT NULL THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:pajak' USING ERRCODE = 'PT422';
  END IF;
  -- sumber: kas_masuk_lain only; NULL there (rows written before rev 3.45) reads as 'lain'
  IF NEW.sumber IS NOT NULL AND (NEW.jenis <> 'kas_masuk_lain'
       OR NEW.sumber NOT IN ('lain', 'bunga_bank', 'penjualan_aset_lain', 'klaim', 'pembulatan')) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:sumber' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.utang_lama AND (NEW.jenis <> 'kas_keluar_lain' OR NEW.utang_supplier_lama) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:utang_lama' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.nota_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM nota n WHERE n.id = NEW.nota_id AND n.toko_id = NEW.toko_id))
     OR (NEW.pembayaran_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pembayaran p WHERE p.id = NEW.pembayaran_id AND p.toko_id = NEW.toko_id))
     OR (NEW.piutang_awal_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM piutang_awal a WHERE a.id = NEW.piutang_awal_id AND a.toko_id = NEW.toko_id)) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:toko_dokumen' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:catatan' USING ERRCODE = 'PT422'; END IF;
  -- [rev 3.49] (decision 339) 'pindah' exactly when the row names its transfer; the row matches the header: same store
  -- and date, one of its two places, minus the amount on dari and plus it on ke (one row per place: the unique index)
  IF (NEW.pindah_uang_id IS NOT NULL) <> (NEW.jenis = 'pindah') THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:pindah' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.pindah_uang_id IS NOT NULL THEN
    SELECT h.toko_id, h.dari, h.ke, h.jumlah, h.tanggal INTO pu FROM pindah_uang h WHERE h.id = NEW.pindah_uang_id;
    IF NOT FOUND OR pu.toko_id <> NEW.toko_id OR pu.tanggal <> NEW.tanggal
       OR NEW.jumlah IS DISTINCT FROM (CASE NEW.tempat WHEN pu.dari THEN -pu.jumlah WHEN pu.ke THEN pu.jumlah END) THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:pindah_header' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  -- [rev 3.49] (decision 343) who was paid and the receipt number: an expense's own fields, trimmed
  IF NEW.penerima IS NOT NULL AND (NEW.jenis NOT IN ('biaya', 'gaji') OR char_length(NEW.penerima) NOT BETWEEN 1 AND 80
                                   OR NEW.penerima <> btrim(NEW.penerima)) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:penerima' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.nomor_bukti IS NOT NULL AND (NEW.jenis NOT IN ('biaya', 'gaji') OR char_length(NEW.nomor_bukti) NOT BETWEEN 1 AND 40
                                      OR NEW.nomor_bukti <> btrim(NEW.nomor_bukti)) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:nomor_bukti' USING ERRCODE = 'PT422';
  END IF;
  -- [rev 3.49] (decision 345) a cancellation mirrors an expense of the same store and place (kas or rekening) that is
  -- not itself a cancellation: kind 'biaya', minus its amount (so plus); once per expense (mutasi_uang_membalik_uidx)
  -- [rev 3.51] (decision 380) or kind 'gaji' mirroring a 'gaji' payment of the same slip
  IF NEW.membalik_mutasi_id IS NOT NULL THEN
    SELECT o.id, o.toko_id, o.tempat, o.jenis, o.jumlah, o.membalik_mutasi_id, o.slip_gaji_id, o.bayar_komisi_id INTO asal
      FROM mutasi_uang o WHERE o.id = NEW.membalik_mutasi_id;
    -- [rev 3.53] (decision 392) a commission payment's mirror may also be on laci (the payment's place)
    IF NOT FOUND OR asal.id = NEW.id OR NEW.jenis NOT IN ('biaya', 'gaji', 'komisi_dibayar')
       OR (NEW.tempat NOT IN ('kas', 'rekening') AND NEW.jenis <> 'komisi_dibayar') OR asal.toko_id <> NEW.toko_id
       OR asal.tempat <> NEW.tempat OR asal.jenis <> NEW.jenis OR asal.membalik_mutasi_id IS NOT NULL OR NEW.jumlah <> -asal.jumlah
       OR asal.slip_gaji_id IS DISTINCT FROM NEW.slip_gaji_id OR asal.bayar_komisi_id IS DISTINCT FROM NEW.bayar_komisi_id THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:membalik' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  -- [rev 3.51] (decisions 378, 380) the payroll payment: see the header
  IF (NEW.slip_gaji_id IS NOT NULL) <> (NEW.jenis = 'gaji') THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:slip_gaji' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.slip_gaji_dibayar IS DISTINCT FROM (CASE WHEN NEW.jenis = 'gaji' AND NEW.membalik_mutasi_id IS NULL THEN NEW.slip_gaji_id END) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:slip_gaji_dibayar' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'gaji' THEN
    IF NEW.tempat NOT IN ('kas', 'rekening') THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:gaji_tempat' USING ERRCODE = 'PT422'; END IF;
    SELECT s.toko_id, s.total, EXISTS (SELECT 1 FROM slip_gaji_batal b WHERE b.slip_gaji_id = s.id) AS batal INTO sg
      FROM slip_gaji s WHERE s.id = NEW.slip_gaji_id;
    IF NOT FOUND OR sg.toko_id <> NEW.toko_id THEN RAISE EXCEPTION 'ATURAN:mutasi_uang:slip_gaji_toko' USING ERRCODE = 'PT422'; END IF;
    IF NEW.membalik_mutasi_id IS NULL AND (sg.batal OR NEW.jumlah IS DISTINCT FROM -sg.total) THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:slip_gaji_jumlah' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  -- [rev 3.53] (decisions 389, 392) the commission payment: see the header
  IF (NEW.bayar_komisi_id IS NOT NULL) <> (NEW.jenis = 'komisi_dibayar') THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:bayar_komisi' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.bayar_komisi_dibayar IS DISTINCT FROM (CASE WHEN NEW.jenis = 'komisi_dibayar' AND NEW.membalik_mutasi_id IS NULL THEN NEW.bayar_komisi_id END) THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:bayar_komisi_dibayar' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.bayar_komisi_id IS NOT NULL THEN
    SELECT b.toko_id, b.tempat, b.sesi_kas_id, b.neto, b.tanggal INTO bk FROM bayar_komisi b WHERE b.id = NEW.bayar_komisi_id;
    IF NOT FOUND OR bk.toko_id <> NEW.toko_id OR bk.tempat <> NEW.tempat THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:bayar_komisi_toko' USING ERRCODE = 'PT422';
    END IF;
    IF NEW.membalik_mutasi_id IS NULL AND (NEW.jumlah IS DISTINCT FROM -bk.neto OR NEW.sesi_kas_id IS DISTINCT FROM bk.sesi_kas_id
                                           OR NEW.tanggal IS DISTINCT FROM bk.tanggal) THEN
      RAISE EXCEPTION 'ATURAN:mutasi_uang:bayar_komisi_jumlah' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  -- [rev 3.49] (decision 338) the store's office cash never goes below 0 (the hard rule behind SALDO_KAS_KURANG)
  IF NEW.tempat = 'kas' AND NEW.jumlah < 0 AND _saldo_kas(NEW.toko_id) + NEW.jumlah < 0 THEN
    RAISE EXCEPTION 'ATURAN:mutasi_uang:saldo_kas' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.23 permintaan_aksi (bebas_tambah). Checked after route B processing: the trigger
-- permintaan_aksi_a_proses (0300, with the envelope) fires first by name and fills hasil, kode, jawaban.
-- [Builder decision] Until that trigger exists, a slip written outside a routine (pos.rutin empty: a
-- direct route B insert) is refused belum_diproses whatever it holds, so a client cannot store a forged
-- 'ok' slip (and take the kunci_tetap slot of another device's key) before the processor is there.
-- Routines (routes A, C, S, T) write their own slip inside pos.rutin and are not affected.
-- When 0300 adds the trigger, this check no longer fires; the processor then owns hasil/kode/jawaban.
CREATE OR REPLACE FUNCTION _cek_permintaan_aksi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF coalesce(current_setting('pos.rutin', true), '') = ''
     AND NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgrelid = TG_RELID AND g.tgname = 'permintaan_aksi_a_proses' AND NOT g.tgisinternal) THEN
    RAISE EXCEPTION 'ATURAN:permintaan_aksi:belum_diproses' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.hasil IS NULL OR NEW.kode IS NULL OR NEW.jawaban IS NULL THEN RAISE EXCEPTION 'ATURAN:permintaan_aksi:belum_diproses' USING ERRCODE = 'PT422'; END IF;
  IF NEW.hasil NOT IN ('ok', 'ditolak', 'galat', 'ulangan', 'kunci_bentrok') THEN RAISE EXCEPTION 'ATURAN:permintaan_aksi:hasil' USING ERRCODE = 'PT422'; END IF;
  -- kunci_tetap = kunci iff hasil = 'ok' (NULL otherwise)
  IF NEW.kunci_tetap IS DISTINCT FROM (CASE WHEN NEW.hasil = 'ok' THEN NEW.kunci END) THEN
    RAISE EXCEPTION 'ATURAN:permintaan_aksi:kunci_tetap' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jalur NOT IN ('A', 'B', 'C', 'S', 'T', 'H') THEN RAISE EXCEPTION 'ATURAN:permintaan_aksi:jalur' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.24 permintaan_persetujuan (append-only): rows 'minta', then at most one 'putusan' and one 'dipakai'
CREATE OR REPLACE FUNCTION _cek_permintaan_persetujuan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis_baris NOT IN ('minta', 'putusan', 'dipakai') THEN RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:jenis_baris' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis_aksi NOT IN ('koreksi', 'batalkan', 'harga_manual', 'diskon', 'ongkir', 'tingkat_murah', 'tempo_lewat',
                            'kas_keluar', 'nota_kertas', 'penyesuaian_stok', 'koreksi_pembelian', 'batalkan_pembelian',
                            'batalkan_pembagian_ongkir', 'batalkan_pembayaran_supplier', 'pembelian', 'pembagian_ongkir',
                            'bayar_supplier', 'pajak_surut',
                            'biaya', 'pindah_uang',   -- [rev 3.49] decisions 344, 348
                            'gaji') THEN   -- [rev 3.51] decision 379
    RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:jenis_aksi' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.nota_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM nota n WHERE n.id = NEW.nota_id AND n.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:toko_nota' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis_baris = 'minta' THEN
    IF NOT (NEW.permintaan_id IS NULL AND NEW.kunci_putusan IS NULL AND NEW.kunci_pakai IS NULL
            AND coalesce(btrim(NEW.alasan), '') <> '' AND NEW.diminta_oleh IS NOT NULL AND NEW.kedaluwarsa_pada IS NOT NULL
            AND NEW.keputusan IS NULL AND NEW.diputuskan_oleh IS NULL AND NEW.cara IS NULL) THEN
      RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:minta' USING ERRCODE = 'PT422';
    END IF;
  ELSE
    -- 'putusan' and 'dipakai' point to a 'minta' row of the same store and kind
    IF NOT EXISTS (SELECT 1 FROM permintaan_persetujuan m WHERE m.id = NEW.permintaan_id AND m.jenis_baris = 'minta'
                     AND m.toko_id = NEW.toko_id AND m.jenis_aksi = NEW.jenis_aksi) THEN
      RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:rujukan_minta' USING ERRCODE = 'PT422';
    END IF;
    IF NEW.jenis_baris = 'putusan' AND NOT (NEW.kunci_putusan IS NOT DISTINCT FROM NEW.permintaan_id AND NEW.kunci_pakai IS NULL
         AND coalesce(NEW.keputusan IN ('disetujui', 'ditolak'), false) AND NEW.diputuskan_oleh IS NOT NULL
         AND coalesce(NEW.cara IN ('pin_di_kasir', 'ponsel'), false)) THEN
      RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:putusan' USING ERRCODE = 'PT422';
    END IF;
    IF NEW.jenis_baris = 'dipakai' AND NOT (NEW.kunci_pakai IS NOT DISTINCT FROM NEW.permintaan_id AND NEW.kunci_putusan IS NULL) THEN
      RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:dipakai' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  IF char_length(NEW.alasan) > 200 THEN RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:alasan' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:catatan' USING ERRCODE = 'PT422'; END IF;
  -- proposal 5: tempo over the limit is approved "with PIN and a reason"
  IF NEW.jenis_baris = 'putusan' AND NEW.jenis_aksi = 'tempo_lewat' AND NEW.keputusan = 'disetujui'
     AND coalesce(btrim(NEW.catatan), '') = '' THEN
    RAISE EXCEPTION 'ATURAN:permintaan_persetujuan:catatan_tempo_lewat' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.25 log_audit (append-only)
CREATE OR REPLACE FUNCTION _cek_log_audit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.uid = '' OR NEW.aksi = '' OR NEW.tabel = '' OR NEW.rekaman_id = '' THEN RAISE EXCEPTION 'ATURAN:log_audit:kosong' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jalur NOT IN ('A', 'B', 'C', 'S', 'T', 'H') THEN RAISE EXCEPTION 'ATURAN:log_audit:jalur' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.26 daftar_galat (append-only)
CREATE OR REPLACE FUNCTION _cek_daftar_galat() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('penolakan', 'galat') THEN RAISE EXCEPTION 'ATURAN:daftar_galat:jenis' USING ERRCODE = 'PT422'; END IF;
  IF NEW.kode = '' OR NEW.pesan = '' THEN RAISE EXCEPTION 'ATURAN:daftar_galat:kosong' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jalur NOT IN ('A', 'B', 'C', 'S', 'T', 'H') THEN RAISE EXCEPTION 'ATURAN:daftar_galat:jalur' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.27 antrian_cetak (mutable: status once)
CREATE OR REPLACE FUNCTION _cek_antrian_cetak() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status <> 'menunggu' THEN RAISE EXCEPTION 'ATURAN:antrian_cetak:sudah_selesai' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis_dokumen NOT IN ('nota', 'kwitansi', 'ringkasan_kas', 'daftar_harga') THEN RAISE EXCEPTION 'ATURAN:antrian_cetak:jenis_dokumen' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.jenis_dokumen = 'nota' AND NEW.nota_id IS NULL) OR (NEW.jenis_dokumen = 'kwitansi' AND NEW.pembayaran_id IS NULL)
     OR (NEW.jenis_dokumen = 'ringkasan_kas' AND NEW.sesi_kas_id IS NULL) THEN
    RAISE EXCEPTION 'ATURAN:antrian_cetak:dokumen' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.nota_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM nota n WHERE n.id = NEW.nota_id AND n.toko_id = NEW.toko_id))
     OR (NEW.pembayaran_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM pembayaran p WHERE p.id = NEW.pembayaran_id AND p.toko_id = NEW.toko_id))
     OR (NEW.sesi_kas_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sesi_kas s WHERE s.id = NEW.sesi_kas_id AND s.toko_id = NEW.toko_id)) THEN
    RAISE EXCEPTION 'ATURAN:antrian_cetak:toko_dokumen' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.salinan NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'ATURAN:antrian_cetak:salinan' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.perangkat) > 40 THEN RAISE EXCEPTION 'ATURAN:antrian_cetak:perangkat' USING ERRCODE = 'PT422'; END IF;
  IF NEW.status NOT IN ('menunggu', 'dicetak', 'dibatalkan') THEN RAISE EXCEPTION 'ATURAN:antrian_cetak:status' USING ERRCODE = 'PT422'; END IF;
  IF TG_OP = 'INSERT' AND NEW.status <> 'menunggu' THEN RAISE EXCEPTION 'ATURAN:antrian_cetak:status_awal' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.status = 'menunggu' AND (NEW.dicetak_pada IS NOT NULL OR NEW.dicetak_oleh IS NOT NULL))
     OR (NEW.status = 'dicetak' AND (NEW.dicetak_pada IS NULL OR NEW.dicetak_oleh IS NULL)) THEN
    RAISE EXCEPTION 'ATURAN:antrian_cetak:dicetak' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.28 batch_saldo_awal (append-only)
CREATE OR REPLACE FUNCTION _cek_batch_saldo_awal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('stok', 'piutang_awal', 'modal_awal') THEN RAISE EXCEPTION 'ATURAN:batch_saldo_awal:jenis' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nomor_batch) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'ATURAN:batch_saldo_awal:nomor_batch' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jumlah_baris < 0 THEN RAISE EXCEPTION 'ATURAN:batch_saldo_awal:jumlah_baris' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.jenis = 'stok') <> (NEW.total_qty IS NOT NULL) OR NEW.total_qty < 0 THEN RAISE EXCEPTION 'ATURAN:batch_saldo_awal:total_qty' USING ERRCODE = 'PT422'; END IF;
  IF NEW.total_nilai NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:batch_saldo_awal:total_nilai' USING ERRCODE = 'PT422'; END IF;
  IF NEW.berkas_sha256 !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'ATURAN:batch_saldo_awal:berkas_sha256' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.29 supplier (mutable). nama_kunci = _nama_kunci(nama), inlined (see the header).
CREATE OR REPLACE FUNCTION _cek_supplier() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- nama 1..100: btrim of U+0020, inner runs of U+0020 collapsed to one, otherwise as typed
  IF char_length(NEW.nama) NOT BETWEEN 1 AND 100 OR NEW.nama <> regexp_replace(btrim(NEW.nama, ' '), ' {2,}', ' ', 'g') THEN
    RAISE EXCEPTION 'ATURAN:supplier:nama' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.nama_kunci IS DISTINCT FROM lower(regexp_replace(btrim(NEW.nama, ' '), ' {2,}', ' ', 'g')) THEN
    RAISE EXCEPTION 'ATURAN:supplier:nama_kunci' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.npwp !~ '^[0-9]{15,16}$' THEN RAISE EXCEPTION 'ATURAN:supplier:npwp' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.alamat) > 200 THEN RAISE EXCEPTION 'ATURAN:supplier:alamat' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.telepon) > 40 THEN RAISE EXCEPTION 'ATURAN:supplier:telepon' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tempo_hari NOT BETWEEN 0 AND 365 THEN RAISE EXCEPTION 'ATURAN:supplier:tempo_hari' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:supplier:catatan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.30 syarat_supplier_toko (mutable)
CREATE OR REPLACE FUNCTION _cek_syarat_supplier_toko() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.tempo_hari NOT BETWEEN 0 AND 365 THEN RAISE EXCEPTION 'ATURAN:syarat_supplier_toko:tempo_hari' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:syarat_supplier_toko:catatan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.31 pembelian (append-only)
CREATE OR REPLACE FUNCTION _cek_pembelian() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t record;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('pembelian', 'pembalikan') THEN RAISE EXCEPTION 'ATURAN:pembelian:jenis' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nomor_nota) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'ATURAN:pembelian:nomor_nota' USING ERRCODE = 'PT422'; END IF;
  IF NEW.nomor_nota_kunci IS DISTINCT FROM lower(btrim(NEW.nomor_nota)) THEN RAISE EXCEPTION 'ATURAN:pembelian:nomor_nota_kunci' USING ERRCODE = 'PT422'; END IF;
  IF NEW.cara_bayar NOT IN ('tunai', 'tempo') THEN RAISE EXCEPTION 'ATURAN:pembelian:cara_bayar' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:pembelian:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tanggal_terima > NEW.tanggal THEN RAISE EXCEPTION 'ATURAN:pembelian:tanggal_terima' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jatuh_tempo < NEW.tanggal_nota THEN RAISE EXCEPTION 'ATURAN:pembelian:jatuh_tempo' USING ERRCODE = 'PT422'; END IF;
  IF NEW.cara_bayar = 'tunai' AND NEW.jatuh_tempo <> NEW.tanggal_nota THEN RAISE EXCEPTION 'ATURAN:pembelian:jatuh_tempo_tunai' USING ERRCODE = 'PT422'; END IF;
  IF NEW.ppn_dapat_dikreditkan <> (NEW.supplier_pkp AND NEW.pkp_pembeli) THEN RAISE EXCEPTION 'ATURAN:pembelian:ppn_dapat_dikreditkan' USING ERRCODE = 'PT422'; END IF;
  IF NOT NEW.supplier_pkp AND (NEW.ppn <> 0 OR NEW.dpp_nilai_lain <> 0) THEN RAISE EXCEPTION 'ATURAN:pembelian:non_pkp' USING ERRCODE = 'PT422'; END IF;
  IF NEW.total <> NEW.harga_jual + NEW.ppn + NEW.pembulatan_pajak THEN RAISE EXCEPTION 'ATURAN:pembelian:total' USING ERRCODE = 'PT422'; END IF;
  IF NEW.dasar_biaya <> (CASE WHEN NEW.ppn_dapat_dikreditkan THEN NEW.harga_jual ELSE NEW.total END) THEN
    RAISE EXCEPTION 'ATURAN:pembelian:dasar_biaya' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.pembulatan_nilai <> NEW.dasar_biaya - NEW.nilai_stok THEN RAISE EXCEPTION 'ATURAN:pembelian:pembulatan_nilai' USING ERRCODE = 'PT422'; END IF;
  IF NEW.pengaturan_pajak_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM pengaturan_pajak p WHERE p.id = NEW.pengaturan_pajak_id AND p.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:pembelian:pengaturan_toko' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.alasan) > 200 THEN RAISE EXCEPTION 'ATURAN:pembelian:alasan' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:pembelian:catatan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis = 'pembelian' THEN
    IF NEW.membalik_pembelian_id IS NOT NULL THEN RAISE EXCEPTION 'ATURAN:pembelian:membalik' USING ERRCODE = 'PT422'; END IF;
    IF NEW.total NOT BETWEEN 1 AND 9000000000000 OR NEW.harga_jual < 0 OR NEW.ppn < 0 OR NEW.dpp_nilai_lain < 0 THEN
      RAISE EXCEPTION 'ATURAN:pembelian:jumlah' USING ERRCODE = 'PT422';
    END IF;
    -- mengganti_pembelian_id points to a reversed purchase of the same store and supplier
    IF NEW.mengganti_pembelian_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM pembelian g WHERE g.id = NEW.mengganti_pembelian_id AND g.jenis = 'pembelian'
            AND g.toko_id = NEW.toko_id AND g.supplier_id = NEW.supplier_id
            AND EXISTS (SELECT 1 FROM pembelian r WHERE r.membalik_pembelian_id = g.id)) THEN
      RAISE EXCEPTION 'ATURAN:pembelian:mengganti' USING ERRCODE = 'PT422';
    END IF;
  ELSE
    -- pembalikan: the negation of the purchase it reverses, same store and supplier, with a reason
    SELECT * INTO t FROM pembelian WHERE id = NEW.membalik_pembelian_id;
    IF NOT FOUND OR t.jenis <> 'pembelian' OR t.toko_id <> NEW.toko_id OR t.supplier_id <> NEW.supplier_id
       OR (NEW.harga_jual, NEW.dpp_nilai_lain, NEW.ppn, NEW.pembulatan_pajak, NEW.total, NEW.dasar_biaya, NEW.nilai_stok, NEW.pembulatan_nilai)
          IS DISTINCT FROM (-t.harga_jual, -t.dpp_nilai_lain, -t.ppn, -t.pembulatan_pajak, -t.total, -t.dasar_biaya, -t.nilai_stok, -t.pembulatan_nilai) THEN
      RAISE EXCEPTION 'ATURAN:pembelian:pembalikan' USING ERRCODE = 'PT422';
    END IF;
    IF coalesce(btrim(NEW.alasan), '') = '' THEN RAISE EXCEPTION 'ATURAN:pembelian:alasan_wajib' USING ERRCODE = 'PT422'; END IF;
    IF NEW.mengganti_pembelian_id IS NOT NULL THEN RAISE EXCEPTION 'ATURAN:pembelian:mengganti' USING ERRCODE = 'PT422'; END IF;
  END IF;
  -- [rev 3.50] (decision 352) po_id: a PO of the same store and supplier (the realisation's status and quantity checks
  -- are the routine's, under the store lock)
  IF NEW.po_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM pesanan_pembelian o WHERE o.id = NEW.po_id AND o.toko_id = NEW.toko_id AND o.supplier_id = NEW.supplier_id) THEN
    RAISE EXCEPTION 'ATURAN:pembelian:po' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.32 baris_pembelian (append-only): one line makes one stock layer (3.7 line split and cost)
CREATE OR REPLACE FUNCTION _cek_baris_pembelian() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p record; v_bayar numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  SELECT toko_id, jenis, supplier_pkp, harga_termasuk_ppn, ppn_dapat_dikreditkan, po_id, mengganti_pembelian_id INTO p
    FROM pembelian WHERE id = NEW.pembelian_id;
  IF NOT FOUND OR p.toko_id <> NEW.toko_id OR p.jenis <> 'pembelian' THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:pembelian' USING ERRCODE = 'PT422'; END IF;
  IF NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = NEW.barang_id AND b.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembelian:barang_toko' USING ERRCODE = 'PT422';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM satuan_jual s WHERE s.id = NEW.satuan_jual_id AND s.barang_id = NEW.barang_id) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembelian:satuan_barang' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.no_baris < 1 THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:no_baris' USING ERRCODE = 'PT422'; END IF;
  IF NEW.kode_barang = '' OR NEW.nama_barang = '' OR NEW.satuan = '' THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:salinan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.qty <= 0 OR NEW.isi <= 0 THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:qty' USING ERRCODE = 'PT422'; END IF;
  IF NEW.qty_dasar <> NEW.qty * NEW.isi THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:qty_dasar' USING ERRCODE = 'PT422'; END IF;
  -- the quantity rule (2.1 rule 7; 4.6 step 9 refuses first with QTY_HARUS_BULAT / QTY_PECAHAN_TIDAK_VALID)
  IF NOT (SELECT b.qty_pecahan_boleh FROM barang b WHERE b.id = NEW.barang_id)
     AND (NEW.qty <> trunc(NEW.qty) OR NEW.qty_dasar <> trunc(NEW.qty_dasar)) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembelian:qty_bulat' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.qty * 10 <> trunc(NEW.qty * 10) THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:qty_pecahan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.harga_satuan NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:harga_satuan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jumlah <> bagi_bulat(NEW.qty * 1000 * NEW.harga_satuan, 1000) THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:jumlah' USING ERRCODE = 'PT422'; END IF;
  -- the 3.7 table: supplier not PKP -> HJ = L; incl. PPN -> pecah_ppn(L) (HJ + PPN + P = L); excl. -> HJ = L, P = 0
  IF NOT p.supplier_pkp THEN
    IF NOT (NEW.harga_jual = NEW.jumlah AND NEW.dpp_nilai_lain = 0 AND NEW.ppn = 0 AND NEW.pembulatan = 0) THEN
      RAISE EXCEPTION 'ATURAN:baris_pembelian:non_pkp' USING ERRCODE = 'PT422';
    END IF;
  ELSIF p.harga_termasuk_ppn THEN
    IF NEW.harga_jual + NEW.ppn + NEW.pembulatan <> NEW.jumlah THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:pajak' USING ERRCODE = 'PT422'; END IF;
  ELSE
    IF NOT (NEW.harga_jual = NEW.jumlah AND NEW.pembulatan = 0) THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:pajak' USING ERRCODE = 'PT422'; END IF;
  END IF;
  IF abs(NEW.pembulatan) > 1 THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:pembulatan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.harga_jual < 0 OR NEW.dpp_nilai_lain < 0 OR NEW.ppn < 0 THEN RAISE EXCEPTION 'ATURAN:baris_pembelian:pajak_negatif' USING ERRCODE = 'PT422'; END IF;
  v_bayar := NEW.harga_jual + NEW.ppn + NEW.pembulatan;
  IF NEW.dasar_biaya <> (CASE WHEN p.ppn_dapat_dikreditkan THEN NEW.harga_jual ELSE v_bayar END) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembelian:dasar_biaya' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.biaya_satuan <> bagi_bulat(NEW.dasar_biaya * 1000, NEW.qty_dasar * 1000) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembelian:biaya_satuan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.pembulatan_nilai <> NEW.dasar_biaya - bagi_bulat(NEW.qty_dasar * 1000 * NEW.biaya_satuan, 1000) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembelian:pembulatan_nilai' USING ERRCODE = 'PT422';
  END IF;
  -- the layer this line made: same item and store, sumber 'pembelian', qty_masuk = qty_dasar, same cost
  IF NOT EXISTS (SELECT 1 FROM lapisan_stok l WHERE l.id = NEW.lapisan_stok_id AND l.barang_id = NEW.barang_id
                   AND l.toko_id = NEW.toko_id AND l.sumber = 'pembelian' AND l.qty_masuk = NEW.qty_dasar
                   AND l.biaya_satuan = NEW.biaya_satuan) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembelian:lapisan' USING ERRCODE = 'PT422';
  END IF;
  -- [rev 3.50] (decision 352) po_baris_id: a line of the header's PO (so of the same store), same item and unit;
  -- [rev 3.50] (decision 367) a Koreksi replacement (mengganti_pembelian_id) may link the same item in another unit
  IF NEW.po_baris_id IS NOT NULL AND (p.po_id IS NULL OR NOT EXISTS (
       SELECT 1 FROM baris_pesanan_pembelian o WHERE o.id = NEW.po_baris_id AND o.po_id = p.po_id AND o.toko_id = NEW.toko_id
          AND o.barang_id = NEW.barang_id AND (o.satuan_jual_id = NEW.satuan_jual_id OR p.mengganti_pembelian_id IS NOT NULL))) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembelian:po_baris' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.33 faktur_masukan (append-only)
CREATE OR REPLACE FUNCTION _cek_faktur_masukan() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_toko uuid; v_flag boolean; v_asli boolean; v_pkp boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF (NEW.pembelian_id IS NULL) = (NEW.pembagian_ongkir_id IS NULL) THEN RAISE EXCEPTION 'ATURAN:faktur_masukan:dokumen' USING ERRCODE = 'PT422'; END IF;
  IF NEW.pembelian_id IS NOT NULL THEN
    SELECT toko_id, ppn_dapat_dikreditkan, jenis = 'pembelian' INTO v_toko, v_flag, v_asli FROM pembelian WHERE id = NEW.pembelian_id;
  ELSE
    SELECT toko_id, ppn_dikreditkan, jenis = 'ongkir' INTO v_toko, v_flag, v_asli FROM pembagian_ongkir WHERE id = NEW.pembagian_ongkir_id;
  END IF;
  IF v_toko IS DISTINCT FROM NEW.toko_id OR NOT v_asli THEN RAISE EXCEPTION 'ATURAN:faktur_masukan:dokumen_toko' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis NOT IN ('diterima', 'dibatalkan') THEN RAISE EXCEPTION 'ATURAN:faktur_masukan:jenis' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.dibuat_pada) THEN RAISE EXCEPTION 'ATURAN:faktur_masukan:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.dpp NOT BETWEEN 0 AND 9000000000000 OR NEW.ppn NOT BETWEEN 0 AND 9000000000000 THEN
    RAISE EXCEPTION 'ATURAN:faktur_masukan:dpp_ppn' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.alasan) > 200 THEN RAISE EXCEPTION 'ATURAN:faktur_masukan:alasan' USING ERRCODE = 'PT422'; END IF;
  -- [rev 3.48] npwp_penjual: 15 or 16 digits, on a 'diterima' row only
  IF NEW.npwp_penjual IS NOT NULL AND (NEW.jenis <> 'diterima' OR NEW.npwp_penjual !~ '^[0-9]{15,16}$') THEN
    RAISE EXCEPTION 'ATURAN:faktur_masukan:npwp_penjual' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'diterima' THEN
    IF coalesce(NEW.nomor_faktur, '') !~ '^[0-9]{13,20}$' THEN RAISE EXCEPTION 'ATURAN:faktur_masukan:nomor_faktur' USING ERRCODE = 'PT422'; END IF;
    IF NEW.tanggal_faktur IS NULL OR NEW.tanggal_faktur > NEW.tanggal THEN RAISE EXCEPTION 'ATURAN:faktur_masukan:tanggal_faktur' USING ERRCODE = 'PT422'; END IF;
    -- computed: the buying store's pkp in pengaturan_pajak on tanggal_faktur (no row yet: NULL or false)
    SELECT pp.pkp INTO v_pkp FROM pengaturan_pajak pp WHERE pp.toko_id = NEW.toko_id AND pp.berlaku_mulai <= NEW.tanggal_faktur
     ORDER BY pp.berlaku_mulai DESC, pp.dibuat_pada DESC LIMIT 1;
    IF (v_pkp IS NOT NULL AND NEW.pkp_pembeli_pada_faktur IS DISTINCT FROM v_pkp)
       OR (v_pkp IS NULL AND NEW.pkp_pembeli_pada_faktur) THEN
      RAISE EXCEPTION 'ATURAN:faktur_masukan:pkp_pembeli_pada_faktur' USING ERRCODE = 'PT422';
    END IF;
  ELSE
    IF coalesce(btrim(NEW.alasan), '') = '' THEN RAISE EXCEPTION 'ATURAN:faktur_masukan:alasan_wajib' USING ERRCODE = 'PT422'; END IF;
  END IF;
  -- computed: dapat_dikreditkan = jenis 'diterima' AND the document's own flag (one decision, rev 3.1)
  IF NEW.dapat_dikreditkan <> (NEW.jenis = 'diterima' AND v_flag) THEN RAISE EXCEPTION 'ATURAN:faktur_masukan:dapat_dikreditkan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.34 pembagian_ongkir (append-only). pembulatan_nilai = Σ line pembulatan_nilai is checked by the
-- routine and the tests: the lines are written after this row.
CREATE OR REPLACE FUNCTION _cek_pembagian_ongkir() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t record; s record; pp record;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('ongkir', 'pembalikan') THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:jenis' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nomor_tagihan) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:nomor_tagihan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.metode NOT IN ('volume', 'nilai', 'qty') THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:metode' USING ERRCODE = 'PT422'; END IF;
  IF NEW.cara_bayar NOT IN ('tunai', 'tempo') THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:cara_bayar' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jatuh_tempo < NEW.tanggal_tagihan THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:jatuh_tempo' USING ERRCODE = 'PT422'; END IF;
  IF NEW.nilai_dibagi <> NEW.jumlah - (CASE WHEN NEW.ppn_dikreditkan THEN NEW.ppn_tertera ELSE 0 END) THEN
    RAISE EXCEPTION 'ATURAN:pembagian_ongkir:nilai_dibagi' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.alasan) > 200 THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:alasan' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:catatan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis = 'ongkir' THEN
    SELECT ekspedisi, pkp INTO s FROM supplier WHERE id = NEW.supplier_id;
    IF NOT coalesce(s.ekspedisi, false) THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:ekspedisi' USING ERRCODE = 'PT422'; END IF;
    IF NEW.membalik_pembagian_id IS NOT NULL THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:membalik' USING ERRCODE = 'PT422'; END IF;
    IF NEW.jumlah NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:jumlah' USING ERRCODE = 'PT422'; END IF;
    IF NEW.ppn_tertera NOT BETWEEN 0 AND NEW.jumlah THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:ppn_tertera' USING ERRCODE = 'PT422'; END IF;
    -- computed: supplier pkp AND the store's pkp on tanggal_tagihan AND that row's ppn_ongkir_dikreditkan
    SELECT pkp, ppn_ongkir_dikreditkan INTO pp FROM pengaturan_pajak WHERE toko_id = NEW.toko_id AND berlaku_mulai <= NEW.tanggal_tagihan
     ORDER BY berlaku_mulai DESC, dibuat_pada DESC LIMIT 1;
    IF NEW.ppn_dikreditkan <> (coalesce(s.pkp, false) AND coalesce(pp.pkp, false) AND coalesce(pp.ppn_ongkir_dikreditkan, false)) THEN
      RAISE EXCEPTION 'ATURAN:pembagian_ongkir:ppn_dikreditkan' USING ERRCODE = 'PT422';
    END IF;
  ELSE
    SELECT * INTO t FROM pembagian_ongkir WHERE id = NEW.membalik_pembagian_id;
    IF NOT FOUND OR t.jenis <> 'ongkir' OR t.toko_id <> NEW.toko_id OR t.supplier_id <> NEW.supplier_id
       OR (NEW.jumlah, NEW.ppn_tertera, NEW.nilai_dibagi, NEW.pembulatan_nilai, NEW.ppn_dikreditkan, NEW.metode)
          IS DISTINCT FROM (-t.jumlah, -t.ppn_tertera, -t.nilai_dibagi, -t.pembulatan_nilai, t.ppn_dikreditkan, t.metode) THEN
      RAISE EXCEPTION 'ATURAN:pembagian_ongkir:pembalikan' USING ERRCODE = 'PT422';
    END IF;
    IF coalesce(btrim(NEW.alasan), '') = '' THEN RAISE EXCEPTION 'ATURAN:pembagian_ongkir:alasan_wajib' USING ERRCODE = 'PT422'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- 2.3.35 baris_pembagian_ongkir (append-only)
CREATE OR REPLACE FUNCTION _cek_baris_pembagian_ongkir() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o record; b record; v_volume numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  SELECT toko_id, jenis, metode INTO o FROM pembagian_ongkir WHERE id = NEW.pembagian_ongkir_id;
  IF NOT FOUND OR o.toko_id <> NEW.toko_id OR o.jenis <> 'ongkir' THEN RAISE EXCEPTION 'ATURAN:baris_pembagian_ongkir:pembagian' USING ERRCODE = 'PT422'; END IF;
  SELECT toko_id, pembelian_id, barang_id, lapisan_stok_id, qty_dasar, dasar_biaya INTO b FROM baris_pembelian WHERE id = NEW.baris_pembelian_id;
  -- every line split here belongs to the bill's store (ONGKIR_TOKO_LAIN)
  IF b.toko_id IS DISTINCT FROM NEW.toko_id THEN RAISE EXCEPTION 'ATURAN:baris_pembagian_ongkir:toko_baris' USING ERRCODE = 'PT422'; END IF;
  IF NEW.lapisan_stok_id IS DISTINCT FROM b.lapisan_stok_id THEN RAISE EXCEPTION 'ATURAN:baris_pembagian_ongkir:lapisan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.qty_dasar <> b.qty_dasar THEN RAISE EXCEPTION 'ATURAN:baris_pembagian_ongkir:qty_dasar' USING ERRCODE = 'PT422'; END IF;
  -- its pembelian must be aktif (not reversed) when the split is made
  IF EXISTS (SELECT 1 FROM pembelian r WHERE r.membalik_pembelian_id = b.pembelian_id) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembagian_ongkir:pembelian_aktif' USING ERRCODE = 'PT422';
  END IF;
  SELECT volume_m3 INTO v_volume FROM barang WHERE id = b.barang_id;
  IF NEW.bobot IS DISTINCT FROM (CASE o.metode WHEN 'volume' THEN b.qty_dasar * v_volume
                                              WHEN 'nilai' THEN b.dasar_biaya::numeric
                                              ELSE b.qty_dasar END) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembagian_ongkir:bobot' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.bagian NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:baris_pembagian_ongkir:bagian' USING ERRCODE = 'PT422'; END IF;
  IF NEW.ongkir_satuan <> bagi_bulat(NEW.bagian * 1000, NEW.qty_dasar * 1000) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembagian_ongkir:ongkir_satuan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.pembulatan_nilai <> NEW.bagian - bagi_bulat(NEW.qty_dasar * 1000 * NEW.ongkir_satuan, 1000) THEN
    RAISE EXCEPTION 'ATURAN:baris_pembagian_ongkir:pembulatan_nilai' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.36 penyelesaian_stok (append-only): the value rules of 2.3.36 / 3.7
CREATE OR REPLACE FUNCTION _cek_penyelesaian_stok() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE l record; m record; v_selisih numeric;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('stok_minus', 'balik_stok_minus', 'ongkir_susulan', 'balik_ongkir_susulan') THEN
    RAISE EXCEPTION 'ATURAN:penyelesaian_stok:jenis' USING ERRCODE = 'PT422';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = NEW.barang_id AND b.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:penyelesaian_stok:toko_barang' USING ERRCODE = 'PT422';
  END IF;
  SELECT barang_id, qty_masuk, qty_sisa, biaya_satuan + biaya_tambahan AS efektif INTO l FROM lapisan_stok WHERE id = NEW.lapisan_stok_id;
  IF l.barang_id IS DISTINCT FROM NEW.barang_id THEN RAISE EXCEPTION 'ATURAN:penyelesaian_stok:lapisan_barang' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:penyelesaian_stok:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis IN ('stok_minus', 'balik_stok_minus') THEN
    IF NEW.ongkir_satuan IS NOT NULL OR NEW.baris_pembagian_ongkir_id IS NOT NULL THEN
      RAISE EXCEPTION 'ATURAN:penyelesaian_stok:kolom_ongkir' USING ERRCODE = 'PT422';
    END IF;
    -- the open outgoing movement being settled or unsettled, of the same item
    SELECT barang_id, terbuka, qty, biaya_satuan INTO m FROM mutasi_stok WHERE id = NEW.mutasi_stok_id;
    IF NOT FOUND OR m.barang_id <> NEW.barang_id OR NOT m.terbuka OR m.qty >= 0 THEN
      RAISE EXCEPTION 'ATURAN:penyelesaian_stok:mutasi' USING ERRCODE = 'PT422';
    END IF;
    -- biaya_sementara = the movement's provisional cost; biaya_sebenarnya = the layer's effective cost now
    IF NEW.biaya_sementara IS DISTINCT FROM m.biaya_satuan OR NEW.biaya_sebenarnya IS DISTINCT FROM l.efektif THEN
      RAISE EXCEPTION 'ATURAN:penyelesaian_stok:biaya' USING ERRCODE = 'PT422';
    END IF;
    v_selisih := NEW.biaya_sebenarnya - NEW.biaya_sementara;
    IF NEW.jenis = 'stok_minus' THEN
      IF NEW.qty <= 0 OR NEW.membalik_penyelesaian_id IS NOT NULL THEN RAISE EXCEPTION 'ATURAN:penyelesaian_stok:qty' USING ERRCODE = 'PT422'; END IF;
      IF NEW.nilai_hpp <> bagi_bulat(NEW.qty * 1000 * v_selisih, 1000) THEN RAISE EXCEPTION 'ATURAN:penyelesaian_stok:nilai' USING ERRCODE = 'PT422'; END IF;
    ELSE
      IF NEW.qty >= 0 THEN RAISE EXCEPTION 'ATURAN:penyelesaian_stok:qty' USING ERRCODE = 'PT422'; END IF;
      IF NOT EXISTS (SELECT 1 FROM penyelesaian_stok r WHERE r.id = NEW.membalik_penyelesaian_id AND r.jenis = 'stok_minus'
                       AND r.mutasi_stok_id = NEW.mutasi_stok_id AND r.lapisan_stok_id = NEW.lapisan_stok_id) THEN
        RAISE EXCEPTION 'ATURAN:penyelesaian_stok:membalik' USING ERRCODE = 'PT422';
      END IF;
      -- qty = -(the settled qty): the whole settlement is undone, never part of it
      IF NOT EXISTS (SELECT 1 FROM penyelesaian_stok r WHERE r.id = NEW.membalik_penyelesaian_id AND r.qty = -NEW.qty) THEN
        RAISE EXCEPTION 'ATURAN:penyelesaian_stok:qty_balik' USING ERRCODE = 'PT422';
      END IF;
      IF NEW.nilai_hpp <> -bagi_bulat(abs(NEW.qty) * 1000 * v_selisih, 1000) THEN RAISE EXCEPTION 'ATURAN:penyelesaian_stok:nilai' USING ERRCODE = 'PT422'; END IF;
    END IF;
    IF NEW.nilai_stok <> -NEW.nilai_hpp THEN RAISE EXCEPTION 'ATURAN:penyelesaian_stok:nilai' USING ERRCODE = 'PT422'; END IF;
  ELSE
    IF NEW.mutasi_stok_id IS NOT NULL OR NEW.biaya_sementara IS NOT NULL OR NEW.biaya_sebenarnya IS NOT NULL
       OR NEW.membalik_penyelesaian_id IS NOT NULL THEN
      RAISE EXCEPTION 'ATURAN:penyelesaian_stok:kolom_stok' USING ERRCODE = 'PT422';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM baris_pembagian_ongkir bo WHERE bo.id = NEW.baris_pembagian_ongkir_id AND bo.lapisan_stok_id = NEW.lapisan_stok_id) THEN
      RAISE EXCEPTION 'ATURAN:penyelesaian_stok:baris_pembagian_ongkir' USING ERRCODE = 'PT422';
    END IF;
    -- freight per base unit added (+, ongkir_susulan) or removed (-, balik_ongkir_susulan)
    IF NEW.ongkir_satuan IS NULL OR (NEW.jenis = 'ongkir_susulan' AND NEW.ongkir_satuan <= 0)
       OR (NEW.jenis = 'balik_ongkir_susulan' AND NEW.ongkir_satuan >= 0) THEN
      RAISE EXCEPTION 'ATURAN:penyelesaian_stok:ongkir_satuan' USING ERRCODE = 'PT422';
    END IF;
    -- qty = the units already consumed from the layer at this moment (qty_masuk - qty_sisa)
    IF NEW.qty <> l.qty_masuk - l.qty_sisa THEN RAISE EXCEPTION 'ATURAN:penyelesaian_stok:qty' USING ERRCODE = 'PT422'; END IF;
    -- [rev 3.8] (decision 219) the layer's whole share bb(qty_masuk·f) split once: the part in stock rounded, the
    -- consumed part the rest, so the two always add up (a fractional quantity included)
    IF NEW.nilai_stok <> bagi_bulat(l.qty_sisa * 1000 * NEW.ongkir_satuan, 1000)
       OR NEW.nilai_hpp + NEW.nilai_stok <> bagi_bulat(l.qty_masuk * 1000 * NEW.ongkir_satuan, 1000) THEN
      RAISE EXCEPTION 'ATURAN:penyelesaian_stok:nilai' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- 2.3.37 pembayaran_supplier (append-only)
CREATE OR REPLACE FUNCTION _cek_pembayaran_supplier() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t record;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('bayar', 'pembalikan') THEN RAISE EXCEPTION 'ATURAN:pembayaran_supplier:jenis' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tempat NOT IN ('laci', 'rekening', 'kas') THEN RAISE EXCEPTION 'ATURAN:pembayaran_supplier:tempat' USING ERRCODE = 'PT422'; END IF;   -- [rev 3.49] kas
  IF (NEW.sesi_kas_id IS NOT NULL) <> (NEW.tempat = 'laci') THEN RAISE EXCEPTION 'ATURAN:pembayaran_supplier:sesi_laci' USING ERRCODE = 'PT422'; END IF;
  IF NEW.sesi_kas_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sesi_kas s WHERE s.id = NEW.sesi_kas_id AND s.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:pembayaran_supplier:sesi_toko' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:pembayaran_supplier:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.referensi) > 100 THEN RAISE EXCEPTION 'ATURAN:pembayaran_supplier:referensi' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 OR char_length(NEW.alasan) > 200 THEN RAISE EXCEPTION 'ATURAN:pembayaran_supplier:catatan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis = 'bayar' THEN
    IF NEW.jumlah NOT BETWEEN 1 AND 9000000000000 OR NEW.membalik_pembayaran_id IS NOT NULL THEN
      RAISE EXCEPTION 'ATURAN:pembayaran_supplier:bayar' USING ERRCODE = 'PT422';
    END IF;
  ELSE
    SELECT toko_id, supplier_id, jenis, jumlah INTO t FROM pembayaran_supplier WHERE id = NEW.membalik_pembayaran_id;
    IF NOT FOUND OR t.jenis <> 'bayar' OR t.toko_id <> NEW.toko_id OR t.supplier_id <> NEW.supplier_id OR NEW.jumlah <> -t.jumlah THEN
      RAISE EXCEPTION 'ATURAN:pembayaran_supplier:pembalikan' USING ERRCODE = 'PT422';
    END IF;
    IF coalesce(btrim(NEW.alasan), '') = '' THEN RAISE EXCEPTION 'ATURAN:pembayaran_supplier:alasan_wajib' USING ERRCODE = 'PT422'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- 2.3.38 alokasi_utang_supplier (append-only). Over-allocation is the routines' (under the store lock).
CREATE OR REPLACE FUNCTION _cek_alokasi_utang_supplier() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_toko uuid; v_supplier uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  -- exactly one bill, of this store and this supplier
  IF (NEW.pembelian_id IS NULL) = (NEW.pembagian_ongkir_id IS NULL) THEN RAISE EXCEPTION 'ATURAN:alokasi_utang_supplier:tagihan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.pembelian_id IS NOT NULL THEN
    SELECT toko_id, supplier_id INTO v_toko, v_supplier FROM pembelian WHERE id = NEW.pembelian_id;
  ELSE
    SELECT toko_id, supplier_id INTO v_toko, v_supplier FROM pembagian_ongkir WHERE id = NEW.pembagian_ongkir_id;
  END IF;
  IF v_toko IS DISTINCT FROM NEW.toko_id OR v_supplier IS DISTINCT FROM NEW.supplier_id THEN
    RAISE EXCEPTION 'ATURAN:alokasi_utang_supplier:tagihan_toko' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.sumber NOT IN ('pembayaran', 'kas_tunai', 'pindahan') THEN RAISE EXCEPTION 'ATURAN:alokasi_utang_supplier:sumber' USING ERRCODE = 'PT422'; END IF;
  IF NEW.sumber = 'pembayaran' AND NOT (NEW.mutasi_uang_id IS NULL AND NEW.dari_pembelian_id IS NULL AND NEW.dari_pembagian_ongkir_id IS NULL
       AND EXISTS (SELECT 1 FROM pembayaran_supplier ps WHERE ps.id = NEW.pembayaran_supplier_id
                     AND ps.toko_id = NEW.toko_id AND ps.supplier_id = NEW.supplier_id)) THEN
    RAISE EXCEPTION 'ATURAN:alokasi_utang_supplier:sumber_pembayaran' USING ERRCODE = 'PT422';
  END IF;
  -- kas_tunai: a 'pembelian_tunai' cash-out made at the counter, of this store
  IF NEW.sumber = 'kas_tunai' AND NOT (NEW.pembayaran_supplier_id IS NULL AND NEW.dari_pembelian_id IS NULL AND NEW.dari_pembagian_ongkir_id IS NULL
       AND EXISTS (SELECT 1 FROM mutasi_uang mu WHERE mu.id = NEW.mutasi_uang_id AND mu.toko_id = NEW.toko_id AND mu.jenis = 'pembelian_tunai')) THEN
    RAISE EXCEPTION 'ATURAN:alokasi_utang_supplier:sumber_kas_tunai' USING ERRCODE = 'PT422';
  END IF;
  -- pindahan: exactly one of dari_pembelian_id / dari_pembagian_ongkir_id, of this store
  IF NEW.sumber = 'pindahan' AND NOT (NEW.pembayaran_supplier_id IS NULL AND NEW.mutasi_uang_id IS NULL
       AND (NEW.dari_pembelian_id IS NULL) <> (NEW.dari_pembagian_ongkir_id IS NULL)
       AND (EXISTS (SELECT 1 FROM pembelian d WHERE d.id = NEW.dari_pembelian_id AND d.toko_id = NEW.toko_id)
            OR EXISTS (SELECT 1 FROM pembagian_ongkir d WHERE d.id = NEW.dari_pembagian_ongkir_id AND d.toko_id = NEW.toko_id))) THEN
    RAISE EXCEPTION 'ATURAN:alokasi_utang_supplier:sumber_pindahan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jumlah = 0 OR abs(NEW.jumlah) > 9000000000000 THEN RAISE EXCEPTION 'ATURAN:alokasi_utang_supplier:jumlah' USING ERRCODE = 'PT422'; END IF;
  -- posting date = ctx.tanggal; the table has no waktu, and dibuat_pada is ctx.waktu
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.dibuat_pada) THEN RAISE EXCEPTION 'ATURAN:alokasi_utang_supplier:tanggal' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.39 stok_opname (append-only)
CREATE OR REPLACE FUNCTION _cek_stok_opname() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('stok', 'awal') THEN RAISE EXCEPTION 'ATURAN:stok_opname:jenis' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.judul) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'ATURAN:stok_opname:judul' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.dimulai_pada) THEN RAISE EXCEPTION 'ATURAN:stok_opname:tanggal' USING ERRCODE = 'PT422'; END IF;
  -- area: a jsonb array of 1..50 distinct area names, each text 1..40
  -- (nested IFs: jsonb_array_length raises on a non-array, so the type is tested first on its own)
  IF jsonb_typeof(NEW.area) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'ATURAN:stok_opname:area' USING ERRCODE = 'PT422'; END IF;
  IF jsonb_array_length(NEW.area) NOT BETWEEN 1 AND 50
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.area) e
                 WHERE jsonb_typeof(e) <> 'string' OR char_length(e #>> '{}') NOT BETWEEN 1 AND 40)
     OR (SELECT count(DISTINCT e) FROM jsonb_array_elements(NEW.area) e) <> jsonb_array_length(NEW.area) THEN
    RAISE EXCEPTION 'ATURAN:stok_opname:area' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.40 kejadian_opname (append-only)
CREATE OR REPLACE FUNCTION _cek_kejadian_opname() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('ditutup', 'dibuka_lagi', 'disetujui', 'dibatalkan') THEN RAISE EXCEPTION 'ATURAN:kejadian_opname:jenis' USING ERRCODE = 'PT422'; END IF;
  IF NOT EXISTS (SELECT 1 FROM stok_opname o WHERE o.id = NEW.stok_opname_id AND o.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_opname:toko_opname' USING ERRCODE = 'PT422';
  END IF;
  -- opname_akhir = stok_opname_id on 'disetujui'/'dibatalkan': a count ends once (unique index)
  IF NEW.opname_akhir IS DISTINCT FROM (CASE WHEN NEW.jenis IN ('disetujui', 'dibatalkan') THEN NEW.stok_opname_id END) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_opname:opname_akhir' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.jenis = 'dibatalkan' AND coalesce(btrim(NEW.alasan), '') = '') OR char_length(NEW.alasan) > 200 THEN
    RAISE EXCEPTION 'ATURAN:kejadian_opname:alasan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:kejadian_opname:tanggal' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.41 tautan_hitung (mutable: set-once columns)
CREATE OR REPLACE FUNCTION _cek_tautan_hitung() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_area jsonb;
BEGIN
  SELECT area INTO v_area FROM stok_opname o WHERE o.id = NEW.stok_opname_id AND o.toko_id = NEW.toko_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ATURAN:tautan_hitung:toko_opname' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.nama_penghitung) NOT BETWEEN 1 AND 40 THEN RAISE EXCEPTION 'ATURAN:tautan_hitung:nama_penghitung' USING ERRCODE = 'PT422'; END IF;
  -- area: a non-empty subset of stok_opname.area (distinct names)
  IF jsonb_typeof(NEW.area) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'ATURAN:tautan_hitung:area' USING ERRCODE = 'PT422'; END IF;
  IF jsonb_array_length(NEW.area) < 1
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.area) e WHERE jsonb_typeof(e) <> 'string' OR NOT (v_area ? (e #>> '{}')))
     OR (SELECT count(DISTINCT e) FROM jsonb_array_elements(NEW.area) e) <> jsonb_array_length(NEW.area) THEN
    RAISE EXCEPTION 'ATURAN:tautan_hitung:area' USING ERRCODE = 'PT422';
  END IF;
  -- hex HMAC-SHA256 values, 64 characters
  IF NEW.kode_hash !~ '^[0-9a-f]{64}$' OR NEW.perangkat_hash !~ '^[0-9a-f]{64}$' OR NEW.perangkat_kirim_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'ATURAN:tautan_hitung:hash' USING ERRCODE = 'PT422';
  END IF;
  -- kedaluwarsa_pada <= the end of the WIB day the link was made
  IF NEW.kedaluwarsa_pada > ((tanggal_wib(NEW.dibuat_pada) + 1)::timestamp AT TIME ZONE 'Asia/Jakarta') THEN
    RAISE EXCEPTION 'ATURAN:tautan_hitung:kedaluwarsa' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.dibuka_pada IS NULL) <> (NEW.perangkat_hash IS NULL) THEN RAISE EXCEPTION 'ATURAN:tautan_hitung:buka_berpasangan' USING ERRCODE = 'PT422'; END IF;
  -- [rev 3.21] (decision 291) a count typed on the PC (kirim_hitung_pc): made by its own counter (a known user), a
  -- regular link that no device opens or sends from (used without perangkat_kirim_hash), and its kode_hash is
  -- sha256('pc:' || id), never a code's keyed hash
  IF NEW.penghitung_uid IS NOT NULL AND (NEW.penghitung_uid IS DISTINCT FROM NEW.dibuat_oleh OR NEW.hitung_ulang OR NEW.ikat_ponsel
       OR NEW.dibuka_pada IS NOT NULL OR NEW.perangkat_hash IS NOT NULL OR NEW.perangkat_kirim_hash IS NOT NULL
       OR NEW.kode_hash IS DISTINCT FROM encode(sha256(convert_to('pc:' || NEW.id::text, 'UTF8')), 'hex')
       OR NOT EXISTS (SELECT 1 FROM pengguna p WHERE p.uid = NEW.penghitung_uid)) THEN
    RAISE EXCEPTION 'ATURAN:tautan_hitung:pc' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.penghitung_uid IS NULL AND (NEW.dipakai_pada IS NULL) <> (NEW.perangkat_kirim_hash IS NULL) THEN
    RAISE EXCEPTION 'ATURAN:tautan_hitung:pakai_berpasangan' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.ditarik_pada IS NULL) <> (NEW.ditarik_oleh IS NULL) THEN RAISE EXCEPTION 'ATURAN:tautan_hitung:tarik_berpasangan' USING ERRCODE = 'PT422'; END IF;
  IF TG_OP = 'INSERT' AND (NEW.dibuka_pada IS NOT NULL OR NEW.dipakai_pada IS NOT NULL OR NEW.ditarik_pada IS NOT NULL) THEN
    RAISE EXCEPTION 'ATURAN:tautan_hitung:awal' USING ERRCODE = 'PT422';
  END IF;
  -- set once: from NULL to a value, never back and never to another value
  IF TG_OP = 'UPDATE' AND (
       (OLD.perangkat_hash IS NOT NULL AND NEW.perangkat_hash IS DISTINCT FROM OLD.perangkat_hash)
    OR (OLD.dibuka_pada IS NOT NULL AND NEW.dibuka_pada IS DISTINCT FROM OLD.dibuka_pada)
    OR (OLD.dipakai_pada IS NOT NULL AND NEW.dipakai_pada IS DISTINCT FROM OLD.dipakai_pada)
    OR (OLD.perangkat_kirim_hash IS NOT NULL AND NEW.perangkat_kirim_hash IS DISTINCT FROM OLD.perangkat_kirim_hash)
    OR (OLD.ditarik_pada IS NOT NULL AND NEW.ditarik_pada IS DISTINCT FROM OLD.ditarik_pada)
    OR (OLD.ditarik_oleh IS NOT NULL AND NEW.ditarik_oleh IS DISTINCT FROM OLD.ditarik_oleh)) THEN
    RAISE EXCEPTION 'ATURAN:tautan_hitung:sekali' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.42 baris_hitung (append-only)
CREATE OR REPLACE FUNCTION _cek_baris_hitung() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_area jsonb; v_pc boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  SELECT area, penghitung_uid IS NOT NULL INTO v_area, v_pc
    FROM tautan_hitung t WHERE t.id = NEW.tautan_hitung_id AND t.stok_opname_id = NEW.stok_opname_id AND t.toko_id = NEW.toko_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ATURAN:baris_hitung:tautan' USING ERRCODE = 'PT422'; END IF;
  -- [rev 3.21] (decision 291) catatan only on a PC row, trimmed, 1..80; [rev 3.56] a PC row's count time is at or before
  -- its arrival (it was the arrival itself), and may be marked waktu_disesuaikan
  -- ([rev 3.22] (decision 292) in any unit of its item, not only the base unit: the isi = 1 condition is gone)
  IF NEW.catatan IS NOT NULL AND (NOT v_pc OR NEW.catatan <> btrim(NEW.catatan) OR NEW.catatan = '' OR char_length(NEW.catatan) > 80) THEN
    RAISE EXCEPTION 'ATURAN:baris_hitung:catatan' USING ERRCODE = 'PT422';
  END IF;
  IF v_pc AND NEW.diketik_pada > NEW.diterima_pada THEN
    RAISE EXCEPTION 'ATURAN:baris_hitung:pc' USING ERRCODE = 'PT422';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = NEW.barang_id AND b.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:baris_hitung:barang_toko' USING ERRCODE = 'PT422';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM satuan_jual s WHERE s.id = NEW.satuan_jual_id AND s.barang_id = NEW.barang_id) THEN
    RAISE EXCEPTION 'ATURAN:baris_hitung:satuan_barang' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.no_baris < 1 THEN RAISE EXCEPTION 'ATURAN:baris_hitung:no_baris' USING ERRCODE = 'PT422'; END IF;
  IF NEW.satuan = '' OR NEW.isi <= 0 OR NEW.qty < 0 THEN RAISE EXCEPTION 'ATURAN:baris_hitung:qty' USING ERRCODE = 'PT422'; END IF;
  IF NEW.qty_dasar <> NEW.qty * NEW.isi THEN RAISE EXCEPTION 'ATURAN:baris_hitung:qty_dasar' USING ERRCODE = 'PT422'; END IF;
  -- the quantity rule (2.1 rule 7; kirim_hitung, 4.9 step 3, refuses first with QTY_HARUS_BULAT / QTY_PECAHAN_TIDAK_VALID)
  IF NOT (SELECT b.qty_pecahan_boleh FROM barang b WHERE b.id = NEW.barang_id)
     AND (NEW.qty <> trunc(NEW.qty) OR NEW.qty_dasar <> trunc(NEW.qty_dasar)) THEN
    RAISE EXCEPTION 'ATURAN:baris_hitung:qty_bulat' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.qty * 10 <> trunc(NEW.qty * 10) THEN RAISE EXCEPTION 'ATURAN:baris_hitung:qty_pecahan' USING ERRCODE = 'PT422'; END IF;
  IF NOT (v_area ? NEW.area) THEN RAISE EXCEPTION 'ATURAN:baris_hitung:area' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- 2.3.43 hasil_opname (append-only)
CREATE OR REPLACE FUNCTION _cek_hasil_opname() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_jenis text;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  SELECT jenis INTO v_jenis FROM stok_opname o WHERE o.id = NEW.stok_opname_id AND o.toko_id = NEW.toko_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'ATURAN:hasil_opname:toko_opname' USING ERRCODE = 'PT422'; END IF;
  IF NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = NEW.barang_id AND b.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:hasil_opname:barang_toko' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.sumber NOT IN ('dihitung', 'tidak_dihitung_nol') THEN RAISE EXCEPTION 'ATURAN:hasil_opname:sumber' USING ERRCODE = 'PT422'; END IF;
  IF NEW.qty_hitung < 0 OR (NEW.sumber = 'tidak_dihitung_nol' AND NEW.qty_hitung <> 0) THEN
    RAISE EXCEPTION 'ATURAN:hasil_opname:qty_hitung' USING ERRCODE = 'PT422';
  END IF;
  IF v_jenis = 'awal' AND (NEW.qty_sistem IS NOT NULL OR NEW.selisih IS NOT NULL OR NEW.nilai_selisih IS NOT NULL) THEN
    RAISE EXCEPTION 'ATURAN:hasil_opname:awal' USING ERRCODE = 'PT422';
  END IF;
  IF v_jenis = 'stok' AND NOT (NEW.qty_sistem IS NOT NULL AND NEW.nilai_selisih IS NOT NULL
                               AND NEW.selisih IS NOT DISTINCT FROM NEW.qty_hitung - NEW.qty_sistem) THEN
    RAISE EXCEPTION 'ATURAN:hasil_opname:selisih' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.44 kategori_biaya (mutable). nama_kunci = _nama_kunci(nama), inlined (see the header).
CREATE OR REPLACE FUNCTION _cek_kategori_biaya() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF char_length(NEW.nama) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'ATURAN:kategori_biaya:nama' USING ERRCODE = 'PT422'; END IF;
  IF NEW.nama_kunci IS DISTINCT FROM lower(regexp_replace(btrim(NEW.nama, ' '), ' {2,}', ' ', 'g')) THEN
    RAISE EXCEPTION 'ATURAN:kategori_biaya:nama_kunci' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.45 kategori_mutasi_uang (append-only)
CREATE OR REPLACE FUNCTION _cek_kategori_mutasi_uang() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  -- the money row: same store, jenis 'biaya' or 'kas_keluar_lain' (MUTASI_BUKAN_BIAYA in the routine); [rev 3.49]
  -- never a cancellation (decision 345: it is read under the category of the expense it cancels)
  IF NOT EXISTS (SELECT 1 FROM mutasi_uang mu WHERE mu.id = NEW.mutasi_uang_id AND mu.toko_id = NEW.toko_id
                   AND mu.jenis IN ('biaya', 'kas_keluar_lain') AND mu.membalik_mutasi_id IS NULL) THEN
    RAISE EXCEPTION 'ATURAN:kategori_mutasi_uang:mutasi_uang' USING ERRCODE = 'PT422';
  END IF;
  -- the category (NULL = removed): same store, active
  IF NEW.kategori_biaya_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM kategori_biaya k WHERE k.id = NEW.kategori_biaya_id AND k.toko_id = NEW.toko_id AND k.aktif) THEN
    RAISE EXCEPTION 'ATURAN:kategori_mutasi_uang:kategori' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- 2.3.46 keputusan_ppn_masukan (append-only). "At most one active decision per document" is the
-- routine's (KEPUTUSAN_PPN_SUDAH_ADA, under the store lock).
CREATE OR REPLACE FUNCTION _cek_keputusan_ppn_masukan() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_toko uuid; v_flag boolean; v_supplier_pkp boolean; t record;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF (NEW.pembelian_id IS NULL) = (NEW.pembagian_ongkir_id IS NULL) THEN RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:dokumen' USING ERRCODE = 'PT422'; END IF;
  IF NEW.pembelian_id IS NOT NULL THEN
    SELECT toko_id, ppn_dapat_dikreditkan, supplier_pkp INTO v_toko, v_flag, v_supplier_pkp FROM pembelian WHERE id = NEW.pembelian_id;
  ELSE
    SELECT o.toko_id, o.ppn_dikreditkan, s.pkp INTO v_toko, v_flag, v_supplier_pkp
      FROM pembagian_ongkir o JOIN supplier s ON s.id = o.supplier_id WHERE o.id = NEW.pembagian_ongkir_id;
  END IF;
  IF v_toko IS DISTINCT FROM NEW.toko_id THEN RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:dokumen_toko' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis NOT IN ('dibebankan', 'dikreditkan', 'pembalikan') THEN RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:jenis' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jumlah NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:jumlah' USING ERRCODE = 'PT422'; END IF;
  IF char_length(btrim(NEW.alasan)) NOT BETWEEN 1 AND 200 THEN RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:alasan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.waktu) THEN RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis = 'pembalikan' THEN
    -- undoes a decision (not a reversal) on the same document
    SELECT jenis, pembelian_id, pembagian_ongkir_id, jumlah INTO t FROM keputusan_ppn_masukan WHERE id = NEW.membalik_keputusan_id;
    IF NOT FOUND OR t.jenis = 'pembalikan' OR t.pembelian_id IS DISTINCT FROM NEW.pembelian_id
       OR t.pembagian_ongkir_id IS DISTINCT FROM NEW.pembagian_ongkir_id THEN
      RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:pembalikan' USING ERRCODE = 'PT422';
    END IF;
    -- the opposite cost row: the undone decision's jumlah (4.6 putuskan_ppn_masukan step 5)
    IF NEW.jumlah <> t.jumlah THEN RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:pembalikan_jumlah' USING ERRCODE = 'PT422'; END IF;
  ELSE
    IF NEW.membalik_keputusan_id IS NOT NULL THEN RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:pembalikan' USING ERRCODE = 'PT422'; END IF;
    -- dibebankan only on a document whose own flag is creditable
    IF NEW.jenis = 'dibebankan' AND NOT v_flag THEN RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:dibebankan' USING ERRCODE = 'PT422'; END IF;
    -- dikreditkan only on a document whose own flag is not creditable and whose supplier is PKP
    IF NEW.jenis = 'dikreditkan' AND (v_flag OR NOT coalesce(v_supplier_pkp, false)) THEN
      RAISE EXCEPTION 'ATURAN:keputusan_ppn_masukan:dikreditkan' USING ERRCODE = 'PT422';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- [rev 3.45] 8.6 (2) aset_tetap (mutable). An opening asset (tanggal_perolehan before the store's mulai_jual)
-- may carry depreciation taken before that day; a bought one starts at 0. Released once.
CREATE OR REPLACE FUNCTION _cek_aset_tetap() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_mulai date;
BEGIN
  IF char_length(btrim(NEW.nama)) NOT BETWEEN 1 AND 100 OR char_length(NEW.nama) > 100 THEN
    RAISE EXCEPTION 'ATURAN:aset_tetap:nama' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.harga_perolehan NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:aset_tetap:harga_perolehan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.kelompok_fiskal NOT IN ('1', '2', '3', '4', 'bangunan_permanen', 'bangunan_tidak_permanen') THEN
    RAISE EXCEPTION 'ATURAN:aset_tetap:kelompok_fiskal' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.metode_fiskal NOT IN ('garis_lurus', 'saldo_menurun') THEN RAISE EXCEPTION 'ATURAN:aset_tetap:metode_fiskal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.kelompok_fiskal LIKE 'bangunan%' AND NEW.metode_fiskal <> 'garis_lurus' THEN
    RAISE EXCEPTION 'ATURAN:aset_tetap:metode_bangunan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.umur_komersial_bulan NOT BETWEEN 1 AND 1200 THEN RAISE EXCEPTION 'ATURAN:aset_tetap:umur_komersial_bulan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.akumulasi_komersial_awal NOT BETWEEN 0 AND NEW.harga_perolehan OR NEW.akumulasi_fiskal_awal NOT BETWEEN 0 AND NEW.harga_perolehan THEN
    RAISE EXCEPTION 'ATURAN:aset_tetap:akumulasi' USING ERRCODE = 'PT422';
  END IF;
  SELECT t.mulai_jual INTO v_mulai FROM toko t WHERE t.id = NEW.toko_id;
  IF NEW.tanggal_perolehan >= v_mulai AND (NEW.akumulasi_komersial_awal <> 0 OR NEW.akumulasi_fiskal_awal <> 0) THEN
    RAISE EXCEPTION 'ATURAN:aset_tetap:akumulasi_awal' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.tanggal_dilepas IS NULL) <> (NEW.harga_jual IS NULL) OR NEW.tanggal_dilepas < NEW.tanggal_perolehan
     OR NEW.harga_jual NOT BETWEEN 0 AND 9000000000000 THEN
    RAISE EXCEPTION 'ATURAN:aset_tetap:dilepas' USING ERRCODE = 'PT422';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.tanggal_dilepas IS NOT NULL
     AND (NEW.tanggal_dilepas IS DISTINCT FROM OLD.tanggal_dilepas OR NEW.harga_jual IS DISTINCT FROM OLD.harga_jual) THEN
    RAISE EXCEPTION 'ATURAN:aset_tetap:dilepas_sekali' USING ERRCODE = 'PT422';
  END IF;
  -- [rev 3.45] the money fields are fixed once a money row links the asset or it is released (simpan_aset_tetap
  -- refuses first: ASET_SUDAH_DIBAYAR)
  IF TG_OP = 'UPDATE'
     AND (NEW.harga_perolehan, NEW.tanggal_perolehan, NEW.kelompok_fiskal, NEW.metode_fiskal, NEW.umur_komersial_bulan,
          NEW.akumulasi_komersial_awal, NEW.akumulasi_fiskal_awal)
         IS DISTINCT FROM (OLD.harga_perolehan, OLD.tanggal_perolehan, OLD.kelompok_fiskal, OLD.metode_fiskal,
          OLD.umur_komersial_bulan, OLD.akumulasi_komersial_awal, OLD.akumulasi_fiskal_awal)
     AND (OLD.tanggal_dilepas IS NOT NULL OR EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.aset_tetap_id = NEW.id)) THEN
    RAISE EXCEPTION 'ATURAN:aset_tetap:terkunci' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- [rev 3.45] 8.6 (4) pinjaman (mutable). saldo_awal only on a loan dated before the store's mulai_jual;
-- The balance (saldo_awal + Σ its money rows) never below 0 (an edit of saldo_awal after repayments);
-- lunas only while it is 0.
CREATE OR REPLACE FUNCTION _cek_pinjaman() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_mulai date; v_sisa bigint;
BEGIN
  IF char_length(btrim(NEW.pemberi)) NOT BETWEEN 1 AND 100 OR char_length(NEW.pemberi) > 100 THEN
    RAISE EXCEPTION 'ATURAN:pinjaman:pemberi' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.saldo_awal NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:pinjaman:saldo_awal' USING ERRCODE = 'PT422'; END IF;
  SELECT t.mulai_jual INTO v_mulai FROM toko t WHERE t.id = NEW.toko_id;
  IF NEW.saldo_awal <> 0 AND NEW.tanggal >= v_mulai THEN RAISE EXCEPTION 'ATURAN:pinjaman:saldo_awal_baru' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:pinjaman:catatan' USING ERRCODE = 'PT422'; END IF;
  v_sisa := NEW.saldo_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.pinjaman_id = NEW.id), 0);
  IF v_sisa < 0 THEN RAISE EXCEPTION 'ATURAN:pinjaman:sisa' USING ERRCODE = 'PT422'; END IF;
  IF NEW.lunas AND v_sisa <> 0 THEN RAISE EXCEPTION 'ATURAN:pinjaman:lunas' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- [rev 3.45] 8.6 (5) saldo_awal_neraca (append-only): versi >= 1; one row per (store, versi) is the unique
-- index saldo_awal_neraca_toko_versi_uidx; the routine writes the store's last versi + 1 under the store lock.
CREATE OR REPLACE FUNCTION _cek_saldo_awal_neraca() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.saldo_bank NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:saldo_awal_neraca:saldo_bank' USING ERRCODE = 'PT422'; END IF;
  IF NEW.versi < 1 THEN RAISE EXCEPTION 'ATURAN:saldo_awal_neraca:versi' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- [rev 3.45] 8.6 (5) posisi_awal_lain (append-only): the lines of a version, same store.
CREATE OR REPLACE FUNCTION _cek_posisi_awal_lain() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM saldo_awal_neraca s WHERE s.id = NEW.saldo_awal_neraca_id AND s.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:posisi_awal_lain:toko' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.no_baris < 1 THEN RAISE EXCEPTION 'ATURAN:posisi_awal_lain:no_baris' USING ERRCODE = 'PT422'; END IF;
  IF NEW.jenis NOT IN ('piutang_lain', 'uang_muka', 'utang_lain', 'utang_pajak') THEN
    RAISE EXCEPTION 'ATURAN:posisi_awal_lain:jenis' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(btrim(NEW.nama)) NOT BETWEEN 1 AND 100 OR char_length(NEW.nama) > 100 THEN
    RAISE EXCEPTION 'ATURAN:posisi_awal_lain:nama' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jumlah NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:posisi_awal_lain:jumlah' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- [rev 3.48] 2.3.47 cek_faktur_masukan (append-only): a received ('diterima') faktur row of the same store, hasil
-- 'cocok' | 'beda', catatan <= 200 and required on 'beda' or while ada_selisih. That the row is the document's standing
-- faktur, and ada_selisih itself, are the routine's (under the store lock; _selisih_faktur is not called from here).
CREATE OR REPLACE FUNCTION _cek_cek_faktur_masukan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM faktur_masukan f WHERE f.id = NEW.faktur_masukan_id AND f.toko_id = NEW.toko_id AND f.jenis = 'diterima') THEN
    RAISE EXCEPTION 'ATURAN:cek_faktur_masukan:faktur' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.hasil NOT IN ('cocok', 'beda') THEN RAISE EXCEPTION 'ATURAN:cek_faktur_masukan:hasil' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:cek_faktur_masukan:catatan' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.hasil = 'beda' OR NEW.ada_selisih) AND coalesce(btrim(NEW.catatan), '') = '' THEN
    RAISE EXCEPTION 'ATURAN:cek_faktur_masukan:catatan_wajib' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- [rev 3.49] 2.3.48 pindah_uang (append-only, decision 339): a transfer of the store's own money between its office cash
-- and its drawer or bank account. dari and ke in (laci, kas, rekening), different, one of them kas (rule tempat);
-- jumlah 1..9e12; catatan <= 200; tanggal = tanggal_wib(dibuat_pada). Its two mutasi_uang rows are checked there
-- (rules pindah, pindah_header); the open session of a laci side and the kas balance are the routine's.
CREATE OR REPLACE FUNCTION _cek_pindah_uang() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.dari NOT IN ('laci', 'kas', 'rekening') OR NEW.ke NOT IN ('laci', 'kas', 'rekening') OR NEW.dari = NEW.ke
     OR 'kas' NOT IN (NEW.dari, NEW.ke) THEN
    RAISE EXCEPTION 'ATURAN:pindah_uang:tempat' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jumlah NOT BETWEEN 1 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:pindah_uang:jumlah' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:pindah_uang:catatan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.dibuat_pada) THEN RAISE EXCEPTION 'ATURAN:pindah_uang:tanggal' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- [rev 3.50] 2.3.49 pesanan_pembelian (append-only, decision 352): the number '<awalan_nota>-PO-<YYMM>-<n>' of the
-- store's prefix and the PO's month (n at least 3 digits, from 001); tanggal = tanggal_wib(dibuat_pada); catatan <= 200;
-- total 0..9e12 (the estimate; the routine computes it). That n is the month's next is the routine's (_nomor_po_berikut,
-- under the store lock; the unique index refuses a repeat).
CREATE OR REPLACE FUNCTION _cek_pesanan_pembelian() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  -- (awalan_nota is ^[A-Z0-9]{2,5}$, so it is safe inside the pattern)
  IF NEW.nomor !~ ('^' || (SELECT t.awalan_nota FROM toko t WHERE t.id = NEW.toko_id) || '-PO-' || to_char(NEW.tanggal, 'YYMM')
                   || '-([0-9]{3}|[1-9][0-9]{3,})$') OR NEW.nomor ~ '-000$' THEN
    RAISE EXCEPTION 'ATURAN:pesanan_pembelian:nomor' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.dibuat_pada) THEN RAISE EXCEPTION 'ATURAN:pesanan_pembelian:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:pesanan_pembelian:catatan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.total NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:pesanan_pembelian:total' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- [rev 3.50] 2.3.50 baris_pesanan_pembelian (append-only): the PO's store = the item's store; the unit is the item's;
-- urutan >= 1; qty > 0 with at most 3 decimals and the item's quantity rule (as baris_pembelian: whole when the item
-- takes no fractions, at most 1 decimal otherwise); [rev 3.50] (decision 360) isi > 0 (the unit's isi at the PO, a
-- snapshot as baris_pembelian.isi) and qty_dasar = qty * isi; harga_satuan 0..9e12.
CREATE OR REPLACE FUNCTION _cek_baris_pesanan_pembelian() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM pesanan_pembelian o WHERE o.id = NEW.po_id AND o.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:baris_pesanan_pembelian:po' USING ERRCODE = 'PT422';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = NEW.barang_id AND b.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:baris_pesanan_pembelian:barang_toko' USING ERRCODE = 'PT422';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM satuan_jual s WHERE s.id = NEW.satuan_jual_id AND s.barang_id = NEW.barang_id) THEN
    RAISE EXCEPTION 'ATURAN:baris_pesanan_pembelian:satuan_barang' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.urutan < 1 THEN RAISE EXCEPTION 'ATURAN:baris_pesanan_pembelian:urutan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.qty <= 0 OR NEW.isi <= 0 THEN RAISE EXCEPTION 'ATURAN:baris_pesanan_pembelian:qty' USING ERRCODE = 'PT422'; END IF;
  IF NEW.qty_dasar <> NEW.qty * NEW.isi THEN RAISE EXCEPTION 'ATURAN:baris_pesanan_pembelian:qty_dasar' USING ERRCODE = 'PT422'; END IF;
  IF NOT (SELECT b.qty_pecahan_boleh FROM barang b WHERE b.id = NEW.barang_id)
     AND (NEW.qty <> trunc(NEW.qty) OR NEW.qty_dasar <> trunc(NEW.qty_dasar)) THEN
    RAISE EXCEPTION 'ATURAN:baris_pesanan_pembelian:qty_bulat' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.qty * 10 <> trunc(NEW.qty * 10) THEN RAISE EXCEPTION 'ATURAN:baris_pesanan_pembelian:qty_pecahan' USING ERRCODE = 'PT422'; END IF;
  IF NEW.harga_satuan NOT BETWEEN 0 AND 9000000000000 THEN RAISE EXCEPTION 'ATURAN:baris_pesanan_pembelian:harga_satuan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- [rev 3.50] 2.3.51 kejadian_po (append-only): the PO's store; jenis in ('disetujui', 'ditolak', 'dibatalkan', 'ditutup');
-- po_akhir = po_id exactly on the three ending kinds (a PO ends once: kejadian_po_akhir_uidx); one decision only (no
-- 'ditolak' after 'disetujui'; a second 'disetujui' is refused by kejadian_po_po_jenis_uidx); no 'disetujui' after an
-- ending row; 'ditutup' only of an approved PO; catatan <= 200, required
-- on 'dibatalkan' and 'ditutup'. That a cancel comes before any receipt, and a close while open, are the routine's.
CREATE OR REPLACE FUNCTION _cek_kejadian_po() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.jenis NOT IN ('disetujui', 'ditolak', 'dibatalkan', 'ditutup') THEN RAISE EXCEPTION 'ATURAN:kejadian_po:jenis' USING ERRCODE = 'PT422'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pesanan_pembelian o WHERE o.id = NEW.po_id AND o.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_po:po' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.po_akhir IS DISTINCT FROM (CASE WHEN NEW.jenis IN ('ditolak', 'dibatalkan', 'ditutup') THEN NEW.po_id END) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_po:po_akhir' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'ditolak' AND EXISTS (SELECT 1 FROM kejadian_po k WHERE k.po_id = NEW.po_id AND k.jenis = 'disetujui') THEN
    RAISE EXCEPTION 'ATURAN:kejadian_po:keputusan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'disetujui' AND EXISTS (SELECT 1 FROM kejadian_po k WHERE k.po_akhir = NEW.po_id) THEN
    RAISE EXCEPTION 'ATURAN:kejadian_po:sudah_berakhir' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jenis = 'ditutup' AND NOT EXISTS (SELECT 1 FROM kejadian_po k WHERE k.po_id = NEW.po_id AND k.jenis = 'disetujui') THEN
    RAISE EXCEPTION 'ATURAN:kejadian_po:ditutup' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.jenis IN ('dibatalkan', 'ditutup') AND coalesce(btrim(NEW.catatan), '') = '') OR char_length(NEW.catatan) > 200 THEN
    RAISE EXCEPTION 'ATURAN:kejadian_po:catatan' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- [rev 3.51] 2.3.52 karyawan (mutable, decision 373): nama 1..100 after trimming spaces; jabatan NULL or 1..60 after
-- trimming; gaji_pokok and uang_hadir_per_hari 0..9e12; catatan <= 200; the store never changes (rule toko; the guard
-- lists no toko_id either).
CREATE OR REPLACE FUNCTION _cek_karyawan() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.toko_id IS DISTINCT FROM OLD.toko_id THEN RAISE EXCEPTION 'ATURAN:karyawan:toko' USING ERRCODE = 'PT422'; END IF;
  IF char_length(btrim(NEW.nama)) NOT BETWEEN 1 AND 100 OR char_length(NEW.nama) > 100 THEN
    RAISE EXCEPTION 'ATURAN:karyawan:nama' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.jabatan IS NOT NULL AND (char_length(btrim(NEW.jabatan)) NOT BETWEEN 1 AND 60 OR char_length(NEW.jabatan) > 60) THEN
    RAISE EXCEPTION 'ATURAN:karyawan:jabatan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.gaji_pokok NOT BETWEEN 0 AND 9000000000000 OR NEW.uang_hadir_per_hari NOT BETWEEN 0 AND 9000000000000 THEN
    RAISE EXCEPTION 'ATURAN:karyawan:jumlah' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:karyawan:catatan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- [rev 3.52] 2.3.55 proyek (mutable, decision 385): nama 1..80 after trimming spaces; nama_kunci = _nama_kunci(nama),
-- inlined (see the header); the tukang is never Umum and never changes (rule tukang; the guard lists no tukang_id
-- either); pemilik_rumah NULL or <= 80, alamat NULL or <= 200, catatan NULL or <= 200.
CREATE OR REPLACE FUNCTION _cek_proyek() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.tukang_id IS DISTINCT FROM OLD.tukang_id THEN RAISE EXCEPTION 'ATURAN:proyek:tukang' USING ERRCODE = 'PT422'; END IF;
  IF NEW.tukang_id = '00000000-0000-0000-0000-000000000001' THEN RAISE EXCEPTION 'ATURAN:proyek:umum' USING ERRCODE = 'PT422'; END IF;
  IF char_length(btrim(NEW.nama)) NOT BETWEEN 1 AND 80 OR char_length(NEW.nama) > 80 THEN
    RAISE EXCEPTION 'ATURAN:proyek:nama' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.nama_kunci IS DISTINCT FROM lower(regexp_replace(btrim(NEW.nama, ' '), ' {2,}', ' ', 'g')) THEN
    RAISE EXCEPTION 'ATURAN:proyek:nama_kunci' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.pemilik_rumah) > 80 THEN RAISE EXCEPTION 'ATURAN:proyek:pemilik_rumah' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.alamat) > 200 THEN RAISE EXCEPTION 'ATURAN:proyek:alamat' USING ERRCODE = 'PT422'; END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:proyek:catatan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- [rev 3.53] 2.3.56 bayar_komisi (append-only, decisions 389-391): the recipient is never Umum (rule umum); bruto
-- 1..9e12, dasar_persen 0..100, tarif_bp 0..10000, kode_objek NULL or <= 20 (rule potongan); pph21 =
-- bagi_bulat(bruto x dasar_persen x tarif_bp, 1,000,000), inlined (potong_komisi, 0100), and neto = bruto - pph21 >= 1
-- (rule pph21); tempat laci | kas | rekening, a session of the same store exactly on laci (rules tempat, sesi); tanggal
-- = tanggal_wib(dibuat_pada) (rule tanggal); a nota of the same store that names this recipient (rule nota); the name
-- snapshot 1..100; nomor_identitas needs jenis_identitas, and pph21 > 0 needs a 16-digit npwp or nik (rule identitas);
-- catatan NULL or <= 200.
CREATE OR REPLACE FUNCTION _cek_bayar_komisi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NEW.penerima_id = '00000000-0000-0000-0000-000000000001' THEN RAISE EXCEPTION 'ATURAN:bayar_komisi:umum' USING ERRCODE = 'PT422'; END IF;
  IF NEW.bruto NOT BETWEEN 1 AND 9000000000000 OR NEW.dasar_persen NOT BETWEEN 0 AND 100 OR NEW.tarif_bp NOT BETWEEN 0 AND 10000
     OR char_length(NEW.kode_objek) > 20 THEN
    RAISE EXCEPTION 'ATURAN:bayar_komisi:potongan' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.pph21 IS DISTINCT FROM bagi_bulat(NEW.bruto::numeric * NEW.dasar_persen * NEW.tarif_bp, 1000000)
     OR NEW.neto IS DISTINCT FROM NEW.bruto - NEW.pph21 OR NEW.neto < 1 THEN
    RAISE EXCEPTION 'ATURAN:bayar_komisi:pph21' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.tempat NOT IN ('laci', 'kas', 'rekening') THEN RAISE EXCEPTION 'ATURAN:bayar_komisi:tempat' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.sesi_kas_id IS NOT NULL) <> (NEW.tempat = 'laci')
     OR (NEW.sesi_kas_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sesi_kas s WHERE s.id = NEW.sesi_kas_id AND s.toko_id = NEW.toko_id)) THEN
    RAISE EXCEPTION 'ATURAN:bayar_komisi:sesi' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.tanggal IS DISTINCT FROM tanggal_wib(NEW.dibuat_pada) THEN RAISE EXCEPTION 'ATURAN:bayar_komisi:tanggal' USING ERRCODE = 'PT422'; END IF;
  IF NEW.nota_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM nota n WHERE n.id = NEW.nota_id AND n.toko_id = NEW.toko_id AND n.komisi_penerima_id = NEW.penerima_id) THEN
    RAISE EXCEPTION 'ATURAN:bayar_komisi:nota' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.penerima_nama) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'ATURAN:bayar_komisi:penerima_nama' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.nomor_identitas IS NOT NULL AND NEW.jenis_identitas IS NULL)
     OR (NEW.pph21 > 0 AND NOT (NEW.jenis_identitas IN ('npwp', 'nik') AND coalesce(NEW.nomor_identitas ~ '^[0-9]{16}$', false))) THEN
    RAISE EXCEPTION 'ATURAN:bayar_komisi:identitas' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:bayar_komisi:catatan' USING ERRCODE = 'PT422'; END IF;
  RETURN NEW;
END $$;

-- [rev 3.51] 2.3.53 slip_gaji (append-only, decision 374): the employee of the same store (rule karyawan); periode
-- 'YYYY-MM', not before '2026-12' and not after the month after the WIB month of dibuat_pada (rule periode); the number
-- '<awalan_nota>-GJ-<YYMM of periode>-<n>' (n at least 3 digits, from 001; rule nomor); hari_kerja 0..31 (rule
-- hari_kerja), hari_hadir 0..hari_kerja (rule hari_hadir); every typed amount 0..9e12 (rule jumlah); uang_kehadiran =
-- hari_hadir * uang_hadir_per_hari (rule uang_kehadiran); total = gaji_pokok + uang_kehadiran + insentif + tambahan -
-- potongan - pph21 (rule total) and not below 0 (rule total_minus); a note (not blank, <= 200) when tambahan or
-- potongan is above 0, and <= 200 always (rules tambahan_catatan, potongan_catatan); catatan <= 200; one active slip
-- per employee and period: no other slip of the employee and period without a slip_gaji_batal row (rule aktif, the
-- backstop of SLIP_GAJI_SUDAH_ADA; the routine checks it under the store lock). That n is the period's next is the
-- routine's (_nomor_slip_berikut; the unique index refuses a repeat).
CREATE OR REPLACE FUNCTION _cek_slip_gaji() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_hari date;
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM karyawan k WHERE k.id = NEW.karyawan_id AND k.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji:karyawan' USING ERRCODE = 'PT422';
  END IF;
  v_hari := tanggal_wib(NEW.dibuat_pada);
  IF NEW.periode !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR NEW.periode < '2026-12'
     OR NEW.periode > to_char(date_trunc('month', v_hari) + interval '1 month', 'YYYY-MM') THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji:periode' USING ERRCODE = 'PT422';
  END IF;
  -- (awalan_nota is ^[A-Z0-9]{2,5}$, so it is safe inside the pattern)
  IF NEW.nomor !~ ('^' || (SELECT t.awalan_nota FROM toko t WHERE t.id = NEW.toko_id) || '-GJ-'
                   || substr(NEW.periode, 3, 2) || substr(NEW.periode, 6, 2) || '-([0-9]{3}|[1-9][0-9]{3,})$')
     OR NEW.nomor ~ '-000$' THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji:nomor' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.hari_kerja NOT BETWEEN 0 AND 31 THEN RAISE EXCEPTION 'ATURAN:slip_gaji:hari_kerja' USING ERRCODE = 'PT422'; END IF;
  IF NEW.hari_hadir NOT BETWEEN 0 AND NEW.hari_kerja THEN RAISE EXCEPTION 'ATURAN:slip_gaji:hari_hadir' USING ERRCODE = 'PT422'; END IF;
  IF NEW.gaji_pokok NOT BETWEEN 0 AND 9000000000000 OR NEW.uang_hadir_per_hari NOT BETWEEN 0 AND 9000000000000
     OR NEW.insentif NOT BETWEEN 0 AND 9000000000000 OR NEW.tambahan NOT BETWEEN 0 AND 9000000000000
     OR NEW.potongan NOT BETWEEN 0 AND 9000000000000 OR NEW.pph21 NOT BETWEEN 0 AND 9000000000000 THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji:jumlah' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.uang_kehadiran IS DISTINCT FROM NEW.hari_hadir::bigint * NEW.uang_hadir_per_hari THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji:uang_kehadiran' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.total IS DISTINCT FROM NEW.gaji_pokok + NEW.uang_kehadiran + NEW.insentif + NEW.tambahan - NEW.potongan - NEW.pph21 THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji:total' USING ERRCODE = 'PT422';
  END IF;
  IF NEW.total < 0 THEN RAISE EXCEPTION 'ATURAN:slip_gaji:total_minus' USING ERRCODE = 'PT422'; END IF;
  IF (NEW.tambahan > 0 AND coalesce(btrim(NEW.tambahan_catatan), '') = '') OR char_length(NEW.tambahan_catatan) > 200 THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji:tambahan_catatan' USING ERRCODE = 'PT422';
  END IF;
  IF (NEW.potongan > 0 AND coalesce(btrim(NEW.potongan_catatan), '') = '') OR char_length(NEW.potongan_catatan) > 200 THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji:potongan_catatan' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(NEW.catatan) > 200 THEN RAISE EXCEPTION 'ATURAN:slip_gaji:catatan' USING ERRCODE = 'PT422'; END IF;
  IF EXISTS (SELECT 1 FROM slip_gaji s WHERE s.karyawan_id = NEW.karyawan_id AND s.periode = NEW.periode AND s.id <> NEW.id
               AND NOT EXISTS (SELECT 1 FROM slip_gaji_batal b WHERE b.slip_gaji_id = s.id)) THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji:aktif' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- [rev 3.51] 2.3.54 slip_gaji_batal (append-only, decision 375): the slip of the same store (rule slip); alasan 1..200
-- after trimming (rule alasan). One per slip through slip_gaji_batal_slip_uidx. Whether a paid slip may be cancelled
-- (and by whom) is the routine's. [rev 3.51] (decision 380) A paid slip is cancelled only after its payment's mirror
-- row is written (rule dibayar): no cancelled slip keeps its money out.
CREATE OR REPLACE FUNCTION _cek_slip_gaji_batal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM slip_gaji s WHERE s.id = NEW.slip_gaji_id AND s.toko_id = NEW.toko_id) THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji_batal:slip' USING ERRCODE = 'PT422';
  END IF;
  IF EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.slip_gaji_dibayar = NEW.slip_gaji_id
               AND NOT EXISTS (SELECT 1 FROM mutasi_uang c WHERE c.membalik_mutasi_id = u.id)) THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji_batal:dibayar' USING ERRCODE = 'PT422';
  END IF;
  IF char_length(btrim(NEW.alasan)) NOT BETWEEN 1 AND 200 OR char_length(NEW.alasan) > 200 THEN
    RAISE EXCEPTION 'ATURAN:slip_gaji_batal:alasan' USING ERRCODE = 'PT422';
  END IF;
  RETURN NEW;
END $$;

-- [rev 3.49] (decision 349) The pair rule of a transfer: at COMMIT every pindah_uang header has exactly its two
-- mutasi_uang rows, kind 'pindah', same store: one on dari with -jumlah and one on ke with +jumlah; else
-- ATURAN:pindah_uang:pasangan. A row rule cannot see this (the action writes the header first and its rows after), so
-- it is a deferred constraint trigger (DEFERRABLE INITIALLY DEFERRED, AFTER INSERT, per row) on both tables:
-- pindah_uang_pasangan (every header) and mutasi_uang_pindah_pasangan (rows naming a header). Inside a transaction
-- SET CONSTRAINTS ALL IMMEDIATE runs it at once (the tests do). Not a _cek_<t>() (those are the BEFORE row rules, one
-- per table) and not a guard: tools/lib/kosongkan.mjs disables it with the other user triggers (DISABLE TRIGGER USER).
-- [Builder decision] SECURITY DEFINER (search_path pinned): a deferred trigger runs at COMMIT, outside the action's
-- SECURITY DEFINER entry, as the login itself (the writer, or route C's login, which reads no table, 4.1); as the
-- owner the check reads both tables whoever commits. A trigger function cannot be called directly, and 0980 leaves no
-- one EXECUTE on it.
CREATE OR REPLACE FUNCTION _pasangan_pindah_uang() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_id uuid; h record; v_baris int; v_tempat int;
BEGIN
  IF TG_TABLE_NAME = 'pindah_uang' THEN v_id := NEW.id; ELSE v_id := NEW.pindah_uang_id; END IF;   -- (a CASE would read both fields)
  SELECT p.id, p.toko_id, p.dari, p.ke, p.jumlah INTO h FROM pindah_uang p WHERE p.id = v_id;
  -- v_baris: every row naming the header; v_tempat: the distinct places among the rows that match it exactly
  SELECT count(*), count(DISTINCT u.tempat) FILTER (WHERE u.jenis = 'pindah' AND u.toko_id = h.toko_id
           AND ((u.tempat = h.dari AND u.jumlah = -h.jumlah) OR (u.tempat = h.ke AND u.jumlah = h.jumlah)))
    INTO v_baris, v_tempat
    FROM mutasi_uang u WHERE u.pindah_uang_id = v_id;
  IF h.id IS NULL OR v_baris <> 2 OR v_tempat <> 2 THEN
    RAISE EXCEPTION 'ATURAN:pindah_uang:pasangan' USING ERRCODE = 'PT422';
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS pindah_uang_pasangan ON pindah_uang;
CREATE CONSTRAINT TRIGGER pindah_uang_pasangan AFTER INSERT ON pindah_uang DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION _pasangan_pindah_uang();
DROP TRIGGER IF EXISTS mutasi_uang_pindah_pasangan ON mutasi_uang;
CREATE CONSTRAINT TRIGGER mutasi_uang_pindah_pasangan AFTER INSERT ON mutasi_uang DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.pindah_uang_id IS NOT NULL) EXECUTE FUNCTION _pasangan_pindah_uang();

-- Attach <t>_cek to every managed table (all but the hand-written ones), and pin each _cek_<t>()'s search_path
-- (CREATE OR REPLACE above resets it, so it is set again on every run).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'toko', 'pengaturan_pajak', 'pengguna', 'keanggotaan_toko', 'penghitung_nota', 'barang', 'barang_toqoo',
    'satuan_jual', 'harga', 'pelanggan', 'syarat_pelanggan_toko', 'piutang_awal', 'nota', 'baris_nota',
    'pembayaran', 'kejadian_nota', 'nota_ditahan', 'lapisan_stok', 'mutasi_stok', 'sesi_kas', 'mutasi_uang',
    'permintaan_aksi', 'permintaan_persetujuan', 'log_audit', 'daftar_galat', 'antrian_cetak', 'batch_saldo_awal',
    'supplier', 'syarat_supplier_toko', 'pembelian', 'baris_pembelian', 'faktur_masukan', 'pembagian_ongkir',
    'baris_pembagian_ongkir', 'penyelesaian_stok', 'pembayaran_supplier', 'alokasi_utang_supplier', 'stok_opname',
    'kejadian_opname', 'tautan_hitung', 'baris_hitung', 'hasil_opname', 'kategori_biaya', 'kategori_mutasi_uang',
    'keputusan_ppn_masukan', 'aset_tetap', 'pinjaman', 'saldo_awal_neraca', 'posisi_awal_lain',
    'cek_faktur_masukan',   -- [rev 3.48]
    'pindah_uang',   -- [rev 3.49]
    'pesanan_pembelian', 'baris_pesanan_pembelian', 'kejadian_po',   -- [rev 3.50]
    'karyawan', 'slip_gaji', 'slip_gaji_batal',   -- [rev 3.51]
    'proyek',   -- [rev 3.52]
    'bayar_komisi'] LOOP   -- [rev 3.53]
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_cek', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION %I()', t || '_cek', t, '_cek_' || t);
    EXECUTE format('ALTER FUNCTION %I() SET search_path = public, pg_temp', '_cek_' || t);
  END LOOP;
END $$;
