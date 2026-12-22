-- 0980_hak.sql: the EXECUTE right of every function (spec 4.1 "Privileges", 2.1 hard rule "No function
-- is executable by PUBLIC"). Re-applied on every run, after every function file, so a function created
-- or replaced in this run (or granted to the writer by a Firebase CLI deploy) ends with exactly:
--   PUBLIC, the reader role, pos_peran_fungsi and any other role: nothing,
--   the writer role: the allowlist below only,
--   pos_peran_fungsi (where it exists): USAGE on the schema and EXECUTE on jalankan_aksi only,
--   the owner (the role that runs the migrations): everything, as owner.
-- A trigger fires without EXECUTE on its function [Checked 6 Dec], so the guards need no grant; the
-- functions a trigger body CALLS do need it for whoever writes, which is why 0040 calls only
-- tanggal_wib and bagi_bulat (both on the allowlist) and [rev 3.49] _saldo_kas (on it as VSaldoKas's helper).
--
-- [Builder decision] Functions that belong to an extension (pg_depend deptype 'e': uuid-ossp's
-- uuid_generate_v4 and friends, created by skema.sql in schema public) are left alone, here and in
-- periksa_aturan. uuid_generate_v4() is the id column default of every managed table, a default is
-- evaluated with the rights of the role that inserts, and SQL Connect inserts as the writer; revoking
-- it would break every insert. They are also owned by the bootstrap superuser, not by the migration
-- role, so a REVOKE from here would only warn. The 4.1 rule is read as "every function of ours".
--
-- [Builder decision] The writer role is firebasewriter_posdb_public (both cloud projects) and, in the
-- local test cluster, pos_penulis_uji, which stands in for it (10.2); the reader role is
-- firebasereader_posdb_public. Each is handled only where it exists (roles are cluster-wide, so the
-- local server has none of the firebase* roles).
--
-- [Builder decision] Default privileges: `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ... FROM
-- PUBLIC` (the 4.1 sketch) is a no-op, because a per-schema entry can only add to the global defaults
-- and PUBLIC's EXECUTE comes from the global ones. The global form below, for the role that runs the
-- migrations (firebaseowner_posdb_public in the cloud, via terapkan-sql --peran), does close it.

ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

DO $$
DECLARE
  -- 4.1 "Privileges" item 2: the writer's allowlist (by name, every signature). The functions that do
  -- not exist yet (jalankan_aksi, jalankan_aksi_server, _saldo_tempo and the 8.4 view helpers) are
  -- granted by this same file on the run that first creates them.
  v_izin_penulis CONSTANT text[] := ARRAY[
    'jalankan_aksi', 'jalankan_aksi_server', 'tanggal_wib', 'bagi_bulat', '_saldo_tempo', '_iso',
    '_sisa_utang', '_sisa_terbuka', '_stok_pada', '_biaya_terakhir', '_baris_hitung_berlaku',
    '_nilai_fifo_pratinjau', '_status_opname', '_kredit_ppn_efektif', '_selisih_faktur', '_saldo_kas',
    '_diterima_po_baris', '_status_po', '_status_slip', '_saldo_komisi',   -- '_saldo_komisi': [rev 3.53] VSaldoKomisi's helper
    '_komisi_dibayar_nota'];   -- [rev 3.54] VKomisiNota's helper
  v_penulis CONSTANT text[] := ARRAY['firebasewriter_posdb_public', 'pos_penulis_uji'];
  v_lain    CONSTANT text[] := ARRAY['firebasereader_posdb_public', 'pos_peran_fungsi'];
  v_peran text;
  f record;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig, p.proname
      FROM pg_proc p
     WHERE p.pronamespace = 'public'::regnamespace
       AND p.prokind IN ('f', 'p')
       AND NOT EXISTS (SELECT 1 FROM pg_depend d
                        WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
     ORDER BY p.oid::regprocedure::text
  LOOP
    EXECUTE format('REVOKE ALL ON ROUTINE %s FROM PUBLIC', f.sig);
    FOREACH v_peran IN ARRAY v_penulis || v_lain LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_peran) THEN
        EXECUTE format('REVOKE ALL ON ROUTINE %s FROM %I', f.sig, v_peran);
        IF v_peran = ANY (v_penulis) AND f.proname = ANY (v_izin_penulis) THEN
          EXECUTE format('GRANT EXECUTE ON ROUTINE %s TO %I', f.sig, v_peran);
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  -- 4.1 item 3: route C's group role (created by the pipeline's setup step, not here).
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pos_peran_fungsi') THEN
    EXECUTE 'GRANT USAGE ON SCHEMA public TO pos_peran_fungsi';
    IF to_regprocedure('jalankan_aksi(text, text, uuid, uuid, jsonb)') IS NOT NULL THEN
      EXECUTE 'GRANT EXECUTE ON FUNCTION jalankan_aksi(text, text, uuid, uuid, jsonb) TO pos_peran_fungsi';
    END IF;
  END IF;
END $$;
