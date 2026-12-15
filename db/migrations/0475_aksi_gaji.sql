-- 0475_aksi_gaji.sql: the payroll of the admin back office (spec 2.3.52-2.3.54, 4.10 "Penggajian", 8.3 VSlipGaji;
-- [rev 3.51] decisions 372-377; owner, 15 Dec 2026: the admin makes the slips for the employees of the CV and of Toko
-- kedua; money is paid from kas or the bank account; the stores never mix).
--   _cek_pemanggil_gaji   the caller check of every payroll action: the store's pemilik, or ANY admin member of the store
--                         (payroll is the one admin job that does not need admin_penuh: never _cek_senior_pembelian)
--   _status_slip          a slip's status, the one definition used by every action and by VSlipGaji (writer allowlist)
--   _nomor_slip_berikut   the next number '<awalan_nota>-GJ-<YYMM of periode>-<n>' of a store and period (under the lock)
--   _slip_json            the answer shape of a slip
--   _m_slip_ids           [rev 3.51] the slip list of a payment (bayar_gaji, and the rincian of its approval)
--   _jumlah_slip_bayar    [rev 3.51] checks the slips a payment names and returns the sum of their totals
--   _aksi_simpan_karyawan, _aksi_simpan_slip_gaji, _aksi_batalkan_slip_gaji, [rev 3.51] _aksi_bayar_gaji   the bodies
-- Row rules are _cek_karyawan, _cek_slip_gaji, _cek_slip_gaji_batal, and _cek_mutasi_uang for the money kind 'gaji'
-- (0040), guards in 0030, public entries and dispatch in 0300, the roles in the 4.5 matrix (0200), the approval kind
-- 'gaji' in 0440. [rev 3.51] Part 2 (decisions 378-381): the payment (bayar_gaji, money kind 'gaji'), the paid status
-- and the cancellation of a paid slip.
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx.

-- The caller check of the payroll (decision 372): _cek_pemanggil (the 4.5 matrix lets pemilik and admin through), then
-- the role named again here so a later change of the matrix cannot open the payroll to another role: anything but
-- 'pemilik' or 'admin' is PERAN_TIDAK_BOLEH {toko_id, peran, aksi}. No admin_penuh check: any admin member of the store
-- (ctx.toko_id) keeps its employees and slips. Returns the role.
CREATE OR REPLACE FUNCTION _cek_pemanggil_gaji(ctx jsonb) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE v_peran text;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  IF v_peran NOT IN ('pemilik', 'admin') THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('toko_id', ctx ->> 'toko_id', 'peran', v_peran, 'aksi', ctx ->> 'aksi'));
  END IF;
  RETURN v_peran;
END $$;

-- The status of a slip (decision 376), computed, never stored: 'dibatalkan' when a slip_gaji_batal row names it; else
-- [rev 3.51] (decision 380) 'dibayar' when its payment row exists (the 'gaji' row with slip_gaji_dibayar = the slip;
-- its mirror is written only together with the slip_gaji_batal row, so a mirrored payment is always 'dibatalkan');
-- else 'belum_dibayar'. NULL for an unknown id.
-- STABLE, SECURITY INVOKER, read-only, no lock: on the writer's allowlist (4.1) because VSlipGaji calls it.
CREATE OR REPLACE FUNCTION _status_slip(p_slip uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM slip_gaji_batal b WHERE b.slip_gaji_id = s.id) THEN 'dibatalkan'
              WHEN EXISTS (SELECT 1 FROM mutasi_uang u WHERE u.slip_gaji_dibayar = s.id) THEN 'dibayar'
              ELSE 'belum_dibayar' END
    FROM slip_gaji s
   WHERE s.id = p_slip
$$;

-- The next slip number of a store (decision 374): '<awalan_nota>-GJ-<YYMM of p_periode>-<n>', n = the store's slips of
-- that period (cancelled ones included, so a number is never given twice) + 1, written with at least 3 digits (001 ..
-- 999, then 1000 ..). Called under the store lock, after every check: slips are insert-only and every slip of the store
-- is written under that lock, so the count is the last n; the unique index slip_gaji_toko_nomor_uidx is the backstop.
CREATE OR REPLACE FUNCTION _nomor_slip_berikut(p_toko uuid, p_periode text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE v_n int; v_awalan text;
BEGIN
  SELECT t.awalan_nota INTO v_awalan FROM toko t WHERE t.id = p_toko;
  SELECT count(*) + 1 INTO v_n FROM slip_gaji s WHERE s.toko_id = p_toko AND s.periode = p_periode;
  RETURN v_awalan || '-GJ-' || substr(p_periode, 3, 2) || substr(p_periode, 6, 2) || '-'
      || CASE WHEN v_n < 1000 THEN lpad(v_n::text, 3, '0') ELSE v_n::text END;   -- lpad would truncate 4 digits
END $$;

-- The answer shape of a slip: the row (instants as ISO text) and its status.
CREATE OR REPLACE FUNCTION _slip_json(p_slip uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT _json_baris(to_jsonb(s)) || jsonb_build_object('status', _status_slip(s.id))
    FROM slip_gaji s WHERE s.id = p_slip
$$;

-- simpan_karyawan (4.10 "Penggajian" [rev 3.51], decision 373): {versi: 1, karyawan: {id | null, nama, jabatan,
-- tanggal_masuk, gaji_pokok, uang_hadir_per_hari, aktif, catatan}} on the envelope's store. pemilik, or any admin of
-- the store (_cek_pemanggil_gaji).
-- Create (id null or absent): nama (1..100, trimmed), tanggal_masuk (YYYY-MM-DD), gaji_pokok and uang_hadir_per_hari
-- (whole rupiah 0..9e12) required; jabatan (<= 60) and catatan (<= 200) optional; aktif default true.
-- Edit (id given): the store's employee, else KARYAWAN_TIDAK_DITEMUKAN {karyawan_id} (another store's alike, so nothing
-- tells of the other store's employees); a key left out keeps the stored value; jabatan and catatan sent as JSON null
-- (or blank) clear it; null nama, tanggal_masuk, gaji_pokok, uang_hadir_per_hari or aktif keeps it (never "not known").
-- The store never changes. Switched off (aktif false), never deleted: its slips stay; it takes no new slip.
-- Under the store lock. One audit row (before and after on an edit).
-- data: {karyawan: <row>}.
CREATE OR REPLACE FUNCTION _aksi_simpan_karyawan(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  p jsonb; v_id uuid; v_baru boolean; v_nama text; v_jabatan text; v_masuk date; v_pokok bigint; v_hadir bigint;
  v_aktif boolean; v_catatan text; v_lama karyawan; v_n karyawan;
BEGIN
  PERFORM _cek_pemanggil_gaji(ctx);
  PERFORM _m_versi(m, 1);
  IF _m_jenis(m, 'karyawan') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'karyawan')); END IF;
  p := m -> 'karyawan';
  v_id := _m_uuid(p, 'id', false, 'karyawan.id');
  v_baru := v_id IS NULL;
  v_nama := _m_teks(p, 'nama', v_baru, 'karyawan.nama', 100);
  v_jabatan := _m_teks(p, 'jabatan', false, 'karyawan.jabatan', 60);
  v_masuk := _m_tanggal(p, 'tanggal_masuk', v_baru, 'karyawan.tanggal_masuk');
  v_pokok := _m_uang(p, 'gaji_pokok', v_baru, 'karyawan.gaji_pokok', 0, 9000000000000);
  v_hadir := _m_uang(p, 'uang_hadir_per_hari', v_baru, 'karyawan.uang_hadir_per_hari', 0, 9000000000000);
  v_aktif := _m_bool(p, 'aktif', 'karyawan.aktif', NULL);
  v_catatan := _m_teks(p, 'catatan', false, 'karyawan.catatan', 200);
  PERFORM _kunci_toko(v_toko);
  IF NOT v_baru THEN
    SELECT * INTO v_lama FROM karyawan WHERE id = v_id AND toko_id = v_toko FOR UPDATE;
    IF NOT FOUND THEN PERFORM _tolak('KARYAWAN_TIDAK_DITEMUKAN', jsonb_build_object('karyawan_id', v_id)); END IF;
    v_n := v_lama;
    v_n.nama := coalesce(v_nama, v_lama.nama);
    v_n.jabatan := CASE WHEN p ? 'jabatan' THEN v_jabatan ELSE v_lama.jabatan END;
    v_n.tanggal_masuk := coalesce(v_masuk, v_lama.tanggal_masuk);
    v_n.gaji_pokok := coalesce(v_pokok, v_lama.gaji_pokok);
    v_n.uang_hadir_per_hari := coalesce(v_hadir, v_lama.uang_hadir_per_hari);
    v_n.aktif := coalesce(v_aktif, v_lama.aktif);
    v_n.catatan := CASE WHEN p ? 'catatan' THEN v_catatan ELSE v_lama.catatan END;
    v_n.diubah_pada := v_waktu; v_n.diubah_oleh := v_uid;
    UPDATE karyawan SET nama = v_n.nama, jabatan = v_n.jabatan, tanggal_masuk = v_n.tanggal_masuk, gaji_pokok = v_n.gaji_pokok,
           uang_hadir_per_hari = v_n.uang_hadir_per_hari, aktif = v_n.aktif, catatan = v_n.catatan,
           diubah_pada = v_n.diubah_pada, diubah_oleh = v_n.diubah_oleh
     WHERE id = v_n.id RETURNING * INTO v_n;
  ELSE
    INSERT INTO karyawan (id, toko_id, nama, jabatan, tanggal_masuk, gaji_pokok, uang_hadir_per_hari, aktif, catatan,
        dibuat_pada, dibuat_oleh, diubah_pada, diubah_oleh)
    VALUES (gen_random_uuid(), v_toko, v_nama, v_jabatan, v_masuk, v_pokok, v_hadir, coalesce(v_aktif, true), v_catatan,
        v_waktu, v_uid, v_waktu, v_uid)
    RETURNING * INTO v_n;
  END IF;
  PERFORM _audit(ctx, v_toko, 'karyawan', v_n.id::text, CASE WHEN NOT v_baru THEN to_jsonb(v_lama) END, to_jsonb(v_n));
  RETURN jsonb_build_object('data', jsonb_build_object('karyawan', _json_baris(to_jsonb(v_n))), 'peringatan', '[]'::jsonb);
END $$;

-- simpan_slip_gaji (4.10 "Penggajian" [rev 3.51], decision 374): {versi: 1, karyawan_id, periode 'YYYY-MM', hari_kerja
-- (0..31), hari_hadir (0..hari_kerja), gaji_pokok, uang_hadir_per_hari, insentif?, tambahan?, tambahan_catatan?,
-- potongan?, potongan_catatan?, pph21?, catatan?, total_tampil}. pemilik, or any admin of the store.
--   1. caller (_cek_pemanggil_gaji);
--   2. payload: every amount whole rupiah 0..9e12 (gaji_pokok, uang_hadir_per_hari and total_tampil required; insentif,
--      tambahan, potongan and pph21 default 0); periode 'YYYY-MM' from '2026-12' to the month after ctx.tanggal's month
--      (MUATAN_TIDAK_VALID {kolom: 'periode'}); hari_hadir above hari_kerja MUATAN_TIDAK_VALID {kolom: 'hari_hadir'};
--      a note (<= 200, trimmed) required when tambahan or potongan is above 0 (ALASAN_WAJIB {kolom:
--      'tambahan_catatan' | 'potongan_catatan'}); uang_kehadiran = hari_hadir x uang_hadir_per_hari and total =
--      gaji_pokok + uang_kehadiran + insentif + tambahan - potongan - pph21, computed here; a total below 0 is
--      MUATAN_TIDAK_VALID {kolom: 'total', total}; total_tampil (what the screen showed) must equal it, else TOTAL_BEDA
--      {total, total_tampil} (as a purchase);
--   3. the store lock; 4. the employee of this store (KARYAWAN_TIDAK_DITEMUKAN {karyawan_id}; another store's alike),
--      active (KARYAWAN_TIDAK_AKTIF {karyawan_id}); 5. no active slip of the employee and period
--      (SLIP_GAJI_SUDAH_ADA {slip_id, nomor}; a cancelled one does not count);
--   6. the number (_nomor_slip_berikut), the slip and one audit row.
-- The amounts are the slip's own: the screen pre-fills them from the employee and they may be typed (a part month).
-- data: {slip_gaji: _slip_json}.
CREATE OR REPLACE FUNCTION _aksi_simpan_slip_gaji(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_kar uuid; v_periode text; v_kerja int; v_hadir int; v_pokok bigint; v_rate bigint; v_insentif bigint; v_tambahan bigint;
  v_tambahan_cat text; v_potongan bigint; v_potongan_cat text; v_pph bigint; v_catatan text; v_tampil bigint;
  v_kehadiran bigint; v_total bigint; v_k karyawan; v_ada slip_gaji; v_nomor text; v_s slip_gaji;
BEGIN
  PERFORM _cek_pemanggil_gaji(ctx);                                    -- 1
  PERFORM _m_versi(m, 1);                                               -- 2
  v_kar := _m_uuid(m, 'karyawan_id', true, 'karyawan_id');
  v_periode := _m_teks(m, 'periode', true, 'periode', 7);
  IF v_periode !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR v_periode < '2026-12'
     OR v_periode > to_char(date_trunc('month', v_tanggal) + interval '1 month', 'YYYY-MM') THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'periode'));
  END IF;
  v_kerja := _m_int(m, 'hari_kerja', true, 'hari_kerja', 0, 31);
  v_hadir := _m_int(m, 'hari_hadir', true, 'hari_hadir', 0, 31);
  IF v_hadir > v_kerja THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'hari_hadir')); END IF;
  v_pokok := _m_uang(m, 'gaji_pokok', true, 'gaji_pokok', 0, 9000000000000);
  v_rate := _m_uang(m, 'uang_hadir_per_hari', true, 'uang_hadir_per_hari', 0, 9000000000000);
  v_insentif := coalesce(_m_uang(m, 'insentif', false, 'insentif', 0, 9000000000000), 0);
  v_tambahan := coalesce(_m_uang(m, 'tambahan', false, 'tambahan', 0, 9000000000000), 0);
  v_tambahan_cat := _m_teks(m, 'tambahan_catatan', false, 'tambahan_catatan', 200);
  v_potongan := coalesce(_m_uang(m, 'potongan', false, 'potongan', 0, 9000000000000), 0);
  v_potongan_cat := _m_teks(m, 'potongan_catatan', false, 'potongan_catatan', 200);
  v_pph := coalesce(_m_uang(m, 'pph21', false, 'pph21', 0, 9000000000000), 0);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  v_tampil := _m_uang(m, 'total_tampil', true, 'total_tampil', 0, 9000000000000);
  IF v_tambahan > 0 AND v_tambahan_cat IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'tambahan_catatan')); END IF;
  IF v_potongan > 0 AND v_potongan_cat IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'potongan_catatan')); END IF;
  v_kehadiran := v_hadir::bigint * v_rate;
  v_total := v_pokok + v_kehadiran + v_insentif + v_tambahan - v_potongan - v_pph;
  IF v_total < 0 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'total', 'total', v_total)); END IF;
  IF v_total <> v_tampil THEN PERFORM _tolak('TOTAL_BEDA', jsonb_build_object('total', v_total, 'total_tampil', v_tampil)); END IF;
  PERFORM _kunci_toko(v_toko);                                          -- 3
  SELECT * INTO v_k FROM karyawan WHERE id = v_kar AND toko_id = v_toko;   -- 4
  IF NOT FOUND THEN PERFORM _tolak('KARYAWAN_TIDAK_DITEMUKAN', jsonb_build_object('karyawan_id', v_kar)); END IF;
  IF NOT v_k.aktif THEN PERFORM _tolak('KARYAWAN_TIDAK_AKTIF', jsonb_build_object('karyawan_id', v_k.id)); END IF;
  SELECT * INTO v_ada FROM slip_gaji s WHERE s.karyawan_id = v_k.id AND s.periode = v_periode   -- 5
     AND NOT EXISTS (SELECT 1 FROM slip_gaji_batal b WHERE b.slip_gaji_id = s.id)
   ORDER BY s.dibuat_pada LIMIT 1;
  IF FOUND THEN PERFORM _tolak('SLIP_GAJI_SUDAH_ADA', jsonb_build_object('slip_id', v_ada.id, 'nomor', v_ada.nomor)); END IF;
  v_nomor := _nomor_slip_berikut(v_toko, v_periode);                    -- 6
  INSERT INTO slip_gaji (id, toko_id, karyawan_id, nomor, periode, hari_kerja, hari_hadir, gaji_pokok, uang_hadir_per_hari,
      uang_kehadiran, insentif, tambahan, tambahan_catatan, potongan, potongan_catatan, pph21, total, catatan,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, v_k.id, v_nomor, v_periode, v_kerja, v_hadir, v_pokok, v_rate,
      v_kehadiran, v_insentif, v_tambahan, v_tambahan_cat, v_potongan, v_potongan_cat, v_pph, v_total, v_catatan,
      ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_s;
  PERFORM _audit(ctx, v_toko, 'slip_gaji', v_s.id::text, NULL, jsonb_build_object('nomor', v_s.nomor, 'karyawan_id', v_k.id,
    'nama', v_k.nama, 'periode', v_periode, 'hari_kerja', v_kerja, 'hari_hadir', v_hadir, 'gaji_pokok', v_pokok,
    'uang_kehadiran', v_kehadiran, 'insentif', v_insentif, 'tambahan', v_tambahan, 'potongan', v_potongan, 'pph21', v_pph,
    'total', v_total));
  RETURN jsonb_build_object('data', jsonb_build_object('slip_gaji', _slip_json(v_s.id)), 'peringatan', '[]'::jsonb);
END $$;

-- batalkan_slip_gaji (4.10 "Penggajian" [rev 3.51], decisions 375, 380, 382): {versi: 1, slip_id, alasan,
-- sudah_dibayar}. pemilik, or any admin of the store; a paid slip the pemilik only.
--   1. caller; 2. payload (alasan required: ALASAN_WAJIB {kolom: 'alasan'}; [rev 3.51] (decision 382) sudah_dibayar, the
--   status the screen showed, a required JSON boolean: else MUATAN_TIDAK_VALID {kolom: 'sudah_dibayar'}); 3. the store
--   lock; 4. the slip of this store (SLIP_GAJI_TIDAK_DITEMUKAN {slip_id}; another store's alike); 5. its status:
--   'dibatalkan' SLIP_GAJI_SUDAH_DIBATALKAN {slip_id, batal_id}; 'dibayar' by an admin PERAN_TIDAK_BOLEH {slip_id,
--   status: 'dibayar', peran, aksi} (the role first, whatever sudah_dibayar says); [rev 3.51] (decision 382) 'dibayar'
--   with sudah_dibayar false (paid after the screen read it: a payment is never reversed unseen) SLIP_GAJI_SUDAH_DIBAYAR
--   {slip_id, mutasi_uang_id}; 'belum_dibayar' with sudah_dibayar true MUATAN_TIDAK_VALID {kolom: 'sudah_dibayar',
--   slip_id}; 6. [rev 3.51] a paid slip: the payment's mirror row (kind 'gaji', plus the payment's amount, the same
--   place, slip_gaji_id = the slip, membalik_mutasi_id = the payment, catatan = alasan, dated today: the money goes back
--   to kas or the bank account, the payment keeps its own date) and one audit row for it; 7. the slip_gaji_batal row and
--   one audit row. The employee and period are then free for a new slip.
-- [Builder decision] No BELUM_MULAI_JUAL check: the payment it mirrors is already dated on or after mulai_jual.
-- data: {slip_gaji: _slip_json (status 'dibatalkan'), slip_gaji_batal_id, mutasi_uang: <the mirror row> | null}.
CREATE OR REPLACE FUNCTION _aksi_batalkan_slip_gaji(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_peran text; v_id uuid; v_alasan text; v_sudah boolean; v_s slip_gaji; v_status text; v_b slip_gaji_batal; v_o mutasi_uang;
  v_u mutasi_uang;
BEGIN
  v_peran := _cek_pemanggil_gaji(ctx);                                  -- 1
  PERFORM _m_versi(m, 1);                                               -- 2
  v_id := _m_uuid(m, 'slip_id', true, 'slip_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  v_sudah := _m_bool(m, 'sudah_dibayar', 'sudah_dibayar', NULL);        -- [rev 3.51] (decision 382) required
  IF v_sudah IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'sudah_dibayar')); END IF;
  PERFORM _kunci_toko(v_toko);                                          -- 3
  SELECT * INTO v_s FROM slip_gaji WHERE id = v_id AND toko_id = v_toko;   -- 4
  IF NOT FOUND THEN PERFORM _tolak('SLIP_GAJI_TIDAK_DITEMUKAN', jsonb_build_object('slip_id', v_id)); END IF;
  v_status := _status_slip(v_s.id);                                     -- 5
  IF v_status = 'dibatalkan' THEN
    PERFORM _tolak('SLIP_GAJI_SUDAH_DIBATALKAN', jsonb_build_object('slip_id', v_s.id,
      'batal_id', (SELECT b.id FROM slip_gaji_batal b WHERE b.slip_gaji_id = v_s.id)));
  END IF;
  IF v_status = 'dibayar' THEN
    IF v_peran <> 'pemilik' THEN
      PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('slip_id', v_s.id, 'status', v_status, 'peran', v_peran,
        'aksi', ctx ->> 'aksi'));
    END IF;
    SELECT * INTO v_o FROM mutasi_uang u WHERE u.slip_gaji_dibayar = v_s.id;
    IF NOT v_sudah THEN                                                 -- decision 382: paid after the screen read it
      PERFORM _tolak('SLIP_GAJI_SUDAH_DIBAYAR', jsonb_build_object('slip_id', v_s.id, 'mutasi_uang_id', v_o.id));
    END IF;
    INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,   -- 6
        piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
        dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama,
        pindah_uang_id, penerima, nomor_bukti, membalik_mutasi_id, slip_gaji_id, slip_gaji_dibayar)
    VALUES (gen_random_uuid(), v_toko, v_o.tempat, NULL, 'gaji', -v_o.jumlah, v_tanggal, v_waktu, NULL, NULL,
        NULL, NULL, NULL, v_alasan, false, false,
        ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu, NULL, NULL, NULL, NULL, NULL, false,
        NULL, NULL, NULL, v_o.id, v_s.id, NULL)
    RETURNING * INTO v_u;
    PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_u.id::text, NULL, jsonb_build_object('jenis', 'gaji', 'tempat', v_u.tempat,
      'jumlah', v_u.jumlah, 'membalik_mutasi_id', v_o.id, 'slip_gaji_id', v_s.id, 'nomor', v_s.nomor, 'alasan', v_alasan));
  ELSIF v_sudah THEN                                                    -- decision 382: the screen showed it paid
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'sudah_dibayar', 'slip_id', v_s.id));
  END IF;
  INSERT INTO slip_gaji_batal (id, slip_gaji_id, toko_id, alasan, dibuat_oleh, permintaan_aksi_id, dibuat_pada)   -- 7
  VALUES (gen_random_uuid(), v_s.id, v_toko, v_alasan, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_b;
  PERFORM _audit(ctx, v_toko, 'slip_gaji_batal', v_b.id::text, jsonb_build_object('status', v_status),
    jsonb_build_object('slip_gaji_id', v_s.id, 'nomor', v_s.nomor, 'periode', v_s.periode, 'total', v_s.total,
      'alasan', v_alasan, 'status', _status_slip(v_s.id), 'mutasi_uang_id', v_u.id));
  RETURN jsonb_build_object('data', jsonb_build_object('slip_gaji', _slip_json(v_s.id), 'slip_gaji_batal_id', v_b.id,
    'mutasi_uang', CASE WHEN v_u.id IS NOT NULL THEN _json_baris(to_jsonb(v_u)) END), 'peringatan', '[]'::jsonb);
END $$;

-- [rev 3.51] (decision 379) The slip list of a payment (bayar_gaji; minta_persetujuan 'gaji' reads its rincian with it):
-- o->k a JSON array (else MUATAN_TIDAK_VALID {kolom: p_label}) of 1..200 elements (an empty or longer list
-- MUATAN_TIDAK_VALID {kolom: p_label, batas: 200}); each a uuid string (else MUATAN_TIDAK_VALID {kolom: p_label[i]},
-- 1-based); no id twice (MUATAN_TIDAK_VALID {kolom: p_label, slip_id}). Returns the ids in payload order.
CREATE OR REPLACE FUNCTION _m_slip_ids(o jsonb, k text, p_label text) RETURNS uuid[]
LANGUAGE plpgsql AS $$
DECLARE v_n int; v_id uuid; v_hasil uuid[] := '{}';
BEGIN
  IF _m_jenis(o, k) IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_label)); END IF;
  v_n := jsonb_array_length(o -> k);
  IF v_n NOT BETWEEN 1 AND 200 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_label, 'batas', 200)); END IF;
  FOR i IN 1..v_n LOOP
    v_id := _m_uuid_aman(jsonb_build_object('x', o -> k -> (i - 1)), 'x');
    IF v_id IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_label || '[' || i || ']')); END IF;
    IF v_id = ANY (v_hasil) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_label, 'slip_id', v_id)); END IF;
    v_hasil := v_hasil || v_id;
  END LOOP;
  RETURN v_hasil;
END $$;

-- [rev 3.51] (decision 379) The slips a payment names, in list order: each a slip of p_toko (SLIP_GAJI_TIDAK_DITEMUKAN
-- {slip_id}; another store's alike), not cancelled (SLIP_GAJI_SUDAH_DIBATALKAN {slip_id, batal_id}), not paid
-- (SLIP_GAJI_SUDAH_DIBAYAR {slip_id, mutasi_uang_id}), its total above 0 (MUATAN_TIDAK_VALID {kolom: p_label, slip_id,
-- total}: a 0 slip moves no money). Returns the sum of their totals. bayar_gaji calls it under the store lock (no status
-- can change under it); minta_persetujuan 'gaji' without one (the use checks again).
CREATE OR REPLACE FUNCTION _jumlah_slip_bayar(p_toko uuid, p_ids uuid[], p_label text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v_id uuid; v_s slip_gaji; v_status text; v_jumlah bigint := 0;
BEGIN
  FOREACH v_id IN ARRAY p_ids LOOP
    SELECT * INTO v_s FROM slip_gaji WHERE id = v_id AND toko_id = p_toko;
    IF NOT FOUND THEN PERFORM _tolak('SLIP_GAJI_TIDAK_DITEMUKAN', jsonb_build_object('slip_id', v_id)); END IF;
    v_status := _status_slip(v_s.id);
    IF v_status = 'dibatalkan' THEN
      PERFORM _tolak('SLIP_GAJI_SUDAH_DIBATALKAN', jsonb_build_object('slip_id', v_s.id,
        'batal_id', (SELECT b.id FROM slip_gaji_batal b WHERE b.slip_gaji_id = v_s.id)));
    END IF;
    IF v_status = 'dibayar' THEN
      PERFORM _tolak('SLIP_GAJI_SUDAH_DIBAYAR', jsonb_build_object('slip_id', v_s.id,
        'mutasi_uang_id', (SELECT u.id FROM mutasi_uang u WHERE u.slip_gaji_dibayar = v_s.id)));
    END IF;
    IF v_s.total <= 0 THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', p_label, 'slip_id', v_s.id, 'total', v_s.total));
    END IF;
    v_jumlah := v_jumlah + v_s.total;
  END LOOP;
  RETURN v_jumlah;
END $$;

-- bayar_gaji (4.10 "Penggajian" [rev 3.51], decisions 378, 379): {versi: 1, slip_ids: [1..200 slip ids], tempat: 'kas' |
-- 'rekening', persetujuan_id?}. pemilik, or any admin of the store (_cek_pemanggil_gaji); the admin always with the
-- owner's approval.
--   1. caller; 2. payload (_m_slip_ids; tempat; persetujuan_id a uuid or absent; the pemilik's is ignored: not used,
--   not stored); 3. the store lock; 4. BELUM_MULAI_JUAL {mulai_jual} before the store's first selling day (as every kas
--   and rekening row); 5. the slips (_jumlah_slip_bayar: of this store, active, unpaid, total above 0) and their sum;
--   6. on kas the balance for the sum (SALDO_KAS_KURANG {saldo, jumlah}), before any approval is used, so a refused
--   payment keeps its approval for a retry; 7. an admin: without persetujuan_id MUATAN_TIDAK_VALID {kolom:
--   'persetujuan_id', jumlah} (the screen asks the owner then); with one, an approved, unused request of kind 'gaji'
--   of this store whose rincian is this payload without versi and persetujuan_id (_pakai_persetujuan key 'muatan';
--   nilai_banding = the sum; 30 minutes); 8. one 'gaji' row per slip in list order: minus the slip's total, the place,
--   no session, dated ctx.tanggal, penerima = the employee's name now (cut to 80 characters), nomor_bukti = the slip's
--   nomor, slip_gaji_id and slip_gaji_dibayar = the slip, persetujuan_id when used; one audit row per money row.
-- data: {mutasi_uang: [<row>, ...], slip_gaji: [_slip_json (status 'dibayar'), ...], jumlah: the sum}.
CREATE OR REPLACE FUNCTION _aksi_bayar_gaji(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_peran text; v_ids uuid[]; v_tempat text; v_setuju uuid; v_t toko; v_jumlah bigint; v_id uuid; v_s slip_gaji;
  v_nama text; v_u mutasi_uang; v_baris jsonb := '[]'::jsonb; v_slip jsonb := '[]'::jsonb;
BEGIN
  v_peran := _cek_pemanggil_gaji(ctx);                                  -- 1
  PERFORM _m_versi(m, 1);                                               -- 2
  v_ids := _m_slip_ids(m, 'slip_ids', 'slip_ids');
  v_tempat := _m_pilihan(m, 'tempat', true, 'tempat', ARRAY['kas', 'rekening']);
  v_setuju := _m_uuid(m, 'persetujuan_id', false, 'persetujuan_id');
  IF v_peran <> 'admin' THEN v_setuju := NULL; END IF;
  PERFORM _kunci_toko(v_toko);                                          -- 3
  SELECT * INTO v_t FROM toko WHERE id = v_toko;                        -- 4
  IF v_tanggal < v_t.mulai_jual THEN PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_t.mulai_jual)); END IF;
  v_jumlah := _jumlah_slip_bayar(v_toko, v_ids, 'slip_ids');            -- 5
  IF v_tempat = 'kas' THEN PERFORM _cek_saldo_kas(v_toko, v_jumlah); END IF;   -- 6
  IF v_peran = 'admin' THEN                                             -- 7
    IF v_setuju IS NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'persetujuan_id', 'jumlah', v_jumlah)); END IF;
    PERFORM _pakai_persetujuan(ctx, v_setuju, 'gaji', v_jumlah, jsonb_build_object('muatan', m - 'versi' - 'persetujuan_id'));
  END IF;
  FOREACH v_id IN ARRAY v_ids LOOP                                      -- 8
    SELECT * INTO v_s FROM slip_gaji WHERE id = v_id;
    SELECT btrim(left(k.nama, 80)) INTO v_nama FROM karyawan k WHERE k.id = v_s.karyawan_id;
    INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
        piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
        dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama,
        pindah_uang_id, penerima, nomor_bukti, membalik_mutasi_id, slip_gaji_id, slip_gaji_dibayar)
    VALUES (gen_random_uuid(), v_toko, v_tempat, NULL, 'gaji', -v_s.total, v_tanggal, v_waktu, NULL, NULL,
        NULL, NULL, v_setuju, NULL, false, false,
        ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu, NULL, NULL, NULL, NULL, NULL, false,
        NULL, v_nama, v_s.nomor, NULL, v_s.id, v_s.id)
    RETURNING * INTO v_u;
    PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_u.id::text, NULL, jsonb_build_object('jenis', 'gaji', 'tempat', v_tempat,
      'jumlah', v_u.jumlah, 'slip_gaji_id', v_s.id, 'nomor', v_s.nomor, 'periode', v_s.periode, 'penerima', v_nama,
      'persetujuan_id', v_setuju));
    v_baris := v_baris || jsonb_build_array(_json_baris(to_jsonb(v_u)));
    v_slip := v_slip || jsonb_build_array(_slip_json(v_s.id));
  END LOOP;
  RETURN jsonb_build_object('data', jsonb_build_object('mutasi_uang', v_baris, 'slip_gaji', v_slip, 'jumlah', v_jumlah),
    'peringatan', '[]'::jsonb);
END $$;
