#!/usr/bin/env node
// Runs the opening load (tools/muat-saldo-awal.mjs) from the manual job .github/workflows/muat-saldo-awal.yml: the
// owner's private Excel files come from the private bucket <project id>-saldo-awal and the full report goes back there.
//
// The repository and its job logs are PUBLIC and the files hold item names, cost prices and customers' debts. So this
// tool prints FIXED SENTENCES ONLY: never a line of the report, a file's content, or an error message of the load tool
// or of reading a file (only the error's class name). The load tool runs with its output captured, never inherited.
//
//   node tools/muat-dari-wadah.mjs --lingkungan latihan|produksi --jenis stok|stok-nol|piutang_awal|modal_awal --toko CV|TOKO2
//        [--muat]                         load for real (without it: a dry run, nothing is written to the database)
//        [--tanggal <YYYY-MM-DD>] [--nomor-batch <text>]
//        [--tanggal-hitung <YYYY-MM-DD>] [--opname <uuid>] [--stok-tambahan]      stok only
//
// In the bucket: masuk/<TOKO>/ holds the files under the fixed names of NAMA_BERKAS (any other name is ignored and
// counted); the report is keluar/<TOKO>/<UTC time>-<jenis>-<coba|muat>.txt.
//
// Exit code: the load tool's (0: nothing wrong); 1: refused before it ran; 2: the report could not be uploaded.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { tanggalSah } from "./lib/angka.mjs";
import { AKAR, adalahSkripUtama } from "./lib/koneksi.mjs";
import { tolakBukanJobManual } from "./lib/kosongkan.mjs";
import { LINGKUNGAN_AWAN, idProyek } from "./lib/rilis.mjs";
import { GalatWadah, bukaWadah } from "./lib/wadah.mjs";

export const NAMA_BERKAS = ["hitung.xlsx", "templat-barang.xlsx", "templat-pelanggan.xlsx", "laporan-penjualan.xlsx",
  "laporan-stok-aktual.xlsx", "lanjut-tanpa.txt", "muat-juga.txt"];
const JENIS = ["stok", "stok-nol", "piutang_awal", "modal_awal"];
const TOKO = ["CV", "TOKO2"];

const OPSI = {
  lingkungan: { type: "string" },
  jenis: { type: "string" },
  toko: { type: "string" },
  muat: { type: "boolean", default: false },
  "tanggal-hitung": { type: "string" },
  opname: { type: "string" },
  "stok-tambahan": { type: "boolean", default: false },
  "nomor-batch": { type: "string" },
  tanggal: { type: "string" },
};

/** The options, checked; the thrown texts are fixed and never repeat what was typed. */
class GalatPilihan extends Error {}
function bacaPilihan(argv) {
  let a;
  try {
    a = parseArgs({ args: argv, options: OPSI, strict: true }).values;
  } catch {
    throw new GalatPilihan("the options are not valid (see the top of tools/muat-dari-wadah.mjs)");
  }
  for (const k of ["tanggal-hitung", "opname", "nomor-batch", "tanggal"]) if (a[k] !== undefined) a[k] = a[k].trim();
  if (!LINGKUNGAN_AWAN.includes(a.lingkungan)) throw new GalatPilihan(`--lingkungan must be one of ${LINGKUNGAN_AWAN.join(", ")}`);
  if (!JENIS.includes(a.jenis)) throw new GalatPilihan(`--jenis must be one of ${JENIS.join(", ")}`);
  if (!TOKO.includes(a.toko)) throw new GalatPilihan(`--toko must be one of ${TOKO.join(", ")}`);
  for (const k of ["tanggal", "tanggal-hitung"]) {
    if (a[k] !== undefined && !tanggalSah(a[k])) throw new GalatPilihan(`--${k} must be a date written YYYY-MM-DD`);
  }
  if (a.opname !== undefined && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(a.opname)) throw new GalatPilihan("--opname must be the count's id (a uuid)");
  if (a["nomor-batch"] !== undefined && !/^.{1,40}$/.test(a["nomor-batch"])) throw new GalatPilihan("--nomor-batch must be 1 to 40 characters");
  // the load tool would pass over some of these in silence
  if (a.jenis !== "stok" && (a.opname !== undefined || a["tanggal-hitung"] !== undefined || a["stok-tambahan"])) {
    throw new GalatPilihan("--opname, --tanggal-hitung and --stok-tambahan go with --jenis stok only");
  }
  return a;
}

/**
 * The arguments of tools/muat-saldo-awal.mjs for this request and the files that are there.
 * @param {ReturnType<typeof bacaPilihan>} a
 * @param {Set<string>} ada which of NAMA_BERKAS were found
 * @param {(nama: string) => string} letak where a file (or the report) lies on this machine
 * @returns {{ args: string[], kurang: string[] }} kurang: the needed files that are missing (then args is not to be used)
 */
export function susunArgumen(a, ada, letak) {
  const kurang = [];
  const args = [a.jenis === "stok-nol" ? "stok" : a.jenis, "--toko", a.toko];
  const wajib = (opsi, nama) => (ada.has(nama) ? args.push(opsi, letak(nama)) : kurang.push(nama));
  const bilaAda = (opsi, nama) => ada.has(nama) && args.push(opsi, letak(nama));
  if (a.jenis === "stok-nol") args.push("--stok-nol");
  if (a.jenis === "stok") {
    if (a.opname) args.push("--dari-opname", a.opname);
    else wajib("--hitung", "hitung.xlsx");
    wajib("--barang", "templat-barang.xlsx");
    if (ada.has("laporan-penjualan.xlsx") && ada.has("laporan-stok-aktual.xlsx")) {
      args.push("--penjualan", letak("laporan-penjualan.xlsx"), "--stok-toqoo", letak("laporan-stok-aktual.xlsx"));
    }
    if (a["tanggal-hitung"]) args.push("--tanggal-hitung", a["tanggal-hitung"]);
    if (a["stok-tambahan"]) args.push("--stok-tambahan");
    bilaAda("--lanjut-tanpa", "lanjut-tanpa.txt");
  }
  if (a.jenis === "piutang_awal") {
    wajib("--pelanggan", "templat-pelanggan.xlsx");
    bilaAda("--muat-juga", "muat-juga.txt");
    bilaAda("--lanjut-tanpa", "lanjut-tanpa.txt");
  }
  if (a["nomor-batch"]) args.push("--nomor-batch", a["nomor-batch"]);
  if (a.tanggal) args.push("--tanggal", a.tanggal);
  args.push("--cloud", "--lingkungan", a.lingkungan, "--laporan", letak("laporan.txt"));
  if (a.muat) args.push("--muat");
  return { args, kurang };
}

/** Runs the load tool with its output captured. A tool that was killed or could not start counts as 1. */
function jalankanMuat(args, env) {
  return new Promise((selesai) => {
    const anak = spawn(process.execPath, [path.join(AKAR, "tools", "muat-saldo-awal.mjs"), ...args], { cwd: AKAR, env, stdio: ["ignore", "pipe", "pipe"] });
    const keluar = [];
    const galat = [];
    anak.stdout.on("data", (d) => keluar.push(d));
    anak.stderr.on("data", (d) => galat.push(d));
    const jawab = (kode) => selesai({ kode, keluar: Buffer.concat(keluar).toString("utf8"), galat: Buffer.concat(galat).toString("utf8") });
    anak.on("error", (err) => {
      galat.push(Buffer.from(String(err)));
      jawab(1);
    });
    anak.on("close", (kode) => jawab(kode ?? 1));
  });
}

/** What may be said in public about an error: the fixed text of our own classes, else only the class name. */
const sebab = (err) => (err instanceof GalatWadah || err instanceof GalatPilihan ? err.message : (err?.constructor?.name ?? "unknown error"));

/** 20261231-081500Z */
const capWaktu = (d) => `${d.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}Z`;

/**
 * @param {string[]} argv
 * @param {{ env?: NodeJS.ProcessEnv, ambil?: typeof fetch, token?: () => Promise<string>, cetak?: (t: string) => void,
 *   jalankan?: typeof jalankanMuat, waktu?: () => Date }} [o] replaced only by the tests
 * @returns {Promise<number>} the exit code
 */
export async function utama(argv, o = {}) {
  const env = o.env ?? process.env;
  const cetak = o.cetak ?? ((t) => console.log(t));
  let dir;
  try {
    const a = bacaPilihan(argv);
    cetak(`Opening load: environment ${a.lingkungan}, jenis ${a.jenis}, toko ${a.toko}, ${a.muat ? "REAL RUN (--muat)" : "dry run (nothing is written to the database)"}`);
    if (a.lingkungan === "produksi" && tolakBukanJobManual(env)) {
      throw new GalatPilihan("production is loaded only from the manual job (Run workflow, a first attempt), dry run included");
    }
    const namaWadah = `${idProyek(a.lingkungan)}-saldo-awal`;
    const wadah = bukaWadah(namaWadah, { ambil: o.ambil, token: o.token });

    const awalan = `masuk/${a.toko}/`;
    const isi = (await wadah.daftar(awalan)).map((n) => n.slice(awalan.length)).filter((n) => n !== ""); // "" is the console's folder marker
    const ada = new Set(NAMA_BERKAS.filter((n) => isi.includes(n)));
    cetak(`Files found in ${awalan}: ${[...ada].join(", ") || "none"}; other names ignored: ${isi.length - ada.size}`);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "saldo-awal-")); // mkdtemp makes it private to this user (0700)
    const letak = (n) => path.join(dir, n);
    const { args, kurang } = susunArgumen(a, ada, letak);
    if (kurang.length > 0) {
      cetak(`Refused: needed file missing in ${awalan}: ${kurang.join(", ")}. Nothing was run.`);
      return 1;
    }
    if (a.jenis === "stok" && a.opname && ada.has("hitung.xlsx")) cetak("hitung.xlsx is not used: the count comes from --opname");
    if (a.jenis === "stok" && ada.has("laporan-penjualan.xlsx") !== ada.has("laporan-stok-aktual.xlsx")) {
      cetak("Only one of laporan-penjualan.xlsx and laporan-stok-aktual.xlsx is there: neither is used, so sales after the count are NOT taken out");
    }
    for (const n of ada) {
      try {
        fs.writeFileSync(letak(n), await wadah.unduh(awalan + n), { mode: 0o600 });
      } catch (err) {
        cetak(`Refused: ${n} could not be fetched: ${sebab(err)}. Nothing was run.`);
        return 1;
      }
    }

    const h = await (o.jalankan ?? jalankanMuat)(args, env);
    cetak(`Result: ${h.kode === 0 ? "OK" : "MASALAH or refused"}`);
    const laporan = fs.existsSync(letak("laporan.txt")) ? fs.readFileSync(letak("laporan.txt"), "utf8") : "(none: the tool stopped before writing it)\n";
    const objek = `keluar/${a.toko}/${capWaktu((o.waktu ?? (() => new Date()))())}-${a.jenis}-${a.muat ? "muat" : "coba"}.txt`;
    const teks = `=== muat-saldo-awal: exit code ${h.kode} ===\n\n=== report ===\n${laporan}\n=== output ===\n${h.keluar}\n=== error output ===\n${h.galat || "(none)\n"}`;
    try {
      await wadah.unggah(objek, teks);
    } catch (err) {
      cetak(`The report could NOT be uploaded: ${sebab(err)}`);
      if (a.muat && h.kode === 0) cetak("The load itself was done: do not run it again");
      return 2;
    }
    cetak(`Report: ${objek} in the bucket ${namaWadah}`);
    return h.kode;
  } catch (err) {
    cetak(`Refused or stopped: ${sebab(err)}`);
    return 1;
  } finally {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (adalahSkripUtama(import.meta.url)) {
  // a stray error must not print its message or stack either
  const berhenti = (err) => {
    console.error(`muat-dari-wadah: ${sebab(err)}`);
    process.exit(1);
  };
  process.on("uncaughtException", berhenti);
  utama(process.argv.slice(2)).then((kode) => process.exit(kode), berhenti);
}
