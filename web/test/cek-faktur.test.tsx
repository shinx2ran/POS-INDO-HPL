// [rev 3.48] (decisions 332-335) "Cek faktur pajak" on the fake adapter: who may open it and act on it (the owner, the admin with and
// without admin_penuh, a cashier, the consultant), every status, the Catatan rules (the screen's hint and the fake's ALASAN_WAJIB as the
// database's), a cancelled-and-replaced faktur, recording an awaited faktur for a purchase and for a freight bill, cancelling one, the
// unknown-outcome behaviour (one key, Kirim ulang, Periksa, leaving and coming back), and the admin home's tiles.
// [rev 3.48] (decision 336) A cancellation names its faktur (the screen, the Pembelian page and the fake's refusals), the tiles over
// "4 bulan terakhir" with a link per tab, the period control, the consultant's menu item, an ok landing while the screen was left, and
// paging without a row twice. Every name and number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { type Adapter, GalatTransport } from "../src/data/adapter.ts";
import { bacaCekFaktur, HALAMAN_CEK, PETUNJUK_CATATAN, rentangBulan, rentangEmpatBulan } from "../src/data/cek-faktur.ts";
import type { BarisCekFaktur } from "../src/data/jenis-laporan.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { muatanPembelian, pratinjauPembelian, type FormBeli } from "../src/data/pembelian.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
const LAMINASI = "0c0f0000-0000-4000-8000-5e0000000001";
const EKSPEDISI = "0c0f0000-0000-4000-8000-5e0000000003";
const NPWP_LAMINASI = "0123456789012340";
const DES = rentangBulan("2026-12")!;

beforeEach(() => {
  localStorage.setItem("pos:perangkat", "PC kasir");
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

type Dunia = { b1: string; b2: string; b3: string; o1: string; f2: string; f3: string };

/** The owner's data of CV: b1 awaits its faktur, b2 has a matching one, b3 one whose PPN is Rp 5.000 too high; o1 is a freight bill (the
 *  ekspedisi made PKP) for b1 that awaits its faktur. */
async function dunia(a: AdapterPalsu): Promise<Dunia> {
  await a.masuk("pemilik@contoh.test", "sandi123");
  a.beli.supplier.find((s) => s.id === EKSPEDISI)!.pkp = true;
  const s = await satuanDari(a, CV, "LEM-0001");
  const beli = async (nomor: string) => {
    const f: FormBeli = { supplierId: LAMINASI, supplierPkp: null, nomorNota: nomor, tanggalNota: "2026-12-05", tanggalTerima: "2026-12-05", caraBayar: "tempo",
      jatuhTempo: "", hargaTermasukPpn: false, faktur: null, kasTunai: [], bayar: null, catatan: "",
      baris: [{ kunci: "1", barangId: s.barangId, satuanJualId: s.satuanJualId, kode: s.kode, nama: s.nama, satuan: s.satuan, isi: s.isi, qty: "10", qtyTeks: "10", harga: 40_000 }] };
    const p = pratinjauPembelian(await a.pengaturanPajak(CV), f, true);
    const j = await a.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanPembelian(f, p.ok ? p.hasil.total : 0, { supplierPkpDiketahui: true }));
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    return (j.data as { pembelian: { id: string } }).pembelian.id;
  };
  const b1 = await beli("INV-CF-1");
  const b2 = await beli("INV-CF-2");
  const b3 = await beli("INV-CF-3");
  const inv = (await a.cekFaktur(CV, DES, 100, 0)).find((r) => r.dokumenId === b2)!;
  const f2 = await fakturkan(a, b2, "0400002612000002", Number(inv.dppInvoice), Number(inv.ppnInvoice));
  const f3 = await fakturkan(a, b3, "0400002612000003", Number(inv.dppInvoice), Number(inv.ppnInvoice) + 5_000);
  const o = await a.aksiSekali("simpan_pembagian_ongkir", CV, kunciBaru(), {
    versi: 1, supplier_id: EKSPEDISI, nomor_tagihan: "TGH-CF-1", tanggal_tagihan: "2026-12-05", jumlah: 111_000, ppn_tertera: 11_000, metode: "nilai",
    pembelian_id: [b1], cara_bayar: "tempo",
  });
  expect(o.ok, JSON.stringify([o.kode, o.rincian])).toBe(true);
  const o1 = (o.data as { pembagian_ongkir: { id: string } }).pembagian_ongkir.id;
  return { b1, b2, b3, o1, f2, f3 };
}
async function fakturkan(a: AdapterPalsu, pembelian: string, nomor: string, dpp: number, ppn: number, npwp = NPWP_LAMINASI): Promise<string> {
  const j = await a.aksiSekali("catat_faktur_masukan", CV, kunciBaru(), {
    versi: 1, pembelian_id: pembelian, jenis: "diterima", nomor_faktur: nomor, tanggal_faktur: "2026-12-05", dpp, ppn, npwp_penjual: npwp, alasan: null,
  });
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return (j.data as { faktur_masukan: { id: string } }).faktur_masukan.id;
}

/** A fake with the owner's data, signed in as `email`; `sebelum` runs before the screen opens. */
async function siap(email: string, sebelum?: (a: AdapterPalsu, d: Dunia) => void | Promise<void>): Promise<{ a: AdapterPalsu; d: Dunia }> {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  const d = await dunia(a);
  await a.masuk(email, "sandi123");
  await sebelum?.(a, d);
  return { a, d };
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
const baris = (nomor: string) => screen.getByTestId(`cek-${nomor}`);
const statusDi = (nomor: string) => within(baris(nomor)).getByTestId("status-cek").textContent;
const nomorTampil = () => screen.queryAllByTestId(/^cek-/).map((x) => x.getAttribute("data-testid")!.slice(4));
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const nonaktif = (e: HTMLElement) => e.matches(":disabled");
const selectToko = () => screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement;
const ke = (u: U, nama: string) => u.click(within(screen.getByRole("navigation")).getByRole("link", { name: nama }));
async function bukaHalaman(a: AdapterPalsu, jalur = "/pajak/cek-faktur", nomor = "INV-CF-1") {
  pasang(a, jalur);
  expect(await screen.findByRole("heading", { name: "Cek faktur pajak" })).toBeTruthy();
  await screen.findByTestId(`cek-${nomor}`);
}
async function bukaBaris(u: U, nomor: string) {
  await u.click(screen.getByRole("button", { name: `Buka ${nomor}` }));
  return screen.getByRole("region", { name: `Dokumen ${nomor}` });
}
const barisFake = async (a: AdapterPalsu, id: string): Promise<BarisCekFaktur> => (await a.cekFaktur(CV, DES, 100, 0)).find((r) => r.dokumenId === id)!;

/** Sends of `aksi` fail in transport (after being applied when `sampai`) until `putus` is off. */
function putusAksi(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const k = { putus: true, sampai: true };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== aksi || !k.putus) return asli(ak, toko, kunci, muatan);
    if (k.sampai) await asli(ak, toko, kunci, muatan);
    throw new GalatTransport("Failed to fetch");
  });
  return k;
}

describe("who may open Cek faktur pajak and act on it", () => {
  it("the owner: the menu item, the page with both tabs, and the buttons on a row with a faktur", async () => {
    const u = userEvent.setup();
    const { a } = await siap("pemilik@contoh.test");
    await bukaHalaman(a);
    expect(tautanMenu()).toContain("Cek faktur pajak");
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.getByRole("tab", { name: /Supplier/ }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("tab", { name: /Ekspedisi/ }).getAttribute("aria-selected")).toBe("false");
    const r = await bukaBaris(u, "INV-CF-2");
    expect(within(r).getByRole("button", { name: "Tandai cocok" })).toBeTruthy();
    expect(within(r).getByRole("button", { name: "Tandai beda" })).toBeTruthy();
    expect(within(r).getByLabelText("Catatan")).toBeTruthy();
  });

  it("the admin where admin_penuh is on: the menu item, the page and the buttons; it checks a faktur", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("admin@contoh.test", penuh);
    await bukaHalaman(a);
    expect(tautanMenu()).toContain("Cek faktur pajak");
    const r = await bukaBaris(u, "INV-CF-2");
    await u.click(within(r).getByRole("button", { name: "Tandai cocok" }));
    expect(await screen.findByText("Faktur ditandai cocok")).toBeTruthy();
    await waitFor(() => expect(statusDi("INV-CF-2")).toBe("Cocok"));
    const x = await barisFake(a, d.b2);
    expect(x).toMatchObject({ status: "cocok", cekOleh: "uid-admin-1", cekOlehNama: "Dewi Admin", cekAdaSelisih: false, cekCatatan: null });
  });

  it("the admin where admin_penuh is off: no menu item, the page refuses and reads nothing; the fake refuses the check", async () => {
    const { a, d } = await siap("admin@contoh.test");
    const mata = vi.spyOn(a, "cekFaktur");
    pasang(a, "/pajak/cek-faktur");
    expect(await screen.findByText("Cek faktur pajak hanya untuk pemilik (admin bila pemilik mengizinkan di pengaturan toko).")).toBeTruthy();
    expect(tautanMenu()).not.toContain("Cek faktur pajak");
    await new Promise((r) => setTimeout(r, 30));
    expect(mata).not.toHaveBeenCalled();
    const j = await a.aksiSekali("cek_faktur_masukan", CV, kunciBaru(), { versi: 1, faktur_masukan_id: d.f2, hasil: "cocok", catatan: null });
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
    await expect(a.cekFaktur(CV, DES, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
  });

  it("a cashier: no menu item, the page refuses, and the fake refuses both the read and the check", async () => {
    const { a, d } = await siap("kasir@contoh.test");
    pasang(a, "/pajak/cek-faktur");
    expect(await screen.findByText("Cek faktur pajak hanya untuk pemilik.")).toBeTruthy();
    expect(tautanMenu()).not.toContain("Cek faktur pajak");
    await expect(a.cekFaktur(CV, DES, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    const j = await a.aksiSekali("cek_faktur_masukan", CV, kunciBaru(), { versi: 1, faktur_masukan_id: d.f2, hasil: "cocok", catatan: null });
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
  });

  it("the consultant reads the list only (spec 8.4): the menu item (decision 336), no buttons, no faktur form; the fake refuses its check", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("konsultan@contoh.test");
    await bukaHalaman(a);
    expect(tautanMenu()).toContain("Cek faktur pajak");
    const r = await bukaBaris(u, "INV-CF-2");
    expect(within(r).queryByRole("button", { name: "Tandai cocok" })).toBeNull();
    expect(within(r).queryByLabelText("Catatan")).toBeNull();
    expect(within(r).queryByRole("button", { name: "Batalkan faktur" })).toBeNull();
    const r1 = await bukaBaris(u, "INV-CF-1");
    expect(within(r1).queryByRole("button", { name: "Catat faktur diterima" })).toBeNull();
    const j = await a.aksiSekali("cek_faktur_masukan", CV, kunciBaru(), { versi: 1, faktur_masukan_id: d.f2, hasil: "cocok", catatan: null });
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    // in a store that keeps its reports to the owner the consultant may not read class pajak at all
    await expect(a.cekFaktur(TOKO2, DES, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
  });
});

describe("the list: tabs, statuses, differences, filters", () => {
  it("shows each purchase with its status, the invoice beside the faktur, and the differences marked", async () => {
    const u = userEvent.setup();
    const { a } = await siap("pemilik@contoh.test");
    await bukaHalaman(a);
    expect(nomorTampil()).toEqual(["INV-CF-1", "INV-CF-2", "INV-CF-3"]);
    expect(statusDi("INV-CF-1")).toBe("Menunggu faktur");
    expect(statusDi("INV-CF-2")).toBe("Belum dicek");
    expect(statusDi("INV-CF-3")).toBe("Belum dicek");
    const t = screen.getByRole("table", { name: "Daftar cek faktur" });
    for (const g of ["Invoice", "Faktur pajak", "Selisih"]) expect(within(t).getByRole("columnheader", { name: g })).toBeTruthy();
    expect(baris("INV-CF-2").querySelectorAll('[data-beda="ya"]')).toHaveLength(0);
    const beda3 = [...baris("INV-CF-3").querySelectorAll('[data-beda="ya"]')].map((x) => x.textContent);
    expect(beda3).toEqual(["+Rp 5.000"]);
    const r = await bukaBaris(u, "INV-CF-3");
    expect(within(r).getByRole("group", { name: "Invoice" })).toBeTruthy();
    expect(within(r).getByRole("group", { name: "Faktur pajak" })).toBeTruthy();
    expect(within(within(r).getByRole("group", { name: "Selisih" })).getByText("PPN +Rp 5.000")).toBeTruthy();
    // a difference asks for a Catatan before anything is pressed
    expect(within(r).getByText(PETUNJUK_CATATAN)).toBeTruthy();
    const r2 = await bukaBaris(u, "INV-CF-2");
    expect(within(r2).getByText("Tidak ada selisih.")).toBeTruthy();
    expect(within(r2).queryByText(PETUNJUK_CATATAN)).toBeNull();
  });

  it("an NPWP that differs and a faktur dated after the invoice are differences too (the fake's _selisih_faktur)", async () => {
    const { a, d } = await siap("pemilik@contoh.test", async (x, w) => {
      // b1 gets a faktur with another NPWP, dated after the invoice
      const inv = await barisFake(x, w.b1);
      const j = await x.aksiSekali("catat_faktur_masukan", CV, kunciBaru(), {
        versi: 1, pembelian_id: w.b1, jenis: "diterima", nomor_faktur: "0400002612000011", tanggal_faktur: "2026-12-06",
        dpp: Number(inv.dppInvoice), ppn: Number(inv.ppnInvoice), npwp_penjual: "0999999999999990", alasan: null,
      });
      expect(j.ok).toBe(true);
    });
    expect(await barisFake(a, d.b1)).toMatchObject({ status: "belum_dicek", npwpBeda: true, fakturSetelahInvoice: true, ppnBeda: false, dppBeda: false, adaSelisih: true });
    // the 15-digit supplier NPWP equals its 16-digit form '0' || npwp15
    a.beli.supplier.find((s) => s.id === LAMINASI)!.npwp = "123456789012340";
    expect(await barisFake(a, d.b2)).toMatchObject({ npwpBeda: false, adaSelisih: false });
    pasang(a, "/pajak/cek-faktur");
    await screen.findByTestId("cek-INV-CF-1");
    const beda1 = [...baris("INV-CF-1").querySelectorAll('[data-beda="ya"]')].map((x) => x.textContent);
    expect(beda1).toEqual(["Beda", "Setelah invoice"]);
  });

  it("the Ekspedisi tab lists the freight bills; the status filter narrows the list", async () => {
    const u = userEvent.setup();
    const { a } = await siap("pemilik@contoh.test");
    await bukaHalaman(a);
    await u.click(screen.getByRole("tab", { name: "Ekspedisi" }));
    await waitFor(() => expect(nomorTampil()).toEqual(["TGH-CF-1"]));
    expect(statusDi("TGH-CF-1")).toBe("Menunggu faktur");
    expect(within(screen.getByRole("table", { name: "Daftar cek faktur" })).getByRole("columnheader", { name: "Ekspedisi" })).toBeTruthy();
    await u.click(screen.getByRole("tab", { name: "Supplier" }));
    await waitFor(() => expect(nomorTampil()).toEqual(["INV-CF-1", "INV-CF-2", "INV-CF-3"]));
    await u.selectOptions(screen.getByLabelText("Status"), "belum_dicek");
    await waitFor(() => expect(nomorTampil()).toEqual(["INV-CF-2", "INV-CF-3"]));
    await u.selectOptions(screen.getByLabelText("Status"), "menunggu_faktur");
    await waitFor(() => expect(nomorTampil()).toEqual(["INV-CF-1"]));
    // another month: nothing posted there
    fireEvent.change(screen.getByLabelText("Bulan"), { target: { value: "2026-11" } });
    expect(await screen.findByText("Tidak ada dokumen pada bulan dan status ini.")).toBeTruthy();
  });
});

describe("Tandai cocok / Tandai beda and the Catatan", () => {
  it("cocok without a difference needs no Catatan; beda does: nothing is sent until it is filled", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test");
    await bukaHalaman(a);
    let r = await bukaBaris(u, "INV-CF-2");
    await u.click(within(r).getByRole("button", { name: "Tandai beda" }));
    expect(within(r).getByText(PETUNJUK_CATATAN)).toBeTruthy();
    expect(log(a, "cek_faktur_masukan")).toHaveLength(0);
    await u.type(within(r).getByLabelText("Catatan"), "Nomor faktur di invoice lain");
    expect(within(r).queryByText(PETUNJUK_CATATAN)).toBeNull();
    await u.click(within(r).getByRole("button", { name: "Tandai beda" }));
    expect(await screen.findByText("Faktur ditandai beda")).toBeTruthy();
    expect(log(a, "cek_faktur_masukan")[0]!.muatan).toEqual({ versi: 1, faktur_masukan_id: d.f2, hasil: "beda", catatan: "Nomor faktur di invoice lain" });
    await waitFor(() => expect(statusDi("INV-CF-2")).toBe("Beda"));
    r = screen.getByRole("region", { name: "Dokumen INV-CF-2" });
    expect(within(r).getByTestId("status-rincian").textContent).toMatch(/Beda · dicek Pemilik Contoh, .* · Catatan: Nomor faktur di invoice lain/);
    // a newer check counts: cocok without a Catatan
    await u.click(within(r).getByRole("button", { name: "Tandai cocok" }));
    expect(await screen.findByText("Faktur ditandai cocok")).toBeTruthy();
    await waitFor(() => expect(statusDi("INV-CF-2")).toBe("Cocok"));
    expect(log(a, "cek_faktur_masukan")[1]!.muatan).toEqual({ versi: 1, faktur_masukan_id: d.f2, hasil: "cocok", catatan: null });
  });

  it("cocok on a row with a difference needs a Catatan; the fake (as the database) refuses it without one", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test");
    await bukaHalaman(a);
    const r = await bukaBaris(u, "INV-CF-3");
    await u.click(within(r).getByRole("button", { name: "Tandai cocok" }));
    expect(log(a, "cek_faktur_masukan")).toHaveLength(0);
    expect(within(r).getByText(PETUNJUK_CATATAN)).toBeTruthy();
    await u.type(within(r).getByLabelText("Catatan"), "Selisih PPN sudah ditanyakan, supplier benar");
    await u.click(within(r).getByRole("button", { name: "Tandai cocok" }));
    expect(await screen.findByText("Faktur ditandai cocok")).toBeTruthy();
    expect((await barisFake(a, d.b3))).toMatchObject({ status: "cocok", cekAdaSelisih: true });
    // the fake's own rule, without the screen
    for (const hasil of ["cocok", "beda"]) {
      const j = await a.aksiSekali("cek_faktur_masukan", CV, kunciBaru(), { versi: 1, faktur_masukan_id: d.f3, hasil, catatan: "  " });
      expect(j).toMatchObject({ ok: false, kode: "ALASAN_WAJIB", rincian: { kolom: "catatan", ada_selisih: true } });
    }
    const j = await a.aksiSekali("cek_faktur_masukan", CV, kunciBaru(), { versi: 1, faktur_masukan_id: d.f2, hasil: "beda", catatan: null });
    expect(j).toMatchObject({ ok: false, kode: "ALASAN_WAJIB", rincian: { kolom: "catatan", ada_selisih: false } });
    for (const [m, kolom] of [[{ hasil: "salah" }, "hasil"], [{ faktur_masukan_id: "x" }, "faktur_masukan_id"], [{ catatan: "x".repeat(201) }, "catatan"]] as const) {
      const k = await a.aksiSekali("cek_faktur_masukan", CV, kunciBaru(), { versi: 1, faktur_masukan_id: d.f2, hasil: "cocok", catatan: null, ...m });
      expect(k, kolom).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
    }
  });

  it("a difference the screen did not see yet: the database's ALASAN_WAJIB shows the hint and the refusal", async () => {
    const u = userEvent.setup();
    const { a } = await siap("pemilik@contoh.test");
    await bukaHalaman(a);
    const r = await bukaBaris(u, "INV-CF-2");
    expect(within(r).queryByText(PETUNJUK_CATATAN)).toBeNull();
    // meanwhile the supplier's NPWP was changed: the database now sees npwp_beda
    a.beli.supplier.find((s) => s.id === LAMINASI)!.npwp = "0888888888888880";
    await u.click(within(r).getByRole("button", { name: "Tandai cocok" }));
    const t = await screen.findByRole("alert");
    expect(within(t).getByText("ALASAN_WAJIB")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Dokumen INV-CF-2" })).getByText(PETUNJUK_CATATAN)).toBeTruthy();
  });
});

describe("recording, cancelling and replacing a faktur from this screen", () => {
  it("a purchase awaiting its faktur: Catat faktur diterima sends catat_faktur_masukan with pembelian_id; the row becomes Belum dicek", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("admin@contoh.test", penuh);
    await bukaHalaman(a);
    const r = await bukaBaris(u, "INV-CF-1");
    expect(within(r).queryByRole("button", { name: "Tandai cocok" })).toBeNull();
    await u.click(within(r).getByRole("button", { name: "Catat faktur diterima" }));
    await u.type(within(r).getByLabelText("Nomor faktur"), "0400002612000021");
    fireEvent.change(within(r).getByLabelText("Tanggal faktur"), { target: { value: "2026-12-05" } });
    const inv = await barisFake(a, d.b1);
    await u.type(within(r).getByLabelText("DPP faktur"), String(inv.dppInvoice));
    await u.type(within(r).getByLabelText("NPWP penjual"), NPWP_LAMINASI);
    await u.click(within(r).getByRole("button", { name: "Simpan faktur" }));
    expect(await screen.findByText("Faktur masukan dicatat")).toBeTruthy();
    expect(log(a, "catat_faktur_masukan").at(-1)!.muatan).toEqual({
      versi: 1, pembelian_id: d.b1, jenis: "diterima", nomor_faktur: "0400002612000021", tanggal_faktur: "2026-12-05", dpp: Number(inv.dppInvoice),
      ppn: Number(inv.ppnInvoice), npwp_penjual: NPWP_LAMINASI, alasan: null,
    });
    await waitFor(() => expect(statusDi("INV-CF-1")).toBe("Belum dicek"));
    expect(await barisFake(a, d.b1)).toMatchObject({ npwpPenjual: NPWP_LAMINASI, adaSelisih: false });
  });

  it("a freight bill awaiting its faktur: recorded with pembagian_ongkir_id on the Ekspedisi tab, then checked", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test");
    await bukaHalaman(a, "/pajak/cek-faktur?jenis=ongkir", "TGH-CF-1");
    await waitFor(() => expect(nomorTampil()).toEqual(["TGH-CF-1"]));
    const r = await bukaBaris(u, "TGH-CF-1");
    await u.click(within(r).getByRole("button", { name: "Catat faktur diterima" }));
    await u.type(within(r).getByLabelText("Nomor faktur"), "0400002612000031");
    fireEvent.change(within(r).getByLabelText("Tanggal faktur"), { target: { value: "2026-12-05" } });
    await u.type(within(r).getByLabelText("DPP faktur"), "100000");
    await u.click(within(r).getByRole("button", { name: "Simpan faktur" }));
    expect(await screen.findByText("Faktur masukan dicatat")).toBeTruthy();
    expect(log(a, "catat_faktur_masukan").at(-1)!.muatan).toEqual({
      versi: 1, pembagian_ongkir_id: d.o1, jenis: "diterima", nomor_faktur: "0400002612000031", tanggal_faktur: "2026-12-05", dpp: 100_000, ppn: 11_000, alasan: null,
    });
    await waitFor(() => expect(statusDi("TGH-CF-1")).toBe("Belum dicek"));
    const o = (await a.cekFaktur(CV, { ...DES, jenis: "ongkir" }, 10, 0))[0]!;
    expect(o).toMatchObject({ dppInvoice: null, selisihDpp: null, dppBeda: null, selisihPpn: 0n, adaSelisih: false });
    await u.click(within(screen.getByRole("region", { name: "Dokumen TGH-CF-1" })).getByRole("button", { name: "Tandai cocok" }));
    await waitFor(() => expect(statusDi("TGH-CF-1")).toBe("Cocok"));
  });

  it("cancelling a checked faktur sends it back to Menunggu faktur; the replacement is Belum dicek (the old check does not count)", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test", async (x, w) => {
      expect((await x.aksiSekali("cek_faktur_masukan", CV, kunciBaru(), { versi: 1, faktur_masukan_id: w.f2, hasil: "cocok", catatan: null })).ok).toBe(true);
    });
    await bukaHalaman(a);
    expect(statusDi("INV-CF-2")).toBe("Cocok");
    const r = await bukaBaris(u, "INV-CF-2");
    await u.type(within(r).getByLabelText("Alasan batal faktur"), "Faktur diganti supplier");
    await u.click(within(r).getByRole("button", { name: "Batalkan faktur" }));
    expect(await screen.findByText("Faktur masukan dibatalkan")).toBeTruthy();
    expect(log(a, "catat_faktur_masukan").at(-1)!.muatan).toEqual({ versi: 1, pembelian_id: d.b2, jenis: "dibatalkan", faktur_masukan_id: d.f2, alasan: "Faktur diganti supplier" });
    await waitFor(() => expect(statusDi("INV-CF-2")).toBe("Menunggu faktur"));
    const inv = await barisFake(a, d.b2);
    const baru = await fakturkan(a, d.b2, "0400002612000099", Number(inv.dppInvoice), Number(inv.ppnInvoice));
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(statusDi("INV-CF-2")).toBe("Belum dicek"));
    expect(await barisFake(a, d.b2)).toMatchObject({ fakturMasukanId: baru, nomorFaktur: "0400002612000099", cekId: null });
    // the cancelled row cannot be checked any more
    const j = await a.aksiSekali("cek_faktur_masukan", CV, kunciBaru(), { versi: 1, faktur_masukan_id: d.f2, hasil: "cocok", catatan: null });
    expect(j).toMatchObject({ ok: false, kode: "FAKTUR_SUDAH_DIGANTI", rincian: { faktur_masukan_id: d.f2, faktur_berlaku_id: baru } });
    expect(PESAN_KODE.FAKTUR_SUDAH_DIGANTI).toBeTruthy();
  });

  it("a faktur replaced while the row is open: FAKTUR_SUDAH_DIGANTI is shown and the list is read again", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test");
    await bukaHalaman(a);
    const r = await bukaBaris(u, "INV-CF-2");
    expect(within(r).getByText("0400002612000002")).toBeTruthy();
    expect((await a.aksiSekali("catat_faktur_masukan", CV, kunciBaru(), { versi: 1, pembelian_id: d.b2, jenis: "dibatalkan", alasan: "ganti" })).ok).toBe(true);
    const inv = await barisFake(a, d.b2);
    await fakturkan(a, d.b2, "0400002612000077", Number(inv.dppInvoice), Number(inv.ppnInvoice));
    const baca = vi.spyOn(a, "cekFaktur");
    await u.click(within(r).getByRole("button", { name: "Tandai cocok" }));
    const t = await screen.findByRole("alert");
    expect(within(t).getByText(PESAN_KODE.FAKTUR_SUDAH_DIGANTI!)).toBeTruthy();
    await waitFor(() => expect(baca).toHaveBeenCalled());
    expect(await within(baris("INV-CF-2")).findByText("0400002612000077")).toBeTruthy();
    expect(statusDi("INV-CF-2")).toBe("Belum dicek");
  });

  it("the fake keeps the database's other refusals: another store's faktur row, a reversed purchase", async () => {
    const { a, d } = await siap("pemilik@contoh.test");
    const lain = await a.aksiSekali("cek_faktur_masukan", TOKO2, kunciBaru(), { versi: 1, faktur_masukan_id: d.f2, hasil: "cocok", catatan: null });
    expect(lain).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN", rincian: { kolom: "faktur_masukan_id" } });
    const m = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "batalkan_pembelian", rujukan_id: d.b2, alasan: "retur", rincian: {} });
    const pid = (m.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    expect((await a.aksiSekali("batalkan_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: d.b2, alasan: "retur", persetujuan_id: pid })).ok).toBe(true);
    const j = await a.aksiSekali("cek_faktur_masukan", CV, kunciBaru(), { versi: 1, faktur_masukan_id: d.f2, hasil: "cocok", catatan: null });
    expect(j).toMatchObject({ ok: false, kode: "PEMBELIAN_SUDAH_DIBALIK" });
    expect((await a.cekFaktur(CV, DES, 100, 0)).map((r) => r.nomor)).not.toContain("INV-CF-2");
  });
});

// [rev 3.56] "Catat faktur diterima" on this screen started its DPP box at 0, so a faktur saved without the box being touched was recorded
// with a DPP of Rp 0 (the purchase screens already refuse the empty box). Here too an empty box now sends nothing, and a typed 0 is sent.
describe("[rev 3.56] Catat faktur diterima on this screen: the DPP has to be typed", () => {
  /** INV-CF-1 opened, Catat faktur diterima pressed, the number and the date filled in: only the DPP is left. */
  async function sampaiDpp(u: U) {
    const { a, d } = await siap("admin@contoh.test", penuh);
    await bukaHalaman(a);
    const r = await bukaBaris(u, "INV-CF-1");
    await u.click(within(r).getByRole("button", { name: "Catat faktur diterima" }));
    await u.type(within(r).getByLabelText("Nomor faktur"), "0400002612000051");
    fireEvent.change(within(r).getByLabelText("Tanggal faktur"), { target: { value: "2026-12-05" } });
    const dpp = () => within(r).getByLabelText("DPP faktur") as HTMLInputElement;
    const simpan = () => u.click(within(r).getByRole("button", { name: "Simpan faktur" }));
    const awal = log(a, "catat_faktur_masukan").length;
    /** the DPP of every faktur sent from here on */
    const dikirim = () => log(a, "catat_faktur_masukan").slice(awal).map((x) => x.muatan.dpp);
    return { a, d, dpp, simpan, dikirim };
  }

  it("the DPP never touched: nothing is sent, 'Isi DPP faktur.' is said and the box gets the focus; once typed, the faktur is saved with it", async () => {
    const u = userEvent.setup();
    const { a, d, dpp, simpan, dikirim } = await sampaiDpp(u);
    expect(dpp().value).toBe("");
    await simpan();
    await screen.findByText(/^(Isi DPP faktur\.|Faktur masukan dicatat)$/);
    expect(dikirim()).toEqual([]);
    expect(screen.getByText("Isi DPP faktur.")).toBeTruthy();
    expect(document.activeElement).toBe(dpp());
    const inv = await barisFake(a, d.b1);
    await u.type(dpp(), String(inv.dppInvoice));
    await simpan();
    expect(await screen.findByText("Faktur masukan dicatat")).toBeTruthy();
    expect(screen.queryByText("Isi DPP faktur.")).toBeNull();
    expect(dikirim()).toEqual([Number(inv.dppInvoice)]);
    await waitFor(() => expect(statusDi("INV-CF-1")).toBe("Belum dicek"));
  });

  it("a typed 0 stays visible and is sent as 0, for the database to judge", async () => {
    const u = userEvent.setup();
    const { dpp, simpan, dikirim } = await sampaiDpp(u);
    await u.type(dpp(), "0");
    await u.tab();
    expect(dpp().value).toBe("0");
    await simpan();
    await waitFor(() => expect(dikirim()).toEqual([0]));
    expect(screen.queryByText("Isi DPP faktur.")).toBeNull();
  });

  it("the box emptied again after an amount was typed: nothing is sent either", async () => {
    const u = userEvent.setup();
    const { dpp, simpan, dikirim } = await sampaiDpp(u);
    await u.type(dpp(), "400000");
    await u.clear(dpp());
    await simpan();
    await screen.findByText(/^(Isi DPP faktur\.|Faktur masukan dicatat)$/);
    expect(dikirim()).toEqual([]);
    expect(screen.getByText("Isi DPP faktur.")).toBeTruthy();
  });

  it("an unreadable DPP keeps its own message and stays in the box; nothing is sent", async () => {
    const u = userEvent.setup();
    const { dpp, simpan, dikirim } = await sampaiDpp(u);
    await u.click(dpp());
    await u.paste("400rb");
    await u.tab();
    await simpan();
    await screen.findByText(/MUATAN_TIDAK_VALID/);
    expect(screen.queryByText("Isi DPP faktur.")).toBeNull();
    expect([dpp().value, dpp().getAttribute("aria-invalid"), dikirim()]).toEqual(["400rb", "true", []]);
    expect(document.activeElement).toBe(dpp());
  });

  it("the message goes when the row is closed, and a form opened again starts with an empty DPP", async () => {
    const u = userEvent.setup();
    const { simpan, dikirim } = await sampaiDpp(u);
    await simpan();
    expect(await screen.findByText("Isi DPP faktur.")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Buka INV-CF-1" }));           // closes the row
    expect(screen.queryByText("Isi DPP faktur.")).toBeNull();
    const r = await bukaBaris(u, "INV-CF-1");
    await u.click(within(r).getByRole("button", { name: "Catat faktur diterima" }));
    expect((within(r).getByLabelText("DPP faktur") as HTMLInputElement).value).toBe("");
    expect((within(r).getByLabelText("Nomor faktur") as HTMLInputElement).value).toBe("");
    expect(dikirim()).toEqual([]);
  });
});

describe("one key per check (cek_faktur_masukan): unknown outcome", () => {
  async function cekBeku(sampai: boolean) {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test");
    await bukaHalaman(a);
    const k = putusAksi(a, "cek_faktur_masukan");
    k.sampai = sampai;
    const r = await bukaBaris(u, "INV-CF-2");
    await u.click(within(r).getByRole("button", { name: "Tandai cocok" }));
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    return { u, a, d, k };
  }
  const jumlahCek = async (a: AdapterPalsu) => a.beli.cek.length;

  it("lost answers freeze the screen and the store select; Kirim ulang sends the same key and payload and records it once", async () => {
    const { u, a, k } = await cekBeku(true);
    const kirim = log(a, "cek_faktur_masukan");
    expect(kirim).toHaveLength(4);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(nonaktif(selectToko())).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Tandai beda" }))).toBe(true);
    expect(nonaktif(screen.getByRole("tab", { name: "Ekspedisi" }))).toBe(true);
    expect(await jumlahCek(a)).toBe(1);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Faktur ditandai cocok")).toBeTruthy();
    const semua = log(a, "cek_faktur_masukan");
    expect(semua).toHaveLength(5);
    expect(new Set(semua.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(semua.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(await jumlahCek(a)).toBe(1);
    await waitFor(() => expect(nonaktif(selectToko())).toBe(false));
    await waitFor(() => expect(statusDi("INV-CF-2")).toBe("Cocok"));
  });

  it("Periksa on a check that never arrived says so and stays frozen; Kirim ulang then records it once under the same key", async () => {
    const { u, a, k } = await cekBeku(false);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Belum tercatat di server/)).toBeTruthy();
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(await jumlahCek(a)).toBe(0);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Faktur ditandai cocok")).toBeTruthy();
    expect(new Set(log(a, "cek_faktur_masukan").map((x) => x.kunci)).size).toBe(1);
    expect(await jumlahCek(a)).toBe(1);
  });

  it("Periksa finds the stored answer of a check that arrived and applies it without a new send", async () => {
    const { u, a } = await cekBeku(true);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("Faktur ditandai cocok")).toBeTruthy();
    expect(log(a, "cek_faktur_masukan")).toHaveLength(4);
    await waitFor(() => expect(nonaktif(selectToko())).toBe(false));
  });

  it("leaving the screen and coming back: still frozen with the same key and its row open; Kirim ulang records it once", async () => {
    const { u, a, k } = await cekBeku(false);
    // nothing reached the fake (its log is empty): the key is the one the screen sent
    const kunci = vi.mocked(a.aksiSekali).mock.calls.find((c) => c[0] === "cek_faktur_masukan")![2];
    await ke(u, "Pembelian");
    await screen.findByRole("heading", { name: /Pembelian/ });
    await ke(u, "Cek faktur pajak");
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Dokumen INV-CF-2" })).toBeTruthy();
    expect(nonaktif(selectToko())).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Faktur ditandai cocok")).toBeTruthy();
    expect(log(a, "cek_faktur_masukan").every((x) => x.kunci === kunci)).toBe(true);
    expect(await jumlahCek(a)).toBe(1);
  });
});

describe("the admin home's faktur tiles (decision 336: 4 bulan terakhir, per tab)", () => {
  /** b3 (Belum dicek) posted in October, inside the window; b2 (Belum dicek) in August, before it; b1 and the freight bill o1 wait in December. */
  const geser = (a: AdapterPalsu, d: Dunia) => {
    a.beli.pembelian.find((b) => b.id === d.b3)!.tanggal = "2026-10-15";
    a.beli.pembelian.find((b) => b.id === d.b2)!.tanggal = "2026-08-20";
  };
  const ubin = (judul: string) => screen.getByRole("listitem", { name: judul });

  it("count this month and the 3 before (both tabs), show the total and a link per tab only when it has rows", async () => {
    const { a } = await siap("admin@contoh.test", async (x, d) => { await penuh(x); geser(x, d); });
    pasang(a, "/admin");
    await screen.findByRole("list", { name: "Faktur pajak 4 bulan terakhir" });
    await waitFor(() => expect(screen.getByTestId("ubin-belum_dicek").textContent).toBe("1"));
    await waitFor(() => expect(screen.getByTestId("ubin-menunggu_faktur").textContent).toBe("2"));
    const belum = ubin("Faktur belum dicek");
    expect(within(belum).getByRole("link", { name: "Supplier: 1" }).getAttribute("href")).toBe("/pajak/cek-faktur?status=belum_dicek&periode=4bulan");
    // no link for a tab without rows: plain text
    expect(within(belum).queryByRole("link", { name: /Ekspedisi/ })).toBeNull();
    expect(within(belum).getByText("Ekspedisi: 0")).toBeTruthy();
    const tunggu = ubin("Menunggu faktur");
    expect(within(tunggu).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
      ["Supplier: 1", "/pajak/cek-faktur?status=menunggu_faktur&periode=4bulan"],
      ["Ekspedisi: 1", "/pajak/cek-faktur?jenis=ongkir&status=menunggu_faktur&periode=4bulan"],
    ]);
  });

  for (const [judul, tab, status, nomor] of [
    ["Faktur belum dicek", "Supplier", "belum_dicek", "INV-CF-3"],
    ["Menunggu faktur", "Supplier", "menunggu_faktur", "INV-CF-1"],
    ["Menunggu faktur", "Ekspedisi", "menunggu_faktur", "TGH-CF-1"],
  ] as const) {
    it(`${judul} → ${tab}: the screen on that tab, that status and 4 bulan terakhir, listing ${nomor}`, async () => {
      const u = userEvent.setup();
      const { a } = await siap("admin@contoh.test", async (x, d) => { await penuh(x); geser(x, d); });
      pasang(a, "/admin");
      await screen.findByRole("list", { name: "Faktur pajak 4 bulan terakhir" });
      const t = await within(ubin(judul)).findByRole("link", { name: `${tab}: 1` });
      await u.click(t);
      expect(await screen.findByRole("heading", { name: "Cek faktur pajak" })).toBeTruthy();
      expect(screen.getByRole("tab", { name: tab }).getAttribute("aria-selected")).toBe("true");
      expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe(status);
      expect(screen.getByRole("button", { name: "4 bulan terakhir" }).getAttribute("aria-pressed")).toBe("true");
      await waitFor(() => expect(nomorTampil()).toEqual([nomor]));
    });
  }

  it("no tiles where admin_penuh is off", async () => {
    const { a } = await siap("admin@contoh.test");
    const mata = vi.spyOn(a, "cekFaktur");
    pasang(a, "/admin");
    expect(await screen.findByRole("heading", { name: "Beranda admin" })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Faktur pajak 4 bulan terakhir" })).toBeNull();
    await new Promise((r) => setTimeout(r, 30));
    expect(mata).not.toHaveBeenCalled();
  });
});

describe("the period control: a month or 4 bulan terakhir (decision 336)", () => {
  it("4 bulan terakhir lists this month and the 3 before, not older; choosing a month leaves it", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test", (x, w) => {
      x.beli.pembelian.find((b) => b.id === w.b3)!.tanggal = "2026-09-01";
      x.beli.pembelian.find((b) => b.id === w.b2)!.tanggal = "2026-08-31";
    });
    expect(d.b2).toBeTruthy();
    await bukaHalaman(a);
    expect(nomorTampil()).toEqual(["INV-CF-1"]);
    const tombol = screen.getByRole("button", { name: "4 bulan terakhir" });
    expect(tombol.getAttribute("aria-pressed")).toBe("false");
    await u.click(tombol);
    await waitFor(() => expect(nomorTampil()).toEqual(["INV-CF-3", "INV-CF-1"]));
    expect(screen.getByRole("button", { name: "4 bulan terakhir" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText("Bulan"), { target: { value: "2026-08" } });
    await waitFor(() => expect(nomorTampil()).toEqual(["INV-CF-2"]));
    expect(screen.getByRole("button", { name: "4 bulan terakhir" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("rentangEmpatBulan: this month and the 3 before, across a year end", () => {
    expect(rentangEmpatBulan("2026-12")).toEqual({ dari: "2026-09-01", sampai: "2026-12-31" });
    expect(rentangEmpatBulan("2027-02")).toEqual({ dari: "2026-11-01", sampai: "2027-02-28" });
    expect(rentangEmpatBulan("2027-03")).toEqual({ dari: "2026-12-01", sampai: "2027-03-31" });
    expect(rentangEmpatBulan("2027-13")).toBeNull();
  });
});

describe("a cancellation names its faktur (decision 336)", () => {
  /** Meanwhile f2 is cancelled (an older app: no faktur_masukan_id) and B is recorded for b2. */
  async function gantiDiamDiam(a: AdapterPalsu, d: Dunia): Promise<string> {
    expect((await a.aksiSekali("catat_faktur_masukan", CV, kunciBaru(), { versi: 1, pembelian_id: d.b2, jenis: "dibatalkan", alasan: "ganti" })).ok).toBe(true);
    const inv = await barisFake(a, d.b2);
    return fakturkan(a, d.b2, "0400002612000088", Number(inv.dppInvoice), Number(inv.ppnInvoice));
  }

  it("Cek faktur pajak: the row shows faktur A, meanwhile A is cancelled and B recorded; Batalkan faktur is refused and B still stands", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test");
    await bukaHalaman(a);
    const r = await bukaBaris(u, "INV-CF-2");
    expect(within(r).getByText("0400002612000002")).toBeTruthy();
    const b = await gantiDiamDiam(a, d);
    await u.type(within(r).getByLabelText("Alasan batal faktur"), "Salah ketik");
    await u.click(within(r).getByRole("button", { name: "Batalkan faktur" }));
    const t = await screen.findByRole("alert");
    expect(within(t).getByText(PESAN_KODE.FAKTUR_SUDAH_DIGANTI!)).toBeTruthy();
    expect(log(a, "catat_faktur_masukan").at(-1)!.muatan).toEqual({ versi: 1, pembelian_id: d.b2, jenis: "dibatalkan", faktur_masukan_id: d.f2, alasan: "Salah ketik" });
    expect(await barisFake(a, d.b2)).toMatchObject({ fakturMasukanId: b, nomorFaktur: "0400002612000088" });
    // the list is read again: the row shows B
    expect(await within(baris("INV-CF-2")).findByText("0400002612000088")).toBeTruthy();
    expect(screen.queryByText("Faktur masukan dibatalkan")).toBeNull();
  });

  it("the Pembelian page: the same race is refused, B still stands, and the page is read again", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test");
    pasang(a, `/pembelian/${d.b2}`);
    const s = await screen.findByRole("region", { name: "Faktur masukan" });
    expect(await within(s).findByText(/Diterima 0400002612000002/)).toBeTruthy();
    const b = await gantiDiamDiam(a, d);
    await u.type(within(s).getByLabelText("Alasan batal faktur"), "Salah ketik");
    await u.click(within(s).getByRole("button", { name: "Batalkan faktur" }));
    const t = await screen.findByRole("alert");
    expect(within(t).getByText(PESAN_KODE.FAKTUR_SUDAH_DIGANTI!)).toBeTruthy();
    expect(log(a, "catat_faktur_masukan").at(-1)!.muatan).toEqual({ versi: 1, pembelian_id: d.b2, jenis: "dibatalkan", faktur_masukan_id: d.f2, alasan: "Salah ketik" });
    expect(await barisFake(a, d.b2)).toMatchObject({ fakturMasukanId: b });
    expect(await within(screen.getByRole("region", { name: "Faktur masukan" })).findByText(/Diterima 0400002612000088/)).toBeTruthy();
    // the faktur shown now is B: its cancellation names B and goes through
    await u.click(within(screen.getByRole("region", { name: "Faktur masukan" })).getByRole("button", { name: "Batalkan faktur" }));
    expect(await screen.findByText("Faktur masukan dibatalkan")).toBeTruthy();
    expect(log(a, "catat_faktur_masukan").at(-1)!.muatan).toMatchObject({ faktur_masukan_id: b });
    expect(await barisFake(a, d.b2)).toMatchObject({ status: "menunggu_faktur" });
  });

  it("the fake refuses as the database: another document's, an unknown, a malformed id; the right one cancels; ignored on diterima", async () => {
    const { a, d } = await siap("pemilik@contoh.test");
    const batal = (id: unknown, dok: Record<string, unknown> = { pembelian_id: d.b2 }) =>
      a.aksiSekali("catat_faktur_masukan", CV, kunciBaru(), { versi: 1, ...dok, jenis: "dibatalkan", faktur_masukan_id: id, alasan: "x" });
    expect(await batal(d.f3)).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN", rincian: { kolom: "faktur_masukan_id", faktur_masukan_id: d.f3 } });
    const asing = "0c0f0000-0000-4000-8000-0000000000ff";
    expect(await batal(asing)).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN", rincian: { kolom: "faktur_masukan_id" } });
    expect(await batal("F-1")).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "faktur_masukan_id" } });
    expect(await batal(d.f2, { pembagian_ongkir_id: d.o1 })).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN", rincian: { kolom: "faktur_masukan_id" } });
    expect(await barisFake(a, d.b2)).toMatchObject({ fakturMasukanId: d.f2 });
    expect((await batal(d.f2)).ok).toBe(true);
    expect(await barisFake(a, d.b2)).toMatchObject({ status: "menunggu_faktur" });
    // a cancelled faktur named again: FAKTUR_SUDAH_DIGANTI, nothing standing
    expect(await batal(d.f2)).toMatchObject({ ok: false, kode: "FAKTUR_SUDAH_DIGANTI", rincian: { faktur_masukan_id: d.f2, faktur_berlaku_id: null } });
    // on 'diterima' the key is ignored
    const inv = await barisFake(a, d.b2);
    const j = await a.aksiSekali("catat_faktur_masukan", CV, kunciBaru(), {
      versi: 1, pembelian_id: d.b2, jenis: "diterima", nomor_faktur: "0400002612000066", tanggal_faktur: "2026-12-05", dpp: Number(inv.dppInvoice),
      ppn: Number(inv.ppnInvoice), npwp_penjual: NPWP_LAMINASI, alasan: null, faktur_masukan_id: asing,
    });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  });
});

describe("an ok that lands while the screen is left (decision 336)", () => {
  /** The first send of `aksi` is applied, then its answer waits until `lepas()`. */
  function tahanAksi(a: AdapterPalsu, aksi: string) {
    const asli = a.aksiSekali.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    let pertama = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      const j = await asli(ak, toko, kunci, muatan);
      if (ak === aksi && pertama) { pertama = false; await tahan; }
      return j;
    });
    return lepas;
  }
  const simpananNiat = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"));

  it("a freight bill's faktur recorded, the screen left, then opened again: the Ekspedisi tab with the row open and the result shown", async () => {
    const u = userEvent.setup();
    const { a, d } = await siap("pemilik@contoh.test");
    await bukaHalaman(a, "/pajak/cek-faktur?jenis=ongkir", "TGH-CF-1");
    const r = await bukaBaris(u, "TGH-CF-1");
    await u.click(within(r).getByRole("button", { name: "Catat faktur diterima" }));
    await u.type(within(r).getByLabelText("Nomor faktur"), "0400002612000041");
    fireEvent.change(within(r).getByLabelText("Tanggal faktur"), { target: { value: "2026-12-05" } });
    await u.type(within(r).getByLabelText("DPP faktur"), "100000");
    const awal = log(a, "catat_faktur_masukan").length;
    const lepas = tahanAksi(a, "catat_faktur_masukan");
    await u.click(within(r).getByRole("button", { name: "Simpan faktur" }));
    await waitFor(() => expect(log(a, "catat_faktur_masukan")).toHaveLength(awal + 1));
    await ke(u, "Pembelian");
    await screen.findByRole("heading", { name: /Pembelian/ });
    lepas();
    await waitFor(() => expect(simpananNiat().map((x) => JSON.parse(sessionStorage.getItem(x)!)).filter((x) => x.selesai === true)).toHaveLength(1));
    await ke(u, "Cek faktur pajak");
    expect(await screen.findByText("Faktur masukan dicatat")).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("tab", { name: "Ekspedisi" }).getAttribute("aria-selected")).toBe("true"));
    const rr = await screen.findByRole("region", { name: "Dokumen TGH-CF-1" });
    await waitFor(() => expect(within(rr).getByTestId("status-rincian").textContent).toMatch(/Belum dicek/));
    expect(log(a, "catat_faktur_masukan")).toHaveLength(awal + 1);
    expect((await a.cekFaktur(CV, { ...DES, jenis: "ongkir" }, 10, 0)).find((x) => x.dokumenId === d.o1)).toMatchObject({ nomorFaktur: "0400002612000041" });
  });
});

describe("paging: a row already seen is not shown twice", () => {
  it("bacaCekFaktur drops a row a later page repeats (the list shifted) and reads on from the rows received", async () => {
    const r = (i: number) => ({ jenis: i % 2 ? "ongkir" : "pembelian", dokumenId: `d-${i}` }) as BarisCekFaktur;
    const hal1 = Array.from({ length: HALAMAN_CEK }, (_, i) => r(i));
    // a row was inserted before the second read: the last row of page 1 comes again at the top of page 2
    const hal2 = [r(HALAMAN_CEK - 1), r(HALAMAN_CEK)];
    const cekFaktur = vi.fn(async (_t: string, _f: unknown, _n: number, lewati: number) => (lewati === 0 ? hal1 : hal2));
    const h = await bacaCekFaktur({ cekFaktur } as unknown as Adapter, CV, DES);
    expect(h.terpotong).toBe(false);
    expect(cekFaktur.mock.calls.map((c) => c[3])).toEqual([0, HALAMAN_CEK]);
    const kunci = h.baris.map((x) => `${x.jenis}:${x.dokumenId}`);
    expect(new Set(kunci).size).toBe(kunci.length);
    expect(kunci).toHaveLength(HALAMAN_CEK + 1);
  });
});
