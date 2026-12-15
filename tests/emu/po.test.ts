// [rev 3.50] The purchase order through the emulator (decisions 352-357, spec 8.1 class pembelian, 8.2 DaftarPo, DetailPo
// and PoMenunggu, 4.6 "Purchase order"): who reads them (the owner; the admin only while admin_penuh is on; a kasir never;
// a stranger BUKAN_ANGGOTA; the admin on TOKO2 BUKAN_ANGGOTA), and the admin's PO through route A (AksiLangsung) waiting in
// PoMenunggu, approved by the owner and read back through DetailPo; [rev 3.50] (decision 358) the admin receives part of it
// through the real path (simpan_pembelian with po_id and po_baris_id, route A) without any approval, as it matches the PO.
// posdb keeps its rows between runs: the supplier carries a run tag, the PO is closed at the end, and admin_penuh of the
// CV is put back off.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, BRG, CV, KASIR, LUAR, PEMILIK, SJ, TOKO2 } from "../../db/tests/isi-uji.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let admin: Perangkat;
let kasir: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
let HARI = "";
let SUPPLIER = "";
let PO = "";
let PO_BARIS = "";

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const daftar = async (p: Perangkat, v: J): Promise<J[]> => rapi((await kueri<J>(p.dc, "DaftarPo", v)).vPos as J[]);
const detail = async (p: Perangkat, toko: string, id: string): Promise<J> => rapi(await kueri<J>(p.dc, "DetailPo", { toko, id }));
const menunggu = async (p: Perangkat, toko: string): Promise<J[]> => rapi((await kueri<J>(p.dc, "PoMenunggu", { toko })).vPos as J[]);
const setelAdmin = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, admin_penuh: nyala });
const RENTANG = (toko: string) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 50, lewati: 0 });
/** All three reads for one user on one store (each must answer, or each must be refused the same way). */
const ketiga = (p: Perangkat, toko: string): (() => Promise<unknown>)[] =>
  [() => daftar(p, RENTANG(toko)), () => detail(p, toko, randomUUID()), () => menunggu(p, toko)];

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, admin, kasir, luar] = await Promise.all([masuk(PEMILIK), masuk(ADMIN), masuk(KASIR), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  const s = await langsung(pemilik, "simpan_supplier", { versi: 1, supplier: { id: null, nama: `PT Emu Pesanan ${TAG}`, pkp: false,
    harga_termasuk_ppn: false, tempo_hari: 30 } });
  expect(s.ok, JSON.stringify(s)).toBe(true);
  SUPPLIER = s.data.supplier.id;
  expect((await setelAdmin(false)).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (pemilik) await setelAdmin(false).catch(() => undefined);
  await Promise.all([pemilik, admin, kasir, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("DaftarPo, DetailPo and PoMenunggu are class pembelian (8.1)", () => {
  it("the owner reads them on both stores", async () => {
    for (const toko of [CV, TOKO2]) {
      const [a, b, c] = await Promise.all(ketiga(pemilik, toko).map((f) => f()));
      expect(Array.isArray(a), toko).toBe(true);
      expect((b as J).vPos, toko).toEqual([]);
      expect((b as J).vPoBarises, toko).toEqual([]);
      expect(Array.isArray(c), toko).toBe(true);
    }
  });
  it("the admin: PERAN_TIDAK_BOLEH while admin_penuh is off, reads while it is on; never on TOKO2 (BUKAN_ANGGOTA)", async () => {
    for (const q of ketiga(admin, CV)) expect((await galat(q())).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await setelAdmin(true)).ok).toBe(true);
    for (const q of ketiga(admin, CV)) await q();
    for (const q of ketiga(admin, TOKO2)) expect((await galat(q())).message).toContain("BUKAN_ANGGOTA");
  });
  it("a kasir never (PERAN_TIDAK_BOLEH); a stranger BUKAN_ANGGOTA", async () => {
    for (const q of ketiga(kasir, CV)) expect((await galat(q())).message).toContain("PERAN_TIDAK_BOLEH");
    for (const q of ketiga(luar, CV)) expect((await galat(q())).message).toContain("BUKAN_ANGGOTA");
  });
});

describe("the admin's PO through route A (AksiLangsung), decided by the owner", () => {
  it("the admin's PO waits: in PoMenunggu and DaftarPo with status menunggu", async () => {
    expect((await setelAdmin(true)).ok).toBe(true);
    const j = await langsung(admin, "simpan_po", { versi: 1, supplier_id: SUPPLIER, harga_termasuk_ppn: false, catatan: `Emu ${TAG}`,
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "3", harga_satuan: 50_000 }] });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    PO = j.data.pesanan_pembelian.id;
    PO_BARIS = j.data.pesanan_pembelian.baris[0].id;
    expect(j.data.pesanan_pembelian).toMatchObject({ status: "menunggu", total: 150_000, tanggal: HARI });
    expect((await menunggu(pemilik, CV)).filter((x) => x.id === PO).map((x) => [x.status, x.dibuatOleh, x.supplierId, Number(x.total)]))
      .toEqual([["menunggu", ADMIN, SUPPLIER, 150_000]]);
    const d = (await daftar(admin, { ...RENTANG(CV), dari: HARI, sampai: HARI, status: "menunggu" })).filter((x) => x.id === PO);
    expect(d.map((x) => [x.nomor, x.catatan])).toEqual([[j.data.pesanan_pembelian.nomor, `Emu ${TAG}`]]);
  });

  it("the admin cannot decide it (PERAN_TIDAK_BOLEH); the owner approves: it leaves PoMenunggu, DetailPo shows it with its line", async () => {
    expect(await langsung(admin, "putuskan_po", { versi: 1, po_id: PO, keputusan: "disetujui" }))
      .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    const j = await langsung(pemilik, "putuskan_po", { versi: 1, po_id: PO, keputusan: "disetujui", catatan: "Oke" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await menunggu(pemilik, CV)).filter((x) => x.id === PO)).toEqual([]);
    const d = await detail(admin, CV, PO);
    expect(d.vPos.map((x: J) => [x.status, x.keputusan, x.keputusanCatatan, x.keputusanOleh, x.tokoNamaNota, x.supplierNama, x.supplierPkp])).toEqual([
      ["disetujui", "disetujui", "Oke", PEMILIK, "CV UJI SENTOSA", `PT Emu Pesanan ${TAG}`, false]]);
    // [rev 3.50] (decisions 359, 360) the PO's supplier PKP; the line's isi at the PO and the unit's isi now
    expect(d.vPoBarises.map((x: J) => [x.urutan, x.barangId, x.qty, x.isi, x.isiSekarang, x.qtyDiterima, x.qtySisa, Number(x.jumlah)])).toEqual([
      [1, BRG.trip, "3.000", "1.000", "1.000", "0.000", "3.000", 150_000]]);
    // the CV's PO named on TOKO2 by the owner: not there
    expect((await detail(pemilik, TOKO2, PO)).vPos).toEqual([]);
  });

  it("the admin receives 2 of 3 through route A with po_id and po_baris_id, without an approval; DetailPo shows 2 received, 1 open", async () => {
    const m = { versi: 1, supplier_id: SUPPLIER, nomor_nota: `EMU-PO-${TAG}`, tanggal_nota: HARI, tanggal_terima: HARI, cara_bayar: "tempo",
      harga_termasuk_ppn: false, total_tampil: 100_000, catatan: null, po_id: PO,
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "2", harga_satuan: 50_000, po_baris_id: PO_BARIS }] };
    const j = await langsung(admin, "simpan_pembelian", m);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.po).toMatchObject({ id: PO, status: "disetujui", cocok: true });
    expect(j.data.pembelian).toMatchObject({ total: 100_000, po_id: PO });
    const r = await k.query("SELECT dibuat_oleh, po_id FROM pembelian WHERE id = $1", [j.data.pembelian.id]);
    expect(r.rows).toEqual([{ dibuat_oleh: ADMIN, po_id: PO }]);
    const d = await detail(admin, CV, PO);
    expect(d.vPos.map((x: J) => x.status)).toEqual(["disetujui"]);
    expect(d.vPoBarises.map((x: J) => [x.qty, x.qtyDiterima, x.qtySisa])).toEqual([["3.000", "2.000", "1.000"]]);
    // [rev 3.50] (decision 363) PembelianById names the PO and each line's PO line (the Koreksi screen keeps the link)
    const b = rapi(await kueri<J>(admin.dc, "PembelianById", { toko: CV, id: j.data.pembelian.id })).pembelians as J[];
    expect(b.map((x: J) => [x.poId, (x.barisPembelians_on_pembelian as J[]).map((y: J) => y.poBarisId)])).toEqual([[PO, [PO_BARIS]]]);
  });

  it("closed by the admin (posdb tidy-up): ditutup in DaftarPo", async () => {
    const j = await langsung(admin, "tutup_po", { versi: 1, po_id: PO, alasan: "Uji emu selesai" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const d = (await daftar(pemilik, { ...RENTANG(CV), dari: HARI, sampai: HARI })).filter((x) => x.id === PO);
    expect(d.map((x) => [x.status, x.akhir, x.akhirOleh])).toEqual([["ditutup", "ditutup", ADMIN]]);
  });
});
