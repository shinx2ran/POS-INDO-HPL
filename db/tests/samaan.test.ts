// Concurrency (spec 10.2 samaan.test.ts), the part milestone 1b can prove: separate pg clients, started
// together. The same key in flight gives one ledger row and one ulangan (route A entry and route B slip
// insert); different requests in the same store both save; a REPEATABLE READ run pins down 4.2. The ledger
// action is buka_sesi_kas (simpan_nota and the Koreksi/Batalkan/keranjang races come with the cashier core).
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, SENIOR, TOKO2, aksi, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";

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
