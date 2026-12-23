-- 0430_aksi_stok.sql: the stock adjustment and the opening load (spec 4.5 rows "by Sat 26 Dec", 4.7):
-- sesuaikan_stok and muat_saldo_awal, on the 4.7 helpers of 0200_bantuan.sql.
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx; the
-- one payload date read is muat_saldo_awal's batch tanggal (jalur T only, section 9), with the Piutang awal
-- rows' tanggal_asal and jatuh_tempo stored as facts (decision 134).
--
-- Shapes ([Builder decision] where the spec names only the fields):
--   * sesuaikan_stok reads its payload through the _m_* readers, then takes the store lock, then checks the
--     store's opening stock (4.6 step 4a), the item (of this store, else BARANG_TIDAK_DITEMUKAN: another
--     store's item reads as not found), the quantity rule (2.1 rule 7, base units, isi 1), then writes, then
--     uses the approval (4.5 "Approval use": the use is the last check, as koreksi_nota does);
--   * muat_saldo_awal reads the batch fields and every row, takes the store lock, refuses BATCH_SUDAH_DIMUAT
--     (and SESI_SUDAH_PERNAH_ADA for modal_awal), then collects every row error before it writes anything
--     (BARIS_TIDAK_VALID {baris: [{no, kolom}]}, every failing row at once), then the codes that name rows of
--     another kind (BARANG_TOKO_LAIN, PELANGGAN_TIDAK_DITEMUKAN, PELANGGAN_NONAKTIF), then the control totals (TOTAL_KONTROL_BEDA),
--     and only then writes. A JSON value of the wrong type or a missing required field is MUATAN_TIDAK_VALID
--     {kolom: 'baris[i].<field>'} (the tool's bug, not the owner's data); a value the owner typed that the
--     rules refuse is BARIS_TIDAK_VALID.

-- sesuaikan_stok (4.5, 4.7): {barang_id, arah: 'tambah'|'kurang', qty, alasan, biaya_satuan|null,
-- retur_toqoo (default false), persetujuan_id}, qty in base units.
-- [Builder decision] persetujuan_id is required of every caller, pemilik included (as Koreksi and Batalkan:
-- every adjustment carries an approval row and shows in the closing). The approval is of kind
-- penyesuaian_stok; its rincian {barang_id, arah, qty, retur_toqoo} is compared with the payload at use
-- (_pakai_persetujuan keys barang_id, arah, qty, retur_toqoo [rev 3.9]) and its decider must be pemilik of the
-- store at use (key oleh_pemilik); nilai_banding is 0 (the senior limit never applies: only pemilik decides this kind, and the
-- value is cost, which a senior does not see).
-- [Builder decision] biaya_satuan sent by a kasir_senior is PERAN_TIDAK_BOLEH {kolom: 'biaya_satuan'} (also
-- with kurang); sent by pemilik with kurang it is MUATAN_TIDAK_VALID {kolom: 'biaya_satuan'}; retur_toqoo
-- true with kurang is MUATAN_TIDAK_VALID {kolom: 'retur_toqoo'}. A blank alasan is ALASAN_WAJIB.
-- [rev 3.9] (decision 231) An adjustment never goes below zero: a kurang above the stock on hand (Σ of the
-- item's layers' qty_sisa; 0 when it is already below zero) is STOK_TIDAK_CUKUP {barang_id, kode, butuh,
-- tersedia}, whatever the store's stok_minus setting, so an adjustment never writes an open movement (an open
-- part settled later would book HPP with no sale behind it). Missing goods beyond the stock are a stock count.
-- [rev 3.9] (decision 236) _cek_masa_terbuka(toko, ctx.tanggal) after the store lock (4.6; a no-op until Phase 3).
-- [Builder decision] The answer's movements carry biaya_satuan and nilai, and the STOK_MINUS_DISELESAIKAN
-- warning its nilai_hpp, only when the caller is pemilik (only the owner sees cost, proposal 5).
CREATE OR REPLACE FUNCTION _aksi_sesuaikan_stok(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_pid uuid := (ctx ->> 'permintaan_id')::uuid;
  v_peran text; v_id uuid; v_arah text; v_qty numeric; v_alasan text; v_biaya bigint; v_retur boolean; v_setuju uuid;
  v_b barang; v_x jsonb; v_peringatan jsonb := '[]'; v_r jsonb; v_q numeric; v_hpp bigint; v_mutasi jsonb;
  v_pemilik boolean; v_ada numeric;
BEGIN
  v_peran := _cek_pemanggil(ctx);                                                          -- 1
  v_pemilik := v_peran = 'pemilik';
  PERFORM _m_versi(m, 1);                                                                  -- 2
  v_id := _m_uuid(m, 'barang_id', true, 'barang_id');
  v_arah := _m_pilihan(m, 'arah', true, 'arah', ARRAY['tambah', 'kurang']);
  v_qty := _m_qty(m, 'qty', 'qty');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  v_biaya := _m_uang(m, 'biaya_satuan', false, 'biaya_satuan', 0, 9000000000000);
  v_retur := _m_bool(m, 'retur_toqoo', 'retur_toqoo', false);
  v_setuju := _m_uuid(m, 'persetujuan_id', true, 'persetujuan_id');
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  IF v_biaya IS NOT NULL AND NOT v_pemilik THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'biaya_satuan', 'peran', v_peran, 'toko_id', v_toko));
  END IF;
  IF v_biaya IS NOT NULL AND v_arah <> 'tambah' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'biaya_satuan')); END IF;
  IF v_retur AND v_arah <> 'tambah' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'retur_toqoo')); END IF;
  PERFORM _kunci_toko(v_toko);                                                             -- 3
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);
  -- 4. the store has started (4.6 step 4a)
  IF NOT EXISTS (SELECT 1 FROM batch_saldo_awal WHERE toko_id = v_toko AND jenis = 'stok') THEN
    PERFORM _tolak('STOK_AWAL_BELUM_DIMUAT', jsonb_build_object('toko_id', v_toko));
  END IF;
  -- 5. the item, of this store only
  SELECT * INTO v_b FROM barang WHERE id = v_id AND toko_id = v_toko;
  IF NOT FOUND THEN PERFORM _tolak('BARANG_TIDAK_DITEMUKAN', jsonb_build_object('barang_id', v_id)); END IF;
  -- 6. the quantity rule (2.1 rule 7) in base units (isi 1)
  IF NOT v_b.qty_pecahan_boleh AND v_qty <> trunc(v_qty) THEN
    PERFORM _tolak('QTY_HARUS_BULAT', jsonb_build_object('baris', 1, 'barang_id', v_id));
  END IF;
  IF v_qty * 10 <> trunc(v_qty * 10) THEN PERFORM _tolak('QTY_PECAHAN_TIDAK_VALID', jsonb_build_object('baris', 1, 'barang_id', v_id)); END IF;
  IF v_qty <> round(v_qty, 3) OR v_qty > 99999999999.999 THEN
    PERFORM _tolak('QTY_TIDAK_VALID', jsonb_build_object('baris', 1, 'barang_id', v_id));
  END IF;
  -- 7. the movement
  IF v_arah = 'tambah' THEN
    IF v_biaya IS NULL THEN
      v_biaya := _biaya_terakhir(v_id);                                                    -- the newest layer's cost (4.7)
      IF v_biaya IS NULL THEN
        v_biaya := 0;
        v_peringatan := v_peringatan || jsonb_build_array(_peringatan('BIAYA_TIDAK_DIKETAHUI',
          jsonb_build_object('barang_id', v_id, 'kode', v_b.kode)));
      END IF;
    END IF;
    PERFORM _masuk_lapisan(ctx, v_id, v_qty, v_biaya, 'penyesuaian', jsonb_build_object('persetujuan_id', v_setuju,
      'alasan', v_alasan, 'retur_toqoo', v_retur));
    v_r := _selesaikan_stok_minus(ctx, v_id);                                              -- 4.7: after every layer raised
    IF jsonb_array_length(v_r) > 0 THEN
      SELECT sum((e ->> 'qty')::numeric), sum((e ->> 'nilai_hpp')::bigint) INTO v_q, v_hpp FROM jsonb_array_elements(v_r) e;
      v_peringatan := v_peringatan || jsonb_build_array(_peringatan('STOK_MINUS_DISELESAIKAN', jsonb_build_object('barang',
        jsonb_build_array(jsonb_build_object('barang_id', v_id, 'qty', v_q::numeric(14,3)::text)
          || CASE WHEN v_pemilik THEN jsonb_build_object('nilai_hpp', v_hpp) ELSE '{}'::jsonb END))));
    END IF;
  ELSE
    -- [rev 3.9] (decision 231) never below zero: the stock on hand under the store lock
    SELECT coalesce(sum(l.qty_sisa), 0)::numeric(14,3) INTO v_ada FROM lapisan_stok l WHERE l.barang_id = v_id AND l.qty_sisa > 0;
    IF v_qty > v_ada THEN
      PERFORM _tolak('STOK_TIDAK_CUKUP', jsonb_build_object('barang_id', v_id, 'kode', v_b.kode, 'butuh', v_qty::numeric(14,3)::text,
        'tersedia', v_ada::text));
    END IF;
    v_x := _ambil_stok_fifo(ctx, v_id, v_qty, 'penyesuaian', NULL, NULL,
      jsonb_build_object('persetujuan_id', v_setuju, 'alasan', v_alasan));
    v_peringatan := v_peringatan || (v_x -> 'peringatan');
  END IF;
  -- 8. the approval, bound to this item, direction, quantity and [rev 3.9] the retur_toqoo flag
  PERFORM _pakai_persetujuan(ctx, v_setuju, 'penyesuaian_stok', 0, jsonb_build_object('nota_id', NULL,
    'barang_id', v_id, 'arah', v_arah, 'qty', v_qty::text, 'retur_toqoo', v_retur, 'oleh_pemilik', true));
  -- 9. audit and answer
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', ms.id, 'qty', ms.qty::numeric(14,3)::text, 'terbuka', ms.terbuka)
           || CASE WHEN v_pemilik THEN jsonb_build_object('biaya_satuan', ms.biaya_satuan, 'nilai', ms.nilai) ELSE '{}'::jsonb END
           ORDER BY ms.terbuka, l.tanggal_masuk, l.dibuat_pada, l.id), '[]'::jsonb)
    INTO v_mutasi
    FROM mutasi_stok ms LEFT JOIN lapisan_stok l ON l.id = ms.lapisan_stok_id
   WHERE ms.permintaan_aksi_id = v_pid AND ms.barang_id = v_id AND ms.jenis = 'penyesuaian';
  PERFORM _audit(ctx, v_toko, 'mutasi_stok', v_id::text, NULL, jsonb_build_object('barang_id', v_id, 'kode', v_b.kode,
    'arah', v_arah, 'qty', v_qty::numeric(14,3)::text, 'alasan', v_alasan, 'retur_toqoo', v_retur, 'persetujuan_id', v_setuju,
    'mutasi_stok', v_mutasi));
  RETURN jsonb_build_object('data', jsonb_build_object('mutasi_stok', v_mutasi), 'peringatan', v_peringatan);
END $$;

-- muat_saldo_awal (4.5, 2.3.13, 2.3.28, decisions 30, 134, 152): {jenis: 'stok'|'piutang_awal'|'modal_awal',
-- nomor_batch, berkas_sha256, tanggal, jumlah_baris, total_nilai, baris}, role P, jalur T only (the
-- owner-only jalankan_aksi_pipa, from tools/muat-saldo-awal.mjs).
--   stok rows        {no, kode_barang, qty, biaya_satuan, tanggal_masuk}: qty and cost per base unit; the item
--                    by Kode barang (trimmed, without case: barang.kode_kunci); one layer and one 'saldo_awal'
--                    movement per row, then the settlement of sales below zero per item (4.7);
--   piutang rows     {no, kode_pelanggan, nomor_asal, tanggal_asal, jatuh_tempo, jumlah, catatan}: one
--                    piutang_awal row each (nomor_asal stored trimmed);
--   modal_awal       baris [{no: 1, jumlah}]: opens the store's first sesi_kas, dated ctx.tanggal.
-- Control totals: jumlah_baris = the number of rows; total_nilai = Σ movement values (stok:
-- bagi_bulat(qty × 1000 × biaya_satuan, 1000) per row), Σ jumlah (piutang), the float (modal_awal).
-- [Builder decision] The batch tanggal is ≤ ctx.tanggal for every jenis (else BARIS_TIDAK_VALID {kolom:
-- 'tanggal', baris: []}: the date belongs to no row). batch_saldo_awal has no date column; the tanggal is
-- kept in the audit row and the request's payload.
-- [rev 3.9, Builder decision] (decision 226) A stock row's tanggal_masuk is optional; when given it must be
-- a date ≤ the batch tanggal (else BARIS_TIDAK_VALID), and it is not stored: the layer is dated ctx.tanggal
-- like every layer (4.7 _buat_lapisan; section 9 reads no other payload date). Reason: section 9 names only
-- the batch tanggal as a date read from this payload; the load runs before the store's first purchase, so
-- its layers are the oldest in FIFO order anyway.
-- [rev 3.9, Builder decision] (decision 227) A Kode barang used twice in one stock batch is BARIS_TIDAK_VALID
-- (both rows): the tool sums several counted rows of one item into one row (4.5 "Opening load"), so a
-- repeated code means the file and the batch disagree. An item counted 0 is not sent (qty must be > 0).
-- An empty stok or piutang_awal batch is accepted (jumlah_baris 0); a modal_awal batch has exactly one row.
-- [rev 3.9] (decision 234) The modal_awal float is 0..100,000,000, the cap of buka_sesi_kas, with its refusal:
-- MUATAN_TIDAK_VALID {kolom: 'baris[1].jumlah'} (a payload check, as buka_sesi_kas's {kolom: 'modal_awal'}).
-- [rev 3.9] (decision 235) One file loads once: a batch whose berkas_sha256 is already loaded in this store for
-- this jenis is BATCH_SUDAH_DIMUAT {jenis, nomor_batch: the earlier batch's, batch_saldo_awal_id, sebab:
-- 'berkas_sama'} (checked under the store lock, after the batch number).
-- [rev 3.11] (decision 250) An optional batch `catatan`: a JSON string, trimmed, 1..200 characters, stored in
-- batch_saldo_awal.catatan (and in the audit row); absent or null is none; anything else (a blank string, a
-- longer one, another JSON type) is MUATAN_TIDAK_VALID {kolom: 'catatan'}. It is part of the payload, so a replay
-- under the same key with another catatan is KUNCI_SUDAH_DIPAKAI. The opening-load tool sends "Opname <id>" for a
-- load from an approved count (4.9).
-- [rev 3.9] (decision 236) _cek_masa_terbuka(toko, the batch tanggal) after the date check (4.6; a no-op until
-- Phase 3). The rows it writes are dated ctx.tanggal, never before the batch tanggal.
-- [Builder decision] Every row's `no` is a whole number ≥ 1, unique in the payload (MUATAN_TIDAK_VALID
-- {kolom: 'baris[i].no'}): the row numbers are what the refusals report.
-- [Builder decision] A Kode pelanggan of the Umum customer is BARIS_TIDAK_VALID {kolom: 'kode_pelanggan'}
-- (2.3.13: never Umum); an unknown Kode pelanggan is PELANGGAN_TIDAK_DITEMUKAN {baris: [no...], kode: [...]};
-- an unknown Kode barang is BARIS_TIDAK_VALID {kolom: 'kode_barang'}; a Kode barang of the other store is
-- BARANG_TOKO_LAIN {baris: [no...], kode: [...]}.
-- [rev 3.56] A Kode pelanggan of a customer who is switched off is PELANGGAN_NONAKTIF {baris: [no...], kode: [...]}, after
-- PELANGGAN_TIDAK_DITEMUKAN: "Bayar tempo" lists active customers only, so his debt could not be paid. The customer is
-- read after the store lock, which the switch-off takes too (simpan_pelanggan), so the two cannot pass each other.
CREATE OR REPLACE FUNCTION _aksi_muat_saldo_awal(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  c_umum CONSTANT uuid := '00000000-0000-0000-0000-000000000001';
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_hari_ini date := (ctx ->> 'tanggal')::date;
  v_jenis text; v_nomor text; v_sha text; v_tanggal date; v_jumlah_baris int; v_total_nilai bigint;
  v_n int; v_o jsonb; v_l text; v_no int; v_nos int[] := '{}';
  v_baris jsonb := '[]';            -- the rows in normal form, in payload order
  v_galat jsonb := '[]';            -- [{no, kolom}] of BARIS_TIDAK_VALID
  v_t toko; v_b barang; v_p pelanggan; v_x jsonb; v_q numeric; v_hpp bigint; v_r jsonb;
  v_hitung_nilai numeric := 0; v_hitung_qty numeric := 0; v_batch uuid := gen_random_uuid(); v_sesi uuid := NULL;
  v_lain jsonb; v_peringatan jsonb := '[]'; v_selesai jsonb := '[]'; v_barang uuid; v_s sesi_kas;
  v_lama_id uuid; v_lama_nomor text; v_catatan text; v_mati jsonb := '[]';
BEGIN
  PERFORM _cek_pemanggil(ctx);                                                             -- 1
  -- 2. payload
  PERFORM _m_versi(m, 1);
  v_jenis := _m_pilihan(m, 'jenis', true, 'jenis', ARRAY['stok', 'piutang_awal', 'modal_awal']);
  v_nomor := _m_teks(m, 'nomor_batch', true, 'nomor_batch', 40);
  v_sha := lower(_m_teks(m, 'berkas_sha256', true, 'berkas_sha256', 64));
  IF v_sha !~ '^[0-9a-f]{64}$' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'berkas_sha256')); END IF;
  v_tanggal := _m_tanggal(m, 'tanggal', true, 'tanggal');
  v_jumlah_baris := _m_int(m, 'jumlah_baris', true, 'jumlah_baris', 0, 1000000);
  v_total_nilai := _m_uang(m, 'total_nilai', true, 'total_nilai', 0, 9000000000000);
  IF _m_jenis(m, 'catatan') IS NOT NULL THEN
    IF _m_jenis(m, 'catatan') <> 'string' OR char_length(btrim(m ->> 'catatan')) NOT BETWEEN 1 AND 200 THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'catatan'));
    END IF;
    v_catatan := btrim(m ->> 'catatan');
  END IF;
  IF _m_jenis(m, 'baris') IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  v_n := jsonb_array_length(m -> 'baris');
  IF v_jenis = 'modal_awal' AND v_n <> 1 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  FOR i IN 1..v_n LOOP
    v_o := m -> 'baris' -> (i - 1);
    v_l := 'baris[' || i || ']';
    IF jsonb_typeof(v_o) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
    v_no := _m_int(v_o, 'no', true, v_l || '.no', 1, 1000000);
    IF v_no = ANY (v_nos) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l || '.no')); END IF;
    v_nos := v_nos || v_no;
    CASE v_jenis
      WHEN 'stok' THEN
        v_baris := v_baris || jsonb_build_array(jsonb_build_object('no', v_no,
          'kode', _m_teks(v_o, 'kode_barang', true, v_l || '.kode_barang', 200),
          'qty', _m_qty(v_o, 'qty', v_l || '.qty'),
          'biaya', _m_uang(v_o, 'biaya_satuan', true, v_l || '.biaya_satuan', 0, 9000000000000),
          'tanggal_masuk', _m_tanggal(v_o, 'tanggal_masuk', false, v_l || '.tanggal_masuk')));
      WHEN 'piutang_awal' THEN
        v_baris := v_baris || jsonb_build_array(jsonb_build_object('no', v_no,
          'kode', _m_teks(v_o, 'kode_pelanggan', true, v_l || '.kode_pelanggan', 200),
          'nomor_asal', _m_teks(v_o, 'nomor_asal', true, v_l || '.nomor_asal', 1000),
          'tanggal_asal', _m_tanggal(v_o, 'tanggal_asal', true, v_l || '.tanggal_asal'),
          'jatuh_tempo', _m_tanggal(v_o, 'jatuh_tempo', true, v_l || '.jatuh_tempo'),
          'jumlah', _m_uang(v_o, 'jumlah', true, v_l || '.jumlah', 0, 9000000000000),
          'catatan', _m_teks(v_o, 'catatan', false, v_l || '.catatan', 10000)));
      ELSE
        v_baris := v_baris || jsonb_build_array(jsonb_build_object('no', v_no,
          'jumlah', _m_uang(v_o, 'jumlah', true, v_l || '.jumlah', 0, 100000000)));         -- the cap of buka_sesi_kas
    END CASE;
  END LOOP;
  PERFORM _kunci_toko(v_toko);                                                             -- 3
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  -- 4. the batch once (the unique index is the last guard); the float once per store
  IF EXISTS (SELECT 1 FROM batch_saldo_awal WHERE toko_id = v_toko AND jenis = v_jenis AND nomor_batch = v_nomor) THEN
    PERFORM _tolak('BATCH_SUDAH_DIMUAT', jsonb_build_object('jenis', v_jenis, 'nomor_batch', v_nomor,
      'batch_saldo_awal_id', (SELECT b.id FROM batch_saldo_awal b WHERE b.toko_id = v_toko AND b.jenis = v_jenis AND b.nomor_batch = v_nomor)));
  END IF;
  SELECT b.id, b.nomor_batch INTO v_lama_id, v_lama_nomor FROM batch_saldo_awal b
   WHERE b.toko_id = v_toko AND b.jenis = v_jenis AND lower(b.berkas_sha256) = v_sha ORDER BY b.dibuat_pada, b.id LIMIT 1;
  IF FOUND THEN
    PERFORM _tolak('BATCH_SUDAH_DIMUAT', jsonb_build_object('jenis', v_jenis, 'nomor_batch', v_lama_nomor, 'batch_saldo_awal_id', v_lama_id,
      'sebab', 'berkas_sama'));
  END IF;
  IF v_jenis = 'modal_awal' THEN
    SELECT * INTO v_s FROM sesi_kas WHERE toko_id = v_toko ORDER BY dibuka_pada, id LIMIT 1;
    IF FOUND THEN PERFORM _tolak('SESI_SUDAH_PERNAH_ADA', jsonb_build_object('sesi_kas_id', v_s.id, 'tanggal', v_s.tanggal)); END IF;
  END IF;
  -- 5. row checks, every failing row at once (nothing is written before step 8)
  IF v_tanggal > v_hari_ini THEN
    PERFORM _tolak('BARIS_TIDAK_VALID', jsonb_build_object('kolom', 'tanggal', 'baris', '[]'::jsonb, 'tanggal', v_tanggal,
      'hari_ini', v_hari_ini));
  END IF;
  PERFORM _cek_masa_terbuka(v_toko, v_tanggal);
  IF v_jenis = 'stok' THEN
    v_lain := '[]';
    FOR v_x IN SELECT value FROM jsonb_array_elements(v_baris) LOOP
      v_no := (v_x ->> 'no')::int; v_q := (v_x ->> 'qty')::numeric;
      SELECT * INTO v_b FROM barang WHERE kode_kunci = lower(v_x ->> 'kode');
      IF NOT FOUND THEN
        v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'kode_barang'));
      ELSIF v_b.toko_id <> v_toko THEN
        v_lain := v_lain || jsonb_build_array(jsonb_build_object('no', v_no, 'kode', v_x ->> 'kode'));
      ELSE
        -- the quantity rule (2.1 rule 7) in base units, reported as a row error (decision 152)
        IF (NOT v_b.qty_pecahan_boleh AND v_q <> trunc(v_q)) OR v_q * 10 <> trunc(v_q * 10)
           OR v_q <> round(v_q, 3) OR v_q > 99999999999.999 THEN
          v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'qty'));
        END IF;
        IF (SELECT count(*) FROM jsonb_array_elements(v_baris) y WHERE lower(y ->> 'kode') = lower(v_x ->> 'kode')) > 1 THEN
          v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'kode_barang'));
        END IF;
        v_baris := jsonb_set(v_baris, ARRAY[(SELECT (o - 1)::text FROM jsonb_array_elements(v_baris) WITH ORDINALITY a(y, o)
                                              WHERE (y ->> 'no')::int = v_no)], v_x || jsonb_build_object('barang_id', v_b.id));
      END IF;
      IF (v_x ->> 'tanggal_masuk')::date > v_tanggal THEN
        v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'tanggal_masuk'));
      END IF;
      v_hitung_nilai := v_hitung_nilai + bagi_bulat(v_q * 1000 * (v_x ->> 'biaya')::bigint, 1000);
      v_hitung_qty := v_hitung_qty + v_q;
    END LOOP;
    IF jsonb_array_length(v_galat) > 0 THEN
      PERFORM _tolak('BARIS_TIDAK_VALID', jsonb_build_object('baris', (SELECT jsonb_agg(g ORDER BY (g ->> 'no')::int, g ->> 'kolom')
        FROM jsonb_array_elements(v_galat) g)));
    END IF;
    IF jsonb_array_length(v_lain) > 0 THEN
      PERFORM _tolak('BARANG_TOKO_LAIN', jsonb_build_object('baris', (SELECT jsonb_agg((g ->> 'no')::int ORDER BY (g ->> 'no')::int)
        FROM jsonb_array_elements(v_lain) g), 'kode', (SELECT jsonb_agg(g ->> 'kode' ORDER BY (g ->> 'no')::int) FROM jsonb_array_elements(v_lain) g)));
    END IF;
  ELSIF v_jenis = 'piutang_awal' THEN
    v_lain := '[]';
    FOR v_x IN SELECT value FROM jsonb_array_elements(v_baris) LOOP
      v_no := (v_x ->> 'no')::int;
      SELECT * INTO v_p FROM pelanggan WHERE kode_kunci = lower(v_x ->> 'kode');
      IF NOT FOUND THEN
        v_lain := v_lain || jsonb_build_array(jsonb_build_object('no', v_no, 'kode', v_x ->> 'kode'));
      ELSIF v_p.id = c_umum THEN
        v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'kode_pelanggan'));
      ELSIF NOT v_p.aktif THEN                                                             -- [rev 3.56]
        v_mati := v_mati || jsonb_build_array(jsonb_build_object('no', v_no, 'kode', v_x ->> 'kode'));
      ELSE
        v_baris := jsonb_set(v_baris, ARRAY[(SELECT (o - 1)::text FROM jsonb_array_elements(v_baris) WITH ORDINALITY a(y, o)
                                              WHERE (y ->> 'no')::int = v_no)], v_x || jsonb_build_object('pelanggan_id', v_p.id));
      END IF;
      IF char_length(v_x ->> 'nomor_asal') > 40
         OR (SELECT count(*) FROM jsonb_array_elements(v_baris) y WHERE lower(y ->> 'nomor_asal') = lower(v_x ->> 'nomor_asal')) > 1
         OR EXISTS (SELECT 1 FROM piutang_awal a WHERE a.toko_id = v_toko AND lower(btrim(a.nomor_asal)) = lower(v_x ->> 'nomor_asal')) THEN
        v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'nomor_asal'));
      END IF;
      IF (v_x ->> 'tanggal_asal')::date >= v_t.mulai_jual OR (v_x ->> 'tanggal_asal')::date > v_tanggal THEN
        v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'tanggal_asal'));
      END IF;
      IF (v_x ->> 'jatuh_tempo')::date < (v_x ->> 'tanggal_asal')::date THEN
        v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'jatuh_tempo'));
      END IF;
      IF (v_x ->> 'jumlah')::bigint < 1 THEN
        v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'jumlah'));
      END IF;
      IF char_length(v_x ->> 'catatan') > 250 THEN
        v_galat := v_galat || jsonb_build_array(jsonb_build_object('no', v_no, 'kolom', 'catatan'));
      END IF;
      v_hitung_nilai := v_hitung_nilai + (v_x ->> 'jumlah')::bigint;
    END LOOP;
    IF jsonb_array_length(v_galat) > 0 THEN
      PERFORM _tolak('BARIS_TIDAK_VALID', jsonb_build_object('baris', (SELECT jsonb_agg(g ORDER BY (g ->> 'no')::int, g ->> 'kolom')
        FROM jsonb_array_elements(v_galat) g)));
    END IF;
    IF jsonb_array_length(v_lain) > 0 THEN
      PERFORM _tolak('PELANGGAN_TIDAK_DITEMUKAN', jsonb_build_object('baris', (SELECT jsonb_agg((g ->> 'no')::int ORDER BY (g ->> 'no')::int)
        FROM jsonb_array_elements(v_lain) g), 'kode', (SELECT jsonb_agg(g ->> 'kode' ORDER BY (g ->> 'no')::int) FROM jsonb_array_elements(v_lain) g)));
    END IF;
    IF jsonb_array_length(v_mati) > 0 THEN
      PERFORM _tolak('PELANGGAN_NONAKTIF', jsonb_build_object('baris', (SELECT jsonb_agg((g ->> 'no')::int ORDER BY (g ->> 'no')::int)
        FROM jsonb_array_elements(v_mati) g), 'kode', (SELECT jsonb_agg(g ->> 'kode' ORDER BY (g ->> 'no')::int) FROM jsonb_array_elements(v_mati) g)));
    END IF;
  ELSE
    v_hitung_nilai := (v_baris -> 0 ->> 'jumlah')::bigint;
  END IF;
  -- 6. control totals
  IF v_jumlah_baris <> v_n OR v_total_nilai <> v_hitung_nilai THEN
    PERFORM _tolak('TOTAL_KONTROL_BEDA', jsonb_build_object('jumlah_baris', v_jumlah_baris, 'jumlah_baris_dihitung', v_n,
      'total_nilai', v_total_nilai, 'total_nilai_dihitung', v_hitung_nilai::bigint));
  END IF;
  IF v_hitung_qty > 99999999999.999 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  -- 7. the batch row
  INSERT INTO batch_saldo_awal (id, toko_id, jenis, nomor_batch, berkas_sha256, jumlah_baris, total_qty, total_nilai, catatan,
      dibuat_oleh, dibuat_pada)
  VALUES (v_batch, v_toko, v_jenis, v_nomor, v_sha, v_n, CASE WHEN v_jenis = 'stok' THEN v_hitung_qty END, v_hitung_nilai::bigint, v_catatan,
      ctx ->> 'uid', v_waktu);
  -- 8. the rows
  IF v_jenis = 'stok' THEN
    -- layers and movements per item ascending (4.3 lock order), then the settlement per item (4.7)
    FOR v_x IN SELECT value FROM jsonb_array_elements(v_baris) ORDER BY value ->> 'barang_id', (value ->> 'no')::int LOOP
      PERFORM _masuk_lapisan(ctx, (v_x ->> 'barang_id')::uuid, (v_x ->> 'qty')::numeric, (v_x ->> 'biaya')::bigint, 'saldo_awal',
        jsonb_build_object('batch_saldo_awal_id', v_batch));
    END LOOP;
    FOR v_barang IN SELECT DISTINCT (value ->> 'barang_id')::uuid FROM jsonb_array_elements(v_baris) ORDER BY 1 LOOP
      v_r := _selesaikan_stok_minus(ctx, v_barang);
      IF jsonb_array_length(v_r) > 0 THEN
        SELECT sum((e ->> 'qty')::numeric), sum((e ->> 'nilai_hpp')::bigint) INTO v_q, v_hpp FROM jsonb_array_elements(v_r) e;
        v_selesai := v_selesai || jsonb_build_array(jsonb_build_object('barang_id', v_barang, 'qty', v_q::numeric(14,3)::text, 'nilai_hpp', v_hpp));
      END IF;
    END LOOP;
    IF jsonb_array_length(v_selesai) > 0 THEN
      v_peringatan := jsonb_build_array(_peringatan('STOK_MINUS_DISELESAIKAN', jsonb_build_object('barang', v_selesai)));
    END IF;
  ELSIF v_jenis = 'piutang_awal' THEN
    FOR v_x IN SELECT value FROM jsonb_array_elements(v_baris) ORDER BY (value ->> 'no')::int LOOP
      INSERT INTO piutang_awal (id, toko_id, pelanggan_id, nomor_asal, tanggal_asal, jatuh_tempo, jumlah, batch_saldo_awal_id, catatan,
          dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), v_toko, (v_x ->> 'pelanggan_id')::uuid, v_x ->> 'nomor_asal', (v_x ->> 'tanggal_asal')::date,
          (v_x ->> 'jatuh_tempo')::date, (v_x ->> 'jumlah')::bigint, v_batch, v_x ->> 'catatan', ctx ->> 'uid', v_waktu);
    END LOOP;
  ELSE
    v_sesi := gen_random_uuid();
    INSERT INTO sesi_kas (id, toko_id, tanggal, dibuka_oleh, dibuka_pada, modal_awal, catatan_buka,
                          toko_terbuka, batch_saldo_awal_id, ditutup_oleh, ditutup_pada,
                          uang_seharusnya, uang_dihitung, selisih, catatan_tutup)
    VALUES (v_sesi, v_toko, v_hari_ini, ctx ->> 'uid', v_waktu, v_hitung_nilai::bigint, NULL,
            v_toko, v_batch, NULL, NULL, NULL, NULL, NULL, NULL);
  END IF;
  -- 9. audit and answer
  PERFORM _audit(ctx, v_toko, 'batch_saldo_awal', v_batch::text, NULL, jsonb_build_object('jenis', v_jenis, 'nomor_batch', v_nomor,
    'tanggal', v_tanggal, 'berkas_sha256', v_sha, 'jumlah_baris', v_n,
    'total_qty', CASE WHEN v_jenis = 'stok' THEN v_hitung_qty::numeric(14,3)::text END, 'total_nilai', v_hitung_nilai::bigint,
    'sesi_kas_id', v_sesi, 'catatan', v_catatan));
  RETURN jsonb_build_object('data', jsonb_build_object('batch', jsonb_build_object('id', v_batch, 'jenis', v_jenis,
      'nomor_batch', v_nomor, 'jumlah_baris', v_n,
      'total_qty', CASE WHEN v_jenis = 'stok' THEN v_hitung_qty::numeric(14,3)::text END, 'total_nilai', v_hitung_nilai::bigint,
      'sesi_kas_id', v_sesi)),
    'peringatan', v_peringatan);
END $$;
