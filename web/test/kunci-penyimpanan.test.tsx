// [rev 3.56] The screen lock when the browser's storage cannot be trusted (re-check 4, k4K-1): a lock or an activity time that could
// not be written must never read as "not idle" after a reload. Nothing on record in a storage that works is the first open on this
// device and stays unlocked (decision 192).
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { pakaiBaruMasuk, tandaiBaruMasuk } from "../src/data/kunciLayar.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

const U = "uid-kasir-1";
const BATAS = 5 * 60_000;   // the idle minutes the direct calls below go by
const pasang = (a: AdapterPalsu) => render(<MemoryRouter initialEntries={["/kasir"]}>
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
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); cleanup(); localStorage.clear(); sessionStorage.clear(); tandaiBaruMasuk(false); });

describe("screen lock: a storage that refuses writes", () => {
  for (const [nama, awal] of [["nothing on record", null], ["the activity on record is another user's", JSON.stringify({ uid: "uid-lain", waktu: 1 })]] as const) {
    it(`${nama}: the screen that locked after the idle minutes is still locked after a reload`, async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
      const a = await siapkan();
      if (awal) localStorage.setItem("pos:aktif", awal);
      tandaiBaruMasuk(true);                       // signed in with the password on this tab, before the storage filled up
      const asli = Storage.prototype.setItem;
      vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
        if (this === localStorage) throw new DOMException("full", "QuotaExceededError");
        asli.call(this, k, v);
      });
      const r = pasang(a);
      await kasir();
      expect(adaKunci()).toBeNull();               // the password was just typed
      await act(async () => {});                   // the lock's own timer is running before the clock is moved
      await act(async () => { vi.advanceTimersByTime(4 * 60_000); });
      await act(async () => { vi.advanceTimersByTime(66_000 + 5_000); });
      await waitFor(() => expect(adaKunci()).not.toBeNull());
      r.unmount(); pasang(a);                      // F5, or the app opened again
      await kasir();
      expect(adaKunci()).not.toBeNull();
      // the right password still opens it
      vi.useRealTimers();
      const u = userEvent.setup();
      await u.type(screen.getByLabelText("Sandi"), "sandi123{Enter}");
      await waitFor(() => expect(adaKunci()).toBeNull());
    });
  }

  it("a storage that works and holds nothing for this user: the first open stays unlocked, and the activity is on record at once", async () => {
    const a = await siapkan();
    pasang(a);
    await kasir();
    expect(adaKunci()).toBeNull();
    expect(JSON.parse(localStorage.getItem("pos:aktif")!).uid).toBe(U);
  });

  it("a storage that cannot even be read: locked, not broken, and the password opens it", async () => {
    const a = await siapkan();
    const asli = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, k: string) {
      if (this === localStorage && (k === "pos:terkunci" || k === "pos:aktif")) throw new DOMException("no", "SecurityError");
      return asli.call(this, k);
    });
    pasang(a);
    await kasir();
    expect(adaKunci()).not.toBeNull();
    const u = userEvent.setup();
    await u.type(screen.getByLabelText("Sandi"), "sandi123{Enter}");
    await waitFor(() => expect(adaKunci()).toBeNull());
  });
});

describe("screen lock: this tab's own note of the lock", () => {
  /** Mounted and locked by the idle minutes while localStorage refuses every write; the mocks are still in place. */
  async function terkunciTanpaCatatan() {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    const a = await siapkan();
    tandaiBaruMasuk(true);
    const asli = Storage.prototype.setItem;
    const tolak = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (this === localStorage) throw new DOMException("full", "QuotaExceededError");
      asli.call(this, k, v);
    });
    const r = pasang(a);
    await kasir();
    await act(async () => {});
    await act(async () => { vi.advanceTimersByTime(4 * 60_000); });
    await act(async () => { vi.advanceTimersByTime(66_000 + 5_000); });
    await waitFor(() => expect(adaKunci()).not.toBeNull());
    expect(localStorage.getItem("pos:terkunci")).toBeNull();
    return { a, r, tolak };
  }

  it("localStorage did not take the lock and works again at the reload: still locked", async () => {
    const { a, r, tolak } = await terkunciTanpaCatatan();
    tolak.mockRestore();                           // room again (a record removed, the storage emptied)
    r.unmount(); pasang(a);
    await kasir();
    expect(adaKunci()).not.toBeNull();
    vi.useRealTimers();
    const u = userEvent.setup();
    await u.type(screen.getByLabelText("Sandi"), "sandi123{Enter}");
    await waitFor(() => expect(adaKunci()).toBeNull());
    // opened with the password: the next reload is open as well
    cleanup(); pasang(a);
    await kasir();
    expect(adaKunci()).toBeNull();
  });

  it("another tab opens the lock: this tab follows, and its reload is open too", async () => {
    const a = await siapkan();
    localStorage.setItem("pos:aktif", JSON.stringify({ uid: U, waktu: Date.now() }));
    const r = pasang(a);
    await kasir();
    const tab = (v: string | null) => act(() => {
      if (v) localStorage.setItem("pos:terkunci", v); else localStorage.removeItem("pos:terkunci");
      window.dispatchEvent(new StorageEvent("storage", { key: "pos:terkunci", newValue: v }));
    });
    tab(U);
    await waitFor(() => expect(adaKunci()).not.toBeNull());
    expect(JSON.parse(sessionStorage.getItem("pos:terkunci")!)).toMatchObject({ uid: U });   // [rev 3.56] with the time it was written
    tab(null);
    await waitFor(() => expect(adaKunci()).toBeNull());
    expect(sessionStorage.getItem("pos:terkunci")).toBeNull();
    r.unmount(); pasang(a);
    await kasir();
    expect(adaKunci()).toBeNull();
  });

  it("a fresh sign-in with the password clears the tab's own note of that user, and leaves another user's", () => {
    sessionStorage.setItem("pos:terkunci", U);     // (as the released version wrote it: the uid alone)
    tandaiBaruMasuk(true, 900);
    expect(pakaiBaruMasuk(U, 1_000, BATAS)).toBe(true);
    expect(sessionStorage.getItem("pos:terkunci")).toBeNull();
    sessionStorage.setItem("pos:terkunci", "uid-lain"); localStorage.setItem("pos:terkunci", "uid-lain");
    tandaiBaruMasuk(true, 1_900);
    expect(pakaiBaruMasuk(U, 2_000, BATAS)).toBe(true);
    expect([sessionStorage.getItem("pos:terkunci"), localStorage.getItem("pos:terkunci")]).toEqual(["uid-lain", "uid-lain"]);
  });
});

describe("screen lock: the mark of a fresh sign-in", () => {
  it("is used once: the next reload goes by what is on record", () => {
    localStorage.setItem("pos:terkunci", U);
    tandaiBaruMasuk(true, 900);
    expect(pakaiBaruMasuk(U, 1_000, BATAS)).toBe(true);
    expect(localStorage.getItem("pos:terkunci")).toBeNull();
    localStorage.setItem("pos:terkunci", U);
    expect(pakaiBaruMasuk(U, 2_000, BATAS)).toBe(false);
    expect(localStorage.getItem("pos:terkunci")).toBe(U);
  });
  it("a mark that cannot be taken away opens nothing (it would open every reload)", () => {
    localStorage.setItem("pos:terkunci", U);
    sessionStorage.setItem("pos:baru-masuk", JSON.stringify({ waktu: 900 }));
    const asli = Storage.prototype.removeItem;
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(function (this: Storage, k: string) {
      if (this === sessionStorage) return;        // the browser keeps it
      asli.call(this, k);
    });
    expect(pakaiBaruMasuk(U, 1_000, BATAS)).toBe(false);
    expect(localStorage.getItem("pos:terkunci")).toBe(U);
    // control: the same mark, taken away as asked, opens it
    vi.restoreAllMocks();
    expect(pakaiBaruMasuk(U, 1_000, BATAS)).toBe(true);
  });
  it("a session storage that throws: the sign-in of this page still counts once, and nothing breaks", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage) { if (this === sessionStorage) throw new DOMException("no", "SecurityError"); });
    const asli = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, k: string) {
      if (this === sessionStorage) throw new DOMException("no", "SecurityError");
      return asli.call(this, k);
    });
    expect(pakaiBaruMasuk(U, 1_000, BATAS)).toBe(false);  // nobody signed in on this page
    tandaiBaruMasuk(true, 1_500);
    expect(pakaiBaruMasuk(U, 2_000, BATAS)).toBe(true);
    expect(pakaiBaruMasuk(U, 3_000, BATAS)).toBe(false);
    tandaiBaruMasuk(true, 3_500); tandaiBaruMasuk(false); // the password was wrong
    expect(pakaiBaruMasuk(U, 4_000, BATAS)).toBe(false);
  });
});
