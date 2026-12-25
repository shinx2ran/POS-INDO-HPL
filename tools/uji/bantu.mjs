// Helpers for the tools' tests (node:test, `npm run uji:alat`). Invented data only; nothing reaches Google.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AKAR, bukaKlien, gantiDb, hapusDatabase, urlDb } from "../lib/koneksi.mjs";
import { pastikan } from "../pg-lokal.mjs";

export const PEMILIK_UJI = "pos_pemilik_uji"; // stands in for firebaseowner_posdb_public (db/tests/siapkan-global.ts)
const SKEMA_SQL = path.join(AKAR, "db", "skema", "skema.sql");

/** Starts local PG (or uses POS_PG_URL) and creates the test owner role when missing. */
export async function siapkanServer() {
  await pastikan({ diam: true });
  const su = await bukaKlien(urlDb("postgres"));
  try {
    await su.query(`DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${PEMILIK_UJI}') THEN
        CREATE ROLE ${PEMILIK_UJI} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE; END IF;
      EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$`);
  } finally {
    await su.end();
  }
}

/**
 * A fresh database `uji_alat_<nama>_<pid>` owned by the test owner role, holding the SQL Connect tables
 * (db/skema/skema.sql) and nothing hand-written yet, like a project right after step 1.
 * @param {string} nama
 */
export async function dbBaru(nama) {
  const db = `uji_alat_${nama}_${process.pid}`;
  const server = urlDb("postgres");
  const su = await bukaKlien(server);
  try {
    await su.query(`DROP DATABASE IF EXISTS ${su.escapeIdentifier(db)} WITH (FORCE)`);
    await su.query(`CREATE DATABASE ${su.escapeIdentifier(db)} OWNER ${PEMILIK_UJI}`);
  } finally {
    await su.end();
  }
  const url = gantiDb(server, db);
  const k = await bukaKlien(url);
  try {
    await k.query(`SET ROLE ${PEMILIK_UJI}`);
    await k.query(fs.readFileSync(SKEMA_SQL, "utf8"));
  } finally {
    await k.end();
  }
  return { db, url, hapus: () => hapusDatabase(server, db) };
}

/**
 * Runs a tool as a child process.
 * @param {string} skrip path relative to the repo root
 * @param {string[]} args
 * @param {NodeJS.ProcessEnv} [env]
 */
export function jalankanAlat(skrip, args, env = {}) {
  const h = spawnSync(process.execPath, [path.join(AKAR, skrip), ...args], {
    cwd: AKAR,
    encoding: "utf8",
    env: { ...process.env, ...env },
    timeout: 300_000,
  });
  return { status: h.status, keluar: h.stdout, galat: h.stderr, semua: `${h.stdout}\n${h.stderr}` };
}

/**
 * Like jalankanAlat, but does not block this process: a test can act (commit a transaction) while the tool runs.
 * @returns {Promise<{ status: number | null, keluar: string, galat: string, semua: string }>}
 */
export function jalankanAlatAsync(skrip, args, env = {}) {
  return new Promise((selesai) => {
    const anak = spawn(process.execPath, [path.join(AKAR, skrip), ...args], { cwd: AKAR, env: { ...process.env, ...env } });
    let keluar = "";
    let galat = "";
    anak.stdout.on("data", (d) => (keluar += d));
    anak.stderr.on("data", (d) => (galat += d));
    anak.on("close", (status) => selesai({ status, keluar, galat, semua: `${keluar}\n${galat}` }));
  });
}

/**
 * A tool's public text without the time stamps of its report names ("20261224-235655Z"). A test that says "this number
 * from the owner's file is not in the public text" must look at this: the stamp comes from the clock, so the bare text
 * holds "55" in about one run of 17, and such a test then fails for no fault of the tool (seen on 25 Dec 2026).
 * @param {string} teks
 */
export function tanpaCapWaktu(teks) {
  return teks.replace(/\b\d{8}-\d{6}Z\b/g, "<cap waktu>");
}

/** A temporary folder inside .lokal/ (git-ignored; inside the repo so node_modules resolves). */
export function folderSementara(nama) {
  const dasar = path.join(AKAR, ".lokal", "uji-alat");
  fs.mkdirSync(dasar, { recursive: true });
  return fs.mkdtempSync(path.join(dasar, `${nama}-`));
}

export { AKAR, bukaKlien, os };
