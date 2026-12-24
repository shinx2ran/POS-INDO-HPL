// [rev 3.56] The count-link phone page (4.9) on a phone whose clock is known to be more than 2 minutes wrong: a red box says so and nothing
// new can be typed in the list; what was typed before stays, and is sent with the times it had. `ke(n)` puts the server's clock n minutes
// after the start; `geser` is how far the phone's clock is ahead of it; the phone's monotonic clock runs with the server's clock and stands
// still while the phone sleeps (`tidur`). Fake backend only; every name is invented.
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bacaSimpanan, kunciSimpanan, type MasukanKirimTautan, pengaturanHitung, pesanJamSalah, ukurBedaJam } from "../src/data/hitung.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { KODE_HITUNG_PALSU } from "../src/data/palsu-hitung.ts";
import { Hitung } from "../src/hal/Hitung.tsx";
import { SEKARANG } from "./bantu.ts";

const HPL = "HPL Putih Doff 0,8mm";
const LEM = "Lem Kuning 1 kg";
const MENIT = 60_000;
let server = 0;
let geser = 0;
let tidur = 0;
const ke = (menit: number) => {
  server = SEKARANG.getTime() + menit * MENIT;
  vi.setSystemTime(server + geser);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  geser = 0;
  tidur = 0;
  ke(0);
  vi.spyOn(performance, "now").mockImplementation(() => 5_000 + server - SEKARANG.getTime() - tidur);
  pengaturanHitung.jeda = [1, 1, 1];
  pengaturanHitung.acak = () => 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type U = ReturnType<typeof userEvent.setup>;
const adapter = () => new AdapterPalsu({ sekarang: () => new Date(server) });
const elemen = (a: AdapterPalsu) => <MemoryRouter initialEntries={[`/hitung#k=${KODE_HITUNG_PALSU}`]}><Hitung adapter={a} /></MemoryRouter>;
const halaman = (a: AdapterPalsu) => render(elemen(a));
const jumlah = (nama: string) => screen.findByLabelText<HTMLInputElement>(`Jumlah ${nama}`);
const kirim = async (u: U) => {
  await u.click(screen.getByRole("button", { name: /Periksa dan kirim/ }));
  await u.click(await screen.findByRole("button", { name: /Kirim hitungan/ }));
  await screen.findByRole("heading", { name: "Hitungan terkirim" });
};
const rekam = (a: AdapterPalsu) => {
  const p: MasukanKirimTautan[] = [];
  const asli = a.kirimTautanHitung.bind(a);
  vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
    p.push(structuredClone(m));
    return asli(m);
  });
  return p;
};
/** Each row as the server stores it: the quantity and its count time, in minutes after the start (server clock). */
const diterima = (a: AdapterPalsu) => a.hitung.barisTerima.map((b) => [b.qty, (Date.parse(b.diketik_pada) - SEKARANG.getTime()) / MENIT]);
const simpanan = () => bacaSimpanan(KODE_HITUNG_PALSU);
const teksKotak = (beda: string) =>
  `Jam ponsel ini berbeda ${beda} dari jam server. Setel tanggal dan waktu ponsel ke otomatis, lalu muat ulang halaman ini. Sebelum itu hitungan tidak bisa diketik.`;
const kotakJam = () => screen.queryByText(/^Jam ponsel ini berbeda/);
const semuaKotak = () => [...screen.getByRole("list", { name: "Daftar barang" }).querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select")];
/** The next open of `a` answers as an open that measures nothing: no server time in it, or an answer that took over 2 minutes. */
const tanpaUkuran = (a: AdapterPalsu, cara: "tanpa waktu server" | "jawaban lambat") => {
  const asli = a.bukaTautanHitung.bind(a);
  vi.spyOn(a, "bukaTautanHitung").mockImplementationOnce(async (k, x) => {
    const h = await asli(k, x);
    if (cara === "tanpa waktu server") delete h.waktu_server;
    else ke((server - SEKARANG.getTime()) / MENIT + 3);
    return h;
  });
};

describe("a phone whose clock is known to be more than 2 minutes wrong takes no new count", () => {
  it("60 minutes slow, then a sleep the page was not told of: the box, nothing can be typed, nothing is kept or sent", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    geser = -60 * MENIT;
    ke(0);
    halaman(a);
    await jumlah(HPL);
    expect(screen.getByRole("alert").textContent).toBe(teksKotak("sekitar 60 menit"));
    ke(5);
    tidur = 60 * MENIT;
    ke(70);
    await u.type(await jumlah(HPL), "7");
    expect((await jumlah(HPL)).value).toBe("");
    expect(semuaKotak().length).toBeGreaterThan(3);
    expect(semuaKotak().filter((x) => !x.disabled)).toEqual([]);
    expect(semuaKotak().some((x) => x.tagName === "SELECT")).toBe(true);
    expect(simpanan().isian).toEqual([]);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Periksa dan kirim (0 barang)" }).disabled).toBe(true);
    expect(p).toEqual([]);
  });

  it("10 minutes slow, the hidden event only after a sleep of 45 minutes: still blocked", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -10 * MENIT;
    ke(0);
    halaman(a);
    await jumlah(HPL);
    tidur = 45 * MENIT;
    ke(50);
    for (const k of ["hidden", "visible"] as const) {
      vi.spyOn(document, "visibilityState", "get").mockReturnValue(k);
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    }
    ke(60);
    await u.type(await jumlah(HPL), "7");
    expect((await jumlah(HPL)).value).toBe("");
    expect(screen.getByRole("alert").textContent).toBe(teksKotak("sekitar 10 menit"));
    expect(simpanan().isian).toEqual([]);
  });

  it("60 minutes slow, corrected while the page's next open is on its way: nothing was typed before it, so the count after it has its true time", async () => {
    const u = userEvent.setup();
    const a = adapter();
    geser = -60 * MENIT;
    ke(0);
    const h = halaman(a);
    await u.type(await jumlah(LEM), "2");
    expect((await jumlah(LEM)).value).toBe("");
    expect(kotakJam()).not.toBeNull();
    h.unmount();
    ke(30);
    const asli = a.bukaTautanHitung.bind(a);
    vi.spyOn(a, "bukaTautanHitung").mockImplementationOnce(async (k, x) => {
      const r = await asli(k, x);
      geser = 0;
      ke(30.05);
      return r;
    });
    halaman(a);
    await jumlah(HPL);
    expect(kotakJam()).toBeNull();                              // this open measured nothing, and the page is new
    ke(40);
    await u.type(await jumlah(HPL), "10");
    ke(110);
    await kirim(u);
    expect(diterima(a)).toEqual([["10", 40]]);
  });

  it.each([[-90], [90]])("%s seconds off: no box, the count is typed and sent as always", async (detik) => {
    const u = userEvent.setup();
    const a = adapter();
    const p = rekam(a);
    geser = detik * 1000;
    ke(0);
    halaman(a);
    await jumlah(HPL);
    ke(10);
    await u.type(await jumlah(HPL), "7");
    expect(kotakJam()).toBeNull();
    expect(semuaKotak().filter((x) => x.disabled)).toEqual([]);
    ke(20);
    await kirim(u);
    expect(p[0]!.selisih_jam_ms).toBe(-detik * 1000);
    expect(diterima(a)).toEqual([["7", 10 + detik / 60]]);
  });

  it("the clock right again and the page loaded again: the box is gone, the kept rows are there and go with the times they had", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const h = halaman(a);
    await jumlah(HPL);
    ke(5);
    await u.type(await jumlah(HPL), "7");
    const sebelum = localStorage.getItem(kunciSimpanan(KODE_HITUNG_PALSU));
    h.unmount();
    geser = -60 * MENIT;
    ke(20);
    const h2 = halaman(a);
    const k = await jumlah(HPL);
    expect(kotakJam()).not.toBeNull();
    expect([k.value, k.disabled]).toEqual(["7", true]);
    await u.type(k, "9");
    expect(k.value).toBe("7");
    expect(localStorage.getItem(kunciSimpanan(KODE_HITUNG_PALSU))).toBe(sebelum);
    h2.unmount();
    geser = 0;
    ke(30);
    halaman(a);
    expect((await jumlah(HPL)).value).toBe("7");
    expect(kotakJam()).toBeNull();
    await u.type(await jumlah(LEM), "2");
    ke(40);
    await kirim(u);
    expect(diterima(a)).toEqual([["7", 5], ["2", 30]]);
  });

  it("rows typed before can still be sent while the box is up, with the times they had", async () => {
    const u = userEvent.setup();
    const a = adapter();
    const h = halaman(a);
    await jumlah(HPL);
    ke(5);
    await u.type(await jumlah(HPL), "7");
    h.unmount();
    geser = -60 * MENIT;
    ke(20);
    halaman(a);
    await jumlah(HPL);
    expect(kotakJam()).not.toBeNull();
    await u.click(screen.getByRole("button", { name: "Periksa dan kirim (1 barang)" }));
    await screen.findByRole("heading", { name: "Periksa hitungan" });
    expect(kotakJam()).not.toBeNull();
    await u.click(screen.getByRole("button", { name: "Kirim hitungan (1 baris)" }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(diterima(a)).toEqual([["7", 5]]);
  });

  it.each([[-3], [3]])("%s days off (more than the send could carry): the box says over 2 hours", async (hari) => {
    const u = userEvent.setup();
    const a = adapter();
    geser = hari * 24 * 60 * MENIT;
    ke(0);
    halaman(a);
    await u.type(await jumlah(HPL), "7");
    expect(screen.getByRole("alert").textContent).toBe(teksKotak("lebih dari 2 jam"));
    expect((await jumlah(HPL)).value).toBe("");
  });
});

describe("only an open that measured the clock sets or clears the box", () => {
  // the page opens the link again when it is given another adapter: the same page, a second open
  it.each(["tanpa waktu server", "jawaban lambat"] as const)("an open that measures nothing (%s) neither blocks nor unblocks", async (cara) => {
    const u = userEvent.setup();
    const benar = adapter();
    const h = halaman(benar);
    await jumlah(HPL);
    const bukaLagi = async (sebelumBuka?: (a: AdapterPalsu) => void) => {
      const a = adapter();
      sebelumBuka?.(a);
      const buka = vi.spyOn(a, "bukaTautanHitung");
      h.rerender(elemen(a));
      await vi.waitFor(() => expect(buka).toHaveBeenCalled());
      await jumlah(HPL);
    };
    geser = -60 * MENIT;
    ke(10);
    await bukaLagi((a) => tanpaUkuran(a, cara));
    expect(kotakJam()).toBeNull();                              // measured nothing: not blocked
    expect((await jumlah(HPL)).disabled).toBe(false);
    ke(20);
    await bukaLagi();
    expect(kotakJam()).not.toBeNull();                          // measured 60 minutes: blocked
    geser = 0;
    ke(30);
    await bukaLagi((a) => tanpaUkuran(a, cara));
    expect(kotakJam()).not.toBeNull();                          // measured nothing: still blocked
    expect((await jumlah(HPL)).disabled).toBe(true);
    ke(40);
    await bukaLagi();
    expect(kotakJam()).toBeNull();                              // measured 0: free again
    await u.type(await jumlah(HPL), "7");
    expect((await jumlah(HPL)).value).toBe("7");
  });

  it("the raw offset: also beyond 24 hours, nothing when the open measured nothing; the box from over 2 minutes, in whole minutes", () => {
    const t = Date.parse("2026-12-07T03:00:00.000Z");
    const iso = new Date(t).toISOString();
    expect(ukurBedaJam(iso, t - 1000, t)).toBe(0);
    expect(ukurBedaJam(iso, t - 2 * 1440 * MENIT - 1000, t - 2 * 1440 * MENIT)).toBe(2 * 1440 * MENIT);
    expect(ukurBedaJam(iso, t - 120_000, t)).toBe(0);
    expect(ukurBedaJam(iso, t - 120_001, t)).toBeUndefined();
    expect(ukurBedaJam(iso, t + 1, t)).toBeUndefined();
    expect(ukurBedaJam(undefined, t, t)).toBeUndefined();
    expect(ukurBedaJam("bukan waktu", t, t)).toBeUndefined();
    for (const s of [1, -1]) {
      expect(pesanJamSalah(s * 120_000)).toBeNull();
      expect(pesanJamSalah(s * 120_001)).toBe(teksKotak("sekitar 2 menit"));
      expect(pesanJamSalah(s * 10.5 * MENIT)).toBe(teksKotak("sekitar 11 menit"));
      expect(pesanJamSalah(s * 119 * MENIT)).toBe(teksKotak("sekitar 119 menit"));
      expect(pesanJamSalah(s * 120 * MENIT)).toBe(teksKotak("lebih dari 2 jam"));
    }
  });
});
