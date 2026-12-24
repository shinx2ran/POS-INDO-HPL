// Bayar tempo and Kas harian: one request key per intent (6.3, decision 281 and the stock-count screens' rule). The key is
// kept after a refusal (the form may be edited and sent again; [rev 3.56] on Bayar tempo an edited payment gets a new key) and ends only at ok; when the outcome is unknown the request is
// FROZEN with its key: the amount, the bill, the method, the form's open/close cannot change what is sent, and only "Kirim ulang"
// (the same request) or "Periksa" (what the database stored under the key) is possible. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { rupiah } from "../src/data/waktu.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PESAN_KODE } from "@pos/kontrak";
import { useNiat, type HasilTulis } from "../src/komponen/niat.ts";
import { PenyediaApp, useApp } from "../src/konteks.tsx";
import { CV, SEKARANG, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
const nonaktif = (e: HTMLElement) => e.matches(":disabled");

afterEach(() => vi.restoreAllMocks());

async function siap() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
function pasang(a: AdapterPalsu, jalur: string) {
  return render(
    <MemoryRouter initialEntries={[jalur]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

/** What the database stored: the answers of the first sends are lost after it applied them. */
function hilangkanJawaban(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const kontrol = { putus: true, sampai: true };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== aksi || !kontrol.putus) return asli(ak, toko, kunci, muatan);
    if (kontrol.sampai) await asli(ak, toko, kunci, muatan);
    throw new GalatTransport("Failed to fetch");
  });
  return kontrol;
}
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi);
const kunciUnik = (a: AdapterPalsu, aksi: string) => new Set(log(a, aksi).map((l) => l.kunci)).size;

// ---------------------------------------------------------------- Bayar tempo

/** A tempo nota of 'Andi' (invented), as the other screens' tests make one. */
async function jualTempo(a: AdapterPalsu) {
  const andi = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => {
    const m = muatanTunai(s, "1", total, { pelanggan_id: andi.pelangganId, pembayaran: [{ metode: "tempo", jumlah: 0, uang_diterima: null, referensi: null }] });
    (m.pembayaran as M[])[0]!.jumlah = total;
    return m;
  };
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
  const nota = (j.data as { nota: { id: string; nomor: string; total: number } }).nota;
  return { andi, nota };
}
const sisaTagihan = async (a: AdapterPalsu, pelanggan: string) => (await a.tagihanPelanggan(CV, pelanggan))[0]?.sisa ?? 0;

/** What a user can do to a field: nothing when it is disabled. */
async function ketik(u: U, el: HTMLElement, teks: string) {
  if (!nonaktif(el)) await u.clear(el);
  await u.type(el, teks);
}

/** Pelanggan -> the bill -> the amount typed (cash). */
async function isiTempo(u: U, nama: string, nomor: string, jumlah: string) {
  await u.click(await screen.findByRole("button", { name: new RegExp(nama) }));
  await u.click(await within(await screen.findByRole("list", { name: "Tagihan" })).findByRole("button", { name: new RegExp(nomor) }));
  await u.clear(screen.getByLabelText("Jumlah dibayar"));
  await u.type(screen.getByLabelText("Jumlah dibayar"), jumlah);
}

describe("Bayar tempo: one key per payment", () => {
  async function mulai(jumlah = "10000") {
    const u = userEvent.setup();
    const a = await siap();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    await isiTempo(u, andi.nama, nota.nomor, jumlah);
    return { u, a, andi, nota };
  }

  it("a payment whose answers were all lost is frozen: the banner shows, nothing can be edited, and no second payment can be made", async () => {
    const { u, a, andi, nota } = await mulai();
    hilangkanJawaban(a, "terima_pembayaran_tempo");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(log(a, "terima_pembayaran_tempo")).toHaveLength(4);
    expect(kunciUnik(a, "terima_pembayaran_tempo")).toBe(1);
    // the form is locked
    expect(nonaktif(screen.getByLabelText("Jumlah dibayar"))).toBe(true);
    expect(nonaktif(screen.getByLabelText("Uang diterima"))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Transfer" }))).toBe(true);
    expect(nonaktif(within(screen.getByRole("list", { name: "Tagihan" })).getByRole("button", { name: new RegExp(nota.nomor) }))).toBe(true);
    expect(screen.queryByRole("button", { name: "Bayar" })).toBeNull();
    // typing the same or another amount and tapping the bill change nothing that is sent
    await ketik(u, screen.getByLabelText("Jumlah dibayar"), "10000");
    await ketik(u, screen.getByLabelText("Jumlah dibayar"), "5");
    await u.click(within(screen.getByRole("list", { name: "Tagihan" })).getByRole("button", { name: new RegExp(nota.nomor) }));
    expect(log(a, "terima_pembayaran_tempo")).toHaveLength(4);
    expect(kunciUnik(a, "terima_pembayaran_tempo")).toBe(1);
    // it did arrive once: the debt dropped exactly once
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  });

  it("retyping the amount (even the same number) after an unknown outcome cannot record a second payment", async () => {
    const { u, a, andi, nota } = await mulai();
    hilangkanJawaban(a, "terima_pembayaran_tempo");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(log(a, "terima_pembayaran_tempo")).toHaveLength(4));
    // whatever the screen offers now: retype the amount and press Bayar if it is there
    const jumlah = screen.getByLabelText("Jumlah dibayar");
    await ketik(u, jumlah, "10000");
    const bayar = screen.queryByRole("button", { name: "Bayar" });
    if (bayar && !nonaktif(bayar)) await u.click(bayar);
    expect(kunciUnik(a, "terima_pembayaran_tempo")).toBe(1);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  });

  it("Kirim ulang sends the same key and payload, the answer is the stored one, and the debt dropped once", async () => {
    const { u, a, andi, nota } = await mulai();
    const k = hilangkanJawaban(a, "terima_pembayaran_tempo");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await screen.findByText(/Pengiriman belum pasti/);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    const kw = await screen.findByTestId("kertas-kwitansi");
    expect(kw.textContent).toContain(nota.nomor);
    const kirim = log(a, "terima_pembayaran_tempo");
    expect(kirim).toHaveLength(5);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    expect(kirim[0]!.muatan).toMatchObject({ nota_id: nota.id, metode: "tunai", jumlah: 10_000 });
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  });

  it("Periksa finds the stored ok answer of a payment whose answers were lost and shows the kwitansi", async () => {
    const { u, a, andi, nota } = await mulai();
    hilangkanJawaban(a, "terima_pembayaran_tempo");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await screen.findByText(/Pengiriman belum pasti/);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    const kw = await screen.findByTestId("kertas-kwitansi");
    expect(kw.textContent).toContain(nota.nomor);
    expect(log(a, "terima_pembayaran_tempo")).toHaveLength(4);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  });

  it("Periksa on a payment that never arrived says so and keeps it frozen; Kirim ulang then pays it once under the same key", async () => {
    const { u, a, andi, nota } = await mulai();
    const k = hilangkanJawaban(a, "terima_pembayaran_tempo");
    k.sampai = false;
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await screen.findByText(/Pengiriman belum pasti/);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Belum tercatat di server/)).toBeTruthy();
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(nonaktif(screen.getByLabelText("Jumlah dibayar"))).toBe(true);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByTestId("kertas-kwitansi");
    expect(kunciUnik(a, "terima_pembayaran_tempo")).toBe(1);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  });

  it("the buttons are off while the payment is on its way", async () => {
    const { u, a } = await mulai();
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "terima_pembayaran_tempo") await tahan;
      return asli(ak, toko, kunci, muatan);
    });
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(nonaktif(screen.getByRole("button", { name: "Bayar" }))).toBe(true));
    expect(nonaktif(screen.getByLabelText("Jumlah dibayar"))).toBe(true);
    lepas();
    await screen.findByTestId("kertas-kwitansi");
    expect(log(a, "terima_pembayaran_tempo")).toHaveLength(1);
  });

  it("[rev 3.56] after a refusal the amount may be edited: another payment, so it goes under a new key; the debt dropped once", async () => {
    const { u, a, andi, nota } = await mulai(String(10_000));
    // another till pays all but 5.000 meanwhile: the screen's amount is now more than the debt
    const lain = await a.aksiSekali("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: nota.id, metode: "tunai", jumlah: nota.total - 5_000,
      uang_diterima: nota.total - 5_000, referensi: null, minta_cetak: false, perangkat: "PC kasir" });
    expect(lain.ok).toBe(true);
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    expect(await screen.findByText(PESAN_KODE.BAYAR_LEBIH_DARI_SISA!, { exact: false })).toBeTruthy();
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    // the form is still editable
    expect(nonaktif(screen.getByLabelText("Jumlah dibayar"))).toBe(false);
    await u.clear(screen.getByLabelText("Jumlah dibayar"));
    await u.type(screen.getByLabelText("Jumlah dibayar"), "5000");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await screen.findByTestId("kertas-kwitansi");
    const kirim = log(a, "terima_pembayaran_tempo").filter((x) => x.muatan.jumlah === 10_000 || x.muatan.jumlah === 5_000);
    expect(kirim.map((x) => x.muatan.jumlah)).toEqual([10_000, 5_000]);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(2);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(0);
  });
});

// ---------------------------------------------------------------- Kas harian

describe("Kas harian: one key per cash entry", () => {
  async function mulai() {
    const u = userEvent.setup();
    const a = await siap();
    pasang(a, "/kas");
    expect((await screen.findByTestId("uang-seharusnya")).textContent).toContain("100.000");
    return { u, a };
  }
  async function kasMasuk(u: U, jumlah: string) {
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), jumlah);
    await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
  }
  const uangSeharusnya = () => screen.getByTestId("uang-seharusnya").textContent;

  it("a cash-in whose answers were all lost is frozen: closing, switching and editing the form cannot change what is sent", async () => {
    const { u, a } = await mulai();
    hilangkanJawaban(a, "catat_kas_masuk");
    await kasMasuk(u, "5000");
    expect(await screen.findByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(log(a, "catat_kas_masuk")).toHaveLength(4);
    expect(kunciUnik(a, "catat_kas_masuk")).toBe(1);
    // the form is locked and cannot be closed, nor can another one be opened
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(true);
    expect(nonaktif(screen.getByLabelText("Catatan kas"))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Batal" }))).toBe(true);
    for (const n of ["Kas masuk", "Kas keluar", "Setor bank", "Tutup laci"]) expect(nonaktif(screen.getByRole("button", { name: n }))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Simpan" }))).toBe(true);
    // attempts to edit or reopen send nothing new
    await u.type(screen.getByLabelText("Jumlah"), "9");
    await u.click(screen.getByRole("button", { name: "Batal" }));
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    expect(log(a, "catat_kas_masuk")).toHaveLength(4);
    expect(kunciUnik(a, "catat_kas_masuk")).toBe(1);
    expect(screen.getByLabelText("Jumlah")).toHaveProperty("value", "5.000");
    await u.click(screen.getByRole("button", { name: "Muat ulang" }));
    await waitFor(() => expect(uangSeharusnya()).toContain("105.000"));       // it arrived once
  });

  it("Kirim ulang sends the same key and payload; the cash is recorded once", async () => {
    const { u, a } = await mulai();
    const k = hilangkanJawaban(a, "catat_kas_masuk");
    await kasMasuk(u, "5000");
    await screen.findByText(/Pengiriman belum pasti/);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Kas masuk dicatat")).toBeTruthy();
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    const kirim = log(a, "catat_kas_masuk");
    expect(kirim).toHaveLength(5);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect(new Set(kirim.map((x) => JSON.stringify(x.muatan))).size).toBe(1);
    await waitFor(() => expect(uangSeharusnya()).toContain("105.000"));
    // the key ended at ok: the next entry is a new request
    await kasMasuk(u, "2000");
    await waitFor(() => expect(uangSeharusnya()).toContain("107.000"));
    expect(kunciUnik(a, "catat_kas_masuk")).toBe(2);
  });

  it("Periksa finds the stored ok answer and applies it; when it never arrived it says so and stays frozen", async () => {
    const { u, a } = await mulai();
    const k = hilangkanJawaban(a, "catat_kas_masuk");
    k.sampai = false;
    await kasMasuk(u, "5000");
    await screen.findByText(/Pengiriman belum pasti/);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Belum tercatat di server/)).toBeTruthy();
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();
    k.sampai = true;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(log(a, "catat_kas_masuk")).toHaveLength(4));   // the first four never reached the database
    await screen.findByText(/Pengiriman belum pasti/);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText("Kas masuk dicatat")).toBeTruthy();
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(kunciUnik(a, "catat_kas_masuk")).toBe(1);
    await waitFor(() => expect(uangSeharusnya()).toContain("105.000"));
  });

  it("closing the drawer: lost answers freeze it; Periksa finds the stored answer and prints the summary", async () => {
    const { u, a } = await mulai();
    hilangkanJawaban(a, "tutup_sesi_kas");
    await u.click(screen.getByRole("button", { name: "Tutup laci" }));
    await u.type(screen.getByLabelText("Uang dihitung di laci"), "90000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect(nonaktif(screen.getByLabelText("Uang dihitung di laci"))).toBe(true);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    const r = await screen.findByTestId("kertas-ringkasan");
    expect(r.textContent).toContain("-10.000");
    expect(kunciUnik(a, "tutup_sesi_kas")).toBe(1);
  });

  it("opening the drawer: lost answers freeze it; Kirim ulang opens it once", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await a.masuk("kasir@contoh.test", "sandi123");
    localStorage.setItem("pos:perangkat", "PC kasir");
    const k = hilangkanJawaban(a, "buka_sesi_kas");
    pasang(a, "/kas");
    await u.type(await screen.findByLabelText("Modal awal (uang di laci)"), "50000");
    await u.click(screen.getByRole("button", { name: "Buka laci" }));
    await screen.findByText(/Pengiriman belum pasti/);
    expect(nonaktif(screen.getByLabelText("Modal awal (uang di laci)"))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect(await screen.findByText("Laci dibuka")).toBeTruthy();
    expect(kunciUnik(a, "buka_sesi_kas")).toBe(1);
    await waitFor(() => expect(uangSeharusnya()).toContain("50.000"));
  });

  it("a refusal keeps the key: the form may be edited and goes again under the same key", async () => {
    const { u, a } = await mulai();
    const sesi = (await a.sesiKasAktif(CV)).sesi!;
    await a.aksiSekali("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: sesi.sesiKasId, uang_dihitung: 100_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" });
    await kasMasuk(u, "5000");
    expect(await screen.findByText(PESAN_KODE.SESI_KAS_BELUM_DIBUKA!, { exact: false })).toBeTruthy();
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(false);
    await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    await u.clear(screen.getByLabelText("Jumlah"));
    await u.type(screen.getByLabelText("Jumlah"), "6000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("Kas masuk dicatat")).toBeTruthy();
    const kirim = log(a, "catat_kas_masuk");
    expect(kirim.map((x) => x.muatan.jumlah)).toEqual([5_000, 6_000]);
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
  });

  it("a cash-out over the limit: the refusal keeps the key and the approved resend goes under it", async () => {
    const { u, a } = await mulai();
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.type(screen.getByLabelText("Jumlah"), "250000");
    await u.type(screen.getByLabelText("Catatan kas"), "Beli lem");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "stok habis");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    const kirim = log(a, "catat_kas_keluar");
    expect(kirim).toHaveLength(2);
    expect(kirim[0]!.muatan.persetujuan_id).toBeNull();
    expect(kirim[1]!.muatan.persetujuan_id).toBeTruthy();
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    await waitFor(() => expect(uangSeharusnya()).toMatch(/-.*150\.000/));
  });
});

// ---------------------------------------------------------------- the store select ([rev 3.13 review], decision 281)
// The two stores never mix, also on screen. While a request of a screen is frozen (outcome unknown) or on its way, the store in
// the top bar cannot be switched (a note says why). A switch with nothing open remounts the money screens (keyed by store), so
// no drawer, form, amount, customer, bill, method, reference or approval dialog of the other store survives it.
const CATATAN = "Selesaikan pengiriman yang belum pasti dulu";
const pilihToko = (u: U, id: string) => u.selectOptions(screen.getByRole("combobox", { name: "Toko" }), id);
const selectToko = () => screen.getByRole("combobox", { name: "Toko" }) as HTMLSelectElement;
const terkunci = () => nonaktif(selectToko());
async function siapDuaToko(tokoDuaBuka = true) {
  const a = await siap();
  if (tokoDuaBuka) await a.aksiSekali("buka_sesi_kas", TOKO2, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  return a;
}
/** every action with its store and answer */
function rekam(a: AdapterPalsu) {
  const asli = a.aksiSekali.bind(a);
  const catatan: { aksi: string; toko: string; kunci: string; muatan: M; ok?: boolean; kode?: string }[] = [];
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    const e = { aksi: ak, toko, kunci, muatan: structuredClone(muatan) as M } as (typeof catatan)[number];
    catatan.push(e);
    const j = await asli(ak, toko, kunci, muatan);
    e.ok = j.ok;
    e.kode = j.kode;
    return j;
  });
  return catatan;
}
/** The first send of `aksi` is applied but its answer is held until `lepas()`: the send is on its way meanwhile. */
function tahanJawaban(a: AdapterPalsu, aksi: string) {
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
/** Sends of `aksi` fail in transport (after being applied when `sampai`) until `putus` is off; the ones after that are recorded with their store and answer. */
function putusRekam(a: AdapterPalsu, aksi: string) {
  const asli = a.aksiSekali.bind(a);
  const k = { putus: true, sampai: true, catat: [] as { toko: string; muatan: M; ok: boolean }[] };
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak !== aksi) return asli(ak, toko, kunci, muatan);
    if (k.putus) {
      if (k.sampai) await asli(ak, toko, kunci, muatan);
      throw new GalatTransport("Failed to fetch");
    }
    const j = await asli(ak, toko, kunci, muatan);
    k.catat.push({ toko, muatan: structuredClone(muatan) as M, ok: j.ok });
    return j;
  });
  return k;
}
const uang = () => screen.queryByTestId("uang-seharusnya")?.textContent ?? null;

async function kasMasukBeku(sampai: boolean) {
  const u = userEvent.setup();
  const a = await siapDuaToko();
  pasang(a, "/kas");
  await screen.findByTestId("uang-seharusnya");
  const k = putusRekam(a, "catat_kas_masuk");
  k.sampai = sampai;
  await u.click(screen.getByRole("button", { name: "Kas masuk" }));
  await u.type(screen.getByLabelText("Jumlah"), "5000");
  await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
  await u.click(screen.getByRole("button", { name: "Simpan" }));
  expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
  return { u, a, k };
}
async function tempoBeku(sampai: boolean) {
  const u = userEvent.setup();
  const a = await siapDuaToko();
  const { andi, nota } = await jualTempo(a);
  pasang(a, "/tempo");
  await isiTempo(u, andi.nama, nota.nomor, "10000");
  const k = putusRekam(a, "terima_pembayaran_tempo");
  k.sampai = sampai;
  await u.click(screen.getByRole("button", { name: "Bayar" }));
  expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 })).toBeTruthy();
  return { u, a, k, andi, nota };
}
const adaCatatan = () => screen.queryByText(CATATAN) !== null;

describe("the store select is locked while a request is frozen", () => {
  it("Kas harian: a frozen cash-in locks the select with a note; Kirim ulang ok unlocks it", async () => {
    const { u, a, k } = await kasMasukBeku(false);
    expect(terkunci()).toBe(true);
    expect(screen.getByText(CATATAN)).toBeTruthy();
    expect(selectToko().title).toBe(CATATAN);
    expect(selectToko().value).toBe(CV);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText("Kas masuk dicatat");
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(adaCatatan()).toBe(false);
    expect(selectToko().title).toBe("");
    expect(kunciUnik(a, "catat_kas_masuk")).toBe(1);
    expect((await a.sesiKasAktif(CV)).sesi?.kasMasuk).toBe(5000);
    expect((await a.sesiKasAktif(TOKO2)).sesi?.kasMasuk).toBe(0);
  }, 30000);

  it("Kas harian: a frozen cash-in whose answer was lost: Periksa ok unlocks the select", async () => {
    const { u, a } = await kasMasukBeku(true);
    expect(terkunci()).toBe(true);
    expect(adaCatatan()).toBe(true);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await screen.findByText("Kas masuk dicatat");
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(adaCatatan()).toBe(false);
    expect((await a.sesiKasAktif(TOKO2)).sesi?.kasMasuk).toBe(0);
  }, 30000);

  it("Bayar tempo: a frozen payment locks the select with a note; Kirim ulang ok unlocks it", async () => {
    const { u, a, k, andi, nota } = await tempoBeku(false);
    expect(terkunci()).toBe(true);
    expect(screen.getByText(CATATAN)).toBeTruthy();
    expect(selectToko().title).toBe(CATATAN);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByTestId("kertas-kwitansi");
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(adaCatatan()).toBe(false);
    expect(kunciUnik(a, "terima_pembayaran_tempo")).toBe(1);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  }, 30000);

  it("Bayar tempo: a frozen payment whose answer was lost: Periksa ok unlocks the select", async () => {
    const { u } = await tempoBeku(true);
    expect(terkunci()).toBe(true);
    expect(adaCatatan()).toBe(true);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await screen.findByTestId("kertas-kwitansi");
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(adaCatatan()).toBe(false);
  }, 30000);
});

describe("the store select is locked while a send is on its way", () => {
  it("Kas harian: the select is disabled from Simpan until the answer, then enabled", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    expect(terkunci()).toBe(false);
    expect(adaCatatan()).toBe(false);
    const lepas = tahanJawaban(a, "catat_kas_masuk");
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), "7000");
    await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(terkunci()).toBe(true));
    expect(screen.getByText(CATATAN)).toBeTruthy();
    expect(selectToko().value).toBe(CV);
    lepas();
    await screen.findByText("Kas masuk dicatat");
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(adaCatatan()).toBe(false);
    expect((await a.sesiKasAktif(CV)).sesi?.kasMasuk).toBe(7000);
    expect((await a.sesiKasAktif(TOKO2)).sesi?.kasMasuk).toBe(0);
  }, 30000);

  it("Kas harian: a cash-out on its way blocks the switch, so its approval refusal opens the dialog under the same store", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const lepas = tahanJawaban(a, "catat_kas_keluar");
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.type(screen.getByLabelText("Jumlah"), "250000");
    await u.type(screen.getByLabelText("Catatan kas"), "Beli lem CV");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(terkunci()).toBe(true));
    lepas();
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    expect(d).toBeTruthy();
    expect(selectToko().value).toBe(CV);                                          // no switch could happen meanwhile
    expect(uang()).toContain("100.000");
    await waitFor(() => expect(terkunci()).toBe(false));                           // the refusal is definite: nothing is open
  }, 30000);

  it("Bayar tempo: the select is disabled from Bayar until the answer, then enabled", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    await isiTempo(u, andi.nama, nota.nomor, "10000");
    expect(terkunci()).toBe(false);
    const lepas = tahanJawaban(a, "terima_pembayaran_tempo");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(terkunci()).toBe(true));
    expect(screen.getByText(CATATAN)).toBeTruthy();
    lepas();
    await screen.findByTestId("kertas-kwitansi");
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  }, 30000);

  it("a screen with nothing open (the cash drawer just shown) leaves the select enabled and without a note", async () => {
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    expect(terkunci()).toBe(false);
    expect(adaCatatan()).toBe(false);
  });
});

describe("a store switch with nothing open reopens the screen empty", () => {
  /** TOKO2's drawer is asked for but not answered until `lepas()`; CV's is answered at once */
  function tahanLaciToko2(a: AdapterPalsu) {
    const asli = a.sesiKasAktif.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "sesiKasAktif").mockImplementation(async (t: string) => {
      const j = await asli(t);
      if (t === TOKO2) await tahan;
      return j;
    });
    return lepas;
  }

  it("Kas harian: while the other store's drawer loads, the old drawer is gone and no write button is there; the write goes to the shown store", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    await a.aksiSekali("catat_kas_masuk", CV, kunciBaru(), { versi: 1, jenis: "kas_masuk_lain", jumlah: 33_000, catatan: "beda" });
    const lepas = tahanLaciToko2(a);
    pasang(a, "/kas");
    await waitFor(() => expect(uang()).toContain("133.000"));
    const kirim = rekam(a);
    await pilihToko(u, TOKO2);
    expect(uang()).toBeNull();                                                   // CV's drawer is not shown under TOKO2
    expect(screen.queryByRole("button", { name: "Kas masuk" })).toBeNull();      // and nothing can be written meanwhile
    expect(screen.queryByRole("button", { name: "Tutup laci" })).toBeNull();
    lepas();
    await waitFor(() => expect(uang()).toContain("100.000"));                    // TOKO2's own drawer
    expect(kirim.filter((x) => x.aksi === "catat_kas_masuk")).toHaveLength(0);
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), "7000");
    await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(uang()).toContain("107.000"));
    expect(kirim.filter((x) => x.aksi === "catat_kas_masuk").map((x) => x.toko)).toEqual([TOKO2]);
  }, 30000);

  it("Kas harian: a drawer answer that lands after the store was switched again is dropped (CV, TOKO2, CV)", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    await a.aksiSekali("catat_kas_masuk", CV, kunciBaru(), { versi: 1, jenis: "kas_masuk_lain", jumlah: 33_000, catatan: "beda" });
    const lepas = tahanLaciToko2(a);
    pasang(a, "/kas");
    await waitFor(() => expect(uang()).toContain("133.000"));
    await pilihToko(u, TOKO2);
    await pilihToko(u, CV);
    await waitFor(() => expect(uang()).toContain("133.000"));
    lepas();                                                                      // TOKO2's answer arrives last
    await new Promise((r) => setTimeout(r, 100));
    expect(selectToko().value).toBe(CV);
    expect(uang()).toContain("133.000");                                          // still CV's: the late answer went to a screen that is gone
  }, 30000);

  it("Kas harian: an open form and its typed amount of the old store are gone after a switch (rd3: the amount is not the other store's modal awal)", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko(false);                                           // TOKO2's drawer is not opened yet
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.type(screen.getByLabelText("Jumlah"), "70000");
    await u.type(screen.getByLabelText("Catatan kas"), "Beli lem CV");
    expect(terkunci()).toBe(false);                                               // an unsent form is not an open request
    const kirim = rekam(a);
    await pilihToko(u, TOKO2);
    const modal = await screen.findByLabelText("Modal awal (uang di laci)") as HTMLInputElement;
    expect(modal.value).not.toContain("70");
    expect(screen.queryByLabelText("Form kas")).toBeNull();
    expect(screen.queryByLabelText("Catatan kas")).toBeNull();
    expect(modal.value).toBe("");
    expect(nonaktif(screen.getByRole("button", { name: "Buka laci" }))).toBe(true);   // [rev 3.56] an empty box is not a float of 0
    await u.type(modal, "0");
    await u.click(screen.getByRole("button", { name: "Buka laci" }));
    await screen.findByText("Laci dibuka");
    expect(screen.queryByText(/dibuka \(toko/)).toBeNull();
    expect((await a.sesiKasAktif(TOKO2)).sesi?.modalAwal).toBe(0);
    expect(kirim.filter((x) => x.aksi === "buka_sesi_kas").map((x) => x.muatan.modal_awal)).toEqual([0]);
  }, 30000);

  it("Kas harian: the closing form's counted cash and Selisih do not carry into the other store's drawer", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    await u.click(screen.getByRole("button", { name: "Tutup laci" }));
    await u.type(screen.getByLabelText("Uang dihitung di laci"), "123000");
    await waitFor(() => expect(screen.getByText(/Selisih/).textContent).toContain("23.000"));
    await pilihToko(u, TOKO2);
    await waitFor(() => expect(screen.queryByLabelText("Uang dihitung di laci")).toBeNull());
    await waitFor(() => expect(uang()).toContain("100.000"));
    expect(screen.queryByText(/Selisih/)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Tutup laci" }));
    expect((screen.getByLabelText("Uang dihitung di laci") as HTMLInputElement).value).not.toContain("123");
    expect(screen.queryByText(/Selisih/)).toBeNull();                             // [rev 3.56] nothing counted yet: no difference is shown
    await u.type(screen.getByLabelText("Uang dihitung di laci"), "0");
    expect(screen.getByText(/Selisih/).textContent).toContain(rupiah(-100_000));  // TOKO2's own drawer
  }, 30000);

  it("Kas harian: the approval dialog is closed by a switch and no approved cash-out goes to the other store", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const kirim = rekam(a);
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.type(screen.getByLabelText("Jumlah"), "250000");
    await u.type(screen.getByLabelText("Catatan kas"), "Beli lem");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "stok habis");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(terkunci()).toBe(false));                          // the refusal is definite: a switch is allowed
    await pilihToko(u, TOKO2);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
    await screen.findByTestId("uang-seharusnya");
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    const keluar = kirim.filter((x) => x.aksi === "catat_kas_keluar");
    expect(keluar.map((x) => x.toko)).toEqual([CV]);                              // the one refused send; nothing went to TOKO2
    expect(kirim.find((x) => x.aksi === "minta_persetujuan")!.toko).toBe(CV);
  }, 30000);

  it("Bayar tempo: the customer, bill, amount, method and reference of the old store are gone after a switch, and nothing can be paid", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    await isiTempo(u, andi.nama, nota.nomor, "10000");
    await u.click(screen.getByRole("button", { name: "Transfer" }));
    await u.type(screen.getByLabelText("Referensi transfer"), "TRF-CV-1");
    expect(terkunci()).toBe(false);                                               // an unsent form is not an open request
    const kirim = rekam(a);
    await pilihToko(u, TOKO2);
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("heading", { name: andi.nama })).toBeNull();
    expect(screen.queryByRole("button", { name: new RegExp(nota.nomor) })).toBeNull();
    expect(screen.queryByRole("button", { name: "Bayar" })).toBeNull();
    expect(screen.queryByLabelText("Jumlah dibayar")).toBeNull();
    expect(screen.queryByLabelText("Referensi transfer")).toBeNull();
    expect(screen.getByText("Pilih pelanggan")).toBeTruthy();
    // back in the first store: a fresh screen, method cash, no reference, no amount typed before
    await pilihToko(u, CV);
    await u.click(await screen.findByRole("button", { name: new RegExp(andi.nama) }));
    await u.click(await within(await screen.findByRole("list", { name: "Tagihan" })).findByRole("button", { name: new RegExp(nota.nomor) }));
    expect(screen.getByLabelText("Uang diterima")).toBeTruthy();                  // cash, not transfer
    expect(screen.queryByLabelText("Referensi transfer")).toBeNull();
    await u.click(screen.getByRole("button", { name: "Transfer" }));
    expect((screen.getByLabelText("Referensi transfer") as HTMLInputElement).value).toBe("");
    expect(kirim.filter((x) => x.aksi === "terima_pembayaran_tempo")).toHaveLength(0);
  }, 30000);

  it("Bayar tempo: a customer list or bill answer of the old store that lands after the switch goes to a screen that is gone", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    const asli = a.tagihanPelanggan.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    vi.spyOn(a, "tagihanPelanggan").mockImplementation(async (t: string, p: string) => { const j = await asli(t, p); await tahan; return j; });
    await u.click(await screen.findByRole("button", { name: new RegExp(andi.nama) }));
    await pilihToko(u, TOKO2);
    lepas();                                                                      // the CV bills arrive under TOKO2
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("button", { name: new RegExp(nota.nomor) })).toBeNull();
    expect(screen.queryByRole("heading", { name: andi.nama })).toBeNull();
  }, 30000);
});

describe("a frozen request that ends in a refusal leaves the form in its own store", () => {
  it("Kas harian: a cash-in refused after the resend: the select is enabled, the form is still CV's and Simpan writes to CV", async () => {
    const { u, a, k } = await kasMasukBeku(false);
    expect(terkunci()).toBe(true);
    // another device closes CV's drawer meanwhile: the resend is refused (nothing written)
    const sesi = (await a.sesiKasAktif(CV)).sesi!;
    await a.aksiSekali("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: sesi.sesiKasId, uang_dihitung: 100_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" });
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(k.catat).toHaveLength(1));
    expect(k.catat[0]!.ok).toBe(false);
    await waitFor(() => expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull());
    expect(terkunci()).toBe(false);
    expect(adaCatatan()).toBe(false);
    expect(selectToko().value).toBe(CV);                                          // the switch was never possible
    expect((screen.getByLabelText("Catatan kas") as HTMLInputElement).value).toBe("Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(k.catat).toHaveLength(2));
    expect(k.catat.map((x) => x.toko)).toEqual([CV, CV]);
    expect(k.catat[1]!.muatan).toMatchObject({ jumlah: 5000, catatan: "Uang receh" });
    expect((await a.sesiKasAktif(TOKO2)).sesi?.kasMasuk).toBe(0);
  }, 40000);

  it("Kas harian: a closing refused after the resend: the select is enabled and the counted cash goes only to CV's drawer", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const k = putusRekam(a, "tutup_sesi_kas");
    k.sampai = false;
    await u.click(screen.getByRole("button", { name: "Tutup laci" }));
    await u.type(screen.getByLabelText("Uang dihitung di laci"), "123000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    expect(terkunci()).toBe(true);
    const sesiCv = (await a.sesiKasAktif(CV)).sesi!;
    await AdapterPalsu.prototype.aksiSekali.call(a, "tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: sesiCv.sesiKasId, uang_dihitung: 100_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" });
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(k.catat).toHaveLength(1));
    expect(k.catat[0]!.ok).toBe(false);
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(selectToko().value).toBe(CV);
    await waitFor(() => expect(nonaktif(screen.getByLabelText("Uang dihitung di laci"))).toBe(false));
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(k.catat).toHaveLength(2));
    expect(k.catat.map((x) => x.toko)).toEqual([CV, CV]);
    expect(k.catat[1]!.muatan).toMatchObject({ uang_dihitung: 123_000, sesi_kas_id: sesiCv.sesiKasId });
    expect((await a.sesiKasAktif(TOKO2)).sesi).not.toBeNull();                    // TOKO2's drawer was never closed
  }, 40000);

  it("Bayar tempo: a payment refused after the resend: the select is enabled, the customer and bill are CV's and Bayar sends to CV", async () => {
    const { u, a, k, andi, nota } = await tempoBeku(false);
    expect(terkunci()).toBe(true);
    // another device pays the whole bill meanwhile: the resend is refused
    const asli = AdapterPalsu.prototype.aksiSekali.bind(a);
    await asli("terima_pembayaran_tempo", CV, kunciBaru(), { versi: 1, nota_id: nota.id, metode: "tunai", jumlah: nota.total, uang_diterima: nota.total, referensi: null, minta_cetak: false, perangkat: "PC kasir" });
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(k.catat).toHaveLength(1));
    expect(k.catat[0]!.ok).toBe(false);
    await waitFor(() => expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull());
    expect(terkunci()).toBe(false);
    expect(selectToko().value).toBe(CV);
    expect(screen.getByRole("heading", { name: andi.nama })).toBeTruthy();       // CV's customer, under CV
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(k.catat).toHaveLength(2));
    expect(k.catat.map((x) => x.toko)).toEqual([CV, CV]);
    expect(k.catat[1]!.muatan).toMatchObject({ nota_id: nota.id });
  }, 40000);
});

// ---------------------------------------------------------------- a screen that was left starts no new write
// An instance of the screen that is no longer on screen must not start a money write: an approval whose decision lands
// after a store switch (or after leaving the screen) would otherwise send the old screen's request with nobody seeing it.
describe("a screen that was left starts no write", () => {
  it("Kas harian: the approver's decision lands after the store was switched: no cash-out is sent, CV's drawer is unchanged", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const kirim = rekam(a);
    const asliPutus = a.putuskanPersetujuan.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    let diputuskan = false;
    vi.spyOn(a, "putuskanPersetujuan").mockImplementation(async (m) => { const j = await asliPutus(m); diputuskan = true; await tahan; return j; });
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.type(screen.getByLabelText("Jumlah"), "250000");
    await u.type(screen.getByLabelText("Catatan kas"), "Beli lem");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "stok habis");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));            // the decision is on its way
    await waitFor(() => expect(diputuskan).toBe(true));
    expect(terkunci()).toBe(false);                                               // the only send so far (the refusal) is over
    await pilihToko(u, TOKO2);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
    await screen.findByTestId("uang-seharusnya");
    lepas();
    await new Promise((r) => setTimeout(r, 400));
    const keluar = kirim.filter((x) => x.aksi === "catat_kas_keluar");
    expect(keluar).toHaveLength(1);                                               // only the refused first send; nothing after the switch
    expect(keluar[0]!.ok).toBe(false);
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"))).toEqual([]);
    expect((await a.sesiKasAktif(CV)).sesi?.kasKeluar).toBe(0);
    expect((await a.sesiKasAktif(TOKO2)).sesi?.kasKeluar).toBe(0);
  }, 30000);
});

// ---------------------------------------------------------------- a frozen request survives leaving the screen
// Kas harian and Bayar tempo keep their intents across leaving the screen (useNiat `simpan`, as Penyesuaian does): the
// frozen entry comes back frozen with the same key (so it is never made twice), the store select is locked again, and an ok
// that landed while the screen was closed is shown once on return.
const ke = (u: U, nama: string) => u.click(within(screen.getByRole("navigation")).getByRole("link", { name: nama }));
const simpananNiat = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"));

describe("Kas harian: a frozen entry survives leaving the screen", () => {
  it("a frozen cash-in comes back frozen with its form, the same key and the select locked; Kirim ulang records it once", async () => {
    const { u, a, k } = await kasMasukBeku(false);
    const kunci = (JSON.parse(sessionStorage.getItem(simpananNiat()[0]!)!) as { kunci: string }).kunci;   // the key kept with the intent
    expect(terkunci()).toBe(true);
    await ke(u, "Bayar tempo");
    await waitFor(() => expect(terkunci()).toBe(false));
    await ke(u, "Kas harian");
    await screen.findByText(/Pengiriman belum pasti/);
    expect(terkunci()).toBe(true);                                                // the restored intent locks the select again
    expect(screen.getByText(CATATAN)).toBeTruthy();
    expect(screen.getByText(/^Kas masuk .*5\.000/)).toBeTruthy();                 // the banner names the entry
    // the form shows the frozen entry, locked
    await screen.findByLabelText("Jumlah");
    expect(screen.getByLabelText("Jumlah")).toHaveProperty("value", "5.000");
    expect(screen.getByLabelText("Catatan kas")).toHaveProperty("value", "Uang receh");
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(true);
    expect(nonaktif(screen.getByRole("button", { name: "Simpan" }))).toBe(true);
    for (const n of ["Kas masuk", "Kas keluar", "Setor bank", "Tutup laci"]) expect(nonaktif(screen.getByRole("button", { name: n }))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText("Kas masuk dicatat");
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(k.catat).toHaveLength(1);
    expect(log(a, "catat_kas_masuk").map((x) => x.kunci)).toEqual([kunci]);      // the same key, the only send that arrived
    expect((await a.sesiKasAktif(CV)).sesi?.kasMasuk).toBe(5000);                 // once
    expect(simpananNiat()).toEqual([]);
  }, 40000);

  it("a frozen cash-out that had its approval comes back frozen; Kirim ulang resends the same request with the same approval, once", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    // the approved send is lost in transport (nothing arrives); the first, unapproved one is answered (refused)
    const asli = a.aksiSekali.bind(a);
    const k = { putus: true, catat: [] as { kunci: string; muatan: M; ok: boolean }[] };
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak === "catat_kas_keluar" && muatan.persetujuan_id && k.putus) throw new GalatTransport("Failed to fetch");
      const j = await asli(ak, toko, kunci, muatan);
      if (ak === "catat_kas_keluar") k.catat.push({ kunci, muatan: structuredClone(muatan) as M, ok: j.ok });
      return j;
    });
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.type(screen.getByLabelText("Jumlah"), "250000");
    await u.type(screen.getByLabelText("Catatan kas"), "Beli lem");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.type(within(d).getByLabelText("Alasan"), "stok habis");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
    await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
    await u.selectOptions(pilih, "uid-senior-1");
    await u.type(within(d).getByLabelText("PIN penyetuju"), "111111");
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    expect(k.catat).toHaveLength(1);                                              // only the refusal answered
    const kunci = k.catat[0]!.kunci;
    await ke(u, "Bayar tempo");
    await ke(u, "Kas harian");
    await screen.findByText(/Pengiriman belum pasti/);
    expect(terkunci()).toBe(true);
    expect(screen.getByText(/^Kas keluar .*250\.000/)).toBeTruthy();
    expect(screen.getByLabelText("Jumlah")).toHaveProperty("value", "250.000");
    expect(screen.getByLabelText("Catatan kas")).toHaveProperty("value", "Beli lem");
    expect(screen.getByLabelText("Jenis kas keluar")).toHaveProperty("value", "biaya");
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(true);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText("Kas keluar dicatat");
    expect(k.catat).toHaveLength(2);
    expect(k.catat[1]!.ok).toBe(true);
    expect(k.catat[1]!.kunci).toBe(kunci);
    expect(k.catat[1]!.muatan.persetujuan_id).toBeTruthy();
    expect(k.catat[1]!.muatan).toMatchObject({ jumlah: 250_000, catatan: "Beli lem", jenis: "biaya" });
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya").textContent).toMatch(/-.*150\.000/));   // once
    expect(simpananNiat()).toEqual([]);
  }, 40000);

  it("an ok that lands while the screen is left is shown when it is opened again, once, and nothing is sent again", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const lepas = tahanJawaban(a, "catat_kas_masuk");
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), "7000");
    await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(terkunci()).toBe(true));
    await ke(u, "Bayar tempo");
    lepas();                                                                      // the answer arrives while the screen is closed
    await waitFor(() => expect(simpananNiat().map((x) => JSON.parse(sessionStorage.getItem(x)!)).filter((x) => x.selesai === true)).toHaveLength(1));
    await ke(u, "Kas harian");
    expect(await screen.findByText("Kas masuk dicatat")).toBeTruthy();
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(terkunci()).toBe(false);
    expect(simpananNiat()).toEqual([]);                                           // shown once, then dropped
    await waitFor(() => expect(screen.getByTestId("uang-seharusnya").textContent).toContain("107.000"));
    expect(log(a, "catat_kas_masuk")).toHaveLength(1);
    await ke(u, "Bayar tempo");
    await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    expect(screen.queryByText("Kas masuk dicatat")).toBeNull();                   // not again
  }, 30000);
});

describe("Bayar tempo: a frozen payment survives leaving the screen", () => {
  it("a frozen payment comes back frozen with its banner, the same key and the select locked; Kirim ulang records it once", async () => {
    const { u, a, k, andi, nota } = await tempoBeku(false);
    const kunci = (JSON.parse(sessionStorage.getItem(simpananNiat()[0]!)!) as { kunci: string }).kunci;   // the key kept with the intent
    expect(terkunci()).toBe(true);
    await ke(u, "Kas harian");
    await waitFor(() => expect(terkunci()).toBe(false));
    await ke(u, "Bayar tempo");
    await screen.findByText(/Pengiriman belum pasti/);
    expect(terkunci()).toBe(true);
    expect(screen.getByText(CATATAN)).toBeTruthy();
    expect(screen.getByText(new RegExp(`Pembayaran: .*${nota.nomor}.*10\\.000.*tunai`))).toBeTruthy();   // the banner names the payment
    expect(nonaktif(await screen.findByRole("button", { name: new RegExp(andi.nama) }))).toBe(true);        // the customers cannot be changed
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByTestId("kertas-kwitansi");
    await waitFor(() => expect(terkunci()).toBe(false));
    expect(k.catat).toHaveLength(1);
    expect(log(a, "terima_pembayaran_tempo").map((x) => x.kunci)).toEqual([kunci]);   // the same key, the only send that arrived
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);     // once
    expect(simpananNiat()).toEqual([]);
  }, 40000);

  it("an ok that lands while the screen is left is shown when it is opened again, once, and the debt dropped once", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    await isiTempo(u, andi.nama, nota.nomor, "10000");
    const lepas = tahanJawaban(a, "terima_pembayaran_tempo");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(terkunci()).toBe(true));
    await ke(u, "Kas harian");
    lepas();
    await waitFor(() => expect(simpananNiat().map((x) => JSON.parse(sessionStorage.getItem(x)!)).filter((x) => x.selesai === true)).toHaveLength(1));
    await ke(u, "Bayar tempo");
    expect(await screen.findByTestId("kertas-kwitansi")).toBeTruthy();            // the finished payment, as when it is answered on screen
    expect(simpananNiat()).toEqual([]);
    expect(terkunci()).toBe(false);
    expect(log(a, "terima_pembayaran_tempo")).toHaveLength(1);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  }, 30000);

  it("a frozen payment refused after coming back: the refusal is shown with its payment though no bill is chosen, and goes when another customer is opened or the payment is made", async () => {
    const { u, a, k, andi, nota } = await tempoBeku(false);
    await ke(u, "Kas harian");
    // the drawer is closed meanwhile
    const sesi = (await a.sesiKasAktif(CV)).sesi!;
    const asli = AdapterPalsu.prototype.aksiSekali.bind(a);
    expect((await asli("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: sesi.sesiKasId, uang_dihitung: 100_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" })).ok).toBe(true);
    await ke(u, "Bayar tempo");
    await screen.findByText(/Pengiriman belum pasti/);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await waitFor(() => expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull());
    expect(k.catat.map((x) => x.ok)).toEqual([false]);
    const tolakan = () => screen.queryAllByRole("alert").map((x) => x.textContent ?? "");
    expect(tolakan()).toHaveLength(1);
    expect(tolakan()[0]).toContain(PESAN_KODE.SESI_KAS_BELUM_DIBUKA!);
    expect(tolakan()[0]).toMatch(new RegExp(`Pembayaran ini belum tercatat: ${andi.nama}, ${nota.nomor} Rp.10\\.000 \\(tunai\\)`));
    // the customer and the bill are opened to take the payment again: the refusal is still there, once
    await isiTempo(u, andi.nama, nota.nomor, "10000");
    expect(tolakan()).toHaveLength(1);
    // another customer: the refusal is not his
    await u.type(screen.getByLabelText("Cari pelanggan"), "Interior");
    await u.click(await screen.findByRole("button", { name: /Interior/ }));
    expect(tolakan()).toEqual([]);
    // the drawer is open again: the payment is taken once
    expect((await asli("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 })).ok).toBe(true);
    await u.clear(screen.getByLabelText("Cari pelanggan"));
    await isiTempo(u, andi.nama, nota.nomor, "10000");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await screen.findByTestId("kertas-kwitansi");
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  }, 40000);
});

// ---------------------------------------------------------------- an ok that lands while the screen is left
// The left instance answers `tertunda`, not `ok`: the cashier who moved on is not pulled to the print page, and the finished
// result is shown (and printed) exactly once, when the screen it belongs to is opened again.

/** How many times a print page's paper (by test id) came up, counted from now on: a page that is on screen when this is called counts as one. */
function hitungKertas(testid: string) {
  const ada = () => document.querySelector(`[data-testid="${testid}"]`) !== null;
  const c = { n: ada() ? 1 : 0, ada: ada() };
  const peneliti = new MutationObserver(() => {
    const kini = ada();
    if (kini && !c.ada) c.n++;
    c.ada = kini;
  });
  peneliti.observe(document.body, { childList: true, subtree: true });
  return { jumlah: () => c.n, henti: () => peneliti.disconnect() };
}
const adaSelesai = () => simpananNiat().map((x) => JSON.parse(sessionStorage.getItem(x)!)).filter((x) => x.selesai === true).length;
const diBayarTempo = () => screen.queryByLabelText("Cari pelanggan") !== null;
const diKasHarian = () => screen.queryByTestId("uang-seharusnya") !== null;

describe("an ok that lands while the screen is left does not touch the screen the cashier is on", () => {
  it("Bayar tempo: the cashier who moved to Kas harian stays there; the kwitansi comes up once, when Bayar tempo is opened again", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    await isiTempo(u, andi.nama, nota.nomor, "10000");
    const lepas = tahanJawaban(a, "terima_pembayaran_tempo");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(terkunci()).toBe(true));
    await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    const kwitansi = hitungKertas("kertas-kwitansi");
    lepas();
    await waitFor(() => expect(adaSelesai()).toBe(1));
    await new Promise((r) => setTimeout(r, 200));
    // still on Kas harian: no print page, no navigation
    expect(screen.queryByTestId("kertas-kwitansi")).toBeNull();
    expect(diKasHarian()).toBe(true);
    expect(kwitansi.jumlah()).toBe(0);
    // reopened: the kwitansi comes up, once
    await ke(u, "Bayar tempo");
    expect(await screen.findByTestId("kertas-kwitansi")).toBeTruthy();
    expect(adaSelesai()).toBe(0);
    expect(kwitansi.jumlah()).toBe(1);
    // and not a second time on the next visit
    await ke(u, "Kas harian");
    await screen.findByTestId("uang-seharusnya");
    await ke(u, "Bayar tempo");
    await waitFor(() => expect(diBayarTempo()).toBe(true));
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByTestId("kertas-kwitansi")).toBeNull();
    expect(kwitansi.jumlah()).toBe(1);
    expect(simpananNiat()).toEqual([]);
    expect(log(a, "terima_pembayaran_tempo")).toHaveLength(1);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
    kwitansi.henti();
  }, 40000);

  it("Kas harian: a closing that lands while the cashier is on Bayar tempo does not pull them to the summary; it prints once when Kas harian is opened again", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const lepas = tahanJawaban(a, "tutup_sesi_kas");
    await u.click(screen.getByRole("button", { name: "Tutup laci" }));
    await u.type(screen.getByLabelText("Uang dihitung di laci"), "90000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(terkunci()).toBe(true));
    await ke(u, "Bayar tempo");
    await screen.findByLabelText("Cari pelanggan");
    const ringkasan = hitungKertas("kertas-ringkasan");
    lepas();
    await waitFor(() => expect(adaSelesai()).toBe(1));
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByTestId("kertas-ringkasan")).toBeNull();
    expect(diBayarTempo()).toBe(true);
    expect(ringkasan.jumlah()).toBe(0);
    await ke(u, "Kas harian");
    expect(await screen.findByTestId("kertas-ringkasan")).toBeTruthy();
    expect(adaSelesai()).toBe(0);
    expect(ringkasan.jumlah()).toBe(1);
    await ke(u, "Bayar tempo");
    await screen.findByLabelText("Cari pelanggan");
    await ke(u, "Kas harian");
    await screen.findByRole("button", { name: "Buka laci" });                       // the drawer is closed now
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByTestId("kertas-ringkasan")).toBeNull();
    expect(ringkasan.jumlah()).toBe(1);
    expect(simpananNiat()).toEqual([]);
    expect(log(a, "tutup_sesi_kas")).toHaveLength(1);
    ringkasan.henti();
  }, 40000);
});

describe("useNiat: the answer of an ok that lands after the instance was left", () => {
  /** A bare instance of the hook that the test can unmount. */
  async function pasangHook(opsi: { simpan?: string }) {
    const a = await siap();
    const h: { niat: ReturnType<typeof useNiat> | null; tutup: () => void } = { niat: null, tutup: () => undefined };
    function Pemakai() {
      const { saya } = useApp();
      const [tampil, setTampil] = useState(true);
      h.tutup = () => setTampil(false);
      return saya && tampil ? <Isi /> : null;
    }
    function Isi() {
      h.niat = useNiat(CV, opsi);
      return null;
    }
    render(<MemoryRouter><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><Pemakai /></PenyediaApp></MemoryRouter>);
    await waitFor(() => expect(h.niat).not.toBeNull());
    return { a, h };
  }
  const MUATAN = { versi: 1, jenis: "kas_masuk_lain", jumlah: 5000, catatan: "Uang receh" };

  it("a mounted instance gets ok", async () => {
    const { h } = await pasangHook({ simpan: "uji" });
    const r = await h.niat!.tulis("masuk", "catat_kas_masuk", MUATAN, { label: "x" });
    expect(r.jenis).toBe("ok");
    expect(adaSelesai()).toBe(0);
  });

  it("an unmounted instance that keeps its intents gets tertunda, and the finished copy is kept once", async () => {
    const { a, h } = await pasangHook({ simpan: "uji" });
    const lepas = tahanJawaban(a, "catat_kas_masuk");
    const niat = h.niat!;
    let hasil!: Promise<HasilTulis<Record<string, unknown>>>;
    act(() => { hasil = niat.tulis("masuk", "catat_kas_masuk", MUATAN, { label: "x" }); });
    await waitFor(() => expect(log(a, "catat_kas_masuk")).toHaveLength(1));
    act(() => h.tutup());
    lepas();
    expect((await hasil).jenis).toBe("tertunda");
    expect(adaSelesai()).toBe(1);
    expect(log(a, "catat_kas_masuk")).toHaveLength(1);
  });

  it("an unmounted instance that keeps nothing gets tertunda too", async () => {
    const { a, h } = await pasangHook({});
    const lepas = tahanJawaban(a, "catat_kas_masuk");
    const niat = h.niat!;
    let hasil!: Promise<HasilTulis<Record<string, unknown>>>;
    act(() => { hasil = niat.tulis("masuk", "catat_kas_masuk", MUATAN); });
    await waitFor(() => expect(log(a, "catat_kas_masuk")).toHaveLength(1));
    act(() => h.tutup());
    lepas();
    expect((await hasil).jenis).toBe("tertunda");
    expect(simpananNiat()).toEqual([]);
  });

  it("an unmounted instance whose send is refused still gets the refusal, not tertunda", async () => {
    const { a, h } = await pasangHook({ simpan: "uji" });
    const lepas = tahanJawaban(a, "catat_kas_masuk");
    const niat = h.niat!;
    let hasil!: Promise<HasilTulis<Record<string, unknown>>>;
    // no drawer is open: the database refuses the cash-in
    const sesi = (await a.sesiKasAktif(CV)).sesi!;
    const tutup = await a.aksiSekali("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: sesi.sesiKasId, uang_dihitung: 100_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" });
    expect(tutup.ok, JSON.stringify([tutup.kode, tutup.rincian])).toBe(true);
    act(() => { hasil = niat.tulis("masuk", "catat_kas_masuk", MUATAN, { label: "x" }); });
    await waitFor(() => expect(log(a, "catat_kas_masuk")).toHaveLength(1));
    act(() => h.tutup());
    lepas();
    expect((await hasil).jenis).toBe("tolak");
  });
});
