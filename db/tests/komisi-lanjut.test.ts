// [rev 3.53] The K1 follow-ups (spec 4.5 simpan_proyek, 5.3 step 14, 8.3 VPajakKasir; decisions 389-397): a project edit
// does not hold up a sale naming the project (FOR NO KEY UPDATE); the till's read of the tax facts (VPajakKasir, so a
// plain kasir computes a PKP commission); the commission on a paper nota, on a twin (kembaran) cart, and on a manual
// price of a unit that has no price row. Every name here is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import {
  BRG, CV, KASIR, type OpsiAksi, PEMILIK, PLG1, SJ, TOKO2, W0, W1, aksi, aksiOk, isiUji, kunciBaru,
} from "./isi-uji.ts";
import { isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { bacaView, mintaSetuju, muatOk, muatanStok } from "./saldo-bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
let db: DbUji;
let k: pg.Client;
const o1: OpsiAksi = { waktu: W1 };
/** 2027-02-03 10:00 WIB: both stores sell (store 2 from 2027-02-01, not PKP) */
const W2 = "2027-02-03T03:00:00.000Z";
let PRY = "";
const trip = (qty: string) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty });

beforeAll(async () => {
  db = await isiUji("komisi_lanjut");
  k = db.klien;
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, { waktu: W0 });
  await isiStok(k, CV, BRG.trip, "200", 80000);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { waktu: "2027-01-05T01:00:00.000Z" });
  PRY = (await aksiOk(k, KASIR, CV, "simpan_proyek", { versi: 1, proyek: { id: null, nama: "Rumah Uji Kenanga", tukang_id: PLG1 } }, o1))
    .data.proyek.id;
});
afterAll(async () => {
  await db?.tutup();
});

describe("A1: a project edit does not hold up a sale naming the project", () => {
  it("with an uncommitted simpan_proyek edit of P open on a second connection, a simpan_nota naming P is saved", async () => {
    const k2 = await db.bukaLagi();
    try {
      await k2.query("BEGIN");
      const e = await aksi(k2, KASIR, CV, "simpan_proyek", { versi: 1, proyek: { id: PRY, alamat: "Jl. Uji Kenanga 9" } }, o1);
      expect(e.ok, JSON.stringify(e)).toBe(true);
      await k.query("SET statement_timeout = 3000");
      try {
        const j = await simpanNota(k, KASIR, CV, { baris: [trip("1")], proyek_id: PRY, komisi: { penerima_id: PLG1, jumlah: 4505 } }, o1);
        expect(j.ok, JSON.stringify(j)).toBe(true);
        expect(j.data.nota.proyek_id).toBe(PRY);
      } finally {
        await k.query("RESET statement_timeout");
      }
    } finally {
      await k2.query("ROLLBACK").catch(() => undefined);
      await k2.end();
    }
  });
});

describe("A2: VPajakKasir, the tax facts of the till", () => {
  it("one row per tax settings row of the store, with exactly the columns the till needs, in PengaturanPajakToko's order", async () => {
    await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-03-01", pkp: true, komisi_tarif_bp: 600 }, { waktu: W0 });
    const v = await bacaView(k, "VPajakKasir", "toko_id = $1 ORDER BY berlaku_mulai, dibuat_pada", [CV]);
    const t = await k.query(`SELECT toko_id, berlaku_mulai, dibuat_pada, pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut,
      komisi_selisih_penuh, komisi_dasar_persen, komisi_tarif_bp FROM pengaturan_pajak WHERE toko_id = $1 ORDER BY berlaku_mulai, dibuat_pada`, [CV]);
    expect(t.rows.length).toBeGreaterThanOrEqual(2);
    expect(v.map((x) => [x.berlaku_mulai, x.komisi_tarif_bp])).toEqual(t.rows.map((x) => [x.berlaku_mulai, x.komisi_tarif_bp]));
    expect(Object.keys(v[0]!).sort()).toEqual(["aturan_pembulatan", "berlaku_mulai", "dibuat_pada", "dpp_pembilang", "dpp_penyebut",
      "komisi_dasar_persen", "komisi_selisih_penuh", "komisi_tarif_bp", "pkp", "tarif_ppn_bp", "toko_id"]);
    expect(v.at(-1)).toMatchObject({ komisi_tarif_bp: 600, komisi_dasar_persen: 50, pkp: true });
    // the other store's rows are its own
    const dua = await bacaView(k, "VPajakKasir", "toko_id = $1", [TOKO2]);
    expect(dua.length).toBeGreaterThan(0);
    expect(dua.every((x) => x.toko_id === TOKO2)).toBe(true);
  });
});

describe("A3: the commission on a paper nota, a twin cart and a unit with no price", () => {
  it("a paper nota (simpan_nota_kertas) carries its project and commission; a wrong amount is KOMISI_BERUBAH", async () => {
    const om = { waktu: "2027-01-05T03:10:00.000Z" };
    const nota = (total: number, jumlah: number) => {
      const { versi: _v, ...isi } = muatanNota({ baris: [trip("1")], proyek_id: PRY, komisi: { penerima_id: PLG1, jumlah } }, total);
      return isi;
    };
    const kirim = async (jumlah: number) => {
      const kunci = kunciBaru();
      const s = await mintaSetuju(k, KASIR, CV, "nota_kertas", { total_tampil: 120000, nomor_kertas: "KK-77", tanggal_kertas: "2027-01-04",
        kunci_perangkat: kunci, pelanggan_id: null }, om);
      return aksi(k, KASIR, CV, "simpan_nota_kertas", { versi: 1, nomor_kertas: "KK-77", tanggal_kertas: "2027-01-04", persetujuan_id: s,
        nota: nota(120000, jumlah) }, { ...om, kunci });
    };
    const salah = await kirim(4000);
    expect([salah.kode, salah.rincian]).toEqual(["KOMISI_BERUBAH", { komisi: 4505, selisih: 5000 }]);
    const j = await kirim(4505);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ asal: "kertas", proyek_id: PRY, komisi: { penerima_id: PLG1, jumlah: 4505 } });
    const r = await k.query("SELECT komisi_penerima_id, komisi_jumlah::int, proyek_id FROM nota WHERE id = $1", [j.data.nota.id]);
    expect(r.rows[0]).toEqual({ komisi_penerima_id: PLG1, komisi_jumlah: 4505, proyek_id: PRY });
  });

  it("a twin cart (X of store 2 emptied, the rest from its twin Y in the CV): each part's commission at its own store's prices", async () => {
    const o = { waktu: W0 };
    const buat = async (toko: string, kode: string, lain: J = {}) => {
      const j = await aksiOk(k, PEMILIK, toko, "simpan_barang", { versi: 1, barang: { id: null, kode, nama: `Barang Kembar Komisi ${kode}`,
        kategori: "Uji Kembar", satuan_dasar: "lembar", qty_pecahan_boleh: false, ...lain }, satuan: [{ satuan: "lembar", isi: "1" }] }, o);
      return { id: j.data.barang.id as string, sj: (j.data.satuan as J[])[0]!.id as string };
    };
    const y = await buat(CV, "KKM-Y");
    const x = await buat(TOKO2, "KKM-X", { kembaran_kode: "KKM-Y" });
    await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: y.sj, tingkat: "standar", harga: 133000 },
      { satuan_jual_id: y.sj, tingkat: "tukang", harga: 130000 }] }, o);
    await aksiOk(k, PEMILIK, TOKO2, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: x.sj, tingkat: "standar", harga: 130000 },
      { satuan_jual_id: x.sj, tingkat: "tukang", harga: 128000 }] }, o);
    await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, tingkat_harga: "tukang",
      tempo_boleh: false, limit_tempo: 0, lama_tempo_hari: null }, o);
    await muatOk(k, CV, muatanStok([{ kode: "KKM-Y", qty: "10", biaya: 100000 }]));
    await muatOk(k, TOKO2, muatanStok([{ kode: "KKM-X", qty: "2", biaya: 90000 }]));
    await aksiOk(k, KASIR, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 100000 }, { waktu: "2027-02-03T01:00:00.000Z" });
    const bagian = (toko: string, b: { id: string; sj: string }, qty: string, total: number, jumlah: number) => {
      const { versi: _v, ...isi } = muatanNota({ baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty }], bayar: "transfer",
        komisi: { penerima_id: PLG1, jumlah } }, total);
      return { toko_id: toko, ...isi };
    };
    // Y: 133,000 − 130,000 = 3,000 on a PKP store -> 2,703 (without its PPN); X: 2 × (130,000 − 128,000) = 4,000, not PKP
    const m = { versi: 1, keranjang_id: randomUUID(), bagian: [bagian(TOKO2, x, "2", 260000, 4000), bagian(CV, y, "1", 133000, 2703)] };
    const j = await aksi(k, KASIR, CV, "simpan_keranjang", m, { waktu: W2 });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((j.data.nota as J[]).map((n) => [n.toko_id, n.komisi]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([
      [CV, { penerima_id: PLG1, jumlah: 2703 }], [TOKO2, { penerima_id: PLG1, jumlah: 4000 }]]);
  });

  it("a selling unit with no price row at all, sold at a manual price: that line gives no difference", async () => {
    const j0 = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: null, kode: "KKM-TANPA", nama: "Lem Uji Tanpa Harga",
      kategori: "Uji", satuan_dasar: "kaleng", qty_pecahan_boleh: false }, satuan: [{ satuan: "kaleng", isi: "1" }] }, { waktu: W0 });
    const sj = (j0.data.satuan as J[])[0]!.id as string;
    expect((await k.query("SELECT count(*)::int AS n FROM harga WHERE satuan_jual_id = $1", [sj])).rows[0].n).toBe(0);
    await muatOk(k, CV, muatanStok([{ kode: "KKM-TANPA", qty: "5", biaya: 20000 }]));
    const lem = { barang_id: j0.data.barang.id as string, satuan_jual_id: sj, qty: "1", harga_manual: { harga: 50000 } };
    // the manual line alone: no difference, so no commission
    const nol = await simpanNota(k, KASIR, CV, { baris: [lem], komisi: { penerima_id: PLG1, jumlah: 1 } }, o1);
    expect([nol.kode, nol.rincian]).toEqual(["KOMISI_BERUBAH", { komisi: 0, selisih: 0 }]);
    // with a priced line: the commission is that line's only (4,505)
    const j = await simpanNota(k, KASIR, CV, { baris: [trip("1"), lem], komisi: { penerima_id: PLG1, jumlah: 4505 } }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.komisi).toEqual({ penerima_id: PLG1, jumlah: 4505 });
  });
});
