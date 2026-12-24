// [rev 3.56] useNiat: the two options a screen may ask for. `tutupSetelahOk` closes an intent name from the moment its ok is known (a second
// press sends nothing until `bukaLagi`); `simpanTolak` keeps a refusal that lands after the screen was left. Without them the hook does what
// it did before. A bare instance of the hook is used; every name and number is invented.
import { act, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { adaNiatTerbuka, ambilSelesaiTersimpan, type HasilTulis, type OpsiNiat, useNiat } from "../src/komponen/niat.ts";
import { PenyediaApp, useApp } from "../src/konteks.tsx";
import { CV, palsuMasuk } from "./bantu.ts";

const AKSI = "catat_kas_masuk";
const MUATAN = { versi: 1, jenis: "kas_masuk_lain", jumlah: 5000, catatan: "Uang receh" };
const opsiKirimAsli = pengaturanKirim.opsi;
afterEach(() => { vi.restoreAllMocks(); pengaturanKirim.opsi = opsiKirimAsli; sessionStorage.clear(); });

type Niat = ReturnType<typeof useNiat>;
type Hasil = HasilTulis<Record<string, unknown>>;
async function pasang(opsi: OpsiNiat) {
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
  const a = await palsuMasuk();
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  const h = { niat: null as Niat | null, uid: "", tampil: (_: boolean) => undefined as void };
  function Pemakai() {
    const { saya } = useApp();
    const [tampil, setTampil] = useState(true);
    h.tampil = setTampil;
    h.uid = saya?.uid ?? "";
    return saya && tampil ? <Isi /> : null;
  }
  function Isi() {
    h.niat = useNiat(CV, opsi);
    return null;
  }
  render(<MemoryRouter><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><Pemakai /></PenyediaApp></MemoryRouter>);
  await waitFor(() => expect(h.niat).not.toBeNull());
  return { a, h };
}
const kiriman = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === AKSI);
const kunciUnik = (a: AdapterPalsu) => new Set(kiriman(a).map((l) => l.kunci)).size;
const simpanan = () => Object.keys(sessionStorage).filter((k) => k.startsWith("niat:")).map((k) => JSON.parse(sessionStorage.getItem(k)!) as { selesai?: true; tolak?: true });
async function tutupLaci(a: AdapterPalsu) {
  const s = (await a.sesiKasAktif(CV)).sesi!;
  expect((await a.aksiSekali("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: s.sesiKasId, uang_dihitung: 100_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" })).ok).toBe(true);
}
/** The cash-ins wait for `lepas` before they reach the database. */
function tahan(a: AdapterPalsu) {
  const asli = a.aksiSekali.bind(a);
  const k = { lepas: () => undefined as void, mulai: 0 };
  const t = new Promise<void>((r) => { k.lepas = r; });
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, m) => {
    if (ak === AKSI) { k.mulai++; await t; }
    return asli(ak, toko, kunci, m);
  });
  return k;
}
const SAAT: [string, () => Promise<void>][] = [
  ["in the same tick", () => Promise.resolve()],
  ["one microtask later", async () => { await Promise.resolve(); }],
  ["one macrotask later", () => new Promise((r) => setTimeout(r, 0))],
];

describe("useNiat tutupSetelahOk", () => {
  it.each(SAAT)("a second send %s after the ok sends nothing, whether or not the intent was finished", async (_n, tunggu) => {
    const { a, h } = await pasang({ simpan: "uji", tutupSetelahOk: true });
    let kedua!: Hasil;
    let ketiga!: Hasil;
    await act(async () => {
      const niat = h.niat!;
      const satu = await niat.tulis("masuk", AKSI, MUATAN);
      expect(satu.jenis).toBe("ok");
      expect(niat.tertutup("masuk")).toBe(true);      // already when the caller's code runs
      if (_n !== "in the same tick") await tunggu();
      kedua = await niat.tulis("masuk", AKSI, MUATAN);
      niat.selesai("masuk");
      ketiga = await niat.tulis("masuk", AKSI, MUATAN);
      expect((await niat.ulang("masuk", AKSI)).jenis).toBe("sibuk");
      expect(await niat.periksa("masuk")).toBe("sibuk");
      expect(await niat.jaga(async () => "jalan", "masuk")).toBe("sibuk");
      expect(await niat.jaga(async () => "jalan")).toBe("jalan");            // no name: as before
    });
    expect([kedua.jenis, ketiga.jenis]).toEqual(["sibuk", "sibuk"]);
    expect(kiriman(a)).toHaveLength(1);
    expect(simpanan()).toEqual([]);                                          // nothing is kept for a send that never went
    // another intent name is not closed; this one is sent again, under a new key, only after bukaLagi
    await act(async () => { expect((await h.niat!.tulis("lain", AKSI, MUATAN)).jenis).toBe("ok"); });
    act(() => h.niat!.bukaLagi("masuk"));
    expect(h.niat!.tertutup("masuk")).toBe(false);
    await act(async () => { expect((await h.niat!.tulis("masuk", AKSI, MUATAN)).jenis).toBe("ok"); });
    expect(kunciUnik(a)).toBe(3);
  });

  it("the name is closed before `sibuk` ends: no render shows it free in between", async () => {
    const { h } = await pasang({ tutupSetelahOk: true });
    const terlihat: string[] = [];
    let jalan!: Promise<Hasil>;
    act(() => { jalan = h.niat!.tulis("masuk", AKSI, MUATAN); });
    expect(h.niat!.sibuk).toBe(true);
    await act(async () => {
      let usai = false;
      void jalan.then(() => { usai = true; });
      while (!usai) { terlihat.push(`${h.niat!.sibuk}/${h.niat!.tertutup("masuk")}`); await Promise.resolve(); }
    });
    expect(terlihat).not.toContain("false/false");
    expect([h.niat!.sibuk, h.niat!.tertutup("masuk")]).toEqual([false, true]);
  });

  it("an ok found by Periksa closes the name too; a refusal and an unknown outcome do not", async () => {
    const { a, h } = await pasang({ simpan: "uji", tutupSetelahOk: true });
    const asli = a.aksiSekali.bind(a);
    const putus = vi.spyOn(a, "aksiSekali").mockImplementation(async (...x) => { await asli(...x); throw new GalatTransport("Failed to fetch"); });
    await act(async () => { expect((await h.niat!.tulis("masuk", AKSI, MUATAN)).jenis).toBe("periksa"); });
    expect(h.niat!.tertutup("masuk")).toBe(false);
    await act(async () => { expect(await h.niat!.periksa("masuk")).toMatchObject({ ok: true }); });
    expect(h.niat!.tertutup("masuk")).toBe(true);
    putus.mockImplementation(asli);
    await tutupLaci(a);
    await act(async () => { expect((await h.niat!.tulis("lain", AKSI, MUATAN)).jenis).toBe("tolak"); });
    expect(h.niat!.tertutup("lain")).toBe(false);
  });

  it("without the option nothing is closed: the next send of the same name goes out at once", async () => {
    const { a, h } = await pasang({ simpan: "uji" });
    await act(async () => {
      expect((await h.niat!.tulis("masuk", AKSI, MUATAN)).jenis).toBe("ok");
      expect(h.niat!.tertutup("masuk")).toBe(false);
      h.niat!.selesai("masuk");
      expect((await h.niat!.tulis("masuk", AKSI, MUATAN)).jenis).toBe("ok");
    });
    expect(kunciUnik(a)).toBe(2);
  });
});

describe('useNiat tutupSetelahOk: "sampai-bersih"', () => {
  it("closed from the ok until the screen is drawn after `selesai`, then open again by itself", async () => {
    const { a, h } = await pasang({ simpan: "uji", tutupSetelahOk: "sampai-bersih" });
    const hasil: string[] = [];
    await act(async () => {
      const niat = h.niat!;
      expect((await niat.tulis("masuk", AKSI, MUATAN)).jenis).toBe("ok");
      hasil.push((await niat.tulis("masuk", AKSI, MUATAN)).jenis);          // before `selesai`
      niat.selesai("masuk");
      hasil.push((await niat.tulis("masuk", AKSI, MUATAN)).jenis);          // finished, but the old screen is still there
      expect(niat.tertutup("masuk")).toBe(true);
    });
    expect(hasil).toEqual(["sibuk", "sibuk"]);
    expect(kiriman(a)).toHaveLength(1);
    expect(h.niat!.tertutup("masuk")).toBe(false);                          // no bukaLagi needed
    await act(async () => { expect((await h.niat!.tulis("masuk", AKSI, MUATAN)).jenis).toBe("ok"); });
    expect(kunciUnik(a)).toBe(2);
  });

  it("a render before `selesai` does not open the name", async () => {
    const { a, h } = await pasang({ tutupSetelahOk: "sampai-bersih" });
    await act(async () => { expect((await h.niat!.tulis("masuk", AKSI, MUATAN)).jenis).toBe("ok"); });
    expect(h.niat!.tertutup("masuk")).toBe(true);
    await act(async () => { expect((await h.niat!.tulis("masuk", AKSI, MUATAN)).jenis).toBe("sibuk"); });
    act(() => h.niat!.selesai("masuk"));
    expect(h.niat!.tertutup("masuk")).toBe(false);
    expect(kiriman(a)).toHaveLength(1);
  });
});

describe("useNiat simpanTolak", () => {
  /** A cash-in that is refused (the drawer is closed) after its instance was left. */
  async function ditolakSetelahPergi(opsi: OpsiNiat) {
    const { a, h } = await pasang(opsi);
    await tutupLaci(a);
    const t = tahan(a);
    let hasil!: Promise<Hasil>;
    act(() => { hasil = h.niat!.tulis("masuk", AKSI, MUATAN, { label: "x" }); });
    await waitFor(() => expect(t.mulai).toBe(1));
    act(() => h.tampil(false));
    await act(async () => { t.lepas(); expect((await hasil).jenis).toBe("tolak"); });
    return { a, h };
  }

  it("the refusal is kept, marked as one, read once, and is no open intent", async () => {
    const { h } = await ditolakSetelahPergi({ simpan: "uji", simpanTolak: true });
    expect(simpanan()).toMatchObject([{ selesai: true, tolak: true }]);
    // the reader of finished oks leaves it alone
    expect(ambilSelesaiTersimpan(h.uid, CV, "uji")).toEqual([]);
    act(() => h.tampil(true));
    expect(adaNiatTerbuka()).toBe(false);
    expect([h.niat!.tidakPasti("masuk"), h.niat!.tertahan("masuk")]).toEqual([false, null]);
    expect(h.niat!.hasilTertunda("masuk")).toMatchObject({ tolak: true, tampil: { label: "x" }, jawaban: { ok: false, kode: "SESI_KAS_BELUM_DIBUKA" } });
    h.niat!.buangHasilTertunda("masuk");
    expect(h.niat!.hasilTertunda("masuk")).toBeNull();
    expect(simpanan()).toEqual([]);
  });

  it("without the option nothing of a refusal is kept", async () => {
    await ditolakSetelahPergi({ simpan: "uji" });
    expect(simpanan()).toEqual([]);
  });

  it("a refusal on screen is not kept, and a kept ok carries no `tolak`", async () => {
    const { a, h } = await pasang({ simpan: "uji", simpanTolak: true });
    const t = tahan(a);
    let hasil!: Promise<Hasil>;
    act(() => { hasil = h.niat!.tulis("masuk", AKSI, MUATAN); });
    await waitFor(() => expect(t.mulai).toBe(1));
    act(() => h.tampil(false));
    await act(async () => { t.lepas(); expect((await hasil).jenis).toBe("tertunda"); });
    act(() => h.tampil(true));
    expect(h.niat!.hasilTertunda("masuk")).not.toHaveProperty("tolak");
    h.niat!.buangHasilTertunda("masuk");
    vi.restoreAllMocks();
    const s = (await a.sesiKasAktif(CV)).sesi!;
    expect((await a.aksiSekali("tutup_sesi_kas", CV, kunciBaru(), { versi: 1, sesi_kas_id: s.sesiKasId, uang_dihitung: 105_000, catatan: null, minta_cetak: false, perangkat: "PC kasir" })).ok).toBe(true);
    await act(async () => { expect((await h.niat!.tulis("masuk", AKSI, MUATAN)).jenis).toBe("tolak"); });
    expect(simpanan()).toEqual([]);
  });

  it("an ok found by a Periksa that ends after leaving replaces the kept refusal of the same key", async () => {
    const { a, h } = await pasang({ simpan: "uji", simpanTolak: true });
    await tutupLaci(a);
    const t = tahan(a);
    let hasil!: Promise<Hasil>;
    act(() => { hasil = h.niat!.tulis("masuk", AKSI, MUATAN); });
    await waitFor(() => expect(t.mulai).toBe(1));
    act(() => h.tampil(false));
    act(() => h.tampil(true));                                       // opened again while the left instance still sends
    await act(async () => { t.lepas(); await hasil; });
    expect(simpanan()).toMatchObject([{ tolak: true }]);
    expect(h.niat!.tidakPasti("masuk")).toBe(true);
    let jawab!: (x: unknown) => void;
    vi.spyOn(a, "jawabanAksi").mockImplementation(() => new Promise((r) => { jawab = r as (x: unknown) => void; }));
    let cek!: Promise<unknown>;
    act(() => { cek = h.niat!.periksa("masuk"); });
    act(() => h.tampil(false));
    await act(async () => { jawab([{ jawaban: { ok: true, kode: "OK", data: {} } }]); await cek; });
    expect(simpanan()).toHaveLength(1);
    expect(simpanan()[0]).not.toHaveProperty("tolak");
    expect(simpanan()[0]).toMatchObject({ selesai: true, jawaban: { ok: true } });
  });
});
