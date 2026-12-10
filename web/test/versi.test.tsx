// The "new version waiting" banner and the version line (the service worker itself cannot run in jsdom: see data/versi.ts, main.tsx).
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { aturMuatUlang, aturPembaru, jagaPembaruan, muatUlangSekarang, setelUlangVersi, tandaiVersiBaru, teksVersi, versiMengambilAlih } from "../src/data/versi.ts";
import { BannerVersi } from "../src/komponen/BannerVersi.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { palsuMasuk } from "./bantu.ts";

const tahan = vi.hoisted(() => ({ nilai: false }));
vi.mock("../src/komponen/niat.ts", async (asli) => ({ ...(await asli<typeof import("../src/komponen/niat.ts")>()), useAdaNiatTerbuka: () => tahan.nilai }));

afterEach(() => { setelUlangVersi(); tahan.nilai = false; vi.useRealTimers(); });

describe("BannerVersi", () => {
  it("is not there until a new version waits; then it says so, never reloads by itself, and the button calls the update with reload", async () => {
    const u = userEvent.setup();
    const pembaru = vi.fn(async () => {});
    aturPembaru(pembaru);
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
    render(<BannerVersi />);
    // this tab saw the waiting version, but another tab took it into use: no reload by itself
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
