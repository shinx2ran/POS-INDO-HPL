// [rev 3.56] The item import on the Barang screen: a changed Isi of a stored unit is listed and needs its own yes, and a price of 0 is never
// loaded as a price (a tier cell of 0 is listed and sent empty after a yes, a Standar of 0 is a bad row). Every item and number is invented.
import { MuatanImporBarang } from "@pos/kontrak";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { buatDaftarHarga } from "../src/data/daftar-harga.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { tulisXlsx } from "../src/data/xlsx-tulis.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, satuanDari, SEKARANG, TOKO2 } from "./bantu.ts";
import { barang, berkasBarang, satuan } from "./barang-bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  render(
    <MemoryRouter initialEntries={["/barang"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  await screen.findByRole("table", { name: "Daftar barang" });
  return a;
}
const unggah = async (u: U, isi: ArrayBuffer) => {
  await u.upload(await screen.findByLabelText("Berkas templat barang"), new File([isi], "daftar.xlsx"));
  return screen.findByRole("group", { name: "Hasil pemeriksaan" });
};
const muatan = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "impor_barang").map((l) => l.muatan as { barang: M[]; satuan_harga: M[] });
const muat = () => screen.getByRole<HTMLButtonElement>("button", { name: "Muat" });
const isiDus = async (a: AdapterPalsu) => Number((await satuanDari(a, CV, "LEM-0001", "dus")).isi);
const LEM = barang("LEM-0001", { nama: "Lem Kuning 1 kg", kategori: "Lem", dasar: "kaleng" });
const kaleng = (o = {}) => satuan("LEM-0001", "kaleng", { standar: "52000", tukang: "50000", langganan: "49000", ...o });

describe("a file whose Isi differs from the catalogue", () => {
  it("is listed with the old and the new Isi; Muat waits for the tick; only the changed unit row carries ubah_isi; the result counts it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    expect(await isiDus(a)).toBe(12);
    const hasil = await unggah(u, berkasBarang([LEM], [kaleng(), satuan("LEM-0001", "dus", { isi: "1", standar: "600000" })]));
    expect(muat().disabled, "Isi 12 -> 1 may not be loaded before the owner said yes").toBe(true);
    expect(within(hasil).getByText("Isi satuan berubah: 1")).toBeTruthy();
    const baris = within(within(hasil).getByRole("table", { name: "Perubahan isi satuan" })).getAllByRole("row")[1]!;
    expect(within(baris).getAllByRole("cell").map((c) => c.textContent)).toEqual(["CV Contoh Jaya", "LEM-0001", "Lem Kuning 1 kg", "dus", "12 → 1"]);
    await u.click(within(hasil).getByLabelText("Ya, ubah isi satuan ini"));
    expect(muat().disabled).toBe(false);
    await u.click(muat());
    const selesai = await screen.findByText(/Selesai:/);
    expect(selesai.textContent).toContain("Barang baru 0, diubah 0, satuan baru 0, harga baru 0, isi satuan diubah 1.");
    expect(muatan(a)).toHaveLength(1);
    expect(muatan(a)[0]!.satuan_harga.map((r) => [r.b, r.ubah_isi])).toEqual([["kaleng", undefined], ["dus", true]]);
    expect(MuatanImporBarang.safeParse(muatan(a)[0]).success).toBe(true);
    expect(await isiDus(a)).toBe(1);
  });

  it("the app's own price list, downloaded before the Isi was corrected, asks before it puts the old Isi back", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const lama = tulisXlsx(buatDaftarHarga(await a.katalogKasir(CV, 5000, 0), "CV").lembar);
    render(<MemoryRouter initialEntries={["/barang"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
    await u.click(await screen.findByRole("button", { name: "Ubah LEM-0001" }));
    const f = await screen.findByRole("region", { name: "Form barang" });
    await u.clear(within(f).getByLabelText("Isi 2"));
    await u.type(within(f).getByLabelText("Isi 2"), "24");
    await u.click(within(f).getByRole("button", { name: "Simpan barang" }));
    await screen.findByText("Barang LEM-0001 disimpan");
    const hasil = await unggah(u, lama.slice().buffer as ArrayBuffer);
    expect(within(hasil).getByRole("table", { name: "Perubahan isi satuan" }).textContent).toContain("24 → 12");
    expect(muat().disabled).toBe(true);
    expect(await isiDus(a)).toBe(24);
  });

  it("a file with the same Isi (written another way) shows nothing and needs no tick; a new unit is no change", async () => {
    const u = userEvent.setup();
    await siap();
    const hasil = await unggah(u, berkasBarang([LEM], [kaleng(), satuan("LEM-0001", "dus", { isi: "12,0", standar: "600000" }), satuan("LEM-0001", "pak", { isi: "6", standar: "310000" })]));
    expect(within(hasil).queryByText(/Isi satuan berubah/)).toBeNull();
    expect(within(hasil).queryAllByRole("checkbox")).toHaveLength(0);
    expect(muat().disabled).toBe(false);
  });

  it("picking another file asks again: the tick of the earlier file does not count", async () => {
    const u = userEvent.setup();
    await siap();
    const berkas = (isi: string) => berkasBarang([LEM], [kaleng(), satuan("LEM-0001", "dus", { isi, standar: "600000" })]);
    await u.click(within(await unggah(u, berkas("1"))).getByLabelText("Ya, ubah isi satuan ini"));
    expect(muat().disabled).toBe(false);
    await unggah(u, berkas("6"));
    expect(await screen.findByText("12 → 6")).toBeTruthy();
    expect(screen.getByLabelText<HTMLInputElement>("Ya, ubah isi satuan ini").checked).toBe(false);
    expect(muat().disabled).toBe(true);
  });

  it("the fake backend refuses a row without ubah_isi as the database does (ISI_SATUAN_BERUBAH) and counts one with it", async () => {
    const a = await siap();
    const kirim = (lain: M) => a.aksiSekali("impor_barang", CV, kunciBaru(), { versi: 1, batch_impor: "uji",
      satuan_harga: [{ baris: 3, a: "LEM-0001", b: "dus", c: "1", d: "600000", ...lain }] });
    const j = await kirim({});
    expect(j).toMatchObject({ ok: false, kode: "IMPOR_ADA_GALAT", rincian: { baris: [{ lembar: "Satuan & Harga", baris: 3, kolom: "C", kode: "ISI_SATUAN_BERUBAH",
      pesan: "Isi satuan di berkas berbeda dari yang tersimpan. (tersimpan 12, di berkas 1)" }] } });
    expect(await isiDus(a)).toBe(12);
    expect(await kirim({ ubah_isi: "ya" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID" });
    expect((await kirim({ ubah_isi: true })).data).toMatchObject({ laporan: { satuan_diubah: 1 } });
    expect(await isiDus(a)).toBe(1);
  });
});

describe("a file whose Satuan dasar differs from the catalogue", () => {
  const SATUAN = [["pak", 1, 90_000], ["pcs", 1, 10_000], ["dus", 12, 1_000_000]] as const;
  const berkas = (dasar: string, isiDusBaru: number = 12) => berkasBarang([barang("KD-2", { dasar })], SATUAN.map(([b, c, d]) => satuan("KD-2", b, { isi: String(b === "dus" ? isiDusBaru : c), standar: String(d) })));

  it("is listed old to new behind the same tick as a changed Isi, and nothing extra is sent for it", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, berkas("pak"));
    await u.click(muat());
    await screen.findByText(/Selesai:/);
    expect((await satuanDari(a, CV, "KD-2", "dus")).satuanDasar).toBe("pak");
    const hasil = await unggah(u, berkas("PCS"));
    expect(await within(hasil).findByText("Satuan dasar berubah: 1")).toBeTruthy();
    expect(muat().disabled, "Satuan dasar pak -> pcs may not be loaded before the owner said yes").toBe(true);
    expect(within(hasil).queryByText(/Isi satuan berubah/)).toBeNull();
    expect(within(hasil).getByText("Arti semua satuan barang itu ikut berubah: isinya dan stoknya dihitung dalam satuan dasar yang baru.")).toBeTruthy();
    const baris = within(within(hasil).getByRole("table", { name: "Perubahan isi satuan" })).getAllByRole("row")[1]!;
    expect(within(baris).getAllByRole("cell").map((c) => c.textContent)).toEqual(["CV Contoh Jaya", "KD-2", "Barang Contoh KD-2", "Satuan dasar", "pak → pcs"]);
    await u.click(within(hasil).getByLabelText("Ya, ubah isi satuan ini"));
    expect(muat().disabled).toBe(false);
    await u.click(muat());
    await screen.findByText(/Selesai: 1 bagian dimuat\. Barang baru 0, diubah 1,/);
    expect((await satuanDari(a, CV, "KD-2", "dus")).satuanDasar).toBe("pcs");
    expect(muatan(a)[1]!.satuan_harga.some((r) => "ubah_isi" in r)).toBe(false);
  });

  it("together with a changed Isi: both are in the table and only the Isi row carries ubah_isi; the same Satuan dasar needs no tick", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, berkas("pak"));
    await u.click(muat());
    await screen.findByText(/Selesai:/);
    await unggah(u, berkas("Pak"));
    expect(muat().disabled).toBe(false);
    const hasil = await unggah(u, berkas("pcs", 24));
    expect(await within(hasil).findByText("Isi satuan berubah: 1")).toBeTruthy();
    expect(within(within(hasil).getByRole("table", { name: "Perubahan isi satuan" })).getAllByRole("row").slice(1).map((r) => r.textContent))
      .toEqual(["CV Contoh JayaKD-2Barang Contoh KD-2Satuan dasarpak → pcs", "CV Contoh JayaKD-2Barang Contoh KD-2dus12 → 24"]);
    await u.click(within(hasil).getByLabelText("Ya, ubah isi satuan ini"));
    await u.click(muat());
    await screen.findByText(/Selesai:/);
    expect(muatan(a)[1]!.satuan_harga.map((r) => [r.b, r.ubah_isi])).toEqual([["pak", undefined], ["pcs", undefined], ["dus", true]]);
  });
});

// [rev 3.56] k7M-2
describe("a changed Satuan dasar with a bad row for a stored unit", () => {
  const KD = (dasar: string) => barang("KD-1", { dasar });
  const pcs = satuan("KD-1", "pcs", { standar: "10000" });
  const kini = async (a: AdapterPalsu) => { const s = await satuanDari(a, CV, "KD-1", "dus"); return [s.satuanDasar, Number(s.isi)]; };

  it("the item is left out and listed with the reason; the corrected file then loads and 1 dus is 12 pcs", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, berkasBarang([KD("dus")], [satuan("KD-1", "dus", { standar: "110000" })]));
    await u.click(muat());
    await screen.findByText(/Selesai:/);
    const hasil = await unggah(u, berkasBarang([KD("pcs"), LEM], [pcs, satuan("KD-1", "dus", { isi: "12", standar: "110.000" }), kaleng()]));
    const dilewati = await within(hasil).findByRole("table", { name: "Baris dilewati" });
    expect(within(dilewati).getAllByRole("row").map((r) => r.textContent))
      .toContain("Barang2FSatuan dasar berubah: semua satuan yang tersimpan (dus) harus ada dan benar di lembar Satuan & Harga");
    expect(within(hasil).queryByText(/Satuan dasar berubah: 1/), "an item that is not loaded changes nothing").toBeNull();
    await u.click(muat());
    const akhir = (await screen.findByText(/Selesai:/)).parentElement!.textContent!;
    expect(akhir).not.toContain('Satuan "dus" barang KD-1');
    expect(muatan(a)[1]!.barang.map((r) => r.a)).toEqual(["LEM-0001"]);
    expect(await kini(a)).toEqual(["dus", 1]);
    const benar = await unggah(u, berkasBarang([KD("pcs")], [pcs, satuan("KD-1", "dus", { isi: "12", standar: "110000" })]));
    await u.click(await within(benar).findByLabelText("Ya, ubah isi satuan ini"));
    await u.click(muat());
    await screen.findByText(/Selesai: 1 bagian dimuat\. Barang baru 0, diubah 1,/);
    expect(await kini(a)).toEqual(["pcs", 12]);
  });
});

describe("a price that comes back on a stored unit", () => {
  it("is listed as kosong -> price behind the tick of the changed prices; a new unit's price is not", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const s = await satuanDari(a, CV, "LEM-0001", "kaleng");
    expect((await a.aksiSekali("ubah_harga", CV, kunciBaru(), { versi: 1, harga: [{ satuan_jual_id: s.satuanJualId, tingkat: "tukang", harga: null }] })).ok).toBe(true);
    const hasil = await unggah(u, berkasBarang([LEM], [kaleng(), satuan("LEM-0001", "dus", { isi: "12", standar: "600000" }), satuan("LEM-0001", "pak", { isi: "6", standar: "310000" })]));
    expect(muat().disabled, "the withdrawn Tukang price may not come back without a yes").toBe(true);
    expect(within(hasil).getByText("Harga yang akan berubah (1)")).toBeTruthy();
    expect(within(within(hasil).getByRole("table", { name: "Perubahan harga" })).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent)))
      .toEqual([["CV Contoh Jaya", "LEM-0001", "Lem Kuning 1 kg", "kaleng", "Tukang", "kosong → 50.000"]]);
    expect(within(hasil).getByRole("table", { name: "Dibanding katalog" }).querySelector("tbody")!.textContent).toBe("CV Contoh Jaya01113");
    await u.click(within(hasil).getByLabelText("Saya sudah memeriksa 1 perubahan harga"));
    expect(muat().disabled).toBe(false);
  });
});

describe("a price of 0 in the file", () => {
  it("a tier cell of 0 is listed; Muat waits for the tick; the cell is then sent empty and the tier has no price", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const hasil = await unggah(u, berkasBarang([barang("ENG-0099", { nama: "Engsel Uji", dasar: "pcs" }), barang("ENG-0100", { nama: "Engsel Dua", dasar: "pcs", toko: "Toko kedua" })],
      [satuan("ENG-0099", "pcs", { standar: "25000", tukang: "0", langganan: "0" }), satuan("ENG-0100", "pcs", { standar: "30000", tukang: "28000" })]));
    expect(muat().disabled, "a Tukang price of 0 may not be loaded").toBe(true);
    expect(within(hasil).getByText("Harga 0 di 2 sel")).toBeTruthy();
    const rows = within(within(hasil).getByRole("table", { name: "Harga 0" })).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell").map((c) => c.textContent))).toEqual([
      ["2", "CV Contoh Jaya", "ENG-0099", "pcs", "Tukang"], ["2", "CV Contoh Jaya", "ENG-0099", "pcs", "Langganan"]]);
    await u.click(within(hasil).getByLabelText("Anggap kosong (pakai harga Standar)"));
    await u.click(muat());
    await screen.findByText(/Selesai:/);
    const r = muatan(a).flatMap((m) => m.satuan_harga).find((x) => x.a === "ENG-0099")!;
    expect([r.d, "e" in r, "f" in r]).toEqual(["25000", false, false]);
    expect(await satuanDari(a, CV, "ENG-0099", "pcs")).toMatchObject({ hargaStandar: 25_000, hargaTukang: null, hargaLangganan: null });
    expect((await satuanDari(a, TOKO2, "ENG-0100", "pcs")).hargaTukang).toBe(28_000);
  });

  it("over a stored price the 0 is no price change: the stored price stays, and the screen says so", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const hasil = await unggah(u, berkasBarang([LEM], [kaleng({ tukang: "0" })]));
    expect(within(hasil).queryByRole("table", { name: "Perubahan harga" })).toBeNull();
    expect(within(hasil).getByText("Sel kosong tidak mengubah harga yang sudah tersimpan. Untuk mencabut harga, pakai Ubah harga.")).toBeTruthy();
    await u.click(within(hasil).getByLabelText("Anggap kosong (pakai harga Standar)"));
    await u.click(muat());
    await screen.findByText(/Selesai:/);
    expect((await satuanDari(a, CV, "LEM-0001", "kaleng")).hargaTukang).toBe(50_000);
  });

  it("a Harga Standar of 0 is a bad row, and a 0 on a row that is not loaded is not asked about", async () => {
    const u = userEvent.setup();
    await siap();
    const hasil = await unggah(u, berkasBarang([barang("ENG-0099"), LEM], [satuan("ENG-0099", "lembar", { standar: "0", tukang: "0" }), kaleng()]));
    const baris = within(within(hasil).getByRole("table", { name: "Baris dilewati" })).getAllByRole("row");
    expect(baris.map((r) => r.textContent)).toContain("Satuan & Harga2DHarga Standar harus lebih dari 0");
    expect(within(hasil).queryByText(/Harga 0 di/)).toBeNull();
    expect(muat().disabled).toBe(false);
  });

  it("the fake backend refuses a price of 0 in every column as the database does", async () => {
    const a = await siap();
    const j = await a.aksiSekali("impor_barang", CV, kunciBaru(), { versi: 1, batch_impor: "uji", satuan_harga: [{ baris: 3, a: "LEM-0001", b: "kaleng", c: 1, d: 0, e: "0", f: 0 }] });
    expect((j.rincian as { baris: M[] }).baris.map((x) => [x.kolom, x.kode, x.pesan])).toEqual(["D", "E", "F"].map((x) =>
      [x, "HARGA_TIDAK_VALID", "Harga tidak valid (harga 0; kosongkan sel bila tidak ada harga)"]));
  });
});
