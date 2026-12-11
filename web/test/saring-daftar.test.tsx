// The shared search/filter bar on the list screens (komponen/SaringDaftar.tsx): typing filters the rows the screen has loaded,
// clearing (the x, Esc, "Hapus pencarian") brings them back, "/" jumps to the box, and Riwayat finds a nota by number, name,
// amount and status, and looks up a number on every date. The reads are the fake adapter's own or a stub of one; every name,
// number and amount is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import type { BarisAudit, BarisRiwayat, TagihanSupplier } from "../src/data/jenis.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { OpnameRingkas } from "../src/data/opname.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { BATAS_OPNAME } from "../src/hal/Opname.tsx";
import { BATAS_PEMBELIAN } from "../src/hal/Pembelian.tsx";
import { BATAS_RIWAYAT } from "../src/hal/Riwayat.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

afterEach(() => vi.restoreAllMocks());
type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;

async function pasang(email: string, jalur: string, sebelum?: (a: AdapterPalsu) => void | Promise<void>) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  await sebelum?.(a);
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}

const kotak = () => screen.getByRole("searchbox", { name: "Cari" }) as HTMLInputElement;
/** Types in the search box and waits out the ~150 ms debounce (the caller then waits for the rows it expects). */
const ketik = async (u: U, teks: string) => {
  await screen.findByRole("searchbox", { name: "Cari" });
  await u.clear(kotak());
  await u.type(kotak(), teks);
};
const hasil = () => screen.queryByTestId("hasil-saring")?.textContent ?? null;

// ------------------------------------------------------------------------------------------------ Riwayat

const baris = (o: Partial<BarisRiwayat> & { notaId: string; nomor: string }): BarisRiwayat => ({
  tokoId: CV, tanggal: "2026-12-07", hariIni: true, waktu: "2026-12-07T03:00:00Z", asal: "kasir", jenisNota: "eceran", pelangganId: "p0",
  pembeliNama: "Umum", kasirUid: "uid-kasir-1", kasirNama: "Sari Contoh", total: 100_000, ppn: 0, metode: "tunai", status: "aktif",
  notaPenggantiId: null, sisaTempo: 0, kunciPerangkat: null, ...o,
});
const NOTA = [
  baris({ notaId: "n1", nomor: "INV-261207-001", pembeliNama: "Bu Rina Contoh", total: 185_000 }),
  baris({ notaId: "n2", nomor: "INV-261207-002", pembeliNama: "Pak Dedi Contoh", kasirNama: "Budi Contoh", total: 1_250_000, metode: "transfer" }),
  baris({ notaId: "n3", nomor: "INV-261207-003", total: 40_000, status: "dibatalkan" }),
  baris({ notaId: "n4", nomor: "INV-261207-004", total: 60_000, status: "diganti" }),
];
const tabelNota = () => screen.findByRole("table", { name: "Daftar nota" });
const nomorDiTabel = async () => within(await tabelNota()).queryAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]!.textContent);

async function riwayatTersaring(email = "kasir@contoh.test") {
  return pasang(email, "/riwayat", (a) => { vi.spyOn(a, "riwayatHariIni").mockResolvedValue(NOTA); });
}

describe("Riwayat: the search bar", () => {
  it("filters by nota number, with or without the dashes, and clearing brings every row back", async () => {
    const u = userEvent.setup();
    await riwayatTersaring();
    await waitFor(async () => expect(await nomorDiTabel()).toHaveLength(4));
    await ketik(u, "inv-261207-002");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-002"]));
    await ketik(u, "261207003");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-003"]));
    expect(hasil()).toBe("1 dari 4 baris");
    await u.click(screen.getByRole("button", { name: "Hapus pencarian" }));
    await waitFor(async () => expect(await nomorDiTabel()).toHaveLength(4));
    expect(kotak().value).toBe("");
    expect(hasil()).toBeNull();
  });

  it("filters by buyer name and by cashier name, in any case", async () => {
    const u = userEvent.setup();
    await riwayatTersaring();
    await ketik(u, "RINA");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-001"]));
    await ketik(u, "budi");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-002"]));
    await ketik(u, "rina budi");
    expect(await screen.findByText("Tidak ada baris yang cocok")).toBeTruthy();
    expect(await nomorDiTabel()).toEqual([]);
  });

  it("filters by amount typed with or without thousand dots, and by method", async () => {
    const u = userEvent.setup();
    await riwayatTersaring();
    for (const t of ["185000", "185.000", "rp 185.000"]) {
      await ketik(u, t);
      await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-001"]));
    }
    await ketik(u, "1.250.000");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-002"]));
    await ketik(u, "transfer");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-002"]));
  });

  it("the Status select shows All / Aktif / Dibatalkan / Diganti, and combines with the text", async () => {
    const u = userEvent.setup();
    await riwayatTersaring();
    const pilih = await screen.findByRole("combobox", { name: "Status" });
    expect(within(pilih).getAllByRole("option").map((o) => o.textContent)).toEqual(["Semua", "Aktif", "Dibatalkan", "Diganti"]);
    await u.selectOptions(pilih, "dibatalkan");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-003"]));
    await u.selectOptions(pilih, "diganti");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-004"]));
    await u.selectOptions(pilih, "aktif");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-001", "INV-261207-002"]));
    await ketik(u, "rina");
    await waitFor(async () => expect(await nomorDiTabel()).toEqual(["INV-261207-001"]));
    expect(hasil()).toBe("1 dari 4 baris");
    await u.selectOptions(pilih, "");
    await u.clear(kotak());
    await waitFor(async () => expect(await nomorDiTabel()).toHaveLength(4));
  });

  it("the sum above the table follows the filter and says so; unfiltered it is the old line", async () => {
    const u = userEvent.setup();
    await riwayatTersaring();
    expect(await screen.findByText("2 nota · Rp 1.435.000")).toBeTruthy();
    await ketik(u, "rina");
    expect(await screen.findByText("Jumlah yang tampil: 1 nota · Rp 185.000")).toBeTruthy();
  });

  it("Esc clears the box, and '/' focuses it unless the focus is in an input", async () => {
    const u = userEvent.setup();
    await riwayatTersaring();
    await tabelNota();
    // the box is on screen a little before its "/" listener is attached (a passive effect): the key is sent again until it is
    await waitFor(() => { fireEvent.keyDown(document.body, { key: "/" }); expect(document.activeElement).toBe(kotak()); });
    await u.type(kotak(), "rina");
    await waitFor(async () => expect(await nomorDiTabel()).toHaveLength(1));
    await u.keyboard("{Escape}");
    expect(kotak().value).toBe("");
    await waitFor(async () => expect(await nomorDiTabel()).toHaveLength(4));
    // typing a "/" inside the box is just a character
    await u.type(kotak(), "a/b");
    expect(kotak().value).toBe("a/b");
    // focus in the date box: "/" does not steal it
    const dari = screen.getByLabelText("Dari");
    dari.focus();
    fireEvent.keyDown(dari, { key: "/" });
    expect(document.activeElement).toBe(dari);
  });

  it("the quick buttons set the dates (today, 7 days, this month) and the date boxes keep their names", async () => {
    const u = userEvent.setup();
    const a = await riwayatTersaring();
    const lihat = vi.spyOn(a, "riwayat").mockResolvedValue([]);
    await tabelNota();
    const hari = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    await u.click(screen.getByRole("button", { name: "Bulan ini" }));
    expect((screen.getByLabelText("Dari") as HTMLInputElement).value).toBe(`${hari.slice(0, 8)}01`);
    expect((screen.getByLabelText("Sampai") as HTMLInputElement).value).toBe(hari);
    await u.click(screen.getByRole("button", { name: "7 hari" }));
    const dari7 = (screen.getByLabelText("Dari") as HTMLInputElement).value;
    expect(Date.parse(`${hari}T00:00:00Z`) - Date.parse(`${dari7}T00:00:00Z`)).toBe(6 * 86_400_000);
    await waitFor(() => expect(lihat).toHaveBeenCalledWith(CV, dari7, hari, 200, 0));
    await u.click(screen.getByRole("button", { name: "Hari ini" }));
    expect((screen.getByLabelText("Dari") as HTMLInputElement).value).toBe(hari);
  });
});

describe("Riwayat: Cari nomor ini di semua tanggal", () => {
  /** A real nota of 7 Dec; the list is moved to a range that does not hold it. */
  async function adaNotaDiLuarRentang() {
    let nomor = "";
    const a = await pasang("kasir@contoh.test", "/riwayat", async (x) => {
      await x.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
      const s = await satuanDari(x, CV, "LEM-0001");
      const kunci = kunciBaru();
      const kirim = (total: number) => { const m = muatanTunai(s, "1", total); (m.pembayaran as M[])[0]!.jumlah = total; (m.pembayaran as M[])[0]!.uang_diterima = total; return m; };
      const j1 = await x.aksiSekali("simpan_nota", CV, kunci, kirim(1));
      const j = await x.aksiSekali("simpan_nota", CV, kunci, kirim((j1.rincian as { total: number }).total));
      expect(j.ok).toBe(true);
      nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
    });
    await tabelNota();
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-11-01" } });
    fireEvent.change(screen.getByLabelText("Sampai"), { target: { value: "2026-11-02" } });
    await waitFor(async () => expect(await nomorDiTabel()).toEqual([]));
    return { a, nomor };
  }

  it("a complete number that no loaded row has offers the button, finds the nota and opens its detail dialog", async () => {
    const u = userEvent.setup();
    const { nomor } = await adaNotaDiLuarRentang();
    await ketik(u, nomor);
    await u.click(await screen.findByRole("button", { name: "Cari nomor ini di semua tanggal" }));
    const dialog = await screen.findByRole("dialog", { name: "Detail nota" });
    expect(await within(dialog).findByRole("button", { name: "Cetak ulang" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Batalkan nota" })).toBeTruthy();   // an active nota: its own controls, as from the list
  });

  it("a number the store never had says Nota tidak ditemukan and opens nothing", async () => {
    const u = userEvent.setup();
    await adaNotaDiLuarRentang();
    await ketik(u, "INV-261207-999");
    await u.click(await screen.findByRole("button", { name: "Cari nomor ini di semua tanggal" }));
    expect(await screen.findByText("Nota tidak ditemukan")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Detail nota" })).toBeNull();
  });

  it("the button is offered only for a full number, and not while a loaded row matches", async () => {
    const u = userEvent.setup();
    await riwayatTersaring();
    await waitFor(async () => expect(await nomorDiTabel()).toHaveLength(4));
    await ketik(u, "INV-261207-002");                  // a loaded row has it
    await waitFor(async () => expect(await nomorDiTabel()).toHaveLength(1));
    expect(screen.queryByRole("button", { name: "Cari nomor ini di semua tanggal" })).toBeNull();
    await ketik(u, "zzz");                              // no match, but not a number
    expect(await screen.findByText("Tidak ada baris yang cocok")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Cari nomor ini di semua tanggal" })).toBeNull();
    await ketik(u, "INV-261299-001");                   // a number that no loaded row has
    expect(await screen.findByRole("button", { name: "Cari nomor ini di semua tanggal" })).toBeTruthy();
  });

  it("a refused range read keeps today's behaviour (the refusal message, no rows) and the lookup does not bypass it", async () => {
    const u = userEvent.setup();
    const a = await pasang("kasir@contoh.test", "/riwayat", (x) => { vi.spyOn(x, "riwayatHariIni").mockResolvedValue(NOTA); });
    await tabelNota();
    vi.spyOn(a, "riwayat").mockRejectedValue(new GalatTransport("PERAN_TIDAK_BOLEH (aborted)", "permission-denied", 403));
    const nota = vi.spyOn(a, "notaByNomor").mockResolvedValue(null);
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-11-01" } });
    expect(await screen.findByText("Peran Anda tidak boleh membuka ini")).toBeTruthy();
    expect(await nomorDiTabel()).toHaveLength(4);       // the refusal changes nothing on screen: the rows stay as they were
    await ketik(u, "INV-261299-001");
    nota.mockResolvedValue({ id: "n9", nomor: "INV-261299-001", tanggal: "2026-11-01" } as never);
    await u.click(await screen.findByRole("button", { name: "Cari nomor ini di semua tanggal" }));
    expect((await screen.findAllByText("Peran Anda tidak boleh membuka ini")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("dialog", { name: "Detail nota" })).toBeNull();
  });
});

// ------------------------------------------------------------------------------------------------ the other screens

describe("the other list screens: typing filters the loaded rows, clearing restores them", () => {
  const tagihan = (o: Partial<TagihanSupplier> & { tagihanId: string; nomor: string; supplierNama: string }): TagihanSupplier => ({
    supplierId: "s1", jenis: "pembelian", pembelianId: o.tagihanId, pembagianOngkirId: null, tanggalDokumen: "2026-12-03", jatuhTempo: "2026-12-30",
    total: 500_000, dibalik: false, dibayar: 0, sisa: 500_000, lewat: false, umurHari: 4, ...o,
  });

  it("Pembelian: by number, supplier, amount and the due date; the result line counts", async () => {
    const u = userEvent.setup();
    await pasang("pemilik@contoh.test", "/pembelian", (a) => {
      vi.spyOn(a, "daftarPembelian").mockResolvedValue([
        tagihan({ tagihanId: "t1", nomor: "INV/LAM/0042", supplierNama: "Supplier Contoh Satu", total: 750_000, sisa: 750_000 }),
        tagihan({ tagihanId: "t2", nomor: "INV/LAM/0043", supplierNama: "Supplier Contoh Dua", total: 1_250_000, sisa: 0, jatuhTempo: "2027-01-15" }),
      ]);
    });
    const tabel = await screen.findByRole("table", { name: "Daftar pembelian" });
    const baru = () => within(tabel).queryAllByRole("row").length - 1;
    await waitFor(() => expect(baru()).toBe(2));
    await ketik(u, "lam0043");
    await waitFor(() => expect(baru()).toBe(1));
    expect(hasil()).toBe("1 dari 2 baris");
    await ketik(u, "750.000");
    await waitFor(() => expect(within(tabel).queryByText("Supplier Contoh Dua")).toBeNull());
    expect(within(tabel).getByText("Supplier Contoh Satu")).toBeTruthy();
    await ketik(u, "15-01-2027");
    await waitFor(() => expect(within(tabel).queryByText("Supplier Contoh Satu")).toBeNull());
    expect(within(tabel).getByText("Supplier Contoh Dua")).toBeTruthy();
    await ketik(u, "lunas");
    await waitFor(() => expect(within(tabel).queryByText("Supplier Contoh Satu")).toBeNull());
    expect(baru()).toBe(1);
    await ketik(u, "tidak ada");
    await u.click((await screen.findAllByRole("button", { name: "Hapus pencarian" })).at(-1)!);
    await waitFor(() => expect(baru()).toBe(2));
    // the date boxes keep their names
    expect(screen.getByLabelText("Dari tanggal")).toBeTruthy();
    expect(screen.getByLabelText("Sampai tanggal")).toBeTruthy();
  });

  it("Stok opname: by title, kind and status", async () => {
    const u = userEvent.setup();
    const o = (id: string, judul: string, jenis: "stok" | "awal", status: OpnameRingkas["status"]): OpnameRingkas => ({
      stokOpnameId: id, jenis, lengkap: false, area: ["Rak A"], judul, catatan: null, tanggal: "2026-12-05", dimulaiPada: "2026-12-05T03:00:00Z",
      dimulaiOleh: "uid-pemilik-1", status, selesaiPada: null, jumlahTautan: 0, jumlahBaris: 0,
    });
    await pasang("pemilik@contoh.test", "/opname", (a) => {
      vi.spyOn(a, "daftarOpname").mockResolvedValue([o("o1", "Hitung gudang belakang", "stok", "dibuka"), o("o2", "Stok awal toko", "awal", "disetujui")]);
    });
    const tabel = await screen.findByRole("table", { name: "Daftar stok opname" });
    await ketik(u, "gudang");
    await waitFor(() => expect(within(tabel).queryAllByRole("row")).toHaveLength(2));
    expect(within(tabel).getByText("Hitung gudang belakang")).toBeTruthy();
    await ketik(u, "disetujui");
    await waitFor(() => expect(within(tabel).queryByText("Hitung gudang belakang")).toBeNull());
    expect(within(tabel).getByText("Stok awal toko")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Hapus pencarian" }));
    await waitFor(() => expect(within(tabel).queryAllByRole("row")).toHaveLength(3));
  });

  it("Utang supplier: by supplier name and amount", async () => {
    const u = userEvent.setup();
    await pasang("pemilik@contoh.test", "/utang", (a) => {
      vi.spyOn(a, "saldoSupplier").mockResolvedValue([
        { supplierId: "s1", supplierNama: "Supplier Contoh Satu", utang: 750_000, kredit: 0, lewat: 0, jumlahTagihan: 1, jatuhTempoTerdekat: "2026-12-30" },
        { supplierId: "s2", supplierNama: "Supplier Contoh Dua", utang: 1_250_000, kredit: 0, lewat: 0, jumlahTagihan: 2, jatuhTempoTerdekat: null },
      ]);
    });
    const tabel = await screen.findByRole("table", { name: "Saldo supplier" });
    await waitFor(() => expect(within(tabel).queryAllByRole("row")).toHaveLength(3));
    await ketik(u, "dua");
    await waitFor(() => expect(within(tabel).queryAllByRole("row")).toHaveLength(2));
    await ketik(u, "750000");
    await waitFor(() => expect(within(tabel).queryByText("Supplier Contoh Dua")).toBeNull());
    expect(within(tabel).getByText("Supplier Contoh Satu")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Hapus pencarian" }));
    await waitFor(() => expect(within(tabel).queryAllByRole("row")).toHaveLength(3));
  });

  it("Nota ditahan: by name", async () => {
    const u = userEvent.setup();
    await pasang("kasir@contoh.test", "/ditahan", (a) => {
      vi.spyOn(a, "notaDitahan").mockResolvedValue([
        { id: "d1", kasirUid: "uid-kasir-1", namaTahan: "Pak Joko ambil besok", muatan: { baris: [1, 2] }, status: "ditahan", dibuatPada: "2026-12-07T02:00:00Z" },
        { id: "d2", kasirUid: "uid-kasir-1", namaTahan: "Proyek Rumah Sari", muatan: { baris: [1] }, status: "ditahan", dibuatPada: "2026-12-07T02:30:00Z" },
      ]);
    });
    expect(await screen.findByText("Pak Joko ambil besok")).toBeTruthy();
    await ketik(u, "proyek");
    await waitFor(() => expect(screen.queryByText("Pak Joko ambil besok")).toBeNull());
    expect(screen.getByText("Proyek Rumah Sari")).toBeTruthy();
    await u.keyboard("{Escape}");
    expect(await screen.findByText("Pak Joko ambil besok")).toBeTruthy();
  });

  it("Daftar cetak: by kind, number and device", async () => {
    const u = userEvent.setup();
    await pasang("kasir@contoh.test", "/daftar-cetak", (a) => {
      vi.spyOn(a, "antrianCetak").mockResolvedValue([
        { id: "c1", jenisDokumen: "ringkasan_kas", salinan: 1, cetakUlang: false, perangkat: "Tablet Gudang", dimintaPada: "2026-12-07T02:00:00Z", nota: null, kwitansi: null, sesiKasId: "k1" },
        { id: "c2", jenisDokumen: "daftar_harga", salinan: 2, cetakUlang: true, perangkat: "Ponsel Sari", dimintaPada: "2026-12-07T02:30:00Z", nota: null, kwitansi: null, sesiKasId: null },
      ]);
    });
    expect(await screen.findByText("ringkasan_kas")).toBeTruthy();
    await ketik(u, "ponsel");
    await waitFor(() => expect(screen.queryByText("ringkasan_kas")).toBeNull());
    expect(screen.getByText("daftar_harga")).toBeTruthy();
    await ketik(u, "tidak ada");
    await u.click((await screen.findAllByRole("button", { name: "Hapus pencarian" })).at(-1)!);
    expect(await screen.findByText("ringkasan_kas")).toBeTruthy();
    expect(screen.getByText("daftar_harga")).toBeTruthy();
  });

  it("Persetujuan: by kind, nota number and who asked", async () => {
    const u = userEvent.setup();
    const p = (id: string, jenisAksi: string, notaNomor: string | null, alasan: string, nama: string) => ({
      id, jenisAksi, notaId: null, notaNomor, nilaiBanding: 300_000, nilaiSelisih: null, alasan, rincian: null, dimintaOleh: "uid-x", dimintaOlehNama: nama,
      kedaluwarsaPada: "2026-12-07T05:00:00Z", dibuatPada: "2026-12-07T02:00:00Z",
    });
    await pasang("pemilik@contoh.test", "/persetujuan", (a) => {
      vi.spyOn(a, "persetujuanMenunggu").mockResolvedValue([p("r1", "batalkan", "INV-261207-001", "salah ketik", "Kasir Contoh"), p("r2", "diskon", null, "pelanggan lama", "Kasir Lain")]);
      vi.spyOn(a, "persetujuanMenungguPemilik").mockResolvedValue([]);
    });
    const daftar = await screen.findByRole("list", { name: "Permintaan persetujuan" });
    await waitFor(() => expect(within(daftar).getAllByRole("listitem")).toHaveLength(2));
    await ketik(u, "261207001");
    await waitFor(() => expect(within(daftar).getAllByRole("listitem")).toHaveLength(1));
    expect(within(daftar).getByText(/Batalkan nota/)).toBeTruthy();
    await ketik(u, "kasir lain");
    await waitFor(() => expect(within(daftar).queryByText(/Batalkan nota/)).toBeNull());
    expect(within(daftar).getByText(/Diskon nota/)).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Hapus pencarian" }));
    await waitFor(() => expect(within(daftar).getAllByRole("listitem")).toHaveLength(2));
  });

  it("Kas harian: the drawer table only, by note, kind and amount; the figures above it stay those of the whole drawer", async () => {
    const u = userEvent.setup();
    await pasang("kasir@contoh.test", "/kas", async (a) => {
      const asli = await a.sesiKasAktif(CV);
      vi.spyOn(a, "sesiKasAktif").mockResolvedValue({
        sesi: { tokoId: CV, sesiKasId: "k1", tanggal: "2026-12-07", terbuka: true, dibukaOleh: "Sari Contoh", dibukaPada: "2026-12-07T01:00:00Z", modalAwal: 500_000,
          uangSeharusnya: 725_000, penjualanTunai: 200_000, pelunasan: 0, kasMasuk: 0, kasKeluar: 25_000, setorBank: 0, ditutupPada: null, ditutupOleh: null, uangDihitung: null, selisih: null },
        mutasi: [
          { jenis: "biaya", jumlah: 25_000, catatan: "beli lakban", waktu: "2026-12-07T02:00:00Z", dibuatOleh: "Sari Contoh", notaId: null, notaNomor: null },
          { jenis: "bayar_supplier", jumlah: 150_000, catatan: "cicilan lem", waktu: "2026-12-07T02:10:00Z", dibuatOleh: "Budi Contoh", notaId: null, notaNomor: null },
        ],
      });
      void asli;
    });
    const sesi = await screen.findByRole("region", { name: "Sesi kas" });
    // the rows live in their own card since the Kas harian redesign; the figures stay in the "Sesi kas" card
    const kartuMutasi = await screen.findByRole("region", { name: "Mutasi laci" });
    const tabel = kartuMutasi.querySelector("tbody")!;
    expect(within(tabel).getAllByRole("row")).toHaveLength(2);
    // the screen has a second search box since "Transaksi hari ini": this one is the Mutasi laci card's own
    const ketikMutasi = async (teks: string) => {
      const k = within(kartuMutasi).getByRole("searchbox", { name: "Cari" });
      await u.clear(k);
      await u.type(k, teks);
    };
    await ketikMutasi("lakban");
    await waitFor(() => expect(within(tabel).getAllByRole("row")).toHaveLength(1));
    await ketikMutasi("bayar supplier");
    await waitFor(() => expect(within(tabel).queryByText("beli lakban")).toBeNull());
    expect(within(tabel).getByText("cicilan lem")).toBeTruthy();
    expect(within(sesi).getByTestId("uang-seharusnya").textContent).toBe("Rp 725.000");
    await u.click(screen.getByRole("button", { name: "Hapus pencarian" }));
    await waitFor(() => expect(within(tabel).getAllByRole("row")).toHaveLength(2));
  });

  it("Riwayat perubahan: by user, action and changed value; 'Mencari di N baris yang sudah dimuat' while more can be loaded", async () => {
    const u = userEvent.setup();
    const r = (id: string, uid: string, aksi: string, nama: string): BarisAudit => ({
      id, waktu: "2026-12-07T02:00:00Z", uid, aksi, tabel: "barang", rekamanId: `b-${id}`, sebelum: { nama: "Lem Lama" }, sesudah: { nama }, jalur: null, tokoId: CV, tokoLihat: CV,
    });
    await pasang("pemilik@contoh.test", "/riwayat-perubahan", (a) => {
      vi.spyOn(a, "logAudit").mockResolvedValue([r("a1", "uid-pemilik-1", "UPDATE", "Lem Putih Baru"), r("a2", "uid-kasir-1", "UPDATE", "Paku Beton Baru")]);
    });
    for (const nama of ["Dari", "Sampai"]) fireEvent.change(await screen.findByLabelText(nama), { target: { value: "2026-12-07" } });
    const tabel = await screen.findByRole("table", { name: "Riwayat perubahan" });
    await waitFor(() => expect(within(tabel).queryAllByRole("row").length).toBeGreaterThan(2));
    const jumlah = () => within(tabel).getAllByRole("row").length - 1;
    expect(jumlah()).toBe(2);
    await ketik(u, "paku beton");
    await waitFor(() => expect(jumlah()).toBe(1));
    expect(hasil()).toBe("1 dari 2 baris");
    // two rows are fewer than a page: nothing more to load, so no note about loaded rows
    expect(screen.queryByText(/yang sudah dimuat/)).toBeNull();
    await u.keyboard("{Escape}");
    await waitFor(() => expect(jumlah()).toBe(2));
  });

  it("Riwayat perubahan: the note about loaded rows shows while a full page may have more", async () => {
    const u = userEvent.setup();
    const banyak: BarisAudit[] = Array.from({ length: 200 }, (_, i) => ({
      id: `x${i}`, waktu: "2026-12-07T02:00:00Z", uid: "uid-pemilik-1", aksi: "UPDATE", tabel: "barang", rekamanId: `b${i}`, sebelum: { nama: "A" }, sesudah: { nama: `Barang ${i}` }, jalur: null, tokoId: CV, tokoLihat: CV,
    }));
    await pasang("pemilik@contoh.test", "/riwayat-perubahan", (a) => { vi.spyOn(a, "logAudit").mockResolvedValue(banyak); });
    for (const nama of ["Dari", "Sampai"]) fireEvent.change(await screen.findByLabelText(nama), { target: { value: "2026-12-07" } });
    await screen.findByRole("button", { name: "Muat lagi" });
    expect(screen.queryByText(/yang sudah dimuat/)).toBeNull();
    await ketik(u, "barang 17");
    expect(await screen.findByText("Mencari di 200 baris yang sudah dimuat")).toBeTruthy();
  });
});

describe("a read that returns exactly its cap says so", () => {
  const catatan = (n: number) => `Hanya ${n} baris pertama yang dimuat. Persempit tanggal untuk melihat sisanya.`;
  const banyakNota = (n: number) => Array.from({ length: n }, (_, i) => baris({ notaId: `n${i}`, nomor: `INV-261207-${String(i + 1).padStart(3, "0")}` }));
  const banyakTagihan = (n: number): TagihanSupplier[] => Array.from({ length: n }, (_, i) => ({
    supplierId: "s1", supplierNama: "Supplier Contoh", jenis: "pembelian", tagihanId: `t${i}`, pembelianId: `t${i}`, pembagianOngkirId: null, nomor: `INV/${i}`,
    tanggalDokumen: "2026-12-03", jatuhTempo: null, total: 1000, dibalik: false, dibayar: 0, sisa: 1000, lewat: false, umurHari: 1,
  }));
  const banyakOpname = (n: number): OpnameRingkas[] => Array.from({ length: n }, (_, i) => ({
    stokOpnameId: `o${i}`, jenis: "stok", lengkap: false, area: ["Rak A"], judul: `Hitung ${i}`, catatan: null, tanggal: "2026-12-05", dimulaiPada: "2026-12-05T03:00:00Z",
    dimulaiOleh: "uid-pemilik-1", status: "dibuka", selesaiPada: null, jumlahTautan: 0, jumlahBaris: 0,
  }));

  it("Riwayat: the note at the cap (with the count), none one below", async () => {
    await pasang("kasir@contoh.test", "/riwayat", (a) => { vi.spyOn(a, "riwayatHariIni").mockResolvedValue(banyakNota(BATAS_RIWAYAT)); });
    expect(await screen.findByText(catatan(BATAS_RIWAYAT))).toBeTruthy();
  });
  it("Riwayat: one row below the cap shows no note", async () => {
    await pasang("kasir@contoh.test", "/riwayat", (a) => { vi.spyOn(a, "riwayatHariIni").mockResolvedValue(banyakNota(BATAS_RIWAYAT - 1)); });
    await waitFor(async () => expect(await nomorDiTabel()).toHaveLength(BATAS_RIWAYAT - 1));
    expect(screen.queryByText(/Hanya .* baris pertama/)).toBeNull();
  });
  it("Riwayat: the read asks for exactly the constant", async () => {
    const a = await pasang("kasir@contoh.test", "/riwayat", (x) => { vi.spyOn(x, "riwayatHariIni").mockResolvedValue([]); });
    await waitFor(() => expect(a.riwayatHariIni).toHaveBeenCalledWith(CV, BATAS_RIWAYAT, 0));
  });
  it("Pembelian: the note at the cap, none one below", async () => {
    await pasang("pemilik@contoh.test", "/pembelian", (a) => { vi.spyOn(a, "daftarPembelian").mockResolvedValue(banyakTagihan(BATAS_PEMBELIAN)); });
    expect(await screen.findByText(catatan(BATAS_PEMBELIAN))).toBeTruthy();
  });
  it("Pembelian: one row below the cap shows no note", async () => {
    await pasang("pemilik@contoh.test", "/pembelian", (a) => { vi.spyOn(a, "daftarPembelian").mockResolvedValue(banyakTagihan(BATAS_PEMBELIAN - 1)); });
    const tabel = await screen.findByRole("table", { name: "Daftar pembelian" });
    await waitFor(() => expect(within(tabel).getAllByRole("row")).toHaveLength(BATAS_PEMBELIAN));
    expect(screen.queryByText(/Hanya .* baris pertama/)).toBeNull();
  });
  it("Opname (no dates): the note says terbaru at the cap, none one below", async () => {
    await pasang("pemilik@contoh.test", "/opname", (a) => { vi.spyOn(a, "daftarOpname").mockResolvedValue(banyakOpname(BATAS_OPNAME)); });
    expect(await screen.findByText(`Hanya ${BATAS_OPNAME} baris terbaru yang dimuat.`)).toBeTruthy();
  });
  it("Opname: one row below the cap shows no note", async () => {
    await pasang("pemilik@contoh.test", "/opname", (a) => { vi.spyOn(a, "daftarOpname").mockResolvedValue(banyakOpname(BATAS_OPNAME - 1)); });
    await screen.findByRole("table", { name: "Daftar stok opname" });
    expect(screen.queryByText(/Hanya .* baris terbaru/)).toBeNull();
  });
});
