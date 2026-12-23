// Barang (spec 2.3.7-2.3.10, 4.5): simpan_barang and ubah_harga.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, W1, aksi, aksiOk, hitungBaris, isiUji } from "./isi-uji.ts";
import { isiStok } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("barang");
  k = db.klien;
});
afterAll(async () => {
  await db?.tutup();
});

const baru = (kode: string, lain: Record<string, unknown> = {}, satuan: unknown[] = [{ id: null, satuan: "Lembar", isi: "1" }]) => ({
  versi: 1, barang: { id: null, kode, nama: `Barang ${kode}`, kategori: "Uji", satuan_dasar: "Lembar", ...lain }, satuan,
});

describe("simpan_barang", () => {
  it("creates an item of the envelope store with its units (lower case), defaults and audit rows", async () => {
    const j = await aksiOk(k, PEMILIK, CV, "simpan_barang", baru("SB-1", { tebal_mm: "12,5", volume_m3: 0.03 },
      [{ id: null, satuan: " Lembar ", isi: "1" }, { id: null, satuan: "IKAT", isi: "12.5", kode_satuan_djp: "UM.0021" }]));
    expect(j.data.barang).toMatchObject({ toko_id: CV, kode: "SB-1", kode_kunci: "sb-1", satuan_dasar: "lembar",
      tebal_mm: "12.50", volume_m3: "0.03000", qty_pecahan_boleh: false, aktif: true });
    expect(j.data.satuan.map((s: { satuan: string; isi: string; urutan: number }) => [s.satuan, s.isi, s.urutan]))
      .toEqual([["lembar", "1.000", 1], ["ikat", "12.500", 2]]);
    expect(j.data.kode_toqoo_dipindah).toEqual([]);
    expect(await hitungBaris(k, "log_audit", "tabel IN ('barang', 'satuan_jual') AND permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $1)", [j.kunci])).toBe(3);
  });
  it("qty_pecahan_boleh: absent on a meter item -> true; on another -> false; sent -> kept", async () => {
    const m = await aksiOk(k, PEMILIK, CV, "simpan_barang", baru("SB-M", { satuan_dasar: "Meter" }, [{ satuan: "meter", isi: "1" }]));
    expect(m.data.barang.qty_pecahan_boleh).toBe(true);
    const m2 = await aksiOk(k, PEMILIK, CV, "simpan_barang", baru("SB-M2", { satuan_dasar: "meter", qty_pecahan_boleh: false },
      [{ satuan: "meter", isi: "1" }]));
    expect(m2.data.barang.qty_pecahan_boleh).toBe(false);
    // an edit without the key keeps the stored value
    const e = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: m2.data.barang.id, nama: "Kabel Uji Ganti" } });
    expect(e.data.barang).toMatchObject({ qty_pecahan_boleh: false, nama: "Kabel Uji Ganti" });
  });
  it("edits by key presence, keeps the code, adds a unit, changes isi of a unit", async () => {
    const j = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip, kategori: "Kayu Lapis", ukuran_lembar: "122x244" },
      satuan: [{ id: SJ.trip_ikat, satuan: "ikat", isi: "8" }, { id: null, satuan: "palet", isi: "200" }] });
    expect(j.data.barang).toMatchObject({ kode: "UJI-TRP9", kategori: "Kayu Lapis", ukuran_lembar: "122x244", tebal_mm: "9.00" });
    expect(j.data.satuan.map((s: { satuan: string; isi: string }) => `${s.satuan}=${s.isi}`)).toEqual(["lembar=1.000", "ikat=8.000", "palet=200.000"]);
    // the same call again changes nothing
    const n = await hitungBaris(k, "log_audit");
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip, kategori: "Kayu Lapis", ukuran_lembar: "122x244" },
      satuan: [{ id: SJ.trip_ikat, satuan: "ikat", isi: "8" }, { id: null, satuan: "palet", isi: "200" }] });
    expect(await hitungBaris(k, "log_audit")).toBe(n);
  });
  it.each([
    ["a code already used (without case)", baru("uji-trp9"), "KODE_SUDAH_DIPAKAI"],
    ["a code with a space", baru("SB X"), "MUATAN_TIDAK_VALID"],
    ["a new item without a unit", baru("SB-2", {}, []), "MUATAN_TIDAK_VALID"],
    ["the base unit with isi 2", baru("SB-3", {}, [{ satuan: "lembar", isi: "2" }]), "SATUAN_DASAR_WAJIB_ISI_1"],
    ["isi 0", baru("SB-4", {}, [{ satuan: "lembar", isi: "1" }, { satuan: "ikat", isi: "0" }]), "MUATAN_TIDAK_VALID"],
    ["a unit twice", baru("SB-5", {}, [{ satuan: "lembar", isi: "1" }, { satuan: "LEMBAR", isi: "1" }]), "MUATAN_TIDAK_VALID"],
    ["an unknown supplier", baru("SB-6", { supplier_utama_id: "00000000-0000-4000-8000-0000000000ee" }), "SUPPLIER_TIDAK_DITEMUKAN"],
    ["a Toqoo ID twice in the list", { ...baru("SB-7"), kode_toqoo: ["TQ-A", "tq-a"] }, "KODE_TOQOO_GANDA"],
    ["volume 0", baru("SB-8", { volume_m3: 0 }), "MUATAN_TIDAK_VALID"],
    ["tebal with 3 decimals", baru("SB-9", { tebal_mm: "1.234" }), "MUATAN_TIDAK_VALID"],
    ["a code with a no-break space", baru("SB\u00a0X"), "MUATAN_TIDAK_VALID"],
    ["a code with a zero-width space", baru("SB\u200bX"), "MUATAN_TIDAK_VALID"],
    ["isi as a JSON number (1.6: quantities are strings)", baru("SB-10", {}, [{ satuan: "lembar", isi: 1 }]), "MUATAN_TIDAK_VALID"],
    ["isi with a decimal comma", baru("SB-11", {}, [{ satuan: "lembar", isi: "1" }, { satuan: "ikat", isi: "2,5" }]), "MUATAN_TIDAK_VALID"],
    ["stok_minimum as a JSON number", baru("SB-12", { stok_minimum: 5 }), "MUATAN_TIDAK_VALID"],
    ["stok_minimum with a separator", baru("SB-13", { stok_minimum: "1.000" }), "MUATAN_TIDAK_VALID"],
  ])("%s gives %s", async (_n, m, kode) => {
    expect((await aksi(k, PEMILIK, CV, "simpan_barang", m)).kode).toBe(kode);
  });
  // [rev 3.56] kM-2: the new base unit is written first, then the item's satuan_dasar, then the other units
  describe("a wrong base unit corrected in the form", () => {
    type U = { id: string; satuan: string; isi: string };
    const isian = (j: { data: { barang: { satuan_dasar: string }; satuan: U[] } }) =>
      [j.data.barang.satuan_dasar, ...j.data.satuan.map((s) => `${s.satuan} ${Number(s.isi)}`).sort()];
    const buat = async (kode: string, dasar: string, satuan: unknown[]) => {
      const j = await aksiOk(k, PEMILIK, CV, "simpan_barang", baru(kode, { satuan_dasar: dasar }, satuan));
      return { id: j.data.barang.id as string, u: Object.fromEntries(j.data.satuan.map((s: U) => [s.satuan, s.id])) as Record<string, string> };
    };
    it.each([["the base unit first", false], ["the base unit last", true]])("dus Isi 1 becomes a new unit pcs Isi 1 with dus Isi 12, %s", async (_ket, balik) => {
      const b = await buat(balik ? "SB-D1" : "SB-D2", "dus", [{ satuan: "dus", isi: "1" }]);
      const satuan = [{ id: null, satuan: "pcs", isi: "1" }, { id: b.u.dus, satuan: "dus", isi: "12" }];
      const j = await aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: b.id, satuan_dasar: "pcs" }, satuan: balik ? satuan.reverse() : satuan });
      expect([j.kode, j.rincian]).toEqual(["OK", null]);
      expect(isian(j)).toEqual(["pcs", "dus 12", "pcs 1"]);
      expect(await hitungBaris(k, "log_audit", "permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $1)", [j.kunci])).toBe(3);
    });
    it("the reverse: base pcs (pcs 1, dus 4) becomes base dus (dus 1, pcs 0.25)", async () => {
      const b = await buat("SB-D3", "pcs", [{ satuan: "pcs", isi: "1" }, { satuan: "dus", isi: "4" }]);
      // a stored unit that becomes the base and keeps another Isi is still refused
      expect((await aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: b.id, satuan_dasar: "dus" }, satuan: [] })).kode).toBe("SATUAN_DASAR_WAJIB_ISI_1");
      const j = await aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: b.id, satuan_dasar: "dus" },
        satuan: [{ id: b.u.pcs, satuan: "pcs", isi: "0.25" }, { id: b.u.dus, satuan: "dus", isi: "1" }] });
      expect([j.kode, j.rincian]).toEqual(["OK", null]);
      expect(isian(j)).toEqual(["dus", "dus 1", "pcs 0.25"]);
    });
    it("an item with a stock movement keeps its base unit (SATUAN_DASAR_TERKUNCI); nothing is written", async () => {
      const b = await buat("SB-D4", "dus", [{ satuan: "dus", isi: "1" }]);
      await isiStok(k, CV, b.id, "10", 7000);
      const n = await hitungBaris(k, "log_audit");
      expect(await aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: b.id, satuan_dasar: "pcs" },
        satuan: [{ id: null, satuan: "pcs", isi: "1" }, { id: b.u.dus, satuan: "dus", isi: "12" }] })).toMatchObject({ kode: "SATUAN_DASAR_TERKUNCI" });
      expect(await hitungBaris(k, "log_audit")).toBe(n);
      expect(await hitungBaris(k, "satuan_jual", "barang_id = $1", [b.id])).toBe(1);
    });
  });
  it("an unknown id is BARANG_TIDAK_DITEMUKAN; an item of the other store BARANG_TOKO_LAIN; a changed code MUATAN_TIDAK_VALID", async () => {
    expect((await aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: "00000000-0000-4000-8000-0000000000ef" } })).kode)
      .toBe("BARANG_TIDAK_DITEMUKAN");
    expect((await aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.cat, nama: "X" } })).kode).toBe("BARANG_TOKO_LAIN");
    expect((await aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip, kode: "LAIN" } })).kode).toBe("MUATAN_TIDAK_VALID");
  });
  it("a Toqoo ID of another item is moved; both items get diubah_pada = ctx.waktu", async () => {
    const j = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.kabel }, kode_toqoo: ["tq-uji-001", "TQ-UJI-002"] },
      { waktu: W1 });
    expect(j.data.kode_toqoo_dipindah).toEqual([expect.objectContaining({ kode_toqoo: "tq-uji-001", dari_barang: "UJI-TRP9" })]);
    const r = await k.query("SELECT kode, diubah_pada FROM barang WHERE id IN ($1, $2) ORDER BY kode", [BRG.kabel, BRG.trip]);
    expect(r.rows.map((x) => x.diubah_pada.toISOString())).toEqual([W1, W1]);
    expect((await k.query("SELECT barang_id FROM barang_toqoo WHERE kode_kunci = 'tq-uji-001'")).rows[0].barang_id).toBe(BRG.kabel);
    // sending the same list again moves nothing
    expect((await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.kabel }, kode_toqoo: ["TQ-UJI-001"] }))
      .data.kode_toqoo_dipindah).toEqual([]);
  });
  it("stok_minimum as a digit string is stored", async () => {
    expect((await aksiOk(k, PEMILIK, CV, "simpan_barang", baru("SB-14", { stok_minimum: "5" }))).data.barang.stok_minimum).toBe("5.000");
  });
  it("a Toqoo ID on another store's item moves only for a pemilik of both stores (else BARANG_TOKO_LAIN)", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: BRG.cat }, kode_toqoo: ["TQ-T2-CAT"] });
    const sebelum = (await k.query("SELECT diubah_pada, diubah_oleh FROM barang WHERE id = $1", [BRG.cat])).rows[0];
    // SENIOR is made pemilik of the CV only (no membership of TOKO2)
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "pemilik" });
    try {
      const j = await aksi(k, SENIOR, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip }, kode_toqoo: ["tq-t2-cat"] }, { waktu: W1 });
      expect(j).toMatchObject({ kode: "BARANG_TOKO_LAIN", rincian: { kode_toqoo: "tq-t2-cat" } });
      expect(JSON.stringify(j)).not.toContain("UJI-CAT");
      expect((await k.query("SELECT barang_id FROM barang_toqoo WHERE kode_kunci = 'tq-t2-cat'")).rows[0].barang_id).toBe(BRG.cat);
      expect((await k.query("SELECT diubah_pada, diubah_oleh FROM barang WHERE id = $1", [BRG.cat])).rows[0]).toEqual(sebelum);
    } finally {
      await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: SENIOR, peran: "kasir_senior" });
    }
    // the owner of both stores may move it
    const p = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip }, kode_toqoo: ["TQ-T2-CAT"] });
    expect(p.data.kode_toqoo_dipindah).toEqual([expect.objectContaining({ kode_toqoo: "TQ-T2-CAT", dari_barang: "UJI-CAT" })]);
  });
  it("a Toqoo ID wrapped in a tab or U+00A0 still pre-locks its item's store first, in ascending order (no TOKO2-then-CV lock)", async () => {
    // TQ-T2-CAT is on a CV item now (moved by the test above); the call is on TOKO2 with the ID tab-wrapped
    const r = await k.query("SELECT _toko_toqoo($1::text[]) AS t", [["\tTQ-T2-CAT\n", "\u00a0tq-t2-cat "]]);
    expect(r.rows[0].t).toEqual([CV]);
    const tahan = await db.bukaLagi();
    const lihat = await db.bukaLagi();
    try {
      await tahan.query("BEGIN");
      await tahan.query("SELECT pg_advisory_xact_lock(7102, hashtext($1))", [CV]);
      const j = aksi(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: BRG.cat }, kode_toqoo: ["\tTQ-T2-CAT"] });
      await new Promise((res) => setTimeout(res, 400));
      // the call waits on the CV's lock and has not taken TOKO2's yet (the CV comes first)
      expect((await lihat.query("SELECT pg_try_advisory_lock(7102, hashtext($1)) AS ok", [TOKO2])).rows[0].ok).toBe(true);
      await lihat.query("SELECT pg_advisory_unlock(7102, hashtext($1))", [TOKO2]);
      await tahan.query("COMMIT");
      expect((await j).data.kode_toqoo_dipindah).toEqual([expect.objectContaining({ kode_toqoo: "TQ-T2-CAT", dari_barang: "UJI-TRP9" })]);
    } finally {
      await tahan.end();
      await lihat.end();
    }
  });
  it("a kasir may not (PERAN_TIDAK_BOLEH)", async () => {
    expect((await aksi(k, KASIR, CV, "simpan_barang", baru("SB-K"))).kode).toBe("PERAN_TIDAK_BOLEH");
  });
});

describe("ubah_harga", () => {
  const kini = async (sj: string, tingkat: string) => (await k.query(
    "SELECT harga FROM harga WHERE satuan_jual_id = $1 AND tingkat = $2 ORDER BY dibuat_pada DESC LIMIT 1", [sj, tingkat])).rows[0]?.harga;
  it("adds a row only where the price differs; sumber layar", async () => {
    const n = await hitungBaris(k, "harga");
    const j = await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [
      { satuan_jual_id: SJ.trip_lembar, tingkat: "standar", harga: 125000 },
      { satuan_jual_id: SJ.trip_lembar, tingkat: "tukang", harga: 115000 }] }, { waktu: W1 });
    expect(j.data.harga).toHaveLength(1);
    expect(await hitungBaris(k, "harga")).toBe(n + 1);
    expect(await kini(SJ.trip_lembar, "standar")).toBe("125000");
    expect((await k.query("SELECT sumber FROM harga WHERE id = $1", [j.data.harga[0].id])).rows[0].sumber).toBe("layar");
  });
  it("a tier price set to null withdraws it; standar null is HARGA_STANDAR_WAJIB", async () => {
    await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: SJ.trip_ikat, tingkat: "langganan", harga: null }] });
    expect(await kini(SJ.trip_ikat, "langganan")).toBeNull();
    expect((await aksi(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: SJ.trip_ikat, tingkat: "standar", harga: null }] })).kode)
      .toBe("HARGA_STANDAR_WAJIB");
  });
  it("a unit without any standar price cannot get only a tier price", async () => {
    const b = await aksiOk(k, PEMILIK, CV, "simpan_barang", baru("SB-H"));
    const sj = b.data.satuan[0].id;
    expect((await aksi(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: sj, tingkat: "tukang", harga: 5000 }] })).kode)
      .toBe("HARGA_STANDAR_WAJIB");
    expect((await aksi(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: sj, tingkat: "tukang", harga: 5000 },
      { satuan_jual_id: sj, tingkat: "standar", harga: 5500 }] })).ok).toBe(true);
  });
  it.each([
    ["a unit of the other store", () => [{ satuan_jual_id: SJ.cat_kaleng, tingkat: "standar", harga: 1 }], "SATUAN_TIDAK_VALID"],
    ["an unknown unit", () => [{ satuan_jual_id: "00000000-0000-4000-8000-0000000000aa", tingkat: "standar", harga: 1 }], "SATUAN_TIDAK_VALID"],
    ["a pair twice", () => [{ satuan_jual_id: SJ.kabel_meter, tingkat: "standar", harga: 1 }, { satuan_jual_id: SJ.kabel_meter, tingkat: "standar", harga: 2 }], "MUATAN_TIDAK_VALID"],
    ["a negative price", () => [{ satuan_jual_id: SJ.kabel_meter, tingkat: "standar", harga: -1 }], "MUATAN_TIDAK_VALID"],
    ["a fractional price", () => [{ satuan_jual_id: SJ.kabel_meter, tingkat: "standar", harga: 1.5 }], "MUATAN_TIDAK_VALID"],
    ["an unknown tier", () => [{ satuan_jual_id: SJ.kabel_meter, tingkat: "grosir", harga: 1 }], "MUATAN_TIDAK_VALID"],
    ["no harga key", () => [{ satuan_jual_id: SJ.kabel_meter, tingkat: "standar" }], "MUATAN_TIDAK_VALID"],
    ["an empty list", () => [], "MUATAN_TIDAK_VALID"],
  ])("%s gives %s", async (_n, daftar, kode) => {
    expect((await aksi(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: daftar() })).kode).toBe(kode);
  });
  it("TOKO2's units on TOKO2", async () => {
    expect((await aksi(k, PEMILIK, TOKO2, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: SJ.cat_kaleng, tingkat: "standar", harga: 260000 }] })).ok)
      .toBe(true);
  });
});
