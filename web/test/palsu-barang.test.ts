// The fake backend's simpan_barang, ubah_harga and BiayaTerakhirBarang, written to the refusals and the order of the database actions
// (0420_aksi_master.sql), so the screen and its tests can rely on them. Every item, code and number is invented.
import { describe, expect, it } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, SEKARANG, TOKO2, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
async function pemilik() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  return a;
}
const simpan = (a: AdapterPalsu, m: M, toko = CV, kunci = kunciBaru()) => a.aksiSekali("simpan_barang", toko, kunci, { versi: 1, ...m });
const harga = (a: AdapterPalsu, h: M[], toko = CV, kunci = kunciBaru()) => a.aksiSekali("ubah_harga", toko, kunci, { versi: 1, harga: h });
const baru = (kode: string, o: M = {}, satuan: M[] = [{ satuan: "lembar", isi: "1" }]) => ({ barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: "lembar", ...o }, satuan });
const kode = async (a: AdapterPalsu, toko: string, k: string) => (await a.katalogKasir(toko, 5000, 0)).filter((x) => x.kode === k);

describe("simpan_barang on the fake backend", () => {
  it("makes a new item with its units; the answer holds the ids; the catalogue shows it with its brand; a new item is not priced", async () => {
    const a = await pemilik();
    const j = await simpan(a, baru("N-1", { merek: " Merek Uji ", stok_minimum: "4" }, [{ satuan: "Lembar", isi: "1" }, { satuan: "dus", isi: "12" }]));
    expect(j.ok, JSON.stringify(j.rincian)).toBe(true);
    const d = j.data as { barang: { id: string; kode: string }; satuan: { id: string; satuan: string }[] };
    expect(d.barang.kode).toBe("N-1");
    expect(d.satuan.map((s) => s.satuan)).toEqual(["lembar", "dus"]);
    const r = await kode(a, CV, "N-1");
    expect(r.map((x) => [x.satuan, x.isi, x.merek, x.hargaStandar, x.stokMinimum, x.aktif])).toEqual([["lembar", "1", "Merek Uji", null, "4", true], ["dus", "12", "Merek Uji", null, "4", true]]);
    expect(await kode(a, TOKO2, "N-1")).toEqual([]);        // it belongs to the envelope's store only
  });

  it("refuses: a code used (without case, in any store), a new item with no unit, a unit named twice, the base unit with isi other than 1", async () => {
    const a = await pemilik();
    expect((await simpan(a, baru("hpl-0001"))).kode).toBe("KODE_SUDAH_DIPAKAI");
    expect((await simpan(a, baru("cat-0005"), CV)).kode).toBe("KODE_SUDAH_DIPAKAI");
    expect(await simpan(a, baru("N-2", {}, []))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "satuan" } });
    expect(await simpan(a, baru("N-3", {}, [{ satuan: "dus", isi: "1" }, { satuan: "DUS", isi: "2" }]))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { sebab: "ganda" } });
    expect((await simpan(a, baru("N-4", {}, [{ satuan: "lembar", isi: "2" }]))).kode).toBe("SATUAN_DASAR_WAJIB_ISI_1");
    expect(await simpan(a, baru("N-5", { merek: "M".repeat(41) }))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "barang.merek" } });
    expect(await simpan(a, baru("N-6", { stok_minimum: 5 }))).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "barang.stok_minimum" } });
    expect(await kode(a, CV, "N-4")).toEqual([]);           // a refusal writes nothing
  });

  it("an existing item: absent keys keep, merek null or blank clears, merek text replaces; the code cannot change", async () => {
    const a = await pemilik();
    const s = await satuanDari(a, CV, "LEM-0001", "kaleng");
    const id = s.barangId;
    expect(s.merek).toBe("Rekat Jaya");
    expect((await simpan(a, { barang: { id, nama: "Lem Baru" } })).ok).toBe(true);
    expect((await satuanDari(a, CV, "LEM-0001", "kaleng")).merek).toBe("Rekat Jaya");      // absent keeps
    expect((await simpan(a, { barang: { id, merek: null } })).ok).toBe(true);
    expect((await satuanDari(a, CV, "LEM-0001", "kaleng")).merek).toBeNull();
    expect((await simpan(a, { barang: { id, merek: "Lain" } })).ok).toBe(true);
    expect((await simpan(a, { barang: { id, merek: "  " } })).ok).toBe(true);
    expect((await satuanDari(a, CV, "LEM-0001", "kaleng")).merek).toBeNull();               // blank clears
    expect(await simpan(a, { barang: { id, kode: "LEM-9999" } })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "barang.kode", sebab: "tidak_boleh_berubah" } });
    expect((await simpan(a, { barang: { id, kode: " LEM-0001 " } })).ok).toBe(true);        // the same code is fine
    expect((await satuanDari(a, CV, "LEM-0001", "kaleng")).nama).toBe("Lem Baru");
  });

  it("an item of another store, or unknown, is refused; so is a kasir", async () => {
    const a = await pemilik();
    const lain = await satuanDari(a, TOKO2, "CAT-0005");
    expect((await simpan(a, { barang: { id: lain.barangId, nama: "X" } }, CV)).kode).toBe("BARANG_TOKO_LAIN");
    expect((await simpan(a, { barang: { id: "0c0f0000-0000-4000-8000-b0000000ffff", nama: "X" } })).kode).toBe("BARANG_TIDAK_DITEMUKAN");
    const k = new AdapterPalsu({ sekarang: () => SEKARANG });
    await k.masuk("kasir@contoh.test", "sandi123");
    expect((await simpan(k, baru("N-7"))).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await harga(k, [{ satuan_jual_id: lain.satuanJualId, tingkat: "standar", harga: 1 }], TOKO2)).kode).toBe("PERAN_TIDAK_BOLEH");
  });

  it("the base unit cannot change once there is stock (SATUAN_DASAR_TERKUNCI); one with none can", async () => {
    const a = await pemilik();
    const lem = await satuanDari(a, CV, "LEM-0001", "kaleng");
    expect((await simpan(a, { barang: { id: lem.barangId, satuan_dasar: "pak" } })).kode).toBe("SATUAN_DASAR_TERKUNCI");
    const skr = await satuanDari(a, CV, "SKR-0430");
    expect((await simpan(a, { barang: { id: skr.barangId, satuan_dasar: "pak" } }, CV)).ok).toBe(true);
  });

  it("units: an existing one changes its isi and its aktif by id; a new one is added; a wrong id is refused", async () => {
    const a = await pemilik();
    const dus = await satuanDari(a, CV, "LEM-0001", "dus");
    expect((await simpan(a, { barang: { id: dus.barangId }, satuan: [{ id: dus.satuanJualId, satuan: "dus", isi: "10", aktif: false }, { id: null, satuan: "karton", isi: "24" }] })).ok).toBe(true);
    const r = await kode(a, CV, "LEM-0001");
    expect(r.map((x) => [x.satuan, x.isi, x.aktif]).sort()).toEqual([["dus", "10", false], ["kaleng", "1", true], ["karton", "24", true]]);
    expect((await simpan(a, { barang: { id: dus.barangId }, satuan: [{ id: dus.satuanJualId, satuan: "lusin", isi: "12" }] })).kode).toBe("SATUAN_TIDAK_VALID");
  });

  it("the same key and payload again is a replay (one item); the same key with another payload is KUNCI_SUDAH_DIPAKAI", async () => {
    const a = await pemilik();
    const kunci = kunciBaru();
    expect((await simpan(a, baru("N-8"), CV, kunci)).ok).toBe(true);
    expect(await simpan(a, baru("N-8"), CV, kunci)).toMatchObject({ ok: true, ulangan: true });
    expect((await simpan(a, baru("N-9"), CV, kunci)).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await kode(a, CV, "N-8")).toHaveLength(1);
    expect(await kode(a, CV, "N-9")).toHaveLength(0);
  });
});

describe("ubah_harga on the fake backend", () => {
  it("adds a price only where it differs; null withdraws a tier; the answer lists the rows added", async () => {
    const a = await pemilik();
    const s = await satuanDari(a, CV, "LEM-0001", "kaleng");
    const j = await harga(a, [
      { satuan_jual_id: s.satuanJualId, tingkat: "standar", harga: 55_000 },
      { satuan_jual_id: s.satuanJualId, tingkat: "tukang", harga: 50_000 },     // the same: no row
      { satuan_jual_id: s.satuanJualId, tingkat: "langganan", harga: null },     // withdrawn
    ]);
    expect(j.ok, JSON.stringify(j.rincian)).toBe(true);
    expect((j.data as { harga: M[] }).harga.map((x) => [x.tingkat, x.harga])).toEqual([["standar", 55_000], ["langganan", null]]);
    const n = await satuanDari(a, CV, "LEM-0001", "kaleng");
    expect([n.hargaStandar, n.hargaTukang, n.hargaLangganan]).toEqual([55_000, 50_000, null]);
    // withdrawing a tier that has no price adds nothing
    const dus = await satuanDari(a, CV, "LEM-0001", "dus");
    expect(((await harga(a, [{ satuan_jual_id: dus.satuanJualId, tingkat: "tukang", harga: null }])).data as { harga: M[] }).harga).toEqual([]);
  });

  it("refuses: Standar withdrawn, a unit left without Standar, a unit of another store or unknown, a cell twice, a bad price", async () => {
    const a = await pemilik();
    const s = await satuanDari(a, CV, "LEM-0001", "kaleng");
    expect((await harga(a, [{ satuan_jual_id: s.satuanJualId, tingkat: "standar", harga: null }])).kode).toBe("HARGA_STANDAR_WAJIB");
    const baruJ = await simpan(a, baru("N-10"));
    const sid = (baruJ.data as { satuan: { id: string }[] }).satuan[0]!.id;
    expect((await harga(a, [{ satuan_jual_id: sid, tingkat: "tukang", harga: 1000 }])).kode).toBe("HARGA_STANDAR_WAJIB");     // a tier price alone
    expect((await kode(a, CV, "N-10"))[0]!.hargaTukang).toBeNull();                                                             // and nothing was written
    const lain = await satuanDari(a, TOKO2, "CAT-0005");
    expect((await harga(a, [{ satuan_jual_id: lain.satuanJualId, tingkat: "standar", harga: 1000 }])).kode).toBe("SATUAN_TIDAK_VALID");
    expect((await harga(a, [{ satuan_jual_id: s.satuanJualId, tingkat: "standar", harga: 1000 }, { satuan_jual_id: s.satuanJualId, tingkat: "standar", harga: 2000 }])).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await harga(a, [{ satuan_jual_id: s.satuanJualId, tingkat: "standar", harga: 1.5 }])).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await harga(a, [])).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await satuanDari(a, CV, "LEM-0001", "kaleng")).hargaStandar).toBe(52_000);
  });

  it("a new item is priced afterwards: Standar first, then the tiers", async () => {
    const a = await pemilik();
    const sid = ((await simpan(a, baru("N-11"))).data as { satuan: { id: string }[] }).satuan[0]!.id;
    expect((await harga(a, [{ satuan_jual_id: sid, tingkat: "standar", harga: 100_000 }, { satuan_jual_id: sid, tingkat: "tukang", harga: 95_000 }])).ok).toBe(true);
    expect((await kode(a, CV, "N-11"))[0]).toMatchObject({ hargaStandar: 100_000, hargaTukang: 95_000, hargaLangganan: null });
  });
});

describe("BiayaTerakhirBarang on the fake backend", () => {
  it("answers the owner per store: the item's id, the cost parts, their sum and the date; an item with no layer has no row", async () => {
    const a = await pemilik();
    const hpl = await satuanDari(a, CV, "HPL-0001");
    const baris = await a.biayaTerakhirBarang(CV, 1000, 0);
    expect(baris.find((b) => b.barangId === hpl.barangId)).toEqual({ barangId: hpl.barangId, biayaSatuan: 140_000, biayaTambahan: 4_000, biayaTerakhir: 144_000, tanggalMasuk: "2026-12-01" });
    const skr = await satuanDari(a, CV, "SKR-0430");
    expect(baris.some((b) => b.barangId === skr.barangId)).toBe(false);
    const t2 = await a.biayaTerakhirBarang(TOKO2, 1000, 0);
    expect(t2.map((b) => b.biayaTerakhir)).toEqual([71_000]);
    expect(baris.map((b) => b.barangId)).toEqual([...baris.map((b) => b.barangId)].sort());
    // paged
    expect(await a.biayaTerakhirBarang(CV, 1, 0)).toHaveLength(1);
    expect(await a.biayaTerakhirBarang(CV, 1000, 99)).toEqual([]);
  });
  it("refuses a kasir and a member of no such store", async () => {
    const k = new AdapterPalsu({ sekarang: () => SEKARANG });
    await k.masuk("kasir@contoh.test", "sandi123");
    await expect(k.biayaTerakhirBarang(CV, 1000, 0)).rejects.toMatchObject({ status: 403 });
    await expect(k.biayaTerakhirBarang("0c0f0000-0000-4000-8000-ffffffffffff", 1000, 0)).rejects.toMatchObject({ status: 403 });
  });
});
