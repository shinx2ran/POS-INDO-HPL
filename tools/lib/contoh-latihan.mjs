// Sample data for the practice ("latihan") database, so the owner can try selling right after the first sign-in.
// Everything here is INVENTED: item and customer names start with "Contoh", codes are CTH-/CTD-/CTP-, and the
// tax number is made of obviously fake digits. Nothing real may ever be added to this file.
//
// Every write is an action sent through jalankan_aksi_pipa (jalur T), as the owner; no table is written directly.
// All actions used accept jalur T: simpan_barang, ubah_harga, simpan_pelanggan, simpan_syarat_pelanggan,
// tambah_pengaturan_pajak, simpan_toko (A, B, C, T) and muat_saldo_awal (T only).
// The whole load runs in one transaction: a refusal rolls everything back, so a failed run leaves nothing behind
// and can be run again.
import crypto from "node:crypto";

/**
 * CV items: [code number, name, category, base unit, second unit {satuan, isi, harga: its Standar price}, thickness mm or
 * null, Standar price per base unit, cost per base unit, OLD stock quantity in TOKO2 (whole base units) or null].
 *
 * [Builder decision, owner 13 Dec 2026] The sample follows the real start (release guide, "Old stock and the twin
 * items"; spec decisions 303 to 306 and 326): the CV gets NO stock quantity (its stock comes in through purchases
 * with a faktur pajak), but it does get an EMPTY stock batch (0 rows), because purchases, stock adjustments and
 * counts are refused (STOK_AWAL_BELUM_DIMUAT) until the store has a stock batch. The goods on the shelves are the
 * owner's personal old stock, loaded in TOKO2 as a twin item CTH-nnn-P that names the CV item CTH-nnn (kembaran_kode). The till sells the -P item first; the CV item is refused
 * (KEMBARAN_MASIH_ADA) until that old stock is gone. Items with null have no old stock: the CV sells them only after
 * a purchase. Item 2 has a small old stock (3) so the switch-over can be practised at once.
 */
const BARANG = [
  [1, "Contoh Triplek 9 mm", "Triplek", "lembar", { satuan: "ikat", isi: 10, harga: 1_300_000 }, 9, 135_000, 105_000, 80],
  [2, "Contoh Triplek 12 mm", "Triplek", "lembar", { satuan: "ikat", isi: 10, harga: 1_720_000 }, 12, 178_000, 140_000, 3],
  [3, "Contoh HPL Motif Kayu", "HPL", "lembar", { satuan: "ikat", isi: 10, harga: 2_250_000 }, 1, 235_000, 178_000, 40],
  [4, "Contoh HPL Putih Polos", "HPL", "lembar", { satuan: "ikat", isi: 10, harga: 1_900_000 }, 1, 198_000, 150_000, 40],
  [5, "Contoh Lem Kayu 1 kg", "Lem", "kaleng", { satuan: "dus", isi: 12, harga: 440_000 }, null, 38_000, 29_000, 48],
  [6, "Contoh Lem Kuning 650 g", "Lem", "kaleng", { satuan: "dus", isi: 24, harga: 720_000 }, null, 32_000, 24_000, 72],
  [7, "Contoh Sekrup 1 inci", "Sekrup", "pak", { satuan: "dus", isi: 20, harga: 230_000 }, null, 12_000, 8_500, 100],
  [8, "Contoh Sekrup 2 inci", "Sekrup", "pak", { satuan: "dus", isi: 20, harga: 290_000 }, null, 15_000, 10_500, 100],
  [9, "Contoh Cat Tembok Putih 5 kg", "Cat", "kaleng", { satuan: "dus", isi: 4, harga: 520_000 }, null, 135_000, 105_000, 24],
  [10, "Contoh Cat Kayu Natural 1 kg", "Cat", "kaleng", { satuan: "dus", isi: 6, harga: 375_000 }, null, 65_000, 49_000, 36],
  [11, "Contoh Edging PVC 22 mm", "Edging", "meter", { satuan: "rol", isi: 100, harga: 320_000 }, null, 3_500, 2_500, null],
  [12, "Contoh Edging PVC 45 mm", "Edging", "meter", { satuan: "rol", isi: 50, harga: 260_000 }, null, 5_500, 3_900, null],
];

/** Items only TOKO2 sells (one row, code CTD-nnn, no twin), same columns; the last one is their opening stock. */
const BARANG_TOKO2 = [
  [1, "Contoh Paku 5 cm", "Paku", "kg", { satuan: "dus", isi: 20, harga: 400_000 }, null, 22_000, 16_000, 60],
  [2, "Contoh Amplas No. 240", "Amplas", "lembar", { satuan: "pak", isi: 50, harga: 120_000 }, null, 3_000, 1_800, 200],
];

/** Customers (global rows). `syarat` lists the per-store terms to save: [store, terms]. */
const PELANGGAN = [
  { kode: "CTP-001", nama: "Contoh Pembeli Harian", jenis: "langganan", orang_badan: "orang_pribadi", syarat: [] },
  { kode: "CTP-002", nama: "Contoh CV Bangun Jaya", jenis: "kontraktor", orang_badan: "badan", telepon: "081200000002",
    syarat: [["CV", { tingkat_harga: "langganan", tempo_boleh: true, limit_tempo: 10_000_000, lama_tempo_hari: 30 }]] },
  // 9999999999999999 is an invented 16-digit number, not a real NPWP.
  { kode: "CTP-003", nama: "Contoh PT Mebel Nusantara", jenis: "langganan", orang_badan: "badan", jenis_identitas: "npwp",
    nomor_identitas: "9999999999999999", alamat: "Jl. Contoh Raya No. 1, Kota Contoh", syarat: [] },
  { kode: "CTP-004", nama: "Contoh Tukang Budi", jenis: "tukang", orang_badan: "orang_pribadi", telepon: "081200000004",
    syarat: [["CV", { tingkat_harga: "tukang", tempo_boleh: false }], ["TOKO2", { tingkat_harga: "tukang", tempo_boleh: false }]] },
];

const BATCH = "CONTOH-1";
const PKP_DARI = "2026-12-01";
const bulat500 = (x) => Math.round(x / 500) * 500;

/** Sends one action through jalur T and throws unless the envelope answer is ok. */
async function panggil(klien, aksi, uid, tokoId, muatan) {
  const r = await klien.query("SELECT jalankan_aksi_pipa($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j",
    [aksi, uid, tokoId, crypto.randomUUID(), JSON.stringify(muatan)]);
  const j = r.rows[0]?.j;
  if (!j || j.ok !== true) {
    throw new Error(`${aksi}: ${j?.kode ?? "no answer"} ${JSON.stringify(j?.rincian ?? null)}`);
  }
  return j;
}

/**
 * [owner 13 Dec 2026] The practice settings without any sample item (--tanpa-contoh: the owner practises with their own
 * item file): the CV is PKP and TOKO2 is not, from 2026-12-01 or today if later, and TOKO2's Stok minus is Blokir (the
 * release guide's setting before the first sale). Safe to run again: a store that has a tax row gets no second one.
 * @param {import("pg").Client} klien
 * @param {{ uid: string, toko: { CV: string, TOKO2: string } }} o
 * @returns {Promise<{ pajak: number }>} how many tax rows were added
 */
export async function aturDasarLatihan(klien, { uid, toko }) {
  const { CV, TOKO2 } = toko;
  await klien.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  try {
    const hariIni = (await klien.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
    const berlakuMulai = hariIni > PKP_DARI ? hariIni : PKP_DARI;
    let pajak = 0;
    for (const [tokoId, pkp] of [[CV, true], [TOKO2, false]]) {
      if ((await klien.query("SELECT 1 FROM pengaturan_pajak WHERE toko_id = $1 LIMIT 1", [tokoId])).rowCount > 0) continue;
      await panggil(klien, "tambah_pengaturan_pajak", uid, tokoId, { versi: 1, berlaku_mulai: berlakuMulai, pkp });
      pajak++;
    }
    await panggil(klien, "simpan_toko", uid, TOKO2, { versi: 1, stok_minus: "blokir" });
    await klien.query("COMMIT");
    return { pajak };
  } catch (e) {
    await klien.query("ROLLBACK").catch(() => {});
    throw e;
  }
}

/**
 * Loads the sample set once into an empty practice database. Does nothing (returns `{ dilewati: true }`) when the
 * database already has any item.
 * @param {import("pg").Client} klien a connected client in the owner role
 * @param {{ uid: string, toko: { CV: string, TOKO2: string } }} o the owner's uid and the two store ids
 * @returns {Promise<{ dilewati: true } | { dilewati: false, barang: number, pelanggan: number, stok: number }>}
 *   barang counts items over both stores (12 CV, 10 old-stock twins and 2 own items in TOKO2); stok counts the TOKO2 opening-stock rows (the CV's empty batch adds none)
 */
export async function muatContoh(klien, { uid, toko }) {
  if ((await klien.query("SELECT 1 FROM barang LIMIT 1")).rowCount > 0) return { dilewati: true };
  const { CV, TOKO2 } = toko;

  await klien.query("BEGIN ISOLATION LEVEL READ COMMITTED");
  try {
    // A tax row cannot be dated before today (TANGGAL_BERLAKU_LAMPAU), so the CV is PKP from 2026-12-01 or from today, if later.
    const hariIni = (await klien.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
    const berlakuMulai = hariIni > PKP_DARI ? hariIni : PKP_DARI;

    await panggil(klien, "tambah_pengaturan_pajak", uid, CV, { versi: 1, berlaku_mulai: berlakuMulai, pkp: true });
    await panggil(klien, "tambah_pengaturan_pajak", uid, TOKO2, { versi: 1, berlaku_mulai: berlakuMulai, pkp: false });
    // the release guide: before the first sale, TOKO2's Stok minus is Blokir, so old stock never goes below zero
    await panggil(klien, "simpan_toko", uid, TOKO2, { versi: 1, stok_minus: "blokir" });

    /** Saves one item with its two units and returns its three price tiers on both units. */
    const simpan = async (tokoId, kode, [, nama, kategori, dasar, kedua, tebal, hargaDasar], kembaran) => {
      const barang = { id: null, kode, nama, kategori, satuan_dasar: dasar };
      if (tebal !== null) Object.assign(barang, { tebal_mm: tebal, ukuran_lembar: "122 x 244 cm" });
      if (kembaran) barang.kembaran_kode = kembaran;
      const j = await panggil(klien, "simpan_barang", uid, tokoId, { versi: 1, barang,
        satuan: [{ id: null, satuan: dasar, isi: "1" }, { id: null, satuan: kedua.satuan, isi: String(kedua.isi) }] });
      const idSatuan = (s) => j.data.satuan.find((x) => x.satuan === s).id;
      const harga = [];
      for (const [satuan, standar] of [[dasar, hargaDasar], [kedua.satuan, kedua.harga]]) {
        harga.push({ satuan_jual_id: idSatuan(satuan), tingkat: "standar", harga: standar },
          { satuan_jual_id: idSatuan(satuan), tingkat: "tukang", harga: bulat500(standar * 0.96) },
          { satuan_jual_id: idSatuan(satuan), tingkat: "langganan", harga: bulat500(standar * 0.93) });
      }
      return harga;
    };
    const kodeDari = (awalan, no) => `${awalan}-${String(no).padStart(3, "0")}`;

    // The CV: every item, with prices, and an empty stock batch (0 rows, no stock) that marks its opening stock as loaded.
    const hargaCv = [];
    for (const b of BARANG) hargaCv.push(...await simpan(CV, kodeDari("CTH", b[0]), b, null));
    await panggil(klien, "ubah_harga", uid, CV, { versi: 1, harga: hargaCv });
    await panggil(klien, "muat_saldo_awal", uid, CV, { versi: 1, jenis: "stok", nomor_batch: BATCH,
      berkas_sha256: crypto.createHash("sha256").update(`contoh-latihan:CV:${BATCH}`).digest("hex"),
      tanggal: hariIni, jumlah_baris: 0, total_nilai: 0, baris: [] });

    // TOKO2: the old-stock twins (CTH-nnn-P, naming the CV item), then its own items; one opening-stock batch.
    const hargaT2 = [];
    const baris = [];
    let nilai = 0;
    const tambahStok = (kode, qty, biaya) => {
      baris.push({ no: baris.length + 1, kode_barang: kode, qty: String(qty), biaya_satuan: biaya });
      nilai += qty * biaya;
    };
    for (const b of BARANG) {
      const lama = b[8];
      if (lama === null) continue;
      const kode = `${kodeDari("CTH", b[0])}-P`;
      hargaT2.push(...await simpan(TOKO2, kode, b, kodeDari("CTH", b[0])));
      tambahStok(kode, lama, b[7]);
    }
    for (const b of BARANG_TOKO2) {
      const kode = kodeDari("CTD", b[0]);
      hargaT2.push(...await simpan(TOKO2, kode, b, null));
      tambahStok(kode, b[8], b[7]);
    }
    await panggil(klien, "ubah_harga", uid, TOKO2, { versi: 1, harga: hargaT2 });
    await panggil(klien, "muat_saldo_awal", uid, TOKO2, { versi: 1, jenis: "stok", nomor_batch: BATCH,
      berkas_sha256: crypto.createHash("sha256").update(`contoh-latihan:TOKO2:${BATCH}`).digest("hex"),
      tanggal: hariIni, jumlah_baris: baris.length, total_nilai: nilai, baris });
    const jumlahBarang = BARANG.length + baris.length;
    const jumlahStok = baris.length;

    const idToko = { CV, TOKO2 };
    for (const p of PELANGGAN) {
      const { syarat, ...pelanggan } = p;
      const j = await panggil(klien, "simpan_pelanggan", uid, CV, { versi: 1, pelanggan: { id: null, ...pelanggan } });
      for (const [kodeToko, s] of syarat) {
        await panggil(klien, "simpan_syarat_pelanggan", uid, idToko[kodeToko], { versi: 1, pelanggan_id: j.data.pelanggan.id, ...s });
      }
    }
    await klien.query("COMMIT");
    return { dilewati: false, barang: jumlahBarang, pelanggan: PELANGGAN.length, stok: jumlahStok };
  } catch (e) {
    await klien.query("ROLLBACK").catch(() => {});
    throw e;
  }
}
