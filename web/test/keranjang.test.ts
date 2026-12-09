// The cart: quantity rule, tiers, total via packages/hitung, approval needs and the simpan_nota payload.
import { describe, expect, it } from "vitest";
import type { BarisKatalog, PelangganToko, Toko } from "../src/data/jenis.ts";
import { dariMuatan, hitungKeranjang, keranjangKosong, muatanNota, periksaPersetujuan, periksaQty, tambahBaris, type Keranjang } from "../src/data/keranjang.ts";
import { MuatanSimpanNota } from "../src/data/muatan.ts";
import { CV, palsuMasuk, satuanDari } from "./bantu.ts";

const kunci = "11111111-1111-4111-8111-111111111111";

async function siap() {
  const a = await palsuMasuk();
  const hpl = await satuanDari(a, CV, "HPL-0001");
  const edg = await satuanDari(a, CV, "EDG-0022", "meter");
  const lemDus = await satuanDari(a, CV, "LEM-0001", "dus");
  const toko = (await a.siapaSaya())!.keanggotaan.find((k) => k.toko.id === CV)!.toko;
  const peta = new Map([hpl, edg, lemDus].map((s) => [s.satuanJualId, s]));
  const sat = (id: string): BarisKatalog | null => peta.get(id) ?? null;
  const andi = (await a.daftarPelanggan(CV, "andi", 5, 0))[0]!;
  return { hpl, edg, lemDus, toko, sat, andi };
}

const dengan = (k: Keranjang, s: BarisKatalog, qty: string): Keranjang => ({ ...k, baris: tambahBaris(k.baris, { barangId: s.barangId, satuanJualId: s.satuanJualId, tokoId: CV, qty }) });

describe("keranjang", () => {
  it("qty: whole for whole items, tenths where allowed", async () => {
    const { hpl, edg, lemDus } = await siap();
    expect(periksaQty("2", hpl)).toBeNull();
    expect(periksaQty("1.5", hpl)).toBe("QTY_HARUS_BULAT");
    expect(periksaQty("2.5", edg)).toBeNull();
    expect(periksaQty("2.55", edg)).toBe("QTY_PECAHAN_TIDAK_VALID");
    expect(periksaQty("1", lemDus)).toBeNull();
    expect(periksaQty("abc", hpl)).toBe("QTY_TIDAK_VALID");
  });

  it("adds the same unit to one line and totals with diskon and ongkir", async () => {
    const { hpl, edg, sat } = await siap();
    let k = dengan(dengan(dengan(keranjangKosong(kunci), hpl, "1"), hpl, "2"), edg, "2.5");
    expect(k.baris).toHaveLength(2);
    expect(k.baris[0]!.qty).toBe("3");
    k = { ...k, diskon: 5_000, ongkir: 50_000 };
    const h = hitungKeranjang(k, sat);
    expect(h.subtotal).toBe(3 * 185_000 + 8_750);
    expect(h.total).toBe(h.subtotal - 5_000 + 50_000);
  });

  it("uses the customer's tier, and a cheaper tier needs an approval", async () => {
    const { hpl, toko, sat, andi } = await siap();
    let k: Keranjang = { ...dengan(keranjangKosong(kunci), hpl, "1"), pelanggan: andi };
    expect(hitungKeranjang(k, sat).total).toBe(178_000);
    k = { ...k, tingkat: "langganan" };
    const h = hitungKeranjang(k, sat);
    expect(h.total).toBe(175_000);
    expect(periksaPersetujuan(k, toko, h, sat).tingkat).toBe(true);
    expect(periksaPersetujuan({ ...k, persetujuanTingkatId: kunci }, toko, h, sat).tingkat).toBe(false);
  });

  it("discount free up to the store's percent, ongkir free up to its limit, tempo needs a customer", async () => {
    const { hpl, toko, sat } = await siap();
    const k = dengan(keranjangKosong(kunci), hpl, "1");
    const t: Toko = { ...toko, batasDiskonBebas: 0, batasDiskonBebasPersen: 10, batasOngkirBebas: 500_000 };
    const p = (x: Keranjang) => periksaPersetujuan(x, t, hitungKeranjang(x, sat), sat);
    expect(p({ ...k, diskon: 18_500 }).diskon).toBe(false);
    expect(p({ ...k, diskon: 18_501 }).diskon).toBe(true);
    expect(p({ ...k, ongkir: 500_000 }).ongkir).toBe(false);
    expect(p({ ...k, ongkir: 500_001 }).ongkir).toBe(true);
    expect(p({ ...k, metode: "tempo" }).tempo).toBe("TEMPO_PERLU_PELANGGAN");
    const lewat: PelangganToko = { ...(await siap()).andi, saldoLewat: 1 };
    expect(p({ ...k, metode: "tempo", pelanggan: lewat }).tempo).toBe("TEMPO_JATUH_TEMPO");
  });

  it("builds a simpan_nota payload that passes the schema, with total_tampil and the cash given", async () => {
    const { hpl, sat } = await siap();
    const k: Keranjang = { ...dengan(keranjangKosong(kunci), hpl, "2"), uangDiterima: 400_000, catatan: "Antar sore" };
    const h = hitungKeranjang(k, sat);
    const m = muatanNota(k, h, { mintaCetak: false, perangkat: "PC kasir" });
    expect(MuatanSimpanNota.safeParse(m).success).toBe(true);
    expect(m.total_tampil).toBe(370_000);
    expect(m.pembayaran).toEqual([{ metode: "tunai", jumlah: 370_000, uang_diterima: 400_000, referensi: null }]);
  });
});

describe("dariMuatan: a typed price of a held line", () => {
  const baris = (hm: unknown) => ({ baris: [{ barang_id: "b1", satuan_jual_id: "s1", qty: "2", harga_manual: hm }] });
  const hargaDari = (hm: unknown) => dariMuatan(baris(hm), kunci, CV).baris[0]!.hargaManual;

  it("keeps harga_manual {harga} (decision 286: no approval); a line without one has none", () => {
    expect(hargaDari({ harga: 90_000 })).toEqual({ harga: 90_000 });
    expect(hargaDari({ harga: 0 })).toEqual({ harga: 0 });
    expect(hargaDari({ harga: 9_000_000_000_000 })).toEqual({ harga: 9_000_000_000_000 });
    expect(hargaDari({ harga: 90_000, persetujuan_id: "x" })).toEqual({ harga: 90_000 });
    expect(hargaDari(null)).toBeNull();
    expect(dariMuatan({ baris: [{ barang_id: "b1", satuan_jual_id: "s1", qty: "2" }] }, kunci, CV).baris[0]!.hargaManual).toBeNull();
  });

  it("anything but a whole price in 0..9.000.000.000.000 becomes no typed price", () => {
    for (const v of [{ harga: -1 }, { harga: 1.5 }, { harga: "95000" }, { harga: 9_000_000_000_001 }, { harga: Number.MAX_SAFE_INTEGER + 1 }, { harga: null }, {}, "95000", 95_000, [95_000], true])
      expect(hargaDari(v), JSON.stringify(v)).toBeNull();
  });
});
