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
// counted, but a second copy of a file this run uses, such as "hitung (1).xlsx", stops it); the report is
// keluar/<TOKO>/<UTC time>-<jenis>-<coba|muat>.txt and starts with the files used and the names ignored.
//
// [rev 3.56] The two Toqoo reports go together: only one of them stops the run. The rows to go on WITHOUT are in
// lanjut-tanpa-stok.txt (stok, rows of hitung.xlsx) or lanjut-tanpa-piutang.txt (piutang_awal, rows of
// templat-pelanggan.xlsx): every line <lembar>!<baris>, and uploaded after the file it belongs to.
//
// Exit code: the load tool's (0: nothing wrong); 1: refused before it ran; 2: the report could not be uploaded;
// 3: a real run (--muat) that was done but had no row to load, so NOTHING was loaded.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { tanggalSah } from "./lib/angka.mjs";
import { AKAR, adalahSkripUtama } from "./lib/koneksi.mjs";
import { tolakBukanJobManual } from "./lib/kosongkan.mjs";
import { LINGKUNGAN_AWAN, idProyek } from "./lib/rilis.mjs";
import { TANDA_TANPA_BARIS } from "./lib/saldo-awal.mjs";
import { GalatWadah, bukaWadah } from "./lib/wadah.mjs";

export const NAMA_BERKAS = ["hitung.xlsx", "templat-barang.xlsx", "templat-pelanggan.xlsx", "laporan-penjualan.xlsx",
  "laporan-stok-aktual.xlsx", "lanjut-tanpa-stok.txt", "lanjut-tanpa-piutang.txt", "muat-juga.txt"];
/** [rev 3.56] One list for both jenis let a list made for the count drop debts: this name is refused. */
const DAFTAR_LAMA = "lanjut-tanpa.txt";
/** The list of rows to leave out and the data file its rows are in, per jenis. */
const DAFTAR = {
  stok: { nama: "lanjut-tanpa-stok.txt", data: "hitung.xlsx" },
  piutang_awal: { nama: "lanjut-tanpa-piutang.txt", data: "templat-pelanggan.xlsx" },
};
/** The load tool's own line when it had no row to load and so made no call; its exit code is then 0 as well. */
const TANDA_KOSONG = TANDA_TANPA_BARIS;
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
    bilaAda("--muat-juga", "muat-juga.txt");
    bilaAda("--lanjut-tanpa", DAFTAR.piutang_awal.nama);
  }
  if (a["nomor-batch"]) args.push("--nomor-batch", a["nomor-batch"]);
  if (a.tanggal) args.push("--tanggal", a.tanggal);
  args.push("--cloud", "--lingkungan", a.lingkungan, "--laporan", letak("laporan.txt"));
  if (a.muat) args.push("--muat");
  return { args, kurang };
}

/**
 * The fixed name a file name is a copy of ("hitung (1).xlsx", "hitung - Copy.xlsx", "Hitung.xlsx"), in small letters:
 * the name without the endings that browsers, phones and Windows add to a second copy.
 */
function namaTanpaSalinan(nama) {
  const titik = nama.lastIndexOf(".");
  if (titik < 0) return nama.toLowerCase();
  let dasar = nama.slice(0, titik).toLowerCase();
  for (let lama = ""; lama !== dasar; ) {
    lama = dasar;
    dasar = dasar.replace(/(?:\s*\(\d+\)|[-\s]\d+|\s-\s(?:copy|salin|salinan)|\scopy)$/, "");
  }
  return dasar + nama.slice(titik).toLowerCase();
}

/**
 * [rev 3.56] What in the folder makes this run a wrong load, as the fixed sentences to print; empty: go on.
 * @param {ReturnType<typeof bacaPilihan>} a
 * @param {Map<string, { diunggah: Date }>} isi the names in the folder
 */
function periksaFolder(a, isi) {
  const tolak = [];
  const jalur = susunArgumen(a, new Set(NAMA_BERKAS), (n) => n).args;
  const dipakai = NAMA_BERKAS.filter((n) => jalur.includes(n)); // every file this request would use if it were there
  const daftar = DAFTAR[a.jenis];
  if (daftar && [...isi.keys()].some((n) => namaTanpaSalinan(n) === DAFTAR_LAMA)) {
    tolak.push(`Refused: ${DAFTAR_LAMA} is no longer used. Name it ${DAFTAR.stok.nama} or ${DAFTAR.piutang_awal.nama}. Nothing was run.`);
  }
  if (a.jenis === "stok" && isi.has("laporan-penjualan.xlsx") !== isi.has("laporan-stok-aktual.xlsx")) {
    tolak.push("Refused: only one of laporan-penjualan.xlsx and laporan-stok-aktual.xlsx is there. Upload both, or remove the one. Nothing was run.");
  }
  // never the other name itself: it is the owner's own text and this log is public
  for (const n of dipakai) {
    if ([...isi.keys()].some((x) => x !== n && namaTanpaSalinan(x) === n)) {
      tolak.push(`Refused: a second copy of ${n} is in the folder (a name like ${n.replace(".", " (1).")}). Keep only the right file, named exactly ${n}. Nothing was run.`);
    }
  }
  const waktuDaftar = daftar && isi.get(daftar.nama)?.diunggah.getTime();
  if (waktuDaftar !== undefined) {
    // written so that an upload time that cannot be read refuses too
    if (a.opname) {
      // the load tool takes no list with a count made with links (its rows are the approved count's own), whatever the list's age
      tolak.push(`Refused: ${daftar.nama} cannot be used with an opname id: the approved count has no rows to leave out. Remove it. Nothing was run.`);
    } else if (isi.has(daftar.data) && !(waktuDaftar > isi.get(daftar.data).diunggah.getTime())) {
      tolak.push(`Refused: ${daftar.nama} is older than ${daftar.data}. Remove it, or upload it again if its rows are still right. Nothing was run.`);
    }
  }
  return tolak;
}

/**
 * [rev 3.56] The rows of a lanjut-tanpa list, read like bacaDaftarBaris of tools/lib/saldo-awal.mjs but only in the form
 * <lembar>!<baris>: a bare row number would mean that row in every sheet.
 * @param {string} teks
 * @returns {{ jumlah: number, salah: number }} different rows, and lines in another form
 */
function bacaDaftarLewat(teks) {
  const baris = new Set();
  let salah = 0;
  for (const mentah of teks.split(/\r?\n/)) {
    const t = mentah.trim();
    if (t === "" || t.startsWith("#")) continue;
    const m = /^(.+)!(\d+)$/.exec(t);
    if (!m || m[1].trim() === "" || Number(m[2]) < 1) salah++;
    else baris.add(`${m[1].replace(/\s+/g, " ").trim().toLowerCase()}!${Number(m[2])}`);
  }
  return { jumlah: baris.size, salah };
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
    isi.delete(""); // the console's folder marker
    const ada = new Set(NAMA_BERKAS.filter((n) => isi.has(n)));
    cetak(`Files found in ${awalan}: ${[...ada].join(", ") || "none"}; other names ignored: ${isi.size - ada.size}`);
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "saldo-awal-")); // mkdtemp makes it private to this user (0700)
    const letak = (n) => path.join(dir, n);
    const { args, kurang } = susunArgumen(a, ada, letak);
    const tolak = periksaFolder(a, isi);
    if (kurang.length > 0) tolak.unshift(`Refused: needed file missing in ${awalan}: ${kurang.join(", ")}. Nothing was run.`);
    if (tolak.length > 0) {
      for (const t of tolak) cetak(t);
      return 1;
    }
    if (a.jenis === "stok" && a.opname && ada.has("hitung.xlsx")) cetak("hitung.xlsx is not used: the count comes from --opname");
    // [rev 3.56] only what the load tool is given: another private file can neither stop this run nor reach this machine
    const dipakai = [...ada].filter((n) => args.includes(letak(n)));
    for (const n of dipakai) {
      try {
        fs.writeFileSync(letak(n), await wadah.unduh(awalan + n), { mode: 0o600 });
      } catch (err) {
        cetak(`Refused: ${n} could not be fetched: ${sebab(err)}. Nothing was run.`);
        return 1;
      }
    }

    const daftar = dipakai.find((n) => n === DAFTAR[a.jenis]?.nama);
    const teksDaftar = daftar ? fs.readFileSync(letak(daftar), "utf8") : "";
    if (daftar) {
      const { jumlah, salah } = bacaDaftarLewat(teksDaftar);
      if (salah > 0) {
        cetak(`Refused: lines in ${daftar} that are not written <lembar>!<baris> (sheet name, exclamation mark, row number): ${salah}. Nothing was run.`);
        return 1;
      }
      cetak(`Rows left out on request (${daftar}): ${jumlah}`);
    }

    const h = await (o.jalankan ?? jalankanMuat)(args, env);
    cetak(`Result: ${h.kode === 0 ? "OK" : "MASALAH or refused"}`);
    const laporan = fs.existsSync(letak("laporan.txt")) ? fs.readFileSync(letak("laporan.txt"), "utf8") : "(none: the tool stopped before writing it)\n";
    // [rev 3.56] exit code 0 alone does not say that something was loaded
    const kosong = h.kode === 0 && laporan.split("\n").includes(TANDA_KOSONG);
    if (kosong) cetak("NOTHING was loaded: no row to load and no batch was written. Read the report.");
    const objek = `keluar/${a.toko}/${capWaktu(waktu())}-${a.jenis}-${a.muat ? "muat" : "coba"}.txt`;
    const diabaikan = [...isi.keys()].filter((n) => !dipakai.includes(n));
    // names and row lists are private: only here, never through cetak
    const kepala = [
      `=== files used, from ${awalan} ===`,
      ...(dipakai.length ? dipakai.map((n) => `${n}: uploaded ${jamWib(isi.get(n).diunggah)}, ${isi.get(n).ukuran} bytes`) : ["(none)"]), "",
      `=== names in ${awalan} that were ignored ===`,
      ...(diabaikan.length ? diabaikan : ["(none)"]), "",
      ...(daftar ? [`=== rows left out on request (${daftar}), word for word ===`, teksDaftar.trimEnd(), ""] : []),
    ].join("\n");
    const teks = `${kepala}\n=== muat-saldo-awal: exit code ${h.kode} ===\n\n=== report ===\n${laporan}\n=== output ===\n${h.keluar}\n=== error output ===\n${h.galat || "(none)\n"}`;
    try {
      await wadah.unggah(objek, teks);
    } catch (err) {
      cetak(`The report could NOT be uploaded: ${sebab(err)}`);
      if (a.muat && h.kode === 0 && !kosong) cetak("The load itself was done: do not run it again");
      return 2;
    }
    cetak(`Report: ${objek} in the bucket ${namaWadah}`);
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
