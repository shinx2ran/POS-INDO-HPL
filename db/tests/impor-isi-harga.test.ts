// [rev 3.56] impor_barang never changes the Isi of a stored unit without the row's own yes (ubah_isi: true), and never
// loads a price of 0 (spec 4.5 "Imports"). Every name is invented.
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, aksi, aksiOk, hitungBaris, isiUji } from "./isi-uji.ts";
import { isiStok, simpanNota, sisaStok } from "./jual-bantu.ts";
import { pada } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => { db = await isiUji("impor_isi_harga"); k = db.klien; }, 120_000);
afterAll(async () => { await db?.tutup(); });

type Baris = Record<string, unknown>;
const muatan = (barang: Baris[], satuan_harga: Baris[]) => ({ versi: 1, batch_impor: "uji-isi", barang, satuan_harga });
const impor = (barang: Baris[], satuan_harga: Baris[]) => aksi(k, PEMILIK, CV, "impor_barang", muatan(barang, satuan_harga));
const B = (a: string, lain: Baris = {}) => ({ baris: 2, a, b: `Barang Uji ${a}`, d: "Lem", e: "CV", f: "kaleng", ...lain });
const galat = (j: { kode: string; rincian: unknown }) =>
  ((j.rincian as { baris?: { lembar: string; baris: number; kolom: string; kode: string }[] })?.baris ?? []).map((g) => `${g.lembar}:${g.baris}:${g.kolom}:${g.kode}`);
const satuan = async (kode: string, nama: string) =>
  (await k.query("SELECT s.* FROM satuan_jual s JOIN barang b ON b.id = s.barang_id WHERE b.kode = $1 AND s.satuan = $2", [kode, nama])).rows[0];

describe("impor_barang: the Isi of a stored unit", () => {
  const S = (isiDus: unknown, lain: Baris = {}) => [
    { baris: 2, a: "ISI-LEM", b: "kaleng", c: "1", d: "52000" }, { baris: 3, a: "ISI-LEM", b: "dus", c: isiDus, d: "600000", ...lain }];

  it("another Isi without ubah_isi refuses the call with the row; nothing is saved and 1 dus still takes 12 from the stock", async () => {
    expect((await impor([B("ISI-LEM")], S("12"))).ok).toBe(true);
    const dus = await satuan("ISI-LEM", "dus");
    await isiStok(k, CV, dus.barang_id, "120", 40000);
    const audit = await hitungBaris(k, "log_audit");
    const j = await impor([B("ISI-LEM", { b: "Nama Lain Uji" })], S("1"));
    await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, pada("07:00"));
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: dus.barang_id, satuan_jual_id: dus.id, qty: "1" }] }, pada("08:00"));
    expect(n.ok, JSON.stringify(n)).toBe(true);
    expect(await sisaStok(k, dus.barang_id), "stock after selling 1 dus of 12").toBe("108.000");
    expect([j.kode, galat(j)]).toEqual(["IMPOR_ADA_GALAT", ["Satuan & Harga:3:C:ISI_SATUAN_BERUBAH"]]);
    expect((j.rincian as { baris: { pesan: string }[] }).baris[0]!.pesan).toBe("Isi satuan di berkas berbeda dari yang tersimpan. (tersimpan 12, di berkas 1)");
    expect((await k.query("SELECT nama FROM barang WHERE kode = 'ISI-LEM'")).rows[0].nama).toBe("Barang Uji ISI-LEM");
    expect(await hitungBaris(k, "log_audit", "aksi = 'impor_barang' AND tabel = 'satuan_jual' AND sebelum IS NOT NULL")).toBe(0);
    expect(audit).toBeGreaterThan(0);
  });

  it("a row of an item that is only in the database is guarded too; false is not a yes, and anything but true or false refuses the call", async () => {
    expect(galat(await impor([], S("24")))).toEqual(["Satuan & Harga:3:C:ISI_SATUAN_BERUBAH"]);
    expect(galat(await impor([], S("24", { ubah_isi: false })))).toEqual(["Satuan & Harga:3:C:ISI_SATUAN_BERUBAH"]);
    for (const x of ["true", 1, null, { a: 1 }]) {
      expect(await impor([], S("24", { ubah_isi: x })), JSON.stringify(x)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "satuan_harga.ubah_isi" } });
      expect(MUATAN.impor_barang!.safeParse(muatan([], S("24", { ubah_isi: x }))).success, JSON.stringify(x)).toBe(false);
    }
    expect(Number((await satuan("ISI-LEM", "dus")).isi)).toBe(12);
  });

  it("with ubah_isi: true the unit changes, is counted in satuan_diubah and logged; the same call again counts nothing", async () => {
    const m = muatan([B("ISI-LEM")], S("24", { ubah_isi: true }));
    expect((MUATAN.impor_barang!.parse(m) as { satuan_harga: Baris[] }).satuan_harga[1]).toMatchObject({ ubah_isi: true });
    const j = await aksiOk(k, PEMILIK, CV, "impor_barang", m);
    expect(j.data.laporan).toMatchObject({ satuan_diubah: 1, satuan_baru: 0, barang_diubah: 0, harga_baru: 0 });
    expect(Number((await satuan("ISI-LEM", "dus")).isi)).toBe(24);
    const a = await k.query("SELECT sebelum, sesudah FROM log_audit WHERE aksi = 'impor_barang' AND tabel = 'satuan_jual' AND sebelum IS NOT NULL");
    expect(a.rows.map((r) => [Number(r.sebelum.isi), Number(r.sesudah.isi)])).toEqual([[12, 24]]);
    expect((await aksiOk(k, PEMILIK, CV, "impor_barang", m)).data.laporan).toMatchObject({ satuan_diubah: 0 });
    // the same Isi written another way is no change
    expect((await aksiOk(k, PEMILIK, CV, "impor_barang", muatan([], S("24,0")))).data.laporan).toMatchObject({ satuan_diubah: 0 });
  });

  it("the yes opens nothing simpan_barang would refuse: the base unit stays Isi 1", async () => {
    const dasar = [{ baris: 2, a: "ISI-LEM", b: "kaleng", c: "2", d: "52000", ubah_isi: true }];
    expect(galat(await impor([], dasar))).toEqual(["Satuan & Harga:2:C:SATUAN_DASAR_WAJIB_ISI_1"]);
    const s = await satuan("ISI-LEM", "kaleng");
    expect((await aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: s.barang_id }, satuan: [{ id: s.id, satuan: "kaleng", isi: "2" }] })).kode)
      .toBe("SATUAN_DASAR_WAJIB_ISI_1");
  });
});

describe("impor_barang: a price of 0", () => {
  it("is a row error in every price column, as a number and as text; an empty tier stays no price", async () => {
    const S = (o: Baris) => [{ baris: 2, a: "NOL-1", b: "kaleng", c: 1, d: 25000, ...o }];
    expect(galat(await impor([B("NOL-1")], S({ d: 0, e: "0", f: 0 })))).toEqual([
      "Satuan & Harga:2:D:HARGA_TIDAK_VALID", "Satuan & Harga:2:E:HARGA_TIDAK_VALID", "Satuan & Harga:2:F:HARGA_TIDAK_VALID"]);
    const j = await impor([B("NOL-1")], S({ e: 0 }));
    expect(galat(j)).toEqual(["Satuan & Harga:2:E:HARGA_TIDAK_VALID"]);
    expect((j.rincian as { baris: { pesan: string }[] }).baris[0]!.pesan).toBe("Harga tidak valid (harga 0; kosongkan sel bila tidak ada harga)");
    expect(await hitungBaris(k, "barang", "kode = 'NOL-1'")).toBe(0);
    expect((await aksiOk(k, PEMILIK, CV, "impor_barang", muatan([B("NOL-1")], S({ e: "", f: 1 })))).data.laporan).toMatchObject({ harga_baru: 2 });
    expect(await hitungBaris(k, "harga", "harga = 0")).toBe(0);
  });
});
