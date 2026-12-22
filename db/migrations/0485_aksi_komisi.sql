-- 0485_aksi_komisi.sql: paying a commission with PPh 21 withheld (spec 2.3.56, 3.6 potong_komisi, 4.10 "Komisi";
-- [rev 3.53] decisions 389-394; owner, 21 Dec 2026: the commission is usually paid from the drawer when the nota is made;
-- the CV withholds PPh 21 on each commission with a clear record).
--   _saldo_komisi                 the balance of a recipient in a store, the one definition used by bayar_komisi and
--                                 VSaldoKomisi (writer allowlist)
--   _komisi_dibayar_nota          [rev 3.54] (decision 400) what was paid for a nota's commission, the one definition used
--                                 by bayar_komisi and VKomisiNota (writer allowlist)
--   _komisi_dibayar_sejak_nota    [rev 3.54] (decision 414) what was paid from the balance since a nota was sold; bayar_komisi only
--   _peringatan_komisi_lebih      [rev 3.54] (decision 403) the warning of batalkan_nota and koreksi_nota (0400)
--   _aksi_bayar_komisi, _aksi_batalkan_bayar_komisi   the bodies
-- Row rules are _cek_bayar_komisi and _cek_mutasi_uang for the money kind 'komisi_dibayar' (0040), the guard in 0030,
-- public entries and dispatch in 0300, the roles in the 4.5 matrix (0200), potong_komisi in 0100.
-- Lock: every action here takes the store lock (_kunci_toko, 4.3 lock order step 2) right after its payload checks,
-- like simpan_nota, simpan_nota_kertas, simpan_keranjang (both store locks, ascending), koreksi_nota and batalkan_nota.
-- A recipient's balance in a store moves only with that store's notas and payments, all written under that store's
-- lock, so the balance read under it cannot change before the payment commits: of two payments of the full balance at
-- once, the second waits for the first, then reads the lower balance (READ COMMITTED: each statement sees the commit)
-- and is KOMISI_SALDO_BERUBAH ([rev 3.54] decision 413: it shows a balance that is no longer his).
-- Re-runnable: CREATE OR REPLACE FUNCTION only. No body reads the clock: every instant comes from ctx.

-- The commission balance of a recipient in a store (decision 389): Σ komisi_jumlah of the store's notas naming him that
-- have not ended (no kejadian_nota with nota_akhir = the nota) − Σ bruto of the store's payments to him that are not
-- cancelled (no mirror row: a 'komisi_dibayar' row of the payment with membalik_mutasi_id). May be negative (a nota
-- ended after its commission was paid): the excess comes off the next payments. Another store's notas and payments
-- never count. STABLE, SECURITY INVOKER, read-only, no lock: on the writer's allowlist (4.1) because VSaldoKomisi calls it.
CREATE OR REPLACE FUNCTION _saldo_komisi(p_toko uuid, p_penerima uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT (coalesce((SELECT sum(n.komisi_jumlah) FROM nota n
                     WHERE n.toko_id = p_toko AND n.komisi_penerima_id = p_penerima
                       AND NOT EXISTS (SELECT 1 FROM kejadian_nota k WHERE k.nota_akhir = n.id)), 0)
        - coalesce((SELECT sum(b.bruto) FROM bayar_komisi b
                     WHERE b.toko_id = p_toko AND b.penerima_id = p_penerima
                       AND NOT EXISTS (SELECT 1 FROM mutasi_uang c WHERE c.bayar_komisi_id = b.id AND c.membalik_mutasi_id IS NOT NULL)), 0))::bigint
$$;

-- [rev 3.54] (decision 400) What was paid for the commission of a nota: Σ bruto of the payments to ITS recipient, not
-- cancelled, that name it or a nota it replaced (the mengganti_nota_id chain: a Koreksi carries over what was paid for the
-- nota it replaces, so a paid commission is not paid a second time in the name of the replacement). 0 without a recipient.
-- STABLE, SECURITY INVOKER, read-only, no lock: on the writer's allowlist (4.1) because VKomisiNota calls it.
CREATE OR REPLACE FUNCTION _komisi_dibayar_nota(p_nota uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE rantai(id, mengganti_nota_id) AS (
    SELECT n.id, n.mengganti_nota_id FROM nota n WHERE n.id = p_nota
    UNION
    SELECT n.id, n.mengganti_nota_id FROM rantai r JOIN nota n ON n.id = r.mengganti_nota_id)
  SELECT coalesce(sum(b.bruto), 0)::bigint
    FROM rantai r JOIN bayar_komisi b ON b.nota_id = r.id
   WHERE b.penerima_id = (SELECT n.komisi_penerima_id FROM nota n WHERE n.id = p_nota)
     AND NOT EXISTS (SELECT 1 FROM mutasi_uang c WHERE c.bayar_komisi_id = b.id AND c.membalik_mutasi_id IS NOT NULL)
$$;

-- [rev 3.54] (decision 414) What the recipient of a nota was paid from his balance since it was sold: Σ bruto of his payments in
-- the nota's store that name NO nota, are not cancelled and were made at or after the moment the first nota of its replacement
-- chain was saved (dibuat_pada; the chain of _komisi_dibayar_nota, so a Koreksi does not hide a payment made before it). Such a
-- payment may have been this very commission. 0 without a recipient. STABLE, SECURITY INVOKER, read-only, no lock: called by
-- bayar_komisi only, under the store lock (no view, so not on the writer's allowlist).
CREATE OR REPLACE FUNCTION _komisi_dibayar_sejak_nota(p_nota uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  WITH RECURSIVE rantai(id, mengganti_nota_id, dibuat_pada) AS (
    SELECT n.id, n.mengganti_nota_id, n.dibuat_pada FROM nota n WHERE n.id = p_nota
    UNION
    SELECT n.id, n.mengganti_nota_id, n.dibuat_pada FROM rantai r JOIN nota n ON n.id = r.mengganti_nota_id)
  SELECT coalesce(sum(b.bruto), 0)::bigint
    FROM nota n JOIN bayar_komisi b ON b.toko_id = n.toko_id AND b.penerima_id = n.komisi_penerima_id
   WHERE n.id = p_nota AND b.nota_id IS NULL
     AND b.dibuat_pada >= (SELECT r.dibuat_pada FROM rantai r WHERE r.mengganti_nota_id IS NULL)
     AND NOT EXISTS (SELECT 1 FROM mutasi_uang c WHERE c.bayar_komisi_id = b.id AND c.membalik_mutasi_id IS NOT NULL)
$$;

-- [rev 3.54] (decision 403) The warnings of a nota that has just ended and named the recipient p_penerima: one
-- KOMISI_LEBIH_BAYAR {penerima_id, nama, lebih} when his balance in the store is below 0 now (more was paid than his
-- notas still give), else none. Called by batalkan_nota and koreksi_nota (0400) after every write, under the store lock;
-- p_penerima NULL (the nota had no commission) gives none. Unlike the other warnings its pesan carries the figures: the
-- {nama} and {lebih} of the pesan_kode text are filled in here (the name last, so a name is never read as a placeholder).
CREATE OR REPLACE FUNCTION _peringatan_komisi_lebih(p_toko uuid, p_penerima uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE v_lebih bigint; v_nama text;
BEGIN
  IF p_penerima IS NULL THEN RETURN '[]'::jsonb; END IF;
  v_lebih := -_saldo_komisi(p_toko, p_penerima);
  IF v_lebih <= 0 THEN RETURN '[]'::jsonb; END IF;
  SELECT p.nama INTO v_nama FROM pelanggan p WHERE p.id = p_penerima;
  RETURN jsonb_build_array(jsonb_build_object('kode', 'KOMISI_LEBIH_BAYAR',
    'pesan', replace(replace(pesan_kode('KOMISI_LEBIH_BAYAR'),
      '{lebih}', replace(to_char(v_lebih, 'FM9,999,999,999,999,999,999'), ',', '.')), '{nama}', v_nama),
    'rincian', jsonb_build_object('penerima_id', p_penerima, 'nama', v_nama, 'lebih', v_lebih)));
END $$;

-- bayar_komisi (4.10 "Komisi" [rev 3.53], decisions 389-391): {versi: 1, penerima_id, bruto, tempat: 'laci' | 'kas' |
-- 'rekening', nota_id | null, catatan | null, neto_tampil, saldo_tampil}. kasir, kasir_senior, pemilik (never admin, the 4.5
-- matrix). No approval: the balance bounds every payment (decision 391), [rev 3.54] and the nota it names (decision 400).
--   1. caller; 2. payload (bruto 1..9e12, neto_tampil 0..9e12, catatan <= 200, nota_id a uuid or absent; [rev 3.54]
--      (decision 413) saldo_tampil, the balance the screen showed, -9e12..9e12, required without nota_id); kas and
--      rekening the pemilik's only (PERAN_TIDAK_BOLEH {kolom: 'tempat', peran, toko_id}, as catat_kas_keluar for
--      rekening); 3. the store lock;
--   4. the place: laci needs today's open session of the store (_sesi_hari_ini: SESI_KAS_BELUM_DIBUKA,
--      SESI_KAS_HARI_LALU, as catat_kas_keluar; no free limit and no approval); kas and rekening are refused
--      BELUM_MULAI_JUAL {mulai_jual} before the store's first selling day (as catat_biaya);
--   5. the recipient exists and is not Umum (KOMISI_PENERIMA_TIDAK_VALID {penerima_id}); an inactive one may be paid;
--      [rev 3.54] (decision 401) a business (orang_badan 'badan') is held: KOMISI_BADAN_DITAHAN {penerima_id} (its
--      commission stays recorded and in the balance);
--   6. nota_id, when given: a nota of this store whose komisi_penerima_id is the recipient, else NOTA_TIDAK_DITEMUKAN
--      {nota_id} (another store's nota and another recipient's alike); one that has ended is NOTA_SUDAH_BERAKHIR {nota_id};
--   7. the tax row in force on ctx.tanggal (_pengaturan_pajak_berlaku; none: PENGATURAN_PAJAK_TIDAK_ADA) gives
--      komisi_dasar_persen, komisi_tarif_bp and komisi_kode_objek; pph21 and neto by potong_komisi;
--   8. [rev 3.54] (decision 413) saldo_tampil, when sent, must be the balance now (_saldo_komisi), else KOMISI_SALDO_BERUBAH
--      {saldo, terakhir_bayar_pada, terakhir_bayar_bruto}: the balance and his newest payment in the store not cancelled (as
--      VSaldoKomisi, decision 412; both null without one), so two tills never pay one commission from the same old balance;
--      then bruto <= the balance, else KOMISI_MELEBIHI_SALDO {saldo}; [rev 3.54] (decisions 400, 414) with nota_id the bound is
--      the smaller of the balance and what the nota still has (its komisi_jumlah − _komisi_dibayar_nota −
--      _komisi_dibayar_sejak_nota), and that bound is the saldo of the refusal;
--   9. a rate above 0 (komisi_dasar_persen > 0 and komisi_tarif_bp > 0) needs the recipient's jenis_identitas 'npwp'
--      or 'nik' with a 16-digit nomor_identitas, also when this payment's pph21 rounds to 0, else
--      KOMISI_PERLU_IDENTITAS {penerima_id}; a neto below 1 (a rate of 100 %) is KOMISI_TIDAK_VALID {bruto, pph21};
--  10. neto_tampil (what the screen showed the cashier) must equal neto, else KOMISI_BERUBAH {bruto, pph21, neto};
--  11. on kas the office cash for neto (SALDO_KAS_KURANG {saldo, jumlah});
--  12. the bayar_komisi row (the settings used, the name and identity snapshots, the session on laci) and its money
--      row: 'komisi_dibayar', −neto, the place and session, dated ctx.tanggal, catatan 'Komisi <name>' and '; <catatan>'
--      when given, cut to 200 characters, bayar_komisi_id and bayar_komisi_dibayar = the payment; one audit row (on the
--      money row, naming the payment).
-- data: {bayar_komisi: <row>, mutasi_uang: <row>, saldo: the balance after it}.
CREATE OR REPLACE FUNCTION _aksi_bayar_komisi(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_peran text; v_penerima uuid; v_bruto bigint; v_tempat text; v_nota uuid; v_catatan text; v_tampil bigint;
  v_saldo_tampil bigint; v_akhir_pada timestamptz; v_akhir_bruto bigint;
  v_t toko; v_s sesi_kas; v_p pelanggan; v_pj pengaturan_pajak; v_potong jsonb; v_pph bigint; v_neto bigint;
  v_saldo bigint; v_batas bigint; v_b bayar_komisi; v_u mutasi_uang;
BEGIN
  v_peran := _cek_pemanggil(ctx);                                        -- 1
  PERFORM _m_versi(m, 1);                                                -- 2
  v_penerima := _m_uuid(m, 'penerima_id', true, 'penerima_id');
  v_bruto := _m_uang(m, 'bruto', true, 'bruto', 1, 9000000000000);
  v_tempat := _m_pilihan(m, 'tempat', true, 'tempat', ARRAY['laci', 'kas', 'rekening']);
  v_nota := _m_uuid(m, 'nota_id', false, 'nota_id');
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  v_tampil := _m_uang(m, 'neto_tampil', true, 'neto_tampil', 0, 9000000000000);
  v_saldo_tampil := _m_uang(m, 'saldo_tampil', v_nota IS NULL, 'saldo_tampil', -9000000000000, 9000000000000);   -- [rev 3.54] (413)
  IF v_tempat <> 'laci' AND v_peran <> 'pemilik' THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'tempat', 'peran', v_peran, 'toko_id', v_toko));
  END IF;
  PERFORM _kunci_toko(v_toko);                                           -- 3
  SELECT * INTO v_t FROM toko WHERE id = v_toko;                         -- 4
  IF v_tempat = 'laci' THEN
    v_s := _sesi_hari_ini(ctx, v_toko);
  ELSIF v_tanggal < v_t.mulai_jual THEN
    PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_t.mulai_jual));
  END IF;
  -- 5. [rev 3.54] (decisions 401, 402) locked as the foreign key of the payment's row locks it later anyway: a change of his
  -- identity or kind in progress (simpan_pelanggan holds the row FOR UPDATE) is waited for and read, never paid over
  SELECT * INTO v_p FROM pelanggan WHERE id = v_penerima FOR KEY SHARE;
  IF NOT FOUND OR v_p.id = '00000000-0000-0000-0000-000000000001' THEN
    PERFORM _tolak('KOMISI_PENERIMA_TIDAK_VALID', jsonb_build_object('penerima_id', v_penerima));
  END IF;
  -- [rev 3.54] (decision 401) held until the tax consultant answers (question 22)
  IF v_p.orang_badan = 'badan' THEN PERFORM _tolak('KOMISI_BADAN_DITAHAN', jsonb_build_object('penerima_id', v_p.id)); END IF;
  IF v_nota IS NOT NULL AND NOT EXISTS (                                 -- 6
       SELECT 1 FROM nota n WHERE n.id = v_nota AND n.toko_id = v_toko AND n.komisi_penerima_id = v_p.id) THEN
    PERFORM _tolak('NOTA_TIDAK_DITEMUKAN', jsonb_build_object('nota_id', v_nota));
  END IF;
  -- [review of K2] (decision 399) the nota a payment names must not have ended: its commission no longer counts
  IF v_nota IS NOT NULL AND EXISTS (SELECT 1 FROM kejadian_nota kj WHERE kj.nota_akhir = v_nota) THEN
    PERFORM _tolak('NOTA_SUDAH_BERAKHIR', jsonb_build_object('nota_id', v_nota));
  END IF;
  v_pj := _pengaturan_pajak_berlaku(v_toko, v_tanggal);                  -- 7
  IF v_pj.id IS NULL THEN PERFORM _tolak('PENGATURAN_PAJAK_TIDAK_ADA', jsonb_build_object('tanggal', v_tanggal)); END IF;
  v_potong := potong_komisi(v_bruto, v_pj.komisi_dasar_persen, v_pj.komisi_tarif_bp);
  v_pph := (v_potong ->> 'pph21')::bigint;
  v_neto := (v_potong ->> 'neto')::bigint;
  v_saldo := _saldo_komisi(v_toko, v_p.id);                              -- 8
  -- [rev 3.54] (decision 413) the balance the screen showed; NULL (not sent, with a nota) is not judged
  IF v_saldo_tampil <> v_saldo THEN
    SELECT b.dibuat_pada, b.bruto INTO v_akhir_pada, v_akhir_bruto FROM bayar_komisi b
     WHERE b.toko_id = v_toko AND b.penerima_id = v_p.id
       AND NOT EXISTS (SELECT 1 FROM mutasi_uang c WHERE c.bayar_komisi_id = b.id AND c.membalik_mutasi_id IS NOT NULL)
     ORDER BY b.dibuat_pada DESC, b.id DESC LIMIT 1;
    PERFORM _tolak('KOMISI_SALDO_BERUBAH', jsonb_build_object('saldo', v_saldo, 'terakhir_bayar_pada', _iso(v_akhir_pada),
      'terakhir_bayar_bruto', v_akhir_bruto));
  END IF;
  v_batas := v_saldo;
  IF v_nota IS NOT NULL THEN                                             -- [rev 3.54] (decisions 400, 414) and by its nota
    SELECT least(v_saldo, n.komisi_jumlah - _komisi_dibayar_nota(n.id) - _komisi_dibayar_sejak_nota(n.id)) INTO v_batas
      FROM nota n WHERE n.id = v_nota;
  END IF;
  IF v_bruto > v_batas THEN PERFORM _tolak('KOMISI_MELEBIHI_SALDO', jsonb_build_object('saldo', v_batas)); END IF;
  -- 9. [review of K2] (decision 399) judged on the rate, not on this payment's pph21: a bruto whose pph21 rounds to 0
  -- (19 rupiah at 2.5 %) needs the identity too, so paying in small pieces does not get round the rule
  IF v_pj.komisi_dasar_persen > 0 AND v_pj.komisi_tarif_bp > 0
     AND NOT (v_p.jenis_identitas IN ('npwp', 'nik') AND coalesce(v_p.nomor_identitas ~ '^[0-9]{16}$', false)) THEN
    PERFORM _tolak('KOMISI_PERLU_IDENTITAS', jsonb_build_object('penerima_id', v_p.id));
  END IF;
  IF v_neto < 1 THEN PERFORM _tolak('KOMISI_TIDAK_VALID', jsonb_build_object('bruto', v_bruto, 'pph21', v_pph)); END IF;
  IF v_tampil <> v_neto THEN                                             -- 10
    PERFORM _tolak('KOMISI_BERUBAH', jsonb_build_object('bruto', v_bruto, 'pph21', v_pph, 'neto', v_neto));
  END IF;
  IF v_tempat = 'kas' THEN PERFORM _cek_saldo_kas(v_toko, v_neto); END IF;   -- 11
  INSERT INTO bayar_komisi (id, toko_id, penerima_id, tanggal, bruto, dasar_persen, tarif_bp, kode_objek, pph21, neto,   -- 12
      tempat, sesi_kas_id, nota_id, penerima_nama, jenis_identitas, nomor_identitas, catatan, dibuat_oleh,
      permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, v_p.id, v_tanggal, v_bruto, v_pj.komisi_dasar_persen, v_pj.komisi_tarif_bp,
      v_pj.komisi_kode_objek, v_pph, v_neto, v_tempat, v_s.id, v_nota, v_p.nama, v_p.jenis_identitas, v_p.nomor_identitas,
      v_catatan, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_b;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama,
      pindah_uang_id, penerima, nomor_bukti, membalik_mutasi_id, slip_gaji_id, slip_gaji_dibayar,
      bayar_komisi_id, bayar_komisi_dibayar)
  VALUES (gen_random_uuid(), v_toko, v_tempat, v_s.id, 'komisi_dibayar', -v_neto, v_tanggal, v_waktu, NULL, NULL,
      NULL, NULL, NULL, left('Komisi ' || v_p.nama || coalesce('; ' || v_catatan, ''), 200), false, false,
      ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu, NULL, NULL, NULL, NULL, NULL, false,
      NULL, NULL, NULL, NULL, NULL, NULL,
      v_b.id, v_b.id)
  RETURNING * INTO v_u;
  v_saldo := _saldo_komisi(v_toko, v_p.id);
  -- [Builder decision] audited under 'mutasi_uang' (the money row), as every money action and the cancellation, so the
  -- Riwayat perubahan screen's table groups need no new entry
  PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_u.id::text, NULL, jsonb_build_object('jenis', 'komisi_dibayar',
    'tempat', v_tempat, 'jumlah', v_u.jumlah, 'bayar_komisi_id', v_b.id, 'penerima_id', v_p.id, 'penerima_nama', v_p.nama,
    'bruto', v_bruto, 'pph21', v_pph, 'neto', v_neto, 'dasar_persen', v_b.dasar_persen, 'tarif_bp', v_b.tarif_bp,
    'nota_id', v_nota, 'saldo_sesudah', v_saldo));
  RETURN jsonb_build_object('data', jsonb_build_object('bayar_komisi', _json_baris(to_jsonb(v_b)),
    'mutasi_uang', _json_baris(to_jsonb(v_u)), 'saldo', v_saldo), 'peringatan', '[]'::jsonb);
END $$;

-- batalkan_bayar_komisi (4.10 "Komisi" [rev 3.53], decision 392): {versi: 1, bayar_komisi_id, alasan}. Pemilik only
-- (the 4.5 matrix). The pattern of batalkan_biaya (decision 345): the cancellation is the mirror money row, no table of
-- its own; a payment is either paid or cancelled, so no status flag is sent (decision 382 binds a cancel to the status
-- the screen saw only where a record has more than one live state, the pay slip).
--   1. caller; 2. payload (alasan required, <= 200: ALASAN_WAJIB {kolom: 'alasan'}); 3. the store lock;
--   4. the payment of this store (BAYAR_KOMISI_TIDAK_DITEMUKAN {bayar_komisi_id}; another store's alike);
--   5. not cancelled before (BAYAR_KOMISI_SUDAH_BATAL {bayar_komisi_id, pembatalan_id});
--   6. the place: a laci payment's money goes back into today's open drawer of the store (_sesi_hari_ini:
--      SESI_KAS_BELUM_DIBUKA, SESI_KAS_HARI_LALU), as batalkan_pembayaran_supplier puts a drawer payment back; kas
--      and rekening have no session (as batalkan_biaya);
--   7. the mirror row: 'komisi_dibayar', plus the payment's neto, the same place, dated ctx.tanggal (the payment keeps
--      its own date), catatan = alasan, membalik_mutasi_id = the payment's money row, bayar_komisi_id = the payment;
--      one audit row. The payment's bruto leaves the balance and its pph21 every sum (VSaldoKomisi, VBayarKomisi).
-- [Builder decision] No BELUM_MULAI_JUAL check: the payment it mirrors is already dated on or after mulai_jual (kas,
-- rekening) or in a drawer session.
-- data: {bayar_komisi_id, mutasi_uang: <the mirror row>, saldo: the balance after it}.
CREATE OR REPLACE FUNCTION _aksi_batalkan_bayar_komisi(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_id uuid; v_alasan text; v_b bayar_komisi; v_o mutasi_uang; v_batal uuid; v_s sesi_kas; v_u mutasi_uang; v_saldo bigint;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                           -- 1
  PERFORM _m_versi(m, 1);                                                -- 2
  v_id := _m_uuid(m, 'bayar_komisi_id', true, 'bayar_komisi_id');
  v_alasan := _m_teks(m, 'alasan', false, 'alasan', 200);
  IF v_alasan IS NULL THEN PERFORM _tolak('ALASAN_WAJIB', jsonb_build_object('kolom', 'alasan')); END IF;
  PERFORM _kunci_toko(v_toko);                                           -- 3
  SELECT * INTO v_b FROM bayar_komisi WHERE id = v_id AND toko_id = v_toko;   -- 4
  IF NOT FOUND THEN PERFORM _tolak('BAYAR_KOMISI_TIDAK_DITEMUKAN', jsonb_build_object('bayar_komisi_id', v_id)); END IF;
  SELECT u.id INTO v_batal FROM mutasi_uang u WHERE u.bayar_komisi_id = v_b.id AND u.membalik_mutasi_id IS NOT NULL;   -- 5
  IF FOUND THEN
    PERFORM _tolak('BAYAR_KOMISI_SUDAH_BATAL', jsonb_build_object('bayar_komisi_id', v_b.id, 'pembatalan_id', v_batal));
  END IF;
  SELECT * INTO v_o FROM mutasi_uang u WHERE u.bayar_komisi_dibayar = v_b.id;
  IF v_b.tempat = 'laci' THEN v_s := _sesi_hari_ini(ctx, v_toko); END IF;   -- 6
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,   -- 7
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama,
      pindah_uang_id, penerima, nomor_bukti, membalik_mutasi_id, slip_gaji_id, slip_gaji_dibayar,
      bayar_komisi_id, bayar_komisi_dibayar)
  VALUES (gen_random_uuid(), v_toko, v_o.tempat, v_s.id, 'komisi_dibayar', -v_o.jumlah, v_tanggal, v_waktu, NULL, NULL,
      NULL, NULL, NULL, v_alasan, false, false,
      ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu, NULL, NULL, NULL, NULL, NULL, false,
      NULL, NULL, NULL, v_o.id, NULL, NULL,
      v_b.id, NULL)
  RETURNING * INTO v_u;
  v_saldo := _saldo_komisi(v_toko, v_b.penerima_id);
  PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_u.id::text, NULL, jsonb_build_object('jenis', 'komisi_dibayar',
    'tempat', v_u.tempat, 'jumlah', v_u.jumlah, 'membalik_mutasi_id', v_o.id, 'bayar_komisi_id', v_b.id,
    'penerima_id', v_b.penerima_id, 'bruto', v_b.bruto, 'pph21', v_b.pph21, 'alasan', v_alasan, 'saldo_sesudah', v_saldo));
  RETURN jsonb_build_object('data', jsonb_build_object('bayar_komisi_id', v_b.id, 'mutasi_uang', _json_baris(to_jsonb(v_u)),
    'saldo', v_saldo), 'peringatan', '[]'::jsonb);
END $$;
