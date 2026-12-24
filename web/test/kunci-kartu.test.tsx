// [rev 3.56] The lock's card after the independent check 5b (k7S-1..4): a password left in the box of a tab that another tab opened;
// the press that wakes a slept till must not go on to the card's own buttons; the page behind must neither show through the cover nor
// be copied with the keyboard. Every name and number is invented.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { tandaiBaruMasuk } from "../src/data/kunciLayar.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { JEDA_KLIK_BANGUN_MS } from "../src/komponen/KunciLayar.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

const U = "uid-kasir-1", MNT = 60_000;
const pasang = (a: AdapterPalsu) => render(<MemoryRouter initialEntries={["/kasir"]}>
  <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
async function siapkan() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}
const adaKunci = () => screen.queryByRole("dialog", { name: "Layar terkunci" });
const kasir = () => screen.findByRole("textbox", { name: "Cari barang", hidden: true });
const kotakSandi = () => screen.getByLabelText<HTMLInputElement>("Sandi");
const palsuWaktu = () => vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
const maju = (ms: number) => act(async () => { vi.advanceTimersByTime(ms); });
/** the lock as another tab of the same user writes it, or takes it away */
const tabLain = (terkunci: boolean) => act(() => {
  if (terkunci) localStorage.setItem("pos:terkunci", U); else localStorage.removeItem("pos:terkunci");
  window.dispatchEvent(new StorageEvent("storage", { key: "pos:terkunci", newValue: terkunci ? U : null }));
});
afterEach(() => {
  vi.useRealTimers(); vi.restoreAllMocks(); cleanup(); localStorage.clear(); sessionStorage.clear(); tandaiBaruMasuk(false);
  document.documentElement.classList.remove("layar-terkunci");
});

describe("a password left in the box of a tab that another tab opened (k7S-1)", () => {
  it("typed here and not let in (no connection); the other tab opens the lock; locked again: the box is empty and Buka opens nothing", async () => {
    const u = userEvent.setup();
    const a = await siapkan();
    pasang(a); await kasir(); await act(async () => {});
    tabLain(true);
    a.putus = true;
    await u.type(kotakSandi(), "sandi123{Enter}");
    await within(adaKunci()!).findByText(/koneksi/);
    a.putus = false;
    tabLain(false);
    expect(adaKunci()).toBeNull();
    const buka = vi.spyOn(a, "bukaKunci");
    tabLain(true);
    expect(kotakSandi().value).toBe("");
    expect(within(adaKunci()!).queryByText(/koneksi/)).toBeNull();   // the old refusal belongs to the old lock
    await u.click(within(adaKunci()!).getByRole("button", { name: "Buka" }));
    await within(adaKunci()!).findByText("Isi sandi");
    expect(buka).not.toHaveBeenCalled();
    expect(adaKunci()).not.toBeNull();
  });

  it("typed here and never sent; the other tab opens the lock; locked again: nothing is left to send", async () => {
    const u = userEvent.setup();
    const a = await siapkan();
    pasang(a); await kasir(); await act(async () => {});
    tabLain(true);
    await u.type(kotakSandi(), "sandi123");
    tabLain(false);
    tabLain(true);
    expect(kotakSandi().value).toBe("");
  });
});

describe("the press that wakes a slept till does not go on to the card's buttons (k7S-2)", () => {
  /** signed in and unlocked with the lock's own timer running, then 3 hours pass without a timer (the machine slept) */
  const tidur = async () => {
    palsuWaktu();
    const a = await siapkan();
    localStorage.setItem("pos:aktif", JSON.stringify({ uid: U, waktu: Date.now() }));
    pasang(a); await kasir(); await act(async () => {});
    expect(adaKunci()).toBeNull();
    vi.setSystemTime(Date.now() + 180 * MNT);
    return a;
  };

  it("the click of that same tap on the spot where Keluar is drawn signs nobody out, and on Buka sends nothing; a moment later both work", async () => {
    const a = await tidur();
    const keluar = vi.spyOn(a, "keluar");
    await act(async () => { fireEvent.pointerDown(document.body); });
    const kartu = within(adaKunci()!);
    // a touch picks the click's target when the finger lifts: by then the card is there (a click made with a pointer has detail 1)
    await act(async () => { fireEvent.click(kartu.getByRole("button", { name: "Keluar" }), { detail: 1 }); });
    expect(keluar).not.toHaveBeenCalled();
    await act(async () => { fireEvent.click(kartu.getByRole("button", { name: "Buka" }), { detail: 1 }); });
    expect(kartu.queryByText("Isi sandi")).toBeNull();
    // the second press of a double click, still inside the moment
    await maju(JEDA_KLIK_BANGUN_MS - 100);
    await act(async () => { fireEvent.click(kartu.getByRole("button", { name: "Keluar" }), { detail: 2 }); });
    expect(keluar).not.toHaveBeenCalled();
    expect(adaKunci()).not.toBeNull();
    await maju(150);
    await act(async () => { fireEvent.click(kartu.getByRole("button", { name: "Buka" }), { detail: 1 }); });
    expect(kartu.queryByText("Isi sandi")).not.toBeNull();
    await act(async () => { fireEvent.click(kartu.getByRole("button", { name: "Keluar" }), { detail: 1 }); });
    await waitFor(() => expect(keluar).toHaveBeenCalledTimes(1));
  });

  it("the keyboard is never held: Enter in the empty box inside the moment (the browser's own click on Buka, detail 0) is answered", async () => {
    await tidur();
    await act(async () => { fireEvent.pointerDown(document.body); });
    const kartu = within(adaKunci()!);
    await act(async () => { fireEvent.click(kartu.getByRole("button", { name: "Buka" }), { detail: 0 }); });
    expect(kartu.queryByText("Isi sandi")).not.toBeNull();
  });

  it("a touch that wakes it (touchstart alone, as on a phone) is held the same way", async () => {
    const a = await tidur();
    const keluar = vi.spyOn(a, "keluar");
    await act(async () => { fireEvent.touchStart(document.body); });
    await act(async () => { fireEvent.click(within(adaKunci()!).getByRole("button", { name: "Keluar" }), { detail: 1 }); });
    expect(keluar).not.toHaveBeenCalled();
  });

  it("control: a lock that came by the timer, or from another tab, takes a click at once", async () => {
    palsuWaktu();
    const a = await siapkan();
    localStorage.setItem("pos:aktif", JSON.stringify({ uid: U, waktu: Date.now() }));
    pasang(a); await kasir(); await act(async () => {});
    await maju(5 * MNT + 6_000);
    expect(adaKunci()).not.toBeNull();
    await act(async () => { fireEvent.click(within(adaKunci()!).getByRole("button", { name: "Buka" }), { detail: 1 }); });
    expect(within(adaKunci()!).queryByText("Isi sandi")).not.toBeNull();
    const keluar = vi.spyOn(a, "keluar");
    await act(async () => { fireEvent.click(within(adaKunci()!).getByRole("button", { name: "Keluar" }), { detail: 1 }); });
    await waitFor(() => expect(keluar).toHaveBeenCalledTimes(1));
  });

  it("control: typing the password right after the waking press, still inside the moment, opens the lock (keys are not held)", async () => {
    await tidur();
    await act(async () => { fireEvent.pointerDown(document.body); });
    vi.useRealTimers();   // (the moment's own timer was a fake one and now never ends: every pointer click stays held in this test)
    const u = userEvent.setup();
    kotakSandi().focus();
    await u.keyboard("sandi123{Enter}");
    await waitFor(() => expect(adaKunci()).toBeNull());
  });
});

describe("the page behind the lock (k7S-3, k7S-4)", () => {
  const terkunci = async () => {
    const a = await siapkan();
    localStorage.setItem("pos:aktif", JSON.stringify({ uid: U, waktu: Date.now() }));
    localStorage.setItem("pos:terkunci", U);
    pasang(a); await kasir();
    expect(adaKunci()).not.toBeNull();
    return a;
  };

  it("the cover is opaque: its background colour carries no opacity", async () => {
    await terkunci();
    const kelas = adaKunci()!.className.split(/\s+/);
    expect(kelas.filter((k) => k.startsWith("bg-"))).toEqual(["bg-blue-950"]);
  });

  it("on a button of the card a shortcut does nothing (Ctrl+A then Ctrl+C would copy the page behind); Tab, Shift+Tab, Enter and Space keep their meaning", async () => {
    await terkunci();
    const buka = within(adaKunci()!).getByRole("button", { name: "Buka" });
    const tekan = (init: KeyboardEventInit) => {
      act(() => { buka.focus(); });
      const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
      act(() => { buka.dispatchEvent(e); });
      return e.defaultPrevented;
    };
    for (const key of ["a", "c", "x", "f", "p", "s"]) {
      expect([key, "ctrl", tekan({ key, ctrlKey: true })]).toEqual([key, "ctrl", true]);
      expect([key, "meta", tekan({ key, metaKey: true })]).toEqual([key, "meta", true]);
    }
    for (const key of ["F5", "F12", "Escape", "ArrowDown", "PageDown", "ContextMenu"]) expect([key, tekan({ key })]).toEqual([key, true]);
    expect(tekan({ key: "Enter", ctrlKey: true })).toBe(true);
    expect(tekan({ key: "Tab" })).toBe(false);
    expect(tekan({ key: "Tab", shiftKey: true })).toBe(false);
    expect(tekan({ key: "Enter" })).toBe(false);
    expect(tekan({ key: " " })).toBe(false);
  });

  it("control: in the password box the keys of a text field stay (Ctrl+A selects what was typed, Backspace deletes)", async () => {
    await terkunci();
    const kotak = kotakSandi();
    for (const init of [{ key: "a", ctrlKey: true }, { key: "Backspace" }, { key: "ArrowLeft" }, { key: "Home" }] as KeyboardEventInit[]) {
      act(() => { kotak.focus(); });
      const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init });
      act(() => { kotak.dispatchEvent(e); });
      expect([init.key, e.defaultPrevented]).toEqual([init.key, false]);
    }
  });
});
