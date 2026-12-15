-- 0465_aksi_po.sql: the purchase order of the admin back office (spec 2.3.49-2.3.51, 4.6 "Purchase order", 8.4 VPo
-- and VPoBaris; [rev 3.50] decisions 352-357; owner, 15 Dec 2026: the owner approves each PO from the phone, a
-- realisation that matches its PO needs no further approval, a difference does).
--   _diterima_po_baris  what an approved PO line has received: its linked lines of ACTIVE purchases (writer allowlist)
--   _status_po          the PO's status, the one definition used by every action and by the views (writer allowlist)
--   _nomor_po_berikut   the next number '<awalan_nota>-PO-<YYMM>-<n>' of a store and month (under the store lock)
--   _aksi_simpan_po, _aksi_putuskan_po, _aksi_batalkan_po, _aksi_tutup_po   the four bodies
-- Row rules are _cek_pesanan_pembelian, _cek_baris_pesanan_pembelian, _cek_kejadian_po (0040; also the PO links of
-- pembelian and baris_pembelian), guards in 0030, public entries and dispatch in 0300. The realisation (simpan_pembelian
-- with po_id and po_baris_id) is in 0450.
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx.

-- What a PO line has received (decision 353): the sum of qty_dasar over the purchase lines linked to it (po_baris_id)
-- whose purchase is ACTIVE: jenis 'pembelian' with no reversal row pointing at it, and that base quantity in the unit
-- ordered, divided by the PO line's own isi ([rev 3.50] decision 360: the unit's isi may have changed since the PO, so a
-- linked line's qty, in the unit's isi of its day, is not summed). A purchase replaced by a Koreksi is reversed first, so
-- a correction or a reversal gives the quantity back. One row always (0 when nothing).
-- STABLE, SECURITY INVOKER, read-only, no lock: on the writer's allowlist (4.1) because VPoBaris calls it.
CREATE OR REPLACE FUNCTION _diterima_po_baris(p_baris uuid)
RETURNS TABLE (qty_diterima numeric, qty_dasar_diterima numeric)
LANGUAGE sql STABLE AS $$
  SELECT coalesce(x.d / o.isi, 0)::numeric, coalesce(x.d, 0)::numeric
    FROM (SELECT sum(bp.qty_dasar) AS d
            FROM baris_pembelian bp
            JOIN pembelian b ON b.id = bp.pembelian_id
           WHERE bp.po_baris_id = p_baris AND b.jenis = 'pembelian'
             AND NOT EXISTS (SELECT 1 FROM pembelian r WHERE r.membalik_pembelian_id = b.id)) x
    LEFT JOIN baris_pesanan_pembelian o ON o.id = p_baris
$$;

-- The status of a PO (decision 353), computed, never stored:
--   the ending row's kind when there is one ('ditolak' | 'dibatalkan' | 'ditutup'); else
--   'menunggu'  no 'disetujui' row (waiting for the owner);
--   'selesai'   approved, and every line has received at least its ordered base quantity (_diterima_po_baris);
--   'disetujui' approved and open.
-- A reversed receipt gives its quantity back, so 'selesai' can return to 'disetujui'. NULL for an unknown id.
-- STABLE, SECURITY INVOKER, read-only, no lock: on the writer's allowlist (4.1) because VPo calls it.
CREATE OR REPLACE FUNCTION _status_po(p_po uuid) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
           WHEN a.jenis IS NOT NULL THEN a.jenis
           WHEN NOT EXISTS (SELECT 1 FROM kejadian_po k WHERE k.po_id = p.id AND k.jenis = 'disetujui') THEN 'menunggu'
           WHEN NOT EXISTS (SELECT 1 FROM baris_pesanan_pembelian b CROSS JOIN LATERAL _diterima_po_baris(b.id) d
                             WHERE b.po_id = p.id AND d.qty_dasar_diterima < b.qty_dasar) THEN 'selesai'
           ELSE 'disetujui' END
    FROM pesanan_pembelian p
    LEFT JOIN kejadian_po a ON a.po_akhir = p.id
   WHERE p.id = p_po
$$;

-- The next PO number of a store (decision 354): '<awalan_nota>-PO-<YYMM>-<n>', YYMM of p_tanggal (WIB), n = the store's
-- POs dated in that month + 1, written with at least 3 digits (as a nota number: 001 .. 999, then 1000 ..). Called under
-- the store lock, after every check: POs are insert-only and every PO of the store is written under that lock, so the
-- count is the last n; the unique index pesanan_pembelian_toko_nomor_uidx is the backstop.
CREATE OR REPLACE FUNCTION _nomor_po_berikut(p_toko uuid, p_tanggal date) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE v_n int; v_awalan text;
BEGIN
  SELECT t.awalan_nota INTO v_awalan FROM toko t WHERE t.id = p_toko;
  SELECT count(*) + 1 INTO v_n FROM pesanan_pembelian p
   WHERE p.toko_id = p_toko AND p.tanggal >= date_trunc('month', p_tanggal)::date
     AND p.tanggal < (date_trunc('month', p_tanggal) + interval '1 month')::date;
  RETURN v_awalan || '-PO-' || to_char(p_tanggal, 'YYMM') || '-'
      || CASE WHEN v_n < 1000 THEN lpad(v_n::text, 3, '0') ELSE v_n::text END;   -- lpad would truncate 4 digits
END $$;

-- The answer shape of a PO.
CREATE OR REPLACE FUNCTION _po_json(p_po uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id', p.id, 'nomor', p.nomor, 'tanggal', p.tanggal, 'supplier_id', p.supplier_id,
      'harga_termasuk_ppn', p.harga_termasuk_ppn, 'catatan', p.catatan, 'total', p.total, 'status', _status_po(p.id),
      'supplier_pkp', p.supplier_pkp,                                   -- [rev 3.50] decision 359
      'baris', coalesce((SELECT jsonb_agg(jsonb_build_object('id', b.id, 'urutan', b.urutan, 'barang_id', b.barang_id,
                 'satuan_jual_id', b.satuan_jual_id, 'qty', b.qty::text, 'isi', b.isi::text, 'qty_dasar', b.qty_dasar::text,
                 'harga_satuan', b.harga_satuan) ORDER BY b.urutan)
               FROM baris_pesanan_pembelian b WHERE b.po_id = p.id), '[]'::jsonb))
    FROM pesanan_pembelian p WHERE p.id = p_po
$$;

-- The PO of this store named by the payload, under the store lock: PO_TIDAK_DITEMUKAN {po_id} when it is missing or
-- of another store (the same answer for both, so nothing tells of the other store's POs).
CREATE OR REPLACE FUNCTION _po_toko(p_toko uuid, p_po uuid) RETURNS pesanan_pembelian
LANGUAGE plpgsql AS $$
DECLARE v_p pesanan_pembelian;
BEGIN
  SELECT * INTO v_p FROM pesanan_pembelian WHERE id = p_po AND toko_id = p_toko;
  IF NOT FOUND THEN PERFORM _tolak('PO_TIDAK_DITEMUKAN', jsonb_build_object('po_id', p_po)); END IF;
  RETURN v_p;
END $$;

-- One kejadian_po row and its audit row; returns the row.
CREATE OR REPLACE FUNCTION _catat_kejadian_po(ctx jsonb, p_po pesanan_pembelian, p_jenis text, p_catatan text)
RETURNS kejadian_po LANGUAGE plpgsql AS $$
DECLARE v_k kejadian_po; v_status text := _status_po(p_po.id);
BEGIN
  INSERT INTO kejadian_po (id, po_id, toko_id, jenis, po_akhir, catatan, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), p_po.id, p_po.toko_id, p_jenis,
          CASE WHEN p_jenis IN ('ditolak', 'dibatalkan', 'ditutup') THEN p_po.id END, p_catatan,
          ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, (ctx ->> 'waktu')::timestamptz)
  RETURNING * INTO v_k;
  PERFORM _audit(ctx, p_po.toko_id, 'kejadian_po', v_k.id::text, jsonb_build_object('status', v_status),
    jsonb_build_object('po_id', p_po.id, 'nomor', p_po.nomor, 'jenis', p_jenis, 'catatan', p_catatan, 'status', _status_po(p_po.id)));
  RETURN v_k;
END $$;

-- simpan_po (4.6 [rev 3.50], decision 354): {versi: 1, supplier_id, harga_termasuk_ppn, catatan?, baris: [{barang_id,
-- satuan_jual_id, qty, harga_satuan}] (1..150)}. pemilik, or an admin where admin_penuh (_cek_senior_pembelian).
--   1. caller; 2. payload (MUATAN_TIDAK_VALID {kolom}, BARIS_KOSONG, BARIS_TERLALU_BANYAK; unknown keys are ignored);
--   3. the store lock; 4. the supplier: SUPPLIER_TIDAK_DITEMUKAN, SUPPLIER_NONAKTIF, its PKP known
--      (SUPPLIER_PKP_BELUM_DIKETAHUI: the estimate needs it, and a PO never writes the shared supplier record);
--   5. the store's tax settings on today (or its earliest row; PENGATURAN_PAJAK_TIDAK_ADA), as purchase step 8;
--   6. the lines as purchase step 9: BARANG_TIDAK_DITEMUKAN, BARANG_TOKO_LAIN, SATUAN_TIDAK_VALID, QTY_HARUS_BULAT,
--      QTY_PECAHAN_TIDAK_VALID, QTY_TIDAK_VALID {baris}; an inactive item is a warning BARANG_NONAKTIF;
--   7. the estimate total: hitung_pembelian (3.7) with the supplier's PKP and the store's settings of today;
--   8. the number (_nomor_po_berikut), the header and its lines; the owner's own PO is approved in the same action
--      (a 'disetujui' row); the audit rows. [rev 3.50] The header keeps the supplier's PKP (supplier_pkp, decision 359)
--      and each line its unit's isi (decision 360): what the PO's prices and quantities were agreed on, which the
--      realisation (simpan_pembelian step 9a) compares with the supplier and the unit at the receipt.
-- Answer: {pesanan_pembelian: _po_json, kejadian_po_id (the owner's approval row, else null)}.
CREATE OR REPLACE FUNCTION _aksi_simpan_po(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date; v_peran text;
  v_sup uuid; v_incl boolean; v_catatan text; v_n int; v_b jsonb; v_l text; v_baris jsonb := '[]';
  v_s supplier; v_p pengaturan_pajak; v_pkp_beli boolean; v_br barang; v_sj satuan_jual; v_qty numeric; v_qd numeric;
  v_masuk jsonb := '[]'; v_tulis jsonb := '[]'; v_peringatan jsonb := '[]'; v_h jsonb; v_id uuid := gen_random_uuid();
  v_nomor text; v_po pesanan_pembelian; v_k kejadian_po;
BEGIN
  v_peran := _cek_pemanggil(ctx);                                       -- 1
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);                                               -- 2
  v_sup := _m_uuid(m, 'supplier_id', true, 'supplier_id');
  IF _m_jenis(m, 'harga_termasuk_ppn') IS DISTINCT FROM 'boolean' THEN
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'harga_termasuk_ppn'));
  END IF;
  v_incl := (m ->> 'harga_termasuk_ppn')::boolean;
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  IF _m_jenis(m, 'baris') IS DISTINCT FROM 'array' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'baris')); END IF;
  v_n := jsonb_array_length(m -> 'baris');
  IF v_n = 0 THEN PERFORM _tolak('BARIS_KOSONG'); END IF;
  IF v_n > 150 THEN PERFORM _tolak('BARIS_TERLALU_BANYAK', jsonb_build_object('maks', 150)); END IF;
  FOR i IN 1..v_n LOOP
    v_b := m -> 'baris' -> (i - 1);
    v_l := 'baris[' || i || ']';
    IF jsonb_typeof(v_b) <> 'object' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', v_l)); END IF;
    v_baris := v_baris || jsonb_build_array(jsonb_build_object(
      'barang_id', _m_uuid(v_b, 'barang_id', true, v_l || '.barang_id'),
      'satuan_jual_id', _m_uuid(v_b, 'satuan_jual_id', true, v_l || '.satuan_jual_id'),
      'qty', _m_qty(v_b, 'qty', v_l || '.qty'),
      'harga_satuan', _m_uang(v_b, 'harga_satuan', true, v_l || '.harga_satuan', 0, 9000000000000)));
  END LOOP;
  PERFORM _kunci_toko(v_toko);                                          -- 3
  SELECT * INTO v_s FROM supplier WHERE id = v_sup;                     -- 4
  IF NOT FOUND THEN PERFORM _tolak('SUPPLIER_TIDAK_DITEMUKAN', jsonb_build_object('supplier_id', v_sup)); END IF;
  IF NOT v_s.aktif THEN PERFORM _tolak('SUPPLIER_NONAKTIF', jsonb_build_object('supplier_id', v_s.id)); END IF;
  IF v_s.pkp IS NULL THEN PERFORM _tolak('SUPPLIER_PKP_BELUM_DIKETAHUI', jsonb_build_object('supplier_id', v_s.id)); END IF;
  v_p := _pengaturan_pajak_berlaku(v_toko, v_tanggal);                  -- 5
  v_pkp_beli := coalesce(v_p.pkp, false);
  IF v_p.id IS NULL THEN
    SELECT * INTO v_p FROM pengaturan_pajak WHERE toko_id = v_toko ORDER BY berlaku_mulai, dibuat_pada LIMIT 1;
    IF NOT FOUND THEN PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_ADA', jsonb_build_object('tanggal', v_tanggal)); END IF;
  END IF;
  FOR i IN 1..v_n LOOP                                                  -- 6
    v_b := v_baris -> (i - 1);
    SELECT * INTO v_br FROM barang WHERE id = (v_b ->> 'barang_id')::uuid;
    IF NOT FOUND THEN PERFORM _tolak('BARANG_TIDAK_DITEMUKAN', jsonb_build_object('baris', i)); END IF;
    IF v_br.toko_id <> v_toko THEN                    -- never ordered on the other store's goods
      PERFORM _tolak('BARANG_TOKO_LAIN', jsonb_build_object('baris', i, 'kode', v_br.kode,
        'toko_pemilik', (SELECT t.kode FROM toko t WHERE t.id = v_br.toko_id)));
    END IF;
    SELECT * INTO v_sj FROM satuan_jual WHERE id = (v_b ->> 'satuan_jual_id')::uuid AND barang_id = v_br.id;
    IF NOT FOUND THEN PERFORM _tolak('SATUAN_TIDAK_VALID', jsonb_build_object('baris', i)); END IF;
    v_qty := (v_b ->> 'qty')::numeric;
    IF NOT v_br.qty_pecahan_boleh AND (v_qty <> trunc(v_qty) OR v_qty * v_sj.isi <> trunc(v_qty * v_sj.isi)) THEN
      PERFORM _tolak('QTY_HARUS_BULAT', jsonb_build_object('baris', i));
    END IF;
    IF v_qty * 10 <> trunc(v_qty * 10) THEN PERFORM _tolak('QTY_PECAHAN_TIDAK_VALID', jsonb_build_object('baris', i)); END IF;
    v_qd := v_qty * v_sj.isi;
    IF v_qd <> round(v_qd, 3) OR v_qd > 99999999999.999 THEN PERFORM _tolak('QTY_TIDAK_VALID', jsonb_build_object('baris', i)); END IF;
    IF NOT v_br.aktif THEN
      v_peringatan := v_peringatan || jsonb_build_array(_peringatan('BARANG_NONAKTIF', jsonb_build_object('baris', i, 'kode', v_br.kode)));
    END IF;
    v_masuk := v_masuk || jsonb_build_array(jsonb_build_object('qty', v_qty::text, 'isi', v_sj.isi::text,
      'harga_satuan', (v_b ->> 'harga_satuan')::bigint));
    v_tulis := v_tulis || jsonb_build_array(jsonb_build_object('barang_id', v_br.id, 'satuan_jual_id', v_sj.id,
      'qty', v_qty::text, 'isi', v_sj.isi::text, 'qty_dasar', v_qd::text, 'harga_satuan', (v_b ->> 'harga_satuan')::bigint));
  END LOOP;
  v_h := hitung_pembelian(jsonb_build_object(                           -- 7
    'pajak', jsonb_build_object('pkp', v_pkp_beli, 'aturan_pembulatan', v_p.aturan_pembulatan, 'tarif_ppn_bp', v_p.tarif_ppn_bp,
                                'dpp_pembilang', v_p.dpp_pembilang, 'dpp_penyebut', v_p.dpp_penyebut),
    'supplier_pkp', v_s.pkp, 'harga_termasuk_ppn', v_incl, 'baris', v_masuk));
  v_nomor := _nomor_po_berikut(v_toko, v_tanggal);                      -- 8
  INSERT INTO pesanan_pembelian (id, toko_id, nomor, supplier_id, tanggal, harga_termasuk_ppn, catatan, total, supplier_pkp,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_toko, v_nomor, v_s.id, v_tanggal, v_incl, v_catatan, (v_h ->> 'total')::bigint, v_s.pkp, ctx ->> 'uid',
      (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_po;
  FOR i IN 1..v_n LOOP
    v_b := v_tulis -> (i - 1);
    INSERT INTO baris_pesanan_pembelian (id, po_id, toko_id, urutan, barang_id, satuan_jual_id, qty, isi, qty_dasar, harga_satuan,
        dibuat_pada)
    VALUES (gen_random_uuid(), v_id, v_toko, i, (v_b ->> 'barang_id')::uuid, (v_b ->> 'satuan_jual_id')::uuid,
        (v_b ->> 'qty')::numeric, (v_b ->> 'isi')::numeric, (v_b ->> 'qty_dasar')::numeric, (v_b ->> 'harga_satuan')::bigint, v_waktu);
  END LOOP;
  PERFORM _audit(ctx, v_toko, 'pesanan_pembelian', v_id::text, NULL, jsonb_build_object('nomor', v_nomor, 'supplier_id', v_s.id,
    'harga_termasuk_ppn', v_incl, 'total', v_po.total, 'jumlah_baris', v_n, 'catatan', v_catatan));
  IF v_peran = 'pemilik' THEN
    v_k := _catat_kejadian_po(ctx, v_po, 'disetujui', NULL);
  END IF;
  RETURN jsonb_build_object('data', jsonb_build_object('pesanan_pembelian', _po_json(v_id), 'kejadian_po_id', v_k.id),
    'peringatan', v_peringatan);
END $$;

-- putuskan_po (4.6 [rev 3.50], decision 354): {versi: 1, po_id, keputusan: 'disetujui' | 'ditolak', catatan?}. pemilik
-- only (an admin or a senior: PERAN_TIDAK_BOLEH from the matrix). No expiry: a PO waits until the owner decides.
--   1. caller; 2. payload; 3. the store lock; 4. the PO (PO_TIDAK_DITEMUKAN); 5. it waits: 'dibatalkan' is
--   PO_TIDAK_TERBUKA {status}, any decided status ('disetujui', 'selesai', 'ditolak', 'ditutup') PO_SUDAH_DIPUTUSKAN
--   {status}; 6. the event row ('ditolak' ends the PO) and its audit row.
CREATE OR REPLACE FUNCTION _aksi_putuskan_po(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_id uuid; v_keputusan text; v_catatan text; v_po pesanan_pembelian;
  v_status text; v_k kejadian_po;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                          -- 1
  PERFORM _m_versi(m, 1);                                               -- 2
  v_id := _m_uuid(m, 'po_id', true, 'po_id');
  v_keputusan := _m_pilihan(m, 'keputusan', true, 'keputusan', ARRAY['disetujui', 'ditolak']);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  PERFORM _kunci_toko(v_toko);                                          -- 3
  v_po := _po_toko(v_toko, v_id);                                       -- 4
  v_status := _status_po(v_po.id);                                      -- 5
  IF v_status = 'dibatalkan' THEN PERFORM _tolak('PO_TIDAK_TERBUKA', jsonb_build_object('po_id', v_po.id, 'status', v_status)); END IF;
  IF v_status <> 'menunggu' THEN PERFORM _tolak('PO_SUDAH_DIPUTUSKAN', jsonb_build_object('po_id', v_po.id, 'status', v_status)); END IF;
  v_k := _catat_kejadian_po(ctx, v_po, v_keputusan, v_catatan);         -- 6
  RETURN jsonb_build_object('data', jsonb_build_object('pesanan_pembelian', _po_json(v_po.id), 'kejadian_po_id', v_k.id),
    'peringatan', '[]'::jsonb);
END $$;

-- batalkan_po (4.6 [rev 3.50], decision 354): {versi: 1, po_id, alasan}. pemilik, or an admin where admin_penuh. Only
-- while nothing is received and the PO has not ended:
--   1. caller; 2. payload (alasan required: ALASAN_WAJIB {kolom: 'alasan'}); 3. the store lock; 4. the PO;
--   5. not ended ('ditolak', 'dibatalkan', 'ditutup': PO_TIDAK_TERBUKA {status}); 6. nothing received now (an active
--   linked purchase line: PO_SUDAH_DITERIMA {po_id}; a receipt that was reversed gives its quantity back, so it no
--   longer counts); 7. the 'dibatalkan' row (ends the PO; catatan = alasan) and its audit row.
CREATE OR REPLACE FUNCTION _aksi_batalkan_po(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_peran text; v_id uuid; v_alasan text; v_po pesanan_pembelian;
  v_status text; v_k kejadian_po;
BEGIN
  v_peran := _cek_pemanggil(ctx);                                       -- 1
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);                                               -- 2
  v_id := _m_uuid(m, 'po_id', true, 'po_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  PERFORM _kunci_toko(v_toko);                                          -- 3
  v_po := _po_toko(v_toko, v_id);                                       -- 4
  v_status := _status_po(v_po.id);                                      -- 5
  IF v_status IN ('ditolak', 'dibatalkan', 'ditutup') THEN
    PERFORM _tolak('PO_TIDAK_TERBUKA', jsonb_build_object('po_id', v_po.id, 'status', v_status));
  END IF;
  IF EXISTS (SELECT 1 FROM baris_pesanan_pembelian b CROSS JOIN LATERAL _diterima_po_baris(b.id) d   -- 6
              WHERE b.po_id = v_po.id AND d.qty_dasar_diterima > 0) THEN
    PERFORM _tolak('PO_SUDAH_DITERIMA', jsonb_build_object('po_id', v_po.id, 'status', v_status));
  END IF;
  v_k := _catat_kejadian_po(ctx, v_po, 'dibatalkan', v_alasan);         -- 7
  RETURN jsonb_build_object('data', jsonb_build_object('pesanan_pembelian', _po_json(v_po.id), 'kejadian_po_id', v_k.id),
    'peringatan', '[]'::jsonb);
END $$;

-- tutup_po (4.6 [rev 3.50], decision 354): {versi: 1, po_id, alasan}. pemilik, or an admin where admin_penuh: an
-- approved, open PO ('disetujui') whose rest is not coming; what was received stays as it is.
--   1. caller; 2. payload (ALASAN_WAJIB {kolom: 'alasan'}); 3. the store lock; 4. the PO; 5. status 'disetujui', else
--   PO_TIDAK_TERBUKA {status} ('menunggu' included: a PO not yet approved is cancelled, not closed); 6. the 'ditutup'
--   row (ends the PO; catatan = alasan) and its audit row.
CREATE OR REPLACE FUNCTION _aksi_tutup_po(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_peran text; v_id uuid; v_alasan text; v_po pesanan_pembelian;
  v_status text; v_k kejadian_po;
BEGIN
  v_peran := _cek_pemanggil(ctx);                                       -- 1
  PERFORM _cek_senior_pembelian(ctx, v_peran);
  PERFORM _m_versi(m, 1);                                               -- 2
  v_id := _m_uuid(m, 'po_id', true, 'po_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  PERFORM _kunci_toko(v_toko);                                          -- 3
  v_po := _po_toko(v_toko, v_id);                                       -- 4
  v_status := _status_po(v_po.id);                                      -- 5
  IF v_status <> 'disetujui' THEN PERFORM _tolak('PO_TIDAK_TERBUKA', jsonb_build_object('po_id', v_po.id, 'status', v_status)); END IF;
  v_k := _catat_kejadian_po(ctx, v_po, 'ditutup', v_alasan);            -- 6
  RETURN jsonb_build_object('data', jsonb_build_object('pesanan_pembelian', _po_json(v_po.id), 'kejadian_po_id', v_k.id),
    'peringatan', '[]'::jsonb);
END $$;
