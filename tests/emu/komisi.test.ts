// Projects and commissions through the emulator (spec 8.1, 8.3; [rev 3.52] decision 385, [rev 3.53] decisions 389-396):
// who reads the till's reads DaftarProyek and PajakKasir (class jual: every member but an admin) and the owner's reads
// KomisiNota, BayarKomisi and SaldoKomisi (class pemilik), on both stores; a stranger and a CV cashier on TOKO2 are
// BUKAN_ANGGOTA. PajakKasir read back against the database. [rev 3.54] (decision 400) A kasir's commission payment through
// route A (AksiLangsung): refused without an approval, then paid with the owner's approval of kind 'komisi'. posdb keeps
// its rows between runs: each run makes its own tukang and nota, and the owner cancels the payment at the end.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, SJ, TOKO2 } from "../../db/tests/isi-uji.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let senior: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let admin: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const RENTANG = (toko: string) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 100, lewati: 0 });
const JUAL: [string, string, (toko: string) => J][] = [
  ["DaftarProyek", "vProyeks", (toko) => ({ toko, cari: "", batas: 100, lewati: 0 })],
  ["PajakKasir", "vPajakKasirs", (toko) => ({ toko })],
];
const PEMILIK_SAJA: [string, string, (toko: string) => J][] = [
  ["KomisiNota", "vKomisiNotas", RENTANG],
  ["BayarKomisi", "vBayarKomisis", RENTANG],
  ["SaldoKomisi", "vSaldoKomisis", (toko) => ({ toko, batas: 100, lewati: 0 })],
];

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, admin, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN),
    masuk(ADMIN), masuk(LUAR)]);
}, 60_000);
afterAll(async () => {
  await Promise.all([pemilik, senior, kasir, konsultan, admin, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("class jual: DaftarProyek and PajakKasir", () => {
  it.each(JUAL)("%s: the owner on both stores, the kasir and the kasir_senior on the CV; admin and konsultan PERAN_TIDAK_BOLEH", async (nama, daftar, v) => {
    for (const toko of [CV, TOKO2]) {
      expect(Array.isArray((await kueri<J>(pemilik.dc, nama, v(toko)))[daftar]), `${nama} ${toko}`).toBe(true);
      expect((await galat(kueri(luar.dc, nama, v(toko)))).message).toContain("BUKAN_ANGGOTA");
    }
    for (const p of [kasir, senior]) expect(Array.isArray((await kueri<J>(p.dc, nama, v(CV)))[daftar])).toBe(true);
    expect((await galat(kueri(kasir.dc, nama, v(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(kueri(admin.dc, nama, v(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
  });

  it("PajakKasir: a kasir reads every tax settings row of the CV in order, with only the till's columns", async () => {
    const r = (await kueri<J>(kasir.dc, "PajakKasir", { toko: CV })).vPajakKasirs as J[];
    const db = await k.query(`SELECT berlaku_mulai::text AS b, komisi_tarif_bp AS t, komisi_dasar_persen AS d, pkp FROM pengaturan_pajak
      WHERE toko_id = $1 ORDER BY berlaku_mulai, dibuat_pada`, [CV]);
    expect(r.map((x) => [x.berlakuMulai, x.komisiTarifBp, x.komisiDasarPersen, x.pkp])).toEqual(db.rows.map((x) => [x.b, x.t, x.d, x.pkp]));
    expect(Object.keys(r[0]!).sort()).toEqual(["aturanPembulatan", "berlakuMulai", "dibuatPada", "dppPembilang", "dppPenyebut",
      "komisiDasarPersen", "komisiSelisihPenuh", "komisiTarifBp", "pkp", "tarifPpnBp"]);
  });
});

describe("class pemilik: KomisiNota, BayarKomisi and SaldoKomisi", () => {
  it.each(PEMILIK_SAJA)("%s: the owner on both stores; kasir, kasir_senior, konsultan and admin PERAN_TIDAK_BOLEH; strangers BUKAN_ANGGOTA", async (nama, daftar, v) => {
    for (const toko of [CV, TOKO2]) {
      expect(Array.isArray((await kueri<J>(pemilik.dc, nama, v(toko)))[daftar]), `${nama} ${toko}`).toBe(true);
      expect((await galat(kueri(luar.dc, nama, v(toko)))).message).toContain("BUKAN_ANGGOTA");
    }
    for (const p of [kasir, senior, konsultan, admin]) {
      expect((await galat(kueri(p.dc, nama, v(CV)))).message, nama).toContain("PERAN_TIDAK_BOLEH");
    }
    expect((await galat(kueri(kasir.dc, nama, v(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
  });

  it("the optional filters narrow the owner's reads (an unknown recipient: no rows)", async () => {
    const asing = randomUUID();
    expect((await kueri<J>(pemilik.dc, "BayarKomisi", { ...RENTANG(CV), penerima: asing, status: "dibayar" })).vBayarKomisis).toEqual([]);
    expect((await kueri<J>(pemilik.dc, "SaldoKomisi", { toko: CV, penerima: asing, batas: 100, lewati: 0 })).vSaldoKomisis).toEqual([]);
  });
});

describe("[rev 3.54] (decision 400) a kasir's bayar_komisi through route A needs the owner's 'komisi' approval", () => {
  const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const langsung = (p: Perangkat, aksi: string, muatan: unknown, kunci = randomUUID(), toko = CV) => {
    expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
    return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci, muatan }).then((d) => d.hasil.jawaban);
  };
  /** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
  const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
  let sesi = "";
  let tukang = "";
  let nota = "";
  let nik = "";
  const laci = async () => Number((await k.query("SELECT _uang_seharusnya_sesi($1::uuid) AS u", [sesi])).rows[0].u);
  const saldo = async () => Number((await k.query("SELECT _saldo_komisi($1::uuid, $2::uuid) AS s", [CV, tukang])).rows[0].s);

  beforeAll(async () => {
    // today's drawer session (opened here when none is; one of an earlier day is closed at its expected amount)
    const s = await k.query("SELECT id, tanggal = tanggal_wib(now()) AS hari_ini, _uang_seharusnya_sesi(id) AS u FROM sesi_kas WHERE toko_terbuka = $1", [CV]);
    if (s.rows[0] && !s.rows[0].hari_ini) {
      expect((await langsung(pemilik, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].u) })).ok).toBe(true);
    }
    if (!s.rows[0]?.hari_ini) expect((await langsung(kasir, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 })).ok).toBe(true);
    sesi = (await k.query("SELECT id FROM sesi_kas WHERE toko_terbuka = $1", [CV])).rows[0].id;
    nik = `3201${String(Date.now()).slice(-12)}`;
    // a tukang of this run, and one nota with his commission (one sheet: 120,000 - 115,000 -> 4,505 on the PKP CV)
    const p = await langsung(pemilik, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: `KE-${TAG}`.toUpperCase(), nama: `Tukang Emu ${TAG}`,
      jenis: "tukang", orang_badan: "orang_pribadi", jenis_identitas: "nik", nomor_identitas: nik } });
    expect(p.ok, JSON.stringify(p)).toBe(true);
    tukang = p.data.pelanggan.id;
    const t = await langsung(pemilik, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: tukang, tingkat_harga: "tukang", tempo_boleh: false,
      limit_tempo: 0, lama_tempo_hari: null });
    expect(t.ok, JSON.stringify(t)).toBe(true);
    const n = await langsung(kasir, "simpan_nota", { versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1", harga_manual: null }], diskon_nota: null, ongkir: 0,
      persetujuan_ongkir_id: null, persetujuan_tempo_id: null, komisi: { penerima_id: tukang, jumlah: 4505 }, total_tampil: 120_000,
      minta_cetak: false, salinan: null, perangkat: null, catatan: `Komisi ${TAG}`,
      pembayaran: [{ metode: "tunai", jumlah: 120_000, uang_diterima: 120_000, referensi: null }] });
    expect(n.ok, JSON.stringify(n)).toBe(true);
    nota = n.data.nota.id;
  }, 60_000);

  it("refused without one, asked, listed for the owner, approved, paid once from the drawer, read back; the owner cancels it", async () => {
    expect(await saldo()).toBe(4505);
    // 4,000 -> PPh 21 100 (50 % x 500 bp), neto 3,900
    const rincian = { penerima_id: tukang, bruto: 4000, tempat: "laci", nota_id: nota, catatan: `Emu ${TAG}`, neto_tampil: 3900 };
    const m = { versi: 1, ...rincian };
    const awal = await laci();
    expect(await langsung(kasir, "bayar_komisi", m)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    expect(await langsung(admin, "minta_persetujuan", { versi: 1, jenis_aksi: "komisi", alasan: "x", rincian })).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    const minta = await langsung(kasir, "minta_persetujuan", { versi: 1, jenis_aksi: "komisi", alasan: `Komisi ${TAG}`, rincian });
    expect(minta.ok, JSON.stringify(minta)).toBe(true);
    const pid = minta.data.permintaan_persetujuan.id as string;
    const daftar = rapi((await kueri<J>(pemilik.dc, "PersetujuanMenungguPemilik", { toko: CV })).vPersetujuanMenunggus as J[]);
    expect(daftar.filter((x) => x.permintaanId === pid).map((x) => [x.jenisAksi, Number(x.nilaiBanding), x.dimintaOleh, x.rincian]))
      .toEqual([["komisi", 4000, KASIR, { ...rincian, penerima_nama: `Tukang Emu ${TAG}`, jenis_identitas: "nik", nomor_identitas: nik }]]); // [review of rev 3.54] the database's own
    expect(await langsung(kasir, "bayar_komisi", { ...m, persetujuan_id: pid })).toMatchObject({ ok: false, kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
    expect([await laci(), await saldo()]).toEqual([awal, 4505]);
    // putuskan_persetujuan is jalur S only (the PIN function): decided as the server does after the approver's PIN
    const putus = async (uid: string) => (await k.query("SELECT jalankan_aksi_server('putuskan_persetujuan', $1, $2::uuid, $3::uuid, $4::jsonb) AS j",
      [uid, CV, randomUUID(), JSON.stringify({ versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" })])).rows[0].j as J;
    expect(await putus(SENIOR)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect((await putus(PEMILIK)).ok).toBe(true);
    const kunci = randomUUID();
    const b = await langsung(kasir, "bayar_komisi", { ...m, persetujuan_id: pid }, kunci);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(b.data.bayar_komisi).toMatchObject({ penerima_id: tukang, bruto: 4000, pph21: 100, neto: 3900, tempat: "laci", dibuat_oleh: KASIR });
    expect(b.data.mutasi_uang).toMatchObject({ jenis: "komisi_dibayar", jumlah: -3900, sesi_kas_id: sesi, persetujuan_id: pid });
    expect(await langsung(kasir, "bayar_komisi", { ...m, persetujuan_id: pid }, kunci)).toMatchObject({ ok: true, ulangan: true });
    expect([await laci(), await saldo()]).toEqual([awal - 3900, 505]);
    const baca = async () => (await kueri<J>(pemilik.dc, "BayarKomisi", { ...RENTANG(CV), penerima: tukang })).vBayarKomisis as J[];
    expect((await baca()).map((x) => [Number(x.bruto), Number(x.pph21), Number(x.neto), x.status])).toEqual([[4000, 100, 3900, "dibayar"]]);
    // posdb tidy-up: the owner cancels it, the money is back in the drawer
    const batal = await langsung(pemilik, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: b.data.bayar_komisi.id, alasan: `Emu ${TAG} selesai` });
    expect(batal.ok, JSON.stringify(batal)).toBe(true);
    expect([await laci(), await saldo()]).toEqual([awal, 4505]);
    expect((await baca()).map((x) => x.status)).toEqual(["dibatalkan"]);
  });
});
