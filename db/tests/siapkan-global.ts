// Vitest globalSetup for the "db" and "fungsi" projects (spec 10.2).
// Starts the local PostgreSQL 16 cluster if needed (or, with POS_PG_URL set, uses that server), makes
// sure the databases posdb and pos_templat exist, and creates the test roles of 10.2 when missing:
//   pos_pemilik_uji  NOSUPERUSER, owner of every test database, its tables and functions (stands in for
//                    firebaseowner_posdb_public); migrations run as this role
//   pos_penulis_uji  stands in for firebasewriter_posdb_public: SELECT, INSERT, UPDATE, DELETE on all
//                    tables (granted per database by hitung-bantu.ts) and only the EXECUTE rights
//                    0980_hak.sql grants the writer
// Roles are cluster-wide; creating them changes nothing else on the server. The superuser only creates
// roles and databases. pos_peran_fungsi (route C) comes with the envelope milestone.
// [Builder decision] Each test file builds its own database (skema.sql + migrations, ~1 s) instead of
// recreating the shared pos_templat, so test runs never drop a database another agent may be using.
import { pastikan } from "../../tools/pg-lokal.mjs";
import { bukaKlien, urlDb } from "../../tools/lib/koneksi.mjs";

export const PERAN_PEMILIK_UJI = "pos_pemilik_uji";
export const PERAN_PENULIS_UJI = "pos_penulis_uji";

export default async function siapkanGlobal(): Promise<void> {
  await pastikan({ diam: true });
  const klien = await bukaKlien(urlDb("postgres"));
  try {
    for (const [peran, opsi] of [
      [PERAN_PEMILIK_UJI, "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE"],
      [PERAN_PENULIS_UJI, "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE"],
    ] as const) {
      // Parallel runs may race on CREATE ROLE: a duplicate is fine.
      await klien.query(`DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${peran}') THEN CREATE ROLE ${peran} ${opsi}; END IF;
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$`);
    }
  } finally {
    await klien.end();
  }
}
