#!/usr/bin/env node
// Local throwaway PostgreSQL 16 cluster for development and tests (spec 1.5).
//
//   node tools/pg-lokal.mjs mulai        (alias start)  init if needed, start on 127.0.0.1:54329, create posdb and pos_templat
//   node tools/pg-lokal.mjs pastikan                    the same, quiet when already running (used by test:db and emu.mjs)
//   node tools/pg-lokal.mjs henti        (alias stop)   fast shutdown
//   node tools/pg-lokal.mjs status                      running or not, data folder, URL
//   node tools/pg-lokal.mjs atur-ulang   (alias reset)  stop, delete the data folder, start fresh
//   node tools/pg-lokal.mjs psql [db] [psql args...]    psql on posdb (or db), e.g. psql -c "select version()"
//   node tools/pg-lokal.mjs url [db]                    print the connection string
//
// Data folder: POS_PGDATA, else <repo>/.lokal/pg16 (git-ignored). Run as root, the server runs as the
// `postgres` OS user through runuser (PostgreSQL refuses to run as root); run as anyone else, it runs as
// that user. If the postgres user cannot reach the repo folder, the data goes to
// /var/lib/postgresql/16/pos-lokal instead.
// When POS_PG_URL is set (for example a CI service container), the server is managed elsewhere:
// `pastikan` only creates the databases there, and mulai / henti / atur-ulang refuse.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  AKAR,
  DB_EMU,
  DB_TEMPLAT,
  FOLDER_LOKAL,
  PG_BIN,
  PG_HOST,
  PG_PORT,
  adalahSkripUtama,
  bukaKlien,
  pakaiServerLuar,
  pastikanDatabase,
  samarkan,
  urlDb,
  urlLokal,
} from "./lib/koneksi.mjs";

const DATA_CADANGAN = "/var/lib/postgresql/16/pos-lokal";
const PENGGUNA_OS = process.env.POS_PG_OS_USER || "postgres";
const LOCALE = process.env.POS_PG_LOCALE || "C.UTF-8";
const OPSI_SERVER = [
  `-p ${PG_PORT}`,
  `-c listen_addresses=${PG_HOST}`,
  "-c unix_socket_directories=''",
  "-c timezone=UTC",
  "-c log_timezone=UTC",
  "-c max_connections=100",
].join(" ");

const adalahRoot = typeof process.getuid === "function" && process.getuid() === 0;

/** Runs a program, as the postgres OS user when we are root. */
function jalankan(program, args, opsi = {}) {
  const [cmd, argv] = adalahRoot ? ["runuser", ["-u", PENGGUNA_OS, "--", program, ...args]] : [program, args];
  const hasil = spawnSync(cmd, argv, { encoding: "utf8", ...opsi });
  if (hasil.error) throw hasil.error;
  return hasil;
}

function bisaDicapaiPenggunaPostgres(folder) {
  if (!adalahRoot) return true;
  return jalankan("test", ["-x", folder]).status === 0;
}

/** The data folder in use. */
export function folderData() {
  if (process.env.POS_PGDATA) return path.resolve(process.env.POS_PGDATA);
  const bawaan = path.join(FOLDER_LOKAL, "pg16");
  fs.mkdirSync(FOLDER_LOKAL, { recursive: true });
  if (bisaDicapaiPenggunaPostgres(FOLDER_LOKAL)) return bawaan;
  return DATA_CADANGAN;
}

function sudahDiinisialisasi(data) {
  return fs.existsSync(path.join(data, "PG_VERSION"));
}

function pgCtl(data, args) {
  return jalankan(path.join(PG_BIN, "pg_ctl"), ["-D", data, ...args]);
}

/** True when the cluster in `data` is running. */
export function berjalan(data = folderData()) {
  if (!sudahDiinisialisasi(data)) return false;
  return pgCtl(data, ["status"]).status === 0;
}

function gagal(pesan, hasil) {
  const rinci = hasil ? `\n${hasil.stdout ?? ""}${hasil.stderr ?? ""}`.trimEnd() : "";
  throw new Error(`${pesan}${rinci}`);
}

function inisialisasi(data) {
  if (!fs.existsSync(data)) fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  if (fs.readdirSync(data).length > 0) gagal(`Data folder ${data} is not empty and has no PG_VERSION; refusing to initdb.`);
  if (adalahRoot) {
    const chown = spawnSync("chown", [`${PENGGUNA_OS}:${PENGGUNA_OS}`, data], { encoding: "utf8" });
    if (chown.status !== 0) gagal(`chown ${data} failed`, chown);
  }
  fs.chmodSync(data, 0o700);
  const hasil = jalankan(path.join(PG_BIN, "initdb"), [
    "-D", data,
    "-U", "postgres",
    "--auth=trust",
    "--encoding=UTF8",
    `--locale=${LOCALE}`,
  ]);
  if (hasil.status !== 0) gagal("initdb failed", hasil);
  console.log(`pg-lokal: initialised ${data} (superuser postgres, trust on ${PG_HOST} only, locale ${LOCALE})`);
}

async function portDipakaiServerLain() {
  try {
    const klien = await bukaKlien(urlLokal("postgres"));
    try {
      const r = await klien.query("SHOW data_directory");
      return r.rows[0]?.data_directory ?? "(unknown)";
    } finally {
      await klien.end();
    }
  } catch {
    return null;
  }
}

/**
 * Starts the cluster if needed and creates posdb and pos_templat if missing.
 * @param {{ diam?: boolean }} [opsi] diam: print nothing when it was already running
 * @returns {Promise<string>} the posdb connection string
 */
export async function pastikan(opsi = {}) {
  if (pakaiServerLuar()) {
    const dibuat = await pastikanDatabase(urlDb(DB_EMU), [DB_EMU, DB_TEMPLAT]);
    if (!opsi.diam || dibuat.length) {
      console.log(`pg-lokal: POS_PG_URL is set; using ${samarkan(urlDb(DB_EMU))}${dibuat.length ? ` (created ${dibuat.join(", ")})` : ""}`);
    }
    return urlDb(DB_EMU);
  }
  const data = folderData();
  let sudah = berjalan(data);
  if (!sudah) {
    const lain = await portDipakaiServerLain();
    if (lain !== null) {
      gagal(`Port ${PG_PORT} is already used by another PostgreSQL server (data_directory ${lain}). Stop it first.`);
    }
    if (!sudahDiinisialisasi(data)) inisialisasi(data);
    const log = path.join(data, "server.log");
    const hasil = pgCtl(data, ["-l", log, "-w", "-t", "60", "-o", OPSI_SERVER, "start"]);
    if (hasil.status !== 0) {
      const ekor = fs.existsSync(log) ? fs.readFileSync(log, "utf8").split("\n").slice(-20).join("\n") : "";
      gagal(`pg_ctl start failed (log ${log})\n${ekor}`, hasil);
    }
  }
  const dibuat = await pastikanDatabase(urlLokal(DB_EMU), [DB_EMU, DB_TEMPLAT]);
  if (!sudah || !opsi.diam) {
    console.log(`pg-lokal: ${sudah ? "already running" : "started"} on ${PG_HOST}:${PG_PORT}, data ${data}`);
  }
  if (dibuat.length) console.log(`pg-lokal: created database ${dibuat.join(", ")}`);
  return urlLokal(DB_EMU);
}

/** Stops the cluster (fast shutdown). */
export function henti() {
  tolakServerLuar("henti");
  const data = folderData();
  if (!berjalan(data)) {
    console.log("pg-lokal: not running");
    return;
  }
  const hasil = pgCtl(data, ["-m", "fast", "-w", "-t", "60", "stop"]);
  if (hasil.status !== 0) gagal("pg_ctl stop failed", hasil);
  console.log("pg-lokal: stopped");
}

function tolakServerLuar(perintah) {
  if (pakaiServerLuar()) gagal(`POS_PG_URL is set, so the server is managed elsewhere; '${perintah}' does nothing here.`);
}

async function aturUlang() {
  tolakServerLuar("atur-ulang");
  const data = folderData();
  if (berjalan(data)) henti();
  if (fs.existsSync(data)) {
    fs.rmSync(data, { recursive: true, force: true });
    console.log(`pg-lokal: deleted ${data}`);
  }
  await pastikan();
}

function status() {
  if (pakaiServerLuar()) {
    console.log(`pg-lokal: POS_PG_URL is set (${samarkan(urlDb(DB_EMU))}); the server is managed elsewhere`);
    return 0;
  }
  const data = folderData();
  const jalan = berjalan(data);
  console.log(`pg-lokal: ${jalan ? "running" : "not running"}; data ${data}${sudahDiinisialisasi(data) ? "" : " (not initialised)"}`);
  console.log(`pg-lokal: ${urlLokal(DB_EMU)}`);
  return jalan ? 0 : 3;
}

function psql(args) {
  let db = DB_EMU;
  if (args.length && !args[0].startsWith("-")) db = /** @type {string} */ (args.shift());
  const hasil = spawnSync(path.join(PG_BIN, "psql"), [urlDb(db), "-X", ...args], { stdio: "inherit" });
  if (hasil.error) throw hasil.error;
  return hasil.status ?? 1;
}

async function utama(argv) {
  const [perintah, ...sisa] = argv;
  switch (perintah) {
    case "mulai":
    case "start":
      await pastikan();
      return 0;
    case "pastikan":
      await pastikan({ diam: true });
      return 0;
    case "henti":
    case "stop":
      henti();
      return 0;
    case "atur-ulang":
    case "reset":
      await aturUlang();
      return 0;
    case "status":
      return status();
    case "psql":
      return psql(sisa);
    case "url":
      console.log(urlDb(sisa[0] || DB_EMU));
      return 0;
    default:
      console.error("usage: node tools/pg-lokal.mjs mulai|pastikan|henti|status|atur-ulang|psql [db] [args]|url [db]");
      console.error(`       (aliases: start = mulai, stop = henti, reset = atur-ulang; repo ${AKAR})`);
      return 2;
  }
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`pg-lokal: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
