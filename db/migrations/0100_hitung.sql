-- 0100_hitung.sql: the pure calculation functions (spec 3.2-3.7, Appendix B "Pure" and "Rev 3 pure").
-- Twins of packages/hitung (TypeScript): pecah_ppn ≡ pecahPpn, bagi_proporsional ≡ bagiProporsional,
-- hitung_nota ≡ hitungNota, hitung_pembelian ≡ hitungPembelian, [rev 3.52] hitung_komisi ≡ hitungKomisi, [rev 3.53] potong_komisi ≡ potongKomisi. bagi_bulat lives in
-- 0010_dasar.sql.
--
-- Integer rules (3.6): every product is formed in numeric, never bigint; money inputs are capped at
-- 9 000 000 000 000; refusals use _tolak with the same codes and rincian as GalatHitung in TS.
-- Every input and output is the same snake_case JSON as in TS; db/tests/hitung.test.ts compares them.
-- Re-runnable: CREATE OR REPLACE only.
--
-- Parity contract (TS ≡ SQL "for every input"): the inputs are the JSON values a JS client can produce
-- (JSON.stringify of JS numbers, strings, booleans), not arbitrary JSON text. TS sees a JSON number only
-- after JSON.parse has rounded it to a double; SQL reads the exact numeric. So text that no JS number
-- serialises to differs: 1.0000000000000001 is integer 1 in TS and HARGA_TIDAK_VALID here,
-- 0.99999999999999999 is diskon 1 in TS and DISKON_TIDAK_VALID here. Money from a JS client is a safe
-- integer and serialises as plain digits, which both sides read the same. Weights (bagi_proporsional):
-- canonical decimal text (JS String(n) of a finite number, numeric::text, trailing zeros allowed) is read
-- the same on both sides; '.5', '1.', '1e2', ' 1', '+1' are outside the contract (TS refuses them,
-- PostgreSQL's numeric input reads them).
--
-- IMMUTABLE functions that raise (bagi_bulat, pecah_ppn, bagi_proporsional, hitung_nota, hitung_komisi, potong_komisi,
-- hitung_pembelian): PostgreSQL may run an IMMUTABLE call whose arguments are all constants while it
-- plans the query, also inside a CASE branch that is never taken. `SELECT CASE WHEN x > 0 THEN
-- bagi_bulat(1, 0) END FROM t` raises PT422 although x > 0 is false on every row. Rule for later
-- routines and @view SQL: never guard a refusing pure function with constant arguments by CASE, COALESCE
-- or AND/OR; use IF in PL/pgSQL or a separate statement. (The functions call _tolak, which is VOLATILE
-- and PARALLEL UNSAFE, from IMMUTABLE PARALLEL SAFE bodies; PostgreSQL allows it, and the labels are kept
-- as Appendix B asks: the result depends only on the arguments, and a refusal writes nothing.)

-- pecah_ppn(T, pajak) (3.2): {harga_jual, dpp_nilai_lain, ppn, pembulatan}.
--   pajak = {pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut} (other keys ignored).
--   urutan_coretax: HJ = bb(T·D·10000, D·10000 + N·bp); DPP = bb(HJ·N, D); PPN = bb(DPP·bp, 10000); P = T − HJ − PPN
--   urutan_brief:   PPN = bb(T·N·bp, D·10000 + N·bp); HJ = T − PPN; DPP = bb(HJ·N, D); P = 0
--   pkp false:      HJ = T, DPP = PPN = P = 0
-- T may be negative (a reversal mirrors: bagi_bulat is symmetric); |T| <= 9e12 else TOTAL_TIDAK_VALID.
-- Settings outside the 2.3.2 ranges -> PENGATURAN_PAJAK_TIDAK_DIDUKUNG.
CREATE OR REPLACE FUNCTION pecah_ppn(p_jumlah bigint, p_pajak jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  t numeric := p_jumlah;
  bp numeric;
  n numeric;
  d numeric;
  hj numeric;
  dpp numeric;
  ppn numeric;
BEGIN
  -- SPEC-QUESTION: no code is named for an amount beyond ±9e12 given to pecah_ppn; TOTAL_TIDAK_VALID (as TS).
  IF p_jumlah IS NULL OR abs(t) > 9000000000000 THEN
    PERFORM _tolak('TOTAL_TIDAK_VALID');
  END IF;
  IF jsonb_typeof(p_pajak) IS DISTINCT FROM 'object'
     OR jsonb_typeof(p_pajak->'pkp') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_pajak->'aturan_pembulatan') IS DISTINCT FROM 'string'
     OR p_pajak->>'aturan_pembulatan' NOT IN ('urutan_coretax', 'urutan_brief')
     OR jsonb_typeof(p_pajak->'tarif_ppn_bp') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_pajak->'dpp_pembilang') IS DISTINCT FROM 'number'
     OR jsonb_typeof(p_pajak->'dpp_penyebut') IS DISTINCT FROM 'number' THEN
    PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_DIDUKUNG');
  END IF;
  bp := (p_pajak->>'tarif_ppn_bp')::numeric;
  n := (p_pajak->>'dpp_pembilang')::numeric;
  d := (p_pajak->>'dpp_penyebut')::numeric;
  IF bp <> trunc(bp) OR bp < 0 OR bp > 10000
     OR n <> trunc(n) OR n < 1 OR n > 1000
     OR d <> trunc(d) OR d < n OR d > 1000 THEN
    PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_DIDUKUNG');
  END IF;

  IF NOT (p_pajak->>'pkp')::boolean THEN
    RETURN jsonb_build_object('harga_jual', p_jumlah, 'dpp_nilai_lain', 0, 'ppn', 0, 'pembulatan', 0);
  END IF;
  IF p_pajak->>'aturan_pembulatan' = 'urutan_coretax' THEN
    hj := bagi_bulat(t * d * 10000, d * 10000 + n * bp);
    dpp := bagi_bulat(hj * n, d);
    ppn := bagi_bulat(dpp * bp, 10000);
    RETURN jsonb_build_object('harga_jual', hj::bigint, 'dpp_nilai_lain', dpp::bigint, 'ppn', ppn::bigint,
                              'pembulatan', (t - hj - ppn)::bigint);
  END IF;
  ppn := bagi_bulat(t * n * bp, d * 10000 + n * bp);
  hj := t - ppn;
  dpp := bagi_bulat(hj * n, d);
  RETURN jsonb_build_object('harga_jual', hj::bigint, 'dpp_nilai_lain', dpp::bigint, 'ppn', ppn::bigint,
                            'pembulatan', 0);
END $$;

-- bagi_proporsional(jumlah, bobot[]) (3.6): weights >= 0 with at most 8 decimals, scaled to integers
-- ×10^8 first so the floor is exact; share_i = floor(jumlah·w_i / Σw) (product in numeric); the
-- leftover jumlah − Σ share goes to the largest weight (ties: lowest index). Σ result = jumlah.
-- jumlah 0..9e12; all weights 0 only with jumlah 0. Anything else -> MUATAN_TIDAK_VALID (as TS).
-- The check is on the value, so trailing zeros pass ('3.57200000', the numeric(22,8) bobot text); TS
-- accepts the same text. 8 decimals hold a fractional qty_dasar (3 decimals) times a 5-decimal volume
-- exactly (spec rev 3.4: meter items in tenths, 12.3 #19); one scale for every weight, so a weight
-- with 5 decimals gets the same share as before.
CREATE OR REPLACE FUNCTION bagi_proporsional(p_jumlah bigint, p_bobot numeric[]) RETURNS bigint[]
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  w numeric[] := '{}';
  v numeric;
  total numeric := 0;
  hasil bigint[] := '{}';
  sisa numeric;
  i_maks int := 1;
  k int := 0;
BEGIN
  IF p_jumlah IS NULL OR p_jumlah < 0 OR p_jumlah > 9000000000000
     OR p_bobot IS NULL OR coalesce(array_ndims(p_bobot), 0) <> 1 THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  FOREACH v IN ARRAY p_bobot LOOP
    k := k + 1;
    IF v IS NULL OR v < 0 OR v >= 100000000000000000 OR v * 100000000 <> trunc(v * 100000000) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID');
    END IF;
    w[k] := v * 100000000;
    total := total + w[k];
    IF w[k] > w[i_maks] THEN i_maks := k; END IF;
  END LOOP;
  IF total = 0 THEN
    IF p_jumlah <> 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID'); END IF;
    RETURN array_fill(0::bigint, ARRAY[k]);
  END IF;
  sisa := p_jumlah;
  FOR i IN 1..k LOOP
    hasil[i] := div(p_jumlah::numeric * w[i], total);   -- both >= 0: div is floor
    sisa := sisa - hasil[i];
  END LOOP;
  hasil[i_maks] := hasil[i_maks] + sisa;
  RETURN hasil;
END $$;

-- hitung_nota(masukan) (3.3-3.6 algorithm, steps 1-7). Input and output as in 3.6:
--   {pajak: {pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut, dasar_ppn_faktur,
--            dasar_ppn_eceran}, jenis_nota: 'eceran'|'faktur_pajak', baris: [{qty, harga_satuan}],
--    diskon, ongkir}
-- Check order (identical in TS): pajak, dasar_ppn_faktur, dasar_ppn_eceran (PENGATURAN_PAJAK_TIDAK_DIDUKUNG),
-- jenis_nota (MUATAN_TIDAK_VALID), baris (MUATAN_TIDAK_VALID / BARIS_KOSONG / BARIS_TERLALU_BANYAK), per
-- line qty then harga_satuan ({baris: i}), diskon, ongkir, line and subtotal caps (TOTAL_TIDAK_VALID),
-- diskon <= subtotal (DISKON_TIDAK_VALID), 0 < total <= 9e12 (TOTAL_TIDAK_VALID), PECAHAN_NEGATIF.
CREATE OR REPLACE FUNCTION hitung_nota(p_masukan jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  v_pajak jsonb;
  v_dasar text;
  v_baris jsonb;
  v_n int;
  v_b jsonb;
  v_qty numeric[] := '{}';
  v_harga numeric[] := '{}';
  v_bruto numeric[] := '{}';
  v_bagian bigint[];
  v_jumlah numeric[] := '{}';
  v_hj numeric[] := '{}';
  v_dpp numeric[] := '{}';
  v_ppn numeric[] := '{}';
  v_pb numeric[] := '{}';
  v_x numeric;
  v_diskon numeric;
  v_ongkir numeric;
  v_subtotal numeric := 0;
  v_total numeric;
  v_m int;
  v_k int;
  v_s jsonb;
  v_sum_hj numeric := 0;
  v_sum_dpp numeric := 0;
  v_sum_ppn numeric := 0;
  v_sum_pb numeric := 0;
  v_hasil jsonb := '[]';
BEGIN
  IF jsonb_typeof(p_masukan) IS DISTINCT FROM 'object' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  -- Settings first (they come from the database). pecah_ppn(0, …) validates the five split keys.
  v_pajak := p_masukan->'pajak';
  PERFORM pecah_ppn(0, v_pajak);
  IF jsonb_typeof(v_pajak->'dasar_ppn_faktur') IS DISTINCT FROM 'string'
     OR v_pajak->>'dasar_ppn_faktur' NOT IN ('per_baris', 'total')
     OR jsonb_typeof(v_pajak->'dasar_ppn_eceran') IS DISTINCT FROM 'string'
     OR v_pajak->>'dasar_ppn_eceran' NOT IN ('per_baris', 'total') THEN
    PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_DIDUKUNG');
  END IF;
  IF jsonb_typeof(p_masukan->'jenis_nota') IS DISTINCT FROM 'string'
     OR p_masukan->>'jenis_nota' NOT IN ('eceran', 'faktur_pajak') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  v_dasar := CASE p_masukan->>'jenis_nota' WHEN 'faktur_pajak' THEN v_pajak->>'dasar_ppn_faktur'
                                           ELSE v_pajak->>'dasar_ppn_eceran' END;

  -- 1. Validate.
  v_baris := p_masukan->'baris';
  IF jsonb_typeof(v_baris) IS DISTINCT FROM 'array' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  v_n := jsonb_array_length(v_baris);
  IF v_n = 0 THEN PERFORM _tolak('BARIS_KOSONG'); END IF;
  IF v_n > 150 THEN PERFORM _tolak('BARIS_TERLALU_BANYAK'); END IF;
  FOR i IN 1..v_n LOOP
    v_b := v_baris->(i - 1);
    IF jsonb_typeof(v_b) = 'object' AND jsonb_typeof(v_b->'qty') = 'string'
       AND (v_b->>'qty') ~ '^[0-9]{1,11}(\.[0-9]{1,3})?$' THEN
      v_x := (v_b->>'qty')::numeric * 1000;
    ELSE
      v_x := NULL;
    END IF;
    IF v_x IS NULL OR v_x <= 0 THEN
      PERFORM _tolak('QTY_TIDAK_VALID', jsonb_build_object('baris', i));
    END IF;
    v_qty[i] := v_x;
    IF jsonb_typeof(v_b) = 'object' AND jsonb_typeof(v_b->'harga_satuan') = 'number' THEN
      v_x := (v_b->>'harga_satuan')::numeric;
    ELSE
      v_x := NULL;
    END IF;
    IF v_x IS NULL OR v_x <> trunc(v_x) OR v_x < 0 OR v_x > 9000000000000 THEN
      PERFORM _tolak('HARGA_TIDAK_VALID', jsonb_build_object('baris', i));
    END IF;
    v_harga[i] := v_x;
  END LOOP;
  v_diskon := CASE WHEN jsonb_typeof(p_masukan->'diskon') = 'number' THEN (p_masukan->>'diskon')::numeric END;
  IF v_diskon IS NULL OR v_diskon <> trunc(v_diskon) OR v_diskon < 0 OR v_diskon > 9000000000000 THEN
    PERFORM _tolak('DISKON_TIDAK_VALID');
  END IF;
  v_ongkir := CASE WHEN jsonb_typeof(p_masukan->'ongkir') = 'number' THEN (p_masukan->>'ongkir')::numeric END;
  IF v_ongkir IS NULL OR v_ongkir <> trunc(v_ongkir) OR v_ongkir < 0 OR v_ongkir > 9000000000000 THEN
    PERFORM _tolak('ONGKIR_TIDAK_VALID');
  END IF;

  -- 2. bruto_i = bb(qty_milli · harga_satuan, 1000); subtotal = Σ bruto.
  FOR i IN 1..v_n LOOP
    v_bruto[i] := bagi_bulat(v_qty[i] * v_harga[i], 1000);
    -- SPEC-QUESTION: no code is named for a line or subtotal above 9e12; TOTAL_TIDAK_VALID (as TS).
    IF v_bruto[i] > 9000000000000 THEN PERFORM _tolak('TOTAL_TIDAK_VALID'); END IF;
    v_subtotal := v_subtotal + v_bruto[i];
  END LOOP;
  IF v_subtotal > 9000000000000 THEN PERFORM _tolak('TOTAL_TIDAK_VALID'); END IF;

  -- 3. Discount shares (3.4). The jumlah_i < 0 refusal below is reachable with 0 <= D <= ΣG: the
  -- leftover (up to n − 1) all goes to the largest line (G = [1,1,1], D = 2 -> line 1 jumlah −1).
  -- SPEC-QUESTION (3.4): spread the leftover by largest remainder, or cap each share at G_i? Same as TS.
  IF v_diskon > v_subtotal THEN PERFORM _tolak('DISKON_TIDAK_VALID'); END IF;
  v_bagian := bagi_proporsional(v_diskon::bigint, v_bruto);
  FOR i IN 1..v_n LOOP
    v_jumlah[i] := v_bruto[i] - v_bagian[i];
    IF v_jumlah[i] < 0 THEN PERFORM _tolak('DISKON_TIDAK_VALID'); END IF;
  END LOOP;

  -- 5. total = subtotal − diskon + ongkir, > 0.
  v_total := v_subtotal - v_diskon + v_ongkir;
  IF v_total <= 0 OR v_total > 9000000000000 THEN PERFORM _tolak('TOTAL_TIDAK_VALID'); END IF;

  -- 4. The ongkir line (3.5), last.
  v_m := v_n;
  IF v_ongkir > 0 THEN
    v_m := v_n + 1;
    v_jumlah[v_m] := v_ongkir;
  END IF;

  -- 6. Split per 3.3.
  FOR i IN 1..v_m LOOP
    v_s := pecah_ppn(v_jumlah[i]::bigint, v_pajak);
    v_hj[i] := (v_s->>'harga_jual')::numeric;
    v_dpp[i] := (v_s->>'dpp_nilai_lain')::numeric;
    v_ppn[i] := (v_s->>'ppn')::numeric;
    v_pb[i] := (v_s->>'pembulatan')::numeric;
    v_sum_hj := v_sum_hj + v_hj[i];
    v_sum_dpp := v_sum_dpp + v_dpp[i];
    v_sum_ppn := v_sum_ppn + v_ppn[i];
    v_sum_pb := v_sum_pb + v_pb[i];
  END LOOP;
  IF v_dasar = 'total' THEN
    -- Largest line (largest jumlah, ties: lowest no_baris; the ongkir line counts) takes the differences.
    v_k := 1;
    FOR i IN 2..v_m LOOP
      IF v_jumlah[i] > v_jumlah[v_k] THEN v_k := i; END IF;
    END LOOP;
    v_s := pecah_ppn(v_total::bigint, v_pajak);
    v_hj[v_k] := v_hj[v_k] + ((v_s->>'harga_jual')::numeric - v_sum_hj);
    v_dpp[v_k] := v_dpp[v_k] + ((v_s->>'dpp_nilai_lain')::numeric - v_sum_dpp);
    v_ppn[v_k] := v_ppn[v_k] + ((v_s->>'ppn')::numeric - v_sum_ppn);
    v_pb[v_k] := v_pb[v_k] + ((v_s->>'pembulatan')::numeric - v_sum_pb);
    IF v_hj[v_k] < 0 OR v_dpp[v_k] < 0 OR v_ppn[v_k] < 0 THEN
      PERFORM _tolak('PECAHAN_NEGATIF', jsonb_build_object('no_baris', v_k, 'harga_jual', v_hj[v_k]::bigint,
        'dpp_nilai_lain', v_dpp[v_k]::bigint, 'ppn', v_ppn[v_k]::bigint));
    END IF;
    v_sum_hj := (v_s->>'harga_jual')::numeric;
    v_sum_dpp := (v_s->>'dpp_nilai_lain')::numeric;
    v_sum_ppn := (v_s->>'ppn')::numeric;
    v_sum_pb := (v_s->>'pembulatan')::numeric;
  END IF;

  -- 7. Nota = Σ lines; the identity.
  IF v_sum_hj + v_sum_ppn + v_sum_pb <> v_total THEN
    RAISE EXCEPTION 'hitung_nota: harga_jual + ppn + pembulatan <> total (bug)';
  END IF;
  FOR i IN 1..v_m LOOP
    v_hasil := v_hasil || jsonb_build_array(jsonb_build_object(
      'no_baris', i,
      'jenis_baris', CASE WHEN i > v_n THEN 'ongkir' ELSE 'barang' END,
      'qty', CASE WHEN i > v_n THEN '1.000' ELSE ((v_qty[i] / 1000)::numeric(14,3))::text END,
      'harga_satuan', CASE WHEN i > v_n THEN v_ongkir ELSE v_harga[i] END::bigint,
      'bruto', CASE WHEN i > v_n THEN v_ongkir ELSE v_bruto[i] END::bigint,
      'diskon_bagian', CASE WHEN i > v_n THEN 0 ELSE v_bagian[i] END::bigint,
      'jumlah', v_jumlah[i]::bigint,
      'harga_jual', v_hj[i]::bigint,
      'dpp_nilai_lain', v_dpp[i]::bigint,
      'ppn', v_ppn[i]::bigint,
      'pembulatan', v_pb[i]::bigint));
  END LOOP;
  RETURN jsonb_build_object(
    'subtotal', v_subtotal::bigint, 'diskon', v_diskon::bigint, 'ongkir', v_ongkir::bigint,
    'total', v_total::bigint, 'harga_jual', v_sum_hj::bigint, 'dpp_nilai_lain', v_sum_dpp::bigint,
    'ppn', v_sum_ppn::bigint, 'pembulatan', v_sum_pb::bigint, 'baris', v_hasil);
END $$;

-- hitung_pembelian(masukan) (3.7, 4.6 step 10). [Builder decision: the spec fixes the arithmetic but
-- not the JSON shape; it mirrors hitung_nota.] Input:
--   {pajak: {pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut}  -- the buying store's
--            row on tanggal_nota (or its earliest row), pkp = pkp_pembeli
--    supplier_pkp: bool, harga_termasuk_ppn: bool,
--    baris: [{qty: '80', isi: '1.000', harga_satuan: 209000}]}
-- Per line: qty_milli_dasar = qty_milli·isi_milli/1000 (exact, else QTY_TIDAK_VALID);
--   jumlah L = bb(qty_milli·harga_satuan, 1000); split per the 3.7 table; payable = HJ + PPN + P;
--   dasar_biaya = HJ when ppn_dapat_dikreditkan (supplier_pkp AND pkp) else payable;
--   biaya_satuan = bb(dasar_biaya·1000, qty_milli_dasar);
--   pembulatan_nilai = dasar_biaya − bb(qty_milli_dasar·biaya_satuan, 1000).
-- Output: {ppn_dapat_dikreditkan, harga_jual, dpp_nilai_lain, ppn, pembulatan_pajak, total, dasar_biaya,
--   nilai_stok, pembulatan_nilai, baris: [{no_baris, qty, isi, qty_dasar, harga_satuan, jumlah, harga_jual,
--   dpp_nilai_lain, ppn, pembulatan, dasar_biaya, biaya_satuan, pembulatan_nilai}]}.
-- total <= 0 or > 9e12 -> TOTAL_TIDAK_VALID.
CREATE OR REPLACE FUNCTION hitung_pembelian(p_masukan jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  v_pajak jsonb;
  v_sup boolean;
  v_incl boolean;
  v_kredit boolean;
  v_baris jsonb;
  v_n int;
  v_b jsonb;
  v_rincian jsonb;
  v_q numeric;
  v_isi numeric;
  v_h numeric;
  v_qd numeric;
  v_l numeric;
  v_s jsonb;
  v_hj numeric;
  v_dpp numeric;
  v_ppn numeric;
  v_pb numeric;
  v_bayar numeric;
  v_dasar numeric;
  v_satuan numeric;
  v_nilai numeric;
  t_hj numeric := 0;
  t_dpp numeric := 0;
  t_ppn numeric := 0;
  t_pb numeric := 0;
  t_total numeric := 0;
  t_dasar numeric := 0;
  t_stok numeric := 0;
  v_hasil jsonb := '[]';
BEGIN
  IF jsonb_typeof(p_masukan) IS DISTINCT FROM 'object' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  v_pajak := p_masukan->'pajak';
  PERFORM pecah_ppn(0, v_pajak);
  IF jsonb_typeof(p_masukan->'supplier_pkp') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(p_masukan->'harga_termasuk_ppn') IS DISTINCT FROM 'boolean' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  v_sup := (p_masukan->>'supplier_pkp')::boolean;
  v_incl := (p_masukan->>'harga_termasuk_ppn')::boolean;
  v_baris := p_masukan->'baris';
  IF jsonb_typeof(v_baris) IS DISTINCT FROM 'array' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  v_n := jsonb_array_length(v_baris);
  IF v_n = 0 THEN PERFORM _tolak('BARIS_KOSONG'); END IF;
  IF v_n > 150 THEN PERFORM _tolak('BARIS_TERLALU_BANYAK'); END IF;
  v_kredit := v_sup AND (v_pajak->>'pkp')::boolean;

  FOR i IN 1..v_n LOOP
    v_b := v_baris->(i - 1);
    v_rincian := jsonb_build_object('baris', i);
    -- qty, then isi, then harga_satuan (the TS order).
    v_q := CASE WHEN jsonb_typeof(v_b) = 'object' AND jsonb_typeof(v_b->'qty') = 'string'
                     AND (v_b->>'qty') ~ '^[0-9]{1,11}(\.[0-9]{1,3})?$'
                THEN (v_b->>'qty')::numeric * 1000 END;
    IF v_q IS NULL OR v_q <= 0 THEN PERFORM _tolak('QTY_TIDAK_VALID', v_rincian); END IF;
    v_isi := CASE WHEN jsonb_typeof(v_b->'isi') = 'string'
                       AND (v_b->>'isi') ~ '^[0-9]{1,11}(\.[0-9]{1,3})?$'
                  THEN (v_b->>'isi')::numeric * 1000 END;
    IF v_isi IS NULL OR v_isi <= 0 THEN PERFORM _tolak('SATUAN_TIDAK_VALID', v_rincian); END IF;
    v_h := CASE WHEN jsonb_typeof(v_b->'harga_satuan') = 'number' THEN (v_b->>'harga_satuan')::numeric END;
    IF v_h IS NULL OR v_h <> trunc(v_h) OR v_h < 0 OR v_h > 9000000000000 THEN
      PERFORM _tolak('HARGA_TIDAK_VALID', v_rincian);
    END IF;
    -- qty_dasar = qty × isi, exact to 3 decimals (4.6 step 9), within numeric(14,3).
    -- SPEC-QUESTION: no code is named for a qty × isi with more than 3 decimals; QTY_TIDAK_VALID (as TS).
    IF mod(v_q * v_isi, 1000) <> 0 THEN PERFORM _tolak('QTY_TIDAK_VALID', v_rincian); END IF;
    v_qd := div(v_q * v_isi, 1000);
    IF v_qd > 99999999999999 THEN PERFORM _tolak('QTY_TIDAK_VALID', v_rincian); END IF;
    v_l := bagi_bulat(v_q * v_h, 1000);
    IF v_l > 9000000000000 THEN PERFORM _tolak('TOTAL_TIDAK_VALID', v_rincian); END IF;

    -- The 3.7 line table.
    IF NOT v_sup THEN
      v_hj := v_l; v_dpp := 0; v_ppn := 0; v_pb := 0;
    ELSIF v_incl THEN
      -- A non-PKP buyer still pays the supplier's PPN: split with pkp = true.
      v_s := pecah_ppn(v_l::bigint, jsonb_set(v_pajak, '{pkp}', 'true'::jsonb));
      v_hj := (v_s->>'harga_jual')::numeric;
      v_dpp := (v_s->>'dpp_nilai_lain')::numeric;
      v_ppn := (v_s->>'ppn')::numeric;
      v_pb := (v_s->>'pembulatan')::numeric;
    ELSE
      v_hj := v_l;
      v_dpp := bagi_bulat(v_l * (v_pajak->>'dpp_pembilang')::numeric, (v_pajak->>'dpp_penyebut')::numeric);
      v_ppn := bagi_bulat(v_dpp * (v_pajak->>'tarif_ppn_bp')::numeric, 10000);
      v_pb := 0;
    END IF;
    v_bayar := v_hj + v_ppn + v_pb;
    v_dasar := CASE WHEN v_kredit THEN v_hj ELSE v_bayar END;
    v_satuan := bagi_bulat(v_dasar * 1000, v_qd);
    v_nilai := bagi_bulat(v_qd * v_satuan, 1000);
    t_hj := t_hj + v_hj;
    t_dpp := t_dpp + v_dpp;
    t_ppn := t_ppn + v_ppn;
    t_pb := t_pb + v_pb;
    t_total := t_total + v_bayar;
    t_dasar := t_dasar + v_dasar;
    t_stok := t_stok + v_nilai;
    v_hasil := v_hasil || jsonb_build_array(jsonb_build_object(
      'no_baris', i,
      'qty', ((v_q / 1000)::numeric(14,3))::text,
      'isi', ((v_isi / 1000)::numeric(14,3))::text,
      'qty_dasar', ((v_qd / 1000)::numeric(14,3))::text,
      'harga_satuan', v_h::bigint,
      'jumlah', v_l::bigint,
      'harga_jual', v_hj::bigint,
      'dpp_nilai_lain', v_dpp::bigint,
      'ppn', v_ppn::bigint,
      'pembulatan', v_pb::bigint,
      'dasar_biaya', v_dasar::bigint,
      'biaya_satuan', v_satuan::bigint,
      'pembulatan_nilai', (v_dasar - v_nilai)::bigint));
  END LOOP;
  IF t_total <= 0 OR t_total > 9000000000000 THEN PERFORM _tolak('TOTAL_TIDAK_VALID'); END IF;
  RETURN jsonb_build_object(
    'ppn_dapat_dikreditkan', v_kredit,
    'harga_jual', t_hj::bigint, 'dpp_nilai_lain', t_dpp::bigint, 'ppn', t_ppn::bigint,
    'pembulatan_pajak', t_pb::bigint, 'total', t_total::bigint, 'dasar_biaya', t_dasar::bigint,
    'nilai_stok', t_stok::bigint, 'pembulatan_nilai', (t_dasar - t_stok)::bigint, 'baris', v_hasil);
END $$;

-- hitung_komisi(masukan) (3.6 [rev 3.52], decisions 383, 387, 388): the commission of a nota, the price difference
-- between what the buyer pays and the recipient's own tier price. Input:
--   {pajak: {pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut} (hitung_nota's object; other keys
--    ignored), selisih_penuh: bool (pengaturan_pajak.komisi_selisih_penuh),
--    baris: [{jumlah, qty, harga_dasar}]}  -- the goods lines only, in nota order: jumlah = the line's net amount of
--    hitung_nota (after its share of the nota discount), qty its quantity text, harga_dasar the recipient's price of
--    that selling unit (whole rupiah) or null (the unit has no price at all: no difference on that line).
-- Per line dasar_i = bb(qty_milli·harga_dasar, 1000), exactly as a line's bruto; dasar_i = jumlah_i when harga_dasar is
-- null. selisih = Σ (jumlah_i − dasar_i), netted over the nota (a line below the recipient's price reduces it).
-- komisi = 0 when selisih <= 0; else selisih when selisih_penuh or not pkp; else pecah_ppn(selisih, pajak).harga_jual
-- (the difference without its PPN, which stays with the store). Output {selisih, komisi}.
-- Check order (identical in TS): object (MUATAN_TIDAK_VALID), pajak (PENGATURAN_PAJAK_TIDAK_DIDUKUNG), selisih_penuh
-- (MUATAN_TIDAK_VALID), baris (MUATAN_TIDAK_VALID / BARIS_KOSONG / BARIS_TERLALU_BANYAK), per line jumlah
-- (MUATAN_TIDAK_VALID {baris: i}), qty (QTY_TIDAK_VALID {baris: i}), harga_dasar (HARGA_TIDAK_VALID {baris: i}); then
-- a dasar_i above 9e12 or Σ jumlah above 9e12 (TOTAL_TIDAK_VALID).
CREATE OR REPLACE FUNCTION hitung_komisi(p_masukan jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE
  v_pajak jsonb;
  v_baris jsonb;
  v_b jsonb;
  v_n int;
  v_jumlah numeric[] := '{}';
  v_qty numeric[] := '{}';
  v_dasar numeric[] := '{}';
  v_x numeric;
  v_sum numeric := 0;
  v_selisih numeric := 0;
  v_komisi numeric := 0;
BEGIN
  IF jsonb_typeof(p_masukan) IS DISTINCT FROM 'object' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  v_pajak := p_masukan->'pajak';
  PERFORM pecah_ppn(0, v_pajak);
  IF jsonb_typeof(p_masukan->'selisih_penuh') IS DISTINCT FROM 'boolean' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  v_baris := p_masukan->'baris';
  IF jsonb_typeof(v_baris) IS DISTINCT FROM 'array' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID');
  END IF;
  v_n := jsonb_array_length(v_baris);
  IF v_n = 0 THEN PERFORM _tolak('BARIS_KOSONG'); END IF;
  IF v_n > 150 THEN PERFORM _tolak('BARIS_TERLALU_BANYAK'); END IF;
  FOR i IN 1..v_n LOOP
    v_b := v_baris->(i - 1);
    IF jsonb_typeof(v_b) = 'object' AND jsonb_typeof(v_b->'jumlah') = 'number' THEN
      v_x := (v_b->>'jumlah')::numeric;
    ELSE
      v_x := NULL;
    END IF;
    IF v_x IS NULL OR v_x <> trunc(v_x) OR v_x < 0 OR v_x > 9000000000000 THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('baris', i));
    END IF;
    v_jumlah[i] := v_x;
    IF jsonb_typeof(v_b) = 'object' AND jsonb_typeof(v_b->'qty') = 'string'
       AND (v_b->>'qty') ~ '^[0-9]{1,11}(\.[0-9]{1,3})?$' THEN
      v_x := (v_b->>'qty')::numeric * 1000;
    ELSE
      v_x := NULL;
    END IF;
    IF v_x IS NULL OR v_x <= 0 THEN
      PERFORM _tolak('QTY_TIDAK_VALID', jsonb_build_object('baris', i));
    END IF;
    v_qty[i] := v_x;
    -- harga_dasar: a whole number 0..9e12, or null / absent (no price: dasar = jumlah)
    IF jsonb_typeof(v_b->'harga_dasar') IS NULL OR jsonb_typeof(v_b->'harga_dasar') = 'null' THEN
      v_dasar[i] := NULL;
    ELSE
      IF jsonb_typeof(v_b->'harga_dasar') = 'number' THEN
        v_x := (v_b->>'harga_dasar')::numeric;
      ELSE
        v_x := NULL;
      END IF;
      IF v_x IS NULL OR v_x <> trunc(v_x) OR v_x < 0 OR v_x > 9000000000000 THEN
        PERFORM _tolak('HARGA_TIDAK_VALID', jsonb_build_object('baris', i));
      END IF;
      v_dasar[i] := v_x;
    END IF;
  END LOOP;
  FOR i IN 1..v_n LOOP
    IF v_dasar[i] IS NULL THEN
      v_dasar[i] := v_jumlah[i];
    ELSE
      v_dasar[i] := bagi_bulat(v_qty[i] * v_dasar[i], 1000);
      -- SPEC-QUESTION: no code is named for a recipient's line price above 9e12; TOTAL_TIDAK_VALID (as TS).
      IF v_dasar[i] > 9000000000000 THEN PERFORM _tolak('TOTAL_TIDAK_VALID'); END IF;
    END IF;
    v_sum := v_sum + v_jumlah[i];
    v_selisih := v_selisih + (v_jumlah[i] - v_dasar[i]);
  END LOOP;
  IF v_sum > 9000000000000 THEN PERFORM _tolak('TOTAL_TIDAK_VALID'); END IF;
  IF v_selisih > 0 THEN
    IF (p_masukan->>'selisih_penuh')::boolean OR NOT (v_pajak->>'pkp')::boolean THEN
      v_komisi := v_selisih;
    ELSE
      v_komisi := (pecah_ppn(v_selisih::bigint, v_pajak)->>'harga_jual')::numeric;
    END IF;
  END IF;
  RETURN jsonb_build_object('selisih', v_selisih::bigint, 'komisi', v_komisi::bigint);
END $$;

-- potong_komisi(bruto, dasar_persen, tarif_bp) (3.6 [rev 3.53], decision 390): the PPh 21 withheld from a commission
-- payment and what the recipient receives: pph21 = bb(bruto · dasar_persen · tarif_bp, 1,000,000) (dasar_persen in
-- percent, tarif_bp in basis points: 50 % × 5 % = 2.5 %), neto = bruto − pph21. Output {pph21, neto}.
-- Check order (identical in TS potongKomisi): bruto NULL or outside 0..9e12 KOMISI_TIDAK_VALID; dasar_persen outside
-- 0..100 or tarif_bp outside 0..10000 (or NULL) PENGATURAN_PAJAK_TIDAK_DIDUKUNG. Fixtures: (10,000, 50, 500) -> 250 /
-- 9,750; (11,100, 50, 500) -> 277.5 rounds half up to 278 / 10,822; (1, 50, 500) -> 0 / 1; tarif 0 -> 0.
CREATE OR REPLACE FUNCTION potong_komisi(p_bruto bigint, p_dasar_persen int, p_tarif_bp int) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE v_pph numeric;
BEGIN
  IF p_bruto IS NULL OR p_bruto < 0 OR p_bruto > 9000000000000 THEN PERFORM _tolak('KOMISI_TIDAK_VALID'); END IF;
  IF p_dasar_persen IS NULL OR p_dasar_persen NOT BETWEEN 0 AND 100 OR p_tarif_bp IS NULL OR p_tarif_bp NOT BETWEEN 0 AND 10000 THEN
    PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_DIDUKUNG');
  END IF;
  v_pph := bagi_bulat(p_bruto::numeric * p_dasar_persen * p_tarif_bp, 1000000);
  RETURN jsonb_build_object('pph21', v_pph::bigint, 'neto', (p_bruto - v_pph)::bigint);
END $$;
