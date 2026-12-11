// [rev 3.30, decision 302] NotaById and NotaByNomor through the real connector (baca.gql) where a store's reports
// are the owner's only (laporan_pemilik_saja): a kasir or konsultan opens only a nota they saved themselves; pemilik
// and kasir_senior open any; a nota the caller may not open reads as an empty `notas`, the same answer as for an id
// or number the store never had (no oracle). With the switch off (the CV) nothing changes. The membership check
// before the read is unchanged: a switched-off membership is BUKAN_ANGGOTA, also a senior one, and a senior role in
// the other store unlocks nothing here.
// [rev 3.32, decision 304] The other doors follow the same rule: NotaByKunci (the device key), RiwayatHariIni (the list
// that hands out ids and keys) and minta_cetak for a nota (a reprint lands the whole nota in AntrianCetak).
//
// posdb and the dates, as keranjang.test.ts (whose setup this repeats, idempotently, once on posdb):
//   * store 2 (laporan_pemilik_saja true in the seeded world) sells from 2026-12-01 with a tax row (pkp false) from
//     that day; the CV keeps the switch off. Neither switch is changed here.
//   * the users of this file are invented and made once on posdb by the owner (simpan_pengguna, ubah_keanggotaan on
//     the time-shifted test entry); their Auth accounts are made each run.
//   * store 2's notas sell an item of this file (fixed code) topped up with opening stock of its own batch; the CV's
//     sell one seeded item; every nota is paid by transfer, so no drawer is opened. Keys are fresh each run.
// Every name and figure here is invented.
import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KONSULTAN, PEMILIK, SJ, TOKO2, W0, aksiOk } from "../../db/tests/isi-uji.ts";
import { rutin } from "../../db/tests/jual-bantu.ts";
import { type HasilNotaById, notaDariBaca } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** The users of this file (invented). */
const U = {
  kasirA: "uid-nsd-kasir-a",        // kasir of both stores: saves the notas
  kasirB: "uid-nsd-kasir-b",        // kasir of both stores: the colleague
  senior: "uid-nsd-senior",         // kasir_senior of store 2
  konsultan: "uid-nsd-konsultan",   // konsultan of store 2
  dua: "uid-nsd-senior-cv",         // kasir of store 2, kasir_senior of the CV only
  kasirMati: "uid-nsd-kasir-mati",  // kasir of store 2, membership switched off
  seniorMati: "uid-nsd-senior-mati", // kasir_senior of store 2, membership switched off
};
const ANGGOTA: [uid: string, nama: string, toko: string, peran: string, aktif: boolean][] = [
  [U.kasirA, "Kasir A Nota Sendiri Uji", TOKO2, "kasir", true], [U.kasirA, "Kasir A Nota Sendiri Uji", CV, "kasir", true],
  [U.kasirB, "Kasir B Nota Sendiri Uji", TOKO2, "kasir", true], [U.kasirB, "Kasir B Nota Sendiri Uji", CV, "kasir", true],
  [U.senior, "Senior Nota Sendiri Uji", TOKO2, "kasir_senior", true],
  [U.konsultan, "Konsultan Nota Sendiri Uji", TOKO2, "konsultan", true],
  [U.dua, "Senior CV Nota Sendiri Uji", TOKO2, "kasir", true], [U.dua, "Senior CV Nota Sendiri Uji", CV, "kasir_senior", true],
  [U.kasirMati, "Kasir Nonaktif Nota Sendiri Uji", TOKO2, "kasir", false],
  [U.seniorMati, "Senior Nonaktif Nota Sendiri Uji", TOKO2, "kasir_senior", false],
];
/** Store 2's first selling day on posdb (as keranjang.test.ts sets it). */
const MULAI_T2 = "2026-12-01";
/** The store 2 item of this file. */
const ITEM = { kode: "EMU-NSD-A", nama: "Dempul Uji Nota Sendiri", satuan: "kaleng", harga: [80_000, 78_000, 76_000], biaya: 50_000, barang: "", sj: "" };

let k: pg.Client;
const p: Record<keyof typeof U | "pemilik" | "konsultanCv", Perangkat> = {} as never;

/** World preparation on the time-shifted test entry (as isi-uji.ts seeds the world), with a fresh key. */
const siapkan = (uid: string, toko: string, aksi: string, muatan: unknown) => aksiOk(k, uid, toko, aksi, muatan, { waktu: W0, kunci: randomUUID() });
/** Route A (AksiLangsung): the answer envelope. */
const langsung = (d: Perangkat, aksi: string, muatan: unknown, kunci: string, toko: string) =>
  mutasi<{ hasil: { jawaban: J } }>(d.dc, "AksiLangsung", { aksi, toko, kunci, muatan }).then((x) => x.hasil.jawaban);

const muatanNota = (toko: string, total: number) => ({
  versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null, diskon_nota: null,
  baris: [toko === TOKO2 ? { barang_id: ITEM.barang, satuan_jual_id: ITEM.sj, qty: "1", harga_manual: null }
    : { barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1", harga_manual: null }],
  ongkir: 0, persetujuan_ongkir_id: null, persetujuan_tempo_id: null, komisi: null, minta_cetak: false, salinan: null,
  perangkat: "uji-emu-nota-sendiri", catatan: null, total_tampil: total,
  pembayaran: [{ metode: "transfer", jumlah: total, uang_diterima: null, referensi: `TRF-NSD-${randomUUID().slice(0, 8)}` }],
});
/** Saves a nota as a device does: total 1 first, then the database's total from HARGA_BERUBAH, same key. */
async function simpan(d: Perangkat, toko: string): Promise<J> {
  const kunci = randomUUID();
  const a = await langsung(d, "simpan_nota", muatanNota(toko, 1), kunci, toko);
  expect(a.kode, JSON.stringify(a)).toBe("HARGA_BERUBAH");
  const b = await langsung(d, "simpan_nota", muatanNota(toko, a.rincian.total), kunci, toko);
  expect(b, JSON.stringify(b)).toMatchObject({ ok: true, kode: "OK" });
  return b.data.nota;
}
const byId = (d: Perangkat, toko: string, id: string) => kueri<HasilNotaById>(d.dc, "NotaById", { toko, id });
const byNomor = (d: Perangkat, toko: string, nomor: string) => kueri<HasilNotaById>(d.dc, "NotaByNomor", { toko, nomor });

/** The user `uid` exists and holds exactly (peran, aktif) in `toko`; made once on posdb by the owner. */
async function pastikanAnggota(uid: string, nama: string, toko: string, peran: string, aktif: boolean): Promise<void> {
  if ((await k.query("SELECT 1 FROM pengguna WHERE uid = $1", [uid])).rowCount === 0) {
    await siapkan(PEMILIK, toko, "simpan_pengguna", { versi: 1, uid, nama });
  }
  const a = await k.query("SELECT peran, aktif FROM keanggotaan_toko WHERE pengguna_uid = $1 AND toko_id = $2", [uid, toko]);
  if (a.rows[0]?.peran !== peran || a.rows[0]?.aktif !== aktif) {
    await siapkan(PEMILIK, toko, "ubah_keanggotaan", { versi: 1, pengguna_uid: uid, peran, aktif });
  }
}
const sisa = async (barang: string) =>
  (await k.query("SELECT coalesce(sum(qty_sisa), 0)::numeric(14,3)::text AS s FROM lapisan_stok WHERE barang_id = $1", [barang])).rows[0].s as string;
/** The item of this file (created once on posdb, prices from W0), topped up to at least 20 units at its one cost. */
async function pastikanBarang(): Promise<void> {
  const cari = () => k.query("SELECT b.id, s.id AS sj FROM barang b JOIN satuan_jual s ON s.barang_id = b.id WHERE b.kode = $1", [ITEM.kode]);
  let b = await cari();
  if (b.rowCount === 0) {
    const j = await siapkan(PEMILIK, TOKO2, "simpan_barang", { versi: 1,
      barang: { id: null, kode: ITEM.kode, nama: ITEM.nama, kategori: "Uji", satuan_dasar: ITEM.satuan }, satuan: [{ id: null, satuan: ITEM.satuan, isi: "1" }] });
    const sj = (j.data.satuan as J[])[0]!.id as string;
    await siapkan(PEMILIK, TOKO2, "ubah_harga", { versi: 1, harga: [
      { satuan_jual_id: sj, tingkat: "standar", harga: ITEM.harga[0] }, { satuan_jual_id: sj, tingkat: "tukang", harga: ITEM.harga[1] },
      { satuan_jual_id: sj, tingkat: "langganan", harga: ITEM.harga[2] }] });
    b = await cari();
  }
  ITEM.barang = b.rows[0].id; ITEM.sj = b.rows[0].sj;
  if (Number(await sisa(ITEM.barang)) < 20) await isiStokUnik(TOKO2, ITEM.barang, "20", ITEM.biaya);
}
/** An opening-stock layer as keranjang.test.ts isiStokUnik writes it (owner rows inside pos.rutin), with a batch of its own. */
async function isiStokUnik(toko: string, barang: string, qty: string, biaya: number, waktu = "2026-11-25T03:00:00.000Z"): Promise<void> {
  await rutin(k, async () => {
    const b = await k.query(`INSERT INTO batch_saldo_awal (id, toko_id, jenis, nomor_batch, berkas_sha256, jumlah_baris, total_qty,
        total_nilai, catatan, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, 'stok', $2, $3, 1, $4::numeric, round($4::numeric * $5::bigint)::bigint, NULL, $6, $7) RETURNING id`,
      [toko, `NSD-${randomUUID().slice(0, 8)}`, randomBytes(32).toString("hex"), qty, biaya, PEMILIK, waktu]);
    const l = await k.query(`INSERT INTO lapisan_stok (id, toko_id, barang_id, sumber, batch_saldo_awal_id, tanggal_masuk, qty_masuk,
        qty_sisa, biaya_satuan, biaya_tambahan, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, 'saldo_awal', $3, tanggal_wib($6::timestamptz), $4, $4, $5, 0, $6) RETURNING id`,
      [toko, barang, b.rows[0].id, qty, biaya, waktu]);
    await k.query(`INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty, biaya_satuan, nilai,
        terbuka, biaya_sementara, batch_saldo_awal_id, retur_toqoo, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, $3, tanggal_wib($7::timestamptz), $7, 'saldo_awal', $4::numeric, $5::bigint,
        bagi_bulat($4::numeric * 1000 * $5::bigint, 1000), false, false, $6, false, $8, $7)`,
      [toko, barang, l.rows[0].id, qty, biaya, b.rows[0].id, waktu, PEMILIK]);
  });
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  const hari = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t as string;
  // store 2 sells from MULAI_T2 with its own tax row (not PKP): once on posdb, as keranjang.test.ts
  const t = (await k.query("SELECT mulai_jual::text AS m FROM toko WHERE id = $1", [TOKO2])).rows[0];
  if (t.m > MULAI_T2) await siapkan(PEMILIK, TOKO2, "simpan_toko", { versi: 1, mulai_jual: MULAI_T2 });
  if ((await k.query("SELECT 1 FROM pengaturan_pajak WHERE toko_id = $1 AND berlaku_mulai <= $2::date", [TOKO2, hari])).rowCount === 0) {
    await siapkan(PEMILIK, TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: MULAI_T2, pkp: false });
  }
  // the premise of this file: store 2's reports are the owner's only, the CV's are not
  const s = (await k.query("SELECT id, laporan_pemilik_saja AS l FROM toko WHERE id = ANY($1::uuid[])", [[CV, TOKO2]])).rows;
  expect(Object.fromEntries(s.map((r) => [r.id, r.l]))).toEqual({ [CV]: false, [TOKO2]: true });
  for (const [uid, nama, toko, peran, aktif] of ANGGOTA) await pastikanAnggota(uid, nama, toko, peran, aktif);
  await pastikanBarang();
  await pastikanAkun(Object.values(U));
  const kunci = Object.keys(U) as (keyof typeof U)[];
  const d = await Promise.all([...kunci.map((x) => masuk(U[x])), masuk(PEMILIK), masuk(KONSULTAN)]);
  kunci.forEach((x, i) => { p[x] = d[i]!; });
  p.pemilik = d[kunci.length]!;
  p.konsultanCv = d[kunci.length + 1]!;
}, 120_000);
afterAll(async () => {
  await Promise.all(Object.values(p).map((d) => d?.tutup()));
  await k?.end();
});

describe("[rev 3.30, decision 302] store 2 (reports the owner's only)", () => {
  let nota: J;
  let kosongId: HasilNotaById;
  let kosongNomor: HasilNotaById;
  beforeAll(async () => {
    nota = await simpan(p.kasirA, TOKO2);
    expect(nota).toMatchObject({ toko_id: TOKO2, kasir_uid: U.kasirA });
    // the answers for an id and a number store 2 never had (a colleague reads with the same membership)
    kosongId = await byId(p.kasirB, TOKO2, randomUUID());
    kosongNomor = await byNomor(p.kasirB, TOKO2, `${nota.nomor}9`);
    expect(kosongId.notas).toEqual([]);
    expect(kosongNomor.notas).toEqual([]);
  });

  it("the kasir who saved it reads it by id and by number, the same nota (5.4)", async () => {
    expect(notaDariBaca(await byId(p.kasirA, TOKO2, nota.id))).toEqual(nota);
    expect(notaDariBaca(await byNomor(p.kasirA, TOKO2, nota.nomor))).toEqual(nota);
  });

  it("a colleague kasir of the same store gets an empty notas, exactly the answer for an id or number never issued", async () => {
    expect(await byId(p.kasirB, TOKO2, nota.id)).toEqual(kosongId);
    expect(await byNomor(p.kasirB, TOKO2, nota.nomor)).toEqual(kosongNomor);
  });

  it("the store's kasir_senior and the owner read it", async () => {
    for (const d of [p.senior, p.pemilik]) {
      expect(notaDariBaca(await byId(d, TOKO2, nota.id))).toEqual(nota);
      expect(notaDariBaca(await byNomor(d, TOKO2, nota.nomor))).toEqual(nota);
    }
  });

  it("a konsultan of the store does not", async () => {
    expect(await byId(p.konsultan, TOKO2, nota.id)).toEqual(kosongId);
    expect(await byNomor(p.konsultan, TOKO2, nota.nomor)).toEqual(kosongNomor);
  });

  it("a kasir_senior of the CV only (a kasir here) gets no unlock in store 2", async () => {
    expect(await byId(p.dua, TOKO2, nota.id)).toEqual(kosongId);
    expect(await byNomor(p.dua, TOKO2, nota.nomor)).toEqual(kosongNomor);
  });

  it("a switched-off kasir membership is BUKAN_ANGGOTA, as before; a switched-off kasir_senior one is too and unlocks nothing", async () => {
    for (const d of [p.kasirMati, p.seniorMati]) {
      expect((await galat(byId(d, TOKO2, nota.id))).message).toContain("BUKAN_ANGGOTA");
      expect((await galat(byNomor(d, TOKO2, nota.nomor))).message).toContain("BUKAN_ANGGOTA");
    }
  });

  it("the colleague's own nota is theirs to read, and not the first kasir's", async () => {
    const lain = await simpan(p.kasirB, TOKO2);
    expect(notaDariBaca(await byId(p.kasirB, TOKO2, lain.id))).toEqual(lain);
    expect(await byNomor(p.kasirA, TOKO2, lain.nomor)).toEqual(kosongNomor);
  });
});

describe("[rev 3.32, decision 304] store 2: the device key, today's list and the reprint follow the same rule", () => {
  let nota: J;
  let kunci: string;
  /** Ids as the raw connector answer spells them (no hyphens). */
  const polos = (id: string) => id.replaceAll("-", "");
  const byKunci = (d: Perangkat, toko: string, kn: string) => kueri<HasilNotaById>(d.dc, "NotaByKunci", { toko, kunci: kn });
  const hariIni = (d: Perangkat, toko: string) =>
    kueri<{ vRiwayatNotas: J[] }>(d.dc, "RiwayatHariIni", { toko, batas: 200, lewati: 0 })
      .then((x) => x.vRiwayatNotas.map((r): J => ({ ...r, notaId: polos(String(r.notaId)) })));
  const cetak = (d: Perangkat, toko: string, id: string) =>
    langsung(d, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: id, salinan: 1, perangkat: "uji-emu-nota-sendiri" }, randomUUID(), toko);
  const antre = (id: string) => k.query("SELECT count(*)::int AS n FROM antrian_cetak WHERE nota_id = $1", [id]).then((r) => r.rows[0].n as number);
  beforeAll(async () => {
    nota = await simpan(p.kasirA, TOKO2);
    kunci = (await k.query("SELECT kunci_perangkat::text AS kn FROM nota WHERE id = $1", [nota.id])).rows[0].kn as string;
  });

  it("NotaByKunci: the saver, the kasir_senior and the owner read it; a colleague and a konsultan get the answer of an unknown key", async () => {
    const kosong = await byKunci(p.kasirB, TOKO2, randomUUID());
    expect(kosong.notas).toEqual([]);
    for (const d of [p.kasirA, p.senior, p.pemilik]) expect((await byKunci(d, TOKO2, kunci)).notas.map((n) => polos(String(n.id)))).toEqual([polos(nota.id)]);
    for (const d of [p.kasirB, p.konsultan, p.dua]) expect(await byKunci(d, TOKO2, kunci)).toEqual(kosong);
  });

  it("RiwayatHariIni: a kasir lists only their own notas of today; the kasir_senior and the owner list every one", async () => {
    const lain = await simpan(p.kasirB, TOKO2);
    const a = await hariIni(p.kasirA, TOKO2);
    expect(a.length).toBeGreaterThan(0);
    expect(a.every((r) => r.kasirUid === U.kasirA)).toBe(true);
    expect(a.map((r) => r.notaId)).toContain(polos(nota.id));
    const b = await hariIni(p.kasirB, TOKO2);
    expect(b.every((r) => r.kasirUid === U.kasirB)).toBe(true);
    expect(b.map((r) => r.notaId)).toContain(polos(lain.id));
    expect(await hariIni(p.konsultan, TOKO2)).toEqual([]);
    for (const d of [p.senior, p.pemilik]) {
      const semua = (await hariIni(d, TOKO2)).map((r) => r.notaId);
      expect(semua).toEqual(expect.arrayContaining([polos(nota.id), polos(lain.id)]));
    }
  });

  it("[rev 3.35, decision 307] RiwayatNota: one nota's list row for the saver, the kasir_senior and the owner; nothing for a colleague, a konsultan or another store's user", async () => {
    const baris = (d: Perangkat, toko: string, id: string) =>
      kueri<{ vRiwayatNotas: J[] }>(d.dc, "RiwayatNota", { toko, nota: id }).then((x) => x.vRiwayatNotas);
    for (const d of [p.kasirA, p.senior, p.pemilik]) {
      const r = await baris(d, TOKO2, nota.id);
      expect(r.map((x) => polos(String(x.notaId)))).toEqual([polos(nota.id)]);
      expect(r[0]).toMatchObject({ nomor: nota.nomor, status: "aktif", kasirUid: U.kasirA });
    }
    for (const d of [p.kasirB, p.konsultan]) expect(await baris(d, TOKO2, nota.id)).toEqual([]);
    expect(await baris(p.kasirA, TOKO2, randomUUID())).toEqual([]);
    // the store in the question must be the nota's own store
    expect(await baris(p.pemilik, CV, nota.id)).toEqual([]);
  });

  it("minta_cetak: a colleague's request is refused as an unknown document and queues nothing; the saver, the senior and the owner print", async () => {
    const tiada = await cetak(p.kasirB, TOKO2, randomUUID());
    expect(tiada).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN" });
    // (a konsultan asks for no print at all: PERAN_TIDAK_BOLEH, whichever nota)
    expect(await cetak(p.konsultan, TOKO2, nota.id)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    for (const d of [p.kasirB, p.dua]) {
      const j = await cetak(d, TOKO2, nota.id);
      expect(j, JSON.stringify(j)).toMatchObject({ ok: false, kode: "DOKUMEN_TIDAK_DITEMUKAN" });
      expect(j.pesan).toBe(tiada.pesan);
    }
    expect(await antre(nota.id)).toBe(0);
    for (const d of [p.kasirA, p.senior, p.pemilik]) expect(await cetak(d, TOKO2, nota.id)).toMatchObject({ ok: true, kode: "OK" });
    expect(await antre(nota.id)).toBe(3);
    // the queue is cleared again so that later files start from their own jobs
    await rutin(k, () => k.query("UPDATE antrian_cetak SET status = 'dibatalkan', dicetak_pada = now(), dicetak_oleh = $2 WHERE nota_id = $1 AND status = 'menunggu'", [nota.id, PEMILIK]));
  });
});

describe("[rev 3.32, decision 304] the CV (switch off): key, list and reprint as before", () => {
  it("a colleague reads by key, lists and reprints another cashier's nota", async () => {
    const nota = await simpan(p.kasirA, CV);
    const kunci = (await k.query("SELECT kunci_perangkat::text AS kn FROM nota WHERE id = $1", [nota.id])).rows[0].kn as string;
    expect((await kueri<HasilNotaById>(p.kasirB.dc, "NotaByKunci", { toko: CV, kunci })).notas.map((n) => String(n.id).replaceAll("-", ""))).toEqual([nota.id.replaceAll("-", "")]);
    const daftar = (await kueri<{ vRiwayatNotas: J[] }>(p.kasirB.dc, "RiwayatHariIni", { toko: CV, batas: 200, lewati: 0 })).vRiwayatNotas;
    expect(daftar.map((r) => String(r.notaId).replaceAll("-", ""))).toContain(nota.id.replaceAll("-", ""));
    const j = await langsung(p.kasirB, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: nota.id, salinan: 1, perangkat: "uji-emu-nota-sendiri" }, randomUUID(), CV);
    expect(j, JSON.stringify(j)).toMatchObject({ ok: true, kode: "OK" });
    await rutin(k, () => k.query("UPDATE antrian_cetak SET status = 'dibatalkan', dicetak_pada = now(), dicetak_oleh = $2 WHERE nota_id = $1 AND status = 'menunggu'", [nota.id, PEMILIK]));
  });
});

describe("[rev 3.30, decision 302] the CV (switch off): nothing changes", () => {
  let nota: J;
  beforeAll(async () => {
    nota = await simpan(p.kasirA, CV);
    expect(nota).toMatchObject({ toko_id: CV, kasir_uid: U.kasirA });
  });

  it("a colleague kasir and a konsultan read another cashier's nota by id and by number", async () => {
    for (const d of [p.kasirB, p.konsultanCv]) {
      expect(notaDariBaca(await byId(d, CV, nota.id))).toEqual(nota);
      expect(notaDariBaca(await byNomor(d, CV, nota.nomor))).toEqual(nota);
    }
  });
});
