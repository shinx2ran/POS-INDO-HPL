// [rev 3.56] Bayar tempo: one payment for one intent, also in the moments around the answer. A second press just after the ok sends
// nothing (the database could not tell it from a second partial payment, since it would carry a new key); a refusal that lands after
// the screen was left is told when it is opened again; a refusal goes when another customer is opened; a stored answer counts as this
// payment only when it is for the same bill and amount. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PESAN_KODE } from "@pos/kontrak";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { rupiah } from "../src/data/waktu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
type U = ReturnType<typeof userEvent.setup>;
const AKSI = "terima_pembayaran_tempo";
const opsiKirimAsli = pengaturanKirim.opsi;

afterEach(() => { vi.restoreAllMocks(); pengaturanKirim.opsi = opsiKirimAsli; sessionStorage.clear(); });

async function jualTempo(a: AdapterPalsu, cari: string, qty: string) {
  const p = (await a.daftarPelanggan(CV, cari, 10, 0))[0]!;
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number): M => muatanTunai(s, qty, total, { pelanggan_id: p.pelangganId, pembayaran: [{ metode: "tempo", jumlah: total, uang_diterima: null, referensi: null }] });
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  return { p, nota: (j.data as { nota: { id: string; nomor: string; total: number } }).nota };
}
type Pihak = Awaited<ReturnType<typeof jualTempo>>;
/** The cashier on Bayar tempo with the drawer open; A owes 50.000, B a larger bill. The resend waits are short. */
async function mulai() {
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  const A = await jualTempo(a, "Andi", "1");
  const B = await jualTempo(a, "Interior", "2");
  expect(A.nota.total).toBe(50_000);
  /** the database as it is, whatever a test puts in front of it */
  const asli = a.aksiSekali.bind(a);
  return { u: userEvent.setup(), a, A, B, asli };
}
const pasang = (a: AdapterPalsu) => render(
  <MemoryRouter initialEntries={["/tempo"]}>
    <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
  </MemoryRouter>,
);
async function buka(u: U, x: Pihak) {
  const cari = new RegExp(x.p.nama);
  await waitFor(() => expect((screen.getByRole("button", { name: cari }) as HTMLButtonElement).disabled).toBe(false));
  await u.click(screen.getByRole("button", { name: cari }));
}
const pilihNota = async (u: U, x: Pihak) => u.click(await within(await screen.findByRole("list", { name: "Tagihan" })).findByRole("button", { name: new RegExp(x.nota.nomor) }));
async function isi(u: U, x: Pihak, jumlah: string) {
  await buka(u, x);
  await pilihNota(u, x);
  await ketikJumlah(u, jumlah);
}
async function ketikJumlah(u: U, jumlah: string) {
  await u.clear(screen.getByLabelText("Jumlah dibayar"));
  await u.type(screen.getByLabelText("Jumlah dibayar"), jumlah);
}
async function ke(u: U, nama: string) {
  await u.click(within(screen.getByRole("navigation")).getByRole("link", { name: nama }));
  await screen.findByRole("heading", { name: nama });
}
const tombol = (nama: string) => screen.queryByRole("button", { name: nama }) as HTMLButtonElement | null;
const kiriman = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === AKSI);
const kunciUnik = (a: AdapterPalsu) => new Set(kiriman(a).map((l) => l.kunci)).size;
const sisa = async (a: AdapterPalsu, x: Pihak) => (await a.tagihanPelanggan(CV, x.p.pelangganId)).find((t) => t.nomor === x.nota.nomor)?.sisa ?? 0;
const tolakan = () => screen.queryAllByRole("alert").map((x) => (x.textContent ?? "").replace(/\u00a0/g, " "));
const simpanan = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"));
const rp = (n: number) => rupiah(n).replace(/\u00a0/g, " ");
const adaKwitansi = () => document.querySelector('[data-testid="kertas-kwitansi"]') !== null;
async function tutupLaci(a: AdapterPalsu, asli: AdapterPalsu["aksiSekali"]) {
  const s = (await a.sesiKasAktif(CV)).sesi!;
  expect((await asli("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: s.sesiKasId, uang_dihitung: 100_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" })).ok).toBe(true);
}
const bukaLaci = async (asli: AdapterPalsu["aksiSekali"]) => expect((await asli("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 })).ok).toBe(true);
/** The payments fail in transport while `putus`; `sampai`: after the database applied them. */
function putuskan(a: AdapterPalsu, asli: AdapterPalsu["aksiSekali"], sampai: boolean) {
  const k = { putus: true };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, t, kunci, m) => {
    if (ak !== AKSI || !k.putus) return asli(ak, t, kunci, m);
    if (sampai) await asli(ak, t, kunci, m);
    throw new GalatTransport("Failed to fetch");
  });
  return k;
}
/** The payments wait for `lepas` before they reach the database. */
function tahan(a: AdapterPalsu, asli: AdapterPalsu["aksiSekali"]) {
  const k = { lepas: () => undefined as void, mulai: 0 };
  const t = new Promise<void>((r) => { k.lepas = r; });
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, m) => {
    if (ak === AKSI) { k.mulai++; await t; }
    return asli(ak, toko, kunci, m);
  });
  return k;
}
/** An impatient cashier: presses `nama` and then every live button of the payment, at every microtask, macrotask and DOM change, until the kwitansi is there. */
async function tekanTerus(nama: string): Promise<number> {
  let tekanan = 0;
  const tekan = () => {
    if (adaKwitansi() || tekanan >= 200) return;   // (a screen that always takes the press must fail the test, not hang it)
    for (const b of document.querySelectorAll<HTMLButtonElement>("button")) {
      if (!b.disabled && ["Bayar", "Kirim ulang", "Periksa"].includes(b.textContent ?? "")) { tekanan++; b.click(); }
    }
  };
  tombol(nama)!.click();
  const pengamat = new MutationObserver(tekan);
  pengamat.observe(document.body, { childList: true, subtree: true, attributes: true });
  try {
    const batas = performance.now() + 15_000;
    while (!adaKwitansi() && performance.now() < batas) {
      for (let i = 0; i < 20; i++) { await Promise.resolve(); tekan(); }
      await new Promise((r) => setTimeout(r, 0));
      tekan();
    }
  } finally { pengamat.disconnect(); }
  await screen.findByTestId("kertas-kwitansi");
  return tekanan;
}

describe("Bayar tempo: a second press just after the answer", () => {
  it("pressing Bayar on and on until the kwitansi is there pays a part (10.000 of 50.000) once; paying again on purpose is a new payment", async () => {
    const { u, a, A } = await mulai();
    pasang(a);
    await isi(u, A, "10000");
    await tekanTerus("Bayar");
    expect(kiriman(a)).toHaveLength(1);
    expect(await sisa(a, A)).toBe(40_000);
    // back from the kwitansi, the same part again on purpose: a new key, one more payment
    await u.click(screen.getByRole("button", { name: "Kembali" }));
    await screen.findByRole("heading", { name: "Bayar tempo" });
    await isi(u, A, "10000");
    await u.click(tombol("Bayar")!);
    await screen.findByTestId("kertas-kwitansi");
    expect(kiriman(a)).toHaveLength(2);
    expect(kunciUnik(a)).toBe(2);
    expect(await sisa(a, A)).toBe(30_000);
  }, 40000);

  it.each([["Kirim ulang", false], ["Periksa", true]])("the ok comes through %s: pressing on sends no second payment", async (nama, sampai) => {
    const { u, a, A, asli } = await mulai();
    pasang(a);
    await isi(u, A, "10000");
    const k = putuskan(a, asli, sampai);
    await u.click(tombol("Bayar")!);
    await screen.findByText(/Pengiriman belum pasti/);
    k.putus = false;
    await tekanTerus(nama);
    expect(kunciUnik(a)).toBe(1);
    expect(await sisa(a, A)).toBe(40_000);
  }, 40000);

  it("an ok without a kwitansi leaves the form on screen with Bayar off; editing the payment or choosing a bill or a customer starts a new one", async () => {
    const { u, a, A, B, asli } = await mulai();
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, t, kunci, m) => {
      const j = await asli(ak, t, kunci, m);
      return ak === AKSI && j.ok ? { ...j, data: { ...(j.data as object), kwitansi: undefined } } as typeof j : j;
    });
    pasang(a);
    await isi(u, A, "10000");
    const bayarLalu = async (n: number) => {
      await u.click(tombol("Bayar")!);
      await screen.findByText(/Pembayaran tersimpan/);
      expect(kiriman(a)).toHaveLength(n);
      expect(tombol("Bayar")!.disabled).toBe(true);
      // the cash received is not the payment: typing it opens nothing
      if (screen.queryByLabelText("Uang diterima")) {
        await u.type(screen.getByLabelText("Uang diterima"), "90000");
        expect(tombol("Bayar")!.disabled).toBe(true);
      }
      await u.click(tombol("Bayar")!);
      expect(screen.queryByText(/Pembayaran tersimpan/)).not.toBeNull();
    };
    await bayarLalu(1);
    await ketikJumlah(u, "5000");
    expect(tombol("Bayar")!.disabled).toBe(false);
    await bayarLalu(2);
    await u.click(tombol("Transfer")!);
    expect(tombol("Bayar")!.disabled).toBe(false);
    await u.type(screen.getByLabelText("Referensi transfer"), "TRF-1");
    await bayarLalu(3);
    await u.type(screen.getByLabelText("Referensi transfer"), "2");
    expect(tombol("Bayar")!.disabled).toBe(false);
    await bayarLalu(4);
    await buka(u, A);
    await pilihNota(u, A);
    expect(tombol("Bayar")!.disabled).toBe(false);
    await ketikJumlah(u, "5000");
    await bayarLalu(5);
    await buka(u, B);
    await pilihNota(u, B);
    expect(tombol("Bayar")!.disabled).toBe(false);
    expect(kunciUnik(a)).toBe(5);
    expect(await sisa(a, A)).toBe(50_000 - 10_000 - 4 * 5_000);
  }, 40000);
});

describe("Bayar tempo: a refusal that lands after the screen was left", () => {
  it("is told once, with its payment, when the screen is opened again; it locks nothing and is not a frozen payment", async () => {
    const { u, a, A, asli } = await mulai();
    pasang(a);
    await isi(u, A, "10000");
    const t = tahan(a, asli);
    await u.click(tombol("Bayar")!);
    await waitFor(() => expect(t.mulai).toBe(1));
    await ke(u, "Kas harian");
    await tutupLaci(a, asli);
    await act(async () => { t.lepas(); });
    await waitFor(() => expect(kiriman(a)).toHaveLength(1));
    // the refusal leaves the store switch free, also on the way through the other store
    const toko = () => screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement;
    await waitFor(() => expect(toko().disabled).toBe(false));
    await u.selectOptions(toko(), TOKO2);
    await ke(u, "Bayar tempo");
    await screen.findByText("Pilih pelanggan");
    expect(tolakan()).toEqual([]);
    await u.selectOptions(toko(), CV);
    await waitFor(() => expect(tolakan()).toHaveLength(1));
    expect(tolakan()[0]).toContain(PESAN_KODE.SESI_KAS_BELUM_DIBUKA!);
    expect(tolakan()[0]).toContain(`Pembayaran ini belum tercatat: ${A.p.nama}, ${A.nota.nomor} ${rp(10_000)} (tunai)`);
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(toko().disabled).toBe(false);
    expect(simpanan()).toEqual([]);
    await buka(u, A);
    expect(tolakan()).toHaveLength(1);
    // once: not on the next visit
    await ke(u, "Kas harian");
    await ke(u, "Bayar tempo");
    await buka(u, A);
    await pilihNota(u, A);
    expect(tolakan()).toEqual([]);
    expect(await sisa(a, A)).toBe(50_000);
  }, 40000);

  it("opened again while the send is on its way, refused, sent again without an answer and left: it comes back frozen, not as a refusal", async () => {
    const { u, a, A, asli } = await mulai();
    pasang(a);
    await isi(u, A, "10000");
    const t = tahan(a, asli);
    await u.click(tombol("Bayar")!);
    await waitFor(() => expect(t.mulai).toBe(1));
    await ke(u, "Kas harian");
    await ke(u, "Bayar tempo");
    await screen.findByText(/masih dikirim/);
    await tutupLaci(a, asli);
    await act(async () => { t.lepas(); });
    await waitFor(() => expect(tombol("Kirim ulang")!.disabled).toBe(false));
    // the drawer is open again: the resend is recorded, but every answer is lost
    await bukaLaci(asli);
    const k = putuskan(a, asli, true);
    await u.click(tombol("Kirim ulang")!);
    await waitFor(() => expect(kiriman(a)).toHaveLength(5));
    await waitFor(() => expect(tombol("Kirim ulang")!.disabled).toBe(false));
    await ke(u, "Kas harian");
    await ke(u, "Bayar tempo");
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(tolakan()).toEqual([]);
    k.putus = false;
    await u.click(tombol("Periksa")!);
    await screen.findByTestId("kertas-kwitansi");
    expect(kunciUnik(a)).toBe(1);
    expect(await sisa(a, A)).toBe(40_000);
    expect(simpanan()).toEqual([]);
  }, 40000);
});

describe("Bayar tempo: the refusal of one customer's payment under another customer", () => {
  it("goes when the first customer opened after coming back is another one, and stays when it is the payment's own", async () => {
    const { u, a, A, B, asli } = await mulai();
    pasang(a);
    const bekuLaluDitolak = async () => {
      await isi(u, A, "10000");
      const k = putuskan(a, asli, false);
      await u.click(tombol("Bayar")!);
      await screen.findByText(/Pengiriman belum pasti/);
      await ke(u, "Kas harian");
      await tutupLaci(a, asli);
      await ke(u, "Bayar tempo");
      k.putus = false;
      await u.click(await screen.findByRole("button", { name: "Kirim ulang" }));
      await waitFor(() => expect(tolakan()).toHaveLength(1));
      await bukaLaci(asli);
    };
    await bekuLaluDitolak();
    await buka(u, B);
    await pilihNota(u, B);
    expect(screen.getByRole("heading", { name: B.p.nama })).toBeTruthy();
    expect(tolakan()).toEqual([]);
    await bekuLaluDitolak();
    await buka(u, A);
    await pilihNota(u, A);
    expect(tolakan()).toHaveLength(1);
    expect(tolakan()[0]).toContain(A.nota.nomor);
  }, 40000);
});

describe("Bayar tempo: which key a payment goes under after a refusal", () => {
  it("the very same payment keeps the key; another amount, method, reference or customer starts a new one", async () => {
    const { u, a, A, B, asli } = await mulai();
    await tutupLaci(a, asli);
    pasang(a);
    await isi(u, A, "10000");
    const bayarDitolak = async (n: number) => {
      await u.click(tombol("Bayar")!);
      await waitFor(() => expect(kiriman(a)).toHaveLength(n));
      await waitFor(() => expect(tolakan()).toHaveLength(1));
    };
    await bayarDitolak(1);
    await bayarDitolak(2);                                          // unchanged
    await u.type(screen.getByLabelText("Uang diterima"), "20000");  // the cash handed over is not another payment
    await bayarDitolak(3);
    await ketikJumlah(u, "15000");
    await bayarDitolak(4);
    // the transfers are refused too: the bill was paid down on another till
    await bukaLaci(asli);
    const lain = kunciBaru();
    expect((await asli(AKSI, CV, lain, { versi: 1, nota_id: A.nota.id, metode: "tunai", jumlah: 49_000, uang_diterima: 49_000, referensi: null, minta_cetak: false, perangkat: "PC kasir" })).ok).toBe(true);
    await u.click(tombol("Transfer")!);
    await u.type(screen.getByLabelText("Referensi transfer"), "TRF-1");
    await bayarDitolak(6);
    await u.type(screen.getByLabelText("Referensi transfer"), "2");
    await bayarDitolak(7);
    await buka(u, B);
    await pilihNota(u, B);
    await u.click(tombol("Bayar")!);
    await screen.findByTestId("kertas-kwitansi");
    const k = kiriman(a).filter((l) => l.kunci !== lain).map((l) => l.kunci);
    expect(k).toHaveLength(7);
    expect(k.map((x) => k.indexOf(x))).toEqual([0, 0, 0, 3, 4, 5, 6]);
  }, 40000);

  it("A's delayed payment lands after its refusal: B's payment goes under its own key and is recorded, with B's kwitansi", async () => {
    const { u, a, A, B, asli } = await mulai();
    pasang(a);
    await isi(u, A, "50000");
    let putus = true;
    let telat: (() => Promise<unknown>) | null = null;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, t, k, m) => {
      if (ak === AKSI && putus) { telat ??= () => asli(ak, t, k, m); throw new GalatTransport("Failed to fetch"); }
      return asli(ak, t, k, m);
    });
    await u.click(tombol("Bayar")!);
    await screen.findByText(/Pengiriman belum pasti/);
    await tutupLaci(a, asli);
    putus = false;
    await u.click(tombol("Kirim ulang")!);
    await waitFor(() => expect(tolakan()).toHaveLength(1));
    await bukaLaci(asli);
    await telat!();
    await buka(u, B);
    await pilihNota(u, B);
    await u.click(tombol("Bayar")!);
    const kw = await screen.findByTestId("kertas-kwitansi");
    expect(kw.textContent).toContain(B.nota.nomor);
    expect([await sisa(a, A), await sisa(a, B)]).toEqual([0, 0]);
  }, 40000);
});

describe("Bayar tempo: a stored answer that is not this payment's", () => {
  /** B's payment of `jumlah` came back frozen under the key of a payment of A (50.000) that the database has recorded. */
  async function bekuKunciLain(muatan: (x: { A: Pihak; B: Pihak }) => M, salinanLama = false) {
    const s = await mulai();
    const kunci = kunciBaru();
    const uang = { versi: 1, metode: "tunai", referensi: null, minta_cetak: false, perangkat: "PC kasir" };
    expect((await s.asli(AKSI, CV, kunci, { ...uang, nota_id: s.A.nota.id, jumlah: 50_000, uang_diterima: 50_000 })).ok).toBe(true);
    const m = { ...uang, ...muatan(s) } as M;
    const uid = (await s.a.siapaSaya())!.uid;
    const teks = `${s.B.p.nama}, ${s.B.nota.nomor} ${rupiah(Number(m.jumlah))} (tunai)`;
    // `salinanLama`: kept by the app before this rule, whose display copy was only the text
    sessionStorage.setItem(`niat:${uid}:${CV}:tempo:bayar`, JSON.stringify({ toko: CV, kunci, muatan: m,
      tampil: salinanLama ? teks : { teks, pelanggan_id: s.B.p.pelangganId, nota_id: m.nota_id, jumlah: m.jumlah } }));
    pasang(s.a);
    await screen.findByText(/Pengiriman belum pasti/);
    return s;
  }
  const bagianB = ({ B }: { B: Pihak }): M => ({ nota_id: B.nota.id, jumlah: 20_000, uang_diterima: 20_000 });

  it.each([["Periksa", false], ["Kirim ulang", false], ["Periksa", true], ["Kirim ulang", true]])("%s (kept by the app before: %s): the screen says B's payment is not recorded, shows no kwitansi, and B can then be paid", async (nama, lamaSalinan) => {
    const { u, a, A, B } = await bekuKunciLain(bagianB, lamaSalinan);
    await u.click(tombol(nama)!);
    await waitFor(() => expect(tolakan()).toHaveLength(1));
    expect(tolakan()[0]).toContain(`Pembayaran ini belum tercatat: ${B.p.nama}, ${B.nota.nomor} ${rp(20_000)} (tunai)`);
    expect(tolakan()[0]).toContain(`Yang tercatat di server pembayaran lain: ${A.p.nama}, ${A.nota.nomor} ${rp(50_000)}.`);
    expect(adaKwitansi()).toBe(false);
    expect(await sisa(a, B)).toBe(B.nota.total);
    // the dead key is gone; the payment is made again under a new one
    expect(simpanan()).toEqual([]);
    const lama = kiriman(a)[0]!.kunci;
    await isi(u, B, "20000");
    if (!lamaSalinan) expect(tolakan()).toHaveLength(1);
    await u.click(tombol("Bayar")!);
    expect((await screen.findByTestId("kertas-kwitansi")).textContent).toContain(B.nota.nomor);
    expect(kiriman(a).at(-1)!.kunci).not.toBe(lama);
    expect(await sisa(a, B)).toBe(B.nota.total - 20_000);
  }, 40000);

  it("the same bill but another amount is not this payment either", async () => {
    const { u } = await bekuKunciLain(({ A }) => ({ nota_id: A.nota.id, jumlah: 20_000, uang_diterima: 20_000 }), true);
    await u.click(tombol("Periksa")!);
    await waitFor(() => expect(tolakan()).toHaveLength(1));
    expect(adaKwitansi()).toBe(false);
  }, 40000);

  it("KUNCI_SUDAH_DIPAKAI for the same bill and amount (another cash received): it is this payment, its kwitansi is shown", async () => {
    const { u, a, A } = await bekuKunciLain(({ A: x }) => ({ nota_id: x.nota.id, jumlah: 50_000, uang_diterima: 100_000 }), true);
    await u.click(tombol("Kirim ulang")!);
    expect((await screen.findByTestId("kertas-kwitansi")).textContent).toContain(A.nota.nomor);
    expect(await sisa(a, A)).toBe(0);
    expect(simpanan()).toEqual([]);
  }, 40000);

  it("a Periksa that ends after the screen was left: the other payment's kwitansi does not come up, the refusal does", async () => {
    const { u, a, B } = await bekuKunciLain(bagianB);
    const asliCek = a.jawabanAksi.bind(a);
    let lepas!: () => void;
    const t = new Promise<void>((r) => { lepas = r; });
    const cek = vi.spyOn(a, "jawabanAksi").mockImplementation(async (toko, k) => { const x = await asliCek(toko, k); await t; return x; });
    await u.click(tombol("Periksa")!);
    await waitFor(() => expect(cek).toHaveBeenCalledTimes(1));
    await ke(u, "Kas harian");
    lepas();
    await waitFor(() => expect(JSON.parse(sessionStorage.getItem(simpanan()[0]!)!).selesai).toBe(true));
    await ke(u, "Bayar tempo");
    await waitFor(() => expect(tolakan()).toHaveLength(1));
    expect(tolakan()[0]).toContain(`Pembayaran ini belum tercatat: ${B.p.nama}, ${B.nota.nomor}`);
    expect(adaKwitansi()).toBe(false);
  }, 40000);
});
