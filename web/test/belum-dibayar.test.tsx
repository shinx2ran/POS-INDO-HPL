// [rev 3.54] (decisions 401, 402, 406; PLAN.md R2c, R2d) The tab "Belum dibayar" of "Proyek & Komisi" for a kasir and a senior: who is still owed
// commission, paid from the drawer with the dialog of "Saldo" and its protection against paying twice; a business is held; a missing NIK is typed
// in place. Also the wording of "Saldo" and of the customer form. Every name and number is invented.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { CV } from "./bantu.ts";
import { ANDI, FEB, INTERIOR, log, type M, NIK, pasang, siap, tanpaNik, type U, UJANG } from "./tukang-bantu.tsx";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });
const isiNota = (a: AdapterPalsu) => (a as unknown as { nota: M[] }).nota;
function nota(id: number, tanggal: string, penerima: string, komisi: number): M {
  return {
    id: `d0000000-0000-4000-8000-${String(id).padStart(12, "0")}`, nomor: `N-${id}`, tanggal, toko_id: CV, status: "aktif", pelanggan_id: "00000000-0000-4000-8000-000000000001",
    pembeli: { nama: "Pembeli Contoh" }, total: 1_000_000, proyek_id: null, baris: [], pembayaran: [], jenis_nota: "eceran", komisi: { penerima_id: penerima, jumlah: komisi }, kasir_uid: "uid-kasir-1", kasir_nama: "Sari Kasir",
  };
}
const NAMA = "Belum dibayar";
async function bukaTab(u: U) {
  await screen.findByRole("heading", { name: "Proyek & Komisi" });
  await u.click(screen.getByRole("tab", { name: NAMA }));
  return screen.findByRole("table", { name: NAMA });
}
const baris = (nama: string) => within(screen.getByRole("table", { name: NAMA })).getAllByRole("row").find((r) => r.textContent!.includes(nama))!;
const dialog = () => screen.findByRole("dialog", { name: "Bayar komisi Pak Andi Tukang" });
const siapBayar = async (d: HTMLElement) => { await waitFor(() => expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(false)); };

describe("the tab Belum dibayar", () => {
  it("kasir and senior see it (the owner has Saldo): name, balance, last nota; a business has no pay button", async () => {
    for (const email of ["kasir@contoh.test", "senior@contoh.test"]) {
      const u = userEvent.setup();
      const a = await siap(email);
      isiNota(a).push(nota(1, "2027-01-05", ANDI, 100_000), nota(2, "2027-01-20", ANDI, 50_000), nota(3, "2027-01-12", INTERIOR, 40_000));
      const { unmount } = pasang(a, "/komisi");
      const t = await bukaTab(u);
      expect(within(screen.getByRole("tablist")).getAllByRole("tab").map((x) => x.textContent)).toEqual(["Proyek", NAMA]);
      expect(within(t).getAllByRole("columnheader").map((x) => x.textContent)).toEqual(["Nama", "Belum dibayar", "Nota terakhir", "Aksi"]);
      expect([...baris("Pak Andi").querySelectorAll("td")].map((x) => x.textContent)).toEqual(["Pak Andi Tukang", "Rp 150.000", "20-01-2027", "Bayar"]);
      expect(baris("CV Contoh Interior").textContent).toContain("Badan usaha: menunggu konsultan pajak");
      expect(within(baris("CV Contoh Interior")).queryByRole("button")).toBeNull();
      unmount();
    }
    const a = await siap("pemilik@contoh.test");
    pasang(a, "/komisi");
    await screen.findByRole("heading", { name: "Proyek & Komisi" });
    expect(within(screen.getByRole("tablist")).getAllByRole("tab").map((x) => x.textContent)).toEqual(["Proyek", "Komisi", "Pembayaran", "Saldo"]);
  });

  it("reads every page of 100, and says so when nobody is owed anything", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const satu = { nama: "Orang", orangBadan: "orang_pribadi", identitasLengkap: true, saldo: 1_000n, notaTerakhir: "2027-01-05", terakhirBayarPada: null, terakhirBayarBruto: null };
    const baca = vi.spyOn(a, "komisiBelumDibayar").mockImplementation(async (_t, batas, lewati) => Array.from({ length: Math.min(batas, Math.max(0, 130 - lewati)) }, (_, i) => ({ ...satu, penerimaId: `p-${lewati + i}`, nama: `Orang ${lewati + i}` })));
    const { unmount } = pasang(a, "/komisi");
    const t = await bukaTab(u);
    expect(within(t).getAllByRole("row")).toHaveLength(131);
    expect(baca.mock.calls.map((c) => [c[1], c[2]])).toEqual([[100, 0], [100, 100]]);
    unmount();
    baca.mockRestore();
    pasang(a, "/komisi");
    await bukaTab(u);
    expect(screen.getByText("Semua tukang sudah dibayar")).toBeTruthy();
  });

  it("pays from the drawer only, without a nota, with the figures shown before paying; the list is read again", async () => {
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, "2027-01-05", ANDI, 100_000));
    pasang(a, "/komisi");
    await bukaTab(u);
    await u.click(within(baris("Pak Andi")).getByRole("button", { name: "Bayar" }));
    const d = await dialog();
    await siapBayar(d);
    expect(within(d).queryByLabelText("Dibayar dari")).toBeNull();
    expect(d.textContent).toContain("Dibayar dari laci");
    expect((within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement).value).toBe("100.000");
    expect(within(d).getByTestId("komisi-pph").textContent).toBe("PPh 21 (2,5 %): Rp 2.500");
    expect(within(d).getByTestId("komisi-neto").textContent).toBe("Diterima tukang: Rp 97.500");
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await screen.findByText("Komisi Pak Andi Tukang dibayar: Rp 97.500 diterima tukang, dari laci.");
    expect(log(a, "bayar_komisi").map((l) => l.muatan)).toEqual([{ versi: 1, penerima_id: ANDI, bruto: 100_000, tempat: "laci", nota_id: null, catatan: null, neto_tampil: 97_500, saldo_tampil: 100_000 }]);
    await screen.findByText("Semua tukang sudah dibayar");
  });

  it("without an open drawer it says to open it first and does not send", async () => {
    const u = userEvent.setup();
    const a = await siap("kasir@contoh.test", []);
    isiNota(a).push(nota(1, "2027-01-05", ANDI, 100_000));
    pasang(a, "/komisi");
    await bukaTab(u);
    await u.click(within(baris("Pak Andi")).getByRole("button", { name: "Bayar" }));
    const d = await dialog();
    expect(await within(d).findByText("Laci belum dibuka hari ini. Buka kas dulu, lalu bayar.")).toBeTruthy();
    expect((within(d).getByRole("button", { name: "Bayar" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("an unknown outcome that took the row off the list is still offered (Pastikan pembayaran) and sends the same key: one payment", async () => {
    pengaturanKirim.opsi = { jeda: [0, 0, 0], acak: () => 0 };
    const u = userEvent.setup();
    const a = await siap();
    isiNota(a).push(nota(1, "2027-01-05", ANDI, 100_000));
    pasang(a, "/komisi");
    await bukaTab(u);
    await u.click(within(baris("Pak Andi")).getByRole("button", { name: "Bayar" }));
    let d = await dialog();
    await siapBayar(d);
    const asli = a.aksiSekali.bind(a);
    const kirim = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { await asli(...x); throw new GalatTransport("putus", "unavailable", null); });
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    expect(await within(d).findByText(/Belum pasti apakah pembayaran sudah tercatat/)).toBeTruthy();
    kirim.mockImplementation(asli);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    // leave the tab and come back: he is no longer on the list the database gives, the unanswered payment is
    await u.click(screen.getByRole("tab", { name: "Proyek" }));
    await bukaTab(u);
    await u.click(await within(baris("Pak Andi")).findByRole("button", { name: "Pastikan pembayaran" }));
    d = await dialog();
    expect((within(d).getByLabelText("Jumlah (bruto)") as HTMLInputElement).value).toBe("100.000");
    await siapBayar(d);
    await u.click(within(d).getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(new Set(kirim.mock.calls.map((c) => c[2])).size).toBe(1);
    expect(a.komisi.daftarBayar(CV)).toHaveLength(1);
    await screen.findByText("Semua tukang sudah dibayar");
  });

  it("no NIK: Isi NIK/NPWP on the row, and then he can be paid; at a rate of 0 nothing is asked", async () => {
    const u = userEvent.setup();
    const a = await siap();
    tanpaNik(a);
    isiNota(a).push(nota(1, "2027-01-05", ANDI, 100_000));
    const { unmount } = pasang(a, "/komisi");
    await bukaTab(u);
    await waitFor(() => expect(baris("Pak Andi").textContent).toContain("NIK/NPWP belum ada: komisi belum bisa dibayar"));
    expect(within(baris("Pak Andi")).queryByRole("button", { name: "Bayar" })).toBeNull();
    await u.click(within(baris("Pak Andi")).getByRole("button", { name: "Isi NIK/NPWP" }));
    const d = await screen.findByRole("dialog", { name: "Isi NIK/NPWP" });
    await u.type(within(d).getByRole("textbox", { name: "Nomor NIK" }), NIK);
    await u.click(within(d).getByRole("button", { name: "Simpan" }));
    await u.click(await within(baris("Pak Andi")).findByRole("button", { name: "Bayar" }));
    const b = await dialog();
    await siapBayar(b);
    await u.click(within(b).getByRole("button", { name: "Bayar" }));
    await screen.findByText(/dibayar: Rp 97.500/);
    unmount();
    const c = await siap();
    c.beli.pajak[CV]![0]!.komisiTarifBp = 0;
    isiNota(c).push(nota(1, "2027-01-05", UJANG, 100_000));
    pasang(c, "/komisi");
    await bukaTab(u);
    expect(await within(baris("Bang Ujang")).findByRole("button", { name: "Bayar" })).toBeTruthy();
    expect(baris("Bang Ujang").textContent).not.toContain("NIK/NPWP");
  });
});

describe("the wording of Saldo and of the customer form", () => {
  it("Saldo: plain headings, and a note only where somebody was paid too much", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    isiNota(a).push(nota(1, "2027-01-05", ANDI, 100_000));
    pasang(a, "/komisi");
    await u.click(await screen.findByRole("tab", { name: "Saldo" }));
    const t = await screen.findByRole("table", { name: "Saldo komisi per tukang" });
    expect(t.textContent).toContain("Komisi dari nota");
    expect(t.textContent).toContain("Sudah dibayar (sebelum PPh 21)");
    expect(screen.queryByText("Lebih bayar dipotong dari komisi berikutnya.")).toBeNull();
    await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: ANDI, bruto: 100_000, tempat: "rekening", nota_id: null, catatan: null, neto_tampil: 97_500, saldo_tampil: a.komisi.saldo(CV, ANDI) });
    isiNota(a)[0]!.status = "dibatalkan";
    await u.click(screen.getByRole("tab", { name: "Proyek" }));
    await u.click(screen.getByRole("tab", { name: "Saldo" }));
    expect(await screen.findByText("Lebih bayar dipotong dari komisi berikutnya.")).toBeTruthy();
  });

  it("the customer form calls the mark Tukang komisi tetap, says what it does, and says in plain words that a paid tukang's number is the owner's", async () => {
    const u = userEvent.setup();
    const a = await siap();
    Object.assign((a as unknown as { pelanggan: M[] }).pelanggan.find((p) => p.id === ANDI)!, { terimaKomisi: false });
    isiNota(a).push(nota(1, "2027-01-05", ANDI, 100_000));
    expect((await a.aksiSekali("bayar_komisi", CV, kunciBaru(), { versi: 1, penerima_id: ANDI, bruto: 1_000, tempat: "laci", nota_id: null, catatan: null, neto_tampil: 975, saldo_tampil: a.komisi.saldo(CV, ANDI) })).ok).toBe(true);
    pasang(a, "/pelanggan");
    await u.click(await screen.findByRole("button", { name: "Tambah pelanggan" }));
    expect(screen.getByLabelText("Tukang komisi tetap")).toBeTruthy();
    expect(screen.getByText(/Muncul paling atas saat memilih tukang\. Perlu NIK\/NPWP 16 angka\. Pelanggan lain juga bisa menerima komisi\./)).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Batal" }));
    await u.click(within((await screen.findByText("Pak Andi Tukang")).closest("tr")!).getByRole("button", { name: /Ubah/ }));
    await u.clear(await screen.findByLabelText("Nomor identitas"));
    await u.type(screen.getByLabelText("Nomor identitas"), NIK);
    await u.click(screen.getByRole("button", { name: "Simpan pelanggan" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Nama, NIK/NPWP, dan pilihan orang atau badan pelanggan ini hanya bisa diubah Pemilik");
  });
});
