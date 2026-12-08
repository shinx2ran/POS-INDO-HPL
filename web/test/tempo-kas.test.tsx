// Bayar tempo and Kas harian: one request key per intent (6.3, decision 281 and the stock-count screens' rule). The key is
// kept after a refusal (the form may be edited and sent again) and ends only at ok; when the outcome is unknown the request is
// FROZEN with its key: the amount, the bill, the method, the form's open/close cannot change what is sent, and only "Kirim ulang"
// (the same request) or "Periksa" (what the database stored under the key) is possible. Every name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { rupiah } from "../src/data/waktu.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PESAN_KODE } from "@pos/kontrak";
import { PenyediaApp } from "../src/konteks.tsx";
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

  it("a refusal keeps the key: the amount may be edited and goes under the same key; the debt dropped once", async () => {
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
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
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

// ---------------------------------------------------------------- the store switch ([rev 3.13 review])
// A frozen request belongs to the store it was made in: switching the store in the top bar must neither resend it into the
// other store nor check the other store's history. The screens are not keyed by store (that would drop the freeze).
describe("a frozen request survives a store switch in its own store", () => {
  const pilihToko = (u: U, id: string) => u.selectOptions(screen.getByRole("combobox", { name: "Toko" }), id);
  async function siapDuaToko() {
    const a = await siap();
    await a.aksiSekali("buka_sesi_kas", TOKO2, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    return a;
  }
  async function kasMasukBeku(sampai: boolean) {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const k = hilangkanJawaban(a, "catat_kas_masuk");
    k.sampai = sampai;
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), "5000");
    await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 5000 })).toBeTruthy();
    return { u, a, k };
  }

  it("Kas harian: Kirim ulang after the switch records the cash-in in the store it was made in, and the banner names that store", async () => {
    const { u, a, k } = await kasMasukBeku(false);
    await pilihToko(u, TOKO2);
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(screen.getByText(/\(toko CV Contoh Jaya\)/)).toBeTruthy();       // the banner names the store it belongs to
    expect(nonaktif(screen.getByLabelText("Jumlah"))).toBe(true);             // still locked: no new payment can start
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/Kas masuk dicatat \(toko CV Contoh Jaya\)/);
    const kirim = log(a, "catat_kas_masuk");
    expect(new Set(kirim.map((x) => x.kunci)).size).toBe(1);
    expect((await a.sesiKasAktif(CV)).sesi?.kasMasuk).toBe(5000);
    expect((await a.sesiKasAktif(TOKO2)).sesi?.kasMasuk).toBe(0);
  }, 20000);

  it("Kas harian: Periksa after the switch finds the record of the store it was made in", async () => {
    const { u, a } = await kasMasukBeku(true);
    await pilihToko(u, TOKO2);
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    expect(await screen.findByText(/Kas masuk dicatat \(toko CV Contoh Jaya\)/)).toBeTruthy();
    expect(screen.queryByText(/Belum tercatat di server/)).toBeNull();
    expect((await a.sesiKasAktif(TOKO2)).sesi?.kasMasuk).toBe(0);
  }, 20000);

  async function tempoBeku(sampai: boolean) {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    await isiTempo(u, andi.nama, nota.nomor, "10000");
    const k = hilangkanJawaban(a, "terima_pembayaran_tempo");
    k.sampai = sampai;
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    expect(await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 5000 })).toBeTruthy();
    return { u, a, k, andi, nota };
  }

  it("Bayar tempo: Periksa after the switch finds the payment of the store it was made in", async () => {
    const { u, a } = await tempoBeku(true);
    await pilihToko(u, TOKO2);
    expect(screen.getByText(/Pengiriman belum pasti/)).toBeTruthy();
    expect(screen.getByText(/\(toko CV Contoh Jaya\)/)).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Periksa" }));
    await screen.findByTestId("kertas-kwitansi");
  }, 20000);

  it("Bayar tempo: Kirim ulang after the switch goes to the store it was made in", async () => {
    const { u, a, k, andi, nota } = await tempoBeku(false);
    await pilihToko(u, TOKO2);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByTestId("kertas-kwitansi");
    expect(kunciUnik(a, "terima_pembayaran_tempo")).toBe(1);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
  }, 20000);
});

// ---------------------------------------------------------------- the store switch: what the screen shows ([rev 3.13 re-check])
// The two stores never mix on screen either: after a switch the other store's drawer, customer, bill and approval dialog are
// gone, and an ok answer for a request of another store says which store it was recorded in.
describe("a store switch leaves nothing of the other store on screen", () => {
  const pilihToko = (u: U, id: string) => u.selectOptions(screen.getByRole("combobox", { name: "Toko" }), id);
  async function siapDuaToko() {
    const a = await siap();
    await a.aksiSekali("buka_sesi_kas", TOKO2, kunciBaru(), { versi: 1, modal_awal: 100_000 });
    return a;
  }
  /** every action with its store and answer; `ubah` may rewrite the answer of an action */
  function rekam(a: AdapterPalsu, ubah?: (aksi: string, j: Awaited<ReturnType<AdapterPalsu["aksiSekali"]>>) => void) {
    const asli = a.aksiSekali.bind(a);
    const catatan: { aksi: string; toko: string; kunci: string; muatan: M; ok?: boolean }[] = [];
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      const e = { aksi: ak, toko, kunci, muatan: structuredClone(muatan) as M } as (typeof catatan)[number];
      catatan.push(e);
      const j = await asli(ak, toko, kunci, muatan);
      e.ok = j.ok;
      ubah?.(ak, j);
      return j;
    });
    return catatan;
  }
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
  const uang = () => screen.queryByTestId("uang-seharusnya")?.textContent ?? null;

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
  }, 20000);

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
    expect(screen.getByRole("combobox", { name: "Toko" })).toHaveProperty("value", CV);
    expect(uang()).toContain("133.000");                                          // still CV's: the late answer was dropped
  }, 20000);

  it("Kas harian: an open form of the old store is closed by a switch", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), "7000");
    await pilihToko(u, TOKO2);
    await waitFor(() => expect(screen.queryByLabelText("Jumlah")).toBeNull());
    await screen.findByTestId("uang-seharusnya");
    expect(screen.queryByLabelText("Jumlah")).toBeNull();
  }, 20000);

  it("Bayar tempo: the customer and bill of the old store are gone after a switch, and nothing can be paid", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    await u.click(await screen.findByRole("button", { name: new RegExp(andi.nama) }));
    await u.click(await within(await screen.findByRole("list", { name: "Tagihan" })).findByRole("button", { name: new RegExp(nota.nomor) }));
    expect(screen.getByRole("button", { name: "Bayar" })).toBeTruthy();
    const kirim = rekam(a);
    await pilihToko(u, TOKO2);
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("heading", { name: andi.nama })).toBeNull();
    expect(screen.queryByRole("button", { name: new RegExp(nota.nomor) })).toBeNull();
    expect(screen.queryByRole("button", { name: "Bayar" })).toBeNull();
    expect(screen.queryByLabelText("Jumlah dibayar")).toBeNull();
    expect(screen.getByText("Pilih pelanggan")).toBeTruthy();
    expect(kirim.filter((x) => x.aksi === "terima_pembayaran_tempo")).toHaveLength(0);
  }, 20000);

  it("Bayar tempo: a customer list or bill answer of the old store that lands after the switch is dropped", async () => {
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
  }, 20000);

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
    await pilihToko(u, TOKO2);
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
    await screen.findByTestId("uang-seharusnya");
    expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull();
    const keluar = kirim.filter((x) => x.aksi === "catat_kas_keluar");
    expect(keluar.map((x) => x.toko)).toEqual([CV]);                              // the one refused send; nothing went to TOKO2
    expect(kirim.find((x) => x.aksi === "minta_persetujuan")!.toko).toBe(CV);
  }, 20000);

  it("Kas harian: an ok for a request of the other store names that store", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const k = hilangkanJawaban(a, "catat_kas_masuk");
    k.sampai = false;
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), "5000");
    await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    await pilihToko(u, TOKO2);
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    const m = await screen.findByText(/Kas masuk dicatat/);
    expect(m.textContent).toBe("Kas masuk dicatat (toko CV Contoh Jaya)");
    expect((await a.sesiKasAktif(CV)).sesi?.kasMasuk).toBe(5000);
    expect((await a.sesiKasAktif(TOKO2)).sesi?.kasMasuk).toBe(0);
  }, 30000);

  it("Kas harian: an ok for a request of the shown store names no store", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    pasang(a, "/kas");
    await screen.findByTestId("uang-seharusnya");
    const k = hilangkanJawaban(a, "catat_kas_masuk");
    k.sampai = false;
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(screen.getByLabelText("Jumlah"), "5000");
    await u.type(screen.getByLabelText("Catatan kas"), "Uang receh");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 8000 });
    k.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    expect((await screen.findByText(/Kas masuk dicatat/)).textContent).toBe("Kas masuk dicatat");
  }, 30000);

  it("Bayar tempo: an ok for a payment of the other store names that store, and the old store's customer is cleared", async () => {
    const u = userEvent.setup();
    const a = await siapDuaToko();
    const { andi, nota } = await jualTempo(a);
    pasang(a, "/tempo");
    await isiTempo(u, andi.nama, nota.nomor, "10000");
    // every send fails before it is applied, until `putus` is off; then the answer comes without a receipt, so the line is shown
    const asli = a.aksiSekali.bind(a);
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
      if (ak !== "terima_pembayaran_tempo") return asli(ak, toko, kunci, muatan);
      if (putus) throw new GalatTransport("Failed to fetch");
      const j = await asli(ak, toko, kunci, muatan);
      return { ...j, data: { ...(j.data as M), kwitansi: null } };
    });
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await screen.findByText(/Pengiriman belum pasti/, {}, { timeout: 5000 });
    await pilihToko(u, TOKO2);
    expect(screen.getByText(/\(toko CV Contoh Jaya\)/)).toBeTruthy();             // frozen: the form stays as it was sent
    putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    const m = await screen.findByText(/Pembayaran tersimpan/);
    expect(m.textContent).toBe(`Pembayaran tersimpan, sisa ${rupiah(nota.total - 10_000)} (toko CV Contoh Jaya)`);
    expect(kunciUnik(a, "terima_pembayaran_tempo")).toBe(1);
    expect(await sisaTagihan(a, andi.pelangganId)).toBe(nota.total - 10_000);
    // the other store's customer and bill do not stay on screen once the request is done
    expect(screen.queryByRole("heading", { name: andi.nama })).toBeNull();
    expect(screen.queryByRole("button", { name: new RegExp(nota.nomor) })).toBeNull();
  }, 30000);
});
