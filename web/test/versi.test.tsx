// The "new version waiting" banner and the version line (the service worker itself cannot run in jsdom: see data/versi.ts, main.tsx).
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { aturMuatUlang, aturPembaru, aturPenahan, jagaPembaruan, muatUlangSekarang, setelUlangVersi, tandaiVersiBaru, teksVersi, TUNGGU_AMBIL_ALIH_MS, versiMengambilAlih } from "../src/data/versi.ts";
import { BannerVersi } from "../src/komponen/BannerVersi.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { palsuMasuk } from "./bantu.ts";

const tahan = vi.hoisted(() => ({ nilai: false }));
vi.mock("../src/komponen/niat.ts", async (asli) => ({ ...(await asli<typeof import("../src/komponen/niat.ts")>()), useAdaNiatTerbuka: () => tahan.nilai }));

afterEach(() => { setelUlangVersi(); tahan.nilai = false; vi.useRealTimers(); vi.restoreAllMocks(); });

/** The cashier has used this page (a key reached it): from then on only the banner's button reloads. */
const pakai = () => { window.dispatchEvent(new Event("keydown")); };
/** A new page load in the same tab: the module's state starts over, the tab's session storage stays. */
const muatHalamanLagi = () => {
  const ingat = sessionStorage.getItem("pos:versi:otomatis");
  setelUlangVersi();
  if (ingat !== null) sessionStorage.setItem("pos:versi:otomatis", ingat);
};

describe("BannerVersi", () => {
  it("on a page in use: not there until a new version waits; then it says so, never reloads by itself, and the button calls the update with reload", async () => {
    const u = userEvent.setup();
    const pembaru = vi.fn(async () => {});
    aturPembaru(pembaru);
    pakai();
    render(<BannerVersi />);
    expect(screen.queryByText("Versi baru tersedia.")).toBeNull();
    act(() => tandaiVersiBaru());
    expect(screen.getByText("Versi baru tersedia.")).toBeTruthy();
    expect(screen.getByTestId("banner-versi").className).toContain("jangan-cetak");
    expect(pembaru).not.toHaveBeenCalled();
    await u.click(screen.getByRole("button", { name: "Muat ulang sekarang" }));
    expect(pembaru).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("while a send is in doubt or a form is frozen the button is off and says why", async () => {
    const u = userEvent.setup();
    const pembaru = vi.fn(async () => {});
    aturPembaru(pembaru);
    pakai();
    tahan.nilai = true;
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    const t = screen.getByRole("button", { name: "Muat ulang sekarang" }) as HTMLButtonElement;
    expect(t.disabled).toBe(true);
    expect(screen.getByText("Selesaikan pengiriman yang belum pasti dulu.")).toBeTruthy();
    await u.click(t);
    expect(pembaru).not.toHaveBeenCalled();
  });
});

describe("BannerVersi: the cart and the other tabs", () => {
  it("while the cart holds lines the button is off (a reload empties the cart) and says what to do", () => {
    aturPembaru(vi.fn(async () => {}));
    pakai();
    render(<BannerVersi barisKeranjang={2} />);
    act(() => tandaiVersiBaru());
    expect((screen.getByRole("button", { name: "Muat ulang sekarang" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Selesaikan atau tahan nota ini dulu.")).toBeTruthy();
  });

  it("a tab reloads only when ITS button was pressed; another tab shows a notice and reloads on its own button", async () => {
    const u = userEvent.setup();
    const muat = vi.fn();
    aturMuatUlang(muat);
    aturPembaru(vi.fn(async () => {}));
    pakai();
    render(<BannerVersi />);
    // this tab (in use) saw the waiting version, but another tab took it into use: no reload by itself
    act(() => tandaiVersiBaru());
    act(() => versiMengambilAlih());
    expect(muat).not.toHaveBeenCalled();
    expect(screen.getByText("Versi baru sudah dipasang di tab lain. Muat ulang tab ini bila sudah selesai.")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Muat ulang sekarang" }));
    expect(muat).toHaveBeenCalledTimes(1);
  });

  it("the tab whose button was pressed reloads when the new version takes over", () => {
    const muat = vi.fn();
    aturMuatUlang(muat);
    aturPembaru(vi.fn(async () => {}));
    pakai();
    act(() => tandaiVersiBaru());
    muatUlangSekarang();
    expect(muat).not.toHaveBeenCalled();
    versiMengambilAlih();
    expect(muat).toHaveBeenCalledTimes(1);
  });

  it("the notice from another tab is still off while a send is in doubt", () => {
    tahan.nilai = true;
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    act(() => versiMengambilAlih());
    expect((screen.getByRole("button", { name: "Muat ulang sekarang" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("[rev 3.40] a page nobody has used takes the new version by itself", () => {
  it("asks the waiting version to take over, and reloads when it has", () => {
    const pembaru = vi.fn(async () => {});
    const muat = vi.fn();
    aturPembaru(pembaru);
    aturMuatUlang(muat);
    tandaiVersiBaru();
    expect(pembaru).toHaveBeenCalledExactlyOnceWith(true);
    expect(muat).not.toHaveBeenCalled();   // not before the new version is in control
    tandaiVersiBaru();                     // the registration reports the same waiting version twice (installed + waiting)
    expect(pembaru).toHaveBeenCalledTimes(1);
    versiMengambilAlih();
    expect(muat).toHaveBeenCalledTimes(1);
    versiMengambilAlih();                  // and its take-over twice
    expect(muat).toHaveBeenCalledTimes(1);
  });

  it.each(["keydown", "pointerdown", "mousedown", "touchstart", "click", "input", "change", "paste", "drop"])("a page that got a %s is in use: only the banner, nothing by itself", (nama) => {
    const pembaru = vi.fn(async () => {});
    const muat = vi.fn();
    aturPembaru(pembaru);
    aturMuatUlang(muat);
    const kotak = document.body.appendChild(document.createElement("input"));
    kotak.dispatchEvent(new Event(nama, { bubbles: true }));
    kotak.remove();
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    expect(pembaru).not.toHaveBeenCalled();
    expect(screen.getByText("Versi baru tersedia.")).toBeTruthy();
    act(() => versiMengambilAlih());       // another tab took it: still no reload here
    expect(muat).not.toHaveBeenCalled();
  });

  it("a key that lands while the new version is taking over cancels the reload; the banner stays (no word of another tab) and its button reloads at once", async () => {
    const u = userEvent.setup();
    const pembaru = vi.fn(async () => {});
    const muat = vi.fn();
    aturPembaru(pembaru);
    aturMuatUlang(muat);
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    expect(pembaru).toHaveBeenCalledTimes(1);
    pakai();                               // the cashier starts typing before the worker has switched
    act(() => versiMengambilAlih());
    act(() => versiMengambilAlih());       // reported twice by the registration
    expect(muat).not.toHaveBeenCalled();
    expect(screen.getByText("Versi baru tersedia.")).toBeTruthy();
    expect(screen.queryByText(/tab lain/)).toBeNull();
    await u.click(screen.getByRole("button", { name: "Muat ulang sekarang" }));
    expect(muat).toHaveBeenCalledTimes(1);   // a plain reload: the new version is already in use, nothing more to ask
    expect(pembaru).toHaveBeenCalledTimes(1);
  });

  it("the button, too: a scan that lands between the press and the take-over is not thrown away by a reload", () => {
    const pembaru = vi.fn(async () => {});
    const muat = vi.fn();
    aturPembaru(pembaru);
    aturMuatUlang(muat);
    pakai();
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    act(() => muatUlangSekarang());
    pakai();                               // half a second later a barcode is scanned
    act(() => versiMengambilAlih());
    expect(muat).not.toHaveBeenCalled();
    expect(screen.getByText("Versi baru tersedia.")).toBeTruthy();
    act(() => muatUlangSekarang());        // pressed again when ready: reloads at once
    expect(muat).toHaveBeenCalledTimes(1);
    expect(pembaru).toHaveBeenCalledTimes(1);
  });

  it("not while a send is in doubt or a form is frozen, neither when asking nor at the take-over", () => {
    const pembaru = vi.fn(async () => {});
    const muat = vi.fn();
    let beku = true;
    aturPembaru(pembaru);
    aturMuatUlang(muat);
    aturPenahan(() => beku);
    tandaiVersiBaru();
    expect(pembaru).not.toHaveBeenCalled();
    // asked while nothing was open, an intent opens before the take-over: no reload
    muatHalamanLagi();
    beku = false;
    aturPembaru(pembaru);
    aturMuatUlang(muat);
    aturPenahan(() => beku);
    tandaiVersiBaru();
    expect(pembaru).toHaveBeenCalledTimes(1);
    beku = true;
    versiMengambilAlih();
    expect(muat).not.toHaveBeenCalled();
  });

  it("at most once a minute per tab: a worker that keeps reporting a waiting version cannot make the page reload in a loop", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-12T02:00:00Z"));
    const pembaru = vi.fn(async () => {});
    const muat = vi.fn();
    const halamanBaru = () => { muatHalamanLagi(); aturPembaru(pembaru); aturMuatUlang(muat); };
    halamanBaru();
    tandaiVersiBaru();
    versiMengambilAlih();
    expect(muat).toHaveBeenCalledTimes(1);
    halamanBaru();                          // the reloaded page, 5 seconds later, is told again that a version waits
    vi.setSystemTime(new Date("2026-12-12T02:00:05Z"));
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    expect(pembaru).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Muat ulang sekarang" })).toBeTruthy();   // the button remains
    halamanBaru();                          // more than a minute later it may again
    vi.setSystemTime(new Date("2026-12-12T02:01:06Z"));
    tandaiVersiBaru();
    expect(pembaru).toHaveBeenCalledTimes(2);
  });

  it("without session storage (no guard against a loop) or before the registration handed over its update function: only the banner", () => {
    const pembaru = vi.fn(async () => {});
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    aturPembaru(pembaru);
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    expect(pembaru).not.toHaveBeenCalled();
    expect(screen.getByText("Versi baru tersedia.")).toBeTruthy();
    vi.restoreAllMocks();
    muatHalamanLagi();
    act(() => tandaiVersiBaru());           // no update function set
    expect(screen.getByText("Versi baru tersedia.")).toBeTruthy();
    expect(sessionStorage.getItem("pos:versi:otomatis")).toBeNull();   // and no automatic take-over was noted
  });
});

describe("[rev 3.40] a take-over that is never reported (a page its worker does not control) still ends in a reload", () => {
  it("the button: 3 seconds after the press the tab reloads anyway, once", () => {
    vi.useFakeTimers();
    const muat = vi.fn();
    aturPembaru(vi.fn(async () => {}));
    aturMuatUlang(muat);
    pakai();
    tandaiVersiBaru();
    muatUlangSekarang();
    vi.advanceTimersByTime(TUNGGU_AMBIL_ALIH_MS - 1);
    expect(muat).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(muat).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(muat).toHaveBeenCalledTimes(1);
  });

  it("the button: a reported take-over reloads at once and the fallback then does nothing; pressing twice does not reload twice", () => {
    vi.useFakeTimers();
    const muat = vi.fn();
    aturPembaru(vi.fn(async () => {}));
    aturMuatUlang(muat);
    pakai();
    tandaiVersiBaru();
    muatUlangSekarang();
    vi.advanceTimersByTime(500);
    versiMengambilAlih();
    expect(muat).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(muat).toHaveBeenCalledTimes(1);
    muatHalamanLagi();
    aturPembaru(vi.fn(async () => {}));
    aturMuatUlang(muat);
    pakai();
    tandaiVersiBaru();
    muatUlangSekarang();
    vi.advanceTimersByTime(1000);
    muatUlangSekarang();                     // pressed again: the 3 seconds start over
    vi.advanceTimersByTime(TUNGGU_AMBIL_ALIH_MS - 1);
    expect(muat).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(muat).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(muat).toHaveBeenCalledTimes(2);
  });

  it("the button: if the cashier types or taps after the press, the fallback does not reload; the banner stays and its button asks again", () => {
    vi.useFakeTimers();
    const pembaru = vi.fn(async () => {});
    const muat = vi.fn();
    aturPembaru(pembaru);
    aturMuatUlang(muat);
    pakai();
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    act(() => muatUlangSekarang());
    pakai();                                 // a scan lands a second later
    act(() => { vi.advanceTimersByTime(TUNGGU_AMBIL_ALIH_MS); });
    expect(muat).not.toHaveBeenCalled();
    expect(screen.getByText("Versi baru tersedia.")).toBeTruthy();
    expect(screen.queryByText(/tab lain/)).toBeNull();   // nobody knows whether the new version is in use: no such claim
    act(() => muatUlangSekarang());          // pressed again when ready
    expect(pembaru).toHaveBeenCalledTimes(2);
    act(() => { vi.advanceTimersByTime(TUNGGU_AMBIL_ALIH_MS); });
    expect(muat).toHaveBeenCalledTimes(1);
  });

  it("a take-over reported only after the fallback gave up: the tab that asked keeps its own wording (no word of another tab) and its button is then a plain reload", () => {
    vi.useFakeTimers();
    const pembaru = vi.fn(async () => {});
    const muat = vi.fn();
    aturPembaru(pembaru);
    aturMuatUlang(muat);
    pakai();
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    act(() => muatUlangSekarang());
    pakai();                                 // a scan lands a second later
    act(() => { vi.advanceTimersByTime(TUNGGU_AMBIL_ALIH_MS); });
    act(() => versiMengambilAlih());         // a slow worker reports only now
    expect(muat).not.toHaveBeenCalled();
    expect(screen.getByText("Versi baru tersedia.")).toBeTruthy();
    expect(screen.queryByText(/tab lain/)).toBeNull();
    act(() => muatUlangSekarang());
    expect(muat).toHaveBeenCalledTimes(1);   // at once: the new version is already in use
    expect(pembaru).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["a mouse click", (t: HTMLElement) => { fireEvent.pointerDown(t); fireEvent.mouseDown(t); fireEvent.pointerUp(t); fireEvent.mouseUp(t); fireEvent.click(t); }],
    ["a tap", (t: HTMLElement) => { fireEvent.pointerDown(t); fireEvent.touchStart(t); fireEvent.pointerUp(t); fireEvent.touchEnd(t); fireEvent.mouseDown(t); fireEvent.mouseUp(t); fireEvent.click(t); }],
    ["Enter on the button", (t: HTMLElement) => { fireEvent.keyDown(t, { key: "Enter" }); fireEvent.click(t); fireEvent.keyUp(t, { key: "Enter" }); }],
  ])("the press itself (%s) does not count as use after the press: the fallback still reloads", (_nama, tekan) => {
    vi.useFakeTimers();
    const muat = vi.fn();
    aturPembaru(vi.fn(async () => {}));
    aturMuatUlang(muat);
    pakai();
    render(<BannerVersi />);
    act(() => tandaiVersiBaru());
    act(() => tekan(screen.getByRole("button", { name: "Muat ulang sekarang" })));
    act(() => { vi.advanceTimersByTime(TUNGGU_AMBIL_ALIH_MS); });
    expect(muat).toHaveBeenCalledTimes(1);
  });

  it("the unused page: reloads after 3 seconds; not if it was used meanwhile, and not while a send is in doubt", () => {
    vi.useFakeTimers();
    const muat = vi.fn();
    const halamanBaru = () => { setelUlangVersi(); aturPembaru(vi.fn(async () => {})); aturMuatUlang(muat); };
    halamanBaru();
    tandaiVersiBaru();
    vi.advanceTimersByTime(TUNGGU_AMBIL_ALIH_MS);
    expect(muat).toHaveBeenCalledTimes(1);
    halamanBaru();
    tandaiVersiBaru();
    pakai();
    vi.advanceTimersByTime(TUNGGU_AMBIL_ALIH_MS);
    expect(muat).toHaveBeenCalledTimes(1);
    let beku = false;
    halamanBaru();
    aturPenahan(() => beku);
    tandaiVersiBaru();
    beku = true;
    vi.advanceTimersByTime(TUNGGU_AMBIL_ALIH_MS);
    expect(muat).toHaveBeenCalledTimes(1);
  });
});

describe("[rev 3.40] what the automatic take-over relies on", () => {
  const sumber = import.meta.glob("../src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

  it("no code of the app is loaded lazily: a tab in use keeps running its old code under the newer worker, and an old lazy chunk would be gone from cache and server", () => {
    // a dynamic import("...") of a module (a type-only `typeof import("...")` loads nothing), or React's lazy(() => ...)
    const malas = Object.entries(sumber).filter(([, isi]) => /(?<!typeof\s)\bimport\s*\(\s*["'`]|\blazy\s*\(\s*(\(|async|function)/.test(isi)).map(([berkas]) => berkas);
    expect(malas).toEqual([]);
  });

  it("main.tsx hands the registration's update function and the open-intent check to versi.ts", () => {
    const main = sumber["../src/main.tsx"] ?? "";
    expect(main).toContain("aturPembaru(updateSW);");
    expect(main).toContain("aturPenahan(adaNiatTerbuka);");
    expect(main).toMatch(/onNeedRefresh\(\) \{ tandaiVersiBaru\(\); \}/);
    expect(main).toMatch(/onNeedReload\(\) \{ versiMengambilAlih\(\); \}/);
  });
});

describe("the version line", () => {
  it("shows under the side menu of the signed-in shell", async () => {
    const a = await palsuMasuk("kasir@contoh.test");
    render(<MemoryRouter initialEntries={["/riwayat"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
    const t = await screen.findByTestId("teks-versi");
    expect(t.textContent).toBe(teksVersi());
    expect(t.textContent).toMatch(/^Versi \S+/);
    await waitFor(() => expect(screen.queryByTestId("banner-versi")).toBeNull());
  });
  it("is not on the sign-in page", async () => {
    const { AdapterPalsu } = await import("../src/data/palsu.ts");
    render(<MemoryRouter initialEntries={["/"]}><PenyediaApp adapter={new AdapterPalsu()} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
    await screen.findByLabelText("Email");
    expect(screen.queryByTestId("teks-versi")).toBeNull();
  });
});

describe("jagaPembaruan (the periodic check)", () => {
  it("asks for the worker file past every cache every 30 minutes and when the tab is shown again, updates on a 200, not while installing", async () => {
    vi.useFakeTimers();
    const fetchPalsu = vi.fn(async () => ({ status: 200 }) as Response);
    vi.stubGlobal("fetch", fetchPalsu);
    const r = { installing: null, update: vi.fn(async () => {}) } as unknown as ServiceWorkerRegistration;
    const henti = jagaPembaruan("/sw.js", r);
    await vi.advanceTimersByTimeAsync(29 * 60 * 1000);
    expect(fetchPalsu).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60 * 1000);
    expect(fetchPalsu).toHaveBeenCalledWith("/sw.js", { cache: "no-store" });
    expect(r.update).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(r.update).toHaveBeenCalledTimes(2);
    (r as { installing: unknown }).installing = {};
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
    expect(r.update).toHaveBeenCalledTimes(2);
    (r as { installing: unknown }).installing = null;
    fetchPalsu.mockResolvedValueOnce({ status: 503 } as Response);
    await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
    expect(r.update).toHaveBeenCalledTimes(2);   // not a 200: no update
    henti();
    vi.unstubAllGlobals();
  });
});
