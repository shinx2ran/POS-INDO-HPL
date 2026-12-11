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
    await waitFor(() => expect(within(mutasi).getByRole("link", { name: nomor })).toBeTruthy());
    expect(within(mutasi).getAllByRole("link").length).toBeGreaterThanOrEqual(1);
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
    await waitFor(() => expect(within(kartu).getByText("Tidak ada koneksi")).toBeTruthy());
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
    expect(kartu.textContent).toContain("Jumlah 1000 nota aktif yang tampil");
  });

  it("12. only this store's notas are read and shown, never the other store's", async () => {
    const a = await dunia("pemilik@contoh.test");
    await aksi(a, "buka_sesi_kas", { modal_awal: 500_000, catatan: null });
    const spi = vi.spyOn(a, "riwayatHariIni").mockImplementation(async (toko) => (toko === CV ? [baris("INV-CV1")] : [baris("INV-DUA9", { tokoId: TOKO2 })]));
    pasang(a, "/kas");
    const kartu = await screen.findByRole("region", { name: "Transaksi hari ini" });
    await waitFor(() => expect(nomorUrut(kartu)).toEqual(["INV-CV1"]));
    expect(spi.mock.calls.every((c) => c[0] === CV)).toBe(true);
    expect(screen.queryByText("INV-DUA9")).toBeNull();
  });
});
