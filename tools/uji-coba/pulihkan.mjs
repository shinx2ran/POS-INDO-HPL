#!/usr/bin/env node
// Restore drill (spec 12.3 #12 and the trial-tools table): restores the newest backup of the PRODUCTION database
// into a NEW instance, prints how many minutes it took and runs periksa_aturan('produksi') there. It refuses to restore
// into pos-instance, into any instance that already exists, or into the practice project. The copy is deleted by a
// second call with --hapus and its exact name, which accepts nothing but a drill name.
// The owner starts both from GitHub: .github/workflows/uji-pulih.yml.
//
//   node tools/uji-coba/pulihkan.mjs                      looks only: which backup, which name, which command
//   node tools/uji-coba/pulihkan.mjs --jalankan           does it (the drill instance costs money until deleted)
//        [--tujuan uji-pulih-<name>]  another name for the drill instance (default uji-pulih-<date>-<time WIB>)
//   node tools/uji-coba/pulihkan.mjs --hapus uji-pulih-<name>   deletes that drill instance, with its backups
//        [--pengguna <IAM db user>]   who logs in for periksa_aturan (default github-deploy, like the release)
//
// The release never opens the drill instance: tools/rilis.mjs always names pos-instance. The drill instance holds
// a full copy of the store's data, so delete it when the drill is done.
// Exit code 0 when the restore worked and periksa_aturan said ok (or when only looking), else 1.
import path from "node:path";
import { setTimeout as tidur } from "node:timers/promises";
import { parseArgs } from "node:util";
import { AKAR, adalahSkripUtama } from "../lib/koneksi.mjs";
import { INSTANCE, WILAYAH, idProyek, nama, waktuSekarang } from "../lib/rilis.mjs";
import { bacaInstance, gcloud, jalankan, json } from "../rilis.mjs";

const AWALAN = "uji-pulih-";

/** Why a restore into `tujuan` of `proyek` is refused, or null when the target is a drill name in production. */
export function tolakTujuan({ proyek, tujuan }) {
  if (tujuan === INSTANCE) return `${INSTANCE} is the live database: a restore would replace everything in it`;
  if (proyek !== idProyek("produksi")) return `the drill runs only in ${idProyek("produksi")}, not in ${proyek} (the practice copy keeps its free trial and has no backups)`;
  if (!/^uji-pulih-[a-z0-9]([a-z0-9-]{0,40}[a-z0-9])?$/.test(tujuan)) return `the drill instance's name must start with ${AWALAN} (small letters, digits, dashes), got ${JSON.stringify(tujuan)}`;
  return null;
}

const waktuBackup = (b) => Date.parse(b.backupInterval?.endTime ?? b.backupInterval?.startTime ?? "") || 0;

/** The newest successful backup of pos-instance from `gcloud sql backups list`, or null. */
export function backupTerbaru(daftar) {
  return daftar
    .filter((b) => b.state === "SUCCESSFUL" && String(b.instance).split("/").at(-1) === INSTANCE && /^projects\/[^/]+\/backups\/[^/]+$/.test(b.name))
    .sort((x, y) => waktuBackup(y) - waktuBackup(x))[0] ?? null;
}

/** 20261230-0315, in WIB. */
function capWaktu(t) {
  return new Date(t.getTime() + 7 * 3600_000).toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
}

/** The drill copies that exist now: each is a full, billed copy of the store's data. */
function salinan(proyek) {
  const daftar = json(gcloud(["sql", "instances", "list", `--project=${proyek}`, "--format=json(name)"], { tangkap: true }).keluar.trim() || "[]");
  return daftar.map((i) => i.name).filter((n) => n.startsWith(AWALAN));
}

async function tungguOperasi(proyek, op) {
  const maks = Number(process.env.POS_TUNGGU_MAKS_DETIK ?? 7200) * 1000;
  const jeda = Number(process.env.POS_TUNGGU_JEDA_DETIK ?? 15) * 1000;
  const awal = Date.now();
  for (;;) {
    const o = json(gcloud(["sql", "operations", "describe", op, `--project=${proyek}`, "--format=json(status,error)"], { tangkap: true }).keluar);
    if (o.error) throw new Error(`the restore failed: ${JSON.stringify(o.error)}`);
    if (o.status === "DONE") return;
    if (Date.now() - awal > maks) throw new Error(`the restore is still ${o.status} after ${maks / 60000} minutes`);
    await tidur(jeda);
  }
}

/** Deletes one drill instance; the copy's own protection and kept backups go first, or the data would stay behind. */
function hapus(proyek, tujuan) {
  const tolak = tolakTujuan({ proyek, tujuan });
  if (tolak) throw new Error(`refused: ${tolak}`);
  if (!bacaInstance(proyek, tujuan)) throw new Error(`${tujuan} does not exist in ${proyek}; nothing was deleted`);
  if (!bacaInstance(proyek)) throw new Error(`refused: the live database ${INSTANCE} is MISSING. ${tujuan} may be the last running copy of the data: do not delete it, call the agent at once`);
  // a copy that is only half restored may refuse this: the delete is tried all the same
  const lepas = gcloud(["sql", "instances", "patch", tujuan, `--project=${proyek}`, "--no-deletion-protection", "--no-retain-backups-on-delete", "--no-final-backup"], { boleh: true });
  if (lepas.status !== 0) console.log(`pulihkan: Google refused to loosen ${tujuan}; its own backups may stay behind: look in the Google console, Cloud SQL, Backups`);
  gcloud(["sql", "instances", "delete", tujuan, `--project=${proyek}`]);
  if (bacaInstance(proyek, tujuan)) throw new Error(`${tujuan} is still there: look in the Google console`);
  console.log(`pulihkan: DELETED ${tujuan}. ${INSTANCE} was not touched`);
  return 0;
}

async function utama(argv) {
  const { values: a } = parseArgs({
    args: argv,
    strict: true,
    options: {
      jalankan: { type: "boolean", default: false },
      lingkungan: { type: "string", default: "produksi" },
      tujuan: { type: "string" },
      pengguna: { type: "string" },
      hapus: { type: "string" },
    },
  });
  const proyek = idProyek(a.lingkungan);
  if (a.hapus !== undefined) {
    if (a.jalankan || a.tujuan) throw new Error("refused: --hapus goes alone");
    return hapus(proyek, a.hapus);
  }
  const tujuan = a.tujuan ?? `${AWALAN}${capWaktu(waktuSekarang())}`;
  const tolak = tolakTujuan({ proyek, tujuan });
  if (tolak) throw new Error(`refused: ${tolak}`);
  const lama = salinan(proyek);
  if (lama.length) {
    const pesan = `an earlier copy still exists: ${lama.join(", ")}. Delete it first: run "Uji pulih cadangan" with "hapus" and that name`;
    if (a.jalankan) throw new Error(`refused: ${pesan}`);
    console.log(`pulihkan: NOT OK: ${pesan}`);
  }

  const daftar = json(gcloud(["sql", "backups", "list", `--project=${proyek}`, `--filter=instance:${INSTANCE}`, "--format=json(name,instance,state,type,backupInterval)"], { tangkap: true }).keluar.trim() || "[]");
  const backup = backupTerbaru(daftar);
  if (!backup) throw new Error(`${INSTANCE} in ${proyek} has no successful backup yet`);
  console.log(`pulihkan: newest backup of ${INSTANCE}: ${backup.type ?? "?"}, taken ${backup.backupInterval?.endTime ?? backup.backupInterval?.startTime ?? "?"} (UTC)`);
  const umurJam = (waktuSekarang().getTime() - waktuBackup(backup)) / 3600_000;
  const tua = !(umurJam <= 48);
  if (tua) console.log(`pulihkan: NOT OK: that backup is ${Math.floor(umurJam / 24)} days old, so the daily backup keeps failing. Tell the agent today`);

  // --async: gcloud itself gives up waiting after 10 minutes, a restore may take longer
  const perintah = ["sql", "backups", "restore", backup.name, `--restore-instance=${tujuan}`, `--project=${proyek}`, "--async", "--format=json"];
  if (!a.jalankan) {
    console.log(`pulihkan: LOOKED ONLY, nothing was created. With --jalankan it would run:\n  gcloud ${perintah.join(" ")}`);
    return tua || lama.length ? 1 : 0;
  }

  const mulai = Date.now();
  let baik = !tua;
  try {
    const jawab = json(gcloud(perintah, { tangkap: true }).keluar);
    const op = (Array.isArray(jawab) ? jawab[0] : jawab)?.name;
    if (!op) throw new Error("gcloud did not name the restore operation; look in the Google console, Cloud SQL, Operations");
    await tungguOperasi(proyek, op);
    const ins = bacaInstance(proyek, tujuan);
    if (ins?.state !== "RUNNABLE") throw new Error(`the restore is done, but ${tujuan} is ${ins?.state ?? "missing"}`);
    console.log(`pulihkan: RESTORED into ${tujuan} in ${((Date.now() - mulai) / 60000).toFixed(1)} minutes`);
    if (ins.region !== WILAYAH) {
      baik = false;
      console.log(`pulihkan: NOT OK: ${tujuan} is in ${ins.region}, not ${WILAYAH}: delete it now`);
    }
    const periksa = jalankan(process.execPath, [
      path.join(AKAR, "tools", "periksa.mjs"), "--cloud", "--lingkungan", "produksi",
      "--instance", `${proyek}:${ins.region}:${tujuan}`, "--pengguna", a.pengguna ?? nama(proyek).dbDeploy,
    ], { boleh: true });
    if (periksa.status === 0) console.log("pulihkan: periksa_aturan('produksi') on the restored copy: ok");
    else {
      baik = false;
      console.log("pulihkan: periksa_aturan('produksi') is NOT ok or could not run (see above); the restore itself worked");
    }
  } finally {
    console.log(`pulihkan: the copy stays until you delete it (it costs money and holds a full copy of the data): run "Uji pulih cadangan" again with "hapus" and the name\n  ${tujuan}`);
  }
  return baik ? 0 : 1;
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`pulihkan: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
