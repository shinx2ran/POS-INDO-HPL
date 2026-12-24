import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, TOKO2, muatanTunai, satuanDari } from "./bantu.ts";

const FEB = new Date("2027-02-02T03:00:00Z");   // both stores sell

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: FEB }); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

// The database binds a key by the key alone (permintaan_aksi.kunci_tetap), for every store: the same key with
// another store is KUNCI_SUDAH_DIPAKAI, never a second nota. The fake backend must say the same.
it("fake backend: an ok answer binds the key for every store; a refusal binds nothing", async () => {
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  const lem = await satuanDari(a, CV, "LEM-0001");
  const cat = await satuanDari(a, TOKO2, "CAT-0005");
  const kunci = kunciBaru();
  // a refusal (the cash is short) binds nothing: the same key saves later
  const kurang = await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(lem, "1", 1));
  expect(kurang.ok).toBe(false);
  const total = (kurang.rincian as { total: number }).total;
  const pertama = await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(lem, "1", total));
  expect(pertama).toMatchObject({ ok: true, ulangan: false });
  // the identical call is a replay
  expect(await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(lem, "1", total))).toMatchObject({ ok: true, ulangan: true });
  // another store, another payload, another action: refused, nothing written
  const toko2 = await a.aksiSekali("simpan_nota", TOKO2, kunci, muatanTunai(cat, "1", 95_000));
  expect(toko2).toMatchObject({ ok: false, kode: "KUNCI_SUDAH_DIPAKAI" });
  expect(await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(lem, "2", total * 2))).toMatchObject({ ok: false, kode: "KUNCI_SUDAH_DIPAKAI" });
  expect(await a.aksiSekali("tahan_nota", CV, kunci, { versi: 1, nama_tahan: "x", keranjang: {} })).toMatchObject({ ok: false, kode: "KUNCI_SUDAH_DIPAKAI" });
  expect(await a.notaByKunci(CV, kunci)).toHaveLength(1);
  expect(await a.notaByKunci(TOKO2, kunci)).toEqual([]);
  expect((await a.riwayatHariIni(TOKO2, 50, 0))).toHaveLength(0);
  // the read stays per store: store 2 sees no answer of this key that holds a nota
  expect((await a.jawabanAksi(TOKO2, kunci)).some((s) => (s.jawaban as { ok?: boolean }).ok)).toBe(false);
  expect((await a.jawabanAksi(CV, kunci)).some((s) => (s.jawaban as { ok?: boolean }).ok)).toBe(true);
});

it("ordinary sale of store 1 whose answer was lost, then the cart moves to store 2 on the same key: KUNCI_SUDAH_DIPAKAI, the banner returns, Periksa finds the nota in store 1", async () => {
  const u = userEvent.setup();
  const a = new AdapterPalsu({ sekarang: () => FEB });
  await a.masuk("kasir@contoh.test", "sandi123");
  for (const t of [CV, TOKO2]) await a.aksiSekali("buka_sesi_kas", t, kunciBaru(), { versi: 1, modal_awal: 500_000 });
  localStorage.setItem("pos:perangkat", "PC kasir");
  const asli = a.aksiSekali.bind(a);
  let putus = true;
  let hilang: Parameters<typeof asli> | null = null;
  const jawaban: { toko: string; kode: string }[] = [];
  vi.spyOn(a, "aksiSekali").mockImplementation(async (ak, toko, kunci, muatan) => {
    if (ak === "simpan_nota" && putus) {
      // the send is in flight and never reaches the fake while the cashier looks (it lands later, below)
      hilang ??= [ak, toko, kunci, muatan];
      throw new GalatTransport("Failed to fetch");
    }
    const j = await asli(ak, toko, kunci, muatan);
    if (ak === "simpan_nota") jawaban.push({ toko, kode: j.kode });
    return j;
  });
  render(<MemoryRouter initialEntries={["/kasir"]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
  const tambah = async (teks: string, nama: RegExp) => {
    const cari = await screen.findByRole("textbox", { name: "Cari barang" });
    await waitFor(() => expect(screen.queryByText("Memuat katalog…")).toBeNull());
    await u.clear(cari);
    await u.type(cari, teks);
    await screen.findByRole("option", { name: nama });
    await u.keyboard("{Enter}");
    await waitFor(() => expect(screen.getAllByTestId("baris-keranjang").length).toBeGreaterThan(0));
  };

  // 1. an ordinary sale of a store-1 item; every try of the send fails: the outcome is unknown
  await tambah("LEM-0001", /Lem Kuning/);
  await u.click(screen.getByRole("button", { name: "Proses (F9)" }));
  await screen.findByText(/Hasil simpan belum diketahui/, {}, { timeout: 25_000 });
  const [, tokoAsli, kunci, muatanAsli] = hilang!;
  expect(tokoAsli).toBe(CV);

  // 2. Periksa finds nothing yet: the send has not landed
  await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
  await screen.findByText(/Nota belum tersimpan/);
  expect(await a.notaByKunci(CV, kunci)).toEqual([]);

  // 3. the lost send lands now, after Periksa looked
  const lanjut = await asli("simpan_nota", tokoAsli, kunci, muatanAsli);
  expect(lanjut).toMatchObject({ ok: true, ulangan: false });
  expect(await a.notaByKunci(CV, kunci)).toHaveLength(1);

  // 4. the cashier removes the line, adds a store-2 item (the cart's store, same key) and saves
  putus = false;
  await u.click(screen.getByRole("button", { name: "Hapus baris 1" }));
  await tambah("CAT-0005", /Cat Tembok/);
  await u.click(screen.getByRole("button", { name: "Proses (F9)" }));
  await waitFor(() => expect(jawaban.length).toBe(1));
  expect(jawaban).toEqual([{ toko: TOKO2, kode: "KUNCI_SUDAH_DIPAKAI" }]);
  expect(a.log.filter((l) => l.aksi === "simpan_nota").every((l) => l.kunci === kunci)).toBe(true);
  await screen.findByText(/Hasil simpan belum diketahui/);   // the way to the earlier send stays open

  // 5. [rev 3.56] Periksa reads every store this key was ever sent to: the nota of store 1 is shown, and the till says the changed cart is not saved
  await u.click(screen.getByRole("button", { name: "Periksa nota ini" }));
  const nomor = (await a.notaByKunci(CV, kunci))[0]!.nomor;
  expect((await screen.findByTestId("nomor-nota")).textContent).toContain(nomor);
  await u.click(screen.getByRole("link", { name: /^Kasir/ }));
  expect(await screen.findByText(new RegExp(`^Yang tersimpan adalah keranjang sebelum diubah: ${nomor} Rp `))).toBeTruthy();

  // exactly one nota exists, in store 1
  expect(await a.notaByKunci(CV, kunci)).toHaveLength(1);
  expect(await a.notaByKunci(TOKO2, kunci)).toEqual([]);
  expect(await a.riwayatHariIni(CV, 50, 0)).toHaveLength(1);
  expect(await a.riwayatHariIni(TOKO2, 50, 0)).toHaveLength(0);
}, 60_000);
