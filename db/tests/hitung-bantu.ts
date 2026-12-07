// Shared by the db tests (spec 10.2): a throwaway database built like production, and SQL refusal capture.
//   1. as the superuser: CREATE DATABASE uji_<nama>_<pid> OWNER pos_pemilik_uji (roles: siapkan-global.ts)
//   2. as pos_pemilik_uji (SET ROLE): db/skema/skema.sql (the tables SQL Connect creates), then
//      terapkanSql (db/migrations, lingkungan lokal), which ends with periksa_aturan('lokal')
//   3. the writer's table rights: USAGE on the schema, SELECT/INSERT/UPDATE/DELETE on every table, for
//      pos_penulis_uji (the Firebase CLI grants these to firebasewriter_posdb_public in the cloud)
// Clients connect as the superuser and SET ROLE, so no password or pg_hba change is needed on any server
// (local trust or the CI service container); current_user is the role under test.
import fs from "node:fs";
import path from "node:path";
import type pg from "pg";
import { AKAR, bukaKlien, gantiDb, hapusDatabase, urlDb } from "../../tools/lib/koneksi.mjs";
import { terapkanSql } from "../../tools/lib/migrasi.mjs";
import { PERAN_PEMILIK_UJI, PERAN_PENULIS_UJI } from "./siapkan-global.ts";

export { PERAN_PEMILIK_UJI, PERAN_PENULIS_UJI };

export interface DbUji {
  nama: string;
  url: string;
  /** a client as pos_pemilik_uji (the owner role) */
  klien: pg.Client;
  /** another client as the owner role */
  bukaLagi: () => Promise<pg.Client>;
  /** a client as `peran` (SET ROLE); "postgres" leaves the superuser */
  bukaSebagai: (peran: string) => Promise<pg.Client>;
  tutup: () => Promise<void>;
}

export const SKEMA_SQL = path.join(AKAR, "db", "skema", "skema.sql");

/** Creates database uji_<nama>_<pid> as described above and opens an owner client. */
export async function siapkanDbUji(nama: string): Promise<DbUji> {
  const db = `uji_${nama}_${process.pid}`;
  const server = urlDb("postgres");
  const su = await bukaKlien(server);
  try {
    await su.query(`DROP DATABASE IF EXISTS ${su.escapeIdentifier(db)} WITH (FORCE)`);
    await su.query(`CREATE DATABASE ${su.escapeIdentifier(db)} OWNER ${PERAN_PEMILIK_UJI}`);
  } finally {
    await su.end();
  }
  const url = gantiDb(server, db);
  const lain: pg.Client[] = [];
  const bukaSebagai = async (peran: string) => {
    const k = await bukaKlien(url);
    if (peran !== "postgres") await k.query(`SET ROLE ${k.escapeIdentifier(peran)}`);
    lain.push(k);
    return k;
  };
  const klien = await bukaSebagai(PERAN_PEMILIK_UJI);
  await klien.query(fs.readFileSync(SKEMA_SQL, "utf8"));
  await terapkanSql(klien, { lingkungan: "lokal", cetak: () => {} });
  await klien.query(`GRANT USAGE ON SCHEMA public TO ${PERAN_PENULIS_UJI};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${PERAN_PENULIS_UJI}`);
  return {
    nama: db,
    url,
    klien,
    bukaLagi: () => bukaSebagai(PERAN_PEMILIK_UJI),
    bukaSebagai,
    tutup: async () => {
      for (const k of lain) await k.end().catch(() => {});
      await hapusDatabase(server, db);
    },
  };
}

export interface HasilSql<T> {
  ok: boolean;
  nilai?: T;
  kode?: string; // _tolak code (SQLSTATE PT400 message), or "PT422:<message>" for bagi_bulat
  rincian?: unknown;
}

/** Runs one single-value query; a refusal becomes {ok: false, kode, rincian}. */
export async function jalankan<T>(klien: pg.Client, sql: string, param: unknown[]): Promise<HasilSql<T>> {
  try {
    const r = await klien.query(sql, param);
    return { ok: true, nilai: r.rows[0].h as T };
  } catch (e) {
    const g = e as { code?: string; message: string; hint?: string };
    if (g.code === "PT400") return { ok: false, kode: g.message, rincian: g.hint ? JSON.parse(g.hint) : null };
    if (g.code === "PT422") return { ok: false, kode: `PT422:${g.message}` };
    throw e;
  }
}

/** The error of a statement that must fail: "<sqlstate>:<message>" ("OK" when it did not fail). */
export async function galatDari(klien: pg.Client, sql: string, param: unknown[] = []): Promise<string> {
  try {
    await klien.query(sql, param);
    return "OK";
  } catch (e) {
    const g = e as { code?: string; message: string };
    return `${g.code}:${g.message}`;
  }
}
