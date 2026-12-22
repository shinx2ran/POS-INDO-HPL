-- 0300_amplop.sql: the envelope and the entry points (spec 4.1, 4.2, 7.1-7.4, 9).
--   _proses_aksi                    envelope checks, key lock and replay, the inner block, the logs
--   _jalankan_badan                 static CASE over the action -> _aksi_<aksi>(ctx, m)
--   _jalankan                       the shared part of the generic entries: process, then store the record
--   jalankan_aksi                   routes A and C (jalur from the login's membership in pos_peran_fungsi)
--   jalankan_aksi_server            jalur S (server.gql NO_ACCESS operations, 7.4)
--   jalankan_aksi_pipa              jalur T (pipeline tools; owner only)
--   _permintaan_aksi_proses         route B trigger (permintaan_aksi_a_proses): slips with jalur B, S or H
--   pasang_awal                     the one-time bootstrap (4.5), not an action
--   <aksi>(...)                     the public entry of each action built so far (tools and tests)
-- _jalankan_aksi_pada (the time-shifted entry) lives only in db/latihan/9000_waktu_uji.sql (9).
-- Clock reads: only in jalankan_aksi, jalankan_aksi_server, jalankan_aksi_pipa, the route B trigger,
-- the duration measurement in _proses_aksi (clock_timestamp) and pasang_awal (lint.test.ts).
-- Re-runnable: CREATE OR REPLACE FUNCTION; DROP TRIGGER IF EXISTS + CREATE TRIGGER.

-- The action bodies built so far; every other action of _matriks_aksi refuses AKSI_BELUM_TERSEDIA after
-- the caller check (so a stranger still gets BUKAN_ANGGOTA, 10.2 keanggotaan.test.ts).
-- The two jalur-H actions (buka_tautan_hitung, kirim_hitung) check their caller with _cek_tautan (4.9), never
-- _cek_pemanggil: their caller is a link, never a member.
CREATE OR REPLACE FUNCTION _jalankan_badan(ctx jsonb, m jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
  CASE ctx ->> 'aksi'
    WHEN 'buka_sesi_kas'           THEN RETURN _aksi_buka_sesi_kas(ctx, m);
    WHEN 'simpan_toko'             THEN RETURN _aksi_simpan_toko(ctx, m);
    WHEN 'tambah_pengaturan_pajak' THEN RETURN _aksi_tambah_pengaturan_pajak(ctx, m);
    WHEN 'simpan_barang'           THEN RETURN _aksi_simpan_barang(ctx, m);
    WHEN 'ubah_harga'              THEN RETURN _aksi_ubah_harga(ctx, m);
    WHEN 'impor_barang'            THEN RETURN _aksi_impor_barang(ctx, m);
    WHEN 'simpan_pelanggan'        THEN RETURN _aksi_simpan_pelanggan(ctx, m);
    WHEN 'simpan_syarat_pelanggan' THEN RETURN _aksi_simpan_syarat_pelanggan(ctx, m);
    WHEN 'simpan_proyek'           THEN RETURN _aksi_simpan_proyek(ctx, m);   -- [rev 3.52] (decision 385)
    WHEN 'impor_pelanggan'         THEN RETURN _aksi_impor_pelanggan(ctx, m);
    WHEN 'ubah_keanggotaan'        THEN RETURN _aksi_ubah_keanggotaan(ctx, m);
    WHEN 'simpan_pengguna'         THEN RETURN _aksi_simpan_pengguna(ctx, m);
    WHEN 'simpan_pin'              THEN RETURN _aksi_simpan_pin(ctx, m);
    WHEN 'catat_coba_pin'          THEN RETURN _aksi_catat_coba_pin(ctx, m);
    WHEN 'simpan_nota'             THEN RETURN _aksi_simpan_nota(ctx, m);
    WHEN 'simpan_keranjang'        THEN RETURN _aksi_simpan_keranjang(ctx, m);
    WHEN 'tutup_sesi_kas'          THEN RETURN _aksi_tutup_sesi_kas(ctx, m);
    WHEN 'catat_kas_masuk'         THEN RETURN _aksi_catat_kas_masuk(ctx, m);
    WHEN 'catat_kas_keluar'        THEN RETURN _aksi_catat_kas_keluar(ctx, m);
    WHEN 'setor_bank'              THEN RETURN _aksi_setor_bank(ctx, m);
    WHEN 'terima_pembayaran_tempo' THEN RETURN _aksi_terima_pembayaran_tempo(ctx, m);
    WHEN 'minta_cetak'             THEN RETURN _aksi_minta_cetak(ctx, m);
    WHEN 'tandai_cetak'            THEN RETURN _aksi_tandai_cetak(ctx, m);
    WHEN 'tahan_nota'              THEN RETURN _aksi_tahan_nota(ctx, m);
    WHEN 'lanjutkan_nota_ditahan'  THEN RETURN _aksi_lanjutkan_nota_ditahan(ctx, m);
    WHEN 'minta_persetujuan'       THEN RETURN _aksi_minta_persetujuan(ctx, m);
    WHEN 'putuskan_persetujuan'    THEN RETURN _aksi_putuskan_persetujuan(ctx, m);
    WHEN 'koreksi_nota'            THEN RETURN _aksi_koreksi_nota(ctx, m);
    WHEN 'batalkan_nota'           THEN RETURN _aksi_batalkan_nota(ctx, m);
    WHEN 'simpan_supplier'              THEN RETURN _aksi_simpan_supplier(ctx, m);
    WHEN 'simpan_syarat_supplier'       THEN RETURN _aksi_simpan_syarat_supplier(ctx, m);
    WHEN 'impor_supplier'               THEN RETURN _aksi_impor_supplier(ctx, m);
    WHEN 'simpan_pembelian'             THEN RETURN _aksi_simpan_pembelian(ctx, m);
    WHEN 'catat_faktur_masukan'         THEN RETURN _aksi_catat_faktur_masukan(ctx, m);
    WHEN 'koreksi_pembelian'            THEN RETURN _aksi_koreksi_pembelian(ctx, m);
    WHEN 'batalkan_pembelian'           THEN RETURN _aksi_batalkan_pembelian(ctx, m);
    WHEN 'simpan_pembagian_ongkir'      THEN RETURN _aksi_simpan_pembagian_ongkir(ctx, m);
    WHEN 'batalkan_pembagian_ongkir'    THEN RETURN _aksi_batalkan_pembagian_ongkir(ctx, m);
    WHEN 'kaitkan_kas_pembelian'        THEN RETURN _aksi_kaitkan_kas_pembelian(ctx, m);
    WHEN 'bayar_supplier'               THEN RETURN _aksi_bayar_supplier(ctx, m);
    WHEN 'batalkan_pembayaran_supplier' THEN RETURN _aksi_batalkan_pembayaran_supplier(ctx, m);
    WHEN 'putuskan_ppn_masukan'         THEN RETURN _aksi_putuskan_ppn_masukan(ctx, m);
    WHEN 'simpan_nota_kertas'           THEN RETURN _aksi_simpan_nota_kertas(ctx, m);
    WHEN 'sesuaikan_stok'               THEN RETURN _aksi_sesuaikan_stok(ctx, m);
    WHEN 'muat_saldo_awal'              THEN RETURN _aksi_muat_saldo_awal(ctx, m);
    WHEN 'mulai_opname'                 THEN RETURN _aksi_mulai_opname(ctx, m);
    WHEN 'buat_tautan_hitung'           THEN RETURN _aksi_buat_tautan_hitung(ctx, m);
    WHEN 'tarik_tautan_hitung'          THEN RETURN _aksi_tarik_tautan_hitung(ctx, m);
    WHEN 'buka_tautan_hitung'           THEN RETURN _aksi_buka_tautan_hitung(ctx, m);
    WHEN 'kirim_hitung'                 THEN RETURN _aksi_kirim_hitung(ctx, m);
    WHEN 'kirim_hitung_pc'              THEN RETURN _aksi_kirim_hitung_pc(ctx, m);   -- [rev 3.21] (decision 291)
    WHEN 'tutup_hitung_opname'          THEN RETURN _aksi_tutup_hitung_opname(ctx, m);
    WHEN 'setujui_opname'               THEN RETURN _aksi_setujui_opname(ctx, m);
    WHEN 'batalkan_opname'              THEN RETURN _aksi_batalkan_opname(ctx, m);
    WHEN 'catat_coretax'                THEN RETURN _aksi_catat_coretax(ctx, m);
    WHEN 'catat_uang_pemilik'            THEN RETURN _aksi_catat_uang_pemilik(ctx, m);   -- [rev 3.45] (decision 325)
    WHEN 'pindah_uang'                   THEN RETURN _aksi_pindah_uang(ctx, m);   -- [rev 3.49] (decision 339)
    WHEN 'catat_biaya'                   THEN RETURN _aksi_catat_biaya(ctx, m);   -- [rev 3.49] (decision 343)
    WHEN 'batalkan_biaya'                THEN RETURN _aksi_batalkan_biaya(ctx, m);   -- [rev 3.49] (decision 345)
    WHEN 'simpan_kategori_biaya'         THEN RETURN _aksi_simpan_kategori_biaya(ctx, m);   -- [rev 3.49] (decision 346)
    WHEN 'tandai_kategori_biaya'         THEN RETURN _aksi_tandai_kategori_biaya(ctx, m);   -- [rev 3.49] (decision 346)
    WHEN 'simpan_aset_tetap'             THEN RETURN _aksi_simpan_aset_tetap(ctx, m);   -- [rev 3.45] (decision 325)
    WHEN 'lepas_aset_tetap'              THEN RETURN _aksi_lepas_aset_tetap(ctx, m);   -- [rev 3.45] (decision 325)
    WHEN 'simpan_pinjaman'               THEN RETURN _aksi_simpan_pinjaman(ctx, m);   -- [rev 3.45] (decision 325)
    WHEN 'simpan_saldo_awal_neraca'      THEN RETURN _aksi_simpan_saldo_awal_neraca(ctx, m);   -- [rev 3.45] (decision 325)
    WHEN 'cek_faktur_masukan'            THEN RETURN _aksi_cek_faktur_masukan(ctx, m);   -- [rev 3.48] (decision 335)
    WHEN 'simpan_po'                     THEN RETURN _aksi_simpan_po(ctx, m);   -- [rev 3.50] (decision 354)
    WHEN 'putuskan_po'                   THEN RETURN _aksi_putuskan_po(ctx, m);   -- [rev 3.50] (decision 354)
    WHEN 'batalkan_po'                   THEN RETURN _aksi_batalkan_po(ctx, m);   -- [rev 3.50] (decision 354)
    WHEN 'tutup_po'                      THEN RETURN _aksi_tutup_po(ctx, m);   -- [rev 3.50] (decision 354)
    WHEN 'simpan_karyawan'               THEN RETURN _aksi_simpan_karyawan(ctx, m);   -- [rev 3.51] (decision 373)
    WHEN 'simpan_slip_gaji'              THEN RETURN _aksi_simpan_slip_gaji(ctx, m);   -- [rev 3.51] (decision 374)
    WHEN 'batalkan_slip_gaji'            THEN RETURN _aksi_batalkan_slip_gaji(ctx, m);   -- [rev 3.51] (decision 375)
    WHEN 'bayar_gaji'                    THEN RETURN _aksi_bayar_gaji(ctx, m);   -- [rev 3.51] (decision 379)
    WHEN 'bayar_komisi'                  THEN RETURN _aksi_bayar_komisi(ctx, m);   -- [rev 3.53] (decision 391)
    WHEN 'batalkan_bayar_komisi'         THEN RETURN _aksi_batalkan_bayar_komisi(ctx, m);   -- [rev 3.53] (decision 392)
    ELSE
      PERFORM _cek_pemanggil(ctx);
      PERFORM _tolak('AKSI_BELUM_TERSEDIA', jsonb_build_object('aksi', ctx ->> 'aksi'));
  END CASE;
  RETURN NULL;
END $$;

-- The envelope (4.2). Builds the permintaan_aksi record; the caller stores it (routes A, C, S, T through
-- _jalankan) or returns it from the BEFORE INSERT trigger (route B, and the S/H slips).
-- Builder decisions beyond the 4.2 sketch:
--   * ctx.waktu is written with microseconds in UTC ("...Z"), so (ctx->>'waktu')::timestamptz is p_waktu
--     exactly, whatever the session TimeZone;
--   * an action of _aksi_rahasia keeps only the stub of its payload, from the start, and the replay
--     compares stubs;
--   * a request whose kunci or toko is NULL (refused MUATAN_TIDAK_VALID) is stored with the nil uuid in
--     those NOT NULL columns by _jalankan (the slip insert cannot carry a NULL there).
CREATE OR REPLACE FUNCTION _proses_aksi(
  p_id uuid, p_waktu timestamptz, p_jalur text, p_aksi text,
  p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb
) RETURNS permintaan_aksi LANGUAGE plpgsql AS $$
DECLARE
  r permintaan_aksi; v_lama permintaan_aksi; ctx jsonb; v_hasil jsonb;
  v_kode text; v_pesan text; v_hint text; v_state text; v_detail text; v_konteks text;
  v_mulai timestamptz := clock_timestamp(); v_ref uuid; v_rincian jsonb;
BEGIN
  r.id := p_id; r.kunci := p_kunci; r.toko_id := p_toko; r.aksi := coalesce(p_aksi, '');
  r.muatan := CASE WHEN _aksi_rahasia(p_aksi) THEN _muatan_stub(p_muatan) ELSE coalesce(p_muatan, 'null'::jsonb) END;
  r.uid_pemanggil := coalesce(p_uid, '');
  r.jalur := p_jalur; r.dibuat_pada := p_waktu;
  PERFORM set_config('pos.rutin', coalesce(p_aksi, '?'), true);
  PERFORM set_config('lock_timeout', '5s', true);   -- a lock wait becomes 55P03 -> SIBUK, caught and logged

  -- 1. envelope checks (no lock needed; a refusal here is logged like any other)
  v_kode := CASE
    -- [rev 3.10] (decision 237) kirim_hitung may carry 393,216 bytes (1,500 count rows of about 190 bytes
    -- each as jsonb text); [rev 3.21] (decision 291) kirim_hitung_pc the same (1,500 rows with a note of
    -- at most 80 characters); every other action 262,144
    WHEN p_muatan IS NOT NULL
         AND octet_length(p_muatan::text) > CASE WHEN p_aksi IN ('kirim_hitung', 'kirim_hitung_pc') THEN 393216 ELSE 262144 END
      THEN 'MUATAN_TERLALU_BESAR'
    WHEN p_kunci IS NULL OR p_toko IS NULL OR p_aksi IS NULL
         OR p_muatan IS NULL OR jsonb_typeof(p_muatan) <> 'object' THEN 'MUATAN_TIDAK_VALID'
    WHEN coalesce(p_uid, '') = ''                    THEN 'PENGGUNA_TIDAK_DIKENAL'
    WHEN NOT _aksi_dikenal(p_aksi)                   THEN 'AKSI_TIDAK_DIKENAL'
    WHEN NOT (p_jalur = ANY (_jalur_boleh(p_aksi)))  THEN 'JALUR_TIDAK_BOLEH'
  END;

  IF v_kode IS NULL THEN
    -- 2. key lock and replay: only an 'ok' answer is final
    -- Under REPEATABLE READ or SERIALIZABLE the snapshot was taken before this lock, so a call that had to
    -- wait cannot see what the holder committed: it fails with 40001, unlogged, and the device resends (4.2).
    -- [Builder decision] Raised here on any wait, not left to the first unique violation (23505 would be
    -- logged as BENTROK_DATA); a holder that rolled back costs one resend.
    IF NOT pg_try_advisory_xact_lock(7101, hashtext(p_kunci::text)) THEN
      PERFORM pg_advisory_xact_lock(7101, hashtext(p_kunci::text));
      IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = 'serialization_failure',
          MESSAGE = 'could not serialize access: the same key was in flight';
      END IF;
    END IF;
    SELECT * INTO v_lama FROM permintaan_aksi WHERE kunci_tetap = p_kunci;
    IF FOUND THEN
      IF v_lama.aksi = p_aksi AND v_lama.toko_id = p_toko
         AND v_lama.uid_pemanggil = p_uid AND v_lama.muatan = r.muatan THEN
        r.hasil := 'ulangan'; r.kode := 'OK';
        r.jawaban := v_lama.jawaban || jsonb_build_object('ulangan', true);
      ELSE
        v_kode := 'KUNCI_SUDAH_DIPAKAI'; r.hasil := 'kunci_bentrok';
      END IF;
    END IF;
  END IF;

  IF v_kode IS NULL AND r.hasil IS NULL THEN
    ctx := jsonb_build_object(
      'waktu', to_char(p_waktu AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'tanggal', tanggal_wib(p_waktu), 'jalur', p_jalur,
      'aksi', p_aksi, 'uid', p_uid, 'toko_id', p_toko, 'kunci', p_kunci, 'permintaan_id', p_id);
    -- 3. inner block = subtransaction: any refusal or error undoes every write of the action
    BEGIN
      v_hasil := _jalankan_badan(ctx, p_muatan);
      r.hasil := 'ok'; r.kode := 'OK'; r.kunci_tetap := p_kunci;
      r.jawaban := jsonb_build_object('ok', true, 'kode', 'OK', 'pesan', pesan_kode('OK'),
        'aksi', p_aksi, 'kunci', p_kunci, 'ulangan', false, 'ref_galat', NULL,
        'data', v_hasil -> 'data', 'rincian', NULL,
        'peringatan', coalesce(v_hasil -> 'peringatan', '[]'::jsonb));
    EXCEPTION
      WHEN SQLSTATE 'PT400' THEN
        GET STACKED DIAGNOSTICS v_kode = MESSAGE_TEXT, v_pesan = PG_EXCEPTION_DETAIL, v_hint = PG_EXCEPTION_HINT;
        r.hasil := 'ditolak';
        v_rincian := _jsonb_aman(v_hint);
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_pesan = MESSAGE_TEXT,
                                v_detail = PG_EXCEPTION_DETAIL, v_konteks = PG_EXCEPTION_CONTEXT;
        IF v_state LIKE '40%' THEN RAISE; END IF;      -- deadlock/serialization: whole request fails, device resends
        r.hasil := 'galat'; v_kode := _kode_dari_sqlstate(v_state);
        v_rincian := jsonb_build_object('sqlstate', v_state, 'message', v_pesan, 'detail', v_detail, 'context', v_konteks);
        v_pesan := NULL;
    END;
  END IF;

  -- 4. refusals and errors: logged at the OUTER level, so the log row survives
  IF v_kode IS NOT NULL THEN
    r.hasil := coalesce(r.hasil, 'ditolak'); r.kode := v_kode;
    v_pesan := coalesce(v_pesan, pesan_kode(v_kode), 'Terjadi kesalahan (' || v_kode || ')');
    -- [rev 3.10] (decision 245) and every refused or failed jalur-H call: the public count-link function
    -- passes anyone's payload, so a refusal keeps only its digest and size
    IF v_kode IN ('MUATAN_TIDAK_VALID', 'MUATAN_TERLALU_BESAR', 'PENGGUNA_TIDAK_DIKENAL',
                  'BUKAN_ANGGOTA', 'TOKO_TIDAK_DIKENAL', 'AKSI_TIDAK_DIKENAL') OR p_jalur = 'H' THEN
      r.muatan := _muatan_stub(p_muatan);   -- no copy kept (2.3.26)
    END IF;
    v_ref := _catat_galat(coalesce(_m_uuid_aman(v_rincian, 'toko_id'), p_toko), p_uid, p_aksi, p_kunci, p_jalur,
               CASE WHEN r.hasil = 'galat' THEN 'galat' ELSE 'penolakan' END,
               v_kode, v_pesan, v_rincian, v_state, r.muatan, p_id, p_waktu);
    r.ref_galat := v_ref;
    r.jawaban := jsonb_build_object('ok', false, 'kode', v_kode, 'pesan', v_pesan, 'aksi', p_aksi,
      'kunci', p_kunci, 'ulangan', false, 'ref_galat', v_ref, 'data', NULL,
      'rincian', CASE WHEN r.hasil = 'galat' THEN NULL ELSE v_rincian END,
      'peringatan', '[]'::jsonb);
  END IF;

  r.durasi_ms := (extract(epoch FROM clock_timestamp() - v_mulai) * 1000)::int;
  r.selesai_pada := p_waktu + (clock_timestamp() - v_mulai);
  PERFORM set_config('pos.rutin', '', true);
  RETURN r;
END $$;

-- The shared part of jalankan_aksi, jalankan_aksi_server, jalankan_aksi_pipa and _jalankan_aksi_pada:
-- process at p_waktu on p_jalur, then store the request record (the route B trigger lets this one insert
-- through: pos.sisip_internal = its id). Reads no clock.
CREATE OR REPLACE FUNCTION _jalankan(p_waktu timestamptz, p_jalur text, p_aksi text, p_uid text, p_toko uuid,
                                     p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r permintaan_aksi;
BEGIN
  r := _proses_aksi(gen_random_uuid(), p_waktu, p_jalur, p_aksi, p_uid, p_toko, p_kunci, p_muatan);
  r.kunci := coalesce(r.kunci, '00000000-0000-0000-0000-000000000000');
  r.toko_id := coalesce(r.toko_id, '00000000-0000-0000-0000-000000000000');
  PERFORM set_config('pos.sisip_internal', r.id::text, true);
  INSERT INTO permintaan_aksi SELECT r.*;
  PERFORM set_config('pos.sisip_internal', '', true);
  RETURN r.jawaban;
END $$;

-- Routes A and C (4.1). Jalur 'C' when the login (session_user) is a member of pos_peran_fungsi, else 'A'.
-- [Builder decision] A superuser login is never route C: pg_has_role() is true for a superuser and any
-- role, and the local tests and the emulator connect as the superuser; Cloud SQL has no superuser, so
-- production is unaffected. pg_has_role is guarded by a pg_roles lookup where the group role does not
-- exist (local, emulator). No session setting is read: a GUC is not a gate.
-- [Builder decision] The test is 'USAGE' (a member that inherits the role's rights, as GRANT gives by
-- default), not the 'MEMBER' of the 4.1 sketch: on PostgreSQL 16 a non-superuser CREATEROLE login that
-- creates the group role becomes an implicit member WITH ADMIN OPTION, INHERIT FALSE, SET FALSE, which
-- 'MEMBER' counts, so the pipeline's setup login (Cloud SQL has no superuser) would be labelled route C.
CREATE OR REPLACE FUNCTION jalankan_aksi(p_aksi text, p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_jalur text := 'A';
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pos_peran_fungsi')
     AND NOT coalesce((SELECT rolsuper FROM pg_roles WHERE rolname = session_user), false) THEN
    IF pg_has_role(session_user, 'pos_peran_fungsi', 'USAGE') THEN v_jalur := 'C'; END IF;
  END IF;
  RETURN _jalankan(now(), v_jalur, p_aksi, p_uid, p_toko, p_kunci, p_muatan);
END $$;

-- Jalur S (7.4): called only from server.gql NO_ACCESS operations (AksiLangsungServer).
CREATE OR REPLACE FUNCTION jalankan_aksi_server(p_aksi text, p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  RETURN _jalankan(now(), 'S', p_aksi, p_uid, p_toko, p_kunci, p_muatan);
END $$;

-- Jalur T (4.1): the pipeline tools (muat_saldo_awal, setup). Owner only.
CREATE OR REPLACE FUNCTION jalankan_aksi_pipa(p_aksi text, p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  RETURN _jalankan(now(), 'T', p_aksi, p_uid, p_toko, p_kunci, p_muatan);
END $$;

-- Route B (7.2): the slip insert is processed in place. Accepts jalur B (AjukanAksi, AksiLangsungDml),
-- S (AjukanAksiServer, BuatTautanServer) and H (AjukanAksiTautan); the row written by _jalankan passes.
CREATE OR REPLACE FUNCTION _permintaan_aksi_proses() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r permintaan_aksi;
BEGIN
  IF coalesce(current_setting('pos.sisip_internal', true), '') = NEW.id::text THEN
    RETURN NEW;                                        -- row written by _jalankan (routes A, C, S, T)
  END IF;
  IF NEW.jalur IS NULL OR NEW.jalur NOT IN ('B', 'S', 'H') THEN
    RAISE EXCEPTION 'JALUR_TIDAK_BOLEH: %', NEW.jalur USING ERRCODE = 'PT422';
  END IF;
  r := _proses_aksi(NEW.id, now(), NEW.jalur, NEW.aksi, NEW.uid_pemanggil, NEW.toko_id, NEW.kunci, NEW.muatan);
  RETURN r;                                            -- stored with hasil, kode, jawaban, kunci_tetap, ...
END $$;
DROP TRIGGER IF EXISTS permintaan_aksi_a_proses ON permintaan_aksi;
CREATE TRIGGER permintaan_aksi_a_proses BEFORE INSERT ON permintaan_aksi
  FOR EACH ROW EXECUTE FUNCTION _permintaan_aksi_proses();

-- The bootstrap (4.5 "pasang_awal"), run once by the pipeline tool as the migration role. Refuses when any
-- pengguna row exists. p_toko: a JSON array of stores, each {kode, nama, nama_nota, awalan_nota,
-- mulai_jual} plus any optional 2.3.1 field; the 2.3.1 defaults fill the rest.
-- [Builder decision] The time is now() (it is a bootstrap, not an action: no ctx exists yet), and an
-- optional "id" per store lets tests and the practice copy use fixed ids. It is not an action, so it
-- writes no permintaan_aksi row; it writes one log_audit row per store (jalur T, aksi pasang_awal).
-- A wrong input is a PT422 'ATURAN:pasang_awal:<rule>' (the tool shows it), not an Appendix A code.
CREATE OR REPLACE FUNCTION pasang_awal(p_uid text, p_nama text, p_toko jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_waktu timestamptz := now();
  v_t jsonb; v_id uuid; v_kode text; v_hasil jsonb := '[]'::jsonb; v_row toko;
BEGIN
  IF EXISTS (SELECT 1 FROM pengguna) THEN
    RAISE EXCEPTION 'ATURAN:pasang_awal:sudah_dipasang' USING ERRCODE = 'PT422';
  END IF;
  IF p_uid IS NULL OR p_uid = '' OR p_uid LIKE 'tautan:%' OR coalesce(btrim(p_nama), '') = '' THEN
    RAISE EXCEPTION 'ATURAN:pasang_awal:pengguna' USING ERRCODE = 'PT422';
  END IF;
  IF p_toko IS NULL OR jsonb_typeof(p_toko) <> 'array' OR jsonb_array_length(p_toko) = 0 THEN
    RAISE EXCEPTION 'ATURAN:pasang_awal:toko' USING ERRCODE = 'PT422';
  END IF;
  PERFORM set_config('pos.rutin', 'pasang_awal', true);
  INSERT INTO pengguna (uid, nama, aktif, dibuat_pada, diubah_pada) VALUES (p_uid, btrim(p_nama), true, v_waktu, v_waktu);
  FOR v_t IN SELECT * FROM jsonb_array_elements(p_toko) LOOP
    v_id := coalesce((v_t ->> 'id')::uuid, gen_random_uuid());
    v_kode := v_t ->> 'kode';
    INSERT INTO toko (id, kode, nama, nama_nota, npwp, alamat, telepon, rekening_bank, awalan_nota, mulai_jual,
                      modal_awal_default, batas_persetujuan_senior, batas_kas_keluar_bebas, batas_diskon_bebas,
                      batas_diskon_bebas_persen, batas_ongkir_bebas, ongkir_cepat, stok_minus, salinan_cetak,
                      kunci_layar_menit, bayar_campur_boleh, transfer_aktif, tempo_aktif, laporan_pemilik_saja,
                      pembelian_oleh_senior, aktif, dibuat_pada, diubah_pada, diubah_oleh)
    VALUES (v_id, v_kode, v_t ->> 'nama', coalesce(v_t ->> 'nama_nota', v_t ->> 'nama'), v_t ->> 'npwp',
            v_t ->> 'alamat', v_t ->> 'telepon', v_t ->> 'rekening_bank', v_t ->> 'awalan_nota',
            (v_t ->> 'mulai_jual')::date,
            coalesce((v_t ->> 'modal_awal_default')::bigint, 300000),
            coalesce((v_t ->> 'batas_persetujuan_senior')::bigint, 3000000),
            coalesce((v_t ->> 'batas_kas_keluar_bebas')::bigint, 500000),
            coalesce((v_t ->> 'batas_diskon_bebas')::bigint, 0),
            coalesce((v_t ->> 'batas_diskon_bebas_persen')::int, 10),
            coalesce((v_t ->> 'batas_ongkir_bebas')::bigint, 500000),
            coalesce((v_t ->> 'ongkir_cepat')::bigint, 30000),
            coalesce(v_t ->> 'stok_minus', 'peringatan'),
            coalesce((v_t ->> 'salinan_cetak')::int, 1),  -- [rev 3.18] one copy unless the owner asks for more (decision 288)
            coalesce((v_t ->> 'kunci_layar_menit')::int, 5),
            false,
            coalesce((v_t ->> 'transfer_aktif')::boolean, true),
            coalesce((v_t ->> 'tempo_aktif')::boolean, true),
            coalesce((v_t ->> 'laporan_pemilik_saja')::boolean, v_kode = 'TOKO2'),
            coalesce((v_t ->> 'pembelian_oleh_senior')::boolean, false),
            true, v_waktu, v_waktu, p_uid)
    RETURNING * INTO v_row;
    INSERT INTO keanggotaan_toko (pengguna_uid, toko_id, peran, aktif, dibuat_pada, diubah_pada, diubah_oleh)
    VALUES (p_uid, v_id, 'pemilik', true, v_waktu, v_waktu, p_uid);
    INSERT INTO log_audit (id, toko_id, uid, aksi, tabel, rekaman_id, sebelum, sesudah, jalur, kunci,
                           permintaan_aksi_id, waktu)
    VALUES (gen_random_uuid(), v_id, p_uid, 'pasang_awal', 'toko', v_id::text, NULL, to_jsonb(v_row), 'T', NULL, NULL, v_waktu);
    v_hasil := v_hasil || jsonb_build_array(jsonb_build_object('id', v_id, 'kode', v_kode));
  END LOOP;
  PERFORM set_config('pos.rutin', '', true);
  RETURN jsonb_build_object('pengguna', jsonb_build_object('uid', p_uid, 'nama', btrim(p_nama)), 'toko', v_hasil);
END $$;

-- Public entries (4.1, 4.5): one per action whose body exists, for tools and tests; owner only (0980).
-- Each is SELECT jalankan_aksi('<aksi>', ...), so it runs on route A (or C): the jalur-SV actions
-- (simpan_pengguna, simpan_pin, catat_coba_pin, putuskan_persetujuan) answer JALUR_TIDAK_BOLEH through it, as through route A;
-- tools call them through jalankan_aksi_pipa.
CREATE OR REPLACE FUNCTION buka_sesi_kas(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('buka_sesi_kas', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_toko(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_toko', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION tambah_pengaturan_pajak(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('tambah_pengaturan_pajak', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_barang(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_barang', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION ubah_harga(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('ubah_harga', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION impor_barang(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('impor_barang', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_pelanggan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_pelanggan', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_syarat_pelanggan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_syarat_pelanggan', p_uid, p_toko, p_kunci, p_muatan) $$;
-- [rev 3.52] the projects (0420, decision 385)
CREATE OR REPLACE FUNCTION simpan_proyek(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_proyek', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION impor_pelanggan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('impor_pelanggan', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION ubah_keanggotaan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('ubah_keanggotaan', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_pengguna(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_pengguna', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_pin(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_pin', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION catat_coba_pin(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('catat_coba_pin', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_nota(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_nota', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION tutup_sesi_kas(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('tutup_sesi_kas', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION catat_kas_masuk(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('catat_kas_masuk', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION catat_kas_keluar(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('catat_kas_keluar', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION setor_bank(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('setor_bank', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION terima_pembayaran_tempo(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('terima_pembayaran_tempo', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION minta_cetak(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('minta_cetak', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION tandai_cetak(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('tandai_cetak', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION tahan_nota(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('tahan_nota', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION lanjutkan_nota_ditahan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('lanjutkan_nota_ditahan', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION minta_persetujuan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('minta_persetujuan', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION putuskan_persetujuan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('putuskan_persetujuan', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION koreksi_nota(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('koreksi_nota', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION batalkan_nota(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('batalkan_nota', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_supplier(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_supplier', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_syarat_supplier(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_syarat_supplier', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION impor_supplier(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('impor_supplier', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_pembelian(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_pembelian', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION catat_faktur_masukan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('catat_faktur_masukan', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION koreksi_pembelian(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('koreksi_pembelian', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION batalkan_pembelian(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('batalkan_pembelian', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_pembagian_ongkir(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_pembagian_ongkir', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION batalkan_pembagian_ongkir(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('batalkan_pembagian_ongkir', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION kaitkan_kas_pembelian(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('kaitkan_kas_pembelian', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION bayar_supplier(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('bayar_supplier', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION batalkan_pembayaran_supplier(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('batalkan_pembayaran_supplier', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION putuskan_ppn_masukan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('putuskan_ppn_masukan', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION cek_faktur_masukan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('cek_faktur_masukan', p_uid, p_toko, p_kunci, p_muatan) $$;
-- [rev 3.50] the purchase order (0465, decision 354)
CREATE OR REPLACE FUNCTION simpan_po(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_po', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION putuskan_po(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('putuskan_po', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION batalkan_po(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('batalkan_po', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION tutup_po(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('tutup_po', p_uid, p_toko, p_kunci, p_muatan) $$;
-- [rev 3.51] the payroll (0475, decisions 373-375, 379)
CREATE OR REPLACE FUNCTION simpan_karyawan(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_karyawan', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_slip_gaji(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_slip_gaji', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION batalkan_slip_gaji(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('batalkan_slip_gaji', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION bayar_gaji(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('bayar_gaji', p_uid, p_toko, p_kunci, p_muatan) $$;
-- [rev 3.53] the commission payment and its cancellation (0485, decisions 391, 392)
CREATE OR REPLACE FUNCTION bayar_komisi(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('bayar_komisi', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION batalkan_bayar_komisi(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('batalkan_bayar_komisi', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION catat_uang_pemilik(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('catat_uang_pemilik', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION pindah_uang(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('pindah_uang', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION catat_biaya(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('catat_biaya', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION batalkan_biaya(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('batalkan_biaya', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_kategori_biaya(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_kategori_biaya', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION tandai_kategori_biaya(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('tandai_kategori_biaya', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_aset_tetap(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_aset_tetap', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION lepas_aset_tetap(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('lepas_aset_tetap', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_pinjaman(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_pinjaman', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_saldo_awal_neraca(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_saldo_awal_neraca', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_nota_kertas(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_nota_kertas', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION simpan_keranjang(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('simpan_keranjang', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION sesuaikan_stok(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('sesuaikan_stok', p_uid, p_toko, p_kunci, p_muatan) $$;
-- muat_saldo_awal is jalur T only: through this entry (route A) it answers JALUR_TIDAK_BOLEH; the tool calls
-- jalankan_aksi_pipa.
CREATE OR REPLACE FUNCTION muat_saldo_awal(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('muat_saldo_awal', p_uid, p_toko, p_kunci, p_muatan) $$;
-- The stock count (4.9). buat_tautan_hitung is jalur SV and the two link actions jalur H: through these entries
-- (route A) they answer JALUR_TIDAK_BOLEH; the functions of 7.6 send them as slips.
CREATE OR REPLACE FUNCTION mulai_opname(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('mulai_opname', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION buat_tautan_hitung(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('buat_tautan_hitung', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION tarik_tautan_hitung(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('tarik_tautan_hitung', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION buka_tautan_hitung(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('buka_tautan_hitung', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION kirim_hitung(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('kirim_hitung', p_uid, p_toko, p_kunci, p_muatan) $$;
-- [rev 3.21] (decision 291) counts typed on the PC by a signed-in member (roles and routes in the matrix, 0200).
CREATE OR REPLACE FUNCTION kirim_hitung_pc(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('kirim_hitung_pc', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION tutup_hitung_opname(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('tutup_hitung_opname', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION setujui_opname(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('setujui_opname', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION batalkan_opname(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('batalkan_opname', p_uid, p_toko, p_kunci, p_muatan) $$;
CREATE OR REPLACE FUNCTION catat_coretax(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT jalankan_aksi('catat_coretax', p_uid, p_toko, p_kunci, p_muatan) $$;
