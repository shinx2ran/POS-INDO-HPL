-- 0460_aksi_opname.sql: the stock count and the one-time count links (spec 4.9, 7.6; 4.5 rows "by Sun 27 Dec"):
--   _status_opname, _baris_hitung_berlaku     the count's status and its effective rows (view helpers, allowlist)
--   _m_waktu, _m_hash                         two payload readers for the link actions
--   _cek_tautan                               the caller check of the two jalur H actions
--   mulai_opname, buat_tautan_hitung, tarik_tautan_hitung, buka_tautan_hitung, kirim_hitung,
--   kirim_hitung_pc ([rev 3.21] decision 291), tutup_hitung_opname, setujui_opname, batalkan_opname
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx, and the
-- phone's own times (waktu_kirim_ponsel, diketik_pada) are only stored after the 4.9 step 4 offset and clamp.
-- Nothing here changes stock except setujui_opname, through _ambil_stok_fifo / _masuk_lapisan (4.7).
--
-- Shapes ([Builder decision] where the spec names only the fields):
--   * every payload carries versi 1, as every other action's (the function adds it on jalur H);
--   * instants are ISO 8601 text with a zone (Z or ±hh:mm), as a browser's toISOString() writes them
--     (_m_waktu); hashes are 64 lower-case hex characters (_m_hash);
--   * an area name is compared exactly after trimming spaces, as the row rules of 0040 compare them.

-- The status of a count (2.3.40): 'disetujui' | 'dibatalkan' once ended; else 'ditutup' while it has more
-- 'ditutup' than 'dibuka_lagi' events, else 'dibuka'. NULL when the count does not exist.
-- [Builder decision] Counted, not "the newest event": two events of one count can carry the same instant
-- (tests at a fixed time; the store lock orders them), and the count of each kind cannot be confused by that.
-- On the writer's allowlist (view SQL): STABLE, SECURITY INVOKER, read-only, no lock.
CREATE OR REPLACE FUNCTION _status_opname(p_opname uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
           WHEN EXISTS (SELECT 1 FROM kejadian_opname k WHERE k.stok_opname_id = o.id AND k.jenis = 'disetujui') THEN 'disetujui'
           WHEN EXISTS (SELECT 1 FROM kejadian_opname k WHERE k.stok_opname_id = o.id AND k.jenis = 'dibatalkan') THEN 'dibatalkan'
           WHEN (SELECT count(*) FILTER (WHERE k.jenis = 'ditutup') - count(*) FILTER (WHERE k.jenis = 'dibuka_lagi')
                   FROM kejadian_opname k WHERE k.stok_opname_id = o.id) > 0 THEN 'ditutup'
           ELSE 'dibuka' END
    FROM stok_opname o WHERE o.id = p_opname
$$;

-- The effective count rows of a count (4.9 [rev 3.1, review R-E9]): only links that were used and are not
-- withdrawn count; per area, the rows of that area from one link: among the links that sent at least one row
-- for the area, recount links (hitung_ulang) first, then the most recently used (dipakai_pada), then the newer
-- link (dibuat_pada, id) as a tie-break.
-- [Builder decision] "recount links before regular ones" is read as a priority, not a tie-break: a recount
-- replaces an area's regular rows even if a regular link of that area was used after it (a regular link can
-- only take a used area after the earlier one is withdrawn, step 5 of buat_tautan_hitung).
-- [rev 3.22] (decision 292) A PC call (penghitung_uid set, kirim_hitung_pc) ranks in the same class as a recount link:
-- among the PC calls and recount links of an area the newest send counts, and any of them beats a regular phone link
-- whenever that link sends; among regular phone links only, the newest as before. This is the only place the order
-- lives: VTinjauOpname (status_area included), VRiwayatStokOpname and setujui_opname read this function.
-- On the writer's allowlist (VTinjauOpname): STABLE, SECURITY INVOKER, read-only, no lock.
CREATE OR REPLACE FUNCTION _baris_hitung_berlaku(p_opname uuid) RETURNS SETOF baris_hitung
LANGUAGE sql STABLE AS $$
  WITH t AS (
    SELECT t.id, t.hitung_ulang, t.penghitung_uid, t.dipakai_pada, t.dibuat_pada FROM tautan_hitung t
     WHERE t.stok_opname_id = p_opname AND t.dipakai_pada IS NOT NULL AND t.ditarik_pada IS NULL
  ), pilih AS (
    SELECT DISTINCT ON (b.area) b.area, b.tautan_hitung_id
      FROM baris_hitung b JOIN t ON t.id = b.tautan_hitung_id
     WHERE b.stok_opname_id = p_opname
     ORDER BY b.area, (t.hitung_ulang OR t.penghitung_uid IS NOT NULL) DESC, t.dipakai_pada DESC, t.dibuat_pada DESC, t.id DESC
  )
  SELECT b.* FROM baris_hitung b JOIN pilih p ON p.area = b.area AND p.tautan_hitung_id = b.tautan_hitung_id
   WHERE b.stok_opname_id = p_opname
$$;

-- _m_waktu: a JSON string holding an ISO 8601 instant with its zone (Z or ±hh:mm), seconds and up to 6
-- decimals optional, between 2000 and 2100. Refuses MUATAN_TIDAK_VALID {kolom: label}.
CREATE OR REPLACE FUNCTION _m_waktu(o jsonb, k text, wajib boolean, label text) RETURNS timestamptz
LANGUAGE plpgsql AS $$
DECLARE v_j text := _m_jenis(o, k); v_w timestamptz;
BEGIN
  IF v_j IS NULL THEN
    IF wajib THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label)); END IF;
    RETURN NULL;
  END IF;
  IF v_j <> 'string'
     OR (o ->> k) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]{1,6})?)?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label));
  END IF;
  BEGIN
    v_w := (o ->> k)::timestamptz;
  EXCEPTION WHEN OTHERS THEN
    v_w := NULL;
  END;
  IF v_w IS NULL OR v_w < '2000-01-01T00:00:00Z'::timestamptz OR v_w >= '2100-01-01T00:00:00Z'::timestamptz THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label));
  END IF;
  RETURN v_w;
END $$;

-- _m_hash: a JSON string of exactly 64 lower-case hex characters (a keyed HMAC-SHA256, 7.6), always required.
CREATE OR REPLACE FUNCTION _m_hash(o jsonb, k text, label text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
  IF _m_jenis(o, k) IS DISTINCT FROM 'string' OR (o ->> k) !~ '^[0-9a-f]{64}$' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', label));
  END IF;
  RETURN o ->> k;
END $$;

-- The caller check of the two jalur H actions (4.9), in place of _cek_pemanggil. Refusals carry no detail.
-- 1. ctx.jalur H or T and ctx.uid = 'tautan:' || p_tautan, else JALUR_TIDAK_BOLEH.
-- 2. The store lock; the link FOR UPDATE in ctx.toko_id, else TAUTAN_TIDAK_BERLAKU.
-- 3. Withdrawn, count not 'dibuka', or a 'ditutup' event of the count at or after the link was made:
--    TAUTAN_TIDAK_BERLAKU; ctx.waktu >= kedaluwarsa_pada: TAUTAN_KEDALUWARSA; used: TAUTAN_SUDAH_DIPAKAI.
-- 4. ikat_ponsel and another device than the first: TAUTAN_PERANGKAT_LAIN.
-- [rev 3.10] (decision 248) server.gql CariTautan mirrors steps 2-3 for an unused link (store active, not
-- withdrawn, count 'dibuka', no 'ditutup' at or after the link was made, not expired): the two must agree, so
-- a code this check would refuse is answered by the function like an unknown code, with no slip.
-- [Builder decision] The uid's link id is compared as a uuid (with or without dashes), since SQL Connect may
-- print a UUID without them; a link of a store switched off (toko.aktif false) is TAUTAN_TIDAK_BERLAKU, as a
-- member of such a store gets TOKO_NONAKTIF.
CREATE OR REPLACE FUNCTION _cek_tautan(ctx jsonb, p_tautan uuid, p_perangkat_hash text) RETURNS tautan_hitung
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_uid text := ctx ->> 'uid'; v_t tautan_hitung;
BEGIN
  IF coalesce(ctx ->> 'jalur', '') NOT IN ('H', 'T') OR p_tautan IS NULL OR v_uid IS NULL OR left(v_uid, 7) <> 'tautan:'
     OR _m_uuid_aman(jsonb_build_object('u', substr(v_uid, 8)), 'u') IS DISTINCT FROM p_tautan THEN
    PERFORM _tolak('JALUR_TIDAK_BOLEH');
  END IF;
  PERFORM _kunci_toko(v_toko);
  SELECT t.* INTO v_t FROM tautan_hitung t
   WHERE t.id = p_tautan AND t.toko_id = v_toko AND EXISTS (SELECT 1 FROM toko s WHERE s.id = t.toko_id AND s.aktif)
     FOR UPDATE OF t;
  IF NOT FOUND THEN PERFORM _tolak('TAUTAN_TIDAK_BERLAKU'); END IF;
  IF v_t.ditarik_pada IS NOT NULL OR _status_opname(v_t.stok_opname_id) IS DISTINCT FROM 'dibuka'
     OR EXISTS (SELECT 1 FROM kejadian_opname k WHERE k.stok_opname_id = v_t.stok_opname_id AND k.jenis = 'ditutup'
                   AND k.waktu >= v_t.dibuat_pada) THEN
    PERFORM _tolak('TAUTAN_TIDAK_BERLAKU');
  END IF;
  IF (ctx ->> 'waktu')::timestamptz >= v_t.kedaluwarsa_pada THEN PERFORM _tolak('TAUTAN_KEDALUWARSA'); END IF;
  IF v_t.dipakai_pada IS NOT NULL THEN PERFORM _tolak('TAUTAN_SUDAH_DIPAKAI'); END IF;
  IF v_t.ikat_ponsel AND v_t.perangkat_hash IS NOT NULL AND v_t.perangkat_hash IS DISTINCT FROM p_perangkat_hash THEN
    PERFORM _tolak('TAUTAN_PERANGKAT_LAIN');
  END IF;
  RETURN v_t;
END $$;

-- A list of area names (mulai_opname, buat_tautan_hitung): a JSON array (else MUATAN_TIDAK_VALID {kolom}) of
-- 1..50 strings (an element of another JSON type: MUATAN_TIDAK_VALID {kolom: 'area[i]'}), each 1..40
-- characters after trimming and none repeated: else AREA_TIDAK_VALID {indeks} (1-based; 0 for an empty list,
-- 51 for a list longer than 50). Returns the trimmed names in payload order.
CREATE OR REPLACE FUNCTION _m_area(o jsonb, k text) RETURNS text[]
LANGUAGE plpgsql AS $$
DECLARE v_n int; v_e jsonb; v_a text; v_hasil text[] := '{}';
BEGIN
  IF _m_jenis(o, k) IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', k)); END IF;
  v_n := jsonb_array_length(o -> k);
  IF v_n = 0 THEN PERFORM _tolak('AREA_TIDAK_VALID', jsonb_build_object('indeks', 0)); END IF;
  IF v_n > 50 THEN PERFORM _tolak('AREA_TIDAK_VALID', jsonb_build_object('indeks', 51, 'batas', 50)); END IF;
  FOR i IN 1..v_n LOOP
    v_e := o -> k -> (i - 1);
    IF jsonb_typeof(v_e) <> 'string' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', k || '[' || i || ']')); END IF;
    v_a := btrim(v_e #>> '{}');
    IF v_a = '' OR char_length(v_a) > 40 OR v_a = ANY (v_hasil) THEN
      PERFORM _tolak('AREA_TIDAK_VALID', jsonb_build_object('indeks', i, 'area', v_a));
    END IF;
    v_hasil := v_hasil || v_a;
  END LOOP;
  RETURN v_hasil;
END $$;

-- mulai_opname (4.9): {jenis: 'stok'|'awal', lengkap (default false), area: [...], judul, catatan}, P, jalur D.
-- [Builder decision] judul 1..60 after trimming and catatan up to 500 characters (MUATAN_TIDAK_VALID).
CREATE OR REPLACE FUNCTION _aksi_mulai_opname(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_jenis text; v_lengkap boolean; v_area text[]; v_judul text; v_catatan text; v_id uuid := gen_random_uuid();
  v_lama stok_opname;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                                             -- 1
  PERFORM _m_versi(m, 1);
  v_jenis := _m_pilihan(m, 'jenis', true, 'jenis', ARRAY['stok', 'awal']);
  v_lengkap := _m_bool(m, 'lengkap', 'lengkap', false);
  v_area := _m_area(m, 'area');
  v_judul := _m_teks(m, 'judul', true, 'judul', 60);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 500);
  PERFORM _kunci_toko(v_toko);                                                             -- 2
  SELECT o.* INTO v_lama FROM stok_opname o                                                -- 3. one open count per store
   WHERE o.toko_id = v_toko AND _status_opname(o.id) IN ('dibuka', 'ditutup') ORDER BY o.dimulai_pada, o.id LIMIT 1;
  IF FOUND THEN PERFORM _tolak('OPNAME_MASIH_TERBUKA', jsonb_build_object('stok_opname_id', v_lama.id, 'judul', v_lama.judul)); END IF;
  IF v_jenis = 'awal' AND EXISTS (SELECT 1 FROM mutasi_stok ms WHERE ms.toko_id = v_toko) THEN   -- 4
    PERFORM _tolak('OPNAME_AWAL_ADA_STOK', jsonb_build_object('toko_id', v_toko));
  END IF;
  -- [rev 3.10] (decision 239) a stock count compares with the system stock, which starts at the opening load
  -- (4.6 step 4a, as the other stock actions)
  IF v_jenis = 'stok' AND NOT EXISTS (SELECT 1 FROM batch_saldo_awal b WHERE b.toko_id = v_toko AND b.jenis = 'stok') THEN
    PERFORM _tolak('STOK_AWAL_BELUM_DIMUAT', jsonb_build_object('toko_id', v_toko));
  END IF;
  INSERT INTO stok_opname (id, toko_id, area, catatan, dibuat_pada, dimulai_oleh, dimulai_pada, jenis, judul, lengkap,   -- 5
                           permintaan_aksi_id, tanggal)
  VALUES (v_id, v_toko, to_jsonb(v_area), v_catatan, v_waktu, ctx ->> 'uid', v_waktu, v_jenis, v_judul, v_lengkap,
          (ctx ->> 'permintaan_id')::uuid, (ctx ->> 'tanggal')::date);
  PERFORM _audit(ctx, v_toko, 'stok_opname', v_id::text, NULL, jsonb_build_object('jenis', v_jenis, 'lengkap', v_lengkap,
    'area', to_jsonb(v_area), 'judul', v_judul, 'catatan', v_catatan));
  RETURN jsonb_build_object('data', jsonb_build_object('stok_opname', jsonb_build_object('id', v_id, 'jenis', v_jenis,
      'lengkap', v_lengkap, 'area', to_jsonb(v_area), 'judul', v_judul, 'tanggal', ctx ->> 'tanggal')),
    'peringatan', '[]'::jsonb);
END $$;

-- buat_tautan_hitung (4.9, 7.6): {stok_opname_id, nama_penghitung, area, hitung_ulang (default false),
-- ikat_ponsel (default false), kode_hash, berlaku_sampai | null}, P, jalur SV (the function buatTautanHitung).
-- [Builder decision] A berlaku_sampai later than the end of the WIB day, or not later than ctx.waktu + 15
-- minutes, is MUATAN_TIDAK_VALID {kolom: 'berlaku_sampai'}. An area not on the count, empty or repeated is
-- AREA_TIDAK_VALID {indeks} (checked after the lock, against the count). The 30 links per count are every link
-- made for the count, withdrawn ones included (each is a row and a code that once existed). The answer and the
-- audit row hold no hash.
CREATE OR REPLACE FUNCTION _aksi_buat_tautan_hitung(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_opname uuid; v_nama text; v_area text[]; v_ulang boolean; v_ikat boolean; v_hash text; v_sampai timestamptz;
  v_akhir timestamptz; v_o stok_opname; v_status text; v_lain record; v_id uuid := gen_random_uuid(); v_kedaluwarsa timestamptz;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                                             -- 1
  PERFORM _m_versi(m, 1);                                                                  -- 2
  v_opname := _m_uuid(m, 'stok_opname_id', true, 'stok_opname_id');
  v_nama := _m_teks(m, 'nama_penghitung', true, 'nama_penghitung', 40);
  v_area := _m_area(m, 'area');
  v_ulang := _m_bool(m, 'hitung_ulang', 'hitung_ulang', false);
  v_ikat := _m_bool(m, 'ikat_ponsel', 'ikat_ponsel', false);
  v_hash := _m_hash(m, 'kode_hash', 'kode_hash');
  v_sampai := _m_waktu(m, 'berlaku_sampai', false, 'berlaku_sampai');
  PERFORM _kunci_toko(v_toko);                                                             -- 3
  SELECT * INTO v_o FROM stok_opname WHERE id = v_opname AND toko_id = v_toko;              -- 4
  IF NOT FOUND THEN PERFORM _tolak('OPNAME_TIDAK_DITEMUKAN', jsonb_build_object('stok_opname_id', v_opname)); END IF;
  v_status := _status_opname(v_opname);
  IF v_status <> 'dibuka' THEN
    PERFORM _tolak('OPNAME_TIDAK_TERBUKA', jsonb_build_object('stok_opname_id', v_opname, 'status', v_status));
  END IF;
  FOR i IN 1..cardinality(v_area) LOOP                                                     -- the areas are the count's
    IF NOT (v_o.area ? v_area[i]) THEN PERFORM _tolak('AREA_TIDAK_VALID', jsonb_build_object('indeks', i, 'area', v_area[i])); END IF;
  END LOOP;
  IF NOT v_ulang THEN                                                                      -- 5
    SELECT a.area, t.nama_penghitung INTO v_lain
      FROM tautan_hitung t CROSS JOIN LATERAL unnest(v_area) WITH ORDINALITY a(area, urut)
     WHERE t.stok_opname_id = v_opname AND NOT t.hitung_ulang AND t.ditarik_pada IS NULL AND t.area ? a.area
       AND (t.dipakai_pada IS NOT NULL
            OR (v_waktu < t.kedaluwarsa_pada
                AND NOT EXISTS (SELECT 1 FROM kejadian_opname k WHERE k.stok_opname_id = v_opname AND k.jenis = 'ditutup'
                                   AND k.waktu >= t.dibuat_pada)))
     ORDER BY a.urut, t.dibuat_pada, t.id LIMIT 1;
    IF FOUND THEN
      PERFORM _tolak('TAUTAN_AREA_BENTROK', jsonb_build_object('area', v_lain.area, 'nama_penghitung', v_lain.nama_penghitung));
    END IF;
  END IF;
  v_akhir := (((ctx ->> 'tanggal')::date + 1)::timestamp AT TIME ZONE 'Asia/Jakarta');     -- 6. end of the WIB day
  IF v_sampai IS NOT NULL AND (v_sampai > v_akhir OR v_sampai <= v_waktu + interval '15 minutes') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'berlaku_sampai'));
  END IF;
  v_kedaluwarsa := coalesce(v_sampai, v_akhir);
  -- 7. [rev 3.21] (decision 291) a count typed on the PC (penghitung_uid set) is not one of the 30 links
  IF (SELECT count(*) FROM tautan_hitung t WHERE t.stok_opname_id = v_opname AND t.penghitung_uid IS NULL) >= 30 THEN
    PERFORM _tolak('TAUTAN_TERLALU_BANYAK', jsonb_build_object('stok_opname_id', v_opname, 'batas', 30));
  END IF;
  INSERT INTO tautan_hitung (id, stok_opname_id, toko_id, area, dibuat_oleh, dibuat_pada, dibuka_pada, dipakai_pada, ditarik_oleh,
                             ditarik_pada, hitung_ulang, ikat_ponsel, kedaluwarsa_pada, kode_hash, nama_penghitung, perangkat_hash,
                             perangkat_kirim_hash, permintaan_aksi_id)
  VALUES (v_id, v_opname, v_toko, to_jsonb(v_area), ctx ->> 'uid', v_waktu, NULL, NULL, NULL,
          NULL, v_ulang, v_ikat, v_kedaluwarsa, v_hash, v_nama, NULL,
          NULL, (ctx ->> 'permintaan_id')::uuid);
  PERFORM _audit(ctx, v_toko, 'tautan_hitung', v_id::text, NULL, jsonb_build_object('stok_opname_id', v_opname,
    'nama_penghitung', v_nama, 'area', to_jsonb(v_area), 'hitung_ulang', v_ulang, 'ikat_ponsel', v_ikat,
    'kedaluwarsa_pada', _iso(v_kedaluwarsa)));
  RETURN jsonb_build_object('data', jsonb_build_object('tautan_hitung', jsonb_build_object('id', v_id,
      'nama_penghitung', v_nama, 'area', to_jsonb(v_area), 'kedaluwarsa_pada', _iso(v_kedaluwarsa))),
    'peringatan', '[]'::jsonb);
END $$;

-- tarik_tautan_hitung (4.9): {tautan_hitung_id}, P, jalur D. Sets ditarik_pada and ditarik_oleh once.
-- [Builder decision] A link of an ended count may still be withdrawn (it changes nothing approved: hasil_opname
-- keeps the approved figures); a link of another store is TAUTAN_TIDAK_DITEMUKAN.
CREATE OR REPLACE FUNCTION _aksi_tarik_tautan_hitung(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_id uuid; v_t tautan_hitung;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'tautan_hitung_id', true, 'tautan_hitung_id');
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM tautan_hitung WHERE id = v_id AND toko_id = v_toko FOR UPDATE;
  IF NOT FOUND THEN PERFORM _tolak('TAUTAN_TIDAK_DITEMUKAN', jsonb_build_object('tautan_hitung_id', v_id)); END IF;
  IF v_t.ditarik_pada IS NOT NULL THEN
    PERFORM _tolak('TAUTAN_SUDAH_DITARIK', jsonb_build_object('tautan_hitung_id', v_id, 'ditarik_pada', _iso(v_t.ditarik_pada)));
  END IF;
  UPDATE tautan_hitung SET ditarik_pada = v_waktu, ditarik_oleh = ctx ->> 'uid' WHERE id = v_id;
  PERFORM _audit(ctx, v_toko, 'tautan_hitung', v_id::text, jsonb_build_object('ditarik_pada', NULL),
    jsonb_build_object('ditarik_pada', _iso(v_waktu), 'stok_opname_id', v_t.stok_opname_id, 'dipakai', v_t.dipakai_pada IS NOT NULL));
  RETURN jsonb_build_object('data', jsonb_build_object('tautan_hitung', jsonb_build_object('id', v_id, 'ditarik_pada', _iso(v_waktu))),
    'peringatan', '[]'::jsonb);
END $$;

-- buka_tautan_hitung (4.9, 7.6): {tautan_hitung_id, perangkat_hash}, jalur H (both filled by the function).
-- _cek_tautan on every open (a fresh request key each time); the first open sets perangkat_hash and
-- dibuka_pada. The answer holds no item list, no price and no stock.
-- [Builder decision] _cek_tautan is the first statement; it reads the two fields it needs without raising
-- (a missing or malformed id is a caller that is not this link: JALUR_TIDAK_BOLEH), and the payload readers
-- run after it. The first open writes one audit row.
-- [rev 3.12] (decision 261) The answer also carries the link's stok_opname_id and hitung_ulang, so the page
-- offers kept rows of an earlier link of the same count only, and never on a recount link.
CREATE OR REPLACE FUNCTION _aksi_buka_tautan_hitung(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_t tautan_hitung; v_hash text; v_judul text; v_toko_nama text;
BEGIN
  v_t := _cek_tautan(ctx, _m_uuid_aman(m, 'tautan_hitung_id'),
                     CASE WHEN _m_jenis(m, 'perangkat_hash') = 'string' THEN m ->> 'perangkat_hash' END);
  PERFORM _m_versi(m, 1);
  v_hash := _m_hash(m, 'perangkat_hash', 'perangkat_hash');
  IF v_t.perangkat_hash IS NULL THEN
    UPDATE tautan_hitung SET perangkat_hash = v_hash, dibuka_pada = v_waktu WHERE id = v_t.id;
    PERFORM _audit(ctx, v_t.toko_id, 'tautan_hitung', v_t.id::text, jsonb_build_object('dibuka_pada', NULL),
      jsonb_build_object('dibuka_pada', _iso(v_waktu), 'stok_opname_id', v_t.stok_opname_id));
  END IF;
  SELECT o.judul INTO v_judul FROM stok_opname o WHERE o.id = v_t.stok_opname_id;
  SELECT s.nama INTO v_toko_nama FROM toko s WHERE s.id = v_t.toko_id;
  RETURN jsonb_build_object('data', jsonb_build_object('tautan', jsonb_build_object('id', v_t.id,
      'nama_penghitung', v_t.nama_penghitung, 'area', v_t.area, 'kedaluwarsa_pada', _iso(v_t.kedaluwarsa_pada),
      'toko_nama', v_toko_nama, 'judul', v_judul, 'stok_opname_id', v_t.stok_opname_id, 'hitung_ulang', v_t.hitung_ulang)),
    'peringatan', '[]'::jsonb);
END $$;

-- kirim_hitung (4.9): {tautan_hitung_id, perangkat_hash, waktu_kirim_ponsel, selisih_jam_ms (optional),
-- baris: [{barang_id, satuan_jual_id, qty, area, diketik_pada}]}, jalur H.
-- [Builder decision] Shapes and refusals:
--   * a JSON value of the wrong type is MUATAN_TIDAK_VALID {kolom: 'baris[i].<field>'} (the page's bug); an
--     empty list is MUATAN_TIDAK_VALID {kolom: 'baris'}; more than 1,500 rows is BARIS_HITUNG_TERLALU_BANYAK
--     {jumlah, batas}; qty is "^[0-9]{1,11}(\.[0-9]{1,3})?$" text, "0" allowed;
--   * the row checks of step 3 run over every row; each bad row is reported once, with the first failing
--     check in this order: BARANG_TOKO_LAIN (no item of this store), SATUAN_TIDAK_VALID (no unit of that
--     item, active or not), BARIS_HITUNG_AREA_LAIN, QTY_HARUS_BULAT, QTY_PECAHAN_TIDAK_VALID, QTY_TIDAK_VALID
--     (qty × isi not exact to 3 decimals, as simpan_nota refuses it). The refusal's code is the first bad
--     row's; rincian {indeks: the first bad row (1-based), baris: [{indeks, kode, barang_id}]};
--   * no_baris is the row's place in the list (1-based).
-- [rev 3.56] The count time follows the phone's clock only, never the delay of a send:
--   * selisih_jam_ms is server time minus phone time, measured by the page when it opened the link: a whole number,
--     at most 24 hours either way (else MUATAN_TIDAK_VALID {kolom}; null = absent). It is the shift of every row. A
--     resend that arrives late carries the same body (decision 260), so its delay moves nothing;
--   * without it (a page loaded before this revision) the shift is still arrival minus waktu_kirim_ponsel, which
--     cannot tell a wrong clock from a late resend: over 2 minutes, every row is waktu_disesuaikan;
--   * the clamp's lower bound is the count's start minus 5 minutes, not the link's opening: rows kept from an
--     earlier link of the count (decision 261) were typed before this link was opened.
CREATE OR REPLACE FUNCTION _aksi_kirim_hitung(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_pid uuid := (ctx ->> 'permintaan_id')::uuid;
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_t tautan_hitung; v_hash text; v_kirim timestamptz; v_n int; v_o jsonb; v_l text; v_galat jsonb;
  v_geser interval; v_bawah timestamptz; v_jumlah int; v_sesuai int; v_peringatan jsonb := '[]'::jsonb;
  v_selisih int; v_ragu boolean;
BEGIN
  v_t := _cek_tautan(ctx, _m_uuid_aman(m, 'tautan_hitung_id'),                              -- 1
                     CASE WHEN _m_jenis(m, 'perangkat_hash') = 'string' THEN m ->> 'perangkat_hash' END);
  PERFORM _m_versi(m, 1);                                                                  -- 2
  v_hash := _m_hash(m, 'perangkat_hash', 'perangkat_hash');
  v_kirim := _m_waktu(m, 'waktu_kirim_ponsel', true, 'waktu_kirim_ponsel');
  v_selisih := _m_int(m, 'selisih_jam_ms', false, 'selisih_jam_ms', -86400000, 86400000);
  IF _m_jenis(m, 'baris') IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  v_n := jsonb_array_length(m -> 'baris');
  IF v_n > 1500 THEN PERFORM _tolak('BARIS_HITUNG_TERLALU_BANYAK', jsonb_build_object('jumlah', v_n, 'batas', 1500)); END IF;
  IF v_n = 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  FOR i IN 1..v_n LOOP
    v_o := m -> 'baris' -> (i - 1);
    v_l := 'baris[' || i || ']';
    IF jsonb_typeof(v_o) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
    PERFORM _m_uuid(v_o, 'barang_id', true, v_l || '.barang_id');
    PERFORM _m_uuid(v_o, 'satuan_jual_id', true, v_l || '.satuan_jual_id');
    IF _m_jenis(v_o, 'qty') IS DISTINCT FROM 'string' OR (v_o ->> 'qty') !~ '^[0-9]{1,11}(\.[0-9]{1,3})?$' THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l || '.qty'));
    END IF;
    PERFORM _m_teks(v_o, 'area', true, v_l || '.area', 200);
    PERFORM _m_waktu(v_o, 'diketik_pada', true, v_l || '.diketik_pada');
  END LOOP;
  -- 3. row checks over every row, nothing written before they pass
  SELECT jsonb_agg(jsonb_build_object('indeks', g.i, 'kode', g.kode, 'barang_id', g.barang_id) ORDER BY g.i) INTO v_galat
    FROM (SELECT DISTINCT ON (x.i) x.i, c.kode, x.barang_id
            FROM (SELECT e.i::int AS i, (e.v ->> 'barang_id')::uuid AS barang_id, (e.v ->> 'qty')::numeric AS qty,
                         btrim(e.v ->> 'area') AS area, b.id AS b_id, b.qty_pecahan_boleh, s.id AS s_id, s.isi
                    FROM jsonb_array_elements(m -> 'baris') WITH ORDINALITY e(v, i)
                    LEFT JOIN barang b ON b.id = (e.v ->> 'barang_id')::uuid AND b.toko_id = v_toko
                    LEFT JOIN satuan_jual s ON s.id = (e.v ->> 'satuan_jual_id')::uuid AND s.barang_id = b.id) x
            CROSS JOIN LATERAL (VALUES
              (1, 'BARANG_TOKO_LAIN', x.b_id IS NULL),
              (2, 'SATUAN_TIDAK_VALID', x.b_id IS NOT NULL AND x.s_id IS NULL),
              (3, 'BARIS_HITUNG_AREA_LAIN', NOT (v_t.area ? x.area)),
              (4, 'QTY_HARUS_BULAT', x.s_id IS NOT NULL AND NOT x.qty_pecahan_boleh
                                     AND (x.qty <> trunc(x.qty) OR x.qty * x.isi <> trunc(x.qty * x.isi))),
              (5, 'QTY_PECAHAN_TIDAK_VALID', x.qty * 10 <> trunc(x.qty * 10)),
              (6, 'QTY_TIDAK_VALID', x.s_id IS NOT NULL
                                     AND (x.qty * x.isi <> round(x.qty * x.isi, 3) OR x.qty * x.isi > 99999999999.999))
            ) c(urut, kode, salah)
           WHERE c.salah
           ORDER BY x.i, c.urut) g;
  IF v_galat IS NOT NULL THEN
    PERFORM _tolak(v_galat -> 0 ->> 'kode', jsonb_build_object('indeks', (v_galat -> 0 ->> 'indeks')::int, 'baris', v_galat));
  END IF;
  -- 4. phone time: the offset of the phone's clock, then the clamp into [the count's start - 5 minutes, now]
  -- [rev 3.56] the offset measured at the open; without it the old rule, its rows marked uncertain (v_ragu)
  v_geser := coalesce(v_selisih * interval '1 millisecond', v_waktu - v_kirim);
  IF abs(extract(epoch FROM v_geser)) <= 120 THEN v_geser := interval '0'; END IF;
  v_ragu := v_selisih IS NULL AND v_geser <> interval '0';
  SELECT o.dimulai_pada - interval '5 minutes' INTO STRICT v_bawah FROM stok_opname o WHERE o.id = v_t.stok_opname_id;
  -- 5. the rows, then the link used (single use)
  INSERT INTO baris_hitung (id, barang_id, satuan_jual_id, stok_opname_id, tautan_hitung_id, toko_id, area, dibuat_pada,
                            diketik_pada, diterima_pada, isi, no_baris, permintaan_aksi_id, qty, qty_dasar, satuan, waktu_disesuaikan)
  SELECT gen_random_uuid(), b.id, s.id, v_t.stok_opname_id, v_t.id, v_toko, btrim(e.v ->> 'area'), v_waktu,
         greatest(least(w.ketik, v_waktu), v_bawah), v_waktu, s.isi, e.i::int, v_pid, q.qty, q.qty * s.isi, s.satuan,
         (v_ragu OR w.ketik > v_waktu OR w.ketik < v_bawah)
    FROM jsonb_array_elements(m -> 'baris') WITH ORDINALITY e(v, i)
    JOIN barang b ON b.id = (e.v ->> 'barang_id')::uuid AND b.toko_id = v_toko
    JOIN satuan_jual s ON s.id = (e.v ->> 'satuan_jual_id')::uuid AND s.barang_id = b.id
    CROSS JOIN LATERAL (SELECT (e.v ->> 'qty')::numeric AS qty) q
    CROSS JOIN LATERAL (SELECT (e.v ->> 'diketik_pada')::timestamptz + v_geser AS ketik) w
   ORDER BY e.i;
  GET DIAGNOSTICS v_jumlah = ROW_COUNT;
  IF v_jumlah <> v_n THEN
    PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'kirim_hitung_baris', 'jumlah', v_jumlah, 'baris', v_n));
  END IF;
  UPDATE tautan_hitung SET dipakai_pada = v_waktu, perangkat_kirim_hash = v_hash,
                           perangkat_hash = coalesce(perangkat_hash, v_hash), dibuka_pada = coalesce(dibuka_pada, v_waktu)
   WHERE id = v_t.id;
  SELECT count(*)::int INTO v_sesuai FROM baris_hitung bh WHERE bh.tautan_hitung_id = v_t.id AND bh.waktu_disesuaikan;
  IF v_sesuai > 0 THEN
    v_peringatan := jsonb_build_array(_peringatan('WAKTU_PONSEL_DISESUAIKAN', jsonb_build_object('jumlah_baris', v_sesuai)));
  END IF;
  PERFORM _audit(ctx, v_toko, 'tautan_hitung', v_t.id::text, jsonb_build_object('dipakai_pada', NULL),
    jsonb_build_object('dipakai_pada', _iso(v_waktu), 'stok_opname_id', v_t.stok_opname_id, 'jumlah_baris', v_n,
      'waktu_disesuaikan', v_sesuai, 'geser_detik', round(extract(epoch FROM v_geser))::bigint));
  RETURN jsonb_build_object('data', jsonb_build_object('tautan_hitung_id', v_t.id, 'jumlah_baris', v_n,
      'diterima_pada', _iso(v_waktu)),
    'peringatan', v_peringatan);
END $$;

-- kirim_hitung_pc (4.9) [rev 3.21] (decision 291): {stok_opname_id, baris: [{barang_id, satuan_jual_id, qty, area, catatan}],
-- berlaku_sebelum}, J, jalur D. [rev 3.56] also per row diketik_pada or umur_ms, waktu_ragu, and waktu_kirim_pc (below).
-- A signed-in member of the store (kasir, kasir_senior or pemilik) types counts on the PC. Each call is recorded as one
-- internal count link of the count, made and used in this call: tautan_hitung with penghitung_uid = dibuat_oleh =
-- ctx.uid, hitung_ulang false, no code holder and no device. Its rows are then ordinary count rows: they reach
-- _baris_hitung_berlaku, VTinjauOpname, tutup_hitung_opname and setujui_opname exactly as a phone link's rows, with
-- no special case. So the rule for an item counted twice is the existing one (4.9 "Effective count rows"): per area,
-- the rows of one link count; [rev 3.22] (decision 292) a PC call ranks with recount links, so a later call for an area
-- replaces that whole area's earlier rows, from the PC, a recount link or a regular link, and no regular phone link
-- replaces a call; an item's rows in two areas, or twice in one area of one call, add up. Nothing changes stock before setujui_opname.
-- 1. _cek_pemanggil (J). 2. Readers: baris 1..1,500 as kirim_hitung (BARIS_HITUNG_TERLALU_BANYAK above; an empty list
--    or a wrong JSON type MUATAN_TIDAK_VALID {kolom}); qty "^[0-9]{1,11}(\.[0-9]{1,3})?$" text, "0" allowed, in the
--    row's unit; [rev 3.22] (decision 292) satuan_jual_id optional (absent or null: the item's base unit), else a uuid
--    (MUATAN_TIDAK_VALID {kolom: 'baris[i].satuan_jual_id'}); area 1..200 after trimming; catatan optional, trimmed, up to 80 characters (blank = none;
--    [rev 3.21 review] 80, so 1,500 rows with full notes fit the 384 KiB envelope cap this action shares with kirim_hitung).
-- 3. Store lock. 4. The count is of this store (OPNAME_TIDAK_DITEMUKAN) and 'dibuka' (OPNAME_TIDAK_TERBUKA
--    {stok_opname_id, status}), as buat_tautan_hitung step 4. [rev 3.21 review] At most 100 PC calls per count, withdrawn
--    ones included (TAUTAN_TERLALU_BANYAK {stok_opname_id, batas: 100}, the code of the 30-link cap), so the owner's links
--    list (TautanOpname, 200 newest) always holds every PC call and every link.
-- 5. Row checks over every row, kirim_hitung's step 3 in its order and with its rincian: BARANG_TOKO_LAIN (no item of
--    this store; active or not), SATUAN_TIDAK_VALID (without satuan_jual_id: the item has no selling unit named as its
--    satuan_dasar, whose isi is 1 by 2.3.9; [rev 3.22] with it: that id is not a unit of that item, active or not, as
--    kirim_hitung checks it), BARIS_HITUNG_AREA_LAIN (not one of the count's areas), QTY_HARUS_BULAT, QTY_PECAHAN_TIDAK_VALID,
--    QTY_TIDAK_VALID. Nothing is written before they pass.
-- [rev 3.22] (decision 292) Any caller of this action may replace the count of any area, whoever counted it before (another
--    user's PC call, a used phone link, a recount link): the rule for an item counted twice above decides which send
--    counts (the newest PC call or recount link; a regular phone link never beats them). The own-count-only refusal (TAUTAN_AREA_BENTROK for a non-owner) of the rev 3.21 review is gone.
-- 5c. [rev 3.22] (decision 292) berlaku_sebelum (optional; absent = no check, as phone and older clients send): the count
--    the call replaces, {"<area>": "<tautan_hitung id>" | null} for each area of the call, as the screen saw it when the
--    sheet was started. Readers (before the lock): a JSON object (else MUATAN_TIDAK_VALID {kolom: 'berlaku_sebelum'}; null
--    too), each value a uuid or null (else {kolom: 'berlaku_sebelum.<key>'}), its keys exactly the call's areas (the rows'
--    trimmed areas): a missing area, first in row order, or a key that is no area of the call, first by key, is
--    MUATAN_TIDAK_VALID {kolom: 'berlaku_sebelum.<area or key>'} ([Builder decision] strict: an extra key is refused, not
--    ignored). After the store lock and the row checks, per area of the call in the count's order, the link whose rows
--    count for the area now (_baris_hitung_berlaku; none = null) must be the stated one; the first that differs is
--    TAUTAN_AREA_BENTROK {area, nama_penghitung, tautan_hitung_id, dipakai_pada} of that current link (all three null when
--    the area has no count now), and nothing is written. Two calls stating the same link race through the store lock: the
--    first saves, the second finds the first's call and is refused.
-- 6. The link, then its rows, then the link used (the order kirim_hitung writes in).
-- [Builder decision] The link's fields: area = the rows' areas in the count's order; nama_penghitung = the user's name
-- (first 40 characters); kode_hash = sha256('pc:' || id) in hex (no code exists; CariTautan can never match it, and a
-- used link is refused by _cek_tautan anyway); kedaluwarsa_pada = ctx.waktu; no perangkat_* hash; not one of the 30
-- links of buat_tautan_hitung step 7. Each row: diterima_pada = ctx.waktu, diketik_pada its count time (below), no_baris its place in the list; the unit as kirim_hitung stores
-- it: satuan_jual_id, satuan, isi of the row's unit (the base unit's, isi 1, when none is named), qty in that unit,
-- qty_dasar = qty x isi ([rev 3.22] decision 292: an item with no selling unit in its base unit can be counted). The answer holds no stock, no cost and nothing of another counter.
-- [rev 3.56] The count time of a row (diketik_pada, what setujui_opname compares the stock at). The sheet is prefilled from
-- the area's last count and every row goes again, so the call's time would re-date rows nobody recounted, and goods sold
-- since their count would come back as a plus. A row states at most one of (both: MUATAN_TIDAK_VALID {kolom:
-- 'baris[i].umur_ms'}; null = absent):
--   * diketik_pada (ISO instant): an untouched prefilled row, the count time of the earlier row as the database gave it;
--   * umur_ms (whole number 0..604,800,000, 7 days: a count can run over days with the draft waiting on the PC): a row typed
--     on the sheet, how long before the press of "Kirim" it was last edited, both read on the PC's clock, so that clock's
--     error drops out: the count time is ctx.waktu - umur_ms. The page sends an older row at the limit, so a row at it has
--     no known age: it is waktu_disesuaikan;
--   * neither (a page of an earlier version): ctx.waktu, as before.
-- Kept inside [the count's start - 5 minutes, ctx.waktu]; a row moved by that is waktu_disesuaikan. waktu_kirim_pc
-- (optional, the PC's clock at the press): more than 120 s from ctx.waktu means a late resend or a wrong PC clock, which
-- cannot be told apart, so every umur_ms row is waktu_disesuaikan (its time may be late by the delay). waktu_ragu (optional
-- boolean per row, absent or null = false; another type MUATAN_TIDAK_VALID {kolom: 'baris[i].waktu_ragu'}): the PC's clock
-- was corrected between the row's last edit and the press, so umur_ms is off by that correction: the count time is computed
-- as above and that row alone is waktu_disesuaikan.
-- [rev 3.56] The mark is kept: a row whose diketik_pada is the count time of a waktu_disesuaikan row of the same stok_opname, area and
-- item is waktu_disesuaikan again, whatever marked it first. The earlier row may be of any send, a phone link's, a recount link's or a
-- PC call's, that counts now, was replaced or was withdrawn (the sheet can be older than the count it replaces), and in any unit (the
-- sheet gives a phone's 1 ikat back as 10 lembar). Compared in whole milliseconds, so a client that drops the microseconds keeps the
-- mark too. A row typed anew states umur_ms (or nothing), never diketik_pada: this rule does not mark it. A mark too many is accepted
-- (the time of a retyped row that equals an older marked row's to the millisecond): it only makes the owner look twice.
CREATE OR REPLACE FUNCTION _aksi_kirim_hitung_pc(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_pid uuid := (ctx ->> 'permintaan_id')::uuid;
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  v_opname uuid; v_n int; v_o jsonb; v_l text; v_galat jsonb; v_jumlah int; v_status text; v_op stok_opname;
  v_area jsonb; v_nama text; v_id uuid := gen_random_uuid(); v_sebelum jsonb; v_k text; v_lain record;
  v_kirim timestamptz; v_bawah timestamptz; v_ragu boolean;
  v_umur_maks CONSTANT int := 604800000;                                                   -- [rev 3.56] 7 days in ms
BEGIN
  PERFORM _cek_pemanggil(ctx);                                                             -- 1
  PERFORM _m_versi(m, 1);                                                                  -- 2
  v_opname := _m_uuid(m, 'stok_opname_id', true, 'stok_opname_id');
  v_kirim := _m_waktu(m, 'waktu_kirim_pc', false, 'waktu_kirim_pc');                       -- [rev 3.56] optional
  IF _m_jenis(m, 'baris') IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  v_n := jsonb_array_length(m -> 'baris');
  IF v_n > 1500 THEN PERFORM _tolak('BARIS_HITUNG_TERLALU_BANYAK', jsonb_build_object('jumlah', v_n, 'batas', 1500)); END IF;
  IF v_n = 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  FOR i IN 1..v_n LOOP
    v_o := m -> 'baris' -> (i - 1);
    v_l := 'baris[' || i || ']';
    IF jsonb_typeof(v_o) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
    PERFORM _m_uuid(v_o, 'barang_id', true, v_l || '.barang_id');
    IF _m_jenis(v_o, 'qty') IS DISTINCT FROM 'string' OR (v_o ->> 'qty') !~ '^[0-9]{1,11}(\.[0-9]{1,3})?$' THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l || '.qty'));
    END IF;
    PERFORM _m_teks(v_o, 'area', true, v_l || '.area', 200);
    PERFORM _m_teks(v_o, 'catatan', false, v_l || '.catatan', 80);
    PERFORM _m_uuid(v_o, 'satuan_jual_id', false, v_l || '.satuan_jual_id');            -- [rev 3.22] optional
    PERFORM _m_waktu(v_o, 'diketik_pada', false, v_l || '.diketik_pada');                  -- [rev 3.56] at most one of the two
    PERFORM _m_int(v_o, 'umur_ms', false, v_l || '.umur_ms', 0, v_umur_maks);
    IF _m_jenis(v_o, 'diketik_pada') IS NOT NULL AND _m_jenis(v_o, 'umur_ms') IS NOT NULL THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l || '.umur_ms'));
    END IF;
    PERFORM _m_bool(v_o, 'waktu_ragu', v_l || '.waktu_ragu', false);                       -- [rev 3.56] optional
  END LOOP;
  -- [rev 3.22] (decision 292) berlaku_sebelum, when the key is present: an object whose keys are exactly the call's areas
  -- (the rows' trimmed areas) and whose values are a link id or null; checked in the payload's order, no clock, no table
  IF m ? 'berlaku_sebelum' THEN
    v_sebelum := m -> 'berlaku_sebelum';
    IF jsonb_typeof(v_sebelum) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'berlaku_sebelum')); END IF;
    FOR v_k IN SELECT e.key FROM jsonb_each(v_sebelum) e ORDER BY e.key LOOP
      IF jsonb_typeof(v_sebelum -> v_k) <> 'null' THEN
        PERFORM _m_uuid(v_sebelum, v_k, true, 'berlaku_sebelum.' || v_k);
      END IF;
    END LOOP;
    SELECT a.area INTO v_k FROM (SELECT btrim(e.v ->> 'area') AS area, min(e.i) AS urut
                                   FROM jsonb_array_elements(m -> 'baris') WITH ORDINALITY e(v, i) GROUP BY 1) a
     WHERE NOT (v_sebelum ? a.area) ORDER BY a.urut LIMIT 1;
    IF FOUND THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'berlaku_sebelum.' || v_k)); END IF;
    SELECT e.key INTO v_k FROM jsonb_each(v_sebelum) e
     WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(m -> 'baris') x WHERE btrim(x ->> 'area') = e.key) ORDER BY e.key LIMIT 1;
    IF FOUND THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'berlaku_sebelum.' || v_k)); END IF;
  END IF;
  PERFORM _kunci_toko(v_toko);                                                             -- 3
  SELECT * INTO v_op FROM stok_opname WHERE id = v_opname AND toko_id = v_toko;             -- 4
  IF NOT FOUND THEN PERFORM _tolak('OPNAME_TIDAK_DITEMUKAN', jsonb_build_object('stok_opname_id', v_opname)); END IF;
  v_status := _status_opname(v_opname);
  IF v_status <> 'dibuka' THEN
    PERFORM _tolak('OPNAME_TIDAK_TERBUKA', jsonb_build_object('stok_opname_id', v_opname, 'status', v_status));
  END IF;
  IF (SELECT count(*) FROM tautan_hitung t WHERE t.stok_opname_id = v_opname AND t.penghitung_uid IS NOT NULL) >= 100 THEN
    PERFORM _tolak('TAUTAN_TERLALU_BANYAK', jsonb_build_object('stok_opname_id', v_opname, 'batas', 100));
  END IF;
  -- 5. row checks over every row, nothing written before they pass
  SELECT jsonb_agg(jsonb_build_object('indeks', g.i, 'kode', g.kode, 'barang_id', g.barang_id) ORDER BY g.i) INTO v_galat
    FROM (SELECT DISTINCT ON (x.i) x.i, c.kode, x.barang_id
            FROM (SELECT e.i::int AS i, (e.v ->> 'barang_id')::uuid AS barang_id, (e.v ->> 'qty')::numeric AS qty,
                         btrim(e.v ->> 'area') AS area, b.id AS b_id, b.qty_pecahan_boleh, s.id AS s_id, s.isi
                    FROM jsonb_array_elements(m -> 'baris') WITH ORDINALITY e(v, i)
                    LEFT JOIN barang b ON b.id = (e.v ->> 'barang_id')::uuid AND b.toko_id = v_toko
                    LEFT JOIN satuan_jual s ON s.barang_id = b.id
                          AND CASE WHEN _m_jenis(e.v, 'satuan_jual_id') IS NULL THEN s.satuan = b.satuan_dasar
                                   ELSE s.id = (e.v ->> 'satuan_jual_id')::uuid END) x
            CROSS JOIN LATERAL (VALUES
              (1, 'BARANG_TOKO_LAIN', x.b_id IS NULL),
              (2, 'SATUAN_TIDAK_VALID', x.b_id IS NOT NULL AND x.s_id IS NULL),
              (3, 'BARIS_HITUNG_AREA_LAIN', NOT (v_op.area ? x.area)),
              (4, 'QTY_HARUS_BULAT', x.s_id IS NOT NULL AND NOT x.qty_pecahan_boleh
                                     AND (x.qty <> trunc(x.qty) OR x.qty * x.isi <> trunc(x.qty * x.isi))),
              (5, 'QTY_PECAHAN_TIDAK_VALID', x.qty * 10 <> trunc(x.qty * 10)),
              (6, 'QTY_TIDAK_VALID', x.s_id IS NOT NULL
                                     AND (x.qty * x.isi <> round(x.qty * x.isi, 3) OR x.qty * x.isi > 99999999999.999))
            ) c(urut, kode, salah)
           WHERE c.salah
           ORDER BY x.i, c.urut) g;
  IF v_galat IS NOT NULL THEN
    PERFORM _tolak(v_galat -> 0 ->> 'kode', jsonb_build_object('indeks', (v_galat -> 0 ->> 'indeks')::int, 'baris', v_galat));
  END IF;
  -- 5c. [rev 3.22] (decision 292) the count the call replaces: per area of the call in the count's order, the link whose rows
  -- count for it now (_baris_hitung_berlaku; none = null) must be the one stated, else TAUTAN_AREA_BENTROK with that link
  IF v_sebelum IS NOT NULL THEN
    SELECT a.area, e.tautan_hitung_id, t.nama_penghitung, t.dipakai_pada INTO v_lain
      FROM jsonb_array_elements_text(v_op.area) WITH ORDINALITY a(area, urut)
      LEFT JOIN (SELECT DISTINCT b.area, b.tautan_hitung_id FROM _baris_hitung_berlaku(v_opname) b) e ON e.area = a.area
      LEFT JOIN tautan_hitung t ON t.id = e.tautan_hitung_id
     WHERE v_sebelum ? a.area
       AND e.tautan_hitung_id IS DISTINCT FROM (CASE WHEN jsonb_typeof(v_sebelum -> a.area) = 'string' THEN (v_sebelum ->> a.area)::uuid END)
     ORDER BY a.urut LIMIT 1;
    IF FOUND THEN
      PERFORM _tolak('TAUTAN_AREA_BENTROK', jsonb_build_object('area', v_lain.area, 'nama_penghitung', v_lain.nama_penghitung,
        'tautan_hitung_id', v_lain.tautan_hitung_id, 'dipakai_pada', _iso(v_lain.dipakai_pada)));
    END IF;
  END IF;
  -- 6. the link, its rows (with their count times, [rev 3.56] above), the link used
  v_bawah := v_op.dimulai_pada - interval '5 minutes';
  v_ragu := v_kirim IS NOT NULL AND abs(extract(epoch FROM v_waktu - v_kirim)) > 120;
  SELECT jsonb_agg(a.area ORDER BY a.n) INTO v_area
    FROM jsonb_array_elements_text(v_op.area) WITH ORDINALITY a(area, n)
   WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(m -> 'baris') e WHERE btrim(e ->> 'area') = a.area);
  SELECT left(p.nama, 40) INTO v_nama FROM pengguna p WHERE p.uid = v_uid;
  INSERT INTO tautan_hitung (id, stok_opname_id, toko_id, area, dibuat_oleh, dibuat_pada, dibuka_pada, dipakai_pada, ditarik_oleh,
                             ditarik_pada, hitung_ulang, ikat_ponsel, kedaluwarsa_pada, kode_hash, nama_penghitung, penghitung_uid,
                             perangkat_hash, perangkat_kirim_hash, permintaan_aksi_id)
  VALUES (v_id, v_opname, v_toko, v_area, v_uid, v_waktu, NULL, NULL, NULL,
          NULL, false, false, v_waktu, encode(sha256(convert_to('pc:' || v_id::text, 'UTF8')), 'hex'), v_nama, v_uid,
          NULL, NULL, v_pid);
  INSERT INTO baris_hitung (id, barang_id, satuan_jual_id, stok_opname_id, tautan_hitung_id, toko_id, area, catatan, dibuat_pada,
                            diketik_pada, diterima_pada, isi, no_baris, permintaan_aksi_id, qty, qty_dasar, satuan, waktu_disesuaikan)
  SELECT gen_random_uuid(), b.id, s.id, v_opname, v_id, v_toko, btrim(e.v ->> 'area'),
         CASE WHEN jsonb_typeof(e.v -> 'catatan') = 'string' THEN nullif(btrim(e.v ->> 'catatan'), '') END, v_waktu,
         greatest(least(w.hitung, v_waktu), v_bawah), v_waktu, s.isi, e.i::int, v_pid, q.qty, q.qty * s.isi, s.satuan,
         ((w.umur IS NOT NULL AND (v_ragu OR w.umur = v_umur_maks)) OR coalesce((e.v ->> 'waktu_ragu')::boolean, false)
          OR g.barang_id IS NOT NULL OR w.hitung > v_waktu OR w.hitung < v_bawah)
    FROM jsonb_array_elements(m -> 'baris') WITH ORDINALITY e(v, i)
    JOIN barang b ON b.id = (e.v ->> 'barang_id')::uuid AND b.toko_id = v_toko
    JOIN satuan_jual s ON s.barang_id = b.id
         AND CASE WHEN _m_jenis(e.v, 'satuan_jual_id') IS NULL THEN s.satuan = b.satuan_dasar
                  ELSE s.id = (e.v ->> 'satuan_jual_id')::uuid END
    CROSS JOIN LATERAL (SELECT (e.v ->> 'qty')::numeric AS qty) q
    CROSS JOIN LATERAL (SELECT u.umur, coalesce((e.v ->> 'diketik_pada')::timestamptz, v_waktu - u.umur * interval '1 millisecond', v_waktu) AS hitung
                          FROM (SELECT (e.v ->> 'umur_ms')::numeric::int AS umur) u) w
    -- [rev 3.56] the marked rows of every earlier send of this count, in any unit (this statement's own rows are not visible to it);
    -- DISTINCT over exactly the columns compared, so a row of the call matches at most once
    LEFT JOIN (SELECT DISTINCT r.area, r.barang_id, date_trunc('milliseconds', r.diketik_pada) AS ketik
                 FROM baris_hitung r WHERE r.stok_opname_id = v_opname AND r.waktu_disesuaikan) g
           ON g.area = btrim(e.v ->> 'area') AND g.barang_id = b.id
          AND g.ketik = date_trunc('milliseconds', (e.v ->> 'diketik_pada')::timestamptz)
   ORDER BY e.i;
  GET DIAGNOSTICS v_jumlah = ROW_COUNT;
  IF v_jumlah <> v_n THEN
    PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'kirim_hitung_pc_baris', 'jumlah', v_jumlah, 'baris', v_n));
  END IF;
  UPDATE tautan_hitung SET dipakai_pada = v_waktu WHERE id = v_id;
  PERFORM _audit(ctx, v_toko, 'tautan_hitung', v_id::text, NULL, jsonb_build_object('stok_opname_id', v_opname,
    'penghitung_uid', v_uid, 'nama_penghitung', v_nama, 'area', v_area, 'jumlah_baris', v_n, 'dipakai_pada', _iso(v_waktu)));
  RETURN jsonb_build_object('data', jsonb_build_object('tautan_hitung_id', v_id, 'stok_opname_id', v_opname, 'area', v_area,
      'jumlah_baris', v_n, 'diterima_pada', _iso(v_waktu)),
    'peringatan', '[]'::jsonb);
END $$;

-- tutup_hitung_opname (4.9): {stok_opname_id, buka_lagi (default false)}, P, jalur D. false writes 'ditutup'
-- (status must be 'dibuka', else OPNAME_TIDAK_TERBUKA {status}); true writes 'dibuka_lagi' (status must be
-- 'ditutup'). An ended count is OPNAME_SUDAH_SELESAI.
-- [rev 3.10] (decision 238) buka_lagi on a count that is open is OPNAME_MASIH_TERBUKA {stok_opname_id, judul,
-- status}: "Masih ada stok opname yang terbuka di toko ini" fits (it is that count).
CREATE OR REPLACE FUNCTION _aksi_tutup_hitung_opname(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_id uuid; v_buka boolean; v_status text; v_jenis text;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'stok_opname_id', true, 'stok_opname_id');
  v_buka := _m_bool(m, 'buka_lagi', 'buka_lagi', false);
  PERFORM _kunci_toko(v_toko);
  IF NOT EXISTS (SELECT 1 FROM stok_opname o WHERE o.id = v_id AND o.toko_id = v_toko) THEN
    PERFORM _tolak('OPNAME_TIDAK_DITEMUKAN', jsonb_build_object('stok_opname_id', v_id));
  END IF;
  v_status := _status_opname(v_id);
  IF v_status IN ('disetujui', 'dibatalkan') THEN
    PERFORM _tolak('OPNAME_SUDAH_SELESAI', jsonb_build_object('stok_opname_id', v_id, 'status', v_status));
  END IF;
  IF NOT v_buka AND v_status <> 'dibuka' THEN
    PERFORM _tolak('OPNAME_TIDAK_TERBUKA', jsonb_build_object('stok_opname_id', v_id, 'status', v_status));
  END IF;
  IF v_buka AND v_status <> 'ditutup' THEN
    PERFORM _tolak('OPNAME_MASIH_TERBUKA', jsonb_build_object('stok_opname_id', v_id, 'status', v_status,
      'judul', (SELECT o.judul FROM stok_opname o WHERE o.id = v_id)));
  END IF;
  v_jenis := CASE WHEN v_buka THEN 'dibuka_lagi' ELSE 'ditutup' END;
  INSERT INTO kejadian_opname (id, stok_opname_id, toko_id, alasan, catatan, dibuat_oleh, dibuat_pada, jenis, opname_akhir,
                               permintaan_aksi_id, tanggal, waktu)
  VALUES (gen_random_uuid(), v_id, v_toko, NULL, NULL, ctx ->> 'uid', v_waktu, v_jenis, NULL,
          (ctx ->> 'permintaan_id')::uuid, (ctx ->> 'tanggal')::date, v_waktu);
  PERFORM _audit(ctx, v_toko, 'kejadian_opname', v_id::text, jsonb_build_object('status', v_status),
    jsonb_build_object('status', CASE WHEN v_buka THEN 'dibuka' ELSE 'ditutup' END, 'jenis', v_jenis));
  RETURN jsonb_build_object('data', jsonb_build_object('stok_opname', jsonb_build_object('id', v_id,
      'status', CASE WHEN v_buka THEN 'dibuka' ELSE 'ditutup' END)),
    'peringatan', '[]'::jsonb);
END $$;

-- setujui_opname (4.9): {stok_opname_id, tidak_dihitung: [{barang_id, pilihan: 'nol'}] (default []), catatan},
-- P, jalur D. The one action that changes stock in a count.
-- [Builder decision] Shapes and refusals:
--   * a tidak_dihitung entry naming an item twice, an item of another store, an unknown item or a counted
--     item is MUATAN_TIDAK_VALID {kolom: 'tidak_dihitung[i].barang_id'}; a non-empty tidak_dihitung on a count
--     that is not a full stock count (lengkap false, or jenis 'awal') is MUATAN_TIDAK_VALID {kolom:
--     'tidak_dihitung'} (step 6: "tidak_dihitung must be empty");
--   * OPNAME_BELUM_LENGKAP is checked before anything is written, and lists every missing item, by kode;
--   * [rev 3.10] (decision 247) area_kosong: the count's areas the owner declares empty (no rows; absent, null
--     or [] = none). Not an array: MUATAN_TIDAK_VALID {kolom: 'area_kosong'}; names as _m_area (trimmed, 1..40,
--     none repeated, at most 50: AREA_TIDAK_VALID {indeks}); a name not on this count: AREA_TIDAK_VALID {indeks,
--     area}; an area with any count row, effective or not (rows of a withdrawn or replaced link included):
--     MUATAN_TIDAK_VALID {kolom: 'area_kosong', sebab: 'area_kosong_berisi', area}. Every area of the count must then have effective rows or be declared: else
--     OPNAME_AREA_BELUM_DIHITUNG {area: [...]} in the count's order (an area listed and never counted would
--     otherwise write its goods down). The list is part of the payload (a different list needs a new key),
--     and it is in the answer and the audit row;
--   * the counted items and the 'nol' items are posted in one pass in ascending barang_id, after every
--     involved item's layers are locked in ascending barang_id and FIFO order (4.3 step 4);
--   * a 'nol' row's penghitung is '' (nobody counted it);
--   * the answer adds per item kode, nama, nilai_selisih, sumber and waktu_acuan, the ringkasan nilai_plus,
--     nilai_minus and nilai_selisih (the role is P, so the owner always sees cost), terjual_di_antara
--     [{barang_id, kode, qty}] (qty = the stock at the first row's time − the stock at waktu_acuan: the units
--     that moved out between the area times; negative when goods came in) and, for a full opening count,
--     belum_dihitung [{barang_id, kode, nama}] (the active items with no effective row).
CREATE OR REPLACE FUNCTION _aksi_setujui_opname(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_pid uuid := (ctx ->> 'permintaan_id')::uuid;
  v_id uuid; v_catatan text; v_nol uuid[] := '{}'; v_n int; v_o jsonb; v_l text; v_bid uuid;
  v_op stok_opname; v_status text; v_item jsonb; v_dihitung_ids uuid[]; v_semua jsonb; v_belum jsonb;
  v_x jsonb; v_r jsonb; v_h uuid; v_qh numeric; v_qs numeric; v_sel numeric; v_acuan timestamptz; v_awal timestamptz;
  v_nilai bigint; v_biaya bigint; v_cek bigint; v_kode text; v_qa numeric; v_q numeric; v_hpp bigint;
  v_peringatan jsonb := '[]'::jsonb; v_selesai jsonb := '[]'::jsonb; v_hasil jsonb := '[]'::jsonb; v_antara jsonb := '[]'::jsonb;
  v_balik jsonb := '[]'::jsonb; v_kosong text[] := '{}'; v_terisi text[]; v_dihitung int := 0; v_beda int := 0; v_plus numeric := 0; v_minus numeric := 0; v_nplus bigint := 0; v_nminus bigint := 0;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                                             -- 1
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'stok_opname_id', true, 'stok_opname_id');
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 500);
  IF _m_jenis(m, 'tidak_dihitung') IS NOT NULL THEN
    IF _m_jenis(m, 'tidak_dihitung') <> 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'tidak_dihitung')); END IF;
    v_n := jsonb_array_length(m -> 'tidak_dihitung');
    FOR i IN 1..v_n LOOP
      v_o := m -> 'tidak_dihitung' -> (i - 1);
      v_l := 'tidak_dihitung[' || i || ']';
      IF jsonb_typeof(v_o) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
      v_bid := _m_uuid(v_o, 'barang_id', true, v_l || '.barang_id');
      PERFORM _m_pilihan(v_o, 'pilihan', true, v_l || '.pilihan', ARRAY['nol']);
      IF v_bid = ANY (v_nol) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l || '.barang_id')); END IF;
      v_nol := v_nol || v_bid;
    END LOOP;
  END IF;
  IF _m_jenis(m, 'area_kosong') IS NOT NULL THEN                                           -- [rev 3.10] (decision 247)
    IF _m_jenis(m, 'area_kosong') <> 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'area_kosong')); END IF;
    IF jsonb_array_length(m -> 'area_kosong') > 0 THEN v_kosong := _m_area(m, 'area_kosong'); END IF;
  END IF;
  PERFORM _kunci_toko(v_toko);                                                             -- 2
  PERFORM _cek_masa_terbuka(v_toko, (ctx ->> 'tanggal')::date);
  SELECT * INTO v_op FROM stok_opname WHERE id = v_id AND toko_id = v_toko;                 -- 3
  IF NOT FOUND THEN PERFORM _tolak('OPNAME_TIDAK_DITEMUKAN', jsonb_build_object('stok_opname_id', v_id)); END IF;
  v_status := _status_opname(v_id);
  IF v_status IN ('disetujui', 'dibatalkan') THEN
    PERFORM _tolak('OPNAME_SUDAH_SELESAI', jsonb_build_object('stok_opname_id', v_id, 'status', v_status));
  END IF;
  IF v_status <> 'ditutup' THEN
    PERFORM _tolak('OPNAME_BELUM_DITUTUP', jsonb_build_object('stok_opname_id', v_id, 'status', v_status));
  END IF;
  -- [rev 3.10] (decision 239) an opening count is approved only while the store still has no stock movement
  -- (the same check as at its start): a load made meanwhile would be counted twice
  IF v_op.jenis = 'awal' AND EXISTS (SELECT 1 FROM mutasi_stok ms WHERE ms.toko_id = v_toko) THEN
    PERFORM _tolak('OPNAME_AWAL_ADA_STOK', jsonb_build_object('toko_id', v_toko));
  END IF;
  -- 4. the effective rows per item
  -- [rev 3.12] (decision 275) with the per-area detail written to hasil_opname.rincian_area: one entry per area of the
  -- item's effective rows (one link each), in the count's area order, {area, qty, penghitung, diterima_pada}
  SELECT coalesce(jsonb_agg(jsonb_build_object('barang_id', x.barang_id, 'qty_hitung', x.qty, 'awal', x.awal, 'acuan', x.acuan,
           'penghitung', x.penghitung, 'sumber', 'dihitung', 'rincian', x.rincian) ORDER BY x.barang_id), '[]'::jsonb),
         coalesce(array_agg(x.barang_id ORDER BY x.barang_id), '{}')
    INTO v_item, v_dihitung_ids
    FROM (SELECT a.barang_id, sum(a.qty) AS qty, min(a.awal) AS awal, max(a.acuan) AS acuan,
                 string_agg(DISTINCT a.penghitung, ', ' ORDER BY a.penghitung) AS penghitung,
                 jsonb_agg(jsonb_build_object('area', a.area, 'qty', a.qty::numeric(14,3)::text, 'penghitung', a.penghitung,
                                              'diterima_pada', _iso(a.diterima_pada)) ORDER BY a.n, a.area) AS rincian
            FROM (SELECT b.barang_id, b.area, sum(b.qty_dasar) AS qty, min(b.diketik_pada) AS awal, max(b.diketik_pada) AS acuan,
                         min(t.nama_penghitung) AS penghitung, max(b.diterima_pada) AS diterima_pada,
                         (SELECT o.n FROM jsonb_array_elements_text(v_op.area) WITH ORDINALITY o(area, n) WHERE o.area = b.area) AS n
                    FROM _baris_hitung_berlaku(v_id) b JOIN tautan_hitung t ON t.id = b.tautan_hitung_id
                   GROUP BY b.barang_id, b.area) a
           GROUP BY a.barang_id) x;
  IF jsonb_array_length(v_item) = 0 THEN PERFORM _tolak('OPNAME_KOSONG', jsonb_build_object('stok_opname_id', v_id)); END IF;
  -- [rev 3.10] (decision 247) every area of the count: counted (effective rows) or declared empty
  FOR i IN 1..cardinality(v_kosong) LOOP
    IF NOT (v_op.area ? v_kosong[i]) THEN
      PERFORM _tolak('AREA_TIDAK_VALID', jsonb_build_object('indeks', i, 'area', v_kosong[i]));
    END IF;
  END LOOP;
  SELECT coalesce(array_agg(DISTINCT b.area), '{}') INTO v_terisi FROM _baris_hitung_berlaku(v_id) b;
  -- any row of the area, effective or not (a withdrawn or replaced link's too): somebody counted goods there,
  -- so the area is recounted on a new link, never declared empty (decision 247 as tightened)
  FOR i IN 1..cardinality(v_kosong) LOOP
    IF EXISTS (SELECT 1 FROM baris_hitung r WHERE r.stok_opname_id = v_id AND r.area = v_kosong[i]) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'area_kosong', 'sebab', 'area_kosong_berisi', 'area', v_kosong[i]));
    END IF;
  END LOOP;
  SELECT jsonb_agg(a.area ORDER BY a.n) INTO v_belum
    FROM jsonb_array_elements_text(v_op.area) WITH ORDINALITY a(area, n)
   WHERE a.area <> ALL (v_terisi) AND a.area <> ALL (v_kosong);
  IF v_belum IS NOT NULL THEN PERFORM _tolak('OPNAME_AREA_BELUM_DIHITUNG', jsonb_build_object('area', v_belum)); END IF;
  -- 6 (checked before any write). tidak_dihitung only on a full stock count, naming uncounted items of this store
  IF cardinality(v_nol) > 0 AND (v_op.jenis = 'awal' OR NOT v_op.lengkap) THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'tidak_dihitung'));
  END IF;
  FOR i IN 1..cardinality(v_nol) LOOP
    IF v_nol[i] = ANY (v_dihitung_ids) OR NOT EXISTS (SELECT 1 FROM barang b WHERE b.id = v_nol[i] AND b.toko_id = v_toko) THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'tidak_dihitung[' || i || '].barang_id'));
    END IF;
  END LOOP;
  IF v_op.jenis = 'stok' AND v_op.lengkap THEN
    SELECT jsonb_agg(jsonb_build_object('barang_id', y.id, 'kode', y.kode, 'nama', y.nama, 'stok', y.stok::numeric(14,3)::text)
                     ORDER BY y.kode)
      INTO v_belum
      FROM (SELECT b.id, b.kode, b.nama, (SELECT coalesce(sum(ms.qty), 0) FROM mutasi_stok ms WHERE ms.barang_id = b.id) AS stok
              FROM barang b
             WHERE b.toko_id = v_toko AND b.id <> ALL (v_dihitung_ids) AND b.id <> ALL (v_nol)) y
     WHERE y.stok <> 0;
    IF v_belum IS NOT NULL THEN PERFORM _tolak('OPNAME_BELUM_LENGKAP', jsonb_build_object('barang', v_belum)); END IF;
  END IF;
  -- every item to post, ascending barang_id: the counted ones and the 'nol' answers (waktu_acuan = now, qty 0)
  SELECT jsonb_agg(z ORDER BY z ->> 'barang_id') INTO v_semua
    FROM (SELECT jsonb_array_elements(v_item) AS z
          UNION ALL
          SELECT jsonb_build_object('barang_id', u, 'qty_hitung', 0, 'awal', v_waktu, 'acuan', v_waktu, 'penghitung', '',
                                    'sumber', 'tidak_dihitung_nol')
            FROM unnest(v_nol) u) w;
  IF v_op.jenis = 'stok' THEN                                                              -- 4.3 step 4: the layers, once, in order
    PERFORM 1 FROM lapisan_stok l
     WHERE l.barang_id IN (SELECT (z ->> 'barang_id')::uuid FROM jsonb_array_elements(v_semua) z) AND l.qty_sisa > 0
     ORDER BY l.barang_id, l.tanggal_masuk, l.dibuat_pada, l.id FOR UPDATE;
  END IF;
  -- 5 and 7. per item
  FOR v_x IN SELECT z FROM jsonb_array_elements(v_semua) z ORDER BY z ->> 'barang_id' LOOP
    v_bid := (v_x ->> 'barang_id')::uuid; v_qh := (v_x ->> 'qty_hitung')::numeric;
    v_acuan := (v_x ->> 'acuan')::timestamptz; v_awal := (v_x ->> 'awal')::timestamptz;
    SELECT b.kode INTO v_kode FROM barang b WHERE b.id = v_bid;
    v_h := gen_random_uuid();
    IF v_op.jenis = 'awal' THEN
      INSERT INTO hasil_opname (id, barang_id, stok_opname_id, toko_id, dibuat_pada, nilai_selisih, penghitung, qty_hitung,
                                qty_sistem, selisih, sumber, waktu_acuan, rincian_area)
      VALUES (v_h, v_bid, v_id, v_toko, v_waktu, NULL, v_x ->> 'penghitung', v_qh, NULL, NULL, v_x ->> 'sumber', v_acuan,
              v_x -> 'rincian');
      CONTINUE;
    END IF;
    v_qs := _stok_pada(v_bid, v_acuan);                                                    -- the stock when it was counted
    -- [rev 3.10] (decision 242) a movement recorded after the count for something that happened at or before it is
    -- in the shelf figure and comes again in the stock: a reversal of an earlier movement (a void, a correction,
    -- a purchase reversed) or a purchase of goods received by the count's WIB day. Approval goes on; warned per item.
    -- [rev 3.56] So is a paper nota dated by the count's WIB day: the goods left the shelf before they were entered.
    IF v_x ->> 'sumber' = 'dihitung' AND (
         EXISTS (SELECT 1 FROM mutasi_stok r JOIN mutasi_stok a ON a.id = r.membalik_mutasi_id
                  WHERE r.barang_id = v_bid AND r.waktu > v_acuan AND a.waktu <= v_acuan)
      OR EXISTS (SELECT 1 FROM mutasi_stok p JOIN baris_pembelian bp ON bp.id = p.baris_pembelian_id
                   JOIN pembelian pb ON pb.id = bp.pembelian_id
                  WHERE p.barang_id = v_bid AND p.jenis = 'pembelian' AND p.waktu > v_acuan
                    AND pb.tanggal_terima <= tanggal_wib(v_acuan))
      OR EXISTS (SELECT 1 FROM mutasi_stok j JOIN nota n ON n.id = j.nota_id
                  WHERE j.barang_id = v_bid AND j.jenis = 'penjualan' AND j.waktu > v_acuan
                    AND n.asal = 'kertas' AND n.tanggal <= tanggal_wib(v_acuan))) THEN
      v_balik := v_balik || jsonb_build_array(jsonb_build_object('barang_id', v_bid, 'kode', v_kode));
    END IF;
    v_sel := v_qh - v_qs;
    v_biaya := NULL;
    IF v_sel < 0 THEN                                                                      -- value first (review R-E10)
      v_nilai := -_nilai_fifo_pratinjau(v_bid, -v_sel);
    ELSIF v_sel > 0 THEN
      v_biaya := _biaya_terakhir(v_bid);
      v_nilai := bagi_bulat(v_sel * 1000 * coalesce(v_biaya, 0), 1000);
    ELSE
      v_nilai := 0;
    END IF;
    INSERT INTO hasil_opname (id, barang_id, stok_opname_id, toko_id, dibuat_pada, nilai_selisih, penghitung, qty_hitung,
                              qty_sistem, selisih, sumber, waktu_acuan, rincian_area)
    VALUES (v_h, v_bid, v_id, v_toko, v_waktu, v_nilai, v_x ->> 'penghitung', v_qh, v_qs, v_sel, v_x ->> 'sumber', v_acuan,
            v_x -> 'rincian');
    IF v_sel < 0 THEN                                                                      -- then the movements
      v_r := _ambil_stok_fifo(ctx, v_bid, -v_sel, 'opname', NULL, NULL, jsonb_build_object('hasil_opname_id', v_h));
      v_peringatan := v_peringatan || (v_r -> 'peringatan');
    ELSIF v_sel > 0 THEN
      IF v_biaya IS NULL THEN
        v_peringatan := v_peringatan || jsonb_build_array(_peringatan('BIAYA_TIDAK_DIKETAHUI',
          jsonb_build_object('barang_id', v_bid, 'kode', v_kode)));
      END IF;
      PERFORM _masuk_lapisan(ctx, v_bid, v_sel, coalesce(v_biaya, 0), 'opname', jsonb_build_object('hasil_opname_id', v_h));
      v_r := _selesaikan_stok_minus(ctx, v_bid);
      IF jsonb_array_length(v_r) > 0 THEN
        SELECT sum((e ->> 'qty')::numeric), sum((e ->> 'nilai_hpp')::bigint) INTO v_q, v_hpp FROM jsonb_array_elements(v_r) e;
        v_selesai := v_selesai || jsonb_build_array(jsonb_build_object('barang_id', v_bid, 'qty', v_q::numeric(14,3)::text, 'nilai_hpp', v_hpp));
      END IF;
    END IF;
    SELECT coalesce(sum(ms.nilai), 0) INTO v_cek FROM mutasi_stok ms WHERE ms.hasil_opname_id = v_h;   -- the assert
    IF v_cek <> v_nilai THEN
      PERFORM _tolak('ATURAN_DILANGGAR', jsonb_build_object('aturan', 'nilai_opname', 'barang_id', v_bid,
        'nilai_selisih', v_nilai, 'nilai_mutasi', v_cek));
    END IF;
    IF v_x ->> 'sumber' = 'dihitung' THEN
      v_qa := _stok_pada(v_bid, v_awal);                                                   -- sales between the area times
      IF v_qa <> v_qs THEN
        v_antara := v_antara || jsonb_build_array(jsonb_build_object('barang_id', v_bid, 'kode', v_kode,
          'qty', (v_qa - v_qs)::numeric(14,3)::text));
      END IF;
    END IF;
  END LOOP;
  -- the figures as written (hasil_opname of this count), ascending barang_id
  SELECT coalesce(jsonb_agg(jsonb_build_object('barang_id', h.barang_id, 'kode', b.kode, 'nama', b.nama,
           'qty_hitung', h.qty_hitung::text, 'qty_sistem', h.qty_sistem::text, 'selisih', h.selisih::text,
           'nilai_selisih', h.nilai_selisih, 'sumber', h.sumber, 'waktu_acuan', _iso(h.waktu_acuan)) ORDER BY h.barang_id), '[]'::jsonb),
         count(*) FILTER (WHERE h.sumber = 'dihitung'), count(*) FILTER (WHERE h.selisih <> 0),
         coalesce(sum(h.selisih) FILTER (WHERE h.selisih > 0), 0), coalesce(-sum(h.selisih) FILTER (WHERE h.selisih < 0), 0),
         coalesce(sum(h.nilai_selisih) FILTER (WHERE h.selisih > 0), 0), coalesce(-sum(h.nilai_selisih) FILTER (WHERE h.selisih < 0), 0)
    INTO v_hasil, v_dihitung, v_beda, v_plus, v_minus, v_nplus, v_nminus
    FROM hasil_opname h JOIN barang b ON b.id = h.barang_id
   WHERE h.stok_opname_id = v_id;
  IF jsonb_array_length(v_selesai) > 0 THEN
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('STOK_MINUS_DISELESAIKAN', jsonb_build_object('barang', v_selesai)));
  END IF;
  IF jsonb_array_length(v_balik) > 0 THEN
    v_peringatan := v_peringatan || jsonb_build_array(_peringatan('PEMBALIKAN_SETELAH_HITUNG', jsonb_build_object('barang', v_balik)));
  END IF;
  v_belum := NULL;
  IF v_op.jenis = 'awal' AND v_op.lengkap THEN                                             -- 7. listed, left at zero
    SELECT jsonb_agg(jsonb_build_object('barang_id', b.id, 'kode', b.kode, 'nama', b.nama) ORDER BY b.kode) INTO v_belum
      FROM barang b WHERE b.toko_id = v_toko AND b.aktif AND b.id <> ALL (v_dihitung_ids);
  END IF;
  -- 8. the end event, the audit
  INSERT INTO kejadian_opname (id, stok_opname_id, toko_id, alasan, catatan, dibuat_oleh, dibuat_pada, jenis, opname_akhir,
                               permintaan_aksi_id, tanggal, waktu)
  VALUES (gen_random_uuid(), v_id, v_toko, NULL, v_catatan, ctx ->> 'uid', v_waktu, 'disetujui', v_id,
          v_pid, (ctx ->> 'tanggal')::date, v_waktu);
  PERFORM _audit(ctx, v_toko, 'stok_opname', v_id::text, jsonb_build_object('status', 'ditutup'),
    jsonb_build_object('status', 'disetujui', 'jumlah_barang', jsonb_array_length(v_hasil), 'jumlah_selisih', v_beda,
      'nilai_selisih', CASE WHEN v_op.jenis = 'stok' THEN v_nplus - v_nminus END, 'area_kosong', to_jsonb(v_kosong)));
  -- 9. the answer
  RETURN jsonb_build_object('data', jsonb_build_object(
      'stok_opname', jsonb_build_object('id', v_id, 'status', 'disetujui'),
      'ringkasan', jsonb_build_object('barang_dihitung', v_dihitung, 'barang_selisih', v_beda,
        'qty_plus', v_plus::numeric(14,3)::text, 'qty_minus', v_minus::numeric(14,3)::text,
        'nilai_plus', CASE WHEN v_op.jenis = 'stok' THEN v_nplus END, 'nilai_minus', CASE WHEN v_op.jenis = 'stok' THEN v_nminus END,
        'nilai_selisih', CASE WHEN v_op.jenis = 'stok' THEN v_nplus - v_nminus END),
      'hasil', v_hasil, 'terjual_di_antara', v_antara, 'belum_dihitung', coalesce(v_belum, '[]'::jsonb),
      'area_kosong', to_jsonb(v_kosong)),
    'peringatan', v_peringatan);
END $$;

-- batalkan_opname (4.9): {stok_opname_id, alasan}, P, jalur D. Not ended (OPNAME_SUDAH_SELESAI); alasan
-- required (ALASAN_WAJIB), up to 200 characters (MUATAN_TIDAK_VALID). Rows stay as a record; nothing changes
-- stock; every link of the count is dead from now on (_cek_tautan step 3).
CREATE OR REPLACE FUNCTION _aksi_batalkan_opname(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_id uuid; v_alasan text; v_status text;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'stok_opname_id', true, 'stok_opname_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  PERFORM _kunci_toko(v_toko);
  IF NOT EXISTS (SELECT 1 FROM stok_opname o WHERE o.id = v_id AND o.toko_id = v_toko) THEN
    PERFORM _tolak('OPNAME_TIDAK_DITEMUKAN', jsonb_build_object('stok_opname_id', v_id));
  END IF;
  v_status := _status_opname(v_id);
  IF v_status IN ('disetujui', 'dibatalkan') THEN
    PERFORM _tolak('OPNAME_SUDAH_SELESAI', jsonb_build_object('stok_opname_id', v_id, 'status', v_status));
  END IF;
  INSERT INTO kejadian_opname (id, stok_opname_id, toko_id, alasan, catatan, dibuat_oleh, dibuat_pada, jenis, opname_akhir,
                               permintaan_aksi_id, tanggal, waktu)
  VALUES (gen_random_uuid(), v_id, v_toko, v_alasan, NULL, ctx ->> 'uid', v_waktu, 'dibatalkan', v_id,
          (ctx ->> 'permintaan_id')::uuid, (ctx ->> 'tanggal')::date, v_waktu);
  PERFORM _audit(ctx, v_toko, 'stok_opname', v_id::text, jsonb_build_object('status', v_status),
    jsonb_build_object('status', 'dibatalkan', 'alasan', v_alasan));
  RETURN jsonb_build_object('data', jsonb_build_object('stok_opname', jsonb_build_object('id', v_id, 'status', 'dibatalkan')),
    'peringatan', '[]'::jsonb);
END $$;
