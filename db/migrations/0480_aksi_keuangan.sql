-- 0480_aksi_keuangan.sql: phase L1 of the financial statements (spec 8.6 (2)-(5), decisions 319, 320, 325):
-- the owner's money kinds, the fixed assets, the loans and the opening position, recorded from the first
-- selling day so the year's statements (L3+) have every movement. (0470 is reserved for biaya.)
--   catat_uang_pemilik        setoran_modal, terima_pinjaman, bayar_pinjaman, setor_pajak (pemilik only, L1)
--   simpan_aset_tetap         create or edit; a bought asset with its beli_aset row in the same action
--   lepas_aset_tetap          sold or written off, once; a jual_aset row when sold for money
--   simpan_pinjaman           create or edit a loan
--   simpan_saldo_awal_neraca  a new version of the opening position (append-only; the highest versi counts)
--   pindah_uang               [rev 3.49] a transfer between the office cash (kas) and laci or rekening (pemilik; a kasir or
--                             kasir_senior laci to kas only, decision 348)
-- with the helpers _sisa_pinjaman (a loan's balance) and _tulis_uang_pemilik (one money row of these kinds), and
-- [rev 3.49] _saldo_kas (the office cash balance) and _cek_saldo_kas (SALDO_KAS_KURANG before a minus kas row).
-- catat_kas_masuk (sumber, rekening for the pemilik) and catat_kas_keluar (utang_lama) are in 0410.
-- Roles: every action here is pemilik only through the 4.5 matrix (0200, _cek_pemanggil); the kasir path of
-- 8.6 (3) is deferred (decision 325), so no approval is asked and the drawer's free cash-out limit does not apply.
-- [rev 3.49] (decision 348) Except pindah_uang: a kasir or kasir_senior may move money from the drawer to the office
-- cash (laci to kas only), with the owner's approval of kind 'pindah_uang' above toko.batas_kas_keluar_bebas (the store's
-- free total of the day, decision 351), never taking the drawer below 0 (SALDO_LACI_KURANG, decision 350).
-- Re-runnable: CREATE OR REPLACE FUNCTION only.
--
-- [Builder decision] Money of these kinds is recorded from the store's mulai_jual on (BELUM_MULAI_JUAL
-- {mulai_jual} before it): what the business holds before that day is the opening position (8.6 (5): the
-- bank balance, the opening loans and assets), so an earlier row would count twice in the first neraca.
-- [Builder decision] tempat is required on every money row of these actions (the owner says where the money
-- is); 'laci' goes into today's open session (_sesi_hari_ini: SESI_KAS_BELUM_DIBUKA, SESI_KAS_HARI_LALU).
-- [Builder decision] A loan or an asset of another store is "not found" (PINJAMAN_TIDAK_DITEMUKAN,
-- ASET_TIDAK_DITEMUKAN), as a nota or a bill of the other store is elsewhere.

-- A loan's balance: saldo_awal + Σ terima_pinjaman − Σ bayar_pinjaman (the signed money rows), at any time.
CREATE OR REPLACE FUNCTION _sisa_pinjaman(p_pinjaman uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT (p.saldo_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.pinjaman_id = p.id), 0))::bigint
    FROM pinjaman p WHERE p.id = p_pinjaman
$$;

-- [rev 3.49] (decisions 337, 338) The office cash of a store: Σ mutasi_uang.jumlah on tempat 'kas' (it starts at 0; no
-- opening field). STABLE, no lock: VSaldoKas reads it (so it is on the writer allowlist, 4.1) and _cek_mutasi_uang's
-- hard rule calls it; an action calls it under the store lock (_cek_saldo_kas), where the sum cannot move under it.
CREATE OR REPLACE FUNCTION _saldo_kas(p_toko uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT coalesce(sum(u.jumlah), 0)::bigint FROM mutasi_uang u WHERE u.toko_id = p_toko AND u.tempat = 'kas'
$$;

-- [rev 3.49] (decision 338) Before an action writes a minus kas row of p_jumlah (> 0): the store's office cash must
-- hold it, else SALDO_KAS_KURANG {saldo, jumlah}. Exactly 0 left is allowed. The caller holds the store lock.
CREATE OR REPLACE FUNCTION _cek_saldo_kas(p_toko uuid, p_jumlah bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE v_saldo bigint := _saldo_kas(p_toko);
BEGIN
  IF v_saldo < p_jumlah THEN PERFORM _tolak('SALDO_KAS_KURANG', jsonb_build_object('saldo', v_saldo, 'jumlah', p_jumlah)); END IF;
END $$;

-- One money row of the owner kinds on ctx's store, dated ctx.tanggal, and its audit row. p_jumlah is signed
-- (the row's sign rule, 0040). p_sesi is today's session for 'laci' (the caller looked it up under the store
-- lock), NULL for 'rekening' and [rev 3.49] 'kas'.
CREATE OR REPLACE FUNCTION _tulis_uang_pemilik(ctx jsonb, p_jenis text, p_tempat text, p_sesi uuid, p_jumlah bigint,
    p_catatan text, p_pinjaman uuid, p_aset uuid, p_jenis_pajak text, p_masa text) RETURNS mutasi_uang
LANGUAGE plpgsql AS $$
DECLARE v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_u mutasi_uang;
BEGIN
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama)
  VALUES (gen_random_uuid(), v_toko, p_tempat, p_sesi, p_jenis, p_jumlah, (ctx ->> 'tanggal')::date, v_waktu, NULL, NULL,
      NULL, NULL, NULL, p_catatan, false, false, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu,
      p_pinjaman, p_aset, p_jenis_pajak, p_masa, NULL, false)
  RETURNING * INTO v_u;
  PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_u.id::text, NULL, jsonb_strip_nulls(jsonb_build_object('jenis', p_jenis,
    'tempat', p_tempat, 'jumlah', p_jumlah, 'pinjaman_id', p_pinjaman, 'aset_tetap_id', p_aset, 'jenis_pajak', p_jenis_pajak,
    'masa', p_masa)));
  RETURN v_u;
END $$;

-- catat_uang_pemilik (8.6 (3), decision 325): {versi, jenis: 'setoran_modal'|'terima_pinjaman'|'bayar_pinjaman'|
-- 'setor_pajak', tempat: 'laci'|'rekening'|[rev 3.49] 'kas', jumlah > 0, catatan (required), pinjaman_id (the two loan kinds only,
-- required there), jenis_pajak and masa 'yyyy-mm' (setor_pajak only, required there)}. Sign: setoran_modal and
-- terima_pinjaman +, bayar_pinjaman and setor_pajak −.
-- Loans: the store's loan (PINJAMAN_TIDAK_DITEMUKAN), not lunas (PINJAMAN_SUDAH_LUNAS); bayar_pinjaman at most
-- the balance (PINJAMAN_LEBIH_BAYAR {sisa}).
-- [Builder decision] A field that does not belong to the kind is MUATAN_TIDAK_VALID {kolom} rather than ignored, so
-- a screen bug cannot store a tax kind on a loan row. The kinds recorded by other actions (beli_aset, jual_aset,
-- the twelve of 4.10) are JENIS_KAS_TIDAK_BOLEH {jenis}.
-- [Builder decision] terima_pinjaman on a lunas loan is PINJAMAN_SUDAH_LUNAS too: the owner takes the mark off
-- first (simpan_pinjaman), so a closed loan never moves.
-- [rev 3.49] (decisions 337, 338, 342) tempat 'kas' (the office cash; no session): bayar_pinjaman and setor_pajak there need
-- the balance (SALDO_KAS_KURANG {saldo, jumlah}, checked under the store lock after the loan checks). 'pindah' is
-- JENIS_KAS_TIDAK_BOLEH here (pindah_uang records it).
-- data: {mutasi_uang: <row>, pinjaman: {id, sisa_sesudah} | null}.
CREATE OR REPLACE FUNCTION _aksi_catat_uang_pemilik(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_jenis text; v_tempat text; v_jumlah bigint; v_catatan text; v_pinjaman uuid; v_pajak text; v_masa text;
  v_t toko; v_s sesi_kas; v_p pinjaman; v_sisa bigint; v_u mutasi_uang; v_pj jsonb;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  IF _m_jenis(m, 'jenis') = 'string' AND m ->> 'jenis' IN ('beli_aset', 'jual_aset', 'penjualan', 'pelunasan_tempo',
       'pelunasan_piutang_awal', 'kas_masuk_lain', 'pengembalian', 'biaya', 'pembelian_tunai', 'prive', 'komisi_dibayar',
       'kas_keluar_lain', 'bayar_supplier', 'setor_bank', 'deposit', 'pindah') THEN   -- 'pindah': [rev 3.49]
    PERFORM _tolak('JENIS_KAS_TIDAK_BOLEH', jsonb_build_object('jenis', m ->> 'jenis'));
  END IF;
  v_jenis := _m_pilihan(m, 'jenis', true, 'jenis', ARRAY['setoran_modal', 'terima_pinjaman', 'bayar_pinjaman', 'setor_pajak']);
  v_tempat := _m_pilihan(m, 'tempat', true, 'tempat', ARRAY['laci', 'rekening', 'kas']);   -- 'kas': [rev 3.49]
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 1, 9000000000000);
  v_catatan := _m_teks(m, 'catatan', true, 'catatan', 200);
  v_pinjaman := _m_uuid(m, 'pinjaman_id', v_jenis IN ('terima_pinjaman', 'bayar_pinjaman'), 'pinjaman_id');
  IF v_pinjaman IS NOT NULL AND v_jenis NOT IN ('terima_pinjaman', 'bayar_pinjaman') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pinjaman_id'));
  END IF;
  v_pajak := _m_pilihan(m, 'jenis_pajak', v_jenis = 'setor_pajak', 'jenis_pajak',
                        ARRAY['ppn', 'pph21', 'pph23', 'pph25', 'pph29', 'pph_final_umkm', 'pph4_2', 'sanksi']);
  v_masa := _m_teks(m, 'masa', v_jenis = 'setor_pajak', 'masa', 7);
  IF v_masa IS NOT NULL AND v_masa !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'masa')); END IF;
  IF v_jenis <> 'setor_pajak' AND v_pajak IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'jenis_pajak')); END IF;
  IF v_jenis <> 'setor_pajak' AND v_masa IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'masa')); END IF;
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  IF v_tanggal < v_t.mulai_jual THEN PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_t.mulai_jual)); END IF;
  IF v_tempat = 'laci' THEN v_s := _sesi_hari_ini(ctx, v_toko); END IF;
  IF v_pinjaman IS NOT NULL THEN
    SELECT * INTO v_p FROM pinjaman WHERE id = v_pinjaman AND toko_id = v_toko FOR UPDATE;
    IF NOT FOUND THEN PERFORM _tolak('PINJAMAN_TIDAK_DITEMUKAN', jsonb_build_object('pinjaman_id', v_pinjaman)); END IF;
    IF v_p.lunas THEN PERFORM _tolak('PINJAMAN_SUDAH_LUNAS', jsonb_build_object('pinjaman_id', v_pinjaman)); END IF;
    v_sisa := _sisa_pinjaman(v_pinjaman);
    IF v_jenis = 'bayar_pinjaman' AND v_jumlah > v_sisa THEN
      PERFORM _tolak('PINJAMAN_LEBIH_BAYAR', jsonb_build_object('pinjaman_id', v_pinjaman, 'sisa', v_sisa));
    END IF;
  END IF;
  IF v_tempat = 'kas' AND v_jenis IN ('bayar_pinjaman', 'setor_pajak') THEN PERFORM _cek_saldo_kas(v_toko, v_jumlah); END IF;   -- [rev 3.49]
  v_u := _tulis_uang_pemilik(ctx, v_jenis, v_tempat, v_s.id,
           CASE WHEN v_jenis IN ('setoran_modal', 'terima_pinjaman') THEN v_jumlah ELSE -v_jumlah END,
           v_catatan, v_pinjaman, NULL, v_pajak, v_masa);
  IF v_pinjaman IS NOT NULL THEN v_pj := jsonb_build_object('id', v_pinjaman, 'sisa_sesudah', _sisa_pinjaman(v_pinjaman)); END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('mutasi_uang', _json_baris(to_jsonb(v_u)), 'pinjaman', v_pj),
                            'peringatan', '[]'::jsonb);
END $$;

-- pindah_uang [rev 3.49] (decisions 337-339): {versi, dari, ke: 'laci'|'kas'|'rekening', jumlah > 0, catatan | null}.
-- A transfer of the store's own money: one side is the office cash (kas), the other the drawer (laci) or the bank
-- account (rekening); dari = ke, or neither side kas, is MUATAN_TIDAK_VALID {kolom: 'ke'} (laci to rekening is
-- setor_bank). Roles (4.5 matrix): pemilik any direction; [rev 3.49] (decision 348) a kasir or kasir_senior only dari
-- 'laci' ke 'kas' (the cashier hands the day's office cash over from the drawer), any other direction PERAN_TIDAK_BOLEH
-- {kolom: 'dari' | 'ke', peran, toko_id} (dari judged first), before the payload's shape. The admin never touches the
-- drawer (not in the matrix).
-- Under the store lock: kas (always one side) before the store's mulai_jual is BELUM_MULAI_JUAL {mulai_jual}, as
-- rekening; a laci side needs today's open session (_sesi_hari_ini: SESI_KAS_BELUM_DIBUKA, SESI_KAS_HARI_LALU);
-- out of kas needs the balance (SALDO_KAS_KURANG {saldo, jumlah}); [rev 3.49] (decision 350) out of laci (any role, the
-- pemilik included) needs the session's expected drawer: SALDO_LACI_KURANG {saldo: _uang_seharusnya_sesi, jumlah} when
-- it holds less (exactly 0 left is allowed), before any approval is used, so a refused transfer keeps its approval;
-- then the approval.
-- [rev 3.49] (decisions 348, 351) Approval {persetujuan_id | null}: a cashier's transfer without persetujuan_id is free
-- while the store's free total of the day plus this one stays at or below toko.batas_kas_keluar_bebas. The free total
-- (sudah) is the sum of the store's laci -> kas transfers dated ctx.tanggal whose laci row carries no approval and whose
-- maker is not the store's pemilik (so: a kasir's or kasir_senior's, made without an approval); the owner's transfers
-- and the approved ones never count. Above it the transfer needs an approved, unused request of kind 'pindah_uang'
-- whose rincian is this payload without versi and persetujuan_id (_pakai_persetujuan key 'muatan', as catat_biaya's
-- 'biaya'; nilai_banding = jumlah; 30 minutes; decided by the pemilik only); without persetujuan_id
-- MUATAN_TIDAK_VALID {kolom: 'persetujuan_id', batas, jumlah, sudah} (catat_biaya's code; the screen asks the owner
-- then). A persetujuan_id a cashier sends within the free total is used too (as catat_biaya and catat_kas_keluar), and
-- that transfer is not free. The pemilik never needs one: a persetujuan_id it sends is ignored. A used approval is
-- stored on the dari (laci) row's persetujuan_id, as catat_kas_keluar stores its own.
-- [Builder decision] (decision 351) The role a transfer was made with is not stored: "made by a cashier" is read as
-- "the maker (pindah_uang.dibuat_oleh) holds no pemilik membership of the store". Only pemilik, kasir and kasir_senior
-- may write laci -> kas, so the two readings differ only for a maker whose role changed since; such a transfer then
-- still counts (the safer side).
-- Writes the pindah_uang header and its two mutasi_uang rows (jenis 'pindah', minus on dari, plus on ke, the header's
-- catatan), and one audit row.
-- [Builder decision] catatan is optional (a transfer says what it is by its two places, as setor_bank's note).
-- No reversal: a wrong transfer is undone by a transfer back.
-- data: {pindah_uang: <header row>, mutasi_uang: [<the dari row>, <the ke row>]}.
CREATE OR REPLACE FUNCTION _aksi_pindah_uang(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_peran text; v_dari text; v_ke text; v_jumlah bigint; v_catatan text; v_setuju uuid; v_t toko; v_s sesi_kas;
  v_h pindah_uang; v_a mutasi_uang; v_b mutasi_uang; v_laci bigint; v_sudah bigint;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_dari := _m_pilihan(m, 'dari', true, 'dari', ARRAY['laci', 'kas', 'rekening']);
  v_ke := _m_pilihan(m, 'ke', true, 'ke', ARRAY['laci', 'kas', 'rekening']);
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 1, 9000000000000);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  v_setuju := _m_uuid(m, 'persetujuan_id', false, 'persetujuan_id');   -- [rev 3.49] decision 348
  IF v_peran <> 'pemilik' THEN                                          -- [rev 3.49] decision 348: a cashier laci -> kas only
    IF v_dari <> 'laci' THEN
      PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'dari', 'peran', v_peran, 'toko_id', v_toko));
    END IF;
    IF v_ke <> 'kas' THEN
      PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'ke', 'peran', v_peran, 'toko_id', v_toko));
    END IF;
  ELSE
    v_setuju := NULL;
  END IF;
  IF v_dari = v_ke OR 'kas' NOT IN (v_dari, v_ke) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'ke')); END IF;
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  IF v_tanggal < v_t.mulai_jual THEN PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_t.mulai_jual)); END IF;
  IF 'laci' IN (v_dari, v_ke) THEN v_s := _sesi_hari_ini(ctx, v_toko); END IF;
  IF v_dari = 'kas' THEN PERFORM _cek_saldo_kas(v_toko, v_jumlah); END IF;
  IF v_dari = 'laci' THEN                                               -- [rev 3.49] decision 350
    v_laci := _uang_seharusnya_sesi(v_s.id);
    IF v_laci < v_jumlah THEN PERFORM _tolak('SALDO_LACI_KURANG', jsonb_build_object('saldo', v_laci, 'jumlah', v_jumlah)); END IF;
  END IF;
  IF v_peran <> 'pemilik' AND v_setuju IS NULL THEN                     -- [rev 3.49] decisions 348, 351
    SELECT coalesce(sum(h.jumlah), 0)::bigint INTO v_sudah
      FROM pindah_uang h
      JOIN mutasi_uang u ON u.pindah_uang_id = h.id AND u.tempat = 'laci'
     WHERE h.toko_id = v_toko AND h.tanggal = v_tanggal AND h.dari = 'laci' AND h.ke = 'kas' AND u.persetujuan_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM keanggotaan_toko a
                        WHERE a.pengguna_uid = h.dibuat_oleh AND a.toko_id = h.toko_id AND a.peran = 'pemilik');
    IF v_sudah + v_jumlah > v_t.batas_kas_keluar_bebas THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'persetujuan_id', 'batas', v_t.batas_kas_keluar_bebas,
        'jumlah', v_jumlah, 'sudah', v_sudah));
    END IF;
  END IF;
  IF v_setuju IS NOT NULL THEN
    PERFORM _pakai_persetujuan(ctx, v_setuju, 'pindah_uang', v_jumlah, jsonb_build_object('muatan', m - 'versi' - 'persetujuan_id'));
  END IF;
  INSERT INTO pindah_uang (id, toko_id, dari, ke, jumlah, catatan, tanggal, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, v_dari, v_ke, v_jumlah, v_catatan, v_tanggal, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_h;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama,
      pindah_uang_id)
  VALUES (gen_random_uuid(), v_toko, v_dari, CASE WHEN v_dari = 'laci' THEN v_s.id END, 'pindah', -v_jumlah, v_tanggal, v_waktu,
      NULL, NULL, NULL, NULL, v_setuju, v_catatan, false, false, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu,
      NULL, NULL, NULL, NULL, NULL, false, v_h.id)
  RETURNING * INTO v_a;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama,
      pindah_uang_id)
  VALUES (gen_random_uuid(), v_toko, v_ke, CASE WHEN v_ke = 'laci' THEN v_s.id END, 'pindah', v_jumlah, v_tanggal, v_waktu,
      NULL, NULL, NULL, NULL, NULL, v_catatan, false, false, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu,
      NULL, NULL, NULL, NULL, NULL, false, v_h.id)
  RETURNING * INTO v_b;
  PERFORM _audit(ctx, v_toko, 'pindah_uang', v_h.id::text, NULL, jsonb_build_object('dari', v_dari, 'ke', v_ke,
    'jumlah', v_jumlah, 'catatan', v_catatan, 'mutasi_uang', jsonb_build_array(v_a.id, v_b.id))
    || CASE WHEN v_setuju IS NOT NULL THEN jsonb_build_object('persetujuan_id', v_setuju) ELSE '{}'::jsonb END);
  RETURN jsonb_build_object('data', jsonb_build_object('pindah_uang', _json_baris(to_jsonb(v_h)),
    'mutasi_uang', jsonb_build_array(_json_baris(to_jsonb(v_a)), _json_baris(to_jsonb(v_b)))), 'peringatan', '[]'::jsonb);
END $$;

-- simpan_aset_tetap (8.6 (2), decision 325): {versi, aset_tetap: {id | null, nama, tanggal_perolehan,
-- harga_perolehan, kelompok_fiskal, umur_komersial_bulan, metode_fiskal, akumulasi_komersial_awal,
-- akumulasi_fiskal_awal}, bayar: {tempat, jumlah, catatan} | null}.
-- Create: tanggal_perolehan before the store's mulai_jual is an opening asset (bayar absent or null; the
-- akumulasi_* are the depreciation already taken, default 0); otherwise the asset is bought now: harga > 0,
-- akumulasi_* 0, and bayar is required with jumlah = harga_perolehan; the beli_aset row (−harga) is written in
-- the same transaction. Buildings take only 'garis_lurus'. Bad values are MUATAN_TIDAK_VALID {kolom}.
-- Edit (id given): the store's asset (ASET_TIDAK_DITEMUKAN); a key left out keeps the stored value; nama may
-- change at any time; the money fields (tanggal_perolehan, harga_perolehan, kelompok_fiskal,
-- umur_komersial_bulan, metode_fiskal, akumulasi_*) only while the asset has no money row and is not released
-- (ASET_SUDAH_DIBAYAR {aset_tetap_id, kolom}); a value equal to the stored one is no change.
-- [Builder decision] tanggal_perolehan is never after ctx.tanggal (an asset is recorded when it is owned).
-- [Builder decision] An asset without a money row is always an opening one, so an edit keeps its
-- tanggal_perolehan before mulai_jual (MUATAN_TIDAK_VALID {kolom: 'aset_tetap.tanggal_perolehan'}); bayar is
-- taken on creation only (MUATAN_TIDAK_VALID {kolom: 'bayar'} on an edit).
-- [Builder decision] umur_komersial_bulan 1..1200 (100 years).
-- data: {aset_tetap: <row>, mutasi_uang: <the beli_aset row> | null}.
CREATE OR REPLACE FUNCTION _aksi_simpan_aset_tetap(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  v_tanggal date := (ctx ->> 'tanggal')::date;
  a jsonb; v_id uuid; v_baru boolean; v_lama aset_tetap; v_n aset_tetap; v_t toko; v_s sesi_kas; v_u mutasi_uang;
  v_bayar jsonb; v_tempat text; v_bjumlah bigint; v_bcatatan text; v_awal boolean; v_kolom text; v_terkunci boolean := false;
  c_kelompok CONSTANT text[] := ARRAY['1', '2', '3', '4', 'bangunan_permanen', 'bangunan_tidak_permanen'];
  c_metode CONSTANT text[] := ARRAY['garis_lurus', 'saldo_menurun'];
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  IF _m_jenis(m, 'aset_tetap') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'aset_tetap')); END IF;
  a := m -> 'aset_tetap';
  v_id := _m_uuid(a, 'id', false, 'aset_tetap.id');
  v_baru := v_id IS NULL;
  -- 1. the payload: required on a create, optional (absent = keep) on an edit
  v_n.nama := _m_teks(a, 'nama', v_baru, 'aset_tetap.nama', 100);
  v_n.tanggal_perolehan := _m_tanggal(a, 'tanggal_perolehan', v_baru, 'aset_tetap.tanggal_perolehan');
  v_n.harga_perolehan := _m_uang(a, 'harga_perolehan', v_baru, 'aset_tetap.harga_perolehan', 0, 9000000000000);
  v_n.kelompok_fiskal := _m_pilihan(a, 'kelompok_fiskal', v_baru, 'aset_tetap.kelompok_fiskal', c_kelompok);
  v_n.umur_komersial_bulan := _m_int(a, 'umur_komersial_bulan', v_baru, 'aset_tetap.umur_komersial_bulan', 1, 1200);
  v_n.metode_fiskal := _m_pilihan(a, 'metode_fiskal', v_baru, 'aset_tetap.metode_fiskal', c_metode);
  v_n.akumulasi_komersial_awal := _m_uang(a, 'akumulasi_komersial_awal', false, 'aset_tetap.akumulasi_komersial_awal', 0, 9000000000000);
  v_n.akumulasi_fiskal_awal := _m_uang(a, 'akumulasi_fiskal_awal', false, 'aset_tetap.akumulasi_fiskal_awal', 0, 9000000000000);
  IF _m_jenis(m, 'bayar') IS NOT NULL THEN
    IF NOT v_baru OR _m_jenis(m, 'bayar') <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'bayar')); END IF;
    v_bayar := m -> 'bayar';
    v_tempat := _m_pilihan(v_bayar, 'tempat', true, 'bayar.tempat', ARRAY['laci', 'rekening']);
    v_bjumlah := _m_uang(v_bayar, 'jumlah', true, 'bayar.jumlah', 1, 9000000000000);
    v_bcatatan := _m_teks(v_bayar, 'catatan', true, 'bayar.catatan', 200);
  END IF;
  -- 2. lock, the store, the stored row
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  IF NOT v_baru THEN
    SELECT * INTO v_lama FROM aset_tetap WHERE id = v_id AND toko_id = v_toko FOR UPDATE;
    IF NOT FOUND THEN PERFORM _tolak('ASET_TIDAK_DITEMUKAN', jsonb_build_object('aset_tetap_id', v_id)); END IF;
    -- money fields only while there is no money row and the asset is not released
    v_terkunci := v_lama.tanggal_dilepas IS NOT NULL OR EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.aset_tetap_id = v_id);
    IF v_terkunci THEN
      SELECT k INTO v_kolom FROM (VALUES
          ('tanggal_perolehan', v_n.tanggal_perolehan IS NOT NULL AND v_n.tanggal_perolehan <> v_lama.tanggal_perolehan),
          ('harga_perolehan', v_n.harga_perolehan IS NOT NULL AND v_n.harga_perolehan <> v_lama.harga_perolehan),
          ('kelompok_fiskal', v_n.kelompok_fiskal IS NOT NULL AND v_n.kelompok_fiskal <> v_lama.kelompok_fiskal),
          ('umur_komersial_bulan', v_n.umur_komersial_bulan IS NOT NULL AND v_n.umur_komersial_bulan <> v_lama.umur_komersial_bulan),
          ('metode_fiskal', v_n.metode_fiskal IS NOT NULL AND v_n.metode_fiskal <> v_lama.metode_fiskal),
          ('akumulasi_komersial_awal', v_n.akumulasi_komersial_awal IS NOT NULL AND v_n.akumulasi_komersial_awal <> v_lama.akumulasi_komersial_awal),
          ('akumulasi_fiskal_awal', v_n.akumulasi_fiskal_awal IS NOT NULL AND v_n.akumulasi_fiskal_awal <> v_lama.akumulasi_fiskal_awal)
        ) AS x(k, beda) WHERE x.beda LIMIT 1;
      IF v_kolom IS NOT NULL THEN
        PERFORM _tolak('ASET_SUDAH_DIBAYAR', jsonb_build_object('aset_tetap_id', v_id, 'kolom', 'aset_tetap.' || v_kolom));
      END IF;
    END IF;
    v_n.id := v_lama.id; v_n.toko_id := v_lama.toko_id;
    v_n.nama := coalesce(v_n.nama, v_lama.nama);
    v_n.tanggal_perolehan := coalesce(v_n.tanggal_perolehan, v_lama.tanggal_perolehan);
    v_n.harga_perolehan := coalesce(v_n.harga_perolehan, v_lama.harga_perolehan);
    v_n.kelompok_fiskal := coalesce(v_n.kelompok_fiskal, v_lama.kelompok_fiskal);
    v_n.umur_komersial_bulan := coalesce(v_n.umur_komersial_bulan, v_lama.umur_komersial_bulan);
    v_n.metode_fiskal := coalesce(v_n.metode_fiskal, v_lama.metode_fiskal);
    v_n.akumulasi_komersial_awal := coalesce(v_n.akumulasi_komersial_awal, v_lama.akumulasi_komersial_awal);
    v_n.akumulasi_fiskal_awal := coalesce(v_n.akumulasi_fiskal_awal, v_lama.akumulasi_fiskal_awal);
    v_n.tanggal_dilepas := v_lama.tanggal_dilepas; v_n.harga_jual := v_lama.harga_jual;
    v_n.dibuat_pada := v_lama.dibuat_pada; v_n.dibuat_oleh := v_lama.dibuat_oleh;
  ELSE
    v_n.id := gen_random_uuid(); v_n.toko_id := v_toko;
    v_n.akumulasi_komersial_awal := coalesce(v_n.akumulasi_komersial_awal, 0);
    v_n.akumulasi_fiskal_awal := coalesce(v_n.akumulasi_fiskal_awal, 0);
    v_n.dibuat_pada := v_waktu; v_n.dibuat_oleh := v_uid;
  END IF;
  v_n.diubah_pada := v_waktu; v_n.diubah_oleh := v_uid;
  -- 3. the rules of the whole row
  IF v_n.tanggal_perolehan > v_tanggal THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'aset_tetap.tanggal_perolehan')); END IF;
  IF v_n.kelompok_fiskal LIKE 'bangunan%' AND v_n.metode_fiskal <> 'garis_lurus' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'aset_tetap.metode_fiskal'));
  END IF;
  IF v_n.akumulasi_komersial_awal > v_n.harga_perolehan THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'aset_tetap.akumulasi_komersial_awal'));
  END IF;
  IF v_n.akumulasi_fiskal_awal > v_n.harga_perolehan THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'aset_tetap.akumulasi_fiskal_awal'));
  END IF;
  v_awal := v_n.tanggal_perolehan < v_t.mulai_jual;
  IF v_baru AND NOT v_awal THEN                          -- bought now: paid in this action
    IF v_n.akumulasi_komersial_awal <> 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'aset_tetap.akumulasi_komersial_awal')); END IF;
    IF v_n.akumulasi_fiskal_awal <> 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'aset_tetap.akumulasi_fiskal_awal')); END IF;
    IF v_n.harga_perolehan = 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'aset_tetap.harga_perolehan')); END IF;
    IF v_bayar IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'bayar')); END IF;
    IF v_bjumlah <> v_n.harga_perolehan THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'bayar.jumlah')); END IF;
    IF v_tempat = 'laci' THEN v_s := _sesi_hari_ini(ctx, v_toko); END IF;   -- (ctx.tanggal >= tanggal_perolehan >= mulai_jual)
  ELSIF v_baru THEN                                      -- an opening asset: no money row
    IF v_bayar IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'bayar')); END IF;
  ELSIF NOT v_terkunci AND NOT v_awal THEN              -- an edit keeps an opening asset an opening one
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'aset_tetap.tanggal_perolehan'));
  END IF;
  -- 4. write
  IF v_baru THEN
    INSERT INTO aset_tetap (id, toko_id, nama, tanggal_perolehan, harga_perolehan, kelompok_fiskal, umur_komersial_bulan,
        metode_fiskal, akumulasi_komersial_awal, akumulasi_fiskal_awal, tanggal_dilepas, harga_jual,
        dibuat_pada, dibuat_oleh, diubah_pada, diubah_oleh)
    VALUES (v_n.id, v_n.toko_id, v_n.nama, v_n.tanggal_perolehan, v_n.harga_perolehan, v_n.kelompok_fiskal, v_n.umur_komersial_bulan,
        v_n.metode_fiskal, v_n.akumulasi_komersial_awal, v_n.akumulasi_fiskal_awal, NULL, NULL,
        v_n.dibuat_pada, v_n.dibuat_oleh, v_n.diubah_pada, v_n.diubah_oleh)
    RETURNING * INTO v_n;
  ELSE
    UPDATE aset_tetap SET nama = v_n.nama, tanggal_perolehan = v_n.tanggal_perolehan, harga_perolehan = v_n.harga_perolehan,
           kelompok_fiskal = v_n.kelompok_fiskal, umur_komersial_bulan = v_n.umur_komersial_bulan, metode_fiskal = v_n.metode_fiskal,
           akumulasi_komersial_awal = v_n.akumulasi_komersial_awal, akumulasi_fiskal_awal = v_n.akumulasi_fiskal_awal,
           diubah_pada = v_waktu, diubah_oleh = v_uid
     WHERE id = v_n.id RETURNING * INTO v_n;
  END IF;
  PERFORM _audit(ctx, v_toko, 'aset_tetap', v_n.id::text, CASE WHEN NOT v_baru THEN to_jsonb(v_lama) END, to_jsonb(v_n));
  IF v_baru AND NOT v_awal THEN
    v_u := _tulis_uang_pemilik(ctx, 'beli_aset', v_tempat, v_s.id, -v_n.harga_perolehan, v_bcatatan, NULL, v_n.id, NULL, NULL);
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('aset_tetap', _json_baris(to_jsonb(v_n)),
    'mutasi_uang', CASE WHEN v_u.id IS NOT NULL THEN _json_baris(to_jsonb(v_u)) END), 'peringatan', '[]'::jsonb);
END $$;

-- lepas_aset_tetap (8.6 (2), decision 325): {versi, aset_tetap_id, harga_jual >= 0, tempat ('laci'|'rekening',
-- required when harga_jual > 0, absent otherwise), catatan (required)}. Sets tanggal_dilepas = ctx.tanggal and
-- harga_jual, once (ASET_SUDAH_DILEPAS {tanggal_dilepas}); harga_jual > 0 writes the jual_aset row (+harga_jual).
-- [Builder decision] catatan is required also for a write-off at 0 (the reason the asset left the books); it
-- is kept on the money row, and in the audit row in either case.
-- data: {aset_tetap: <row>, mutasi_uang: <the jual_aset row> | null}.
CREATE OR REPLACE FUNCTION _aksi_lepas_aset_tetap(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_id uuid; v_harga bigint; v_tempat text; v_catatan text; v_t toko; v_s sesi_kas; v_lama aset_tetap; v_n aset_tetap; v_u mutasi_uang;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'aset_tetap_id', true, 'aset_tetap_id');
  v_harga := _m_uang(m, 'harga_jual', true, 'harga_jual', 0, 9000000000000);
  v_tempat := _m_pilihan(m, 'tempat', v_harga > 0, 'tempat', ARRAY['laci', 'rekening']);
  IF v_harga = 0 AND v_tempat IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'tempat')); END IF;
  v_catatan := _m_teks(m, 'catatan', true, 'catatan', 200);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  SELECT * INTO v_lama FROM aset_tetap WHERE id = v_id AND toko_id = v_toko FOR UPDATE;
  IF NOT FOUND THEN PERFORM _tolak('ASET_TIDAK_DITEMUKAN', jsonb_build_object('aset_tetap_id', v_id)); END IF;
  IF v_lama.tanggal_dilepas IS NOT NULL THEN
    PERFORM _tolak('ASET_SUDAH_DILEPAS', jsonb_build_object('aset_tetap_id', v_id, 'tanggal_dilepas', v_lama.tanggal_dilepas));
  END IF;
  IF v_harga > 0 THEN
    IF v_tanggal < v_t.mulai_jual THEN PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_t.mulai_jual)); END IF;
    IF v_tempat = 'laci' THEN v_s := _sesi_hari_ini(ctx, v_toko); END IF;
  END IF;
  UPDATE aset_tetap SET tanggal_dilepas = v_tanggal, harga_jual = v_harga, diubah_pada = v_waktu, diubah_oleh = ctx ->> 'uid'
   WHERE id = v_id RETURNING * INTO v_n;
  PERFORM _audit(ctx, v_toko, 'aset_tetap', v_id::text, jsonb_build_object('tanggal_dilepas', NULL, 'harga_jual', NULL),
    jsonb_build_object('tanggal_dilepas', v_tanggal, 'harga_jual', v_harga, 'catatan', v_catatan));
  IF v_harga > 0 THEN
    v_u := _tulis_uang_pemilik(ctx, 'jual_aset', v_tempat, v_s.id, v_harga, v_catatan, NULL, v_id, NULL, NULL);
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('aset_tetap', _json_baris(to_jsonb(v_n)),
    'mutasi_uang', CASE WHEN v_u.id IS NOT NULL THEN _json_baris(to_jsonb(v_u)) END), 'peringatan', '[]'::jsonb);
END $$;

-- simpan_pinjaman (8.6 (4), decision 325): {versi, pinjaman: {id | null, pemberi, tanggal, saldo_awal, catatan,
-- lunas}}. Create: pemberi and tanggal required; saldo_awal (default 0) above 0 only for a loan dated before the
-- store's mulai_jual (MUATAN_TIDAK_VALID {kolom: 'pinjaman.saldo_awal'}); lunas default false.
-- Edit (id given): the store's loan (PINJAMAN_TIDAK_DITEMUKAN); a key left out keeps the stored value (a JSON
-- null catatan clears it). lunas true only while the balance is 0 (PINJAMAN_BELUM_LUNAS {sisa}).
-- [Builder decision] tanggal is never after ctx.tanggal. saldo_awal may be corrected after repayments as long
-- as the balance stays >= 0 (PINJAMAN_LEBIH_BAYAR {sisa}: the balance the correction would leave).
-- [rev 3.45] Once the loan has a money row, its tanggal stays on its side of mulai_jual (MUATAN_TIDAK_VALID
-- {kolom: 'pinjaman.tanggal'}) and saldo_awal does not go from 0 to above 0 (MUATAN_TIDAK_VALID {kolom:
-- 'pinjaman.saldo_awal'}): money received after the first day re-dated as an opening balance would count twice.
-- data: {pinjaman: <row> + sisa}.
CREATE OR REPLACE FUNCTION _aksi_simpan_pinjaman(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  v_tanggal date := (ctx ->> 'tanggal')::date;
  p jsonb; v_id uuid; v_baru boolean; v_lama pinjaman; v_n pinjaman; v_t toko; v_lunas boolean; v_sisa bigint;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  IF _m_jenis(m, 'pinjaman') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pinjaman')); END IF;
  p := m -> 'pinjaman';
  v_id := _m_uuid(p, 'id', false, 'pinjaman.id');
  v_baru := v_id IS NULL;
  v_n.pemberi := _m_teks(p, 'pemberi', v_baru, 'pinjaman.pemberi', 100);
  v_n.tanggal := _m_tanggal(p, 'tanggal', v_baru, 'pinjaman.tanggal');
  v_n.saldo_awal := _m_uang(p, 'saldo_awal', false, 'pinjaman.saldo_awal', 0, 9000000000000);
  v_n.catatan := _m_teks(p, 'catatan', false, 'pinjaman.catatan', 200);
  v_lunas := _m_bool(p, 'lunas', 'pinjaman.lunas', NULL);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  IF NOT v_baru THEN
    SELECT * INTO v_lama FROM pinjaman WHERE id = v_id AND toko_id = v_toko FOR UPDATE;
    IF NOT FOUND THEN PERFORM _tolak('PINJAMAN_TIDAK_DITEMUKAN', jsonb_build_object('pinjaman_id', v_id)); END IF;
    v_n.id := v_lama.id; v_n.toko_id := v_lama.toko_id;
    v_n.pemberi := coalesce(v_n.pemberi, v_lama.pemberi);
    v_n.tanggal := coalesce(v_n.tanggal, v_lama.tanggal);
    v_n.saldo_awal := coalesce(v_n.saldo_awal, v_lama.saldo_awal);
    IF NOT (p ? 'catatan') THEN v_n.catatan := v_lama.catatan; END IF;
    v_n.lunas := coalesce(v_lunas, v_lama.lunas);
    v_n.dibuat_pada := v_lama.dibuat_pada; v_n.dibuat_oleh := v_lama.dibuat_oleh;
  ELSE
    v_n.id := gen_random_uuid(); v_n.toko_id := v_toko;
    v_n.saldo_awal := coalesce(v_n.saldo_awal, 0);
    v_n.lunas := coalesce(v_lunas, false);
    v_n.dibuat_pada := v_waktu; v_n.dibuat_oleh := v_uid;
  END IF;
  v_n.diubah_pada := v_waktu; v_n.diubah_oleh := v_uid;
  IF v_n.tanggal > v_tanggal THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pinjaman.tanggal')); END IF;
  IF NOT v_baru AND EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.pinjaman_id = v_id) THEN              -- [rev 3.45]
    IF (v_n.tanggal < v_t.mulai_jual) <> (v_lama.tanggal < v_t.mulai_jual) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pinjaman.tanggal'));
    END IF;
    IF v_lama.saldo_awal = 0 AND v_n.saldo_awal > 0 THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pinjaman.saldo_awal'));
    END IF;
  END IF;
  IF v_n.saldo_awal > 0 AND v_n.tanggal >= v_t.mulai_jual THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pinjaman.saldo_awal', 'mulai_jual', v_t.mulai_jual));
  END IF;
  v_sisa := v_n.saldo_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.pinjaman_id = v_n.id), 0);
  IF v_sisa < 0 THEN PERFORM _tolak('PINJAMAN_LEBIH_BAYAR', jsonb_build_object('pinjaman_id', v_n.id, 'sisa', v_sisa)); END IF;
  IF v_n.lunas AND v_sisa <> 0 THEN PERFORM _tolak('PINJAMAN_BELUM_LUNAS', jsonb_build_object('pinjaman_id', v_n.id, 'sisa', v_sisa)); END IF;
  IF v_baru THEN
    INSERT INTO pinjaman (id, toko_id, pemberi, tanggal, saldo_awal, catatan, lunas, dibuat_pada, dibuat_oleh, diubah_pada, diubah_oleh)
    VALUES (v_n.id, v_n.toko_id, v_n.pemberi, v_n.tanggal, v_n.saldo_awal, v_n.catatan, v_n.lunas,
            v_n.dibuat_pada, v_n.dibuat_oleh, v_n.diubah_pada, v_n.diubah_oleh)
    RETURNING * INTO v_n;
  ELSE
    UPDATE pinjaman SET pemberi = v_n.pemberi, tanggal = v_n.tanggal, saldo_awal = v_n.saldo_awal, catatan = v_n.catatan,
           lunas = v_n.lunas, diubah_pada = v_waktu, diubah_oleh = v_uid
     WHERE id = v_n.id RETURNING * INTO v_n;
  END IF;
  PERFORM _audit(ctx, v_toko, 'pinjaman', v_n.id::text, CASE WHEN NOT v_baru THEN to_jsonb(v_lama) END, to_jsonb(v_n));
  RETURN jsonb_build_object('data', jsonb_build_object('pinjaman', _json_baris(to_jsonb(v_n)) || jsonb_build_object('sisa', v_sisa)),
                            'peringatan', '[]'::jsonb);
END $$;

-- simpan_saldo_awal_neraca (8.6 (5), decision 325): {versi, saldo_bank >= 0, baris: [{jenis: 'piutang_lain'|
-- 'uang_muka'|'utang_lain'|'utang_pajak', nama, jumlah > 0}]}. Writes a new version (versi = the store's last + 1)
-- with its lines numbered 1..n; the highest versi counts. An empty baris is a version with the bank balance only.
-- [Builder decision] At most 200 lines (MUATAN_TIDAK_VALID {kolom: 'baris'}); nama 1..100. "While no statement
-- year is closed" (8.6 (5)) has nothing to check until the statements exist (L3+).
-- data: {saldo_awal_neraca: {id, toko_id, versi, saldo_bank, baris: [{no_baris, jenis, nama, jumlah}]}}.
CREATE OR REPLACE FUNCTION _aksi_simpan_saldo_awal_neraca(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_bank bigint; v_n int; v_e jsonb; v_l text; v_baris jsonb := '[]'; v_id uuid := gen_random_uuid(); v_versi int; v_hasil jsonb;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_bank := _m_uang(m, 'saldo_bank', true, 'saldo_bank', 0, 9000000000000);
  IF _m_jenis(m, 'baris') IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  v_n := jsonb_array_length(m -> 'baris');
  IF v_n > 200 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  FOR i IN 1..v_n LOOP
    v_e := m -> 'baris' -> (i - 1);
    v_l := 'baris[' || i || ']';
    IF jsonb_typeof(v_e) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
    v_baris := v_baris || jsonb_build_array(jsonb_build_object('no_baris', i,
      'jenis', _m_pilihan(v_e, 'jenis', true, v_l || '.jenis', ARRAY['piutang_lain', 'uang_muka', 'utang_lain', 'utang_pajak']),
      'nama', _m_teks(v_e, 'nama', true, v_l || '.nama', 100),
      'jumlah', _m_uang(v_e, 'jumlah', true, v_l || '.jumlah', 1, 9000000000000)));
  END LOOP;
  PERFORM _kunci_toko(v_toko);
  v_versi := 1 + coalesce((SELECT max(s.versi) FROM saldo_awal_neraca s WHERE s.toko_id = v_toko), 0);
  INSERT INTO saldo_awal_neraca (id, toko_id, versi, saldo_bank, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_toko, v_versi, v_bank, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  INSERT INTO posisi_awal_lain (id, saldo_awal_neraca_id, toko_id, no_baris, jenis, nama, jumlah, dibuat_pada)
  SELECT gen_random_uuid(), v_id, v_toko, (b ->> 'no_baris')::int, b ->> 'jenis', b ->> 'nama', (b ->> 'jumlah')::bigint, v_waktu
    FROM jsonb_array_elements(v_baris) AS b;
  v_hasil := jsonb_build_object('id', v_id, 'toko_id', v_toko, 'versi', v_versi, 'saldo_bank', v_bank, 'baris', v_baris);
  PERFORM _audit(ctx, v_toko, 'saldo_awal_neraca', v_id::text, NULL, v_hasil);
  RETURN jsonb_build_object('data', jsonb_build_object('saldo_awal_neraca', v_hasil), 'peringatan', '[]'::jsonb);
END $$;
