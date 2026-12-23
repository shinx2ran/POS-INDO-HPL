-- 0410_aksi_kas.sql: the cash-drawer actions: buka_sesi_kas (spec 4.4), tutup_sesi_kas, catat_kas_masuk,
-- catat_kas_keluar, setor_bank and terima_pembayaran_tempo (4.5, 4.10), with the helpers _uang_seharusnya_sesi (the expected drawer), _sesi_hari_ini
-- (today's open drawer) and _kwitansi_json (the receipt of a tempo payment).
-- Re-runnable: CREATE OR REPLACE FUNCTION only.

-- The expected drawer of a session (2.3.22): modal_awal + Σ mutasi_uang.jumlah of the session on 'laci'. One
-- formula for both closings: tutup_sesi_kas (counted) and the automatic close in buka_sesi_kas (rev 3.38).
CREATE OR REPLACE FUNCTION _uang_seharusnya_sesi(p_sesi uuid) RETURNS bigint
LANGUAGE sql STABLE AS $$
  SELECT (s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u
                                    WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0))::bigint
    FROM sesi_kas s WHERE s.id = p_sesi
$$;

-- buka_sesi_kas (4.4). [rev 3.38] (owner, 11 Dec 2026, decision 310) Step 4a: a session of the store still open
-- from an earlier day (tanggal < ctx.tanggal) is closed here, in the same transaction, as NOT counted:
-- tutup_otomatis true, ditutup_oleh = the caller, ditutup_pada = ctx.waktu, uang_seharusnya by _uang_seharusnya_sesi,
-- uang_dihitung, selisih and catatan_tutup NULL, no print request, an audit row of its own (sesudah.tutup_otomatis
-- true). Then today's session opens as asked and data.sesi_ditutup_otomatis = {id, tanggal} names the closed one.
-- An open session of the same date (or a later one) is still SESI_SUDAH_DIBUKA.
CREATE OR REPLACE FUNCTION _aksi_buka_sesi_kas(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx->>'toko_id')::uuid; v_waktu timestamptz := (ctx->>'waktu')::timestamptz;
  v_tanggal date := (ctx->>'tanggal')::date; v_t toko; v_s sesi_kas; v_modal bigint; v_catatan text;
  v_id uuid := gen_random_uuid(); v_peringatan jsonb := '[]'; v_seharusnya bigint; v_data jsonb;
BEGIN
  PERFORM _cek_pemanggil(ctx);                                           -- 1
  PERFORM _m_versi(m, 1);                                                -- 2
  v_modal := _m_uang(m, 'modal_awal', true, 'modal_awal', 0, 100000000);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  PERFORM _kunci_toko(v_toko);                                           -- 3
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  SELECT * INTO v_s FROM sesi_kas WHERE toko_terbuka = v_toko;           -- 4
  IF FOUND AND v_s.tanggal >= v_tanggal THEN
    PERFORM _tolak('SESI_SUDAH_DIBUKA', jsonb_build_object('sesi_kas_id', v_s.id,
      'tanggal', v_s.tanggal, 'dibuka_oleh', v_s.dibuka_oleh));
  END IF;
  IF v_s.id IS NOT NULL THEN                                             -- 4a [rev 3.38] from an earlier day
    v_seharusnya := _uang_seharusnya_sesi(v_s.id);
    UPDATE sesi_kas SET toko_terbuka = NULL, ditutup_oleh = ctx->>'uid', ditutup_pada = v_waktu,
           uang_seharusnya = v_seharusnya, uang_dihitung = NULL, selisih = NULL, catatan_tutup = NULL, tutup_otomatis = true
     WHERE id = v_s.id;
    PERFORM _audit(ctx, v_toko, 'sesi_kas', v_s.id::text, jsonb_build_object('ditutup_pada', NULL),
      jsonb_build_object('tutup_otomatis', true, 'tanggal', v_s.tanggal, 'uang_seharusnya', v_seharusnya,
                         'uang_dihitung', NULL, 'selisih', NULL));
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
  v_data := jsonb_build_object('sesi_kas', jsonb_build_object(
    'id', v_id, 'toko_id', v_toko, 'tanggal', v_tanggal, 'modal_awal', v_modal,
    'dibuka_oleh', ctx->>'uid', 'dibuka_pada', _iso(v_waktu)));
  IF v_s.id IS NOT NULL THEN                                             -- [rev 3.38] only when step 4a closed one
    v_data := v_data || jsonb_build_object('sesi_ditutup_otomatis', jsonb_build_object('id', v_s.id, 'tanggal', v_s.tanggal));
  END IF;
  RETURN jsonb_build_object('data', v_data, 'peringatan', v_peringatan); -- 8
END $$;

-- Today's open drawer of a store (5.3 step 13, 4.5 "session codes"): SESI_KAS_BELUM_DIBUKA when none is
-- open, SESI_KAS_HARI_LALU when the open one was opened on an earlier day (each day's cash belongs to that
-- day's closing). The caller holds the store lock.
CREATE OR REPLACE FUNCTION _sesi_hari_ini(ctx jsonb, p_toko uuid) RETURNS sesi_kas
LANGUAGE plpgsql AS $$
DECLARE v_s sesi_kas;
BEGIN
  SELECT * INTO v_s FROM sesi_kas WHERE toko_terbuka = p_toko;
  IF NOT FOUND THEN PERFORM _tolak('SESI_KAS_BELUM_DIBUKA'); END IF;
  IF v_s.tanggal < (ctx ->> 'tanggal')::date THEN
    PERFORM _tolak('SESI_KAS_HARI_LALU', jsonb_build_object('tanggal', v_s.tanggal, 'sesi_kas_id', v_s.id));
  END IF;
  RETURN v_s;
END $$;

-- tutup_sesi_kas (4.5): {sesi_kas_id, uang_dihitung, catatan, minta_cetak, perangkat}.
-- Expected drawer = modal_awal + Σ mutasi_uang.jumlah of the session on 'laci' (2.3.22; _uang_seharusnya_sesi).
-- [Builder decision] The summary's lists, for the store and the session's business date (sesi.tanggal):
--   per_jenis        Σ jumlah per mutasi_uang.jenis of this session's drawer rows (signed, as booked);
--   jumlah_nota, total_penjualan   the notas dated that day that had not ended (Koreksi/Batalkan) by the end of that day.
--                    [rev 3.56] One ended on a LATER day still counts, so a drawer closed a day late gives the figures it would
--                    have given that evening; the day it ended takes it off (next line). diskon, ongkir_disetujui and
--                    tempo_hari_ini read the same notas;
--   nota_hari_lalu_diakhiri   [rev 3.56] Σ total of the notas dated BEFORE that day replaced or cancelled on it (0 when
--                    none); total_penjualan minus it is the day's net sales, as VLaporanPenjualan;
--   diskon           those notas with a discount; ongkir_disetujui those whose fee used an 'ongkir' approval;
--   persetujuan      every decision ('putusan') made that day in the store on the till's own kinds, with sendiri = decided by the
--                    asker, and the nota that used it (by the using request), if any;
--   kas_keluar       this session's drawer rows of the money-out kinds, jumlah as a positive amount, nomor = the nota of
--                    the row, if any; a cancelled commission payment as a negative one ([rev 3.56]);
--   bayar_supplier   this session's drawer payments to suppliers (4.8);
--   koreksi_batal    kejadian_nota 'diganti' / 'dibatalkan' dated that day;
--   tempo_hari_ini   the tempo payments on notas dated that day;
--   retur_toqoo      flagged money rows of this session and flagged stock rows of that day (qty as text).
CREATE OR REPLACE FUNCTION _aksi_tutup_sesi_kas(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_id uuid; v_dihitung bigint; v_catatan text; v_cetak boolean; v_perangkat text;
  v_s sesi_kas; v_t toko; v_seharusnya bigint; v_antrian uuid; v_ringkasan jsonb;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_id := _m_uuid(m, 'sesi_kas_id', true, 'sesi_kas_id');
  v_dihitung := _m_uang(m, 'uang_dihitung', true, 'uang_dihitung', 0, 9000000000000);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  v_cetak := _m_bool(m, 'minta_cetak', 'minta_cetak', false);
  v_perangkat := _m_teks(m, 'perangkat', false, 'perangkat', 40);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  SELECT * INTO v_s FROM sesi_kas WHERE id = v_id AND toko_id = v_toko FOR UPDATE;
  IF NOT FOUND THEN PERFORM _tolak('SESI_TIDAK_DITEMUKAN', jsonb_build_object('sesi_kas_id', v_id)); END IF;
  IF v_s.ditutup_pada IS NOT NULL THEN
    PERFORM _tolak('SESI_SUDAH_DITUTUP', jsonb_build_object('ditutup_oleh', v_s.ditutup_oleh, 'ditutup_pada', _iso(v_s.ditutup_pada)));
  END IF;
  v_seharusnya := _uang_seharusnya_sesi(v_s.id);
  UPDATE sesi_kas SET toko_terbuka = NULL, ditutup_oleh = ctx ->> 'uid', ditutup_pada = v_waktu,
         uang_seharusnya = v_seharusnya, uang_dihitung = v_dihitung, selisih = v_dihitung - v_seharusnya, catatan_tutup = v_catatan
   WHERE id = v_s.id RETURNING * INTO v_s;
  v_ringkasan := _ringkasan_sesi(v_s.id);
  IF v_cetak THEN
    v_antrian := gen_random_uuid();
    INSERT INTO antrian_cetak (id, toko_id, jenis_dokumen, nota_id, pembayaran_id, sesi_kas_id, salinan, cetak_ulang,
        diminta_oleh, diminta_pada, perangkat, status, dicetak_pada, dicetak_oleh)
    VALUES (v_antrian, v_toko, 'ringkasan_kas', NULL, NULL, v_s.id, v_t.salinan_cetak, false,
        ctx ->> 'uid', v_waktu, v_perangkat, 'menunggu', NULL, NULL);
  END IF;
  PERFORM _audit(ctx, v_toko, 'sesi_kas', v_s.id::text, jsonb_build_object('ditutup_pada', NULL),
    jsonb_build_object('uang_seharusnya', v_seharusnya, 'uang_dihitung', v_dihitung, 'selisih', v_s.selisih));
  RETURN jsonb_build_object('data', jsonb_build_object('sesi_kas', _json_baris(to_jsonb(v_s)), 'ringkasan', v_ringkasan,
                            'antrian_cetak_id', v_antrian), 'peringatan', '[]'::jsonb);
END $$;

-- The closing summary of a session (tutup_sesi_kas; also for a reprint of the ringkasan_kas). Read-only.
-- [rev 3.45] kas_keluar lists every drawer money-out but bayar_supplier and setor_bank (their own lists), so also
-- the owner kinds bayar_pinjaman, beli_aset and setor_pajak (8.6 (3), decision 325).
-- [rev 3.49] (decision 340) pindah: the session's transfers with the office cash (jenis 'pindah' on laci), each with its
-- signed amount (plus from kas, minus to kas) and the header's dari and ke; never in kas_keluar (not money spent).
-- [rev 3.56] persetujuan lists only the kinds the till itself asks for (the list of the read PersetujuanMenunggu, and
-- pindah_uang): the answer goes to a kasir's device, who reads nothing of payroll (decision 372), purchases, supplier
-- payments or office expenses. An allowlist, so a later kind stays out until it is added here.
CREATE OR REPLACE FUNCTION _ringkasan_sesi(p_sesi uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  WITH s AS (SELECT * FROM sesi_kas WHERE id = p_sesi),
  n AS (SELECT x.* FROM nota x, s WHERE x.toko_id = s.toko_id AND x.tanggal = s.tanggal
          AND NOT EXISTS (SELECT 1 FROM kejadian_nota k WHERE k.nota_akhir = x.id AND k.tanggal <= s.tanggal)),   -- [rev 3.56] not one ended later
  u AS (SELECT x.* FROM mutasi_uang x, s WHERE x.sesi_kas_id = s.id AND x.tempat = 'laci')
  SELECT jsonb_build_object(
    'per_jenis', coalesce((SELECT jsonb_object_agg(q.jenis, q.j) FROM (SELECT jenis, sum(jumlah)::bigint AS j FROM u GROUP BY jenis) q), '{}'::jsonb),
    'jumlah_nota', (SELECT count(*) FROM n),
    'total_penjualan', (SELECT coalesce(sum(total), 0)::bigint FROM n),
    'nota_hari_lalu_diakhiri', (SELECT coalesce(sum(x.total), 0)::bigint FROM s JOIN kejadian_nota k ON k.toko_id = s.toko_id   -- [rev 3.56]
                                AND k.tanggal = s.tanggal AND k.jenis IN ('diganti', 'dibatalkan')
                              JOIN nota x ON x.id = k.nota_akhir AND x.tanggal < s.tanggal),
    'diskon', coalesce((SELECT jsonb_agg(jsonb_build_object('nomor', nomor, 'jumlah', diskon, 'persetujuan_id', diskon_persetujuan_id)
                                ORDER BY nomor) FROM n WHERE diskon > 0), '[]'::jsonb),
    'ongkir_disetujui', coalesce((SELECT jsonb_agg(jsonb_build_object('nomor', n.nomor, 'ongkir', n.ongkir, 'persetujuan_id', p.permintaan_id)
                                ORDER BY n.nomor) FROM n JOIN permintaan_persetujuan p ON p.jenis_baris = 'dipakai'
                                AND p.jenis_aksi = 'ongkir' AND p.toko_id = n.toko_id AND p.permintaan_aksi_id = n.permintaan_aksi_id), '[]'::jsonb),
    'persetujuan', coalesce((SELECT jsonb_agg(jsonb_build_object('id', mr.id, 'jenis_aksi', mr.jenis_aksi,
                                'nomor', coalesce((SELECT x.nomor FROM nota x WHERE x.id = mr.nota_id),
                                                  (SELECT x.nomor FROM permintaan_persetujuan d JOIN nota x
                                                      ON x.permintaan_aksi_id = d.permintaan_aksi_id AND x.toko_id = d.toko_id
                                                    WHERE d.kunci_pakai = mr.id LIMIT 1)),
                                'nilai_banding', mr.nilai_banding, 'diminta_oleh', mr.diminta_oleh,
                                'diputuskan_oleh', pt.diputuskan_oleh, 'keputusan', pt.keputusan, 'cara', pt.cara,
                                'catatan', pt.catatan, 'sendiri', pt.diputuskan_oleh = mr.diminta_oleh)
                                ORDER BY pt.dibuat_pada, pt.id)
                              FROM s JOIN permintaan_persetujuan pt ON pt.toko_id = s.toko_id AND pt.jenis_baris = 'putusan'
                                AND tanggal_wib(pt.dibuat_pada) = s.tanggal
                              JOIN permintaan_persetujuan mr ON mr.id = pt.permintaan_id
                                AND mr.jenis_aksi IN ('koreksi', 'batalkan', 'harga_manual', 'diskon', 'ongkir', 'tingkat_murah',   -- [rev 3.56]
                                                      'tempo_lewat', 'kas_keluar', 'nota_kertas', 'pindah_uang')), '[]'::jsonb),
    'kas_keluar', coalesce((SELECT jsonb_agg(jsonb_build_object('jenis', jenis, 'jumlah', -jumlah, 'catatan', catatan,
                                'dibuat_oleh', dibuat_oleh, 'persetujuan_id', persetujuan_id, 'utang_supplier_lama', utang_supplier_lama,
                                'nomor', (SELECT x.nomor FROM nota x WHERE x.id = u.nota_id))   -- [rev 3.56]
                                ORDER BY waktu, id) FROM u
                              WHERE jenis IN ('biaya', 'pembelian_tunai', 'prive', 'komisi_dibayar', 'pengembalian', 'kas_keluar_lain',
                                              'bayar_pinjaman', 'beli_aset', 'setor_pajak')   -- [rev 3.45]
                                -- [rev 3.56] a plus 'komisi_dibayar' row (batalkan_bayar_komisi) too, as bayar_supplier lists its reversals
                                AND (jumlah < 0 OR jenis = 'komisi_dibayar')), '[]'::jsonb),
    'pindah', coalesce((SELECT jsonb_agg(jsonb_build_object('jumlah', u.jumlah, 'dari', h.dari, 'ke', h.ke, 'catatan', u.catatan,
                                'dibuat_oleh', u.dibuat_oleh) ORDER BY u.waktu, u.id)
                              FROM u JOIN pindah_uang h ON h.id = u.pindah_uang_id WHERE u.jenis = 'pindah'), '[]'::jsonb),
    'bayar_supplier', coalesce((SELECT jsonb_agg(jsonb_build_object('supplier_nama', sp.nama, 'jumlah', -u.jumlah,
                                'referensi', ps.referensi, 'dibuat_oleh', u.dibuat_oleh) ORDER BY u.waktu, u.id)
                              FROM u JOIN pembayaran_supplier ps ON ps.id = u.pembayaran_supplier_id
                              JOIN supplier sp ON sp.id = ps.supplier_id WHERE u.jenis = 'bayar_supplier'), '[]'::jsonb),
    'koreksi_batal', coalesce((SELECT jsonb_agg(jsonb_build_object('nomor', x.nomor, 'jenis', k.jenis,
                                'nota_pengganti', (SELECT g.nomor FROM nota g WHERE g.id = k.nota_pengganti_id), 'alasan', k.alasan)
                                ORDER BY k.waktu, k.id)
                              FROM s JOIN kejadian_nota k ON k.toko_id = s.toko_id AND k.tanggal = s.tanggal
                                AND k.jenis IN ('diganti', 'dibatalkan') JOIN nota x ON x.id = k.nota_id), '[]'::jsonb),
    'tempo_hari_ini', coalesce((SELECT jsonb_agg(jsonb_build_object('nomor', n.nomor, 'pembeli_nama', n.pembeli_nama,
                                'jumlah', b.jumlah, 'jatuh_tempo', n.jatuh_tempo) ORDER BY n.nomor, b.id)
                              FROM n JOIN pembayaran b ON b.nota_id = n.id AND b.jenis = 'pada_nota' AND b.metode = 'tempo'), '[]'::jsonb),
    'retur_toqoo', coalesce((SELECT jsonb_agg(r.o ORDER BY r.w, r.i) FROM (
                                SELECT jsonb_build_object('tabel', 'mutasi_uang', 'id', u.id, 'jumlah_atau_qty', -u.jumlah,
                                  'catatan', u.catatan) AS o, u.waktu AS w, u.id AS i FROM u WHERE u.retur_toqoo
                                UNION ALL
                                SELECT jsonb_build_object('tabel', 'mutasi_stok', 'id', ms.id,
                                  'jumlah_atau_qty', (ms.qty::numeric(14,3))::text, 'catatan', ms.alasan), ms.waktu, ms.id
                                  FROM s JOIN mutasi_stok ms ON ms.toko_id = s.toko_id AND ms.tanggal = s.tanggal AND ms.retur_toqoo) r),
                            '[]'::jsonb))
$$;

-- catat_kas_masuk (4.5): {jenis: 'kas_masuk_lain', jumlah, catatan (required)} into today's drawer.
-- [rev 3.45] 8.6 (3), decision 325: optional sumber ('lain' when absent; stored on every new row) and tempat
-- ('laci' when absent). 'rekening' only for the pemilik (PERAN_TIDAK_BOLEH {kolom: 'tempat'}, as catat_kas_keluar),
-- with no session. Every earlier payload is read as before; the answer keeps its shape.
-- [rev 3.45] 'rekening' before the store's mulai_jual is BELUM_MULAI_JUAL {mulai_jual}, as catat_uang_pemilik
-- (the bank balance before that day is the opening position, 8.6 (5)); 'laci' is unchanged.
CREATE OR REPLACE FUNCTION _aksi_catat_kas_masuk(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_peran text; v_jumlah bigint; v_catatan text; v_tempat text; v_sumber text; v_s sesi_kas; v_id uuid := gen_random_uuid();
  v_mulai date;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  PERFORM _m_pilihan(m, 'jenis', false, 'jenis', ARRAY['kas_masuk_lain']);
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 1, 9000000000000);
  v_catatan := _m_teks(m, 'catatan', true, 'catatan', 200);
  v_tempat := coalesce(_m_pilihan(m, 'tempat', false, 'tempat', ARRAY['laci', 'rekening']), 'laci');
  v_sumber := coalesce(_m_pilihan(m, 'sumber', false, 'sumber', ARRAY['lain', 'bunga_bank', 'penjualan_aset_lain', 'klaim', 'pembulatan']), 'lain');
  IF v_tempat = 'rekening' AND v_peran <> 'pemilik' THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'tempat', 'peran', v_peran, 'toko_id', v_toko));
  END IF;
  PERFORM _kunci_toko(v_toko);
  IF v_tempat = 'rekening' THEN                            -- [rev 3.45]
    SELECT t.mulai_jual INTO v_mulai FROM toko t WHERE t.id = v_toko;
    IF (ctx ->> 'tanggal')::date < v_mulai THEN PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_mulai)); END IF;
  END IF;
  IF v_tempat = 'laci' THEN v_s := _sesi_hari_ini(ctx, v_toko); END IF;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama)
  VALUES (v_id, v_toko, v_tempat, v_s.id, 'kas_masuk_lain', v_jumlah, (ctx ->> 'tanggal')::date, v_waktu, NULL, NULL,
      NULL, NULL, NULL, v_catatan, false, false, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu,
      NULL, NULL, NULL, NULL, v_sumber, false);
  PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_id::text, NULL, jsonb_build_object('jenis', 'kas_masuk_lain', 'jumlah', v_jumlah,
    'tempat', v_tempat, 'sumber', v_sumber));
  RETURN jsonb_build_object('data', jsonb_build_object('mutasi_uang', jsonb_build_object('id', v_id, 'jumlah', v_jumlah)),
                            'peringatan', '[]'::jsonb);
END $$;

-- catat_kas_keluar (4.5, 4.10): {jenis, tempat, utang_supplier_lama, jumlah, catatan, persetujuan_id, retur_toqoo}.
-- [Builder decision] The kinds of money that are not a cash-out entry (bayar_supplier, setor_bank and the
-- money-in kinds) are JENIS_KAS_TIDAK_BOLEH {jenis}; any other unknown text is MUATAN_TIDAK_VALID.
-- [Builder decision] A persetujuan_id is used (kind 'kas_keluar', nilai_banding = the amount) whenever it is
-- given, also below the limit or on the bank account, as in simpan_nota.
-- [rev 3.45] 8.6 (3), decision 325: optional utang_lama (an opening other debt paid, 8.6 (5)): jenis
-- 'kas_keluar_lain' only, never with utang_supplier_lama, catatan of 5 characters at least as for
-- utang_supplier_lama (MUATAN_TIDAK_VALID {kolom}). [Builder decision] The six owner kinds of 8.6 (3) are
-- JENIS_KAS_TIDAK_BOLEH here (catat_uang_pemilik and the asset actions record them).
-- [rev 3.45] 8.6 (1): 'rekening' before the store's mulai_jual is BELUM_MULAI_JUAL {mulai_jual}, as
-- catat_kas_masuk; 'laci' is unchanged (practice use of the drawer before that day is outside the books).
-- [rev 3.53] (decision 393) jenis 'komisi_dibayar' is KOMISI_LEWAT_MENU_KOMISI {jenis}: a commission is paid only by
-- bayar_komisi, which names its recipient and withholds PPh 21. The rows written before stay and every sum counts them.
CREATE OR REPLACE FUNCTION _aksi_catat_kas_keluar(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_peran text; v_jenis text; v_tempat text; v_lama boolean; v_jumlah bigint; v_catatan text; v_setuju uuid; v_retur boolean;
  v_utang_lama boolean; v_t toko; v_s sesi_kas; v_id uuid := gen_random_uuid(); v_u mutasi_uang;
BEGIN
  v_peran := _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  IF _m_jenis(m, 'jenis') = 'string' AND m ->> 'jenis' IN ('bayar_supplier', 'setor_bank', 'penjualan', 'pelunasan_tempo',
                                                          'pelunasan_piutang_awal', 'kas_masuk_lain', 'deposit', 'pindah',   -- 'pindah': [rev 3.49]
                                                          'setoran_modal', 'terima_pinjaman', 'bayar_pinjaman', 'beli_aset',
                                                          'jual_aset', 'setor_pajak') THEN
    PERFORM _tolak('JENIS_KAS_TIDAK_BOLEH', jsonb_build_object('jenis', m ->> 'jenis'));
  END IF;
  IF _m_jenis(m, 'jenis') = 'string' AND m ->> 'jenis' = 'komisi_dibayar' THEN   -- [rev 3.53] (decision 393)
    PERFORM _tolak('KOMISI_LEWAT_MENU_KOMISI', jsonb_build_object('jenis', 'komisi_dibayar'));
  END IF;
  v_jenis := _m_pilihan(m, 'jenis', true, 'jenis',
                        ARRAY['biaya', 'pembelian_tunai', 'prive', 'pengembalian', 'kas_keluar_lain']);
  v_tempat := coalesce(_m_pilihan(m, 'tempat', false, 'tempat', ARRAY['laci', 'rekening']), 'laci');
  v_lama := _m_bool(m, 'utang_supplier_lama', 'utang_supplier_lama', false);
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 1, 9000000000000);
  v_catatan := _m_teks(m, 'catatan', true, 'catatan', 200);
  v_setuju := _m_uuid(m, 'persetujuan_id', false, 'persetujuan_id');
  v_retur := _m_bool(m, 'retur_toqoo', 'retur_toqoo', false);
  v_utang_lama := _m_bool(m, 'utang_lama', 'utang_lama', false);
  IF v_tempat = 'rekening' AND v_peran <> 'pemilik' THEN
    PERFORM _tolak('PERAN_TIDAK_BOLEH', jsonb_build_object('kolom', 'tempat', 'peran', v_peran, 'toko_id', v_toko));
  END IF;
  IF v_tempat = 'rekening' AND v_jenis NOT IN ('biaya', 'prive', 'kas_keluar_lain') THEN
    PERFORM _tolak('JENIS_TIDAK_BOLEH_DI_REKENING', jsonb_build_object('jenis', v_jenis));
  END IF;
  IF v_lama AND v_jenis <> 'kas_keluar_lain' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'utang_supplier_lama')); END IF;
  IF v_lama AND char_length(v_catatan) < 5 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'catatan')); END IF;
  IF v_retur AND v_jenis <> 'pengembalian' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'retur_toqoo')); END IF;
  IF v_utang_lama AND (v_jenis <> 'kas_keluar_lain' OR v_lama) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'utang_lama')); END IF;
  IF v_utang_lama AND char_length(v_catatan) < 5 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'catatan')); END IF;
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  IF v_tempat = 'rekening' AND (ctx ->> 'tanggal')::date < v_t.mulai_jual THEN       -- [rev 3.45]
    PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_t.mulai_jual));
  END IF;
  IF v_tempat = 'laci' THEN
    v_s := _sesi_hari_ini(ctx, v_toko);
    IF v_jumlah > v_t.batas_kas_keluar_bebas AND v_setuju IS NULL THEN
      PERFORM _tolak('KAS_KELUAR_PERLU_PERSETUJUAN', jsonb_build_object('batas', v_t.batas_kas_keluar_bebas, 'jumlah', v_jumlah));
    END IF;
  END IF;
  IF v_setuju IS NOT NULL THEN                              -- [rev 3.7] own kas_keluar above the limit, again at use (decision 190)
    PERFORM _pakai_persetujuan(ctx, v_setuju, 'kas_keluar', v_jumlah,
      jsonb_build_object('kas_keluar', v_jumlah, 'batas_bebas', v_t.batas_kas_keluar_bebas));
  END IF;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada, pinjaman_id, aset_tetap_id, jenis_pajak, masa, sumber, utang_lama)
  VALUES (v_id, v_toko, v_tempat, v_s.id, v_jenis, -v_jumlah, (ctx ->> 'tanggal')::date, v_waktu, NULL, NULL,
      NULL, NULL, v_setuju, v_catatan, v_lama, v_retur, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu,
      NULL, NULL, NULL, NULL, NULL, v_utang_lama)
  RETURNING * INTO v_u;
  PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_id::text, NULL,
    jsonb_build_object('jenis', v_jenis, 'tempat', v_tempat, 'jumlah', -v_jumlah, 'persetujuan_id', v_setuju)
    || CASE WHEN v_utang_lama THEN jsonb_build_object('utang_lama', true) ELSE '{}'::jsonb END);
  RETURN jsonb_build_object('data', jsonb_build_object('mutasi_uang', _json_baris(to_jsonb(v_u))), 'peringatan', '[]'::jsonb);
END $$;

-- setor_bank (4.5): {jumlah, referensi, catatan}: two rows, − on today's drawer, + on the bank account.
-- [Builder decision] mutasi_uang has no reference column: the stored catatan is "Ref <referensi>" and the
-- catatan joined by '; ' (≤ 200 together, else MUATAN_TIDAK_VALID {kolom: 'catatan'}).
-- [rev 3.56] Never more than the drawer's expected cash (as pindah_uang out of 'laci', decision 350): SALDO_LACI_KURANG
-- {saldo: _uang_seharusnya_sesi, jumlah}; exactly 0 left is allowed. Read under the store lock.
CREATE OR REPLACE FUNCTION _aksi_setor_bank(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_jumlah bigint; v_ref text; v_catatan text; v_s sesi_kas; v_saldo bigint; v_laci mutasi_uang; v_rek mutasi_uang;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 1, 9000000000000);
  v_ref := _m_teks(m, 'referensi', false, 'referensi', 100);
  v_catatan := concat_ws('; ', 'Ref ' || v_ref, _m_teks(m, 'catatan', false, 'catatan', 200));
  IF char_length(v_catatan) > 200 THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'catatan')); END IF;
  PERFORM _kunci_toko(v_toko);
  v_s := _sesi_hari_ini(ctx, v_toko);
  v_saldo := _uang_seharusnya_sesi(v_s.id);                              -- [rev 3.56]
  IF v_saldo < v_jumlah THEN PERFORM _tolak('SALDO_LACI_KURANG', jsonb_build_object('saldo', v_saldo, 'jumlah', v_jumlah)); END IF;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, 'laci', v_s.id, 'setor_bank', -v_jumlah, v_tanggal, v_waktu, NULL, NULL,
      NULL, NULL, NULL, nullif(v_catatan, ''), false, false, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_laci;
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, 'rekening', NULL, 'setor_bank', v_jumlah, v_tanggal, v_waktu, NULL, NULL,
      NULL, NULL, NULL, nullif(v_catatan, ''), false, false, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu)
  RETURNING * INTO v_rek;
  PERFORM _audit(ctx, v_toko, 'mutasi_uang', v_laci.id::text, NULL,
    jsonb_build_object('jenis', 'setor_bank', 'jumlah', v_jumlah, 'rekening_id', v_rek.id));
  RETURN jsonb_build_object('data', jsonb_build_object('mutasi_uang',
    jsonb_build_array(_json_baris(to_jsonb(v_laci)), _json_baris(to_jsonb(v_rek)))), 'peringatan', '[]'::jsonb);
END $$;

-- The receipt (kwitansi) of a tempo payment: everything the printed kwitansi shows, from stored rows only
-- (the nota or Piutang awal snapshot, the payment row with its kasir_nama). sisa_sesudah counts the
-- payments up to and including this one, so a reprint shows the same figures.
-- [Builder decision] The store header comes from the nota's snapshot; for a Piutang awal row (no nota) from
-- the toko row as it is now.
CREATE OR REPLACE FUNCTION _kwitansi_json(p_pembayaran uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object(
    'pembayaran_id', b.id, 'toko_id', b.toko_id, 'tanggal', b.tanggal, 'waktu', _iso(b.waktu),
    'kasir_uid', b.kasir_uid, 'kasir_nama', b.kasir_nama,
    'metode', b.metode, 'jumlah', b.jumlah, 'uang_diterima', b.uang_diterima, 'kembalian', b.kembalian, 'referensi', b.referensi,
    'nota_id', b.nota_id, 'piutang_awal_id', b.piutang_awal_id,
    'nomor', coalesce(n.nomor, a.nomor_asal), 'tanggal_dokumen', coalesce(n.tanggal, a.tanggal_asal),
    'jatuh_tempo', coalesce(n.jatuh_tempo, a.jatuh_tempo),
    'pelanggan_id', coalesce(n.pelanggan_id, a.pelanggan_id),
    'pembeli_nama', coalesce(n.pembeli_nama, (SELECT p.nama FROM pelanggan p WHERE p.id = a.pelanggan_id)),
    'toko', CASE WHEN n.id IS NOT NULL
                 THEN jsonb_build_object('nama_nota', n.toko_nama_nota, 'alamat', n.toko_alamat, 'npwp', n.toko_npwp,
                                         'telepon', n.toko_telepon, 'rekening_bank', n.toko_rekening_bank, 'merek', n.toko_merek)
                 ELSE (SELECT jsonb_build_object('nama_nota', t.nama_nota, 'alamat', t.alamat, 'npwp', t.npwp,
                                                 'telepon', t.telepon, 'rekening_bank', t.rekening_bank, 'merek', t.merek_cetak)
                         FROM toko t WHERE t.id = b.toko_id) END,
    'tagihan', q.tagihan, 'sisa_sebelum', q.tagihan - q.dibayar_sebelum, 'sisa_sesudah', q.tagihan - q.dibayar_sebelum - b.jumlah)
    FROM pembayaran b
    LEFT JOIN nota n ON n.id = b.nota_id
    LEFT JOIN piutang_awal a ON a.id = b.piutang_awal_id
    CROSS JOIN LATERAL (SELECT
        CASE WHEN b.nota_id IS NOT NULL
             THEN (SELECT coalesce(sum(x.jumlah), 0) FROM pembayaran x WHERE x.nota_id = b.nota_id AND x.jenis = 'pada_nota' AND x.metode = 'tempo')
             ELSE a.jumlah END::bigint AS tagihan,
        (SELECT coalesce(sum(x.jumlah), 0) FROM pembayaran x
          WHERE x.jenis = 'pelunasan' AND (x.nota_id = b.nota_id OR x.piutang_awal_id = b.piutang_awal_id)
            AND (x.waktu, x.id) < (b.waktu, b.id))::bigint AS dibayar_sebelum) q
   WHERE b.id = p_pembayaran
$$;

-- terima_pembayaran_tempo (4.5): {nota_id | piutang_awal_id (exactly one), metode: 'tunai'|'transfer', jumlah,
-- uang_diterima, referensi, minta_cetak, salinan, perangkat}. One 'pelunasan' row, its money row
-- (pelunasan_tempo / pelunasan_piutang_awal: tunai into today's drawer, transfer on the account), and the
-- kwitansi on the print list when asked. [Builder decision] data also carries kwitansi (_kwitansi_json),
-- the receipt the device prints directly.
-- [Builder decision] A nota of this store without tempo is TAGIHAN_TIDAK_DITEMUKAN; an ended nota
-- (Koreksi / Batalkan) is NOTA_SUDAH_BERAKHIR (its debt moved to the replacement or was cancelled).
CREATE OR REPLACE FUNCTION _aksi_terima_pembayaran_tempo(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx ->> 'toko_id')::uuid; v_waktu timestamptz := (ctx ->> 'waktu')::timestamptz;
  v_tanggal date := (ctx ->> 'tanggal')::date;
  v_nota uuid; v_awal uuid; v_metode text; v_jumlah bigint; v_uang bigint; v_ref text; v_cetak boolean; v_salinan int;
  v_perangkat text; v_t toko; v_n nota; v_a piutang_awal; v_tagihan bigint; v_sisa bigint; v_s sesi_kas;
  v_id uuid := gen_random_uuid(); v_antrian uuid; v_kasir text;
BEGIN
  PERFORM _cek_pemanggil(ctx);
  PERFORM _m_versi(m, 1);
  v_nota := _m_uuid(m, 'nota_id', false, 'nota_id');
  v_awal := _m_uuid(m, 'piutang_awal_id', false, 'piutang_awal_id');
  IF (v_nota IS NULL) = (v_awal IS NULL) THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'nota_id')); END IF;
  v_metode := _m_pilihan(m, 'metode', true, 'metode', ARRAY['tunai', 'transfer']);
  v_jumlah := _m_uang(m, 'jumlah', true, 'jumlah', 1, 9000000000000);
  v_uang := _m_uang(m, 'uang_diterima', false, 'uang_diterima', 0, 9000000000000);
  v_ref := _m_teks(m, 'referensi', false, 'referensi', 100);
  IF v_uang IS NOT NULL AND v_metode <> 'tunai' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'uang_diterima')); END IF;
  IF v_ref IS NOT NULL AND v_metode <> 'transfer' THEN PERFORM _tolak('MUATAN_TIDAK_VALID', jsonb_build_object('kolom', 'referensi')); END IF;
  v_cetak := _m_bool(m, 'minta_cetak', 'minta_cetak', false);
  v_salinan := _m_int(m, 'salinan', false, 'salinan', 1, 5);
  v_perangkat := _m_teks(m, 'perangkat', false, 'perangkat', 40);
  PERFORM _kunci_toko(v_toko);
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  IF v_nota IS NOT NULL THEN
    SELECT * INTO v_n FROM nota WHERE id = v_nota AND toko_id = v_toko;
    IF NOT FOUND THEN PERFORM _tolak('TAGIHAN_TIDAK_DITEMUKAN', jsonb_build_object('nota_id', v_nota)); END IF;
    v_tagihan := coalesce((SELECT sum(jumlah) FROM pembayaran WHERE nota_id = v_nota AND jenis = 'pada_nota' AND metode = 'tempo'), 0);
    IF v_tagihan = 0 THEN PERFORM _tolak('TAGIHAN_TIDAK_DITEMUKAN', jsonb_build_object('nota_id', v_nota)); END IF;
    IF EXISTS (SELECT 1 FROM kejadian_nota WHERE nota_akhir = v_nota) THEN
      PERFORM _tolak('NOTA_SUDAH_BERAKHIR', jsonb_build_object('nota_id', v_nota, 'nomor', v_n.nomor));
    END IF;
    v_sisa := v_tagihan - coalesce((SELECT sum(jumlah) FROM pembayaran WHERE nota_id = v_nota AND jenis = 'pelunasan'), 0);
  ELSE
    SELECT * INTO v_a FROM piutang_awal WHERE id = v_awal AND toko_id = v_toko;
    IF NOT FOUND THEN PERFORM _tolak('TAGIHAN_TIDAK_DITEMUKAN', jsonb_build_object('piutang_awal_id', v_awal)); END IF;
    v_sisa := v_a.jumlah - coalesce((SELECT sum(jumlah) FROM pembayaran WHERE piutang_awal_id = v_awal AND jenis = 'pelunasan'), 0);
    -- [rev 3.45] (8.6 point 1, decision 325) an opening receivable is the position on the day before mulai_jual, and
    -- ledger rows count from mulai_jual: a payment before that day would lower it with money outside the books.
    IF (ctx ->> 'tanggal')::date < v_t.mulai_jual THEN
      PERFORM _tolak('BELUM_MULAI_JUAL', jsonb_build_object('mulai_jual', v_t.mulai_jual));
    END IF;
  END IF;
  IF v_sisa <= 0 THEN PERFORM _tolak('TAGIHAN_SUDAH_LUNAS'); END IF;
  IF v_jumlah > v_sisa THEN PERFORM _tolak('BAYAR_LEBIH_DARI_SISA', jsonb_build_object('sisa', v_sisa, 'jumlah', v_jumlah)); END IF;
  IF v_metode = 'tunai' THEN
    v_uang := coalesce(v_uang, v_jumlah);
    IF v_uang < v_jumlah THEN PERFORM _tolak('UANG_KURANG', jsonb_build_object('jumlah', v_jumlah, 'uang_diterima', v_uang)); END IF;
    v_s := _sesi_hari_ini(ctx, v_toko);
  END IF;
  SELECT nama INTO v_kasir FROM pengguna WHERE uid = ctx ->> 'uid';
  INSERT INTO pembayaran (id, toko_id, nota_id, piutang_awal_id, jenis, metode, jumlah, uang_diterima, kembalian, referensi,
      nota_asal_id, tanggal, waktu, sesi_kas_id, kasir_uid, kasir_nama, permintaan_aksi_id, dibuat_pada)
  VALUES (v_id, v_toko, v_nota, v_awal, 'pelunasan', v_metode, v_jumlah, v_uang, v_uang - v_jumlah, v_ref,
      NULL, v_tanggal, v_waktu, v_s.id, ctx ->> 'uid', v_kasir, (ctx ->> 'permintaan_id')::uuid, v_waktu);
  INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, nota_id, pembayaran_id,
      piutang_awal_id, pembayaran_supplier_id, persetujuan_id, catatan, utang_supplier_lama, retur_toqoo,
      dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, CASE v_metode WHEN 'tunai' THEN 'laci' ELSE 'rekening' END, v_s.id,
      CASE WHEN v_nota IS NOT NULL THEN 'pelunasan_tempo' ELSE 'pelunasan_piutang_awal' END, v_jumlah, v_tanggal, v_waktu,
      v_nota, v_id, v_awal, NULL, NULL, NULL, false, false, ctx ->> 'uid', (ctx ->> 'permintaan_id')::uuid, v_waktu);
  IF v_cetak THEN
    v_antrian := gen_random_uuid();
    INSERT INTO antrian_cetak (id, toko_id, jenis_dokumen, nota_id, pembayaran_id, sesi_kas_id, salinan, cetak_ulang,
        diminta_oleh, diminta_pada, perangkat, status, dicetak_pada, dicetak_oleh)
    VALUES (v_antrian, v_toko, 'kwitansi', NULL, v_id, NULL, coalesce(v_salinan, v_t.salinan_cetak), false,
        ctx ->> 'uid', v_waktu, v_perangkat, 'menunggu', NULL, NULL);
  END IF;
  PERFORM _audit(ctx, v_toko, 'pembayaran', v_id::text, NULL, jsonb_build_object('jenis', 'pelunasan', 'metode', v_metode,
    'jumlah', v_jumlah, 'nota_id', v_nota, 'piutang_awal_id', v_awal, 'sisa_sesudah', v_sisa - v_jumlah));
  RETURN jsonb_build_object('data', jsonb_build_object(
    'pembayaran', jsonb_build_object('id', v_id, 'sisa_sesudah', v_sisa - v_jumlah),
    'kwitansi', _kwitansi_json(v_id), 'antrian_cetak_id', v_antrian), 'peringatan', '[]'::jsonb);
END $$;
