// Laporan stok opname (VLaporanOpname, VLaporanOpnameBaris, VLaporanOpnameNilai): spec 8.4, phase R5 of docs/PLAN.md;
// the views' SQL read from schema.gql. A partial count over two areas with a recount link (an item found in both
// areas is added up; the recount replaces the first Toko link), approved, then the recount link withdrawn after the
// approval (the report keeps the rows the approval used); a count closed, reopened and cancelled; a full count with
// the uncounted items set to zero ('tidak_dihitung_nol'); the opening count of the second store ('awal': no
// comparison, no value). Every figure is hasil_opname as written and the values equal the opname movements; the
// laporan views carry no value; a past count is unchanged by a later one; the two stores apart. Every name and figure
// here is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type DbUji, PERAN_PENULIS_UJI } from "./hitung-bantu.ts";
import { BRG, CV, PEMILIK, SJ, TOKO2, isiUji } from "./isi-uji.ts";
import { isiStok } from "./jual-bantu.ts";
import { barangBaru } from "./beli-bantu.ts";
import { muatOk, muatanStok } from "./saldo-bantu.ts";
import {
  type BarisKirim, WIB, batalkan, buatTautanOk, kirimOk, mulaiOk, pada, setujui, stok, tarik, tutup,
} from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const D1 = "2027-01-05", D2 = "2027-01-06", D3 = "2027-01-07";
const B: Record<string, { id: string; sj: string }> = {};
/** Count 1 and its owner-only rows after approval, read again after count 3. */
let OP1 = "";
let NILAI1: J[] = [];

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const sqlView = (nama: string) => new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
const TANGGAL = ["tanggal", "tanggal_disetujui"];
const WAKTU = ["dimulai_pada", "ditutup_pada", "disetujui_pada", "dibatalkan_pada", "waktu_acuan", "diterima_pada"];
const TEKS = ["kode", "judul", "catatan", "alasan_dibatalkan", "nama"];
const iso = (x: unknown) => (x == null ? x : new Date(x as string).toISOString());
/** The rows of a view: dates as text, instants as ISO text (UTC), every bigint as a number. */
async function baris(nama: string, where = "true", args: unknown[] = []): Promise<J[]> {
  const kol = (await k.query(`SELECT * FROM (${sqlView(nama)}) v LIMIT 0`)).fields.map((f) => f.name);
  const r = await k.query(`SELECT ${kol.map((c) => (TANGGAL.includes(c) ? `v.${c}::text AS ${c}` : `v.${c}`)).join(", ")}
    FROM (${sqlView(nama)}) v WHERE ${where}`, args);
  return r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([a, b]) => {
    if (WAKTU.includes(a)) return [a, iso(b)];
    if (a === "rincian_area" && Array.isArray(b)) return [a, b.map((e: J) => ({ ...e, diterima_pada: iso(e.diterima_pada) }))];
    return [a, typeof b === "string" && /^-?\d+$/.test(b) && !TEKS.includes(a) ? Number(b) : b];
  })));
}
const pilih = (x: J, kunci: readonly string[]) => Object.fromEntries(kunci.map((a) => [a, x[a]]));
const per = (r: J[]) => Object.fromEntries(r.map((x) => [x.barang_id as string, x]));
const bk = (b: { id: string; sj: string }, qty: string, area: string, jam: string, tgl = D1): BarisKirim =>
  ({ barang_id: b.id, satuan_jual_id: b.sj, qty, area, diketik_pada: WIB(jam, tgl) });
/** Σ mutasi_stok.nilai per hasil_opname row of a count: the value its movements carry. */
async function nilaiMutasi(op: string): Promise<Record<string, number>> {
  const r = await k.query(`SELECT h.barang_id, coalesce(sum(m.nilai), 0)::int AS n FROM hasil_opname h
    LEFT JOIN mutasi_stok m ON m.hasil_opname_id = h.id WHERE h.stok_opname_id = $1 GROUP BY h.barang_id`, [op]);
  return Object.fromEntries(r.rows.map((x) => [x.barang_id, x.n]));
}

beforeAll(async () => {
  db = await isiUji("laporan_opname");
  k = db.klien;
  // the CV's opening load (trip 20 @150,000, kabel 50 m @7,000) starts the store; TOKO2 stays unloaded for its 'awal' count
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }, { kode: "UJI-KBL", qty: "50", biaya: 7000 }]));
  for (const n of ["A", "C", "D", "E"]) B[n] = await barangBaru(k, CV, { harga: 20000 });
  await isiStok(k, CV, B.A.id, "50", 10000);
  await isiStok(k, CV, B.C.id, "15", 4000);
  await isiStok(k, CV, B.D.id, "3", 10000, "2026-11-25T03:00:00.000Z");
  await isiStok(k, CV, B.D.id, "4", 12000, "2026-11-26T03:00:00.000Z");
  await isiStok(k, CV, B.E.id, "5", 8000);
});
afterAll(async () => {
  await db?.tutup();
});

describe("count 1 (partial, D1): two areas, a recount, approved; the recount link withdrawn afterwards", () => {
  let op = "";
  const L: Record<string, string> = {};

  it("while open and closed: status, ditutup_pada, nothing approved yet; no item rows", async () => {
    op = await mulaiOk(k, CV, { area: ["Gudang", "Toko"], judul: "Opname Januari Uji", lengkap: false }, pada("07:30"));
    L.andi = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Andi Uji" }, pada("07:40"));
    L.budi = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Budi Uji" }, pada("07:41"));
    await kirimOk(k, CV, L.andi, [bk(B.A, "47", "Gudang", "10:00"), bk(B.C, "10", "Gudang", "10:00"), bk(B.D, "2", "Gudang", "10:00"),
      bk(B.E, "5", "Gudang", "10:00")], pada("10:05"));
    await kirimOk(k, CV, L.budi, [bk(B.C, "5", "Toko", "11:00")], pada("11:05"));
    L.citra = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Citra Uji", hitung_ulang: true }, pada("11:20"));
    await kirimOk(k, CV, L.citra, [bk(B.C, "6", "Toko", "11:30")], pada("11:35"));
    const [a] = await baris("VLaporanOpname", "stok_opname_id = $1", [op]);
    expect(a).toMatchObject({ toko_id: CV, judul: "Opname Januari Uji", jenis: "stok", lengkap: false, area: '["Gudang", "Toko"]',
      tanggal: D1, status: "dibuka", dimulai_oleh: PEMILIK, dimulai_oleh_nama: "Pemilik Uji", dimulai_pada: WIB("07:30"),
      ditutup_pada: null, disetujui_oleh: null, disetujui_pada: null, tanggal_disetujui: null, jumlah_barang: null, jumlah_selisih: null });
    expect((await tutup(k, CV, op, pada("15:00"))).ok).toBe(true);
    const [b] = await baris("VLaporanOpname", "stok_opname_id = $1", [op]);
    expect(b).toMatchObject({ status: "ditutup", ditutup_pada: WIB("15:00"), jumlah_barang: null });
    expect(await baris("VLaporanOpnameBaris", "stok_opname_id = $1", [op])).toEqual([]);
    expect(await baris("VLaporanOpnameNilai", "stok_opname_id = $1", [op])).toEqual([]);
  });

  it("approved at 16:00: A −3 (−30,000), C +1 (+4,000), D −5 (−54,000), E 0; totals 4,000 / 84,000 / −80,000", async () => {
    const j = await setujui(k, CV, op, pada("16:00"));
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const [o] = await baris("VLaporanOpname", "stok_opname_id = $1", [op]);
    expect(o).toMatchObject({ status: "disetujui", ditutup_pada: WIB("15:00"), disetujui_oleh: PEMILIK, disetujui_oleh_nama: "Pemilik Uji",
      disetujui_pada: WIB("16:00"), tanggal_disetujui: D1, dibatalkan_pada: null, jumlah_barang: 4, jumlah_selisih: 3 });
    // the audit row of the approval carries the same counts
    const au = await k.query("SELECT sesudah FROM log_audit WHERE aksi = 'setujui_opname' AND rekaman_id = $1", [op]);
    expect(au.rows[0].sesudah).toMatchObject({ jumlah_barang: o.jumlah_barang, jumlah_selisih: o.jumlah_selisih });

    const v = per(await baris("VLaporanOpnameBaris", "stok_opname_id = $1", [op]));
    expect(Object.keys(v).sort()).toEqual([B.A.id, B.C.id, B.D.id, B.E.id].sort());
    expect(v[B.A.id]).toMatchObject({ judul: "Opname Januari Uji", jenis: "stok", tanggal_disetujui: D1, disetujui_pada: WIB("16:00"),
      sumber: "dihitung", qty_hitung: "47.000", qty_sistem: "50.000", selisih: "-3.000", ada_selisih: true, waktu_acuan: WIB("10:00"),
      penghitung: "Andi Uji", area: "Gudang", diterima_pada: WIB("10:05"),
      rincian_area: [{ area: "Gudang", qty: "47.000", penghitung: "Andi Uji", diterima_pada: WIB("10:05") }] });
    // C: Gudang 10 (Andi) + Toko 6 (the recount by Citra replaces Budi's 5) = 16 against 15 at 11:30
    expect(v[B.C.id]).toMatchObject({ qty_hitung: "16.000", qty_sistem: "15.000", selisih: "1.000", ada_selisih: true,
      waktu_acuan: WIB("11:30"), penghitung: "Andi Uji, Citra Uji", area: "Gudang, Toko", diterima_pada: WIB("11:35"),
      rincian_area: [{ area: "Gudang", qty: "10.000", penghitung: "Andi Uji", diterima_pada: WIB("10:05") },
        { area: "Toko", qty: "6.000", penghitung: "Citra Uji", diterima_pada: WIB("11:35") }] });
    expect(v[B.D.id]).toMatchObject({ qty_hitung: "2.000", qty_sistem: "7.000", selisih: "-5.000", ada_selisih: true });
    expect(v[B.E.id]).toMatchObject({ qty_hitung: "5.000", qty_sistem: "5.000", selisih: "0.000", ada_selisih: false });
    // the laporan view has no value column
    expect(Object.keys(v[B.A.id]).filter((c) => c.startsWith("nilai"))).toEqual([]);

    const n = per(await baris("VLaporanOpnameNilai", "stok_opname_id = $1", [op]));
    // A: 3 out of the 50 @10,000 layer; D: 5 out of 3 @10,000 + 2 of 4 @12,000 = 54,000; C: 1 at the latest cost 4,000
    expect(Object.fromEntries(Object.entries(n).map(([id, x]) => [id, x.nilai_selisih])))
      .toEqual({ [B.A.id]: -30000, [B.C.id]: 4000, [B.D.id]: -54000, [B.E.id]: 0 });
    expect(Object.fromEntries(Object.entries(n).map(([id, x]) => [id, x.nilai_selisih]))).toEqual(await nilaiMutasi(op));
    for (const x of Object.values(n)) {
      expect(x).toMatchObject({ nilai_plus: 4000, nilai_minus: 84000, nilai_selisih_opname: -80000 });
      // the Nilai view repeats every laporan column as it is there
      const { nilai_selisih: _a, nilai_plus: _b, nilai_minus: _c, nilai_selisih_opname: _d, ...lain } = x;
      expect(lain).toEqual(v[x.barang_id]);
    }
    expect(j.data.ringkasan).toMatchObject({ nilai_plus: 4000, nilai_minus: 84000, nilai_selisih: -80000 });
  });

  it("the recount link withdrawn after the approval: the report keeps the rows the approval used", async () => {
    const sebelum = await baris("VLaporanOpnameNilai", "stok_opname_id = $1", [op]);
    expect((await tarik(k, CV, L.citra, pada("16:30"))).ok).toBe(true);
    // the effective rows now (no time) would take Budi's 5 again; the report reads them as at the approval
    const r = await k.query("SELECT t.nama_penghitung, b.qty_dasar::text AS qty FROM _baris_hitung_berlaku($1) b JOIN tautan_hitung t ON t.id = b.tautan_hitung_id WHERE b.barang_id = $2 AND b.area = 'Toko'", [op, B.C.id]);
    expect(r.rows).toEqual([{ nama_penghitung: "Budi Uji", qty: "5.000" }]);
    expect(await baris("VLaporanOpnameNilai", "stok_opname_id = $1", [op])).toEqual(sebelum);
    OP1 = op;
    NILAI1 = sebelum;   // count 3 (below) zeroes C, D and E on D3; read again there
  });
});

describe("count 2 (D2): closed, reopened and cancelled", () => {
  it("dibatalkan with its reason; ditutup_pada NULL after dibuka_lagi; nothing approved, no item rows", async () => {
    const o = (jam: string) => pada(jam, D2);
    const op = await mulaiOk(k, CV, { area: ["Gudang"], judul: "Opname batal uji" }, o("08:00"));
    expect((await tutup(k, CV, op, o("08:30"))).ok).toBe(true);
    expect((await tutup(k, CV, op, o("08:40"), true)).ok).toBe(true);
    expect((await batalkan(k, CV, op, o("09:00"), "Salah mulai uji")).ok).toBe(true);
    const [a] = await baris("VLaporanOpname", "stok_opname_id = $1", [op]);
    expect(a).toMatchObject({ tanggal: D2, status: "dibatalkan", ditutup_pada: null, disetujui_oleh: null, disetujui_pada: null,
      tanggal_disetujui: null, dibatalkan_pada: WIB("09:00", D2), alasan_dibatalkan: "Salah mulai uji", jumlah_barang: null,
      jumlah_selisih: null });
    expect(await baris("VLaporanOpnameBaris", "stok_opname_id = $1", [op])).toEqual([]);
  });
});

describe("count 3 (full, D3): the uncounted items set to zero", () => {
  it("A counted equal; trip, kabel, C, D, E 'tidak_dihitung_nol'; values from the layers; totals 0 / 3,478,000", async () => {
    const o = (jam: string) => pada(jam, D3);
    const op = await mulaiOk(k, CV, { judul: "Opname lengkap uji", lengkap: true, area: ["Gudang"] }, o("08:40"));
    const l = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Dewi Uji" }, o("08:45"));
    await kirimOk(k, CV, l, [bk(B.A, "47", "Gudang", "08:50", D3)], o("08:55"));
    expect((await tutup(k, CV, op, o("09:00"))).ok).toBe(true);
    const nol = [BRG.trip, BRG.kabel, B.C.id, B.D.id, B.E.id];
    const j = await setujui(k, CV, op, o("09:20"), { tidak_dihitung: nol.map((barang_id) => ({ barang_id, pilihan: "nol" })) });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    for (const id of nol) expect([id, await stok(k, id)]).toEqual([id, "0.000"]);
    const [c] = await baris("VLaporanOpname", "stok_opname_id = $1", [op]);
    expect(c).toMatchObject({ lengkap: true, status: "disetujui", ditutup_pada: WIB("09:00", D3), tanggal_disetujui: D3,
      jumlah_barang: 6, jumlah_selisih: 5 });
    const v = per(await baris("VLaporanOpnameNilai", "stok_opname_id = $1", [op]));
    expect(v[B.A.id]).toMatchObject({ sumber: "dihitung", qty_hitung: "47.000", qty_sistem: "47.000", selisih: "0.000", ada_selisih: false,
      nilai_selisih: 0, penghitung: "Dewi Uji", area: "Gudang" });
    // a 'nol' row: counted 0 at the approval time, nobody counted it, no area
    expect(v[BRG.trip]).toMatchObject({ sumber: "tidak_dihitung_nol", qty_hitung: "0.000", qty_sistem: "20.000", selisih: "-20.000",
      ada_selisih: true, waktu_acuan: WIB("09:20", D3), penghitung: "", area: null, diterima_pada: null, rincian_area: null });
    // trip 20 @150,000; kabel 50 @7,000; C 15 @4,000 + 1 @4,000 (count 1's layer); D 2 @12,000; E 5 @8,000
    expect(Object.fromEntries(Object.entries(v).map(([id, x]) => [id, x.nilai_selisih]))).toEqual({ [B.A.id]: 0,
      [BRG.trip]: -3000000, [BRG.kabel]: -350000, [B.C.id]: -64000, [B.D.id]: -24000, [B.E.id]: -40000 });
    expect(Object.fromEntries(Object.entries(v).map(([id, x]) => [id, x.nilai_selisih]))).toEqual(await nilaiMutasi(op));
    for (const x of Object.values(v)) expect(x).toMatchObject({ nilai_plus: 0, nilai_minus: 3478000, nilai_selisih_opname: -3478000 });
    expect(j.data.ringkasan).toMatchObject({ nilai_plus: 0, nilai_minus: 3478000, nilai_selisih: -3478000 });
    // filtered on the approval date, the item reports hold this count only; count 1 is on D1 and unchanged
    const tgl = await baris("VLaporanOpnameBaris", "toko_id = $1 AND tanggal_disetujui = $2", [CV, D3]);
    expect(new Set(tgl.map((x) => x.stok_opname_id))).toEqual(new Set([op]));
    expect(NILAI1).toHaveLength(4);
    expect(await baris("VLaporanOpnameNilai", "stok_opname_id = $1", [OP1])).toEqual(NILAI1);
  });
});

// review of R5: the per-area detail is written by the approval (hasil_opname.rincian_area), so no later withdrawal can
// change it, whatever its clock says: one at the approval's very instant, and one whose request started before the
// approval but took the store lock after it (its ctx.waktu earlier than the approval's)
describe("rincian_area is the approval's: a withdrawal after it never changes the report", () => {
  /** A count of A over two areas on `tgl`: Andi 10 in Gudang, Budi 5 in Toko, then Citra's recount 6 in Toko; closed. */
  async function hitungDuaArea(tgl: string): Promise<{ op: string; citra: string }> {
    const o = (jam: string) => pada(jam, tgl);
    const op = await mulaiOk(k, CV, { area: ["Gudang", "Toko"], judul: `Opname ${tgl}`, lengkap: false }, o("07:30"));
    const andi = await buatTautanOk(k, CV, op, { area: ["Gudang"], nama_penghitung: "Andi Uji" }, o("07:40"));
    const budi = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Budi Uji" }, o("07:41"));
    await kirimOk(k, CV, andi, [bk(B.A, "10", "Gudang", "10:00", tgl)], o("10:05"));
    await kirimOk(k, CV, budi, [bk(B.A, "5", "Toko", "11:00", tgl)], o("11:05"));
    const citra = await buatTautanOk(k, CV, op, { area: ["Toko"], nama_penghitung: "Citra Uji", hitung_ulang: true }, o("11:20"));
    await kirimOk(k, CV, citra, [bk(B.A, "6", "Toko", "11:30", tgl)], o("11:35"));
    expect((await tutup(k, CV, op, o("15:00"))).ok).toBe(true);
    return { op, citra };
  }
  const harap = (tgl: string) => ({ qty_hitung: "16.000", penghitung: "Andi Uji, Citra Uji", area: "Gudang, Toko", diterima_pada: WIB("11:35", tgl),
    rincian_area: [{ area: "Gudang", qty: "10.000", penghitung: "Andi Uji", diterima_pada: WIB("10:05", tgl) },
      { area: "Toko", qty: "6.000", penghitung: "Citra Uji", diterima_pada: WIB("11:35", tgl) }] });
  const cek = async (op: string, tgl: string) => {
    for (const v of ["VLaporanOpnameBaris", "VLaporanOpnameNilai"]) {
      const [x] = await baris(v, "stok_opname_id = $1", [op]);
      expect([v, pilih(x!, ["qty_hitung", "penghitung", "area", "diterima_pada", "rincian_area"])]).toEqual([v, harap(tgl)]);
      const jumlah = (x!.rincian_area as J[]).reduce((a, e) => a + Number(e.qty), 0);
      expect([v, jumlah.toFixed(3)]).toEqual([v, x!.qty_hitung]);
    }
  };

  it("withdrawn at the approval's own instant (16:00)", async () => {
    const tgl = "2027-01-08";
    const { op, citra } = await hitungDuaArea(tgl);
    expect((await setujui(k, CV, op, pada("16:00", tgl))).ok).toBe(true);
    await cek(op, tgl);
    expect((await tarik(k, CV, citra, pada("16:00", tgl))).ok).toBe(true);
    await cek(op, tgl);
  });

  it("withdrawn by a request whose clock (15:59:59.5) is before the approval's (16:00) but which ran after it", async () => {
    const tgl = "2027-01-09";
    const { op, citra } = await hitungDuaArea(tgl);
    expect((await setujui(k, CV, op, pada("16:00", tgl))).ok).toBe(true);
    expect((await tarik(k, CV, citra, pada("15:59:59.500", tgl))).ok).toBe(true);
    await cek(op, tgl);
  });

  it("hasil_opname.rincian_area holds what the approval wrote; NULL for a 'tidak_dihitung_nol' row", async () => {
    const r = await k.query(`SELECT h.sumber, h.qty_hitung::numeric(14,3)::text AS q, h.rincian_area FROM hasil_opname h WHERE h.toko_id = $1`, [CV]);
    for (const x of r.rows) {
      if (x.sumber === "tidak_dihitung_nol") expect(x.rincian_area).toBeNull();
      else expect((x.rincian_area as J[]).reduce((a, e) => a + Number(e.qty), 0).toFixed(3)).toBe(x.q);
    }
    expect(r.rows.some((x) => x.sumber === "tidak_dihitung_nol")).toBe(true);
  });
});

describe("the opening count ('awal', TOKO2) and the two stores apart", () => {
  it("no comparison and no value: qty_sistem, selisih, ada_selisih, nilai and the totals NULL; jumlah_selisih NULL", async () => {
    const o = (jam: string) => pada(jam, D3);
    const op = await mulaiOk(k, TOKO2, { jenis: "awal", lengkap: false, area: ["Rak"], judul: "Hitung awal uji" }, o("13:00"));
    const l = await buatTautanOk(k, TOKO2, op, { area: ["Rak"], nama_penghitung: "Joko Uji" }, o("13:05"));
    await kirimOk(k, TOKO2, l, [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "7", area: "Rak", diketik_pada: WIB("13:10", D3) }],
      o("13:12"));
    expect((await tutup(k, TOKO2, op, o("13:20"))).ok).toBe(true);
    expect((await setujui(k, TOKO2, op, o("13:30"))).ok).toBe(true);
    const [a] = await baris("VLaporanOpname", "stok_opname_id = $1", [op]);
    expect(a).toMatchObject({ toko_id: TOKO2, jenis: "awal", status: "disetujui", jumlah_barang: 1, jumlah_selisih: null });
    const [n] = await baris("VLaporanOpnameNilai", "stok_opname_id = $1", [op]);
    expect(n).toMatchObject({ toko_id: TOKO2, barang_id: BRG.cat, kode: "UJI-CAT", sumber: "dihitung", qty_hitung: "7.000",
      waktu_acuan: WIB("13:10", D3), qty_sistem: null, selisih: null, ada_selisih: null, penghitung: "Joko Uji",
      rincian_area: [{ area: "Rak", qty: "7.000", penghitung: "Joko Uji", diterima_pada: WIB("13:12", D3) }],
      nilai_selisih: null, nilai_plus: null, nilai_minus: null, nilai_selisih_opname: null });
    // each store sees its own counts only
    for (const v of ["VLaporanOpname", "VLaporanOpnameBaris", "VLaporanOpnameNilai"]) {
      const cv = await baris(v, "toko_id = $1", [CV]);
      const t2 = await baris(v, "toko_id = $1", [TOKO2]);
      expect([v, cv.some((x) => x.stok_opname_id === op), t2.every((x) => x.stok_opname_id === op), t2.length > 0])
        .toEqual([v, false, true, true]);
    }
  });

  it("the writer role can run every view (only allowlisted functions)", async () => {
    const penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
    try {
      for (const v of ["VLaporanOpname", "VLaporanOpnameBaris", "VLaporanOpnameNilai"]) {
        const r = await penulis.query(`SELECT count(*)::int AS n FROM (${sqlView(v)}) v WHERE toko_id = $1`, [CV]);
        expect([v, r.rows[0].n > 0]).toEqual([v, true]);
      }
    } finally {
      await penulis.end();
    }
  });
});
