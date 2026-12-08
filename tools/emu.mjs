#!/usr/bin/env node
// Firebase emulators (SQL Connect, Auth, Functions) against the local PostgreSQL 16 (spec 1.5).
//
//   node tools/emu.mjs mulai [--hanya dataconnect,auth,functions]   start in the background, wait for
//                                                                  "All emulators ready", apply db/migrations
//   node tools/emu.mjs henti                                        SIGINT, wait up to 30 s, then kill
//   node tools/emu.mjs status
//   node tools/emu.mjs uji [-- <vitest args>]                       mulai, vitest --project emu, henti (always)
//   node tools/emu.mjs jalankan [--hanya ...] -- <command...>       mulai, run the command, henti (like emulators:exec)
//   node tools/emu.mjs skema                                        fresh pos_skema, emulator on it, pg_dump -> db/skema/skema.sql
//   node tools/emu.mjs bangun                                       offline compile of dataconnect/ (fails on unknown warnings)
//
// The SQL Connect emulator uses the local server through FIREBASE_DATACONNECT_POSTGRESQL_STRING, never
// its built-in PGlite. The emulator reconciles the schema on every start, so `mulai` always re-applies
// db/migrations afterwards. Project id: demo-pos. State and log: .lokal/emu/ (git-ignored); the CLI
// also writes firebase-debug.log and dataconnect-debug.log in the repo root (git-ignored).
// Commands run by `uji` and `jalankan` get FIREBASE_AUTH_EMULATOR_HOST, DATA_CONNECT_EMULATOR_HOST,
// FIREBASE_EMULATOR_HUB, GCLOUD_PROJECT, POS_PROYEK_EMU, POS_EMU_FUNCTIONS and POS_PG_URL.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as tidur } from "node:timers/promises";
import { parseArgs } from "node:util";
import {
  AKAR,
  DB_EMU,
  DB_SKEMA,
  EMU,
  FOLDER_LOKAL,
  PG_BIN,
  PROYEK_EMU,
  adalahSkripUtama,
  bukaKlien,
  buatUlangDatabase,
  hapusDatabase,
  samarkan,
  urlDb,
} from "./lib/koneksi.mjs";
import { terapkanSql } from "./lib/migrasi.mjs";
import { RAHASIA_FUNGSI, RAHASIA_FUNGSI_KOSONG_EMU } from "./lib/rilis.mjs";
import { pastikan as pastikanPg } from "./pg-lokal.mjs";

const FOLDER_EMU = path.join(FOLDER_LOKAL, "emu");
const BERKAS_PID = path.join(FOLDER_EMU, "emu.pid");
const BERKAS_LOG = path.join(FOLDER_EMU, "emu.log");
const FIREBASE = path.join(AKAR, "node_modules", "firebase-tools", "lib", "bin", "firebase.js");
const VITEST = path.join(AKAR, "node_modules", "vitest", "vitest.mjs");
const TSC = path.join(AKAR, "node_modules", "typescript", "bin", "tsc");
const SKEMA_SQL = path.join(AKAR, "db", "skema", "skema.sql");
const SEMUA = ["dataconnect", "auth", "functions"];
const BATAS_SIAP_MS = 90_000;
const BATAS_HENTI_MS = 30_000;

// Offline-build warnings that are accepted, as exact message text, each with its reason.
// Any other warning or error makes `bangun` fail (spec 1.5).
const PERINGATAN_DIKENAL = /** @type {string[]} */ ([
  // 'INSECURE: operation "Contoh" lacks proper authorization based on "auth.uid"', // reason ...
  // [Builder decision] Accepted (INTERACTIVE_ACK: a non-interactive deploy proceeds; an interactive one asks,
  // default "proceed"). A name heuristic: the type name ends in "Nota" and it has two Nota references
  // (nota, notaPengganti). kejadian_nota is an event ledger keyed by id (spec 2.3.17), not a join table;
  // an explicit key: "id" does not silence it (checked 7 Dec on 3.4.29), and renaming would leave the spec.
  "MISSING_JOIN_TABLE_KEY: On KejadianNota: This table looks like a join table, but it is missing the composite primary key definition.",
]);

/** Environment for commands that talk to the running emulators. */
export function envUji() {
  return {
    ...process.env,
    FIREBASE_AUTH_EMULATOR_HOST: EMU.auth,
    DATA_CONNECT_EMULATOR_HOST: EMU.dataconnect,
    FIREBASE_EMULATOR_HUB: EMU.hub,
    GCLOUD_PROJECT: PROYEK_EMU,
    POS_PROYEK_EMU: PROYEK_EMU,
    POS_EMU_FUNCTIONS: EMU.functions,
    POS_PG_URL: urlDb(DB_EMU),
  };
}

function bacaPid() {
  try {
    const pid = Number(fs.readFileSync(BERKAS_PID, "utf8").trim());
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function hidup(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return /** @type {any} */ (err).code === "EPERM";
  }
}

function ekorLog(n = 40) {
  try {
    return fs.readFileSync(BERKAS_LOG, "utf8").split("\n").slice(-n).join("\n");
  } catch {
    return "(no log)";
  }
}

/** The `database:` value of a dataconnect.yaml. */
function databaseYaml(berkas) {
  const m = fs.readFileSync(berkas, "utf8").match(/^\s*database:\s*"?([A-Za-z0-9_]+)"?\s*$/m);
  if (!m) throw new Error(`${berkas}: no 'database:' line`);
  return m[1];
}

function bangunFungsi() {
  const hasil = spawnSync(process.execPath, [TSC, "-p", path.join(AKAR, "functions", "tsconfig.build.json")], {
    cwd: AKAR,
    encoding: "utf8",
  });
  if (hasil.status !== 0) throw new Error(`functions build failed:\n${hasil.stdout}${hasil.stderr}`);
}

/**
 * [Builder decision] The Functions emulator reads the functions' secrets (PEPPER_PIN, 7.4; [rev 3.10] PEPPER_TAUTAN,
 * 7.6) from functions/.secret.local (git-ignored); without one, every call of its function fails. A random
 * emulator-only value is written for each secret the file does not name yet (an existing value is kept, and no
 * value is ever printed); it never leaves this machine and is not the production secret.
 * [rev 3.13 review] The count assistant's key (ANTHROPIC_API_KEY) gets no random value but the word "kosong" (the
 * owner's "assistant off" word, which the function reads like an empty key): an emulator run answers
 * ASISTEN_TIDAK_TERSEDIA and never calls Claude. The word, not an empty value, because the emulator treats an
 * empty value as missing and goes to Secret Manager for it.
 * @param {string} folderProyek
 * @param {readonly string[]} [nama] the secret names (default RAHASIA_FUNGSI)
 * @returns {string[]} the names added
 */
export function pastikanPepperEmu(folderProyek, nama = RAHASIA_FUNGSI) {
  const berkas = path.join(folderProyek, "functions", ".secret.local");
  const ada = fs.existsSync(berkas) ? fs.readFileSync(berkas, "utf8") : "";
  const kurang = nama.filter((n) => !new RegExp(`^${n}=`, "m").test(ada));
  if (kurang.length === 0) return [];
  const baris = kurang.map((n) => `${n}=${RAHASIA_FUNGSI_KOSONG_EMU.includes(/** @type {any} */ (n)) ? "kosong" : crypto.randomBytes(32).toString("hex")}\n`).join("");
  const awal = ada === "" || ada.endsWith("\n") ? "" : "\n";
  if (ada === "") fs.writeFileSync(berkas, baris, { mode: 0o600 });
  else fs.appendFileSync(berkas, awal + baris, { mode: 0o600 });
  return kurang;
}

/**
 * Starts the emulators in the background and waits until they are ready.
 * The SQL Connect emulator connects to the database NAMED IN dataconnect.yaml (`database:`), whatever
 * database FIREBASE_DATACONNECT_POSTGRESQL_STRING names (only its host, port and user are used; checked
 * 6 Dec with 3.4.29). So `db` must equal the yaml's database; `skema` uses a copied project for that.
 * @param {{ hanya?: string[], db?: string, terapkan?: boolean, folderProyek?: string }} [opsi]
 *   folderProyek: folder holding firebase.json and dataconnect/ (default: the repo root)
 */
export async function mulai(opsi = {}) {
  const hanya = opsi.hanya ?? SEMUA;
  const db = opsi.db ?? DB_EMU;
  const folderProyek = opsi.folderProyek ?? AKAR;
  const dbYaml = databaseYaml(path.join(folderProyek, "dataconnect", "dataconnect.yaml"));
  if (dbYaml !== db) throw new Error(`dataconnect.yaml in ${folderProyek} names database '${dbYaml}', not '${db}'`);
  const lama = bacaPid();
  if (lama && hidup(lama)) throw new Error(`emulators already running (pid ${lama}); run: node tools/emu.mjs henti`);
  for (const nama of hanya) if (!SEMUA.includes(nama)) throw new Error(`unknown emulator '${nama}' (choose from ${SEMUA.join(", ")})`);

  await pastikanPg({ diam: true });
  if (hanya.includes("functions")) {
    bangunFungsi();
    pastikanPepperEmu(folderProyek);
  }

  fs.mkdirSync(FOLDER_EMU, { recursive: true });
  const log = fs.openSync(BERKAS_LOG, "w");
  const urlPg = urlDb(db);
  const anak = spawn(
    process.execPath,
    [FIREBASE, "emulators:start", "--only", hanya.join(","), "--project", PROYEK_EMU],
    {
      cwd: folderProyek,
      detached: true,
      stdio: ["ignore", log, log],
      env: { ...process.env, FIREBASE_DATACONNECT_POSTGRESQL_STRING: urlPg, POS_PG_URL: urlDb(DB_EMU) },
    },
  );
  fs.closeSync(log);
  anak.unref();
  if (!anak.pid) throw new Error("could not spawn the Firebase CLI");
  fs.writeFileSync(BERKAS_PID, String(anak.pid));
  console.log(`emu: starting ${hanya.join(", ")} (pid ${anak.pid}, project ${PROYEK_EMU}) on ${samarkan(urlPg)}; log ${path.relative(AKAR, BERKAS_LOG)}`);

  const awal = Date.now();
  for (;;) {
    const teks = fs.readFileSync(BERKAS_LOG, "utf8");
    if (teks.includes("All emulators ready")) break;
    if (!hidup(anak.pid)) {
      fs.rmSync(BERKAS_PID, { force: true });
      throw new Error(`the Firebase CLI exited before the emulators were ready:\n${ekorLog()}`);
    }
    if (Date.now() - awal > BATAS_SIAP_MS) {
      await henti();
      throw new Error(`emulators not ready after ${BATAS_SIAP_MS / 1000} s:\n${ekorLog()}`);
    }
    await tidur(500);
  }
  console.log(`emu: ready after ${((Date.now() - awal) / 1000).toFixed(1)} s`);

  if (opsi.terapkan !== false) {
    const klien = await bukaKlien(urlPg);
    try {
      console.log(`emu: terapkan-sql (lokal) on ${db}`);
      await terapkanSql(klien, { lingkungan: "lokal" });
    } catch (err) {
      await klien.end();
      await henti();
      throw err;
    }
    await klien.end();
  }
}

/** Stops the emulators started by `mulai`: SIGINT, up to 30 s, then SIGKILL to the process group. */
export async function henti() {
  const pid = bacaPid();
  if (!pid || !hidup(pid)) {
    fs.rmSync(BERKAS_PID, { force: true });
    console.log("emu: not running");
    return;
  }
  process.kill(pid, "SIGINT");
  const awal = Date.now();
  while (hidup(pid) && Date.now() - awal < BATAS_HENTI_MS) await tidur(250);
  let cara = "clean shutdown";
  try {
    process.kill(-pid, 0); // anything left in the CLI's process group (the SQL Connect binary)?
    process.kill(-pid, "SIGKILL");
    cara = hidup(pid) ? "killed after 30 s" : "clean shutdown, leftover children killed";
  } catch {
    /* group is empty */
  }
  fs.rmSync(BERKAS_PID, { force: true });
  console.log(`emu: stopped (${cara}, ${((Date.now() - awal) / 1000).toFixed(1)} s)`);
}

async function status() {
  const pid = bacaPid();
  const jalan = Boolean(pid && hidup(pid));
  let info = "";
  try {
    const r = await fetch(`http://${EMU.dataconnect}/emulator/info`, { signal: AbortSignal.timeout(2000) });
    info = `; SQL Connect answers ${r.status}`;
  } catch {
    info = "; SQL Connect does not answer";
  }
  console.log(`emu: ${jalan ? `running (pid ${pid})` : "not running"}${info}`);
  return jalan ? 0 : 3;
}

/** Runs `fn` with the emulators up, and always stops them afterwards. */
async function denganEmulator(opsi, fn) {
  const abaikan = () => {}; // Ctrl-C reaches the child; we still stop the emulators afterwards
  process.on("SIGINT", abaikan);
  process.on("SIGTERM", abaikan);
  try {
    await mulai(opsi);
    return fn();
  } finally {
    await henti();
    process.off("SIGINT", abaikan);
    process.off("SIGTERM", abaikan);
  }
}

async function uji(argsVitest) {
  return denganEmulator({}, () => {
    const hasil = spawnSync(process.execPath, [VITEST, "run", "--project", "emu", ...argsVitest], {
      cwd: AKAR,
      stdio: "inherit",
      env: envUji(),
    });
    return hasil.status ?? 1;
  });
}

async function jalankanPerintah(hanya, perintah) {
  if (perintah.length === 0) throw new Error("usage: node tools/emu.mjs jalankan [--hanya ...] -- <command...>");
  return denganEmulator({ hanya }, () => {
    const hasil = spawnSync(perintah.join(" "), { cwd: AKAR, stdio: "inherit", shell: true, env: envUji() });
    return hasil.status ?? 1;
  });
}

function bersihkanDump(teks) {
  const baris = teks.split("\n").filter((b) => {
    if (b.startsWith("--")) return false;
    if (b.startsWith("SET ")) return false;
    if (b.startsWith("SELECT pg_catalog.set_config(")) return false;
    if (b.startsWith("\\restrict") || b.startsWith("\\unrestrict")) return false; // pg_dump >= 16.10 psql meta-commands
    return true;
  });
  const rapat = baris.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return `-- Generated by \`npm run db:skema\` (tools/emu.mjs skema) from dataconnect/schema: the DDL the SQL Connect\n-- emulator creates, dumped with pg_dump --schema-only --no-owner --no-privileges. Do not edit by hand.\n\n${rapat}\n`;
}

/**
 * A throwaway copy of the project (firebase.json + dataconnect/) in .lokal/skema/ whose dataconnect.yaml
 * names DB_SKEMA instead of posdb, so the emulator reconciles the schema into an empty database.
 */
function salinProyekSkema() {
  const folder = path.join(FOLDER_LOKAL, "skema");
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder, { recursive: true });
  const konfigurasi = JSON.parse(fs.readFileSync(path.join(AKAR, "firebase.json"), "utf8"));
  fs.writeFileSync(
    path.join(folder, "firebase.json"),
    JSON.stringify({ dataconnect: konfigurasi.dataconnect, emulators: konfigurasi.emulators }, null, 2),
  );
  fs.cpSync(path.join(AKAR, "dataconnect"), path.join(folder, "dataconnect"), {
    recursive: true,
    filter: (sumber) => path.basename(sumber) !== ".dataconnect",
  });
  const yaml = path.join(folder, "dataconnect", "dataconnect.yaml");
  const teks = fs.readFileSync(yaml, "utf8");
  const baru = teks.replace(/^(\s*database:\s*)"?[A-Za-z0-9_]+"?\s*$/m, `$1"${DB_SKEMA}"`);
  if (baru === teks) throw new Error(`could not point ${yaml} at ${DB_SKEMA}`);
  fs.writeFileSync(yaml, baru);
  return folder;
}

async function skema() {
  const pid = bacaPid();
  if (pid && hidup(pid)) throw new Error("the emulators are running; stop them first (node tools/emu.mjs henti)");
  await pastikanPg({ diam: true });
  await buatUlangDatabase(urlDb(DB_EMU), DB_SKEMA);
  const folderProyek = salinProyekSkema();
  try {
    // The emulator reconciles the schema while it is being configured, before "All emulators ready".
    await mulai({ hanya: ["dataconnect"], db: DB_SKEMA, terapkan: false, folderProyek });
    await henti();
    const dump = spawnSync(
      path.join(PG_BIN, "pg_dump"),
      ["--schema-only", "--no-owner", "--no-privileges", "--dbname", urlDb(DB_SKEMA)],
      { encoding: "utf8" },
    );
    if (dump.status !== 0) throw new Error(`pg_dump failed:\n${dump.stderr}`);
    const baru = bersihkanDump(dump.stdout);
    const lama = fs.existsSync(SKEMA_SQL) ? fs.readFileSync(SKEMA_SQL, "utf8") : null;
    fs.mkdirSync(path.dirname(SKEMA_SQL), { recursive: true });
    fs.writeFileSync(SKEMA_SQL, baru);
    const tabel = (baru.match(/^CREATE TABLE /gm) ?? []).length;
    console.log(`emu: wrote ${path.relative(AKAR, SKEMA_SQL)} (${tabel} table(s); ${lama === baru ? "unchanged" : "changed"})`);
  } finally {
    await hapusDatabase(urlDb(DB_EMU), DB_SKEMA);
    fs.rmSync(folderProyek, { recursive: true, force: true });
  }
}

function binerSqlConnect() {
  const info = JSON.parse(
    fs.readFileSync(path.join(AKAR, "node_modules", "firebase-tools", "lib", "emulator", "downloadableEmulatorInfo.json"), "utf8"),
  ).dataconnect;
  const platform = process.platform === "darwin" ? (process.arch === "arm64" ? "darwin_arm64" : "darwin") : process.platform === "win32" ? "win32" : "linux";
  const rinci = info[platform];
  const cache = process.env.FIREBASE_EMULATORS_PATH || path.join(os.homedir(), ".cache", "firebase", "emulators");
  const biner = path.join(cache, rinci.downloadPathRelativeToCacheDir);
  if (!fs.existsSync(biner)) {
    console.log(`emu: ${rinci.downloadPathRelativeToCacheDir} not cached; downloading through the Firebase CLI`);
    const r = spawnSync(process.execPath, [FIREBASE, "setup:emulators:dataconnect"], { cwd: AKAR, stdio: "inherit" });
    if (r.status !== 0 || !fs.existsSync(biner)) throw new Error(`could not get ${biner}`);
  }
  return { biner, versi: rinci.version };
}

function bangun() {
  const { biner, versi } = binerSqlConnect();
  const hasil = spawnSync(biner, ["--logtostderr", "-v=0", "build", `--config_dir=${path.join(AKAR, "dataconnect")}`], {
    encoding: "utf8",
  });
  if (hasil.error) throw hasil.error;
  if (hasil.status !== 0) throw new Error(`SQL Connect build ${versi} failed (exit ${hasil.status}):\n${hasil.stderr}`);
  let keluaran;
  try {
    keluaran = JSON.parse(hasil.stdout);
  } catch {
    throw new Error(`cannot parse the build output:\n${hasil.stdout}\n${hasil.stderr}`);
  }
  const daftar = Array.isArray(keluaran.errors) ? keluaran.errors : [];
  const asing = daftar.filter((e) => !PERINGATAN_DIKENAL.includes(e.message));
  for (const e of daftar) {
    const tempat = e.extensions?.file ? ` (${e.extensions.file}${e.locations?.[0] ? `:${e.locations[0].line}` : ""})` : "";
    const tanda = PERINGATAN_DIKENAL.includes(e.message) ? "known" : "FAIL";
    console.log(`  [${tanda}] ${e.extensions?.warningLevel ?? "ERROR"}: ${e.message}${tempat}`);
  }
  const ekstensi = keluaran.metadata?.primaryDataSource?.postgres?.requiredExtensions;
  console.log(`emu: SQL Connect ${versi} build: ${daftar.length} warning(s)/error(s), ${asing.length} not accepted; required extensions ${JSON.stringify(ekstensi ?? [])}`);
  return asing.length === 0 ? 0 : 1;
}

async function utama(argv) {
  const pemisah = argv.indexOf("--");
  const depan = pemisah === -1 ? argv : argv.slice(0, pemisah);
  const belakang = pemisah === -1 ? [] : argv.slice(pemisah + 1);
  const { values, positionals } = parseArgs({
    args: depan,
    options: { hanya: { type: "string" } },
    allowPositionals: true,
    strict: true,
  });
  const hanya = values.hanya ? values.hanya.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
  switch (positionals[0]) {
    case "mulai":
      await mulai({ hanya });
      return 0;
    case "henti":
      await henti();
      return 0;
    case "status":
      return status();
    case "uji":
      return uji(belakang);
    case "jalankan":
      return jalankanPerintah(hanya, belakang);
    case "skema":
      await skema();
      return 0;
    case "bangun":
      return bangun();
    default:
      console.error("usage: node tools/emu.mjs mulai [--hanya a,b] | henti | status | uji [-- vitest args] | jalankan [--hanya a,b] -- <cmd> | skema | bangun");
      return 2;
  }
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`emu: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
