// [rev 3.56] Pesanan pembelian, Penyesuaian stok, Hitung stok and Stok opname: one press is one record, also when the button is pressed again
// around the answer or while the page is read again; the same entry on purpose is a second one; a refusal that lands after the screen was left is
// told once when it is opened again. Every name and number is invented.
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { kunciBaru } from "../src/data/kirim.ts";
import { id } from "../src/data/palsu-dasar.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, SEKARANG, satuanDari } from "./bantu.ts";
import { hitung, isiPersetujuan, ke, kiriman, siapLayar, simpananNiat, tekanTerus, teksAlert, tolakSetelahPergi, type U } from "./tekan-bantu.tsx";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG }); });
afterEach(() => { vi.useRealTimers(); });

const PEMILIK = "pemilik@contoh.test";
const ADMIN = "admin@contoh.test";
const LAMINASI = id(1, "5e");
type M = Record<string, unknown>;
const ada = (teks: string | RegExp) => screen.queryByText(teks) !== null;
async function aksi(a: AdapterPalsu, nama: string, muatan: M) {
  const j = await a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...muatan });
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j.data as M;
}
/** A PO waiting for the owner (made by the admin). */
async function poMenunggu(a: AdapterPalsu) {
  const s = await satuanDari(a, CV, "HPL-0001");
  a.aturAdminPenuh(CV, true);
  await a.masuk(ADMIN, "sandi123");
  const d = await aksi(a, "simpan_po", { supplier_id: LAMINASI, harga_termasuk_ppn: false, catatan: null, baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "3", harga_satuan: 100_000 }] });
  await a.masuk(PEMILIK, "sandi123");
  return d.pesanan_pembelian as { id: string; nomor: string };
}
const semuaPo = async (a: AdapterPalsu) => kiriman(a, "simpan_po").length;

async function isiPo(u: U) {
  const sup = await screen.findByRole("combobox", { name: "Supplier" });
  await waitFor(() => expect(within(sup).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(sup, LAMINASI);
  await u.type(screen.getByLabelText("Cari barang"), "HPL-0001");
  await u.click(await within(await screen.findByRole("list", { name: "Pilihan barang" })).findByRole("button", { name: /HPL-0001/ }));
  await u.type(screen.getByLabelText("Harga baris 1"), "100000");
}

describe("Pesanan pembelian: a second press around the answer", () => {
  it("Simpan PO: one PO", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/po/baru");
    await isiPo(u);
    await tekanTerus("Simpan PO", () => screen.queryByRole("button", { name: "Buka PO" }) !== null);
    expect(hitung(a, "simpan_po")).toEqual([1, 1]);
  }, 60_000);

  it("the owner's decision on the PO's page: approved once, also while the page is read again; no refusal over the notice", async () => {
    let po!: { id: string; nomor: string };
    const { a, u } = await siapLayar(PEMILIK, "/po", async (x) => { po = await poMenunggu(x); });
    await u.click(await screen.findByRole("link", { name: po.nomor }));
    await screen.findByRole("group", { name: `Keputusan PO ${po.nomor}` });
    await tekanTerus("Setujui", () => ada(`PO ${po.nomor} disetujui`));
    expect(hitung(a, "putuskan_po")).toEqual([1, 1]);
    expect(teksAlert()).toEqual([]);
    // "Tutup PO" on the same page
    await u.click(await screen.findByRole("button", { name: "Tutup PO" }));
    await u.type(await screen.findByLabelText("Alasan"), "Sisa tidak dikirim");
    await tekanTerus("Tutup PO", () => screen.queryByLabelText("Alasan") === null, '[aria-label="Tutup PO"]');
    expect(kiriman(a, "tutup_po")).toHaveLength(1);
  }, 60_000);

  it("the owner's decision on Persetujuan: refused once, the PO leaves the list", async () => {
    let po!: { id: string; nomor: string };
    const { a } = await siapLayar(PEMILIK, "/persetujuan", async (x) => { po = await poMenunggu(x); });
    await screen.findByRole("group", { name: `Keputusan PO ${po.nomor}` });
    await tekanTerus("Tolak", () => ada(`PO ${po.nomor} ditolak`));
    expect(hitung(a, "putuskan_po")).toEqual([1, 1]);
    expect(teksAlert()).toEqual([]);
  }, 60_000);

  it("refusals that land after leaving: a new PO, and a decision on a PO", async () => {
    let po!: { id: string; nomor: string };
    const { a, u } = await siapLayar(PEMILIK, "/po/baru", async (x) => { po = await poMenunggu(x); });
    await isiPo(u);
    const n = await semuaPo(a);
    const kePo = async () => { await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: "Pesanan pembelian (PO)" })); await screen.findByRole("button", { name: "PO baru" }); };
    await tolakSetelahPergi(a, "simpan_po", {
      kirim: () => u.click(screen.getByRole("button", { name: "Simpan PO" })), pergi: () => ke(u, "Supplier"),
      kembali: async () => { await kePo(); await u.click(screen.getByRole("button", { name: "PO baru" })); await screen.findByLabelText("Cari barang"); },
      teks: "Belum tercatat: PO PT Contoh Laminasi, Rp 111.000",
    });
    expect(await semuaPo(a)).toBe(n);
    const bukaPo = async () => { await kePo(); await u.click(await screen.findByRole("link", { name: po.nomor })); await screen.findByRole("group", { name: `Keputusan PO ${po.nomor}` }); };
    await bukaPo();
    await tolakSetelahPergi(a, "putuskan_po", {
      kirim: () => u.click(screen.getByRole("button", { name: "Setujui" })), pergi: () => ke(u, "Supplier"), kembali: bukaPo,
      teks: `Belum tercatat: Setujui PO ${po.nomor}`,
    });
  }, 60_000);
});

describe("Penyesuaian stok: a second press around the answer", () => {
  const isi = async (u: U) => {
    const cari = await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.type(cari, "hpl-0001");
    await screen.findAllByRole("option");
    await u.keyboard("{Enter}");
    await screen.findByRole("group", { name: "Barang dipilih" });
    await u.type(await screen.findByLabelText("Jumlah"), "2");
    await u.type(screen.getByLabelText("Alasan penyesuaian"), "Barang temuan");
    await u.click(screen.getByRole("button", { name: "Minta persetujuan" }));
    await isiPersetujuan(u);
  };
  const stok = async (a: AdapterPalsu) => Number((await satuanDari(a, CV, "HPL-0001")).stokDasar);
  it("+2 lembar: approved once, booked once; the same adjustment again on purpose is a second one", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/stok/penyesuaian");
    const awal = await stok(a);
    for (const n of [1, 2]) {
      await isi(u);
      await tekanTerus("Setujui", () => screen.queryByRole("button", { name: "Penyesuaian baru" }) !== null);
      expect(hitung(a, "sesuaikan_stok")).toEqual([n, n]);
      expect(await stok(a)).toBe(awal + 2 * n);
      await u.click(screen.getByRole("button", { name: "Penyesuaian baru" }));
    }
  }, 60_000);
  it("a refusal that lands after leaving names the adjustment", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/stok/penyesuaian");
    await isi(u);
    // (the adjustment stands beside the refusal, as after a refused "Kirim ulang")
    const baris: number[] = [];
    await tolakSetelahPergi(a, "sesuaikan_stok", {
      kirim: () => u.click(screen.getByRole("button", { name: "Setujui" })), pergi: () => ke(u, "Supplier"),
      kembali: async () => { await ke(u, "Penyesuaian stok"); baris.push(screen.queryAllByText(/^Penyesuaian yang ditolak: .*\(HPL-0001\), tambah 2 lembar\.$/).length); }, teks: "",
    });
    expect(baris).toEqual([1, 0]);
  }, 60_000);
});

describe("Hitung stok and Stok opname: a second press around the answer", () => {
  const mulaiOpname = async (a: AdapterPalsu) =>
    ((await aksi(a, "mulai_opname", { jenis: "stok", lengkap: false, area: ["Gudang", "Toko"], judul: "Opname contoh", catatan: null })).stok_opname as { id: string }).id;
  const isiHitung = async (u: U) => {
    await u.type((await screen.findAllByLabelText(/^Jumlah .*HPL/))[0]!, "7");
    await u.click(screen.getByRole("button", { name: "Kirim hitungan area ini" }));
    await screen.findByRole("dialog", { name: "Kirim hitungan area ini?" });
  };
  it("an area's count: sent once", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/opname/hitung", mulaiOpname);
    await isiHitung(u);
    await tekanTerus("Kirim", () => ada(/^Hitungan area Gudang terkirim/));
    expect(hitung(a, "kirim_hitung_pc")).toEqual([1, 1]);
    expect((await a.hitungPc(CV)).kiriman).toHaveLength(1);
  }, 60_000);
  it("a refusal that lands after leaving names the area; the typing is still there", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/opname/hitung", mulaiOpname);
    await isiHitung(u);
    await tolakSetelahPergi(a, "kirim_hitung_pc", {
      kirim: () => u.click(within(screen.getByRole("dialog", { name: "Kirim hitungan area ini?" })).getByRole("button", { name: "Kirim" })),
      pergi: () => ke(u, "Supplier"), kembali: async () => { await ke(u, "Hitung stok"); await screen.findByRole("region", { name: "Lembar hitung" }); },
      teks: "Belum tercatat: Hitungan area Gudang (1 barang)",
    });
    expect((screen.getAllByLabelText(/^Jumlah .*HPL/)[0] as HTMLInputElement).value).toBe("7");
  }, 60_000);

  it("Mulai opname: one count", async () => {
    const { a, u } = await siapLayar(PEMILIK, "/opname");
    await u.click(await screen.findByRole("button", { name: "Mulai opname" }));
    await u.type(screen.getByLabelText("Judul opname"), "Opname contoh");
    await waitFor(() => expect((screen.getByLabelText("Daftar area") as HTMLTextAreaElement).value).not.toBe(""));
    await tekanTerus("Mulai", () => screen.queryByTestId("status-opname") !== null);
    expect(hitung(a, "mulai_opname")).toEqual([1, 1]);
    expect(await a.daftarOpname(CV, 10, 0)).toHaveLength(1);
  }, 60_000);

  it("on the count's page: one recount link per press (a second one for the same counter on purpose), Tutup and Buka lagi once each", async () => {
    let no = "";
    const { a, u } = await siapLayar(PEMILIK, "/opname", async (x) => { no = await mulaiOpname(x); });
    await u.click(await screen.findByRole("link", { name: "Buka Opname contoh" }));
    await screen.findByTestId("status-opname");
    const tautan = async () => (await a.tautanOpname(CV, no)).length;
    for (const n of [1, 2]) {
      await u.type(await screen.findByLabelText("Nama penghitung"), "Andi Contoh");
      await u.click(screen.getByLabelText("Area Gudang"));
      await u.click(screen.getByLabelText("Hitung ulang"));   // (a plain second link for one area is refused by the database)
      await tekanTerus("Buat tautan", () => screen.queryAllByLabelText("Tautan Andi Contoh").length === n);
      expect(await tautan()).toBe(n);
    }
    await u.click(screen.getByRole("button", { name: "Tutup penghitungan" }));
    await u.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /Tutup/ }));
    await screen.findByRole("button", { name: "Buka lagi penghitungan" });
    await tekanTerus("Buka lagi penghitungan", () => screen.queryByRole("button", { name: "Tutup penghitungan" }) !== null);
    expect(hitung(a, "tutup_hitung_opname")).toEqual([2, 2]);
    expect(teksAlert()).toEqual([]);
    expect(simpananNiat()).toEqual([]);
  }, 60_000);
});
