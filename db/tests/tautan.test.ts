// The one-time count links (spec 4.9 _cek_tautan, buka_tautan_hitung, kirim_hitung, buat/tarik_tautan_hitung; 7.6;
// 10.2 tautan.test.ts): through a jalur-H slip insert (the route the function uses, at the database clock) and,
// for times, _jalankan_aksi_pada (jalur T). Dead links (unknown, withdrawn, closed / approved count, another
// store, expired at exactly kedaluwarsa_pada with the WIB end-of-day cases), single use and replay, the device
// binding, routes and uids, the row checks with every bad row reported, 1,501 rows, the phone-time offset and
// clamp, what the answers hold (no item list, price, stock or code), and a grep of the whole database for the
// codes. Every name and figure here is invented.
import { createHash } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SJ, TOKO2, aksi, isiUji, kunciBaru } from "./isi-uji.ts";
import { barangBaru } from "./beli-bantu.ts";
import { bacaView, muatOk, muatanStok, zodTerima } from "./saldo-bantu.ts";
import {
  type BarisKirim, PONSEL1, PONSEL2, WIB, buatTautan, buatTautanOk, buka, hmac, jejakOpname, kirim, kirimOk, mulai, mulaiOk, pada,
  setujui, slipH, tarik, tutup,
} from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
let penulis: pg.Client;
/** Every code made in this file (the grep at the end looks for each). */
const KODE: string[] = [];
let meter = { id: "", sj: "" };

beforeAll(async () => {
  db = await isiUji("tautan");
  k = db.klien;
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
  meter = await barangBaru(k, CV, { satuan: "meter", pecahan: true });
  // [rev 3.10] (decision 239) a stock count needs the store's opening load
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }]));
  await muatOk(k, TOKO2, muatanStok([{ kode: "UJI-CAT", qty: "5", biaya: 200000 }]));
});
afterAll(async () => {
  await db?.tutup();
});

const sekarang = () => new Date().toISOString();
const barisSekarang = (barang = BRG.trip, sj = SJ.trip_lembar, qty = "3", area = "Gudang"): BarisKirim =>
  ({ barang_id: barang, satuan_jual_id: sj, qty, area, diketik_pada: sekarang() });
const bukaH = (tautan: string, toko = CV, perangkat = PONSEL1, uid = `tautan:${tautan}`) =>
  slipH(penulis, "buka_tautan_hitung", uid, toko, { versi: 1, tautan_hitung_id: tautan, perangkat_hash: perangkat });
const kirimH = (tautan: string, baris: BarisKirim[], kunci = kunciBaru(), perangkat = PONSEL1, toko = CV) =>
  slipH(penulis, "kirim_hitung", `tautan:${tautan}`, toko, { versi: 1, tautan_hitung_id: tautan, perangkat_hash: perangkat,
    waktu_kirim_ponsel: sekarang(), baris }, kunci);
/** A link made now (jalur T at the database clock), its code kept for the grep. */
const buatSekarang = async (op: string, m: Record<string, unknown> = {}, toko = CV) => {
  const j = await buatTautan(k, toko, op, { hitung_ulang: true, ...m }, {});
  if (!j.ok) throw new Error(`buat_tautan_hitung: ${j.kode} ${JSON.stringify(j.rincian)}`);
  KODE.push(j.kode_tautan);
  return { id: j.data.tautan_hitung.id as string, jawaban: j };
};

describe("jalur H at the database clock (the function's route)", () => {
  let op = "";
  beforeAll(async () => {
    op = await mulaiOk(k, CV, { area: ["Gudang", "Toko"], judul: "Opname tautan uji" }, { jalur: "T" });
  });

  it("buat_tautan_hitung answers {id, nama_penghitung, area, kedaluwarsa_pada}, no code and no hash; P only, jalur SV only", async () => {
    const { jawaban } = await buatSekarang(op, { nama_penghitung: " Andi Uji ", area: ["Toko", "Gudang"] });
    expect(Object.keys(jawaban.data.tautan_hitung).sort()).toEqual(["area", "id", "kedaluwarsa_pada", "nama_penghitung"]);
    expect(jawaban.data.tautan_hitung).toMatchObject({ nama_penghitung: "Andi Uji", area: ["Toko", "Gudang"] });
    expect(JSON.stringify(jawaban)).not.toMatch(/[0-9a-f]{64}/);
    const kode = hmac("x");
    expect((await aksi(k, KASIR, CV, "buat_tautan_hitung", { versi: 1, stok_opname_id: op, nama_penghitung: "X", area: ["Gudang"],
      kode_hash: kode }, { jalur: "T" })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await aksi(penulis, PEMILIK, CV, "buat_tautan_hitung", { versi: 1, stok_opname_id: op, nama_penghitung: "X", area: ["Gudang"],
      kode_hash: kode })).kode).toBe("JALUR_TIDAK_BOLEH");
  });

  it("buka: the first open records the device; the answer holds the link and the store's name only (no items, price or stock)", async () => {
    const { id } = await buatSekarang(op, { nama_penghitung: "Budi Uji" });
    const j = await bukaH(id);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(Object.keys(j.data)).toEqual(["tautan"]);
    expect(Object.keys(j.data.tautan).sort()).toEqual(["area", "hitung_ulang", "id", "judul", "kedaluwarsa_pada", "nama_penghitung",
      "stok_opname_id", "toko_nama"]);
    expect(j.data.tautan).toMatchObject({ id, nama_penghitung: "Budi Uji", area: ["Gudang"], toko_nama: "CV Uji Sentosa",
      judul: "Opname tautan uji", stok_opname_id: op, hitung_ulang: true });
    const r = await k.query("SELECT perangkat_hash, dibuka_pada IS NOT NULL AS dibuka, jalur FROM tautan_hitung t JOIN permintaan_aksi p ON p.kunci = $2 WHERE t.id = $1",
      [id, j.kunci]);
    expect(r.rows[0]).toEqual({ perangkat_hash: PONSEL1, dibuka: true, jalur: "H" });
    // a second open, from another phone, answers again (no binding) and keeps the first device
    expect((await bukaH(id, CV, PONSEL2)).ok).toBe(true);
    expect((await k.query("SELECT perangkat_hash FROM tautan_hitung WHERE id = $1", [id])).rows[0].perangkat_hash).toBe(PONSEL1);
  });

  it("[rev 3.12] (decision 261) buka answers the link's count id and its recount flag, as stored", async () => {
    const { id: biasa } = await buatSekarang(op, { nama_penghitung: "Cici Uji", area: ["Toko"], hitung_ulang: false });
    const { id: ulang } = await buatSekarang(op, { nama_penghitung: "Dedi Uji", area: ["Toko"], hitung_ulang: true });
    for (const [id, hitung_ulang] of [[biasa, false], [ulang, true]] as const) {
      const j = await bukaH(id);
      expect(j.ok, JSON.stringify(j)).toBe(true);
      expect(j.data.tautan.stok_opname_id).toBe(op);
      expect(j.data.tautan.hitung_ulang).toBe(hitung_ulang);
      const r = await k.query("SELECT stok_opname_id::text, hitung_ulang FROM tautan_hitung WHERE id = $1", [id]);
      expect(r.rows[0]).toEqual({ stok_opname_id: j.data.tautan.stok_opname_id, hitung_ulang: j.data.tautan.hitung_ulang });
    }
  });

  it("kirim: single use; the same key replays the stored answer, a new key is TAUTAN_SUDAH_DIPAKAI; a later open is refused", async () => {
    const { id } = await buatSekarang(op);
    const kunci = kunciBaru();
    const j = await kirimH(id, [barisSekarang()], kunci);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(Object.keys(j.data).sort()).toEqual(["diterima_pada", "jumlah_baris", "tautan_hitung_id"]);
    const muatan = (await k.query("SELECT muatan FROM permintaan_aksi WHERE kunci = $1", [kunci])).rows[0].muatan;
    const u = await slipH(penulis, "kirim_hitung", `tautan:${id}`, CV, muatan, kunci);
    expect(u).toEqual({ ...j, ulangan: true });
    expect((await k.query("SELECT count(*)::int AS n FROM baris_hitung WHERE tautan_hitung_id = $1", [id])).rows[0].n).toBe(1);
    expect(await kirimH(id, [barisSekarang()])).toMatchObject({ ok: false, kode: "TAUTAN_SUDAH_DIPAKAI", rincian: null });
    expect(await bukaH(id)).toMatchObject({ ok: false, kode: "TAUTAN_SUDAH_DIPAKAI" });
  });

  it("an unopened link is opened by its send (perangkat_hash and dibuka_pada set there)", async () => {
    const { id } = await buatSekarang(op);
    expect((await kirimH(id, [barisSekarang()], kunciBaru(), PONSEL2)).ok).toBe(true);
    const r = await k.query("SELECT perangkat_hash, perangkat_kirim_hash, dibuka_pada = dipakai_pada AS sama FROM tautan_hitung WHERE id = $1", [id]);
    expect(r.rows[0]).toEqual({ perangkat_hash: PONSEL2, perangkat_kirim_hash: PONSEL2, sama: true });
  });

  it("without ikat_ponsel a second device may send (dikirim_dari_ponsel_lain); with it, TAUTAN_PERANGKAT_LAIN", async () => {
    const bebas = (await buatSekarang(op)).id;
    expect((await bukaH(bebas, CV, PONSEL1)).ok).toBe(true);
    expect((await kirimH(bebas, [barisSekarang()], kunciBaru(), PONSEL2)).ok).toBe(true);
    const v = await bacaView(k, "VTautanHitung", "tautan_hitung_id = $1", [bebas]);
    expect(v[0]).toMatchObject({ dikirim_dari_ponsel_lain: true, berlaku: false, jumlah_baris: 1 });
    expect(Object.keys(v[0]).filter((x) => /hash/.test(x))).toEqual([]);
    const terikat = (await buatSekarang(op, { ikat_ponsel: true })).id;
    expect((await bukaH(terikat, CV, PONSEL1)).ok).toBe(true);
    expect(await bukaH(terikat, CV, PONSEL2)).toMatchObject({ ok: false, kode: "TAUTAN_PERANGKAT_LAIN", rincian: null });
    expect(await kirimH(terikat, [barisSekarang()], kunciBaru(), PONSEL2)).toMatchObject({ ok: false, kode: "TAUTAN_PERANGKAT_LAIN" });
    expect((await kirimH(terikat, [barisSekarang()], kunciBaru(), PONSEL1)).ok).toBe(true);
    const w = await bacaView(k, "VTautanHitung", "tautan_hitung_id = $1", [terikat]);
    expect(w[0]).toMatchObject({ dikirim_dari_ponsel_lain: false });
  });

  it("dead links: unknown id, another store, withdrawn → TAUTAN_TIDAK_BERLAKU with no detail; a refusal writes a log row only", async () => {
    const tak = kunciBaru();
    expect(await bukaH(tak)).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU", rincian: null });
    const { id } = await buatSekarang(op);
    expect(await bukaH(id, TOKO2)).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU", rincian: null });
    expect((await tarik(k, CV, id, { jalur: "T" })).ok).toBe(true);
    const a = await jejakOpname(k);
    const j = await kirimH(id, [barisSekarang()]);
    expect(j).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU", rincian: null });
    expect(await jejakOpname(k)).toEqual(a);
    const g = await k.query("SELECT jalur, uid, rincian, toko_id FROM daftar_galat WHERE id = $1", [j.ref_galat]);
    expect(g.rows[0]).toEqual({ jalur: "H", uid: `tautan:${id}`, rincian: null, toko_id: CV });
    expect(await bukaH(id)).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU" });
  });

  it("routes and uids: H actions on A/B/C are JALUR_TIDAK_BOLEH; a uid naming another link or a member, too; a tautan: uid elsewhere is PENGGUNA_TIDAK_DIKENAL", async () => {
    const { id } = await buatSekarang(op);
    const lain = (await buatSekarang(op)).id;
    const m = { versi: 1, tautan_hitung_id: id, perangkat_hash: PONSEL1 };
    expect((await aksi(penulis, `tautan:${id}`, CV, "buka_tautan_hitung", m)).kode).toBe("JALUR_TIDAK_BOLEH");
    const b = await penulis.query(
      "INSERT INTO permintaan_aksi SELECT * FROM jsonb_populate_record(NULL::permintaan_aksi, $1::jsonb) RETURNING jawaban",
      [JSON.stringify({ id: kunciBaru(), kunci: kunciBaru(), aksi: "buka_tautan_hitung", toko_id: CV, uid_pemanggil: `tautan:${id}`, jalur: "B",
        muatan: m, dibuat_pada: "2000-01-01T00:00:00Z" })]);
    expect(b.rows[0].jawaban.kode).toBe("JALUR_TIDAK_BOLEH");
    expect((await bukaH(id, CV, PONSEL1, `tautan:${lain}`)).kode).toBe("JALUR_TIDAK_BOLEH");
    expect((await bukaH(id, CV, PONSEL1, PEMILIK)).kode).toBe("JALUR_TIDAK_BOLEH");
    expect((await bukaH(id, CV, PONSEL1, `tautan:${id.replaceAll("-", "")}`)).ok).toBe(true);   // the id without dashes is the same link
    expect((await slipH(penulis, "buka_tautan_hitung", `tautan:${id}`, CV, { versi: 1, perangkat_hash: PONSEL1 })).kode).toBe("JALUR_TIDAK_BOLEH");
    expect((await bukaH(id, CV, "ABC")).kode).toBe("MUATAN_TIDAK_VALID");
    // a link is never a user: a tautan: uid on a member's action
    expect((await aksi(k, `tautan:${id}`, CV, "tarik_tautan_hitung", { versi: 1, tautan_hitung_id: id }, { jalur: "T" })).kode)
      .toBe("PENGGUNA_TIDAK_DIKENAL");
    // and a slip of any other action with jalur H is refused by the envelope
    expect((await slipH(penulis, "mulai_opname", PEMILIK, CV, { versi: 1 })).kode).toBe("JALUR_TIDAK_BOLEH");
  });

  it("row checks: every bad row is reported (BARANG_TOKO_LAIN, SATUAN_TIDAK_VALID, BARIS_HITUNG_AREA_LAIN, QTY_*) and nothing is saved", async () => {
    const { id } = await buatSekarang(op, { area: ["Gudang"] });
    const a = await jejakOpname(k);
    const j = await kirimH(id, [
      barisSekarang(),                                                   // 1 ok
      barisSekarang(BRG.cat, SJ.cat_kaleng),                             // 2 TOKO2's item
      barisSekarang(BRG.trip, SJ.kabel_meter),                           // 3 a unit of another item
      barisSekarang(BRG.trip, SJ.trip_lembar, "1", "Toko"),              // 4 an area not on this link
      barisSekarang(BRG.trip, SJ.trip_lembar, "0.5"),                    // 5 half a sheet
      barisSekarang(meter.id, meter.sj, "12.25"),                        // 6 two decimals
      barisSekarang(kunciBaru(), SJ.trip_lembar),                        // 7 no such item
      barisSekarang(meter.id, meter.sj, "0"),                            // 8 ok: looked, found none
    ]);
    expect(j).toMatchObject({ ok: false, kode: "BARANG_TOKO_LAIN", rincian: { indeks: 2, baris: [
      { indeks: 2, kode: "BARANG_TOKO_LAIN", barang_id: BRG.cat }, { indeks: 3, kode: "SATUAN_TIDAK_VALID", barang_id: BRG.trip },
      { indeks: 4, kode: "BARIS_HITUNG_AREA_LAIN", barang_id: BRG.trip }, { indeks: 5, kode: "QTY_HARUS_BULAT", barang_id: BRG.trip },
      { indeks: 6, kode: "QTY_PECAHAN_TIDAK_VALID", barang_id: meter.id }, { indeks: 7, kode: "BARANG_TOKO_LAIN" }] } });
    expect(j.rincian.baris).toHaveLength(6);
    expect(await kirimH(id, [barisSekarang(BRG.trip, SJ.trip_ikat, "0.5")])).toMatchObject({ kode: "QTY_HARUS_BULAT", rincian: { indeks: 1 } });
    expect(await kirimH(id, [barisSekarang(BRG.trip, SJ.trip_lembar, "1", "Rak")])).toMatchObject({ kode: "BARIS_HITUNG_AREA_LAIN", rincian: { indeks: 1 } });
    expect(await jejakOpname(k)).toEqual(a);
    // the quantity rule per item: 12.5 m of a flagged meter item is saved, in base units
    const s = await kirimH(id, [barisSekarang(meter.id, meter.sj, "12.5"), barisSekarang(BRG.trip, SJ.trip_ikat, "2")]);
    expect(s.ok, JSON.stringify(s)).toBe(true);
    const r = await k.query("SELECT no_baris, qty::text, isi::text, qty_dasar::text, satuan, area FROM baris_hitung WHERE tautan_hitung_id = $1 ORDER BY no_baris", [id]);
    expect(r.rows).toEqual([{ no_baris: 1, qty: "12.500", isi: "1.000", qty_dasar: "12.500", satuan: "meter", area: "Gudang" },
      { no_baris: 2, qty: "2.000", isi: "10.000", qty_dasar: "20.000", satuan: "ikat", area: "Gudang" }]);
  });

  it.each([
    ["no rows", [], "MUATAN_TIDAK_VALID"],
    ["a row that is not an object", [1], "MUATAN_TIDAK_VALID"],
    ["a qty that is a number", [{ ...barisSekarang(), qty: 3 }], "MUATAN_TIDAK_VALID"],
    ["a typed time without a zone", [{ ...barisSekarang(), diketik_pada: "2027-01-05T10:00:00" }], "MUATAN_TIDAK_VALID"],
  ])("%s is %s", async (_n, b, kode) => {
    const { id } = await buatSekarang(op);
    expect((await kirimH(id, b as BarisKirim[])).kode).toBe(kode);
  });

  it("1,501 rows are BARIS_HITUNG_TERLALU_BANYAK; 1,500 are saved", async () => {
    const { id } = await buatSekarang(op, { area: ["Toko"] });
    // Compact rows (dashless ids, a short area, a time without milliseconds), so 1,501 rows stay under the cap
    // and reach the reader (the envelope measures jsonb::text, a space after every ':' and ',').
    const satu = { barang_id: BRG.trip.replaceAll("-", ""), satuan_jual_id: SJ.trip_lembar.replaceAll("-", ""), qty: "1",
      area: "Toko", diketik_pada: sekarang().replace(/\.\d{3}Z$/, "Z") };
    const banyak = Array.from({ length: 1501 }, () => satu);
    const { rows: [u] } = await k.query<{ n: number }>("SELECT octet_length(jsonb_build_object('baris', $1::jsonb)::text) AS n",
      [JSON.stringify(banyak)]);
    expect(u.n).toBeLessThan(262144 - 300);
    expect(await kirimH(id, banyak)).toMatchObject({ ok: false, kode: "BARIS_HITUNG_TERLALU_BANYAK", rincian: { jumlah: 1501, batas: 1500 } });
    const j = await kirimH(id, banyak.slice(1));
    expect(j, `${j.kode} ${JSON.stringify(j.rincian)?.slice(0, 300)}`).toMatchObject({ ok: true, data: { jumlah_baris: 1500 } });
  });

  it("[rev 3.10] (decision 237) a realistic 1,500-row send (dashed ids, milliseconds, a 6-letter area) is saved", async () => {
    const { id } = await buatSekarang(op);
    const banyak = Array.from({ length: 1500 }, () => barisSekarang(BRG.trip, SJ.trip_lembar, "1", "Gudang"));
    const { rows: [u] } = await k.query<{ n: number }>("SELECT octet_length(jsonb_build_object('baris', $1::jsonb)::text) AS n",
      [JSON.stringify(banyak)]);
    expect(u.n).toBeGreaterThan(262144);
    const j = await kirimH(id, banyak);
    expect(j, `${j.kode}`).toMatchObject({ ok: true, data: { jumlah_baris: 1500 } });
  });

  it("[rev 3.10] (decision 237) kirim_hitung's cap is 393,216 bytes: one byte more is MUATAN_TERLALU_BESAR; other actions keep 262,144", async () => {
    const { id } = await buatSekarang(op);
    // an unknown key pads the payload (4.3: ignored by the reader) to an exact jsonb::text size
    const muatan = (pad: number) => ({ versi: 1, tautan_hitung_id: id, perangkat_hash: PONSEL1, waktu_kirim_ponsel: sekarang(),
      baris: [barisSekarang()], zz: "x".repeat(pad) });
    const ukuran = async (m: unknown) => (await k.query<{ n: number }>("SELECT octet_length($1::jsonb::text) AS n", [JSON.stringify(m)])).rows[0].n;
    const dasar = await ukuran(muatan(0));
    const pas = muatan(393216 - dasar);
    expect(await ukuran(pas)).toBe(393216);
    const lebih = muatan(393217 - dasar);
    expect(await slipH(penulis, "kirim_hitung", `tautan:${id}`, CV, lebih)).toMatchObject({ ok: false, kode: "MUATAN_TERLALU_BESAR" });
    expect(await slipH(penulis, "kirim_hitung", `tautan:${id}`, CV, pas)).toMatchObject({ ok: true, data: { jumlah_baris: 1 } });
    // buka_tautan_hitung (the other jalur H action) keeps 262,144
    const b = { versi: 1, tautan_hitung_id: id, perangkat_hash: PONSEL1, zz: "x".repeat(262145) };
    expect(await slipH(penulis, "buka_tautan_hitung", `tautan:${id}`, CV, b)).toMatchObject({ kode: "MUATAN_TERLALU_BESAR" });
  });

  it("[rev 3.10] (decision 245) a refused jalur-H call keeps only the digest and size of its payload; an accepted one keeps it", async () => {
    const { id } = await buatSekarang(op, { area: ["Gudang"] });
    const stub = (m: unknown) => {
      const teks = (m as { teks: string }).teks;
      return { dibuang: true, ukuran: Buffer.byteLength(teks), sha256: createHash("sha256").update(teks).digest("hex") };
    };
    const simpan = async (kunci: string) => (await k.query(`SELECT p.muatan AS p, p.muatan::text AS teks, g.muatan AS g
      FROM permintaan_aksi p LEFT JOIN daftar_galat g ON g.permintaan_aksi_id = p.id WHERE p.kunci = $1`, [kunci])).rows[0];
    // a refused send (a row of an area not on the link): no row, no area, no item id is kept
    const k1 = kunciBaru();
    const muatan1 = { versi: 1, tautan_hitung_id: id, perangkat_hash: PONSEL1, waktu_kirim_ponsel: sekarang(),
      baris: [barisSekarang(BRG.trip, SJ.trip_lembar, "1", "Toko")] };
    expect(await slipH(penulis, "kirim_hitung", `tautan:${id}`, CV, muatan1, k1)).toMatchObject({ kode: "BARIS_HITUNG_AREA_LAIN" });
    const r1 = await simpan(k1);
    const teks1 = (await k.query("SELECT $1::jsonb::text AS teks", [JSON.stringify(muatan1)])).rows[0];
    expect(r1.p).toEqual(stub(teks1));
    expect(r1.g).toEqual(r1.p);
    // a refused open of a withdrawn link
    const ditarik = (await buatSekarang(op, { area: ["Toko"] })).id;
    expect((await tarik(k, CV, ditarik, { jalur: "T" })).ok).toBe(true);
    const k2 = kunciBaru();
    expect(await slipH(penulis, "buka_tautan_hitung", `tautan:${ditarik}`, CV, { versi: 1, tautan_hitung_id: ditarik, perangkat_hash: PONSEL1 },
      k2)).toMatchObject({ kode: "TAUTAN_TIDAK_BERLAKU" });
    expect(Object.keys((await simpan(k2)).p).sort()).toEqual(["dibuang", "sha256", "ukuran"]);
    // the accepted send keeps its payload (its rows' record and the replay need it)
    const k3 = kunciBaru();
    expect((await kirimH(id, [barisSekarang()], k3)).ok).toBe(true);
    expect((await simpan(k3)).p).toMatchObject({ tautan_hitung_id: id, baris: [{ area: "Gudang" }] });
  });

  it("closing kills unused links; approval and the review's berlaku agree", async () => {
    const { id } = await buatSekarang(op);
    expect((await bukaH(id)).ok).toBe(true);
    expect((await bacaView(k, "VTautanHitung", "tautan_hitung_id = $1", [id]))[0].berlaku).toBe(true);
    expect((await tutup(k, CV, op, { jalur: "T" })).ok).toBe(true);
    expect(await bukaH(id)).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU" });
    expect((await bacaView(k, "VTautanHitung", "tautan_hitung_id = $1", [id]))[0].berlaku).toBe(false);
    expect((await setujui(k, CV, op, { jalur: "T" })).ok).toBe(true);
    expect(await kirimH(id, [barisSekarang()])).toMatchObject({ ok: false, kode: "TAUTAN_TIDAK_BERLAKU" });
  });
});

describe("buat_tautan_hitung refusals (TOKO2, at the database clock)", () => {
  let op = "";
  beforeAll(async () => {
    op = await mulaiOk(k, TOKO2, { area: ["Rak", "Gudang"], judul: "Opname toko dua uji" }, { jalur: "T" });
  });
  it("OPNAME_TIDAK_DITEMUKAN for another store's count; AREA_TIDAK_VALID for an area not on the count; payload rules", async () => {
    expect(await buatTautan(k, CV, op, {}, {})).toMatchObject({ ok: false, kode: "OPNAME_TIDAK_DITEMUKAN", rincian: { stok_opname_id: op } });
    expect(await buatTautan(k, TOKO2, op, { area: ["Rak", "Toko"] }, {})).toMatchObject({ ok: false, kode: "AREA_TIDAK_VALID", rincian: { indeks: 2 } });
    expect(await buatTautan(k, TOKO2, op, { area: ["Rak", " Rak"] }, {})).toMatchObject({ ok: false, kode: "AREA_TIDAK_VALID", rincian: { indeks: 2 } });
    expect(await buatTautan(k, TOKO2, op, { kode_hash: hmac("x").toUpperCase() }, {})).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "kode_hash" } });
    expect(await buatTautan(k, TOKO2, op, { nama_penghitung: "n".repeat(41) }, {})).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nama_penghitung" } });
    const dalam10 = new Date(Date.now() + 10 * 60_000).toISOString();
    expect(await buatTautan(k, TOKO2, op, { berlaku_sampai: dalam10 }, {})).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "berlaku_sampai" } });
    const besok = new Date(Date.now() + 30 * 3600_000).toISOString();
    expect(await buatTautan(k, TOKO2, op, { berlaku_sampai: besok }, {})).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "berlaku_sampai" } });
  });
  it("a link of TOKO2 counts TOKO2's items only: the CV's item is BARANG_TOKO_LAIN", async () => {
    const { id } = await buatSekarang(op, { area: ["Rak"] }, TOKO2);
    expect(await kirimH(id, [barisSekarang(BRG.trip, SJ.trip_lembar, "1", "Rak")], kunciBaru(), PONSEL1, TOKO2))
      .toMatchObject({ ok: false, kode: "BARANG_TOKO_LAIN", rincian: { indeks: 1 } });
    expect((await kirimH(id, [barisSekarang(BRG.cat, SJ.cat_kaleng, "4", "Rak")], kunciBaru(), PONSEL1, TOKO2)).ok).toBe(true);
  });
  it("at most 30 links per count: TAUTAN_TERLALU_BANYAK {batas}", async () => {
    const ada = (await k.query("SELECT count(*)::int AS n FROM tautan_hitung WHERE stok_opname_id = $1", [op])).rows[0].n;
    for (let i = ada; i < 30; i++) await buatSekarang(op, { area: ["Gudang"], nama_penghitung: `Penghitung ${i + 1}` }, TOKO2);
    expect(await buatTautan(k, TOKO2, op, { hitung_ulang: true }, {})).toMatchObject({ ok: false, kode: "TAUTAN_TERLALU_BANYAK", rincian: { batas: 30 } });
  });
  it("OPNAME_TIDAK_TERBUKA on a closed count", async () => {
    expect((await tutup(k, TOKO2, op, { jalur: "T" })).ok).toBe(true);
    expect(await buatTautan(k, TOKO2, op, {}, {})).toMatchObject({ ok: false, kode: "OPNAME_TIDAK_TERBUKA", rincian: { status: "ditutup" } });
    expect((await aksi(k, PEMILIK, TOKO2, "batalkan_opname", { versi: 1, stok_opname_id: op, alasan: "Uji selesai" }, { jalur: "T" })).ok).toBe(true);
  });
});

describe("expiry and the phone clock (CV, 31 Dec 2026, fixed times)", () => {
  let op = "";
  const Z = (s: string) => ({ waktu: s });
  beforeAll(async () => {
    op = await mulaiOk(k, CV, { area: ["Gudang", "Toko", "Rak"], judul: "Opname akhir tahun uji" }, Z("2026-12-31T00:30:00.000Z"));
  });
  it.each([
    ["08:00 WIB", "2026-12-31T01:00:00.000Z", "2026-12-31T17:00:00.000Z"],
    ["23:30 WIB on 31 Dec", "2026-12-31T16:30:00.000Z", "2026-12-31T17:00:00.000Z"],
    ["00:30 WIB on 1 Jan", "2026-12-31T17:30:00.000Z", "2027-01-01T17:00:00.000Z"],
  ])("a link made at %s lives until the end of its WIB day; TAUTAN_KEDALUWARSA at exactly that instant", async (_n, dibuat, akhir) => {
    const j = await buatTautan(k, CV, op, { hitung_ulang: true }, Z(dibuat));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    KODE.push(j.kode_tautan);
    expect(j.data.tautan_hitung.kedaluwarsa_pada).toBe(akhir);
    const id = j.data.tautan_hitung.id as string;
    const sesaat = new Date(new Date(akhir).getTime() - 1).toISOString();
    expect((await buka(k, CV, id, Z(sesaat))).ok).toBe(true);
    expect(await buka(k, CV, id, Z(akhir))).toMatchObject({ ok: false, kode: "TAUTAN_KEDALUWARSA", rincian: null });
    expect(await kirim(k, CV, id, [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1", area: "Rak", diketik_pada: sesaat }], Z(akhir)))
      .toMatchObject({ ok: false, kode: "TAUTAN_KEDALUWARSA" });
  });
  it("berlaku_sampai shortens the life", async () => {
    const j = await buatTautan(k, CV, op, { hitung_ulang: true, berlaku_sampai: "2026-12-31T10:00:00+07:00" }, Z("2026-12-31T01:30:00.000Z"));
    expect(j.data.tautan_hitung.kedaluwarsa_pada).toBe("2026-12-31T03:00:00.000Z");
    expect((await buka(k, CV, j.data.tautan_hitung.id, Z("2026-12-31T02:59:00.000Z"))).ok).toBe(true);
    expect(await buka(k, CV, j.data.tautan_hitung.id, Z("2026-12-31T03:00:00.000Z"))).toMatchObject({ kode: "TAUTAN_KEDALUWARSA" });
  });
  it("a phone an hour behind: rows shifted by arrival minus waktu_kirim_ponsel, clamped to the arrival, all marked ([rev 3.56]: no selisih_jam_ms); WAKTU_PONSEL_DISESUAIKAN", async () => {
    const id = await buatTautanOk(k, CV, op, { hitung_ulang: true, area: ["Gudang"] }, Z("2026-12-31T02:00:00.000Z"));
    expect((await buka(k, CV, id, Z("2026-12-31T02:10:00.000Z"))).ok).toBe(true);
    const r = (diketik: string, qty: string): BarisKirim => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty, area: "Gudang", diketik_pada: diketik });
    const j = await kirim(k, CV, id, [r("2026-12-31T01:50:00.000Z", "1"), r("2026-12-31T00:30:00.000Z", "2"), r("2026-12-31T02:30:00.000Z", "3")],
      Z("2026-12-31T03:00:00.000Z"), { waktu_kirim_ponsel: "2026-12-31T02:00:00.000Z" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.peringatan).toEqual([{ kode: "WAKTU_PONSEL_DISESUAIKAN", pesan: "Jam ponsel tidak cocok, waktu disesuaikan", rincian: { jumlah_baris: 3 } }]);
    const b = await k.query("SELECT qty::text, diketik_pada, waktu_disesuaikan FROM baris_hitung WHERE tautan_hitung_id = $1 ORDER BY no_baris", [id]);
    expect(b.rows).toEqual([
      { qty: "1.000", diketik_pada: new Date("2026-12-31T02:50:00.000Z"), waktu_disesuaikan: true },
      // [rev 3.56] before the link was opened, inside the count (started 00:30Z): no longer raised to the opening
      { qty: "2.000", diketik_pada: new Date("2026-12-31T01:30:00.000Z"), waktu_disesuaikan: true },
      { qty: "3.000", diketik_pada: new Date("2026-12-31T03:00:00.000Z"), waktu_disesuaikan: true }]);
  });
  it("an offset within 2 minutes counts as none; a row typed before an unopened link was made keeps its time", async () => {
    const id = await buatTautanOk(k, CV, op, { hitung_ulang: true, area: ["Toko"] }, Z("2026-12-31T04:00:00.000Z"));
    const j = await kirim(k, CV, id, [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "4", area: "Toko", diketik_pada: "2026-12-31T04:30:00.000Z" },
      { barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "5", area: "Toko", diketik_pada: "2026-12-31T03:56:00.000Z" }],
    Z("2026-12-31T05:00:00.000Z"), { waktu_kirim_ponsel: "2026-12-31T05:01:30.000Z" });
    expect(j).toMatchObject({ ok: true, peringatan: [] });
    const b = await k.query("SELECT diketik_pada, waktu_disesuaikan FROM baris_hitung WHERE tautan_hitung_id = $1 ORDER BY no_baris", [id]);
    expect(b.rows).toEqual([{ diketik_pada: new Date("2026-12-31T04:30:00.000Z"), waktu_disesuaikan: false },
      { diketik_pada: new Date("2026-12-31T03:56:00.000Z"), waktu_disesuaikan: false }]);
    const t = await k.query("SELECT dibuka_pada, dipakai_pada FROM tautan_hitung WHERE id = $1", [id]);
    expect(t.rows[0]).toEqual({ dibuka_pada: new Date("2026-12-31T05:00:00.000Z"), dipakai_pada: new Date("2026-12-31T05:00:00.000Z") });
  });
  it("closed, approved: every link of the count is dead", async () => {
    const id = await buatTautanOk(k, CV, op, { hitung_ulang: true, area: ["Rak"] }, Z("2026-12-31T06:00:00.000Z"));
    expect((await tutup(k, CV, op, Z("2026-12-31T07:00:00.000Z"))).ok).toBe(true);
    expect(await buka(k, CV, id, Z("2026-12-31T07:01:00.000Z"))).toMatchObject({ kode: "TAUTAN_TIDAK_BERLAKU" });
    // [rev 3.10] (decision 247) no row was sent for Rak: declared empty
    const s = await setujui(k, CV, op, Z("2026-12-31T08:00:00.000Z"), { area_kosong: ["Rak"] });
    expect(s.ok, JSON.stringify(s.rincian)).toBe(true);
    expect(await buka(k, CV, id, Z("2026-12-31T08:01:00.000Z"))).toMatchObject({ kode: "TAUTAN_TIDAK_BERLAKU" });
  });
});

describe("what is stored", () => {
  it("no table, answer or log row holds a code (every text column of the database is searched)", async () => {
    expect(KODE.length).toBeGreaterThan(10);
    for (const kode of KODE) expect(kode).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const kolom = await k.query(`SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type IN ('text', 'jsonb', 'json', 'character varying')
        AND table_name IN (SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE')`);
    expect(kolom.rows.length).toBeGreaterThan(50);
    const temu: string[] = [];
    for (const { table_name: t, column_name: c } of kolom.rows) {
      const r = await k.query(`SELECT count(*)::int AS n FROM ${k.escapeIdentifier(t)} WHERE ${k.escapeIdentifier(c)}::text LIKE ANY ($1)`,
        [KODE.map((x) => `%${x}%`)]);
      if (r.rows[0].n > 0) temu.push(`${t}.${c}`);
    }
    expect(temu).toEqual([]);
    // the hash is there (the link was made), the code is not
    expect((await k.query("SELECT count(*)::int AS n FROM tautan_hitung WHERE kode_hash = $1", [hmac(KODE[0])])).rows[0].n).toBe(1);
  });
  it("every payload the database accepted parses with its packages/kontrak schema", async () => {
    const r = await zodTerima(k, ["mulai_opname", "buat_tautan_hitung", "tarik_tautan_hitung", "buka_tautan_hitung", "kirim_hitung",
      "tutup_hitung_opname", "setujui_opname", "batalkan_opname"]);
    expect(r.ditolak).toEqual([]);
    expect(r.aksi).toContain("kirim_hitung");
    void WIB; void pada; void mulai; void kirimOk;
  });
});
