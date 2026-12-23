#!/usr/bin/env node
// Replay of past Toqoo weeks (spec 11.3; go-live check 4): Toqoo's own sales are saved again through this app's saving
// routine at their own past times, and each day's total is compared with Toqoo's to the rupiah. A LOCAL database or the
// practice project only; production is refused before anything is read. The logic is tools/lib/putar-ulang.mjs.
//
//   node tools/uji-coba/putar-ulang.mjs --penjualan <Laporan Penjualan .xlsx> --stok-toqoo <Laporan Stok Aktual .xlsx>
//        --toko CV --laporan <report file> --cloud --lingkungan latihan
//   node tools/uji-coba/putar-ulang.mjs ... --url <pg url> --lingkungan lokal [--siapkan]
//        [--dari <YYYY-MM-DD>] [--sampai <YYYY-MM-DD>]  the days to replay, by Tgl Transaksi (default: all in the file)
//        [--siapkan]   a local database without items: makes the store ready and one item per Toqoo product sold
//        [--coba]      reads, maps and reports; writes nothing to the database
//        [--instance --pengguna --peran]  as in the other tools
//
// The exports are the shop's private data: the terminal gets counts, dates, reasons and codes only, never a name, a
// price or a total. Those are in the --laporan file, which must lie outside the (public) repository or under .lokal/.
// Exit code 0 only when every replayed day is COCOK and no nota was refused, else 1.
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { tanggalSah } from "../lib/angka.mjs";
import { AKAR, FOLDER_LOKAL, adalahSkripUtama } from "../lib/koneksi.mjs";
import { bukaSesuaiLingkungan, periksaPilihan } from "../lib/lingkungan.mjs";
import { pesanAman, putarUlang } from "../lib/putar-ulang.mjs";

const diDalam = (folder, berkas) => {
  const r = path.relative(folder, berkas);
  return r !== "" && !r.startsWith("..") && !path.isAbsolute(r);
};

/**
 * @param {string[]} argv
 * @param {(baris: string) => void} [cetak]
 */
export async function utama(argv, cetak = console.log) {
  const { values: a } = parseArgs({
    args: argv,
    options: {
      penjualan: { type: "string" },
      "stok-toqoo": { type: "string" },
      toko: { type: "string" },
      dari: { type: "string" },
      sampai: { type: "string" },
      laporan: { type: "string" },
      siapkan: { type: "boolean", default: false },
      coba: { type: "boolean", default: false },
      url: { type: "string" },
      cloud: { type: "boolean", default: false },
      lingkungan: { type: "string" },
      instance: { type: "string" },
      pengguna: { type: "string" },
      peran: { type: "string" },
    },
    strict: true,
  });
  if (a.lingkungan === "produksi") throw new Error("the replay never runs on production: use --lingkungan lokal or latihan. Nothing was read.");
  periksaPilihan(a);
  if (a.siapkan && a.cloud) throw new Error("--siapkan is for a local database only, never with --cloud. Nothing was changed.");
  const { penjualan, "stok-toqoo": stokToqoo, toko } = a;
  if (!penjualan || !stokToqoo || !toko) throw new Error("--penjualan, --stok-toqoo and --toko are all needed");
  for (const k of /** @type {const} */ (["dari", "sampai"])) if (a[k] !== undefined && !tanggalSah(a[k])) throw new Error(`--${k} must be a date YYYY-MM-DD`);
  if (a.dari && a.sampai && a.dari > a.sampai) throw new Error("--dari must not be after --sampai");
  let tulis;
  if (a.laporan) {
    const tujuan = path.resolve(a.laporan);
    if (diDalam(AKAR, tujuan) && !diDalam(FOLDER_LOKAL, tujuan)) throw new Error("--laporan holds the shop's private data: give a file outside the repository (or under .lokal/)");
    tulis = (isi) => fs.writeFileSync(tujuan, isi, { mode: 0o600 });
    tulis("The replay has not finished.\n"); // a path that cannot be written fails now, not after the replay
  } else cetak("No --laporan file given: only counts are shown, not which notas they are.");
  return putarUlang({ penjualan, stokToqoo, toko, dari: a.dari, sampai: a.sampai, siapkan: a.siapkan, coba: a.coba,
    sambung: () => bukaSesuaiLingkungan(a, { wajibLatihan: true }), cetak, tulis });
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`putar-ulang: ${pesanAman(err)}`);
      process.exit(1);
    },
  );
}
