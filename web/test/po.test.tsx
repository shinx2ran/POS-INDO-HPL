// [rev 3.50] (decisions 352-358) "Pesanan pembelian (PO)" on the fake adapter: who may open it (the owner, the admin with and without
// admin_penuh, the senior read-only with pembelian_oleh_senior and refused without, a cashier, the consultant), "PO baru" by the owner
// (approved at once) and by the admin (waiting), the list with its status and month filters and pages, the detail (Dipesan, Diterima,
// Sisa after a receipt through simpan_pembelian with po_id), "Batalkan PO" and "Tutup PO" with Alasan, the A4 print text with the
// letterhead and the total in words, the unknown-outcome resend; and the fake's rules (numbering, decisions, ending, the realisation's
// "matches" rule). Every name and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { id } from "../src/data/palsu-dasar.ts";
import { muatanPo } from "../src/data/po.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, satuanDari, TOKO2 } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const LAMINASI = id(1, "5e");      // PKP, prices excl. PPN
const BANGUNAN = id(2, "5e");      // not PKP
const BARU = id(4, "5e");          // PKP unknown

beforeEach(() => {
  localStorage.setItem("pos:perangkat", "PC kasir");
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG, shouldAdvanceTime: true });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; sessionStorage.clear(); });

const jam = { t: SEKARANG };
async function siap(email: string, sebelum?: (a: AdapterPalsu) => void | Promise<void>): Promise<AdapterPalsu> {
  jam.t = SEKARANG;
  const a = new AdapterPalsu({ sekarang: () => jam.t });
  await a.masuk("pemilik@contoh.test", "sandi123");
  await sebelum?.(a);
  if (email !== "pemilik@contoh.test") await a.masuk(email, "sandi123");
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
const MENU = "Pesanan pembelian (PO)";

/** An action straight on the fake as the signed-in user; ok = it must succeed. */
async function aksi(a: AdapterPalsu, nama: string, muatan: M, toko = CV) {
  const j = await a.aksiSekali(nama, toko, kunciBaru(), muatan);
  return j;
}
async function aksiOk(a: AdapterPalsu, nama: string, muatan: M, toko = CV) {
  const j = await aksi(a, nama, muatan, toko);
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j.data as M;
}
/** A PO of qty units of an item at a price, through simpan_po. */
async function buatPo(a: AdapterPalsu, opsi: { kode?: string; qty?: string; harga?: number; supplier?: string; incl?: boolean; toko?: string } = {}) {
  const toko = opsi.toko ?? CV;
  const s = await satuanDari(a, toko, opsi.kode ?? "HPL-0001");
  const d = await aksiOk(a, "simpan_po", {
    versi: 1, supplier_id: opsi.supplier ?? LAMINASI, harga_termasuk_ppn: opsi.incl ?? false, catatan: null,
    baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: opsi.qty ?? "3", harga_satuan: opsi.harga ?? 100_000 }],
  }, toko);
  return d.pesanan_pembelian as { id: string; nomor: string; status: string; total: number; baris: { id: string; barang_id: string; satuan_jual_id: string }[] };
}
/** A purchase that receives `qty` of the PO's first line (route of simpan_pembelian with po_id). */
function muatanTerima(po: { id: string; baris: { id: string; barang_id: string; satuan_jual_id: string }[] }, nomor: string, qty: string, harga: number, total: number, lain: M = {}): M {
  const b = po.baris[0]!;
  return {
    versi: 1, supplier_id: LAMINASI, supplier_pkp: null, nomor_nota: nomor, tanggal_nota: "2026-12-07", tanggal_terima: "2026-12-07", cara_bayar: "tempo",
    jatuh_tempo: null, harga_termasuk_ppn: false, total_tampil: total, catatan: null, faktur: null, kas_tunai: [], bayar: null, po_id: po.id,
    baris: [{ barang_id: b.barang_id, satuan_jual_id: b.satuan_jual_id, qty, harga_satuan: harga, po_baris_id: b.id }], ...lain,
  };
}

async function bukaDaftar(a: AdapterPalsu) {
  pasang(a, "/po");
  expect(await screen.findByRole("heading", { name: MENU })).toBeTruthy();
}
/** "PO baru": the supplier, one line of HPL-0001. */
async function isiPo(u: U, qty: string, harga: string, supplier = LAMINASI) {
  const sup = await screen.findByRole("combobox", { name: "Supplier" });
  await waitFor(() => expect(within(sup).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(sup, supplier);
  await u.type(screen.getByLabelText("Cari barang"), "HPL-0001");
  await u.click(await within(await screen.findByRole("list", { name: "Pilihan barang" })).findByRole("button", { name: /HPL-0001/ }));
  const q = screen.getByLabelText("Qty baris 1");
  await u.clear(q);
  await u.type(q, qty);
  await u.type(screen.getByLabelText("Harga baris 1"), harga);
}

describe("who may open Pesanan pembelian (PO)", () => {
  it("the owner: the menu item, the list and PO baru", async () => {
    const a = await siap("pemilik@contoh.test");
    await bukaDaftar(a);
    expect(tautanMenu()).toContain(MENU);
    expect(screen.getByRole("button", { name: "PO baru" })).toBeTruthy();
    expect(await screen.findByText("Belum ada PO")).toBeTruthy();
  });

  it("the admin where admin_penuh is on: the menu item, the list and PO baru", async () => {
    const a = await siap("admin@contoh.test", penuh);
    await bukaDaftar(a);
    expect(tautanMenu()).toContain(MENU);
    expect(screen.getByRole("button", { name: "PO baru" })).toBeTruthy();
  });

  it("the admin where admin_penuh is off: no menu item, the page refuses and reads nothing; the fake refuses the reads and simpan_po", async () => {
    const a = await siap("admin@contoh.test");
    const mata = vi.spyOn(a, "daftarPo");
    pasang(a, "/po");
    expect(await screen.findByText("Halaman pembelian hanya untuk pemilik (admin bila pemilik mengizinkan di pengaturan toko).")).toBeTruthy();
    expect(tautanMenu()).not.toContain(MENU);
    await new Promise((r) => setTimeout(r, 30));
    expect(mata).not.toHaveBeenCalled();
    vi.restoreAllMocks();
    await expect(a.poMenunggu(CV)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    await expect(a.detailPo(CV, id(1, "4c"))).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
    const s = await satuanDari(a, CV, "HPL-0001").catch(() => null);
    const j = await aksi(a, "simpan_po", { versi: 1, supplier_id: LAMINASI, harga_termasuk_ppn: false, baris: [{ barang_id: s?.barangId ?? id(1, "b"), satuan_jual_id: s?.satuanJualId ?? id(10, "5"), qty: "1", harga_satuan: 1 }] });
    expect([j.kode, j.rincian?.kolom]).toEqual(["PERAN_TIDAK_BOLEH", "admin_penuh"]);
  });

  it("the senior with pembelian_oleh_senior: reads the list and the detail, no menu item, no PO baru, no Batalkan or Tutup; simpan_po refused", async () => {
    const u = userEvent.setup();
    let po: Awaited<ReturnType<typeof buatPo>> | null = null;
    const a = await siap("senior@contoh.test", async (x) => { x.aturPembelianOlehSenior(CV, true); po = await buatPo(x); });
    await bukaDaftar(a);
    expect(tautanMenu()).not.toContain(MENU);
    expect(screen.queryByRole("button", { name: "PO baru" })).toBeNull();
    await u.click(await screen.findByRole("link", { name: po!.nomor }));
    expect(await screen.findByRole("heading", { name: `PO ${po!.nomor}` })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cetak PO" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Batalkan PO" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Tutup PO" })).toBeNull();
    const j = await aksi(a, "simpan_po", muatanPo({ supplierId: LAMINASI, hargaTermasukPpn: false, catatan: "", baris: [] }));
    expect(j.kode).toBe("PERAN_TIDAK_BOLEH");
  });

  it("the senior at /po/baru: refused on the screen", async () => {
    const a = await siap("senior@contoh.test", (x) => x.aturPembelianOlehSenior(CV, true));
    pasang(a, "/po/baru");
    expect(await screen.findByText("PO baru hanya oleh pemilik atau admin.")).toBeTruthy();
  });

  it("the senior without pembelian_oleh_senior, a cashier and the consultant: no menu item and the page refuses", async () => {
    for (const [email, teks] of [
      ["senior@contoh.test", "Halaman pembelian hanya untuk pemilik (kasir senior bila pemilik mengizinkan di pengaturan toko)."],
      ["kasir@contoh.test", "Halaman pembelian hanya untuk pemilik."],
      ["konsultan@contoh.test", "Halaman pembelian hanya untuk pemilik."],
    ] as const) {
      const a = await siap(email);
      const v = pasang(a, "/po");
      expect(await screen.findByText(teks)).toBeTruthy();
      expect(tautanMenu()).not.toContain(MENU);
      await expect(a.daftarPo(CV, { status: null, dari: "2026-12-01", sampai: "2026-12-31" }, 10, 0)).rejects.toThrow(/PERAN_TIDAK_BOLEH/);
      v.unmount();
    }
  });
});

describe("PO baru", () => {
  it("the owner's PO: the estimate, Simpan PO, approved at once; the payload has no total, number or date", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    pasang(a, "/po/baru");
    await isiPo(u, "2", "150000");
    await u.type(screen.getByLabelText("Catatan PO"), "Kirim sebelum Jumat");
    // 2 x 150.000 excl. PPN from a PKP supplier: 300.000 + PPN 12% of 11/12 = 33.000
    await waitFor(() => expect(screen.getByTestId("total-po").textContent).toBe("Rp 333.000"));
    await u.click(screen.getByRole("button", { name: "Simpan PO" }));
    expect(await screen.findByText("PO INV-PO-2612-001 disimpan. Status: Disetujui.")).toBeTruthy();
    const m = log(a, "simpan_po")[0]!.muatan;
    const s = await satuanDari(a, CV, "HPL-0001");
    expect(m).toEqual({ versi: 1, supplier_id: LAMINASI, harga_termasuk_ppn: false, catatan: "Kirim sebelum Jumat",
      baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "2", harga_satuan: 150_000 }] });
    await u.click(screen.getByRole("button", { name: "Buka PO" }));
    expect(await screen.findByRole("heading", { name: "PO INV-PO-2612-001" })).toBeTruthy();
    expect(screen.getByTestId("status-po").textContent).toBe("Disetujui");
    expect(screen.getByTestId("total-po").textContent).toBe("Rp 333.000");
  });

  it("the admin's PO waits for the owner; a supplier whose PKP is unknown cannot be estimated", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test", penuh);
    pasang(a, "/po/baru");
    expect(await screen.findByText("Admin: PO disimpan dan menunggu persetujuan pemilik.")).toBeTruthy();
    await isiPo(u, "4", "100000", BARU);
    expect(await screen.findByText("Belum bisa dihitung: Status PKP supplier belum diisi")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Simpan PO" }) as HTMLButtonElement).disabled).toBe(true);
    await u.selectOptions(screen.getByRole("combobox", { name: "Supplier" }), LAMINASI);
    await waitFor(() => expect(screen.getByTestId("total-po").textContent).toBe("Rp 444.000"));
    await u.click(screen.getByRole("button", { name: "Simpan PO" }));
    expect(await screen.findByText("PO INV-PO-2612-001 disimpan. Status: Menunggu persetujuan.")).toBeTruthy();
    expect((await a.poMenunggu(CV)).map((p) => [p.nomor, p.dibuatOlehNama, p.total])).toEqual([["INV-PO-2612-001", "Dewi Admin", 444_000]]);
  });

  it("an unknown outcome freezes the form with its key; Kirim ulang sends the same request once; leaving and coming back keeps it frozen", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test");
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksiN, toko, kunci, muatan) => {
      if (aksiN === "simpan_po" && putus) throw new GalatTransport("putus");
      return asli(aksiN, toko, kunci, muatan);
    });
    const v = pasang(a, "/po/baru");
    await isiPo(u, "1", "90000");
    await waitFor(() => expect((screen.getByRole("button", { name: "Simpan PO" }) as HTMLButtonElement).disabled).toBe(false));
    await u.click(screen.getByRole("button", { name: "Simpan PO" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(screen.getByLabelText("Catatan PO").matches(":disabled")).toBe(true);
    const kunci = new Set((a.aksiSekali as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((c) => c[2]));
    expect(kunci.size).toBe(1);
    v.unmount();
    pasang(a, "/po/baru");
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect((screen.getByLabelText("Qty baris 1") as HTMLInputElement).value).toBe("1");
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("PO INV-PO-2612-001 disimpan. Status: Disetujui.")).toBeTruthy();
    const semua = (a.aksiSekali as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => c[0] === "simpan_po").map((c) => c[2]);
    expect(new Set(semua).size).toBe(1);
    expect((await a.daftarPo(CV, { status: null, dari: "2026-12-01", sampai: "2026-12-31" }, 10, 0))).toHaveLength(1);
  });
});

describe("the list", () => {
  it("rows, the status filter, the month and the pages", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => {
      for (let i = 0; i < 50; i += 1) await buatPo(x, { harga: 1_000 + i });
      await x.masuk("admin@contoh.test", "sandi123");
      penuh(x);
      await buatPo(x, { harga: 7_000 });
      await x.masuk("pemilik@contoh.test", "sandi123");
    });
    await bukaDaftar(a);
    const tabel = await screen.findByRole("table", { name: "Daftar PO" });
    expect(within(tabel).getAllByRole("row")).toHaveLength(51);   // header + 50
    // newest number first: the admin's PO (051) leads
    expect(within(within(tabel).getAllByRole("row")[1]!).getByRole("link").textContent).toBe("INV-PO-2612-051");
    expect(within(within(tabel).getAllByRole("row")[1]!).getByText("Menunggu persetujuan")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Berikutnya" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Daftar PO" })).getAllByRole("row")).toHaveLength(2));
    expect(screen.getByRole("link", { name: "INV-PO-2612-001" })).toBeTruthy();
    expect(screen.getByText("Halaman 2")).toBeTruthy();
    await u.selectOptions(screen.getByLabelText("Status"), "menunggu");
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Daftar PO" })).getAllByRole("row")).toHaveLength(2));
    expect(screen.getByRole("link", { name: "INV-PO-2612-051" })).toBeTruthy();
    expect(screen.queryByText("Halaman 1")).toBeNull();
    fireEvent.change(screen.getByLabelText("Bulan"), { target: { value: "2026-11" } });
    expect(await screen.findByText("Belum ada PO")).toBeTruthy();
  });
});

describe("the detail: lines, receipts, Batalkan PO and Tutup PO", () => {
  it("received 2 of 3 by the admin without an approval; no cancel after a receipt; Tutup PO with Alasan", async () => {
    const u = userEvent.setup();
    let po: Awaited<ReturnType<typeof buatPo>> | null = null;
    const a = await siap("admin@contoh.test", async (x) => {
      po = await buatPo(x, { qty: "3", harga: 100_000 });
      penuh(x);
      await x.masuk("admin@contoh.test", "sandi123");
      // a matching receipt (2 of 3, the PO price): no approval needed (decision 358)
      const d = await aksiOk(x, "simpan_pembelian", muatanTerima(po, "NOTA-PO-1", "2", 100_000, 222_000));
      expect(d.po).toEqual({ id: po.id, nomor: po.nomor, status: "disetujui", cocok: true });
    });
    pasang(a, `/po/${po!.id}`);
    const tabel = await screen.findByRole("table", { name: "Barang PO" });
    expect(within(tabel).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["#", "Barang", "Satuan", "Dipesan", "Diterima", "Sisa", "Harga satuan", "Jumlah"]);
    expect(within(tabel).getAllByRole("cell").map((c) => c.textContent)).toEqual(["1", "HPL-0001 · HPL Putih Doff 0,8mm", "lembar", "3", "2", "1", "Rp 100.000", "Rp 300.000"]);
    expect(within(screen.getByRole("list", { name: "Riwayat PO" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual([
      "Dibuat oleh Pemilik Contoh · 07 Des 2026 10:00", "Disetujui oleh Pemilik Contoh · 07 Des 2026 10:00",
    ]);
    // Batalkan PO: Alasan required on the screen, then the database's PO_SUDAH_DITERIMA
    await u.click(screen.getByRole("button", { name: "Batalkan PO" }));
    const fb = screen.getByRole("group", { name: "Batalkan PO" });
    await u.click(within(fb).getByRole("button", { name: "Batalkan PO" }));
    expect(await screen.findByText("Alasan wajib diisi")).toBeTruthy();
    await u.type(within(fb).getByLabelText("Alasan"), "Tidak jadi");
    await u.click(within(fb).getByRole("button", { name: "Batalkan PO" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Barang PO ini sudah ada yang diterima");
    await u.click(within(fb).getByRole("button", { name: "Kembali" }));
    await u.click(screen.getByRole("button", { name: "Tutup PO" }));
    const ft = screen.getByRole("group", { name: "Tutup PO" });
    await u.type(within(ft).getByLabelText("Alasan"), "Sisa tidak dikirim");
    await u.click(within(ft).getByRole("button", { name: "Tutup PO" }));
    expect(await screen.findByText("PO ditutup")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("status-po").textContent).toBe("Ditutup"));
    expect(screen.queryByRole("button", { name: "Tutup PO" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Batalkan PO" })).toBeNull();
    expect(within(screen.getByRole("list", { name: "Riwayat PO" })).getAllByRole("listitem").at(-1)!.textContent)
      .toBe("Ditutup oleh Dewi Admin · 07 Des 2026 10:00 · Alasan: Sisa tidak dikirim");
    expect(log(a, "tutup_po")[0]!.muatan).toEqual({ versi: 1, po_id: po!.id, alasan: "Sisa tidak dikirim" });
  });

  it("the owner cancels an admin's waiting PO; no Tutup PO on a waiting one; an unknown PO", async () => {
    const u = userEvent.setup();
    let po: Awaited<ReturnType<typeof buatPo>> | null = null;
    const a = await siap("pemilik@contoh.test", async (x) => {
      penuh(x);
      await x.masuk("admin@contoh.test", "sandi123");
      po = await buatPo(x);
      await x.masuk("pemilik@contoh.test", "sandi123");
    });
    const v = pasang(a, `/po/${po!.id}`);
    expect(await screen.findByRole("heading", { name: `PO ${po!.nomor}` })).toBeTruthy();
    expect(screen.getByTestId("status-po").textContent).toBe("Menunggu persetujuan");
    expect(screen.queryByRole("button", { name: "Tutup PO" })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Batalkan PO" }));
    await u.type(within(screen.getByRole("group", { name: "Batalkan PO" })).getByLabelText("Alasan"), "Salah supplier");
    await u.click(within(screen.getByRole("group", { name: "Batalkan PO" })).getByRole("button", { name: "Batalkan PO" }));
    expect(await screen.findByText("PO dibatalkan")).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("status-po").textContent).toBe("Dibatalkan"));
    v.unmount();
    pasang(a, `/po/${id(999, "4c")}`);
    expect(await screen.findByText("PO tidak ditemukan.")).toBeTruthy();
  });

  it("an unknown outcome of Tutup PO: frozen, back frozen after leaving, Periksa finds it stored", async () => {
    const u = userEvent.setup();
    let po: Awaited<ReturnType<typeof buatPo>> | null = null;
    const a = await siap("pemilik@contoh.test", async (x) => { po = await buatPo(x); });
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksiN, toko, kunci, muatan) => {
      const j = await asli(aksiN, toko, kunci, muatan);
      if (aksiN === "tutup_po") throw new GalatTransport("jawaban hilang");    // it arrived, the answer did not
      return j;
    });
    const v = pasang(a, `/po/${po!.id}`);
    await u.click(await screen.findByRole("button", { name: "Tutup PO" }));
    await u.type(within(screen.getByRole("group", { name: "Tutup PO" })).getByLabelText("Alasan"), "Cukup");
    await u.click(within(screen.getByRole("group", { name: "Tutup PO" })).getByRole("button", { name: "Tutup PO" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    v.unmount();
    pasang(a, `/po/${po!.id}`);
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect((within(screen.getByRole("group", { name: "Tutup PO" })).getByLabelText("Alasan") as HTMLInputElement).value).toBe("Cukup");
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("PO ditutup")).toBeTruthy();
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
  });
});

describe("Cetak PO (A4)", () => {
  it("the letterhead with the NPWP while PKP, PESANAN PEMBELIAN, Nomor, Tanggal, Kepada, the lines, Total and Terbilang; prints on A4", async () => {
    const u = userEvent.setup();
    let po: Awaited<ReturnType<typeof buatPo>> | null = null;
    const a = await siap("pemilik@contoh.test", async (x) => {
      (x as unknown as { tokoLain: Record<string, { npwp: string | null }> }).tokoLain[CV]!.npwp = "0123456789012345";
      (x as unknown as { tokoLain: Record<string, { npwp: string | null }> }).tokoLain[TOKO2]!.npwp = "0987654321098765";
      po = await buatPo(x, { qty: "2", harga: 150_000 });
    });
    const cetak = vi.spyOn(window, "print").mockImplementation(() => {
      // while printing: the A4 switch is on
      expect(document.documentElement.classList.contains("cetak-laporan")).toBe(true);
      expect(document.getElementById("gaya-cetak-laporan")?.textContent).toContain("size: A4 portrait");
    });
    pasang(a, `/po/${po!.id}`);
    const lembar = await screen.findByRole("region", { name: "Lembar PO" });
    const t = lembar.textContent!;
    for (const x of ["CV CONTOH JAYA", "Jl. Contoh No. 10", "NPWP 0123456789012345", "PESANAN PEMBELIAN", "Nomor", "INV-PO-2612-001", "Tanggal", "07-12-2026",
      "Kepada", "PT Contoh Laminasi", "Jl. Contoh Industri 1", "HPL-0001", "HPL Putih Doff 0,8mm", "Rp 150.000", "Rp 300.000", "Harga belum termasuk PPN",
      "Total", "Terbilang", "Dibuat oleh", "Disetujui oleh"]) expect(t, x).toContain(x);
    expect(within(lembar).getByTestId("cetak-total-po").textContent).toBe("Rp 333.000");
    expect(within(lembar).getByTestId("cetak-terbilang-po").textContent).toBe("Tiga ratus tiga puluh tiga ribu rupiah");
    await u.click(screen.getByRole("button", { name: "Cetak PO" }));
    await waitFor(() => expect(cetak).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.documentElement.classList.contains("cetak-laporan")).toBe(false));
  });

  it("[rev 3.50] (decision 366) prices before PPN from a PKP supplier: Subtotal and PPN above Total, adding up to it; none otherwise", async () => {
    let po: Awaited<ReturnType<typeof buatPo>> | null = null;
    let incl: Awaited<ReturnType<typeof buatPo>> | null = null;
    let nonPkp: Awaited<ReturnType<typeof buatPo>> | null = null;
    const a = await siap("pemilik@contoh.test", async (x) => {
      po = await buatPo(x, { qty: "2", harga: 150_000 });
      incl = await buatPo(x, { qty: "2", harga: 150_000, incl: true });
      nonPkp = await buatPo(x, { qty: "2", harga: 150_000, supplier: BANGUNAN });
    });
    let v = pasang(a, `/po/${po!.id}`);
    let lembar = await screen.findByRole("region", { name: "Lembar PO" });
    expect(within(lembar).getByTestId("cetak-subtotal-po").textContent).toBe("Rp 300.000");
    expect(within(lembar).getByTestId("cetak-ppn-po").textContent).toBe("Rp 33.000");
    expect(within(lembar).getByTestId("cetak-total-po").textContent).toBe("Rp 333.000");
    expect([...lembar.querySelectorAll(".lembar-po-total th")].map((x) => x.textContent)).toEqual(["Subtotal", "PPN", "Total", "Terbilang"]);
    v.unmount();
    for (const lain of [incl!, nonPkp!]) {
      v = pasang(a, `/po/${lain.id}`);
      lembar = await screen.findByRole("region", { name: "Lembar PO" });
      expect(within(lembar).queryByTestId("cetak-subtotal-po")).toBeNull();
      expect(within(lembar).queryByTestId("cetak-ppn-po")).toBeNull();
      v.unmount();
    }
  });

  it("[rev 3.56] the sheet of a PO that is not in force says its status; an approved or received one says none", async () => {
    let ids!: [string, string | null][];
    const a = await siap("pemilik@contoh.test", async (x) => {
      const akhiri = (nama: string, idPo: string) => aksiOk(x, nama, { versi: 1, po_id: idPo, alasan: "Salah barang" });
      const disetujui = await buatPo(x);
      const batal = await buatPo(x);
      await akhiri("batalkan_po", batal.id);
      const tutup = await buatPo(x);
      await akhiri("tutup_po", tutup.id);
      const selesai = await buatPo(x, { qty: "1" });
      await aksiOk(x, "simpan_pembelian", muatanTerima(selesai, "INV-HPL-357", "1", 100_000, 111_000));
      penuh(x);
      await x.masuk("admin@contoh.test", "sandi123");
      const menunggu = await buatPo(x);
      const tolak = await buatPo(x);
      await x.masuk("pemilik@contoh.test", "sandi123");
      await aksiOk(x, "putuskan_po", { versi: 1, po_id: tolak.id, keputusan: "ditolak", catatan: null });
      ids = [[disetujui.id, null], [selesai.id, null], [batal.id, "Dibatalkan"], [tutup.id, "Ditutup"], [menunggu.id, "Menunggu persetujuan"], [tolak.id, "Ditolak"]];
    });
    for (const [idPo, status] of ids) {
      const v = pasang(a, `/po/${idPo}`);
      const lembar = await screen.findByRole("region", { name: "Lembar PO" });
      expect(within(lembar).queryByTestId("cetak-status-po")?.textContent ?? null).toBe(status);
      v.unmount();
    }
  });

  it("a store that is not PKP prints no NPWP", async () => {
    let po: Awaited<ReturnType<typeof buatPo>> | null = null;
    const a = await siap("pemilik@contoh.test", async (x) => {
      (x as unknown as { tokoLain: Record<string, { npwp: string | null }> }).tokoLain[TOKO2]!.npwp = "0987654321098765";
      po = await buatPo(x, { toko: TOKO2, kode: "CAT-0005", supplier: BANGUNAN, qty: "1", harga: 1_250_000 });
    });
    const detail = await a.detailPo(TOKO2, po!.id);
    expect(detail!.kop).toEqual({ namaNota: "TOKO CONTOH DUA", alamat: null, telepon: null, npwp: null });
    expect(po!.nomor).toBe("TK2-PO-2612-001");
    expect(po!.total).toBe(1_250_000);
  });
});

describe("the fake's PO rules (as 0465 and step 9a of 0450)", () => {
  it("numbers per store and month; putuskan_po by the owner only; decided twice; a cancelled PO", async () => {
    const a = await siap("pemilik@contoh.test");
    const p1 = await buatPo(a);
    const p2 = await buatPo(a);
    const t1 = await buatPo(a, { toko: TOKO2, kode: "CAT-0005", supplier: BANGUNAN });
    expect([p1.nomor, p2.nomor, t1.nomor]).toEqual(["INV-PO-2612-001", "INV-PO-2612-002", "TK2-PO-2612-001"]);
    jam.t = new Date("2026-12-31T17:00:00Z");   // 1 Jan 2027 00:00 WIB
    expect((await buatPo(a)).nomor).toBe("INV-PO-2701-001");
    jam.t = SEKARANG;
    expect((await aksi(a, "putuskan_po", { versi: 1, po_id: p1.id, keputusan: "disetujui" })).kode).toBe("PO_SUDAH_DIPUTUSKAN");
    penuh(a);
    await a.masuk("admin@contoh.test", "sandi123");
    const w = await buatPo(a);
    expect(w.status).toBe("menunggu");
    expect((await aksi(a, "putuskan_po", { versi: 1, po_id: w.id, keputusan: "disetujui" })).kode).toBe("PERAN_TIDAK_BOLEH");
    const w2 = await buatPo(a);
    await aksiOk(a, "batalkan_po", { versi: 1, po_id: w2.id, alasan: "Ganda" });
    await a.masuk("pemilik@contoh.test", "sandi123");
    expect((await aksi(a, "putuskan_po", { versi: 1, po_id: w2.id, keputusan: "ditolak" })).rincian).toEqual({ po_id: w2.id, status: "dibatalkan" });
    const d = await aksiOk(a, "putuskan_po", { versi: 1, po_id: w.id, keputusan: "ditolak", catatan: "Harga terlalu tinggi" });
    expect((d.pesanan_pembelian as M).status).toBe("ditolak");
    expect((await aksi(a, "putuskan_po", { versi: 1, po_id: w.id, keputusan: "disetujui" })).kode).toBe("PO_SUDAH_DIPUTUSKAN");
    expect((await aksi(a, "tutup_po", { versi: 1, po_id: w.id, alasan: "x" })).kode).toBe("PO_TIDAK_TERBUKA");
    expect((await aksi(a, "putuskan_po", { versi: 1, po_id: t1.id, keputusan: "disetujui" })).kode).toBe("PO_TIDAK_DITEMUKAN");   // another store's
    expect((await aksi(a, "batalkan_po", { versi: 1, po_id: p2.id, alasan: "  " })).kode).toBe("ALASAN_WAJIB");
    expect((await aksi(a, "simpan_po", { versi: 1, supplier_id: BARU, harga_termasuk_ppn: false, baris: [{ barang_id: id(1, "b"), satuan_jual_id: id(10, "5"), qty: "1", harga_satuan: 1 }] })).kode)
      .toBe("SUPPLIER_PKP_BELUM_DIKETAHUI");
    expect((await aksi(a, "simpan_po", { versi: 1, supplier_id: LAMINASI, harga_termasuk_ppn: false, baris: [] })).kode).toBe("BARIS_KOSONG");
    const lain = await satuanDari(a, TOKO2, "CAT-0005");
    expect((await aksi(a, "simpan_po", { versi: 1, supplier_id: LAMINASI, harga_termasuk_ppn: false, baris: [{ barang_id: lain.barangId, satuan_jual_id: lain.satuanJualId, qty: "1", harga_satuan: 1 }] })).kode)
      .toBe("BARANG_TOKO_LAIN");
  });

  it("the realisation: the admin's matching receipts save without an approval up to selesai; a difference needs the owner's approval; the owner saves one; a reversal reopens", async () => {
    const a = await siap("pemilik@contoh.test", penuh);
    const po = await buatPo(a, { qty: "3", harga: 100_000 });
    await a.masuk("admin@contoh.test", "sandi123");
    // more than open: a difference, refused without an approval and nothing written
    const lebih = await aksi(a, "simpan_pembelian", muatanTerima(po, "N-1", "4", 100_000, 444_000));
    expect([lebih.kode, lebih.rincian]).toEqual(["PO_TIDAK_COCOK", { kolom: "qty", baris: 1, po_id: po.id, perlu_persetujuan: true }]);
    const mahal = await aksi(a, "simpan_pembelian", muatanTerima(po, "N-1", "1", 100_001, 111_001));
    expect(mahal.rincian).toEqual({ kolom: "harga_satuan", baris: 1, po_id: po.id, perlu_persetujuan: true });
    const bayar = await aksi(a, "simpan_pembelian", muatanTerima(po, "N-1", "1", 100_000, 111_000, { bayar: { tempat: "rekening", jumlah: 111_000, referensi: null } }));
    expect(bayar.rincian).toEqual({ kolom: "bayar", baris: null, po_id: po.id, perlu_persetujuan: true });
    expect((await aksi(a, "simpan_pembelian", { ...muatanTerima(po, "N-1", "1", 100_000, 111_000), po_id: null })).rincian).toEqual({ kolom: "baris[1].po_baris_id" });
    const lain = await aksi(a, "simpan_pembelian", { ...muatanTerima(po, "N-1", "1", 100_000, 111_000), harga_termasuk_ppn: true, total_tampil: 100_000 });
    expect(lain.rincian).toEqual({ kolom: "harga_termasuk_ppn", baris: null, po_id: po.id });
    expect((await a.detailPo(CV, po.id))!.baris[0]!.qtyDiterima).toBe("0.000");
    // two matching receipts: 1 then 2 = selesai
    expect((await aksiOk(a, "simpan_pembelian", muatanTerima(po, "N-1", "1", 90_000, 99_900))).po).toEqual({ id: po.id, nomor: po.nomor, status: "disetujui", cocok: true });
    const d2 = await aksiOk(a, "simpan_pembelian", muatanTerima(po, "N-2", "2", 100_000, 222_000));
    expect(d2.po).toEqual({ id: po.id, nomor: po.nomor, status: "selesai", cocok: true });
    expect(((d2.pembelian as M).baris as M[])[0]!.po_baris_id).toBe(po.baris[0]!.id);
    expect((d2.pembelian as M).po_id).toBe(po.id);
    const tutup = await aksi(a, "simpan_pembelian", muatanTerima(po, "N-3", "1", 100_000, 111_000));
    expect([tutup.kode, tutup.rincian]).toEqual(["PO_TIDAK_TERBUKA", { po_id: po.id, status: "selesai" }]);
    expect((await a.detailPo(CV, po.id))!.po).toMatchObject({ status: "selesai", barisSelesai: 1, jumlahBaris: 1, totalDiterima: 99_900 + 222_000 });
    // the owner reverses the second receipt: the PO is open again with 2 to go; the owner's difference saves without any approval
    await a.masuk("pemilik@contoh.test", "sandi123");
    const minta = await aksiOk(a, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", rujukan_id: (d2.pembelian as M).id, alasan: "Salah", rincian: {} });
    const pid = (minta.permintaan_persetujuan as M).id as string;
    expect((await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null,
      penyetuju_uid: "uid-pemilik-1", pin: "222222" })).ok).toBe(true);
    await aksiOk(a, "batalkan_pembelian", { versi: 1, pembelian_id: (d2.pembelian as M).id, alasan: "Salah", persetujuan_id: pid });
    expect((await a.detailPo(CV, po.id))!.baris[0]!.qtySisa).toBe("2.000");
    const d3 = await aksiOk(a, "simpan_pembelian", muatanTerima(po, "N-4", "5", 100_000, 555_000));
    expect(d3.po).toEqual({ id: po.id, nomor: po.nomor, status: "selesai", cocok: false });
  });

  it("the senior's matching receipt with pembelian_oleh_senior saves without an approval; another PO's line or another unit is refused for everyone", async () => {
    const a = await siap("pemilik@contoh.test", (x) => x.aturPembelianOlehSenior(CV, true));
    const po = await buatPo(a, { qty: "3", harga: 100_000 });
    const po2 = await buatPo(a, { qty: "3", harga: 100_000 });
    const asing = await aksi(a, "simpan_pembelian", { ...muatanTerima(po, "N-9", "1", 100_000, 111_000), po_id: po2.id });
    expect(asing.rincian).toEqual({ kolom: "po_baris_id", baris: 1, po_id: po2.id });
    await a.masuk("senior@contoh.test", "sandi123");
    expect((await aksiOk(a, "simpan_pembelian", muatanTerima(po, "N-10", "1", 100_000, 111_000))).po).toMatchObject({ cocok: true, status: "disetujui" });
    expect((await aksi(a, "simpan_po", { versi: 1, supplier_id: LAMINASI, harga_termasuk_ppn: false, baris: [] })).kode).toBe("PERAN_TIDAK_BOLEH");
  });
});
