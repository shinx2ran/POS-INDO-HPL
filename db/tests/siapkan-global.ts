// Vitest globalSetup for the "db" and "fungsi" projects (spec 10.2).
// Starts the local PostgreSQL 16 cluster if needed (or, with POS_PG_URL set, uses that server), makes
// sure the databases posdb and pos_templat exist, and creates the test roles of 10.2 when missing:
//   pos_pemilik_uji  NOSUPERUSER, owner of every test database, its tables and functions (stands in for
//                    firebaseowner_posdb_public); migrations run as this role
//   pos_penulis_uji  stands in for firebasewriter_posdb_public: SELECT, INSERT, UPDATE, DELETE on all
//                    tables (granted per database by hitung-bantu.ts) and only the EXECUTE rights
//                    0980_hak.sql grants the writer
// Roles are cluster-wide; creating them changes nothing else on the server. The superuser only creates
// roles and databases.
//   pos_peran_fungsi NOLOGIN group role of route C (4.1 item 3; the pipeline creates it in the cloud):
//                    0980 grants it USAGE on the schema and EXECUTE on jalankan_aksi only
//   pos_fungsi_uji   LOGIN member of pos_peran_fungsi, standing in for the Cloud Function's IAM login;
//                    tests reach it with SET SESSION AUTHORIZATION (session_user changes, so
//                    jalankan_aksi sees route C), or the fungsi tests connect as it by name
// [Builder decision] pos_fungsi_uji has the fixed local password 'uji' (local trust or CI only).
// [Builder decision] Each test file builds its own database (skema.sql + migrations, ~1 s) instead of
// recreating the shared pos_templat, so test runs never drop a database another agent may be using.
import { pastikan } from "../../tools/pg-lokal.mjs";
import { bukaKlien, urlDb } from "../../tools/lib/koneksi.mjs";

export const PERAN_PEMILIK_UJI = "pos_pemilik_uji";
export const PERAN_PENULIS_UJI = "pos_penulis_uji";
export const PERAN_FUNGSI = "pos_peran_fungsi";
export const LOGIN_FUNGSI_UJI = "pos_fungsi_uji";

export default async function siapkanGlobal(): Promise<void> {
  await pastikan({ diam: true });
  const klien = await bukaKlien(urlDb("postgres"));
  try {
    for (const [peran, opsi] of [
      [PERAN_PEMILIK_UJI, "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE"],
      [PERAN_PENULIS_UJI, "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE"],
      [PERAN_FUNGSI, "NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE"],
      [LOGIN_FUNGSI_UJI, "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD 'uji'"],
    ] as const) {
      // Parallel runs may race on CREATE ROLE: a duplicate is fine.
      await klien.query(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${peran}') THEN CREATE ROLE ${peran} ${opsi}; END IF;
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$`);
    }
    await klien.query(`GRANT ${PERAN_FUNGSI} TO ${LOGIN_FUNGSI_UJI}`);
  } finally {
    await klien.end();
  }
}
