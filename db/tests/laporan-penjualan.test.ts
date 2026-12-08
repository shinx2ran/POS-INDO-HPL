// Laporan penjualan (spec 8.4, phase R2 of docs/PLAN.md): the three views of schema.gql (VLaporanPenjualan,
// VPenjualanHarian, VPenjualanMargin; their SQL read from the file) on hand-worked notas of the CV: a cash sale, a
// tempo sale paid later, a Koreksi in the same month, Koreksi in the next month with koreksi_bulan_lalu_kurangi_ppn
// false and true, a cancelled nota, a sale below zero settled by a later purchase (HPP on the settlement's day) and a
// count's minus settled later (decision 241: selisih stok, not HPP); a past day's figures unchanged after the later
// events; the 4.7 HPP formula per day; and the two stores apart. Every name and figure here is invented.
//
// Tax (CV pkp from 2026-12-01, 12% on DPP 11/12, urutan_coretax, 3.2): a line of total T has
// HJ = bb(T·12·10000, 12·10000 + 11·1200), DPP = bb(HJ·11, 12), PPN = bb(DPP·1200, 10000), P = T − HJ − PPN:
//   T = 55,500  -> HJ 50,000,  DPP 45,833,  PPN 5,500,  P 0;
//   T = 111,000 -> HJ 100,000, DPP 91,667,  PPN 11,000, P 0;
//   T = 166,500 -> HJ 150,000, DPP 137,500, PPN 16,500, P 0.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SJ, TOKO2, type Jawaban, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { type NotaUji, muatanNota, simpanNota } from "./jual-bantu.ts";
import { SUP, barangBaru, beli, muatanBeli, siapkanBeli } from "./beli-bantu.ts";
import { WIB, buatTautanOk, kirimOk, mulaiOk, pada, setujui as setujuiOpname, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const JAN = "2027-01-05", JAN2 = "2027-01-20", FEB = "2027-02-03", MAR = "2027-03-03";
/** X: the item of the notas (55,500 per unit incl. PPN, cost 40,000); Y: sold below zero; Z: counted short. */
let X = { id: "", sj: "" };
let Y = { id: "", sj: "" };
let Z = { id: "", sj: "" };
const N: Record<string, J> = {};

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const sqlView = (nama: string) => new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
/** The rows of a view with tanggal as text and every bigint as a number. */
async function view(nama: string, where = "true", args: unknown[] = []): Promise<J[]> {
  const r = await k.query(`SELECT v.*, v.tanggal::text AS tanggal FROM (${sqlView(nama)}) v WHERE ${where}`, args);
  return r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([a, b]) =>
    [a, typeof b === "string" && /^-?\d+$/.test(b) && !["qty", "qty_dasar", "metode", "nomor"].includes(a) ? Number(b) : b])));
}
const jualRows = (nota: string) => view("VLaporanPenjualan", "nota_id = $1", [nota]);
const ANGKA = ["tanggal", "arah", "qty", "jumlah", "harga_jual", "dpp_nilai_lain", "ppn", "ppn_tidak_dikurangi", "pembulatan"] as const;
const pilih = (x: J, kunci: readonly string[]) => Object.fromEntries(kunci.map((a) => [a, x[a]]));
const HARIAN = ["metode", "masuk", "kembali", "jumlah", "pindahan", "pelunasan"] as const;
const urut = (r: J[]) => r.sort((a, b) => `${a.tanggal}${a.arah === "jual" ? 0 : 1}`.localeCompare(`${b.tanggal}${b.arah === "jual" ? 0 : 1}`));

const jual = async (b: { id: string; sj: string }, qty: string, tgl: string, jam: string, lain: Partial<NotaUji> = {}): Promise<J> => {
  const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty }], ...lain }, pada(jam, tgl));
  if (!j.ok) throw new Error(`simpan_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.nota;
};
async function setuju(jenis: string, nota: string, rincian: J, opsi: J): Promise<string> {
  const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: nota, alasan: "Salah ketik uji", rincian }, opsi);
  const id = m.data.permintaan_persetujuan.id as string;
  await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, opsi);
  return id;
}
const pengganti = (n: NotaUji, total: number): J => {
  const { versi: _v, pembayaran: _p, ...p } = muatanNota(n, total);
  return p;
};
/** A Koreksi as the device does it (the total from HARGA_BERUBAH, the approval, then koreksi_nota). */
async function koreksi(nota: string, n: NotaUji, selisih: J | null, opsi: J): Promise<J> {
  const t = await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: nota, alasan: "Uji", persetujuan_id: kunciBaru(),
    pengganti: pengganti(n, 1), selisih: null }, opsi);
  expect(t.kode, JSON.stringify(t)).toBe("HARGA_BERUBAH");
  const total = t.rincian.total as number;
  const id = await setuju("koreksi", nota, { pengganti: { total_tampil: total } }, opsi);
  const j: Jawaban = await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: nota, alasan: "Salah ketik uji", persetujuan_id: id,
    pengganti: pengganti(n, total), selisih }, opsi);
  if (!j.ok) throw new Error(`koreksi_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.nota_baru;
}
const x = (qty: string): NotaUji["baris"][number] => ({ barang_id: X.id, satuan_jual_id: X.sj, qty });

/** The 4.7 HPP of a day with decision 241, from the ledgers directly. */
const hppHari = async (toko: string, tanggal: string) => Number((await k.query(`SELECT
    (-coalesce((SELECT sum(nilai) FROM mutasi_stok WHERE toko_id = $1 AND tanggal = $2 AND baris_nota_id IS NOT NULL), 0)
     + coalesce((SELECT sum(p.nilai_hpp) FROM penyelesaian_stok p LEFT JOIN mutasi_stok m ON m.id = p.mutasi_stok_id
                  WHERE p.toko_id = $1 AND p.tanggal = $2
                    AND (p.jenis IN ('ongkir_susulan', 'balik_ongkir_susulan') OR m.baris_nota_id IS NOT NULL)), 0))::bigint AS h`,
[toko, tanggal])).rows[0].h);
/** Σ per day of a view's columns, for "a past day never changes". */
const perHari = async (nama: string, kolom: string[]) => (await k.query(`SELECT tanggal::text AS t, ${kolom.map((c) => `sum(${c})::bigint AS ${c}`).join(", ")}
  FROM (${sqlView(nama)}) v WHERE toko_id = $1 GROUP BY tanggal ORDER BY tanggal`, [CV])).rows;

beforeAll(async () => {
  db = await isiUji("laporan_penjualan");
  k = db.klien;
  await siapkanBeli(k);
  X = await barangBaru(k, CV, { harga: 55500 });
  Y = await barangBaru(k, CV, { harga: 55500 });
  Z = await barangBaru(k, CV, { harga: 55500 });
  for (const [b, qty, harga, jam] of [[X, "20", 40000, "07:10"], [Y, "1", 40000, "07:11"], [Z, "2", 10000, "07:12"]] as const) {
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, b.id, b.sj, qty, harga, { tanggal_nota: JAN, tanggal_terima: JAN }), pada(jam, JAN));
    expect(j.ok, JSON.stringify(j)).toBe(true);
  }
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, pada("07:00", JAN));
});
afterAll(async () => {
  await db?.tutup();
});

describe("January: the notas on their own day", () => {
  it("a cash sale of 2 × 55,500: one '+' row (111,000 = HJ 100,000 + PPN 11,000); HPP 2 × 40,000, margin 20,000", async () => {
    N.tunai = await jual(X, "2", JAN, "10:00");
    const r = await jualRows(N.tunai.id);
    expect(r.map((y) => pilih(y, ANGKA))).toEqual([{ tanggal: JAN, arah: "jual", qty: "2.000", jumlah: 111000, harga_jual: 100000,
      dpp_nilai_lain: 91667, ppn: 11000, ppn_tidak_dikurangi: 0, pembulatan: 0 }]);
    expect(r[0]).toMatchObject({ status: "aktif", metode: "tunai", kasir_uid: KASIR, jenis_baris: "barang", barang_id: X.id, kategori: "Uji",
      toko_id: CV, tanggal_nota: expect.anything(), diakhiri_oleh: null });
    const m = await view("VPenjualanMargin", "nota_id = $1", [N.tunai.id]);
    expect(m.map((y) => pilih(y, ["tanggal", "arah", "qty_dasar", "harga_jual", "hpp", "margin", "selisih_stok"]))).toEqual([
      { tanggal: JAN, arah: "jual", qty_dasar: "2.000", harga_jual: 100000, hpp: 80000, margin: 20000, selisih_stok: 0 }]);
  });

  it("a tempo sale of 55,500 to the customer, paid by transfer on 20 January: the sale on 5 January, the money on the 20th", async () => {
    N.tempo = await jual(X, "1", JAN, "10:30", { pelanggan_id: PLG1, bayar: "tempo" });
    expect((await jualRows(N.tempo.id)).map((y) => pilih(y, [...ANGKA, "metode", "pelanggan_id"]))).toEqual([{ tanggal: JAN, arah: "jual",
      qty: "1.000", jumlah: 55500, harga_jual: 50000, dpp_nilai_lain: 45833, ppn: 5500, ppn_tidak_dikurangi: 0, pembulatan: 0, metode: "tempo",
      pelanggan_id: PLG1 }]);
    await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: N.tempo.id, metode: "transfer", jumlah: 55500,
      referensi: "TRF-UJI-TEMPO" }, pada("09:00", JAN2));
    expect((await view("VPenjualanHarian", "toko_id = $1 AND tanggal = $2", [CV, JAN2])).map((y) => pilih(y, ["metode", "masuk", "kembali",
      "jumlah", "pindahan", "pelunasan"]))).toEqual([{ metode: "transfer", masuk: 0, kembali: 0, jumlah: 0, pindahan: 0, pelunasan: 55500 }]);
    // the sale itself is unchanged by the payment
    expect((await jualRows(N.tempo.id)).length).toBe(1);
  });

  it("notas for the later events, and Y sold below zero: 3 out of 1 in stock, 2 open at the provisional 40,000", async () => {
    N.sama = await jual(X, "2", JAN, "11:00");                                      // corrected on 20 January
    N.depan = await jual(X, "1", JAN, "11:30");                                     // corrected in February, setting false
    N.minus = await jual(Y, "3", JAN, "12:00");
    const m = await view("VPenjualanMargin", "nota_id = $1", [N.minus.id]);
    // 1 from the layer at 40,000 and 2 open at 40,000: HPP 120,000 against HJ 150,000 (T 166,500)
    expect(m.map((y) => pilih(y, ["tanggal", "arah", "harga_jual", "hpp", "margin"]))).toEqual([
      { tanggal: JAN, arah: "jual", harga_jual: 150000, hpp: 120000, margin: 30000 }]);
  });

  it("Z counted 0 at 10:00 (system 2), its 2 sold at 13:00, the count approved at 14:00: the −2 is an open movement", async () => {
    const op = await mulaiOk(k, CV, { area: ["Gudang"], judul: "Opname Januari Uji" }, pada("08:00", JAN));
    const l = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Dedi Uji" }, pada("08:01", JAN));
    await kirimOk(k, CV, l, [{ barang_id: Z.id, satuan_jual_id: Z.sj, qty: "0", area: "Gudang", diketik_pada: WIB("10:00", JAN) }], pada("10:01", JAN));
    N.z = await jual(Z, "2", JAN, "13:00");
    expect((await tutup(k, CV, op, pada("13:30", JAN))).ok).toBe(true);
    const j = await setujuiOpname(k, CV, op, pada("14:00", JAN));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const r = await k.query("SELECT jenis, qty::text, terbuka, baris_nota_id FROM mutasi_stok WHERE barang_id = $1 AND jenis = 'opname'", [Z.id]);
    expect(r.rows).toEqual([{ jenis: "opname", qty: "-2.000", terbuka: true, baris_nota_id: null }]);
  });

  it("January 5 per method: tunai 111,000 + 111,000 + 55,500 + 166,500 + 111,000 = 555,000; tempo 55,500", async () => {
    const h = await view("VPenjualanHarian", "toko_id = $1 AND tanggal = $2", [CV, JAN]);
    expect(h.map((y) => pilih(y, HARIAN)).sort((a, b) => a.metode.localeCompare(b.metode))).toEqual([
      { metode: "tempo", masuk: 55500, kembali: 0, jumlah: 55500, pindahan: 0, pelunasan: 0 },
      { metode: "tunai", masuk: 555000, kembali: 0, jumlah: 555000, pindahan: 0, pelunasan: 0 }]);
  });
});

describe("later events: a past day never changes", () => {
  let janPenjualan: J[] = [];
  let janMargin: J[] = [];
  let janHarian: J[] = [];
  beforeAll(async () => {
    janPenjualan = (await perHari("VLaporanPenjualan", ["jumlah", "harga_jual", "ppn", "ppn_tidak_dikurangi"])).filter((y) => y.t <= JAN2);
    janMargin = (await perHari("VPenjualanMargin", ["harga_jual", "hpp", "margin", "selisih_stok"])).filter((y) => y.t <= JAN2);
    janHarian = (await perHari("VPenjualanHarian", ["masuk", "kembali", "jumlah", "pindahan", "pelunasan"])).filter((y) => y.t <= JAN2);
  });

  it("a Koreksi on 20 January of a 5 January nota (2 -> 1, 55,500 back by transfer): the '−' row on the 20th with its PPN", async () => {
    const baru = await koreksi(N.sama.id, { baris: [x("1")] }, { metode: "transfer" }, pada("10:00", JAN2));
    const r = urut(await jualRows(N.sama.id));
    expect(r.map((y) => pilih(y, ANGKA))).toEqual([
      { tanggal: JAN, arah: "jual", qty: "2.000", jumlah: 111000, harga_jual: 100000, dpp_nilai_lain: 91667, ppn: 11000, ppn_tidak_dikurangi: 0, pembulatan: 0 },
      { tanggal: JAN2, arah: "balik", qty: "-2.000", jumlah: -111000, harga_jual: -100000, dpp_nilai_lain: -91667, ppn: -11000,
        ppn_tidak_dikurangi: 0, pembulatan: 0 }]);
    expect(r.every((y) => y.status === "diganti")).toBe(true);
    expect(r[1]!.diakhiri_oleh).toBe(KASIR);
    expect((await jualRows(baru.id)).map((y) => pilih(y, [...ANGKA, "metode"]))).toEqual([{ tanggal: JAN2, arah: "jual", qty: "1.000",
      jumlah: 55500, harga_jual: 50000, dpp_nilai_lain: 45833, ppn: 5500, ppn_tidak_dikurangi: 0, pembulatan: 0, metode: "pindahan" }]);
    // the money: 55,500 carried to the replacement (pindahan: information only, no money in), 55,500 back by
    // transfer; the tempo payment stays (decision 262)
    expect((await view("VPenjualanHarian", "toko_id = $1 AND tanggal = $2", [CV, JAN2])).map((y) => pilih(y, HARIAN))
      .sort((a, b) => a.metode.localeCompare(b.metode))).toEqual([
      { metode: "pindahan", masuk: 0, kembali: 0, jumlah: 0, pindahan: 55500, pelunasan: 0 },
      { metode: "transfer", masuk: 0, kembali: 55500, jumlah: -55500, pindahan: 0, pelunasan: 55500 }]);
    // HPP: −80,000 back into the layer on the 20th, the replacement +40,000
    const m = [...await view("VPenjualanMargin", "nota_id = $1", [N.sama.id]), ...await view("VPenjualanMargin", "nota_id = $1", [baru.id])];
    expect(m.map((y) => pilih(y, ["tanggal", "arah", "harga_jual", "hpp", "margin"]))).toEqual(expect.arrayContaining([
      { tanggal: JAN, arah: "jual", harga_jual: 100000, hpp: 80000, margin: 20000 },
      { tanggal: JAN2, arah: "balik", harga_jual: -100000, hpp: -80000, margin: -20000 },
      { tanggal: JAN2, arah: "jual", harga_jual: 50000, hpp: 40000, margin: 10000 }]));
    expect(m.length).toBe(3);
  });

  it("a Koreksi in February of a January nota with the setting false (1 -> 2, 55,500 more by transfer): ppn 0, 5,500 not reduced", async () => {
    const baru = await koreksi(N.depan.id, { baris: [x("2")] }, { metode: "transfer" }, pada("10:00", FEB));
    const r = urut(await jualRows(N.depan.id));
    expect(r.map((y) => pilih(y, ANGKA))).toEqual([
      { tanggal: JAN, arah: "jual", qty: "1.000", jumlah: 55500, harga_jual: 50000, dpp_nilai_lain: 45833, ppn: 5500, ppn_tidak_dikurangi: 0, pembulatan: 0 },
      { tanggal: FEB, arah: "balik", qty: "-1.000", jumlah: -55500, harga_jual: -50000, dpp_nilai_lain: -45833, ppn: 0,
        ppn_tidak_dikurangi: -5500, pembulatan: 0 }]);
    expect((await jualRows(baru.id)).map((y) => pilih(y, [...ANGKA, "metode"]))).toEqual([{ tanggal: FEB, arah: "jual", qty: "2.000",
      jumlah: 111000, harga_jual: 100000, dpp_nilai_lain: 91667, ppn: 11000, ppn_tidak_dikurangi: 0, pembulatan: 0, metode: "pindahan,transfer" }]);
  });

  it("the setting true from 1 March: a Koreksi in March of a February nota reduces the PPN on its '−' row", async () => {
    await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-03-01", pkp: true,
      koreksi_bulan_lalu_kurangi_ppn: true }, pada("09:00", FEB));
    N.maret = await jual(X, "1", FEB, "11:00", { bayar: "transfer" });
    await koreksi(N.maret.id, { baris: [x("2")] }, { metode: "transfer" }, pada("10:00", MAR));
    expect(urut(await jualRows(N.maret.id)).map((y) => pilih(y, ANGKA))).toEqual([
      { tanggal: FEB, arah: "jual", qty: "1.000", jumlah: 55500, harga_jual: 50000, dpp_nilai_lain: 45833, ppn: 5500, ppn_tidak_dikurangi: 0, pembulatan: 0 },
      { tanggal: MAR, arah: "balik", qty: "-1.000", jumlah: -55500, harga_jual: -50000, dpp_nilai_lain: -45833, ppn: -5500,
        ppn_tidak_dikurangi: 0, pembulatan: 0 }]);
    // the February Koreksi of a January nota keeps its display: the row in force on its own date (February) is false
    expect((await jualRows(N.depan.id)).find((y) => y.arah === "balik")).toMatchObject({ ppn: 0, ppn_tidak_dikurangi: -5500 });
  });

  it("a nota cancelled the same day (55,500 back by transfer): '+' and '−' on 3 February, status dibatalkan, HPP back", async () => {
    N.batal = await jual(X, "1", FEB, "12:00", { bayar: "transfer" });
    const id = await setuju("batalkan", N.batal.id, {}, pada("12:10", FEB));
    await aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: N.batal.id, alasan: "Pembeli batal", persetujuan_id: id,
      pengembalian: { metode: "transfer" } }, pada("12:10", FEB));
    const r = urut(await jualRows(N.batal.id));
    expect(r.map((y) => [y.tanggal, y.arah, y.jumlah, y.ppn, y.status])).toEqual([[FEB, "jual", 55500, 5500, "dibatalkan"],
      [FEB, "balik", -55500, -5500, "dibatalkan"]]);
    expect((await view("VPenjualanMargin", "nota_id = $1", [N.batal.id])).map((y) => [y.arah, y.harga_jual, y.hpp, y.margin]).sort())
      .toEqual([["balik", -50000, -40000, -10000], ["jual", 50000, 40000, 10000]]);
  });

  it("3 February per method: pindahan 55,500 apart; transfer 55,500 (Koreksi) + 55,500 + 55,500 in, 55,500 back", async () => {
    const h = await view("VPenjualanHarian", "toko_id = $1 AND tanggal = $2", [CV, FEB]);
    expect(h.map((y) => pilih(y, HARIAN)).sort((a, b) => a.metode.localeCompare(b.metode))).toEqual([
      { metode: "pindahan", masuk: 0, kembali: 0, jumlah: 0, pindahan: 55500, pelunasan: 0 },
      { metode: "transfer", masuk: 166500, kembali: 55500, jumlah: 111000, pindahan: 0, pelunasan: 0 }]);
  });

  it("Y's 2 open settled by a purchase @45,000 on 3 February: 'penyesuaian_hpp' 2 × 5,000 = 10,000 on that day", async () => {
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, Y.id, Y.sj, "5", 45000, { tanggal_nota: FEB, tanggal_terima: FEB }), pada("13:00", FEB));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await view("VPenjualanMargin", "barang_id = $1 AND nota_id IS NULL", [Y.id])).map((y) => pilih(y, ["tanggal", "arah", "hpp",
      "margin", "selisih_stok"]))).toEqual([{ tanggal: FEB, arah: "penyesuaian_hpp", hpp: 10000, margin: -10000, selisih_stok: 0 }]);
  });

  it("Z's open count minus settled by a purchase @12,000 on 3 February: selisih_stok 2 × 2,000 = 4,000, no HPP (decision 241)", async () => {
    const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, Z.id, Z.sj, "5", 12000, { tanggal_nota: FEB, tanggal_terima: FEB }), pada("13:10", FEB));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await view("VPenjualanMargin", "barang_id = $1 AND nota_id IS NULL", [Z.id])).map((y) => pilih(y, ["tanggal", "arah", "hpp",
      "margin", "selisih_stok"]))).toEqual([{ tanggal: FEB, arah: "selisih_stok", hpp: 0, margin: 0, selisih_stok: 4000 }]);
    // Z's sale itself: 2 from the layer at 10,000
    expect((await view("VPenjualanMargin", "nota_id = $1", [N.z.id])).map((y) => [y.tanggal, y.hpp])).toEqual([[JAN, 20000]]);
  });

  it("5 January, summed in all three views, is what it was before the Koreksi, the cancellation and the settlements", async () => {
    // the 20th gained the same-month Koreksi in this describe; the 5th is untouched in every view
    for (const [v, kol, awal] of [["VLaporanPenjualan", ["jumlah", "harga_jual", "ppn", "ppn_tidak_dikurangi"], janPenjualan],
      ["VPenjualanMargin", ["harga_jual", "hpp", "margin", "selisih_stok"], janMargin],
      ["VPenjualanHarian", ["masuk", "kembali", "jumlah", "pindahan", "pelunasan"], janHarian]] as const) {
      const sekarang = (await perHari(v, [...kol])).find((y) => y.t === JAN);
      expect([v, sekarang]).toEqual([v, (awal as J[]).find((y) => y.t === JAN)]);
    }
  });
});

describe("tempo is credit: an ended tempo nota takes its credit back on the day it ends (decision 262)", () => {
  // Four tempo notas of 55,500 to the customer on 9 March; on the 10th each one ends:
  //   T1 Koreksi to the same 1 unit (nothing paid: replacement tempo 55,500);
  //   T2 cancelled (nothing paid, nothing back);
  //   T3 20,000 paid by transfer on the 9th, Koreksi to the same 1 unit on the 10th (pindahan 20,000 + tempo 35,500);
  //   T4 10,000 paid by transfer on the 9th, cancelled on the 10th with the 10,000 back by transfer.
  // 9 March: tempo masuk 4 × 55,500 = 222,000; transfer pelunasan 30,000 (not in jumlah).
  // 10 March: tempo masuk 55,500 + 35,500 = 91,000, kembali 4 × 55,500 = 222,000 (each ended nota's tempo pada_nota
  //   row, the whole 55,500 also for T3 and T4: the paid part is in pelunasan and pindahan / pengembalian), jumlah
  //   −131,000; transfer kembali 10,000, jumlah −10,000; pindahan 20,000 apart, masuk = kembali = jumlah = 0.
  // Over both days tempo jumlah = 222,000 − 131,000 = 91,000 = the tempo pada_nota rows of the two living replacements.
  const MAR9 = "2027-03-09", MAR10 = "2027-03-10";
  const T: Record<string, J> = {};
  let mar9: J[] = [];
  const hari = async (tgl: string) => (await view("VPenjualanHarian", "toko_id = $1 AND tanggal = $2", [CV, tgl])).map((y) => pilih(y, HARIAN))
    .sort((a, b) => a.metode.localeCompare(b.metode));
  async function batal(nota: string, pengembalian: J | null, opsi: J) {
    const id = await setuju("batalkan", nota, {}, opsi);
    await aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: nota, alasan: "Pembeli batal", persetujuan_id: id, pengembalian }, opsi);
  }

  beforeAll(async () => {
    for (const [n, jam] of [["t1", "09:00"], ["t2", "09:05"], ["t3", "09:10"], ["t4", "09:15"]] as const) {
      T[n] = await jual(X, "1", MAR9, jam, { pelanggan_id: PLG1, bayar: "tempo" });
    }
    for (const [n, jumlah, jam] of [["t3", 20000, "15:00"], ["t4", 10000, "15:05"]] as const) {
      await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: T[n]!.id, metode: "transfer", jumlah,
        referensi: `TRF-UJI-${n}` }, pada(jam, MAR9));
    }
    mar9 = await hari(MAR9);
  });

  it("9 March: four tempo sales are 222,000 of credit; the 30,000 paid on them is pelunasan, not in jumlah", () => {
    expect(mar9).toEqual([
      { metode: "tempo", masuk: 222000, kembali: 0, jumlah: 222000, pindahan: 0, pelunasan: 0 },
      { metode: "transfer", masuk: 0, kembali: 0, jumlah: 0, pindahan: 0, pelunasan: 30000 }]);
  });

  it("Koreksi of an unpaid tempo nota: its 55,500 of credit back on the 10th, the replacement's 55,500 new credit", async () => {
    const baru = await koreksi(T.t1!.id, { pelanggan_id: PLG1, baris: [x("1")] }, { metode: "tempo" }, pada("10:00", MAR10));
    expect(await hari(MAR10)).toEqual([{ metode: "tempo", masuk: 55500, kembali: 55500, jumlah: 0, pindahan: 0, pelunasan: 0 }]);
    expect((await k.query(`SELECT jenis, metode, jumlah::int AS j FROM pembayaran WHERE nota_id = $1`, [baru.id])).rows)
      .toEqual([{ jenis: "pada_nota", metode: "tempo", j: 55500 }]);
  });

  it("Batalkan of an unpaid tempo nota: nothing back in money, its 55,500 of credit back on the tempo row", async () => {
    await batal(T.t2!.id, null, pada("10:10", MAR10));
    expect(await hari(MAR10)).toEqual([{ metode: "tempo", masuk: 55500, kembali: 111000, jumlah: -55500, pindahan: 0, pelunasan: 0 }]);
  });

  it("a partly paid tempo nota: Koreksi reverses its tempo pada_nota row (55,500), not the 20,000 paid; Batalkan likewise", async () => {
    const baru = await koreksi(T.t3!.id, { pelanggan_id: PLG1, baris: [x("1")] }, { metode: "tempo" }, pada("10:20", MAR10));
    expect((await k.query(`SELECT jenis, metode, jumlah::int AS j FROM pembayaran WHERE nota_id = $1 ORDER BY jenis`, [baru.id])).rows)
      .toEqual([{ jenis: "pada_nota", metode: "tempo", j: 35500 }, { jenis: "pindahan", metode: "pindahan", j: 20000 }]);
    await batal(T.t4!.id, { metode: "transfer", referensi: "TRF-UJI-BALIK" }, pada("10:30", MAR10));
    expect(await hari(MAR10)).toEqual([
      { metode: "pindahan", masuk: 0, kembali: 0, jumlah: 0, pindahan: 20000, pelunasan: 0 },
      { metode: "tempo", masuk: 91000, kembali: 222000, jumlah: -131000, pindahan: 0, pelunasan: 0 },
      { metode: "transfer", masuk: 0, kembali: 10000, jumlah: -10000, pindahan: 0, pelunasan: 0 }]);
  });

  it("9 March is unchanged by the 10th; over both days tempo jumlah is the credit of the living replacements (91,000)", async () => {
    expect(await hari(MAR9)).toEqual(mar9);
    const t = (await view("VPenjualanHarian", "toko_id = $1 AND tanggal BETWEEN $2 AND $3 AND metode = 'tempo'", [CV, MAR9, MAR10]))
      .reduce((a, y) => a + y.jumlah, 0);
    expect(t).toBe(91000);
  });
});

describe("totals", () => {
  it("every day's Σ hpp of VPenjualanMargin is the 4.7 HPP of the day (decision 241)", async () => {
    const r = await perHari("VPenjualanMargin", ["hpp"]);
    expect(r.length).toBeGreaterThan(2);
    for (const y of r) expect([y.t, Number(y.hpp)]).toEqual([y.t, await hppHari(CV, y.t)]);
  });

  it("every row: harga_jual + ppn + ppn_tidak_dikurangi + pembulatan = jumlah; a day's tunai and transfer equal the pembayaran rows", async () => {
    for (const y of await view("VLaporanPenjualan")) {
      expect([y.baris_nota_id, y.arah, y.harga_jual + y.ppn + y.ppn_tidak_dikurangi + y.pembulatan]).toEqual([y.baris_nota_id, y.arah, y.jumlah]);
    }
    // expected per store, day and method from the ledgers (decision 262): masuk = pada_nota, kembali = pengembalian,
    // pindahan and pelunasan apart; an ended nota's tempo pada_nota rows are kembali on the tempo row of its end date
    const harap = new Map<string, J>();
    const tambah = (toko: string, t: string, metode: string, kolom: string, j: number) => {
      const kunci = `${toko}|${t}|${metode}`;
      const y = harap.get(kunci) ?? { metode, masuk: 0, kembali: 0, jumlah: 0, pindahan: 0, pelunasan: 0 };
      y[kolom] += j;
      if (kolom === "masuk") y.jumlah += j;
      if (kolom === "kembali") y.jumlah -= j;
      harap.set(kunci, y);
    };
    const KOLOM: Record<string, string> = { pada_nota: "masuk", pengembalian: "kembali", pindahan: "pindahan", pelunasan: "pelunasan" };
    for (const b of (await k.query(`SELECT toko_id, tanggal::text AS t, jenis, metode, jumlah::int AS j FROM pembayaran`)).rows) {
      tambah(b.toko_id, b.t, b.metode, KOLOM[b.jenis]!, b.j);
    }
    const akhir = (await k.query(`SELECT k.toko_id, k.tanggal::text AS t, b.jumlah::int AS j FROM kejadian_nota k
        JOIN pembayaran b ON b.nota_id = k.nota_akhir AND b.jenis = 'pada_nota' AND b.metode = 'tempo'`)).rows;
    expect(akhir.length).toBeGreaterThan(3);
    for (const y of akhir) tambah(y.toko_id, y.t, "tempo", "kembali", y.j);
    const h = await view("VPenjualanHarian");
    expect(h.length).toBe(harap.size);
    for (const [kunci, y] of harap) {
      const [toko, t] = kunci.split("|");
      expect([kunci, h.map((z) => z.toko_id === toko && z.tanggal === t && z.metode === y.metode ? pilih(z, HARIAN) : null).find(Boolean)])
        .toEqual([kunci, y]);
    }
    // a pindahan row is never money in; over all days a store's tempo jumlah is the credit on its living notas
    for (const y of h.filter((z) => z.metode === "pindahan")) expect([y.masuk, y.kembali, y.jumlah]).toEqual([0, 0, 0]);
    const hidup = (await k.query(`SELECT b.toko_id, sum(b.jumlah)::int AS j FROM pembayaran b WHERE b.jenis = 'pada_nota' AND b.metode = 'tempo'
        AND NOT EXISTS (SELECT 1 FROM kejadian_nota k WHERE k.nota_akhir = b.nota_id) GROUP BY 1`)).rows;
    for (const y of hidup) {
      expect(h.filter((z) => z.toko_id === y.toko_id && z.metode === "tempo").reduce((a, z) => a + z.jumlah, 0)).toBe(y.j);
    }
  });
});

describe("the two stores apart", () => {
  it("a TOKO2 sale (non-PKP, 250,000) is under TOKO2 only, with no PPN; the CV's rows hold only CV notas", async () => {
    const j = await simpanNota(k, PEMILIK, TOKO2, { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }], bayar: "transfer" },
      pada("10:00", FEB));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const t2 = await view("VLaporanPenjualan", "toko_id = $1", [TOKO2]);
    expect(t2.map((y) => pilih(y, ["tanggal", "arah", "jumlah", "harga_jual", "ppn", "barang_id"]))).toEqual([
      { tanggal: FEB, arah: "jual", jumlah: 250000, harga_jual: 250000, ppn: 0, barang_id: BRG.cat }]);
    expect((await view("VPenjualanHarian", "toko_id = $1", [TOKO2])).map((y) => [y.tanggal, y.metode, y.jumlah])).toEqual([[FEB, "transfer", 250000]]);
    // cat cost 200,000 (opening stock): margin 50,000
    expect((await view("VPenjualanMargin", "toko_id = $1", [TOKO2])).map((y) => [y.arah, y.hpp, y.margin])).toEqual([["jual", 200000, 50000]]);
    const notaToko = new Map((await k.query("SELECT id, toko_id FROM nota")).rows.map((y) => [y.id, y.toko_id]));
    const barangToko = new Map((await k.query("SELECT id, toko_id FROM barang")).rows.map((y) => [y.id, y.toko_id]));
    for (const v of ["VLaporanPenjualan", "VPenjualanMargin"]) {
      for (const y of await view(v)) {
        if (y.nota_id) expect([v, y.nota_id, y.toko_id]).toEqual([v, y.nota_id, notaToko.get(y.nota_id)]);
        if (y.barang_id) expect([v, y.barang_id, y.toko_id]).toEqual([v, y.barang_id, barangToko.get(y.barang_id)]);
      }
    }
    expect((await view("VPenjualanMargin", "toko_id = $1", [CV])).some((y) => y.barang_id === BRG.cat)).toBe(false);
  });
});

describe("the writer role (SQL Connect's) reads every view", () => {
  it("each view's SQL runs as the writer: it calls only functions on the writer's allowlist (4.1)", async () => {
    const penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
    try {
      for (const v of ["VLaporanPenjualan", "VPenjualanHarian", "VPenjualanMargin"]) {
        const r = await penulis.query(`SELECT count(*)::int AS n FROM (${sqlView(v)}) v WHERE toko_id = $1`, [CV]);
        expect([v, r.rows[0].n > 0]).toEqual([v, true]);
      }
    } finally {
      await penulis.end();
    }
  });
});
