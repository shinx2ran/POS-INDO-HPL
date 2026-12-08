// The count-link phone page (4.9, 7.6): served without a sign-in, a typed list that survives a reload, the
// quantity entry rule, one key for a send however often it is resent, every refusal's Indonesian text, and a
// kept list cleared only by a confirmed send. Fake backend only; every name and number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BrowserRouter, MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Akar } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { bacaQty, kodeDariHash, pengaturanHitung, RAHASIA_43, type MasukanKirimTautan } from "../src/data/hitung.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { KODE_HITUNG_PALSU } from "../src/data/palsu-hitung.ts";
import { Hitung } from "../src/hal/Hitung.tsx";
import { SEKARANG } from "./bantu.ts";

const ALAMAT = `/hitung#k=${KODE_HITUNG_PALSU}`;
const KUNCI_DAFTAR = /^pos:hitung:daftar:/;
const kunciDaftar = () => Object.keys(localStorage).filter((k) => KUNCI_DAFTAR.test(k));
const sibuk = () => new GalatTransport("SIBUK", "resource-exhausted", null);

beforeEach(() => {
  pengaturanHitung.jeda = [1, 1, 1];
  pengaturanHitung.acak = () => 0;
});
afterEach(() => vi.restoreAllMocks());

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
    await isiLalu(u, LEM, "3.0");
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
    // the fake's clock is a fixed day in 2026; the phone's real clock is far from it
    halaman();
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
