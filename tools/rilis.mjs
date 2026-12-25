#!/usr/bin/env node
// The release pipeline's steps (spec 1.5 "Production order", 7.3 setup step, 11.1 `rilis.yml`; rev 3.8).
// .github/workflows/rilis.yml runs one step per workflow step, practice project first, in this order:
//
//   cek-jam            produksi only: refuses 06:00-18:00 WIB unless --darurat (a release takes up to an hour)
//   prasyarat          the owner's one-time Cloud Shell grants are in place (docs/release-guide.md part 1)
//   pastikan-instance  first run only: `firebase deploy --only dataconnect` creates pos-instance; waits RUNNABLE.
//                      That deploy runs once; its error stops the release only when no instance was started.
//                      produksi, every run: backups, point-in-time recovery, deletion protection and the other
//                      safety settings are on, or the release stops here (latihan: left as it is, free trial)
//   migrasi            1. firebase dataconnect:sql:migrate (never --force), three tries at most
//   siapkan-db         setup: IAM db user pos-fungsi, role pos_peran_fungsi, grant (7.3, 4.1, decision 169)
//   terapkan           2. terapkan-sql --cloud --peran firebaseowner_posdb_public (and 4. again after deploy)
//   siapkan-fungsi     builds functions/lib, vendors @pos/kontrak as JS, writes functions/.env.<alias>
//   bangun-web         builds web/dist with the project's web app config (job 2 A5 "kasir")
//   deploy             3. firebase deploy --only dataconnect,functions,hosting (never --force), tried twice; image cleanup policy
//   asap               5. smoke test: periksa_aturan, route C's login, callables answer UNAUTHENTICATED,
//                         functions run as pos-fungsi, hosting serves the app
//
//   node tools/rilis.mjs <step> --lingkungan latihan|produksi [--darurat] [--rute B]
//   node tools/rilis.mjs siapkan-db --url <pg url> --login-fungsi <role> [--peran-admin <role>]   (local test)
//   node tools/rilis.mjs asap --lokal --lingkungan latihan --login-fungsi <role>                 (emulator)
//
// gcloud comes from PATH and firebase from node_modules (POS_FIREBASE_BIN overrides both for the tests'
// fakes, with POS_GCLOUD_BIN). Every command line is printed before it runs; no secret is ever on one.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as tidur } from "node:timers/promises";
import { parseArgs } from "node:util";
import { AKAR, EMU, PROYEK_EMU, adalahSkripUtama, bukaKlien, bukaKlienCloud, samarkan, urlDb, DB_EMU } from "./lib/koneksi.mjs";
import {
  FUNGSI_CALLABLE,
  INSTANCE,
  LINGKUNGAN_AWAN,
  PERAN_ADMIN_CLOUDSQL,
  PERAN_PEMILIK_AWAN,
  PERAN_PENULIS_AWAN,
  RAHASIA_FUNGSI,
  WILAYAH,
  akunBuild,
  argsDeploy,
  argsMigrasi,
  asapCallable,
  asapDb,
  asapHosting,
  dbAgenDataConnect,
  idProyek,
  isiEnvFungsi,
  jamWib,
  nama,
  pilihAppWeb,
  setelanKurang,
  siapkanPeranFungsi,
  varWeb,
  waktuSekarang,
} from "./lib/rilis.mjs";

const FIREBASE_JS = path.join(AKAR, "node_modules", "firebase-tools", "lib", "bin", "firebase.js");
const TSC = path.join(AKAR, "node_modules", "typescript", "bin", "tsc");
const PANDUAN = "docs/release-guide.md";

/** Roles the build account and the runtime account must hold (docs/notes/gcp-organization-plan.md B8a/C6a). */
const PERAN_FUNGSI_IAM = ["roles/cloudsql.client", "roles/cloudsql.instanceUser", "roles/firebasedataconnect.dataAdmin"];
const PERAN_BUILD_IAM = "roles/cloudbuild.builds.builder";

// ---------------------------------------------------------------------------------------------------------
// Running commands

/**
 * Runs a program; prints the command line first. Throws on a non-zero exit unless `boleh` is set.
 * @param {string} program
 * @param {string[]} args
 * @param {{ tangkap?: boolean, boleh?: boolean, cwd?: string, env?: NodeJS.ProcessEnv }} [o]
 */
export function jalankan(program, args, o = {}) {
  console.log(`$ ${[path.basename(program), ...args].join(" ")}`);
  const h = spawnSync(program, args, {
    cwd: o.cwd ?? AKAR,
    env: o.env ?? process.env,
    encoding: "utf8",
    stdio: o.tangkap ? ["ignore", "pipe", "pipe"] : "inherit",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (h.error) throw h.error;
  if (h.status !== 0 && !o.boleh) {
    const ekor = o.tangkap ? `\n${(h.stderr || "").trim().split("\n").slice(-15).join("\n")}` : "";
    throw new Error(`${path.basename(program)} ${args[0] ?? ""} exited with ${h.status}${ekor}`);
  }
  return { status: h.status ?? 1, keluar: h.stdout ?? "", galat: h.stderr ?? "" };
}

/** @param {string[]} args @param {Parameters<typeof jalankan>[2]} [o] */
function firebase(args, o) {
  const palsu = process.env.POS_FIREBASE_BIN;
  return palsu ? jalankan(palsu, args, o) : jalankan(process.execPath, [FIREBASE_JS, ...args], o);
}

/** @param {string[]} args @param {Parameters<typeof jalankan>[2]} [o] */
export function gcloud(args, o) {
  return jalankan(process.env.POS_GCLOUD_BIN || "gcloud", [...args, "--quiet"], o);
}

/** @param {string} teks */
export function json(teks) {
  try {
    return JSON.parse(teks);
  } catch {
    throw new Error(`expected JSON, got: ${teks.slice(0, 200)}`);
  }
}

/** A GitHub Actions annotation when running there, else a plain line. */
function catatan(jenis, judul, teks) {
  if (process.env.GITHUB_ACTIONS === "true") console.log(`::${jenis} title=${judul}::${teks.replace(/\n/g, "%0A")}`);
  else console.log(`${jenis.toUpperCase()}: ${judul}: ${teks}`);
}

function ringkasan(baris) {
  const f = process.env.GITHUB_STEP_SUMMARY;
  if (f) fs.appendFileSync(f, baris + "\n");
}

function nomorProyek(proyek) {
  const n = gcloud(["projects", "describe", proyek, "--format=value(projectNumber)"], { tangkap: true }).keluar.trim();
  if (!/^\d{6,}$/.test(n)) throw new Error(`could not read the project number of ${proyek}`);
  return n;
}

// ---------------------------------------------------------------------------------------------------------
// Steps

/** Production may start a release only before 06:00 or from 18:00 WIB (rev 3.8, from spec 1.5). */
export function tolakMulaiRilis({ lingkungan, darurat, waktu }) {
  if (lingkungan !== "produksi" || darurat) return null;
  const jam = jamWib(waktu);
  if (jam >= 6 && jam < 18) {
    return `it is ${String(jam).padStart(2, "0")}:xx WIB. A production release starts before 06:00 or from 18:00 WIB, so that it ends before the store opens at 07:00 (or tick "darurat").`;
  }
  return null;
}

function langkahCekJam(a) {
  const tolak = tolakMulaiRilis({ lingkungan: a.lingkungan, darurat: a.darurat, waktu: waktuSekarang() });
  if (tolak) throw new Error(tolak);
  console.log(`cek-jam: ${a.lingkungan}${a.darurat ? " (darurat)" : ""}: allowed at ${jamWib(waktuSekarang())}:xx WIB`);
}

/** The owner's one-time grants (release guide part 1). Fails with every missing item listed. */
function langkahPrasyarat(a) {
  const proyek = idProyek(a.lingkungan);
  const n = nama(proyek);
  const nomor = nomorProyek(proyek);
  const kurang = [];
  const peringatan = [];

  if (gcloud(["iam", "service-accounts", "describe", n.emailFungsi, `--project=${proyek}`, "--format=value(email)"], { tangkap: true, boleh: true }).status !== 0) {
    kurang.push(`service account ${n.emailFungsi} does not exist (${PANDUAN}, block 1)`);
  }
  for (const rahasia of RAHASIA_FUNGSI) {
    // the guide's block that creates this secret: the assistant's key is block 4b, the two peppers block 4
    const blok = rahasia === "ANTHROPIC_API_KEY" ? "block 4b" : "block 4";
    const d = gcloud(["secrets", "describe", rahasia, `--project=${proyek}`, "--format=value(name)"], { tangkap: true, boleh: true });
    if (d.status !== 0) {
      kurang.push(`secret ${rahasia} does not exist, or github-deploy cannot see it (roles/secretmanager.viewer) (${PANDUAN}, blocks 3 and ${blok.slice(6)})`);
      continue;
    }
    // `firebase deploy` pins the secret's latest version: a secret with no version, or whose latest is disabled or
    // destroyed, passes the check above and then fails the whole deploy
    const v = gcloud(["secrets", "versions", "describe", "latest", `--secret=${rahasia}`, `--project=${proyek}`, "--format=value(state)"], { tangkap: true, boleh: true });
    const keadaan = v.status === 0 ? (v.keluar ?? "").trim() : null;
    if (keadaan !== "ENABLED") {
      kurang.push(keadaan === null
        ? `secret ${rahasia} has no readable version: it holds no value yet, or github-deploy cannot see its versions (${PANDUAN}, ${blok})`
        : `the latest version of secret ${rahasia} is ${keadaan || "in an unknown state"}, not ENABLED (${PANDUAN}, ${blok})`);
      continue;
    }
    const p = gcloud(["secrets", "get-iam-policy", rahasia, `--project=${proyek}`, "--format=json"], { tangkap: true, boleh: true });
    if (p.status !== 0) {
      kurang.push(`cannot read who may read secret ${rahasia} (roles/secretmanager.viewer on github-deploy, ${PANDUAN}, block 3)`);
      continue;
    }
    const ikatan = json(p.keluar || "{}").bindings ?? [];
    const boleh = ikatan.some((b) => b.role === "roles/secretmanager.secretAccessor" && (b.members ?? []).includes(`serviceAccount:${n.emailFungsi}`));
    if (!boleh) kurang.push(`${n.emailFungsi} may not read secret ${rahasia} (${PANDUAN}, ${blok})`);
  }
  const kebijakan = gcloud(["projects", "get-iam-policy", proyek, "--format=json"], { tangkap: true, boleh: true });
  if (kebijakan.status !== 0) {
    peringatan.push("cannot read the project's role list; the roles of pos-fungsi and of the build account were not checked");
  } else {
    const ikatan = json(kebijakan.keluar).bindings ?? [];
    const punya = (anggota, peran) => ikatan.some((b) => b.role === peran && !b.condition && (b.members ?? []).includes(anggota));
    for (const peran of PERAN_FUNGSI_IAM) {
      if (!punya(`serviceAccount:${n.emailFungsi}`, peran)) kurang.push(`${n.emailFungsi} lacks ${peran} (${PANDUAN}, block 1)`);
    }
    if (!punya(`serviceAccount:${akunBuild(nomor)}`, PERAN_BUILD_IAM)) {
      kurang.push(`the build account ${akunBuild(nomor)} lacks ${PERAN_BUILD_IAM} (${PANDUAN}, block 2)`);
    }
  }
  for (const p of peringatan) catatan("warning", "prasyarat", p);
  if (kurang.length) {
    ringkasan(`## ${a.lingkungan}: one-time setup missing\n\n${kurang.map((k) => `- ${k}`).join("\n")}`);
    throw new Error(`one-time setup missing on ${proyek}:\n  - ${kurang.join("\n  - ")}`);
  }
  console.log(`prasyarat: ${proyek}: pos-fungsi, its roles, the build account's role and the secrets are in place`);
}

/** gcloud's view of an instance (pos-instance unless named): null when it does not exist. */
export function bacaInstance(proyek, instance = INSTANCE) {
  const h = gcloud(["sql", "instances", "list", `--project=${proyek}`, `--filter=name=${instance}`, "--format=json(name,state,region,databaseVersion)"], { tangkap: true });
  const daftar = json(h.keluar.trim() || "[]");
  return Array.isArray(daftar) && daftar.length ? daftar[0] : null;
}

/** Cloud SQL states that never become RUNNABLE by themselves. */
const KEADAAN_BUNTU = ["FAILED", "SUSPENDED", "PENDING_DELETE"];

/** Waits until pos-instance is RUNNABLE; `ins` is the last answer of bacaInstance. Returns the new answer. */
async function tungguSiap(proyek, ins) {
  const maks = Number(process.env.POS_TUNGGU_MAKS_DETIK ?? 2400) * 1000;
  const jeda = Number(process.env.POS_TUNGGU_JEDA_DETIK ?? 30) * 1000;
  const awal = Date.now();
  while (ins?.state !== "RUNNABLE") {
    // waiting cures none of these: Google could not make the instance, or it is switched off or being deleted.
    // (An empty answer is waited on as before: it may be a hiccup of the list, and a wrong stop here costs a release.)
    if (KEADAAN_BUNTU.includes(ins?.state)) throw new Error(`${INSTANCE} is ${ins.state}: waiting will not change that. Stop and tell the agent`);
    if (Date.now() - awal > maks) throw new Error(`${INSTANCE} is ${ins?.state} after ${maks / 60000} minutes; run the release again later`);
    console.log(`pastikan-instance: ${INSTANCE} is ${ins?.state}; waiting`);
    await tidur(jeda);
    ins = bacaInstance(proyek);
  }
  return ins;
}

/**
 * One patch. While Google answers that another operation runs (the nightly backup, for example), waits and asks again.
 * gcloud itself stops watching after 10 minutes ("taking longer than expected"): the change is accepted then, so this
 * waits for its operation instead of sending it twice.
 */
async function patchSabar(proyek, args) {
  const maks = Number(process.env.POS_TUNGGU_MAKS_DETIK ?? 1200) * 1000;
  const awal = Date.now();
  for (;;) {
    try {
      return gcloud(args, { tangkap: true, env: { ...process.env, CLOUDSDK_CORE_DISABLE_PROMPTS: "1" } });
    } catch (err) {
      const pesan = String(err instanceof Error ? err.message : err);
      const op = /operations\/([\w-]+)[^]*taking longer than expected/i.exec(pesan)?.[1];
      if (op) {
        console.log(`pastikan-instance: Google is still working on the change to ${INSTANCE}; waiting`);
        return gcloud(["sql", "operations", "wait", op, `--project=${proyek}`, `--timeout=${Math.max(1, Math.round(maks / 1000))}`], { tangkap: true });
      }
      if (!/another operation|operationInProgress|HTTPError 409/i.test(pesan) || Date.now() - awal > maks) throw err;
      console.log(`pastikan-instance: ${INSTANCE} is busy with another operation; waiting`);
      await tidur(Number(process.env.POS_TUNGGU_JEDA_DETIK ?? 30) * 1000);
    }
  }
}

/**
 * Production only: switches on the safety settings that are missing (setelanKurang), stage by stage, and reads them back
 * after each. A backup or recovery setting that is still off stops the release before the migrations and the app; the
 * disk limit is only reported. Nothing missing: no patch, because switching on point-in-time recovery restarts the
 * instance and a normal release must not.
 */
async function pastikanSetelanProduksi(proyek) {
  const baca = (tahap) => {
    const ins = json(gcloud(["sql", "instances", "describe", INSTANCE, `--project=${proyek}`, "--format=json(state,region,settings)"], { tangkap: true }).keluar);
    if (!ins?.settings) throw new Error(`gcloud did not show the settings of ${INSTANCE}; nothing was changed`);
    return setelanKurang(ins).filter((k) => tahap === undefined || k.tahap === tahap);
  };
  const sebut = (daftar) => daftar.map((k) => k.nama).join("; ");
  const semua = baca();
  if (!semua.length) {
    console.log("pastikan-instance: backups and the other safety settings are on; nothing changed");
    ringkasan("- produksi: backups and the other database safety settings are on; nothing changed");
    return;
  }
  for (const tahap of [1, 2, 3]) {
    const kurang = semua.filter((k) => k.tahap === tahap);
    if (!kurang.length) continue;
    console.log(`pastikan-instance: switching on: ${sebut(kurang)}`);
    try {
      // `gcloud beta` is a separate component; without the variable gcloud would ask before installing it on the runner
      await patchSabar(proyek, [...(tahap === 3 ? ["beta"] : []), "sql", "instances", "patch", INSTANCE, `--project=${proyek}`, ...kurang.flatMap((k) => k.flag)]);
      await tungguSiap(proyek, bacaInstance(proyek));
      const masih = baca(tahap);
      if (masih.length) throw new Error(`the change was accepted, but still off on ${INSTANCE}: ${sebut(masih)}`);
      ringkasan(`- produksi: switched on and read back: ${sebut(kurang)}`);
    } catch (err) {
      if (tahap === 3) {
        console.log(`pastikan-instance: not set, the release goes on: ${sebut(kurang)}: ${err instanceof Error ? err.message : err}`);
        ringkasan(`- produksi: NOT set: ${sebut(kurang)}. No data is at risk (the disk still grows); set it once in the Google console`);
        continue;
      }
      ringkasan(`## produksi: STOPPED, the database safety settings are not confirmed\n\nWanted: ${sebut(kurang)}.${tahap === 2 ? " The daily backups and the deletion protection ARE on." : ""} The release stopped before the migrations and the app.`);
      throw err;
    }
  }
}

async function langkahPastikanInstance(a) {
  const proyek = idProyek(a.lingkungan);
  let ins = bacaInstance(proyek);
  // Set when this run's own deploy created the instance: the step then waits before anything else touches it.
  // `lulus`: how that deploy ended. `dibuat`: the instance was still being created at the first look after it.
  /** @type {null | { lulus: boolean, dibuat: boolean }} */
  let tungguSkema = null;
  if (!ins) {
    console.log(`pastikan-instance: ${INSTANCE} does not exist in ${proyek}: the first deploy of dataconnect creates it (spec 0.1 stage 5)`);
    // [practice release 5, 8 Dec] This deploy makes the SQL Connect service, starts the instance and then stores the
    // schema. On the practice project's first run the last part ended with "Could not validate the Cloud SQL instance:
    // permission_denied" seconds after the service was made (the deploy account did hold the role the message names),
    // and the next run, which found the instance, linked it in `migrasi` and built the tables. So an error here stops
    // the release only when no instance was started. The deploy is never repeated.
    const h = firebase(["deploy", "--only", "dataconnect", "--project", a.lingkungan, "--non-interactive"], { boleh: true });
    ins = bacaInstance(proyek);
    // the deploy ends seconds after it asked for the instance: look for a minute before deciding that none was started
    for (let lihat = 0; !ins && lihat < 6; lihat++) {
      await tidur(Number(process.env.POS_TUNGGU_JEDA_DETIK ?? 10) * 1000);
      ins = bacaInstance(proyek);
    }
    if (h.status !== 0) {
      if (!ins) throw new Error(`the first dataconnect deploy exited with ${h.status} and ${INSTANCE} does not exist: its error is above`);
      console.log(`pastikan-instance: the first dataconnect deploy exited with ${h.status}, but ${INSTANCE} exists (${ins.state}): going on, the next step links it and builds the tables`);
      ringkasan(`- ${a.lingkungan}: Cloud SQL instance ${INSTANCE} created by the first SQL Connect deploy. That deploy then ended with an error (exit ${h.status}; the practice project's first run ended the same way, with "Could not validate the Cloud SQL instance"). The error is in this step's log; the release went on`);
    } else if (ins) {
      // The deploy passed while the instance is still being created: firebase-tools 15.38.1 then stores the schema with
      // "schemaMigration: MIGRATE_COMPATIBLE" and leaves the tables to Google (schemaMigration.js, "Skip SQL schema
      // migration because Cloud SQL is still being created"). No release of this pipeline has gone this way yet.
      if (ins.state !== "RUNNABLE") {
        console.log(`pastikan-instance: NOTE: the first dataconnect deploy passed while ${INSTANCE} is ${ins.state}. No release has gone this way before: the next step shows whether the tables are there`);
      }
      ringkasan(`- ${a.lingkungan}: Cloud SQL instance ${INSTANCE} created by the first SQL Connect deploy`);
    }
    // [re-check 25 Dec] While the instance is being created, firebase-tools 15.38.1 hands the schema to Google without
    // waiting for it and goes on to the connectors (deploy/dataconnect/release.js); an error there (a 503, a timeout)
    // still ends the deploy with exit 1, and a deploy that ran long can end after the instance is ready. The tool
    // cannot read which error it was (the deploy writes straight to the log). So the wait below follows neither the
    // way the deploy ended nor the state seen here: a run that created the instance always waits.
    if (ins) tungguSkema = { lulus: h.status === 0, dibuat: ins.state !== "RUNNABLE" };
  }
  if (!ins) throw new Error(`${INSTANCE} still does not exist after the dataconnect deploy`);
  const tolakWilayah = () => {
    if (ins.region && ins.region !== WILAYAH) throw new Error(`${INSTANCE} is in ${ins.region}, not ${WILAYAH}: stop and tell the agent`);
  };
  tolakWilayah();
  ins = await tungguSiap(proyek, ins);
  tolakWilayah(); // again: the answer from before the wait may not have named the region yet
  console.log(`pastikan-instance: ${INSTANCE} is RUNNABLE in ${ins.region ?? WILAYAH} (${ins.databaseVersion ?? "?"})`);
  if (tungguSkema) {
    // Google's own operation starts on the tables when the instance is ready. The safety settings below restart the
    // instance, and `migrasi` would meet that operation half-way: give it time first.
    const detik = Number(process.env.POS_TUNGGU_SKEMA_DETIK ?? 600);
    console.log(`pastikan-instance: waiting ${detik / 60} minutes before anything else touches ${INSTANCE}, so that Google's own work on the tables is not cut short`);
    await tidur(detik * 1000);
    const kapan = tungguSkema.dibuat ? `while ${INSTANCE} was still being created` : `and ${INSTANCE} was RUNNABLE at the next look`;
    const tunggu = `the step waited ${detik / 60} minutes before going on`;
    ringkasan(
      !tungguSkema.lulus
        ? `- ${a.lingkungan}: the first SQL Connect deploy ended with its error ${kapan}. It may have handed the tables to Google before that, so ${tunggu}`
        : tungguSkema.dibuat
          ? `- ${a.lingkungan}: the first SQL Connect deploy passed ${kapan}, so Google builds the tables by itself. No release has gone this way before; ${tunggu}`
          : `- ${a.lingkungan}: the first SQL Connect deploy passed ${kapan}. That deploy may still have left the tables to Google, so ${tunggu}`,
    );
  }
  // the practice copy is never patched: switching backups on would end its free trial
  if (a.lingkungan === "produksi") await pastikanSetelanProduksi(proyek);
}

/**
 * 1. The tables. A failed try is repeated twice, a minute apart, with the same command (never --force). Right after
 * a new instance two things pass by themselves: Google still moving the first schema into it ("is being created"),
 * and another operation running on the instance. A refusal (a destructive change) fails all three tries the same way.
 */
async function langkahMigrasi(a) {
  idProyek(a.lingkungan);
  const KALI = 3;
  for (let ke = 1; ; ke++) {
    const h = firebase(argsMigrasi(a.lingkungan), { boleh: ke < KALI });
    if (h.status === 0) return;
    console.log(`migrasi: dataconnect:sql:migrate exited with ${h.status} (try ${ke} of ${KALI}); waiting, then trying again`);
    await tidur(Number(process.env.POS_TUNGGU_JEDA_DETIK ?? 60) * 1000);
  }
}

async function bukaAwan(lingkungan) {
  const n = nama(idProyek(lingkungan));
  return bukaKlienCloud({ instance: n.instance, pengguna: n.dbDeploy, db: DB_EMU });
}

async function langkahSiapkanDb(a) {
  if (a.url) {
    if (!a["login-fungsi"]) throw new Error("--url needs --login-fungsi <role>");
    const klien = await bukaKlien(a.url);
    try {
      console.log(`siapkan-db: ${samarkan(a.url)}`);
      await siapkanPeranFungsi(klien, { loginFungsi: a["login-fungsi"], peranAdmin: a["peran-admin"] ?? null, grup: a.grup });
    } finally {
      await klien.end();
    }
    return;
  }
  const proyek = idProyek(a.lingkungan);
  const n = nama(proyek);
  const nomor = nomorProyek(proyek);
  const pengguna = gcloud(["sql", "users", "list", `--instance=${INSTANCE}`, `--project=${proyek}`, "--format=value(name)"], { tangkap: true })
    .keluar.split("\n").map((s) => s.trim()).filter(Boolean);
  if (!pengguna.includes(n.dbFungsi)) {
    gcloud(["sql", "users", "create", n.dbFungsi, `--instance=${INSTANCE}`, `--project=${proyek}`, "--type=cloud_iam_service_account"]);
  } else {
    console.log(`siapkan-db: database user ${n.dbFungsi} exists`);
  }
  let { klien, tutup, label } = await bukaAwan(a.lingkungan);
  let terbuka = true;
  try {
    console.log(`siapkan-db: ${label}`);
    const pemilik = await klien.query("SELECT pg_has_role(session_user, $1, 'MEMBER') AS h", [PERAN_PEMILIK_AWAN]);
    if (!pemilik.rows[0].h) {
      // firebase-tools grants it at the first migrate (greenfield); this repairs a project set up otherwise.
      await tutup();
      terbuka = false;
      firebase(["dataconnect:sql:grant", "--role", "owner", "--email", n.emailDeploy, "--project", a.lingkungan, "--non-interactive"]);
      ({ klien, tutup, label } = await bukaAwan(a.lingkungan));
      terbuka = true;
    }
    const hasil = await siapkanPeranFungsi(klien, {
      loginFungsi: n.dbFungsi,
      peranAdmin: PERAN_ADMIN_CLOUDSQL,
      loginLain: [PERAN_PENULIS_AWAN, dbAgenDataConnect(nomor)],
    });
    for (const p of hasil.peringatan) catatan("warning", "siapkan-db", p);
  } finally {
    if (terbuka) await tutup();
  }
}

function langkahTerapkan(a) {
  const args = [path.join(AKAR, "tools", "terapkan-sql.mjs")];
  if (a.url) {
    args.push("--url", a.url, "--lingkungan", a.lingkungan);
    if (a.peran) args.push("--peran", a.peran);
  } else {
    const n = nama(idProyek(a.lingkungan));
    args.push("--cloud", "--lingkungan", a.lingkungan, "--peran", PERAN_PEMILIK_AWAN, "--instance", n.instance, "--pengguna", n.dbDeploy);
  }
  if (a.darurat) args.push("--darurat");
  jalankan(process.execPath, args);
}

/**
 * Prepares functions/ for `firebase deploy` IN THE CHECKOUT IT IS GIVEN (the CI runner's, or a test copy):
 * Cloud Build installs functions/package.json from npm, where the workspace package @pos/kontrak does
 * not exist, and Node will not strip types under node_modules. So kontrak is compiled to JS into
 * functions/vendor/kontrak and the dependency is pointed there (file:). [Builder decision] No repository
 * file changes: refused outside CI unless --akar names a copy.
 */
function langkahSiapkanFungsi(a) {
  const akar = a.akar ? path.resolve(a.akar) : AKAR;
  if (!a.akar && process.env.GITHUB_ACTIONS !== "true") {
    throw new Error("siapkan-fungsi rewrites functions/package.json; it runs only on the CI runner (or with --akar <copy>)");
  }
  const proyek = idProyek(a.lingkungan, akar);
  const fungsi = path.join(akar, "functions");
  jalankan(process.execPath, [TSC, "-p", path.join(fungsi, "tsconfig.build.json")], { cwd: akar });

  const vendor = path.join(fungsi, "vendor", "kontrak");
  fs.rmSync(vendor, { recursive: true, force: true });
  fs.mkdirSync(vendor, { recursive: true });
  const kontrak = path.join(akar, "packages", "kontrak");
  const pkgKontrak = json(fs.readFileSync(path.join(kontrak, "package.json"), "utf8"));
  const tsconfig = path.join(vendor, "tsconfig.vendor.json");
  fs.writeFileSync(tsconfig, JSON.stringify({
    extends: path.join(akar, "tsconfig.base.json"),
    compilerOptions: { noEmit: false, rootDir: path.join(kontrak, "src"), outDir: vendor, declaration: false, sourceMap: false },
    include: [path.join(kontrak, "src")],
  }, null, 2));
  jalankan(process.execPath, [TSC, "-p", tsconfig], { cwd: akar });
  fs.rmSync(tsconfig);
  fs.writeFileSync(path.join(vendor, "package.json"), JSON.stringify({
    name: pkgKontrak.name,
    version: pkgKontrak.version,
    private: true,
    type: "module",
    exports: { ".": "./index.js" },
    dependencies: pkgKontrak.dependencies ?? {},
  }, null, 2) + "\n");

  const berkasPkg = path.join(fungsi, "package.json");
  const pkg = json(fs.readFileSync(berkasPkg, "utf8"));
  if (!pkg.dependencies?.[pkgKontrak.name]) throw new Error(`functions/package.json does not depend on ${pkgKontrak.name}`);
  pkg.dependencies[pkgKontrak.name] = "file:vendor/kontrak";
  fs.writeFileSync(berkasPkg, JSON.stringify(pkg, null, 2) + "\n");

  fs.writeFileSync(path.join(fungsi, `.env.${a.lingkungan}`), isiEnvFungsi(proyek));
  console.log(`siapkan-fungsi: functions/lib built, ${pkgKontrak.name} vendored as JS, functions/.env.${a.lingkungan} written for ${proyek}`);
}

/** Builds web/dist for the project; the config values are passed in the environment and never printed. */
function langkahBangunWeb(a) {
  const proyek = idProyek(a.lingkungan);
  const appId = pilihAppWeb(json(firebase(["apps:list", "WEB", "--project", a.lingkungan, "--json"], { tangkap: true }).keluar));
  const konfig = json(firebase(["apps:sdkconfig", "WEB", appId, "--project", a.lingkungan, "--json"], { tangkap: true }).keluar);
  const v = varWeb(konfig, proyek, a.rute ?? "B");
  console.log(`bangun-web: building for ${proyek} with ${Object.keys(v).join(", ")} (route ${v.VITE_RUTE})`);
  jalankan("npm", ["run", "build", "-w", "web"], { env: { ...process.env, ...v } });
  periksaBuildWeb(path.join(AKAR, "web", "dist"), proyek);
}

/**
 * The built app must be the real app of this project (a wrong build never reaches a shop):
 * 1. its own project variable names this project. The bundler writes the app's environment into the bundle as
 *    `VITE_FIREBASE_PROJECT_ID:"<id>"`, and that value is the project the app talks to (web/src/data/firebase.ts);
 * 2. no other cloud project's id stands between quotes anywhere;
 * 3. it does not run on the fake backend (VITE_ADAPTER=palsu saves every sale in the browser only).
 * [rev 3.56] The id as plain text proves nothing: the two-cashier page holds the production id as a pattern in every
 * build, so a build for no project, and the fake-backend build `npm run uji:web` leaves in web/dist, used to pass
 * the production check. If the bundler ever writes the variable another way, the check refuses every build and
 * tools/uji/bangun-web-proyek.test.mjs says so before any release.
 * @param {string} dist
 * @param {string} proyek
 */
export function periksaBuildWeb(dist, proyek) {
  if (!fs.existsSync(path.join(dist, "index.html"))) throw new Error(`${dist}/index.html missing: run bangun-web first`);
  const lain = LINGKUNGAN_AWAN.map((l) => idProyek(l)).filter((p) => p !== proyek);
  const K = "[\"'`]";
  const milikNya = new RegExp(`VITE_FIREBASE_PROJECT_ID${K}?\\s*:\\s*${K}${proyek}${K}`);
  const palsu = new RegExp(`VITE_ADAPTER${K}?\\s*:\\s*${K}palsu${K}`);
  let ada = false;
  const telusur = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) telusur(f);
      else if (/\.(js|html)$/.test(e.name)) {
        const t = fs.readFileSync(f, "utf8");
        if (milikNya.test(t)) ada = true;
        for (const p of lain) {
          if (new RegExp(`${K}${p}${K}`).test(t)) throw new Error(`${path.relative(dist, f)} names project ${p}: wrong build for ${proyek}`);
        }
        if (palsu.test(t)) throw new Error(`${path.relative(dist, f)} runs on the fake backend (VITE_ADAPTER=palsu): wrong build for ${proyek}`);
      }
    }
  };
  telusur(dist);
  if (!ada) throw new Error(`the build in ${dist} does not name ${proyek} as its own project: wrong build`);
}

function langkahDeploy(a) {
  const proyek = idProyek(a.lingkungan);
  const fungsi = path.join(AKAR, "functions");
  if (!fs.existsSync(path.join(fungsi, `.env.${a.lingkungan}`))) throw new Error(`functions/.env.${a.lingkungan} missing: run siapkan-fungsi first`);
  if (!fs.existsSync(path.join(fungsi, "vendor", "kontrak", "index.js"))) throw new Error("functions/vendor/kontrak missing: run siapkan-fungsi first");
  periksaBuildWeb(path.join(AKAR, "web", "dist"), proyek);
  // [practice release 7, 8 Dec] Without a cleanup policy on the functions' image repository firebase-tools ends a
  // non-interactive deploy with an error (it only offers --force, which this pipeline never passes: it would also
  // delete functions). So the policy is set by its own command: before the deploy when the repository exists
  // already, and again after a failed first try, when the first deploy has just created it. The second try also
  // covers the first deploy's own races (five functions creating the same source bucket at once, 409).
  const kebijakan = () => firebase(["functions:artifacts:setpolicy", "--location", WILAYAH, "--days", "3", "--force", "--project", a.lingkungan, "--non-interactive"], { boleh: true });
  kebijakan();
  if (firebase(argsDeploy(a.lingkungan), { boleh: true }).status === 0) return;
  console.log("rilis: the deploy failed; setting the image cleanup policy and trying once more");
  kebijakan();
  firebase(argsDeploy(a.lingkungan));
}

async function langkahAsap(a) {
  const gagal = [];
  if (a.lokal) {
    const url = a.url ?? process.env.POS_PG_URL ?? urlDb(DB_EMU);
    const klien = await bukaKlien(url);
    try {
      gagal.push(...(await asapDb(klien, { lingkungan: a.lingkungan, loginFungsi: a["login-fungsi"] ?? null, grup: a.grup })));
    } finally {
      await klien.end();
    }
    for (const f of FUNGSI_CALLABLE) {
      const g = await asapCallable(`http://${process.env.POS_EMU_FUNCTIONS ?? EMU.functions}/${PROYEK_EMU}/${WILAYAH}/${f}`);
      if (g) gagal.push(g);
    }
  } else {
    const proyek = idProyek(a.lingkungan);
    const n = nama(proyek);
    const { klien, tutup } = await bukaAwan(a.lingkungan);
    try {
      gagal.push(...(await asapDb(klien, { lingkungan: a.lingkungan, loginFungsi: n.dbFungsi })));
    } finally {
      await tutup();
    }
    for (const f of FUNGSI_CALLABLE) {
      const g = await asapCallable(n.urlFungsi(f));
      if (g) gagal.push(g);
      const akun = gcloud(["functions", "describe", f, `--region=${WILAYAH}`, `--project=${proyek}`, "--format=value(serviceConfig.serviceAccountEmail)"], { tangkap: true, boleh: true });
      if (akun.status !== 0) gagal.push(`cannot read function ${f}'s service account`);
      else if (akun.keluar.trim() !== n.emailFungsi) {
        gagal.push(`function ${f} runs as ${akun.keluar.trim() || "the default account"}, not ${n.emailFungsi} (functions/src must set serviceAccount "pos-fungsi@")`);
      }
    }
    gagal.push(...(await asapHosting(n.urlHosting)));
  }
  if (gagal.length) {
    ringkasan(`## ${a.lingkungan}: smoke test FAILED\n\n${gagal.map((g) => `- ${g}`).join("\n")}`);
    throw new Error(`smoke test failed:\n  - ${gagal.join("\n  - ")}`);
  }
  ringkasan(`- ${a.lingkungan}: smoke test passed`);
  console.log(`asap: ${a.lingkungan}: passed`);
}

// ---------------------------------------------------------------------------------------------------------

const LANGKAH = {
  "cek-jam": langkahCekJam,
  prasyarat: langkahPrasyarat,
  "pastikan-instance": langkahPastikanInstance,
  migrasi: langkahMigrasi,
  "siapkan-db": langkahSiapkanDb,
  terapkan: langkahTerapkan,
  "siapkan-fungsi": langkahSiapkanFungsi,
  "bangun-web": langkahBangunWeb,
  deploy: langkahDeploy,
  asap: langkahAsap,
};

/** The step names, for the workflow test (tools/uji/alur.test.mjs). */
export const NAMA_LANGKAH = Object.keys(LANGKAH);

async function utama(argv) {
  const { values: a, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    strict: true,
    options: {
      lingkungan: { type: "string" },
      darurat: { type: "boolean", default: false },
      rute: { type: "string" },
      url: { type: "string" },
      peran: { type: "string" },
      "login-fungsi": { type: "string" },
      "peran-admin": { type: "string" },
      grup: { type: "string" },
      akar: { type: "string" },
      lokal: { type: "boolean", default: false },
    },
  });
  const langkah = positionals[0];
  const fn = LANGKAH[/** @type {keyof typeof LANGKAH} */ (langkah)];
  if (!fn || positionals.length !== 1) throw new Error(`usage: node tools/rilis.mjs <${Object.keys(LANGKAH).join("|")}> --lingkungan latihan|produksi`);
  const lokalBoleh = (langkah === "siapkan-db" && a.url) || (langkah === "terapkan" && a.url) || (langkah === "asap" && a.lokal);
  if (!lokalBoleh && !LINGKUNGAN_AWAN.includes(/** @type {any} */ (a.lingkungan))) {
    throw new Error(`--lingkungan must be one of ${LINGKUNGAN_AWAN.join(", ")}`);
  }
  await fn(a);
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    () => process.exit(0),
    (err) => {
      console.error(`rilis: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
