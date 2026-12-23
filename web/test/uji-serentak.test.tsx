// "Uji simpan serentak" (/uji-serentak): the guard that keeps it out of the real app, the worked example (19 units, 13 notas), the resends
// with the same key, and that a wrong number, stock or drawer amount, or a refusal, really ends GAGAL. The fake backend answers one call at
// a time, so `Serentak` wraps it: it holds the calls of an instant together, and can lose a request, lose an answer or change a figure.
import type { Jawaban } from "@pos/kontrak";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BrowserRouter, MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import type { BarisKatalog } from "../src/data/jenis.ts";
import { GalatTransport } from "../src/data/adapter.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu, CV } from "../src/data/palsu.ts";
import { teksVersi } from "../src/data/versi.ts";
import { pengaturanUji } from "../src/hal/UjiSerentak.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { SEKARANG } from "./bantu.ts";

type M = Record<string, unknown>;
type Laci = Awaited<ReturnType<AdapterPalsu["sesiKasAktif"]>>;
/** ke: its number over the whole run, from 1; pada: when it left (ms) */
type Kirim = { kunci: string; muatan: M; ke: number; pada: number };
const TANDA = "LATIHAN - BUKAN NOTA ASLI";
const SAJA_LATIHAN = "Halaman ini hanya untuk aplikasi latihan.";

class Serentak extends AdapterPalsu {
  /** every attempt of simpan_nota that left the page, also those the "database" never saw */
  readonly kirim: Kirim[] = [];
  /** the highest number of saves on their way together */
  puncak = 0;
  private jalan = 0;
  /** what happens to an attempt (ke: its number, from 1, over the whole run); undefined: saved as usual */
  atur: (x: Kirim) => "hilang" | "jawaban_hilang" | "tolak" | "sibuk" | undefined = () => undefined;
  ubahJawaban: (j: Jawaban, x: Kirim) => Jawaban = (j) => j;
  ubahKunci: (x: Kirim) => string = (x) => x.kunci;
  ubahKatalog: (b: BarisKatalog[]) => BarisKatalog[] = (b) => b;
  ubahLaci: (l: Laci) => Laci = (l) => l;
  gerbang: Promise<void> | null = null;
  sayaPutus = false;
  /** how often the memberships were read */
  bacaSaya = 0;

  override async aksiSekali(aksi: string, toko: string, kunci: string, muatan: M): Promise<Jawaban> {
    if (aksi !== "simpan_nota") return super.aksiSekali(aksi, toko, kunci, muatan);
    const x: Kirim = { kunci, muatan: structuredClone(muatan), ke: this.kirim.length + 1, pada: performance.now() };
    this.kirim.push(x);
    this.puncak = Math.max(this.puncak, ++this.jalan);
    try {
      await (this.gerbang ?? new Promise((r) => setTimeout(r, 2)));
      const nasib = this.atur(x);
      if (nasib === "hilang") throw new GalatTransport("could not serialize access", "other", null);
      // the lock wait of the database ran out: refused, nothing written
      if (nasib === "sibuk") return { ok: false, kode: "SIBUK", pesan: "Sistem sibuk, coba lagi", aksi, kunci, ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] };
      const j = await super.aksiSekali(aksi, toko, this.ubahKunci(x), nasib === "tolak" ? { ...muatan, total_tampil: 1 } : muatan);
      if (nasib === "jawaban_hilang") throw new GalatTransport("Failed to fetch", "other", null);
      return this.ubahJawaban(j, x);
    } finally {
      this.jalan--;
    }
  }
  override async siapaSaya() {
    this.bacaSaya++;
    if (this.sayaPutus) throw new GalatTransport("Failed to fetch", "other", null);
    return super.siapaSaya();
  }
  override async katalogKasir(toko: string, batas: number, lewati: number) { return this.ubahKatalog(await super.katalogKasir(toko, batas, lewati)); }
  override async sesiKasAktif(toko: string) { return this.ubahLaci(await super.sesiKasAktif(toko)); }
}

interface Opsi { email?: string; namaNota?: string; laci?: boolean }
/** The practice copy of the brief: "Papan Uji", Standar Rp 15.000, stock 40, the drawer expecting Rp 300.000. */
async function siapkan({ email = "pemilik@contoh.test", namaNota = TANDA, laci = true }: Opsi = {}): Promise<Serentak> {
  const a = new Serentak({ sekarang: () => new Date() });
  a.toko.find((t) => t.id === CV)!.namaNota = namaNota;
  const papan = (a as unknown as { barang: { kode: string; nama: string; satuanDasar: string; stokMilli: bigint }[] }).barang.find((b) => b.kode === "SKR-0430")!;
  papan.nama = "Papan Uji";
  papan.satuanDasar = "lembar";
  papan.stokMilli = 40_000n;
  await a.masuk("kasir@contoh.test", "sandi123");
  if (laci) expect((await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 300_000, catatan: null })).ok).toBe(true);
  await a.masuk(email, "sandi123");
  return a;
}
const aplikasi = (a: AdapterPalsu) => <PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp>;
const buka = (a: AdapterPalsu) => render(<MemoryRouter initialEntries={["/uji-serentak"]}>{aplikasi(a)}</MemoryRouter>);
async function pilihDanMulai(u: ReturnType<typeof userEvent.setup>) {
  const pilihan = await screen.findByLabelText("Barang untuk uji");
  await u.selectOptions(pilihan, within(pilihan).getByRole("option", { name: "Papan Uji · stok 40 lembar" }));
  await u.click(screen.getByRole("button", { name: "Mulai uji" }));
}
async function uji(a: Serentak) {
  const u = userEvent.setup();
  buka(a);
  await pilihDanMulai(u);
  await screen.findByTestId("hasil-akhir", undefined, { timeout: 10_000 });
  return u;
}
const bukti = (id: string) => screen.getByTestId(`bukti-${id}`).textContent ?? "";
const akhir = () => screen.getByTestId("hasil-akhir").textContent;
const ID_BUKTI = ["permintaan", "kunci", "nomor", "stok", "uang", "bersamaan", "ulang"];
/** The lines that say GAGAL. */
const gagal = () => ID_BUKTI.filter((id) => bukti(id).startsWith("GAGAL"));
const BANYAK = "Ada permintaan yang perlu banyak kiriman ulang: koneksi atau basis data lambat";
const papanUji = (b: BarisKatalog[], stok: (x: string) => string) => b.map((r) => (r.nama === "Papan Uji" ? { ...r, stokDasar: stok(r.stokDasar) } : r));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG });
  vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "proyek-latihan-contoh");
  pengaturanUji.acak = () => 0;
});
afterEach(() => { for (const k of Object.keys(pengaturanUji)) delete pengaturanUji[k as keyof typeof pengaturanUji]; vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const tertutup = async (a: Serentak) => {
  await screen.findByText(SAJA_LATIHAN);
  expect(screen.queryByRole("button", { name: /Mulai uji/ })).toBeNull();
  expect(screen.queryByLabelText("Barang untuk uji")).toBeNull();
  expect(a.kirim).toHaveLength(0);
};
it.each(["kasir@contoh.test", "senior@contoh.test", "konsultan@contoh.test", "admin@contoh.test"])("guard: %s is not the owner, no run is offered", async (email) => {
  const a = await siapkan({ email });
  buka(a);
  await tertutup(a);
});
it.each(["CV CONTOH JAYA", "GLADI - BUKAN NOTA ASLI", "LATIHAN - BUKAN NOTA ASLI ", "latihan - bukan nota asli"])("guard: the nota header %j is not the practice one, no run is offered", async (namaNota) => {
  const a = await siapkan({ namaNota });
  buka(a);
  await tertutup(a);
});
it("guard: the production project never offers the run, also for the owner under the practice header", async () => {
  vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "kasir-toko-ih");
  const a = await siapkan();
  buka(a);
  await tertutup(a);
});
it("guard: checked again at the press (the page was open when the project became the production one)", async () => {
  const a = await siapkan();
  const u = userEvent.setup();
  buka(a);
  const pilihan = await screen.findByLabelText("Barang untuk uji");
  await u.selectOptions(pilihan, within(pilihan).getByRole("option", { name: /Papan Uji/ }));
  const tombol = screen.getByRole("button", { name: "Mulai uji" });
  vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "kasir-toko-ih");
  act(() => tombol.click());
  await act(() => new Promise((r) => setTimeout(r, 30)));
  expect(a.kirim).toHaveLength(0);
});
const tekanMulai = async (a: Serentak, ubah: () => void) => {
  const u = userEvent.setup();
  buka(a);
  const pilihan = await screen.findByLabelText("Barang untuk uji");
  await u.selectOptions(pilihan, within(pilihan).getByRole("option", { name: /Papan Uji/ }));
  ubah();
  await u.click(screen.getByRole("button", { name: "Mulai uji" }));
};
const tidakJalan = async (a: Serentak, pesan: string) => {
  // the run ended: with a message, or (the faulty way) with a result
  await waitFor(() => expect(screen.queryByText(pesan) ?? screen.queryByTestId("hasil-akhir")).not.toBeNull(), { timeout: 5_000 });
  expect(a.kirim).toHaveLength(0);
  expect(screen.getByText(pesan)).toBeTruthy();
  expect(screen.queryByTestId("hasil-akhir")).toBeNull();
  expect(await a.riwayatHariIni(CV, 100, 0)).toHaveLength(0);
};
it.each(["CV CONTOH JAYA", "GLADI - BUKAN NOTA ASLI"])("guard: the nota header became %j on another device after the page was opened, the press saves nothing", async (namaNota) => {
  const a = await siapkan();
  await tekanMulai(a, () => { a.toko.find((t) => t.id === CV)!.namaNota = namaNota; });
  await tidakJalan(a, "Tanda latihan toko ini sudah berubah. Uji tidak dijalankan.");
  // the same page, once the header is the practice one again: the next press reads it again and runs
  a.toko.find((t) => t.id === CV)!.namaNota = TANDA;
  await userEvent.setup().click(screen.getByRole("button", { name: "Mulai uji" }));
  await screen.findByTestId("hasil-akhir");
  expect(akhir()).toBe("HASIL: LULUS");
  expect(screen.queryByText(/Tanda latihan/)).toBeNull();
});
it("guard: the store cannot be read at the press, nothing is saved", async () => {
  const a = await siapkan();
  let sebelum = 0;
  await tekanMulai(a, () => { a.sayaPutus = true; sebelum = a.bacaSaya; });
  await tidakJalan(a, "Toko tidak bisa diperiksa. Uji tidak dijalankan. Coba lagi.");
  expect(a.bacaSaya).toBeGreaterThan(sebelum);
});
it("the page has no menu entry", async () => {
  buka(await siapkan());
  await screen.findByLabelText("Barang untuk uji");
  expect([...document.querySelectorAll("a[href]")].map((x) => x.getAttribute("href"))).not.toContain("/uji-serentak");
});

it("without a drawer of today there is no run, only the way to the drawer page", async () => {
  const a = await siapkan({ laci: false });
  buka(a);
  await screen.findByText(/Laci belum dibuka hari ini/);
  expect(screen.getByRole("link", { name: "Ke Kas harian" }).getAttribute("href")).toBe("/kas");
  expect(screen.queryByRole("button", { name: "Mulai uji" })).toBeNull();
});
it("an open drawer of yesterday does not count", async () => {
  const a = await siapkan();
  vi.setSystemTime(new Date(SEKARANG.getTime() + 24 * 3600_000));
  buka(a);
  await screen.findByText(/Laci belum dibuka hari ini/);
  expect(screen.queryByRole("button", { name: "Mulai uji" })).toBeNull();
});
it("a drawer closed after the page was opened stops the run at the press: nothing is sent", async () => {
  const a = await siapkan();
  const u = userEvent.setup();
  buka(a);
  await screen.findByLabelText("Barang untuk uji");
  a.ubahLaci = () => ({ sesi: null, mutasi: [] });
  await pilihDanMulai(u);
  await screen.findByText(/Laci belum dibuka hari ini/);
  expect(a.kirim).toHaveLength(0);
});
it("only items with a Standar price and stock for all 19 units are offered", async () => {
  const a = await siapkan();
  buka(a);
  const nama = within(await screen.findByLabelText("Barang untuk uji")).getAllByRole("option").map((x) => x.textContent);
  expect(nama).toContain("Papan Uji · stok 40 lembar");
  expect(nama.join()).not.toMatch(/Engsel|Baut/);   // stock 3, stock 0
});

it("the worked example: 13 notas, stock 40 to 21, the drawer Rp 300.000 to Rp 585.000, LULUS", async () => {
  const a = await siapkan();
  await uji(a);
  expect(gagal()).toEqual([]);
  expect(akhir()).toBe("HASIL: LULUS");
  expect(bukti("permintaan")).toContain("14 dari 14 permintaan berhasil, 13 nota berbeda (seharusnya 13)");
  expect(bukti("nomor")).toMatch(/13 nomor berbeda dari 13 nota, \S+-261207-001 sampai \S+-261207-013, berurutan$/);
  expect(bukti("stok")).toContain("Papan Uji: 40 lembar dikurangi 19 lembar seharusnya 21 lembar, terbaca 21 lembar");
  expect(bukti("uang")).toContain("Rp 300.000 ditambah Rp 285.000 seharusnya Rp 585.000, terbaca Rp 585.000");
  expect(bukti("ulang")).toContain("0 dari 14 percobaan pertama gagal. 0 kiriman ulang: tidak ada percobaan simpan yang gagal");
  expect(within(screen.getByTestId("hasil-uji")).getByText(`07 Des 2026 10:00 WIB · ${teksVersi()}`)).toBeTruthy();
  // the same figures from the fake database itself
  expect((await a.sesiKasAktif(CV)).sesi!.uangSeharusnya).toBe(585_000);
  expect((await a.katalogKasir(CV, 1000, 0)).find((x) => x.nama === "Papan Uji")!.stokDasar).toMatch(/^21(\.0+)?$/);

  // what was sent: 2 carts, then 10, then one cart twice; each round leaves at one instant, every payload a plain cash sale to Umum
  expect(a.kirim.map((x) => (x.muatan.baris as { qty: string }[])[0]!.qty)).toEqual(["1", "2", "1", "2", "1", "2", "1", "2", "1", "2", "1", "2", "1", "1"]);
  expect(a.puncak).toBe(10);
  for (const x of a.kirim) {
    expect(x.muatan).toMatchObject({ jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, diskon_nota: null, ongkir: 0, komisi: null, proyek_id: null, minta_cetak: false });
    expect(x.muatan.pembayaran).toEqual([{ metode: "tunai", jumlah: x.muatan.total_tampil, uang_diterima: x.muatan.total_tampil, referensi: null }]);
  }
});
it("round C sends one key twice with one payload, and it is one nota", async () => {
  const a = await siapkan();
  await uji(a);
  const kunci = a.kirim.map((x) => x.kunci);
  expect(new Set(kunci).size).toBe(13);
  expect(kunci[12]).toBe(kunci[13]);
  expect(a.kirim[12]!.muatan).toEqual(a.kirim[13]!.muatan);
  expect(await a.notaByKunci(CV, kunci[12]!)).toHaveLength(1);
  expect(await a.riwayatHariIni(CV, 100, 0)).toHaveLength(13);
  expect(bukti("kunci")).toMatch(/Kedua jawaban: (\S+-013) dan \1\. Nota tersimpan: 1\. Ditandai ulangan: ya/);
});

it("requests that fail at the first attempt are sent again with the same key and counted; still LULUS", async () => {
  const a = await siapkan();
  // 2: failed at the lock wait (nothing saved); 5: saved, but the answer was lost; 16: the duplicate of round C.
  // The attempts are numbered as they leave: 1-3 round A with its resend, 4-14 round B with its resend, 15-17 round C with its resend
  a.atur = (x) => (x.ke === 2 || x.ke === 16 ? "hilang" : x.ke === 5 ? "jawaban_hilang" : undefined);
  await uji(a);
  expect(gagal()).toEqual([]);
  expect(akhir()).toBe("HASIL: LULUS");
  expect(bukti("ulang")).toContain("3 dari 14 percobaan pertama gagal. 3 kiriman ulang: simpan bersamaan gagal lalu berhasil saat dikirim ulang, paling banyak 1 kali untuk satu permintaan (catat untuk agen)");
  expect(a.kirim).toHaveLength(17);
  expect(a.kirim[2]!.kunci).toBe(a.kirim[1]!.kunci);     // the resend carries the key and the payload of the first attempt
  expect(a.kirim[2]!.muatan).toEqual(a.kirim[1]!.muatan);
  expect(a.kirim[13]!.kunci).toBe(a.kirim[4]!.kunci);
  expect(new Set(a.kirim.map((x) => x.kunci)).size).toBe(13);
  expect(bukti("stok")).toContain("terbaca 21 lembar");
  expect(screen.getAllByTestId("permintaan-uji")[1]!.textContent).toContain("tanpa jawaban (other: could not serialize access)");
});
it("a request without any answer is given up after 11 resends and the run ends GAGAL", async () => {
  const a = await siapkan();
  let kunci = "";
  a.atur = (x) => { if (x.ke === 1) kunci = x.kunci; return x.kunci === kunci ? "hilang" : undefined; };
  await uji(a);
  expect(a.kirim.filter((x) => x.kunci === kunci)).toHaveLength(12);
  expect(akhir()).toBe("HASIL: GAGAL");
  expect(gagal()).toEqual(["permintaan", "ulang"]);   // what was saved still adds up: 12 notas, 18 units
  expect(bukti("permintaan")).toContain("13 dari 14 permintaan berhasil, 12 nota berbeda");
  expect(bukti("ulang")).toContain("11 kiriman ulang, paling banyak 11 kali untuk satu permintaan, dan ada permintaan yang tidak berhasil");
  expect(screen.getAllByTestId("permintaan-uji")[0]!.textContent).toMatch(/Tidak ada jawaban, tidak tersimpan$/);
}, 20_000);
it("a request that needs 7 resends still ends LULUS, and the line says how often one request was sent again", async () => {
  const a = await siapkan();
  // the 1st request is lost 7 times, the 2nd once
  const hilang = new Map<string, number>();
  a.atur = (x) => {
    if (x.ke <= 2) hilang.set(x.kunci, x.ke === 1 ? 7 : 1);
    const sisa = hilang.get(x.kunci) ?? 0;
    hilang.set(x.kunci, sisa - 1);
    return sisa > 0 ? "hilang" : undefined;
  };
  await uji(a);
  expect(akhir()).toBe("HASIL: LULUS");
  expect(bukti("ulang")).toContain("2 dari 14 percobaan pertama gagal. 8 kiriman ulang: simpan bersamaan gagal lalu berhasil saat dikirim ulang, paling banyak 7 kali untuk satu permintaan (catat untuk agen)");
});
it("without the tests' own setting a resend waits 300 ms plus a random 0-600 ms, so requests that failed together do not come back together", async () => {
  delete pengaturanUji.acak;
  const a = await siapkan();
  // round A only: both first attempts fail at the same commit; one draws nearly nothing, the other nearly everything
  a.atur = (x) => (x.ke <= 2 ? "hilang" : undefined);
  const undian = [0, 0.9];
  buka(a);
  const u = userEvent.setup();
  const pilihan = await screen.findByLabelText("Barang untuk uji");
  await u.selectOptions(pilihan, within(pilihan).getByRole("option", { name: /Papan Uji/ }));
  vi.spyOn(Math, "random").mockImplementation(() => undian.shift() ?? 0);
  await u.click(screen.getByRole("button", { name: "Mulai uji" }));
  await screen.findByTestId("hasil-akhir", undefined, { timeout: 10_000 });
  const [pertama, kedua] = [a.kirim[2]!, a.kirim[3]!];
  expect(kedua.pada - pertama.pada).toBeGreaterThan(450);   // 540 ms apart
  expect(akhir()).toBe("HASIL: LULUS");
});
it("a refusal is final: not sent again, shown with its code, GAGAL", async () => {
  const a = await siapkan();
  a.atur = (x) => (x.ke === 4 ? "tolak" : undefined);
  await uji(a);
  expect(akhir()).toBe("HASIL: GAGAL");
  expect(gagal()).toContain("permintaan");
  expect(screen.getAllByTestId("permintaan-uji")[3]!.textContent).toContain("Ditolak: HARGA_BERUBAH");
  expect(a.kirim).toHaveLength(14);
});

it("stock that does not match ends GAGAL on that line only", async () => {
  const a = await siapkan();
  a.ubahKatalog = (b) => (a.kirim.length ? papanUji(b, () => "22") : b);
  await uji(a);
  expect(gagal()).toEqual(["stok"]);
  expect(bukti("stok")).toContain("seharusnya 21 lembar, terbaca 22 lembar");
  expect(akhir()).toBe("HASIL: GAGAL");
});
it("drawer cash that does not match ends GAGAL on that line only", async () => {
  const a = await siapkan();
  a.ubahLaci = (l) => (a.kirim.length ? { ...l, sesi: { ...l.sesi!, uangSeharusnya: l.sesi!.uangSeharusnya - 15_000 } } : l);
  await uji(a);
  expect(gagal()).toEqual(["uang"]);
  expect(bukti("uang")).toContain("seharusnya Rp 585.000, terbaca Rp 570.000");
  expect(akhir()).toBe("HASIL: GAGAL");
});
it("a number given twice ends GAGAL on that line", async () => {
  const a = await siapkan();
  a.ubahJawaban = (j, x) => {
    if (x.ke !== 2) return j;
    const d = j.data as unknown as { nota: { nomor: string } };
    return { ...j, data: { ...d, nota: { ...d.nota, nomor: d.nota.nomor.replace(/002$/, "001") } } as never };
  };
  await uji(a);
  expect(gagal()).toEqual(["nomor"]);
  expect(bukti("nomor")).toContain("12 nomor berbeda dari 13 nota");
});
it("a duplicate that was saved a second time ends GAGAL (two notas for one cart)", async () => {
  const a = await siapkan();
  a.ubahKunci = (x) => (x.ke === 14 ? kunciBaru() : x.kunci);
  await uji(a);
  expect(gagal()).toContain("kunci");
  expect(akhir()).toBe("HASIL: GAGAL");
});
it("numbers used by somebody else meanwhile are listed as information, not as a failure of the numbers", async () => {
  const a = await siapkan();
  a.ubahJawaban = (j, x) => {
    const d = j.data as unknown as { nota: { nomor: string } };
    const n = Number(d.nota.nomor.slice(-3));
    return x.ke <= 2 ? j : { ...j, data: { ...d, nota: { ...d.nota, nomor: d.nota.nomor.slice(0, -3) + String(n + 2).padStart(3, "0") } } as never };
  };
  await uji(a);
  expect(bukti("nomor")).toMatch(/^LULUS.*tidak berurutan\. Nomor yang terlewat: \S+-261207-003, \S+-261207-004 /);
});

it("while a run is going the button is off and leaving asks first; a second run needs a new press and uses new keys", async () => {
  const a = await siapkan();
  let lepas = () => {};
  a.gerbang = new Promise((r) => { lepas = r; });
  const tanya = vi.spyOn(window, "confirm").mockReturnValue(false);
  const u = userEvent.setup();
  buka(a);
  await pilihDanMulai(u);
  await screen.findByText("Ronde A: 2 nota bersamaan…");
  const tombol = screen.getByRole<HTMLButtonElement>("button", { name: "Uji berjalan…" });
  expect(tombol.disabled).toBe(true);
  act(() => tombol.click());
  expect(a.kirim).toHaveLength(2);
  // a link of the menu, Keluar and the browser's close
  await u.click(screen.getByRole("link", { name: "Kas harian" }));
  await u.click(screen.getByRole("button", { name: "Keluar" }));
  expect(tanya).toHaveBeenCalledTimes(2);
  expect(screen.getByRole("heading", { name: "Uji simpan serentak" })).toBeTruthy();
  const tutup = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(tutup);
  expect(tutup.defaultPrevented).toBe(true);
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Toko" }).disabled).toBe(true);
  a.gerbang = null;
  lepas();
  await screen.findByTestId("hasil-akhir");
  expect(akhir()).toBe("HASIL: LULUS");

  // the second run: 21 left is still enough for 19
  const mulai = await screen.findByRole("button", { name: "Mulai uji" });
  expect(a.kirim).toHaveLength(14);
  await u.click(mulai);
  await waitFor(() => expect(a.kirim).toHaveLength(28));
  await waitFor(() => expect(bukti("stok")).toContain("21 lembar dikurangi 19 lembar seharusnya 2 lembar, terbaca 2 lembar"));
  expect(new Set(a.kirim.map((x) => x.kunci)).size).toBe(26);
  // nothing runs now: leaving asks nothing
  await u.click(screen.getByRole("link", { name: "Kas harian" }));
  expect(tanya).toHaveBeenCalledTimes(2);
  await screen.findByRole("heading", { name: "Kas harian" });
});
it("leaving on purpose stops the run: the rounds after it are not sent", async () => {
  const a = await siapkan();
  let lepas = () => {};
  a.gerbang = new Promise((r) => { lepas = r; });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const u = userEvent.setup();
  buka(a);
  await pilihDanMulai(u);
  await screen.findByText("Ronde A: 2 nota bersamaan…");
  await u.click(screen.getByRole("link", { name: "Kas harian" }));
  await screen.findByRole("heading", { name: "Kas harian" });
  lepas();
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(a.kirim).toHaveLength(2);
});
it("the browser's Back during a run asks first and stays when the answer is no", async () => {
  const a = await siapkan();
  let lepas = () => {};
  a.gerbang = new Promise((r) => { lepas = r; });
  const tanya = vi.spyOn(window, "confirm").mockReturnValue(false);
  const u = userEvent.setup();
  window.history.replaceState({ idx: 0 }, "", "/kas");
  window.history.pushState({ idx: 1 }, "", "/uji-serentak");
  render(<BrowserRouter>{aplikasi(a)}</BrowserRouter>);
  await pilihDanMulai(u);
  await screen.findByText("Ronde A: 2 nota bersamaan…");
  act(() => window.history.back());
  await waitFor(() => expect(tanya).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(window.location.pathname).toBe("/uji-serentak"));
  expect(screen.getByRole("heading", { name: "Uji simpan serentak" })).toBeTruthy();
  a.gerbang = null;
  lepas();
  await screen.findByTestId("hasil-akhir");
  expect(akhir()).toBe("HASIL: LULUS");
  window.history.replaceState(null, "", "/");
});

// ---- [rev 3.56] the guard before every round ----
const ubahTanda = (a: Serentak) => { a.toko.find((t) => t.id === CV)!.namaNota = "CV CONTOH JAYA"; };
/** The run ended with this line and without any result. */
const dihentikan = async (pesan: string) => {
  await waitFor(() => expect(screen.queryByText(pesan) ?? screen.queryByTestId("hasil-akhir")).not.toBeNull(), { timeout: 5_000 });
  expect(screen.queryByTestId("hasil-akhir")).toBeNull();
  expect(screen.getByText(pesan)).toBeTruthy();
};
it.each([["A", 2, "B"], ["B", 12, "C"]] as const)("guard: the nota header changes during round %s, no later round is sent", async (_ronde, terkirim, berikut) => {
  const a = await siapkan();
  a.atur = (x) => { if (x.ke === terkirim) ubahTanda(a); return undefined; };
  buka(a);
  await pilihDanMulai(userEvent.setup());
  await dihentikan(`Uji dihentikan sebelum ronde ${berikut}: tanda latihan toko ini sudah berubah.`);
  expect(a.kirim).toHaveLength(terkirim);
});
it("guard: the nota header changes between the check at the press and round A, nothing is sent", async () => {
  const a = await siapkan();
  buka(a);
  await screen.findByLabelText("Barang untuk uji");
  const asli = a.siapaSaya.bind(a);
  a.siapaSaya = async () => { const s = structuredClone(await asli()); ubahTanda(a); return s; };
  await pilihDanMulai(userEvent.setup());
  await dihentikan("Uji dihentikan sebelum ronde A: tanda latihan toko ini sudah berubah.");
  expect(a.kirim).toHaveLength(0);
});
it("guard: the owner loses the role during round A, round B is not sent", async () => {
  const a = await siapkan();
  const asli = a.siapaSaya.bind(a);
  a.siapaSaya = async () => {
    const s = structuredClone(await asli())!;
    if (a.kirim.length) for (const k of s.keanggotaan) k.peran = "kasir_senior";
    return s;
  };
  buka(a);
  await pilihDanMulai(userEvent.setup());
  await dihentikan("Uji dihentikan sebelum ronde B: pengguna yang masuk bukan lagi pemilik yang memulai uji.");
  expect(a.kirim).toHaveLength(2);
});
it("guard: the store cannot be read before round B, the run stops there", async () => {
  const a = await siapkan();
  a.atur = (x) => { if (x.ke === 2) a.sayaPutus = true; return undefined; };
  buka(a);
  await pilihDanMulai(userEvent.setup());
  await dihentikan("Uji dihentikan sebelum ronde B: toko tidak bisa diperiksa.");
  expect(a.kirim).toHaveLength(2);
});
it("guard: a cashier signs in within the same browser during round A, nothing is saved under that name", async () => {
  const a = await siapkan();
  const oleh: (string | null)[] = [];
  const asli = a.aksiSekali.bind(a);
  a.aksiSekali = async (...x) => { if (x[0] === "simpan_nota") oleh.push(a.penggunaKini()); return asli(...x); };
  a.atur = (x) => { if (x.ke === 2) void a.masuk("kasir@contoh.test", "sandi123"); return undefined; };
  buka(a);
  await pilihDanMulai(userEvent.setup());
  await act(() => new Promise((r) => setTimeout(r, 1000)));
  expect(new Set(oleh).size).toBe(1);
  expect(oleh).toHaveLength(2);
  expect(screen.queryByTestId("hasil-akhir")).toBeNull();
});

// ---- [rev 3.56] sends still open after the page was left ----
const TUNGGU = "Kiriman uji sebelumnya belum selesai. Tunggu sampai baris ini hilang, lalu mulai lagi.";
const keAlamat = (x: string) => act(() => { window.history.pushState({}, "", x); window.dispatchEvent(new PopStateEvent("popstate")); });
const pergiKeKas = async (u: ReturnType<typeof userEvent.setup>) => {
  await u.click(screen.getByRole("link", { name: "Kas harian" }));
  await screen.findByRole("heading", { name: "Kas harian" });
};
it("leaving on purpose stops the resends: nothing is sent or saved after it", async () => {
  const a = await siapkan();
  let putus = true;
  a.atur = () => (putus ? "hilang" : undefined);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const u = userEvent.setup();
  buka(a);
  await pilihDanMulai(u);
  await waitFor(() => expect(a.kirim).toHaveLength(2));
  await pergiKeKas(u);
  const saatPergi = a.kirim.length;
  putus = false;
  await act(() => new Promise((r) => setTimeout(r, 1200)));
  expect(a.kirim).toHaveLength(saatPergi);
  expect(await a.riwayatHariIni(CV, 100, 0)).toHaveLength(0);
});
it("coming back while a save of the left run is on its way: no second run until it has settled, then a correct database gives LULUS", async () => {
  const a = await siapkan();
  let lepas = () => {};
  a.gerbang = new Promise((r) => { lepas = r; });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const u = userEvent.setup();
  render(<BrowserRouter>{aplikasi(a)}</BrowserRouter>);
  keAlamat("/uji-serentak");
  await pilihDanMulai(u);
  await waitFor(() => expect(a.kirim).toHaveLength(2));
  await pergiKeKas(u);
  keAlamat("/uji-serentak");
  await pilihDanMulai(u);
  await act(() => new Promise((r) => setTimeout(r, 30)));
  expect(a.kirim).toHaveLength(2);   // the press did nothing
  expect(screen.getByText(TUNGGU)).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Mulai uji" }).disabled).toBe(true);
  a.gerbang = null;
  lepas();
  await waitFor(() => expect(screen.queryByText(TUNGGU)).toBeNull());
  await u.click(screen.getByRole("button", { name: "Mulai uji" }));
  await screen.findByTestId("hasil-akhir", undefined, { timeout: 10_000 });
  // the two saves that landed late (3 units, Rp 45.000) are in the starting figures: 40 - 3 = 37, Rp 345.000
  expect(bukti("stok")).toContain("37 lembar dikurangi 19 lembar seharusnya 18 lembar, terbaca 18 lembar");
  expect(bukti("uang")).toContain("Rp 345.000 ditambah Rp 285.000 seharusnya Rp 630.000, terbaca Rp 630.000");
  expect(akhir()).toBe("HASIL: LULUS");
  window.history.replaceState(null, "", "/");
});
it("coming back while the left run waits for its resends: the second run is not disturbed by them", async () => {
  const a = await siapkan();
  a.atur = (x) => (x.ke <= 2 ? "hilang" : undefined);   // round A of the first run fails once
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const u = userEvent.setup();
  render(<BrowserRouter>{aplikasi(a)}</BrowserRouter>);
  keAlamat("/uji-serentak");
  await pilihDanMulai(u);
  await waitFor(() => expect(a.kirim).toHaveLength(2));
  await pergiKeKas(u);
  keAlamat("/uji-serentak");
  await screen.findByLabelText("Barang untuk uji");
  // round A of the second run is held a moment: resends of the first run that still went out would land inside it
  const asli = a.aksiSekali.bind(a);
  a.aksiSekali = async (...x) => { if (x[0] === "simpan_nota" && a.kirim.length < 6) await new Promise((r) => setTimeout(r, 400)); return asli(...x); };
  await waitFor(() => expect(screen.queryByText(TUNGGU)).toBeNull(), { timeout: 5_000 });
  await pilihDanMulai(u);
  await screen.findByTestId("hasil-akhir", undefined, { timeout: 10_000 });
  expect(bukti("stok")).toContain("40 lembar dikurangi 19 lembar seharusnya 21 lembar, terbaca 21 lembar");
  expect(akhir()).toBe("HASIL: LULUS");
  expect(a.kirim).toHaveLength(16);
  window.history.replaceState(null, "", "/");
});

// ---- [rev 3.56] a request without an answer ----
/** The first request (round A, 1 unit): saved, but every answer is lost. */
const semuaJawabanHilang = (a: Serentak, ke = 1) => {
  let kunci = "";
  a.atur = (x) => { if (x.ke === ke) kunci = x.kunci; return x.kunci === kunci ? "jawaban_hilang" : undefined; };
};
it("a nota that was saved although every answer was lost is looked up and counted: stock and drawer LULUS, the run GAGAL", async () => {
  const a = await siapkan();
  semuaJawabanHilang(a);
  await uji(a);
  expect(gagal()).toEqual(["permintaan", "ulang"]);
  expect(bukti("permintaan")).toContain("13 dari 14 permintaan berhasil, 13 nota berbeda (seharusnya 13). 1 nota tersimpan tetapi jawabannya tidak sampai");
  expect(bukti("nomor")).toMatch(/^LULUS.*13 nomor berbeda dari 13 nota.*berurutan$/);
  expect(bukti("stok")).toContain("40 lembar dikurangi 19 lembar seharusnya 21 lembar, terbaca 21 lembar");
  expect(bukti("uang")).toContain("Rp 300.000 ditambah Rp 285.000 seharusnya Rp 585.000, terbaca Rp 585.000");
  expect(screen.getAllByTestId("permintaan-uji")[0]!.textContent).toMatch(/Tidak ada jawaban, ternyata tersimpan: \S+-261207-00[12]$/);
  expect(akhir()).toBe("HASIL: GAGAL");
}, 20_000);
it("a request whose outcome cannot be looked up: stock and drawer cannot be judged, and are not called GAGAL", async () => {
  const a = await siapkan();
  semuaJawabanHilang(a);
  const asli = a.notaByKunci.bind(a);
  a.notaByKunci = async (toko, kunci) => { if (kunci === a.kirim[0]!.kunci) throw new GalatTransport("Failed to fetch", "other", null); return asli(toko, kunci); };
  await uji(a);
  expect(gagal()).toEqual(["permintaan", "ulang"]);
  expect(bukti("stok")).toBe("BELUM PASTI Stok turun tepatPapan Uji: tidak bisa dinilai, karena 1 permintaan tidak diketahui tersimpan atau tidak. Terbaca 21 lembar");
  expect(bukti("uang")).toBe("BELUM PASTI Uang laci naik tepattidak bisa dinilai, karena 1 permintaan tidak diketahui tersimpan atau tidak. Terbaca Rp 585.000");
  expect(screen.getAllByTestId("permintaan-uji")[0]!.textContent).toContain("Tidak ada jawaban, tidak diketahui tersimpan atau tidak");
  expect(akhir()).toBe("HASIL: GAGAL");
}, 20_000);
it("a save that lands while the figures are being read counts as not known", async () => {
  const a = await siapkan();
  let kunci = "";
  a.atur = (x) => { if (x.ke === 1) kunci = x.kunci; return x.kunci === kunci ? "hilang" : undefined; };
  const asli = a.notaByKunci.bind(a);
  a.notaByKunci = async (toko, k) => {
    const n = await asli(toko, k);
    // the first look finds nothing; the request that was slow on its way is then saved after all
    if (k === kunci && n.length === 0) await AdapterPalsu.prototype.aksiSekali.call(a, "simpan_nota", CV, kunci, a.kirim[0]!.muatan);
    return n;
  };
  await uji(a);
  expect(gagal()).toEqual(["permintaan", "ulang"]);
  expect(bukti("stok")).toContain("tidak bisa dinilai");
  expect(bukti("uang")).toContain("tidak bisa dinilai");
}, 20_000);
it("figures that are wrong although every outcome is known are still GAGAL, also with a request without an answer", async () => {
  const a = await siapkan();
  semuaJawabanHilang(a);
  a.ubahKatalog = (b) => (a.kirim.length ? papanUji(b, () => "22") : b);
  await uji(a);
  expect(gagal()).toEqual(["permintaan", "stok", "ulang"]);
  expect(bukti("stok")).toContain("seharusnya 21 lembar, terbaca 22 lembar");
}, 20_000);
it("round C without any answer: the double send cannot be judged, it is not called GAGAL", async () => {
  const a = await siapkan();
  semuaJawabanHilang(a, 13);
  await uji(a);
  expect(gagal()).toEqual(["permintaan", "ulang"]);
  expect(bukti("kunci")).toMatch(/^BELUM PASTI.*tidak bisa dinilai/);
  expect(bukti("stok")).toContain("seharusnya 21 lembar, terbaca 21 lembar");
}, 20_000);
it("nothing was saved at all: the numbers and the double send have nothing to judge, only the requests are GAGAL", async () => {
  const a = await siapkan();
  a.atur = () => "tolak";
  await uji(a);
  expect(gagal()).toEqual(["permintaan", "ulang"]);
  expect(bukti("nomor")).toMatch(/^BELUM PASTI.*Tidak ada nota untuk dinilai$/);
  expect(bukti("kunci")).toMatch(/^BELUM PASTI/);
  expect(bukti("stok")).toContain("dikurangi 0 lembar seharusnya 40 lembar, terbaca 40 lembar");
  expect(akhir()).toBe("HASIL: GAGAL");
});
it("stock and drawer that cannot be read after the run: not judged, and the result is not LULUS", async () => {
  const a = await siapkan();
  const katalog = a.katalogKasir.bind(a);
  const laci = a.sesiKasAktif.bind(a);
  const putus = () => { if (a.kirim.length) throw new GalatTransport("Failed to fetch", "other", null); };
  a.katalogKasir = async (...x) => { putus(); return katalog(...x); };
  a.sesiKasAktif = async (...x) => { putus(); return laci(...x); };
  await uji(a);
  expect(gagal()).toEqual([]);
  expect(bukti("stok")).toContain("Papan Uji: tidak bisa dinilai, karena stok tidak bisa dibaca setelah uji");
  expect(bukti("uang")).toContain("tidak bisa dinilai, karena laci tidak bisa dibaca setelah uji");
  expect(akhir()).toBe("HASIL: BELUM PASTI");
}, 20_000);

// ---- [rev 3.56] a slow database ----
it("a SIBUK answer wrote nothing: it is sent again with the same key, counted and shown; LULUS", async () => {
  const a = await siapkan();
  a.atur = (x) => (x.ke === 4 ? "sibuk" : undefined);
  await uji(a);
  expect(gagal()).toEqual([]);
  expect(akhir()).toBe("HASIL: LULUS");
  expect(a.kirim).toHaveLength(15);
  expect(a.kirim.filter((x) => x.kunci === a.kirim[3]!.kunci)).toHaveLength(2);
  expect(bukti("ulang")).toContain("1 dari 14 percobaan pertama gagal. 1 kiriman ulang: simpan bersamaan gagal lalu berhasil saat dikirim ulang, paling banyak 1 kali untuk satu permintaan. Jawaban SIBUK: 1 (catat untuk agen)");
  expect(screen.getAllByTestId("permintaan-uji")[3]!.textContent).toContain("dijawab SIBUK");
});
it("SIBUK until the last of the 12 tries: GAGAL with its code, and stock and drawer still judged", async () => {
  const a = await siapkan();
  let kunci = "";
  a.atur = (x) => { if (x.ke === 1) kunci = x.kunci; return x.kunci === kunci ? "sibuk" : undefined; };
  await uji(a);
  expect(a.kirim.filter((x) => x.kunci === kunci)).toHaveLength(12);
  expect(screen.getAllByTestId("permintaan-uji")[0]!.textContent).toContain("Ditolak: SIBUK, Sistem sibuk, coba lagi");
  expect(gagal()).toEqual(["permintaan", "ulang"]);
  expect(bukti("ulang")).toContain("Jawaban SIBUK: 12");
  expect(bukti("ulang")).toContain(BANYAK);
}, 20_000);
it("a request that needs 11 resends still ends LULUS, and the line says that it took many", async () => {
  const a = await siapkan();
  let kunci = ""; let n = 0;
  a.atur = (x) => { if (x.ke === 1) kunci = x.kunci; return x.kunci === kunci && ++n <= 11 ? (n % 2 ? "sibuk" : "hilang") : undefined; };
  await uji(a);
  expect(akhir()).toBe("HASIL: LULUS");
  expect(bukti("ulang")).toContain("paling banyak 11 kali untuk satu permintaan. Jawaban SIBUK: 6 (catat untuk agen)");
  expect(bukti("ulang")).toContain(BANYAK);
}, 20_000);

// ---- [rev 3.56] what the page may say about saves that meet ----
const ARTI_LULUS = "LULUS berarti: tidak ada nota ganda, dan nomor, stok serta uang laci tepat setelah kiriman bersamaan dari perangkat ini.";
const BERSAMA = (n: number) => `LULUS Dikirim bersamaanRonde A: 2 kiriman berjalan bersamaan. Ronde B: paling banyak ${n} bersamaan. Diukur di perangkat ini; apakah keduanya bertemu di basis data dilihat dari catatan basis data, di luar halaman ini`;
it("the most requests of a round on their way together are measured on this device and shown before the resends; LULUS says what it means", async () => {
  const a = await siapkan();
  await uji(a);
  expect(bukti("bersamaan")).toBe(BERSAMA(10));
  expect(within(screen.getByTestId("hasil-uji")).getAllByTestId(/^bukti-/).map((x) => x.dataset.testid)).toEqual(ID_BUKTI.map((id) => `bukti-${id}`));
  expect(akhir()).toBe("HASIL: LULUS");
  expect(screen.getByTestId("hasil-akhir").nextElementSibling!.textContent).toBe(ARTI_LULUS);
});
it("requests that did not run together on this device: that line and the result are BELUM PASTI, everything else LULUS", async () => {
  const a = await siapkan();
  // the page's clock, read when a request leaves and when it ends (a round: all leave, then all end, in order). Round A: each starts as the
  // one before it ends (10 ms each); round B: the first two overlap by 5 ms, the others follow one another
  const berurutan = (n: number) => [...Array(n).keys()].map((i) => i * 10).concat([...Array(n).keys()].map((i) => i * 10 + 10));
  const waktu = [...berurutan(2), ...berurutan(10)];
  waktu[4 + 10] = 15;
  pengaturanUji.jam = () => waktu.shift() ?? 0;
  await uji(a);
  expect(bukti("bersamaan")).toBe("BELUM PASTI Dikirim bersamaanKiriman tidak berjalan bersamaan dari perangkat ini (ronde A: 1, ronde B: 2), jadi uji ini belum membuktikan simpan bersamaan. Ulangi uji");
  expect(ID_BUKTI.filter((id) => !bukti(id).startsWith("LULUS"))).toEqual(["bersamaan"]);
  expect(akhir()).toBe("HASIL: BELUM PASTI");
  expect(screen.queryByText(ARTI_LULUS)).toBeNull();
});
it("a queue behind the adapter cannot be seen from the page: it does not claim that the database served saves at the same time", async () => {
  const a = await siapkan();
  let antre: Promise<unknown> = Promise.resolve();
  const asli = a.aksiSekali.bind(a);
  a.aksiSekali = (...x) => {
    if (x[0] !== "simpan_nota") return asli(...x);
    const p = antre.then(() => asli(...x));
    antre = p.catch(() => undefined);
    return p;
  };
  await uji(a);
  expect(a.puncak).toBe(1);   // the saves never met
  expect(document.body.textContent).not.toContain("basis data melayani");
  expect(bukti("ulang")).toContain("0 kiriman ulang: tidak ada percobaan simpan yang gagal");
  expect(bukti("bersamaan")).toContain("apakah keduanya bertemu di basis data dilihat dari catatan basis data, di luar halaman ini");
});

// ---- [rev 3.56] a try that was given up and is still on its way ----
const MASIH_ADA = "karena masih ada kiriman uji yang belum selesai";
/** The first try of the first request hangs until `lepas` and is given up; a faulty database then saves it as another nota. */
let lepasSisa = () => {};
afterEach(() => { lepasSisa(); });   // a failing test must not leave its send open for the next one
const cobaanTertahan = (a: Serentak) => {
  let lepas = () => {};
  const gerbang = new Promise<void>((r) => { lepas = r; });
  const asli = a.aksiSekali.bind(a);
  let n = 0;
  a.aksiSekali = async (...x) => {
    if (x[0] !== "simpan_nota" || ++n !== 1) return asli(...x);
    await gerbang;
    return AdapterPalsu.prototype.aksiSekali.call(a, x[0], x[1], kunciBaru(), x[3]);
  };
  lepasSisa = lepas;
  pengaturanUji.batasTry = 200;
  return () => act(async () => { lepas(); await gerbang; });
};
it("a given-up try is still on its way after the wait, all requests ended ok: notas, stock and drawer are not judged, never LULUS", async () => {
  const a = await siapkan();
  const lepas = cobaanTertahan(a);
  pengaturanUji.batasSelesai = 60;
  await uji(a);
  expect(akhir()).toBe("HASIL: BELUM PASTI");
  expect(gagal()).toEqual([]);
  expect(bukti("permintaan")).toBe(`BELUM PASTI Semua permintaan berhasil14 dari 14 permintaan berhasil, 13 nota berbeda (seharusnya 13). Tidak bisa dinilai, ${MASIH_ADA}`);
  expect(bukti("stok")).toBe(`BELUM PASTI Stok turun tepatPapan Uji: tidak bisa dinilai, ${MASIH_ADA}. Terbaca 21 lembar`);
  expect(bukti("uang")).toBe(`BELUM PASTI Uang laci naik tepattidak bisa dinilai, ${MASIH_ADA}. Terbaca Rp 585.000`);
  expect(screen.getByText(TUNGGU)).toBeTruthy();
  // the late save: a 14th nota, which the result never denied
  await lepas();
  await waitFor(() => expect(screen.queryByText(TUNGGU)).toBeNull());
  expect(await a.riwayatHariIni(CV, 100, 0)).toHaveLength(14);
  expect(akhir()).toBe("HASIL: BELUM PASTI");
});
it("a given-up try that lands within the wait is in the figures: the second nota it saved makes stock and drawer GAGAL", async () => {
  const a = await siapkan();
  const lepas = cobaanTertahan(a);
  buka(a);
  await pilihDanMulai(userEvent.setup());
  await waitFor(() => expect(a.kirim).toHaveLength(14), { timeout: 5_000 });
  await lepas();
  await screen.findByTestId("hasil-akhir", undefined, { timeout: 10_000 });
  expect(gagal()).toEqual(["stok", "uang"]);
  expect(bukti("stok")).toContain("seharusnya 21 lembar, terbaca 20 lembar");
  expect(bukti("uang")).toContain("seharusnya Rp 585.000, terbaca Rp 600.000");
  expect(akhir()).toBe("HASIL: GAGAL");
});
it("a refusal stays GAGAL while a given-up try is still on its way", async () => {
  const a = await siapkan();
  const lepas = cobaanTertahan(a);
  pengaturanUji.batasSelesai = 60;
  // 1: the 2nd request of round A; 2: the resend of the one whose first try hangs
  a.atur = (x) => (x.ke === 2 ? "tolak" : undefined);
  await uji(a);
  expect(bukti("permintaan")).toMatch(/^BELUM PASTI.*13 dari 14 permintaan berhasil/);
  expect(bukti("stok")).toContain(MASIH_ADA);
  expect(gagal()).toEqual(["ulang"]);
  expect(akhir()).toBe("HASIL: GAGAL");
  await lepas();
});
