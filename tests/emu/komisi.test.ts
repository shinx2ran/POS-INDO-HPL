// Projects and commissions through the emulator (spec 8.1, 8.3; [rev 3.52] decision 385, [rev 3.53] decisions 389-396):
// who reads the till's reads DaftarProyek and PajakKasir (class jual: every member but an admin) and the owner's reads
// KomisiNota, BayarKomisi and SaldoKomisi (class pemilik), on both stores; a stranger and a CV cashier on TOKO2 are
// BUKAN_ANGGOTA. PajakKasir read back against the database. [rev 3.54] (decisions 404-407) The same for CariPelanggan,
// CariPenerimaKomisi, ProyekById, KomisiBelumDibayar and KomisiMargin; the searches that ignore case, with a % typed as
// text; the reads compared with the database. Written: three invented customers and
// two projects.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2, UMUM, W1, aksiOk } from "../../db/tests/isi-uji.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, pastikanAkun, pastikanDunia } from "./bantu.ts";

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
  ["DaftarProyek", "vProyeks", (toko) => ({ toko, pola: "%", batas: 100, lewati: 0 })],
  ["PajakKasir", "vPajakKasirs", (toko) => ({ toko })],
  ["CariPelanggan", "vPelangganTokos", (toko) => ({ toko, pola: "%", batas: 100, lewati: 0 })],
  ["CariPenerimaKomisi", "vPelangganTokos", (toko) => ({ toko, pola: "%", batas: 100, lewati: 0 })],
  ["ProyekById", "vProyeks", (toko) => ({ toko, id: randomUUID() })],
  ["KomisiBelumDibayar", "vKomisiBelumDibayars", (toko) => ({ toko, batas: 100, lewati: 0 })],
];
const PEMILIK_SAJA: [string, string, (toko: string) => J][] = [
  ["KomisiNota", "vKomisiNotas", RENTANG],
  ["BayarKomisi", "vBayarKomisis", RENTANG],
  ["SaldoKomisi", "vSaldoKomisis", (toko) => ({ toko, batas: 100, lewati: 0 })],
  ["KomisiMargin", "vKomisiMargins", RENTANG],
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

describe("class jual: DaftarProyek, PajakKasir and the reads of rev 3.54", () => {
  it.each(JUAL)("%s: the owner on both stores, the kasir and the kasir_senior on the CV; an admin PERAN_TIDAK_BOLEH", async (nama, daftar, v) => {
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

// [rev 3.54] (decision 407) $pola is a LIKE pattern, ignoring case: the device sends %text% with \, % and _ escaped
describe("the searches ignore case; a % or _ typed is only itself", () => {
  const TAG = randomUUID().slice(0, 8);
  const pola = (teks: string) => `%${teks.replace(/[\\%_]/g, (x) => `\\${x}`)}%`;
  const T: Record<string, string> = {};
  const R: Record<string, string> = {};
  /** SQL Connect answers a UUID without its dashes. */
  const polos = (id: string) => id.replaceAll("-", "");
  beforeAll(async () => {
    for (const [x, kode, nama, lain] of [["biasa", "a", `Bang Uji Adib 100% ${TAG}`, {}],
      ["tetap", "b", `Zul Uji Tetap ${TAG}`, { terima_komisi: true, jenis_identitas: "nik", nomor_identitas: "3201000000000777" }],
      ["internal", "c", `Pakai Uji Sendiri ${TAG}`, { jenis: "internal" }]] as const) {
      T[x] = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: `KE-${kode}-${TAG}`, nama, jenis: "tukang",
        orang_badan: "orang_pribadi", ...lain } }, { waktu: W1 })).data.pelanggan.id;
      T[x] = polos(T[x]!);
    }
    for (const [x, tukang] of [["satu", "biasa"], ["dua", "tetap"]] as const) {
      R[x] = (await aksiOk(k, KASIR, CV, "simpan_proyek", { versi: 1, proyek: { id: null, nama: `Rumah Uji ${x} ${TAG}`, tukang_id: T[tukang],
        pemilik_rumah: x === "satu" ? `Ibu Uji Sekar ${TAG}` : null } }, { waktu: W1 })).data.proyek.id;
      R[x] = polos(R[x]!);
    }
  });
  const cari = async (nama: string, daftar: string, teks: string, lain: J = {}) =>
    (await kueri<J>(kasir.dc, nama, { toko: CV, pola: pola(teks), batas: 50, lewati: 0, ...lain }))[daftar] as J[];

  it("CariPelanggan: name and code in any case, the fields of DaftarPelanggan; DaftarPelanggan itself still minds the case", async () => {
    for (const teks of [`bang uji adib 100% ${TAG}`, `BANG UJI ADIB 100% ${TAG}`, `ke-a-${TAG}`]) {
      expect((await cari("CariPelanggan", "vPelangganTokos", teks)).map((x) => x.pelangganId), teks).toEqual([T.biasa]);
    }
    expect(await cari("CariPelanggan", "vPelangganTokos", `uji%${TAG}`)).toEqual([]);
    expect(await cari("CariPelanggan", "vPelangganTokos", `adib_100% ${TAG}`)).toEqual([]);
    const lama = (nama: string) => kueri<J>(kasir.dc, "DaftarPelanggan", { toko: CV, cari: nama, batas: 50, lewati: 0 });
    expect((await lama(`bang uji adib 100% ${TAG}`)).vPelangganTokos).toEqual([]);
    expect(await cari("CariPelanggan", "vPelangganTokos", `Adib 100% ${TAG}`)).toEqual((await lama(`Adib 100% ${TAG}`)).vPelangganTokos);
  });

  it("CariPenerimaKomisi: the regular commission tukang first; never internal, never Umum", async () => {
    expect((await cari("CariPenerimaKomisi", "vPelangganTokos", TAG.toUpperCase())).map((x) => [x.pelangganId, x.terimaKomisi])).toEqual([[T.tetap, true], [T.biasa, false]]);
    expect((await cari("CariPelanggan", "vPelangganTokos", "umum")).map((x) => x.pelangganId)).toContain(polos(UMUM));
    expect((await cari("CariPenerimaKomisi", "vPelangganTokos", "umum")).map((x) => x.pelangganId)).not.toContain(polos(UMUM));
  });

  it("DaftarProyek: by project, tukang and house owner in any case; $tukangAktif hides an inactive tukang's; ProyekById finds it still", async () => {
    const id = async (teks: string, lain: J = {}) => (await cari("DaftarProyek", "vProyeks", teks, lain)).map((x) => x.proyekId);
    expect(await id(`rumah uji SATU ${TAG}`)).toEqual([R.satu]);
    expect(await id(`zul uji tetap ${TAG}`)).toEqual([R.dua]);
    expect(await id(`ibu uji sekar ${TAG}`)).toEqual([R.satu]);
    expect((await id(TAG)).sort()).toEqual([R.satu, R.dua].sort());
    await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: T.biasa, aktif: false } }, { waktu: W1 });
    expect(await id(TAG, { tukangAktif: true })).toEqual([R.dua]);
    expect((await id(TAG)).length).toBe(2);
    const p = (await kueri<J>(kasir.dc, "ProyekById", { toko: CV, id: R.satu })).vProyeks as J[];
    expect(p).toEqual([expect.objectContaining({ nama: `Rumah Uji satu ${TAG}`, tukangId: T.biasa, tukangAktif: false, aktif: true })]);
  });
});

describe("[rev 3.54] the unpaid commissions of the till and the commission rows of the margin, against the database", () => {
  it("KomisiBelumDibayar: a kasir sees who has a balance, the newest nota first, with these fields only", async () => {
    for (const [p, toko] of [[kasir, CV], [pemilik, TOKO2]] as const) {
      const r = (await kueri<J>(p.dc, "KomisiBelumDibayar", { toko, batas: 1000, lewati: 0 })).vKomisiBelumDibayars as J[];
      const d = await k.query("SELECT id, _saldo_komisi($1, id)::text AS s FROM pelanggan WHERE _saldo_komisi($1, id) >= 1", [toko]);
      const polos = (x: string) => x.replaceAll("-", "");
      expect(r.map((x) => `${polos(x.penerimaId)}/${x.saldo}`).sort()).toEqual(d.rows.map((x) => `${polos(x.id)}/${x.s}`).sort());
      expect(r.map((x) => x.notaTerakhir)).toEqual(r.map((x) => x.notaTerakhir).sort().reverse());
      for (const x of r) expect(Object.keys(x).sort()).toEqual(["identitasLengkap", "nama", "notaTerakhir", "orangBadan", "penerimaId", "saldo", "terakhirBayarBruto", "terakhirBayarPada"]);
    }
  });

  it("KomisiMargin: the sum of the rows of a range is what the notas sold and ended in it give", async () => {
    const r = (await kueri<J>(pemilik.dc, "KomisiMargin", { ...RENTANG(CV), batas: 1000 })).vKomisiMargins as J[];
    const d = await k.query(`SELECT (coalesce((SELECT sum(komisi_jumlah) FROM nota WHERE toko_id = $1 AND tanggal BETWEEN $2 AND $3), 0)
      - coalesce((SELECT sum(n.komisi_jumlah) FROM kejadian_nota j JOIN nota n ON n.id = j.nota_akhir WHERE n.toko_id = $1 AND j.tanggal BETWEEN $2 AND $3), 0))::text AS s`,
      [CV, RENTANG(CV).dari, RENTANG(CV).sampai]);
    expect(String(r.reduce((s, x) => s + BigInt(x.jumlah), 0n))).toBe(d.rows[0].s);
  });
});
