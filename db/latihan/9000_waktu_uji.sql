-- 9000_waktu_uji.sql: the time-shifted entry (spec 4.1, 9 rule 3, 11.3). Applied on lokal and latihan,
-- never on produksi (terapkan-sql skips db/latihan there, and periksa_aturan('produksi') fails if this
-- function exists). Jalur 'T' with p_waktu in place of now(); everything else is jalankan_aksi.
-- Owner only: 0980 ran before this file (db/latihan is applied after db/migrations), so its rights are
-- set here, as 0990 does for periksa_aturan.
-- Re-runnable: CREATE OR REPLACE FUNCTION.

CREATE OR REPLACE FUNCTION _jalankan_aksi_pada(p_waktu timestamptz, p_aksi text, p_uid text, p_toko uuid,
                                               p_kunci uuid, p_muatan jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_waktu IS NULL THEN
    RAISE EXCEPTION 'ATURAN:_jalankan_aksi_pada:waktu_wajib' USING ERRCODE = 'PT422';
  END IF;
  RETURN _jalankan(p_waktu, 'T', p_aksi, p_uid, p_toko, p_kunci, p_muatan);
END $$;

DO $$
DECLARE v_peran text;
BEGIN
  REVOKE ALL ON FUNCTION _jalankan_aksi_pada(timestamptz, text, text, uuid, uuid, jsonb) FROM PUBLIC;
  FOREACH v_peran IN ARRAY ARRAY['firebasewriter_posdb_public', 'pos_penulis_uji', 'firebasereader_posdb_public', 'pos_peran_fungsi'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_peran) THEN
      EXECUTE format('REVOKE ALL ON FUNCTION _jalankan_aksi_pada(timestamptz, text, text, uuid, uuid, jsonb) FROM %I', v_peran);
    END IF;
  END LOOP;
END $$;
