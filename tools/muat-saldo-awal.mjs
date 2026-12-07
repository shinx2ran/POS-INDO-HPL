#!/usr/bin/env node
// The opening-load tool (spec 4.5 "Opening load", 11.2 step 5): reads the owner's files, checks every row,
// builds the muat_saldo_awal batch with its control totals and loads it through jalankan_aksi_pipa (jalur T).
//
// DRY RUN BY DEFAULT: without --muat nothing is written. The tool prints what it would load and runs the
// action inside a transaction that is rolled back, so the database's own checks show too (--coba says the
// same thing out loud, as spec 11.2 words it). Only --muat loads for real.
//
//   node tools/muat-saldo-awal.mjs stok --toko CV --hitung hitung-31-des.xlsx --barang templat-barang.xlsx [--muat]
//   node tools/muat-saldo-awal.mjs piutang_awal --toko CV --pelanggan templat-pelanggan.xlsx [--muat]
//   node tools/muat-saldo-awal.mjs modal_awal --toko CV --jumlah 500000 [--muat]
//
//   common:  --nomor-batch <n>        default <KODE>-STOK-<n> / -PIUTANG-<n> / -MODAL-<n>, the next free one
//            --tanggal <YYYY-MM-DD>   the batch date, default today (WIB); every row is dated before it
//            --uid <uid>              the owner's user id; default the store's only active pemilik
//            --lanjut-tanpa <file>    row numbers to go on WITHOUT (they are not loaded)
//            --laporan <file>         also write the report to a file
//   stok:    --stok-tambahan          the store already has an opening stock load; load this one ON TOP of it (a re-saved
//                                     count file must NOT be loaded again: that doubles the stock)
//   piutang_awal: --muat-juga <file>  rows of customers who already have Piutang awal, confirmed as separate debts
//                 --hari-jual-pertama <date>  due date of a row without one (default CV 2027-01-03, TOKO2 2027-02-01)
//   connection (as terapkan-sql): --url <pg url> [--peran <role>] [--lingkungan lokal|latihan]
//            --cloud --lingkungan latihan|produksi [--instance ...] [--pengguna ...]
//
// Exit code 0: nothing wrong (and, with --muat, loaded). 1: a problem in the files, a refusal, or bad options.
import { parseArgs } from "node:util";
import fs from "node:fs";
import { adalahSkripUtama } from "./lib/koneksi.mjs";
import { bukaSesuaiLingkungan, periksaPilihan } from "./lib/lingkungan.mjs";
import {
  HARI_JUAL_PERTAMA, Laporan, stokAwalAda, LEMBAR_HARGA, LEMBAR_PIUTANG, bacaDaftarBaris, bangunMuatan, cariPemilik, cariToko, dua, hashBerkas, hashModal,
  lokasi, nomorBatchBerikut, panggilMuat, siapkanModal, siapkanPiutang, siapkanStok, uraikanTolakan,
} from "./lib/saldo-awal.mjs";
import { hariIniWib, milliDariTeks, tampilQty, tampilRupiah, tanggalSah } from "./lib/angka.mjs";
import { waktuSekarang } from "./lib/rilis.mjs";

const JENIS = ["stok", "piutang_awal", "modal_awal"];

const OPSI = {
  toko: { type: "string" },
  hitung: { type: "string" },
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
}

async function utama(argv) {
  const { values: a, positionals } = parseArgs({ args: argv, options: OPSI, allowPositionals: true, strict: true });
  const jenis = positionals[0];
  if (positionals.length !== 1 || !JENIS.includes(jenis)) {
    throw new Error(`usage: node tools/muat-saldo-awal.mjs <${JENIS.join("|")}> --toko <CV|TOKO2> [options] (see the top of tools/muat-saldo-awal.mjs)`);
  }
  if (!a.toko) throw new Error("--toko is needed (the store's Kode, CV or TOKO2)");
  if (a.coba && a.muat) throw new Error("--coba (dry run) and --muat (load for real) exclude each other");
  const coba = !a.muat;
  const tanggal = a.tanggal ?? hariIniWib(waktuSekarang());
  if (!tanggalSah(tanggal)) throw new Error("--tanggal must be a date written YYYY-MM-DD");
  if (a["nomor-batch"] !== undefined && !/^.{1,40}$/.test(a["nomor-batch"].trim())) throw new Error("--nomor-batch must be 1 to 40 characters");
  if (a["hari-jual-pertama"] !== undefined && !tanggalSah(a["hari-jual-pertama"])) throw new Error("--hari-jual-pertama must be a date written YYYY-MM-DD");
  // the files each jenis needs, checked before any connection
  const butuh = { stok: ["hitung", "barang"], piutang_awal: ["pelanggan"], modal_awal: ["jumlah"] }[jenis];
  for (const k of butuh) if (!a[k]) throw new Error(`${jenis} needs --${k}`);
  for (const k of ["hitung", "barang", "pelanggan"]) {
    if (a[k] && !fs.existsSync(a[k])) throw new Error(`--${k}: file not found: ${a[k]}`);
  }
  periksaPilihan(a, { urlBolehLatihan: true });
  const lanjutTanpa = bacaDaftarBaris(a["lanjut-tanpa"]);
  const muatJuga = bacaDaftarBaris(a["muat-juga"]);

  const { klien, tutup, label, lingkungan } = await bukaSesuaiLingkungan(a, { urlBolehLatihan: true });
  const lap = new Laporan();
  let keluar = 0;
  try {
    const toko = await cariToko(klien, a.toko);
    const uid = await cariPemilik(klien, toko.id, a.uid);
    const nomorBatch = a["nomor-batch"]?.trim() || (await nomorBatchBerikut(klien, toko.id, toko.kode, jenis));
    lap.tulis(`Muat saldo awal: ${jenis} - toko ${toko.kode} (${toko.nama}) - ${lingkungan} (${label})`);
    lap.tulis(`Mode: ${coba ? "SIMULASI (dry run): tidak ada yang ditulis" : "MUAT SUNGGUHAN"}`);
    lap.tulis(`Nomor batch: ${nomorBatch}   Tanggal muatan: ${tanggal}   Dijalankan sebagai: ${uid}`);

    let siap;
    let berkasSha256;
    if (jenis === "stok") {
      siap = await siapkanStok(klien, { toko, hitung: a.hitung, barang: a.barang, lanjutTanpa });
      berkasSha256 = hashBerkas("stok", [a.hitung, a.barang]);
      lap.tulis(`Berkas: ${a.hitung} (hitungan), ${a.barang} (Harga modal, lembar "${LEMBAR_HARGA}")`);
      lap.tulis("");
      lap.tulis(`Lembar dibaca: ${siap.lembarDibaca.map((l) => `${l.nama} (${l.baris} baris)`).join(", ")}`);
      lap.tulis(`Baris hitungan dibaca: ${siap.jumlahBarisHitung}${siap.dilewati.length ? `   dilewati (--lanjut-tanpa): ${siap.dilewati.length}` : ""}`);
      lap.tulis(`${siap.masalah.length ? "Barang yang lolos pemeriksaan (belum dimuat, ada masalah)" : "Barang yang akan dimuat"}: ${siap.jumlahBaris}   Jumlah total (satuan dasar): ${tampilQty(siap.totalQty)}`);
      lap.tulis(`Nilai total stok (jumlah x Harga modal per satuan dasar): ${tampilRupiah(siap.totalNilai)}`);
      if (siap.nol.length) lap.tulis(`Dihitung 0, tidak dimuat (${siap.nol.length}): ${siap.nol.join(", ")}`);
      const ada = await stokAwalAda(klien, toko.id);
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
        }
      }
      if (siap.modalNol.length) lap.tulis(`Harga modal 0 (dimuat dengan biaya Rp 0; periksa) (${siap.modalNol.length}): ${siap.modalNol.join(", ")}`);
    } else if (jenis === "piutang_awal") {
      const hari = a["hari-jual-pertama"] ?? HARI_JUAL_PERTAMA[toko.kode];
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
      if (siap.bukanDimuat.length) {
        lap.tulis("");
        lap.tulis("TIDAK DIMUAT di toko mana pun - utang 2026 atas Toko kedua (tulis ulang di bawah CV, lalu muat sebagai batch CV):");
        for (const b of siap.bukanDimuat) lap.tulis(`  ${lokasi(b)}: ${b.kode} tanggal ${b.tanggal} Rp ${b.jumlah}`);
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
      siap = siapkanModal(a.jumlah);
      berkasSha256 = hashModal(toko.kode, siap.jumlah, nomorBatch);
      siap.masalah = [];
      lap.tulis("");
      lap.tulis(`Modal awal (uang kas pembuka): ${tampilRupiah(siap.jumlah)}`);
    }

    // [Builder decision] Nothing to load is not a load: an empty Piutang awal list makes no call (spec 4.5), and an
    // empty count is refused, because an empty stock batch would mark the store "started" with no stock at all.
    if (jenis === "stok" && siap.masalah.length === 0 && siap.jumlahBaris === 0) {
      siap.masalah.push({ kode: "stok_kosong", lembar: a.hitung, baris: null, skip: false, pesan: "Tidak ada barang dengan jumlah di atas 0 untuk dimuat" });
    }
    cetakMasalah(lap, siap.masalah);
    if (jenis === "piutang_awal" && siap.masalah.length === 0 && siap.jumlahBaris === 0) {
      lap.tulis("");
      lap.tulis("Tidak ada panggilan ke database: tidak ada baris untuk dimuat.");
    } else if (siap.masalah.length > 0) {
      lap.tulis("");
      lap.tulis("Tidak ada panggilan ke database untuk memuat. Perbaiki berkas lalu jalankan lagi.");
      keluar = 1;
    } else {
      const muatan = bangunMuatan({ jenis, nomorBatch, berkasSha256, tanggal, jumlahBaris: siap.jumlahBaris, totalNilai: siap.totalNilai, baris: siap.payloadBaris });
      lap.tulis("");
      lap.tulis(`Kontrol: jumlah_baris ${muatan.jumlah_baris}, total_nilai ${muatan.total_nilai}, berkas_sha256 ${berkasSha256}`);
      const j = await panggilMuat(klien, { uid, tokoId: toko.id, muatan, coba });
      if (!j.ok) {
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
    await tutup();
  }
  const teksLap = lap.toString();
  console.log(teksLap);
  if (a.laporan) fs.writeFileSync(a.laporan, `${teksLap}\n`);
  return keluar;
}

if (adalahSkripUtama(import.meta.url)) {
  utama(process.argv.slice(2)).then(
    (kode) => process.exit(kode),
    (err) => {
      console.error(`muat-saldo-awal: ${err instanceof Error ? err.message : err}`);
      process.exit(1);
    },
  );
}
