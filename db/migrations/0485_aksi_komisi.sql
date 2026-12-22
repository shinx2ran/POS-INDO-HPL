-- 0485_aksi_komisi.sql: paying a commission with PPh 21 withheld (spec 2.3.56, 3.6 potong_komisi, 4.10 "Komisi";
-- [rev 3.53] decisions 389-394; owner, 21 Dec 2026: the commission is usually paid from the drawer when the nota is made;
-- the CV withholds PPh 21 on each commission with a clear record). [rev 3.54] decision 400 (owner, 22 Dec 2026): a payment
-- by anyone but the pemilik needs the owner's approval of kind 'komisi' (0440), whatever its amount; no drawer limit.
--   _saldo_komisi                 the balance of a recipient in a store, the one definition used by bayar_komisi and
--                                 VSaldoKomisi (writer allowlist)
--   _rincian_komisi, _periksa_komisi   [review of rev 3.54] the payload's six keys in one fixed form, and the payment's
--                                 checks that need no drawer session: shared by bayar_komisi and the request of its
--                                 approval (minta_persetujuan 'komisi', 0440)
--   _potret_penerima_komisi   [review of rev 3.54] the recipient's name and identity as they are now: stored in the
--                                 request by the database, compared at the payment
--   _aksi_bayar_komisi, _aksi_batalkan_bayar_komisi   the bodies
-- Row rules are _cek_bayar_komisi and _cek_mutasi_uang for the money kind 'komisi_dibayar' (0040), the guard in 0030,
-- public entries and dispatch in 0300, the roles in the 4.5 matrix (0200), potong_komisi in 0100.
-- Lock: every action here takes the store lock (_kunci_toko, 4.3 lock order step 2) right after its payload checks,
-- like simpan_nota, simpan_nota_kertas, simpan_keranjang (both store locks, ascending), koreksi_nota and batalkan_nota.
-- A recipient's balance in a store moves only with that store's notas and payments, all written under that store's
-- lock, so the balance read under it cannot change before the payment commits: of two payments of the full balance at
-- once, the second waits for the first, then reads the lower balance (READ COMMITTED: each statement sees the commit)
-- and is KOMISI_MELEBIHI_SALDO.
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

-- [review of rev 3.54] (decision 400) The bayar_komisi payload's own six keys, checked, in one fixed form: penerima_id,
-- bruto, tempat, nota_id, catatan, neto_tampil, always all six (an absent nota_id or catatan is an explicit null, catatan
-- as _m_teks returns it, uuids as PostgreSQL writes them). Any other key is dropped, so an invented one never reaches
-- the owner's screen. A bad value is MUATAN_TIDAK_VALID {kolom}, the name prefixed with p_awalan ('' for the payment,
-- 'rincian.' for the request).
CREATE OR REPLACE FUNCTION _rincian_komisi(m jsonb, p_awalan text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v_penerima uuid; v_bruto bigint; v_tempat text; v_nota uuid; v_catatan text; v_tampil bigint;
BEGIN
  v_penerima := _m_uuid(m, 'penerima_id', true, p_awalan || 'penerima_id');
  v_bruto := _m_uang(m, 'bruto', true, p_awalan || 'bruto', 1, 9000000000000);
  v_tempat := _m_pilihan(m, 'tempat', true, p_awalan || 'tempat', ARRAY['laci', 'kas', 'rekening']);
  v_nota := _m_uuid(m, 'nota_id', false, p_awalan || 'nota_id');
  v_catatan := _m_teks(m, 'catatan', false, p_awalan || 'catatan', 200);
  v_tampil := _m_uang(m, 'neto_tampil', true, p_awalan || 'neto_tampil', 0, 9000000000000);
  RETURN jsonb_build_object('penerima_id', v_penerima, 'bruto', v_bruto, 'tempat', v_tempat, 'nota_id', v_nota,
                            'catatan', v_catatan, 'neto_tampil', v_tampil);
END $$;

-- [review of rev 3.54] (decision 400) Steps 5-10 of bayar_komisi (see there) on r = _rincian_komisi(...): the recipient,
-- the nota, the tax row, the balance, the identity, the neto and neto_tampil, with the payment's codes and order. The
-- request of the approval runs them too, so the owner is not asked for a payment these would refuse. Writes nothing and
-- takes no lock: the payment calls it under the store lock with the recipient's row locked; the request without either
-- (the payment checks again).
CREATE OR REPLACE FUNCTION _periksa_komisi(ctx jsonb, r jsonb) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_tanggal date := (ctx ->> 'tanggal')::date;
  v_penerima uuid := (r ->> 'penerima_id')::uuid; v_bruto bigint := (r ->> 'bruto')::bigint;
  v_nota uuid := (r ->> 'nota_id')::uuid; v_p pelanggan; v_pj pengaturan_pajak; v_potong jsonb; v_pph bigint; v_neto bigint;
  v_saldo bigint; v_sisa bigint;
BEGIN
  SELECT * INTO v_p FROM pelanggan WHERE id = v_penerima;                -- 5
  IF NOT FOUND OR v_p.id = '00000000-0000-0000-0000-000000000001' THEN
    PERFORM _tolak('KOMISI_PENERIMA_TIDAK_VALID', jsonb_build_object('penerima_id', v_penerima));
  END IF;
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
  IF v_bruto > v_saldo THEN PERFORM _tolak('KOMISI_MELEBIHI_SALDO', jsonb_build_object('saldo', v_saldo)); END IF;
  -- [review of rev 3.54] what is left of the nota's own commission: a second payment of one nota is refused also when the
  -- recipient's other notas leave him balance enough. Payments that name no nota count in the balance only.
  IF v_nota IS NOT NULL THEN
    SELECT greatest(coalesce(n.komisi_jumlah, 0)
        - coalesce((SELECT sum(b.bruto) FROM bayar_komisi b
                     WHERE b.toko_id = v_toko AND b.penerima_id = v_p.id AND b.nota_id = n.id
                       AND NOT EXISTS (SELECT 1 FROM mutasi_uang c WHERE c.bayar_komisi_id = b.id AND c.membalik_mutasi_id IS NOT NULL)), 0), 0)
      INTO v_sisa FROM nota n WHERE n.id = v_nota;
    IF v_bruto > v_sisa THEN
      PERFORM _tolak('KOMISI_MELEBIHI_SALDO', jsonb_build_object('saldo', v_sisa, 'nota_id', v_nota));
    END IF;
  END IF;
  -- 9. [review of K2] (decision 399) judged on the rate, not on this payment's pph21: a bruto whose pph21 rounds to 0
  -- (19 rupiah at 2.5 %) needs the identity too, so paying in small pieces does not get round the rule
  IF v_pj.komisi_dasar_persen > 0 AND v_pj.komisi_tarif_bp > 0
     AND NOT (v_p.jenis_identitas IN ('npwp', 'nik') AND coalesce(v_p.nomor_identitas ~ '^[0-9]{16}$', false)) THEN
    PERFORM _tolak('KOMISI_PERLU_IDENTITAS', jsonb_build_object('penerima_id', v_p.id));
  END IF;
  IF v_neto < 1 THEN PERFORM _tolak('KOMISI_TIDAK_VALID', jsonb_build_object('bruto', v_bruto, 'pph21', v_pph)); END IF;
  IF (r ->> 'neto_tampil')::bigint <> v_neto THEN                        -- 10
    PERFORM _tolak('KOMISI_BERUBAH', jsonb_build_object('bruto', v_bruto, 'pph21', v_pph, 'neto', v_neto));
  END IF;
END $$;

-- [review of rev 3.54] (decision 400) The recipient as the owner sees him in the request and as the payment row records
-- him: exactly {penerima_nama, jenis_identitas, nomor_identitas}, read from pelanggan now, nulls explicit. NULL when the
-- recipient does not exist (_periksa_komisi refuses that before).
CREATE OR REPLACE FUNCTION _potret_penerima_komisi(p_id uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('penerima_nama', p.nama, 'jenis_identitas', p.jenis_identitas, 'nomor_identitas', p.nomor_identitas)
    FROM pelanggan p WHERE p.id = p_id
$$;

-- bayar_komisi (4.10 "Komisi" [rev 3.53], decisions 389-391): {versi: 1, penerima_id, bruto, tempat: 'laci' | 'kas' |
-- 'rekening', nota_id | null, catatan | null, neto_tampil, persetujuan_id | null}. kasir, kasir_senior, pemilik (never
-- admin, the 4.5 matrix).
-- [rev 3.54] (decision 400, replaces decision 391's "no approval") A kasir's or kasir_senior's payment always needs an
-- approved, unused request of kind 'komisi' of this store, whatever the amount (there is no free limit); the pemilik
-- pays without one. The balance still bounds every payment.
--   1. caller; 2. payload (_rincian_komisi: bruto 1..9e12, neto_tampil 0..9e12, catatan <= 200, nota_id a uuid or
--      absent); steps 5-10 are _periksa_komisi, on the recipient's row, locked and written unchanged (see there);
--      kas and rekening the pemilik's only (PERAN_TIDAK_BOLEH {kolom: 'tempat', peran, toko_id}, as catat_kas_keluar for
--      rekening); 3. the store lock;
--   4. the place: laci needs today's open session of the store (_sesi_hari_ini: SESI_KAS_BELUM_DIBUKA,
--      SESI_KAS_HARI_LALU, as catat_kas_keluar; no free limit); kas and rekening are refused
--      BELUM_MULAI_JUAL {mulai_jual} before the store's first selling day (as catat_biaya);
--   5. the recipient exists and is not Umum (KOMISI_PENERIMA_TIDAK_VALID {penerima_id}); an inactive one may be paid;
--   6. nota_id, when given: a nota of this store whose komisi_penerima_id is the recipient, else NOTA_TIDAK_DITEMUKAN
--      {nota_id} (another store's nota and another recipient's alike); one that has ended is NOTA_SUDAH_BERAKHIR {nota_id};
--   7. the tax row in force on ctx.tanggal (_pengaturan_pajak_berlaku; none: PENGATURAN_PAJAK_TIDAK_ADA) gives
--      komisi_dasar_persen, komisi_tarif_bp and komisi_kode_objek; pph21 and neto by potong_komisi;
--   8. bruto <= the balance (_saldo_komisi), else KOMISI_MELEBIHI_SALDO {saldo}; then, when nota_id is given, bruto <=
--      that nota's komisi_jumlah less the payments naming it that are not cancelled, else KOMISI_MELEBIHI_SALDO
--      {saldo: what is left for the nota, never below 0, nota_id} [review of rev 3.54];
--   9. a rate above 0 (komisi_dasar_persen > 0 and komisi_tarif_bp > 0) needs the recipient's jenis_identitas 'npwp'
--      or 'nik' with a 16-digit nomor_identitas, also when this payment's pph21 rounds to 0, else
--      KOMISI_PERLU_IDENTITAS {penerima_id}; a neto below 1 (a rate of 100 %) is KOMISI_TIDAK_VALID {bruto, pph21};
--  10. neto_tampil (what the screen showed the cashier) must equal neto, else KOMISI_BERUBAH {bruto, pph21, neto};
--  11. on kas the office cash for neto (SALDO_KAS_KURANG {saldo, jumlah}); then [rev 3.54] (decision 400) the approval,
--      last, so a payment refused by any step above keeps its approval for a retry: a caller who is not the pemilik and
--      sends no persetujuan_id is MUATAN_TIDAK_VALID {kolom: 'persetujuan_id'} (pindah_uang's signal; the screen asks
--      the owner then); a persetujuan_id sent (by any role, the pemilik included) is used: _pakai_persetujuan with
--      nilai_banding = bruto and key 'muatan' = the six-key form of this payload (_rincian_komisi, as the request stored
--      it: an absent, null or blank nota_id or catatan is the same, any other key is not compared) with the recipient's
--      name and identity now (_potret_penerima_komisi), and oleh_pemilik: the decider must be pemilik of the store now
--      (PERSETUJUAN_SENDIRI_DILARANG) [review of rev 3.54]. Just before it, a request for this recipient whose stored
--      name or identity is not the present one is PERSETUJUAN_TIDAK_COCOK {persetujuan_id, kolom: 'penerima'}: the
--      owner approved a payment to somebody else (a used approval stays PERSETUJUAN_SUDAH_DIPAKAI);
--  12. the bayar_komisi row (the settings used, the name and identity snapshots, the session on laci) and its money
--      row: 'komisi_dibayar', −neto, the place and session, dated ctx.tanggal, catatan 'Komisi <name>' and '; <catatan>'
--      when given, cut to 200 characters, bayar_komisi_id and bayar_komisi_dibayar = the payment, [rev 3.54]
--      persetujuan_id when one was used; one audit row (on the money row, naming the payment).
-- data: {bayar_komisi: <row>, mutasi_uang: <row>, saldo: the balance after it}.
CREATE OR REPLACE FUNCTION _aksi_bayar_komisi(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_peran text; v_r jsonb; v_penerima uuid; v_bruto bigint; v_tempat text;
  v_t toko; v_s sesi_kas; v_p pelanggan; v_pj pengaturan_pajak; v_potong jsonb; v_pph bigint; v_neto bigint;
  v_saldo bigint; v_setuju uuid; v_potret jsonb; v_b bayar_komisi; v_u mutasi_uang;
BEGIN
  v_peran := _cek_pemanggil(ctx);                                        -- 1
  PERFORM _m_versi(m, 1);                                                -- 2
  v_r := _rincian_komisi(m, '');
  v_penerima := (v_r ->> 'penerima_id')::uuid;
  v_bruto := (v_r ->> 'bruto')::bigint;
  v_tempat := v_r ->> 'tempat';
  v_setuju := _m_uuid(m, 'persetujuan_id', false, 'persetujuan_id');     -- [rev 3.54] decision 400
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
  -- [review of rev 3.54] the recipient's row stays as it is until the payment commits: the identity judged, compared
  -- with the approval and stored is this one. FOR NO KEY UPDATE (as simpan_proyek), not FOR SHARE: the row is written
  -- below, and two stores paying one recipient at once, both sharing it, would deadlock there
  SELECT * INTO v_p FROM pelanggan WHERE id = v_penerima FOR NO KEY UPDATE;
  PERFORM _periksa_komisi(ctx, v_r);                                     -- 5-10
  v_pj := _pengaturan_pajak_berlaku(v_toko, v_tanggal);
  v_potong := potong_komisi(v_bruto, v_pj.komisi_dasar_persen, v_pj.komisi_tarif_bp);
  v_pph := (v_potong ->> 'pph21')::bigint;
  v_neto := (v_potong ->> 'neto')::bigint;
  IF v_tempat = 'kas' THEN PERFORM _cek_saldo_kas(v_toko, v_neto); END IF;   -- 11
  IF v_peran <> 'pemilik' AND v_setuju IS NULL THEN                      -- [rev 3.54] decision 400
    PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'persetujuan_id'));
  END IF;
  IF v_setuju IS NOT NULL THEN
    v_potret := _potret_penerima_komisi(v_p.id);                         -- [review of rev 3.54]
    IF EXISTS (SELECT 1 FROM permintaan_persetujuan q
                WHERE q.id = v_setuju AND q.jenis_baris = 'minta' AND q.toko_id = v_toko AND q.jenis_aksi = 'komisi'
                  AND q.rincian ->> 'penerima_id' = v_p.id::text
                  AND jsonb_build_object('penerima_nama', q.rincian -> 'penerima_nama', 'jenis_identitas', q.rincian -> 'jenis_identitas',
                        'nomor_identitas', q.rincian -> 'nomor_identitas') IS DISTINCT FROM v_potret)
       AND NOT EXISTS (SELECT 1 FROM permintaan_persetujuan q WHERE q.kunci_pakai = v_setuju) THEN
      PERFORM _tolak('PERSETUJUAN_TIDAK_COCOK', jsonb_build_object('persetujuan_id', v_setuju, 'kolom', 'penerima'));
    END IF;
    PERFORM _pakai_persetujuan(ctx, v_setuju, 'komisi', v_bruto, jsonb_build_object('muatan', v_r || v_potret, 'oleh_pemilik', true));
  END IF;
  -- [review of rev 3.54] the recipient's row written with its own values: under REPEATABLE READ a payment of the same
  -- recipient whose snapshot is older than this one (so it would not see it in the balance) then fails with 40001 at its
  -- own lock above, and the device resends (4.2). Nothing on the row changes, so no audit row.
  UPDATE pelanggan SET diubah_pada = diubah_pada WHERE id = v_p.id;
  INSERT INTO bayar_komisi (id, toko_id, penerima_id, tanggal, bruto, dasar_persen, tarif_bp, kode_objek, pph21, neto,   -- 12
      tempat, sesi_kas_id, nota_id, penerima_nama, jenis_identitas, nomor_identitas, catatan, dibuat_oleh,
      permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, v_p.id, v_tanggal, v_bruto, v_pj.komisi_dasar_persen, v_pj.komisi_tarif_bp,
      v_pj.komisi_kode_objek, v_pph, v_neto, v_tempat, v_s.id, (v_r ->> 'nota_id')::uuid, v_p.nama, v_p.jenis_identitas, v_p.nomor_identitas,
      v_r ->> 'catatan', ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_b;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama,
      pindah_uang_id, penerima, nomor_bukti, membalik_mutasi_id, slip_gaji_id, slip_gaji_dibayar,
      bayar_komisi_id, bayar_komisi_dibayar)
  VALUES (gen_random_uuid(), v_toko, v_tempat, v_s.id, 'komisi_dibayar', -v_neto, v_tanggal, v_waktu, NULL, NULL,
      NULL, NULL, v_setuju, left('Komisi ' || v_p.nama || coalesce('; ' || (v_r ->> 'catatan'), ''), 200), false, false,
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
    'nota_id', v_b.nota_id, 'saldo_sesudah', v_saldo)
    || CASE WHEN v_setuju IS NOT NULL THEN jsonb_build_object('persetujuan_id', v_setuju) ELSE '{}'::jsonb END);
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
