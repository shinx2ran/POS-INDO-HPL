// [rev 3.56] The fake backend's item import answers as _aksi_impor_barang does (db/migrations/0420_aksi_master.sql): the notes on stored units
// that are missing from the file, the reasons of a refused twin in words, and an item's stored Toqoo IDs in the form VKatalog gives them.
// Every item, ID, name and number is invented.
import { beforeEach, describe, expect, it } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, palsuMasuk, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
let a: AdapterPalsu;
beforeEach(async () => { a = await palsuMasuk("pemilik@contoh.test"); });
const impor = (m: M) => a.aksiSekali("impor_barang", CV, kunciBaru(), { versi: 1, batch_impor: "uji", ...m });
const barang = (baris: number, kode: string, o: M = {}): M => ({ baris, a: kode, b: `Barang ${kode}`, d: "HPL", e: "CV", f: "lembar", ...o });
const satuan = (baris: number, kode: string, o: M = {}): M => ({ baris, a: kode, b: "lembar", c: 1, d: 100_000, ...o });

describe("stored units that are missing from the file", () => {
  it("are noted per item in the order of the units, with the row and the code of the file, before the Toqoo notes", async () => {
    expect((await impor({ barang: [barang(2, "P-1"), barang(3, "P-2")], satuan_harga: [satuan(2, "P-1"), satuan(3, "P-1", { b: "dus", c: 12 }), satuan(4, "P-1", { b: "pak", c: 6 }), satuan(5, "P-2")] })).data)
      .toMatchObject({ laporan: { barang_baru: 2, peringatan: [] } });
    const j = await impor({ barang: [barang(7, "p-1"), barang(8, "P-2")], satuan_harga: [satuan(9, "P-1"), satuan(10, "P-2")], toqoo: [{ baris: 4, kode_toqoo: "TAK-ADA", nama_toqoo: "Papan" }] });
    expect((j.data as { laporan: M }).laporan.peringatan).toEqual([
      { lembar: "Satuan & Harga", baris: 7, pesan: 'Satuan "dus" barang p-1 tidak ada di berkas; tidak diubah' },
      { lembar: "Satuan & Harga", baris: 7, pesan: 'Satuan "pak" barang p-1 tidak ada di berkas; tidak diubah' },
      { lembar: "Toqoo", baris: 4, pesan: "ID Toqoo TAK-ADA tidak ada pada barang mana pun; diabaikan" },
    ]);
  });
});

// [rev 3.56] k7M-2, k7M-5
describe("a new base unit", () => {
  const galat = (j: { rincian?: unknown }) => (j.rincian as { baris: M[] }).baris.map((x) => [x.lembar, x.baris, x.kolom, x.kode]);
  const dus = (baris: number, kode: string, c: number, o: M = {}) => satuan(baris, kode, { b: "dus", c, ...o });

  it("is refused without a row for every stored unit, and nothing changes; with every row it loads", async () => {
    await impor({ barang: [barang(2, "D-1", { f: "dus" })], satuan_harga: [dus(2, "D-1", 1)] });
    const j = await impor({ barang: [barang(5, "D-1")], satuan_harga: [satuan(2, "D-1")] });
    expect([j.kode, galat(j)]).toEqual(["IMPOR_ADA_GALAT", [["Barang", 5, "F", "BARIS_TIDAK_VALID"]]]);
    expect((j.rincian as { baris: M[] }).baris[0]!.pesan).toContain("(Satuan dasar berubah: semua satuan tersimpan harus ada di lembar Satuan & Harga)");
    expect(await satuanDari(a, CV, "D-1", "dus")).toMatchObject({ satuanDasar: "dus", isi: "1" });
    expect((await impor({ barang: [barang(5, "D-1")], satuan_harga: [satuan(2, "D-1"), dus(3, "D-1", 12, { ubah_isi: true })] })).ok).toBe(true);
    expect(await satuanDari(a, CV, "D-1", "dus")).toMatchObject({ satuanDasar: "lembar", isi: "12" });
  });

  it("that is stored with another Isi and not in the file is refused as SATUAN_DASAR_WAJIB_ISI_1", async () => {
    await impor({ barang: [barang(2, "D-2")], satuan_harga: [satuan(2, "D-2"), dus(3, "D-2", 6)] });
    const j = await impor({ barang: [barang(2, "D-2", { f: "Dus" })], satuan_harga: [satuan(2, "D-2")] });
    expect([j.kode, galat(j)]).toEqual(["IMPOR_ADA_GALAT", [["Barang", 2, "F", "SATUAN_DASAR_WAJIB_ISI_1"]]]);
    expect(await satuanDari(a, CV, "D-2", "dus")).toMatchObject({ satuanDasar: "lembar", isi: "6" });
  });
});

describe("a refused twin", () => {
  it("gives the reason in words", async () => {
    await impor({
      barang: [barang(2, "K-1"), barang(3, "K-2"), barang(4, "K-1-P", { e: "Toko kedua", o: "K-1" }), barang(5, "K-3-P", { e: "Toko kedua", f: "dus" })],
      satuan_harga: [satuan(2, "K-1"), satuan(3, "K-2"), satuan(4, "K-1-P"), satuan(5, "K-3-P", { b: "dus" })],
    });
    const sebab = async (kode: string, o: M) => {
      const j = await impor({ barang: [barang(2, kode, o)], satuan_harga: [satuan(2, kode)] });
      return (j.rincian as { baris: M[] }).baris.map((x) => [x.kolom, x.kode, x.pesan]);
    };
    const pesan = (s: string) => [["O", "KEMBARAN_TIDAK_VALID", `Barang kembaran tidak valid (${s})`]];
    expect(await sebab("K-2", { o: "TAK-ADA" })).toEqual(pesan("kode tidak ditemukan"));
    expect(await sebab("K-2", { o: "K-2" })).toEqual(pesan("barang itu sendiri"));
    expect(await sebab("K-2", { o: "K-1" })).toEqual(pesan("kembaran harus barang toko lain"));
    expect(await sebab("K-2", { o: "K-3-P" })).toEqual(pesan("satuan dasar atau Boleh dijual pecahan berbeda"));
    expect(await sebab("K-2", { o: "K-1-P" })).toEqual(pesan("salah satu sudah berkembaran"));
    expect(await sebab("K-4-P", { e: "Toko kedua", o: "K-1" })).toEqual(pesan("sudah menjadi kembaran barang lain"));
  });
});

describe("the stored Toqoo IDs of an item", () => {
  it("one per line in the order of the names, and null without one; a moved ID leaves with its name", async () => {
    await impor({ barang: [barang(2, "T-1", { c: "tq-9, TQ-10" }), barang(3, "T-2")], satuan_harga: [satuan(2, "T-1"), satuan(3, "T-2")],
      toqoo: [{ baris: 2, kode_toqoo: "tq-9", nama_toqoo: "Sembilan" }, { baris: 3, kode_toqoo: "TQ-10", nama_toqoo: "Sepuluh" }] });
    const lihat = async () => Promise.all(["T-1", "T-2"].map(async (k) => {
      const b = await satuanDari(a, CV, k);
      return [a.master.kodeToqoo(b.barangId), b.namaToqoo];
    }));
    expect(await lihat()).toEqual([["TQ-10\ntq-9", "Sepuluh\nSembilan"], [null, null]]);
    await impor({ barang: [barang(2, "T-2", { c: "TQ-9" })], satuan_harga: [satuan(2, "T-2")] });
    expect(await lihat()).toEqual([["TQ-10", "Sepuluh"], ["TQ-9", "Sembilan"]]);
  });
});
