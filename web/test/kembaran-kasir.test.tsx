// Old stock first on the Kasir screen (decisions 300, 303): one search result per twin pair, a typed quantity split into an
// old-stock line (Toko kedua) and a twin line (the CV) by stock, a re-split without saving after the database refuses for stock,
// and the fake backend's twin of the database rule (KEMBARAN_MASIH_ADA, STOK_TIDAK_CUKUP under 'blokir'). Every item, code and
// number is invented.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PESAN_KODE } from "@pos/kontrak";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { type BarangPalsu, id, milli } from "../src/data/palsu-dasar.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari, tahanDengan } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const X_ID = id(901, "b");
const Y_ID = id(902, "b");

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

interface Satuan { satuan: string; isi: string; urutan: number; x: number; y: number }
const LEMBAR: Satuan[] = [{ satuan: "lembar", isi: "1", urutan: 1, x: 130_000, y: 133_000 }];
/** the default unit is the dus, so a plain Enter on a result adds one dus */
const DUS: Satuan[] = [{ satuan: "dus", isi: "10", urutan: 1, x: 125_000, y: 128_000 }, { satuan: "pcs", isi: "1", urutan: 2, x: 13_000, y: 13_500 }];

/** A fake with the twin pair "Papan Uji 12mm": X (Toko kedua, code UJI-P, old stock) names Y (CV, code UJI). */
async function siap(o: { stokX: string; satuan?: Satuan[]; blokir?: boolean; hanyaCv?: boolean; stokY?: string; email?: string; pecahan?: boolean } = { stokX: "200" }) {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  const dalam = a as unknown as { barang: BarangPalsu[]; pengguna: { uid: string; peran: Record<string, string> }[] };
  const satuan = o.satuan ?? LEMBAR;
  const buat = (n: number, tokoId: string, kode: string, stok: string, harga: (s: Satuan) => number): BarangPalsu => ({
    id: id(n, "b"), tokoId, kode, nama: "Papan Uji 12mm", kategori: "Papan", satuanDasar: satuan.some((s) => s.isi === "1") ? satuan.find((s) => s.isi === "1")!.satuan : "lembar",
    tebalMm: null, ukuranLembar: null, stokMilli: milli(stok), stokMinimum: null, qtyPecahanBoleh: o.pecahan === true, namaToqoo: null, aktif: true, diubah: FEB.toISOString(),
    satuan: satuan.map((s, i) => ({ id: id(n * 10 + i, "5"), satuan: s.satuan, isi: s.isi, urutan: s.urutan, harga: { standar: harga(s) }, aktif: true })),
  });
  dalam.barang.push({ ...buat(901, TOKO2, "UJI-P", o.stokX, (s) => s.x), kembaranId: Y_ID }, buat(902, CV, "UJI", o.stokY ?? "1000", (s) => s.y));
  if (o.blokir) a.toko.find((t) => t.id === TOKO2)!.stokMinus = "blokir";
  if (o.hanyaCv) dalam.pengguna.find((p) => p.uid === "uid-kasir-1")!.peran = { [CV]: "kasir" };
  await a.masuk(o.email ?? "kasir@contoh.test", "sandi123");
  for (const t of o.hanyaCv ? [CV] : [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
const barangX = (a: AdapterPalsu) => (a as unknown as { barang: BarangPalsu[] }).barang.find((b) => b.id === X_ID)!;
function pasang(a: AdapterPalsu, jalan = "/kasir") {
  return render(
    <MemoryRouter initialEntries={[jalan]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const angkaDari = (testid: string) => Number(screen.getByTestId(testid).textContent!.replace(/\D/g, ""));
const totalToko = (toko: string) => Number(/Total Rp ([\d.]+)/.exec(screen.getByTestId(`total-toko-${toko}`).textContent!)![1]!.replace(/\./g, ""));
const simpan = (u: U) => u.click(screen.getByRole("button", { name: "Simpan (F9)" }));
const kolomQty = () => screen.getAllByTestId("baris-keranjang").map((_, i) => (screen.getByLabelText(`Qty baris ${i + 1}`) as HTMLInputElement).value);
/** the rows of the search result (not the store selector's options) */
const hasil = () => within(screen.getByRole("listbox", { name: "Hasil cari" })).queryAllByRole("option");
const PESAN_BAGI = "Stok lama tidak cukup; sisanya diambil dari stok CV. Periksa total.";
const PESAN_UBAH = "Stok berubah; keranjang disesuaikan. Periksa total, lalu tekan Simpan lagi.";

async function ketik(u: U, teks: string) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, teks);
  return cari;
}
async function tambah(u: U, teks: string, baris: number) {
  await ketik(u, teks);
  await waitFor(() => expect(hasil().length).toBeGreaterThan(0));
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(baris));
}
async function ubahQty(u: U, baris: number, qty: string) {
  const q = screen.getByLabelText(`Qty baris ${baris}`);
  await u.clear(q);
  await u.type(q, `${qty}{Enter}`);
}

describe("the search shows one result per twin pair", () => {
  it("X with the badge 'Stok lama' while it has old stock; the code of either item finds it; Y once the stock is gone", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "5" });
    pasang(a);
    await ketik(u, "papan uji");
    await waitFor(() => expect(hasil()).toHaveLength(1));
    let pilihan = hasil();
    expect(pilihan[0]!.textContent).toContain("UJI-P");
    expect(within(pilihan[0]!).getByTestId("badge-stok-lama").textContent).toBe("Stok lama");
    // the CV item's own code resolves to the one shown
    await ketik(u, "UJI");
    await waitFor(() => expect(hasil()).toHaveLength(1));
    pilihan = hasil();
    expect(pilihan[0]!.textContent).toContain("UJI-P");
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    expect(angkaDari("total")).toBe(130_000);   // X's own price, not the CV item's 133.000
  });

  it("with no old stock left the CV item is the one result, with no badge", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "0" });
    pasang(a);
    await ketik(u, "papan uji");
    await waitFor(() => expect(hasil()).toHaveLength(1));
    const pilihan = hasil();
    expect(pilihan[0]!.textContent).toContain("UJI");
    expect(pilihan[0]!.textContent).not.toContain("UJI-P");
    expect(screen.queryByTestId("badge-stok-lama")).toBeNull();
  });

  it("X sold only by the dus with 7 left is no old stock: the CV item is shown", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "7", satuan: [{ satuan: "dus", isi: "10", urutan: 1, x: 125_000, y: 128_000 }] });
    pasang(a);
    await ketik(u, "papan uji");
    await waitFor(() => expect(hasil()).toHaveLength(1));
    const pilihan = hasil();
    expect(pilihan[0]!.textContent).not.toContain("UJI-P");
    expect(screen.queryByTestId("badge-stok-lama")).toBeNull();
  });

  it("a paper nota hides and splits nothing: both items are found", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "5" });
    pasang(a);
    await ketik(u, "papan uji");
    await waitFor(() => expect(hasil()).toHaveLength(1));
    await u.click(screen.getByRole("button", { name: "Nota kertas" }));
    await ketik(u, "papan uji");
    await waitFor(() => expect(hasil()).toHaveLength(2));
    expect(screen.queryByTestId("badge-stok-lama")).toBeNull();
    // 20 asked of the item with 5: no split in the paper mode
    await ketik(u, "20*UJI-P");
    await waitFor(() => expect(hasil().length).toBeGreaterThan(0));
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    expect(kolomQty()).toEqual(["20"]);
  });
});

describe("a typed quantity is split by the old stock", () => {
  it("210 of the pair with 200 old stock: X 200 + CV 10, one nota per store with those totals (27.330.000 in all)", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "200" });
    pasang(a);
    await tambah(u, "210*UJI-P", 2);
    expect(kolomQty()).toEqual(["200", "10"]);
    expect(await screen.findByText(PESAN_BAGI)).toBeTruthy();
    expect(totalToko(TOKO2)).toBe(26_000_000);
    expect(totalToko(CV)).toBe(1_330_000);
    expect(angkaDari("total")).toBe(27_330_000);
    await simpan(u);
    await waitFor(() => expect(log(a, "simpan_keranjang")).toHaveLength(1));
    const l = log(a, "simpan_keranjang")[0]!;
    // the marks of the split are not part of the payload
    expect(JSON.stringify(l.muatan)).not.toMatch(/bagiKembaran|hargaBagi/);
    const notaCv = await a.notaByKunci(CV, l.kunci);
    const notaT2 = await a.notaByKunci(TOKO2, l.kunci);
    expect(notaCv).toHaveLength(1);
    expect(notaT2).toHaveLength(1);
    expect(notaT2[0]).toMatchObject({ total: 26_000_000 });
    expect(notaCv[0]).toMatchObject({ total: 1_330_000 });
    expect(barangX(a).stokMilli).toBe(0n);
  }, 30_000);

  it("a quantity typed in the cart is the pair's quantity again: 300 gives X 200 + CV 100, 150 gives X 150 alone", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "200" });
    pasang(a);
    await tambah(u, "210*UJI-P", 2);
    await ubahQty(u, 1, "300");
    await waitFor(() => expect(kolomQty()).toEqual(["200", "100"]));
    await ubahQty(u, 1, "150");
    await waitFor(() => expect(kolomQty()).toEqual(["150"]));
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
  });

  it("a unit larger than the old stock left is filled from both: 7 pieces of old stock, 1 dus -> X 7 x 12.500 + CV 3 x 12.800 = 125.900", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "7", satuan: DUS });
    pasang(a);
    await tambah(u, "UJI-P", 2);
    expect(kolomQty()).toEqual(["7", "3"]);
    expect(totalToko(TOKO2)).toBe(87_500);
    expect(totalToko(CV)).toBe(38_400);
    expect(angkaDari("total")).toBe(125_900);
    await simpan(u);
    await waitFor(() => expect(log(a, "simpan_keranjang")).toHaveLength(1));
    const l = log(a, "simpan_keranjang")[0]!;
    const bagian = l.muatan.bagian as M[];
    expect(bagian.map((b) => ((b.baris as M[])[0]!.harga_manual as M).harga)).toEqual([12_800, 12_500]);   // CV first (ascending store id)
    expect((await a.notaByKunci(TOKO2, l.kunci))[0]).toMatchObject({ total: 87_500 });
    expect((await a.notaByKunci(CV, l.kunci))[0]).toMatchObject({ total: 38_400 });
  }, 30_000);
});

describe("after a refusal for stock the cart is split again, and nothing is sent until the cashier presses Simpan", () => {
  it("another sale took old stock: the save is refused STOK_TIDAK_CUKUP, the cart goes 150 + 60, nothing is saved or resent, Simpan again saves once on the same key", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "200", blokir: true });
    pasang(a);
    await tambah(u, "210*UJI-P", 2);
    expect(kolomQty()).toEqual(["200", "10"]);
    // another till sold 50 of the old stock meanwhile
    barangX(a).stokMilli = milli("150");
    barangX(a).diubah = new Date(FEB.getTime() + 1000).toISOString();
    await simpan(u);
    expect(await screen.findByText(PESAN_UBAH)).toBeTruthy();
    expect(kolomQty()).toEqual(["150", "60"]);
    expect(totalToko(TOKO2)).toBe(150 * 130_000);
    expect(totalToko(CV)).toBe(60 * 133_000);
    // the refusal's own text is gone, nothing was saved and nothing was sent again
    expect(screen.queryByText(PESAN_KODE.STOK_TIDAK_CUKUP!)).toBeNull();
    expect(log(a, "simpan_keranjang")).toHaveLength(1);
    expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
    expect(await a.riwayatHariIni(TOKO2, 10, 0)).toEqual([]);
    await new Promise((r) => setTimeout(r, 50));
    expect(log(a, "simpan_keranjang")).toHaveLength(1);
    await simpan(u);
    await waitFor(() => expect(log(a, "simpan_keranjang")).toHaveLength(2));
    const [l1, l2] = log(a, "simpan_keranjang");
    expect(l2!.kunci).toBe(l1!.kunci);   // a refusal binds no key: the cart and its key stay, as after HARGA_BERUBAH
    expect((l2!.muatan as M).keranjang_id).toBe((l1!.muatan as M).keranjang_id);
    expect(await a.notaByKunci(TOKO2, l2!.kunci)).toHaveLength(1);
    expect(await a.notaByKunci(CV, l2!.kunci)).toHaveLength(1);
    expect((await a.riwayatHariIni(TOKO2, 10, 0)).length).toBe(1);
    expect((await a.riwayatHariIni(CV, 10, 0)).length).toBe(1);
    expect((await a.notaByKunci(TOKO2, l2!.kunci))[0]).toMatchObject({ total: 19_500_000 });
    expect((await a.notaByKunci(CV, l2!.kunci))[0]).toMatchObject({ total: 7_980_000 });
  }, 30_000);

  it("old stock came back after the cart was made with the CV item: the save is refused KEMBARAN_MASIH_ADA and the cart moves to X, to be saved by another press", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "0" });
    pasang(a);
    await tambah(u, "3*UJI", 1);   // no old stock: the CV item is the one shown
    expect(kolomQty()).toEqual(["3"]);
    expect(within(screen.getAllByTestId("baris-keranjang")[0]!).queryByTestId("toko-baris")).toBeNull();
    // a Batalkan returned 5 pieces of old stock meanwhile
    barangX(a).stokMilli = milli("5");
    barangX(a).diubah = new Date(FEB.getTime() + 1000).toISOString();
    await simpan(u);
    expect(await screen.findByText(PESAN_UBAH)).toBeTruthy();
    expect(log(a, "simpan_nota")).toHaveLength(1);
    expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
    expect(kolomQty()).toEqual(["3"]);
    expect(angkaDari("total")).toBe(3 * 130_000);
    expect(within(screen.getAllByTestId("baris-keranjang")[0]!).queryByTestId("toko-baris")).toBeNull();
    await simpan(u);
    await waitFor(() => expect(log(a, "simpan_nota")).toHaveLength(2));
    expect(log(a, "simpan_nota")[1]!.kunci).toBe(log(a, "simpan_nota")[0]!.kunci);
    expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
    expect(await a.riwayatHariIni(TOKO2, 10, 0)).toHaveLength(1);
    expect(barangX(a).stokMilli).toBe(milli("2"));
  }, 30_000);

  it("a cashier of the CV only is refused KEMBARAN_MASIH_ADA while the old stock lasts: the message of the code, nothing saved, the cart as it was", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "200", hanyaCv: true });
    pasang(a);
    await tambah(u, "UJI", 1);
    expect(screen.queryByTestId("badge-stok-lama")).toBeNull();
    await simpan(u);
    expect(await screen.findByText(PESAN_KODE.KEMBARAN_MASIH_ADA!)).toBeTruthy();
    expect(log(a, "simpan_nota")).toHaveLength(1);
    expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
    expect(kolomQty()).toEqual(["1"]);
    expect(barangX(a).stokMilli).toBe(milli("200"));
  }, 30_000);
});

describe("the fake backend's twin of the database rule", () => {
  /** a one-line nota of `qty` of the item `kode` of `toko`, its total from its HARGA_BERUBAH answer */
  async function jual(a: AdapterPalsu, toko: string, kode: string, qty: string, asal: M = {}) {
    const s = await satuanDari(a, toko, kode);
    const kunci = kunciBaru();
    const j1 = await a.aksiSekali("simpan_nota", toko, kunci, muatanTunai(s, qty, 1, asal));
    if (j1.kode !== "HARGA_BERUBAH") return j1;
    const total = (j1.rincian as { total: number }).total;
    return a.aksiSekali("simpan_nota", toko, kunci, muatanTunai(s, qty, total, asal));
  }
  const stok = async (a: AdapterPalsu, toko: string, kode: string) => Number((await satuanDari(a, toko, kode)).stokDasar);

  it("the CV item alone is refused while X has stock, naming the item: nothing is written, and it sells once X is empty", async () => {
    const a = await siap({ stokX: "3" });
    const j = await jual(a, CV, "UJI", "1");
    expect(j).toMatchObject({ ok: false, kode: "KEMBARAN_MASIH_ADA", pesan: PESAN_KODE.KEMBARAN_MASIH_ADA, rincian: { baris: [{ barang_id: Y_ID, kode: "UJI" }] } });
    expect(await stok(a, CV, "UJI")).toBe(1000);
    expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
    expect((await jual(a, TOKO2, "UJI-P", "3")).ok).toBe(true);
    expect((await jual(a, CV, "UJI", "1")).ok).toBe(true);
  });

  it("a cart that takes ALL of X and the rest from Y passes; X 150 of 200 + Y 10 is refused and writes nothing", async () => {
    const a = await siap({ stokX: "200" });
    const bagian = async (qtyX: string, qtyY: string) => {
      const x = await satuanDari(a, TOKO2, "UJI-P");
      const y = await satuanDari(a, CV, "UJI");
      const { versi: _v, ...nX } = muatanTunai(x, qtyX, Number(qtyX) * 130_000);
      const { versi: _w, ...nY } = muatanTunai(y, qtyY, Number(qtyY) * 133_000);
      return { versi: 1, keranjang_id: crypto.randomUUID(), bagian: [{ toko_id: CV, ...nY }, { toko_id: TOKO2, ...nX }] };
    };
    const tolak = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), await bagian("150", "10"));
    expect(tolak).toMatchObject({ ok: false, kode: "KEMBARAN_MASIH_ADA", rincian: { baris: [{ barang_id: Y_ID, kode: "UJI" }] } });
    expect(await stok(a, TOKO2, "UJI-P")).toBe(200);
    expect(await stok(a, CV, "UJI")).toBe(1000);
    expect(await a.riwayatHariIni(TOKO2, 10, 0)).toEqual([]);
    const ok = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), await bagian("200", "10"));
    expect(ok.ok, JSON.stringify([ok.kode, ok.rincian])).toBe(true);
    expect(await stok(a, TOKO2, "UJI-P")).toBe(0);
    expect(await stok(a, CV, "UJI")).toBe(990);
  });

  it("stock below the smallest unit of X (7 pieces, sold by the dus only) does not hold Y back", async () => {
    const a = await siap({ stokX: "7", satuan: [{ satuan: "dus", isi: "10", urutan: 1, x: 125_000, y: 128_000 }] });
    expect((await jual(a, CV, "UJI", "1")).ok).toBe(true);
  });

  it("an inactive X, or X in a store that does not sell yet, does not hold Y back", async () => {
    const a = await siap({ stokX: "5" });
    barangX(a).aktif = false;
    expect((await jual(a, CV, "UJI", "1")).ok).toBe(true);
    barangX(a).aktif = true;
    a.toko.find((t) => t.id === TOKO2)!.mulaiJual = "2027-03-01";
    expect((await jual(a, CV, "UJI", "1")).ok).toBe(true);
  });

  it("a paper nota of the CV item is saved while X has stock (it records a sale that already happened)", async () => {
    const a = await siap({ stokX: "5", email: "senior@contoh.test" });
    const s = await satuanDari(a, CV, "UJI");
    const kunci = kunciBaru();
    const minta = await a.aksiSekali("minta_persetujuan", CV, kunciBaru(), { versi: 1, jenis_aksi: "nota_kertas", nota_id: null, alasan: "aplikasi mati",
      rincian: { total_tampil: 133_000, nomor_kertas: "PK-0001", tanggal_kertas: "2027-02-01", kunci_perangkat: kunci, pelanggan_id: null } });
    expect(minta.ok, JSON.stringify([minta.kode, minta.rincian])).toBe(true);
    const pid = (minta.data as { permintaan_persetujuan: { id: string } }).permintaan_persetujuan.id;
    const putus = await a.putuskanPersetujuan({ toko: CV, kunci: kunciBaru(), permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir", catatan: null, penyetuju_uid: "uid-senior-1", pin: "111111" });
    expect(putus.ok).toBe(true);
    const { versi: _v, ...nota } = muatanTunai(s, "1", 133_000);
    const j = await a.aksiSekali("simpan_nota_kertas", CV, kunci, { versi: 1, nomor_kertas: "PK-0001", tanggal_kertas: "2027-02-01", persetujuan_id: pid, nota });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  });

  it("a Koreksi is refused only when it sells MORE of the CV item than the nota it replaces", async () => {
    const a = await siap({ stokX: "0", email: "pemilik@contoh.test" });
    const nota = ((await jual(a, CV, "UJI", "3")).data as { nota: { id: string } }).nota;
    barangX(a).stokMilli = milli("5");   // old stock came back after the sale
    const s = await satuanDari(a, CV, "UJI");
    const koreksi = (qty: string) => {
      const { versi: _v, pembayaran: _p, ...pengganti } = muatanTunai(s, qty, Number(qty) * 133_000);
      return a.aksiSekali("koreksi_nota", CV, kunciBaru(), { versi: 1, nota_id: nota.id, alasan: "uji", persetujuan_id: crypto.randomUUID(), pengganti,
        selisih: { metode: "tunai", uang_diterima: null, referensi: null } });
    };
    const lebih = await koreksi("4");
    expect(lebih).toMatchObject({ ok: false, kode: "KEMBARAN_MASIH_ADA", rincian: { baris: [{ barang_id: Y_ID, kode: "UJI" }] } });
    // the same or a lower quantity is never refused for the old stock (it goes on to the approval check, which this test does not give)
    expect((await koreksi("3")).kode).not.toBe("KEMBARAN_MASIH_ADA");
    expect((await koreksi("2")).kode).not.toBe("KEMBARAN_MASIH_ADA");
    expect(await stok(a, CV, "UJI")).toBe(997);
  });

  it("STOK_TIDAK_CUKUP in a store set to 'blokir' (the lines of one item together), nothing written; 'peringatan' lets the stock go below 0", async () => {
    const a = await siap({ stokX: "5", blokir: true });
    const j = await jual(a, TOKO2, "UJI-P", "6");
    expect(j).toMatchObject({ ok: false, kode: "STOK_TIDAK_CUKUP", rincian: { baris: [{ barang_id: X_ID, kode: "UJI-P", butuh: "6.000", ada: "5.000" }] } });
    expect(await stok(a, TOKO2, "UJI-P")).toBe(5);
    a.toko.find((t) => t.id === TOKO2)!.stokMinus = "peringatan";
    expect((await jual(a, TOKO2, "UJI-P", "6")).ok).toBe(true);
    expect(await stok(a, TOKO2, "UJI-P")).toBe(-1);
  });

  it("simpan_barang kembaran_kode: a code of the other store sets the link, absent keeps it, null removes it; the catalogue carries kembaranId", async () => {
    const a = await siap({ stokX: "5", email: "pemilik@contoh.test" });
    expect((await satuanDari(a, TOKO2, "UJI-P")).kembaranId).toBe(Y_ID);
    const ubah = (barang: M) => a.aksiSekali("simpan_barang", TOKO2, kunciBaru(), { versi: 1, barang: { id: X_ID, ...barang } });
    expect((await ubah({ kembaran_kode: null })).ok).toBe(true);
    expect((await satuanDari(a, TOKO2, "UJI-P")).kembaranId).toBeNull();
    expect((await ubah({ nama: "Papan Uji 12mm B" })).ok).toBe(true);   // absent keeps (here: still none)
    expect((await satuanDari(a, TOKO2, "UJI-P")).kembaranId).toBeNull();
    expect((await ubah({ kembaran_kode: "UJI" })).ok).toBe(true);
    expect((await satuanDari(a, TOKO2, "UJI-P")).kembaranId).toBe(Y_ID);
    expect((await ubah({ nama: "Papan Uji 12mm" })).ok).toBe(true);
    expect((await satuanDari(a, TOKO2, "UJI-P")).kembaranId).toBe(Y_ID);
    expect((await ubah({ kembaran_kode: "TIDAK-ADA" })).kode).toBe("KEMBARAN_TIDAK_VALID");
    expect((await satuanDari(a, TOKO2, "UJI-P")).kembaranId).toBe(Y_ID);
    // the item of the CV carries nothing
    expect((await satuanDari(a, CV, "UJI")).kembaranId).toBeNull();
  });
});


// ---------------------------------------------------------------------------------------------------------------------------
// K3 review fixes: one typing rule, a cart that is never replaced from a snapshot, halves repriced with the big unit, a held cart
// split once, and the hold rule of the database (stock >= 0.1 x the smallest unit for an item with fractions).
// ---------------------------------------------------------------------------------------------------------------------------
describe("one rule for a typed quantity", () => {
  it("X 200 + CV 10, 50 typed on the CV line: that line is 50 and X stays 200 (26.000.000 + 50 x 133.000 = 32.650.000); 250 typed on X makes the same pair again", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "200" });
    pasang(a);
    await tambah(u, "210*UJI-P", 2);
    expect(kolomQty()).toEqual(["200", "10"]);
    await ubahQty(u, 2, "50");
    await waitFor(() => expect(kolomQty()).toEqual(["200", "50"]));
    expect(totalToko(TOKO2)).toBe(26_000_000);
    expect(totalToko(CV)).toBe(6_650_000);
    expect(angkaDari("total")).toBe(32_650_000);
    await ubahQty(u, 1, "150");   // on X: the pair's total, the CV line made for it is gone
    await waitFor(() => expect(kolomQty()).toEqual(["150"]));
  }, 30_000);
});

describe("a pick or a typed quantity never replaces the cart from a snapshot", () => {
  async function siapCari(u: U, kata: string) {
    const a = await siap({ stokX: "200" });
    pasang(a);
    const cari = await ketik(u, kata);
    await waitFor(() => expect(hasil()).toHaveLength(1));
    return { a, cari };
  }
  it("a customer picked in the same instant as a scan is not lost", async () => {
    const u = userEvent.setup();
    const { cari } = await siapCari(u, "UJI-P");
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    const andi = await screen.findByRole("button", { name: /Pak Andi Tukang/ });
    cari.focus();
    act(() => { fireEvent.click(andi); fireEvent.keyDown(cari, { key: "Enter" }); });
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang");
  }, 30_000);

  it("a second scan before the screen is drawn again adds to the cart the first one made", async () => {
    const u = userEvent.setup();
    const { cari } = await siapCari(u, "UJI-P");
    act(() => { fireEvent.keyDown(cari, { key: "Enter" }); fireEvent.keyDown(cari, { key: "Enter" }); });
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    expect(kolomQty()).toEqual(["2"]);
  }, 30_000);
});

describe("halves are priced again when the big unit's price changes", () => {
  const harga = (a: AdapterPalsu, x: number, y: number) => {
    const sedia = (b: BarangPalsu, p: number) => { b.satuan.find((s) => s.satuan === "dus")!.harga = { standar: p }; b.diubah = new Date(FEB.getTime() + 5000).toISOString(); };
    sedia(barangX(a), x);
    sedia((a as unknown as { barang: BarangPalsu[] }).barang.find((b) => b.id === Y_ID)!, y);
  };
  it("the catalogue is read again with a new dus price: the halves follow it, the total shown is what is sent", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "7", satuan: DUS });
    pasang(a);
    await tambah(u, "UJI-P", 2);
    expect(angkaDari("total")).toBe(125_900);
    harga(a, 126_000, 130_000);
    await u.click(screen.getByRole("button", { name: "Muat ulang katalog" }));
    await waitFor(() => expect(angkaDari("total")).toBe(7 * 12_600 + 3 * 13_000));
    expect(kolomQty()).toEqual(["7", "3"]);   // only the prices moved
    await simpan(u);
    await waitFor(() => expect(log(a, "simpan_keranjang")).toHaveLength(1));
    const l = log(a, "simpan_keranjang")[0]!;
    expect((l.muatan.bagian as M[]).map((b) => ((b.baris as M[])[0]!.harga_manual as M).harga)).toEqual([13_000, 12_600]);
    expect((await a.notaByKunci(TOKO2, l.kunci))[0]).toMatchObject({ total: 88_200 });
    expect((await a.notaByKunci(CV, l.kunci))[0]).toMatchObject({ total: 39_000 });
  }, 30_000);

  it("a save refused HARGA_BERUBAH (another line of the cart changed its price) reads the catalogue and prices the halves again without moving a quantity", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "7", satuan: DUS });
    pasang(a);
    await tambah(u, "UJI-P", 2);
    await tambah(u, "HPL-0001", 3);
    const sebelum = angkaDari("total");
    harga(a, 126_000, 130_000);
    const hpl = (a as unknown as { barang: BarangPalsu[] }).barang.find((b) => b.kode === "HPL-0001")!;
    hpl.satuan[0]!.harga = { standar: (hpl.satuan[0]!.harga.standar ?? 0) + 1_000 };
    hpl.diubah = new Date(FEB.getTime() + 5000).toISOString();
    await simpan(u);
    await waitFor(() => expect(angkaDari("total")).not.toBe(sebelum));
    expect(kolomQty().slice(0, 2)).toEqual(["7", "3"]);
    expect(totalToko(TOKO2)).toBe(7 * 12_600);
  }, 30_000);
});

describe("a held cart is split once when it is resumed", () => {
  it("a cart held with the CV item while the old stock was 0 comes back after old stock returned: it moves to X (5 of the old stock) and the stock-changed message shows", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "0" });
    pasang(a);
    await tambah(u, "5*UJI", 1);
    expect(angkaDari("total")).toBe(5 * 133_000);
    await tahanDengan(u, "Pak Contoh");
    await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(1));
    cleanup();
    barangX(a).stokMilli = milli("5");   // a Batalkan returned the old stock meanwhile
    barangX(a).diubah = new Date(FEB.getTime() + 1000).toISOString();
    pasang(a, "/kasir");
    await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.click(screen.getByRole("link", { name: /Ditahan/ }));
    await u.click(await screen.findByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    expect(kolomQty()).toEqual(["5"]);
    expect(angkaDari("total")).toBe(5 * 130_000);   // X's own price
    expect(await screen.findByText(PESAN_UBAH)).toBeTruthy();
  }, 30_000);
});

describe("the hold rule of the database: stock >= 0.1 x the smallest unit for an item with fractions", () => {
  const METER = (x: number, y: number): Satuan[] => [{ satuan: "meter", isi: "1", urutan: 1, x, y }];
  it("2.55 m of old stock, 3 m asked: X 2.5 + CV 0.5, no leftover message, and the fake lets it save (0.05 m left does not hold the CV item back)", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "2.55", satuan: METER(130_000, 133_000), pecahan: true });
    pasang(a);
    await tambah(u, "3*UJI-P", 2);
    expect(kolomQty()).toEqual(["2,5", "0,5"]);
    expect(screen.queryByText(/Sisa stok lama/)).toBeNull();
    expect(angkaDari("total")).toBe(325_000 + 66_500);
    await simpan(u);
    await waitFor(() => expect(log(a, "simpan_keranjang")).toHaveLength(1));
    await waitFor(async () => expect((await a.riwayatHariIni(TOKO2, 10, 0)).length).toBe(1));
    expect((await a.riwayatHariIni(CV, 10, 0)).length).toBe(1);
    expect(barangX(a).stokMilli).toBe(milli("0.05"));
  }, 30_000);

  it("0.05 m of old stock (below 0.1 m): the search shows the CV item", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "0.05", satuan: METER(130_000, 133_000), pecahan: true });
    pasang(a);
    await ketik(u, "papan uji");
    await waitFor(() => expect(hasil()).toHaveLength(1));
    expect(hasil()[0]!.textContent).not.toContain("UJI-P");
    expect(screen.queryByTestId("badge-stok-lama")).toBeNull();
  });

  it("an item without fractions, 0.7 left against a smallest unit of 0.5: X is shown and the fake refuses the CV item, as the database does", async () => {
    const u = userEvent.setup();
    const satuan: Satuan[] = [{ satuan: "setengah", isi: "0.5", urutan: 1, x: 65_000, y: 66_500 }, { satuan: "lembar", isi: "1", urutan: 2, x: 130_000, y: 133_000 }];
    const a = await siap({ stokX: "0.7", satuan });
    const s = await satuanDari(a, CV, "UJI", "lembar");
    const j = await a.aksiSekali("simpan_nota", CV, kunciBaru(), muatanTunai(s, "1", 133_000));
    expect(j).toMatchObject({ ok: false, kode: "KEMBARAN_MASIH_ADA" });
    pasang(a);
    await ketik(u, "papan uji");
    await waitFor(() => expect(hasil()).toHaveLength(1));
    expect(hasil()[0]!.textContent).toContain("UJI-P");
  });
});


describe("K3 second round", () => {
  it("a number typed on the pcs line is the total of the pcs pool only: X pcs 190 + 3 dus, type 195 -> the dus pool keeps its 3 dus (2.917.500)", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "200", satuan: DUS });
    pasang(a);
    await tambah(u, "UJI-P", 1);   // one dus
    await u.selectOptions(screen.getByLabelText("Satuan baris 1"), "pcs");
    await ubahQty(u, 1, "190");
    await waitFor(() => expect(kolomQty()).toEqual(["190"]));
    await tambah(u, "3*UJI-P", 3);
    expect(kolomQty()).toEqual(["190", "1", "2"]);   // X pcs 190, X dus 1, CV dus 2
    await ubahQty(u, 1, "195");
    await waitFor(() => expect(kolomQty()).toEqual(["195", "2", "5", "5"]));
    expect(angkaDari("total")).toBe(2_917_500);
    expect(totalToko(TOKO2)).toBe(195 * 13_000 + 5 * 12_500);
    expect(totalToko(CV)).toBe(2 * 128_000 + 5 * 12_800);
  }, 30_000);

  it("F9 on a quantity cell whose number makes a split: the split's note first, then 'Jumlah diubah', and nothing is saved", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "200" });
    pasang(a);
    await tambah(u, "200*UJI-P", 1);
    const q = screen.getByLabelText("Qty baris 1");
    await u.clear(q);
    await u.type(q, "250");   // typed, not left: F9 takes it
    await u.keyboard("{F9}");
    expect(await screen.findByText(`${PESAN_BAGI} Jumlah diubah. Periksa total, lalu tekan F9 lagi.`)).toBeTruthy();
    expect(kolomQty()).toEqual(["200", "50"]);
    expect(log(a, "simpan_keranjang")).toHaveLength(0);
  }, 30_000);

  it("the press on Simpan with such a number: the same two notes, the cart is not saved by that press", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "200" });
    pasang(a);
    await tambah(u, "200*UJI-P", 1);
    const q = screen.getByLabelText("Qty baris 1");
    await u.clear(q);
    await u.type(q, "250");
    await simpan(u);
    expect(await screen.findByText(`${PESAN_BAGI} Jumlah diubah. Periksa total, lalu tekan Simpan lagi.`)).toBeTruthy();
    expect(kolomQty()).toEqual(["200", "50"]);
    expect(log(a, "simpan_keranjang")).toHaveLength(0);
  }, 30_000);

  it("the line typed on goes when the old stock covers everything: X 150 + CV 10, 20 typed on the CV line -> X 170 alone, and the cashier is told", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "150" });
    pasang(a);
    await tambah(u, "160*UJI-P", 2);
    expect(kolomQty()).toEqual(["150", "10"]);
    barangX(a).stokMilli = milli("200");   // a Batalkan returned 50 pieces
    barangX(a).diubah = new Date(FEB.getTime() + 1000).toISOString();
    await u.click(screen.getByRole("button", { name: "Muat ulang katalog" }));
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await ubahQty(u, 2, "20");
    await waitFor(() => expect(kolomQty()).toEqual(["170"]));
    expect(await screen.findByText("Stok lama masih cukup; semua diambil dari stok lama. Periksa total.")).toBeTruthy();
  }, 30_000);

  it("a refusal for stock splits the latest cart again: the customer stays (the entry is locked while a save is out, so no later change can be waiting)", async () => {
    const u = userEvent.setup();
    const a = await siap({ stokX: "200", blokir: true });
    pasang(a);
    await tambah(u, "210*UJI-P", 2);
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
    barangX(a).stokMilli = milli("150");
    barangX(a).diubah = new Date(FEB.getTime() + 1000).toISOString();
    await simpan(u);
    expect(await screen.findByText(PESAN_UBAH)).toBeTruthy();
    expect(kolomQty()).toEqual(["150", "60"]);
    expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang");
    expect(log(a, "simpan_keranjang")).toHaveLength(1);
  }, 30_000);
});
