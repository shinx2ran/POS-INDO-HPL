// Concurrency (spec 10.2 samaan.test.ts), the part milestone 1b can prove: separate pg clients, started
// together. The same key in flight gives one ledger row and one ulangan (route A entry and route B slip
// insert); different requests in the same store both save; a REPEATABLE READ run pins down 4.2. The ledger
// action is buka_sesi_kas; simpan_nota adds two notas at once (contiguous numbers, FIFO stock taken once each)
// and one nota key in flight (one nota). The Koreksi/Batalkan/keranjang races come with those actions.
// Purchases (4.6, 4.7 lock order): a purchase and a nota of the same item, a payment and a purchase reversal on
// the same bill, simpan_supplier and impor_barang over one Barang K name (both orders), and the two stores
// answering a supplier's unknown PKP status at once, also under REPEATABLE READ. Stock counts (4.9): one link sent
// twice at once, two recount links of one area, an approval and a sale in both orders, and a 1,500-row send and a
// 1,000-item approval while two tills save notas.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { isiStok, muatanNota, simpanNota, sisaStok } from "./jual-bantu.ts";
import { SUP, W2, barangBaru, beli, jejak, muatanBeli, o1, o2, setuju, siapkanBeli, sisaUtang } from "./beli-bantu.ts";
import {
  type BarisKirim, PONSEL2, WIB, batalkan, buatTautanOk, kirim, kirimOk, mulaiOk, pada, setujui, stok, tutup,
} from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
let a: pg.Client;
let b: pg.Client;
let su: pg.Client;
beforeAll(async () => {
  db = await isiUji("samaan");
  k = db.klien;
  a = await db.bukaSebagai(PERAN_PENULIS_UJI);
  b = await db.bukaSebagai(PERAN_PENULIS_UJI);
  su = await db.bukaSebagai("postgres"); // sees the wait events of every backend
});
afterAll(async () => {
  await db?.tutup();
});

async function tutupSesi() {
  await k.query("BEGIN");
  await k.query("SELECT set_config('pos.rutin', 'uji', true)");
  await k.query(`UPDATE sesi_kas SET toko_terbuka = NULL, ditutup_oleh = $1, ditutup_pada = dibuka_pada + interval '1 hour',
    uang_seharusnya = modal_awal, uang_dihitung = modal_awal, selisih = 0 WHERE toko_terbuka IS NOT NULL`, [PEMILIK]);
  await k.query("COMMIT");
}
/** Waits until `n` backends of this database wait on a lock (the second call is really in flight). */
async function tungguMenunggu(n = 1) {
  for (let i = 0; i < 200; i++) {
    const r = await su.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
    if (r.rows[0].n >= n) return;
    await new Promise((s) => setTimeout(s, 10));
  }
  throw new Error("no call is waiting on a lock");
}
const slip = (kunci: string, muatan: unknown) => JSON.stringify({ id: kunciBaru(), kunci, aksi: "buka_sesi_kas", toko_id: CV,
  uid_pemanggil: KASIR, jalur: "B", muatan, dibuat_pada: "2000-01-01T00:00:00Z" });
const sisipSlip = (kl: pg.Client, kunci: string, muatan: unknown) => kl.query(
  "INSERT INTO permintaan_aksi SELECT * FROM jsonb_populate_record(NULL::permintaan_aksi, $1::jsonb) RETURNING hasil, jawaban",
  [slip(kunci, muatan)]).then((r) => ({ hasil: r.rows[0].hasil as string, j: r.rows[0].jawaban }));

describe("the same key in flight", () => {
  it.each([
    ["route A entry, both", "A", "A"],
    ["route B slip, both", "B", "B"],
    ["route A first, a route B slip waiting", "A", "B"],
  ])("%s: one sesi_kas, one ok and one ulangan with the same answer", async (_n, ja, jb) => {
    const kunci = kunciBaru();
    const m = { versi: 1, modal_awal: 300000 };
    const sesi = await hitungBaris(k, "sesi_kas");
    const panggil = (kl: pg.Client, j: string) =>
      j === "A" ? aksi(kl, KASIR, CV, "buka_sesi_kas", m, { kunci }).then((x) => ({ hasil: x.ulangan ? "ulangan" : "ok", j: x })) : sisipSlip(kl, kunci, m);
    await a.query("BEGIN");
    const pertama = await panggil(a, ja);
    const kedua = panggil(b, jb);
    await tungguMenunggu();
    await a.query("COMMIT");
    const h = await kedua;
    expect([pertama.hasil, h.hasil]).toEqual(["ok", "ulangan"]);
    expect(h.j).toEqual({ ...pertama.j, ulangan: true });
    expect(await hitungBaris(k, "sesi_kas")).toBe(sesi + 1);
    const r = await k.query("SELECT hasil FROM permintaan_aksi WHERE kunci = $1 ORDER BY hasil", [kunci]);
    expect(r.rows.map((x) => x.hasil)).toEqual(["ok", "ulangan"]);
    await tutupSesi();
  });
  it("the first call refused: the waiting call runs the routine itself (only an ok answer is final)", async () => {
    const kunci = kunciBaru();
    const m = { versi: 1, modal_awal: 300000 };
    await a.query("BEGIN");
    const pertama = await aksi(a, SENIOR, CV, "buka_sesi_kas", { versi: 2, modal_awal: 1 }, { kunci });
    expect(pertama.kode).toBe("VERSI_MUATAN_TIDAK_DIDUKUNG");
    const kedua = aksi(b, SENIOR, CV, "buka_sesi_kas", m, { kunci });
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(await kedua).toMatchObject({ ok: true, ulangan: false });
    await tutupSesi();
  });
});

describe("different requests in the same store", () => {
  it("two items saved at once in one store both save (the store lock serialises them)", async () => {
    const baru = (kode: string) => ({ versi: 1, barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: "lembar",
      qty_pecahan_boleh: false }, satuan: [{ id: null, satuan: "lembar", isi: "1" }] });
    await a.query("BEGIN");
    const pertama = await aksi(a, PEMILIK, CV, "simpan_barang", baru("SM-1"));
    const kedua = aksi(b, PEMILIK, CV, "simpan_barang", baru("SM-2"));
    await a.query("COMMIT");
    expect(pertama.ok, JSON.stringify(pertama)).toBe(true);
    expect((await kedua).ok).toBe(true);
  });
  it("two sessions opened at once in one store: one wins, the other is SESI_SUDAH_DIBUKA; other stores are not held", async () => {
    await a.query("BEGIN");
    const pertama = await aksi(a, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 });
    const kedua = aksi(b, SENIOR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 });
    await tungguMenunggu();
    // another store is not blocked by the CV's store lock
    const lain = await aksi(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 300000 });
    expect(lain.ok).toBe(true);
    await a.query("COMMIT");
    expect(pertama.ok).toBe(true);
    expect((await kedua).kode).toBe("SESI_SUDAH_DIBUKA");
    await tutupSesi();
  });
  it("[rev 3.38] two openings at once after a stale day: one new session, the stale one closed once (not counted)", async () => {
    await tutupSesi();
    // the stale session: opened yesterday (fixed time, as the owner's client may); the two openings run at the real clock
    const kemarin = new Date(Date.now() - 86_400_000).toISOString();
    const buka = await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { waktu: kemarin });
    const lama = buka.data.sesi_kas.id;
    const hariIni = () => hitungBaris(k, "sesi_kas", "toko_id = $1 AND tanggal = tanggal_wib(now())", [CV]);
    const sebelum = await hariIni(); // earlier tests of this file opened and closed sessions today
    try {
      await a.query("BEGIN");
      const pertama = await aksi(a, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 });
      const kedua = aksi(b, SENIOR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 250000 });
      await tungguMenunggu();
      await a.query("COMMIT");
      expect(pertama.data.sesi_ditutup_otomatis).toEqual({ id: lama, tanggal: buka.data.sesi_kas.tanggal });
      expect(await kedua).toMatchObject({ kode: "SESI_SUDAH_DIBUKA", rincian: { sesi_kas_id: pertama.data.sesi_kas.id } });
      expect(await hariIni()).toBe(sebelum + 1);
      const s = (await k.query("SELECT ditutup_oleh, uang_dihitung, selisih, tutup_otomatis FROM sesi_kas WHERE id = $1", [lama])).rows[0];
      expect(s).toEqual({ ditutup_oleh: KASIR, uang_dihitung: null, selisih: null, tutup_otomatis: true });
      expect(await hitungBaris(k, "log_audit", "tabel = 'sesi_kas' AND rekaman_id = $1 AND sesudah ->> 'tutup_otomatis' = 'true'", [lama]))
        .toBe(1);
    } finally {
      await tutupSesi();
    }
  });
});

describe("under REPEATABLE READ (4.2)", () => {
  it("the waiting call of the same key fails with 40001, nothing is logged, and a resend replays", async () => {
    const kunci = kunciBaru();
    const m = { versi: 1, modal_awal: 300000 };
    const galat = await hitungBaris(k, "daftar_galat");
    await b.query("SET default_transaction_isolation = 'repeatable read'");
    try {
      await a.query("BEGIN");
      const pertama = await aksi(a, KASIR, CV, "buka_sesi_kas", m, { kunci });
      const kedua = aksi(b, KASIR, CV, "buka_sesi_kas", m, { kunci }).then(() => "selesai", (e: { code?: string }) => e.code);
      await tungguMenunggu();
      await a.query("COMMIT");
      expect(pertama.ok).toBe(true);
      expect(await kedua).toBe("40001");
      expect(await hitungBaris(k, "daftar_galat")).toBe(galat);
      const ulang = await aksi(b, KASIR, CV, "buka_sesi_kas", m, { kunci });
      expect(ulang).toEqual({ ...pertama, ulangan: true });
    } finally {
      await b.query("RESET default_transaction_isolation");
      await tutupSesi();
    }
  });
  it("a waiting session opening by someone else fails with 40001 too, nothing logged; its resend is SESI_SUDAH_DIBUKA", async () => {
    const galat = await hitungBaris(k, "daftar_galat");
    const kunci = kunciBaru();
    await b.query("SET default_transaction_isolation = 'repeatable read'");
    try {
      await a.query("BEGIN");
      const pertama = await aksi(a, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 });
      const kedua = aksi(b, SENIOR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { kunci })
        .then((x) => x.kode, (e: { code?: string }) => e.code);
      await tungguMenunggu();
      await a.query("COMMIT");
      expect(pertama.ok).toBe(true);
      expect(await kedua).toBe("40001");
      expect(await hitungBaris(k, "daftar_galat")).toBe(galat);
      expect((await aksi(b, SENIOR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { kunci })).kode).toBe("SESI_SUDAH_DIBUKA");
    } finally {
      await b.query("RESET default_transaction_isolation");
      await tutupSesi();
    }
  });
});

describe("simpan_nota at the real clock, two writer connections", () => {
  let n: { baris: { barang_id: string; satuan_jual_id: string; qty: string }[] };
  let total = 0;
  beforeAll(async () => {
    n = { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "2" }] }; // BRG is filled by isiUji
    await isiStok(k, CV, BRG.trip, "5", 90000);
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 });
    total = (await aksi(k, KASIR, CV, "simpan_nota", muatanNota(n, 1))).rincian.total;
  });
  afterAll(async () => {
    await tutupSesi();
  });
  it("two notas at once: both save, with contiguous numbers, and the stock is taken once for each", async () => {
    const stok = Number(await sisaStok(k, BRG.trip));
    await a.query("BEGIN");
    const pertama = await simpanNota(a, KASIR, CV, n);
    const kedua = simpanNota(b, SENIOR, CV, n);
    await tungguMenunggu();
    await a.query("COMMIT");
    const h = await kedua;
    expect([pertama.ok, h.ok]).toEqual([true, true]);
    const r = await k.query("SELECT nomor, nomor_urut FROM nota WHERE id = ANY($1::uuid[]) ORDER BY nomor_urut",
      [[pertama.data.nota.id, h.data.nota.id]]);
    expect(r.rows.map((x) => x.nomor)).toEqual([pertama.data.nota.nomor, h.data.nota.nomor]);
    expect(r.rows[1].nomor_urut - r.rows[0].nomor_urut).toBe(1);
    expect(Number(await sisaStok(k, BRG.trip))).toBe(stok - 4);
    const m = await k.query("SELECT count(*)::int AS n, sum(qty)::numeric(14,3)::text AS q FROM mutasi_stok WHERE nota_id = ANY($1::uuid[])",
      [[pertama.data.nota.id, h.data.nota.id]]);
    expect(m.rows[0]).toEqual({ n: 2, q: "-4.000" });
  });
  it("the same nota key in flight: one nota, one ok and one ulangan with the same answer", async () => {
    const kunci = kunciBaru();
    const nota = await hitungBaris(k, "nota");
    await a.query("BEGIN");
    const pertama = await aksi(a, KASIR, CV, "simpan_nota", muatanNota(n, total), { kunci });
    const kedua = aksi(b, KASIR, CV, "simpan_nota", muatanNota(n, total), { kunci });
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(pertama.ok, JSON.stringify(pertama)).toBe(true);
    expect(await kedua).toEqual({ ...pertama, ulangan: true });
    expect(await hitungBaris(k, "nota")).toBe(nota + 1);
  });
  it("a nota waiting behind a CV nota does not hold another store: TOKO2's drawer opens meanwhile", async () => {
    await a.query("BEGIN");
    const pertama = await simpanNota(a, KASIR, CV, n);
    const kedua = simpanNota(b, KASIR, CV, n);
    await tungguMenunggu();
    expect((await aksi(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 100000 })).ok).toBe(true);
    await a.query("COMMIT");
    expect([pertama.ok, (await kedua).ok]).toEqual([true, true]);
  });
});

describe("purchases with two writer connections (4.6, 4.7 lock order, 4.8)", () => {
  // [Builder decision] the purchase races run at fixed times (_jalankan_aksi_pada, as the other purchase tests:
  // the CV in January 2027, TOKO2 from its 2027-02-01 start), which the writer role may not call: two more
  // connections as the database owner stand in for the two devices. The locks and isolation are the same.
  let a: pg.Client;
  let b: pg.Client;
  beforeAll(async () => {
    a = await db.bukaSebagai("postgres");
    b = await db.bukaSebagai("postgres");
    await siapkanBeli(k);
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, o1);
  });
  afterAll(async () => {
    await tutupSesi();
  });
  const stokCocok = async (barang: string) => {
    const r = await k.query(`SELECT (SELECT coalesce(sum(qty_sisa), 0) FROM lapisan_stok WHERE barang_id = $1)::numeric(14,3)::text AS lapis,
        (SELECT coalesce(sum(qty), 0) FROM mutasi_stok WHERE barang_id = $1)::numeric(14,3)::text AS buku`, [barang]);
    expect(r.rows[0].lapis).toBe(r.rows[0].buku);
  };

  it("a purchase and a nota of the same item: the nota waits on the store lock, both save, the stock is counted once each", async () => {
    const stok = Number(await sisaStok(k, BRG.kabel));
    await a.query("BEGIN");
    const p = await beli(a, PEMILIK, CV, muatanBeli(SUP.non, BRG.kabel, SJ.kabel_meter, "40", 6500, { total_tampil: 260_000 }));
    const n = simpanNota(b, KASIR, CV, { baris: [{ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "15" }] }, o1);
    await tungguMenunggu();
    await a.query("COMMIT");
    expect([p.ok, (await n).ok]).toEqual([true, true]);
    expect(Number(await sisaStok(k, BRG.kabel))).toBe(stok + 40 - 15);
    await stokCocok(BRG.kabel);
  });

  it("bayar_supplier waiting behind batalkan_pembelian of the same bill: PEMBELIAN_SUDAH_DIBALIK, no payment written", async () => {
    const p = (await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "2", 100_000, { total_tampil: 200_000 }))).data.pembelian;
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p.id);
    const bayar = await k.query("SELECT count(*)::int AS n FROM pembayaran_supplier");
    await a.query("BEGIN");
    const batal = await aksi(a, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Dobel", persetujuan_id: s }, o1);
    const by = aksi(b, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "rekening", jumlah: 200_000,
      alokasi: [{ pembelian_id: p.id, jumlah: 200_000 }] }, o1);
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(batal.ok).toBe(true);
    expect((await by).kode).toBe("PEMBELIAN_SUDAH_DIBALIK");
    expect(await sisaUtang(k, p.id)).toBe(0);
    expect((await k.query("SELECT count(*)::int AS n FROM pembayaran_supplier")).rows[0].n).toBe(bayar.rows[0].n);
  });

  it("the other order: the payment first, the reversal waits and leaves the payment as the supplier's credit", async () => {
    const p = (await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 90_000, { total_tampil: 90_000 }))).data.pembelian;
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p.id);
    await a.query("BEGIN");
    const by = await aksi(a, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "rekening", jumlah: 90_000,
      alokasi: [{ pembelian_id: p.id, jumlah: 90_000 }] }, o1);
    const batal = aksi(b, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Dobel", persetujuan_id: s }, o1);
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(by.ok).toBe(true);
    expect((await batal).data).toMatchObject({ kredit_supplier: 90_000 });
    expect(await sisaUtang(k, p.id)).toBe(-90_000);
  });

  it("simpan_supplier and impor_barang over one Barang K name, both orders: the item ends linked to the supplier", async () => {
    const imporK = (kl: pg.Client, kode: string, nama: string) => aksi(kl, PEMILIK, CV, "impor_barang", { versi: 1, batch_impor: `sm-${kode}`,
      barang: [{ baris: 2, a: kode, b: `Barang ${kode}`, d: "Impor", e: "CV", f: "lembar", k: nama }],
      satuan_harga: [{ baris: 2, a: kode, b: "lembar", c: "1", d: "10000" }] }, o1);
    const sup = (kl: pg.Client, nama: string) => aksi(kl, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama, pkp: false } }, o1);
    const terkait = async (kode: string) => (await k.query(
      "SELECT s.nama, b.supplier_utama_tertunda FROM barang b LEFT JOIN supplier s ON s.id = b.supplier_utama_id WHERE b.kode = $1", [kode])).rows[0];
    // the supplier first: the import finds it
    await a.query("BEGIN");
    const s1 = await sup(a, "PT Samaan Satu");
    const i1 = imporK(b, "SM-K1", "PT Samaan Satu");
    await tungguMenunggu();
    await a.query("COMMIT");
    expect([s1.ok, (await i1).ok]).toEqual([true, true]);
    expect(await terkait("SM-K1")).toEqual({ nama: "PT Samaan Satu", supplier_utama_tertunda: null });
    // the import first: the waiting supplier links the pending name
    await a.query("BEGIN");
    const i2 = await imporK(a, "SM-K2", "PT Samaan Dua");
    const s2 = sup(b, "PT Samaan Dua");
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(i2.ok).toBe(true);
    const j2 = await s2;
    expect(j2.ok).toBe(true);
    expect(j2.data.barang_ditautkan).toBe(1);
    expect(await terkait("SM-K2")).toEqual({ nama: "PT Samaan Dua", supplier_utama_tertunda: null });
  });

  it("two stores answering a supplier's unknown PKP status at once: the first answer is stored, the other is SUPPLIER_PKP_BERUBAH", async () => {
    const id = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "CV Samaan Pkp Uji", pkp: null } }, o1))
      .data.supplier.id;
    const cv = (kl: pg.Client, pkp: boolean) => beli(kl, PEMILIK, CV, muatanBeli(id, BRG.trip, SJ.trip_lembar, "1", 100_000,
      { supplier_pkp: pkp, total_tampil: pkp ? 111_000 : 100_000 }));
    const toko2 = (kl: pg.Client, pkp: boolean) => beli(kl, PEMILIK, TOKO2, muatanBeli(id, BRG.cat, SJ.cat_kaleng, "1", 100_000,
      { supplier_pkp: pkp, tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2);
    await a.query("BEGIN");
    const pertama = await cv(a, true);
    const kedua = toko2(b, false);
    await tungguMenunggu();
    const j0 = await jejak(k);
    await a.query("COMMIT");
    expect(pertama.ok, JSON.stringify(pertama.rincian)).toBe(true);
    expect(await kedua).toMatchObject({ kode: "SUPPLIER_PKP_BERUBAH", rincian: { pkp: true } });
    expect((await k.query("SELECT pkp FROM supplier WHERE id = $1", [id])).rows[0].pkp).toBe(true);
    // TOKO2 wrote nothing (the counts moved only by the CV's commit)
    expect((await jejak(k)).pembelian).toBe(j0.pembelian + 1);
    // the resend takes the stored answer
    const ulang = await toko2(b, false);
    expect(ulang.ok, ulang.kode).toBe(true);
    expect((await k.query("SELECT supplier_pkp FROM pembelian WHERE id = $1", [ulang.data.pembelian.id])).rows[0].supplier_pkp).toBe(true);
  });

  it("[rev 3.8] (decision 223) one supplier invoice entered in CV and TOKO2 at once: TOKO2 waits on the document lock, DOKUMEN_ADA_DI_TOKO_LAIN", async () => {
    const nomor = "INV-SAMAAN-LAIN-1";
    const n0 = (await k.query("SELECT count(*)::int AS n FROM pembelian WHERE nomor_nota_kunci = lower($1)", [nomor])).rows[0].n;
    await a.query("BEGIN");
    const cv = await beli(a, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 100_000, { nomor_nota: nomor, total_tampil: 100_000 }));
    const t2 = beli(b, PEMILIK, TOKO2, muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 100_000, { nomor_nota: nomor, total_tampil: 100_000,
      tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2);
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(cv.ok, cv.kode).toBe(true);
    expect(await t2).toMatchObject({ kode: "DOKUMEN_ADA_DI_TOKO_LAIN", rincian: { toko_kode: expect.any(String) } });
    expect((await k.query("SELECT count(*)::int AS n FROM pembelian WHERE nomor_nota_kunci = lower($1)", [nomor])).rows[0].n).toBe(n0 + 1);
  });

  it("[rev 3.8] (decision 223) one ekspedisi bill number entered in CV and TOKO2 at once: one freight bill, the other DOKUMEN_ADA_DI_TOKO_LAIN", async () => {
    const pcv = (await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 100_000, { total_tampil: 100_000 }))).data.pembelian;
    const pt2 = (await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 100_000, { total_tampil: 100_000,
      tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2)).data.pembelian;
    const og = (kl: pg.Client, toko: string, pembelian: string, tanggal: string) => aksi(kl, PEMILIK, toko, "simpan_pembagian_ongkir", { versi: 1,
      supplier_id: SUP.eks, nomor_tagihan: "ONG-SAMAAN-1", tanggal_tagihan: tanggal, jumlah: 10_000, metode: "qty", cara_bayar: "tempo",
      pembelian_id: [pembelian] }, toko === CV ? o1 : o2);
    await a.query("BEGIN");
    const cv = await og(a, CV, pcv.id, "2027-01-05");
    const t2 = og(b, TOKO2, pt2.id, "2027-02-03");
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(cv.ok, cv.kode).toBe(true);
    expect((await t2).kode).toBe("DOKUMEN_ADA_DI_TOKO_LAIN");
    expect((await k.query("SELECT count(*)::int AS n FROM pembagian_ongkir WHERE supplier_id = $1 AND nomor_tagihan = 'ONG-SAMAAN-1'", [SUP.eks])).rows[0].n)
      .toBe(1);
  });

  it("under REPEATABLE READ: the waiting PKP answer and the waiting payment fail with 40001, nothing logged; the resends work", async () => {
    const id = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "CV Samaan Rr Uji", pkp: null } }, o1))
      .data.supplier.id;
    const galat = await hitungBaris(k, "daftar_galat");
    await b.query("SET default_transaction_isolation = 'repeatable read'");
    try {
      await a.query("BEGIN");
      const pertama = await beli(a, PEMILIK, CV, muatanBeli(id, BRG.trip, SJ.trip_lembar, "1", 100_000, { supplier_pkp: true, total_tampil: 111_000 }));
      const kedua = beli(b, PEMILIK, TOKO2, muatanBeli(id, BRG.cat, SJ.cat_kaleng, "1", 100_000, { supplier_pkp: true, total_tampil: 111_000,
        tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2).then((x) => x.kode, (e: { code?: string }) => e.code);
      await tungguMenunggu();
      await a.query("COMMIT");
      expect(pertama.ok).toBe(true);
      expect(await kedua).toBe("40001");
      // the payment on the CV bill waits on the CV store lock
      await a.query("BEGIN");
      const p = pertama.data.pembelian;
      await aksi(a, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip, stok_minimum: "2" } }, o1);
      const by = aksi(b, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: id, tempat: "rekening", jumlah: 1_000,
        alokasi: [{ pembelian_id: p.id, jumlah: 1_000 }] }, o1).then((x) => x.kode, (e: { code?: string }) => e.code);
      await tungguMenunggu();
      await a.query("COMMIT");
      expect(await by).toBe("40001");
      expect(await hitungBaris(k, "daftar_galat")).toBe(galat);
      expect((await aksi(b, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: id, tempat: "rekening", jumlah: 1_000,
        alokasi: [{ pembelian_id: p.id, jumlah: 1_000 }] }, o1)).ok).toBe(true);
      expect(await sisaUtang(k, p.id)).toBe(110_000);
    } finally {
      await b.query("RESET default_transaction_isolation");
    }
  });
  void W2;
});

describe("stock counts with separate connections (4.9; 10.2 samaan.test.ts)", () => {
  // [Builder decision] fixed times on 2027-01-20 (_jalankan_aksi_pada, as the purchase races), so three more
  // connections as the database owner stand in for the counter's phone, the owner and the tills.
  const T = "2027-01-20";
  let a: pg.Client;
  let b: pg.Client;
  let c: pg.Client;
  let X = { id: "", sj: "" };
  let Y = { id: "", sj: "" };
  let Z = { id: "", sj: "" };
  const baris = (brg: { id: string; sj: string }, qty: string, jam: string, area = "Gudang"): BarisKirim =>
    ({ barang_id: brg.id, satuan_jual_id: brg.sj, qty, area, diketik_pada: WIB(jam, T) });
  const jual = (kl: pg.Client, brg: { id: string; sj: string }, qty: string, jam: string) =>
    simpanNota(kl, KASIR, CV, { baris: [{ barang_id: brg.id, satuan_jual_id: brg.sj, qty }] }, pada(jam, T));
  const linkOk = (op: string, m: Record<string, unknown>, jam: string) => buatTautanOk(k, CV, op, m, pada(jam, T));
  beforeAll(async () => {
    a = await db.bukaSebagai("postgres");
    b = await db.bukaSebagai("postgres");
    c = await db.bukaSebagai("postgres");
    X = await barangBaru(k, CV);
    Y = await barangBaru(k, CV);
    Z = await barangBaru(k, CV);
    for (const x of [X, Y, Z]) await isiStok(k, CV, x.id, "10", 5000);
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, pada("07:00", T));
  });
  afterAll(async () => {
    await tutupSesi();
  });

  it("one link sent twice at once (two keys): one ok, the other TAUTAN_SUDAH_DIPAKAI, one set of rows", async () => {
    const op = await mulaiOk(k, CV, { judul: "Opname samaan 1" }, pada("08:00", T));
    const t = await linkOk(op, {}, "08:05");
    await a.query("BEGIN");
    const pertama = await kirim(a, CV, t, [baris(Z, "9", "08:30")], pada("08:31", T));
    const kedua = kirim(b, CV, t, [baris(Z, "7", "08:30")], pada("08:31", T), { perangkat: PONSEL2 });
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(pertama.ok, pertama.kode).toBe(true);
    expect(await kedua).toMatchObject({ ok: false, kode: "TAUTAN_SUDAH_DIPAKAI", rincian: null });
    const r = await k.query("SELECT qty_dasar::text AS q FROM baris_hitung WHERE tautan_hitung_id = $1", [t]);
    expect(r.rows).toEqual([{ q: "9.000" }]);
    expect((await batalkan(k, CV, op, pada("08:40", T))).ok).toBe(true);
  });

  it("two recount links on one area sent at once: only the later-used link's rows count", async () => {
    const op = await mulaiOk(k, CV, { judul: "Opname samaan 2" }, pada("09:00", T));
    const t1 = await linkOk(op, { hitung_ulang: true }, "09:01");
    const t2 = await linkOk(op, { hitung_ulang: true, nama_penghitung: "Penghitung Dua" }, "09:01");
    await a.query("BEGIN");
    const pertama = await kirim(a, CV, t1, [baris(Z, "6", "09:10")], pada("09:10", T));
    const kedua = kirim(b, CV, t2, [baris(Z, "8", "09:11")], pada("09:11", T), { perangkat: PONSEL2 });
    await tungguMenunggu();
    await a.query("COMMIT");
    expect([pertama.ok, (await kedua).ok]).toEqual([true, true]);
    const r = await k.query("SELECT tautan_hitung_id, qty_dasar::text AS q FROM _baris_hitung_berlaku($1)", [op]);
    expect(r.rows).toEqual([{ tautan_hitung_id: t2, q: "8.000" }]);
    expect((await tutup(k, CV, op, pada("09:20", T))).ok).toBe(true);
    const s = await setujui(k, CV, op, pada("09:21", T), { area_kosong: ["Toko"] });
    expect(s.data.hasil).toMatchObject([{ barang_id: Z.id, qty_hitung: "8.000", qty_sistem: "10.000", selisih: "-2.000" }]);
    expect(await stok(k, Z.id)).toBe("8.000");
  });

  it("approval and a sale of a counted item, both orders: each waits on the store lock and the stock ends the same", async () => {
    // the approval holds the store lock, the sale waits: count 8 at 10:00 against 10, then the sale of 1
    const op1 = await mulaiOk(k, CV, { judul: "Opname samaan 3" }, pada("10:00", T));
    await kirimOk(k, CV, await linkOk(op1, {}, "10:00"), [baris(X, "8", "10:05")], pada("10:06", T));
    expect((await tutup(k, CV, op1, pada("10:30", T))).ok).toBe(true);
    await a.query("BEGIN");
    const s1 = await setujui(a, CV, op1, pada("11:00", T), { area_kosong: ["Toko"] });
    const j1 = jual(b, X, "1", "11:00");
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(s1.data.hasil).toMatchObject([{ qty_hitung: "8.000", qty_sistem: "10.000", selisih: "-2.000", nilai_selisih: -10000 }]);
    expect((await j1).ok).toBe(true);
    // the sale holds the store lock, the approval waits: the same count of Y; the sale after the count time is
    // not in the comparison
    const op2 = await mulaiOk(k, CV, { judul: "Opname samaan 4" }, pada("12:00", T));
    await kirimOk(k, CV, await linkOk(op2, {}, "12:00"), [baris(Y, "8", "12:05")], pada("12:06", T));
    expect((await tutup(k, CV, op2, pada("12:30", T))).ok).toBe(true);
    await a.query("BEGIN");
    const j2 = await jual(a, Y, "1", "13:00");
    const s2 = setujui(b, CV, op2, pada("13:00", T), { area_kosong: ["Toko"] });
    await tungguMenunggu();
    await a.query("COMMIT");
    expect(j2.ok).toBe(true);
    expect((await s2).data.hasil).toMatchObject([{ qty_hitung: "8.000", qty_sistem: "10.000", selisih: "-2.000", nilai_selisih: -10000 }]);
    expect([await stok(k, X.id), await stok(k, Y.id)]).toEqual(["7.000", "7.000"]);
    expect([await sisaStok(k, X.id), await sisaStok(k, Y.id)]).toEqual(["7.000", "7.000"]);
  });

  it("a 1,500-row kirim_hitung and a 1,000-item approval while 2 tills run simpan_nota: no SIBUK", async () => {
    const N = 1000;
    const kode = (i: number) => `SM-O${String(i).padStart(4, "0")}`;
    const imp = await aksi(k, PEMILIK, CV, "impor_barang", { versi: 1, batch_impor: "sm-opname",
      barang: Array.from({ length: N }, (_, i) => ({ baris: i + 2, a: kode(i), b: `Barang Hitung ${i}`, d: "Uji", e: "CV", f: "lembar" })),
      satuan_harga: Array.from({ length: N }, (_, i) => ({ baris: i + 2, a: kode(i), b: "lembar", c: "1", d: "10000" })) }, pada("14:00", T));
    expect(imp.ok, `${imp.kode} ${JSON.stringify(imp.rincian)?.slice(0, 300)}`).toBe(true);
    const r = await k.query<{ id: string; sj: string }>(`SELECT b.id, s.id AS sj FROM barang b JOIN satuan_jual s ON s.barang_id = b.id
      WHERE b.kode LIKE 'SM-O%' ORDER BY b.kode`);
    expect(r.rows).toHaveLength(N);
    const op = await mulaiOk(k, CV, { judul: "Opname samaan besar", area: ["Toko"] }, pada("14:10", T));
    const t = await linkOk(op, { area: ["Toko"] }, "14:10");
    // realistic rows (dashed ids, milliseconds): about 190 bytes each as jsonb text, under kirim_hitung's
    // 393,216-byte cap ([rev 3.10] decision 237)
    const kirimBaris = [...r.rows, ...r.rows.slice(0, 500)].map((x) => baris(x, "1", "14:20", "Toko"));
    expect(kirimBaris).toHaveLength(1500);
    const tills = (jam: string) => [jual(b, Z, "1", jam), jual(c, Z, "1", jam)];
    const [k1, ...n1] = await Promise.all([kirim(a, CV, t, kirimBaris, pada("14:30", T)), ...tills("14:30")]);
    expect(k1, k1.kode).toMatchObject({ ok: true, data: { jumlah_baris: 1500 } });
    expect(n1.map((x) => x.kode)).toEqual(["OK", "OK"]);
    expect((await tutup(k, CV, op, pada("15:00", T))).ok).toBe(true);
    const [s, ...n2] = await Promise.all([setujui(a, CV, op, pada("15:30", T)), ...tills("15:30")]);
    expect(s.ok, s.kode).toBe(true);
    expect(n2.map((x) => x.kode)).toEqual(["OK", "OK"]);
    expect(s.data.ringkasan).toMatchObject({ barang_dihitung: N, barang_selisih: N, qty_plus: "1500.000", qty_minus: "0.000" });
    expect([await stok(k, r.rows[0].id), await stok(k, r.rows[N - 1].id)]).toEqual(["2.000", "1.000"]);
    expect(await stok(k, Z.id)).toBe("4.000");
    // the only refusals logged are the tills' first HARGA_BERUBAH (simpanNota asks the total first); no SIBUK
    const g = await k.query("SELECT kode FROM daftar_galat WHERE waktu BETWEEN $1 AND $2 ORDER BY kode",
      [WIB("14:00", T), WIB("16:00", T)]);
    expect(g.rows.map((x) => x.kode)).toEqual(Array(4).fill("HARGA_BERUBAH"));
  }, 60_000);
});
