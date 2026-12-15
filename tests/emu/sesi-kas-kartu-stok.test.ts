// [rev 3.25] (decisions 296, 297) The owner's three reads of baca.gql through the emulator: SesiKasTutup (the closed
// drawer sessions of a date range), MutasiSesiKas (the drawer rows of one session) and KartuStok (the stock movements
// of one item). Each is compared with what the database holds (direct SQL on posdb), on sessions, sales, cash rows and
// purchases made here through the connector's route A (AksiLangsung, the real clock); an open session is not a closed
// one; the date bounds are inclusive; paging is stable; only the owner reads (a senior, a cashier and a consultant are
// PERAN_TIDAK_BOLEH, a stranger BUKAN_ANGGOTA); the store in the variables bounds every row (store 2's sessions, drawer
// rows and movements never come back for the CV, also when asked by store 2's ids, and the other way round).
// Dates and the shared posdb: everything happens today (WIB, the real clock). Before the sessions are made, a CV or
// store 2 session left open is closed at its expected amount (as nota.test.ts does); the CV ends with today's session
// open (the next files keep it), store 2 with none. Two items of this file (one per store, fixed codes) are made once
// and found again; the stores' first stock batch (4.6 step 4a, needed by a purchase) is seeded once when missing, as
// pembelian.test.ts does. Every check compares with the database as it is, so rows of earlier runs do not matter.
// Every name and figure here is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2 } from "../../db/tests/isi-uji.ts";
import { isiStok } from "../../db/tests/jual-bantu.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let senior: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
let HARI = "";
let KEMARIN = "";
let BESOK = "";

/** The items of this file, one per store (made once on posdb). */
const BARANG = {
  cv: { toko: CV, kode: "EMU-KS-CV", nama: "Papan Uji Kartu", id: "", sj: "" },
  t2: { toko: TOKO2, kode: "EMU-KS-T2", nama: "Lem Uji Kartu", id: "", sj: "" },
};
const SUPPLIER_NAMA = "CV Emu Uji Kartu Stok";
let SUPPLIER = "";
/** The sessions made here: A (closed, with every kind of drawer row), B (closed, nothing in it), C (left open), T2 (store 2, closed). */
const SESI = { a: "", b: "", c: "", t2: "" };
let NOTA_A: J = {};
const MODAL_A = 400_000, MASUK_A = 10_000, KELUAR_A = 15_000, SETOR_A = 100_000, KURANG_A = 1_000;

/** An action through route A (AksiLangsung); the answer envelope. The payload is checked by its zod schema first. */
const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
const ok = async (p: Perangkat, aksi: string, muatan: unknown, toko = CV): Promise<J> => {
  const j = await langsung(p, aksi, muatan, toko);
  expect(j.ok, `${aksi} ${JSON.stringify(j)}`).toBe(true);
  return j.data;
};
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const baca = async (p: Perangkat, nama: string, v: J): Promise<J> => rapi(await kueri<J>(p.dc, nama, v));
/** A Timestamp as whole microseconds since 1970 (text), from the ISO text SQL Connect answers. */
const mikro = (s: string | null): string | null => {
  if (s === null) return null;
  const m = /^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/.exec(s);
  if (!m) throw new Error(`not a timestamp: ${s}`);
  return (BigInt(Date.parse(`${m[1]}${m[3]}`)) * 1000n + BigInt((m[2] ?? "").padEnd(6, "0").slice(0, 6))).toString();
};
/** The same in SQL. */
const MIKRO = (kolom: string) => `(extract(epoch FROM ${kolom}) * 1000000)::bigint::text`;
const teks = (x: unknown) => (x === null || x === undefined ? null : String(x));

/** Every page of a read (batas `n`), until a short page. */
async function semuaHalaman(nama: string, daftar: string, v: J, n: number): Promise<J[]> {
  const hasil: J[] = [];
  for (let lewati = 0; ; lewati += n) {
    const h = (await baca(pemilik, nama, { ...v, batas: n, lewati }))[daftar] as J[];
    hasil.push(...h);
    if (h.length < n) return hasil;
  }
}

/** Closes a session of `toko` left open (at its expected amount); returns nothing. */
async function tutupYangTerbuka(toko: string): Promise<void> {
  const s = await k.query(`SELECT s.id, s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id
      AND u.tempat = 'laci'), 0) AS seharusnya FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [toko]);
  if (s.rows[0]) await ok(pemilik, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) }, toko);
}

/** The item of this file in its store (made once): id and its one selling unit, with prices. */
async function pastikanBarang(b: typeof BARANG.cv): Promise<void> {
  const ada = await k.query(`SELECT b.id, s.id AS sj FROM barang b JOIN satuan_jual s ON s.barang_id = b.id WHERE b.toko_id = $1 AND b.kode = $2`,
    [b.toko, b.kode]);
  if (ada.rows[0]) {
    b.id = ada.rows[0].id; b.sj = ada.rows[0].sj;
    return;
  }
  const x = await ok(pemilik, "simpan_barang", { versi: 1, barang: { id: null, kode: b.kode, nama: b.nama, kategori: "Uji", satuan_dasar: "lembar" },
    satuan: [{ id: null, satuan: "lembar", isi: "1" }] }, b.toko);
  b.id = x.barang.id; b.sj = x.satuan[0].id;
  await ok(pemilik, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: b.sj, tingkat: "standar", harga: 50_000 },
    { satuan_jual_id: b.sj, tingkat: "tukang", harga: 48_000 }, { satuan_jual_id: b.sj, tingkat: "langganan", harga: 47_000 }] }, b.toko);
}

/** A purchase on tempo of `qty` of `b` at 30,000 (the total from TOTAL_BEDA when the tax makes it differ). */
async function beli(b: typeof BARANG.cv, qty: string): Promise<J> {
  const m = { versi: 1, supplier_id: SUPPLIER, nomor_nota: `EMU-KS-${TAG}-${b.kode}`, tanggal_nota: HARI, tanggal_terima: HARI, cara_bayar: "tempo",
    harga_termasuk_ppn: false, total_tampil: Number(qty) * 30_000, catatan: null,
    baris: [{ barang_id: b.id, satuan_jual_id: b.sj, qty, harga_satuan: 30_000 }] };
  let j = await langsung(pemilik, "simpan_pembelian", m, b.toko);
  if (j.kode === "TOTAL_BEDA") j = await langsung(pemilik, "simpan_pembelian", { ...m, total_tampil: j.rincian.total }, b.toko);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data;
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  const h = (await k.query("SELECT tanggal_wib(now())::text AS h, (tanggal_wib(now()) - 1)::text AS k, (tanggal_wib(now()) + 1)::text AS b")).rows[0];
  [HARI, KEMARIN, BESOK] = [h.h, h.k, h.b];
  // the stores' first stock batch (4.6 step 4a), once on posdb
  if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [CV])).rowCount === 0) await isiStok(k, CV, BRG.trip, "10", 150_000);
  if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [TOKO2])).rowCount === 0) await isiStok(k, TOKO2, BRG.cat, "5", 200_000);
  await pastikanBarang(BARANG.cv);
  await pastikanBarang(BARANG.t2);
  const s = await k.query("SELECT id FROM supplier WHERE nama = $1", [SUPPLIER_NAMA]);
  SUPPLIER = s.rows[0]?.id ?? (await ok(pemilik, "simpan_supplier", { versi: 1, supplier: { id: null, nama: SUPPLIER_NAMA, pkp: false,
    harga_termasuk_ppn: false, tempo_hari: 30 } })).supplier.id;
  // stock in: a purchase in each store (movements 'pembelian')
  await beli(BARANG.cv, "6");
  await beli(BARANG.t2, "4");

  // the CV: session A with a cash sale, a cash-in, a cash-out and a bank deposit, closed 1,000 short with a note
  await tutupYangTerbuka(CV);
  SESI.a = (await ok(kasir, "buka_sesi_kas", { versi: 1, modal_awal: MODAL_A, catatan: null })).sesi_kas.id;
  const nota = (total: number) => ({ versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: [{ barang_id: BARANG.cv.id, satuan_jual_id: BARANG.cv.sj, qty: "2", harga_manual: null }], diskon_nota: null, ongkir: 0,
    persetujuan_ongkir_id: null, pembayaran: [{ metode: "tunai", jumlah: total, uang_diterima: null, referensi: null }],
    persetujuan_tempo_id: null, komisi: null, total_tampil: total, minta_cetak: false, salinan: null, perangkat: null, catatan: `Kartu ${TAG}` });
  const coba = await langsung(kasir, "simpan_nota", nota(1));
  expect(coba.kode, JSON.stringify(coba)).toBe("HARGA_BERUBAH");
  NOTA_A = (await ok(kasir, "simpan_nota", nota(coba.rincian.total))).nota;
  await ok(kasir, "catat_kas_masuk", { versi: 1, jenis: "kas_masuk_lain", jumlah: MASUK_A, catatan: `Titipan ${TAG}` });
  await ok(kasir, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: KELUAR_A, catatan: `Parkir ${TAG}` });
  await ok(kasir, "setor_bank", { versi: 1, jumlah: SETOR_A, referensi: `SB-${TAG}`, catatan: null });
  const seharusnyaA = MODAL_A + Number(NOTA_A.total) + MASUK_A - KELUAR_A - SETOR_A;
  await ok(kasir, "tutup_sesi_kas", { versi: 1, sesi_kas_id: SESI.a, uang_dihitung: seharusnyaA - KURANG_A, catatan: `Kurang uji ${TAG}` });
  // session B: opened and closed with nothing in it; session C: opened with one cash-in and left open
  SESI.b = (await ok(kasir, "buka_sesi_kas", { versi: 1, modal_awal: 250_000 })).sesi_kas.id;
  await ok(kasir, "tutup_sesi_kas", { versi: 1, sesi_kas_id: SESI.b, uang_dihitung: 250_000 });
  SESI.c = (await ok(kasir, "buka_sesi_kas", { versi: 1, modal_awal: 300_000 })).sesi_kas.id;
  await ok(kasir, "catat_kas_masuk", { versi: 1, jumlah: 5_000, catatan: `Sesi terbuka ${TAG}` });

  // store 2: a session with a cash-in and a cash-out, closed even (its owner is the only member of the seeded users)
  await tutupYangTerbuka(TOKO2);
  SESI.t2 = (await ok(pemilik, "buka_sesi_kas", { versi: 1, modal_awal: 200_000 }, TOKO2)).sesi_kas.id;
  await ok(pemilik, "catat_kas_masuk", { versi: 1, jumlah: 7_000, catatan: `Toko dua ${TAG}` }, TOKO2);
  await ok(pemilik, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 2_000, catatan: `Toko dua ${TAG}` }, TOKO2);
  await ok(pemilik, "tutup_sesi_kas", { versi: 1, sesi_kas_id: SESI.t2, uang_dihitung: 205_000, catatan: `Tutup toko dua ${TAG}` }, TOKO2);
}, 180_000);
afterAll(async () => {
  await Promise.all([pemilik, senior, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

/** The closed sessions of `toko` dated dari..sampai as SesiKasTutup must give them, straight from sesi_kas and mutasi_uang. */
async function sesiDb(toko: string, dari: string, sampai: string): Promise<J[]> {
  const r = await k.query(`SELECT s.id, s.tanggal::text AS tanggal, s.dibuka_oleh, ${MIKRO("s.dibuka_pada")} AS dibuka_pada,
      s.modal_awal::text AS modal_awal, s.uang_seharusnya::text AS uang_seharusnya,
      coalesce(sum(u.jumlah) FILTER (WHERE u.jenis = 'penjualan'), 0)::text AS penjualan,
      coalesce(sum(u.jumlah) FILTER (WHERE u.jenis IN ('pelunasan_tempo', 'pelunasan_piutang_awal')), 0)::text AS pelunasan,
      coalesce(sum(u.jumlah) FILTER (WHERE u.jenis = 'kas_masuk_lain'), 0)::text AS kas_masuk,
      coalesce(sum(u.jumlah) FILTER (WHERE u.jenis IN ('pengembalian', 'biaya', 'pembelian_tunai', 'prive', 'komisi_dibayar', 'kas_keluar_lain',
        'bayar_supplier')), 0)::text AS kas_keluar,
      coalesce(sum(u.jumlah) FILTER (WHERE u.jenis = 'setor_bank'), 0)::text AS setor_bank,
      coalesce(sum(u.jumlah) FILTER (WHERE u.jenis = 'pindah'), 0)::text AS pindah,   -- rev 3.49
      ${MIKRO("s.ditutup_pada")} AS ditutup_pada, s.ditutup_oleh, s.uang_dihitung::text AS uang_dihitung, s.selisih::text AS selisih,
      s.catatan_tutup, s.tutup_otomatis
    FROM sesi_kas s LEFT JOIN mutasi_uang u ON u.sesi_kas_id = s.id AND u.tempat = 'laci'
    WHERE s.toko_id = $1 AND s.ditutup_pada IS NOT NULL AND s.tanggal BETWEEN $2::date AND $3::date
    GROUP BY s.id ORDER BY s.ditutup_pada DESC, s.id ASC`, [toko, dari, sampai]);
  return r.rows.map((x) => ({ ...x }));
}
/** A SesiKasTutup row in the shape of sesiDb. */
const sesiBaca = (x: J): J => ({ id: x.sesiKasId, tanggal: x.tanggal, dibuka_oleh: x.dibukaOleh, dibuka_pada: mikro(x.dibukaPada),
  modal_awal: teks(x.modalAwal), uang_seharusnya: teks(x.uangSeharusnya), penjualan: teks(x.penjualanTunai), pelunasan: teks(x.pelunasan),
  kas_masuk: teks(x.kasMasuk), kas_keluar: teks(x.kasKeluar), setor_bank: teks(x.setorBank), pindah: teks(x.pindah), ditutup_pada: mikro(x.ditutupPada),
  ditutup_oleh: x.ditutupOleh, uang_dihitung: teks(x.uangDihitung), selisih: teks(x.selisih), catatan_tutup: x.catatanTutup,
  tutup_otomatis: x.tutupOtomatis });
const KOLOM_SESI = ["catatanTutup", "dibukaOleh", "dibukaPada", "ditutupOleh", "ditutupPada", "kasKeluar", "kasMasuk", "modalAwal", "pelunasan",
  "penjualanTunai", "pindah", "selisih", "sesiKasId", "setorBank", "tanggal", "tutupOtomatis", "uangDihitung", "uangSeharusnya"];  // tutupOtomatis: rev 3.38; pindah: rev 3.49
const sesiTutup = async (toko: string, dari: string, sampai: string, batas = 1000, lewati = 0): Promise<J[]> =>
  (await baca(pemilik, "SesiKasTutup", { toko, dari, sampai, batas, lewati })).vSesiKases as J[];

describe("SesiKasTutup", () => {
  it("gives exactly the store's closed sessions of today, every field (signed sums and the closing note) as the database holds them", async () => {
    const r = await sesiTutup(CV, HARI, HARI);
    expect(r.length).toBeGreaterThanOrEqual(2);
    for (const x of r) expect(Object.keys(x).sort()).toEqual(KOLOM_SESI);
    expect(r.map(sesiBaca)).toEqual(await sesiDb(CV, HARI, HARI));
  });

  it("session A by hand: the float, the sale, +cash-in, −cash-out, −deposit (signed as stored), counted 1,000 short, with its note", async () => {
    const a = (await sesiTutup(CV, HARI, HARI)).find((x) => x.sesiKasId === SESI.a)!;
    const seharusnya = MODAL_A + Number(NOTA_A.total) + MASUK_A - KELUAR_A - SETOR_A;
    expect(sesiBaca(a)).toMatchObject({ tanggal: HARI, dibuka_oleh: KASIR, ditutup_oleh: KASIR, modal_awal: String(MODAL_A),
      penjualan: String(NOTA_A.total), pelunasan: "0", kas_masuk: String(MASUK_A), kas_keluar: String(-KELUAR_A), setor_bank: String(-SETOR_A),
      uang_seharusnya: String(seharusnya), uang_dihitung: String(seharusnya - KURANG_A), selisih: String(-KURANG_A),
      catatan_tutup: `Kurang uji ${TAG}` });
    const b = (await sesiTutup(CV, HARI, HARI)).find((x) => x.sesiKasId === SESI.b)!;
    expect(sesiBaca(b)).toMatchObject({ modal_awal: "250000", penjualan: "0", kas_masuk: "0", kas_keluar: "0", setor_bank: "0",
      uang_seharusnya: "250000", uang_dihitung: "250000", selisih: "0", catatan_tutup: null });
  });

  it("an open session is not in it, whatever the range", async () => {
    expect((await k.query("SELECT toko_terbuka FROM sesi_kas WHERE id = $1", [SESI.c])).rows[0].toko_terbuka).toBe(CV);
    for (const [dari, sampai] of [[HARI, HARI], [KEMARIN, BESOK], ["2000-01-01", "2099-12-31"]] as const) {
      expect((await sesiTutup(CV, dari, sampai)).some((x) => x.sesiKasId === SESI.c), `${dari}..${sampai}`).toBe(false);
    }
  });

  it("the bounds are inclusive: today..today and yesterday..today hold today's sessions; tomorrow.. and ..yesterday do not", async () => {
    const ada = async (dari: string, sampai: string) => (await sesiTutup(CV, dari, sampai)).map((x) => x.sesiKasId);
    expect(await ada(HARI, HARI)).toEqual(expect.arrayContaining([SESI.a, SESI.b]));
    expect(await ada(KEMARIN, HARI)).toEqual(expect.arrayContaining([SESI.a, SESI.b]));
    expect(await ada(HARI, BESOK)).toEqual(expect.arrayContaining([SESI.a, SESI.b]));
    expect((await ada(BESOK, BESOK)).filter((x) => [SESI.a, SESI.b].includes(x))).toEqual([]);
    expect((await ada("2000-01-01", KEMARIN)).filter((x) => [SESI.a, SESI.b].includes(x))).toEqual([]);
    // and each range equals the database's
    for (const [dari, sampai] of [[KEMARIN, HARI], [BESOK, BESOK], [KEMARIN, KEMARIN]] as const) {
      expect((await sesiTutup(CV, dari, sampai)).map(sesiBaca), `${dari}..${sampai}`).toEqual(await sesiDb(CV, dari, sampai));
    }
  });

  it("paging is stable: pages of 1 and of 2 put together are the whole list, twice the same", async () => {
    const semua = await sesiTutup(CV, KEMARIN, HARI);
    expect(semua.length).toBeGreaterThanOrEqual(2);
    const v = { toko: CV, dari: KEMARIN, sampai: HARI };
    expect(await semuaHalaman("SesiKasTutup", "vSesiKases", v, 1)).toEqual(semua);
    expect(await semuaHalaman("SesiKasTutup", "vSesiKases", v, 2)).toEqual(semua);
    expect(await semuaHalaman("SesiKasTutup", "vSesiKases", v, 2)).toEqual(semua);
    expect(await sesiTutup(CV, KEMARIN, HARI, 1, semua.length)).toEqual([]);
  });

  it("the store bounds the list: the CV's never holds store 2's session, store 2's holds its own only, each equal to the database", async () => {
    const cv = (await sesiTutup(CV, HARI, HARI)).map((x) => x.sesiKasId);
    const t2 = await sesiTutup(TOKO2, HARI, HARI);
    expect(cv).not.toContain(SESI.t2);
    expect(t2.map((x) => x.sesiKasId)).toContain(SESI.t2);
    expect(t2.map((x) => x.sesiKasId)).not.toEqual(expect.arrayContaining([SESI.a]));
    expect(t2.map(sesiBaca)).toEqual(await sesiDb(TOKO2, HARI, HARI));
    expect(sesiBaca(t2.find((x) => x.sesiKasId === SESI.t2)!)).toMatchObject({ modal_awal: "200000", kas_masuk: "7000", kas_keluar: "-2000",
      uang_seharusnya: "205000", selisih: "0", catatan_tutup: `Tutup toko dua ${TAG}` });
    const db = (await k.query("SELECT DISTINCT toko_id FROM sesi_kas WHERE id = ANY($1::uuid[])", [cv])).rows;
    expect(db).toEqual([{ toko_id: CV }]);
  });
});

/** The drawer rows of a session as MutasiSesiKas must give them for `toko`. */
async function mutasiDb(toko: string, sesi: string): Promise<J[]> {
  const r = await k.query(`SELECT u.id, u.jenis, u.jumlah::text AS jumlah, u.catatan, ${MIKRO("u.waktu")} AS waktu, u.dibuat_oleh,
      u.nota_id, n.nomor AS nota_nomor
    FROM mutasi_uang u LEFT JOIN nota n ON n.id = u.nota_id
    WHERE u.toko_id = $1 AND u.sesi_kas_id = $2 AND u.tempat = 'laci' ORDER BY u.waktu, u.dibuat_pada, u.id`, [toko, sesi]);
  return r.rows.map((x) => ({ ...x }));
}
const mutasiBaca = (x: J): J => ({ id: x.id, jenis: x.jenis, jumlah: teks(x.jumlah), catatan: x.catatan, waktu: mikro(x.waktu),
  dibuat_oleh: x.dibuatOleh, nota_id: x.nota?.id ?? null, nota_nomor: x.nota?.nomor ?? null });
const mutasiSesi = async (toko: string, sesi: string, p = pemilik): Promise<J[]> =>
  (await baca(p, "MutasiSesiKas", { toko, sesi })).mutasiUangs as J[];

describe("MutasiSesiKas", () => {
  it("session A: the drawer rows in time order, signed, with the sale's nota; the deposit's bank row is not a drawer row", async () => {
    const r = await mutasiSesi(CV, SESI.a);
    expect(r.map(mutasiBaca)).toEqual(await mutasiDb(CV, SESI.a));
    expect(r.map((x) => [x.jenis, teks(x.jumlah), x.dibuatOleh])).toEqual([["penjualan", String(NOTA_A.total), KASIR],
      ["kas_masuk_lain", String(MASUK_A), KASIR], ["biaya", String(-KELUAR_A), KASIR], ["setor_bank", String(-SETOR_A), KASIR]]);
    expect(r[0]!.nota).toEqual({ id: NOTA_A.id, nomor: NOTA_A.nomor });
    expect(r.slice(1).map((x) => x.nota)).toEqual([null, null, null]);
  });

  it("an empty session gives []; the open session C gives its own row; store 2's session read on store 2", async () => {
    expect(await mutasiSesi(CV, SESI.b)).toEqual([]);
    const c = await mutasiSesi(CV, SESI.c);
    expect(c.map(mutasiBaca)).toEqual(await mutasiDb(CV, SESI.c));
    expect(c.map((x) => [x.jenis, teks(x.jumlah), x.catatan])).toEqual([["kas_masuk_lain", "5000", `Sesi terbuka ${TAG}`]]);
    const t2 = await mutasiSesi(TOKO2, SESI.t2);
    expect(t2.map(mutasiBaca)).toEqual(await mutasiDb(TOKO2, SESI.t2));
    expect(t2.map((x) => [x.jenis, teks(x.jumlah)])).toEqual([["kas_masuk_lain", "7000"], ["biaya", "-2000"]]);
  });

  it("the store bounds the rows: the CV's id with store 2's session gives no row, and store 2's id with the CV's session neither", async () => {
    expect((await mutasiDb(TOKO2, SESI.t2)).length).toBe(2);
    expect(await mutasiSesi(CV, SESI.t2)).toEqual([]);
    expect(await mutasiSesi(TOKO2, SESI.a)).toEqual([]);
    expect(await mutasiSesi(TOKO2, SESI.c)).toEqual([]);
    // an unknown session id: no row either
    expect(await mutasiSesi(CV, randomUUID())).toEqual([]);
  });
});

/** The movements of an item as KartuStok must give them for `toko`. */
async function kartuDb(toko: string, barang: string): Promise<J[]> {
  const r = await k.query(`SELECT m.id, m.tanggal::text AS tanggal, ${MIKRO("m.waktu")} AS waktu, m.jenis, m.qty::numeric AS qty,
      m.biaya_satuan::text AS biaya_satuan, m.nilai::text AS nilai, m.terbuka, m.biaya_sementara, m.alasan, m.retur_toqoo, m.dibuat_oleh,
      m.nota_id, n.nomor AS nota_nomor
    FROM mutasi_stok m LEFT JOIN nota n ON n.id = m.nota_id
    WHERE m.toko_id = $1 AND m.barang_id = $2 ORDER BY m.waktu DESC, m.dibuat_pada DESC, m.id DESC`, [toko, barang]);
  return r.rows.map((x) => ({ ...x, qty: Number(x.qty) }));
}
const kartuBaca = (x: J): J => ({ id: x.id, tanggal: x.tanggal, waktu: mikro(x.waktu), jenis: x.jenis, qty: Number(x.qty),
  biaya_satuan: teks(x.biayaSatuan), nilai: teks(x.nilai), terbuka: x.terbuka, biaya_sementara: x.biayaSementara, alasan: x.alasan,
  retur_toqoo: x.returToqoo, dibuat_oleh: x.dibuatOleh, nota_id: x.nota?.id ?? null, nota_nomor: x.nota?.nomor ?? null });
const kartu = async (toko: string, barang: string, batas = 1000, lewati = 0): Promise<J[]> =>
  (await baca(pemilik, "KartuStok", { toko, barang, batas, lewati })).mutasiStoks as J[];

describe("KartuStok", () => {
  it("the CV's item: every movement, newest first, each field as the database holds it; today's sale and purchase on top", async () => {
    const r = await kartu(CV, BARANG.cv.id);
    expect(r.map(kartuBaca)).toEqual(await kartuDb(CV, BARANG.cv.id));
    expect(r.slice(0, 2).map((x) => [x.jenis, Number(x.qty), x.tanggal])).toEqual([["penjualan", -2, HARI], ["pembelian", 6, HARI]]);
    expect(r[0]!.nota).toEqual({ id: NOTA_A.id, nomor: NOTA_A.nomor });
    expect([teks(r[1]!.biayaSatuan), teks(r[1]!.nilai)]).toEqual(["30000", "180000"]);
  });

  it("paging is stable: pages of 1 put together are the whole card", async () => {
    const semua = await kartu(CV, BARANG.cv.id);
    expect(await semuaHalaman("KartuStok", "mutasiStoks", { toko: CV, barang: BARANG.cv.id }, 1)).toEqual(semua);
    expect(await kartu(CV, BARANG.cv.id, 1, semua.length)).toEqual([]);
  });

  it("the store bounds the card: each store's item has movements, yet asked through the other store's id it gives none", async () => {
    const t2 = await kartu(TOKO2, BARANG.t2.id);
    expect(t2.length).toBeGreaterThan(0);
    expect(t2.map(kartuBaca)).toEqual(await kartuDb(TOKO2, BARANG.t2.id));
    expect(await kartu(CV, BARANG.t2.id)).toEqual([]);
    expect(await kartu(TOKO2, BARANG.cv.id)).toEqual([]);
    // and the CV's own card is the CV's rows only
    const cv = (await kartu(CV, BARANG.cv.id)).map((x) => x.id);
    expect((await k.query("SELECT DISTINCT toko_id FROM mutasi_stok WHERE id = ANY($1::uuid[])", [cv])).rows).toEqual([{ toko_id: CV }]);
  });
});

describe("only the owner reads the three", () => {
  const VAR: [string, () => J][] = [
    ["SesiKasTutup", () => ({ toko: CV, dari: KEMARIN, sampai: HARI, batas: 10, lewati: 0 })],
    ["MutasiSesiKas", () => ({ toko: CV, sesi: SESI.a })],
    ["KartuStok", () => ({ toko: CV, barang: BARANG.cv.id, batas: 10, lewati: 0 })],
  ];
  it.each(VAR)("%s: a kasir_senior, a kasir and a konsultan are PERAN_TIDAK_BOLEH; a stranger BUKAN_ANGGOTA", async (nama, v) => {
    for (const p of [senior, kasir, konsultan]) expect((await galat(kueri(p.dc, nama, v()))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await galat(kueri(luar.dc, nama, v()))).message).toContain("BUKAN_ANGGOTA");
    // a CV cashier asking with store 2's id is no member there
    expect((await galat(kueri(kasir.dc, nama, { ...v(), toko: TOKO2 }))).message).toContain("BUKAN_ANGGOTA");
  });
});
