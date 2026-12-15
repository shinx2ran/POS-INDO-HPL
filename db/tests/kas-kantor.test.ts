// [rev 3.49] The office cash (kas) and the transfer (decisions 337-342; spec 2.3.22, 2.3.48, 4.5 pindah_uang, 4.8
// bayar_supplier, 8.6 (3) catat_uang_pemilik, 8.3 VSaldoKas): a store's office cash is a money place of its own (no
// session), starts at 0, only the owner moves money between it and laci or rekening (pindah_uang), the owner's money
// kinds and a supplier payment (owner, admin where admin_penuh) may use it, and it never goes below 0: every action
// checks _saldo_kas under the store lock (SALDO_KAS_KURANG {saldo, jumlah}) and the row rule repeats it. A laci
// transfer shows in the drawer session as its own column (VSesiKas.pindah), never as an expense. The two stores never
// mix. Every name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import { SUP, beli, muatanBeli, setuju, siapkanBeli } from "./beli-bantu.ts";
import { dalamCoba, galat } from "./dunia.ts";
import { LOGIN_FUNGSI_UJI } from "./siapkan-global.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { ADMIN, BRG, CV, type Jawaban, KASIR, KONSULTAN, LUAR, type OpsiAksi, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, aturAdminPenuh,
  isiUji, kunciBaru } from "./isi-uji.ts";
import { bacaView } from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

/** Increasing instants on 5 January 2027 from 11:00 WIB (the CV's selling period), one second apart. */
let detik = 0;
const t = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-05T04:00:00.000Z") + 1000 * detik++).toISOString() });
/** TOKO2 sells from 2027-02-01: instants on 3 February 2027. */
let detik2 = 0;
const t2 = (): OpsiAksi => ({ waktu: new Date(Date.parse("2027-02-03T04:00:00.000Z") + 1000 * detik2++).toISOString() });

const pindah = (dari: string, ke: string, jumlah: number, uid = PEMILIK, toko = CV, opsi: OpsiAksi = t(), lain: J = {}) =>
  aksi(k, uid, toko, "pindah_uang", { versi: 1, dari, ke, jumlah, catatan: "Uji pindah", ...lain }, opsi);
const pindahOk = async (dari: string, ke: string, jumlah: number, toko = CV, opsi: OpsiAksi = toko === CV ? t() : t2()) => {
  const j = await pindah(dari, ke, jumlah, PEMILIK, toko, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j;
};
const uangPemilik = (jenis: string, jumlah: number, lain: J = {}, toko = CV, opsi: OpsiAksi = toko === CV ? t() : t2()) =>
  aksi(k, PEMILIK, toko, "catat_uang_pemilik", { versi: 1, jenis, tempat: "kas", jumlah, catatan: "Uji kas kantor", ...lain }, opsi);
const pajak = { jenis_pajak: "pph21", masa: "2026-12" };
/** The office cash of a store, by the database's own helper. */
const saldoKas = async (toko = CV) => Number((await k.query("SELECT _saldo_kas($1::uuid) AS s", [toko])).rows[0].s);
/** Brings the CV's kas to exactly `jumlah` (through the owner's actions: setoran_modal in, pindah to rekening out). */
async function aturKas(jumlah: number): Promise<void> {
  const s = await saldoKas();
  if (s > jumlah) await pindahOk("kas", "rekening", s - jumlah);
  if (s < jumlah) expect((await uangPemilik("setoran_modal", jumlah - s)).ok).toBe(true);
  expect(await saldoKas()).toBe(jumlah);
}
const jumlah = async (tabel: string) => Number((await k.query(`SELECT count(*) FROM ${tabel}`)).rows[0].count);
const jejak = async () => ({ pindah: await jumlah("pindah_uang"), uang: await jumlah("mutasi_uang"), ps: await jumlah("pembayaran_supplier") });
/** The payload without versi and persetujuan_id: what the owner approves (rincian, key 'muatan'). */
const rincianDari = (m: J) => {
  const r = { ...m };
  delete r.versi;
  delete r.persetujuan_id;
  return r;
};
/** A tempo purchase of 10 m kabel at 7,000 from the non-PKP supplier (total 70,000), saved by the owner. */
async function tagihan(toko = CV): Promise<{ id: string; total: number }> {
  const [barang, sj] = toko === CV ? [BRG.kabel, SJ.kabel_meter] : [BRG.cat, SJ.cat_kaleng];
  const j = await beli(k, PEMILIK, toko, muatanBeli(SUP.non, barang, sj, toko === CV ? "10" : "1", toko === CV ? 7000 : 70_000),
    toko === CV ? t() : t2());
  expect(j.ok, JSON.stringify(j)).toBe(true);
  const r = await k.query("SELECT total::int AS total FROM pembelian WHERE id = $1", [j.data.pembelian.id]);
  return { id: j.data.pembelian.id, total: r.rows[0].total };
}
const bayarKas = (pembelian: string, total: number, lain: J = {}) => ({ versi: 1, supplier_id: SUP.non, tempat: "kas", jumlah: total,
  referensi: "KW-UJI", alokasi: [{ pembelian_id: pembelian, jumlah: total }], ...lain });
/** VSesiKas of a session (its SQL read from schema.gql), money as numbers. */
async function sesiView(sesi: string): Promise<J> {
  const r = await bacaView(k, "VSesiKas", "v.sesi_kas_id = $1", [sesi]);
  expect(r).toHaveLength(1);
  return Object.fromEntries(Object.entries(r[0]!).map(([a, b]) => [a, typeof b === "string" && /^-?\d+$/.test(b) ? Number(b) : b]));
}

let SESI = "";

beforeAll(async () => {
  db = await isiUji("kas_kantor");
  k = db.klien;
  await siapkanBeli(k, true);
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("pindah_uang: who and what is refused (nothing written)", () => {
  it("konsultan and the admin (admin_penuh on) PERAN_TIDAK_BOLEH; a stranger BUKAN_ANGGOTA", async () => {
    await aturAdminPenuh(k, CV, true, t());
    const a = await jejak();
    for (const uid of [KONSULTAN, ADMIN]) {
      expect(await pindah("rekening", "kas", 1000, uid), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH",
        rincian: { aksi: "pindah_uang" } });
      // [rev 3.49] (decision 348) the cashier's direction too: the admin never touches the drawer
      expect(await pindah("laci", "kas", 1000, uid), uid).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH",
        rincian: { aksi: "pindah_uang" } });
    }
    expect(await pindah("rekening", "kas", 1000, LUAR)).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    expect(await jejak()).toEqual(a);
    await aturAdminPenuh(k, CV, false, t());
  });

  it("[rev 3.49] (decision 348) a kasir or senior: laci -> kas only; every other direction PERAN_TIDAK_BOLEH {kolom, peran}", async () => {
    const a = await jejak();
    const kasus: [string, string, string][] = [
      ["rekening", "kas", "dari"], ["kas", "laci", "dari"], ["kas", "rekening", "dari"], ["rekening", "laci", "dari"],
      ["laci", "rekening", "ke"], ["laci", "laci", "ke"],
    ];
    for (const [uid, peran] of [[KASIR, "kasir"], [SENIOR, "kasir_senior"]] as const) {
      for (const [dari, ke, kolom] of kasus) {
        expect(await pindah(dari, ke, 1000, uid), `${uid} ${dari}->${ke}`)
          .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom, peran, toko_id: CV } });
      }
    }
    expect(await jejak()).toEqual(a);
  });

  it("payloads: the same place, laci to rekening (setor_bank's), an unknown place, 0, a long note; zod refuses the same", async () => {
    const a = await jejak();
    const kasus: [J, string][] = [
      [{ dari: "kas", ke: "kas" }, "ke"],
      [{ dari: "laci", ke: "rekening" }, "ke"],
      [{ dari: "rekening", ke: "laci" }, "ke"],
      [{ dari: "brankas", ke: "kas" }, "dari"],
      [{ dari: "rekening", ke: "kas", jumlah: 0 }, "jumlah"],
      [{ dari: "rekening", ke: "kas", catatan: "x".repeat(201) }, "catatan"],
    ];
    for (const [ubah, kolom] of kasus) {
      const m = { versi: 1, dari: "rekening", ke: "kas", jumlah: 1000, ...ubah };
      expect(await aksi(k, PEMILIK, CV, "pindah_uang", m, t()), JSON.stringify(ubah))
        .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
      expect(MUATAN.pindah_uang!.safeParse(m).success, JSON.stringify(ubah)).toBe(false);
    }
    expect(MUATAN.pindah_uang!.safeParse({ versi: 1, dari: "laci", ke: "kas", jumlah: 1 }).success).toBe(true);
    expect(await jejak()).toEqual(a);
  });

  it("a laci side with no open session: SESI_KAS_BELUM_DIBUKA; out of an empty kas: SALDO_KAS_KURANG {saldo: 0, jumlah}", async () => {
    const a = await jejak();
    expect(await pindah("laci", "kas", 1000)).toMatchObject({ ok: false, kode: "SESI_KAS_BELUM_DIBUKA" });
    // [rev 3.49] (decision 348) a cashier the same
    for (const uid of [KASIR, SENIOR]) expect(await pindah("laci", "kas", 1000, uid), uid).toMatchObject({ ok: false, kode: "SESI_KAS_BELUM_DIBUKA" });
    expect(await saldoKas()).toBe(0);
    expect(await pindah("kas", "rekening", 1)).toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: 0, jumlah: 1 } });
    expect(await jejak()).toEqual(a);
  });

  it("before the store's mulai_jual (TOKO2 sells from 1 Feb): BELUM_MULAI_JUAL, as rekening", async () => {
    expect(await pindah("rekening", "kas", 1000, PEMILIK, TOKO2, t()))
      .toMatchObject({ ok: false, kode: "BELUM_MULAI_JUAL", rincian: { mulai_jual: "2027-02-01" } });
    expect(await uangPemilik("setoran_modal", 1000, {}, TOKO2, t())).toMatchObject({ ok: false, kode: "BELUM_MULAI_JUAL" });
  });

  it("kas is not a place of the drawer's actions, and 'pindah' is no kind of theirs", async () => {
    const a = await jejak();
    expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", tempat: "kas", jumlah: 1000, catatan: "Lampu" }, t()))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tempat" } });
    expect(await aksi(k, PEMILIK, CV, "catat_kas_masuk", { versi: 1, tempat: "kas", jumlah: 1000, catatan: "Masuk" }, t()))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "tempat" } });
    expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "pindah", jumlah: 1000, catatan: "Pindah" }, t()))
      .toMatchObject({ kode: "JENIS_KAS_TIDAK_BOLEH", rincian: { jenis: "pindah" } });
    expect(await uangPemilik("pindah", 1000)).toMatchObject({ kode: "JENIS_KAS_TIDAK_BOLEH", rincian: { jenis: "pindah" } });
    expect(await jejak()).toEqual(a);
  });
});

describe("the drawer and the office cash (laci <-> kas)", () => {
  it("laci -> kas 200,000: the header, two rows (minus on laci in today's session, plus on kas), the audit row", async () => {
    SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 }, t())).data.sesi_kas.id;
    const j = await pindahOk("laci", "kas", 200_000);
    const h = j.data.pindah_uang;
    expect(h).toMatchObject({ toko_id: CV, dari: "laci", ke: "kas", jumlah: 200_000, catatan: "Uji pindah", tanggal: "2027-01-05",
      dibuat_oleh: PEMILIK });
    expect(j.data.mutasi_uang.map((u: J) => [u.tempat, u.sesi_kas_id, u.jenis, u.jumlah, u.pindah_uang_id, u.catatan])).toEqual([
      ["laci", SESI, "pindah", -200_000, h.id, "Uji pindah"], ["kas", null, "pindah", 200_000, h.id, "Uji pindah"]]);
    const a = await k.query("SELECT sesudah FROM log_audit WHERE tabel = 'pindah_uang' AND rekaman_id = $1", [h.id]);
    expect(a.rows).toEqual([{ sesudah: { dari: "laci", ke: "kas", jumlah: 200_000, catatan: "Uji pindah",
      mutasi_uang: j.data.mutasi_uang.map((u: J) => u.id) } }]);
    expect(await saldoKas()).toBe(200_000);
  });

  it("the session: uang_seharusnya 300,000; VSesiKas.pindah −200,000 and modal + every column = uang_seharusnya", async () => {
    const v = await sesiView(SESI);
    expect([v.modal_awal, v.pindah, v.kas_keluar, v.kas_masuk, v.uang_seharusnya]).toEqual([500_000, -200_000, 0, 0, 300_000]);
    expect(v.modal_awal + v.penjualan_tunai + v.pelunasan + v.kas_masuk + v.kas_keluar + v.setor_bank + v.pindah).toBe(v.uang_seharusnya);
    expect(Number((await k.query("SELECT _uang_seharusnya_sesi($1::uuid) AS u", [SESI])).rows[0].u)).toBe(300_000);
  });

  it("kas -> laci 50,000: the drawer gets it back; the closing summary names both transfers, never as kas_keluar", async () => {
    await pindahOk("kas", "laci", 50_000);
    expect(await saldoKas()).toBe(150_000);
    const v = await sesiView(SESI);
    expect([v.pindah, v.uang_seharusnya]).toEqual([-150_000, 350_000]);
    expect(v.modal_awal + v.penjualan_tunai + v.pelunasan + v.kas_masuk + v.kas_keluar + v.setor_bank + v.pindah).toBe(v.uang_seharusnya);
    const r = (await k.query("SELECT _ringkasan_sesi($1::uuid) AS r", [SESI])).rows[0].r;
    expect(r.per_jenis).toEqual({ pindah: -150_000 });
    expect(r.kas_keluar).toEqual([]);
    expect(r.pindah.map((x: J) => [x.jumlah, x.dari, x.ke, x.dibuat_oleh])).toEqual([[-200_000, "laci", "kas", PEMILIK], [50_000, "kas", "laci", PEMILIK]]);
  });

  it("a session left open from an earlier day: SESI_KAS_HARI_LALU, nothing written", async () => {
    const a = await jejak();
    expect(await pindah("kas", "laci", 1000, PEMILIK, CV, { waktu: "2027-01-06T04:00:00.000Z" }))
      .toMatchObject({ ok: false, kode: "SESI_KAS_HARI_LALU", rincian: { sesi_kas_id: SESI } });
    expect(await jejak()).toEqual(a);
  });

  it("VLaporanPengeluaranNilai lists no transfer (as setor_bank); VLaporanPengeluaran neither", async () => {
    expect(await bacaView(k, "VLaporanPengeluaranNilai", "v.jenis = 'pindah'")).toEqual([]);
    expect(await bacaView(k, "VLaporanPengeluaran", "v.jenis = 'pindah'")).toEqual([]);
    expect(Number((await k.query("SELECT count(*) FROM mutasi_uang WHERE jenis = 'pindah' AND jumlah < 0")).rows[0].count)).toBe(2);
  });
});

describe("the bank account and the office cash (rekening <-> kas)", () => {
  it("rekening -> kas 1,000,000 and kas -> rekening 400,000: rekening rows carry no session; kas 750,000", async () => {
    const a = await pindahOk("rekening", "kas", 1_000_000);
    const b = await pindahOk("kas", "rekening", 400_000);
    expect([...a.data.mutasi_uang, ...b.data.mutasi_uang].map((u: J) => [u.tempat, u.sesi_kas_id, u.jumlah])).toEqual([
      ["rekening", null, -1_000_000], ["kas", null, 1_000_000], ["kas", null, -400_000], ["rekening", null, 400_000]]);
    expect(await saldoKas()).toBe(750_000);
  });

  it("VSaldoKas: the helper's balance, the number of kas rows and the newest one's time, per store", async () => {
    const r = await k.query("SELECT count(*)::int AS n, max(waktu) AS w FROM mutasi_uang WHERE toko_id = $1 AND tempat = 'kas'", [CV]);
    const v = await bacaView(k, "VSaldoKas", "v.toko_id = $1", [CV]);
    expect(v.map((x) => [Number(x.saldo), x.jumlah_baris, (x.terakhir as Date).toISOString()]))
      .toEqual([[750_000, r.rows[0].n, (r.rows[0].w as Date).toISOString()]]);
    expect((await bacaView(k, "VSaldoKas", "v.toko_id = $1", [TOKO2])).map((x) => [Number(x.saldo), x.jumlah_baris, x.terakhir]))
      .toEqual([[0, 0, null]]);
  });
});

describe("the balance: exactly to 0 is allowed, 1 rupiah over is SALDO_KAS_KURANG {saldo, jumlah}", () => {
  it("pindah_uang out of kas", async () => {
    const s = await saldoKas();
    expect(await pindah("kas", "rekening", s + 1)).toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: s, jumlah: s + 1 } });
    await pindahOk("kas", "laci", s);
    expect(await saldoKas()).toBe(0);
  });

  it("catat_uang_pemilik on kas: setoran_modal in; setor_pajak out", async () => {
    const j = await uangPemilik("setoran_modal", 100_000);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang).toMatchObject({ tempat: "kas", sesi_kas_id: null, jenis: "setoran_modal", jumlah: 100_000 });
    expect(await uangPemilik("setor_pajak", 100_001, pajak)).toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG",
      rincian: { saldo: 100_000, jumlah: 100_001 } });
    const p = await uangPemilik("setor_pajak", 100_000, pajak);
    expect(p.ok, JSON.stringify(p)).toBe(true);
    expect(p.data.mutasi_uang).toMatchObject({ tempat: "kas", jumlah: -100_000 });
    expect(await saldoKas()).toBe(0);
  });

  it("catat_uang_pemilik on kas: terima_pinjaman in; bayar_pinjaman out (the loan's balance checked first)", async () => {
    const pj = (await aksiOk(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: null, pemberi: "Koperasi Uji Kas",
      tanggal: "2027-01-05", saldo_awal: 0 } }, t())).data.pinjaman.id;
    expect((await uangPemilik("terima_pinjaman", 80_000, { pinjaman_id: pj })).ok).toBe(true);
    await pindahOk("kas", "rekening", 30_000);
    expect(await uangPemilik("bayar_pinjaman", 50_001, { pinjaman_id: pj })).toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG",
      rincian: { saldo: 50_000, jumlah: 50_001 } });
    expect(await uangPemilik("bayar_pinjaman", 80_001, { pinjaman_id: pj })).toMatchObject({ ok: false, kode: "PINJAMAN_LEBIH_BAYAR" });
    const j = await uangPemilik("bayar_pinjaman", 50_000, { pinjaman_id: pj });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pinjaman).toEqual({ id: pj, sisa_sesudah: 30_000 });
    expect(await saldoKas()).toBe(0);
  });

  let BAYAR = "";
  it("bayar_supplier from kas by the owner: refused at 1 short, paid at exactly the balance (no session)", async () => {
    const p = await tagihan();
    expect(p.total).toBe(70_000);
    await aturKas(69_999);
    const a = await jejak();
    expect(await aksi(k, PEMILIK, CV, "bayar_supplier", bayarKas(p.id, 70_000), t()))
      .toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: 69_999, jumlah: 70_000 } });
    expect(await jejak()).toEqual(a);
    await aturKas(70_000);
    const j = await aksi(k, PEMILIK, CV, "bayar_supplier", bayarKas(p.id, 70_000), t());
    expect(j.ok, JSON.stringify(j)).toBe(true);
    BAYAR = j.data.pembayaran_supplier.id;
    expect(j.data.pembayaran_supplier).toMatchObject({ jumlah: 70_000, tempat: "kas" });
    expect((await k.query("SELECT tempat, sesi_kas_id FROM pembayaran_supplier WHERE id = $1", [BAYAR])).rows)
      .toEqual([{ tempat: "kas", sesi_kas_id: null }]);
    expect((await k.query("SELECT tempat, sesi_kas_id, jumlah::int AS jumlah FROM mutasi_uang WHERE id = $1", [j.data.mutasi_uang_id])).rows)
      .toEqual([{ tempat: "kas", sesi_kas_id: null, jumlah: -70_000 }]);
    expect(await saldoKas()).toBe(0);
  });

  it("its reversal (batalkan_pembayaran_supplier) puts the money back on kas", async () => {
    const id = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, BAYAR, t());
    const j = await aksi(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: BAYAR, alasan: "Salah catat",
      persetujuan_id: id }, t());
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pembayaran_supplier).toMatchObject({ jumlah: -70_000, tempat: "kas" });
    expect((await k.query("SELECT tempat, sesi_kas_id, jenis, jumlah::int AS jumlah FROM mutasi_uang WHERE id = $1", [j.data.mutasi_uang_id])).rows)
      .toEqual([{ tempat: "kas", sesi_kas_id: null, jenis: "bayar_supplier", jumlah: 70_000 }]);
    expect(await saldoKas()).toBe(70_000);
    // the owner's report shows the payment and its reversal on kas, as on the other places
    const v = await bacaView(k, "VLaporanPengeluaranNilai", "v.toko_id = $1 AND v.tempat = 'kas'", [CV]);
    expect(v.map((x) => [x.jenis, Number(x.jumlah), x.supplier_nama]).sort()).toEqual([
      ["bayar_pinjaman", 50_000, null], ["bayar_supplier", -70_000, "Toko Paku Uji"], ["bayar_supplier", 70_000, "Toko Paku Uji"],
      ["setor_pajak", 100_000, null]]);
  });
});

describe("who may pay a supplier from kas (bayar_supplier)", () => {
  it("the admin where admin_penuh: its approval binds tempat; short of kas SALDO_KAS_KURANG, the approval is kept and pays later", async () => {
    await aturAdminPenuh(k, CV, true, t());
    const p = await tagihan();
    const m = bayarKas(p.id, 70_000);
    // an approval of the same payment from rekening does not pay it from kas
    const rek = await setuju(k, ADMIN, CV, "bayar_supplier", rincianDari({ ...m, tempat: "rekening" }), null, t());
    const a = await jejak();
    expect(await aksi(k, ADMIN, CV, "bayar_supplier", { ...m, persetujuan_id: rek }, t()))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "muatan" } });
    expect(await jejak()).toEqual(a);
    const id = await setuju(k, ADMIN, CV, "bayar_supplier", rincianDari(m), null, t());
    await aturKas(69_999);
    const b = await jejak();
    expect(await aksi(k, ADMIN, CV, "bayar_supplier", { ...m, persetujuan_id: id }, t()))
      .toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: 69_999, jumlah: 70_000 } });
    expect(await jejak()).toEqual(b);
    await aturKas(70_000);
    const j = await aksi(k, ADMIN, CV, "bayar_supplier", { ...m, persetujuan_id: id }, t());
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await k.query("SELECT tempat, dibuat_oleh FROM pembayaran_supplier WHERE id = $1", [j.data.pembayaran_supplier.id])).rows)
      .toEqual([{ tempat: "kas", dibuat_oleh: ADMIN }]);
    expect(await saldoKas()).toBe(0);
  });

  it("the admin with admin_penuh off: PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'}", async () => {
    const p = await tagihan();
    const m = bayarKas(p.id, 70_000);
    const id = await setuju(k, ADMIN, CV, "bayar_supplier", rincianDari(m), null, t());
    await aturKas(70_000);
    await aturAdminPenuh(k, CV, false, t());
    expect(await aksi(k, ADMIN, CV, "bayar_supplier", { ...m, persetujuan_id: id }, t()))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
    expect(await saldoKas()).toBe(70_000);
  });

  it("a senior (pembelian_oleh_senior on) choosing kas: PERAN_TIDAK_BOLEH {kolom: 'tempat'}", async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: true }, t());
    try {
      const p = await tagihan();
      const m = bayarKas(p.id, 70_000);
      const id = await setuju(k, SENIOR, CV, "bayar_supplier", rincianDari(m), null, t());
      const a = await jejak();
      expect(await aksi(k, SENIOR, CV, "bayar_supplier", { ...m, persetujuan_id: id }, t()))
        .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat", peran: "kasir_senior" } });
      expect(await jejak()).toEqual(a);
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: false }, t());
    }
  });
});

describe("two users spend the same kas at once: exactly one succeeds", () => {
  it.each([0, 1, 2])("round %i: the owner's transfer out and the admin's supplier payment (60,000 each of 100,000)", async () => {
    await aturAdminPenuh(k, CV, true, t());
    const p = await tagihan();
    const m = bayarKas(p.id, 60_000);
    const id = await setuju(k, ADMIN, CV, "bayar_supplier", rincianDari(m), null, t());
    await aturKas(100_000);
    const k2 = await db.bukaLagi();
    try {
      const w1 = t(), w2 = t();
      const [a, b]: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: 60_000 }, w1),
        aksi(k2, ADMIN, CV, "bayar_supplier", { ...m, persetujuan_id: id }, w2),
      ]);
      expect([a.ok, b.ok].filter(Boolean), JSON.stringify([a, b])).toHaveLength(1);
      const kalah = a.ok ? b : a;
      expect(kalah).toMatchObject({ kode: "SALDO_KAS_KURANG", rincian: { saldo: 40_000, jumlah: 60_000 } });
      expect(await saldoKas()).toBe(40_000);
    } finally {
      await k2.end();
    }
  });

  it("two transfers out by two connections (60,000 each of 100,000): one, and the balance never below 0", async () => {
    await aturKas(100_000);
    const k2 = await db.bukaLagi();
    try {
      const [a, b]: Jawaban[] = await Promise.all([
        aksi(k, PEMILIK, CV, "pindah_uang", { versi: 1, dari: "kas", ke: "rekening", jumlah: 60_000 }, t()),
        aksi(k2, PEMILIK, CV, "pindah_uang", { versi: 1, dari: "kas", ke: "laci", jumlah: 60_000 }, t()),
      ]);
      expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
      expect((a.ok ? b : a).kode).toBe("SALDO_KAS_KURANG");
      expect(await saldoKas()).toBe(40_000);
    } finally {
      await k2.end();
    }
  });
});

describe("the two stores never mix", () => {
  it("the CV's kas is not TOKO2's: TOKO2 starts at 0 and spends only its own", async () => {
    const cv = await saldoKas(CV);
    expect(cv).toBeGreaterThan(0);
    expect(await saldoKas(TOKO2)).toBe(0);
    expect(await pindah("kas", "rekening", 1, PEMILIK, TOKO2, t2())).toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG",
      rincian: { saldo: 0, jumlah: 1 } });
    const p = await tagihan(TOKO2);
    expect(await aksi(k, PEMILIK, TOKO2, "bayar_supplier", { ...bayarKas(p.id, p.total) }, t2()))
      .toMatchObject({ ok: false, kode: "SALDO_KAS_KURANG", rincian: { saldo: 0, jumlah: p.total } });
    await pindahOk("rekening", "kas", 500, TOKO2);
    expect([await saldoKas(CV), await saldoKas(TOKO2)]).toEqual([cv, 500]);
    expect(Number((await k.query("SELECT count(*) FROM mutasi_uang WHERE toko_id = $1 AND tempat = 'kas'", [TOKO2])).rows[0].count)).toBe(1);
  });

  it("the admin (a CV member only) reaches no TOKO2 money: BUKAN_ANGGOTA", async () => {
    const p = await tagihan(TOKO2);
    expect(await aksi(k, ADMIN, TOKO2, "bayar_supplier", { ...bayarKas(p.id, p.total), persetujuan_id: kunciBaru() }, t2()))
      .toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
  });
});

describe("the row rule repeats the balance (a direct write inside a routine)", () => {
  /** A direct minus kas row of the CV: an owner kind with no action around it. */
  const tulis = (jumlahKeluar: number) => dalamCoba(k, () => galat(() => k.query(`INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id,
      jenis, jumlah, tanggal, waktu, catatan, utang_supplier_lama, retur_toqoo, dibuat_oleh, dibuat_pada, jenis_pajak, masa, utang_lama)
    VALUES (gen_random_uuid(), $1, 'kas', NULL, 'setor_pajak', $2, '2027-01-05', '2027-01-05T05:00:00Z', 'Langsung', false, false, $3,
      '2027-01-05T05:00:00Z', 'ppn', '2026-12', false)`, [CV, -jumlahKeluar, PEMILIK])));
  it("1 rupiah below 0 is ATURAN:mutasi_uang:saldo_kas; exactly to 0 passes", async () => {
    const s = await saldoKas();
    expect(s).toBeGreaterThan(0);
    expect(await tulis(s + 1)).toBe("PT422:ATURAN:mutasi_uang:saldo_kas");
    expect(await tulis(s)).toBe("OK");
    expect(await saldoKas()).toBe(s);
  });
  it("a kind that never sits on kas, and setor_bank on kas, are refused (kas_jenis)", async () => {
    const r = (jenis: string, j: number) => dalamCoba(k, () => galat(() => k.query(`INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id,
        jenis, jumlah, tanggal, waktu, utang_supplier_lama, retur_toqoo, dibuat_oleh, dibuat_pada, utang_lama)
      VALUES (gen_random_uuid(), $1, 'kas', NULL, $2, $3, '2027-01-05', '2027-01-05T05:00:00Z', false, false, $4, '2027-01-05T05:00:00Z',
        false)`, [CV, jenis, j, PEMILIK])));
    expect(await r("setor_bank", 1000)).toBe("PT422:ATURAN:mutasi_uang:kas_jenis");
    expect(await r("kas_masuk_lain", 1000)).toBe("PT422:ATURAN:mutasi_uang:kas_jenis");
    expect(await r("prive", -1)).toBe("PT422:ATURAN:mutasi_uang:kas_jenis");
  });
});

describe("replay (the envelope)", () => {
  it("the same request again answers the same, ulangan true, and writes nothing; another payload on the key is refused", async () => {
    const kunci = kunciBaru();
    const o = { ...t(), kunci };
    const m = { versi: 1, dari: "rekening", ke: "kas", jumlah: 12_345, catatan: "Sekali saja" };
    const a = await aksi(k, PEMILIK, CV, "pindah_uang", m, o);
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const s = await saldoKas();
    const n = await jejak();
    const b = await aksi(k, PEMILIK, CV, "pindah_uang", m, o);
    expect(b).toEqual({ ...a, ulangan: true });
    expect(await jejak()).toEqual(n);
    expect(await saldoKas()).toBe(s);
    expect((await aksi(k, PEMILIK, CV, "pindah_uang", { ...m, jumlah: 1 }, o)).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await jejak()).toEqual(n);
  });
});

// [rev 3.49] (decision 348; owner, 15 Dec 2026: "biasa kas harian 300rb, disiapkan cash oleh kasir") a kasir or kasir_senior
// moves the day's office cash from the open drawer of their store to kas. Up to toko.batas_kas_keluar_bebas no approval; above it the owner's approval of kind 'pindah_uang', bound to the exact payload, decided by the owner only.
describe("a cashier moves drawer money to the office cash (laci -> kas)", () => {
  let BATAS = 0;
  const muatanP = (jumlah: number, catatan = "Kas harian", lain: J = {}): J => ({ versi: 1, dari: "laci", ke: "kas", jumlah, catatan, ...lain });
  const kirim = (uid: string, m: J, opsi: OpsiAksi = t()) => aksi(k, uid, CV, "pindah_uang", m, opsi);
  const dipakai = async (id: string) =>
    Number((await k.query("SELECT count(*) FROM permintaan_persetujuan WHERE kunci_pakai = $1", [id])).rows[0].count);
  const minta = (uid: string, rincian: J, lain: J = {}) =>
    aksi(k, uid, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "pindah_uang", alasan: "Kas harian", rincian, ...lain }, t());

  it("setup: the CV's free limit; the drawer gets 10,000,000 more (catat_kas_masuk), so the transfers below never take it below 0", async () => {
    BATAS = Number((await k.query("SELECT batas_kas_keluar_bebas::int AS b FROM toko WHERE id = $1", [CV])).rows[0].b);
    expect(BATAS).toBeGreaterThan(50_000);
    expect((await aksi(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jumlah: 10_000_000, catatan: "Tambahan laci uji" }, t())).ok).toBe(true);
  });

  // [rev 3.49] (decision 351) the free limit is the store's for the whole day: the two transfers together reach it exactly
  it("kasir and senior together at the day's limit without an approval: written in today's session; the drawer falls and kas rises by exactly the amount", async () => {
    for (const [uid, n] of [[KASIR, 40_000], [SENIOR, BATAS - 40_000]] as const) {
      const v0 = await sesiView(SESI);
      const kas0 = await saldoKas();
      const j = await kirim(uid, muatanP(n));
      expect(j.ok, JSON.stringify(j)).toBe(true);
      const h = j.data.pindah_uang;
      expect(h).toMatchObject({ toko_id: CV, dari: "laci", ke: "kas", jumlah: n, dibuat_oleh: uid, tanggal: "2027-01-05" });
      expect(j.data.mutasi_uang.map((u: J) => [u.toko_id, u.tempat, u.sesi_kas_id, u.jenis, u.jumlah, u.persetujuan_id, u.dibuat_oleh])).toEqual([
        [CV, "laci", SESI, "pindah", -n, null, uid], [CV, "kas", null, "pindah", n, null, uid]]);
      const v = await sesiView(SESI);
      expect([v.pindah - v0.pindah, v.uang_seharusnya - v0.uang_seharusnya, v.kas_keluar - v0.kas_keluar]).toEqual([-n, -n, 0]);
      expect(v.modal_awal + v.penjualan_tunai + v.pelunasan + v.kas_masuk + v.kas_keluar + v.setor_bank + v.pindah).toBe(v.uang_seharusnya);
      expect(Number((await k.query("SELECT _uang_seharusnya_sesi($1::uuid) AS u", [SESI])).rows[0].u)).toBe(v.uang_seharusnya);
      expect(await saldoKas()).toBe(kas0 + n);
      const a = await k.query("SELECT sesudah FROM log_audit WHERE tabel = 'pindah_uang' AND rekaman_id = $1", [h.id]);
      expect(a.rows[0].sesudah).not.toHaveProperty("persetujuan_id");
    }
  });

  it("1 rupiah over the limit: MUATAN_TIDAK_VALID {kolom: 'persetujuan_id', batas, jumlah}; nothing written", async () => {
    const a = await jejak();
    for (const uid of [KASIR, SENIOR]) {
      expect(await kirim(uid, muatanP(BATAS + 1)), uid)
        .toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: BATAS + 1 } });
    }
    expect(await jejak()).toEqual(a);
  });

  it("with the owner's approval of exactly this payload: written, the approval on the laci row and used once; again PERSETUJUAN_SUDAH_DIPAKAI", async () => {
    const m = muatanP(BATAS + 200_000, "Kas harian 5 Jan");
    const id = await setuju(k, KASIR, CV, "pindah_uang", rincianDari(m), null, t());
    const pp = await k.query("SELECT nilai_banding::int AS n, rincian, rujukan_id, nota_id FROM permintaan_persetujuan WHERE id = $1", [id]);
    expect(pp.rows[0]).toEqual({ n: BATAS + 200_000, rincian: rincianDari(m), rujukan_id: null, nota_id: null });
    const kas0 = await saldoKas();
    const j = await kirim(KASIR, { ...m, persetujuan_id: id });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang.map((u: J) => [u.tempat, u.jumlah, u.persetujuan_id])).toEqual([["laci", -(BATAS + 200_000), id], ["kas", BATAS + 200_000, null]]);
    expect(await saldoKas()).toBe(kas0 + BATAS + 200_000);
    expect(await dipakai(id)).toBe(1);
    const a = await k.query("SELECT sesudah FROM log_audit WHERE tabel = 'pindah_uang' AND rekaman_id = $1", [j.data.pindah_uang.id]);
    expect(a.rows[0].sesudah).toMatchObject({ persetujuan_id: id, jumlah: BATAS + 200_000 });
    const n = await jejak();
    expect(await kirim(KASIR, { ...m, persetujuan_id: id })).toMatchObject({ ok: false, kode: "PERSETUJUAN_SUDAH_DIPAKAI", rincian: { persetujuan_id: id } });
    expect(await kirim(SENIOR, { ...m, persetujuan_id: id })).toMatchObject({ ok: false, kode: "PERSETUJUAN_SUDAH_DIPAKAI" });
    expect(await jejak()).toEqual(n);
  });

  it("a senior's own request, decided by the owner, works the same; at or below the limit an approval sent is used too", async () => {
    const m = muatanP(BATAS + 50_000, "Kas harian senior");
    const id = await setuju(k, SENIOR, CV, "pindah_uang", rincianDari(m), null, t());
    expect((await kirim(SENIOR, { ...m, persetujuan_id: id })).ok).toBe(true);
    expect(await dipakai(id)).toBe(1);
    const kecil = muatanP(50_000, "Kas harian kecil");
    const id2 = await setuju(k, KASIR, CV, "pindah_uang", rincianDari(kecil), null, t());
    const j = await kirim(KASIR, { ...kecil, persetujuan_id: id2 });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang[0].persetujuan_id).toBe(id2);
    expect(await dipakai(id2)).toBe(1);
  });

  it("an approval of another payload is PERSETUJUAN_TIDAK_COCOK {kolom: 'muatan'}; more than approved {nilai_banding, disetujui}; another kind's {jenis_aksi}", async () => {
    const m = muatanP(BATAS + 10, "Kas harian cocok");
    const id = await setuju(k, KASIR, CV, "pindah_uang", rincianDari(m), null, t());
    const a = await jejak();
    for (const ubah of [{ catatan: "Kas harian lain" }, { catatan: null }, { jumlah: BATAS + 9 }]) {
      expect(await kirim(KASIR, { ...m, ...ubah, persetujuan_id: id }), JSON.stringify(ubah))
        .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { persetujuan_id: id, kolom: "muatan" } });
    }
    expect(await kirim(KASIR, { ...m, jumlah: BATAS + 11, persetujuan_id: id }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { nilai_banding: BATAS + 11, disetujui: BATAS + 10 } });
    // a direction the cashier may not take is refused on the role first, whatever the approval says
    expect(await kirim(KASIR, { ...m, dari: "rekening", persetujuan_id: id }))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "dari" } });
    // a kas_keluar approval (a senior may decide that one) is not a transfer approval
    const kk = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "kas_keluar", alasan: "Uji", rincian: { jumlah: BATAS + 10 } }, t());
    const kid = kk.data.permintaan_persetujuan.id;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: kid, keputusan: "disetujui", cara: "ponsel" }, t());
    expect(await kirim(KASIR, { ...m, persetujuan_id: kid }))
      .toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { jenis_aksi: "kas_keluar", diharapkan: "pindah_uang" } });
    expect(await jejak()).toEqual(a);
    expect(await dipakai(id)).toBe(0);
    expect((await kirim(KASIR, { ...m, persetujuan_id: id })).ok).toBe(true);
  });

  it("a refused request is PERSETUJUAN_DITOLAK; an undecided one PERSETUJUAN_BELUM_DIPUTUSKAN; nothing written", async () => {
    const m = muatanP(BATAS + 3, "Ditolak");
    const tolak = await setuju(k, KASIR, CV, "pindah_uang", rincianDari(m), null, t(), "ditolak");
    const a = await jejak();
    expect(await kirim(KASIR, { ...m, persetujuan_id: tolak })).toMatchObject({ ok: false, kode: "PERSETUJUAN_DITOLAK" });
    const belum = (await minta(KASIR, rincianDari(m))).data.permintaan_persetujuan.id;
    expect(await kirim(KASIR, { ...m, persetujuan_id: belum })).toMatchObject({ ok: false, kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
    expect(await jejak()).toEqual(a);
  });

  it("the owner needs no approval at any amount; a persetujuan_id it sends is ignored (not used, not stored)", async () => {
    const lain = (await minta(PEMILIK, rincianDari(muatanP(BATAS * 2)))).data.permintaan_persetujuan.id;
    const j = await kirim(PEMILIK, muatanP(BATAS * 2, "Pemilik", { persetujuan_id: lain }));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang.map((u: J) => u.persetujuan_id)).toEqual([null, null]);
    expect(await dipakai(lain)).toBe(0);
  });

  it("the approval kind: asked by kasir, senior and owner; the admin and the konsultan PERAN_TIDAK_BOLEH; rincian.jumlah required; zod agrees", async () => {
    const r = rincianDari(muatanP(BATAS + 300_000));
    for (const uid of [KASIR, SENIOR, PEMILIK]) {
      const j = await minta(uid, r);
      expect(j.ok, JSON.stringify(j)).toBe(true);
      expect(j.data.permintaan_persetujuan).toMatchObject({ jenis_aksi: "pindah_uang", nilai_banding: BATAS + 300_000, rujukan_id: null });
    }
    await aturAdminPenuh(k, CV, true, t());
    try {
      expect(await minta(ADMIN, r)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { jenis_aksi: "pindah_uang", peran: "admin" } });
    } finally {
      await aturAdminPenuh(k, CV, false, t());
    }
    expect(await minta(KONSULTAN, r)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    const tanpa = { ...r };
    delete tanpa.jumlah;
    expect(await minta(KASIR, tanpa)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.jumlah" } });
    expect(await minta(KASIR, r, { rujukan_id: kunciBaru() })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rujukan_id" } });
    expect(await minta(KASIR, r, { nota_id: kunciBaru() })).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nota_id" } });
    const z = MUATAN.minta_persetujuan!;
    expect(z.safeParse({ versi: 1, jenis_aksi: "pindah_uang", alasan: "x", rincian: r }).success).toBe(true);
    expect(z.safeParse({ versi: 1, jenis_aksi: "pindah_uang", alasan: "x", rincian: tanpa }).success).toBe(false);
    expect(z.safeParse({ versi: 1, jenis_aksi: "pindah_uang", alasan: "x", rincian: r, rujukan_id: kunciBaru() }).success).toBe(false);
    expect(MUATAN.pindah_uang!.safeParse({ ...muatanP(1), persetujuan_id: kunciBaru() }).success).toBe(true);
    expect(MUATAN.pindah_uang!.safeParse({ ...muatanP(1), persetujuan_id: "bukan" }).success).toBe(false);
  });

  it("decided by the owner only: a senior PERAN_TIDAK_BOLEH {jenis_aksi: 'pindah_uang'} below the senior limit, also on their own request", async () => {
    const batasSenior = Number((await k.query("SELECT batas_persetujuan_senior::int AS b FROM toko WHERE id = $1", [CV])).rows[0].b);
    const kecil = muatanP(BATAS + 5, "Di bawah batas senior");
    expect(BATAS + 5).toBeLessThan(batasSenior);
    const dariKasir = (await minta(KASIR, rincianDari(kecil))).data.permintaan_persetujuan.id;
    const dariSenior = (await minta(SENIOR, rincianDari(kecil))).data.permintaan_persetujuan.id;
    for (const id of [dariKasir, dariSenior]) {
      for (const [keputusan, cara] of [["disetujui", "pin_di_kasir"], ["disetujui", "ponsel"], ["ditolak", "pin_di_kasir"]]) {
        expect(await aksi(k, SENIOR, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan, cara }, t()), `${id} ${keputusan} ${cara}`)
          .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { jenis_aksi: "pindah_uang", peran: "kasir_senior" } });
      }
      expect(Number((await k.query("SELECT count(*) FROM permintaan_persetujuan WHERE kunci_putusan = $1", [id])).rows[0].count)).toBe(0);
    }
    // the senior cannot use an undecided request either; the owner decides it and it is used
    expect(await kirim(SENIOR, { ...kecil, persetujuan_id: dariSenior })).toMatchObject({ ok: false, kode: "PERSETUJUAN_BELUM_DIPUTUSKAN" });
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: dariSenior, keputusan: "disetujui", cara: "pin_di_kasir" }, t());
    expect((await kirim(SENIOR, { ...kecil, persetujuan_id: dariSenior })).ok).toBe(true);
  });

  it("the two stores never mix: a CV cashier on TOKO2's drawer is BUKAN_ANGGOTA, even with TOKO2's session open", async () => {
    const s2 = await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 200_000 }, t2());
    const a = await jejak();
    const kas2 = await saldoKas(TOKO2);
    for (const uid of [KASIR, SENIOR]) {
      expect(await aksi(k, uid, TOKO2, "pindah_uang", muatanP(1000), t2()), uid).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
      expect(await aksi(k, uid, TOKO2, "minta_persetujuan", { versi: 1, jenis_aksi: "pindah_uang", alasan: "x", rincian: rincianDari(muatanP(BATAS + 1)) }, t2()))
        .toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA" });
    }
    expect(await jejak()).toEqual(a);
    expect(await saldoKas(TOKO2)).toBe(kas2);
    expect(Number((await k.query("SELECT count(*) FROM mutasi_uang WHERE sesi_kas_id = $1", [s2.data.sesi_kas.id])).rows[0].count)).toBe(0);
    // every transfer row so far sits in its header's store
    expect(Number((await k.query("SELECT count(*) FROM mutasi_uang u JOIN pindah_uang h ON h.id = u.pindah_uang_id WHERE u.toko_id <> h.toko_id")).rows[0].count)).toBe(0);
  });

  it("replay: a cashier's transfer with its approval again under the same key answers the same, ulangan true, writes nothing", async () => {
    const m = muatanP(BATAS + 20, "Sekali saja kasir");
    const id = await setuju(k, KASIR, CV, "pindah_uang", rincianDari(m), null, t());
    const o = { ...t(), kunci: kunciBaru() };
    const a = await aksi(k, KASIR, CV, "pindah_uang", { ...m, persetujuan_id: id }, o);
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const n = await jejak();
    const kas = await saldoKas();
    expect(await aksi(k, KASIR, CV, "pindah_uang", { ...m, persetujuan_id: id }, o)).toEqual({ ...a, ulangan: true });
    expect(await jejak()).toEqual(n);
    expect(await saldoKas()).toBe(kas);
    expect(await dipakai(id)).toBe(1);
  });

  it("every ok pindah_uang and minta_persetujuan 'pindah_uang' request parses with its zod schema", async () => {
    const r = await k.query(`SELECT aksi, muatan FROM permintaan_aksi WHERE hasil = 'ok' AND (aksi = 'pindah_uang'
      OR (aksi = 'minta_persetujuan' AND muatan ->> 'jenis_aksi' = 'pindah_uang'))`);
    expect(r.rows.length).toBeGreaterThan(10);
    expect(r.rows.filter((x) => !MUATAN[x.aksi as keyof typeof MUATAN]!.safeParse(x.muatan).success)).toEqual([]);
  });
});

// [rev 3.49] Review fixes (decisions 349-351). Each describe below runs on its own later day, so the 5 January session
// above is closed (automatically, by the next buka_sesi_kas) before any of them starts.
let detikH = 0;
/** Increasing instants on a given WIB day, from 11:00 WIB, one second apart. */
const pada = (hari: string): OpsiAksi => ({ waktu: new Date(Date.parse(`${hari}T04:00:00.000Z`) + 1000 * detikH++).toISOString() });
const laciSesi = async (sesi: string) => Number((await k.query("SELECT _uang_seharusnya_sesi($1::uuid) AS u", [sesi])).rows[0].u);
const dipakaiP = async (id: string) =>
  Number((await k.query("SELECT count(*) FROM permintaan_persetujuan WHERE kunci_pakai = $1", [id])).rows[0].count);
const muatanLaci = (jumlah: number, catatan = "Kas harian"): J => ({ versi: 1, dari: "laci", ke: "kas", jumlah, catatan });

describe("[rev 3.49] (decision 350) a transfer out of the drawer never takes the session below 0: SALDO_LACI_KURANG {saldo, jumlah}", () => {
  const H = "2027-01-08";
  let S = "";
  let ID = "";
  it("the review's case: modal 100,000 and no other row; a kasir's approved laci -> kas 300,000 is refused before the approval is used", async () => {
    S = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 100_000 }, pada(H))).data.sesi_kas.id;
    expect(await laciSesi(S)).toBe(100_000);
    const m = muatanLaci(300_000, "Kas harian 8 Jan");
    const id = await setuju(k, KASIR, CV, "pindah_uang", rincianDari(m), null, pada(H));
    ID = id;
    const [a, kas0] = [await jejak(), await saldoKas()];
    expect(await aksi(k, KASIR, CV, "pindah_uang", { ...m, persetujuan_id: id }, pada(H)))
      .toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: 100_000, jumlah: 300_000 } });
    expect(await jejak()).toEqual(a);
    expect([await laciSesi(S), await saldoKas(), await dipakaiP(id)]).toEqual([100_000, kas0, 0]);
    // the owner too: one rupiah more than the drawer holds
    expect(await pindah("laci", "kas", 100_001, PEMILIK, CV, pada(H)))
      .toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: 100_000, jumlah: 100_001 } });
    expect(await jejak()).toEqual(a);
  });

  it("a free kasir transfer, then the owner's exactly to 0 is allowed; 1 rupiah more is refused; the kept approval is used once the drawer holds it", async () => {
    expect((await aksi(k, KASIR, CV, "pindah_uang", muatanLaci(60_000), pada(H))).ok).toBe(true);
    expect(await laciSesi(S)).toBe(40_000);
    expect(await pindah("laci", "kas", 40_001, PEMILIK, CV, pada(H)))
      .toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: 40_000, jumlah: 40_001 } });
    expect((await pindah("laci", "kas", 40_000, PEMILIK, CV, pada(H))).ok).toBe(true);
    expect(await laciSesi(S)).toBe(0);
    expect(await pindah("laci", "kas", 1, SENIOR, CV, pada(H)))
      .toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: 0, jumlah: 1 } });
    // the owner puts 300,000 into the drawer from kas; the kasir's kept approval now goes through and empties it again
    expect((await pindah("kas", "laci", 300_000, PEMILIK, CV, pada(H))).ok).toBe(true);
    const j = await aksi(k, KASIR, CV, "pindah_uang", { ...muatanLaci(300_000, "Kas harian 8 Jan"), persetujuan_id: ID }, pada(H));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect([await laciSesi(S), await dipakaiP(ID)]).toEqual([0, 1]);
    const v = await sesiView(S);
    expect([v.modal_awal, v.pindah, v.uang_seharusnya]).toEqual([100_000, -100_000, 0]);
  });
});

describe("[rev 3.49] (decision 351) a cashier's free limit is the store's per day: approval-free laci -> kas transfers of kasir and senior add up", () => {
  const H = "2027-01-09";
  let BATAS = 0;
  const kirimH = (uid: string, m: J) => aksi(k, uid, CV, "pindah_uang", m, pada(H));
  it("setup: today's session with room in the drawer", async () => {
    BATAS = Number((await k.query("SELECT batas_kas_keluar_bebas::int AS b FROM toko WHERE id = $1", [CV])).rows[0].b);
    expect(BATAS).toBeGreaterThan(100_000);
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 4 * BATAS }, pada(H));
  });

  it("the review's case: kasir, kasir again and senior each at the limit; only the first is free, the others need the owner's approval", async () => {
    expect((await kirimH(KASIR, muatanLaci(BATAS))).ok).toBe(true);
    const a = await jejak();
    for (const uid of [KASIR, SENIOR]) {
      expect(await kirimH(uid, muatanLaci(BATAS)), uid).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
        rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: BATAS, sudah: BATAS } });
      expect(await kirimH(uid, muatanLaci(1)), uid).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
        rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: 1, sudah: BATAS } });
    }
    expect(await jejak()).toEqual(a);
  });

  it("the owner's transfers never count and never need an approval; a transfer made with an approval does not count either", async () => {
    expect((await pindah("laci", "kas", 250_000, PEMILIK, CV, pada(H))).ok).toBe(true);
    const besar = muatanLaci(BATAS + 5, "Kas harian disetujui");
    const id = await setuju(k, SENIOR, CV, "pindah_uang", rincianDari(besar), null, pada(H));
    expect((await kirimH(SENIOR, { ...besar, persetujuan_id: id })).ok).toBe(true);
    // at or below the limit an approval sent is used too, and that transfer is not free either
    const kecil = muatanLaci(30_000, "Kas harian kecil disetujui");
    const id2 = await setuju(k, KASIR, CV, "pindah_uang", rincianDari(kecil), null, pada(H));
    expect((await kirimH(KASIR, { ...kecil, persetujuan_id: id2 })).ok).toBe(true);
    expect(await kirimH(KASIR, muatanLaci(1))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: 1, sudah: BATAS } });
  });

  it("split: on the next day 60,000 + the rest reach the limit exactly (both free); one rupiah more is refused with sudah", async () => {
    const H2 = "2027-01-10";
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 2 * BATAS }, pada(H2));
    expect((await aksi(k, KASIR, CV, "pindah_uang", muatanLaci(60_000), pada(H2))).ok).toBe(true);
    expect(await aksi(k, SENIOR, CV, "pindah_uang", muatanLaci(BATAS - 60_000 + 1), pada(H2))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: BATAS - 60_000 + 1, sudah: 60_000 } });
    expect((await aksi(k, SENIOR, CV, "pindah_uang", muatanLaci(BATAS - 60_000), pada(H2))).ok).toBe(true);
    expect(await aksi(k, KASIR, CV, "pindah_uang", muatanLaci(1), pada(H2))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: 1, sudah: BATAS } });
  });

  it("the two stores never mix: TOKO2's free transfers of the same day do not count for the CV, nor the CV's for TOKO2", async () => {
    const H3 = "2027-02-04";
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, pada(H3));
    const batas2 = Number((await k.query("SELECT batas_kas_keluar_bebas::int AS b FROM toko WHERE id = $1", [TOKO2])).rows[0].b);
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 2 * BATAS }, pada(H3));
    await aksiOk(k, KASIR, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: batas2 + 100_000 }, pada(H3));
    expect((await aksi(k, KASIR, TOKO2, "pindah_uang", muatanLaci(batas2), pada(H3))).ok).toBe(true);
    expect((await aksi(k, KASIR, CV, "pindah_uang", muatanLaci(BATAS), pada(H3))).ok).toBe(true);
    expect(await aksi(k, KASIR, TOKO2, "pindah_uang", muatanLaci(1), pada(H3))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "persetujuan_id", batas: batas2, jumlah: 1, sudah: batas2 } });
    expect(await aksi(k, KASIR, CV, "pindah_uang", muatanLaci(1), pada(H3))).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID",
      rincian: { kolom: "persetujuan_id", batas: BATAS, jumlah: 1, sudah: BATAS } });
  });
});

describe("[rev 3.49] (decision 349) a transfer's two rows: neither exists alone (the deferred pair rule)", () => {
  const H = "2027-01-11";
  /** A direct header of the CV (rekening -> kas unless said) and the rows of the given sides, inside a routine. */
  async function tulis(sisi: ("dari" | "ke")[], dari = "rekening", ke = "kas", n = 5_000_000, kl: pg.Client = k): Promise<void> {
    const h = kunciBaru();
    await kl.query(`INSERT INTO pindah_uang (id, toko_id, dari, ke, jumlah, catatan, tanggal, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
      VALUES ($1, $2, $3, $4, $5, 'Langsung', $6, $7, gen_random_uuid(), $8)`, [h, CV, dari, ke, n, H, PEMILIK, `${H}T05:00:00Z`]);
    for (const s of sisi) {
      await kl.query(`INSERT INTO mutasi_uang (id, toko_id, tempat, sesi_kas_id, jenis, jumlah, tanggal, waktu, catatan, utang_supplier_lama,
          retur_toqoo, dibuat_oleh, dibuat_pada, utang_lama, pindah_uang_id)
        VALUES (gen_random_uuid(), $1, $2, NULL, 'pindah', $3, $4, $5, 'Langsung', false, false, $6, $5, false, $7)`,
      [CV, s === "dari" ? dari : ke, s === "dari" ? -n : n, H, `${H}T05:00:00Z`, PEMILIK, h]);
    }
  }
  const segera = (sisi: ("dari" | "ke")[], dari?: string, ke?: string, n?: number) =>
    dalamCoba(k, () => galat(async () => {
      await tulis(sisi, dari, ke, n);
      await k.query("SET CONSTRAINTS ALL IMMEDIATE");
    }));

  it("the review's case, committed: a rekening -> kas 5,000,000 header with only its plus kas row fails at COMMIT; kas and the tables are unchanged", async () => {
    const [a, kas0] = [await jejak(), await saldoKas()];
    let hasil = "";
    await k.query("BEGIN");
    try {
      await k.query("SELECT set_config('pos.rutin', 'uji', true)");
      await tulis(["ke"]);
      expect(await saldoKas()).toBe(kas0 + 5_000_000);   // inside the transaction the row is there ...
    } catch (e) {
      await k.query("ROLLBACK");
      throw e;
    }
    hasil = await galat(() => k.query("COMMIT"));        // ... and the commit refuses it
    expect(hasil).toBe("PT422:ATURAN:pindah_uang:pasangan");
    expect(await jejak()).toEqual(a);
    expect(await saldoKas()).toBe(kas0);
  });

  it("checked at once with SET CONSTRAINTS ALL IMMEDIATE: the header alone, or with only one of its rows, is ATURAN:pindah_uang:pasangan", async () => {
    expect(await segera([])).toBe("PT422:ATURAN:pindah_uang:pasangan");
    expect(await segera(["ke"])).toBe("PT422:ATURAN:pindah_uang:pasangan");
    expect(await segera(["dari"])).toBe("PT422:ATURAN:pindah_uang:pasangan");
    expect(await segera(["dari"], "kas", "rekening", 1000)).toBe("PT422:ATURAN:pindah_uang:pasangan");
  });

  it("the check runs whoever commits: committed by route C's login (no table rights, 4.1) a broken pair still fails on the rule and a whole one passes", async () => {
    const su = await db.bukaSebagai("postgres");
    try {
      const kirimSebagai = async (sisi: ("dari" | "ke")[]) => {
        await su.query("BEGIN");
        try {
          await su.query("SELECT set_config('pos.rutin', 'uji', true)");
          await tulis(sisi, "rekening", "kas", 1000, su);
          await su.query(`SET SESSION AUTHORIZATION ${LOGIN_FUNGSI_UJI}`);
        } catch (e) {
          await su.query("ROLLBACK");
          throw e;
        }
        const hasil = await galat(() => su.query("COMMIT"));
        await su.query("RESET SESSION AUTHORIZATION");
        return hasil;
      };
      const [a, kas0] = [await jejak(), await saldoKas()];
      expect(await kirimSebagai(["ke"])).toBe("PT422:ATURAN:pindah_uang:pasangan");
      expect(await jejak()).toEqual(a);
      expect(await kirimSebagai(["dari", "ke"])).toBe("OK");
      expect(await jejak()).toEqual({ ...a, pindah: a.pindah + 1, uang: a.uang + 2 });
      expect(await saldoKas()).toBe(kas0 + 1000);
    } finally {
      await su.end();
    }
  });

  it("both rows pass (either order); every committed transfer of this file has exactly its two rows", async () => {
    expect(await segera(["dari", "ke"])).toBe("OK");
    expect(await segera(["ke", "dari"])).toBe("OK");
    const r = await k.query(`SELECT h.id FROM pindah_uang h WHERE (SELECT count(*) FROM mutasi_uang u WHERE u.pindah_uang_id = h.id) <> 2`);
    expect(r.rows).toEqual([]);
  });
});
