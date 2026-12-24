#!/usr/bin/env node
// The opening-load tool (spec 4.5 "Opening load", 11.2 step 5): reads the owner's files, checks every row,
// builds the muat_saldo_awal batch with its control totals and loads it through jalankan_aksi_pipa (jalur T).
//
// DRY RUN BY DEFAULT: without --muat nothing is written. The tool prints what it would load and runs the
// action inside a transaction that is rolled back, so the database's own checks show too (--coba says the
// same thing out loud, as spec 11.2 words it). Only --muat loads for real.
//
//   node tools/muat-saldo-awal.mjs stok --toko CV --hitung hitung-31-des.xlsx --barang templat-barang.xlsx [--muat]
//   node tools/muat-saldo-awal.mjs stok --toko CV --hitung hitung-31-des.xlsx --barang templat-barang.xlsx \
//        --tanggal-hitung 2026-12-31 --penjualan laporan-penjualan.xlsx --stok-toqoo laporan-stok-aktual.xlsx [--muat]
//   node tools/muat-saldo-awal.mjs stok --toko CV --dari-opname <stok_opname_id> --barang templat-barang.xlsx \
//        [--penjualan laporan-penjualan.xlsx --stok-toqoo laporan-stok-aktual.xlsx] [--muat]
//   node tools/muat-saldo-awal.mjs stok --toko CV --stok-nol [--muat]
//   node tools/muat-saldo-awal.mjs piutang_awal --toko CV --pelanggan templat-pelanggan.xlsx [--muat]
//   node tools/muat-saldo-awal.mjs modal_awal --toko CV [--jumlah 500000] [--muat]
//
//   common:  --nomor-batch <n>        default <KODE>-STOK-<n> / -PIUTANG-<n> / -MODAL-<n>, the next free one
//            --tanggal <YYYY-MM-DD>   the batch date, default today (WIB); every row is dated before it
//            --uid <uid>              the owner's user id; default the store's only active pemilik
//            --lanjut-tanpa <file>    row numbers to go on WITHOUT (they are not loaded). [rev 3.56] An entry of this list or of
//                                     --muat-juga that matches no row of the file stops the run: the list belongs to another file
//            --laporan <file>         also write the report to a file
//   stok:    --stok-tambahan          the store already has an opening stock load; load this one ON TOP of it (a re-saved
//                                     count file must NOT be loaded again: that doubles the stock). [rev 3.56] The same count file is refused
//                                     whatever item file comes with it (berkas_sha256 is over the count file alone, per store): a late
//                                     sheet goes in a new file with only the rows that are not loaded yet. With --penjualan it
//                                     stops for an item that is already loaded and has sales to take out here: the same sale could be
//                                     taken out twice; count the late sheet again with the shop closed and load it without the two Toqoo reports, or (before the
//                                     first 2027 nota) empty with kosongkan-produksi and load one combined file. What it cannot settle is
//                                     listed: count-day sales typed before the late sheet's time, and sales taken out of an item that
//                                     an earlier load may have sold out
//            --tambah-barang-sama     only with --stok-tambahan. [rev 3.56] An item of this file (or count) that already has opening
//                                     stock stops the run: the late sheet was added to the first workbook, or this is a corrected
//                                     count. With this option its quantity is added to what is loaded (found in a second place)
//            --stok-nol               a store that opens with NO stock (the CV, spec decision 326): loads an EMPTY stock batch
//                                     (0 rows, total 0) on purpose, without any file, because purchases, stock adjustments and
//                                     counts are refused (STOK_AWAL_BELUM_DIMUAT) until the store has a stock batch. Only with
//                                     stok; never with --hitung, --dari-opname, --barang, --penjualan, --stok-toqoo,
//                                     --tanggal-hitung, --lanjut-tanpa or --stok-tambahan. Dry run by default; it is refused when the
//                                     store already has an opening stock load of any kind, and its berkas_sha256 is fixed per
//                                     store, so it cannot be loaded twice. An empty COUNT file is still refused (it is a mistake)
//            --dari-opname <id>       instead of --hitung: the approved opening count ('awal') with links (4.9); one
//                                     count loads once
//            --penjualan <xlsx> --stok-toqoo <xlsx>   (both together) Toqoo's Laporan Penjualan covering every count day, and the
//                                     days after it up to the last selling day in Toqoo [rev 3.56], and Laporan Stok Aktual: the
//                                     sales after each item's count time are taken out. [rev 3.56] Twin items: the sale is taken
//                                     out at the old stock only; an item without a Toqoo name goes by its twin's (bacaNamaToqoo).
//                                     Each report is one whole export on one sheet: another sheet with content stops the run, and so
//                                     do 3 or more notas with lines that are in the file more than once, and a sale above the headings
//            --tanggal-hitung <YYYY-MM-DD>   with --hitung and --penjualan: the count day; each row's time is its Jam.
//                                     [rev 3.56] A count over several days: the optional column Tanggal on the Hitung sheets gives
//                                     each row its own date (on every row, or on none: a sheet without the column was counted on
//                                     --tanggal-hitung). A count date or time later than now, a Tanggal more than 14 days from
//                                     --tanggal-hitung, or a date column with an unknown heading (or none) stops the run,
//                                     and so does a Jam before 06:00 on a row without a Tanggal (1:45 for 13:45, or after midnight).
//                                     What an honest file may hold too stops nothing: it is counted and listed in the report (a Jam
//                                     such as the number 0.45, a Jam before 06:00 with a Tanggal, an export that ends before the last count)
//            [rev 3.56] In every load of --hitung: a row that is there twice (item, quantity, time), a second column of codes, quantities or
//                                     times, a unit that is not the item's base unit (a column Satuan or Unit, or "Qty (dus)"), or a sheet
//                                     of another name with the headings of a count, visible or hidden, stops the run. Without the two
//                                     Toqoo reports no Jam and no Tanggal is read: there the item and the quantity make a row the same
//   piutang_awal: --muat-juga <file>  rows of customers who already have Piutang awal, confirmed as separate debts
//                 --hari-jual-pertama <date>  due date of a row without one (default 2027-01-03 for both stores: they start together, owner decision 8 Dec)
//   modal_awal:   --jumlah <Rp>       default the store's own Modal awal laci (toko.modal_awal_default, Pengaturan toko).
//                                     [rev 3.56] In production refused before 1 Jan 2027 WIB, unless the batch number starts with GLADI
//   connection (as terapkan-sql): --url <pg url> [--peran <role>] [--lingkungan lokal|latihan]
//            --cloud --lingkungan latihan|produksi [--instance ...] [--pengguna ...]
//
// Exit code 0: nothing wrong (and, with --muat, loaded). 1: a problem in the files, a refusal, or bad options: nothing was loaded.
// [rev 3.56] 4: the connection was lost while the load was being saved, so it is NOT KNOWN whether it was done. 5: the load was
// done, but something after it failed (the report could not be written). The fixed lines of all these: tools/lib/saldo-awal.mjs.
import { parseArgs } from "node:util";
import fs from "node:fs";
import { adalahSkripUtama } from "./lib/koneksi.mjs";
import { bukaSesuaiLingkungan, periksaPilihan } from "./lib/lingkungan.mjs";
import {
  AWALAN_BARIS_DILEWATI, AWALAN_BARIS_GANDA, AWALAN_BARIS_TIDAK_DIMUAT, AWALAN_EKSPOR_BERAKHIR, AWALAN_JAM_ANGKA, AWALAN_JAM_DINI, AWALAN_KEMBAR_SEBELUM, AWALAN_LEMBAR_TERSEMBUNYI, AWALAN_LEMBAR_TIDAK_DIBACA, AWALAN_SUDAH_PUNYA_STOK, AWALAN_PENJUALAN_DIKURANGI, AWALAN_PENJUALAN_TIDAK_DIKURANGI, GalatCommit, HARI_JUAL_PERTAMA, KELUAR_SUDAH_DIMUAT, KELUAR_TIDAK_DIKETAHUI, Laporan, stokAwalAda, LEMBAR_HARGA, LEMBAR_PIUTANG, bacaDaftarBaris, bacaOpnameAwal, bangunMuatan, batchToko, cariPemilik, cariToko, dua,
  hashBerkas, hashModal, hashOpname, hashStokNol, lokasi, nomorBatchBerikut, panggilMuat, satuBaris, siapkanModal, siapkanPiutang, siapkanStok, uraikanTolakan,
  TANDA_DAFTAR_TIDAK_COCOK, TANDA_HABIS_TERJUAL, TANDA_SUDAH_DIMUAT, TANDA_TANPA_BARIS, TANDA_TIDAK_DIKETAHUI, TANDA_TIDAK_DIMUAT, TOLAK_MODAL_TERLALU_AWAL,
} from "./lib/saldo-awal.mjs";
import { bacaPenjualan, bacaStokToqoo } from "./lib/penjualan-hitung.mjs";
import { hariIniWib, milliDariTeks, tampilQty, tampilRupiah, tanggalSah } from "./lib/angka.mjs";
import { waktuSekarang } from "./lib/rilis.mjs";
import { AWALAN_BATCH_GLADI, MULAI_JUAL_ASLI } from "./lib/tahap.mjs";

const JENIS = ["stok", "piutang_awal", "modal_awal"];

const OPSI = {
  toko: { type: "string" },
  hitung: { type: "string" },
  "dari-opname": { type: "string" },
  penjualan: { type: "string" },
  "stok-toqoo": { type: "string" },
  "tanggal-hitung": { type: "string" },
  barang: { type: "string" },
  pelanggan: { type: "string" },
  jumlah: { type: "string" },
  "nomor-batch": { type: "string" },
  tanggal: { type: "string" },
  uid: { type: "string" },
  "lanjut-tanpa": { type: "string" },
  "muat-juga": { type: "string" },
  "hari-jual-pertama": { type: "string" },
  "stok-tambahan": { type: "boolean", default: false },
  "tambah-barang-sama": { type: "boolean", default: false },
  "stok-nol": { type: "boolean", default: false },
  laporan: { type: "string" },
  coba: { type: "boolean", default: false },
  muat: { type: "boolean", default: false },
  url: { type: "string" },
  cloud: { type: "boolean", default: false },
  lingkungan: { type: "string" },
  peran: { type: "string" },
  instance: { type: "string" },
  pengguna: { type: "string" },
};

/** Prints the problems of a file check, grouped; returns the number that stop the run. */
function cetakMasalah(lap, masalah) {
  if (masalah.length === 0) return;
  lap.tulis("");
  lap.tulis(`MASALAH (${masalah.length}) - tidak ada yang dimuat sebelum ini beres:`);
  for (const m of masalah) lap.tulis(`  ${m.baris ? `${m.lembar}!${m.baris}` : m.lembar}: ${m.pesan}`);
  if (masalah.some((m) => m.skip)) {
    lap.tulis("  Baris yang bermasalah boleh dibiarkan tidak dimuat dengan --lanjut-tanpa <berkas nomor baris>.");
  }
  if (masalah.some((m) => m.kode === "daftar_tidak_cocok")) lap.tulis(TANDA_DAFTAR_TIDAK_COCOK);
}

/** [rev 3.56] The count rows whose Jam may have been meant otherwise, each list with its number (also 0): only a person can tell. */
function cetakJamRagu(lap, siap) {
  if (siap.jamAngka.length > 0) {
    lap.tulis(`Jam yang tertulis sebagai angka di bawah 1 (${siap.jamAngka.length}): Excel menyimpan jam sebagai pecahan hari, jadi 0,45 dibaca 10:48. Bila yang dimaksud jam lewat tengah malam (00:45 diketik dengan titik), ketik 00:45 dengan titik dua dan isi kolom Tanggal di setiap baris lembar itu:`);
    for (const x of siap.jamAngka) {
      const titik = x.angka.toFixed(2).replace("0.", "00:");
      lap.tulis(`  ${lokasi(x)}: ${x.kode}, ${String(x.angka).replace(".", ",")} dibaca ${x.dibaca}; ${titik > "00:59" ? `${titik} bukan jam` : `bila diketik dengan titik: ${titik}`}`);
    }
  }
  lap.tulis(`${AWALAN_JAM_ANGKA}${siap.jamAngka.length}`);
  if (siap.jamDini.length > 0) {
    lap.tulis("Jam sebelum 06:00: benar hanya bila barangnya dihitung malam hari; 1:45 untuk 13:45 harus ditulis 13:45");
    for (const x of siap.jamDini) lap.tulis(`  ${lokasi(x)}: ${x.kode}, ${x.tampil}`);
  }
  lap.tulis(`${AWALAN_JAM_DINI}${siap.jamDini.length}`);
}

/** [rev 3.56] When the export ends, beside the count times: a sale after the export was made is in no list. A sentence, not a stop. */
function cetakAkhirEkspor(lap, p) {
  lap.tulis(`Penjualan terakhir di ekspor: ${p.penjualanTerakhir ?? "tidak ada"}`);
  if (p.hitunganSesudahEkspor) {
    lap.tulis(`Ekspor penjualan berakhir sebelum hitungan terakhir (${p.hitunganSesudahEkspor}). Penjualan sesudah ekspor dibuat tidak ikut dikurangkan: ekspor lagi sesudah toko tutup, kecuali memang tidak ada penjualan sesudah itu`);
  }
  lap.tulis(`${AWALAN_EKSPOR_BERAKHIR}${p.hitunganSesudahEkspor ? 1 : 0}`);
}

/** Per counted item: counted, taken out as count-day sales, left to load; then every sales line not taken out (4.9). `ulang`: the
 *  items of a load on top whose sales an earlier load may have taken out already [rev 3.56]. `denganSatuan`: a count file, whose
 *  writer may have meant another unit, so the base unit stands beside the quantity [rev 3.56]. */
function cetakPerBarang(lap, siap, adaPenjualan, ulang, denganSatuan) {
  const p = siap.penjualan;
  lap.tulis("");
  if (adaPenjualan) lap.tulis("Per barang (satuan dasar): dihitung - terjual setelah dihitung = dimuat");
  else lap.tulis("Per barang (satuan dasar): dihitung = dimuat. Penjualan hari hitung TIDAK dikurangi (tanpa --penjualan dan --stok-toqoo): muat begini hanya bila tidak ada penjualan setelah barang dihitung");
  for (const b of siap.perBarang) {
    const baris = p?.dikurangi.get(b.id)?.baris ?? [];
    const sisa = b.dimuat === null ? "di bawah 0 (lihat MASALAH)" : tampilQty(b.dimuat);
    lap.tulis(adaPenjualan
      ? `  ${b.kode}: ${tampilQty(b.dihitung)} - ${tampilQty(b.dikurangi)} = ${sisa}${denganSatuan && b.dimuat !== null ? ` ${b.satuan}` : ""}${baris.length ? `   (${baris.map(lokasi).join(", ")})` : ""}`
      : `  ${b.kode}: ${tampilQty(b.dihitung)}`);
  }
  if (!p) return;
  const n = [...p.dikurangi.values()].reduce((t, d) => t + d.baris.length, 0);
  lap.tulis(`Penjualan hari hitung (${p.hariHitung.join(", ") || "-"}): ${dua(n)} dikurangi; ${dua(p.sebelum)} terjual sebelum barangnya dihitung (tidak dikurangi); ${dua(p.hariLain)} hari lain (diabaikan)`);
  lap.tulis(`${AWALAN_PENJUALAN_DIKURANGI}${n}`);
  lap.tulis(`${AWALAN_PENJUALAN_TIDAK_DIKURANGI}${p.didaftar.length}`);
  // [rev 3.56] sales after the last count day are judged like those of a count day; 0 may mean the export ends too early
  if (p.hariHitung.length > 0) {
    const s = p.setelahHariTerakhir;
    lap.tulis(`Penjualan setelah hari hitung terakhir (${p.hariHitung[p.hariHitung.length - 1]}): ${dua(s.length)}${s.length ? `, diperiksa per barang seperti baris hari hitung (${s.map(lokasi).join(", ")})` : ""}`);
  }
  // [rev 3.56] a question, not a stop: the export may end on the last count day while the shop sold on in Toqoo
  if (p.hariHitung.length > 0 && p.setelahHariTerakhir.length === 0) {
    lap.tulis(`Tidak ada baris penjualan setelah ${p.hariHitung[p.hariHitung.length - 1]}: apakah toko masih berjualan di Toqoo setelah hari itu? Bila ya, ekspor lagi Laporan Penjualan sampai hari terakhir berjualan di Toqoo`);
  }
  // [rev 3.11] (decision 254) a warning, not a stop: the export may not cover a count day
  for (const d of p.hariTanpaBaris) lap.tulis(`Tidak ada baris penjualan untuk ${d}: apakah ekspor mencakup hari itu?`);
  // [rev 3.56] the items that went by their twin's Toqoo name
  const pinjam = p.namaKembaran;
  lap.tulis(`Barang tanpa nama Toqoo sendiri yang memakai nama kembarannya: ${pinjam.length}${pinjam.length ? ` (${pinjam.map((x) => `${x.kode}: nama dari ${x.dari.kode} di toko ${x.dari.toko}`).join("; ")})` : ""}`);
  // [rev 3.56] the old stock's load cannot see its twin's count time, so it says what to compare
  if (p.kembarSebelum.length > 0) {
    lap.tulis("");
    lap.tulis("Penjualan barang kembar yang diketik sebelum stok lamanya dihitung, jadi tidak dikurangi di sini. Cocokkan dengan jam hitung kembarannya: bila kembarannya dihitung di tokonya sebelum penjualan itu dan barangnya diambil dari rak kembarannya, betulkan hitungan kembarannya dengan tangan. Abaikan bila toko kembarannya dibuka tanpa stok (--stok-nol):");
    for (const x of p.kembarSebelum) lap.tulis(`  ${lokasi(x)}: ${x.kode}, kembaran ${x.kembar.kode} di toko ${x.kembar.toko}`);
  }
  lap.tulis(`${AWALAN_KEMBAR_SEBELUM}${p.kembarSebelum.length}`);
  lap.tulis("");
  if (ulang.length > 0) {
    // [rev 3.56] an item that an earlier load sold out has no layer that would tell: listed, not stopped
    lap.tulis(`Barang tanpa lapisan saldo awal yang penjualannya dikurangi di muatan tambahan ini (${ulang.length}); periksa dengan tangan:`);
    for (const b of ulang) {
      lap.tulis(`  ${b.kode}: dikurangi ${tampilQty(b.dikurangi)} (${p.dikurangi.get(b.id).baris.map(lokasi).join(", ")}). Bila barang ini ada di muatan sebelumnya dan habis terjual di sana, penjualan ini sudah dikurangi di sana`);
    }
  }
  if (p.didaftar.length === 0) {
    lap.tulis("Baris penjualan yang tidak dikurangi dan perlu diperiksa: tidak ada");
    return;
  }
  lap.tulis(`Baris penjualan yang TIDAK dikurangi (${p.didaftar.length}); periksa hitungan barangnya dengan tangan:`);
  for (const d of p.didaftar) lap.tulis(`  ${lokasi(d)}: ${d.sebab} - "${d.nama}" QTY ${d.qty || "-"}${d.invoice ? ` (No Invoice ${d.invoice})` : ""}`);
}

/**
 * @param {string[]} argv
 * @param {{ tercatat: boolean }} keadaan `tercatat` is set once a real load is in the books: whatever fails after it is exit code 5 [rev 3.56]
 */
async function utama(argv, keadaan) {
  const { values: a, positionals } = parseArgs({ args: argv, options: OPSI, allowPositionals: true, strict: true });
  const jenis = positionals[0];
  if (positionals.length !== 1 || !JENIS.includes(jenis)) {
    throw new Error(`usage: node tools/muat-saldo-awal.mjs <${JENIS.join("|")}> --toko <CV|TOKO2> [options] (see the top of tools/muat-saldo-awal.mjs)`);
  }
  if (!a.toko) throw new Error("--toko is needed (the store's Kode, CV or TOKO2)");
  if (a.coba && a.muat) throw new Error("--coba (dry run) and --muat (load for real) exclude each other");
  const coba = !a.muat;
  const sekarang = waktuSekarang();
  const tanggal = a.tanggal ?? hariIniWib(sekarang);
  if (!tanggalSah(tanggal)) throw new Error("--tanggal must be a date written YYYY-MM-DD");
  if (a["nomor-batch"] !== undefined && !/^.{1,40}$/.test(a["nomor-batch"].trim())) throw new Error("--nomor-batch must be 1 to 40 characters");
  if (a["hari-jual-pertama"] !== undefined && !tanggalSah(a["hari-jual-pertama"])) throw new Error("--hari-jual-pertama must be a date written YYYY-MM-DD");
  // [rev 3.56] a row list that would not be read is refused, never passed over
  if (a["muat-juga"] !== undefined && jenis !== "piutang_awal") throw new Error("--muat-juga is for piutang_awal only");
  if (a["lanjut-tanpa"] !== undefined && jenis === "modal_awal") throw new Error("--lanjut-tanpa is for stok and piutang_awal only");
  if (a["tambah-barang-sama"] && !(jenis === "stok" && a["stok-tambahan"])) throw new Error("--tambah-barang-sama goes with --stok-tambahan only");
  // the files each jenis needs, checked before any connection
  const stokNol = a["stok-nol"];
  const butuh = { stok: stokNol ? [] : ["barang"], piutang_awal: ["pelanggan"], modal_awal: a.jumlah === undefined ? [] : ["jumlah"] }[jenis];
  if (stokNol) {
    if (jenis !== "stok") throw new Error("--stok-nol is for stok only");
    // decision 326 names the CV only: Toko kedua opens with its counted old stock, and an empty batch there would mark it
    // started before that count is loaded (purchases in between would count shelf goods twice; the batch is append-only)
    if (String(a.toko ?? "").trim().toUpperCase() !== "CV") throw new Error("--stok-nol is for the CV only (spec decision 326): every other store loads its count");
    for (const k of ["hitung", "dari-opname", "barang", "penjualan", "stok-toqoo", "tanggal-hitung", "lanjut-tanpa"]) {
      if (a[k] !== undefined) throw new Error(`--stok-nol loads an empty stock batch and reads no file: it cannot be combined with --${k}`);
    }
    if (a["stok-tambahan"]) throw new Error("--stok-nol is refused together with --stok-tambahan: an empty batch added on top of existing stock does nothing");
  } else if (jenis === "stok") {
    if (a.hitung && a["dari-opname"]) throw new Error("give either --hitung (the count file) or --dari-opname (an approved count with links), not both");
    if (!a.hitung && !a["dari-opname"]) throw new Error("stok needs --hitung or --dari-opname");
    if (a["dari-opname"] && a["lanjut-tanpa"]) throw new Error("--lanjut-tanpa leaves out rows of a count file; --dari-opname has none");
  } else {
    for (const k of ["hitung", "dari-opname", "penjualan", "stok-toqoo", "tanggal-hitung"]) if (a[k]) throw new Error(`--${k} is for stok only`);
  }
  if (!a.penjualan !== !a["stok-toqoo"]) throw new Error("--penjualan and --stok-toqoo go together: Laporan Penjualan covering every count day and Laporan Stok Aktual (spec 4.9)");
  // [rev 3.11] (decision 253) the paper path: the count day is given, each row's time is its Jam column
  if (a["tanggal-hitung"] !== undefined) {
    if (!a.hitung || !a.penjualan) throw new Error("--tanggal-hitung goes with --hitung and --penjualan/--stok-toqoo only (a count with links carries its own times)");
    if (!tanggalSah(a["tanggal-hitung"])) throw new Error("--tanggal-hitung must be a date written YYYY-MM-DD");
  }
  if (a.penjualan && a.hitung && !a["tanggal-hitung"]) throw new Error("--hitung with --penjualan needs --tanggal-hitung YYYY-MM-DD: the count day, to which each row's Jam belongs");
  for (const k of butuh) if (!a[k]) throw new Error(`${jenis} needs --${k}`);
  for (const k of ["hitung", "barang", "pelanggan", "penjualan", "stok-toqoo"]) {
    if (a[k] && !fs.existsSync(a[k])) throw new Error(`--${k}: file not found: ${a[k]}`);
  }
  periksaPilihan(a, { urlBolehLatihan: true });
  const lanjutTanpa = bacaDaftarBaris(a["lanjut-tanpa"]);
  const muatJuga = bacaDaftarBaris(a["muat-juga"]);

  const { klien, tutup, label, lingkungan } = await bukaSesuaiLingkungan(a, { urlBolehLatihan: true });
  // [rev 3.56] pg also reports a lost connection as an event; without a listener it ends the process before the outcome is told
  klien.on("error", () => {});
  const lap = new Laporan();
  let keluar = 0;
  try {
    // [rev 3.56] the session is dated the day of the run (the rehearsal's float is emptied again before 1 January)
    if (jenis === "modal_awal" && lingkungan === "produksi" && hariIniWib(sekarang) < MULAI_JUAL_ASLI
      && !(a["nomor-batch"] ?? "").trim().toUpperCase().startsWith(AWALAN_BATCH_GLADI)) {
      throw new Error(TOLAK_MODAL_TERLALU_AWAL);
    }
    const toko = await cariToko(klien, a.toko);
    // the store's batches of this jenis as the run begins: compared again under the store lock (decision 252)
    const batchAwal = await batchToko(klien, toko.id, jenis);
    const uid = await cariPemilik(klien, toko.id, a.uid);
    const nomorBatch = a["nomor-batch"]?.trim() || (await nomorBatchBerikut(klien, toko.id, toko.kode, jenis));
    lap.tulis(`Muat saldo awal: ${jenis} - toko ${toko.kode} (${toko.nama}) - ${lingkungan} (${label})`);
    lap.tulis(`Mode: ${coba ? "SIMULASI (dry run): tidak ada yang ditulis" : "MUAT SUNGGUHAN"}`);
    lap.tulis(`Nomor batch: ${nomorBatch}   Tanggal muatan: ${tanggal}   Dijalankan sebagai: ${uid}`);

    let siap;
    let berkasSha256;
    let catatan = null;
    if (stokNol) {
      // [Builder decision] the CV opens with no stock (spec decision 326): the empty batch only marks its opening stock as loaded
      siap = { masalah: [], jumlahBaris: 0, totalNilai: 0n, payloadBaris: [], peta: new Map() };
      berkasSha256 = hashStokNol(toko.kode);
      lap.tulis("");
      lap.tulis(`Stok nol (--stok-nol): muatan stok KOSONG untuk toko ${toko.kode}: 0 baris, total nilai Rp 0, tanpa berkas. Toko ini dibuka tanpa stok; pembelian, penyesuaian stok dan hitungan baru bisa jalan setelah ini.`);
      const ada = await stokAwalAda(klien, toko.id);
      if (ada.batch.length > 0) {
        const daftarBatch = ada.batch.map((b) => `batch ${b.nomor_batch} (${b.jumlah_baris} baris, ${tampilRupiah(BigInt(b.total_nilai))}, dimuat ${b.tanggal})`).join("; ");
        siap.masalah.push({ kode: "stok_awal_sudah_ada", lembar: "Stok awal", baris: null, skip: false,
          pesan: `Toko ${toko.kode} sudah punya muatan stok awal: ${daftarBatch}. Muatan stok kosong hanya untuk toko yang belum punya muatan stok sama sekali` });
      }
    } else if (jenis === "stok") {
      const opname = a["dari-opname"] ? await bacaOpnameAwal(klien, a["dari-opname"].trim(), toko) : null;
      const penjualan = a.penjualan ? { penjualan: bacaPenjualan(a.penjualan), stokToqoo: bacaStokToqoo(a["stok-toqoo"]) } : undefined;
      const ada = await stokAwalAda(klien, toko.id);
      const tambahan = a["stok-tambahan"] && ada.batch.length > 0;
      // [rev 3.56] only an earlier load that had rows can have sold an item out (the empty --stok-nol batch cannot)
      const adaIsi = tambahan && ada.batch.some((b) => b.jumlah_baris > 0);
      siap = await siapkanStok(klien, { toko, hitung: a.hitung, opname: opname?.baris, barang: a.barang, lanjutTanpa, penjualan, sekarang, sudahDimuat: tambahan ? ada.kode : undefined, tambahan: adaIsi,
        tanggalHitung: a.hitung && penjualan ? a["tanggal-hitung"] : undefined });
      if (opname) {
        berkasSha256 = hashOpname(opname.id);
        catatan = `Opname ${opname.id}`; // the batch names the count it came from (4.9, decision 250)
        lap.tulis(`Hitungan: ${opname.id} ("${opname.judul}", hitungan awal, disetujui ${opname.disetujui} WIB), ${a.barang} (Harga modal, lembar "${LEMBAR_HARGA}")`);
        if (penjualan) lap.tulis(`Penjualan hari hitung (Toqoo): ${a.penjualan} (Laporan Penjualan), ${a["stok-toqoo"]} (Laporan Stok Aktual, untuk satuan)`);
        lap.tulis("");
        lap.tulis(`Barang di hitungan: ${opname.baris.length}`);
        if (penjualan) cetakAkhirEkspor(lap, siap.penjualan);
        // one count loads once (4.9): the hash is over the count's id, and the database refuses the same hash again
        const dimuat = await klien.query("SELECT nomor_batch FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok' AND lower(berkas_sha256) = $2", [toko.id, berkasSha256]);
        if (dimuat.rowCount > 0) {
          siap.masalah.push({ kode: "hitungan_sudah_dimuat", lembar: "Stok awal", baris: null, skip: false,
            pesan: `Hitungan ${opname.id} sudah dimuat sebagai batch ${dimuat.rows[0].nomor_batch}. Hitungan yang sama tidak dimuat dua kali` });
        }
      } else {
        berkasSha256 = hashBerkas("stok", [a.hitung]); // [rev 3.56] the count alone, like a count with links: see hashBerkas
        lap.tulis(`Berkas: ${a.hitung} (hitungan), ${a.barang} (Harga modal, lembar "${LEMBAR_HARGA}")`);
        lap.tulis("");
        lap.tulis(`Lembar dibaca: ${siap.lembarDibaca.map((l) => `${l.nama} (${l.baris} baris)`).join(", ")}`);
        // [rev 3.56] never left out unseen; one with the headings of a count sheet is a problem as well
        if (siap.lembarLain.length > 0) lap.tulis(`Lembar terlihat yang TIDAK dibaca: ${siap.lembarLain.map((n) => `"${n}"`).join(", ")}`);
        lap.tulis(`${AWALAN_LEMBAR_TIDAK_DIBACA}${siap.lembarLain.length}`);
        if (siap.lembarTersembunyi.length > 0) lap.tulis(`Lembar tersembunyi yang berisi dan TIDAK dibaca: ${siap.lembarTersembunyi.map((n) => `"${n}"`).join(", ")}`);
        lap.tulis(`${AWALAN_LEMBAR_TERSEMBUNYI}${siap.lembarTersembunyi.length}`);
        lap.tulis(`Baris hitungan dibaca: ${siap.jumlahBarisHitung}${siap.dilewati.length ? `   dilewati (--lanjut-tanpa): ${siap.dilewati.length}` : ""}`);
        if (a["lanjut-tanpa"]) lap.tulis(`${AWALAN_BARIS_DILEWATI}${siap.dilewati.length}`);
        // [rev 3.56] a copied sheet would be summed like a second shelf: a problem, with the pairs named here
        if (siap.barisGanda.length > 0) {
          lap.tulis(`Baris hitungan yang ada dua kali (${siap.barisGanda.length}):`);
          for (const g of siap.barisGanda) lap.tulis(`  ${lokasi(g)} sama dengan ${lokasi(g.sama)}: ${g.kode}, jumlah ${tampilQty(g.milli)}, ${g.waktu}`);
        }
        lap.tulis(`${AWALAN_BARIS_GANDA}${siap.barisGanda.length}`);
        if (penjualan) {
          lap.tulis(`Penjualan hari hitung (Toqoo): ${a.penjualan} (Laporan Penjualan), ${a["stok-toqoo"]} (Laporan Stok Aktual, untuk satuan)`);
          lap.tulis(`Hari hitung: ${a["tanggal-hitung"]}; jam hitung tiap baris dari kolom Jam (WIB); barang yang dihitung di beberapa baris memakai jam paling akhir`);
          // [rev 3.56] always, per sheet: which days its rows were counted on, or that --tanggal-hitung was used
          for (const l of siap.lembarDibaca) {
            const bawaan = `semua barisnya memakai --tanggal-hitung ${a["tanggal-hitung"]}`;
            const n = (l.perTanggal ?? []).reduce((t, [, x]) => t + x, 0);
            lap.tulis(`Kolom Tanggal di lembar "${l.nama}": ${{
              dibaca: `dibaca, ${dua(n)} bertanggal${n ? ` (${l.perTanggal.map(([t, x]) => `${dua(x)} ${t}`).join(", ")})` : ""}`,
              kosong: `ada tetapi kosong; ${bawaan}`,
              tidak_ada: `tidak ada; ${bawaan}`,
              masalah: "tidak dibaca (lihat MASALAH)",
            }[l.tanggal]}`);
          }
          // [rev 3.56] a slip that is no doubtful time (8:15 for 20:15) shows only against the real hours of counting
          if (siap.jamHitung.length > 0) {
            lap.tulis(`Jam hitung yang terbaca, paling awal dan paling akhir tiap hari: ${siap.jamHitung.map((x) => `${x.hari} ${x.awal} sampai ${x.akhir}`).join("; ")}. Cocokkan dengan jam mulai dan selesai menghitung yang sebenarnya; jam sore dan malam ditulis cara 24 jam (20:15, bukan 8:15)`);
          }
          cetakAkhirEkspor(lap, siap.penjualan);
          cetakJamRagu(lap, siap);
        } else {
          lap.tulis("Kolom Tanggal: tidak dibaca, begitu juga Jam (tanpa --penjualan dan --stok-toqoo)");
        }
      }
      const ulang = penjualan && adaIsi ? siap.perBarang.filter((b) => b.dikurangi > 0n && !ada.kode.includes(b.kode)) : [];
      if (opname || penjualan) cetakPerBarang(lap, siap, Boolean(penjualan), ulang, !opname);
      lap.tulis(`${siap.masalah.length ? "Barang yang lolos pemeriksaan (belum dimuat, ada masalah)" : "Barang yang akan dimuat"}: ${siap.jumlahBaris}   Jumlah total (satuan dasar): ${tampilQty(siap.totalQty)}`);
      lap.tulis(`Nilai total stok (jumlah x Harga modal per satuan dasar): ${tampilRupiah(siap.totalNilai)}`);
      if (siap.nol.length) lap.tulis(`Dihitung 0, tidak dimuat (${siap.nol.length}): ${siap.nol.join(", ")}`);
      if (siap.habis.length) lap.tulis(`Habis terjual setelah dihitung, tidak dimuat (${siap.habis.length}): ${siap.habis.join(", ")}`);
      if (a["stok-tambahan"]) {
        // [rev 3.56] the late sheet must hold only what is not loaded yet, unless --tambah-barang-sama says that more was found
        const sudah = siap.perBarang.filter((b) => ada.dimuat.has(b.kode));
        if (sudah.length > 0) {
          lap.tulis(`Barang di berkas ini yang sudah punya stok awal (${sudah.length}):`);
          for (const b of sudah) lap.tulis(`  ${b.kode}: sudah dimuat ${tampilQty(ada.dimuat.get(b.kode))}, di berkas ini ${tampilQty(b.dihitung)}`);
        }
        lap.tulis(`${AWALAN_SUDAH_PUNYA_STOK}${sudah.length}`);
        // [rev 3.56] a sold-out item has no layer; only the first report names it, and without the sales nothing here can list it
        if (adaIsi && !penjualan) lap.tulis(TANDA_HABIS_TERJUAL);
        if (sudah.length > 0 && !a["tambah-barang-sama"]) {
          siap.masalah.push({ kode: "barang_sudah_dimuat", lembar: "Stok awal", baris: null, skip: false,
            pesan: `${sudah.length} barang di berkas ini sudah punya stok awal di toko ${toko.kode} (daftarnya di atas): memuatnya menambahkan jumlah di berkas ini di atas yang sudah dimuat. Lembar susulan hanya berisi baris yang BELUM dimuat: tulis baris itu saja di berkas baru, lalu muat berkas itu. Bila barangnya memang ditemukan lagi di tempat lain dan jumlahnya harus ditambahkan, jalankan lagi dengan --tambah-barang-sama (di GitHub: centang juga kotak "the late sheet holds items that were loaded before"). ${TANDA_HABIS_TERJUAL}` });
        }
      }
      if (ada.batch.length > 0) {
        const daftarBatch = ada.batch.map((b) => `batch ${b.nomor_batch} (${b.jumlah_baris} baris, ${tampilRupiah(BigInt(b.total_nilai))}, dimuat ${b.tanggal})`).join("; ");
        const sama = siap.rincian.map((r) => r.kode).filter((c) => ada.kode.includes(c)).sort();
        if (!a["stok-tambahan"]) {
          siap.masalah.push({ kode: "stok_awal_sudah_ada", lembar: "Stok awal", baris: null, skip: false,
            pesan: `Toko ${toko.kode} sudah punya muatan stok awal: ${daftarBatch}. Item yang sudah punya lapisan saldo awal: ${ada.kode.join(", ") || "-"}${sama.length ? ` (di berkas ini juga: ${sama.join(", ")})` : ""}. Berkas hitungan yang disimpan ulang BUKAN muatan baru: memuatnya lagi menggandakan stok. Bila ini memang tambahan yang sah, jalankan lagi dengan --stok-tambahan` });
        } else {
          lap.tulis(`Stok tambahan: toko ${toko.kode} sudah punya muatan stok awal: ${daftarBatch}.`);
          lap.tulis(`  Item yang sudah punya lapisan saldo awal: ${ada.kode.join(", ") || "-"}`);
          lap.tulis(`  Di berkas ini juga: ${sama.join(", ") || "-"}`);
          // [rev 3.56] an earlier load may already have taken these sales out, which its layers cannot tell: stop, never skip
          for (const b of penjualan ? siap.perBarang.filter((x) => x.dikurangi > 0n && ada.kode.includes(x.kode)) : []) {
            siap.masalah.push({ kode: "penjualan_terpotong_dua_kali", lembar: "Stok awal", baris: null, skip: false,
              pesan: `"${b.kode}" sudah punya lapisan saldo awal, dan muatan ini akan mengurangi ${tampilQty(b.dikurangi)} karena penjualan setelah dihitung (${siap.penjualan.dikurangi.get(b.id).baris.map(lokasi).join(", ")}): penjualan yang sama bisa terpotong dua kali. Jalan keluarnya, juga setelah nota pertama 2027: hitung ulang lembar susulan ini saat toko tutup, lalu muat dengan --stok-tambahan dan --tambah-barang-sama TANPA kedua laporan Toqoo (--penjualan dan --stok-toqoo), jadi tidak ada yang bisa terpotong dua kali. Jalan lain, hanya sebelum nota pertama 2027: kosongkan dengan kosongkan-produksi (mengosongkan semua muatan), lalu muat satu berkas gabungan yang berisi semua lembar hitungan` });
          }
        }
      }
      if (siap.modalNol.length) lap.tulis(`Harga modal 0 (dimuat dengan biaya Rp 0; periksa) (${siap.modalNol.length}): ${siap.modalNol.join(", ")}`);
    } else if (jenis === "piutang_awal") {
      // the default never precedes the store's own mulai_jual (a store set to start later keeps its own date)
      const bawaan = HARI_JUAL_PERTAMA[toko.kode];
      const hari = a["hari-jual-pertama"] ?? (bawaan && bawaan < toko.mulai_jual ? toko.mulai_jual : bawaan);
      if (!hari) throw new Error("--hari-jual-pertama is needed for this store");
      siap = await siapkanPiutang(klien, { toko, pelanggan: a.pelanggan, tanggal, lingkungan, hariJualPertama: hari, lanjutTanpa, muatJuga });
      berkasSha256 = hashBerkas("piutang_awal", [a.pelanggan]);
      lap.tulis(`Berkas: ${a.pelanggan} (lembar "${LEMBAR_PIUTANG}")`);
      lap.tulis("");
      if (siap.jumlahBaris === 0 && siap.masalah.length === 0) {
        lap.tulis("Piutang awal: tidak ada");
      } else {
        lap.tulis(`${siap.masalah.length ? "Baris yang lolos pemeriksaan (belum dimuat, ada masalah)" : "Baris yang akan dimuat"}: ${siap.jumlahBaris}   Total (Rp): ${tampilRupiah(siap.totalNilai)}`);
        lap.tulis(`Cocokkan total ini dengan baris "Total Sisa ${toko.kode === "CV" ? "CV" : "Toko kedua"} (Rp)" di lembar Petunjuk berkas pelanggan.`);
      }
      if (siap.tokoLain) lap.tulis(`Baris toko lain diabaikan: ${siap.tokoLain}   Baris kosong: ${siap.kosongBaris}`);
      if (siap.dilewati.length) lap.tulis(`Dilewati (--lanjut-tanpa): ${siap.dilewati.map(lokasi).join(", ")}`);
      if (a["lanjut-tanpa"]) lap.tulis(`${AWALAN_BARIS_DILEWATI}${siap.dilewati.length}`);
      if (siap.bukanDimuat.length) {
        lap.tulis("");
        lap.tulis(TANDA_TIDAK_DIMUAT);
        for (const b of siap.bukanDimuat) lap.tulis(`  ${lokasi(b)}: ${b.kode} tanggal ${b.tanggal} Rp ${b.jumlah}`);
        lap.tulis(`${AWALAN_BARIS_TIDAK_DIMUAT}${siap.bukanDimuat.length}`);
      }
      if (siap.dipindah.length) {
        lap.tulis("");
        lap.tulis("Tanggal dipindah (salinan latihan saja):");
        for (const d of siap.dipindah) lap.tulis(`  ${lokasi(d)}: ${d.dari} -> ${d.ke}`);
      }
      if (siap.belumDicek.length) {
        lap.tulis("");
        lap.tulis("Belum dicek dengan pelanggan (dimuat; berikan ke pemilik):");
        const per = new Map();
        for (const b of siap.belumDicek) per.set(b.kode, [...(per.get(b.kode) ?? []), b]);
        for (const [k, v] of per) lap.tulis(`  ${k}: ${v.map((b) => `${b.nomor} (${lokasi({ lembar: LEMBAR_PIUTANG, baris: b.baris })}) ${tampilRupiah(b.jumlah)}`).join("; ")}`);
      }
      if (siap.kembar.length) {
        lap.tulis("");
        for (const k of siap.kembar) lap.tulis(`Periksa: pelanggan, Tanggal jual dan Sisa yang sama muncul dua kali di baris ${k.join(", ")} (mungkin benar).`);
      }
    } else {
      const bawaan = a.jumlah === undefined;
      siap = siapkanModal(bawaan ? (await klien.query("SELECT modal_awal_default::text AS m FROM toko WHERE id = $1", [toko.id])).rows[0].m : a.jumlah);
      berkasSha256 = hashModal(toko.kode, siap.jumlah, nomorBatch);
      siap.masalah = [];
      lap.tulis("");
      lap.tulis(`Modal awal (uang kas pembuka): ${tampilRupiah(siap.jumlah)}`);
      lap.tulis(`Sumber jumlah: ${bawaan ? "Modal awal laci di Pengaturan toko (tanpa --jumlah)" : "--jumlah"}`);
    }

    // [Builder decision] Nothing to load is not a load: an empty Piutang awal list makes no call (spec 4.5), and an
    // empty count is refused, because an empty stock batch would mark the store "started" with no stock at all.
    if (jenis === "stok" && !stokNol && siap.masalah.length === 0 && siap.jumlahBaris === 0) {
      siap.masalah.push({ kode: "stok_kosong", lembar: a.hitung, baris: null, skip: false, pesan: "Tidak ada barang dengan jumlah di atas 0 untuk dimuat" });
    }
    cetakMasalah(lap, siap.masalah);
    if (jenis === "piutang_awal" && siap.masalah.length === 0 && siap.jumlahBaris === 0) {
      lap.tulis("");
      lap.tulis(TANDA_TANPA_BARIS);
    } else if (siap.masalah.length > 0) {
      lap.tulis("");
      lap.tulis("Tidak ada panggilan ke database untuk memuat. Perbaiki berkas lalu jalankan lagi.");
      keluar = 1;
    } else {
      const muatan = bangunMuatan({ jenis, nomorBatch, berkasSha256, tanggal, jumlahBaris: siap.jumlahBaris, totalNilai: siap.totalNilai, baris: siap.payloadBaris, catatan });
      lap.tulis("");
      lap.tulis(`Kontrol: jumlah_baris ${muatan.jumlah_baris}, total_nilai ${muatan.total_nilai}, berkas_sha256 ${berkasSha256}`);
      // under the store lock: no batch of this jenis may have come in since the run began (decision 252)
      const periksa = async () => {
        const baru = (await batchToko(klien, toko.id, jenis)).filter((b) => !batchAwal.some((x) => x.id === b.id));
        return baru.length === 0 ? [] : [`Selama alat ini berjalan, muatan ${jenis} lain masuk ke toko ${toko.kode}: batch ${baru.map((b) => b.nomor_batch).join(", ")}. Tidak ada yang dimuat; jalankan lagi supaya pemeriksaannya memakai data terbaru.`];
      };
      const j = await panggilMuat(klien, { uid, tokoId: toko.id, muatan, coba, periksa }).catch((err) => {
        if (err instanceof GalatCommit) return null;
        throw err;
      });
      keadaan.tercatat = !coba && j?.ok === true;
      if (j === null) {
        lap.tulis("");
        lap.tulis(TANDA_TIDAK_DIKETAHUI);
        keluar = KELUAR_TIDAK_DIKETAHUI;
      } else if (j.ditahan) {
        lap.tulis("");
        lap.tulis(`DIHENTIKAN: ${j.ditahan.join(" ")}`);
        keluar = 1;
      } else if (!j.ok) {
        for (const t of uraikanTolakan(j, siap.peta)) lap.tulis(t);
        keluar = 1;
      } else {
        const b = j.data?.batch ?? {};
        lap.tulis(`Database: ${coba ? "akan menerima" : "menerima"} batch ${b.nomor_batch ?? nomorBatch}: ${dua(b.jumlah_baris ?? 0)}, total nilai ${tampilRupiah(BigInt(b.total_nilai ?? 0))}${b.total_qty != null ? `, total jumlah ${tampilQty(milliDariTeks(String(b.total_qty)))}` : ""}`);
        for (const p of j.peringatan ?? []) lap.tulis(`  Peringatan ${p.kode}: ${p.pesan ?? ""}`);
        if (coba) {
          lap.tulis("SIMULASI SELESAI: database membatalkan semuanya, tidak ada yang tertulis. Tambahkan --muat untuk memuat sungguhan.");
        } else {
          lap.tulis(`SELESAI: batch ${b.nomor_batch ?? nomorBatch} dimuat. Cocokkan totalnya (11.2 langkah 5.3) sebelum nota pertama.`);
        }
      }
    }
  } finally {
    await tutup().catch(() => {}); // [rev 3.56] a connection that breaks while closing changes nothing any more
  }
  const teksLap = lap.toString();
  console.log(teksLap);
  try {
    if (a.laporan) fs.writeFileSync(a.laporan, `${teksLap}\n`);
  } catch (err) {
    if (keluar !== KELUAR_TIDAK_DIKETAHUI) throw err; // that outcome matters more than its report file
    console.error(`muat-saldo-awal: ${satuBaris(err instanceof Error ? err.message : err)}`);
  }
  return keluar;
}

if (adalahSkripUtama(import.meta.url)) {
  const keadaan = { tercatat: false };
  utama(process.argv.slice(2), keadaan).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`muat-saldo-awal: ${satuBaris(err instanceof Error ? err.message : err)}`);
      if (keadaan.tercatat) console.log(TANDA_SUDAH_DIMUAT);
      process.exit(keadaan.tercatat ? KELUAR_SUDAH_DIMUAT : 1);
    },
  );
}
