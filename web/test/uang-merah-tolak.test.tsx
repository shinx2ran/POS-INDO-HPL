// [rev 3.56] An amount typed or pasted with commas on the screens that move money: strict thousands are read as thousands, and a money box
// whose text is not an amount (red) stops every save of its page on the device: nothing reaches the adapter. The exceptions are here too:
// the resend of a request whose outcome is unknown, and a red box of a page that is not on show. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ReactNode, useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { useNiat } from "../src/komponen/niat.ts";
import { InputUang } from "../src/komponen/umum.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, muatanTunai, palsuMasuk, satuanDari } from "./bantu.ts";

type M = Record<string, unknown>;
type U = ReturnType<typeof userEvent.setup>;
afterEach(() => { vi.restoreAllMocks(); });

async function siap(email = "kasir@contoh.test"): Promise<AdapterPalsu> {
  const a = await palsuMasuk(email);
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 2_000_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
const bungkus = (a: AdapterPalsu, isi: ReactNode, ke = "/") => (
  <MemoryRouter initialEntries={[ke]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji">{isi}</PenyediaApp></MemoryRouter>
);
const pasang = (a: AdapterPalsu, ke: string) => render(bungkus(a, <App />, ke));
const kiriman = (a: AdapterPalsu, aksi: string) => a.log.filter((l) => l.aksi === aksi).map((l) => l.muatan as M);
const tunggu = () => new Promise((r) => setTimeout(r, 100));
async function tempel(u: U, label: string, teks: string) {
  await u.clear(screen.getByLabelText(label));
  await u.click(screen.getByLabelText(label));
  await u.paste(teks);
}
/** A tempo nota of an invented customer, opened on Bayar tempo. */
async function bukaTagihan(u: U, a: AdapterPalsu) {
  const p = (await a.daftarPelanggan(CV, "Andi", 10, 0))[0]!;
  const s = await satuanDari(a, CV, "LEM-0001");
  const kunci = kunciBaru();
  const muat = (total: number) => muatanTunai(s, "1", total, { pelanggan_id: p.pelangganId, pembayaran: [{ metode: "tempo", jumlah: total, uang_diterima: null, referensi: null }] });
  const j1 = await a.aksiSekali("simpan_nota", CV, kunci, muat(1));
  const j = await a.aksiSekali("simpan_nota", CV, kunci, muat((j1.rincian as { total: number }).total));
  const nomor = (j.data as { nota: { nomor: string } }).nota.nomor;
  pasang(a, "/tempo");
  await u.click(await screen.findByRole("button", { name: new RegExp(p.nama) }));
  await u.click(await within(await screen.findByRole("list", { name: "Tagihan" })).findByRole("button", { name: new RegExp(nomor) }));
}

describe("an amount typed with commas", () => {
  it("Kas keluar 50,000 is recorded as Rp 50.000", async () => {
    const u = userEvent.setup(); const a = await siap(); pasang(a, "/kas");
    await u.click(await screen.findByRole("button", { name: "Kas keluar" }));
    await u.type(screen.getByLabelText("Jumlah"), "50,000");
    await u.type(screen.getByLabelText("Catatan kas"), "beli bensin");
    expect((screen.getByLabelText("Jumlah") as HTMLInputElement).value).toBe("50.000");   // the dots come when the box is left
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(kiriman(a, "catat_kas_keluar")).toHaveLength(1));
    expect(kiriman(a, "catat_kas_keluar")[0]!.jumlah).toBe(50_000);
  });

  it("Tutup laci with 2,000,000 counted closes with Rp 2.000.000", async () => {
    const u = userEvent.setup(); const a = await siap(); pasang(a, "/kas");
    await u.click(await screen.findByRole("button", { name: "Tutup laci" }));
    await u.type(screen.getByLabelText("Uang dihitung di laci"), "2,000,000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(kiriman(a, "tutup_sesi_kas")).toHaveLength(1));
    expect(kiriman(a, "tutup_sesi_kas")[0]!.uang_dihitung).toBe(2_000_000);
  });

  it("Bayar tempo 10,000 pays Rp 10.000", async () => {
    const u = userEvent.setup(); const a = await siap(); await bukaTagihan(u, a);
    await u.clear(screen.getByLabelText("Jumlah dibayar"));
    await u.type(screen.getByLabelText("Jumlah dibayar"), "10,000");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(kiriman(a, "terima_pembayaran_tempo")).toHaveLength(1));
    expect(kiriman(a, "terima_pembayaran_tempo")[0]!.jumlah).toBe(10_000);
  });
});

describe("a money box whose text is not an amount stops the save", () => {
  it("Kas harian: Setoran modal with 50.000,50 pasted over 700 is refused on the device; corrected, it is saved once", async () => {
    const u = userEvent.setup(); const a = await siap("pemilik@contoh.test"); pasang(a, "/kas");
    await u.click(within(await screen.findByRole("region", { name: "Uang pemilik" })).getByRole("button", { name: "Setoran modal" }));
    await u.type(screen.getByLabelText("Jumlah"), "700");
    await u.type(screen.getByLabelText("Catatan uang pemilik"), "Tambah modal");
    const kotak = screen.getByLabelText("Jumlah") as HTMLInputElement;
    kotak.focus();
    kotak.select();
    await u.paste("50.000,50");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    expect(await screen.findByText("MUATAN_TIDAK_VALID")).toBeTruthy();
    await tunggu();
    expect(kiriman(a, "catat_uang_pemilik")).toEqual([]);
    expect(kotak.value).toBe("50.000,50");
    expect(kotak.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(kotak);
    await tempel(u, "Jumlah", "50000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(kiriman(a, "catat_uang_pemilik")).toHaveLength(1));
    expect(kiriman(a, "catat_uang_pemilik")[0]!.jumlah).toBe(50_000);
  });

  it("Bayar tempo: a red Uang diterima stops the payment although Jumlah dibayar is right", async () => {
    const u = userEvent.setup(); const a = await siap(); await bukaTagihan(u, a);
    await tempel(u, "Uang diterima", "100.000,50");
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    expect(await screen.findByText("MUATAN_TIDAK_VALID")).toBeTruthy();
    await tunggu();
    expect(kiriman(a, "terima_pembayaran_tempo")).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Uang diterima")));
    await u.clear(screen.getByLabelText("Uang diterima"));
    await u.click(screen.getByRole("button", { name: "Bayar" }));
    await waitFor(() => expect(kiriman(a, "terima_pembayaran_tempo")).toHaveLength(1));
  });

  it("a red box left in the till does not stop a save on another page (the till is hidden there, but still mounted)", async () => {
    const u = userEvent.setup(); const a = await siap(); pasang(a, "/kasir");
    await screen.findByLabelText("Diskon nota");
    await tempel(u, "Diskon nota", "5.000,50");
    await u.click(screen.getByRole("link", { name: "Kas harian" }));
    await u.click(await screen.findByRole("button", { name: "Kas keluar" }));
    await u.type(screen.getByLabelText("Jumlah"), "50000");
    await u.type(screen.getByLabelText("Catatan kas"), "beli bensin");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await waitFor(() => expect(kiriman(a, "catat_kas_keluar")).toHaveLength(1));
  });
});

describe("the resend of a request whose outcome is unknown", () => {
  const MUATAN = { versi: 1, jenis: "biaya", jumlah: 5_000, catatan: "beli bensin", persetujuan_id: null };
  let niat: ReturnType<typeof useNiat>;
  function Layar() {
    const [n, setN] = useState(0);
    niat = useNiat(CV, { simpan: "uji-merah" });
    return <InputUang id="uji" label="Jumlah uji" nilai={n} ubah={setN} />;
  }

  it("goes out as it was sent, whatever another box says: a refusal here would unfreeze it and let it be paid twice under a new key", async () => {
    const u = userEvent.setup(); const a = await siap();
    render(bungkus(a, <Layar />));
    const putus = vi.spyOn(a, "aksiSekali").mockImplementation(async () => { throw new GalatTransport("Failed to fetch"); });
    await act(async () => { expect((await niat.tulis("keluar", "catat_kas_keluar", MUATAN)).jenis).toBe("periksa"); });
    putus.mockRestore();
    await tempel(u, "Jumlah uji", "1,5");
    const kunci = niat.tertahan("keluar")!.kunci;
    await act(async () => { expect((await niat.ulang("keluar", "catat_kas_keluar")).jenis).toBe("ok"); });
    expect(a.log.filter((x) => x.aksi === "catat_kas_keluar").map((x) => x.kunci)).toEqual([kunci]);
    // a new request is still stopped
    await act(async () => { expect(await niat.tulis("lain", "catat_kas_keluar", MUATAN)).toMatchObject({ jenis: "tolak", jawaban: { kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "uang", lokal: true } } }); });
    expect(kiriman(a, "catat_kas_keluar")).toHaveLength(1);
  });

  it("the same after the page was loaded again: the kept copy of the tab is known from the start", async () => {
    const u = userEvent.setup(); const a = await siap();
    const kunci = kunciBaru();
    sessionStorage.setItem(`niat:${a.penggunaKini()}:${CV}:uji-merah:keluar`, JSON.stringify({ toko: CV, kunci, muatan: MUATAN }));
    vi.resetModules();
    const baru = await import("../src/komponen/kirim.ts");
    const umumBaru = await import("../src/komponen/umum.tsx");
    const konteksBaru = await import("../src/konteks.tsx");
    let kirim!: ReturnType<typeof baru.useKirim>;
    function Halaman() {
      const [n, setN] = useState(0);
      kirim = baru.useKirim();
      return <umumBaru.InputUang id="uji" label="Jumlah uji" nilai={n} ubah={setN} />;
    }
    render(<MemoryRouter><konteksBaru.PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><Halaman /></konteksBaru.PenyediaApp></MemoryRouter>);
    await tempel(u, "Jumlah uji", "1,5");
    await act(async () => { expect(await kirim("catat_kas_keluar", CV, kunciBaru(), MUATAN)).toMatchObject({ jenis: "jawaban", jawaban: { ok: false, kode: "MUATAN_TIDAK_VALID" } }); });
    await act(async () => { expect(await kirim("catat_kas_keluar", CV, kunci, MUATAN)).toMatchObject({ jenis: "jawaban", jawaban: { ok: true } }); });
    expect(kiriman(a, "catat_kas_keluar")).toHaveLength(1);
  });
});

