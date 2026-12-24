-- 0450_aksi_pembelian.sql: Supplier and Pembelian (spec 4.6), stock layers in and back (4.7, with the
-- helpers of 0200_bantuan.sql), Utang supplier and Pembayaran supplier (4.8): simpan_supplier,
-- simpan_syarat_supplier, impor_supplier, simpan_pembelian, catat_faktur_masukan, koreksi_pembelian,
-- batalkan_pembelian, simpan_pembagian_ongkir, batalkan_pembagian_ongkir, kaitkan_kas_pembelian,
-- bayar_supplier, batalkan_pembayaran_supplier, putuskan_ppn_masukan.
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx.
--
-- Shapes shared by the bodies ([Builder decision] where the spec names only the steps):
--   * a bill is a pembelian row of jenis 'pembelian' or a pembagian_ongkir row of jenis 'ongkir'; a payload
--     names one as {pembelian_id} or {pembagian_ongkir_id} (exactly one, else MUATAN_TIDAK_VALID);
--   * _baca_* functions read a payload part through the _m_* readers before any table is read (step 2 of
--     every action), and return a normal form; the bodies then take the store lock;
--   * the senior path (4.6 Roles): a kasir_senior runs simpan_pembelian, simpan_pembagian_ongkir and
--     bayar_supplier only with toko.pembelian_oleh_senior on (else PERAN_TIDAK_BOLEH {kolom:
--     'pembelian_oleh_senior'}) and with persetujuan_id (required; MUATAN_TIDAK_VALID {kolom}); the approval's
--     rincian must equal the payload without versi and persetujuan_id (_pakai_persetujuan key 'muatan'), and
--     nilai_banding is the total the database computed (purchase) or the amount (freight bill, payment).
--     catat_faktur_masukan needs the setting but no approval. pemilik never needs these approvals (a
--     persetujuan_id it sends is ignored);
--   * reversals (koreksi_pembelian, batalkan_pembelian, batalkan_pembagian_ongkir,
--     batalkan_pembayaran_supplier) need an approval whose rujukan_id is the document (_pakai_persetujuan key
--     'rujukan_id'); Koreksi also binds the replacement (key 'pengganti').

-- The month lock of Phase 3 (4.6): a no-op until it exists.
CREATE OR REPLACE FUNCTION _cek_masa_terbuka(p_toko uuid, p_tanggal date) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  RETURN;
END $$;

-- 4.6 Roles: a senior may run the purchase actions only while the store's setting is on.
-- [rev 3.47] (decisions 329, 330) The admin likewise, only where the store's admin_penuh is on; elsewhere an admin
-- member does payroll only. Both are the non-owner purchase path: each action asks them for the owner's approval.
CREATE OR REPLACE FUNCTION _cek_senior_pembelian(ctx jsonb, p_peran text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_peran = 'kasir_senior' AND NOT coalesce((SELECT t.pembelian_oleh_senior FROM toko t WHERE t.id = (ctx ->> 'toko_id')::uuid), false) THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'pembelian_oleh_senior', 'peran', p_peran,
      'toko_id', ctx ->> 'toko_id'));
  END IF;
  IF p_peran = 'admin' AND NOT coalesce((SELECT t.admin_penuh FROM toko t WHERE t.id = (ctx ->> 'toko_id')::uuid), false) THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'admin_penuh', 'peran', p_peran,
      'toko_id', ctx ->> 'toko_id'));
  END IF;
END $$;

-- [rev 3.47] (decision 330) The admin is never at the till: no money of the drawer (tempat 'laci') is paid by an admin.
CREATE OR REPLACE FUNCTION _cek_admin_bukan_laci(p_peran text, p_tempat text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF p_peran = 'admin' AND p_tempat = 'laci' THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'tempat', 'peran', p_peran));
  END IF;
END $$;

-- [rev 3.8] (decision 223) The supplier-document lock (4.6 step 6, 4.7 lock order 2b): one supplier document number
-- (an invoice, or an ekspedisi bill) is one store's, but the two stores' purchases are written under different store
-- locks, so the other-store check (DOKUMEN_ADA_DI_TOKO_LAIN) needs a lock both share. Keyed on the supplier, the kind
-- ('pembelian' | 'ongkir') and the number's key; taken after the store lock and before the check. Under REPEATABLE
-- READ or SERIALIZABLE a wait is a 40001, as for _kunci_toko (decision 171), and [rev 3.56] (decision 416) so is a
-- snapshot older than the last holder's commit (_kunci_urut; one row per document key that was ever locked).
CREATE OR REPLACE FUNCTION _kunci_dokumen_supplier(p_supplier uuid, p_jenis text, p_nomor_kunci text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_k int := hashtext(p_supplier::text || ':' || p_jenis || ':' || p_nomor_kunci);
BEGIN
  IF NOT pg_try_advisory_xact_lock(7104, v_k) THEN
    PERFORM pg_advisory_xact_lock(7104, v_k);
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION USING ERRCODE = 'serialization_failure',
        MESSAGE = 'could not serialize access: the supplier document was busy';
    END IF;
  END IF;
  PERFORM _kunci_urut(7104, v_k);
END $$;

-- The supplier name as stored (2.3.29): trimmed of U+0020, inner runs of U+0020 made one.
CREATE OR REPLACE FUNCTION _nama_supplier(p text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT regexp_replace(btrim(p, ' '), ' {2,}', ' ', 'g')
$$;

-- The "mirip" key (4.6 simpan_supplier step 3): every Unicode space folded (U+00A0, U+2007, U+202F, tabs,
-- line breaks and the other spaces), then lower case. Two names with different nama_kunci but the same
-- mirip key are listed (warning NAMA_SUPPLIER_MIRIP / laporan.mirip), never refused.
CREATE OR REPLACE FUNCTION _nama_mirip(p text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT lower(btrim(regexp_replace(p, '[\s   -     　﻿]+', ' ', 'g'), ' '))
$$;

-- NPWP digits (4.6 simpan_supplier step 1): '.', '-', U+0020 and U+00A0 removed; NULL when nothing is left.
CREATE OR REPLACE FUNCTION _npwp_digit(p text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT nullif(regexp_replace(p, '[-.  ]', '', 'g'), '')
$$;

-- Payload reader for an NPWP: absent, JSON null or blank -> NULL; a non-string or anything but 15 or 16
-- digits after _npwp_digit -> NPWP_TIDAK_VALID {kolom}.
CREATE OR REPLACE FUNCTION _m_npwp(o jsonb, k text, label text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k); v text;
BEGIN
  IF v_j IS NULL THEN RETURN NULL; END IF;
  IF v_j <> 'string' THEN PERFORM _tolak('NPWP_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  v := _npwp_digit(o ->> k);
  IF v IS NULL THEN RETURN NULL; END IF;
  IF v !~ '^[0-9]{15,16}$' THEN PERFORM _tolak('NPWP_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  RETURN v;
END $$;

-- Bills ---------------------------------------------------------------------------------------------------

-- sisa(bill) (4.8) = total + Σ its pembalikan row's total (0 or -total) - Σ alokasi_utang_supplier.jumlah on
-- it; for a freight bill jumlah for total. NULL when the id is not a bill. On the writer's allowlist (view
-- SQL): STABLE, SECURITY INVOKER, read-only, no lock, plain tables only; VUtangSupplier is the same sum.
CREATE OR REPLACE FUNCTION _sisa_utang(p_pembelian uuid, p_pembagian_ongkir uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p_pembelian IS NOT NULL THEN
      (SELECT (b.total + coalesce((SELECT sum(r.total) FROM pembelian r WHERE r.membalik_pembelian_id = b.id), 0)
                       - coalesce((SELECT sum(a.jumlah) FROM alokasi_utang_supplier a WHERE a.pembelian_id = b.id), 0))::bigint
         FROM pembelian b WHERE b.id = p_pembelian AND b.jenis = 'pembelian')
    ELSE
      (SELECT (o.jumlah + coalesce((SELECT sum(r.jumlah) FROM pembagian_ongkir r WHERE r.membalik_pembagian_id = o.id), 0)
                        - coalesce((SELECT sum(a.jumlah) FROM alokasi_utang_supplier a WHERE a.pembagian_ongkir_id = o.id), 0))::bigint
         FROM pembagian_ongkir o WHERE o.id = p_pembagian_ongkir AND o.jenis = 'ongkir')
    END
$$;

-- The effective input-PPN credit of a document (4.6 putuskan_ppn_masukan): the active decision's answer
-- (dikreditkan true, dibebankan false) if any, else the document's own flag. On the writer's allowlist.
CREATE OR REPLACE FUNCTION _kredit_ppn_efektif(p_pembelian uuid, p_pembagian_ongkir uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    (SELECT k.jenis = 'dikreditkan' FROM keputusan_ppn_masukan k
      WHERE k.jenis <> 'pembalikan'
        AND k.pembelian_id IS NOT DISTINCT FROM p_pembelian AND k.pembagian_ongkir_id IS NOT DISTINCT FROM p_pembagian_ongkir
        AND NOT EXISTS (SELECT 1 FROM keputusan_ppn_masukan r WHERE r.membalik_keputusan_id = k.id)
      ORDER BY k.waktu DESC, k.id DESC LIMIT 1),
    (SELECT b.ppn_dapat_dikreditkan FROM pembelian b WHERE b.id = p_pembelian),
    (SELECT o.ppn_dikreditkan FROM pembagian_ongkir o WHERE o.id = p_pembagian_ongkir))
$$;

-- The active (not undone) input-PPN decision of a document (4.6 putuskan_ppn_masukan step 4), or a row of NULLs.
CREATE OR REPLACE FUNCTION _keputusan_ppn_aktif(p_pembelian uuid, p_pembagian_ongkir uuid) RETURNS keputusan_ppn_masukan
LANGUAGE sql STABLE AS $$
  SELECT k.* FROM keputusan_ppn_masukan k
   WHERE k.jenis <> 'pembalikan' AND k.pembelian_id IS NOT DISTINCT FROM p_pembelian
     AND k.pembagian_ongkir_id IS NOT DISTINCT FROM p_pembagian_ongkir
     AND NOT EXISTS (SELECT 1 FROM keputusan_ppn_masukan r WHERE r.membalik_keputusan_id = k.id)
   ORDER BY k.waktu DESC, k.id DESC LIMIT 1
$$;

-- One keputusan_ppn_masukan row dated ctx.tanggal and its audit row (4.6 putuskan_ppn_masukan step 6). p_membalik
-- is stored only on a 'pembalikan' (the undone decision; the caller checked it is the document's active one) and
-- is audited as given. Returns the new row's id.
CREATE OR REPLACE FUNCTION _tulis_keputusan_ppn(ctx jsonb, p_toko uuid, p_pembelian uuid, p_pembagian_ongkir uuid, p_jenis text,
    p_jumlah bigint, p_alasan text, p_membalik uuid) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid := gen_random_uuid(); v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
BEGIN
  INSERT INTO keputusan_ppn_masukan (id, toko_id, pembelian_id, pembagian_ongkir_id, jenis, jumlah, alasan, membalik_keputusan_id,
      tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, p_toko, p_pembelian, p_pembagian_ongkir, p_jenis, p_jumlah, p_alasan, CASE WHEN p_jenis = 'pembalikan' THEN p_membalik END,
      (ctx ->> 'tanggal')::date, v_waktu, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  PERFORM _audit(ctx, p_toko, 'keputusan_ppn_masukan', v_id::text, NULL,
    jsonb_build_object('pembelian_id', p_pembelian, 'pembagian_ongkir_id', p_pembagian_ongkir)
    || jsonb_build_object('jenis', p_jenis, 'jumlah', p_jumlah, 'membalik_keputusan_id', p_membalik, 'alasan', p_alasan));
  RETURN v_id;
END $$;

-- [rev 3.12] A reversed document keeps no active decision: the reversal of a purchase (_balik_pembelian, so
-- batalkan_pembelian and koreksi_pembelian) or of a freight bill (batalkan_pembagian_ongkir) writes the active
-- decision's 'pembalikan' row in the same action, as putuskan_ppn_masukan 'pembalikan' would (jumlah = the undone
-- row's, dated ctx.tanggal, the caller as dibuat_oleh), because putuskan_ppn_masukan refuses a reversed document.
-- Returns the new row's id, or NULL when the document has no active decision.
CREATE OR REPLACE FUNCTION _balik_keputusan_ppn(ctx jsonb, p_toko uuid, p_pembelian uuid, p_pembagian_ongkir uuid, p_alasan text)
RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE
  v_aktif keputusan_ppn_masukan := _keputusan_ppn_aktif(p_pembelian, p_pembagian_ongkir);
BEGIN
  IF v_aktif.id IS NULL THEN RETURN NULL; END IF;
  RETURN _tulis_keputusan_ppn(ctx, p_toko, p_pembelian, p_pembagian_ongkir, 'pembalikan', v_aktif.jumlah, p_alasan, v_aktif.id);
END $$;

-- A payload entry naming a bill: {pembelian_id} or {pembagian_ongkir_id}, exactly one.
CREATE OR REPLACE FUNCTION _m_tagihan(o jsonb, label text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v_p uuid; v_o uuid;
BEGIN
  IF jsonb_typeof(o) IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  v_p := _m_uuid(o, 'pembelian_id', false, label || '.pembelian_id');
  v_o := _m_uuid(o, 'pembagian_ongkir_id', false, label || '.pembagian_ongkir_id');
  IF (v_p IS NULL) = (v_o IS NULL) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
  RETURN jsonb_build_object('pembelian_id', v_p, 'pembagian_ongkir_id', v_o);
END $$;

-- A bill of this store: {pembelian_id, pembagian_ongkir_id, supplier_id, nomor, total, dibalik, sisa}, or NULL.
CREATE OR REPLACE FUNCTION _tagihan(p_toko uuid, p_pembelian uuid, p_ongkir uuid) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v jsonb;
BEGIN
  IF p_pembelian IS NOT NULL THEN
    SELECT jsonb_build_object('pembelian_id', b.id, 'pembagian_ongkir_id', NULL, 'supplier_id', b.supplier_id,
        'nomor', b.nomor_nota, 'total', b.total,
        'dibalik', EXISTS (SELECT 1 FROM pembelian r WHERE r.membalik_pembelian_id = b.id), 'sisa', _sisa_utang(b.id, NULL))
      INTO v FROM pembelian b WHERE b.id = p_pembelian AND b.toko_id = p_toko AND b.jenis = 'pembelian';
  ELSE
    SELECT jsonb_build_object('pembelian_id', NULL, 'pembagian_ongkir_id', o.id, 'supplier_id', o.supplier_id,
        'nomor', o.nomor_tagihan, 'total', o.jumlah,
        'dibalik', EXISTS (SELECT 1 FROM pembagian_ongkir r WHERE r.membalik_pembagian_id = o.id), 'sisa', _sisa_utang(NULL, o.id))
      INTO v FROM pembagian_ongkir o WHERE o.id = p_ongkir AND o.toko_id = p_toko AND o.jenis = 'ongkir';
  END IF;
  RETURN v;
END $$;

-- One alokasi_utang_supplier row (2.3.38), dated ctx.tanggal.
CREATE OR REPLACE FUNCTION _alokasi_supplier(ctx jsonb, p_toko uuid, p_supplier uuid, p_tagihan jsonb, p_jumlah bigint,
    p_sumber text, p_pembayaran uuid, p_mutasi_uang uuid, p_dari jsonb) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_id uuid := gen_random_uuid(); v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
BEGIN
  INSERT INTO alokasi_utang_supplier (id, toko_id, supplier_id, pembelian_id, pembagian_ongkir_id, sumber, jumlah,
      pembayaran_supplier_id, mutasi_uang_id, dari_pembelian_id, dari_pembagian_ongkir_id, tanggal, dibuat_oleh,
      permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, p_toko, p_supplier, _m_uuid_aman(p_tagihan, 'pembelian_id'), _m_uuid_aman(p_tagihan, 'pembagian_ongkir_id'),
      p_sumber, p_jumlah, p_pembayaran, p_mutasi_uang, _m_uuid_aman(p_dari, 'pembelian_id'), _m_uuid_aman(p_dari, 'pembagian_ongkir_id'),
      (ctx ->> 'tanggal')::date, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  RETURN v_id;
END $$;

-- One pembayaran_supplier row and its mutasi_uang 'bayar_supplier' mirror (jumlah = -pembayaran.jumlah).
-- Returns {pembayaran_supplier_id, mutasi_uang_id}.
CREATE OR REPLACE FUNCTION _tulis_pembayaran_supplier(ctx jsonb, p_toko uuid, p_supplier uuid, p_jenis text, p_tempat text,
    p_sesi uuid, p_jumlah bigint, p_referensi text, p_catatan text, p_alasan text, p_membalik uuid) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_ps uuid := gen_random_uuid(); v_mu uuid := gen_random_uuid(); v_nama text;
BEGIN
  SELECT nama INTO v_nama FROM supplier WHERE id = p_supplier;
  INSERT INTO pembayaran_supplier (id, toko_id, supplier_id, jenis, tempat, sesi_kas_id, jumlah, tanggal, waktu, referensi,
      catatan, alasan, membalik_pembayaran_id, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_ps, p_toko, p_supplier, p_jenis, p_tempat, p_sesi, p_jumlah, v_tanggal, v_waktu, p_referensi,
      p_catatan, p_alasan, p_membalik, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo, dibuat_oleh,
      permintaan_aksi_id, dibuat_pada)
  VALUES (v_mu, p_toko, p_tempat, p_sesi, 'bayar_supplier', -p_jumlah, v_tanggal, v_waktu, NULL, NULL,
      NULL, v_ps, NULL, left(v_nama || coalesce(' ' || p_referensi, ''), 200), false, false, ctx ->> 'uid',
      (ctx ->> 'permintaan_id')::uuid, v_waktu);
  RETURN jsonb_build_object('pembayaran_supplier_id', v_ps, 'mutasi_uang_id', v_mu);
END $$;

-- Attachments of a new bill (4.6 simpan_pembelian step 12/16; simpan_pembagian_ongkir step 9):
-- kas_tunai [{mutasi_uang_id, jumlah}] (0..50) and bayar {tempat, jumlah, referensi} | null.
CREATE OR REPLACE FUNCTION _baca_lampiran(m jsonb, p_awalan text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v_k jsonb := '[]'; v_e jsonb; v_b jsonb := NULL; v_n int; v_l text;
BEGIN
  IF _m_jenis(m, 'kas_tunai') IS NOT NULL THEN
    IF _m_jenis(m, 'kas_tunai') <> 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_awalan || 'kas_tunai')); END IF;
    v_n := jsonb_array_length(m -> 'kas_tunai');
    IF v_n > 50 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_awalan || 'kas_tunai')); END IF;
    FOR i IN 1..v_n LOOP
      v_e := m -> 'kas_tunai' -> (i - 1);
      v_l := p_awalan || 'kas_tunai[' || i || ']';
      IF jsonb_typeof(v_e) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
      v_k := v_k || jsonb_build_array(jsonb_build_object(
        'mutasi_uang_id', _m_uuid(v_e, 'mutasi_uang_id', true, v_l || '.mutasi_uang_id'),
        'jumlah', _m_uang(v_e, 'jumlah', true, v_l || '.jumlah', 1, 9000000000000)));
    END LOOP;
  END IF;
  IF _m_jenis(m, 'bayar') IS NOT NULL THEN
    IF _m_jenis(m, 'bayar') <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_awalan || 'bayar')); END IF;
    v_b := jsonb_build_object(
      'tempat', _m_pilihan(m -> 'bayar', 'tempat', true, p_awalan || 'bayar.tempat', ARRAY['laci', 'rekening']),
      'jumlah', _m_uang(m -> 'bayar', 'jumlah', true, p_awalan || 'bayar.jumlah', 1, 9000000000000),
      'referensi', _m_teks(m -> 'bayar', 'referensi', false, p_awalan || 'bayar.referensi', 100));
  END IF;
  RETURN jsonb_build_object('kas_tunai', v_k, 'bayar', v_b);
END $$;

-- Checks of the attachments before any write: each kas_tunai entry as kaitkan_kas_pembelian steps 3-5 (the
-- bill's remaining amount = p_total minus the entries before it), bayar as bayar_supplier step 4 (today's
-- session for 'laci'), its amount <= what is left. Returns the session id for bayar 'laci' (else NULL).
-- [rev 3.45] 8.6 (1): bayar 'rekening' before the store's mulai_jual is BELUM_MULAI_JUAL {mulai_jual}.
CREATE OR REPLACE FUNCTION _cek_lampiran(ctx jsonb, p_toko uuid, p_total bigint, p_lampiran jsonb) RETURNS uuid
LANGUAGE plpgsql AS $$
DECLARE v_sisa bigint := p_total; v_e jsonb; v_i int := 0; v_mu mutasi_uang; v_dipakai bigint; v_sesi uuid; v_b jsonb := p_lampiran -> 'bayar';
  v_lalu jsonb := '[]'; v_mulai date;
BEGIN
  FOR v_e IN SELECT e FROM jsonb_array_elements(p_lampiran -> 'kas_tunai') e LOOP
    v_i := v_i + 1;
    SELECT * INTO v_mu FROM mutasi_uang WHERE id = (v_e ->> 'mutasi_uang_id')::uuid AND toko_id = p_toko;
    IF NOT FOUND OR v_mu.jenis <> 'pembelian_tunai' OR v_mu.jumlah >= 0 THEN
      PERFORM _tolak('KAS_BUKAN_PEMBELIAN_TUNAI', jsonb_build_object('indeks', v_i, 'mutasi_uang_id', v_e ->> 'mutasi_uang_id'));
    END IF;
    v_dipakai := coalesce((SELECT sum(a.jumlah) FROM alokasi_utang_supplier a WHERE a.mutasi_uang_id = v_mu.id AND a.sumber = 'kas_tunai'), 0)
               + coalesce((SELECT sum((x ->> 'jumlah')::bigint) FROM jsonb_array_elements(v_lalu) x WHERE x ->> 'mutasi_uang_id' = v_mu.id::text), 0);
    IF v_dipakai + (v_e ->> 'jumlah')::bigint > -v_mu.jumlah THEN
      PERFORM _tolak('KAS_SUDAH_DIKAITKAN', jsonb_build_object('indeks', v_i, 'mutasi_uang_id', v_mu.id, 'sisa', -v_mu.jumlah - v_dipakai));
    END IF;
    IF (v_e ->> 'jumlah')::bigint > v_sisa THEN
      PERFORM _tolak('BAYAR_LEBIH_DARI_SISA', jsonb_build_object('kolom', 'kas_tunai', 'indeks', v_i, 'sisa', v_sisa));
    END IF;
    v_sisa := v_sisa - (v_e ->> 'jumlah')::bigint;
    v_lalu := v_lalu || jsonb_build_array(v_e);
  END LOOP;
  IF v_b IS NOT NULL AND jsonb_typeof(v_b) = 'object' THEN
    IF v_b ->> 'tempat' = 'laci' THEN v_sesi := (_sesi_hari_ini(ctx, p_toko)).id; END IF;
    IF v_b ->> 'tempat' = 'rekening' THEN                                              -- [rev 3.45]
      SELECT t.mulai_jual INTO v_mulai FROM toko t WHERE t.id = p_toko;
      IF (ctx ->> 'tanggal')::date < v_mulai THEN PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_mulai)); END IF;
    END IF;
    IF (v_b ->> 'jumlah')::bigint > v_sisa THEN
      PERFORM _tolak('BAYAR_LEBIH_DARI_SISA', jsonb_build_object('kolom', 'bayar', 'sisa', v_sisa));
    END IF;
  END IF;
  RETURN v_sesi;
END $$;

-- Writes the attachments of a new bill. Returns {pembayaran_supplier_id, mutasi_uang_id} of bayar, or {}.
CREATE OR REPLACE FUNCTION _tulis_lampiran(ctx jsonb, p_toko uuid, p_supplier uuid, p_tagihan jsonb, p_lampiran jsonb, p_sesi uuid)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_e jsonb; v_b jsonb := p_lampiran -> 'bayar'; v_r jsonb := '{}';
BEGIN
  FOR v_e IN SELECT e FROM jsonb_array_elements(p_lampiran -> 'kas_tunai') e LOOP
    PERFORM _alokasi_supplier(ctx, p_toko, p_supplier, p_tagihan, (v_e ->> 'jumlah')::bigint, 'kas_tunai', NULL,
      (v_e ->> 'mutasi_uang_id')::uuid, NULL);
  END LOOP;
  IF v_b IS NOT NULL AND jsonb_typeof(v_b) = 'object' THEN
    v_r := _tulis_pembayaran_supplier(ctx, p_toko, p_supplier, 'bayar', v_b ->> 'tempat', p_sesi, (v_b ->> 'jumlah')::bigint,
      v_b ->> 'referensi', NULL, NULL, NULL);
    PERFORM _alokasi_supplier(ctx, p_toko, p_supplier, p_tagihan, (v_b ->> 'jumlah')::bigint, 'pembayaran',
      (v_r ->> 'pembayaran_supplier_id')::uuid, NULL, NULL);
  END IF;
  RETURN v_r;
END $$;

-- Faktur masukan ----------------------------------------------------------------------------------------

-- The newest 'diterima' row of a document while its faktur stands (rows alternate diterima, dibatalkan,
-- diterima ...: it stands when there are more diterima rows than dibatalkan rows), else NULL.
-- [Builder decision] Counted, not ordered by time alone, so two rows written at the same instant (one test
-- clock) cannot be read in the wrong order.
CREATE OR REPLACE FUNCTION _faktur_berlaku(p_pembelian uuid, p_ongkir uuid) RETURNS faktur_masukan
LANGUAGE plpgsql STABLE AS $$
DECLARE v faktur_masukan; v_t int; v_b int;
BEGIN
  SELECT count(*) FILTER (WHERE f.jenis = 'diterima'), count(*) FILTER (WHERE f.jenis = 'dibatalkan') INTO v_t, v_b
    FROM faktur_masukan f WHERE f.pembelian_id IS NOT DISTINCT FROM p_pembelian AND f.pembagian_ongkir_id IS NOT DISTINCT FROM p_ongkir;
  IF v_t <= v_b THEN RETURN NULL; END IF;
  SELECT * INTO v FROM faktur_masukan f
   WHERE f.pembelian_id IS NOT DISTINCT FROM p_pembelian AND f.pembagian_ongkir_id IS NOT DISTINCT FROM p_ongkir AND f.jenis = 'diterima'
   ORDER BY f.dibuat_pada DESC, f.id DESC LIMIT 1;
  RETURN v;
END $$;

-- Payload reader of a faktur {nomor_faktur, tanggal_faktur, dpp, ppn, npwp_penjual}: nomor_faktur digits
-- after removing '.', '-' and spaces, ^[0-9]{13,20}$ (else MUATAN_TIDAK_VALID {kolom}: Appendix A has no
-- code of its own for it).
CREATE OR REPLACE FUNCTION _baca_faktur(f jsonb, p_awalan text, p_wajib boolean) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v_nomor text;
BEGIN
  IF _m_jenis(f, 'nomor_faktur') IS DISTINCT FROM 'string' THEN
    IF p_wajib OR _m_jenis(f, 'nomor_faktur') IS NOT NULL THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_awalan || 'nomor_faktur'));
    END IF;
  ELSE
    v_nomor := regexp_replace(f ->> 'nomor_faktur', '[-.\s ]', '', 'g');
    IF v_nomor !~ '^[0-9]{13,20}$' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_awalan || 'nomor_faktur')); END IF;
  END IF;
  RETURN jsonb_build_object('nomor_faktur', v_nomor,
    'tanggal_faktur', _m_tanggal(f, 'tanggal_faktur', p_wajib, p_awalan || 'tanggal_faktur'),
    'dpp', _m_uang(f, 'dpp', p_wajib, p_awalan || 'dpp', 0, 9000000000000),
    'ppn', _m_uang(f, 'ppn', p_wajib, p_awalan || 'ppn', 0, 9000000000000),
    'npwp_penjual', _m_npwp(f, 'npwp_penjual', p_awalan || 'npwp_penjual'));
END $$;

-- catat_faktur_masukan steps 4-7 on a document of this store that is not reversed (the caller checked):
-- p_f = {jenis, nomor_faktur, tanggal_faktur, dpp, ppn, npwp_penjual, alasan}. A 'dibatalkan' row copies the
-- standing row's number, date and amounts. Returns {id, dapat_dikreditkan, peringatan}.
CREATE OR REPLACE FUNCTION _catat_faktur(ctx jsonb, p_toko uuid, p_pembelian uuid, p_ongkir uuid, p_f jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_id uuid := gen_random_uuid(); v_jenis text := p_f ->> 'jenis'; v_berlaku faktur_masukan; v_s supplier;
  v_pkp_sup boolean; v_flag boolean; v_pkp_dok boolean; v_ppn_hitung bigint; v_toleransi bigint;
  v_nomor text; v_tgl date; v_dpp bigint; v_ppn bigint; v_pkp_f boolean; v_np text; v_lama supplier; v_sup uuid;
  v_peringatan jsonb := '[]';
BEGIN
  IF p_pembelian IS NOT NULL THEN
    SELECT b.supplier_pkp, b.ppn_dapat_dikreditkan, b.pkp_pembeli, b.ppn,
           (SELECT count(*) FROM baris_pembelian bp WHERE bp.pembelian_id = b.id), b.supplier_id
      INTO v_pkp_sup, v_flag, v_pkp_dok, v_ppn_hitung, v_toleransi, v_sup
      FROM pembelian b WHERE b.id = p_pembelian;
  ELSE
    SELECT coalesce(s.pkp, false), o.ppn_dikreditkan, coalesce((_pengaturan_pajak_berlaku(o.toko_id, o.tanggal_tagihan)).pkp, false),
           o.ppn_tertera, 1, o.supplier_id
      INTO v_pkp_sup, v_flag, v_pkp_dok, v_ppn_hitung, v_toleransi, v_sup
      FROM pembagian_ongkir o JOIN supplier s ON s.id = o.supplier_id WHERE o.id = p_ongkir;
  END IF;
  SELECT * INTO v_s FROM supplier WHERE id = v_sup;
  v_berlaku := _faktur_berlaku(p_pembelian, p_ongkir);
  IF v_jenis = 'diterima' THEN
    IF NOT v_pkp_sup THEN PERFORM _tolak('FAKTUR_SUPPLIER_NON_PKP', jsonb_build_object('supplier_id', v_s.id)); END IF;
    IF v_berlaku.id IS NOT NULL THEN
      PERFORM _tolak('FAKTUR_SUDAH_DITERIMA', jsonb_build_object('nomor_faktur', v_berlaku.nomor_faktur));
    END IF;
    v_nomor := p_f ->> 'nomor_faktur'; v_tgl := (p_f ->> 'tanggal_faktur')::date;
    v_dpp := (p_f ->> 'dpp')::bigint; v_ppn := (p_f ->> 'ppn')::bigint;
    IF v_tgl > v_tanggal THEN PERFORM _tolak('TANGGAL_DOKUMEN_TIDAK_VALID', jsonb_build_object('kolom', 'tanggal_faktur')); END IF;
  ELSE
    IF v_berlaku.id IS NULL THEN PERFORM _tolak('FAKTUR_BELUM_DITERIMA'); END IF;
    IF coalesce(btrim(p_f ->> 'alasan'), '') = '' THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
    v_nomor := v_berlaku.nomor_faktur; v_tgl := v_berlaku.tanggal_faktur; v_dpp := v_berlaku.dpp; v_ppn := v_berlaku.ppn;
  END IF;
  v_pkp_f := coalesce((_pengaturan_pajak_berlaku(p_toko, v_tgl)).pkp, false);
  -- [rev 3.48] (decision 332) npwp_penjual: the NPWP typed from the faktur, kept on the 'diterima' row (NULL when not
  -- typed, and on a 'dibatalkan' row), so the faktur check (VCekFaktur, _selisih_faktur) can compare it later.
  INSERT INTO faktur_masukan (id, toko_id, pembelian_id, pembagian_ongkir_id, jenis, nomor_faktur, tanggal_faktur, dpp, ppn,
      npwp_penjual, pkp_pembeli_pada_faktur, dapat_dikreditkan, alasan, tanggal, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, p_toko, p_pembelian, p_ongkir, v_jenis, v_nomor, v_tgl, v_dpp, v_ppn,
      CASE WHEN v_jenis = 'diterima' THEN p_f ->> 'npwp_penjual' END,
      v_pkp_f, v_jenis = 'diterima' AND v_flag, p_f ->> 'alasan', v_tanggal, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  IF v_jenis = 'diterima' THEN
    IF v_pkp_f <> v_pkp_dok THEN
      v_peringatan := v_peringatan || jsonb_build_array(_peringatan('PKP_TANGGAL_BEDA', jsonb_build_object('pkp_nota', v_pkp_dok, 'pkp_faktur', v_pkp_f)));
    END IF;
    -- 6a the supplier's NPWP from a 16-digit faktur (templates notes, sheet Supplier B)
    -- [rev 3.47] (decision 330) a caller who is not the owner never writes the shared record while another store uses
    -- the supplier: the faktur is recorded, the NPWP is not stored, and a warning says so. Only this store is locked
    -- here, so another store's first use committing at the same moment is not serialized against this fill (accepted).
    -- [rev 3.48] a Koreksi's copy of the cancelled faktur (salinan) keeps its NPWP but does not run 6a again
    v_np := CASE WHEN coalesce((p_f ->> 'salinan')::boolean, false) THEN NULL ELSE p_f ->> 'npwp_penjual' END;
    IF v_np IS NOT NULL THEN
      IF (v_s.npwp IS NULL) OR (length(v_np) = 16 AND length(v_s.npwp) = 15 AND v_np = '0' || v_s.npwp) THEN
        IF v_s.npwp IS DISTINCT FROM v_np AND _peran_di(ctx ->> 'uid', p_toko) IS DISTINCT FROM 'pemilik'
           AND _supplier_dipakai_toko_lain(v_s.id, p_toko) THEN
          v_peringatan := v_peringatan || jsonb_build_array(_peringatan('NPWP_SUPPLIER_TIDAK_DIPERBARUI',
            jsonb_build_object('supplier_id', v_s.id, 'npwp', v_np)));
        ELSIF v_s.npwp IS DISTINCT FROM v_np THEN
          v_lama := v_s;
          UPDATE supplier SET npwp = v_np, diubah_pada = v_waktu, diubah_oleh = ctx ->> 'uid'
           WHERE id = v_s.id AND npwp IS NOT DISTINCT FROM v_lama.npwp RETURNING * INTO v_s;
          IF FOUND THEN
            PERFORM _audit(ctx, p_toko, 'supplier', v_s.id::text, to_jsonb(v_lama), to_jsonb(v_s));
            v_peringatan := v_peringatan || jsonb_build_array(_peringatan('NPWP_SUPPLIER_DIPERBARUI',
              jsonb_build_object('supplier_id', v_s.id, 'npwp_lama', v_lama.npwp, 'npwp', v_np)));
          END IF;
        END IF;
      ELSIF v_np <> v_s.npwp THEN
        v_peringatan := v_peringatan || jsonb_build_array(_peringatan('NPWP_FAKTUR_BEDA',
          jsonb_build_object('npwp_supplier', v_s.npwp, 'npwp_faktur', v_np)));
      END IF;
    END IF;
    -- 7 the typed PPN against the computed one, Rp 1 per line
    IF abs(v_ppn - v_ppn_hitung) > greatest(v_toleransi, 1) THEN
      v_peringatan := v_peringatan || jsonb_build_array(_peringatan('PPN_FAKTUR_BEDA', jsonb_build_object('dihitung', v_ppn_hitung, 'tertera', v_ppn)));
    END IF;
  END IF;
  RETURN jsonb_build_object('id', v_id, 'dapat_dikreditkan', v_jenis = 'diterima' AND v_flag, 'peringatan', v_peringatan);
END $$;

-- Supplier --------------------------------------------------------------------------------------------

-- [rev 3.47] (decision 330) Does a store other than p_toko use the supplier? A row of another store in any table
-- naming it (terms, purchases, freight bills, payments, allocations, an item's main supplier), or an item of another
-- store still waiting for it by name (supplier_utama_tertunda with the supplier's current nama_kunci; the owner's
-- next save links it). A caller who is not the owner never writes the shared supplier row while this is true.
CREATE OR REPLACE FUNCTION _supplier_dipakai_toko_lain(p_supplier uuid, p_toko uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM syarat_supplier_toko x WHERE x.supplier_id = p_supplier AND x.toko_id <> p_toko)
      OR EXISTS (SELECT 1 FROM pembelian x WHERE x.supplier_id = p_supplier AND x.toko_id <> p_toko)
      OR EXISTS (SELECT 1 FROM pembagian_ongkir x WHERE x.supplier_id = p_supplier AND x.toko_id <> p_toko)
      OR EXISTS (SELECT 1 FROM pembayaran_supplier x WHERE x.supplier_id = p_supplier AND x.toko_id <> p_toko)
      OR EXISTS (SELECT 1 FROM alokasi_utang_supplier x WHERE x.supplier_id = p_supplier AND x.toko_id <> p_toko)
      OR EXISTS (SELECT 1 FROM barang x WHERE x.supplier_utama_id = p_supplier AND x.toko_id <> p_toko)
      OR EXISTS (SELECT 1 FROM barang x JOIN supplier s ON s.id = p_supplier
                  WHERE x.toko_id <> p_toko AND x.supplier_utama_id IS NULL AND x.supplier_utama_tertunda IS NOT NULL
                    AND _nama_kunci(x.supplier_utama_tertunda) = s.nama_kunci)
$$;

-- Barang K link (4.6 simpan_supplier step 5): every item of either store with supplier_utama_id NULL whose
-- pending name has this key. A reference, not a sale or a purchase. Returns how many.
-- [rev 3.47] (decision 330) p_toko, when given, links only that store's items (a non-owner's save); the other
-- store's items keep waiting for the owner's next save. The old three-argument form is dropped so a call stays unique.
DROP FUNCTION IF EXISTS _tautkan_barang_supplier(jsonb, uuid, text);
CREATE OR REPLACE FUNCTION _tautkan_barang_supplier(ctx jsonb, p_supplier uuid, p_kunci text, p_toko uuid DEFAULT NULL) RETURNS int
LANGUAGE plpgsql AS $$
DECLARE v_n int;
BEGIN
  UPDATE barang SET supplier_utama_id = p_supplier, supplier_utama_tertunda = NULL,
         diubah_pada = (ctx ->> 'waktu')::timestamptz, diubah_oleh = ctx ->> 'uid'
   WHERE supplier_utama_id IS NULL AND supplier_utama_tertunda IS NOT NULL AND _nama_kunci(supplier_utama_tertunda) = p_kunci
     AND (p_toko IS NULL OR toko_id = p_toko);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- simpan_supplier (4.6): {versi, supplier: {id | null, nama, npwp, pkp, alamat, telepon, tempo_hari,
-- harga_termasuk_ppn, ekspedisi, catatan, aktif}}. Global record: p_toko decides the caller check and the
-- audit store. [Builder decision] On an update an absent key keeps the stored value; a present key sets it
-- (JSON null clears npwp, pkp, harga_termasuk_ppn, alamat, telepon, catatan; null tempo_hari, ekspedisi or
-- aktif keeps the stored value, as those columns are never "not known").
CREATE OR REPLACE FUNCTION _aksi_simpan_supplier(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  s jsonb; v_id uuid; v_nama text; v_lama supplier; v_baru supplier; v_ada boolean; v_x record; v_t uuid;
  v_peringatan jsonb := '[]'; v_n int; v_mirip text; v_peran text;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _cek_senior_pembelian(ctx, v_peran);                           -- [rev 3.47] admin only where admin_penuh
  PERFORM _m_versi(m, 1);
  IF _m_jenis(m, 'supplier') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'supplier')); END IF;
  s := m -> 'supplier';
  v_id := _m_uuid(s, 'id', false, 'supplier.id');
  IF _m_jenis(s, 'nama') IS NOT NULL OR v_id IS NULL THEN
    IF _m_jenis(s, 'nama') IS DISTINCT FROM 'string' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'supplier.nama')); END IF;
    v_nama := _nama_supplier(s ->> 'nama');
    IF char_length(v_nama) NOT BETWEEN 1 AND 100 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'supplier.nama')); END IF;
  END IF;
  v_baru.npwp := _m_npwp(s, 'npwp', 'supplier.npwp');
  IF _m_jenis(s, 'pkp') NOT IN ('boolean') THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'supplier.pkp')); END IF;
  IF _m_jenis(s, 'harga_termasuk_ppn') NOT IN ('boolean') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'supplier.harga_termasuk_ppn'));
  END IF;
  v_baru.alamat := _m_teks(s, 'alamat', false, 'supplier.alamat', 200);
  v_baru.telepon := _m_teks(s, 'telepon', false, 'supplier.telepon', 40);
  v_baru.catatan := _m_teks(s, 'catatan', false, 'supplier.catatan', 200);
  v_baru.tempo_hari := _m_int(s, 'tempo_hari', false, 'supplier.tempo_hari', 0, 365);
  v_baru.ekspedisi := _m_bool(s, 'ekspedisi', 'supplier.ekspedisi', NULL);
  v_baru.aktif := _m_bool(s, 'aktif', 'supplier.aktif', NULL);
  -- 2. locks: every active store ascending (step 5 writes barang of both), then the supplier list
  FOR v_t IN SELECT t.id FROM toko t WHERE t.aktif ORDER BY t.id LOOP PERFORM _kunci_toko(v_t); END LOOP;
  PERFORM _kunci_supplier();
  IF v_id IS NOT NULL THEN
    SELECT * INTO v_lama FROM supplier WHERE id = v_id FOR UPDATE;
    v_ada := FOUND;
    IF NOT v_ada THEN PERFORM _tolak('SUPPLIER_TIDAK_DITEMUKAN', jsonb_build_object('supplier_id', v_id)); END IF;
    -- [rev 3.47] (decision 330) the record is both stores': a caller who is not the owner changes it only while no
    -- other store uses it (_supplier_dipakai_toko_lain: a row of another store naming the supplier, or another
    -- store's item still waiting for its name). Checked under the store locks above, so another store's first use
    -- either committed before or waits for this one.
    IF v_peran <> 'pemilik' AND _supplier_dipakai_toko_lain(v_id, v_toko) THEN
      PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'supplier_id', 'toko_lain', true, 'supplier_id', v_id));
    END IF;
  ELSE
    v_ada := false;
  END IF;
  -- the new row: stored values, then what the payload carries
  IF v_ada THEN
    v_baru := v_lama;
    IF v_nama IS NOT NULL THEN v_baru.nama := v_nama; END IF;
    IF s ? 'npwp' THEN v_baru.npwp := _m_npwp(s, 'npwp', 'supplier.npwp'); END IF;
    IF s ? 'pkp' THEN v_baru.pkp := (s ->> 'pkp')::boolean; END IF;
    IF s ? 'harga_termasuk_ppn' THEN v_baru.harga_termasuk_ppn := (s ->> 'harga_termasuk_ppn')::boolean; END IF;
    IF s ? 'alamat' THEN v_baru.alamat := _m_teks(s, 'alamat', false, 'supplier.alamat', 200); END IF;
    IF s ? 'telepon' THEN v_baru.telepon := _m_teks(s, 'telepon', false, 'supplier.telepon', 40); END IF;
    IF s ? 'catatan' THEN v_baru.catatan := _m_teks(s, 'catatan', false, 'supplier.catatan', 200); END IF;
    v_baru.tempo_hari := coalesce(_m_int(s, 'tempo_hari', false, 'supplier.tempo_hari', 0, 365), v_lama.tempo_hari);
    v_baru.ekspedisi := coalesce(_m_bool(s, 'ekspedisi', 'supplier.ekspedisi', NULL), v_lama.ekspedisi);
    v_baru.aktif := coalesce(_m_bool(s, 'aktif', 'supplier.aktif', NULL), v_lama.aktif);
  ELSE
    v_baru.id := gen_random_uuid(); v_baru.nama := v_nama;
    v_baru.pkp := (s ->> 'pkp')::boolean; v_baru.harga_termasuk_ppn := (s ->> 'harga_termasuk_ppn')::boolean;
    v_baru.tempo_hari := coalesce(v_baru.tempo_hari, 0); v_baru.ekspedisi := coalesce(v_baru.ekspedisi, false);
    v_baru.aktif := coalesce(v_baru.aktif, true);
    v_baru.dibuat_pada := v_waktu; v_baru.dibuat_oleh := v_uid;
  END IF;
  v_baru.nama_kunci := _nama_kunci(v_baru.nama);
  v_baru.diubah_pada := v_waktu; v_baru.diubah_oleh := v_uid;
  -- 3. the name: unique key; a name equal only after folding every Unicode space is a warning
  SELECT s2.id, s2.nama INTO v_x FROM supplier s2 WHERE s2.nama_kunci = v_baru.nama_kunci AND s2.id <> v_baru.id;
  IF FOUND THEN PERFORM _tolak('NAMA_SUPPLIER_SUDAH_ADA', jsonb_build_object('supplier_id', v_x.id)); END IF;
  v_mirip := _nama_mirip(v_baru.nama);
  FOR v_x IN SELECT s2.id, s2.nama FROM supplier s2 WHERE s2.id <> v_baru.id AND _nama_mirip(s2.nama) = v_mirip ORDER BY s2.nama, s2.id LOOP
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('NAMA_SUPPLIER_MIRIP', jsonb_build_object('supplier_id', v_x.id, 'nama', v_x.nama)));
  END LOOP;
  -- 4. write
  IF v_ada THEN
    UPDATE supplier SET nama = v_baru.nama, nama_kunci = v_baru.nama_kunci, npwp = v_baru.npwp, pkp = v_baru.pkp,
           alamat = v_baru.alamat, telepon = v_baru.telepon, tempo_hari = v_baru.tempo_hari,
           harga_termasuk_ppn = v_baru.harga_termasuk_ppn, ekspedisi = v_baru.ekspedisi, catatan = v_baru.catatan,
           aktif = v_baru.aktif, diubah_pada = v_waktu, diubah_oleh = v_uid
     WHERE id = v_baru.id RETURNING * INTO v_baru;
  ELSE
    INSERT INTO supplier SELECT v_baru.* RETURNING * INTO v_baru;
  END IF;
  IF length(v_baru.npwp) = 15 AND (NOT v_ada OR v_lama.npwp IS DISTINCT FROM v_baru.npwp) THEN
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('NPWP_15_DIGIT', jsonb_build_object('npwp', v_baru.npwp)));
  END IF;
  -- 5. Barang K link: [rev 3.47] (decision 330) a caller who is not the owner links only its own store's items
  v_n := _tautkan_barang_supplier(ctx, v_baru.id, v_baru.nama_kunci, CASE WHEN v_peran <> 'pemilik' THEN v_toko END);
  -- 6. audit
  PERFORM _audit(ctx, v_toko, 'supplier', v_baru.id::text, CASE WHEN v_ada THEN to_jsonb(v_lama) END,
    to_jsonb(v_baru) || jsonb_build_object('barang_ditautkan', v_n));
  RETURN jsonb_build_object('data', jsonb_build_object('supplier', _json_baris(to_jsonb(v_baru)), 'barang_ditautkan', v_n),
    'peringatan', v_peringatan);
END $$;

-- simpan_syarat_supplier (4.6): {versi, supplier_id, tempo_hari, catatan} on p_toko; upsert.
CREATE OR REPLACE FUNCTION _aksi_simpan_syarat_supplier(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  v_sup uuid; v_hari int; v_catatan text; v_lama syarat_supplier_toko; v_baru syarat_supplier_toko; v_ada boolean;
BEGIN
  PERFORM _cek_senior_pembelian(ctx, _cek_pemanggil(ctx));               -- [rev 3.47] admin only where admin_penuh
  PERFORM _m_versi(m, 1);
  v_sup := _m_uuid(m, 'supplier_id', true, 'supplier_id');
  v_hari := _m_int(m, 'tempo_hari', true, 'tempo_hari', 0, 365);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  PERFORM _kunci_toko(v_toko);
  IF NOT EXISTS (SELECT 1 FROM supplier WHERE id = v_sup) THEN
    PERFORM _tolak('SUPPLIER_TIDAK_DITEMUKAN', jsonb_build_object('supplier_id', v_sup));
  END IF;
  SELECT * INTO v_lama FROM syarat_supplier_toko WHERE supplier_id = v_sup AND toko_id = v_toko FOR UPDATE;
  v_ada := FOUND;
  IF v_ada THEN
    UPDATE syarat_supplier_toko SET tempo_hari = v_hari, catatan = v_catatan, diubah_pada = v_waktu, diubah_oleh = v_uid
     WHERE supplier_id = v_sup AND toko_id = v_toko RETURNING * INTO v_baru;
  ELSE
    INSERT INTO syarat_supplier_toko (supplier_id, toko_id, tempo_hari, catatan, dibuat_pada, diubah_pada, diubah_oleh)
    VALUES (v_sup, v_toko, v_hari, v_catatan, v_waktu, v_waktu, v_uid) RETURNING * INTO v_baru;
  END IF;
  PERFORM _audit(ctx, v_toko, 'syarat_supplier_toko', v_sup || '/' || v_toko, CASE WHEN v_ada THEN to_jsonb(v_lama) END, to_jsonb(v_baru));
  RETURN jsonb_build_object('data', jsonb_build_object('syarat_supplier_toko', _json_baris(to_jsonb(v_baru))), 'peringatan', '[]'::jsonb);
END $$;

-- impor_supplier (4.6): {versi, batch_impor, supplier: [{baris, a..i}]}, all or nothing (IMPOR_ADA_GALAT).
-- Columns: A nama, B NPWP, C PKP (Ya/Tidak), D alamat, E telepon, F tempo (0..365), G harga termasuk PPN
-- (Ya/Tidak), H ekspedisi (Ya/Tidak), I catatan (only for the example-row rule; never stored). A 'j' key
-- (Cek) is MUATAN_TIDAK_VALID. Locks as simpan_supplier, held for the whole import.
-- [Builder decisions] A name cell is read as text (a JSON number gives its digits); the U+0020 fold is
-- applied to it, other whitespace is kept (so a mirip pair stays two names). H empty is false on an insert
-- and keeps the stored value on a re-run (the re-run rule of 4.6 wins over "empty = false" for a stored
-- supplier). laporan.mirip lists every file name that has a mirip twin in the file or the table
-- [{baris, nama, mirip_dengan}]; laporan.barang_belum_cocok lists the distinct pending names still
-- unmatched (names only, no item or store detail).
CREATE OR REPLACE FUNCTION _aksi_impor_supplier(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  v_daftar jsonb; r jsonb; v_baris int; v_galat jsonb := '[]'; v_rencana jsonb := '[]'; v_kunci_dilihat text[] := '{}';
  v_nama text; v_kunci text; v_contoh text; v_s text; v_np text; v_pkp boolean; v_htp boolean; v_eks boolean; v_tempo numeric;
  v_tel text; v_alamat text; v_p jsonb; v_lama supplier; v_baru supplier; v_ada boolean; v_t uuid; v_x record;
  v_baru_n int := 0; v_ubah_n int := 0; v_taut int := 0; v_mirip jsonb := '[]'; v_npwp15 jsonb := '[]'; v_telnum jsonb := '[]';
  v_tidak_ada jsonb; v_belum jsonb; v_galat_baris boolean;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  PERFORM _m_teks(m, 'batch_impor', true, 'batch_impor', 100);
  v_daftar := coalesce(m -> 'supplier', '[]'::jsonb);
  IF jsonb_typeof(v_daftar) <> 'array' OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(v_daftar) e
        WHERE jsonb_typeof(e) <> 'object' OR jsonb_typeof(e -> 'baris') IS DISTINCT FROM 'number'
           OR (e ->> 'baris')::numeric <> trunc((e ->> 'baris')::numeric) OR (e ->> 'baris')::numeric NOT BETWEEN 1 AND 1000000
           OR EXISTS (SELECT 1 FROM jsonb_each(e) c
                       WHERE c.key = ANY ('{a,b,c,d,e,f,g,h,i}'::text[]) AND jsonb_typeof(c.value) IN ('object', 'array'))) THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'supplier'));
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_daftar) e WHERE e ? 'j') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'supplier.j'));
  END IF;
  FOR v_t IN SELECT t.id FROM toko t WHERE t.aktif ORDER BY t.id LOOP PERFORM _kunci_toko(v_t); END LOOP;
  PERFORM _kunci_supplier();

  -- 1. check every row
  FOR r IN SELECT e FROM jsonb_array_elements(v_daftar) e ORDER BY (e ->> 'baris')::int LOOP
    v_baris := (r ->> 'baris')::int;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM unnest(ARRAY['a','b','c','d','e','f','g','h']) k WHERE _sel(r, k) IS NOT NULL);
    v_contoh := _contoh(NULL, _sel(r, 'a'), _sel(r, 'i'));
    IF v_contoh IS NOT NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, CASE v_contoh WHEN 'nama' THEN 'A' ELSE 'I' END, 'BARIS_CONTOH'));
      CONTINUE;
    END IF;
    v_galat_baris := false;
    v_nama := CASE WHEN jsonb_typeof(r -> 'a') IN ('string', 'number') THEN _nama_supplier(r ->> 'a') END;
    IF _sel(r, 'a') IS NULL OR coalesce(char_length(v_nama), 0) NOT BETWEEN 1 AND 100 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, 'A', 'BARIS_TIDAK_VALID', 'Nama 1-100 huruf'));
      CONTINUE;
    END IF;
    v_kunci := _nama_kunci(v_nama);
    IF v_kunci = ANY (v_kunci_dilihat) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, 'A', 'NAMA_SUPPLIER_GANDA'));
      CONTINUE;
    END IF;
    v_kunci_dilihat := v_kunci_dilihat || v_kunci;
    -- B
    v_np := NULL;
    IF jsonb_typeof(r -> 'b') = 'number' THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, 'B', 'NPWP_SEBAGAI_ANGKA')); v_galat_baris := true;
    ELSIF _sel(r, 'b') IS NOT NULL THEN
      v_np := _npwp_digit(_sel(r, 'b'));
      IF coalesce(v_np, '') !~ '^[0-9]{15,16}$' THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, 'B', 'NPWP_TIDAK_VALID')); v_galat_baris := true;
      ELSIF length(v_np) = 15 THEN
        v_npwp15 := v_npwp15 || jsonb_build_array(jsonb_build_object('baris', v_baris, 'nama', v_nama, 'npwp', v_np));
      END IF;
    END IF;
    -- C, G, H: Ya/Tidak
    v_pkp := _ya_tidak(_sel(r, 'c')); v_htp := _ya_tidak(_sel(r, 'g')); v_eks := _ya_tidak(_sel(r, 'h'));
    FOR v_x IN SELECT k, b FROM (VALUES ('c', v_pkp), ('g', v_htp), ('h', v_eks)) t(k, b) LOOP
      IF _sel(r, v_x.k) IS NOT NULL AND v_x.b IS NULL THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, upper(v_x.k), 'BARIS_TIDAK_VALID', 'Ya atau Tidak'));
        v_galat_baris := true;
      END IF;
    END LOOP;
    -- D, E
    v_alamat := _sel(r, 'd');
    IF char_length(v_alamat) > 200 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, 'D', 'BARIS_TIDAK_VALID', 'Alamat paling panjang 200'));
      v_galat_baris := true;
    END IF;
    v_tel := _sel(r, 'e');
    IF jsonb_typeof(r -> 'e') = 'number' THEN
      IF (r ->> 'e')::numeric <> trunc((r ->> 'e')::numeric) OR (r ->> 'e')::numeric < 0 THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, 'E', 'BARIS_TIDAK_VALID', 'Telepon')); v_galat_baris := true;
      ELSE
        v_tel := trunc((r ->> 'e')::numeric)::text;
        v_telnum := v_telnum || jsonb_build_array(jsonb_build_object('baris', v_baris, 'nama', v_nama, 'telepon', v_tel));
      END IF;
    END IF;
    IF char_length(v_tel) > 40 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, 'E', 'BARIS_TIDAK_VALID', 'Telepon paling panjang 40'));
      v_galat_baris := true;
    END IF;
    -- F
    v_tempo := NULL;
    IF _sel(r, 'f') IS NOT NULL THEN
      v_tempo := _desimal_teks(r -> 'f', 0, 0, 365);
      IF v_tempo IS NULL THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Supplier', v_baris, 'F', 'BARIS_TIDAK_VALID', 'Tempo 0-365 hari'));
        v_galat_baris := true;
      END IF;
    END IF;
    CONTINUE WHEN v_galat_baris;
    v_rencana := v_rencana || jsonb_build_array(jsonb_build_object('baris', v_baris, 'nama', v_nama, 'kunci', v_kunci,
      'npwp', v_np, 'pkp', v_pkp, 'alamat', v_alamat, 'telepon', v_tel, 'tempo_hari', v_tempo, 'harga_termasuk_ppn', v_htp,
      'ekspedisi', v_eks));
  END LOOP;
  IF jsonb_array_length(v_galat) > 0 THEN
    PERFORM _tolak('IMPOR_ADA_GALAT', jsonb_build_object('baris',
      (SELECT jsonb_agg(g ORDER BY (g ->> 'baris')::int, g ->> 'kolom') FROM jsonb_array_elements(v_galat) g)));
  END IF;

  -- mirip: a file name with a twin (different key, same mirip key) in the file or the table
  FOR v_p IN SELECT e FROM jsonb_array_elements(v_rencana) e LOOP
    FOR v_x IN SELECT x.nama FROM (
                 SELECT e2 ->> 'nama' AS nama, e2 ->> 'kunci' AS kunci FROM jsonb_array_elements(v_rencana) e2
                 UNION SELECT s.nama, s.nama_kunci FROM supplier s) x
                WHERE x.kunci <> v_p ->> 'kunci' AND _nama_mirip(x.nama) = _nama_mirip(v_p ->> 'nama') ORDER BY x.nama LOOP
      v_mirip := v_mirip || jsonb_build_array(jsonb_build_object('baris', (v_p ->> 'baris')::int, 'nama', v_p ->> 'nama',
        'mirip_dengan', v_x.nama));
    END LOOP;
  END LOOP;

  -- 2. apply: an empty cell keeps the stored value; aktif true on insert only
  FOR v_p IN SELECT e FROM jsonb_array_elements(v_rencana) e LOOP
    SELECT * INTO v_lama FROM supplier WHERE nama_kunci = v_p ->> 'kunci' FOR UPDATE;
    v_ada := FOUND;
    IF NOT v_ada THEN
      v_baru := NULL;
      v_baru.id := gen_random_uuid(); v_baru.nama := v_p ->> 'nama'; v_baru.nama_kunci := v_p ->> 'kunci';
      v_baru.npwp := v_p ->> 'npwp'; v_baru.pkp := (v_p ->> 'pkp')::boolean; v_baru.alamat := v_p ->> 'alamat';
      v_baru.telepon := v_p ->> 'telepon'; v_baru.tempo_hari := coalesce((v_p ->> 'tempo_hari')::int, 0);
      v_baru.harga_termasuk_ppn := (v_p ->> 'harga_termasuk_ppn')::boolean;
      v_baru.ekspedisi := coalesce((v_p ->> 'ekspedisi')::boolean, false); v_baru.aktif := true;
      v_baru.dibuat_pada := v_waktu; v_baru.dibuat_oleh := v_uid; v_baru.diubah_pada := v_waktu; v_baru.diubah_oleh := v_uid;
      INSERT INTO supplier SELECT v_baru.* RETURNING * INTO v_baru;
      PERFORM _audit(ctx, v_toko, 'supplier', v_baru.id::text, NULL, to_jsonb(v_baru));
      v_baru_n := v_baru_n + 1;
    ELSE
      v_baru := v_lama;
      v_baru.nama := v_p ->> 'nama';
      v_baru.npwp := coalesce(v_p ->> 'npwp', v_lama.npwp);
      v_baru.pkp := coalesce((v_p ->> 'pkp')::boolean, v_lama.pkp);
      v_baru.alamat := coalesce(v_p ->> 'alamat', v_lama.alamat);
      v_baru.telepon := coalesce(v_p ->> 'telepon', v_lama.telepon);
      v_baru.tempo_hari := coalesce((v_p ->> 'tempo_hari')::int, v_lama.tempo_hari);
      v_baru.harga_termasuk_ppn := coalesce((v_p ->> 'harga_termasuk_ppn')::boolean, v_lama.harga_termasuk_ppn);
      v_baru.ekspedisi := coalesce((v_p ->> 'ekspedisi')::boolean, v_lama.ekspedisi);
      IF (to_jsonb(v_baru) - 'diubah_pada' - 'diubah_oleh') IS DISTINCT FROM (to_jsonb(v_lama) - 'diubah_pada' - 'diubah_oleh') THEN
        UPDATE supplier SET nama = v_baru.nama, npwp = v_baru.npwp, pkp = v_baru.pkp, alamat = v_baru.alamat,
               telepon = v_baru.telepon, tempo_hari = v_baru.tempo_hari, harga_termasuk_ppn = v_baru.harga_termasuk_ppn,
               ekspedisi = v_baru.ekspedisi, diubah_pada = v_waktu, diubah_oleh = v_uid
         WHERE id = v_baru.id RETURNING * INTO v_baru;
        PERFORM _audit(ctx, v_toko, 'supplier', v_baru.id::text, to_jsonb(v_lama), to_jsonb(v_baru));
        v_ubah_n := v_ubah_n + 1;
      END IF;
    END IF;
    v_taut := v_taut + _tautkan_barang_supplier(ctx, v_baru.id, v_baru.nama_kunci);
  END LOOP;

  SELECT coalesce(jsonb_agg(jsonb_build_object('supplier_id', s.id, 'nama', s.nama) ORDER BY s.nama, s.id), '[]') INTO v_tidak_ada
    FROM supplier s WHERE NOT (s.nama_kunci = ANY (v_kunci_dilihat));
  SELECT coalesce(jsonb_agg(x.n ORDER BY x.n), '[]') INTO v_belum
    FROM (SELECT DISTINCT b.supplier_utama_tertunda AS n FROM barang b
           WHERE b.supplier_utama_id IS NULL AND b.supplier_utama_tertunda IS NOT NULL) x;
  RETURN jsonb_build_object('data', jsonb_build_object('laporan', jsonb_build_object(
      'supplier_baru', v_baru_n, 'supplier_diubah', v_ubah_n, 'barang_ditautkan', v_taut, 'mirip', v_mirip,
      'npwp_15', v_npwp15, 'telepon_angka', v_telnum, 'tidak_ada_di_berkas', v_tidak_ada, 'barang_belum_cocok', v_belum,
      'peringatan', '[]'::jsonb)),
    'peringatan', '[]'::jsonb);
END $$;

-- Pembelian ---------------------------------------------------------------------------------------------

-- Step 2 of simpan_pembelian (and of koreksi_pembelian's pengganti, labels 'pengganti.'): the payload in a
-- normal form. [Builder decision] jatuh_tempo is ignored when cara_bayar is 'tunai' (step 11 fixes it).
-- [rev 3.50] (decision 358) The realisation of a purchase order: optional po_id and, per line, optional po_baris_id
-- (uuids or null; absent in an older app's payload, which then saves as before). A line linked without po_id is
-- MUATAN_TIDAK_VALID {kolom: 'baris[i].po_baris_id'}. What they name is checked under the store lock (step 9a).
CREATE OR REPLACE FUNCTION _baca_muatan_pembelian(m jsonb, p_awalan text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v_n int; v_b jsonb; v_l text; v_baris jsonb := '[]'; v_f jsonb := NULL; v_hasil jsonb; v_po uuid; v_pb uuid;
BEGIN
  IF jsonb_typeof(m) IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', rtrim(p_awalan, '.'))); END IF;
  IF _m_jenis(m, 'supplier_pkp') NOT IN ('boolean') THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_awalan || 'supplier_pkp')); END IF;
  IF _m_jenis(m, 'harga_termasuk_ppn') IS DISTINCT FROM 'boolean' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_awalan || 'harga_termasuk_ppn'));
  END IF;
  v_hasil := jsonb_build_object(
    'supplier_id', _m_uuid(m, 'supplier_id', true, p_awalan || 'supplier_id'),
    'supplier_pkp', m -> 'supplier_pkp',
    'nomor_nota', _m_teks(m, 'nomor_nota', true, p_awalan || 'nomor_nota', 60),
    'tanggal_nota', _m_tanggal(m, 'tanggal_nota', true, p_awalan || 'tanggal_nota'),
    'tanggal_terima', _m_tanggal(m, 'tanggal_terima', true, p_awalan || 'tanggal_terima'),
    'cara_bayar', _m_pilihan(m, 'cara_bayar', true, p_awalan || 'cara_bayar', ARRAY['tunai', 'tempo']),
    'jatuh_tempo', _m_tanggal(m, 'jatuh_tempo', false, p_awalan || 'jatuh_tempo'),
    'harga_termasuk_ppn', m -> 'harga_termasuk_ppn',
    'total_tampil', _m_uang(m, 'total_tampil', true, p_awalan || 'total_tampil', 0, 9000000000000),
    'catatan', _m_teks(m, 'catatan', false, p_awalan || 'catatan', 200),
    'dokumen_lain_dikonfirmasi', _m_bool(m, 'dokumen_lain_dikonfirmasi', p_awalan || 'dokumen_lain_dikonfirmasi', false),
    'persetujuan_id', _m_uuid(m, 'persetujuan_id', false, p_awalan || 'persetujuan_id'));
  v_po := _m_uuid(m, 'po_id', false, p_awalan || 'po_id');
  v_hasil := v_hasil || jsonb_build_object('po_id', v_po);
  IF v_hasil ->> 'supplier_pkp' IS NULL THEN v_hasil := v_hasil || '{"supplier_pkp": null}'; END IF;
  IF _m_jenis(m, 'baris') IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_awalan || 'baris')); END IF;
  v_n := jsonb_array_length(m -> 'baris');
  IF v_n = 0 THEN PERFORM _tolak('BARIS_KOSONG'); END IF;
  IF v_n > 150 THEN PERFORM _tolak('BARIS_TERLALU_BANYAK', jsonb_build_object('maks', 150)); END IF;
  FOR i IN 1..v_n LOOP
    v_b := m -> 'baris' -> (i - 1);
    v_l := p_awalan || 'baris[' || i || ']';
    IF jsonb_typeof(v_b) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
    v_baris := v_baris || jsonb_build_array(jsonb_build_object(
      'barang_id', _m_uuid(v_b, 'barang_id', true, v_l || '.barang_id'),
      'satuan_jual_id', _m_uuid(v_b, 'satuan_jual_id', true, v_l || '.satuan_jual_id'),
      'qty', _m_qty(v_b, 'qty', v_l || '.qty'),
      'harga_satuan', _m_uang(v_b, 'harga_satuan', true, v_l || '.harga_satuan', 0, 9000000000000)));
    v_pb := _m_uuid(v_b, 'po_baris_id', false, v_l || '.po_baris_id');                 -- [rev 3.50]
    IF v_pb IS NOT NULL AND v_po IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l || '.po_baris_id')); END IF;
    v_baris := jsonb_set(v_baris, ARRAY[(i - 1)::text, 'po_baris_id'], coalesce(to_jsonb(v_pb), 'null'::jsonb));
  END LOOP;
  IF _m_jenis(m, 'faktur') IS NOT NULL THEN
    IF _m_jenis(m, 'faktur') <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_awalan || 'faktur')); END IF;
    v_f := _baca_faktur(m -> 'faktur', p_awalan || 'faktur.', true);
  END IF;
  RETURN v_hasil || jsonb_build_object('baris', v_baris, 'faktur', v_f) || _baca_lampiran(m, p_awalan);
END $$;

-- The answer shape of a purchase (4.6 step 19). [rev 3.50] (decision 358) with po_id and each line's po_baris_id.
CREATE OR REPLACE FUNCTION _pembelian_json(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id', b.id, 'nomor_nota', b.nomor_nota, 'tanggal', b.tanggal, 'jatuh_tempo', b.jatuh_tempo,
      'harga_jual', b.harga_jual, 'ppn', b.ppn, 'pembulatan_pajak', b.pembulatan_pajak, 'total', b.total,
      'dasar_biaya', b.dasar_biaya, 'nilai_stok', b.nilai_stok, 'pembulatan_nilai', b.pembulatan_nilai,
      'ppn_dapat_dikreditkan', b.ppn_dapat_dikreditkan, 'sisa_utang', _sisa_utang(b.id, NULL), 'po_id', b.po_id,
      'baris', coalesce((SELECT jsonb_agg(jsonb_build_object('id', bp.id, 'no_baris', bp.no_baris, 'lapisan_stok_id', bp.lapisan_stok_id,
                 'qty_dasar', bp.qty_dasar::text, 'biaya_satuan', bp.biaya_satuan, 'po_baris_id', bp.po_baris_id) ORDER BY bp.no_baris)
               FROM baris_pembelian bp WHERE bp.pembelian_id = b.id), '[]'::jsonb))
    FROM pembelian b WHERE b.id = p_id
$$;

-- Steps 4a-19 of simpan_pembelian (4.6) under the store lock, shared with koreksi_pembelian. p_n is the
-- normal form of _baca_muatan_pembelian. p_opsi: {mengganti_pembelian_id, faktur_salin (a faktur_masukan
-- row as jsonb), bukan_pemilik + persetujuan_id (or null) + muatan (the senior and admin path, 5a)}. Returns the
-- 'data' of the answer plus 'peringatan'.
-- [rev 3.50] (decision 358) Step 9a: with po_id, the purchase order this purchase realises. Refusals (nothing written):
-- PO_TIDAK_DITEMUKAN {po_id} (missing, or another store's), PO_TIDAK_TERBUKA {po_id, status} (not 'disetujui'),
-- PO_TIDAK_COCOK {kolom: 'supplier_id' | 'harga_termasuk_ppn', baris: null, po_id}, and per line PO_TIDAK_COCOK {kolom:
-- 'po_baris_id', baris, po_id} for a line naming a line of no PO of this purchase, or one of another item or unit. The
-- purchase MATCHES its PO when every line is linked, the linked lines' qty_dasar summed per PO line is at most that line's
-- open base quantity (ordered - received by active purchases, at least 0), each price is at most the PO line's price
-- (same unit and price basis, so harga_satuan compares directly), and no money is attached (bayar, kas_tunai: paying is
-- not part of the PO). 5a: a matching purchase of the senior or the admin needs no 'pembelian' approval, and a
-- persetujuan_id sent with it is not used; any difference needs one as before, and without it is refused PO_TIDAK_COCOK
-- {kolom: the first difference ('po_baris_id' unlinked line, 'harga_satuan', 'qty', 'bayar', 'kas_tunai'), baris, po_id,
-- perlu_persetujuan: true}. The owner never needs one. All of it under the store lock: every purchase of the store, and
-- so every receipt of its POs and every reversal, is written under that lock, so two receipts of one PO cannot both take
-- the same open quantity.
-- [rev 3.50] Review fixes. Also differences (in this order, before the lines): the supplier's PKP now (the stored one, or
-- the answer sent while it is unknown) other than the PO's supplier_pkp ('supplier_pkp', decision 359); a tanggal_nota
-- before the PO's tanggal ('tanggal_nota', decision 361); and per line, before its price, the unit's isi now other than the
-- PO line's isi ('isi', decision 360: a price per unit compares only for the same-sized unit; the open quantity stays in
-- base units). A Koreksi replacement (p_opsi.mengganti_pembelian_id; koreksi_pembelian has checked that it names the old
-- purchase's PO, decision 362) is also checked against a PO that is 'selesai' or 'ditutup' after the old purchase was
-- reversed: a closed PO is the difference 'status' (first of all), a 'selesai' one shows as 'qty'; the Koreksi's own
-- approval by the owner covers any difference.
-- [rev 3.50] Re-check fixes. A tanggal_terima before the PO's tanggal is also a difference ('tanggal_terima', after
-- 'tanggal_nota'; decision 368). In a Koreksi replacement only, a line may link a PO line of the same item in another unit
-- (decision 367): that line is the difference 'isi' and its base quantity (qty x the unit's isi now) counts against the PO
-- line's open base quantity as usual; outside a Koreksi another unit stays PO_TIDAK_COCOK {kolom: 'po_baris_id'}.
CREATE OR REPLACE FUNCTION _simpan_satu_pembelian(ctx jsonb, p_toko uuid, p_n jsonb, p_opsi jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date; v_uid text := ctx ->> 'uid';
  v_s supplier; v_s2 supplier; v_pkp_sup boolean; v_isi_pkp boolean; v_x record;
  v_tgl_nota date := (p_n ->> 'tanggal_nota')::date; v_tgl_terima date := (p_n ->> 'tanggal_terima')::date;
  v_p pengaturan_pajak; v_pkp_beli boolean; v_b barang; v_sj satuan_jual; v_bn jsonb; v_qty numeric; v_qd numeric;
  v_masuk jsonb := '[]'; v_info jsonb := '[]'; v_h jsonb; v_hb jsonb; v_peringatan jsonb := '[]';
  v_jt date; v_sesi uuid; v_id uuid := gen_random_uuid(); v_l uuid; v_bp uuid; v_barang uuid; v_selesai jsonb := '[]';
  v_r jsonb; v_q numeric; v_hpp bigint; v_fk jsonb; v_faktur uuid; v_bayar jsonb := '{}'; v_tagihan jsonb;
  v_mengganti uuid := _m_uuid_aman(p_opsi, 'mengganti_pembelian_id'); v_salin jsonb := p_opsi -> 'faktur_salin';
  v_nonaktif jsonb := '[]';
  v_po pesanan_pembelian; v_po_status text; v_pob baris_pesanan_pembelian; v_pb uuid; v_ambil jsonb := '{}'; v_sisa numeric;
  v_beda jsonb := NULL; v_cocok boolean := NULL; v_pakai boolean := false;
BEGIN
  -- 4a. the store has started (its opening stock is loaded)
  IF NOT EXISTS (SELECT 1 FROM batch_saldo_awal WHERE toko_id = p_toko AND jenis = 'stok') THEN
    PERFORM _tolak('STOK_AWAL_BELUM_DIMUAT', jsonb_build_object('toko_id', p_toko));
  END IF;
  -- 5. supplier
  SELECT * INTO v_s FROM supplier WHERE id = (p_n ->> 'supplier_id')::uuid;
  IF NOT FOUND THEN PERFORM _tolak('SUPPLIER_TIDAK_DITEMUKAN', jsonb_build_object('supplier_id', p_n ->> 'supplier_id')); END IF;
  IF NOT v_s.aktif THEN PERFORM _tolak('SUPPLIER_NONAKTIF', jsonb_build_object('supplier_id', v_s.id)); END IF;
  v_isi_pkp := v_s.pkp IS NULL;
  v_pkp_sup := coalesce(v_s.pkp, (p_n ->> 'supplier_pkp')::boolean);
  IF v_pkp_sup IS NULL THEN PERFORM _tolak('SUPPLIER_PKP_BELUM_DIKETAHUI', jsonb_build_object('supplier_id', v_s.id)); END IF;
  -- [rev 3.47] (decision 330) step 13 would store the answer on the shared record: a caller who is not the owner may not
  -- while another store uses the supplier. Refused before any write. As in 6a of catat_faktur_masukan, only this store is
  -- locked, so another store's first use committing at the same moment is not serialized against this fill (accepted).
  IF v_isi_pkp AND _peran_di(v_uid, p_toko) IS DISTINCT FROM 'pemilik' AND _supplier_dipakai_toko_lain(v_s.id, p_toko) THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'supplier_pkp', 'toko_lain', true, 'supplier_id', v_s.id));
  END IF;
  -- 6. duplicate, here and in the other store ([rev 3.8] under the supplier-document lock, decision 223)
  PERFORM _kunci_dokumen_supplier(v_s.id, 'pembelian', lower(btrim(p_n ->> 'nomor_nota')));
  SELECT b.id, b.tanggal INTO v_x FROM pembelian b
   WHERE b.toko_id = p_toko AND b.supplier_id = v_s.id AND b.jenis = 'pembelian'
     AND b.nomor_nota_kunci = lower(btrim(p_n ->> 'nomor_nota'))
     AND NOT EXISTS (SELECT 1 FROM pembelian r WHERE r.membalik_pembelian_id = b.id)
   ORDER BY b.waktu LIMIT 1;
  IF FOUND THEN PERFORM _tolak('PEMBELIAN_GANDA', jsonb_build_object('pembelian_id', v_x.id, 'tanggal', v_x.tanggal)); END IF;
  SELECT t.kode, b.tanggal INTO v_x FROM pembelian b JOIN toko t ON t.id = b.toko_id
   WHERE b.toko_id <> p_toko AND b.supplier_id = v_s.id AND b.jenis = 'pembelian'
     AND b.nomor_nota_kunci = lower(btrim(p_n ->> 'nomor_nota'))
     AND NOT EXISTS (SELECT 1 FROM pembelian r WHERE r.membalik_pembelian_id = b.id)
   ORDER BY b.waktu LIMIT 1;
  IF FOUND THEN
    IF NOT (p_n ->> 'dokumen_lain_dikonfirmasi')::boolean THEN
      PERFORM _tolak('DOKUMEN_ADA_DI_TOKO_LAIN', jsonb_build_object('toko_kode', v_x.kode, 'tanggal', v_x.tanggal));
    END IF;
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('DOKUMEN_ADA_DI_TOKO_LAIN',
      jsonb_build_object('toko_kode', v_x.kode, 'tanggal', v_x.tanggal, 'dikonfirmasi', true)));
  END IF;
  -- 7. dates (document facts)
  IF v_tgl_nota > v_tanggal OR v_tgl_nota < v_tanggal - 366 THEN
    PERFORM _tolak('TANGGAL_DOKUMEN_TIDAK_VALID', jsonb_build_object('kolom', 'tanggal_nota'));
  END IF;
  IF v_tgl_terima > v_tanggal OR v_tgl_terima < v_tgl_nota - 31 THEN
    PERFORM _tolak('TANGGAL_DOKUMEN_TIDAK_VALID', jsonb_build_object('kolom', 'tanggal_terima'));
  END IF;
  -- 8. tax parameters on tanggal_nota (or the store's earliest row); pkp_pembeli never from a store code
  v_p := _pengaturan_pajak_berlaku(p_toko, v_tgl_nota);
  v_pkp_beli := coalesce(v_p.pkp, false);
  IF v_p.id IS NULL THEN
    SELECT * INTO v_p FROM pengaturan_pajak WHERE toko_id = p_toko ORDER BY berlaku_mulai, dibuat_pada LIMIT 1;
    IF NOT FOUND THEN PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_ADA', jsonb_build_object('tanggal', v_tgl_nota)); END IF;
  END IF;
  -- 9. lines
  FOR i IN 1..jsonb_array_length(p_n -> 'baris') LOOP
    v_bn := p_n -> 'baris' -> (i - 1);
    SELECT * INTO v_b FROM barang WHERE id = (v_bn ->> 'barang_id')::uuid;
    IF NOT FOUND THEN PERFORM _tolak('BARANG_TIDAK_DITEMUKAN', jsonb_build_object('baris', i)); END IF;
    IF v_b.toko_id <> p_toko THEN                     -- never booked on the other store's goods
      PERFORM _tolak('BARANG_TOKO_LAIN', jsonb_build_object('baris', i, 'kode', v_b.kode,
        'toko_pemilik', (SELECT t.kode FROM toko t WHERE t.id = v_b.toko_id)));
    END IF;
    SELECT * INTO v_sj FROM satuan_jual WHERE id = (v_bn ->> 'satuan_jual_id')::uuid AND barang_id = v_b.id;
    IF NOT FOUND THEN PERFORM _tolak('SATUAN_TIDAK_VALID', jsonb_build_object('baris', i)); END IF;
    v_qty := (v_bn ->> 'qty')::numeric;
    IF NOT v_b.qty_pecahan_boleh AND (v_qty <> trunc(v_qty) OR v_qty * v_sj.isi <> trunc(v_qty * v_sj.isi)) THEN
      PERFORM _tolak('QTY_HARUS_BULAT', jsonb_build_object('baris', i));
    END IF;
    IF v_qty * 10 <> trunc(v_qty * 10) THEN PERFORM _tolak('QTY_PECAHAN_TIDAK_VALID', jsonb_build_object('baris', i)); END IF;
    v_qd := v_qty * v_sj.isi;
    IF v_qd <> round(v_qd, 3) OR v_qd > 99999999999.999 THEN PERFORM _tolak('QTY_TIDAK_VALID', jsonb_build_object('baris', i)); END IF;
    IF NOT v_b.aktif THEN v_nonaktif := v_nonaktif || jsonb_build_array(jsonb_build_object('baris', i, 'kode', v_b.kode)); END IF;
    v_masuk := v_masuk || jsonb_build_array(jsonb_build_object('qty', v_qty::text, 'isi', v_sj.isi::text,
      'harga_satuan', (v_bn ->> 'harga_satuan')::bigint));
    v_info := v_info || jsonb_build_array(jsonb_build_object('barang_id', v_b.id, 'satuan_jual_id', v_sj.id,
      'kode', v_b.kode, 'nama', v_b.nama, 'satuan', v_sj.satuan));
  END LOOP;
  FOR v_r IN SELECT e FROM jsonb_array_elements(v_nonaktif) e LOOP
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('BARANG_NONAKTIF', v_r));
  END LOOP;
  -- 9a. [rev 3.50] (decision 358) the purchase order this purchase realises (see the header)
  IF p_n ->> 'po_id' IS NOT NULL THEN
    v_po := _po_toko(p_toko, (p_n ->> 'po_id')::uuid);
    v_po_status := _status_po(v_po.id);
    -- [rev 3.50] (decision 362) a Koreksi replacement keeps its PO also when the PO is complete or closed
    IF v_po_status <> 'disetujui' AND NOT (v_mengganti IS NOT NULL AND v_po_status IN ('selesai', 'ditutup')) THEN
      PERFORM _tolak('PO_TIDAK_TERBUKA', jsonb_build_object('po_id', v_po.id, 'status', v_po_status));
    END IF;
    IF v_po.supplier_id <> v_s.id THEN
      PERFORM _tolak('PO_TIDAK_COCOK', jsonb_build_object('kolom', 'supplier_id', 'baris', NULL, 'po_id', v_po.id));
    END IF;
    IF v_po.harga_termasuk_ppn <> (p_n ->> 'harga_termasuk_ppn')::boolean THEN
      PERFORM _tolak('PO_TIDAK_COCOK', jsonb_build_object('kolom', 'harga_termasuk_ppn', 'baris', NULL, 'po_id', v_po.id));
    END IF;
    IF v_po_status = 'ditutup' THEN v_beda := jsonb_build_object('kolom', 'status', 'baris', NULL); END IF;   -- decision 362
    IF v_pkp_sup IS DISTINCT FROM v_po.supplier_pkp THEN                                                    -- decision 359
      v_beda := coalesce(v_beda, jsonb_build_object('kolom', 'supplier_pkp', 'baris', NULL));
    END IF;
    IF v_tgl_nota < v_po.tanggal THEN                                                                       -- decision 361
      v_beda := coalesce(v_beda, jsonb_build_object('kolom', 'tanggal_nota', 'baris', NULL));
    END IF;
    IF v_tgl_terima < v_po.tanggal THEN                                                                     -- decision 368
      v_beda := coalesce(v_beda, jsonb_build_object('kolom', 'tanggal_terima', 'baris', NULL));
    END IF;
    FOR i IN 1..jsonb_array_length(p_n -> 'baris') LOOP
      v_bn := p_n -> 'baris' -> (i - 1);
      v_pb := (v_bn ->> 'po_baris_id')::uuid;
      IF v_pb IS NULL THEN                                   -- a line the PO does not have: a difference
        v_beda := coalesce(v_beda, jsonb_build_object('kolom', 'po_baris_id', 'baris', i));
        CONTINUE;
      END IF;
      SELECT * INTO v_pob FROM baris_pesanan_pembelian WHERE id = v_pb AND po_id = v_po.id;
      -- [rev 3.50] (decision 367) a Koreksi replacement may link a line of the same item in another unit
      IF NOT FOUND OR v_pob.barang_id <> (v_bn ->> 'barang_id')::uuid
         OR (v_pob.satuan_jual_id <> (v_bn ->> 'satuan_jual_id')::uuid AND v_mengganti IS NULL) THEN
        PERFORM _tolak('PO_TIDAK_COCOK', jsonb_build_object('kolom', 'po_baris_id', 'baris', i, 'po_id', v_po.id));
      END IF;
      -- this purchase's base quantity on the PO line so far (the unit's isi now), against what is open in base units
      v_ambil := jsonb_set(v_ambil, ARRAY[v_pb::text], to_jsonb(coalesce((v_ambil ->> v_pb::text)::numeric, 0)
        + (v_masuk -> (i - 1) ->> 'qty')::numeric * (v_masuk -> (i - 1) ->> 'isi')::numeric));
      SELECT greatest(v_pob.qty_dasar - d.qty_dasar_diterima, 0) INTO v_sisa FROM _diterima_po_baris(v_pob.id) d;
      IF (v_masuk -> (i - 1) ->> 'isi')::numeric <> v_pob.isi                         -- [rev 3.50] decision 360
         OR v_pob.satuan_jual_id <> (v_bn ->> 'satuan_jual_id')::uuid THEN             -- decision 367: another unit
        v_beda := coalesce(v_beda, jsonb_build_object('kolom', 'isi', 'baris', i));
      ELSIF (v_bn ->> 'harga_satuan')::bigint > v_pob.harga_satuan THEN
        v_beda := coalesce(v_beda, jsonb_build_object('kolom', 'harga_satuan', 'baris', i));
      ELSIF (v_ambil ->> v_pb::text)::numeric > v_sisa THEN
        v_beda := coalesce(v_beda, jsonb_build_object('kolom', 'qty', 'baris', i));
      END IF;
    END LOOP;
    IF jsonb_typeof(p_n -> 'bayar') = 'object' THEN v_beda := coalesce(v_beda, jsonb_build_object('kolom', 'bayar', 'baris', NULL)); END IF;
    IF jsonb_array_length(coalesce(p_n -> 'kas_tunai', '[]')) > 0 THEN
      v_beda := coalesce(v_beda, jsonb_build_object('kolom', 'kas_tunai', 'baris', NULL));
    END IF;
    v_cocok := v_beda IS NULL;
  END IF;
  -- 10. compute (3.7)
  v_h := hitung_pembelian(jsonb_build_object(
    'pajak', jsonb_build_object('pkp', v_pkp_beli, 'aturan_pembulatan', v_p.aturan_pembulatan, 'tarif_ppn_bp', v_p.tarif_ppn_bp,
                                'dpp_pembilang', v_p.dpp_pembilang, 'dpp_penyebut', v_p.dpp_penyebut),
    'supplier_pkp', v_pkp_sup, 'harga_termasuk_ppn', (p_n ->> 'harga_termasuk_ppn')::boolean, 'baris', v_masuk));
  IF (v_h ->> 'total')::bigint <> (p_n ->> 'total_tampil')::bigint THEN
    PERFORM _tolak('TOTAL_BEDA', jsonb_build_object('total', (v_h ->> 'total')::bigint, 'total_tampil', (p_n ->> 'total_tampil')::bigint,
      'baris', (SELECT jsonb_agg(jsonb_build_object('no_baris', e -> 'no_baris', 'jumlah', e -> 'jumlah', 'ppn', e -> 'ppn')
                                 ORDER BY (e ->> 'no_baris')::int) FROM jsonb_array_elements(v_h -> 'baris') e)));
  END IF;
  -- 5a. the senior's or the admin's entry: the owner approved exactly this payload, for at least this total;
  -- [rev 3.50] (decision 358) not needed when the purchase matches its approved PO (9a)
  IF coalesce((p_opsi ->> 'bukan_pemilik')::boolean, false) AND v_cocok IS NOT TRUE THEN
    IF p_opsi ->> 'persetujuan_id' IS NULL THEN       -- only with po_id: without it the caller refused this before the lock
      PERFORM _tolak('PO_TIDAK_COCOK', v_beda || jsonb_build_object('po_id', v_po.id, 'perlu_persetujuan', true));
    END IF;
    PERFORM _pakai_persetujuan(ctx, (p_opsi ->> 'persetujuan_id')::uuid, 'pembelian', (v_h ->> 'total')::bigint,
      jsonb_build_object('muatan', p_opsi -> 'muatan'));
    v_pakai := true;
  END IF;
  -- 11. due date
  IF p_n ->> 'cara_bayar' = 'tunai' THEN
    v_jt := v_tgl_nota;
  ELSE
    v_jt := coalesce((p_n ->> 'jatuh_tempo')::date, v_tgl_nota + coalesce(
      (SELECT st.tempo_hari FROM syarat_supplier_toko st WHERE st.supplier_id = v_s.id AND st.toko_id = p_toko), v_s.tempo_hari));
    IF v_jt < v_tgl_nota THEN PERFORM _tolak('TANGGAL_DOKUMEN_TIDAK_VALID', jsonb_build_object('kolom', 'jatuh_tempo')); END IF;
  END IF;
  -- 12. attachments checked before any write
  IF jsonb_typeof(p_n -> 'faktur') = 'object' THEN
    IF NOT v_pkp_sup THEN PERFORM _tolak('FAKTUR_SUPPLIER_NON_PKP', jsonb_build_object('supplier_id', v_s.id)); END IF;
    IF (p_n -> 'faktur' ->> 'tanggal_faktur')::date > v_tanggal THEN
      PERFORM _tolak('TANGGAL_DOKUMEN_TIDAK_VALID', jsonb_build_object('kolom', 'faktur.tanggal_faktur'));
    END IF;
  END IF;
  v_sesi := _cek_lampiran(ctx, p_toko, (v_h ->> 'total')::bigint, p_n);
  -- 13. write the purchase; the supplier's PKP answer
  INSERT INTO pembelian (id, toko_id, supplier_id, jenis, nomor_nota, nomor_nota_kunci, tanggal_nota, tanggal_terima, tanggal, waktu,
      cara_bayar, jatuh_tempo, harga_termasuk_ppn, supplier_pkp, pkp_pembeli, ppn_dapat_dikreditkan, pengaturan_pajak_id,
      harga_jual, dpp_nilai_lain, ppn, pembulatan_pajak, total, dasar_biaya, nilai_stok, pembulatan_nilai,
      membalik_pembelian_id, mengganti_pembelian_id, alasan, catatan, kunci_perangkat, dibuat_oleh, permintaan_aksi_id, dibuat_pada, po_id)
  VALUES (v_id, p_toko, v_s.id, 'pembelian', p_n ->> 'nomor_nota', lower(btrim(p_n ->> 'nomor_nota')), v_tgl_nota, v_tgl_terima,
      v_tanggal, v_waktu, p_n ->> 'cara_bayar', v_jt, (p_n ->> 'harga_termasuk_ppn')::boolean, v_pkp_sup, v_pkp_beli,
      (v_h ->> 'ppn_dapat_dikreditkan')::boolean, v_p.id,
      (v_h ->> 'harga_jual')::bigint, (v_h ->> 'dpp_nilai_lain')::bigint, (v_h ->> 'ppn')::bigint, (v_h ->> 'pembulatan_pajak')::bigint,
      (v_h ->> 'total')::bigint, (v_h ->> 'dasar_biaya')::bigint, (v_h ->> 'nilai_stok')::bigint, (v_h ->> 'pembulatan_nilai')::bigint,
      NULL, v_mengganti, NULL, p_n ->> 'catatan', (ctx ->> 'kunci')::uuid, v_uid, (ctx ->> 'permintaan_id')::uuid, v_waktu, v_po.id);
  IF v_isi_pkp THEN
    UPDATE supplier SET pkp = v_pkp_sup, diubah_pada = v_waktu, diubah_oleh = v_uid WHERE id = v_s.id AND pkp IS NULL
      RETURNING * INTO v_s2;
    IF FOUND THEN
      PERFORM _audit(ctx, p_toko, 'supplier', v_s.id::text, to_jsonb(v_s), to_jsonb(v_s2));
    ELSE
      SELECT * INTO v_s2 FROM supplier WHERE id = v_s.id;
      IF v_s2.pkp IS DISTINCT FROM v_pkp_sup THEN PERFORM _tolak('SUPPLIER_PKP_BERUBAH', jsonb_build_object('pkp', v_s2.pkp)); END IF;
    END IF;
  END IF;
  -- 14. lines and layers, in line order
  FOR i IN 1..jsonb_array_length(v_h -> 'baris') LOOP
    v_hb := v_h -> 'baris' -> (i - 1); v_r := v_info -> (i - 1);
    v_l := _buat_lapisan(ctx, (v_r ->> 'barang_id')::uuid, (v_hb ->> 'qty_dasar')::numeric, (v_hb ->> 'biaya_satuan')::bigint, 'pembelian');
    v_bp := gen_random_uuid();
    INSERT INTO baris_pembelian (id, toko_id, pembelian_id, no_baris, barang_id, satuan_jual_id, lapisan_stok_id, kode_barang, nama_barang,
        satuan, qty, isi, qty_dasar, harga_satuan, jumlah, harga_jual, dpp_nilai_lain, ppn, pembulatan, dasar_biaya, biaya_satuan,
        pembulatan_nilai, dibuat_pada, po_baris_id)
    VALUES (v_bp, p_toko, v_id, i, (v_r ->> 'barang_id')::uuid, (v_r ->> 'satuan_jual_id')::uuid, v_l, v_r ->> 'kode', v_r ->> 'nama',
        v_r ->> 'satuan', (v_hb ->> 'qty')::numeric, (v_hb ->> 'isi')::numeric, (v_hb ->> 'qty_dasar')::numeric,
        (v_hb ->> 'harga_satuan')::bigint, (v_hb ->> 'jumlah')::bigint, (v_hb ->> 'harga_jual')::bigint,
        (v_hb ->> 'dpp_nilai_lain')::bigint, (v_hb ->> 'ppn')::bigint, (v_hb ->> 'pembulatan')::bigint,
        (v_hb ->> 'dasar_biaya')::bigint, (v_hb ->> 'biaya_satuan')::bigint, (v_hb ->> 'pembulatan_nilai')::bigint, v_waktu,
        (p_n -> 'baris' -> (i - 1) ->> 'po_baris_id')::uuid);
    PERFORM _mutasi_masuk(ctx, v_l, 'pembelian', jsonb_build_object('baris_pembelian_id', v_bp));
  END LOOP;
  -- 15. settle sales below zero, per item ascending (4.3 lock order)
  FOR v_barang IN SELECT DISTINCT (e ->> 'barang_id')::uuid FROM jsonb_array_elements(v_info) e ORDER BY 1 LOOP
    v_r := _selesaikan_stok_minus(ctx, v_barang);
    IF jsonb_array_length(v_r) > 0 THEN
      SELECT sum((e ->> 'qty')::numeric), sum((e ->> 'nilai_hpp')::bigint) INTO v_q, v_hpp FROM jsonb_array_elements(v_r) e;
      v_selesai := v_selesai || jsonb_build_array(jsonb_build_object('barang_id', v_barang, 'qty', v_q::text, 'nilai_hpp', v_hpp));
    END IF;
  END LOOP;
  IF jsonb_array_length(v_selesai) > 0 THEN
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('STOK_MINUS_DISELESAIKAN', jsonb_build_object('barang', v_selesai)));
  END IF;
  -- 16. attachments written
  v_tagihan := jsonb_build_object('pembelian_id', v_id);
  IF jsonb_typeof(p_n -> 'faktur') = 'object' THEN
    v_fk := _catat_faktur(ctx, p_toko, v_id, NULL, (p_n -> 'faktur') || '{"jenis": "diterima"}');
  ELSIF jsonb_typeof(v_salin) = 'object' AND v_pkp_sup THEN
    v_fk := _catat_faktur(ctx, p_toko, v_id, NULL, jsonb_build_object('jenis', 'diterima', 'nomor_faktur', v_salin ->> 'nomor_faktur',
      'tanggal_faktur', v_salin ->> 'tanggal_faktur', 'dpp', (v_salin ->> 'dpp')::bigint, 'ppn', (v_salin ->> 'ppn')::bigint,
      'npwp_penjual', v_salin ->> 'npwp_penjual', 'salinan', true));   -- [rev 3.48] the NPWP goes with the copy
  END IF;
  IF v_fk IS NOT NULL THEN
    v_faktur := (v_fk ->> 'id')::uuid; v_peringatan := v_peringatan || (v_fk -> 'peringatan');
  END IF;
  v_bayar := _tulis_lampiran(ctx, p_toko, v_s.id, v_tagihan, p_n, v_sesi);
  -- 17. a cash purchase with nothing attached stays owed
  IF p_n ->> 'cara_bayar' = 'tunai' AND jsonb_array_length(p_n -> 'kas_tunai') = 0 AND jsonb_typeof(p_n -> 'bayar') IS DISTINCT FROM 'object' THEN
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('PEMBELIAN_TUNAI_BELUM_DIBAYAR', jsonb_build_object('pembelian_id', v_id)));
  END IF;
  -- 18. audit
  PERFORM _audit(ctx, p_toko, 'pembelian', v_id::text, NULL, jsonb_build_object('supplier_id', v_s.id, 'nomor_nota', p_n ->> 'nomor_nota',
    'total', (v_h ->> 'total')::bigint, 'ppn', (v_h ->> 'ppn')::bigint, 'dasar_biaya', (v_h ->> 'dasar_biaya')::bigint,
    'jumlah_baris', jsonb_array_length(v_h -> 'baris'), 'mengganti_pembelian_id', v_mengganti,
    'dokumen_lain_dikonfirmasi', (p_n ->> 'dokumen_lain_dikonfirmasi')::boolean,
    'persetujuan_id', CASE WHEN v_pakai THEN p_opsi -> 'persetujuan_id' END, 'po_id', v_po.id, 'po_cocok', v_cocok));
  -- 19. answer; [rev 3.50] with the PO's status after this receipt and whether the purchase matched it
  RETURN jsonb_build_object('pembelian', _pembelian_json(v_id), 'penyelesaian', v_selesai, 'faktur_masukan_id', v_faktur,
    'pembayaran_supplier_id', v_bayar -> 'pembayaran_supplier_id',
    'po', CASE WHEN v_po.id IS NOT NULL THEN jsonb_build_object('id', v_po.id, 'nomor', v_po.nomor, 'status', _status_po(v_po.id),
                                                                 'cocok', v_cocok) END,
    'peringatan', v_peringatan);
END $$;

-- simpan_pembelian (4.6).
CREATE OR REPLACE FUNCTION _aksi_simpan_pembelian(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_toko uuid := (ctx ->> 'toko_id')::uuid; v_peran text; v_n jsonb; v_opsi jsonb := '{}'; v_d jsonb;
BEGIN
  v_peran := _cek_pemanggil(ctx);                                       -- 1
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);                                               -- 2
  v_n := _baca_muatan_pembelian(m, '');
  IF v_peran IN ('kasir_senior', 'admin') THEN                         -- [rev 3.47] admin: decision 330
    PERFORM _cek_admin_bukan_laci(v_peran, m -> 'bayar' ->> 'tempat');
    IF (v_n ->> 'dokumen_lain_dikonfirmasi')::boolean THEN
      PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'dokumen_lain_dikonfirmasi', 'peran', v_peran));
    END IF;
    -- [rev 3.50] (decision 358) with po_id, whether an approval is needed is known only under the store lock (5a)
    IF v_n ->> 'persetujuan_id' IS NULL AND v_n ->> 'po_id' IS NULL THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'persetujuan_id'));
    END IF;
    v_opsi := jsonb_build_object('bukan_pemilik', true, 'persetujuan_id', v_n ->> 'persetujuan_id', 'muatan', m - 'versi' - 'persetujuan_id');
  END IF;
  PERFORM _kunci_toko(v_toko);                                          -- 3
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);         -- 4
  v_d := _simpan_satu_pembelian(ctx, v_toko, v_n, v_opsi);
  RETURN jsonb_build_object('data', v_d - 'peringatan', 'peringatan', v_d -> 'peringatan');
END $$;

-- catat_faktur_masukan (4.6): {versi, pembelian_id | pembagian_ongkir_id, jenis, nomor_faktur,
-- tanggal_faktur, dpp, ppn, npwp_penjual, alasan, faktur_masukan_id}. For 'dibatalkan' only the document, alasan and
-- faktur_masukan_id are read; on 'diterima' faktur_masukan_id is an unknown key and ignored (4.3).
-- [rev 3.48] (decision 336) A 'dibatalkan' that names its faktur (faktur_masukan_id, optional: older app versions send
-- none and cancel whatever stands) cancels only that one: a faktur row of this store and of this document, else
-- DOKUMEN_TIDAK_DITEMUKAN {kolom: 'faktur_masukan_id', faktur_masukan_id}; the document's standing 'diterima' row
-- (_faktur_berlaku), else FAKTUR_SUDAH_DIGANTI {faktur_masukan_id, faktur_berlaku_id} (cancelled, or cancelled and
-- received again, since the screen was loaded). Checked under the store lock, before _catat_faktur.
CREATE OR REPLACE FUNCTION _aksi_catat_faktur_masukan(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_peran text; v_dok jsonb; v_jenis text; v_f jsonb; v_t jsonb; v_r jsonb;
  v_id_f uuid; v_nama faktur_masukan; v_berlaku faktur_masukan;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);
  v_dok := _m_tagihan(m, 'dokumen');
  v_jenis := _m_pilihan(m, 'jenis', true, 'jenis', ARRAY['diterima', 'dibatalkan']);
  IF v_jenis = 'diterima' THEN v_f := _baca_faktur(m, '', true);
  ELSE v_f := '{}'; v_id_f := _m_uuid(m, 'faktur_masukan_id', false, 'faktur_masukan_id'); END IF;
  v_f := v_f || jsonb_build_object('jenis', v_jenis, 'alasan', _m_teks(m, 'alasan', false, 'alasan', 200));
  PERFORM _kunci_toko(v_toko);
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);
  v_t := _tagihan(v_toko, (v_dok ->> 'pembelian_id')::uuid, (v_dok ->> 'pembagian_ongkir_id')::uuid);
  IF v_t IS NULL THEN
    IF v_dok ->> 'pembelian_id' IS NOT NULL THEN PERFORM _tolak('PEMBELIAN_TIDAK_DITEMUKAN', v_dok);
    ELSE PERFORM _tolak('PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN', v_dok); END IF;
  END IF;
  IF (v_t ->> 'dibalik')::boolean THEN
    IF v_dok ->> 'pembelian_id' IS NOT NULL THEN PERFORM _tolak('PEMBELIAN_SUDAH_DIBALIK', v_dok);
    ELSE PERFORM _tolak('PEMBAGIAN_ONGKIR_SUDAH_DIBALIK', v_dok); END IF;
  END IF;
  IF v_id_f IS NOT NULL THEN
    SELECT * INTO v_nama FROM faktur_masukan f
     WHERE f.id = v_id_f AND f.toko_id = v_toko AND f.pembelian_id IS NOT DISTINCT FROM (v_dok ->> 'pembelian_id')::uuid
       AND f.pembagian_ongkir_id IS NOT DISTINCT FROM (v_dok ->> 'pembagian_ongkir_id')::uuid;
    IF NOT FOUND THEN
      PERFORM _tolak('DOKUMEN_TIDAK_DITEMUKAN', jsonb_build_object('kolom', 'faktur_masukan_id', 'faktur_masukan_id', v_id_f));
    END IF;
    v_berlaku := _faktur_berlaku((v_dok ->> 'pembelian_id')::uuid, (v_dok ->> 'pembagian_ongkir_id')::uuid);
    IF v_nama.jenis <> 'diterima' OR v_berlaku.id IS DISTINCT FROM v_nama.id THEN
      PERFORM _tolak('FAKTUR_SUDAH_DIGANTI', jsonb_build_object('faktur_masukan_id', v_nama.id, 'faktur_berlaku_id', v_berlaku.id));
    END IF;
  END IF;
  v_r := _catat_faktur(ctx, v_toko, (v_dok ->> 'pembelian_id')::uuid, (v_dok ->> 'pembagian_ongkir_id')::uuid, v_f);
  PERFORM _audit(ctx, v_toko, 'faktur_masukan', v_r ->> 'id', NULL, v_dok || (v_f - 'alasan') || jsonb_build_object('alasan', v_f -> 'alasan'));
  RETURN jsonb_build_object('data', jsonb_build_object('faktur_masukan', jsonb_build_object('id', v_r -> 'id', 'jenis', v_jenis,
      'dapat_dikreditkan', v_r -> 'dapat_dikreditkan',
      'kredit_efektif', _kredit_ppn_efektif((v_dok ->> 'pembelian_id')::uuid, (v_dok ->> 'pembagian_ongkir_id')::uuid))),
    'peringatan', v_r -> 'peringatan');
END $$;

-- The shared steps of koreksi_pembelian and batalkan_pembelian (4.6 "Reversal with approval"), under the
-- store lock. p_cocok binds the approval (rujukan_id, and pengganti for Koreksi). Returns {pembalikan_id,
-- dibayar, faktur (the standing faktur row that was cancelled, as jsonb, or null), penyelesaian}.
-- [Builder decision] 5a undoes each unreversed stok_minus row on L whole (the row rule of 2.3.36 wants
-- qty = -(the settled qty)), oldest open movement first, newest settlement first. 5b's pair carries the
-- moved movement's nota_id, baris_nota_id, hasil_opname_id, persetujuan_id and alasan on both rows, so the
-- 4.7 HPP (movements with a nota line) nets the +row against the moved one; retur_toqoo is not carried:
-- the 2.3.20 row rule allows it only on jenis 'penyesuaian' (spec rev 3.8 note, 4.6 step 5b).
CREATE OR REPLACE FUNCTION _balik_pembelian(ctx jsonb, p_lama uuid, p_alasan text, p_persetujuan uuid, p_jenis text,
    p_nilai_banding bigint, p_cocok jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_uid text := ctx ->> 'uid'; v_pid uuid := (ctx ->> 'permintaan_id')::uuid;
  v_b pembelian; v_ongkir uuid[]; v_id uuid := gen_random_uuid(); v_bp baris_pembelian; v_l lapisan_stok; v_e bigint;
  v_r record; v_m mutasi_stok; v_hpp bigint; v_nilai bigint; v_q numeric; v_f faktur_masukan; v_barang uuid;
  v_selesai jsonb := '[]'; v_x jsonb; v_hpp_t bigint; v_q_t numeric;
BEGIN
  -- 1
  SELECT * INTO v_b FROM pembelian WHERE id = p_lama AND toko_id = v_toko AND jenis = 'pembelian';
  IF NOT FOUND THEN PERFORM _tolak('PEMBELIAN_TIDAK_DITEMUKAN', jsonb_build_object('pembelian_id', p_lama)); END IF;
  IF EXISTS (SELECT 1 FROM pembelian r WHERE r.membalik_pembelian_id = v_b.id) THEN
    PERFORM _tolak('PEMBELIAN_SUDAH_DIBALIK', jsonb_build_object('pembelian_id', v_b.id));
  END IF;
  -- 2. an active freight split on any of its lines
  SELECT array_agg(DISTINCT o.id ORDER BY o.id) INTO v_ongkir
    FROM baris_pembagian_ongkir bo JOIN baris_pembelian bp ON bp.id = bo.baris_pembelian_id
    JOIN pembagian_ongkir o ON o.id = bo.pembagian_ongkir_id
   WHERE bp.pembelian_id = v_b.id AND NOT EXISTS (SELECT 1 FROM pembagian_ongkir r WHERE r.membalik_pembagian_id = o.id);
  IF v_ongkir IS NOT NULL THEN PERFORM _tolak('PEMBELIAN_ADA_ONGKIR', jsonb_build_object('pembagian_ongkir_id', to_jsonb(v_ongkir))); END IF;
  -- 3
  PERFORM _pakai_persetujuan(ctx, p_persetujuan, p_jenis, p_nilai_banding, p_cocok);
  -- 4. the pembalikan row
  INSERT INTO pembelian (id, toko_id, supplier_id, jenis, nomor_nota, nomor_nota_kunci, tanggal_nota, tanggal_terima, tanggal, waktu,
      cara_bayar, jatuh_tempo, harga_termasuk_ppn, supplier_pkp, pkp_pembeli, ppn_dapat_dikreditkan, pengaturan_pajak_id,
      harga_jual, dpp_nilai_lain, ppn, pembulatan_pajak, total, dasar_biaya, nilai_stok, pembulatan_nilai,
      membalik_pembelian_id, mengganti_pembelian_id, alasan, catatan, kunci_perangkat, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_toko, v_b.supplier_id, 'pembalikan', v_b.nomor_nota, v_b.nomor_nota_kunci, v_b.tanggal_nota, v_b.tanggal_terima,
      v_tanggal, v_waktu, v_b.cara_bayar, v_b.jatuh_tempo, v_b.harga_termasuk_ppn, v_b.supplier_pkp, v_b.pkp_pembeli,
      v_b.ppn_dapat_dikreditkan, v_b.pengaturan_pajak_id,
      -v_b.harga_jual, -v_b.dpp_nilai_lain, -v_b.ppn, -v_b.pembulatan_pajak, -v_b.total, -v_b.dasar_biaya, -v_b.nilai_stok,
      -v_b.pembulatan_nilai, v_b.id, NULL, p_alasan, NULL, md5((ctx ->> 'kunci') || ':pembalikan')::uuid, v_uid, v_pid, v_waktu);
  -- 5. per line, ascending barang_id then no_baris
  FOR v_bp IN SELECT * FROM baris_pembelian WHERE pembelian_id = v_b.id ORDER BY barang_id, no_baris LOOP
    SELECT * INTO v_l FROM lapisan_stok WHERE id = v_bp.lapisan_stok_id FOR UPDATE;
    v_e := _biaya_lapisan(v_l);
    -- 5a. undo L's settlements
    FOR v_r IN SELECT p.id, p.qty, m.biaya_satuan, m.id AS mutasi_id, m.toko_id
                 FROM penyelesaian_stok p JOIN mutasi_stok m ON m.id = p.mutasi_stok_id
                WHERE p.lapisan_stok_id = v_l.id AND p.jenis = 'stok_minus'
                  AND NOT EXISTS (SELECT 1 FROM penyelesaian_stok x WHERE x.membalik_penyelesaian_id = p.id)
                ORDER BY m.waktu, m.id, p.dibuat_pada DESC, p.id DESC LOOP
      UPDATE lapisan_stok SET qty_sisa = qty_sisa + v_r.qty WHERE id = v_l.id;
      v_hpp := -bagi_bulat(v_r.qty * 1000 * (v_e - v_r.biaya_satuan), 1000);
      INSERT INTO penyelesaian_stok (id, toko_id, barang_id, jenis, mutasi_stok_id, lapisan_stok_id, qty,
          biaya_sementara, biaya_sebenarnya, nilai_hpp, nilai_stok, membalik_penyelesaian_id, baris_pembagian_ongkir_id,
          ongkir_satuan, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
      VALUES (gen_random_uuid(), v_r.toko_id, v_l.barang_id, 'balik_stok_minus', v_r.mutasi_id, v_l.id, -v_r.qty,
          v_r.biaya_satuan, v_e, v_hpp, -v_hpp, v_r.id, NULL, NULL, v_tanggal, v_waktu, v_uid, v_pid, v_waktu);
    END LOOP;
    -- 5b. move direct consumption off L: a +row on L and a new open -row carrying m's references
    FOR v_m IN SELECT * FROM mutasi_stok m WHERE m.lapisan_stok_id = v_l.id AND m.qty < 0
                  AND NOT EXISTS (SELECT 1 FROM mutasi_stok r WHERE r.membalik_mutasi_id = m.id)
                ORDER BY m.waktu, m.id LOOP
      v_q := -v_m.qty;
      v_nilai := bagi_bulat(v_q * 1000 * v_e, 1000);
      INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
          biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, baris_pembelian_id,
          batch_saldo_awal_id, hasil_opname_id, membalik_mutasi_id, persetujuan_id, alasan, retur_toqoo,
          dibuat_oleh, permintaan_aksi_id, dibuat_pada)
      VALUES (gen_random_uuid(), v_m.toko_id, v_m.barang_id, v_l.id, v_tanggal, v_waktu, 'pindah_lapisan', v_q,
          v_e, v_nilai, false, false, v_m.nota_id, v_m.baris_nota_id, v_bp.id,
          NULL, v_m.hasil_opname_id, v_m.id, v_m.persetujuan_id, v_m.alasan, false, v_uid, v_pid, v_waktu);
      UPDATE lapisan_stok SET qty_sisa = qty_sisa + v_q WHERE id = v_l.id;
      INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
          biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, baris_pembelian_id,
          batch_saldo_awal_id, hasil_opname_id, membalik_mutasi_id, persetujuan_id, alasan, retur_toqoo,
          dibuat_oleh, permintaan_aksi_id, dibuat_pada)
      VALUES (gen_random_uuid(), v_m.toko_id, v_m.barang_id, NULL, v_tanggal, v_waktu, 'pindah_lapisan', -v_q,
          v_e, -v_nilai, true, true, v_m.nota_id, v_m.baris_nota_id, v_bp.id,
          NULL, v_m.hasil_opname_id, NULL, v_m.persetujuan_id, v_m.alasan, false, v_uid, v_pid, v_waktu);
    END LOOP;
    -- 5c. empty L
    SELECT * INTO v_l FROM lapisan_stok WHERE id = v_l.id;
    IF v_l.qty_sisa <> v_l.qty_masuk THEN
      PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'balik_pembelian', 'lapisan_stok_id', v_l.id));
    END IF;
    INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
        biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, baris_pembelian_id,
        batch_saldo_awal_id, hasil_opname_id, membalik_mutasi_id, persetujuan_id, alasan, retur_toqoo,
        dibuat_oleh, permintaan_aksi_id, dibuat_pada)
    VALUES (gen_random_uuid(), v_l.toko_id, v_l.barang_id, v_l.id, v_tanggal, v_waktu, 'balik_pembelian', -v_l.qty_masuk,
        v_e, -bagi_bulat(v_l.qty_masuk * 1000 * v_e, 1000), false, false, NULL, NULL, v_bp.id,
        NULL, NULL, NULL, NULL, p_alasan, false, v_uid, v_pid, v_waktu);
    UPDATE lapisan_stok SET qty_sisa = 0 WHERE id = v_l.id;
  END LOOP;
  -- 5d. the reopened and moved quantities are covered by the item's other layers
  FOR v_barang IN SELECT DISTINCT barang_id FROM baris_pembelian WHERE pembelian_id = v_b.id ORDER BY 1 LOOP
    v_x := _selesaikan_stok_minus(ctx, v_barang);
    IF jsonb_array_length(v_x) > 0 THEN
      SELECT sum((e ->> 'qty')::numeric), sum((e ->> 'nilai_hpp')::bigint) INTO v_q_t, v_hpp_t FROM jsonb_array_elements(v_x) e;
      v_selesai := v_selesai || jsonb_build_array(jsonb_build_object('barang_id', v_barang, 'qty', v_q_t::text, 'nilai_hpp', v_hpp_t));
    END IF;
  END LOOP;
  -- 6. the standing faktur is cancelled
  v_f := _faktur_berlaku(v_b.id, NULL);
  IF v_f.id IS NOT NULL THEN
    PERFORM _catat_faktur(ctx, v_toko, v_b.id, NULL, jsonb_build_object('jenis', 'dibatalkan', 'alasan', 'pembelian dibalik'));
  END IF;
  -- 6a. [rev 3.12] its active PPN decision is undone (a Koreksi's replacement starts with none)
  PERFORM _balik_keputusan_ppn(ctx, v_toko, v_b.id, NULL, 'pembelian dibalik');
  -- 8
  PERFORM _audit(ctx, v_toko, 'pembelian', v_id::text, NULL, jsonb_build_object('jenis', 'pembalikan', 'membalik_pembelian_id', v_b.id,
    'total', -v_b.total, 'alasan', p_alasan, 'persetujuan_id', p_persetujuan));
  RETURN jsonb_build_object('pembalikan_id', v_id,
    'dibayar', coalesce((SELECT sum(a.jumlah) FROM alokasi_utang_supplier a WHERE a.pembelian_id = v_b.id), 0)::bigint,
    'faktur', CASE WHEN v_f.id IS NOT NULL THEN to_jsonb(v_f) END, 'penyelesaian', v_selesai);
END $$;

-- batalkan_pembelian (4.6): {versi, pembelian_id, alasan, persetujuan_id}.
-- [rev 3.56] The drawer cash that paid the cancelled bill is freed: one negative kas_tunai allocation per cash-out,
-- together never more than the credit the bill still has (part of it may have been taken back by a tarik). The cash can
-- then be attached to the purchase entered again, also under another supplier. Freed are, in this order:
--   1. the cash attached to the bill itself (sumber 'kas_tunai'), oldest attachment first;
--   2. when the bill is a Koreksi replacement, the cash attached to the bills it replaced (mengganti_pembelian_id, back to
--      the first), nearest bill first, oldest attachment first: koreksi_pembelian frees nothing, it carries the payments
--      forward with 'pindahan' rows and the cash row stays on the old bill. At most what each Koreksi on the way
--      carried. The money first goes back to the bill that holds the cash row (two 'pindahan' rows, dari = the
--      cancelled bill), so that bill's own balance does not change.
-- Supplier payments, and credit moved here by bayar_supplier, stay a credit: kredit_supplier and LEBIH_BAYAR_SUPPLIER
-- give the credit that is left. What a Koreksi to a lower total left as credit on the old bill is not freed here.
CREATE OR REPLACE FUNCTION _aksi_batalkan_pembelian(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_id uuid; v_alasan text; v_pid uuid; v_total bigint; v_r jsonb; v_peringatan jsonb := '[]';
  v_sup uuid; v_kredit bigint; v_k record; v_j bigint; v_ida uuid;
  v_kas_di uuid; v_batas bigint; v_lama uuid; v_dibawa bigint; v_p record;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'pembelian_id', true, 'pembelian_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  v_pid := _m_uuid(m, 'persetujuan_id', true, 'persetujuan_id');
  PERFORM _kunci_toko(v_toko);
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);
  SELECT total, supplier_id INTO v_total, v_sup FROM pembelian WHERE id = v_id AND toko_id = v_toko AND jenis = 'pembelian';
  v_r := _balik_pembelian(ctx, v_id, v_alasan, v_pid, 'batalkan_pembelian', coalesce(v_total, 0),
    jsonb_build_object('rujukan_id', v_id));
  -- [rev 3.56] free the drawer cash of this bill, then that of the bills it replaced, up to its credit
  v_kredit := (v_r ->> 'dibayar')::bigint;
  v_batas := v_kredit;                      -- what can still be freed at v_kas_di: the credit left, and what was carried from it
  v_kas_di := v_id;                         -- the bill whose kas_tunai rows are read
  LOOP
    FOR v_k IN SELECT a.mutasi_uang_id, sum(a.jumlah)::bigint AS jumlah FROM alokasi_utang_supplier a
                WHERE a.pembelian_id = v_kas_di AND a.sumber = 'kas_tunai'
                GROUP BY a.mutasi_uang_id HAVING sum(a.jumlah) > 0 ORDER BY min(a.dibuat_pada), a.mutasi_uang_id LOOP
      v_j := least(v_k.jumlah, v_batas);
      EXIT WHEN v_j <= 0;
      IF v_kas_di <> v_id THEN              -- the money goes back to the bill that holds the cash row
        FOR v_p IN SELECT * FROM (VALUES (1, v_id, -v_j), (2, v_kas_di, v_j)) x(urut, pembelian_id, jumlah) ORDER BY urut LOOP
          v_ida := _alokasi_supplier(ctx, v_toko, v_sup, jsonb_build_object('pembelian_id', v_p.pembelian_id), v_p.jumlah, 'pindahan', NULL, NULL,
            jsonb_build_object('pembelian_id', v_id));
          PERFORM _audit(ctx, v_toko, 'alokasi_utang_supplier', v_ida::text, NULL, jsonb_build_object('pembelian_id', v_p.pembelian_id,
            'pembagian_ongkir_id', NULL, 'dari_pembelian_id', v_id, 'jumlah', v_p.jumlah, 'sumber', 'pindahan'));
        END LOOP;
      END IF;
      v_ida := _alokasi_supplier(ctx, v_toko, v_sup, jsonb_build_object('pembelian_id', v_kas_di), -v_j, 'kas_tunai', NULL, v_k.mutasi_uang_id, NULL);
      PERFORM _audit(ctx, v_toko, 'alokasi_utang_supplier', v_ida::text, NULL, jsonb_build_object('pembelian_id', v_kas_di,
        'pembagian_ongkir_id', NULL, 'mutasi_uang_id', v_k.mutasi_uang_id, 'jumlah', -v_j, 'sumber', 'kas_tunai'));
      v_kredit := v_kredit - v_j;
      v_batas := v_batas - v_j;
    END LOOP;
    EXIT WHEN v_batas <= 0;
    -- one Koreksi back: the bill v_kas_di replaced, and what that Koreksi itself carried from it (the rows of the request
    -- that made v_kas_di; credit moved later by bayar_supplier does not count)
    SELECT b.mengganti_pembelian_id, (SELECT coalesce(sum(a.jumlah), 0) FROM alokasi_utang_supplier a
             WHERE a.pembelian_id = b.id AND a.sumber = 'pindahan' AND a.jumlah > 0
               AND a.dari_pembelian_id = b.mengganti_pembelian_id AND a.permintaan_aksi_id = b.permintaan_aksi_id)::bigint
      INTO v_lama, v_dibawa FROM pembelian b WHERE b.id = v_kas_di;
    EXIT WHEN v_lama IS NULL;
    v_batas := least(v_batas, v_dibawa);
    v_kas_di := v_lama;
  END LOOP;
  IF v_kredit > 0 THEN
    v_peringatan := jsonb_build_array(_peringatan('LEBIH_BAYAR_SUPPLIER', jsonb_build_object('jumlah', v_kredit)));
  END IF;
  IF jsonb_array_length(v_r -> 'penyelesaian') > 0 THEN
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('STOK_MINUS_DISELESAIKAN', jsonb_build_object('barang', v_r -> 'penyelesaian')));
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('pembelian', jsonb_build_object('id', v_id, 'status', 'dibalik'),
      'pembalikan_id', v_r -> 'pembalikan_id', 'kredit_supplier', v_kredit, 'penyelesaian', v_r -> 'penyelesaian'),
    'peringatan', v_peringatan);
END $$;

-- koreksi_pembelian (4.6): {versi, pembelian_id, alasan, persetujuan_id, pengganti: <simpan_pembelian payload
-- without versi and bayar>}. [Builder decisions] The payments carried are least(P, the replacement's
-- remaining amount after its own attachments), so a replacement never shows a credit it did not get;
-- the replacement's PEMBELIAN_TUNAI_BELUM_DIBAYAR warning is dropped when the carried payments settle it.
-- [rev 3.50] (decision 362) Step 2a: the replacement keeps the PO link of the purchase it replaces (see there; [rev 3.50]
-- decision 371, replacing decisions 367 and 370: step 4a, no line of the PO may end with a smaller received quantity).
CREATE OR REPLACE FUNCTION _aksi_koreksi_pembelian(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_id uuid; v_alasan text; v_pid uuid; v_n jsonb; v_lama pembelian; v_r jsonb; v_d jsonb;
  v_baru uuid; v_p bigint; v_b bigint; v_peringatan jsonb; v_x record; v_buka jsonb;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                             -- 1
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'pembelian_id', true, 'pembelian_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  v_pid := _m_uuid(m, 'persetujuan_id', true, 'persetujuan_id');
  IF _m_jenis(m -> 'pengganti', 'bayar') IS NOT NULL OR _m_jenis(m -> 'pengganti', 'versi') IS NOT NULL THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pengganti'));
  END IF;
  v_n := _baca_muatan_pembelian(m -> 'pengganti', 'pengganti.');
  PERFORM _kunci_toko(v_toko);
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);
  SELECT * INTO v_lama FROM pembelian WHERE id = v_id AND toko_id = v_toko AND jenis = 'pembelian';
  IF NOT FOUND THEN PERFORM _tolak('PEMBELIAN_TIDAK_DITEMUKAN', jsonb_build_object('pembelian_id', v_id)); END IF;
  IF (v_n ->> 'supplier_id')::uuid <> v_lama.supplier_id THEN                -- 2
    PERFORM _tolak('KOREKSI_SUPPLIER_BEDA', jsonb_build_object('supplier_id', v_lama.supplier_id));
  END IF;
  -- 2a. [rev 3.50] (decision 362) the replacement keeps the old purchase's PO link: the same po_id (none when it had
  -- none). Otherwise the reversal would give the quantity back to the PO while the goods stay in stock, and the same goods
  -- could be received again on the PO without an approval. [rev 3.50] (decision 371, replacing decisions 367 and 370)
  -- the received base quantity of each line of the PO now, before the reversal (_diterima_po_baris, not clamped to the
  -- ordered quantity); checked against the same after the replacement (4a).
  IF (v_n ->> 'po_id')::uuid IS DISTINCT FROM v_lama.po_id THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pengganti.po_id'));
  END IF;
  IF v_lama.po_id IS NOT NULL THEN
    SELECT coalesce(jsonb_object_agg(o.id, d.qty_dasar_diterima), '{}') INTO v_buka
      FROM baris_pesanan_pembelian o CROSS JOIN LATERAL _diterima_po_baris(o.id) d WHERE o.po_id = v_lama.po_id;
  END IF;
  v_r := _balik_pembelian(ctx, v_id, v_alasan, v_pid, 'koreksi_pembelian',   -- 3
    greatest(v_lama.total, (v_n ->> 'total_tampil')::bigint), jsonb_build_object('rujukan_id', v_id, 'pengganti', m -> 'pengganti'));
  v_d := _simpan_satu_pembelian(ctx, v_toko, v_n, jsonb_build_object('mengganti_pembelian_id', v_id,   -- 4
    'faktur_salin', v_r -> 'faktur'));
  v_baru := (v_d -> 'pembelian' ->> 'id')::uuid;
  -- 4a. [rev 3.50] (decision 371, replacing decisions 367 and 370) the strict after-state rule: a Koreksi never makes the
  -- received base quantity of any line of the PO smaller than it was before the Koreksi (received after >= received
  -- before, per PO line, not clamped to the ordered quantity: a clamp on an over-received line hid a decrease that a later
  -- cancellation of another purchase turned into open quantity while the goods stayed in stock). Else MUATAN_TIDAK_VALID
  -- {kolom: 'pengganti.po_baris_id', po_baris_id: the first PO line (PO line order) whose received quantity fell,
  -- diterima_sebelum, diterima_sesudah}; the refusal rolls the whole Koreksi back. To lower what a purchase received on a
  -- PO, the owner cancels it (batalkan_pembelian) and enters it again. Another purchase's receipts of the PO are the same
  -- before and after, so only this purchase's own effect can lower a received quantity.
  IF v_lama.po_id IS NOT NULL THEN
    SELECT o.id AS po_baris_id, coalesce((v_buka ->> o.id::text)::numeric, 0) AS sebelum,
           d.qty_dasar_diterima AS sesudah INTO v_x
      FROM baris_pesanan_pembelian o CROSS JOIN LATERAL _diterima_po_baris(o.id) d
     WHERE o.po_id = v_lama.po_id
       AND d.qty_dasar_diterima < coalesce((v_buka ->> o.id::text)::numeric, 0)
     ORDER BY o.urutan LIMIT 1;
    IF FOUND THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pengganti.po_baris_id', 'po_baris_id', v_x.po_baris_id,
        'diterima_sebelum', trim_scale(v_x.sebelum)::text, 'diterima_sesudah', trim_scale(v_x.sesudah)::text));
    END IF;
  END IF;
  -- 5. carry the payments
  v_p := (v_r ->> 'dibayar')::bigint;
  v_b := greatest(least(v_p, _sisa_utang(v_baru, NULL)), 0);
  IF v_b > 0 THEN
    PERFORM _alokasi_supplier(ctx, v_toko, v_lama.supplier_id, jsonb_build_object('pembelian_id', v_baru), v_b, 'pindahan', NULL, NULL,
      jsonb_build_object('pembelian_id', v_id));
    PERFORM _alokasi_supplier(ctx, v_toko, v_lama.supplier_id, jsonb_build_object('pembelian_id', v_id), -v_b, 'pindahan', NULL, NULL,
      jsonb_build_object('pembelian_id', v_id));
  END IF;
  v_peringatan := v_d -> 'peringatan';
  IF _sisa_utang(v_baru, NULL) = 0 THEN
    v_peringatan := coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(v_peringatan) e WHERE e ->> 'kode' <> 'PEMBELIAN_TUNAI_BELUM_DIBAYAR'), '[]');
  END IF;
  IF v_p > v_b THEN                                                          -- 6
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('LEBIH_BAYAR_SUPPLIER', jsonb_build_object('jumlah', v_p - v_b)));
  END IF;
  IF jsonb_array_length(v_r -> 'penyelesaian') > 0 THEN
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('STOK_MINUS_DISELESAIKAN', jsonb_build_object('barang', v_r -> 'penyelesaian')));
  END IF;
  v_d := (v_d - 'peringatan') || jsonb_build_object('pembelian', _pembelian_json(v_baru));
  RETURN jsonb_build_object('data', jsonb_build_object('pembelian_lama', jsonb_build_object('id', v_id, 'status', 'dibalik'),
      'pembalikan_id', v_r -> 'pembalikan_id', 'pembelian_baru', v_d, 'pindahan', v_b, 'kredit_supplier', v_p - v_b),
    'peringatan', v_peringatan);
END $$;

-- Ongkir ------------------------------------------------------------------------------------------------

-- simpan_pembagian_ongkir (4.6): {versi, supplier_id, nomor_tagihan, tanggal_tagihan, jumlah, ppn_tertera,
-- metode, baris_pembelian_id: [...] | pembelian_id: [...], cara_bayar, jatuh_tempo, kas_tunai, bayar, catatan,
-- dokumen_lain_dikonfirmasi, persetujuan_id}.
-- [Builder decisions] A line whose share is 0 per base unit (ongkir_satuan 0) gets the ONGKIR_NOL warning
-- and no ongkir_susulan row: the 2.3.36 row rule wants ongkir_satuan > 0, and a 0 row would move no value
-- (spec rev 3.8 note, 4.6 step 8). A purchase or line of another store is ONGKIR_TOKO_LAIN, one that does not
-- exist PEMBELIAN_TIDAK_DITEMUKAN. Lines named twice (or a purchase twice) are MUATAN_TIDAK_VALID.
CREATE OR REPLACE FUNCTION _aksi_simpan_pembagian_ongkir(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_uid text := ctx ->> 'uid'; v_pid uuid := (ctx ->> 'permintaan_id')::uuid;
  v_peran text; v_sup uuid; v_nomor text; v_tgl date; v_jumlah bigint; v_ppn bigint; v_metode text; v_cara text; v_jt date;
  v_catatan text; v_konfirmasi boolean; v_setuju uuid; v_lamp jsonb; v_ids uuid[] := '{}'; v_pb uuid[]; v_e jsonb; v_x record;
  v_s supplier; v_pp pengaturan_pajak; v_dikreditkan boolean; v_dibagi bigint; v_bobot numeric[] := '{}'; v_bagian bigint[];
  v_baris jsonb := '[]'; v_kosong text[] := '{}'; v_id uuid := gen_random_uuid(); v_sesi uuid; v_f bigint; v_pn bigint;
  v_tot_pn bigint := 0; v_l lapisan_stok; v_s_qty numeric; v_peringatan jsonb := '[]'; v_bayar jsonb; v_out jsonb := '[]';
  v_bo uuid; i int;
BEGIN
  v_peran := _cek_pemanggil(ctx);                                                          -- 1
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);
  v_sup := _m_uuid(m, 'supplier_id', true, 'supplier_id');
  v_nomor := _m_teks(m, 'nomor_tagihan', true, 'nomor_tagihan', 60);
  v_tgl := _m_tanggal(m, 'tanggal_tagihan', true, 'tanggal_tagihan');
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 1, 9000000000000);
  v_ppn := coalesce(_m_uang(m, 'ppn_tertera', false, 'ppn_tertera', 0, v_jumlah), 0);
  v_metode := coalesce(_m_pilihan(m, 'metode', false, 'metode', ARRAY['volume', 'nilai', 'qty']), 'volume');
  v_cara := _m_pilihan(m, 'cara_bayar', true, 'cara_bayar', ARRAY['tunai', 'tempo']);
  v_jt := _m_tanggal(m, 'jatuh_tempo', false, 'jatuh_tempo');
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  v_konfirmasi := _m_bool(m, 'dokumen_lain_dikonfirmasi', 'dokumen_lain_dikonfirmasi', false);
  v_setuju := _m_uuid(m, 'persetujuan_id', false, 'persetujuan_id');
  IF (_m_jenis(m, 'baris_pembelian_id') IS NULL) = (_m_jenis(m, 'pembelian_id') IS NULL) THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris_pembelian_id'));
  END IF;
  FOR v_e IN SELECT e FROM jsonb_array_elements(CASE WHEN _m_jenis(m, 'baris_pembelian_id') = 'array' THEN m -> 'baris_pembelian_id'
                                                     WHEN _m_jenis(m, 'pembelian_id') = 'array' THEN m -> 'pembelian_id'
                                                     ELSE '[null]'::jsonb END) e LOOP
    IF jsonb_typeof(v_e) IS DISTINCT FROM 'string' OR (v_e #>> '{}') !~* '^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$' THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', CASE WHEN m ? 'baris_pembelian_id' THEN 'baris_pembelian_id' ELSE 'pembelian_id' END));
    END IF;
    IF (v_e #>> '{}')::uuid = ANY (v_ids) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', CASE WHEN m ? 'baris_pembelian_id' THEN 'baris_pembelian_id' ELSE 'pembelian_id' END));
    END IF;
    v_ids := v_ids || (v_e #>> '{}')::uuid;
  END LOOP;
  IF cardinality(v_ids) NOT BETWEEN 1 AND 300 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris_pembelian_id')); END IF;
  v_lamp := _baca_lampiran(m, '');
  IF v_peran IN ('kasir_senior', 'admin') THEN                         -- [rev 3.47] admin: decision 330
    PERFORM _cek_admin_bukan_laci(v_peran, m -> 'bayar' ->> 'tempat');
    IF v_konfirmasi THEN PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'dokumen_lain_dikonfirmasi', 'peran', v_peran)); END IF;
    IF v_setuju IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'persetujuan_id')); END IF;
  END IF;
  PERFORM _kunci_toko(v_toko);                                                             -- 2
  PERFORM _cek_masa_terbuka(v_toko, v_tanggal);
  IF NOT EXISTS (SELECT 1 FROM batch_saldo_awal WHERE toko_id = v_toko AND jenis = 'stok') THEN
    PERFORM _tolak('STOK_AWAL_BELUM_DIMUAT', jsonb_build_object('toko_id', v_toko));
  END IF;
  -- 3. supplier, duplicates, date
  SELECT * INTO v_s FROM supplier WHERE id = v_sup;
  IF NOT FOUND THEN PERFORM _tolak('SUPPLIER_TIDAK_DITEMUKAN', jsonb_build_object('supplier_id', v_sup)); END IF;
  IF NOT v_s.aktif THEN PERFORM _tolak('SUPPLIER_NONAKTIF', jsonb_build_object('supplier_id', v_sup)); END IF;
  IF NOT v_s.ekspedisi THEN PERFORM _tolak('SUPPLIER_BUKAN_EKSPEDISI', jsonb_build_object('supplier_id', v_sup)); END IF;
  PERFORM _kunci_dokumen_supplier(v_sup, 'ongkir', lower(v_nomor));                       -- [rev 3.8] decision 223
  SELECT o.id, o.tanggal INTO v_x FROM pembagian_ongkir o
   WHERE o.toko_id = v_toko AND o.supplier_id = v_sup AND o.jenis = 'ongkir' AND lower(btrim(o.nomor_tagihan)) = lower(v_nomor)
     AND NOT EXISTS (SELECT 1 FROM pembagian_ongkir r WHERE r.membalik_pembagian_id = o.id) LIMIT 1;
  IF FOUND THEN PERFORM _tolak('TAGIHAN_ONGKIR_GANDA', jsonb_build_object('pembagian_ongkir_id', v_x.id, 'tanggal', v_x.tanggal)); END IF;
  SELECT t.kode, o.tanggal INTO v_x FROM pembagian_ongkir o JOIN toko t ON t.id = o.toko_id
   WHERE o.toko_id <> v_toko AND o.supplier_id = v_sup AND o.jenis = 'ongkir' AND lower(btrim(o.nomor_tagihan)) = lower(v_nomor)
     AND NOT EXISTS (SELECT 1 FROM pembagian_ongkir r WHERE r.membalik_pembagian_id = o.id) LIMIT 1;
  IF FOUND THEN
    IF NOT v_konfirmasi THEN PERFORM _tolak('DOKUMEN_ADA_DI_TOKO_LAIN', jsonb_build_object('toko_kode', v_x.kode, 'tanggal', v_x.tanggal)); END IF;
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('DOKUMEN_ADA_DI_TOKO_LAIN',
      jsonb_build_object('toko_kode', v_x.kode, 'tanggal', v_x.tanggal, 'dikonfirmasi', true)));
  END IF;
  IF v_tgl > v_tanggal THEN PERFORM _tolak('TANGGAL_DOKUMEN_TIDAK_VALID', jsonb_build_object('kolom', 'tanggal_tagihan')); END IF;
  -- 4. lines
  IF m ? 'pembelian_id' AND _m_jenis(m, 'pembelian_id') = 'array' THEN
    FOREACH v_bo IN ARRAY v_ids LOOP
      SELECT b.toko_id INTO v_x FROM pembelian b WHERE b.id = v_bo AND b.jenis = 'pembelian';
      IF NOT FOUND THEN PERFORM _tolak('PEMBELIAN_TIDAK_DITEMUKAN', jsonb_build_object('pembelian_id', v_bo)); END IF;
      IF v_x.toko_id <> v_toko THEN PERFORM _tolak('ONGKIR_TOKO_LAIN', jsonb_build_object('pembelian_id', v_bo)); END IF;
    END LOOP;
    SELECT coalesce(array_agg(bp.id ORDER BY bp.pembelian_id, bp.no_baris), '{}') INTO v_pb
      FROM baris_pembelian bp WHERE bp.pembelian_id = ANY (v_ids);
    IF cardinality(v_pb) > 300 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pembelian_id')); END IF;
  ELSE
    v_pb := v_ids;
  END IF;
  FOREACH v_bo IN ARRAY v_pb LOOP
    SELECT bp.id, bp.toko_id, bp.pembelian_id, bp.barang_id, bp.lapisan_stok_id, bp.qty_dasar, bp.dasar_biaya, bp.biaya_satuan,
           b.kode, b.volume_m3
      INTO v_x FROM baris_pembelian bp JOIN barang b ON b.id = bp.barang_id WHERE bp.id = v_bo;
    IF NOT FOUND THEN PERFORM _tolak('PEMBELIAN_TIDAK_DITEMUKAN', jsonb_build_object('baris_pembelian_id', v_bo)); END IF;
    IF v_x.toko_id <> v_toko THEN PERFORM _tolak('ONGKIR_TOKO_LAIN', jsonb_build_object('baris_pembelian_id', v_bo)); END IF;
    IF EXISTS (SELECT 1 FROM pembelian r WHERE r.membalik_pembelian_id = v_x.pembelian_id) THEN
      PERFORM _tolak('PEMBELIAN_SUDAH_DIBALIK', jsonb_build_object('pembelian_id', v_x.pembelian_id, 'baris_pembelian_id', v_bo));
    END IF;
    IF v_metode = 'volume' AND v_x.volume_m3 IS NULL THEN
      IF NOT (v_x.kode = ANY (v_kosong)) THEN v_kosong := v_kosong || v_x.kode; END IF;
    END IF;
    v_bobot := v_bobot || (CASE v_metode WHEN 'volume' THEN v_x.qty_dasar * coalesce(v_x.volume_m3, 0)
                                         WHEN 'nilai' THEN v_x.dasar_biaya::numeric ELSE v_x.qty_dasar END);
    v_baris := v_baris || jsonb_build_array(jsonb_build_object('baris_pembelian_id', v_x.id, 'barang_id', v_x.barang_id,
      'lapisan_stok_id', v_x.lapisan_stok_id, 'qty_dasar', v_x.qty_dasar, 'biaya_satuan', v_x.biaya_satuan));
  END LOOP;
  IF cardinality(v_kosong) > 0 THEN PERFORM _tolak('VOLUME_BARANG_KOSONG', jsonb_build_object('kode', to_jsonb(v_kosong))); END IF;
  -- 5. PPN on the freight
  v_pp := _pengaturan_pajak_berlaku(v_toko, v_tgl);
  v_dikreditkan := coalesce(v_s.pkp, false) AND coalesce(v_pp.pkp, false) AND coalesce(v_pp.ppn_ongkir_dikreditkan, false);
  v_dibagi := v_jumlah - CASE WHEN v_dikreditkan THEN v_ppn ELSE 0 END;
  -- 6. weights and shares (3.7). [rev 3.8] (decision 222) Weights that are all 0 (metode 'nilai' over lines bought at
  -- harga_satuan 0, or volumes of 0) have nothing to split by: a readable refusal before bagi_proporsional.
  IF (SELECT coalesce(sum(x), 0) FROM unnest(v_bobot) x) = 0 THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'metode', 'metode', v_metode, 'sebab', 'bobot_nol'));
  END IF;
  v_bagian := bagi_proporsional(v_dibagi, v_bobot);
  FOR i IN 1..jsonb_array_length(v_baris) LOOP
    v_e := v_baris -> (i - 1);
    v_f := bagi_bulat(v_bagian[i]::numeric * 1000, (v_e ->> 'qty_dasar')::numeric * 1000);
    v_pn := v_bagian[i] - bagi_bulat((v_e ->> 'qty_dasar')::numeric * 1000 * v_f, 1000);
    v_tot_pn := v_tot_pn + v_pn;
    v_baris := jsonb_set(v_baris, ARRAY[(i - 1)::text], v_e || jsonb_build_object('bobot', v_bobot[i], 'bagian', v_bagian[i],
      'ongkir_satuan', v_f, 'pembulatan_nilai', v_pn));
    IF v_f = 0 THEN
      v_peringatan := v_peringatan || jsonb_build_array(_peringatan('ONGKIR_NOL', jsonb_build_object('baris_pembelian_id', v_e -> 'baris_pembelian_id')));
    END IF;
  END LOOP;
  -- senior and admin: the owner approved exactly this payload, for at least this amount
  IF v_peran IN ('kasir_senior', 'admin') THEN
    PERFORM _pakai_persetujuan(ctx, v_setuju, 'pembagian_ongkir', v_jumlah, jsonb_build_object('muatan', m - 'versi' - 'persetujuan_id'));
  END IF;
  -- 7. due date
  IF v_cara = 'tunai' THEN
    v_jt := v_tgl;
  ELSE
    v_jt := coalesce(v_jt, v_tgl + coalesce(
      (SELECT st.tempo_hari FROM syarat_supplier_toko st WHERE st.supplier_id = v_sup AND st.toko_id = v_toko), v_s.tempo_hari));
    IF v_jt < v_tgl THEN PERFORM _tolak('TANGGAL_DOKUMEN_TIDAK_VALID', jsonb_build_object('kolom', 'jatuh_tempo')); END IF;
  END IF;
  v_sesi := _cek_lampiran(ctx, v_toko, v_jumlah, v_lamp);
  -- 8. header, lines, then per layer (ascending barang_id) the freight added to its cost. [rev 3.8] (decision 219)
  -- The layer's whole share bb(qty_masuk·f) is posted once and split: nilai_stok = bb(qty_sisa·f), nilai_hpp = the
  -- rest, so the two parts always add up to it, also for a fractional quantity (2.1 rule 7). The reversal
  -- (batalkan_pembagian_ongkir) takes the same whole share off, split at the quantities of its own moment.
  INSERT INTO pembagian_ongkir (id, toko_id, supplier_id, jenis, nomor_tagihan, tanggal_tagihan, tanggal, waktu, jumlah, ppn_tertera,
      ppn_dikreditkan, nilai_dibagi, pembulatan_nilai, metode, cara_bayar, jatuh_tempo, membalik_pembagian_id, alasan, catatan,
      kunci_perangkat, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_toko, v_sup, 'ongkir', v_nomor, v_tgl, v_tanggal, v_waktu, v_jumlah, v_ppn,
      v_dikreditkan, v_dibagi, v_tot_pn, v_metode, v_cara, v_jt, NULL, NULL, v_catatan,
      (ctx ->> 'kunci')::uuid, v_uid, v_pid, v_waktu);
  FOR i IN 1..jsonb_array_length(v_baris) LOOP
    v_e := v_baris -> (i - 1);
    v_bo := gen_random_uuid();
    INSERT INTO baris_pembagian_ongkir (id, toko_id, pembagian_ongkir_id, baris_pembelian_id, lapisan_stok_id, qty_dasar, bobot, bagian,
        ongkir_satuan, pembulatan_nilai, dibuat_pada)
    VALUES (v_bo, v_toko, v_id, (v_e ->> 'baris_pembelian_id')::uuid, (v_e ->> 'lapisan_stok_id')::uuid, (v_e ->> 'qty_dasar')::numeric,
        (v_e ->> 'bobot')::numeric, (v_e ->> 'bagian')::bigint, (v_e ->> 'ongkir_satuan')::bigint, (v_e ->> 'pembulatan_nilai')::bigint, v_waktu);
    v_baris := jsonb_set(v_baris, ARRAY[(i - 1)::text], v_e || jsonb_build_object('id', v_bo));
  END LOOP;
  FOR v_e IN SELECT e FROM jsonb_array_elements(v_baris) e ORDER BY (e ->> 'barang_id')::uuid, (e ->> 'lapisan_stok_id')::uuid LOOP
    SELECT * INTO v_l FROM lapisan_stok WHERE id = (v_e ->> 'lapisan_stok_id')::uuid FOR UPDATE;
    v_f := (v_e ->> 'ongkir_satuan')::bigint;
    IF v_f > 0 THEN
      v_s_qty := v_l.qty_masuk - v_l.qty_sisa;
      INSERT INTO penyelesaian_stok (id, toko_id, barang_id, jenis, mutasi_stok_id, lapisan_stok_id, qty,
          biaya_sementara, biaya_sebenarnya, nilai_hpp, nilai_stok, membalik_penyelesaian_id, baris_pembagian_ongkir_id,
          ongkir_satuan, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
      VALUES (gen_random_uuid(), v_toko, v_l.barang_id, 'ongkir_susulan', NULL, v_l.id, v_s_qty,
          NULL, NULL, bagi_bulat(v_l.qty_masuk * 1000 * v_f, 1000) - bagi_bulat(v_l.qty_sisa * 1000 * v_f, 1000),
          bagi_bulat(v_l.qty_sisa * 1000 * v_f, 1000), NULL, (v_e ->> 'id')::uuid,
          v_f, v_tanggal, v_waktu, v_uid, v_pid, v_waktu);
      UPDATE lapisan_stok SET biaya_tambahan = biaya_tambahan + v_f WHERE id = v_l.id;
    END IF;
  END LOOP;
  -- 9. attachments
  v_bayar := _tulis_lampiran(ctx, v_toko, v_sup, jsonb_build_object('pembagian_ongkir_id', v_id), v_lamp, v_sesi);
  -- 10. audit, answer
  PERFORM _audit(ctx, v_toko, 'pembagian_ongkir', v_id::text, NULL, jsonb_build_object('supplier_id', v_sup, 'nomor_tagihan', v_nomor,
    'jumlah', v_jumlah, 'nilai_dibagi', v_dibagi, 'metode', v_metode, 'jumlah_baris', jsonb_array_length(v_baris),
    'dokumen_lain_dikonfirmasi', v_konfirmasi, 'persetujuan_id', v_setuju));
  SELECT coalesce(jsonb_agg(jsonb_build_object('baris_pembelian_id', e -> 'baris_pembelian_id', 'bobot', (e ->> 'bobot')::numeric::text,
           'bagian', e -> 'bagian', 'ongkir_satuan', e -> 'ongkir_satuan',
           'modal', (SELECT l.biaya_satuan + l.biaya_tambahan FROM lapisan_stok l WHERE l.id = (e ->> 'lapisan_stok_id')::uuid))
           ORDER BY o), '[]') INTO v_out
    FROM jsonb_array_elements(v_baris) WITH ORDINALITY t(e, o);
  RETURN jsonb_build_object('data', jsonb_build_object('pembagian_ongkir', jsonb_build_object('id', v_id, 'jumlah', v_jumlah,
      'nilai_dibagi', v_dibagi, 'ppn_dikreditkan', v_dikreditkan, 'pembulatan_nilai', v_tot_pn, 'jatuh_tempo', v_jt,
      'sisa_utang', _sisa_utang(NULL, v_id), 'baris', v_out),
      'pembayaran_supplier_id', v_bayar -> 'pembayaran_supplier_id'),
    'peringatan', v_peringatan);
END $$;

-- batalkan_pembagian_ongkir (4.6): {versi, pembagian_ongkir_id, alasan, persetujuan_id}.
CREATE OR REPLACE FUNCTION _aksi_batalkan_pembagian_ongkir(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_uid text := ctx ->> 'uid'; v_pid uuid := (ctx ->> 'permintaan_id')::uuid;
  v_id uuid; v_alasan text; v_setuju uuid; v_o pembagian_ongkir; v_rid uuid := gen_random_uuid(); v_bo record; v_l lapisan_stok;
  v_s numeric; v_f bigint; v_dibayar bigint; v_peringatan jsonb := '[]';
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'pembagian_ongkir_id', true, 'pembagian_ongkir_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  v_setuju := _m_uuid(m, 'persetujuan_id', true, 'persetujuan_id');
  PERFORM _kunci_toko(v_toko);
  PERFORM _cek_masa_terbuka(v_toko, v_tanggal);
  SELECT * INTO v_o FROM pembagian_ongkir WHERE id = v_id AND toko_id = v_toko AND jenis = 'ongkir';
  IF NOT FOUND THEN PERFORM _tolak('PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN', jsonb_build_object('pembagian_ongkir_id', v_id)); END IF;
  IF EXISTS (SELECT 1 FROM pembagian_ongkir r WHERE r.membalik_pembagian_id = v_id) THEN
    PERFORM _tolak('PEMBAGIAN_ONGKIR_SUDAH_DIBALIK', jsonb_build_object('pembagian_ongkir_id', v_id));
  END IF;
  PERFORM _pakai_persetujuan(ctx, v_setuju, 'batalkan_pembagian_ongkir', v_o.jumlah, jsonb_build_object('rujukan_id', v_id));
  INSERT INTO pembagian_ongkir (id, toko_id, supplier_id, jenis, nomor_tagihan, tanggal_tagihan, tanggal, waktu, jumlah, ppn_tertera,
      ppn_dikreditkan, nilai_dibagi, pembulatan_nilai, metode, cara_bayar, jatuh_tempo, membalik_pembagian_id, alasan, catatan,
      kunci_perangkat, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_rid, v_toko, v_o.supplier_id, 'pembalikan', v_o.nomor_tagihan, v_o.tanggal_tagihan, v_tanggal, v_waktu, -v_o.jumlah,
      -v_o.ppn_tertera, v_o.ppn_dikreditkan, -v_o.nilai_dibagi, -v_o.pembulatan_nilai, v_o.metode, v_o.cara_bayar, v_o.jatuh_tempo,
      v_id, v_alasan, NULL, md5((ctx ->> 'kunci') || ':pembalikan')::uuid, v_uid, v_pid, v_waktu);
  FOR v_bo IN SELECT bo.* FROM baris_pembagian_ongkir bo JOIN lapisan_stok l ON l.id = bo.lapisan_stok_id
               WHERE bo.pembagian_ongkir_id = v_id ORDER BY l.barang_id, l.id LOOP
    SELECT * INTO v_l FROM lapisan_stok WHERE id = v_bo.lapisan_stok_id FOR UPDATE;
    v_f := v_bo.ongkir_satuan;
    CONTINUE WHEN v_f = 0;
    IF v_l.biaya_tambahan - v_f < 0 THEN
      PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'biaya_tambahan', 'lapisan_stok_id', v_l.id));
    END IF;
    v_s := v_l.qty_masuk - v_l.qty_sisa;
    INSERT INTO penyelesaian_stok (id, toko_id, barang_id, jenis, mutasi_stok_id, lapisan_stok_id, qty,
        biaya_sementara, biaya_sebenarnya, nilai_hpp, nilai_stok, membalik_penyelesaian_id, baris_pembagian_ongkir_id,
        ongkir_satuan, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
    VALUES (gen_random_uuid(), v_toko, v_l.barang_id, 'balik_ongkir_susulan', NULL, v_l.id, v_s,
        NULL, NULL, bagi_bulat(v_l.qty_masuk * 1000 * (-v_f), 1000) - bagi_bulat(v_l.qty_sisa * 1000 * (-v_f), 1000),
        bagi_bulat(v_l.qty_sisa * 1000 * (-v_f), 1000), NULL, v_bo.id,
        -v_f, v_tanggal, v_waktu, v_uid, v_pid, v_waktu);
    UPDATE lapisan_stok SET biaya_tambahan = biaya_tambahan - v_f WHERE id = v_l.id;
  END LOOP;
  IF (_faktur_berlaku(NULL, v_id)).id IS NOT NULL THEN
    PERFORM _catat_faktur(ctx, v_toko, NULL, v_id, jsonb_build_object('jenis', 'dibatalkan', 'alasan', 'pembagian ongkir dibalik'));
  END IF;
  -- [rev 3.12] its active PPN decision is undone
  PERFORM _balik_keputusan_ppn(ctx, v_toko, NULL, v_id, 'pembagian ongkir dibalik');
  v_dibayar := coalesce((SELECT sum(a.jumlah) FROM alokasi_utang_supplier a WHERE a.pembagian_ongkir_id = v_id), 0);
  IF v_dibayar > 0 THEN
    v_peringatan := jsonb_build_array(_peringatan('LEBIH_BAYAR_SUPPLIER', jsonb_build_object('jumlah', v_dibayar)));
  END IF;
  PERFORM _audit(ctx, v_toko, 'pembagian_ongkir', v_rid::text, NULL, jsonb_build_object('jenis', 'pembalikan',
    'membalik_pembagian_id', v_id, 'jumlah', -v_o.jumlah, 'alasan', v_alasan, 'persetujuan_id', v_setuju));
  RETURN jsonb_build_object('data', jsonb_build_object('pembagian_ongkir', jsonb_build_object('id', v_id, 'status', 'dibalik'),
      'pembalikan_id', v_rid, 'kredit_supplier', v_dibayar),
    'peringatan', v_peringatan);
END $$;

-- Cash, debt and payments (4.8) -----------------------------------------------------------------------------

-- kaitkan_kas_pembelian (4.6): {versi, mutasi_uang_id, pembelian_id | pembagian_ongkir_id, jumlah}.
-- [Builder decision] A cash row that is not in this store, or not found, is KAS_BUKAN_PEMBELIAN_TUNAI too
-- (no other store's row is named).
CREATE OR REPLACE FUNCTION _aksi_kaitkan_kas_pembelian(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_toko uuid := (ctx ->> 'toko_id')::uuid; v_mu uuid; v_jumlah bigint; v_dok jsonb; v_t jsonb; v_id uuid;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_mu := _m_uuid(m, 'mutasi_uang_id', true, 'mutasi_uang_id');
  v_dok := _m_tagihan(m, 'tagihan');
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 1, 9000000000000);
  PERFORM _kunci_toko(v_toko);
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);
  v_t := _tagihan(v_toko, (v_dok ->> 'pembelian_id')::uuid, (v_dok ->> 'pembagian_ongkir_id')::uuid);
  IF v_t IS NULL THEN
    PERFORM _tolak(CASE WHEN v_dok ->> 'pembelian_id' IS NOT NULL THEN 'PEMBELIAN_TIDAK_DITEMUKAN' ELSE 'PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN' END, v_dok);
  END IF;
  IF (v_t ->> 'dibalik')::boolean THEN
    IF v_dok ->> 'pembelian_id' IS NOT NULL THEN PERFORM _tolak('PEMBELIAN_SUDAH_DIBALIK', v_dok);
    ELSE PERFORM _tolak('PEMBAGIAN_ONGKIR_SUDAH_DIBALIK', v_dok); END IF;
  END IF;
  PERFORM _cek_lampiran(ctx, v_toko, (v_t ->> 'sisa')::bigint,
    jsonb_build_object('kas_tunai', jsonb_build_array(jsonb_build_object('mutasi_uang_id', v_mu, 'jumlah', v_jumlah)), 'bayar', NULL));
  v_id := _alokasi_supplier(ctx, v_toko, (v_t ->> 'supplier_id')::uuid, v_dok, v_jumlah, 'kas_tunai', NULL, v_mu, NULL);
  PERFORM _audit(ctx, v_toko, 'alokasi_utang_supplier', v_id::text, NULL, v_dok || jsonb_build_object('mutasi_uang_id', v_mu,
    'jumlah', v_jumlah, 'sumber', 'kas_tunai'));
  RETURN jsonb_build_object('data', jsonb_build_object('alokasi_utang_supplier', jsonb_build_object('id', v_id, 'jumlah', v_jumlah),
      'sisa_utang', _sisa_utang((v_dok ->> 'pembelian_id')::uuid, (v_dok ->> 'pembagian_ongkir_id')::uuid)),
    'peringatan', '[]'::jsonb);
END $$;

-- bayar_supplier (4.8): {versi, supplier_id, tempat, jumlah, referensi, catatan, alokasi: [{pembelian_id |
-- pembagian_ongkir_id, jumlah}], kredit: [{dari: {...}, ke: {...}, jumlah}], persetujuan_id}.
-- [Builder decision] A kredit 'ke' bill must not be reversed (PEMBELIAN_SUDAH_DIBALIK /
-- PEMBAGIAN_ONGKIR_SUDAH_DIBALIK), as an alokasi bill; 'dari' may be reversed (that is where credit sits).
-- [rev 3.45] 8.6 (1): money paid from 'rekening' before the store's mulai_jual is BELUM_MULAI_JUAL {mulai_jual}.
-- [rev 3.49] (decisions 337, 338, 342) tempat 'kas' (the office cash): the pemilik, and the admin (where admin_penuh); a
-- kasir_senior choosing kas is PERAN_TIDAK_BOLEH {kolom: 'tempat'}. Kas before mulai_jual is BELUM_MULAI_JUAL as
-- rekening, and a payment from kas needs the balance under the store lock (SALDO_KAS_KURANG {saldo, jumlah}). The
-- approval of a senior or an admin binds the payload whole (key 'muatan'), so its tempat too.
CREATE OR REPLACE FUNCTION _aksi_bayar_supplier(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_peran text; v_sup uuid; v_tempat text; v_jumlah bigint; v_ref text; v_catatan text;
  v_setuju uuid; v_alok jsonb := '[]'; v_kredit jsonb := '[]'; v_e jsonb; v_t jsonb; v_t2 jsonb; v_sisa jsonb := '{}';
  v_kunci text; v_kunci2 text; v_sesi uuid; v_ps jsonb := '{}'; v_tot bigint := 0; v_i int := 0; v_n int; v_l text; v_out jsonb := '[]';
  v_d jsonb; v_k jsonb; v_j bigint; v_nama text[] := '{}'; v_mulai date;
BEGIN
  v_peran := _cek_pemanggil(ctx);                                                      -- 1
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);
  v_sup := _m_uuid(m, 'supplier_id', true, 'supplier_id');
  v_tempat := _m_pilihan(m, 'tempat', true, 'tempat', ARRAY['laci', 'rekening', 'kas']);   -- 'kas': [rev 3.49]
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 0, 9000000000000);
  v_ref := _m_teks(m, 'referensi', false, 'referensi', 100);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  v_setuju := _m_uuid(m, 'persetujuan_id', false, 'persetujuan_id');
  IF _m_jenis(m, 'alokasi') IS NOT NULL AND _m_jenis(m, 'alokasi') <> 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'alokasi')); END IF;
  IF _m_jenis(m, 'kredit') IS NOT NULL AND _m_jenis(m, 'kredit') <> 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'kredit')); END IF;
  -- [rev 3.8] a JSON null (allowed by the payload schema) is an empty list, not a scalar
  v_n := CASE WHEN _m_jenis(m, 'alokasi') = 'array' THEN jsonb_array_length(m -> 'alokasi') ELSE 0 END;
  IF v_n > 200 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'alokasi')); END IF;
  FOR i IN 1..v_n LOOP
    v_l := 'alokasi[' || i || ']';
    v_e := _m_tagihan(m -> 'alokasi' -> (i - 1), v_l);
    v_kunci := coalesce(v_e ->> 'pembelian_id', v_e ->> 'pembagian_ongkir_id');
    IF v_kunci = ANY (v_nama) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
    v_nama := v_nama || v_kunci;
    v_e := v_e || jsonb_build_object('jumlah', _m_uang(m -> 'alokasi' -> (i - 1), 'jumlah', true, v_l || '.jumlah', 1, 9000000000000));
    v_tot := v_tot + (v_e ->> 'jumlah')::bigint;
    v_alok := v_alok || jsonb_build_array(v_e);
  END LOOP;
  -- [rev 3.8] a JSON null (allowed by the payload schema) is an empty list, not a scalar
  v_n := CASE WHEN _m_jenis(m, 'kredit') = 'array' THEN jsonb_array_length(m -> 'kredit') ELSE 0 END;
  IF v_n > 50 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'kredit')); END IF;
  FOR i IN 1..v_n LOOP
    v_l := 'kredit[' || i || ']';
    v_e := m -> 'kredit' -> (i - 1);
    IF jsonb_typeof(v_e) IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
    v_kredit := v_kredit || jsonb_build_array(jsonb_build_object('dari', _m_tagihan(v_e -> 'dari', v_l || '.dari'),
      'ke', _m_tagihan(v_e -> 'ke', v_l || '.ke'), 'jumlah', _m_uang(v_e, 'jumlah', true, v_l || '.jumlah', 1, 9000000000000)));
  END LOOP;
  IF v_tempat = 'kas' AND v_peran NOT IN ('pemilik', 'admin') THEN     -- [rev 3.49] (decision 342)
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'tempat', 'peran', v_peran));
  END IF;
  IF v_peran IN ('kasir_senior', 'admin') THEN                         -- [rev 3.47] admin: decision 330
    PERFORM _cek_admin_bukan_laci(v_peran, v_tempat);
    IF jsonb_array_length(v_kredit) > 0 THEN PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'kredit', 'peran', v_peran)); END IF;
    IF v_setuju IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'persetujuan_id')); END IF;
  END IF;
  IF v_jumlah <> v_tot THEN PERFORM _tolak('BAYAR_ALOKASI_TIDAK_SAMA', jsonb_build_object('jumlah', v_jumlah, 'dialokasikan', v_tot)); END IF;
  IF v_jumlah = 0 AND jsonb_array_length(v_kredit) = 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'jumlah')); END IF;
  PERFORM _kunci_toko(v_toko);                                                         -- 2
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);
  IF v_jumlah > 0 AND v_tempat IN ('rekening', 'kas') THEN                            -- [rev 3.45]; kas [rev 3.49]
    SELECT t.mulai_jual INTO v_mulai FROM toko t WHERE t.id = v_toko;
    IF (ctx ->> 'tanggal')::date < v_mulai THEN PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_mulai)); END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM supplier WHERE id = v_sup) THEN                         -- 3
    PERFORM _tolak('SUPPLIER_TIDAK_DITEMUKAN', jsonb_build_object('supplier_id', v_sup));
  END IF;
  IF v_jumlah > 0 AND v_tempat = 'laci' THEN v_sesi := (_sesi_hari_ini(ctx, v_toko)).id; END IF;   -- 4
  IF v_jumlah > 0 AND v_tempat = 'kas' THEN PERFORM _cek_saldo_kas(v_toko, v_jumlah); END IF;      -- [rev 3.49] (decision 338)
  v_i := 0;                                                                            -- 5
  FOR v_e IN SELECT e FROM jsonb_array_elements(v_alok) e LOOP
    v_i := v_i + 1;
    v_t := _tagihan(v_toko, (v_e ->> 'pembelian_id')::uuid, (v_e ->> 'pembagian_ongkir_id')::uuid);
    IF v_t IS NULL OR (v_t ->> 'supplier_id')::uuid <> v_sup THEN PERFORM _tolak('TAGIHAN_TIDAK_DITEMUKAN', jsonb_build_object('indeks', v_i)); END IF;
    IF (v_t ->> 'dibalik')::boolean THEN
      PERFORM _tolak(CASE WHEN v_e ->> 'pembelian_id' IS NOT NULL THEN 'PEMBELIAN_SUDAH_DIBALIK' ELSE 'PEMBAGIAN_ONGKIR_SUDAH_DIBALIK' END,
        jsonb_build_object('indeks', v_i));
    END IF;
    IF (v_e ->> 'jumlah')::bigint > (v_t ->> 'sisa')::bigint THEN
      PERFORM _tolak('BAYAR_LEBIH_DARI_SISA', jsonb_build_object('indeks', v_i, 'sisa', (v_t ->> 'sisa')::bigint));
    END IF;
    v_kunci := coalesce(v_e ->> 'pembelian_id', v_e ->> 'pembagian_ongkir_id');
    v_sisa := v_sisa || jsonb_build_object(v_kunci, (v_t ->> 'sisa')::bigint - (v_e ->> 'jumlah')::bigint);
  END LOOP;
  v_i := 0;                                                                            -- 6
  FOR v_e IN SELECT e FROM jsonb_array_elements(v_kredit) e LOOP
    v_i := v_i + 1;
    v_d := v_e -> 'dari'; v_k := v_e -> 'ke'; v_j := (v_e ->> 'jumlah')::bigint;
    v_t := _tagihan(v_toko, (v_d ->> 'pembelian_id')::uuid, (v_d ->> 'pembagian_ongkir_id')::uuid);
    v_t2 := _tagihan(v_toko, (v_k ->> 'pembelian_id')::uuid, (v_k ->> 'pembagian_ongkir_id')::uuid);
    IF v_t IS NULL OR v_t2 IS NULL OR (v_t ->> 'supplier_id')::uuid <> v_sup OR (v_t2 ->> 'supplier_id')::uuid <> v_sup THEN
      PERFORM _tolak('TAGIHAN_TIDAK_DITEMUKAN', jsonb_build_object('indeks', v_i, 'kolom', 'kredit'));
    END IF;
    IF (v_t2 ->> 'dibalik')::boolean THEN
      PERFORM _tolak(CASE WHEN v_k ->> 'pembelian_id' IS NOT NULL THEN 'PEMBELIAN_SUDAH_DIBALIK' ELSE 'PEMBAGIAN_ONGKIR_SUDAH_DIBALIK' END,
        jsonb_build_object('indeks', v_i, 'kolom', 'kredit'));
    END IF;
    v_kunci := coalesce(v_d ->> 'pembelian_id', v_d ->> 'pembagian_ongkir_id');
    v_kunci2 := coalesce(v_k ->> 'pembelian_id', v_k ->> 'pembagian_ongkir_id');
    IF NOT v_sisa ? v_kunci THEN v_sisa := v_sisa || jsonb_build_object(v_kunci, (v_t ->> 'sisa')::bigint); END IF;
    IF NOT v_sisa ? v_kunci2 THEN v_sisa := v_sisa || jsonb_build_object(v_kunci2, (v_t2 ->> 'sisa')::bigint); END IF;
    IF v_kunci = v_kunci2 OR (v_sisa ->> v_kunci)::bigint >= 0 OR v_j > -(v_sisa ->> v_kunci)::bigint OR v_j > (v_sisa ->> v_kunci2)::bigint THEN
      PERFORM _tolak('KREDIT_TIDAK_CUKUP', jsonb_build_object('indeks', v_i, 'kredit', greatest(-(v_sisa ->> v_kunci)::bigint, 0),
        'sisa', (v_sisa ->> v_kunci2)::bigint));
    END IF;
    v_sisa := v_sisa || jsonb_build_object(v_kunci, (v_sisa ->> v_kunci)::bigint + v_j, v_kunci2, (v_sisa ->> v_kunci2)::bigint - v_j);
  END LOOP;
  IF v_peran IN ('kasir_senior', 'admin') THEN                                         -- 5a
    PERFORM _pakai_persetujuan(ctx, v_setuju, 'bayar_supplier', v_jumlah, jsonb_build_object('muatan', m - 'versi' - 'persetujuan_id'));
  END IF;
  -- 7. write
  IF v_jumlah > 0 THEN
    v_ps := _tulis_pembayaran_supplier(ctx, v_toko, v_sup, 'bayar', v_tempat, v_sesi, v_jumlah, v_ref, v_catatan, NULL, NULL);
    FOR v_e IN SELECT e FROM jsonb_array_elements(v_alok) e LOOP
      PERFORM _alokasi_supplier(ctx, v_toko, v_sup, v_e, (v_e ->> 'jumlah')::bigint, 'pembayaran', (v_ps ->> 'pembayaran_supplier_id')::uuid, NULL, NULL);
    END LOOP;
  END IF;
  FOR v_e IN SELECT e FROM jsonb_array_elements(v_kredit) e LOOP
    PERFORM _alokasi_supplier(ctx, v_toko, v_sup, v_e -> 'dari', -(v_e ->> 'jumlah')::bigint, 'pindahan', NULL, NULL, v_e -> 'dari');
    PERFORM _alokasi_supplier(ctx, v_toko, v_sup, v_e -> 'ke', (v_e ->> 'jumlah')::bigint, 'pindahan', NULL, NULL, v_e -> 'dari');
  END LOOP;
  -- 8. audit, answer
  PERFORM _audit(ctx, v_toko, 'pembayaran_supplier', coalesce(v_ps ->> 'pembayaran_supplier_id', 'kredit'), NULL,
    jsonb_build_object('supplier_id', v_sup, 'tempat', v_tempat, 'jumlah', v_jumlah, 'alokasi', v_alok, 'kredit', v_kredit,
      'persetujuan_id', v_setuju));
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.key::uuid, 'sisa_sesudah',
           coalesce(_sisa_utang(k.key::uuid, NULL), _sisa_utang(NULL, k.key::uuid))) ORDER BY k.key), '[]') INTO v_out
    FROM jsonb_each(v_sisa) k;
  RETURN jsonb_build_object('data', jsonb_build_object('pembayaran_supplier', CASE WHEN v_jumlah > 0 THEN
        jsonb_build_object('id', v_ps -> 'pembayaran_supplier_id', 'jumlah', v_jumlah, 'tempat', v_tempat) END,
      'mutasi_uang_id', v_ps -> 'mutasi_uang_id', 'tagihan', v_out),
    'peringatan', '[]'::jsonb);
END $$;

-- batalkan_pembayaran_supplier (4.8): {versi, pembayaran_supplier_id, alasan, persetujuan_id, tarik}.
-- [Builder decisions] "A pindahan row out of a bill made after the payment" is one written by a later action
-- (another permintaan_aksi, at or after the payment's instant). tarik is accepted whenever it is sent, within the
-- caps of step 6 ([rev 3.8] decision 221: a bill not reversed gives back at most what it has been paid).
-- [rev 3.56] The same cap holds without tarik: a bill that has been paid less than the amount to take back (an earlier
-- tarik took this money from it) is PEMBAYARAN_SUDAH_DIPINDAH too, and the owner chooses the tarik.
CREATE OR REPLACE FUNCTION _aksi_batalkan_pembayaran_supplier(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_id uuid; v_alasan text; v_setuju uuid; v_ps pembayaran_supplier; v_sesi uuid;
  v_tarik jsonb := NULL; v_e jsonb; v_t jsonb; v_tot bigint := 0; v_i int := 0; v_r jsonb; v_a record; v_pindah jsonb := '[]';
  v_n int; v_l text; v_out jsonb; v_bills jsonb := '[]'; v_kb text; v_dipakai jsonb := '{}';
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'pembayaran_supplier_id', true, 'pembayaran_supplier_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  v_setuju := _m_uuid(m, 'persetujuan_id', true, 'persetujuan_id');
  IF _m_jenis(m, 'tarik') IS NOT NULL THEN
    IF _m_jenis(m, 'tarik') <> 'array' OR jsonb_array_length(m -> 'tarik') NOT BETWEEN 1 AND 200 THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'tarik'));
    END IF;
    v_tarik := '[]';
    FOR i IN 1..jsonb_array_length(m -> 'tarik') LOOP
      v_l := 'tarik[' || i || ']';
      v_e := _m_tagihan(m -> 'tarik' -> (i - 1), v_l)
          || jsonb_build_object('jumlah', _m_uang(m -> 'tarik' -> (i - 1), 'jumlah', true, v_l || '.jumlah', 1, 9000000000000));
      v_tarik := v_tarik || jsonb_build_array(v_e);
    END LOOP;
  END IF;
  PERFORM _kunci_toko(v_toko);
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);
  SELECT * INTO v_ps FROM pembayaran_supplier WHERE id = v_id AND toko_id = v_toko;
  IF NOT FOUND OR v_ps.jenis <> 'bayar' THEN PERFORM _tolak('PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN', jsonb_build_object('pembayaran_supplier_id', v_id)); END IF;
  IF EXISTS (SELECT 1 FROM pembayaran_supplier r WHERE r.membalik_pembayaran_id = v_id) THEN
    PERFORM _tolak('PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK', jsonb_build_object('pembayaran_supplier_id', v_id));
  END IF;
  PERFORM _pakai_persetujuan(ctx, v_setuju, 'batalkan_pembayaran_supplier', v_ps.jumlah, jsonb_build_object('rujukan_id', v_id));
  IF v_ps.tempat = 'laci' THEN v_sesi := (_sesi_hari_ini(ctx, v_toko)).id; END IF;
  -- 6. where the money is taken back from (checked before the writes)
  IF v_tarik IS NULL THEN
    FOR v_a IN SELECT a.pembelian_id, a.pembagian_ongkir_id, a.jumlah FROM alokasi_utang_supplier a
                WHERE a.pembayaran_supplier_id = v_id ORDER BY a.dibuat_pada, a.id LOOP
      v_t := _tagihan(v_toko, v_a.pembelian_id, v_a.pembagian_ongkir_id);
      IF (v_t ->> 'dibalik')::boolean
         OR (v_t ->> 'total')::bigint - (v_t ->> 'sisa')::bigint < v_a.jumlah      -- [rev 3.56] paid less than what is taken back
         OR EXISTS (
           SELECT 1 FROM alokasi_utang_supplier x WHERE x.sumber = 'pindahan' AND x.jumlah < 0
              AND x.pembelian_id IS NOT DISTINCT FROM v_a.pembelian_id AND x.pembagian_ongkir_id IS NOT DISTINCT FROM v_a.pembagian_ongkir_id
              AND x.dibuat_pada >= v_ps.waktu AND x.permintaan_aksi_id IS DISTINCT FROM v_ps.permintaan_aksi_id) THEN
        v_pindah := v_pindah || jsonb_build_array(jsonb_build_object('id', coalesce(v_a.pembelian_id, v_a.pembagian_ongkir_id),
          'nomor', v_t ->> 'nomor',
          'dipindah_ke', (SELECT coalesce(jsonb_agg(DISTINCT coalesce(y.pembelian_id, y.pembagian_ongkir_id)), '[]') FROM alokasi_utang_supplier y
                           WHERE y.sumber = 'pindahan' AND y.jumlah > 0
                             AND (y.dari_pembelian_id = v_a.pembelian_id OR y.dari_pembagian_ongkir_id = v_a.pembagian_ongkir_id))));
      END IF;
      v_bills := v_bills || jsonb_build_array(jsonb_build_object('pembelian_id', v_a.pembelian_id,
        'pembagian_ongkir_id', v_a.pembagian_ongkir_id, 'jumlah', v_a.jumlah));
    END LOOP;
    IF jsonb_array_length(v_pindah) > 0 THEN PERFORM _tolak('PEMBAYARAN_SUDAH_DIPINDAH', jsonb_build_object('tagihan', v_pindah)); END IF;
  ELSE
    FOR v_e IN SELECT e FROM jsonb_array_elements(v_tarik) e LOOP
      v_i := v_i + 1;
      v_t := _tagihan(v_toko, (v_e ->> 'pembelian_id')::uuid, (v_e ->> 'pembagian_ongkir_id')::uuid);
      IF v_t IS NULL OR (v_t ->> 'supplier_id')::uuid <> v_ps.supplier_id THEN
        PERFORM _tolak('TAGIHAN_TIDAK_DITEMUKAN', jsonb_build_object('indeks', v_i));
      END IF;
      -- a reversed bill at most its credit (−sisa: it ends at 0 at most); [rev 3.8] (decision 221) any other bill at
      -- most what it has been paid (total − sisa, net of earlier tarik), so it ends owing its own total at most.
      -- The same bill named twice counts once with the sum of its entries.
      v_kb := coalesce(v_e ->> 'pembelian_id', v_e ->> 'pembagian_ongkir_id');
      v_dipakai := v_dipakai || jsonb_build_object(v_kb, coalesce((v_dipakai ->> v_kb)::bigint, 0) + (v_e ->> 'jumlah')::bigint);
      IF (v_t ->> 'dibalik')::boolean AND (v_dipakai ->> v_kb)::bigint > -(v_t ->> 'sisa')::bigint THEN
        PERFORM _tolak('TARIK_LEBIH_DARI_KREDIT', jsonb_build_object('indeks', v_i, 'kredit', greatest(-(v_t ->> 'sisa')::bigint, 0)));
      END IF;
      IF NOT (v_t ->> 'dibalik')::boolean AND (v_dipakai ->> v_kb)::bigint > (v_t ->> 'total')::bigint - (v_t ->> 'sisa')::bigint THEN
        PERFORM _tolak('TARIK_LEBIH_DARI_KREDIT', jsonb_build_object('indeks', v_i,
          'dibayar', greatest((v_t ->> 'total')::bigint - (v_t ->> 'sisa')::bigint, 0)));
      END IF;
      v_tot := v_tot + (v_e ->> 'jumlah')::bigint;
    END LOOP;
    IF v_tot <> v_ps.jumlah THEN PERFORM _tolak('TARIK_TIDAK_SAMA', jsonb_build_object('jumlah', v_ps.jumlah, 'ditarik', v_tot)); END IF;
    v_bills := v_tarik;
  END IF;
  -- 5. the reversal row and the money back into today's drawer (or the account; [rev 3.49] or the office cash, decision 342)
  v_r := _tulis_pembayaran_supplier(ctx, v_toko, v_ps.supplier_id, 'pembalikan', v_ps.tempat, v_sesi, -v_ps.jumlah, v_ps.referensi,
    NULL, v_alasan, v_id);
  FOR v_e IN SELECT e FROM jsonb_array_elements(v_bills) e LOOP
    PERFORM _alokasi_supplier(ctx, v_toko, v_ps.supplier_id, v_e, -(v_e ->> 'jumlah')::bigint, 'pembayaran',
      (v_r ->> 'pembayaran_supplier_id')::uuid, NULL, NULL);
  END LOOP;
  PERFORM _audit(ctx, v_toko, 'pembayaran_supplier', v_r ->> 'pembayaran_supplier_id', NULL, jsonb_build_object('jenis', 'pembalikan',
    'membalik_pembayaran_id', v_id, 'jumlah', -v_ps.jumlah, 'alasan', v_alasan, 'tarik', v_tarik, 'persetujuan_id', v_setuju));
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', coalesce(e ->> 'pembelian_id', e ->> 'pembagian_ongkir_id'),
           'sisa_sesudah', _sisa_utang((e ->> 'pembelian_id')::uuid, (e ->> 'pembagian_ongkir_id')::uuid))), '[]') INTO v_out
    FROM jsonb_array_elements(v_bills) e;
  RETURN jsonb_build_object('data', jsonb_build_object('pembayaran_supplier', jsonb_build_object('id', v_r -> 'pembayaran_supplier_id',
      'membalik_pembayaran_id', v_id, 'jumlah', -v_ps.jumlah, 'tempat', v_ps.tempat), 'mutasi_uang_id', v_r -> 'mutasi_uang_id',
      'tagihan', v_out),
    'peringatan', '[]'::jsonb);
END $$;

-- putuskan_ppn_masukan (4.6): {versi, pembelian_id | pembagian_ongkir_id, jenis, keputusan_id, alasan}.
-- [Builder decision] A decision whose amount would be 0 (no PPN on the document or its faktur) is
-- KEPUTUSAN_PPN_TIDAK_SESUAI {sebab: 'ppn_nol'}: there is nothing to decide, and the row rule wants >= 1.
CREATE OR REPLACE FUNCTION _aksi_putuskan_ppn_masukan(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid;
  v_dok jsonb; v_jenis text; v_kid uuid; v_alasan text; v_t jsonb; v_flag boolean; v_sup_pkp boolean; v_ppn bigint;
  v_aktif keputusan_ppn_masukan; v_f faktur_masukan; v_jumlah bigint; v_id uuid;
  v_p uuid; v_o uuid; v_tgl_dok date;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                                          -- 1
  PERFORM _m_versi(m, 1);
  v_dok := _m_tagihan(m, 'dokumen');
  v_p := (v_dok ->> 'pembelian_id')::uuid; v_o := (v_dok ->> 'pembagian_ongkir_id')::uuid;
  v_jenis := _m_pilihan(m, 'jenis', true, 'jenis', ARRAY['dibebankan', 'dikreditkan', 'pembalikan']);
  v_kid := _m_uuid(m, 'keputusan_id', v_jenis = 'pembalikan', 'keputusan_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  PERFORM _kunci_toko(v_toko);                                                          -- 2
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);
  v_t := _tagihan(v_toko, v_p, v_o);                                                    -- 3
  IF v_t IS NULL THEN
    PERFORM _tolak(CASE WHEN v_p IS NOT NULL THEN 'PEMBELIAN_TIDAK_DITEMUKAN' ELSE 'PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN' END, v_dok);
  END IF;
  IF (v_t ->> 'dibalik')::boolean THEN
    PERFORM _tolak(CASE WHEN v_p IS NOT NULL THEN 'PEMBELIAN_SUDAH_DIBALIK' ELSE 'PEMBAGIAN_ONGKIR_SUDAH_DIBALIK' END, v_dok);
  END IF;
  IF v_p IS NOT NULL THEN
    SELECT b.ppn_dapat_dikreditkan, b.supplier_pkp, b.ppn, b.tanggal_nota INTO v_flag, v_sup_pkp, v_ppn, v_tgl_dok FROM pembelian b WHERE b.id = v_p;
  ELSE
    SELECT o.ppn_dikreditkan, coalesce(s.pkp, false), o.ppn_tertera, o.tanggal_tagihan INTO v_flag, v_sup_pkp, v_ppn, v_tgl_dok
      FROM pembagian_ongkir o JOIN supplier s ON s.id = o.supplier_id WHERE o.id = v_o;
  END IF;
  v_aktif := _keputusan_ppn_aktif(v_p, v_o);
  IF v_jenis = 'pembalikan' THEN                                                        -- 4, 5
    IF v_aktif.id IS NULL OR v_aktif.id <> v_kid THEN PERFORM _tolak('KEPUTUSAN_TIDAK_DITEMUKAN', jsonb_build_object('keputusan_id', v_kid)); END IF;
    v_jumlah := v_aktif.jumlah;
  ELSE
    IF v_aktif.id IS NOT NULL THEN PERFORM _tolak('KEPUTUSAN_PPN_SUDAH_ADA', jsonb_build_object('keputusan_id', v_aktif.id, 'jenis', v_aktif.jenis)); END IF;
    IF (v_jenis = 'dibebankan' AND NOT v_flag) OR (v_jenis = 'dikreditkan' AND (v_flag OR NOT v_sup_pkp)) THEN
      PERFORM _tolak('KEPUTUSAN_PPN_TIDAK_SESUAI', jsonb_build_object('jenis', v_jenis, 'ppn_dapat_dikreditkan', v_flag, 'supplier_pkp', v_sup_pkp));
    END IF;
    v_f := _faktur_berlaku(v_p, v_o);
    -- [rev 3.8] (decision 220) a credit needs a PKP buyer: the standing faktur's pkp_pembeli_pada_faktur, or without
    -- one the store's pkp on the document's own date (tanggal_nota; tanggal_tagihan for a freight bill). A non-PKP
    -- store's input PPN is in its cost (3.7) and can never also be credited.
    IF v_jenis = 'dikreditkan' AND NOT coalesce(CASE WHEN v_f.id IS NOT NULL THEN v_f.pkp_pembeli_pada_faktur
        ELSE (_pengaturan_pajak_berlaku(v_toko, v_tgl_dok)).pkp END, false) THEN
      PERFORM _tolak('KEPUTUSAN_PPN_TIDAK_SESUAI', jsonb_build_object('jenis', v_jenis, 'sebab', 'pembeli_non_pkp'));
    END IF;
    v_jumlah := coalesce(v_f.ppn, v_ppn);
    IF coalesce(v_jumlah, 0) < 1 THEN PERFORM _tolak('KEPUTUSAN_PPN_TIDAK_SESUAI', jsonb_build_object('jenis', v_jenis, 'sebab', 'ppn_nol')); END IF;
  END IF;
  v_id := _tulis_keputusan_ppn(ctx, v_toko, v_p, v_o, v_jenis, v_jumlah, v_alasan, v_kid);    -- 6
  RETURN jsonb_build_object('data', jsonb_build_object('keputusan_ppn_masukan', jsonb_build_object('id', v_id, 'jenis', v_jenis,
      'jumlah', v_jumlah, 'kredit_efektif', _kredit_ppn_efektif(v_p, v_o))),
    'peringatan', '[]'::jsonb);
END $$;
