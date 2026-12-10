// The item form's and the price grid's logic (barang-form.ts): the exact simpan_barang and ubah_harga payloads, what is left out, the checks the
// device makes first, and the confirmation lines. Every payload is also parsed by the shared schemas of packages/kontrak (the same ones kirimAksi
// uses), so a payload the database's readers would refuse for its shape cannot slip through here. Invented data only.
import { MUATAN } from "@pos/kontrak";
import { describe, expect, it } from "vitest";
import {
  bacaHarga, barisKonfirmasi, formBaru, formDari, hitungPerubahan, isiMasukan, isiTampil, muatanHarga, muatanSimpan, type SatuanHarga, SUPPLIER_KOSONGKAN, teksHarga,
} from "../src/data/barang-form.ts";
import type { BarisKatalog } from "../src/data/jenis.ts";

const ID_B = "0c0f0000-0000-4000-8000-b00000000001";
const ID_S1 = "0c0f0000-0000-4000-8000-500000000011";
const ID_S2 = "0c0f0000-0000-4000-8000-500000000012";
const ID_SUP = "0c0f0000-0000-4000-8000-5e0000000001";

function rows(o: Partial<BarisKatalog> = {}): BarisKatalog[] {
  const dasar: BarisKatalog = {
    barangId: ID_B, satuanJualId: ID_S1, kode: "TST-1", nama: "Barang Uji", kategori: "Uji", merek: "Merek Uji", satuanDasar: "lembar", tebalMm: null, ukuranLembar: null,
    satuan: "lembar", isi: "1.000", urutan: 1, aktif: true, hargaStandar: 100_000, hargaTukang: 90_000, hargaLangganan: null, stokDasar: "0", stokMinimum: "5.000",
    qtyPecahanBoleh: false, kodeToqoo: null, namaToqoo: null, diubahTerakhir: "2026-12-01T00:00:00.000Z", ...o,
  };
  return [dasar, { ...dasar, satuanJualId: ID_S2, satuan: "dus", isi: "12.000", urutan: 2, hargaStandar: 1_000_000, hargaTukang: null }];
}
const sah = (aksi: "simpan_barang" | "ubah_harga", m: unknown) => {
  const r = MUATAN[aksi]!.safeParse(m);
  expect(r.success, JSON.stringify(r.success ? null : r.error.issues)).toBe(true);
};

describe("muatanSimpan: a new item", () => {
  const baru = () => {
    const f = formBaru();
    f.kode = " TST-9 "; f.nama = " Papan Uji "; f.kategori = "Papan"; f.satuanDasar = "Lembar"; f.stokMinimum = "3";
    return f;
  };
  it("sends everything it has; the first unit is the base unit with isi 1; blank brand and no supplier are left out", () => {
    const f = baru();
    f.satuan[0]!.isi = "7";   // whatever is typed, the base unit's isi is 1
    f.satuan.push({ kunci: "x", id: null, satuan: " Dus ", isi: "12", aktif: true, awal: null });
    const r = muatanSimpan(f);
    expect(r.masalah).toBeNull();
    expect(r.muatan).toEqual({
      versi: 1, barang: { id: null, kode: "TST-9", nama: "Papan Uji", kategori: "Papan", satuan_dasar: "lembar", stok_minimum: "3" },
      satuan: [{ id: null, satuan: "lembar", isi: "1" }, { id: null, satuan: "dus", isi: "12" }],
    });
    sah("simpan_barang", r.muatan);
  });
  it("sends the brand, the supplier, the fraction choice and a switched-off item when they are set", () => {
    const f = baru();
    Object.assign(f, { merek: " Merek Uji ", supplier: ID_SUP, pecahan: true, aktif: false });
    const r = muatanSimpan(f);
    expect((r.muatan!.barang as Record<string, unknown>)).toMatchObject({ merek: "Merek Uji", supplier_utama_id: ID_SUP, qty_pecahan_boleh: true, aktif: false });
    sah("simpan_barang", r.muatan);
  });
  it("says what is wrong and sends nothing", () => {
    const m = (p: (f: ReturnType<typeof baru>) => void) => { const f = baru(); p(f); return muatanSimpan(f); };
    expect(m((f) => { f.kode = ""; }).masalah).toBe("Kode barang wajib: 1 sampai 20 karakter, tanpa spasi");
    expect(m((f) => { f.kode = "A B"; }).masalah).toBe("Kode barang wajib: 1 sampai 20 karakter, tanpa spasi");
    expect(m((f) => { f.kode = "K".repeat(21); }).masalah).toBe("Kode barang wajib: 1 sampai 20 karakter, tanpa spasi");
    expect(m((f) => { f.nama = " "; }).masalah).toBe("Nama barang wajib, paling banyak 100 karakter");
    expect(m((f) => { f.kategori = ""; }).masalah).toBe("Kategori wajib, paling banyak 40 karakter");
    expect(m((f) => { f.merek = "M".repeat(41); }).masalah).toBe("Merek paling banyak 40 karakter");
    expect(m((f) => { f.satuanDasar = ""; }).masalah).toBe("Satuan dasar wajib, paling banyak 20 karakter");
    expect(m((f) => { f.stokMinimum = "2.5"; }).masalah).toBe("Stok minimum: bilangan bulat, 0 atau lebih");
    expect(m((f) => { f.satuan.push({ kunci: "x", id: null, satuan: "dus", isi: "0", aktif: true, awal: null }); }).masalah).toBe('Isi satuan "dus": angka lebih dari 0, paling banyak 3 desimal');
    expect(m((f) => { f.satuan.push({ kunci: "x", id: null, satuan: "LEMBAR", isi: "1", aktif: true, awal: null }); }).masalah).toBe('Satuan "lembar" tertulis dua kali');
    expect(m((f) => { f.satuan.push({ kunci: "x", id: null, satuan: "", isi: "1", aktif: true, awal: null }); }).masalah).toBe("Setiap satuan jual perlu nama, paling banyak 20 karakter");
  });
  it("a brand of exactly 40 characters is accepted", () => {
    const f = baru();
    f.merek = "M".repeat(40);
    expect(muatanSimpan(f).muatan).not.toBeNull();
  });
});

describe("muatanSimpan: an existing item sends only what changed", () => {
  const dari = () => formDari(rows());
  it("loads the form from the catalogue rows: stok minimum as whole units, isi without trailing zeros, the brand", () => {
    const f = dari();
    expect([f.id, f.kode, f.merek, f.stokMinimum, f.satuanDasar, f.satuan.map((s) => [s.satuan, s.isi])]).toEqual([ID_B, "TST-1", "Merek Uji", "5", "lembar", [["lembar", "1"], ["dus", "12"]]]);
  });
  it("nothing changed: nothing to send", () => {
    expect(muatanSimpan(dari())).toEqual({ muatan: null, masalah: "Tidak ada yang berubah" });
  });
  it("the brand: left out when unchanged (also when only other fields change), null when cleared or blank, text when set", () => {
    const a = dari(); a.nama = "Nama Baru";
    expect(muatanSimpan(a).muatan).toEqual({ versi: 1, barang: { id: ID_B, nama: "Nama Baru" } });
    const b = dari(); b.merek = "";
    expect(muatanSimpan(b).muatan).toEqual({ versi: 1, barang: { id: ID_B, merek: null } });
    const c = dari(); c.merek = "   ";
    expect(muatanSimpan(c).muatan).toEqual({ versi: 1, barang: { id: ID_B, merek: null } });
    const d = dari(); d.merek = "Lain";
    expect(muatanSimpan(d).muatan).toEqual({ versi: 1, barang: { id: ID_B, merek: "Lain" } });
    const e = dari(); e.merek = " Merek Uji ";   // the same after trimming
    expect(muatanSimpan(e).masalah).toBe("Tidak ada yang berubah");
    for (const f of [a, b, c, d]) sah("simpan_barang", muatanSimpan(f).muatan);
  });
  it("an item that had no brand: typing one sends it, leaving it empty sends nothing", () => {
    const f = formDari(rows({ merek: null }));
    expect(muatanSimpan(f).masalah).toBe("Tidak ada yang berubah");
    f.merek = "Baru";
    expect(muatanSimpan(f).muatan).toEqual({ versi: 1, barang: { id: ID_B, merek: "Baru" } });
    const g = formDari(rows({ merek: undefined }));   // a device copy stored before the field existed
    expect(muatanSimpan(g).masalah).toBe("Tidak ada yang berubah");
  });
  it("never sends the code, and clears the stock minimum with null", () => {
    const f = dari(); f.stokMinimum = ""; f.kode = "DIUBAH-1";
    const r = muatanSimpan(f);
    expect(r.muatan).toEqual({ versi: 1, barang: { id: ID_B, stok_minimum: null } });
    sah("simpan_barang", r.muatan);
  });
  it("supplier: unchanged by default, cleared with null, or set", () => {
    const f = dari(); f.supplier = SUPPLIER_KOSONGKAN;
    expect(muatanSimpan(f).muatan).toEqual({ versi: 1, barang: { id: ID_B, supplier_utama_id: null } });
    f.supplier = ID_SUP;
    expect(muatanSimpan(f).muatan).toEqual({ versi: 1, barang: { id: ID_B, supplier_utama_id: ID_SUP } });
  });
  it("aktif and the fraction choice only when they changed", () => {
    const f = dari(); f.aktif = false; f.pecahan = true;
    expect(muatanSimpan(f).muatan).toEqual({ versi: 1, barang: { id: ID_B, aktif: false, qty_pecahan_boleh: true } });
    const g = dari(); g.pecahan = false;   // the same as stored
    expect(muatanSimpan(g).masalah).toBe("Tidak ada yang berubah");
  });
  it("units: only a changed or a new one is sent, with its id; an unchanged one is not", () => {
    const f = dari();
    f.satuan[1]!.isi = "10";
    f.satuan.push({ kunci: "n", id: null, satuan: "Karton", isi: "24,5", aktif: true, awal: null });
    const r = muatanSimpan(f);
    expect(r.muatan).toEqual({ versi: 1, barang: { id: ID_B }, satuan: [{ id: ID_S2, satuan: "dus", isi: "10" }, { id: null, satuan: "karton", isi: "24.5" }] });
    sah("simpan_barang", r.muatan);
    const g = dari(); g.satuan[1]!.aktif = false;
    expect(muatanSimpan(g).muatan).toEqual({ versi: 1, barang: { id: ID_B }, satuan: [{ id: ID_S2, satuan: "dus", isi: "12", aktif: false }] });
    const h = dari(); h.satuan[1]!.isi = "12,000";   // the same number written differently
    expect(muatanSimpan(h).masalah).toBe("Tidak ada yang berubah");
  });
  it("the base unit must keep isi 1 (the database's own message)", () => {
    const f = dari(); f.satuan[0]!.isi = "2";
    expect(muatanSimpan(f).masalah).toBe("Satuan dasar harus isi 1");
  });
  it("isi readers", () => {
    expect(isiMasukan("0,5")).toBe("0.5");
    expect(isiMasukan("12")).toBe("12");
    expect(isiMasukan("0")).toBeNull();
    expect(isiMasukan("1,2345")).toBeNull();
    expect(isiMasukan("abc")).toBeNull();
    expect(isiTampil("0.500")).toBe("0,5");
  });
});

describe("the price grid", () => {
  const satuan = (): SatuanHarga[] => [
    { satuanJualId: ID_S1, satuan: "lembar", isi: "1", aktif: true, lama: { standar: 250_000, tukang: 240_000, langganan: null } },
    { satuanJualId: ID_S2, satuan: "dus", isi: "12", aktif: true, lama: { standar: 2_800_000, tukang: null, langganan: null } },
  ];
  const k = (id: string, t: string) => `${id}/${t}`;

  it("reads a cell: thousands dots or plain digits, empty = null, anything else = salah", () => {
    expect(bacaHarga("260.000")).toBe(260_000);
    expect(bacaHarga("260000")).toBe(260_000);
    expect(bacaHarga("Rp 1.250.000")).toBe(1_250_000);
    expect(bacaHarga("")).toBeNull();
    expect(bacaHarga("  ")).toBeNull();
    expect(bacaHarga("12a")).toBe("salah");
    expect(bacaHarga("1,5")).toBe("salah");
    expect(bacaHarga("9.000.000.000.001")).toBe("salah");
    expect(bacaHarga("9.000.000.000.000")).toBe(9_000_000_000_000);
    expect(teksHarga(1_250_000)).toBe("1.250.000");
    expect(teksHarga(null)).toBe("");
  });

  it("the changed cells only, in the grid's order, and the hand-checked line: 250.000 to 260.000", () => {
    const h = hitungPerubahan(satuan(), { [k(ID_S1, "standar")]: "260.000", [k(ID_S1, "tukang")]: "240000", [k(ID_S2, "langganan")]: "2.500.000" });
    expect(h.masalah).toBeNull();
    expect(h.perubahan).toEqual([
      { satuanJualId: ID_S1, satuan: "lembar", tingkat: "standar", lama: 250_000, baru: 260_000 },
      { satuanJualId: ID_S2, satuan: "dus", tingkat: "langganan", lama: null, baru: 2_500_000 },
    ]);
    expect(h.perubahan.map(barisKonfirmasi)).toEqual(["Standar · lembar: Rp 250.000 → Rp 260.000", "Langganan · dus: – → Rp 2.500.000"]);
    const m = muatanHarga(h.perubahan);
    expect(m).toEqual({
      versi: 1, harga: [{ satuan_jual_id: ID_S1, tingkat: "standar", harga: 260_000 }, { satuan_jual_id: ID_S2, tingkat: "langganan", harga: 2_500_000 }],
    });
    sah("ubah_harga", m);
  });

  it("an emptied tier is withdrawn (null) and read as 'dicabut'; schema accepts the null", () => {
    const h = hitungPerubahan(satuan(), { [k(ID_S1, "tukang")]: "" });
    expect(h.perubahan.map(barisKonfirmasi)).toEqual(["Tukang · lembar: Rp 240.000 → dicabut"]);
    const m = muatanHarga(h.perubahan);
    expect(m).toEqual({ versi: 1, harga: [{ satuan_jual_id: ID_S1, tingkat: "tukang", harga: null }] });
    sah("ubah_harga", m);
  });

  it("emptying a unit's Standar is refused with the database's message; so is a tier price on a unit with no Standar", () => {
    expect(hitungPerubahan(satuan(), { [k(ID_S1, "standar")]: "" })).toEqual({ perubahan: [], masalah: "Harga Standar wajib diisi (satuan lembar)" });
    const tanpa = satuan();
    tanpa[0]!.lama.standar = null;
    expect(hitungPerubahan(tanpa, { [k(ID_S1, "tukang")]: "1000" }).masalah).toBe("Harga Standar wajib diisi (satuan lembar)");
    // a unit with no Standar that is not touched is no problem
    expect(hitungPerubahan(tanpa, { [k(ID_S2, "tukang")]: "2.000.000" }).masalah).toBeNull();
  });

  it("a bad cell is named; no change is an empty list", () => {
    expect(hitungPerubahan(satuan(), { [k(ID_S2, "langganan")]: "abc" }).masalah).toMatch(/^Harga Langganan dus: rupiah bulat/);
    expect(hitungPerubahan(satuan(), {})).toEqual({ perubahan: [], masalah: null });
    expect(hitungPerubahan(satuan(), { [k(ID_S1, "standar")]: "250.000" }).perubahan).toEqual([]);
  });
});
