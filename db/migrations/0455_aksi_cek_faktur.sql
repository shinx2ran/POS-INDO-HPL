-- 0455_aksi_cek_faktur.sql: the faktur check of the admin back office (spec 4.6 "cek_faktur_masukan", 2.3.47,
-- 8.4 VCekFaktur; [rev 3.48] decisions 332-335): the helper _selisih_faktur, shared by the view VCekFaktur and the
-- action, and the action body _aksi_cek_faktur_masukan. Its row rule is _cek_cek_faktur_masukan in 0040_cek.sql (the
-- trigger loop there needs it), its guard is in 0030_penjaga.sql, its public entry and dispatch in 0300_amplop.sql.
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx.

-- The differences between a received faktur (a 'diterima' faktur_masukan row) and its document, as the database sees
-- them now, with the SAME definitions as the warnings of _catat_faktur (0450, catat_faktur_masukan steps 6a and 7):
--   npwp_beda              the faktur's npwp_penjual and the supplier's npwp are both known and differ, a 16-digit
--                          faktur NPWP equal to '0' || a 15-digit supplier NPWP counting as the same (NPWP_FAKTUR_BEDA);
--                          false when either is unknown (a row before rev 3.48 has no npwp_penjual);
--   selisih_ppn            faktur ppn - the document's computed PPN (a purchase's ppn, a freight bill's ppn_tertera);
--   ppn_beda               |selisih_ppn| > the tolerance of PPN_FAKTUR_BEDA (Rp 1 per purchase line, at least 1; a bill 1);
--   selisih_dpp, dpp_beda  [rev 3.48] the same for the faktur's dpp against the purchase's dpp_nilai_lain (the DPP a
--                          Coretax faktur prints, line by line), same tolerance; NULL on a freight bill (no DPP of its own);
--   faktur_setelah_invoice tanggal_faktur after the document's date (tanggal_nota, tanggal_tagihan);
--   ada_selisih            any of the four.
-- No row for an unknown id or a 'dibatalkan' row. STABLE, no lock, writes nothing: on the writer's allowlist (4.1)
-- because the view SQL calls it.
CREATE OR REPLACE FUNCTION _selisih_faktur(p_faktur uuid)
RETURNS TABLE (npwp_beda boolean, selisih_dpp bigint, dpp_beda boolean, selisih_ppn bigint, ppn_beda boolean,
               faktur_setelah_invoice boolean, ada_selisih boolean)
LANGUAGE sql STABLE AS $$
  SELECT y.npwp_beda, y.selisih_dpp, y.dpp_beda, y.selisih_ppn, y.ppn_beda, y.setelah,
         (y.npwp_beda OR coalesce(y.dpp_beda, false) OR y.ppn_beda OR y.setelah)
    FROM (SELECT coalesce(f.npwp_penjual IS NOT NULL AND s.npwp IS NOT NULL AND f.npwp_penjual <> s.npwp
                   AND NOT (length(f.npwp_penjual) = 16 AND length(s.npwp) = 15 AND f.npwp_penjual = '0' || s.npwp), false) AS npwp_beda,
                 (f.dpp - x.dpp)::bigint AS selisih_dpp,
                 abs(f.dpp - x.dpp) > greatest(x.toleransi, 1) AS dpp_beda,
                 (f.ppn - x.ppn)::bigint AS selisih_ppn,
                 coalesce(abs(f.ppn - x.ppn) > greatest(x.toleransi, 1), false) AS ppn_beda,
                 coalesce(f.tanggal_faktur > x.tanggal_dokumen, false) AS setelah
            FROM faktur_masukan f
            CROSS JOIN LATERAL (
                SELECT b.supplier_id, b.dpp_nilai_lain AS dpp, b.ppn, b.tanggal_nota AS tanggal_dokumen,
                       (SELECT count(*) FROM baris_pembelian bp WHERE bp.pembelian_id = b.id) AS toleransi
                  FROM pembelian b WHERE b.id = f.pembelian_id
                UNION ALL
                SELECT o.supplier_id, NULL::bigint, o.ppn_tertera, o.tanggal_tagihan, 1::bigint
                  FROM pembagian_ongkir o WHERE o.id = f.pembagian_ongkir_id) x
            JOIN supplier s ON s.id = x.supplier_id
           WHERE f.id = p_faktur AND f.jenis = 'diterima') y
$$;

-- cek_faktur_masukan (4.6 [rev 3.48]): {versi: 1, faktur_masukan_id, hasil: 'cocok' | 'beda', catatan}. pemilik, or an
-- admin where the store's admin_penuh is on (_cek_senior_pembelian). A record, not a tax decision: it writes one
-- cek_faktur_masukan row (and its audit row) and changes no money, no dapat_dikreditkan and no PPN decision.
--   1. caller; 2. payload (MUATAN_TIDAK_VALID {kolom}; unknown keys are ignored, 4.3); 3. the store lock;
--   4. the faktur row, of this store (else DOKUMEN_TIDAK_DITEMUKAN {kolom: 'faktur_masukan_id'});
--   5. its document not reversed (PEMBELIAN_SUDAH_DIBALIK / PEMBAGIAN_ONGKIR_SUDAH_DIBALIK);
--   6. it is the document's standing 'diterima' row (_faktur_berlaku), else FAKTUR_SUDAH_DIGANTI {faktur_masukan_id,
--      faktur_berlaku_id} (cancelled, or replaced by a newer row);
--   7. the differences now (_selisih_faktur): catatan is required on 'beda', and on 'cocok' while ada_selisih
--      (ALASAN_WAJIB {kolom: 'catatan', ada_selisih});
--   8. the row, ada_selisih as seen in 7; the audit row.
-- [Builder decision] DOKUMEN_TIDAK_DITEMUKAN for a faktur row that is missing or of another store (Appendix A has no
-- faktur-row code; the same answer for both, so nothing tells of another store's rows).
CREATE OR REPLACE FUNCTION _aksi_cek_faktur_masukan(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_peran text; v_id_f uuid; v_hasil text; v_catatan text;
  v_f faktur_masukan; v_berlaku faktur_masukan; v_t jsonb; v_sel record; v_c cek_faktur_masukan;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);
  v_id_f := _m_uuid(m, 'faktur_masukan_id', true, 'faktur_masukan_id');
  v_hasil := _m_pilihan(m, 'hasil', true, 'hasil', ARRAY['cocok', 'beda']);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_f FROM faktur_masukan WHERE id = v_id_f AND toko_id = v_toko;
  IF NOT FOUND THEN
    PERFORM _tolak('DOKUMEN_TIDAK_DITEMUKAN', jsonb_build_object('kolom', 'faktur_masukan_id', 'faktur_masukan_id', v_id_f));
  END IF;
  v_t := _tagihan(v_toko, v_f.pembelian_id, v_f.pembagian_ongkir_id);
  IF (v_t ->> 'dibalik')::boolean THEN
    IF v_f.pembelian_id IS NOT NULL THEN PERFORM _tolak('PEMBELIAN_SUDAH_DIBALIK', jsonb_build_object('pembelian_id', v_f.pembelian_id));
    ELSE PERFORM _tolak('PEMBAGIAN_ONGKIR_SUDAH_DIBALIK', jsonb_build_object('pembagian_ongkir_id', v_f.pembagian_ongkir_id)); END IF;
  END IF;
  v_berlaku := _faktur_berlaku(v_f.pembelian_id, v_f.pembagian_ongkir_id);
  IF v_f.jenis <> 'diterima' OR v_berlaku.id IS DISTINCT FROM v_f.id THEN
    PERFORM _tolak('FAKTUR_SUDAH_DIGANTI', jsonb_build_object('faktur_masukan_id', v_f.id, 'faktur_berlaku_id', v_berlaku.id));
  END IF;
  SELECT * INTO v_sel FROM _selisih_faktur(v_f.id);
  IF v_catatan IS NULL AND (v_hasil = 'beda' OR v_sel.ada_selisih) THEN
    PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'catatan', 'ada_selisih', v_sel.ada_selisih));
  END IF;
  INSERT INTO cek_faktur_masukan (id, toko_id, faktur_masukan_id, hasil, catatan, ada_selisih, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, v_f.id, v_hasil, v_catatan, v_sel.ada_selisih, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid,
          (ctx ->> 'waktu')::timestamptz)
  RETURNING * INTO v_c;
  PERFORM _audit(ctx, v_toko, 'cek_faktur_masukan', v_c.id::text, NULL, to_jsonb(v_c));
  RETURN jsonb_build_object('data', jsonb_build_object(
    'cek_faktur_masukan', jsonb_build_object('id', v_c.id, 'faktur_masukan_id', v_c.faktur_masukan_id, 'hasil', v_c.hasil,
      'catatan', v_c.catatan, 'ada_selisih', v_c.ada_selisih),
    'selisih', jsonb_build_object('npwp_beda', v_sel.npwp_beda, 'selisih_dpp', v_sel.selisih_dpp, 'dpp_beda', v_sel.dpp_beda,
      'selisih_ppn', v_sel.selisih_ppn, 'ppn_beda', v_sel.ppn_beda, 'faktur_setelah_invoice', v_sel.faktur_setelah_invoice)));
END $$;
