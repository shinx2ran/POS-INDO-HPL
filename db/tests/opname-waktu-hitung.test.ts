// [rev 3.56] The count time of a PC count (4.9 kirim_hitung_pc step 6) and the approval's warning about a paper nota
// entered after the count (setujui_opname step 5). A row of a PC call states one of: diketik_pada (an untouched row of the
// prefilled sheet: the count time it already had) or umur_ms (a row typed on the sheet: how long before the press); with
// neither (an older page) its time is the call's. Both are kept inside [the count's start - 5 minutes, the call], a moved
// row is waktu_disesuaikan, and a press more than 2 minutes away from the call (waktu_kirim_pc) marks the umur_ms rows.
// A row may be up to 7 days old; one at that limit, or one the page says it cannot date (waktu_ragu), is marked too.
// A marked row sent again untouched (its diketik_pada) stays marked.
// Every name and figure is invented.
import { MUATAN, UMUR_HITUNG_PC_MAKS_MS } from "@pos/kontrak";
import type pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, galatDari } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, type Jawaban, SENIOR, SJ, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { barangBaru } from "./beli-bantu.ts";
import { bacaView, mintaSetuju, muatOk, muatanStok } from "./saldo-bantu.ts";
import { WIB, batalkan, buatTautanOk, jejakOpname, kirimOk, mulaiOk, pada, setujui, stok, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
type B = { id: string; sj: string };
const MENIT = 60_000;

beforeAll(async () => {
  db = await isiUji("opname_waktu_hitung");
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
const jual = async (b: B, qty: string, jam: string, tgl?: string) => {
  const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty }] }, pada(jam, tgl));
  expect(j.ok, JSON.stringify(j)).toBe(true);
};
/** A row of the PC sheet; `w` holds diketik_pada or umur_ms. */
const baris = (b: B, qty: string, w: Record<string, unknown> = {}) => ({ barang_id: b.id, qty, area: "R1", ...w });
/** kirim_hitung_pc arriving at `tiba`; `m` holds waktu_kirim_pc and berlaku_sebelum. */
const pc = (op: string, rows: unknown[], tiba: string, m: Record<string, unknown> = {}, uid = KASIR): Promise<Jawaban> =>
  aksi(k, uid, CV, "kirim_hitung_pc", { versi: 1, stok_opname_id: op, baris: rows, ...m }, pada(tiba));
const pcOk = async (...a: Parameters<typeof pc>): Promise<string> => {
  const j = await pc(...a);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data.tautan_hitung_id as string;
};
/** The rows a call wrote: time (exact, as the database gives it back), received, marked. */
const terima = async (tautan: string): Promise<{ ketik: string; terima: string; ragu: boolean }[]> => (await k.query(
  `SELECT to_char(diketik_pada AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ketik, diterima_pada, waktu_disesuaikan
     FROM baris_hitung WHERE tautan_hitung_id = $1 ORDER BY no_baris`, [tautan])).rows
  .map((x) => ({ ketik: x.ketik, terima: (x.diterima_pada as Date).toISOString(), ragu: x.waktu_disesuaikan }));
const iso = (t: string) => new Date(t).toISOString();
/** The review's lines of the items after closing, the approval, then the stock. */
const selesaikan = async (op: string, b: B[], jamTutup: string, jamSetuju: string, tgl?: string) => {
  expect((await tutup(k, CV, op, pada(jamTutup, tgl))).ok).toBe(true);
  const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
  const s = await setujui(k, CV, op, pada(jamSetuju, tgl));
  expect(s.ok, JSON.stringify(s)).toBe(true);
  const hasil = [];
  for (const x of b) {
    const t = v.find((y) => y.barang_id === x.id)!;
    hasil.push({ waktu: iso(t.waktu_acuan as string), sistem: t.qty_sistem_saat_itu, selisih: t.selisih, disesuaikan: t.waktu_disesuaikan, stok: await stok(k, x.id) });
  }
  return { hasil, peringatan: (s.peringatan as { kode: string; rincian: unknown }[]) };
};

/** A failed test leaves its count open, which would refuse the next test's start: cancel it. */
const bersihkan = async () => {
  const r = await k.query("SELECT o.id FROM stok_opname o WHERE NOT EXISTS (SELECT 1 FROM kejadian_opname e WHERE e.opname_akhir = o.id)");
  for (const x of r.rows) await batalkan(k, CV, x.id, pada("23:00"));
};

describe("a PC count keeps the time each row was counted (h08-2, H24-2)", () => {
  afterEach(bersihkan);

  it("Gudang sent 12:10 with A = 10 and B = 4, 3 of A sold 12:30, only B changed to 5 and sent 13:00: A keeps 12:10, no difference, stock 7", async () => {
    const a = await barang("10"), b = await barang("5");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("12:00"));
    const satu = await pcOk(op, [baris(a, "10", { umur_ms: 0 }), baris(b, "4", { umur_ms: 0 })], "12:10",
      { waktu_kirim_pc: WIB("12:10"), berlaku_sebelum: { R1: null } });
    await jual(a, "3", "12:30");
    const lama = await terima(satu);
    // the untouched row carries the time read from the database, exactly as read
    await pcOk(op, [baris(a, "10", { diketik_pada: lama[0]!.ketik }), baris(b, "5", { umur_ms: 0 })], "13:00",
      { waktu_kirim_pc: WIB("13:00"), berlaku_sebelum: { R1: satu } });
    expect((await selesaikan(op, [a, b], "13:10", "13:20")).hasil).toEqual([
      { waktu: WIB("12:10"), sistem: "10.000", selisih: "0.000", disesuaikan: false, stok: "7.000" },
      { waktu: WIB("13:00"), sistem: "5.000", selisih: "0.000", disesuaikan: false, stok: "5.000" }]);
  });

  it("typed 10 at 12:00, 3 sold at 12:05, sent at 12:10: counted at 12:00, no phantom +3", async () => {
    const a = await barang("10");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("11:50"));
    await jual(a, "3", "12:05");
    const t = await pcOk(op, [baris(a, "10", { umur_ms: 10 * MENIT })], "12:10", { waktu_kirim_pc: WIB("12:10") });
    expect((await terima(t)).map((x) => [iso(x.ketik), x.terima, x.ragu])).toEqual([[WIB("12:00"), WIB("12:10"), false]]);
    expect((await selesaikan(op, [a], "12:20", "12:21")).hasil)
      .toEqual([{ waktu: WIB("12:00"), sistem: "10.000", selisih: "0.000", disesuaikan: false, stok: "7.000" }]);
  });

  it("P = 100 and Q = 5 (for 50) sent 09:00, 10 of P sold 12:00, only Q corrected at 17:00: P ends at 90", async () => {
    const p = await barang("100"), q = await barang("50");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("08:30"));
    const satu = await pcOk(op, [baris(p, "100", { umur_ms: 0 }), baris(q, "5", { umur_ms: 0 })], "09:00", { waktu_kirim_pc: WIB("09:00") });
    await jual(p, "10", "12:00");
    await pcOk(op, [baris(p, "100", { diketik_pada: (await terima(satu))[0]!.ketik }), baris(q, "50", { umur_ms: 2 * MENIT })], "17:00", { waktu_kirim_pc: WIB("17:00") });
    expect((await selesaikan(op, [p, q], "17:10", "17:20")).hasil).toEqual([
      { waktu: WIB("09:00"), sistem: "100.000", selisih: "0.000", disesuaikan: false, stok: "90.000" },
      { waktu: WIB("16:58"), sistem: "50.000", selisih: "0.000", disesuaikan: false, stok: "50.000" }]);
  });

  it("a phone count revised on the PC: the untouched row keeps the phone's time, to the microsecond", async () => {
    const a = await barang("10"), b = await barang("5");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("14:00"));
    const l = await buatTautanOk(k, CV, op, { area: ["R1"] }, pada("14:01"));
    const tepat = WIB("14:05").replace(".000Z", ".123456Z");
    await kirimOk(k, CV, l, [{ barang_id: a.id, satuan_jual_id: a.sj, qty: "10", area: "R1", diketik_pada: tepat },
      { barang_id: b.id, satuan_jual_id: b.sj, qty: "4", area: "R1", diketik_pada: WIB("14:06") }], pada("14:20"));
    await jual(a, "3", "14:10");
    const baru = await pcOk(op, [baris(a, "10", { diketik_pada: (await terima(l))[0]!.ketik }), baris(b, "5", { umur_ms: 0 })], "14:30", { waktu_kirim_pc: WIB("14:30") }, SENIOR);
    expect((await terima(baru)).map((x) => [x.ketik, x.ragu])).toEqual([[tepat, false], [WIB("14:30").replace(".000Z", ".000000Z"), false]]);
    expect((await selesaikan(op, [a], "14:40", "14:41")).hasil[0]).toMatchObject({ sistem: "10.000", selisih: "0.000", stok: "7.000" });
  });
});

describe("what a PC row's time may be", () => {
  let op = "";
  let a: B, b: B;
  beforeAll(async () => {
    a = await barang("10");
    b = await barang("5");
    op = await mulaiOk(k, CV, { area: ["R1"] }, pada("15:00"));
  });
  afterAll(async () => {
    expect((await batalkan(k, CV, op, pada("15:59"))).ok).toBe(true);
  });
  /** [time, marked] per row of a call at 15:30 (or `tiba`) */
  const catat = async (rows: unknown[], m: Record<string, unknown> = {}, tiba = "15:30") =>
    (await terima(await pcOk(op, rows, tiba, m))).map((x) => [iso(x.ketik), x.ragu]);

  it("an older page (neither field): the call's time, not marked, also when waktu_kirim_pc is far off", async () => {
    expect(await catat([baris(a, "1"), baris(b, "1", { diketik_pada: null, umur_ms: null })])).toEqual([[WIB("15:30"), false], [WIB("15:30"), false]]);
    expect(await catat([baris(a, "1")], { waktu_kirim_pc: WIB("14:00") })).toEqual([[WIB("15:30"), false]]);
  });

  it("clamped into [the count's start - 5 minutes, the call] and marked, both fields", async () => {
    expect(await catat([baris(a, "1", { diketik_pada: WIB("14:55") }), baris(b, "1", { diketik_pada: WIB("15:30") })])).toEqual([[WIB("14:55"), false], [WIB("15:30"), false]]);
    expect(await catat([baris(a, "1", { diketik_pada: WIB("14:54:59") }), baris(b, "1", { diketik_pada: WIB("15:30:01") })])).toEqual([[WIB("14:55"), true], [WIB("15:30"), true]]);
    expect(await catat([baris(a, "1", { umur_ms: 35 * MENIT }), baris(b, "1", { umur_ms: 35 * MENIT + 1 })])).toEqual([[WIB("14:55"), false], [WIB("14:55"), true]]);
    expect(await catat([baris(a, "1", { umur_ms: 86_400_000 })])).toEqual([[WIB("14:55"), true]]);
  });

  it("a press more than 2 minutes from the call (a late resend, a wrong PC clock) marks the umur_ms rows only", async () => {
    const rows = [baris(a, "1", { diketik_pada: WIB("15:10") }), baris(b, "1", { umur_ms: MENIT })];
    expect(await catat(rows, { waktu_kirim_pc: WIB("15:28") })).toEqual([[WIB("15:10"), false], [WIB("15:29"), false]]);
    expect(await catat(rows, { waktu_kirim_pc: WIB("15:27:59") })).toEqual([[WIB("15:10"), false], [WIB("15:29"), true]]);
    expect(await catat(rows, { waktu_kirim_pc: WIB("15:32:01") })).toEqual([[WIB("15:10"), false], [WIB("15:29"), true]]);
    expect(await catat(rows)).toEqual([[WIB("15:10"), false], [WIB("15:29"), false]]);
    // the owner's review shows the mark, on that item only
    expect(await catat(rows, { waktu_kirim_pc: WIB("15:20") }, "15:31")).toEqual([[WIB("15:10"), false], [WIB("15:30"), true]]);
    const t = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    expect([a, b].map((y) => t.find((x) => x.barang_id === y.id)!.waktu_disesuaikan)).toEqual([false, true]);
  });

  it("waktu_ragu marks its own row only and leaves the time as it is; false, null and absent mark nothing", async () => {
    const m = { waktu_kirim_pc: WIB("15:30") };
    expect(await catat([baris(a, "1", { umur_ms: MENIT, waktu_ragu: true }), baris(b, "1", { umur_ms: MENIT })], m)).toEqual([[WIB("15:29"), true], [WIB("15:29"), false]]);
    expect(await catat([baris(a, "1", { umur_ms: MENIT, waktu_ragu: false }), baris(b, "1", { umur_ms: MENIT, waktu_ragu: null })], m)).toEqual([[WIB("15:29"), false], [WIB("15:29"), false]]);
    expect(await catat([baris(a, "1", { diketik_pada: WIB("15:10"), waktu_ragu: true }), baris(b, "1", { waktu_ragu: true })], m)).toEqual([[WIB("15:10"), true], [WIB("15:30"), true]]);
    for (const x of [true, false, null]) {
      expect(MUATAN.kirim_hitung_pc!.safeParse({ versi: 1, stok_opname_id: op, baris: [baris(a, "1", { umur_ms: 0, waktu_ragu: x })] }).success).toBe(true);
    }
  });

  it("a wrong field is MUATAN_TIDAK_VALID naming it, both fields on one row too; nothing written; kontrak refuses the same", async () => {
    const sebelum = await jejakOpname(k);
    const salah = async (rows: unknown[], kolom: string, m: Record<string, unknown> = {}) => {
      expect(await pc(op, rows, "15:40", m)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
      expect(MUATAN.kirim_hitung_pc!.safeParse({ versi: 1, stok_opname_id: op, baris: rows, ...m }).success).toBe(false);
    };
    for (const x of [-1, UMUR_HITUNG_PC_MAKS_MS + 1, 1.5, "60000", true]) await salah([baris(a, "1", { umur_ms: x })], "baris[1].umur_ms");
    for (const x of ["kemarin", "2027-01-05", 5, "2027-02-30T01:00:00Z"]) await salah([baris(a, "1"), baris(b, "1", { diketik_pada: x })], "baris[2].diketik_pada");
    await salah([baris(a, "1", { umur_ms: 0, diketik_pada: WIB("15:10") })], "baris[1].umur_ms");
    for (const x of ["15:30", 5]) await salah([baris(a, "1", { umur_ms: 0 })], "waktu_kirim_pc", { waktu_kirim_pc: x });
    for (const x of ["true", 1, {}]) await salah([baris(a, "1"), baris(b, "1", { umur_ms: 0, waktu_ragu: x })], "baris[2].waktu_ragu");
    expect(await jejakOpname(k)).toEqual(sebelum);
  });

  it("the row rule ATURAN:baris_hitung:pc: an earlier count time is accepted, one after the arrival refused", async () => {
    const t = await pcOk(op, [baris(a, "1", { umur_ms: MENIT })], "15:45");
    const salin = async (ketik: string) => {
      await k.query("BEGIN");
      try {
        await k.query("SELECT set_config('pos.rutin', 'uji', true)");
        return await galatDari(k, `INSERT INTO baris_hitung SELECT (jsonb_populate_record(r, jsonb_build_object('id', gen_random_uuid(),
          'no_baris', 2, 'diketik_pada', $2::text))).* FROM baris_hitung r WHERE r.tautan_hitung_id = $1`, [t, ketik]);
      } finally {
        await k.query("ROLLBACK");
      }
    };
    expect(await salin(WIB("15:45:01"))).toBe("PT422:ATURAN:baris_hitung:pc");
    expect(await salin(WIB("15:45"))).toBe("OK");
    expect(await salin(WIB("15:20"))).toBe("OK");
  });
});

describe("a paper nota entered after the count (h08-4)", () => {
  afterEach(bersihkan);

  /** A paper nota of the item, dated `tgl`, approved and saved at `jam`. */
  const kertas = async (b: B, qty: string, nomor: string, tgl: string, jam: string, hari?: string) => {
    const total = Number(qty) * 20000;
    const kunci = kunciBaru();
    const id = await mintaSetuju(k, KASIR, CV, "nota_kertas", { total_tampil: total, nomor_kertas: nomor, tanggal_kertas: tgl, kunci_perangkat: kunci, pelanggan_id: null }, pada(jam, hari));
    const { versi: _v, ...nota } = muatanNota({ baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty }] }, total);
    const j = await aksi(k, KASIR, CV, "simpan_nota_kertas", { versi: 1, nomor_kertas: nomor, tanggal_kertas: tgl, persetujuan_id: id, nota }, { ...pada(jam, hari), kunci });
    expect(j.ok, JSON.stringify(j)).toBe(true);
  };
  const balik = (p: { kode: string; rincian: unknown }[]) =>
    p.filter((x) => x.kode === "PEMBALIKAN_SETELAH_HITUNG").flatMap((x) => (x.rincian as { barang: { barang_id: string }[] }).barang.map((y) => y.barang_id)).sort();

  it("dated on or before the count's day: warned per item; one entered before the count, or an ordinary sale after it, is not", async () => {
    const kemarin = await barang("10"), samaHari = await barang("10"), sudah = await barang("10"), biasa = await barang("10");
    await kertas(sudah, "3", "0457", "2027-01-04", "17:30");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("18:00"));
    await pcOk(op, [baris(kemarin, "7"), baris(samaHari, "7"), baris(sudah, "7"), baris(biasa, "10")], "18:10");
    await kertas(kemarin, "3", "0458", "2027-01-04", "18:20");
    await kertas(samaHari, "3", "0459", "2027-01-05", "18:21");
    await jual(biasa, "3", "18:22");
    const h = await selesaikan(op, [kemarin, samaHari, sudah, biasa], "18:30", "18:40");
    expect(balik(h.peringatan)).toEqual([kemarin.id, samaHari.id].sort());
    // the warning is for the owner to look at: the figures themselves are as before (3 off by the count, 3 by the nota)
    expect(h.hasil.map((x) => [x.selisih, x.stok])).toEqual([["-3.000", "4.000"], ["-3.000", "4.000"], ["0.000", "7.000"], ["0.000", "7.000"]]);
  });

  it("dated a day after the count: an ordinary later sale, not warned", async () => {
    const a = await barang("10");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("19:00"));
    await pcOk(op, [baris(a, "10")], "19:10");
    const sesi = (await k.query("SELECT id FROM sesi_kas WHERE toko_id = $1 AND ditutup_pada IS NULL", [CV])).rows[0].id;
    await aksiOk(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: sesi, uang_dihitung: 500000 }, pada("20:00"));
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, pada("07:00", "2027-01-06"));
    await kertas(a, "3", "0460", "2027-01-06", "08:00", "2027-01-06");
    const h = await selesaikan(op, [a], "09:00", "09:10", "2027-01-06");
    expect(balik(h.peringatan)).toEqual([]);
    expect(h.hasil[0]).toMatchObject({ selisih: "0.000", stok: "7.000" });
  });
});

describe("a draft sent days after it was typed, and a PC clock corrected in between (kO-3, kO-5)", () => {
  afterEach(async () => {
    const r = await k.query("SELECT o.id FROM stok_opname o WHERE NOT EXISTS (SELECT 1 FROM kejadian_opname e WHERE e.opname_akhir = o.id)");
    for (const x of r.rows) await batalkan(k, CV, x.id, pada("23:00", "2027-01-15"));
  });
  const kirimPada = async (op: string, rows: unknown[], jam: string, tgl: string): Promise<string> => {
    const muatan = { versi: 1, stok_opname_id: op, baris: rows, waktu_kirim_pc: WIB(jam, tgl), berlaku_sebelum: { R1: null } };
    expect(MUATAN.kirim_hitung_pc!.safeParse(muatan).success).toBe(true);
    const j = await aksi(k, KASIR, CV, "kirim_hitung_pc", muatan, pada(jam, tgl));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    return j.data.tautan_hitung_id as string;
  };

  it("10 typed at 09:00, 3 sold at 10:00, sent 30 hours after the typing: counted at 09:00, no difference, stock 7, not marked", async () => {
    const a = await barang("10");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("08:00", "2027-01-06"));
    await jual(a, "3", "10:00", "2027-01-06");
    await kirimPada(op, [baris(a, "10", { umur_ms: 30 * 60 * MENIT })], "15:00", "2027-01-07");
    expect((await selesaikan(op, [a], "15:10", "15:20", "2027-01-07")).hasil)
      .toEqual([{ waktu: WIB("09:00", "2027-01-06"), sistem: "10.000", selisih: "0.000", disesuaikan: false, stok: "7.000" }]);
  });

  it("7 days old is the limit: a row at it may be older and is marked, one millisecond less is not", async () => {
    expect(UMUR_HITUNG_PC_MAKS_MS).toBe(7 * 24 * 60 * MENIT);
    const a = await barang("10"), b = await barang("5");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("08:00", "2027-01-06"));
    const t = await kirimPada(op, [baris(a, "10", { umur_ms: UMUR_HITUNG_PC_MAKS_MS }), baris(b, "5", { umur_ms: UMUR_HITUNG_PC_MAKS_MS - 1 })], "09:00", "2027-01-13");
    expect((await terima(t)).map((x) => [iso(x.ketik), x.ragu])).toEqual([[WIB("09:00", "2027-01-06"), true], [WIB("09:00", "2027-01-06").replace(".000Z", ".001Z"), false]]);
  });

  it("7 counted at 13:00 after 3 were sold, the slow PC clock corrected by 3 hours at 13:02: dated 10:00 as the PC says, and marked for the owner", async () => {
    const a = await barang("10"), b = await barang("5");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("09:00", "2027-01-06"));
    await jual(a, "3", "11:00", "2027-01-06");
    await kirimPada(op, [baris(a, "7", { umur_ms: 185 * MENIT, waktu_ragu: true }), baris(b, "5", { umur_ms: 0 })], "13:05", "2027-01-06");
    expect((await tutup(k, CV, op, pada("13:10", "2027-01-06"))).ok).toBe(true);
    const t = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    expect([a, b].map((x) => t.find((y) => y.barang_id === x.id)!).map((x) => [iso(x.waktu_acuan as string), x.selisih, x.waktu_disesuaikan]))
      .toEqual([[WIB("10:00", "2027-01-06"), "-3.000", true], [WIB("13:05", "2027-01-06"), "0.000", false]]);
  });

  it("one unit box of an item corrected later (kO-6): the other box keeps its own time, so the review says 3 were sold in between", async () => {
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("12:00", "2027-01-06"));
    await jual({ id: BRG.trip, sj: SJ.trip_lembar }, "3", "12:30", "2027-01-06");
    // books 20; 5 loose sheets counted at 12:10, 3 sold at 12:30 (books 17), the bundle box (isi 10) corrected to 1 at 13:00: 15 against 17
    await kirimPada(op, [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "5", area: "R1", diketik_pada: WIB("12:10", "2027-01-06") },
      { barang_id: BRG.trip, satuan_jual_id: SJ.trip_ikat, qty: "1", area: "R1", umur_ms: 0 }], "13:00", "2027-01-06");
    const t = (await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op])).find((x) => x.barang_id === BRG.trip)!;
    expect(t).toMatchObject({ qty_hitung: "15.000", qty_sistem_saat_itu: "17.000", selisih: "-2.000", terjual_di_antara: "3.000", waktu_disesuaikan: false });
    expect(iso(t.waktu_acuan as string)).toBe(WIB("13:00", "2027-01-06"));
  });
});

describe("the mark 'time uncertain' outlasts the next sends of the sheet (O6-1)", () => {
  const TGL = "2027-01-06";
  afterEach(bersihkan);
  /** A PC call at `jam`, pressed at that moment (or `tekan`), stating the count it replaces when given. */
  const kirimSaat = async (op: string, rows: unknown[], jam: string, sebelum?: Record<string, string | null>, tekan = jam): Promise<string> => {
    const j = await aksi(k, KASIR, CV, "kirim_hitung_pc", { versi: 1, stok_opname_id: op, baris: rows, waktu_kirim_pc: WIB(tekan, TGL),
      ...(sebelum ? { berlaku_sebelum: sebelum } : {}) }, pada(jam, TGL));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    return j.data.tautan_hitung_id as string;
  };
  /** [time, marked] per row of a call */
  const isi = async (t: string) => (await terima(t)).map((x) => [iso(x.ketik), x.ragu]);
  const jam = (t: string) => WIB(t, TGL);

  it("7 counted at 13:00 but dated 10:00 by a slow PC clock, only the other item corrected at 13:20 and at 13:30: still 10:00 and still marked in the review", async () => {
    const a = await barang("10"), b = await barang("5");
    const op = await mulaiOk(k, CV, { area: ["R1"] }, pada("09:00", TGL));
    await jual(a, "3", "11:00", TGL);
    const satu = await kirimSaat(op, [baris(a, "7", { umur_ms: 185 * MENIT, waktu_ragu: true }), baris(b, "4", { umur_ms: 0 })], "13:05", { R1: null });
    expect(await isi(satu)).toEqual([[jam("10:00"), true], [jam("13:05"), false]]);
    const dua = await kirimSaat(op, [baris(a, "7", { diketik_pada: (await terima(satu))[0]!.ketik }), baris(b, "6", { umur_ms: 0 })], "13:20", { R1: satu });
    expect(await isi(dua)).toEqual([[jam("10:00"), true], [jam("13:20"), false]]);
    // a third send, the note of the marked row written: a note is not a count
    const tiga = await kirimSaat(op, [baris(a, "7", { diketik_pada: (await terima(dua))[0]!.ketik, catatan: "rak bawah" }), baris(b, "5", { umur_ms: 0 })], "13:30", { R1: dua });
    expect(await isi(tiga)).toEqual([[jam("10:00"), true], [jam("13:30"), false]]);
    expect((await tutup(k, CV, op, pada("13:40", TGL))).ok).toBe(true);
    const t = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    expect([a, b].map((x) => t.find((y) => y.barang_id === x.id)!).map((x) => [iso(x.waktu_acuan as string), x.selisih, x.waktu_disesuaikan]))
      .toEqual([[jam("10:00"), "-3.000", true], [jam("13:30"), "0.000", false]]);
  });

  it("whatever marked it (a late resend, a time before the count's start, a phone with a wrong clock), and also when the time comes back in whole milliseconds", async () => {
    const a = await barang("10"), b = await barang("5"), c = await barang("5");
    const op = await mulaiOk(k, CV, { area: ["R1", "R2"] }, { waktu: jam("14:00").replace(".000Z", ".123456Z") });
    const satu = await kirimSaat(op, [baris(a, "10", { umur_ms: MENIT }), baris(b, "5", { diketik_pada: jam("13:00") }), baris(c, "5", { diketik_pada: jam("14:10") })], "14:30", undefined, "14:20");
    const lama = await terima(satu);
    expect(lama.map((x) => [x.ketik, x.ragu])).toEqual([[jam("14:29").replace(".000Z", ".000000Z"), true], [jam("13:55").replace(".000Z", ".123456Z"), true], [jam("14:10").replace(".000Z", ".000000Z"), false]]);
    const lagi = (potong: (t: string) => string) => [a, b, c].map((x, i) => baris(x, i === 0 ? "10" : "5", { diketik_pada: potong(lama[i]!.ketik) }));
    expect((await isi(await kirimSaat(op, lagi((t) => t), "14:40"))).map((x) => x[1])).toEqual([true, true, false]);
    const l = await buatTautanOk(k, CV, op, { area: ["R2"] }, pada("14:41", TGL));
    // the phone's clock is 10 minutes behind: every row is marked; one time has microseconds
    const r = await aksi(k, `tautan:${l}`, CV, "kirim_hitung", { versi: 1, tautan_hitung_id: l, perangkat_hash: "a".repeat(64), waktu_kirim_ponsel: jam("14:50"),
      baris: [{ barang_id: a.id, satuan_jual_id: a.sj, qty: "1", area: "R2", diketik_pada: jam("14:45").replace(".000Z", ".123456Z") }] }, { jalur: "T", ...pada("15:00", TGL) });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const ponsel = (await terima(l))[0]!;
    expect([ponsel.ketik.slice(-7), ponsel.ragu]).toEqual(["123456Z", true]);
    const t = await kirimSaat(op, [{ ...baris(a, "1", { diketik_pada: ponsel.ketik.replace(/456Z$/, "Z") }), area: "R2" }], "15:10", { R2: l });
    expect((await isi(t)).map((x) => x[1])).toEqual([true]);
  });

  it("only that row: a changed quantity (typed now, even when it lands on the same instant), another item, area or time, and a row without a time are not marked; the same item in another unit is", async () => {
    const a = await barang("10"), b = await barang("5");
    const op = await mulaiOk(k, CV, { area: ["R1", "R2"] }, pada("16:00", TGL));
    const trip = (sj: string, w: object) => ({ barang_id: BRG.trip, satuan_jual_id: sj, qty: "1", area: "R1", ...w });
    const w = { diketik_pada: jam("16:10") };
    const awal = [baris(a, "10", { ...w, waktu_ragu: true }), trip(SJ.trip_lembar, { ...w, waktu_ragu: true })];
    const coba = async (rows: unknown[], tiba: string) => {
      const satu = await kirimSaat(op, awal, "16:20");
      expect(await isi(satu)).toEqual([[jam("16:10"), true], [jam("16:10"), true]]);
      return isi(await kirimSaat(op, rows, tiba));
    };
    expect(await coba([baris(a, "9", { umur_ms: 20 * MENIT }), trip(SJ.trip_lembar, w)], "16:30")).toEqual([[jam("16:10"), false], [jam("16:10"), true]]);
    expect(await coba([baris(b, "5", w), trip(SJ.trip_ikat, w), { ...baris(a, "10", w), area: "R2" }, baris(a, "10")], "16:31"))
      .toEqual([[jam("16:10"), false], [jam("16:10"), true], [jam("16:10"), false], [jam("16:31"), false]]);   // the sheet gives a row back in the base unit
    expect(await coba([baris(a, "10", { diketik_pada: jam("16:10").replace(".000Z", ".001Z") })], "16:32")).toEqual([[jam("16:10").replace(".000Z", ".001Z"), false]]);
  });
});
