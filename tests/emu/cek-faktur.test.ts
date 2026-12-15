// [rev 3.48] The faktur check through the emulator (decisions 332-335, spec 8.1 class pajak, 8.2 CekFaktur, 4.6
// cek_faktur_masukan): who reads CekFaktur (the owner; the admin only while admin_penuh is on; the consultant on a store
// that is not laporan_pemilik_saja; a kasir never; a stranger BUKAN_ANGGOTA), and the admin's check through route A
// (AksiLangsung) read back through CekFaktur. posdb keeps its rows between runs: the supplier and number carry a run tag,
// the purchase is reversed at the end, and admin_penuh and laporan_pemilik_saja of the CV are put back off.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN, BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SJ, TOKO2 } from "../../db/tests/isi-uji.ts";
import { isiStok } from "../../db/tests/jual-bantu.ts";
import { MUATAN, normalUuid } from "../../packages/kontrak/src/index.ts";
import { type Perangkat, galat, klienPosdb, kueri, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

let k: pg.Client;
let pemilik: Perangkat;
let admin: Perangkat;
let kasir: Perangkat;
let konsultan: Perangkat;
let luar: Perangkat;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
let HARI = "";
let SUPPLIER = "";
let PEMBELIAN = "";

const langsung = (p: Perangkat, aksi: string, muatan: unknown, toko = CV) => {
  expect(MUATAN[aksi as keyof typeof MUATAN]?.safeParse(muatan).success, `zod ${aksi}`).toBe(true);
  return mutasi<{ hasil: { jawaban: J } }>(p.dc, "AksiLangsung", { aksi, toko, kunci: randomUUID(), muatan }).then((d) => d.hasil.jawaban);
};
/** SQL Connect answers a UUID as 32 hex digits: every such string in a read, dashed (kontrak normalUuid). */
const rapi = <T>(x: T): T => JSON.parse(JSON.stringify(x), (_k, v) => (typeof v === "string" && /^[0-9a-f]{32}$/i.test(v) ? normalUuid(v) : v));
const baca = async (p: Perangkat, v: J): Promise<J[]> => rapi((await kueri<J>(p.dc, "CekFaktur", v)).vCekFakturs as J[]);
const setelAdmin = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, admin_penuh: nyala });
const setelLaporan = (nyala: boolean) => langsung(pemilik, "simpan_toko", { versi: 1, laporan_pemilik_saja: nyala });
const RENTANG = (toko: string) => ({ toko, dari: "2026-11-01", sampai: "2099-12-31", batas: 50, lewati: 0 });

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  [pemilik, admin, kasir, konsultan, luar] = await Promise.all([masuk(PEMILIK), masuk(ADMIN), masuk(KASIR), masuk(KONSULTAN), masuk(LUAR)]);
  HARI = (await k.query("SELECT tanggal_wib(now())::text AS t")).rows[0].t;
  if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [CV])).rowCount === 0) {
    await isiStok(k, CV, BRG.trip, "10", 150_000);
  }
  const s = await langsung(pemilik, "simpan_supplier", { versi: 1, supplier: { id: null, nama: `PT Emu Cek Faktur ${TAG}`,
    npwp: `8${String(Date.now()).slice(-15).padStart(15, "0")}`, pkp: true, harga_termasuk_ppn: false, tempo_hari: 30 } });
  expect(s.ok, JSON.stringify(s)).toBe(true);
  SUPPLIER = s.data.supplier.id;
  expect((await setelAdmin(false)).ok).toBe(true);
  expect((await setelLaporan(false)).ok).toBe(true);
}, 60_000);
afterAll(async () => {
  if (pemilik) {
    await setelAdmin(false).catch(() => undefined);
    await setelLaporan(false).catch(() => undefined);
  }
  await Promise.all([pemilik, admin, kasir, konsultan, luar].map((p) => p?.tutup()));
  await k?.end();
});

describe("CekFaktur is class pajak (8.1)", () => {
  it("the owner reads it on both stores", async () => {
    for (const toko of [CV, TOKO2]) expect(Array.isArray(await baca(pemilik, RENTANG(toko))), toko).toBe(true);
  });
  it("the admin: PERAN_TIDAK_BOLEH while admin_penuh is off, reads while it is on; never on TOKO2 (BUKAN_ANGGOTA)", async () => {
    expect((await galat(baca(admin, RENTANG(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await setelAdmin(true)).ok).toBe(true);
    expect(Array.isArray(await baca(admin, RENTANG(CV)))).toBe(true);
    expect((await galat(baca(admin, RENTANG(TOKO2)))).message).toContain("BUKAN_ANGGOTA");
  });
  it("a kasir never (PERAN_TIDAK_BOLEH); a stranger BUKAN_ANGGOTA", async () => {
    expect((await galat(baca(kasir, RENTANG(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await galat(baca(luar, RENTANG(CV)))).message).toContain("BUKAN_ANGGOTA");
  });
  it("the consultant reads it on the CV while laporan_pemilik_saja is off, and is refused while it is on", async () => {
    expect(Array.isArray(await baca(konsultan, RENTANG(CV)))).toBe(true);
    expect((await setelLaporan(true)).ok).toBe(true);
    expect((await galat(baca(konsultan, RENTANG(CV)))).message).toContain("PERAN_TIDAK_BOLEH");
    expect((await setelLaporan(false)).ok).toBe(true);
  });
});

describe("the admin checks a faktur through route A (AksiLangsung)", () => {
  let faktur = "";
  it("the owner's purchase is menunggu_faktur; with its faktur, belum_dicek", async () => {
    expect((await setelAdmin(true)).ok).toBe(true);
    const j = await langsung(pemilik, "simpan_pembelian", { versi: 1, supplier_id: SUPPLIER, nomor_nota: `EMU-CEK-${TAG}`, tanggal_nota: HARI,
      tanggal_terima: HARI, cara_bayar: "tempo", harga_termasuk_ppn: false, total_tampil: 222_000, catatan: null,
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "2", harga_satuan: 100_000 }] });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    PEMBELIAN = j.data.pembelian.id;
    const v = { ...RENTANG(CV), dari: HARI, sampai: HARI };
    expect((await baca(admin, v)).filter((x) => x.dokumenId === PEMBELIAN).map((x) => x.status)).toEqual(["menunggu_faktur"]);
    const f = await langsung(admin, "catat_faktur_masukan", { versi: 1, pembelian_id: PEMBELIAN, jenis: "diterima",
      nomor_faktur: `0100${String(Date.now()).slice(-12)}`, tanggal_faktur: HARI, dpp: 183_333, ppn: 22_005 });
    expect(f.ok, JSON.stringify(f)).toBe(true);
    faktur = f.data.faktur_masukan.id;
    const r = (await baca(admin, { ...v, status: "belum_dicek" })).filter((x) => x.dokumenId === PEMBELIAN);
    expect(r.map((x) => [x.jenis, x.status, x.fakturMasukanId, Number(x.ppnInvoice), Number(x.ppnFaktur), Number(x.selisihPpn), x.ppnBeda,
      x.adaSelisih])).toEqual([["pembelian", "belum_dicek", faktur, 22_000, 22_005, 5, true, true]]);
  });

  it("'cocok' on a faktur with a difference needs a note (ALASAN_WAJIB); with it, the row is cocok, by the admin", async () => {
    const a = await mutasi<{ hasil: { jawaban: J } }>(admin.dc, "AksiLangsung", { aksi: "cek_faktur_masukan", toko: CV, kunci: randomUUID(),
      muatan: { versi: 1, faktur_masukan_id: faktur, hasil: "cocok" } }).then((d) => d.hasil.jawaban);
    expect(a).toMatchObject({ ok: false, kode: "ALASAN_WAJIB", rincian: { kolom: "catatan", ada_selisih: true } });
    const b = await langsung(admin, "cek_faktur_masukan", { versi: 1, faktur_masukan_id: faktur, hasil: "cocok", catatan: "Supplier salah hitung" });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(b.data.cek_faktur_masukan).toMatchObject({ faktur_masukan_id: faktur, hasil: "cocok", ada_selisih: true });
    const r = await k.query("SELECT dibuat_oleh, toko_id FROM cek_faktur_masukan WHERE id = $1", [b.data.cek_faktur_masukan.id]);
    expect(r.rows).toEqual([{ dibuat_oleh: ADMIN, toko_id: CV }]);
    const v = (await baca(pemilik, { ...RENTANG(CV), dari: HARI, sampai: HARI, jenis: "pembelian" })).filter((x) => x.dokumenId === PEMBELIAN);
    expect(v.map((x) => [x.status, x.cekCatatan, x.cekAdaSelisih, x.cekOleh])).toEqual([["cocok", "Supplier salah hitung", true, ADMIN]]);
  });

  it("a kasir's check is PERAN_TIDAK_BOLEH; with admin_penuh off the admin's is too", async () => {
    const m = { versi: 1, faktur_masukan_id: faktur, hasil: "cocok", catatan: "x" };
    expect(await langsung(kasir, "cek_faktur_masukan", m)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH" });
    expect((await setelAdmin(false)).ok).toBe(true);
    expect(await langsung(admin, "cek_faktur_masukan", m)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
  });

  it("the purchase reversed with the owner's approval (posdb tidy-up): it leaves the list", async () => {
    const m = await langsung(pemilik, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembelian", alasan: "Uji emu", rujukan_id: PEMBELIAN,
      rincian: {} });
    expect(m.ok, JSON.stringify(m)).toBe(true);
    const pid = m.data.permintaan_persetujuan.id;
    // putuskan_persetujuan is jalur S only (the PIN function): decided as the server does after the owner's PIN
    const pt = await k.query("SELECT jalankan_aksi_server('putuskan_persetujuan', $1, $2::uuid, $3::uuid, $4::jsonb) AS j",
      [PEMILIK, CV, randomUUID(), JSON.stringify({ versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" })]);
    expect(pt.rows[0].j.ok, JSON.stringify(pt.rows[0].j)).toBe(true);
    const j = await langsung(pemilik, "batalkan_pembelian", { versi: 1, pembelian_id: PEMBELIAN, alasan: "Uji emu selesai", persetujuan_id: pid });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await baca(pemilik, { ...RENTANG(CV), dari: HARI, sampai: HARI })).filter((x) => x.dokumenId === PEMBELIAN)).toEqual([]);
  });
});
