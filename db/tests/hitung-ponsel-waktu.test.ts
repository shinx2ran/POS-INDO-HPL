// [rev 3.56] The count time of a phone count (4.9 kirim_hitung step 4): a late resend and a new link must not move it.
// selisih_jam_ms is the phone's clock offset (server minus phone) measured when the link was opened; it is the shift.
// Without it (an older page) the shift is still arrival minus waktu_kirim_ponsel, and a shift over 2 minutes marks
// every row waktu_disesuaikan. The lower clamp is the count's start minus 5 minutes. Every name and figure is invented.
import { MUATAN } from "@pos/kontrak";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, type Jawaban, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { isiStok, simpanNota } from "./jual-bantu.ts";
import { barangBaru } from "./beli-bantu.ts";
import { bacaView, muatOk, muatanStok } from "./saldo-bantu.ts";
import { type BarisKirim, PONSEL1, WIB, buatTautanOk, buka, jejakOpname, mulaiOk, pada, setujui, stok, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
type B = { id: string; sj: string };

beforeAll(async () => {
  db = await isiUji("hitung_ponsel_waktu");
  k = db.klien;
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }]));
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, pada("07:00"));
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

const barang = async (qty: string): Promise<B> => {
  const b = await barangBaru(k, CV, { harga: 20000 });
  await isiStok(k, CV, b.id, qty, 10000);
  return b;
};
const jual = async (b: B, qty: string, jam: string) => {
  const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty }] }, pada(jam));
  expect(j.ok, JSON.stringify(j)).toBe(true);
};
const baris = (b: B, qty: string, ketik: string): BarisKirim => ({ barang_id: b.id, satuan_jual_id: b.sj, qty, area: "R1", diketik_pada: ketik });
/** kirim_hitung arriving at `tiba`, with the payload fields given (waktu_kirim_ponsel, selisih_jam_ms). */
const kirim = (tautan: string, tiba: string, rows: BarisKirim[], m: { waktu_kirim_ponsel: string; selisih_jam_ms?: unknown }): Promise<Jawaban> =>
  aksi(k, `tautan:${tautan}`, CV, "kirim_hitung", { versi: 1, tautan_hitung_id: tautan, perangkat_hash: PONSEL1, baris: rows, ...m },
    { jalur: "T", ...pada(tiba) });
const terima = async (tautan: string) => (await k.query(
  "SELECT diketik_pada, waktu_disesuaikan FROM baris_hitung WHERE tautan_hitung_id = $1 ORDER BY no_baris", [tautan])).rows;
/** The count's review line of the item, after closing; then the approval, then the stock. */
const selesaikan = async (op: string, b: B, jamTutup: string, jamSetuju: string) => {
  expect((await tutup(k, CV, op, pada(jamTutup))).ok).toBe(true);
  const t = (await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op])).find((x) => x.barang_id === b.id)!;
  const s = await setujui(k, CV, op, pada(jamSetuju));
  expect(s.ok, JSON.stringify(s)).toBe(true);
  return { waktu: new Date(t.waktu_acuan as string).toISOString(), sistem: t.qty_sistem_saat_itu, selisih: t.selisih, disesuaikan: t.waktu_disesuaikan,
    stok: await stok(k, b.id) };
};

describe("a resend that arrives late (h08-1, H24-1)", () => {
  it("typed 10 at 08:30, Kirim at 08:40 without signal, 3 sold at 08:50, the resend arrives 09:10: count time 08:30, difference 0, stock 7", async () => {
    const p = await barang("10");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("08:00"));
    const l = await buatTautanOk(k, CV, op, { area: ["R1"] }, pada("08:01"));
    expect((await buka(k, CV, l, pada("08:05"))).ok).toBe(true);
    await jual(p, "3", "08:50");
    const j = await kirim(l, "09:10", [baris(p, "10", WIB("08:30"))], { waktu_kirim_ponsel: WIB("08:40"), selisih_jam_ms: 0 });
    expect(j).toMatchObject({ ok: true, peringatan: [] });
    expect(await selesaikan(op, p, "09:20", "09:30"))
      .toEqual({ waktu: WIB("08:30"), sistem: "10.000", selisih: "0.000", disesuaikan: false, stok: "7.000" });
  });

  it("typed 100 at 10:00, first send at 10:01 lost, 10 sold at 10:10, resent at 10:30 with a clock 90 s off: compared with 100, stock 90", async () => {
    const p = await barang("100");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("09:45"));
    const l = await buatTautanOk(k, CV, op, { area: ["R1"] }, pada("09:50"));
    expect((await buka(k, CV, l, pada("09:55"))).ok).toBe(true);
    await jual(p, "10", "10:10");
    // an offset of at most 2 minutes counts as none, as before
    const j = await kirim(l, "10:30", [baris(p, "100", WIB("10:00"))], { waktu_kirim_ponsel: WIB("10:01"), selisih_jam_ms: 90_000 });
    expect(j).toMatchObject({ ok: true, peringatan: [] });
    expect(await selesaikan(op, p, "10:40", "10:50"))
      .toEqual({ waktu: WIB("10:00"), sistem: "100.000", selisih: "0.000", disesuaikan: false, stok: "90.000" });
  });
});

describe("a phone whose clock is 30 minutes slow", () => {
  it("no delay: the count time is corrected by +30 minutes; and a late resend adds nothing to it", async () => {
    const [p, q] = [await barang("10"), await barang("10")];
    const op = await mulaiOk(k, CV, { area: ["R1", "R2"] }, pada("11:00"));
    const l = await buatTautanOk(k, CV, op, { area: ["R1"] }, pada("11:01"));
    expect((await buka(k, CV, l, pada("11:05"))).ok).toBe(true);
    await jual(p, "3", "11:15");
    // p counted 7 at 11:30 (the phone says 11:00), sent at once at 11:40 (the phone says 11:10)
    const j = await kirim(l, "11:40", [baris(p, "7", WIB("11:00"))], { waktu_kirim_ponsel: WIB("11:10"), selisih_jam_ms: 30 * 60_000 });
    expect(j).toMatchObject({ ok: true, peringatan: [] });
    expect(await terima(l)).toEqual([{ diketik_pada: new Date(WIB("11:30")), waktu_disesuaikan: false }]);
    // q counted 10 at 11:45 (phone 11:15), Kirim at 11:50 (phone 11:20) lost, 4 sold at 11:55, the resend arrives 12:20
    const l2 = await buatTautanOk(k, CV, op, { area: ["R2"] }, pada("11:42"));
    expect((await buka(k, CV, l2, pada("11:43"))).ok).toBe(true);
    await jual(q, "4", "11:55");
    expect(await kirim(l2, "12:20", [{ ...baris(q, "10", WIB("11:15")), area: "R2" }], { waktu_kirim_ponsel: WIB("11:20"), selisih_jam_ms: 30 * 60_000 }))
      .toMatchObject({ ok: true, peringatan: [] });
    expect(await terima(l2)).toEqual([{ diketik_pada: new Date(WIB("11:45")), waktu_disesuaikan: false }]);
    expect(await selesaikan(op, p, "12:30", "12:40"))
      .toEqual({ waktu: WIB("11:30"), sistem: "7.000", selisih: "0.000", disesuaikan: false, stok: "7.000" });
    expect(await stok(k, q.id)).toBe("6.000");
  });
});

describe("rows handed over to a new link (h08-3)", () => {
  it("counted 10 at 13:10 on a link killed by a close, 3 sold at 13:30, sent on a link opened 14:00: count time 13:10, stock 7", async () => {
    const p = await barang("10");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("13:00"));
    const l1 = await buatTautanOk(k, CV, op, { area: ["R1"] }, pada("13:01"));
    expect((await buka(k, CV, l1, pada("13:02"))).ok).toBe(true);
    expect((await tutup(k, CV, op, pada("13:20"))).ok).toBe(true);
    expect((await tutup(k, CV, op, pada("13:21"), true)).ok).toBe(true);
    await jual(p, "3", "13:30");
    const l2 = await buatTautanOk(k, CV, op, { area: ["R1"] }, pada("13:59"));
    expect((await buka(k, CV, l2, pada("14:00"))).ok).toBe(true);
    const j = await kirim(l2, "14:02", [baris(p, "10", WIB("13:10"))], { waktu_kirim_ponsel: WIB("14:02"), selisih_jam_ms: 0 });
    expect(j).toMatchObject({ ok: true, peringatan: [] });
    expect(await selesaikan(op, p, "14:10", "14:20"))
      .toEqual({ waktu: WIB("13:10"), sistem: "10.000", selisih: "0.000", disesuaikan: false, stok: "7.000" });
  });
});

describe("the clamp, an older page and the field's shape", () => {
  let p: B;
  let op = "";
  const tautan = async (jam: string) => {
    const l = await buatTautanOk(k, CV, op, { area: ["R1"], hitung_ulang: true }, pada(jam));
    expect((await buka(k, CV, l, pada(jam))).ok).toBe(true);
    return l;
  };
  beforeAll(async () => {
    p = await barang("10");
    op = await mulaiOk(k, CV, { area: ["R1"] }, pada("15:00"));
  });

  it("the clamp is [the count's start − 5 minutes, arrival]: only the rows outside it are moved and marked", async () => {
    const l = await tautan("16:00");
    const j = await kirim(l, "16:30", [baris(p, "1", WIB("14:55")), baris(p, "2", WIB("14:54:59")), baris(p, "3", WIB("16:30:01"))],
      { waktu_kirim_ponsel: WIB("16:30"), selisih_jam_ms: 0 });
    expect(j).toMatchObject({ ok: true, peringatan: [{ kode: "WAKTU_PONSEL_DISESUAIKAN", rincian: { jumlah_baris: 2 } }] });
    expect(await terima(l)).toEqual([
      { diketik_pada: new Date(WIB("14:55")), waktu_disesuaikan: false },
      { diketik_pada: new Date(WIB("14:55")), waktu_disesuaikan: true },
      { diketik_pada: new Date(WIB("16:30")), waktu_disesuaikan: true }]);
  });

  it("an older page (no selisih_jam_ms): the old shift, every row marked when it is over 2 minutes, none at 2 minutes", async () => {
    const l = await tautan("16:31");
    const j = await kirim(l, "17:00", [baris(p, "1", WIB("16:32")), baris(p, "2", WIB("16:33"))], { waktu_kirim_ponsel: WIB("16:57:59") });
    expect(j).toMatchObject({ ok: true, peringatan: [{ kode: "WAKTU_PONSEL_DISESUAIKAN", rincian: { jumlah_baris: 2 } }] });
    expect(await terima(l)).toEqual([
      { diketik_pada: new Date(WIB("16:34:01")), waktu_disesuaikan: true }, { diketik_pada: new Date(WIB("16:35:01")), waktu_disesuaikan: true }]);
    const l2 = await tautan("17:01");
    expect(await kirim(l2, "17:10", [baris(p, "1", WIB("17:05"))], { waktu_kirim_ponsel: WIB("17:08") })).toMatchObject({ ok: true, peringatan: [] });
    expect(await terima(l2)).toEqual([{ diketik_pada: new Date(WIB("17:05")), waktu_disesuaikan: false }]);
  });

  it.each([1.5, "0", true, {}, 86_400_001, -86_400_001])("selisih_jam_ms %j: MUATAN_TIDAK_VALID in SQL and zod, nothing written", async (nilai) => {
    const l = await tautan("17:11");
    const m = { waktu_kirim_ponsel: WIB("17:20"), selisih_jam_ms: nilai };
    const n = await jejakOpname(k);
    expect(await kirim(l, "17:20", [baris(p, "1", WIB("17:15"))], m))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "selisih_jam_ms" } });
    expect(await jejakOpname(k)).toEqual(n);
    expect(MUATAN.kirim_hitung!.safeParse({ versi: 1, tautan_hitung_id: l, perangkat_hash: PONSEL1, baris: [baris(p, "1", WIB("17:15"))], ...m }).success).toBe(false);
  });
  it.each([0, 86_400_000, -86_400_000, null])("selisih_jam_ms %j is accepted by SQL and zod (null: as absent)", async (nilai) => {
    const l = await tautan("17:21");
    const m = { waktu_kirim_ponsel: WIB("17:30"), selisih_jam_ms: nilai };
    expect((await kirim(l, "17:30", [baris(p, "1", WIB("17:25"))], m)).ok).toBe(true);
    expect(MUATAN.kirim_hitung!.safeParse({ versi: 1, tautan_hitung_id: l, perangkat_hash: PONSEL1, baris: [baris(p, "1", WIB("17:25"))], ...m }).success).toBe(true);
  });
});
