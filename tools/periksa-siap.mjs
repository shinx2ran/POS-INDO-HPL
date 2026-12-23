#!/usr/bin/env node
// Is the database ready to sell, store by store? (spec 11.2; the rehearsal 28 to 30 Dec and before the first selling day,
// 3 Jan 2027.) Reads only. The checks: tools/lib/siap.mjs. Run by .github/workflows/periksa-siap.yml, whose log is
// PUBLIC: only fixed sentences, counts and OK / BELUM are printed, and a database error only as its code.
//
//   node tools/periksa-siap.mjs --cloud --lingkungan latihan|produksi [--keluar-nol] [--instance ...] [--pengguna ...]
//   node tools/periksa-siap.mjs --lingkungan lokal [--url <pg url>] [--keluar-nol]
//
// The last line: SIAP (real selling), SIAP UNTUK GLADI or SIAP UNTUK LATIHAN (not for real selling), or BELUM SIAP.
// Exit 1 when something is BELUM, unless --keluar-nol is given; a check that could not run always exits 1.
import { parseArgs } from "node:util";
import { adalahSkripUtama } from "./lib/koneksi.mjs";
import { bukaSesuaiLingkungan } from "./lib/lingkungan.mjs";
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
const NAMA_MODE = { gladi: "rehearsal", latihan: "practice", asli: "real" };

async function utama(argv) {
  const { values: a } = parseArgs({ args: argv, options: OPSI, strict: true });
  if (!a.lingkungan) throw new Error("--lingkungan is needed (lokal, latihan or produksi): it is never guessed");
  const { klien, tutup, lingkungan } = await bukaSesuaiLingkungan(a);
  let hasil;
  try {
    hasil = await periksaSiap(klien, { lingkungan });
  } catch (err) {
    // the server's own message can quote data, so only its code is shown
    throw new Error(`the check could not run (database error ${/** @type {any} */ (err)?.code ?? "unknown"})`);
  } finally {
    await tutup();
  }
  for (const m of hasil.mode) console.log(`Mode: ${m.toko} ${m.mode ? `${NAMA_MODE[m.mode]}, checked for selling on ${m.hari}` : "no store yet"}`);
  for (const b of hasil.baris) console.log(`[${b.ok ? "OK" : "BELUM"}] ${b.toko ?? "Database"}: ${b.teks}`);
  console.log(hasil.akhir);
  return hasil.baris.every((b) => b.ok) || a["keluar-nol"] ? 0 : 1;
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`periksa-siap: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
