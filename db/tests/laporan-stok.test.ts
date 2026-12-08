// Laporan stok (spec 8.4, phase R1 of docs/PLAN.md): the four views of schema.gql (VLaporanStok, VLaporanStokNilai,
// VStokAkhirBulan, VStokAkhirBulanNilai; their SQL read from the file) on one item taken through a purchase, a sale,
// a sale below zero, its settlement in two steps by later purchases, an adjustment and an approved stock count, with
// every figure worked by hand; the open quantity, the minimum, the identity nilai_stok = nilai_lapisan −
// nilai_terbuka_sementara (whole units), the month ends across January and February 2027 (February's corrections
// leave January as it was), and the two stores apart. Every name and figure here is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, TOKO2, aksiOk, isiUji } from "./isi-uji.ts";
import { simpanNota } from "./jual-bantu.ts";
import { SUP, barangBaru, beli, muatanBeli, siapkanBeli } from "./beli-bantu.ts";
import { bacaView, mintaSetuju } from "./saldo-bantu.ts";
import { nomorBaru } from "./beli-bantu.ts";
import { WIB, buatTautanOk, kirimOk, mulaiOk, pada, setujui, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
/** Items of the CV made for this file: A goes through every movement, B stays above its minimum. */
let A = { id: "", sj: "" };
let B = { id: "", sj: "" };
const JAN = "2027-01-05", FEB = "2027-02-03";

const stokNow = async (barang: string) => (await bacaView(k, "VLaporanStok", "barang_id = $1", [barang]))[0]!;
const nilaiNow = async (barang: string) => {
  const x = (await bacaView(k, "VLaporanStokNilai", "barang_id = $1", [barang]))[0]!;
  return { stok: x.stok, qty_terbuka: x.qty_terbuka, ada_stok_minus: x.ada_stok_minus, nilai_stok: Number(x.nilai_stok),
    nilai_lapisan: Number(x.nilai_lapisan), nilai_terbuka_sementara: Number(x.nilai_terbuka_sementara),
    biaya_terakhir: x.biaya_terakhir === null ? null : Number(x.biaya_terakhir) };
};
/** The month-end rows of an item, as [akhir_bulan, stok_akhir, nilai_akhir]. */
const bulanan = async (barang: string) => {
  const q = (await bacaView(k, "VStokAkhirBulan", "barang_id = $1", [barang]));
  const n = (await bacaView(k, "VStokAkhirBulanNilai", "barang_id = $1", [barang]));
  const nilai = new Map(n.map((x) => [String(x.akhir_bulan), x]));
  return q.map((x) => {
    const y = nilai.get(String(x.akhir_bulan))!;
    expect(y.stok_akhir).toBe(x.stok_akhir);
    return [tgl(x.akhir_bulan), x.stok_akhir, Number(y.nilai_akhir)];
  }).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
};
const tgl = (d: unknown) => (d instanceof Date ? new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10) : String(d));
/** A non-PKP purchase (no PPN: total = qty × price) of item A at a WIB time. */
const beliA = async (qty: string, harga: number, jam: string, tanggal: string) => {
  const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, A.id, A.sj, qty, harga, { tanggal_nota: tanggal, tanggal_terima: tanggal }),
    pada(jam, tanggal));
  expect(j.ok, JSON.stringify(j)).toBe(true);
};
const jualA = async (qty: string, jam: string) => {
  const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: A.id, satuan_jual_id: A.sj, qty }] }, pada(jam, JAN));
  expect(j.ok, JSON.stringify(j)).toBe(true);
};

beforeAll(async () => {
  db = await isiUji("laporan_stok");
  k = db.klien;
  // opening stock (trip 20 @150,000 and kabel 50 m @7,000 in the CV, cat 10 @200,000 in TOKO2, all on 2026-11-25)
  // and the suppliers
  await siapkanBeli(k);
  A = await barangBaru(k, CV, { harga: 20000 });
  B = await barangBaru(k, CV, { harga: 20000 });
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, pada("07:00", JAN));
});
afterAll(async () => {
  await db?.tutup();
});

describe("VLaporanStok and VLaporanStokNilai: one item through every movement (worked by hand)", () => {
  it("a new item: stock 0, nothing open, no value, no last cost", async () => {
    expect(await stokNow(A.id)).toMatchObject({ toko_id: CV, stok: "0.000", qty_terbuka: "0.000", ada_stok_minus: false,
      stok_minimum: null, di_bawah_minimum: false, aktif: true });
    expect(await nilaiNow(A.id)).toEqual({ stok: "0.000", qty_terbuka: "0.000", ada_stok_minus: false, nilai_stok: 0, nilai_lapisan: 0,
      nilai_terbuka_sementara: 0, biaya_terakhir: null });
  });

  it("purchase 10 @10,000, then a sale of 4: stock 6, value 6 × 10,000 = 60,000", async () => {
    await beliA("10", 10000, "10:00", JAN);
    expect(await nilaiNow(A.id)).toMatchObject({ stok: "10.000", nilai_stok: 100000, nilai_lapisan: 100000, biaya_terakhir: 10000 });
    await jualA("4", "11:00");
    expect(await nilaiNow(A.id)).toEqual({ stok: "6.000", qty_terbuka: "0.000", ada_stok_minus: false, nilai_stok: 60000,
      nilai_lapisan: 60000, nilai_terbuka_sementara: 0, biaya_terakhir: 10000 });
  });

  it("a sale of 8 below zero: 6 from the layer, 2 open at the provisional 10,000; stock −2, ledger −20,000", async () => {
    await jualA("8", "12:00");
    // ledger: 100,000 − 40,000 − 60,000 − 20,000 = −20,000; layers 0; open 2 × 10,000 = 20,000
    expect(await stokNow(A.id)).toMatchObject({ stok: "-2.000", qty_terbuka: "2.000", ada_stok_minus: true, di_bawah_minimum: false });
    expect(await nilaiNow(A.id)).toEqual({ stok: "-2.000", qty_terbuka: "2.000", ada_stok_minus: true, nilai_stok: -20000,
      nilai_lapisan: 0, nilai_terbuka_sementara: 20000, biaya_terakhir: 10000 });
  });

  it("January's month end: −2 and −20,000; no row before A's first movement (January)", async () => {
    expect((await bulanan(A.id)).filter((x) => String(x[0]) <= "2027-01-31")).toEqual([["2027-01-31", "-2.000", -20000]]);
  });

  it("February: purchase 1 @12,000 settles 1 of the 2 (HPP +2,000): stock −1, 1 still open", async () => {
    await beliA("1", 12000, "10:00", FEB);
    // ledger: −20,000 + 12,000 − 2,000 (the settlement's nilai_stok) = −10,000; open 1 × 10,000
    expect(await stokNow(A.id)).toMatchObject({ stok: "-1.000", qty_terbuka: "1.000", ada_stok_minus: true });
    expect(await nilaiNow(A.id)).toEqual({ stok: "-1.000", qty_terbuka: "1.000", ada_stok_minus: true, nilai_stok: -10000,
      nilai_lapisan: 0, nilai_terbuka_sementara: 10000, biaya_terakhir: 12000 });
  });

  it("purchase 5 @13,000 settles the last 1 (HPP +3,000): stock 4 at 13,000 = 52,000, nothing open", async () => {
    await beliA("5", 13000, "10:10", FEB);
    // ledger: −10,000 + 65,000 − 3,000 = 52,000 = 4 × 13,000
    expect(await stokNow(A.id)).toMatchObject({ stok: "4.000", qty_terbuka: "0.000", ada_stok_minus: false });
    expect(await nilaiNow(A.id)).toEqual({ stok: "4.000", qty_terbuka: "0.000", ada_stok_minus: false, nilai_stok: 52000,
      nilai_lapisan: 52000, nilai_terbuka_sementara: 0, biaya_terakhir: 13000 });
    const p = await k.query(`SELECT qty::text, nilai_hpp::int, nilai_stok::int FROM penyelesaian_stok WHERE barang_id = $1
      ORDER BY waktu`, [A.id]);
    expect(p.rows).toEqual([{ qty: "1.000", nilai_hpp: 2000, nilai_stok: -2000 }, { qty: "1.000", nilai_hpp: 3000, nilai_stok: -3000 }]);
  });

  it("an adjustment kurang 1 (FIFO at 13,000): stock 3, 39,000", async () => {
    const s = await mintaSetuju(k, PEMILIK, CV, "penyesuaian_stok", { barang_id: A.id, arah: "kurang", qty: "1" }, pada("10:20", FEB));
    await aksiOk(k, PEMILIK, CV, "sesuaikan_stok", { versi: 1, barang_id: A.id, arah: "kurang", qty: "1", alasan: "Pecah saat bongkar",
      persetujuan_id: s }, pada("10:20", FEB));
    expect(await nilaiNow(A.id)).toMatchObject({ stok: "3.000", nilai_stok: 39000, nilai_lapisan: 39000, nilai_terbuka_sementara: 0 });
  });

  it("a stock count of 2 (system 3), approved: −1 at 13,000; stock 2, 26,000", async () => {
    const op = await mulaiOk(k, CV, { area: ["Gudang"], judul: "Opname Februari Uji" }, pada("10:30", FEB));
    const l = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Citra Uji" }, pada("10:31", FEB));
    await kirimOk(k, CV, l, [{ barang_id: A.id, satuan_jual_id: A.sj, qty: "2", area: "Gudang", diketik_pada: WIB("10:40", FEB) }],
      pada("10:41", FEB));
    expect((await tutup(k, CV, op, pada("10:50", FEB))).ok).toBe(true);
    const j = await setujui(k, CV, op, pada("11:00", FEB));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(await nilaiNow(A.id)).toEqual({ stok: "2.000", qty_terbuka: "0.000", ada_stok_minus: false, nilai_stok: 26000,
      nilai_lapisan: 26000, nilai_terbuka_sementara: 0, biaya_terakhir: 13000 });
  });

  it("di_bawah_minimum: A (2 < 5) yes; B (10 ≥ 5) no; an item without a minimum no; stok_minimum as text", async () => {
    await beli(k, PEMILIK, CV, muatanBeli(SUP.non, B.id, B.sj, "10", 9000), pada("11:10", FEB)).then((j) => expect(j.ok).toBe(true));
    for (const b of [A.id, B.id]) {
      await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: b, stok_minimum: "5" } }, pada("11:20", FEB));
    }
    expect(await stokNow(A.id)).toMatchObject({ stok: "2.000", stok_minimum: "5.000", di_bawah_minimum: true });
    expect(await stokNow(B.id)).toMatchObject({ stok: "10.000", stok_minimum: "5.000", di_bawah_minimum: false });
    expect(await stokNow(BRG.trip)).toMatchObject({ stok: "20.000", stok_minimum: null, di_bawah_minimum: false });
    // the filters the queries use, on the view's columns
    const bawah = await bacaView(k, "VLaporanStok", "toko_id = $1 AND di_bawah_minimum", [CV]);
    expect(bawah.map((x) => x.barang_id)).toEqual([A.id]);
  });
});

describe("the value identity (4.7) over every item of both stores", () => {
  it("nilai_stok = nilai_lapisan − nilai_terbuka_sementara for whole units; stok and qty_terbuka equal VLaporanStok's", async () => {
    // an item with an open sale still standing: B sold 12 with 10 in stock -> 2 open at 9,000
    const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: B.id, satuan_jual_id: B.sj, qty: "12" }], bayar: "transfer" },
      pada("12:00", FEB));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(await nilaiNow(B.id)).toEqual({ stok: "-2.000", qty_terbuka: "2.000", ada_stok_minus: true, nilai_stok: -18000,
      nilai_lapisan: 0, nilai_terbuka_sementara: 18000, biaya_terakhir: 9000 });
    const n = await bacaView(k, "VLaporanStokNilai");
    const s = new Map((await bacaView(k, "VLaporanStok")).map((x) => [x.barang_id, x]));
    expect(n.length).toBe(s.size);
    const pecahan = new Set((await k.query("SELECT id FROM barang WHERE qty_pecahan_boleh")).rows.map((x) => x.id));
    for (const x of n) {
      const y = s.get(x.barang_id)!;
      expect([x.kode, x.stok, x.qty_terbuka, x.di_bawah_minimum, x.ada_stok_minus]).toEqual([y.kode, y.stok, y.qty_terbuka,
        y.di_bawah_minimum, y.ada_stok_minus]);
      if (!pecahan.has(x.barang_id)) {
        expect([x.kode, Number(x.nilai_stok)]).toEqual([x.kode, Number(x.nilai_lapisan) - Number(x.nilai_terbuka_sementara)]);
      }
    }
    // the open quantity is Σ _sisa_terbuka, the function the actions use
    const r = await k.query(`SELECT barang_id, sum(_sisa_terbuka(id))::numeric(14,3)::text AS t FROM mutasi_stok WHERE terbuka
      GROUP BY barang_id HAVING sum(_sisa_terbuka(id)) <> 0`);
    expect(Object.fromEntries(r.rows.map((x) => [x.barang_id, x.t]))).toEqual(
      Object.fromEntries([...s.values()].filter((x) => x.qty_terbuka !== "0.000").map((x) => [x.barang_id, x.qty_terbuka])));
  });
});

describe("VStokAkhirBulan and VStokAkhirBulanNilai", () => {
  it("A from its first movement (January): January stays −2 / −20,000 after February's settlements, adjustment and count; February 2 / 26,000", async () => {
    expect((await bulanan(A.id)).filter((x) => String(x[0]) <= "2027-02-28")).toEqual([
      ["2027-01-31", "-2.000", -20000], ["2027-02-28", "2.000", 26000]]);
  });

  it("each item's last month end equals its stock now and ledger value now; an item without a movement has no row", async () => {
    const semua = await bacaView(k, "VStokAkhirBulanNilai");
    const akhir = new Map<unknown, string>();
    for (const x of semua) if (!akhir.has(x.barang_id) || tgl(x.akhir_bulan) > akhir.get(x.barang_id)!) akhir.set(x.barang_id, tgl(x.akhir_bulan));
    const m = semua.filter((x) => tgl(x.akhir_bulan) === akhir.get(x.barang_id));
    const n = new Map((await bacaView(k, "VLaporanStokNilai")).map((x) => [x.barang_id, x]));
    const bergerak = new Set((await k.query("SELECT DISTINCT barang_id FROM mutasi_stok")).rows.map((x) => x.barang_id));
    expect(new Set(m.map((x) => x.barang_id))).toEqual(bergerak);
    for (const x of m) {
      const y = n.get(x.barang_id)!;
      expect([x.kode, x.stok_akhir, Number(x.nilai_akhir)]).toEqual([y.kode, y.stok, Number(y.nilai_stok)]);
    }
  });

  it("an item with no movement has no row in either month view", async () => {
    const d = await barangBaru(k, CV, { harga: 20000 });
    expect(await bacaView(k, "VStokAkhirBulan", "barang_id = $1", [d.id])).toEqual([]);
    expect(await bacaView(k, "VStokAkhirBulanNilai", "barang_id = $1", [d.id])).toEqual([]);
    expect(await stokNow(d.id)).toMatchObject({ stok: "0.000" });
  });

  it("one row per item and month from its first movement's month (trip: November 2026), each month end the last day of its month", async () => {
    const r = await bacaView(k, "VStokAkhirBulan", "barang_id = $1", [BRG.trip]);
    const bulan = r.map((x) => tgl(x.bulan)).sort();
    expect(bulan.slice(0, 4)).toEqual(["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"]);
    expect(new Set(bulan).size).toBe(bulan.length);
    expect(r.find((x) => tgl(x.bulan) === "2027-02-01")).toMatchObject({ stok_akhir: "20.000" });
    expect(tgl(r.find((x) => tgl(x.bulan) === "2027-02-01")!.akhir_bulan)).toBe("2027-02-28");
    expect(r.find((x) => tgl(x.bulan) === "2026-11-01")).toMatchObject({ stok_akhir: "20.000", toko_id: CV, kode: "UJI-TRP9" });
  });
});

describe("the two stores apart", () => {
  it("TOKO2's item and value are under TOKO2 only; the CV's rows hold only CV items", async () => {
    const barangToko = new Map((await k.query("SELECT id, toko_id FROM barang")).rows.map((x) => [x.id, x.toko_id]));
    for (const v of ["VLaporanStok", "VLaporanStokNilai", "VStokAkhirBulan", "VStokAkhirBulanNilai"]) {
      const cv = await bacaView(k, v, "toko_id = $1", [CV]);
      expect(cv.length, v).toBeGreaterThan(0);
      expect(cv.some((x) => x.barang_id === BRG.cat), v).toBe(false);
      for (const x of await bacaView(k, v)) expect([v, x.barang_id, x.toko_id]).toEqual([v, x.barang_id, barangToko.get(x.barang_id)]);
    }
    const t2 = await bacaView(k, "VLaporanStokNilai", "toko_id = $1", [TOKO2]);
    expect(t2.map((x) => [x.barang_id, x.stok, Number(x.nilai_stok)])).toEqual([[BRG.cat, "10.000", 2000000]]);
    // TOKO2's newest movement is its opening load (November 2026): its rows end at the current month, not at the CV's
    const t2b = await bacaView(k, "VStokAkhirBulanNilai", "toko_id = $1 AND akhir_bulan = '2026-12-31'", [TOKO2]);
    expect(t2b.map((x) => [x.barang_id, x.stok_akhir, Number(x.nilai_akhir)])).toEqual([[BRG.cat, "10.000", 2000000]]);
  });
});

describe("the writer role (SQL Connect's) reads every view", () => {
  it("each view's SQL runs as the writer: it calls only functions on the writer's allowlist (4.1)", async () => {
    const skema = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
    const penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
    try {
      for (const v of ["VLaporanStok", "VLaporanStokNilai", "VStokAkhirBulan", "VStokAkhirBulanNilai"]) {
        const sql = new RegExp(`type ${v} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(skema)![1];
        const r = await penulis.query(`SELECT count(*)::int AS n FROM (${sql}) v WHERE toko_id = $1`, [CV]);
        expect([v, r.rows[0].n > 0]).toEqual([v, true]);
      }
    } finally {
      await penulis.end();
    }
  });
});

describe("the month calendar ends per store (R1 follow-up)", () => {
  /** The later of the current WIB month and the month of the store's newest mutasi_stok or penyelesaian_stok row. */
  const akhirToko = async (toko: string): Promise<string> => (await k.query(`SELECT greatest(date_trunc('month', tanggal_wib(now())),
      date_trunc('month', (SELECT max(t) FROM (SELECT max(tanggal) AS t FROM mutasi_stok WHERE toko_id = $1
                                               UNION ALL SELECT max(tanggal) FROM penyelesaian_stok WHERE toko_id = $1) x)))::date::text AS a`,
  [toko])).rows[0].a;
  const bulanTerakhir = async (v: string, toko: string) => {
    const r = await bacaView(k, v, "toko_id = $1", [toko]);
    const per = new Map<unknown, string>();
    for (const x of r) if (!per.has(x.barang_id) || tgl(x.bulan) > per.get(x.barang_id)!) per.set(x.barang_id, tgl(x.bulan));
    return [...new Set(per.values())];
  };

  it("TOKO2 buying in March 2027 and a CV freight bill in April: each store's rows end at its own month, the same in both views", async () => {
    const W_MAR = "2027-03-02", W_APR = "2027-04-06";
    const t = await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.non, BRG.cat, (await k.query(
      "SELECT id FROM satuan_jual WHERE barang_id = $1", [BRG.cat])).rows[0].id, "2", 200000, { tanggal_nota: W_MAR, tanggal_terima: W_MAR }),
    pada("10:00", W_MAR));
    expect(t.ok, JSON.stringify(t)).toBe(true);
    // the CV: an item bought and partly sold in February, its freight bill in April (an ongkir_susulan row, no movement)
    const c = await barangBaru(k, CV, { harga: 20000 });
    const p = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, c.id, c.sj, "2", 5000, { tanggal_nota: FEB, tanggal_terima: FEB }), pada("13:00", FEB));
    expect(p.ok, JSON.stringify(p)).toBe(true);
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: c.id, satuan_jual_id: c.sj, qty: "1" }], bayar: "transfer" }, pada("13:10", FEB));
    expect(n.ok, JSON.stringify(n)).toBe(true);
    await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("ONG"),
      tanggal_tagihan: W_APR, jumlah: 2000, cara_bayar: "tempo", metode: "qty", baris_pembelian_id: [p.data.pembelian.baris[0].id] },
    pada("10:00", W_APR));
    expect((await k.query("SELECT tanggal::text FROM penyelesaian_stok WHERE barang_id = $1 AND jenis = 'ongkir_susulan'", [c.id])).rows)
      .toEqual([{ tanggal: W_APR }]);
    const cv = await akhirToko(CV), t2 = await akhirToko(TOKO2);
    expect(cv >= "2027-04-01").toBe(true);
    expect(t2 >= "2027-03-01").toBe(true);
    for (const v of ["VStokAkhirBulan", "VStokAkhirBulanNilai"]) {
      expect([v, await bulanTerakhir(v, CV)]).toEqual([v, [cv]]);
      expect([v, await bulanTerakhir(v, TOKO2)]).toEqual([v, [t2]]);
    }
    // the freight sits in April's value; March keeps February's
    const r = (await bulanan(c.id)).filter((x) => String(x[0]) <= "2027-04-30");
    expect(r).toEqual([["2027-02-28", "1.000", 5000], ["2027-03-31", "1.000", 5000], ["2027-04-30", "1.000", 6000]]);
  });
});
