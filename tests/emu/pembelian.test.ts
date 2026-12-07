// Supplier and Pembelian through the emulator (spec 4.6, 4.8, 7.1, 8.1 class pembelian, 8.2, 10.4): the actions on
// route A (AksiLangsung) and route B (AjukanAksi) with the token's uid, then the reads of baca.gql: DaftarSupplier,
// PembelianById / PembelianByNomor against the saving answer, TagihanSupplier and SaldoSupplier against
// _sisa_utang, KasPembelianTunai after a cash-out and its link; and the read class pembelian on both stores
// (a kasir and a konsultan never; the senior only while pembelian_oleh_senior is on; a stranger BUKAN_ANGGOTA).
// posdb keeps its rows between runs: names and numbers carry a run tag, the bills made here are paid or reversed
// at the end, and pembelian_oleh_senior is put back off.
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

/** An action through route A (AksiLangsung); the answer envelope. The payload is checked by its zod schema first. */
const langsung = (p: Perangkat, aksi: string, muatan: unknown, kunci = randomUUID(), toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci, muatan }).then((d) => d.hasil.jawaban);
};
/** An action through route B (AjukanAksi). */
const ajukan = (p: Perangkat, aksi: string, muatan: unknown, kunci = randomUUID(), toko = CV) =>
  mutasi<{ query: { permintaanAksi: { jawaban: J } } }>(p.dc, "AjukanAksi", { aksi, toko, kunci, muatan })
    .then((d) => d.query.permintaanAksi.jawaban);
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const baca = async (p: Perangkat, nama: string, v: J): Promise<J> => rapi(await kueri<J>(p.dc, nama, v));
const sisa = async (pembelian: string) => Number((await k.query("SELECT _sisa_utang($1::uuid, NULL)::bigint AS s", [pembelian])).rows[0].s);
const muatanBeli = (nomor: string, qty: string, harga: number, lain: J = {}) => ({
  versi: 1, supplier_id: SUPPLIER, nomor_nota: nomor, tanggal_nota: HARI, tanggal_terima: HARI, cara_bayar: "tempo",
  harga_termasuk_ppn: false, total_tampil: Number(qty) * harga, catatan: null,
  baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty, harga_satuan: harga }], ...lain,
});
const setelSenior = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, pembelian_oleh_senior: nyala });

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, senior, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(SENIOR), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  // the CV has started (4.6 step 4a): its opening stock, once on posdb
  if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [CV])).rowCount === 0) {
    await isiStok(k, CV, BRG.trip, "10", 150_000);
  }
  const s = await langsung(pemilik, "simpan_supplier", { versi: 1, supplier: { id: null, nama: `PT Emu Uji ${TAG}`, pkp: false,
    harga_termasuk_ppn: false, tempo_hari: 30 } });
  expect(s.ok, JSON.stringify(s)).toBe(true);
  SUPPLIER = s.data.supplier.id;
}, 60_000);
afterAll(async () => {
  if (pemilik) await setelSenior(false).catch(() => undefined);
  await Promise.all([pemilik, senior, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("purchases through the connector, read back through baca.gql", () => {
  let p: J;
  beforeAll(async () => {
    p = await langsung(pemilik, "simpan_pembelian", muatanBeli(`EMU-${TAG}-1`, "4", 120_000));
  });

  it("route A saves the purchase with the token's uid; route B saves another; a duplicate key replays", async () => {
    expect(p).toMatchObject({ ok: true, data: { pembelian: { total: 480_000, sisa_utang: 480_000 } } });
    const r = await k.query("SELECT dibuat_oleh, toko_id FROM pembelian WHERE id = $1", [p.data.pembelian.id]);
    expect(r.rows).toEqual([{ dibuat_oleh: PEMILIK, toko_id: CV }]);
    const kunci = randomUUID();
    const b = await ajukan(pemilik, "simpan_pembelian", muatanBeli(`EMU-${TAG}-2`, "1", 90_000), kunci);
    expect(b).toMatchObject({ ok: true, data: { pembelian: { total: 90_000 } } });
    expect((await k.query("SELECT jalur FROM permintaan_aksi WHERE kunci = $1", [kunci])).rows).toEqual([{ jalur: "B" }]);
    expect(await ajukan(pemilik, "simpan_pembelian", muatanBeli(`EMU-${TAG}-2`, "1", 90_000), kunci)).toEqual({ ...b, ulangan: true });
    // the same number again is PEMBELIAN_GANDA
    expect((await langsung(pemilik, "simpan_pembelian", muatanBeli(`emu-${TAG}-2 `, "1", 90_000))).kode).toBe("PEMBELIAN_GANDA");
  });

  it("PembelianById equals the saving answer; PembelianByNomor finds it by the trimmed lower-case number", async () => {
    const d = await baca(pemilik, "PembelianById", { toko: CV, id: p.data.pembelian.id });
    const x = d.pembelians[0];
    expect(x).toMatchObject({ id: p.data.pembelian.id, tokoId: CV, supplierId: SUPPLIER, jenis: "pembelian", nomorNota: `EMU-${TAG}-1`,
      tanggalNota: HARI, caraBayar: "tempo", dibuatOleh: PEMILIK, supplier: { nama: `PT Emu Uji ${TAG}` } });
    for (const f of ["hargaJual", "ppn", "total", "dasarBiaya", "nilaiStok", "pembulatanNilai"]) {
      const sql = f.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
      expect(Number(x[f]), f).toBe(p.data.pembelian[sql]);
    }
    expect(x.barisPembelians_on_pembelian.map((b: J) => ({ id: b.id, lapisan: b.lapisanStokId, biaya: Number(b.biayaSatuan), qty: Number(b.qtyDasar) })))
      .toEqual(p.data.pembelian.baris.map((b: J) => ({ id: b.id, lapisan: b.lapisan_stok_id, biaya: b.biaya_satuan, qty: Number(b.qty_dasar) })));
    const n = await baca(pemilik, "PembelianByNomor", { toko: CV, supplier: SUPPLIER, nomor: `emu-${TAG}-1` });
    expect(n.pembelians.map((y: J) => y.id)).toEqual([p.data.pembelian.id]);
    // the other store never sees it
    expect((await baca(pemilik, "PembelianById", { toko: TOKO2, id: p.data.pembelian.id })).pembelians).toEqual([]);
  });

  it("DaftarSupplier finds the supplier; simpan_syarat_supplier shows on this store only", async () => {
    expect((await langsung(pemilik, "simpan_syarat_supplier", { versi: 1, supplier_id: SUPPLIER, tempo_hari: 45 })).ok).toBe(true);
    const d = await baca(pemilik, "DaftarSupplier", { toko: CV, cari: `Emu Uji ${TAG}`, batas: 10, lewati: 0 });
    expect(d.suppliers).toEqual([expect.objectContaining({ id: SUPPLIER, pkp: false, tempoHari: 30, syaratSupplierTokos_on_supplier: [{ tempoHari: 45, catatan: null }] })]);
    const t2 = await baca(pemilik, "DaftarSupplier", { toko: TOKO2, cari: `Emu Uji ${TAG}`, batas: 10, lewati: 0 });
    expect(t2.suppliers[0].syaratSupplierTokos_on_supplier).toEqual([]);
  });

  it("TagihanSupplier and SaldoSupplier equal _sisa_utang; a bayar_supplier lowers them", async () => {
    const tagihan = async () => (await baca(pemilik, "TagihanSupplier", { toko: CV, supplier: SUPPLIER })).vUtangSuppliers as J[];
    const t = await tagihan();
    for (const x of t) expect(Number(x.sisa), x.nomor).toBe(await sisa(x.pembelianId));
    const id = p.data.pembelian.id;
    expect(t.find((x) => x.pembelianId === id)).toMatchObject({ jenis: "pembelian", tagihanId: id, dibalik: false, lewat: false });
    const j = await langsung(pemilik, "bayar_supplier", { versi: 1, supplier_id: SUPPLIER, tempat: "rekening", jumlah: 180_000,
      referensi: `TRF-${TAG}`, alokasi: [{ pembelian_id: id, jumlah: 180_000 }] });
    expect(j).toMatchObject({ ok: true, data: { tagihan: [{ id, sisa_sesudah: 300_000 }] } });
    expect(Number((await tagihan()).find((x) => x.pembelianId === id)!.sisa)).toBe(300_000);
    const s = (await baca(pemilik, "SaldoSupplier", { toko: CV })).vSaldoSuppliers.find((x: J) => x.supplierId === SUPPLIER);
    const harap = (await tagihan()).reduce((a, x) => a + Math.max(Number(x.sisa), 0), 0);
    expect([Number(s.utang), Number(s.kredit)]).toEqual([harap, 0]);
  });

  it("KasPembelianTunai lists a cash-out for goods until kaitkan_kas_pembelian attaches it", async () => {
    // the owner records the cash-out from the drawer of today's session (opened here when none is)
    const sesi = await k.query("SELECT id, tanggal = tanggal_wib(now()) AS hari_ini FROM sesi_kas WHERE toko_id = $1 AND toko_terbuka IS NOT NULL", [CV]);
    if (!sesi.rows[0]?.hari_ini) {
      if (sesi.rows[0]) {
        const sh = await k.query(`SELECT s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS v
          FROM sesi_kas s WHERE s.id = $1`, [sesi.rows[0].id]);
        expect((await langsung(pemilik, "tutup_sesi_kas", { versi: 1, sesi_kas_id: sesi.rows[0].id, uang_dihitung: Number(sh.rows[0].v) })).ok).toBe(true);
      }
      expect((await langsung(kasir, "buka_sesi_kas", { versi: 1, modal_awal: 500_000 })).ok).toBe(true);
    }
    const mu = await langsung(kasir, "catat_kas_keluar", { versi: 1, jenis: "pembelian_tunai", jumlah: 25_000, catatan: `Paku ${TAG}` });
    expect(mu.ok, JSON.stringify(mu)).toBe(true);
    const daftar = async () => (await baca(pemilik, "KasPembelianTunai", { toko: CV, dari: HARI })).vKasPembelianTunais as J[];
    expect((await daftar()).find((x) => x.mutasiUangId === mu.data.mutasi_uang.id)).toMatchObject({ dibuatOleh: KASIR });
    const b = await langsung(pemilik, "simpan_pembelian", muatanBeli(`EMU-${TAG}-3`, "1", 25_000, { cara_bayar: "tunai" }));
    expect(b.ok).toBe(true);
    const kt = await langsung(pemilik, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: mu.data.mutasi_uang.id,
      pembelian_id: b.data.pembelian.id, jumlah: 25_000 });
    expect(kt).toMatchObject({ ok: true, data: { sisa_utang: 0 } });
    expect((await daftar()).some((x) => x.mutasiUangId === mu.data.mutasi_uang.id)).toBe(false);
    // a kasir may not link it
    expect((await langsung(kasir, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: mu.data.mutasi_uang.id,
      pembelian_id: b.data.pembelian.id, jumlah: 1 })).kode).toBe("PERAN_TIDAK_BOLEH");
  });
});

describe("8.1 class pembelian on both stores", () => {
  const BACA: [string, (toko: string) => J][] = [
    ["DaftarSupplier", (toko) => ({ toko, cari: "", batas: 5, lewati: 0 })],
    ["PembelianById", (toko) => ({ toko, id: randomUUID() })],
    ["PembelianByNomor", (toko) => ({ toko, supplier: randomUUID(), nomor: "x" })],
    ["KasPembelianTunai", (toko) => ({ toko, dari: "2026-12-01" })],
    ["TagihanSupplier", (toko) => ({ toko, supplier: randomUUID() })],
    ["TagihanSupplierSemua", (toko) => ({ toko, supplier: randomUUID() })],
    ["SaldoSupplier", (toko) => ({ toko })],
  ];
  it.each(BACA)("%s: pemilik reads; kasir and konsultan PERAN_TIDAK_BOLEH; luar BUKAN_ANGGOTA", async (nama, v) => {
    for (const toko of [CV, TOKO2]) {
      await kueri(pemilik.dc, nama, v(toko));
      for (const p of [kasir, konsultan]) {
        const g = await galat(kueri(p.dc, nama, v(toko)));
        expect(g.message, `${nama} ${toko}`).toMatch(/PERAN_TIDAK_BOLEH|BUKAN_ANGGOTA/);
      }
      expect((await galat(kueri(luar.dc, nama, v(toko)))).message).toContain("BUKAN_ANGGOTA");
    }
    expect((await galat(kueri(kasir.dc, nama, v(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
  });
  it("the senior: PERAN_TIDAK_BOLEH while pembelian_oleh_senior is off, data once it is on, and the action follows the same rule", async () => {
    await setelSenior(false);
    expect((await galat(kueri(senior.dc, "SaldoSupplier", { toko: CV }))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await langsung(senior, "simpan_pembelian", muatanBeli(`EMU-${TAG}-S`, "1", 10_000))).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await setelSenior(true)).ok).toBe(true);
    await kueri(senior.dc, "SaldoSupplier", { toko: CV });
    // on, the senior's purchase needs the owner's approval of exactly this payload
    const m = muatanBeli(`EMU-${TAG}-S`, "1", 10_000);
    expect(await langsung(senior, "simpan_pembelian", m)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "persetujuan_id" } });
    await setelSenior(false);
    expect((await galat(kueri(senior.dc, "TagihanSupplier", { toko: CV, supplier: SUPPLIER }))).message).toContain("PERAN_TIDAK_BOLEH");
  });
});

describe("posdb tidy-up", () => {
  it("the bills made here are reversed with the owner's approval, leaving no debt behind", async () => {
    const r = await k.query(`SELECT b.id FROM pembelian b WHERE b.supplier_id = $1 AND b.jenis = 'pembelian'
      AND NOT EXISTS (SELECT 1 FROM pembelian x WHERE x.membalik_pembelian_id = b.id) AND _sisa_utang(b.id, NULL) > 0`, [SUPPLIER]);
    for (const { id } of r.rows) {
      const m = await langsung(pemilik, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", alasan: "Uji emu", rujukan_id: id, rincian: {} });
      expect(m.ok, JSON.stringify(m)).toBe(true);
      const pid = m.data.permintaan_persetujuan.id;
      // putuskan_persetujuan is jalur S only (the PIN function): decided as the server does after the owner's PIN
      const pt = await k.query("SELECT jalankan_aksi_server('putuskan_persetujuan', $1, $2::uuid, $3::uuid, $4::jsonb) AS j",
        [PEMILIK, CV, randomUUID(), JSON.stringify({ versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" })]);
      expect(pt.rows[0].j.ok, JSON.stringify(pt.rows[0].j)).toBe(true);
      const j = await langsung(pemilik, "batalkan_pembelian", { versi: 1, pembelian_id: id, alasan: "Uji emu selesai", persetujuan_id: pid });
      expect(j.ok, JSON.stringify(j)).toBe(true);
    }
    expect(Number((await k.query("SELECT coalesce(sum(greatest(_sisa_utang(b.id, NULL), 0)), 0)::bigint AS s FROM pembelian b WHERE b.supplier_id = $1 AND b.jenis = 'pembelian'",
      [SUPPLIER])).rows[0].s)).toBe(0);
  });
});
