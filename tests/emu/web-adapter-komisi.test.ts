// Projects and commissions through the web app's data layer (web/src/data/firebase.ts, AdapterFirebase) against the
// emulators (spec 8.2, 8.3; [rev 3.52] decisions 383-388, [rev 3.53] decisions 389-396): every read and action the
// commission screens use, each action followed by the read that must show it, every field the screens use checked for
// value and type (toEqual keeps bigint and number apart). Who else is refused; the raw queries are komisi.test.ts.
//
// posdb keeps its rows between runs: the people, projects and notas of a run carry a tag of their own, and every exact
// assertion is narrowed to them. Items are this file's own (fixed codes, standar 111,000, tukang 100,000 per unit, so the
// difference is 11,000 a unit). Every name and figure is invented.
//
// The worked example (tax of the CV in force today: PKP, 11 % of the price inside, komisi dasar 50 %, tarif 5 %):
//   CV nota of 2 units = 222,000; difference 22,000; commission = 22,000 x 100/111 = 19,820
//     PPh 21 = 19,820 x 50 % x 5 % = 495.5 -> 496; neto 19,324
//   CV 1 unit: 11,000 x 100/111 = 9,910        CV 10 units: 110,000 x 100/111 = 99,099
//   store 2 (not PKP) 3 units = 333,000; commission = the whole difference 33,000; PPh 21 825; neto 32,175
import { randomBytes, randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, CV, KASIR, PEMILIK, SENIOR, TOKO2, W0, aksiOk } from "../../db/tests/isi-uji.ts";
import { rutin } from "../../db/tests/jual-bantu.ts";
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import { AdapterFirebase } from "../../web/src/data/firebase.ts";
import { ringkasBayar, ringkasSaldo } from "../../web/src/data/bayar-komisi-laporan.ts";
import { pajakKomisiDari } from "../../web/src/data/keranjang.ts";
import { ringkasKomisi } from "../../web/src/data/komisi-laporan.ts";
import type { NotaLengkap, PengaturanPajakBaris, ProyekToko } from "../../web/src/data/jenis.ts";
import type { BarisBayarKomisi, BarisKomisiBelumDibayar, BarisKomisiMargin, BarisKomisiNota, BarisSaldoKomisi } from "../../web/src/data/jenis-laporan.ts";
import { muatanPajak } from "../../web/src/data/pengaturan.ts";
import { klienPosdb, pastikanAkun, pastikanDunia } from "./bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** The kasir of both stores (as keranjang.test.ts makes it). */
const KASIR2 = "uid-kasir-dua";
const SANDI = "sandi-uji-rahasia";
const surel = (uid: string) => `${uid}@uji.invalid`;
const MULAI_T2 = "2026-12-01";
const TAG = `K${Date.now().toString(36)}${randomBytes(2).toString("hex")}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WAKTU = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/;
const waktu = () => expect.stringMatching(WAKTU);
const idBaru = () => expect.stringMatching(UUID);

const ITEM = {
  cv: { toko: CV, kode: "EMU-KMS-A", nama: "Panel Uji Komisi", barang: "", sj: "" },
  t2: { toko: TOKO2, kode: "EMU-KMS-B", nama: "Semen Uji Komisi", barang: "", sj: "" },
};

let k: pg.Client;
let a: AdapterFirebase;
let HARI = "";
let SESI_CV = "";
let KODE_OBJEK: string | null = null;
const nama: Record<string, string> = {};
/** tukang A (NIK on file, three notas), B (NIK, one nota, paid then cancelled), C (no identity) */
const T = { a: "", b: "", c: "" };
const NIK = { a: "", b: "" };
/** the recipient names, set in beforeAll */
const NAMA = { a: `Tukang Uji A ${TAG}`, b: `Tukang Uji B ${TAG}`, c: `Tukang Uji C ${TAG}` };
/** projects: 1 and 2 of tukang A (2 is switched off later), 3 of tukang B */
const P = { p1: "", p2: "", p3: "" };
const NAMA_P = { p1: `Proyek 1 Rumah Uji ${TAG}`, p2: `Proyek 2 Ruko Uji ${TAG}`, p3: `Proyek 3 Gudang Uji ${TAG}` };
/** notas: n1 A/P1 2 units; cv, t2 the two-store cart A/P1; n4 A 10 units; tanpa P2 with no recipient; nb B; nc C */
const N = {} as Record<"n1" | "cv" | "t2" | "n4" | "tanpa" | "nb" | "nc", NotaLengkap>;

async function sebagai(uid: string): Promise<void> {
  await a.keluar();
  await a.masuk(surel(uid), SANDI);
}
/** The data of an action that must succeed. */
async function ok(aksi: string, toko: string, muatan: J): Promise<J> {
  const z = MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan);
  if (z) expect(z.success, `zod ${aksi}: ${JSON.stringify(z.error ?? null).slice(0, 300)}`).toBe(true);
  const j = await a.aksiSekali(aksi, toko, randomUUID(), muatan);
  expect(j.ok, `${aksi}: ${JSON.stringify([j.kode, j.rincian])}`).toBe(true);
  return j.data as J;
}
const ditolak = (kode: string) => ({ name: "GalatTransport", message: expect.stringContaining(kode) });

const sisaStok = async (barang: string) =>
  Number((await k.query("SELECT coalesce(sum(qty_sisa), 0)::text AS s FROM lapisan_stok WHERE barang_id = $1", [barang])).rows[0].s);

/** The item (created once on posdb, prices from W0), topped up with an opening-stock layer of its own. */
async function pastikanBarang(it: typeof ITEM.cv): Promise<void> {
  const baca = () => k.query("SELECT b.id, s.id AS sj FROM barang b JOIN satuan_jual s ON s.barang_id = b.id WHERE b.kode = $1", [it.kode]);
  let b = await baca();
  if (b.rowCount === 0) {
    const o = () => ({ waktu: W0, kunci: randomUUID() });
    const j = await aksiOk(k, PEMILIK, it.toko, "simpan_barang", { versi: 1,
      barang: { id: null, kode: it.kode, nama: it.nama, kategori: "Uji", satuan_dasar: "buah" }, satuan: [{ id: null, satuan: "buah", isi: "1" }] }, o());
    const sj = (j.data.satuan as J[])[0]!.id as string;
    await aksiOk(k, PEMILIK, it.toko, "ubah_harga", { versi: 1, harga: [
      { satuan_jual_id: sj, tingkat: "standar", harga: 111_000 }, { satuan_jual_id: sj, tingkat: "tukang", harga: 100_000 },
      { satuan_jual_id: sj, tingkat: "langganan", harga: 105_000 }] }, o());
    b = await baca();
  }
  it.barang = b.rows[0].id; it.sj = b.rows[0].sj;
  if ((await sisaStok(it.barang)) >= 40) return;
  const w = "2026-11-25T03:00:00.000Z";
  await rutin(k, async () => {
    const bt = await k.query(`INSERT INTO batch_saldo_awal (id, toko_id, jenis, nomor_batch, berkas_sha256, jumlah_baris, total_qty,
        total_nilai, catatan, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, 'stok', $2, $3, 1, 100, 6000000, NULL, $4, $5) RETURNING id`,
      [it.toko, `KMS-${randomUUID().slice(0, 8)}`, randomBytes(32).toString("hex"), PEMILIK, w]);
    const l = await k.query(`INSERT INTO lapisan_stok (id, toko_id, barang_id, sumber, batch_saldo_awal_id, tanggal_masuk, qty_masuk,
        qty_sisa, biaya_satuan, biaya_tambahan, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, 'saldo_awal', $3, tanggal_wib($4::timestamptz), 100, 100, 60000, 0, $4) RETURNING id`,
      [it.toko, it.barang, bt.rows[0].id, w]);
    await k.query(`INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty, biaya_satuan, nilai,
        terbuka, biaya_sementara, batch_saldo_awal_id, retur_toqoo, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, $3, tanggal_wib($5::timestamptz), $5, 'saldo_awal', 100, 60000, 6000000, false, false, $4,
        false, $6, $5)`, [it.toko, it.barang, l.rows[0].id, bt.rows[0].id, w, PEMILIK]);
  });
}

/** A simpan_nota payload of `qty` units of the store's item at the Standar price. */
function muatanNota(toko: string, qty: number, o: { penerima?: string; komisi?: number; proyek?: string | null; metode?: "tunai" | "transfer" } = {}): J {
  const it = toko === CV ? ITEM.cv : ITEM.t2;
  const total = qty * 111_000;
  const tunai = (o.metode ?? "tunai") === "tunai";
  return {
    versi: 1, jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null, diskon_nota: null, ongkir: 0,
    persetujuan_ongkir_id: null, persetujuan_tempo_id: null,
    komisi: o.penerima ? { penerima_id: o.penerima, jumlah: o.komisi! } : null, proyek_id: o.proyek ?? null,
    minta_cetak: false, salinan: null, perangkat: "uji-komisi", catatan: null, total_tampil: total,
    baris: [{ barang_id: it.barang, satuan_jual_id: it.sj, qty: String(qty), harga_manual: null }],
    pembayaran: [{ metode: tunai ? "tunai" : "transfer", jumlah: total, uang_diterima: tunai ? total : null, referensi: tunai ? null : `TRF-${TAG}` }],
  };
}

async function bukaLaci(): Promise<void> {
  const s = await k.query(`SELECT s.id, s.tanggal = tanggal_wib(now()) AS hari_ini,
      s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS seharusnya
    FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [CV]);
  if (s.rows[0] && !s.rows[0].hari_ini) {
    await ok("tutup_sesi_kas", CV, { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) });
  }
  if (!s.rows[0]?.hari_ini) await ok("buka_sesi_kas", CV, { versi: 1, modal_awal: 200_000 });
  SESI_CV = (await a.sesiKasAktif(CV)).sesi!.sesiKasId;
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  // the cashier of both stores, and store 2 selling from MULAI_T2 with its own tax row (once on posdb, as keranjang.test.ts)
  const siapkan = (toko: string, aksi: string, muatan: J) => aksiOk(k, PEMILIK, toko, aksi, muatan, { waktu: W0, kunci: randomUUID() });
  if ((await k.query("SELECT 1 FROM pengguna WHERE uid = $1", [KASIR2])).rowCount === 0) {
    await siapkan(CV, "simpan_pengguna", { versi: 1, uid: KASIR2, nama: "Kasir Dua Uji" });
  }
  for (const toko of [CV, TOKO2]) {
    const m = await k.query("SELECT peran, aktif FROM keanggotaan_toko WHERE pengguna_uid = $1 AND toko_id = $2", [KASIR2, toko]);
    if (m.rows[0]?.peran !== "kasir" || !m.rows[0]?.aktif) await siapkan(toko, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR2, peran: "kasir", aktif: true });
  }
  await pastikanAkun([KASIR2]);
  if ((await k.query("SELECT mulai_jual > $2::date AS belum FROM toko WHERE id = $1", [TOKO2, MULAI_T2])).rows[0].belum) {
    await siapkan(TOKO2, "simpan_toko", { versi: 1, mulai_jual: MULAI_T2 });
  }
  if ((await k.query("SELECT 1 FROM pengaturan_pajak WHERE toko_id = $1 AND berlaku_mulai <= $2::date", [TOKO2, HARI])).rowCount === 0) {
    await siapkan(TOKO2, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: MULAI_T2, pkp: false });
  }
  await pastikanBarang(ITEM.cv);
  await pastikanBarang(ITEM.t2);
  for (const u of [KASIR, KASIR2, PEMILIK]) nama[u] = (await k.query("SELECT nama FROM pengguna WHERE uid = $1", [u])).rows[0].nama;

  a = new AdapterFirebase({ apiKey: "demo-key", projectId: process.env.GCLOUD_PROJECT ?? "demo-pos", rute: "B", emulator: true });
  await a.masuk(surel(PEMILIK), SANDI);
  // the three tukang, through the owner's own screens' actions; A and B with a NIK (the payment needs it)
  NIK.a = `31${String(Date.now()).padStart(14, "0")}`;
  NIK.b = `32${String(Date.now()).padStart(14, "0")}`;
  for (const x of ["a", "b", "c"] as const) {
    const d = await ok("simpan_pelanggan", CV, { versi: 1, pelanggan: { id: null, kode: `${TAG}-${x}`.toUpperCase().slice(0, 20), nama: NAMA[x],
      jenis: "tukang", orang_badan: "orang_pribadi", terima_komisi: x === "a",
      ...(x === "c" ? {} : { jenis_identitas: "nik", nomor_identitas: NIK[x] }) } });
    T[x] = d.pelanggan.id;
    for (const toko of [CV, TOKO2]) {
      await ok("simpan_syarat_pelanggan", toko, { versi: 1, pelanggan_id: T[x], tingkat_harga: "tukang" });
    }
  }
  const pj = (await a.pengaturanPajak(CV)).filter((r) => r.berlakuMulai <= HARI)
    .sort((x, y) => y.berlakuMulai.localeCompare(x.berlakuMulai) || Date.parse(y.dibuatPada) - Date.parse(x.dibuatPada))[0]!;
  KODE_OBJEK = pj.komisiKodeObjek;
  await sebagai(KASIR);
  await bukaLaci();
}, 110_000);
afterAll(async () => {
  await a?.keluar();
  await k?.end();
});

/** A project row as every screen gets it. */
const proyek = (x: "p1" | "p2" | "p3", o: Partial<ProyekToko> = {}): ProyekToko => ({
  proyekId: P[x], nama: NAMA_P[x], tukangId: x === "p3" ? T.b : T.a, tukangNama: x === "p3" ? NAMA.b : NAMA.a,
  tukangTerimaKomisi: x !== "p3", tukangAktif: true, pemilikRumah: null, alamat: null, catatan: null, aktif: true, ...o,
});
const isiP1 = () => ({ pemilikRumah: `Pak Pemilik ${TAG}`, alamat: "Jl. Contoh 7", catatan: "lantai 2" });

describe("the till's reads: pajakKasir, simpan_proyek, daftarProyek, proyekById (kasir)", () => {
  beforeAll(async () => {
    await sebagai(KASIR);
  });

  it("pajakKasir: the CV's rows, oldest first, typed; the row in force today is the one the worked example assumes", async () => {
    const r = await a.pajakKasir(CV);
    const db = await k.query(`SELECT berlaku_mulai::text AS "berlakuMulai", dibuat_pada, pkp, aturan_pembulatan AS "aturanPembulatan",
        tarif_ppn_bp AS "tarifPpnBp", dpp_pembilang AS "dppPembilang", dpp_penyebut AS "dppPenyebut", komisi_selisih_penuh AS "komisiSelisihPenuh",
        komisi_dasar_persen AS "komisiDasarPersen", komisi_tarif_bp AS "komisiTarifBp"
      FROM pengaturan_pajak WHERE toko_id = $1 ORDER BY berlaku_mulai, dibuat_pada`, [CV]);
    expect(r).toEqual(db.rows.map(({ dibuat_pada: _d, ...x }) => ({ ...x, dibuatPada: waktu() })));
    r.forEach((x, i) => expect(Math.abs(Date.parse(x.dibuatPada) - (db.rows[i]!.dibuat_pada as Date).getTime())).toBeLessThan(2));
    expect(pajakKomisiDari(r, HARI)).toMatchObject({ pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200,
      dpp_pembilang: 11, dpp_penyebut: 12 }, selisihPenuh: false, dasarPersen: 50, tarifBp: 500 });
  });

  it("simpan_proyek: the answer is the row (ProyekBaris), for a new project of each tukang", async () => {
    for (const x of ["p1", "p2", "p3"] as const) {
      const d = await ok("simpan_proyek", CV, { versi: 1, proyek: { id: null, tukang_id: x === "p3" ? T.b : T.a, nama: NAMA_P[x],
        ...(x === "p1" ? { pemilik_rumah: isiP1().pemilikRumah, alamat: isiP1().alamat, catatan: isiP1().catatan } : {}) } });
      P[x] = d.proyek.id;
      expect(d).toEqual({ proyek: { id: idBaru(), nama: NAMA_P[x], nama_kunci: NAMA_P[x].toLowerCase(), tukang_id: x === "p3" ? T.b : T.a,
        pemilik_rumah: x === "p1" ? isiP1().pemilikRumah : null, alamat: x === "p1" ? isiP1().alamat : null,
        catatan: x === "p1" ? isiP1().catatan : null, aktif: true, dibuat_pada: waktu(), dibuat_oleh: KASIR, diubah_pada: waktu(), diubah_oleh: KASIR } });
    }
  });

  // An optional filter must be left out of the variables, not sent as null: SQL Connect reads `eq: null` as IS NULL, so a
  // null `tukang` or `aktif` finds nothing (the fake backend reads null as "no filter", so only this test can tell).
  it("daftarProyek without the optional filters (what the Kasir picker sends): the store's active projects, on both stores", async () => {
    const harap = [proyek("p1", isiP1()), proyek("p2"), proyek("p3")];
    expect(await a.daftarProyek(CV, TAG, 20, 0)).toEqual(harap);
    // shared by both stores (the owner; this kasir is a member of the CV only)
    await sebagai(PEMILIK);
    expect(await a.daftarProyek(TOKO2, TAG, 20, 0)).toEqual(harap);
    await sebagai(KASIR);
  });

  it("daftarProyek search: by project name, tukang name and house owner; nothing for an unknown text", async () => {
    expect(await a.daftarProyek(CV, `Ruko Uji ${TAG}`, 20, 0)).toEqual([proyek("p2")]);
    expect(await a.daftarProyek(CV, NAMA.b, 20, 0)).toEqual([proyek("p3")]);
    expect(await a.daftarProyek(CV, `Pak Pemilik ${TAG}`, 20, 0)).toEqual([proyek("p1", isiP1())]);
    expect(await a.daftarProyek(CV, `${TAG}-tidak-ada`, 20, 0)).toEqual([]);
  });

  it("daftarProyek with the tukang filter, and the second page", async () => {
    expect(await a.daftarProyek(CV, "", 20, 0, { tukang: T.a })).toEqual([proyek("p1", isiP1()), proyek("p2")]);
    expect(await a.daftarProyek(CV, TAG, 20, 0, { tukang: T.b })).toEqual([proyek("p3")]);
    expect(await a.daftarProyek(CV, TAG, 20, 0, { tukang: null })).toHaveLength(3);
    expect(await a.daftarProyek(CV, TAG, 2, 2)).toEqual([proyek("p3")]);
    expect(await a.daftarProyek(CV, TAG, 2, 4)).toEqual([]);
  });

  it("simpan_proyek switches a project off: hidden by default, listed with aktif null or false", async () => {
    const d = await ok("simpan_proyek", CV, { versi: 1, proyek: { id: P.p2, aktif: false } });
    expect(d.proyek).toMatchObject({ id: P.p2, nama: NAMA_P.p2, aktif: false, diubah_oleh: KASIR });
    const mati = proyek("p2", { aktif: false });
    expect(await a.daftarProyek(CV, TAG, 20, 0)).toEqual([proyek("p1", isiP1()), proyek("p3")]);
    expect(await a.daftarProyek(CV, TAG, 20, 0, { aktif: true })).toEqual([proyek("p1", isiP1()), proyek("p3")]);
    expect(await a.daftarProyek(CV, TAG, 20, 0, { aktif: null })).toEqual([proyek("p1", isiP1()), mati, proyek("p3")]);
    expect(await a.daftarProyek(CV, TAG, 20, 0, { aktif: false })).toEqual([mati]);
  });

  it("proyekById: an active project, an inactive one, and null for an unknown id", async () => {
    expect(await a.proyekById(CV, P.p1)).toEqual(proyek("p1", isiP1()));
    expect(await a.proyekById(CV, P.p2)).toEqual(proyek("p2", { aktif: false }));
    expect(await a.proyekById(CV, randomUUID())).toBeNull();
  });
});

describe("a sale with a project and a commission: simpan_nota and simpan_keranjang", () => {
  it("simpan_nota: a figure that differs is KOMISI_BERUBAH with numbers; the right one is saved and read back", async () => {
    await sebagai(KASIR);
    const salah = await a.aksiSekali("simpan_nota", CV, randomUUID(), muatanNota(CV, 2, { penerima: T.a, komisi: 1, proyek: P.p1 }));
    expect(salah).toMatchObject({ ok: false, kode: "KOMISI_BERUBAH" });
    expect(salah.rincian).toEqual({ komisi: 19_820, selisih: 22_000 });
    N.n1 = (await ok("simpan_nota", CV, muatanNota(CV, 2, { penerima: T.a, komisi: 19_820, proyek: P.p1 }))).nota;
    expect(N.n1).toMatchObject({ total: 222_000, komisi: { penerima_id: T.a, jumlah: 19_820 }, proyek_id: P.p1 });
    expect(await a.notaById(CV, N.n1.id)).toEqual(N.n1);
    // the other notas of the run: A's large one, one with a project and no recipient, B's and C's
    N.n4 = (await ok("simpan_nota", CV, muatanNota(CV, 10, { penerima: T.a, komisi: 99_099 }))).nota;
    N.tanpa = (await ok("simpan_nota", CV, muatanNota(CV, 1, { proyek: P.p2 }))).nota;
    N.nb = (await ok("simpan_nota", CV, muatanNota(CV, 1, { penerima: T.b, komisi: 9_910, proyek: P.p3 }))).nota;
    N.nc = (await ok("simpan_nota", CV, muatanNota(CV, 1, { penerima: T.c, komisi: 9_910 }))).nota;
    expect([N.n4.komisi, N.n4.proyek_id, N.tanpa.komisi, N.tanpa.proyek_id]).toEqual([{ penerima_id: T.a, jumlah: 99_099 }, null, null, P.p2]);
  });

  it("simpan_keranjang: each store's part carries the project and its own commission", async () => {
    await sebagai(KASIR2);
    const bagian = (toko: string, qty: number, komisi: number, metode: "tunai" | "transfer") => {
      const { versi: _v, ...n } = muatanNota(toko, qty, { penerima: T.a, komisi, proyek: P.p1, metode });
      return { toko_id: toko, ...n };
    };
    const d = await ok("simpan_keranjang", CV, { versi: 1, keranjang_id: randomUUID(),
      bagian: [bagian(CV, 1, 9_910, "tunai"), bagian(TOKO2, 3, 33_000, "transfer")] });
    [N.cv, N.t2] = d.nota as [NotaLengkap, NotaLengkap];
    expect(N.cv).toMatchObject({ toko_id: CV, total: 111_000, komisi: { penerima_id: T.a, jumlah: 9_910 }, proyek_id: P.p1 });
    expect(N.t2).toMatchObject({ toko_id: TOKO2, total: 333_000, komisi: { penerima_id: T.a, jumlah: 33_000 }, proyek_id: P.p1 });
    expect(await a.notaById(CV, N.cv.id)).toEqual(N.cv);
    expect(await a.notaById(TOKO2, N.t2.id)).toEqual(N.t2);
  });
});

const RENTANG = () => ({ dari: HARI, sampai: HARI });
/** A nota as the KomisiNota row the report screens get. */
const barisNota = (n: NotaLengkap, o: Partial<BarisKomisiNota>): BarisKomisiNota => ({
  tokoId: n.toko_id, notaId: n.id, nomor: n.nomor, tanggal: HARI, status: "aktif", pelangganId: n.pelanggan_id, pembeliNama: n.pembeli.nama,
  proyekId: null, proyekNama: null, penerimaId: null, penerimaNama: null, total: BigInt(n.total), komisiJumlah: null,
  kasirUid: n.kasir_uid, kasirNama: n.kasir_nama,
  // [rev 3.54] (decision 405) the person is the recipient, else the project's tukang (given by the caller)
  tukangId: o.penerimaId!, tukangNama: o.penerimaNama!, dibayarNota: 0n, berakhirTanggal: null, ...o,
});
const untukA = (n: NotaLengkap, komisi: bigint, p1 = true) =>
  barisNota(n, { penerimaId: T.a, penerimaNama: NAMA.a, komisiJumlah: komisi, proyekId: p1 ? P.p1 : null, proyekNama: p1 ? NAMA_P.p1 : null });

/** Tukang A's project nota without a commission: no recipient, the project's tukang. */
const tanpaKomisi = () => barisNota(N.tanpa, { proyekId: P.p2, proyekNama: NAMA_P.p2, tukangId: T.a, tukangNama: NAMA.a });

describe("komisiNota (owner)", () => {
  beforeAll(async () => {
    await sebagai(PEMILIK);
  });

  it("no filter: every nota of the run with a recipient or a project, each field typed; null filters are no filters", async () => {
    const semua = await a.komisiNota(CV, RENTANG(), 1000, 0);
    const harap = [untukA(N.n1, 19_820n), untukA(N.cv, 9_910n), untukA(N.n4, 99_099n, false),
      tanpaKomisi(),
      barisNota(N.nb, { penerimaId: T.b, penerimaNama: NAMA.b, komisiJumlah: 9_910n, proyekId: P.p3, proyekNama: NAMA_P.p3 }),
      barisNota(N.nc, { penerimaId: T.c, penerimaNama: NAMA.c, komisiJumlah: 9_910n })];
    for (const h of harap) expect(semua.find((x) => x.notaId === h.notaId), h.nomor).toEqual(h);
    expect(await a.komisiNota(CV, { ...RENTANG(), penerima: null, proyek: null, status: null }, 1000, 0)).toEqual(semua);
    expect(await a.komisiNota(TOKO2, { ...RENTANG(), penerima: T.a }, 1000, 0)).toEqual([untukA(N.t2, 33_000n)]);
  });

  it("each filter and all of them; the second page", async () => {
    // [rev 3.54] (decision 405) the person filter is on the tukang, so his project notas without a commission are his too
    const rA = [untukA(N.n1, 19_820n), untukA(N.cv, 9_910n), untukA(N.n4, 99_099n, false), tanpaKomisi()].sort((x, y) => x.nomor.localeCompare(y.nomor));
    expect(await a.komisiNota(CV, { ...RENTANG(), penerima: T.a }, 1000, 0)).toEqual(rA);
    expect((await a.komisiNota(CV, { ...RENTANG(), proyek: P.p1 }, 1000, 0)).map((x) => x.notaId).sort()).toEqual([N.n1.id, N.cv.id].sort());
    expect((await a.komisiNota(CV, { ...RENTANG(), penerima: T.a, proyek: P.p1, status: "aktif" }, 1000, 0)).map((x) => x.notaId).sort())
      .toEqual([N.n1.id, N.cv.id].sort());
    expect(await a.komisiNota(CV, { ...RENTANG(), penerima: T.a, status: "dibatalkan" }, 1000, 0)).toEqual([]);
    expect(await a.komisiNota(CV, { ...RENTANG(), penerima: T.a }, 2, 0)).toEqual(rA.slice(0, 2));
    expect(await a.komisiNota(CV, { ...RENTANG(), penerima: T.a }, 2, 2)).toEqual(rA.slice(2));
    expect(ringkasKomisi(rA)).toEqual({ jumlahNota: 4n, total: 1_554_000n, komisi: 128_829n });
  });
});

/** A bayar_komisi payload as BayarKomisi.tsx and KomisiSaldo.tsx send it: for a nota, or from the balance they show (decision 413). */
const muatanBayar = (penerima: string, bruto: number, tempat: "laci" | "kas" | "rekening", neto: number, untuk: string | { saldo: number }, catatan: string | null = null): J =>
  ({ versi: 1, penerima_id: penerima, bruto, tempat, catatan, neto_tampil: neto,
    ...(typeof untuk === "string" ? { nota_id: untuk } : { nota_id: null, saldo_tampil: untuk.saldo }) });
type Bayar = "b1" | "b2" | "b3" | "bb" | "bt";
const B = {} as Record<Bayar, string>;
/** A payment as the BayarKomisi row the Pembayaran screen gets. */
const barisBayar = (id: string, o: Partial<BarisBayarKomisi>): BarisBayarKomisi => ({
  tokoId: CV, bayarKomisiId: id, tanggal: HARI, dibuatPada: waktu(), penerimaId: T.a, penerimaNama: NAMA.a, jenisIdentitas: "nik",
  nomorIdentitas: NIK.a, bruto: 0n, dasarPersen: 50, tarifBp: 500, kodeObjek: KODE_OBJEK, pph21: 0n, neto: 0n, tempat: "rekening", sesiKasId: null,
  notaId: null, notaNomor: null, status: "dibayar", dibatalkanPada: null, alasanBatal: null, dibatalkanOleh: null, catatan: null,
  dibuatOleh: PEMILIK, dibuatOlehNama: nama[PEMILIK]!, notaStatus: null, orangBadan: "orang_pribadi", dibatalkanOlehNama: null, ...o,
});
const b1 = () => barisBayar(B.b1, { bruto: 19_820n, pph21: 496n, neto: 19_324n, tempat: "laci", sesiKasId: SESI_CV, notaId: N.n1.id,
  notaNomor: N.n1.nomor, notaStatus: "aktif", dibuatOleh: KASIR, dibuatOlehNama: nama[KASIR]! });
const b2 = (o: Partial<BarisBayarKomisi> = {}) => barisBayar(B.b2, { bruto: 10_000n, pph21: 250n, neto: 9_750n, catatan: "uji rekening", ...o });
const b3 = (o: Partial<BarisBayarKomisi> = {}) => barisBayar(B.b3, { bruto: 9_909n, pph21: 248n, neto: 9_661n, tempat: "laci", sesiKasId: SESI_CV,
  dibuatOleh: KASIR, dibuatOlehNama: nama[KASIR]!, ...o });
const batal = (alasan: string) => ({ status: "dibatalkan" as const, dibatalkanPada: waktu(), alasanBatal: alasan, dibatalkanOleh: PEMILIK,
  dibatalkanOlehNama: nama[PEMILIK]! });
/** (decision 412) the newest payment not cancelled, as both balance lists give it. */
const terakhir = (bruto: bigint | null) => ({ terakhirBayarPada: bruto === null ? null : waktu(), terakhirBayarBruto: bruto });
/** A recipient as the Saldo screen gets him. */
const saldo = (x: "a" | "b" | "c", akrual: bigint, dibayar: bigint, pph21: bigint, akhir: bigint | null, toko: string = CV): BarisSaldoKomisi => ({
  tokoId: toko, penerimaId: T[x], nama: NAMA[x], terimaKomisi: x === "a", identitasLengkap: x !== "c", akrual, dibayar, pph21, saldo: akrual - dibayar, ...terakhir(akhir),
});
const saldoSatu = async (penerima: string, toko: string = CV) => a.saldoKomisi(toko, penerima, 1000, 0);

describe("bayar_komisi and batalkan_bayar_komisi, each read back", () => {
  it("bayar_komisi by the kasir from the drawer for the nota: the answer's rows, then the drawer", async () => {
    await sebagai(KASIR);
    const sebelum = (await a.sesiKasAktif(CV)).sesi!;
    expect(await a.aksiSekali("bayar_komisi", CV, randomUUID(), muatanBayar(T.a, 19_820, "laci", 1, N.n1.id)))
      .toMatchObject({ ok: false, kode: "KOMISI_BERUBAH", rincian: { bruto: 19_820, pph21: 496, neto: 19_324 } });
    expect(await a.aksiSekali("bayar_komisi", CV, randomUUID(), muatanBayar(T.a, 128_830, "laci", 1, { saldo: 128_829 })))
      .toMatchObject({ ok: false, kode: "KOMISI_MELEBIHI_SALDO", rincian: { saldo: 128_829 } });
    expect(await a.aksiSekali("bayar_komisi", CV, randomUUID(), muatanBayar(T.c, 9_910, "laci", 9_662, { saldo: 9_910 })))
      .toMatchObject({ ok: false, kode: "KOMISI_PERLU_IDENTITAS", rincian: { penerima_id: T.c } });

    const d = await ok("bayar_komisi", CV, muatanBayar(T.a, 19_820, "laci", 19_324, N.n1.id));
    B.b1 = d.bayar_komisi.id;
    expect(d.saldo).toBe(109_009);
    expect(d.bayar_komisi).toEqual({ id: idBaru(), toko_id: CV, penerima_id: T.a, tanggal: HARI, bruto: 19_820, dasar_persen: 50, tarif_bp: 500,
      kode_objek: KODE_OBJEK, pph21: 496, neto: 19_324, tempat: "laci", sesi_kas_id: SESI_CV, nota_id: N.n1.id, penerima_nama: NAMA.a,
      jenis_identitas: "nik", nomor_identitas: NIK.a, catatan: null, dibuat_oleh: KASIR, permintaan_aksi_id: idBaru(), dibuat_pada: waktu() });
    expect(d.mutasi_uang).toMatchObject({ toko_id: CV, tempat: "laci", jenis: "komisi_dibayar", jumlah: -19_324, sesi_kas_id: SESI_CV });

    const l = await a.sesiKasAktif(CV);
    expect(l.sesi!.kasKeluar).toBe(sebelum.kasKeluar - 19_324);
    expect(l.sesi!.uangSeharusnya).toBe(sebelum.uangSeharusnya - 19_324);
    expect(l.mutasi.filter((m) => m.jenis === "komisi_dibayar" && m.jumlah === -19_324).at(-1)).toEqual({
      jenis: "komisi_dibayar", jumlah: -19_324, catatan: `Komisi ${NAMA.a}`, waktu: expect.any(String), dibuatOleh: KASIR, notaNomor: null });
  });

  it("bayar_komisi: the owner from the account, the kasir from the drawer, B in full, store 2; a kasir may not use the account", async () => {
    await sebagai(KASIR);
    expect(await a.aksiSekali("bayar_komisi", CV, randomUUID(), muatanBayar(T.a, 10_000, "rekening", 9_750, { saldo: 109_009 })))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    B.b3 = (await ok("bayar_komisi", CV, muatanBayar(T.a, 9_909, "laci", 9_661, { saldo: 109_009 }))).bayar_komisi.id;
    await sebagai(PEMILIK);
    // (413) the owner's screen still shows the balance from before the kasir's payment
    const basi = await a.aksiSekali("bayar_komisi", CV, randomUUID(), muatanBayar(T.a, 9_909, "rekening", 9_661, { saldo: 109_009 }));
    expect(basi).toMatchObject({ ok: false, kode: "KOMISI_SALDO_BERUBAH", pesan: "Saldo komisi tukang ini sudah berubah sejak layar ini dibuka. Periksa lagi, lalu bayar." });
    expect(basi.rincian).toEqual({ saldo: 99_100, terakhir_bayar_pada: waktu(), terakhir_bayar_bruto: 9_909 });
    const d = await ok("bayar_komisi", CV, muatanBayar(T.a, 10_000, "rekening", 9_750, { saldo: 99_100 }, "uji rekening"));
    B.b2 = d.bayar_komisi.id;
    expect(d.saldo).toBe(89_100);
    expect(d.bayar_komisi).toMatchObject({ sesi_kas_id: null, nota_id: null, catatan: "uji rekening" });
    B.bb = (await ok("bayar_komisi", CV, muatanBayar(T.b, 9_910, "rekening", 9_662, { saldo: 9_910 }))).bayar_komisi.id;
    const t2 = await ok("bayar_komisi", TOKO2, muatanBayar(T.a, 33_000, "rekening", 32_175, N.t2.id));
    B.bt = t2.bayar_komisi.id;
    expect(t2.saldo).toBe(0);
    // store 2's payment does not move the CV's balance
    expect(await saldoSatu(T.a)).toEqual([saldo("a", 128_829n, 39_729n, 994n, 10_000n)]);
    expect(await saldoSatu(T.a, TOKO2)).toEqual([saldo("a", 33_000n, 33_000n, 825n, 33_000n, TOKO2)]);
    expect(await a.bayarKomisi(TOKO2, { ...RENTANG(), penerima: T.a }, 1000, 0)).toEqual([barisBayar(B.bt, { tokoId: TOKO2, bruto: 33_000n,
      pph21: 825n, neto: 32_175n, notaId: N.t2.id, notaNomor: N.t2.nomor, notaStatus: "aktif" })]);
  });

  it("batalkan_bayar_komisi by the owner: the answer, then the payment as cancelled and the balance back", async () => {
    await sebagai(PEMILIK);
    const d = await ok("batalkan_bayar_komisi", CV, { versi: 1, bayar_komisi_id: B.b2, alasan: "salah rekening uji" });
    expect(d).toEqual({ bayar_komisi_id: B.b2, saldo: 99_100, mutasi_uang: expect.objectContaining({ tempat: "rekening", jumlah: 9_750,
      sesi_kas_id: null, jenis: "komisi_dibayar", catatan: "salah rekening uji", membalik_mutasi_id: idBaru() }) });
    const laci = await ok("batalkan_bayar_komisi", CV, { versi: 1, bayar_komisi_id: B.b3, alasan: "tukang belum terima" });
    expect(laci).toMatchObject({ bayar_komisi_id: B.b3, saldo: 109_009, mutasi_uang: { tempat: "laci", jumlah: 9_661, sesi_kas_id: SESI_CV } });
    expect(await a.aksiSekali("batalkan_bayar_komisi", CV, randomUUID(), { versi: 1, bayar_komisi_id: B.b2, alasan: "lagi" }))
      .toMatchObject({ ok: false, kode: "BAYAR_KOMISI_SUDAH_BATAL", rincian: { bayar_komisi_id: B.b2 } });
    expect(await a.bayarKomisi(CV, { ...RENTANG(), penerima: T.a, status: "dibatalkan" }, 1000, 0))
      .toEqual([b3(batal("tukang belum terima")), b2(batal("salah rekening uji"))]);
    expect(await saldoSatu(T.a)).toEqual([saldo("a", 128_829n, 19_820n, 496n, 19_820n)]);
  });

  it("a nota cancelled after its commission was paid: the nota row ends, the balance goes negative (lebih bayar)", async () => {
    await sebagai(KASIR);
    const minta = await ok("minta_persetujuan", CV, { versi: 1, jenis_aksi: "batalkan", nota_id: N.nb.id, alasan: `Uji ${TAG}`, rincian: {} });
    const s = minta.permintaan_persetujuan.id as string;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: s, keputusan: "disetujui", cara: "pin_di_kasir" }, { jalur: "S" });
    const j = await a.aksiSekali("batalkan_nota", CV, randomUUID(),
      { versi: 1, nota_id: N.nb.id, alasan: "uji batal", persetujuan_id: s, pengembalian: { metode: "transfer", referensi: null } });
    expect(j.ok, JSON.stringify([j.kode, j.rincian])).toBe(true);
    // [rev 3.54] (decision 403) B was paid for this nota: the answer warns, its pesan already holding the name and the amount
    expect(j.peringatan).toEqual([{ kode: "KOMISI_LEBIH_BAYAR",
      pesan: `Komisi ${NAMA.b} sudah terbayar lebih Rp 9.910. Kelebihannya dipotong dari komisi berikutnya.`,
      rincian: { penerima_id: T.b, nama: NAMA.b, lebih: 9_910 } }]);
    await sebagai(PEMILIK);
    expect(await a.komisiNota(CV, { ...RENTANG(), penerima: T.b, status: "dibatalkan" }, 1000, 0))
      .toEqual([barisNota(N.nb, { status: "dibatalkan", berakhirTanggal: HARI, penerimaId: T.b, penerimaNama: NAMA.b, komisiJumlah: 9_910n,
        proyekId: P.p3, proyekNama: NAMA_P.p3 })]);
    expect(await a.komisiNota(CV, { ...RENTANG(), penerima: T.b, status: "aktif" }, 1000, 0)).toEqual([]);
    expect(await saldoSatu(T.b)).toEqual([saldo("b", 0n, 9_910n, 248n, 9_910n)]);
  });
});

describe("bayarKomisi and saldoKomisi (owner): every filter, the pages", () => {
  beforeAll(async () => {
    await sebagai(PEMILIK);
  });

  it("bayarKomisi: no filter, null filters, recipient, status, both; the second page", async () => {
    const semua = await a.bayarKomisi(CV, RENTANG(), 1000, 0);
    expect(await a.bayarKomisi(CV, { ...RENTANG(), penerima: null, status: null }, 1000, 0)).toEqual(semua);
    const rA = await a.bayarKomisi(CV, { ...RENTANG(), penerima: T.a }, 1000, 0);
    // in the order paid: from the drawer for the nota, from the drawer, from the account
    expect(rA).toEqual([b1(), b3(batal("tukang belum terima")), b2(batal("salah rekening uji"))]);
    expect(semua.filter((x) => x.penerimaId === T.a)).toEqual(rA);
    expect(await a.bayarKomisi(CV, { ...RENTANG(), penerima: T.a, status: "dibayar" }, 1000, 0)).toEqual([b1()]);
    const sah = await a.bayarKomisi(CV, { ...RENTANG(), status: "dibayar" }, 1000, 0);
    expect(sah.map((x) => x.bayarKomisiId)).toEqual(semua.filter((x) => x.status === "dibayar").map((x) => x.bayarKomisiId));
    expect(await a.bayarKomisi(CV, { ...RENTANG(), penerima: T.a }, 2, 2)).toEqual(rA.slice(2));
    expect(await a.bayarKomisi(CV, RENTANG(), 2, 2)).toEqual(semua.slice(2, 4));
    expect(ringkasBayar(rA)).toEqual({ bruto: 19_820n, pph21: 496n, neto: 19_324n });
  });

  it("saldoKomisi: everyone (ordered by name), one recipient, the second page", async () => {
    const semua = await a.saldoKomisi(CV, null, 1000, 0);
    const kita = semua.filter((x) => x.nama.endsWith(TAG));
    expect(kita).toEqual([saldo("a", 128_829n, 19_820n, 496n, 19_820n), saldo("b", 0n, 9_910n, 248n, 9_910n), saldo("c", 9_910n, 0n, 0n, null)]);
    expect(await a.saldoKomisi(CV, null, 2, 2)).toEqual(semua.slice(2, 4));
    expect(await saldoSatu(T.c)).toEqual([kita[2]]);
    expect(await saldoSatu(randomUUID())).toEqual([]);
    expect(ringkasSaldo(kita)).toEqual({ saldo: 118_919n, lebihBayar: 9_910n });
  });

  it("kasir, kasir_senior and admin are refused all three reads", async () => {
    for (const uid of [KASIR, SENIOR, ADMIN]) {
      await sebagai(uid);
      await expect(a.komisiNota(CV, RENTANG(), 10, 0), uid).rejects.toMatchObject(ditolak("PERAN_TIDAK_BOLEH"));
      await expect(a.bayarKomisi(CV, RENTANG(), 10, 0), uid).rejects.toMatchObject(ditolak("PERAN_TIDAK_BOLEH"));
      await expect(a.saldoKomisi(CV, null, 10, 0), uid).rejects.toMatchObject(ditolak("PERAN_TIDAK_BOLEH"));
    }
  });
});

describe("the Margin report's commission and the tax row's switch (owner)", () => {
  beforeAll(async () => {
    await sebagai(PEMILIK);
  });

  it("the period's commission (KomisiNota status aktif, all pages) leaves the cancelled nota out; the margin lines are of the same notas", async () => {
    const nota: BarisKomisiNota[] = [];
    for (;;) {
      const hal = await a.komisiNota(CV, { ...RENTANG(), status: "aktif" }, 3, nota.length);
      nota.push(...hal);
      if (hal.length < 3) break;
    }
    expect(new Set(nota.map((x) => x.notaId)).size).toBe(nota.length);
    const kita = nota.filter((x) => [T.a, T.b, T.c].includes(x.penerimaId ?? ""));
    // A: 19,820 + 9,910 + 99,099; C: 9,910; B's nota was cancelled
    expect(ringkasKomisi(kita).komisi).toBe(138_739n);
    const margin = await a.penjualanMargin(CV, { ...RENTANG(), barang: ITEM.cv.barang }, 1000, 0);
    const n1 = margin.filter((x) => x.notaId === N.n1.id);
    // 222,000 inside 11 % = 200,000 net; cost 2 x 60,000; the commission is not part of a margin line
    expect(n1).toMatchObject([{ arah: "jual", hargaJual: 200_000n, hpp: 120_000n, margin: 80_000n }]);
    expect(margin.filter((x) => x.notaId === N.nb.id).map((x) => x.arah).sort()).toEqual(["balik", "jual"]);
  });

  it("a tax row with 'Komisi dari selisih penuh': saved as the screen sends it, read back by the owner and by the till", async () => {
    // a row far in the future, so no sale of any test is computed with it; saved once on posdb, read every run
    const TGL = "2099-01-01";
    const catatan = "uji selisih penuh";
    let daftar: PengaturanPajakBaris[] = await a.pengaturanPajak(CV);
    if (!daftar.some((x) => x.berlakuMulai === TGL)) {
      const h = muatanPajak(daftar, { berlakuMulai: TGL, pkp: true, catatan, komisiSelisihPenuh: true }, HARI);
      const d = await ok("tambah_pengaturan_pajak", CV, h.muatan!);
      expect(d.pengaturan_pajak).toMatchObject({ toko_id: CV, berlaku_mulai: TGL, komisi_selisih_penuh: true });
      daftar = await a.pengaturanPajak(CV);
    }
    expect(daftar.find((x) => x.berlakuMulai === TGL)).toMatchObject({ pkp: true, komisiSelisihPenuh: true, catatan, komisiTarifBp: 500, komisiDasarPersen: 50 });
    expect(daftar.filter((x) => x.berlakuMulai <= HARI).every((x) => x.komisiSelisihPenuh === false)).toBe(true);
    await sebagai(KASIR);
    const kasir = await a.pajakKasir(CV);
    expect(kasir.find((x) => x.berlakuMulai === TGL)).toMatchObject({ pkp: true, komisiSelisihPenuh: true });
    expect(pajakKomisiDari(kasir, TGL)!.selisihPenuh).toBe(true);
    expect(pajakKomisiDari(kasir, HARI)!.selisihPenuh).toBe(false);
  });
});

// [rev 3.54] (decisions 400-409). Last in the file: these add people, notas and a payment of their own, after the exact lists above.
/** A customer of this run, registered through the till's action; `o` adds to or replaces the fields. */
async function daftar(kunci: string, namaPlg: string, o: J = {}): Promise<string> {
  const d = await ok("simpan_pelanggan", CV, { versi: 1, pelanggan: { id: null, kode: `${TAG}-${kunci}`.toUpperCase().slice(0, 20), nama: namaPlg,
    jenis: "tukang", orang_badan: "orang_pribadi", ...o } });
  return d.pelanggan.id as string;
}
const namaDari = (r: readonly { nama: string }[]) => r.map((x) => x.nama);
/** The first day of the month after `tgl` (YYYY-MM-DD). */
const bulanDepan = (tgl: string) => new Date(Date.UTC(Number(tgl.slice(0, 4)), Number(tgl.slice(5, 7)), 1)).toISOString().slice(0, 10);

describe("[rev 3.54] the searches ignore case and take a typed %, _ and \\ as text (decision 407)", () => {
  const BANG = { cari: `Bang Uji Cari ${TAG}`, persen: `Bang 100% ${TAG}`, kata: `Bang 100 Persen ${TAG}`, garis: `Bang A_B ${TAG}`,
    huruf: `Bang AxB ${TAG}`, miring: `Bang C\\D ${TAG}`, intern: `Bang Intern ${TAG}` };
  let idCari = "";

  beforeAll(async () => {
    await sebagai(KASIR);
    idCari = await daftar("s1", BANG.cari);
    await daftar("s2", BANG.persen);
    await daftar("s3", BANG.kata);
    await daftar("s4", BANG.garis);
    await daftar("s5", BANG.huruf);
    await daftar("s6", BANG.miring);
    await daftar("s7", BANG.intern, { jenis: "internal" });
  });

  it("daftarPelanggan: a name typed in lower or upper case is found, with every field", async () => {
    const satu = await a.pelangganById(CV, idCari);
    expect(await a.daftarPelanggan(CV, BANG.cari.toLowerCase(), 20, 0)).toEqual([satu]);
    expect(await a.daftarPelanggan(CV, BANG.cari.toUpperCase(), 20, 0)).toEqual([satu]);
  });

  it("cariPenerimaKomisi: ignores case, the regular commission tukang first, never an internal customer; paged", async () => {
    const r = await a.cariPenerimaKomisi(CV, TAG.toLowerCase(), 100, 0);
    expect(r[0]).toEqual(await a.pelangganById(CV, T.a));
    expect(r.slice(1).every((x) => !x.terimaKomisi)).toBe(true);
    expect(namaDari(r)).toContain(BANG.cari);
    expect(namaDari(r)).not.toContain(BANG.intern);
    expect(namaDari(await a.daftarPelanggan(CV, TAG.toLowerCase(), 100, 0))).toContain(BANG.intern);
    expect(await a.cariPenerimaKomisi(CV, TAG, 1, 0)).toEqual(r.slice(0, 1));
    expect(await a.cariPenerimaKomisi(CV, TAG, 2, 1)).toEqual(r.slice(1, 3));
  });

  it("%, _ and \\ are no wildcards", async () => {
    for (const baca of [a.daftarPelanggan.bind(a), a.cariPenerimaKomisi.bind(a)]) {
      expect(namaDari(await baca(CV, `100% ${TAG}`, 20, 0))).toEqual([BANG.persen]);
      expect(namaDari(await baca(CV, `a_b ${TAG}`, 20, 0))).toEqual([BANG.garis]);
      expect(namaDari(await baca(CV, `c\\d ${TAG}`, 20, 0))).toEqual([BANG.miring]);
    }
    expect(await a.daftarProyek(CV, `ruko_uji ${TAG}`, 20, 0, { aktif: null })).toEqual([]);
    expect(await a.daftarProyek(CV, `proyek%${TAG}`, 20, 0, { aktif: null })).toEqual([]);
  });

  it("daftarProyek ignores case; tukangAktif hides the project of a tukang who was switched off, proyekById says so", async () => {
    expect(await a.daftarProyek(CV, `ruko uji ${TAG.toLowerCase()}`, 20, 0, { aktif: null })).toEqual([proyek("p2", { aktif: false })]);
    const tk = await daftar("s8", `Bang Uji Libur ${TAG}`);
    const namaP = `Proyek Libur ${TAG}`;
    const id = (await ok("simpan_proyek", CV, { versi: 1, proyek: { id: null, tukang_id: tk, nama: namaP } })).proyek.id as string;
    expect((await a.daftarProyek(CV, namaP, 20, 0, { tukangAktif: true })).map((x) => [x.proyekId, x.tukangAktif])).toEqual([[id, true]]);
    await ok("simpan_pelanggan", CV, { versi: 1, pelanggan: { id: tk, aktif: false } });
    expect(await a.daftarProyek(CV, namaP, 20, 0, { tukangAktif: true })).toEqual([]);
    expect((await a.daftarProyek(CV, namaP, 20, 0)).map((x) => [x.proyekId, x.tukangAktif])).toEqual([[id, false]]);
    expect((await a.daftarProyek(CV, namaP, 20, 0, { tukangAktif: null })).map((x) => x.proyekId)).toEqual([id]);
    expect(await a.proyekById(CV, id)).toMatchObject({ proyekId: id, nama: namaP, aktif: true, tukangAktif: false });
  });
});

describe("[rev 3.54] the unpaid list, the rules of a payment and the margin's commission", () => {
  const belum = (x: "a" | "c", sisa: bigint, akhir: bigint | null): BarisKomisiBelumDibayar => ({ penerimaId: T[x], nama: NAMA[x], orangBadan: "orang_pribadi",
    identitasLengkap: x !== "c", saldo: sisa, notaTerakhir: HARI, ...terakhir(akhir) });
  const kita = async () => (await a.komisiBelumDibayar(CV, 1000, 0)).filter((x) => x.nama.endsWith(TAG));

  it("komisiBelumDibayar (kasir): everyone still owed, not the overpaid one; paged; an admin is refused", async () => {
    await sebagai(KASIR);
    expect(await kita()).toEqual([belum("a", 109_009n, 19_820n), belum("c", 9_910n, null)]);
    const semua = await a.komisiBelumDibayar(CV, 1000, 0);
    expect(await a.komisiBelumDibayar(CV, 1, 1)).toEqual(semua.slice(1, 2));
    await sebagai(ADMIN);
    await expect(a.komisiBelumDibayar(CV, 10, 0)).rejects.toMatchObject(ditolak("PERAN_TIDAK_BOLEH"));
  });

  it("a payment for a nota takes at most that nota's commission, less what was paid from the balance since (decisions 400, 414)", async () => {
    await sebagai(KASIR);
    expect(await a.aksiSekali("bayar_komisi", CV, randomUUID(), muatanBayar(T.a, 99_100, "laci", 1, N.n4.id)))
      .toMatchObject({ ok: false, kode: "KOMISI_MELEBIHI_SALDO", rincian: { saldo: 99_099 } });
    await sebagai(PEMILIK);
    const id = (await ok("bayar_komisi", CV, muatanBayar(T.a, 1_000, "rekening", 975, { saldo: 109_009 }))).bayar_komisi.id;
    expect(await a.aksiSekali("bayar_komisi", CV, randomUUID(), muatanBayar(T.a, 98_100, "rekening", 1, N.n4.id)))
      .toMatchObject({ ok: false, kode: "KOMISI_MELEBIHI_SALDO", rincian: { saldo: 98_099 } });
    await ok("batalkan_bayar_komisi", CV, { versi: 1, bayar_komisi_id: id, alasan: "uji batas nota" });
  });

  it("commission to a business is held, and stays in the unpaid list as a business (decision 401)", async () => {
    await sebagai(PEMILIK);
    const namaB = `Toko Uji Badan ${TAG}`;
    const id = await daftar("bd", namaB, { orang_badan: "badan", jenis_identitas: "npwp", nomor_identitas: `33${String(Date.now()).padStart(14, "0")}` });
    await ok("simpan_syarat_pelanggan", CV, { versi: 1, pelanggan_id: id, tingkat_harga: "tukang" });
    await sebagai(KASIR);
    await ok("simpan_nota", CV, muatanNota(CV, 1, { penerima: id, komisi: 9_910 }));
    expect(await a.aksiSekali("bayar_komisi", CV, randomUUID(), muatanBayar(id, 9_910, "laci", 9_662, { saldo: 9_910 })))
      .toMatchObject({ ok: false, kode: "KOMISI_BADAN_DITAHAN", rincian: { penerima_id: id },
        pesan: "Komisi untuk badan usaha belum bisa dibayar: menunggu jawaban konsultan pajak. Komisinya tetap tercatat." });
    expect((await kita()).find((x) => x.penerimaId === id)).toEqual({ penerimaId: id, nama: namaB, orangBadan: "badan", identitasLengkap: true,
      saldo: 9_910n, notaTerakhir: HARI, ...terakhir(null) });
  });

  it("a kasir may not change the identity of a customer who was paid (decision 402)", async () => {
    await sebagai(KASIR);
    expect(await a.aksiSekali("simpan_pelanggan", CV, randomUUID(), { versi: 1, pelanggan: { id: T.b, nomor_identitas: "3300000000000001" } }))
      .toMatchObject({ ok: false, kode: "UBAH_KHUSUS_PEMILIK", rincian: { kolom: "nomor_identitas" } });
  });

  it("komisiMargin: + on the nota's month, - in the month it ended; the paid nota and its payment say so (decisions 404, 405)", async () => {
    await sebagai(KASIR);
    const n: NotaLengkap = (await ok("simpan_nota", CV, muatanNota(CV, 1, { penerima: T.a, komisi: 9_910 }))).nota;
    const bayar = (await ok("bayar_komisi", CV, muatanBayar(T.a, 9_910, "laci", 9_662, n.id))).bayar_komisi.id as string;
    const DEPAN = bulanDepan(HARI);
    // cancelled next month: the database's clock is given to the action (the app has no way to choose it)
    const o = () => ({ waktu: `${DEPAN}T03:00:00.000Z`, kunci: randomUUID() });
    const minta = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: n.id, alasan: `Uji ${TAG}`, rincian: {} }, o());
    const s = (minta.data.permintaan_persetujuan as J).id as string;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: s, keputusan: "disetujui", cara: "pin_di_kasir" }, { ...o(), jalur: "S" });
    await aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: n.id, alasan: "uji batal", persetujuan_id: s,
      pengembalian: { metode: "transfer", referensi: null } }, o());

    await expect(a.komisiMargin(CV, { dari: HARI, sampai: DEPAN }, 10, 0)).rejects.toMatchObject(ditolak("PERAN_TIDAK_BOLEH"));
    await sebagai(PEMILIK);
    const baris = (arah: "jual" | "balik"): BarisKomisiMargin => ({ tanggal: arah === "jual" ? HARI : DEPAN, arah, notaId: n.id, nomor: n.nomor,
      penerimaId: T.a, penerimaNama: NAMA.a, jumlah: arah === "jual" ? 9_910n : -9_910n });
    const punya = async (dari: string, sampai: string) => (await a.komisiMargin(CV, { dari, sampai }, 1000, 0)).filter((x) => x.notaId === n.id);
    expect(await punya(HARI, HARI)).toEqual([baris("jual")]);
    expect(await punya(DEPAN, DEPAN)).toEqual([baris("balik")]);
    expect(await punya(HARI, DEPAN)).toEqual([baris("jual"), baris("balik")]);
    const semua = await a.komisiMargin(CV, { dari: HARI, sampai: DEPAN }, 1000, 0);
    expect(await a.komisiMargin(CV, { dari: HARI, sampai: DEPAN }, 2, 1)).toEqual(semua.slice(1, 3));
    expect((await a.komisiNota(CV, { ...RENTANG(), penerima: T.a, status: "dibatalkan" }, 1000, 0)).find((x) => x.notaId === n.id))
      .toMatchObject({ dibayarNota: 9_910n, berakhirTanggal: DEPAN, tukangId: T.a });
    expect((await a.bayarKomisi(CV, { ...RENTANG(), penerima: T.a }, 1000, 0)).find((x) => x.bayarKomisiId === bayar))
      .toMatchObject({ status: "dibayar", notaStatus: "dibatalkan", orangBadan: "orang_pribadi" });
  });

  it("Laporan pengeluaran: a commission payment and its cancellation are category Komisi, with the payment's nota (decision 408)", async () => {
    await sebagai(PEMILIK);
    const f = { dari: HARI, sampai: HARI, jenis: "komisi_dibayar" };
    for (const r of [await a.laporanPengeluaran(CV, f, 1000, 0), await a.laporanPengeluaranNilai(CV, f, 1000, 0)]) {
      // the drawer payment of nota n1 (19,324), paid above
      expect(r.find((x) => x.notaId === N.n1.id)).toMatchObject({ jumlah: 19_324n, kategoriBiaya: "Komisi", kategoriBiayaId: null, nomorNota: N.n1.nomor });
      // the cancelled drawer payment of 9,661 and the row that mirrors it
      expect(r.filter((x) => x.jumlah === -9_661n || x.jumlah === 9_661n).map((x) => x.kategoriBiaya)).toEqual(expect.arrayContaining(["Komisi"]));
      expect(r.some((x) => x.jumlah === -9_661n && x.catatan === "tukang belum terima" && x.kategoriBiaya === "Komisi")).toBe(true);
    }
  });
});
