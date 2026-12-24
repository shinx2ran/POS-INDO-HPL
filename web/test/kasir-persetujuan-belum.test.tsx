// [rev 3.56] (H25-2, k7D-4) "Sudah disetujui dari ponsel" or Proses pressed before the approver has decided: the save is refused with
// PERSETUJUAN_BELUM_DIPUTUSKAN, the request is still alive, so it stays on the cart (or the Koreksi) and the same one is used once it is approved.
// Every item, name and number is invented.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

type U = ReturnType<typeof userEvent.setup>;
type M = Record<string, unknown>;
type Minta = { id: string; jenisAksi: string; putusan: unknown; kedaluwarsa: number };
const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell
const TUNGGU = "Penyetuju belum memutuskan. Tunggu keputusannya, lalu tekan Proses lagi.";
const TUNGGU_KOREKSI = "Penyetuju belum memutuskan. Tunggu keputusannya, lalu tekan Proses koreksi lagi.";
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

async function siap(awal = "/kasir", buka: (a: AdapterPalsu) => Promise<void> = async () => undefined) {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  await buka(a);
  localStorage.setItem("pos:perangkat", "PC kasir");
  render(<MemoryRouter initialEntries={[awal]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  return { u, a };
}
async function tambah(u: U, kode: string, n: number) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.clear(cari);
  await u.type(cari, kode);
  await waitFor(() => expect(within(screen.getByRole("listbox", { name: "Hasil cari" })).getAllByRole("option")).toHaveLength(1));
  await u.keyboard("{Enter}");
  await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(n));
}
const minta = (a: AdapterPalsu) => (a as unknown as { minta: Minta[] }).minta;
/** The approver decides on his phone. */
const putuskan = (x: Minta) => { x.putusan = { keputusan: "disetujui", oleh: "uid-pemilik-1" }; };
const log = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi) as unknown as { kunci: string; muatan: M }[];
const proses = (u: U) => u.click(screen.getByRole("button", { name: /^Proses/ }));
const dialog = () => screen.queryByRole("dialog", { name: "Persetujuan" });
const tolakan = async (kode: string) => { await waitFor(() => expect(screen.queryAllByRole("alert").map((e) => e.textContent).join()).toContain(kode)); };
/** The request is sent and "Sudah disetujui dari ponsel" pressed at once: nobody has decided yet. */
async function terlaluCepat(u: U) {
  const d = await screen.findByRole("dialog", { name: "Persetujuan" });
  const alasan = within(d).getByLabelText("Alasan") as HTMLInputElement;
  if (!alasan.value) await u.type(alasan, "uji");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  await u.click(await within(d).findByRole("button", { name: "Sudah disetujui dari ponsel" }));
  await waitFor(() => expect(dialog()).toBeNull());
}
/** One HPL sheet of 185.000 with a discount of 40.000 (above the free limit), its approval asked and not decided. */
async function diskonMenunggu() {
  const x = await siap();
  await tambah(x.u, "HPL-0001", 1);
  await x.u.type(screen.getByLabelText("Diskon nota"), "40000");
  await x.u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
  await terlaluCepat(x.u);
  return x;
}

describe("a sale whose approval is not decided yet", () => {
  it("one store: refused, the approval stays, and the next Proses saves with the same request on the same key", async () => {
    const { u, a } = await diskonMenunggu();
    await proses(u);
    await tolakan("PERSETUJUAN_BELUM_DIPUTUSKAN");
    await screen.findByText(TUNGGU);
    expect(screen.getByText("Diskon disetujui")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Diskon: perlu persetujuan" })).toBeNull();
    putuskan(minta(a)[0]!);
    await proses(u);
    await screen.findByTestId("nomor-nota");
    const l = log(a, "simpan_nota");
    expect(l.map((x) => (x.muatan.diskon_nota as M).persetujuan_id)).toEqual([minta(a)[0]!.id, minta(a)[0]!.id]);
    expect(new Set(l.map((x) => x.kunci)).size).toBe(1);
    expect(minta(a)).toHaveLength(1);
    expect((await a.riwayatHariIni(CV, 10, 0)).map((x) => x.total)).toEqual([145_000]);
  }, 30_000);

  it("two stores: the approval of the one store's part stays, and the next Proses saves both notas with it", async () => {
    const { u, a } = await siap();
    await tambah(u, "HPL-0001", 1); await tambah(u, "CAT-0005", 2);
    await u.click(screen.getByRole("button", { name: "Ganti" }));
    await u.type(screen.getByLabelText("Cari pelanggan"), "Andi");
    await u.click(await screen.findByRole("button", { name: /Pak Andi Tukang/ }));
    await u.click(screen.getByRole("button", { name: "Tempo Toko Contoh Dua" }));   // no tempo terms there
    await u.click(await screen.findByRole("button", { name: "Tempo Toko Contoh Dua: perlu persetujuan" }));
    await terlaluCepat(u);
    await proses(u);
    await tolakan("PERSETUJUAN_BELUM_DIPUTUSKAN");
    await screen.findByText(TUNGGU);
    expect(screen.queryByRole("button", { name: "Tempo Toko Contoh Dua: perlu persetujuan" })).toBeNull();
    putuskan(minta(a)[0]!);
    await proses(u);
    await screen.findByTestId("nomor-nota-2");
    const l = log(a, "simpan_keranjang");
    expect(l.map((x) => (x.muatan.bagian as M[])[1]!.persetujuan_tempo_id)).toEqual([minta(a)[0]!.id, minta(a)[0]!.id]);
    expect(minta(a)).toHaveLength(1);
  }, 30_000);

  it("the request expired after it was approved: it is dropped and asked again, as before", async () => {
    const { u, a } = await diskonMenunggu();
    putuskan(minta(a)[0]!);
    minta(a)[0]!.kedaluwarsa = FEB.getTime() - 1;
    await proses(u);
    await tolakan("PERSETUJUAN_KEDALUWARSA");
    await screen.findByText("Persetujuan diskon tidak berlaku lagi. Minta persetujuan lagi, lalu tekan Proses.");
    expect(screen.queryByText("Diskon disetujui")).toBeNull();
    expect(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" })).toBeTruthy();
  }, 30_000);

  it("nobody decides within its 30 minutes: it can never be decided then, so it is expired, dropped and asked again", async () => {
    const { u, a } = await diskonMenunggu();
    minta(a)[0]!.kedaluwarsa = FEB.getTime() - 1;
    await proses(u);
    await tolakan("PERSETUJUAN_KEDALUWARSA");   // (0440 _pakai_persetujuan: undecided and past its time is "expired", not "not decided yet")
    await screen.findByText("Persetujuan diskon tidak berlaku lagi. Minta persetujuan lagi, lalu tekan Proses.");
    expect(screen.queryByText(TUNGGU)).toBeNull();
    expect(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" })).toBeTruthy();
  }, 30_000);

  it("the approver cannot be reached: typing the discount again brings its button back, so a new request can be made at once", async () => {
    const { u } = await diskonMenunggu();
    await proses(u);
    await tolakan("PERSETUJUAN_BELUM_DIPUTUSKAN");
    expect(screen.queryByRole("button", { name: "Diskon: perlu persetujuan" })).toBeNull();
    const d = screen.getByLabelText("Diskon nota");
    await u.clear(d); await u.type(d, "40000");
    expect(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" })).toBeTruthy();
  }, 30_000);
});

describe("a Koreksi whose approval is not decided yet", () => {
  /** Riwayat -> Koreksi of a CAT-0005 nota of 95.000 in the second store, the quantity raised to 2, up to Proses koreksi. */
  async function koreksi(diskon?: string) {
    let nomor = "";
    const x = await siap("/riwayat", async (a) => {
      const j = await a.aksiSekali("simpan_nota", TOKO2, kunciBaru(), muatanTunai(await satuanDari(a, TOKO2, "CAT-0005"), "1", 95_000));
      expect(j.ok, j.kode).toBe(true);
      nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
    });
    const { u } = x;
    await u.selectOptions(await screen.findByLabelText("Toko"), TOKO2);
    await u.click(await within(await screen.findByRole("table", { name: "Daftar nota" })).findByText(nomor));
    await u.click(await within(await screen.findByRole("dialog", { name: "Detail nota" })).findByRole("button", { name: "Koreksi nota" }));
    const q = await screen.findByLabelText("Qty baris 1");
    await u.clear(q); await u.type(q, "2{Enter}");
    await u.type(screen.getByLabelText("Alasan koreksi"), "salah qty");
    if (diskon) {
      await u.type(screen.getByLabelText("Diskon nota"), diskon);
      await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
      await terlaluCepat(u);
    }
    await proses(u);
    return { ...x, nomor };
  }
  const idKirim = (a: AdapterPalsu) => log(a, "koreksi_nota").map((x) => x.muatan.persetujuan_id);

  it("pressed too early: refused, and once it is approved the same request saves the Koreksi without a new dialog", async () => {
    const { u, a, nomor } = await koreksi();
    await terlaluCepat(u);
    await tolakan("PERSETUJUAN_BELUM_DIPUTUSKAN");
    await screen.findByText(TUNGGU_KOREKSI);
    putuskan(minta(a)[0]!);
    await proses(u);
    expect((await screen.findByTestId("nomor-nota")).textContent).toContain(`${nomor}-K`);
    expect(idKirim(a)).toEqual([minta(a)[0]!.id, minta(a)[0]!.id]);
    expect(minta(a)).toHaveLength(1);
  }, 30_000);

  it("the discount's own approval is the one not decided: both requests stay and are used", async () => {
    const { u, a, nomor } = await koreksi("40000");
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await within(d).findByText(/Permintaan terkirim/);
    const jenis = (j: string) => minta(a).find((x) => x.jenisAksi === j)!;   // (read anew: the fake backend puts its rows back after a refusal)
    putuskan(jenis("koreksi"));
    await u.click(within(d).getByRole("button", { name: "Sudah disetujui dari ponsel" }));
    await tolakan("PERSETUJUAN_BELUM_DIPUTUSKAN");
    await screen.findByText(TUNGGU_KOREKSI);
    expect(screen.getByText("Diskon disetujui")).toBeTruthy();
    putuskan(jenis("diskon"));
    await proses(u);
    expect((await screen.findByTestId("nomor-nota")).textContent).toContain(`${nomor}-K`);
    expect(idKirim(a)).toEqual([jenis("koreksi").id, jenis("koreksi").id]);
    expect(minta(a)).toHaveLength(2);
  }, 30_000);

  it("expired after it was approved: dropped, the next Proses koreksi asks for a new one, as before", async () => {
    const { u, a } = await koreksi();
    const d = await screen.findByRole("dialog", { name: "Persetujuan" });
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await within(d).findByText(/Permintaan terkirim/);
    putuskan(minta(a)[0]!);
    minta(a)[0]!.kedaluwarsa = FEB.getTime() - 1;
    await u.click(within(d).getByRole("button", { name: "Sudah disetujui dari ponsel" }));
    await tolakan("PERSETUJUAN_KEDALUWARSA");
    expect(screen.queryByText(TUNGGU_KOREKSI)).toBeNull();
    await proses(u);
    expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
    expect(idKirim(a)).toHaveLength(1);
  }, 30_000);
});
