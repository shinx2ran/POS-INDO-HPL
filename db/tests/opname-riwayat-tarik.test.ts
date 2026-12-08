// [rev 3.13] (decision 280) The count time in the stock history (VRiwayatStokOpname) once a count is approved is the
// posted hasil_opname.waktu_acuan, the instant setujui_opname compared at. A link withdrawn after the approval must not
// move it. Worked example on the CV, 5 Jan 2027, item P with stock 30:
//   area R1 types 10 at 08:00; sales of 2 (08:10) and 1 (08:20, exactly at the later typed time); area R2 types 15 at
//   08:20; a sale of 4 at 08:40. Count time 08:20 (the later row): 30 - 2 - 1 = 27 = qty_sistem; counted 25,
//   difference -2. Approved at 09:00; R2's link withdrawn at 09:30. Without the fix the view fell back to R1's row
//   (08:00) and read 30 at the count. Every name and figure here is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, KASIR, aksiOk, isiUji } from "./isi-uji.ts";
import { isiStok, simpanNota } from "./jual-bantu.ts";
import { barangBaru } from "./beli-bantu.ts";
import { muatOk, muatanStok } from "./saldo-bantu.ts";
import { WIB, buatTautanOk, kirimOk, mulaiOk, pada, setujui, tarik, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
const SQL = new RegExp(`type VRiwayatStokOpname @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
const TINJAU = new RegExp(`type VTinjauOpname @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA)![1]!;
const P = { id: "", sj: "" };

beforeAll(async () => {
  db = await isiUji("opname_riwayat_tarik");
  k = db.klien;
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "20", biaya: 150000 }]));
  Object.assign(P, await barangBaru(k, CV, { harga: 20000 }));
  await isiStok(k, CV, P.id, "30", 10000);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, pada("07:00"));
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

const jual = async (qty: string, jam: string) => {
  const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: P.id, satuan_jual_id: P.sj, qty }] }, pada(jam));
  if (!j.ok) throw new Error(JSON.stringify(j));
};
const baris = async (sql: string, op: string) => (await k.query(`SELECT * FROM (${sql}) v WHERE v.stok_opname_id = $1`, [op])).rows;

it("two areas, a sale at the count time, then a link withdrawn after the approval: the count time and stock stay put", async () => {
  const op = await mulaiOk(k, CV, { area: ["R1", "R2"], judul: "Opname tarik uji", lengkap: false }, pada("07:30"));
  const l1 = await buatTautanOk(k, CV, op, { area: ["R1"], nama_penghitung: "Penghitung A" }, pada("07:31"));
  const l2 = await buatTautanOk(k, CV, op, { area: ["R2"], nama_penghitung: "Penghitung B" }, pada("07:32"));
  await kirimOk(k, CV, l1, [{ barang_id: P.id, satuan_jual_id: P.sj, qty: "10", area: "R1", diketik_pada: WIB("08:00") }], pada("08:01"));
  await jual("2", "08:10");
  await jual("1", "08:20");
  await kirimOk(k, CV, l2, [{ barang_id: P.id, satuan_jual_id: P.sj, qty: "15", area: "R2", diketik_pada: WIB("08:20") }], pada("08:21"));
  await jual("4", "08:40");
  expect((await tutup(k, CV, op, pada("08:50"))).ok).toBe(true);

  const [v0] = await baris(SQL, op);
  const [t0] = await baris(TINJAU, op);
  expect(v0.stok_saat_dihitung).toBe("27.000");
  expect(v0.stok_saat_dihitung).toBe(t0.qty_sistem_saat_itu);
  expect(new Date(v0.waktu_hitung).toISOString()).toBe(WIB("08:20"));

  const s = await setujui(k, CV, op, pada("09:00"));
  expect(s.ok, JSON.stringify(s)).toBe(true);
  expect(s.data.hasil).toEqual([expect.objectContaining({ barang_id: P.id, qty_hitung: "25.000", qty_sistem: "27.000", selisih: "-2.000" })]);

  expect((await tarik(k, CV, l2, pada("09:30"))).ok).toBe(true);
  const [v1] = await baris(SQL, op);
  const [h] = (await k.query(`SELECT qty_sistem::text AS q, waktu_acuan FROM hasil_opname WHERE stok_opname_id = $1`, [op])).rows;
  expect(new Date(v1.waktu_hitung).toISOString()).toBe(new Date(h.waktu_acuan).toISOString());
  expect(new Date(v1.waktu_hitung).toISOString()).toBe(WIB("08:20"));
  expect(v1.stok_saat_dihitung).toBe(h.q);
  expect(v1.stok_saat_dihitung).toBe("27.000");
  expect(v1.cocok).toBe(true);
});
