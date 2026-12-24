-- 0420_aksi_master.sql: the master-data actions of milestone 1b (spec 4.5, 2.3.1-2.3.12, 3.1, 7.4).
--   simpan_toko, tambah_pengaturan_pajak                      Pengaturan
--   ubah_keanggotaan, simpan_pengguna, simpan_pin, catat_coba_pin   users, membership and the PIN phase
--   simpan_barang, ubah_harga, impor_barang                    Barang (template v5)
--   simpan_pelanggan, simpan_syarat_pelanggan, impor_pelanggan Pelanggan (template v4)
--   [rev 3.52] simpan_proyek                                   Proyek (the projects, decision 385)
-- Conventions of this file (each a [Builder decision]):
--   * A form action (simpan_*) updates an existing record by key presence: a key that is absent keeps the
--     stored value, a key present with JSON null clears a nullable column (and is refused for a required
--     one). An insert takes the 2.3 defaults for absent keys.
--   * A record is written only when a value changes, so a repeated call changes nothing (no audit row, no
--     diubah_pada); every change logs the full before/after row (4.3 _audit).
--   * Answers carry rows through _json_baris (instants by _iso, quantities as strings).
--   * Customers, users and the PIN rows are global rows: their audit entries carry toko_id NULL (4.3
--     "global actions"); the store a PIN try ran in is kept inside the entry (sesudah.toko_id).
-- Re-runnable: CREATE OR REPLACE FUNCTION only.

-- Small helpers ---------------------------------------------------------------------------------------

-- A warning entry of the answer envelope (4.2).
CREATE OR REPLACE FUNCTION _peringatan(p_kode text, p_rincian jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_build_object('kode', p_kode, 'pesan', pesan_kode(p_kode), 'rincian', p_rincian)
$$;

-- One row error of an import (4.5 "Imports"): {lembar, baris, kolom, kode, pesan}.
CREATE OR REPLACE FUNCTION _galat_baris(p_lembar text, p_baris int, p_kolom text, p_kode text, p_sebab text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT jsonb_build_object('lembar', p_lembar, 'baris', p_baris, 'kolom', p_kolom, 'kode', p_kode,
    'pesan', coalesce(pesan_kode(p_kode), p_kode) || coalesce(' (' || p_sebab || ')', ''))
$$;

-- A spreadsheet cell as trimmed text (spaces, tabs, line breaks and U+00A0 around it), NULL when blank.
-- Numbers and booleans give their JSON text. Never raises.
CREATE OR REPLACE FUNCTION _sel(r jsonb, k text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN jsonb_typeof(r -> k) IN ('string', 'number', 'boolean')
              THEN nullif(btrim(r ->> k, E' \t\r\n '), '') END
$$;

-- Ya/Tidak (without case, trimmed): true / false; NULL for a blank cell; raises nothing, so the caller
-- tells a wrong value from a blank one by _sel().
CREATE OR REPLACE FUNCTION _ya_tidak(p text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE lower(p) WHEN 'ya' THEN true WHEN 'tidak' THEN false END
$$;

-- The CONTOH example-row rule (4.5): a code or a name that starts with CONTOH (without case, after trim),
-- or a note that contains the exact text 'CONTOH - hapus'.
CREATE OR REPLACE FUNCTION _contoh(p_kode text, p_nama text, p_catatan text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN upper(coalesce(p_kode, '')) LIKE 'CONTOH%' THEN 'kode'
              WHEN upper(coalesce(p_nama, '')) LIKE 'CONTOH%' THEN 'nama'
              WHEN strpos(coalesce(p_catatan, ''), 'CONTOH - hapus') > 0 THEN 'catatan' END
$$;

-- Template store labels (decision 32): "CV" -> CV, "Toko kedua" -> TOKO2 (without case).
CREATE OR REPLACE FUNCTION _kode_toko_label(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE lower(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g'))
              WHEN 'cv' THEN 'CV' WHEN 'toko kedua' THEN 'TOKO2' END
$$;

-- Attach a Toqoo ID to an item (2.3.8): new -> insert; on another item -> moved, and both items get
-- diubah_pada / diubah_oleh = ctx (8.5.2); already on this item -> nothing. Returns the move or NULL.
-- [Builder decision] An ID on an item of another store moves only when the caller is pemilik of that
-- store too (else BARANG_TOKO_LAIN {kode_toqoo}, naming nothing of the other store); that store's lock is
-- then taken here as a backstop (the callers lock every store found by _toko_toqoo first, in order).
CREATE OR REPLACE FUNCTION _pasang_toqoo(ctx jsonb, p_barang uuid, p_kode text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  v_kunci text := lower(btrim(p_kode)); v_r barang_toqoo; v_baru barang_toqoo; v_dari barang;
BEGIN
  SELECT * INTO v_r FROM barang_toqoo WHERE kode_kunci = v_kunci FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO barang_toqoo (kode_kunci, kode_toqoo, nama_toqoo, barang_id, dibuat_pada, diubah_pada, diubah_oleh)
    VALUES (v_kunci, btrim(p_kode), NULL, p_barang, v_waktu, v_waktu, v_uid) RETURNING * INTO v_baru;
    PERFORM _audit(ctx, (SELECT toko_id FROM barang WHERE id = p_barang), 'barang_toqoo', v_kunci, NULL, to_jsonb(v_baru));
    RETURN NULL;
  END IF;
  IF v_r.barang_id = p_barang THEN RETURN NULL; END IF;
  SELECT * INTO v_dari FROM barang WHERE id = v_r.barang_id;
  IF v_dari.toko_id IS DISTINCT FROM (SELECT toko_id FROM barang WHERE id = p_barang) THEN
    IF _peran_di(v_uid, v_dari.toko_id) IS DISTINCT FROM 'pemilik' THEN
      PERFORM _tolak('BARANG_TOKO_LAIN', jsonb_build_object('kode_toqoo', btrim(p_kode)));
    END IF;
    PERFORM _kunci_toko(v_dari.toko_id);
  END IF;
  UPDATE barang_toqoo SET barang_id = p_barang, kode_toqoo = btrim(p_kode), diubah_pada = v_waktu, diubah_oleh = v_uid
   WHERE kode_kunci = v_kunci RETURNING * INTO v_baru;
  UPDATE barang SET diubah_pada = v_waktu, diubah_oleh = v_uid
   WHERE id IN (v_r.barang_id, p_barang) AND (diubah_pada, diubah_oleh) IS DISTINCT FROM (v_waktu, v_uid);
  PERFORM _audit(ctx, (SELECT toko_id FROM barang WHERE id = p_barang), 'barang_toqoo', v_kunci, to_jsonb(v_r), to_jsonb(v_baru));
  RETURN jsonb_build_object('kode_toqoo', btrim(p_kode), 'dari_barang', v_dari.kode, 'dari_barang_id', v_dari.id,
                            'ke_barang_id', p_barang);
END $$;

-- The stores of the items that hold any of these Toqoo IDs now (compared without case), ascending. Each
-- ID is trimmed as the callers' apply loops trim it (spaces, tabs, line breaks, U+00A0), so the stores
-- locked first are exactly the ones _pasang_toqoo will reach (4.3 ascending lock order).
CREATE OR REPLACE FUNCTION _toko_toqoo(p_kode text[]) RETURNS uuid[]
LANGUAGE sql STABLE AS $$
  SELECT coalesce(array_agg(DISTINCT b.toko_id ORDER BY b.toko_id), '{}')
    FROM barang_toqoo t JOIN barang b ON b.id = t.barang_id
   WHERE t.kode_kunci = ANY (SELECT lower(btrim(x, E' \t\r\n\u00a0')) FROM unnest(p_kode) x)
$$;

-- A code (Kode barang, Kode pelanggan): 1-20 characters, each from an allowlist: printable ASCII
-- U+0021-U+007E and the Latin letters and signs U+00A1-U+00AC, U+00AE-U+024F. [Builder decision] An
-- allowlist, not a list of refused characters: no control, format, space or separator, combining mark,
-- filler (Hangul U+3164 and friends), variation selector, soft hyphen (U+00AD) or bidi control can be in
-- a code, so a code that looks like 'PL2' is always the key 'pl2' that a search finds. The spec's
-- ^\S{1,20}$ (2.3) is narrowed to this set. packages/kontrak KODE_POLA is the same class (kontrak.test.ts
-- compares the two over every code point).
CREATE OR REPLACE FUNCTION _kode_sah(p text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(p ~ '^[\u0021-\u007E\u00A1-\u00AC\u00AE-\u024F]{1,20}$', false)
$$;

-- The global supplier lock (4.6 step 2, 4.7 lock order 2a), always after the store locks. Under
-- REPEATABLE READ or SERIALIZABLE a wait is a 40001, as for _kunci_toko, and [rev 3.56] (decision 416) so is a
-- snapshot older than the last holder's commit (_kunci_urut).
CREATE OR REPLACE FUNCTION _kunci_supplier() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT pg_try_advisory_xact_lock(7103, 0) THEN
    PERFORM pg_advisory_xact_lock(7103, 0);
    IF current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION USING ERRCODE = 'serialization_failure',
        MESSAGE = 'could not serialize access: the supplier list was busy';
    END IF;
  END IF;
  PERFORM _kunci_urut(7103, 0);
END $$;

-- [rev 3.13] Printed text the owner types (toko.merek_cetak, toko.pesan_nota): split at any line break
-- (CR LF, CR, LF), each line trimmed of spaces and tabs, empty lines dropped, the rest joined by a bare LF;
-- NULL when nothing is left. packages/kontrak rapikanTeksCetak is the same rule (kontrak.test.ts compares).
CREATE OR REPLACE FUNCTION _rapikan_teks_cetak(p text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT nullif(string_agg(b.t, E'\n' ORDER BY b.n), '')
    FROM (SELECT btrim(x.t, E' \t') AS t, x.n
            FROM regexp_split_to_table(p, E'\r\n|\r|\n') WITH ORDINALITY AS x(t, n)) b
   WHERE b.t <> ''
$$;

-- [rev 3.13] A printed-text field of simpan_toko: a JSON string or null, tidied by _rapikan_teks_cetak; more
-- than p_baris lines or more than p_maks characters (line feeds counted) is MUATAN_TIDAK_VALID {kolom}.
CREATE OR REPLACE FUNCTION _m_teks_cetak(o jsonb, k text, p_maks int, p_baris int) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k); v_t text;
BEGIN
  IF v_j IS NOT NULL AND v_j <> 'string' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', k)); END IF;
  v_t := _rapikan_teks_cetak(o ->> k);
  IF char_length(v_t) > p_maks OR cardinality(string_to_array(v_t, E'\n')) > p_baris THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', k));
  END IF;
  RETURN v_t;
END $$;

-- Pengaturan: simpan_toko (P, D) -----------------------------------------------------------------------
-- Payload {versi, <toko fields of 2.3.1 except kode>}, each optional (absent keeps the stored value).
-- [Builder decisions] kode and aktif are not taken: kode is immutable, and a store switched off answers
-- TOKO_NONAKTIF to every action, so it could not be switched on again from the app (a pipeline step).
-- [rev 3.17] (decision 287) bayar_campur_boleh is taken as sent, true or false (it was false only: one method
-- per nota); while it is true simpan_nota takes a nota paid part in cash and the rest by transfer. awalan_nota changed while
-- the store has a nota, or mulai_jual moved past a saved nota, is MUATAN_TIDAK_VALID {kolom, sebab}
-- (no Appendix A code exists for them; the row rule is the backstop).
-- [rev 3.45] mulai_jual also no longer changes, either way, once the store has an aset_tetap, a pinjaman, a
-- saldo_awal_neraca row or a mutasi_uang row of the six owner kinds of 8.6 (3) (MUATAN_TIDAK_VALID {kolom:
-- 'mulai_jual', sebab: 'keuangan_sudah_ada'}): the day splits opening assets and loans from bought or received
-- ones, so a move would turn one into the other.
-- [rev 3.45] 8.6 (1): ledger rows count from mulai_jual, so it never moves later past a recorded mutasi_uang row
-- of the store (any jenis, any tempat), as for a nota: MUATAN_TIDAK_VALID {kolom: 'mulai_jual', sebab:
-- 'uang_sudah_ada'}.
CREATE OR REPLACE FUNCTION _aksi_simpan_toko(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_lama toko; v_baru toko;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_lama FROM toko WHERE id = v_toko FOR UPDATE;
  v_baru := v_lama;
  IF m ? 'nama' THEN v_baru.nama := _m_teks(m, 'nama', true, 'nama', 100); END IF;
  IF m ? 'nama_nota' THEN v_baru.nama_nota := _m_teks(m, 'nama_nota', true, 'nama_nota', 100); END IF;
  IF m ? 'npwp' THEN
    v_baru.npwp := _m_teks(m, 'npwp', false, 'npwp', 16);
    IF v_baru.npwp !~ '^[0-9]{16}$' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'npwp')); END IF;
  END IF;
  IF m ? 'alamat' THEN v_baru.alamat := _m_teks(m, 'alamat', false, 'alamat', 250); END IF;
  IF m ? 'telepon' THEN v_baru.telepon := _m_teks(m, 'telepon', false, 'telepon', 40); END IF;
  IF m ? 'rekening_bank' THEN v_baru.rekening_bank := _m_teks(m, 'rekening_bank', false, 'rekening_bank', 200); END IF;
  -- [rev 3.13] the brand above the store name (one line, <= 30) and the nota's own message (<= 300, <= 5 lines)
  IF m ? 'merek_cetak' THEN v_baru.merek_cetak := _m_teks_cetak(m, 'merek_cetak', 30, 1); END IF;
  IF m ? 'pesan_nota' THEN v_baru.pesan_nota := _m_teks_cetak(m, 'pesan_nota', 300, 5); END IF;
  IF m ? 'awalan_nota' THEN
    v_baru.awalan_nota := _m_teks(m, 'awalan_nota', true, 'awalan_nota', 5);
    IF v_baru.awalan_nota !~ '^[A-Z0-9]{2,5}$' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'awalan_nota')); END IF;
    IF v_baru.awalan_nota <> v_lama.awalan_nota THEN
      IF EXISTS (SELECT 1 FROM toko t WHERE t.awalan_nota = v_baru.awalan_nota AND t.id <> v_toko) THEN
        PERFORM _tolak('AWALAN_SUDAH_DIPAKAI', jsonb_build_object('awalan_nota', v_baru.awalan_nota));
      END IF;
      IF EXISTS (SELECT 1 FROM nota n WHERE n.toko_id = v_toko) THEN
        PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'awalan_nota', 'sebab', 'nota_sudah_ada'));
      END IF;
    END IF;
  END IF;
  IF m ? 'mulai_jual' THEN
    v_baru.mulai_jual := _m_tanggal(m, 'mulai_jual', true, 'mulai_jual');
    IF v_baru.mulai_jual <> v_lama.mulai_jual
       AND EXISTS (SELECT 1 FROM nota n WHERE n.toko_id = v_toko AND n.tanggal < v_baru.mulai_jual) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'mulai_jual', 'sebab', 'nota_sudah_ada'));
    END IF;
    IF v_baru.mulai_jual <> v_lama.mulai_jual                                           -- [rev 3.45]
       AND (EXISTS (SELECT 1 FROM aset_tetap a WHERE a.toko_id = v_toko)
            OR EXISTS (SELECT 1 FROM pinjaman p WHERE p.toko_id = v_toko)
            OR EXISTS (SELECT 1 FROM saldo_awal_neraca s WHERE s.toko_id = v_toko)
            OR EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.toko_id = v_toko AND u.jenis IN ('setoran_modal', 'terima_pinjaman',
                         'bayar_pinjaman', 'beli_aset', 'jual_aset', 'setor_pajak'))) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'mulai_jual', 'sebab', 'keuangan_sudah_ada'));
    END IF;
    IF v_baru.mulai_jual <> v_lama.mulai_jual                                           -- [rev 3.45]
       AND EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.toko_id = v_toko AND u.tanggal < v_baru.mulai_jual) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'mulai_jual', 'sebab', 'uang_sudah_ada'));
    END IF;
  END IF;
  IF m ? 'modal_awal_default' THEN v_baru.modal_awal_default := _m_uang(m, 'modal_awal_default', true, 'modal_awal_default', 0, 100000000); END IF;
  IF m ? 'batas_persetujuan_senior' THEN v_baru.batas_persetujuan_senior := _m_uang(m, 'batas_persetujuan_senior', true, 'batas_persetujuan_senior'); END IF;
  IF m ? 'batas_kas_keluar_bebas' THEN v_baru.batas_kas_keluar_bebas := _m_uang(m, 'batas_kas_keluar_bebas', true, 'batas_kas_keluar_bebas'); END IF;
  IF m ? 'batas_diskon_bebas' THEN v_baru.batas_diskon_bebas := _m_uang(m, 'batas_diskon_bebas', true, 'batas_diskon_bebas'); END IF;
  IF m ? 'batas_diskon_bebas_persen' THEN v_baru.batas_diskon_bebas_persen := _m_int(m, 'batas_diskon_bebas_persen', true, 'batas_diskon_bebas_persen', 0, 100); END IF;
  IF m ? 'batas_ongkir_bebas' THEN v_baru.batas_ongkir_bebas := _m_uang(m, 'batas_ongkir_bebas', true, 'batas_ongkir_bebas', 0, 100000000); END IF;
  IF m ? 'ongkir_cepat' THEN v_baru.ongkir_cepat := _m_uang(m, 'ongkir_cepat', true, 'ongkir_cepat', 0, 100000000); END IF;
  IF m ? 'stok_minus' THEN v_baru.stok_minus := _m_pilihan(m, 'stok_minus', true, 'stok_minus', '{peringatan,blokir}'); END IF;
  IF m ? 'salinan_cetak' THEN v_baru.salinan_cetak := _m_int(m, 'salinan_cetak', true, 'salinan_cetak', 1, 5); END IF;
  IF m ? 'kunci_layar_menit' THEN v_baru.kunci_layar_menit := _m_int(m, 'kunci_layar_menit', true, 'kunci_layar_menit', 1, 60); END IF;
  v_baru.bayar_campur_boleh := _m_bool(m, 'bayar_campur_boleh', 'bayar_campur_boleh', v_lama.bayar_campur_boleh);
  v_baru.transfer_aktif := _m_bool(m, 'transfer_aktif', 'transfer_aktif', v_lama.transfer_aktif);
  v_baru.tempo_aktif := _m_bool(m, 'tempo_aktif', 'tempo_aktif', v_lama.tempo_aktif);
  v_baru.laporan_pemilik_saja := _m_bool(m, 'laporan_pemilik_saja', 'laporan_pemilik_saja', v_lama.laporan_pemilik_saja);
  v_baru.pembelian_oleh_senior := _m_bool(m, 'pembelian_oleh_senior', 'pembelian_oleh_senior', v_lama.pembelian_oleh_senior);
  v_baru.admin_penuh := _m_bool(m, 'admin_penuh', 'admin_penuh', v_lama.admin_penuh);  -- [rev 3.47] decision 329

  IF to_jsonb(v_baru) IS DISTINCT FROM to_jsonb(v_lama) THEN
    UPDATE toko SET nama = v_baru.nama, nama_nota = v_baru.nama_nota, npwp = v_baru.npwp, alamat = v_baru.alamat,
        telepon = v_baru.telepon, rekening_bank = v_baru.rekening_bank, merek_cetak = v_baru.merek_cetak,
        pesan_nota = v_baru.pesan_nota, awalan_nota = v_baru.awalan_nota,
        mulai_jual = v_baru.mulai_jual, modal_awal_default = v_baru.modal_awal_default,
        batas_persetujuan_senior = v_baru.batas_persetujuan_senior, batas_kas_keluar_bebas = v_baru.batas_kas_keluar_bebas,
        batas_diskon_bebas = v_baru.batas_diskon_bebas, batas_diskon_bebas_persen = v_baru.batas_diskon_bebas_persen,
        batas_ongkir_bebas = v_baru.batas_ongkir_bebas, ongkir_cepat = v_baru.ongkir_cepat, stok_minus = v_baru.stok_minus,
        salinan_cetak = v_baru.salinan_cetak, kunci_layar_menit = v_baru.kunci_layar_menit,
        bayar_campur_boleh = v_baru.bayar_campur_boleh, transfer_aktif = v_baru.transfer_aktif, tempo_aktif = v_baru.tempo_aktif,
        laporan_pemilik_saja = v_baru.laporan_pemilik_saja, pembelian_oleh_senior = v_baru.pembelian_oleh_senior,
        admin_penuh = v_baru.admin_penuh,
        diubah_pada = v_waktu, diubah_oleh = ctx ->> 'uid'
     WHERE id = v_toko RETURNING * INTO v_baru;
    PERFORM _audit(ctx, v_toko, 'toko', v_toko::text, to_jsonb(v_lama), to_jsonb(v_baru));
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('toko', _json_baris(to_jsonb(v_baru))), 'peringatan', '[]'::jsonb);
END $$;

-- Pengaturan: tambah_pengaturan_pajak (P, D) ------------------------------------------------------------
-- Payload {versi, berlaku_mulai, pkp, <other 2.3.2 fields, defaults of 3.1 when absent>, catatan,
-- berlaku_surut}. berlaku_mulai < ctx.tanggal -> TANGGAL_BERLAKU_LAMPAU; harga_termasuk_ppn false ->
-- PENGATURAN_PAJAK_TIDAK_DIDUKUNG (Phase 1 accepts only true).
-- [Builder decision] berlaku_surut true (the approved back-dated row of 3.1) answers
-- PERSETUJUAN_BELUM_DIDUKUNG until the approvals exist (by Sun 20 Dec, 4.5 "back-dated rows by Sun 20 Dec").
CREATE OR REPLACE FUNCTION _aksi_tambah_pengaturan_pajak(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date; v_r pengaturan_pajak;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_r.id := gen_random_uuid(); v_r.toko_id := v_toko;
  v_r.berlaku_mulai := _m_tanggal(m, 'berlaku_mulai', true, 'berlaku_mulai');
  IF _m_bool(m, 'berlaku_surut', 'berlaku_surut', false) THEN
    PERFORM _tolak('PERSETUJUAN_BELUM_DIDUKUNG', jsonb_build_object('kolom', 'berlaku_surut'));
  END IF;
  v_r.berlaku_surut := false; v_r.persetujuan_id := NULL;
  IF _m_jenis(m, 'pkp') IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pkp')); END IF;
  v_r.pkp := _m_bool(m, 'pkp', 'pkp', NULL);
  v_r.tarif_ppn_bp := coalesce(_m_int(m, 'tarif_ppn_bp', false, 'tarif_ppn_bp', 0, 10000), 1200);
  v_r.dpp_pembilang := coalesce(_m_int(m, 'dpp_pembilang', false, 'dpp_pembilang', 1, 1000), 11);
  v_r.dpp_penyebut := coalesce(_m_int(m, 'dpp_penyebut', false, 'dpp_penyebut', 1, 1000), 12);
  IF v_r.dpp_penyebut < v_r.dpp_pembilang THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'dpp_penyebut')); END IF;
  v_r.harga_termasuk_ppn := _m_bool(m, 'harga_termasuk_ppn', 'harga_termasuk_ppn', true);
  IF NOT v_r.harga_termasuk_ppn THEN
    PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_DIDUKUNG', jsonb_build_object('kolom', 'harga_termasuk_ppn'));
  END IF;
  v_r.aturan_pembulatan := coalesce(_m_pilihan(m, 'aturan_pembulatan', false, 'aturan_pembulatan', '{urutan_coretax,urutan_brief}'), 'urutan_coretax');
  v_r.dasar_ppn_faktur := coalesce(_m_pilihan(m, 'dasar_ppn_faktur', false, 'dasar_ppn_faktur', '{per_baris,total}'), 'per_baris');
  v_r.dasar_ppn_eceran := coalesce(_m_pilihan(m, 'dasar_ppn_eceran', false, 'dasar_ppn_eceran', '{per_baris,total}'), 'total');
  v_r.koreksi_bulan_lalu_kurangi_ppn := _m_bool(m, 'koreksi_bulan_lalu_kurangi_ppn', 'koreksi_bulan_lalu_kurangi_ppn', false);
  v_r.komisi_dasar_persen := coalesce(_m_int(m, 'komisi_dasar_persen', false, 'komisi_dasar_persen', 0, 100), 50);
  v_r.komisi_tarif_bp := coalesce(_m_int(m, 'komisi_tarif_bp', false, 'komisi_tarif_bp', 0, 10000), 500);
  v_r.komisi_kode_objek := _m_teks(m, 'komisi_kode_objek', false, 'komisi_kode_objek', 20);
  v_r.komisi_selisih_penuh := _m_bool(m, 'komisi_selisih_penuh', 'komisi_selisih_penuh', false);   -- [rev 3.52] (decision 387)
  v_r.kode_transaksi_default := coalesce(_m_teks(m, 'kode_transaksi_default', false, 'kode_transaksi_default', 2), '04');
  IF v_r.kode_transaksi_default !~ '^[0-9]{2}$' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'kode_transaksi_default'));
  END IF;
  v_r.ppn_ongkir_dikreditkan := _m_bool(m, 'ppn_ongkir_dikreditkan', 'ppn_ongkir_dikreditkan', false);
  v_r.catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  v_r.dibuat_pada := v_waktu; v_r.dibuat_oleh := ctx ->> 'uid';
  PERFORM _kunci_toko(v_toko);
  IF v_r.berlaku_mulai < v_tanggal THEN
    PERFORM _tolak('TANGGAL_BERLAKU_LAMPAU', jsonb_build_object('berlaku_mulai', v_r.berlaku_mulai, 'hari_ini', v_tanggal));
  END IF;
  INSERT INTO pengaturan_pajak SELECT v_r.*;
  PERFORM _audit(ctx, v_toko, 'pengaturan_pajak', v_r.id::text, NULL, to_jsonb(v_r));
  RETURN jsonb_build_object('data', jsonb_build_object('pengaturan_pajak', _json_baris(to_jsonb(v_r))), 'peringatan', '[]'::jsonb);
END $$;

-- Users: ubah_keanggotaan (P, D) -------------------------------------------------------------------------
-- Payload {versi, pengguna_uid, peran, aktif} on the envelope store. A new membership needs peran; aktif
-- defaults to true (new) or the stored value. The user must exist (PENGGUNA_TIDAK_DIKENAL {pengguna_uid}).
-- PEMILIK_TERAKHIR: the change would leave the store with no active pemilik.
CREATE OR REPLACE FUNCTION _aksi_ubah_keanggotaan(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_uid text; v_lama keanggotaan_toko; v_baru keanggotaan_toko; v_ada boolean;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_uid := _m_teks(m, 'pengguna_uid', true, 'pengguna_uid', 128);
  IF NOT EXISTS (SELECT 1 FROM pengguna p WHERE p.uid = v_uid) THEN
    PERFORM _tolak('PENGGUNA_TIDAK_DIKENAL', jsonb_build_object('pengguna_uid', v_uid));
  END IF;
  PERFORM _kunci_toko(v_toko);
  -- the user row after the store lock (4.3): a simpan_pengguna switching the user off holds it FOR UPDATE,
  -- so the user's set of stores cannot grow under that call (it re-reads the set after the lock)
  PERFORM 1 FROM pengguna p WHERE p.uid = v_uid FOR SHARE;
  SELECT * INTO v_lama FROM keanggotaan_toko WHERE pengguna_uid = v_uid AND toko_id = v_toko FOR UPDATE;
  v_ada := FOUND;
  v_baru := v_lama;
  v_baru.pengguna_uid := v_uid; v_baru.toko_id := v_toko;
  v_baru.peran := coalesce(_m_pilihan(m, 'peran', NOT v_ada, 'peran', '{pemilik,kasir_senior,kasir,konsultan,admin}'), v_lama.peran);  -- [rev 3.47] admin (decision 328)
  v_baru.aktif := _m_bool(m, 'aktif', 'aktif', coalesce(v_lama.aktif, true));
  IF v_ada AND v_lama.peran = 'pemilik' AND v_lama.aktif AND NOT (v_baru.peran = 'pemilik' AND v_baru.aktif) THEN
    -- the other owners' user rows: a concurrent simpan_pengguna switching one of them off is waited for,
    -- and the check below (a new statement) then sees its commit
    PERFORM 1 FROM pengguna p
     WHERE p.uid IN (SELECT k.pengguna_uid FROM keanggotaan_toko k
                      WHERE k.toko_id = v_toko AND k.peran = 'pemilik' AND k.aktif AND k.pengguna_uid <> v_uid)
     ORDER BY p.uid FOR SHARE;
  END IF;
  IF v_ada AND v_lama.peran = 'pemilik' AND v_lama.aktif AND NOT (v_baru.peran = 'pemilik' AND v_baru.aktif)
     AND NOT EXISTS (SELECT 1 FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid AND p.aktif
                      WHERE k.toko_id = v_toko AND k.peran = 'pemilik' AND k.aktif AND k.pengguna_uid <> v_uid) THEN
    PERFORM _tolak('PEMILIK_TERAKHIR', jsonb_build_object('pengguna_uid', v_uid));
  END IF;
  IF NOT v_ada THEN
    INSERT INTO keanggotaan_toko (pengguna_uid, toko_id, peran, aktif, dibuat_pada, diubah_pada, diubah_oleh)
    VALUES (v_uid, v_toko, v_baru.peran, v_baru.aktif, v_waktu, v_waktu, ctx ->> 'uid') RETURNING * INTO v_baru;
    PERFORM _audit(ctx, v_toko, 'keanggotaan_toko', v_uid || '/' || v_toko, NULL, to_jsonb(v_baru));
  ELSIF (v_baru.peran, v_baru.aktif) IS DISTINCT FROM (v_lama.peran, v_lama.aktif) THEN
    UPDATE keanggotaan_toko SET peran = v_baru.peran, aktif = v_baru.aktif, diubah_pada = v_waktu, diubah_oleh = ctx ->> 'uid'
     WHERE pengguna_uid = v_uid AND toko_id = v_toko RETURNING * INTO v_baru;
    PERFORM _audit(ctx, v_toko, 'keanggotaan_toko', v_uid || '/' || v_toko, to_jsonb(v_lama), to_jsonb(v_baru));
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('keanggotaan', _json_baris(to_jsonb(v_baru))), 'peringatan', '[]'::jsonb);
END $$;

-- Users: simpan_pengguna (P, SV) -------------------------------------------------------------------------
-- Payload {versi, uid, nama, aktif}, sent by the server function after it created the Auth account
-- (7.4). A uid holding ':' is refused MUATAN_TIDAK_VALID {kolom: 'uid'} (4.9: a count link 'tautan:<id>'
-- is never a user, nor a user a link). Switching off the last active pemilik of any store ->
-- PEMILIK_TERAKHIR {pengguna_uid, toko_id} (listed in the 4.5 row since rev 3.5, decision 165; the same
-- code ubah_keanggotaan gives for the rule).
-- Builder decisions:
--   * Users are global rows, so a pemilik of one store may change an existing user only when that user
--     has a membership (active or not) in the envelope store and the caller is pemilik of EVERY store
--     where the user holds an active membership; else BUKAN_ANGGOTA {pengguna_uid}. A new uid (the server
--     function's first call, before ubah_keanggotaan) and the caller's own row are not limited.
--   * Switching a user off takes the store lock of every store where the user is an active pemilik, in
--     ascending id, before the user's row lock (4.3 lock order); the PEMILIK_TERAKHIR check runs after
--     them, so two owners switching each other off at once cannot both pass (one waits, then sees the
--     other's commit). ubah_keanggotaan takes the same store lock.
--   * The set of those stores is read before the locks, so it is read again after the user's row lock;
--     a store found only then (the user became pemilik there meanwhile) fails the call with 40001,
--     unlogged, and the device resends. ubah_keanggotaan takes the target's and the other owners' user rows
--     FOR SHARE after its store lock, so once this call holds the row the set cannot grow, and an owner
--     stepping down in a store this call did not lock waits for it and then sees the user switched off.
--   * The audit row carries toko_id NULL (a global row) and the envelope store inside (sesudah.toko_id).
CREATE OR REPLACE FUNCTION _aksi_simpan_pengguna(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_toko_amplop uuid := (ctx ->> 'toko_id')::uuid;
  v_uid text; v_lama pengguna; v_baru pengguna; v_ada boolean; v_toko uuid; v_terkunci uuid[] := '{}';
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_uid := _m_teks(m, 'uid', true, 'uid', 128);
  IF strpos(v_uid, ':') > 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'uid')); END IF;
  PERFORM _m_bool(m, 'aktif', 'aktif', NULL);
  -- the store locks first (4.3), when the call may switch the user off
  IF m -> 'aktif' = 'false'::jsonb THEN
    FOR v_toko IN SELECT k.toko_id FROM keanggotaan_toko k
                   WHERE k.pengguna_uid = v_uid AND k.peran = 'pemilik' AND k.aktif ORDER BY k.toko_id LOOP
      PERFORM _kunci_toko(v_toko);
      v_terkunci := v_terkunci || v_toko;
    END LOOP;
  END IF;
  SELECT * INTO v_lama FROM pengguna WHERE uid = v_uid FOR UPDATE;
  v_ada := FOUND;
  -- the set was read before the locks: a store where the user became pemilik meanwhile is not locked, so
  -- the call fails with 40001 and the device resends (ubah_keanggotaan takes this user row FOR SHARE, so
  -- the set cannot grow any more once the row lock is held)
  IF m -> 'aktif' = 'false'::jsonb AND EXISTS (
       SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = v_uid AND k.peran = 'pemilik' AND k.aktif
          AND NOT (k.toko_id = ANY (v_terkunci))) THEN
    RAISE EXCEPTION USING ERRCODE = 'serialization_failure',
      MESSAGE = 'could not serialize access: the user became pemilik of another store';
  END IF;
  IF v_ada AND v_uid <> ctx ->> 'uid' THEN
    IF NOT EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = v_uid AND k.toko_id = v_toko_amplop)
       OR EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = v_uid AND k.aktif
                     AND _peran_di(ctx ->> 'uid', k.toko_id) IS DISTINCT FROM 'pemilik') THEN
      PERFORM _tolak('BUKAN_ANGGOTA', jsonb_build_object('pengguna_uid', v_uid));
    END IF;
  END IF;
  v_baru := v_lama; v_baru.uid := v_uid;
  v_baru.nama := coalesce(_m_teks(m, 'nama', NOT v_ada, 'nama', 60), v_lama.nama);
  v_baru.aktif := _m_bool(m, 'aktif', 'aktif', coalesce(v_lama.aktif, true));
  IF v_ada AND v_lama.aktif AND NOT v_baru.aktif THEN
    SELECT k.toko_id INTO v_toko FROM keanggotaan_toko k
     WHERE k.pengguna_uid = v_uid AND k.peran = 'pemilik' AND k.aktif
       AND NOT EXISTS (SELECT 1 FROM keanggotaan_toko k2 JOIN pengguna p ON p.uid = k2.pengguna_uid AND p.aktif
                        WHERE k2.toko_id = k.toko_id AND k2.peran = 'pemilik' AND k2.aktif AND k2.pengguna_uid <> v_uid)
     ORDER BY k.toko_id LIMIT 1;
    IF FOUND THEN PERFORM _tolak('PEMILIK_TERAKHIR', jsonb_build_object('pengguna_uid', v_uid, 'toko_id', v_toko)); END IF;
  END IF;
  IF NOT v_ada THEN
    INSERT INTO pengguna (uid, nama, aktif, dibuat_pada, diubah_pada) VALUES (v_uid, v_baru.nama, v_baru.aktif, v_waktu, v_waktu)
    RETURNING * INTO v_baru;
    PERFORM _audit(ctx, NULL, 'pengguna', v_uid, NULL, to_jsonb(v_baru) || jsonb_build_object('toko_id', v_toko_amplop));
  ELSIF (v_baru.nama, v_baru.aktif) IS DISTINCT FROM (v_lama.nama, v_lama.aktif) THEN
    UPDATE pengguna SET nama = v_baru.nama, aktif = v_baru.aktif, diubah_pada = v_waktu WHERE uid = v_uid RETURNING * INTO v_baru;
    PERFORM _audit(ctx, NULL, 'pengguna', v_uid, to_jsonb(v_lama), to_jsonb(v_baru) || jsonb_build_object('toko_id', v_toko_amplop));
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('pengguna', _json_baris(to_jsonb(v_baru))), 'peringatan', '[]'::jsonb);
END $$;

-- PIN phase (7.4, 2.3.5): simpan_pin (J, SV) ---------------------------------------------------------------
-- Payload {versi, pin_hash, pengguna_uid?}. pin_hash is the server function's 'v1$<salt>$<hash>'
-- (16-byte salt and 32-byte scrypt output in base64url); the PIN itself never reaches the database.
-- Without pengguna_uid the caller sets their own PIN; another user's PIN only by a pemilik of the store
-- (UBAH_KHUSUS_PEMILIK), for an active member of that store (BUKAN_ANGGOTA {pengguna_uid}).
-- [Builder decision] A PIN is global (it approves in every store where its user is kasir_senior or
-- pemilik), so another user's PIN is set only by a caller who is pemilik of EVERY store where that user
-- holds an active membership, of any role; else BUKAN_ANGGOTA {pengguna_uid}, naming no other store.
-- The payload is never stored (_aksi_rahasia); the audit row says only that the PIN changed, with toko_id
-- NULL (a global row) and the envelope store inside (sesudah.toko_id).
-- The wrong-try counters are not touched: they count tries asked BY a user (2.3.5).
CREATE OR REPLACE FUNCTION _aksi_simpan_pin(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_peran text; v_hash text; v_tujuan text; v_ada boolean;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_hash := _m_teks(m, 'pin_hash', true, 'pin_hash', 200);
  IF v_hash !~ '^v1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pin_hash'));
  END IF;
  v_tujuan := coalesce(_m_teks(m, 'pengguna_uid', false, 'pengguna_uid', 128), ctx ->> 'uid');
  IF v_tujuan <> ctx ->> 'uid' THEN
    IF v_peran <> 'pemilik' THEN PERFORM _tolak('UBAH_KHUSUS_PEMILIK', jsonb_build_object('kolom', 'pengguna_uid')); END IF;
    IF _peran_di(v_tujuan, v_toko) IS NULL
       OR EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = v_tujuan AND k.aktif
                     AND _peran_di(ctx ->> 'uid', k.toko_id) IS DISTINCT FROM 'pemilik') THEN
      PERFORM _tolak('BUKAN_ANGGOTA', jsonb_build_object('pengguna_uid', v_tujuan));
    END IF;
  END IF;
  PERFORM 1 FROM rahasia_pengguna WHERE pengguna_uid = v_tujuan FOR UPDATE;
  v_ada := FOUND;
  IF v_ada THEN
    UPDATE rahasia_pengguna SET pin_hash = v_hash, diubah_pada = v_waktu WHERE pengguna_uid = v_tujuan;
  ELSE
    INSERT INTO rahasia_pengguna (pengguna_uid, pin_hash, salah_berturut, terkunci_sampai, diubah_pada)
    VALUES (v_tujuan, v_hash, 0, NULL, v_waktu);
  END IF;
  PERFORM _audit(ctx, NULL, 'rahasia_pengguna', v_tujuan, NULL,
    jsonb_build_object('pin_diubah', true, 'pin_baru', NOT v_ada, 'oleh', ctx ->> 'uid', 'toko_id', v_toko));
  RETURN jsonb_build_object('data', jsonb_build_object('pengguna_uid', v_tujuan, 'diubah_pada', _iso(v_waktu)),
                            'peringatan', '[]'::jsonb);
END $$;

-- PIN phase: catat_coba_pin (J, SV) -----------------------------------------------------------------------
-- Payload {versi, berhasil, tujuan_uid}. Counts an approval try asked by ctx.uid (2.3.5: "counted against
-- the person at the till who is asking"): a wrong try adds 1; the 5th wrong try in a row locks the asker
-- for 15 minutes from ctx.waktu and starts the count again. While locked, nothing is counted and the
-- answer says terkunci (the server function gives no verdict then).
-- Builder decisions:
--   * The lock is answered as data, not as a refusal, because the try did happen and the counter row
--     must commit; the function returns that answer without a verdict (the device words it).
--   * tujuan_uid is required and must hold an approving role (kasir_senior or pemilik) in the envelope
--     store, else BUKAN_ANGGOTA {pengguna_uid} and nothing is counted: an approver's PIN is tried only at
--     that store's till, and the function gives no verdict on a refusal (no cross-store PIN oracle).
--   * A right try resets the count only when every wrong try of the current run was on that same
--     tujuan_uid. So a PIN the asker knows (their own, or one seen over a shoulder) cannot clear wrong
--     guesses at someone else's PIN, while an approver who mistyped and then typed it right clears the
--     count as before. The run's target is carried forward in each try's audit row (sesudah.tujuan_run:
--     the one target of the run, '*' when it was mixed, null when no run is open) with a per-asker number
--     (sesudah.urut), both written under the asker's row lock (FOR UPDATE on rahasia_pengguna). The latest
--     row is the one with the highest urut, so the run follows the order the lock serialized the tries
--     in, never the transaction start time (waktu) of a try that waited.
--   * The audit rows of rahasia_pengguna carry toko_id NULL, as simpan_pin's do (4.3: global rows).
CREATE OR REPLACE FUNCTION _aksi_catat_coba_pin(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  v_ok boolean; v_tujuan text; v_lama rahasia_pengguna; v_ada boolean;
  v_salah int; v_sampai timestamptz; v_akhir jsonb; v_urut bigint; v_run text;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  IF _m_jenis(m, 'berhasil') IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'berhasil')); END IF;
  v_ok := _m_bool(m, 'berhasil', 'berhasil', NULL);
  v_tujuan := _m_teks(m, 'tujuan_uid', true, 'tujuan_uid', 128);
  IF _peran_di(v_tujuan, (ctx ->> 'toko_id')::uuid) IS DISTINCT FROM 'pemilik'
     AND _peran_di(v_tujuan, (ctx ->> 'toko_id')::uuid) IS DISTINCT FROM 'kasir_senior' THEN
    PERFORM _tolak('BUKAN_ANGGOTA', jsonb_build_object('pengguna_uid', v_tujuan));
  END IF;
  SELECT * INTO v_lama FROM rahasia_pengguna WHERE pengguna_uid = v_uid FOR UPDATE;
  v_ada := FOUND;
  IF v_ada AND v_lama.terkunci_sampai > v_waktu THEN
    RETURN jsonb_build_object('data', jsonb_build_object('terkunci', true, 'terkunci_sampai', _iso(v_lama.terkunci_sampai),
      'salah_berturut', v_lama.salah_berturut), 'peringatan', '[]'::jsonb);
  END IF;
  v_salah := coalesce(v_lama.salah_berturut, 0); v_sampai := NULL;
  -- the asker's latest counted try (read under the row lock above, so every earlier try has committed)
  SELECT x.sesudah INTO v_akhir FROM log_audit x
   WHERE x.toko_id IS NULL AND x.tabel = 'rahasia_pengguna' AND x.rekaman_id = v_uid AND x.aksi = 'catat_coba_pin'
   ORDER BY coalesce((x.sesudah ->> 'urut')::bigint, 0) DESC, x.waktu DESC LIMIT 1;
  v_urut := coalesce((v_akhir ->> 'urut')::bigint, 0) + 1;
  -- the open run's target; a count without a known target (an older row) is mixed
  v_run := CASE WHEN v_salah > 0 THEN coalesce(v_akhir ->> 'tujuan_run', '*') END;
  IF v_ok THEN
    IF v_salah > 0 AND v_run = v_tujuan THEN v_salah := 0; v_run := NULL; END IF;
  ELSE
    v_salah := v_salah + 1;
    v_run := CASE WHEN v_run IS NULL OR v_run = v_tujuan THEN v_tujuan ELSE '*' END;
    IF v_salah >= 5 THEN v_sampai := v_waktu + interval '15 minutes'; v_salah := 0; v_run := NULL; END IF;
  END IF;
  IF v_ada THEN
    IF (v_lama.salah_berturut, v_lama.terkunci_sampai) IS DISTINCT FROM (v_salah, v_sampai) THEN
      UPDATE rahasia_pengguna SET salah_berturut = v_salah, terkunci_sampai = v_sampai, diubah_pada = v_waktu
       WHERE pengguna_uid = v_uid;
    END IF;
  ELSE
    INSERT INTO rahasia_pengguna (pengguna_uid, pin_hash, salah_berturut, terkunci_sampai, diubah_pada)
    VALUES (v_uid, NULL, v_salah, v_sampai, v_waktu);
  END IF;
  PERFORM _audit(ctx, NULL, 'rahasia_pengguna', v_uid,
    CASE WHEN v_ada THEN jsonb_build_object('salah_berturut', v_lama.salah_berturut, 'terkunci_sampai', v_lama.terkunci_sampai) END,
    jsonb_build_object('berhasil', v_ok, 'tujuan_uid', v_tujuan, 'toko_id', ctx ->> 'toko_id', 'salah_berturut', v_salah,
                       'terkunci_sampai', v_sampai, 'urut', v_urut, 'tujuan_run', v_run));
  RETURN jsonb_build_object('data', jsonb_build_object('terkunci', v_sampai IS NOT NULL, 'terkunci_sampai', _iso(v_sampai),
    'salah_berturut', v_salah), 'peringatan', '[]'::jsonb);
END $$;

-- [rev 3.28] Barang: the twin (kembaran, 2.3.7, decision 300) ------------------------------------------------
-- The item named by the code p_kode as the twin of p_brg, the item as it will be saved (a new item with its new
-- id, or a changed one with its new satuan_dasar and qty_pecahan_boleh; p_brg.kembaran_id is the link stored
-- now): {id} of the twin, or a refusal {kode, sebab}. The one rule of simpan_barang and impor_barang (column O);
-- the row rule _cek_barang is the backstop.
--   * The twin must be in a store where p_uid is an active pemilik (the caller of both actions is already an
--     active pemilik of p_brg's store), and so must a twin the link moves away from. A code of a store the
--     caller does not own and a code that exists nowhere
--     get the same answer, PERAN_TIDAK_BOLEH without sebab, so the answer says nothing about the other store's
--     items. Only a caller who is pemilik of every other store learns that a code is unknown
--     (KEMBARAN_TIDAK_VALID 'tidak_ditemukan'): an item of those stores would be found.
--   * Then KEMBARAN_TIDAK_VALID with sebab: (a) 'diri_sendiri' the item itself; (b) 'toko_sama' an item of the
--     same store; (c) 'satuan' another satuan_dasar or qty_pecahan_boleh; (d) 'berantai' the twin names a twin of
--     its own, or an item names p_brg as its twin; 'sudah_dipakai' another item already names that twin.
-- Reads only: the caller holds the lock of every store it owns (4.3), so no other action changes either item.
CREATE OR REPLACE FUNCTION _cari_kembaran(p_uid text, p_brg barang, p_kode text) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE v_k barang;
BEGIN
  SELECT * INTO v_k FROM barang WHERE kode_kunci = lower(btrim(p_kode, E' \t\r\n '));
  IF p_brg.kembaran_id IS NOT NULL AND p_brg.kembaran_id IS DISTINCT FROM v_k.id
     AND _peran_di(p_uid, (SELECT x.toko_id FROM barang x WHERE x.id = p_brg.kembaran_id)) IS DISTINCT FROM 'pemilik' THEN
    RETURN jsonb_build_object('kode', 'PERAN_TIDAK_BOLEH');
  END IF;
  IF NOT FOUND OR (v_k.toko_id <> p_brg.toko_id AND _peran_di(p_uid, v_k.toko_id) IS DISTINCT FROM 'pemilik') THEN
    IF NOT FOUND AND NOT EXISTS (SELECT 1 FROM toko t WHERE t.id <> p_brg.toko_id
                                   AND _peran_di(p_uid, t.id) IS DISTINCT FROM 'pemilik') THEN
      RETURN jsonb_build_object('kode', 'KEMBARAN_TIDAK_VALID', 'sebab', 'tidak_ditemukan');
    END IF;
    RETURN jsonb_build_object('kode', 'PERAN_TIDAK_BOLEH');
  END IF;
  IF v_k.id = p_brg.id THEN RETURN jsonb_build_object('kode', 'KEMBARAN_TIDAK_VALID', 'sebab', 'diri_sendiri'); END IF;
  IF v_k.toko_id = p_brg.toko_id THEN RETURN jsonb_build_object('kode', 'KEMBARAN_TIDAK_VALID', 'sebab', 'toko_sama'); END IF;
  IF (v_k.satuan_dasar, v_k.qty_pecahan_boleh) IS DISTINCT FROM (p_brg.satuan_dasar, p_brg.qty_pecahan_boleh) THEN
    RETURN jsonb_build_object('kode', 'KEMBARAN_TIDAK_VALID', 'sebab', 'satuan');
  END IF;
  IF v_k.kembaran_id IS NOT NULL OR EXISTS (SELECT 1 FROM barang x WHERE x.kembaran_id = p_brg.id) THEN
    RETURN jsonb_build_object('kode', 'KEMBARAN_TIDAK_VALID', 'sebab', 'berantai');
  END IF;
  IF EXISTS (SELECT 1 FROM barang x WHERE x.kembaran_id = v_k.id AND x.id <> p_brg.id) THEN
    RETURN jsonb_build_object('kode', 'KEMBARAN_TIDAK_VALID', 'sebab', 'sudah_dipakai');
  END IF;
  RETURN jsonb_build_object('id', v_k.id);
END $$;

-- [rev 3.28] True when p_brg (as it will be saved) and the item on the other end of each of its links have the same
-- satuan_dasar and qty_pecahan_boleh: its own twin, and every item that names it. A linked item keeps both
-- columns until the link is removed (2.3.7, rule (c) from both sides).
CREATE OR REPLACE FUNCTION _kembaran_cocok(p_brg barang) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT NOT EXISTS (SELECT 1 FROM barang x
                      WHERE (x.id = p_brg.kembaran_id OR (x.kembaran_id = p_brg.id AND x.id <> p_brg.id))
                        AND (x.satuan_dasar, x.qty_pecahan_boleh) IS DISTINCT FROM (p_brg.satuan_dasar, p_brg.qty_pecahan_boleh))
$$;

-- Barang: simpan_barang (P, D) ---------------------------------------------------------------------------
-- Payload {versi, barang: {id | null, kode, nama, kategori, merek, satuan_dasar, tebal_mm, ukuran_lembar,
-- volume_m3, stok_minimum, kode_barang_djp, supplier_utama_id, qty_pecahan_boleh, aktif, kembaran_kode},
-- satuan: [{id | null, satuan, isi, kode_satuan_djp, urutan, aktif}], kode_toqoo: [text]}.
-- Builder decisions:
--   * a new item belongs to the envelope store; an existing item of another store is BARANG_TOKO_LAIN;
--   * a new item needs at least one unit (MUATAN_TIDAK_VALID {kolom: 'satuan'}); a unit is found by id or
--     by (item, satuan); its satuan never changes (2.3.9 mutable list);
--   * kode_toqoo only adds or moves IDs (a row is never deleted, 2.1 rule 9); an ID of another item is
--     moved (rev 3.2, 2.3.8) and listed in kode_toqoo_dipindah;
--   * qty_pecahan_boleh absent on a new item: true when satuan_dasar is 'meter' (2.3.7), else false;
--   * [rev 3.19] merek (decision 289) is read as kategori is (trimmed, at most 40) but optional: absent keeps the
--     stored brand, null or blank clears it (NULL), as ukuran_lembar; no cost key exists on the item;
--   * satuan.isi is a quantity string as _m_qty reads it (1.6: quantities are strings, never numbers);
--     stok_minimum a string of digits (whole units) or null; tebal_mm and volume_m3 are measurements,
--     not quantities (never summed or multiplied by a price), and also take a JSON number;
--   * an ID on an item of another store moves only for a pemilik of both stores (_pasang_toqoo); every
--     store holding one of the IDs is locked with the envelope store, in ascending id (4.3 lock order);
--   * [rev 3.28] kembaran_kode (decision 300): absent keeps the twin, null or blank removes it, a code sets it
--     by _cari_kembaran (its refusal: PERAN_TIDAK_BOLEH or KEMBARAN_TIDAK_VALID {kolom: 'barang.kembaran_kode',
--     sebab}). Removing a link also needs pemilik of the twin's store (PERAN_TIDAK_BOLEH). A code in the payload locks every store the caller is pemilik of (ascending, with the others
--     above), so the twin's store is locked without looking the code up first. A linked item whose satuan_dasar
--     or qty_pecahan_boleh would differ from the item on the other end of a link is KEMBARAN_TIDAK_VALID
--     {kolom: 'barang.satuan_dasar' | 'barang.qty_pecahan_boleh', sebab: 'satuan'}: remove the link first.
--     The link is part of the item row, so its audit row and diubah_pada (the catalogue's change marker) are
--     the item's;
--   * [rev 3.56] a changed satuan_dasar (an item without stock movements only) is written in the order the row rules
--     of 2.3.7 and 2.3.9 accept: the new base unit (its Isi 1; added when it is new), the item, the other units. So a
--     new base unit gets its urutan before the other new units of the call, when the payload gives none.
CREATE OR REPLACE FUNCTION _aksi_simpan_barang(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_uid text := ctx ->> 'uid';
  b jsonb; v_satuan jsonb; v_toqoo jsonb; u jsonb; v_id uuid; v_ada boolean;
  v_lama barang; v_baru barang; v_sl satuan_jual; v_sb satuan_jual; v_sid uuid; v_s text; v_isi numeric;
  v_dilihat text[] := '{}'; v_kode text; v_pindah jsonb := '[]'::jsonb; v_p jsonb; v_urut int; v_t uuid;
  v_kmb text; v_ganti_dasar boolean;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  b := m -> 'barang';
  IF jsonb_typeof(b) IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'barang')); END IF;
  -- [rev 3.28] the twin's code: checked for shape before any lock or read
  IF b ? 'kembaran_kode' THEN
    v_kmb := _m_teks(b, 'kembaran_kode', false, 'barang.kembaran_kode', 20);
    IF v_kmb IS NOT NULL AND NOT _kode_sah(v_kmb) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'barang.kembaran_kode'));
    END IF;
  END IF;
  v_satuan := coalesce(m -> 'satuan', '[]'::jsonb);
  v_toqoo := coalesce(m -> 'kode_toqoo', '[]'::jsonb);
  IF jsonb_typeof(v_satuan) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_satuan) e WHERE jsonb_typeof(e) <> 'object') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'satuan'));
  END IF;
  IF jsonb_typeof(v_toqoo) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_toqoo) e WHERE jsonb_typeof(e) <> 'string') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'kode_toqoo'));
  END IF;
  v_id := _m_uuid(b, 'id', false, 'barang.id');
  FOREACH v_t IN ARRAY (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(v_toko ||
      _toko_toqoo(ARRAY(SELECT e #>> '{}' FROM jsonb_array_elements(v_toqoo) e)) ||
      CASE WHEN v_kmb IS NOT NULL THEN ARRAY(SELECT t.id FROM toko t) ELSE '{}'::uuid[] END) x
      WHERE x = v_toko OR _peran_di(v_uid, x) = 'pemilik') LOOP
    PERFORM _kunci_toko(v_t);
  END LOOP;

  IF v_id IS NOT NULL THEN
    SELECT * INTO v_lama FROM barang WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN PERFORM _tolak('BARANG_TIDAK_DITEMUKAN', jsonb_build_object('barang_id', v_id)); END IF;
    IF v_lama.toko_id <> v_toko THEN PERFORM _tolak('BARANG_TOKO_LAIN', jsonb_build_object('barang_id', v_id)); END IF;
    v_ada := true; v_baru := v_lama;
    IF b ? 'kode' AND _m_teks(b, 'kode', true, 'barang.kode', 20) <> v_lama.kode THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'barang.kode', 'sebab', 'tidak_boleh_berubah'));
    END IF;
  ELSE
    v_ada := false;
    v_kode := _m_teks(b, 'kode', true, 'barang.kode', 20);
    IF NOT _kode_sah(v_kode) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'barang.kode')); END IF;
    IF EXISTS (SELECT 1 FROM barang x WHERE x.kode_kunci = lower(v_kode)) THEN
      PERFORM _tolak('KODE_SUDAH_DIPAKAI', jsonb_build_object('kode', v_kode));
    END IF;
    v_baru.id := gen_random_uuid(); v_baru.toko_id := v_toko; v_baru.kode := v_kode; v_baru.kode_kunci := lower(v_kode);
    v_baru.aktif := true; v_baru.dibuat_pada := v_waktu; v_baru.dibuat_oleh := v_uid;
    v_baru.diubah_pada := v_waktu; v_baru.diubah_oleh := v_uid;
  END IF;
  IF b ? 'nama' OR NOT v_ada THEN v_baru.nama := _m_teks(b, 'nama', true, 'barang.nama', 100); END IF;
  IF b ? 'kategori' OR NOT v_ada THEN v_baru.kategori := _m_teks(b, 'kategori', true, 'barang.kategori', 40); END IF;
  IF b ? 'merek' THEN v_baru.merek := _m_teks(b, 'merek', false, 'barang.merek', 40); END IF;
  IF b ? 'satuan_dasar' OR NOT v_ada THEN v_baru.satuan_dasar := lower(_m_teks(b, 'satuan_dasar', true, 'barang.satuan_dasar', 20)); END IF;
  IF b ? 'tebal_mm' THEN v_baru.tebal_mm := _m_desimal(b, 'tebal_mm', false, 'barang.tebal_mm', 2, 0, 200); END IF;
  IF b ? 'ukuran_lembar' THEN v_baru.ukuran_lembar := _m_teks(b, 'ukuran_lembar', false, 'barang.ukuran_lembar', 40); END IF;
  IF b ? 'volume_m3' THEN
    v_baru.volume_m3 := _m_desimal(b, 'volume_m3', false, 'barang.volume_m3', 5, 0, 9.99999);
    IF v_baru.volume_m3 = 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'barang.volume_m3')); END IF;
  END IF;
  IF b ? 'stok_minimum' THEN
    IF _m_jenis(b, 'stok_minimum') = 'number' THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'barang.stok_minimum'));
    END IF;
    v_baru.stok_minimum := _m_desimal(b, 'stok_minimum', false, 'barang.stok_minimum', 0, 0, 99999999999);
  END IF;
  IF b ? 'kode_barang_djp' THEN v_baru.kode_barang_djp := _m_teks(b, 'kode_barang_djp', false, 'barang.kode_barang_djp', 20); END IF;
  IF b ? 'supplier_utama_id' THEN
    v_baru.supplier_utama_id := _m_uuid(b, 'supplier_utama_id', false, 'barang.supplier_utama_id');
    IF v_baru.supplier_utama_id IS NOT NULL THEN
      IF NOT EXISTS (SELECT 1 FROM supplier s WHERE s.id = v_baru.supplier_utama_id) THEN
        PERFORM _tolak('SUPPLIER_TIDAK_DITEMUKAN', jsonb_build_object('supplier_id', v_baru.supplier_utama_id));
      END IF;
      v_baru.supplier_utama_tertunda := NULL;
    END IF;
  END IF;
  v_baru.qty_pecahan_boleh := _m_bool(b, 'qty_pecahan_boleh', 'barang.qty_pecahan_boleh',
                                      coalesce(v_lama.qty_pecahan_boleh, v_baru.satuan_dasar = 'meter'));
  v_baru.aktif := _m_bool(b, 'aktif', 'barang.aktif', v_baru.aktif);
  IF v_ada AND v_baru.satuan_dasar <> v_lama.satuan_dasar AND EXISTS (SELECT 1 FROM mutasi_stok x WHERE x.barang_id = v_id) THEN
    PERFORM _tolak('SATUAN_DASAR_TERKUNCI', jsonb_build_object('barang_id', v_id));
  END IF;
  -- [rev 3.28] the twin (decision 300), against the item as it will be saved
  IF b ? 'kembaran_kode' THEN
    IF v_kmb IS NULL THEN
      -- removing a link is the twin's store's business too (its sales depend on it): pemilik there as well
      IF v_baru.kembaran_id IS NOT NULL
         AND _peran_di(v_uid, (SELECT x.toko_id FROM barang x WHERE x.id = v_baru.kembaran_id)) IS DISTINCT FROM 'pemilik' THEN
        PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'barang.kembaran_kode'));
      END IF;
      v_baru.kembaran_id := NULL;
    ELSE
      v_p := _cari_kembaran(v_uid, v_baru, v_kmb);
      IF v_p ? 'kode' THEN
        PERFORM _tolak(v_p ->> 'kode', jsonb_build_object('kolom', 'barang.kembaran_kode') || jsonb_strip_nulls(jsonb_build_object('sebab', v_p ->> 'sebab')));
      END IF;
      v_baru.kembaran_id := (v_p ->> 'id')::uuid;
    END IF;
  END IF;
  IF v_ada AND NOT _kembaran_cocok(v_baru) THEN
    PERFORM _tolak('KEMBARAN_TIDAK_VALID', jsonb_build_object('kolom',
      CASE WHEN v_baru.satuan_dasar IS DISTINCT FROM v_lama.satuan_dasar THEN 'barang.satuan_dasar' ELSE 'barang.qty_pecahan_boleh' END,
      'sebab', 'satuan'));
  END IF;
  v_p := NULL;

  -- the units of the payload: checked before any write
  FOR u IN SELECT e FROM jsonb_array_elements(v_satuan) e LOOP
    v_s := lower(_m_teks(u, 'satuan', true, 'satuan.satuan', 20));
    IF v_s = ANY (v_dilihat) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'satuan.satuan', 'sebab', 'ganda')); END IF;
    v_dilihat := v_dilihat || v_s;
    v_isi := _m_qty(u, 'isi', 'satuan.isi');
    IF v_s = v_baru.satuan_dasar AND v_isi <> 1 THEN
      PERFORM _tolak('SATUAN_DASAR_WAJIB_ISI_1', jsonb_build_object('satuan', v_s));
    END IF;
    PERFORM _m_teks(u, 'kode_satuan_djp', false, 'satuan.kode_satuan_djp', 20);
    PERFORM _m_int(u, 'urutan', false, 'satuan.urutan', 1, 1000);
    PERFORM _m_bool(u, 'aktif', 'satuan.aktif', true);
    v_sid := _m_uuid(u, 'id', false, 'satuan.id');
    IF v_sid IS NOT NULL AND NOT EXISTS (SELECT 1 FROM satuan_jual s WHERE s.id = v_sid AND s.barang_id = v_baru.id AND s.satuan = v_s) THEN
      PERFORM _tolak('SATUAN_TIDAK_VALID', jsonb_build_object('satuan_jual_id', v_sid));
    END IF;
  END LOOP;
  IF NOT v_ada AND jsonb_array_length(v_satuan) = 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'satuan')); END IF;
  IF v_ada AND EXISTS (SELECT 1 FROM satuan_jual s WHERE s.barang_id = v_id AND s.satuan = v_baru.satuan_dasar
                         AND s.isi <> 1 AND NOT (s.satuan = ANY (v_dilihat))) THEN
    PERFORM _tolak('SATUAN_DASAR_WAJIB_ISI_1', jsonb_build_object('satuan', v_baru.satuan_dasar));
  END IF;
  IF v_baru.satuan_dasar IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'barang.satuan_dasar')); END IF;

  -- write: a new item before its units (FK). [rev 3.56] An existing item: its new base unit first when satuan_dasar changes
  -- (pass 1), then the item, then the (other) units in payload order (pass 2)
  IF NOT v_ada THEN
    INSERT INTO barang SELECT v_baru.*;
    PERFORM _audit(ctx, v_toko, 'barang', v_baru.id::text, NULL, to_jsonb(v_baru));
  END IF;
  SELECT coalesce(max(s.urutan), 0) INTO v_urut FROM satuan_jual s WHERE s.barang_id = v_baru.id;
  v_ganti_dasar := v_ada AND v_baru.satuan_dasar <> v_lama.satuan_dasar;
  FOR v_tahap IN 1..2 LOOP
    FOR u IN SELECT e FROM jsonb_array_elements(v_satuan) e LOOP
      v_s := lower(_m_teks(u, 'satuan', true, 'satuan.satuan', 20));
      CONTINUE WHEN (v_ganti_dasar AND v_s = v_baru.satuan_dasar) <> (v_tahap = 1);
      SELECT * INTO v_sl FROM satuan_jual s WHERE s.barang_id = v_baru.id AND s.satuan = v_s FOR UPDATE;
      IF FOUND THEN
        v_sb := v_sl;
        v_sb.isi := _m_qty(u, 'isi', 'satuan.isi');
        IF u ? 'kode_satuan_djp' THEN v_sb.kode_satuan_djp := _m_teks(u, 'kode_satuan_djp', false, 'satuan.kode_satuan_djp', 20); END IF;
        v_sb.urutan := coalesce(_m_int(u, 'urutan', false, 'satuan.urutan', 1, 1000), v_sl.urutan);
        v_sb.aktif := _m_bool(u, 'aktif', 'satuan.aktif', v_sl.aktif);
        IF (v_sb.isi, v_sb.kode_satuan_djp, v_sb.urutan, v_sb.aktif) IS DISTINCT FROM (v_sl.isi, v_sl.kode_satuan_djp, v_sl.urutan, v_sl.aktif) THEN
          UPDATE satuan_jual SET isi = v_sb.isi, kode_satuan_djp = v_sb.kode_satuan_djp, urutan = v_sb.urutan, aktif = v_sb.aktif,
                 diubah_pada = v_waktu, diubah_oleh = v_uid
           WHERE id = v_sl.id RETURNING * INTO v_sb;
          PERFORM _audit(ctx, v_toko, 'satuan_jual', v_sl.id::text, to_jsonb(v_sl), to_jsonb(v_sb));
        END IF;
      ELSE
        v_urut := v_urut + 1;
        INSERT INTO satuan_jual (id, barang_id, toko_id, satuan, isi, kode_satuan_djp, urutan, aktif, dibuat_pada, diubah_pada, diubah_oleh)
        VALUES (gen_random_uuid(), v_baru.id, v_baru.toko_id, v_s, _m_qty(u, 'isi', 'satuan.isi'),
                _m_teks(u, 'kode_satuan_djp', false, 'satuan.kode_satuan_djp', 20),
                coalesce(_m_int(u, 'urutan', false, 'satuan.urutan', 1, 1000), v_urut),
                _m_bool(u, 'aktif', 'satuan.aktif', true), v_waktu, v_waktu, v_uid)
        RETURNING * INTO v_sb;
        PERFORM _audit(ctx, v_toko, 'satuan_jual', v_sb.id::text, NULL, to_jsonb(v_sb));
      END IF;
    END LOOP;
    IF v_tahap = 1 AND v_ada AND (to_jsonb(v_baru) - 'diubah_pada' - 'diubah_oleh') IS DISTINCT FROM (to_jsonb(v_lama) - 'diubah_pada' - 'diubah_oleh') THEN
      UPDATE barang SET nama = v_baru.nama, kategori = v_baru.kategori, merek = v_baru.merek, satuan_dasar = v_baru.satuan_dasar,
             tebal_mm = v_baru.tebal_mm, ukuran_lembar = v_baru.ukuran_lembar, volume_m3 = v_baru.volume_m3,
             stok_minimum = v_baru.stok_minimum, supplier_utama_id = v_baru.supplier_utama_id,
             supplier_utama_tertunda = v_baru.supplier_utama_tertunda, kode_barang_djp = v_baru.kode_barang_djp,
             qty_pecahan_boleh = v_baru.qty_pecahan_boleh, aktif = v_baru.aktif, kembaran_id = v_baru.kembaran_id,
             diubah_pada = v_waktu, diubah_oleh = v_uid
       WHERE id = v_id RETURNING * INTO v_baru;
      PERFORM _audit(ctx, v_toko, 'barang', v_id::text, to_jsonb(v_lama), to_jsonb(v_baru));
    END IF;
  END LOOP;

  -- Toqoo IDs (each once in the list, compared without case)
  v_dilihat := '{}';
  FOR v_kode IN SELECT btrim(e #>> '{}', E' \t\r\n ') FROM jsonb_array_elements(v_toqoo) e LOOP
    CONTINUE WHEN v_kode = '';
    IF char_length(v_kode) > 100 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'kode_toqoo')); END IF;
    IF lower(v_kode) = ANY (v_dilihat) THEN PERFORM _tolak('KODE_TOQOO_GANDA', jsonb_build_object('kode_toqoo', v_kode)); END IF;
    v_dilihat := v_dilihat || lower(v_kode);
    v_p := _pasang_toqoo(ctx, v_baru.id, v_kode);
    IF v_p IS NOT NULL THEN v_pindah := v_pindah || jsonb_build_array(v_p); END IF;
  END LOOP;
  SELECT * INTO v_baru FROM barang WHERE id = v_baru.id;
  RETURN jsonb_build_object('data', jsonb_build_object(
      'barang', _json_baris(to_jsonb(v_baru)),
      'satuan', coalesce((SELECT jsonb_agg(_json_baris(to_jsonb(s)) ORDER BY s.urutan, s.satuan) FROM satuan_jual s WHERE s.barang_id = v_baru.id), '[]'::jsonb),
      'kode_toqoo_dipindah', v_pindah),
    'peringatan', '[]'::jsonb);
END $$;

-- Barang: ubah_harga (P, D) ------------------------------------------------------------------------------
-- Payload {versi, harga: [{satuan_jual_id, tingkat, harga | null}]}; data {harga: [{id}]} (the rows added).
-- A unit of another store, or unknown, is SATUAN_TIDAK_VALID; NULL for 'standar' is HARGA_STANDAR_WAJIB.
-- [Builder decisions] A row is added only where the price differs from the current one (as the import
-- does, 2.3.10), so a resent screen adds nothing; one (unit, tier) twice in a call is MUATAN_TIDAK_VALID;
-- after the call every unit touched must have a current Standar price (HARGA_STANDAR_WAJIB), so a tier
-- price cannot be the only price of a unit.
CREATE OR REPLACE FUNCTION _aksi_ubah_harga(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_daftar jsonb := m -> 'harga'; h jsonb; v_sj satuan_jual; v_tingkat text; v_harga bigint; v_kini harga;
  v_dilihat text[] := '{}'; v_tersentuh uuid[] := '{}'; v_id uuid; v_hasil jsonb := '[]'::jsonb; v_s uuid;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  IF jsonb_typeof(v_daftar) IS DISTINCT FROM 'array' OR jsonb_array_length(v_daftar) = 0
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(v_daftar) e WHERE jsonb_typeof(e) <> 'object') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'harga'));
  END IF;
  PERFORM _kunci_toko(v_toko);
  FOR h IN SELECT e FROM jsonb_array_elements(v_daftar) e LOOP
    v_s := _m_uuid(h, 'satuan_jual_id', true, 'harga.satuan_jual_id');
    v_tingkat := _m_pilihan(h, 'tingkat', true, 'harga.tingkat', '{standar,tukang,langganan}');
    IF NOT (h ? 'harga') THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'harga.harga')); END IF;
    v_harga := _m_uang(h, 'harga', false, 'harga.harga');
    SELECT * INTO v_sj FROM satuan_jual WHERE id = v_s;
    IF NOT FOUND OR v_sj.toko_id <> v_toko THEN PERFORM _tolak('SATUAN_TIDAK_VALID', jsonb_build_object('satuan_jual_id', v_s)); END IF;
    IF v_tingkat = 'standar' AND v_harga IS NULL THEN PERFORM _tolak('HARGA_STANDAR_WAJIB', jsonb_build_object('satuan_jual_id', v_s)); END IF;
    IF (v_s::text || '/' || v_tingkat) = ANY (v_dilihat) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'harga', 'sebab', 'ganda'));
    END IF;
    v_dilihat := v_dilihat || (v_s::text || '/' || v_tingkat);
    v_tersentuh := v_tersentuh || v_s;
    SELECT * INTO v_kini FROM harga WHERE satuan_jual_id = v_s AND tingkat = v_tingkat AND dibuat_pada <= v_waktu
     ORDER BY dibuat_pada DESC LIMIT 1;
    IF NOT FOUND OR v_kini.harga IS DISTINCT FROM v_harga THEN
      IF NOT FOUND AND v_harga IS NULL THEN CONTINUE; END IF;      -- withdrawing a tier that has no price
      v_id := gen_random_uuid();
      INSERT INTO harga (id, satuan_jual_id, barang_id, toko_id, tingkat, harga, sumber, batch_impor, dibuat_pada, dibuat_oleh)
      VALUES (v_id, v_s, v_sj.barang_id, v_toko, v_tingkat, v_harga, 'layar', NULL, v_waktu, ctx ->> 'uid');
      v_hasil := v_hasil || jsonb_build_array(jsonb_build_object('id', v_id, 'satuan_jual_id', v_s, 'tingkat', v_tingkat, 'harga', v_harga));
    END IF;
  END LOOP;
  FOREACH v_s IN ARRAY v_tersentuh LOOP
    IF coalesce((SELECT x.harga IS NULL FROM harga x WHERE x.satuan_jual_id = v_s AND x.tingkat = 'standar' AND x.dibuat_pada <= v_waktu
                  ORDER BY x.dibuat_pada DESC LIMIT 1), true) THEN
      PERFORM _tolak('HARGA_STANDAR_WAJIB', jsonb_build_object('satuan_jual_id', v_s));
    END IF;
  END LOOP;
  IF jsonb_array_length(v_hasil) > 0 THEN
    PERFORM _audit(ctx, v_toko, 'harga', (ctx ->> 'permintaan_id'), NULL, v_hasil);
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('harga', v_hasil), 'peringatan', '[]'::jsonb);
END $$;

-- Barang: impor_barang (P, D) ----------------------------------------------------------------------------
-- Payload {versi, batch_impor, barang: [{baris, a..o}], satuan_harga: [{baris, a..f, h, ubah_isi}], toqoo:
-- [{baris, kode_toqoo, nama_toqoo}]}: sheet Barang A-O, sheet Satuan & Harga A-F, Toqoo's Laporan Stok
-- Aktual ID/Kode SKU and Nama SKU (4.5 "Imports", templates notes, templat-barang version 5; [rev 3.19] column N
-- Merek, decision 289: a row without key n, as a version 5 file sends it, keeps the stored brand; [rev 3.28] column O
-- Kembaran, decision 300: a row without key o keeps the stored twin).
-- All or nothing: every row error is collected, then IMPOR_ADA_GALAT {baris: [{lembar, baris, kolom, kode,
-- pesan}]}; nothing is saved. Toqoo rows never cause it (they only warn).
-- Builder decisions:
--   * A satuan_harga row with key g (Harga modal) refuses the whole call MUATAN_TIDAK_VALID
--     {kolom: 'satuan_harga.g'}, so cost never enters the catalogue (rev 3.4). Key h (Catatan) is read
--     only for the CONTOH marker and never stored.
--   * Row codes: BARIS_CONTOH, KODE_SUDAH_DIPAKAI (a key twice in the file), KODE_TOQOO_GANDA,
--     TOKO_TIDAK_BOLEH_BERUBAH, SATUAN_DASAR_TERKUNCI, SATUAN_DASAR_WAJIB_ISI_1, HARGA_STANDAR_WAJIB,
--     BARANG_TIDAK_DITEMUKAN (a Satuan & Harga code in neither the file nor the database),
--     TOKO_TIDAK_DIKENAL / PERAN_TIDAK_BOLEH (column E names a store the caller is not pemilik of),
--     HARGA_TIDAK_VALID (a price cell; [rev 3.56] 0 too: a price is above 0, an empty cell is "no price"),
--     ISI_SATUAN_BERUBAH, and BARIS_TIDAK_VALID for any other bad cell (the column says which).
--   * [rev 3.56] The Isi (C) of a unit that exists changes only on a row that says so: ubah_isi true (a JSON boolean
--     beside the cells, set by the device once the owner has seen the old and the new Isi and said yes). Without it
--     another Isi is a row error ISI_SATUAN_BERUBAH; with it every rule of simpan_barang still holds (the base unit
--     has Isi 1; a unit with stock movements may change, as there). laporan.satuan_diubah counts the units changed.
--   * [rev 3.56] A changed Satuan dasar (F; an item without stock movements only) is written in the order of
--     simpan_barang: the new base unit, the item, the other units; so a wrong base unit is corrected by loading again.
--   * [rev 3.56] What is stored of another store's item never reaches an answer: its base unit, units, prices, stock and
--     twin are not read for the row checks of a caller who is not pemilik there, and the stored units of an item whose
--     Barang row names a store that is refused are not compared at all.
--   * An empty optional Barang cell keeps the stored value on a re-run (as K and M do); E may then be
--     empty too. Kategori keeps the spelling already stored for it (without case); Satuan values are
--     stored in lower case (the database's spelling, 2.3.9). [rev 3.19] Merek (N, at most 40) likewise: empty
--     keeps the stored brand (an import never clears one; simpan_barang does), and a brand keeps the spelling
--     already stored for it (without case) among the items of the row's own store only, never the other store's.
--   * A new item needs at least one Satuan & Harga row in the same call (a part is complete on its own).
--   * Locks (4.3, 4.6 step 2, 4.7 lock order 2a): right after the payload checks, the store lock of EVERY
--     active store in ascending id, whatever the caller's role there (as simpan_supplier / impor_supplier:
--     a code is global, so a new code must not appear in a store the import did not lock), then the
--     global supplier lock (7103, 0); every check that reads the database runs after them, so two imports
--     of one new code, or an import and simpan_barang on the other store, cannot both find it absent.
--   * Backstop: the apply loops re-read each item FOR UPDATE; an item that exists now but did not at the
--     check (or another one, or one of another store or of a store the caller does not own) refuses the
--     whole call IMPOR_ADA_GALAT with that row (column E, TOKO_TIDAK_BOLEH_BERUBAH, "berubah selama
--     impor"), never an update of what the checks did not see.
--   * Every price row added is logged per store (_audit tabel 'harga', rekaman_id the request id, sesudah
--     [{id, satuan_jual_id, barang_id, tingkat, harga, harga_lama}]), as ubah_harga logs its rows.
--   * Whole-number cells (Harga D-F, Stok minimum J) take digits only in a text cell (_desimal_teks): a
--     '.' or ',' is a row error, never a thousands separator read as a decimal one. Isi (C) and the
--     measurements (G, I) take a decimal comma or point; a text Isi shaped like a thousands group
--     ('1.500', '12,000') is ambiguous and a row error.
--   * A Toqoo ID in C that is on an item of a store the caller is not pemilik of is BARANG_TOKO_LAIN
--     (column C); Toqoo name rows for such an ID are warned and skipped.
--   * Supplier utama (K) not matched: the item keeps the typed name and the row is listed in
--     laporan.supplier_belum_cocok [{baris, kode, nama}] (4.6).
--   * [rev 3.28] Kembaran (O, decision 300): the code of the item's twin. Empty or absent keeps the stored twin (an
--     import never removes one; simpan_barang does); a cell that is no valid code is BARIS_TIDAK_VALID. The twin may
--     be an item of the same file, so the links are set last, after every item of the file is written, in row
--     order, each by _cari_kembaran (the rule of simpan_barang) against the rows as they are then; its refusals are
--     row errors of column O (PERAN_TIDAK_BOLEH, the same for a code of a store the caller does not own and for an
--     unknown one; KEMBARAN_TIDAK_VALID with the reason in words) and refuse the whole call IMPOR_ADA_GALAT, after
--     the other row errors are gone. Changing F or M of an item that is linked now (either end) is a row error
--     KEMBARAN_TIDAK_VALID of that column: the link is removed first, in the app. A link set or changed counts the
--     item in barang_diubah (once) and logs the item's before/after row.
CREATE OR REPLACE FUNCTION _aksi_impor_barang(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_uid text := ctx ->> 'uid';
  v_batch text; v_barang jsonb; v_sh jsonb; v_toqoo jsonb;
  r jsonb; v_baris int; v_galat jsonb := '[]'::jsonb; v_peringatan jsonb := '[]'::jsonb; v_amplop jsonb := '[]'::jsonb;
  v_brg jsonb := '{}'::jsonb;      -- kunci -> parsed Barang row
  v_shp jsonb := '[]'::jsonb;      -- parsed Satuan & Harga rows
  v_kunci_sh text[] := '{}'; v_toqoo_dilihat text[] := '{}'; v_ada_sh text[] := '{}';
  v_a text; v_b text; v_c text; v_d text; v_e text; v_f text; v_g text; v_h text; v_i text; v_j text;
  v_k text; v_l text; v_m text; v_kunci text; v_lama barang; v_baru barang; v_toko_b uuid; v_kode_toko text;
  v_n numeric; v_tebal numeric; v_vol numeric; v_stok numeric; v_kat text; v_ids text[]; v_x text;
  v_p jsonb; v_q jsonb; v_s satuan_jual; v_sb satuan_jual; v_kini harga; v_harga bigint; v_tingkat text;
  v_sup uuid; v_pindah jsonb := '[]'::jsonb; v_t barang_toqoo; v_nama text;
  v_barang_baru int := 0; v_barang_diubah int := 0; v_satuan_baru int := 0; v_harga_baru int := 0;
  v_satuan_diubah int := 0; v_isi numeric; v_dasar text; v_contoh text; v_lembar text; v_belum jsonb := '[]'::jsonb; v_pemilik uuid[];
  v_ketemu boolean; v_harap uuid; v_hid uuid; v_harga_log jsonb := '{}'::jsonb; v_mrk text; v_mrk_eja text;
  v_kmb text; v_terkait boolean; v_milik boolean;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_batch := _m_teks(m, 'batch_impor', true, 'batch_impor', 100);
  v_barang := coalesce(m -> 'barang', '[]'::jsonb);
  v_sh := coalesce(m -> 'satuan_harga', '[]'::jsonb);
  v_toqoo := coalesce(m -> 'toqoo', '[]'::jsonb);
  -- a known cell holding an object or an array refuses the call; other keys, of any type, are ignored (4.3)
  FOR v_lembar, v_p, v_ids IN VALUES ('barang', v_barang, '{a,b,c,d,e,f,g,h,i,j,k,l,m,n,o}'::text[]),
      ('satuan_harga', v_sh, '{a,b,c,d,e,f,g,h}'::text[]), ('toqoo', v_toqoo, '{kode_toqoo,nama_toqoo}'::text[]) LOOP
    IF jsonb_typeof(v_p) <> 'array' OR EXISTS (
         SELECT 1 FROM jsonb_array_elements(v_p) e
          WHERE jsonb_typeof(e) <> 'object' OR jsonb_typeof(e -> 'baris') IS DISTINCT FROM 'number'
             OR (e ->> 'baris')::numeric <> trunc((e ->> 'baris')::numeric) OR (e ->> 'baris')::numeric NOT BETWEEN 1 AND 1000000
             OR EXISTS (SELECT 1 FROM jsonb_each(e) c WHERE c.key = ANY (v_ids) AND jsonb_typeof(c.value) IN ('object', 'array'))) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_lembar));
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_sh) e WHERE e ? 'g') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'satuan_harga.g'));
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_sh) e WHERE e ? 'ubah_isi' AND jsonb_typeof(e -> 'ubah_isi') <> 'boolean') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'satuan_harga.ubah_isi'));
  END IF;
  -- the locks, before any read of the tables: every active store (ascending), then the supplier list
  FOR v_toko_b IN SELECT t.id FROM toko t WHERE t.aktif ORDER BY t.id LOOP PERFORM _kunci_toko(v_toko_b); END LOOP;
  PERFORM _kunci_supplier();
  SELECT coalesce(array_agg(k.toko_id ORDER BY k.toko_id), '{}') INTO v_pemilik
    FROM keanggotaan_toko k WHERE k.pengguna_uid = v_uid AND _peran_di(v_uid, k.toko_id) = 'pemilik';

  -- 1. sheet Barang
  FOR r IN SELECT e FROM jsonb_array_elements(v_barang) e LOOP
    v_baris := (r ->> 'baris')::int;
    v_a := _sel(r, 'a'); v_b := _sel(r, 'b'); v_c := _sel(r, 'c'); v_d := _sel(r, 'd'); v_e := _sel(r, 'e');
    v_f := _sel(r, 'f'); v_g := _sel(r, 'g'); v_h := _sel(r, 'h'); v_i := _sel(r, 'i'); v_j := _sel(r, 'j');
    v_k := _sel(r, 'k'); v_l := _sel(r, 'l'); v_m := _sel(r, 'm'); v_mrk := _sel(r, 'n'); v_kmb := _sel(r, 'o');
    CONTINUE WHEN coalesce(v_a, v_b, v_c, v_d, v_e, v_f, v_g, v_h, v_i, v_j, v_k, v_l, v_m, v_mrk, v_kmb) IS NULL;   -- blank row
    v_contoh := _contoh(v_a, v_b, v_l);
    IF v_contoh IS NOT NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris,
        CASE v_contoh WHEN 'kode' THEN 'A' WHEN 'nama' THEN 'B' ELSE 'L' END, 'BARIS_CONTOH'));
      CONTINUE;
    END IF;
    IF v_a IS NULL OR NOT _kode_sah(v_a) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'A', 'BARIS_TIDAK_VALID', 'Kode barang'));
      CONTINUE;
    END IF;
    v_kunci := lower(v_a);
    IF v_brg ? v_kunci THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'A', 'KODE_SUDAH_DIPAKAI', 'dua kali di berkas'));
      CONTINUE;
    END IF;
    SELECT * INTO v_lama FROM barang WHERE kode_kunci = v_kunci;
    IF NOT FOUND THEN v_lama := NULL; END IF;
    v_milik := v_lama.id IS NOT NULL AND v_lama.toko_id = ANY (v_pemilik);                 -- [rev 3.56] else nothing stored is told
    -- E: the owning store
    v_toko_b := v_lama.toko_id;
    IF v_e IS NOT NULL THEN
      v_kode_toko := _kode_toko_label(v_e);
      IF v_kode_toko IS NULL THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'E', 'BARIS_TIDAK_VALID', 'Toko pemilik'));
      ELSE
        SELECT t.id INTO v_toko_b FROM toko t WHERE t.kode = v_kode_toko;
        IF NOT FOUND THEN
          v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'E', 'TOKO_TIDAK_DIKENAL', v_e));
          v_toko_b := NULL;
        ELSIF v_lama.id IS NOT NULL AND v_lama.toko_id <> v_toko_b THEN
          v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'E', 'TOKO_TIDAK_BOLEH_BERUBAH'));
          v_toko_b := NULL;
        END IF;
      END IF;
    ELSIF v_lama.id IS NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'E', 'BARIS_TIDAK_VALID', 'Toko pemilik wajib'));
    END IF;
    IF v_toko_b IS NOT NULL AND _peran_di(v_uid, v_toko_b) IS DISTINCT FROM 'pemilik' THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'E', 'PERAN_TIDAK_BOLEH'));
    END IF;
    IF (v_b IS NULL AND v_lama.id IS NULL) OR char_length(v_b) > 100 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'B', 'BARIS_TIDAK_VALID', 'Nama barang'));
    END IF;
    IF (v_d IS NULL AND v_lama.id IS NULL) OR char_length(v_d) > 40 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'D', 'BARIS_TIDAK_VALID', 'Kategori'));
    END IF;
    IF char_length(v_mrk) > 40 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'N', 'BARIS_TIDAK_VALID', 'Merek'));
    END IF;
    IF (v_f IS NULL AND v_lama.id IS NULL) OR char_length(v_f) > 20 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'F', 'BARIS_TIDAK_VALID', 'Satuan dasar'));
    ELSIF v_milik AND v_f IS NOT NULL AND lower(v_f) <> v_lama.satuan_dasar
          AND EXISTS (SELECT 1 FROM mutasi_stok x WHERE x.barang_id = v_lama.id) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'F', 'SATUAN_DASAR_TERKUNCI'));
    END IF;
    v_tebal := _desimal_teks(r -> 'g', 2, 0, 200);
    IF v_g IS NOT NULL AND v_tebal IS NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'G', 'BARIS_TIDAK_VALID', 'Tebal 0-200, 2 desimal'));
    END IF;
    IF char_length(v_h) > 40 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'H', 'BARIS_TIDAK_VALID', 'Ukuran lembar'));
    END IF;
    v_vol := _desimal_teks(r -> 'i', 5, 0, 9.99999);
    IF v_i IS NOT NULL AND (v_vol IS NULL OR v_vol = 0) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'I', 'BARIS_TIDAK_VALID', 'Volume > 0 dan < 10, 5 desimal'));
    END IF;
    v_stok := _desimal_teks(r -> 'j', 0, 0, 99999999999);
    IF v_j IS NOT NULL AND v_stok IS NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'J', 'BARIS_TIDAK_VALID', 'Stok minimum bilangan bulat, tanpa titik atau koma'));
    END IF;
    IF char_length(regexp_replace(v_k, ' {2,}', ' ', 'g')) > 100 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'K', 'BARIS_TIDAK_VALID', 'Supplier utama'));
    END IF;
    IF v_m IS NOT NULL AND _ya_tidak(v_m) IS NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'M', 'BARIS_TIDAK_VALID', 'Ya atau Tidak'));
    END IF;
    -- [rev 3.28] O: a code (checked against the items at the end); F and M stay while the item is linked
    IF v_kmb IS NOT NULL AND NOT _kode_sah(v_kmb) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'O', 'BARIS_TIDAK_VALID', 'Kode kembaran'));
    END IF;
    v_terkait := v_milik AND (v_lama.kembaran_id IS NOT NULL OR EXISTS (SELECT 1 FROM barang x WHERE x.kembaran_id = v_lama.id));
    IF v_terkait AND v_f IS NOT NULL AND lower(v_f) <> v_lama.satuan_dasar THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'F', 'KEMBARAN_TIDAK_VALID',
        'barang berkembaran; lepas kembaran dulu'));
    END IF;
    IF v_terkait AND _ya_tidak(v_m) IS DISTINCT FROM v_lama.qty_pecahan_boleh AND _ya_tidak(v_m) IS NOT NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'M', 'KEMBARAN_TIDAK_VALID',
        'barang berkembaran; lepas kembaran dulu'));
    END IF;
    v_ids := '{}';
    IF v_c IS NOT NULL THEN
      FOR v_x IN SELECT btrim(x, E' \t\r\n ') FROM regexp_split_to_table(v_c, ',') x LOOP
        CONTINUE WHEN v_x = '';
        IF char_length(v_x) > 100 THEN
          v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'C', 'BARIS_TIDAK_VALID', 'ID Toqoo terlalu panjang'));
        ELSIF lower(v_x) = ANY (v_toqoo_dilihat) THEN
          v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'C', 'KODE_TOQOO_GANDA', v_x));
        ELSIF EXISTS (SELECT 1 FROM barang_toqoo t JOIN barang b ON b.id = t.barang_id
                       WHERE t.kode_kunci = lower(v_x) AND b.toko_id IS DISTINCT FROM v_toko_b
                         AND NOT (b.toko_id = ANY (v_pemilik))) THEN
          v_toqoo_dilihat := v_toqoo_dilihat || lower(v_x);
          v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', v_baris, 'C', 'BARANG_TOKO_LAIN', v_x));
        ELSE
          v_toqoo_dilihat := v_toqoo_dilihat || lower(v_x);
          v_ids := v_ids || v_x;
        END IF;
      END LOOP;
    END IF;
    v_kat := NULL;
    IF v_d IS NOT NULL THEN
      SELECT x.kategori INTO v_kat FROM barang x WHERE lower(x.kategori) = lower(v_d) ORDER BY x.dibuat_pada, x.id LIMIT 1;
      v_kat := coalesce(v_kat, (SELECT q.value ->> 'kategori' FROM jsonb_each(v_brg) q
                                 WHERE lower(q.value ->> 'kategori') = lower(v_d) LIMIT 1), v_d);
    END IF;
    v_mrk_eja := NULL;
    IF v_mrk IS NOT NULL THEN
      SELECT x.merek INTO v_mrk_eja FROM barang x WHERE x.toko_id = v_toko_b AND lower(x.merek) = lower(v_mrk)
       ORDER BY x.dibuat_pada, x.id LIMIT 1;
      v_mrk_eja := coalesce(v_mrk_eja, (SELECT q.value ->> 'merek' FROM jsonb_each(v_brg) q
                                         WHERE q.value ->> 'toko_id' = v_toko_b::text AND lower(q.value ->> 'merek') = lower(v_mrk)
                                         ORDER BY (q.value ->> 'baris')::int LIMIT 1), v_mrk);
    END IF;
    v_brg := v_brg || jsonb_build_object(v_kunci, jsonb_build_object(
      'baris', v_baris, 'kode', v_a, 'id', v_lama.id, 'toko_id', v_toko_b, 'nama', v_b, 'kategori', v_kat, 'merek', v_mrk_eja,
      'satuan_dasar', lower(v_f), 'dasar_akhir', coalesce(lower(v_f), CASE WHEN v_milik THEN v_lama.satuan_dasar END),
      'ganti_dasar', v_milik AND lower(v_f) <> v_lama.satuan_dasar,
      'tebal_mm', v_tebal, 'ukuran_lembar', v_h, 'volume_m3', v_vol, 'stok_minimum', v_stok,
      'supplier', regexp_replace(v_k, ' {2,}', ' ', 'g'), 'pecahan', _ya_tidak(v_m), 'toqoo', to_jsonb(v_ids),
      'kembaran', v_kmb));
  END LOOP;

  -- 2. sheet Satuan & Harga
  FOR r IN SELECT e FROM jsonb_array_elements(v_sh) e LOOP
    v_baris := (r ->> 'baris')::int;
    v_a := _sel(r, 'a'); v_b := _sel(r, 'b'); v_c := _sel(r, 'c'); v_d := _sel(r, 'd'); v_e := _sel(r, 'e');
    v_f := _sel(r, 'f'); v_h := _sel(r, 'h');
    CONTINUE WHEN coalesce(v_a, v_b, v_c, v_d, v_e, v_f, v_h) IS NULL;
    v_contoh := _contoh(v_a, NULL, v_h);
    IF v_contoh IS NOT NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, CASE v_contoh WHEN 'kode' THEN 'A' ELSE 'H' END, 'BARIS_CONTOH'));
      CONTINUE;
    END IF;
    IF v_a IS NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'A', 'BARIS_TIDAK_VALID', 'Kode barang'));
      CONTINUE;
    END IF;
    v_kunci := lower(v_a);
    v_p := v_brg -> v_kunci;
    IF v_p IS NULL THEN
      SELECT * INTO v_lama FROM barang WHERE kode_kunci = v_kunci;
      IF NOT FOUND THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'A', 'BARANG_TIDAK_DITEMUKAN', v_a));
        CONTINUE;
      END IF;
      IF _peran_di(v_uid, v_lama.toko_id) IS DISTINCT FROM 'pemilik' THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'A', 'PERAN_TIDAK_BOLEH'));
        CONTINUE;
      END IF;
      v_dasar := v_lama.satuan_dasar;
      v_p := jsonb_build_object('id', v_lama.id, 'toko_id', v_lama.toko_id);
    ELSE
      v_dasar := v_p ->> 'dasar_akhir';
    END IF;
    IF v_b IS NULL OR char_length(v_b) > 20 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'B', 'BARIS_TIDAK_VALID', 'Satuan jual'));
      CONTINUE;
    END IF;
    IF (v_kunci || '/' || lower(v_b)) = ANY (v_kunci_sh) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'B', 'KODE_SUDAH_DIPAKAI', 'dua kali di berkas'));
      CONTINUE;
    END IF;
    v_kunci_sh := v_kunci_sh || (v_kunci || '/' || lower(v_b));
    v_s := NULL;
    -- [rev 3.56] an item that exists: its stored units are read only when the caller owns its store and the Barang row's
    -- store was accepted (toko_id is NULL when it was not)
    v_milik := v_p ->> 'id' IS NOT NULL AND coalesce((v_p ->> 'toko_id')::uuid = ANY (v_pemilik), false);
    IF v_milik THEN
      SELECT * INTO v_s FROM satuan_jual s WHERE s.barang_id = (v_p ->> 'id')::uuid AND s.satuan = lower(v_b);
    END IF;
    v_isi := _desimal_teks(r -> 'c', 3, 0.001, 99999999999.999);
    IF jsonb_typeof(r -> 'c') = 'string' AND v_c ~ '^[1-9][0-9]{0,2}([.,][0-9]{3})+$' THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'C', 'BARIS_TIDAK_VALID',
        'Isi ' || v_c || ' bisa dibaca ribuan atau desimal; ketik sebagai angka'));
    ELSIF v_isi IS NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'C', 'BARIS_TIDAK_VALID', 'Isi > 0, 3 desimal'));
    ELSIF lower(v_b) = v_dasar AND v_isi <> 1 THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'C', 'SATUAN_DASAR_WAJIB_ISI_1'));
    ELSIF v_s.id IS NOT NULL AND v_isi <> v_s.isi AND (r -> 'ubah_isi') IS DISTINCT FROM 'true'::jsonb THEN   -- [rev 3.56]
      v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'C', 'ISI_SATUAN_BERUBAH',
        'tersimpan ' || replace(trim_scale(v_s.isi)::text, '.', ',') || ', di berkas ' || replace(trim_scale(v_isi)::text, '.', ',')));
    END IF;
    FOR v_x, v_tingkat IN VALUES ('d', 'standar'), ('e', 'tukang'), ('f', 'langganan') LOOP
      IF _sel(r, v_x) IS NOT NULL AND _desimal_teks(r -> v_x, 0, 1, 9000000000000) IS NULL THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, upper(v_x), 'HARGA_TIDAK_VALID',
          CASE WHEN _desimal_teks(r -> v_x, 0, 0, 0) = 0 THEN 'harga 0; kosongkan sel bila tidak ada harga'       -- [rev 3.56]
               ELSE 'rupiah bulat, tanpa titik atau koma' END));
      END IF;
    END LOOP;
    IF v_d IS NULL AND (v_milik OR v_p ->> 'id' IS NULL) AND (v_s.id IS NULL OR coalesce((SELECT x.harga IS NULL FROM harga x
          WHERE x.satuan_jual_id = v_s.id AND x.tingkat = 'standar' AND x.dibuat_pada <= v_waktu
          ORDER BY x.dibuat_pada DESC LIMIT 1), true)) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Satuan & Harga', v_baris, 'D', 'HARGA_STANDAR_WAJIB'));
    END IF;
    v_ada_sh := v_ada_sh || v_kunci;
    v_shp := v_shp || jsonb_build_array(jsonb_build_object('baris', v_baris, 'kunci', v_kunci, 'satuan', lower(v_b),
      'barang_id', v_p ->> 'id', 'dasar_baru', coalesce((v_p ->> 'ganti_dasar')::boolean, false) AND lower(v_b) = v_dasar,
      'isi', v_isi, 'standar', _desimal_teks(r -> 'd', 0, 0, 9000000000000),
      'tukang', _desimal_teks(r -> 'e', 0, 0, 9000000000000), 'langganan', _desimal_teks(r -> 'f', 0, 0, 9000000000000)));
  END LOOP;

  -- 3. whole-item rules: a new item has a unit row; a base unit that changes has isi 1 and comes with every stored unit
  FOR v_kunci, v_p IN SELECT q.key, q.value FROM jsonb_each(v_brg) q LOOP
    IF v_p ->> 'id' IS NULL AND NOT (v_kunci = ANY (v_ada_sh)) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', (v_p ->> 'baris')::int, 'A', 'BARIS_TIDAK_VALID', 'barang baru tanpa baris Satuan & Harga'));
    END IF;
    IF v_p ->> 'id' IS NOT NULL AND (v_p ->> 'toko_id')::uuid = ANY (v_pemilik) AND EXISTS (                -- [rev 3.56]
         SELECT 1 FROM satuan_jual s WHERE s.barang_id = (v_p ->> 'id')::uuid AND s.satuan = v_p ->> 'dasar_akhir' AND s.isi <> 1
            AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_shp) z WHERE z ->> 'kunci' = v_kunci AND z ->> 'satuan' = s.satuan)) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', (v_p ->> 'baris')::int, 'F', 'SATUAN_DASAR_WAJIB_ISI_1'));
    -- [rev 3.56] k7M-2: another base unit changes what every stored Isi means, so every stored unit (one that is switched
    -- off too: it can be switched on again) has a row in this call; one left out would keep an Isi of the old base unit.
    -- Not said where column F of the row is refused already (a linked item, an item with stock movements)
    ELSIF (v_p ->> 'ganti_dasar')::boolean AND (v_p ->> 'toko_id')::uuid = ANY (v_pemilik)
          AND NOT v_galat @> jsonb_build_array(jsonb_build_object('lembar', 'Barang', 'baris', (v_p ->> 'baris')::int, 'kolom', 'F')) AND EXISTS (
         SELECT 1 FROM satuan_jual s WHERE s.barang_id = (v_p ->> 'id')::uuid
            AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_shp) z WHERE z ->> 'kunci' = v_kunci AND z ->> 'satuan' = s.satuan)) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', (v_p ->> 'baris')::int, 'F', 'BARIS_TIDAK_VALID',
        'Satuan dasar berubah: semua satuan tersimpan harus ada di lembar Satuan & Harga'));
    END IF;
  END LOOP;

  IF jsonb_array_length(v_galat) > 0 THEN
    PERFORM _tolak('IMPOR_ADA_GALAT', jsonb_build_object('baris',
      (SELECT jsonb_agg(g ORDER BY g ->> 'lembar', (g ->> 'baris')::int, g ->> 'kolom') FROM jsonb_array_elements(v_galat) g)));
  END IF;

  -- 4. apply (the store and supplier locks are held since the start)

  FOR v_kunci, v_p IN SELECT q.key, q.value FROM jsonb_each(v_brg) q ORDER BY (q.value ->> 'baris')::int LOOP
    v_sup := NULL; v_nama := NULL;
    IF v_p ->> 'supplier' IS NOT NULL THEN
      SELECT s.id INTO v_sup FROM supplier s WHERE s.nama_kunci = _nama_kunci(v_p ->> 'supplier');
      IF v_sup IS NULL THEN
        v_nama := v_p ->> 'supplier';
        v_belum := v_belum || jsonb_build_array(jsonb_build_object('baris', (v_p ->> 'baris')::int, 'kode', v_p ->> 'kode',
          'nama', v_nama));
      END IF;
    END IF;
    SELECT * INTO v_lama FROM barang WHERE kode_kunci = v_kunci FOR UPDATE;
    v_ketemu := FOUND;
    IF v_ketemu IS DISTINCT FROM (v_p ->> 'id' IS NOT NULL)
       OR (v_ketemu AND (v_lama.id IS DISTINCT FROM (v_p ->> 'id')::uuid OR v_lama.toko_id IS DISTINCT FROM (v_p ->> 'toko_id')::uuid
                         OR NOT (v_lama.toko_id = ANY (v_pemilik)))) THEN
      PERFORM _tolak('IMPOR_ADA_GALAT', jsonb_build_object('baris', jsonb_build_array(
        _galat_baris('Barang', (v_p ->> 'baris')::int, 'E', 'TOKO_TIDAK_BOLEH_BERUBAH', 'berubah selama impor'))));
    END IF;
    IF NOT v_ketemu THEN
      v_baru.id := gen_random_uuid(); v_baru.toko_id := (v_p ->> 'toko_id')::uuid;
      v_baru.kode := v_p ->> 'kode'; v_baru.kode_kunci := v_kunci; v_baru.nama := v_p ->> 'nama';
      v_baru.kategori := v_p ->> 'kategori'; v_baru.merek := v_p ->> 'merek'; v_baru.satuan_dasar := v_p ->> 'satuan_dasar';
      v_baru.tebal_mm := (v_p ->> 'tebal_mm')::numeric; v_baru.ukuran_lembar := v_p ->> 'ukuran_lembar';
      v_baru.volume_m3 := (v_p ->> 'volume_m3')::numeric; v_baru.stok_minimum := (v_p ->> 'stok_minimum')::numeric;
      v_baru.supplier_utama_id := v_sup; v_baru.supplier_utama_tertunda := v_nama;
      v_baru.kode_barang_djp := NULL;
      v_baru.qty_pecahan_boleh := coalesce((v_p ->> 'pecahan')::boolean, v_baru.satuan_dasar = 'meter');
      v_baru.aktif := true; v_baru.dibuat_pada := v_waktu; v_baru.dibuat_oleh := v_uid;
      v_baru.diubah_pada := v_waktu; v_baru.diubah_oleh := v_uid;
      INSERT INTO barang SELECT v_baru.*;
      PERFORM _audit(ctx, v_baru.toko_id, 'barang', v_baru.id::text, NULL, to_jsonb(v_baru));
      v_barang_baru := v_barang_baru + 1;
    ELSE
      v_baru := v_lama;
      v_baru.nama := coalesce(v_p ->> 'nama', v_lama.nama);
      v_baru.kategori := coalesce(v_p ->> 'kategori', v_lama.kategori);
      v_baru.merek := coalesce(v_p ->> 'merek', v_lama.merek);
      v_baru.tebal_mm := coalesce((v_p ->> 'tebal_mm')::numeric, v_lama.tebal_mm);
      v_baru.ukuran_lembar := coalesce(v_p ->> 'ukuran_lembar', v_lama.ukuran_lembar);
      v_baru.volume_m3 := coalesce((v_p ->> 'volume_m3')::numeric, v_lama.volume_m3);
      v_baru.stok_minimum := coalesce((v_p ->> 'stok_minimum')::numeric, v_lama.stok_minimum);
      IF v_p ->> 'supplier' IS NOT NULL THEN
        v_baru.supplier_utama_id := v_sup; v_baru.supplier_utama_tertunda := v_nama;
      END IF;
      v_baru.qty_pecahan_boleh := coalesce((v_p ->> 'pecahan')::boolean, v_lama.qty_pecahan_boleh);
      v_baru.satuan_dasar := coalesce(v_p ->> 'satuan_dasar', v_lama.satuan_dasar);
      -- written below, after its new base unit when satuan_dasar changes (2.3.9)
    END IF;
    IF (v_p ->> 'pecahan') IS NULL AND lower(v_baru.satuan_dasar) = 'meter' AND NOT v_baru.qty_pecahan_boleh THEN
      v_amplop := v_amplop || jsonb_build_array(_peringatan('PECAHAN_KOSONG_TETAP',
        jsonb_build_object('baris', (v_p ->> 'baris')::int, 'kode', v_baru.kode)));
    END IF;
    -- units and prices of this item
    FOR v_q IN SELECT z FROM jsonb_array_elements(v_shp) z WHERE z ->> 'kunci' = v_kunci ORDER BY (z ->> 'baris')::int LOOP
      NULL;   -- applied in the loop below, shared with items that are only in the database
    END LOOP;
    IF v_lama.id IS NOT NULL THEN
      -- stored below when it changes
      v_brg := jsonb_set(v_brg, ARRAY[v_kunci], (v_brg -> v_kunci) || jsonb_build_object('id', v_lama.id,
        'baru', to_jsonb(v_baru), 'lama', to_jsonb(v_lama)));
    ELSE
      v_brg := jsonb_set(v_brg, ARRAY[v_kunci], (v_brg -> v_kunci) || jsonb_build_object('id', v_baru.id));
    END IF;
  END LOOP;

  -- units and prices (items of the file and items only in the database). [rev 3.56] Pass 1: the new base units of the items
  -- whose Satuan dasar changes, then every existing item of the file that changes; pass 2: the other units
  FOR v_tahap IN 1..2 LOOP
    FOR v_q IN SELECT z FROM jsonb_array_elements(v_shp) z WHERE (z ->> 'dasar_baru')::boolean = (v_tahap = 1)
                ORDER BY (z ->> 'baris')::int LOOP
      -- the item the checks saw (an item of the file: the row just written), else refused (backstop)
      v_harap := coalesce((v_brg -> (v_q ->> 'kunci') ->> 'id')::uuid, (v_q ->> 'barang_id')::uuid);
      SELECT * INTO v_lama FROM barang WHERE kode_kunci = v_q ->> 'kunci' FOR UPDATE;
      IF NOT FOUND OR v_lama.id IS DISTINCT FROM v_harap OR NOT (v_lama.toko_id = ANY (v_pemilik)) THEN
        PERFORM _tolak('IMPOR_ADA_GALAT', jsonb_build_object('baris', jsonb_build_array(
          _galat_baris('Satuan & Harga', (v_q ->> 'baris')::int, 'A', 'TOKO_TIDAK_BOLEH_BERUBAH', 'berubah selama impor'))));
      END IF;
      SELECT * INTO v_s FROM satuan_jual s WHERE s.barang_id = v_lama.id AND s.satuan = v_q ->> 'satuan' FOR UPDATE;
      IF NOT FOUND THEN
        INSERT INTO satuan_jual (id, barang_id, toko_id, satuan, isi, kode_satuan_djp, urutan, aktif, dibuat_pada, diubah_pada, diubah_oleh)
        VALUES (gen_random_uuid(), v_lama.id, v_lama.toko_id, v_q ->> 'satuan', (v_q ->> 'isi')::numeric, NULL,
                coalesce((SELECT max(s.urutan) FROM satuan_jual s WHERE s.barang_id = v_lama.id), 0) + 1,
                true, v_waktu, v_waktu, v_uid)
        RETURNING * INTO v_s;
        PERFORM _audit(ctx, v_lama.toko_id, 'satuan_jual', v_s.id::text, NULL, to_jsonb(v_s));
        v_satuan_baru := v_satuan_baru + 1;
      ELSIF v_s.isi <> (v_q ->> 'isi')::numeric THEN
        UPDATE satuan_jual SET isi = (v_q ->> 'isi')::numeric, diubah_pada = v_waktu, diubah_oleh = v_uid
         WHERE id = v_s.id RETURNING * INTO v_sb;
        PERFORM _audit(ctx, v_lama.toko_id, 'satuan_jual', v_s.id::text, to_jsonb(v_s), to_jsonb(v_sb));
        v_satuan_diubah := v_satuan_diubah + 1;
      END IF;
      FOR v_x, v_tingkat IN VALUES ('standar', 'standar'), ('tukang', 'tukang'), ('langganan', 'langganan') LOOP
        CONTINUE WHEN v_q ->> v_x IS NULL;                                -- an empty cell keeps the price
        v_harga := (v_q ->> v_x)::bigint;
        SELECT * INTO v_kini FROM harga WHERE satuan_jual_id = v_s.id AND tingkat = v_tingkat AND dibuat_pada <= v_waktu
         ORDER BY dibuat_pada DESC LIMIT 1;
        IF NOT FOUND OR v_kini.harga IS DISTINCT FROM v_harga THEN
          v_hid := gen_random_uuid();                                   -- v_kini is all NULL when no price was found
          INSERT INTO harga (id, satuan_jual_id, barang_id, toko_id, tingkat, harga, sumber, batch_impor, dibuat_pada, dibuat_oleh)
          VALUES (v_hid, v_s.id, v_lama.id, v_lama.toko_id, v_tingkat, v_harga, 'impor', v_batch, v_waktu, v_uid);
          v_harga_log := jsonb_set(v_harga_log, ARRAY[v_lama.toko_id::text],
            coalesce(v_harga_log -> (v_lama.toko_id::text), '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
              'id', v_hid, 'satuan_jual_id', v_s.id, 'barang_id', v_lama.id, 'tingkat', v_tingkat, 'harga', v_harga,
              'harga_lama', v_kini.harga)));
          v_harga_baru := v_harga_baru + 1;
        END IF;
      END LOOP;
    END LOOP;
    FOR v_kunci, v_p IN SELECT q.key, q.value FROM jsonb_each(v_brg) q
                         WHERE v_tahap = 1 AND q.value ? 'baru' AND (q.value -> 'baru') IS DISTINCT FROM (q.value -> 'lama')
                         ORDER BY (q.value ->> 'baris')::int LOOP
      v_baru := jsonb_populate_record(NULL::barang, v_p -> 'baru');
      UPDATE barang SET nama = v_baru.nama, kategori = v_baru.kategori, merek = v_baru.merek, satuan_dasar = v_baru.satuan_dasar,
             tebal_mm = v_baru.tebal_mm, ukuran_lembar = v_baru.ukuran_lembar, volume_m3 = v_baru.volume_m3,
             stok_minimum = v_baru.stok_minimum, supplier_utama_id = v_baru.supplier_utama_id,
             supplier_utama_tertunda = v_baru.supplier_utama_tertunda, qty_pecahan_boleh = v_baru.qty_pecahan_boleh,
             diubah_pada = v_waktu, diubah_oleh = v_uid
       WHERE id = v_baru.id RETURNING * INTO v_baru;
      PERFORM _audit(ctx, v_baru.toko_id, 'barang', v_baru.id::text, v_p -> 'lama', to_jsonb(v_baru));
      v_barang_diubah := v_barang_diubah + 1;
    END LOOP;
  END LOOP;

  -- the price rows, one audit row per store (as ubah_harga)
  FOR v_x, v_q IN SELECT q.key, q.value FROM jsonb_each(v_harga_log) q ORDER BY q.key LOOP
    PERFORM _audit(ctx, v_x::uuid, 'harga', ctx ->> 'permintaan_id', NULL, v_q);
  END LOOP;

  -- the items of the file: their Toqoo IDs; units missing from the file
  FOR v_kunci, v_p IN SELECT q.key, q.value FROM jsonb_each(v_brg) q ORDER BY (q.value ->> 'baris')::int LOOP
    FOR v_x IN SELECT jsonb_array_elements_text(v_p -> 'toqoo') LOOP
      v_q := _pasang_toqoo(ctx, (v_p ->> 'id')::uuid, v_x);
      IF v_q IS NOT NULL THEN v_pindah := v_pindah || jsonb_build_array(v_q || jsonb_build_object('baris', (v_p ->> 'baris')::int)); END IF;
    END LOOP;
    FOR v_s IN SELECT * FROM satuan_jual s WHERE s.barang_id = (v_p ->> 'id')::uuid
                  AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_shp) z WHERE z ->> 'kunci' = v_kunci AND z ->> 'satuan' = s.satuan)
                ORDER BY s.urutan LOOP
      v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('lembar', 'Satuan & Harga', 'baris', (v_p ->> 'baris')::int,
        'pesan', 'Satuan "' || v_s.satuan || '" barang ' || (v_p ->> 'kode') || ' tidak ada di berkas; tidak diubah'));
    END LOOP;
  END LOOP;

  -- [rev 3.28] the twins of column O, once every item of the file is written (a twin may be a new item of the file)
  FOR v_kunci, v_p IN SELECT q.key, q.value FROM jsonb_each(v_brg) q WHERE q.value ->> 'kembaran' IS NOT NULL
                       ORDER BY (q.value ->> 'baris')::int LOOP
    SELECT * INTO v_lama FROM barang WHERE id = (v_p ->> 'id')::uuid FOR UPDATE;
    v_q := _cari_kembaran(v_uid, v_lama, v_p ->> 'kembaran');
    IF v_q ? 'kode' THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Barang', (v_p ->> 'baris')::int, 'O', v_q ->> 'kode',
        CASE v_q ->> 'sebab' WHEN 'tidak_ditemukan' THEN 'kode tidak ditemukan'
                             WHEN 'diri_sendiri' THEN 'barang itu sendiri'
                             WHEN 'toko_sama' THEN 'kembaran harus barang toko lain'
                             WHEN 'satuan' THEN 'satuan dasar atau Boleh dijual pecahan berbeda'
                             WHEN 'berantai' THEN 'salah satu sudah berkembaran'
                             WHEN 'sudah_dipakai' THEN 'sudah menjadi kembaran barang lain' END));
      CONTINUE;
    END IF;
    CONTINUE WHEN v_lama.kembaran_id IS NOT DISTINCT FROM (v_q ->> 'id')::uuid;
    UPDATE barang SET kembaran_id = (v_q ->> 'id')::uuid, diubah_pada = v_waktu, diubah_oleh = v_uid
     WHERE id = v_lama.id RETURNING * INTO v_baru;
    PERFORM _audit(ctx, v_baru.toko_id, 'barang', v_baru.id::text, to_jsonb(v_lama), to_jsonb(v_baru));
    IF v_p ? 'baru' AND (v_p -> 'baru') IS NOT DISTINCT FROM (v_p -> 'lama') THEN v_barang_diubah := v_barang_diubah + 1; END IF;
  END LOOP;
  IF jsonb_array_length(v_galat) > 0 THEN
    PERFORM _tolak('IMPOR_ADA_GALAT', jsonb_build_object('baris',
      (SELECT jsonb_agg(g ORDER BY g ->> 'lembar', (g ->> 'baris')::int, g ->> 'kolom') FROM jsonb_array_elements(v_galat) g)));
  END IF;

  -- 5. Toqoo names (rev 3.2): never a row error
  FOR r IN SELECT e FROM jsonb_array_elements(v_toqoo) e LOOP
    v_baris := (r ->> 'baris')::int;
    v_a := _sel(r, 'kode_toqoo'); v_b := _sel(r, 'nama_toqoo');
    CONTINUE WHEN v_a IS NULL;
    SELECT * INTO v_t FROM barang_toqoo WHERE kode_kunci = lower(v_a) FOR UPDATE;
    IF NOT FOUND THEN
      v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('lembar', 'Toqoo', 'baris', v_baris,
        'pesan', 'ID Toqoo ' || v_a || ' tidak ada pada barang mana pun; diabaikan'));
      CONTINUE;
    END IF;
    IF NOT ((SELECT b.toko_id FROM barang b WHERE b.id = v_t.barang_id) = ANY (v_pemilik)) THEN
      v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('lembar', 'Toqoo', 'baris', v_baris,
        'pesan', 'ID Toqoo ' || v_a || ' ada pada barang toko lain; diabaikan'));
      CONTINUE;
    END IF;
    CONTINUE WHEN v_b IS NULL;
    IF char_length(v_b) > 100 THEN
      v_b := left(v_b, 100);
      v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('lembar', 'Toqoo', 'baris', v_baris,
        'pesan', 'Nama Toqoo ' || v_a || ' lebih dari 100 karakter; dipotong'));
    END IF;
    IF v_t.nama_toqoo IS DISTINCT FROM v_b THEN
      UPDATE barang_toqoo SET nama_toqoo = v_b, diubah_pada = v_waktu, diubah_oleh = v_uid WHERE kode_kunci = v_t.kode_kunci;
      PERFORM _audit(ctx, (SELECT toko_id FROM barang WHERE id = v_t.barang_id), 'barang_toqoo', v_t.kode_kunci,
        jsonb_build_object('nama_toqoo', v_t.nama_toqoo), jsonb_build_object('nama_toqoo', v_b));
    END IF;
  END LOOP;

  RETURN jsonb_build_object('data', jsonb_build_object('laporan', jsonb_build_object(
      'barang_baru', v_barang_baru, 'barang_diubah', v_barang_diubah, 'satuan_baru', v_satuan_baru,
      'satuan_diubah', v_satuan_diubah, 'harga_baru', v_harga_baru, 'kode_toqoo_dipindah', v_pindah, 'supplier_belum_cocok', v_belum,
      'peringatan', v_peringatan)),
    'peringatan', v_amplop);
END $$;

-- Pelanggan: shared checks of simpan_pelanggan and impor_pelanggan -----------------------------------------
-- A 16-digit NPWP or NIK (2.3.11 faktur and komisi rules).
CREATE OR REPLACE FUNCTION _id16(p_jenis text, p_nomor text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(p_jenis IN ('npwp', 'nik') AND p_nomor ~ '^[0-9]{16}$', false)
$$;

-- Pelanggan: simpan_pelanggan (J, D) ---------------------------------------------------------------------
-- Payload {versi, pelanggan: {id | null, kode, nama, telepon, alamat, jenis, orang_badan, jenis_identitas,
-- nomor_identitas, jenis_nota_biasa, terima_komisi, catatan_kasir, aktif}}. Any selling role may create
-- or edit a customer; only pemilik may change terima_komisi (UBAH_KHUSUS_PEMILIK). Umum is never edited.
-- [Builder decision] The tax identity of an existing commission or faktur customer (stored or new
-- terima_komisi true, or stored or new jenis_nota_biasa faktur_pajak) is owner-only too: a non-pemilik
-- changing its jenis_identitas, nomor_identitas, nama or orang_badan is UBAH_KHUSUS_PEMILIK {kolom}, so the
-- commission payee or the faktur buyer cannot be moved to another NPWP/NIK without the owner. Moving an
-- existing customer off faktur_pajak is owner-only too (UBAH_KHUSUS_PEMILIK {kolom: 'jenis_nota_biasa'}),
-- as terima_komisi is, so the rule cannot be passed by switching to eceran, changing the identity, and
-- switching back. [rev 3.54] (decision 402) The same for a customer with a stored 16-digit NPWP/NIK who has ever been
-- paid a commission (any bayar_komisi row, cancelled or not, of any store): the PPh 21 was withheld in that name. The
-- first entry of an identity stays open to every selling role. Switching an eceran customer to faktur_pajak, and creating a customer, stay open to every
-- selling role.
-- [rev 3.56] Switching a customer off (aktif true -> false) while he has an open tempo balance in any store is
-- PELANGGAN_MASIH_BERUTANG: "Bayar tempo" lists active customers only, so his debt could no longer be paid. It names no
-- store and no amount (the caller may not be a member of that store). A call with aktif false takes every store lock first
-- (ascending, 4.3), so a tempo sale being saved at the same moment is either counted here or refused as nonaktif there.
-- Codes (the 4.5 row): KODE_SUDAH_DIPAKAI, IDENTITAS_TIDAK_VALID (a number without its type, a bad
-- NPWP/NIK, terima_komisi without a 16-digit NPWP/NIK, or jenis_nota_biasa faktur_pajak without a 16-digit
-- NPWP/NIK {kolom: 'nomor_identitas', sebab: 'faktur_pajak'} or without an address {kolom: 'alamat',
-- sebab: 'faktur_pajak'}), UBAH_KHUSUS_PEMILIK. The audit rows carry toko_id NULL (a global row).
CREATE OR REPLACE FUNCTION _aksi_simpan_pelanggan(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_uid text := ctx ->> 'uid'; v_peran text;
  p jsonb; v_id uuid; v_ada boolean; v_lama pelanggan; v_baru pelanggan; v_kode text;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  p := m -> 'pelanggan';
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pelanggan')); END IF;
  v_id := _m_uuid(p, 'id', false, 'pelanggan.id');
  IF v_id = '00000000-0000-0000-0000-000000000001' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pelanggan.id', 'sebab', 'umum'));
  END IF;
  IF v_id IS NOT NULL THEN
    IF p -> 'aktif' = 'false'::jsonb THEN
      FOR v_toko IN SELECT t.id FROM toko t ORDER BY t.id LOOP PERFORM _kunci_toko(v_toko); END LOOP;
    END IF;
    SELECT * INTO v_lama FROM pelanggan WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN PERFORM _tolak('PELANGGAN_TIDAK_DITEMUKAN', jsonb_build_object('pelanggan_id', v_id)); END IF;
    v_ada := true; v_baru := v_lama;
    IF p ? 'kode' AND _m_teks(p, 'kode', true, 'pelanggan.kode', 20) <> v_lama.kode THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pelanggan.kode', 'sebab', 'tidak_boleh_berubah'));
    END IF;
  ELSE
    v_ada := false;
    v_kode := _m_teks(p, 'kode', true, 'pelanggan.kode', 20);
    IF NOT _kode_sah(v_kode) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pelanggan.kode')); END IF;
    IF EXISTS (SELECT 1 FROM pelanggan x WHERE x.kode_kunci = lower(v_kode)) THEN
      PERFORM _tolak('KODE_SUDAH_DIPAKAI', jsonb_build_object('kode', v_kode));
    END IF;
    v_baru.id := gen_random_uuid(); v_baru.kode := v_kode; v_baru.kode_kunci := lower(v_kode);
    v_baru.jenis_nota_biasa := 'eceran'; v_baru.terima_komisi := false; v_baru.aktif := true;
    v_baru.dibuat_pada := v_waktu; v_baru.dibuat_oleh := v_uid; v_baru.diubah_pada := v_waktu; v_baru.diubah_oleh := v_uid;
  END IF;
  IF p ? 'nama' OR NOT v_ada THEN v_baru.nama := _m_teks(p, 'nama', true, 'pelanggan.nama', 100); END IF;
  IF p ? 'telepon' THEN v_baru.telepon := _m_teks(p, 'telepon', false, 'pelanggan.telepon', 40); END IF;
  IF p ? 'alamat' THEN v_baru.alamat := _m_teks(p, 'alamat', false, 'pelanggan.alamat', 250); END IF;
  IF p ? 'jenis' OR NOT v_ada THEN v_baru.jenis := _m_pilihan(p, 'jenis', true, 'pelanggan.jenis', '{langganan,tukang,kontraktor,internal}'); END IF;
  IF p ? 'orang_badan' OR NOT v_ada THEN v_baru.orang_badan := _m_pilihan(p, 'orang_badan', true, 'pelanggan.orang_badan', '{orang_pribadi,badan}'); END IF;
  IF p ? 'jenis_identitas' THEN v_baru.jenis_identitas := _m_pilihan(p, 'jenis_identitas', false, 'pelanggan.jenis_identitas', '{npwp,nik,paspor,lainnya}'); END IF;
  IF p ? 'nomor_identitas' THEN v_baru.nomor_identitas := _m_teks(p, 'nomor_identitas', false, 'pelanggan.nomor_identitas', 40); END IF;
  IF p ? 'jenis_nota_biasa' THEN
    v_baru.jenis_nota_biasa := coalesce(_m_pilihan(p, 'jenis_nota_biasa', false, 'pelanggan.jenis_nota_biasa', '{eceran,faktur_pajak}'), 'eceran');
  END IF;
  v_baru.terima_komisi := _m_bool(p, 'terima_komisi', 'pelanggan.terima_komisi', v_baru.terima_komisi);
  IF p ? 'catatan_kasir' THEN v_baru.catatan_kasir := _m_teks(p, 'catatan_kasir', false, 'pelanggan.catatan_kasir', 200); END IF;
  v_baru.aktif := _m_bool(p, 'aktif', 'pelanggan.aktif', v_baru.aktif);
  IF v_ada AND v_lama.aktif AND NOT v_baru.aktif AND EXISTS (
       SELECT 1 FROM toko t, LATERAL _saldo_tempo(t.id, v_lama.id, tanggal_wib(v_waktu)) x WHERE x.saldo > 0) THEN
    PERFORM _tolak('PELANGGAN_MASIH_BERUTANG');
  END IF;
  IF v_baru.terima_komisi IS DISTINCT FROM coalesce(v_lama.terima_komisi, false) AND v_peran <> 'pemilik' THEN
    PERFORM _tolak('UBAH_KHUSUS_PEMILIK', jsonb_build_object('kolom', 'terima_komisi'));
  END IF;
  IF v_ada AND v_peran <> 'pemilik' AND v_lama.jenis_nota_biasa = 'faktur_pajak' AND v_baru.jenis_nota_biasa <> 'faktur_pajak' THEN
    PERFORM _tolak('UBAH_KHUSUS_PEMILIK', jsonb_build_object('kolom', 'jenis_nota_biasa'));
  END IF;
  IF v_ada AND v_peran <> 'pemilik'
     AND (v_lama.terima_komisi OR v_baru.terima_komisi
          OR v_lama.jenis_nota_biasa = 'faktur_pajak' OR v_baru.jenis_nota_biasa = 'faktur_pajak'
          OR (_id16(v_lama.jenis_identitas, v_lama.nomor_identitas)                                    -- [rev 3.54] (decision 402)
              AND EXISTS (SELECT 1 FROM bayar_komisi b WHERE b.penerima_id = v_lama.id))) THEN
    FOREACH v_kode IN ARRAY ARRAY['jenis_identitas', 'nomor_identitas', 'nama', 'orang_badan'] LOOP
      IF to_jsonb(v_baru) -> v_kode IS DISTINCT FROM to_jsonb(v_lama) -> v_kode THEN
        PERFORM _tolak('UBAH_KHUSUS_PEMILIK', jsonb_build_object('kolom', v_kode));
      END IF;
    END LOOP;
  END IF;
  IF v_baru.nomor_identitas IS NOT NULL AND v_baru.jenis_identitas IS NULL THEN
    PERFORM _tolak('IDENTITAS_TIDAK_VALID', jsonb_build_object('kolom', 'jenis_identitas'));
  END IF;
  IF v_baru.jenis_identitas IN ('npwp', 'nik') AND v_baru.nomor_identitas !~ '^[0-9]{16}$' THEN
    PERFORM _tolak('IDENTITAS_TIDAK_VALID', jsonb_build_object('kolom', 'nomor_identitas'));
  END IF;
  IF v_baru.jenis_nota_biasa = 'faktur_pajak' THEN
    IF NOT _id16(v_baru.jenis_identitas, v_baru.nomor_identitas) THEN
      PERFORM _tolak('IDENTITAS_TIDAK_VALID', jsonb_build_object('kolom', 'nomor_identitas', 'sebab', 'faktur_pajak'));
    END IF;
    IF coalesce(btrim(v_baru.alamat), '') = '' THEN
      PERFORM _tolak('IDENTITAS_TIDAK_VALID', jsonb_build_object('kolom', 'alamat', 'sebab', 'faktur_pajak'));
    END IF;
  END IF;
  IF v_baru.terima_komisi AND NOT _id16(v_baru.jenis_identitas, v_baru.nomor_identitas) THEN
    PERFORM _tolak('IDENTITAS_TIDAK_VALID', jsonb_build_object('kolom', 'terima_komisi'));
  END IF;
  IF NOT v_ada THEN
    INSERT INTO pelanggan SELECT v_baru.*;
    PERFORM _audit(ctx, NULL, 'pelanggan', v_baru.id::text, NULL, to_jsonb(v_baru));
  ELSIF (to_jsonb(v_baru) - 'diubah_pada' - 'diubah_oleh') IS DISTINCT FROM (to_jsonb(v_lama) - 'diubah_pada' - 'diubah_oleh') THEN
    UPDATE pelanggan SET nama = v_baru.nama, telepon = v_baru.telepon, alamat = v_baru.alamat, jenis = v_baru.jenis,
           orang_badan = v_baru.orang_badan, jenis_identitas = v_baru.jenis_identitas, nomor_identitas = v_baru.nomor_identitas,
           jenis_nota_biasa = v_baru.jenis_nota_biasa, terima_komisi = v_baru.terima_komisi,
           catatan_kasir = v_baru.catatan_kasir, aktif = v_baru.aktif, diubah_pada = v_waktu, diubah_oleh = v_uid
     WHERE id = v_id RETURNING * INTO v_baru;
    PERFORM _audit(ctx, NULL, 'pelanggan', v_id::text, to_jsonb(v_lama), to_jsonb(v_baru));
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('pelanggan', _json_baris(to_jsonb(v_baru))), 'peringatan', '[]'::jsonb);
END $$;

-- Pelanggan: simpan_syarat_pelanggan (P, D) --------------------------------------------------------------
-- Payload {versi, pelanggan_id, tingkat_harga, tempo_boleh, limit_tempo, lama_tempo_hari} for the envelope
-- store. [Builder decision] The payload is the whole row (absent: standar, false, NULL, NULL), as the
-- terms form shows all four. Umum has no terms (PELANGGAN_TIDAK_DITEMUKAN).
CREATE OR REPLACE FUNCTION _aksi_simpan_syarat_pelanggan(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_pel uuid; v_lama syarat_pelanggan_toko; v_baru syarat_pelanggan_toko; v_ada boolean;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_pel := _m_uuid(m, 'pelanggan_id', true, 'pelanggan_id');
  IF v_pel = '00000000-0000-0000-0000-000000000001' OR NOT EXISTS (SELECT 1 FROM pelanggan p WHERE p.id = v_pel) THEN
    PERFORM _tolak('PELANGGAN_TIDAK_DITEMUKAN', jsonb_build_object('pelanggan_id', v_pel));
  END IF;
  v_baru.pelanggan_id := v_pel; v_baru.toko_id := v_toko;
  v_baru.tingkat_harga := coalesce(_m_pilihan(m, 'tingkat_harga', false, 'tingkat_harga', '{standar,tukang,langganan}'), 'standar');
  v_baru.tempo_boleh := _m_bool(m, 'tempo_boleh', 'tempo_boleh', false);
  v_baru.limit_tempo := _m_uang(m, 'limit_tempo', false, 'limit_tempo');
  v_baru.lama_tempo_hari := _m_int(m, 'lama_tempo_hari', false, 'lama_tempo_hari', 1, 365);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_lama FROM syarat_pelanggan_toko WHERE pelanggan_id = v_pel AND toko_id = v_toko FOR UPDATE;
  v_ada := FOUND;
  IF NOT v_ada THEN
    INSERT INTO syarat_pelanggan_toko (pelanggan_id, toko_id, tingkat_harga, tempo_boleh, limit_tempo, lama_tempo_hari,
                                       dibuat_pada, diubah_pada, diubah_oleh)
    VALUES (v_pel, v_toko, v_baru.tingkat_harga, v_baru.tempo_boleh, v_baru.limit_tempo, v_baru.lama_tempo_hari,
            v_waktu, v_waktu, ctx ->> 'uid') RETURNING * INTO v_baru;
    PERFORM _audit(ctx, v_toko, 'syarat_pelanggan_toko', v_pel || '/' || v_toko, NULL, to_jsonb(v_baru));
  ELSIF (v_baru.tingkat_harga, v_baru.tempo_boleh, v_baru.limit_tempo, v_baru.lama_tempo_hari)
        IS DISTINCT FROM (v_lama.tingkat_harga, v_lama.tempo_boleh, v_lama.limit_tempo, v_lama.lama_tempo_hari) THEN
    UPDATE syarat_pelanggan_toko SET tingkat_harga = v_baru.tingkat_harga, tempo_boleh = v_baru.tempo_boleh,
           limit_tempo = v_baru.limit_tempo, lama_tempo_hari = v_baru.lama_tempo_hari, diubah_pada = v_waktu, diubah_oleh = ctx ->> 'uid'
     WHERE pelanggan_id = v_pel AND toko_id = v_toko RETURNING * INTO v_baru;
    PERFORM _audit(ctx, v_toko, 'syarat_pelanggan_toko', v_pel || '/' || v_toko, to_jsonb(v_lama), to_jsonb(v_baru));
  ELSE
    v_baru := v_lama;
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('syarat', _json_baris(to_jsonb(v_baru))), 'peringatan', '[]'::jsonb);
END $$;

-- Proyek: simpan_proyek (J, D) [rev 3.52] (decision 385) ----------------------------------------------------------
-- Payload {versi, proyek: {id | null, nama, tukang_id, pemilik_rumah, alamat, catatan, aktif}}. A project is shared by
-- both stores (no store column, like pelanggan); any selling role may create or edit one (never admin, the 4.5 matrix).
-- Create: nama (1..80) and tukang_id required; the tukang must exist, be active, not be Umum and not be jenis
-- 'internal' (PROYEK_TUKANG_TIDAK_VALID {tukang_id}). Edit: every key but id may be left out (kept); an unknown id is
-- PROYEK_TIDAK_VALID {proyek_id}; a tukang_id other than the stored one is PROYEK_TUKANG_TETAP {proyek_id, tukang_id: the stored one} (make a new project);
-- [Builder decision] the stored tukang is not checked again on an edit, so a project of a tukang switched off later
-- can still be renamed or switched off. One name per tukang, compared by _nama_kunci (case and spaces folded):
-- PROYEK_SUDAH_ADA {proyek_id}. The tukang row is locked (FOR NO KEY UPDATE) first, so two saves for one tukang are
-- serialized and the name check cannot race (a nota's FK check takes only KEY SHARE, so selling is not held up).
-- Malformed fields: MUATAN_TIDAK_VALID {kolom} as simpan_pelanggan. The audit rows carry toko_id NULL (a global row).
CREATE OR REPLACE FUNCTION _aksi_simpan_proyek(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  p jsonb; v_id uuid; v_ada boolean; v_tukang uuid; v_nama text; v_pemilik text; v_alamat text; v_catatan text;
  v_aktif boolean; v_tk pelanggan; v_lama proyek; v_baru proyek;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  IF _m_jenis(m, 'proyek') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'proyek')); END IF;
  p := m -> 'proyek';
  v_id := _m_uuid(p, 'id', false, 'proyek.id');
  v_ada := v_id IS NOT NULL;
  v_tukang := _m_uuid(p, 'tukang_id', NOT v_ada, 'proyek.tukang_id');
  v_nama := _m_teks(p, 'nama', NOT v_ada OR p ? 'nama', 'proyek.nama', 80);
  v_pemilik := _m_teks(p, 'pemilik_rumah', false, 'proyek.pemilik_rumah', 80);
  v_alamat := _m_teks(p, 'alamat', false, 'proyek.alamat', 200);
  v_catatan := _m_teks(p, 'catatan', false, 'proyek.catatan', 200);
  v_aktif := _m_bool(p, 'aktif', 'proyek.aktif', NULL);
  IF v_ada THEN
    SELECT * INTO v_lama FROM proyek WHERE id = v_id;
    IF NOT FOUND THEN PERFORM _tolak('PROYEK_TIDAK_VALID', jsonb_build_object('proyek_id', v_id)); END IF;
    IF v_tukang IS NOT NULL AND v_tukang <> v_lama.tukang_id THEN
      PERFORM _tolak('PROYEK_TUKANG_TETAP', jsonb_build_object('proyek_id', v_id, 'tukang_id', v_lama.tukang_id));
    END IF;
    v_tukang := v_lama.tukang_id;
  END IF;
  -- the tukang row first (serializes the saves of one tukang), then the project row
  SELECT * INTO v_tk FROM pelanggan x WHERE x.id = v_tukang FOR NO KEY UPDATE;
  IF NOT v_ada AND (NOT FOUND OR NOT v_tk.aktif OR v_tk.id = '00000000-0000-0000-0000-000000000001' OR v_tk.jenis = 'internal') THEN
    PERFORM _tolak('PROYEK_TUKANG_TIDAK_VALID', jsonb_build_object('tukang_id', v_tukang));
  END IF;
  IF v_ada THEN
    -- [rev 3.53] (decision 395) NO KEY UPDATE: a nota's FK check on proyek_id takes KEY SHARE, so a sale naming the
    -- project is not held up by an edit. The UPDATE below names nama_kunci (a column of proyek_tukang_nama_uidx) only
    -- when the name key changes: with a BEFORE trigger on the table PostgreSQL locks the row FOR UPDATE whenever the
    -- SET list names a unique-index column, changed or not. So only a rename to a new name key still holds a sale
    -- naming the project until this action commits.
    SELECT * INTO v_lama FROM proyek WHERE id = v_id FOR NO KEY UPDATE;
    v_baru := v_lama;
    v_baru.nama := coalesce(v_nama, v_lama.nama);
    v_baru.pemilik_rumah := CASE WHEN p ? 'pemilik_rumah' THEN v_pemilik ELSE v_lama.pemilik_rumah END;
    v_baru.alamat := CASE WHEN p ? 'alamat' THEN v_alamat ELSE v_lama.alamat END;
    v_baru.catatan := CASE WHEN p ? 'catatan' THEN v_catatan ELSE v_lama.catatan END;
    v_baru.aktif := coalesce(v_aktif, v_lama.aktif);
  ELSE
    v_baru.id := gen_random_uuid(); v_baru.tukang_id := v_tukang; v_baru.nama := v_nama;
    v_baru.pemilik_rumah := v_pemilik; v_baru.alamat := v_alamat; v_baru.catatan := v_catatan;
    v_baru.aktif := coalesce(v_aktif, true);
    v_baru.dibuat_pada := v_waktu; v_baru.dibuat_oleh := v_uid; v_baru.diubah_pada := v_waktu; v_baru.diubah_oleh := v_uid;
  END IF;
  v_baru.nama_kunci := _nama_kunci(v_baru.nama);
  IF EXISTS (SELECT 1 FROM proyek x WHERE x.tukang_id = v_tukang AND x.nama_kunci = v_baru.nama_kunci AND x.id <> v_baru.id) THEN
    PERFORM _tolak('PROYEK_SUDAH_ADA', jsonb_build_object('proyek_id',
      (SELECT x.id FROM proyek x WHERE x.tukang_id = v_tukang AND x.nama_kunci = v_baru.nama_kunci AND x.id <> v_baru.id)));
  END IF;
  IF NOT v_ada THEN
    INSERT INTO proyek (id, nama, nama_kunci, tukang_id, pemilik_rumah, alamat, catatan, aktif,
                        dibuat_pada, dibuat_oleh, diubah_pada, diubah_oleh)
    VALUES (v_baru.id, v_baru.nama, v_baru.nama_kunci, v_baru.tukang_id, v_baru.pemilik_rumah, v_baru.alamat, v_baru.catatan,
            v_baru.aktif, v_baru.dibuat_pada, v_baru.dibuat_oleh, v_baru.diubah_pada, v_baru.diubah_oleh)
    RETURNING * INTO v_baru;
    PERFORM _audit(ctx, NULL, 'proyek', v_baru.id::text, NULL, to_jsonb(v_baru));
  ELSIF (to_jsonb(v_baru) - 'diubah_pada' - 'diubah_oleh') IS DISTINCT FROM (to_jsonb(v_lama) - 'diubah_pada' - 'diubah_oleh') THEN
    IF v_baru.nama_kunci = v_lama.nama_kunci THEN   -- [rev 3.53] (decision 395) no key column in the SET list: see above
      UPDATE proyek SET nama = v_baru.nama, pemilik_rumah = v_baru.pemilik_rumah,
             alamat = v_baru.alamat, catatan = v_baru.catatan, aktif = v_baru.aktif, diubah_pada = v_waktu, diubah_oleh = v_uid
       WHERE id = v_id RETURNING * INTO v_baru;
    ELSE
      UPDATE proyek SET nama = v_baru.nama, nama_kunci = v_baru.nama_kunci, pemilik_rumah = v_baru.pemilik_rumah,
             alamat = v_baru.alamat, catatan = v_baru.catatan, aktif = v_baru.aktif, diubah_pada = v_waktu, diubah_oleh = v_uid
       WHERE id = v_id RETURNING * INTO v_baru;
    END IF;
    PERFORM _audit(ctx, NULL, 'proyek', v_id::text, to_jsonb(v_lama), to_jsonb(v_baru));
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('proyek', _json_baris(to_jsonb(v_baru))), 'peringatan', '[]'::jsonb);
END $$;

-- One Pelanggan row of the file merged onto a stored customer (p_lama, all NULL for a new code): the
-- columns A-I and R by the rules below, the row errors of those cells, and the faktur/komisi downgrade.
-- Returns {baru: <pelanggan row>, galat: [...], turun: [...]}. Shared by both steps of impor_pelanggan.
CREATE OR REPLACE FUNCTION _impor_pelanggan_gabung(r jsonb, p_lama pelanggan, p_baris int) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE
  v_ada boolean := p_lama.id IS NOT NULL; v_baru pelanggan := p_lama; v_s text := _sel(r, 's');
  v_galat jsonb := '[]'::jsonb; v_turun jsonb := '[]'::jsonb;
  v_jenis text; v_ob text; v_ji text; v_jn text; v_tk boolean;
BEGIN
  IF NOT v_ada THEN
    v_baru.kode := v_s; v_baru.kode_kunci := lower(v_s); v_baru.jenis_nota_biasa := 'eceran'; v_baru.terima_komisi := false;
  END IF;
  -- A nama, B telepon, C alamat
  IF _sel(r, 'a') IS NULL AND NOT v_ada OR char_length(_sel(r, 'a')) > 100 THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'A', 'BARIS_TIDAK_VALID', 'Nama'));
  END IF;
  v_baru.nama := coalesce(_sel(r, 'a'), v_baru.nama);
  IF jsonb_typeof(r -> 'b') = 'number' THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'B', 'BARIS_TIDAK_VALID', 'Telepon tersimpan sebagai angka'));
  ELSIF char_length(_sel(r, 'b')) > 40 THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'B', 'BARIS_TIDAK_VALID', 'Telepon'));
  END IF;
  v_baru.telepon := coalesce(_sel(r, 'b'), v_baru.telepon);
  IF char_length(_sel(r, 'c')) > 250 THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'C', 'BARIS_TIDAK_VALID', 'Alamat'));
  END IF;
  v_baru.alamat := coalesce(_sel(r, 'c'), v_baru.alamat);
  -- D jenis, E orang/badan, F jenis identitas, G nomor, H jenis nota, I komisi (list values without case)
  v_jenis := CASE lower(_sel(r, 'd')) WHEN 'langganan' THEN 'langganan' WHEN 'tukang' THEN 'tukang'
               WHEN 'kontraktor' THEN 'kontraktor' WHEN 'internal' THEN 'internal' END;
  IF (_sel(r, 'd') IS NOT NULL AND v_jenis IS NULL) OR (_sel(r, 'd') IS NULL AND NOT v_ada) THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'D', 'BARIS_TIDAK_VALID', 'Jenis'));
  END IF;
  v_baru.jenis := coalesce(v_jenis, v_baru.jenis);
  v_ob := CASE lower(regexp_replace(coalesce(_sel(r, 'e'), ''), '[\s_]+', ' ', 'g'))
            WHEN 'orang pribadi' THEN 'orang_pribadi' WHEN 'badan' THEN 'badan' END;
  IF (_sel(r, 'e') IS NOT NULL AND v_ob IS NULL) OR (_sel(r, 'e') IS NULL AND NOT v_ada) THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'E', 'BARIS_TIDAK_VALID', 'Orang/Badan'));
  END IF;
  v_baru.orang_badan := coalesce(v_ob, v_baru.orang_badan);
  v_ji := CASE lower(_sel(r, 'f')) WHEN 'npwp' THEN 'npwp' WHEN 'nik' THEN 'nik' WHEN 'paspor' THEN 'paspor' WHEN 'lainnya' THEN 'lainnya' END;
  IF _sel(r, 'f') IS NOT NULL AND v_ji IS NULL THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'F', 'BARIS_TIDAK_VALID', 'Jenis identitas'));
  END IF;
  v_baru.jenis_identitas := coalesce(v_ji, v_baru.jenis_identitas);
  IF jsonb_typeof(r -> 'g') = 'number' THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'G', 'IDENTITAS_TIDAK_VALID', 'tersimpan sebagai angka'));
  END IF;
  v_baru.nomor_identitas := coalesce(_sel(r, 'g'), v_baru.nomor_identitas);
  IF v_baru.nomor_identitas IS NOT NULL AND (v_baru.jenis_identitas IS NULL
       OR (v_baru.jenis_identitas IN ('npwp', 'nik') AND v_baru.nomor_identitas !~ '^[0-9]{16}$')
       OR char_length(v_baru.nomor_identitas) > 40) THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'G', 'IDENTITAS_TIDAK_VALID'));
  END IF;
  v_jn := CASE lower(regexp_replace(coalesce(_sel(r, 'h'), ''), '[\s_]+', ' ', 'g'))
            WHEN 'eceran' THEN 'eceran' WHEN 'faktur pajak' THEN 'faktur_pajak' END;
  IF _sel(r, 'h') IS NOT NULL AND v_jn IS NULL THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'H', 'BARIS_TIDAK_VALID', 'Jenis nota biasa'));
  END IF;
  v_baru.jenis_nota_biasa := coalesce(v_jn, v_baru.jenis_nota_biasa);
  v_tk := _ya_tidak(_sel(r, 'i'));
  IF _sel(r, 'i') IS NOT NULL AND v_tk IS NULL THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'I', 'BARIS_TIDAK_VALID', 'Ya atau Tidak'));
  END IF;
  v_baru.terima_komisi := coalesce(v_tk, v_baru.terima_komisi);
  IF char_length(_sel(r, 'r')) > 200 THEN
    v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', p_baris, 'R', 'BARIS_TIDAK_VALID', 'Catatan kasir'));
  END IF;
  v_baru.catatan_kasir := coalesce(_sel(r, 'r'), v_baru.catatan_kasir);
  -- the downgrade (templates note: the copy sent without identity numbers)
  IF v_baru.jenis_nota_biasa = 'faktur_pajak'
     AND NOT (_id16(v_baru.jenis_identitas, v_baru.nomor_identitas) AND coalesce(btrim(v_baru.alamat), '') <> '') THEN
    v_baru.jenis_nota_biasa := 'eceran';
    v_turun := v_turun || jsonb_build_array(jsonb_build_object('baris', p_baris, 'kode', v_s, 'kolom', 'H',
                                                               'dari', 'faktur_pajak', 'ke', 'eceran'));
  END IF;
  IF v_baru.terima_komisi AND NOT _id16(v_baru.jenis_identitas, v_baru.nomor_identitas) THEN
    v_baru.terima_komisi := false;
    v_turun := v_turun || jsonb_build_array(jsonb_build_object('baris', p_baris, 'kode', v_s, 'kolom', 'I',
                                                               'dari', true, 'ke', false));
  END IF;
  RETURN jsonb_build_object('baru', to_jsonb(v_baru), 'galat', v_galat, 'turun', v_turun);
END $$;

-- Pelanggan: impor_pelanggan (P, D) ----------------------------------------------------------------------
-- Payload {versi, batch_impor, pelanggan: [{baris, a..s}]}: sheet Pelanggan A-S of templat-pelanggan
-- version 4. A row with key t (Nama di Toqoo, version 3 and earlier) refuses the whole call
-- MUATAN_TIDAK_VALID {kolom: 'pelanggan.t'}, as 10.2 (impor.test.ts) asks ("a pelanggan row with key t
-- likewise", next to satuan_harga.g): rev 3.4 customers carry no Toqoo name, and the web app drops an
-- older file's column T before sending (4.5), so a t key means a stale parser. Other unknown keys (a
-- formula column), of any type, are ignored (4.3); a known cell holding an object or an array refuses
-- the call MUATAN_TIDAK_VALID {kolom: 'pelanggan'}. Every store the caller is pemilik of is locked, in
-- ascending id, right after the payload checks (4.3), so the terms checks and writes see one state.
-- Customers are global rows that simpan_pelanggan (any selling role) edits under a row lock only, without
-- a store lock: step 1 checks every row against the stored customer without a lock, and step 2 locks
-- each customer (SELECT ... FOR UPDATE by kode_kunci) and merges the file row's cells onto the row as it
-- is then, with the faktur/komisi downgrade worked out again, so an edit committed in between is kept
-- (never overwritten by the step-1 snapshot). A row that no longer passes after that merge refuses the
-- call IMPOR_ADA_GALAT; a code created in between is updated, not inserted twice.
-- Rules (4.5 "Imports"): blank rows skipped; CONTOH rows refused (S or A starts with CONTOH, R holds the
-- marker); S is the key (trimmed, without case; twice in the file -> KODE_SUDAH_DIPAKAI); an empty cell
-- keeps the stored value (on insert: the template default); after the merge a faktur or komisi customer
-- without a 16-digit NPWP/NIK (or, for faktur, an address) is downgraded to eceran / false and listed in
-- laporan.diturunkan [{baris, kode, kolom, dari, ke}]; terms rows only for a store with one of its four
-- columns filled (J-M CV, N-Q Toko kedua); aktif set on insert only.
-- Builder decisions: row codes BARIS_CONTOH, KODE_SUDAH_DIPAKAI, IDENTITAS_TIDAK_VALID (G: not 16 digits
-- for NPWP/NIK, a number in the cell, or a number without its type), TOKO_TIDAK_DIKENAL /
-- PERAN_TIDAK_BOLEH (terms for a store that does not exist or that the caller is not pemilik of), and
-- BARIS_TIDAK_VALID for any other bad cell; a telephone typed as a number is a row error (the template's
-- Cek makes it red); the code UMUM is refused (the built-in customer).
CREATE OR REPLACE FUNCTION _aksi_impor_pelanggan(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_uid text := ctx ->> 'uid';
  v_daftar jsonb; r jsonb; v_baris int; v_galat jsonb := '[]'::jsonb; v_peringatan jsonb := '[]'::jsonb;
  v_rencana jsonb := '[]'::jsonb; v_kunci_dilihat text[] := '{}';
  v_s text; v_kunci text; v_lama pelanggan; v_baru pelanggan; v_ada boolean; v_contoh text; v_x text;
  v_turun jsonb := '[]'::jsonb; v_g jsonb;
  v_rp jsonb; v_toko_s uuid; v_kode_toko text; v_kolom text[]; v_st syarat_pelanggan_toko; v_sb syarat_pelanggan_toko;
  v_baru_n int := 0; v_ubah_n int := 0; v_syarat_baru int := 0; v_syarat_ubah int := 0;
  v_tingkat text; v_tb boolean; v_lim numeric; v_lama_h numeric; v_ok boolean;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  PERFORM _m_teks(m, 'batch_impor', true, 'batch_impor', 100);
  v_daftar := coalesce(m -> 'pelanggan', '[]'::jsonb);
  IF jsonb_typeof(v_daftar) <> 'array' OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(v_daftar) e
        WHERE jsonb_typeof(e) <> 'object' OR jsonb_typeof(e -> 'baris') IS DISTINCT FROM 'number'
           OR (e ->> 'baris')::numeric <> trunc((e ->> 'baris')::numeric) OR (e ->> 'baris')::numeric NOT BETWEEN 1 AND 1000000
           OR EXISTS (SELECT 1 FROM jsonb_each(e) c
                       WHERE c.key = ANY ('{a,b,c,d,e,f,g,h,i,j,k,l,m,n,o,p,q,r,s}'::text[])
                         AND jsonb_typeof(c.value) IN ('object', 'array'))) THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pelanggan'));
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(v_daftar) e WHERE e ? 't') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'pelanggan.t'));
  END IF;
  FOR v_toko_s IN SELECT k.toko_id FROM keanggotaan_toko k WHERE k.pengguna_uid = v_uid AND _peran_di(v_uid, k.toko_id) = 'pemilik'
                   ORDER BY k.toko_id LOOP
    PERFORM _kunci_toko(v_toko_s);
  END LOOP;

  -- 1. check every row and plan the merge
  FOR r IN SELECT e FROM jsonb_array_elements(v_daftar) e LOOP
    v_baris := (r ->> 'baris')::int;
    CONTINUE WHEN NOT EXISTS (SELECT 1 FROM unnest(ARRAY['a','b','c','d','e','f','g','h','i','j','k','l','m','n','o','p','q','r','s']) k
                               WHERE _sel(r, k) IS NOT NULL);
    v_s := _sel(r, 's');
    v_contoh := _contoh(v_s, _sel(r, 'a'), _sel(r, 'r'));
    IF v_contoh IS NOT NULL THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', v_baris,
        CASE v_contoh WHEN 'kode' THEN 'S' WHEN 'nama' THEN 'A' ELSE 'R' END, 'BARIS_CONTOH'));
      CONTINUE;
    END IF;
    IF v_s IS NULL OR NOT _kode_sah(v_s) OR lower(v_s) = 'umum' THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', v_baris, 'S', 'BARIS_TIDAK_VALID', 'Kode pelanggan'));
      CONTINUE;
    END IF;
    v_kunci := lower(v_s);
    IF v_kunci = ANY (v_kunci_dilihat) THEN
      v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', v_baris, 'S', 'KODE_SUDAH_DIPAKAI', 'dua kali di berkas'));
      CONTINUE;
    END IF;
    v_kunci_dilihat := v_kunci_dilihat || v_kunci;
    SELECT * INTO v_lama FROM pelanggan WHERE kode_kunci = v_kunci;
    IF NOT FOUND THEN v_lama := NULL; END IF;
    v_g := _impor_pelanggan_gabung(r, v_lama, v_baris);
    v_galat := v_galat || (v_g -> 'galat');
    -- terms per store
    v_rp := '[]'::jsonb;
    FOR v_kode_toko, v_kolom IN VALUES ('CV', ARRAY['j','k','l','m']), ('TOKO2', ARRAY['n','o','p','q']) LOOP
      CONTINUE WHEN _sel(r, v_kolom[1]) IS NULL AND _sel(r, v_kolom[2]) IS NULL AND _sel(r, v_kolom[3]) IS NULL AND _sel(r, v_kolom[4]) IS NULL;
      SELECT t.id INTO v_toko_s FROM toko t WHERE t.kode = v_kode_toko;
      IF NOT FOUND THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', v_baris, upper(v_kolom[1]), 'TOKO_TIDAK_DIKENAL', v_kode_toko));
        CONTINUE;
      END IF;
      IF _peran_di(v_uid, v_toko_s) IS DISTINCT FROM 'pemilik' THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', v_baris, upper(v_kolom[1]), 'PERAN_TIDAK_BOLEH'));
        CONTINUE;
      END IF;
      v_tingkat := CASE lower(_sel(r, v_kolom[1])) WHEN 'standar' THEN 'standar' WHEN 'tukang' THEN 'tukang' WHEN 'langganan' THEN 'langganan' END;
      IF _sel(r, v_kolom[1]) IS NOT NULL AND v_tingkat IS NULL THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', v_baris, upper(v_kolom[1]), 'BARIS_TIDAK_VALID', 'Tingkat harga'));
      END IF;
      v_tb := _ya_tidak(_sel(r, v_kolom[2]));
      IF _sel(r, v_kolom[2]) IS NOT NULL AND v_tb IS NULL THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', v_baris, upper(v_kolom[2]), 'BARIS_TIDAK_VALID', 'Ya atau Tidak'));
      END IF;
      v_lim := _desimal_teks(r -> v_kolom[3], 0, 0, 9000000000000);
      IF _sel(r, v_kolom[3]) IS NOT NULL AND v_lim IS NULL THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', v_baris, upper(v_kolom[3]), 'BARIS_TIDAK_VALID', 'Limit bilangan bulat'));
      END IF;
      v_lama_h := _desimal_teks(r -> v_kolom[4], 0, 1, 365);
      IF _sel(r, v_kolom[4]) IS NOT NULL AND v_lama_h IS NULL THEN
        v_galat := v_galat || jsonb_build_array(_galat_baris('Pelanggan', v_baris, upper(v_kolom[4]), 'BARIS_TIDAK_VALID', 'Lama tempo 1-365 hari'));
      END IF;
      v_rp := v_rp || jsonb_build_array(jsonb_build_object('toko_id', v_toko_s, 'tingkat_harga', v_tingkat, 'tempo_boleh', v_tb,
                                                          'limit_tempo', v_lim, 'lama_tempo_hari', v_lama_h));
    END LOOP;
    v_rencana := v_rencana || jsonb_build_array(jsonb_build_object('baris', v_baris, 'kunci', v_kunci, 'baris_berkas', r,
      'syarat', v_rp));
  END LOOP;

  IF jsonb_array_length(v_galat) > 0 THEN
    PERFORM _tolak('IMPOR_ADA_GALAT', jsonb_build_object('baris',
      (SELECT jsonb_agg(g ORDER BY (g ->> 'baris')::int, g ->> 'kolom') FROM jsonb_array_elements(v_galat) g)));
  END IF;

  -- 2. apply: each customer locked, the file row merged onto it as it is now (see the header)
  FOR v_rp IN SELECT e FROM jsonb_array_elements(v_rencana) e LOOP
    SELECT * INTO v_lama FROM pelanggan WHERE kode_kunci = v_rp ->> 'kunci' FOR UPDATE;
    v_ada := FOUND;
    IF NOT v_ada THEN v_lama := NULL; END IF;
    v_g := _impor_pelanggan_gabung(v_rp -> 'baris_berkas', v_lama, (v_rp ->> 'baris')::int);
    IF jsonb_array_length(v_g -> 'galat') > 0 THEN
      PERFORM _tolak('IMPOR_ADA_GALAT', jsonb_build_object('baris', v_g -> 'galat'));
    END IF;
    v_turun := v_turun || (v_g -> 'turun');
    v_baru := jsonb_populate_record(NULL::pelanggan, v_g -> 'baru');
    IF NOT v_ada THEN
      v_baru.id := gen_random_uuid(); v_baru.aktif := true;
      v_baru.dibuat_pada := v_waktu; v_baru.dibuat_oleh := v_uid; v_baru.diubah_pada := v_waktu; v_baru.diubah_oleh := v_uid;
      INSERT INTO pelanggan SELECT v_baru.*;
      PERFORM _audit(ctx, NULL, 'pelanggan', v_baru.id::text, NULL, to_jsonb(v_baru));
      v_baru_n := v_baru_n + 1;
    ELSE
      IF (to_jsonb(v_baru) - 'diubah_pada' - 'diubah_oleh') IS DISTINCT FROM (to_jsonb(v_lama) - 'diubah_pada' - 'diubah_oleh') THEN
        UPDATE pelanggan SET nama = v_baru.nama, telepon = v_baru.telepon, alamat = v_baru.alamat, jenis = v_baru.jenis,
               orang_badan = v_baru.orang_badan, jenis_identitas = v_baru.jenis_identitas, nomor_identitas = v_baru.nomor_identitas,
               jenis_nota_biasa = v_baru.jenis_nota_biasa, terima_komisi = v_baru.terima_komisi,
               catatan_kasir = v_baru.catatan_kasir, diubah_pada = v_waktu, diubah_oleh = v_uid
         WHERE id = v_baru.id RETURNING * INTO v_baru;
        PERFORM _audit(ctx, NULL, 'pelanggan', v_baru.id::text, to_jsonb(v_lama), to_jsonb(v_baru));
        v_ubah_n := v_ubah_n + 1;
      END IF;
    END IF;
    FOR v_x IN SELECT e::text FROM jsonb_array_elements(v_rp -> 'syarat') e LOOP
      r := v_x::jsonb;
      v_toko_s := (r ->> 'toko_id')::uuid;
      SELECT * INTO v_st FROM syarat_pelanggan_toko WHERE pelanggan_id = v_baru.id AND toko_id = v_toko_s FOR UPDATE;
      v_ok := FOUND;
      v_sb.tingkat_harga := coalesce(r ->> 'tingkat_harga', v_st.tingkat_harga, 'standar');
      v_sb.tempo_boleh := coalesce((r ->> 'tempo_boleh')::boolean, v_st.tempo_boleh, false);
      v_sb.limit_tempo := coalesce((r ->> 'limit_tempo')::bigint, v_st.limit_tempo);
      v_sb.lama_tempo_hari := coalesce((r ->> 'lama_tempo_hari')::int, v_st.lama_tempo_hari);
      IF NOT v_ok THEN
        INSERT INTO syarat_pelanggan_toko (pelanggan_id, toko_id, tingkat_harga, tempo_boleh, limit_tempo, lama_tempo_hari,
                                           dibuat_pada, diubah_pada, diubah_oleh)
        VALUES (v_baru.id, v_toko_s, v_sb.tingkat_harga, v_sb.tempo_boleh, v_sb.limit_tempo, v_sb.lama_tempo_hari,
                v_waktu, v_waktu, v_uid) RETURNING * INTO v_sb;
        PERFORM _audit(ctx, v_toko_s, 'syarat_pelanggan_toko', v_baru.id || '/' || v_toko_s, NULL, to_jsonb(v_sb));
        v_syarat_baru := v_syarat_baru + 1;
      ELSIF (v_sb.tingkat_harga, v_sb.tempo_boleh, v_sb.limit_tempo, v_sb.lama_tempo_hari)
            IS DISTINCT FROM (v_st.tingkat_harga, v_st.tempo_boleh, v_st.limit_tempo, v_st.lama_tempo_hari) THEN
        UPDATE syarat_pelanggan_toko SET tingkat_harga = v_sb.tingkat_harga, tempo_boleh = v_sb.tempo_boleh,
               limit_tempo = v_sb.limit_tempo, lama_tempo_hari = v_sb.lama_tempo_hari, diubah_pada = v_waktu, diubah_oleh = v_uid
         WHERE pelanggan_id = v_baru.id AND toko_id = v_toko_s RETURNING * INTO v_sb;
        PERFORM _audit(ctx, v_toko_s, 'syarat_pelanggan_toko', v_baru.id || '/' || v_toko_s, to_jsonb(v_st), to_jsonb(v_sb));
        v_syarat_ubah := v_syarat_ubah + 1;
      END IF;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('data', jsonb_build_object('laporan', jsonb_build_object(
      'pelanggan_baru', v_baru_n, 'pelanggan_diubah', v_ubah_n, 'syarat_baru', v_syarat_baru, 'syarat_diubah', v_syarat_ubah,
      'diturunkan', v_turun, 'peringatan', v_peringatan)),
    'peringatan', '[]'::jsonb);
END $$;
