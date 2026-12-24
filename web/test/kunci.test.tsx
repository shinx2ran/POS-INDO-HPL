// [rev 3.7] The screen lock (toko.kunci_layar_menit, proposal 3): it locks after the store's idle minutes,
// keeps the cart underneath, lets no key through (F9 would save), opens with the signed-in user's own
// password, survives a reload, a new tab and a reopened app (localStorage, decision 192), and Keluar ends the
// session. Every name and number is invented.
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { catatRagu, daftarRagu, PESAN_KELUAR_RAGU } from "../src/data/ragu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG } from "./bantu.ts";

function pasang(a: AdapterPalsu) {
  return render(
    <MemoryRouter initialEntries={["/kasir"]}>
      <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>
    </MemoryRouter>,
  );
}

async function masuk() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("kasir@contoh.test", "sandi123");
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  return a;
}

afterEach(() => vi.useRealTimers());

describe("the screen lock", () => {
  it("locks after the store's idle minutes (5), keeps the cart, lets no F9 through, and opens with the user's own password", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const a = await masuk();
    pasang(a);
    const cari = await screen.findByRole("textbox", { name: "Cari barang" });
    await u.type(cari, "lem");
    await screen.findByRole("listbox", { name: "Hasil cari" });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1));
    // 4 minutes idle: still open
    await act(async () => { vi.advanceTimersByTime(4 * 60_000); });
    expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull();
    // past 5 minutes: locked, the cart is still there underneath
    await act(async () => { vi.advanceTimersByTime(61_000 + 5_000); });
    const kunci = await screen.findByRole("dialog", { name: "Layar terkunci" });
    expect(kunci.textContent).toContain("Sari Kasir");
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    // F9 does not save while locked
    await u.keyboard("{F9}");
    expect(a.log.some((x) => x.aksi === "simpan_nota")).toBe(false);
    // a wrong password keeps it locked
    await u.type(screen.getByLabelText("Sandi"), "salah{Enter}");
    expect(await screen.findByText("Email atau sandi salah")).toBeTruthy();
    await u.clear(screen.getByLabelText("Sandi"));
    await u.type(screen.getByLabelText("Sandi"), "sandi123{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull());
    expect(screen.getAllByTestId("baris-keranjang")).toHaveLength(1);
    expect(localStorage.getItem("pos:terkunci")).toBeNull();
  });

  it("a reload stays locked; Keluar ends the session and shows the sign-in screen", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    localStorage.setItem("pos:terkunci", "uid-kasir-1");
    pasang(a);
    const kunci = await screen.findByRole("dialog", { name: "Layar terkunci" });
    await u.click(within(kunci).getByRole("button", { name: "Keluar" }));
    expect(await screen.findByRole("form", { name: "Masuk" })).toBeTruthy();
    // signing out opens no lock (another tab of this user stays locked); signing in with the password does
    expect(localStorage.getItem("pos:terkunci")).toBe("uid-kasir-1");
    await u.type(screen.getByLabelText("Email"), "kasir@contoh.test");
    await u.type(screen.getByLabelText("Sandi"), "sandi123");
    await u.click(screen.getByRole("button", { name: "Masuk" }));
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull();
    expect(localStorage.getItem("pos:terkunci")).toBeNull();
  });

  // [rev 3.56] The lock screen's Keluar is how another cashier takes the till over. With a sale of the signed-in user in
  // doubt it asks first, as the Keluar of the top bar does; the screen stays locked, so the check itself needs the password.
  it("Keluar while a sale of this user is in doubt asks first; Batal stays locked and signed in; Keluar saja signs out and keeps the record", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    localStorage.setItem("pos:terkunci", "uid-kasir-1");
    const ragu = { aksi: "simpan_nota" as const, toko: CV, tokos: [CV], kunci: kunciBaru(), muatan: { versi: 1 }, baris: 1, total: 95_000, waktu: SEKARANG.toISOString() };
    expect(catatRagu("uid-kasir-1", ragu)).toBe(false);   // false = no record of this key was there before
    pasang(a);
    const kunci = await screen.findByRole("dialog", { name: "Layar terkunci" });
    await u.click(within(kunci).getByRole("button", { name: "Keluar" }));
    expect(kunci.textContent).toContain(PESAN_KELUAR_RAGU);
    expect(kunci.textContent).toContain("Buka kunci dengan sandi untuk memeriksanya di Kasir.");
    expect(a.penggunaKini()).toBe("uid-kasir-1");
    expect(within(kunci).queryByRole("button", { name: "Keluar" })).toBeNull();
    await u.click(within(kunci).getByRole("button", { name: "Batal" }));
    expect(kunci.textContent).not.toContain(PESAN_KELUAR_RAGU);
    expect(a.penggunaKini()).toBe("uid-kasir-1");
    expect(screen.getByRole("dialog", { name: "Layar terkunci" })).toBeTruthy();
    await u.click(within(kunci).getByRole("button", { name: "Keluar" }));
    await u.click(within(kunci).getByRole("button", { name: "Keluar saja" }));
    expect(await screen.findByRole("form", { name: "Masuk" })).toBeTruthy();
    expect(a.penggunaKini()).toBeNull();
    expect(daftarRagu("uid-kasir-1").map((r) => r.kunci)).toEqual([ragu.kunci]);
  });

  it("[rev 3.56] Keluar on the lock screen without a sale in doubt signs out at once, also when ANOTHER user has one", async () => {
    const u = userEvent.setup();
    const a = await masuk();
    localStorage.setItem("pos:terkunci", "uid-kasir-1");
    catatRagu("uid-lain-9", { aksi: "simpan_nota", toko: CV, tokos: [CV], kunci: kunciBaru(), muatan: { versi: 1 }, baris: 1, total: 1_000, waktu: SEKARANG.toISOString() });
    pasang(a);
    const kunci = await screen.findByRole("dialog", { name: "Layar terkunci" });
    await u.click(within(kunci).getByRole("button", { name: "Keluar" }));
    expect(await screen.findByRole("form", { name: "Masuk" })).toBeTruthy();
  });

  // [rev 3.7] (decision 192) The lock is kept where the signed-in session is kept: shared by every tab and
  // window and outliving them, so a new tab or reopening the app is no way around it.
  it("a new tab or a reopened app is locked when the screen was locked in another tab", async () => {
    const a = await masuk();
    localStorage.setItem("pos:terkunci", "uid-kasir-1");
    pasang(a);
    expect(await screen.findByRole("dialog", { name: "Layar terkunci" })).toBeTruthy();
  });

  it("a reopened app is locked when the user's last activity is older than the idle minutes; a recent one is not", async () => {
    const a = await masuk();
    localStorage.setItem("pos:aktif", JSON.stringify({ uid: "uid-kasir-1", waktu: Date.now() - 6 * 60_000 }));
    const r = pasang(a);
    expect(await screen.findByRole("dialog", { name: "Layar terkunci" })).toBeTruthy();
    r.unmount();
    // another device (or this one, later): nothing of the lock above is on record. [rev 3.56] The screen that opened locked wrote
    // its lock, also as this tab's own note, so both storages are emptied (kunci-tidur.test.tsx has the reload that stays locked)
    localStorage.clear(); sessionStorage.clear();
    localStorage.setItem("pos:aktif", JSON.stringify({ uid: "uid-kasir-1", waktu: Date.now() - 60_000 }));
    pasang(a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull();
  });

  it("every open tab locks and opens together (the storage event)", async () => {
    const a = await masuk();
    pasang(a);
    await screen.findByRole("textbox", { name: "Cari barang" });
    expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull();
    act(() => {
      localStorage.setItem("pos:terkunci", "uid-kasir-1");
      window.dispatchEvent(new StorageEvent("storage", { key: "pos:terkunci", newValue: "uid-kasir-1" }));
    });
    expect(await screen.findByRole("dialog", { name: "Layar terkunci" })).toBeTruthy();
    act(() => {
      localStorage.removeItem("pos:terkunci");
      window.dispatchEvent(new StorageEvent("storage", { key: "pos:terkunci", newValue: null }));
    });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Layar terkunci" })).toBeNull());
  });
});
