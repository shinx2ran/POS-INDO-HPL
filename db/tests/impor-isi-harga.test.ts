// [rev 3.56] impor_barang never changes the Isi of a stored unit without the row's own yes (ubah_isi: true), and never
// loads a price of 0 (spec 4.5 "Imports"); a wrong base unit is corrected by loading again; the stored units of an item of
// a store the caller does not own never reach an answer. Every name is invented.
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, PEMILIK, TOKO2, aksi, aksiOk, hitungBaris, isiUji } from "./isi-uji.ts";
import { isiStok, simpanNota, sisaStok } from "./jual-bantu.ts";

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
    // the sales of this file run on the database's own clock, as the imports before them do: a price starts at the moment
    // of its import, so a sale at a fixed time found no price once the real clock had passed that time. They are paid by
    // transfer: a cash sale would need a drawer opened on the same WIB day, and a run across midnight would break that
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: dus.barang_id, satuan_jual_id: dus.id, qty: "1" }], bayar: "transfer" });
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

// [rev 3.56] kM-2: the new base unit is written first, then the item's satuan_dasar, then the other units.
describe("impor_barang: a wrong base unit corrected by loading again", () => {
  const S = (a: string, ...baris: [satuan: string, isi: number | string, harga: number | null, lain?: Baris][]) =>
    baris.map(([b, c, d, lain], i) => ({ baris: i + 2, a, b, c, d, ...lain }));
  const YA = { ubah_isi: true };
  /** The item as it is now: its base unit, its units (name, Isi) in name order, and the current Standar prices. */
  const kini = async (kode: string) => {
    const b = (await k.query("SELECT id, satuan_dasar FROM barang WHERE kode = $1", [kode])).rows[0];
    const s = (await k.query(`SELECT s.satuan, s.isi::float AS isi, (SELECT h.harga::int FROM harga h WHERE h.satuan_jual_id = s.id AND h.tingkat = 'standar'
      ORDER BY h.dibuat_pada DESC LIMIT 1) AS harga FROM satuan_jual s WHERE s.barang_id = $1 ORDER BY s.satuan`, [b.id])).rows;
    return [b.satuan_dasar, ...s.map((x) => `${x.satuan} ${x.isi} @${x.harga}`)];
  };

  it("KD-1: base dus with dus Isi 1 becomes base pcs with pcs 1 and dus 12; the price of dus stays; 1 dus then takes 12 from the stock", async () => {
    await aksiOk(k, PEMILIK, CV, "impor_barang", muatan([B("KD-1", { f: "dus" })], S("KD-1", ["dus", 1, 110000])));
    expect(await kini("KD-1")).toEqual(["dus", "dus 1 @110000"]);
    // the changed Isi still needs the row's own yes
    expect(galat(await impor([B("KD-1", { f: "pcs" })], S("KD-1", ["dus", 12, null], ["pcs", 1, 10000])))).toEqual(["Satuan & Harga:2:C:ISI_SATUAN_BERUBAH"]);
    const j = await impor([B("KD-1", { f: "pcs" })], S("KD-1", ["dus", 12, null, YA], ["pcs", 1, 10000]));
    expect([j.kode, j.rincian]).toEqual(["OK", null]);
    expect(j.data.laporan).toMatchObject({ barang_baru: 0, barang_diubah: 1, satuan_baru: 1, satuan_diubah: 1, harga_baru: 1, peringatan: [] });
    expect(await kini("KD-1")).toEqual(["pcs", "dus 12 @110000", "pcs 1 @10000"]);
    const a = await k.query(`SELECT tabel, sebelum ->> 'satuan_dasar' AS dari, sesudah ->> 'satuan_dasar' AS ke, (sebelum ->> 'isi')::float AS isi_dari,
      (sesudah ->> 'isi')::float AS isi_ke FROM log_audit WHERE permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $1)
      AND tabel <> 'harga' ORDER BY tabel, sebelum IS NULL`, [j.kunci]);
    expect(a.rows).toEqual([{ tabel: "barang", dari: "dus", ke: "pcs", isi_dari: null, isi_ke: null },
      { tabel: "satuan_jual", dari: null, ke: null, isi_dari: 1, isi_ke: 12 }, { tabel: "satuan_jual", dari: null, ke: null, isi_dari: null, isi_ke: 1 }]);
    const dus = await satuan("KD-1", "dus");
    await isiStok(k, CV, dus.barang_id, "120", 7000);
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: dus.barang_id, satuan_jual_id: dus.id, qty: "1" }], bayar: "transfer" });
    expect(n.ok, JSON.stringify(n)).toBe(true);
    expect(await sisaStok(k, dus.barang_id), "120 pcs less 1 dus of 12").toBe("108.000");
  });

  it("the reverse: base pcs (pcs 1, dus 4) becomes base dus (dus 1, pcs 0,25), whatever the order of the rows", async () => {
    for (const [kode, balik] of [["KD-2", false], ["KD-3", true]] as const) {
      await aksiOk(k, PEMILIK, CV, "impor_barang", muatan([B(kode, { f: "pcs" })], S(kode, ["pcs", 1, 30000], ["dus", 4, 110000])));
      const baris: Parameters<typeof S>[1][] = [["pcs", "0,25", 30000, YA], ["dus", 1, 110000, YA]];
      const j = await impor([B(kode, { f: "dus" })], S(kode, ...(balik ? baris.reverse() : baris)));
      expect([kode, j.kode, j.rincian]).toEqual([kode, "OK", null]);
      expect(j.data.laporan).toMatchObject({ barang_diubah: 1, satuan_baru: 0, satuan_diubah: 2, harga_baru: 0 });
      expect(await kini(kode)).toEqual(["dus", "dus 1 @110000", "pcs 0.25 @30000"]);
    }
  });

  it("the rules hold: a new base unit stored with another Isi and not in the file, and an item with a stock movement, are refused", async () => {
    await aksiOk(k, PEMILIK, CV, "impor_barang", muatan([B("KD-4", { f: "pcs" })], S("KD-4", ["pcs", 1, 10000], ["dus", 12, 110000])));
    expect(galat(await impor([B("KD-4", { f: "dus" })], S("KD-4", ["pcs", 1, 10000])))).toEqual(["Barang:2:F:SATUAN_DASAR_WAJIB_ISI_1"]);
    const pcs = await satuan("KD-4", "pcs");
    await isiStok(k, CV, pcs.barang_id, "24", 7000);
    const j = await impor([B("KD-4", { f: "dus" })], S("KD-4", ["dus", 1, 110000, YA], ["pcs", "0,5", 10000, YA]));
    expect([j.kode, galat(j)]).toEqual(["IMPOR_ADA_GALAT", ["Barang:2:F:SATUAN_DASAR_TERKUNCI"]]);
    expect(await kini("KD-4")).toEqual(["pcs", "dus 12 @110000", "pcs 1 @10000"]);
  });

  // [rev 3.56] k7M-2: a stored unit that keeps an Isi meant for the old base unit would book the wrong quantity on every sale
  const KURANG = "Satuan dasar berubah: semua satuan tersimpan harus ada di lembar Satuan & Harga";
  const baris = (j: { rincian: unknown }) => (j.rincian as { baris: { pesan: string }[] }).baris;

  it("a new base unit without a row for every stored unit is refused and nothing of the call is saved; with the dus row 1 dus takes 12 of the 120 pcs", async () => {
    await aksiOk(k, PEMILIK, CV, "impor_barang", muatan([B("KD-5", { f: "dus" })], S("KD-5", ["dus", 1, 110000])));
    const j = await impor([B("KD-5", { f: "pcs" }), { ...B("KD-6"), baris: 3 }], [...S("KD-5", ["pcs", 1, 10000]), { baris: 9, a: "KD-6", b: "kaleng", c: 1, d: 5000 }]);
    expect([j.kode, galat(j)]).toEqual(["IMPOR_ADA_GALAT", ["Barang:2:F:BARIS_TIDAK_VALID"]]);
    expect(baris(j)[0]!.pesan).toContain(`(${KURANG})`);
    expect(await kini("KD-5")).toEqual(["dus", "dus 1 @110000"]);
    expect(await hitungBaris(k, "barang", "kode = 'KD-6'"), "all or nothing").toBe(0);
    expect((await impor([B("KD-5", { f: "pcs" })], S("KD-5", ["pcs", 1, 10000], ["dus", 12, 110000, YA]))).kode).toBe("OK");
    const dus = await satuan("KD-5", "dus");
    await isiStok(k, CV, dus.barang_id, "120", 7000);
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: dus.barang_id, satuan_jual_id: dus.id, qty: "1" }], bayar: "transfer" });
    expect(n.ok, JSON.stringify(n)).toBe(true);
    expect(await sisaStok(k, dus.barang_id)).toBe("108.000");
  });

  it("the old base unit missing from the file is refused too, and so is a stored unit that is switched off", async () => {
    await aksiOk(k, PEMILIK, CV, "impor_barang", muatan([B("HL-1", { f: "pcs" })], S("HL-1", ["pcs", 1, 10000], ["dus", 12, 110000])));
    expect(galat(await impor([B("HL-1", { f: "dus" })], S("HL-1", ["dus", 1, 110000, YA])))).toEqual(["Barang:2:F:BARIS_TIDAK_VALID"]);
    const pcs = await satuan("HL-1", "pcs");
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: pcs.barang_id }, satuan: [{ id: pcs.id, satuan: "pcs", isi: "1", aktif: false }] });
    expect(galat(await impor([B("HL-1", { f: "dus" })], S("HL-1", ["dus", 1, 110000, YA])))).toEqual(["Barang:2:F:BARIS_TIDAK_VALID"]);
    expect(await kini("HL-1")).toEqual(["pcs", "dus 12 @110000", "pcs 1 @10000"]);
    // with its row the correction loads, and the unit stays switched off
    expect((await impor([B("HL-1", { f: "dus" })], S("HL-1", ["dus", 1, 110000, YA], ["pcs", "0,25", 10000, YA]))).kode).toBe("OK");
    expect(await satuan("HL-1", "pcs")).toMatchObject({ isi: "0.250", aktif: false });
  });

  it("an item whose base unit stays still takes a file without some stored unit (noted, not changed)", async () => {
    await aksiOk(k, PEMILIK, CV, "impor_barang", muatan([B("HL-2", { f: "pcs" })], S("HL-2", ["pcs", 1, 10000], ["dus", 12, 110000])));
    for (const f of ["PCS", null]) {
      const j = await impor([B("HL-2", { f })], S("HL-2", ["pcs", 1, 10000]));
      expect([j.kode, (j.data.laporan as { peringatan: unknown[] }).peringatan]).toEqual(["OK",
        [{ lembar: "Satuan & Harga", baris: 2, pesan: 'Satuan "dus" barang HL-2 tidak ada di berkas; tidak diubah' }]]);
    }
    expect(await kini("HL-2")).toEqual(["pcs", "dus 12 @110000", "pcs 1 @10000"]);
  });
});

// [rev 3.56] kM-5: what is stored of another store's item is not read for the answer.
describe("impor_barang: an item of a store the caller does not own", () => {
  const PEMILIK_CV = "uid-pemilik-cv-impor-isi";
  const S = (isi: number, d: unknown = 110000) => [{ baris: 3, a: "TK-LAIN", b: "dus", c: isi, d }];
  beforeAll(async () => {
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: PEMILIK_CV, nama: "Pemilik CV Uji" }, { jalur: "T" });
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: PEMILIK_CV, peran: "pemilik" });
    await aksiOk(k, PEMILIK, TOKO2, "impor_barang", muatan([B("TK-LAIN", { e: "Toko kedua", f: "pcs" })],
      [{ baris: 2, a: "TK-LAIN", b: "pcs", c: 1, d: 10000 }, { baris: 3, a: "TK-LAIN", b: "dus", c: 37, d: 350000 }]));
    await isiStok(k, TOKO2, (await satuan("TK-LAIN", "dus")).barang_id, "74", 7000);
    await aksiOk(k, PEMILIK, CV, "impor_barang", muatan([B("TK-KEMBAR", { f: "pcs", o: "TK-LAIN" })], [{ baris: 2, a: "TK-KEMBAR", b: "pcs", c: 1, d: 11000 }]));
  }, 60_000);
  const oleh = (uid: string, barang: Baris[], sh: Baris[]) => aksi(k, uid, CV, "impor_barang", muatan(barang, sh));

  it("a pemilik of the CV only gets the refusal of the store and nothing else about the item: no Isi, base unit, price or stock", async () => {
    const j = await oleh(PEMILIK_CV, [B("TK-LAIN", { f: "pcs" })], S(1));
    expect([j.kode, galat(j)]).toEqual(["IMPOR_ADA_GALAT", ["Barang:2:E:TOKO_TIDAK_BOLEH_BERUBAH"]]);
    // (only the parts that could say anything about the item: the request key and ref_galat are random and may hold "37" by chance)
    expect(JSON.stringify([j.pesan, j.data, j.rincian, j.peringatan])).not.toContain("37");
    for (const [ket, brg, sh] of [
      ["no price in the file", B("TK-LAIN", { f: "pcs" }), S(1, null)],
      ["another base unit, and the item has stock", B("TK-LAIN", { f: "pak" }), S(1)],
      ["no base unit in the file: the row of the stored one", B("TK-LAIN", { f: null }), [{ baris: 3, a: "TK-LAIN", b: "pcs", c: 5, d: 1000 }]],
      ["another Boleh dijual pecahan, and the item has a twin", B("TK-LAIN", { f: "pcs", m: "Ya" }), S(37)],
      ["the base unit named is a stored unit with another Isi", B("TK-LAIN", { f: "dus" }), []],
    ] as const) {
      expect([ket, galat(await oleh(PEMILIK_CV, [brg], [...sh]))]).toEqual([ket, ["Barang:2:E:TOKO_TIDAK_BOLEH_BERUBAH"]]);
    }
    expect(galat(await oleh(PEMILIK_CV, [B("TK-LAIN", { e: null, f: "pcs" })], S(1)))).toEqual(["Barang:2:E:PERAN_TIDAK_BOLEH"]);
    expect(galat(await oleh(PEMILIK_CV, [B("TK-LAIN", { e: "Toko kedua", f: "dus" })], S(1)))).toEqual(["Barang:2:E:PERAN_TIDAK_BOLEH"]);
    expect(galat(await oleh(PEMILIK_CV, [], S(1)))).toEqual(["Satuan & Harga:3:A:PERAN_TIDAK_BOLEH"]);
  });

  it("a pemilik of both stores sees the Isi only once the store of the row is right", async () => {
    expect(galat(await oleh(PEMILIK, [B("TK-LAIN", { f: "pcs" })], S(1, null)))).toEqual(["Barang:2:E:TOKO_TIDAK_BOLEH_BERUBAH"]);
    const j = await oleh(PEMILIK, [B("TK-LAIN", { e: "Toko kedua", f: "pcs" })], S(1, null));
    expect(galat(j)).toEqual(["Satuan & Harga:3:C:ISI_SATUAN_BERUBAH"]);
    expect(JSON.stringify(j.rincian)).toContain("tersimpan 37, di berkas 1");
  });
});
