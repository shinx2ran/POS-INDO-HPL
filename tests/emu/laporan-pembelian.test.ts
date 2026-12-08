// Laporan pembelian and input PPN through the emulator (spec 8.1, 8.2, 8.4, 10.4; phase R3 of docs/PLAN.md): the
// reads of baca.gql (LaporanPembelian, LaporanPembelianBaris, LaporanOngkir, LaporanKeputusanPpn: class pembelian;
// PpnMasukan: class pajak; PerluKeputusanPpn: class pemilik) on both stores: who reads (the owner everywhere; the
// senior the pembelian reads only while pembelian_oleh_senior is on; the consultant PpnMasukan on the CV while
// laporan_pemilik_saja is off) and who is refused; and one purchase read back through the queries against the
// database. posdb keeps its rows between runs: the supplier and number carry a run tag, the purchase is reversed at
// the end, and pembelian_oleh_senior and laporan_pemilik_saja of the CV are put back off.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, SJ, TOKO2 } from "../../db/tests/isi-uji.ts";
import { isiStok } from "../../db/tests/jual-bantu.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let senior: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
let HARI = "";
let SUPPLIER = "";

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const baca = async (p: Perangkat, nama: string, v: J): Promise<J> => rapi(await kueri<J>(p.dc, nama, v));
const setelSenior = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, pembelian_oleh_senior: nyala });
const setelLaporan = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, laporan_pemilik_saja: nyala });

const RENTANG = (toko: string) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 5000, lewati: 0 });
const PEMBELIAN: [string, string][] = [["LaporanPembelian", "vLaporanPembelians"], ["LaporanPembelianBaris", "vLaporanPembelianBarises"],
  ["LaporanOngkir", "vLaporanOngkirs"], ["LaporanKeputusanPpn", "vKeputusanPpns"]];

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [CV])).rowCount === 0) {
    await isiStok(k, CV, BRG.trip, "10", 150_000);
  }
  const npwp = `9${String(Date.now()).slice(-15).padStart(15, "0")}`;
  const s = await langsung(pemilik, "simpan_supplier", { versi: 1, supplier: { id: null, nama: `PT Emu Laporan ${TAG}`, npwp, pkp: true,
    harga_termasuk_ppn: false, tempo_hari: 30 } });
  expect(s.ok, JSON.stringify(s)).toBe(true);
  SUPPLIER = s.data.supplier.id;
  expect((await setelSenior(false)).ok).toBe(true);
  expect((await setelLaporan(false)).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (pemilik) {
    await setelSenior(false).catch(() => undefined);
    await setelLaporan(false).catch(() => undefined);
  }
  await Promise.all([pemilik, senior, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("a purchase read back", () => {
  let id = "";
  it("2 × 100,000 excl. PPN from a PKP supplier: 222,000 in LaporanPembelian, its line, and PpnMasukan for the consultant", async () => {
    const j = await langsung(pemilik, "simpan_pembelian", { versi: 1, supplier_id: SUPPLIER, nomor_nota: `EMU-LAP-${TAG}`, tanggal_nota: HARI,
      tanggal_terima: HARI, cara_bayar: "tempo", harga_termasuk_ppn: false, total_tampil: 222_000, catatan: null,
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "2", harga_satuan: 100_000 }] });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    id = j.data.pembelian.id;
    const v = { ...RENTANG(CV), dari: HARI, sampai: HARI, supplier: SUPPLIER };
    const p = (await baca(pemilik, "LaporanPembelian", v)).vLaporanPembelians as J[];
    const b = (await k.query("SELECT harga_jual, ppn, total, dasar_biaya FROM pembelian WHERE id = $1", [id])).rows[0];
    expect(p.map((x) => [x.pembelianId, x.jenis, x.status, Number(x.hargaJual), Number(x.ppn), Number(x.total), Number(x.dasarBiaya),
      Number(x.sisaUtang), x.statusPpnMasukan, x.perluKeputusan])).toEqual([[id, "pembelian", "aktif", Number(b.harga_jual), Number(b.ppn),
      Number(b.total), Number(b.dasar_biaya), 222_000, "menunggu_faktur", false]]);
    expect([Number(b.total), Number(b.ppn), Number(b.dasar_biaya)]).toEqual([222_000, 22_000, 200_000]);
    const l = (await baca(pemilik, "LaporanPembelianBaris", { ...v, barang: BRG.trip })).vLaporanPembelianBarises as J[];
    // qty_sisa is the layer's quantity now (a layer may at once settle open movements of posdb's earlier sales)
    const sisaLapisan = (await k.query("SELECT l.qty_sisa::numeric(14,3)::text AS q FROM baris_pembelian bp JOIN lapisan_stok l ON l.id = bp.lapisan_stok_id WHERE bp.pembelian_id = $1", [id])).rows[0].q;
    expect(l.map((x) => [x.pembelianId, x.qty, Number(x.biayaSatuan), Number(x.ongkirSatuan), Number(x.modal), x.qtySisa]))
      .toEqual([[id, "2.000", 100_000, 0, 100_000, sisaLapisan]]);
    const t = ((await baca(konsultan, "PpnMasukan", { ...RENTANG(CV), dari: HARI, sampai: HARI })).vPpnMasukans as J[])
      .filter((x) => x.dokumenId === id);
    expect(t.map((x) => [x.jenisDokumen, Number(x.ppnDihitung), x.fakturDiterima, x.statusPpnMasukan])).toEqual([["pembelian", 22_000, false, "menunggu_faktur"]]);
    expect(Object.keys(t[0]!).filter((a) => /biaya|ongkir|modal|nilai|bagian|qtySisa/i.test(a))).toEqual([]);
    // an optional filter left out reads every row of the range; a filter that matches nothing reads none
    expect(((await baca(pemilik, "LaporanPembelian", { ...RENTANG(CV), dari: HARI, sampai: HARI })).vLaporanPembelians as J[])
      .some((x) => x.pembelianId === id)).toBe(true);
    expect((await baca(pemilik, "LaporanPembelian", { ...v, status: "pengganti" })).vLaporanPembelians).toEqual([]);
  });

  it("the purchase reversed with the owner's approval (posdb tidy-up): both rows dibalik, no debt left", async () => {
    const m = await langsung(pemilik, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", alasan: "Uji emu", rujukan_id: id, rincian: {} });
    expect(m.ok, JSON.stringify(m)).toBe(true);
    const pid = m.data.permintaan_persetujuan.id;
    // putuskan_persetujuan is jalur S only (the PIN function): decided as the server does after the owner's PIN
    const pt = await k.query("SELECT jalankan_aksi_server('putuskan_persetujuan', $1, $2::uuid, $3::uuid, $4::jsonb) AS j",
      [PEMILIK, CV, randomUUID(), JSON.stringify({ versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" })]);
    expect(pt.rows[0].j.ok, JSON.stringify(pt.rows[0].j)).toBe(true);
    const j = await langsung(pemilik, "batalkan_pembelian", { versi: 1, pembelian_id: id, alasan: "Uji emu selesai", persetujuan_id: pid });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const p = (await baca(pemilik, "LaporanPembelian", { ...RENTANG(CV), dari: HARI, sampai: HARI, supplier: SUPPLIER })).vLaporanPembelians as J[];
    expect(p.map((x) => [x.jenis, x.status, Number(x.total), x.statusPpnMasukan]).sort()).toEqual([
      ["pembalikan", "dibalik", -222_000, "dibalik"], ["pembelian", "dibalik", 222_000, "dibalik"]]);
    expect(Number((await k.query("SELECT _sisa_utang($1::uuid, NULL)::bigint AS s", [id])).rows[0].s)).toBe(0);
  });
});

describe("8.1 classes on both stores", () => {
  it.each(PEMBELIAN)("%s (pembelian): the owner on both stores; a stranger and a CV cashier on TOKO2 BUKAN_ANGGOTA", async (nama, daftar) => {
    for (const toko of [CV, TOKO2]) {
      expect(Array.isArray((await kueri<J>(pemilik.dc, nama, RENTANG(toko)))[daftar]), `${nama} ${toko}`).toBe(true);
      expect((await galat(kueri(luar.dc, nama, RENTANG(toko)))).message).toContain("BUKAN_ANGGOTA");
    }
    expect((await galat(kueri(kasir.dc, nama, RENTANG(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
  });

  it("pembelian reads: a kasir and a konsultan never; the senior only while pembelian_oleh_senior is on", async () => {
    for (const [nama] of PEMBELIAN) {
      for (const p of [kasir, konsultan, senior]) expect((await galat(kueri(p.dc, nama, RENTANG(CV)))).message, nama).toContain("PERAN_TIDAK_BOLEH");
    }
    expect((await setelSenior(true)).ok).toBe(true);
    try {
      for (const [nama, daftar] of PEMBELIAN) {
        expect(Array.isArray((await kueri<J>(senior.dc, nama, RENTANG(CV)))[daftar]), nama).toBe(true);
        for (const p of [kasir, konsultan]) expect((await galat(kueri(p.dc, nama, RENTANG(CV)))).message, nama).toContain("PERAN_TIDAK_BOLEH");
      }
    } finally {
      expect((await setelSenior(false)).ok).toBe(true);
    }
  });

  it("PpnMasukan (pajak): the owner on both stores and the consultant on the CV; a kasir and a senior never; laporan_pemilik_saja on: the owner only", async () => {
    for (const toko of [CV, TOKO2]) expect(Array.isArray((await kueri<J>(pemilik.dc, "PpnMasukan", RENTANG(toko))).vPpnMasukans)).toBe(true);
    expect(Array.isArray((await kueri<J>(konsultan.dc, "PpnMasukan", RENTANG(CV))).vPpnMasukans)).toBe(true);
    for (const p of [kasir, senior]) expect((await galat(kueri(p.dc, "PpnMasukan", RENTANG(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await galat(kueri(luar.dc, "PpnMasukan", RENTANG(CV)))).message).toContain("BUKAN_ANGGOTA");
    expect((await galat(kueri(konsultan.dc, "PpnMasukan", RENTANG(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
    expect((await setelLaporan(true)).ok).toBe(true);
    try {
      expect((await galat(kueri(konsultan.dc, "PpnMasukan", RENTANG(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
      expect(Array.isArray((await kueri<J>(pemilik.dc, "PpnMasukan", RENTANG(CV))).vPpnMasukans)).toBe(true);
    } finally {
      expect((await setelLaporan(false)).ok).toBe(true);
    }
  });

  it("PerluKeputusanPpn (pemilik): the owner on both stores; a kasir, a senior and a konsultan PERAN_TIDAK_BOLEH", async () => {
    for (const toko of [CV, TOKO2]) {
      const r = await kueri<J>(pemilik.dc, "PerluKeputusanPpn", { toko });
      expect([Array.isArray(r.vLaporanPembelians), Array.isArray(r.vLaporanOngkirs)]).toEqual([true, true]);
      expect((r.vLaporanPembelians as J[]).every((x) => x.statusPpnMasukan !== "dibalik")).toBe(true);
    }
    for (const p of [kasir, senior, konsultan]) {
      expect((await galat(kueri(p.dc, "PerluKeputusanPpn", { toko: CV }))).message).toContain("PERAN_TIDAK_BOLEH");
    }
  });
});
