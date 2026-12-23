// Barang import with the optional Toqoo file (Laporan Stok Aktual): the names of the item file's Toqoo IDs are sent as `toqoo` rows,
// in calls of their own after the item parts (spec 4.5). Every item, ID, name and number is invented.
import { MuatanImporBarang } from "@pos/kontrak";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { bacaNamaToqoo, bagiBagianToqoo, BATAS_BYTE_BAGIAN, cekBarang, cocokkanToqoo, JUDUL_BARANG, JUDUL_HARGA, muatanBagian, pengaturanImporBarang } from "../src/data/barang-impor.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { tulisXlsx } from "../src/data/xlsx-tulis.ts";
import type { Sel } from "../src/data/xlsx.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { barang, berkasBarang, satuan } from "./barang-bantu.ts";
import { CV, SEKARANG } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const muatan = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "impor_barang").map((l) => l.muatan as { batch_impor: string; barang: M[]; satuan_harga: M[]; toqoo?: M[] });
const nama = (a: AdapterPalsu) => Object.fromEntries(a.master.toqoo.map((t) => [t.kode, t.nama]));
afterEach(() => vi.restoreAllMocks());
beforeEach(() => { pengaturanImporBarang.batasByte = BATAS_BYTE_BAGIAN; });

const JUDUL_STOK = ["ID/Kode SKU", "Nama SKU", "Tipe SKU", "Stok", "Satuan"];
/** Laporan Stok Aktual as a workbook with text cells: rows of [ID, name, ...]. */
function berkasToqoo(baris: (string | null)[][], judul: string[] = JUDUL_STOK): ArrayBuffer {
  const b = tulisXlsx([{ nama: "Stok", kolom: judul.map((j) => ({ judul: j, jenis: "teks" as const })), baris }]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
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
const unggah = async (u: U, bytes: ArrayBuffer) => u.upload(await screen.findByLabelText("Berkas templat barang"), new File([bytes], "templat-barang-isi.xlsx"));
const unggahToqoo = async (u: U, bytes: ArrayBuffer) => u.upload(await screen.findByLabelText("Berkas Laporan Stok Aktual Toqoo"), new File([bytes], "stok-toqoo.xlsx"));
const muat = async (u: U) => {
  await u.click(screen.getByRole("button", { name: /^(Muat|Lanjutkan)$/ }));
  await screen.findByText(/Selesai: /);
};
const ringkas = () => screen.getByTestId("ringkas-toqoo").textContent;

describe("bacaNamaToqoo", () => {
  it("finds the two headings below other rows and among other columns; reads text and number IDs; skips rows without an ID or a name", () => {
    const h = bacaNamaToqoo([
      [["Sheet tanpa judul"]],
      [
        ["Laporan Stok Aktual"],
        [],
        ["Lokasi SKU", " nama  sku ", "Harga Modal", "id/kode sku", "Satuan"],
        ["Rak A", "Papan Contoh Putih", 1000, "10023", "lbr"],
        [],
        ["Rak A", 4500, 1000, 10024, "lbr"],
        ["Rak A", null, 1000, "10025", "lbr"],
        ["Rak A", "Tanpa ID", 1000, "  ", "lbr"],
        ["Rak B", "Papan Contoh Putih", 1000, "10023", "lbr"],
        ["Rak B", "Nama Lain", 1000, "tq-ab", "lbr"],
        ["Rak B", "Nama Beda", 1000, "TQ-AB", "lbr"],
      ],
    ]);
    expect([...h!.nama]).toEqual([
      ["10023", [{ baris: 4, kode_toqoo: "10023", nama_toqoo: "Papan Contoh Putih" }]], // the same name twice is not two names
      ["10024", [{ baris: 6, kode_toqoo: "10024", nama_toqoo: "4500" }]],
      // [rev 3.56] every name of an ID is kept (cocokkanToqoo decides), not the first with a flag
      ["tq-ab", [{ baris: 10, kode_toqoo: "tq-ab", nama_toqoo: "Nama Lain" }, { baris: 11, kode_toqoo: "TQ-AB", nama_toqoo: "Nama Beda" }]],
    ]);
    expect(h!.lembar).toEqual([{ nama: "Lembar 2", baris: 5 }]);
  });

  it("null when a heading is missing", () => {
    expect(bacaNamaToqoo([[["ID/Kode SKU", "Stok"], ["1", 2]], [["Nama SKU"], ["x"]]])).toBeNull();
    expect(bacaNamaToqoo([])).toBeNull();
  });
});

describe("the name parts", () => {
  const harga: Sel[][] = [[...JUDUL_HARGA], ["B-1", "lembar", "1", "100000"], ["B-2", "lembar", "1", "100000"]];
  const baris = (kode: string, id: Sel, toko = "CV"): Sel[] => [kode, "Papan Uji", id, "Plywood", toko, "lembar", null, null, null, null, null, null, null];
  const h = cekBarang([[...JUDUL_BARANG], baris("B-1", "TQ-1, tq-2 ,TQ-3"), baris("B-2", 77, "Toko kedua")], harga, { CV: "CV Contoh", TOKO2: "Toko Contoh" });
  const toqoo = bacaNamaToqoo([[["ID/Kode SKU", "Nama SKU"], ["TQ-1", "Satu"], ["TQ-2", "Dua"], ["77", "Tujuh"], ["TQ-LAIN", "Lain"]]])!;

  it("pairs every ID of a cell (and a number cell), lists the IDs without a name with their row, and ignores IDs that are not in the item file", () => {
    const c = cocokkanToqoo(h.grup, toqoo);
    expect(c.kirim.map((k) => [k.toko, k.row.kode_toqoo, k.row.nama_toqoo, k.row.baris])).toEqual([["CV", "TQ-1", "Satu", 2], ["CV", "TQ-2", "Dua", 3], ["TOKO2", "77", "Tujuh", 4]]);
    expect(c.tanpa).toEqual([{ id: "TQ-3", kode: "B-1", baris: 2 }]);
  });

  it("parts per store, small ones when the limit is small, each a payload the action's schema accepts", () => {
    const c = cocokkanToqoo(h.grup, toqoo);
    const satu = bagiBagianToqoo(c.kirim);
    expect(satu.map((b) => [b.toko, b.toqoo!.length])).toEqual([["CV", 2], ["TOKO2", 1]]);
    const kecil = bagiBagianToqoo(c.kirim, 1);
    expect(kecil.map((b) => b.toqoo!.length)).toEqual([1, 1, 1]);
    const m = muatanBagian(satu[0]!, "uji", 3);
    expect(m).toEqual({ versi: 1, batch_impor: "uji-3", barang: [], satuan_harga: [], toqoo: [{ baris: 2, kode_toqoo: "TQ-1", nama_toqoo: "Satu" }, { baris: 3, kode_toqoo: "TQ-2", nama_toqoo: "Dua" }] });
    expect(MuatanImporBarang.parse(m).toqoo).toEqual(m.toqoo);
    expect(muatanBagian({ toko: "CV", barang: [], satuan_harga: [], jumlah: { barang: 0, satuan: 0, harga: 0 } }, "uji", 1)).not.toHaveProperty("toqoo");
  });
});

const BARANG = () => berkasBarang(
  [barang("Q-1", { toqoo: "TQ-1, TQ-2" }), barang("Q-2", { toqoo: "900", toko: "Toko kedua" }), barang("Q-3")],
  [satuan("Q-1", "lembar"), satuan("Q-2", "lembar"), satuan("Q-3", "lembar")],
);
const TOQOO = () => berkasToqoo([
  ["TQ-1", "Papan Lama Satu", "x", "5", "lbr"],
  [null, null, null, null, null],
  ["TQ-2", "Papan Lama Dua", null, null, null],
  ["900", "Papan Lama Sembilan", null, null, null],
  ["TQ-BUKAN", "Tidak di berkas barang", null, null, null],
]);

describe("the Impor barang screen with a Toqoo file", () => {
  it("previews the count, sends the names after the items, and the fake stores them", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, BARANG());
    await screen.findByTestId("ringkas-cek");
    expect(ringkas()).toBe("Tidak ada berkas Toqoo yang dipakai: nama Toqoo tidak diubah.");
    await unggahToqoo(u, TOQOO());
    await waitFor(() => expect(ringkas()).toBe("Nama Toqoo: 3 dari 3 ID Toqoo di berkas barang mendapat nama."));
    await muat(u);
    const m = muatan(a);
    expect(m.map((x) => [x.barang.length, x.toqoo?.length])).toEqual([[2, undefined], [1, undefined], [0, 2], [0, 1]]);
    expect(m.slice(0, 2).every((x) => !("toqoo" in x))).toBe(true);
    expect(m[2]!.toqoo).toEqual([{ baris: 2, kode_toqoo: "TQ-1", nama_toqoo: "Papan Lama Satu" }, { baris: 4, kode_toqoo: "TQ-2", nama_toqoo: "Papan Lama Dua" }]);
    for (const x of m) expect(() => MuatanImporBarang.parse(x)).not.toThrow();
    expect(new Set(m.map((x) => x.batch_impor)).size).toBe(4);
    expect(nama(a)).toEqual({ "TQ-1": "Papan Lama Satu", "TQ-2": "Papan Lama Dua", "900": "Papan Lama Sembilan" });
    const q1 = (await a.katalogKasir(CV, 5000, 0)).find((x) => x.kode === "Q-1")!;
    expect(q1.namaToqoo).toBe("Papan Lama Satu\nPapan Lama Dua");
    expect(within(screen.getByRole("table", { name: "Bagian impor" })).getAllByText("Dimuat: nama Toqoo terkirim")).toHaveLength(2);
  });

  it("the Toqoo file may be picked first, and a load split into many parts sends every item part before any name part", async () => {
    pengaturanImporBarang.batasByte = 1;
    const u = userEvent.setup();
    const a = await siap();
    await unggahToqoo(u, TOQOO());
    await unggah(u, BARANG());
    await screen.findByTestId("ringkas-toqoo");
    await muat(u);
    const m = muatan(a);
    expect(m.map((x) => [x.barang.length, x.toqoo?.length ?? 0])).toEqual([[1, 0], [1, 0], [1, 0], [0, 1], [0, 1], [0, 1]]);
    expect(new Set(m.map((x) => x.batch_impor)).size).toBe(6);
    expect(nama(a)).toEqual({ "TQ-1": "Papan Lama Satu", "TQ-2": "Papan Lama Dua", "900": "Papan Lama Sembilan" });
  });

  it("without the Toqoo file no call has a toqoo key and no name changes", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, BARANG());
    await screen.findByTestId("ringkas-cek");
    await muat(u);
    expect(muatan(a)).toHaveLength(2);
    expect(muatan(a).some((x) => "toqoo" in x)).toBe(false);
    expect(Object.values(nama(a))).toEqual([undefined, undefined, undefined]);
  });

  it("picked after the items were loaded, only the name parts are sent", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, BARANG());
    await screen.findByTestId("ringkas-cek");
    await muat(u);
    await unggahToqoo(u, TOQOO());
    await waitFor(() => expect(screen.queryByText(/Selesai: /)).toBeNull());
    await muat(u);
    expect(muatan(a).map((x) => [x.barang.length, x.toqoo?.length ?? 0])).toEqual([[2, 0], [1, 0], [0, 2], [0, 1]]);
    expect(Object.values(nama(a))).toHaveLength(3);
    expect(Object.values(nama(a))).not.toContain(undefined);
  });

  it("IDs that Toqoo's file does not name are counted and the first 20 listed with their row; the items load as before", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const ids = Array.from({ length: 23 }, (_, i) => `ZZ-${i + 1}`);
    await unggah(u, berkasBarang([barang("R-1", { toqoo: "TQ-1" }), barang("R-2", { toqoo: ids.join(",") })], [satuan("R-1", "lembar"), satuan("R-2", "lembar")]));
    await unggahToqoo(u, TOQOO());
    await waitFor(() => expect(ringkas()).toContain("Nama Toqoo: 1 dari 24 ID Toqoo di berkas barang mendapat nama."));
    expect(ringkas()).toContain("23 ID Toqoo tidak ada di berkas Toqoo (atau tanpa nama); barangnya tetap dimuat:");
    const daftar = within(screen.getByRole("list", { name: "ID Toqoo tanpa nama" })).getAllByRole("listitem");
    expect(daftar).toHaveLength(20);
    expect(daftar[0]!.textContent).toBe("baris 3: ZZ-1 (R-2)");
    expect(ringkas()).toContain("Dan 3 ID lainnya.");
    await muat(u);
    expect(muatan(a).map((x) => [x.barang.length, x.toqoo?.length ?? 0])).toEqual([[2, 0], [0, 1]]);
    expect(nama(a)["ZZ-1"]).toBeUndefined();
    expect(nama(a)["TQ-1"]).toBe("Papan Lama Satu");
  });

  it("a wrong Toqoo file says why in Indonesian and the items can still be loaded without names", async () => {
    const u = userEvent.setup();
    const a = await siap();
    await unggah(u, BARANG());
    await screen.findByTestId("ringkas-cek");
    await unggahToqoo(u, TOQOO());
    await waitFor(() => expect(ringkas()).toContain("3 dari 3"));
    // the earlier, good file is dropped with the wrong one: what is shown is what is sent
    await unggahToqoo(u, berkasToqoo([["TQ-1", "5"]], ["ID/Kode SKU", "Stok"]));
    await screen.findByText('Berkas Toqoo tidak dipakai: tidak ada kolom "ID/Kode SKU" dan "Nama SKU". Pakai ekspor Laporan Stok Aktual dari Toqoo.');
    expect(ringkas()).toBe("Tidak ada berkas Toqoo yang dipakai: nama Toqoo tidak diubah.");
    await unggahToqoo(u, new TextEncoder().encode("bukan xlsx").buffer as ArrayBuffer);
    await screen.findByText("Berkas Toqoo tidak dipakai: Berkas bukan .xlsx");
    await muat(u);
    expect(muatan(a).some((x) => "toqoo" in x)).toBe(false);
  });
});

describe("the fake impor_barang with toqoo rows", () => {
  it("an ID on no item is warned and creates nothing; a name over 100 characters is cut; an empty name keeps the stored one", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("pemilik@contoh.test", "sandi123");
    const kirim = (toqoo: M[], extra: M = {}) => a.aksiSekali("impor_barang", CV, kunciBaru(), { versi: 1, batch_impor: "uji", toqoo, ...extra });
    await kirim([], { barang: [{ baris: 2, a: "F-1", b: "Papan Uji", c: "TQ-F", d: "HPL", e: "CV", f: "lembar" }], satuan_harga: [{ baris: 2, a: "F-1", b: "lembar", c: "1", d: "1000" }] });
    const j = await kirim([{ baris: 2, kode_toqoo: "tq-f", nama_toqoo: "n".repeat(101) }, { baris: 3, kode_toqoo: "TQ-TAK-ADA", nama_toqoo: "X" }]);
    expect(j.ok, JSON.stringify(j.rincian)).toBe(true);
    expect((j.data as { laporan: { peringatan: { lembar: string; baris: number }[] } }).laporan.peringatan.map((p) => [p.lembar, p.baris])).toEqual([["Toqoo", 2], ["Toqoo", 3]]);
    expect(nama(a)).toEqual({ "TQ-F": "n".repeat(100) });
    await kirim([{ baris: 2, kode_toqoo: "TQ-F", nama_toqoo: " " }]);
    expect(nama(a)).toEqual({ "TQ-F": "n".repeat(100) });
  });
});
