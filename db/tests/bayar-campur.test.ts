// [rev 3.17] (decision 287) One nota paid part in cash and the rest by transfer, while the store's
// bayar_campur_boleh is on (simpan_toko, pemilik). simpan_nota writes one pembayaran row per part and one
// mutasi_uang row per part: the cash part into the open drawer ('laci'), the transfer part into the account
// ('rekening'). Tax, totals, stock and FIFO cost are those of the same nota paid in one method. Refusals,
// replay, Batalkan and Koreksi of such a nota, and the reads that sum by method. Every name here is invented.
//
// Worked example (CV, PKP from 2026-12-01: PPN 12 % on DPP 11/12, eceran PPN on the total, urutan_coretax):
//   5 lembar Triplek Uji at 120,000 + 2.5 m Kabel Uji at 9,000 -> total T = 622,500
//   HJ  = bb(622,500 * 12 * 10000, 12 * 10000 + 11 * 1200) = 560,811
//   DPP = bb(560,811 * 11, 12) = 514,077;  PPN = bb(514,077 * 1200, 10000) = 61,689;  pembulatan = T - HJ - PPN = 0
//   paid: tunai 222,500 (uang_diterima 222,500, kembalian 0) + transfer 400,000 (referensi TRF-UJI-01)
//   drawer: modal 300,000 + 222,500 = 522,500 expected at closing; the account + 400,000.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hitungNota } from "../../packages/hitung/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SJ, TOKO2, W1, type Jawaban, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const o1 = { waktu: W1 };
/** 2027-01-07 10:00 WIB: a day of its own for the worked example's drawer and the reports */
const W3 = "2027-01-07T03:00:00.000Z";
const o3 = { waktu: W3 };
let SESI = "";

const trip = (qty: string) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty });
const kabel = (qty: string) => ({ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty });
const TOTAL = 622500, TUNAI = 222500, TRANSFER = 400000;
/** The worked example's nota: tunai part `tunai`, the rest by transfer. */
const campur = (tunai = TUNAI, transfer = TOTAL - tunai, ref: string | null = "TRF-UJI-01"): NotaUji => ({
  baris: [trip("5"), kabel("2.5")], total_tampil: tunai + transfer,
  bayar: [{ metode: "tunai", jumlah: tunai, uang_diterima: tunai }, { metode: "transfer", jumlah: transfer, referensi: ref }],
});

beforeAll(async () => {
  db = await isiUji("bayar_campur");
  k = db.klien;
  await isiStok(k, CV, BRG.trip, "40", 80000);
  await isiStok(k, CV, BRG.trip, "40", 82000, "2026-11-26T03:00:00.000Z");
  await isiStok(k, CV, BRG.kabel, "500", 5000);
  await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, bayar_campur_boleh: true }, o1);
  SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, o1)).data.sesi_kas.id;
});
afterAll(async () => {
  await db?.tutup();
});

const jual = async (n: NotaUji, opsi: J = o1): Promise<J> => {
  const j = await simpanNota(k, KASIR, CV, n, opsi);
  if (!j.ok) throw new Error(`simpan_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.nota;
};
/** The expected cash of a session: modal_awal + Σ its 'laci' rows (2.3.22). */
const laci = async (sesi = SESI) => Number((await k.query(`SELECT s.modal_awal + coalesce(sum(u.jumlah), 0) AS j FROM sesi_kas s
  LEFT JOIN mutasi_uang u ON u.sesi_kas_id = s.id AND u.tempat = 'laci' WHERE s.id = $1 GROUP BY s.id`, [sesi])).rows[0].j);
/** Σ of the store's 'rekening' rows. */
const rekening = async () => Number((await k.query("SELECT coalesce(sum(jumlah), 0) AS j FROM mutasi_uang WHERE toko_id = $1 AND tempat = 'rekening'",
  [CV])).rows[0].j);
const bayarDb = async (nota: string) => (await k.query(`SELECT id, jenis, metode, jumlah::int, uang_diterima::int, kembalian::int, referensi,
  sesi_kas_id FROM pembayaran WHERE nota_id = $1 ORDER BY jenis, metode, jumlah`, [nota])).rows;
const uangDb = async (nota: string) => (await k.query(`SELECT tempat, sesi_kas_id, jenis, jumlah::int, pembayaran_id FROM mutasi_uang
  WHERE nota_id = $1 ORDER BY tempat, jenis, jumlah`, [nota])).rows;
const dibayar = async (id: string) => Number((await k.query("SELECT _dibayar($1) AS d", [id])).rows[0].d);
const stokNota = async (nota: string) => (await k.query(`SELECT barang_id, qty::numeric(14,3)::text AS qty, biaya_satuan::int, nilai::int,
  terbuka FROM mutasi_stok WHERE nota_id = $1 ORDER BY barang_id, biaya_satuan`, [nota])).rows;
/** The rows the refusals must leave alone. */
const jejak = async () => [await hitungBaris(k, "nota"), await hitungBaris(k, "pembayaran"), await hitungBaris(k, "mutasi_uang"),
  await hitungBaris(k, "mutasi_stok")];

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const sqlView = (nama: string) => new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
const view = async (nama: string, where: string, args: unknown[]) =>
  (await k.query(`SELECT v.* FROM (${sqlView(nama)}) v WHERE ${where}`, args)).rows;

/** An approval of `jenis` for a nota, asked by the kasir and decided by the owner (the server path). */
async function setujui(jenis: string, notaId: string, rincian: J = {}): Promise<string> {
  const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: notaId, alasan: "Uji campur", rincian }, o1);
  const id = m.data.permintaan_persetujuan.id as string;
  await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o1);
  return id;
}
const pengganti = (n: NotaUji, total: number): J => {
  const { versi: _v, pembayaran: _p, ...p } = muatanNota(n, total);
  return p;
};
async function koreksi(notaId: string, n: NotaUji, selisih: J | null): Promise<Jawaban> {
  const t = await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Uji", persetujuan_id: kunciBaru(),
    pengganti: pengganti(n, 1), selisih: null }, o1);
  expect(t.kode).toBe("HARGA_BERUBAH");
  const total = t.rincian.total as number;
  const id = await setujui("koreksi", notaId, { pengganti: { total_tampil: total } });
  return aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Salah hitung uji", persetujuan_id: id,
    pengganti: pengganti(n, total), selisih }, o1);
}
async function batalkan(notaId: string, pengembalian: J | null): Promise<Jawaban> {
  const id = await setujui("batalkan", notaId);
  return aksi(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: notaId, alasan: "Batal uji", persetujuan_id: id, pengembalian }, o1);
}

describe("simpan_nota: tunai + transfer on one nota (decision 287)", () => {
  let N: J;
  const KUNCI = kunciBaru();
  let laciAwal = 0, rekeningAwal = 0;

  it("saves the worked example: two rows of exact amounts; cash data only on the cash row, the reference only on the transfer row", async () => {
    laciAwal = await laci();
    rekeningAwal = await rekening();
    expect(laciAwal).toBe(300000);
    const j = await simpanNota(k, KASIR, CV, campur(), { ...o1, kunci: KUNCI });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    N = j.data.nota;
    expect(N).toMatchObject({ total: TOTAL, harga_jual: 560811, dpp_nilai_lain: 514077, ppn: 61689, pembulatan: 0, jatuh_tempo: null });
    // the answer (5.4) carries both rows
    expect(N.pembayaran.map((p: J) => [p.metode, p.jumlah, p.uang_diterima, p.kembalian, p.referensi]).sort()).toEqual([
      ["transfer", TRANSFER, null, null, "TRF-UJI-01"], ["tunai", TUNAI, TUNAI, 0, null]]);
    const b = await bayarDb(N.id);
    expect(b.map(({ id: _i, ...x }) => x)).toEqual([
      { jenis: "pada_nota", metode: "transfer", jumlah: TRANSFER, uang_diterima: null, kembalian: null, referensi: "TRF-UJI-01", sesi_kas_id: null },
      { jenis: "pada_nota", metode: "tunai", jumlah: TUNAI, uang_diterima: TUNAI, kembalian: 0, referensi: null, sesi_kas_id: SESI },
    ]);
    expect(b.reduce((a, x) => a + x.jumlah, 0)).toBe(N.total);
    expect(await dibayar(N.id)).toBe(TOTAL);
    // the audit row lists both methods
    const a = await k.query("SELECT sesudah FROM log_audit WHERE tabel = 'nota' AND rekaman_id = $1", [N.id]);
    expect(a.rows[0].sesudah.metode).toEqual(["tunai", "transfer"]);
  });

  it("money: the cash part into this session's drawer, the transfer part into the account; expected cash rises by the cash part only", async () => {
    const b = await bayarDb(N.id);
    const id = (m: string) => b.find((x) => x.metode === m)!.id;
    expect(await uangDb(N.id)).toEqual([
      { tempat: "laci", sesi_kas_id: SESI, jenis: "penjualan", jumlah: TUNAI, pembayaran_id: id("tunai") },
      { tempat: "rekening", sesi_kas_id: null, jenis: "penjualan", jumlah: TRANSFER, pembayaran_id: id("transfer") },
    ]);
    expect(await laci()).toBe(laciAwal + TUNAI);
    expect(await laci()).toBe(522500);
    expect(await rekening()).toBe(rekeningAwal + TRANSFER);
  });

  it("tax, totals, lines, stock and FIFO cost are those of the same nota paid in one method", async () => {
    const satu = await jual({ baris: [trip("5"), kabel("2.5")], bayar: "tunai" });
    const transfer = await jual({ baris: [trip("5"), kabel("2.5")], bayar: "transfer" });
    const angka = (n: J) => ({ subtotal: n.subtotal, diskon: n.diskon, ongkir: n.ongkir, total: n.total, harga_jual: n.harga_jual,
      dpp_nilai_lain: n.dpp_nilai_lain, ppn: n.ppn, pembulatan: n.pembulatan, kode_transaksi: n.kode_transaksi, baris: n.baris });
    expect(angka(N)).toEqual(angka(satu));
    expect(angka(N)).toEqual(angka(transfer));
    // packages/hitung gives the same figures
    const r = await k.query(`SELECT pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut, dasar_ppn_faktur, dasar_ppn_eceran
      FROM pengaturan_pajak WHERE toko_id = $1`, [CV]);
    const h = hitungNota({ pajak: r.rows[0], jenis_nota: "eceran", baris: [{ qty: "5", harga_satuan: 120000 }, { qty: "2.5", harga_satuan: 9000 }], diskon: 0, ongkir: 0 });
    expect([h.total, h.harga_jual, h.dpp_nilai_lain, h.ppn, h.pembulatan]).toEqual([TOTAL, 560811, 514077, 61689, 0]);
    // the three notas took their units from the first layer, at its cost (FIFO)
    const s = await stokNota(N.id);
    expect(s).toEqual(await stokNota(satu.id));
    expect(s).toEqual(await stokNota(transfer.id));
    expect(s.map((x) => [x.qty, x.biaya_satuan, x.nilai, x.terbuka])).toEqual(
      BRG.trip < BRG.kabel ? [["-5.000", 80000, -400000, false], ["-2.500", 5000, -12500, false]]
        : [["-2.500", 5000, -12500, false], ["-5.000", 80000, -400000, false]]);
  });

  it("replay with the same key returns the same nota and writes no payment or money row again", async () => {
    const sebelum = await jejak();
    const laciSebelum = await laci();
    const j = await simpanNota(k, KASIR, CV, campur(), { ...o1, kunci: KUNCI });
    expect(j.ok).toBe(true);
    expect(j.data.nota.id).toBe(N.id);
    expect(j.data.nota.pembayaran).toHaveLength(2);
    expect(await jejak()).toEqual(sebelum);
    expect(await bayarDb(N.id)).toHaveLength(2);
    expect(await laci()).toBe(laciSebelum);
  });

  it("a cash part may still be paid with more cash than the part: the change is on the cash row", async () => {
    const n = await jual({ ...campur(), bayar: [{ metode: "tunai", jumlah: TUNAI, uang_diterima: 250000 }, { metode: "transfer", jumlah: TRANSFER, referensi: "TRF-UJI-02" }] });
    const b = await bayarDb(n.id);
    expect(b.find((x) => x.metode === "tunai")).toMatchObject({ jumlah: TUNAI, uang_diterima: 250000, kembalian: 27500 });
    // the drawer keeps the part, not the cash handed over
    expect((await uangDb(n.id)).find((x) => x.tempat === "laci")!.jumlah).toBe(TUNAI);
  });
});

describe("simpan_nota: refusals of a mixed payment write nothing", () => {
  const tolak = async (n: NotaUji, opsi: J = o1): Promise<Jawaban> => {
    const sebelum = await jejak();
    const j = await simpanNota(k, KASIR, CV, n, opsi);
    expect(j.ok).toBe(false);
    expect(await jejak()).toEqual(sebelum);
    return j;
  };
  it("BAYAR_TIDAK_SAMA_TOTAL when the parts are one rupiah short or over", async () => {
    expect(await tolak({ ...campur(TUNAI, TRANSFER - 1), total_tampil: TOTAL }))
      .toMatchObject({ kode: "BAYAR_TIDAK_SAMA_TOTAL", rincian: { total: TOTAL, dibayar: TOTAL - 1 } });
    expect(await tolak({ ...campur(TUNAI + 1, TRANSFER), total_tampil: TOTAL }))
      .toMatchObject({ kode: "BAYAR_TIDAK_SAMA_TOTAL", rincian: { total: TOTAL, dibayar: TOTAL + 1 } });
  });
  it("UANG_KURANG when the cash handed over is below the cash part", async () => {
    expect(await tolak({ ...campur(), bayar: [{ metode: "tunai", jumlah: TUNAI, uang_diterima: 200000 }, { metode: "transfer", jumlah: TRANSFER }] }))
      .toMatchObject({ kode: "UANG_KURANG", rincian: { jumlah: TUNAI, uang_diterima: 200000 } });
  });
  it("a part of 0, cash data on the transfer row, a reference on the cash row, four rows: MUATAN_TIDAK_VALID", async () => {
    expect(await tolak({ ...campur(), bayar: [{ metode: "tunai", jumlah: 0 }, { metode: "transfer", jumlah: TOTAL }] }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pembayaran[1].jumlah" } });
    expect(await tolak({ ...campur(), bayar: [{ metode: "tunai", jumlah: TUNAI }, { metode: "transfer", jumlah: TRANSFER, uang_diterima: TRANSFER }] }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pembayaran[2].uang_diterima" } });
    expect(await tolak({ ...campur(), bayar: [{ metode: "tunai", jumlah: TUNAI, referensi: "x" }, { metode: "transfer", jumlah: TRANSFER }] }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pembayaran[1].referensi" } });
    expect(await tolak({ ...campur(), bayar: [{ metode: "tunai", jumlah: 100000 }, { metode: "tunai", jumlah: 100000 },
      { metode: "tunai", jumlah: 22500 }, { metode: "transfer", jumlah: TRANSFER }] }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pembayaran" } });
  });
  it("METODE_TIDAK_AKTIF when the store has switched transfer off", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, transfer_aktif: false }, o1);
    try {
      expect(await tolak(campur())).toMatchObject({ kode: "METODE_TIDAK_AKTIF", rincian: { metode: "transfer" } });
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, transfer_aktif: true }, o1);
    }
  });
  it("BAYAR_CAMPUR_BELUM while the store's switch is off, and in the other store, whose switch is its own", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, bayar_campur_boleh: false }, o1);
    try {
      expect((await tolak(campur())).kode).toBe("BAYAR_CAMPUR_BELUM");
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, bayar_campur_boleh: true }, o1);
    }
    await isiStok(k, TOKO2, BRG.cat, "5", 150000);
    const sebelum = await jejak();
    const j = await simpanNota(k, PEMILIK, TOKO2, { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }],
      bayar: [{ metode: "tunai", jumlah: 1 }, { metode: "transfer", jumlah: 1 }] }, { waktu: "2027-02-03T03:00:00.000Z" });
    expect(j.kode).toBe("BAYAR_CAMPUR_BELUM");
    expect(await jejak()).toEqual(sebelum);
  });
  it("the cash part needs today's open drawer: SESI_KAS_HARI_LALU the next day", async () => {
    const besok = { waktu: "2027-01-06T03:00:00.000Z" };
    expect(await tolak(campur(), besok)).toMatchObject({ kode: "SESI_KAS_HARI_LALU", rincian: { tanggal: "2027-01-05" } });
  });
});

// Decision 287 asks for cash + transfer only: with the switch on, more than one row is taken only as exactly one
// tunai row and one transfer row (5.3 step 13). Any other combination is BAYAR_CAMPUR_BELUM {sebab: 'kombinasi'};
// a Koreksi's carried 'pindahan' row is not counted (its replacement has at most one row of its own).
describe("simpan_nota with the switch on: only one tunai row + one transfer row", () => {
  const kombinasi = async (n: NotaUji) => {
    const sebelum = await jejak();
    const j = await simpanNota(k, KASIR, CV, n, o1);
    expect(await jejak()).toEqual(sebelum);
    return j;
  };
  it.each([
    ["two tunai rows", [{ metode: "tunai", jumlah: 300000 }, { metode: "tunai", jumlah: 322500 }]],
    ["two transfer rows", [{ metode: "transfer", jumlah: 300000, referensi: "A" }, { metode: "transfer", jumlah: 322500, referensi: "B" }]],
    ["three rows (tunai + two transfers)", [{ metode: "tunai", jumlah: 222500 }, { metode: "transfer", jumlah: 200000 },
      { metode: "transfer", jumlah: 200000 }]],
    ["three rows (two tunai + transfer)", [{ metode: "tunai", jumlah: 122500 }, { metode: "tunai", jumlah: 100000 },
      { metode: "transfer", jumlah: 400000 }]],
  ])("%s: BAYAR_CAMPUR_BELUM {sebab: 'kombinasi'}, nothing written", async (_n, bayar) => {
    expect(await kombinasi({ ...campur(), bayar })).toMatchObject({ ok: false, kode: "BAYAR_CAMPUR_BELUM", rincian: { sebab: "kombinasi" } });
  });
  it("any combination with tempo, for a customer with terms: BAYAR_CAMPUR_BELUM {sebab: 'kombinasi'}", async () => {
    // the total from the HARGA_BERUBAH answer (the customer's own tier), nothing written
    const r = await aksi(k, KASIR, CV, "simpan_nota", muatanNota({ pelanggan_id: PLG1, baris: [trip("1")] }, 1), o1);
    expect(r.kode).toBe("HARGA_BERUBAH");
    const total = r.rincian.total as number;
    for (const lain of ["tunai", "transfer"]) {
      expect(await kombinasi({ pelanggan_id: PLG1, baris: [trip("1")], total_tampil: total,
        bayar: [{ metode: lain, jumlah: 10000 }, { metode: "tempo", jumlah: total - 10000 }] }))
        .toMatchObject({ ok: false, kode: "BAYAR_CAMPUR_BELUM", rincian: { sebab: "kombinasi" } });
    }
    expect(await kombinasi({ pelanggan_id: PLG1, baris: [trip("1")], total_tampil: total,
      bayar: [{ metode: "tunai", jumlah: 10000 }, { metode: "transfer", jumlah: 10000 }, { metode: "tempo", jumlah: total - 20000 }] }))
      .toMatchObject({ ok: false, kode: "BAYAR_CAMPUR_BELUM", rincian: { sebab: "kombinasi" } });
    // one method alone is unchanged
    expect((await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [trip("1")], bayar: "tempo" }, o1)).ok).toBe(true);
  });
  it("the transfer row first in the payload is taken too", async () => {
    const n = await jual({ ...campur(), bayar: [{ metode: "transfer", jumlah: TRANSFER, referensi: "TRF-UJI-03" }, { metode: "tunai", jumlah: TUNAI }] });
    expect((await bayarDb(n.id)).map((x) => [x.metode, x.jumlah])).toEqual([["transfer", TRANSFER], ["tunai", TUNAI]]);
  });
});

describe("the order of a nota's payment rows (print and display)", () => {
  it("_nota_json gives tunai before transfer, whatever the payload order and the rows' ids", async () => {
    // ids are random: eight notas, half sent transfer-first, all must read tunai first
    for (let i = 0; i < 8; i++) {
      const bayar = [{ metode: "tunai", jumlah: TUNAI }, { metode: "transfer", jumlah: TRANSFER, referensi: `TRF-URUT-${i}` }];
      const n = await jual({ ...campur(), bayar: i % 2 ? bayar.reverse() : bayar });
      expect(n.pembayaran.map((p: J) => p.metode)).toEqual(["tunai", "transfer"]);
      const r = await k.query("SELECT _nota_json($1) -> 'pembayaran' AS p", [n.id]);
      expect(r.rows[0].p.map((p: J) => p.metode)).toEqual(["tunai", "transfer"]);
    }
  });
});

// Batalkan and Koreksi of a mixed nota, tested against spec 4.5 as written:
//   "Batalkan money: R := _dibayar(old) ... a pembayaran row jenis 'pengembalian' on the old nota for R through
//    pengembalian.metode, and its mutasi_uang (−)."
//   "Koreksi money ... 4. Money back (P > T): ... a pembayaran row jenis 'pengembalian' on the old nota for P − T, and
//    mutasi_uang 'pengembalian' (−) on laci (today's session) or rekening."
// So the money back goes by ONE method the cashier picks, whatever the parts were: a cash refund of a mixed nota
// takes the transfer part out of the drawer too. Reported to the main session; the SQL is unchanged.
describe("batalkan_nota and koreksi_nota of a mixed nota (spec 4.5 as written)", () => {
  it("Batalkan with a cash refund: one 'pengembalian' row of the whole R = 622,500, all of it out of the drawer", async () => {
    const n = await jual(campur());
    const [l0, r0] = [await laci(), await rekening()];
    const j = await batalkan(n.id, { metode: "tunai" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pengembalian).toMatchObject({ jumlah: TOTAL, metode: "tunai" });
    expect((await bayarDb(n.id)).filter((x) => x.jenis === "pengembalian").map((x) => [x.metode, x.jumlah, x.sesi_kas_id]))
      .toEqual([["tunai", TOTAL, SESI]]);
    expect(await laci()).toBe(l0 - TOTAL);           // the drawer had received 222,500 of it
    expect(await rekening()).toBe(r0);               // the 400,000 transferred stays in the account
    expect(await dibayar(n.id)).toBe(0);
  });
  it("Batalkan with a transfer refund: the whole R out of the account, the drawer keeps the cash part", async () => {
    const n = await jual(campur());
    const [l0, r0] = [await laci(), await rekening()];
    const j = await batalkan(n.id, { metode: "transfer", referensi: "RFD-UJI-1" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await bayarDb(n.id)).filter((x) => x.jenis === "pengembalian").map((x) => [x.metode, x.jumlah, x.referensi]))
      .toEqual([["transfer", TOTAL, "RFD-UJI-1"]]);
    expect(await laci()).toBe(l0);
    expect(await rekening()).toBe(r0 - TOTAL);
  });
  it("Koreksi down (one sheet less, T = 502,500): P counts both parts; 502,500 carried, 120,000 back by the method picked", async () => {
    const n = await jual(campur());
    const l0 = await laci();
    const j = await koreksi(n.id, { baris: [trip("4"), kabel("2.5")] }, { metode: "tunai" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const baru = j.data.nota_baru;
    expect(baru.total).toBe(502500);
    expect(j.data.pindahan).toMatchObject({ jumlah: 502500 });
    expect(j.data.selisih).toMatchObject({ arah: "kembali", jumlah: 120000 });
    expect((await bayarDb(baru.id)).map((x) => [x.jenis, x.metode, x.jumlah])).toEqual([["pindahan", "pindahan", 502500]]);
    expect((await bayarDb(n.id)).map((x) => [x.jenis, x.metode, x.jumlah])).toEqual([
      ["pada_nota", "transfer", TRANSFER], ["pada_nota", "tunai", TUNAI], ["pengembalian", "tunai", 120000]]);
    expect(await laci()).toBe(l0 - 120000);
    expect(await dibayar(baru.id)).toBe(502500);
  });
  it("Koreksi up (one sheet more, T = 742,500): 622,500 carried, the 120,000 difference by one method", async () => {
    const n = await jual(campur());
    const r0 = await rekening();
    const j = await koreksi(n.id, { baris: [trip("6"), kabel("2.5")] }, { metode: "transfer", referensi: "TRF-UJI-K" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const baru = j.data.nota_baru;
    expect(baru.total).toBe(742500);
    expect((await bayarDb(baru.id)).map((x) => [x.jenis, x.metode, x.jumlah])).toEqual([
      ["pada_nota", "transfer", 120000], ["pindahan", "pindahan", TOTAL]]);
    expect(await rekening()).toBe(r0 + 120000);
    expect(await dibayar(baru.id)).toBe(742500);
  });
});

describe("closing the drawer after mixed sales", () => {
  it("closing with exactly the expected cash gives selisih 0", async () => {
    const hari = await laci();
    const j = await aksiOk(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: SESI, uang_dihitung: hari }, o1);
    expect(j.data.sesi_kas).toMatchObject({ uang_seharusnya: hari, uang_dihitung: hari, selisih: 0 });
  });
});

describe("the worked example on a day of its own: the drawer and the reads that sum by method", () => {
  let N: J;
  let SESI3 = "";
  it("expected cash 300,000 + 222,500 = 522,500; counted 522,500 closes with selisih 0", async () => {
    SESI3 = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, o3)).data.sesi_kas.id;
    N = await jual(campur(), o3);
    expect(await laci(SESI3)).toBe(522500);
    const j = await aksiOk(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: SESI3, uang_dihitung: 522500 }, o3);
    expect(j.data.sesi_kas).toMatchObject({ uang_seharusnya: 522500, uang_dihitung: 522500, selisih: 0 });
    expect(j.data.ringkasan.per_jenis).toEqual({ penjualan: TUNAI });
    expect(j.data.ringkasan).toMatchObject({ jumlah_nota: 1, total_penjualan: TOTAL });
  });
  it("VPenjualanHarian counts each part under its own method", async () => {
    const r = await view("VPenjualanHarian", "v.toko_id = $1 AND v.tanggal = '2027-01-07'", [CV]);
    expect(r.map((x) => [x.metode, Number(x.masuk), Number(x.kembali), Number(x.jumlah)]).sort()).toEqual([
      ["transfer", TRANSFER, 0, TRANSFER], ["tunai", TUNAI, 0, TUNAI]]);
  });
  it("VRiwayatNota and VLaporanPenjualan name both methods ('transfer,tunai'); the lines count the nota once", async () => {
    const r = await view("VRiwayatNota", "v.nota_id = $1", [N.id]);
    expect(r.map((x) => x.metode)).toEqual(["transfer,tunai"]);
    const l = await view("VLaporanPenjualan", "v.nota_id = $1", [N.id]);
    expect(l).toHaveLength(2);
    expect(l.every((x) => x.metode === "transfer,tunai")).toBe(true);
    expect(l.reduce((a, x) => a + Number(x.jumlah), 0)).toBe(TOTAL);
  });
});
