-- 0470_aksi_biaya.sql: the office expenses and the expense categories (spec 4.10 "Kategori biaya" and "Biaya kantor",
-- 2.3.22, 2.3.44, 2.3.45; [rev 3.49] decisions 343-346): catat_biaya, batalkan_biaya, simpan_kategori_biaya,
-- tandai_kategori_biaya. Their row rules are in 0040_cek.sql (_cek_mutasi_uang: penerima, nomor_bukti, membalik;
-- _cek_kategori_biaya; _cek_kategori_mutasi_uang), the guards in 0030_penjaga.sql, the public entries and the dispatch
-- in 0300_amplop.sql, the roles in the 4.5 matrix (0200).
-- Roles: catat_biaya, simpan_kategori_biaya and tandai_kategori_biaya are the pemilik's and the admin's; an admin only
-- where the store's admin_penuh is on (_cek_senior_pembelian, 0450: PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'}).
-- batalkan_biaya is the pemilik's only. The admin never touches the drawer: these actions write and tag no laci row
-- for an admin.
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx.

-- catat_biaya [rev 3.49] (decisions 343, 344): {versi, tempat: 'kas'|'rekening', kategori_biaya_id, jumlah > 0,
-- penerima (<= 80) | null, nomor_bukti (<= 40) | null, catatan (<= 200) | null, persetujuan_id | null}.
-- One office expense: a 'biaya' row (minus, kas or rekening, no session) and its kategori_mutasi_uang row, in one
-- action. Under the store lock, in this order: BELUM_MULAI_JUAL {mulai_jual} before the store's first selling day (as
-- every kas and rekening row); the category of this store and active (KATEGORI_TIDAK_DITEMUKAN {kategori_biaya_id});
-- on kas the balance (SALDO_KAS_KURANG {saldo, jumlah}), before any approval is used, so a refused expense keeps its
-- approval for a retry; then the approval.
-- Approval: an admin's expense above toko.batas_kas_keluar_bebas needs an approved, unused request of kind 'biaya'
-- whose rincian is this payload without versi and persetujuan_id (_pakai_persetujuan key 'muatan', as the purchase
-- kinds; nilai_banding = jumlah; 30 minutes); without persetujuan_id MUATAN_TIDAK_VALID {kolom: 'persetujuan_id',
-- batas, jumlah} (the purchase path's code; the screen asks the owner then). A persetujuan_id an admin sends at or
-- below the limit is used too (as catat_kas_keluar). The pemilik never needs one: a persetujuan_id it sends is ignored
-- (as the purchase path). Dated ctx.tanggal (today, WIB). One audit row.
-- data: {mutasi_uang: <row>, kategori_mutasi_uang: <row>}.
CREATE OR REPLACE FUNCTION _aksi_catat_biaya(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_peran text; v_tempat text; v_kategori uuid; v_jumlah bigint; v_penerima text; v_bukti text; v_catatan text;
  v_setuju uuid; v_t toko; v_u mutasi_uang; v_km kategori_mutasi_uang;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);
  v_tempat := _m_pilihan(m, 'tempat', true, 'tempat', ARRAY['kas', 'rekening']);
  v_kategori := _m_uuid(m, 'kategori_biaya_id', true, 'kategori_biaya_id');
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 1, 9000000000000);
  v_penerima := _m_teks(m, 'penerima', false, 'penerima', 80);
  v_bukti := _m_teks(m, 'nomor_bukti', false, 'nomor_bukti', 40);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  v_setuju := _m_uuid(m, 'persetujuan_id', false, 'persetujuan_id');
  IF v_peran <> 'admin' THEN v_setuju := NULL; END IF;
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  IF v_tanggal < v_t.mulai_jual THEN PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_t.mulai_jual)); END IF;
  IF NOT EXISTS (SELECT 1 FROM kategori_biaya k WHERE k.id = v_kategori AND k.toko_id = v_toko AND k.aktif) THEN
    PERFORM _tolak('KATEGORI_TIDAK_DITEMUKAN', jsonb_build_object('kategori_biaya_id', v_kategori));
  END IF;
  IF v_tempat = 'kas' THEN PERFORM _cek_saldo_kas(v_toko, v_jumlah); END IF;
  IF v_peran = 'admin' AND v_setuju IS NULL AND v_jumlah > v_t.batas_kas_keluar_bebas THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'persetujuan_id', 'batas', v_t.batas_kas_keluar_bebas,
      'jumlah', v_jumlah));
  END IF;
  IF v_setuju IS NOT NULL THEN
    PERFORM _pakai_persetujuan(ctx, v_setuju, 'biaya', v_jumlah, jsonb_build_object('muatan', m - 'versi' - 'persetujuan_id'));
  END IF;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama,
      pindah_uang_id, penerima, nomor_bukti, membalik_mutasi_id)
  VALUES (gen_random_uuid(), v_toko, v_tempat, NULL, 'biaya', -v_jumlah, v_tanggal, v_waktu, NULL, NULL,
      NULL, NULL, v_setuju, v_catatan, false, false,
      ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu, NULL, NULL, NULL, NULL, NULL, false,
      NULL, v_penerima, v_bukti, NULL)
  RETURNING * INTO v_u;
  INSERT INTO kategori_mutasi_uang (id, mutasi_uang_id, toko_id, kategori_biaya_id, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_u.id, v_toko, v_kategori, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_km;
  PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_u.id::text, NULL, jsonb_build_object('jenis', 'biaya', 'tempat', v_tempat,
    'jumlah', -v_jumlah, 'kategori_biaya_id', v_kategori, 'penerima', v_penerima, 'nomor_bukti', v_bukti,
    'persetujuan_id', v_setuju));
  RETURN jsonb_build_object('data', jsonb_build_object('mutasi_uang', _json_baris(to_jsonb(v_u)),
    'kategori_mutasi_uang', _json_baris(to_jsonb(v_km))), 'peringatan', '[]'::jsonb);
END $$;

-- batalkan_biaya [rev 3.49] (decision 345): {versi, mutasi_uang_id, alasan}. Pemilik only (4.5 matrix). A blank alasan
-- is ALASAN_WAJIB {kolom: 'alasan'}. Under the store lock: the expense is a 'biaya' row of this store on kas or
-- rekening that is not itself a cancellation, else BIAYA_TIDAK_DITEMUKAN {mutasi_uang_id} (missing, another store's,
-- another kind, a drawer row, a cancellation); cancelled before: BIAYA_SUDAH_DIBATALKAN {mutasi_uang_id,
-- pembatalan_id}. Writes one mirror row: kind 'biaya', plus the original's amount, the same place, dated today
-- (ctx.tanggal; the original keeps its own date, so each period shows what happened in it), catatan = alasan,
-- membalik_mutasi_id = the original. No category row: a report reads the cancellation under the newest category of the
-- expense it cancels. The money goes back to kas (or the bank account). One audit row.
-- [Builder decision] No BELUM_MULAI_JUAL check: the expense it cancels is already dated on or after mulai_jual.
-- data: {mutasi_uang: <the cancellation row>}.
CREATE OR REPLACE FUNCTION _aksi_batalkan_biaya(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_id uuid; v_alasan text; v_o mutasi_uang; v_b uuid; v_u mutasi_uang;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'mutasi_uang_id', true, 'mutasi_uang_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_o FROM mutasi_uang u WHERE u.id = v_id AND u.toko_id = v_toko AND u.jenis = 'biaya'
     AND u.tempat IN ('kas', 'rekening') AND u.membalik_mutasi_id IS NULL;
  IF NOT FOUND THEN PERFORM _tolak('BIAYA_TIDAK_DITEMUKAN', jsonb_build_object('mutasi_uang_id', v_id)); END IF;
  SELECT u.id INTO v_b FROM mutasi_uang u WHERE u.membalik_mutasi_id = v_id;
  IF FOUND THEN PERFORM _tolak('BIAYA_SUDAH_DIBATALKAN', jsonb_build_object('mutasi_uang_id', v_id, 'pembatalan_id', v_b)); END IF;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama,
      pindah_uang_id, penerima, nomor_bukti, membalik_mutasi_id)
  VALUES (gen_random_uuid(), v_toko, v_o.tempat, NULL, 'biaya', -v_o.jumlah, v_tanggal, v_waktu, NULL, NULL,
      NULL, NULL, NULL, v_alasan, false, false,
      ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu, NULL, NULL, NULL, NULL, NULL, false,
      NULL, NULL, NULL, v_o.id)
  RETURNING * INTO v_u;
  PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_u.id::text, NULL, jsonb_build_object('jenis', 'biaya', 'tempat', v_u.tempat,
    'jumlah', v_u.jumlah, 'membalik_mutasi_id', v_o.id, 'alasan', v_alasan));
  RETURN jsonb_build_object('data', jsonb_build_object('mutasi_uang', _json_baris(to_jsonb(v_u))), 'peringatan', '[]'::jsonb);
END $$;

-- simpan_kategori_biaya (4.10; [rev 3.49] decision 346): {versi, kategori: {id | null, nama, urutan, aktif}} on the
-- envelope's store. Create (id null or absent): nama required (1..60, trimmed); urutan 0..9999, default one more than
-- the store's highest (1 for the first); aktif default true. Edit (id given): the store's category, else
-- KATEGORI_TIDAK_DITEMUKAN {kategori_biaya_id}; a key left out keeps the stored value. nama_kunci = _nama_kunci(nama)
-- is unique per store: another category of the store with the same key is KATEGORI_SUDAH_ADA {kategori_biaya_id: that
-- one} (case and repeated spaces do not make a new name). Switched off (aktif false), never deleted: its tags stay and
-- the reports still name it; it is no longer offered (catat_biaya and tandai_kategori_biaya refuse it). Under the store
-- lock. One audit row.
-- data: {kategori_biaya: <row>}.
CREATE OR REPLACE FUNCTION _aksi_simpan_kategori_biaya(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz; v_uid text := ctx ->> 'uid';
  v_peran text; p jsonb; v_id uuid; v_baru boolean; v_nama text; v_urutan int; v_aktif boolean;
  v_lama kategori_biaya; v_n kategori_biaya; v_lain uuid;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);
  IF _m_jenis(m, 'kategori') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'kategori')); END IF;
  p := m -> 'kategori';
  v_id := _m_uuid(p, 'id', false, 'kategori.id');
  v_baru := v_id IS NULL;
  v_nama := _m_teks(p, 'nama', v_baru, 'kategori.nama', 60);
  v_urutan := _m_int(p, 'urutan', false, 'kategori.urutan', 0, 9999);
  v_aktif := _m_bool(p, 'aktif', 'kategori.aktif', NULL);
  PERFORM _kunci_toko(v_toko);
  IF NOT v_baru THEN
    SELECT * INTO v_lama FROM kategori_biaya WHERE id = v_id AND toko_id = v_toko FOR UPDATE;
    IF NOT FOUND THEN PERFORM _tolak('KATEGORI_TIDAK_DITEMUKAN', jsonb_build_object('kategori_biaya_id', v_id)); END IF;
    v_n := v_lama;
    v_n.nama := coalesce(v_nama, v_lama.nama);
    v_n.urutan := coalesce(v_urutan, v_lama.urutan);
    v_n.aktif := coalesce(v_aktif, v_lama.aktif);
  ELSE
    v_n.id := gen_random_uuid(); v_n.toko_id := v_toko; v_n.nama := v_nama;
    -- (least() skips a NULL, so the empty store's 1 is taken before it)
    v_n.urutan := coalesce(v_urutan, (SELECT least(coalesce(max(k.urutan) + 1, 1), 9999) FROM kategori_biaya k WHERE k.toko_id = v_toko));
    v_n.aktif := coalesce(v_aktif, true);
    v_n.dibuat_pada := v_waktu;
  END IF;
  v_n.nama_kunci := _nama_kunci(v_n.nama);
  v_n.diubah_pada := v_waktu; v_n.diubah_oleh := v_uid;
  SELECT k.id INTO v_lain FROM kategori_biaya k WHERE k.toko_id = v_toko AND k.nama_kunci = v_n.nama_kunci AND k.id <> v_n.id;
  IF FOUND THEN PERFORM _tolak('KATEGORI_SUDAH_ADA', jsonb_build_object('kategori_biaya_id', v_lain)); END IF;
  IF v_baru THEN
    INSERT INTO kategori_biaya (id, toko_id, nama, nama_kunci, urutan, aktif, dibuat_pada, diubah_pada, diubah_oleh)
    VALUES (v_n.id, v_n.toko_id, v_n.nama, v_n.nama_kunci, v_n.urutan, v_n.aktif, v_n.dibuat_pada, v_n.diubah_pada, v_n.diubah_oleh)
    RETURNING * INTO v_n;
  ELSE
    UPDATE kategori_biaya SET nama = v_n.nama, nama_kunci = v_n.nama_kunci, urutan = v_n.urutan, aktif = v_n.aktif,
           diubah_pada = v_n.diubah_pada, diubah_oleh = v_n.diubah_oleh
     WHERE id = v_n.id RETURNING * INTO v_n;
  END IF;
  PERFORM _audit(ctx, v_toko, 'kategori_biaya', v_n.id::text, CASE WHEN NOT v_baru THEN to_jsonb(v_lama) END, to_jsonb(v_n));
  RETURN jsonb_build_object('data', jsonb_build_object('kategori_biaya', _json_baris(to_jsonb(v_n))), 'peringatan', '[]'::jsonb);
END $$;

-- tandai_kategori_biaya (4.10; [rev 3.49] decision 346): {versi, mutasi_uang_id, kategori_biaya_id | null}. Under the
-- store lock: the money row is of this store, jenis 'biaya' or 'kas_keluar_lain', and not a cancellation (else
-- MUTASI_BUKAN_BIAYA {mutasi_uang_id}); an admin tags only kas and rekening rows (a drawer row is the till's:
-- PERAN_TIDAK_BOLEH {kolom: 'tempat', peran}); the category (when not null) is of this store and active
-- (KATEGORI_TIDAK_DITEMUKAN {kategori_biaya_id}). Inserts one kategori_mutasi_uang row: the newest row is the category,
-- null removes it; the money row itself never changes. One audit row.
-- [Builder decision] A kategori_biaya_id left out reads as null (the payload readers' rule: absent and JSON null are
-- the same), so it removes the category.
-- data: {kategori_mutasi_uang: <row>}.
CREATE OR REPLACE FUNCTION _aksi_tandai_kategori_biaya(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_peran text; v_mu uuid; v_kat uuid; v_u mutasi_uang; v_km kategori_mutasi_uang;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);
  v_mu := _m_uuid(m, 'mutasi_uang_id', true, 'mutasi_uang_id');
  v_kat := _m_uuid(m, 'kategori_biaya_id', false, 'kategori_biaya_id');
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_u FROM mutasi_uang u WHERE u.id = v_mu AND u.toko_id = v_toko AND u.jenis IN ('biaya', 'kas_keluar_lain')
     AND u.membalik_mutasi_id IS NULL;
  IF NOT FOUND THEN PERFORM _tolak('MUTASI_BUKAN_BIAYA', jsonb_build_object('mutasi_uang_id', v_mu)); END IF;
  IF v_peran = 'admin' AND v_u.tempat NOT IN ('kas', 'rekening') THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'tempat', 'peran', v_peran));
  END IF;
  IF v_kat IS NOT NULL AND NOT EXISTS (SELECT 1 FROM kategori_biaya k WHERE k.id = v_kat AND k.toko_id = v_toko AND k.aktif) THEN
    PERFORM _tolak('KATEGORI_TIDAK_DITEMUKAN', jsonb_build_object('kategori_biaya_id', v_kat));
  END IF;
  INSERT INTO kategori_mutasi_uang (id, mutasi_uang_id, toko_id, kategori_biaya_id, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_u.id, v_toko, v_kat, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_km;
  PERFORM _audit(ctx, v_toko, 'kategori_mutasi_uang', v_km.id::text, NULL, jsonb_build_object('mutasi_uang_id', v_u.id,
    'kategori_biaya_id', v_kat));
  RETURN jsonb_build_object('data', jsonb_build_object('kategori_mutasi_uang', _json_baris(to_jsonb(v_km))), 'peringatan', '[]'::jsonb);
END $$;
