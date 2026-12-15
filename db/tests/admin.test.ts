// [rev 3.47] The admin role (decisions 328-330, spec 4.5, 4.6 Roles): a back-office member that is on no till action,
// runs the purchase path only where the store's admin_penuh is on (simpan_supplier, simpan_syarat_supplier and
// catat_faktur_masukan freely; simpan_pembelian, simpan_pembagian_ongkir and bayar_supplier with the owner's approval of
// the same kind whose rincian is the payload), never pays with the drawer's money, asks only for its own purchase-path
// approvals, decides none, and acts on no store where it is not a member or where admin_penuh is off.
// Every name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUP, beli, jejak, muatanBeli, muatanFikstur4, nomorBaru, o1, o2, setuju, siapkanBeli } from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { ADMIN, BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, aturAdminPenuh, isiUji } from "./isi-uji.ts";
import { isiStok, rutin } from "./jual-bantu.ts";
import { MUATAN } from "../../packages/kontrak/src/index.ts";

let db: DbUji;
let k: pg.Client;

beforeAll(async () => {
  db = await isiUji("admin");
  k = db.klien;
  await siapkanBeli(k, false);
  // an open drawer on the CV today, so a 'laci' payment would otherwise be possible
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 }, o1);
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

/** A request through jalur T: every non-H action arrives, so the role check is what answers. */
const lewatT = (uid: string, toko: string, nama: string, muatan: unknown = { versi: 1 }) => aksi(k, uid, toko, nama, muatan, { jalur: "T" });
/** The payload without versi and persetujuan_id: what the owner approves (rincian, key 'muatan'). */
const rincianDari = (m: Record<string, unknown>) => {
  const r = { ...m };
  delete r.versi;
  delete r.persetujuan_id;
  return r;
};
const minta = (uid: string, toko: string, jenis: string, rincian: Record<string, unknown> = {}, lain: Record<string, unknown> = {}) =>
  aksi(k, uid, toko, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, alasan: "Uji admin", rincian, ...lain }, toko === CV ? o1 : o2);
const adminPenuh = async (toko: string) =>
  (await k.query("SELECT admin_penuh FROM toko WHERE id = $1", [toko])).rows[0].admin_penuh as boolean;

/** A fixture-4 purchase saved by the owner: a bill of SUP.pkp on the CV. */
const beliPemilik = async () => (await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanFikstur4(), o1)).data.pembelian.id as string;
const ongkir = (pembelian: string, lain: Record<string, unknown> = {}) => ({ versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("EKS"),
  tanggal_tagihan: "2027-01-05", jumlah: 100_000, cara_bayar: "tempo", pembelian_id: [pembelian], ...lain });
const bayar = (pembelian: string, lain: Record<string, unknown> = {}) => ({ versi: 1, supplier_id: SUP.pkp, tempat: "rekening", jumlah: 1000,
  alokasi: [{ pembelian_id: pembelian, jumlah: 1000 }], ...lain });

describe("the store setting admin_penuh (simpan_toko) and the role (ubah_keanggotaan)", () => {
  it("off by default; the owner switches it on and off (audited); an admin may not", async () => {
    expect(await adminPenuh(CV)).toBe(false);
    expect(await adminPenuh(TOKO2)).toBe(false);
    expect(await lewatT(ADMIN, CV, "simpan_toko", { versi: 1, admin_penuh: true }))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { peran: "admin", aksi: "simpan_toko" } });
    expect(await adminPenuh(CV)).toBe(false);
    const j = await aturAdminPenuh(k, CV, true, o1);
    expect(j.ok).toBe(true);
    expect(await adminPenuh(CV)).toBe(true);
    const a = await k.query(`SELECT (sebelum ->> 'admin_penuh')::boolean AS lama, (sesudah ->> 'admin_penuh')::boolean AS baru
      FROM log_audit WHERE tabel = 'toko' AND rekaman_id = $1 AND kunci = $2`, [CV, j.kunci]);
    expect(a.rows).toEqual([{ lama: false, baru: true }]);
    expect(await adminPenuh(TOKO2)).toBe(false);
    expect((await aksi(k, PEMILIK, CV, "simpan_toko", { versi: 1, admin_penuh: "ya" }, o1)).kode).toBe("MUATAN_TIDAK_VALID");
    await aturAdminPenuh(k, CV, false, o1);
    expect(await adminPenuh(CV)).toBe(false);
  });

  it("the owner gives the role 'admin' through ubah_keanggotaan; an admin may not change memberships", async () => {
    const r = await k.query("SELECT peran, aktif FROM keanggotaan_toko WHERE pengguna_uid = $1 AND toko_id = $2", [ADMIN, CV]);
    expect(r.rows).toEqual([{ peran: "admin", aktif: true }]);
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: "uid-admin-dua", nama: "Admin Uji Dua" }, o1);
    const j = await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-admin-dua", peran: "admin" }, o1);
    expect(j.ok).toBe(true);
    expect((await k.query("SELECT peran FROM keanggotaan_toko WHERE pengguna_uid = 'uid-admin-dua' AND toko_id = $1", [CV])).rows)
      .toEqual([{ peran: "admin" }]);
    expect(await lewatT(ADMIN, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-admin-dua", peran: "pemilik" }))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { peran: "admin", aksi: "ubah_keanggotaan" } });
    expect((await k.query("SELECT peran FROM keanggotaan_toko WHERE pengguna_uid = 'uid-admin-dua' AND toko_id = $1", [CV])).rows)
      .toEqual([{ peran: "admin" }]);
    // the role list is closed: a made-up role is refused
    expect(await aksi(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: "uid-admin-dua", peran: "admin_kantor" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "peran" } });
  });
});

describe("with admin_penuh off, every admin purchase action is refused {kolom: 'admin_penuh'}", () => {
  it("simpan_supplier, simpan_syarat_supplier, simpan_pembelian, catat_faktur_masukan, simpan_pembagian_ongkir, bayar_supplier, minta_persetujuan pembelian; nothing written", async () => {
    const p = await beliPemilik();
    const a = await jejak(k);
    const nSup = (await k.query("SELECT count(*)::int AS n FROM supplier")).rows[0].n;
    const m = muatanFikstur4();
    const kasus: [string, Record<string, unknown>][] = [
      ["simpan_supplier", { versi: 1, supplier: { id: null, nama: "Supplier Admin Mati", pkp: false, harga_termasuk_ppn: false } }],
      ["simpan_syarat_supplier", { versi: 1, supplier_id: SUP.non, tempo_hari: 5 }],
      ["simpan_pembelian", { ...m, persetujuan_id: "00000000-0000-4000-8000-0000000fffff" }],
      ["catat_faktur_masukan", { versi: 1, pembelian_id: p, jenis: "diterima", nomor_faktur: "0100002700000901", tanggal_faktur: "2027-01-04",
        dpp: 28_755_255, ppn: 3_450_631 }],
      ["simpan_pembagian_ongkir", ongkir(p, { persetujuan_id: "00000000-0000-4000-8000-0000000fffff" })],
      ["bayar_supplier", bayar(p, { persetujuan_id: "00000000-0000-4000-8000-0000000fffff" })],
    ];
    for (const [nama, muatan] of kasus) {
      expect([nama, await aksi(k, ADMIN, CV, nama, muatan, o1)]).toMatchObject([nama,
        { ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh", peran: "admin", toko_id: CV } }]);
    }
    expect(await minta(ADMIN, CV, "pembelian", rincianDari(m)))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
    expect(await jejak(k)).toEqual(a);
    expect((await k.query("SELECT count(*)::int AS n FROM supplier")).rows[0].n).toBe(nSup);
    expect((await k.query("SELECT count(*)::int AS n FROM syarat_supplier_toko WHERE supplier_id = $1", [SUP.non])).rows[0].n).toBe(0);
  });
});

describe("with admin_penuh on (the CV)", () => {
  beforeAll(async () => {
    await aturAdminPenuh(k, CV, true, o1);
  });

  it("the till and the owner's actions stay refused PERAN_TIDAK_BOLEH {peran: 'admin', aksi}", async () => {
    const till = ["simpan_nota", "buka_sesi_kas", "tutup_sesi_kas", "catat_kas_masuk", "catat_kas_keluar", "setor_bank", "terima_pembayaran_tempo",
      "tahan_nota", "koreksi_nota", "batalkan_nota", "simpan_nota_kertas", "simpan_keranjang", "simpan_pelanggan", "kirim_hitung_pc",
      "sesuaikan_stok", "putuskan_persetujuan", "simpan_pin", "catat_coba_pin", "ubah_keanggotaan", "simpan_pengguna", "simpan_toko",
      "simpan_barang", "ubah_harga", "impor_supplier", "koreksi_pembelian", "batalkan_pembelian", "batalkan_pembagian_ongkir",
      "kaitkan_kas_pembelian", "batalkan_pembayaran_supplier", "putuskan_ppn_masukan", "mulai_opname", "catat_uang_pemilik"];
    for (const nama of till) {
      expect([nama, await lewatT(ADMIN, CV, nama)]).toMatchObject([nama,
        { ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { toko_id: CV, peran: "admin", aksi: nama } }]);
    }
  });

  it("simpan_supplier and simpan_syarat_supplier save without an approval", async () => {
    const s = await aksi(k, ADMIN, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Toko Lem Uji Admin", pkp: false,
      harga_termasuk_ppn: false, tempo_hari: 10 } }, o1);
    expect(s.ok, JSON.stringify(s)).toBe(true);
    expect((await k.query("SELECT dibuat_oleh FROM supplier WHERE id = $1", [s.data.supplier.id])).rows[0].dibuat_oleh).toBe(ADMIN);
    const t = await aksi(k, ADMIN, CV, "simpan_syarat_supplier", { versi: 1, supplier_id: s.data.supplier.id, tempo_hari: 7 }, o1);
    expect(t.ok, JSON.stringify(t)).toBe(true);
    expect((await k.query("SELECT tempo_hari FROM syarat_supplier_toko WHERE supplier_id = $1 AND toko_id = $2", [s.data.supplier.id, CV])).rows)
      .toEqual([{ tempo_hari: 7 }]);
  });

  it("simpan_pembelian: no approval MUATAN_TIDAK_VALID; the owner's approval of the payload saves; a changed payload is PERSETUJUAN_TIDAK_COCOK", async () => {
    const m = muatanFikstur4();
    const a = await jejak(k);
    expect(await aksi(k, ADMIN, CV, "simpan_pembelian", m, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    const id = await setuju(k, ADMIN, CV, "pembelian", rincianDari(m));
    expect(await aksi(k, ADMIN, CV, "simpan_pembelian", { ...m, catatan: "diubah", persetujuan_id: id }, o1))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "muatan" } });
    expect(await jejak(k)).toMatchObject({ pembelian: a.pembelian, lapisan_stok: a.lapisan_stok, mutasi_uang: a.mutasi_uang });
    const j = await aksi(k, ADMIN, CV, "simpan_pembelian", { ...m, persetujuan_id: id }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pembelian).toMatchObject({ total: 34_820_000 });
    const r = (await k.query("SELECT dibuat_oleh FROM pembelian WHERE id = $1", [j.data.pembelian.id])).rows[0];
    expect(r.dibuat_oleh).toBe(ADMIN);
    expect((await k.query("SELECT count(*)::int AS n FROM permintaan_persetujuan WHERE kunci_pakai = $1", [id])).rows[0].n).toBe(1);
    expect((await aksi(k, ADMIN, CV, "simpan_pembelian", { ...muatanFikstur4(), persetujuan_id: id }, o1)).kode).toBe("PERSETUJUAN_SUDAH_DIPAKAI");
  });

  it("simpan_pembelian: dokumen_lain_dikonfirmasi and a 'laci' payment are PERAN_TIDAK_BOLEH even with an approval of that payload; 'rekening' saves", async () => {
    const konf = muatanFikstur4({ dokumen_lain_dikonfirmasi: true });
    const s1 = await setuju(k, ADMIN, CV, "pembelian", rincianDari(konf));
    expect(await aksi(k, ADMIN, CV, "simpan_pembelian", { ...konf, persetujuan_id: s1 }, o1))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "dokumen_lain_dikonfirmasi", peran: "admin" } });
    const tunai = (tempat: string) => muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "2", 5000,
      { cara_bayar: "tunai", total_tampil: 10_000, bayar: { tempat, jumlah: 10_000 } });
    const laci = tunai("laci");
    const s2 = await setuju(k, ADMIN, CV, "pembelian", rincianDari(laci));
    const a = await jejak(k);
    expect(await aksi(k, ADMIN, CV, "simpan_pembelian", laci, o1)).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat", peran: "admin" } });
    expect(await aksi(k, ADMIN, CV, "simpan_pembelian", { ...laci, persetujuan_id: s2 }, o1))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat", peran: "admin" } });
    expect(await jejak(k)).toEqual(a);
    // the owner may pay the same purchase from the drawer (the refusal is the role's, not the drawer's)
    expect((await aksi(k, PEMILIK, CV, "simpan_pembelian", tunai("laci"), o1)).ok).toBe(true);
    const rek = tunai("rekening");
    const s3 = await setuju(k, ADMIN, CV, "pembelian", rincianDari(rek));
    const j = await aksi(k, ADMIN, CV, "simpan_pembelian", { ...rek, persetujuan_id: s3 }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.pembelian).toMatchObject({ total: 10_000, sisa_utang: 0 });
  });

  it("simpan_pembagian_ongkir: no approval MUATAN_TIDAK_VALID; changed payload refused; laci and dokumen_lain_dikonfirmasi PERAN_TIDAK_BOLEH; the approved payload saves", async () => {
    const p = await beliPemilik();
    const og = ongkir(p);
    expect(await aksi(k, ADMIN, CV, "simpan_pembagian_ongkir", og, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    const id = await setuju(k, ADMIN, CV, "pembagian_ongkir", rincianDari(og));
    expect(await aksi(k, ADMIN, CV, "simpan_pembagian_ongkir", { ...og, catatan: "diubah", persetujuan_id: id }, o1))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { kolom: "muatan" } });
    expect(await aksi(k, ADMIN, CV, "simpan_pembagian_ongkir", { ...og, dokumen_lain_dikonfirmasi: true, persetujuan_id: id }, o1))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "dokumen_lain_dikonfirmasi" } });
    const laci = ongkir(p, { cara_bayar: "tunai", bayar: { tempat: "laci", jumlah: 100_000 } });
    const s2 = await setuju(k, ADMIN, CV, "pembagian_ongkir", rincianDari(laci));
    expect(await aksi(k, ADMIN, CV, "simpan_pembagian_ongkir", { ...laci, persetujuan_id: s2 }, o1))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat", peran: "admin" } });
    const j = await aksi(k, ADMIN, CV, "simpan_pembagian_ongkir", { ...og, persetujuan_id: id }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
  });

  it("bayar_supplier: no approval MUATAN_TIDAK_VALID; laci and kredit PERAN_TIDAK_BOLEH; changed payload refused; the approved payload pays", async () => {
    const p = await beliPemilik();
    const p2 = await beliPemilik();
    const by = bayar(p);
    expect(await aksi(k, ADMIN, CV, "bayar_supplier", by, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    const laci = bayar(p, { tempat: "laci" });
    const sl = await setuju(k, ADMIN, CV, "bayar_supplier", rincianDari(laci));
    const a = await jejak(k);
    expect(await aksi(k, ADMIN, CV, "bayar_supplier", { ...laci, persetujuan_id: sl }, o1))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat", peran: "admin" } });
    expect(await aksi(k, ADMIN, CV, "bayar_supplier", { ...by, kredit: [{ dari: { pembelian_id: p2 }, ke: { pembelian_id: p }, jumlah: 1 }],
      persetujuan_id: sl }, o1)).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "kredit", peran: "admin" } });
    expect(await jejak(k)).toEqual(a);
    const id = await setuju(k, ADMIN, CV, "bayar_supplier", rincianDari(by));
    expect(await aksi(k, ADMIN, CV, "bayar_supplier", { ...by, jumlah: 999, alokasi: [{ pembelian_id: p, jumlah: 999 }], persetujuan_id: id }, o1))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK" });
    const j = await aksi(k, ADMIN, CV, "bayar_supplier", { ...by, persetujuan_id: id }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.tagihan).toEqual([{ id: p, sisa_sesudah: 34_819_000 }]);
  });

  it("catat_faktur_masukan saves without an approval", async () => {
    const p = await beliPemilik();
    const j = await aksi(k, ADMIN, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: p, jenis: "diterima", nomor_faktur: "010.000-27.00000902",
      tanggal_faktur: "2027-01-04", dpp: 28_755_255, ppn: 3_450_631 }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.faktur_masukan).toMatchObject({ jenis: "diterima", dapat_dikreditkan: true });
  });

  it("minta_persetujuan: only the purchase-path kinds; an admin decides no approval", async () => {
    for (const [jenis, lain] of [["kas_keluar", {}], ["diskon", {}], ["penyesuaian_stok", {}], ["koreksi_pembelian", { rujukan_id: CV }],
      ["batalkan_pembelian", { rujukan_id: CV }], ["batalkan_pembayaran_supplier", { rujukan_id: CV }]] as const) {
      expect([jenis, await minta(ADMIN, CV, jenis, { jumlah: 1000 }, lain)]).toMatchObject([jenis,
        { ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { jenis_aksi: jenis, peran: "admin" } }]);
    }
    const m = muatanFikstur4();
    const r = await minta(ADMIN, CV, "pembelian", rincianDari(m));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const id = r.data.permintaan_persetujuan.id;
    expect(await aksi(k, ADMIN, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "ponsel" }, { ...o1, jalur: "S" }))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH" });
    expect((await k.query("SELECT keputusan, diputuskan_oleh FROM permintaan_persetujuan WHERE id = $1", [id])).rows[0])
      .toEqual({ keputusan: null, diputuskan_oleh: null });
  });
});

// [rev 3.47] (decision 330) The supplier record is shared by both stores: the CV's admin adds suppliers, changes one only
// while no other store uses it, and its Barang K link touches only the CV's items. The owner keeps both stores.
describe("the shared supplier: the CV's admin reaches no other store", () => {
  const baru = async (nama: string, lain: Record<string, unknown> = {}) => (await aksiOk(k, PEMILIK, CV, "simpan_supplier",
    { versi: 1, supplier: { id: null, nama, pkp: false, harga_termasuk_ppn: false, tempo_hari: 14, ...lain } }, o1)).data.supplier.id as string;
  const ubahAdmin = (id: string) => aksi(k, ADMIN, CV, "simpan_supplier", { versi: 1, supplier: { id, aktif: false, tempo_hari: 90, pkp: true } }, o1);
  const baris = async (id: string) => (await k.query("SELECT * FROM supplier WHERE id = $1", [id])).rows[0];
  const tolakTokoLain = (id: string) => ({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "supplier_id", toko_lain: true, supplier_id: id } });

  it("(a) a supplier TOKO2 has terms for: the admin's change is PERAN_TIDAK_BOLEH {kolom, toko_lain, supplier_id} exactly; nothing written; the owner may", async () => {
    expect(await adminPenuh(CV)).toBe(true);
    const id = await baru("Toko Kaca Uji Bersama");
    await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_supplier", { versi: 1, supplier_id: id, tempo_hari: 21 }, o2);
    const sebelum = await baris(id);
    const a = await jejak(k);
    const j = await ubahAdmin(id);
    expect(j).toMatchObject(tolakTokoLain(id));
    expect(j.rincian).toEqual({ kolom: "supplier_id", toko_lain: true, supplier_id: id });
    expect(await baris(id)).toEqual(sebelum);
    expect(await jejak(k)).toEqual(a);
    const p = await aksi(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id, tempo_hari: 45 } }, o1);
    expect(p.ok, JSON.stringify(p)).toBe(true);
    expect((await baris(id)).tempo_hari).toBe(45);
  });

  it("a supplier TOKO2 bought from, or an ekspedisi of a TOKO2 freight bill: the admin's change is refused the same way", async () => {
    const sup = await baru("Toko Cat Uji Bersama");
    const eks = await baru("Ekspedisi Uji Bersama", { ekspedisi: true });
    await isiStok(k, TOKO2, BRG.cat, "10", 200000);
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: BRG.cat, volume_m3: "0.00500" } }, o2);
    const b = await aksiOk(k, PEMILIK, TOKO2, "simpan_pembelian", muatanBeli(sup, BRG.cat, SJ.cat_kaleng, "1", 1000,
      { total_tampil: 1000, tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" }), o2);
    await aksiOk(k, PEMILIK, TOKO2, "simpan_pembagian_ongkir", { versi: 1, supplier_id: eks, nomor_tagihan: nomorBaru("EKS"),
      tanggal_tagihan: "2027-02-03", jumlah: 10_000, cara_bayar: "tempo", pembelian_id: [b.data.pembelian.id] }, o2);
    for (const id of [sup, eks]) {
      const sebelum = await baris(id);
      expect(await ubahAdmin(id)).toMatchObject(tolakTokoLain(id));
      expect(await baris(id)).toEqual(sebelum);
    }
  });

  it("a supplier only the CV uses (terms and a purchase), or none uses: the admin still changes it", async () => {
    const sendiri = await baru("Toko Engsel Uji CV");
    await aksiOk(k, ADMIN, CV, "simpan_syarat_supplier", { versi: 1, supplier_id: sendiri, tempo_hari: 7 }, o1);
    await aksiOk(k, PEMILIK, CV, "simpan_pembelian", muatanBeli(sendiri, BRG.kabel, SJ.kabel_meter, "1", 1000, { total_tampil: 1000 }), o1);
    const kosong = await baru("Toko Sekrup Uji Kosong");
    for (const id of [sendiri, kosong]) {
      const j = await ubahAdmin(id);
      expect(j.ok, JSON.stringify(j)).toBe(true);
      expect(await baris(id)).toMatchObject({ aktif: false, tempo_hari: 90, pkp: true, diubah_oleh: ADMIN });
    }
  });

  it("(b) a new supplier by the admin links only the CV's waiting item; the owner's next save links TOKO2's; then the admin may not change it", async () => {
    const nama = "CV Tunggu Uji Admin";
    await rutin(k, () => k.query("UPDATE barang SET supplier_utama_id = NULL, supplier_utama_tertunda = $2 WHERE id = ANY($1)",
      [[BRG.trip, BRG.cat], nama]));
    const ubahCat = (await k.query("SELECT diubah_pada, diubah_oleh FROM barang WHERE id = $1", [BRG.cat])).rows[0];
    const j = await aksi(k, ADMIN, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama, pkp: false, harga_termasuk_ppn: false } }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const id = j.data.supplier.id as string;
    expect(j.data.barang_ditautkan).toBe(1);
    const per = async () => Object.fromEntries((await k.query(`SELECT id, supplier_utama_id, supplier_utama_tertunda, diubah_pada, diubah_oleh
      FROM barang WHERE id = ANY($1)`, [[BRG.trip, BRG.cat]])).rows.map((r) => [r.id, r]));
    let r = await per();
    expect(r[BRG.trip]).toMatchObject({ supplier_utama_id: id, supplier_utama_tertunda: null, diubah_oleh: ADMIN });
    expect(r[BRG.cat]).toEqual({ id: BRG.cat, supplier_utama_id: null, supplier_utama_tertunda: nama, ...ubahCat });
    // the owner's save, even unchanged, links TOKO2's waiting item
    const p = await aksi(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id } }, o1);
    expect(p.ok, JSON.stringify(p)).toBe(true);
    expect(p.data.barang_ditautkan).toBe(1);
    r = await per();
    expect(r[BRG.cat]).toMatchObject({ supplier_utama_id: id, supplier_utama_tertunda: null, diubah_oleh: PEMILIK });
    // TOKO2's item now names it as its main supplier: TOKO2 uses it
    expect(await ubahAdmin(id)).toMatchObject(tolakTokoLain(id));
  });

  // [rev 3.47] (decision 330, re-check) A caller who is not the owner never writes the shared supplier row while another
  // store uses the supplier: neither through simpan_supplier, nor a faktur's NPWP, nor a purchase's PKP answer.
  it("(c) a rename while a TOKO2 item still waits for the name: refused toko_lain, nothing written; the owner's next save links the item", async () => {
    const nama = "CV Tunggu Rename Uji";
    await rutin(k, () => k.query("UPDATE barang SET supplier_utama_id = NULL, supplier_utama_tertunda = $2 WHERE id = ANY($1)",
      [[BRG.trip, BRG.cat], nama]));
    const j = await aksi(k, ADMIN, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama, pkp: false, harga_termasuk_ppn: false } }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.barang_ditautkan).toBe(1);
    const id = j.data.supplier.id as string;
    const sebelum = await baris(id);
    const a = await jejak(k);
    expect(await aksi(k, ADMIN, CV, "simpan_supplier", { versi: 1, supplier: { id, nama: "CV Nama Lain Uji" } }, o1)).toMatchObject(tolakTokoLain(id));
    expect(await baris(id)).toEqual(sebelum);
    expect(await jejak(k)).toEqual(a);
    const p = await aksi(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id } }, o1);
    expect(p.ok, JSON.stringify(p)).toBe(true);
    expect(p.data.barang_ditautkan).toBe(1);
    expect((await k.query("SELECT supplier_utama_id, supplier_utama_tertunda FROM barang WHERE id = $1", [BRG.cat])).rows[0])
      .toEqual({ supplier_utama_id: id, supplier_utama_tertunda: null });
  });

  it("(d) catat_faktur_masukan by a non-owner: a supplier TOKO2 also uses keeps its empty NPWP (NPWP_SUPPLIER_TIDAK_DIPERBARUI); one only the CV uses is filled", async () => {
    const bersama = await baru("PT Faktur Bersama Uji", { pkp: true });
    const sendiri = await baru("PT Faktur CV Uji", { pkp: true });
    await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_supplier", { versi: 1, supplier_id: bersama, tempo_hari: 21 }, o2);
    const beliCv = async (s: string) =>
      (await beli(k, PEMILIK, CV, muatanBeli(s, BRG.kabel, SJ.kabel_meter, "1", 111_000, { harga_termasuk_ppn: true }))).data.pembelian;
    let urut = 900;
    const faktur = (uid: string, p: { id: string; ppn: number }, npwp: string) => aksi(k, uid, CV, "catat_faktur_masukan", { versi: 1,
      pembelian_id: p.id, jenis: "diterima", nomor_faktur: `0100002700000${++urut}`, tanggal_faktur: "2027-01-05", dpp: 1, ppn: p.ppn,
      npwp_penjual: npwp }, o1);
    const npwpTolak = (supplier: string, npwp: string) => expect.objectContaining({ kode: "NPWP_SUPPLIER_TIDAK_DIPERBARUI",
      pesan: "NPWP dari faktur tidak disimpan ke supplier karena supplier ini juga dipakai toko lain. Pemilik dapat mengisinya di halaman Supplier.",
      rincian: { supplier_id: supplier, npwp } });
    const sebelum = await baris(bersama);
    const p1 = await beliCv(bersama);
    const j = await faktur(ADMIN, p1, "1111222233334444");
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.faktur_masukan).toMatchObject({ jenis: "diterima" });
    expect(j.peringatan).toEqual(expect.arrayContaining([npwpTolak(bersama, "1111222233334444")]));
    expect(j.peringatan.map((x: { kode: string }) => x.kode)).not.toContain("NPWP_SUPPLIER_DIPERBARUI");
    expect(await baris(bersama)).toEqual(sebelum);
    expect((await k.query("SELECT count(*)::int AS n FROM faktur_masukan WHERE pembelian_id = $1 AND jenis = 'diterima'", [p1.id])).rows[0].n).toBe(1);
    // a senior with pembelian_oleh_senior is held to the same rule
    await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: true }, o1);
    try {
      const s = await faktur(SENIOR, await beliCv(bersama), "1111222233334444");
      expect(s.ok, JSON.stringify(s)).toBe(true);
      expect(s.peringatan).toEqual(expect.arrayContaining([npwpTolak(bersama, "1111222233334444")]));
      expect(await baris(bersama)).toEqual(sebelum);
    } finally {
      await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, pembelian_oleh_senior: false }, o1);
    }
    // a supplier only the CV uses: the admin's faktur still fills it
    const f = await faktur(ADMIN, await beliCv(sendiri), "5555666677778888");
    expect(f.ok, JSON.stringify(f)).toBe(true);
    expect(f.peringatan).toEqual(expect.arrayContaining([expect.objectContaining({ kode: "NPWP_SUPPLIER_DIPERBARUI",
      rincian: { supplier_id: sendiri, npwp_lama: null, npwp: "5555666677778888" } })]));
    expect((await baris(sendiri)).npwp).toBe("5555666677778888");
    // the owner fills the shared one
    const o = await faktur(PEMILIK, await beliCv(bersama), "1111222233334444");
    expect(o.peringatan).toEqual(expect.arrayContaining([expect.objectContaining({ kode: "NPWP_SUPPLIER_DIPERBARUI" })]));
    expect((await baris(bersama)).npwp).toBe("1111222233334444");
  });

  it("(e) an approved simpan_pembelian by the admin may not answer the PKP of a supplier TOKO2 also uses: PERAN_TIDAK_BOLEH {kolom: 'supplier_pkp', toko_lain}", async () => {
    const bersama = await baru("CV Pkp Bersama Uji", { pkp: null, harga_termasuk_ppn: null });
    const sendiri = await baru("CV Pkp Sendiri Uji", { pkp: null, harga_termasuk_ppn: null });
    await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_supplier", { versi: 1, supplier_id: bersama, tempo_hari: 21 }, o2);
    const muatan = (s: string) => muatanBeli(s, BRG.kabel, SJ.kabel_meter, "1", 1000, { supplier_pkp: false, total_tampil: 1000 });
    const m = muatan(bersama);
    const id = await setuju(k, ADMIN, CV, "pembelian", rincianDari(m));
    const sebelum = await baris(bersama);
    const a = await jejak(k);
    const j = await aksi(k, ADMIN, CV, "simpan_pembelian", { ...m, persetujuan_id: id }, o1);
    expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect(j.rincian).toMatchObject({ kolom: "supplier_pkp", toko_lain: true, supplier_id: bersama });
    expect(await baris(bersama)).toEqual(sebelum);
    expect(await jejak(k)).toEqual(a);
    expect((await k.query("SELECT count(*)::int AS n FROM permintaan_persetujuan WHERE kunci_pakai = $1", [id])).rows[0].n).toBe(0);
    // a supplier only the CV uses: the admin's approved purchase still answers it
    const m2 = muatan(sendiri);
    const id2 = await setuju(k, ADMIN, CV, "pembelian", rincianDari(m2));
    const j2 = await aksi(k, ADMIN, CV, "simpan_pembelian", { ...m2, persetujuan_id: id2 }, o1);
    expect(j2.ok, JSON.stringify(j2)).toBe(true);
    expect((await baris(sendiri)).pkp).toBe(false);
    // the owner's purchase fills the shared one as before
    const o = await aksi(k, PEMILIK, CV, "simpan_pembelian", muatan(bersama), o1);
    expect(o.ok, JSON.stringify(o)).toBe(true);
    expect((await baris(bersama)).pkp).toBe(false);
  });
});

describe("two stores never mix: the CV's admin with admin_penuh on", () => {
  it("on TOKO2 where it is no member: BUKAN_ANGGOTA", async () => {
    expect(await adminPenuh(CV)).toBe(true);
    const m = muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 1000, { total_tampil: 1000, tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" });
    for (const [nama, muatan] of [["simpan_pembelian", m], ["simpan_supplier", { versi: 1, supplier: { id: null, nama: "Supplier T2 Admin" } }],
      ["minta_persetujuan", { versi: 1, jenis_aksi: "pembelian", alasan: "x", rincian: rincianDari(m) }]] as const) {
      expect([nama, (await aksi(k, ADMIN, TOKO2, nama, muatan, o2)).kode]).toEqual([nama, "BUKAN_ANGGOTA"]);
    }
  });

  it("on TOKO2 as an admin member while TOKO2's admin_penuh is off: {kolom: 'admin_penuh'}; a CV approval is not TOKO2's", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: ADMIN, peran: "admin" }, o2);
    expect(await adminPenuh(TOKO2)).toBe(false);
    const m = muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 1000, { total_tampil: 1000, tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03" });
    const a = await jejak(k);
    for (const [nama, muatan] of [["simpan_pembelian", m], ["simpan_supplier", { versi: 1, supplier: { id: null, nama: "Supplier T2 Admin" } }],
      ["simpan_syarat_supplier", { versi: 1, supplier_id: SUP.non, tempo_hari: 9 }],
      ["minta_persetujuan", { versi: 1, jenis_aksi: "pembelian", alasan: "x", rincian: rincianDari(m) }]] as const) {
      expect([nama, await aksi(k, ADMIN, TOKO2, nama, muatan, o2)]).toMatchObject([nama,
        { ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh", toko_id: TOKO2 } }]);
    }
    expect(await jejak(k)).toEqual(a);
    // TOKO2 on: an approval the owner gave on the CV does not cover a TOKO2 purchase of the same payload
    await isiStok(k, TOKO2, BRG.cat, "10", 200000);
    await aturAdminPenuh(k, TOKO2, true, o2);
    try {
      const cv = await setuju(k, ADMIN, CV, "pembelian", rincianDari(m));
      const b = await jejak(k);
      const j = await aksi(k, ADMIN, TOKO2, "simpan_pembelian", { ...m, persetujuan_id: cv }, o2);
      expect(j).toMatchObject({ ok: false, kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
      expect(await jejak(k)).toMatchObject({ pembelian: b.pembelian, lapisan_stok: b.lapisan_stok });
    } finally {
      await aturAdminPenuh(k, TOKO2, false, o2);
    }
  });
});

describe("packages/kontrak carries the role and the setting the routines accept", () => {
  it("every ok request of this file parses with its zod schema, and simpan_toko keeps admin_penuh", async () => {
    const r = await k.query("SELECT aksi, muatan FROM permintaan_aksi WHERE hasil = 'ok' AND aksi <> 'simpan_pin' ORDER BY dibuat_pada");
    const ditolak: string[] = [];
    for (const x of r.rows) {
      const h = MUATAN[x.aksi as keyof typeof MUATAN]?.safeParse(x.muatan);
      if (!h?.success) ditolak.push(`${x.aksi}: ${JSON.stringify(x.muatan)}`);
    }
    expect(ditolak).toEqual([]);
    // a z.object drops a key it does not know: the screen would send simpan_toko without the switch
    expect(MUATAN.simpan_toko!.safeParse({ versi: 1, admin_penuh: true }).data).toEqual({ versi: 1, admin_penuh: true });
  });
});
