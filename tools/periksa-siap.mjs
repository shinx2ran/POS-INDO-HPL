#!/usr/bin/env node
// Is the database ready to sell, store by store? (spec 11.2; the rehearsal 28 to 30 Dec and before the first selling day,
// 3 Jan 2027.) Reads only. The checks: tools/lib/siap.mjs. Run by .github/workflows/periksa-siap.yml, whose log is
// PUBLIC: only fixed sentences, counts and OK / BELUM are printed, a database error only as its code and a failed connection only as its error class.
//
//   node tools/periksa-siap.mjs --cloud --lingkungan latihan|produksi [--keluar-nol] [--instance ...] [--pengguna ...]
//   node tools/periksa-siap.mjs --lingkungan lokal [--url <pg url>] [--keluar-nol]
//
// The verdict, the last line: SIAP (real selling), SIAP UNTUK GLADI or SIAP UNTUK LATIHAN (not for real selling), or
// BELUM SIAP. [rev 3.56] The line before it is always the same note about signing in.
// Exit 1 when something is BELUM, unless --keluar-nol is given; a check that could not run always exits 1.
import { parseArgs } from "node:util";
import { adalahSkripUtama } from "./lib/koneksi.mjs";
import { bukaSesuaiLingkungan, periksaPilihan } from "./lib/lingkungan.mjs";
import { periksaSiap } from "./lib/siap.mjs";

const OPSI = {
  url: { type: "string" },
  cloud: { type: "boolean", default: false },
  lingkungan: { type: "string" },
  peran: { type: "string" },
  instance: { type: "string" },
  pengguna: { type: "string" },
  "keluar-nol": { type: "boolean", default: false },
};
/** [rev 3.56] Printed after every verdict: the check reads the database, and signing in is not in it. */
const CATATAN_MASUK = "Note: this check cannot see whether each person can really sign in: let each cashier sign in once before the first selling day";
const NAMA_MODE = { gladi: "rehearsal", latihan: "practice", asli: "real" };

/** The class of an error, for the public log: never its message, which can name a host, a user or a project. */
const kelasGalat = (err) => (/^[A-Za-z]{1,40}$/.exec(err?.constructor?.name ?? "") ?? ["unknown"])[0];

/**
 * [rev 3.56] Opens the connection. Its errors are the server's or the connector's own words, so none is passed on. The
 * refusal of a database of the wrong kind is said in a sentence without the instance and the user.
 */
async function bukaAman(a, buka) {
  const { lingkungan } = periksaPilihan(a); // a wrong option keeps its own text: it holds only what was typed
  try {
    return await buka(a);
  } catch (err) {
    if (err instanceof Error && /_jalankan_aksi_pada\b.*: refusing$/.test(err.message)) {
      throw new Error(lingkungan === "produksi" ? "this is a practice or local database, not production: refusing" : "this is not the practice database: refusing");
    }
    throw new Error(`the check could not connect to the database (${kelasGalat(err)}); nothing was checked`);
  }
}

/**
 * @param {string[]} argv
 * @param {(a: any) => Promise<any>} [buka] opens the connection; replaced in the tests only
 * @returns {Promise<number>} the exit code
 */
export async function utama(argv, buka = bukaSesuaiLingkungan) {
  const { values: a } = parseArgs({ args: argv, options: OPSI, strict: true });
  if (!a.lingkungan) throw new Error("--lingkungan is needed (lokal, latihan or produksi): it is never guessed");
  const { klien, tutup, lingkungan } = await bukaAman(a, buka);
  let hasil;
  try {
    hasil = await periksaSiap(klien, { lingkungan });
  } catch (err) {
    // the server's own message can quote data, so only its code is shown
    throw new Error(`the check could not run (database error ${/** @type {any} */ (err)?.code ?? "unknown"})`);
  } finally {
    await tutup().catch(() => {}); // the outcome is known; an error here could only print the server's own text
  }
  for (const m of hasil.mode) console.log(`Mode: ${m.toko} ${m.mode ? `${NAMA_MODE[m.mode]}, checked for selling on ${m.hari}` : "no store yet"}`);
  for (const b of hasil.baris) console.log(`[${b.ok ? "OK" : "BELUM"}] ${b.toko ?? "Database"}: ${b.teks}`);
  console.log(CATATAN_MASUK);
  console.log(hasil.akhir);
  return hasil.baris.every((b) => b.ok) || a["keluar-nol"] ? 0 : 1;
}

if (adalahSkripUtama(import.meta.url)) {
  // [rev 3.56] a connection cut by the server also raises an error outside every promise: no message, no trace
  process.on("uncaughtException", (err) => {
    console.error(`periksa-siap: the check could not run (${kelasGalat(err)}); nothing was checked`);
    process.exit(1);
  });
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`periksa-siap: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
