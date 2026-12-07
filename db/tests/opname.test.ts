// The stock count (spec 4.9; 10.2 opname.test.ts): the 3.7 example, areas added up and compared at the later
// time, sales between the area times (review R-E20), recount links and withdrawn links (review R-E9), links made
// before a close (review R-F7), the value of a difference fixed before its movements (review R-E10: minus at FIFO
// cost with partial layers and an open part, plus at the latest cost settling an open sale), unknown cost, a
// fractional meter item, full and partial counts, the opening count ('awal'), cancelling, every refusal code of
// the count actions with nothing written, replay, the two stores apart, and zod accepting every payload the
// database accepted. Every name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { isiStok, simpanNota } from "./jual-bantu.ts";
import { barangBaru, beli, muatanBeli } from "./beli-bantu.ts";
import { bacaView, identitas, muatOk, muatanStok, zodTerima } from "./saldo-bantu.ts";
import {
  type BarisKirim, WIB, batalkan, buatTautan, buatTautanOk, buka, jejakOpname, kirim, kirimOk, mulai, mulaiOk, pada, setujui,
  stok, tarik, tutup,
} from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
/** Items of the CV made for this file: A..G (see beforeAll). */
const B: Record<string, { id: string; sj: string }> = {};
const D1 = "2027-01-05", D2 = "2027-01-06", D3 = "2027-01-07";

const baris = (b: { id: string; sj: string }, qty: string, area: string, jam: string, tgl = D1): BarisKirim =>
  ({ barang_id: b.id, satuan_jual_id: b.sj, qty, area, diketik_pada: WIB(jam, tgl) });
const jual = async (b: { id: string; sj: string }, qty: string, jam: string) => {
  const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty }] }, pada(jam));
  expect(j.ok, JSON.stringify(j)).toBe(true);
};
const hasil = async (opname: string, barang: string) => (await k.query(
  `SELECT qty_hitung::text, qty_sistem::text, selisih::text, nilai_selisih::int AS nilai, sumber, penghitung, waktu_acuan
     FROM hasil_opname WHERE stok_opname_id = $1 AND barang_id = $2`, [opname, barang])).rows[0];

beforeAll(async () => {
  db = await isiUji("opname");
  k = db.klien;
  // the CV's opening load (trip 20 @150,000, kabel 50 m @7,000) starts the store
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }, { kode: "UJI-KBL", qty: "50", biaya: 7000 }]));
  for (const n of ["A", "C", "D", "E", "F"]) B[n] = await barangBaru(k, CV, { harga: 20000 });
  B.G = await barangBaru(k, CV, { satuan: "meter", pecahan: true, harga: 9000 });
  await isiStok(k, CV, B.A.id, "50", 10000);
  await isiStok(k, CV, B.C.id, "17", 4000);
  await isiStok(k, CV, B.D.id, "3", 10000, "2026-11-25T03:00:00.000Z");
  await isiStok(k, CV, B.D.id, "4", 12000, "2026-11-26T03:00:00.000Z");
  await isiStok(k, CV, B.E.id, "1", 8000);
  await isiStok(k, CV, B.G.id, "10", 3000);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, pada("07:00"));
  // E sold below zero before the count: 1 from its layer, 2 open at 8,000
  await jual(B.E, "3", "09:00");
});
afterAll(async () => {
  await db?.tutup();
});

describe("mulai_opname", () => {
  it.each([
    ["an empty list", [], 0],
    ["an empty area", ["Gudang", "  "], 2],
    ["a repeated area after trimming", ["Gudang", " Gudang "], 2],
    ["an area of 41 characters", ["x".repeat(41)], 1],
    ["51 areas", Array.from({ length: 51 }, (_, i) => `Rak ${i + 1}`), 51],
  ])("%s is AREA_TIDAK_VALID {indeks}; nothing written", async (_n, area, indeks) => {
    const a = await jejakOpname(k);
    const j = await mulai(k, CV, { area }, pada("07:10"));
    expect(j).toMatchObject({ ok: false, kode: "AREA_TIDAK_VALID", rincian: { indeks } });
    expect(await jejakOpname(k)).toEqual(a);
  });
  it.each([
    ["a jenis outside the list", { jenis: "harian" }, "jenis"],
    ["area that is not a list", { area: "Gudang" }, "area"],
    ["an area that is not text", { area: ["Gudang", 3] }, "area[2]"],
    ["a blank judul", { judul: "  " }, "judul"],
    ["a judul of 61 characters", { judul: "j".repeat(61) }, "judul"],
  ])("%s is MUATAN_TIDAK_VALID {kolom}", async (_n, m, kolom) => {
    expect(await mulai(k, CV, m, pada("07:10"))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
  });
  it("a kasir_senior or kasir is PERAN_TIDAK_BOLEH", async () => {
    for (const uid of [SENIOR, KASIR]) {
      const j = await aksi(k, uid, CV, "mulai_opname", { versi: 1, jenis: "stok", area: ["Gudang"], judul: "X" }, pada("07:10"));
      expect(j.kode).toBe("PERAN_TIDAK_BOLEH");
    }
  });
});

describe("count 1 (partial): the 3.7 example and the review cases (D1)", () => {
  let op = "", l1 = "", l2 = "";
  it("starts, answers its fields, and one open count per store: OPNAME_MASIH_TERBUKA {stok_opname_id, judul}", async () => {
    const j = await mulai(k, CV, { area: [" Gudang ", "Toko"], judul: " Opname Januari Uji ", lengkap: false }, pada("07:30"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    op = j.data.stok_opname.id;
    expect(j.data.stok_opname).toEqual({ id: op, jenis: "stok", lengkap: false, area: ["Gudang", "Toko"], judul: "Opname Januari Uji",
      tanggal: D1 });
    const r = await k.query("SELECT dimulai_oleh, dimulai_pada, tanggal::text FROM stok_opname WHERE id = $1", [op]);
    expect(r.rows[0]).toEqual({ dimulai_oleh: PEMILIK, dimulai_pada: new Date(WIB("07:30")), tanggal: D1 });
    const a = await jejakOpname(k);
    expect(await mulai(k, CV, { judul: "Kedua" }, pada("07:31")))
      .toMatchObject({ ok: false, kode: "OPNAME_MASIH_TERBUKA", rincian: { stok_opname_id: op, judul: "Opname Januari Uji" } });
    // the other store may start its own
    expect(await jejakOpname(k)).toEqual(a);
    l1 = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Andi Uji" }, pada("07:40"));
    l2 = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Budi Uji" }, pada("07:41"));
  });

  it("count rows under the quantity rule: 0.5 of a whole-unit item QTY_HARUS_BULAT, 12.25 m QTY_PECAHAN_TIDAK_VALID; nothing saved", async () => {
    const a = await jejakOpname(k);
    const j1 = await kirim(k, CV, l1, [baris(B.G, "12.5", "Gudang", "09:58"), baris(B.A, "0.5", "Gudang", "09:59")], pada("10:00"));
    expect(j1).toMatchObject({ ok: false, kode: "QTY_HARUS_BULAT", rincian: { indeks: 2,
      baris: [{ indeks: 2, kode: "QTY_HARUS_BULAT", barang_id: B.A.id }] } });
    const j2 = await kirim(k, CV, l1, [baris(B.G, "12.25", "Gudang", "09:59")], pada("10:00"));
    expect(j2).toMatchObject({ ok: false, kode: "QTY_PECAHAN_TIDAK_VALID", rincian: { indeks: 1 } });
    expect(await jejakOpname(k)).toEqual(a);
  });

  it("rows are drafts: sending and the sales after it change no stock but the sales' own", async () => {
    const j = await kirimOk(k, CV, l1, [baris(B.A, "47", "Gudang", "10:00"), baris(B.C, "10", "Gudang", "10:00"),
      baris(B.D, "2", "Gudang", "10:00"), baris(B.E, "5", "Gudang", "10:00"), baris(B.F, "4", "Gudang", "10:00"),
      baris(B.G, "12.5", "Gudang", "10:00")], pada("10:05"));
    expect(j.data).toEqual({ tautan_hitung_id: l1, jumlah_baris: 6, diterima_pada: WIB("10:05") });
    expect(j.peringatan).toEqual([]);
    await jual(B.C, "2", "10:30");                 // between C's two area times (review R-E20)
    await jual(B.A, "3", "11:00");                 // the 3.7 example: sold after the count, before the approval
    await kirimOk(k, CV, l2, [baris(B.C, "5", "Toko", "11:00")], pada("11:05"));
    await jual(B.D, "4", "12:00");                 // D's layers run short before the approval (review R-E10)
    expect(await stok(k, B.A.id)).toBe("47.000");
    expect(await stok(k, B.C.id)).toBe("15.000");
    expect(await stok(k, B.D.id)).toBe("3.000");
    expect((await k.query("SELECT count(*)::int AS n FROM mutasi_stok WHERE jenis = 'opname'")).rows[0].n).toBe(0);
  });

  it("the review (VTinjauOpname) shows the figures the approval will post", async () => {
    const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    const per = Object.fromEntries(v.map((x) => [x.barang_id as string, x]));
    expect(per[B.A.id]).toMatchObject({ qty_hitung: "47.000", qty_sistem_saat_itu: "50.000", selisih: "-3.000", stok_sekarang: "47.000",
      nilai_perkiraan: "-30000", area: "Gudang", penghitung: "Andi Uji", tidak_dihitung: false, terjual_di_antara: null });
    expect(per[B.C.id]).toMatchObject({ qty_hitung: "15.000", qty_sistem_saat_itu: "15.000", selisih: "0.000", area: "Gudang, Toko",
      penghitung: "Andi Uji, Budi Uji", terjual_di_antara: "2.000", nilai_perkiraan: "0" });
    expect(per[B.D.id]).toMatchObject({ selisih: "-5.000", nilai_perkiraan: "-60000" });
    expect(per[B.E.id]).toMatchObject({ qty_sistem_saat_itu: "-2.000", selisih: "7.000", nilai_perkiraan: "56000" });
    expect(Object.keys(per).sort()).toEqual([B.A.id, B.C.id, B.D.id, B.E.id, B.F.id, B.G.id].sort());   // partial: no other item
  });

  it("approval before closing is OPNAME_BELUM_DITUTUP; closing kills the links' further use", async () => {
    expect(await setujui(k, CV, op, pada("14:00"))).toMatchObject({ ok: false, kode: "OPNAME_BELUM_DITUTUP", rincian: { status: "dibuka" } });
    const t = await tutup(k, CV, op, pada("15:00"));
    expect(t).toMatchObject({ ok: true, data: { stok_opname: { id: op, status: "ditutup" } } });
    expect(await tutup(k, CV, op, pada("15:01"))).toMatchObject({ ok: false, kode: "OPNAME_TIDAK_TERBUKA", rincian: { status: "ditutup" } });
    // a non-empty tidak_dihitung on a partial count
    expect(await setujui(k, CV, op, pada("15:30"), { tidak_dihitung: [{ barang_id: BRG.trip, pilihan: "nol" }] }))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tidak_dihitung" } });
  });

  it("approval at 16:00: −3 for the 3.7 example (stock 44), each value fixed before its movements and equal to them", async () => {
    const kunci = kunciBaru();
    const j = await setujui(k, CV, op, { ...pada("16:00"), kunci }, { catatan: "Disetujui uji" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    // 3.7: counted 47 at 10:00 with system 50, 3 sold at 11:00 -> movement -3 -> stock 44 = 47 - 3
    expect(await hasil(op, B.A.id)).toMatchObject({ qty_hitung: "47.000", qty_sistem: "50.000", selisih: "-3.000", nilai: -30000,
      sumber: "dihitung", penghitung: "Andi Uji", waktu_acuan: new Date(WIB("10:00")) });
    expect(await stok(k, B.A.id)).toBe("44.000");
    // two areas added up and compared at the later time; 2 sold between the area times
    expect(await hasil(op, B.C.id)).toMatchObject({ qty_hitung: "15.000", qty_sistem: "15.000", selisih: "0.000", nilai: 0,
      penghitung: "Andi Uji, Budi Uji", waktu_acuan: new Date(WIB("11:00")) });
    expect(j.data.terjual_di_antara).toEqual([{ barang_id: B.C.id, kode: expect.any(String), qty: "2.000" }]);
    // review R-E10, minus: 5 out of 3 left @12,000 and an open 2 at the latest cost 12,000 -> -60,000
    expect(await hasil(op, B.D.id)).toMatchObject({ qty_sistem: "7.000", selisih: "-5.000", nilai: -60000 });
    expect(await stok(k, B.D.id)).toBe("-2.000");
    expect(await identitas(k, B.D.id)).toMatchObject({ lapis: "0.000", buku_qty: "-2.000", terbuka: "2.000", nilai_lapis: 0,
      nilai_terbuka: 24000, buku: -24000 });
    // review R-E10, plus: 7 at the latest cost 8,000 = 56,000, settling E's open 2
    expect(await hasil(op, B.E.id)).toMatchObject({ qty_sistem: "-2.000", selisih: "7.000", nilai: 56000 });
    expect(await identitas(k, B.E.id)).toMatchObject({ lapis: "5.000", buku_qty: "5.000", terbuka: "0.000", nilai_lapis: 40000, buku: 40000 });
    // no cost known: 4 at 0 and BIAYA_TIDAK_DIKETAHUI
    expect(await hasil(op, B.F.id)).toMatchObject({ selisih: "4.000", nilai: 0 });
    // a fractional meter item: 12.5 m counted, +2.5 m at 3,000 = 7,500
    expect(await hasil(op, B.G.id)).toMatchObject({ qty_hitung: "12.500", selisih: "2.500", nilai: 7500 });
    expect(await stok(k, B.G.id)).toBe("12.500");
    // every movement points to its hasil row and Σ nilai = nilai_selisih
    const r = await k.query(`SELECT h.barang_id, h.nilai_selisih::int AS h, coalesce(sum(m.nilai), 0)::int AS m
      FROM hasil_opname h LEFT JOIN mutasi_stok m ON m.hasil_opname_id = h.id WHERE h.stok_opname_id = $1 GROUP BY h.id`, [op]);
    for (const x of r.rows) expect([x.barang_id, x.m]).toEqual([x.barang_id, x.h]);
    const g = await k.query("SELECT DISTINCT jenis, tanggal::text, waktu FROM mutasi_stok WHERE hasil_opname_id IS NOT NULL");
    expect(g.rows).toEqual([{ jenis: "opname", tanggal: D1, waktu: new Date(WIB("16:00")) }]);
    // a partial count leaves uncounted items as they were
    expect(await stok(k, BRG.trip)).toBe("20.000");
    expect(j.data.ringkasan).toEqual({ barang_dihitung: 6, barang_selisih: 5, qty_plus: "13.500", qty_minus: "8.000",
      nilai_plus: 63500, nilai_minus: 90000, nilai_selisih: -26500 });
    expect(j.data.stok_opname).toEqual({ id: op, status: "disetujui" });
    expect(j.data.hasil).toHaveLength(6);
    expect(j.data.belum_dihitung).toEqual([]);
    expect(j.peringatan.map((p) => p.kode).sort()).toEqual(["BIAYA_TIDAK_DIKETAHUI", "STOK_MINUS", "STOK_MINUS_DISELESAIKAN"]);
    const e = await k.query("SELECT jenis, opname_akhir, catatan FROM kejadian_opname WHERE stok_opname_id = $1 ORDER BY waktu", [op]);
    expect(e.rows).toEqual([{ jenis: "ditutup", opname_akhir: null, catatan: null }, { jenis: "disetujui", opname_akhir: op, catatan: "Disetujui uji" }]);
    const au = await k.query("SELECT sesudah FROM log_audit WHERE aksi = 'setujui_opname' AND rekaman_id = $1", [op]);
    expect(au.rows[0].sesudah).toMatchObject({ jumlah_barang: 6, jumlah_selisih: 5, nilai_selisih: -26500 });
    // replay with the same key: the stored answer, nothing posted twice
    const n = (await jejakOpname(k)).mutasi_stok;
    const u = await setujui(k, CV, op, { ...pada("16:00"), kunci }, { catatan: "Disetujui uji" });
    expect(u).toMatchObject({ ok: true, ulangan: true, data: j.data });
    expect((await jejakOpname(k)).mutasi_stok).toBe(n);
  });

  it("an ended count: OPNAME_SUDAH_SELESAI for approve, close, reopen and cancel; hasil_opname keeps the approved figures", async () => {
    for (const j of [await setujui(k, CV, op, pada("16:10")), await tutup(k, CV, op, pada("16:10")),
      await tutup(k, CV, op, pada("16:10"), true), await batalkan(k, CV, op, pada("16:10"))]) {
      expect(j).toMatchObject({ ok: false, kode: "OPNAME_SUDAH_SELESAI", rincian: { status: "disetujui" } });
    }
    await jual(B.A, "1", "16:30");
    expect(await hasil(op, B.A.id)).toMatchObject({ qty_hitung: "47.000", qty_sistem: "50.000", selisih: "-3.000" });
    expect(await stok(k, B.A.id)).toBe("43.000");
    expect(await buka(k, CV, l2, pada("16:40"))).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU", rincian: null });
  });
});

describe("count 2: recount links, withdrawn links, links made before a close (D2)", () => {
  let op = "", l3 = "", l4 = "", r1 = "", l5 = "", l6 = "", l7 = "";
  const o = (jam: string) => pada(jam, D2);
  it("a regular link's areas are its own: TAUTAN_AREA_BENTROK {area, nama_penghitung}; a recount link may cover any area", async () => {
    op = await mulaiOk(k, CV, { judul: "Opname ulang uji" }, o("08:00"));
    l3 = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Andi Uji" }, o("08:05"));
    l4 = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Budi Uji" }, o("08:06"));
    const a = await jejakOpname(k);
    expect(await buatTautan(k, CV, op, { area: ["Gudang", "Toko"], nama_penghitung: "Cici Uji" }, o("08:07")))
      .toMatchObject({ ok: false, kode: "TAUTAN_AREA_BENTROK", rincian: { area: "Gudang", nama_penghitung: "Andi Uji" } });
    expect(await jejakOpname(k)).toEqual(a);
    await kirimOk(k, CV, l3, [baris(B.A, "44", "Gudang", "09:00", D2)], o("09:00"));
    await kirimOk(k, CV, l4, [baris(B.C, "15", "Toko", "09:10", D2)], o("09:10"));
    r1 = await buatTautanOk(k, CV, op, { area: ["Gudang", "Toko"], nama_penghitung: "Dedi Uji", hitung_ulang: true }, o("09:20"));
  });

  it("review R-E9: a recount for Gudang and Toko that sends Gudang only replaces Gudang and leaves Toko (tidak_dihitung_ulang)", async () => {
    await kirimOk(k, CV, r1, [baris(B.A, "40", "Gudang", "09:30", D2)], o("09:30"));
    const e = await k.query("SELECT tautan_hitung_id, area, barang_id, qty_dasar::text FROM _baris_hitung_berlaku($1) ORDER BY area", [op]);
    expect(e.rows).toEqual([{ tautan_hitung_id: r1, area: "Gudang", barang_id: B.A.id, qty_dasar: "40.000" },
      { tautan_hitung_id: l4, area: "Toko", barang_id: B.C.id, qty_dasar: "15.000" }]);
    const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    expect(v.every((x) => x.tidak_dihitung_ulang === "Toko")).toBe(true);
  });

  it("review R-E9: a used regular link blocks its areas until withdrawn; then only the new link's rows count, the old ones shown ditarik", async () => {
    expect(await buatTautan(k, CV, op, { area: ["Toko"], nama_penghitung: "Eko Uji" }, o("09:35")))
      .toMatchObject({ ok: false, kode: "TAUTAN_AREA_BENTROK", rincian: { area: "Toko", nama_penghitung: "Budi Uji" } });
    const t = await tarik(k, CV, l4, o("09:40"));
    expect(t).toMatchObject({ ok: true, data: { tautan_hitung: { id: l4, ditarik_pada: WIB("09:40", D2) } } });
    expect(await tarik(k, CV, l4, o("09:41"))).toMatchObject({ ok: false, kode: "TAUTAN_SUDAH_DITARIK" });
    expect(await tarik(k, CV, kunciBaru(), o("09:41"))).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_DITEMUKAN" });
    l5 = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Eko Uji" }, o("09:42"));
    await kirimOk(k, CV, l5, [baris(B.C, "14", "Toko", "09:50", D2)], o("09:50"));
    const e = await k.query("SELECT tautan_hitung_id, area FROM _baris_hitung_berlaku($1) ORDER BY area", [op]);
    expect(e.rows).toEqual([{ tautan_hitung_id: r1, area: "Gudang" }, { tautan_hitung_id: l5, area: "Toko" }]);
    const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1 AND barang_id = $2", [op, B.C.id]);
    expect(v[0]).toMatchObject({ qty_hitung: "14.000", dari_tautan_ditarik: "15.000", penghitung: "Eko Uji" });
  });

  it("review R-F7: a link made before the close and unused is dead after dibuka_lagi; one made afterwards works", async () => {
    l6 = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Fani Uji", hitung_ulang: true }, o("10:00"));
    expect(await tutup(k, CV, op, o("10:30"))).toMatchObject({ ok: true });
    expect(await buka(k, CV, l6, o("10:40"))).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU", rincian: null });
    expect(await tutup(k, CV, op, o("10:44"), true)).toMatchObject({ ok: true, data: { stok_opname: { status: "dibuka" } } });
    // [rev 3.10] (decision 238) reopening a count that is open: OPNAME_MASIH_TERBUKA ("Masih ada stok opname yang terbuka")
    expect(await tutup(k, CV, op, o("10:44"), true)).toMatchObject({ ok: false, kode: "OPNAME_MASIH_TERBUKA",
      rincian: { stok_opname_id: op, judul: expect.any(String), status: "dibuka" } });
    expect(await buka(k, CV, l6, o("10:50"))).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU" });
    l7 = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Gita Uji", hitung_ulang: true }, o("10:55"));
    expect(await buka(k, CV, l7, o("11:00"))).toMatchObject({ ok: true });
    await kirimOk(k, CV, l7, [baris(B.C, "13", "Toko", "11:05", D2)], o("11:05"));
  });

  it("approval: Gudang from the recount, Toko from the newest recount; the count's figures", async () => {
    expect(await tutup(k, CV, op, o("11:30"))).toMatchObject({ ok: true });
    const j = await setujui(k, CV, op, o("12:00"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(await hasil(op, B.A.id)).toMatchObject({ qty_hitung: "40.000", qty_sistem: "43.000", selisih: "-3.000", penghitung: "Dedi Uji" });
    expect(await hasil(op, B.C.id)).toMatchObject({ qty_hitung: "13.000", qty_sistem: "15.000", selisih: "-2.000", penghitung: "Gita Uji" });
    expect([await stok(k, B.A.id), await stok(k, B.C.id)]).toEqual(["40.000", "13.000"]);
    expect(j.data.ringkasan).toMatchObject({ barang_dihitung: 2, barang_selisih: 2, qty_minus: "5.000" });
  });
});

describe("count 3: nothing sent, then cancelled (D3)", () => {
  it("OPNAME_KOSONG; cancelling needs a reason; the rows stay, stock is unchanged, its links are dead, a new count may start", async () => {
    const o = (jam: string) => pada(jam, D3);
    const op = await mulaiOk(k, CV, { judul: "Opname batal uji" }, o("08:00"));
    const l8 = await buatTautanOk(k, CV, op, { area: ["Gudang"] }, o("08:05"));
    expect(await tutup(k, CV, op, o("08:10"))).toMatchObject({ ok: true });
    expect(await setujui(k, CV, op, o("08:11"))).toMatchObject({ ok: false, kode: "OPNAME_KOSONG", rincian: { stok_opname_id: op } });
    expect(await tutup(k, CV, op, o("08:15"), true)).toMatchObject({ ok: true });
    const l9 = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Hadi Uji" }, o("08:20"));
    const l10 = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Indah Uji" }, o("08:21"));
    await kirimOk(k, CV, l9, [baris(B.A, "39", "Gudang", "08:25", D3)], o("08:25"));
    for (const alasan of [null, "   "]) {
      expect(await batalkan(k, CV, op, o("08:29"), alasan)).toMatchObject({ ok: false, kode: "ALASAN_WAJIB" });
    }
    const j = await batalkan(k, CV, op, o("08:30"), "Hitungan diulang besok");
    expect(j).toMatchObject({ ok: true, data: { stok_opname: { id: op, status: "dibatalkan" } } });
    expect((await k.query("SELECT count(*)::int AS n FROM baris_hitung WHERE stok_opname_id = $1", [op])).rows[0].n).toBe(1);
    expect(await stok(k, B.A.id)).toBe("40.000");
    expect((await k.query("SELECT count(*)::int AS n FROM hasil_opname WHERE stok_opname_id = $1", [op])).rows[0].n).toBe(0);
    for (const l of [l8, l10]) expect(await buka(k, CV, l, o("08:35"))).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU" });
    expect(await batalkan(k, CV, op, o("08:36"), "Lagi")).toMatchObject({ ok: false, kode: "OPNAME_SUDAH_SELESAI", rincian: { status: "dibatalkan" } });
    const v = await bacaView(k, "VStokOpname", "stok_opname_id = $1", [op]);
    expect(v[0]).toMatchObject({ status: "dibatalkan", jumlah_tautan: 3, jumlah_baris: 1 });
  });
});

describe("count 4 (full, D3): every uncounted item with stock is decided", () => {
  it("OPNAME_BELUM_LENGKAP lists the uncounted items with stock; 'nol' zeroes them; tidak_dihitung rules", async () => {
    const o = (jam: string) => pada(jam, D3);
    const op = await mulaiOk(k, CV, { judul: "Opname lengkap uji", lengkap: true, area: ["Gudang"] }, o("08:40"));
    const l = await buatTautanOk(k, CV, op, { area: ["Gudang"] }, o("08:45"));
    await kirimOk(k, CV, l, [baris(B.A, "40", "Gudang", "08:50", D3)], o("08:50"));
    expect(await tutup(k, CV, op, o("09:00"))).toMatchObject({ ok: true });
    const a = await jejakOpname(k);
    const j = await setujui(k, CV, op, o("09:10"));
    expect(j).toMatchObject({ ok: false, kode: "OPNAME_BELUM_LENGKAP" });
    const daftar = j.rincian.barang as { barang_id: string; kode: string; nama: string; stok: string }[];
    const per = Object.fromEntries(daftar.map((x) => [x.barang_id, x.stok]));
    expect(per).toEqual({ [BRG.trip]: "20.000", [BRG.kabel]: "50.000", [B.C.id]: "13.000", [B.D.id]: "-2.000", [B.E.id]: "5.000",
      [B.F.id]: "4.000", [B.G.id]: "12.500" });
    expect(await jejakOpname(k)).toEqual(a);
    // the review shows them as tidak_dihitung
    const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1 AND tidak_dihitung", [op]);
    expect(v.map((x) => x.barang_id).sort()).toEqual(Object.keys(per).sort());
    const semua = daftar.map((x) => ({ barang_id: x.barang_id, pilihan: "nol" }));
    for (const [salah, kolom] of [[[...semua, { barang_id: BRG.cat, pilihan: "nol" }], `tidak_dihitung[${semua.length + 1}].barang_id`],
      [[...semua, { barang_id: B.A.id, pilihan: "nol" }], `tidak_dihitung[${semua.length + 1}].barang_id`],
      [[semua[0], semua[0]], "tidak_dihitung[2].barang_id"], [[{ barang_id: B.C.id, pilihan: "hapus" }], "tidak_dihitung[1].pilihan"]] as const) {
      expect(await setujui(k, CV, op, o("09:11"), { tidak_dihitung: salah })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
    }
    // all but one: still not complete, naming that one
    expect(await setujui(k, CV, op, o("09:12"), { tidak_dihitung: semua.filter((x) => x.barang_id !== B.F.id) }))
      .toMatchObject({ ok: false, kode: "OPNAME_BELUM_LENGKAP", rincian: { barang: [{ barang_id: B.F.id, stok: "4.000" }] } });
    const s = await setujui(k, CV, op, o("09:20"), { tidak_dihitung: semua });
    expect(s.ok, JSON.stringify(s)).toBe(true);
    for (const id of Object.keys(per)) expect([id, await stok(k, id)]).toEqual([id, "0.000"]);
    expect(await hasil(op, BRG.trip)).toMatchObject({ qty_hitung: "0.000", qty_sistem: "20.000", selisih: "-20.000", nilai: -3000000,
      sumber: "tidak_dihitung_nol", penghitung: "", waktu_acuan: new Date(WIB("09:20", D3)) });
    // D was -2 (open 2 @12,000): nol is +2 at 12,000, which settles the open part
    expect(await hasil(op, B.D.id)).toMatchObject({ selisih: "2.000", nilai: 24000 });
    expect(await identitas(k, B.D.id)).toMatchObject({ lapis: "0.000", buku_qty: "0.000", terbuka: "0.000", nilai_lapis: 0, buku: 0 });
    expect(s.data.ringkasan).toMatchObject({ barang_dihitung: 1, barang_selisih: 7 });
  });
});

describe("the opening count ('awal', TOKO2)", () => {
  it("approval writes no movement and lists the uncounted items; HasilHitungAwal reads the quantities; then OPNAME_AWAL_ADA_STOK", async () => {
    const o = (jam: string) => pada(jam, D3);
    const x2 = await barangBaru(k, TOKO2);
    const op = await mulaiOk(k, TOKO2, { jenis: "awal", lengkap: true, area: ["Rak"], judul: "Hitung awal uji" }, o("13:00"));
    // the stores are apart: the CV cannot see TOKO2's count
    expect(await setujui(k, CV, op, o("13:01"))).toMatchObject({ ok: false, kode: "OPNAME_TIDAK_DITEMUKAN" });
    expect(await tutup(k, CV, op, o("13:01"))).toMatchObject({ ok: false, kode: "OPNAME_TIDAK_DITEMUKAN" });
    expect(await batalkan(k, CV, op, o("13:01"))).toMatchObject({ ok: false, kode: "OPNAME_TIDAK_DITEMUKAN" });
    const l = await buatTautanOk(k, TOKO2, op, { area: ["Rak"], nama_penghitung: "Joko Uji" }, o("13:05"));
    await kirimOk(k, TOKO2, l, [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "7", area: "Rak", diketik_pada: WIB("13:10", D3) }],
      o("13:10"));
    expect(await tutup(k, TOKO2, op, o("13:20"))).toMatchObject({ ok: true });
    const m = (await jejakOpname(k)).mutasi_stok;
    expect(await setujui(k, TOKO2, op, o("13:30"), { tidak_dihitung: [{ barang_id: x2.id, pilihan: "nol" }] }))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tidak_dihitung" } });
    const j = await setujui(k, TOKO2, op, o("13:30"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await jejakOpname(k)).mutasi_stok).toBe(m);
    expect(j.data.hasil).toEqual([{ barang_id: BRG.cat, kode: "UJI-CAT", nama: "Cat Uji Putih 5 kg", qty_hitung: "7.000", qty_sistem: null,
      selisih: null, nilai_selisih: null, sumber: "dihitung", waktu_acuan: WIB("13:10", D3) }]);
    expect(j.data.belum_dihitung.map((x: { barang_id: string }) => x.barang_id)).toEqual([x2.id]);
    expect(j.data.ringkasan).toMatchObject({ barang_dihitung: 1, nilai_selisih: null });
    // HasilHitungAwal (8.2): kode, nama, satuan_dasar, qty_hitung, waktu_acuan, penghitung of the approved opening count
    const h = await k.query(`SELECT b.kode, b.nama, b.satuan_dasar, h.qty_hitung::text, h.waktu_acuan, h.penghitung
      FROM hasil_opname h JOIN barang b ON b.id = h.barang_id JOIN stok_opname o ON o.id = h.stok_opname_id
     WHERE h.toko_id = $1 AND o.id = $2 AND o.jenis = 'awal'`, [TOKO2, op]);
    expect(h.rows).toEqual([{ kode: "UJI-CAT", nama: "Cat Uji Putih 5 kg", satuan_dasar: "kaleng", qty_hitung: "7.000",
      waktu_acuan: new Date(WIB("13:10", D3)), penghitung: "Joko Uji" }]);
    await muatOk(k, TOKO2, muatanStok([{ kode: "UJI-CAT", qty: "7", biaya: 200000 }]));
    expect(await mulai(k, TOKO2, { jenis: "awal" }, o("14:00")))
      .toMatchObject({ ok: false, kode: "OPNAME_AWAL_ADA_STOK", rincian: { toko_id: TOKO2 } });
    expect(await mulai(k, CV, { jenis: "awal" }, o("14:00"))).toMatchObject({ ok: false, kode: "OPNAME_AWAL_ADA_STOK" });
  });
});

describe("contracts", () => {
  it("every payload the database accepted parses with its packages/kontrak schema", async () => {
    const r = await zodTerima(k, ["mulai_opname", "buat_tautan_hitung", "tarik_tautan_hitung", "buka_tautan_hitung", "kirim_hitung",
      "tutup_hitung_opname", "setujui_opname", "batalkan_opname"]);
    expect(r.ditolak).toEqual([]);
    expect(r.aksi).toEqual(["batalkan_opname", "buat_tautan_hitung", "buka_tautan_hitung", "kirim_hitung", "mulai_opname", "setujui_opname",
      "tarik_tautan_hitung", "tutup_hitung_opname"]);
  });
});

describe("[rev 3.10] the opening load and counts (decision 239), on a world of its own", () => {
  let db2: DbUji;
  let k2: pg.Client;
  const o = (jam: string) => pada(jam, "2027-01-06");
  beforeAll(async () => {
    db2 = await isiUji("opname_awal");
    k2 = db2.klien;
  });
  afterAll(async () => {
    await db2?.tutup();
  });
  it("a 'stok' count before the store's opening load is STOK_AWAL_BELUM_DIMUAT; after it, accepted", async () => {
    const j0 = await jejakOpname(k2);
    expect(await mulai(k2, TOKO2, { jenis: "stok" }, o("08:00"))).toMatchObject({ ok: false, kode: "STOK_AWAL_BELUM_DIMUAT",
      rincian: { toko_id: TOKO2 } });
    expect(await jejakOpname(k2)).toMatchObject({ stok_opname: j0.stok_opname });
  });
  it("an 'awal' count whose store got a stock movement before approval: OPNAME_AWAL_ADA_STOK, nothing written; it can be cancelled", async () => {
    const op = await mulaiOk(k2, TOKO2, { jenis: "awal", area: ["Rak"], judul: "Hitung awal terlambat" }, o("09:00"));
    const l = await buatTautanOk(k2, TOKO2, op, { area: ["Rak"], nama_penghitung: "Lina Uji" }, o("09:05"));
    await kirimOk(k2, TOKO2, l, [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "4", area: "Rak", diketik_pada: WIB("09:10", "2027-01-06") }],
      o("09:10"));
    expect(await tutup(k2, TOKO2, op, o("09:20"))).toMatchObject({ ok: true });
    // the paper path loaded the store meanwhile
    await muatOk(k2, TOKO2, muatanStok([{ kode: "UJI-CAT", qty: "5", biaya: 200000 }]));
    const j0 = await jejakOpname(k2);
    expect(await setujui(k2, TOKO2, op, o("09:30"))).toMatchObject({ ok: false, kode: "OPNAME_AWAL_ADA_STOK", rincian: { toko_id: TOKO2 } });
    const j1 = await jejakOpname(k2);
    expect({ ...j1, log_audit: 0 }).toEqual({ ...j0, log_audit: 0 });
    expect((await batalkan(k2, TOKO2, op, o("09:40"), "Dimuat dari kertas")).ok).toBe(true);
    // the store is loaded now: a stock count is accepted
    expect((await mulai(k2, TOKO2, { jenis: "stok" }, o("10:00"))).ok).toBe(true);
  });
});

describe("[rev 3.10] a reversal or a purchase recorded after the count (decision 242), on a world of its own", () => {
  let db3: DbUji;
  let k3: pg.Client;
  const C3: Record<string, { id: string; sj: string }> = {};
  let sup = "";
  const b3 = (b: { id: string; sj: string }, qty: string, area: string, jam: string): BarisKirim =>
    ({ barang_id: b.id, satuan_jual_id: b.sj, qty, area, diketik_pada: WIB(jam) });
  beforeAll(async () => {
    db3 = await isiUji("opname_balik");
    k3 = db3.klien;
    await muatOk(k3, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }]));
    for (const n of ["H", "P", "Q"]) C3[n] = await barangBaru(k3, CV, { harga: 20000 });
    await isiStok(k3, CV, C3.H.id, "20", 5000);
    await isiStok(k3, CV, C3.P.id, "10", 6000);
    await isiStok(k3, CV, C3.Q.id, "10", 7000);
    sup = (await aksiOk(k3, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Toko Baut Uji",
      pkp: false, harga_termasuk_ppn: false, tempo_hari: 14 } }, pada("06:00"))).data.supplier.id;
    await aksiOk(k3, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, pada("07:00"));
  });
  afterAll(async () => {
    await db3?.tutup();
  });
  it("H: a 09:00 sale voided at 11:30 after a 10:00 count, P: goods received that day posted at 12:00 — both flagged; Q not", async () => {
    // H: a duplicate nota at 09:00 (the goods never left); the shelf shows 20
    const nH = await simpanNota(k3, KASIR, CV, { baris: [{ barang_id: C3.H.id, satuan_jual_id: C3.H.sj, qty: "2" }] }, pada("09:00"));
    expect(nH.ok, JSON.stringify(nH)).toBe(true);
    // Q: an ordinary sale after the count (not a reversal): not flagged
    const op = await mulaiOk(k3, CV, { area: ["Gudang"], lengkap: false }, pada("09:30"));
    const l = await buatTautanOk(k3, CV, op, { area: ["Gudang"] }, pada("09:31"));
    // P: 5 received at 08:00 and on the shelf at the count, the purchase posted at 12:00
    await kirimOk(k3, CV, l, [b3(C3.H, "20", "Gudang", "10:00"), b3(C3.P, "15", "Gudang", "10:00"), b3(C3.Q, "10", "Gudang", "10:00")],
      pada("10:05"));
    const q = await simpanNota(k3, KASIR, CV, { baris: [{ barang_id: C3.Q.id, satuan_jual_id: C3.Q.sj, qty: "1" }] }, pada("11:00"));
    expect(q.ok, JSON.stringify(q)).toBe(true);
    const nid = nH.data.nota.id as string;
    const mm = await aksiOk(k3, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: nid, alasan: "Nota dobel",
      rincian: {} }, pada("11:25"));
    const ps = mm.data.permintaan_persetujuan.id as string;
    await aksiOk(k3, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: ps, keputusan: "disetujui", cara: "pin_di_kasir" },
      pada("11:26"));
    await aksiOk(k3, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: nid, alasan: "Nota dobel", persetujuan_id: ps,
      pengembalian: { metode: "tunai" } }, pada("11:30"));
    const bl = await beli(k3, PEMILIK, CV, muatanBeli(sup, C3.P.id, C3.P.sj, "5", 6000, { tanggal_nota: "2027-01-05",
      tanggal_terima: "2027-01-05" }), pada("12:00"));
    expect(bl.ok, JSON.stringify(bl)).toBe(true);
    expect(await tutup(k3, CV, op, pada("15:00"))).toMatchObject({ ok: true });
    // the review shows the flag per item
    const pv = await bacaView(k3, "VTinjauOpname", "stok_opname_id = $1", [op]);
    const tanda = Object.fromEntries(pv.map((r) => [r.barang_id, r.dicatat_setelah_hitung]));
    expect(tanda).toEqual({ [C3.H.id]: true, [C3.P.id]: true, [C3.Q.id]: false });
    // the approval goes through (decision 242) and warns about H and P by code
    const s = await setujui(k3, CV, op, pada("16:00"));
    expect(s.ok, JSON.stringify(s)).toBe(true);
    const kode = async (id: string) => (await k3.query("SELECT kode FROM barang WHERE id = $1", [id])).rows[0].kode as string;
    const w = (s.peringatan as { kode: string; rincian: { barang: { barang_id: string; kode: string }[] } }[])
      .find((p) => p.kode === "PEMBALIKAN_SETELAH_HITUNG");
    expect(w?.rincian.barang).toEqual([{ barang_id: C3.H.id, kode: await kode(C3.H.id) }, { barang_id: C3.P.id, kode: await kode(C3.P.id) }]
      .sort((a, b) => a.barang_id.localeCompare(b.barang_id)));
    // the double count the warning points at: H 22 against 20 on the shelf, P 20 against 15
    expect(await stok(k3, C3.H.id)).toBe("22.000");
    expect(await stok(k3, C3.P.id)).toBe("20.000");
    expect(await stok(k3, C3.Q.id)).toBe("9.000");
  });
});

describe("[rev 3.10] every area of the count is counted or declared empty at approval (decision 247), on a world of its own", () => {
  let db4: DbUji;
  let k4: pg.Client;
  const C4: Record<string, { id: string; sj: string }> = {};
  const b4 = (b: { id: string; sj: string }, qty: string, area: string, jam: string): BarisKirim =>
    ({ barang_id: b.id, satuan_jual_id: b.sj, qty, area, diketik_pada: WIB(jam) });
  const jejak4 = async () => (await k4.query(`SELECT (SELECT count(*) FROM hasil_opname)::int AS h, (SELECT count(*) FROM mutasi_stok)::int AS m,
    (SELECT count(*) FROM kejadian_opname WHERE jenis = 'disetujui')::int AS s`)).rows[0];
  beforeAll(async () => {
    db4 = await isiUji("opname_area");
    k4 = db4.klien;
    await muatOk(k4, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }]));
    await muatOk(k4, TOKO2, muatanStok([{ kode: "UJI-CAT", qty: "5", biaya: 200000 }]));
    for (const n of ["J", "K"]) C4[n] = await barangBaru(k4, CV, { harga: 20000 });
    await isiStok(k4, CV, C4.J.id, "8", 6000);
    await isiStok(k4, CV, C4.K.id, "4", 6000);
  });
  afterAll(async () => {
    await db4?.tutup();
  });
  it("J (5 in Gudang, 3 in Toko), only Gudang counted: OPNAME_AREA_BELUM_DIHITUNG {area: ['Toko']}, nothing written; Toko counted 3 → J stays 8", async () => {
    const op = await mulaiOk(k4, CV, { area: ["Gudang", "Toko"], lengkap: false }, pada("09:00"));
    const lg = await buatTautanOk(k4, CV, op, { area: ["Gudang"] }, pada("09:01"));
    await kirimOk(k4, CV, lg, [b4(C4.J, "5", "Gudang", "10:00")], pada("10:05"));
    expect(await tutup(k4, CV, op, pada("11:00"))).toMatchObject({ ok: true });
    const pv = await bacaView(k4, "VTinjauOpname", "stok_opname_id = $1", [op]);
    expect(pv[0].status_area).toEqual([{ area: "Gudang", status: "dihitung" }, { area: "Toko", status: "belum" }]);
    const j0 = await jejak4();
    expect(await setujui(k4, CV, op, pada("11:10"))).toMatchObject({ ok: false, kode: "OPNAME_AREA_BELUM_DIHITUNG", rincian: { area: ["Toko"] } });
    expect(await jejak4()).toEqual(j0);
    expect(await stok(k4, C4.J.id)).toBe("8.000");
    // reopened, Toko counted on a new link
    expect(await tutup(k4, CV, op, pada("11:20"), true)).toMatchObject({ ok: true });
    const lt = await buatTautanOk(k4, CV, op, { area: ["Toko"] }, pada("11:21"));
    await kirimOk(k4, CV, lt, [b4(C4.J, "3", "Toko", "11:30")], pada("11:35"));
    expect(await tutup(k4, CV, op, pada("12:00"))).toMatchObject({ ok: true });
    expect((await bacaView(k4, "VTinjauOpname", "stok_opname_id = $1", [op]))[0].status_area)
      .toEqual([{ area: "Gudang", status: "dihitung" }, { area: "Toko", status: "dihitung" }]);
    const s = await setujui(k4, CV, op, pada("12:10"));
    expect(s.ok, JSON.stringify(s)).toBe(true);
    expect(await stok(k4, C4.J.id)).toBe("8.000");
  });
  describe("a count with a truly empty area (Rak Kosong), and TOKO2's own area name", () => {
    let op = "";
    const o = pada("11:10", "2027-01-06");
    beforeAll(async () => {
      await mulaiOk(k4, TOKO2, { area: ["Rak Toko Dua"] }, pada("08:00", "2027-01-06"));
      op = await mulaiOk(k4, CV, { area: ["Gudang", "Rak Kosong"], lengkap: false }, pada("09:00", "2027-01-06"));
      const l = await buatTautanOk(k4, CV, op, { area: ["Gudang"] }, pada("09:01", "2027-01-06"));
      await kirimOk(k4, CV, l, [{ ...b4(C4.K, "4", "Gudang", "10:00"), diketik_pada: WIB("10:00", "2027-01-06") }], pada("10:05", "2027-01-06"));
      expect(await tutup(k4, CV, op, pada("11:00", "2027-01-06"))).toMatchObject({ ok: true });
    });
    it("an area that has rows declared empty: MUATAN_TIDAK_VALID {kolom: 'area_kosong', sebab: 'area_kosong_berisi'}, nothing written", async () => {
      const j0 = await jejak4();
      expect(await setujui(k4, CV, op, o, { area_kosong: ["Gudang", "Rak Kosong"] }))
        .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "area_kosong", sebab: "area_kosong_berisi", area: "Gudang" } });
      expect(await jejak4()).toEqual(j0);
    });
    it("another store's area name, a repeated name after trimming, or not a list: refused, nothing written", async () => {
      const j0 = await jejak4();
      expect(await setujui(k4, CV, op, o, { area_kosong: ["Rak Toko Dua"] })).toMatchObject({ ok: false, kode: "AREA_TIDAK_VALID",
        rincian: { indeks: 1, area: "Rak Toko Dua" } });
      expect(await setujui(k4, CV, op, o, { area_kosong: ["Rak Kosong", " Rak Kosong "] })).toMatchObject({ ok: false, kode: "AREA_TIDAK_VALID",
        rincian: { indeks: 2 } });
      expect(await setujui(k4, CV, op, o, { area_kosong: "Rak Kosong" })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
        rincian: { kolom: "area_kosong" } });
      expect(await jejak4()).toEqual(j0);
    });
    it("not declared: OPNAME_AREA_BELUM_DIHITUNG {area: ['Rak Kosong']}", async () => {
      expect(await setujui(k4, CV, op, o)).toMatchObject({ ok: false, kode: "OPNAME_AREA_BELUM_DIHITUNG", rincian: { area: ["Rak Kosong"] } });
    });
    it("declared empty (trimmed): approved; the list is in the answer and the audit row, and the same key with another list is refused", async () => {
      const kunci = kunciBaru();
      const s = await setujui(k4, CV, op, { ...o, kunci }, { area_kosong: [" Rak Kosong "] });
      expect(s.ok, JSON.stringify(s)).toBe(true);
      expect(s.data.area_kosong).toEqual(["Rak Kosong"]);
      const a = await k4.query("SELECT sesudah FROM log_audit WHERE tabel = 'stok_opname' AND rekaman_id = $1 AND aksi = 'setujui_opname'", [op]);
      expect(a.rows[0].sesudah).toMatchObject({ status: "disetujui", area_kosong: ["Rak Kosong"] });
      expect(await setujui(k4, CV, op, { ...o, kunci }, { area_kosong: [] })).toMatchObject({ ok: false, kode: "KUNCI_SUDAH_DIPAKAI" });
      expect(await setujui(k4, CV, op, { ...o, kunci }, { area_kosong: [" Rak Kosong "] })).toMatchObject({ ok: true, ulangan: true });
      expect(await stok(k4, C4.K.id)).toBe("4.000");
    });
  });
  it("an area whose only rows came from a withdrawn link cannot be declared empty (area_kosong_berisi); undeclared it is still uncounted", async () => {
    const t = (jam: string) => pada(jam, "2027-01-07");
    const op = await mulaiOk(k4, CV, { area: ["Gudang", "Toko", "Etalase"], lengkap: false }, t("09:00"));
    const lg = await buatTautanOk(k4, CV, op, { area: ["Gudang"] }, t("09:01"));
    const lt = await buatTautanOk(k4, CV, op, { area: ["Toko"] }, t("09:01"));
    await kirimOk(k4, CV, lg, [{ ...b4(C4.J, "5", "Gudang", "10:00"), diketik_pada: WIB("10:00", "2027-01-07") }], t("10:05"));
    await kirimOk(k4, CV, lt, [{ ...b4(C4.J, "3", "Toko", "10:00"), diketik_pada: WIB("10:00", "2027-01-07") }], t("10:06"));
    expect((await tarik(k4, CV, lt, t("10:30"))).ok).toBe(true);
    expect(await tutup(k4, CV, op, t("11:00"))).toMatchObject({ ok: true });
    const j0 = await jejak4();
    expect(await setujui(k4, CV, op, t("11:10"), { area_kosong: ["Toko", "Etalase"] })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "area_kosong", sebab: "area_kosong_berisi", area: "Toko" } });
    expect(await setujui(k4, CV, op, t("11:10"), { area_kosong: ["Etalase"] })).toMatchObject({ ok: false, kode: "OPNAME_AREA_BELUM_DIHITUNG",
      rincian: { area: ["Toko"] } });
    expect(await jejak4()).toEqual(j0);
    expect(await stok(k4, C4.J.id)).toBe("8.000");
    expect((await batalkan(k4, CV, op, t("11:20"), "Toko dihitung ulang")).ok).toBe(true);
  });
});
