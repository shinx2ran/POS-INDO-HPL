// [rev 3.56] The Toqoo names on the item import page, which decide the sales the opening load takes out of the counted stock: an ID with two
// names is listed and not sent, an old-stock item uses its twin's name and an item with neither is listed, a name over 100 characters is
// listed, every visible sheet is read, and a moved ID is shown. A stored ID that the file no longer has, one name on two items of a store and
// an ID kept as a number of 16 digits or more are listed or refused. Every item, ID, name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import {
  bacaNamaToqoo, BATAS_BYTE_BAGIAN, cekBarang, cocokkanToqoo, JUDUL_BARANG, JUDUL_HARGA, JUDUL_KEMBARAN, JUDUL_MEREK, type KatalogDikenal, namaLembarTerlihat,
  namaToqooSama, pengaturanImporBarang, ringkasNamaToqoo,
} from "../src/data/barang-impor.ts";
import type { BarisKatalog } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { tulisXlsx } from "../src/data/xlsx-tulis.ts";
import { namaLembar, type Sel } from "../src/data/xlsx.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { barang, berkasBarang, JUDUL_BARANG_V7, satuan } from "./barang-bantu.ts";
import { CV, SEKARANG, TOKO2 } from "./bantu.ts";
import { xlsxDuaLembar, zipLengkap } from "./xlsx-bantu.ts";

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

/** Rows as <sheetData> text: a number as a number cell, as Excel keeps a typed or pasted number. */
const barisXml = (baris: readonly (readonly Sel[])[]) => baris.map((r, i) => `<row r="${i + 1}">${r.map((v, k) => (v === null ? "" : typeof v === "number"
  ? `<c r="${String.fromCharCode(65 + k)}${i + 1}"><v>${v}</v></c>` : `<c r="${String.fromCharCode(65 + k)}${i + 1}" t="inlineStr"><is><t>${v}</t></is></c>`)).join("")}</row>`).join("");

/** The fake with the stored Toqoo IDs in its catalogue rows, as VKatalog gives them. */
function denganIdToqoo(a: AdapterPalsu) {
  const isi = (rows: BarisKatalog[]) => rows.map((x) => ({ ...x, kodeToqoo: a.master.kodeToqoo(x.barangId) }));
  const [penuh, sejak] = [a.katalogKasir.bind(a), a.katalogKasirSejak.bind(a)];
  a.katalogKasir = async (...x) => isi(await penuh(...x));
  a.katalogKasirSejak = async (...x) => isi(await sejak(...x));
  return a;
}
async function siap() {
  const a = denganIdToqoo(new AdapterPalsu({ sekarang: () => SEKARANG }));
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

  it("[rev 3.56] so is an item whose twin is, or may be, in a store whose catalogue the device does not hold", () => {
    const pasti = (grup: ReturnType<typeof cek>, katalog: KatalogDikenal) => Object.values(hitung(grup, katalog)).map((x) => [x.tanpa.map((t) => t.kode), x.pasti]);
    // the twin that column O names, the twin that is stored, and an item that an unseen old-stock item may point to
    expect(pasti(cek([["W-1-P", null, "Toko kedua", "W-1"]]), { CV: null, TOKO2: [] })).toEqual([[["W-1-P"], false]]);
    expect(pasti(cek([["W-1-P", null, "Toko kedua"]]), { CV: null, TOKO2: [simpan("W-1-P", { kembaranId: "id-W-1" })] })).toEqual([[["W-1-P"], false]]);
    expect(pasti(cek([["W-1", null]]), { CV: [simpan("W-1")], TOKO2: null })).toEqual([[["W-1"], false]]);
    // both copies are there: certain
    expect(pasti(cek([["W-1-P", null, "Toko kedua", "W-1"]]), { CV: [simpan("W-1")], TOKO2: [] })).toEqual([[["W-1-P"], true]]);
  });

  it("[rev 3.56] the page says which store's names were not checked", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const asli = a.katalogKasir;
    a.katalogKasir = async (t, ...x) => { if (t === TOKO2) throw new GalatTransport("Failed to fetch"); return asli(t, ...x); };
    await unggah(u, berkasBarang([barang("W-1")], [satuan("W-1", "lembar")]));
    await unggahToqoo(u, bukuToqoo({ Stok: [["900", "Papan Kembar"]] }));
    expect((await screen.findByTestId("ringkas-tanpa-toqoo")).textContent).toContain("Nama Toqoo yang sudah tersimpan di toko kembarannya tidak bisa diperiksa di perangkat ini.");
  });

  it("[rev 3.56] one name on two items: the twin's name counts for an item without one, a name moves with its ID and gives way to the one that is sent", () => {
    const sama = (grup: ReturnType<typeof cek>, katalog: KatalogDikenal) => Object.fromEntries(Object.entries(namaToqooSama(grup, cocokkanToqoo(grup, TOQOO), katalog))
      .map(([t, d]) => [t, d.map((x) => [x.nama, ...x.barang.map((b) => b.kode)])]));
    // T-1-P goes by the name of its twin T-1, and T-2-P has the same name: the twins themselves are no such pair
    expect(sama(cek([["T-1", 900]]), { CV: [simpan("T-1")], TOKO2: [simpan("T-1-P", { kembaranId: "id-T-1" })] })).toEqual({});
    expect(sama(cek([["T-1", 900], ["T-1-P", null, "Toko kedua", "T-1"]]), { CV: [], TOKO2: [simpan("T-2-P", { kodeToqoo: "7", namaToqoo: "satu" })] })).toEqual({ TOKO2: [["satu", "T-1-P", "T-2-P"]] });
    // 11 moves from S-1 to S-2 with its name: S-3 shares it with S-2 now
    const katalog = { CV: [simpan("S-1", { kodeToqoo: "11", namaToqoo: "Lama" }), simpan("S-3", { kodeToqoo: "13", namaToqoo: "LAMA" })], TOKO2: [] };
    expect(sama(cek([["S-1", null], ["S-2", 11]]), katalog)).toEqual({ CV: [["LAMA", "S-2", "S-3"]] });
    // the name sent for 900 replaces the stored one, also when the catalogue does not say whose name it is (two IDs, one name)
    expect(sama(cek([["S-4", 900], ["S-5", 12]]), { CV: [simpan("S-4", { kodeToqoo: "900", namaToqoo: "Usang" }), simpan("S-5", { kodeToqoo: "12", namaToqoo: "Usang" })], TOKO2: [] })).toEqual({});
    expect(sama(cek([["S-6", 14], ["S-7", 900]]), { CV: [simpan("S-6", { kodeToqoo: "14\n900", namaToqoo: "Satu" })], TOKO2: [] })).toEqual({});
    // two stored items that are not in the file are not this file's business
    expect(sama(cek([["S-8", null]]), { CV: [simpan("S-9", { kodeToqoo: "15", namaToqoo: "Dobel" }), simpan("S-10", { kodeToqoo: "16", namaToqoo: "Dobel" })], TOKO2: [] })).toEqual({});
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

const halaman = () => screen.getByRole("region", { name: "Impor barang" }).textContent!;
const tombolMuat = () => screen.getByRole<HTMLButtonElement>("button", { name: /^(Muat|Lanjutkan)$/ });

describe("[rev 3.56] a stored Toqoo ID that is no longer in column C", () => {
  const JUDUL_MENEMPEL = "ID Toqoo yang masih menempel pada barang (tidak ada lagi di kolom C): ";

  it("a corrected and a cleared cell: the preview and the end report list the old ID per store; Muat is not blocked", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggahToqoo(u, bukuToqoo({ Stok: [["900", "Produk A"], ["901", "Produk B"], ["902", "Produk C"]] }));
    const s = ["X-1", "X-2", "X-3-P"].map((k) => satuan(k, "lembar"));
    await unggah(u, berkasBarang([barang("X-1", { toqoo: "901" }), barang("X-2", { toqoo: "902" }), barang("X-3-P", { toqoo: "903", toko: "Toko kedua" })], s));
    await muat(u);
    expect(screen.queryByTestId("ringkas-menempel")).toBeNull();
    await unggah(u, berkasBarang([barang("X-1", { toqoo: "900" }), barang("X-2"), barang("X-3-P", { toko: "Toko kedua" })], s));
    const t = (await screen.findByTestId("ringkas-menempel")).textContent!;
    expect(t).toContain(`${JUDUL_MENEMPEL}3`);
    expect(t).toContain("Selama ID itu menempel, penjualan produk Toqoo itu setelah stok dihitung dikurangi dari stok awal barang ini. Kalau ID itu milik barang lain, isi ID itu di kolom C barang yang benar, lalu muat lagi: ID itu pindah ke sana.");
    expect(isiDaftar("ID Toqoo yang masih menempel CV Contoh Jaya")).toEqual(["baris 2: 901 (X-1)", "baris 3: 902 (X-2)"]);
    expect(isiDaftar("ID Toqoo yang masih menempel Toko Contoh Dua")).toEqual(["baris 4: 903 (X-3-P)"]);
    expect(tombolMuat().disabled).toBe(false);
    const akhir = await muat(u);
    expect(akhir.textContent).toContain(`${JUDUL_MENEMPEL}3`);
    expect(within(akhir).getByRole("list", { name: "ID Toqoo yang masih menempel CV Contoh Jaya (laporan)" }).textContent).toContain("baris 2: 901 (X-1)");
    // what the list warns of: the item really keeps both
    expect(nama(a)).toEqual({ "900": "Produk A", "901": "Produk B", "902": "Produk C", "903": undefined });
    // the remedy it gives: 901 in column C of the item it belongs to
    await unggah(u, berkasBarang([barang("X-1", { toqoo: "900" }), barang("X-2", { toqoo: "902, 901" })], s.slice(0, 2)));
    expect(screen.queryByTestId("ringkas-menempel")).toBeNull();
    expect((await muat(u)).textContent).not.toContain("menempel");
    expect(isiDaftar("ID Toqoo yang pindah")).toEqual(["901: dari X-1 ke X-2"]);
  });

  it("the items whose cell holds another ID come first, the first 50 are listed and the rest is counted; the same IDs in another spelling are not listed", async () => {
    const u = userEvent.setup();
    await siap();
    const n = Array.from({ length: 52 }, (_, i) => `N-${i + 1}`);
    const s = [...n, "N-90"].map((x) => satuan(x, "lembar"));
    await unggah(u, berkasBarang([...n.map((x) => barang(x, { toqoo: `T${x}` })), barang("N-90", { toqoo: "tq-1, TQ-2" })], s));
    await muat(u);
    await unggah(u, berkasBarang([...n.map((x) => barang(x)), barang("N-90", { toqoo: "TQ-1" })], s));
    const daftar = isiDaftar("ID Toqoo yang masih menempel CV Contoh Jaya");
    expect(daftar).toHaveLength(50);
    expect(daftar.slice(0, 2)).toEqual(["baris 54: TQ-2 (N-90)", "baris 2: TN-1 (N-1)"]);
    expect(screen.getByTestId("ringkas-menempel").textContent).toContain("Dan 3 ID lainnya.");
  });

  it("a file without any ID in column C, such as the downloaded price list, lists nothing; one ID in the file brings the list back", async () => {
    const u = userEvent.setup();
    await siap();
    const s = ["X-1", "X-2"].map((k) => satuan(k, "lembar"));
    await unggah(u, berkasBarang([barang("X-1", { toqoo: "901" }), barang("X-2", { toqoo: "902" })], s));
    await muat(u);
    await unggah(u, berkasBarang([barang("X-1"), barang("X-2")], s));
    expect(tombolMuat().disabled).toBe(false);
    expect(screen.queryByTestId("ringkas-menempel")).toBeNull();
    expect((await muat(u)).textContent).not.toContain("menempel");
    await unggah(u, berkasBarang([barang("X-1"), barang("X-2", { toqoo: "902" })], s));
    expect(isiDaftar("ID Toqoo yang masih menempel CV Contoh Jaya")).toEqual(["baris 2: 901 (X-1)"]);
  });
});

describe("[rev 3.56] a Toqoo ID kept as a number of 16 digits or more", () => {
  const ALASAN = "ID Toqoo tersimpan sebagai angka 16 digit atau lebih, jadi digit terakhirnya tidak bisa dipercaya: ubah format sel ke Teks, lalu ketik ulang ID-nya";

  it("in the item file: a row error, the item is not sent and takes no name of a neighbour; 15 digits, and text, are fine", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const kode: [string, Sel][] = [["X-1", 3200000000012340], ["X-2", 999999999999999], ["X-3", "3200000000012341"], ["X-4", 1000000000000000]];
    await unggah(u, xlsxDuaLembar({
      barang: barisXml([JUDUL_BARANG, ...kode.map(([k, id]) => [k, "Papan Uji", id, "Plywood", "CV", "lembar"])]),
      harga: barisXml([JUDUL_HARGA, ...kode.map(([k]) => [k, "lembar", 1, 100000])]),
    }));
    await unggahToqoo(u, bukuToqoo({ Stok: [["3200000000012340", "Produk Tetangga"], ["3200000000012341", "Produk Benar"], ["999999999999999", "Produk Pendek"]] }));
    await waitFor(() => expect(ringkas()).toContain("2 dari 2"));
    const salah = within(screen.getByRole("table", { name: "Baris dilewati" })).getAllByRole("row").map((r) => r.textContent);
    expect(salah).toContain(`Barang2C${ALASAN}`);
    expect(salah).toContain(`Barang5C${ALASAN}`);
    expect(salah.filter((x) => x!.startsWith("Barang"))).toHaveLength(2);
    await muat(u);
    expect(nama(a)).toEqual({ "999999999999999": "Produk Pendek", "3200000000012341": "Produk Benar" });
  });

  it("in the Toqoo file: the name is not used, and the page says how many rows", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, berkasBarang([barang("X-1", { toqoo: "3200000000012340" }), barang("X-2", { toqoo: "77" })], [satuan("X-1", "lembar"), satuan("X-2", "lembar")]));
    await unggahToqoo(u, xlsxDuaLembar({ barang: barisXml([JUDUL, [3200000000012340, "Produk Tetangga"], [77, "Produk Pendek"], [3200000000012340, null]]) }));
    expect((await screen.findByTestId("lembar-toqoo")).textContent).toBe("Berkas Toqoo dibaca: lembar “Barang” (1 baris).");
    expect(halaman()).toContain("1 baris berkas Toqoo tidak dipakai: ID-nya tersimpan sebagai angka 16 digit atau lebih, jadi digit terakhirnya tidak bisa dipercaya. Pakai ekspor Toqoo yang ID-nya tersimpan sebagai teks.");
    expect(isiDaftar("ID Toqoo tanpa nama")).toEqual(["baris 2: 3200000000012340 (X-1)"]);
    await muat(u);
    expect(terkirim(a)).toEqual([["77", "Produk Pendek"]]);
    await unggahToqoo(u, bukuToqoo({ Stok: [["77", "Produk Pendek"]] }));
    await waitFor(() => expect(halaman()).not.toContain("baris berkas Toqoo tidak dipakai"));
  });
});

describe("[rev 3.56] a moved ID of a load that did not finish", () => {
  it("is shown as soon as its part is loaded, stays when the corrected file (or an unreadable one) is picked, and goes after a finished load", async () => {
    const u = userEvent.setup();
    await siap();
    await unggah(u, berkasBarang([barang("M-1", { toqoo: "1" })], [satuan("M-1", "lembar")]));
    await muat(u);
    const berkas = (kembar: string) => berkasBarang([barang("M-1"), barang("M-2", { toqoo: "1" }), barang("M-3-P", { toko: "Toko kedua", kembaran: kembar })],
      [satuan("M-1", "lembar"), satuan("M-2", "lembar"), satuan("M-3-P", "lembar")], { judulBarang: JUDUL_BARANG_V7 });
    await unggah(u, berkas("M-SALAH"));
    expect(screen.queryByRole("list", { name: "ID Toqoo yang pindah" })).toBeNull();
    await u.click(tombolMuat());
    await screen.findByRole("table", { name: "Baris salah" });
    expect(halaman(), "the CV part moved the ID, the Toko kedua part is refused").toContain("ID Toqoo yang pindah ke barang lain: 1");
    expect(isiDaftar("ID Toqoo yang pindah")).toEqual(["1: dari M-1 ke M-2"]);
    await u.upload(screen.getByLabelText("Berkas templat barang"), new File(["x"], "rusak.xlsx"));
    await screen.findByText("Berkas bukan .xlsx");
    expect(isiDaftar("ID Toqoo yang pindah")).toEqual(["1: dari M-1 ke M-2"]);
    await unggah(u, berkas("M-2"));
    expect(isiDaftar("ID Toqoo yang pindah")).toEqual(["1: dari M-1 ke M-2"]);
    const akhir = await muat(u);
    expect(akhir.textContent).toContain("ID Toqoo yang pindah ke barang lain: 1");
    expect(isiDaftar("ID Toqoo yang pindah")).toEqual(["1: dari M-1 ke M-2"]);
    await unggah(u, berkas("M-2"));
    expect(screen.queryByRole("list", { name: "ID Toqoo yang pindah" })).toBeNull();
  });
});

describe("[rev 3.56] one Toqoo name on two items of a store", () => {
  it("is listed with the items (capitals and spaces apart, cut at 100 characters), also one that is not in the file; the other store's item is not", async () => {
    const u = userEvent.setup();
    await siap();
    const s = (...k: string[]) => k.map((x) => satuan(x, "lembar"));
    await unggahToqoo(u, bukuToqoo({ Stok: [["1", "Papan Sama"], ["2", "papan  SAMA"], ["3", `${"y".repeat(100)}a`], ["4", `${"y".repeat(100)}b`], ["5", "Papan Lama"], ["6", "Papan Lama"], ["7", "Papan Sama"], ["8", "Papan Sendiri"]] }));
    await unggah(u, berkasBarang([barang("S-5", { toqoo: "5" })], s("S-5")));
    expect(screen.queryByTestId("ringkas-nama-sama")).toBeNull();
    await muat(u);
    await unggah(u, berkasBarang([barang("S-1", { toqoo: "1" }), barang("S-2", { toqoo: "2" }), barang("S-3", { toqoo: "3" }), barang("S-4", { toqoo: "4" }), barang("S-6", { toqoo: "6" }),
      barang("S-7-P", { toqoo: "7", toko: "Toko kedua" }), barang("S-8", { toqoo: "8" })], s("S-1", "S-2", "S-3", "S-4", "S-6", "S-7-P", "S-8")));
    const t = screen.getByTestId("ringkas-nama-sama").textContent!;
    expect(t).toContain("CV Contoh Jaya: 3 nama Toqoo dipakai lebih dari satu barang. Penjualan Toqoo dengan nama ini setelah stok dihitung tidak bisa dikurangi otomatis:");
    expect(isiDaftar("Nama Toqoo yang sama CV Contoh Jaya")).toEqual([
      "“Papan Sama”: S-1 (baris 2) dan S-2 (baris 3)",
      `“${"y".repeat(100)}”: S-3 (baris 4) dan S-4 (baris 5)`,
      "“Papan Lama”: S-6 (baris 6) dan S-5 (tidak di berkas ini)",
    ]);
    expect(t).not.toContain("Toko Contoh Dua");
    expect(tombolMuat().disabled).toBe(false);
  });
});
