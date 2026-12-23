// [rev 3.56] The Toqoo names on the item import page, which decide the sales the opening load takes out of the counted stock: an ID with two
// names is listed and not sent, an old-stock item uses its twin's name and an item with neither is listed, a name over 100 characters is
// listed, every visible sheet is read, and a moved ID is shown. Every item, ID, name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import {
  bacaNamaToqoo, BATAS_BYTE_BAGIAN, cekBarang, cocokkanToqoo, JUDUL_BARANG, JUDUL_HARGA, JUDUL_KEMBARAN, JUDUL_MEREK, type KatalogDikenal, namaLembarTerlihat,
  pengaturanImporBarang, ringkasNamaToqoo,
} from "../src/data/barang-impor.ts";
import type { BarisKatalog } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { tulisXlsx } from "../src/data/xlsx-tulis.ts";
import { namaLembar, type Sel } from "../src/data/xlsx.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { barang, berkasBarang, JUDUL_BARANG_V7, satuan } from "./barang-bantu.ts";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";
import { zipLengkap } from "./xlsx-bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
beforeEach(() => { pengaturanImporBarang.batasByte = BATAS_BYTE_BAGIAN; });

const JUDUL = ["ID/Kode SKU", "Nama SKU"];
const penyangga = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
/** A Toqoo workbook: one sheet per entry, rows of [ID, name]. */
const bukuToqoo = (lembar: Record<string, (string | null)[][]>, judul = JUDUL) =>
  penyangga(tulisXlsx(Object.entries(lembar).map(([nama, baris]) => ({ nama, kolom: judul.map((j) => ({ judul: j, jenis: "teks" as const })), baris }))));
/** The same workbook with the sheets that carry this name hidden (the attribute replaces letters of the name, so no size in the zip changes). */
const NAMA_SEMBUNYI = "Lama_state__hidden_";
function sembunyikan(b: ArrayBuffer): ArrayBuffer {
  const u = new Uint8Array(b.slice(0));
  const cari = new TextEncoder().encode(NAMA_SEMBUNYI);
  const ganti = new TextEncoder().encode('Lama" state="hidden');
  let n = 0;
  for (let i = 0; i + cari.length <= u.length; i++) if (cari.every((c, k) => u[i + k] === c)) { u.set(ganti, i); n += 1; }
  expect(n).toBe(1);
  return u.buffer as ArrayBuffer;
}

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
  await u.upload(await screen.findByLabelText("Berkas templat barang"), new File([isi], "barang.xlsx"));
  await screen.findByTestId("ringkas-cek");
};
const unggahToqoo = async (u: U, isi: ArrayBuffer) => u.upload(await screen.findByLabelText("Berkas Laporan Stok Aktual Toqoo"), new File([isi], "stok.xlsx"));
const muat = async (u: U) => {
  await u.click(screen.getByRole("button", { name: /^(Muat|Lanjutkan)$/ }));
  return (await screen.findByText(/Selesai: /)).parentElement!;
};
const ringkas = () => screen.getByTestId("ringkas-toqoo").textContent!;
const isiDaftar = (nama: string) => within(screen.getByRole("list", { name: nama })).getAllByRole("listitem").map((x) => x.textContent);
const terkirim = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "impor_barang").flatMap((l) => ((l.muatan as { toqoo?: M[] }).toqoo ?? []).map((t) => [t.kode_toqoo, t.nama_toqoo]));
const nama = (a: AdapterPalsu) => Object.fromEntries(a.master.toqoo.map((t) => [t.kode, t.nama]));

/** The checked items of [code, Toqoo IDs, store label, twin code] rows (version 7 columns). */
const cek = (baris: [string, Sel, string?, string?][]) => cekBarang(
  [[...JUDUL_BARANG, JUDUL_MEREK, JUDUL_KEMBARAN], ...baris.map(([kode, id, toko, kembaran]): Sel[] => [kode, "Papan Uji", id, "Plywood", toko ?? "CV", "lembar", null, null, null, null, null, null, null, null, kembaran ?? null])],
  [[...JUDUL_HARGA], ...baris.map(([kode]): Sel[] => [kode, "lembar", "1", "100000"])],
  { CV: "CV Contoh", TOKO2: "Toko Contoh" },
).grup;

describe("an ID with two names in the Toqoo file", () => {
  it("is not sent; the page lists the ID, the item, its row and both names", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, berkasBarang([barang("X-1", { toqoo: "900" }), barang("X-2", { toqoo: "901" })], [satuan("X-1", "lembar"), satuan("X-2", "lembar")]));
    await unggahToqoo(u, bukuToqoo({ Stok: [["900", "Produk A"], ["900", "Produk B"], ["901", "Produk C"]] }));
    await waitFor(() => expect(ringkas()).toContain("lebih dari satu nama"));
    expect(ringkas()).toContain("Nama Toqoo: 1 dari 2 ID Toqoo di berkas barang mendapat nama.");
    expect(ringkas()).toContain("1 ID Toqoo punya lebih dari satu nama di berkas Toqoo. Namanya tidak dikirim (nama yang sudah tersimpan tidak berubah); barangnya tetap dimuat:");
    expect(isiDaftar("ID Toqoo dengan lebih dari satu nama")).toEqual(["baris 2: 900 (X-1): “Produk A” dan “Produk B”"]);
    await muat(u);
    expect(terkirim(a)).toEqual([["901", "Produk C"]]);
    expect(nama(a)).toEqual({ "900": undefined, "901": "Produk C" });
  });

  it("the spelling of the item file is preferred; without it, or with two names for it, the ID is ambiguous", () => {
    const toqoo = bacaNamaToqoo([[JUDUL, ["tq-ab", "Produk A"], ["TQ-AB", "Produk B"]]])!;
    const c = cocokkanToqoo(cek([["B-1", "TQ-AB"]]), toqoo);
    expect(c.kirim.map((k) => k.row)).toEqual([{ baris: 3, kode_toqoo: "TQ-AB", nama_toqoo: "Produk B" }]);
    expect(c.ganda).toEqual([]);
    const lain = cocokkanToqoo(cek([["B-1", "Tq-Ab"]]), toqoo);
    expect(lain.kirim).toEqual([]);
    expect(lain.ganda).toEqual([{ id: "Tq-Ab", kode: "B-1", baris: 2, nama: ["Produk A", "Produk B"] }]);
    const dua = cocokkanToqoo(cek([["B-1", "TQ-AB"]]), bacaNamaToqoo([[JUDUL, ["TQ-AB", "Produk A"], ["TQ-AB", "Produk B"]]])!);
    expect([dua.kirim, dua.ganda.map((x) => x.nama)]).toEqual([[], [["Produk A", "Produk B"]]]);
  });

  it("two spellings of one name that the load reads as the same (capitals, spaces) are not two names", () => {
    const c = cocokkanToqoo(cek([["B-1", 900]]), bacaNamaToqoo([[JUDUL, ["900", "Produk  A"], ["900", "PRODUK A"]]])!);
    expect(c.kirim.map((k) => k.row.nama_toqoo)).toEqual(["Produk  A"]);
    expect(c.ganda).toEqual([]);
  });

  it("the first 50 are listed and the rest is counted", async () => {
    const u = userEvent.setup();
    await siap();
    const n = Array.from({ length: 53 }, (_, i) => `G${i + 1}`);
    await unggah(u, berkasBarang([barang("X-1", { toqoo: n.join(",") })], [satuan("X-1", "lembar")]));
    await unggahToqoo(u, bukuToqoo({ Stok: n.flatMap((x) => [[x, `${x} satu`], [x, `${x} dua`]]) }));
    await waitFor(() => expect(ringkas()).toContain("53 ID Toqoo punya lebih dari satu nama"));
    expect(isiDaftar("ID Toqoo dengan lebih dari satu nama")).toHaveLength(50);
    expect(ringkas()).toContain("Dan 3 ID lainnya.");
  });
});

describe("items without a Toqoo name of their own", () => {
  const PASANGAN = () => berkasBarang(
    [barang("W-1", { toqoo: "900" }), barang("W-1-P", { toko: "Toko kedua", kembaran: "W-1" }), barang("W-2-P", { toko: "Toko kedua", kembaran: "W-2" }), barang("W-2", { toqoo: "TAK-ADA" })],
    ["W-1", "W-1-P", "W-2-P", "W-2"].map((k) => satuan(k, "lembar")), { judulBarang: JUDUL_BARANG_V7 },
  );

  it("per store: how many use their twin's name, and the list of the items with neither", async () => {
    const u = userEvent.setup();
    await siap();
    await unggah(u, PASANGAN());
    expect(screen.queryByTestId("ringkas-tanpa-toqoo"), "without a Toqoo file no names are sent, so nothing is said about them").toBeNull();
    await unggahToqoo(u, bukuToqoo({ Stok: [["900", "Papan Kembar"]] }));
    const t = (await screen.findByTestId("ringkas-tanpa-toqoo")).textContent!;
    expect(ringkas()).toContain("Nama Toqoo: 1 dari 2 ID Toqoo di berkas barang mendapat nama.");
    expect(t).toContain("Toko Contoh Dua: 1 barang memakai nama Toqoo kembarannya.");
    expect(t).toContain("CV Contoh Jaya: 1 barang tidak punya nama Toqoo (juga tidak dari kembarannya). Penjualan Toqoo setelah stok dihitung tidak bisa dikurangi otomatis untuk barang ini:");
    expect(isiDaftar("Barang tanpa nama Toqoo Toko Contoh Dua")).toEqual(["baris 4: W-2-P"]);
    expect(isiDaftar("Barang tanpa nama Toqoo CV Contoh Jaya")).toEqual(["baris 5: W-2"]);
  });

  it("the first 50 are listed and the rest is counted", async () => {
    const u = userEvent.setup();
    await siap();
    const n = Array.from({ length: 52 }, (_, i) => `N-${i + 1}`);
    await unggah(u, berkasBarang(n.map((x) => barang(x)), n.map((x) => satuan(x, "lembar"))));
    await unggahToqoo(u, bukuToqoo({ Stok: [["900", "Papan Kembar"]] }));
    expect((await screen.findByTestId("ringkas-tanpa-toqoo")).textContent).toContain("Dan 2 barang lainnya.");
    expect(isiDaftar("Barang tanpa nama Toqoo CV Contoh Jaya")).toHaveLength(50);
  });

  const TOQOO = bacaNamaToqoo([[JUDUL, ["900", "Satu"], ["901", "Dua"], ["901", "Dua Lain"]]])!;
  const hitung = (grup: ReturnType<typeof cek>, katalog: KatalogDikenal = { CV: [], TOKO2: [] }) => ringkasNamaToqoo(grup, cocokkanToqoo(grup, TOQOO), katalog);
  /** A catalogue row with only the fields that matter here. */
  const simpan = (kode: string, o: Partial<BarisKatalog> = {}) => ({ barangId: `id-${kode}`, kode, aktif: true, kodeToqoo: null, namaToqoo: null, kembaranId: null, ...o }) as BarisKatalog;

  it("both directions of a pair, and an ambiguous name is no name for the twin either", () => {
    expect(hitung(cek([["T-1-P", 900, "Toko kedua", "T-1"], ["T-1", null], ["T-2", 901], ["T-2-P", null, "Toko kedua", "t-2"]]))).toEqual({
      TOKO2: { kembaran: 0, tanpa: [{ kode: "T-2-P", baris: 5 }], pasti: true },
      CV: { kembaran: 1, tanpa: [{ kode: "T-2", baris: 4 }], pasti: true },
    });
  });

  it("a name stored earlier counts, on the item itself and on a twin that is not in the file; an inactive twin's does not", () => {
    const katalog = {
      CV: [simpan("S-1", { kodeToqoo: "11", namaToqoo: "Lama" }), simpan("S-2", { kodeToqoo: "12", namaToqoo: "Lama Dua" }), simpan("S-3", { kodeToqoo: "13", namaToqoo: "Lama Tiga", aktif: false })],
      TOKO2: [simpan("S-2-P", { kembaranId: "id-S-2" })],
    };
    expect(hitung(cek([["S-1", null], ["S-2-P", null, "Toko kedua"], ["S-3-P", null, "Toko kedua", "S-3"]]), katalog)).toEqual({
      CV: { kembaran: 0, tanpa: [], pasti: true },
      TOKO2: { kembaran: 1, tanpa: [{ kode: "S-3-P", baris: 4 }], pasti: true },
    });
  });

  it("a stored ID that the file gives to another item takes its name along", () => {
    const katalog = { CV: [simpan("S-1", { kodeToqoo: "11", namaToqoo: "Lama" }), simpan("S-2")], TOKO2: [] };
    expect(hitung(cek([["S-1", null], ["S-2", 11]]), katalog)).toEqual({ CV: { kembaran: 0, tanpa: [{ kode: "S-1", baris: 2 }], pasti: true } });
  });

  it("a store whose catalogue the device does not hold is said to be unchecked", () => {
    expect(hitung(cek([["S-1", null]]), { CV: null, TOKO2: [] })).toEqual({ CV: { kembaran: 0, tanpa: [{ kode: "S-1", baris: 2 }], pasti: false } });
  });
});

describe("several sheets in the Toqoo file", () => {
  it("every sheet with the headings is read, and two names on two sheets are two names", () => {
    const h = bacaNamaToqoo([[JUDUL, ["1", "Satu"], ["3", "Tiga"]], [["Catatan"], ["x"]], [["Cabang B"], JUDUL, ["2", "Dua"], ["3", "Tiga Lain"], ["4", null]]], ["Cabang A", "Lain", "Cabang B"])!;
    expect(h.lembar).toEqual([{ nama: "Cabang A", baris: 2 }, { nama: "Cabang B", baris: 2 }]);
    const c = cocokkanToqoo(cek([["B-1", "1, 2, 3, 4"]]), h);
    expect(c.kirim.map((k) => k.row.nama_toqoo)).toEqual(["Satu", "Dua"]);
    expect(c.ganda.map((x) => [x.id, x.nama])).toEqual([["3", ["Tiga", "Tiga Lain"]]]);
    expect(c.tanpa.map((x) => x.id)).toEqual(["4"]);
  });

  it("the page reads both, says which and how many rows, and skips a hidden sheet", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, berkasBarang([barang("X-1", { toqoo: "1, 2, 3" })], [satuan("X-1", "lembar")]));
    await unggahToqoo(u, sembunyikan(bukuToqoo({ [NAMA_SEMBUNYI]: [["1", "Nama Usang"], ["3", "Hanya di lembar tersembunyi"]], "Cabang A": [["1", "Satu"], ["9", "Lain"]], "Cabang B": [["2", "Dua"]] })));
    expect((await screen.findByTestId("lembar-toqoo")).textContent).toBe("Berkas Toqoo dibaca: lembar “Cabang A” (2 baris), “Cabang B” (1 baris).");
    expect(ringkas()).toContain("Nama Toqoo: 2 dari 3 ID Toqoo di berkas barang mendapat nama.");
    expect(isiDaftar("ID Toqoo tanpa nama")).toEqual(["baris 2: 3 (X-1)"]);
    await muat(u);
    expect(terkirim(a)).toEqual([["1", "Satu"], ["2", "Dua"]]);
  });

  it("headings only on a hidden sheet: the file is not used and the message says hidden sheets are not read", async () => {
    const u = userEvent.setup();
    await siap();
    await unggahToqoo(u, sembunyikan(penyangga(tulisXlsx([
      { nama: NAMA_SEMBUNYI, kolom: JUDUL.map((j) => ({ judul: j, jenis: "teks" as const })), baris: [["1", "Satu"]] },
      { nama: "Ringkasan", kolom: [{ judul: "Catatan", jenis: "teks" }], baris: [["x"]] },
    ]))));
    await screen.findByText('Berkas Toqoo tidak dipakai: tidak ada kolom "ID/Kode SKU" dan "Nama SKU" di lembar yang terlihat (lembar tersembunyi tidak dibaca). Pakai ekspor Laporan Stok Aktual dari Toqoo.');
    expect(screen.queryByTestId("lembar-toqoo")).toBeNull();
  });

  it("namaLembarTerlihat: hidden and very hidden sheets are left out, also when the parts are compressed as Excel does", async () => {
    const wb = '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="A" sheetId="1" state="hidden"/><sheet name="B &amp; C" sheetId="2" state="visible"/><sheet name="D" sheetId="3" state="veryHidden"/><sheet name="E" sheetId="4"/></sheets></workbook>';
    for (const deflate of [true, false]) {
      const b = zipLengkap([{ nama: "docProps/app.xml", isi: "<x/>", deflate }, { nama: "xl/workbook.xml", isi: wb, deflate }]);
      expect(await namaLembar(b)).toEqual(["A", "B & C", "D", "E"]);
      expect(await namaLembarTerlihat(b)).toEqual(["B & C", "E"]);
    }
  });
});

describe("a Toqoo name over 100 characters", () => {
  const kode = Array.from({ length: 25 }, (_, i) => `C-${i + 1}`);
  const panjang = (x: string) => `${x} ${"y".repeat(100)}`;

  it("is listed in the preview; 100 characters is not over", async () => {
    const u = userEvent.setup();
    await siap();
    await unggah(u, berkasBarang([barang("L-1", { toqoo: "1" }), barang("L-2", { toqoo: "2" })], [satuan("L-1", "lembar"), satuan("L-2", "lembar")]));
    await unggahToqoo(u, bukuToqoo({ Stok: [["1", "a".repeat(100)], ["2", "b".repeat(101)]] }));
    await waitFor(() => expect(ringkas()).toContain("2 dari 2"));
    expect(ringkas()).toContain("1 nama Toqoo lebih dari 100 karakter. Nama ini disimpan terpotong 100 karakter dan mungkin tidak cocok dengan laporan penjualan Toqoo:");
    expect(isiDaftar("Nama Toqoo terlalu panjang")).toEqual(["baris 3: 2 (L-2)"]);
  });

  it("the end report has the Toqoo notes in their own list and says how many more there are", async () => {
    const u = userEvent.setup();
    await siap();
    await unggah(u, berkasBarang(kode.map((x) => barang(x, { toqoo: `T${x}` })), kode.map((x) => satuan(x, "lembar"))));
    await unggahToqoo(u, bukuToqoo({ Stok: kode.map((x) => [`T${x}`, panjang(x)]) }));
    await waitFor(() => expect(ringkas()).toContain("25 nama Toqoo lebih dari 100 karakter."));
    const akhir = await muat(u);
    const catatan = isiDaftar("Catatan nama Toqoo");
    expect(catatan).toHaveLength(20);
    expect(catatan[0]).toBe("Toqoo baris 2: Nama Toqoo TC-1 lebih dari 100 karakter; dipotong");
    expect(akhir.textContent).toContain("Dan 5 catatan lainnya.");
    expect(screen.queryByRole("list", { name: "Catatan impor" })).toBeNull();
  });
});

describe("a Toqoo ID that moves to another item", () => {
  it("the end report shows it with both item codes, and the fake moves the name as the database does", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, berkasBarang([barang("M-1", { toqoo: "1, 7" }), barang("M-2")], [satuan("M-1", "lembar"), satuan("M-2", "lembar")]));
    await unggahToqoo(u, bukuToqoo({ Stok: [["1", "Satu"], ["7", "Tujuh"]] }));
    await waitFor(() => expect(ringkas()).toContain("2 dari 2"));
    await muat(u);
    expect(screen.queryByRole("list", { name: "ID Toqoo yang pindah" })).toBeNull();
    await unggah(u, berkasBarang([barang("M-1"), barang("M-2", { toqoo: "1" })], [satuan("M-1", "lembar"), satuan("M-2", "lembar")]));
    await waitFor(() => expect(ringkas()).toContain("1 dari 1"));
    const akhir = await muat(u);
    const k = async (toko: string) => (await a.katalogKasir(toko, 5000, 0)).filter((x) => x.kode.startsWith("M-")).map((x) => [x.kode, x.namaToqoo]);
    expect(await k(CV)).toEqual([["M-1", "Tujuh"], ["M-2", "Satu"]]);
    expect(akhir.textContent).toContain("ID Toqoo yang pindah ke barang lain: 1");
    expect(isiDaftar("ID Toqoo yang pindah")).toEqual(["1: dari M-1 ke M-2"]);
    // to the other store's item: the last name leaves M-2
    await unggah(u, berkasBarang([barang("M-2"), barang("M-2-P", { toqoo: "1", toko: "Toko kedua" })], [satuan("M-2", "lembar"), satuan("M-2-P", "lembar")]));
    await waitFor(() => expect(ringkas()).toContain("1 dari 1"));
    await muat(u);
    expect(isiDaftar("ID Toqoo yang pindah")).toEqual(["1: dari M-2 ke M-2-P"]);
    expect([await k(CV), await k(TOKO2)]).toEqual([[["M-1", "Tujuh"], ["M-2", null]], [["M-2-P", "Satu"]]]);
  });

  it("the first 50 are listed and the rest is counted", async () => {
    const u = userEvent.setup();
    await siap();
    const ids = Array.from({ length: 51 }, (_, i) => `P${i + 1}`).join(",");
    await unggah(u, berkasBarang([barang("M-1", { toqoo: ids }), barang("M-2")], [satuan("M-1", "lembar"), satuan("M-2", "lembar")]));
    await muat(u);
    await unggah(u, berkasBarang([barang("M-1"), barang("M-2", { toqoo: ids })], [satuan("M-1", "lembar"), satuan("M-2", "lembar")]));
    const akhir = await muat(u);
    expect(isiDaftar("ID Toqoo yang pindah")).toHaveLength(50);
    expect(akhir.textContent).toContain("Dan 1 ID lainnya.");
  });
});
