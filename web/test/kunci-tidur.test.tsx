// [rev 3.56] The screen lock against time that passed unseen (re-check 5, k6K-1..8): a machine that slept, a clock that was moved, a
// sign-in mark that waited, a lock that was only on the screen, a note of this tab that went stale. And the small things of the card:
// the password box after a refusal, a first character typed with AltGr, print while locked. Every name and number is invented.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fs from "node:fs";
import path from "node:path";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { mulaiTerkunci, pakaiBaruMasuk, sahkanBaruMasuk, tandaiBaruMasuk } from "../src/data/kunciLayar.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

const U = "uid-kasir-1", MNT = 60_000, BATAS = 5 * MNT;
const pasang = (a: AdapterPalsu, awal = "/kasir") => render(<MemoryRouter initialEntries={[awal]}>
  <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
async function siapkan(masuk = true) {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  if (!masuk) await a.keluar();
  return a;
}
const adaKunci = () => screen.queryByRole("dialog", { name: "Layar terkunci" });
const kasir = () => screen.findByRole("textbox", { name: "Cari barang", hidden: true });
const kotakSandi = () => screen.getByLabelText<HTMLInputElement>("Sandi");
const palsuWaktu = () => vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
const penuh = () => {
  const asli = Storage.prototype.setItem;
  return vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
    if (this === localStorage) throw new DOMException("full", "QuotaExceededError");
    asli.call(this, k, v);
  });
};
const aktif = (mntLalu: number) => localStorage.setItem("pos:aktif", JSON.stringify({ uid: U, waktu: Date.now() - mntLalu * MNT }));
const aktifTercatat = () => (JSON.parse(localStorage.getItem("pos:aktif") ?? "null") as { uid: string; waktu: number } | null);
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

describe("the machine slept, or the page was held back, longer than the idle minutes (k6K-1)", () => {
  /** signed in and unlocked, with the lock's own timer running */
  const terbuka = async () => {
    palsuWaktu();
    const a = await siapkan(); aktif(0);
    pasang(a); await kasir(); await act(async () => {});
    expect(adaKunci()).toBeNull();
    return a;
  };

  it.each(["pointerDown", "keyDown", "touchStart", "wheel"] as const)("3 hours without a timer, then a %s before the next tick: locked at once, and that is no activity", async (cara) => {
    await terbuka();
    const sebelum = aktifTercatat()!.waktu;
    vi.setSystemTime(Date.now() + 180 * MNT);
    await act(async () => { fireEvent[cara](document.body); });
    expect(adaKunci()).not.toBeNull();
    expect(aktifTercatat()!.waktu).toBe(sebelum);
    expect(localStorage.getItem("pos:terkunci")).toBe(U);
    await maju(11_000);
    expect(adaKunci()).not.toBeNull();
  });

  it("that first key or press does nothing on the page: F9 saves nothing, the press reaches no button, and the lock is drawn before the event is over", async () => {
    const a = await terbuka();
    const aksi = vi.spyOn(a, "aksiSekali");
    const diHalaman = vi.fn();
    for (const e of ["keydown", "pointerdown"]) document.body.addEventListener(e, diHalaman);
    vi.setSystemTime(Date.now() + 180 * MNT);
    let terkunciSaatItu: boolean | null = null;
    const lihat = () => { terkunciSaatItu = adaKunci() !== null; };
    window.addEventListener("keydown", lihat);   // (bubble phase: after the lock's own capture listener)
    const kunciF9 = new KeyboardEvent("keydown", { key: "F9", bubbles: true, cancelable: true });
    await act(async () => { document.body.dispatchEvent(kunciF9); });
    window.removeEventListener("keydown", lihat);
    expect(adaKunci()).not.toBeNull();
    expect(kunciF9.defaultPrevented).toBe(true);
    expect(terkunciSaatItu).toBeNull();          // it never got as far as the page's own listeners
    expect(diHalaman).not.toHaveBeenCalled();
    expect(aksi).not.toHaveBeenCalled();
    for (const e of ["keydown", "pointerdown"]) document.body.removeEventListener(e, diHalaman);
  });

  it("a press that locks is cancelled (no mouse press follows it) and the page is covered when the press ends", async () => {
    await terbuka();
    vi.setSystemTime(Date.now() + 180 * MNT);
    const tekan = new MouseEvent("pointerdown", { bubbles: true, cancelable: true });
    let tertutup = false;
    await act(async () => { document.body.dispatchEvent(tekan); tertutup = adaKunci() !== null; });
    expect(tekan.defaultPrevented).toBe(true);
    expect(tertutup).toBe(true);
  });

  it("control: the same sleep without a key locks at the next tick; four idle minutes and a press lock nothing", async () => {
    await terbuka();
    vi.setSystemTime(Date.now() + 4 * MNT);
    await act(async () => { fireEvent.pointerDown(document.body); });
    await maju(6_000);
    expect(adaKunci()).toBeNull();
    vi.setSystemTime(Date.now() + 180 * MNT);
    await maju(6_000);
    expect(adaKunci()).not.toBeNull();
  });

  it.each(["visibilitychange", "focus", "pageshow"] as const)("coming back to the page (%s) after the idle minutes locks without waiting for the tick or a key", async (cara) => {
    await terbuka();
    vi.setSystemTime(Date.now() + 6 * MNT);
    await act(async () => { (cara === "visibilitychange" ? document : window).dispatchEvent(new Event(cara)); });
    expect(adaKunci()).not.toBeNull();
  });

  it("another tab of this user was used meanwhile: the press here is activity as before", async () => {
    await terbuka();
    vi.setSystemTime(Date.now() + 180 * MNT);
    aktif(1);                                      // the other tab, a minute ago
    await act(async () => { fireEvent.pointerDown(document.body); });
    await maju(6_000);
    expect(adaKunci()).toBeNull();
  });
});

describe("the device clock was moved (k6K-4)", () => {
  const terbuka = async () => {
    palsuWaktu();
    const a = await siapkan(); aktif(0);
    pasang(a); await kasir(); await act(async () => {});
    return a;
  };

  it("3 hours ahead and put right, one press, then 30 idle minutes: locked (the activity on record is the press, not the time ahead)", async () => {
    await terbuka();
    vi.setSystemTime(Date.now() - 180 * MNT);
    await act(async () => { fireEvent.pointerDown(document.body); });
    expect(adaKunci()).toBeNull();
    expect(Math.abs(aktifTercatat()!.waktu - Date.now())).toBeLessThan(2_000);
    await maju(4 * MNT);
    expect(adaKunci()).toBeNull();
    await maju(26 * MNT);
    expect(adaKunci()).not.toBeNull();
  });

  it("put right while nobody is there: the idle time so far still counts, and it locks after the rest of the minutes", async () => {
    await terbuka();
    await maju(3 * MNT);                           // three idle minutes on the clock that is ahead
    vi.setSystemTime(Date.now() - 180 * MNT);
    await maju(1 * MNT);
    expect(adaKunci()).toBeNull();
    await maju(1 * MNT + 10_000);
    expect(adaKunci()).not.toBeNull();
  });

  it("an activity time in the future says nothing: a reload opens locked; one within a minute ahead is the clock being trimmed and counts", () => {
    const kini = 1_800_000_000_000;
    const tulis = (waktu: number) => localStorage.setItem("pos:aktif", JSON.stringify({ uid: U, waktu }));
    tulis(kini + 180 * MNT);
    expect(mulaiTerkunci(U, kini, BATAS)).toBe(true);
    tulis(kini + 30_000);
    expect(mulaiTerkunci(U, kini, BATAS)).toBe(false);
    tulis(kini - BATAS + 1);
    expect(mulaiTerkunci(U, kini, BATAS)).toBe(false);
    tulis(kini - BATAS);
    expect(mulaiTerkunci(U, kini, BATAS)).toBe(true);
  });
});

describe("the mark of a fresh sign-in counts for that sign-in only (k6K-2)", () => {
  it.each([true, false])("the profile could not be read at sign-in; 2 hours later 'Coba lagi' (mark %s): locked, and the lock on record stays", async (tandaAda) => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date"] });
    const a = new AdapterPalsu({ sekarang: () => SEKARANG }); const u = userEvent.setup();
    localStorage.setItem("pos:perangkat", "PC kasir"); localStorage.setItem("pos:terkunci", U);
    localStorage.setItem("pos:aktif", JSON.stringify({ uid: U, waktu: Date.now() - 60 * MNT }));
    const asli = a.siapaSaya.bind(a); const s = vi.spyOn(a, "siapaSaya").mockRejectedValue(new Error("putus"));
    pasang(a);
    await u.type(await screen.findByLabelText("Email"), "kasir@contoh.test"); await u.type(screen.getByLabelText("Sandi"), "sandi123{Enter}");
    const coba = await screen.findByRole("button", { name: "Coba lagi" });
    if (!tandaAda) tandaiBaruMasuk(false);
    vi.setSystemTime(Date.now() + 120 * MNT);
    s.mockImplementation(asli); await u.click(coba);
    await kasir();
    expect(adaKunci()).not.toBeNull();
    expect(localStorage.getItem("pos:terkunci")).toBe(U);
  });

  it("the same, read at once: the password just typed opens the lock on record, as before", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG }); const u = userEvent.setup();
    localStorage.setItem("pos:perangkat", "PC kasir"); localStorage.setItem("pos:terkunci", U);
    localStorage.setItem("pos:aktif", JSON.stringify({ uid: U, waktu: Date.now() - 60 * MNT }));
    pasang(a);
    await u.type(await screen.findByLabelText("Email"), "kasir@contoh.test"); await u.type(screen.getByLabelText("Sandi"), "sandi123{Enter}");
    await kasir();
    expect(adaKunci()).toBeNull();
    expect(localStorage.getItem("pos:terkunci")).toBeNull();
  });

  it("a mark that waited on a device with nothing on record: its own time is the last activity, so the till opens locked", () => {
    const t = 1_800_000_000_000;
    tandaiBaruMasuk(true, t);
    expect(pakaiBaruMasuk(U, t + BATAS, BATAS)).toBe(false);
    expect(aktifTercatat()).toEqual({ uid: U, waktu: t });
    expect(mulaiTerkunci(U, t + BATAS, BATAS)).toBe(true);
    // and it is used up: the next look goes by what is on record alone
    expect(sessionStorage.getItem("pos:baru-masuk")).toBeNull();
    expect(pakaiBaruMasuk(U, t + 1, BATAS)).toBe(false);
  });

  it("just under the idle minutes it opens; from the future (the clock was put back) it does not", () => {
    const t = 1_800_000_000_000;
    localStorage.setItem("pos:terkunci", U);
    tandaiBaruMasuk(true, t);
    expect(pakaiBaruMasuk(U, t + BATAS - 1, BATAS)).toBe(true);
    expect(localStorage.getItem("pos:terkunci")).toBeNull();
    localStorage.setItem("pos:terkunci", U);
    tandaiBaruMasuk(true, t);
    expect(pakaiBaruMasuk(U, t - 2 * MNT, BATAS)).toBe(false);
    expect(localStorage.getItem("pos:terkunci")).toBe(U);
  });

  it("the mark of one user's sign-in does not open another user's lock; without a name yet (the sign-in is still under way) it counts for whoever it is", () => {
    const t = 1_800_000_000_000;
    localStorage.setItem("pos:terkunci", U);
    tandaiBaruMasuk(true, t); sahkanBaruMasuk("uid-lain", t);
    expect(pakaiBaruMasuk(U, t + 1_000, BATAS)).toBe(false);
    expect(localStorage.getItem("pos:terkunci")).toBe(U);
    expect(aktifTercatat()).toBeNull();           // another user's mark is no activity of this one
    tandaiBaruMasuk(true, t); sahkanBaruMasuk(U, t);
    expect(pakaiBaruMasuk(U, t + 1_000, BATAS)).toBe(true);
    localStorage.setItem("pos:terkunci", U);
    tandaiBaruMasuk(true, t);
    expect(pakaiBaruMasuk(U, t + 1_000, BATAS)).toBe(true);
    // a name given after the mark was used up, or after a wrong password, brings nothing back
    sahkanBaruMasuk(U, t + 1_500);
    expect(sessionStorage.getItem("pos:baru-masuk")).toBeNull();
    expect(pakaiBaruMasuk(U, t + 2_000, BATAS)).toBe(false);
  });

  it("the mark of the released version (no time in it) opens nothing", () => {
    localStorage.setItem("pos:terkunci", U);
    sessionStorage.setItem("pos:baru-masuk", "1");
    expect(pakaiBaruMasuk(U, Date.now(), BATAS)).toBe(false);
    expect(localStorage.getItem("pos:terkunci")).toBe(U);
    expect(sessionStorage.getItem("pos:baru-masuk")).toBeNull();
  });
});

describe("a screen that shows the lock is on record (k6K-3)", () => {
  it("opened locked because nothing could be known (storage full); room again; F5: still locked", async () => {
    const a = await siapkan(); const t = penuh();
    const r = pasang(a); await kasir();
    expect(adaKunci()).not.toBeNull();
    t.mockRestore();
    r.unmount(); pasang(a); await kasir();
    expect(adaKunci()).not.toBeNull();
  });

  it("opened locked because idle too long; the owner raises the minutes from 5 to 60; F5: still locked, and the password opens it", async () => {
    const a = await siapkan(); aktif(20);
    const r = pasang(a); await kasir();
    expect(adaKunci()).not.toBeNull();
    expect(localStorage.getItem("pos:terkunci")).toBe(U);
    const asli = a.siapaSaya.bind(a);
    vi.spyOn(a, "siapaSaya").mockImplementation(async () => {
      const s = (await asli())!;
      return { ...s, keanggotaan: s.keanggotaan.map((k) => ({ ...k, toko: { ...k.toko, kunciLayarMenit: 60 } })) };
    });
    r.unmount(); pasang(a); await kasir();
    expect(adaKunci()).not.toBeNull();
    const u = userEvent.setup();
    await u.type(kotakSandi(), "sandi123{Enter}");
    await waitFor(() => expect(adaKunci()).toBeNull());
    expect([localStorage.getItem("pos:terkunci"), sessionStorage.getItem("pos:terkunci")]).toEqual([null, null]);
  });
});

describe("this tab's own note of the lock goes by what happened since (k6K-5)", () => {
  it("two tabs locked; this one is away while the other is opened with the password: back, it is open", async () => {
    const a = await siapkan(); aktif(0);
    const r = pasang(a); await kasir(); await act(async () => {});
    tabLain(true);
    await waitFor(() => expect(adaKunci()).not.toBeNull());
    expect(JSON.parse(sessionStorage.getItem("pos:terkunci")!)).toMatchObject({ uid: U });
    r.unmount();
    await new Promise((res) => setTimeout(res, 5));
    localStorage.removeItem("pos:terkunci"); aktif(0);          // the other tab: Buka with the right password
    pasang(a); await kasir();
    expect(adaKunci()).toBeNull();
    expect(sessionStorage.getItem("pos:terkunci")).toBeNull();
  });

  it("nothing happened since: the note alone keeps the tab locked over a reload (the lock that localStorage did not take)", async () => {
    const a = await siapkan(); aktif(1);
    const r = pasang(a); await kasir(); await act(async () => {});
    await new Promise((res) => setTimeout(res, 5));             // (the lock comes after the activity written at the open, not in its millisecond)
    tabLain(true);
    await waitFor(() => expect(adaKunci()).not.toBeNull());
    r.unmount();
    localStorage.removeItem("pos:terkunci");                    // as if the browser had never taken it
    pasang(a); await kasir();
    expect(adaKunci()).not.toBeNull();
  });

  it("a note of the released version (the uid alone) still locks", async () => {
    const a = await siapkan(); aktif(0);
    sessionStorage.setItem("pos:terkunci", U);
    pasang(a); await kasir();
    expect(adaKunci()).not.toBeNull();
  });
});

describe("the card of the lock", () => {
  const terkunci = async () => {
    const a = await siapkan(); aktif(0);
    localStorage.setItem("pos:terkunci", U);
    pasang(a); await kasir();
    expect(adaKunci()).not.toBeNull();
    return userEvent.setup();
  };

  it("a wrong password sent with the mouse on Buka: the right one typed at once and Enter open the lock (k6K-6)", async () => {
    const u = await terkunci();
    await u.type(kotakSandi(), "salah-sandi");
    await u.click(screen.getByRole("button", { name: "Buka" }));
    await screen.findByText(/sandi salah/i);
    await waitFor(() => expect(document.activeElement).toBe(kotakSandi()));
    await u.keyboard("sandi123{Enter}");
    await waitFor(() => expect(adaKunci()).toBeNull());
  });

  it("a wrong password sent with Enter: what is typed next replaces it (k6K-6)", async () => {
    const u = await terkunci();
    await u.type(kotakSandi(), "salah-sandi{Enter}");
    await screen.findByText(/sandi salah/i);
    await waitFor(() => expect([kotakSandi().selectionStart, kotakSandi().selectionEnd]).toEqual([0, "salah-sandi".length]));
    await u.keyboard("sandi123{Enter}");
    await waitFor(() => expect(adaKunci()).toBeNull());
  });

  it("a character typed while the focus is on a button of the card goes to the password box; Enter and Space keep the button's meaning (k6K-6)", async () => {
    const u = await terkunci();
    const kartu = within(adaKunci()!);
    const keluar = kartu.getByRole("button", { name: "Keluar" });
    act(() => { keluar.focus(); });
    await u.keyboard("s");
    expect(document.activeElement).toBe(kotakSandi());
    expect(kotakSandi().value).toBe("s");
    const buka = kartu.getByRole("button", { name: "Buka" });
    for (const key of [" ", "Enter", "Tab"]) {
      act(() => { buka.focus(); });
      const e = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      act(() => { buka.dispatchEvent(e); });
      expect([key, e.defaultPrevented, document.activeElement === buka]).toEqual([key, false, true]);
    }
  });

  it("a first character typed with AltGr, and a dead key, are not swallowed while the focus is outside the card (k6K-8)", async () => {
    await terkunci();
    const tekan = (o: KeyboardEventInit) => {
      act(() => { (document.activeElement as HTMLElement | null)?.blur(); });
      const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...o });
      act(() => { document.body.dispatchEvent(e); });
      return [e.defaultPrevented, document.activeElement === kotakSandi()];
    };
    expect(tekan({ key: "@", ctrlKey: true, altKey: true })).toEqual([false, true]);            // AltGr as Windows reports it
    expect(tekan({ key: "€", modifierAltGraph: true })).toEqual([false, true]);
    expect(tekan({ key: "Dead" })).toEqual([false, true]);
    // what stays held: a shortcut, a function key, the space bar
    expect(tekan({ key: "p", ctrlKey: true })).toEqual([true, true]);
    expect(tekan({ key: "F9" })).toEqual([true, true]);
    expect(tekan({ key: " " })).toEqual([true, true]);
  });

  it("print while locked shows nothing of the page behind: the mark on <html> is there exactly while the lock shows, and the stylesheet hides the body for it (k6K-7)", async () => {
    const u = await terkunci();
    expect(document.documentElement.classList.contains("layar-terkunci")).toBe(true);
    await u.type(kotakSandi(), "sandi123{Enter}");
    await waitFor(() => expect(adaKunci()).toBeNull());
    expect(document.documentElement.classList.contains("layar-terkunci")).toBe(false);
    const css = fs.readFileSync(path.resolve(import.meta.dirname, "../src/gaya/app.css"), "utf8").replace(/\s+/g, " ");
    expect(css).toMatch(/@media print \{ html\.layar-terkunci body \{ display: none !important; \} \}/);
  });
});
