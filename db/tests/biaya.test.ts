// [rev 3.49] The office expenses and the expense categories (decisions 343-347; spec 4.10 catat_biaya, batalkan_biaya,
// simpan_kategori_biaya, tandai_kategori_biaya, 2.3.22 penerima / nomor_bukti / membalik_mutasi_id, 4.5 the approval
// kind 'biaya', 8.3 VBiaya and VLaporanPengeluaranNilai): the owner and the admin (where admin_penuh) record an expense
// from the office cash (kas) or the bank account with its category in one action; an admin's expense above the free
// limit needs the owner's approval bound to the whole payload; kas never goes below 0; only the owner cancels an
// expense (a mirror row dated the day of the cancellation, read as a minus expense under the original's category);
// categories are switched off, never deleted; the admin never tags a drawer row. The two stores never mix. Every
// name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { ADMIN, CV, type Jawaban, KASIR, KONSULTAN, LUAR, type OpsiAksi, PEMILIK, SENIOR, TOKO2, aksi, aksiOk, aturAdminPenuh,
  isiUji, kunciBaru } from "./isi-uji.ts";
import { setuju } from "./beli-bantu.ts";
import { bacaView } from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** Increasing instants on 5 January 2027 from 11:00 WIB (the CV sells from 1 December 2026), one second apart. */
let detik = 0;
const t = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-05T04:00:00.000Z") + 1000 * detik++).toISOString() });
/** Instants on 6 January 2027 (a later day: a cancellation is dated the day it is made). */
let detik6 = 0;
const t6 = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-06T04:00:00.000Z") + 1000 * detik6++).toISOString() });
/** TOKO2 sells from 2027-02-01: instants on 3 February 2027. */
let detik2 = 0;
const t2 = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-02-03T04:00:00.000Z") + 1000 * detik2++).toISOString() });

let KAT = "";      // CV "Solar genset", active
let KAT2 = "";     // CV "Internet", active
let KAT_MATI = ""; // CV "Lama", switched off
let KAT_T2 = "";   // TOKO2 "Air PDAM"
let BATAS = 0;     // the CV's batas_kas_keluar_bebas

const muatan = (lain: J = {}): J => ({ versi: 1, tempat: "kas", kategori_biaya_id: KAT, jumlah: 25_000, penerima: "Toko Lampu Uji",
  nomor_bukti: "KW-001", catatan: "Lampu gudang", ...lain });
const biaya = (uid: string, lain: J = {}, opsi: OpsiAksi = t(), toko = CV) => aksi(k, uid, toko, "catat_biaya", muatan(lain), opsi);
const biayaOk = async (uid: string, lain: J = {}, opsi: OpsiAksi = t(), toko = CV) => {
  const j = await biaya(uid, lain, opsi, toko);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j;
};
const batal = (id: string, alasan = "Salah catat", uid = PEMILIK, opsi: OpsiAksi = t()) =>
  aksi(k, uid, CV, "batalkan_biaya", { versi: 1, mutasi_uang_id: id, alasan }, opsi);
const tandai = (uid: string, mutasi: string, kategori: string | null, opsi: OpsiAksi = t(), toko = CV) =>
  aksi(k, uid, toko, "tandai_kategori_biaya", { versi: 1, mutasi_uang_id: mutasi, kategori_biaya_id: kategori }, opsi);
const simpanKat = (uid: string, kategori: J, toko = CV, opsi: OpsiAksi = toko === CV ? t() : t2()) =>
  aksi(k, uid, toko, "simpan_kategori_biaya", { versi: 1, kategori }, opsi);
/** The office cash of a store, by the database's own helper. */
const saldoKas = async (toko = CV) => Number((await k.query("SELECT _saldo_kas($1::uuid) AS s", [toko])).rows[0].s);
/** Brings the CV's kas to exactly `jumlah` through the owner's actions (setoran_modal in, pindah to rekening out). */
async function aturKas(jumlah: number): Promise<void> {
  const s = await saldoKas();
  if (s > jumlah) await aksiOk(k, PEMILIK, CV, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: s - jumlah }, t());
  if (s < jumlah) {
    await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "kas", jumlah: jumlah - s,
      catatan: "Isi kas uji" }, t());
  }
  expect(await saldoKas()).toBe(jumlah);
}
const hitung = async (tabel: string) => Number((await k.query(`SELECT count(*) FROM ${tabel}`)).rows[0].count);
const jejak = async () => ({ uang: await hitung("mutasi_uang"), tanda: await hitung("kategori_mutasi_uang"),
  kat: await hitung("kategori_biaya"), setuju: await hitung("permintaan_persetujuan") });
/** The payload without versi and persetujuan_id: what the owner approves (rincian, key 'muatan'). */
const rincianDari = (m: J) => {
  const r = { ...m };
  delete r.versi;
  delete r.persetujuan_id;
  return r;
};
const angka = (r: J): J => Object.fromEntries(Object.entries(r).map(([a, b]) => [a, typeof b === "string" && /^-?\d+$/.test(b) ? Number(b) : b]));
const laporan = async (ids: string[]) => (await bacaView(k, "VLaporanPengeluaranNilai", "v.mutasi_uang_id = ANY ($1::uuid[])", [ids]))
  .map(angka).sort((a, b) => String(a.waktu).localeCompare(String(b.waktu)));
const vbiaya = async (where: string, args: unknown[] = []) => (await bacaView(k, "VBiaya", where, args)).map(angka);
const baris = async (id: string): Promise<J> => (await k.query("SELECT * FROM mutasi_uang WHERE id = $1", [id])).rows[0];
const minta = (uid: string, rincian: J, toko = CV, opsi: OpsiAksi = t(), lain: J = {}) =>
  aksi(k, uid, toko, "minta_persetujuan", { versi: 1, jenis_aksi: "biaya", alasan: "Uji biaya", rincian, ...lain }, opsi);

let SESI = "";

beforeAll(async () => {
  db = await isiUji("biaya");
  k = db.klien;
  await aturAdminPenuh(k, CV, true, t());
  const pertama = (await aksiOk(k, PEMILIK, CV, "simpan_kategori_biaya", { versi: 1, kategori: { nama: "Solar genset" } }, t())).data.kategori_biaya;
  expect(pertama.urutan).toBe(1);   // the store's first category
  KAT = pertama.id;
  KAT2 = (await aksiOk(k, PEMILIK, CV, "simpan_kategori_biaya", { versi: 1, kategori: { nama: "Internet", urutan: 5 } }, t())).data.kategori_biaya.id;
  KAT_MATI = (await aksiOk(k, PEMILIK, CV, "simpan_kategori_biaya", { versi: 1, kategori: { nama: "Lama", aktif: false } }, t())).data.kategori_biaya.id;
  KAT_T2 = (await aksiOk(k, PEMILIK, TOKO2, "simpan_kategori_biaya", { versi: 1, kategori: { nama: "Air PDAM" } }, t2())).data.kategori_biaya.id;
  BATAS = Number((await k.query("SELECT batas_kas_keluar_bebas AS b FROM toko WHERE id = $1", [CV])).rows[0].b);
  expect(BATAS).toBeGreaterThan(0);
  SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 }, t())).data.sesi_kas.id;
  await aturKas(5_000_000);
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("catat_biaya: who may record (nothing written on a refusal)", () => {
  it("kasir, senior and konsultan PERAN_TIDAK_BOLEH; a stranger BUKAN_ANGGOTA", async () => {
    const a = await jejak();
    for (const uid of [KASIR, SENIOR, KONSULTAN]) {
      expect(await biaya(uid), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { aksi: "catat_biaya" } });
    }
    expect(await biaya(LUAR)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await jejak()).toEqual(a);
  });

  it("the admin with admin_penuh off: PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'} on all four actions; the CV admin on TOKO2: BUKAN_ANGGOTA", async () => {
    await aturAdminPenuh(k, CV, false, t());
    try {
      const a = await jejak();
      const tolak = { ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh", peran: "admin" } };
      expect(await biaya(ADMIN)).toMatchObject(tolak);
      expect(await simpanKat(ADMIN, { nama: "Admin mati" })).toMatchObject(tolak);
      expect(await tandai(ADMIN, kunciBaru(), KAT)).toMatchObject(tolak);
      expect(await minta(ADMIN, rincianDari(muatan({ jumlah: BATAS + 1 })))).toMatchObject(tolak);
      expect(await jejak()).toEqual(a);
    } finally {
      await aturAdminPenuh(k, CV, true, t());
    }
    expect(await biaya(ADMIN, { kategori_biaya_id: KAT_T2 }, t2(), TOKO2)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await simpanKat(ADMIN, { nama: "Admin toko dua" }, TOKO2)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
  });

  it("batalkan_biaya is the owner's: the admin, a senior and a kasir PERAN_TIDAK_BOLEH", async () => {
    const u = (await biayaOk(PEMILIK)).data.mutasi_uang.id;
    for (const uid of [ADMIN, SENIOR, KASIR]) {
      expect(await batal(u, "Coba", uid), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { aksi: "batalkan_biaya" } });
    }
    expect(await hitung("mutasi_uang WHERE membalik_mutasi_id IS NOT NULL")).toBe(0);
  });
});

describe("catat_biaya: payload and state refusals", () => {
  it("payloads: a drawer or unknown place, 0, no category, long texts; zod refuses the same", async () => {
    const a = await jejak();
    const kasus: [J, string][] = [
      [{ tempat: "laci" }, "tempat"],
      [{ tempat: "brankas" }, "tempat"],
      [{ jumlah: 0 }, "jumlah"],
      [{ jumlah: -5 }, "jumlah"],
      [{ kategori_biaya_id: null }, "kategori_biaya_id"],
      [{ penerima: "x".repeat(81) }, "penerima"],
      [{ nomor_bukti: "x".repeat(41) }, "nomor_bukti"],
      [{ catatan: "x".repeat(201) }, "catatan"],
    ];
    for (const [ubah, kolom] of kasus) {
      const m = muatan(ubah);
      expect(await aksi(k, PEMILIK, CV, "catat_biaya", m, t()), JSON.stringify(ubah))
        .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
      expect(MUATAN.catat_biaya!.safeParse(m).success, JSON.stringify(ubah)).toBe(false);
    }
    // the texts are trimmed of spaces first: 80 characters inside spaces pass both sides
    expect(MUATAN.catat_biaya!.safeParse(muatan({ penerima: ` ${"y".repeat(80)} `, nomor_bukti: null, catatan: undefined })).success).toBe(true);
    expect(await jejak()).toEqual(a);
  });

  it("the category: unknown, switched off, or another store's is KATEGORI_TIDAK_DITEMUKAN", async () => {
    const a = await jejak();
    for (const kat of [kunciBaru(), KAT_MATI, KAT_T2]) {
      expect(await biaya(PEMILIK, { kategori_biaya_id: kat }), kat)
        .toMatchObject({ ok: false, kode: "KATEGORI_TIDAK_DITEMUKAN", rincian: { kategori_biaya_id: kat } });
    }
    expect(await jejak()).toEqual(a);
  });

  it("before the store's mulai_jual (TOKO2 sells from 1 Feb): BELUM_MULAI_JUAL, on kas and on rekening", async () => {
    for (const tempat of ["kas", "rekening"]) {
      expect(await biaya(PEMILIK, { tempat, kategori_biaya_id: KAT_T2 }, t(), TOKO2))
        .toMatchObject({ ok: false, kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
    }
  });

  it("more than kas holds: SALDO_KAS_KURANG {saldo, jumlah}; the bank account has no such check", async () => {
    const s = await saldoKas();
    const a = await jejak();
    expect(await biaya(PEMILIK, { jumlah: s + 1 })).toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: s, jumlah: s + 1 } });
    expect(await biaya(ADMIN, { jumlah: s + 1 })).toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: s, jumlah: s + 1 } });
    expect(await jejak()).toEqual(a);
    const r = await biayaOk(PEMILIK, { tempat: "rekening", jumlah: s + 1 });
    expect(r.data.mutasi_uang).toMatchObject({ tempat: "rekening", jumlah: -(s + 1) });
    expect(await saldoKas()).toBe(s);
  });
});

describe("catat_biaya by the owner", () => {
  it("writes the 'biaya' row (kas, no session, today, trimmed texts) and its category row in one action; kas falls by exactly the amount", async () => {
    await aturKas(3_000_000);
    const j = await biayaOk(PEMILIK, { jumlah: 2_000_000, penerima: "  Bengkel Uji  ", nomor_bukti: " KW-77 ", catatan: " Solar 200 liter " });
    const u = j.data.mutasi_uang;
    expect(u).toMatchObject({ toko_id: CV, tempat: "kas", sesi_kas_id: null, jenis: "biaya", jumlah: -2_000_000, tanggal: "2027-01-05",
      penerima: "Bengkel Uji", nomor_bukti: "KW-77", catatan: "Solar 200 liter", persetujuan_id: null, membalik_mutasi_id: null,
      dibuat_oleh: PEMILIK });
    expect(j.data.kategori_mutasi_uang).toMatchObject({ mutasi_uang_id: u.id, toko_id: CV, kategori_biaya_id: KAT, dibuat_oleh: PEMILIK });
    expect(await saldoKas()).toBe(1_000_000);
    const a = await k.query("SELECT sesudah FROM log_audit WHERE tabel = 'mutasi_uang' AND rekaman_id = $1", [u.id]);
    expect(a.rows).toEqual([{ sesudah: { jenis: "biaya", tempat: "kas", jumlah: -2_000_000, kategori_biaya_id: KAT, penerima: "Bengkel Uji",
      nomor_bukti: "KW-77", persetujuan_id: null } }]);
  });

  it("needs no approval at any amount; a persetujuan_id it sends is ignored (not used, not stored)", async () => {
    await aturKas(BATAS * 10);
    const id = kunciBaru();
    const j = await biayaOk(PEMILIK, { jumlah: BATAS * 10, persetujuan_id: id, penerima: null, nomor_bukti: null, catatan: null });
    expect(j.data.mutasi_uang).toMatchObject({ jumlah: -BATAS * 10, persetujuan_id: null, penerima: null, nomor_bukti: null, catatan: null });
    expect(await saldoKas()).toBe(0);
  });

  it("exactly the whole balance is allowed (0 left); 1 more is not", async () => {
    await aturKas(40_000);
    expect(await biaya(PEMILIK, { jumlah: 40_001 })).toMatchObject({ kode: "SALDO_KAS_KURANG", rincian: { saldo: 40_000, jumlah: 40_001 } });
    await biayaOk(PEMILIK, { jumlah: 40_000 });
    expect(await saldoKas()).toBe(0);
  });
});

describe("catat_biaya by the admin and the free limit (batas_kas_keluar_bebas)", () => {
  it("at the limit without an approval: written; 1 rupiah over: MUATAN_TIDAK_VALID {kolom: 'persetujuan_id', batas, jumlah}", async () => {
    await aturKas(BATAS * 4);
    const j = await biayaOk(ADMIN, { jumlah: BATAS });
    expect(j.data.mutasi_uang).toMatchObject({ jumlah: -BATAS, dibuat_oleh: ADMIN, persetujuan_id: null });
    const a = await jejak();
    expect(await biaya(ADMIN, { jumlah: BATAS + 1 }))
      .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: BATAS + 1 } });
    expect(await jejak()).toEqual(a);
    expect(await saldoKas()).toBe(BATAS * 3);
  });

  it("with the owner's approval of exactly this payload: written, the approval stored and used once; used again PERSETUJUAN_SUDAH_DIPAKAI", async () => {
    await aturKas(BATAS * 4);
    const m = muatan({ jumlah: BATAS + 1, catatan: "Servis genset" });
    const id = await setuju(k, ADMIN, CV, "biaya", rincianDari(m), null, t());
    const pp = await k.query("SELECT nilai_banding::int AS n, rincian FROM permintaan_persetujuan WHERE id = $1", [id]);
    expect(pp.rows[0]).toEqual({ n: BATAS + 1, rincian: rincianDari(m) });
    const j = await aksi(k, ADMIN, CV, "catat_biaya", { ...m, persetujuan_id: id }, t());
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang).toMatchObject({ jumlah: -(BATAS + 1), persetujuan_id: id });
    expect(await hitung(`permintaan_persetujuan WHERE kunci_pakai = '${id}'`)).toBe(1);
    expect(await aksi(k, ADMIN, CV, "catat_biaya", { ...m, persetujuan_id: id }, t()))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_SUDAH_DIPAKAI", rincian: { persetujuan_id: id } });
  });

  it("an approval of another payload is PERSETUJUAN_TIDAK_COCOK {kolom: 'muatan'} (a note, the place, the category); another kind's too", async () => {
    await aturKas(BATAS * 4);
    const m = muatan({ jumlah: BATAS + 10, catatan: "Pasang internet" });
    const id = await setuju(k, ADMIN, CV, "biaya", rincianDari(m), null, t());
    const a = await jejak();
    for (const ubah of [{ catatan: "Pasang internet kantor" }, { tempat: "rekening" }, { kategori_biaya_id: KAT2 }, { jumlah: BATAS + 9 }]) {
      expect(await aksi(k, ADMIN, CV, "catat_biaya", { ...m, ...ubah, persetujuan_id: id }, t()), JSON.stringify(ubah))
        .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { persetujuan_id: id, kolom: "muatan" } });
    }
    // more than approved is refused on the amount first
    expect(await aksi(k, ADMIN, CV, "catat_biaya", { ...m, jumlah: BATAS + 11, persetujuan_id: id }, t()))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { nilai_banding: BATAS + 11, disetujui: BATAS + 10 } });
    expect(await jejak()).toEqual(a);
    // the right payload still goes through: the refusals used nothing
    expect((await aksi(k, ADMIN, CV, "catat_biaya", { ...m, persetujuan_id: id }, t())).ok).toBe(true);
    // a kas_keluar approval is not an expense approval
    const kk = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "kas_keluar", alasan: "Uji", rincian: { jumlah: BATAS + 1 } }, t());
    const kid = kk.data.permintaan_persetujuan.id;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: kid, keputusan: "disetujui", cara: "ponsel" }, t());
    expect(await biaya(ADMIN, { jumlah: BATAS + 1, persetujuan_id: kid }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { jenis_aksi: "kas_keluar", diharapkan: "biaya" } });
  });

  it("not enough kas: SALDO_KAS_KURANG before the approval is used, so the approval is kept for the retry", async () => {
    await aturKas(BATAS);
    const m = muatan({ jumlah: BATAS + 2, catatan: "Ganti aki" });
    const id = await setuju(k, ADMIN, CV, "biaya", rincianDari(m), null, t());
    expect(await aksi(k, ADMIN, CV, "catat_biaya", { ...m, persetujuan_id: id }, t()))
      .toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: BATAS, jumlah: BATAS + 2 } });
    expect(await hitung(`permintaan_persetujuan WHERE kunci_pakai = '${id}'`)).toBe(0);
    await aturKas(BATAS + 2);
    expect((await aksi(k, ADMIN, CV, "catat_biaya", { ...m, persetujuan_id: id }, t())).ok).toBe(true);
    expect(await saldoKas()).toBe(0);
  });

  it("a refused request is PERSETUJUAN_DITOLAK; an undecided one PERSETUJUAN_BELUM_DIPUTUSKAN", async () => {
    await aturKas(BATAS * 2);
    const m = muatan({ jumlah: BATAS + 3, catatan: "Ditolak" });
    const tolak = await setuju(k, ADMIN, CV, "biaya", rincianDari(m), null, t(), "ditolak");
    expect(await aksi(k, ADMIN, CV, "catat_biaya", { ...m, persetujuan_id: tolak }, t())).toMatchObject({ kode: "PERSETUJUAN_DITOLAK" });
    const belum = (await minta(ADMIN, rincianDari(m))).data.permintaan_persetujuan.id;
    expect(await aksi(k, ADMIN, CV, "catat_biaya", { ...m, persetujuan_id: belum }, t())).toMatchObject({ kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
  });
});

describe("the approval kind 'biaya'", () => {
  it("asked by the owner or the admin; a kasir and a senior PERAN_TIDAK_BOLEH {jenis_aksi}; rincian.jumlah required; zod agrees", async () => {
    const r = rincianDari(muatan({ jumlah: 900_000 }));
    for (const uid of [PEMILIK, ADMIN]) {
      const j = await minta(uid, r);
      expect(j.ok, JSON.stringify(j)).toBe(true);
      expect(j.data.permintaan_persetujuan).toMatchObject({ jenis_aksi: "biaya", nilai_banding: 900_000, rujukan_id: null });
    }
    for (const uid of [KASIR, SENIOR]) {
      expect(await minta(uid, r), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { jenis_aksi: "biaya" } });
    }
    // the senior is refused even where pembelian_oleh_senior is on (the expense path is not the purchase path)
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: true }, t());
    try {
      expect(await minta(SENIOR, r)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { jenis_aksi: "biaya", peran: "kasir_senior" } });
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: false }, t());
    }
    const tanpa = { ...r };
    delete tanpa.jumlah;
    expect(await minta(ADMIN, tanpa)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.jumlah" } });
    expect(await minta(ADMIN, r, CV, t(), { rujukan_id: kunciBaru() })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rujukan_id" } });
    const z = MUATAN.minta_persetujuan!;
    expect(z.safeParse({ versi: 1, jenis_aksi: "biaya", alasan: "x", rincian: r }).success).toBe(true);
    expect(z.safeParse({ versi: 1, jenis_aksi: "biaya", alasan: "x", rincian: tanpa }).success).toBe(false);
    expect(z.safeParse({ versi: 1, jenis_aksi: "biaya", alasan: "x", rincian: r, rujukan_id: kunciBaru() }).success).toBe(false);
  });

  it("decided by the owner only: a senior PERAN_TIDAK_BOLEH {jenis_aksi: 'biaya'}, the admin too", async () => {
    const id = (await minta(ADMIN, rincianDari(muatan({ jumlah: 700_000 })))).data.permintaan_persetujuan.id;
    for (const uid of [SENIOR, ADMIN]) {
      expect(await aksi(k, uid, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, t()), uid)
        .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    }
    expect(await hitung(`permintaan_persetujuan WHERE kunci_putusan = '${id}'`)).toBe(0);
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "ponsel" }, t());
  });
});

describe("two users spend the same kas at once: exactly one succeeds", () => {
  it.each([0, 1, 2])("round %i: the owner's and the admin's expenses (60,000 each of 100,000)", async () => {
    await aturKas(100_000);
    const k2 = await db.bukaLagi();
    try {
      const [a, b]: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "catat_biaya", muatan({ jumlah: 60_000 }), t()),
        aksi(k2, ADMIN, CV, "catat_biaya", muatan({ jumlah: 60_000 }), t()),
      ]);
      expect([a.ok, b.ok].filter(Boolean), JSON.stringify([a, b])).toHaveLength(1);
      expect(a.ok ? b : a).toMatchObject({ kode: "SALDO_KAS_KURANG", rincian: { saldo: 40_000, jumlah: 60_000 } });
      expect(await saldoKas()).toBe(40_000);
    } finally {
      await k2.end();
    }
  });
});

describe("batalkan_biaya", () => {
  it("refusals: a blank reason ALASAN_WAJIB; not an office expense BIAYA_TIDAK_DITEMUKAN (unknown, drawer, other kind, other store, a cancellation)", async () => {
    await aturKas(100_000);
    const u = (await biayaOk(PEMILIK, { jumlah: 10_000 })).data.mutasi_uang.id;
    expect(await batal(u, "   ")).toMatchObject({ ok: false, kode: "ALASAN_WAJIB", rincian: { kolom: "alasan" } });
    const laci = (await aksiOk(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 1000, catatan: "Lampu laci" }, t()))
      .data.mutasi_uang.id;
    const lain = (await aksiOk(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", tempat: "rekening", jumlah: 1000,
      catatan: "Lain uji" }, t())).data.mutasi_uang.id;
    const t2Biaya = (await biayaOk(PEMILIK, { tempat: "rekening", kategori_biaya_id: KAT_T2, jumlah: 3000 }, t2(), TOKO2)).data.mutasi_uang.id;
    const b = await batal(u);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    const a = await jejak();
    for (const id of [kunciBaru(), laci, lain, t2Biaya, b.data.mutasi_uang.id]) {
      expect(await batal(id), id).toMatchObject({ ok: false, kode: "BIAYA_TIDAK_DITEMUKAN", rincian: { mutasi_uang_id: id } });
    }
    expect(await jejak()).toEqual(a);
  });

  it("writes the mirror (plus, same place, dated the day of the cancellation, catatan = alasan); the money is back on kas; a second cancel BIAYA_SUDAH_DIBATALKAN", async () => {
    await aturKas(500_000);
    const o = (await biayaOk(PEMILIK, { jumlah: 120_000, catatan: "Solar salah" })).data.mutasi_uang;
    expect(await saldoKas()).toBe(380_000);
    const b = await batal(o.id, "  Nota dobel  ", PEMILIK, t6());
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(b.data.mutasi_uang).toMatchObject({ toko_id: CV, tempat: "kas", sesi_kas_id: null, jenis: "biaya", jumlah: 120_000, tanggal: "2027-01-06",
      catatan: "Nota dobel", membalik_mutasi_id: o.id, penerima: null, nomor_bukti: null, persetujuan_id: null, dibuat_oleh: PEMILIK });
    expect(await saldoKas()).toBe(500_000);
    expect([Number((await baris(o.id)).jumlah), (await baris(o.id)).catatan]).toEqual([-120_000, "Solar salah"]);   // never changed
    expect(await hitung(`log_audit WHERE tabel = 'mutasi_uang' AND rekaman_id = '${b.data.mutasi_uang.id}'`)).toBe(1);
    expect(await batal(o.id, "Lagi", PEMILIK, t6()))
      .toMatchObject({ ok: false, kode: "BIAYA_SUDAH_DIBATALKAN", rincian: { mutasi_uang_id: o.id, pembatalan_id: b.data.mutasi_uang.id } });
    // a bank-account expense goes back to the bank account; kas does not move
    const r = (await biayaOk(PEMILIK, { tempat: "rekening", jumlah: 50_000 })).data.mutasi_uang;
    const rb = await batal(r.id);
    expect(rb.data.mutasi_uang).toMatchObject({ tempat: "rekening", jumlah: 50_000, membalik_mutasi_id: r.id });
    expect(await saldoKas()).toBe(500_000);
  });

  it("the reports: VLaporanPengeluaranNilai shows the expense on its day and the cancellation as minus on its own day, both under the expense's newest category", async () => {
    await aturKas(500_000);
    const o = (await biayaOk(PEMILIK, { jumlah: 75_000, catatan: "Internet bulan ini" })).data.mutasi_uang;
    const b = (await batal(o.id, "Dibayar dobel", PEMILIK, t6())).data.mutasi_uang;
    const tgl = async () => (await k.query("SELECT id, tanggal::text AS t FROM mutasi_uang WHERE id = ANY ($1::uuid[])", [[o.id, b.id]])).rows;
    expect(Object.fromEntries((await tgl()).map((x) => [x.id, x.t]))).toEqual({ [o.id]: "2027-01-05", [b.id]: "2027-01-06" });
    expect((await laporan([o.id, b.id])).map((r) => [r.mutasi_uang_id, r.jumlah, r.kategori_biaya_id, r.kategori_biaya])).toEqual([
      [o.id, 75_000, KAT, "Solar genset"], [b.id, -75_000, KAT, "Solar genset"]]);
    expect((await laporan([o.id, b.id])).map((r) => [r.tempat, r.jenis, r.jumlah])).toEqual([["kas", "biaya", 75_000], ["kas", "biaya", -75_000]]);
    // a new category on the expense moves both rows
    expect((await tandai(PEMILIK, o.id, KAT2, t6())).ok).toBe(true);
    expect((await laporan([o.id, b.id])).map((r) => [r.jumlah, r.kategori_biaya])).toEqual([[75_000, "Internet"], [-75_000, "Internet"]]);
    // the cashier's view and the session never see a kas row
    expect(await bacaView(k, "VLaporanPengeluaran", "v.mutasi_uang_id = ANY ($1::uuid[])", [[o.id, b.id]])).toEqual([]);
    // VBiaya: the expense marked cancelled with the reason and date; the cancellation marked as one
    const v = await vbiaya("v.mutasi_uang_id = ANY ($1::uuid[])", [[o.id, b.id]]);
    const vo = v.find((x) => x.mutasi_uang_id === o.id)!;
    const vb = v.find((x) => x.mutasi_uang_id === b.id)!;
    expect([vo.jumlah, vo.dibatalkan, vo.pembatalan_id, vo.alasan_batal, vo.pembatalan, vo.kategori_biaya]).toEqual([75_000, true, b.id, "Dibayar dobel", false, "Internet"]);
    const d = vo.tanggal_batal as Date;   // node-postgres reads a date as local midnight
    expect([d.getFullYear(), d.getMonth() + 1, d.getDate(), vb.tanggal_batal]).toEqual([2027, 1, 6, null]);
    expect([vb.jumlah, vb.dibatalkan, vb.pembatalan, vb.membalik_mutasi_id, vb.kategori_biaya]).toEqual([-75_000, false, true, o.id, "Internet"]);
  });
});

describe("expense categories", () => {
  it("simpan_kategori_biaya creates (urutan one more than the highest, aktif true) and edits (a key left out is kept); the audit row", async () => {
    const maks = Number((await k.query("SELECT max(urutan) AS m FROM kategori_biaya WHERE toko_id = $1", [CV])).rows[0].m);
    const j = await simpanKat(ADMIN, { id: null, nama: "  Listrik   kantor " });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const kb = j.data.kategori_biaya;
    expect(kb).toMatchObject({ toko_id: CV, nama: "Listrik   kantor", nama_kunci: "listrik kantor", urutan: maks + 1, aktif: true, diubah_oleh: ADMIN });
    const e = await simpanKat(PEMILIK, { id: kb.id, urutan: 0 });
    expect(e.data.kategori_biaya).toMatchObject({ id: kb.id, nama: "Listrik   kantor", urutan: 0, aktif: true, diubah_oleh: PEMILIK });
    expect(await hitung(`log_audit WHERE tabel = 'kategori_biaya' AND rekaman_id = '${kb.id}'`)).toBe(2);
    // its own name in another case is no clash; renaming to another's name is
    expect((await simpanKat(PEMILIK, { id: kb.id, nama: "LISTRIK KANTOR" })).data.kategori_biaya).toMatchObject({ nama: "LISTRIK KANTOR" });
    expect(await simpanKat(PEMILIK, { id: kb.id, nama: "internet" }))
      .toMatchObject({ ok: false, kode: "KATEGORI_SUDAH_ADA", rincian: { kategori_biaya_id: KAT2 } });
  });

  it("a name taken, whatever its case and spaces: KATEGORI_SUDAH_ADA; the same name in the other store is free", async () => {
    const a = await jejak();
    for (const nama of ["Solar genset", "SOLAR GENSET", "  solar   genset ", "lama"]) {
      expect(await simpanKat(PEMILIK, { nama }), nama).toMatchObject({ ok: false, kode: "KATEGORI_SUDAH_ADA" });
    }
    expect(await jejak()).toEqual(a);
    expect((await simpanKat(PEMILIK, { nama: "Solar genset" }, TOKO2)).ok).toBe(true);
  });

  it("refusals: unknown or another store's id KATEGORI_TIDAK_DITEMUKAN; payloads (zod agrees); a kasir and a senior PERAN_TIDAK_BOLEH", async () => {
    for (const id of [kunciBaru(), KAT_T2]) {
      expect(await simpanKat(PEMILIK, { id, nama: "Apa saja" }), id).toMatchObject({ ok: false, kode: "KATEGORI_TIDAK_DITEMUKAN", rincian: { kategori_biaya_id: id } });
    }
    const kasus: [J, string][] = [[{ nama: null }, "kategori.nama"], [{ nama: "   " }, "kategori.nama"], [{ nama: "x".repeat(61) }, "kategori.nama"],
      [{ nama: "Ok", urutan: -1 }, "kategori.urutan"], [{ nama: "Ok", urutan: 10_000 }, "kategori.urutan"], [{ nama: "Ok", aktif: "ya" }, "kategori.aktif"]];
    for (const [kategori, kolom] of kasus) {
      expect(await simpanKat(PEMILIK, kategori), JSON.stringify(kategori)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
      expect(MUATAN.simpan_kategori_biaya!.safeParse({ versi: 1, kategori }).success, JSON.stringify(kategori)).toBe(false);
    }
    expect(await aksi(k, PEMILIK, CV, "simpan_kategori_biaya", { versi: 1 }, t())).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "kategori" } });
    expect(MUATAN.simpan_kategori_biaya!.safeParse({ versi: 1, kategori: { nama: " Ok ", urutan: 9999, aktif: false } }).success).toBe(true);
    for (const uid of [KASIR, SENIOR]) expect((await simpanKat(uid, { nama: "Kasir" })).kode).toBe("PERAN_TIDAK_BOLEH");
  });

  it("switched off: refused by catat_biaya and tandai_kategori_biaya; its earlier tags stay in the reports; switched on again it works", async () => {
    await aturKas(100_000);
    const kb = (await simpanKat(PEMILIK, { nama: "Air galon" })).data.kategori_biaya.id;
    const u = (await biayaOk(ADMIN, { kategori_biaya_id: kb, jumlah: 20_000 })).data.mutasi_uang.id;
    expect((await simpanKat(ADMIN, { id: kb, aktif: false })).data.kategori_biaya).toMatchObject({ aktif: false });
    expect(await biaya(ADMIN, { kategori_biaya_id: kb })).toMatchObject({ kode: "KATEGORI_TIDAK_DITEMUKAN" });
    expect(await tandai(ADMIN, u, kb)).toMatchObject({ kode: "KATEGORI_TIDAK_DITEMUKAN" });
    expect((await laporan([u]))[0]).toMatchObject({ kategori_biaya_id: kb, kategori_biaya: "Air galon" });
    expect((await simpanKat(ADMIN, { id: kb, aktif: true })).ok).toBe(true);
    expect((await biaya(ADMIN, { kategori_biaya_id: kb, jumlah: 1000 })).ok).toBe(true);
  });

  it("tandai_kategori_biaya: the newest row is the category; null removes it (Tanpa kategori); the money row never changes", async () => {
    await aturKas(100_000);
    const u = (await biayaOk(ADMIN, { jumlah: 30_000 })).data.mutasi_uang;
    const j = await tandai(ADMIN, u.id, KAT2);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.kategori_mutasi_uang).toMatchObject({ mutasi_uang_id: u.id, kategori_biaya_id: KAT2, dibuat_oleh: ADMIN });
    expect((await vbiaya("v.mutasi_uang_id = $1", [u.id]))[0]).toMatchObject({ kategori_biaya_id: KAT2, kategori_biaya: "Internet" });
    expect((await tandai(PEMILIK, u.id, null)).data.kategori_mutasi_uang).toMatchObject({ kategori_biaya_id: null });
    expect((await laporan([u.id]))[0]).toMatchObject({ kategori_biaya_id: null, kategori_biaya: null });
    expect(await hitung(`kategori_mutasi_uang WHERE mutasi_uang_id = '${u.id}'`)).toBe(3);
    const r = await baris(u.id);
    expect([Number(r.jumlah), r.catatan, r.jenis]).toEqual([-30_000, u.catatan, "biaya"]);
  });

  it("tandai refusals: not an expense row, a cancellation, another store's row MUTASI_BUKAN_BIAYA; another store's category KATEGORI_TIDAK_DITEMUKAN", async () => {
    await aturKas(100_000);
    const modal = (await k.query("SELECT id FROM mutasi_uang WHERE toko_id = $1 AND jenis = 'setoran_modal' LIMIT 1", [CV])).rows[0].id;
    const o = (await biayaOk(PEMILIK, { jumlah: 5000 })).data.mutasi_uang.id;
    const b = (await batal(o)).data.mutasi_uang.id;
    const t2u = (await biayaOk(PEMILIK, { tempat: "rekening", kategori_biaya_id: KAT_T2, jumlah: 3000 }, t2(), TOKO2)).data.mutasi_uang.id;
    const a = await jejak();
    for (const id of [modal, b, t2u, kunciBaru()]) {
      expect(await tandai(PEMILIK, id, KAT), id).toMatchObject({ ok: false, kode: "MUTASI_BUKAN_BIAYA", rincian: { mutasi_uang_id: id } });
    }
    expect(await tandai(PEMILIK, o, KAT_T2)).toMatchObject({ ok: false, kode: "KATEGORI_TIDAK_DITEMUKAN", rincian: { kategori_biaya_id: KAT_T2 } });
    expect(await jejak()).toEqual(a);
  });

  it("the admin never tags a drawer row (PERAN_TIDAK_BOLEH {kolom: 'tempat'}); the owner does; the admin tags a rekening kas_keluar_lain", async () => {
    const laci = (await aksiOk(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 2000, catatan: "Sapu laci" }, t()))
      .data.mutasi_uang;
    expect(laci.sesi_kas_id).toBe(SESI);
    expect(await tandai(ADMIN, laci.id, KAT)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat", peran: "admin" } });
    expect((await tandai(PEMILIK, laci.id, KAT)).ok).toBe(true);
    // VBiaya (the admin's read) has no drawer row; VLaporanPengeluaran (the cashier's) has it, with its category
    expect(await vbiaya("v.mutasi_uang_id = $1", [laci.id])).toEqual([]);
    expect((await bacaView(k, "VLaporanPengeluaran", "v.mutasi_uang_id = $1", [laci.id]))[0]).toMatchObject({ kategori_biaya: "Solar genset" });
    const lain = (await aksiOk(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", tempat: "rekening", jumlah: 4000,
      catatan: "Biaya admin bank" }, t())).data.mutasi_uang;
    expect((await tandai(ADMIN, lain.id, KAT2)).ok).toBe(true);
    expect((await vbiaya("v.mutasi_uang_id = $1", [lain.id]))[0]).toMatchObject({ tempat: "rekening", jenis: "kas_keluar_lain", jumlah: 4000,
      kategori_biaya: "Internet", dibatalkan: false, pembatalan: false });
  });

  it("zod: tandai with null or a category id; refused without the money row id", () => {
    const z = MUATAN.tandai_kategori_biaya!;
    expect(z.safeParse({ versi: 1, mutasi_uang_id: kunciBaru(), kategori_biaya_id: null }).success).toBe(true);
    expect(z.safeParse({ versi: 1, mutasi_uang_id: kunciBaru(), kategori_biaya_id: kunciBaru() }).success).toBe(true);
    expect(z.safeParse({ versi: 1, kategori_biaya_id: kunciBaru() }).success).toBe(false);
    expect(MUATAN.batalkan_biaya!.safeParse({ versi: 1, mutasi_uang_id: kunciBaru(), alasan: "  " }).success).toBe(false);
    expect(MUATAN.batalkan_biaya!.safeParse({ versi: 1, mutasi_uang_id: kunciBaru(), alasan: "Salah" }).success).toBe(true);
  });
});

describe("VBiaya reads only office expenses", () => {
  it("only biaya and kas_keluar_lain on kas or rekening: no drawer row, no transfer, no owner money, no supplier payment", async () => {
    const r = await k.query(`SELECT DISTINCT tempat, jenis FROM mutasi_uang WHERE id IN (SELECT (v ->> 'mutasi_uang_id')::uuid FROM
      jsonb_array_elements($1::jsonb) v)`, [JSON.stringify(await vbiaya("true"))]);
    expect(r.rows.map((x) => `${x.tempat}:${x.jenis}`).sort()).toEqual(["kas:biaya", "rekening:biaya", "rekening:kas_keluar_lain"]);
    const semua = Number((await k.query(`SELECT count(*) FROM mutasi_uang WHERE tempat IN ('kas','rekening') AND jenis IN ('biaya','kas_keluar_lain')`)).rows[0].count);
    expect((await vbiaya("true")).length).toBe(semua);
  });
});

describe("replay (the envelope)", () => {
  it("catat_biaya and batalkan_biaya again under the same key answer the same, ulangan true, and write nothing", async () => {
    await aturKas(100_000);
    const kunci = kunciBaru();
    const o = { ...t(), kunci };
    const m = muatan({ jumlah: 12_345 });
    const a = await aksi(k, ADMIN, CV, "catat_biaya", m, o);
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const n = await jejak();
    expect(await aksi(k, ADMIN, CV, "catat_biaya", m, o)).toEqual({ ...a, ulangan: true });
    expect(await jejak()).toEqual(n);
    expect(await saldoKas()).toBe(100_000 - 12_345);
    expect((await aksi(k, ADMIN, CV, "catat_biaya", { ...m, jumlah: 1 }, o)).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    const kb = { ...t(), kunci: kunciBaru() };
    const b = await aksi(k, PEMILIK, CV, "batalkan_biaya", { versi: 1, mutasi_uang_id: a.data.mutasi_uang.id, alasan: "Ulang" }, kb);
    expect(b.ok).toBe(true);
    expect(await aksi(k, PEMILIK, CV, "batalkan_biaya", { versi: 1, mutasi_uang_id: a.data.mutasi_uang.id, alasan: "Ulang" }, kb))
      .toEqual({ ...b, ulangan: true });
    expect(await saldoKas()).toBe(100_000);
  });

  it("every ok request of the four actions parses with its zod schema", async () => {
    const r = await k.query(`SELECT aksi, muatan FROM permintaan_aksi WHERE hasil = 'ok' AND aksi = ANY ($1)`,
      [["catat_biaya", "batalkan_biaya", "simpan_kategori_biaya", "tandai_kategori_biaya"]]);
    expect(new Set(r.rows.map((x) => x.aksi)).size).toBe(4);
    const ditolak = r.rows.filter((x) => !MUATAN[x.aksi as keyof typeof MUATAN]!.safeParse(x.muatan).success);
    expect(ditolak).toEqual([]);
  });
});
