// [rev 3.56] The mark "Waktu hitung tidak pasti" (baris_hitung.waktu_disesuaikan) outlasts the PC count sheet (4.9 kirim_hitung_pc):
// an untouched row goes back with the count time it had (diketik_pada) and is marked again when ANY marked row of the same count has
// that area, item and time: whatever its unit, and whether the send it belongs to still counts, was replaced or was withdrawn.
// The payloads carry no waktu_ragu for such a row: the database holds the mark by itself. Every name and figure is invented.
import type pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { isiStok, simpanNota } from "./jual-bantu.ts";
import { barangBaru } from "./beli-bantu.ts";
import { bacaView } from "./saldo-bantu.ts";
import { WIB, batalkan, buatTautanOk, kirim, kirimOk, mulaiOk, pada, setujui, stok, tarik, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
type B = { id: string; sj: string };
const TGL = "2027-01-06";
const MENIT = 60_000;
const jam = (t: string) => WIB(t, TGL);

beforeAll(async () => {
  db = await isiUji("opname_pc_tanda");
  k = db.klien;
  await isiStok(k, CV, BRG.trip, "20", 150000);
  await isiStok(k, TOKO2, BRG.cat, "2", 200000);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, pada("07:00", TGL));
}, 240_000);
afterAll(async () => {
  await db?.tutup();
});
afterEach(async () => {
  const r = await k.query("SELECT o.id, o.toko_id FROM stok_opname o WHERE NOT EXISTS (SELECT 1 FROM kejadian_opname e WHERE e.opname_akhir = o.id)");
  for (const x of r.rows) await batalkan(k, x.toko_id, x.id, pada("23:00", TGL));
});

const barang = async (qty: string): Promise<B> => {
  const b = await barangBaru(k, CV, { harga: 20000 });
  await isiStok(k, CV, b.id, qty, 10000);
  return b;
};
const jual = async (id: string, sj: string, qty: string, t: string) => {
  const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: id, satuan_jual_id: sj, qty }] }, pada(t, TGL));
  expect(j.ok, JSON.stringify(j)).toBe(true);
};
const mulai = (t = "09:00", area = ["R1"], toko = CV) => mulaiOk(k, toko, { area }, pada(t, TGL));
/** A row of the PC sheet, in the base unit; `w` holds diketik_pada or umur_ms. */
const baris = (b: { id: string }, qty: string, w: Record<string, unknown> = {}) => ({ barang_id: b.id, qty, area: "R1", ...w });
/** kirim_hitung_pc pressed and arriving at `t`, stating the send it replaces in R1 when given; returns the send. */
const pc = async (op: string, rows: unknown[], t: string, sebelum?: string | null, uid = KASIR, toko = CV): Promise<string> => {
  const j = await aksi(k, uid, toko, "kirim_hitung_pc", { versi: 1, stok_opname_id: op, baris: rows, waktu_kirim_pc: jam(t),
    ...(sebelum === undefined ? {} : { berlaku_sebelum: { R1: sebelum } }) }, pada(t, TGL));
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data.tautan_hitung_id as string;
};
/** [count time as the database gives it, marked, quantity, unit] per stored row of a send. */
const isi = async (tautan: string) => (await k.query(
  `SELECT to_char(diketik_pada AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS w, waktu_disesuaikan AS ragu, qty::text AS qty, satuan
     FROM baris_hitung WHERE tautan_hitung_id = $1 ORDER BY no_baris`, [tautan])).rows.map((x) => [x.w, x.ragu, x.qty, x.satuan]);
/** The review's line of an item: count time, counted, books at that time, difference, marked. */
const tinjau = async (op: string, id: string) => {
  const t = (await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op])).find((x) => x.barang_id === id)!;
  return { waktu: new Date(t.waktu_acuan as string).toISOString(), hitung: t.qty_hitung, sistem: t.qty_sistem_saat_itu, selisih: t.selisih, ragu: t.waktu_disesuaikan };
};
const setujuiSemua = async (op: string) => {
  expect((await tutup(k, CV, op, pada("17:00", TGL))).ok).toBe(true);
  const s = await setujui(k, CV, op, pada("17:10", TGL));
  expect(s.ok, JSON.stringify(s)).toBe(true);
};
/** A has 10 in the books and 3 are sold at 11:00. A is counted as 7 at 13:00, dated 10:00 by a PC clock 3 hours slow, and marked. */
const awal = async (area = ["R1"]) => {
  const a = await barang("10"), b = await barang("5");
  const op = await mulai("09:00", area);
  await jual(a.id, a.sj, "3", "11:00");
  const satu = await pc(op, [baris(a, "7", { umur_ms: 185 * MENIT, waktu_ragu: true }), baris(b, "4", { umur_ms: 0 })], "13:05", null);
  expect(await isi(satu)).toEqual([[jam("10:00"), true, "7.000", "lembar"], [jam("13:05"), false, "4.000", "lembar"]]);
  return { a, b, op, satu };
};
/** The sheet at 13:20: only B corrected, A goes back untouched with its count time. */
const lembar = (a: B, b: B) => [baris(a, "7", { diketik_pada: jam("10:00") }), baris(b, "5", { umur_ms: 0 })];
const TINJAU_A = { waktu: jam("10:00"), hitung: "7.000", sistem: "10.000", selisih: "-3.000", ragu: true };

describe("an untouched row stays marked when the send that marked it no longer counts (k6O-2)", () => {
  it("withdrawn by the owner at 13:15, the sheet sent at 13:20", async () => {
    const { a, b, op, satu } = await awal();
    expect((await tarik(k, CV, satu, pada("13:15", TGL))).ok).toBe(true);
    const dua = await pc(op, lembar(a, b), "13:20", null);
    expect(await isi(dua)).toEqual([[jam("10:00"), true, "7.000", "lembar"], [jam("13:20"), false, "5.000", "lembar"]]);
    expect(await tinjau(op, a.id)).toEqual(TINJAU_A);
    expect(await tinjau(op, b.id)).toMatchObject({ selisih: "0.000", ragu: false });
  });

  it("replaced by another user's send at 13:10, 'Tetap kirim isian saya' at 13:20: the owner is warned before stock 4 is booked", async () => {
    const { a, b, op, satu } = await awal();
    const lain = await pc(op, [baris(a, "7", { umur_ms: 0 }), baris(b, "4", { umur_ms: 0 })], "13:10", satu, SENIOR);
    expect(await isi(lain)).toEqual([[jam("13:10"), false, "7.000", "lembar"], [jam("13:10"), false, "4.000", "lembar"]]);
    const dua = await pc(op, lembar(a, b), "13:20", lain);
    expect(await isi(dua)).toEqual([[jam("10:00"), true, "7.000", "lembar"], [jam("13:20"), false, "5.000", "lembar"]]);
    expect(await tinjau(op, a.id)).toEqual(TINJAU_A);
    // the mark changes no quantity: approved all the same, 7 - 3 is booked
    await setujuiSemua(op);
    expect([await stok(k, a.id), await stok(k, b.id)]).toEqual(["4.000", "5.000"]);
  });

  it("replaced by a recount link at 13:10 that has no row of A", async () => {
    const { a, b, op } = await awal();
    const l = await buatTautanOk(k, CV, op, { area: ["R1"], hitung_ulang: true }, pada("13:06", TGL));
    await kirimOk(k, CV, l, [{ barang_id: b.id, satuan_jual_id: b.sj, qty: "5", area: "R1", diketik_pada: jam("13:09") }], pada("13:10", TGL));
    const dua = await pc(op, lembar(a, b), "13:20", l);
    expect(await isi(dua)).toEqual([[jam("10:00"), true, "7.000", "lembar"], [jam("13:20"), false, "5.000", "lembar"]]);
    expect(await tinjau(op, a.id)).toEqual(TINJAU_A);
  });
});

describe("an untouched row stays marked in another unit (k6O-1)", () => {
  it("a phone's 1 ikat (10 lembar) with a wrong clock goes back from the sheet as 10 lembar", async () => {
    const op = await mulai();
    await jual(BRG.trip, SJ.trip_lembar, "10", "11:00");   // books 20 before, 10 on the shelf now
    const l = await buatTautanOk(k, CV, op, { area: ["R1"] }, pada("09:05", TGL));
    // the phone's clock is 15 minutes behind at the send: every row is shifted by it and marked
    const p = await kirim(k, CV, l, [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_ikat, qty: "1", area: "R1", diketik_pada: jam("10:00") },
      { barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "4", area: "R1", diketik_pada: jam("12:49") }], pada("13:05", TGL), { waktu_kirim_ponsel: jam("12:50") });
    expect(p.ok, JSON.stringify(p)).toBe(true);
    expect((await isi(l))[0]).toEqual([jam("10:15"), true, "1.000", "ikat"]);
    const sebelum = await tinjau(op, BRG.trip);
    expect(sebelum).toEqual({ waktu: jam("10:15"), hitung: "10.000", sistem: "20.000", selisih: "-10.000", ragu: true });
    const dua = await pc(op, [baris({ id: BRG.trip }, "10", { diketik_pada: jam("10:15") }), baris({ id: BRG.kabel }, "5", { umur_ms: 0 })], "13:20", l);
    expect(await isi(dua)).toEqual([[jam("10:15"), true, "10.000", "lembar"], [jam("13:20"), false, "5.000", "meter"]]);
    expect(await tinjau(op, BRG.trip)).toEqual(sebelum);
  });

  it("two marked rows of one item at one instant (1 ikat and 3 lembar) mark the one row they come back as once, and no row is doubled", async () => {
    const op = await mulai();
    const w = { umur_ms: 5 * MENIT, waktu_ragu: true };
    const satu = await pc(op, [{ ...baris({ id: BRG.trip }, "1", w), satuan_jual_id: SJ.trip_ikat }, baris({ id: BRG.trip }, "3", w)], "13:05");
    expect(await isi(satu)).toEqual([[jam("13:00"), true, "1.000", "ikat"], [jam("13:00"), true, "3.000", "lembar"]]);
    const dua = await pc(op, [baris({ id: BRG.trip }, "13", { diketik_pada: jam("13:00") })], "13:20", satu);
    expect(await isi(dua)).toEqual([[jam("13:00"), true, "13.000", "lembar"]]);
  });
});

describe("only an untouched row of the same area, item and time of this count", () => {
  it("the send that marked it still counts: marked over five sends by two users", async () => {
    const { a, b, op, satu } = await awal();
    let t = satu;
    for (let i = 0; i < 4; i++) {
      t = await pc(op, [baris(a, "7", { diketik_pada: jam("10:00"), catatan: `rak ${i}` }), baris(b, `${i}`, { umur_ms: 0 })], `13:2${i}`, t, i % 2 ? KASIR : SENIOR);
      expect((await isi(t)).map((x) => x.slice(0, 2))).toEqual([[jam("10:00"), true], [jam(`13:2${i}`), false]]);
    }
  });

  it("a retyped quantity is not marked, not even when it lands on the marked instant", async () => {
    const { a, b, op, satu } = await awal();
    const dua = await pc(op, [baris(a, "7", { umur_ms: 200 * MENIT }), baris(b, "5", { umur_ms: 0 })], "13:20", satu);
    expect((await isi(dua))[0]).toEqual([jam("10:00"), false, "7.000", "lembar"]);
  });

  it("by decision, one mark too many: an untouched row whose time equals that of a marked row of an older send, to the millisecond, is marked", async () => {
    const { a, op, satu } = await awal();
    const dua = await pc(op, [baris(a, "7", { umur_ms: 200 * MENIT })], "13:20", satu);
    // the time alone cannot tell the retyped 10:00 from the marked 10:00 of the older send
    const tiga = await pc(op, [baris(a, "7", { diketik_pada: jam("10:00") })], "13:30", dua);
    expect((await isi(tiga))[0]!.slice(0, 2)).toEqual([jam("10:00"), true]);
    const satuMs = jam("10:00").replace(".000Z", ".001Z");
    expect((await isi(await pc(op, [baris(a, "7", { diketik_pada: satuMs })], "13:31", tiga)))[0]!.slice(0, 2)).toEqual([satuMs, false]);
  });

  it("another area or another item with the same count time is not marked", async () => {
    const { a, b, op } = await awal(["R1", "R2"]);
    const w = { diketik_pada: jam("10:00") };
    const dua = await pc(op, [{ ...baris(a, "7", w), area: "R2" }, baris(b, "5", w)], "13:20");
    expect((await isi(dua)).map((x) => x.slice(0, 2))).toEqual([[jam("10:00"), false], [jam("10:00"), false]]);
  });

  it("two rows of one item with different marks each keep their own, in either order", async () => {
    const { a, op, satu } = await awal();
    const ragu = baris(a, "3", { diketik_pada: jam("10:00") }), pasti = baris(a, "4", { diketik_pada: jam("12:00") });
    const dua = await pc(op, [ragu, pasti], "13:20", satu);
    expect((await isi(dua)).map((x) => x[1])).toEqual([true, false]);
    const tiga = await pc(op, [pasti, ragu], "13:30", dua);
    expect((await isi(tiga)).map((x) => x.slice(0, 3))).toEqual([[jam("12:00"), false, "4.000"], [jam("10:00"), true, "3.000"]]);
  });

  it("a marked row of another count of the store, with the same item, area and time, does not mark this one", async () => {
    const a = await barang("10");
    const lama = await mulai("09:00");
    const satu = await pc(lama, [baris(a, "10", { umur_ms: 0, waktu_ragu: true })], "09:57");
    expect((await isi(satu))[0]!.slice(0, 2)).toEqual([jam("09:57"), true]);
    expect((await batalkan(k, CV, lama, pada("09:58", TGL))).ok).toBe(true);
    const op = await mulai("10:00");   // its rows may be dated from 09:55
    const dua = await pc(op, [baris(a, "10", { diketik_pada: jam("09:57") })], "10:10", null);
    expect((await isi(dua))[0]!.slice(0, 2)).toEqual([jam("09:57"), false]);
  });

  it("the counts of the two stores do not mark each other", async () => {
    const a = await barang("10"), cat = { id: BRG.cat };
    const op = await mulai(), op2 = await mulai("09:00", ["R1"], TOKO2);
    const ragu = { umur_ms: 5 * MENIT, waktu_ragu: true }, lagi = { diketik_pada: jam("13:00") };
    const cat1 = await pc(op2, [baris(cat, "2", ragu)], "13:05", null, PEMILIK, TOKO2);
    expect((await isi(cat1))[0]!.slice(0, 2)).toEqual([jam("13:00"), true]);
    const a1 = await pc(op, [baris(a, "10", lagi)], "13:10", null);
    expect((await isi(a1))[0]!.slice(0, 2)).toEqual([jam("13:00"), false]);
    expect((await isi(await pc(op2, [baris(cat, "2", lagi)], "13:20", cat1, PEMILIK, TOKO2)))[0]!.slice(0, 2)).toEqual([jam("13:00"), true]);
    // the other store's marked item cannot be sent into this store's count
    const j = await aksi(k, KASIR, CV, "kirim_hitung_pc", { versi: 1, stok_opname_id: op, baris: [baris(cat, "2", lagi)] }, pada("13:25", TGL));
    expect(j).toMatchObject({ ok: false, kode: "BARANG_TOKO_LAIN" });
  });
});
