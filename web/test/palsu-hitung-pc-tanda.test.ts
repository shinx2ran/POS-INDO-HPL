// [rev 3.56] The fake's kirim_hitung_pc keeps the mark "Waktu hitung tidak pasti" as the database does (db/tests/opname-pc-tanda.test.ts):
// an untouched row (diketik_pada) is marked again when any marked row of the same count has its area, item and time, in whatever unit, and
// whether its send still counts, was replaced or was withdrawn. The fake is called directly, without the page's waktu_ragu. Invented data.
import { beforeEach, describe, expect, it } from "vitest";
import { rahasiaBaru } from "../src/data/hitung.ts";
import { kunciBaru } from "../src/data/kirim.ts";
import { AdapterPalsu } from "../src/data/palsu.ts";
import { CV, SEKARANG, muatanTunai, satuanDari } from "./bantu.ts";

const MENIT = 60_000;
/** A WIB clock time of the day, as an ISO instant. */
const pada = (t: string) => new Date(`2026-12-07T${t}:00+07:00`).toISOString();
let jam = SEKARANG.getTime();
const ke = (t: string) => { jam = Date.parse(pada(t)); };
beforeEach(() => ke("09:00"));

const masuk = (a: AdapterPalsu, siapa: "kasir" | "senior" | "pemilik") => a.masuk(`${siapa}@contoh.test`, "sandi123");
const aksi = async (a: AdapterPalsu, nama: string, m: object) => {
  const j = await a.aksiSekali(nama, CV, kunciBaru(), { versi: 1, ...m });
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data as Record<string, unknown>;
};
/** kirim_hitung_pc at `t`, stating the send it replaces; returns the send. */
const pc = async (a: AdapterPalsu, id: string, baris: object[], t: string, sebelum: string | null): Promise<string> => {
  ke(t);
  return (await aksi(a, "kirim_hitung_pc", { stok_opname_id: id, baris, waktu_kirim_pc: pada(t), berlaku_sebelum: { Gudang: sebelum } })).tautan_hitung_id as string;
};
/** The review's line of an item: count time, counted, books at that time, difference, marked. */
const tinjau = async (a: AdapterPalsu, id: string, kode: string) => {
  await masuk(a, "pemilik");
  const t = (await a.tinjauOpname(CV, id)).find((r) => r.kode === kode)!;
  await masuk(a, "kasir");
  return [t.waktuAcuan, t.qtyHitung, t.qtySistemSaatItu, t.selisih, t.waktuDisesuaikan];
};
/** A count of Gudang from 09:00 and `qty` of an item sold at 11:00. */
const dunia = async (kode: string, qty: string) => {
  const a = new AdapterPalsu({ sekarang: () => new Date(jam) });
  await masuk(a, "pemilik");
  const id = ((await aksi(a, "mulai_opname", { jenis: "stok", lengkap: false, area: ["Gudang", "Toko"], judul: "Opname contoh", catatan: null })).stok_opname as { id: string }).id;
  await masuk(a, "kasir");
  await aksi(a, "buka_sesi_kas", { modal_awal: 100_000 });
  ke("11:00");
  const s = await satuanDari(a, CV, kode);
  const kunci = kunciBaru();
  const total = ((await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, qty, 1))).rincian as { total: number }).total;
  expect((await a.aksiSekali("simpan_nota", CV, kunci, muatanTunai(s, qty, total))).ok).toBe(true);
  const ply = (await satuanDari(a, CV, "PLY-0009")).barangId;
  return { a, id, s, ply: (n: string, x: object = { umur_ms: 0 }) => ({ barang_id: ply, qty: n, area: "Gudang", ...x }) };
};
/** A link of Gudang made at `t`; `kirim` sends its rows. */
const tautan = async (a: AdapterPalsu, id: string, t: string, ulang: boolean) => {
  ke(t);
  await masuk(a, "pemilik");
  const j = await a.buatTautanHitung({ toko: CV, kunci: kunciBaru(), stok_opname_id: id, nama_penghitung: "Budi Contoh", area: ["Gudang"], hitung_ulang: ulang, ikat_ponsel: false, berlaku_sampai: null });
  expect(j.jawaban.ok, JSON.stringify(j.jawaban)).toBe(true);
  await masuk(a, "kasir");
  return async (baris: { barang_id: string; satuan_jual_id: string; qty: string; area: string; diketik_pada: string }[], tiba: string, jamPonsel = tiba) => {
    ke(tiba);
    const h = await a.kirimTautanHitung({ kode: new URL(j.tautan!).hash.slice(3), perangkat: rahasiaBaru(), kunci: kunciBaru(), waktu_kirim_ponsel: pada(jamPonsel), baris });
    expect(h.jawaban.ok, JSON.stringify(h.jawaban)).toBe(true);
    return h.jawaban.data!.tautan_hitung_id;
  };
};
/** HPL has 40 in the books, 3 sold at 11:00; counted as 37 at 13:00, dated 10:00 by a PC clock 3 hours slow, and marked. */
const awal = async () => {
  const d = await dunia("HPL-0001", "3");
  const hpl = (qty: string, x: object) => ({ barang_id: d.s.barangId, qty, area: "Gudang", ...x });
  const satu = await pc(d.a, d.id, [hpl("37", { umur_ms: 185 * MENIT, waktu_ragu: true }), d.ply("4")], "13:05", null);
  expect(await tinjau(d.a, d.id, "HPL-0001")).toEqual(TINJAU);
  return { ...d, hpl, satu, lagi: () => [hpl("37", { diketik_pada: pada("10:00") }), d.ply("5")] };
};
const TINJAU = [pada("10:00"), "37.000", "40.000", "-3.000", true];

describe("the fake marks an untouched row again", () => {
  it("the marked send withdrawn by the owner", async () => {
    const { a, id, satu, lagi } = await awal();
    ke("13:15");
    await masuk(a, "pemilik");
    await aksi(a, "tarik_tautan_hitung", { tautan_hitung_id: satu });
    await masuk(a, "kasir");
    await pc(a, id, lagi(), "13:20", null);
    expect(await tinjau(a, id, "HPL-0001")).toEqual(TINJAU);
  });

  it("the marked send replaced by another user's", async () => {
    const { a, id, satu, hpl, ply, lagi } = await awal();
    await masuk(a, "senior");
    const lain = await pc(a, id, [hpl("37", { umur_ms: 0 }), ply("4")], "13:10", satu);
    expect(await tinjau(a, id, "HPL-0001")).toEqual([pada("13:10"), "37.000", "37.000", "0.000", false]);
    await pc(a, id, lagi(), "13:20", lain);
    expect(await tinjau(a, id, "HPL-0001")).toEqual(TINJAU);
  });

  it("the marked send replaced by a recount link without a row of the item", async () => {
    const { a, id, lagi } = await awal();
    const p = await satuanDari(a, CV, "PLY-0009");
    const l = await (await tautan(a, id, "13:06", true))([{ barang_id: p.barangId, satuan_jual_id: p.satuanJualId, qty: "5", area: "Gudang", diketik_pada: pada("13:09") }], "13:10");
    await pc(a, id, lagi(), "13:20", l);
    expect(await tinjau(a, id, "HPL-0001")).toEqual(TINJAU);
  });

  it("a phone's 1 dus (12 kaleng) with a wrong clock, back from the sheet as 12 kaleng", async () => {
    const { a, id, s, ply } = await dunia("LEM-0001", "18");   // books 30, 12 on the shelf after 11:00
    const dus = await satuanDari(a, CV, "LEM-0001", "dus");
    const kirim = await tautan(a, id, "12:00", false);
    // the phone's clock is 15 minutes behind at the send: every row is shifted by it and marked
    const l = await kirim([{ barang_id: s.barangId, satuan_jual_id: dus.satuanJualId, qty: "1", area: "Gudang", diketik_pada: pada("10:00") }], "13:05", "12:50");
    const sebelum = [pada("10:15"), "12.000", "30.000", "-18.000", true];
    expect(await tinjau(a, id, "LEM-0001")).toEqual(sebelum);
    await pc(a, id, [{ barang_id: s.barangId, qty: "12", area: "Gudang", diketik_pada: pada("10:15") }, ply("5")], "13:20", l);
    expect(await tinjau(a, id, "LEM-0001")).toEqual(sebelum);
  });
});

it("the fake does not mark a retyped row, another area, another item or another millisecond", async () => {
  const { a, id, satu, hpl, ply } = await awal();
  const w = { diketik_pada: pada("10:00") };
  const ragu = async (kode: string) => (await tinjau(a, id, kode))[4];
  const dua = await pc(a, id, [hpl("37", { umur_ms: 200 * MENIT }), ply("4", w)], "13:20", satu);
  expect(await tinjau(a, id, "HPL-0001")).toEqual([pada("10:00"), "37.000", "40.000", "-3.000", false]);
  expect(await ragu("PLY-0009")).toBe(false);
  const tiga = await pc(a, id, [hpl("37", { diketik_pada: pada("10:00").replace(".000Z", ".001Z") })], "13:21", dua);
  expect(await ragu("HPL-0001")).toBe(false);
  await pc(a, id, [ply("4")], "13:22", tiga);
  ke("13:23");
  await aksi(a, "kirim_hitung_pc", { stok_opname_id: id, baris: [{ ...hpl("37", w), area: "Toko" }] });
  expect(await ragu("HPL-0001")).toBe(false);
});
