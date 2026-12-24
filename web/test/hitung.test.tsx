// The count-link phone page (4.9, 7.6): served without a sign-in, a typed list that survives a reload, the
// quantity entry rule, one key for a send however often it is resent, every refusal's Indonesian text, and a
// kept list cleared only by a confirmed send. Fake backend only; every name and number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BrowserRouter, MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Akar } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { bacaQty, bacaSimpanan, kodeDariHash, kunciSimpanan, pengaturanHitung, RAHASIA_43, type MasukanKirimTautan, type Simpanan, ukurSelisihJam } from "../src/data/hitung.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { KODE_HITUNG_PALSU } from "../src/data/palsu-hitung.ts";
import { Hitung } from "../src/hal/Hitung.tsx";
import { SEKARANG } from "./bantu.ts";

const ALAMAT = `/hitung#k=${KODE_HITUNG_PALSU}`;
const KUNCI_DAFTAR = /^pos:hitung:daftar:/;
const kunciDaftar = () => Object.keys(localStorage).filter((k) => KUNCI_DAFTAR.test(k));
const sibuk = () => new GalatTransport("SIBUK", "resource-exhausted", null);

beforeEach(() => {
  // the phone's clock is the server's: the list takes no typing on a clock that is more than 2 minutes wrong
  vi.useFakeTimers({ toFake: ["Date"], now: SEKARANG });
  pengaturanHitung.jeda = [1, 1, 1];
  pengaturanHitung.acak = () => 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  pengaturanHitung.batasTry = 60_000;
});

/** The page on a fake that is NOT signed in (the page needs no user). */
function halaman(a = new AdapterPalsu({ sekarang: () => SEKARANG }), alamat = ALAMAT) {
  const r = render(<MemoryRouter initialEntries={[alamat]}><Hitung adapter={a} /></MemoryRouter>);
  return { a, ...r };
}
const jumlah = (nama: string) => screen.findByLabelText(`Jumlah ${nama}`);
const HPL = "HPL Putih Doff 0,8mm";
const EDG = "Edging PVC Putih 22 mm";
const LEM = "Lem Kuning 1 kg";

/** Spies on the send and records every body it was given. */
function rekam(a: AdapterPalsu) {
  const panggilan: MasukanKirimTautan[] = [];
  const asli = a.kirimTautanHitung.bind(a);
  vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
    panggilan.push(structuredClone(m));
    return asli(m);
  });
  return panggilan;
}

async function isiLalu(u: ReturnType<typeof userEvent.setup>, nama: string, teks: string) {
  await u.type(await jumlah(nama), teks);
}
async function keRingkasan(u: ReturnType<typeof userEvent.setup>) {
  await u.click(screen.getByRole("button", { name: /Periksa dan kirim/ }));
  await screen.findByRole("heading", { name: "Periksa hitungan" });
}

describe("the phone count box shows dots while typed", () => {
  it("1250 digit by digit shows 1.250 after the 4th key; a typed dot is left as typed and still refused as ambiguous", async () => {
    const u = userEvent.setup();
    halaman();
    const k = await jumlah(HPL) as HTMLInputElement;
    const nilai: string[] = [];
    for (const ch of "1250,5") { await u.type(k, ch); nilai.push(k.value); }
    expect(nilai).toEqual(["1", "12", "125", "1.250", "1.250,", "1.250,5"]);
    await u.clear(k);
    for (const ch of "1.000") await u.type(k, ch);
    expect(k.value).toBe("1.000");
    expect(k.getAttribute("aria-invalid")).toBe("true");
    await u.clear(k);
    for (const ch of "1.250") await u.type(k, ch);
    expect(k.value).toBe("1.250");   // a typed dot stays a typed dot here (not grouped, not turned into a comma)
    expect(k.getAttribute("aria-invalid")).toBe("true");   // refused as ambiguous (TITIK_RIBUAN), never read as 1250 or 1,25
    await u.clear(k);
    for (const ch of "1250") await u.type(k, ch);
    expect(k.value).toBe("1.250");
    expect(k.getAttribute("aria-invalid")).not.toBe("true");   // the same digits typed without a dot count 1250
  });
});

describe("without a sign-in", () => {
  it("renders the count page through the root without watching the sign-in or reading the user", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const pantau = vi.spyOn(a, "pantauMasuk");
    const saya = vi.spyOn(a, "siapaSaya");
    const katalog = vi.spyOn(a, "katalogKasir");
    render(<MemoryRouter initialEntries={[ALAMAT]}><Akar adapter={a} /></MemoryRouter>);
    expect(await screen.findByRole("heading", { name: "Hitung contoh akhir tahun" })).toBeTruthy();
    expect(screen.getByText("Penghitung:", { exact: false })).toBeTruthy();
    expect(screen.queryByRole("form", { name: "Masuk" })).toBeNull();
    expect(pantau).not.toHaveBeenCalled();
    expect(saya).not.toHaveBeenCalled();
    expect(katalog).not.toHaveBeenCalled();
  });

  it("leaves the gate alone for every other route: signed out shows the sign-in, signed in shows the screen", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { unmount } = render(<MemoryRouter initialEntries={["/riwayat"]}><Akar adapter={a} /></MemoryRouter>);
    expect(await screen.findByRole("form", { name: "Masuk" })).toBeTruthy();
    unmount();
    await a.masuk("kasir@contoh.test", "sandi123");
    localStorage.setItem("pos:perangkat", "PC kasir");
    render(<MemoryRouter initialEntries={["/riwayat"]}><Akar adapter={a} projek="uji" /></MemoryRouter>);
    expect(await screen.findByRole("link", { name: "Kasir" })).toBeTruthy();
  });

  it("reads the code from the fragment, removes it from the address, and still opens after a reload", async () => {
    window.history.pushState({}, "", ALAMAT);
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const buka = vi.spyOn(a, "bukaTautanHitung");
    const { unmount } = render(<BrowserRouter><Hitung adapter={a} /></BrowserRouter>);
    expect(await screen.findByRole("heading", { name: "Hitung contoh akhir tahun" })).toBeTruthy();
    expect(buka.mock.calls[0]![0]).toBe(KODE_HITUNG_PALSU);
    await waitFor(() => expect(window.location.hash).toBe(""));
    expect(window.location.pathname).toBe("/hitung");
    unmount();
    // a reload has no fragment any more: the tab's kept code opens the link again
    render(<BrowserRouter><Hitung adapter={a} /></BrowserRouter>);
    expect(await screen.findByRole("heading", { name: "Hitung contoh akhir tahun" })).toBeTruthy();
    window.history.pushState({}, "", "/");
  });

  it("says so when the address carries no code at all", () => {
    halaman(undefined, "/hitung");
    expect(screen.getByText(/Tautan hitung tidak lengkap/)).toBeTruthy();
  });

  it("makes the device secret once (43 base64url characters), keeps it and sends it", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { unmount } = halaman(a);
    await screen.findByRole("heading", { name: "Hitung contoh akhir tahun" });
    const dulu = localStorage.getItem("pos:hitung:perangkat");
    expect(dulu).toMatch(RAHASIA_43);
    expect(a.hitung.pembukaan[0]!.perangkat).toBe(dulu);
    unmount();
    halaman(a);
    await screen.findByRole("heading", { name: "Hitung contoh akhir tahun" });
    expect(localStorage.getItem("pos:hitung:perangkat")).toBe(dulu);
    expect(a.hitung.pembukaan[1]!.perangkat).toBe(dulu);
  });
});

describe("what the counter sees", () => {
  it("shows the toko, the counter, each item with its code, old Toqoo name and base unit, and the units to pick", async () => {
    halaman();
    await jumlah(HPL);
    expect(screen.getByText("CV Contoh Jaya")).toBeTruthy();
    expect(screen.getByText("Pak Contoh")).toBeTruthy();
    expect(screen.getByText("Nama lama: HPL PTH DOF")).toBeTruthy();
    expect(screen.getAllByText(/satuan dasar lembar/).length).toBeGreaterThan(0);
    expect(screen.getByText(/boleh pecahan/)).toBeTruthy();
    expect(within(screen.getByLabelText(`Satuan ${LEM}`)).getAllByRole("option").map((o) => o.textContent)).toEqual(["kaleng", "dus (12)"]);
    const kolom = screen.getByLabelText(`Jumlah ${HPL}`) as HTMLInputElement;
    expect(kolom.getAttribute("inputmode")).toBe("decimal");
  });

  it("searches by name, code or old Toqoo name", async () => {
    const u = userEvent.setup();
    halaman();
    await jumlah(HPL);
    await u.type(screen.getByRole("searchbox", { name: "Cari barang" }), "pth dof");
    expect(screen.getByLabelText(`Jumlah ${HPL}`)).toBeTruthy();
    expect(screen.queryByLabelText(`Jumlah ${EDG}`)).toBeNull();
    await u.clear(screen.getByRole("searchbox", { name: "Cari barang" }));
    await u.type(screen.getByRole("searchbox", { name: "Cari barang" }), "edg-0022");
    expect(screen.getByLabelText(`Jumlah ${EDG}`)).toBeTruthy();
    expect(screen.queryByLabelText(`Jumlah ${HPL}`)).toBeNull();
  });
});

describe("entry validation", () => {
  it("refuses a decimal for an item that does not take one, and shows the text of QTY_HARUS_BULAT", async () => {
    const u = userEvent.setup();
    halaman();
    await isiLalu(u, HPL, "2,5");
    expect(screen.getByText(PESAN_KODE.QTY_HARUS_BULAT!)).toBeTruthy();
    expect(screen.getByLabelText(`Jumlah ${HPL}`).getAttribute("aria-invalid")).toBe("true");
    await keRingkasan(u);
    expect((screen.getByRole("button", { name: /Kirim hitungan/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("accepts a comma or a dot for an item that takes decimals, and shows the count with a comma", async () => {
    const u = userEvent.setup();
    const { a } = halaman();
    const panggilan = rekam(a);
    await isiLalu(u, EDG, "12,5");
    await isiLalu(u, LEM, "3.5");       // a dot and one digit at the end is a decimal mark (English keypad): refused for a whole item
    expect(screen.getByText(PESAN_KODE.QTY_HARUS_BULAT!)).toBeTruthy();
    await u.clear(await jumlah(LEM));
    await u.type(await jumlah(LEM), "3.0");
    expect(screen.queryByRole("alert")).toBeNull();
    await keRingkasan(u);
    expect(screen.getByText("12,5 meter")).toBeTruthy();
    expect(screen.getByText("3 kaleng")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan[0]!.baris.map((b) => b.qty).sort()).toEqual(["12.5", "3"]);
  });

  it("refuses a second decimal and non-numbers, but zero is a count", async () => {
    const u = userEvent.setup();
    halaman();
    await isiLalu(u, EDG, "1,25");
    expect(screen.getByText(PESAN_KODE.QTY_PECAHAN_TIDAK_VALID!)).toBeTruthy();
    await u.clear(await jumlah(EDG));
    await u.type(await jumlah(EDG), "abc");
    expect(screen.getByText("Tulis angka saja, misalnya 12 atau 12,5")).toBeTruthy();
    await u.clear(await jumlah(EDG));
    await u.type(await jumlah(EDG), "0");
    expect(screen.queryByRole("alert")).toBeNull();
    await keRingkasan(u);
    expect(screen.getByText("0 meter")).toBeTruthy();
  });

  it("refuses a dot followed by three digits as ambiguous, with what to type instead (decision 259)", async () => {
    const u = userEvent.setup();
    halaman();
    await isiLalu(u, HPL, "1.000");
    expect(screen.getByText("Tulis tanpa titik ribuan, misalnya 1000")).toBeTruthy();
    await isiLalu(u, EDG, "2.500");
    expect(screen.getByText("Tulis tanpa titik ribuan, misalnya 2500, atau 2,5")).toBeTruthy();
    await keRingkasan(u);
    expect((screen.getByRole("button", { name: /Kirim hitungan/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(/Tulis tanpa titik ribuan/)).toHaveLength(2);
  });

  it("decision 259 on the typed text: comma or a short dot is the decimal mark, 1.000 and 2.500 are refused, inner spaces are refused", () => {
    const salah = (kode: string, pesan?: string) => (pesan ? { jenis: "salah", kode, pesan } : { jenis: "salah", kode });
    expect(bacaQty("1.000", false)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 1000"));
    expect(bacaQty("2.500", false)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 2500"));
    expect(bacaQty("2.500", true)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 2500, atau 2,5"));
    expect(bacaQty("2.500", undefined)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 2500, atau 2,5"));
    expect(bacaQty("1.250", true)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 1250"));   // 1,25 is not a reading
    expect(bacaQty("12.5", true)).toEqual({ jenis: "ok", qty: "12.5" });
    expect(bacaQty("12.50", true)).toEqual({ jenis: "ok", qty: "12.5" });
    expect(bacaQty("12.5", false)).toEqual(salah("QTY_HARUS_BULAT"));
    expect(bacaQty("1.25", true)).toEqual(salah("QTY_PECAHAN_TIDAK_VALID"));
    expect(bacaQty("1,000", true)).toEqual({ jenis: "ok", qty: "1" });            // a comma is always the decimal mark
    expect(bacaQty("1,234", true)).toEqual(salah("QTY_PECAHAN_TIDAK_VALID"));
    expect(bacaQty("1 2", false)).toEqual(salah("KETIKAN_SALAH"));
    expect(bacaQty("1 000", false)).toEqual(salah("KETIKAN_SALAH"));
    expect(bacaQty(" 7 ", false)).toEqual({ jenis: "ok", qty: "7" });             // outer spaces are only trimmed
    expect(bacaQty("1.234,5", true)).toEqual(salah("KETIKAN_SALAH"));
    expect(bacaQty("1,234.5", true)).toEqual(salah("KETIKAN_SALAH"));
    expect(bacaQty("1.000.000", true)).toEqual(salah("KETIKAN_SALAH"));
    expect(bacaQty("0.500", true)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 500, atau 0,5"));
    // [rev 3.12] a dot is a decimal mark only with 1 or 2 digits after it: 3 or more are refused, never read as a decimal
    expect(bacaQty("1.0000", false)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 10000"));
    expect(bacaQty("10.0000", true)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 100000"));
    expect(bacaQty("2.5000", true)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 25000, atau 2,5"));
    expect(bacaQty("1.00000", undefined)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan, misalnya 100000"));
    // an integer reading of 0 is no example
    expect(bacaQty(".000", true)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan"));
    expect(bacaQty("0.0000", false)).toEqual(salah("TITIK_RIBUAN", "Tulis tanpa titik ribuan"));
    // the comma stays the decimal mark, whatever follows it
    expect(bacaQty("1,0000", false)).toEqual({ jenis: "ok", qty: "1" });
  });

  it("applies the whole-base-quantity rule to a unit whose isi is not whole (qty * isi)", () => {
    expect(bacaQty("1", false, 0.5)).toEqual({ jenis: "salah", kode: "QTY_HARUS_BULAT" });
    expect(bacaQty("2", false, 0.5)).toEqual({ jenis: "ok", qty: "2" });
    expect(bacaQty("1", true, 0.5)).toEqual({ jenis: "ok", qty: "1" });
  });

  it("reads typed text: comma, dot, leading comma, trailing zeros, leading zeros, empty; and leaves the decimal rule to the server when the item does not say", () => {
    expect(bacaQty("12,5", true)).toEqual({ jenis: "ok", qty: "12.5" });
    expect(bacaQty("12.5", undefined)).toEqual({ jenis: "ok", qty: "12.5" });
    expect(bacaQty(",5", undefined)).toEqual({ jenis: "ok", qty: "0.5" });
    expect(bacaQty("12,50", true)).toEqual({ jenis: "ok", qty: "12.5" });
    expect(bacaQty("12,0", false)).toEqual({ jenis: "ok", qty: "12" });
    expect(bacaQty("007", false)).toEqual({ jenis: "ok", qty: "7" });
    expect(bacaQty("12,", false)).toEqual({ jenis: "ok", qty: "12" });
    expect(bacaQty("  ", true)).toEqual({ jenis: "kosong" });
    expect(bacaQty(",", true)).toEqual({ jenis: "salah", kode: "KETIKAN_SALAH" });
    expect(bacaQty("1,2,3", true)).toEqual({ jenis: "salah", kode: "KETIKAN_SALAH" });
    expect(bacaQty("123456789012", true)).toEqual({ jenis: "salah", kode: "QTY_TIDAK_VALID" });
    expect(bacaQty("2,5", false)).toEqual({ jenis: "salah", kode: "QTY_HARUS_BULAT" });
  });

  it("parses the fragment strictly", () => {
    expect(kodeDariHash(`#k=${KODE_HITUNG_PALSU}`)).toBe(KODE_HITUNG_PALSU);
    expect(kodeDariHash("#k=pendek")).toBeNull();
    expect(kodeDariHash("")).toBeNull();
    expect(kodeDariHash(`#x=${KODE_HITUNG_PALSU}`)).toBeNull();
  });
});

describe("the kept list", () => {
  it("survives a remount, keeps its unit, and is cleared only by a confirmed send", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { unmount } = halaman(a);
    await isiLalu(u, HPL, "7");
    await u.selectOptions(screen.getByLabelText(`Satuan ${LEM}`), "dus (12)");
    await isiLalu(u, LEM, "2");
    expect(kunciDaftar()).toHaveLength(1);
    unmount();
    // a dead battery, a reload: the same link opened again
    halaman(a);
    expect(((await jumlah(HPL)) as HTMLInputElement).value).toBe("7");
    expect((screen.getByLabelText(`Jumlah ${LEM}`) as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText(`Satuan ${LEM}`) as HTMLSelectElement).selectedOptions[0]!.textContent).toBe("dus (12)");
    expect(screen.getByText(/Hitungan Anda tersimpan di ponsel ini sampai terkirim/)).toBeTruthy();
    expect(kunciDaftar()).toHaveLength(1);
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(kunciDaftar()).toHaveLength(0);
    expect(localStorage.getItem("pos:hitung:perangkat")).toMatch(RAHASIA_43);
  });

  it("a refused or unanswered send does not clear it", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    vi.spyOn(a, "kirimTautanHitung").mockRejectedValue(new GalatTransport("Failed to fetch"));
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Belum ada jawaban dari server/);
    expect(kunciDaftar()).toHaveLength(1);
  });

  it("keeps the rows of each area apart: the same item counted in two areas is two rows", async () => {
    const u = userEvent.setup();
    const { a } = halaman();
    const panggilan = rekam(a);
    await isiLalu(u, HPL, "4");
    await u.click(screen.getByRole("button", { name: "Toko" }));
    expect((screen.getByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("");
    await isiLalu(u, HPL, "6");
    await keRingkasan(u);
    expect(within(screen.getByRole("region", { name: "Area Gudang" })).getByText("4 lembar")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Area Toko" })).getByText("6 lembar")).toBeTruthy();
    await u.click(screen.getByRole("button", { name: /Kirim hitungan \(2 baris\)/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan[0]!.baris.map((b) => [b.area, b.qty])).toEqual(expect.arrayContaining([["Gudang", "4"], ["Toko", "6"]]));
    expect(panggilan[0]!.baris.every((b) => /^\d{4}-\d{2}-\d{2}T/.test(b.diketik_pada))).toBe(true);
  });

  it("warns about an area with no count before the one send", async () => {
    const u = userEvent.setup();
    halaman();
    await isiLalu(u, HPL, "4");
    await keRingkasan(u);
    expect(within(screen.getByRole("region", { name: "Area Toko" })).getByText("Belum ada hitungan di area ini.")).toBeTruthy();
    expect(screen.getByText("Setelah dikirim, tautan ini tidak bisa dipakai lagi.")).toBeTruthy();
  });
});

describe("one key for a send", () => {
  it("resends a lost answer with the same key and body", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const panggilan: MasukanKirimTautan[] = [];
    const asli = a.kirimTautanHitung.bind(a);
    let n = 0;
    vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
      panggilan.push(structuredClone(m));
      if (++n <= 2) throw new GalatTransport("Failed to fetch");
      return asli(m);
    });
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan).toHaveLength(3);
    expect(new Set(panggilan.map((p) => p.kunci)).size).toBe(1);
    expect(new Set(panggilan.map((p) => JSON.stringify([p.waktu_kirim_ponsel, p.baris]))).size).toBe(1);
    expect(panggilan[0]!.kunci).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it("decision 281: the count page's per-try limit is 60 s (the count-link function may take up to about 50 s), longer than the 30 s of the other sends", async () => {
    vi.resetModules();
    const baru = await import("../src/data/hitung.ts");
    expect(baru.pengaturanHitung.batasTry).toBe(60_000);
    expect(baru.pengaturanHitung.batasTry).toBeGreaterThan(50_000);
  });

  it("decision 281: a try that never answers is given up after the limit and the same key goes again; the page is never left on \"Mengirim…\"", async () => {
    pengaturanHitung.batasTry = 20;
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const panggilan: MasukanKirimTautan[] = [];
    const asli = a.kirimTautanHitung.bind(a);
    let n = 0;
    vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
      panggilan.push(structuredClone(m));
      if (++n === 1) return new Promise<never>(() => {});            // no answer, no error
      return asli(m);
    });
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan).toHaveLength(2);
    expect(new Set(panggilan.map((p) => p.kunci)).size).toBe(1);
    expect(new Set(panggilan.map((p) => JSON.stringify([p.waktu_kirim_ponsel, p.baris]))).size).toBe(1);
  });

  it("decision 281: when every try hangs the page says there is no answer yet and offers Kirim ulang, which sends the same key", async () => {
    pengaturanHitung.batasTry = 20;
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const panggilan: MasukanKirimTautan[] = [];
    const asli = a.kirimTautanHitung.bind(a);
    let hang = true;
    vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
      panggilan.push(structuredClone(m));
      if (hang) return new Promise<never>(() => {});
      return asli(m);
    });
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Belum ada jawaban dari server/);
    expect(screen.queryByText("Mengirim…")).toBeNull();
    expect(panggilan).toHaveLength(4);
    expect(kunciDaftar()).toHaveLength(1);
    hang = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(new Set(panggilan.map((p) => p.kunci)).size).toBe(1);
  });

  it("after every resend failed, the button sends once more under the same key; the replay is an ok", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const panggilan = rekam(a);
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    a.putus = true;
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Belum ada jawaban dari server/);
    expect(panggilan).toHaveLength(4);           // the first try and three resends
    a.putus = false;
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan).toHaveLength(5);
    expect(new Set(panggilan.map((p) => p.kunci)).size).toBe(1);
  });

  it("a send that arrived but whose answer was lost: after a reload the same key replays and clears the list", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const panggilan: MasukanKirimTautan[] = [];
    const asli = a.kirimTautanHitung.bind(a);
    vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
      panggilan.push(structuredClone(m));
      const h = await asli(m);
      if (panggilan.length <= 4) throw new GalatTransport("Failed to fetch");   // the answer never came back
      return h;
    });
    const { unmount } = halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Belum ada jawaban dari server/);
    unmount();
    halaman(a);
    // the link is used now: the open is refused, and the kept send is offered again
    await screen.findByText(PESAN_KODE.TAUTAN_SUDAH_DIPAKAI!);
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(new Set(panggilan.map((p) => p.kunci)).size).toBe(1);
    expect(a.hitung.barisTerima).toHaveLength(1);
    expect(kunciDaftar()).toHaveLength(0);
  });

  it("going back to look at the list without changing it keeps the key", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const panggilan: MasukanKirimTautan[] = [];
    const asli = a.kirimTautanHitung.bind(a);
    vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
      panggilan.push(structuredClone(m));
      return panggilan.length === 1 ? { jawaban: tolak("MUATAN_TIDAK_VALID") as never } : asli(m);
    });
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await u.click(await screen.findByRole("button", { name: "Perbaiki hitungan" }));
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan).toHaveLength(2);
    expect(panggilan[1]!.kunci).toBe(panggilan[0]!.kunci);
    expect(panggilan[1]!.waktu_kirim_ponsel).toBe(panggilan[0]!.waktu_kirim_ponsel);
  });

  it("SIBUK on a send: waits, and Kirim ulang uses the same key", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const panggilan: MasukanKirimTautan[] = [];
    const asli = a.kirimTautanHitung.bind(a);
    let n = 0;
    vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
      panggilan.push(structuredClone(m));
      if (++n === 1) throw sibuk();
      return asli(m);
    });
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Sistem sibuk, coba lagi\. Tunggu sebentar/);
    expect(panggilan).toHaveLength(1);           // no automatic resend into a throttle
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan[1]!.kunci).toBe(panggilan[0]!.kunci);
  });
});

const tolak = (kode: string, rincian: Record<string, unknown> | null = null) => ({
  ok: false, kode, pesan: PESAN_KODE[kode] ?? kode, aksi: "x", kunci: "k", ulangan: false, ref_galat: null, data: null, rincian, peringatan: [],
});

describe("every refusal shows its text", () => {
  const MATI = ["TAUTAN_TIDAK_BERLAKU", "TAUTAN_KEDALUWARSA", "TAUTAN_SUDAH_DIPAKAI", "TAUTAN_PERANGKAT_LAIN"];

  it.each(MATI)("%s on open: its text, the way to a new link, and the kept list stays", async (kode) => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    vi.spyOn(a, "bukaTautanHitung").mockResolvedValue({ jawaban: tolak(kode) as never });
    halaman(a);
    expect(await screen.findByText(PESAN_KODE[kode]!)).toBeTruthy();
    expect(screen.getByText("Minta tautan baru ke pemilik")).toBeTruthy();
  });

  it("a dead link keeps the list on the phone and says so", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const u = userEvent.setup();
    const { unmount } = halaman(a);
    await isiLalu(u, HPL, "7");
    unmount();
    vi.spyOn(a, "bukaTautanHitung").mockResolvedValue({ jawaban: tolak("TAUTAN_KEDALUWARSA") as never });
    halaman(a);
    expect(await screen.findByText(/tetap tersimpan di ponsel ini/)).toBeTruthy();
    expect(kunciDaftar()).toHaveLength(1);
  });

  it("an unknown code is TAUTAN_TIDAK_BERLAKU from the fake as from the function", async () => {
    halaman(undefined, `/hitung#k=${"A".repeat(43)}`);
    expect(await screen.findByText(PESAN_KODE.TAUTAN_TIDAK_BERLAKU!)).toBeTruthy();
  });

  it("SIBUK or no connection on open: the text and a button to try again", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const buka = vi.spyOn(a, "bukaTautanHitung").mockRejectedValueOnce(sibuk());
    const u = userEvent.setup();
    halaman(a);
    expect(await screen.findByText(/Sistem sibuk, coba lagi\. Tunggu sebentar/)).toBeTruthy();
    await u.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("heading", { name: "Hitung contoh akhir tahun" })).toBeTruthy();
    buka.mockRejectedValueOnce(new GalatTransport("Failed to fetch"));
    a.putus = true;
    const { unmount } = halaman(a);
    expect(await screen.findAllByText(/Tidak ada koneksi/)).toBeTruthy();
    unmount();
  });

  const KIRIM = [
    ...MATI, "BARIS_HITUNG_TERLALU_BANYAK", "BARIS_HITUNG_AREA_LAIN", "BARANG_TOKO_LAIN", "SATUAN_TIDAK_VALID", "QTY_HARUS_BULAT",
    "QTY_PECAHAN_TIDAK_VALID", "QTY_TIDAK_VALID", "MUATAN_TIDAK_VALID", "KUNCI_SUDAH_DIPAKAI", "GALAT_SISTEM",
  ];
  it.each(KIRIM)("%s on send: its text, with its code", async (kode) => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    vi.spyOn(a, "kirimTautanHitung").mockResolvedValue({ jawaban: tolak(kode) as never });
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    const alarm = await screen.findByRole("alert");
    expect(within(alarm).getByText(PESAN_KODE[kode]!)).toBeTruthy();
    expect(within(alarm).getByText(kode)).toBeTruthy();
    expect(kunciDaftar()).toHaveLength(1);
    if (MATI.includes(kode)) expect(within(alarm).getByText("Minta tautan baru ke pemilik")).toBeTruthy();
  });

  it("names the bad rows of a refused count, and a corrected list is sent under a new key", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const panggilan = rekam(a);
    // the page believes the item takes decimals (as the real function leaves it open); the fake knows better
    const asli = a.bukaTautanHitung.bind(a);
    vi.spyOn(a, "bukaTautanHitung").mockImplementation(async (k, p) => {
      const h = await asli(k, p);
      return { ...h, barang: h.barang?.map(({ pecahan_boleh: _p, ...b }) => b) };
    });
    halaman(a);
    await isiLalu(u, HPL, "2,5");
    expect(screen.queryByRole("alert")).toBeNull();            // the page does not know: the server decides
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    const alarm = await screen.findByRole("alert");
    expect(within(alarm).getByText(PESAN_KODE.QTY_HARUS_BULAT!, { selector: "div" })).toBeTruthy();
    expect(within(alarm).getByText(`${HPL} (Gudang): ${PESAN_KODE.QTY_HARUS_BULAT}`)).toBeTruthy();
    expect(kunciDaftar()).toHaveLength(1);
    await u.click(within(alarm).getByRole("button", { name: "Perbaiki hitungan" }));
    await u.clear(await jumlah(HPL));
    await u.type(await jumlah(HPL), "3");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan).toHaveLength(2);
    expect(panggilan[1]!.kunci).not.toBe(panggilan[0]!.kunci);
  });
});

describe("a successful send", () => {
  it("shows the thanks, sends the rows as the function takes them, and clears the kept list", async () => {
    const u = userEvent.setup();
    const { a } = halaman();
    const panggilan = rekam(a);
    await isiLalu(u, HPL, "7");
    await isiLalu(u, EDG, "12,5");
    expect(kunciDaftar()).toHaveLength(1);
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan \(2 baris\)/ }));
    expect(await screen.findByRole("heading", { name: "Hitungan terkirim" })).toBeTruthy();
    expect(screen.getByText(/2 baris sudah diterima/)).toBeTruthy();
    expect(kunciDaftar()).toHaveLength(0);
    const p = panggilan[0]!;
    expect(p.kode).toBe(KODE_HITUNG_PALSU);
    expect(p.perangkat).toMatch(RAHASIA_43);
    expect(p.baris.map((b) => b.qty).sort()).toEqual(["12.5", "7"]);
    expect(a.hitung.barisTerima).toHaveLength(2);
  });

  it("shows the warning of a phone clock that does not match (WAKTU_PONSEL_DISESUAIKAN) and none when it does", async () => {
    const u = userEvent.setup();
    halaman();
    await jumlah(HPL);
    vi.setSystemTime(SEKARANG.getTime() + 10 * 60_000);   // set 10 minutes fast after the open, so the list still takes typing
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    expect(await screen.findByText(PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN!)).toBeTruthy();
  });

  it("no clock warning when the phone's clock is right", async () => {
    const u = userEvent.setup();
    halaman(new AdapterPalsu());
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(screen.queryByText(PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN!)).toBeNull();
  });
});

// ---- [rev 3.12] decision 260: an uncertain send locks the list ----

/** The ids of the sample link's items, as the open answer gives them. */
async function itemSampel(a: AdapterPalsu) {
  const h = await a.bukaTautanHitung(KODE_HITUNG_PALSU, "A".repeat(43));
  const cari = (kode: string) => h.barang!.find((b) => b.kode === kode)!;
  return { hpl: cari("HPL-0001"), edg: cari("EDG-0022"), lem: cari("LEM-0001") };
}
const baca = () => bacaSimpanan(KODE_HITUNG_PALSU);
const tulis = (s: Simpanan) => localStorage.setItem(kunciSimpanan(KODE_HITUNG_PALSU), JSON.stringify(s));

/** A fake whose send arrives but whose first `n` answers are lost. */
function jawabanHilang(a: AdapterPalsu, n: number) {
  const panggilan: MasukanKirimTautan[] = [];
  const asli = a.kirimTautanHitung.bind(a);
  vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
    panggilan.push(structuredClone(m));
    const h = await asli(m);
    if (panggilan.length <= n) throw new GalatTransport("Failed to fetch");
    return h;
  });
  return panggilan;
}

describe("a send whose outcome is unknown locks the list (decision 260)", () => {
  it("case C: the answer is lost after the send arrived; nothing can be edited, Kirim ulang replays it and says which rows were received", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const panggilan = jawabanHilang(a, 4);
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Belum ada jawaban dari server/);
    // locked: the notice, the frozen rows, no input, no way back to the list
    expect(screen.getByRole("heading", { name: "Pengiriman belum pasti" })).toBeTruthy();
    expect(screen.getByText("Pengiriman sebelumnya belum pasti. Kirim ulang dulu; setelah ada jawaban, Anda bisa mengubah hitungan.")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Baris yang dikirim" })).getByText("7 lembar")).toBeTruthy();
    expect(screen.queryByLabelText(`Jumlah ${EDG}`)).toBeNull();
    expect(screen.queryByRole("button", { name: "Kembali" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Periksa dan kirim/ })).toBeNull();
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    // the counter is told exactly what the server holds
    expect(within(screen.getByRole("region", { name: "Baris yang diterima" })).getByText("7 lembar")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Baris yang diterima" })).queryByText(/meter/)).toBeNull();
    expect(new Set(panggilan.map((p) => p.kunci)).size).toBe(1);
    expect(a.hitung.barisTerima.map((b) => b.qty)).toEqual(["7"]);
    expect(kunciDaftar()).toHaveLength(0);
  });

  it("stays locked after a reload while the link still opens (the send never arrived), and after SIBUK", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    vi.spyOn(a, "kirimTautanHitung").mockRejectedValue(new GalatTransport("Failed to fetch"));
    const { unmount } = halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Belum ada jawaban dari server/);
    unmount();
    const { unmount: lagi } = halaman(a);
    expect(await screen.findByRole("heading", { name: "Pengiriman belum pasti" })).toBeTruthy();
    expect(screen.queryByLabelText(`Jumlah ${HPL}`)).toBeNull();
    expect(baca().kirim?.tak_pasti).toBe(true);
    lagi();
    // SIBUK is not a definite answer either
    vi.mocked(a.kirimTautanHitung).mockRejectedValue(sibuk());
    localStorage.clear();
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Sistem sibuk, coba lagi\. Tunggu sebentar/);
    expect(screen.queryByLabelText(`Jumlah ${HPL}`)).toBeNull();
    expect(screen.getByRole("button", { name: "Kirim ulang" })).toBeTruthy();
  });

  it("a definite refusal unlocks the list again", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    vi.spyOn(a, "kirimTautanHitung").mockResolvedValue({ jawaban: tolak("MUATAN_TIDAK_VALID") as never });
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await u.click(await screen.findByRole("button", { name: "Perbaiki hitungan" }));
    expect(baca().kirim?.tak_pasti).toBe(false);
    await u.type(await jumlah(EDG), "3");
    expect(((await jumlah(EDG)) as HTMLInputElement).value).toBe("3");
  });

  // [rev 3.12] The function throws these before it writes anything: a definite refusal, never "outcome unknown"
  it.each([
    ["invalid-argument", "MUATAN_TIDAK_VALID", PESAN_KODE.MUATAN_TIDAK_VALID!],
    ["permission-denied", "ASAL_TIDAK_BOLEH", PESAN_KODE.GALAT_SISTEM!],
    ["failed-precondition", "GALAT_SISTEM", PESAN_KODE.GALAT_SISTEM!],
  ])("a thrown %s (%s) is a definite refusal: no resend, the list unlocked, the error shown", async (transport, pesan, teks) => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const kirim = vi.spyOn(a, "kirimTautanHitung").mockRejectedValue(new GalatTransport(pesan, transport, transport === "permission-denied" ? 403 : null));
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    expect(await screen.findByText(teks)).toBeTruthy();
    expect(screen.getByText(pesan, { selector: "span" })).toBeTruthy();       // the code under the text
    expect(kirim).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("heading", { name: "Pengiriman belum pasti" })).toBeNull();
    expect(baca().kirim?.tak_pasti).toBe(false);
    await u.click(screen.getByRole("button", { name: "Perbaiki hitungan" }));
    await u.type(await jumlah(EDG), "3");
    expect(((await jumlah(EDG)) as HTMLInputElement).value).toBe("3");
  });

  // [rev 3.12] (decision 260) once a try of a key ended unknown, that copy may have arrived: a later thrown
  // "definite" code (a proxy's 403, a redeploy) must not unlock the list, or an edit sent under a new key is lost
  it("a definite thrown code after an unknown try of the same key keeps the list locked, also after a reload", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const kirim = vi.spyOn(a, "kirimTautanHitung")
      .mockRejectedValueOnce(new GalatTransport("GALAT_SISTEM", "internal"))
      .mockRejectedValue(new GalatTransport("ASAL_TIDAK_BOLEH", "permission-denied", 403));
    const { unmount } = halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Belum ada jawaban dari server/);
    expect(screen.getByRole("heading", { name: "Pengiriman belum pasti" })).toBeTruthy();
    expect(new Set(kirim.mock.calls.map((c) => c[0].kunci)).size).toBe(1);
    expect(baca().kirim?.tak_pasti).toBe(true);
    expect(baca().kirim?.pernah_ragu).toBe(true);
    unmount();
    kirim.mockRejectedValue(new GalatTransport("MUATAN_TIDAK_VALID", "invalid-argument"));
    halaman(a);
    await u.click(await screen.findByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/Belum ada jawaban dari server/);
    expect(screen.getByRole("heading", { name: "Pengiriman belum pasti" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Perbaiki hitungan" })).toBeNull();
    expect(new Set(kirim.mock.calls.map((c) => c[0].kunci)).size).toBe(1);
    expect(baca().kirim?.tak_pasti).toBe(true);
  });

  it.each(["unavailable", "internal", "deadline-exceeded", "unknown"])("a thrown %s stays uncertain: resent with the same key, then locked", async (transport) => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const kirim = vi.spyOn(a, "kirimTautanHitung").mockRejectedValue(new GalatTransport("GALAT_SISTEM", transport));
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByText(/Belum ada jawaban dari server/);
    expect(kirim.mock.calls.length).toBeGreaterThan(1);
    expect(new Set(kirim.mock.calls.map((c) => c[0].kunci)).size).toBe(1);
    expect(screen.getByRole("heading", { name: "Pengiriman belum pasti" })).toBeTruthy();
    expect(baca().kirim?.tak_pasti).toBe(true);
  });

  it("[rev 3.12] more than 1,500 filled rows: refused on the page before a key is made; 1,500 may be sent", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const asli = a.bukaTautanHitung.bind(a);
    const banyak = Array.from({ length: 760 }, (_, i) => ({
      barang_id: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, kode: `UJI-${i}`, nama: `Barang Uji ${i}`, kategori: "Uji",
      satuan: [{ satuan_jual_id: `00000000-0000-4000-9000-${String(i).padStart(12, "0")}`, satuan: "pcs", isi: 1 }], nama_toqoo: null, pecahan_boleh: false,
    }));
    vi.spyOn(a, "bukaTautanHitung").mockImplementation(async (k, p) => {
      const h = await asli(k, p);
      return { ...h, barang: [...(h.barang ?? []), ...banyak] };
    });
    const kirim = rekam(a);
    const isian = (n: number) => Array.from({ length: n }, (_, i) => {
      const b = banyak[i % banyak.length]!;
      return { area: i < banyak.length ? "Gudang" : "Toko", barang_id: b.barang_id, satuan_jual_id: b.satuan[0]!.satuan_jual_id, teks: "1", pada: SEKARANG.toISOString() };
    });
    tulis({ versi: 1, kirim: null, isian: isian(1501) });
    const { unmount } = halaman(a);
    await jumlah(HPL);
    await keRingkasan(u);
    expect(screen.getByText("Terlalu banyak baris (1.501). Maksimal 1.500 baris per kiriman.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Kirim hitungan/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(kirim).toHaveLength(0);
    expect(baca().kirim).toBeNull();
    unmount();
    tulis({ versi: 1, kirim: null, isian: isian(1500) });
    halaman(a);
    await jumlah(HPL);
    await keRingkasan(u);
    expect(screen.queryByText(/Terlalu banyak baris/)).toBeNull();
    expect((screen.getByRole("button", { name: /Kirim hitungan \(1500 baris\)/ }) as HTMLButtonElement).disabled).toBe(false);
  }, 30_000);

  it("a new key refused as already used while an uncertain send is kept: the kept key is replayed and its rows shown", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { edg } = await itemSampel(a);
    const panggilan: MasukanKirimTautan[] = [];
    const asli = a.kirimTautanHitung.bind(a);
    const lama = { kunci: "11111111-1111-4111-8111-111111111111", waktu_kirim_ponsel: SEKARANG.toISOString(), tak_pasti: true,
      baris: [{ barang_id: edg.barang_id, satuan_jual_id: edg.satuan[0]!.satuan_jual_id, qty: "3", area: "Gudang", diketik_pada: SEKARANG.toISOString() }] };
    vi.spyOn(a, "kirimTautanHitung").mockImplementation(async (m) => {
      panggilan.push(structuredClone(m));
      if (panggilan.length === 1) {
        tulis({ ...baca(), kirim: lama });         // another tab made an uncertain send meanwhile
        return { jawaban: tolak("TAUTAN_SUDAH_DIPAKAI") as never };
      }
      return asli(m);
    });
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan.map((p) => p.kunci)[1]).toBe(lama.kunci);
    expect(within(screen.getByRole("region", { name: "Baris yang diterima" })).getByText("3 meter")).toBeTruthy();
    expect(a.hitung.barisTerima.map((b) => b.qty)).toEqual(["3"]);
  });

  it("a send made ready in another tab is adopted, not given a second key", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { edg } = await itemSampel(a);
    const panggilan = rekam(a);
    halaman(a);
    await isiLalu(u, HPL, "7");
    await keRingkasan(u);
    tulis({ ...baca(), kirim: { kunci: "22222222-2222-4222-8222-222222222222", waktu_kirim_ponsel: SEKARANG.toISOString(), tak_pasti: true,
      baris: [{ barang_id: edg.barang_id, satuan_jual_id: edg.satuan[0]!.satuan_jual_id, qty: "3", area: "Gudang", diketik_pada: SEKARANG.toISOString() }] } });
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    expect(await screen.findByRole("heading", { name: "Pengiriman belum pasti" })).toBeTruthy();
    expect(panggilan).toHaveLength(0);
  });
});

// ---- entries whose item left the list ----

describe("an old entry whose item is no longer on the list", () => {
  it("is dropped when the list loads and named; it does not block the send (probe B)", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { hpl, lem } = await itemSampel(a);
    const gone = "00000000-0000-4000-8000-0000000000ff";
    tulis({ versi: 1, kirim: null, isian: [
      { area: "Gudang", barang_id: gone, satuan_jual_id: "00000000-0000-4000-8000-0000000000fe", teks: "5", pada: SEKARANG.toISOString(), nama: "Barang Lama Contoh" },
      { area: "Gudang", barang_id: "00000000-0000-4000-8000-0000000000fd", satuan_jual_id: gone, teks: "", pada: SEKARANG.toISOString() },
      { area: "Gudang", barang_id: lem.barang_id, satuan_jual_id: gone, teks: "2", pada: SEKARANG.toISOString() },
      { area: "Gudang", barang_id: hpl.barang_id, satuan_jual_id: hpl.satuan[0]!.satuan_jual_id, teks: "4", pada: SEKARANG.toISOString() },
    ] });
    const panggilan = rekam(a);
    halaman(a);
    await jumlah(HPL);
    expect(screen.getByText(/2 isian lama dihapus karena barangnya tidak ada lagi di daftar: Barang Lama Contoh, LEM-0001/)).toBeTruthy();
    expect(baca().isian.map((x) => x.teks)).toEqual(["4"]);
    await keRingkasan(u);
    expect((screen.getByRole("button", { name: /Kirim hitungan/ }) as HTMLButtonElement).disabled).toBe(false);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan[0]!.baris.map((b) => b.qty)).toEqual(["4"]);
  });

  it("an empty entry for a gone item is dropped without a word", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    tulis({ versi: 1, kirim: null, isian: [
      { area: "Gudang", barang_id: "00000000-0000-4000-8000-0000000000ff", satuan_jual_id: "00000000-0000-4000-8000-0000000000fe", teks: "", pada: SEKARANG.toISOString() },
    ] });
    halaman(a);
    await jumlah(HPL);
    expect(screen.queryByText(/isian lama dihapus/)).toBeNull();
    expect(baca().isian).toEqual([]);
  });
});

// ---- a new link in the same browser ----

describe("a kept list of an earlier link for the same count", () => {
  const LAMA = "pos:hitung:daftar:tautan-lama";
  const META = { toko_nama: "CV Contoh Jaya", judul: "Hitung contoh akhir tahun", area: ["Gudang", "Lain"] };
  const TAWAR = "Ada hitungan tersimpan dari tautan sebelumnya untuk area ini. Pakai hitungan itu?";
  async function simpanLama(a: AdapterPalsu, ubah: Partial<Simpanan> = {}) {
    const { hpl, edg, lem } = await itemSampel(a);
    const e = (b: typeof hpl, area: string, teks: string) => ({ area, barang_id: b.barang_id, satuan_jual_id: b.satuan[0]!.satuan_jual_id, teks, pada: SEKARANG.toISOString(), nama: b.nama });
    const s: Simpanan = { versi: 1, kirim: null, tautan: { ...META, stok_opname_id: a.hitung.opnameId },
      isian: [e(hpl, "Gudang", "4"), e(lem, "Gudang", "2"), e(edg, "Lain", "9")], ...ubah };
    localStorage.setItem(LAMA, JSON.stringify(s));
    return { hpl, edg, lem };
  }

  it("offers it; Ya merges the rows of this link's areas (what is typed here wins), keeps the rest in the old list", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await simpanLama(a);
    halaman(a);
    expect(await screen.findByText(TAWAR)).toBeTruthy();
    expect(screen.getByText("2 barang")).toBeTruthy();            // the area Lain is not on this link
    await isiLalu(u, HPL, "7");
    await u.click(screen.getByRole("button", { name: "Ya" }));
    expect(screen.queryByText(TAWAR)).toBeNull();
    expect((screen.getByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("7");
    expect((screen.getByLabelText(`Jumlah ${LEM}`) as HTMLInputElement).value).toBe("2");
    expect(baca().isian.map((x) => [x.area, x.teks]).sort()).toEqual([["Gudang", "2"], ["Gudang", "7"]]);
    const sisa = JSON.parse(localStorage.getItem(LAMA)!) as Simpanan;
    expect(sisa.isian.map((x) => [x.area, x.teks])).toEqual([["Lain", "9"]]);
  });

  it("deletes the old list when every row was taken over", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { edg } = await simpanLama(a);
    const s = JSON.parse(localStorage.getItem(LAMA)!) as Simpanan;
    s.isian = s.isian.filter((x) => x.barang_id !== edg.barang_id);
    localStorage.setItem(LAMA, JSON.stringify(s));
    const panggilan = rekam(a);
    halaman(a);
    await u.click(await screen.findByRole("button", { name: "Ya" }));
    expect(localStorage.getItem(LAMA)).toBeNull();
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan \(2 baris\)/ }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan[0]!.baris.map((b) => b.qty).sort()).toEqual(["2", "4"]);
  });

  it("Tidak keeps the old list and does not ask again in this tab", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await simpanLama(a);
    const { unmount } = halaman(a);
    await u.click(await screen.findByRole("button", { name: "Tidak" }));
    expect(screen.queryByText(TAWAR)).toBeNull();
    expect(JSON.parse(localStorage.getItem(LAMA)!).isian).toHaveLength(3);
    expect(baca().isian).toEqual([]);
    unmount();
    halaman(a);
    await jumlah(HPL);
    expect(screen.queryByText(TAWAR)).toBeNull();
  });

  // [rev 3.12] (decision 261) the count is told by its id, never by store name and title
  it("is not offered for another count with the same store and title (a monthly count's last list)", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await simpanLama(a, { tautan: { ...META, stok_opname_id: "0c0f0000-0000-4000-8000-7c0000000099" } });
    halaman(a);
    await jumlah(HPL);
    expect(screen.queryByText(TAWAR)).toBeNull();
  });

  it("is not offered when the kept list carries no count id (written by an older build)", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await simpanLama(a, { tautan: META });
    halaman(a);
    await jumlah(HPL);
    expect(screen.queryByText(TAWAR)).toBeNull();
  });

  it("is never offered on a recount link (hitung_ulang): its rows must be counted fresh", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await simpanLama(a);
    a.hitung.hitungUlang = true;
    halaman(a);
    await jumlah(HPL);
    expect(screen.queryByText(TAWAR)).toBeNull();
    expect(JSON.parse(localStorage.getItem(LAMA)!).isian).toHaveLength(3);
  });

  it("the new link's list is kept with its count id", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    halaman(a);
    await isiLalu(u, HPL, "7");
    expect(baca().tautan?.stok_opname_id).toBe(a.hitung.opnameId);
  });

  it("an uncertain send of another link is never moved", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    await simpanLama(a, { kirim: { kunci: "33333333-3333-4333-8333-333333333333", waktu_kirim_ponsel: SEKARANG.toISOString(), baris: [], tak_pasti: true } });
    halaman(a);
    await jumlah(HPL);
    expect(screen.queryByText(TAWAR)).toBeNull();
  });

  it("only rows in areas this link does not cover: nothing to offer", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { edg } = await simpanLama(a);
    const s = JSON.parse(localStorage.getItem(LAMA)!) as Simpanan;
    s.isian = s.isian.filter((x) => x.barang_id === edg.barang_id);
    localStorage.setItem(LAMA, JSON.stringify(s));
    halaman(a);
    await jumlah(HPL);
    expect(screen.queryByText(TAWAR)).toBeNull();
  });
});

// ---- [rev 3.56] the count time and the phone's clock ----

describe("the count time: the phone's clock offset is measured at the open and frozen with the send", () => {
  const MENIT = 60_000;
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(SEKARANG);
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const pengguna = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  const majukan = (menit: number) => vi.setSystemTime(new Date(Date.now() + menit * MENIT));
  /** An entry through the chat: the list takes none when the open measured a wrong clock (hitung-jam-salah.test.tsx). */
  const catat = async (u: ReturnType<typeof userEvent.setup>, isi: string) => {
    await u.click(await screen.findByRole("button", { name: "Chat" }));
    await u.type(screen.getByRole("textbox", { name: "Pesan hitung" }), `gudang{Enter}${isi}`);
    await u.click(screen.getByRole("button", { name: "Kirim pesan" }));
  };
  const kirimkan = async (u: ReturnType<typeof userEvent.setup>) => {
    await keRingkasan(u);
    await u.click(screen.getByRole("button", { name: /Kirim hitungan/ }));
  };

  it("\"Kirim ulang\" 30 minutes after a send that never left the phone: the same body, and the count keeps the time it was typed", async () => {
    const u = pengguna();
    const a = new AdapterPalsu({ sekarang: () => new Date() });       // the phone's clock is right
    const panggilan = rekam(a);
    const { unmount } = halaman(a);
    await isiLalu(u, HPL, "100");
    const diketik = baca().isian[0]!.pada;
    a.putus = true;
    await kirimkan(u);
    await screen.findByText(/Belum ada jawaban dari server/);
    unmount();
    majukan(30);
    a.putus = false;
    halaman(a);                                                        // a reload in between: the send is still the kept one
    await screen.findByRole("heading", { name: "Pengiriman belum pasti" });
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan).toHaveLength(5);
    expect(new Set(panggilan.map((p) => JSON.stringify([p.kunci, p.waktu_kirim_ponsel, p.selisih_jam_ms, p.baris]))).size).toBe(1);
    expect(Math.abs(panggilan[0]!.selisih_jam_ms!)).toBeLessThan(2 * MENIT);
    expect(a.hitung.barisTerima.map((b) => b.diketik_pada)).toEqual([diketik]);
    expect(screen.queryByText(PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN!)).toBeNull();
  });

  it("a phone 30 minutes slow: the offset is sent as whole milliseconds and the count time is corrected by it", async () => {
    const u = pengguna();
    const a = new AdapterPalsu({ sekarang: () => new Date(Date.now() + 30 * MENIT) });
    const panggilan = rekam(a);
    halaman(a);
    await catat(u, "HPL-0001 7");
    const diketik = Date.parse(baca().isian[0]!.pada);
    await kirimkan(u);
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    const s = panggilan[0]!.selisih_jam_ms!;
    expect(Number.isInteger(s)).toBe(true);
    expect(Math.abs(s - 30 * MENIT)).toBeLessThan(5_000);
    expect(Date.parse(a.hitung.barisTerima[0]!.diketik_pada)).toBe(diketik + s);
    expect(screen.queryByText(PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN!)).toBeNull();
  });

  it("the offset is kept with the list: after a reload whose open answers without the server's time it is still sent", async () => {
    const u = pengguna();
    const a = new AdapterPalsu({ sekarang: () => new Date(Date.now() + 30 * MENIT) });
    const panggilan = rekam(a);
    const { unmount } = halaman(a);
    await catat(u, "HPL-0001 7");
    const s = baca().tautan!.selisih_jam_ms!;
    expect(Math.abs(s - 30 * MENIT)).toBeLessThan(5_000);
    unmount();
    const asli = a.bukaTautanHitung.bind(a);
    vi.spyOn(a, "bukaTautanHitung").mockImplementation(async (k, p) => { const { waktu_server: _w, ...h } = await asli(k, p); return h; });
    halaman(a);
    await jumlah(HPL);
    await kirimkan(u);
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan[0]!.selisih_jam_ms).toBe(s);
  });

  it("no usable measurement, no field: an open answered over 2 minutes later (the phone slept), or a clock more than a day off", async () => {
    const u = pengguna();
    const a = new AdapterPalsu({ sekarang: () => new Date() });
    const panggilan = rekam(a);
    const asli = a.bukaTautanHitung.bind(a);
    vi.spyOn(a, "bukaTautanHitung").mockImplementationOnce(async (k, p) => { const h = await asli(k, p); majukan(10); return h; });
    halaman(a);
    await isiLalu(u, HPL, "7");
    await kirimkan(u);
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(panggilan[0]).not.toHaveProperty("selisih_jam_ms");
    expect(ukurSelisihJam("2026-12-07T03:00:00.000Z", Date.parse("2026-12-05T03:00:00Z"), Date.parse("2026-12-05T03:00:01Z"), 5)).toBeUndefined();
    expect(ukurSelisihJam("2026-12-07T03:00:00.000Z", Date.parse("2026-12-07T03:00:05Z"), Date.parse("2026-12-07T03:00:01Z"), 5)).toBe(5);
  });

  it("rows taken over from an earlier link keep the time they were typed (h08-3, the screen's half)", async () => {
    const u = pengguna();
    const a = new AdapterPalsu({ sekarang: () => new Date() });
    const { hpl } = await itemSampel(a);
    const lama = new Date(SEKARANG.getTime() - 50 * MENIT).toISOString();
    localStorage.setItem("pos:hitung:daftar:tautan-lama", JSON.stringify({ versi: 1, kirim: null,
      tautan: { toko_nama: "CV Contoh Jaya", judul: "Hitung contoh akhir tahun", area: ["Gudang"], stok_opname_id: a.hitung.opnameId },
      isian: [{ area: "Gudang", barang_id: hpl.barang_id, satuan_jual_id: hpl.satuan[0]!.satuan_jual_id, teks: "10", pada: lama, nama: hpl.nama }] }));
    halaman(a);
    await u.click(await screen.findByRole("button", { name: "Ya" }));
    await kirimkan(u);
    await screen.findByRole("heading", { name: "Hitungan terkirim" });
    expect(a.hitung.barisTerima.map((b) => b.diketik_pada)).toEqual([lama]);
  });
});

// ---- [rev 3.56] a recount link says so ----

describe("a recount link", () => {
  const TEKS = "Hitung ulang: hitung SEMUA barang di area ini. Hitungan lama area ini diganti; barang yang tidak diisi tidak dipakai lagi.";
  it("shows the notice on the list and on the summary; a normal link on neither", async () => {
    const u = userEvent.setup();
    for (const ulang of [true, false]) {
      localStorage.clear();
      const a = new AdapterPalsu({ sekarang: () => SEKARANG });
      a.hitung.hitungUlang = ulang;
      const { unmount } = halaman(a);
      await isiLalu(u, HPL, "7");
      expect(screen.queryAllByText(TEKS)).toHaveLength(ulang ? 1 : 0);
      await u.click(screen.getByRole("button", { name: "Chat" }));
      expect(screen.queryAllByText(TEKS)).toHaveLength(ulang ? 1 : 0);
      await keRingkasan(u);
      expect(screen.queryAllByText(TEKS)).toHaveLength(ulang ? 1 : 0);
      unmount();
    }
  });
});

// ---- two tabs on one link ----

describe("two tabs on one link", () => {
  const kabar = (key: string | null) => act(() => { window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage })); });

  it("reads the list again when another tab wrote it, says so, and keeps both tabs' entries", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { edg } = await itemSampel(a);
    halaman(a);
    await isiLalu(u, HPL, "7");
    // the other tab typed Edging and its write (which saw the list as it was then) is what storage holds
    tulis({ ...baca(), isian: [...baca().isian, { area: "Gudang", barang_id: edg.barang_id, satuan_jual_id: edg.satuan[0]!.satuan_jual_id, teks: "3", pada: SEKARANG.toISOString() }] });
    kabar(kunciSimpanan(KODE_HITUNG_PALSU));
    expect(await screen.findByText("Daftar ini diubah di tab lain; tampilan diperbarui.")).toBeTruthy();
    expect((screen.getByLabelText(`Jumlah ${EDG}`) as HTMLInputElement).value).toBe("3");
    expect((screen.getByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("7");
    // this tab goes on from what it now shows: nothing of the other tab is overwritten
    await u.type(screen.getByLabelText(`Jumlah ${LEM}`), "2");
    expect(baca().isian.map((x) => x.teks).sort()).toEqual(["2", "3", "7"]);
  });

  it("shows what storage holds when the other tab replaced the list (probe E)", async () => {
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    const { edg } = await itemSampel(a);
    const u = userEvent.setup();
    halaman(a);
    await isiLalu(u, HPL, "7");
    tulis({ ...baca(), isian: [{ area: "Gudang", barang_id: edg.barang_id, satuan_jual_id: edg.satuan[0]!.satuan_jual_id, teks: "3", pada: SEKARANG.toISOString() }] });
    kabar(kunciSimpanan(KODE_HITUNG_PALSU));
    await screen.findByText("Daftar ini diubah di tab lain; tampilan diperbarui.");
    expect((screen.getByLabelText(`Jumlah ${HPL}`) as HTMLInputElement).value).toBe("");   // shows what storage holds
  });

  it("ignores a change of another key", async () => {
    const u = userEvent.setup();
    const a = new AdapterPalsu({ sekarang: () => SEKARANG });
    halaman(a);
    await isiLalu(u, HPL, "7");
    kabar("pos:hitung:daftar:lain");
    expect(screen.queryByText("Daftar ini diubah di tab lain; tampilan diperbarui.")).toBeNull();
  });
});
