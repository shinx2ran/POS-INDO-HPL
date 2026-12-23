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
// In the bucket: masuk/<TOKO>/ holds the files under the fixed names of NAMA_BERKAS; the report is
// keluar/<TOKO>/<UTC time>-<jenis>-<coba|muat>.txt and starts with the files used and the names not used.
//
// [rev 3.56] ANY other name directly in masuk/<TOKO>/ stops the run, whatever is loaded: it may be the newer copy of a file
// ("Copy of hitung.xlsx") or a report under Toqoo's own name ("Laporan Penjualan.xlsx"). The log gives their number, a
// report the names. What lies in a folder of its own (masuk/<TOKO>/lama/) is not read and does not stop the run.
// The two Toqoo reports go together: only one of them stops the run. The rows to go on WITHOUT are in lanjut-tanpa-stok.txt
// (stok, rows of hitung.xlsx) or lanjut-tanpa-piutang.txt (piutang_awal, rows of templat-pelanggan.xlsx): every line
// <lembar>!<baris>. These two and muat-juga.txt must be uploaded after the file they belong to.
//
// Exit code: 0: nothing wrong; 1: refused before the load tool ran, or by it: nothing was loaded; 2: the report could not be
// uploaded; 3: a real run (--muat) that was done but had no row to load, so NOTHING was loaded; 4: it is NOT KNOWN whether
// the load was done; 5: the load was done, but the load tool could not write its report.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { tanggalSah } from "./lib/angka.mjs";
import { AKAR, adalahSkripUtama } from "./lib/koneksi.mjs";
import { tolakBukanJobManual } from "./lib/kosongkan.mjs";
import { LINGKUNGAN_AWAN, idProyek } from "./lib/rilis.mjs";
import {
  AWALAN_BARIS_DILEWATI, AWALAN_BARIS_TIDAK_DIMUAT, KELUAR_SUDAH_DIMUAT, KELUAR_TIDAK_DIKETAHUI, TANDA_DAFTAR_TIDAK_COCOK, TANDA_TANPA_BARIS, TANDA_TIDAK_DIKETAHUI,
} from "./lib/saldo-awal.mjs";
import { GalatWadah, bukaWadah } from "./lib/wadah.mjs";

/** Every name the tool reads for some jenis; [rev 3.56] no other name may lie directly in the folder. */
export const NAMA_BERKAS = ["hitung.xlsx", "templat-barang.xlsx", "templat-pelanggan.xlsx", "laporan-penjualan.xlsx",
  "laporan-stok-aktual.xlsx", "lanjut-tanpa-stok.txt", "lanjut-tanpa-piutang.txt", "muat-juga.txt"];
/** [rev 3.56] One list for both jenis let a list made for the count drop debts: this name is refused. */
const DAFTAR_LAMA = "lanjut-tanpa.txt";
/** The list of rows to leave out and the data file its rows are in, per jenis. */
const DAFTAR = {
  stok: { nama: "lanjut-tanpa-stok.txt", data: "hitung.xlsx" },
  piutang_awal: { nama: "lanjut-tanpa-piutang.txt", data: "templat-pelanggan.xlsx" },
};
/** The list of debts confirmed as separate ones, and the data file its rows are in. */
const JUGA = { nama: "muat-juga.txt", data: "templat-pelanggan.xlsx" };
/** The load tool's own line when it had no row to load and so made no call; its exit code is then 0 as well. */
const TANDA_KOSONG = TANDA_TANPA_BARIS;
const SUDAH_DIMUAT = "The load itself was done: do not run it again.";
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
    // [rev 3.56] a lone report is never dropped here: periksaFolder refuses it, and so would the load tool
    bilaAda("--penjualan", "laporan-penjualan.xlsx");
    bilaAda("--stok-toqoo", "laporan-stok-aktual.xlsx");
    if (a["tanggal-hitung"]) args.push("--tanggal-hitung", a["tanggal-hitung"]);
    if (a["stok-tambahan"]) args.push("--stok-tambahan");
    bilaAda("--lanjut-tanpa", DAFTAR.stok.nama);
  }
  if (a.jenis === "piutang_awal") {
    wajib("--pelanggan", "templat-pelanggan.xlsx");
    bilaAda("--muat-juga", JUGA.nama);
    bilaAda("--lanjut-tanpa", DAFTAR.piutang_awal.nama);
  }
  if (a["nomor-batch"]) args.push("--nomor-batch", a["nomor-batch"]);
  if (a.tanggal) args.push("--tanggal", a.tanggal);
  args.push("--cloud", "--lingkungan", a.lingkungan, "--laporan", letak("laporan.txt"));
  if (a.muat) args.push("--muat");
  return { args, kurang };
}

/**
 * [rev 3.56] What in the folder makes this run a wrong load, as the fixed sentences to print; empty: go on.
 * @param {ReturnType<typeof bacaPilihan>} a
 * @param {Map<string, { diunggah: Date }>} isi the names in the folder
 * @param {string[]} takDikenal the names directly in the folder that are none of NAMA_BERKAS: only their number may be printed
 */
function periksaFolder(a, isi, takDikenal) {
  const tolak = [];
  const daftar = DAFTAR[a.jenis];
  // never "rename it": a renamed list gets a new time and would pass the age rule below
  if (takDikenal.includes(DAFTAR_LAMA)) {
    tolak.push(`Refused: ${DAFTAR_LAMA} is no longer used. Remove it. If rows must still be left out, write a NEW list for the current Excel file and name it ${DAFTAR.stok.nama} or ${DAFTAR.piutang_awal.nama}. Nothing was run.`);
  }
  const lain = takDikenal.filter((n) => n !== DAFTAR_LAMA).length;
  if (lain > 0) {
    tolak.push(`Refused: files in masuk/${a.toko}/ whose names this tool does not read: ${lain}. It reads only ${NAMA_BERKAS.join(", ")}, written exactly like this. Rename or remove the others; which ones they are is only in the private report. Nothing was run.`);
  }
  if (a.jenis === "stok" && isi.has("laporan-penjualan.xlsx") !== isi.has("laporan-stok-aktual.xlsx")) {
    tolak.push("Refused: only one of laporan-penjualan.xlsx and laporan-stok-aktual.xlsx is there. Upload both, or remove the one. Nothing was run.");
  }
  if (daftar && a.opname && isi.has(daftar.nama)) {
    // the load tool takes no list with a count made with links (its rows are the approved count's own), whatever the list's age
    tolak.push(`Refused: ${daftar.nama} cannot be used with an opname id: the approved count has no rows to leave out. Remove it. Nothing was run.`);
  }
  for (const { nama, data } of [...(daftar && !a.opname ? [daftar] : []), ...(a.jenis === "piutang_awal" ? [JUGA] : [])]) {
    // written so that an upload time that cannot be read refuses too
    if (isi.has(nama) && isi.has(data) && !(isi.get(nama).diunggah.getTime() > isi.get(data).diunggah.getTime())) {
      tolak.push(`Refused: ${nama} is older than ${data}. Remove it, or upload it again if its rows are still right. Nothing was run.`);
    }
  }
  return tolak;
}

/** The entries of a row list, split like bacaDaftarBaris of tools/lib/saldo-awal.mjs: no blank lines, no # comments. */
const isiDaftar = (teks) => teks.split(/\r?\n/).map((t) => t.trim()).filter((t) => t !== "" && !t.startsWith("#"));

/** [rev 3.56] An entry of a lanjut-tanpa list must be <lembar>!<baris>: a bare row number would mean that row in every sheet. */
function bukanLembarBaris(t) {
  const m = /^(.+)!(\d+)$/.exec(t);
  return !m || m[1].trim() === "" || Number(m[2]) < 1;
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

/** A name typed by someone, for the private report: in quotes, and a sign that is not plain ASCII as its code, so that a space at
 *  the end or a letter that only looks right can be seen. */
const kutip = (n) => JSON.stringify(n).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** 2026-12-31 15:15:00 WIB */
const jamWib = (d) => (Number.isNaN(d.getTime()) ? "(time unknown)" : `${new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(0, 19).replace("T", " ")} WIB`);

/** 20261231-081500Z */
const capWaktu = (d) => `${d.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}Z`;

/**
 * @param {string[]} argv
 * @param {{ env?: NodeJS.ProcessEnv, ambil?: typeof fetch, token?: () => Promise<string>, cetak?: (t: string) => void,
 *   jeda?: (ms: number) => Promise<unknown>, jalankan?: typeof jalankanMuat, waktu?: () => Date }} [o] replaced only by the tests
 * @returns {Promise<number>} the exit code
 */
export async function utama(argv, o = {}) {
  const env = o.env ?? process.env;
  const cetak = o.cetak ?? ((t) => console.log(t));
  const waktu = o.waktu ?? (() => new Date());
  let dir;
  try {
    const a = bacaPilihan(argv);
    cetak(`Opening load: environment ${a.lingkungan}, jenis ${a.jenis}, toko ${a.toko}, ${a.muat ? "REAL RUN (--muat)" : "dry run (nothing is written to the database)"}`);
    if (a.lingkungan === "produksi" && tolakBukanJobManual(env)) {
      throw new GalatPilihan("production is loaded only from the manual job (Run workflow, a first attempt), dry run included");
    }
    const namaWadah = `${idProyek(a.lingkungan)}-saldo-awal`;
    const wadah = bukaWadah(namaWadah, { ambil: o.ambil, token: o.token, jeda: o.jeda });

    const awalan = `masuk/${a.toko}/`;
    const isi = new Map((await wadah.daftar(awalan)).map((x) => /** @type {const} */ ([x.nama.slice(awalan.length), x])));
    for (const n of [...isi.keys()]) if (n === "" || n.endsWith("/")) isi.delete(n); // the console's folder markers
    const ada = new Set(NAMA_BERKAS.filter((n) => isi.has(n)));
    const dalam = [...isi.keys()].filter((n) => n.includes("/"));
    const takDikenal = [...isi.keys()].filter((n) => !n.includes("/") && !ada.has(n));
    cetak(`Files found in ${awalan}: ${[...ada].join(", ") || "none"}; in deeper folders (not read): ${dalam.length}`);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "saldo-awal-")); // mkdtemp makes it private to this user (0700)
    const letak = (n) => path.join(dir, n);
    const { args, kurang } = susunArgumen(a, ada, letak);
    /** Uploads the private report and says where it is, or why it is not there. */
    const unggahLaporan = async (teks) => {
      const objek = `keluar/${a.toko}/${capWaktu(waktu())}-${a.jenis}-${a.muat ? "muat" : "coba"}.txt`;
      try {
        await wadah.unggah(objek, teks);
      } catch (err) {
        cetak(`The report could NOT be uploaded: ${sebab(err)}`);
        return false;
      }
      cetak(`Report: ${objek} in the bucket ${namaWadah}`);
      return true;
    };
    const tolak = periksaFolder(a, isi, takDikenal);
    if (kurang.length > 0) tolak.unshift(`Refused: needed file missing in ${awalan}: ${kurang.join(", ")}. Nothing was run.`);
    if (tolak.length > 0) {
      for (const t of tolak) cetak(t);
      if (takDikenal.some((n) => n !== DAFTAR_LAMA)) {
        await unggahLaporan(`=== refused, nothing was run ===\n${tolak.join("\n")}\n\n=== names in ${awalan} that this tool does not read ===\n${takDikenal.map(kutip).join("\n")}\n`);
      }
      return 1;
    }
    if (a.jenis === "stok" && a.opname && ada.has("hitung.xlsx")) cetak("hitung.xlsx is not used: the count comes from --opname");
    // [rev 3.56] only what the load tool is given: another private file can neither stop this run nor reach this machine
    const dipakai = [...ada].filter((n) => args.includes(letak(n)));
    for (const n of dipakai) {
      try {
        fs.writeFileSync(letak(n), await wadah.unduh(awalan + n, isi.get(n).generasi), { mode: 0o600 });
      } catch (err) {
        // [rev 3.56] the listed version is gone: the ages checked above and the report would be those of another file
        if (err instanceof GalatWadah && err.status === 404) cetak(`Refused: a file changed while it was being read (${n}). Run again. Nothing was run.`);
        else cetak(`Refused: ${n} could not be fetched: ${sebab(err)}. Nothing was run.`);
        return 1;
      }
    }

    const daftar = dipakai.find((n) => n === DAFTAR[a.jenis]?.nama);
    const teksDaftar = daftar ? fs.readFileSync(letak(daftar), "utf8") : "";
    const salah = isiDaftar(teksDaftar).filter(bukanLembarBaris).length;
    if (salah > 0) {
      cetak(`Refused: lines in ${daftar} that are not written <lembar>!<baris> (sheet name, exclamation mark, row number): ${salah}. Nothing was run.`);
      return 1;
    }
    const juga = dipakai.find((n) => n === JUGA.nama);
    const teksJuga = juga ? fs.readFileSync(letak(juga), "utf8") : "";
    if (juga) cetak(`Debts confirmed as separate (lines in ${juga}): ${isiDaftar(teksJuga).length}`);
    if (a.jenis === "stok") {
      // [rev 3.56] periksaFolder has made sure that it is both or none
      cetak(`Toqoo reports (laporan-penjualan.xlsx, laporan-stok-aktual.xlsx): ${ada.has("laporan-penjualan.xlsx") ? "both read; sales after the count are taken out" : "none read; sales after the count are NOT taken out"}`);
    }

    const h = await (o.jalankan ?? jalankanMuat)(args, env);
    const adaLaporan = fs.existsSync(letak("laporan.txt"));
    const laporan = adaLaporan ? fs.readFileSync(letak("laporan.txt"), "utf8") : "(none: the tool did not write it; see the output below)\n";
    const baris = (adaLaporan ? laporan : h.keluar).split("\n"); // the load tool prints the same text as it writes
    /** [rev 3.56] The number in the load tool's own line `<awalan><n>`; null when that line is not there. */
    const angka = (awalan) => baris.find((t) => t.startsWith(awalan) && /^\d+$/.test(t.slice(awalan.length)))?.slice(awalan.length) ?? null;
    const dilewati = daftar ? angka(AWALAN_BARIS_DILEWATI) : null;
    if (dilewati !== null) cetak(`Rows left out on request (${daftar}): ${dilewati}`);
    if (h.kode === KELUAR_TIDAK_DIKETAHUI) {
      cetak("Result: NOT KNOWN");
      cetak(TANDA_TIDAK_DIKETAHUI);
      cetak("Do not load again, do not change the files, do not empty anything. Run the readiness check (Actions -> Periksa siap jual) and report to the builder.");
    } else if (h.kode === KELUAR_SUDAH_DIMUAT) {
      cetak("Result: loaded, but the load tool could not write its report");
      cetak(SUDAH_DIMUAT);
    } else {
      cetak(`Result: ${h.kode === 0 ? "OK" : "MASALAH or refused"}`);
    }
    if (baris.includes(TANDA_DAFTAR_TIDAK_COCOK)) cetak(TANDA_DAFTAR_TIDAK_COCOK);
    // [rev 3.56] exit code 0 alone does not say that something was loaded
    const kosong = h.kode === 0 && baris.includes(TANDA_KOSONG);
    if (kosong) cetak("NOTHING was loaded: no row to load and no batch was written. Read the report.");
    const tidakDimuat = angka(AWALAN_BARIS_TIDAK_DIMUAT);
    if (tidakDimuat !== null) cetak(`Rows not loaded in any store: ${tidakDimuat}. Read the report.`);
    const diabaikan = [...isi.keys()].filter((n) => !dipakai.includes(n));
    // names and row lists are private: only here, never through cetak
    const kepala = [
      `=== files used, from ${awalan} ===`,
      ...(dipakai.length ? dipakai.map((n) => `${n}: uploaded ${jamWib(isi.get(n).diunggah)}, ${isi.get(n).ukuran} bytes, generation ${isi.get(n).generasi}`) : ["(none)"]), "",
      `=== names in ${awalan} that were ignored ===`,
      ...(diabaikan.length ? diabaikan : ["(none)"]), "",
      ...(daftar ? [`=== rows left out on request (${daftar}), word for word ===`, teksDaftar.trimEnd(), ""] : []),
      ...(juga ? [`=== debts confirmed as separate (${juga}), word for word ===`, teksJuga.trimEnd(), ""] : []),
    ].join("\n");
    const teks = `${kepala}\n=== muat-saldo-awal: exit code ${h.kode} ===\n\n=== report ===\n${laporan}\n=== output ===\n${h.keluar}\n=== error output ===\n${h.galat || "(none)\n"}`;
    if (!(await unggahLaporan(teks))) {
      if (h.kode === KELUAR_TIDAK_DIKETAHUI) return h.kode;
      if (a.muat && h.kode === 0 && !kosong) cetak(SUDAH_DIMUAT);
      return 2;
    }
    return kosong && a.muat ? 3 : h.kode;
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
