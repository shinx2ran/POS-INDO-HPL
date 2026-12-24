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
//        [--tanggal-hitung <YYYY-MM-DD>] [--opname <uuid>] [--stok-tambahan [--tambah-barang-sama]]      stok only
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
// Exit code [rev 3.56]: 0: nothing wrong; 1: refused before the load tool ran, or by it in its own words: nothing was loaded
// (a dry run also ends with 1 when something fails); 2: the report could not be uploaded, or it is not known whether it was (the
// lines above say which, and whether the load was done); 3: a real run (--muat) that was done but had no row to load, so NOTHING
// was loaded; 4: it is NOT KNOWN whether the load was done: the connection was lost while saving, or the load tool of a real run
// ended without its own closing line (killed, crashed), or this tool failed while it ran; 5: the load was done, but the load tool
// could not write its report, or this tool failed after it.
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
  AWALAN_BARIS_DILEWATI, AWALAN_BARIS_GANDA, AWALAN_BARIS_TIDAK_DIMUAT, AWALAN_EKSPOR_BERAKHIR, AWALAN_JAM_ANGKA, AWALAN_JAM_DINI, AWALAN_KEMBAR_SEBELUM, AWALAN_LEMBAR_TERSEMBUNYI, AWALAN_LEMBAR_TIDAK_DIBACA, AWALAN_SUDAH_PUNYA_STOK, AWALAN_PENJUALAN_DIKURANGI, AWALAN_PENJUALAN_TIDAK_DIKURANGI, KELUAR_SUDAH_DIMUAT, KELUAR_TIDAK_DIKETAHUI, TANDA_DAFTAR_TIDAK_COCOK, TANDA_HABIS_TERJUAL, TANDA_TANPA_BARIS, TANDA_TIDAK_DIKETAHUI,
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
const TIDAK_ADA_DIMUAT = "NOTHING was loaded: no row to load and no batch was written.";
/** The exit code of a real run that had no row to load. */
const KELUAR_KOSONG = 3;
/** [rev 3.56] The load tool's own last line once a load is in the books (stands also in a report that was written). */
const TANDA_SELESAI = "SELESAI";
/** [rev 3.56] The load tool's own lines for a run that loaded nothing: in its report, and in its error output. */
const TANDA_DITOLAK = ["Tidak ada panggilan ke database untuk memuat.", "DIHENTIKAN: ", "DITOLAK database: "];
const TANDA_GALAT_ALAT = "muat-saldo-awal: ";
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
  "tambah-barang-sama": { type: "boolean", default: false },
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
  if (a["tambah-barang-sama"] && !a["stok-tambahan"]) throw new GalatPilihan("--tambah-barang-sama goes with --stok-tambahan only");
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
    if (a["tambah-barang-sama"]) args.push("--tambah-barang-sama");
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

/** Runs the load tool with its output captured. A tool that was killed or could not start counts as 1; `mulai` false: it never started. */
function jalankanMuat(args, env) {
  return new Promise((selesai) => {
    const anak = spawn(process.execPath, [path.join(AKAR, "tools", "muat-saldo-awal.mjs"), ...args], { cwd: AKAR, env, stdio: ["ignore", "pipe", "pipe"] });
    const keluar = [];
    const galat = [];
    anak.stdout.on("data", (d) => keluar.push(d));
    anak.stderr.on("data", (d) => galat.push(d));
    const jawab = (kode) => selesai({ kode, mulai: anak.pid !== undefined, keluar: Buffer.concat(keluar).toString("utf8"), galat: Buffer.concat(galat).toString("utf8") });
    anak.on("error", (err) => {
      galat.push(Buffer.from(String(err)));
      jawab(1);
    });
    anak.on("close", (kode) => jawab(kode ?? 1));
  });
}

/** [rev 3.56] The last line of a text: the load tool's own closing line, whatever stands above it. */
const barisAkhir = (t) => t.trimEnd().split("\n").at(-1) ?? "";
/** [rev 3.56] The load tool ended with the line that it had no row to load. */
const berakhirKosong = (h, laporan) => h.kode === 0 && [h.keluar, laporan].some((t) => barisAkhir(t) === TANDA_KOSONG);

/**
 * [rev 3.56] The outcome of a REAL run of the load tool, as this tool's exit code: 0, KELUAR_KOSONG, 1, 4 or 5. "Nothing was loaded"
 * and "loaded" are believed only in the load tool's own words: one that was killed or crashed may have saved the load just before.
 * @param {{ kode: number, keluar: string, galat: string, mulai?: boolean }} h
 * @param {string} [laporan] the report file, when it could be read
 */
function hasilMuat(h, laporan = "") {
  if (h.mulai === false) return 1;
  if (h.kode === KELUAR_TIDAK_DIKETAHUI || h.kode === KELUAR_SUDAH_DIMUAT) return h.kode;
  // the closing line decides first: nothing printed before it can turn a load that was done into "nothing was loaded"
  if ([h.keluar, laporan].some((t) => barisAkhir(t).startsWith(TANDA_SELESAI))) return h.kode === 0 ? 0 : KELUAR_SUDAH_DIMUAT;
  if (berakhirKosong(h, laporan)) return KELUAR_KOSONG;
  const baris = `${h.keluar}\n${laporan}`.split("\n");
  const ditolak = baris.some((t) => TANDA_DITOLAK.some((x) => t.startsWith(x))) || h.galat.split("\n").some((t) => t.startsWith(TANDA_GALAT_ALAT));
  return h.kode === 1 && ditolak ? 1 : KELUAR_TIDAK_DIKETAHUI;
}

/** The lines of exit code 4; `sebabnya`: why it is not known. */
function cetakTidakDiketahui(cetak, sebabnya) {
  cetak("Result: NOT KNOWN");
  cetak(sebabnya);
  cetak("Do not load again, do not change the files, do not empty anything. Run the readiness check (Actions -> Periksa siap jual) and report to the builder.");
}
const TERPUTUS = "The load tool stopped before it could say whether the load was done.";

/**
 * [rev 3.56] The last lines and the exit code when this tool itself fails: "refused" only while nothing can have been loaded.
 * @param {number | undefined} hasil what is known of a real load (hasilMuat; 4 while it runs); undefined: no real load was started
 * @param {unknown} err
 * @param {(t: string) => void} cetak
 */
function akhirGalat(hasil, err, cetak) {
  if (hasil === undefined || hasil === 1) {
    cetak(`Refused or stopped: ${sebab(err)}`);
    return 1;
  }
  if (hasil === KELUAR_TIDAK_DIKETAHUI) {
    cetak(`Stopped halfway: ${sebab(err)}`);
    cetakTidakDiketahui(cetak, TERPUTUS);
    return hasil;
  }
  cetak(`Stopped after the load: ${sebab(err)}`);
  cetak(hasil === KELUAR_KOSONG ? TIDAK_ADA_DIMUAT : SUDAH_DIMUAT);
  return hasil === KELUAR_KOSONG ? hasil : KELUAR_SUDAH_DIMUAT;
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
 *   jeda?: (ms: number) => Promise<unknown>, jalankan?: typeof jalankanMuat, waktu?: () => Date, keadaan?: { hasil?: number } }} [o] replaced only by the tests, except
 *   `keadaan`: its `hasil` always holds what is known of a real load (see akhirGalat)
 * @returns {Promise<number>} the exit code
 */
export async function utama(argv, o = {}) {
  const env = o.env ?? process.env;
  const cetak = o.cetak ?? ((t) => console.log(t));
  const waktu = o.waktu ?? (() => new Date());
  const keadaan = o.keadaan ?? {};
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
        // [rev 3.56] an answer that was lost does not say that the report is not there; the object's name holds nothing that was typed
        cetak(err instanceof GalatWadah && err.mungkinTersimpan
          ? `It is NOT KNOWN whether the report was uploaded: ${sebab(err)}. Look for ${objek} in the bucket ${namaWadah}.`
          : `The report could NOT be uploaded: ${sebab(err)}`);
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
      cetak(`Toqoo reports (laporan-penjualan.xlsx, laporan-stok-aktual.xlsx): ${ada.has("laporan-penjualan.xlsx") ? "both given to the load tool" : "none read; sales after the count are NOT taken out"}`);
    }

    if (a.muat) keadaan.hasil = KELUAR_TIDAK_DIKETAHUI; // from here on the load may be in the books
    const h = await (o.jalankan ?? jalankanMuat)(args, env);
    if (a.muat) keadaan.hasil = hasilMuat(h);
    const adaLaporan = fs.existsSync(letak("laporan.txt"));
    const laporan = adaLaporan ? fs.readFileSync(letak("laporan.txt"), "utf8") : "(none: the tool did not write it; see the output below)\n";
    // [rev 3.56] the load tool prints the same text before it writes the file, which may have been cut off: its output comes first
    const baris = `${h.keluar}\n${laporan}`.split("\n");
    if (a.muat && adaLaporan) keadaan.hasil = hasilMuat(h, laporan);
    /** The outcome: of a real run what the load tool said itself, of a dry run its exit code. */
    const hasil = a.muat ? /** @type {number} */ (keadaan.hasil) : h.kode;
    /** [rev 3.56] The number in the load tool's own line `<awalan><n>`; null when that line is not there. */
    const angka = (awalan) => baris.find((t) => t.startsWith(awalan) && /^\d+$/.test(t.slice(awalan.length)))?.slice(awalan.length) ?? null;
    /** The advice behind a count of what the owner must look at himself: only when there is any. */
    const saran = (n) => (Number(n) > 0 ? ". Read the report." : "");
    // [rev 3.56] never the sheets' names, which stand on the line above it in the report
    const lembarLain = angka(AWALAN_LEMBAR_TIDAK_DIBACA);
    if (lembarLain !== null) cetak(`Visible sheets of hitung.xlsx that were NOT read: ${lembarLain}${saran(lembarLain)}`);
    // [rev 3.56] what the load tool says about the count file itself: numbers only, the names and codes stand near these lines
    const tersembunyi = angka(AWALAN_LEMBAR_TERSEMBUNYI);
    if (tersembunyi !== null) cetak(`Hidden sheets of hitung.xlsx that were NOT read: ${tersembunyi}${saran(tersembunyi)}`);
    const barisGanda = angka(AWALAN_BARIS_GANDA);
    if (barisGanda !== null) cetak(`Count rows that are in the file twice (same item, quantity and time): ${barisGanda}${saran(barisGanda)}`);
    const jamAngka = angka(AWALAN_JAM_ANGKA);
    if (jamAngka !== null) cetak(`Count rows whose time is a bare number below 1 (0.45 = 10:48 as read; 00:45 if it was typed with a dot): ${jamAngka}${saran(jamAngka)}`);
    const jamDini = angka(AWALAN_JAM_DINI);
    if (jamDini !== null) cetak(`Count rows with a time before 06:00: ${jamDini}${saran(jamDini)}`);
    const sudahPunya = angka(AWALAN_SUDAH_PUNYA_STOK);
    if (sudahPunya !== null) cetak(`Items of this file that already have opening stock: ${sudahPunya}${saran(sudahPunya)}`);
    // [rev 3.56] only the tool's whole own line: the same sentence also ends its stop for items already loaded
    if (baris.includes(TANDA_HABIS_TERJUAL)) cetak("Reminder: a late sheet is being loaded; items the first load sold out are not checked: see the report");
    const dilewati = daftar ? angka(AWALAN_BARIS_DILEWATI) : null;
    if (dilewati !== null) cetak(`Rows left out on request (${daftar}): ${dilewati}`);
    // [rev 3.56] two reports that were read do not say that a sale was taken out
    const dikurangi = angka(AWALAN_PENJUALAN_DIKURANGI);
    if (dikurangi !== null) cetak(`Sales rows taken out of the count: ${dikurangi}`);
    const tidakDikurangi = angka(AWALAN_PENJUALAN_TIDAK_DIKURANGI);
    if (tidakDikurangi !== null) cetak(`Sales rows NOT taken out: ${tidakDikurangi}${saran(tidakDikurangi)}`);
    // [rev 3.56] nor the item codes of the twins, which stand above this one
    const kembarSebelum = angka(AWALAN_KEMBAR_SEBELUM);
    if (kembarSebelum !== null) cetak(`Sales rows of a twin item typed before its old stock was counted (not taken out): ${kembarSebelum}${saran(kembarSebelum)}`);
    const eksporBerakhir = angka(AWALAN_EKSPOR_BERAKHIR);
    if (eksporBerakhir !== null) cetak(`Sales export ends before the last count time (1 = yes, 0 = no): ${eksporBerakhir}${saran(eksporBerakhir)}`);
    if (hasil === KELUAR_TIDAK_DIKETAHUI) {
      cetakTidakDiketahui(cetak, h.kode === KELUAR_TIDAK_DIKETAHUI ? TANDA_TIDAK_DIKETAHUI : TERPUTUS);
    } else if (hasil === KELUAR_SUDAH_DIMUAT) {
      cetak("Result: loaded, but the load tool could not write its report");
      cetak(SUDAH_DIMUAT);
    } else {
      cetak(`Result: ${hasil === 0 || hasil === KELUAR_KOSONG ? "OK" : "MASALAH or refused"}`);
    }
    if (baris.includes(TANDA_DAFTAR_TIDAK_COCOK)) cetak(TANDA_DAFTAR_TIDAK_COCOK);
    // [rev 3.56] exit code 0 alone does not say that something was loaded
    if (hasil !== KELUAR_SUDAH_DIMUAT && berakhirKosong(h, laporan)) cetak(`${TIDAK_ADA_DIMUAT} Read the report.`);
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
      if (hasil === KELUAR_TIDAK_DIKETAHUI) return hasil;
      if (a.muat && hasil === 0) cetak(SUDAH_DIMUAT);
      return 2;
    }
    return hasil;
  } catch (err) {
    return akhirGalat(keadaan.hasil, err, cetak);
  } finally {
    try {
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // [rev 3.56] copies that stay behind on this machine never change what is said about the load
    }
  }
}

if (adalahSkripUtama(import.meta.url)) {
  // a stray error must not print its message or stack either, nor [rev 3.56] end as "nothing was loaded" once a load was started
  const keadaan = {};
  const berhenti = (err) => process.exit(akhirGalat(keadaan.hasil, err, (t) => console.error(t)));
  process.on("uncaughtException", berhenti);
  utama(process.argv.slice(2), { keadaan }).then((kode) => process.exit(kode), berhenti);
}
