// [rev 3.56] The approval dialog (DialogPersetujuan): nothing behind it can be reached or changed while it is open, a decision that arrives
// after it was closed does nothing, and the screen lock over it keeps the focus. jsdom does not enforce `inert`, so the attribute is read, and
// where a browser's rule matters (an inert box takes no focus) it is imitated. Every name and number is invented.
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter, type NavigateFunction, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { KUNCI_LAYAR } from "../src/data/kunciLayar.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { DialogPersetujuan } from "../src/komponen/Persetujuan.tsx";
import { InputUang } from "../src/komponen/umum.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

type M = Record<string, unknown>;
type U = ReturnType<typeof userEvent.setup>;
beforeEach(() => { localStorage.setItem("pos:perangkat", "PC kasir"); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); sessionStorage.clear(); });

let pergi: NavigateFunction;
function Pemandu() { pergi = useNavigate(); return null; }

async function siap(jalur: string) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  expect(await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 1_000_000 })).toMatchObject({ ok: true });
  render(
    <MemoryRouter initialEntries={[jalur]}>
      <Pemandu />
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
  return a;
}
const log = (a: AdapterPalsu, nama: string) => a.log.filter((l) => l.aksi === nama).map((l) => l.muatan as M);
const kotak = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const dialog = () => screen.findByRole("dialog", { name: "Persetujuan" });
const takAdaDialog = () => waitFor(() => expect(screen.queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
const dalam = (d: HTMLElement) => d.contains(document.activeElement);
const semuaInert = () => [...document.querySelectorAll("[inert]")];

/** Kas keluar of 250.000 (above the cashier's free limit): the refusal opens the approval dialog. */
async function kasKeluar(u: U) {
  await screen.findByTestId("uang-seharusnya");
  await u.click(screen.getByRole("button", { name: "Kas keluar" }));
  await u.type(kotak("Jumlah"), "250000");
  await u.type(kotak("Catatan kas"), "Beli lem");
  await u.click(screen.getByRole("button", { name: "Simpan" }));
  return dialog();
}
/** A discount of 50.000 in Kasir that needs an approval: its dialog. */
async function diskonKasir(u: U, dialognya: () => Promise<HTMLElement> = dialog) {
  const cari = await screen.findByRole("textbox", { name: "Cari barang" });
  await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
  await u.type(cari, "hpl putih");
  await screen.findByRole("option", { name: /HPL Putih Doff/ });
  await u.keyboard("{Enter}");
  await screen.findAllByTestId("baris-keranjang");
  await u.type(kotak("Diskon nota"), "50000");
  await u.click(await screen.findByRole("button", { name: "Diskon: perlu persetujuan" }));
  return dialognya();
}
/** The request sent, the senior's name chosen and the PIN typed: only Setujui is still to be pressed. */
async function sampaiPin(u: U, d: HTMLElement, [uid, pin]: [string, string] = ["uid-senior-1", "111111"]) {
  await u.type(within(d).getByLabelText("Alasan"), "stok habis");
  await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
  const pilih = await within(d).findByRole("combobox", { name: "Penyetuju" });
  await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
  await u.selectOptions(pilih, uid);
  await u.type(within(d).getByLabelText("PIN penyetuju"), pin);
}
const PEMILIK: [string, string] = ["uid-pemilik-1", "222222"];
/** Holds the answer of the PIN decision (the decision itself is made) until the returned function is called. */
function tahanPutusan(a: AdapterPalsu) {
  const asli = a.putuskanPersetujuan.bind(a);
  let buka!: () => void;
  const pintu = new Promise<void>((r) => { buka = r; });
  const mata = vi.spyOn(a, "putuskanPersetujuan").mockImplementation(async (x) => { const j = await asli(x); await pintu; return j; });
  return async () => {
    await act(async () => { buka(); await mata.mock.results[0]!.value; });
    expect(await mata.mock.results[0]!.value).toMatchObject({ ok: true, data: { cocok: true } });
  };
}

const KUNCI = kunciBaru();
/** A screen that keeps what it sends from the moment the dialog opened, as the purchase forms do. */
function Layar({ terkirim }: { terkirim: number[] }) {
  const [jumlah, setJumlah] = useState(1_000_000);
  const [minta, setMinta] = useState<{ jumlah: number } | null>(null);
  return (
    <div>
      <InputUang id="dibayar" label="Jumlah dibayar" nilai={jumlah} ubah={setJumlah} />
      <button type="button" onClick={() => setMinta({ jumlah })}>Simpan</button>
      {minta ? <DialogPersetujuan toko={CV} jenisAksi="diskon" rincian={{ total_tampil: minta.jumlah, jumlah: minta.jumlah, subtotal: minta.jumlah, kunci_perangkat: KUNCI, pelanggan_id: null }}
        onTutup={() => setMinta(null)} onDisetujui={() => { terkirim.push(minta.jumlah); setMinta(null); }} /> : null}
    </div>
  );
}
async function pasangLayar() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  const terkirim: number[] = [];
  const { unmount } = render(<MemoryRouter><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><Layar terkirim={terkirim} /></PenyediaApp></MemoryRouter>);
  await screen.findByLabelText("Jumlah dibayar");
  return { a, terkirim, unmount };
}

describe("nothing behind the open dialog can be changed", () => {
  it("an unreadable amount behind it: the request is refused and the focus stays in the dialog, so what is typed does not reach the box", async () => {
    const u = userEvent.setup();
    const { terkirim } = await pasangLayar();
    await u.clear(kotak("Jumlah dibayar"));
    await u.type(kotak("Jumlah dibayar"), "1000000");
    await u.tripleClick(kotak("Jumlah dibayar"));
    await u.paste("500rb");
    expect(kotak("Jumlah dibayar").value).toBe("500rb");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const d = await dialog();
    await u.type(within(d).getByLabelText("Alasan"), "nota lama");
    // the refusal of komponen/kirim.ts puts the focus in the red box a moment later: seen here, however long that takes
    const kebelakang = vi.fn();
    kotak("Jumlah dibayar").addEventListener("focus", kebelakang);
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await within(d).findByText(/MUATAN_TIDAK_VALID/);
    await waitFor(() => expect(kebelakang).toHaveBeenCalled());
    expect(dalam(d)).toBe(true);
    await u.keyboard("500000");
    expect(kotak("Jumlah dibayar").value).toBe("500rb");
    // the way on: close, correct, ask again; what is approved is what the box says
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await takAdaDialog();
    await u.clear(kotak("Jumlah dibayar"));
    await u.type(kotak("Jumlah dibayar"), "500000");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const d2 = await dialog();
    await sampaiPin(u, d2, PEMILIK);
    await u.click(within(d2).getByRole("button", { name: "Setujui" }));
    await waitFor(() => expect(terkirim).toEqual([500_000]));
  });

  it("an amount corrected blindly behind the dialog is never followed by an approval of the old amount", async () => {
    const u = userEvent.setup();
    const { a, terkirim } = await pasangLayar();
    await u.tripleClick(kotak("Jumlah dibayar"));
    await u.paste("500rb");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const d = await dialog();
    await u.type(within(d).getByLabelText("Alasan"), "nota lama");
    const kebelakang = vi.fn();
    kotak("Jumlah dibayar").addEventListener("focus", kebelakang);
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await within(d).findByText(/MUATAN_TIDAK_VALID/);
    await waitFor(() => expect(kebelakang).toHaveBeenCalled());
    // the senior types the right amount where the focus is, and asks again
    await u.keyboard("{Control>}a{/Control}500000");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await waitFor(() => expect(within(d).queryByRole("combobox", { name: "Penyetuju" }) ?? within(d).queryByText(/MUATAN_TIDAK_VALID/)).not.toBeNull());
    const pilih = within(d).queryByRole("combobox", { name: "Penyetuju" });
    if (pilih) {
      await waitFor(() => expect(within(pilih).getAllByRole("option").length).toBeGreaterThan(1));
      await u.selectOptions(pilih, "uid-pemilik-1");
      await u.type(within(d).getByLabelText("PIN penyetuju"), "222222");
      await u.click(within(d).getByRole("button", { name: "Setujui" }));
      await takAdaDialog();
    }
    // (box, sent): before the fix the box said 500.000 and 1.000.000 was sent
    expect([kotak("Jumlah dibayar").value, terkirim]).toEqual(["500rb", []]);
    expect(log(a, "minta_persetujuan")).toEqual([]);
  });

  it("Kas keluar: Tab and Shift+Tab stay inside, and a focus or a press outside does not reach the form; the amount approved is the amount sent", async () => {
    const u = userEvent.setup();
    const a = await siap("/kas");
    const d = await kasKeluar(u);
    const alasan = within(d).getByLabelText("Alasan");
    expect(document.activeElement).toBe(alasan);
    await u.tab({ shift: true });
    expect(document.activeElement).toBe(within(d).getByRole("button", { name: "Batal" }));
    await u.tab();
    expect(document.activeElement).toBe(alasan);
    for (let i = 0; i < 8; i++) { await u.tab(); expect(dalam(d)).toBe(true); }
    // a focus that lands outside comes back to where it was
    act(() => alasan.focus());
    act(() => kotak("Jumlah").focus());
    expect(document.activeElement).toBe(alasan);
    // a press on the form, or on the dark area around the panel, leaves the focus alone
    await u.pointer({ keys: "[MouseLeft]", target: kotak("Jumlah") });
    expect(document.activeElement).toBe(alasan);
    await u.pointer({ keys: "[MouseLeft]", target: d });
    expect(document.activeElement).toBe(alasan);
    await u.keyboard("9");
    expect(kotak("Jumlah").value).toBe("250.000");
    await sampaiPin(u, d);
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_keluar").map((m) => m.jumlah)).toEqual([250_000, 250_000]);
  });

  it("the pressed button is gone (the request was sent): the focus is in the dialog, Escape still closes it", async () => {
    const u = userEvent.setup();
    await siap("/kas");
    const d = await kasKeluar(u);
    await u.type(within(d).getByLabelText("Alasan"), "stok habis");
    await u.click(within(d).getByRole("button", { name: "Minta persetujuan" }));
    await within(d).findByRole("combobox", { name: "Penyetuju" });
    expect(dalam(d)).toBe(true);
    // a browser drops the focus of a button that is switched off to the page: the keys still belong to the dialog
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.activeElement).toBe(document.body);
    await u.tab();
    expect(document.activeElement).toBe(within(d).getByRole("combobox", { name: "Penyetuju" }));
    act(() => (document.activeElement as HTMLElement).blur());
    await u.keyboard("{Escape}");
    await takAdaDialog();
  });

  it("the rest of the page, the side menu included, is inert while it is open and exactly as before when it closes or its page is left", async () => {
    const u = userEvent.setup();
    await siap("/kas");
    await screen.findByTestId("uang-seharusnya");
    const semula = semuaInert();
    let d = await kasKeluar(u);
    expect(d.getAttribute("aria-modal")).toBe("true");
    expect(d.closest("[inert]")).toBeNull();
    expect(kotak("Jumlah").closest("[inert]")).not.toBeNull();
    expect(document.getElementById("menu-samping")!.hasAttribute("inert")).toBe(true);
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await takAdaDialog();
    expect(semuaInert()).toEqual(semula);
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    d = await dialog();
    expect(document.getElementById("menu-samping")!.hasAttribute("inert")).toBe(true);
    act(() => { void pergi("/persetujuan"); });
    await takAdaDialog();
    expect(semuaInert()).toEqual([]);
  });

  it("F7 does not open the quick Kasir over it", async () => {
    const u = userEvent.setup();
    await siap("/kas");
    const d = await kasKeluar(u);
    await u.keyboard("{F7}");
    expect(screen.queryByRole("dialog", { name: "Kasir cepat" })).toBeNull();
    expect(dalam(d)).toBe(true);
  });

  it("Kasir: after Batal and after an approval the focus is back in the item search, also where an inert box takes no focus (a browser)", async () => {
    const asli = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, o?: FocusOptions) { if (!this.closest("[inert]")) asli.call(this, o); });
    const u = userEvent.setup();
    await siap("/kasir");
    const d = await diskonKasir(u);
    const cari = screen.getByRole("textbox", { name: "Cari barang" });
    expect(cari.closest("[inert]")).not.toBeNull();
    await u.click(within(d).getByRole("button", { name: "Batal" }));
    await takAdaDialog();
    expect(document.activeElement).toBe(cari);
    await u.click(screen.getByRole("button", { name: "Diskon: perlu persetujuan" }));
    const d2 = await dialog();
    await sampaiPin(u, d2);
    await u.click(within(d2).getByRole("button", { name: "Setujui" }));
    await screen.findByText("Diskon disetujui");
    expect(document.activeElement).toBe(cari);
    expect(cari.closest("[inert]")).toBeNull();
  });
});

describe("a decision that arrives after the dialog was closed does nothing", () => {
  it.each([
    ["Tutup", async (u: U, d: HTMLElement) => { await u.click(within(d).getByRole("button", { name: "Tutup" })); }],
    ["Esc", async (u: U, d: HTMLElement) => { act(() => within(d).getByLabelText("Catatan penyetuju").focus()); await u.keyboard("{Escape}"); }],
    ["leaving the page", async () => { act(() => { void pergi("/persetujuan"); }); }],
  ])("Kas keluar, after %s: nothing is sent and nothing is said", async (_nama, tutup) => {
    const u = userEvent.setup();
    const a = await siap("/kas");
    const lepas = tahanPutusan(a);
    const d = await kasKeluar(u);
    await sampaiPin(u, d);
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    await tutup(u, d);
    await takAdaDialog();
    const sebelum = document.body.textContent;
    await lepas();
    // only the first send, the one that was refused for want of an approval
    expect(log(a, "catat_kas_keluar").map((m) => m.persetujuan_id)).toEqual([null]);
    expect(screen.queryByText("Kas keluar dicatat")).toBeNull();
    expect(document.body.textContent).toBe(sebelum);
  });

  it("the screen that opened it is gone: its callback is not called", async () => {
    const u = userEvent.setup();
    const { a, terkirim, unmount } = await pasangLayar();
    const lepas = tahanPutusan(a);
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    const d = await dialog();
    await sampaiPin(u, d, PEMILIK);
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    unmount();
    await lepas();
    expect(terkirim).toEqual([]);
  });

  it("Kasir stays mounted under another page: an approval that arrives there is not used; back in Kasir the cashier continues with it", async () => {
    const u = userEvent.setup();
    const a = await siap("/kasir");
    const lepas = tahanPutusan(a);
    const d = await diskonKasir(u);
    await sampaiPin(u, d);
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    act(() => { void pergi("/kas"); });
    await screen.findByTestId("uang-seharusnya");
    // the hidden dialog holds nothing of the page on show: no inert part, no key, no focus
    await waitFor(() => expect(document.querySelector("main")!.closest("[inert]")).toBeNull());
    expect(document.getElementById("menu-samping")!.hasAttribute("inert")).toBe(false);
    await u.click(screen.getByRole("button", { name: "Kas masuk" }));
    await u.type(kotak("Jumlah"), "5000");
    expect(kotak("Jumlah").value).toBe("5.000");
    await lepas();
    expect(document.activeElement).toBe(kotak("Jumlah"));
    act(() => { void pergi("/kasir"); });
    const d2 = await dialog();
    expect(screen.queryByText("Diskon disetujui")).toBeNull();
    await waitFor(() => expect(d2.getAttribute("aria-modal")).toBe("true"));
    await u.click(within(d2).getByRole("button", { name: "Sudah disetujui dari ponsel" }));
    await screen.findByText("Diskon disetujui");
  });
});

describe("the screen lock over the dialog", () => {
  const kunciLayar = () => act(() => {
    localStorage.setItem(KUNCI_LAYAR, "uid-kasir-1");
    window.dispatchEvent(new StorageEvent("storage", { key: KUNCI_LAYAR, newValue: "uid-kasir-1" }));
  });

  it("the lock keeps the focus and is not inert; opened again, the dialog is as it was and has the focus back", async () => {
    const u = userEvent.setup();
    await siap("/kas");
    const d = await kasKeluar(u);
    await u.type(within(d).getByLabelText("Alasan"), "stok habis");
    kunciLayar();
    const sandi = await screen.findByLabelText("Sandi");
    expect(document.activeElement).toBe(sandi);
    expect(sandi.closest("[inert]")).toBeNull();
    await u.type(sandi, "sandi123{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull());
    const alasan = within(d).getByLabelText("Alasan") as HTMLInputElement;
    expect(alasan.value).toBe("stok habis");
    await waitFor(() => expect(document.activeElement).toBe(alasan));
    expect(kotak("Jumlah").closest("[inert]")).not.toBeNull();
  });

  it("a dialog that opens under the lock does not take the focus from it", async () => {
    const u = userEvent.setup();
    const a = await siap("/kas");
    const asli = a.aksiSekali.bind(a);
    let buka!: () => void;
    const pintu = new Promise<void>((r) => { buka = r; });
    vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { const j = await asli(...x); if (x[0] === "catat_kas_keluar") await pintu; return j as never; });
    await screen.findByTestId("uang-seharusnya");
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.type(kotak("Jumlah"), "250000");
    await u.type(kotak("Catatan kas"), "Beli lem");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    kunciLayar();
    const sandi = await screen.findByLabelText("Sandi");
    act(() => sandi.focus());
    await act(async () => { buka(); });
    await dialog();
    expect(document.activeElement).toBe(sandi);
    expect(sandi.closest("[inert]")).toBeNull();
  });
});

describe("the approval dialog beside the quick Kasir panel", () => {
  const panel = () => screen.queryByRole("dialog", { name: "Kasir cepat" });
  const dialogPanel = () => within(panel()!).findByRole("dialog", { name: "Persetujuan" });
  const dialogHalaman = () => waitFor(() => {
    const d = document.querySelector<HTMLElement>('main [role="dialog"][aria-label="Persetujuan"]');
    expect(d).not.toBeNull();
    return d!;
  });
  const fokusDi = () => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;
  const terkunci = (el: Element) => el.closest("[inert]") !== null;
  const menu = () => document.getElementById("menu-samping")!;

  /** Kas keluar 250.000 saved with its answer held back, and the quick Kasir opened meanwhile; `tiba` lets the refusal land. */
  async function panelDulu(u: U) {
    const a = await siap("/kas");
    const asli = a.aksiSekali.bind(a);
    let buka!: () => void;
    const pintu = new Promise<void>((r) => { buka = r; });
    vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { const j = await asli(...x); if (x[0] === "catat_kas_keluar") await pintu; return j as never; });
    await screen.findByTestId("uang-seharusnya");
    await u.click(screen.getByRole("button", { name: "Kas keluar" }));
    await u.type(kotak("Jumlah"), "250000");
    await u.type(kotak("Catatan kas"), "Beli lem");
    await u.click(screen.getByRole("button", { name: "Simpan" }));
    await u.keyboard("{F7}");
    await waitFor(() => expect(panel()).not.toBeNull());
    return { a, tiba: async () => { await act(async () => { buka(); }); return dialogHalaman(); } };
  }
  /** Tab goes round inside the panel's dialog while it asks for the reason. */
  async function tabBerputar(u: U, d: HTMLElement) {
    act(() => within(d).getByLabelText("Alasan").focus());
    const lewat = [];
    for (let i = 0; i < 4; i++) { await u.tab(); expect(dalam(d)).toBe(true); lewat.push(fokusDi()); }
    expect(lewat).toEqual(["Minta persetujuan", "Batal", "Alasan", "Minta persetujuan"]);
    await u.tab({ shift: true });
    await u.tab({ shift: true });
    expect([dalam(d), fokusDi()]).toEqual([true, "Batal"]);
  }
  /** The panel is closed: the page's own dialog has the focus and holds the whole page, and what it approves is what is sent. */
  async function giliranHalaman(u: U, a: AdapterPalsu, d: HTMLElement) {
    await waitFor(() => expect(panel()).toBeNull());
    await waitFor(() => expect(dalam(d)).toBe(true));
    expect(terkunci(d)).toBe(false);
    expect([kotak("Jumlah"), menu(), screen.getByRole("button", { name: "Buka Kasir cepat" })].map(terkunci)).toEqual([true, true, true]);
    await u.keyboard("{F7}");
    expect(panel()).toBeNull();
    await sampaiPin(u, d);
    await u.click(within(d).getByRole("button", { name: "Setujui" }));
    expect(await screen.findByText("Kas keluar dicatat")).toBeTruthy();
    expect(log(a, "catat_kas_keluar").map((m) => m.jumlah)).toEqual([250_000, 250_000]);
    expect(semuaInert()).toEqual([]);
  }

  it("the page's dialog lands behind the panel's: the panel's keeps its Tab and its Esc, the page's waits until the panel is closed", async () => {
    const u = userEvent.setup();
    const { a, tiba } = await panelDulu(u);
    const dPanel = await diskonKasir(u);
    const dHal = await tiba();
    // both say they are modal, but the page's own lies in the inert part of the page
    expect([dHal, dPanel].map((d) => [d.getAttribute("aria-modal"), terkunci(d)])).toEqual([["true", true], ["true", false]]);
    expect([kotak("Diskon nota"), kotak("Jumlah"), menu()].map(terkunci)).toEqual([true, true, true]);
    await tabBerputar(u, dPanel);
    // a focus that lands behind it comes back, also from the page's dialog
    act(() => within(dHal).getByLabelText("Alasan").focus());
    expect(dalam(dPanel)).toBe(true);
    // Esc with the focus on the page closes the panel's dialog, and only that one
    act(() => (document.activeElement as HTMLElement).blur());
    await u.keyboard("{Escape}");
    await waitFor(() => expect(within(panel()!).queryByRole("dialog", { name: "Persetujuan" })).toBeNull());
    expect(dHal.isConnected).toBe(true);
    // the cart is free, and the page's dialog still stands down for the panel
    expect([kotak("Diskon nota"), kotak("Jumlah")].map(terkunci)).toEqual([false, true]);
    act(() => kotak("Diskon nota").focus());
    await u.tab();
    expect([panel()!.contains(document.activeElement), dalam(dHal)]).toEqual([true, false]);
    await u.click(within(panel()!).getByRole("button", { name: "Tutup" }));
    await giliranHalaman(u, a, dHal);
  });

  it("the panel's dialog opens while the page's already waits behind it: it gets the first focus and the Tab cycle", async () => {
    const u = userEvent.setup();
    const { a, tiba } = await panelDulu(u);
    const dHal = await tiba();
    // the panel is another modal on show for the page's dialog: it takes neither the focus nor the keys
    expect([panel()!.contains(document.activeElement), dalam(dHal)]).toEqual([true, false]);
    act(() => (document.activeElement as HTMLElement).blur());
    await u.keyboard("{Escape}");
    expect([panel() !== null, dHal.isConnected]).toEqual([true, true]);
    const dPanel = await diskonKasir(u, dialogPanel);
    expect(document.activeElement).toBe(within(dPanel).getByLabelText("Alasan"));
    await tabBerputar(u, dPanel);
    await u.click(within(dPanel).getByRole("button", { name: "Batal" }));
    await waitFor(() => expect(dPanel.isConnected).toBe(false));
    expect([panel() !== null, dalam(dHal)]).toEqual([true, false]);
    await u.click(within(panel()!).getByRole("button", { name: "Tutup" }));
    await giliranHalaman(u, a, dHal);
  });

  it("the page's dialog lands behind the panel: a press on the dark area beside the panel still closes it, and then the page is held as ever", async () => {
    const u = userEvent.setup();
    const { a, tiba } = await panelDulu(u);
    const dHal = await tiba();
    const latar = document.querySelector(".kasir-cepat-latar")!;
    expect([latar, kotak("Jumlah"), menu()].map(terkunci)).toEqual([false, true, true]);
    await u.click(latar);
    await giliranHalaman(u, a, dHal);
  });
});
