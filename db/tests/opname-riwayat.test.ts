// [rev 3.13] (decision 280) The stock history in the owner's count review (VRiwayatStokOpname, read by the owner-only
// RiwayatStokOpname of baca.gql); the view's SQL read from schema.gql. The history is split at the item's count time
// (waktu_hitung): base + the movements up to it = stok_saat_dihitung (= the review's qty_sistem_saat_itu), then the
// movements after it = the stock now. A worked example on the CV, all on 5 Jan 2027:
//   item A: opening 50; count 1 counts 48 at 08:00 (a sale of 1 at 08:30, approved 09:00: system 50 at 08:00,
//     movement -2, stock 47); purchase +10 (09:30); purchase +4 (09:45) cancelled (10:15, -4); sale 3 (10:30)
//     corrected to 4 (11:00: +3 back, -4 out); adjustment -1 (11:30). Count 2 counts 50 at 12:00; a sale of 2 at 12:20
//     (after the count, before the review). Count 2 reads: base 48 (count 1 at 08:00); up to 12:00 pembelian +14,
//     pembalikan_pembelian -4, penjualan -8 (1 + 3 + 4), kembali_nota +3, penyesuaian -1, opname 0 (count 1's own -2
//     is inside the base), lain 0; 48 + 14 - 4 - 8 + 3 - 1 = 52 = stok_saat_dihitung = the review's system qty; counted
//     50, difference -2; after 12:00 penjualan -2: 52 - 2 = 50 = the stock now.
//     After count 2 is approved (-2, at 13:00, after the count time): opname_sesudah -2, stock 48. Count 3 then takes
//     count 2 (50 at 12:00) as its base: the sale of 12:20 is after that base, so 50 - 2 = 48.
//   item B: opening 20, never counted before: base the opening load (20), penjualan -2, stock 18.
//   item C: no opening stock: base 'kosong' (0), pembelian +5, stock 5.
// A full count with B counted in two areas (the later row's time is the count time, as the review's) and uncounted
// items (no count time before the approval; the approval's instant after it, their own zeroing movement after it).
// TOKO2: an approved opening count ('awal') is not a base (it writes no movement): the opening load made after it is.
// The two stores never mix, and the read is the owner's only. Every name and figure here is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { barangBaru, beli, muatanBeli, setuju } from "./beli-bantu.ts";
import { mintaSetuju, muatOk, muatanStok } from "./saldo-bantu.ts";
import { WIB, batalkan, buatTautanOk, kirimOk, mulaiOk, pada, setujui, stok, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const D1 = "2027-01-05";
const A: { id: string; sj: string } = { id: "", sj: "" };
const B: { id: string; sj: string } = { id: "", sj: "" };
const C: { id: string; sj: string } = { id: "", sj: "" };
/** F: an item sold in fractions; N: an item sold with no stock (stock below zero at the count) */
const F: { id: string; sj: string } = { id: "", sj: "" };
const N: { id: string; sj: string } = { id: "", sj: "" };
let SUP = "";
const OP: Record<string, string> = {};

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const SQL = new RegExp(`type VRiwayatStokOpname @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
const TINJAU = new RegExp(`type VTinjauOpname @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
const BACA = readFileSync(new URL("../../dataconnect/connector/baca.gql", import.meta.url), "utf8");

/** The view's rows, instants as ISO text (UTC), ascending barang_id as the connector orders them. */
async function riwayat(where: string, args: unknown[]): Promise<J[]> {
  const r = await k.query(`SELECT * FROM (${SQL}) v WHERE ${where} ORDER BY v.barang_id`, args);
  return r.rows.map((x) => ({ ...x, dasar_waktu: x.dasar_waktu == null ? null : new Date(x.dasar_waktu).toISOString(),
    waktu_hitung: x.waktu_hitung == null ? null : new Date(x.waktu_hitung).toISOString() }));
}
/** VTinjauOpname of a count by item: the review the history must agree with. */
async function tinjau(op: string): Promise<Record<string, J>> {
  const r = await k.query(`SELECT * FROM (${TINJAU}) v WHERE v.stok_opname_id = $1`, [op]);
  return Object.fromEntries(r.rows.map((x) => [x.barang_id as string, x]));
}
const perBarang = (r: J[]) => Object.fromEntries(r.map((x) => [x.barang_id as string, x]));
const KELOMPOK = ["pembelian", "pembalikan_pembelian", "penjualan", "kembali_nota", "penyesuaian", "opname", "lain"] as const;
const ribu = (t: string) => BigInt(t.replace(".", ""));
/** base + Σ groups up to the count time, in thousandths, from the view's own text figures. */
const jumlah = (x: J) => [x.dasar_qty, ...KELOMPOK.map((g) => x[g])].reduce((s: bigint, t: string) => s + ribu(t), 0n);
/** stok_saat_dihitung + Σ groups after it. */
const jumlahSesudah = (x: J) => KELOMPOK.map((g) => x[`${g}_sesudah`] as string).reduce((s, t) => s + ribu(t), ribu(x.stok_saat_dihitung));
/** every *_sesudah group at 0 except the ones given */
const sesudah = (lain: Partial<Record<(typeof KELOMPOK)[number], string>> = {}) =>
  Object.fromEntries(KELOMPOK.map((g) => [`${g}_sesudah`, lain[g] ?? "0.000"]));

const jual = async (n: NotaUji, jam: string): Promise<J> => {
  const j = await simpanNota(k, KASIR, CV, n, pada(jam));
  if (!j.ok) throw new Error(`simpan_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.nota;
};
/** A Koreksi as the device does it (koreksi.test.ts): the total from HARGA_BERUBAH, the owner's approval, koreksi_nota. */
async function koreksi(notaId: string, n: NotaUji, jam: string): Promise<J> {
  const { versi: _v, pembayaran: _p, ...satu } = muatanNota(n, 1);
  const t = await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Uji", persetujuan_id: kunciBaru(), pengganti: satu,
    selisih: null }, pada(jam));
  expect(t.kode).toBe("HARGA_BERUBAH");
  const total = t.rincian.total as number;
  const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "koreksi", nota_id: notaId, alasan: "Salah ketik uji",
    rincian: { pengganti: { total_tampil: total } } }, pada(jam));
  const idS = m.data.permintaan_persetujuan.id as string;
  await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: idS, keputusan: "disetujui", cara: "pin_di_kasir" }, pada(jam));
  const { versi: _v2, pembayaran: _p2, ...pengganti } = muatanNota(n, total);
  return aksiOk(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Salah ketik uji", persetujuan_id: idS, pengganti,
    selisih: { metode: "tunai", uang_diterima: 1_000_000 } }, pada(jam));
}
/** One count of one area: started, one link, the rows typed at `ketik` and sent at `kirim`, closed. */
async function hitung(toko: string, judul: string, area: string, baris: { b: { id: string; sj: string }; qty: string }[], jam: {
  mulai: string; ketik: string; kirim: string; tutup: string }): Promise<string> {
  const op = await mulaiOk(k, toko, { area: [area], judul, lengkap: false }, pada(jam.mulai));
  const l = await buatTautanOk(k, toko, op, { area: [area], nama_penghitung: "Penghitung Uji" }, pada(jam.mulai));
  await kirimOk(k, toko, l, baris.map((x) => ({ barang_id: x.b.id, satuan_jual_id: x.b.sj, qty: x.qty, area, diketik_pada: WIB(jam.ketik) })),
    pada(jam.kirim));
  expect((await tutup(k, toko, op, pada(jam.tutup))).ok).toBe(true);
  return op;
}

beforeAll(async () => {
  db = await isiUji("opname_riwayat");
  k = db.klien;
  // the CV's opening load starts the store (trip and kabel); A and B get their opening stock as their own batches
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }, { kode: "UJI-KBL", qty: "50", biaya: 7000 }]));
  Object.assign(A, await barangBaru(k, CV, { harga: 20000 }));
  Object.assign(B, await barangBaru(k, CV, { harga: 15000 }));
  Object.assign(C, await barangBaru(k, CV, { harga: 30000 }));
  Object.assign(F, await barangBaru(k, CV, { harga: 20000, pecahan: true }));
  Object.assign(N, await barangBaru(k, CV, { harga: 20000 }));
  await isiStok(k, CV, A.id, "50", 10000);
  await isiStok(k, CV, B.id, "20", 8000);
  await isiStok(k, CV, F.id, "10.5", 10000);
  SUP = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Toko Bahan Uji", pkp: false,
    harga_termasuk_ppn: false, tempo_hari: 14 } }, { waktu: "2026-11-20T03:00:00.000Z" })).data.supplier.id;
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, pada("07:00"));

  // count 1: A counted 48 at 08:00; a sale of A 1 and B 2 at 08:30, before the approval at 09:00
  OP.satu = await hitung(CV, "Opname satu uji", "Gudang", [{ b: A, qty: "48" }], { mulai: "07:30", ketik: "08:00", kirim: "08:03", tutup: "08:10" });
  await jual({ baris: [{ barang_id: A.id, satuan_jual_id: A.sj, qty: "1" }, { barang_id: B.id, satuan_jual_id: B.sj, qty: "2" }] }, "08:30");
  const s1 = await setujui(k, CV, OP.satu, pada("09:00"));
  expect(s1.ok, JSON.stringify(s1)).toBe(true);
  expect(s1.data.hasil).toEqual([expect.objectContaining({ barang_id: A.id, qty_hitung: "48.000", qty_sistem: "50.000", selisih: "-2.000" })]);

  // purchases: A 10 and C 5 (09:30); A 4 (09:45), cancelled at 10:15
  const p1 = await beli(k, PEMILIK, CV, muatanBeli(SUP, A.id, A.sj, "10", 9000, { tanggal_nota: D1, tanggal_terima: D1,
    baris: [{ barang_id: A.id, satuan_jual_id: A.sj, qty: "10", harga_satuan: 9000 }, { barang_id: C.id, satuan_jual_id: C.sj, qty: "5", harga_satuan: 20000 }] }),
  pada("09:30"));
  expect(p1.ok, JSON.stringify(p1)).toBe(true);
  const p2 = await beli(k, PEMILIK, CV, muatanBeli(SUP, A.id, A.sj, "4", 9000, { tanggal_nota: D1, tanggal_terima: D1 }), pada("09:45"));
  expect(p2.ok, JSON.stringify(p2)).toBe(true);
  const sb = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p2.data.pembelian.id, pada("10:15"));
  await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p2.data.pembelian.id, alasan: "Nota salah", persetujuan_id: sb },
    pada("10:15"));

  // a sale of A 3 (10:30) corrected to 4 (11:00), an adjustment of A -1 (11:30)
  const n2 = await jual({ baris: [{ barang_id: A.id, satuan_jual_id: A.sj, qty: "3" }] }, "10:30");
  await koreksi(n2.id, { baris: [{ barang_id: A.id, satuan_jual_id: A.sj, qty: "4" }] }, "11:00");
  const sp = await mintaSetuju(k, SENIOR, CV, "penyesuaian_stok", { barang_id: A.id, arah: "kurang", qty: "1" }, pada("11:30"));
  await aksiOk(k, SENIOR, CV, "sesuaikan_stok", { versi: 1, barang_id: A.id, arah: "kurang", qty: "1", alasan: "Pecah uji", persetujuan_id: sp },
    pada("11:30"));

  // count 2: A 50, B 18, C 5 at 12:00, closed at 12:10 (approved in a test below)
  OP.dua = await hitung(CV, "Opname dua uji", "Gudang", [{ b: A, qty: "50" }, { b: B, qty: "18" }, { b: C, qty: "5" }],
    { mulai: "11:45", ketik: "12:00", kirim: "12:03", tutup: "12:10" });
  // a sale of A 2 after count 2's time, before the owner reviews it
  await jual({ baris: [{ barang_id: A.id, satuan_jual_id: A.sj, qty: "2" }] }, "12:20");
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("the worked example (count 2 before its approval)", () => {
  let r: Record<string, J> = {};
  beforeAll(async () => {
    r = perBarang(await riwayat("v.stok_opname_id = $1", [OP.dua]));
  });

  it("one row per item of the review, of the count's store only", () => {
    expect(Object.keys(r).sort()).toEqual([A.id, B.id, C.id].sort());
    for (const x of Object.values(r)) expect(x).toMatchObject({ toko_id: CV, stok_opname_id: OP.dua });
  });

  it("item A: base count 1 (48 at 08:00), every group up to the count (12:00) = 52 at the count; the sale after it = 50 now", async () => {
    expect(r[A.id]).toMatchObject({
      kode: expect.stringMatching(/^UJI-B/), satuan_dasar: "lembar",
      dasar_jenis: "opname", dasar_stok_opname_id: OP.satu, dasar_judul: "Opname satu uji", dasar_waktu: WIB("08:00"), dasar_qty: "48.000",
      waktu_hitung: WIB("12:00"),
      pembelian: "14.000", pembalikan_pembelian: "-4.000", penjualan: "-8.000", kembali_nota: "3.000", penyesuaian: "-1.000",
      opname: "0.000", lain: "0.000", stok_saat_dihitung: "52.000", ...sesudah({ penjualan: "-2.000" }), stok_sistem: "50.000", cocok: true,
    });
    expect(await stok(k, A.id)).toBe("50.000");
    expect(jumlah(r[A.id]!)).toBe(ribu("52.000"));
    expect(jumlahSesudah(r[A.id]!)).toBe(ribu("50.000"));
  });

  it("stok_saat_dihitung is the review's qty_sistem_saat_itu and waktu_hitung its waktu_acuan, item by item", async () => {
    const t = await tinjau(OP.dua);
    expect(t[A.id]).toMatchObject({ qty_hitung: "50.000", qty_sistem_saat_itu: "52.000", selisih: "-2.000", stok_sekarang: "50.000" });
    for (const id of [A.id, B.id, C.id]) {
      expect(r[id]!.stok_saat_dihitung, id).toBe(t[id]!.qty_sistem_saat_itu);
      expect(r[id]!.waktu_hitung, id).toBe(new Date(t[id]!.waktu_acuan).toISOString());
      expect(r[id]!.stok_sistem, id).toBe(t[id]!.stok_sekarang);
    }
  });

  it("the base count's own movement (-2, at its approval) is inside the base, never counted again", async () => {
    const m = await k.query(`SELECT m.qty::text, m.waktu FROM mutasi_stok m JOIN hasil_opname h ON h.id = m.hasil_opname_id
      WHERE h.stok_opname_id = $1 AND m.barang_id = $2`, [OP.satu, A.id]);
    expect(m.rows.map((x) => [x.qty, new Date(x.waktu).toISOString()])).toEqual([["-2.000", WIB("09:00")]]);
    // the sale of 08:30 lies between the count (08:00) and its approval (09:00): it is after the base, so it counts
    expect(r[A.id]!.penjualan).toBe("-8.000");
  });

  it("item B: never counted before, so the base is the opening load (20); sale -2; stock 18", () => {
    expect(r[B.id]).toMatchObject({ dasar_jenis: "saldo_awal", dasar_stok_opname_id: null, dasar_judul: null,
      dasar_waktu: "2026-11-25T03:00:00.000Z", dasar_qty: "20.000", penjualan: "-2.000", pembelian: "0.000", opname: "0.000",
      stok_saat_dihitung: "18.000", ...sesudah(), stok_sistem: "18.000", cocok: true });
  });

  it("item C: no count and no opening load: base 'kosong' 0 with no time; purchase +5; stock 5", () => {
    expect(r[C.id]).toMatchObject({ dasar_jenis: "kosong", dasar_waktu: null, dasar_qty: "0.000", pembelian: "5.000",
      stok_saat_dihitung: "5.000", ...sesudah(), stok_sistem: "5.000", cocok: true });
  });
});

describe("after count 2 is approved, and the next count", () => {
  it("count 2's own result (-2, posted at the approval) is after the count time; the parts still add up (52 then 48)", async () => {
    const j = await setujui(k, CV, OP.dua, pada("13:00"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.hasil.find((h: J) => h.barang_id === A.id)).toMatchObject({ qty_hitung: "50.000", qty_sistem: "52.000", selisih: "-2.000" });
    const r = perBarang(await riwayat("v.stok_opname_id = $1", [OP.dua]));
    expect(r[A.id]).toMatchObject({ dasar_stok_opname_id: OP.satu, waktu_hitung: WIB("12:00"), penjualan: "-8.000", opname: "0.000",
      stok_saat_dihitung: "52.000", ...sesudah({ penjualan: "-2.000", opname: "-2.000" }), stok_sistem: "48.000", cocok: true });
    expect(r[B.id]).toMatchObject({ dasar_jenis: "saldo_awal", opname: "0.000", stok_saat_dihitung: "18.000", ...sesudah(), stok_sistem: "18.000",
      cocok: true });
    expect(r[C.id]).toMatchObject({ dasar_jenis: "kosong", opname: "0.000", stok_saat_dihitung: "5.000", ...sesudah(), stok_sistem: "5.000",
      cocok: true });
  });

  it("count 3 takes count 2 as A's base (50 at 12:00), not count 1; a cancelled count is never a base", async () => {
    const batal = await mulaiOk(k, CV, { area: ["Gudang"], judul: "Opname batal uji" }, pada("13:30"));
    expect((await batalkan(k, CV, batal, pada("13:35"))).ok).toBe(true);
    OP.tiga = await hitung(CV, "Opname tiga uji", "Gudang", [{ b: A, qty: "49" }], { mulai: "14:00", ketik: "14:30", kirim: "14:33", tutup: "14:40" });
    const r = await riwayat("v.stok_opname_id = $1", [OP.tiga]);
    // the sale of 12:20 lies between count 2's time and its approval: after the base, so it counts here
    expect(r).toEqual([expect.objectContaining({ barang_id: A.id, dasar_jenis: "opname", dasar_stok_opname_id: OP.dua, dasar_judul: "Opname dua uji",
      dasar_waktu: WIB("12:00"), dasar_qty: "50.000", waktu_hitung: WIB("14:30"), pembelian: "0.000", pembalikan_pembelian: "0.000",
      penjualan: "-2.000", kembali_nota: "0.000", penyesuaian: "0.000", opname: "0.000", lain: "0.000", stok_saat_dihitung: "48.000", ...sesudah(),
      stok_sistem: "48.000", cocok: true })]);
    // count 1, read again, still takes nothing from a later count: its items have no earlier count
    expect(perBarang(await riwayat("v.stok_opname_id = $1", [OP.satu]))[A.id]).toMatchObject({ dasar_jenis: "saldo_awal", dasar_qty: "50.000" });
  });
});

describe("the two stores apart; the opening count of TOKO2", () => {
  it("an approved 'awal' count is not a base: the opening load made from it is", async () => {
    const awal = await mulaiOk(k, TOKO2, { jenis: "awal", area: ["Rak"], judul: "Hitung awal uji" }, pada("15:00"));
    const l = await buatTautanOk(k, TOKO2, awal, { area: ["Rak"], nama_penghitung: "Penghitung Uji" }, pada("15:00"));
    await kirimOk(k, TOKO2, l, [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "7", area: "Rak", diketik_pada: WIB("15:05") }], pada("15:06"));
    expect((await tutup(k, TOKO2, awal, pada("15:10"))).ok).toBe(true);
    expect((await setujui(k, TOKO2, awal, pada("15:20"))).ok).toBe(true);
    await muatOk(k, TOKO2, muatanStok([{ kode: "UJI-CAT", qty: "7", biaya: 200000 }]), pada("15:30"));
    OP.toko2 = await hitung(TOKO2, "Opname toko dua uji", "Rak", [{ b: { id: BRG.cat, sj: SJ.cat_kaleng }, qty: "6" }],
      { mulai: "16:00", ketik: "16:10", kirim: "16:12", tutup: "16:20" });
    expect(await riwayat("v.stok_opname_id = $1", [OP.toko2])).toEqual([expect.objectContaining({ toko_id: TOKO2, barang_id: BRG.cat,
      dasar_jenis: "saldo_awal", dasar_stok_opname_id: null, dasar_waktu: WIB("15:30"), dasar_qty: "7.000", stok_saat_dihitung: "7.000",
      stok_sistem: "7.000", cocok: true })]);
  });

  it("a read of one store never shows the other's count or items (the connector filters on both tokoId and stokOpnameId)", async () => {
    expect(await riwayat("v.toko_id = $1 AND v.stok_opname_id = $2", [CV, OP.toko2])).toEqual([]);
    expect(await riwayat("v.toko_id = $1 AND v.stok_opname_id = $2", [TOKO2, OP.dua])).toEqual([]);
    const semua = await riwayat("true", []);
    for (const x of semua) {
      const b = await k.query("SELECT toko_id FROM barang WHERE id = $1", [x.barang_id]);
      const o = await k.query("SELECT toko_id FROM stok_opname WHERE id = $1", [x.stok_opname_id]);
      expect([b.rows[0].toko_id, o.rows[0].toko_id]).toEqual([x.toko_id, x.toko_id]);
      if (x.dasar_stok_opname_id) {
        expect((await k.query("SELECT toko_id FROM stok_opname WHERE id = $1", [x.dasar_stok_opname_id])).rows[0].toko_id).toBe(x.toko_id);
      }
    }
    expect(semua.filter((x) => x.toko_id === TOKO2).map((x) => x.barang_id)).toEqual(semua.filter((x) => x.toko_id === TOKO2).map(() => BRG.cat));
  });
});

describe("owner only (8.1 class pemilik)", () => {
  const op = /query RiwayatStokOpname\(([^)]*)\)([\s\S]*?)\n}\n/.exec(BACA);
  it("RiwayatStokOpname checks the member, then the owner, word for word, and filters on the store and the count", () => {
    expect(op, "RiwayatStokOpname in baca.gql").not.toBeNull();
    expect(op![1]).toBe("$toko: UUID!, $opname: UUID!");
    const badan = op![2]!;
    expect(badan).toContain('@check(expr: "this != null && this.aktif && this.pengguna.aktif", message: "BUKAN_ANGGOTA")');
    expect(badan).toContain(`wewenang: keanggotaanToko(key: { penggunaUid_expr: "auth.uid", tokoId: $toko })
    @check(expr: "this != null && this.peran == 'pemilik'", message: "PERAN_TIDAK_BOLEH")`);
    expect(badan).toContain("vRiwayatStokOpnames(where: { tokoId: { eq: $toko }, stokOpnameId: { eq: $opname } }, orderBy: [{ barangId: ASC }]");
    // a kasir, a kasir_senior, a konsultan and [rev 3.47] an admin of the CV are members but not the owner: the wewenang check refuses them
    expect(badan.indexOf("wewenang:")).toBeLessThan(badan.indexOf("vRiwayatStokOpnames"));
  });
  it("the members the check refuses exist in the world with their roles (the emulator test reads them refused)", async () => {
    const r = await k.query("SELECT pengguna_uid, peran FROM keanggotaan_toko WHERE toko_id = $1 AND peran <> 'pemilik' ORDER BY pengguna_uid", [CV]);
    expect(r.rows.map((x) => x.peran).sort()).toEqual(["admin", "kasir", "kasir_senior", "konsultan"]);
  });
});

describe("cocok is the sum, never forced", () => {
  it("a movement the groups do not see (dated at the base's waktu_acuan, written after it) shows as false", async () => {
    // an opening-stock row of A dated 12:00, count 2's waktu_acuan, as a request that took the store lock late would
    // write it: it was not in count 2's comparison and is not after it, so the parts no longer add up
    await isiStok(k, CV, A.id, "1", 10000, WIB("12:00"));
    const r = await riwayat("v.stok_opname_id = $1", [OP.tiga]);
    expect(r).toEqual([expect.objectContaining({ barang_id: A.id, dasar_qty: "50.000", penjualan: "-2.000", lain: "0.000",
      stok_saat_dihitung: "49.000", stok_sistem: "49.000", cocok: false })]);
    expect(jumlah(r[0]!)).toBe(ribu("48.000"));
  });
});

describe("a full count: one item in two areas, uncounted items, then the approval", () => {
  // count 3 is closed, never approved: cancelled so the CV can start another. B (18 since count 2) is counted 10 in
  // Gudang at 17:20 and 7 in Toko at 17:40, with a sale of 1 at 17:30 between them and one of 2 at 17:50 after both.
  // F (opening 10.5) sells 0.3 at 17:05 and is counted 10.1 at 17:20, then sells 0.2 at 17:30. N (no stock) sells 3
  // at 17:05 and is counted 2 at 17:20. C (5) and every other item with stock are not counted; C sells 1 at 18:00;
  // the approval at 18:30 zeroes them.
  let op = "";
  beforeAll(async () => {
    expect((await batalkan(k, CV, OP.tiga, pada("17:00"))).ok).toBe(true);
    await jual({ baris: [{ barang_id: F.id, satuan_jual_id: F.sj, qty: "0.3" }, { barang_id: N.id, satuan_jual_id: N.sj, qty: "3" }] }, "17:05");
    op = await mulaiOk(k, CV, { area: ["Gudang", "Toko"], judul: "Opname lengkap uji", lengkap: true }, pada("17:10"));
    const l = await buatTautanOk(k, CV, op, { area: ["Gudang", "Toko"], nama_penghitung: "Penghitung Uji" }, pada("17:10"));
    await jual({ baris: [{ barang_id: B.id, satuan_jual_id: B.sj, qty: "1" }, { barang_id: F.id, satuan_jual_id: F.sj, qty: "0.2" }] }, "17:30");
    await kirimOk(k, CV, l, [{ barang_id: B.id, satuan_jual_id: B.sj, qty: "10", area: "Gudang", diketik_pada: WIB("17:20") },
      { barang_id: F.id, satuan_jual_id: F.sj, qty: "10.1", area: "Gudang", diketik_pada: WIB("17:20") },
      { barang_id: N.id, satuan_jual_id: N.sj, qty: "2", area: "Gudang", diketik_pada: WIB("17:20") },
      { barang_id: B.id, satuan_jual_id: B.sj, qty: "7", area: "Toko", diketik_pada: WIB("17:40") }], pada("17:45"));
    await jual({ baris: [{ barang_id: B.id, satuan_jual_id: B.sj, qty: "2" }] }, "17:50");
    expect((await tutup(k, CV, op, pada("17:55"))).ok).toBe(true);
    await jual({ baris: [{ barang_id: C.id, satuan_jual_id: C.sj, qty: "1" }] }, "18:00");
  });

  it("before the approval: B splits at its later row (17:40, the review's time); C, uncounted, has no count time", async () => {
    const r = perBarang(await riwayat("v.stok_opname_id = $1", [op]));
    const t = await tinjau(op);
    expect(t[B.id]).toMatchObject({ qty_hitung: "17.000", qty_sistem_saat_itu: "17.000", selisih: "0.000", terjual_di_antara: "1.000" });
    expect(r[B.id]).toMatchObject({ dasar_jenis: "opname", dasar_stok_opname_id: OP.dua, dasar_qty: "18.000", waktu_hitung: WIB("17:40"),
      penjualan: "-1.000", stok_saat_dihitung: "17.000", ...sesudah({ penjualan: "-2.000" }), stok_sistem: "15.000", cocok: true });
    expect(r[B.id]!.waktu_hitung).toBe(new Date(t[B.id]!.waktu_acuan).toISOString());
    expect(t[C.id]).toMatchObject({ tidak_dihitung: true, qty_sistem_saat_itu: null, stok_sekarang: "4.000" });
    expect(r[C.id]).toMatchObject({ dasar_jenis: "opname", dasar_qty: "5.000", waktu_hitung: null, penjualan: "-1.000",
      stok_saat_dihitung: "4.000", ...sesudah(), stok_sistem: "4.000", cocok: true });
    expect(r[F.id]).toMatchObject({ dasar_jenis: "saldo_awal", dasar_qty: "10.500", waktu_hitung: WIB("17:20"), penjualan: "-0.300",
      stok_saat_dihitung: "10.200", ...sesudah({ penjualan: "-0.200" }), stok_sistem: "10.000", cocok: true });
    expect(r[N.id]).toMatchObject({ dasar_jenis: "kosong", dasar_qty: "0.000", penjualan: "-3.000", stok_saat_dihitung: "-3.000", ...sesudah(),
      stok_sistem: "-3.000", cocok: true });
    for (const id of [B.id, F.id, N.id]) expect(r[id]!.stok_saat_dihitung, id).toBe(t[id]!.qty_sistem_saat_itu);
  });

  it("after it: C's count time is the approval's instant, its own zeroing movement is after it; both equal the approval's qty_sistem", async () => {
    const nol = (await k.query(`SELECT b.id FROM barang b WHERE b.toko_id = $1 AND b.id <> ALL ($2)
      AND (SELECT coalesce(sum(m.qty), 0) FROM mutasi_stok m WHERE m.barang_id = b.id) <> 0`, [CV, [B.id, F.id, N.id]])).rows.map((x) => x.id as string);
    expect(nol).toContain(C.id);
    const j = await setujui(k, CV, op, pada("18:30"), { tidak_dihitung: nol.map((id) => ({ barang_id: id, pilihan: "nol" })) });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const h = Object.fromEntries((j.data.hasil as J[]).map((x) => [x.barang_id as string, x]));
    expect(h[C.id]).toMatchObject({ sumber: "tidak_dihitung_nol", qty_hitung: "0.000", qty_sistem: "4.000", selisih: "-4.000" });
    const r = perBarang(await riwayat("v.stok_opname_id = $1", [op]));
    expect(r[C.id]).toMatchObject({ waktu_hitung: WIB("18:30"), penjualan: "-1.000", opname: "0.000", stok_saat_dihitung: "4.000",
      ...sesudah({ opname: "-4.000" }), stok_sistem: "0.000", cocok: true });
    expect(r[B.id]).toMatchObject({ waktu_hitung: WIB("17:40"), stok_saat_dihitung: h[B.id]!.qty_sistem, ...sesudah({ penjualan: "-2.000" }),
      stok_sistem: "15.000", cocok: true });
    // F: 10.1 against 10.2 at 17:20 = -0.1, the sale after it stays; N: 2 against -3 = +5
    expect(h[F.id]).toMatchObject({ qty_sistem: "10.200", selisih: "-0.100" });
    expect(r[F.id]).toMatchObject({ stok_saat_dihitung: "10.200", ...sesudah({ penjualan: "-0.200", opname: "-0.100" }), stok_sistem: "9.900", cocok: true });
    expect(h[N.id]).toMatchObject({ qty_sistem: "-3.000", selisih: "5.000" });
    expect(r[N.id]).toMatchObject({ stok_saat_dihitung: "-3.000", ...sesudah({ opname: "5.000" }), stok_sistem: "2.000", cocok: true });
  });
});

describe("the base lookup reads hasil_opname by item (review: performance)", () => {
  it("with statistics, the plan finds the item's earlier results through an index on barang_id, not by the store", async () => {
    await k.query("ANALYZE hasil_opname");
    await k.query("ANALYZE stok_opname");
    await k.query("BEGIN");
    try {
      await k.query("SET LOCAL enable_seqscan = off");
      const ex = await k.query(`EXPLAIN SELECT * FROM (${SQL}) v WHERE v.toko_id = $1 AND v.stok_opname_id = $2`, [CV, OP.dua]);
      const plan = ex.rows.map((x) => x["QUERY PLAN"] as string).join("\n");
      // the base LATERAL (hasil_opname x of an earlier count): the automatic FK index of schema.gql's HasilOpname.barang
      expect(plan).toMatch(/Index Scan using "hasil_opname_barangId_idx" on hasil_opname \w+\s+\(.*\)\s+Index Cond: \(barang_id = b\.id\)/);
    } finally {
      await k.query("ROLLBACK");
    }
  });
});
