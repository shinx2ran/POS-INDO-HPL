// [rev 3.56] Kas harian when the drawer changes around an entry: an entry in doubt that was typed for an earlier drawer says so before it can be
// sent into the drawer of now, "Buang catatan ini" drops it once Periksa found nothing recorded, and what is typed right after the cashier's own
// opening stays when the drawer has been read again. Every name and number is invented.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

type M = Record<string, unknown>;
type U = ReturnType<typeof userEvent.setup>;
beforeEach(() => {
  localStorage.setItem("pos:perangkat", "PC kasir");
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG });
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); pengaturanKirim.opsi = {}; localStorage.clear(); sessionStorage.clear(); });

const LAIN = "Catatan ini diketik untuk laci sebelumnya. Bila belum tercatat, Kirim ulang akan mencatatnya di laci yang sekarang.";
const TANPA = "Catatan ini diketik untuk laci sebelumnya, dan sekarang tidak ada laci yang terbuka.";
const BELUM = "Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).";
const BUANG = "Buang catatan ini";
const MODAL = "Modal awal (uang di laci)";

const aksi = (a: AdapterPalsu, nama: string, m: M) => a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...m });
/** The screen on a drawer opened with 1.000.000; `kemarin`: that drawer is yesterday's. */
async function siap(email = "kasir@contoh.test", kemarin = false) {
  const a = new AdapterPalsu({ sekarang: () => new Date() });
  await a.masuk(email, "sandi123");
  expect(await aksi(a, "buka_sesi_kas", { modal_awal: 1_000_000 })).toMatchObject({ ok: true });
  if (kemarin) vi.setSystemTime(new Date(SEKARANG.getTime() + 86_400_000));
  render(<MemoryRouter initialEntries={["/kas"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  await screen.findByTestId("uang-seharusnya");
  return { a, u: userEvent.setup() };
}
const log = (a: AdapterPalsu, nama: string) => a.log.filter((l) => l.aksi === nama).map((l) => l.muatan as M);
const laci = async (a: AdapterPalsu) => (await a.sesiKasAktif(CV)).sesi!;
const tombol = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;
const kotak = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const seharusnya = (teks: string) => waitFor(() => expect(screen.getByTestId("uang-seharusnya").textContent!.replace(/\u00a0/g, " ")).toBe(teks));
/** Every send of this action from the screen is lost before it arrives, until the returned function is called. */
function putuskan(a: AdapterPalsu, nama: string) {
  const asli = a.aksiSekali.bind(a);
  let putus = true;
  const kirim = vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak === nama && putus) throw new GalatTransport("Failed to fetch");
    return asli(ak, toko, kunci, muatan);
  });
  return { kirim, sambung: () => { putus = false; } };
}
const beku = () => screen.findByText(/Pengiriman belum pasti/);
const tutupDiKasirLain = async (a: AdapterPalsu, uang: number) =>
  expect(await aksi(a, "tutup_sesi_kas", { sesi_kas_id: (await laci(a)).sesiKasId, uang_dihitung: uang })).toMatchObject({ ok: true });
/** The other till closes the drawer (550.000 counted) and opens the next one with 550.000; this till reads the drawer again. */
async function laciBerganti(a: AdapterPalsu, u: U) {
  await tutupDiKasirLain(a, 550_000);
  expect(await aksi(a, "buka_sesi_kas", { modal_awal: 550_000 })).toMatchObject({ ok: true });
  await u.click(tombol("Muat ulang"));
  await seharusnya("Rp 550.000");
}
async function setorRagu(a: AdapterPalsu, u: U) {
  const x = putuskan(a, "setor_bank");
  await u.click(tombol("Setor bank"));
  await u.type(kotak("Jumlah"), "450000");
  await u.click(tombol("Simpan"));
  await beku();
  return x;
}
const pindahLayar = async (u: U) => {
  await u.click(screen.getByRole("link", { name: "Bayar tempo" }));
  await u.click(screen.getByRole("link", { name: "Kas harian" }));
};

describe("an entry in doubt that was typed for an earlier drawer", () => {
  it("Setor bank 450.000 typed for drawer 1: the banner says so; Periksa then Buang catatan ini leaves drawer 2 at 550.000 and the form usable", async () => {
    const { a, u } = await siap();
    const { sambung } = await setorRagu(a, u);
    expect(screen.queryByText(LAIN)).toBeNull();   // still its own drawer
    await laciBerganti(a, u);
    sambung();
    expect(screen.queryByText(LAIN)).not.toBeNull();
    expect(tombol("Kirim ulang").disabled).toBe(false);
    expect(screen.queryByRole("button", { name: BUANG })).toBeNull();
    await u.click(tombol("Periksa"));
    await screen.findByText(BELUM);
    await u.click(tombol(BUANG));
    expect(screen.queryByText(/Pengiriman belum pasti/)).toBeNull();
    expect(screen.queryByText(LAIN)).toBeNull();
    expect(log(a, "setor_bank")).toEqual([]);
    expect(await laci(a)).toMatchObject({ setorBank: 0, uangSeharusnya: 550_000 });
    expect(Object.keys(sessionStorage).filter((k) => k.startsWith("niat:"))).toEqual([]);
    // a new entry starts empty and is sent as typed
    await u.click(tombol("Setor bank"));
    expect([kotak("Jumlah").value, kotak("Jumlah").disabled]).toEqual(["", false]);
    await u.type(kotak("Jumlah"), "100000");
    await u.click(tombol("Simpan"));
    await screen.findByText("Setor bank dicatat");
    expect(log(a, "setor_bank").map((m) => m.jumlah)).toEqual([100_000]);
    expect((await laci(a)).uangSeharusnya).toBe(450_000);
  }, 30_000);

  it("Kirim ulang after the sentence books it in the drawer of now, once", async () => {
    const { a, u } = await siap();
    const { sambung } = await setorRagu(a, u);
    await laciBerganti(a, u);
    sambung();
    expect(screen.queryByText(LAIN)).not.toBeNull();
    await u.click(tombol("Kirim ulang"));
    await screen.findByText("Setor bank dicatat");
    expect(log(a, "setor_bank")).toHaveLength(1);
    expect(await laci(a)).toMatchObject({ setorBank: -450_000, uangSeharusnya: 100_000 });
  }, 30_000);

  it.each([["Kas masuk", "catat_kas_masuk"], ["Kas keluar", "catat_kas_keluar"], ["Pindah ke kas kantor", "pindah_uang"]])("%s says so too, also after the screen was left", async (nama, kode) => {
    const { a, u } = await siap();
    putuskan(a, kode);
    await u.click(tombol(nama));
    await u.type(kotak("Jumlah"), "20000");
    await u.type(kotak("Catatan kas"), "Uji coba");
    await u.click(tombol("Simpan"));
    await beku();
    expect(screen.queryByText(LAIN)).toBeNull();
    await laciBerganti(a, u);
    expect(screen.queryByText(LAIN)).not.toBeNull();
    await pindahLayar(u);
    expect(await screen.findByText(LAIN)).toBeTruthy();
  }, 30_000);

  it("no drawer is open now: the other sentence, Kirim ulang is off and sends nothing; Buang catatan ini leaves the opening usable", async () => {
    const { a, u } = await siap();
    const { kirim, sambung } = await setorRagu(a, u);
    await tutupDiKasirLain(a, 550_000);
    await u.click(tombol("Muat ulang"));
    await screen.findByLabelText(MODAL);
    sambung();
    expect(screen.queryByText(TANPA)).not.toBeNull();
    expect(screen.queryByText(LAIN)).toBeNull();
    expect(tombol("Kirim ulang").disabled).toBe(true);
    kirim.mockClear();
    await u.click(tombol("Kirim ulang"));
    expect(kirim).not.toHaveBeenCalled();
    await u.click(tombol("Periksa"));
    await screen.findByText(BELUM);
    await u.click(tombol(BUANG));
    expect([kotak(MODAL).value, kotak(MODAL).disabled]).toEqual(["", false]);
    await u.type(kotak(MODAL), "550000");
    await u.click(tombol("Buka laci"));
    await seharusnya("Rp 550.000");
    expect(log(a, "setor_bank")).toEqual([]);
  }, 30_000);

  it("money that is not the drawer's, and a count (it names its drawer), say nothing of it and may be sent again", async () => {
    const { a, u } = await siap("pemilik@contoh.test");
    const { sambung } = putuskan(a, "catat_kas_masuk");
    await u.click(tombol("Kas masuk"));
    await u.selectOptions(kotak("Tempat kas masuk"), "rekening");
    await u.type(kotak("Jumlah"), "20000");
    await u.type(kotak("Catatan kas"), "Uji coba");
    await u.click(tombol("Simpan"));
    await beku();
    await tutupDiKasirLain(a, 550_000);
    await u.click(tombol("Muat ulang"));
    await screen.findByLabelText(MODAL);
    expect(screen.queryByText(/laci sebelumnya/)).toBeNull();
    sambung();
    await u.click(tombol("Kirim ulang"));
    await screen.findByText("Kas masuk dicatat");
    cleanup();
    vi.restoreAllMocks();

    const x = await siap();
    putuskan(x.a, "tutup_sesi_kas");
    await x.u.click(tombol("Tutup laci"));
    await x.u.type(kotak("Uang dihitung di laci"), "990000");
    await x.u.click(tombol("Simpan"));
    await beku();
    x.a.sesiKasAktif = async () => ({ sesi: null, mutasi: [] });
    await x.u.click(tombol("Muat ulang"));
    await screen.findByLabelText(MODAL);
    expect(screen.queryByText(/laci sebelumnya/)).toBeNull();
    expect(tombol("Kirim ulang").disabled).toBe(false);
  }, 30_000);

  it("the owner's money for the drawer (Modal pemilik, Laci) says so as well", async () => {
    const { a, u } = await siap("pemilik@contoh.test");
    putuskan(a, "catat_uang_pemilik");
    await u.click(within(screen.getByLabelText("Uang pemilik")).getAllByRole("button")[0]!);
    await u.type(kotak("Jumlah"), "20000");
    await u.type(kotak("Catatan uang pemilik"), "Uji coba");
    await u.click(tombol("Simpan"));
    await beku();
    expect(screen.queryByText(LAIN)).toBeNull();
    await laciBerganti(a, u);
    expect(screen.queryByText(LAIN)).not.toBeNull();
  }, 30_000);

  it("the screen opened again: Kirim ulang waits until the drawer has been read, so the sentence is there before it can be pressed", async () => {
    const { a, u } = await siap();
    await setorRagu(a, u);
    await tutupDiKasirLain(a, 550_000);
    expect(await aksi(a, "buka_sesi_kas", { modal_awal: 550_000 })).toMatchObject({ ok: true });
    await u.click(screen.getByRole("link", { name: "Bayar tempo" }));
    const asli = a.sesiKasAktif.bind(a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    a.sesiKasAktif = async (t) => { const h = await asli(t); await tahan; return h; };
    await u.click(screen.getByRole("link", { name: "Kas harian" }));
    await beku();
    expect(tombol("Kirim ulang").disabled).toBe(true);
    await act(async () => { lepas(); await tahan; });
    expect(await screen.findByText(LAIN)).toBeTruthy();
    expect(tombol("Kirim ulang").disabled).toBe(false);
  }, 30_000);

  it("a transfer above the free limit, sent again into the drawer of now, still asks the owner's approval", async () => {
    const { a, u } = await siap();
    const { sambung } = putuskan(a, "pindah_uang");
    await u.click(tombol("Pindah ke kas kantor"));
    await u.type(kotak("Jumlah"), "300000");
    await u.click(tombol("Simpan"));
    await beku();
    await laciBerganti(a, u);
    sambung();
    await u.click(tombol("Kirim ulang"));
    expect(await screen.findByRole("dialog", { name: "Persetujuan" })).toBeTruthy();
    expect((await laci(a)).uangSeharusnya).toBe(550_000);
  }, 30_000);
});

describe("Buang catatan ini", () => {
  it("is offered only after Periksa found nothing, and goes again with a new Kirim ulang that gets no answer", async () => {
    const { a, u } = await siap();
    const { sambung } = await setorRagu(a, u);
    expect(screen.queryByRole("button", { name: BUANG })).toBeNull();
    await u.click(tombol("Periksa"));
    await screen.findByText(BELUM);
    expect(screen.queryByRole("button", { name: BUANG })).not.toBeNull();
    await u.click(tombol("Kirim ulang"));
    await beku();
    expect(screen.queryByRole("button", { name: BUANG })).toBeNull();
    // the same drawer: the form is unlocked, without the amount, and nothing was sent
    await u.click(tombol("Periksa"));
    await screen.findByText(BELUM);
    sambung();
    await u.click(tombol(BUANG));
    expect([kotak("Jumlah").value, kotak("Jumlah").disabled]).toEqual(["", false]);
    expect(screen.queryByText(BELUM)).toBeNull();
    expect(log(a, "setor_bank")).toEqual([]);
  }, 30_000);

  it("is not offered when Periksa finds the entry recorded, or gets no connection", async () => {
    const { a, u } = await siap();
    const asli = a.aksiSekali.bind(a);
    vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { const j = await asli(...x); if (x[0] === "setor_bank") throw new GalatTransport("Failed to fetch"); return j; });
    await u.click(tombol("Setor bank"));
    await u.type(kotak("Jumlah"), "450000");
    await u.click(tombol("Simpan"));
    await beku();
    const baca = vi.spyOn(a, "jawabanAksi").mockRejectedValueOnce(new GalatTransport("Failed to fetch"));
    await u.click(tombol("Periksa"));
    await screen.findByText("Tidak ada koneksi", { selector: "[role=status]" });
    expect(baca).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: BUANG })).toBeNull();
    await u.click(tombol("Periksa"));
    await screen.findByText("Setor bank dicatat");
    expect(screen.queryByRole("button", { name: BUANG })).toBeNull();
    expect((await laci(a)).uangSeharusnya).toBe(550_000);
  }, 30_000);
});

describe("right after the cashier's own opening, while the drawer is still being read again", () => {
  /** Yesterday's drawer is open; today's is opened with 300.000 and the read after it is held until the returned function is called. */
  async function bukaHariIni(x: { a: AdapterPalsu; u: U }) {
    await x.u.click(tombol("Buka laci hari ini"));
    await x.u.type(kotak(MODAL), "300000");
    const asli = x.a.sesiKasAktif.bind(x.a);
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => { lepas = r; });
    x.a.sesiKasAktif = async (t) => { const h = await asli(t); await tahan; return h; };
    await x.u.click(tombol("Buka laci"));
    return { asli, lanjut: () => act(async () => { lepas(); await tahan; await new Promise((r) => setTimeout(r, 0)); }) };
  }

  it("Kas masuk 75.000 typed meanwhile stays, and is booked once in the new drawer", async () => {
    const x = await siap("kasir@contoh.test", true);
    const { lanjut } = await bukaHariIni(x);
    await screen.findByText(/^Laci dibuka/);
    await x.u.click(tombol("Kas masuk"));
    await x.u.type(kotak("Jumlah"), "75000");
    await lanjut();
    expect(screen.queryByLabelText("Jumlah")).not.toBeNull();
    expect(kotak("Jumlah").value).toBe("75.000");
    await x.u.type(kotak("Catatan kas"), "Uang receh");
    await x.u.click(tombol("Simpan"));
    await screen.findByText("Kas masuk dicatat");
    expect(log(x.a, "catat_kas_masuk")).toHaveLength(1);
    expect(await laci(x.a)).toMatchObject({ modalAwal: 300_000, uangSeharusnya: 375_000 });
  }, 30_000);

  it("the new drawer is on screen at once with its float: a count is for it, not for yesterday's", async () => {
    const x = await siap("kasir@contoh.test", true);
    const { asli } = await bukaHariIni(x);
    await screen.findByText(/^Laci dibuka/);
    expect(screen.queryByText(/belum ditutup/)).toBeNull();
    await seharusnya("Rp 300.000");
    await x.u.click(tombol("Tutup laci"));
    await x.u.type(kotak("Uang dihitung di laci"), "290000");
    expect(screen.getByText(/Selisih/).textContent!.replace(/\u00a0/g, " ")).toBe("Selisih: -Rp 10.000");
    const id = (await asli(CV)).sesi!.sesiKasId;
    await x.u.click(tombol("Simpan"));
    await screen.findByTestId("kertas-ringkasan");
    expect(log(x.a, "tutup_sesi_kas")).toMatchObject([{ sesi_kas_id: id, uang_dihitung: 290_000 }]);
  }, 30_000);

  it("an opening found only later by Periksa: no drawer form is offered on the old card until the drawer has been read", async () => {
    const x = await siap("kasir@contoh.test", true);
    const asliAksi = x.a.aksiSekali.bind(x.a);
    vi.spyOn(x.a, "aksiSekali").mockImplementation(async (...p) => { const j = await asliAksi(...p); if (p[0] === "buka_sesi_kas") throw new GalatTransport("Failed to fetch"); return j; });
    const { lanjut } = await bukaHariIni(x);
    await beku();
    await x.u.click(tombol("Periksa"));
    await screen.findByText(/^Laci dibuka/);
    expect(screen.queryByRole("button", { name: "Kas masuk" })).toBeNull();
    await lanjut();
    await seharusnya("Rp 300.000");
    expect(tombol("Kas masuk").disabled).toBe(false);
  }, 30_000);
});
