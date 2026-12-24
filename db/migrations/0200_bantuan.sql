-- 0200_bantuan.sql: the action matrix and the shared helpers of 4.3 (spec 4.1, 4.3, 4.5, Appendix B).
--   _matriks_aksi, _aksi_dikenal, _peran_boleh, _jalur_boleh, _aksi_rahasia   the 4.5 matrix
--   _cek_pemanggil, _peran_di                                                  membership and role
--   _kunci_toko                                                                the store lock
--   _nomor_nota_berikut, _pengaturan_pajak_berlaku, _harga_berlaku, [rev 3.52] _harga_dasar_komisi,
--   _saldo_tempo, _dibayar, _ambil_stok_fifo                                   the 4.3 algorithms
--   _audit, _catat_galat                                                       the two logs
-- None reads the clock: every time comes from ctx (4.1). Every function here is owner-only (0980), except
-- _saldo_tempo, which is on the writer's allowlist for the view SQL (STABLE, read-only, no lock).
-- Re-runnable: CREATE OR REPLACE FUNCTION only.

-- The 4.5 catalogue in one list: action, roles (_peran_boleh), routes (_jalur_boleh).
-- Role sets: J = kasir, kasir_senior, pemilik; S = kasir_senior, pemilik; P = pemilik.
-- Route sets: D = A, B, C, T; SV = S, T; TL = T; H = H, T.
-- [Builder decision] One VALUES list read by the three IMMUTABLE functions, instead of three CASE
-- expressions that could drift apart; packages/kontrak/src/aksi.ts holds the same list (kontrak.test.ts).
-- [Builder decision] The four purchase actions that a kasir_senior may enter when the store's
-- pembelian_oleh_senior is set (4.6 Roles) list {pemilik, kasir_senior}: _cek_pemanggil lets a senior
-- through and the body refuses PERAN_TIDAK_BOLEH while the switch is off (their bodies come with 4.6).
-- [rev 3.47] (decisions 328, 330) admin is listed on the purchase actions it may run where the store's admin_penuh is on
-- (_cek_senior_pembelian refuses PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'} elsewhere) and on minta_persetujuan, where
-- _aksi_minta_persetujuan lets it ask for the purchase kinds only. It is on no till action.
-- [Builder decision] The two jalur-H actions list no role: _cek_tautan replaces _cek_pemanggil (4.9).
-- [Builder decision, PIN phase 7.4] simpan_pin and catat_coba_pin (J, SV) are the PIN function's two writes
-- to rahasia_pengguna. They replace the native SimpanHashPin operation of 7.4: rahasia_pengguna's guard
-- refuses a write outside a routine (pos.rutin), and no connector operation may set pos.rutin (lint, 9),
-- so the hash and the wrong-try counter are written by actions sent through AjukanAksiServer (jalur S).
CREATE OR REPLACE FUNCTION _matriks_aksi()
RETURNS TABLE (aksi text, peran text[], jalur text[])
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT m.aksi, m.peran, m.jalur FROM (VALUES
    ('simpan_nota',                  '{kasir,kasir_senior,pemilik}'::text[], '{A,B,C,T}'::text[]),
    ('buka_sesi_kas',                '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('tutup_sesi_kas',               '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('catat_kas_masuk',              '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('catat_kas_keluar',             '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('setor_bank',                   '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('terima_pembayaran_tempo',      '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('tahan_nota',                   '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('lanjutkan_nota_ditahan',       '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('minta_cetak',                  '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('tandai_cetak',                 '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('minta_persetujuan',      '{kasir,kasir_senior,pemilik,admin}', '{A,B,C,T}'),
    ('putuskan_persetujuan',         '{kasir_senior,pemilik}',       '{S,T}'),
    ('koreksi_nota',                 '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('batalkan_nota',                '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('simpan_nota_kertas',           '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('sesuaikan_stok',               '{kasir_senior,pemilik}',       '{A,B,C,T}'),
    ('muat_saldo_awal',              '{pemilik}',                    '{T}'),
    ('simpan_toko',                  '{pemilik}',                    '{A,B,C,T}'),
    ('catat_coretax',                '{pemilik}',                    '{A,B,C,T}'),
    ('tambah_pengaturan_pajak',      '{pemilik}',                    '{A,B,C,T}'),
    ('simpan_barang',                '{pemilik}',                    '{A,B,C,T}'),
    ('ubah_harga',                   '{pemilik}',                    '{A,B,C,T}'),
    ('impor_barang',                 '{pemilik}',                    '{A,B,C,T}'),
    ('simpan_pelanggan',             '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('simpan_syarat_pelanggan',      '{pemilik}',                    '{A,B,C,T}'),
    ('simpan_proyek',                '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),   -- [rev 3.52] (decision 385): never admin
    ('impor_pelanggan',              '{pemilik}',                    '{A,B,C,T}'),
    ('ubah_keanggotaan',             '{pemilik}',                    '{A,B,C,T}'),
    ('simpan_pengguna',              '{pemilik}',                    '{S,T}'),
    ('simpan_keranjang',             '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),
    ('simpan_supplier',        '{pemilik,admin}',                    '{A,B,C,T}'),
    ('simpan_syarat_supplier', '{pemilik,admin}',                    '{A,B,C,T}'),
    ('impor_supplier',               '{pemilik}',                    '{A,B,C,T}'),
    ('simpan_pembelian',       '{kasir_senior,pemilik,admin}',       '{A,B,C,T}'),
    ('catat_faktur_masukan',   '{kasir_senior,pemilik,admin}',       '{A,B,C,T}'),
    ('cek_faktur_masukan',     '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.48] (decision 335)
    ('simpan_po',              '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.50] (decision 354)
    ('putuskan_po',                  '{pemilik}',                    '{A,B,C,T}'),   -- [rev 3.50] (decision 354)
    ('batalkan_po',            '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.50] (decision 354)
    ('tutup_po',               '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.50] (decision 354)
    ('koreksi_pembelian',            '{pemilik}',                    '{A,B,C,T}'),
    ('batalkan_pembelian',           '{pemilik}',                    '{A,B,C,T}'),
    ('simpan_pembagian_ongkir',      '{kasir_senior,pemilik,admin}',       '{A,B,C,T}'),
    ('batalkan_pembagian_ongkir',    '{pemilik}',                    '{A,B,C,T}'),
    ('kaitkan_kas_pembelian',        '{pemilik}',                    '{A,B,C,T}'),
    ('bayar_supplier',         '{kasir_senior,pemilik,admin}',       '{A,B,C,T}'),
    ('batalkan_pembayaran_supplier', '{pemilik}',                    '{A,B,C,T}'),
    ('mulai_opname',                 '{pemilik}',                    '{A,B,C,T}'),
    ('buat_tautan_hitung',           '{pemilik}',                    '{S,T}'),
    ('tarik_tautan_hitung',          '{pemilik}',                    '{A,B,C,T}'),
    ('buka_tautan_hitung',           '{}',                           '{H,T}'),
    ('kirim_hitung',                 '{}',                           '{H,T}'),
    ('kirim_hitung_pc',              '{kasir,kasir_senior,pemilik}', '{A,B,C,T}'),   -- [rev 3.21] (decision 291)
    ('tutup_hitung_opname',          '{pemilik}',                    '{A,B,C,T}'),
    ('setujui_opname',               '{pemilik}',                    '{A,B,C,T}'),
    ('batalkan_opname',              '{pemilik}',                    '{A,B,C,T}'),
    ('simpan_kategori_biaya',  '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.49] + admin (decision 346)
    ('tandai_kategori_biaya',  '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.49] + admin (decision 346)
    ('catat_biaya',            '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.49] (decision 343)
    ('batalkan_biaya',               '{pemilik}',                    '{A,B,C,T}'),   -- [rev 3.49] (decision 345)
    ('simpan_karyawan',        '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.51] (decision 372): any admin, no admin_penuh
    ('simpan_slip_gaji',       '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.51] (decision 372)
    ('batalkan_slip_gaji',     '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.51] (decision 375)
    ('bayar_gaji',             '{pemilik,admin}',                    '{A,B,C,T}'),   -- [rev 3.51] (decisions 378, 379): the admin always with the owner's approval
    ('bayar_komisi',           '{kasir,kasir_senior,pemilik}',       '{A,B,C,T}'),   -- [rev 3.53] (decision 391): never admin; kas and rekening the owner's only (checked in the body)
    ('batalkan_bayar_komisi',  '{pemilik}',                          '{A,B,C,T}'),   -- [rev 3.53] (decision 392)
    ('putuskan_ppn_masukan',         '{pemilik}',                    '{A,B,C,T}'),
    ('catat_uang_pemilik',            '{pemilik}',                    '{A,B,C,T}'),   -- [rev 3.45] (decision 325)
    ('pindah_uang',      '{kasir,kasir_senior,pemilik}',              '{A,B,C,T}'),   -- [rev 3.49] (decision 339); + kasir, kasir_senior laci->kas only (decision 348)
    ('simpan_aset_tetap',             '{pemilik}',                    '{A,B,C,T}'),   -- [rev 3.45] (decision 325)
    ('lepas_aset_tetap',              '{pemilik}',                    '{A,B,C,T}'),   -- [rev 3.45] (decision 325)
    ('simpan_pinjaman',               '{pemilik}',                    '{A,B,C,T}'),   -- [rev 3.45] (decision 325)
    ('simpan_saldo_awal_neraca',      '{pemilik}',                    '{A,B,C,T}'),   -- [rev 3.45] (decision 325)
    ('simpan_pin',                   '{kasir,kasir_senior,pemilik}', '{S,T}'),
    ('catat_coba_pin',               '{kasir,kasir_senior,pemilik}', '{S,T}')
  ) AS m(aksi, peran, jalur)
$$;

CREATE OR REPLACE FUNCTION _aksi_dikenal(p_aksi text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(EXISTS (SELECT 1 FROM _matriks_aksi() m WHERE m.aksi = p_aksi), false)
$$;

CREATE OR REPLACE FUNCTION _peran_boleh(p_aksi text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce((SELECT m.peran FROM _matriks_aksi() m WHERE m.aksi = p_aksi), '{}'::text[])
$$;

CREATE OR REPLACE FUNCTION _jalur_boleh(p_aksi text) RETURNS text[]
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce((SELECT m.jalur FROM _matriks_aksi() m WHERE m.aksi = p_aksi), '{}'::text[])
$$;

-- Actions whose payload is never stored (permintaan_aksi.muatan and daftar_galat.muatan keep the 2.3.26
-- stub): simpan_pin carries the peppered PIN hash, which belongs in rahasia_pengguna only (2.3.5).
-- A replay compares the stubs (equal payloads give equal sha256).
CREATE OR REPLACE FUNCTION _aksi_rahasia(p_aksi text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(p_aksi = 'simpan_pin', false)
$$;

-- The active role of an active user in an active store; NULL when any of the three is missing or off.
CREATE OR REPLACE FUNCTION _peran_di(p_uid text, p_toko uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT k.peran
    FROM keanggotaan_toko k
    JOIN pengguna p ON p.uid = k.pengguna_uid AND p.aktif
    JOIN toko t ON t.id = k.toko_id AND t.aktif
   WHERE k.pengguna_uid = p_uid AND k.toko_id = p_toko AND k.aktif
$$;

-- Caller check (4.3), the first statement of every action body; returns the caller's role.
-- [Builder decision] Every refusal carries rincian.toko_id (the store checked), so the error log of a
-- two-store cart lands on the store that refused (4.2 step 4). A uid starting 'tautan:' (a count link,
-- 7.6) is never a user: PENGGUNA_TIDAK_DIKENAL.
CREATE OR REPLACE FUNCTION _cek_pemanggil(ctx jsonb, p_toko uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := coalesce(p_toko, (ctx ->> 'toko_id')::uuid);
  v_uid text := ctx ->> 'uid';
  v_aksi text := ctx ->> 'aksi';
  v_aktif boolean;
  v_peran text;
  v_r jsonb := jsonb_build_object('toko_id', v_toko);
BEGIN
  SELECT t.aktif INTO v_aktif FROM toko t WHERE t.id = v_toko;                       -- 1
  IF NOT FOUND THEN PERFORM _tolak('TOKO_TIDAK_DIKENAL', v_r); END IF;
  IF NOT v_aktif THEN PERFORM _tolak('TOKO_NONAKTIF', v_r); END IF;
  IF v_uid IS NULL OR v_uid LIKE 'tautan:%'                                           -- 2
     OR NOT EXISTS (SELECT 1 FROM pengguna p WHERE p.uid = v_uid AND p.aktif) THEN
    PERFORM _tolak('PENGGUNA_TIDAK_DIKENAL', v_r);
  END IF;
  SELECT k.peran INTO v_peran FROM keanggotaan_toko k                                 -- 3
   WHERE k.pengguna_uid = v_uid AND k.toko_id = v_toko AND k.aktif;
  IF NOT FOUND THEN PERFORM _tolak('BUKAN_ANGGOTA', v_r); END IF;
  IF NOT (v_peran = ANY (_peran_boleh(v_aksi))) THEN                                  -- 4
    PERFORM _tolak('PERAN_TIDAK_BOLEH', v_r || jsonb_build_object('peran', v_peran, 'aksi', v_aksi));
  END IF;
  RETURN v_peran;                                                                     -- 5
END $$;

-- [rev 3.56] (decision 416) The row twin of an advisory lock (kunci_urut, 0020; spec 2.3.57 and 4.3 "Stale
-- snapshots"): called by the lock helpers once they HOLD the lock (p_kelas, p_kunci), at every isolation level,
-- so a READ COMMITTED holder leaves its mark for the others too. It counts the row up. Under REPEATABLE READ or
-- SERIALIZABLE a caller whose snapshot is older than the newest count (another holder committed after the
-- snapshot was taken; the wait check of the lock helpers cannot see that when the lock was free again) fails
-- here with 40001 "could not serialize access due to concurrent update": the upsert finds a row version its
-- snapshot cannot see, whether that version was inserted or updated. _proses_aksi re-raises it, unlogged, and
-- the device resends (4.2). The ON CONFLICT form is needed: a plain INSERT would answer 23505 for a first row.
-- The guard of kunci_urut wants a routine (pos.rutin); a caller outside one (a tool that takes the store locks
-- before it calls its routines, a test) is given the helper's own name for this one statement.
CREATE OR REPLACE FUNCTION _kunci_urut(p_kelas integer, p_kunci integer) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v_luar boolean := coalesce(current_setting('pos.rutin', true), '') = '';
BEGIN
  IF v_luar THEN PERFORM set_config('pos.rutin', '_kunci_urut', true); END IF;
  INSERT INTO kunci_urut AS k (kelas, kunci, urut) VALUES (p_kelas, p_kunci, 1)
  ON CONFLICT (kelas, kunci) DO UPDATE SET urut = k.urut + 1;
  IF v_luar THEN PERFORM set_config('pos.rutin', '', true); END IF;
END $$;

-- Store lock (4.3), step 2 of the fixed lock order. Under REPEATABLE READ or SERIALIZABLE a call that
-- waited fails with 40001 (its snapshot predates the holder's commit), re-raised by _proses_aksi, unlogged;
-- the device resends (4.2, E3/E4). [Builder decision] Raised on the wait itself, so every routine behaves
-- as simpan_nota does at the counter upsert, not only the ones that reach an ON CONFLICT.
-- [rev 3.56] (decision 416) A call that did NOT wait can be stale as well (the holder committed between this
-- call's snapshot and its lock): _kunci_urut stops it. The wait check stays: it answers earlier and says why.
CREATE OR REPLACE FUNCTION _kunci_toko(p_toko uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT pg_try_advisory_xact_lock(7102, hashtext(p_toko::text)) THEN
    PERFORM pg_advisory_xact_lock(7102, hashtext(p_toko::text));
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION USING ERRCODE = 'serialization_failure',
        MESSAGE = 'could not serialize access: the store was busy';
    END IF;
  END IF;
  PERFORM _kunci_urut(7102, hashtext(p_toko::text));
END $$;

-- Next nota number (4.3): {nomor, nomor_urut}. Called after every check, under the store lock.
-- [rev 3.9] (decision 232) A number already held by a nota of the store (exactly, as nota_toko_nomor_uidx
-- compares) is passed over and the counter moves on, as _nomor_pengganti does: a number taken by any other
-- path never blocks the till (BENTROK_DATA on every later sale of the day).
CREATE OR REPLACE FUNCTION _nomor_nota_berikut(p_toko uuid, p_tanggal date, p_awalan text, p_waktu timestamptz)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_n int; v_nomor text;
BEGIN
  LOOP
    INSERT INTO penghitung_nota AS c (toko_id, tanggal, nomor_terakhir, diubah_pada)
    VALUES (p_toko, p_tanggal, 1, p_waktu)
    ON CONFLICT (toko_id, tanggal) DO UPDATE SET nomor_terakhir = c.nomor_terakhir + 1, diubah_pada = EXCLUDED.diubah_pada
    RETURNING nomor_terakhir INTO v_n;
    v_nomor := p_awalan || '-' || to_char(p_tanggal, 'YYMMDD') || '-'
            || CASE WHEN v_n < 1000 THEN lpad(v_n::text, 3, '0') ELSE v_n::text END;   -- lpad would truncate 4 digits
    EXIT WHEN NOT EXISTS (SELECT 1 FROM nota WHERE toko_id = p_toko AND nomor = v_nomor);
  END LOOP;
  RETURN jsonb_build_object('nomor', v_nomor, 'nomor_urut', v_n);
END $$;

-- Effective tax settings (4.3): NULL when none (the caller refuses PENGATURAN_PAJAK_TIDAK_ADA).
CREATE OR REPLACE FUNCTION _pengaturan_pajak_berlaku(p_toko uuid, p_tanggal date) RETURNS pengaturan_pajak
LANGUAGE sql STABLE AS $$
  SELECT * FROM pengaturan_pajak
   WHERE toko_id = p_toko AND berlaku_mulai <= p_tanggal
   ORDER BY berlaku_mulai DESC, dibuat_pada DESC
   LIMIT 1
$$;

-- Price lookup with Standar fallback (4.3): {harga, tingkat_dipakai, pakai_standar, harga_id}.
CREATE OR REPLACE FUNCTION _harga_berlaku(p_satuan_jual uuid, p_tingkat text, p_waktu timestamptz) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v_h harga;
BEGIN
  SELECT * INTO v_h FROM harga
   WHERE satuan_jual_id = p_satuan_jual AND tingkat = p_tingkat AND dibuat_pada <= p_waktu
   ORDER BY dibuat_pada DESC LIMIT 1;                                                 -- 1
  IF FOUND AND v_h.harga IS NOT NULL THEN
    RETURN jsonb_build_object('harga', v_h.harga, 'tingkat_dipakai', p_tingkat, 'pakai_standar', false, 'harga_id', v_h.id);
  END IF;
  IF p_tingkat <> 'standar' THEN                                                      -- 2
    SELECT * INTO v_h FROM harga
     WHERE satuan_jual_id = p_satuan_jual AND tingkat = 'standar' AND dibuat_pada <= p_waktu
     ORDER BY dibuat_pada DESC LIMIT 1;
    IF FOUND AND v_h.harga IS NOT NULL THEN
      RETURN jsonb_build_object('harga', v_h.harga, 'tingkat_dipakai', 'standar', 'pakai_standar', true, 'harga_id', v_h.id);
    END IF;
  END IF;
  PERFORM _tolak('HARGA_TIDAK_ADA', jsonb_build_object('satuan_jual_id', p_satuan_jual));   -- 3
  RETURN NULL;
END $$;

-- [rev 3.52] (decision 383) The commission recipient's price of a selling unit at a tier and an instant: the rules of
-- _harga_berlaku (the newest row of that tier at p_waktu; else the newest Standar row), but NULL instead of the
-- HARGA_TIDAK_ADA refusal when the unit has no price at all (step 14: that line then gives no difference).
CREATE OR REPLACE FUNCTION _harga_dasar_komisi(p_satuan_jual uuid, p_tingkat text, p_waktu timestamptz) RETURNS bigint
LANGUAGE plpgsql STABLE AS $$
DECLARE v_h harga;
BEGIN
  SELECT * INTO v_h FROM harga
   WHERE satuan_jual_id = p_satuan_jual AND tingkat = p_tingkat AND dibuat_pada <= p_waktu
   ORDER BY dibuat_pada DESC LIMIT 1;
  IF FOUND AND v_h.harga IS NOT NULL THEN RETURN v_h.harga; END IF;
  IF p_tingkat <> 'standar' THEN
    SELECT * INTO v_h FROM harga
     WHERE satuan_jual_id = p_satuan_jual AND tingkat = 'standar' AND dibuat_pada <= p_waktu
     ORDER BY dibuat_pada DESC LIMIT 1;
    IF FOUND AND v_h.harga IS NOT NULL THEN RETURN v_h.harga; END IF;
  END IF;
  RETURN NULL;
END $$;

-- Tempo balances (4.3). On the writer's allowlist (view SQL): STABLE, SECURITY INVOKER, read-only, no lock.
-- Nota of the customer in the store that has not ended (no kejadian_nota with nota_akhir = nota.id), other
-- than p_kecuali: sisa = Σ pada_nota tempo − Σ pelunasan; each piutang_awal: jumlah − Σ pelunasan.
-- saldo = Σ sisa; saldo_lewat = Σ sisa where jatuh_tempo < p_tanggal and sisa > 0.
CREATE OR REPLACE FUNCTION _saldo_tempo(p_toko uuid, p_pelanggan uuid, p_tanggal date, p_kecuali uuid DEFAULT NULL)
RETURNS TABLE (saldo bigint, saldo_lewat bigint)
LANGUAGE sql STABLE AS $$
  WITH sisa AS (
    SELECT n.jatuh_tempo,
           coalesce((SELECT sum(b.jumlah) FROM pembayaran b
                      WHERE b.nota_id = n.id AND b.jenis = 'pada_nota' AND b.metode = 'tempo'), 0)
         - coalesce((SELECT sum(b.jumlah) FROM pembayaran b
                      WHERE b.nota_id = n.id AND b.jenis = 'pelunasan'), 0) AS sisa
      FROM nota n
     WHERE n.toko_id = p_toko AND n.pelanggan_id = p_pelanggan
       AND n.id IS DISTINCT FROM p_kecuali
       AND NOT EXISTS (SELECT 1 FROM kejadian_nota k WHERE k.nota_akhir = n.id)
    UNION ALL
    SELECT a.jatuh_tempo,
           a.jumlah - coalesce((SELECT sum(b.jumlah) FROM pembayaran b
                                 WHERE b.piutang_awal_id = a.id AND b.jenis = 'pelunasan'), 0)
      FROM piutang_awal a
     WHERE a.toko_id = p_toko AND a.pelanggan_id = p_pelanggan
  )
  SELECT coalesce(sum(s.sisa), 0)::bigint,
         coalesce(sum(s.sisa) FILTER (WHERE s.jatuh_tempo < p_tanggal AND s.sisa > 0), 0)::bigint
    FROM sisa s
$$;

-- Paid amount of a nota (2.3.16): pada_nota tunai/transfer + pindahan + pelunasan − pengembalian.
CREATE OR REPLACE FUNCTION _dibayar(p_nota uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(CASE
           WHEN b.jenis = 'pada_nota' AND b.metode IN ('tunai', 'transfer') THEN b.jumlah
           WHEN b.jenis IN ('pindahan', 'pelunasan') THEN b.jumlah
           WHEN b.jenis = 'pengembalian' THEN -b.jumlah
           ELSE 0 END), 0)::bigint
    FROM pembayaran b WHERE b.nota_id = p_nota
$$;

-- FIFO out of the item's layers with a below-zero open movement at the provisional cost (4.3).
-- Returns {nilai, peringatan}. p_qty in base units, > 0. Every cost is the layer's effective cost
-- biaya_satuan + biaya_tambahan (3.7). p_rujukan: {hasil_opname_id, persetujuan_id, alasan} for
-- outflows that are not sales. The caller holds the store lock (4.3 lock order step 4: layers FOR UPDATE).
-- [Builder decision] toko_id of each movement is the item's own store (barang.toko_id), so a two-store
-- cart's store-2 lines post on store 2 whatever ctx.toko_id is.
CREATE OR REPLACE FUNCTION _ambil_stok_fifo(ctx jsonb, p_barang uuid, p_qty numeric, p_jenis text,
                                            p_nota uuid, p_baris uuid, p_rujukan jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_uid text := ctx ->> 'uid';
  v_pid uuid := (ctx ->> 'permintaan_id')::uuid;
  v_toko uuid; v_kode text;
  v_sisa numeric := p_qty; v_ambil numeric; v_e bigint; v_nilai bigint; v_total bigint := 0; v_biaya bigint;
  v_peringatan jsonb := '[]'::jsonb;
  v_opname uuid := _m_uuid_aman(p_rujukan, 'hasil_opname_id');
  v_setuju uuid := _m_uuid_aman(p_rujukan, 'persetujuan_id');
  v_alasan text := p_rujukan ->> 'alasan';
  v_l lapisan_stok;
BEGIN
  SELECT b.toko_id, b.kode INTO v_toko, v_kode FROM barang b WHERE b.id = p_barang;
  FOR v_l IN SELECT * FROM lapisan_stok
              WHERE barang_id = p_barang AND qty_sisa > 0
              ORDER BY tanggal_masuk, dibuat_pada, id FOR UPDATE LOOP
    EXIT WHEN v_sisa = 0;
    v_ambil := least(v_sisa, v_l.qty_sisa);
    UPDATE lapisan_stok SET qty_sisa = qty_sisa - v_ambil WHERE id = v_l.id;
    v_e := v_l.biaya_satuan + v_l.biaya_tambahan;                                   -- effective cost now
    v_nilai := bagi_bulat(v_ambil * 1000 * v_e, 1000);
    INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
        biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, baris_pembelian_id,
        batch_saldo_awal_id, hasil_opname_id, membalik_mutasi_id, persetujuan_id, alasan, retur_toqoo,
        dibuat_oleh, permintaan_aksi_id, dibuat_pada)
    VALUES (gen_random_uuid(), v_toko, p_barang, v_l.id, v_tanggal, v_waktu, p_jenis, -v_ambil,
        v_e, -v_nilai, false, false, p_nota, p_baris, NULL,
        NULL, v_opname, NULL, v_setuju, v_alasan, false,
        v_uid, v_pid, v_waktu);
    v_total := v_total + v_nilai; v_sisa := v_sisa - v_ambil;
  END LOOP;
  IF v_sisa > 0 THEN                                                                -- sold below zero
    v_biaya := _biaya_terakhir(p_barang);                                          -- last known cost (4.7)
    IF v_biaya IS NULL THEN
      v_biaya := 0;
      v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('kode', 'BIAYA_TIDAK_DIKETAHUI',
        'pesan', pesan_kode('BIAYA_TIDAK_DIKETAHUI'), 'rincian', jsonb_build_object('barang_id', p_barang, 'kode', v_kode)));
    END IF;
    v_nilai := bagi_bulat(v_sisa * 1000 * v_biaya, 1000);
    INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
        biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, baris_pembelian_id,
        batch_saldo_awal_id, hasil_opname_id, membalik_mutasi_id, persetujuan_id, alasan, retur_toqoo,
        dibuat_oleh, permintaan_aksi_id, dibuat_pada)
    VALUES (gen_random_uuid(), v_toko, p_barang, NULL, v_tanggal, v_waktu, p_jenis, -v_sisa,
        v_biaya, -v_nilai, true, true, p_nota, p_baris, NULL,
        NULL, v_opname, NULL, v_setuju, v_alasan, false,
        v_uid, v_pid, v_waktu);
    v_total := v_total + v_nilai;
    v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('kode', 'STOK_MINUS',
      'pesan', pesan_kode('STOK_MINUS'), 'rincian', jsonb_build_object('barang_id', p_barang, 'kode', v_kode,
      'kurang', v_sisa::text)));
  END IF;
  RETURN jsonb_build_object('nilai', v_total, 'peringatan', v_peringatan);
END $$;

-- Stock back into layers and the settlement of sales below zero (4.7). Called only from action bodies, under
-- the store lock; layers are locked FOR UPDATE per item in FIFO order (4.3 step 4). The 4.6 "last guard":
-- _kembali_ke_lapisan, _balik_terbuka and _selesaikan_stok_minus refuse ATURAN_DILANGGAR {aturan:
-- 'lapisan_dibalik'} to raise or take from the layer of a reversed purchase line (_balik_pembelian, 0450,
-- is the only writer that raises such a layer, before emptying it in the same action).

-- Is this layer the layer of a reversed purchase line? (STABLE, no lock; not on the writer's allowlist.)
CREATE OR REPLACE FUNCTION _lapisan_dibalik(p_lapisan uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM baris_pembelian bp JOIN pembelian r ON r.membalik_pembelian_id = bp.pembelian_id
                  WHERE bp.lapisan_stok_id = p_lapisan)
$$;

-- The effective cost of the item's newest layer (used-up layers count) that is not the layer of a reversed
-- purchase line [rev 3.1, review R-E19], NULL when none (4.7). The provisional cost of an open movement
-- (_ambil_stok_fifo) and of found goods in a count (4.9). On the writer's allowlist (view SQL): STABLE,
-- SECURITY INVOKER, read-only, no lock, plain tables only.
-- [rev 3.20] (decision 290) Layers tied on (tanggal_masuk, dibuat_pada), as the lines of one purchase are, give the
-- one with the highest effective cost; id is only the last tie-break. VBiayaTerakhirBarang orders the same way.
CREATE OR REPLACE FUNCTION _biaya_terakhir(p_barang uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT l.biaya_satuan + l.biaya_tambahan FROM lapisan_stok l
   WHERE l.barang_id = p_barang
     AND NOT EXISTS (SELECT 1 FROM baris_pembelian bp JOIN pembelian r ON r.membalik_pembelian_id = bp.pembelian_id
                      WHERE bp.lapisan_stok_id = l.id)
   ORDER BY l.tanggal_masuk DESC, l.dibuat_pada DESC, l.biaya_satuan + l.biaya_tambahan DESC, l.id DESC LIMIT 1
$$;

-- The stock of an item at an instant (4.7, 4.9 step 5): Σ mutasi_stok.qty with waktu <= p_waktu, 0 when none.
-- On the writer's allowlist (view SQL): STABLE, SECURITY INVOKER, read-only, no lock, plain tables only.
CREATE OR REPLACE FUNCTION _stok_pada(p_barang uuid, p_waktu timestamptz) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(m.qty), 0)::numeric FROM mutasi_stok m WHERE m.barang_id = p_barang AND m.waktu <= p_waktu
$$;

-- The value _ambil_stok_fifo would post for taking p_qty of the item now (4.7 [rev 3.1, reviews R-E3/R-E10]),
-- as a positive amount: the layers with qty_sisa > 0 in FIFO order at their effective cost, each part
-- bagi_bulat(part × 1000 × cost, 1000), and any rest at coalesce(_biaya_terakhir, 0), rounded the same way.
-- 0 for p_qty <= 0. On the writer's allowlist (VTinjauOpname): STABLE, read-only, takes no lock; the caller
-- that posts afterwards (setujui_opname) holds the layers' locks itself.
CREATE OR REPLACE FUNCTION _nilai_fifo_pratinjau(p_barang uuid, p_qty numeric) RETURNS bigint
LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_sisa numeric := coalesce(p_qty, 0); v_ambil numeric; v_total bigint := 0; v_l record;
BEGIN
  IF v_sisa <= 0 THEN RETURN 0; END IF;
  FOR v_l IN SELECT l.qty_sisa, l.biaya_satuan + l.biaya_tambahan AS biaya FROM lapisan_stok l
              WHERE l.barang_id = p_barang AND l.qty_sisa > 0
              ORDER BY l.tanggal_masuk, l.dibuat_pada, l.id LOOP
    EXIT WHEN v_sisa = 0;
    v_ambil := least(v_sisa, v_l.qty_sisa);
    v_total := v_total + bagi_bulat(v_ambil * 1000 * v_l.biaya, 1000);
    v_sisa := v_sisa - v_ambil;
  END LOOP;
  IF v_sisa > 0 THEN
    v_total := v_total + bagi_bulat(v_sisa * 1000 * coalesce(_biaya_terakhir(p_barang), 0), 1000);
  END IF;
  RETURN v_total;
END $$;

-- A new layer (4.7): qty_masuk = qty_sisa = p_qty, biaya_tambahan 0, tanggal_masuk = ctx.tanggal, the item's
-- own store. Returns its id.
CREATE OR REPLACE FUNCTION _buat_lapisan(ctx jsonb, p_barang uuid, p_qty numeric, p_biaya bigint, p_sumber text,
                                         p_batch uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO lapisan_stok (id, toko_id, barang_id, batch_saldo_awal_id, qty_masuk, qty_sisa, biaya_satuan, biaya_tambahan,
                            sumber, tanggal_masuk, dibuat_pada)
  SELECT v_id, b.toko_id, p_barang, p_batch, p_qty, p_qty, p_biaya, 0, p_sumber, (ctx ->> 'tanggal')::date,
         (ctx ->> 'waktu')::timestamptz
    FROM barang b WHERE b.id = p_barang;
  RETURN v_id;
END $$;

-- The incoming movement of a new layer (4.7): qty = qty_masuk at the layer's cost; references from p_rujukan
-- (baris_pembelian_id, hasil_opname_id, batch_saldo_awal_id, persetujuan_id, alasan, and retur_toqoo, a JSON
-- boolean that only sesuaikan_stok 'tambah' sets: goods sold in Toqoo before the first selling day and
-- brought back, 4.5; false when absent). Returns its id.
CREATE OR REPLACE FUNCTION _mutasi_masuk(ctx jsonb, p_lapisan uuid, p_jenis text, p_rujukan jsonb) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_l lapisan_stok; v_id uuid := gen_random_uuid();
  v_r jsonb := coalesce(p_rujukan, '{}'::jsonb);
BEGIN
  SELECT * INTO v_l FROM lapisan_stok WHERE id = p_lapisan;
  INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
      biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, baris_pembelian_id,
      batch_saldo_awal_id, hasil_opname_id, membalik_mutasi_id, persetujuan_id, alasan, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_l.toko_id, v_l.barang_id, v_l.id, (ctx ->> 'tanggal')::date, v_waktu, p_jenis, v_l.qty_masuk,
      v_l.biaya_satuan, bagi_bulat(v_l.qty_masuk * 1000 * v_l.biaya_satuan, 1000), false, false, NULL, NULL,
      _m_uuid_aman(v_r, 'baris_pembelian_id'),
      _m_uuid_aman(v_r, 'batch_saldo_awal_id'), _m_uuid_aman(v_r, 'hasil_opname_id'), NULL,
      _m_uuid_aman(v_r, 'persetujuan_id'), v_r ->> 'alasan',
      CASE WHEN jsonb_typeof(v_r -> 'retur_toqoo') = 'boolean' THEN (v_r ->> 'retur_toqoo')::boolean ELSE false END,
      ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  RETURN v_id;
END $$;

-- _buat_lapisan + _mutasi_masuk (adjustment plus, count plus, opening load). The caller then runs
-- _selesaikan_stok_minus for the item. Returns the layer's id.
CREATE OR REPLACE FUNCTION _masuk_lapisan(ctx jsonb, p_barang uuid, p_qty numeric, p_biaya bigint, p_jenis text,
                                          p_rujukan jsonb) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_l uuid;
BEGIN
  v_l := _buat_lapisan(ctx, p_barang, p_qty, p_biaya,
           CASE p_jenis WHEN 'saldo_awal' THEN 'saldo_awal' WHEN 'opname' THEN 'opname' WHEN 'pembelian' THEN 'pembelian'
                        ELSE 'penyesuaian' END,
           _m_uuid_aman(p_rujukan, 'batch_saldo_awal_id'));
  PERFORM _mutasi_masuk(ctx, v_l, p_jenis, p_rujukan);
  RETURN v_l;
END $$;

-- The effective cost of a layer (3.7): biaya_satuan + biaya_tambahan.
CREATE OR REPLACE FUNCTION _biaya_lapisan(p_l lapisan_stok) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$ SELECT p_l.biaya_satuan + p_l.biaya_tambahan $$;

-- The open quantity of an outgoing open movement: -qty - Σ settlements, 0 once a movement reverses it.
-- On the writer's allowlist (view SQL): STABLE, SECURITY INVOKER, read-only, no lock.
CREATE OR REPLACE FUNCTION _sisa_terbuka(p_mutasi uuid) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM mutasi_stok r WHERE r.membalik_mutasi_id = m.id) THEN 0::numeric
              ELSE (-m.qty - coalesce((SELECT sum(p.qty) FROM penyelesaian_stok p WHERE p.mutasi_stok_id = m.id), 0))::numeric END
    FROM mutasi_stok m WHERE m.id = p_mutasi AND m.terbuka AND m.qty < 0
$$;

-- The reversal of an outgoing layer movement (Koreksi, Batalkan): the units go back into their own layer, at
-- the layer's effective cost now. The reversing movement carries the nota and line of the reversed one, so
-- the HPP of 4.7 (movements with a nota line) nets it out. Returns the new movement's id.
CREATE OR REPLACE FUNCTION _kembali_ke_lapisan(ctx jsonb, p_mutasi mutasi_stok, p_jenis text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_l lapisan_stok; v_q numeric := abs(p_mutasi.qty); v_e bigint; v_id uuid := gen_random_uuid();
BEGIN
  IF p_mutasi.terbuka OR p_mutasi.qty >= 0 OR p_mutasi.lapisan_stok_id IS NULL THEN
    PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'kembali_ke_lapisan', 'mutasi_stok_id', p_mutasi.id));
  END IF;
  SELECT * INTO v_l FROM lapisan_stok WHERE id = p_mutasi.lapisan_stok_id FOR UPDATE;
  IF _lapisan_dibalik(v_l.id) THEN
    PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'lapisan_dibalik', 'lapisan_stok_id', v_l.id));
  END IF;
  UPDATE lapisan_stok SET qty_sisa = qty_sisa + v_q WHERE id = v_l.id;
  v_e := _biaya_lapisan(v_l);
  INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
      biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, baris_pembelian_id,
      batch_saldo_awal_id, hasil_opname_id, membalik_mutasi_id, persetujuan_id, alasan, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, p_mutasi.toko_id, p_mutasi.barang_id, v_l.id, (ctx ->> 'tanggal')::date, v_waktu, p_jenis, v_q,
      v_e, bagi_bulat(v_q * 1000 * v_e, 1000), false, false, p_mutasi.nota_id, p_mutasi.baris_nota_id, NULL,
      NULL, NULL, p_mutasi.id, NULL, NULL, false,
      ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  RETURN v_id;
END $$;

-- The reversal of an open outgoing movement m (a sale below zero being corrected or cancelled), 4.7:
-- 1. every settlement of m is undone, one balik_stok_minus row per unreversed stok_minus row (the row rule
--    wants qty = -(the settled qty), so each is undone whole), newest first per layer, layers in ascending
--    FIFO order; each layer gets its units back;
-- 2. the reversing open movement (+|qty| at m's provisional cost, terbuka, no layer).
-- Returns the reversing movement's id.
CREATE OR REPLACE FUNCTION _balik_terbuka(ctx jsonb, p_mutasi mutasi_stok, p_jenis text) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_r record; v_l lapisan_stok; v_e bigint; v_hpp bigint; v_id uuid := gen_random_uuid();
BEGIN
  IF NOT p_mutasi.terbuka OR p_mutasi.qty >= 0 THEN
    PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'balik_terbuka', 'mutasi_stok_id', p_mutasi.id));
  END IF;
  FOR v_r IN SELECT p.id, p.lapisan_stok_id, p.qty FROM penyelesaian_stok p
               JOIN lapisan_stok l ON l.id = p.lapisan_stok_id
              WHERE p.mutasi_stok_id = p_mutasi.id AND p.jenis = 'stok_minus'
                AND NOT EXISTS (SELECT 1 FROM penyelesaian_stok r WHERE r.membalik_penyelesaian_id = p.id)
              ORDER BY l.tanggal_masuk, l.dibuat_pada, l.id, p.dibuat_pada DESC, p.id DESC LOOP
    SELECT * INTO v_l FROM lapisan_stok WHERE id = v_r.lapisan_stok_id FOR UPDATE;
    IF _lapisan_dibalik(v_l.id) THEN
      PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'lapisan_dibalik', 'lapisan_stok_id', v_l.id));
    END IF;
    UPDATE lapisan_stok SET qty_sisa = qty_sisa + v_r.qty WHERE id = v_l.id;
    v_e := _biaya_lapisan(v_l);
    v_hpp := -bagi_bulat(v_r.qty * 1000 * (v_e - p_mutasi.biaya_satuan), 1000);
    INSERT INTO penyelesaian_stok (id, toko_id, barang_id, jenis, mutasi_stok_id, lapisan_stok_id, qty,
        biaya_sementara, biaya_sebenarnya, nilai_hpp, nilai_stok, membalik_penyelesaian_id, baris_pembagian_ongkir_id,
        ongkir_satuan, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
    VALUES (gen_random_uuid(), p_mutasi.toko_id, p_mutasi.barang_id, 'balik_stok_minus', p_mutasi.id, v_l.id, -v_r.qty,
        p_mutasi.biaya_satuan, v_e, v_hpp, -v_hpp, v_r.id, NULL,
        NULL, v_tanggal, v_waktu, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  END LOOP;
  INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
      biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, baris_pembelian_id,
      batch_saldo_awal_id, hasil_opname_id, membalik_mutasi_id, persetujuan_id, alasan, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, p_mutasi.toko_id, p_mutasi.barang_id, NULL, v_tanggal, v_waktu, p_jenis, abs(p_mutasi.qty),
      p_mutasi.biaya_satuan, abs(p_mutasi.nilai), true, true, p_mutasi.nota_id, p_mutasi.baris_nota_id, NULL,
      NULL, NULL, p_mutasi.id, NULL, NULL, false,
      ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  RETURN v_id;
END $$;

-- The settlement of sales below zero (4.7, the exact algorithm): the item's open movements with quantity
-- still uncovered, oldest first, against its layers with qty_sisa > 0 in FIFO order. Returns
-- [{mutasi_stok_id, qty, nilai_hpp}].
CREATE OR REPLACE FUNCTION _selesaikan_stok_minus(ctx jsonb, p_barang uuid) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_m mutasi_stok; v_l lapisan_stok; v_sisa numeric; v_q numeric; v_e bigint; v_hpp bigint;
  v_hasil jsonb := '[]'::jsonb;
BEGIN
  FOR v_m IN SELECT m.* FROM mutasi_stok m
              WHERE m.barang_id = p_barang AND m.terbuka AND m.qty < 0
                AND NOT EXISTS (SELECT 1 FROM mutasi_stok r WHERE r.membalik_mutasi_id = m.id)
              ORDER BY m.waktu, m.id LOOP
    v_sisa := -v_m.qty - coalesce((SELECT sum(p.qty) FROM penyelesaian_stok p WHERE p.mutasi_stok_id = v_m.id), 0);
    CONTINUE WHEN v_sisa = 0;
    FOR v_l IN SELECT * FROM lapisan_stok WHERE barang_id = p_barang AND qty_sisa > 0
                ORDER BY tanggal_masuk, dibuat_pada, id FOR UPDATE LOOP
      EXIT WHEN v_sisa = 0;
      IF _lapisan_dibalik(v_l.id) THEN
        PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'lapisan_dibalik', 'lapisan_stok_id', v_l.id));
      END IF;
      v_q := least(v_sisa, v_l.qty_sisa);
      v_e := _biaya_lapisan(v_l);
      v_hpp := bagi_bulat(v_q * 1000 * (v_e - v_m.biaya_satuan), 1000);
      UPDATE lapisan_stok SET qty_sisa = qty_sisa - v_q WHERE id = v_l.id;
      INSERT INTO penyelesaian_stok (id, toko_id, barang_id, jenis, mutasi_stok_id, lapisan_stok_id, qty,
          biaya_sementara, biaya_sebenarnya, nilai_hpp, nilai_stok, membalik_penyelesaian_id, baris_pembagian_ongkir_id,
          ongkir_satuan, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
      VALUES (gen_random_uuid(), v_m.toko_id, p_barang, 'stok_minus', v_m.id, v_l.id, v_q,
          v_m.biaya_satuan, v_e, v_hpp, -v_hpp, NULL, NULL,
          NULL, v_tanggal, v_waktu, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
      v_sisa := v_sisa - v_q;
      v_hasil := v_hasil || jsonb_build_array(jsonb_build_object('mutasi_stok_id', v_m.id, 'qty', v_q::text, 'nilai_hpp', v_hpp));
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM lapisan_stok WHERE barang_id = p_barang AND qty_sisa > 0);
  END LOOP;
  RETURN v_hasil;
END $$;

-- Audit entry (4.3): one log_audit row; uid, aksi, jalur, kunci, permintaan_aksi_id and waktu from ctx.
CREATE OR REPLACE FUNCTION _audit(ctx jsonb, p_toko uuid, p_tabel text, p_rekaman text,
                                  p_sebelum jsonb, p_sesudah jsonb) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO log_audit (id, toko_id, uid, aksi, tabel, rekaman_id, sebelum, sesudah, jalur, kunci,
                         permintaan_aksi_id, waktu)
  VALUES (gen_random_uuid(), p_toko, ctx ->> 'uid', ctx ->> 'aksi', p_tabel, p_rekaman, p_sebelum, p_sesudah,
          ctx ->> 'jalur', (ctx ->> 'kunci')::uuid, (ctx ->> 'permintaan_id')::uuid, (ctx ->> 'waktu')::timestamptz);
END $$;

-- Error log that survives a refusal (4.3): called only at the outer level of _proses_aksi.
CREATE OR REPLACE FUNCTION _catat_galat(p_toko uuid, p_uid text, p_aksi text, p_kunci uuid, p_jalur text,
    p_jenis text, p_kode text, p_pesan text, p_rincian jsonb, p_sqlstate text, p_muatan jsonb,
    p_permintaan uuid, p_waktu timestamptz) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_id uuid := gen_random_uuid();
BEGIN
  INSERT INTO daftar_galat (id, toko_id, uid, aksi, kunci, jalur, jenis, kode, pesan, rincian, sqlstate,
                            muatan, permintaan_aksi_id, waktu)
  VALUES (v_id, p_toko, p_uid, p_aksi, p_kunci, p_jalur, p_jenis, p_kode, p_pesan, p_rincian, p_sqlstate,
          p_muatan, p_permintaan, p_waktu);
  RETURN v_id;
END $$;
