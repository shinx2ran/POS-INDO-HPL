-- 0400_aksi_nota.sql: saving a nota (spec 5): _aksi_simpan_nota, _baca_muatan_nota (step 2),
-- _simpan_satu_nota (steps 4-23) and _nota_json (5.4); then (part 2) held notas, Koreksi and Batalkan
-- (4.5), which reuse _simpan_satu_nota through p_opsi (5.2); then (part 3) the paper nota, simpan_nota_kertas;
-- then (part 4) the two-store cart, simpan_keranjang; then (part 5) the Coretax record of a faktur nota,
-- catat_coretax.
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx.
--
-- [Builder decision] Step 2 is its own function, _baca_muatan_nota(m, p_opsi): it reads every field of 5.1
-- through the _m_* readers before any table is read, and returns the payload in a normal form (every key
-- present, the Umum id for a null customer, quantities as numerics). _simpan_satu_nota takes that normal
-- form, so simpan_keranjang (part 4) reads each part with the same function before its locks.
-- [Builder decision] Step 7 (approvals, the approval build): every approval reference the payload carries is
-- used, after step 13, through _pakai_persetujuan (0440), also when the option it covers turned out not to
-- need one (an approval the cashier asked for is never left unused and reusable). The same id given for
-- several lines of one kind (one manual-price approval for two lines) is used once. nilai_banding is the
-- nota total for every kind of a nota (4.5 "The senior limit"; for ongkir, which that list does not name,
-- the total too). [rev 3.6] Each use is also bound to the entry: the request's nota_id must be the nota being
-- replaced (NULL for a new sale), and the approved figure of rincian limits the option (_pakai_persetujuan).
-- [Builder decision] A line with a manual price records sumber_harga 'manual', harga_persetujuan_id (the
-- approval it carries, NULL without one) and tingkat_dipakai NULL; no tier price is looked up for it, and
-- the cheaper-tier check (step 9) does not apply to it. [rev 3.16] The approval is no longer required
-- (decision 286); one that is still sent is used as before.

CREATE OR REPLACE FUNCTION _baca_muatan_nota(m jsonb, p_opsi jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_n int; v_b jsonb; v_hm jsonb; v_d jsonb; v_p jsonb; v_k jsonb;
  v_baris jsonb := '[]'; v_bayar jsonb := '[]'; v_l text; v_metode text; v_uang bigint; v_ref text;
  v_hasil jsonb;
BEGIN
  PERFORM _m_versi(m, 1);
  v_hasil := jsonb_build_object(
    'jenis_nota', _m_pilihan(m, 'jenis_nota', true, 'jenis_nota', ARRAY['eceran', 'faktur_pajak']),
    'pelanggan_id', coalesce(_m_uuid(m, 'pelanggan_id', false, 'pelanggan_id'), '00000000-0000-0000-0000-000000000001'::uuid),
    'tingkat_harga', _m_pilihan(m, 'tingkat_harga', false, 'tingkat_harga', ARRAY['standar', 'tukang', 'langganan']),
    'persetujuan_tingkat_id', _m_uuid(m, 'persetujuan_tingkat_id', false, 'persetujuan_tingkat_id'));
  -- baris: 1..150 objects
  IF _m_jenis(m, 'baris') IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  v_n := jsonb_array_length(m -> 'baris');
  IF v_n = 0 THEN PERFORM _tolak('BARIS_KOSONG'); END IF;
  IF v_n > 150 THEN PERFORM _tolak('BARIS_TERLALU_BANYAK', jsonb_build_object('maks', 150)); END IF;
  FOR i IN 1..v_n LOOP
    v_b := m -> 'baris' -> (i - 1);
    v_l := 'baris[' || i || ']';
    IF jsonb_typeof(v_b) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
    v_hm := NULL;
    IF _m_jenis(v_b, 'harga_manual') IS NOT NULL THEN
      IF _m_jenis(v_b, 'harga_manual') <> 'object' THEN
        PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l || '.harga_manual'));
      END IF;
      v_hm := jsonb_build_object(
        'harga', _m_uang(v_b -> 'harga_manual', 'harga', true, v_l || '.harga_manual.harga', 0, 9000000000000),
        'persetujuan_id', _m_uuid(v_b -> 'harga_manual', 'persetujuan_id', false, v_l || '.harga_manual.persetujuan_id'));
    END IF;
    v_baris := v_baris || jsonb_build_array(jsonb_build_object(
      'barang_id', _m_uuid(v_b, 'barang_id', true, v_l || '.barang_id'),
      'satuan_jual_id', _m_uuid(v_b, 'satuan_jual_id', true, v_l || '.satuan_jual_id'),
      'qty', _m_qty(v_b, 'qty', v_l || '.qty'),
      'harga_manual', v_hm,
      -- [rev 3.56] optional: the big unit this line was split from by the old-stock split (an older device sends no key)
      'satuan_asal_id', _m_uuid(v_b, 'satuan_asal_id', false, v_l || '.satuan_asal_id')));
  END LOOP;
  v_hasil := v_hasil || jsonb_build_object('baris', v_baris);
  -- diskon_nota: null or {jumlah >= 0, persetujuan_id}
  v_d := NULL;
  IF _m_jenis(m, 'diskon_nota') IS NOT NULL THEN
    IF _m_jenis(m, 'diskon_nota') <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'diskon_nota')); END IF;
    v_d := m -> 'diskon_nota';
  END IF;
  v_hasil := v_hasil || jsonb_build_object(
    'diskon', coalesce(_m_uang(v_d, 'jumlah', v_d IS NOT NULL, 'diskon_nota.jumlah', 0, 9000000000000), 0),
    'diskon_persetujuan_id', _m_uuid(v_d, 'persetujuan_id', false, 'diskon_nota.persetujuan_id'),
    -- the 0..100,000,000 range is checked in step 10 (ONGKIR_TIDAK_VALID); here only "a whole number"
    'ongkir', coalesce(_m_uang(m, 'ongkir', false, 'ongkir', -9000000000000, 9000000000000), 0),
    'persetujuan_ongkir_id', _m_uuid(m, 'persetujuan_ongkir_id', false, 'persetujuan_ongkir_id'),
    'persetujuan_tempo_id', _m_uuid(m, 'persetujuan_tempo_id', false, 'persetujuan_tempo_id'));
  -- pembayaran: 1..3 entries, or absent when the calling body fixes the rows (pembayaran_tetap, 5.2)
  IF p_opsi ? 'pembayaran_tetap' THEN
    IF _m_jenis(m, 'pembayaran') IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pembayaran')); END IF;
    v_bayar := NULL;
  ELSE
    IF _m_jenis(m, 'pembayaran') IS DISTINCT FROM 'array' OR jsonb_array_length(m -> 'pembayaran') NOT BETWEEN 1 AND 3 THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pembayaran'));
    END IF;
    FOR i IN 1..jsonb_array_length(m -> 'pembayaran') LOOP
      v_p := m -> 'pembayaran' -> (i - 1);
      v_l := 'pembayaran[' || i || ']';
      IF jsonb_typeof(v_p) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
      v_metode := _m_pilihan(v_p, 'metode', true, v_l || '.metode', ARRAY['tunai', 'transfer', 'tempo']);
      v_uang := _m_uang(v_p, 'uang_diterima', false, v_l || '.uang_diterima', 0, 9000000000000);
      v_ref := _m_teks(v_p, 'referensi', false, v_l || '.referensi', 100);
      IF v_uang IS NOT NULL AND v_metode <> 'tunai' THEN
        PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l || '.uang_diterima'));
      END IF;
      IF v_ref IS NOT NULL AND v_metode <> 'transfer' THEN
        PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l || '.referensi'));
      END IF;
      v_bayar := v_bayar || jsonb_build_array(jsonb_build_object('jenis', 'pada_nota', 'metode', v_metode,
        'jumlah', _m_uang(v_p, 'jumlah', true, v_l || '.jumlah', 1, 9000000000000),
        'uang_diterima', v_uang, 'referensi', v_ref));
    END LOOP;
  END IF;
  v_hasil := v_hasil || jsonb_build_object('pembayaran', v_bayar);
  -- komisi: null or {penerima_id, jumlah}; [rev 3.52] jumlah must equal the amount step 14 computes (KOMISI_BERUBAH)
  v_k := NULL;
  IF _m_jenis(m, 'komisi') IS NOT NULL THEN
    IF _m_jenis(m, 'komisi') <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'komisi')); END IF;
    v_k := jsonb_build_object('penerima_id', _m_uuid(m -> 'komisi', 'penerima_id', true, 'komisi.penerima_id'),
                              'jumlah', _m_uang(m -> 'komisi', 'jumlah', true, 'komisi.jumlah', 0, 9000000000000));
  END IF;
  RETURN v_hasil || jsonb_build_object(
    'komisi', v_k,
    -- [rev 3.52] (decision 385) proyek_id: optional, absent = none (an older device sends no key); checked in step 14
    'proyek_id', _m_uuid(m, 'proyek_id', false, 'proyek_id'),
    'total_tampil', _m_uang(m, 'total_tampil', true, 'total_tampil', 0, 9000000000000),
    'minta_cetak', _m_bool(m, 'minta_cetak', 'minta_cetak', false),
    'salinan', _m_int(m, 'salinan', false, 'salinan', 1, 5),
    'perangkat', _m_teks(m, 'perangkat', false, 'perangkat', 40),
    'catatan', _m_teks(m, 'catatan', false, 'catatan', 200));
END $$;

-- [rev 3.31] (decision 303) Old stock first: an item Y that is the twin of an item X (X.kembaran_id = Y, 2.3.7)
-- is not sold while X still has sellable stock. Run on a nota already written, at the END of the request (after
-- every nota of the request has taken its stock, so a cart that takes all of X and the rest from Y passes,
-- decision C). For each distinct Y on the nota's lines that some X names, with sisa = X's stock now (Σ
-- mutasi_stok.qty, as VKatalog.stok_dasar), the request is refused with KEMBARAN_MASIH_ADA when all hold:
--   (1) [rev 3.34] (decision 306) when X sells fractions (qty_pecahan_boleh; a pair shares it), sisa >= 0.1 of the
--       smallest isi of X's active selling units (the smallest quantity a nota can sell); [rev 3.33] (decision 305) when it
--       does not, sisa >= the smallest isi of X's active selling units, and never when X has no active unit:
--       old stock smaller than X's smallest unit cannot be sold, so it does not hold the twin back;
--   (2) X is sellable: X.aktif, X's store aktif, and X's store sells on the nota's date (tanggal >= mulai_jual,
--       the test of step 4);
--   (3) the nota is not a paper nota (asal 'kertas': the sale already happened and must be recordable);
--   (4) for a Koreksi replacement (p_lama = the nota it replaces): the replacement sells more of Y, in base
--       units summed over its lines, than p_lama did; a correction that keeps or lowers Y is never refused.
-- rincian {baris: [{barang_id (Y), kode (Y's code)}]} ascending barang_id, the same for every caller: [rev 3.33]
-- (decision 305) X's id and stock are not sent, because the refusal is filed in Y's store's error log
-- (daftar_galat), which an owner of Y's store alone reads; the till refreshes its catalogue instead. Items
-- without a twin are never looked at. ctx is kept for the callers' one signature.
-- X's store is not locked here (simpan_nota and koreksi_nota hold only Y's store; simpan_keranjang holds both).
-- A concurrent change of X's stock in X's own store is harmless: this reads X's stock once, as committed at
-- that statement (READ COMMITTED), writes nothing in X's store and takes no lock there, so it cannot deadlock
-- with a request holding X's store and waiting for Y's; and the outcome is that of a serial order in which this
-- request ran just before the other one committed (a Batalkan of an X nota that returns stock a moment later
-- lets this Y sale through, as it would have a moment earlier; an X sale still in flight makes this one refuse,
-- and the resend passes). Stock, money and numbers of either store are never affected; only which of the two
-- requests counts as first.
CREATE OR REPLACE FUNCTION _cek_kembaran_jual(ctx jsonb, p_nota uuid, p_lama uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_n nota; v_baris jsonb;
BEGIN
  SELECT * INTO v_n FROM nota WHERE id = p_nota;
  IF v_n.asal = 'kertas' THEN RETURN; END IF;                                              -- (3)
  SELECT coalesce(jsonb_agg(jsonb_build_object('barang_id', q.y_id, 'kode', q.y_kode) ORDER BY q.y_id), '[]'::jsonb)
    INTO v_baris
    FROM (SELECT y.id AS y_id, y.kode AS y_kode, x.qty_pecahan_boleh AS x_pecahan,
                 (SELECT coalesce(sum(ms.qty), 0) FROM mutasi_stok ms WHERE ms.barang_id = x.id) AS sisa,
                 (SELECT min(sj.isi) FROM satuan_jual sj WHERE sj.barang_id = x.id AND sj.aktif) AS isi_terkecil
            FROM (SELECT bn.barang_id, sum(bn.qty_dasar) AS qty FROM baris_nota bn
                   WHERE bn.nota_id = p_nota AND bn.jenis_baris = 'barang' GROUP BY bn.barang_id) j
            JOIN barang y ON y.id = j.barang_id
            JOIN barang x ON x.kembaran_id = y.id
            JOIN toko tx ON tx.id = x.toko_id
           WHERE x.aktif AND tx.aktif AND v_n.tanggal >= tx.mulai_jual                     -- (2)
             AND (p_lama IS NULL                                                           -- (4)
                  OR j.qty > (SELECT coalesce(sum(o.qty_dasar), 0) FROM baris_nota o
                               WHERE o.nota_id = p_lama AND o.jenis_baris = 'barang' AND o.barang_id = y.id))) q
   -- (1); NULL: no unit. [rev 3.34] a fraction item sells in steps of 0.1 of a unit (QTY_PECAHAN_TIDAK_VALID)
   WHERE q.sisa > 0 AND q.sisa >= q.isi_terkecil * CASE WHEN q.x_pecahan THEN 0.1 ELSE 1 END;
  IF jsonb_array_length(v_baris) > 0 THEN
    PERFORM _tolak('KEMBARAN_MASIH_ADA', jsonb_build_object('baris', v_baris));
  END IF;
END $$;

-- simpan_nota (5.2): caller, payload, store lock, then the shared saving steps; [rev 3.31] then the twin check.
CREATE OR REPLACE FUNCTION _aksi_simpan_nota(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v_n jsonb; v_hasil jsonb;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                            -- 1
  v_n := _baca_muatan_nota(m, '{}');                                      -- 2
  PERFORM _kunci_toko((ctx ->> 'toko_id')::uuid);                         -- 3
  v_hasil := _simpan_satu_nota(ctx, (ctx ->> 'toko_id')::uuid, v_n, '{}');
  PERFORM _cek_kembaran_jual(ctx, (v_hasil -> 'data' -> 'nota' ->> 'id')::uuid);   -- [rev 3.31] decision 303
  RETURN v_hasil;
END $$;

-- Steps 4-23 of 5.3 for one store. p_n is the normal form of _baca_muatan_nota; p_opsi is set only by
-- other routine bodies (5.2). Returns {data: {nota, antrian_cetak_id}, peringatan}.
CREATE OR REPLACE FUNCTION _simpan_satu_nota(ctx jsonb, p_toko uuid, p_n jsonb, p_opsi jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  c_umum CONSTANT uuid := '00000000-0000-0000-0000-000000000001';
  v_ctx jsonb := ctx || jsonb_build_object('toko_id', p_toko);
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_hari_ini date := (ctx ->> 'tanggal')::date;
  v_tanggal date := coalesce((p_opsi ->> 'tanggal_usaha')::date, (ctx ->> 'tanggal')::date);
  v_waktu_harga timestamptz := coalesce((p_opsi ->> 'waktu_harga')::timestamptz, (ctx ->> 'waktu')::timestamptz);
  v_asal text := coalesce(p_opsi ->> 'asal', 'kasir');
  v_mengganti uuid := (p_opsi ->> 'mengganti_nota_id')::uuid;
  v_t toko; v_p pengaturan_pajak; v_plg pelanggan; v_s syarat_pelanggan_toko; v_ada_syarat boolean;
  v_tingkat_sendiri text; v_tingkat text;
  v_b barang; v_sj satuan_jual; v_bn jsonb; v_hb jsonb; v_hs jsonb; v_qty numeric; v_qd numeric;
  v_harga bigint; v_sumber text; v_tingkat_dipakai text; v_setuju_harga uuid;
  v_baris jsonb := '[]'; v_masuk_hitung jsonb := '[]';
  v_peringatan jsonb := '[]';
  v_pakai jsonb := '[]';            -- approvals to use after step 13: [{id, jenis}]
  v_subtotal numeric := 0; v_diskon bigint := (p_n ->> 'diskon')::bigint; v_ongkir bigint := (p_n ->> 'ongkir')::bigint;
  v_h jsonb; v_total bigint;
  v_bayar jsonb; v_e jsonb; v_jumlah_bayar numeric := 0; v_metode text;
  v_sesi sesi_kas; v_ada_sesi boolean := false; v_sesi_id uuid;
  v_limit bigint; v_hari int; v_saldo bigint; v_lewat bigint; v_pakai_tempo boolean; v_jatuh_tempo date;
  v_ada_tempo boolean := false; v_tempo_jumlah bigint := 0;
  v_k jsonb; v_kp pelanggan;
  v_pajak_h jsonb; v_proyek proyek; v_tingkat_komisi text; v_masuk_komisi jsonb; v_hk jsonb;
  v_kurang jsonb := '[]';
  v_nomor text; v_urut int; v_nn jsonb;
  v_nota uuid := gen_random_uuid(); v_kasir text; v_antrian uuid; v_bid uuid; v_pid uuid; v_x jsonb; v_r record;
  v_metode_list text[] := '{}';
BEGIN
  -- 4. Store and tax
  SELECT * INTO v_t FROM toko WHERE id = p_toko;
  IF v_tanggal < v_t.mulai_jual THEN PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_t.mulai_jual)); END IF;
  v_p := _pengaturan_pajak_berlaku(p_toko, v_tanggal);
  IF v_p.id IS NULL THEN PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_ADA', jsonb_build_object('tanggal', v_tanggal)); END IF;
  IF NOT v_p.harga_termasuk_ppn THEN PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_DIDUKUNG'); END IF;

  -- 5. Customer
  SELECT * INTO v_plg FROM pelanggan WHERE id = (p_n ->> 'pelanggan_id')::uuid;
  IF NOT FOUND THEN PERFORM _tolak('PELANGGAN_TIDAK_DITEMUKAN', jsonb_build_object('pelanggan_id', p_n ->> 'pelanggan_id')); END IF;
  IF NOT v_plg.aktif THEN PERFORM _tolak('PELANGGAN_NONAKTIF', jsonb_build_object('pelanggan_id', v_plg.id)); END IF;
  SELECT * INTO v_s FROM syarat_pelanggan_toko WHERE pelanggan_id = v_plg.id AND toko_id = p_toko;
  v_ada_syarat := FOUND;
  v_tingkat_sendiri := CASE WHEN v_ada_syarat THEN v_s.tingkat_harga ELSE 'standar' END;
  v_tingkat := coalesce(p_n ->> 'tingkat_harga', v_tingkat_sendiri);

  -- 6. Faktur pajak identity
  IF p_n ->> 'jenis_nota' = 'faktur_pajak' THEN
    IF NOT v_p.pkp THEN PERFORM _tolak('FAKTUR_TOKO_NON_PKP'); END IF;
    IF v_plg.id = c_umum THEN PERFORM _tolak('FAKTUR_PERLU_PELANGGAN'); END IF;
    IF NOT (coalesce(v_plg.jenis_identitas IN ('npwp', 'nik'), false) AND coalesce(v_plg.nomor_identitas ~ '^[0-9]{16}$', false)) THEN
      PERFORM _tolak('FAKTUR_IDENTITAS_KURANG', jsonb_build_object('pelanggan_id', v_plg.id));
    END IF;
    IF coalesce(btrim(v_plg.alamat), '') = '' THEN PERFORM _tolak('FAKTUR_ALAMAT_KURANG', jsonb_build_object('pelanggan_id', v_plg.id)); END IF;
  END IF;

  -- 8. Lines, in cart order
  FOR i IN 1..jsonb_array_length(p_n -> 'baris') LOOP
    v_bn := p_n -> 'baris' -> (i - 1);
    SELECT * INTO v_b FROM barang WHERE id = (v_bn ->> 'barang_id')::uuid;
    IF NOT FOUND THEN PERFORM _tolak('BARANG_TIDAK_DITEMUKAN', jsonb_build_object('baris', i)); END IF;
    IF v_b.toko_id <> p_toko THEN                     -- never re-routed to another store
      PERFORM _tolak('BARANG_TOKO_LAIN', jsonb_build_object('baris', i, 'kode', v_b.kode,
        'toko_pemilik', (SELECT t.kode FROM toko t WHERE t.id = v_b.toko_id)));
    END IF;
    IF NOT v_b.aktif THEN PERFORM _tolak('BARANG_NONAKTIF', jsonb_build_object('baris', i, 'kode', v_b.kode)); END IF;
    SELECT * INTO v_sj FROM satuan_jual WHERE id = (v_bn ->> 'satuan_jual_id')::uuid AND barang_id = v_b.id AND aktif;
    IF NOT FOUND THEN PERFORM _tolak('SATUAN_TIDAK_VALID', jsonb_build_object('baris', i)); END IF;
    v_qty := (v_bn ->> 'qty')::numeric;
    IF NOT v_b.qty_pecahan_boleh AND (v_qty <> trunc(v_qty) OR v_qty * v_sj.isi <> trunc(v_qty * v_sj.isi)) THEN
      PERFORM _tolak('QTY_HARUS_BULAT', jsonb_build_object('baris', i));
    END IF;
    IF v_qty * 10 <> trunc(v_qty * 10) THEN PERFORM _tolak('QTY_PECAHAN_TIDAK_VALID', jsonb_build_object('baris', i)); END IF;
    v_qd := v_qty * v_sj.isi;
    IF v_qd <> round(v_qd, 3) OR v_qd > 99999999999.999 THEN PERFORM _tolak('QTY_TIDAK_VALID', jsonb_build_object('baris', i)); END IF;
    v_setuju_harga := NULL;
    IF jsonb_typeof(v_bn -> 'harga_manual') = 'object' THEN
      -- [rev 3.16] A manual price no longer needs an approval (decision 286): HARGA_MANUAL_PERLU_PERSETUJUAN
      -- is no longer raised. A line that still carries an approval id (an older device, a held cart) is
      -- checked and used as before.
      v_setuju_harga := (v_bn -> 'harga_manual' ->> 'persetujuan_id')::uuid;
      v_harga := (v_bn -> 'harga_manual' ->> 'harga')::bigint;
      v_sumber := 'manual'; v_tingkat_dipakai := NULL;
      IF v_setuju_harga IS NOT NULL THEN
        v_pakai := v_pakai || jsonb_build_array(jsonb_build_object('id', v_setuju_harga, 'jenis', 'harga_manual'));
      END IF;
    ELSE
      v_hb := _harga_berlaku(v_sj.id, v_tingkat, v_waktu_harga);
      v_harga := (v_hb ->> 'harga')::bigint;
      v_tingkat_dipakai := v_hb ->> 'tingkat_dipakai';
      v_sumber := CASE WHEN (v_hb ->> 'pakai_standar')::boolean THEN 'standar_pengganti' ELSE 'tingkat' END;
      IF (v_hb ->> 'pakai_standar')::boolean THEN
        v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('kode', 'HARGA_STANDAR_DIPAKAI',
          'pesan', pesan_kode('HARGA_STANDAR_DIPAKAI'), 'rincian', jsonb_build_object('baris', i)));
      END IF;
    END IF;
    v_baris := v_baris || jsonb_build_array(jsonb_build_object('no_baris', i, 'barang_id', v_b.id, 'satuan_jual_id', v_sj.id,
      'kode', v_b.kode, 'nama', v_b.nama, 'satuan', v_sj.satuan, 'isi', v_sj.isi, 'qty', v_qty, 'qty_dasar', v_qd,
      'harga', v_harga, 'sumber', v_sumber, 'tingkat_dipakai', v_tingkat_dipakai, 'harga_persetujuan_id', v_setuju_harga,
      'kode_barang_djp', v_b.kode_barang_djp, 'kode_satuan_djp', v_sj.kode_satuan_djp,
      'satuan_asal_id', v_bn ->> 'satuan_asal_id'));
    v_masuk_hitung := v_masuk_hitung || jsonb_build_array(jsonb_build_object('qty', v_bn ->> 'qty', 'harga_satuan', v_harga));
    v_subtotal := v_subtotal + bagi_bulat(v_qty * 1000 * v_harga, 1000);
  END LOOP;

  -- 9. Cheaper tier, judged per line on the effective prices
  IF v_tingkat <> v_tingkat_sendiri THEN
    FOR v_x IN SELECT value FROM jsonb_array_elements(v_baris) LOOP
      CONTINUE WHEN v_x ->> 'sumber' = 'manual';
      v_hs := _harga_berlaku((v_x ->> 'satuan_jual_id')::uuid, v_tingkat_sendiri, v_waktu_harga);
      IF (v_x ->> 'harga')::bigint < (v_hs ->> 'harga')::bigint AND p_n ->> 'persetujuan_tingkat_id' IS NULL THEN
        PERFORM _tolak('TINGKAT_PERLU_PERSETUJUAN', jsonb_build_object('baris', (v_x ->> 'no_baris')::int,
          'harga_tingkat', (v_x ->> 'harga')::bigint, 'harga_sendiri', (v_hs ->> 'harga')::bigint));
      END IF;
    END LOOP;
  END IF;
  IF p_n ->> 'persetujuan_tingkat_id' IS NOT NULL THEN
    v_pakai := v_pakai || jsonb_build_array(jsonb_build_object('id', p_n ->> 'persetujuan_tingkat_id', 'jenis', 'tingkat_murah'));
  END IF;

  -- 10. Discount and fee
  IF v_diskon > 0 AND NOT (v_diskon <= v_t.batas_diskon_bebas OR v_diskon * 100 <= v_t.batas_diskon_bebas_persen * v_subtotal)
     AND p_n ->> 'diskon_persetujuan_id' IS NULL THEN
    PERFORM _tolak('DISKON_PERLU_PERSETUJUAN', jsonb_build_object('batas', v_t.batas_diskon_bebas,
      'batas_persen', v_t.batas_diskon_bebas_persen, 'subtotal', v_subtotal::bigint));
  END IF;
  IF p_n ->> 'diskon_persetujuan_id' IS NOT NULL THEN
    v_pakai := v_pakai || jsonb_build_array(jsonb_build_object('id', p_n ->> 'diskon_persetujuan_id', 'jenis', 'diskon'));
  END IF;
  IF v_ongkir NOT BETWEEN 0 AND 100000000 THEN PERFORM _tolak('ONGKIR_TIDAK_VALID', jsonb_build_object('maks', 100000000)); END IF;
  IF v_ongkir > v_t.batas_ongkir_bebas AND p_n ->> 'persetujuan_ongkir_id' IS NULL THEN
    PERFORM _tolak('ONGKIR_PERLU_PERSETUJUAN', jsonb_build_object('batas', v_t.batas_ongkir_bebas));
  END IF;
  IF p_n ->> 'persetujuan_ongkir_id' IS NOT NULL THEN
    v_pakai := v_pakai || jsonb_build_array(jsonb_build_object('id', p_n ->> 'persetujuan_ongkir_id', 'jenis', 'ongkir'));
  END IF;

  -- 11. Compute (hitung_nota's own codes are refusals)
  v_pajak_h := jsonb_build_object('pkp', v_p.pkp, 'aturan_pembulatan', v_p.aturan_pembulatan, 'tarif_ppn_bp', v_p.tarif_ppn_bp,
      'dpp_pembilang', v_p.dpp_pembilang, 'dpp_penyebut', v_p.dpp_penyebut,
      'dasar_ppn_faktur', v_p.dasar_ppn_faktur, 'dasar_ppn_eceran', v_p.dasar_ppn_eceran);
  v_h := hitung_nota(jsonb_build_object(
    'pajak', v_pajak_h,
    'jenis_nota', p_n ->> 'jenis_nota', 'baris', v_masuk_hitung, 'diskon', v_diskon, 'ongkir', v_ongkir));
  v_total := (v_h ->> 'total')::bigint;

  -- 12. "Harga berubah, muat ulang"
  IF (p_n ->> 'total_tampil')::bigint <> v_total THEN
    PERFORM _tolak('HARGA_BERUBAH', jsonb_build_object('total_tampil', (p_n ->> 'total_tampil')::bigint, 'total', v_total,
      'baris', (SELECT jsonb_agg(jsonb_build_object('no_baris', (x ->> 'no_baris')::int, 'harga_satuan', (x ->> 'harga')::bigint)
                                 ORDER BY (x ->> 'no_baris')::int) FROM jsonb_array_elements(v_baris) x)));
  END IF;

  -- 13. Payments. A Koreksi replacement (p_opsi.koreksi) gets its rows from _bayar_koreksi, which needs this
  -- nota's total and so runs here, after step 12 (a changed price is HARGA_BERUBAH, not a wrong difference).
  -- [Bug fix, part 2] A 'pindahan' row (money carried from the replaced nota) is not a method the customer
  -- pays with: BAYAR_CAMPUR_BELUM counts only the other rows, so a Koreksi with a carried part and a
  -- difference is not refused as a mixed payment.
  IF p_opsi ? 'koreksi' THEN
    v_bayar := _bayar_koreksi(v_total, p_opsi -> 'koreksi');
  ELSE
    v_bayar := coalesce(p_opsi -> 'pembayaran_tetap', p_n -> 'pembayaran');
  END IF;
  -- [rev 3.17] (decision 287) With the store's bayar_campur_boleh on, more than one such row is taken only as
  -- exactly one tunai row and one transfer row (cash first, the rest by transfer); any other combination (two of
  -- one method, tempo with anything, three rows) is BAYAR_CAMPUR_BELUM {sebab: 'kombinasi'}.
  IF (SELECT count(*) FROM jsonb_array_elements(v_bayar) x WHERE x ->> 'metode' <> 'pindahan') > 1 THEN
    IF NOT v_t.bayar_campur_boleh THEN
      PERFORM _tolak('BAYAR_CAMPUR_BELUM');
    END IF;
    IF (SELECT array_agg(x ->> 'metode' ORDER BY x ->> 'metode') FROM jsonb_array_elements(v_bayar) x
         WHERE x ->> 'metode' <> 'pindahan') IS DISTINCT FROM ARRAY['transfer', 'tunai'] THEN
      PERFORM _tolak('BAYAR_CAMPUR_BELUM', jsonb_build_object('sebab', 'kombinasi'));
    END IF;
  END IF;
  FOR v_e IN SELECT value FROM jsonb_array_elements(v_bayar) LOOP
    v_metode := v_e ->> 'metode';
    IF (v_metode = 'transfer' AND NOT v_t.transfer_aktif) OR (v_metode = 'tempo' AND NOT v_t.tempo_aktif) THEN
      PERFORM _tolak('METODE_TIDAK_AKTIF', jsonb_build_object('metode', v_metode));
    END IF;
    v_jumlah_bayar := v_jumlah_bayar + (v_e ->> 'jumlah')::bigint;
  END LOOP;
  IF v_jumlah_bayar <> v_total THEN
    PERFORM _tolak('BAYAR_TIDAK_SAMA_TOTAL', jsonb_build_object('total', v_total, 'dibayar', v_jumlah_bayar::bigint));
  END IF;
  FOR i IN 0..jsonb_array_length(v_bayar) - 1 LOOP
    v_e := v_bayar -> i;
    v_metode := v_e ->> 'metode';
    v_metode_list := v_metode_list || v_metode;
    IF v_metode = 'tunai' THEN
      IF coalesce((v_e ->> 'uang_diterima')::bigint, (v_e ->> 'jumlah')::bigint) < (v_e ->> 'jumlah')::bigint THEN
        PERFORM _tolak('UANG_KURANG', jsonb_build_object('jumlah', (v_e ->> 'jumlah')::bigint, 'uang_diterima', (v_e ->> 'uang_diterima')::bigint));
      END IF;
      v_bayar := jsonb_set(v_bayar, ARRAY[i::text, 'uang_diterima'],
                           to_jsonb(coalesce((v_e ->> 'uang_diterima')::bigint, (v_e ->> 'jumlah')::bigint)));
      IF NOT v_ada_sesi THEN
        SELECT * INTO v_sesi FROM sesi_kas WHERE toko_terbuka = p_toko;
        IF NOT FOUND THEN PERFORM _tolak('SESI_KAS_BELUM_DIBUKA'); END IF;
        IF v_sesi.tanggal < v_hari_ini THEN PERFORM _tolak('SESI_KAS_HARI_LALU', jsonb_build_object('tanggal', v_sesi.tanggal)); END IF;
        v_ada_sesi := true; v_sesi_id := v_sesi.id;
      END IF;
    ELSIF v_metode = 'tempo' THEN
      IF v_plg.id = c_umum THEN PERFORM _tolak('TEMPO_PERLU_PELANGGAN'); END IF;
      v_ada_tempo := true; v_tempo_jumlah := v_tempo_jumlah + (v_e ->> 'jumlah')::bigint;
    END IF;
  END LOOP;
  IF v_ada_tempo THEN
    v_pakai_tempo := v_ada_syarat AND v_s.tempo_boleh AND v_s.limit_tempo IS NOT NULL AND v_s.lama_tempo_hari IS NOT NULL;
    v_limit := CASE WHEN v_pakai_tempo THEN v_s.limit_tempo ELSE 0 END;
    v_hari := CASE WHEN v_pakai_tempo THEN v_s.lama_tempo_hari ELSE 0 END;
    -- [rev 3.6, Builder decision] A Koreksi replacement leaves the old nota out of the limit sum only
    -- (p_kecuali: its debt is replaced, not added); its overdue balance still counts as overdue, so a
    -- correction that keeps tempo on an overdue debt needs a tempo_lewat approval like any tempo sale to that
    -- customer. Otherwise the new due date (v_tanggal + hari) would turn the overdue debt into a current one
    -- with only the koreksi approval (review of the cashier core). Keeping the old due date instead is not
    -- possible: nota.jatuh_tempo >= nota.tanggal (2.3.14 row rule).
    SELECT x.saldo INTO v_saldo FROM _saldo_tempo(p_toko, v_plg.id, v_hari_ini, v_mengganti) x;
    SELECT x.saldo_lewat INTO v_lewat FROM _saldo_tempo(p_toko, v_plg.id, v_hari_ini) x;
    IF p_n ->> 'persetujuan_tempo_id' IS NULL THEN
      IF NOT v_pakai_tempo THEN PERFORM _tolak('TEMPO_TIDAK_DIIZINKAN'); END IF;
      IF v_lewat > 0 THEN PERFORM _tolak('TEMPO_JATUH_TEMPO', jsonb_build_object('saldo_lewat', v_lewat)); END IF;
      IF v_saldo + v_tempo_jumlah > v_limit THEN
        PERFORM _tolak('TEMPO_LEWAT_LIMIT', jsonb_build_object('limit', v_limit, 'saldo', v_saldo, 'jumlah', v_tempo_jumlah));
      END IF;
    END IF;
    -- other stores: a warning only (9B); nothing of the other store is read beyond its balance. [rev 3.29, decision 301] The
    -- store and the amount are told only to a caller who is an active member of that store; anyone else gets the bare warning.
    FOR v_r IN SELECT t.id, (SELECT x.saldo_lewat FROM _saldo_tempo(t.id, v_plg.id, v_hari_ini) x) AS lewat
                 FROM toko t WHERE t.id <> p_toko ORDER BY t.id LOOP
      IF v_r.lewat > 0 THEN
        v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('kode', 'TEMPO_JATUH_TEMPO_TOKO_LAIN',
          'pesan', pesan_kode('TEMPO_JATUH_TEMPO_TOKO_LAIN'), 'rincian', CASE WHEN _peran_di(ctx ->> 'uid', v_r.id) IS NOT NULL
                            THEN jsonb_build_object('toko_id', v_r.id, 'saldo_lewat', v_r.lewat) ELSE '{}'::jsonb END));
      END IF;
    END LOOP;
    v_jatuh_tempo := v_tanggal + v_hari;
  END IF;
  IF p_n ->> 'persetujuan_tempo_id' IS NOT NULL THEN
    v_pakai := v_pakai || jsonb_build_array(jsonb_build_object('id', p_n ->> 'persetujuan_tempo_id', 'jenis', 'tempo_lewat'));
  END IF;

  -- 7 (approval build). Each reference is used once, after step 13, with nilai_banding = the nota total.
  FOR v_r IN SELECT DISTINCT ON (x ->> 'id', x ->> 'jenis') (x ->> 'id')::uuid AS id, x ->> 'jenis' AS jenis, ord
               FROM jsonb_array_elements(v_pakai) WITH ORDINALITY AS a(x, ord)
              ORDER BY x ->> 'id', x ->> 'jenis', ord LOOP
    -- [rev 3.6] bound to this entry: the nota it replaces (NULL for a new sale) and the figure approved
    -- [rev 3.7] and to this cart: its save key and its customer (decision 182)
    PERFORM _pakai_persetujuan(v_ctx, v_r.id, v_r.jenis, v_total, jsonb_build_object('nota_id', v_mengganti,
      'kunci_perangkat', (ctx ->> 'kunci')::uuid, 'pelanggan_id', v_plg.id) || CASE v_r.jenis
      WHEN 'diskon' THEN jsonb_build_object('diskon', v_diskon)
      WHEN 'ongkir' THEN jsonb_build_object('ongkir', v_ongkir)
      WHEN 'tingkat_murah' THEN jsonb_build_object('tingkat_harga', v_tingkat)
      WHEN 'harga_manual' THEN jsonb_build_object('baris', (SELECT jsonb_agg(jsonb_build_object('satuan_jual_id', x ->> 'satuan_jual_id',
          'harga', (x ->> 'harga')::bigint) ORDER BY (x ->> 'no_baris')::int) FROM jsonb_array_elements(v_baris) x
         WHERE x ->> 'harga_persetujuan_id' = v_r.id::text))
      ELSE '{}'::jsonb END);
  END LOOP;

  -- 14. Project and commission [rev 3.52] (decisions 383-388). The project, when named, must exist (an inactive one is
  -- accepted: it is only hidden from the picker). The commission is computed, never typed: the recipient (exists,
  -- active, not Umum, not jenis 'internal', the project's tukang when a project is named; terima_komisi is not
  -- required) has his own tier in THIS store (his syarat row here, 'standar' without one; another store's row is never
  -- read); each goods line's price at that tier at the nota's price time (Standar fallback, NULL when the unit has no
  -- price) is hitung_komisi's harga_dasar, on the line results of step 11 (ongkir never counts). A payload amount
  -- that differs from the computed one is KOMISI_BERUBAH {komisi, selisih}: the device shows the new figure. The stored
  -- amount is the computed one; [rev 3.53] jumlah 0 with a computed 0 stores no commission (decision 398).
  -- [rev 3.56] A line that names satuan_asal_id is part of a big unit the till filled from both stores (old stock first):
  -- its harga_dasar is the recipient's price of THAT unit x the line unit's isi / the big unit's isi, rounded half up as
  -- the buyer's split price is, or NULL when the big unit has no price. The unit must be an active one of the line's item
  -- with a whole isi above the line unit's (SATUAN_TIDAK_VALID {baris}), with or without a recipient. It changes the
  -- commission only (never price, tax or stock) and is not stored on the line.
  IF p_n ->> 'proyek_id' IS NOT NULL THEN
    SELECT * INTO v_proyek FROM proyek WHERE id = (p_n ->> 'proyek_id')::uuid;
    IF NOT FOUND THEN PERFORM _tolak('PROYEK_TIDAK_VALID', jsonb_build_object('proyek_id', p_n ->> 'proyek_id')); END IF;
  END IF;
  FOR v_x IN SELECT value FROM jsonb_array_elements(v_baris) LOOP
    CONTINUE WHEN v_x ->> 'satuan_asal_id' IS NULL;
    PERFORM 1 FROM satuan_jual s WHERE s.id = (v_x ->> 'satuan_asal_id')::uuid AND s.barang_id = (v_x ->> 'barang_id')::uuid
       AND s.aktif AND s.isi = trunc(s.isi) AND s.isi > (v_x ->> 'isi')::numeric;
    IF NOT FOUND THEN PERFORM _tolak('SATUAN_TIDAK_VALID', jsonb_build_object('baris', (v_x ->> 'no_baris')::int)); END IF;
  END LOOP;
  v_k := p_n -> 'komisi';
  IF jsonb_typeof(v_k) = 'object' THEN
    SELECT * INTO v_kp FROM pelanggan WHERE id = (v_k ->> 'penerima_id')::uuid;
    IF NOT FOUND OR NOT v_kp.aktif OR v_kp.id = c_umum OR v_kp.jenis = 'internal'
       OR (v_proyek.id IS NOT NULL AND v_proyek.tukang_id <> v_kp.id) THEN
      PERFORM _tolak('KOMISI_PENERIMA_TIDAK_VALID', jsonb_build_object('penerima_id', v_k ->> 'penerima_id'));
    END IF;
    v_tingkat_komisi := coalesce((SELECT s.tingkat_harga FROM syarat_pelanggan_toko s
                                   WHERE s.pelanggan_id = v_kp.id AND s.toko_id = p_toko), 'standar');
    SELECT jsonb_agg(jsonb_build_object('jumlah', (h ->> 'jumlah')::bigint, 'qty', h ->> 'qty',
             'harga_dasar', CASE WHEN a.id IS NULL
               THEN _harga_dasar_komisi((b.x ->> 'satuan_jual_id')::uuid, v_tingkat_komisi, v_waktu_harga)
               -- [rev 3.56] isi has 3 decimals: x 1000 on both sides keeps bagi_bulat's arguments whole
               ELSE bagi_bulat(_harga_dasar_komisi(a.id, v_tingkat_komisi, v_waktu_harga) * (b.x ->> 'isi')::numeric * 1000,
                               a.isi * 1000)::bigint END)
             ORDER BY (h ->> 'no_baris')::int)
      INTO v_masuk_komisi
      FROM jsonb_array_elements(v_h -> 'baris') h
      CROSS JOIN LATERAL (SELECT v_baris -> ((h ->> 'no_baris')::int - 1) AS x) b
      LEFT JOIN satuan_jual a ON a.id = (b.x ->> 'satuan_asal_id')::uuid
     WHERE h ->> 'jenis_baris' = 'barang';
    v_hk := hitung_komisi(jsonb_build_object('pajak', v_pajak_h, 'selisih_penuh', v_p.komisi_selisih_penuh,
                                             'baris', v_masuk_komisi));
    -- [rev 3.53] (decision 398) The device names the recipient even when its own figure is 0, so the amount is always
    -- computed here: jumlah 0 with a computed 0 saves the nota without a commission; any other difference is refused.
    IF (v_k ->> 'jumlah')::bigint <> (v_hk ->> 'komisi')::bigint THEN
      PERFORM _tolak('KOMISI_BERUBAH', jsonb_build_object('komisi', (v_hk ->> 'komisi')::bigint,
                                                         'selisih', (v_hk ->> 'selisih')::bigint));
    END IF;
    IF (v_hk ->> 'komisi')::bigint < 1 THEN
      v_k := NULL;                                                   -- a recipient but no difference: no commission
    ELSE
      IF (v_hk ->> 'komisi')::bigint > v_total THEN                  -- kept as a guard: komisi <= selisih <= the goods total
        PERFORM _tolak('KOMISI_TIDAK_VALID', jsonb_build_object('jumlah', (v_hk ->> 'komisi')::bigint, 'total', v_total));
      END IF;
      v_k := jsonb_build_object('penerima_id', v_kp.id, 'jumlah', (v_hk ->> 'komisi')::bigint);
    END IF;
  ELSE
    v_k := NULL;
  END IF;

  -- 15. Stock in blokir mode. [rev 3.56] Not for a paper nota: its sale already happened (as decision 303 (3)), so a
  -- shortage becomes an open movement with the STOK_MINUS warning, as in peringatan mode.
  IF v_t.stok_minus = 'blokir' AND v_asal <> 'kertas' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('barang_id', q.barang_id, 'kode', q.kode, 'butuh', q.butuh::text, 'ada', q.ada::text)
                              ORDER BY q.barang_id), '[]') INTO v_kurang
      FROM (SELECT g.barang_id, g.kode, g.butuh,
                   (SELECT coalesce(sum(l.qty_sisa), 0) FROM lapisan_stok l
                     WHERE l.barang_id = g.barang_id AND l.qty_sisa > 0)::numeric(14,3) AS ada
              FROM (SELECT (x ->> 'barang_id')::uuid AS barang_id, min(x ->> 'kode') AS kode,
                           sum((x ->> 'qty_dasar')::numeric)::numeric(14,3) AS butuh
                      FROM jsonb_array_elements(v_baris) x GROUP BY 1) g) q
     WHERE q.butuh > q.ada;
    IF jsonb_array_length(v_kurang) > 0 THEN PERFORM _tolak('STOK_TIDAK_CUKUP', jsonb_build_object('baris', v_kurang)); END IF;
  END IF;

  -- 16. Number (nothing before this step wrote anything but the approval use rows of step 7)
  IF p_opsi ? 'nomor' THEN
    v_nomor := p_opsi ->> 'nomor'; v_urut := NULL;
  ELSE
    v_nn := _nomor_nota_berikut(p_toko, v_hari_ini, v_t.awalan_nota, v_waktu);
    v_nomor := v_nn ->> 'nomor'; v_urut := (v_nn ->> 'nomor_urut')::int;
  END IF;

  -- 17. The nota row
  SELECT nama INTO v_kasir FROM pengguna WHERE uid = ctx ->> 'uid';
  INSERT INTO nota (id, toko_id, nomor, nomor_urut, asal, tanggal, waktu, tanggal_dimasukkan, nomor_kertas, mengganti_nota_id,
      jenis_nota, kode_transaksi, kasir_uid, kasir_nama, sesi_kas_id, pelanggan_id, tingkat_harga,
      subtotal, diskon, diskon_persetujuan_id, ongkir, total, harga_jual, dpp_nilai_lain, ppn, pembulatan,
      pengaturan_pajak_id, pkp, aturan_pembulatan, tarif_ppn_bp,
      toko_nama_nota, toko_alamat, toko_npwp, toko_telepon, toko_rekening_bank, toko_merek, toko_pesan_nota,
      pembeli_nama, pembeli_alamat, pembeli_orang_badan, pembeli_jenis_identitas, pembeli_nomor_identitas,
      komisi_penerima_id, komisi_jumlah, proyek_id, jatuh_tempo, catatan, keranjang_id, kunci_perangkat, permintaan_aksi_id, dibuat_pada)
  VALUES (v_nota, p_toko, v_nomor, v_urut, v_asal, v_tanggal, v_waktu,
      CASE WHEN v_asal = 'kertas' THEN v_hari_ini END, CASE WHEN v_asal = 'kertas' THEN p_opsi ->> 'nomor' END, v_mengganti,
      p_n ->> 'jenis_nota', v_p.kode_transaksi_default, ctx ->> 'uid', v_kasir, v_sesi_id, v_plg.id, v_tingkat,
      (v_h ->> 'subtotal')::bigint, (v_h ->> 'diskon')::bigint, (p_n ->> 'diskon_persetujuan_id')::uuid, (v_h ->> 'ongkir')::bigint,
      v_total, (v_h ->> 'harga_jual')::bigint, (v_h ->> 'dpp_nilai_lain')::bigint, (v_h ->> 'ppn')::bigint, (v_h ->> 'pembulatan')::bigint,
      v_p.id, v_p.pkp, v_p.aturan_pembulatan, v_p.tarif_ppn_bp,
      v_t.nama_nota, v_t.alamat, v_t.npwp, v_t.telepon, v_t.rekening_bank, v_t.merek_cetak, v_t.pesan_nota,
      CASE WHEN v_plg.id = c_umum THEN 'Umum' ELSE v_plg.nama END,
      CASE WHEN v_plg.id = c_umum THEN NULL ELSE v_plg.alamat END,
      CASE WHEN v_plg.id = c_umum THEN 'orang_pribadi' ELSE v_plg.orang_badan END,
      CASE WHEN v_plg.id = c_umum THEN NULL ELSE v_plg.jenis_identitas END,
      CASE WHEN v_plg.id = c_umum THEN NULL ELSE v_plg.nomor_identitas END,
      (v_k ->> 'penerima_id')::uuid, (v_k ->> 'jumlah')::bigint, v_proyek.id, v_jatuh_tempo, p_n ->> 'catatan',
      (p_opsi ->> 'keranjang_id')::uuid, (ctx ->> 'kunci')::uuid, (ctx ->> 'permintaan_id')::uuid, v_waktu);

  -- 18. Line rows (the ongkir line, if any, is last)
  FOR v_x IN SELECT value FROM jsonb_array_elements(v_h -> 'baris') LOOP
    v_bn := CASE WHEN v_x ->> 'jenis_baris' = 'barang' THEN v_baris -> ((v_x ->> 'no_baris')::int - 1) END;
    INSERT INTO baris_nota (id, toko_id, nota_id, no_baris, jenis_baris, barang_id, satuan_jual_id, kode_barang, nama_barang,
        satuan, isi, kode_barang_djp, kode_satuan_djp, qty, qty_dasar, harga_satuan, sumber_harga, tingkat_dipakai,
        harga_persetujuan_id, bruto, diskon_bagian, jumlah, harga_jual, dpp_nilai_lain, ppn, pembulatan, dibuat_pada)
    VALUES (gen_random_uuid(), p_toko, v_nota, (v_x ->> 'no_baris')::int, v_x ->> 'jenis_baris',
        (v_bn ->> 'barang_id')::uuid, (v_bn ->> 'satuan_jual_id')::uuid, v_bn ->> 'kode',
        coalesce(v_bn ->> 'nama', 'Ongkos kirim'), v_bn ->> 'satuan', (v_bn ->> 'isi')::numeric,
        v_bn ->> 'kode_barang_djp', v_bn ->> 'kode_satuan_djp', (v_x ->> 'qty')::numeric,
        coalesce((v_bn ->> 'qty_dasar')::numeric, 0), (v_x ->> 'harga_satuan')::bigint,
        coalesce(v_bn ->> 'sumber', 'ongkir'), v_bn ->> 'tingkat_dipakai', (v_bn ->> 'harga_persetujuan_id')::uuid,
        (v_x ->> 'bruto')::bigint, (v_x ->> 'diskon_bagian')::bigint, (v_x ->> 'jumlah')::bigint,
        (v_x ->> 'harga_jual')::bigint, (v_x ->> 'dpp_nilai_lain')::bigint, (v_x ->> 'ppn')::bigint,
        (v_x ->> 'pembulatan')::bigint, v_waktu);
  END LOOP;

  -- 19. Stock, ordered by (barang_id, no_baris): the layer locks follow the 4.3 order
  FOR v_r IN SELECT bn.id, bn.barang_id, bn.qty_dasar FROM baris_nota bn
              WHERE bn.nota_id = v_nota AND bn.jenis_baris = 'barang' ORDER BY bn.barang_id, bn.no_baris LOOP
    v_x := _ambil_stok_fifo(ctx, v_r.barang_id, v_r.qty_dasar, 'penjualan', v_nota, v_r.id);
    v_peringatan := v_peringatan || (v_x -> 'peringatan');
  END LOOP;

  -- 20. Payments and money
  FOR v_e IN SELECT value FROM jsonb_array_elements(v_bayar) LOOP
    v_metode := v_e ->> 'metode';
    v_pid := gen_random_uuid();
    INSERT INTO pembayaran (id, toko_id, nota_id, piutang_awal_id, jenis, metode, jumlah, uang_diterima, kembalian, referensi,
        nota_asal_id, tanggal, waktu, sesi_kas_id, kasir_uid, kasir_nama, permintaan_aksi_id, dibuat_pada)
    VALUES (v_pid, p_toko, v_nota, NULL, coalesce(v_e ->> 'jenis', 'pada_nota'), v_metode, (v_e ->> 'jumlah')::bigint,
        CASE WHEN v_metode = 'tunai' THEN (v_e ->> 'uang_diterima')::bigint END,
        CASE WHEN v_metode = 'tunai' THEN (v_e ->> 'uang_diterima')::bigint - (v_e ->> 'jumlah')::bigint END,
        CASE WHEN v_metode = 'transfer' THEN v_e ->> 'referensi' END, (v_e ->> 'nota_asal_id')::uuid,
        v_hari_ini, v_waktu, CASE WHEN v_metode = 'tunai' THEN v_sesi_id END,
        ctx ->> 'uid', v_kasir, (ctx ->> 'permintaan_id')::uuid, v_waktu);
    IF v_metode IN ('tunai', 'transfer') THEN
      INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
          piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
          dibuat_oleh, permintaan_aksi_id, dibuat_pada)
      VALUES (gen_random_uuid(), p_toko, CASE v_metode WHEN 'tunai' THEN 'laci' ELSE 'rekening' END,
          CASE WHEN v_metode = 'tunai' THEN v_sesi_id END, 'penjualan', (v_e ->> 'jumlah')::bigint, v_hari_ini, v_waktu,
          v_nota, v_pid, NULL, NULL, NULL, NULL, false, false, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
    END IF;
  END LOOP;

  -- 21. Print list
  IF (p_n ->> 'minta_cetak')::boolean THEN
    v_antrian := gen_random_uuid();
    INSERT INTO antrian_cetak (id, toko_id, jenis_dokumen, nota_id, pembayaran_id, sesi_kas_id, salinan, cetak_ulang,
        diminta_oleh, diminta_pada, perangkat, status, dicetak_pada, dicetak_oleh)
    VALUES (v_antrian, p_toko, 'nota', v_nota, NULL, NULL, coalesce((p_n ->> 'salinan')::int, v_t.salinan_cetak), false,
        ctx ->> 'uid', v_waktu, p_n ->> 'perangkat', 'menunggu', NULL, NULL);
  END IF;

  -- 22. Audit; [rev 3.54] (decision 409) with how the commission was computed when the payload names a recipient (also
  -- when it came to 0): his tier, the net price difference and the amount. Selling prices only, never a cost.
  PERFORM _audit(ctx, p_toko, 'nota', v_nota::text, NULL, jsonb_build_object('nomor', v_nomor, 'tanggal', v_tanggal,
    'total', v_total, 'ppn', (v_h ->> 'ppn')::bigint, 'pelanggan_id', v_plg.id,
    'metode', to_jsonb(v_metode_list), 'jumlah_baris', jsonb_array_length(v_h -> 'baris'))
    || CASE WHEN v_hk IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('komisi', jsonb_build_object('penerima_id', v_kp.id,
         'tingkat', v_tingkat_komisi, 'selisih', (v_hk ->> 'selisih')::bigint, 'komisi', (v_hk ->> 'komisi')::bigint)) END);

  -- 23. Answer
  RETURN jsonb_build_object('data', jsonb_build_object('nota', _nota_json(v_nota), 'antrian_cetak_id', v_antrian),
                            'peringatan', v_peringatan);
END $$;

-- The 5.4 nota object, from the snapshot columns only. Quantities as strings with 3 decimals, instants
-- through _iso, money as JSON integers. [Builder decision] pembayaran is ordered by id, so a reprint read
-- (notaDariBaca, packages/kontrak cetak.ts) can order it the same way without a sort key of its own.
-- [rev 3.17] (decision 287) ordered by method first (tunai, transfer, tempo, then pindahan), then waktu, then id,
-- so a mixed nota always prints Tunai before Transfer; notaDariBaris sorts the same way.
CREATE OR REPLACE FUNCTION _nota_json(p_nota uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'id', n.id, 'nomor', n.nomor, 'tanggal', n.tanggal, 'waktu', _iso(n.waktu), 'toko_id', n.toko_id, 'asal', n.asal,
    'jenis_nota', n.jenis_nota, 'kode_transaksi', n.kode_transaksi, 'nomor_kertas', n.nomor_kertas,
    'tanggal_dimasukkan', n.tanggal_dimasukkan, 'mengganti_nota_id', n.mengganti_nota_id,
    'kasir_uid', n.kasir_uid, 'kasir_nama', n.kasir_nama,
    'toko', jsonb_build_object('nama_nota', n.toko_nama_nota, 'alamat', n.toko_alamat, 'npwp', n.toko_npwp,
                               'telepon', n.toko_telepon, 'rekening_bank', n.toko_rekening_bank, 'pkp', n.pkp,
                               'merek', n.toko_merek, 'pesan_nota', n.toko_pesan_nota),
    'pelanggan_id', n.pelanggan_id,
    'pembeli', jsonb_build_object('nama', n.pembeli_nama, 'alamat', n.pembeli_alamat,
                                  'jenis_identitas', n.pembeli_jenis_identitas, 'nomor_identitas', n.pembeli_nomor_identitas),
    'tingkat_harga', n.tingkat_harga,
    'subtotal', n.subtotal, 'diskon', n.diskon, 'ongkir', n.ongkir, 'total', n.total,
    'harga_jual', n.harga_jual, 'dpp_nilai_lain', n.dpp_nilai_lain, 'ppn', n.ppn, 'pembulatan', n.pembulatan,
    'jatuh_tempo', n.jatuh_tempo,
    'pembayaran', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'jenis', b.jenis, 'metode', b.metode,
                              'jumlah', b.jumlah, 'uang_diterima', b.uang_diterima, 'kembalian', b.kembalian,
                              'referensi', b.referensi, 'nota_asal_id', b.nota_asal_id)
                              ORDER BY CASE b.metode WHEN 'tunai' THEN 0 WHEN 'transfer' THEN 1 WHEN 'tempo' THEN 2 ELSE 3 END,
                                       b.waktu, b.id)
                              FROM pembayaran b WHERE b.nota_id = n.id AND b.jenis IN ('pada_nota', 'pindahan')), '[]'::jsonb),
    'komisi', CASE WHEN n.komisi_penerima_id IS NULL THEN NULL
                   ELSE jsonb_build_object('penerima_id', n.komisi_penerima_id, 'jumlah', n.komisi_jumlah) END,
    'proyek_id', n.proyek_id,   -- [rev 3.52] (decision 385)
    'baris', coalesce((SELECT jsonb_agg(jsonb_build_object('no_baris', r.no_baris, 'jenis_baris', r.jenis_baris,
                              'barang_id', r.barang_id, 'satuan_jual_id', r.satuan_jual_id, 'kode_barang', r.kode_barang,
                              'nama_barang', r.nama_barang, 'satuan', r.satuan, 'isi', (r.isi::numeric(14,3))::text,
                              'qty', (r.qty::numeric(14,3))::text, 'harga_satuan', r.harga_satuan,
                              'sumber_harga', r.sumber_harga, 'tingkat_dipakai', r.tingkat_dipakai,
                              'bruto', r.bruto, 'diskon_bagian', r.diskon_bagian, 'jumlah', r.jumlah,
                              'harga_jual', r.harga_jual, 'dpp_nilai_lain', r.dpp_nilai_lain, 'ppn', r.ppn,
                              'pembulatan', r.pembulatan) ORDER BY r.no_baris)
                         FROM baris_nota r WHERE r.nota_id = n.id), '[]'::jsonb))
    FROM nota n WHERE n.id = p_nota
$$;

-- ---------------------------------------------------------------------------------------------------------
-- Part 2 of the cashier core: held notas, Koreksi and Batalkan (4.5 "Koreksi and Batalkan", rule 6).

-- Koreksi money, steps 2-5 of 4.5 "Koreksi money", for a replacement whose total is p_total. p_k is
-- {dibayar: P (= _dibayar(old)), nota_asal_id, selisih: {metode, uang_diterima, referensi} | null}.
-- Returns the replacement's payment rows for _simpan_satu_nota step 13: the carried part least(P, T) as a
-- 'pindahan' row (no money row), and T - P as a 'pada_nota' row when more is to pay. Money back (P > T) is
-- booked on the old nota by koreksi_nota itself. A selisih that does not match the direction is refused.
CREATE OR REPLACE FUNCTION _bayar_koreksi(p_total bigint, p_k jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_p bigint := (p_k ->> 'dibayar')::bigint; v_s jsonb := p_k -> 'selisih'; v_rows jsonb := '[]'::jsonb;
BEGIN
  IF jsonb_typeof(v_s) IS DISTINCT FROM 'object' THEN v_s := NULL; END IF;
  IF least(v_p, p_total) > 0 THEN
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('jenis', 'pindahan', 'metode', 'pindahan',
      'jumlah', least(v_p, p_total), 'uang_diterima', NULL, 'referensi', NULL, 'nota_asal_id', p_k ->> 'nota_asal_id'));
  END IF;
  IF p_total > v_p THEN
    IF v_s IS NULL THEN
      PERFORM _tolak('KOREKSI_SELISIH_TIDAK_VALID', jsonb_build_object('arah', 'tambah', 'jumlah', p_total - v_p));
    END IF;
    v_rows := v_rows || jsonb_build_array(jsonb_build_object('jenis', 'pada_nota', 'metode', v_s ->> 'metode',
      'jumlah', p_total - v_p, 'uang_diterima', v_s -> 'uang_diterima', 'referensi', v_s ->> 'referensi'));
  ELSIF v_p > p_total THEN
    IF v_s IS NULL OR v_s ->> 'metode' NOT IN ('tunai', 'transfer') THEN
      PERFORM _tolak('KOREKSI_SELISIH_TIDAK_VALID', jsonb_build_object('arah', 'kembali', 'jumlah', v_p - p_total));
    END IF;
  ELSIF v_s IS NOT NULL THEN
    PERFORM _tolak('KOREKSI_SELISIH_TIDAK_VALID', jsonb_build_object('arah', 'nol', 'jumlah', 0));
  END IF;
  RETURN v_rows;
END $$;

-- The next free replacement number of a nota in its store: <base>-K, then <base>-K2, -K3, ... where <base> is
-- the number without a trailing -K / -Kn (so a replacement of a replacement continues the chain).
CREATE OR REPLACE FUNCTION _nomor_pengganti(p_toko uuid, p_nomor text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE v_dasar text := regexp_replace(p_nomor, '-K[0-9]*$', ''); v_k int := 1; v_n text;
BEGIN
  LOOP
    v_n := v_dasar || '-K' || CASE WHEN v_k = 1 THEN '' ELSE v_k::text END;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM nota WHERE toko_id = p_toko AND nomor = v_n);
    v_k := v_k + 1;
  END LOOP;
  RETURN v_n;
END $$;

-- The stock of an ended nota comes back (4.5 "Koreksi and Batalkan"): every outgoing movement of the nota not
-- reversed yet, per item in ascending barang_id (4.3 step 4), layer movements in FIFO order of their layer,
-- then the open ones. Returns the items touched, ascending.
CREATE OR REPLACE FUNCTION _balik_stok_nota(ctx jsonb, p_nota uuid, p_jenis text) RETURNS uuid[]
LANGUAGE plpgsql AS $$
DECLARE v_m mutasi_stok; v_barang uuid[] := '{}';
BEGIN
  FOR v_m IN SELECT m.* FROM mutasi_stok m LEFT JOIN lapisan_stok l ON l.id = m.lapisan_stok_id
              WHERE m.nota_id = p_nota AND m.qty < 0
                AND NOT EXISTS (SELECT 1 FROM mutasi_stok r WHERE r.membalik_mutasi_id = m.id)
              ORDER BY m.barang_id, m.terbuka, l.tanggal_masuk, l.dibuat_pada, l.id, m.waktu, m.id LOOP
    IF v_m.terbuka THEN
      PERFORM _balik_terbuka(ctx, v_m, p_jenis);
    ELSE
      PERFORM _kembali_ke_lapisan(ctx, v_m, p_jenis);
    END IF;
    IF NOT v_m.barang_id = ANY (v_barang) THEN v_barang := v_barang || v_m.barang_id; END IF;
  END LOOP;
  RETURN v_barang;
END $$;

-- Money back on an ended nota: a 'pengembalian' payment row on the nota and its mutasi_uang (-), on today's
-- drawer (tunai, SESI_KAS_* codes) or the bank account (transfer). Returns the payment id.
CREATE OR REPLACE FUNCTION _kembalikan_uang(ctx jsonb, p_nota nota, p_jumlah bigint, p_metode text, p_referensi text)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_sesi uuid; v_id uuid := gen_random_uuid(); v_kasir text;
BEGIN
  IF p_metode = 'tunai' THEN v_sesi := (_sesi_hari_ini(ctx, p_nota.toko_id)).id; END IF;
  SELECT nama INTO v_kasir FROM pengguna WHERE uid = ctx ->> 'uid';
  INSERT INTO pembayaran (id, toko_id, nota_id, piutang_awal_id, jenis, metode, jumlah, uang_diterima, kembalian, referensi,
      nota_asal_id, tanggal, waktu, sesi_kas_id, kasir_uid, kasir_nama, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, p_nota.toko_id, p_nota.id, NULL, 'pengembalian', p_metode, p_jumlah, NULL, NULL,
      CASE WHEN p_metode = 'transfer' THEN p_referensi END, NULL, v_tanggal, v_waktu, v_sesi,
      ctx ->> 'uid', v_kasir, (ctx ->> 'permintaan_id')::uuid, v_waktu);
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), p_nota.toko_id, CASE p_metode WHEN 'tunai' THEN 'laci' ELSE 'rekening' END, v_sesi,
      'pengembalian', -p_jumlah, v_tanggal, v_waktu, p_nota.id, v_id, NULL, NULL, NULL, NULL, false, false,
      ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  RETURN v_id;
END $$;

-- The nota of this store to end, read under the store lock: NOTA_TIDAK_DITEMUKAN (also for the other
-- store's nota: no store ever ends the other's), NOTA_SUDAH_BERAKHIR {jenis, nota_pengganti_id}.
CREATE OR REPLACE FUNCTION _nota_untuk_diakhiri(p_toko uuid, p_nota uuid) RETURNS nota
LANGUAGE plpgsql AS $$
DECLARE v_n nota; v_k kejadian_nota;
BEGIN
  SELECT * INTO v_n FROM nota WHERE id = p_nota AND toko_id = p_toko;
  IF NOT FOUND THEN PERFORM _tolak('NOTA_TIDAK_DITEMUKAN', jsonb_build_object('nota_id', p_nota)); END IF;
  SELECT * INTO v_k FROM kejadian_nota WHERE nota_akhir = p_nota;
  IF FOUND THEN
    PERFORM _tolak('NOTA_SUDAH_BERAKHIR', jsonb_build_object('nota_id', p_nota, 'nomor', v_n.nomor, 'jenis', v_k.jenis,
      'nota_pengganti_id', v_k.nota_pengganti_id));
  END IF;
  RETURN v_n;
END $$;

-- [rev 3.26] (decision 298) The owner's Coretax task of an ended nota (2.3.17): one kejadian_nota row
-- 'tugas_coretax' whose kind follows what Coretax needs: 'perlu_pengganti' when the nota was replaced by another
-- faktur_pajak nota, 'perlu_pembatalan' when it was cancelled or replaced by an eceran nota (no replacement faktur
-- can ever be recorded then). Written by _akhiri_nota (the nota was already recorded in Coretax) and by
-- catat_coretax (the nota had already ended); the caller holds the store lock and has decided the task is due.
-- Returns the kind.
CREATE OR REPLACE FUNCTION _buka_tugas_coretax(ctx jsonb, p_nota nota) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_jenis text;
BEGIN
  SELECT CASE WHEN k.jenis = 'diganti' AND g.jenis_nota = 'faktur_pajak' THEN 'perlu_pengganti' ELSE 'perlu_pembatalan' END
    INTO v_jenis
    FROM kejadian_nota k LEFT JOIN nota g ON g.id = k.nota_pengganti_id
   WHERE k.nota_akhir = p_nota.id;
  IF NOT FOUND THEN RAISE EXCEPTION '_buka_tugas_coretax: nota % has not ended', p_nota.id; END IF;
  INSERT INTO kejadian_nota (id, toko_id, nota_id, jenis, nota_akhir, nota_pengganti_id, alasan, persetujuan_id,
      coretax_nomor, coretax_tanggal, coretax_status, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), p_nota.toko_id, p_nota.id, 'tugas_coretax', NULL, NULL, NULL, NULL,
      NULL, NULL, v_jenis, v_tanggal, v_waktu, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  RETURN v_jenis;
END $$;

-- The end of a nota: kejadian_nota 'diganti' / 'dibatalkan' and, when its faktur is already in Coretax (a
-- 'coretax' row), the owner's task row 'tugas_coretax' (_buka_tugas_coretax, [rev 3.26] its kind by the
-- replacement's jenis_nota). Returns whether a task was added.
CREATE OR REPLACE FUNCTION _akhiri_nota(ctx jsonb, p_nota nota, p_jenis text, p_pengganti uuid, p_alasan text,
                                        p_persetujuan uuid) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_tugas boolean := EXISTS (SELECT 1 FROM kejadian_nota k WHERE k.nota_id = p_nota.id AND k.jenis = 'coretax');
BEGIN
  INSERT INTO kejadian_nota (id, toko_id, nota_id, jenis, nota_akhir, nota_pengganti_id, alasan, persetujuan_id,
      coretax_nomor, coretax_tanggal, coretax_status, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), p_nota.toko_id, p_nota.id, p_jenis, p_nota.id, p_pengganti, p_alasan, p_persetujuan,
      NULL, NULL, NULL, v_tanggal, v_waktu, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  IF v_tugas THEN
    PERFORM _buka_tugas_coretax(ctx, p_nota);
  END IF;
  RETURN v_tugas;
END $$;

-- koreksi_nota (4.5): {nota_id, alasan, persetujuan_id, pengganti: <simpan_nota payload without versi and
-- pembayaran>, selisih: {metode, uang_diterima, referensi} | null}.
-- Order: caller; payload (the replacement read by _baca_muatan_nota, so its own codes come before any lock);
-- store lock; the old nota (NOTA_TIDAK_DITEMUKAN, NOTA_SUDAH_BERAKHIR); P = _dibayar(old); the old stock back;
-- the replacement through _simpan_satu_nota (asal 'pengganti', nomor <base>-K.., the payment rows of
-- _bayar_koreksi at its step 13, its own approvals); the koreksi approval with nilai_banding = the larger of
-- the old and new totals; money back on the old nota when P > T; the old nota ends ('diganti', Coretax task);
-- _selesaikan_stok_minus per item of both notas, ascending.
-- [Builder decision] The old stock comes back before the replacement is saved, so the replacement takes its
-- units FIFO from the same layers (a price-only Koreksi moves the same units at the same cost and opens no new
-- sale below zero, and blokir mode counts the returned units); the settlement runs once at the end.
-- [Builder decision] A blank alasan is ALASAN_WAJIB (the kejadian_nota row needs one); the replacement's
-- payload errors name its own fields (kolom 'baris[1].qty', not 'pengganti.baris[1].qty').
-- [rev 3.54] (decision 403) The warnings are the replacement's, then KOMISI_LEBIH_BAYAR when the old nota's commission
-- recipient has been paid more than his notas in the store still give (_peringatan_komisi_lebih, 0485).
-- [Builder decision] selisih.uang_diterima only with tunai and selisih.referensi only with transfer, as in a
-- simpan_nota payment (MUATAN_TIDAK_VALID {kolom: 'selisih.…'}).
CREATE OR REPLACE FUNCTION _aksi_koreksi_nota(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid;
  v_id uuid; v_alasan text; v_setuju uuid; v_n jsonb; v_s jsonb := NULL; v_metode text;
  v_lama nota; v_baru nota; v_p bigint; v_t bigint; v_hasil jsonb; v_barang uuid[]; v_b uuid;
  v_pindahan jsonb := NULL; v_selisih jsonb; v_kembali uuid; v_tugas boolean; v_peringatan jsonb;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'nota_id', true, 'nota_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  v_setuju := _m_uuid(m, 'persetujuan_id', true, 'persetujuan_id');
  IF _m_jenis(m, 'pengganti') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pengganti')); END IF;
  v_n := _baca_muatan_nota((m -> 'pengganti') || '{"versi": 1}'::jsonb, '{"pembayaran_tetap": true}');
  IF _m_jenis(m, 'selisih') IS NOT NULL THEN
    IF _m_jenis(m, 'selisih') <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'selisih')); END IF;
    v_metode := _m_pilihan(m -> 'selisih', 'metode', true, 'selisih.metode', ARRAY['tunai', 'transfer', 'tempo']);
    v_s := jsonb_build_object('metode', v_metode,
      'uang_diterima', _m_uang(m -> 'selisih', 'uang_diterima', false, 'selisih.uang_diterima', 0, 9000000000000),
      'referensi', _m_teks(m -> 'selisih', 'referensi', false, 'selisih.referensi', 100));
    IF v_s ->> 'uang_diterima' IS NOT NULL AND v_metode <> 'tunai' THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'selisih.uang_diterima'));
    END IF;
    IF v_s ->> 'referensi' IS NOT NULL AND v_metode <> 'transfer' THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'selisih.referensi'));
    END IF;
  END IF;
  PERFORM _kunci_toko(v_toko);
  v_lama := _nota_untuk_diakhiri(v_toko, v_id);
  v_p := _dibayar(v_lama.id);
  v_barang := _balik_stok_nota(ctx, v_lama.id, 'koreksi');
  v_hasil := _simpan_satu_nota(ctx, v_toko, v_n, jsonb_build_object('asal', 'pengganti',
    'nomor', _nomor_pengganti(v_toko, v_lama.nomor), 'mengganti_nota_id', v_lama.id,
    'koreksi', jsonb_build_object('dibayar', v_p, 'nota_asal_id', v_lama.id, 'selisih', v_s)));
  SELECT * INTO v_baru FROM nota WHERE id = (v_hasil -> 'data' -> 'nota' ->> 'id')::uuid;
  -- [rev 3.31] (decision 303) only a replacement that sells more of a twin than the old nota is checked; nothing
  -- after this point moves the stock of the twin's other store
  PERFORM _cek_kembaran_jual(ctx, v_baru.id, v_lama.id);
  v_t := v_baru.total;
  PERFORM _pakai_persetujuan(ctx, v_setuju, 'koreksi', greatest(v_lama.total, v_t),
    jsonb_build_object('nota_id', v_lama.id, 'total_baru', v_t,                       -- [rev 3.6] this nota, this total
      'uang_kembali', greatest(0, v_p - v_t),                                         -- [rev 3.7] 183, 189
      'pelanggan_id', v_baru.pelanggan_id));                                          -- [rev 3.56] the customer it was asked for
  -- the carried part and the difference, as booked
  SELECT jsonb_build_object('jumlah', b.jumlah, 'pembayaran_id', b.id) INTO v_pindahan
    FROM pembayaran b WHERE b.nota_id = v_baru.id AND b.jenis = 'pindahan';
  IF v_t > v_p THEN
    v_selisih := jsonb_build_object('arah', 'tambah', 'jumlah', v_t - v_p, 'pembayaran_id',
      (SELECT b.id FROM pembayaran b WHERE b.nota_id = v_baru.id AND b.jenis = 'pada_nota'));
  ELSIF v_p > v_t THEN
    v_kembali := _kembalikan_uang(ctx, v_lama, v_p - v_t, v_s ->> 'metode', v_s ->> 'referensi');
    v_selisih := jsonb_build_object('arah', 'kembali', 'jumlah', v_p - v_t, 'pembayaran_id', v_kembali);
  ELSE
    v_selisih := jsonb_build_object('arah', 'nol', 'jumlah', 0, 'pembayaran_id', NULL);
  END IF;
  v_tugas := _akhiri_nota(ctx, v_lama, 'diganti', v_baru.id, v_alasan, v_setuju);
  -- settle what is still open, per item of both notas, ascending (4.3 step 4)
  v_peringatan := coalesce(v_hasil -> 'peringatan', '[]'::jsonb);
  FOR v_b IN SELECT DISTINCT x FROM unnest(v_barang || ARRAY(SELECT bn.barang_id FROM baris_nota bn
                                       WHERE bn.nota_id = v_baru.id AND bn.barang_id IS NOT NULL)) AS x ORDER BY x LOOP
    PERFORM _selesaikan_stok_minus(ctx, v_b);
  END LOOP;
  -- [rev 3.54] (decision 403) the OLD nota's recipient, with the replacement counted (it may name another one, or none)
  v_peringatan := v_peringatan || _peringatan_komisi_lebih(v_toko, v_lama.komisi_penerima_id);
  PERFORM _audit(ctx, v_toko, 'kejadian_nota', v_lama.id::text, NULL, jsonb_build_object('jenis', 'diganti',
    'nomor', v_lama.nomor, 'nota_pengganti_id', v_baru.id, 'nomor_pengganti', v_baru.nomor, 'total_lama', v_lama.total,
    'total_baru', v_t, 'dibayar', v_p, 'selisih', v_selisih, 'persetujuan_id', v_setuju, 'alasan', v_alasan));
  RETURN jsonb_build_object('data', jsonb_build_object(
      'nota_lama', jsonb_build_object('id', v_lama.id, 'nomor', v_lama.nomor),
      'nota_baru', v_hasil -> 'data' -> 'nota',
      'antrian_cetak_id', v_hasil -> 'data' -> 'antrian_cetak_id',
      'pindahan', v_pindahan, 'selisih', v_selisih, 'tugas_coretax', v_tugas),
    'peringatan', v_peringatan);
END $$;

-- batalkan_nota (4.5): {nota_id, alasan, persetujuan_id, pengembalian: {metode: 'tunai'|'transfer', referensi} | null}.
-- R = _dibayar(old): R > 0 needs pengembalian (PENGEMBALIAN_WAJIB {jumlah: R}); the money goes back on the old
-- nota (pengembalian row and mutasi_uang -). Tempo still owed needs no row: an ended nota leaves _saldo_tempo.
-- [Builder decision] pengembalian given while nothing was paid (R = 0) is MUATAN_TIDAK_VALID {kolom:
-- 'pengembalian'}: the cashier must see that no money goes back. A blank alasan is ALASAN_WAJIB.
-- [rev 3.54] (decision 403) peringatan: KOMISI_LEBIH_BAYAR, as koreksi_nota.
CREATE OR REPLACE FUNCTION _aksi_batalkan_nota(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid;
  v_id uuid; v_alasan text; v_setuju uuid; v_metode text := NULL; v_ref text := NULL;
  v_lama nota; v_r bigint; v_barang uuid[]; v_b uuid; v_kembali jsonb := NULL; v_pid uuid; v_tugas boolean;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'nota_id', true, 'nota_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  v_setuju := _m_uuid(m, 'persetujuan_id', true, 'persetujuan_id');
  IF _m_jenis(m, 'pengembalian') IS NOT NULL THEN
    IF _m_jenis(m, 'pengembalian') <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pengembalian')); END IF;
    v_metode := _m_pilihan(m -> 'pengembalian', 'metode', true, 'pengembalian.metode', ARRAY['tunai', 'transfer']);
    v_ref := _m_teks(m -> 'pengembalian', 'referensi', false, 'pengembalian.referensi', 100);
    IF v_ref IS NOT NULL AND v_metode <> 'transfer' THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pengembalian.referensi'));
    END IF;
  END IF;
  PERFORM _kunci_toko(v_toko);
  v_lama := _nota_untuk_diakhiri(v_toko, v_id);
  v_r := _dibayar(v_lama.id);
  IF v_r > 0 AND v_metode IS NULL THEN PERFORM _tolak('PENGEMBALIAN_WAJIB', jsonb_build_object('jumlah', v_r)); END IF;
  IF v_r = 0 AND v_metode IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pengembalian')); END IF;
  PERFORM _pakai_persetujuan(ctx, v_setuju, 'batalkan', v_lama.total, jsonb_build_object('nota_id', v_lama.id,  -- [rev 3.6]
    'uang_kembali', v_r));                                                            -- [rev 3.7] 183, 189
  v_barang := _balik_stok_nota(ctx, v_lama.id, 'pembatalan');
  IF v_r > 0 THEN
    v_pid := _kembalikan_uang(ctx, v_lama, v_r, v_metode, v_ref);
    v_kembali := jsonb_build_object('jumlah', v_r, 'pembayaran_id', v_pid, 'metode', v_metode);
  END IF;
  v_tugas := _akhiri_nota(ctx, v_lama, 'dibatalkan', NULL, v_alasan, v_setuju);
  FOREACH v_b IN ARRAY v_barang LOOP                        -- ascending barang_id (_balik_stok_nota)
    PERFORM _selesaikan_stok_minus(ctx, v_b);
  END LOOP;
  PERFORM _audit(ctx, v_toko, 'kejadian_nota', v_lama.id::text, NULL, jsonb_build_object('jenis', 'dibatalkan',
    'nomor', v_lama.nomor, 'total', v_lama.total, 'pengembalian', v_kembali, 'persetujuan_id', v_setuju, 'alasan', v_alasan));
  RETURN jsonb_build_object('data', jsonb_build_object(
      'nota', jsonb_build_object('id', v_lama.id, 'nomor', v_lama.nomor, 'status', 'dibatalkan'),
      'pengembalian', v_kembali, 'tugas_coretax', v_tugas),
    'peringatan', _peringatan_komisi_lebih(v_toko, v_lama.komisi_penerima_id));   -- [rev 3.54] (decision 403)
END $$;

-- tahan_nota (4.5): {nama_tahan, keranjang}. Touches no number, stock or money.
-- [Builder decision] keranjang is the cart as it stands on the device, kept as sent (any JSON object, within the
-- envelope's payload limit): a held cart is often incomplete (no payment chosen yet), and it is checked in
-- full only when it is sent as a nota. nama_tahan 1..40 characters after trim.
CREATE OR REPLACE FUNCTION _aksi_tahan_nota(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v_toko uuid := (ctx ->> 'toko_id')::uuid; v_nama text; v_id uuid := gen_random_uuid();
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_nama := _m_teks(m, 'nama_tahan', true, 'nama_tahan', 40);
  IF _m_jenis(m, 'keranjang') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'keranjang')); END IF;
  INSERT INTO nota_ditahan (id, toko_id, kasir_uid, nama_tahan, muatan, status, selesai_pada, selesai_oleh, dibuat_pada)
  VALUES (v_id, v_toko, ctx ->> 'uid', v_nama, m -> 'keranjang', 'ditahan', NULL, NULL, (ctx ->> 'waktu')::timestamptz);
  PERFORM _audit(ctx, v_toko, 'nota_ditahan', v_id::text, NULL, jsonb_build_object('nama_tahan', v_nama, 'status', 'ditahan'));
  RETURN jsonb_build_object('data', jsonb_build_object('nota_ditahan', jsonb_build_object('id', v_id)), 'peringatan', '[]'::jsonb);
END $$;

-- lanjutkan_nota_ditahan (4.5): {nota_ditahan_id, status: 'dilanjutkan' | 'dibuang'}; once, while 'ditahan'.
-- [Builder decision] Any cashier of the store may continue or drop a held nota (it belongs to the counter,
-- not to the cashier who held it); the row is locked FOR UPDATE, so two tills cannot both continue it.
CREATE OR REPLACE FUNCTION _aksi_lanjutkan_nota_ditahan(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v_toko uuid := (ctx ->> 'toko_id')::uuid; v_id uuid; v_status text; v_d nota_ditahan;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'nota_ditahan_id', true, 'nota_ditahan_id');
  v_status := _m_pilihan(m, 'status', true, 'status', ARRAY['dilanjutkan', 'dibuang']);
  SELECT * INTO v_d FROM nota_ditahan WHERE id = v_id AND toko_id = v_toko FOR UPDATE;
  IF NOT FOUND THEN PERFORM _tolak('NOTA_DITAHAN_TIDAK_DITEMUKAN', jsonb_build_object('nota_ditahan_id', v_id)); END IF;
  IF v_d.status <> 'ditahan' THEN
    PERFORM _tolak('NOTA_DITAHAN_SUDAH_SELESAI', jsonb_build_object('status', v_d.status, 'selesai_oleh', v_d.selesai_oleh));
  END IF;
  UPDATE nota_ditahan SET status = v_status, selesai_pada = (ctx ->> 'waktu')::timestamptz, selesai_oleh = ctx ->> 'uid'
   WHERE id = v_id;
  PERFORM _audit(ctx, v_toko, 'nota_ditahan', v_id::text, jsonb_build_object('status', 'ditahan'), jsonb_build_object('status', v_status));
  RETURN jsonb_build_object('data', jsonb_build_object('nota_ditahan',
    jsonb_build_object('id', v_id, 'status', v_status, 'nama_tahan', v_d.nama_tahan, 'keranjang', v_d.muatan)), 'peringatan', '[]'::jsonb);
END $$;

-- ---------------------------------------------------------------------------------------------------------
-- The paper nota (4.5 row simpan_nota_kertas, 4.5 "Paper nota", section 9 exception).

-- simpan_nota_kertas: {nomor_kertas, tanggal_kertas, persetujuan_id, nota: <simpan_nota payload without
-- versi>}. The nota part is read by _baca_muatan_nota (as a Koreksi replacement is) and saved by
-- _simpan_satu_nota with asal 'kertas', nomor = nomor_kertas (no counter, nomor_urut NULL), the business date
-- tanggal_kertas (tax settings, mulai_jual, nota.tanggal, due date) and the prices in force at the end of that
-- WIB day, never after ctx.waktu; tanggal_dimasukkan, the payments, the drawer and the overdue and limit checks
-- are of today (ctx.tanggal). Checks under the store lock, in order: [rev 3.9] (decision 232) a number of the
-- till's own pattern, ^<awalan_nota>-[0-9]{6}-[0-9]+(-K[0-9]*)?$ without case, is MUATAN_TIDAK_VALID {kolom:
-- 'nomor_kertas', sebab: 'pola_mesin'} (it would take a number the counter hands out later);
-- TANGGAL_KERTAS_TIDAK_VALID {tanggal_kertas, mulai_jual, hari_ini} (after today or before mulai_jual);
-- [rev 3.9] (decision 236) _cek_masa_terbuka(toko, tanggal_kertas); NOMOR_KERTAS_SUDAH_ADA {nomor_kertas,
-- nota_id} (any nota of the store whose number equals it [rev 3.9] (decision 233) without case or outer spaces;
-- nota_toko_nomor_uidx is the last guard of the exact number); then every simpan_nota code; then the approval
-- (kind nota_kertas, nilai_banding the nota total), bound to this entry (decision 228): no nota_id, this save
-- key and customer, this nomor_kertas and tanggal_kertas.
-- [rev 3.56] Last of all, in a store on "Stok minus: Blokir": a paper nota that takes an item below zero (step 15 never
-- refuses a paper nota for stock) needs an approval decided by the pemilik of this store, else
-- PERSETUJUAN_SENDIRI_DILARANG {persetujuan_id, jenis_aksi: 'nota_kertas', diputuskan_oleh, sebab: 'stok_kurang',
-- baris: [{barang_id, kode, kurang}]} (kurang: the quantity short in the base unit, 3 decimals, as text) and nothing
-- is written. A store on Peringatan, and a nota that is not short, are entered on any approval as before.
-- [Builder decision] The number is stored as typed (trimmed by the reader). A nota object that
-- carries versi is read with versi 1 whatever it says (the outer payload's versi is the one checked).
CREATE OR REPLACE FUNCTION _aksi_simpan_nota_kertas(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_hari_ini date := (ctx ->> 'tanggal')::date;
  v_nomor text; v_tanggal date; v_setuju uuid; v_n jsonb; v_t toko; v_ada uuid; v_hasil jsonb; v_nota nota;
  v_kurang jsonb; v_pemutus text;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                                             -- 1
  PERFORM _m_versi(m, 1);                                                                  -- 2
  v_nomor := _m_teks(m, 'nomor_kertas', true, 'nomor_kertas', 40);
  v_tanggal := _m_tanggal(m, 'tanggal_kertas', true, 'tanggal_kertas');
  v_setuju := _m_uuid(m, 'persetujuan_id', true, 'persetujuan_id');
  IF _m_jenis(m, 'nota') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'nota')); END IF;
  v_n := _baca_muatan_nota((m -> 'nota') || '{"versi": 1}'::jsonb, '{}');
  PERFORM _kunci_toko(v_toko);                                                             -- 3
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  -- [rev 3.9] (decision 232) never a number of the till's own pattern (<awalan>-YYMMDD-n, a replacement's -K/-Kn)
  IF v_nomor ~* ('^' || v_t.awalan_nota || '-[0-9]{6}-[0-9]+(-K[0-9]*)?$') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'nomor_kertas', 'sebab', 'pola_mesin'));
  END IF;
  IF v_tanggal > v_hari_ini OR v_tanggal < v_t.mulai_jual THEN
    PERFORM _tolak('TANGGAL_KERTAS_TIDAK_VALID', jsonb_build_object('tanggal_kertas', v_tanggal, 'mulai_jual', v_t.mulai_jual,
      'hari_ini', v_hari_ini));
  END IF;
  PERFORM _cek_masa_terbuka(v_toko, v_tanggal);                                            -- [rev 3.9] (decision 236)
  -- [rev 3.9] (decision 233) one paper number per store without case or outer spaces
  SELECT n.id INTO v_ada FROM nota n WHERE n.toko_id = v_toko AND lower(btrim(n.nomor)) = lower(v_nomor)
   ORDER BY n.dibuat_pada, n.id LIMIT 1;
  IF FOUND THEN PERFORM _tolak('NOMOR_KERTAS_SUDAH_ADA', jsonb_build_object('nomor_kertas', v_nomor, 'nota_id', v_ada)); END IF;
  v_hasil := _simpan_satu_nota(ctx, v_toko, v_n, jsonb_build_object('asal', 'kertas', 'nomor', v_nomor,
    'tanggal_usaha', v_tanggal,
    -- a timestamptz in jsonb keeps its microseconds and offset, so the cast back in _simpan_satu_nota is exact
    'waktu_harga', least((ctx ->> 'waktu')::timestamptz,
                         ((v_tanggal + 1)::timestamp AT TIME ZONE 'Asia/Jakarta') - interval '1 microsecond')));
  SELECT * INTO v_nota FROM nota WHERE id = (v_hasil -> 'data' -> 'nota' ->> 'id')::uuid;
  PERFORM _cek_kembaran_jual(ctx, v_nota.id);        -- [rev 3.31] (decision 303) a paper nota is exempt: returns at once
  PERFORM _pakai_persetujuan(ctx, v_setuju, 'nota_kertas', v_nota.total, jsonb_build_object('nota_id', NULL,
    'kunci_perangkat', (ctx ->> 'kunci')::uuid, 'pelanggan_id', v_nota.pelanggan_id,
    'nomor_kertas', v_nomor, 'tanggal_kertas', v_tanggal));
  -- [rev 3.56] "Stok minus: Blokir". A paper nota is never refused for stock (step 15: its sale already happened), so in a
  -- Blokir store one that takes an item below zero is entered only on an approval decided by the pemilik of this store:
  -- otherwise a senior alone could sell below zero with an approval of their own. Checked last, after every other rule
  -- of the approval; the refusal undoes the nota and the use. The shortage is what this nota left as open movements.
  IF v_t.stok_minus = 'blokir' THEN
    SELECT jsonb_agg(jsonb_build_object('barang_id', q.barang_id, 'kode', q.kode, 'kurang', q.kurang::text) ORDER BY q.kode, q.barang_id)
      INTO v_kurang
      FROM (SELECT ms.barang_id, b.kode, sum(-ms.qty)::numeric(14,3) AS kurang
              FROM mutasi_stok ms JOIN barang b ON b.id = ms.barang_id
             WHERE ms.nota_id = v_nota.id AND ms.terbuka
             GROUP BY ms.barang_id, b.kode) q;
    IF v_kurang IS NOT NULL THEN
      SELECT p.diputuskan_oleh INTO v_pemutus FROM permintaan_persetujuan p WHERE p.kunci_putusan = v_setuju;
      IF _peran_di(v_pemutus, v_toko) IS DISTINCT FROM 'pemilik' THEN
        PERFORM _tolak('PERSETUJUAN_SENDIRI_DILARANG', jsonb_build_object('persetujuan_id', v_setuju, 'jenis_aksi', 'nota_kertas',
          'diputuskan_oleh', v_pemutus, 'sebab', 'stok_kurang', 'baris', v_kurang));
      END IF;
    END IF;
  END IF;
  RETURN v_hasil;
END $$;

-- ---------------------------------------------------------------------------------------------------------
-- The two-store cart (4.5 row simpan_keranjang and "simpan_keranjang and the envelope store"; 4.3 lock order).

-- A refusal raised while one part of a cart is read or saved, raised again with rincian.toko_id = that part's
-- store (4.5: every simpan_nota code with rincian.toko_id), so the screen knows which part to fix and the error
-- log lands on that store (4.2 step 4). Code and message are kept; a rincian that is not an object is kept
-- under 'nilai'. Plain simpan_nota never passes through here, so its answers are unchanged.
CREATE OR REPLACE FUNCTION _tolak_bagian(p_toko uuid, p_kode text, p_pesan text, p_hint text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_r jsonb := _jsonb_aman(p_hint);
BEGIN
  PERFORM _tolak(p_kode, CASE WHEN jsonb_typeof(v_r) = 'object' THEN v_r
                              WHEN v_r IS NULL THEN '{}'::jsonb
                              ELSE jsonb_build_object('nilai', v_r) END || jsonb_build_object('toko_id', p_toko), p_pesan);
END $$;

-- simpan_keranjang: {keranjang_id, bagian: [{toko_id, <simpan_nota payload without versi>} x 2]}. One press of
-- the cashier saves a cart holding items of both stores as two notas, one per owning store, both or none.
-- Order: the caller in the envelope store; the payload (exactly two parts of two different stores, the envelope
-- store one of them, else KERANJANG_TIDAK_VALID); the caller in each part's store (roles J in each); each part
-- read by _baca_muatan_nota; both store locks in ascending toko_id (4.3); a keranjang_id already saved in either
-- store is KERANJANG_TIDAK_VALID {sebab: 'sudah_disimpan'}; then _simpan_satu_nota per part in ascending
-- toko_id with p_opsi {keranjang_id}: each part its own number counter and prefix, tax settings, customer
-- terms, drawer, mulai_jual and approvals (an approval belongs to its own store, _pakai_persetujuan; both
-- parts share ctx.kunci, decision 182). Any refusal of either part refuses the whole cart: the envelope's inner
-- block undoes the other part (no nota, number, stock, money or approval use remains).
-- Answer: {nota: [<nota of the lower toko_id>, <the other>], keranjang_id, bagian: [{toko_id, antrian_cetak_id,
-- peringatan}] in the same order}; the envelope's peringatan is both parts' warnings, in the same order.
-- [Builder decision] keranjang_id or a part's toko_id that is missing or not a uuid, bagian that is not an
-- array and a part that is not an object are MUATAN_TIDAK_VALID {kolom} like any field; a part that carries
-- versi is MUATAN_TIDAK_VALID {kolom: 'versi', toko_id} (the spec's part is a payload without versi). A part's
-- own field errors name its own fields (kolom 'baris[1].qty'), with rincian.toko_id.
-- [Builder decision] A refusal of the lower store's part is answered before the higher part is checked
-- against the database (one refusal per answer, as simpan_nota answers its first).
CREATE OR REPLACE FUNCTION _aksi_simpan_keranjang(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_amplop uuid := (ctx ->> 'toko_id')::uuid;
  v_keranjang uuid; v_n int; v_b jsonb; v_toko uuid[] := ARRAY[NULL, NULL]::uuid[]; v_urut int[]; v_i int;
  v_baca jsonb := '[]'::jsonb; v_hasil jsonb; v_ada nota;
  v_nota jsonb := '[]'::jsonb; v_bagian jsonb := '[]'::jsonb; v_peringatan jsonb := '[]'::jsonb;
  v_kode text; v_pesan text; v_hint text;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                                   -- 1 the envelope store
  PERFORM _m_versi(m, 1);                                                        -- 2 the payload
  v_keranjang := _m_uuid(m, 'keranjang_id', true, 'keranjang_id');
  IF _m_jenis(m, 'bagian') IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'bagian')); END IF;
  v_n := jsonb_array_length(m -> 'bagian');
  IF v_n <> 2 THEN PERFORM _tolak('KERANJANG_TIDAK_VALID', jsonb_build_object('sebab', 'jumlah_bagian', 'jumlah', v_n)); END IF;
  FOR i IN 1..2 LOOP
    v_b := m -> 'bagian' -> (i - 1);
    IF jsonb_typeof(v_b) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'bagian[' || i || ']')); END IF;
    v_toko[i] := _m_uuid(v_b, 'toko_id', true, 'bagian[' || i || '].toko_id');
  END LOOP;
  IF v_toko[1] = v_toko[2] THEN
    -- the store is named as toko_bagian, not toko_id: the caller is not yet checked in it, and rincian.toko_id
    -- decides which store's error log the refusal is filed under
    PERFORM _tolak('KERANJANG_TIDAK_VALID', jsonb_build_object('sebab', 'toko_sama', 'toko_bagian', v_toko[1]));
  END IF;
  IF NOT (v_amplop = ANY (v_toko)) THEN                -- the envelope store is only where the request is found
    PERFORM _tolak('KERANJANG_TIDAK_VALID', jsonb_build_object('sebab', 'toko_amplop', 'toko_amplop', v_amplop,
      'toko_bagian', to_jsonb(v_toko)));
  END IF;
  v_urut := CASE WHEN v_toko[1] < v_toko[2] THEN ARRAY[1, 2] ELSE ARRAY[2, 1] END;   -- ascending toko_id
  FOREACH v_i IN ARRAY v_urut LOOP                                               -- roles J in each store
    PERFORM _cek_pemanggil(ctx, v_toko[v_i]);
  END LOOP;
  FOREACH v_i IN ARRAY v_urut LOOP                                               -- each part, before any lock
    v_b := m -> 'bagian' -> (v_i - 1);
    BEGIN
      IF v_b ? 'versi' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'versi')); END IF;
      v_baca := v_baca || jsonb_build_array(_baca_muatan_nota((v_b - 'toko_id') || '{"versi": 1}'::jsonb, '{}'));
    EXCEPTION WHEN SQLSTATE 'PT400' THEN
      GET STACKED DIAGNOSTICS v_kode = MESSAGE_TEXT, v_pesan = PG_EXCEPTION_DETAIL, v_hint = PG_EXCEPTION_HINT;
      PERFORM _tolak_bagian(v_toko[v_i], v_kode, v_pesan, v_hint);
    END;
  END LOOP;
  -- [Builder decision, review 8 Dec] one cart is one buyer: both parts name the same customer (the normal form
  -- holds the Umum id for none), so one press never records a sale to two different customers
  IF (v_baca -> 0 ->> 'pelanggan_id') IS DISTINCT FROM (v_baca -> 1 ->> 'pelanggan_id') THEN
    PERFORM _tolak('KERANJANG_TIDAK_VALID', jsonb_build_object('sebab', 'pelanggan_beda'));
  END IF;
  PERFORM _kunci_toko(v_toko[v_urut[1]]);                                        -- 3 both store locks, ascending
  PERFORM _kunci_toko(v_toko[v_urut[2]]);
  -- one cart, one nota per store: a keranjang_id already saved is refused here (nota_toko_keranjang_uidx is the
  -- last guard), so a second cart with the same id never adds a nota
  SELECT * INTO v_ada FROM nota WHERE keranjang_id = v_keranjang AND toko_id = ANY (v_toko) ORDER BY toko_id LIMIT 1;
  IF FOUND THEN
    PERFORM _tolak('KERANJANG_TIDAK_VALID', jsonb_build_object('sebab', 'sudah_disimpan', 'keranjang_id', v_keranjang,
      'nota_id', v_ada.id, 'nomor', v_ada.nomor, 'toko_id', v_ada.toko_id));
  END IF;
  FOR j IN 1..2 LOOP                                                             -- 4 per part, ascending toko_id
    v_i := v_urut[j];
    BEGIN
      v_hasil := _simpan_satu_nota(ctx, v_toko[v_i], v_baca -> (j - 1), jsonb_build_object('keranjang_id', v_keranjang));
    EXCEPTION WHEN SQLSTATE 'PT400' THEN
      GET STACKED DIAGNOSTICS v_kode = MESSAGE_TEXT, v_pesan = PG_EXCEPTION_DETAIL, v_hint = PG_EXCEPTION_HINT;
      PERFORM _tolak_bagian(v_toko[v_i], v_kode, v_pesan, v_hint);
    END;
    v_nota := v_nota || jsonb_build_array(v_hasil -> 'data' -> 'nota');
    v_bagian := v_bagian || jsonb_build_array(jsonb_build_object('toko_id', v_toko[v_i],
      'antrian_cetak_id', v_hasil -> 'data' -> 'antrian_cetak_id', 'peringatan', coalesce(v_hasil -> 'peringatan', '[]'::jsonb)));
    v_peringatan := v_peringatan || coalesce(v_hasil -> 'peringatan', '[]'::jsonb);
  END LOOP;
  -- [rev 3.31] (decision 303) the twin check once both parts have taken their stock (a cart that empties the old
  -- stock and takes the rest from its twin passes), per part in ascending toko_id, named by that part's store
  FOR j IN 1..2 LOOP
    BEGIN
      PERFORM _cek_kembaran_jual(ctx, (v_nota -> (j - 1) ->> 'id')::uuid);
    EXCEPTION WHEN SQLSTATE 'PT400' THEN
      GET STACKED DIAGNOSTICS v_kode = MESSAGE_TEXT, v_pesan = PG_EXCEPTION_DETAIL, v_hint = PG_EXCEPTION_HINT;
      PERFORM _tolak_bagian(v_toko[v_urut[j]], v_kode, v_pesan, v_hint);
    END;
  END LOOP;
  RETURN jsonb_build_object('data', jsonb_build_object('nota', v_nota, 'keranjang_id', v_keranjang, 'bagian', v_bagian),
                            'peringatan', v_peringatan);
END $$;

-- ---------------------------------------------------------------------------------------------------------
-- The Coretax record of a faktur nota (4.5 row catat_coretax and "catat_coretax"; 2.3.17).

-- catat_coretax: {nota_id, coretax_nomor, coretax_tanggal, coretax_status}, P, jalur D. Writes one kejadian_nota
-- row jenis 'coretax' with the number, date and status typed from Coretax, on a faktur_pajak nota of the envelope
-- store. A later row supersedes an earlier one (4.5), so a nota may be recorded again; nothing is changed or
-- cleared (no read derives "the newest" yet: the nota reads return every kejadian row with its waktu). The nota
-- row, its lines, payments, stock and cash are untouched.
-- Order: caller; payload (nota_id; coretax_nomor; coretax_tanggal a calendar date; coretax_status; the date not
-- after the business date ctx.tanggal); store lock (4.3, so a Koreksi or Batalkan of the same nota sees this row,
-- or this call sees the nota ended, never half of each); the nota of this store (NOTA_TIDAK_DITEMUKAN, also for
-- the other store's nota, before anything about it is told); NOTA_BUKAN_FAKTUR {nota_id, nomor} for an eceran
-- nota; [rev 3.26] the date not before the nota's tanggal.
-- An ended nota (diganti / dibatalkan) may be recorded: 2.3.17 closes a 'perlu_pembatalan' task with a 'coretax'
-- row on the old nota itself.
-- [Builder decision] A coretax_tanggal after ctx.tanggal is MUATAN_TIDAK_VALID {kolom: 'coretax_tanggal', sebab:
-- 'masa_depan'}: 4.5 gives the rule ("not in the future") but no code of its own.
-- [rev 3.26] (decision 298):
--   * coretax_nomor holds no whitespace of any kind, anywhere (it is not trimmed): MUATAN_TIDAK_VALID {kolom:
--     'coretax_nomor', sebab: 'spasi'}; then 1..40 characters. coretax_status is trimmed of the same whitespace
--     at both ends, then 1..40 characters; a status that reads 'dibatalkan' in any letter case is stored as
--     exactly 'dibatalkan'. "Whitespace" is the set below, which is exactly JS's \s (the set
--     String.prototype.trim removes), and a length counts characters (code points) as zod's MuatanCatatCoretax
--     does, so the device refuses the same texts (packages/kontrak/src/muatan.ts).
--   * coretax_tanggal before the nota's tanggal is MUATAN_TIDAK_VALID {kolom: 'coretax_tanggal', sebab:
--     'sebelum_nota'}, checked once the nota is found and is a faktur.
--   * The Coretax task in either order: recording, with a status other than 'dibatalkan', a nota that has already
--     ended and has no 'tugas_coretax' row yet opens the task (_buka_tugas_coretax, the kind _akhiri_nota gives).
--     The answer's data.tugas_coretax says whether this call opened one.
CREATE OR REPLACE FUNCTION _aksi_catat_coretax(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  c_ruang CONSTANT text := '[\t\n\v\f\r    -     　﻿]';
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_hari_ini date := (ctx ->> 'tanggal')::date;
  v_id uuid; v_nomor text; v_tanggal date; v_status text; v_n nota; v_k uuid := gen_random_uuid();
  v_tugas boolean := false;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'nota_id', true, 'nota_id');
  IF _m_jenis(m, 'coretax_nomor') IS DISTINCT FROM 'string' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'coretax_nomor'));
  END IF;
  v_nomor := m ->> 'coretax_nomor';
  IF v_nomor ~ c_ruang THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'coretax_nomor', 'sebab', 'spasi'));
  END IF;
  IF char_length(v_nomor) NOT BETWEEN 1 AND 40 THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'coretax_nomor'));
  END IF;
  v_tanggal := _m_tanggal(m, 'coretax_tanggal', true, 'coretax_tanggal');
  IF _m_jenis(m, 'coretax_status') IS DISTINCT FROM 'string' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'coretax_status'));
  END IF;
  v_status := regexp_replace(m ->> 'coretax_status', '^' || c_ruang || '+|' || c_ruang || '+$', '', 'g');
  IF char_length(v_status) NOT BETWEEN 1 AND 40 THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'coretax_status'));
  END IF;
  IF lower(v_status) = 'dibatalkan' THEN v_status := 'dibatalkan'; END IF;
  IF v_tanggal > v_hari_ini THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'coretax_tanggal', 'sebab', 'masa_depan'));
  END IF;
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_n FROM nota WHERE id = v_id AND toko_id = v_toko;
  IF NOT FOUND THEN PERFORM _tolak('NOTA_TIDAK_DITEMUKAN', jsonb_build_object('nota_id', v_id)); END IF;
  IF v_n.jenis_nota <> 'faktur_pajak' THEN
    PERFORM _tolak('NOTA_BUKAN_FAKTUR', jsonb_build_object('nota_id', v_n.id, 'nomor', v_n.nomor));
  END IF;
  IF v_tanggal < v_n.tanggal THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'coretax_tanggal', 'sebab', 'sebelum_nota'));
  END IF;
  INSERT INTO kejadian_nota (id, toko_id, nota_id, jenis, nota_akhir, nota_pengganti_id, alasan, persetujuan_id,
      coretax_nomor, coretax_tanggal, coretax_status, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_k, v_toko, v_n.id, 'coretax', NULL, NULL, NULL, NULL,
      v_nomor, v_tanggal, v_status, v_hari_ini, v_waktu, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  IF v_status <> 'dibatalkan'
     AND EXISTS (SELECT 1 FROM kejadian_nota k WHERE k.nota_akhir = v_n.id)
     AND NOT EXISTS (SELECT 1 FROM kejadian_nota k WHERE k.nota_id = v_n.id AND k.jenis = 'tugas_coretax') THEN
    PERFORM _buka_tugas_coretax(ctx, v_n);
    v_tugas := true;
  END IF;
  PERFORM _audit(ctx, v_toko, 'kejadian_nota', v_n.id::text, NULL, jsonb_build_object('jenis', 'coretax',
    'kejadian_nota_id', v_k, 'nomor', v_n.nomor, 'coretax_nomor', v_nomor, 'coretax_tanggal', v_tanggal,
    'coretax_status', v_status, 'tugas_coretax', v_tugas));
  RETURN jsonb_build_object('data', jsonb_build_object('kejadian_nota', jsonb_build_object('id', v_k),
                                                       'tugas_coretax', v_tugas),
                            'peringatan', '[]'::jsonb);
END $$;
