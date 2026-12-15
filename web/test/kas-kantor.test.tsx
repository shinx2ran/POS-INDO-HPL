// [rev 3.49] (decisions 337-342) "Kas kantor" on the fake adapter: who may open it (the owner, the admin with and without admin_penuh, a
// cashier, the consultant), the balance and the ledger with each transfer direction, SALDO_KAS_KURANG, the unknown-outcome behaviour (one
// key, Kirim ulang), a supplier paid from the office cash, a drawer transfer on Kas harian (its own line and chip), and the Tempat filter of
// the expense report. Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { labelMutasiKas } from "../src/data/kas-kantor.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { muatanPembelian, pratinjauPembelian, type FormBeli } from "../src/data/pembelian.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, satuanDari } from "./bantu.ts";

const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";

beforeEach(() => {
  localStorage.setItem("pos:perangkat", "PC kasir");
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

async function siap(email: string, sebelum?: (a: AdapterPalsu) => void | Promise<void>): Promise<AdapterPalsu> {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk(email, "sandi123");
  await sebelum?.(a);
  return a;
}
function pasang(a: AdapterPalsu, jalur: string) {
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const penuh = (a: AdapterPalsu) => a.aturAdminPenuh(CV, true);
const tautanMenu = () => within(document.querySelector(".app-sisi-menu") as HTMLElement).getAllByRole("link").map((l) => l.textContent);
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const nonaktif = (e: HTMLElement) => e.matches(":disabled");
const saldo = () => screen.getByTestId("saldo-kas-kantor").textContent;
const jenisDaftar = () => screen.queryAllByTestId("jenis-kas").map((x) => x.textContent);

/** An action straight on the fake, as the signed-in user; it must succeed. */
async function aksi(a: AdapterPalsu, nama: string, muatan: Record<string, unknown>) {
  const j = await a.aksiSekali(nama, CV, kunciBaru(), muatan);
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j;
}
const modalKeKas = (a: AdapterPalsu, jumlah: number) =>
  aksi(a, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "kas", jumlah, catatan: "Modal kas kantor" });
const bukaLaci = (a: AdapterPalsu, modal = 500_000) => aksi(a, "buka_sesi_kas", { versi: 1, modal_awal: modal });
const pindah = (a: AdapterPalsu, dari: string, ke: string, jumlah: number) => aksi(a, "pindah_uang", { versi: 1, dari, ke, jumlah, catatan: null });

async function bukaKasKantor(a: AdapterPalsu) {
  pasang(a, "/kas-kantor");
  expect(await screen.findByRole("heading", { name: "Kas kantor" })).toBeTruthy();
  await waitFor(() => expect(saldo()).not.toBe("…"));
}
/** Fills the owner's "Pindah uang" form and presses Simpan. */
async function isiPindah(u: ReturnType<typeof userEvent.setup>, dari: string, ke: string, jumlah: string, catatan = "") {
  if (!screen.queryByRole("group", { name: "Pindah uang" })) await u.click(screen.getByRole("button", { name: "Pindah uang" }));
  const f = screen.getByRole("group", { name: "Pindah uang" });
  if (dari === "laci") await waitFor(() => expect(within(f).getByRole("option", { name: "Laci" })).toBeTruthy());
  await u.selectOptions(within(f).getByLabelText("Dari"), dari);
  await u.selectOptions(within(f).getByLabelText("Ke"), ke);
  const j = within(f).getByLabelText("Jumlah");
  await u.clear(j);
  await u.type(j, jumlah);
  if (catatan) await u.type(within(f).getByLabelText("Catatan"), catatan);
  await u.click(within(f).getByRole("button", { name: "Simpan" }));
}

describe("labelMutasiKas", () => {
  it("[rev 3.51] a salary payment is 'Gaji' and its cancellation's mirror (plus) 'Pembatalan gaji', as biaya and bayar_supplier", () => {
    const baris = (jenis: string, jumlah: number) => labelMutasiKas({ jenis, jumlah, pindahUang: null });
    expect(baris("gaji", -4_000_000)).toBe("Gaji");
    expect(baris("gaji", 4_000_000)).toBe("Pembatalan gaji");
    expect(baris("biaya", -25_000)).toBe("Biaya");
    expect(baris("biaya", 25_000)).toBe("Pembatalan biaya");
    expect(baris("bayar_supplier", 10_000)).toBe("Pembatalan bayar supplier");
  });
});

describe("who may open Kas kantor", () => {
  it("the owner: the menu item, the balance, the ledger and the Pindah uang button", async () => {
    const a = await siap("pemilik@contoh.test", (x) => modalKeKas(x, 1_000_000).then(() => undefined));
    await bukaKasKantor(a);
    expect(tautanMenu()).toContain("Kas kantor");
    expect(saldo()).toBe("Rp 1.000.000");
    expect(screen.getByRole("button", { name: "Pindah uang" })).toBeTruthy();
    expect(await screen.findByText("Setoran modal")).toBeTruthy();
  });

  it("the admin where admin_penuh is on: the menu item, the balance and the ledger, but no transfer; the fake refuses its pindah_uang", async () => {
    const a = await siap("pemilik@contoh.test", (x) => modalKeKas(x, 400_000).then(() => undefined));
    await a.masuk("admin@contoh.test", "sandi123");
    penuh(a);
    await bukaKasKantor(a);
    expect(tautanMenu()).toContain("Kas kantor");
    expect(saldo()).toBe("Rp 400.000");
    expect(screen.queryByRole("button", { name: "Pindah uang" })).toBeNull();
    const j = await a.aksiSekali("pindah_uang", CV, kunciBaru(), { versi: 1, dari: "rekening", ke: "kas", jumlah: 1_000, catatan: null });
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
  });

  it("the admin where admin_penuh is off: no menu item, the page refuses and reads nothing; the fake refuses the read", async () => {
    const a = await siap("admin@contoh.test");
    const mata = vi.spyOn(a, "saldoKasKantor");
    pasang(a, "/kas-kantor");
    expect(await screen.findByText("Kas kantor hanya untuk pemilik (admin bila pemilik mengizinkan di pengaturan toko).")).toBeTruthy();
    expect(tautanMenu()).not.toContain("Kas kantor");
    await new Promise((r) => setTimeout(r, 30));
    expect(mata).not.toHaveBeenCalled();
    mata.mockRestore();
    await expect(a.saldoKasKantor(CV)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
  });

  it("a cashier and the consultant: no menu item, the page refuses, and the fake refuses the reads", async () => {
    for (const email of ["kasir@contoh.test", "konsultan@contoh.test"]) {
      const a = await siap(email);
      const v = pasang(a, "/kas-kantor");
      expect(await screen.findByText("Kas kantor hanya untuk pemilik.")).toBeTruthy();
      expect(tautanMenu()).not.toContain("Kas kantor");
      await expect(a.saldoKasKantor(CV)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
      await expect(a.mutasiKasKantor(CV, "2026-12-01", "2026-12-31", 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
      v.unmount();
    }
  });
});

describe("the balance, the ledger and Pindah uang", () => {
  it("each direction: from and to the drawer, from and to the bank account; the ledger names the other side and the balance follows", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => { await modalKeKas(x, 1_000_000); await bukaLaci(x); });
    await bukaKasKantor(a);
    await isiPindah(u, "laci", "kas", "100000", "Setor dari laci");
    expect(await screen.findByText("Pindah uang dicatat")).toBeTruthy();
    await waitFor(() => expect(saldo()).toBe("Rp 1.100.000"));
    await isiPindah(u, "kas", "laci", "30000");
    await waitFor(() => expect(saldo()).toBe("Rp 1.070.000"));
    await isiPindah(u, "rekening", "kas", "200000");
    await waitFor(() => expect(saldo()).toBe("Rp 1.270.000"));
    await isiPindah(u, "kas", "rekening", "50000");
    await waitFor(() => expect(saldo()).toBe("Rp 1.220.000"));
    await waitFor(() => expect(jenisDaftar()).toHaveLength(5));
    expect(new Set(jenisDaftar())).toEqual(new Set(["Setoran modal", "Pindah dari laci", "Pindah ke laci", "Pindah dari rekening", "Pindah ke rekening"]));
    expect(screen.getByText("Setor dari laci")).toBeTruthy();
    // each transfer: one header and two rows that sum to zero, the session written on the drawer side only
    const kirim = log(a, "pindah_uang");
    expect(kirim.map((x) => [x.muatan.dari, x.muatan.ke, x.muatan.jumlah])).toEqual([["laci", "kas", 100_000], ["kas", "laci", 30_000], ["rekening", "kas", 200_000], ["kas", "rekening", 50_000]]);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(4);
    expect((await a.saldoKasKantor(CV)).saldo).toBe(1_220_000);
  });

  it("Ke follows Dari: one side is always Kas kantor, and Laci is offered only while the drawer is open", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    await bukaKasKantor(a);
    await u.click(screen.getByRole("button", { name: "Pindah uang" }));
    const f = screen.getByRole("group", { name: "Pindah uang" });
    const opsi = (label: string) => within(within(f).getByLabelText(label)).getAllByRole("option").map((o) => o.textContent);
    expect(opsi("Dari")).toEqual(["Kas kantor", "Rekening"]);
    expect(opsi("Ke")).toEqual(["Kas kantor"]);
    await u.selectOptions(within(f).getByLabelText("Dari"), "kas");
    expect(opsi("Ke")).toEqual(["Rekening"]);
  });

  it("SALDO_KAS_KURANG: more out of the office cash than it holds is refused with its text and nothing is written", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", (x) => modalKeKas(x, 20_000).then(() => undefined));
    await bukaKasKantor(a);
    await isiPindah(u, "kas", "rekening", "50000");
    expect(await screen.findByText(/Saldo kas kantor tidak cukup/)).toBeTruthy();
    expect(log(a, "pindah_uang")).toHaveLength(1);
    expect(a.kantor.pindah).toHaveLength(0);
    expect(saldo()).toBe("Rp 20.000");
    // the form stays editable; the corrected transfer goes under the same key
    const f = screen.getByRole("group", { name: "Pindah uang" });
    expect(nonaktif(within(f).getByLabelText("Jumlah"))).toBe(false);
    await isiPindah(u, "kas", "rekening", "20000");
    expect(await screen.findByText("Pindah uang dicatat")).toBeTruthy();
    await waitFor(() => expect(saldo()).toBe("Rp 0"));
    expect(new Set(log(a, "pindah_uang").map((x) => x.kunci)).size).toBe(1);
  });

  it("an unknown outcome freezes the transfer; Kirim ulang sends the same key and payload and it is recorded once", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "pindah_uang" || !k.putus) return asli(ak, toko, kunci, muatan);
      await asli(ak, toko, kunci, muatan);
      throw new GalatTransport("Failed to fetch");
    });
    await bukaKasKantor(a);
    await isiPindah(u, "rekening", "kas", "75000");
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    const f = screen.getByRole("group", { name: "Pindah uang" });
    expect(nonaktif(within(f).getByLabelText("Jumlah"))).toBe(true);
    expect(nonaktif(screen.getByRole("combobox", { name: "Toko" }))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Pindah uang dicatat")).toBeTruthy();
    await waitFor(() => expect(saldo()).toBe("Rp 75.000"));
    const kirim = log(a, "pindah_uang");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(a.kantor.pindah).toHaveLength(1);
    expect(nonaktif(screen.getByRole("combobox", { name: "Toko" }))).toBe(false);
  });
});

async function beliTempo(x: AdapterPalsu, nomor: string) {
  const s = await satuanDari(x, CV, "LEM-0001");
  const f: FormBeli = { supplierId: LAMINASI, supplierPkp: null, nomorNota: nomor, tanggalNota: "2026-12-05", tanggalTerima: "2026-12-05", caraBayar: "tempo",
    jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
    baris: [{ kunci: "1", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty: "10", qtyTeks: "10", harga: 40_000 }] };
  const p = pratinjauPembelian(await x.pengaturanPajak(CV), f, true);
  const j = await aksi(x, "simpan_pembelian", muatanPembelian(f, p.ok ? p.hasil.total : 0, { supplierPkpDiketahui: true }));
  return (j.data as { pembelian: { id: string; total: number } }).pembelian;
}

describe("Utang supplier paid from the office cash", () => {
  it("the owner picks Kas kantor: the payment is recorded from kas, the balance drops and the ledger names the supplier", async () => {
    const u = userEvent.setup();
    let total = 0;
    const a = await siap("pemilik@contoh.test", async (x) => { await modalKeKas(x, 1_000_000); total = (await beliTempo(x, "INV-KK-1")).total; });
    pasang(a, "/utang");
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await screen.findByRole("button", { name: "Isi semua sisa" }));
    const tempat = screen.getByLabelText("Bayar dari");
    expect(within(tempat).getAllByRole("option").map((o) => o.textContent)).toContain("Kas kantor");
    await u.selectOptions(tempat, "kas");
    await u.type(screen.getByLabelText("Referensi pembayaran"), "KK-01");
    await u.click(screen.getByRole("button", { name: /^Bayar Rp/ }));
    expect(await screen.findByText(/Pembayaran Rp .* tercatat \(kas kantor\)\. 1 tagihan lunas\./)).toBeTruthy();
    expect(log(a, "bayar_supplier").map((x) => x.muatan.tempat)).toEqual(["kas"]);
    expect((await a.saldoKasKantor(CV)).saldo).toBe(1_000_000 - total);
    const m = await a.mutasiKasKantor(CV, "2026-12-01", "2026-12-31", 100, 0);
    expect(m.find((r) => r.jenis === "bayar_supplier")).toMatchObject({ jumlah: -total, pembayaranSupplier: { referensi: "KK-01", supplierNama: "PT Contoh Laminasi" } });
  });

  it("the office cash short: SALDO_KAS_KURANG shown and nothing paid", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => { await modalKeKas(x, 1_000); await beliTempo(x, "INV-KK-2"); });
    pasang(a, "/utang");
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    await u.click(await screen.findByRole("button", { name: "Isi semua sisa" }));
    await u.selectOptions(screen.getByLabelText("Bayar dari"), "kas");
    await u.click(screen.getByRole("button", { name: /^Bayar Rp/ }));
    expect(await screen.findByText(/Saldo kas kantor tidak cukup/)).toBeTruthy();
    expect((await a.saldoKasKantor(CV)).saldo).toBe(1_000);
  });

  it("the admin where admin_penuh is on is offered Kas kantor too", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => { await beliTempo(x, "INV-KK-3"); });
    await a.masuk("admin@contoh.test", "sandi123");
    penuh(a);
    pasang(a, "/utang");
    await u.click(await screen.findByRole("button", { name: "Buka PT Contoh Laminasi" }));
    const opsi = within(await screen.findByLabelText("Bayar dari")).getAllByRole("option").map((o) => o.textContent);
    expect(opsi).toContain("Kas kantor");
    expect(opsi).not.toContain("Laci kasir (sesi hari ini)");
  });
});

describe("a drawer transfer on Kas harian", () => {
  it("has its own line in the drawer's sum and its own chip in Mutasi laci; a transfer in is never shown as Keluar", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => {
      await modalKeKas(x, 300_000);
      await bukaLaci(x, 500_000);
      await pindah(x, "kas", "laci", 30_000);
      await pindah(x, "laci", "kas", 10_000);
    });
    pasang(a, "/kas");
    expect(await screen.findByTestId("uang-seharusnya-pindah")).toBeTruthy();
    expect(screen.getByTestId("uang-seharusnya-pindah").textContent).toBe("Rp 20.000");
    const kartu = screen.getByRole("region", { name: "Mutasi laci" });
    const chips = within(within(kartu).getByRole("group", { name: "Saring jenis mutasi" })).getAllByRole("button").map((b) => b.textContent);
    expect(chips.some((c) => c?.startsWith("Pindah") && c.includes("2"))).toBe(true);
    expect(within(kartu).getByText("Pindah dari kas kantor")).toBeTruthy();
    expect(within(kartu).getByText("Pindah ke kas kantor")).toBeTruthy();
    await u.click(within(within(kartu).getByRole("group", { name: "Saring jenis mutasi" })).getAllByRole("button").find((b) => b.textContent?.startsWith("Pindah"))!);
    expect(within(kartu).getByText("Pindah dari kas kantor")).toBeTruthy();
    expect(within(kartu).queryByText(/^Modal awal/i)).toBeNull();
  });
});

describe("the expense report's Tempat filter", () => {
  it("Kas kantor shows only the office-cash expenses, labelled Kas kantor; a transfer is never an expense", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => {
      const kat = x.kantor.tambahKategori(CV, "Alat tulis");
      await modalKeKas(x, 300_000);
      await bukaLaci(x, 500_000);
      await aksi(x, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 20_000, catatan: "Parkir", persetujuan_id: null });
      await aksi(x, "catat_biaya", { versi: 1, tempat: "kas", kategori_biaya_id: kat, jumlah: 25_000, penerima: null, nomor_bukti: null, catatan: "Fotokopi" });
      await pindah(x, "laci", "kas", 100_000);
    });
    pasang(a, "/laporan/pengeluaran");
    await u.click(await screen.findByRole("tab", { name: "Semua pengeluaran" }));
    const tempat = await screen.findByLabelText("Tempat");
    expect(within(tempat).getAllByRole("option").map((o) => o.textContent)).toEqual(["Semua", "Laci", "Kas kantor", "Rekening"]);
    fireEvent.change(screen.getByLabelText("Dari"), { target: { value: "2026-12-07" } });
    fireEvent.change(screen.getByLabelText("Sampai"), { target: { value: "2026-12-07" } });
    await u.click(screen.getByRole("button", { name: "Muat" }));
    const semua = await screen.findByRole("table", { name: "Laporan semua pengeluaran" });
    expect(within(semua).getByText("Parkir")).toBeTruthy();
    expect(within(semua).getByText("Fotokopi")).toBeTruthy();
    expect(within(semua).queryByText(/^Pindah/)).toBeNull();
    await u.selectOptions(tempat, "kas");
    await u.click(screen.getByRole("button", { name: "Muat" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Laporan semua pengeluaran" })).queryByText("Parkir")).toBeNull());
    const kas = screen.getByRole("table", { name: "Laporan semua pengeluaran" });
    expect(within(kas).getByText("Fotokopi")).toBeTruthy();
    expect(within(kas).getAllByText("Kas kantor").length).toBeGreaterThan(0);
  });
});
