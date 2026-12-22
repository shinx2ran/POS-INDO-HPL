// Laporan piutang (VPiutangUmur) and Laporan pengeluaran (VLaporanPengeluaran, VLaporanPengeluaranNilai): spec 8.4,
// phase R4 of docs/PLAN.md; the views' SQL read from schema.gql. Receivables: Piutang awal rows due on every bucket
// edge counted back from today (so the buckets hold whatever day the test runs), a partly paid one, a paid one gone, a
// batch loaded after the first nota (dimuat_kemudian), a tempo nota and its part payment; the sums against
// _saldo_tempo. Money out: drawer cash-outs of each kind a cashier enters, bank-account rows, prive, supplier
// payments from the drawer and the bank, a reversed supplier payment on a later day, a deposit and a cash-in left out,
// a category; the laporan view never shows what the owner-only view adds; a past day unchanged; the two stores apart.
// Every name and figure here is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SJ, TOKO2, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { rutin, simpanNota } from "./jual-bantu.ts";
import { SUP, beli, muatanBeli, setuju, siapkanBeli } from "./beli-bantu.ts";
import { pada } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const JAN = "2027-01-05", FEB = "2027-02-03";
let HARI = "";

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const sqlView = (nama: string) => new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
const TANGGAL = ["tanggal", "jatuh_tempo"];
const TEKS = ["nomor", "nomor_nota", "nomor_batch", "catatan", "pelanggan_kode"];
/** The rows of a view with dates as text and every bigint as a number. */
async function baris(nama: string, where = "true", args: unknown[] = []): Promise<J[]> {
  const kol = (await k.query(`SELECT * FROM (${sqlView(nama)}) v LIMIT 0`)).fields.map((f) => f.name);
  const r = await k.query(`SELECT ${kol.map((c) => (TANGGAL.includes(c) ? `v.${c}::text AS ${c}` : `v.${c}`)).join(", ")}
    FROM (${sqlView(nama)}) v WHERE ${where}`, args);
  return r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([a, b]) =>
    [a, typeof b === "string" && /^-?\d+$/.test(b) && !TEKS.includes(a) ? Number(b) : b])));
}
const pilih = (x: J, kunci: readonly string[]) => Object.fromEntries(kunci.map((a) => [a, x[a]]));
const geser = async (hari: number) => (await k.query("SELECT (tanggal_wib(now()) + $1::int)::text AS t", [hari])).rows[0].t as string;

/** One Piutang awal batch of CV rows for PLG1 (direct owner writes, as the loading tool): [nomor, jumlah, jatuh_tempo]. */
async function batchPiutang(nomorBatch: string, dimuat: string, baris_: [string, number, string][], tanggalAsal: string): Promise<string[]> {
  return rutin(k, async () => {
    const b = await k.query(`INSERT INTO batch_saldo_awal (id, toko_id, jenis, nomor_batch, berkas_sha256, jumlah_baris, total_qty,
        total_nilai, catatan, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, 'piutang_awal', $2, md5($2) || md5($2), $3, NULL, $4, NULL, $5, $6) RETURNING id`,
      [CV, nomorBatch, baris_.length, baris_.reduce((a, x) => a + x[1], 0), PEMILIK, dimuat]);
    const id: string[] = [];
    for (const [nomor, jumlah, jt] of baris_) {
      id.push((await k.query(`INSERT INTO piutang_awal (id, toko_id, pelanggan_id, nomor_asal, tanggal_asal, jatuh_tempo, jumlah,
          batch_saldo_awal_id, catatan, dibuat_oleh, dibuat_pada)
        VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, NULL, $8, $9) RETURNING id`,
        [CV, PLG1, nomor, tanggalAsal, jt, jumlah, b.rows[0].id, PEMILIK, dimuat])).rows[0].id);
    }
    return id;
  });
}

beforeAll(async () => {
  db = await isiUji("laporan_piutang_pengeluaran");
  k = db.klien;
  await siapkanBeli(k);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 2000000 }, pada("07:00", JAN));
});
afterAll(async () => {
  await db?.tutup();
});

describe("VPiutangUmur (laporan): open customer bills now, aged", () => {
  const A: Record<string, string> = {};
  let nota: J = {};

  it("a tempo nota (1 Triplek at the tukang price 115,000, due 4 Feb), 15,000 paid: sisa 100,000; aged from its due date", async () => {
    const j = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, bayar: "tempo", baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }] },
      pada("09:00", JAN));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    nota = j.data.nota;
    await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: nota.id, metode: "transfer", jumlah: 15000, referensi: "TRF-UJI-3" },
      pada("09:30", JAN));
    const [y] = await baris("VPiutangUmur", "nota_id = $1", [nota.id]);
    const u = Number((await k.query("SELECT tanggal_wib(now()) - '2027-02-04'::date AS u")).rows[0].u);
    expect(pilih(y!, ["jenis", "nomor", "tanggal", "jatuh_tempo", "jumlah_awal", "sisa", "umur_hari", "kelompok_umur", "lewat"])).toEqual({
      jenis: "nota", nomor: nota.nomor, tanggal: JAN, jatuh_tempo: "2027-02-04", jumlah_awal: 115000, sisa: 100000, umur_hari: u,
      kelompok_umur: u <= 0 ? "belum" : u <= 30 ? "1-30" : u <= 60 ? "31-60" : u <= 90 ? "61-90" : ">90", lewat: u > 0 });
  });

  it("a cancelled tempo nota leaves the list (its credit ends with it)", async () => {
    const j = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, bayar: "tempo", baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }] },
      pada("10:00", JAN));
    expect((await baris("VPiutangUmur", "nota_id = $1", [j.data.nota.id])).length).toBe(1);
    const id = (await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: j.data.nota.id, alasan: "Salah uji",
      rincian: {} }, pada("10:10", JAN))).data.permintaan_persetujuan.id;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, pada("10:10", JAN));
    await aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: j.data.nota.id, alasan: "Salah uji", persetujuan_id: id, pengembalian: null },
      pada("10:10", JAN));
    expect((await baris("VPiutangUmur", "nota_id = $1", [j.data.nota.id])).length).toBe(0);
  });

  it("Piutang awal due 0, 1, 30, 31, 60, 61, 90 and 91 days ago: belum, 1-30, 1-30, 31-60, 31-60, 61-90, 61-90, >90", async () => {
    const umur = [0, 1, 30, 31, 60, 61, 90, 91];
    const jt = await Promise.all(umur.map((u) => geser(-u)));
    const ids = await batchPiutang("PA-UJI-1", "2026-11-25T03:00:00Z", umur.map((u, i) => [`PA-${u}`, (i + 1) * 1000, jt[i]!]), await geser(-200));
    umur.forEach((u, i) => { A[u] = ids[i]!; });
    const r = await baris("VPiutangUmur", "toko_id = $1 AND jenis = 'piutang_awal'", [CV]);
    expect(r.map((y) => pilih(y, ["nomor", "jatuh_tempo", "jumlah_awal", "sisa", "umur_hari", "kelompok_umur", "lewat", "dimuat_kemudian",
      "nomor_batch", "pelanggan_kode"])).sort((a, b) => a.umur_hari - b.umur_hari)).toEqual(umur.map((u, i) => ({ nomor: `PA-${u}`,
      jatuh_tempo: jt[i], jumlah_awal: (i + 1) * 1000, sisa: (i + 1) * 1000, umur_hari: u,
      kelompok_umur: ["belum", "1-30", "1-30", "31-60", "31-60", "61-90", "61-90", ">90"][i], lewat: u > 0, dimuat_kemudian: false,
      nomor_batch: "PA-UJI-1", pelanggan_kode: "PLG-UJI1" })));
  });

  it("payments: 400 of the 1,000 due today leaves 600; the 2,000 due yesterday paid in full is gone", async () => {
    await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: A[0], metode: "transfer", jumlah: 400, referensi: "TRF-UJI-1" },
      pada("08:00", JAN));
    await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: A[1], metode: "transfer", jumlah: 2000, referensi: "TRF-UJI-2" },
      pada("08:05", JAN));
    const r = await baris("VPiutangUmur", "toko_id = $1 AND jenis = 'piutang_awal'", [CV]);
    expect(r.find((y) => y.piutang_awal_id === A[0])).toMatchObject({ jumlah_awal: 1000, sisa: 600, kelompok_umur: "belum" });
    expect(r.some((y) => y.piutang_awal_id === A[1])).toBe(false);
    expect(r.length).toBe(7);
  });

  it("a batch loaded after the store's first nota is dimuat_kemudian (marked and totalled apart)", async () => {
    const [id] = await batchPiutang("PA-UJI-2", "2027-01-10T03:00:00Z", [["PA-LAT", 9000, await geser(10)]], await geser(-200));
    const [y] = await baris("VPiutangUmur", "piutang_awal_id = $1", [id]);
    expect(pilih(y!, ["sisa", "dimuat_kemudian", "nomor_batch", "umur_hari", "kelompok_umur"])).toEqual({ sisa: 9000, dimuat_kemudian: true,
      nomor_batch: "PA-UJI-2", umur_hari: -10, kelompok_umur: "belum" });
    expect(new Date(y!.dimuat_pada).toISOString()).toBe("2027-01-10T03:00:00.000Z");
  });

  it("totals: per bucket of the Piutang awal rows, and Σ sisa = _saldo_tempo of the customer (the same sums)", async () => {
    const r = await baris("VPiutangUmur", "toko_id = $1 AND pelanggan_id = $2", [CV, PLG1]);
    const per = (j: string, d: boolean) => Object.fromEntries(["belum", "1-30", "31-60", "61-90", ">90"].map((g) =>
      [g, r.filter((y) => y.jenis === j && y.dimuat_kemudian === d && y.kelompok_umur === g).reduce((a, y) => a + y.sisa, 0)]));
    // belum 600 (1,000 − 400); 1-30: 3,000; 31-60: 4,000 + 5,000; 61-90: 6,000 + 7,000; >90: 8,000; the later batch apart
    expect(per("piutang_awal", false)).toEqual({ belum: 600, "1-30": 3000, "31-60": 9000, "61-90": 13000, ">90": 8000 });
    expect(per("piutang_awal", true)).toEqual({ belum: 9000, "1-30": 0, "31-60": 0, "61-90": 0, ">90": 0 });
    const s = (await k.query("SELECT saldo FROM _saldo_tempo($1, $2, tanggal_wib(now()))", [CV, PLG1])).rows[0];
    expect(r.reduce((a, y) => a + y.sisa, 0)).toBe(Number(s.saldo));
    expect(r.reduce((a, y) => a + y.sisa, 0)).toBe(600 + 3000 + 9000 + 13000 + 8000 + 9000 + 100000);
  });
});

describe("Laporan pengeluaran: the drawer cash-outs (laporan) and every money-out row (pemilik)", () => {
  const M: Record<string, string> = {};
  const keluar = async (uid: string, m: J, jam: string, tgl = JAN) =>
    (await aksiOk(k, uid, CV, "catat_kas_keluar", { versi: 1, ...m }, pada(jam, tgl))).data.mutasi_uang.id as string;
  let jan: J[] = [];

  it("5 January: the cash-outs of every kind, two supplier payments, a deposit and a cash-in", async () => {
    M.biaya = await keluar(KASIR, { jenis: "biaya", jumlah: 50000, catatan: "Bensin uji" }, "11:00");
    M.tunai = await keluar(KASIR, { jenis: "pembelian_tunai", jumlah: 30000, catatan: "Paku uji" }, "11:05");
    // [rev 3.53] (decision 393) a commission is no cash-out kind any more: bayar_komisi pays it (komisi-bayar.test.ts
    // shows its rows in these views)
    expect((await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "komisi_dibayar", jumlah: 25000, catatan: "Komisi uji" },
      pada("11:10", JAN))).kode).toBe("KOMISI_LEWAT_MENU_KOMISI");
    M.lama = await keluar(KASIR, { jenis: "kas_keluar_lain", utang_supplier_lama: true, jumlah: 100000, catatan: "Supplier Uji A-1" }, "11:15");
    M.retur = await keluar(KASIR, { jenis: "pengembalian", retur_toqoo: true, jumlah: 20000, catatan: "Retur Toqoo uji" }, "11:20");
    M.prive = await keluar(PEMILIK, { jenis: "prive", tempat: "rekening", jumlah: 1000000, catatan: "Prive uji" }, "11:25");
    M.bank = await keluar(PEMILIK, { jenis: "biaya", tempat: "rekening", jumlah: 75000, catatan: "Listrik uji" }, "11:30");
    // two purchases of 4 × 50,000 from the non-PKP supplier, paid from the drawer and from the bank
    for (const [n, tempat, jam] of [["laci", "laci", "11:35"], ["bank", "rekening", "11:40"]] as const) {
      const p = (await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "4", 50000), pada(jam, JAN))).data.pembelian;
      const j = await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat, jumlah: 200000,
        alokasi: [{ pembelian_id: p.id, jumlah: 200000 }] }, pada(jam, JAN));
      M[`sup_${n}`] = j.data.mutasi_uang_id;
      M[`ps_${n}`] = j.data.pembayaran_supplier.id;
    }
    await aksiOk(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 100000, referensi: "STR-UJI", catatan: "Setor uji" }, pada("12:00", JAN));
    await aksiOk(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jenis: "kas_masuk_lain", jumlah: 10000, catatan: "Masuk uji" }, pada("12:05", JAN));
    // a category on the drawer biaya row (Phase 3 screen; written here as the owner)
    await rutin(k, async () => {
      const kb = await k.query(`INSERT INTO kategori_biaya (id, toko_id, nama, nama_kunci, urutan, aktif, dibuat_pada, diubah_pada, diubah_oleh)
        VALUES (gen_random_uuid(), $1, 'Transport', 'transport', 1, true, now(), now(), $2) RETURNING id`, [CV, PEMILIK]);
      await k.query(`INSERT INTO kategori_mutasi_uang (id, mutasi_uang_id, toko_id, kategori_biaya_id, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
        SELECT gen_random_uuid(), m.id, m.toko_id, $2, $3, m.permintaan_aksi_id, now() FROM mutasi_uang m WHERE m.id = $1`, [M.biaya, kb.rows[0].id, PEMILIK]);
    });
  });

  it("VLaporanPengeluaran: the drawer rows a cashier enters, 200,000, no supplier payment, prive or bank row", async () => {
    const r = await baris("VLaporanPengeluaran", "toko_id = $1 AND tanggal = $2", [CV, JAN]);
    expect(r.map((y) => pilih(y, ["mutasi_uang_id", "tempat", "jenis", "jumlah", "retur_toqoo", "utang_supplier_lama", "kategori_biaya"]))
      .sort((a, b) => a.jenis.localeCompare(b.jenis))).toEqual([
      { mutasi_uang_id: M.biaya, tempat: "laci", jenis: "biaya", jumlah: 50000, retur_toqoo: false, utang_supplier_lama: false, kategori_biaya: "Transport" },
      { mutasi_uang_id: M.lama, tempat: "laci", jenis: "kas_keluar_lain", jumlah: 100000, retur_toqoo: false, utang_supplier_lama: true, kategori_biaya: null },
      { mutasi_uang_id: M.tunai, tempat: "laci", jenis: "pembelian_tunai", jumlah: 30000, retur_toqoo: false, utang_supplier_lama: false, kategori_biaya: null },
      { mutasi_uang_id: M.retur, tempat: "laci", jenis: "pengembalian", jumlah: 20000, retur_toqoo: true, utang_supplier_lama: false, kategori_biaya: null }]);
    expect(r.reduce((a, y) => a + y.jumlah, 0)).toBe(200000);
    expect(Object.keys(r[0]!)).not.toContain("supplier_nama");
  });

  it("VLaporanPengeluaranNilai: every money-out row, 1,675,000 (200,000 + prive 1,000,000 + bank biaya 75,000 + suppliers 400,000)", async () => {
    const r = await baris("VLaporanPengeluaranNilai", "toko_id = $1 AND tanggal = $2", [CV, JAN]);
    expect(r.reduce((a, y) => a + y.jumlah, 0)).toBe(1675000);
    const urut = (x: J[]) => x.sort((a, b) => a.mutasi_uang_id.localeCompare(b.mutasi_uang_id));
    const tambahan = r.filter((y) => ![M.biaya, M.tunai, M.lama, M.retur].includes(y.mutasi_uang_id));
    expect(urut(tambahan.map((y) => pilih(y, ["mutasi_uang_id", "tempat", "jenis", "jumlah", "supplier_nama"])))).toEqual(urut([
      { mutasi_uang_id: M.bank, tempat: "rekening", jenis: "biaya", jumlah: 75000, supplier_nama: null },
      { mutasi_uang_id: M.sup_laci, tempat: "laci", jenis: "bayar_supplier", jumlah: 200000, supplier_nama: "Toko Paku Uji" },
      { mutasi_uang_id: M.sup_bank, tempat: "rekening", jenis: "bayar_supplier", jumlah: 200000, supplier_nama: "Toko Paku Uji" },
      { mutasi_uang_id: M.prive, tempat: "rekening", jenis: "prive", jumlah: 1000000, supplier_nama: null }]));
    // totals per jenis; the utang_supplier_lama and retur_toqoo rows apart
    const per = Object.fromEntries([...new Set(r.map((y) => y.jenis))].sort().map((j) => [j, r.filter((y) => y.jenis === j).reduce((a, y) => a + y.jumlah, 0)]));
    expect(per).toEqual({ bayar_supplier: 400000, biaya: 125000, kas_keluar_lain: 100000, pembelian_tunai: 30000,
      pengembalian: 20000, prive: 1000000 });
    expect([r.filter((y) => y.utang_supplier_lama).reduce((a, y) => a + y.jumlah, 0), r.filter((y) => y.retur_toqoo).reduce((a, y) => a + y.jumlah, 0)])
      .toEqual([100000, 20000]);
    // no deposit and no money in
    expect(r.some((y) => ["setor_bank", "kas_masuk_lain", "penjualan", "pelunasan_tempo"].includes(y.jenis))).toBe(false);
    // every laporan row is a Nilai row, the same columns but supplier_nama
    const l = await baris("VLaporanPengeluaran", "toko_id = $1", [CV]);
    for (const y of l) {
      const z = r.find((x) => x.mutasi_uang_id === y.mutasi_uang_id)!;
      expect(pilih(z, Object.keys(y))).toEqual(y);
    }
    jan = await baris("VLaporanPengeluaranNilai", "toko_id = $1 AND tanggal <= $2", [CV, JAN]);
  });

  it("3 February: the bank supplier payment reversed: −200,000 out that day; 5 January unchanged", async () => {
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, M.ps_bank!, pada("09:00", FEB));
    await aksiOk(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: M.ps_bank, alasan: "Salah transfer",
      persetujuan_id: s }, pada("09:00", FEB));
    const r = await baris("VLaporanPengeluaranNilai", "toko_id = $1 AND tanggal = $2", [CV, FEB]);
    expect(r.map((y) => pilih(y, ["tempat", "jenis", "jumlah", "supplier_nama"]))).toEqual([
      { tempat: "rekening", jenis: "bayar_supplier", jumlah: -200000, supplier_nama: "Toko Paku Uji" }]);
    expect(await baris("VLaporanPengeluaranNilai", "toko_id = $1 AND tanggal <= $2", [CV, JAN])).toEqual(jan);
    expect((await baris("VLaporanPengeluaran", "toko_id = $1 AND tanggal = $2", [CV, FEB])).length).toBe(0);
  });

  it("the two stores apart: a TOKO2 cash-out is under TOKO2 only", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 100000 }, pada("07:00", FEB));
    const id = (await aksiOk(k, PEMILIK, TOKO2, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 5000, catatan: "Parkir uji" }, pada("08:00", FEB)))
      .data.mutasi_uang.id;
    for (const v of ["VLaporanPengeluaran", "VLaporanPengeluaranNilai"]) {
      expect((await baris(v, "toko_id = $1", [TOKO2])).map((y) => [y.mutasi_uang_id, y.jumlah])).toEqual([[id, 5000]]);
      expect((await baris(v, "toko_id = $1", [CV])).some((y) => y.mutasi_uang_id === id)).toBe(false);
    }
    expect((await baris("VPiutangUmur", "toko_id = $1", [TOKO2])).length).toBe(0);
  });
});

describe("the writer role (SQL Connect's) reads every view", () => {
  it("each view's SQL runs as the writer: it calls only functions on the writer's allowlist (4.1)", async () => {
    const penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
    try {
      for (const v of ["VPiutangUmur", "VLaporanPengeluaran", "VLaporanPengeluaranNilai"]) {
        const r = await penulis.query(`SELECT count(*)::int AS n FROM (${sqlView(v)}) v WHERE toko_id = $1`, [CV]);
        expect([v, r.rows[0].n > 0]).toEqual([v, true]);
      }
    } finally {
      await penulis.end();
    }
  });
});
