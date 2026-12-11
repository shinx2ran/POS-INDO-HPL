// "Transaksi hari ini" of Kas harian: the list of today's notas with their payment type, the chips, search, sort, footer, links,
// the totals block (owner only, taken from the daily report read) and the "Mutasi laci" nota links. Fake backend only; every
// name and number is invented. The list logic is tried on hand-made rows (spy on riwayatHariIni); a few cases use real cash sales.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { kunciBaru } from "../src/data/kirim.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import type { BarisRiwayat } from "../src/data/jenis.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { rupiah, rupiahBesar } from "../src/data/waktu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

const H7 = new Date("2026-12-07T03:00:00Z");   // 10:00 WIB

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: H7, shouldAdvanceTime: true }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function dunia(email: string) {
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk(email, "sandi123");
  return a;
}
async function aksi(a: AdapterPalsu, nama: string, muatan: Record<string, unknown>) {
  const j = await a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...muatan });
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j;
}
/** One cash sale of the first item (the first send names the total, the second is the real one under the same key). */
async function jualTunai(a: AdapterPalsu) {
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, "1", 1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, "1", (j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
}
/** The drawer is open and the owner and the kasir each sold once in cash; `pemilikSaja` is the store's switch. Ends signed in as `akhir`. */
async function duniaNyata(pemilikSaja: boolean, akhir: string) {
  const a = await dunia("pemilik@contoh.test");
  await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
  await jualTunai(a);
  await a.masuk("kasir@contoh.test", "sandi123");
  await jualTunai(a);
  await a.masuk("pemilik@contoh.test", "sandi123");
  await aksi(a, "simpan_toko", { laporan_pemilik_saja: pemilikSaja });
  await a.masuk(akhir, "sandi123");
  return a;
}
function pasang(a: AdapterPalsu, jalur: string) {
  localStorage.setItem("pos:perangkat", "PC kasir");
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

function baris(n: string, o: Partial<BarisRiwayat> = {}): BarisRiwayat {
  return {
    tokoId: CV, notaId: `id-${n}`, nomor: n, tanggal: "2026-12-07", hariIni: true, waktu: "2026-12-07T01:00:00Z", asal: "kasir", jenisNota: "eceran",
    pelangganId: "p1", pembeliNama: "Umum", kasirUid: "k1", kasirNama: "Kasir Satu", total: 10_000, ppn: 0, metode: "tunai", status: "aktif",
    notaPenggantiId: null, sisaTempo: 0, kunciPerangkat: null, ...o,
  };
}
/** Read order A..F; newest is F. */
const CONTOH = [
  baris("INV-A1", { waktu: "2026-12-07T01:00:00Z", pembeliNama: "Andi Contoh", total: 100_000, metode: "tunai" }),
  baris("INV-B2", { waktu: "2026-12-07T02:00:00Z", pembeliNama: "Budi Contoh", kasirNama: "Kasir Dua", total: 250_000, metode: "transfer" }),
  baris("INV-C3", { waktu: "2026-12-07T02:30:00Z", pembeliNama: "Citra Contoh", total: 75_000, metode: "tempo" }),
  baris("INV-D4", { waktu: "2026-12-07T02:45:00Z", pembeliNama: "Dewi Contoh", total: 300_000, metode: "transfer,tunai" }),
  baris("INV-E5", { waktu: "2026-12-07T02:50:00Z", pembeliNama: "Eko Contoh", total: 40_000, metode: "tunai", status: "dibatalkan" }),
  baris("INV-F6/7", { waktu: "2026-12-07T02:55:00Z", pembeliNama: "Fani Contoh", total: 60_000, metode: "transfer", status: "diganti" }),
];
/** The drawer is open (so the screen shows its cards) and today's list is the given one. */
async function pasangContoh(email = "pemilik@contoh.test", daftar: BarisRiwayat[] = CONTOH) {
  const a = await dunia(email);
  await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
  const spi = vi.spyOn(a, "riwayatHariIni").mockResolvedValue(daftar);
  pasang(a, "/kas");
  const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
  await waitFor(() => expect(within(kartu).queryAllByTestId(/^transaksi-/).length).toBeGreaterThan(0));
  return { a, spi, kartu };
}
const nomorUrut = (kartu: HTMLElement) => within(kartu).queryAllByTestId(/^transaksi-/).map((e) => e.getAttribute("data-testid")!.slice("transaksi-".length));
const chip = (kartu: HTMLElement, nama: RegExp | string) => within(kartu).getByRole("button", { name: nama });
const jumlahTampil = (kartu: HTMLElement) => within(kartu).getByTestId("jumlah-transaksi-tampil").textContent;

describe("Transaksi hari ini: list, chips, sort, search, footer", () => {
  it("1. lists a real cash sale (number, customer, cashier, payment label, total), newest first", async () => {
    const a = await duniaNyata(false, "pemilik@contoh.test");
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    const daftar = await a.riwayatHariIni(CV, 200, 0);
    expect(daftar.length).toBe(2);
    await waitFor(() => expect(nomorUrut(kartu)).toEqual(daftar.map((r) => r.nomor)));
    const [baru] = daftar;
    const tr = within(kartu).getByTestId(`transaksi-${baru!.nomor}`);
    expect(tr.textContent).toContain(baru!.pembeliNama);
    expect(tr.textContent).toContain(baru!.kasirNama);
    expect(tr.textContent).toContain("Tunai");
    expect(tr.textContent).toContain(rupiah(baru!.total));
    expect(Date.parse(daftar[0]!.waktu)).toBeGreaterThanOrEqual(Date.parse(daftar[1]!.waktu));
  });

  it("1b. hand-made rows: newest first by default, payment labels shown", async () => {
    const { kartu } = await pasangContoh();
    expect(nomorUrut(kartu)).toEqual(["INV-F6/7", "INV-E5", "INV-D4", "INV-C3", "INV-B2", "INV-A1"]);
    expect(within(kartu).getByTestId("transaksi-INV-D4").textContent).toContain("Tunai + Transfer");
    // every nota is of today: the Waktu column shows the hour only (01:00 UTC is 08:00 WIB), never the date
    const sel = within(kartu).getByTestId("transaksi-INV-A1").querySelector("td")!;
    expect(sel.textContent).toBe("08:00");
    expect(within(kartu).getByTestId("transaksi-INV-C3").textContent).toContain("Tempo");
  });

  it("2. chip counts; Transfer shows its notas (also the split one); Tunai too; the active chip again shows all", async () => {
    const u = userEvent.setup();
    const { kartu } = await pasangContoh();
    expect(chip(kartu, /^Semua/).textContent).toBe("Semua6");
    expect(chip(kartu, /^Tunai/).textContent).toBe("Tunai3");
    expect(chip(kartu, /^Transfer/).textContent).toBe("Transfer3");
    expect(chip(kartu, /^Tempo/).textContent).toBe("Tempo1");
    expect(within(kartu).queryByRole("button", { name: /^Pindahan/ })).toBeNull();
    await u.click(chip(kartu, /^Transfer/));
    expect(nomorUrut(kartu)).toEqual(["INV-F6/7", "INV-D4", "INV-B2"]);
    expect(chip(kartu, /^Transfer/).getAttribute("aria-pressed")).toBe("true");
    await u.click(chip(kartu, /^Tunai/));
    expect(nomorUrut(kartu)).toEqual(["INV-E5", "INV-D4", "INV-A1"]);
    await u.click(chip(kartu, /^Tunai/));
    expect(nomorUrut(kartu)).toHaveLength(6);
    expect(chip(kartu, /^Semua/).getAttribute("aria-pressed")).toBe("true");
  });

  it("2b. a Pindahan chip appears only when a nota has that method", async () => {
    const { kartu } = await pasangContoh("pemilik@contoh.test", [baris("INV-P1", { metode: "pindahan" }), baris("INV-P2", { metode: "tunai" })]);
    expect(chip(kartu, /^Pindahan/).textContent).toBe("Pindahan1");
  });

  it("3. sorts by Cara bayar and by Total, both directions (ties keep the read's order)", async () => {
    const u = userEvent.setup();
    const { kartu } = await pasangContoh();
    await u.click(within(kartu).getByRole("button", { name: "Cara bayar" }));
    expect(nomorUrut(kartu)).toEqual(["INV-C3", "INV-B2", "INV-F6/7", "INV-A1", "INV-E5", "INV-D4"]);
    await u.click(within(kartu).getByRole("button", { name: "Cara bayar" }));
    expect(nomorUrut(kartu)).toEqual(["INV-D4", "INV-A1", "INV-E5", "INV-B2", "INV-F6/7", "INV-C3"]);
    await u.click(within(kartu).getByRole("button", { name: "Total" }));
    expect(nomorUrut(kartu)).toEqual(["INV-E5", "INV-F6/7", "INV-C3", "INV-A1", "INV-B2", "INV-D4"]);
    await u.click(within(kartu).getByRole("button", { name: "Total" }));
    expect(nomorUrut(kartu)).toEqual(["INV-D4", "INV-B2", "INV-A1", "INV-C3", "INV-F6/7", "INV-E5"]);
  });

  it("4. search by nota number and by customer; no match shows the reset, which clears search and chip", async () => {
    const u = userEvent.setup();
    const { kartu } = await pasangContoh();
    const kotak = within(kartu).getByRole("searchbox", { name: "Cari" });
    await u.type(kotak, "INV-C3");
    await waitFor(() => expect(nomorUrut(kartu)).toEqual(["INV-C3"]));
    await u.clear(kotak);
    await u.type(kotak, "budi");
    await waitFor(() => expect(nomorUrut(kartu)).toEqual(["INV-B2"]));
    await u.clear(kotak);
    await u.click(chip(kartu, /^Transfer/));
    await u.type(kotak, "zzzz");
    await waitFor(() => expect(within(kartu).getByText("Tidak ada baris yang cocok")).toBeTruthy());
    expect(nomorUrut(kartu)).toEqual([]);
    const hapus = within(kartu).getAllByRole("button", { name: "Hapus pencarian" });
    await u.click(hapus[hapus.length - 1]!);
    await waitFor(() => expect(nomorUrut(kartu)).toHaveLength(6));
    expect((kotak as HTMLInputElement).value).toBe("");
    expect(chip(kartu, /^Semua/).getAttribute("aria-pressed")).toBe("true");
  });

  it("5. the footer sums only active notas; a cancelled and a replaced nota are greyed, named, not summed, and a line says so", async () => {
    const { kartu } = await pasangContoh();
    // active: 100.000 + 250.000 + 75.000 + 300.000
    expect(jumlahTampil(kartu)).toBe(rupiah(725_000));
    expect(kartu.textContent).toContain("Jumlah 4 nota aktif yang tampil");
    const batal = within(kartu).getByTestId("transaksi-INV-E5");
    const ganti = within(kartu).getByTestId("transaksi-INV-F6/7");
    expect(batal.getAttribute("data-status")).toBe("dibatalkan");
    expect(ganti.getAttribute("data-status")).toBe("diganti");
    expect(batal.className).toContain("ds-baris-redup");
    expect(ganti.className).toContain("ds-baris-redup");
    expect(batal.textContent).toContain("Dibatalkan");
    expect(ganti.textContent).toContain("Diganti");
    expect(within(kartu).getByTestId("transaksi-INV-A1").className).not.toContain("ds-baris-redup");
    expect(kartu.textContent).toContain("2 nota diganti atau dibatalkan tidak dijumlahkan.");
  });

  it("6. each nota number is a link to /riwayat?nota=<number, URL-encoded>", async () => {
    const { kartu } = await pasangContoh();
    const taut = within(kartu).getByRole("link", { name: "INV-F6/7" });
    expect(taut.getAttribute("href")).toBe(`/riwayat?nota=${encodeURIComponent("INV-F6/7")}`);
    expect(taut.getAttribute("href")).toBe("/riwayat?nota=INV-F6%2F7");
    expect(within(kartu).getByRole("link", { name: "INV-A1" }).getAttribute("href")).toBe("/riwayat?nota=INV-A1");
  });

  it("empty: no notas shows the plain line and no table", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(within(kartu).getByText("Belum ada nota hari ini")).toBeTruthy());
    expect(within(kartu).queryByRole("table")).toBeNull();
  });
});

describe("Transaksi hari ini: before the first answer", () => {
  it("says Memuat… and shows neither chips nor an empty-list line; the list and the chips come with the answer", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    let lepas!: (r: BarisRiwayat[]) => void;
    vi.spyOn(a, "riwayatHariIni").mockReturnValue(new Promise((r) => { lepas = r; }));
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    expect(within(kartu).getByText("Memuat…")).toBeTruthy();
    expect(within(kartu).queryByRole("group", { name: "Saring cara bayar" })).toBeNull();
    expect(within(kartu).queryByText("Belum ada nota hari ini")).toBeNull();
    lepas(CONTOH);
    await waitFor(() => expect(nomorUrut(kartu)).toHaveLength(6));
    expect(within(kartu).queryByText("Memuat…")).toBeNull();
    expect(within(kartu).getByRole("group", { name: "Saring cara bayar" })).toBeTruthy();
  });
});

describe("Transaksi hari ini: totals block and rights", () => {
  it("7a. the owner sees the four figures exactly as the daily report read gave them", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    vi.spyOn(a, "riwayatHariIni").mockResolvedValue(CONTOH);
    const h = (metode: string, jumlah: bigint, pelunasan: bigint) => ({ tanggal: "2026-12-07", metode, masuk: 0n, kembali: 0n, jumlah, pindahan: 0n, pelunasan });
    const spi = vi.spyOn(a, "penjualanHarian").mockResolvedValue([h("tunai", 1_234_567n, 11_000n), h("transfer", 7_654_321n, 22_000n), h("tempo", 987_654n, 0n)]);
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    const blok = await within(kartu).findByRole("group", { name: "Penjualan hari ini per cara bayar" });
    expect(within(blok).getByTestId("harian-tunai").textContent).toBe(rupiahBesar(1_234_567n));
    expect(within(blok).getByTestId("harian-transfer").textContent).toBe(rupiahBesar(7_654_321n));
    expect(within(blok).getByTestId("harian-tempo").textContent).toBe(rupiahBesar(987_654n));
    expect(within(blok).getByTestId("harian-pelunasan").textContent).toBe(rupiahBesar(33_000n));
    for (const label of ["Tunai", "Transfer", "Penjualan tempo (kredit)", "Pelunasan tempo (terpisah)"]) expect(blok.textContent).toContain(label);
    expect(spi).toHaveBeenCalledWith(CV, { dari: "2026-12-07", sampai: "2026-12-07" }, 20, 0);
    expect(within(kartu).queryByText("Hanya nota yang Anda buat sendiri hari ini yang tampil.")).toBeNull();
  });

  it("7b. a kasir of a store whose reports are the owner's only: no totals block, the report is never read, the own-notas line shows", async () => {
    const a = await duniaNyata(true, "kasir@contoh.test");
    const spi = vi.spyOn(a, "penjualanHarian");
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(nomorUrut(kartu)).toHaveLength(1));
    expect(within(kartu).getByText("Hanya nota yang Anda buat sendiri hari ini yang tampil.")).toBeTruthy();
    expect(within(kartu).queryByRole("group", { name: "Penjualan hari ini per cara bayar" })).toBeNull();
    expect(within(kartu).queryByTestId("harian-tunai")).toBeNull();
    expect(spi).not.toHaveBeenCalled();
  });
});

describe("Mutasi laci: nota links", () => {
  it("8a. the owner: a cash sale's number is a link; typing the number in that card's search keeps the row", async () => {
    const u = userEvent.setup();
    const a = await duniaNyata(false, "pemilik@contoh.test");
    const nomor = (await a.riwayatHariIni(CV, 200, 0))[0]!.nomor;
    pasang(a, "/kas");
    const mutasi = await screen.findByRole("region", { name: "Mutasi laci" });
    const taut = await within(mutasi).findByRole("link", { name: nomor });
    expect(taut.getAttribute("href")).toBe(`/riwayat?nota=${encodeURIComponent(nomor)}`);
    await u.type(within(mutasi).getByRole("searchbox", { name: "Cari" }), nomor);
    // two cash sales are in the drawer; the number keeps its own row only
    await waitFor(() => expect(mutasi.querySelectorAll("tbody tr")).toHaveLength(1));
    expect(within(mutasi).getByRole("link", { name: nomor })).toBeTruthy();
  });

  it("8b. the restricted kasir: the same number is plain text, not a link; the search still finds it", async () => {
    const u = userEvent.setup();
    const a = await duniaNyata(true, "kasir@contoh.test");
    const nomor = (await a.riwayatHariIni(CV, 200, 0))[0]!.nomor;
    pasang(a, "/kas");
    const mutasi = await screen.findByRole("region", { name: "Mutasi laci" });
    await waitFor(() => expect(mutasi.textContent).toContain(nomor));
    expect(within(mutasi).queryByRole("link")).toBeNull();
    await u.type(within(mutasi).getByRole("searchbox", { name: "Cari" }), nomor);
    await waitFor(() => expect(mutasi.textContent).toContain(nomor));
    expect(within(mutasi).queryByRole("link")).toBeNull();
  });
});

describe("the kasir_senior of a store whose reports are the owner's only: every nota, no report", () => {
  it("8c. lists and links every nota of the day (no own-notas line), and the report is neither shown nor read", async () => {
    const a = await duniaNyata(true, "senior@contoh.test");
    const spi = vi.spyOn(a, "penjualanHarian");
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(nomorUrut(kartu)).toHaveLength(2));
    expect(within(kartu).queryByText("Hanya nota yang Anda buat sendiri hari ini yang tampil.")).toBeNull();
    expect(within(kartu).getAllByRole("link")).toHaveLength(2);
    const mutasi = await screen.findByRole("region", { name: "Mutasi laci" });
    await waitFor(() => expect(within(mutasi).getAllByRole("link")).toHaveLength(2));
    expect(within(kartu).queryByRole("group", { name: "Penjualan hari ini per cara bayar" })).toBeNull();
    expect(spi).not.toHaveBeenCalled();
  });
});

describe("Transaksi hari ini: reload, failure, paging, store separation", () => {
  it("9. the page's Muat ulang reads the card again", async () => {
    const { spi } = await pasangContoh();
    const dulu = spi.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(spi.mock.calls.length).toBeGreaterThan(dulu));
  });

  it("10. a failed read shows its message in the card", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    vi.spyOn(a, "riwayatHariIni").mockRejectedValue(new Error("putus"));
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(within(kartu).getByText("Daftar nota tidak dapat dimuat: Tidak ada koneksi")).toBeTruthy());
    expect(within(kartu).queryByText("Memuat…")).toBeNull();
    expect(nomorUrut(kartu)).toEqual([]);
  });

  it("10b. the report read fails while the list loads: the message names the figures, the list is whole, no figures are shown", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    vi.spyOn(a, "riwayatHariIni").mockResolvedValue(CONTOH);
    vi.spyOn(a, "penjualanHarian").mockRejectedValue(new Error("putus"));
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(within(kartu).getByText("Angka per cara bayar tidak dapat dimuat: Tidak ada koneksi")).toBeTruthy());
    expect(nomorUrut(kartu)).toHaveLength(6);
    expect(within(kartu).queryByText(/^Daftar nota/)).toBeNull();
    expect(within(kartu).queryByRole("group", { name: "Penjualan hari ini per cara bayar" })).toBeNull();
  });

  it("10c. a later reload that fails keeps the rows and the figures shown before, and says they were not read again", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    const h = (metode: string, jumlah: bigint) => ({ tanggal: "2026-12-07", metode, masuk: jumlah, kembali: 0n, jumlah, pindahan: 0n, pelunasan: 0n });
    const spi = vi.spyOn(a, "riwayatHariIni").mockResolvedValue(CONTOH);
    const lap = vi.spyOn(a, "penjualanHarian").mockResolvedValue([h("tunai", 4_321_000n)]);
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(nomorUrut(kartu)).toHaveLength(6));
    await waitFor(() => expect(within(kartu).getByTestId("harian-tunai").textContent).toBe(rupiahBesar(4_321_000n)));
    // the figures only
    lap.mockRejectedValue(new Error("putus"));
    fireEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(within(kartu).getByText("Angka per cara bayar belum diperbarui: Tidak ada koneksi")).toBeTruthy());
    expect(within(kartu).getByTestId("harian-tunai").textContent).toBe(rupiahBesar(4_321_000n));
    expect(nomorUrut(kartu)).toHaveLength(6);
    // then the list too: each part says it was not read again (the figures still on the screen are the earlier ones)
    spi.mockRejectedValue(new Error("putus"));
    fireEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(within(kartu).getByText("Daftar nota belum diperbarui: Tidak ada koneksi")).toBeTruthy());
    expect(within(kartu).getByText("Angka per cara bayar belum diperbarui: Tidak ada koneksi")).toBeTruthy();
    expect(within(kartu).getByTestId("harian-tunai").textContent).toBe(rupiahBesar(4_321_000n));
    expect(nomorUrut(kartu)).toHaveLength(6);
    // and a reload that works clears the message
    spi.mockResolvedValue(CONTOH.slice(0, 2));
    lap.mockResolvedValue([h("tunai", 5_000n)]);
    fireEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(nomorUrut(kartu)).toHaveLength(2));
    expect(within(kartu).queryByText(/belum diperbarui|tidak dapat dimuat/)).toBeNull();
    expect(within(kartu).getByTestId("harian-tunai").textContent).toBe(rupiahBesar(5_000n));
  });

  it("10e. both reads fail on the first load: each part says so, and neither rows nor figures are shown", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    vi.spyOn(a, "riwayatHariIni").mockRejectedValue(new Error("putus"));
    vi.spyOn(a, "penjualanHarian").mockRejectedValue(new Error("putus"));
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(within(kartu).getByText("Daftar nota tidak dapat dimuat: Tidak ada koneksi")).toBeTruthy());
    expect(within(kartu).getByText("Angka per cara bayar tidak dapat dimuat: Tidak ada koneksi")).toBeTruthy();
    expect(nomorUrut(kartu)).toEqual([]);
    expect(within(kartu).queryByRole("group", { name: "Penjualan hari ini per cara bayar" })).toBeNull();
  });

  it("10d. a page that fails in the middle shows nothing half-read: no rows of the first page, and the message", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    const penuh = Array.from({ length: 200 }, (_, i) => baris(`INV-${i}`, { total: 1_000 }));
    vi.spyOn(a, "riwayatHariIni").mockImplementation(async (_t, _b, lewati) => { if (lewati === 0) return penuh; throw new Error("putus"); });
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(within(kartu).getByText("Daftar nota tidak dapat dimuat: Tidak ada koneksi")).toBeTruthy());
    expect(nomorUrut(kartu)).toEqual([]);
    expect(within(kartu).queryByTestId("jumlah-transaksi-tampil")).toBeNull();
  });

  it("9b. the answer of an older reload that arrives after a newer one is dropped", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    let lepasLama!: (r: BarisRiwayat[]) => void;
    const lama = new Promise<BarisRiwayat[]>((r) => { lepasLama = r; });
    const spi = vi.spyOn(a, "riwayatHariIni").mockReturnValueOnce(lama).mockResolvedValue([baris("INV-BARU")]);
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(spi).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(nomorUrut(kartu)).toEqual(["INV-BARU"]));
    lepasLama([baris("INV-LAMA")]);
    await new Promise((r) => setTimeout(r, 50));
    expect(nomorUrut(kartu)).toEqual(["INV-BARU"]);
  });

  it("11a. more than 200 notas: a second page is read (200 then 3 -> 203 listed)", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    const buat = (dari: number, n: number) => Array.from({ length: n }, (_, i) => baris(`INV-${dari + i}`, { total: 1_000, waktu: `2026-12-07T02:${String(Math.floor((dari + i) / 60) % 60).padStart(2, "0")}:00Z` }));
    const spi = vi.spyOn(a, "riwayatHariIni").mockImplementation(async (_t, _b, lewati) => (lewati === 0 ? buat(0, 200) : lewati === 200 ? buat(200, 3) : []));
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(jumlahTampil(kartu)).toBe(rupiah(203_000)));
    expect(kartu.textContent).toContain("Jumlah 203 nota aktif yang tampil");
    expect(spi.mock.calls.map((c) => c[2])).toEqual([0, 200]);
    expect(within(kartu).queryByText("Menampilkan 1.000 nota terbaru hari ini.")).toBeNull();
  });

  it("11b. five full pages: 1.000 listed and the line about the newest 1.000 shows", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    const spi = vi.spyOn(a, "riwayatHariIni").mockImplementation(async (_t, b, lewati) => Array.from({ length: b }, (_, i) => baris(`INV-${lewati + i}`, { total: 1_000 })));
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(within(kartu).getByText("Menampilkan 1.000 nota terbaru hari ini.")).toBeTruthy());
    expect(spi.mock.calls.map((c) => c[2])).toEqual([0, 200, 400, 600, 800]);
    expect(kartu.textContent).toContain("Jumlah 1.000 nota aktif yang tampil");
    expect(chip(kartu, /^Semua/).textContent).toBe("Semua1.000");
  });

  it("11d. five full pages with one nota read twice: the line names the number really listed (999), not a fixed 1.000", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    // page 5 starts with the last nota of page 4, so 5 x 200 rows hold 999 notas
    vi.spyOn(a, "riwayatHariIni").mockImplementation(async (_t, _b, lewati) =>
      Array.from({ length: 200 }, (_, i) => baris(`INV-${lewati === 800 ? 799 + i : lewati + i}`, { total: 1_000 })));
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(jumlahTampil(kartu)).toBe(rupiah(999_000)));
    expect(within(kartu).getByText("Menampilkan 999 nota terbaru hari ini.")).toBeTruthy();
    expect(kartu.textContent).toContain("Jumlah 999 nota aktif yang tampil");
    expect(chip(kartu, /^Semua/).textContent).toBe("Semua999");
  });

  it("11c. a sale saved between two page reads puts one nota on both pages: it is listed and summed once", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    const buat = (dari: number, n: number) => Array.from({ length: n }, (_, i) => baris(`INV-${dari + i}`, { total: 1_000 }));
    // page 2 starts with the last nota of page 1 (every row moved down by one), then two more
    vi.spyOn(a, "riwayatHariIni").mockImplementation(async (_t, _b, lewati) => (lewati === 0 ? buat(0, 200) : lewati === 200 ? buat(199, 3) : []));
    const galat = vi.spyOn(console, "error").mockImplementation(() => {});
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(jumlahTampil(kartu)).toBe(rupiah(202_000)));
    expect(kartu.textContent).toContain("Jumlah 202 nota aktif yang tampil");
    expect(chip(kartu, /^Semua/).textContent).toBe("Semua202");
    expect(within(kartu).getAllByTestId("transaksi-INV-199")).toHaveLength(1);
    expect(galat.mock.calls.some((c) => String(c[0]).includes("same key"))).toBe(false);
  });

  it("12. a user of two stores: each store's card lists that store's notas only, also after the screen is switched to the other store", async () => {
    const u = userEvent.setup();
    vi.setSystemTime(new Date("2027-02-02T03:00:00Z"));   // both stores sell
    const a = await dunia("kasir@contoh.test");
    for (const t of [CV, TOKO2]) expect((await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 })).ok).toBe(true);
    // one mixed cart, saved as the till does: CV 185.000 and the second store 190.000
    const { versi: _v, ...nCv } = muatanTunai(await satuanDari(a, CV, "HPL-0001"), "1", 185_000);
    const { versi: _w, ...nT2 } = muatanTunai(await satuanDari(a, TOKO2, "CAT-0005"), "2", 190_000);
    const j = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), { versi: 1, keranjang_id: crypto.randomUUID(), bagian: [{ toko_id: CV, ...nCv }, { toko_id: TOKO2, ...nT2 }] });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const spi = vi.spyOn(a, "riwayatHariIni");
    pasang(a, "/kas");
    const kartu = () => screen.getByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(jumlahTampil(kartu())).toBe(rupiah(185_000)));
    expect(nomorUrut(kartu())).toHaveLength(1);
    expect(spi.mock.calls.every((c) => c[0] === CV)).toBe(true);
    spi.mockClear();
    await u.click(await screen.findByRole("button", { name: /^Buka kas / }));
    await waitFor(() => expect(jumlahTampil(kartu())).toBe(rupiah(190_000)));
    expect(nomorUrut(kartu())).toHaveLength(1);
    expect(kartu().textContent).not.toContain(rupiah(185_000));
    expect(spi.mock.calls.every((c) => c[0] === TOKO2)).toBe(true);
  });
});
