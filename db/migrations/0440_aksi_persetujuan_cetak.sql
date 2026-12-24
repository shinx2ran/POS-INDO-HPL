-- 0440_aksi_persetujuan_cetak.sql: using an approval (_pakai_persetujuan, 4.5 "Approval use") and the print
-- list (minta_cetak, tandai_cetak, 4.5); asking for and deciding an approval (minta_persetujuan,
-- putuskan_persetujuan, 4.5, at the end of this file).
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx.

-- _pakai_persetujuan(ctx, p_id, p_jenis_aksi, p_nilai_banding): checks the approval p_id of store
-- ctx.toko_id and records its single use ('dipakai' row, kunci_pakai unique). Returns the 'dipakai' row id.
-- Order of the checks: the request exists in this store (PERSETUJUAN_TIDAK_DITEMUKAN); it is of this kind
-- (PERSETUJUAN_TIDAK_COCOK); it is decided (PERSETUJUAN_BELUM_DIPUTUSKAN; [rev 3.56] PERSETUJUAN_KEDALUWARSA
-- when it is past its time undecided, as it can never be decided then) and approved (PERSETUJUAN_DITOLAK);
-- not used yet (PERSETUJUAN_SUDAH_DIPAKAI); not expired at ctx.waktu (PERSETUJUAN_KEDALUWARSA); the value
-- now is not above the approved one (PERSETUJUAN_TIDAK_COCOK).
-- [Builder decision] A request of another kind is PERSETUJUAN_TIDAK_COCOK {jenis_aksi, diharapkan}, like a
-- value above the approved one {nilai_banding, disetujui}: both mean "this approval is not for this entry".
-- An approval of another store reads as not found, so no store ever uses the other's approval.
-- [Builder decision] kedaluwarsa_pada bounds the use too, not only the decision: an approval is for the
-- sale at the counter, not for later.
-- [rev 3.6] The 5-argument form also checks that the approval is for this entry (p_cocok, built by the
-- using action from what it is about to write), after the value check, each as PERSETUJUAN_TIDAK_COCOK:
--   nota_id        (key present) the nota the use concerns: the nota ended by koreksi_nota / batalkan_nota,
--                  or mengganti_nota_id for a cart approval (NULL for a new sale). It must equal the request's
--                  nota_id {nota_id, diharapkan}: an approval asked for nota A never ends or replaces nota B,
--                  and one asked for a Koreksi replacement is not used on another sale;
--   diskon         the nota discount, not above the approved rincian.jumlah {kolom 'diskon', nilai, disetujui};
--   ongkir         the delivery fee, not above the approved rincian.ongkir {kolom 'ongkir', ...};
--   tingkat_harga  equal to the approved rincian.tingkat_harga {kolom 'tingkat_harga', ...};
--   pelanggan_id   (tempo_lewat) equal to the approved rincian.pelanggan_id {kolom 'pelanggan_id', ...};
--   baris          (harga_manual) [{satuan_jual_id, harga}] of every line using it: the approved
--                  rincian.satuan_jual_id, at a price not below the approved rincian.harga {kolom 'harga', ...};
--   total_baru     (koreksi) the replacement total, not below the approved rincian.pengganti.total_tampil
--                  {kolom 'total_baru', ...}: the money back is never more than the approver saw.
-- [Builder decision] Reason: each of these options lowers the total, so nilai_banding alone never limits the
-- concession itself (review of the cashier core, decision 177). A request without the field (made before
-- this check) is not usable for that option.
-- [rev 3.7] Two more keys of p_cocok (decisions 182, 183):
--   kunci_perangkat (every cart kind) the envelope key the cart is saved under (ctx.kunci of simpan_nota, or of
--                  koreksi_nota for a replacement): it must equal the request's rincian.kunci_perangkat
--                  {kolom 'kunci_perangkat', ...}, so a cart approval is used only on the cart it was asked
--                  for; pelanggan_id is then compared for every cart kind (rincian.pelanggan_id, the Pelanggan
--                  umum when the request named none). A harga_manual approval covers one line only
--                  {kolom 'baris', nilai: the lines using it}.
--   uang_kembali   (koreksi, batalkan) the money that goes back at this use: batalkan _dibayar(old), koreksi
--                  greatest(0, _dibayar(old) - new total). When it is above 0 and the approval was decided by
--                  the requester or by the caller using it, and that approver is not pemilik of this store now,
--                  the use is PERSETUJUAN_SENDIRI_DILARANG {jenis_aksi, uang_kembali}: the self-approval rules
--                  of putuskan_persetujuan (decision 178) are judged again at use, because a payment taken
--                  after the decision (a tempo pelunasan) would otherwise be refunded from the drawer on the
--                  senior's own approval.
--                  [rev 3.7] (decision 189) Whoever decided it, uang_kembali is also never above the money back
--                  the approver saw, greatest(0, -nilai_selisih) of the request (Batalkan: _dibayar(old) at the
--                  request; Koreksi: _dibayar(old) - total_tampil): PERSETUJUAN_TIDAK_COCOK {kolom 'uang_kembali',
--                  nilai, disetujui}. A payment taken after the decision is not refunded on that approval; a new
--                  approval is asked. Checked after the self-approval rule above.
--   kas_keluar, batas_bebas  [rev 3.7] (catat_kas_keluar; decision 190) the amount and the store's
--                  batas_kas_keluar_bebas: an amount above the limit on an approval decided by its requester or by
--                  the caller using it, not pemilik of this store now, is PERSETUJUAN_SENDIRI_DILARANG {jenis_aksi,
--                  jumlah}: the "own kas_keluar above the limit" rule judged again at use, so a senior never takes
--                  out cash on an approval only they decided.
-- [rev 3.9] Keys of the two kinds built last (decisions 228, 229):
--   nomor_kertas, tanggal_kertas  (nota_kertas) equal to the request's rincian.nomor_kertas / tanggal_kertas
--                  {kolom, nilai, disetujui}: an approval of one paper nota never enters another number or date;
--   barang_id, arah, qty  (penyesuaian_stok) equal to the request's rincian (qty compared as numbers);
--   retur_toqoo    [rev 3.9] (penyesuaian_stok) equal to the request's rincian.retur_toqoo (false when the request
--                  has none): an approval of a plain tambah never posts a Toqoo return, nor the other way round;
--   oleh_pemilik   (penyesuaian_stok) the decider must be pemilik of this store at use, else
--                  PERSETUJUAN_SENDIRI_DILARANG {jenis_aksi, diputuskan_oleh} (4.5: "the approval must be
--                  decided by pemilik"; putuskan_persetujuan refuses any other approver, this is the last guard).
-- [rev 3.56] One more use of the pelanggan_id key:
--   pelanggan_id   (koreksi) the customer of the replacement nota, equal to the customer the approval was asked for
--                  {kolom 'pelanggan_id', nilai, disetujui}: minta_persetujuan stores it in rincian.pelanggan_id
--                  (rincian.pengganti.pelanggan_id, null meaning the Pelanggan umum; the old nota's own customer
--                  when the request's pengganti does not say). An approval asked for one customer never moves the
--                  nota, with its price tier and its debt, to another. The lines of the replacement stay unbound
--                  (the total and the money back are bound above). A request stored before this revision is for
--                  the Pelanggan umum, as the comparison reads a missing key: ask again.
CREATE OR REPLACE FUNCTION _pakai_persetujuan(ctx jsonb, p_id uuid, p_jenis_aksi text, p_nilai_banding bigint, p_cocok jsonb)
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE
  c_umum CONSTANT uuid := '00000000-0000-0000-0000-000000000001';
  v_toko uuid := (ctx ->> 'toko_id')::uuid;
  v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_m permintaan_persetujuan; v_p permintaan_persetujuan; v_id uuid := gen_random_uuid();
  v_r jsonb := jsonb_build_object('persetujuan_id', p_id); v_c jsonb := coalesce(p_cocok, '{}'::jsonb); v_x jsonb;
BEGIN
  SELECT * INTO v_m FROM permintaan_persetujuan WHERE id = p_id AND jenis_baris = 'minta' AND toko_id = v_toko;
  IF NOT FOUND THEN PERFORM _tolak('PERSETUJUAN_TIDAK_DITEMUKAN', v_r); END IF;
  IF v_m.jenis_aksi <> p_jenis_aksi THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('jenis_aksi', v_m.jenis_aksi, 'diharapkan', p_jenis_aksi));
  END IF;
  SELECT * INTO v_p FROM permintaan_persetujuan WHERE kunci_putusan = p_id;
  IF NOT FOUND THEN
    -- [rev 3.56] not decided and past its time: nobody can decide it any more (putuskan_persetujuan refuses it), so
    -- the answer is "expired" and the device asks again instead of waiting for a decision that cannot come
    IF v_waktu > v_m.kedaluwarsa_pada THEN
      PERFORM _tolak('PERSETUJUAN_KEDALUWARSA', v_r || jsonb_build_object('kedaluwarsa_pada', _iso(v_m.kedaluwarsa_pada)));
    END IF;
    PERFORM _tolak('PERSETUJUAN_BELUM_DIPUTUSKAN', v_r);
  END IF;
  IF v_p.keputusan <> 'disetujui' THEN PERFORM _tolak('PERSETUJUAN_DITOLAK', v_r || jsonb_build_object('catatan', v_p.catatan)); END IF;
  IF EXISTS (SELECT 1 FROM permintaan_persetujuan WHERE kunci_pakai = p_id) THEN PERFORM _tolak('PERSETUJUAN_SUDAH_DIPAKAI', v_r); END IF;
  IF v_waktu > v_m.kedaluwarsa_pada THEN
    PERFORM _tolak('PERSETUJUAN_KEDALUWARSA', v_r || jsonb_build_object('kedaluwarsa_pada', _iso(v_m.kedaluwarsa_pada)));
  END IF;
  IF p_nilai_banding > coalesce(v_m.nilai_banding, 0) THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('nilai_banding', p_nilai_banding, 'disetujui', v_m.nilai_banding));
  END IF;
  -- [rev 3.6] what was approved (see the header)
  IF v_c ? 'nota_id' AND v_m.nota_id IS DISTINCT FROM (v_c ->> 'nota_id')::uuid THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('nota_id', v_c -> 'nota_id', 'diharapkan', v_m.nota_id));
  END IF;
  IF v_c ? 'diskon' AND NOT coalesce((v_c ->> 'diskon')::bigint <= (v_m.rincian ->> 'jumlah')::bigint, false) THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'diskon', 'nilai', (v_c ->> 'diskon')::bigint,
      'disetujui', v_m.rincian -> 'jumlah'));
  END IF;
  IF v_c ? 'ongkir' AND NOT coalesce((v_c ->> 'ongkir')::bigint <= (v_m.rincian ->> 'ongkir')::bigint, false) THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'ongkir', 'nilai', (v_c ->> 'ongkir')::bigint,
      'disetujui', v_m.rincian -> 'ongkir'));
  END IF;
  IF v_c ? 'tingkat_harga' AND (v_c ->> 'tingkat_harga') IS DISTINCT FROM (v_m.rincian ->> 'tingkat_harga') THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'tingkat_harga', 'nilai', v_c -> 'tingkat_harga',
      'disetujui', v_m.rincian -> 'tingkat_harga'));
  END IF;
  -- [rev 3.7] the cart it was asked for (its save key), then its customer
  IF v_c ? 'kunci_perangkat' AND (v_c ->> 'kunci_perangkat') IS DISTINCT FROM (v_m.rincian ->> 'kunci_perangkat') THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'kunci_perangkat', 'nilai', v_c -> 'kunci_perangkat',
      'disetujui', v_m.rincian -> 'kunci_perangkat'));
  END IF;
  IF v_c ? 'pelanggan_id' AND (v_c ->> 'pelanggan_id') IS DISTINCT FROM coalesce(v_m.rincian ->> 'pelanggan_id', c_umum::text) THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'pelanggan_id', 'nilai', v_c -> 'pelanggan_id',
      'disetujui', coalesce(v_m.rincian -> 'pelanggan_id', to_jsonb(c_umum::text))));
  END IF;
  IF jsonb_array_length(coalesce(v_c -> 'baris', '[]'::jsonb)) > 1 THEN       -- [rev 3.7] one line per harga_manual approval
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'baris', 'nilai', v_c -> 'baris'));
  END IF;
  FOR v_x IN SELECT value FROM jsonb_array_elements(coalesce(v_c -> 'baris', '[]'::jsonb)) LOOP
    IF (v_x ->> 'satuan_jual_id') IS DISTINCT FROM (v_m.rincian ->> 'satuan_jual_id')
       OR NOT coalesce((v_x ->> 'harga')::bigint >= (v_m.rincian ->> 'harga')::bigint, false) THEN
      PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'harga', 'nilai', v_x,
        'disetujui', jsonb_build_object('satuan_jual_id', v_m.rincian -> 'satuan_jual_id', 'harga', v_m.rincian -> 'harga')));
    END IF;
  END LOOP;
  IF v_c ? 'total_baru' AND NOT coalesce((v_c ->> 'total_baru')::bigint >= (v_m.rincian -> 'pengganti' ->> 'total_tampil')::bigint, false) THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'total_baru', 'nilai', (v_c ->> 'total_baru')::bigint,
      'disetujui', v_m.rincian -> 'pengganti' -> 'total_tampil'));
  END IF;
  -- [rev 3.7] the self-approval rules again, at use (see the header)
  IF coalesce((v_c ->> 'uang_kembali')::bigint, 0) > 0 AND v_p.diputuskan_oleh IN (v_m.diminta_oleh, ctx ->> 'uid')
     AND _peran_di(v_p.diputuskan_oleh, v_toko) IS DISTINCT FROM 'pemilik' THEN
    PERFORM _tolak('PERSETUJUAN_SENDIRI_DILARANG', v_r || jsonb_build_object('jenis_aksi', v_m.jenis_aksi,
      'uang_kembali', (v_c ->> 'uang_kembali')::bigint));
  END IF;
  IF v_c ? 'kas_keluar' AND (v_c ->> 'kas_keluar')::bigint > coalesce((v_c ->> 'batas_bebas')::bigint, 0)
     AND v_p.diputuskan_oleh IN (v_m.diminta_oleh, ctx ->> 'uid') AND _peran_di(v_p.diputuskan_oleh, v_toko) IS DISTINCT FROM 'pemilik' THEN
    PERFORM _tolak('PERSETUJUAN_SENDIRI_DILARANG', v_r || jsonb_build_object('jenis_aksi', v_m.jenis_aksi,
      'jumlah', (v_c ->> 'kas_keluar')::bigint));
  END IF;
  -- [rev 3.7] (decision 189) no more money back than the approver saw, whoever decided it
  IF v_c ? 'uang_kembali' AND (v_c ->> 'uang_kembali')::bigint > greatest(0, -coalesce(v_m.nilai_selisih, 0)) THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'uang_kembali', 'nilai', (v_c ->> 'uang_kembali')::bigint,
      'disetujui', greatest(0, -coalesce(v_m.nilai_selisih, 0))));
  END IF;
  -- [rev 3.8] the purchase kinds (4.6): the document reversed, the payload a senior entered, the replacement
  IF v_c ? 'rujukan_id' AND v_m.rujukan_id IS DISTINCT FROM (v_c ->> 'rujukan_id')::uuid THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'rujukan_id', 'nilai', v_c -> 'rujukan_id',
      'disetujui', v_m.rujukan_id));
  END IF;
  IF v_c ? 'muatan' AND (v_c -> 'muatan') IS DISTINCT FROM (v_m.rincian - 'versi' - 'persetujuan_id') THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'muatan'));
  END IF;
  IF v_c ? 'pengganti' AND (v_c -> 'pengganti') IS DISTINCT FROM (v_m.rincian -> 'pengganti') THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'pengganti'));
  END IF;
  -- [rev 3.9] (decision 228) the paper nota approved: its number and the date written on the paper
  IF v_c ? 'nomor_kertas' AND (v_c ->> 'nomor_kertas') IS DISTINCT FROM (v_m.rincian ->> 'nomor_kertas') THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'nomor_kertas', 'nilai', v_c -> 'nomor_kertas',
      'disetujui', v_m.rincian -> 'nomor_kertas'));
  END IF;
  IF v_c ? 'tanggal_kertas' AND (v_c ->> 'tanggal_kertas') IS DISTINCT FROM (v_m.rincian ->> 'tanggal_kertas') THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'tanggal_kertas', 'nilai', v_c -> 'tanggal_kertas',
      'disetujui', v_m.rincian -> 'tanggal_kertas'));
  END IF;
  -- [rev 3.9] (decision 229) the stock adjustment approved: its item, direction and quantity (compared as numbers),
  -- decided by pemilik of this store now
  IF v_c ? 'barang_id' AND (v_c ->> 'barang_id') IS DISTINCT FROM (v_m.rincian ->> 'barang_id') THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'barang_id', 'nilai', v_c -> 'barang_id',
      'disetujui', v_m.rincian -> 'barang_id'));
  END IF;
  IF v_c ? 'arah' AND (v_c ->> 'arah') IS DISTINCT FROM (v_m.rincian ->> 'arah') THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'arah', 'nilai', v_c -> 'arah',
      'disetujui', v_m.rincian -> 'arah'));
  END IF;
  IF v_c ? 'qty' AND NOT coalesce((v_c ->> 'qty')::numeric = CASE WHEN coalesce(v_m.rincian ->> 'qty', '') ~ '^[0-9]{1,11}(\.[0-9]{1,3})?$'
                                                                  THEN (v_m.rincian ->> 'qty')::numeric END, false) THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'qty', 'nilai', v_c -> 'qty',
      'disetujui', v_m.rincian -> 'qty'));
  END IF;
  IF v_c ? 'retur_toqoo' AND (v_c -> 'retur_toqoo') IS DISTINCT FROM coalesce(v_m.rincian -> 'retur_toqoo', 'false'::jsonb) THEN
    PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', v_r || jsonb_build_object('kolom', 'retur_toqoo', 'nilai', v_c -> 'retur_toqoo',
      'disetujui', coalesce(v_m.rincian -> 'retur_toqoo', 'false'::jsonb)));
  END IF;
  IF coalesce((v_c ->> 'oleh_pemilik')::boolean, false) AND _peran_di(v_p.diputuskan_oleh, v_toko) IS DISTINCT FROM 'pemilik' THEN
    PERFORM _tolak('PERSETUJUAN_SENDIRI_DILARANG', v_r || jsonb_build_object('jenis_aksi', v_m.jenis_aksi,
      'diputuskan_oleh', v_p.diputuskan_oleh));
  END IF;
  INSERT INTO permintaan_persetujuan (id, toko_id, jenis_baris, permintaan_id, kunci_putusan, kunci_pakai, jenis_aksi, nota_id,
      rujukan_id, nilai_banding, nilai_selisih, alasan, rincian, diminta_oleh, kedaluwarsa_pada, keputusan, diputuskan_oleh,
      cara, catatan, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_toko, 'dipakai', p_id, NULL, p_id, v_m.jenis_aksi, v_m.nota_id,
      v_m.rujukan_id, p_nilai_banding, NULL, NULL, NULLIF(v_c, '{}'::jsonb), NULL, NULL, NULL, NULL,
      NULL, NULL, (ctx ->> 'permintaan_id')::uuid, v_waktu);
  RETURN v_id;
END $$;

-- The 4-argument form (spec 4.5): no entry binding. [rev 3.7] Nothing built uses it any more (catat_kas_keluar
-- passes kas_keluar and batas_bebas, decision 190); kept for the actions still to come and for Appendix B.
CREATE OR REPLACE FUNCTION _pakai_persetujuan(ctx jsonb, p_id uuid, p_jenis_aksi text, p_nilai_banding bigint)
RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  RETURN _pakai_persetujuan(ctx, p_id, p_jenis_aksi, p_nilai_banding, NULL::jsonb);
END $$;

-- minta_cetak (4.5): {jenis_dokumen, nota_id | pembayaran_id | sesi_kas_id, salinan, perangkat}.
-- [Builder decision] cetak_ulang is true for nota, kwitansi and ringkasan_kas: their first print request
-- comes with the saving action (simpan_nota, terima_pembayaran_tempo, tutup_sesi_kas) or the PC printed it
-- directly, so a request through minta_cetak is a reprint. daftar_harga has no saving action: false.
-- [Builder decision] A kwitansi is a 'pelunasan' payment (terima_pembayaran_tempo); any other payment is
-- DOKUMEN_TIDAK_DITEMUKAN. Exactly the key of the chosen kind is read; another document key is refused
-- (MUATAN_TIDAK_VALID), so the print list never points at two documents.
CREATE OR REPLACE FUNCTION _aksi_minta_cetak(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_jenis text; v_kunci text; v_dok uuid; v_salinan int; v_perangkat text; v_t toko; v_ada boolean;
  v_id uuid := gen_random_uuid(); v_a antrian_cetak;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_jenis := _m_pilihan(m, 'jenis_dokumen', true, 'jenis_dokumen', ARRAY['nota', 'kwitansi', 'ringkasan_kas', 'daftar_harga']);
  v_kunci := CASE v_jenis WHEN 'nota' THEN 'nota_id' WHEN 'kwitansi' THEN 'pembayaran_id' WHEN 'ringkasan_kas' THEN 'sesi_kas_id' END;
  IF v_kunci IS NOT NULL THEN v_dok := _m_uuid(m, v_kunci, true, v_kunci); END IF;
  IF (v_kunci IS DISTINCT FROM 'nota_id' AND _m_jenis(m, 'nota_id') IS NOT NULL)
     OR (v_kunci IS DISTINCT FROM 'pembayaran_id' AND _m_jenis(m, 'pembayaran_id') IS NOT NULL)
     OR (v_kunci IS DISTINCT FROM 'sesi_kas_id' AND _m_jenis(m, 'sesi_kas_id') IS NOT NULL) THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'jenis_dokumen'));
  END IF;
  v_salinan := _m_int(m, 'salinan', false, 'salinan', 1, 5);
  v_perangkat := _m_teks(m, 'perangkat', false, 'perangkat', 40);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  v_ada := CASE v_jenis
    -- [rev 3.32, decision 304] where the store's reports are the owner's only, a kasir or konsultan reprints only a
    -- nota they saved; another's reads as not found (the same answer as an unknown id).
    WHEN 'nota' THEN EXISTS (SELECT 1 FROM nota n WHERE n.id = v_dok AND n.toko_id = v_toko
        AND (NOT v_t.laporan_pemilik_saja OR n.kasir_uid = ctx ->> 'uid'
             OR coalesce(_peran_di(ctx ->> 'uid', v_toko), '') IN ('pemilik', 'kasir_senior')))
    WHEN 'kwitansi' THEN EXISTS (SELECT 1 FROM pembayaran WHERE id = v_dok AND toko_id = v_toko AND jenis = 'pelunasan')
    WHEN 'ringkasan_kas' THEN EXISTS (SELECT 1 FROM sesi_kas WHERE id = v_dok AND toko_id = v_toko AND ditutup_pada IS NOT NULL)
    ELSE true END;
  IF NOT v_ada THEN PERFORM _tolak('DOKUMEN_TIDAK_DITEMUKAN', jsonb_build_object('jenis_dokumen', v_jenis, v_kunci, v_dok)); END IF;
  INSERT INTO antrian_cetak (id, toko_id, jenis_dokumen, nota_id, pembayaran_id, sesi_kas_id, salinan, cetak_ulang,
      diminta_oleh, diminta_pada, perangkat, status, dicetak_pada, dicetak_oleh)
  VALUES (v_id, v_toko, v_jenis, CASE WHEN v_jenis = 'nota' THEN v_dok END, CASE WHEN v_jenis = 'kwitansi' THEN v_dok END,
      CASE WHEN v_jenis = 'ringkasan_kas' THEN v_dok END, coalesce(v_salinan, v_t.salinan_cetak), v_jenis <> 'daftar_harga',
      ctx ->> 'uid', v_waktu, v_perangkat, 'menunggu', NULL, NULL)
  RETURNING * INTO v_a;
  PERFORM _audit(ctx, v_toko, 'antrian_cetak', v_id::text, NULL, jsonb_build_object('jenis_dokumen', v_jenis, 'dokumen_id', v_dok));
  RETURN jsonb_build_object('data', jsonb_build_object('antrian_cetak', _json_baris(to_jsonb(v_a))), 'peringatan', '[]'::jsonb);
END $$;

-- tandai_cetak (4.5): {antrian_cetak_id, status: 'dicetak' | 'dibatalkan'}; once, while 'menunggu'.
-- [Builder decision] A cancelled request also records who cancelled it and when (dicetak_oleh,
-- dicetak_pada), so the print list shows who cleared it.
CREATE OR REPLACE FUNCTION _aksi_tandai_cetak(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_id uuid; v_status text; v_a antrian_cetak; v_baru antrian_cetak;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'antrian_cetak_id', true, 'antrian_cetak_id');
  v_status := _m_pilihan(m, 'status', true, 'status', ARRAY['dicetak', 'dibatalkan']);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_a FROM antrian_cetak WHERE id = v_id AND toko_id = v_toko FOR UPDATE;
  IF NOT FOUND THEN PERFORM _tolak('ANTRIAN_TIDAK_DITEMUKAN', jsonb_build_object('antrian_cetak_id', v_id)); END IF;
  IF v_a.status <> 'menunggu' THEN
    PERFORM _tolak('ANTRIAN_SUDAH_SELESAI', jsonb_build_object('status', v_a.status, 'dicetak_oleh', v_a.dicetak_oleh));
  END IF;
  UPDATE antrian_cetak SET status = v_status, dicetak_pada = v_waktu, dicetak_oleh = ctx ->> 'uid'
   WHERE id = v_id RETURNING * INTO v_baru;
  PERFORM _audit(ctx, v_toko, 'antrian_cetak', v_id::text, jsonb_build_object('status', v_a.status),
                 jsonb_build_object('status', v_status));
  RETURN jsonb_build_object('data', jsonb_build_object('antrian_cetak', _json_baris(to_jsonb(v_baru))), 'peringatan', '[]'::jsonb);
END $$;

-- minta_persetujuan (4.5): {jenis_aksi, nota_id, alasan, rincian}. The database computes nilai_banding (the
-- amount compared with the senior limit, 4.5 "The senior limit") and nilai_selisih from rincian; the device
-- never sends them. kedaluwarsa_pada = ctx.waktu + 30 minutes (2.3.24).
-- [Builder decision] What rincian must hold, per kind:
--   koreksi   nota_id required; rincian.pengganti = the replacement cart (a simpan_nota payload) with its
--             total_tampil. nilai_banding = greatest(old total, total_tampil); nilai_selisih = total_tampil -
--             _dibayar(old) (+ more to pay, - money back);
--   batalkan  nota_id required; nilai_banding = the nota total; nilai_selisih = -_dibayar(old);
--   harga_manual, diskon, ongkir, tingkat_murah, tempo_lewat  rincian.total_tampil = the cart total the
--             device shows (the same value simpan_nota checks at step 12); nilai_banding = it; nota_id
--             optional (the nota being corrected, when the cart is a Koreksi replacement); nilai_selisih:
--             diskon rincian.jumlah, else NULL. [rev 3.6] Each also names the figure it approves, required:
--             diskon rincian.jumlah (>= 1), ongkir rincian.ongkir, harga_manual rincian.satuan_jual_id and
--             rincian.harga, tingkat_murah rincian.tingkat_harga, tempo_lewat rincian.pelanggan_id
--             (MUATAN_TIDAK_VALID {kolom: 'rincian.<field>'}); the use compares them (_pakai_persetujuan);
--             [rev 3.7] and the cart it is for: rincian.kunci_perangkat (required: the envelope key the cart
--             will be saved under) and rincian.pelanggan_id (optional, NULL or absent = Pelanggan umum; required
--             for tempo_lewat), both stored canonical;
--   kas_keluar  rincian.jumlah; nilai_banding = it; no nota_id.
--   [rev 3.56] koreksi also stores rincian.pelanggan_id, the customer of the replacement (rincian.pengganti.pelanggan_id,
--             null = Pelanggan umum; the old nota's customer when pengganti has no such key; not a UUID is
--             MUATAN_TIDAK_VALID {kolom: 'rincian.pengganti.pelanggan_id'}); the use compares it.
--   [rev 3.56] tempo_lewat stores the database's own figures over whatever the device sent: rincian.saldo (the
--             customer's debt in this store today, without the nota named in nota_id), rincian.saldo_lewat (the part
--             past its due date, of every nota), rincian.limit (the limit of the customer's terms; 0 when the terms
--             do not allow tempo) and rincian.tempo_boleh. The approval page shows the figures it reads at that moment,
--             and these when the customer cannot be read; never the till's.
--   Taking the cart's total from the cart is safe for the senior limit: a total sent too high only puts the
--   request before a higher approver. [rev 3.6] It does not bound the concession (each lowers the total);
--   the figure named in rincian does, at use.
-- [rev 3.8] The purchase kinds (4.6, 4.8):
--   pembelian, pembagian_ongkir, bayar_supplier (the senior path): asked by kasir_senior (with
--             toko.pembelian_oleh_senior on, else PERAN_TIDAK_BOLEH {kolom: 'pembelian_oleh_senior'}) or
--             pemilik; rincian = the payload the senior will send, stored without versi and persetujuan_id
--             (the use compares the two whole, key 'muatan'); nilai_banding = rincian.total_tampil (pembelian)
--             or rincian.jumlah;
--   koreksi_pembelian, batalkan_pembelian, batalkan_pembagian_ongkir, batalkan_pembayaran_supplier: asked by
--             pemilik only (PERAN_TIDAK_BOLEH {jenis_aksi}); rujukan_id required, the document of this store,
--             not reversed (the *_TIDAK_DITEMUKAN / *_SUDAH_DIBALIK codes of its action); nilai_banding = its
--             total (Koreksi: greatest(old total, rincian.pengganti.total_tampil), rincian.pengganti required
--             and compared whole at use), the freight bill's jumlah, the payment's jumlah.
-- [rev 3.49] (decision 344) biaya (an office expense, catat_biaya): asked by pemilik, or by an admin where admin_penuh
--             (else PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'}); a kasir or kasir_senior PERAN_TIDAK_BOLEH {jenis_aksi};
--             rincian = the catat_biaya payload the admin will send, stored without versi and persetujuan_id (key
--             'muatan' at use); nilai_banding = rincian.jumlah; no nota_id, no rujukan_id; decided by pemilik only.
-- [rev 3.49] (decision 348) pindah_uang (a cashier's transfer from the drawer to the office cash above the free limit):
--             asked by kasir, kasir_senior or pemilik (the admin PERAN_TIDAK_BOLEH {jenis_aksi}, as every kind not its
--             own); the same shape as biaya: rincian = the pindah_uang payload the cashier will send, stored without
--             versi and persetujuan_id (key 'muatan' at use); nilai_banding = rincian.jumlah; no nota_id, no
--             rujukan_id; decided by pemilik only (a senior PERAN_TIDAK_BOLEH {jenis_aksi}, before the senior limit).
-- [rev 3.51] (decision 379) gaji (the payment of pay slips, bayar_gaji): asked by pemilik or by ANY admin of the store
--             (no admin_penuh check; a kasir, kasir_senior or konsultan PERAN_TIDAK_BOLEH {jenis_aksi}); rincian = the
--             bayar_gaji payload the admin will send, stored without versi and persetujuan_id (key 'muatan' at use):
--             slip_ids (_m_slip_ids, kolom 'rincian.slip_ids') and tempat ('kas' | 'rekening', kolom 'rincian.tempat');
--             the slips checked now as at the payment (_jumlah_slip_bayar: of this store, active, unpaid, total above
--             0) so the owner never approves a payment that cannot happen; nilai_banding = the sum of their totals (the
--             database's, never a typed figure); no nota_id, no rujukan_id; decided by pemilik only. One request covers
--             the whole batch (one PIN per store and payment).
-- [Builder decision] The kind whose using action is not built yet (pajak_surut) is refused
-- PERSETUJUAN_BELUM_DIDUKUNG {jenis_aksi}, so no approval is decided that nothing can use.
-- [rev 3.9] (decisions 228, 229) The two kinds of the last cashier-core actions:
--   nota_kertas       no nota_id (MUATAN_TIDAK_VALID); rincian total_tampil (nilai_banding: the paper nota's
--                     total, the senior limit of 4.5), nomor_kertas (1..40, trimmed), tanggal_kertas (a date),
--                     kunci_perangkat (the simpan_nota_kertas key) and pelanggan_id (null = Pelanggan umum),
--                     all compared at use;
--   penyesuaian_stok  no nota_id; rincian barang_id, arah ('tambah'|'kurang'), qty (base units, as _m_qty),
--                     [rev 3.9] retur_toqoo (a boolean, stored false when absent; true only with tambah);
--                     nilai_banding 0 (only pemilik decides it; cost stays with the owner); compared at use.
-- [Builder decision] A Koreksi or Batalkan of a nota that has already ended is refused NOTA_SUDAH_BERAKHIR
-- here too (the use would refuse it anyway). A blank alasan is ALASAN_WAJIB. No store lock: the row is new
-- and nothing it reads is changed by it.
CREATE OR REPLACE FUNCTION _aksi_minta_persetujuan(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  c_umum CONSTANT uuid := '00000000-0000-0000-0000-000000000001';
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_jenis text; v_nota_id uuid; v_alasan text; v_r jsonb; v_n nota; v_k kejadian_nota;
  v_banding bigint; v_selisih bigint; v_tampil bigint; v_id uuid := gen_random_uuid(); v_sampai timestamptz;
  v_peran text; v_plg uuid; v_boleh boolean; v_limit bigint;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  -- [rev 3.16] harga_manual is no longer required by any save (decision 286); asking for one stays possible
  v_jenis := _m_pilihan(m, 'jenis_aksi', true, 'jenis_aksi', ARRAY['koreksi', 'batalkan', 'harga_manual', 'diskon', 'ongkir',
    'tingkat_murah', 'tempo_lewat', 'kas_keluar', 'nota_kertas', 'penyesuaian_stok', 'koreksi_pembelian', 'batalkan_pembelian',
    'batalkan_pembagian_ongkir', 'batalkan_pembayaran_supplier', 'pembelian', 'pembagian_ongkir', 'bayar_supplier', 'pajak_surut',
    'biaya', 'pindah_uang',   -- [rev 3.49] decisions 344, 348
    'gaji']);   -- [rev 3.51] decision 379
  IF v_jenis = 'pajak_surut' THEN
    PERFORM _tolak('PERSETUJUAN_BELUM_DIDUKUNG', jsonb_build_object('jenis_aksi', v_jenis));
  END IF;
  -- [rev 3.47] (decision 330) an admin asks only for the approvals of its own purchase path; [rev 3.49] and of its
  -- office expenses (decision 344)
  -- [rev 3.51] and of its payroll payment (decision 379)
  IF v_peran = 'admin' AND v_jenis NOT IN ('pembelian', 'pembagian_ongkir', 'bayar_supplier', 'biaya', 'gaji') THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('jenis_aksi', v_jenis, 'peran', v_peran, 'toko_id', v_toko));
  END IF;
  IF v_jenis IN ('pembelian', 'pembagian_ongkir', 'bayar_supplier', 'koreksi_pembelian', 'batalkan_pembelian',
                 'batalkan_pembagian_ongkir', 'batalkan_pembayaran_supplier', 'biaya', 'pindah_uang',   -- 'pindah_uang': decision 348
                 'gaji') THEN   -- [rev 3.51] decision 379
    RETURN _minta_persetujuan_pembelian(ctx, m, v_peran, v_jenis);
  END IF;
  v_nota_id := _m_uuid(m, 'nota_id', v_jenis IN ('koreksi', 'batalkan'), 'nota_id');
  IF v_jenis IN ('kas_keluar', 'nota_kertas', 'penyesuaian_stok') AND v_nota_id IS NOT NULL THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'nota_id'));
  END IF;
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  v_r := coalesce(m -> 'rincian', '{}'::jsonb);
  IF jsonb_typeof(v_r) = 'null' THEN v_r := '{}'::jsonb; END IF;
  IF jsonb_typeof(v_r) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'rincian')); END IF;
  IF v_jenis = 'koreksi' THEN
    IF _m_jenis(v_r, 'pengganti') IS DISTINCT FROM 'object' THEN
      PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'rincian.pengganti'));
    END IF;
    v_tampil := _m_uang(v_r -> 'pengganti', 'total_tampil', true, 'rincian.pengganti.total_tampil', 1, 9000000000000);
  ELSIF v_jenis = 'kas_keluar' THEN
    v_tampil := _m_uang(v_r, 'jumlah', true, 'rincian.jumlah', 1, 9000000000000);
  ELSIF v_jenis NOT IN ('batalkan', 'penyesuaian_stok') THEN
    v_tampil := _m_uang(v_r, 'total_tampil', true, 'rincian.total_tampil', 1, 9000000000000);
  END IF;
  IF v_nota_id IS NOT NULL THEN
    SELECT * INTO v_n FROM nota WHERE id = v_nota_id AND toko_id = v_toko;
    IF NOT FOUND THEN PERFORM _tolak('NOTA_TIDAK_DITEMUKAN', jsonb_build_object('nota_id', v_nota_id)); END IF;
    SELECT * INTO v_k FROM kejadian_nota WHERE nota_akhir = v_nota_id;
    IF FOUND THEN
      PERFORM _tolak('NOTA_SUDAH_BERAKHIR', jsonb_build_object('nota_id', v_nota_id, 'nomor', v_n.nomor, 'jenis', v_k.jenis,
        'nota_pengganti_id', v_k.nota_pengganti_id));
    END IF;
  END IF;
  CASE v_jenis
    WHEN 'koreksi' THEN v_banding := greatest(v_n.total, v_tampil); v_selisih := v_tampil - _dibayar(v_n.id);
    WHEN 'batalkan' THEN v_banding := v_n.total; v_selisih := -_dibayar(v_n.id);
    WHEN 'diskon' THEN v_banding := v_tampil;
      v_selisih := _m_uang(v_r, 'jumlah', true, 'rincian.jumlah', 1, 9000000000000);
    WHEN 'penyesuaian_stok' THEN v_banding := 0; v_selisih := NULL;
    ELSE v_banding := v_tampil; v_selisih := NULL;
  END CASE;
  -- [rev 3.6] the figure each cart kind approves, compared when it is used (_pakai_persetujuan)
  CASE v_jenis
    WHEN 'ongkir' THEN PERFORM _m_uang(v_r, 'ongkir', true, 'rincian.ongkir', 0, 100000000);
    WHEN 'harga_manual' THEN
      PERFORM _m_uuid(v_r, 'satuan_jual_id', true, 'rincian.satuan_jual_id');
      PERFORM _m_uang(v_r, 'harga', true, 'rincian.harga', 0, 9000000000000);
    WHEN 'tingkat_murah' THEN PERFORM _m_pilihan(v_r, 'tingkat_harga', true, 'rincian.tingkat_harga', ARRAY['standar', 'tukang', 'langganan']);
    -- [rev 3.56] the debt and the limit the approver is shown are the database's own, read now: whatever the till sent
    -- in saldo, saldo_lewat, limit and tempo_boleh is overwritten. Read as the save reads them (0400 step 5 and the tempo
    -- rules): the nota being replaced (a Koreksi names it in nota_id) left out of the debt but not of the overdue part,
    -- and a limit only when the customer's terms of this store allow tempo (else 0 and tempo_boleh false). No lock:
    -- these figures inform the approver. The save does not judge terms, overdue or limit again once this approval is
    -- attached (4.5): the approval covers its cart and customer for its 30 minutes, also if the debt grows meanwhile.
    WHEN 'tempo_lewat' THEN
      v_plg := _m_uuid(v_r, 'pelanggan_id', true, 'rincian.pelanggan_id');
      SELECT s.tempo_boleh AND s.limit_tempo IS NOT NULL AND s.lama_tempo_hari IS NOT NULL, s.limit_tempo INTO v_boleh, v_limit
        FROM syarat_pelanggan_toko s WHERE s.pelanggan_id = v_plg AND s.toko_id = v_toko;
      v_boleh := coalesce(v_boleh, false);
      v_r := v_r || jsonb_build_object(
        'saldo', (SELECT x.saldo FROM _saldo_tempo(v_toko, v_plg, (ctx ->> 'tanggal')::date, v_nota_id) x),
        'saldo_lewat', (SELECT x.saldo_lewat FROM _saldo_tempo(v_toko, v_plg, (ctx ->> 'tanggal')::date) x),
        'limit', CASE WHEN v_boleh THEN v_limit ELSE 0 END,
        'tempo_boleh', v_boleh);
    -- [rev 3.56] the Koreksi: the customer of the replacement, stored in canonical form and compared when the approval is
    -- used (koreksi_nota), so an approval asked for one customer never moves the nota to another. A request whose
    -- pengganti does not say (no pelanggan_id key) is for the old nota's own customer; null is the walk-in customer.
    WHEN 'koreksi' THEN
      v_r := v_r || jsonb_build_object('pelanggan_id', CASE WHEN (v_r -> 'pengganti') ? 'pelanggan_id'
        THEN coalesce(_m_uuid(v_r -> 'pengganti', 'pelanggan_id', false, 'rincian.pengganti.pelanggan_id'), c_umum)
        ELSE v_n.pelanggan_id END);
    -- [rev 3.9] (decision 228) the paper nota: its number and paper date, stored in canonical form
    WHEN 'nota_kertas' THEN
      v_r := v_r || jsonb_build_object('nomor_kertas', _m_teks(v_r, 'nomor_kertas', true, 'rincian.nomor_kertas', 40),
        'tanggal_kertas', _m_tanggal(v_r, 'tanggal_kertas', true, 'rincian.tanggal_kertas'));
    -- [rev 3.9] (decision 229) the stock adjustment: item, direction and quantity in base units
    WHEN 'penyesuaian_stok' THEN
      v_r := v_r || jsonb_build_object('barang_id', _m_uuid(v_r, 'barang_id', true, 'rincian.barang_id'),
        'arah', _m_pilihan(v_r, 'arah', true, 'rincian.arah', ARRAY['tambah', 'kurang']),
        'qty', _m_qty(v_r, 'qty', 'rincian.qty')::text,
        'retur_toqoo', _m_bool(v_r, 'retur_toqoo', 'rincian.retur_toqoo', false));
      IF (v_r ->> 'retur_toqoo')::boolean AND v_r ->> 'arah' <> 'tambah' THEN
        PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'rincian.retur_toqoo'));
      END IF;
    ELSE NULL;
  END CASE;
  -- [rev 3.7] the cart it is asked for: its save key and its customer, stored in canonical form (decision 182)
  IF v_jenis IN ('harga_manual', 'diskon', 'ongkir', 'tingkat_murah', 'tempo_lewat', 'nota_kertas') THEN
    v_r := v_r || jsonb_build_object('kunci_perangkat', _m_uuid(v_r, 'kunci_perangkat', true, 'rincian.kunci_perangkat'),
      'pelanggan_id', coalesce(_m_uuid(v_r, 'pelanggan_id', false, 'rincian.pelanggan_id'), c_umum));
  END IF;
  v_sampai := v_waktu + interval '30 minutes';
  INSERT INTO permintaan_persetujuan (id, toko_id, jenis_baris, permintaan_id, kunci_putusan, kunci_pakai, jenis_aksi, nota_id,
      rujukan_id, nilai_banding, nilai_selisih, alasan, rincian, diminta_oleh, kedaluwarsa_pada, keputusan, diputuskan_oleh,
      cara, catatan, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_toko, 'minta', NULL, NULL, NULL, v_jenis, v_nota_id,
      NULL, v_banding, v_selisih, v_alasan, v_r, ctx ->> 'uid', v_sampai, NULL, NULL,
      NULL, NULL, (ctx ->> 'permintaan_id')::uuid, v_waktu);
  PERFORM _audit(ctx, v_toko, 'permintaan_persetujuan', v_id::text, NULL, jsonb_build_object('jenis_baris', 'minta',
    'jenis_aksi', v_jenis, 'nota_id', v_nota_id, 'nilai_banding', v_banding, 'nilai_selisih', v_selisih, 'alasan', v_alasan));
  RETURN jsonb_build_object('data', jsonb_build_object('permintaan_persetujuan', jsonb_build_object('id', v_id,
      'jenis_aksi', v_jenis, 'kedaluwarsa_pada', _iso(v_sampai), 'nilai_banding', v_banding, 'nilai_selisih', v_selisih)),
    'peringatan', '[]'::jsonb);
END $$;

-- putuskan_persetujuan (4.5): {permintaan_id, keputusan, cara, catatan}, jalur S (the PIN function, after it
-- checked the approver's PIN at the till or the approver signed in on the phone) or T. The approver is ctx.uid.
-- Checks, in order: the request of this store (PERSETUJUAN_TIDAK_DITEMUKAN); not decided yet
-- (PERSETUJUAN_SUDAH_DIPUTUSKAN); not expired (PERSETUJUAN_KEDALUWARSA); the kinds only pemilik decides
-- (PERAN_TIDAK_BOLEH {jenis_aksi}); then, for an approval: catatan for tempo_lewat (ALASAN_WAJIB); the senior
-- limit (BATAS_PERSETUJUAN_LEWAT); the self-approval rules (PERSETUJUAN_SENDIRI_DILARANG).
-- [Builder decision] The senior limit and the self-approval rules bind an approval only: a refusal lets
-- nothing through, and the cashier may ask again.
-- [Builder decision] A senior's "own kas_keluar above the limit" is above batas_kas_keluar_bebas (every
-- kas_keluar approval is, since below it none is needed).
-- [rev 3.6] A senior's own Batalkan is barred when anything was paid on the nota (_dibayar > 0, which counts
-- the 'pindahan' rows a Koreksi replacement carries), and a senior's own Koreksi when money goes back
-- (nilai_selisih < 0). Reason: the refund method is chosen only at batalkan_nota / koreksi_nota, so a nota
-- paid by transfer, or the -K replacement of a cash nota (its only row is 'pindahan'), could otherwise be
-- refunded in tunai from the drawer on the senior's own approval (review of the cashier core). A senior may
-- still approve their own Batalkan of an unpaid nota and their own Koreksi that takes no money back.
-- [Builder decision] A self-approval must be cara 'pin_di_kasir' (decision 22: "self-approval after the
-- PIN"): one from the phone (cara 'ponsel') is PERSETUJUAN_SENDIRI_DILARANG {cara}. Reason: a till left
-- signed in by a senior must not approve its own requests without the PIN.
CREATE OR REPLACE FUNCTION _aksi_putuskan_persetujuan(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_peran text; v_pid uuid; v_keputusan text; v_cara text; v_catatan text;
  v_m permintaan_persetujuan; v_p permintaan_persetujuan; v_t toko; v_sendiri boolean; v_id uuid := gen_random_uuid();
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_pid := _m_uuid(m, 'permintaan_id', true, 'permintaan_id');
  v_keputusan := _m_pilihan(m, 'keputusan', true, 'keputusan', ARRAY['disetujui', 'ditolak']);
  v_cara := _m_pilihan(m, 'cara', true, 'cara', ARRAY['pin_di_kasir', 'ponsel']);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_m FROM permintaan_persetujuan WHERE id = v_pid AND jenis_baris = 'minta' AND toko_id = v_toko;
  IF NOT FOUND THEN PERFORM _tolak('PERSETUJUAN_TIDAK_DITEMUKAN', jsonb_build_object('persetujuan_id', v_pid)); END IF;
  SELECT * INTO v_p FROM permintaan_persetujuan WHERE kunci_putusan = v_pid;
  IF FOUND THEN
    PERFORM _tolak('PERSETUJUAN_SUDAH_DIPUTUSKAN', jsonb_build_object('persetujuan_id', v_pid, 'keputusan', v_p.keputusan,
      'diputuskan_oleh', v_p.diputuskan_oleh));
  END IF;
  IF v_waktu > v_m.kedaluwarsa_pada THEN
    PERFORM _tolak('PERSETUJUAN_KEDALUWARSA', jsonb_build_object('persetujuan_id', v_pid, 'kedaluwarsa_pada', _iso(v_m.kedaluwarsa_pada)));
  END IF;
  IF v_m.jenis_aksi IN ('koreksi_pembelian', 'batalkan_pembelian', 'batalkan_pembagian_ongkir', 'batalkan_pembayaran_supplier',
                        'pembelian', 'pembagian_ongkir', 'bayar_supplier', 'pajak_surut',
                        'biaya', 'pindah_uang',   -- [rev 3.49] 'biaya' decision 344, 'pindah_uang' 348
                        'gaji') AND v_peran <> 'pemilik' THEN   -- [rev 3.51] decision 379
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('jenis_aksi', v_m.jenis_aksi, 'peran', v_peran, 'toko_id', v_toko));
  END IF;
  v_sendiri := (ctx ->> 'uid') = v_m.diminta_oleh;
  IF v_keputusan = 'disetujui' THEN
    IF v_m.jenis_aksi = 'tempo_lewat' AND v_catatan IS NULL THEN
      PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'catatan'));
    END IF;
    SELECT * INTO v_t FROM toko WHERE id = v_toko;
    IF v_peran = 'kasir_senior' AND coalesce(v_m.nilai_banding, 0) > v_t.batas_persetujuan_senior THEN
      PERFORM _tolak('BATAS_PERSETUJUAN_LEWAT', jsonb_build_object('nilai_banding', v_m.nilai_banding,
        'batas', v_t.batas_persetujuan_senior));
    END IF;
    IF v_m.jenis_aksi = 'penyesuaian_stok' AND v_peran <> 'pemilik' THEN
      PERFORM _tolak('PERSETUJUAN_SENDIRI_DILARANG', jsonb_build_object('jenis_aksi', v_m.jenis_aksi));
    END IF;
    IF v_sendiri AND v_peran = 'kasir_senior' AND (
         (v_m.jenis_aksi = 'batalkan' AND _dibayar(v_m.nota_id) > 0)
      OR (v_m.jenis_aksi = 'koreksi' AND coalesce(v_m.nilai_selisih, 0) < 0)
      OR (v_m.jenis_aksi = 'kas_keluar' AND coalesce(v_m.nilai_banding, 0) > v_t.batas_kas_keluar_bebas)) THEN
      PERFORM _tolak('PERSETUJUAN_SENDIRI_DILARANG', jsonb_build_object('jenis_aksi', v_m.jenis_aksi));
    END IF;
    IF v_sendiri AND v_cara = 'ponsel' THEN
      PERFORM _tolak('PERSETUJUAN_SENDIRI_DILARANG', jsonb_build_object('jenis_aksi', v_m.jenis_aksi, 'cara', v_cara));
    END IF;
  END IF;
  INSERT INTO permintaan_persetujuan (id, toko_id, jenis_baris, permintaan_id, kunci_putusan, kunci_pakai, jenis_aksi, nota_id,
      rujukan_id, nilai_banding, nilai_selisih, alasan, rincian, diminta_oleh, kedaluwarsa_pada, keputusan, diputuskan_oleh,
      cara, catatan, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_toko, 'putusan', v_pid, v_pid, NULL, v_m.jenis_aksi, v_m.nota_id,
      v_m.rujukan_id, v_m.nilai_banding, NULL, NULL, NULL, NULL, NULL, v_keputusan, ctx ->> 'uid',
      v_cara, v_catatan, (ctx ->> 'permintaan_id')::uuid, v_waktu);
  PERFORM _audit(ctx, v_toko, 'permintaan_persetujuan', v_id::text, NULL, jsonb_build_object('jenis_baris', 'putusan',
    'permintaan_id', v_pid, 'jenis_aksi', v_m.jenis_aksi, 'keputusan', v_keputusan, 'cara', v_cara, 'sendiri', v_sendiri,
    'nilai_banding', v_m.nilai_banding));
  RETURN jsonb_build_object('data', jsonb_build_object('putusan', jsonb_build_object('id', v_id, 'permintaan_id', v_pid,
      'keputusan', v_keputusan, 'sendiri', v_sendiri)), 'peringatan', '[]'::jsonb);
END $$;

-- minta_persetujuan for the purchase kinds [rev 3.8] (see the header of _aksi_minta_persetujuan); [rev 3.49] and for
-- 'biaya', the admin's office expense (decision 344): the same shape as bayar_supplier, but never a senior's; and for
-- 'pindah_uang', a cashier's transfer from the drawer to the office cash (decision 348): the same shape as 'biaya',
-- asked by kasir, kasir_senior or pemilik; [rev 3.51] and for 'gaji', the payroll payment (decision 379): asked by
-- pemilik or any admin, rincian = the bayar_gaji payload, nilai_banding = the sum of the slips' totals.
CREATE OR REPLACE FUNCTION _minta_persetujuan_pembelian(ctx jsonb, m jsonb, p_peran text, p_jenis text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_alasan text; v_r jsonb; v_rujukan uuid; v_banding bigint; v_id uuid := gen_random_uuid(); v_sampai timestamptz;
  v_total bigint; v_dibalik boolean;
BEGIN
  IF p_jenis = 'biaya' THEN                                          -- [rev 3.49] decision 344
    IF p_peran NOT IN ('pemilik', 'admin') THEN
      PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('jenis_aksi', p_jenis, 'peran', p_peran, 'toko_id', v_toko));
    END IF;
    PERFORM _cek_senior_pembelian(ctx, p_peran);
  ELSIF p_jenis = 'gaji' THEN                                        -- [rev 3.51] decision 379: no admin_penuh check
    IF p_peran NOT IN ('pemilik', 'admin') THEN
      PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('jenis_aksi', p_jenis, 'peran', p_peran, 'toko_id', v_toko));
    END IF;
  ELSIF p_jenis = 'pindah_uang' THEN                                 -- [rev 3.49] decision 348
    IF p_peran NOT IN ('kasir', 'kasir_senior', 'pemilik') THEN
      PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('jenis_aksi', p_jenis, 'peran', p_peran, 'toko_id', v_toko));
    END IF;
  ELSIF p_jenis IN ('pembelian', 'pembagian_ongkir', 'bayar_supplier') THEN
    IF p_peran = 'kasir' THEN
      PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('jenis_aksi', p_jenis, 'peran', p_peran, 'toko_id', v_toko));
    END IF;
    PERFORM _cek_senior_pembelian(ctx, p_peran);
  ELSIF p_peran <> 'pemilik' THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('jenis_aksi', p_jenis, 'peran', p_peran, 'toko_id', v_toko));
  END IF;
  IF _m_jenis(m, 'nota_id') IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'nota_id')); END IF;
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  IF _m_jenis(m, 'rincian') IS DISTINCT FROM 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'rincian')); END IF;
  v_r := m -> 'rincian';
  v_rujukan := _m_uuid(m, 'rujukan_id', p_jenis NOT IN ('pembelian', 'pembagian_ongkir', 'bayar_supplier', 'biaya', 'pindah_uang', 'gaji'), 'rujukan_id');
  CASE p_jenis
    WHEN 'pembelian' THEN
      IF v_rujukan IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'rujukan_id')); END IF;
      v_banding := _m_uang(v_r, 'total_tampil', true, 'rincian.total_tampil', 1, 9000000000000);
      v_r := v_r - 'versi' - 'persetujuan_id';
    WHEN 'pembagian_ongkir', 'bayar_supplier', 'biaya', 'pindah_uang' THEN   -- 'pindah_uang': [rev 3.49] decision 348
      IF v_rujukan IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'rujukan_id')); END IF;
      v_banding := _m_uang(v_r, 'jumlah', true, 'rincian.jumlah', 1, 9000000000000);
      v_r := v_r - 'versi' - 'persetujuan_id';
    WHEN 'gaji' THEN                                                 -- [rev 3.51] decision 379
      IF v_rujukan IS NOT NULL THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'rujukan_id')); END IF;
      v_r := v_r - 'versi' - 'persetujuan_id';
      PERFORM _m_pilihan(v_r, 'tempat', true, 'rincian.tempat', ARRAY['kas', 'rekening']);
      v_banding := _jumlah_slip_bayar(v_toko, _m_slip_ids(v_r, 'slip_ids', 'rincian.slip_ids'), 'rincian.slip_ids');
    WHEN 'koreksi_pembelian', 'batalkan_pembelian' THEN
      SELECT b.total, EXISTS (SELECT 1 FROM pembelian x WHERE x.membalik_pembelian_id = b.id) INTO v_total, v_dibalik
        FROM pembelian b WHERE b.id = v_rujukan AND b.toko_id = v_toko AND b.jenis = 'pembelian';
      IF NOT FOUND THEN PERFORM _tolak('PEMBELIAN_TIDAK_DITEMUKAN', jsonb_build_object('pembelian_id', v_rujukan)); END IF;
      IF v_dibalik THEN PERFORM _tolak('PEMBELIAN_SUDAH_DIBALIK', jsonb_build_object('pembelian_id', v_rujukan)); END IF;
      v_banding := v_total;
      IF p_jenis = 'koreksi_pembelian' THEN
        IF _m_jenis(v_r, 'pengganti') IS DISTINCT FROM 'object' THEN
          PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'rincian.pengganti'));
        END IF;
        v_banding := greatest(v_total, _m_uang(v_r -> 'pengganti', 'total_tampil', true, 'rincian.pengganti.total_tampil', 0, 9000000000000));
      END IF;
    WHEN 'batalkan_pembagian_ongkir' THEN
      SELECT o.jumlah, EXISTS (SELECT 1 FROM pembagian_ongkir x WHERE x.membalik_pembagian_id = o.id) INTO v_total, v_dibalik
        FROM pembagian_ongkir o WHERE o.id = v_rujukan AND o.toko_id = v_toko AND o.jenis = 'ongkir';
      IF NOT FOUND THEN PERFORM _tolak('PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN', jsonb_build_object('pembagian_ongkir_id', v_rujukan)); END IF;
      IF v_dibalik THEN PERFORM _tolak('PEMBAGIAN_ONGKIR_SUDAH_DIBALIK', jsonb_build_object('pembagian_ongkir_id', v_rujukan)); END IF;
      v_banding := v_total;
    ELSE -- batalkan_pembayaran_supplier
      SELECT p.jumlah, EXISTS (SELECT 1 FROM pembayaran_supplier x WHERE x.membalik_pembayaran_id = p.id) INTO v_total, v_dibalik
        FROM pembayaran_supplier p WHERE p.id = v_rujukan AND p.toko_id = v_toko AND p.jenis = 'bayar';
      IF NOT FOUND THEN PERFORM _tolak('PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN', jsonb_build_object('pembayaran_supplier_id', v_rujukan)); END IF;
      IF v_dibalik THEN PERFORM _tolak('PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK', jsonb_build_object('pembayaran_supplier_id', v_rujukan)); END IF;
      v_banding := v_total;
  END CASE;
  v_sampai := v_waktu + interval '30 minutes';
  INSERT INTO permintaan_persetujuan (id, toko_id, jenis_baris, permintaan_id, kunci_putusan, kunci_pakai, jenis_aksi, nota_id,
      rujukan_id, nilai_banding, nilai_selisih, alasan, rincian, diminta_oleh, kedaluwarsa_pada, keputusan, diputuskan_oleh,
      cara, catatan, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_toko, 'minta', NULL, NULL, NULL, p_jenis, NULL,
      v_rujukan, v_banding, NULL, v_alasan, v_r, ctx ->> 'uid', v_sampai, NULL, NULL,
      NULL, NULL, (ctx ->> 'permintaan_id')::uuid, v_waktu);
  PERFORM _audit(ctx, v_toko, 'permintaan_persetujuan', v_id::text, NULL, jsonb_build_object('jenis_baris', 'minta',
    'jenis_aksi', p_jenis, 'rujukan_id', v_rujukan, 'nilai_banding', v_banding, 'alasan', v_alasan));
  RETURN jsonb_build_object('data', jsonb_build_object('permintaan_persetujuan', jsonb_build_object('id', v_id,
      'jenis_aksi', p_jenis, 'kedaluwarsa_pada', _iso(v_sampai), 'nilai_banding', v_banding, 'nilai_selisih', NULL,
      'rujukan_id', v_rujukan)),
    'peringatan', '[]'::jsonb);
END $$;
