// [rev 3.56] When a row typed on the PC was counted (4.9 kirim_hitung_pc), on the fake backend whose clock and the device's move
// together: an untouched prefilled row goes back with the count time it had, an edited one with how long before the press it was edited,
// a resend sends the same body; and what the owner's review says of an uncertain time. The sheet's two clocks are injected (`jamPc`): the
// wall clock (Date, moved by `ke`, off by `geserPc`) and the monotonic one, which a correction of the wall clock does not move. Every name and
// number is invented.
import { MUATAN, PESAN_KODE, UMUR_HITUNG_PC_MAKS_MS } from "@pos/kontrak";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App.tsx";
import { GalatTransport } from "../src/data/adapter.ts";
import { barisDenganWaktu, bacaDrafLengkap, catatSuntingan, drafDariKiriman, hapusDraf, jamPc, kunciDraf, tulisDraf } from "../src/data/hitung-pc.ts";
import { PenyimpanMemori } from "../src/data/katalog.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AKTIF_LAYAR } from "../src/data/kunciLayar.ts";
import { type BarangHitungPc, type BarisKirimanPc, petaOpname } from "../src/data/opname.ts";
import { rahasiaBaru } from "../src/data/hitung.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { pengaturanKirim } from "../src/komponen/kirim.ts";
import { PenyediaApp } from "../src/konteks.tsx";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";
import { kembaliKeLayar } from "./kunci-bantu.ts";

const HPL = "HPL Putih Doff 0,8mm";   // opening stock 40
const PLY = "Plywood 9 mm Meranti";
const BAUT = "Baut Tertanam Kotak";   // counted in its selling units, a box each: dus (isi 10) and pak (isi 4)
const WAKTU_BARIS = "Baris yang tidak diubah tetap memakai waktu hitungan sebelumnya. Baris yang diubah dianggap dihitung saat diubah.";
const WAKTU_PC = "Waktu hitung tidak pasti (kiriman tertunda atau jam PC tidak cocok). Periksa barang yang terjual di antaranya.";
const MENIT = 60_000;
type U = ReturnType<typeof userEvent.setup>;

/** The server's clock (the fake's); `geserPc` is how far the PC's clock is ahead of it. */
let jam = SEKARANG.getTime();
let geserPc = 0;
const pada = (menit: number) => new Date(SEKARANG.getTime() + menit * MENIT).toISOString();
const monotonAsli = jamPc.monoton;
/** The page is loaded again: what the sheet remembers of the monotonic clock is gone. */
const muatUlang = () => jamPc.acuan.clear();
const ke = (menit: number) => { jam = SEKARANG.getTime() + menit * MENIT; vi.setSystemTime(jam + geserPc); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  geserPc = 0;
  ke(0);
  jamPc.monoton = () => jam;
  muatUlang();
  localStorage.clear();
  sessionStorage.clear();
  pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  jamPc.monoton = monotonAsli;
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
    muatUlang();
    await lembar(a, id);   // the draft and its times come back from the device
    await waitFor(() => expect(nilai(HPL)).toBe("40"));
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    expect(muatan(a)[0]!.baris[0]!.umur_ms).toBe(10 * MENIT);
    const t = await setujui(a, id);
    expect(t.find((r) => r.kode === "HPL-0001")).toMatchObject({ waktuAcuan: pada(0), selisih: "0.000", waktuDisesuaikan: false });
    expect(await stokHpl(a)).toBe(37);
  });

  it("a draft of 30 hours (kO-3): 40 counted at minute 0, 3 sold at 60, sent at 1800: counted at 0, not marked, the stock ends at 37", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    await lembar(a, id);
    await isi(u, HPL, "40");
    ke(60);
    await jual(a, "3");
    ke(1800);
    muatUlang();
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("40"));
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    expect(muatan(a)[0]!.baris[0]!.umur_ms).toBe(1800 * MENIT);
    expect(MUATAN.kirim_hitung_pc!.safeParse(muatan(a)[0]).success).toBe(true);
    expect((await setujui(a, id)).find((r) => r.kode === "HPL-0001")).toMatchObject({ waktuAcuan: pada(0), qtySistemSaatItu: "40.000", selisih: "0.000", waktuDisesuaikan: false });
    expect(await stokHpl(a)).toBe(37);
  });

  it("a draft older than 7 days goes at the limit, and the review marks it", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    await lembar(a, id);
    await isi(u, HPL, "40");
    ke(8 * 24 * 60);
    muatUlang();
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("40"));
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    expect(muatan(a)[0]!.baris[0]!.umur_ms).toBe(UMUR_HITUNG_PC_MAKS_MS);
    await masuk(a, "pemilik");
    expect((await a.tinjauOpname(CV, id)).find((r) => r.kode === "HPL-0001")).toMatchObject({ waktuAcuan: pada(24 * 60), waktuDisesuaikan: true });
  });

  it("a slow PC clock corrected by 3 hours while the sheet is open (kO-5): the row typed before it is marked, also after leaving the sheet, one typed after it is not", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    ke(120);
    await jual(a, "3");
    geserPc = -180 * MENIT;
    ke(240);
    await lembar(a, id);
    await isi(u, HPL, "37");
    geserPc = 0;
    ke(242);
    await lembar(a, id);   // left and opened again, the page not loaded again
    await waitFor(() => expect(nilai(HPL)).toBe("37"));
    await isi(u, PLY, "4");
    ke(245);
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    const hpl = (await satuanDari(a, CV, "HPL-0001")).barangId, ply = (await satuanDari(a, CV, "PLY-0009")).barangId;
    expect(muatan(a)[0]!.baris).toEqual([
      { barang_id: hpl, qty: "37", area: "Gudang", umur_ms: 185 * MENIT, waktu_ragu: true }, { barang_id: ply, qty: "4", area: "Gudang", umur_ms: 3 * MENIT }]);
    expect(MUATAN.kirim_hitung_pc!.safeParse(muatan(a)[0]).success).toBe(true);
    await masuk(a, "pemilik");
    const t = await a.tinjauOpname(CV, id);
    expect(["HPL-0001", "PLY-0009"].map((k) => t.find((r) => r.kode === k)!).map((r) => [r.waktuAcuan, r.waktuDisesuaikan])).toEqual([[pada(60), true], [pada(242), false]]);
    tampil(a, `/opname/${id}`);
    const baris = (await within(await screen.findByRole("region", { name: "Hasil hitungan" })).findByText("HPL-0001")).closest("tr")!;
    expect(await within(baris).findByText(WAKTU_PC)).toBeTruthy();
  });

  it("a row marked by the first send stays marked when only another item is corrected and the sheet is sent again (O6-1)", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    geserPc = -180 * MENIT;
    ke(240);
    await lembar(a, id);
    await isi(u, HPL, "37");
    geserPc = 0;
    ke(242);
    // [rev 3.56] the PC's clock was put right by 3 hours under the open sheet: to the screen lock that is 3 hours without a key
    // (KunciLayar, k6K-1), so the next press shows it; the password opens it and the sheet underneath is as it was
    await kembaliKeLayar(u);
    await isi(u, PLY, "4");
    ke(245);
    await kirim(u);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    ke(260);
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("37"));
    await isi(u, PLY, "5");
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(2));
    expect(muatan(a)[1]!.baris[0]).toMatchObject({ qty: "37", diketik_pada: pada(60) });
    await masuk(a, "pemilik");
    const t = await a.tinjauOpname(CV, id);
    expect(["HPL-0001", "PLY-0009"].map((k) => t.find((r) => r.kode === k)!).map((r) => [r.waktuAcuan, r.waktuDisesuaikan])).toEqual([[pada(60), true], [pada(260), false]]);
    tampil(a, `/opname/${id}`);
    const baris = (await within(await screen.findByRole("region", { name: "Hasil hitungan" })).findByText("HPL-0001")).closest("tr")!;
    expect(await within(baris).findByText(WAKTU_PC)).toBeTruthy();
  });

  it("the same after the page was loaded again: no monotonic clock to compare with, judged by the wall clock alone", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    geserPc = -180 * MENIT;
    ke(240);
    await lembar(a, id);
    await isi(u, HPL, "37");
    geserPc = 0;
    ke(245);
    muatUlang();
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("37"));
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    expect(muatan(a)[0]!.baris[0]).toMatchObject({ umur_ms: 185 * MENIT });
    expect(muatan(a)[0]!.baris[0]).not.toHaveProperty("waktu_ragu");
  });

  it("the PC clock 3 hours fast at the typing, right at the press, the page loaded again (O7-2): the edit lies in the future, so the row is marked", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    geserPc = 180 * MENIT;
    ke(10);
    await lembar(a, id);
    await isi(u, HPL, "40");
    ke(30);
    await jual(a, "3");
    geserPc = 0;
    ke(60);
    muatUlang();
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("40"));
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    expect(muatan(a)[0]!.baris[0]).toMatchObject({ qty: "40", umur_ms: 0, waktu_ragu: true });
    await masuk(a, "pemilik");
    expect((await a.tinjauOpname(CV, id)).find((r) => r.kode === "HPL-0001")).toMatchObject({ waktuAcuan: pada(60), selisih: "3.000", waktuDisesuaikan: true });
  });

  /** A phone counts HPL in two goes ("Tambah"): 10 at minute 10 and 2 at 50, 3 sold at 20, and 4 of the plywood at 51; sent at 60. */
  async function ponselTambah() {
    const { a, id } = await dunia();
    await masuk(a, "pemilik");
    const t = await a.buatTautanHitung({ toko: CV, kunci: kunciBaru(), stok_opname_id: id, nama_penghitung: "Budi Contoh", area: ["Gudang"], hitung_ulang: false, ikat_ponsel: false, berlaku_sampai: null });
    const kode = new URL(JSON.stringify(t).match(/https?:[^"]*#k=[A-Za-z0-9_-]{43}/)![0]).hash.slice(3);
    const hpl = await satuanDari(a, CV, "HPL-0001"), ply = await satuanDari(a, CV, "PLY-0009");
    const perangkat = rahasiaBaru();
    await a.bukaTautanHitung(kode, perangkat);
    await masuk(a, "kasir");
    ke(20);
    await jual(a, "3");
    ke(60);
    const b = (s: typeof hpl, qty: string, menit: number) => ({ barang_id: s.barangId, satuan_jual_id: s.satuanJualId, qty, area: "Gudang", diketik_pada: pada(menit) });
    const j = await a.kirimTautanHitung({ kode, perangkat, kunci: kunciBaru(), waktu_kirim_ponsel: pada(60), selisih_jam_ms: 0, baris: [b(hpl, "10", 10), b(hpl, "2", 50), b(ply, "4", 51)] });
    expect(j.jawaban.ok, JSON.stringify(j)).toBe(true);
    const tinjau = async () => {
      await masuk(a, "pemilik");
      const r = await a.tinjauOpname(CV, id);
      await masuk(a, "kasir");
      return ["HPL-0001", "PLY-0009"].map((x) => r.find((y) => y.kode === x)!).map((y) => [y.qtyHitung, y.waktuAcuan, y.waktuDisesuaikan]);
    };
    return { a, id, hpl: hpl.barangId, ply: ply.barangId, tinjau };
  }

  it("an item the phone counted in two goes (O7-1), only another item corrected on the PC: one row of 12, marked, and still marked by a second untouched send", async () => {
    const { a, id, hpl, ply, tinjau } = await ponselTambah();
    const u = userEvent.setup();
    expect(await tinjau()).toEqual([["12.000", pada(50), false], ["4.000", pada(51), false]]);
    ke(70);
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    await isi(u, PLY, "5");
    await u.type(screen.getByLabelText(`Catatan ${HPL}`), "rak atas");   // a note is not a count: the mark stays with the quantity
    ke(72);
    muatUlang();
    await lembar(a, id);   // the mark is kept with the draft
    await waitFor(() => expect(nilai(PLY)).toBe("5"));
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    expect(muatan(a)[0]!.baris).toEqual([
      { barang_id: hpl, qty: "12", area: "Gudang", catatan: "rak atas", diketik_pada: pada(50), waktu_ragu: true }, { barang_id: ply, qty: "5", area: "Gudang", umur_ms: 2 * MENIT }]);
    expect(MUATAN.kirim_hitung_pc!.safeParse(muatan(a)[0]).success).toBe(true);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    expect(await tinjau()).toEqual([["12.000", pada(50), true], ["5.000", pada(70), false]]);
    ke(80);
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(2));
    expect(muatan(a)[1]!.baris).toEqual([
      { barang_id: hpl, qty: "12", area: "Gudang", catatan: "rak atas", diketik_pada: pada(50), waktu_ragu: true }, { barang_id: ply, qty: "5", area: "Gudang", diketik_pada: pada(70) }]);
    await screen.findByText(/Hitungan area Gudang terkirim/);
    expect(await tinjau()).toEqual([["12.000", pada(50), true], ["5.000", pada(70), false]]);
  });

  it("the same item typed again on the PC is a new count: its age, no mark", async () => {
    const { a, id, hpl, tinjau } = await ponselTambah();
    const u = userEvent.setup();
    ke(70);
    await lembar(a, id);
    await waitFor(() => expect(nilai(HPL)).toBe("12"));
    await isi(u, HPL, "9");
    ke(72);
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    expect(muatan(a)[0]!.baris[0]).toEqual({ barang_id: hpl, qty: "9", area: "Gudang", umur_ms: 2 * MENIT });
    await screen.findByText(/Hitungan area Gudang terkirim/);
    expect(await tinjau()).toEqual([["9.000", pada(70), false], ["4.000", pada(51), false]]);
  });

  it("an item with a box per unit (kO-6): only the dus box corrected, the pak box keeps the time it was counted, also in a third send", async () => {
    const { a, id } = await dunia();
    const u = userEvent.setup();
    const waktu = (n: number) => muatan(a)[n]!.baris.map((r) => [r.qty, r.umur_ms, r.diketik_pada]);
    ke(10);
    await lembar(a, id);
    await isi(u, `${BAUT} dus`, "1");
    ke(14);
    await isi(u, `${BAUT} pak`, "5");
    ke(15);
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(1));
    expect(waktu(0)).toEqual([["1", 5 * MENIT, undefined], ["5", MENIT, undefined]]);
    ke(60);
    await lembar(a, id);
    await waitFor(() => expect(nilai(`${BAUT} pak`)).toBe("5"));
    await isi(u, `${BAUT} dus`, "2");
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(2));
    expect(waktu(1)).toEqual([["2", 0, undefined], ["5", undefined, pada(14)]]);
    ke(90);
    await lembar(a, id);
    await waitFor(() => expect(nilai(`${BAUT} dus`)).toBe("2"));
    await isi(u, PLY, "4");
    await kirim(u);
    await waitFor(() => expect(muatan(a)).toHaveLength(3));
    expect(waktu(2).sort()).toEqual([["2", undefined, pada(60)], ["4", 0, undefined], ["5", undefined, pada(14)]]);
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
    // [rev 3.56] 30 minutes without a key: the first press shows the screen lock and goes nowhere (KunciLayar, k6K-1; since k7S-2 its
    // click reaches no button either, as in a browser); the password opens it and the sheet underneath is as it was
    await kembaliKeLayar(u);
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
  it("barisDenganWaktu: a clock set back gives 0, a draft older than the limit of 7 days the limit, a draft without times nothing", () => {
    const b = (id: string) => ({ barang_id: id, qty: "1", area: "Gudang" });
    const d = (waktu?: number | string) => ({ jumlah: { "": "1" }, catatan: "", ...(waktu === undefined ? {} : { waktu: { "": waktu } }) });
    expect(UMUR_HITUNG_PC_MAKS_MS).toBe(7 * 24 * 60 * MENIT);
    expect(barisDenganWaktu(["a", "b", "c", "d", "e", "f"].map(b), { a: d(900), b: d(5000), c: d(1000 - UMUR_HITUNG_PC_MAKS_MS - 1), d: d("2026-12-07T03:00:00.123456Z"), e: d(), f: d(1000 - 30 * 60 * MENIT) }, 1000, "k"))
      .toEqual([{ ...b("a"), umur_ms: 100 }, { ...b("b"), umur_ms: 0 }, { ...b("c"), umur_ms: UMUR_HITUNG_PC_MAKS_MS }, { ...b("d"), diketik_pada: "2026-12-07T03:00:00.123456Z" }, b("e"),
        { ...b("f"), umur_ms: 30 * 60 * MENIT }]);
  });

  it("barisDenganWaktu: each box of an item goes with its own time", () => {
    const b = (su: string) => ({ barang_id: "x", satuan_jual_id: su, qty: "1", area: "Gudang" });
    expect(barisDenganWaktu([b("dus"), b("pak")], { x: { jumlah: { dus: "1", pak: "1" }, catatan: "", waktu: { dus: 400, pak: "2026-12-07T03:00:00Z" } } }, 1000, "k"))
      .toEqual([{ ...b("dus"), umur_ms: 600 }, { ...b("pak"), diketik_pada: "2026-12-07T03:00:00Z" }]);
  });

  it("the two clocks apart by more than 2 minutes since a box's last edit, either way, mark that row; a sent draft is forgotten", () => {
    let dinding = 0, monoton = 0;
    const asli = jamPc.dinding;
    jamPc.dinding = () => dinding;
    jamPc.monoton = () => monoton;
    try {
      const k = kunciDraf("u", "t", "o", "Gudang");
      const b = { barang_id: "x", qty: "1", area: "Gudang" };
      const ragu = (geser: number, sela = 600_000) => {
        dinding = 10_000_000; monoton = 5_000;
        const draf = { x: { jumlah: { "": "1" }, catatan: "", waktu: { "": catatSuntingan(k, "x", "") } } };
        dinding += sela + geser; monoton += sela;
        return barisDenganWaktu([b], draf, dinding, k)[0]!;
      };
      expect(ragu(0)).toEqual({ ...b, umur_ms: 600_000 });
      expect(ragu(120_000)).toEqual({ ...b, umur_ms: 720_000 });
      expect(ragu(-120_000)).toEqual({ ...b, umur_ms: 480_000 });
      expect(ragu(120_001)).toEqual({ ...b, umur_ms: 720_001, waktu_ragu: true });
      expect(ragu(-120_001)).toEqual({ ...b, umur_ms: 479_999, waktu_ragu: true });
      expect(ragu(-3_600_000)).toEqual({ ...b, umur_ms: 0, waktu_ragu: true });
      // the remembered clock belongs to that one edit: another edit time (another tab wrote the draft), another item or a removed draft has none
      ragu(3_600_000);
      const isian = (waktu: number) => ({ jumlah: { "": "1" }, catatan: "", waktu: { "": waktu } });
      expect(barisDenganWaktu([b], { x: isian(10_000_001) }, dinding, k)[0]).not.toHaveProperty("waktu_ragu");
      expect(barisDenganWaktu([{ ...b, barang_id: "y" }], { y: isian(10_000_000) }, dinding, k)[0]).not.toHaveProperty("waktu_ragu");
      expect(barisDenganWaktu([b], { x: isian(10_000_000) }, dinding, k)[0]).toHaveProperty("waktu_ragu", true);
      hapusDraf(k);
      expect(barisDenganWaktu([b], { x: isian(10_000_000) }, dinding, k)[0]).not.toHaveProperty("waktu_ragu");
    } finally { jamPc.dinding = asli; }
  });

  it("a draft stored with one time per item (before the time per box) gives that time to each of its boxes", () => {
    const k = kunciDraf("u", "t", "o", "Gudang");
    localStorage.setItem(k, JSON.stringify({ versi: 1, isian: { a: { jumlah: { dus: "1", pak: "2" }, catatan: "", diubah: 1234 }, b: { jumlah: { "": "2" }, catatan: "", asal: "2026-12-07T03:00:00Z" } } }));
    expect(bacaDrafLengkap(k).draf).toEqual({ a: { jumlah: { dus: "1", pak: "2" }, catatan: "", waktu: { dus: 1234, pak: 1234 } }, b: { jumlah: { "": "2" }, catatan: "", waktu: { "": "2026-12-07T03:00:00Z" } } });
  });

  it("drafDariKiriman: an item keeps the latest time of its rows, exactly as read; the stored draft gives the times back", () => {
    const r = (noBaris: number, barangId: string, diketikPada: string | null): BarisKirimanPc => ({ noBaris, barangId, satuanJualId: null, satuan: null, isi: null, qty: null,
      area: "Gudang", qtyDasar: "2.000", catatan: null, diketikPada, waktuDisesuaikan: false });
    const { draf } = drafDariKiriman([r(1, "a", "2026-12-07T03:00:00.123456Z"), r(2, "a", "2026-12-07T03:00:00.123457Z"), r(3, "a", "2026-12-07T02:59:00.9Z"), r(4, "b", null)], "Gudang");
    expect(draf).toEqual({ a: { jumlah: { "": "6" }, catatan: "", waktu: { "": "2026-12-07T03:00:00.123457Z" }, ragu: { "": true } }, b: { jumlah: { "": "2" }, catatan: "" } });
    const k = kunciDraf("u", "t", "o", "Gudang");
    const semua = { ...draf, c: { jumlah: { "": "1" }, catatan: "", waktu: { "": 1234 } } };
    tulisDraf(k, semua);
    expect(bacaDrafLengkap(k).draf).toEqual(semua);
  });

  it("barisDenganWaktu: an edit more than 2 minutes in the future marks the row, without any remembered clock", () => {
    const b = { barang_id: "x", qty: "1", area: "Gudang" };
    const baris = (depan: number) => barisDenganWaktu([b], { x: { jumlah: { "": "1" }, catatan: "", waktu: { "": 1_000_000 + depan } } }, 1_000_000, "k")[0];
    expect(baris(120_000)).toEqual({ ...b, umur_ms: 0 });
    expect(baris(120_001)).toEqual({ ...b, umur_ms: 0, waktu_ragu: true });
  });

  it("drafDariKiriman: a box is marked when its rows were counted at different times or one of them is marked, whichever; per box, and kept with the draft", () => {
    const J1 = "2026-12-07T03:00:00.123456Z", J2 = "2026-12-07T03:00:00.123457Z";
    const r = (barangId: string, diketikPada: string | null, x: Partial<BarisKirimanPc> = {}): BarisKirimanPc => ({ noBaris: 1, barangId, satuanJualId: null, satuan: null, isi: null, qty: null,
      area: "Gudang", qtyDasar: "2.000", catatan: null, diketikPada, waktuDisesuaikan: false, ...x });
    const dus = { satuanJualId: "dus", satuan: "dus", isi: "10.000", qty: "1.000", qtyDasar: "10.000" }, pak = { satuanJualId: "pak", satuan: "pak", isi: "4.000", qty: "2.000", qtyDasar: "8.000" };
    const lama = { satuanJualId: "lama", satuan: "bal", isi: "8.000", qty: "1.000", qtyDasar: "8.000" };   // no longer active: goes into the pak box
    const b = (id: string): BarangHitungPc => ({ id, kode: id, nama: id, kategori: "Contoh", merek: null, satuanDasar: "pcs", qtyPecahanBoleh: false, namaToqoo: [],
      satuan: [{ id: "dus", satuan: "dus", isi: "10.000", aktif: true }, { id: "pak", satuan: "pak", isi: "4.000", aktif: true }] });
    const { draf } = drafDariKiriman([
      r("beda", J1), r("beda", J2), r("sama", J1), r("sama", J1), r("satu", J1), r("tanda", J1, { waktuDisesuaikan: true }),
      r("awal", J1, { waktuDisesuaikan: true }), r("awal", J1), r("kosong", null), r("kosong", null), r("separuh", null), r("separuh", J1),
      r("unit", J1, { ...dus, waktuDisesuaikan: true }), r("unit", J2, pak), r("pindah", J2, dus), r("pindah", J1, pak), r("pindah", J2, lama)], "Gudang", [b("unit"), b("pindah")]);
    const ragu = Object.fromEntries(Object.entries(draf).map(([id, x]) => [id, x.ragu]));
    expect(ragu).toEqual({ beda: { "": true }, sama: undefined, satu: undefined, tanda: { "": true }, awal: { "": true }, kosong: undefined, separuh: { "": true },
      unit: { dus: true }, pindah: { pak: true } });
    const k = kunciDraf("u", "t", "o", "Gudang");
    tulisDraf(k, draf);
    expect(bacaDrafLengkap(k).draf).toEqual(draf);
    const baris = (su: string) => ({ barang_id: "unit", satuan_jual_id: su, qty: "1", area: "Gudang" });
    expect(barisDenganWaktu([baris("dus"), baris("pak")], draf, 1000, k)).toEqual([{ ...baris("dus"), diketik_pada: J1, waktu_ragu: true }, { ...baris("pak"), diketik_pada: J2 }]);
    expect(barisDenganWaktu([{ barang_id: "separuh", qty: "4", area: "Gudang" }], draf, 1000, k)).toEqual([{ barang_id: "separuh", qty: "4", area: "Gudang", waktu_ragu: true }]);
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
  for (const x of [{ umur_ms: -1 }, { umur_ms: 1.5 }, { umur_ms: "5" }, { umur_ms: UMUR_HITUNG_PC_MAKS_MS + 1 }, { umur_ms: 0, diketik_pada: pada(1) }]) {
    expect(await coba(x)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].umur_ms" } });
  }
  for (const x of ["true", 1]) expect(await coba({ waktu_ragu: x })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "baris[1].waktu_ragu" } });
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
  expect(await waktu({ umur_ms: MENIT, waktu_ragu: true })).toEqual([59, true]);
  expect(await waktu({ umur_ms: MENIT, waktu_ragu: false })).toEqual([59, false]);
  expect(await waktu({ umur_ms: MENIT, waktu_ragu: null })).toEqual([59, false]);
  ke(UMUR_HITUNG_PC_MAKS_MS / MENIT + 5);   // the count's start is far enough back: only the limit itself marks
  expect(await waktu({ umur_ms: UMUR_HITUNG_PC_MAKS_MS })).toEqual([5, true]);
  expect(await waktu({ umur_ms: UMUR_HITUNG_PC_MAKS_MS - 1 })).toEqual([5, false]);
});
