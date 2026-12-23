// [rev 3.56] The owner's review of a stock count (4.9): a review read that failed is read again and cannot be approved meanwhile, the
// recount button of an item names the area it recounts, and the notes on a paper nota and on an uncertain count time name the right source.
// On the fake backend; every name and number is invented.
import { PESAN_KODE } from "@pos/kontrak";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { rahasiaBaru } from "../src/data/hitung.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import type { BarisTinjau, TautanOpnameBaris } from "../src/data/opname.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { catatanBaris } from "../src/hal/OpnameTinjau.tsx";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, satuanDari } from "./bantu.ts";

const HPL = "HPL Putih Doff 0,8mm";
const WAKTU_PC = "Waktu hitung tidak pasti (kiriman tertunda atau jam PC tidak cocok). Periksa barang yang terjual di antaranya.";
const WAKTU_PONSEL = PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN!;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(SEKARANG);
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const maju = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const putus = async () => { throw new GalatTransport("putus", "unavailable", null); };

/** The owner's page of a running count of Gudang and Toko, with a phone link for Gudang; `kirim` sends HPL = 7 through it. */
async function dunia() {
  const a = new AdapterPalsu({ sekarang: () => SEKARANG });
  await a.masuk("pemilik@contoh.test", "sandi123");
  const j = await a.aksiSekali("mulai_opname", CV, kunciBaru(), { versi: 1, jenis: "stok", lengkap: false, area: ["Gudang", "Toko"], judul: "Opname tinjau contoh", catatan: null });
  const id = (j.data as { stok_opname: { id: string } }).stok_opname.id;
  const t = await a.buatTautanHitung({ toko: CV, kunci: kunciBaru(), stok_opname_id: id, nama_penghitung: "Budi", area: ["Gudang"], hitung_ulang: false, ikat_ponsel: false, berlaku_sampai: null });
  const s = await satuanDari(a, CV, "HPL-0001");
  const kirim = async () => {
    const h = await a.kirimTautanHitung({ kode: new URL(t.tautan!).hash.slice(3), perangkat: rahasiaBaru(), kunci: kunciBaru(), waktu_kirim_ponsel: SEKARANG.toISOString(),
      baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "7", area: "Gudang", diketik_pada: SEKARANG.toISOString() }] });
    expect(h.jawaban.ok).toBe(true);
  };
  const buka = async () => {
    render(<MemoryRouter initialEntries={[`/opname/${id}`]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
    await screen.findByTestId("status-opname");
  };
  return { a, id, s, kirim, buka, u: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }) };
}
const hasil = () => screen.getByRole("region", { name: "Hasil hitungan" });
const tombolSetujui = () => screen.getByRole("button", { name: "Setujui opname" }) as HTMLButtonElement;

describe("a review read that failed (H24-4)", () => {
  it("a count that arrived while its one review read failed is in the review after the next poll", async () => {
    const { a, kirim, buka } = await dunia();
    await buka();
    await maju(50);
    await kirim();
    const baca = vi.spyOn(a, "tinjauOpname").mockImplementationOnce(putus);
    await maju(10_500);
    expect(baca).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("status-tautan-Budi").textContent).toBe("Sudah dikirim");
    expect(within(hasil()).queryByText(HPL)).toBeNull();
    expect(screen.getByText("Tidak ada koneksi")).toBeTruthy();
    await maju(10_500);
    expect(baca).toHaveBeenCalledTimes(2);
    expect(within(hasil()).getByText(HPL)).toBeTruthy();
    expect(screen.queryByText("Tidak ada koneksi")).toBeNull();
    await maju(30_000);
    expect(baca).toHaveBeenCalledTimes(2);   // read once and settled: the heavy read does not run on every poll
  });

  it("the read after 'Tutup penghitungan' fails: 'Setujui opname' stays off until the review has been read", async () => {
    const { a, kirim, buka, u } = await dunia();
    await buka();
    await maju(50);
    await kirim();
    const baca = vi.spyOn(a, "tinjauOpname").mockImplementation(putus);
    await u.click(screen.getByRole("button", { name: "Tutup penghitungan" }));
    await u.click(within(await screen.findByRole("dialog", { name: "Tutup penghitungan?" })).getByRole("button", { name: "Tutup penghitungan" }));
    await screen.findByRole("region", { name: "Persetujuan opname" });
    await maju(50);
    expect(baca).toHaveBeenCalled();
    expect(tombolSetujui().disabled).toBe(true);
    await maju(10_500);
    expect(tombolSetujui().disabled).toBe(true);
    baca.mockRestore();
    await maju(10_500);
    expect(within(hasil()).getByText(HPL)).toBeTruthy();
    expect(tombolSetujui().disabled).toBe(false);
  });

  it("the whole reload after a refusal fails (links and review): the review is still read once the connection is back", async () => {
    const { a, kirim, buka, u } = await dunia();
    await kirim();
    await a.aksiSekali("tutup_hitung_opname", CV, kunciBaru(), { versi: 1, stok_opname_id: (await a.daftarOpname(CV, 10, 0))[0]!.stokOpnameId, buka_lagi: false });
    await buka();
    await maju(50);
    const baca = vi.spyOn(a, "tinjauOpname");
    const tautan = vi.spyOn(a, "tautanOpname").mockImplementation(putus);
    await u.click(tombolSetujui());   // Toko is neither counted nor declared empty: refused
    await u.click(within(await screen.findByRole("dialog", { name: "Setujui opname?" })).getByRole("button", { name: "Setujui" }));
    await screen.findByText(PESAN_KODE.OPNAME_AREA_BELUM_DIHITUNG!);
    await maju(50);
    expect(baca).not.toHaveBeenCalled();
    tautan.mockRestore();
    await maju(10_500);
    expect(baca).toHaveBeenCalledTimes(1);
  });
});

it("the recount button of an item names its area and says all of it is counted again (h08-5)", async () => {
  const { a, s, kirim, buka, u } = await dunia();
  await kirim();
  a.opname.tandaTinjau.set(s.barangId, { terjualDiAntara: "2", dicatatSetelahHitung: true });
  await buka();
  const baris = (await within(await screen.findByRole("table", { name: "Hasil hitungan per barang" })).findByText("HPL-0001")).closest("tr")!;
  const tombol = within(baris).getByRole("button", { name: "Hitung ulang area Gudang (HPL-0001)" });
  expect(tombol.textContent).toBe("Hitung ulang area Gudang");
  expect(within(baris).getByText("Semua barang di area itu harus dihitung lagi.")).toBeTruthy();
  expect(within(baris).getByText("Ada pembatalan, koreksi, pembelian atau nota kertas yang dicatat setelah dihitung")).toBeTruthy();
  await u.click(tombol);
  expect((screen.getByLabelText("Hitung ulang") as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText("Area Gudang") as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText("Area Toko") as HTMLInputElement).checked).toBe(false);
});

describe("catatanBaris: an uncertain count time names the PC or the phone", () => {
  const baris = (o: Partial<BarisTinjau>): BarisTinjau => ({ barangId: "b", kode: "B-1", nama: "Barang", qtyHitung: "1.000", waktuAcuan: SEKARANG.toISOString(), qtySistemSaatItu: "1.000",
    selisih: "0.000", stokSekarang: "1.000", nilaiPerkiraan: null, area: "Gudang", penghitung: "Sari Kasir", waktuDisesuaikan: true, tidakDihitung: false, terjualDiAntara: null,
    tidakDihitungUlang: null, dariTautanDitarik: null, dikirimDariPonselLain: false, dicatatSetelahHitung: false, statusArea: [], ...o });
  const tautan = (id: string, nama: string, area: string[], menit: number, o: Partial<TautanOpnameBaris> = {}): TautanOpnameBaris => ({ tautanHitungId: id, namaPenghitung: nama, area,
    hitungUlang: false, ikatPonsel: false, dibuatPada: "", dibukaPada: null, dipakaiPada: new Date(SEKARANG.getTime() + menit * 60_000).toISOString(), ditarikPada: null, kedaluwarsaPada: "",
    jumlahBaris: 1, berlaku: false, dikirimDariPonselLain: false, diketikDiPc: false, ...o });
  const pc = { diketikDiPc: true };
  it.each<[string, BarisTinjau, TautanOpnameBaris[], string[]]>([
    ["a PC count", baris({}), [tautan("1", "Sari Kasir", ["Gudang"], 1, pc)], [WAKTU_PC]],
    ["a PC count over an earlier phone count of the area", baris({}), [tautan("1", "Budi", ["Gudang"], 5), tautan("2", "Sari Kasir", ["Gudang"], 1, pc)], [WAKTU_PC]],
    ["a phone count, another area typed on the PC", baris({ penghitung: "Budi" }), [tautan("1", "Budi", ["Gudang"], 1), tautan("2", "Sari Kasir", ["Toko"], 2, pc)], [WAKTU_PONSEL]],
    ["a phone recount after the PC count", baris({ penghitung: "Budi" }), [tautan("1", "Sari Kasir", ["Gudang"], 1, pc), tautan("2", "Budi", ["Gudang"], 2, { hitungUlang: true })], [WAKTU_PONSEL]],
    ["two areas, one of each: both are said", baris({ area: "Gudang, Toko", penghitung: "Budi, Sari Kasir" }), [tautan("1", "Budi", ["Gudang"], 1), tautan("2", "Sari Kasir", ["Toko"], 2, pc)], [WAKTU_PC, WAKTU_PONSEL]],
    ["a withdrawn PC count does not count", baris({ penghitung: "Budi" }), [tautan("1", "Budi", ["Gudang"], 1), tautan("2", "Sari Kasir", ["Gudang"], 2, { ...pc, ditarikPada: SEKARANG.toISOString() })], [WAKTU_PONSEL]],
    ["not marked", baris({ waktuDisesuaikan: false }), [tautan("1", "Sari Kasir", ["Gudang"], 1, pc)], []],
  ])("%s", (_n, r, t, harap) => {
    expect(catatanBaris(r, t)).toEqual(harap);
  });
});

it("a link made here is counted as kirim_hitung counts it: the measured offset is the shift; without it every row of a late send is marked; the count's start is the lower bound", async () => {
  const { a, id, s } = await dunia();
  const menit = (n: number) => new Date(SEKARANG.getTime() + n * 60_000).toISOString();
  const coba = async (ketik: number, kirim: number, selisih?: number) => {
    const t = await a.buatTautanHitung({ toko: CV, kunci: kunciBaru(), stok_opname_id: id, nama_penghitung: "Sari", area: ["Toko"], hitung_ulang: true, ikat_ponsel: false, berlaku_sampai: null });
    const h = await a.kirimTautanHitung({ kode: new URL(t.tautan!).hash.slice(3), perangkat: rahasiaBaru(), kunci: kunciBaru(), waktu_kirim_ponsel: menit(kirim), ...(selisih === undefined ? {} : { selisih_jam_ms: selisih }),
      baris: [{ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty: "1", area: "Toko", diketik_pada: menit(ketik) }] });
    expect(h.jawaban.ok).toBe(true);
    const r = (await a.tinjauOpname(CV, id)).find((x) => x.barangId === s.barangId)!;
    return [(Date.parse(r.waktuAcuan!) - SEKARANG.getTime()) / 60_000, r.waktuDisesuaikan, h.jawaban.peringatan.length];
  };
  expect(await coba(-3, -30, 0)).toEqual([-3, false, 0]);            // sent 30 minutes late: the delay moves nothing
  expect(await coba(-33, -30, 30 * 60_000)).toEqual([-3, false, 0]); // a phone 30 minutes slow
  expect(await coba(-33, -30)).toEqual([-3, true, 1]);               // an older page: shifted, and marked
  expect(await coba(-9, 0, 0)).toEqual([-5, true, 1]);
});
