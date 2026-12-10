// [rev 3.21] (decision 291) Counting on the PC (spec 4.9 kirim_hitung_pc; 10.2 opname-pc.test.ts): a signed-in member of
// the store (kasir, kasir_senior, pemilik) types counts for a running count; only the owner closes and approves; stock
// changes only at setujui_opname. Covered: who may count (roles, other store, deactivated member or user), the count's
// state (closed, cancelled, approved), the row checks of kirim_hitung (item of the store, base unit, area, the quantity
// rule), replay, the rule for an item counted twice (per area the most recently used link wins, recount links first;
// rows add up across areas and within one call), [rev 3.22] (decision 292) any counter replaces any area's count, whoever
// counted it (another user's or the owner's PC call, a used phone link, a recount link; a PC call ranks with recount
// links: the newest of them counts and no regular phone link beats them), two users racing on one area (both save, the later request time counts), the owner
// withdraws a call, the owner's review, a worked example approved from the reviser's rows only, the 30-link cap and the
// cap of 100 PC calls, the envelope with 1,500 full rows, direct writes refused, and a twin count: the same numbers through
// PC calls on the CV and through phone links on TOKO2 approve to the same hasil_opname, movements and layers. Every name
// and figure here is invented.
import { createHash } from "node:crypto";
import { setTimeout as tidur } from "node:timers/promises";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CATATAN_HITUNG_PC_MAKS, MUATAN } from "../../packages/kontrak/src/index.ts";
import { type DbUji, PERAN_PENULIS_UJI, galatDari } from "./hitung-bantu.ts";
import { CV, type Jawaban, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { isiStok } from "./jual-bantu.ts";
import { barangBaru } from "./beli-bantu.ts";
import { bacaView } from "./saldo-bantu.ts";
import { WIB, batalkan, buatTautan, buatTautanOk, jejakOpname, kirimOk, mulaiOk, setujui, stok, tarik, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;

const D1 = "2027-01-05", D2 = "2027-01-06";
type Brg = { id: string; sj: string };
/** CV: X whole (7 in two layers), M meter with tenths (10), Y whole (5), N without its base unit; TOKO2: the twins of X, M, Y. */
const B: Record<string, Brg> = {};
const T2: Record<string, Brg> = {};

interface BarisPc { barang_id: string; qty: string; area: string; catatan?: string | null; satuan_jual_id?: string | null }
const pc = (uid: string, opname: string, baris: BarisPc[], jam: string, o: { toko?: string; kunci?: string; tgl?: string; klien?: pg.Client } = {}) =>
  aksi(o.klien ?? k, uid, o.toko ?? CV, "kirim_hitung_pc", { versi: 1, stok_opname_id: opname, baris }, { waktu: WIB(jam, o.tgl ?? D1), kunci: o.kunci });
const pcOk = async (...a: Parameters<typeof pc>): Promise<Jawaban> => {
  const j = await pc(...a);
  if (!j.ok) throw new Error(`kirim_hitung_pc: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j;
};
const r = (b: Brg, qty: string, area: string, catatan?: string | null): BarisPc =>
  ({ barang_id: b.id, qty, area, ...(catatan !== undefined ? { catatan } : {}) });
/** The effective rows of a count (_baris_hitung_berlaku, as the review and the approval read them). */
const berlaku = async (op: string) => (await k.query(`SELECT b.area, b.barang_id, b.qty_dasar::text AS qty, t.nama_penghitung AS nama
    FROM _baris_hitung_berlaku($1) b JOIN tautan_hitung t ON t.id = b.tautan_hitung_id ORDER BY b.area, b.no_baris`, [op])).rows;
const stokSemua = async () => {
  const s: string[] = [];
  for (const b of [B.X, B.M, B.Y]) s.push(await stok(k, b!.id));
  return s;
};

beforeAll(async () => {
  db = await isiUji("opnamepc");
  k = db.klien;
  for (const [toko, peta] of [[CV, B], [TOKO2, T2]] as const) {
    peta.X = await barangBaru(k, toko, { harga: 20000 });
    peta.M = await barangBaru(k, toko, { satuan: "meter", pecahan: true, harga: 9000 });
    peta.Y = await barangBaru(k, toko, { harga: 20000 });
    await isiStok(k, toko, peta.X.id, "3", 10000, "2026-11-25T03:00:00.000Z");
    await isiStok(k, toko, peta.X.id, "4", 12000, "2026-11-26T03:00:00.000Z");
    await isiStok(k, toko, peta.M.id, "10", 3000);
    await isiStok(k, toko, peta.Y.id, "5", 8000);
  }
  // an item whose selling units do not include its base unit (lembar): it cannot be typed in base units
  const n = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: null, kode: "UJI-PC-N", nama: "Barang Uji Dus",
    kategori: "Uji", satuan_dasar: "lembar" }, satuan: [{ id: null, satuan: "dus", isi: "10" }] }, { waktu: "2026-11-20T03:00:00.000Z" });
  B.N = { id: n.data.barang.id, sj: n.data.satuan[0].id };
});
afterAll(async () => {
  await db?.tutup();
});

describe("count A on the CV (partial; Gudang, Toko, Kantor, Rak): who counts, what is checked, which rows count", () => {
  let op = "";
  let awal: string[] = [];
  let jejakAwal: Record<string, number> = {};
  beforeAll(async () => {
    awal = await stokSemua();
    op = await mulaiOk(k, CV, { area: ["Gudang", "Toko", "Kantor", "Rak"], judul: "Opname PC uji" }, { waktu: WIB("07:30", D1) });
    jejakAwal = await jejakOpname(k);
  });

  it("a kasir, a kasir_senior and the owner record; each call is one link of its counter; the answer holds no stock", async () => {
    const j = await pcOk(KASIR, op, [r(B.X, "2", "Gudang", "  rak atas  ")], "08:00");
    expect(Object.keys(j.data).sort()).toEqual(["area", "diterima_pada", "jumlah_baris", "stok_opname_id", "tautan_hitung_id"]);
    expect(j.data).toMatchObject({ stok_opname_id: op, area: ["Gudang"], jumlah_baris: 1, diterima_pada: WIB("08:00") });
    expect(JSON.stringify(j)).not.toMatch(/stok_sistem|qty_sistem|biaya|nilai|harga|hpp/);
    await pcOk(SENIOR, op, [r(B.Y, "5", "Toko")], "08:01");
    await pcOk(PEMILIK, op, [r(B.M, "1.5", "Kantor"), r(B.Y, "0", "Kantor", null)], "08:02");
    const t = (await k.query(`SELECT id, dibuat_oleh, penghitung_uid, nama_penghitung, area, hitung_ulang, ikat_ponsel, kode_hash, perangkat_hash,
        perangkat_kirim_hash, dibuka_pada, dipakai_pada, kedaluwarsa_pada FROM tautan_hitung WHERE stok_opname_id = $1 ORDER BY dibuat_pada`, [op])).rows;
    expect(t.map((x) => [x.penghitung_uid, x.dibuat_oleh, x.nama_penghitung, x.area])).toEqual([
      [KASIR, KASIR, "Kasir Uji", ["Gudang"]], [SENIOR, SENIOR, "Senior Uji", ["Toko"]], [PEMILIK, PEMILIK, "Pemilik Uji", ["Kantor"]]]);
    for (const x of t) {
      expect(x).toMatchObject({ hitung_ulang: false, ikat_ponsel: false, perangkat_hash: null, perangkat_kirim_hash: null, dibuka_pada: null });
      expect(x.kode_hash).toBe(createHash("sha256").update(`pc:${x.id}`).digest("hex"));
      expect(x.dipakai_pada).toEqual(x.kedaluwarsa_pada);
    }
    expect(t[0].dipakai_pada).toEqual(new Date(WIB("08:00")));
    const b = (await k.query(`SELECT barang_id, satuan_jual_id, satuan, isi::text, qty::text, qty_dasar::text, area, catatan, diketik_pada,
        diterima_pada, waktu_disesuaikan, no_baris FROM baris_hitung WHERE tautan_hitung_id = ANY ($1) ORDER BY diterima_pada, no_baris`,
      [t.map((x) => x.id)])).rows;
    expect(b).toEqual([
      { barang_id: B.X.id, satuan_jual_id: B.X.sj, satuan: "lembar", isi: "1.000", qty: "2.000", qty_dasar: "2.000", area: "Gudang",
        catatan: "rak atas", diketik_pada: new Date(WIB("08:00")), diterima_pada: new Date(WIB("08:00")), waktu_disesuaikan: false, no_baris: 1 },
      { barang_id: B.Y.id, satuan_jual_id: B.Y.sj, satuan: "lembar", isi: "1.000", qty: "5.000", qty_dasar: "5.000", area: "Toko",
        catatan: null, diketik_pada: new Date(WIB("08:01")), diterima_pada: new Date(WIB("08:01")), waktu_disesuaikan: false, no_baris: 1 },
      { barang_id: B.M.id, satuan_jual_id: B.M.sj, satuan: "meter", isi: "1.000", qty: "1.500", qty_dasar: "1.500", area: "Kantor",
        catatan: null, diketik_pada: new Date(WIB("08:02")), diterima_pada: new Date(WIB("08:02")), waktu_disesuaikan: false, no_baris: 1 },
      { barang_id: B.Y.id, satuan_jual_id: B.Y.sj, satuan: "lembar", isi: "1.000", qty: "0.000", qty_dasar: "0.000", area: "Kantor",
        catatan: null, diketik_pada: new Date(WIB("08:02")), diterima_pada: new Date(WIB("08:02")), waktu_disesuaikan: false, no_baris: 2 },
    ]);
    // drafts: no stock movement, no layer touched
    expect(await stokSemua()).toEqual(awal);
    const j2 = await jejakOpname(k);
    expect([j2.mutasi_stok, j2.lapisan_stok, j2.hasil_opname]).toEqual([jejakAwal.mutasi_stok, jejakAwal.lapisan_stok, jejakAwal.hasil_opname]);
  });

  it("refused: a konsultan PERAN_TIDAK_BOLEH; a stranger, a CV cashier on TOKO2 and a switched-off member BUKAN_ANGGOTA; a switched-off user PENGGUNA_TIDAK_DIKENAL; nothing written", async () => {
    const a = await jejakOpname(k);
    const baris = [r(B.X, "1", "Gudang")];
    expect((await pc(KONSULTAN, op, baris, "08:05")).kode).toBe("PERAN_TIDAK_BOLEH");
    expect(await pc(LUAR, op, baris, "08:05")).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA", rincian: { toko_id: CV } });
    expect((await pc(KASIR, op, baris, "08:05", { toko: TOKO2 })).kode).toBe("BUKAN_ANGGOTA");
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, aktif: false }, { waktu: WIB("08:05", D1) });
    expect((await pc(KASIR, op, baris, "08:06")).kode).toBe("BUKAN_ANGGOTA");
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, aktif: true }, { waktu: WIB("08:06", D1) });
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: SENIOR, aktif: false }, { waktu: WIB("08:06", D1) });
    expect((await pc(SENIOR, op, baris, "08:07")).kode).toBe("PENGGUNA_TIDAK_DIKENAL");
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: SENIOR, aktif: true }, { waktu: WIB("08:07", D1) });
    const b = await jejakOpname(k);
    expect([b.tautan_hitung, b.baris_hitung]).toEqual([a.tautan_hitung, a.baris_hitung]);
  });

  it("the two stores apart: another store's count is OPNAME_TIDAK_DITEMUKAN, another store's item BARANG_TOKO_LAIN", async () => {
    const op2 = await mulaiOk(k, TOKO2, { area: ["Rak"], judul: "Opname PC toko dua" }, { waktu: WIB("08:08", D1) });
    const a = await jejakOpname(k);
    expect(await pc(PEMILIK, op2, [r(B.X, "1", "Rak")], "08:09"))
      .toMatchObject({ ok: false, kode: "OPNAME_TIDAK_DITEMUKAN", rincian: { stok_opname_id: op2 } });
    expect((await pc(PEMILIK, op, [r(T2.X, "1", "Gudang")], "08:09", { toko: TOKO2 })).kode).toBe("OPNAME_TIDAK_DITEMUKAN");
    expect(await pc(PEMILIK, op2, [r(B.X, "1", "Rak")], "08:09", { toko: TOKO2 }))
      .toMatchObject({ ok: false, kode: "BARANG_TOKO_LAIN", rincian: { indeks: 1, baris: [{ indeks: 1, kode: "BARANG_TOKO_LAIN", barang_id: B.X.id }] } });
    expect((await pc(PEMILIK, kunciBaru(), [r(B.X, "1", "Gudang")], "08:09")).kode).toBe("OPNAME_TIDAK_DITEMUKAN");
    expect(await jejakOpname(k)).toMatchObject({ tautan_hitung: a.tautan_hitung, baris_hitung: a.baris_hitung });
    expect((await batalkan(k, TOKO2, op2, { waktu: WIB("08:09", D1) })).ok).toBe(true);
  });

  it("the row checks of kirim_hitung, every bad row listed in order; nothing written; 12.5 m of a meter item accepted", async () => {
    const a = await jejakOpname(k);
    const j = await pc(KASIR, op, [r(B.M, "12.5", "Gudang"), r(T2.X, "1", "Gudang"), r(B.N, "1", "Gudang"), r(B.X, "1", "Gudang belakang"),
      r(B.X, "0.5", "Gudang"), r(B.M, "12.25", "Gudang"), r(B.X, "2", " Gudang ")], "08:10");
    expect(j).toMatchObject({ ok: false, kode: "BARANG_TOKO_LAIN", rincian: { indeks: 2, baris: [
      { indeks: 2, kode: "BARANG_TOKO_LAIN", barang_id: T2.X.id }, { indeks: 3, kode: "SATUAN_TIDAK_VALID", barang_id: B.N.id },
      { indeks: 4, kode: "BARIS_HITUNG_AREA_LAIN", barang_id: B.X.id }, { indeks: 5, kode: "QTY_HARUS_BULAT", barang_id: B.X.id },
      { indeks: 6, kode: "QTY_PECAHAN_TIDAK_VALID", barang_id: B.M.id }] } });
    expect((await pc(KASIR, op, [r(B.X, "0.5", "Gudang")], "08:10")).kode).toBe("QTY_HARUS_BULAT");
    expect((await pc(KASIR, op, [r(B.N, "1", "Gudang")], "08:10")).kode).toBe("SATUAN_TIDAK_VALID");
    expect(await jejakOpname(k)).toEqual({ ...a, log_audit: (await jejakOpname(k)).log_audit });
  });

  it.for([
    ["no baris", { versi: 1, stok_opname_id: "OP" }, "MUATAN_TIDAK_VALID", { kolom: "baris" }],
    ["an empty list", { versi: 1, stok_opname_id: "OP", baris: [] }, "MUATAN_TIDAK_VALID", { kolom: "baris" }],
    ["a row that is not an object", { versi: 1, stok_opname_id: "OP", baris: ["X"] }, "MUATAN_TIDAK_VALID", { kolom: "baris[1]" }],
    ["a numeric qty", { versi: 1, stok_opname_id: "OP", baris: [{ barang_id: "BRG", qty: 1, area: "Gudang" }] }, "MUATAN_TIDAK_VALID", { kolom: "baris[1].qty" }],
    ["a negative qty", { versi: 1, stok_opname_id: "OP", baris: [{ barang_id: "BRG", qty: "-1", area: "Gudang" }] }, "MUATAN_TIDAK_VALID", { kolom: "baris[1].qty" }],
    ["four decimals", { versi: 1, stok_opname_id: "OP", baris: [{ barang_id: "BRG", qty: "1.0000", area: "Gudang" }] }, "MUATAN_TIDAK_VALID", { kolom: "baris[1].qty" }],
    ["a blank area", { versi: 1, stok_opname_id: "OP", baris: [{ barang_id: "BRG", qty: "1", area: " " }] }, "MUATAN_TIDAK_VALID", { kolom: "baris[1].area" }],
    ["a catatan of 81 characters", { versi: 1, stok_opname_id: "OP", baris: [{ barang_id: "BRG", qty: "1", area: "Gudang", catatan: "c".repeat(81) }] },
      "MUATAN_TIDAK_VALID", { kolom: "baris[1].catatan" }],
    ["a numeric catatan", { versi: 1, stok_opname_id: "OP", baris: [{ barang_id: "BRG", qty: "1", area: "Gudang", catatan: 5 }] },
      "MUATAN_TIDAK_VALID", { kolom: "baris[1].catatan" }],
    ["a bad barang_id", { versi: 1, stok_opname_id: "OP", baris: [{ barang_id: "x", qty: "1", area: "Gudang" }] }, "MUATAN_TIDAK_VALID", { kolom: "baris[1].barang_id" }],
    ["a bad satuan_jual_id", { versi: 1, stok_opname_id: "OP", baris: [{ barang_id: "BRG", satuan_jual_id: "x", qty: "1", area: "Gudang" }] },
      "MUATAN_TIDAK_VALID", { kolom: "baris[1].satuan_jual_id" }],
    ["a numeric satuan_jual_id", { versi: 1, stok_opname_id: "OP", baris: [{ barang_id: "BRG", satuan_jual_id: 5, qty: "1", area: "Gudang" }] },
      "MUATAN_TIDAK_VALID", { kolom: "baris[1].satuan_jual_id" }],
    ["no stok_opname_id", { versi: 1, baris: [{ barang_id: "BRG", qty: "1", area: "Gudang" }] }, "MUATAN_TIDAK_VALID", { kolom: "stok_opname_id" }],
    ["1,501 rows", { versi: 1, stok_opname_id: "OP", baris: Array.from({ length: 1501 }, () => ({ barang_id: "BRG", qty: "1", area: "Gudang" })) },
      "BARIS_HITUNG_TERLALU_BANYAK", { jumlah: 1501, batas: 1500 }],
    ["versi 2", { versi: 2, stok_opname_id: "OP", baris: [{ barang_id: "BRG", qty: "1", area: "Gudang" }] }, "VERSI_MUATAN_TIDAK_DIDUKUNG", undefined],
  ] as const)("readers: %s is %s; zod refuses it too", async ([_n, m0, kode, rincian]) => {
    const m = JSON.parse(JSON.stringify(m0).replaceAll('"OP"', `"${op}"`).replaceAll('"BRG"', `"${B.X.id}"`));
    const j = await aksi(k, KASIR, CV, "kirim_hitung_pc", m, { waktu: WIB("08:11", D1) });
    expect(j.kode).toBe(kode);
    if (rincian) expect(j.rincian).toMatchObject(rincian);
    expect(MUATAN.kirim_hitung_pc!.safeParse(m).success).toBe(false);
  });

  it("replay: the same key and payload answer ulangan with the stored answer, written once; another payload is KUNCI_SUDAH_DIPAKAI", async () => {
    const kunci = kunciBaru();
    const a = await jejakOpname(k);
    const j1 = await pcOk(KASIR, op, [r(B.X, "3", "Gudang")], "08:12", { kunci });
    const j2 = await pc(KASIR, op, [r(B.X, "3", "Gudang")], "08:13", { kunci });
    expect(j2).toMatchObject({ ok: true, ulangan: true, data: j1.data });
    const b = await jejakOpname(k);
    expect([b.tautan_hitung - a.tautan_hitung, b.baris_hitung - a.baris_hitung]).toEqual([1, 1]);
    expect((await pc(KASIR, op, [r(B.X, "4", "Gudang")], "08:14", { kunci })).kode).toBe("KUNCI_SUDAH_DIPAKAI");
    expect(await berlaku(op)).toContainEqual({ area: "Gudang", barang_id: B.X.id, qty: "3.000", nama: "Kasir Uji" });
  });

  it("an item counted twice follows 4.9: a counter's later call for an area replaces their own rows there; rows add up within a call and across areas", async () => {
    await pcOk(KASIR, op, [r(B.X, "1", "Gudang"), r(B.X, "1", "Gudang"), r(B.M, "2.5", "Gudang")], "08:20");
    await pcOk(SENIOR, op, [r(B.X, "1", "Toko")], "08:21"); // replaces the senior's Toko call of 08:01 (Y 5)
    expect(await berlaku(op)).toEqual([
      { area: "Gudang", barang_id: B.X.id, qty: "1.000", nama: "Kasir Uji" }, { area: "Gudang", barang_id: B.X.id, qty: "1.000", nama: "Kasir Uji" },
      { area: "Gudang", barang_id: B.M.id, qty: "2.500", nama: "Kasir Uji" },
      { area: "Kantor", barang_id: B.M.id, qty: "1.500", nama: "Pemilik Uji" }, { area: "Kantor", barang_id: B.Y.id, qty: "0.000", nama: "Pemilik Uji" },
      { area: "Toko", barang_id: B.X.id, qty: "1.000", nama: "Senior Uji" }]);
    // the owner's review (VTinjauOpname) reads them with no special case: X 2 in Gudang + 1 in Toko
    const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    const x = v.find((y) => y.barang_id === B.X.id)!;
    expect([x.qty_hitung, x.area, x.penghitung, x.waktu_acuan]).toEqual(["3.000", "Gudang, Toko", "Kasir Uji, Senior Uji", new Date(WIB("08:21"))]);
    expect(v.find((y) => y.barang_id === B.M.id)).toMatchObject({ qty_hitung: "4.000", penghitung: "Kasir Uji, Pemilik Uji" });
    expect(v.find((y) => y.barang_id === B.Y.id)).toMatchObject({ qty_hitung: "0.000", area: "Kantor" });
    expect(v[0].status_area).toEqual([{ area: "Gudang", status: "dihitung" }, { area: "Toko", status: "dihitung" }, { area: "Kantor", status: "dihitung" }, { area: "Rak", status: "belum" }]);
    // the links list marks the PC calls
    const t = await bacaView(k, "VTautanHitung", "stok_opname_id = $1", [op]);
    expect(t.every((y) => y.diketik_di_pc === true && y.berlaku === false && y.dikirim_dari_ponsel_lain === false)).toBe(true);
  });

  it("[rev 3.22] (decision 292) any counter replaces another's count of an area: a kasir over the senior's call and over the owner's, the senior over the kasir's; the review reads the newest send", async () => {
    // before: Gudang = the kasir's call of 08:20 (X 1, X 1, M 2.5); Toko = the senior's of 08:21 (X 1); Kantor = the owner's of 08:02 (M 1.5, Y 0)
    await pcOk(KASIR, op, [r(B.X, "4", "Toko"), r(B.Y, "2", "Toko")], "08:22"); // a kasir over another user's (the senior's) PC call
    await pcOk(SENIOR, op, [r(B.X, "3", "Gudang")], "08:22"); // the senior over the kasir's
    await pcOk(PEMILIK, op, [r(B.X, "5", "Toko"), r(B.Y, "5", "Toko"), r(B.M, "5", "Toko")], "08:23"); // the owner over the kasir's
    // a kasir revises one item of the owner's Toko count: the screen sends the whole area again, filled from HitungPc
    await pcOk(KASIR, op, [r(B.X, "5", "Toko"), r(B.Y, "5", "Toko"), r(B.M, "0", "Toko")], "08:24");
    expect(await berlaku(op)).toEqual([
      { area: "Gudang", barang_id: B.X.id, qty: "3.000", nama: "Senior Uji" },
      { area: "Kantor", barang_id: B.M.id, qty: "1.500", nama: "Pemilik Uji" }, { area: "Kantor", barang_id: B.Y.id, qty: "0.000", nama: "Pemilik Uji" },
      { area: "Toko", barang_id: B.X.id, qty: "5.000", nama: "Kasir Uji" }, { area: "Toko", barang_id: B.Y.id, qty: "5.000", nama: "Kasir Uji" },
      { area: "Toko", barang_id: B.M.id, qty: "0.000", nama: "Kasir Uji" }]);
    // the review: X = 3 (Gudang) + 5 (Toko) = 8, compared at its latest row (08:24); M = 1.5 (Kantor) + 0 (Toko); Y = 0 + 5
    const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    expect(v.find((y) => y.barang_id === B.X.id)).toMatchObject({ qty_hitung: "8.000", penghitung: "Kasir Uji, Senior Uji", waktu_acuan: new Date(WIB("08:24")) });
    expect(v.find((y) => y.barang_id === B.M.id)).toMatchObject({ qty_hitung: "1.500", penghitung: "Kasir Uji, Pemilik Uji" });
    expect(v.find((y) => y.barang_id === B.Y.id)).toMatchObject({ qty_hitung: "5.000", penghitung: "Kasir Uji, Pemilik Uji" });
  });

  let rakKasir = "", rakSenior = "";
  it("[rev 3.22] two users racing on one free area: both save; the later request time counts, not the later save", async () => {
    // ctx.waktu is the request's time (now() of its transaction, read before the store lock) and becomes dipakai_pada, which
    // _baris_hitung_berlaku orders by: the kasir's 08:30:05 counts although the senior's 08:30:00 waited and saved after it
    const [k1, k2] = [await db.bukaLagi(), await db.bukaLagi()];
    await k1.query("BEGIN");
    const j1 = await pc(KASIR, op, [r(B.M, "7", "Rak")], "08:30:05", { klien: k1 }); // holds the store lock until COMMIT
    const p2 = pc(SENIOR, op, [r(B.M, "9", "Rak")], "08:30:00", { klien: k2 }); // waits for it
    await tidur(300);
    await k1.query("COMMIT");
    const j2 = await p2;
    expect([j1.ok, j2.ok], JSON.stringify(j2)).toEqual([true, true]);
    rakKasir = j1.data.tautan_hitung_id;
    rakSenior = j2.data.tautan_hitung_id;
    const t = (await k.query("SELECT id, dipakai_pada FROM tautan_hitung WHERE id = ANY ($1::uuid[]) ORDER BY dipakai_pada", [[rakKasir, rakSenior]])).rows;
    expect(t.map((x) => [x.id, x.dipakai_pada])).toEqual([[rakSenior, new Date(WIB("08:30:00"))], [rakKasir, new Date(WIB("08:30:05"))]]);
    expect((await berlaku(op)).filter((x) => x.area === "Rak")).toEqual([{ area: "Rak", barang_id: B.M.id, qty: "7.000", nama: "Kasir Uji" }]);
  });

  it("a phone link on a PC-counted area: a regular one is TAUTAN_AREA_BENTROK; a recount link replaces the call, a kasir's later call replaces the recount; withdrawing gives the area back", async () => {
    const o = (jam: string) => ({ waktu: WIB(jam, D1) });
    expect(await buatTautan(k, CV, op, { area: ["Kantor"], hitung_ulang: false }, o("08:40")))
      .toMatchObject({ ok: false, kode: "TAUTAN_AREA_BENTROK", rincian: { area: "Kantor", nama_penghitung: "Pemilik Uji" } });
    const ulang = await buatTautanOk(k, CV, op, { area: ["Kantor"], hitung_ulang: true, nama_penghitung: "Penghitung Ulang" }, o("08:40"));
    await kirimOk(k, CV, ulang, [{ barang_id: B.M.id, satuan_jual_id: B.M.sj, qty: "8", area: "Kantor", diketik_pada: WIB("08:44", D1) }], o("08:45"));
    const kantor = async () => (await berlaku(op)).filter((x) => x.area === "Kantor").map((x) => [x.qty, x.nama]);
    expect(await kantor()).toEqual([["8.000", "Penghitung Ulang"]]);
    // [rev 3.22] (decision 292) a PC call ranks with recount links: the kasir's later call is accepted and counts
    const later = await pcOk(KASIR, op, [r(B.M, "6", "Kantor")], "08:50");
    expect(await kantor()).toEqual([["6.000", "Kasir Uji"]]);
    expect((await tarik(k, CV, ulang, o("08:55"))).ok).toBe(true); // withdrawing the older recount changes nothing
    expect(await kantor()).toEqual([["6.000", "Kasir Uji"]]);
    expect((await tarik(k, CV, later.data.tautan_hitung_id, o("08:56"))).ok).toBe(true); // the owner withdraws a kasir's PC call
    expect(await kantor()).toEqual([["1.500", "Pemilik Uji"], ["0.000", "Pemilik Uji"]]); // the owner's call of 08:02 again
    const t = await bacaView(k, "VTautanHitung", "tautan_hitung_id = $1", [ulang]);
    expect(t[0]).toMatchObject({ diketik_di_pc: false });
  });

  it("the owner withdraws PC calls with tarik_tautan_hitung: the area falls back to the next newest call, then is free for a phone link; a kasir replaces the senior's call", async () => {
    const o = (jam: string) => ({ waktu: WIB(jam, D1) });
    // buat_tautan_hitung step 5 names the area's oldest holder: the senior's call of 08:30:00
    expect(await buatTautan(k, CV, op, { area: ["Rak"], hitung_ulang: false }, o("08:56")))
      .toMatchObject({ ok: false, kode: "TAUTAN_AREA_BENTROK", rincian: { area: "Rak", nama_penghitung: "Senior Uji" } });
    expect(await tarik(k, CV, rakKasir, o("08:56"))).toMatchObject({ ok: true, data: { tautan_hitung: { id: rakKasir } } });
    expect((await tarik(k, CV, rakKasir, o("08:56"))).kode).toBe("TAUTAN_SUDAH_DITARIK");
    expect((await berlaku(op)).filter((x) => x.area === "Rak")).toEqual([{ area: "Rak", barang_id: B.M.id, qty: "9.000", nama: "Senior Uji" }]);
    expect((await bacaView(k, "VTautanHitung", "tautan_hitung_id = $1", [rakKasir]))[0]).toMatchObject({ diketik_di_pc: true, ditarik_pada: new Date(WIB("08:56")) });
    expect((await tarik(k, CV, rakSenior, o("08:56"))).ok).toBe(true);
    expect((await berlaku(op)).filter((x) => x.area === "Rak")).toEqual([]);
    // free for a phone link (made, then withdrawn unused) ...
    const telepon = await buatTautanOk(k, CV, op, { area: ["Rak"], hitung_ulang: false, nama_penghitung: "Penghitung Rak" }, o("08:56"));
    expect((await tarik(k, CV, telepon, o("08:56"))).ok).toBe(true);
    // ... and for any counter: the senior counts it, then a kasir revises it
    await pcOk(SENIOR, op, [r(B.M, "9", "Rak")], "08:57");
    expect((await berlaku(op)).filter((x) => x.area === "Rak")).toEqual([{ area: "Rak", barang_id: B.M.id, qty: "9.000", nama: "Senior Uji" }]);
    await pcOk(KASIR, op, [r(B.M, "7", "Rak")], "08:58");
    expect((await berlaku(op)).filter((x) => x.area === "Rak")).toEqual([{ area: "Rak", barang_id: B.M.id, qty: "7.000", nama: "Kasir Uji" }]);
  });

  it("PC calls are not among the 30 links of a count (buat_tautan_hitung step 7)", async () => {
    const o = { waktu: WIB("08:57", D1) };
    const lain = Number((await k.query("SELECT count(*) FILTER (WHERE penghitung_uid IS NULL) AS n FROM tautan_hitung WHERE stok_opname_id = $1", [op])).rows[0].n);
    for (let i = lain; i < 30; i++) await buatTautanOk(k, CV, op, { area: ["Toko"], hitung_ulang: true, nama_penghitung: `Ulang ${i}` }, o);
    expect(await buatTautan(k, CV, op, { area: ["Toko"], hitung_ulang: true }, o)).toMatchObject({ ok: false, kode: "TAUTAN_TERLALU_BANYAK" });
    const n = (await k.query("SELECT count(*)::int AS n FROM tautan_hitung WHERE stok_opname_id = $1", [op])).rows[0].n;
    expect(n).toBeGreaterThan(30);
  });

  it("a direct write is refused: the writer's INSERT into baris_hitung or tautan_hitung, and in a routine an UPDATE of penghitung_uid or catatan", async () => {
    const penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
    const b = (await k.query("SELECT b.id, b.tautan_hitung_id FROM baris_hitung b JOIN tautan_hitung t ON t.id = b.tautan_hitung_id WHERE t.penghitung_uid IS NOT NULL LIMIT 1")).rows[0];
    expect(await galatDari(penulis, "INSERT INTO baris_hitung SELECT (jsonb_populate_record(b, jsonb_build_object('id', gen_random_uuid(), 'no_baris', 99))).* FROM baris_hitung b WHERE b.id = $1", [b.id]))
      .toBe("PT422:TULIS_LANGSUNG_DITOLAK: baris_hitung");
    // a well-formed new PC link (its row rules hold), so the refusal is the guard's
    expect(await galatDari(penulis, `INSERT INTO tautan_hitung SELECT (jsonb_populate_record(t, jsonb_build_object('id', n.id, 'dipakai_pada', NULL,
        'kode_hash', encode(sha256(convert_to('pc:' || n.id::text, 'UTF8')), 'hex')))).* FROM tautan_hitung t, (SELECT gen_random_uuid() AS id) n
       WHERE t.id = $1`, [b.tautan_hitung_id]))
      .toBe("PT422:TULIS_LANGSUNG_DITOLAK: tautan_hitung");
    const dalamRutin = async (sql: string, p: unknown[]) => {
      await k.query("BEGIN");
      try {
        await k.query("SELECT set_config('pos.rutin', 'uji', true)");
        return await galatDari(k, sql, p);
      } finally {
        await k.query("ROLLBACK");
      }
    };
    // re-attributing a call (both columns, so the row rule holds) is the guard's refusal
    expect(await dalamRutin("UPDATE tautan_hitung SET penghitung_uid = $2, dibuat_oleh = $2 WHERE id = $1", [b.tautan_hitung_id, SENIOR]))
      .toMatch(/^PT422:KOLOM_TIDAK_BOLEH_DIUBAH: tautan_hitung\.(dibuat_oleh|penghitung_uid)$/);
    expect(await dalamRutin("UPDATE baris_hitung SET catatan = 'lain' WHERE id = $1", [b.id])).toBe("PT422:HANYA_TAMBAH: baris_hitung");
  });

  it("the count's state: closed OPNAME_TIDAK_TERBUKA {status: 'ditutup'}; reopened, counting works again; cancelled {status: 'dibatalkan'}; stock never moved", async () => {
    expect((await tutup(k, CV, op, { waktu: WIB("09:00", D1) })).ok).toBe(true);
    expect(await pc(KASIR, op, [r(B.X, "1", "Gudang")], "09:01"))
      .toMatchObject({ ok: false, kode: "OPNAME_TIDAK_TERBUKA", rincian: { stok_opname_id: op, status: "ditutup" } });
    expect((await tutup(k, CV, op, { waktu: WIB("09:02", D1) }, true)).ok).toBe(true);
    expect((await pc(KASIR, op, [r(B.X, "1", "Gudang")], "09:03")).ok).toBe(true);
    expect((await batalkan(k, CV, op, { waktu: WIB("09:04", D1) })).ok).toBe(true);
    expect(await pc(KASIR, op, [r(B.X, "1", "Gudang")], "09:05"))
      .toMatchObject({ ok: false, kode: "OPNAME_TIDAK_TERBUKA", rincian: { stok_opname_id: op, status: "dibatalkan" } });
    expect(await stokSemua()).toEqual(awal);
    expect((await jejakOpname(k)).hasil_opname).toBe(jejakAwal.hasil_opname);
  });
});

describe("[rev 3.22] (decision 292) a kasir revises any area: over phone links and recount links; a worked example approved from the reviser's rows", () => {
  const o = (jam: string) => ({ waktu: WIB(jam, D1) });
  const rb = (b: Brg, qty: string, area: string, jam: string) => ({ barang_id: b.id, satuan_jual_id: b.sj, qty, area, diketik_pada: WIB(jam, D1) });
  const area = async (op: string, a: string) => (await berlaku(op)).filter((x) => x.area === a).map((x) => [x.barang_id, x.qty, x.nama]);

  it("which send counts, per combination (count on the CV from 10:00; cancelled after, no stock moves)", async () => {
    const awal = await stokSemua();
    const op = await mulaiOk(k, CV, { area: ["Gudang", "Toko", "Teras", "Rak", "Lantai"], judul: "Opname revisi uji" }, o("10:00"));
    // a kasir over a used phone link (Gudang). The phone sent 3 dus of N (dus = 10 lembar): qty_dasar is 30 base units
    const gudang = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Penghitung Gudang" }, o("10:01"));
    await kirimOk(k, CV, gudang, [rb(B.X, "2", "Gudang", "10:04"), rb(B.N, "3", "Gudang", "10:04")], o("10:05"));
    const n = (await k.query("SELECT satuan, isi::text, qty::text, qty_dasar::text FROM baris_hitung WHERE tautan_hitung_id = $1 AND barang_id = $2",
      [gudang, B.N.id])).rows;
    expect(n).toEqual([{ satuan: "dus", isi: "10.000", qty: "3.000", qty_dasar: "30.000" }]);
    expect(await area(op, "Gudang")).toEqual([[B.X.id, "2.000", "Penghitung Gudang"], [B.N.id, "30.000", "Penghitung Gudang"]]);
    await pcOk(KASIR, op, [r(B.X, "4", "Gudang")], "10:10");
    expect(await area(op, "Gudang")).toEqual([[B.X.id, "4.000", "Kasir Uji"]]); // the phone's N no longer counts
    // a kasir over a recount link (Toko): a PC call ranks with recount links ([rev 3.22] decision 292), the newer counts
    const ulang = await buatTautanOk(k, CV, op, { area: ["Toko"], hitung_ulang: true, nama_penghitung: "Penghitung Ulang" }, o("10:11"));
    await kirimOk(k, CV, ulang, [rb(B.X, "1", "Toko", "10:14")], o("10:15"));
    expect(await area(op, "Toko")).toEqual([[B.X.id, "1.000", "Penghitung Ulang"]]);
    const pcToko = await pcOk(KASIR, op, [r(B.X, "3", "Toko")], "10:20");
    expect(await area(op, "Toko")).toEqual([[B.X.id, "3.000", "Kasir Uji"]]);
    // a regular phone link sending after a PC call (Teras): the link was made before the call (a regular link cannot be made
    // for an area a PC call holds, buat_tautan_hitung step 5); the call is accepted and still counts after the phone's send
    const teras = await buatTautanOk(k, CV, op, { area: ["Teras"], nama_penghitung: "Penghitung Teras" }, o("10:21"));
    await pcOk(KASIR, op, [r(B.Y, "2", "Teras")], "10:22");
    expect(await area(op, "Teras")).toEqual([[B.Y.id, "2.000", "Kasir Uji"]]);
    await kirimOk(k, CV, teras, [rb(B.Y, "6", "Teras", "10:24")], o("10:25"));
    expect(await area(op, "Teras")).toEqual([[B.Y.id, "2.000", "Kasir Uji"]]);
    // a later recount link over a PC call (Rak): the same class, the newer counts
    await pcOk(SENIOR, op, [r(B.M, "4", "Rak")], "10:26");
    const rak = await buatTautanOk(k, CV, op, { area: ["Rak"], hitung_ulang: true, nama_penghitung: "Penghitung Rak" }, o("10:27"));
    await kirimOk(k, CV, rak, [rb(B.M, "5", "Rak", "10:27")], o("10:28"));
    expect(await area(op, "Rak")).toEqual([[B.M.id, "5.000", "Penghitung Rak"]]);
    // three steps (Lantai): a regular link made first; a recount sends at 10:33 (1), a kasir's PC call at 10:34 (2), the
    // older regular link sends at 10:35 (3): the PC call counts (newest of the recount/PC class; a regular link never beats it)
    const lama = await buatTautanOk(k, CV, op, { area: ["Lantai"], nama_penghitung: "Penghitung Lama" }, o("10:31"));
    const ulangLantai = await buatTautanOk(k, CV, op, { area: ["Lantai"], hitung_ulang: true, nama_penghitung: "Penghitung Lantai" }, o("10:32"));
    await kirimOk(k, CV, ulangLantai, [rb(B.X, "1", "Lantai", "10:33")], o("10:33"));
    await pcOk(KASIR, op, [r(B.X, "2", "Lantai")], "10:34");
    await kirimOk(k, CV, lama, [rb(B.X, "9", "Lantai", "10:35")], o("10:35"));
    expect(await area(op, "Lantai")).toEqual([[B.X.id, "2.000", "Kasir Uji"]]);
    // the review: X = 4 (Gudang) + 3 (Toko) + 2 (Lantai) = 9, all the kasir's; Y = 2 (Teras, the kasir); M = 5 (Rak, the recount); N not counted
    const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    expect(v.find((y) => y.barang_id === B.X.id)).toMatchObject({ qty_hitung: "9.000", penghitung: "Kasir Uji" });
    expect(v.find((y) => y.barang_id === B.Y.id)).toMatchObject({ qty_hitung: "2.000", penghitung: "Kasir Uji" });
    expect(v.find((y) => y.barang_id === B.M.id)).toMatchObject({ qty_hitung: "5.000", penghitung: "Penghitung Rak" });
    expect(v.find((y) => y.barang_id === B.N.id)).toBeUndefined();
    expect((v[0]!.status_area as { status: string }[]).map((x) => x.status)).toEqual(["dihitung", "dihitung", "dihitung", "dihitung", "dihitung"]);
    // withdrawing the older recount of Toko changes nothing; withdrawing the kasir's Teras call gives Teras to the phone
    expect((await tarik(k, CV, ulang, o("10:36"))).ok).toBe(true);
    expect(await area(op, "Toko")).toEqual([[B.X.id, "3.000", "Kasir Uji"]]);
    expect((await bacaView(k, "VTautanHitung", "tautan_hitung_id = $1", [pcToko.data.tautan_hitung_id]))[0]).toMatchObject({ diketik_di_pc: true });
    const pcTeras = (await k.query("SELECT id::text FROM tautan_hitung WHERE stok_opname_id = $1 AND penghitung_uid IS NOT NULL AND area ? 'Teras'", [op])).rows;
    expect(pcTeras).toHaveLength(1);
    expect((await tarik(k, CV, pcTeras[0].id, o("10:37"))).ok).toBe(true);
    expect(await area(op, "Teras")).toEqual([[B.Y.id, "6.000", "Penghitung Teras"]]);
    expect((await batalkan(k, CV, op, o("10:40"))).ok).toBe(true);
    expect(await stokSemua()).toEqual(awal);
  });

  it("worked example: Gudang counted by the kasir, revised by the senior; the approval writes the senior's figures only", async () => {
    // two items of their own: P 10 in stock in one layer at Rp 5,000; Q 4 in one layer at Rp 7,000
    const P = await barangBaru(k, CV, { harga: 20000 });
    const Q = await barangBaru(k, CV, { harga: 20000 });
    await isiStok(k, CV, P.id, "10", 5000);
    await isiStok(k, CV, Q.id, "4", 7000);
    const op = await mulaiOk(k, CV, { area: ["Gudang"], judul: "Opname revisi hitung" }, o("11:00"));
    await pcOk(KASIR, op, [r(P, "7", "Gudang"), r(Q, "4", "Gudang")], "11:05"); // user 1: would be P -3 (-15,000), Q 0
    await pcOk(SENIOR, op, [r(P, "12", "Gudang"), r(Q, "3", "Gudang")], "11:10"); // user 2 revises the whole area
    const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    expect(v.map((y) => [y.barang_id, y.qty_hitung, y.penghitung, y.waktu_acuan]).sort()).toEqual([
      [P.id, "12.000", "Senior Uji", new Date(WIB("11:10"))], [Q.id, "3.000", "Senior Uji", new Date(WIB("11:10"))]].sort());
    expect((await tutup(k, CV, op, o("11:20"))).ok).toBe(true);
    const s = await setujui(k, CV, op, o("11:20"));
    expect(s.ok, JSON.stringify(s.rincian)).toBe(true);
    // by hand, from the senior's rows only:
    //   P: counted 12, system 10 -> selisih +2; found goods enter at the latest cost 5,000: 2 x 5,000 = +10,000
    //   Q: counted 3, system 4 -> selisih -1; taken from the oldest layer at 7,000: -1 x 7,000 = -7,000
    //   stock after: P 10 + 2 = 12, Q 4 - 1 = 3 (the kasir's 7 and 4 would have given P -3 x 5,000 = -15,000, Q 0)
    const h = async (b: string) => (await k.query(`SELECT qty_hitung::text, qty_sistem::text, selisih::text, nilai_selisih::int, penghitung
        FROM hasil_opname WHERE stok_opname_id = $1 AND barang_id = $2`, [op, b])).rows;
    expect(await h(P.id)).toEqual([{ qty_hitung: "12.000", qty_sistem: "10.000", selisih: "2.000", nilai_selisih: 10000, penghitung: "Senior Uji" }]);
    expect(await h(Q.id)).toEqual([{ qty_hitung: "3.000", qty_sistem: "4.000", selisih: "-1.000", nilai_selisih: -7000, penghitung: "Senior Uji" }]);
    expect([await stok(k, P.id), await stok(k, Q.id)]).toEqual(["12.000", "3.000"]);
    const nilai = (await k.query(`SELECT coalesce(sum(m.nilai), 0)::int AS n FROM mutasi_stok m JOIN hasil_opname h ON h.id = m.hasil_opname_id
       WHERE h.stok_opname_id = $1`, [op])).rows[0].n;
    expect(nilai).toBe(10000 - 7000);
  });
});

describe("[rev 3.22] (decision 292) a PC row may name a selling unit: an item with no selling unit in its base unit", () => {
  const o = (jam: string) => ({ waktu: WIB(jam, D1) });
  // N2: base unit lembar, sold only by the dus (10 lembar) and the pak (4 lembar); whole quantities. X2: an ordinary whole item.
  let N2 = { id: "", dus: "", pak: "" };
  let X2: Brg = { id: "", sj: "" };
  let op = "";
  beforeAll(async () => {
    const n = await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: null, kode: "UJI-PC-N2", nama: "Barang Uji Dus Pak",
      kategori: "Uji", satuan_dasar: "lembar" }, satuan: [{ id: null, satuan: "dus", isi: "10" }, { id: null, satuan: "pak", isi: "4" }] },
    { waktu: "2026-11-20T03:00:00.000Z" });
    const sj = n.data.satuan as { id: string; satuan: string }[];
    N2 = { id: n.data.barang.id, dus: sj.find((x) => x.satuan === "dus")!.id, pak: sj.find((x) => x.satuan === "pak")!.id };
    X2 = await barangBaru(k, CV, { harga: 20000 });
    await isiStok(k, CV, N2.id, "25", 2000); // 25 lembar at Rp 2,000 a lembar
    await isiStok(k, CV, X2.id, "5", 8000); // 5 at Rp 8,000
    op = await mulaiOk(k, CV, { area: ["Gudang"], judul: "Opname satuan PC" }, o("12:00"));
  });
  const satu = (kode: string, barang: string) => ({ ok: false, kode, rincian: { indeks: 1, baris: [{ indeks: 1, kode, barang_id: barang }] } });

  it("without a unit: SATUAN_TIDAK_VALID as before; another item's unit SATUAN_TIDAK_VALID; a part of a dus or pak QTY_HARUS_BULAT; nothing written", async () => {
    const a = await jejakOpname(k);
    expect(await pc(KASIR, op, [r(N2 as unknown as Brg, "30", "Gudang")], "12:01")).toMatchObject(satu("SATUAN_TIDAK_VALID", N2.id));
    expect(await pc(KASIR, op, [{ barang_id: N2.id, satuan_jual_id: X2.sj, qty: "3", area: "Gudang" }], "12:01")).toMatchObject(satu("SATUAN_TIDAK_VALID", N2.id));
    expect(await pc(KASIR, op, [{ barang_id: N2.id, satuan_jual_id: kunciBaru(), qty: "3", area: "Gudang" }], "12:01")).toMatchObject(satu("SATUAN_TIDAK_VALID", N2.id));
    expect(await pc(KASIR, op, [{ barang_id: N2.id, satuan_jual_id: N2.dus, qty: "0.5", area: "Gudang" }], "12:01")).toMatchObject(satu("QTY_HARUS_BULAT", N2.id));
    expect(await pc(KASIR, op, [{ barang_id: N2.id, satuan_jual_id: N2.pak, qty: "1.5", area: "Gudang" }], "12:01")).toMatchObject(satu("QTY_HARUS_BULAT", N2.id));
    expect(await pc(KASIR, op, [{ barang_id: N2.id, satuan_jual_id: N2.dus, qty: "1.25", area: "Gudang" }], "12:01")).toMatchObject(satu("QTY_HARUS_BULAT", N2.id));
    expect(await jejakOpname(k)).toMatchObject({ tautan_hitung: a.tautan_hitung, baris_hitung: a.baris_hitung });
  });

  it("the reviewer's sequence: a phone sends N 3 dus + X 2; a kasir resends N 3 dus + X 3 on the PC: accepted, stored as the phone stores it; the review shows N 30, X 3", async () => {
    const t = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Penghitung Gudang" }, o("12:02"));
    await kirimOk(k, CV, t, [{ barang_id: N2.id, satuan_jual_id: N2.dus, qty: "3", area: "Gudang", diketik_pada: WIB("12:04", D1) },
      { barang_id: X2.id, satuan_jual_id: X2.sj, qty: "2", area: "Gudang", diketik_pada: WIB("12:04", D1) }], o("12:05"));
    const j = await pcOk(KASIR, op, [{ barang_id: N2.id, satuan_jual_id: N2.dus, qty: "3", area: "Gudang" }, r(X2, "3", "Gudang")], "12:10");
    const b = (await k.query(`SELECT barang_id, satuan_jual_id, satuan, isi::text, qty::text, qty_dasar::text FROM baris_hitung
       WHERE tautan_hitung_id = $1 ORDER BY no_baris`, [j.data.tautan_hitung_id])).rows;
    expect(b).toEqual([
      { barang_id: N2.id, satuan_jual_id: N2.dus, satuan: "dus", isi: "10.000", qty: "3.000", qty_dasar: "30.000" },
      { barang_id: X2.id, satuan_jual_id: X2.sj, satuan: "lembar", isi: "1.000", qty: "3.000", qty_dasar: "3.000" }]);
    const v = await bacaView(k, "VTinjauOpname", "stok_opname_id = $1", [op]);
    expect(v.map((y) => [y.barang_id, y.qty_hitung, y.penghitung]).sort()).toEqual([[N2.id, "30.000", "Kasir Uji"], [X2.id, "3.000", "Kasir Uji"]].sort());
  });

  it("an inactive unit is accepted, as kirim_hitung accepts it; worked example: the approval writes N +7 (+14,000) and X -2 (-16,000)", async () => {
    // the pak switched off: kirim_hitung checks only that the unit is the item's, active or not; so does kirim_hitung_pc
    await aksiOk(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: N2.id, kode: "UJI-PC-N2", nama: "Barang Uji Dus Pak", kategori: "Uji",
      satuan_dasar: "lembar" }, satuan: [{ id: N2.dus, satuan: "dus", isi: "10" }, { id: N2.pak, satuan: "pak", isi: "4", aktif: false }] }, o("12:11"));
    expect((await k.query("SELECT aktif FROM satuan_jual WHERE id = $1", [N2.pak])).rows[0].aktif).toBe(false);
    // the final count of Gudang: N 2 dus + 3 pak (two rows, they add up: 20 + 12 = 32 lembar), X 3
    await pcOk(SENIOR, op, [{ barang_id: N2.id, satuan_jual_id: N2.dus, qty: "2", area: "Gudang" },
      { barang_id: N2.id, satuan_jual_id: N2.pak, qty: "3", area: "Gudang" }, r(X2, "3", "Gudang")], "12:15");
    expect((await tutup(k, CV, op, o("12:20"))).ok).toBe(true);
    const s = await setujui(k, CV, op, o("12:20"));
    expect(s.ok, JSON.stringify(s.rincian)).toBe(true);
    // by hand:
    //   N: counted 2 x 10 + 3 x 4 = 32 lembar, system 25 -> selisih +7; found goods at the latest cost 2,000: 7 x 2,000 = +14,000
    //   X: counted 3, system 5 -> selisih -2; from the oldest layer at 8,000: -2 x 8,000 = -16,000
    //   stock after: N 32, X 3; total value -2,000
    const h = async (b: string) => (await k.query(`SELECT qty_hitung::text, qty_sistem::text, selisih::text, nilai_selisih::int
        FROM hasil_opname WHERE stok_opname_id = $1 AND barang_id = $2`, [op, b])).rows;
    expect(await h(N2.id)).toEqual([{ qty_hitung: "32.000", qty_sistem: "25.000", selisih: "7.000", nilai_selisih: 14000 }]);
    expect(await h(X2.id)).toEqual([{ qty_hitung: "3.000", qty_sistem: "5.000", selisih: "-2.000", nilai_selisih: -16000 }]);
    expect([await stok(k, N2.id), await stok(k, X2.id)]).toEqual(["32.000", "3.000"]);
    const nilai = (await k.query(`SELECT coalesce(sum(m.nilai), 0)::int AS n FROM mutasi_stok m JOIN hasil_opname h ON h.id = m.hasil_opname_id
       WHERE h.stok_opname_id = $1`, [op])).rows[0].n;
    expect(nilai).toBe(14000 - 16000);
  });
});

describe("[rev 3.22] (decision 292) berlaku_sebelum: a PC call states the count it replaces; the database refuses it when the area was counted again meanwhile", () => {
  const o = (jam: string) => ({ waktu: WIB(jam, D1) });
  let op = "";
  type Sebelum = Record<string, string | null>;
  /** kirim_hitung_pc with berlaku_sebelum (absent when `sebelum` is undefined) */
  const pcS = (uid: string, baris: BarisPc[], jam: string, sebelum: unknown, opsi: { kunci?: string; klien?: pg.Client } = {}) =>
    aksi(opsi.klien ?? k, uid, CV, "kirim_hitung_pc", { versi: 1, stok_opname_id: op, baris, ...(sebelum === undefined ? {} : { berlaku_sebelum: sebelum }) },
      { waktu: WIB(jam, D1), kunci: opsi.kunci });
  const pcSOk = async (...a: Parameters<typeof pcS>): Promise<string> => {
    const j = await pcS(...a);
    if (!j.ok) throw new Error(`kirim_hitung_pc: ${j.kode} ${JSON.stringify(j.rincian)}`);
    return j.data.tautan_hitung_id;
  };
  const bentrok = (area: string, nama: string | null, id: string | null, jam: string | null) => ({ ok: false, kode: "TAUTAN_AREA_BENTROK",
    rincian: { area, nama_penghitung: nama, tautan_hitung_id: id, dipakai_pada: jam === null ? null : WIB(jam, D1) } });
  /** a refusal's code and rincian, exactly */
  const inti = (j: Jawaban) => ({ ok: j.ok, kode: j.kode, rincian: j.rincian });
  const efektif = async (area: string) => (await k.query("SELECT DISTINCT tautan_hitung_id AS t FROM _baris_hitung_berlaku($1) WHERE area = $2", [op, area])).rows
    .map((x) => x.t);
  const ditulis = async () => { const j = await jejakOpname(k); return [j.tautan_hitung, j.baris_hitung]; };
  let g = ["", "", "", ""];

  beforeAll(async () => {
    op = await mulaiOk(k, CV, { area: ["Gudang", "Toko", "Rak"], judul: "Opname berlaku sebelum" }, o("13:00"));
  });

  it("matching: null on an uncounted area, then the current link's id: saved", async () => {
    g[0] = await pcSOk(KASIR, [r(B.X, "1", "Gudang")], "13:01", { Gudang: null } satisfies Sebelum);
    g[1] = await pcSOk(KASIR, [r(B.X, "2", "Gudang")], "13:02", { Gudang: g[0] });
    expect(await efektif("Gudang")).toEqual([g[1]]);
  });

  it("stale after another user's call: TAUTAN_AREA_BENTROK naming that user's call; nothing written; the same key again gives the same refusal; the current id then saves", async () => {
    g[2] = await pcSOk(SENIOR, [r(B.X, "3", "Gudang")], "13:03", { Gudang: g[1] }); // the senior revises meanwhile
    const a = await ditulis();
    const kunci = kunciBaru();
    const harap = bentrok("Gudang", "Senior Uji", g[2], "13:03");
    expect(inti(await pcS(KASIR, [r(B.X, "9", "Gudang")], "13:04", { Gudang: g[1] }, { kunci }))).toEqual(harap);
    expect(await ditulis()).toEqual(a);
    // a refusal is not final (4.2): the same key and payload run again and are refused the same way
    expect(inti(await pcS(KASIR, [r(B.X, "9", "Gudang")], "13:05", { Gudang: g[1] }, { kunci }))).toEqual(harap);
    expect(await ditulis()).toEqual(a);
    g[3] = await pcSOk(KASIR, [r(B.X, "9", "Gudang")], "13:06", { Gudang: g[2] });
    expect(await efektif("Gudang")).toEqual([g[3]]);
  });

  it("null expected but the area is counted now: TAUTAN_AREA_BENTROK with that count", async () => {
    const t = await pcSOk(SENIOR, [r(B.Y, "1", "Toko")], "13:07", undefined);
    expect(inti(await pcS(KASIR, [r(B.Y, "2", "Toko")], "13:08", { Toko: null }))).toEqual(bentrok("Toko", "Senior Uji", t, "13:07"));
    // the expected link withdrawn: the area has no count now, so the rincian is all null
    expect((await tarik(k, CV, t, o("13:09"))).ok).toBe(true);
    expect(inti(await pcS(KASIR, [r(B.Y, "2", "Toko")], "13:10", { Toko: t }))).toEqual(bentrok("Toko", null, null, null));
    // the expected link withdrawn and the area fallen back to an older link: that older link is named
    expect((await tarik(k, CV, g[3], o("13:11"))).ok).toBe(true);
    expect(await efektif("Gudang")).toEqual([g[2]]);
    expect(inti(await pcS(KASIR, [r(B.X, "9", "Gudang")], "13:12", { Gudang: g[3] }))).toEqual(bentrok("Gudang", "Senior Uji", g[2], "13:03"));
  });

  it("two areas, only the second stale (in the count's order): refused for that area; nothing written for either", async () => {
    const rak = await pcSOk(SENIOR, [r(B.M, "1", "Rak")], "13:13", undefined);
    const a = await ditulis();
    // payload order Rak, Gudang; the count's order Gudang, Toko, Rak: Gudang matches, Rak is stale
    expect(inti(await pcS(KASIR, [r(B.M, "2", "Rak"), r(B.X, "4", "Gudang")], "13:14", { Rak: null, Gudang: g[2] })))
      .toEqual(bentrok("Rak", "Senior Uji", rak, "13:13"));
    expect(await ditulis()).toEqual(a);
    // both stale: the first in the count's order is named
    expect(inti(await pcS(KASIR, [r(B.M, "2", "Rak"), r(B.X, "4", "Gudang")], "13:14", { Rak: null, Gudang: g[1] })))
      .toEqual(bentrok("Gudang", "Senior Uji", g[2], "13:03"));
    expect(await ditulis()).toEqual(a);
  });

  it("two users racing with the same expected id: exactly one saves, the other is TAUTAN_AREA_BENTROK naming it", async () => {
    const lama = (await efektif("Gudang"))[0];
    const [k1, k2] = [await db.bukaLagi(), await db.bukaLagi()];
    await k1.query("BEGIN");
    const j1 = await pcS(KASIR, [r(B.X, "5", "Gudang")], "13:20:00", { Gudang: lama }, { klien: k1 }); // holds the store lock
    const p2 = pcS(SENIOR, [r(B.X, "6", "Gudang")], "13:20:01", { Gudang: lama }, { klien: k2 }); // waits for it
    await tidur(300);
    await k1.query("COMMIT");
    const j2 = await p2;
    expect(j1.ok).toBe(true);
    expect(inti(j2)).toEqual(bentrok("Gudang", "Kasir Uji", j1.data.tautan_hitung_id, "13:20:00"));
    expect(await efektif("Gudang")).toEqual([j1.data.tautan_hitung_id]);
  });

  it("absent: no comparison, as before (phone and older clients)", async () => {
    const t = await pcSOk(SENIOR, [r(B.X, "7", "Gudang")], "13:21", undefined);
    expect(await efektif("Gudang")).toEqual([t]);
  });

  it.for([
    ["an array", [], "berlaku_sebelum"],
    ["a string", "x", "berlaku_sebelum"],
    ["null", null, "berlaku_sebelum"],
    ["a value that is not a uuid", { Gudang: "abc" }, "berlaku_sebelum.Gudang"],
    ["a numeric value", { Gudang: 5 }, "berlaku_sebelum.Gudang"],
    ["an area of the call missing", {}, "berlaku_sebelum.Gudang"],
    ["an area not in the call", { Gudang: null, Rak: null }, "berlaku_sebelum.Rak"],
    ["an untrimmed key", { " Gudang": null, Gudang: null }, "berlaku_sebelum. Gudang"],
  ] as const)("malformed: %s (%j) is MUATAN_TIDAK_VALID {kolom: %s}; nothing written", async ([_n, sebelum, kolom]) => {
    const a = await ditulis();
    expect(await pcS(KASIR, [r(B.X, "1", "Gudang")], "13:30", sebelum)).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
    expect(await ditulis()).toEqual(a);
  });

  it("zod: berlaku_sebelum an object of uuid or null; an array, null, a string or a bad id refused", () => {
    const m = (sebelum: unknown) => ({ versi: 1, stok_opname_id: op, baris: [r(B.X, "1", "Gudang")], berlaku_sebelum: sebelum });
    expect(MUATAN.kirim_hitung_pc!.safeParse(m({ Gudang: null, Toko: kunciBaru() })).success).toBe(true);
    for (const x of [[], null, "x", { Gudang: "abc" }, { Gudang: 5 }]) expect(MUATAN.kirim_hitung_pc!.safeParse(m(x)).success, JSON.stringify(x)).toBe(false);
  });

  afterAll(async () => {
    if (op) await batalkan(k, CV, op, o("13:40"));
  });
});

describe("twin counts: PC calls on the CV and phone links on TOKO2 with the same numbers approve to the same figures", () => {
  let opCv = "", opT2 = "";
  const o = (jam: string) => ({ waktu: WIB(jam, D2) });
  /** per item (X, M, Y), what the approval wrote: hasil_opname, its movements and the item's layers */
  const tulisan = async (op: string, peta: Record<string, Brg>) => {
    const hasil = [];
    for (const n of ["X", "M", "Y"]) {
      const b = peta[n]!.id;
      const h = (await k.query(`SELECT qty_hitung::text, qty_sistem::text, selisih::text, nilai_selisih::int, sumber, penghitung, waktu_acuan,
          rincian_area FROM hasil_opname WHERE stok_opname_id = $1 AND barang_id = $2`, [op, b])).rows;
      const m = (await k.query(`SELECT m.jenis, m.qty::text, m.nilai::int, m.biaya_satuan::int, m.waktu, m.tanggal::text, m.terbuka
          FROM mutasi_stok m JOIN hasil_opname h ON h.id = m.hasil_opname_id WHERE h.stok_opname_id = $1 AND m.barang_id = $2
         ORDER BY m.qty, m.nilai`, [op, b])).rows;
      const l = (await k.query(`SELECT sumber, tanggal_masuk::text, qty_masuk::text, qty_sisa::text, biaya_satuan::int FROM lapisan_stok
         WHERE barang_id = $1 ORDER BY tanggal_masuk, dibuat_pada, qty_masuk`, [b])).rows;
      hasil.push({ n, h, m, l, stok: await stok(k, b) });
    }
    return hasil;
  };

  it("the same counts, sent at the same times, give the same hasil_opname, movements, layers and answer", async () => {
    opCv = await mulaiOk(k, CV, { area: ["Gudang", "Toko"], judul: "Kembar PC" }, o("09:00"));
    opT2 = await mulaiOk(k, TOKO2, { area: ["Gudang", "Toko"], judul: "Kembar tautan" }, o("09:00"));
    // the CV: two counters on the PC
    await pcOk(KASIR, opCv, [r(B.X, "3", "Gudang"), r(B.M, "12.5", "Gudang")], "10:00", { tgl: D2 });
    await pcOk(SENIOR, opCv, [r(B.X, "1", "Toko"), r(B.Y, "5", "Toko")], "10:00", { tgl: D2 });
    // TOKO2: the same numbers on two phone links named as the two users, typed and sent at the same instants
    const l1 = await buatTautanOk(k, TOKO2, opT2, { area: ["Gudang"], nama_penghitung: "Kasir Uji" }, o("09:50"));
    const l2 = await buatTautanOk(k, TOKO2, opT2, { area: ["Toko"], nama_penghitung: "Senior Uji" }, o("09:50"));
    const rb = (b: Brg, qty: string, area: string) => ({ barang_id: b.id, satuan_jual_id: b.sj, qty, area, diketik_pada: WIB("10:00", D2) });
    await kirimOk(k, TOKO2, l1, [rb(T2.X!, "3", "Gudang"), rb(T2.M!, "12.5", "Gudang")], o("10:00"));
    await kirimOk(k, TOKO2, l2, [rb(T2.X!, "1", "Toko"), rb(T2.Y!, "5", "Toko")], o("10:00"));
    // nothing moved before the approval
    expect(await stokSemua()).toEqual(["7.000", "10.000", "5.000"]);
    for (const [toko, op] of [[CV, opCv], [TOKO2, opT2]] as const) expect((await tutup(k, toko, op, o("11:00"))).ok).toBe(true);
    const sCv = await setujui(k, CV, opCv, o("11:00"));
    const sT2 = await setujui(k, TOKO2, opT2, o("11:00"));
    expect([sCv.ok, sT2.ok], JSON.stringify([sCv.rincian, sT2.rincian])).toEqual([true, true]);
    expect(sCv.data.ringkasan).toEqual(sT2.data.ringkasan);
    expect(sCv.peringatan).toEqual(sT2.peringatan);
    const tanpaId = (h: { barang_id: string; kode: string; nama: string }[], peta: Record<string, Brg>) =>
      h.map(({ barang_id, kode: _k, nama: _n, ...x }) => ({ n: Object.keys(peta).find((y) => peta[y]!.id === barang_id), ...x }))
        .sort((a, b) => String(a.n).localeCompare(String(b.n)));
    expect(tanpaId(sCv.data.hasil, B)).toEqual(tanpaId(sT2.data.hasil, T2));
    const [a, b] = [await tulisan(opCv, B), await tulisan(opT2, T2)];
    expect(a).toEqual(b);
    // the figures themselves (by hand): X 4 counted, 7 in stock: −3 from the oldest layer at 10,000 = −30,000; M 12.5 against 10:
    // +2.5 at the latest cost 3,000 = 7,500; Y 5 = 5
    expect(a.map((x) => [x.n, x.h[0].selisih, x.h[0].nilai_selisih, x.stok])).toEqual([
      ["X", "-3.000", -30000, "4.000"], ["M", "2.500", 7500, "12.500"], ["Y", "0.000", 0, "5.000"]]);
    expect(a[0]!.h[0].penghitung).toBe("Kasir Uji, Senior Uji");
    expect(a[0]!.l.map((x) => x.qty_sisa)).toEqual(["0.000", "4.000"]);
  });

  it("an approved count takes no more: OPNAME_TIDAK_TERBUKA {status: 'disetujui'}", async () => {
    expect(await pc(KASIR, opCv, [r(B.X, "1", "Gudang")], "11:05", { tgl: D2 }))
      .toMatchObject({ ok: false, kode: "OPNAME_TIDAK_TERBUKA", rincian: { status: "disetujui" } });
  });
});

describe("[rev 3.21 review] limits, on TOKO2: 100 PC calls per count; 1,500 rows with full notes fit the envelope", () => {
  const o = (jam: string) => ({ waktu: WIB(jam, D2) });
  it("the 101st PC call of a count is TAUTAN_TERLALU_BANYAK {stok_opname_id, batas: 100}; nothing written; phone links keep their own 30", async () => {
    const op = await mulaiOk(k, TOKO2, { area: ["Gudang"], judul: "Batas PC" }, o("12:00"));
    for (let i = 0; i < 100; i++) await pcOk(PEMILIK, op, [r(T2.X!, String(i), "Gudang")], "12:01", { toko: TOKO2, tgl: D2 });
    const a = await jejakOpname(k);
    expect(await pc(PEMILIK, op, [r(T2.X!, "1", "Gudang")], "12:02", { toko: TOKO2, tgl: D2 }))
      .toMatchObject({ ok: false, kode: "TAUTAN_TERLALU_BANYAK", rincian: { stok_opname_id: op, batas: 100 } });
    expect(await jejakOpname(k)).toMatchObject({ tautan_hitung: a.tautan_hitung, baris_hitung: a.baris_hitung });
    expect((await buatTautan(k, TOKO2, op, { area: ["Gudang"], hitung_ulang: true }, o("12:02"))).ok).toBe(true);
    expect((await batalkan(k, TOKO2, op, o("12:03"))).ok).toBe(true);
  });

  it(`1,500 rows with ${CATATAN_HITUNG_PC_MAKS}-character notes and the longest quantity and area are accepted; one byte over the envelope is MUATAN_TERLALU_BESAR`, async () => {
    expect(CATATAN_HITUNG_PC_MAKS).toBe(80);
    const area = "Gudang belakang dekat pintu samping kiri";
    expect(area).toHaveLength(40);
    const op = await mulaiOk(k, TOKO2, { area: [area], judul: "Batas ukuran" }, o("12:10"));
    const baris = Array.from({ length: 1500 }, (_x, i) => r(T2.M!, "99999999999.5", area, `${String(i).padStart(4, "0")} `.padEnd(80, "c")));
    const m = { versi: 1, stok_opname_id: op, baris };
    expect(MUATAN.kirim_hitung_pc!.safeParse(m).success).toBe(true);
    const ukuran = async (x: unknown) => Number((await k.query("SELECT octet_length($1::jsonb::text) AS n", [JSON.stringify(x)])).rows[0].n);
    const n = await ukuran(m);
    expect(n).toBeGreaterThan(262144); // more than any other action may carry ...
    expect(n).toBeLessThanOrEqual(393216); // ... within kirim_hitung's cap
    const kirim = (x: unknown, jam: string) => aksi(k, PEMILIK, TOKO2, "kirim_hitung_pc", x, { waktu: WIB(jam, D2) });
    const j = await kirim(m, "12:11");
    expect(j.ok, JSON.stringify(j.rincian)).toBe(true);
    expect(j.data.jumlah_baris).toBe(1500);
    // padded with an extra key to exactly the cap, then one byte more
    const isi = (L: number) => ({ ...m, isi: "p".repeat(L) });
    const L = 393216 - (await ukuran(isi(0)));
    expect(await ukuran(isi(L))).toBe(393216);
    expect((await kirim(isi(L + 1), "12:12")).kode).toBe("MUATAN_TERLALU_BESAR");
    expect((await kirim(isi(L), "12:12")).kode).not.toBe("MUATAN_TERLALU_BESAR");
    expect((await batalkan(k, TOKO2, op, o("12:13"))).ok).toBe(true);
  });
});

describe("packages/kontrak", () => {
  it("every accepted kirim_hitung_pc payload parses with MUATAN.kirim_hitung_pc", async () => {
    const m = (await k.query("SELECT muatan FROM permintaan_aksi WHERE aksi = 'kirim_hitung_pc' AND hasil = 'ok'")).rows;
    expect(m.length).toBeGreaterThan(10);
    expect(m.filter((x) => !MUATAN.kirim_hitung_pc!.safeParse(x.muatan).success)).toEqual([]);
  });
});
