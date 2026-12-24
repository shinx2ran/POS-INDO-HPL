// [rev 3.56] The open cart and the search list while the catalogue is asked again (every 60 s, on focus): a price that changed is marked and
// said, the highlighted row stays the cashier's own, a row's price is the one of the customer's tier in the item's store; and two small
// traps: Faktur pajak ticked by itself only in a PKP store, and Enter in a quantity cell going back to the search box. Invented data.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { type BarangPalsu, id, milli } from "../src/data/palsu-dasar.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, hargaManual } from "./bantu.ts";

const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell; the CV is PKP, Toko Dua is not
const PESAN = "Harga berubah. Periksa total.";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.useRealTimers(); });

type Dalam = { barang: BarangPalsu[] };
const barang = (a: AdapterPalsu, kode: string): BarangPalsu => (a as unknown as Dalam).barang.find((b) => b.kode === kode)!;

async function mulai(siapkan: (a: AdapterPalsu) => void = () => undefined) {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  siapkan(a);
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(<MemoryRouter initialEntries={["/kasir"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  const cari = await screen.findByRole("textbox", { name: "Cari barang" }) as HTMLInputElement;
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  const daftar = () => within(screen.getByRole("listbox", { name: "Hasil cari" }));
  const ketik = async (teks: string, n: number) => {
    await u.clear(cari);
    await u.type(cari, teks);
    await waitFor(() => expect(daftar().getAllByRole("option")).toHaveLength(n));
  };
  const tambah = async (kode: string, n: number) => {
    await ketik(kode, 1);
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(n));
  };
  const pelanggan = async (nama: string) => {
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), nama);
    await u.click(await screen.findByRole("button", { name: new RegExp(nama) }));
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toContain(nama));
  };
  return { u, a, cari, daftar, ketik, tambah, pelanggan };
}
/** The usual ask of the catalogue: more than 15 s later the window gets the focus. */
const tanya = async () => {
  vi.setSystemTime(new Date(Date.now() + 61_000));
  await act(async () => { window.dispatchEvent(new Event("focus")); await new Promise((r) => setTimeout(r, 100)); });
};
const total = () => screen.getByTestId("total").textContent;
/** the numbers (from 1) of the lines marked "harga berubah" */
const bertanda = () => screen.getAllByTestId("baris-keranjang").flatMap((r, i) => (/harga berubah/.test(r.textContent!) ? [i + 1] : []));

describe("a price that changes while the cart is open (8.5.2)", () => {
  it("the line is marked and the cashier is told; the save is not blocked", async () => {
    const { u, a, tambah } = await mulai();
    await tambah("LEM-0001", 1);
    await tambah("HPL-0001", 2);
    expect(total()).toBe("Total Rp 237.000");
    a.ubahHarga("HPL-0001", 199_000);
    await tanya();
    expect(total()).toBe("Total Rp 251.000");
    expect(bertanda()).toEqual([2]);
    expect(screen.getAllByText(PESAN)).toHaveLength(1);
    // the mark belongs to its line, not to its place
    await u.click(screen.getByLabelText("Hapus baris 1"));
    await waitFor(() => expect(bertanda()).toEqual([1]));
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
    expect(a.log.find((x) => x.aksi === "simpan_nota")!.muatan).toMatchObject({ total_tampil: 199_000 });
  });

  it("the marks and the message go with the line, and a new cart starts without them", async () => {
    const { u, a, tambah } = await mulai();
    await tambah("HPL-0001", 1);
    a.ubahHarga("HPL-0001", 199_000);
    await tanya();
    expect(screen.queryByText(PESAN)).not.toBeNull();
    await u.click(screen.getByLabelText("Hapus baris 1"));
    await waitFor(() => expect(screen.queryByText(PESAN)).toBeNull());
    await tambah("HPL-0001", 1);
    expect(bertanda()).toEqual([]);
    expect(screen.queryByText(PESAN)).toBeNull();
  });

  it("what the cashier changes himself (tier, customer, unit), a typed price, and an ask without a price change mark nothing", async () => {
    const { u, a, tambah, pelanggan } = await mulai();
    await tambah("LEM-0001", 1);
    await tambah("HPL-0001", 2);
    await tanya();
    await u.selectOptions(screen.getByLabelText("Tingkat harga"), "langganan");
    await waitFor(() => expect(total()).toBe("Total Rp 224.000"));
    await u.selectOptions(screen.getByLabelText("Tingkat harga"), "");
    await pelanggan("Pak Andi Tukang");
    await waitFor(() => expect(total()).toBe("Total Rp 228.000"));
    await u.selectOptions(screen.getByLabelText("Satuan baris 1"), "dus");
    await waitFor(() => expect(total()).toBe("Total Rp 778.000"));
    expect(bertanda()).toEqual([]);
    // the Standar price changes: this customer pays the Tukang price of the HPL, which stays
    a.ubahHarga("HPL-0001", 199_000);
    await tanya();
    expect(total()).toBe("Total Rp 778.000");
    expect(bertanda()).toEqual([]);
    // a typed price is the cashier's own
    await u.click(screen.getByRole("button", { name: "Umum" }));
    await hargaManual(u, screen.getAllByTitle("Harga manual")[1]!, "190000");
    a.ubahHarga("HPL-0001", 205_000);
    await tanya();
    expect(total()).toBe("Total Rp 790.000");
    expect(bertanda()).toEqual([]);
    expect(screen.queryByText(PESAN)).toBeNull();
  });

  it("a refused save (HARGA_BERUBAH) marks the line as before and says it once, and a mark of another line stays", async () => {
    const { u, a, tambah } = await mulai();
    await tambah("LEM-0001", 1);
    await tambah("HPL-0001", 2);
    a.ubahHarga("LEM-0001", 53_000);
    await tanya();
    expect(bertanda()).toEqual([1]);
    a.ubahHarga("HPL-0001", 199_000);
    await u.keyboard("{F9}");
    await screen.findByRole("alert");
    await waitFor(() => expect(total()).toBe("Total Rp 252.000"));
    await waitFor(() => expect(bertanda()).toEqual([1, 2]));
    expect(screen.getByRole("alert").textContent).toContain("Harga berubah, muat ulang");
    expect(screen.queryByText(PESAN)).toBeNull();
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
  });

  it("two-store cart: the line of the store whose price changed is marked", async () => {
    const { a, tambah } = await mulai();
    await tambah("HPL-0001", 1);
    await tambah("CAT-0005", 2);
    a.ubahHarga("CAT-0005", 97_000);
    await tanya();
    expect(total()).toBe("Total Rp 282.000");
    expect(bertanda()).toEqual([2]);
    expect(screen.getAllByText(PESAN)).toHaveLength(1);
  });

  it("a dus filled from both stores: its halves follow the dus price, so both are marked", async () => {
    const buat = (n: number, tokoId: string, kode: string, stok: string, kembaranId: string | null): BarangPalsu => ({
      id: id(n, "b"), tokoId, kode, nama: "Lem Uji 1 kg", kategori: "Lem", satuanDasar: "kaleng", tebalMm: null, ukuranLembar: null, stokMilli: milli(stok), stokMinimum: null,
      qtyPecahanBoleh: false, namaToqoo: null, aktif: true, diubah: FEB.toISOString(), kembaranId,
      satuan: [{ id: id(n * 10, "5"), satuan: "dus", isi: "10", urutan: 1, harga: { standar: 1_150_000 }, aktif: true }, { id: id(n * 10 + 1, "5"), satuan: "kaleng", isi: "1", urutan: 2, harga: { standar: 118_000 }, aktif: true }],
    });
    const { a, tambah } = await mulai((x) => { (x as unknown as Dalam).barang.push(buat(901, TOKO2, "UJI-P", "4", id(902, "b")), buat(902, CV, "UJI-B", "100", null)); });
    await tambah("UJI-P", 2);
    expect(total()).toBe("Total Rp 1.150.000");
    for (const kode of ["UJI-P", "UJI-B"]) a.ubahHarga(kode, 1_200_000);
    await tanya();
    await waitFor(() => expect(total()).toBe("Total Rp 1.200.000"));
    expect(bertanda()).toEqual([1, 2]);
    expect(screen.getAllByText(PESAN)).toHaveLength(1);
  });
});

describe("the highlight of the search list (8.5.5)", () => {
  const terpilih = (d: Pick<typeof screen, "queryAllByRole">) => d.queryAllByRole("option", { selected: true }).map((x) => x.textContent!);

  it("stays on the cashier's row when the catalogue is asked again between Down and Enter", async () => {
    const { u, a, daftar, ketik } = await mulai();
    await ketik("putih", 3);
    await u.keyboard("{ArrowDown}");
    const dipilih = terpilih(daftar())[0]!;
    expect(dipilih).toContain("Edging PVC Putih");
    await tanya();
    expect(terpilih(daftar())).toEqual([dipilih]);
    a.ubahHarga("EDG-0022", 3_600);   // and also when something did change
    await tanya();
    expect(terpilih(daftar())[0]).toContain("Edging PVC Putih");
    await u.keyboard("{Enter}");
    expect((await screen.findByTestId("baris-keranjang")).textContent).toContain("Edging PVC Putih");
  });

  it("goes to the first row when the text changes, after an add, and when the highlighted item left the list", async () => {
    const { u, a, daftar, ketik } = await mulai();
    await ketik("putih", 3);
    const pertama = terpilih(daftar())[0];
    await u.keyboard("{ArrowDown}{ArrowDown}");
    // waitFor: on a busy machine the highlight can land one render after the list (seen once in a parallel run)
    await waitFor(() => expect(terpilih(daftar())[0]).not.toBe(pertama));
    await ketik("puti", 3);
    await waitFor(() => expect(terpilih(daftar())).toEqual([daftar().getAllByRole("option")[0]!.textContent]));
    await u.keyboard("{ArrowDown}");
    const b = barang(a, terpilih(daftar())[0]!.includes("Edging") ? "EDG-0022" : "HPL-0001");
    b.aktif = false;
    b.diubah = new Date().toISOString();
    await tanya();
    await waitFor(() => expect(daftar().getAllByRole("option")).toHaveLength(2), { timeout: 4000 });
    expect(terpilih(daftar())).toEqual([daftar().getAllByRole("option")[0]!.textContent]);
    // after an add the list of recents and favourites starts at its first row again
    await u.keyboard("{Enter}");
    await screen.findByTestId("baris-keranjang");
    await waitFor(() => expect(terpilih(daftar())).toEqual([daftar().getAllByRole("option")[0]!.textContent]));
  });

  it("goes along when the item's twin takes its place in the list (the old stock ran out)", async () => {
    const buat = (n: number, tokoId: string, kode: string, stok: string, kembaranId: string | null): BarangPalsu => ({
      id: id(n, "b"), tokoId, kode, nama: "Papan Putih Uji", kategori: "Papan", satuanDasar: "lembar", tebalMm: null, ukuranLembar: null, stokMilli: milli(stok), stokMinimum: null,
      qtyPecahanBoleh: false, namaToqoo: null, aktif: true, diubah: FEB.toISOString(), kembaranId,
      satuan: [{ id: id(n * 10, "5"), satuan: "lembar", isi: "1", urutan: 1, harga: { standar: 130_000 }, aktif: true }],
    });
    const { u, a, daftar, ketik } = await mulai((x) => { (x as unknown as Dalam).barang.push(buat(901, TOKO2, "UJI-P", "5", id(902, "b")), buat(902, CV, "UJI-B", "100", null)); });
    await ketik("putih", 4);
    expect(daftar().getAllByRole("option")[0]!.textContent).not.toContain("UJI-P");
    for (let i = 0; i < 4 && !terpilih(daftar())[0]!.includes("UJI-P"); i++) await u.keyboard("{ArrowDown}");
    expect(terpilih(daftar())[0]).toContain("UJI-P");
    const b = barang(a, "UJI-P");
    b.stokMilli = milli("0");
    b.diubah = new Date().toISOString();
    await tanya();
    expect(terpilih(daftar())[0]).toContain("UJI-B");
  });

  it("a list of guesses still has no highlighted row after an ask, so Enter adds nothing", async () => {
    const { u, daftar, cari } = await mulai();
    await u.type(cari, "hpk-0001");
    await waitFor(() => expect(daftar().getAllByRole("option").length).toBeGreaterThan(0));
    expect(terpilih(daftar())).toEqual([]);
    await tanya();
    expect(terpilih(daftar())).toEqual([]);
    await u.keyboard("{Enter}");
    expect(screen.queryByTestId("baris-keranjang")).toBeNull();
  });
});

describe("the price of a search row is the customer's in the item's own store (8.5.5)", () => {
  // Pak Andi: Tukang in the CV, no terms in Toko Dua. The paint has a Tukang price and a second unit there.
  const cat = (a: AdapterPalsu) => {
    const s = barang(a, "CAT-0005").satuan;
    s[0]!.harga.tukang = 90_000;
    s.push({ id: id(99, "5"), satuan: "dus", isi: "4", urutan: 2, harga: { standar: 370_000, tukang: 350_000 }, aktif: true });
  };

  it("the row and the unit chips of the other store show what the cart will charge", async () => {
    const { u, daftar, ketik, tambah, pelanggan } = await mulai(cat);
    await tambah("HPL-0001", 1);
    await pelanggan("Pak Andi Tukang");
    await ketik("CAT-0005", 1);
    const baris = daftar().getAllByRole("option")[0]!.textContent!;
    expect(baris).toContain("galon 95.000");
    expect(baris).toContain("dus 370.000");
    expect(baris).not.toContain("std");
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTitle("Harga manual").map((x) => x.textContent)).toEqual(["178.000", "95.000"]));
    await ketik("HPL-0001", 1);
    expect(daftar().getAllByRole("option")[0]!.textContent).toContain("lembar 178.000");
  });

  it("his tier in the other store is read as soon as he is picked; until then its rows show Standar without a tier label", async () => {
    let lepas: () => void = () => undefined;
    const { a, daftar, ketik, tambah, pelanggan } = await mulai((x) => {
      cat(x);
      (x as unknown as { pelanggan: { kode: string; syarat: Record<string, unknown> }[] }).pelanggan.find((p) => p.kode === "P-001")!.syarat[TOKO2] = { tingkat: "tukang", tempoBoleh: false, limit: 0, hari: 0 };
      const asli = x.pelangganById.bind(x);
      const gerbang = new Promise<void>((r) => { lepas = r; });
      vi.spyOn(x, "pelangganById").mockImplementation(async (t, p) => { if (t === TOKO2) await gerbang; return asli(t, p); });
    });
    await tambah("HPL-0001", 1);
    await pelanggan("Pak Andi Tukang");
    await waitFor(() => expect(vi.mocked(a.pelangganById).mock.calls.some(([t]) => t === TOKO2)).toBe(true));
    await ketik("CAT-0005", 1);
    const baris = () => daftar().getAllByRole("option")[0]!.textContent!;
    expect(baris()).toContain("galon 95.000");
    expect(baris()).not.toContain("std");
    await act(async () => { lepas(); await Promise.resolve(); });
    await waitFor(() => expect(baris()).toContain("galon 90.000"));
  });

  it("a failed read of the other store's terms is tried again when an item of that store is added", async () => {
    const { a, tambah, pelanggan } = await mulai((x) => {
      const asli = x.pelangganById.bind(x);
      let gagal = 1;
      vi.spyOn(x, "pelangganById").mockImplementation(async (t, p) => { if (t === TOKO2 && gagal-- > 0) throw new Error("putus"); return asli(t, p); });
    });
    await tambah("HPL-0001", 1);
    await pelanggan("Pak Andi Tukang");
    await waitFor(() => expect(vi.mocked(a.pelangganById).mock.calls.filter(([t]) => t === TOKO2)).toHaveLength(1));
    expect(screen.queryByText(/tidak bisa dimuat untuk/)).toBeNull();   // nothing of the other store is in the cart: nothing to say
    await tambah("CAT-0005", 2);
    await waitFor(() => expect(vi.mocked(a.pelangganById).mock.calls.filter(([t]) => t === TOKO2)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText(/tidak bisa dimuat untuk/)).toBeNull());
  });
});

describe("[rev 3.56] a tier the cashier chose stays when the cart's first store changes", () => {
  type Pel = { kode: string; syarat: Record<string, unknown> };
  /** Pak Andi: Tukang in the CV, Langganan in Toko Dua; CAT-0005 of Toko Dua: 95.000 Standar, 90.000 Tukang, 80.000 Langganan. */
  const siapkan = (langgananDiDua: boolean) => (a: AdapterPalsu) => {
    if (langgananDiDua) (a as unknown as { pelanggan: Pel[] }).pelanggan.find((p) => p.kode === "P-001")!.syarat[TOKO2] = { tingkat: "langganan", tempoBoleh: false, limit: 0, hari: 0 };
    Object.assign(barang(a, "CAT-0005").satuan[0]!.harga, { tukang: 90_000, langganan: 80_000 });
  };
  const RESET = "Tingkat harga kembali ke Sendiri. Periksa total.";
  const tingkat = () => screen.getByLabelText("Tingkat harga") as HTMLSelectElement;
  const harga = () => screen.getAllByTitle("Harga manual").map((x) => x.textContent);
  /** the customer's terms of the store the cart is in now are on the screen */
  const syarat = (t: string) => waitFor(() => expect(tingkat().options[0]!.textContent).toBe(`Sendiri (${t})`));

  it("an empty cart, Standar chosen, an item of the other store: the row, the line and the nota all say 95.000", async () => {
    const { u, a, daftar, ketik, pelanggan } = await mulai(siapkan(true));
    await pelanggan("Pak Andi Tukang");
    await syarat("tukang");
    await u.selectOptions(tingkat(), "standar");
    await ketik("CAT-0005", 1);
    expect(daftar().getAllByRole("option")[0]!.textContent).toContain("95.000");
    await u.keyboard("{Enter}");
    await syarat("langganan");
    expect([tingkat().value, harga()]).toEqual(["standar", ["95.000"]]);
    await u.keyboard("{F9}");
    await screen.findByTestId("nomor-nota");
    expect(a.log.find((l) => l.aksi === "simpan_nota")!.muatan).toMatchObject({ total_tampil: 95_000, tingkat_harga: "standar" });
  });

  it("a two-store cart whose first store's line is deleted: the price of the line that stays does not move", async () => {
    const { u, tambah, pelanggan } = await mulai(siapkan(true));
    await tambah("HPL-0001", 1);
    await pelanggan("Pak Andi Tukang");
    await tambah("CAT-0005", 2);
    await u.selectOptions(tingkat(), "standar");
    await waitFor(() => expect(harga()).toEqual(["185.000", "95.000"]));
    await u.click(screen.getByLabelText("Hapus baris 1"));
    await syarat("langganan");
    expect([tingkat().value, harga()]).toEqual(["standar", ["95.000"]]);
  });

  it("a chosen tier below his own in the new store needs an approval there, as if it had been chosen there", async () => {
    const { u, tambah, pelanggan } = await mulai(siapkan(false));   // no terms in Toko Dua: his own tier there is Standar
    await pelanggan("Pak Andi Tukang");
    await u.selectOptions(tingkat(), "tukang");
    expect(screen.queryByRole("button", { name: "Tingkat: perlu persetujuan" })).toBeNull();
    await tambah("CAT-0005", 1);
    await syarat("standar");
    expect([tingkat().value, harga()]).toEqual(["tukang", ["90.000"]]);
    expect(await screen.findByRole("button", { name: "Tingkat: perlu persetujuan" })).toBeTruthy();
  });

  it("another customer resets it, as before; so does a store that does not have him, and then the cashier is told", async () => {
    const { u, a, tambah, pelanggan } = await mulai(siapkan(true));
    await pelanggan("Pak Andi Tukang");
    await u.selectOptions(tingkat(), "standar");
    await pelanggan("CV Contoh Interior");
    expect(tingkat().value).toBe("");
    expect(screen.queryByText(new RegExp(RESET))).toBeNull();
    const asli = a.pelangganById.bind(a);
    a.pelangganById = async (t, id) => (t === TOKO2 ? null : asli(t, id));
    await u.selectOptions(tingkat(), "tukang");
    await tambah("CAT-0005", 1);
    expect(await screen.findByText(`Pelanggan CV Contoh Interior tidak ada di toko ini; keranjang memakai Pelanggan umum. ${RESET}`)).toBeTruthy();
    expect([tingkat().value, harga()]).toEqual(["", ["95.000"]]);
  });

  it("his terms of the new store cannot be read: the cart is Umum's, the tier goes and that is said", async () => {
    const { u, a, tambah, pelanggan } = await mulai(siapkan(true));
    await pelanggan("Pak Andi Tukang");
    await syarat("tukang");
    await u.selectOptions(tingkat(), "tukang");
    const asli = a.pelangganById.bind(a);
    a.pelangganById = async (t, id) => { if (t === TOKO2) throw new Error("putus"); return asli(t, id); };
    await tambah("CAT-0005", 1);
    expect(await screen.findByText(RESET)).toBeTruthy();
    expect(screen.getByText("Pelanggan Pak Andi Tukang tidak bisa dimuat; pilih pelanggan lagi atau batal")).toBeTruthy();
    expect([tingkat().value, harga()]).toEqual(["", ["95.000"]]);
  });
});

describe("a customer whose usual nota is Faktur pajak", () => {
  const kotak = () => screen.getByLabelText("Faktur pajak") as HTMLInputElement;
  const NAMA = "CV Contoh Interior";

  it("in a store that is not PKP today the box stays off and the sale is saved as an ordinary nota", async () => {
    const { u, a, tambah, pelanggan } = await mulai();
    await tambah("CAT-0005", 1);
    await pelanggan(NAMA);
    await waitFor(() => expect(kotak().checked).toBe(false));
    await u.click(screen.getByRole("button", { name: /^Proses/ }));
    await screen.findByTestId("nomor-nota");
    expect(a.log.find((x) => x.aksi === "simpan_nota")!.muatan).toMatchObject({ jenis_nota: "eceran" });
  });

  it("in a PKP store the box is ticked; it follows the store of the cart", async () => {
    const { u, tambah, pelanggan } = await mulai();
    await tambah("HPL-0001", 1);
    await pelanggan(NAMA);
    await tanya();
    expect(kotak().checked).toBe(true);
    await u.click(screen.getByLabelText("Hapus baris 1"));
    await tambah("CAT-0005", 1);
    await waitFor(() => expect(kotak().checked).toBe(false));
  });

  it("the cashier's own tick is never taken off, and in a PKP store his own untick stays", async () => {
    const { u, tambah, pelanggan } = await mulai();
    await tambah("CAT-0005", 1);
    await pelanggan(NAMA);
    await waitFor(() => expect(kotak().checked).toBe(false));
    await u.click(kotak());
    await tanya();
    expect(kotak().checked).toBe(true);
    await u.click(screen.getByLabelText("Hapus baris 1"));
    await tambah("HPL-0001", 1);
    await waitFor(() => expect(kotak().checked).toBe(true));
    await u.click(kotak());
    await tanya();
    expect(kotak().checked).toBe(false);
  });

  it("while it is not known whether the store is PKP the box stays ticked: a faktur is never dropped unseen", async () => {
    let lepas: () => void = () => undefined;
    const { tambah, pelanggan } = await mulai((x) => {
      const asli = x.pajakKasir.bind(x);
      const gerbang = new Promise<void>((r) => { lepas = r; });
      vi.spyOn(x, "pajakKasir").mockImplementation(async (t) => { await gerbang; return asli(t); });
    });
    await tambah("CAT-0005", 1);
    await pelanggan(NAMA);
    expect(kotak().checked).toBe(true);
    await act(async () => { lepas(); await Promise.resolve(); });
    await waitFor(() => expect(kotak().checked).toBe(false));
  });
});

it("Enter in a quantity cell takes the number and goes back to the search box: the next item is typed at once (8.5.5)", async () => {
  const { u, cari, tambah } = await mulai();
  await tambah("HPL-0001", 1);
  for (const [qty, jumlah] of [["3", "Total Rp 555.000"], ["3", "Total Rp 555.000"]] as const) {   // also when the number is the same
    const q = screen.getByLabelText("Qty baris 1");
    await u.click(q);
    await u.clear(q);
    await u.keyboard(`${qty}{Enter}`);
    expect(total()).toBe(jumlah);
    expect(document.activeElement).toBe(cari);
    await u.keyboard("lem");
    expect(cari.value).toBe("lem");
    await u.clear(cari);
  }
});
