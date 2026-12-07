-- 0410_aksi_kas.sql: the cash-drawer actions. Now: buka_sesi_kas (spec 4.4, full). tutup_sesi_kas,
-- catat_kas_masuk, catat_kas_keluar and setor_bank follow by Sun 20 Dec (4.5).
-- Re-runnable: CREATE OR REPLACE FUNCTION only.

CREATE OR REPLACE FUNCTION _aksi_buka_sesi_kas(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx->>'toko_id')::uuid; v_waktu timestamptz := (ctx->>'waktu')::timestamptz;
  v_tanggal date := (ctx->>'tanggal')::date; v_t toko; v_s sesi_kas; v_modal bigint; v_catatan text;
  v_id uuid := gen_random_uuid(); v_peringatan jsonb := '[]';
BEGIN
  PERFORM _cek_pemanggil(ctx);                                           -- 1
  PERFORM _m_versi(m, 1);                                                -- 2
  v_modal := _m_uang(m, 'modal_awal', true, 'modal_awal', 0, 100000000);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  PERFORM _kunci_toko(v_toko);                                           -- 3
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  SELECT * INTO v_s FROM sesi_kas WHERE toko_terbuka = v_toko;           -- 4
  IF FOUND THEN
    PERFORM _tolak('SESI_SUDAH_DIBUKA', jsonb_build_object('sesi_kas_id', v_s.id,
      'tanggal', v_s.tanggal, 'dibuka_oleh', v_s.dibuka_oleh));
  END IF;
  INSERT INTO sesi_kas (id, toko_id, tanggal, dibuka_oleh, dibuka_pada, modal_awal, catatan_buka,
                        toko_terbuka, batch_saldo_awal_id, ditutup_oleh, ditutup_pada,
                        uang_seharusnya, uang_dihitung, selisih, catatan_tutup)
  VALUES (v_id, v_toko, v_tanggal, ctx->>'uid', v_waktu, v_modal, v_catatan,
          v_toko, NULL, NULL, NULL, NULL, NULL, NULL, NULL);             -- 5
  IF v_modal <> v_t.modal_awal_default THEN                              -- 6
    v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('kode', 'MODAL_BERBEDA',
      'pesan', pesan_kode('MODAL_BERBEDA'), 'rincian', jsonb_build_object('bawaan', v_t.modal_awal_default)));
  END IF;
  PERFORM _audit(ctx, v_toko, 'sesi_kas', v_id::text, NULL,
    jsonb_build_object('tanggal', v_tanggal, 'modal_awal', v_modal));     -- 7
  RETURN jsonb_build_object('data', jsonb_build_object('sesi_kas', jsonb_build_object(
    'id', v_id, 'toko_id', v_toko, 'tanggal', v_tanggal, 'modal_awal', v_modal,
    'dibuka_oleh', ctx->>'uid', 'dibuka_pada', _iso(v_waktu))), 'peringatan', v_peringatan);   -- 8
END $$;
