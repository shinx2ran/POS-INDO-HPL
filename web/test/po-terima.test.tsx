// [rev 3.50] (decisions 354-358) A4 web 2 on the fake adapter: "Terima barang" on an approved PO opens the purchase form pre-filled from the
// open lines (supplier and price basis fixed, each line linked to its PO line, the open quantity, the PO price) and sends po_id and each
// po_baris_id; a matching receipt of the admin or the senior saves without the owner's approval, a difference (more than open, a higher
// price, a line not in the PO) asks it first, and a mismatch the database finds (the open quantity changed meanwhile) opens it; the owner
// never asks; a partial receipt then the rest; an unknown outcome keeps the PO link through the frozen restore; the owner's decision on
// /persetujuan ("PO menunggu") and on the detail; the admin's home tiles and the menu; the pure helpers formDariPo and bedaPo.
// Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { id } from "../src/data/palsu-dasar.ts";
import { bedaPo, formDariPo, LABEL_BEDA, type PoDetail } from "../src/data/po.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const LAMINASI = id(1, "5e");      // PKP, prices excl. PPN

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
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const tautanMenu = () => within(document.querySelector(".app-sisi-menu") as HTMLElement).getAllByRole("link").map((l) => l.textContent);
const MENU = "Pesanan pembelian (PO)";

async function aksiOk(a: AdapterPalsu, nama: string, muatan: M, toko = CV) {
  const j = await a.aksiSekali(nama, toko, kunciBaru(), muatan);
  expect(j.ok, JSON.stringify([nama, j.kode, j.rincian])).toBe(true);
  return j.data as M;
}
type Po = { id: string; nomor: string; status: string; baris: { id: string; barang_id: string; satuan_jual_id: string }[] };
/** A PO of `qty` of HPL-0001 at `harga` (excl. PPN), by whoever is signed in (the owner's is approved at once). */
async function buatPo(a: AdapterPalsu, qty = "3", harga = 100_000): Promise<Po> {
  const s = await satuanDari(a, CV, "HPL-0001");
  const d = await aksiOk(a, "simpan_po", {
    versi: 1, supplier_id: LAMINASI, harga_termasuk_ppn: false, catatan: null,
    baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty, harga_satuan: harga }],
  });
  return d.pesanan_pembelian as Po;
}
/** simpan_pembelian receiving `qty` of the PO's first line at its price, straight on the fake. */
function muatanTerima(po: Po, nomor: string, qty: string, total: number): M {
  const b = po.baris[0]!;
  return {
    versi: 1, supplier_id: LAMINASI, supplier_pkp: null, nomor_nota: nomor, tanggal_nota: "2026-12-07", tanggal_terima: "2026-12-07", cara_bayar: "tempo",
    jatuh_tempo: null, harga_termasuk_ppn: false, total_tampil: total, catatan: null, faktur: null, kas_tunai: [], bayar: null, po_id: po.id,
    baris: [{ barang_id: b.barang_id, satuan_jual_id: b.satuan_jual_id, qty, harga_satuan: 100_000, po_baris_id: b.id }],
  };
}

/** From the PO's detail: "Terima barang", the form filled from the PO, then the supplier's nota number. */
async function terimaDariDetail(u: U, po: Po, nomor: string) {
  await u.click(await screen.findByRole("button", { name: "Terima barang" }));
  expect(await screen.findByRole("heading", { name: "Pembelian baru" })).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId("supplier-po").textContent).toBe("PT Contoh Laminasi"));
  await screen.findByText(`PO ${po.nomor}`);
  await u.type(screen.getByLabelText("Nomor nota"), nomor);
}
const tombolSimpan = () => screen.getByRole("button", { name: /^(Simpan pembelian|Minta persetujuan & simpan)/ });
const qtyBaris = (n: number) => screen.getByLabelText(`Qty baris ${n}`) as HTMLInputElement;
async function gantiQty(u: U, n: number, qty: string) {
  await u.clear(qtyBaris(n));
  await u.type(qtyBaris(n), qty);
}
/** The owner's PIN at the till in the approval dialog. */
async function setujuiDenganPin(u: U) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, "uid-pemilik-1");
  await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
  await u.click(within(d).getByRole("button", { name: "Setujui" }));
}

describe("Terima barang: a receipt that matches its PO", () => {
  it("the admin receives the whole PO without the owner's approval; the payload names po_id and po_baris_id; the PO is Selesai", async () => {
    const u = userEvent.setup();
    let po: Po | null = null;
    const a = await siap("admin@contoh.test", async (x) => { po = await buatPo(x); penuh(x); });
    pasang(a, `/po/${po!.id}`);
    await terimaDariDetail(u, po!, "NOTA-T-1");
    // pre-filled from the open line: qty 3 at the PO price; the supplier and the price basis are the PO's and cannot change
    expect(qtyBaris(1).value).toBe("3");
    expect(screen.queryByRole("combobox", { name: "Supplier" })).toBeNull();
    expect(screen.getByLabelText("Harga termasuk PPN").matches(":disabled")).toBe(true);
    expect(screen.getByTestId("po-baris-1").textContent).toBe("Sisa 3 · Rp 100.000");
    expect(screen.getByTestId("cocok-po").textContent).toBe("Sesuai PO. Tidak perlu persetujuan pemilik.");
    expect(screen.queryByText("Admin: pembelian disimpan setelah pemilik menyetujui.")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("total-pembelian").textContent).toBe("Rp 333.000"));
    await u.click(tombolSimpan());
    expect(await screen.findByText(/Pembelian NOTA-T-1 disimpan\. Total Rp 333\.000.*PO INV-PO-2612-001: Selesai\./)).toBeTruthy();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    const m = log(a, "simpan_pembelian")[0]!.muatan;
    expect(m.po_id).toBe(po!.id);
    expect(m.persetujuan_id).toBeUndefined();
    expect((m.baris as M[]).map((b) => [b.qty, b.harga_satuan, b.po_baris_id])).toEqual([["3", 100_000, po!.baris[0]!.id]]);
    await u.click(screen.getByRole("button", { name: "Buka PO" }));
    await waitFor(() => expect(screen.getByTestId("status-po").textContent).toBe("Selesai"));
    expect(screen.queryByRole("button", { name: "Terima barang" })).toBeNull();
  });

  it("a partial receipt, then the rest: the second form is filled with what is still open", async () => {
    const u = userEvent.setup();
    let po: Po | null = null;
    const a = await siap("admin@contoh.test", async (x) => { po = await buatPo(x); penuh(x); });
    pasang(a, `/po/${po!.id}`);
    await terimaDariDetail(u, po!, "NOTA-T-2");
    await gantiQty(u, 1, "2");
    expect(screen.getByTestId("cocok-po").textContent).toBe("Sesuai PO. Tidak perlu persetujuan pemilik.");
    await waitFor(() => expect(tombolSimpan().textContent).toBe("Simpan pembelian (Rp 222.000)"));
    await u.click(tombolSimpan());
    expect(await screen.findByText(/PO INV-PO-2612-001: Disetujui\./)).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Buka PO" }));
    const tabel = await screen.findByRole("table", { name: "Barang PO" });
    await waitFor(() => expect(within(tabel).getAllByRole("cell").slice(3, 6).map((c) => c.textContent)).toEqual(["3", "2", "1"]));
    await terimaDariDetail(u, po!, "NOTA-T-3");
    expect(qtyBaris(1).value).toBe("1");
    expect(screen.getByTestId("po-baris-1").textContent).toBe("Sisa 1 · Rp 100.000");
    await u.click(tombolSimpan());
    expect(await screen.findByText(/PO INV-PO-2612-001: Selesai\./)).toBeTruthy();
    expect(log(a, "simpan_pembelian").map((l) => (l.muatan.baris as M[])[0]!.qty)).toEqual(["2", "1"]);
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
  });

  it("the senior with pembelian_oleh_senior receives a matching PO without an approval", async () => {
    const u = userEvent.setup();
    let po: Po | null = null;
    const a = await siap("senior@contoh.test", async (x) => { x.aturPembelianOlehSenior(CV, true); po = await buatPo(x, "2"); });
    pasang(a, `/po/${po!.id}`);
    await terimaDariDetail(u, po!, "NOTA-T-4");
    expect(screen.getByTestId("cocok-po").textContent).toBe("Sesuai PO. Tidak perlu persetujuan pemilik.");
    await u.click(tombolSimpan());
    expect(await screen.findByText(/PO INV-PO-2612-001: Selesai\./)).toBeTruthy();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
  });
});

describe("[rev 3.56] Terima barang: a PO line removed and added again", () => {
  it("is linked to the PO line again: it matches, the payload names the line and the PO is Selesai", async () => {
    const u = userEvent.setup();
    let po!: Po;
    const a = await siap("pemilik@contoh.test", async (x) => { po = await buatPo(x); });
    pasang(a, `/po/${po.id}`);
    await terimaDariDetail(u, po, "INV-HPL-356");
    const tambah = async (n: number) => {
      await u.type(screen.getByLabelText("Cari barang"), "HPL-0001");
      await u.click(await within(await screen.findByRole("list", { name: "Pilihan barang" })).findByRole("button", { name: /HPL-0001/ }));
      await gantiQty(u, n, "3");
      await u.type(screen.getByLabelText(`Harga baris ${n}`), "100000");
    };
    await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
    await tambah(1);
    expect(screen.getByTestId("po-baris-1").textContent).not.toContain(LABEL_BEDA.tidak_di_po);
    expect(screen.getByTestId("cocok-po").textContent).toContain("Sesuai PO.");
    // one PO line, one form line: the same item added once more is not linked to it
    await tambah(2);
    expect(screen.getByTestId("po-baris-2").textContent).toContain(LABEL_BEDA.tidak_di_po);
    await u.click(screen.getByRole("button", { name: "Hapus baris 2" }));
    await u.click(tombolSimpan());
    await screen.findByText(/Pembelian INV-HPL-356 disimpan/);
    expect((log(a, "simpan_pembelian")[0]!.muatan.baris as M[])[0]!.po_baris_id).toBe(po.baris[0]!.id);
    const d = (await a.detailPo(CV, po.id))!;
    expect({ status: d.po.status, sisa: Number(d.baris[0]!.qtySisa) }).toEqual({ status: "selesai", sisa: 0 });
  });
});

describe("Terima barang: a difference", () => {
  it("more than open asks the owner first; the approved payload is the one sent, with the PO link", async () => {
    const u = userEvent.setup();
    let po: Po | null = null;
    const a = await siap("admin@contoh.test", async (x) => { po = await buatPo(x); penuh(x); });
    pasang(a, `/po/${po!.id}`);
    await terimaDariDetail(u, po!, "NOTA-B-1");
    await gantiQty(u, 1, "4");
    expect(screen.getByTestId("cocok-po").textContent).toBe("Berbeda dengan PO: Lebih dari sisa PO (baris 1). Perlu persetujuan pemilik.");
    expect(within(screen.getByTestId("po-baris-1")).getByText("Lebih dari sisa PO")).toBeTruthy();
    await waitFor(() => expect(tombolSimpan().textContent).toMatch(/^Minta persetujuan & simpan/));
    await u.click(tombolSimpan());
    expect(log(a, "simpan_pembelian")).toHaveLength(0);
    await setujuiDenganPin(u);
    expect(await screen.findByText(/Pembelian NOTA-B-1 disimpan/)).toBeTruthy();
    const minta = log(a, "minta_persetujuan")[0]!.muatan;
    expect(minta.jenis_aksi).toBe("pembelian");
    const { versi: _v, persetujuan_id: pid, ...sisa } = log(a, "simpan_pembelian")[0]!.muatan;
    expect(pid).toBeTruthy();
    expect(sisa).toEqual(minta.rincian);
    expect(sisa.po_id).toBe(po!.id);
  });

  it("a higher price, a line not in the PO and a payment are differences; the owner is never asked", async () => {
    const u = userEvent.setup();
    let po: Po | null = null;
    const a = await siap("pemilik@contoh.test", async (x) => { po = await buatPo(x); });
    pasang(a, `/po/${po!.id}`);
    await terimaDariDetail(u, po!, "NOTA-B-2");
    expect(screen.getByTestId("cocok-po").textContent).toBe("Sesuai PO.");
    const harga = screen.getByLabelText("Harga baris 1");
    await u.clear(harga);
    await u.type(harga, "110000");
    expect(screen.getByTestId("cocok-po").textContent).toBe("Berbeda dengan PO: Harga di atas PO (baris 1).");
    await u.type(screen.getByLabelText("Cari barang"), "PLY-0009");
    await u.click(await within(await screen.findByRole("list", { name: "Pilihan barang" })).findByRole("button", { name: /PLY-0009/ }));
    await u.type(screen.getByLabelText("Harga baris 2"), "50000");
    expect(screen.getByTestId("po-baris-2").textContent).toBe("Tidak ada di PO");
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "rekening");
    expect(screen.getByTestId("cocok-po").textContent).toBe("Berbeda dengan PO: Tidak ada di PO (baris 2); Harga di atas PO (baris 1); Ada pembayaran.");
    await u.selectOptions(screen.getByLabelText("Bayar sekarang"), "");
    await waitFor(() => expect(tombolSimpan().textContent).toMatch(/^Simpan pembelian/));
    await u.click(tombolSimpan());
    expect(await screen.findByText(/Pembelian NOTA-B-2 disimpan/)).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    const m = log(a, "simpan_pembelian")[0]!.muatan;
    expect((m.baris as M[]).map((b) => b.po_baris_id)).toEqual([po!.baris[0]!.id, null]);
  });

  it("the database finds a difference the screen did not see (another receipt meanwhile): the refusal, the approval, the same key again", async () => {
    const u = userEvent.setup();
    let po: Po | null = null;
    const a = await siap("admin@contoh.test", async (x) => { po = await buatPo(x); penuh(x); });
    const asli = a.aksiSekali.bind(a);
    const kunci: string[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksiN, toko, k, muatan) => {
      if (aksiN === "simpan_pembelian") kunci.push(k);
      return asli(aksiN, toko, k, muatan);
    });
    pasang(a, `/po/${po!.id}`);
    await terimaDariDetail(u, po!, "NOTA-R-1");
    expect(screen.getByTestId("cocok-po").textContent).toBe("Sesuai PO. Tidak perlu persetujuan pemilik.");
    // another receipt of 2 lands while this form still shows 3 open
    await asli("simpan_pembelian", CV, kunciBaru(), muatanTerima(po!, "NOTA-LAIN", "2", 222_000));
    await u.click(tombolSimpan());
    expect((await screen.findByRole("alert")).textContent).toContain("Pembelian tidak cocok dengan PO");
    await screen.findByRole("dialog", { name: "Persetujuan" });
    // the PO is read again: the form now shows what is open and the difference
    await waitFor(() => expect(screen.getByTestId("po-baris-1").textContent).toBe("Sisa 1 · Rp 100.000Lebih dari sisa PO"));
    await setujuiDenganPin(u);
    expect(await screen.findByText(/Pembelian NOTA-R-1 disimpan/)).toBeTruthy();
    expect(kunci).toHaveLength(2);
    expect(new Set(kunci).size).toBe(1);
    expect(log(a, "simpan_pembelian").at(-1)!.muatan.persetujuan_id).toBeTruthy();
  });

  it("a PO that is not open cannot be received from the address", async () => {
    let po: Po | null = null;
    const a = await siap("admin@contoh.test", async (x) => {
      po = await buatPo(x);
      await aksiOk(x, "tutup_po", { versi: 1, po_id: po.id, alasan: "Cukup" });
      penuh(x);
    });
    pasang(a, `/pembelian/baru?po=${po!.id}`);
    expect(await screen.findByText("PO ini tidak terbuka (PO INV-PO-2612-001: Ditutup).")).toBeTruthy();
    expect(screen.queryByLabelText("Nomor nota")).toBeNull();
  });
});

describe("Terima barang: an unknown outcome", () => {
  it("freezes the receipt with its key; leaving and coming back (also through another PO) restores it with its PO link; Kirim ulang saves it once", async () => {
    const u = userEvent.setup();
    let po: Po | null = null;
    let po2: Po | null = null;
    const a = await siap("admin@contoh.test", async (x) => { po = await buatPo(x); po2 = await buatPo(x, "5"); penuh(x); });
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksiN, toko, k, muatan) => {
      if (aksiN === "simpan_pembelian" && putus) throw new GalatTransport("putus");
      return asli(aksiN, toko, k, muatan);
    });
    const v = pasang(a, `/po/${po!.id}`);
    await terimaDariDetail(u, po!, "NOTA-U-1");
    await u.click(tombolSimpan());
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    v.unmount();
    // "Terima barang" of another PO: the kept receipt comes first, as it was sent
    pasang(a, `/pembelian/baru?po=${po2!.id}`);
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(await screen.findByText(`PO ${po!.nomor}`)).toBeTruthy();
    expect(qtyBaris(1).value).toBe("3");
    expect(screen.getByLabelText("Nomor nota").matches(":disabled")).toBe(true);
    await waitFor(() => expect(screen.getByTestId("po-baris-1").textContent).toBe("Sisa 3 · Rp 100.000"));
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText(/Pembelian NOTA-U-1 disimpan.*PO INV-PO-2612-001: Selesai\./)).toBeTruthy();
    const panggil = (a.aksiSekali as unknown as { mock: { calls: unknown[][] } }).mock.calls.filter((c) => c[0] === "simpan_pembelian");
    expect(new Set(panggil.map((c) => c[2])).size).toBe(1);
    expect(panggil.every((c) => (c[3] as M).po_id === po!.id)).toBe(true);
    expect(log(a, "simpan_pembelian")).toHaveLength(1);
  });
});

describe("the owner's decision", () => {
  it("on /persetujuan: PO menunggu with supplier, number, total and lines; Setujui with a note, Tolak; the list reads again", async () => {
    const u = userEvent.setup();
    const a = await siap("pemilik@contoh.test", async (x) => {
      penuh(x);
      await x.masuk("admin@contoh.test", "sandi123");
      await buatPo(x, "3");
      await buatPo(x, "1", 50_000);
      await x.masuk("pemilik@contoh.test", "sandi123");
    });
    const [p1, p2] = await a.poMenunggu(CV);
    pasang(a, "/persetujuan");
    const bagian = await screen.findByRole("region", { name: "PO menunggu" });
    expect(within(bagian).getByRole("heading", { name: "PO menunggu" })).toBeTruthy();
    const b1 = within(bagian).getByRole("listitem", { name: `PO ${p1!.nomor}` });
    expect(b1.textContent).toContain("PT Contoh Laminasi");
    expect(b1.textContent).toContain("Rp 333.000");
    expect(b1.textContent).toContain("1 baris");
    expect(b1.textContent).toContain("dari Dewi Admin");
    await u.type(within(b1).getByLabelText("Catatan"), "Oke");
    await u.click(within(b1).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText(`PO ${p1!.nomor} disetujui`)).toBeTruthy();
    await waitFor(() => expect(within(bagian).queryByRole("listitem", { name: `PO ${p1!.nomor}` })).toBeNull());
    const b2 = within(bagian).getByRole("listitem", { name: `PO ${p2!.nomor}` });
    await u.click(within(b2).getByRole("button", { name: "Tolak" }));
    expect(await screen.findByText(`PO ${p2!.nomor} ditolak`)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("region", { name: "PO menunggu" })).toBeNull());
    expect(log(a, "putuskan_po").map((l) => l.muatan)).toEqual([
      { versi: 1, po_id: p1!.id, keputusan: "disetujui", catatan: "Oke" },
      { versi: 1, po_id: p2!.id, keputusan: "ditolak", catatan: null },
    ]);
    expect((await a.detailPo(CV, p1!.id))!.po.status).toBe("disetujui");
    expect((await a.detailPo(CV, p2!.id))!.po.status).toBe("ditolak");
  });

  it("on the detail: Setujui; the admin sees no decision; an unknown outcome is frozen and Periksa finds it stored", async () => {
    const u = userEvent.setup();
    let po: Po | null = null;
    const a = await siap("admin@contoh.test", async (x) => { penuh(x); await x.masuk("admin@contoh.test", "sandi123"); po = await buatPo(x); });
    let v = pasang(a, `/po/${po!.id}`);
    await screen.findByRole("heading", { name: `PO ${po!.nomor}` });
    expect(screen.queryByRole("button", { name: "Setujui" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Terima barang" })).toBeNull();   // waiting: nothing to receive yet
    v.unmount();
    await a.masuk("pemilik@contoh.test", "sandi123");
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksiN, toko, k, muatan) => {
      const j = await asli(aksiN, toko, k, muatan);
      if (aksiN === "putuskan_po") throw new GalatTransport("jawaban hilang");   // it arrived, the answer did not
      return j;
    });
    v = pasang(a, `/po/${po!.id}`);
    const grup = await screen.findByRole("group", { name: `Keputusan PO ${po!.nomor}` });
    await u.click(within(grup).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    v.unmount();
    // back on the page (the PO is decided now, the decision stays frozen until checked)
    pasang(a, `/po/${po!.id}`);
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(`PO ${po!.nomor} disetujui`)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("status-po").textContent).toBe("Disetujui"));
    expect(screen.queryByRole("group", { name: `Keputusan PO ${po!.nomor}` })).toBeNull();
    expect(screen.getByRole("button", { name: "Terima barang" })).toBeTruthy();
    // the resends and the check carried one key; one decision was written
    expect(new Set(log(a, "putuskan_po").map((l) => l.kunci)).size).toBe(1);
    expect(within(screen.getByRole("list", { name: "Riwayat PO" })).getAllByRole("listitem")).toHaveLength(2);
  });
});

describe("the admin's home tiles and the menu", () => {
  it("PO menunggu persetujuan and PO terbuka count every month and link to the list with that status", async () => {
    const u = userEvent.setup();
    const a = await siap("admin@contoh.test", async (x) => {
      penuh(x);
      jam.t = new Date("2026-10-15T03:00:00Z");
      await buatPo(x);                                    // the owner's, October: open
      jam.t = SEKARANG;
      await buatPo(x);                                    // the owner's, December: open
      const selesai = await buatPo(x, "1");
      await aksiOk(x, "simpan_pembelian", muatanTerima(selesai, "NOTA-S", "1", 111_000));   // done: not open
      await x.masuk("admin@contoh.test", "sandi123");
      await buatPo(x);                                    // the admin's: waiting
    });
    pasang(a, "/admin");
    await waitFor(() => expect(screen.getByTestId("ubin-po-menunggu").textContent).toBe("1"));
    await waitFor(() => expect(screen.getByTestId("ubin-po-terbuka").textContent).toBe("2"));
    expect(tautanMenu()).toContain(MENU);
    await u.click(screen.getByRole("link", { name: /PO terbuka/ }));
    const tabel = await screen.findByRole("table", { name: "Daftar PO" });
    await waitFor(() => expect(within(tabel).getAllByRole("row")).toHaveLength(3));
    expect((screen.getByLabelText("Status") as HTMLSelectElement).value).toBe("disetujui");
    expect(screen.getByRole("button", { name: /Semua bulan/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(tabel).getAllByText("Disetujui")).toHaveLength(2);
  });

  it("no PO tiles where admin_penuh is off; the senior has no menu item (spec 8.4: the owner and the admin)", async () => {
    const a = await siap("admin@contoh.test");
    const v = pasang(a, "/admin");
    expect(await screen.findByText("Di toko ini admin hanya mengurus gaji karyawan.")).toBeTruthy();
    expect(screen.queryByTestId("ubin-po-menunggu")).toBeNull();
    v.unmount();
    const s = await siap("senior@contoh.test", (x) => x.aturPembelianOlehSenior(CV, true));
    pasang(s, "/pembelian");
    await waitFor(() => expect(tautanMenu()).toContain("Pembelian"));
    expect(tautanMenu()).not.toContain(MENU);
  });
});

describe("formDariPo and bedaPo", () => {
  const detail = (sisa: string[]): PoDetail => ({
    po: { id: "po-1", supplierId: "s-1", hargaTermasukPpn: true, status: "disetujui" } as PoDetail["po"],
    kop: { namaNota: "Toko", alamat: null, telepon: null, npwp: null },
    baris: sisa.map((s, i) => ({
      id: `pb-${i}`, poId: "po-1", urutan: i + 1, barangId: `b-${i}`, kode: `K${i}`, nama: `Barang ${i}`, satuanDasar: "lembar", satuanJualId: `sj-${i}`,
      satuan: "dus", isi: "2.000", isiSekarang: "2.000", qty: "5.000", qtyDasar: "10.000", hargaSatuan: 1000, jumlah: 5000, qtyDiterima: "0.000", qtyDasarDiterima: "0.000",
      qtySisa: s, qtyDasarSisa: String(Number(s) * 2),
    })),
  });

  it("formDariPo takes the open lines only, in the PO's unit and price, linked, with the PO's supplier and price basis", () => {
    const f = formDariPo(detail(["2.500", "0.000"]), "2026-12-07");
    expect(f).toMatchObject({ supplierId: "s-1", hargaTermasukPpn: true, poId: "po-1", nomorNota: "", tanggalNota: "2026-12-07", caraBayar: "tempo", bayar: null });
    expect(f.baris.map((b) => [b.poBarisId, b.qty, b.qtyTeks, b.harga, b.satuanJualId])).toEqual([["pb-0", "2.5", "2,5", 1000, "sj-0"]]);
  });

  it("bedaPo: base quantities summed per PO line (qty x isi), a price above, an unlinked line, money attached", () => {
    const d = detail(["2.500"]);
    const f = formDariPo(d, "2026-12-07");
    expect(bedaPo(f, d).cocok).toBe(true);
    const dua = { ...f, baris: [{ ...f.baris[0]!, qty: "1.5" }, { ...f.baris[0]!, kunci: "x", qty: "1.5" }] };
    expect(bedaPo(dua, d).baris.map((x) => x.beda)).toEqual([["qty"], ["qty"]]);   // 3 + 3 base > 5 open
    expect(bedaPo({ ...dua, baris: [dua.baris[0]!, { ...dua.baris[1]!, qty: "1" }] }, d).cocok).toBe(true);   // 3 + 2 base = 5 open
    expect(bedaPo({ ...f, baris: [dua.baris[0]!] }, d).cocok).toBe(true);                // 3 base <= 5 open
    expect(bedaPo({ ...f, baris: [{ ...f.baris[0]!, harga: 1001 }] }, d).baris[0]!.beda).toEqual(["harga"]);
    expect(bedaPo({ ...f, baris: [{ ...f.baris[0]!, poBarisId: null }] }, d).baris[0]).toEqual({ po: null, beda: ["tidak_di_po"] });
    expect(bedaPo({ ...f, kasTunai: [{ mutasiUangId: "m", jumlah: 1 }] }, d)).toMatchObject({ kasTunai: true, cocok: false });
    expect(bedaPo({ ...f, bayar: { tempat: "rekening", jumlah: 1, referensi: "" } }, d)).toMatchObject({ bayar: true, cocok: false });
  });

  it("[rev 3.50] (decision 364) bedaPo compares base quantities exactly (no truncation), and follows decisions 359-361", () => {
    const pecahan = (isi: string, isiSekarang: string, sisaDasar: string): PoDetail => {
      const d = detail(["1.000"]);
      return { ...d, po: { ...d.po, tanggal: "2026-12-07", supplierPkp: true },
        baris: [{ ...d.baris[0]!, isi, isiSekarang, qtyDasarSisa: sisaDasar }] };
    };
    // 0.333 x 2.5 = 0.8325 base, more than the 0.832 open (the database compares qty x isi exactly)
    const d = pecahan("2.500", "2.500", "0.832");
    const f = formDariPo(d, "2026-12-07");
    const q = { ...f, baris: [{ ...f.baris[0]!, qty: "0.333" }] };
    expect(bedaPo(q, d, true).baris[0]!.beda).toEqual(["qty"]);
    const ok = { ...q, baris: [{ ...q.baris[0]!, qty: "0.332" }] };
    expect(bedaPo(ok, d, true).cocok).toBe(true);
    // decision 360: the form line is in the unit's isi now; another isi than the PO line's is a difference
    const d2 = pecahan("2.000", "3.000", "10.000");
    const f2 = formDariPo(d2, "2026-12-07");
    expect(f2.baris[0]!.isi).toBe("3.000");
    expect(bedaPo(f2, d2, true)).toMatchObject({ cocok: false, baris: [{ beda: ["isi"] }] });
    // decision 359: the supplier's PKP now other than at the PO (unknown: not shown, the database asks it first)
    expect(bedaPo(ok, d, false)).toMatchObject({ supplierPkp: true, cocok: false });
    expect(bedaPo(ok, d, null)).toMatchObject({ supplierPkp: false, cocok: true });
    // decision 361: a nota dated before the PO
    expect(bedaPo({ ...ok, tanggalNota: "2026-12-06" }, d, true)).toMatchObject({ tanggalNota: true, cocok: false });
    expect(bedaPo({ ...ok, tanggalNota: "2026-12-07" }, d, true)).toMatchObject({ tanggalNota: false, cocok: true });
    expect([LABEL_BEDA.isi, LABEL_BEDA.supplier_pkp, LABEL_BEDA.tanggal_nota]).toEqual(["Isi satuan berubah", "Status PKP supplier berubah", "Tanggal nota sebelum PO"]);
  });

  it("[rev 3.50] (decision 369) bedaPo: an empty date is not a difference; a receipt dated before the PO is (decision 368)", () => {
    const d0 = detail(["1.000"]);
    const d: PoDetail = { ...d0, po: { ...d0.po, tanggal: "2026-12-07", supplierPkp: true } };
    const f = formDariPo(d, "2026-12-07");
    expect(bedaPo(f, d, true)).toMatchObject({ tanggalNota: false, tanggalTerima: false, cocok: true });
    expect(bedaPo({ ...f, tanggalNota: "" }, d, true)).toMatchObject({ tanggalNota: false, cocok: true });
    expect(bedaPo({ ...f, tanggalTerima: "" }, d, true)).toMatchObject({ tanggalTerima: false, cocok: true });
    expect(bedaPo({ ...f, tanggalTerima: "2026-12-06" }, d, true)).toMatchObject({ tanggalNota: false, tanggalTerima: true, cocok: false });
    expect(bedaPo({ ...f, tanggalTerima: "2026-12-07" }, d, true)).toMatchObject({ tanggalTerima: false, cocok: true });
    expect(LABEL_BEDA.tanggal_terima).toBe("Tanggal terima sebelum PO");
  });
});

describe("[rev 3.50] the fake's step 9a and Koreksi follow the review fixes (decisions 359-362)", () => {
  type PoPenuh = Po & { supplier_pkp: boolean; tanggal: string; baris: (Po["baris"][number] & { isi: string })[] };
  const tolakan = async (a: AdapterPalsu, aksiN: string, m: M) => {
    const j = await a.aksiSekali(aksiN, CV, kunciBaru(), m);
    return [j.kode, j.rincian];
  };
  /** The owner's Koreksi of `pembelian` with `pengganti`, approved at the till for exactly it. */
  async function koreksi(a: AdapterPalsu, pembelian: string, m: M) {
    const { versi: _v, bayar: _b, ...pengganti } = m;
    const r = await aksiOk(a, "minta_persetujuan", { versi: 1, jenis_aksi: "koreksi_pembelian", rujukan_id: pembelian, alasan: "Uji", rincian: { pengganti } });
    const pid = (r.permintaan_persetujuan as { id: string }).id;
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null,
      penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    return a.aksiSekali("koreksi_pembelian", CV, kunciBaru(), { versi: 1, pembelian_id: pembelian, alasan: "Qty salah", persetujuan_id: pid, pengganti });
  }

  it("F1: the supplier's PKP at the PO is kept; a receipt after the supplier's PKP changed is a difference (supplier_pkp)", async () => {
    let po!: PoPenuh;
    const a = await siap("admin@contoh.test", async (x) => {
      po = (await buatPo(x)) as PoPenuh;
      await aksiOk(x, "simpan_supplier", { versi: 1, supplier: { id: LAMINASI, pkp: false } });
      penuh(x);
    });
    expect(po.supplier_pkp).toBe(true);
    expect((await a.detailPo(CV, po.id))!.po.supplierPkp).toBe(true);
    expect(await tolakan(a, "simpan_pembelian", muatanTerima(po, "NOTA-F1", "1", 100_000)))
      .toEqual(["PO_TIDAK_COCOK", { kolom: "supplier_pkp", baris: null, po_id: po.id, perlu_persetujuan: true }]);
  });

  it("F2: the PO line keeps its unit's isi; a receipt after the isi changed is a difference (isi); Diterima and Sisa in the PO's unit", async () => {
    let po!: PoPenuh;
    const a = await siap("pemilik@contoh.test", async (x) => {
      const s = await satuanDari(x, CV, "HPL-0001");
      const d = await aksiOk(x, "simpan_barang", { versi: 1, barang: { id: s.barangId }, satuan: [{ id: null, satuan: "pak", isi: "10" }] });
      const pak = (d.satuan as { id: string; satuan: string }[]).find((u) => u.satuan === "pak")!;
      po = (await aksiOk(x, "simpan_po", { versi: 1, supplier_id: LAMINASI, harga_termasuk_ppn: false, catatan: null,
        baris: [{ barang_id: s.barangId, satuan_jual_id: pak.id, qty: "2", harga_satuan: 900_000 }] })).pesanan_pembelian as PoPenuh;
      await aksiOk(x, "simpan_barang", { versi: 1, barang: { id: s.barangId }, satuan: [{ id: pak.id, satuan: "pak", isi: "5" }] });
      penuh(x);
    });
    expect(po.baris[0]!.isi).toBe("10.000");
    const m = (qty: string, nomor: string, total: number): M => {
      const x = muatanTerima(po, nomor, qty, total);
      return { ...x, baris: (x.baris as M[]).map((b) => ({ ...b, harga_satuan: 900_000 })) };
    };
    await a.masuk("admin@contoh.test", "sandi123");
    expect(await tolakan(a, "simpan_pembelian", m("4", "NOTA-F2", 3_996_000)))
      .toEqual(["PO_TIDAK_COCOK", { kolom: "isi", baris: 1, po_id: po.id, perlu_persetujuan: true }]);
    await a.masuk("pemilik@contoh.test", "sandi123");
    const d = await aksiOk(a, "simpan_pembelian", m("2", "NOTA-F2B", 1_998_000));
    expect(d.po).toMatchObject({ status: "disetujui", cocok: false });
    const b = (await a.detailPo(CV, po.id))!.baris[0]!;
    expect([b.isi, b.isiSekarang, b.qtyDiterima, b.qtySisa, b.qtyDasarDiterima, b.qtyDasarSisa]).toEqual(["10.000", "5.000", "1.000", "1.000", "10.000", "10.000"]);
  });

  it("F3: a nota dated before the PO is a difference (tanggal_nota)", async () => {
    let po!: PoPenuh;
    const a = await siap("admin@contoh.test", async (x) => { po = (await buatPo(x)) as PoPenuh; penuh(x); });
    expect(po.tanggal).toBe("2026-12-07");
    expect(await tolakan(a, "simpan_pembelian", { ...muatanTerima(po, "NOTA-F3", "1", 111_000), tanggal_nota: "2026-12-06" }))
      .toEqual(["PO_TIDAK_COCOK", { kolom: "tanggal_nota", baris: null, po_id: po.id, perlu_persetujuan: true }]);
  });

  it("F4: a Koreksi keeps the PO link (dropping, adding or unlinking refused); keeping it counts once; a closed PO is a difference", async () => {
    const a = await siap("pemilik@contoh.test");
    const po = await buatPo(a);
    const d = await aksiOk(a, "simpan_pembelian", muatanTerima(po, "NOTA-F4", "3", 333_000));
    const lama = (d.pembelian as { id: string }).id;
    const tanpa = { ...muatanTerima(po, "NOTA-F4", "3", 333_000), po_id: null, baris: [{ ...(muatanTerima(po, "x", "3", 0).baris as M[])[0], po_baris_id: null }] };
    const j1 = await koreksi(a, lama, tanpa);
    expect([j1.kode, j1.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_id" }]);
    const lepas = { ...muatanTerima(po, "NOTA-F4", "3", 333_000), baris: [{ ...(muatanTerima(po, "x", "3", 0).baris as M[])[0], po_baris_id: null }] };
    const j2 = await koreksi(a, lama, lepas);
    expect([j2.kode, j2.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: po.baris[0]!.id, diterima_sebelum: "3",
      diterima_sesudah: "0" }]);
    // keeping the link: counted once, still Selesai
    const j3 = await koreksi(a, lama, muatanTerima(po, "NOTA-F4", "3", 333_000));
    expect(j3.ok, JSON.stringify([j3.kode, j3.rincian])).toBe(true);
    expect((j3.data as { pembelian_baru: { po: M } }).pembelian_baru.po).toMatchObject({ status: "selesai", cocok: true });
    expect((await a.detailPo(CV, po.id))!.baris[0]!.qtyDiterima).toBe("3.000");
    // a purchase without a PO is not linked by a Koreksi
    const po2 = await buatPo(a);
    const bebas = await aksiOk(a, "simpan_pembelian", { ...muatanTerima(po2, "NOTA-F4C", "1", 111_000), po_id: null,
      baris: [{ ...(muatanTerima(po2, "x", "1", 0).baris as M[])[0], po_baris_id: null }] });
    const j4 = await koreksi(a, (bebas.pembelian as { id: string }).id, muatanTerima(po2, "NOTA-F4C", "1", 111_000));
    expect([j4.kode, j4.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_id" }]);
    // a closed PO: the Koreksi keeps the link, a difference
    const po3 = await buatPo(a);
    const d3 = await aksiOk(a, "simpan_pembelian", muatanTerima(po3, "NOTA-F4D", "1", 111_000));
    await aksiOk(a, "tutup_po", { versi: 1, po_id: po3.id, alasan: "Cukup" });
    const j5 = await koreksi(a, (d3.pembelian as { id: string }).id, muatanTerima(po3, "NOTA-F4D", "2", 222_000));
    expect(j5.ok, JSON.stringify([j5.kode, j5.rincian])).toBe(true);
    expect((j5.data as { pembelian_baru: { po: M } }).pembelian_baru.po).toMatchObject({ status: "ditutup", cocok: false });
  });

  it("[rev 3.50] (decision 371) G1: a Koreksi never lowers the PO's received quantity (1 linked + 2 unlinked of 3, and 3 -> 2 linked, refused)", async () => {
    const a = await siap("pemilik@contoh.test");
    const po = await buatPo(a);
    const d = await aksiOk(a, "simpan_pembelian", muatanTerima(po, "NOTA-G1", "3", 333_000));
    const lama = (d.pembelian as { id: string }).id;
    const b0 = (muatanTerima(po, "x", "1", 0).baris as M[])[0]!;
    const pecah = { ...muatanTerima(po, "NOTA-G1", "1", 333_000), baris: [b0, { ...b0, qty: "2", po_baris_id: null }] };
    const j1 = await koreksi(a, lama, pecah);
    // [rev 3.50] (decision 371) the PO line whose received quantity would fall, with it before and after
    expect([j1.kode, j1.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: po.baris[0]!.id, diterima_sebelum: "3",
      diterima_sesudah: "1" }]);
    expect((await a.detailPo(CV, po.id))!.baris[0]!.qtyDiterima).toBe("3.000");
    // holding less, all linked: refused too (cancel and enter again instead)
    const j2 = await koreksi(a, lama, muatanTerima(po, "NOTA-G1", "2", 222_000));
    expect([j2.kode, j2.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: po.baris[0]!.id, diterima_sebelum: "3",
      diterima_sesudah: "2" }]);
    expect((await a.detailPo(CV, po.id))!.baris[0]!.qtySisa).toBe("0.000");
  });

  it("[rev 3.50] (decision 367) G2: a unit change in a Koreksi keeps the link across units; unlinked refused; outside a Koreksi another unit is refused", async () => {
    let po!: PoPenuh;
    let pak!: string;
    const a = await siap("pemilik@contoh.test", async (x) => {
      const s = await satuanDari(x, CV, "HPL-0001");
      const d = await aksiOk(x, "simpan_barang", { versi: 1, barang: { id: s.barangId }, satuan: [{ id: null, satuan: "pak", isi: "10" }] });
      pak = (d.satuan as { id: string; satuan: string }[]).find((u) => u.satuan === "pak")!.id;
      po = (await buatPo(x, "10")) as PoPenuh;
    });
    expect(po.baris[0]!.isi).toBe("1.000");
    const d = await aksiOk(a, "simpan_pembelian", muatanTerima(po, "NOTA-G2", "10", 1_110_000));
    expect((d.po as M).status).toBe("selesai");
    const lama = (d.pembelian as { id: string }).id;
    const satuPak = (pb: string | null, nomor = "NOTA-G2"): M => {
      const m = muatanTerima(po, nomor, "1", 1_110_000);
      return { ...m, baris: [{ ...(m.baris as M[])[0], satuan_jual_id: pak, harga_satuan: 1_000_000, po_baris_id: pb }] };
    };
    const j1 = await koreksi(a, lama, satuPak(null));
    expect([j1.kode, j1.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: po.baris[0]!.id, diterima_sebelum: "10",
      diterima_sesudah: "0" }]);
    const j2 = await koreksi(a, lama, satuPak(po.baris[0]!.id));
    expect(j2.ok, JSON.stringify([j2.kode, j2.rincian])).toBe(true);
    expect((j2.data as { pembelian_baru: { po: M } }).pembelian_baru.po).toMatchObject({ status: "selesai", cocok: false });
    const b = (await a.detailPo(CV, po.id))!.baris[0]!;
    expect([b.qtyDiterima, b.qtySisa]).toEqual(["10.000", "0.000"]);
    // outside a Koreksi another unit stays a refusal
    const po2 = (await buatPo(a, "10")) as PoPenuh;
    const m = muatanTerima(po2, "NOTA-G2B", "1", 1_110_000);
    expect(await tolakan(a, "simpan_pembelian", { ...m, baris: [{ ...(m.baris as M[])[0], satuan_jual_id: pak, harga_satuan: 1_000_000 }] }))
      .toEqual(["PO_TIDAK_COCOK", { kolom: "po_baris_id", baris: 1, po_id: po2.id }]);
  });

  /** The owner's approved PO of HPL-0001 with `baris` ([satuan_jual_id, qty, harga]) in that order. */
  async function poDua(a: AdapterPalsu, baris: [string, string, number][]): Promise<Po> {
    const s = await satuanDari(a, CV, "HPL-0001");
    return (await aksiOk(a, "simpan_po", { versi: 1, supplier_id: LAMINASI, harga_termasuk_ppn: false, catatan: null,
      baris: baris.map(([sj, qty, harga]) => ({ barang_id: s.barangId, satuan_jual_id: sj, qty, harga_satuan: harga })) })).pesanan_pembelian as Po;
  }
  /** A receipt of `po` with `baris` ([po_baris_id, satuan_jual_id, qty, harga]) and its total_tampil. */
  function terimaBaris(po: Po, nomor: string, total: number, baris: [string | null, string, string, number][]): M {
    const m = muatanTerima(po, nomor, "1", total);
    return { ...m, baris: baris.map(([pb, sj, qty, harga]) => ({ barang_id: po.baris[0]!.barang_id, satuan_jual_id: sj, qty, harga_satuan: harga, po_baris_id: pb })) };
  }

  it("[rev 3.50] (decision 370) (1) two PO lines of one item, A3+B3 received: a Koreksi to A 6 linked would open B: refused {po_baris_id: B}", async () => {
    const a = await siap("pemilik@contoh.test");
    const lembar = (await satuanDari(a, CV, "HPL-0001")).satuanJualId;
    const po = await poDua(a, [[lembar, "3", 100_000], [lembar, "3", 100_000]]);
    const [pA, pB] = po.baris.map((b) => b.id);
    const d = await aksiOk(a, "simpan_pembelian", terimaBaris(po, "NOTA-H1", 666_000, [[pA!, lembar, "3", 100_000], [pB!, lembar, "3", 100_000]]));
    expect((d.po as M).status).toBe("selesai");
    const lama = (d.pembelian as { id: string }).id;
    const j1 = await koreksi(a, lama, terimaBaris(po, "NOTA-H1", 666_000, [[pA!, lembar, "6", 100_000]]));
    expect([j1.kode, j1.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: pB, diterima_sebelum: "3", diterima_sesudah: "0" }]);
    const det = (await a.detailPo(CV, po.id))!;
    expect([det.po.status, det.baris.map((b) => b.qtySisa)]).toEqual(["selesai", ["0.000", "0.000"]]);
    // the same links at another price pass
    const j2 = await koreksi(a, lama, terimaBaris(po, "NOTA-H1", 632_700, [[pA!, lembar, "3", 95_000], [pB!, lembar, "3", 95_000]]));
    expect(j2.ok, JSON.stringify([j2.kode, j2.rincian])).toBe(true);
  });

  it("[rev 3.50] (decision 370) (2) across units: PO [10 lembar A, 1 pak B] received; a Koreksi to 2 pak cross-linked to A would open B: refused {po_baris_id: B}", async () => {
    let pak = "";
    const a = await siap("pemilik@contoh.test", async (x) => {
      const s = await satuanDari(x, CV, "HPL-0001");
      const d = await aksiOk(x, "simpan_barang", { versi: 1, barang: { id: s.barangId }, satuan: [{ id: null, satuan: "pak", isi: "10" }] });
      pak = (d.satuan as { id: string; satuan: string }[]).find((u) => u.satuan === "pak")!.id;
    });
    const lembar = (await satuanDari(a, CV, "HPL-0001")).satuanJualId;
    const po = await poDua(a, [[lembar, "10", 100_000], [pak, "1", 1_000_000]]);
    const [pA, pB] = po.baris.map((b) => b.id);
    const d = await aksiOk(a, "simpan_pembelian", terimaBaris(po, "NOTA-H2", 2_220_000, [[pA!, lembar, "10", 100_000], [pB!, pak, "1", 1_000_000]]));
    expect((d.po as M).status).toBe("selesai");
    const j1 = await koreksi(a, (d.pembelian as { id: string }).id, terimaBaris(po, "NOTA-H2", 2_220_000, [[pA!, pak, "2", 1_000_000]]));
    expect([j1.kode, j1.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: pB, diterima_sebelum: "10", diterima_sesudah: "0" }]);
    expect((await a.detailPo(CV, po.id))!.po.status).toBe("selesai");
  });

  /** The PO's first line linked with `linked`, plus `lepas` of the same item unlinked (none when null). */
  function linkedLepas(po: Po, nomor: string, total: number, linked: string, lepas: string | null): M {
    const m = muatanTerima(po, nomor, linked, total);
    const b0 = (m.baris as M[])[0]!;
    return { ...m, baris: lepas === null ? [b0] : [b0, { ...b0, qty: lepas, po_baris_id: null }] };
  }

  it("[rev 3.50] (decision 371) A: two Koreksis in a row (3 linked -> 3 linked + 2 unlinked -> 1 linked + 2 unlinked): the second is refused", async () => {
    const a = await siap("pemilik@contoh.test", (x) => penuh(x));
    const po = await buatPo(a);
    const d = await aksiOk(a, "simpan_pembelian", muatanTerima(po, "NOTA-A371", "3", 333_000));
    const j1 = await koreksi(a, (d.pembelian as { id: string }).id, linkedLepas(po, "NOTA-A371", 555_000, "3", "2"));
    expect(j1.ok, JSON.stringify([j1.kode, j1.rincian])).toBe(true);
    const kedua = (j1.data as { pembelian_baru: { pembelian: { id: string } } }).pembelian_baru.pembelian.id;
    const j2 = await koreksi(a, kedua, linkedLepas(po, "NOTA-A371", 333_000, "1", "2"));
    expect([j2.kode, j2.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: po.baris[0]!.id, diterima_sebelum: "3",
      diterima_sesudah: "1" }]);
    const det = (await a.detailPo(CV, po.id))!;
    expect([det.po.status, det.baris[0]!.qtyDiterima]).toEqual(["selesai", "3.000"]);
    await a.masuk("admin@contoh.test", "sandi123");
    expect(await tolakan(a, "simpan_pembelian", muatanTerima(po, "NOTA-A371B", "2", 222_000)))
      .toEqual(["PO_TIDAK_TERBUKA", { po_id: po.id, status: "selesai" }]);
  });

  it("[rev 3.50] (decision 371) B: the owner's purchase of 3 linked + 2 unlinked -> 1 linked + 2 unlinked: refused", async () => {
    const a = await siap("pemilik@contoh.test", (x) => penuh(x));
    const po = await buatPo(a);
    const d = await aksiOk(a, "simpan_pembelian", linkedLepas(po, "NOTA-B371", 555_000, "3", "2"));
    expect(d.po).toMatchObject({ status: "selesai", cocok: false });
    const j = await koreksi(a, (d.pembelian as { id: string }).id, linkedLepas(po, "NOTA-B371", 333_000, "1", "2"));
    expect([j.kode, j.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: po.baris[0]!.id, diterima_sebelum: "3",
      diterima_sesudah: "1" }]);
    await a.masuk("admin@contoh.test", "sandi123");
    expect(await tolakan(a, "simpan_pembelian", muatanTerima(po, "NOTA-B371B", "2", 222_000)))
      .toEqual(["PO_TIDAK_TERBUKA", { po_id: po.id, status: "selesai" }]);
  });

  it("[rev 3.50] (decision 371) C: to lower 3 -> 2 the Koreksi is refused; batalkan_pembelian then the admin's new receipt of 2 matches", async () => {
    const a = await siap("pemilik@contoh.test", (x) => penuh(x));
    const po = await buatPo(a);
    const lama = ((await aksiOk(a, "simpan_pembelian", muatanTerima(po, "NOTA-C371", "3", 333_000))).pembelian as { id: string }).id;
    const j = await koreksi(a, lama, muatanTerima(po, "NOTA-C371", "2", 222_000));
    expect([j.kode, j.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: po.baris[0]!.id, diterima_sebelum: "3",
      diterima_sesudah: "2" }]);
    const r = await aksiOk(a, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", rujukan_id: lama, alasan: "Qty salah", rincian: {} });
    const pid = (r.permintaan_persetujuan as { id: string }).id;
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null,
      penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    await aksiOk(a, "batalkan_pembelian", { versi: 1, pembelian_id: lama, alasan: "Qty salah", persetujuan_id: pid });
    expect((await a.detailPo(CV, po.id))!.baris[0]!.qtySisa).toBe("3.000");
    await a.masuk("admin@contoh.test", "sandi123");
    const d2 = await aksiOk(a, "simpan_pembelian", muatanTerima(po, "NOTA-C371", "2", 222_000));
    expect(d2.po).toMatchObject({ id: po.id, status: "disetujui", cocok: true });
    expect((await a.detailPo(CV, po.id))!.baris[0]!.qtySisa).toBe("1.000");
  });

  it("[rev 3.50] (decision 371) D: an over-received line (1 + 3 of 3): unlinking the 1 lowers what the line received (4 -> 3): refused; cancelling the 3 leaves 2 open", async () => {
    const a = await siap("pemilik@contoh.test", (x) => penuh(x));
    const po = await buatPo(a);
    const e1 = ((await aksiOk(a, "simpan_pembelian", muatanTerima(po, "NOTA-D371", "1", 111_000))).pembelian as { id: string }).id;
    const e2 = ((await aksiOk(a, "simpan_pembelian", muatanTerima(po, "NOTA-D371B", "3", 333_000))).pembelian as { id: string }).id;
    // the open quantity stays 0 either way; the received quantity falls 4 -> 3
    const lepas = muatanTerima(po, "NOTA-D371", "1", 111_000);
    const j1 = await koreksi(a, e1, { ...lepas, baris: [{ ...(lepas.baris as M[])[0], po_baris_id: null }] });
    expect([j1.kode, j1.rincian]).toEqual(["MUATAN_TIDAK_VALID", { kolom: "pengganti.po_baris_id", po_baris_id: po.baris[0]!.id, diterima_sebelum: "4",
      diterima_sesudah: "3" }]);
    expect((await a.detailPo(CV, po.id))!.baris[0]!.qtyDiterima).toBe("4.000");
    const r = await aksiOk(a, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", rujukan_id: e2, alasan: "Qty salah", rincian: {} });
    const pid = (r.permintaan_persetujuan as { id: string }).id;
    await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null,
      penyetuju_uid: "uid-pemilik-1", pin: "222222" });
    await aksiOk(a, "batalkan_pembelian", { versi: 1, pembelian_id: e2, alasan: "Qty salah", persetujuan_id: pid });
    expect((await a.detailPo(CV, po.id))!.baris[0]!.qtySisa).toBe("2.000");
    await a.masuk("admin@contoh.test", "sandi123");
    expect(await tolakan(a, "simpan_pembelian", muatanTerima(po, "NOTA-D371C", "3", 333_000)))
      .toEqual(["PO_TIDAK_COCOK", { kolom: "qty", baris: 1, po_id: po.id, perlu_persetujuan: true }]);
  });

  it("[rev 3.50] (decision 368) G3: a receipt dated before the PO is a difference (tanggal_terima, after tanggal_nota)", async () => {
    let po!: PoPenuh;
    const a = await siap("admin@contoh.test", async (x) => { po = (await buatPo(x)) as PoPenuh; penuh(x); });
    expect(await tolakan(a, "simpan_pembelian", { ...muatanTerima(po, "NOTA-G3", "1", 111_000), tanggal_terima: "2026-12-06" }))
      .toEqual(["PO_TIDAK_COCOK", { kolom: "tanggal_terima", baris: null, po_id: po.id, perlu_persetujuan: true }]);
    expect(await tolakan(a, "simpan_pembelian", { ...muatanTerima(po, "NOTA-G3", "1", 111_000), tanggal_nota: "2026-12-06", tanggal_terima: "2026-12-06" }))
      .toEqual(["PO_TIDAK_COCOK", { kolom: "tanggal_nota", baris: null, po_id: po.id, perlu_persetujuan: true }]);
  });
});

describe("[rev 3.50] (decision 363) the Koreksi screen keeps the PO link", () => {
  it("the owner's Koreksi with no change of a PO received in full sends po_id and po_baris_id; the PO stays Selesai and takes no further receipt", async () => {
    const u = userEvent.setup();
    let po!: Po;
    let lama = "";
    const a = await siap("pemilik@contoh.test", async (x) => {
      po = await buatPo(x);
      lama = ((await aksiOk(x, "simpan_pembelian", muatanTerima(po, "NOTA-K1", "3", 333_000))).pembelian as { id: string }).id;
      penuh(x);
    });
    const detail = await a.pembelianById(CV, lama);
    expect(detail!.poId).toBe(po.id);
    expect(detail!.baris.map((b) => b.poBarisId)).toEqual([po.baris[0]!.id]);
    pasang(a, `/pembelian/${lama}/koreksi`);
    await screen.findByRole("button", { name: /^Simpan koreksi/ });
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah ketik");
    await u.click(screen.getByRole("button", { name: /^Simpan koreksi/ }));
    await setujuiDenganPin(u);
    expect(await screen.findByText(/Pembelian NOTA-K1 disimpan/)).toBeTruthy();
    const pg = log(a, "koreksi_pembelian").at(-1)!.muatan.pengganti as M;
    expect(pg.po_id).toBe(po.id);
    expect((pg.baris as M[]).map((b) => b.po_baris_id)).toEqual([po.baris[0]!.id]);
    const d = (await a.detailPo(CV, po.id))!;
    expect([d.po.status, d.baris[0]!.qtyDiterima]).toEqual(["selesai", "3.000"]);
    await a.masuk("admin@contoh.test", "sandi123");
    const j = await a.aksiSekali("simpan_pembelian", CV, kunciBaru(), muatanTerima(po, "NOTA-K2", "1", 111_000));
    expect([j.kode, j.rincian]).toEqual(["PO_TIDAK_TERBUKA", { po_id: po.id, status: "selesai" }]);
  });

  it("[rev 3.50] (decision 369) the price basis of a PO purchase cannot be changed in its Koreksi (the PO's basis is kept)", async () => {
    let po!: Po;
    let lama = "";
    const a = await siap("pemilik@contoh.test", async (x) => {
      po = await buatPo(x);
      lama = ((await aksiOk(x, "simpan_pembelian", muatanTerima(po, "NOTA-K3", "1", 111_000))).pembelian as { id: string }).id;
    });
    pasang(a, `/pembelian/${lama}/koreksi`);
    await screen.findByRole("button", { name: /^Simpan koreksi/ });
    const ppn = screen.getByLabelText("Harga termasuk PPN") as HTMLInputElement;
    expect([ppn.checked, ppn.disabled]).toEqual([false, true]);
  });

  /** The owner's PO of 10 lembar of HPL-0001 (which also has a pak of 10), received in full; the pak's id and the old purchase. */
  async function diterimaPenuh(nomor: string): Promise<{ a: AdapterPalsu; po: Po; lama: string }> {
    let po!: Po;
    let lama = "";
    const a = await siap("pemilik@contoh.test", async (x) => {
      const s = await satuanDari(x, CV, "HPL-0001");
      await aksiOk(x, "simpan_barang", { versi: 1, barang: { id: s.barangId }, satuan: [{ id: null, satuan: "pak", isi: "10" }] });
      po = await buatPo(x, "10");
      lama = ((await aksiOk(x, "simpan_pembelian", muatanTerima(po, nomor, "10", 1_110_000))).pembelian as { id: string }).id;
    });
    return { a, po, lama };
  }
  async function tambahBarang(u: U, pilihan: RegExp) {
    await u.type(screen.getByLabelText("Cari barang"), "HPL-0001");
    await u.click(await within(await screen.findByRole("list", { name: "Pilihan barang" })).findByRole("button", { name: pilihan }));
  }

  it("[rev 3.50] (decision 369) a Koreksi that removes the linked line and adds the item again (here in another unit) keeps its PO line", async () => {
    const u = userEvent.setup();
    const { a, po, lama } = await diterimaPenuh("NOTA-K4");
    pasang(a, `/pembelian/${lama}/koreksi`);
    await screen.findByRole("button", { name: /^Simpan koreksi/ });
    await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
    await tambahBarang(u, /^HPL-0001 · .* · pak /);
    await u.type(screen.getByLabelText("Harga baris 1"), "1000000");
    await u.type(screen.getByLabelText("Alasan koreksi"), "satuan salah");
    await u.click(screen.getByRole("button", { name: /^Simpan koreksi/ }));
    await setujuiDenganPin(u);
    expect(await screen.findByText(/Pembelian NOTA-K4 disimpan/)).toBeTruthy();
    const pg = log(a, "koreksi_pembelian").at(-1)!.muatan.pengganti as M;
    expect((pg.baris as M[]).map((b) => [b.qty, b.po_baris_id])).toEqual([["1", po.baris[0]!.id]]);
    const b = (await a.detailPo(CV, po.id))!.baris[0]!;
    expect([b.qtyDiterima, b.qtySisa]).toEqual(["10.000", "0.000"]);
  });

  const PESAN_SISA_PO = "Koreksi tidak boleh mengurangi jumlah yang tercatat diterima dari PO. Untuk menguranginya, batalkan pembelian ini lalu input ulang.";

  it("[rev 3.50] (decision 371) a Koreksi that holds the item mostly unlinked: the refusal is one form-level message, on no line", async () => {
    const u = userEvent.setup();
    const { a, lama } = await diterimaPenuh("NOTA-K5");
    pasang(a, `/pembelian/${lama}/koreksi`);
    await screen.findByRole("button", { name: /^Simpan koreksi/ });
    await gantiQty(u, 1, "7");
    await tambahBarang(u, /^HPL-0001 · .* · lembar$/);
    await gantiQty(u, 2, "2");
    await u.type(screen.getByLabelText("Harga baris 2"), "100000");
    await u.type(screen.getByLabelText("Alasan koreksi"), "qty salah");
    await u.click(screen.getByRole("button", { name: /^Simpan koreksi/ }));
    await setujuiDenganPin(u);
    const tolak = await screen.findByRole("alert");
    await waitFor(() => expect(within(tolak).getByText(PESAN_SISA_PO)).toBeTruthy());
    expect(screen.queryByText("Baris ini harus tetap terkait ke PO.")).toBeNull();
    expect(screen.queryByText(/Pembelian NOTA-K5 disimpan/)).toBeNull();
  });

  it("[rev 3.50] (decision 371) a Koreksi that lowers the quantity received from the PO (10 -> 7) is refused with the form-level message", async () => {
    const u = userEvent.setup();
    const { a, po, lama } = await diterimaPenuh("NOTA-K7");
    pasang(a, `/pembelian/${lama}/koreksi`);
    await screen.findByRole("button", { name: /^Simpan koreksi/ });
    await gantiQty(u, 1, "7");
    await u.type(screen.getByLabelText("Alasan koreksi"), "qty salah");
    await u.click(screen.getByRole("button", { name: /^Simpan koreksi/ }));
    await setujuiDenganPin(u);
    const tolak = await screen.findByRole("alert");
    await waitFor(() => expect(within(tolak).getByText(PESAN_SISA_PO)).toBeTruthy());
    expect(within(tolak).getByText("MUATAN_TIDAK_VALID")).toBeTruthy();
    expect(screen.queryByText(/Pembelian NOTA-K7 disimpan/)).toBeNull();
    const b = (await a.detailPo(CV, po.id))!.baris[0]!;
    expect([b.qtyDiterima, b.qtySisa]).toEqual(["10.000", "0.000"]);
  });

  it("[rev 3.50] a Koreksi that re-adds an item takes the free old PO line of the same unit first, then one of another unit", async () => {
    const u = userEvent.setup();
    let pA = "";
    let pB = "";
    let lama = "";
    const a = await siap("pemilik@contoh.test", async (x) => {
      const s = await satuanDari(x, CV, "HPL-0001");
      const d = await aksiOk(x, "simpan_barang", { versi: 1, barang: { id: s.barangId }, satuan: [{ id: null, satuan: "pak", isi: "10" }] });
      const pak = (d.satuan as { id: string; satuan: string }[]).find((y) => y.satuan === "pak")!.id;
      const po = (await aksiOk(x, "simpan_po", { versi: 1, supplier_id: LAMINASI, harga_termasuk_ppn: false, catatan: null,
        baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "10", harga_satuan: 100_000 },
          { barang_id: s.barangId, satuan_jual_id: pak, qty: "1", harga_satuan: 1_000_000 }] })).pesanan_pembelian as Po;
      [pA, pB] = po.baris.map((b) => b.id) as [string, string];
      const m = muatanTerima(po, "NOTA-K6", "1", 2_220_000);
      lama = ((await aksiOk(x, "simpan_pembelian", { ...m, baris: [
        { barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "10", harga_satuan: 100_000, po_baris_id: pA },
        { barang_id: s.barangId, satuan_jual_id: pak, qty: "1", harga_satuan: 1_000_000, po_baris_id: pB }] })).pembelian as { id: string }).id;
    });
    pasang(a, `/pembelian/${lama}/koreksi`);
    await screen.findByRole("button", { name: /^Simpan koreksi/ });
    await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
    await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
    // the pak first: it takes the pak's PO line (B), though the lembar line (A) comes first
    await tambahBarang(u, /^HPL-0001 · .* · pak /);
    await u.type(screen.getByLabelText("Harga baris 1"), "1000000");
    await tambahBarang(u, /^HPL-0001 · .* · lembar$/);
    await gantiQty(u, 2, "10");
    await u.type(screen.getByLabelText("Harga baris 2"), "100000");
    await u.type(screen.getByLabelText("Alasan koreksi"), "urutan");
    await u.click(screen.getByRole("button", { name: /^Simpan koreksi/ }));
    await setujuiDenganPin(u);
    expect(await screen.findByText(/Pembelian NOTA-K6 disimpan/)).toBeTruthy();
    const pg = log(a, "koreksi_pembelian").at(-1)!.muatan.pengganti as M;
    expect((pg.baris as M[]).map((b) => [b.qty, b.po_baris_id])).toEqual([["1", pB], ["10", pA]]);
  });
});

describe("[rev 3.50] (decision 364) Terima barang shows the differences of decisions 359-361", () => {
  it("the supplier's PKP changed since the PO and a nota dated before it: labelled, the admin asks the owner first", async () => {
    const u = userEvent.setup();
    let po!: Po;
    const a = await siap("admin@contoh.test", async (x) => {
      po = await buatPo(x);
      await aksiOk(x, "simpan_supplier", { versi: 1, supplier: { id: LAMINASI, pkp: false } });
      penuh(x);
    });
    pasang(a, `/po/${po.id}`);
    await terimaDariDetail(u, po, "NOTA-B1");
    await waitFor(() => expect(screen.getByTestId("cocok-po").textContent)
      .toBe("Berbeda dengan PO: Status PKP supplier berubah. Perlu persetujuan pemilik."));
    const tgl = screen.getByLabelText("Tanggal nota") as HTMLInputElement;
    await u.clear(tgl);
    await u.type(tgl, "2026-12-06");
    await waitFor(() => expect(screen.getByTestId("cocok-po").textContent)
      .toBe("Berbeda dengan PO: Status PKP supplier berubah; Tanggal nota sebelum PO. Perlu persetujuan pemilik."));
    expect(tombolSimpan().textContent).toMatch(/^Minta persetujuan & simpan/);
  });
});

describe("[rev 3.50] (decision 365) the owner's PO decision is never lost from the screen", () => {
  /** A PO of the admin, waiting for the owner; the owner is signed in. */
  async function menunggu(): Promise<{ a: AdapterPalsu; po: Po }> {
    let po!: Po;
    const a = await siap("pemilik@contoh.test", async (x) => {
      penuh(x);
      await x.masuk("admin@contoh.test", "sandi123");
      po = await buatPo(x);
      await x.masuk("pemilik@contoh.test", "sandi123");
    });
    return { a, po };
  }
  const selectToko = () => screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement;

  it("a refused decision (the PO was cancelled meanwhile) shows the refusal on /persetujuan", async () => {
    const u = userEvent.setup();
    const { a, po } = await menunggu();
    pasang(a, "/persetujuan");
    const b = await screen.findByRole("listitem", { name: `PO ${po.nomor}` });
    await aksiOk(a, "batalkan_po", { versi: 1, po_id: po.id, alasan: "Batal" });
    await u.click(within(b).getByRole("button", { name: "Setujui" }));
    const t = await screen.findByRole("alert");
    expect(t.textContent).toContain("PO ini tidak terbuka");
    expect(t.textContent).toContain(`PO ${po.nomor}`);
    await waitFor(() => expect(screen.queryByRole("region", { name: "PO menunggu" })).toBeNull());
    expect(screen.getByRole("alert").textContent).toContain("PO_TIDAK_TERBUKA");
  });

  it("a refused decision shows the refusal on /po/:id", async () => {
    const u = userEvent.setup();
    const { a, po } = await menunggu();
    pasang(a, `/po/${po.id}`);
    const grup = await screen.findByRole("group", { name: `Keputusan PO ${po.nomor}` });
    await aksiOk(a, "batalkan_po", { versi: 1, po_id: po.id, alasan: "Batal" });
    await u.click(within(grup).getByRole("button", { name: "Tolak" }));
    await waitFor(() => expect(screen.getByTestId("status-po").textContent).toBe("Dibatalkan"));
    expect(screen.queryByRole("group", { name: `Keputusan PO ${po.nomor}` })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("PO ini tidak terbuka");
  });

  it("a frozen decision stays on /persetujuan after the list no longer lists the PO (also after leaving), with the store locked, until Periksa", async () => {
    const u = userEvent.setup();
    const { a, po } = await menunggu();
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksiN, toko, k, muatan) => {
      const j = await asli(aksiN, toko, k, muatan);
      if (aksiN === "putuskan_po") throw new GalatTransport("jawaban hilang");   // it arrived, the answer did not
      return j;
    });
    let v = pasang(a, "/persetujuan");
    const b = await screen.findByRole("listitem", { name: `PO ${po.nomor}` });
    await u.click(within(b).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
    expect(selectToko().disabled).toBe(true);
    // the list read again: the PO is decided, PoMenunggu no longer lists it
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(log(a, "putuskan_po").length).toBeGreaterThan(0));
    expect((await a.poMenunggu(CV)).map((x) => x.id)).not.toContain(po.id);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("group", { name: `Keputusan PO ${po.nomor}` })).toBeTruthy();
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(selectToko().disabled).toBe(true);
    v.unmount();
    v = pasang(a, "/persetujuan");
    const grup = await screen.findByRole("group", { name: `Keputusan PO ${po.nomor}` });
    expect(within(screen.getByRole("listitem", { name: `PO ${po.nomor}` })).getByText("PT Contoh Laminasi", { exact: false })).toBeTruthy();
    expect(within(grup).getByText(/Pengiriman belum pasti/)).toBeTruthy();
    await waitFor(() => expect(selectToko().disabled).toBe(true));
    await u.click(within(grup).getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(`PO ${po.nomor} disetujui`)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("group", { name: `Keputusan PO ${po.nomor}` })).toBeNull());
    expect(selectToko().disabled).toBe(false);
  });

  it("[rev 3.50] several decisions that landed after the owner left /persetujuan are all shown on coming back (none is lost)", async () => {
    const u = userEvent.setup();
    let p1!: Po;
    let p2!: Po;
    const a = await siap("pemilik@contoh.test", async (x) => {
      penuh(x);
      await x.masuk("admin@contoh.test", "sandi123");
      p1 = await buatPo(x);
      p2 = await buatPo(x);
      await x.masuk("pemilik@contoh.test", "sandi123");
    });
    const asli = a.aksiSekali.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksiN, toko, k, muatan) => {
      if (aksiN === "putuskan_po") await tahan;
      return asli(aksiN, toko, k, muatan);
    });
    let v = pasang(a, "/persetujuan");
    for (const po of [p1, p2]) {
      const b = await screen.findByRole("listitem", { name: `PO ${po.nomor}` });
      await u.click(within(b).getByRole("button", { name: "Setujui" }));
    }
    v.unmount();
    lepas();
    await waitFor(() => expect(log(a, "putuskan_po").length).toBe(2));
    await new Promise((r) => setTimeout(r, 50));
    v = pasang(a, "/persetujuan");
    expect(await screen.findByText(`PO ${p1.nomor} disetujui`)).toBeTruthy();
    expect(screen.getByText(`PO ${p2.nomor} disetujui`)).toBeTruthy();
  });

  it("[rev 3.50] (decision 369) an ok decision that landed after the owner left /persetujuan is shown there once on coming back, never sent again", async () => {
    const u = userEvent.setup();
    const { a, po } = await menunggu();
    const asli = a.aksiSekali.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksiN, toko, k, muatan) => {
      if (aksiN === "putuskan_po") await tahan;   // the answer lands after the screen was left
      return asli(aksiN, toko, k, muatan);
    });
    let v = pasang(a, "/persetujuan");
    const b = await screen.findByRole("listitem", { name: `PO ${po.nomor}` });
    await u.click(within(b).getByRole("button", { name: "Setujui" }));
    v.unmount();
    lepas();
    await waitFor(() => expect(log(a, "putuskan_po").length).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect((await a.poMenunggu(CV)).map((x) => x.id)).not.toContain(po.id);
    v = pasang(a, "/persetujuan");
    expect(await screen.findByText(`PO ${po.nomor} disetujui`)).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("group", { name: `Keputusan PO ${po.nomor}` })).toBeNull());
    expect(log(a, "putuskan_po").length).toBe(1);
    // shown once: the stored result is gone
    v.unmount();
    pasang(a, "/persetujuan");
    await screen.findByRole("heading", { name: "Persetujuan" });
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText(`PO ${po.nomor} disetujui`)).toBeNull();
    expect(log(a, "putuskan_po").length).toBe(1);
  });
});
