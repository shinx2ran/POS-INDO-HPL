// packages/kontrak against the database (spec 1.6, 10.2 kontrak.test.ts): PESAN_KODE = pesan_kode(),
// PERAN_AKSI = _peran_boleh(), JALUR_AKSI = _jalur_boleh(), and the zod schemas accept the payloads the
// routines accepted (every ok request of the seeded world and of a few extra calls), the Umum id included.
import { randomBytes } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AKSI, AKSI_RUTE_C, type DataSimpanNota, type DataTerimaPembayaranTempo, Id, JALUR_AKSI, KODE_POLA, MUATAN, PERAN_AKSI, PESAN_KODE,
  kwitansiDariBaca, kwitansiUntukCetak, normalUuid, notaUntukCetak, permintaanRuteC, qtyTampil, rupiah } from "../../packages/kontrak/src/index.ts";
import { simpanNota } from "./jual-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SJ, UMUM, aksi, aksiOk, isiUji } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
let notaTunai: DataSimpanNota;
let bayarTempo: DataTerimaPembayaranTempo;
beforeAll(async () => {
  db = await isiUji("kontrak");
  k = db.klien;
  // a few more accepted payloads, of the shapes the screens send
  await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, telepon: "021", alamat: null, tempo_aktif: true });
  await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip, tebal_mm: "9,5", stok_minimum: "3" },
    satuan: [{ id: SJ.trip_ikat, satuan: "ikat", isi: "10" }], kode_toqoo: ["TQ-K-1"] });
  await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, limit_tempo: null, lama_tempo_hari: null });
  await aksiOk(k, PEMILIK, CV, "impor_barang", { versi: 1, batch_impor: "k", barang: [{ baris: 2, a: "K-1", b: "Barang K", d: "Uji", e: "CV", f: "lembar", g: 3 }],
    satuan_harga: [{ baris: 2, a: "K-1", b: "lembar", c: 1, d: 1000 }], toqoo: [{ baris: 2, kode_toqoo: "TQ-K-1", nama_toqoo: "x" }] });
  await aksiOk(k, PEMILIK, CV, "impor_pelanggan", { versi: 1, batch_impor: "p", pelanggan: [{ baris: 2, s: "KP-1", a: "Pelanggan K", d: "Tukang", e: "Badan", j: "Tukang" },
    { baris: 3, s: "KP-2", a: "Pelanggan T", d: "Tukang", e: "Badan", u: "Cek" }] });
  const sesi = await aksiOk(k, PEMILIK, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000, catatan: null });
  // the selling actions, at the real clock (the CV sells from 2026-12-01)
  const a = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "2" },
    { barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "1.5" }], ongkir: 20000, uang_diterima: 500000, minta_cetak: true, perangkat: "K1" });
  expect(a.ok, JSON.stringify(a)).toBe(true);
  notaTunai = a.data as DataSimpanNota;
  await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, tempo_boleh: true, limit_tempo: 5000000, lama_tempo_hari: 30 });
  const t = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, bayar: "tempo",
    baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }] });
  expect(t.ok, JSON.stringify(t)).toBe(true);
  bayarTempo = (await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: t.data.nota.id, metode: "tunai", jumlah: 50000,
    uang_diterima: 100000, referensi: null, minta_cetak: true, salinan: 1, perangkat: "K1" })).data as DataTerimaPembayaranTempo;
  await aksiOk(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jumlah: 10000, catatan: "Uang kembalian titipan" });
  await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 15000, catatan: "Beli air minum" });
  await aksiOk(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "prive", tempat: "rekening", jumlah: 15000, catatan: "Ambil pribadi" });
  await aksiOk(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 100000, referensi: "SB-1", catatan: null });
  const c = await aksiOk(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: notaTunai.nota.id, salinan: 1, perangkat: "K1" });
  await aksiOk(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "daftar_harga", salinan: null, perangkat: null });
  await aksiOk(k, KASIR, CV, "tandai_cetak", { versi: 1, antrian_cetak_id: c.data.antrian_cetak.id, status: "dicetak" });
  await aksiOk(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: sesi.data.sesi_kas.id, uang_dihitung: 700000, catatan: null,
    minta_cetak: true, perangkat: "K1" });
  await aksiOk(k, PEMILIK, CV, "catat_coba_pin", { versi: 1, berhasil: true, tujuan_uid: PEMILIK }, { jalur: "S" });
  // held notas, approvals, a Koreksi with nothing to settle and a Batalkan refunded by transfer
  const h = await aksiOk(k, KASIR, CV, "tahan_nota", { versi: 1, nama_tahan: "Pak Uji", keranjang: { baris: [{ qty: "1" }] } });
  await aksiOk(k, KASIR, CV, "lanjutkan_nota_ditahan", { versi: 1, nota_ditahan_id: h.data.nota_ditahan.id, status: "dibuang" });
  const setuju = async (jenis: string, nota: string, rincian: Record<string, unknown> | null) => {
    const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: nota, alasan: "Uji kontrak", rincian });
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: m.data.permintaan_persetujuan.id, keputusan: "disetujui",
      cara: "pin_di_kasir", catatan: null }, { jalur: "S" });
    return m.data.permintaan_persetujuan.id as string;
  };
  const sama = notaTunai.nota;
  const pengganti = { jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: sama.baris.filter((b) => b.barang_id).map((b) => ({ barang_id: b.barang_id, satuan_jual_id: b.satuan_jual_id, qty: b.qty, harga_manual: null })),
    diskon_nota: null, ongkir: sama.ongkir, persetujuan_ongkir_id: null, persetujuan_tempo_id: null, komisi: null,
    total_tampil: sama.total, minta_cetak: false, salinan: null, perangkat: null, catatan: null };
  await aksiOk(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: sama.id, alasan: "Uji kontrak", selisih: null, pengganti,
    persetujuan_id: await setuju("koreksi", sama.id, { pengganti: { total_tampil: sama.total } }) });
  await aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: t.data.nota.id, alasan: "Uji kontrak",
    persetujuan_id: await setuju("batalkan", t.data.nota.id, null), pengembalian: { metode: "transfer", referensi: "TRF-K" } });
});
afterAll(async () => {
  await db?.tutup();
});

describe("the matrices", () => {
  it("AKSI is the SQL catalogue, in both directions", async () => {
    const r = await k.query("SELECT aksi FROM _matriks_aksi() ORDER BY 1");
    expect(r.rows.map((x) => x.aksi)).toEqual([...AKSI].sort());
  });
  it.each(AKSI.map((a) => [a]))("%s: PERAN_AKSI = _peran_boleh, JALUR_AKSI = _jalur_boleh", async (a) => {
    const r = await k.query("SELECT _peran_boleh($1) AS p, _jalur_boleh($1) AS j", [a]);
    expect([...r.rows[0].p].sort()).toEqual([...PERAN_AKSI[a]].sort());
    expect([...r.rows[0].j].sort()).toEqual([...JALUR_AKSI[a]].sort());
  });
  it("AKSI_RUTE_C is every action with jalur C", () => {
    expect([...AKSI_RUTE_C].sort()).toEqual(AKSI.filter((a) => JALUR_AKSI[a].includes("C")).sort());
    expect(AKSI_RUTE_C).not.toContain("simpan_pengguna");
    expect(AKSI_RUTE_C).toContain("simpan_nota");
  });
  it("PESAN_KODE = pesan_kode() for every code", async () => {
    const kode = Object.keys(PESAN_KODE);
    const r = await k.query("SELECT k, pesan_kode(k) AS p FROM unnest($1::text[]) k", [kode]);
    for (const x of r.rows) expect([x.k, x.p]).toEqual([x.k, PESAN_KODE[x.k]]);
  });
});

describe("the zod schemas", () => {
  it("ids: the seeded Umum id passes, a 32-hex SQL Connect id is normalised, z.uuid's version bits are not required", () => {
    expect(Id.parse(UMUM)).toBe(UMUM);
    expect(Id.parse("0123456789ABCDEF0123456789ABCDEF")).toBe("01234567-89ab-cdef-0123-456789abcdef");
    expect(normalUuid(UMUM.replace(/-/g, ""))).toBe(UMUM);
    expect(Id.safeParse("bukan-uuid").success).toBe(false);
    const c = permintaanRuteC(AKSI_RUTE_C);
    expect(c.safeParse({ aksi: "simpan_pelanggan", toko: CV, kunci: UMUM, muatan: { versi: 1 } }).success).toBe(true);
    expect(c.safeParse({ aksi: "simpan_pengguna", toko: CV, kunci: UMUM, muatan: { versi: 1 } }).success).toBe(false);
  });
  it("accept every payload the routines accepted (permintaan_aksi hasil ok), secret stubs aside", async () => {
    const r = await k.query("SELECT aksi, muatan FROM permintaan_aksi WHERE hasil = 'ok' AND aksi <> 'simpan_pin' ORDER BY dibuat_pada");
    expect(r.rows.length).toBeGreaterThan(15);
    const ada = new Set(r.rows.map((x) => x.aksi));
    for (const a of ["simpan_nota", "tutup_sesi_kas", "catat_kas_masuk", "catat_kas_keluar", "setor_bank", "terima_pembayaran_tempo",
      "minta_cetak", "tandai_cetak", "tahan_nota", "lanjutkan_nota_ditahan", "minta_persetujuan", "putuskan_persetujuan", "koreksi_nota",
      "batalkan_nota"]) expect(ada, a).toContain(a);
    const ditolak: string[] = [];
    for (const x of r.rows) {
      const skema = MUATAN[x.aksi as keyof typeof MUATAN];
      expect(skema, x.aksi).toBeDefined();
      const h = skema!.safeParse(x.muatan);
      if (!h.success) ditolak.push(`${x.aksi}: ${JSON.stringify(x.muatan)} ${h.error.message}`);
    }
    expect(ditolak).toEqual([]);
  });
  it("refuse what the readers refuse in the same way: a satuan_harga key g, a quantity as a number, a Toqoo row past 1,000,000", () => {
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", satuan_harga: [{ baris: 2, a: "X", g: "1" }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", satuan_harga: [{ baris: 2, a: "X", g: null }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", toqoo: [{ baris: 1_000_001, kode_toqoo: "X" }] }).success).toBe(false);
    const barang = (b: Record<string, unknown>, isi: unknown = "1") =>
      MUATAN.simpan_barang!.safeParse({ versi: 1, barang: { id: null, ...b }, satuan: [{ satuan: "lembar", isi }] }).success;
    expect(barang({}, 1)).toBe(false);
    expect(barang({}, "2,5")).toBe(false);
    expect(barang({ stok_minimum: 5 })).toBe(false);
    expect(barang({ stok_minimum: "5" })).toBe(true);
    expect(MUATAN.catat_coba_pin!.safeParse({ versi: 1, berhasil: true, tujuan_uid: null }).success).toBe(false);
    expect(MUATAN.buka_sesi_kas!.safeParse({ versi: 2, modal_awal: 1 }).success).toBe(false);
    expect(MUATAN.simpan_pin!.safeParse({ versi: 1, pin_hash: "1234" }).success).toBe(false);
  });
  it("a quantity above 0 only, as _m_qty: isi '0' and '0.000' are refused by both", async () => {
    for (const isi of ["0", "0.000", "0.001"]) {
      const m = { versi: 1, barang: { id: null, kode: `KQ-${isi}`, nama: "Barang Q", kategori: "Uji", satuan_dasar: "lembar" },
        satuan: [{ satuan: "lembar", isi: "1" }, { satuan: "ikat", isi }] };
      const sql = await aksi(k, PEMILIK, CV, "simpan_barang", m);
      expect([isi, MUATAN.simpan_barang!.safeParse(m).success, sql.ok]).toEqual([isi, isi === "0.001", isi === "0.001"]);
      if (!sql.ok) expect(sql).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "satuan.isi" } });
    }
  });
  it("a uid holding ':' is refused by both (4.9: a link is never a user)", async () => {
    for (const [uid, boleh] of [["tautan:abc", false], ["TAUTAN:abc", false], ["a:b", false], ["uid-kontrak-ok", true]] as const) {
      const m = { versi: 1, uid, nama: "Uji Kontrak" };
      const sql = await aksi(k, PEMILIK, CV, "simpan_pengguna", m, { jalur: "S" });
      expect([uid, MUATAN.simpan_pengguna!.safeParse(m).success, sql.ok]).toEqual([uid, boleh, boleh]);
    }
  });
  it("a code is an allowlist, the same in zod (KODE_POLA, the form schemas) and SQL (_kode_sah), over every code point", async () => {
    // the code points SQL accepts as a one-character code, as ranges
    const r = await k.query(`SELECT array_agg(c ORDER BY c) AS c FROM generate_series(1, 1114111) c
      WHERE (c < 55296 OR c > 57343) AND _kode_sah(chr(c))`);
    const sql: number[] = r.rows[0].c;
    const zod: number[] = [];
    for (let c = 1; c <= 0x10ffff; c++) if ((c < 0xd800 || c > 0xdfff) && KODE_POLA.test(String.fromCodePoint(c))) zod.push(c);
    expect(sql.length).toBe(zod.length);
    expect(sql).toEqual(zod);
    // the review's examples and the old gaps: soft hyphen, bidi isolate, variation selector, U+200B, fillers, braille blank
    const aneh = ["PL\u00ad2", "PL\u20662", "PL\ufe0f2", "R2\u200bZ", "PL\u00a02", "PL\u31642", "PL\uffa02", "PL\u115f2", "PL\u034f2",
      "PL\u061c2", "PL\u180b2", "PL\u{1d173}2", "PL\u00852", "PL\u28002", "PL\u{e0020}2", "PL 2", "PL\t2"];
    const hasil = await k.query("SELECT x, _kode_sah(x) AS ok FROM unnest($1::text[]) x", [aneh]);
    expect(hasil.rows.filter((x) => x.ok)).toEqual([]);
    for (const a of aneh) {
      expect([a, MUATAN.simpan_pelanggan!.safeParse({ versi: 1, pelanggan: { id: null, kode: a } }).success]).toEqual([a, false]);
      expect([a, MUATAN.simpan_barang!.safeParse({ versi: 1, barang: { id: null, kode: a } }).success]).toEqual([a, false]);
    }
    // through the actions: refused by SQL as by zod; a code with spaces around it is trimmed by both
    expect(await aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PL\u00ad2", nama: "X",
      jenis: "tukang", orang_badan: "badan" } })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "pelanggan.kode" } });
    const sp = { versi: 1, pelanggan: { id: null, kode: "  KP-SPASI ", nama: "Pelanggan Spasi", jenis: "tukang", orang_badan: "badan" } };
    expect(MUATAN.simpan_pelanggan!.safeParse(sp).success).toBe(true);
    expect((await aksi(k, PEMILIK, CV, "simpan_pelanggan", sp)).data.pelanggan.kode).toBe("KP-SPASI");
    expect(KODE_POLA.test("UJI-É/ñ#9")).toBe(true);
    expect(KODE_POLA.test("A".repeat(21))).toBe(false);
  });
  it("ignore unknown keys as the SQL does (4.3), a Cek column; refuse the keys the SQL refuses (10.2): Pelanggan t, Satuan & Harga g", () => {
    const p = MUATAN.impor_pelanggan!.safeParse({ versi: 1, batch_impor: "b", pelanggan: [{ baris: 2, s: "X", u: "Cek" }] });
    expect(p.success).toBe(true);
    expect((p.data as { pelanggan: object[] }).pelanggan[0]).toEqual({ baris: 2, s: "X" });
    expect(MUATAN.impor_pelanggan!.safeParse({ versi: 1, batch_impor: "b", pelanggan: [{ baris: 2, s: "X", t: "x" }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", satuan_harga: [{ baris: 2, a: "X", g: 1 }] }).success).toBe(false);
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", barang: [{ baris: 2, a: "X", p: "OK" }] }).success).toBe(true);
    // [rev 3.28] O is Kembaran (decision 300): kept, a text cell
    expect(MUATAN.impor_barang!.safeParse({ versi: 1, batch_impor: "b", barang: [{ baris: 2, a: "X", o: "X-P" }] }).data).toMatchObject(
      { barang: [{ baris: 2, a: "X", o: "X-P" }] });
  });
  it("an unknown key holding an object or an array is ignored by both sides; a known cell holding one is refused by both", async () => {
    const plg = (lain: Record<string, unknown>, s = "KN-1") =>
      ({ versi: 1, batch_impor: "kn", pelanggan: [{ baris: 2, s, a: "Pelanggan KN", d: "Tukang", e: "Badan", ...lain }] });
    const brg = (lain: Record<string, unknown>, a = "KN-B1") => ({ versi: 1, batch_impor: "kn",
      barang: [{ baris: 2, a, b: "Barang KN", d: "Uji", e: "CV", f: "lembar", ...lain }], satuan_harga: [{ baris: 2, a, b: "lembar", c: "1", d: "1000" }] });
    for (const [aksiNama, m, boleh] of [
      ["impor_pelanggan", plg({ u: { x: 1 } }), true], ["impor_pelanggan", plg({ u: [1] }, "KN-2"), true],
      ["impor_barang", brg({ p: { cek: 1 } }), true], ["impor_barang", brg({ z: [1, 2] }, "KN-B2"), true],
      ["impor_pelanggan", plg({ b: { x: 1 } }, "KN-3"), false], ["impor_barang", brg({ g: [9] }, "KN-B3"), false],
      ["impor_pelanggan", plg({ t: { x: 1 } }, "KN-4"), false],
      // [rev 3.19] N is Merek now (Cek moves to O): an object in it is refused by both
      ["impor_barang", brg({ n: { x: 1 } }, "KN-B4"), false],
      // [rev 3.28] O is Kembaran now (Cek moves to P): an object in it is refused by both
      ["impor_barang", brg({ o: { x: 1 } }, "KN-B5"), false],
    ] as const) {
      const sql = await aksi(k, PEMILIK, CV, aksiNama, m);
      expect([aksiNama, JSON.stringify(m), MUATAN[aksiNama]!.safeParse(m).success, sql.ok]).toEqual([aksiNama, JSON.stringify(m), boleh, boleh]);
      if (!boleh) expect(sql.kode).toBe("MUATAN_TIDAK_VALID");
    }
    // a toqoo row's unknown key is ignored too
    const tq = { versi: 1, batch_impor: "kn", toqoo: [{ baris: 2, kode_toqoo: "TQ-K-1", nama_toqoo: "y", lain: { a: 1 } }] };
    expect([MUATAN.impor_barang!.safeParse(tq).success, (await aksi(k, PEMILIK, CV, "impor_barang", tq)).ok]).toEqual([true, true]);
  });
});

describe("the selling schemas refuse what the database refuses", () => {
  const nota = (o: Record<string, unknown> = {}, b: Record<string, unknown> = {}, p: Record<string, unknown> = {}) => MUATAN.simpan_nota!.safeParse({
    versi: 1, jenis_nota: "eceran", baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1", ...b }],
    pembayaran: [{ metode: "tunai", jumlah: 1000, uang_diterima: 1000, ...p }], total_tampil: 1000, ...o }).success;
  it("simpan_nota", () => {
    expect(nota()).toBe(true);
    expect(nota({ baris: [] })).toBe(false);
    expect(nota({ versi: 2 })).toBe(false);
    expect(nota({}, { qty: 1 })).toBe(false); // a quantity is a string
    expect(nota({}, { qty: "1.2345" })).toBe(false);
    expect(nota({}, { qty: "0" })).toBe(false);
    expect(nota({}, {}, { metode: "transfer", uang_diterima: 1000 })).toBe(false);
    expect(nota({}, {}, { metode: "tunai", referensi: "x" })).toBe(false);
    expect(nota({}, {}, { metode: "qris" })).toBe(false);
    expect(nota({ total_tampil: 1.5 })).toBe(false);
    expect(nota({ ongkir: 100_000_001 })).toBe(false);
    expect(nota({ jenis_nota: "faktur" })).toBe(false);
  });
  it("the cash, tempo and print actions", () => {
    expect(MUATAN.catat_kas_keluar!.safeParse({ versi: 1, jenis: "setor_bank", jumlah: 1, catatan: "x" }).success).toBe(false);
    expect(MUATAN.catat_kas_keluar!.safeParse({ versi: 1, jenis: "pembelian_tunai", tempat: "rekening", jumlah: 1, catatan: "x" }).success).toBe(false);
    expect(MUATAN.catat_kas_keluar!.safeParse({ versi: 1, jenis: "biaya", jumlah: 1, catatan: "x", retur_toqoo: true }).success).toBe(false);
    expect(MUATAN.catat_kas_keluar!.safeParse({ versi: 1, jenis: "kas_keluar_lain", jumlah: 1, catatan: "abc", utang_supplier_lama: true }).success).toBe(false);
    expect(MUATAN.catat_kas_masuk!.safeParse({ versi: 1, jumlah: 0, catatan: "x" }).success).toBe(false);
    expect(MUATAN.terima_pembayaran_tempo!.safeParse({ versi: 1, metode: "tunai", jumlah: 1 }).success).toBe(false);
    expect(MUATAN.terima_pembayaran_tempo!.safeParse({ versi: 1, nota_id: UMUM, piutang_awal_id: UMUM, metode: "tunai", jumlah: 1 }).success).toBe(false);
    expect(MUATAN.minta_cetak!.safeParse({ versi: 1, jenis_dokumen: "nota" }).success).toBe(false);
    expect(MUATAN.minta_cetak!.safeParse({ versi: 1, jenis_dokumen: "faktur", nota_id: UMUM }).success).toBe(false);
    expect(MUATAN.tandai_cetak!.safeParse({ versi: 1, antrian_cetak_id: UMUM, status: "menunggu" }).success).toBe(false);
    expect(MUATAN.tutup_sesi_kas!.safeParse({ versi: 1, sesi_kas_id: UMUM, uang_dihitung: -1 }).success).toBe(false);
  });
});

describe("the L1 payloads read as the SQL readers read them (8.6, decision 325)", () => {
  /** zod and the SQL reader agree: zod accepts exactly when the routine does not refuse the payload as MUATAN_TIDAK_VALID */
  const sama = async (nama: "catat_kas_masuk" | "catat_kas_keluar" | "catat_uang_pemilik" | "simpan_pinjaman" | "simpan_aset_tetap", m: Record<string, unknown>, boleh: boolean) => {
    const sql = await aksi(k, PEMILIK, CV, nama, m);
    const sqlBaca = sql.ok || sql.kode !== "MUATAN_TIDAK_VALID";
    expect([nama, JSON.stringify(m), MUATAN[nama]!.safeParse(m).success, sqlBaca]).toEqual([nama, JSON.stringify(m), boleh, boleh]);
    return sql;
  };
  it("a JSON null is absent for every optional field of catat_kas_masuk and catat_kas_keluar", async () => {
    await sama("catat_kas_masuk", { versi: 1, jenis: null, jumlah: 1000, catatan: "Bunga", tempat: "rekening", sumber: null }, true);
    await sama("catat_kas_masuk", { versi: 1, jumlah: 1000, catatan: "Bunga", tempat: null, sumber: null }, true);
    await sama("catat_kas_keluar", { versi: 1, jenis: "biaya", tempat: "rekening", jumlah: 1000, catatan: "Uji", utang_supplier_lama: null, retur_toqoo: null, utang_lama: null,
      persetujuan_id: null }, true);
    await sama("catat_kas_keluar", { versi: 1, jenis: "biaya", tempat: null, jumlah: 1000, catatan: "Uji" }, true);
    // required fields stay required
    await sama("catat_kas_masuk", { versi: 1, jumlah: 1000, catatan: null, tempat: "rekening" }, false);
    await sama("catat_kas_keluar", { versi: 1, jenis: null, jumlah: 1000, catatan: "Uji" }, false);
  });
  it("the 5-character note of an utang_lama counts code points of the space-trimmed text", async () => {
    const lama = (catatan: string) => ({ versi: 1, jenis: "kas_keluar_lain", tempat: "rekening", jumlah: 1000, catatan, utang_lama: true });
    await sama("catat_kas_keluar", lama("\u{1F600}\u{1F600}\u{1F600}"), false);
    await sama("catat_kas_keluar", lama("  ab\u{1F600}  "), false);
    await sama("catat_kas_keluar", lama("\u{1F600}\u{1F600}\u{1F600}\u{1F600}\u{1F600}"), true);
    await sama("catat_kas_keluar", lama("  abcde  "), true);
  });
  it("masa is trimmed of spaces before the pattern test, and a blank masa is absent", async () => {
    const pajak = (masa: unknown) => ({ versi: 1, jenis: "setor_pajak", tempat: "rekening", jumlah: 1000, catatan: "Uji", jenis_pajak: "ppn", masa });
    await sama("catat_uang_pemilik", pajak(" 2027-01 "), true);
    await sama("catat_uang_pemilik", pajak("2027-13"), false);
    await sama("catat_uang_pemilik", pajak("   "), false);   // setor_pajak needs a masa
    await sama("catat_uang_pemilik", pajak(null), false);
    await sama("catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "rekening", jumlah: 1000, catatan: "Uji", masa: "   ", jenis_pajak: null, pinjaman_id: null }, true);
    await sama("catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "rekening", jumlah: 1000, catatan: "Uji", masa: "2027-01" }, false);
  });
  it("a JSON null is absent in an edit of a pinjaman and of an aset tetap", async () => {
    const p = await aksiOk(k, PEMILIK, CV, "simpan_pinjaman", { versi: 1, pinjaman: { id: null, pemberi: "Bank Kontrak", tanggal: "2026-06-01", saldo_awal: 1000 } });
    const pid = p.data.pinjaman.id as string;
    await sama("simpan_pinjaman", { versi: 1, pinjaman: { id: pid, pemberi: null, tanggal: null, saldo_awal: null, catatan: null, lunas: null } }, true);
    const t = await aksiOk(k, PEMILIK, CV, "simpan_aset_tetap", { versi: 1, aset_tetap: { id: null, nama: "Rak Kontrak", tanggal_perolehan: "2026-06-01", harga_perolehan: 1000000,
      kelompok_fiskal: "1", umur_komersial_bulan: 48, metode_fiskal: "garis_lurus" } });
    const tid = t.data.aset_tetap.id as string;
    await sama("simpan_aset_tetap", { versi: 1, aset_tetap: { id: tid, nama: null, tanggal_perolehan: null, harga_perolehan: null, kelompok_fiskal: null, umur_komersial_bulan: null,
      metode_fiskal: null, akumulasi_komersial_awal: null, akumulasi_fiskal_awal: null }, bayar: null }, true);
    // a value of the wrong type is still refused by both
    await sama("simpan_pinjaman", { versi: 1, pinjaman: { id: pid, lunas: "ya" } }, false);
  });
});

describe("the hold, approval, Koreksi and Batalkan schemas refuse what the database refuses", () => {
  const bentuk = ["MUATAN_TIDAK_VALID", "ALASAN_WAJIB", "PERSETUJUAN_BELUM_DIDUKUNG"];
  // the replacement cart; its ids are filled in when the test runs (BRG and SJ are set by beforeAll)
  const P = { jenis_nota: "eceran", baris: [{ barang_id: "BRG", satuan_jual_id: "SJ", qty: "1" }], total_tampil: 1000 };
  const isi = (m: unknown) => JSON.parse(JSON.stringify(m).replace('"BRG"', `"${BRG.trip}"`).replace('"SJ"', `"${SJ.trip_lembar}"`));
  it.each([
    ["tahan_nota", { versi: 1, nama_tahan: "Bu Uji", keranjang: {} }, true],
    ["tahan_nota", { versi: 1, nama_tahan: " ", keranjang: {} }, false],
    ["tahan_nota", { versi: 1, nama_tahan: "x".repeat(41), keranjang: {} }, false],
    ["tahan_nota", { versi: 1, nama_tahan: "Bu Uji", keranjang: [1] }, false],
    ["lanjutkan_nota_ditahan", { versi: 1, nota_ditahan_id: UMUM, status: "ditahan" }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "pajak_surut", alasan: "x", rincian: {} }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "koreksi", alasan: "x", rincian: { pengganti: { total_tampil: 1 } } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "koreksi", nota_id: UMUM, alasan: "x", rincian: {} }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: UMUM, alasan: " " }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "kas_keluar", nota_id: UMUM, alasan: "x", rincian: { jumlah: 1 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "kas_keluar", alasan: "x", rincian: { jumlah: 0 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "kas_keluar", alasan: "x", rincian: { jumlah: 5000 } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "diskon", alasan: "x", rincian: { jumlah: 5000 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "diskon", alasan: "x", rincian: { total_tampil: 50000, jumlah: 5000, kunci_perangkat: UMUM } }, true],
    // [rev 3.6] the figure each cart kind approves
    ["minta_persetujuan", { versi: 1, jenis_aksi: "diskon", alasan: "x", rincian: { total_tampil: 50000 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "ongkir", alasan: "x", rincian: { total_tampil: 50000 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "ongkir", alasan: "x", rincian: { total_tampil: 50000, ongkir: 600000, kunci_perangkat: UMUM } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "harga_manual", alasan: "x", rincian: { total_tampil: 50000, harga: 5 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "harga_manual", alasan: "x", rincian: { total_tampil: 50000, satuan_jual_id: UMUM } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "harga_manual", alasan: "x", rincian: { total_tampil: 50000, satuan_jual_id: UMUM, harga: 5, kunci_perangkat: UMUM } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "tingkat_murah", alasan: "x", rincian: { total_tampil: 50000, tingkat_harga: "grosir" } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "tingkat_murah", alasan: "x", rincian: { total_tampil: 50000, tingkat_harga: "tukang", kunci_perangkat: UMUM } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "tempo_lewat", alasan: "x", rincian: { total_tampil: 50000 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "tempo_lewat", alasan: "x", rincian: { total_tampil: 50000, pelanggan_id: UMUM, kunci_perangkat: UMUM } }, true],
    // [rev 3.7] the cart it is asked for: its save key (required), its customer (optional, a uuid)
    ["minta_persetujuan", { versi: 1, jenis_aksi: "diskon", alasan: "x", rincian: { total_tampil: 50000, jumlah: 5000, kunci_perangkat: "x" } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "tingkat_murah", alasan: "x", rincian: { total_tampil: 50000, tingkat_harga: "tukang", kunci_perangkat: UMUM, pelanggan_id: 5 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "ongkir", alasan: "x", rincian: { total_tampil: 50000, ongkir: 1, kunci_perangkat: UMUM, pelanggan_id: null } }, true],
    ["koreksi_nota", { versi: 1, nota_id: UMUM, alasan: "x", persetujuan_id: UMUM, pengganti: P, selisih: null }, true],
    ["koreksi_nota", { versi: 1, nota_id: UMUM, alasan: "x", persetujuan_id: UMUM, pengganti: { ...P, pembayaran: [] } }, false],
    ["koreksi_nota", { versi: 1, nota_id: UMUM, alasan: "x", pengganti: P }, false],
    ["koreksi_nota", { versi: 1, nota_id: UMUM, alasan: "x", persetujuan_id: UMUM, pengganti: P, selisih: { metode: "transfer", uang_diterima: 5 } }, false],
    ["koreksi_nota", { versi: 1, nota_id: UMUM, alasan: "x", persetujuan_id: UMUM, pengganti: P, selisih: { metode: "tunai", referensi: "x" } }, false],
    ["koreksi_nota", { versi: 1, nota_id: UMUM, alasan: "x", persetujuan_id: UMUM, pengganti: P, selisih: { metode: "qris" } }, false],
    ["batalkan_nota", { versi: 1, nota_id: UMUM, alasan: "x", persetujuan_id: UMUM, pengembalian: { metode: "tempo" } }, false],
    ["batalkan_nota", { versi: 1, nota_id: UMUM, alasan: "x", persetujuan_id: UMUM, pengembalian: { metode: "tunai", referensi: "x" } }, false],
    ["batalkan_nota", { versi: 1, nota_id: UMUM, alasan: "", persetujuan_id: UMUM }, false],
    ["batalkan_nota", { versi: 1, nota_id: UMUM, alasan: "x", persetujuan_id: UMUM, pengembalian: null }, true],
  ] as const)("%s %j: zod and the database agree", async (aksiNama, m0, boleh) => {
    const m = isi(m0);
    const sql = await aksi(k, KASIR, CV, aksiNama, m);
    expect([MUATAN[aksiNama]!.safeParse(m).success, !bentuk.includes(sql.kode)], `${sql.kode} ${JSON.stringify(sql.rincian)}`).toEqual([boleh, boleh]);
  });
  it("putuskan_persetujuan (jalur S)", async () => {
    for (const [m, boleh] of [[{ versi: 1, permintaan_id: UMUM, keputusan: "disetujui", cara: "pin_di_kasir" }, true],
      [{ versi: 1, permintaan_id: UMUM, keputusan: "tunda", cara: "pin_di_kasir" }, false],
      [{ versi: 1, permintaan_id: UMUM, keputusan: "ditolak", cara: "sms" }, false]] as const) {
      const sql = await aksi(k, PEMILIK, CV, "putuskan_persetujuan", m, { jalur: "S" });
      expect([MUATAN.putuskan_persetujuan!.safeParse(m).success, !bentuk.includes(sql.kode)], sql.kode).toEqual([boleh, boleh]);
    }
  });
});

describe("the Supplier and Pembelian schemas refuse what the database refuses (4.5, 4.6, 4.8)", () => {
  const bentuk = ["MUATAN_TIDAK_VALID", "ALASAN_WAJIB", "NPWP_TIDAK_VALID", "BARIS_KOSONG", "BARIS_TERLALU_BANYAK",
    "BAYAR_ALOKASI_TIDAK_SAMA", "VERSI_MUATAN_TIDAK_DIDUKUNG"];
  const B = { barang_id: "BRG", satuan_jual_id: "SJ", qty: "2", harga_satuan: 1000 };
  const P = { versi: 1, supplier_id: UMUM, nomor_nota: "INV-K-1", tanggal_nota: "2026-12-05", tanggal_terima: "2026-12-05",
    cara_bayar: "tempo", harga_termasuk_ppn: false, total_tampil: 2220, baris: [B] };
  const F = { nomor_faktur: "010.000-27.00000001", tanggal_faktur: "2026-12-05", dpp: 2000, ppn: 220 };
  const isi = (m: unknown) => JSON.parse(JSON.stringify(m).replaceAll('"BRG"', `"${BRG.trip}"`).replaceAll('"SJ"', `"${SJ.trip_lembar}"`));
  const pengganti = (({ versi: _v, ...r }) => r)(P);
  it.each([
    ["simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Kontrak Uji", npwp: "01.234.567.8-901.234", pkp: true } }, true],
    ["simpan_supplier", { versi: 1, supplier: { id: null, nama: " " } }, false],
    ["simpan_supplier", { versi: 1, supplier: { id: null } }, false],
    ["simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT X Uji", npwp: "12345" } }, false],
    ["simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Y Uji", pkp: "ya" } }, false],
    ["simpan_supplier", { versi: 1, supplier: { id: null, nama: "PT Z Uji", tempo_hari: 366 } }, false],
    ["simpan_supplier", { versi: 1, supplier: { id: UMUM, aktif: false } }, true],
    ["simpan_syarat_supplier", { versi: 1, supplier_id: UMUM, tempo_hari: 7 }, true],
    ["simpan_syarat_supplier", { versi: 1, supplier_id: UMUM }, false],
    ["impor_supplier", { versi: 1, batch_impor: "s", supplier: [{ baris: 2, a: "PT Impor Kontrak", c: "Ya", f: 30 }] }, true],
    ["impor_supplier", { versi: 1, batch_impor: "s", supplier: [{ baris: 2, a: "PT J", j: "x" }] }, false],
    ["impor_supplier", { versi: 1, batch_impor: "s", supplier: [{ baris: 0, a: "PT J" }] }, false],
    ["simpan_pembelian", P, true],
    ["simpan_pembelian", { ...P, faktur: F, supplier_pkp: null, kas_tunai: [], bayar: null }, true],
    ["simpan_pembelian", { ...P, baris: [] }, false],
    ["simpan_pembelian", { ...P, baris: [{ ...B, qty: 2 }] }, false],
    ["simpan_pembelian", { ...P, harga_termasuk_ppn: null }, false],
    ["simpan_pembelian", { ...P, cara_bayar: "transfer" }, false],
    ["simpan_pembelian", { ...P, faktur: { ...F, nomor_faktur: "12" } }, false],
    ["simpan_pembelian", { ...P, faktur: { ...F, dpp: undefined } }, false],
    ["simpan_pembelian", { ...P, bayar: { tempat: "laci", jumlah: 0 } }, false],
    ["simpan_pembelian", { ...P, kas_tunai: [{ mutasi_uang_id: UMUM }] }, false],
    ["catat_faktur_masukan", { versi: 1, pembelian_id: UMUM, jenis: "diterima", ...F }, true],
    ["catat_faktur_masukan", { versi: 1, pembelian_id: UMUM, jenis: "dibatalkan", alasan: "Faktur salah" }, true],
    ["catat_faktur_masukan", { versi: 1, pembelian_id: UMUM, pembagian_ongkir_id: UMUM, jenis: "dibatalkan" }, false],
    ["catat_faktur_masukan", { versi: 1, pembelian_id: UMUM, jenis: "diterima" }, false],
    ["catat_faktur_masukan", { versi: 1, pembelian_id: UMUM, jenis: "diterima", ...F, npwp_penjual: "1" }, false],
    ["koreksi_pembelian", { versi: 1, pembelian_id: UMUM, alasan: "Qty salah", persetujuan_id: UMUM, pengganti }, true],
    ["koreksi_pembelian", { versi: 1, pembelian_id: UMUM, alasan: "Qty salah", persetujuan_id: UMUM, pengganti: { ...pengganti, bayar: { tempat: "laci", jumlah: 5 } } }, false],
    ["koreksi_pembelian", { versi: 1, pembelian_id: UMUM, alasan: " ", persetujuan_id: UMUM, pengganti }, false],
    ["batalkan_pembelian", { versi: 1, pembelian_id: UMUM, alasan: "Salah", persetujuan_id: UMUM }, true],
    ["batalkan_pembelian", { versi: 1, pembelian_id: UMUM, alasan: "Salah" }, false],
    ["simpan_pembagian_ongkir", { versi: 1, supplier_id: UMUM, nomor_tagihan: "E-1", tanggal_tagihan: "2026-12-05", jumlah: 50000,
      cara_bayar: "tempo", pembelian_id: [UMUM] }, true],
    ["simpan_pembagian_ongkir", { versi: 1, supplier_id: UMUM, nomor_tagihan: "E-1", tanggal_tagihan: "2026-12-05", jumlah: 50000,
      cara_bayar: "tempo" }, false],
    ["simpan_pembagian_ongkir", { versi: 1, supplier_id: UMUM, nomor_tagihan: "E-1", tanggal_tagihan: "2026-12-05", jumlah: 50000,
      cara_bayar: "tempo", pembelian_id: [UMUM], baris_pembelian_id: [UMUM] }, false],
    ["simpan_pembagian_ongkir", { versi: 1, supplier_id: UMUM, nomor_tagihan: "E-1", tanggal_tagihan: "2026-12-05", jumlah: 50000,
      ppn_tertera: 60000, cara_bayar: "tempo", pembelian_id: [UMUM] }, false],
    ["simpan_pembagian_ongkir", { versi: 1, supplier_id: UMUM, nomor_tagihan: "E-1", tanggal_tagihan: "2026-12-05", jumlah: 50000,
      metode: "berat", cara_bayar: "tempo", pembelian_id: [UMUM] }, false],
    ["batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: UMUM, alasan: "Salah", persetujuan_id: UMUM }, true],
    ["kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: UMUM, pembelian_id: UMUM, jumlah: 5000 }, true],
    ["kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: UMUM, jumlah: 5000 }, false],
    ["kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: UMUM, pembelian_id: UMUM, pembagian_ongkir_id: UMUM, jumlah: 5000 }, false],
    ["bayar_supplier", { versi: 1, supplier_id: UMUM, tempat: "rekening", jumlah: 5000, alokasi: [{ pembelian_id: UMUM, jumlah: 5000 }] }, true],
    ["bayar_supplier", { versi: 1, supplier_id: UMUM, tempat: "rekening", jumlah: 5000, alokasi: [{ pembelian_id: UMUM, jumlah: 4000 }] }, false],
    ["bayar_supplier", { versi: 1, supplier_id: UMUM, tempat: "rekening", jumlah: 0 }, false],
    ["bayar_supplier", { versi: 1, supplier_id: UMUM, tempat: "laci", jumlah: 0,
      kredit: [{ dari: { pembelian_id: UMUM }, ke: { pembagian_ongkir_id: UMUM }, jumlah: 5 }] }, true],
    ["bayar_supplier", { versi: 1, supplier_id: UMUM, tempat: "rekening", jumlah: 10,
      alokasi: [{ pembelian_id: UMUM, jumlah: 5 }, { pembelian_id: UMUM, jumlah: 5 }] }, false],
    ["batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: UMUM, alasan: "Salah", persetujuan_id: UMUM }, true],
    ["batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: UMUM, alasan: "Salah", persetujuan_id: UMUM, tarik: [] }, false],
    ["putuskan_ppn_masukan", { versi: 1, pembelian_id: UMUM, jenis: "dikreditkan", alasan: "Konsultan" }, true],
    ["putuskan_ppn_masukan", { versi: 1, pembelian_id: UMUM, jenis: "pembalikan", alasan: "Konsultan" }, false],
    ["putuskan_ppn_masukan", { versi: 1, pembelian_id: UMUM, jenis: "dikreditkan" }, false],
    // [rev 3.8] the purchase approval kinds
    ["minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", alasan: "x", rujukan_id: UMUM, rincian: {} }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", alasan: "x", rincian: {} }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", alasan: "x", rujukan_id: UMUM, nota_id: UMUM, rincian: {} }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "koreksi_pembelian", alasan: "x", rujukan_id: UMUM, rincian: { pengganti: { total_tampil: 5 } } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "pembelian", alasan: "x", rincian: { total_tampil: 5 } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "pembelian", alasan: "x", rujukan_id: UMUM, rincian: { total_tampil: 5 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "bayar_supplier", alasan: "x", rincian: { total_tampil: 5 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "pembagian_ongkir", alasan: "x", rincian: { jumlah: 5 } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "pembagian_ongkir", alasan: "x", rincian: null }, false],
  ] as const)("%s %j: zod and the database agree", async (aksiNama, m0, boleh) => {
    const m = isi(m0);
    const sql = await aksi(k, PEMILIK, CV, aksiNama, m);
    expect([MUATAN[aksiNama]!.safeParse(m).success, !bentuk.includes(sql.kode)], `${sql.kode} ${JSON.stringify(sql.rincian)}`).toEqual([boleh, boleh]);
  });
});

describe("the paper nota, stock adjustment and opening load schemas refuse what the database refuses (4.5)", () => {
  const bentuk = ["MUATAN_TIDAK_VALID", "ALASAN_WAJIB", "VERSI_MUATAN_TIDAK_DIDUKUNG", "BARIS_KOSONG"];
  const isi = (m: unknown) => JSON.parse(JSON.stringify(m).replaceAll('"BRG"', `"${BRG.trip}"`).replaceAll('"SJ"', `"${SJ.trip_lembar}"`));
  const N = { jenis_nota: "eceran", baris: [{ barang_id: "BRG", satuan_jual_id: "SJ", qty: "1" }], pembayaran: [{ metode: "tunai", jumlah: 1000 }],
    total_tampil: 1000 };
  const K = { versi: 1, nomor_kertas: "0457", tanggal_kertas: "2026-12-02", persetujuan_id: UMUM, nota: N };
  const S = { versi: 1, barang_id: "BRG", arah: "tambah", qty: "2", alasan: "Rusak", persetujuan_id: UMUM };
  const H = "a".repeat(64);
  const M = { versi: 1, jenis: "stok", nomor_batch: "K-1", berkas_sha256: H, tanggal: "2026-11-25", jumlah_baris: 1, total_nilai: 2,
    baris: [{ no: 1, kode_barang: "UJI-TRP9", qty: "2", biaya_satuan: 1 }] };
  const P = { ...M, jenis: "piutang_awal", baris: [{ no: 1, kode_pelanggan: "PLG-UJI1", nomor_asal: "K-1", tanggal_asal: "2026-11-01",
    jatuh_tempo: "2026-12-01", jumlah: 2, catatan: null }] };
  it.each([
    ["simpan_nota_kertas", K, true],
    ["simpan_nota_kertas", { ...K, nota: { ...N, versi: 1 } }, true],
    ["simpan_nota_kertas", { ...K, nomor_kertas: " " }, false],
    ["simpan_nota_kertas", { ...K, nomor_kertas: "x".repeat(41) }, false],
    ["simpan_nota_kertas", { ...K, tanggal_kertas: "2026-12-2" }, false],
    ["simpan_nota_kertas", { ...K, persetujuan_id: null }, false],
    ["simpan_nota_kertas", { ...K, nota: null }, false],
    ["simpan_nota_kertas", { ...K, nota: { ...N, baris: [] } }, false],
    ["sesuaikan_stok", S, true],
    ["sesuaikan_stok", { ...S, biaya_satuan: 5000, retur_toqoo: true }, true],
    ["sesuaikan_stok", { ...S, arah: "kurang", biaya_satuan: 5000 }, false],
    ["sesuaikan_stok", { ...S, arah: "kurang", retur_toqoo: true }, false],
    ["sesuaikan_stok", { ...S, arah: "naik" }, false],
    ["sesuaikan_stok", { ...S, qty: 2 }, false],
    ["sesuaikan_stok", { ...S, alasan: "  " }, false],
    ["sesuaikan_stok", { ...S, persetujuan_id: undefined }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "nota_kertas", alasan: "x", rincian: { total_tampil: 5, nomor_kertas: "1", tanggal_kertas: "2026-12-02",
      kunci_perangkat: UMUM } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "nota_kertas", alasan: "x", rincian: { total_tampil: 5, nomor_kertas: "1", kunci_perangkat: UMUM } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "nota_kertas", alasan: "x", rincian: { total_tampil: 5, tanggal_kertas: "2026-12-02",
      kunci_perangkat: UMUM } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "x", rincian: { barang_id: UMUM, arah: "kurang", qty: "1.5" } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "x", rincian: { barang_id: UMUM, arah: "kurang", qty: 1 } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "x", nota_id: UMUM, rincian: { barang_id: UMUM, arah: "kurang", qty: "1" } }, false],
    // [rev 3.9] (decision 229) the retur_toqoo flag in the approval
    ["minta_persetujuan", { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "x", rincian: { barang_id: UMUM, arah: "tambah", qty: "1", retur_toqoo: true } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "x", rincian: { barang_id: UMUM, arah: "tambah", qty: "1", retur_toqoo: null } }, true],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "x", rincian: { barang_id: UMUM, arah: "kurang", qty: "1", retur_toqoo: true } }, false],
    ["minta_persetujuan", { versi: 1, jenis_aksi: "penyesuaian_stok", alasan: "x", rincian: { barang_id: UMUM, arah: "tambah", qty: "1", retur_toqoo: "ya" } }, false],
  ] as const)("%s %j: zod and the database agree", async (aksiNama, m0, boleh) => {
    const m = isi(m0);
    const sql = await aksi(k, PEMILIK, CV, aksiNama, m);
    expect([MUATAN[aksiNama]!.safeParse(m).success, !bentuk.includes(sql.kode)], `${sql.kode} ${JSON.stringify(sql.rincian)}`).toEqual([boleh, boleh]);
  });
  it.each([
    [M, true],
    [P, true],
    [{ ...M, jenis: "modal_awal", total_nilai: 5, baris: [{ no: 1, jumlah: 5 }] }, true],
    [{ ...M, jenis: "modal_awal", jumlah_baris: 2, baris: [{ no: 1, jumlah: 5 }, { no: 2, jumlah: 5 }] }, false],
    // [rev 3.9] (decision 234) the float's cap, as buka_sesi_kas
    [{ ...M, jenis: "modal_awal", total_nilai: 100_000_000, baris: [{ no: 1, jumlah: 100_000_000 }] }, true],
    [{ ...M, jenis: "modal_awal", total_nilai: 100_000_001, baris: [{ no: 1, jumlah: 100_000_001 }] }, false],
    [{ ...M, baris: [] }, true],
    [{ ...M, berkas_sha256: "x".repeat(64) }, false],
    [{ ...M, berkas_sha256: H.toUpperCase() }, true],
    [{ ...M, jenis: "utang_awal" }, false],
    [{ ...M, jumlah_baris: -1 }, false],
    [{ ...M, baris: [{ no: 1, kode_barang: "UJI-TRP9", qty: 2, biaya_satuan: 1 }] }, false],
    [{ ...M, baris: [{ no: 1, kode_barang: "UJI-TRP9", qty: "2", biaya_satuan: 1 }, { no: 1, kode_barang: "UJI-KBL", qty: "2", biaya_satuan: 1 }] }, false],
    [{ ...M, baris: [{ no: 1, kode_barang: "UJI-TRP9", qty: "2", biaya_satuan: 1, tanggal_masuk: "25-11-2026" }] }, false],
    [{ ...P, baris: [{ no: 1, kode_pelanggan: "PLG-UJI1", tanggal_asal: "2026-11-01", jatuh_tempo: "2026-12-01", jumlah: 2 }] }, false],
    [{ ...P, baris: [{ ...P.baris[0], catatan: "c".repeat(251) }] }, true],
    // [rev 3.11] (decision 250) the batch catatan: trimmed 1..200 characters, or absent or null
    [{ ...M, catatan: " Opname uji " }, true],
    [{ ...M, catatan: null }, true],
    [{ ...M, catatan: "c".repeat(200) }, true],
    [{ ...M, catatan: "" }, false],
    [{ ...M, catatan: "   " }, false],
    [{ ...M, catatan: "c".repeat(201) }, false],
    [{ ...M, catatan: 5 }, false],
  ] as const)("muat_saldo_awal %j (jalur T): zod and the database agree", async (m, boleh) => {
    const sql = await aksi(k, PEMILIK, CV, "muat_saldo_awal", m, { jalur: "T" });
    expect([MUATAN.muat_saldo_awal!.safeParse(m).success, !bentuk.includes(sql.kode)], `${sql.kode} ${JSON.stringify(sql.rincian)}`)
      .toEqual([boleh, boleh]);
  });
});

describe("the stock count and count-link schemas refuse what the database refuses (4.9)", () => {
  // At the real clock (the CV sells from 2026-12-01). OP, TAUTAN, BRG and SJ are filled in per case; each
  // kirim_hitung case gets a fresh recount link, because _cek_tautan runs before the readers and a used link
  // would hide them.
  const bentuk = ["MUATAN_TIDAK_VALID", "VERSI_MUATAN_TIDAK_DIDUKUNG", "ALASAN_WAJIB", "AREA_TIDAK_VALID", "BARIS_HITUNG_TERLALU_BANYAK"];
  const H = "a".repeat(64);
  /** kode_hash is unique (a code is never reused): a fresh one per link. */
  const hashBaru = () => randomBytes(32).toString("hex");
  let op = "";
  let buka = "";
  const tautan = async () => (await aksiOk(k, PEMILIK, CV, "buat_tautan_hitung", { versi: 1, stok_opname_id: op, nama_penghitung: "Penghitung K",
    area: ["Gudang"], hitung_ulang: true, kode_hash: hashBaru() }, { jalur: "T" })).data.tautan_hitung.id as string;
  beforeAll(async () => {
    op = (await aksiOk(k, PEMILIK, CV, "mulai_opname", { versi: 1, jenis: "stok", area: ["Gudang", "Toko"], judul: "Opname kontrak" }))
      .data.stok_opname.id;
    buka = await tautan();
  });
  const isi = (m: unknown, t = "") => JSON.parse(JSON.stringify(m).replaceAll('"OP"', `"${op}"`).replaceAll('"TAUTAN"', `"${t}"`)
    .replaceAll('"BRG"', `"${BRG.trip}"`).replaceAll('"BRG_32"', `"${BRG.trip.replaceAll("-", "")}"`)
    .replaceAll('"SJ"', `"${SJ.trip_lembar}"`).replaceAll('"SEKARANG"', `"${new Date().toISOString()}"`)
    .replaceAll('"HASH"', `"${hashBaru()}"`));
  const M = { versi: 1, jenis: "stok", area: ["Gudang", "Toko"], judul: "Opname kontrak" };
  const B = { versi: 1, stok_opname_id: "OP", nama_penghitung: "Penghitung K", area: ["Gudang"], hitung_ulang: true, kode_hash: "HASH" };
  it.each([
    ["mulai_opname", M, true],
    ["mulai_opname", { ...M, jenis: "awal", lengkap: true, catatan: null }, true],
    ["mulai_opname", { ...M, area: ["Gudang", "x".repeat(40)] }, true],
    ["mulai_opname", { ...M, jenis: "lain" }, false],
    ["mulai_opname", { ...M, lengkap: "ya" }, false],
    ["mulai_opname", { ...M, area: [] }, false],
    ["mulai_opname", { ...M, area: ["Gudang", " Gudang "] }, false],
    ["mulai_opname", { ...M, area: ["x".repeat(41)] }, false],
    ["mulai_opname", { ...M, area: Array.from({ length: 51 }, (_, i) => `A${i}`) }, false],
    ["mulai_opname", { ...M, area: [1] }, false],
    ["mulai_opname", { ...M, area: "Gudang" }, false],
    ["mulai_opname", { ...M, judul: "  " }, false],
    ["mulai_opname", { ...M, judul: "j".repeat(61) }, false],
    ["mulai_opname", { ...M, catatan: "c".repeat(501) }, false],
    ["mulai_opname", { ...M, versi: 2 }, false],
    ["buat_tautan_hitung", B, true],
    ["buat_tautan_hitung", { ...B, ikat_ponsel: true, berlaku_sampai: null, nama_penghitung: "n".repeat(40) }, true],
    ["buat_tautan_hitung", { ...B, kode_hash: H.toUpperCase() }, false],
    ["buat_tautan_hitung", { ...B, kode_hash: H.slice(1) }, false],
    ["buat_tautan_hitung", { ...B, nama_penghitung: "n".repeat(41) }, false],
    ["buat_tautan_hitung", { ...B, nama_penghitung: " " }, false],
    ["buat_tautan_hitung", { ...B, area: [] }, false],
    ["buat_tautan_hitung", { ...B, hitung_ulang: 1 }, false],
    ["buat_tautan_hitung", { ...B, berlaku_sampai: "2027-02-30T10:00:00Z" }, false],
    ["buat_tautan_hitung", { ...B, berlaku_sampai: "1999-12-31T23:00:00Z" }, false],
    ["buat_tautan_hitung", { ...B, berlaku_sampai: "2026-12-31T10:00:00" }, false],
    ["buat_tautan_hitung", { ...B, stok_opname_id: "x" }, false],
    ["tarik_tautan_hitung", { versi: 1, tautan_hitung_id: UMUM }, true],
    ["tarik_tautan_hitung", { versi: 1, tautan_hitung_id: "x" }, false],
    ["tutup_hitung_opname", { versi: 1, stok_opname_id: "OP", buka_lagi: true }, true],
    ["tutup_hitung_opname", { versi: 1, stok_opname_id: "OP", buka_lagi: "ya" }, false],
    ["tutup_hitung_opname", { versi: 1, stok_opname_id: null }, false],
    ["setujui_opname", { versi: 1, stok_opname_id: "OP", tidak_dihitung: [{ barang_id: "BRG", pilihan: "nol" }], catatan: null }, true],
    ["setujui_opname", { versi: 1, stok_opname_id: "OP", tidak_dihitung: [{ barang_id: "BRG", pilihan: "nol" },
      { barang_id: "BRG", pilihan: "nol" }] }, false],
    ["setujui_opname", { versi: 1, stok_opname_id: "OP", tidak_dihitung: [{ barang_id: "BRG", pilihan: "hitung" }] }, false],
    ["setujui_opname", { versi: 1, stok_opname_id: "OP", catatan: "c".repeat(501) }, false],
    ["batalkan_opname", { versi: 1, stok_opname_id: UMUM, alasan: "Salah mulai" }, true],
    ["batalkan_opname", { versi: 1, stok_opname_id: "OP", alasan: "  " }, false],
    ["batalkan_opname", { versi: 1, stok_opname_id: "OP", alasan: null }, false],
  ] as const)("%s %j: zod and the database agree", async (aksiNama, m0, boleh) => {
    const m = isi(m0);
    const sql = await aksi(k, PEMILIK, CV, aksiNama, m, { jalur: "T" });
    expect([MUATAN[aksiNama]!.safeParse(m).success, !bentuk.includes(sql.kode)], `${sql.kode} ${JSON.stringify(sql.rincian)}`).toEqual([boleh, boleh]);
  });
  const R = { barang_id: "BRG", satuan_jual_id: "SJ", qty: "3", area: "Gudang", diketik_pada: "SEKARANG" };
  const K = { versi: 1, tautan_hitung_id: "TAUTAN", perangkat_hash: H, waktu_kirim_ponsel: "SEKARANG", baris: [R] };
  it.each([
    ["buka_tautan_hitung", { versi: 1, tautan_hitung_id: "TAUTAN", perangkat_hash: H }, true],
    ["buka_tautan_hitung", { versi: 1, tautan_hitung_id: "TAUTAN", perangkat_hash: H.toUpperCase() }, false],
    ["buka_tautan_hitung", { versi: 1, tautan_hitung_id: "TAUTAN", perangkat_hash: null }, false],
    ["buka_tautan_hitung", { versi: 2, tautan_hitung_id: "TAUTAN", perangkat_hash: H }, false],
    ["kirim_hitung", K, true],
    ["kirim_hitung", { ...K, baris: [{ ...R, qty: "0", lain: 1 }, { ...R, barang_id: "BRG_32", qty: "1.000" }] }, true],
    ["kirim_hitung", { ...K, baris: [] }, false],
    ["kirim_hitung", { ...K, baris: [{ ...R, qty: 3 }] }, false],
    ["kirim_hitung", { ...K, baris: [{ ...R, qty: "-1" }] }, false],
    ["kirim_hitung", { ...K, baris: [{ ...R, qty: "1.2345" }] }, false],
    ["kirim_hitung", { ...K, baris: [{ ...R, area: "" }] }, false],
    ["kirim_hitung", { ...K, baris: [{ ...R, diketik_pada: "2026-12-07T10:00:00" }] }, false],
    ["kirim_hitung", { ...K, baris: [{ ...R, satuan_jual_id: "x" }] }, false],
    ["kirim_hitung", { ...K, waktu_kirim_ponsel: "kemarin" }, false],
    ["kirim_hitung", { ...K, perangkat_hash: "x" }, false],
  ] as const)("%s %j as the link: zod and the database agree", async (aksiNama, m0, boleh) => {
    const t = aksiNama === "buka_tautan_hitung" ? buka : await tautan();
    const m = isi(m0, t);
    const sql = await aksi(k, `tautan:${t}`, CV, aksiNama, m, { jalur: "T" });
    expect([MUATAN[aksiNama]!.safeParse(m).success, !bentuk.includes(sql.kode)], `${sql.kode} ${JSON.stringify(sql.rincian)}`).toEqual([boleh, boleh]);
  });
});

describe("cetak.ts: the printed layout", () => {
  it("formats money and quantities the Indonesian way", () => {
    expect([rupiah(0), rupiah(1500), rupiah(1234567), rupiah(-20000)]).toEqual(["0", "1.500", "1.234.567", "-20.000"]);
    expect([qtyTampil("2.000"), qtyTampil("1.500"), qtyTampil("0.125")]).toEqual(["2", "1,5", "0,125"]);
  });
  it("notaUntukCetak lays out the saved nota: lines, totals, the PPN block of a PKP store, the cash given back", () => {
    const n = notaTunai.nota;
    const c = notaUntukCetak(n);
    expect(c.kepala[0]).toBe("CV UJI SENTOSA");
    expect(c.judul).toBe("NOTA");
    expect(c.info[0]).toEqual({ label: "No.", nilai: n.nomor });
    expect(c.info[2]).toEqual({ label: "Kasir", nilai: "Kasir Uji" });
    expect(c.baris).toEqual([
      { nama: "Triplek Uji 9 mm (UJI-TRP9)", rincian: "2 lembar x 120.000", jumlah: "240.000" },
      { nama: "Kabel Uji 2x1,5 (UJI-KBL)", rincian: "1,5 meter x 9.000", jumlah: "13.500" },
    ]);
    // [rev 3.6] the fee is printed once, in the summary; the item lines add up to Subtotal
    expect(c.ringkasan).toEqual([{ label: "Subtotal", nilai: "253.500" }, { label: "Ongkos kirim", nilai: "20.000" },
      { label: "TOTAL", nilai: rupiah(n.total) }]);
    expect(c.baris.map((b) => b.nama)).not.toContain("Ongkos kirim");
    // a replacement and a faktur nota say so in the title
    expect(notaUntukCetak({ ...n, mengganti_nota_id: n.id }).judul).toBe("NOTA PENGGANTI");
    expect(notaUntukCetak({ ...n, jenis_nota: "faktur_pajak" })).toMatchObject({ judul: "NOTA (FAKTUR PAJAK)",
      kaki: expect.arrayContaining(["Faktur pajak menyusul dari Coretax"]) });
    expect(c.pajak.map((x) => x.label)).toEqual(["Harga jual", "DPP nilai lain", "PPN"]);
    expect(c.pembayaran).toEqual([{ label: "Tunai", nilai: rupiah(n.total) }, { label: "Diterima", nilai: "500.000" },
      { label: "Kembali", nilai: rupiah(500000 - n.total) }]);
    expect(c.kaki).toContain("Harga sudah termasuk PPN");
  });
  it("kwitansiUntukCetak: the bill, what was paid, what is left", () => {
    const c = kwitansiUntukCetak(bayarTempo.kwitansi);
    expect(c.judul).toBe("KWITANSI");
    expect(c.info).toContainEqual({ label: "Diterima dari", nilai: "Bengkel Uji Makmur" });
    expect(c.rincian).toEqual([{ label: "Tagihan", nilai: "120.000" }, { label: "Sisa sebelum", nilai: "120.000" },
      { label: "Dibayar (Tunai)", nilai: "50.000" }, { label: "Diterima", nilai: "100.000" }, { label: "Kembali", nilai: "50.000" },
      { label: "Sisa", nilai: "70.000" }]);
    expect(c.kaki).toEqual(["Terima kasih"]);
    expect(c.merek).toBeNull();
  });
  it("[rev 3.13] the store's brand is its own field above kepala; the message prints in kaki after the other lines, before Terima kasih", () => {
    const n = notaTunai.nota;
    expect(n.toko).toMatchObject({ merek: null, pesan_nota: null });
    const tanpa = notaUntukCetak(n);
    expect(tanpa.merek).toBeNull();
    expect(tanpa.kaki).toEqual(["Harga sudah termasuk PPN", "Terima kasih"]);
    const dengan = { ...n, jenis_nota: "faktur_pajak",
      toko: { ...n.toko, merek: "Contoh HPL", pesan_nota: "Barang yang sudah dibeli\ntidak dapat dikembalikan", rekening_bank: "Bank Contoh 123" },
      pembayaran: [{ ...n.pembayaran[0]!, metode: "transfer", uang_diterima: null, kembalian: null, referensi: "TRF-1" }] };
    const c = notaUntukCetak(dengan);
    expect(c.merek).toBe("Contoh HPL");
    expect(c.kepala).toEqual(tanpa.kepala); // the store name stays the first header line
    expect(c.kaki).toEqual(["Harga sudah termasuk PPN", "Faktur pajak menyusul dari Coretax", "Transfer ke Bank Contoh 123",
      "Barang yang sudah dibeli", "tidak dapat dikembalikan", "Terima kasih"]);
    // two equal message lines are both printed
    expect(notaUntukCetak({ ...n, toko: { ...n.toko, pesan_nota: "Promo\nPromo" } }).kaki)
      .toEqual(["Harga sudah termasuk PPN", "Promo", "Promo", "Terima kasih"]);
    // a nota object from before rev 3.13 (no keys at all) prints as before
    const { merek: _m, pesan_nota: _p, ...lama } = n.toko;
    expect(notaUntukCetak({ ...n, toko: lama as typeof n.toko })).toEqual(tanpa);
    // the kwitansi: the brand only, never the nota message
    const kw = kwitansiUntukCetak({ ...bayarTempo.kwitansi, toko: { ...bayarTempo.kwitansi.toko, merek: "Contoh HPL" } });
    expect(kw.merek).toBe("Contoh HPL");
    expect(kw.kepala).toEqual(kwitansiUntukCetak(bayarTempo.kwitansi).kepala);
    expect(kw.kaki).toEqual(["Terima kasih"]);
  });
  it("[rev 3.7] kwitansiDariBaca: the print list's payment read gives the answer's Kwitansi again (one mapper, 1.6)", async () => {
    // the AntrianCetak selection `pembayaran { … }` (8.2) as SQL Connect returns it: camelCase, ids without dashes,
    // Int64 as text, waktu with microseconds
    const tanpa = (x: string) => x.replaceAll("-", "");
    const w = (col: string) => `to_char(${col} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
    const b = (await k.query(`SELECT b.id::text, b.toko_id::text, b.tanggal::text, ${w("b.waktu")} AS waktu, b.kasir_uid, b.kasir_nama, b.metode,
        b.jumlah::text, b.uang_diterima::text, b.kembalian::text, b.referensi, b.nota_id::text, n.nomor, n.tanggal::text AS n_tanggal,
        n.jatuh_tempo::text, n.pelanggan_id::text, n.pembeli_nama, n.toko_nama_nota, n.toko_alamat, n.toko_npwp, n.toko_telepon, n.toko_rekening_bank,
        n.toko_merek
      FROM pembayaran b JOIN nota n ON n.id = b.nota_id WHERE b.id = $1`, [bayarTempo.pembayaran.id])).rows[0];
    const rows = (await k.query(`SELECT id::text, jenis, metode, jumlah::text, ${w("waktu")} AS waktu FROM pembayaran WHERE nota_id = $1`,
      [b.nota_id])).rows.map((r) => ({ ...r, id: tanpa(r.id) }));
    const kw = kwitansiDariBaca({
      id: tanpa(b.id), tokoId: tanpa(b.toko_id), tanggal: b.tanggal, waktu: b.waktu, kasirUid: b.kasir_uid, kasirNama: b.kasir_nama, metode: b.metode,
      jumlah: b.jumlah, uangDiterima: b.uang_diterima, kembalian: b.kembalian, referensi: b.referensi, notaId: tanpa(b.nota_id), piutangAwalId: null,
      nota: { nomor: b.nomor, tanggal: b.n_tanggal, jatuhTempo: b.jatuh_tempo, pelangganId: tanpa(b.pelanggan_id), pembeliNama: b.pembeli_nama,
        tokoNamaNota: b.toko_nama_nota, tokoAlamat: b.toko_alamat, tokoNpwp: b.toko_npwp, tokoTelepon: b.toko_telepon,
        tokoRekeningBank: b.toko_rekening_bank, tokoMerek: b.toko_merek, pembayarans_on_nota: rows },
      piutangAwal: null,
    });
    expect(kw).toEqual(bayarTempo.kwitansi);
    expect(kwitansiUntukCetak(kw)).toEqual(kwitansiUntukCetak(bayarTempo.kwitansi));
  });
});
