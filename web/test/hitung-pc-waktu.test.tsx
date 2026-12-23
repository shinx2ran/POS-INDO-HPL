// [rev 3.56] When a row typed on the PC was counted (4.9 kirim_hitung_pc), on the fake backend whose clock and the device's move
// together: an untouched prefilled row goes back with the count time it had, an edited one with how long before the press it was edited,
// a resend sends the same body; and what the owner's review says of an uncertain time. Every name and number is invented.
import { MUATAN, PESAN_KODE } from "@pos/kontrak";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { barisDenganWaktu, bacaDrafLengkap, drafDariKiriman, kunciDraf, tulisDraf } from "../src/data/hitung-pc.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AKTIF_LAYAR } from "../src/data/kunciLayar.ts";
import { type BarisKirimanPc, petaOpname } from "../src/data/opname.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

const HPL = "HPL Putih Doff 0,8mm";   // opening stock 40
const PLY = "Plywood 9 mm Meranti";
const WAKTU_BARIS = "Baris yang tidak diubah tetap memakai waktu hitungan sebelumnya. Baris yang diubah dianggap dihitung saat diubah.";
const WAKTU_PC = "Waktu hitung tidak pasti (kiriman tertunda atau jam PC tidak cocok). Periksa barang yang terjual di antaranya.";
const MENIT = 60_000;
type U = ReturnType<typeof userEvent.setup>;

/** The server's clock (the fake's); `geserPc` is how far the PC's clock is ahead of it. */
let jam = SEKARANG.getTime();
let geserPc = 0;
const pada = (menit: number) => new Date(SEKARANG.getTime() + menit * MENIT).toISOString();
const ke = (menit: number) => { jam = SEKARANG.getTime() + menit * MENIT; vi.setSystemTime(jam + geserPc); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  geserPc = 0;
  ke(0);
  localStorage.clear();
  sessionStorage.clear();
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const masuk = (a: AdapterPalsu, siapa: "kasir" | "senior" | "pemilik") => a.masuk(`${siapa}@contoh.test`, "sandi123");
function tampil(a: AdapterPalsu, jalur: string) {
  cleanup();
  localStorage.removeItem(AKTIF_LAYAR);   // the clock jumps in these tests: no idle time, so no screen lock over the sheet
  render(<MemoryRouter initialEntries={[jalur]}><PenyediaApp adapter={a} penyimpan={new PenyimpanMemori()} projek="uji"><App /></PenyediaApp></MemoryRouter>);
}
/** A running count of Gudang, a drawer open, the cashier signed in. */
async function dunia() {
  const a = new AdapterPalsu({ sekarang: () => new Date(jam) });
  await masuk(a, "pemilik");
  const j = await a.aksiSekali("mulai_opname", CV, kunciBaru(), { versi: 1, jenis: "stok", lengkap: false, area: ["Gudang"], judul: "Opname waktu contoh", catatan: null });
  expect(j.ok).toBe(true);
  await a.aksiSekali("buka_sesi_kas", CV, kunciBaru(), { versi: 1, modal_awal: 100_000 });
  await masuk(a, "kasir");
  return { a, id: (j.data as { stok_opname: { id: string } }).stok_opname.id };
}
async function lembar(a: AdapterPalsu, id: string) {
  tampil(a, `/opname/hitung?opname=${id}`);
  await screen.findByRole("region", { name: "Lembar hitung" });
}
async function jual(a: AdapterPalsu, qty: string) {
  const s = await satuanDari(a, CV, "HPL-0001");
  const kunci = kunciBaru();
  const total = ((await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, qty, 1))).rincian as { total: number }).total;
  expect((await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, qty, total))).ok).toBe(true);
}
const nilai = (nama: string) => (screen.getByLabelText(`Jumlah ${nama}`) as HTMLInputElement).value;
const isi = async (u: U, nama: string, q: string) => { const k = await screen.findByLabelText(`Jumlah ${nama}`); await u.clear(k); await u.type(k, q); };
const buka = async (u: U) => { await u.click(screen.getByRole("button", { name: "Kirim hitungan area ini" })); return screen.findByRole("dialog", { name: "Kirim hitungan area ini?" }); };
const kirim = async (u: U) => { await u.click(within(await buka(u)).getByRole("button", { name: "Kirim" })); };
type Muatan = { baris: Record<string, unknown>[]; waktu_kirim_pc?: string };
const muatan = (a: AdapterPalsu) => a.log.filter((l) => l.aksi === "kirim_hitung_pc").map((l) => l.muatan as unknown as Muatan);
const setujui = async (a: AdapterPalsu, id: string) => {
  await masuk(a, "pemilik");
  const t = await a.tinjauOpname(CV, id);
  for (const aksi of ["tutup_hitung_opname", "setujui_opname"]) expect((await a.aksiSekali(aksi, CV, kunciBaru(), { versi: 1, stok_opname_id: id })).ok).toBe(true);
  return t;
};
const stokHpl = async (a: AdapterPalsu) => Number((await satuanDari(a, CV, "HPL-0001")).stokDasar);

describe("the count time of a row typed on the PC", () => {
  it("40 of HPL counted at minute 10, 3 sold at 30, only the plywood corrected at 60: the HPL row keeps minute 10 and the stock ends at 37", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    ke(10);
    await lembar(a, id);
    await isi(u, HPL, "40");
    await isi(u, PLY, "4");
    await kirim(u);
    await screen.findByText(/Hitungan area Gudang terkirim \(2 barang\)/);
    ke(30);
    await jual(a, "3");
    ke(60);
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("40"));
    expect(screen.getByText(/^Isian diambil dari hitungan terakhir area ini/).textContent).toContain(`Ubah yang perlu, lalu kirim lagi. ${WAKTU_BARIS}`);
    await isi(u, PLY, "5");
    await u.type(screen.getByLabelText(`Catatan ${HPL}`), "rak atas");   // a note is not a count
    ke(63);
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(2));
    const hpl = (await satuanDari(a, CV, "HPL-0001")).barangId, ply = (await satuanDari(a, CV, "PLY-0009")).barangId;
    const [satu, dua] = muatan(a);
    expect(satu!.baris.map((r) => r.umur_ms)).toEqual([0, 0]);
    expect(dua!.waktu_kirim_pc).toBe(pada(63));
    expect(dua!.baris).toEqual([
      { barang_id: hpl, qty: "40", area: "Gudang", catatan: "rak atas", diketik_pada: pada(10) },
      { barang_id: ply, qty: "5", area: "Gudang", umur_ms: 3 * MENIT }]);
    for (const m of muatan(a)) expect(MUATAN.kirim_hitung_pc!.safeParse(m).success).toBe(true);
    const t = await setujui(a, id);
    expect(t.find((r) => r.kode === "HPL-0001")).toMatchObject({ waktuAcuan: pada(10), qtySistemSaatItu: "40.000", selisih: "0.000", waktuDisesuaikan: false });
    expect(t.find((r) => r.kode === "PLY-0009")).toMatchObject({ waktuAcuan: pada(60), waktuDisesuaikan: false });
    expect(await stokHpl(a)).toBe(37);
  });

  it("typed 40 at minute 0, 3 sold at 5, sent at 10 after the page was reloaded: counted at 0, no phantom +3, also with the PC clock 90 s fast", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    geserPc = 90_000;
    ke(0);
    await lembar(a, id);
    await isi(u, HPL, "40");
    ke(5);
    await jual(a, "3");
    ke(10);
    await lembar(a, id);   // the draft and its times come back from the device
    await waitFor(() => expect(nilai(HPL)).toBe("40"));
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    expect(muatan(a)[0]!.baris[0]!.umur_ms).toBe(10 * MENIT);
    const t = await setujui(a, id);
    expect(t.find((r) => r.kode === "HPL-0001")).toMatchObject({ waktuAcuan: pada(0), selisih: "0.000", waktuDisesuaikan: false });
    expect(await stokHpl(a)).toBe(37);
  });

  it("a send that never left, sent again 30 minutes later: the same body, and the review says the time is not certain", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    const asli = a.aksiSekali.bind(a);
    const badan: string[] = [];
    let putus = true;
    vi.spyOn(a, "aksiSekali").mockImplementation(async (aksi, toko, k, m) => {
      if (aksi === "kirim_hitung_pc") { badan.push(JSON.stringify(m)); if (putus) throw new GalatTransport("Failed to fetch"); }
      return asli(aksi, toko, k, m);
    });
    await lembar(a, id);
    await isi(u, HPL, "40");
    ke(2);
    await kirim(u);
    await screen.findByText("Pengiriman area Gudang belum pasti");
    putus = false;
    ke(32);
    await u.click(screen.getByRole("button", { name: "Kirim ulang" }));
    await screen.findByText(/Hitungan area Gudang terkirim/);
    expect(new Set(badan).size).toBe(1);
    expect(JSON.parse(badan[0]!)).toMatchObject({ waktu_kirim_pc: pada(2), baris: [{ umur_ms: 2 * MENIT }] });
    await masuk(a, "pemilik");
    tampil(a, `/opname/${id}`);
    const baris = (await within(await screen.findByRole("region", { name: "Hasil hitungan" })).findByText("HPL-0001")).closest("tr")!;
    expect(await within(baris).findByText(WAKTU_PC)).toBeTruthy();
    expect(within(baris).queryByText(PESAN_KODE.WAKTU_PONSEL_DISESUAIKAN!)).toBeNull();
  });

  it("a read without the times: the sheet does not promise them and the untouched row goes without one", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    const asli = a.hitungPc.bind(a);
    vi.spyOn(a, "hitungPc").mockImplementation(async (t) => {
      const d = await asli(t);
      return { ...d, kiriman: d.kiriman.map((k) => ({ ...k, baris: k.baris.map((r) => ({ ...r, diketikPada: null })) })) };
    });
    await lembar(a, id);
    await isi(u, HPL, "40");
    await isi(u, PLY, "4");
    await kirim(u);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("40"));
    expect(screen.getByText(/^Isian diambil dari hitungan terakhir area ini/).textContent).not.toContain(WAKTU_BARIS);
    await isi(u, PLY, "5");
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(2));
    const [hpl, ply] = muatan(a)[1]!.baris;
    expect([hpl!.umur_ms, hpl!.diketik_pada, ply!.umur_ms]).toEqual([undefined, undefined, 0]);
  });
});

describe("the helpers", () => {
  it("barisDenganWaktu: a clock set back gives 0, a draft of more than 24 hours 24 hours, a draft without times nothing", () => {
    const b = (id: string) => ({ barang_id: id, qty: "1", area: "Gudang" });
    const d = (x: object) => ({ jumlah: { "": "1" }, catatan: "", ...x });
    expect(barisDenganWaktu(["a", "b", "c", "d", "e"].map(b), { a: d({ diubah: 900 }), b: d({ diubah: 5000 }), c: d({ diubah: 1000 - 86_400_001 }), d: d({ asal: "2026-12-07T03:00:00.123456Z" }), e: d({}) }, 1000))
      .toEqual([{ ...b("a"), umur_ms: 100 }, { ...b("b"), umur_ms: 0 }, { ...b("c"), umur_ms: 86_400_000 }, { ...b("d"), diketik_pada: "2026-12-07T03:00:00.123456Z" }, b("e")]);
  });

  it("drafDariKiriman: an item keeps the latest time of its rows, exactly as read; the stored draft gives the times back", () => {
    const r = (noBaris: number, barangId: string, diketikPada: string | null): BarisKirimanPc => ({ noBaris, barangId, satuanJualId: null, satuan: null, isi: null, qty: null,
      area: "Gudang", qtyDasar: "2.000", catatan: null, diketikPada });
    const { draf } = drafDariKiriman([r(1, "a", "2026-12-07T03:00:00.123456Z"), r(2, "a", "2026-12-07T03:00:00.123457Z"), r(3, "a", "2026-12-07T02:59:00.9Z"), r(4, "b", null)], "Gudang");
    expect(draf).toEqual({ a: { jumlah: { "": "6" }, catatan: "", asal: "2026-12-07T03:00:00.123457Z" }, b: { jumlah: { "": "2" }, catatan: "" } });
    const k = kunciDraf("u", "t", "o", "Gudang");
    const semua = { ...draf, c: { jumlah: { "": "1" }, catatan: "", diubah: 1234 } };
    tulisDraf(k, semua);
    expect(bacaDrafLengkap(k).draf).toEqual(semua);
  });

  it("the read HitungPc: diketikPada as given, null when the read has none", () => {
    const k = (x: object) => petaOpname.kirimanPc({ id: "k", barisHitungs_on_tautanHitung: [{ noBaris: 1, barangId: "b", area: "Gudang", qtyDasar: "1.000", ...x }] }, true).baris[0]!.diketikPada;
    expect(k({ diketikPada: "2026-12-07T03:00:00.123456Z" })).toBe("2026-12-07T03:00:00.123456Z");
    expect(k({})).toBeNull();
  });
});

it("the fake refuses what the database refuses: a bad or double time, a bad press time; and clamps to the count's start - 5 minutes", async () => {
  const { a, id } = await dunia();
  const hpl = (await satuanDari(a, CV, "HPL-0001")).barangId;
  const coba = (x: object, m: object = {}) => a.aksiSekali("kirim_hitung_pc", CV, kunciBaru(), { versi: 1, stok_opname_id: id, baris: [{ barang_id: hpl, qty: "1", area: "Gudang", ...x }], ...m });
  ke(60);
  for (const x of [{ umur_ms: -1 }, { umur_ms: 1.5 }, { umur_ms: "5" }, { umur_ms: 86_400_001 }, { umur_ms: 0, diketik_pada: pada(1) }]) {
    expect(await coba(x)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].umur_ms" } });
  }
  expect(await coba({ diketik_pada: "kemarin" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].diketik_pada" } });
  expect(await coba({}, { waktu_kirim_pc: "10:00" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "waktu_kirim_pc" } });
  const waktu = async (x: object, m: object = {}) => {
    jam += 1;   // the newest call counts
    expect((await coba(x, m)).ok).toBe(true);
    await masuk(a, "pemilik");
    const t = (await a.tinjauOpname(CV, id)).find((r) => r.kode === "HPL-0001")!;
    await masuk(a, "kasir");
    return [Math.round((Date.parse(t.waktuAcuan!) - SEKARANG.getTime()) / MENIT), t.waktuDisesuaikan];
  };
  expect(await waktu({})).toEqual([60, false]);
  expect(await waktu({ umur_ms: 66 * MENIT })).toEqual([-5, true]);
  expect(await waktu({ diketik_pada: pada(61) })).toEqual([60, true]);
  expect(await waktu({ diketik_pada: pada(-3) }, { waktu_kirim_pc: pada(50) })).toEqual([-3, false]);
  expect(await waktu({ umur_ms: MENIT }, { waktu_kirim_pc: pada(50) })).toEqual([59, true]);
});
