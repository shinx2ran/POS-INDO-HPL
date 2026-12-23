// The two-store cart on the Kasir screen (4.5 simpan_keranjang): one press saves a cart with items of both stores as two notas,
// one per owning store, both or none. The screen splits the cart by each line's store, shows each store's total, takes each
// store's own payment (cash shared out so the change is exact), and refuses what one nota carries and two cannot. Every name
// and number is invented.
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PESAN_KODE } from "@pos/kontrak";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { BAYAR_AWAL, bagiUangDiterima, hitungKeranjang, keranjangKosong, muatanKeranjang, pecahKeranjang, tambahBaris, kembaliSatuToko, tanpaPersetujuan } from "../src/data/keranjang.ts";
import { skemaMuatan } from "../src/data/muatan.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, hargaManual, muatanTunai, satuanDari, tahanDengan } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell; 2027-02-02 WIB
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NAMA_CV = "CV Contoh Jaya";
const NAMA_T2 = "Toko Contoh Dua";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function siap(opsi: { toko?: string[]; perangkat?: string } = {}) {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of opsi.toko ?? [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", opsi.perangkat ?? "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu) {
  return render(
    <MemoryRouter initialEntries={["/kasir"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const dis = (e: HTMLElement) => e.matches(":disabled");
const angkaDari = (id: string) => Number(screen.getByTestId(id).textContent!.replace(/\D/g, ""));
/** The "Total Rp ..." of one store under its name (the line also holds the store's subtotal). */
const totalToko = (toko: string) => Number(/Total Rp ([\d.]+)/.exec(screen.getByTestId(`total-toko-${toko}`).textContent!)![1]!.replace(/\./g, ""));

/** Adds an item by its code; waits until the cart holds `baris` lines. */
async function tambah(u: U, kode: string, nama: RegExp, baris: number) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, kode);
  await screen.findByRole("option", { name: nama });
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(baris));
}
const hpl = (u: U, baris = 1) => tambah(u, "HPL-0001", /HPL Putih/, baris);
const cat = (u: U, baris = 2) => tambah(u, "CAT-0005", /Cat Tembok/, baris);
const lem = (u: U, baris = 2) => tambah(u, "LEM-0001", /Lem Kuning/, baris);
async function ubahQty(u: U, baris: number, qty: string) {
  const q = screen.getByLabelText(`Qty baris ${baris}`);
  await u.clear(q);
  await u.type(q, `${qty}{Enter}`);
}
const simpan = (u: U) => u.click(screen.getByRole("button", { name: "Proses (F9)" }));
const metode = (u: U, nama: string, toko: string) => u.click(screen.getByRole("button", { name: `${nama} ${toko}` }));
/** The two-store cart of the worked example: HPL-0001 ×1 (CV, 185.000) and CAT-0005 ×2 (Toko Dua, 190.000), total 375.000. */
async function keranjangContoh(u: U) {
  await hpl(u);
  await cat(u);
  await ubahQty(u, 2, "2");
  await waitFor(() => expect(angkaDari("total")).toBe(375_000));
}
const tulis2 = (u: U, label: string, nilai: string) => u.type(screen.getByLabelText(label), nilai);
/** The latest simpan_keranjang the screen sent. */
const terakhir = (a: AdapterPalsu) => log(a, "simpan_keranjang").at(-1)!;
const bagianDari = (l: { muatan: M }) => l.muatan.bagian as M[];
const stok = async (a: AdapterPalsu, toko: string, kode: string) => Number((await satuanDari(a, toko, kode)).stokDasar);

// ---------------------------------------------------------------- the cart's own arithmetic, no screen

describe("the cart split and the cash allocation (pure)", () => {
  it("shares one uang diterima over the cash parts: each part before the last gets its own total, the last gets the rest", () => {
    expect(bagiUangDiterima([{ tunai: true, total: 185_000 }, { tunai: true, total: 190_000 }], 400_000)).toEqual([185_000, 215_000]);
    expect(bagiUangDiterima([{ tunai: true, total: 185_000 }, { tunai: true, total: 190_000 }], 375_000)).toEqual([185_000, 190_000]);
    // one cash part: it takes everything typed (the change is the whole change); the transfer part has none
    expect(bagiUangDiterima([{ tunai: false, total: 185_000 }, { tunai: true, total: 190_000 }], 200_000)).toEqual([null, 200_000]);
    expect(bagiUangDiterima([{ tunai: true, total: 185_000 }, { tunai: false, total: 190_000 }], 200_000)).toEqual([200_000, null]);
    // nothing typed, or no cash part: nothing is shared out (the payload reads null as "exactly the total")
    expect(bagiUangDiterima([{ tunai: true, total: 1 }, { tunai: true, total: 2 }], null)).toEqual([null, null]);
    expect(bagiUangDiterima([{ tunai: false, total: 1 }, { tunai: false, total: 2 }], 500)).toEqual([null, null]);
  });

  it("a cart back at one store loses every approval of its stores, tempo included; an approval refused by the database is dropped by its id only", () => {
    const k0 = keranjangKosong(kunciBaru());
    const k = { ...k0, bayarToko: {
      [CV]: { ...BAYAR_AWAL, diskon: 5, persetujuanDiskonId: "d1", persetujuanTempoId: "t1" },
      [TOKO2]: { ...BAYAR_AWAL, ongkir: 7, persetujuanOngkirId: "o1", persetujuanTempoId: "t2" },
    } };
    expect(kembaliSatuToko(k).bayarToko).toEqual({});
    const t = tanpaPersetujuan(k, "t2").bayarToko;
    expect(t[CV]).toMatchObject({ persetujuanDiskonId: "d1", persetujuanTempoId: "t1" });
    expect(t[TOKO2]).toMatchObject({ persetujuanOngkirId: "o1", persetujuanTempoId: null });
  });

  it("splits the cart by each line's store only, each part priced by the single-store arithmetic with that store's terms", async () => {
    const a = await siap();
    const h = await satuanDari(a, CV, "HPL-0001");
    const c = await satuanDari(a, TOKO2, "CAT-0005");
    const baris = (s: typeof h, qty: string, toko: string) => ({ barangId: s.barangId, satuanJualId: s.satuanJualId, tokoId: toko, qty });
    let k = keranjangKosong(kunciBaru());
    k = { ...k, baris: tambahBaris(tambahBaris([], baris(c, "2", TOKO2)), baris(h, "1", CV)) };   // the Toko Dua line is first
    const satuan = (id: string) => (id === h.satuanJualId ? h : id === c.satuanJualId ? c : null);
    const bagian = pecahKeranjang(k, satuan, () => null);
    expect(bagian.map((p) => [p.tokoId, p.idx, p.h.subtotal, p.h.total])).toEqual([[CV, [1], 185_000, 185_000], [TOKO2, [0], 190_000, 190_000]]);
    expect(bagian[0]!.h).toEqual(hitungKeranjang(bagian[0]!.sub, satuan));
    const m = muatanKeranjang({ ...k, uangDiterima: 400_000 }, bagian, { mintaCetak: false, perangkat: "PC kasir" });
    expect(skemaMuatan("simpan_keranjang")!.safeParse(m).success).toBe(true);
  });
});

// ---------------------------------------------------------------- the fake backend's simpan_keranjang

describe("simpan_keranjang in the fake backend (the database's order of checks and refusal shapes)", () => {
  async function bagian(a: AdapterPalsu, qtyHpl = "1", qtyCat = "2") {
    const h = await satuanDari(a, CV, "HPL-0001");
    const c = await satuanDari(a, TOKO2, "CAT-0005");
    const { versi: _v, ...nCv } = muatanTunai(h, qtyHpl, 185_000 * Number(qtyHpl));
    const { versi: _w, ...nT2 } = muatanTunai(c, qtyCat, 95_000 * Number(qtyCat));
    return [{ toko_id: CV, ...nCv }, { toko_id: TOKO2, ...nT2 }];
  }
  const muat = (bagianIsi: M[], kid = crypto.randomUUID()) => ({ versi: 1, keranjang_id: kid, bagian: bagianIsi });

  it("saves two notas in ascending store id, each with its own number, drawer, stock and print id; a replay is the same answer", async () => {
    const a = await siap({ perangkat: "Ponsel" });
    const b = (await bagian(a)).map((x) => ({ ...x, minta_cetak: true }));
    const kunci = kunciBaru();
    const m = muat(b);
    const j = await a.aksiSekali("simpan_keranjang", TOKO2, kunci, m);
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    const d = j.data as { nota: M[]; keranjang_id: string; bagian: { toko_id: string; antrian_cetak_id: string | null }[] };
    expect(d.nota.map((n) => [n.toko_id, n.nomor, n.total])).toEqual([[CV, "INV-270202-001", 185_000], [TOKO2, "TK2-270202-001", 190_000]]);
    expect(d.keranjang_id).toBe(m.keranjang_id);
    expect(d.bagian.map((x) => x.toko_id)).toEqual([CV, TOKO2]);
    expect(d.bagian.every((x) => typeof x.antrian_cetak_id === "string")).toBe(true);
    expect((await a.antrianCetak(CV)).map((x) => x.nota?.nomor)).toEqual(["INV-270202-001"]);
    expect((await a.antrianCetak(TOKO2)).map((x) => x.nota?.nomor)).toEqual(["TK2-270202-001"]);
    expect(await stok(a, CV, "HPL-0001")).toBe(39);
    expect(await stok(a, TOKO2, "CAT-0005")).toBe(10);
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 185_000, uangSeharusnya: 685_000 });
    expect((await a.sesiKasAktif(TOKO2)).sesi).toMatchObject({ penjualanTunai: 190_000, uangSeharusnya: 690_000 });
    // the same key and payload again: a replay, nothing new
    expect(await a.aksiSekali("simpan_keranjang", TOKO2, kunci, m)).toMatchObject({ ok: true, ulangan: true });
    expect(await a.notaByKunci(CV, kunci)).toHaveLength(1);
    expect(await a.notaByKunci(TOKO2, kunci)).toHaveLength(1);
    // the same key under another store or payload: refused, nothing written
    expect(await a.aksiSekali("simpan_keranjang", CV, kunci, m)).toMatchObject({ ok: false, kode: "KUNCI_SUDAH_DIPAKAI" });
    expect(await a.aksiSekali("simpan_keranjang", TOKO2, kunci, muat(b))).toMatchObject({ ok: false, kode: "KUNCI_SUDAH_DIPAKAI" });
    // another key with the same keranjang_id: the cart is already saved
    expect(await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), m)).toMatchObject({
      ok: false, kode: "KERANJANG_TIDAK_VALID", rincian: { sebab: "sudah_disimpan", keranjang_id: m.keranjang_id, toko_id: CV, nomor: "INV-270202-001" },
    });
    expect(await stok(a, TOKO2, "CAT-0005")).toBe(10);
  });

  it("refuses a payload that is not two parts of two different stores, with the envelope store one of them", async () => {
    const a = await siap();
    const b = await bagian(a);
    const kode = async (toko: string, m: M) => { const j = await a.aksiSekali("simpan_keranjang", toko, kunciBaru(), m); return [j.kode, j.rincian]; };
    expect(await kode(CV, muat([b[0]!]))).toEqual(["KERANJANG_TIDAK_VALID", { sebab: "jumlah_bagian", jumlah: 1 }]);
    expect(await kode(CV, muat([b[0]!, b[0]!]))).toEqual(["KERANJANG_TIDAK_VALID", { sebab: "toko_sama", toko_bagian: CV }]);   // no toko_id: the caller is not yet checked in that store
    const lain = "0c0f0000-0000-4000-8000-0000000000c9";
    expect(await kode(TOKO2, muat([b[0]!, { ...b[0]!, toko_id: lain }]))).toMatchObject(["KERANJANG_TIDAK_VALID", { sebab: "toko_amplop", toko_amplop: TOKO2 }]);
    expect(await kode(CV, { versi: 1, keranjang_id: "bukan-uuid", bagian: b })).toEqual(["MUATAN_TIDAK_VALID", { kolom: "keranjang_id" }]);
    expect(await kode(CV, muat([{ ...b[0]!, versi: 1 }, b[1]!]))).toEqual(["MUATAN_TIDAK_VALID", { kolom: "versi", toko_id: CV }]);
    expect(log(a, "simpan_keranjang")).toHaveLength(5);
    expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
    expect(await a.riwayatHariIni(TOKO2, 10, 0)).toEqual([]);
  });

  it("one cart is one buyer: parts naming different customers are refused (pelanggan_beda) after both parts are read and before a saved keranjang_id", async () => {
    const a = await siap();
    const b = await bagian(a);
    const andi = (await a.daftarPelanggan(CV, "Andi", 5, 0))[0]!.pelangganId;
    const umum = (await a.daftarPelanggan(CV, "Umum", 5, 0))[0]!.pelangganId;
    const kode = async (m: M) => { const j = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), m); return [j.kode, j.rincian]; };
    const beda = [{ ...b[0]!, pelanggan_id: andi }, b[1]!];
    expect(await kode(muat(beda))).toEqual(["KERANJANG_TIDAK_VALID", { sebab: "pelanggan_beda" }]);
    expect(await kode(muat([b[0]!, { ...b[1]!, pelanggan_id: andi }]))).toEqual(["KERANJANG_TIDAK_VALID", { sebab: "pelanggan_beda" }]);
    // a part's own field error is answered first, naming its store
    const rusak = [beda[0]!, { ...b[1]!, baris: [{ ...((b[1] as M).baris as M[])[0]!, qty: "dua" }] }];
    expect(await kode(muat(rusak))).toEqual(["MUATAN_TIDAK_VALID", { kolom: "baris[1].qty", toko_id: TOKO2 }]);
    expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
    // none and the Umum customer are the same buyer
    const kid = crypto.randomUUID();
    const ok = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), muat([{ ...b[0]!, pelanggan_id: umum }, b[1]!], kid));
    expect(ok.ok, JSON.stringify([ok.kode, ok.rincian])).toBe(true);
    // a keranjang_id already saved: pelanggan_beda is judged first
    expect(await kode(muat(beda, kid))).toEqual(["KERANJANG_TIDAK_VALID", { sebab: "pelanggan_beda" }]);
    expect(await kode(muat(b, kid))).toMatchObject(["KERANJANG_TIDAK_VALID", { sebab: "sudah_disimpan" }]);
  });

  it("both or none: a refusal in either part saves nothing and names that part's store (rincian.toko_id)", async () => {
    const a = await siap({ toko: [CV] });                              // Toko Dua's drawer is closed
    const b = await bagian(a);
    const j = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), muat(b));
    expect(j).toMatchObject({ ok: false, kode: "SESI_KAS_BELUM_DIBUKA", rincian: { toko_id: TOKO2 } });
    expect(await stok(a, CV, "HPL-0001")).toBe(40);                    // the CV part was undone with it
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 0 });
    expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
    // the lower store's part refused first: its own total is wrong
    const salah = [{ ...b[0]!, total_tampil: 1 }, b[1]!];
    expect(await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), muat(salah))).toMatchObject({ ok: false, kode: "HARGA_BERUBAH", rincian: { toko_id: CV, total: 185_000 } });
    // the numbers of a refused cart are not used up: the next sale of CV is number 1
    await a.aksiSekali("buka_sesi_kas", TOKO2, kunciBaru(), { versi: 1, modal_awal: 0 });
    const ok = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), muat(b));
    expect((ok.data as { nota: M[] }).nota.map((n) => n.nomor)).toEqual(["INV-270202-001", "TK2-270202-001"]);
  });
});

// ---------------------------------------------------------------- the screen

describe("the Kasir screen with items of both stores", () => {
  it("cash: each store's total under its name, one uang diterima shared out exactly (185.000 + 215.000 for 375.000 given 400.000), two notas, each store's own stock and drawer", async () => {
    const u = userEvent.setup();
    const a = await siap();
    const sebelum = { hpl: await satuanDari(a, CV, "HPL-0001"), cat: await satuanDari(a, TOKO2, "CAT-0005") };
    pasang(a);
    await keranjangContoh(u);
    // each store's subtotal and total under its name, and the grand total
    const cvTotal = screen.getByTestId(`total-toko-${CV}`);
    const t2Total = screen.getByTestId(`total-toko-${TOKO2}`);
    expect(within(cvTotal).getByText(NAMA_CV)).toBeTruthy();
    expect(cvTotal.textContent).toContain("Subtotal Rp 185.000");
    expect(cvTotal.textContent).toContain("Total Rp 185.000");
    expect(within(t2Total).getByText(NAMA_T2)).toBeTruthy();
    expect(t2Total.textContent).toContain("Total Rp 190.000");
    // cash for both (the default); 400.000 given: the change is the whole change, 25.000
    await u.type(screen.getByLabelText("Uang diterima"), "400000");
    await waitFor(() => expect(screen.getByTestId("kembalian").textContent).toBe("Rp 25.000"));
    // not enough cash: blocked on the device, nothing sent
    await u.clear(screen.getByLabelText("Uang diterima"));
    await u.type(screen.getByLabelText("Uang diterima"), "300000");
    await simpan(u);
    await screen.findByText("Uang diterima kurang dari jumlah");
    expect(log(a, "simpan_keranjang")).toHaveLength(0);
    await u.clear(screen.getByLabelText("Uang diterima"));
    await u.type(screen.getByLabelText("Uang diterima"), "400000");
    const katalogSejak = vi.spyOn(a, "katalogKasirSejak");
    await simpan(u);
    // the answer: both numbers with their store names in the print view
    expect((await screen.findByTestId("nomor-nota")).textContent).toBe("CV CONTOH JAYA: INV-270202-001");
    expect(screen.getByTestId("nomor-nota-2").textContent).toBe("TOKO CONTOH DUA: TK2-270202-001");
    expect(log(a, "simpan_nota")).toHaveLength(0);
    expect(log(a, "simpan_keranjang")).toHaveLength(1);
    const l = terakhir(a);
    const [pCv, pT2] = bagianDari(l);
    expect(l.muatan).toEqual({
      versi: 1,
      keranjang_id: expect.stringMatching(UUID),
      bagian: [
        {
          toko_id: CV, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
          baris: [{ barang_id: sebelum.hpl.barangId, satuan_jual_id: sebelum.hpl.satuanJualId, qty: "1", harga_manual: null }],
          diskon_nota: null, ongkir: 0, persetujuan_ongkir_id: null,
          pembayaran: [{ metode: "tunai", jumlah: 185_000, uang_diterima: 185_000, referensi: null }],
          persetujuan_tempo_id: null, komisi: null, proyek_id: null, total_tampil: 185_000, minta_cetak: false, salinan: null, perangkat: "PC kasir", catatan: null,
        },
        {
          toko_id: TOKO2, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
          baris: [{ barang_id: sebelum.cat.barangId, satuan_jual_id: sebelum.cat.satuanJualId, qty: "2", harga_manual: null }],
          diskon_nota: null, ongkir: 0, persetujuan_ongkir_id: null,
          pembayaran: [{ metode: "tunai", jumlah: 190_000, uang_diterima: 215_000, referensi: null }],
          persetujuan_tempo_id: null, komisi: null, proyek_id: null, total_tampil: 190_000, minta_cetak: false, salinan: null, perangkat: "PC kasir", catatan: null,
        },
      ],
    });
    expect(pCv!.toko_id).toBe(CV);
    expect(pT2!.toko_id).toBe(TOKO2);
    // the fake: one nota per store on the same key, each store's own number, stock moved only in the owning store
    const kunci = l.kunci;
    const [nCv] = await a.notaByKunci(CV, kunci);
    const [nT2] = await a.notaByKunci(TOKO2, kunci);
    expect(nCv).toMatchObject({ nomor: "INV-270202-001", toko_id: CV, total: 185_000 });
    expect(nT2).toMatchObject({ nomor: "TK2-270202-001", toko_id: TOKO2, total: 190_000 });
    expect(nCv!.baris.map((x) => x.kode_barang)).toEqual(["HPL-0001"]);
    expect(nT2!.baris.map((x) => x.kode_barang)).toEqual(["CAT-0005"]);
    expect(await stok(a, CV, "HPL-0001")).toBe(39);
    expect(await stok(a, TOKO2, "CAT-0005")).toBe(10);
    expect(await stok(a, CV, "LEM-0001")).toBe(30);
    // the change is exact: 185.000 given for 185.000 (none), 215.000 given for 190.000 (25.000)
    expect(nCv!.pembayaran[0]).toMatchObject({ metode: "tunai", jumlah: 185_000, uang_diterima: 185_000, kembalian: 0 });
    expect(nT2!.pembayaran[0]).toMatchObject({ metode: "tunai", jumlah: 190_000, uang_diterima: 215_000, kembalian: 25_000 });
    // each store's drawer got only its own sale
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 185_000, uangSeharusnya: 685_000 });
    expect((await a.sesiKasAktif(TOKO2)).sesi).toMatchObject({ penjualanTunai: 190_000, uangSeharusnya: 690_000 });
    // both device copies are read again
    await waitFor(() => {
      const toko = katalogSejak.mock.calls.map((c) => c[0]);
      expect(toko).toContain(CV);
      expect(toko).toContain(TOKO2);
    });
  }, 30_000);

  it("transfer for both: two transfers with two references, each store's own amount, no cash", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await keranjangContoh(u);
    await metode(u, "Transfer", NAMA_CV);
    await metode(u, "Transfer", NAMA_T2);
    expect(screen.getByTestId("dua-transfer").textContent).toBe(`Dua transfer terpisah: ${NAMA_CV} Rp 185.000 dan ${NAMA_T2} Rp 190.000`);
    expect(screen.queryByLabelText("Uang diterima")).toBeNull();      // no cash part, no cash box
    // a reference is asked for each store
    await u.type(screen.getByLabelText(`Referensi transfer ${NAMA_CV}`), "TRF-A-100");
    await simpan(u);
    await screen.findByText(`Isi referensi transfer ${NAMA_T2}`);
    expect(log(a, "simpan_keranjang")).toHaveLength(0);
    await u.type(screen.getByLabelText(`Referensi transfer ${NAMA_T2}`), "TRF-B-200");
    await simpan(u);
    await screen.findByTestId("nomor-nota-2");
    const [pCv, pT2] = bagianDari(terakhir(a));
    expect(pCv!.pembayaran).toEqual([{ metode: "transfer", jumlah: 185_000, uang_diterima: null, referensi: "TRF-A-100" }]);
    expect(pT2!.pembayaran).toEqual([{ metode: "transfer", jumlah: 190_000, uang_diterima: null, referensi: "TRF-B-200" }]);
    const kunci = terakhir(a).kunci;
    expect((await a.notaByKunci(CV, kunci))[0]!.pembayaran[0]).toMatchObject({ metode: "transfer", jumlah: 185_000, referensi: "TRF-A-100" });
    expect((await a.notaByKunci(TOKO2, kunci))[0]!.pembayaran[0]).toMatchObject({ metode: "transfer", jumlah: 190_000, referensi: "TRF-B-200" });
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 0, uangSeharusnya: 500_000 });
    expect((await a.sesiKasAktif(TOKO2)).sesi).toMatchObject({ penjualanTunai: 0, uangSeharusnya: 500_000 });
  }, 30_000);

  it("a method per store: cash for one, transfer for the other; the single uang diterima goes to the cash part alone", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await keranjangContoh(u);
    await metode(u, "Transfer", NAMA_CV);
    await u.type(screen.getByLabelText(`Referensi transfer ${NAMA_CV}`), "TRF-1");
    await u.type(screen.getByLabelText("Uang diterima"), "200000");
    await waitFor(() => expect(screen.getByTestId("kembalian").textContent).toBe("Rp 10.000"));   // 200.000 - Toko Dua's 190.000
    await simpan(u);
    await screen.findByTestId("nomor-nota-2");
    const [pCv, pT2] = bagianDari(terakhir(a));
    expect(pCv!.pembayaran).toEqual([{ metode: "transfer", jumlah: 185_000, uang_diterima: null, referensi: "TRF-1" }]);
    expect(pT2!.pembayaran).toEqual([{ metode: "tunai", jumlah: 190_000, uang_diterima: 200_000, referensi: null }]);
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 0 });
    expect((await a.sesiKasAktif(TOKO2)).sesi).toMatchObject({ penjualanTunai: 190_000 });
  }, 30_000);

  it("faktur, paper mode and hold are off in a two-store cart, with the note; the discount and delivery fee become one box per store; all as before in a one-store cart", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    expect(dis(screen.getByLabelText("Diskon nota"))).toBe(false);
    expect(dis(screen.getByLabelText("Ongkos kirim"))).toBe(false);
    expect(dis(screen.getByRole("checkbox", { name: "Faktur pajak" }))).toBe(false);
    expect(dis(screen.getByRole("button", { name: "Nota kertas" }))).toBe(false);
    expect(dis(screen.getByRole("button", { name: "Tahan" }))).toBe(false);
    expect(screen.queryByTestId("catatan-dua-toko")).toBeNull();
    await cat(u);
    // the single boxes give way to one box per store, each under that store's name
    expect(screen.queryByLabelText("Diskon nota")).toBeNull();
    expect(screen.queryByLabelText("Ongkos kirim")).toBeNull();
    for (const nama of [NAMA_CV, NAMA_T2]) {
      const g = screen.getByRole("group", { name: `Toko ${nama}` });
      expect(dis(within(g).getByLabelText(`Diskon nota ${nama}`))).toBe(false);
      expect(dis(within(g).getByLabelText(`Ongkos kirim ${nama}`))).toBe(false);
      expect(dis(within(g).getByRole("button", { name: `Ongkir cepat ${nama}` }))).toBe(false);
    }
    expect(dis(screen.getByRole("checkbox", { name: "Faktur pajak" }))).toBe(true);
    expect(dis(screen.getByRole("button", { name: "Nota kertas" }))).toBe(true);
    expect(dis(screen.getByRole("button", { name: "Tahan" }))).toBe(true);
    // [rev 3.16] the price of a line: a manual price needs no approval (decision 286), so it stays on in a two-store cart
    expect(dis(screen.getAllByRole("button", { name: /^\d/ })[0]!)).toBe(false);
    expect(screen.getByTestId("catatan-dua-toko").textContent).toContain("Untuk keranjang dua toko: simpan per toko");
    // the note names what is still off; a manual price is no longer one of them
    expect(screen.getByTestId("catatan-dua-toko").textContent).toContain("Dimatikan: faktur pajak, nota kertas, tahan.");
    expect(screen.getByTestId("catatan-dua-toko").textContent).not.toContain("harga manual");
    // back to one store: they are on again
    await u.click(screen.getByRole("button", { name: "Hapus baris 2" }));
    await waitFor(() => expect(screen.queryByTestId("catatan-dua-toko")).toBeNull());
    expect(dis(screen.getByLabelText("Diskon nota"))).toBe(false);
    expect(dis(screen.getByRole("button", { name: "Tahan" }))).toBe(false);
    expect(screen.queryByRole("group", { name: `Toko ${NAMA_CV}` })).toBeNull();
  }, 30_000);

  it("[rev 3.16] a manual price in a two-store cart: no approval, marked on its line, sent in its own store's part only", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await keranjangContoh(u);
    // the CAT line (Toko Dua, 2 x 95.000) gets a typed 90.000
    await hargaManual(u, within(screen.getAllByTestId("baris-keranjang")[1]!).getByTitle("Harga manual"), "90000");
    await waitFor(() => expect(totalToko(TOKO2)).toBe(180_000));
    expect(totalToko(CV)).toBe(185_000);
    expect(within(screen.getAllByTestId("baris-keranjang")[1]!).getByTestId("harga-manual").textContent).toBe("harga manual");
    expect(within(screen.getAllByTestId("baris-keranjang")[0]!).queryByTestId("harga-manual")).toBeNull();
    expect(screen.queryByRole("button", { name: /perlu persetujuan/ })).toBeNull();
    await simpan(u);
    await screen.findByTestId("nomor-nota-2");
    expect(log(a, "minta_persetujuan")).toHaveLength(0);
    const [pCv, pT2] = bagianDari(terakhir(a));
    expect((pCv!.baris as M[])[0]!.harga_manual).toBeNull();
    expect((pT2!.baris as M[])[0]!.harga_manual).toEqual({ harga: 90_000 });
    expect(pT2!.total_tampil).toBe(180_000);
    const [nT2] = await a.notaByKunci(TOKO2, terakhir(a).kunci);
    expect(nT2!.baris[0]).toMatchObject({ harga_satuan: 90_000, sumber_harga: "manual", tingkat_dipakai: null });
  }, 30_000);

  it("[rev 3.16] a held cart keeps a typed price: Tahan, Ditahan, Lanjutkan shows it with its mark and saves it as harga_manual", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    // HPL-0001 is 185.000 in the catalogue; the cashier types 170.000, then holds the cart under a name
    const prompt = vi.spyOn(window, "prompt");
    await hargaManual(u, within(screen.getAllByTestId("baris-keranjang")[0]!).getByTitle("Harga manual"), "170000");
    await waitFor(() => expect(angkaDari("total")).toBe(170_000));
    await tahanDengan(u, "Pak Contoh");
    await waitFor(() => expect(log(a, "tahan_nota")).toHaveLength(1));
    expect(((log(a, "tahan_nota")[0]!.muatan.keranjang as M).baris as M[])[0]!.harga_manual).toEqual({ harga: 170_000 });
    expect(prompt).not.toHaveBeenCalled();   // no window.prompt is left in Kasir
    await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
    await u.click(screen.getByRole("link", { name: /Ditahan/ }));
    await u.click(await screen.findByRole("button", { name: "Lanjutkan" }));
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    const baris = screen.getAllByTestId("baris-keranjang")[0]!;
    expect(within(baris).getByTestId("harga-manual").textContent).toBe("harga manual");
    expect(within(baris).getByTitle("Harga manual").textContent).toBe("170.000");
    await waitFor(() => expect(angkaDari("total")).toBe(170_000));
    await simpan(u);
    await screen.findByTestId("nomor-nota");
    const kirim = log(a, "simpan_nota").at(-1)!;
    expect((kirim.muatan.baris as M[])[0]!.harga_manual).toEqual({ harga: 170_000 });
    expect(kirim.muatan.total_tampil).toBe(170_000);
  }, 30_000);

  it("the till refuses a typed price the database refuses (over 9.000.000.000.000, 1,5, negative): the invalid-price message, the line is unchanged", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    const harga = within(screen.getAllByTestId("baris-keranjang")[0]!).getByTitle("Harga manual");
    for (const t of ["9000000000001", "1,5", "-1"]) {
      await hargaManual(u, harga, t);
      await screen.findByText(PESAN_KODE.HARGA_TIDAK_VALID!);
      expect(screen.queryByTestId("harga-manual")).toBeNull();
      expect(angkaDari("total")).toBe(185_000);
    }
  }, 30_000);

  it("the manual-price dialog is modal and bound to its line: Tab stays inside it, the cart behind is inert, and a cart that changed meanwhile never takes the price", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await cat(u);
    await lem(u, 3);
    const harga = (i: number) => within(screen.getAllByTestId("baris-keranjang")[i]!).getByTitle("Harga manual").textContent;
    const sebelum = [0, 1, 2].map(harga);
    await u.click(within(screen.getAllByTestId("baris-keranjang")[1]!).getByTitle("Harga manual"));
    const dialog = await screen.findByRole("dialog", { name: "Harga manual" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    await u.clear(within(dialog).getByLabelText("Harga manual per satuan"));
    await u.type(within(dialog).getByLabelText("Harga manual per satuan"), "90000");
    // Tab and Shift+Tab never leave the dialog
    for (let n = 0; n < 6; n++) { await u.tab(); expect(dialog.contains(document.activeElement), `Tab ${n}`).toBe(true); }
    for (let n = 0; n < 6; n++) { await u.tab({ shift: true }); expect(dialog.contains(document.activeElement), `Shift+Tab ${n}`).toBe(true); }
    // what is behind it is inert
    expect(screen.getByLabelText("Hapus baris 1", { selector: "button" }).closest("[inert]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Kosongkan" }).closest("[inert]")).not.toBeNull();
    // the cart changes behind the dialog (a click that reaches it anyway): line 1 goes, so index 2 is now another line
    fireEvent.click(screen.getByLabelText("Hapus baris 1", { selector: "button" }));
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2));
    const sesudah = [0, 1].map(harga);
    within(dialog).getByLabelText("Harga manual per satuan").focus();
    await u.keyboard("{Enter}");
    expect(screen.queryByRole("dialog", { name: "Harga manual" })).toBeNull();
    // nothing was changed: no line carries a manual price, every price is as it was
    expect(screen.queryAllByTestId("harga-manual")).toHaveLength(0);
    expect([0, 1].map(harga)).toEqual(sesudah);
    expect(sesudah).toEqual([sebelum[1], sebelum[2]]);
  }, 30_000);

  it("a discount and a delivery fee set before the second store's item came block the save, named; nothing is dropped; removing them saves", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await u.type(screen.getByLabelText("Diskon nota"), "1000");
    await u.type(screen.getByLabelText("Ongkos kirim"), "10000");
    await cat(u);
    // still there and still editable, so the cashier can remove them
    expect((screen.getByLabelText("Diskon nota") as HTMLInputElement).value).toBe("1.000");
    expect(dis(screen.getByLabelText("Diskon nota"))).toBe(false);
    // no store is guessed for them: each store's own boxes start empty
    for (const nama of [NAMA_CV, NAMA_T2]) {
      expect((screen.getByLabelText(`Diskon nota ${nama}`) as HTMLInputElement).value).toBe("");
      expect((screen.getByLabelText(`Ongkos kirim ${nama}`) as HTMLInputElement).value).toBe("");
    }
    await simpan(u);
    await screen.findByText("Untuk keranjang dua toko: simpan per toko. Lepaskan dulu: diskon nota, ongkos kirim");
    expect(log(a, "simpan_keranjang")).toHaveLength(0);
    expect((screen.getByLabelText("Diskon nota") as HTMLInputElement).value).toBe("1.000");
    await u.clear(screen.getByLabelText("Diskon nota"));
    await u.clear(screen.getByLabelText("Ongkos kirim"));
    await waitFor(() => expect(screen.queryByLabelText("Diskon nota")).toBeNull());
    await simpan(u);
    await screen.findByTestId("nomor-nota-2");
    const [pCv, pT2] = bagianDari(terakhir(a));
    expect([pCv!.diskon_nota, pCv!.ongkir, pT2!.diskon_nota, pT2!.ongkir]).toEqual([null, 0, null, 0]);
  }, 30_000);

  it("a refusal in one part saves nothing in either store and names that store; the cart and its key stay", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await keranjangContoh(u);
    a.ubahHarga("CAT-0005", 99_000);           // Toko Dua's price changed since the device copy
    await simpan(u);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("HARGA_BERUBAH")).toBeTruthy();
    expect(within(alert).getByTestId("tolak-toko").textContent).toBe(`Toko: ${NAMA_T2}`);
    const l = terakhir(a);
    expect(await a.notaByKunci(CV, l.kunci)).toEqual([]);
    expect(await a.notaByKunci(TOKO2, l.kunci)).toEqual([]);
    expect(await stok(a, CV, "HPL-0001")).toBe(40);
    expect(await stok(a, TOKO2, "CAT-0005")).toBe(12);
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 0 });
    // the cart stays; the second price is read again and the same key saves
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(2);
    await waitFor(() => expect(angkaDari("total")).toBe(185_000 + 198_000));
    await simpan(u);
    await screen.findByTestId("nomor-nota-2");
    expect(new Set(log(a, "simpan_keranjang").map((x) => x.kunci)).size).toBe(1);
    expect(log(a, "simpan_keranjang")[1]!.muatan.keranjang_id).toBe(log(a, "simpan_keranjang")[0]!.muatan.keranjang_id);
    expect((await a.notaByKunci(TOKO2, l.kunci))[0]).toMatchObject({ total: 198_000 });
  }, 30_000);

  it("the cash drawer of one store is closed: the whole cart is refused, naming that store, and the other store's drawer is untouched", async () => {
    const u = userEvent.setup();
    const a = await siap({ toko: [CV] });
    pasang(a);
    await keranjangContoh(u);
    await simpan(u);
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("SESI_KAS_BELUM_DIBUKA")).toBeTruthy();
    expect(within(alert).getByTestId("tolak-toko").textContent).toBe(`Toko: ${NAMA_T2}`);
    expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
    expect(await stok(a, CV, "HPL-0001")).toBe(40);
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 0, uangSeharusnya: 500_000 });
    // transfer for the store whose drawer is closed: the cash part alone needs a drawer
    await metode(u, "Transfer", NAMA_T2);
    await u.type(screen.getByLabelText(`Referensi transfer ${NAMA_T2}`), "TRF-9");
    await simpan(u);
    await screen.findByTestId("nomor-nota-2");
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 185_000 });
  }, 30_000);

  it("the customer is one for both parts; tempo follows each store's own terms (allowed in one, not in the other)", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await cat(u);
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang"));
    // CV knows the customer as tukang (HPL 178.000); Toko Dua has no terms for them: standard price, no tempo
    await waitFor(() => expect(totalToko(CV)).toBe(178_000));
    expect(totalToko(TOKO2)).toBe(95_000);
    await metode(u, "Tempo", NAMA_T2);
    await simpan(u);
    await screen.findByText(`Tempo ${NAMA_T2} perlu persetujuan: minta persetujuannya di pembayaran ${NAMA_T2}`);
    expect(log(a, "simpan_keranjang")).toHaveLength(0);
    await metode(u, "Tunai", NAMA_T2);
    await metode(u, "Tempo", NAMA_CV);
    await simpan(u);
    await screen.findByTestId("nomor-nota-2");
    const [pCv, pT2] = bagianDari(terakhir(a));
    expect([pCv!.pelanggan_id, pT2!.pelanggan_id]).toEqual([expect.stringMatching(UUID), pCv!.pelanggan_id]);
    expect(pCv).toMatchObject({ total_tampil: 178_000, pembayaran: [{ metode: "tempo", jumlah: 178_000, uang_diterima: null }], persetujuan_tempo_id: null });
    expect(pT2).toMatchObject({ total_tampil: 95_000, pembayaran: [{ metode: "tunai", jumlah: 95_000, uang_diterima: 95_000 }] });
    const kunci = terakhir(a).kunci;
    const nCv = (await a.notaByKunci(CV, kunci))[0]!;
    expect(nCv).toMatchObject({ total: 178_000, tingkat_harga: "tukang", jatuh_tempo: "2027-03-04" });
    expect((await a.notaByKunci(TOKO2, kunci))[0]).toMatchObject({ total: 95_000, tingkat_harga: "standar", pelanggan_id: nCv.pelanggan_id });
    expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 0 });      // tempo: no cash in CV's drawer
    expect((await a.sesiKasAktif(TOKO2)).sesi).toMatchObject({ penjualanTunai: 95_000 });
  }, 30_000);

  it("tempo that needs an approval in one store: the approval is asked in that store for that part's total, then the cart saves", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await cat(u);
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
    await waitFor(() => expect(totalToko(CV)).toBe(178_000));
    await metode(u, "Tempo", NAMA_T2);          // Toko Dua has no tempo terms for this customer
    await u.click(screen.getByRole("button", { name: `Tempo ${NAMA_T2}: perlu persetujuan` }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "pelanggan lama");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.type(within(d).getByLabelText("Catatan penyetuju"), "pelanggan lama, dijamin");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
    const minta = log(a, "minta_persetujuan");
    expect(minta).toHaveLength(1);
    expect(minta[0]!.muatan.rincian).toMatchObject({ total_tampil: 95_000, kunci_perangkat: expect.stringMatching(UUID) });
    await simpan(u);
    await screen.findByTestId("nomor-nota-2");
    const [pCv, pT2] = bagianDari(terakhir(a));
    expect(pCv).toMatchObject({ persetujuan_tempo_id: null, pembayaran: [{ metode: "tunai", jumlah: 178_000 }] });
    expect(pT2).toMatchObject({ persetujuan_tempo_id: expect.stringMatching(UUID), pembayaran: [{ metode: "tempo", jumlah: 95_000 }] });
    expect((await a.notaByKunci(TOKO2, terakhir(a).kunci))[0]!.pembayaran[0]).toMatchObject({ metode: "tempo", jumlah: 95_000 });
  }, 30_000);

  it("a phone: each part asks for its own print, and each store's print list holds its own nota", async () => {
    const u = userEvent.setup();
    const a = await siap({ perangkat: "Ponsel" });
    pasang(a);
    await keranjangContoh(u);
    await simpan(u);
    await screen.findByTestId("nomor-nota-2");
    const b = bagianDari(terakhir(a));
    expect(b.map((x) => [x.minta_cetak, x.perangkat, x.salinan])).toEqual([[true, "Ponsel", null], [true, "Ponsel", null]]);
    const jawab = (await a.jawabanAksi(CV, terakhir(a).kunci)).map((x) => x.jawaban as { data: { bagian: { toko_id: string; antrian_cetak_id: string }[] } });
    const antri = jawab.flatMap((x) => x.data.bagian);
    expect(antri.map((x) => x.toko_id)).toEqual([CV, TOKO2]);
    expect((await a.antrianCetak(CV)).map((x) => [x.id, x.nota?.nomor])).toEqual([[antri[0]!.antrian_cetak_id, "INV-270202-001"]]);
    expect((await a.antrianCetak(TOKO2)).map((x) => [x.id, x.nota?.nomor])).toEqual([[antri[1]!.antrian_cetak_id, "TK2-270202-001"]]);
  }, 30_000);

  it("a one-store cart still sends the plain simpan_nota, unchanged, and the print view shows the one number", async () => {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a);
    await hpl(u);
    await simpan(u);
    expect((await screen.findByTestId("nomor-nota")).textContent).toBe("INV-270202-001");
    expect(screen.queryByTestId("nomor-nota-2")).toBeNull();
    expect(log(a, "simpan_keranjang")).toHaveLength(0);
    const l = log(a, "simpan_nota");
    expect(l).toHaveLength(1);
    expect(l[0]!.muatan).toMatchObject({
      versi: 1, jenis_nota: "eceran", pelanggan_id: null, pembayaran: [{ metode: "tunai", jumlah: 185_000, uang_diterima: 185_000, referensi: null }],
      total_tampil: 185_000, minta_cetak: false, salinan: null, perangkat: "PC kasir", catatan: null, diskon_nota: null, ongkir: 0,
    });
    expect(l[0]!.muatan).not.toHaveProperty("bagian");
    expect(l[0]!.muatan).not.toHaveProperty("keranjang_id");
    expect(await a.notaByKunci(TOKO2, l[0]!.kunci)).toEqual([]);
  }, 30_000);

  describe("each store's nota has its own discount and delivery fee", () => {
    const tulis = async (u: U, label: string, nilai: string) => { await u.type(screen.getByLabelText(label), nilai); };
    /** Approves the open "Persetujuan" dialog of a discount or delivery fee with the senior's PIN. */
    async function setujui(u: U) {
      const d = await screen.findByRole("dialog", { name: "Persetujuan" });
      await u.type(within(d).getByLabelText("Alasan"), "pelanggan besar");
      await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
      const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
      await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
      await u.selectOptions(pilih, "uid-senior-1");
      await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
      await u.click(within(d).getByRole("button", { name: "Setujui" }));
      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
    }

    it("worked example: different discount and delivery fee per store, each part's total, cash shared out exactly, the notas carry their own", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await keranjangContoh(u);                                // CV 185.000, Toko Dua 2 x 95.000 = 190.000
      await tulis(u, `Diskon nota ${NAMA_CV}`, "15000");
      await tulis(u, `Ongkos kirim ${NAMA_CV}`, "25000");
      await tulis(u, `Diskon nota ${NAMA_T2}`, "5000");
      // CV: 185.000 - 15.000 + 25.000 = 195.000; Toko Dua: 190.000 - 5.000 = 185.000; together 380.000
      await waitFor(() => expect(totalToko(CV)).toBe(195_000));
      expect(totalToko(TOKO2)).toBe(185_000);
      expect(angkaDari("total")).toBe(380_000);
      expect(screen.getByTestId(`total-toko-${CV}`).textContent).toContain("Subtotal Rp 185.000");
      await u.type(screen.getByLabelText("Uang diterima"), "400000");
      await waitFor(() => expect(screen.getByTestId("kembalian").textContent).toBe("Rp 20.000"));
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      const [pCv, pT2] = bagianDari(terakhir(a));
      expect(pCv).toMatchObject({
        toko_id: CV, diskon_nota: { jumlah: 15_000, persetujuan_id: null }, ongkir: 25_000, persetujuan_ongkir_id: null, total_tampil: 195_000,
        pembayaran: [{ metode: "tunai", jumlah: 195_000, uang_diterima: 195_000, referensi: null }],
      });
      expect(pT2).toMatchObject({
        toko_id: TOKO2, diskon_nota: { jumlah: 5_000, persetujuan_id: null }, ongkir: 0, persetujuan_ongkir_id: null, total_tampil: 185_000,
        pembayaran: [{ metode: "tunai", jumlah: 185_000, uang_diterima: 205_000, referensi: null }],
      });
      const kunci = terakhir(a).kunci;
      const nCv = (await a.notaByKunci(CV, kunci))[0]!;
      const nT2 = (await a.notaByKunci(TOKO2, kunci))[0]!;
      expect(nCv).toMatchObject({ subtotal: 185_000, diskon: 15_000, ongkir: 25_000, total: 195_000 });
      expect(nT2).toMatchObject({ subtotal: 190_000, diskon: 5_000, ongkir: 0, total: 185_000 });
      expect(nT2.pembayaran[0]).toMatchObject({ jumlah: 185_000, uang_diterima: 205_000, kembalian: 20_000 });
      expect(nCv.pembayaran[0]).toMatchObject({ jumlah: 195_000, uang_diterima: 195_000, kembalian: 0 });
      expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 195_000 });
      expect((await a.sesiKasAktif(TOKO2)).sesi).toMatchObject({ penjualanTunai: 185_000 });
    }, 30_000);

    it("a delivery fee on one store only, by its own shortcut; the other part carries none", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await keranjangContoh(u);
      await u.click(screen.getByRole("button", { name: `Ongkir cepat ${NAMA_T2}` }));
      await waitFor(() => expect(totalToko(TOKO2)).toBe(240_000));
      expect(totalToko(CV)).toBe(185_000);
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      const [pCv, pT2] = bagianDari(terakhir(a));
      expect([pCv!.ongkir, pCv!.diskon_nota, pCv!.total_tampil]).toEqual([0, null, 185_000]);
      expect([pT2!.ongkir, pT2!.diskon_nota, pT2!.total_tampil]).toEqual([50_000, null, 240_000]);
      expect((await a.notaByKunci(CV, terakhir(a).kunci))[0]).toMatchObject({ ongkir: 0, total: 185_000 });
      expect((await a.notaByKunci(TOKO2, terakhir(a).kunci))[0]).toMatchObject({ ongkir: 50_000, total: 240_000 });
    }, 30_000);

    it("a delivery fee over one store's free limit asks the approval in that store only and blocks the save until it is given", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await keranjangContoh(u);
      await tulis(u, `Ongkos kirim ${NAMA_CV}`, "600000");
      await screen.findByRole("button", { name: `Ongkir ${NAMA_CV}: perlu persetujuan` });
      expect(screen.queryByRole("button", { name: `Ongkir ${NAMA_T2}: perlu persetujuan` })).toBeNull();
      await simpan(u);
      await screen.findByText(`Ongkos kirim ${NAMA_CV} melewati batas bebas: minta persetujuannya di kotak ongkos kirim ${NAMA_CV}`);
      expect(log(a, "simpan_keranjang")).toHaveLength(0);
      await u.click(screen.getByRole("button", { name: `Ongkir ${NAMA_CV}: perlu persetujuan` }));
      await setujui(u);
      await screen.findByText(`Ongkir ${NAMA_CV} disetujui`);
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      const [pCv, pT2] = bagianDari(terakhir(a));
      expect(pCv).toMatchObject({ ongkir: 600_000, persetujuan_ongkir_id: expect.stringMatching(UUID), total_tampil: 785_000 });
      expect(pT2).toMatchObject({ ongkir: 0, persetujuan_ongkir_id: null });
    }, 30_000);

    it("a discount over store B's free limit (10 percent of its subtotal) asks approval in store B only; the approved id goes only in B's part", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await keranjangContoh(u);
      await tulis(u, `Diskon nota ${NAMA_CV}`, "15000");        // under 10 percent of 185.000 (18.500): free
      await tulis(u, `Diskon nota ${NAMA_T2}`, "19500");        // over 10 percent of 190.000 (19.000): needs approval
      await waitFor(() => expect(totalToko(TOKO2)).toBe(170_500));
      await screen.findByRole("button", { name: `Diskon ${NAMA_T2}: perlu persetujuan` });
      expect(screen.queryByRole("button", { name: `Diskon ${NAMA_CV}: perlu persetujuan` })).toBeNull();
      await simpan(u);
      await screen.findByText(`Diskon ${NAMA_T2} melewati batas bebas: minta persetujuannya di kotak diskon ${NAMA_T2}`);
      expect(log(a, "simpan_keranjang")).toHaveLength(0);
      await u.click(screen.getByRole("button", { name: `Diskon ${NAMA_T2}: perlu persetujuan` }));
      await setujui(u);
      await screen.findByText(`Diskon ${NAMA_T2} disetujui`);
      // the approval was asked for that store's nota: its total, its discount and the cart's key
      const minta = log(a, "minta_persetujuan");
      expect(minta).toHaveLength(1);
      expect(minta[0]!.muatan).toMatchObject({ jenis_aksi: "diskon", rincian: { total_tampil: 170_500, jumlah: 19_500, subtotal: 190_000, kunci_perangkat: expect.stringMatching(UUID) } });
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      const [pCv, pT2] = bagianDari(terakhir(a));
      expect(pCv!.diskon_nota).toEqual({ jumlah: 15_000, persetujuan_id: null });
      expect(pT2!.diskon_nota).toEqual({ jumlah: 19_500, persetujuan_id: expect.stringMatching(UUID) });
      expect(pT2!.total_tampil).toBe(170_500);
      // the fake used it in store B's own store (an approval of another store would not be found)
      expect((await a.notaByKunci(TOKO2, terakhir(a).kunci))[0]).toMatchObject({ diskon: 19_500, total: 170_500 });
      expect((await a.notaByKunci(CV, terakhir(a).kunci))[0]).toMatchObject({ diskon: 15_000, total: 170_000 });
    }, 30_000);

    it("another customer drops the stores' approvals, as in a one-store cart", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await keranjangContoh(u);
      await tulis(u, `Diskon nota ${NAMA_T2}`, "19500");
      await u.click(await screen.findByRole("button", { name: `Diskon ${NAMA_T2}: perlu persetujuan` }));
      await setujui(u);
      await screen.findByText(`Diskon ${NAMA_T2} disetujui`);
      await u.click(screen.getByRole("button", { name: "Ganti" }));
      await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
      await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
      await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang"));
      await screen.findByRole("button", { name: `Diskon ${NAMA_T2}: perlu persetujuan` });
      expect(screen.queryByText(`Diskon ${NAMA_T2} disetujui`)).toBeNull();
      await simpan(u);
      await screen.findByText(`Diskon ${NAMA_T2} melewati batas bebas: minta persetujuannya di kotak diskon ${NAMA_T2}`);
      expect(log(a, "simpan_keranjang")).toHaveLength(0);
    }, 30_000);

    it("back to one store: the stores' own values are cleared with a note (not moved to the remaining nota); the plain simpan_nota carries none; a second store comes back empty", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await keranjangContoh(u);
      await tulis(u, `Diskon nota ${NAMA_CV}`, "15000");
      await tulis(u, `Ongkos kirim ${NAMA_T2}`, "20000");
      await waitFor(() => expect(angkaDari("total")).toBe(170_000 + 210_000));
      await u.click(screen.getByRole("button", { name: "Hapus baris 2" }));
      await screen.findByText("Diskon nota dan ongkos kirim per toko dilepas karena keranjang kembali satu toko. Isi lagi bila perlu.");
      expect((screen.getByLabelText("Diskon nota") as HTMLInputElement).value).toBe("");
      expect((screen.getByLabelText("Ongkos kirim") as HTMLInputElement).value).toBe("");
      expect(angkaDari("total")).toBe(185_000);
      // a second store's item again: its boxes are empty, nothing came back
      await cat(u);
      expect((screen.getByLabelText(`Diskon nota ${NAMA_CV}`) as HTMLInputElement).value).toBe("");
      expect((screen.getByLabelText(`Ongkos kirim ${NAMA_T2}`) as HTMLInputElement).value).toBe("");
      await u.click(screen.getByRole("button", { name: "Hapus baris 2" }));
      await waitFor(() => expect(screen.queryByRole("group", { name: `Toko ${NAMA_CV}` })).toBeNull());
      await simpan(u);
      await screen.findByTestId("nomor-nota");
      const l = log(a, "simpan_nota");
      expect(l).toHaveLength(1);
      expect(l[0]!.muatan).toMatchObject({ diskon_nota: null, ongkir: 0, total_tampil: 185_000 });
      expect(log(a, "simpan_keranjang")).toHaveLength(0);
    }, 30_000);

    it("the fake applies each part's free limits against that part's own store", async () => {
      const a = await siap();
      const h = await satuanDari(a, CV, "HPL-0001");
      const c = await satuanDari(a, TOKO2, "CAT-0005");
      const parts = (dCv: number, dT2: number) => {
        const { versi: _v, ...nCv } = muatanTunai(h, "1", 185_000 - dCv, { diskon_nota: { jumlah: dCv, persetujuan_id: null } });
        const { versi: _w, ...nT2 } = muatanTunai(c, "2", 190_000 - dT2, { diskon_nota: { jumlah: dT2, persetujuan_id: null } });
        return { versi: 1, keranjang_id: crypto.randomUUID(), bagian: [{ toko_id: CV, ...nCv }, { toko_id: TOKO2, ...nT2 }] };
      };
      // 19.500 is over 10 percent of Toko Dua's 190.000, and 15.000 is under 10 percent of CV's 185.000
      const tolak = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), parts(15_000, 19_500));
      expect(tolak).toMatchObject({ ok: false, kode: "DISKON_PERLU_PERSETUJUAN", rincian: { toko_id: TOKO2, subtotal: 190_000 } });
      // 19.000 is over 10 percent of CV's 185.000 (18.500): the lower store refuses first, naming CV
      expect(await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), parts(19_000, 0))).toMatchObject({ ok: false, kode: "DISKON_PERLU_PERSETUJUAN", rincian: { toko_id: CV, subtotal: 185_000 } });
      expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
      // the same 19.000 is free in Toko Dua (exactly 10 percent of 190.000)
      const ok = await a.aksiSekali("simpan_keranjang", CV, kunciBaru(), parts(15_000, 19_000));
      expect(ok.ok, JSON.stringify([ok.kode, ok.rincian])).toBe(true);
      expect((ok.data as { nota: M[] }).nota.map((n) => [n.diskon, n.total])).toEqual([[15_000, 170_000], [19_000, 171_000]]);
    });
  });

  /** Picks the customer "Pak Andi Tukang" in the cart (tukang in CV; no terms in Toko Dua). */
  async function pilihAndi(u: U) {
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
    await waitFor(() => expect(screen.getByTestId("pelanggan").textContent).toBe("Pak Andi Tukang"));
  }
  /** Asks and gets the tempo approval in the open dialog (the senior decides with a PIN; tempo needs the approver's note). */
  async function setujuiTempo(u: U) {
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "pelanggan lama");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.type(within(d).getByLabelText("Catatan penyetuju"), "dijamin");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
  }

  describe("the other store's terms of the customer", () => {
    /** pelangganById of Toko Dua fails `kali` times, then works. */
    function gagalDulu(a: AdapterPalsu, kali: number) {
      const asli = a.pelangganById.bind(a);
      let sisa = kali;
      const baca = vi.spyOn(a, "pelangganById").mockImplementation(async (toko, id) => {
        if (toko === TOKO2 && sisa > 0) { sisa--; throw new GalatTransport("Failed to fetch"); }
        return asli(toko, id);
      });
      return () => baca.mock.calls.filter((c) => c[0] === TOKO2).length;
    }

    it("a failed read is tried again when Simpan is pressed; the save then goes through with that store's terms", async () => {
      const u = userEvent.setup();
      const a = await siap();
      const bacaan = gagalDulu(a, 1);
      pasang(a);
      await hpl(u);
      await cat(u);
      await pilihAndi(u);
      await screen.findByText(`Pelanggan Pak Andi Tukang tidak bisa dimuat untuk ${NAMA_T2}. Tekan Proses untuk mencoba lagi, atau pilih pelanggan lagi.`);
      await simpan(u);
      await screen.findByText(`Memuat ulang pelanggan Pak Andi Tukang untuk ${NAMA_T2}. Tekan Proses sekali lagi.`);
      await waitFor(() => expect(screen.queryByText(/tidak bisa dimuat untuk/)).toBeNull());
      expect(bacaan()).toBe(2);
      expect(log(a, "simpan_keranjang")).toHaveLength(0);
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      const [pCv, pT2] = bagianDari(terakhir(a));
      expect(pCv).toMatchObject({ total_tampil: 178_000 });
      expect(pT2).toMatchObject({ pelanggan_id: pCv!.pelanggan_id, tingkat_harga: null, total_tampil: 95_000 });
      expect(pCv!.pelanggan_id).toMatch(UUID);
    }, 30_000);

    it("picking the same customer again reads the other store's terms again", async () => {
      const u = userEvent.setup();
      const a = await siap();
      const bacaan = gagalDulu(a, 1);
      pasang(a);
      await hpl(u);
      await cat(u);
      await pilihAndi(u);
      await screen.findByText(/tidak bisa dimuat untuk/);
      expect(bacaan()).toBe(1);
      await pilihAndi(u);
      await waitFor(() => expect(screen.queryByText(/tidak bisa dimuat untuk/)).toBeNull());
      expect(bacaan()).toBe(2);
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      expect(bagianDari(terakhir(a))[1]).toMatchObject({ total_tampil: 95_000 });
    }, 30_000);

    it("a customer with no terms in the other store is sellable there: cash at the standard tier, as in a one-store cart", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await hpl(u);
      await cat(u);
      await pilihAndi(u);
      await waitFor(() => expect(totalToko(CV)).toBe(178_000));
      expect(totalToko(TOKO2)).toBe(95_000);                      // Toko Dua has no terms row for Andi: standard price
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      expect(bagianDari(terakhir(a))[1]).toMatchObject({ pembayaran: [{ metode: "tunai", jumlah: 95_000 }], tingkat_harga: null });
    }, 30_000);
  });

  describe("an approval that no longer fits is dropped, so the cashier can ask again", () => {
    it("one-store cart: a tempo approval asked for 95.000, the quantity then doubled: the refusal drops it, the button returns, a new approval saves", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await cat(u, 1);
      await pilihAndi(u);
      await u.click(screen.getByRole("button", { name: "Tempo" }));      // Toko Dua has no tempo terms for this customer
      await u.click(await screen.findByRole("button", { name: "Tempo: perlu persetujuan" }));
      await setujuiTempo(u);
      await ubahQty(u, 1, "2");
      await waitFor(() => expect(angkaDari("total")).toBe(190_000));
      await simpan(u);
      const alert = await screen.findByRole("alert");
      expect(within(alert).getByText("PERSETUJUAN_TIDAK_COCOK")).toBeTruthy();
      await screen.findByText("Persetujuan tempo tidak berlaku lagi. Minta persetujuan lagi, lalu tekan Proses.");
      await u.click(await screen.findByRole("button", { name: "Tempo: perlu persetujuan" }));
      await setujuiTempo(u);
      await simpan(u);
      await screen.findByTestId("nomor-nota");
      const kirim = log(a, "simpan_nota");
      expect(kirim).toHaveLength(2);
      expect(kirim[1]!.muatan.persetujuan_tempo_id).toMatch(UUID);
      expect(kirim[1]!.muatan.persetujuan_tempo_id).not.toBe(kirim[0]!.muatan.persetujuan_tempo_id);
      expect(kirim[1]!.kunci).toBe(kirim[0]!.kunci);
    }, 30_000);

    it("two-store cart: the same, for that store's approval only (named); the other store's part and approvals stay", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await hpl(u);
      await cat(u);
      await pilihAndi(u);
      await waitFor(() => expect(totalToko(CV)).toBe(178_000));
      await tulis2(u, `Diskon nota ${NAMA_CV}`, "15000");              // free: an approval of CV's would have to survive
      await metode(u, "Tempo", NAMA_T2);
      await u.click(screen.getByRole("button", { name: `Tempo ${NAMA_T2}: perlu persetujuan` }));
      await setujuiTempo(u);
      await ubahQty(u, 2, "2");
      await waitFor(() => expect(totalToko(TOKO2)).toBe(190_000));
      await simpan(u);
      const alert = await screen.findByRole("alert");
      expect(within(alert).getByText("PERSETUJUAN_TIDAK_COCOK")).toBeTruthy();
      expect(within(alert).getByTestId("tolak-toko").textContent).toBe(`Toko: ${NAMA_T2}`);
      await screen.findByText(`Persetujuan tempo ${NAMA_T2} tidak berlaku lagi. Minta persetujuan lagi, lalu tekan Proses.`);
      expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
      await u.click(await screen.findByRole("button", { name: `Tempo ${NAMA_T2}: perlu persetujuan` }));
      await setujuiTempo(u);
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      const [pCv, pT2] = bagianDari(terakhir(a));
      expect(pCv).toMatchObject({ diskon_nota: { jumlah: 15_000, persetujuan_id: null }, total_tampil: 163_000 });
      expect(pT2).toMatchObject({ persetujuan_tempo_id: expect.stringMatching(UUID), total_tampil: 190_000, pembayaran: [{ metode: "tempo", jumlah: 190_000 }] });
    }, 30_000);
  });

  describe("an unknown outcome (the connection is cut)", () => {
    /** The fake with simpan_keranjang cut: `lewat` lets the first send land before its answer is lost. */
    function putusKan(a: AdapterPalsu, lewat: boolean) {
      const asli = a.aksiSekali.bind(a);
      const keadaan = { putus: true, pertama: true };
      const mock = vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, kunci, muatan) => {
        if (aksi === "simpan_keranjang" && keadaan.putus) {
          if (lewat && keadaan.pertama) { keadaan.pertama = false; await asli(aksi, toko, kunci, muatan); }
          throw new GalatTransport("Failed to fetch");
        }
        return asli(aksi, toko, kunci, muatan);
      });
      return Object.assign(keadaan, { sends: () => mock.mock.calls.filter((c) => c[0] === "simpan_keranjang") });
    }

    it("the send landed but its answer was lost: every try is one key, one keranjang_id and one payload, Periksa finds both notas, nothing is saved twice", async () => {
      const u = userEvent.setup();
      const a = await siap();
      const keadaan = putusKan(a, true);
      pasang(a);
      await keranjangContoh(u);
      await simpan(u);
      await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
      // every try was the same request: one key, one keranjang_id, one payload
      const kirim = keadaan.sends().map((c) => ({ kunci: c[2], muatan: c[3] }));
      expect(kirim.length).toBeGreaterThan(1);
      expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
      expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
      expect(kirim[0]!.muatan.keranjang_id).toMatch(UUID);
      // the earlier send did land in both stores, once
      const kunci = kirim[0]!.kunci;
      expect(await a.notaByKunci(CV, kunci)).toHaveLength(1);
      expect(await a.notaByKunci(TOKO2, kunci)).toHaveLength(1);
      keadaan.putus = false;
      await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
      expect((await screen.findByTestId("nomor-nota")).textContent).toBe("CV CONTOH JAYA: INV-270202-001");
      expect(screen.getByTestId("nomor-nota-2").textContent).toBe("TOKO CONTOH DUA: TK2-270202-001");
      expect(await stok(a, CV, "HPL-0001")).toBe(39);
      expect(await stok(a, TOKO2, "CAT-0005")).toBe(10);
      expect((await a.sesiKasAktif(CV)).sesi).toMatchObject({ penjualanTunai: 185_000 });
    }, 60_000);

    it("the send never arrived: Periksa finds nothing, Simpan again sends the identical payload on the same key and both notas show", async () => {
      const u = userEvent.setup();
      const a = await siap();
      const keadaan = putusKan(a, false);
      pasang(a);
      await keranjangContoh(u);
      await u.type(screen.getByLabelText("Uang diterima"), "400000");
      await simpan(u);
      await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
      const sebelum = keadaan.sends().length;
      await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
      await screen.findByText(/Nota belum tersimpan/);
      expect(await a.riwayatHariIni(CV, 10, 0)).toEqual([]);
      expect(await a.riwayatHariIni(TOKO2, 10, 0)).toEqual([]);
      keadaan.putus = false;
      await simpan(u);
      expect((await screen.findByTestId("nomor-nota-2")).textContent).toBe("TOKO CONTOH DUA: TK2-270202-001");
      const kirim = keadaan.sends().map((c) => ({ kunci: c[2], muatan: c[3] }));
      expect(kirim.length).toBe(sebelum + 1);
      expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
      expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
      expect(bagianDari(kirim.at(-1)!).map((x) => (x.pembayaran as M[])[0]!.uang_diterima)).toEqual([185_000, 215_000]);
      expect(await a.notaByKunci(CV, kirim[0]!.kunci)).toHaveLength(1);
      expect(await a.notaByKunci(TOKO2, kirim[0]!.kunci)).toHaveLength(1);
    }, 60_000);

    it("the top bar's store is switched while the outcome is unknown: the resend goes out under the same envelope store and is a replay", async () => {
      const u = userEvent.setup();
      const a = await siap();
      const keadaan = putusKan(a, true);
      pasang(a);
      await keranjangContoh(u);
      await simpan(u);
      await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
      await u.selectOptions(screen.getByRole("combobox", { name: "Toko" }), TOKO2);
      keadaan.putus = false;
      await simpan(u);
      expect((await screen.findByTestId("nomor-nota-2")).textContent).toBe("TOKO CONTOH DUA: TK2-270202-001");
      const kirim = keadaan.sends();
      expect(new Set(kirim.map((c) => c[1])).size).toBe(1);          // one envelope store on every try, the lower store id
      expect(kirim[0]![1]).toBe(CV);
      expect(new Set(kirim.map((c) => JSON.stringify(c[3]))).size).toBe(1);
      expect(new Set(kirim.map((c) => c[2])).size).toBe(1);
      expect(await a.notaByKunci(CV, kirim[0]![2])).toHaveLength(1);
      expect(await a.notaByKunci(TOKO2, kirim[0]![2])).toHaveLength(1);
    }, 60_000);

    it("per-store discount and delivery fee: the resend is the identical payload on the same key, and the notas carry them", async () => {
      const u = userEvent.setup();
      const a = await siap();
      const keadaan = putusKan(a, false);
      pasang(a);
      await keranjangContoh(u);
      await u.type(screen.getByLabelText(`Diskon nota ${NAMA_CV}`), "15000");
      await u.type(screen.getByLabelText(`Ongkos kirim ${NAMA_T2}`), "30000");
      await waitFor(() => expect(angkaDari("total")).toBe(170_000 + 220_000));
      await simpan(u);
      await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
      keadaan.putus = false;
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      const kirim = keadaan.sends().map((c) => ({ kunci: c[2], muatan: c[3] }));
      expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
      expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
      const [pCv, pT2] = bagianDari(kirim.at(-1)!);
      expect([pCv!.diskon_nota, pCv!.ongkir, pCv!.total_tampil]).toEqual([{ jumlah: 15_000, persetujuan_id: null }, 0, 170_000]);
      expect([pT2!.diskon_nota, pT2!.ongkir, pT2!.total_tampil]).toEqual([null, 30_000, 220_000]);
      expect(await a.notaByKunci(CV, kirim[0]!.kunci)).toHaveLength(1);
      expect(await a.notaByKunci(TOKO2, kirim[0]!.kunci)).toHaveLength(1);
    }, 60_000);

    it("a landed send and an edited cart (lock lifted by hand; the second store's line removed): Simpan is KUNCI_SUDAH_DIPAKAI, and Periksa still shows both notas", async () => {
      const u = userEvent.setup();
      const a = await siap();
      const keadaan = putusKan(a, true);
      pasang(a);
      await keranjangContoh(u);
      await simpan(u);
      await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
      keadaan.putus = false;
      // the lines are locked while the outcome is unknown; defence in depth: should the cart still change (the lock is lifted by
      // hand in the DOM), the database's KUNCI_SUDAH_DIPAKAI and Periksa (both stores) still hold
      const hapus2 = screen.getByRole("button", { name: "Hapus baris 2" });
      expect(hapus2.matches(":disabled")).toBe(true);
      hapus2.closest("fieldset")!.removeAttribute("disabled");
      await u.click(hapus2);
      await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
      await simpan(u);
      const alert = await screen.findByRole("alert");
      expect(within(alert).getByText("KUNCI_SUDAH_DIPAKAI")).toBeTruthy();
      expect(screen.queryByText(/Hasil simpan belum diketahui/)).not.toBeNull();   // the way to the earlier send stays
      await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
      expect((await screen.findByTestId("nomor-nota-2")).textContent).toBe("TOKO CONTOH DUA: TK2-270202-001");
      expect(log(a, "simpan_nota").every((x) => x.kunci === log(a, "simpan_keranjang")[0]!.kunci)).toBe(true);
    }, 60_000);
  });

  describe("leftovers: a part with nothing to pay, a line of a store that does not sell, a tempo approval that outlives the second store", () => {
    const NOL = (nama: string | null) => `Total nota${nama ? ` ${nama}` : ""} Rp 0: diskon tidak boleh sama dengan jumlah belanja`;

    it("a part whose discount equals its subtotal is stopped on the device with the reason, before the approval dialog and before any send (two stores, then one)", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await keranjangContoh(u);
      await tulis2(u, `Diskon nota ${NAMA_CV}`, "185000");
      await waitFor(() => expect(totalToko(CV)).toBe(0));
      // the discount is over the free limit, so its approval button is there: it explains instead of opening the dialog
      await u.click(await screen.findByRole("button", { name: `Diskon ${NAMA_CV}: perlu persetujuan` }));
      await screen.findByText(NOL(NAMA_CV));
      expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
      expect(log(a, "minta_persetujuan")).toHaveLength(0);
      // Simpan says the same and sends nothing
      await simpan(u);
      await screen.findByText(NOL(NAMA_CV));
      expect(log(a, "simpan_keranjang")).toHaveLength(0);
      // the other store's part is fine: a discount below the subtotal saves
      await u.clear(screen.getByLabelText(`Diskon nota ${NAMA_CV}`));
      await waitFor(() => expect(totalToko(CV)).toBe(185_000));
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      expect(log(a, "simpan_keranjang")).toHaveLength(1);
    }, 30_000);

    it("a one-store cart whose discount equals the subtotal is stopped the same way, without a store name, by the approval button", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await hpl(u);
      await tulis2(u, "Diskon nota", "185000");
      await waitFor(() => expect(angkaDari("total")).toBe(0));
      await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
      await screen.findByText(NOL(null));
      expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
      expect(log(a, "minta_persetujuan")).toHaveLength(0);
    }, 30_000);

    it("a discount above the subtotal keeps its own message on the approval button (not 'equal to'), and still opens no dialog", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await hpl(u);
      await tulis2(u, "Diskon nota", "200000");
      await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
      await screen.findByText("Diskon tidak valid");
      expect(screen.queryByText(NOL(null))).toBeNull();
      expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
      expect(log(a, "minta_persetujuan")).toHaveLength(0);
    }, 30_000);

    it("a manual price of 0 with no discount is stopped with a reason about the price, not about a discount", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await hpl(u);
      await hargaManual(u, screen.getByTitle("Harga manual"), "0");
      await waitFor(() => expect(angkaDari("total")).toBe(0));
      // [rev 3.16] no approval to ask (decision 286): Simpan itself stops it and nothing is sent
      await simpan(u);
      await screen.findByText("Total nota Rp 0: harga barang masih nol");
      expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
      expect(log(a, "minta_persetujuan")).toHaveLength(0);
      expect(log(a, "simpan_nota")).toHaveLength(0);
    }, 30_000);

    it("a one-store cart with nothing to pay and no approval needed is stopped by Simpan itself and nothing is sent", async () => {
      const u = userEvent.setup();
      const a = await siap();
      a.toko[0]!.batasDiskonBebas = 1_000_000;
      pasang(a);
      await hpl(u);
      await tulis2(u, "Diskon nota", "185000");
      await waitFor(() => expect(angkaDari("total")).toBe(0));
      await simpan(u);
      await screen.findByText(NOL(null));
      expect(log(a, "simpan_nota")).toHaveLength(0);
    }, 30_000);

    it("a line of a store that has not started selling (a held cart of that store) is named and nothing is sent; removing the line clears it", async () => {
      const u = userEvent.setup();
      vi.setSystemTime(new Date("2027-01-15T03:00:00Z"));   // Toko Dua starts on 2027-02-01: only CV sells
      const a = new AdapterPalsu({ sekarang: () => new Date("2027-01-15T03:00:00Z") });
      await a.masuk("kasir@contoh.test", "sandi123");
      await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 500_000 });
      localStorage.setItem("pos:perangkat", "PC kasir");
      const c = await satuanDari(a, TOKO2, "CAT-0005");
      const tahan = { baris: [{ barang_id: c.barangId, satuan_jual_id: c.satuanJualId, qty: "1" }], pembayaran: [{ metode: "tunai" }] };
      render(
        <MemoryRouter initialEntries={[{ pathname: "/kasir", state: { keranjang: tahan, toko: TOKO2 } }]}>
          <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
        </MemoryRouter>,
      );
      await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
      await simpan(u);
      await screen.findByText(`Barang dari ${NAMA_T2} milik toko yang belum mulai jual atau bukan toko Anda; hapus barisnya`);
      expect(log(a, "simpan_nota")).toHaveLength(0);
      expect(log(a, "simpan_keranjang")).toHaveLength(0);
      await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
      await waitFor(() => expect(screen.queryAllByTestId("baris-keranjang")).toHaveLength(0));
    }, 30_000);

    it("a tempo approval held for one store goes with the second store: back at one store and again at two, it is asked for again", async () => {
      const u = userEvent.setup();
      const a = await siap();
      pasang(a);
      await hpl(u);
      await cat(u);
      await pilihAndi(u);
      await metode(u, "Tempo", NAMA_T2);
      await u.click(await screen.findByRole("button", { name: `Tempo ${NAMA_T2}: perlu persetujuan` }));
      await setujuiTempo(u);
      await waitFor(() => expect(screen.queryByRole("button", { name: `Tempo ${NAMA_T2}: perlu persetujuan` })).toBeNull());
      // back to one store (CV) and to two again: the approval was for that cart and is gone; no discount or fee was set, so no note
      await u.click(screen.getByRole("button", { name: "Hapus baris 2" }));
      await waitFor(() => expect(screen.queryByRole("group", { name: `Toko ${NAMA_CV}` })).toBeNull());
      expect(screen.queryByText(/dilepas karena keranjang kembali satu toko/)).toBeNull();
      await cat(u);
      // [rev 3.56] the part takes the method the cart has now (Tunai, the CV part's), not the one chosen in the earlier two-store stage
      expect(screen.getByRole("button", { name: `Tunai ${NAMA_T2}` }).getAttribute("aria-pressed")).toBe("true");
      await metode(u, "Tempo", NAMA_T2);
      await screen.findByRole("button", { name: `Tempo ${NAMA_T2}: perlu persetujuan` });
    }, 30_000);
  });
});

describe("the print view of a two-store cart", () => {
  it("the Cetak button waits for the brand font of both notas, and the copies of each nota are shown", async () => {
    const u = userEvent.setup();
    const a = await siap();
    a.toko[0]!.merekCetak = "MEREK SATU";
    a.toko[1]!.merekCetak = "MEREK DUA";
    a.toko[1]!.salinanCetak = 2;
    const muat = vi.fn(() => Promise.resolve([]));
    Object.defineProperty(document, "fonts", { value: { load: muat, ready: Promise.resolve() }, configurable: true });
    const cetak = vi.spyOn(window, "print").mockImplementation(() => undefined);
    try {
      pasang(a);
      await keranjangContoh(u);
      await simpan(u);
      await screen.findByTestId("nomor-nota-2");
      expect(screen.getByText(/Salinan/).textContent).toBe("Salinan 1 dan 2");
      await u.click(screen.getByRole("button", { name: "Cetak" }));
      await waitFor(() => expect(cetak).toHaveBeenCalledTimes(1));
      expect(muat.mock.calls.map((c) => (c as unknown as string[])[1]).sort()).toEqual(["MEREK DUA", "MEREK SATU"]);
    } finally {
      Reflect.deleteProperty(document, "fonts");
    }
  }, 30_000);
});
