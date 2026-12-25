// Supplier debt, cash linkage and payments (spec 4.6 kaitkan_kas_pembelian, 4.8 bayar_supplier and
// batalkan_pembayaran_supplier, 10.2 utang.test.ts): the bill arithmetic _sisa_utang against the views of
// schema.gql (VUtangSupplier, VSaldoSupplier, VKasPembelianTunai, their SQL read from the file), the drawer,
// the credits, reviews R-E5 and R-E14, and the two stores apart. Every name and amount is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUP, W2, beli, jejak, muatanBeli, o1, o2, setuju, siapkanBeli, sisaUtang, zodMenerima } from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, UMUM, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
let SESI = "";

const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
/** The SQL of a @view in schema.gql, as Data Connect deploys it. */
function sqlView(nama: string): string {
  const m = new RegExp(`type ${nama} @view\\(sql: """([\\s\\S]*?)"""\\)`).exec(SKEMA);
  if (!m) throw new Error(`view ${nama} tidak ada di schema.gql`);
  return m[1]!;
}
async function view(nama: string, where = "true", args: unknown[] = []): Promise<Record<string, unknown>[]> {
  return (await k.query(`SELECT * FROM (${sqlView(nama)}) v WHERE ${where}`, args)).rows;
}

/** A purchase from the non-PKP supplier (no PPN: total = qty × price) of trip lembar in the CV. */
async function beliNon(harga: number, lain: Record<string, unknown> = {}, toko = CV, uid = PEMILIK) {
  const opsi = toko === CV ? o1 : o2;
  const barang = toko === CV ? BRG.trip : BRG.cat;
  const satuan = toko === CV ? SJ.trip_lembar : SJ.cat_kaleng;
  const tanggal = toko === CV ? "2027-01-05" : "2027-02-03";
  const j = await beli(k, uid, toko, muatanBeli((lain.supplier_id as string) ?? SUP.non, barang, satuan, "1", harga,
    { tanggal_nota: tanggal, tanggal_terima: tanggal, total_tampil: harga, ...lain }), opsi);
  if (!j.ok) throw new Error(`${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.pembelian as { id: string; total: number; nomor_nota: string };
}
async function kasTunai(jumlah: number, toko = CV): Promise<string> {
  const j = await aksiOk(k, PEMILIK, toko, "catat_kas_keluar", { versi: 1, jenis: "pembelian_tunai", jumlah, catatan: "Beli paku tunai" },
    toko === CV ? o1 : o2);
  return j.data.mutasi_uang.id as string;
}
const laci = async (): Promise<number> =>
  Number((await k.query("SELECT coalesce(sum(jumlah), 0)::bigint AS s FROM mutasi_uang WHERE sesi_kas_id = $1", [SESI])).rows[0].s);

beforeAll(async () => {
  db = await isiUji("utang");
  k = db.klien;
  await siapkanBeli(k);
  SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 5_000_000 }, o1)).data.sesi_kas.id;
});
afterAll(async () => {
  await db?.tutup();
});

describe("the views of schema.gql = _sisa_utang (4.8)", () => {
  it("VUtangSupplier.sisa is _sisa_utang bill by bill; VSaldoSupplier sums them; utang_supplier_lama rows stay out", async () => {
    const a = await beliNon(400_000);
    const b = await beliNon(250_000, { bayar: { tempat: "rekening", jumlah: 100_000 } });
    const sebelum = (await view("VUtangSupplier")).length;
    await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", utang_supplier_lama: true, jumlah: 50_000,
      catatan: "Toko Paku Uji nota lama A-7" }, o1);
    const v = await view("VUtangSupplier");
    expect(v.length).toBe(sebelum);
    for (const x of v) {
      expect(Number(x.sisa), String(x.nomor)).toBe(await sisaUtang(k, x.pembelian_id as string | null, x.pembagian_ongkir_id as string | null));
    }
    const va = v.find((x) => x.pembelian_id === a.id)!;
    expect(va).toMatchObject({ toko_id: CV, supplier_id: SUP.non, jenis: "pembelian", tagihan_id: a.id, nomor: a.nomor_nota, dibalik: false });
    expect([Number(va.total), Number(va.dibayar), Number(va.sisa)]).toEqual([400_000, 0, 400_000]);
    const vb = v.find((x) => x.pembelian_id === b.id)!;
    expect([Number(vb.dibayar), Number(vb.sisa)]).toEqual([100_000, 150_000]);
    // due 14 days after the note (the supplier's tempo_hari); lewat compares with today's WIB date (now()): not yet due
    // up to the real 19 Jan 2027, past due from the 20th on
    const jt = (await k.query(`SELECT jatuh_tempo::text AS j, lewat, tanggal_wib(now())::text AS hari FROM (${sqlView("VUtangSupplier")}) v
      WHERE pembelian_id = $1`, [b.id])).rows[0] as { j: string; lewat: boolean; hari: string };
    expect(jt.hari).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect([jt.j, jt.lewat]).toEqual(["2027-01-19", jt.hari > "2027-01-19"]);
    const s = (await view("VSaldoSupplier", "toko_id = $1 AND supplier_id = $2", [CV, SUP.non]))[0]!;
    const harap = v.filter((x) => x.toko_id === CV && x.supplier_id === SUP.non).reduce((t, x) => t + Math.max(Number(x.sisa), 0), 0);
    expect(Number(s.utang)).toBe(harap);
    expect(Number(s.kredit)).toBe(0);
    expect(Number(s.jumlah_tagihan)).toBe(v.filter((x) => x.toko_id === CV && x.supplier_id === SUP.non && Number(x.sisa) > 0).length);
  });
});

describe("cash for goods (kaitkan_kas_pembelian, kas_tunai)", () => {
  it("a tunai purchase with kas_tunai attached owes 0 and leaves the drawer unchanged; KAS_SUDAH_DIKAITKAN on a second attachment", async () => {
    const mu = await kasTunai(300_000);
    const laci0 = await laci();
    const p = await beliNon(250_000, { cara_bayar: "tunai", kas_tunai: [{ mutasi_uang_id: mu, jumlah: 250_000 }] });
    expect(await sisaUtang(k, p.id)).toBe(0);
    expect(await laci()).toBe(laci0);
    expect((await view("VKasPembelianTunai", "mutasi_uang_id = $1", [mu]))[0]).toMatchObject({ toko_id: CV, sesi_kas_id: SESI });
    const kv = (await view("VKasPembelianTunai", "mutasi_uang_id = $1", [mu]))[0]!;
    expect([Number(kv.jumlah), Number(kv.dikaitkan), Number(kv.sisa)]).toEqual([300_000, 250_000, 50_000]);
    const q = await beliNon(100_000);
    const j0 = await jejak(k);
    expect(await aksi(k, PEMILIK, CV, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: mu, pembelian_id: q.id, jumlah: 60_000 }, o1))
      .toMatchObject({ kode: "KAS_SUDAH_DIKAITKAN", rincian: { indeks: 1, mutasi_uang_id: mu, sisa: 50_000 } });
    expect(await jejak(k)).toEqual(j0);
    const j = await aksiOk(k, PEMILIK, CV, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: mu, pembelian_id: q.id, jumlah: 50_000 }, o1);
    expect(j.data).toMatchObject({ alokasi_utang_supplier: { jumlah: 50_000 }, sisa_utang: 50_000 });
    expect(await laci()).toBe(laci0);
    expect(Number((await view("VKasPembelianTunai", "mutasi_uang_id = $1", [mu]))[0]!.sisa)).toBe(0);
    expect((await aksi(k, PEMILIK, CV, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: mu, pembelian_id: q.id, jumlah: 1 }, o1)).kode)
      .toBe("KAS_SUDAH_DIKAITKAN");
    // the same cash twice in one purchase's kas_tunai
    const mu2 = await kasTunai(80_000);
    expect(await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 100_000, { total_tampil: 100_000,
      kas_tunai: [{ mutasi_uang_id: mu2, jumlah: 50_000 }, { mutasi_uang_id: mu2, jumlah: 50_000 }] }))).toMatchObject({
      kode: "KAS_SUDAH_DIKAITKAN", rincian: { indeks: 2, sisa: 30_000 } });
  });

  it("refusals: KAS_BUKAN_PEMBELIAN_TUNAI, BAYAR_LEBIH_DARI_SISA, PEMBELIAN_SUDAH_DIBALIK, the other store's cash or bill, a kasir", async () => {
    const mu = await kasTunai(500_000);
    const p = await beliNon(120_000);
    const biaya = (await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 10_000, catatan: "Bensin uji" }, o1))
      .data.mutasi_uang.id;
    const kait = (m: Record<string, unknown>, toko = CV, uid = PEMILIK) =>
      aksi(k, uid, toko, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: mu, pembelian_id: p.id, jumlah: 1_000, ...m }, toko === CV ? o1 : o2);
    expect((await kait({ mutasi_uang_id: biaya })).kode).toBe("KAS_BUKAN_PEMBELIAN_TUNAI");
    expect((await kait({ mutasi_uang_id: UMUM })).kode).toBe("KAS_BUKAN_PEMBELIAN_TUNAI");
    expect(await kait({ jumlah: 120_001 })).toMatchObject({ kode: "BAYAR_LEBIH_DARI_SISA", rincian: { sisa: 120_000 } });
    expect((await kait({ pembelian_id: null, pembagian_ongkir_id: UMUM })).kode).toBe("PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN");
    expect((await kait({ pembelian_id: UMUM })).kode).toBe("PEMBELIAN_TIDAK_DITEMUKAN");
    expect((await kait({ pembagian_ongkir_id: UMUM })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await kait({}, CV, KASIR)).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await kait({}, CV, SENIOR)).kode).toBe("PERAN_TIDAK_BOLEH");
    // the other store: TOKO2's own cash cannot pay a CV bill, nor CV cash a TOKO2 bill
    expect((await kait({}, TOKO2)).kode).toBe("PEMBELIAN_TIDAK_DITEMUKAN");
    await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 1_000_000 }, o2);
    const mu2 = await kasTunai(70_000, TOKO2);
    const p2 = await beliNon(90_000, {}, TOKO2);
    expect((await kait({ mutasi_uang_id: mu2 })).kode).toBe("KAS_BUKAN_PEMBELIAN_TUNAI");
    expect((await kait({ pembelian_id: p2.id }, TOKO2)).kode).toBe("KAS_BUKAN_PEMBELIAN_TUNAI");
    expect((await aksiOk(k, PEMILIK, TOKO2, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: mu2, pembelian_id: p2.id, jumlah: 70_000 }, o2))
      .data.sisa_utang).toBe(20_000);
    // a reversed bill takes no more cash
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p.id);
    await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Nota salah", persetujuan_id: s }, o1);
    expect((await kait({})).kode).toBe("PEMBELIAN_SUDAH_DIBALIK");
  });
});

// [rev 3.56] batalkan_pembelian frees the drawer cash attached to the cancelled bill (never more than the bill's credit)
describe("batalkan_pembelian frees the drawer cash of the cancelled bill", () => {
  const batalBeli = async (id: string, kunci = kunciBaru()) => aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: id,
    alasan: "Supplier salah", persetujuan_id: await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, id) }, { ...o1, kunci });
  const kas = async (mu: string): Promise<{ dikaitkan: number; sisa: number }> => {
    const x = (await view("VKasPembelianTunai", "mutasi_uang_id = $1", [mu]))[0]!;
    return { dikaitkan: Number(x.dikaitkan), sisa: Number(x.sisa) };
  };
  const saldoSup = async (id: string): Promise<{ utang: number; kredit: number }> => {
    const x = (await view("VSaldoSupplier", "toko_id = $1 AND supplier_id = $2", [CV, id]))[0];
    return { utang: Number(x?.utang ?? 0), kredit: Number(x?.kredit ?? 0) };
  };
  const bayarRek = async (id: string, jumlah: number) => (await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non,
    tempat: "rekening", jumlah, alokasi: [{ pembelian_id: id, jumlah }] }, o1)).data.pembayaran_supplier.id as string;

  it("wrong supplier: cancelled, entered again under the right supplier with the same cash; both suppliers and the drawer end exact", async () => {
    const benar = (await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama: "Toko Lem Uji", pkp: false,
      harga_termasuk_ppn: false } }, o1)).data.supplier.id as string;
    const mu = await kasTunai(100_000);
    const lampir = { cara_bayar: "tunai", kas_tunai: [{ mutasi_uang_id: mu, jumlah: 100_000 }] };
    const [laci0, non0] = [await laci(), await saldoSup(SUP.non)];
    const salah = await beliNon(100_000, lampir);
    expect(await kas(mu)).toEqual({ dikaitkan: 100_000, sisa: 0 });

    const kunci = kunciBaru();
    const bt = await batalBeli(salah.id, kunci);
    expect(await kas(mu), "the cash is free again").toEqual({ dikaitkan: 0, sisa: 100_000 });
    expect(bt.data).toMatchObject({ pembelian: { id: salah.id, status: "dibalik" }, kredit_supplier: 0 });
    expect(bt.peringatan.map((x: { kode: string }) => x.kode)).not.toContain("LEBIH_BAYAR_SUPPLIER");
    expect(await sisaUtang(k, salah.id)).toBe(0);
    expect(await saldoSup(SUP.non)).toEqual(non0);
    const baris = (await k.query("SELECT id, sumber, jumlah::int, supplier_id, permintaan_aksi_id FROM alokasi_utang_supplier WHERE pembelian_id = $1 ORDER BY jumlah DESC",
      [salah.id])).rows;
    expect(baris).toMatchObject([{ sumber: "kas_tunai", jumlah: 100_000, supplier_id: SUP.non }, { sumber: "kas_tunai", jumlah: -100_000, supplier_id: SUP.non }]);
    expect((await k.query("SELECT sesudah FROM log_audit WHERE tabel = 'alokasi_utang_supplier' AND rekaman_id = $1", [baris[1].id])).rows)
      .toMatchObject([{ sesudah: { pembelian_id: salah.id, mutasi_uang_id: mu, jumlah: -100_000, sumber: "kas_tunai" } }]);

    const baru = await beliNon(100_000, { supplier_id: benar, nomor_nota: salah.nomor_nota, ...lampir });
    expect(await sisaUtang(k, baru.id), "the right bill, paid with the drawer cash").toBe(0);
    expect(await saldoSup(benar)).toEqual({ utang: 0, kredit: 0 });
    expect(await saldoSup(SUP.non)).toEqual(non0);
    expect(await kas(mu)).toEqual({ dikaitkan: 100_000, sisa: 0 });
    expect(await laci()).toBe(laci0);
    // the same cash a second time is still refused
    const lain = await beliNon(100_000, { supplier_id: benar });
    expect(await aksi(k, PEMILIK, CV, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: mu, pembelian_id: lain.id, jumlah: 1 }, o1))
      .toMatchObject({ kode: "KAS_SUDAH_DIKAITKAN", rincian: { sisa: 0 } });
  });

  it("cash and a transfer on one bill: only the cash of this bill is freed, the transfer stays a credit and is taken back by tarik", async () => {
    const mu = await kasTunai(90_000);
    const p = await beliNon(100_000, { kas_tunai: [{ mutasi_uang_id: mu, jumlah: 60_000 }] });
    const q = await beliNon(30_000, { kas_tunai: [{ mutasi_uang_id: mu, jumlah: 30_000 }] });
    const ps = await bayarRek(p.id, 40_000);
    const bt = await batalBeli(p.id);
    expect(bt.data.kredit_supplier).toBe(40_000);
    expect(bt.peringatan).toContainEqual(expect.objectContaining({ kode: "LEBIH_BAYAR_SUPPLIER", rincian: { jumlah: 40_000 } }));
    expect([await sisaUtang(k, p.id), await sisaUtang(k, q.id)]).toEqual([-40_000, 0]);
    expect(await kas(mu)).toEqual({ dikaitkan: 30_000, sisa: 60_000 });
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, ps);
    await aksiOk(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: ps, alasan: "Transfer gagal", persetujuan_id: s,
      tarik: [{ pembelian_id: p.id, jumlah: 40_000 }] }, o1);
    expect(await sisaUtang(k, p.id)).toBe(0);
  });

  it("never more than the credit the bill still has: two cash-outs of 60,000 and 40,000, 30,000 already taken back by a tarik", async () => {
    const [m1, m2] = [await kasTunai(60_000), await kasTunai(40_000)];
    const p = await beliNon(100_000, { kas_tunai: [{ mutasi_uang_id: m1, jumlah: 60_000 }, { mutasi_uang_id: m2, jumlah: 40_000 }] });
    const lain = await beliNon(30_000);
    const ps = await bayarRek(lain.id, 30_000);
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, ps);
    await aksiOk(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: ps, alasan: "Salah", persetujuan_id: s,
      tarik: [{ pembelian_id: p.id, jumlah: 30_000 }] }, o1);
    const bt = await batalBeli(p.id);
    expect(bt.data.kredit_supplier).toBe(0);
    expect(await sisaUtang(k, p.id), "a reversed bill never shows owed").toBe(0);
    const [k1, k2] = [await kas(m1), await kas(m2)];
    expect(k1.sisa + k2.sisa).toBe(70_000);
    expect(Math.min(k1.dikaitkan, k2.dikaitkan)).toBeGreaterThanOrEqual(0);
  });

  it("koreksi_pembelian does not free it: the cash is carried to the replacement and stays attached", async () => {
    const mu = await kasTunai(100_000);
    const p = await beliNon(100_000, { kas_tunai: [{ mutasi_uang_id: mu, jumlah: 100_000 }] });
    const pengganti = muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 100_000, { nomor_nota: p.nomor_nota, total_tampil: 100_000, catatan: "Koreksi" });
    delete pengganti.versi;
    const kor = await aksiOk(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Catatan salah", pengganti,
      persetujuan_id: await setuju(k, PEMILIK, CV, "koreksi_pembelian", { pengganti }, p.id) }, o1);
    expect(kor.data).toMatchObject({ pindahan: 100_000, kredit_supplier: 0 });
    expect([await sisaUtang(k, p.id), await sisaUtang(k, kor.data.pembelian_baru.pembelian.id)]).toEqual([0, 0]);
    expect(await kas(mu)).toEqual({ dikaitkan: 100_000, sisa: 0 });
  });
});

describe("bayar_supplier (4.8)", () => {
  it("from laci lowers the expected drawer and appears in the closing summary; from rekening touches no drawer", async () => {
    const a = await beliNon(600_000);
    const b = await beliNon(300_000);
    const laci0 = await laci();
    const j = await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "laci", jumlah: 200_000,
      referensi: "KW-UJI-1", alokasi: [{ pembelian_id: a.id, jumlah: 200_000 }] }, o1);
    expect(j.data).toMatchObject({ pembayaran_supplier: { jumlah: 200_000, tempat: "laci" }, tagihan: [{ id: a.id, sisa_sesudah: 400_000 }] });
    expect(await laci()).toBe(laci0 - 200_000);
    const mu = (await k.query("SELECT tempat, sesi_kas_id, jenis, jumlah::int, pembayaran_supplier_id, catatan FROM mutasi_uang WHERE id = $1",
      [j.data.mutasi_uang_id])).rows[0];
    expect(mu).toEqual({ tempat: "laci", sesi_kas_id: SESI, jenis: "bayar_supplier", jumlah: -200_000,
      pembayaran_supplier_id: j.data.pembayaran_supplier.id, catatan: "Toko Paku Uji KW-UJI-1" });
    const r = await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "rekening", jumlah: 350_000,
      alokasi: [{ pembelian_id: a.id, jumlah: 100_000 }, { pembelian_id: b.id, jumlah: 250_000 }] }, o1);
    expect(await laci()).toBe(laci0 - 200_000);
    expect((await k.query("SELECT tempat, sesi_kas_id FROM mutasi_uang WHERE id = $1", [r.data.mutasi_uang_id])).rows[0])
      .toEqual({ tempat: "rekening", sesi_kas_id: null });
    expect([await sisaUtang(k, a.id), await sisaUtang(k, b.id)]).toEqual([300_000, 50_000]);
    // [rev 3.8] `kredit: null` (the payload schema allows it; the web screen sent it) is no credit move
    const n = await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "rekening", jumlah: 50_000,
      alokasi: [{ pembelian_id: b.id, jumlah: 50_000 }], kredit: null }, o1);
    expect(n.data.tagihan).toEqual([{ id: b.id, sisa_sesudah: 0 }]);
  });

  it("refusals: BAYAR_ALOKASI_TIDAK_SAMA, BAYAR_LEBIH_DARI_SISA, TAGIHAN_TIDAK_DITEMUKAN (another supplier's, the other store's), roles, SESI", async () => {
    const a = await beliNon(500_000);
    const lain = await beliNon(500_000, { supplier_id: SUP.eks });
    const t2 = await beliNon(90_000, {}, TOKO2);
    const bayar = (m: Record<string, unknown>, uid = PEMILIK, toko = CV) => aksi(k, uid, toko, "bayar_supplier", { versi: 1, supplier_id: SUP.non,
      tempat: "rekening", jumlah: 100_000, alokasi: [{ pembelian_id: a.id, jumlah: 100_000 }], ...m }, toko === CV ? o1 : o2);
    const j0 = await jejak(k);
    expect(await bayar({ jumlah: 100_001 })).toMatchObject({ kode: "BAYAR_ALOKASI_TIDAK_SAMA", rincian: { jumlah: 100_001, dialokasikan: 100_000 } });
    expect(await bayar({ jumlah: 500_001, alokasi: [{ pembelian_id: a.id, jumlah: 500_001 }] }))
      .toMatchObject({ kode: "BAYAR_LEBIH_DARI_SISA", rincian: { indeks: 1, sisa: 500_000 } });
    expect(await bayar({ alokasi: [{ pembelian_id: lain.id, jumlah: 100_000 }] })).toMatchObject({ kode: "TAGIHAN_TIDAK_DITEMUKAN", rincian: { indeks: 1 } });
    // a CV payment can never allocate to a TOKO2 bill
    expect(await bayar({ alokasi: [{ pembelian_id: t2.id, jumlah: 100_000 }] })).toMatchObject({ kode: "TAGIHAN_TIDAK_DITEMUKAN" });
    expect((await bayar({ supplier_id: UMUM })).kode).toBe("SUPPLIER_TIDAK_DITEMUKAN");
    expect((await bayar({ jumlah: 0, alokasi: [] })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await bayar({ alokasi: [{ pembelian_id: a.id, jumlah: 50_000 }, { pembelian_id: a.id, jumlah: 50_000 }] })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await bayar({}, KASIR)).kode).toBe("PERAN_TIDAK_BOLEH");
    expect(await bayar({}, SENIOR)).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "pembelian_oleh_senior" } });
    expect(await jejak(k)).toEqual(j0);
    // the drawer of a store without an open session today
    const t3 = await beliNon(40_000, {}, TOKO2);
    await aksiOk(k, PEMILIK, TOKO2, "tutup_sesi_kas", { versi: 1, sesi_kas_id: (await k.query(
      "SELECT id FROM sesi_kas WHERE toko_id = $1 AND ditutup_pada IS NULL", [TOKO2])).rows[0].id, uang_dihitung: 0 }, o2);
    expect((await bayar({ tempat: "laci", jumlah: 40_000, alokasi: [{ pembelian_id: t3.id, jumlah: 40_000 }] }, PEMILIK, TOKO2)).kode)
      .toBe("SESI_KAS_BELUM_DIBUKA");
    expect((await bayar({ tempat: "rekening", jumlah: 40_000, alokasi: [{ pembelian_id: t3.id, jumlah: 40_000 }] }, PEMILIK, TOKO2)).ok).toBe(true);
  });

  it("a credit moved by kredit (jumlah 0): KREDIT_TIDAK_CUKUP for a bill without credit, too much, the same bill; VSaldoSupplier shows the credit", async () => {
    const lama = await beliNon(200_000, { bayar: { tempat: "rekening", jumlah: 200_000 } });
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, lama.id);
    await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: lama.id, alasan: "Barang dikembalikan", persetujuan_id: s }, o1);
    expect(await sisaUtang(k, lama.id)).toBe(-200_000);
    const saldo = async () => (await view("VSaldoSupplier", "toko_id = $1 AND supplier_id = $2", [CV, SUP.non]))[0]!;
    const s0 = await saldo();
    expect(Number(s0.kredit)).toBeGreaterThanOrEqual(200_000);
    const baru = await beliNon(150_000);
    const kredit = (dari: string, ke: string, jumlah: number) => aksi(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non,
      tempat: "rekening", jumlah: 0, kredit: [{ dari: { pembelian_id: dari }, ke: { pembelian_id: ke }, jumlah }] }, o1);
    expect(await kredit(lama.id, baru.id, 150_001)).toMatchObject({ kode: "KREDIT_TIDAK_CUKUP", rincian: { kredit: 200_000, sisa: 150_000 } });
    const ketiga = await beliNon(30_000);
    expect(await kredit(baru.id, ketiga.id, 1)).toMatchObject({ kode: "KREDIT_TIDAK_CUKUP", rincian: { kredit: 0 } });
    // [Builder decision] a credit is never moved onto a reversed bill
    expect(await kredit(baru.id, lama.id, 1)).toMatchObject({ kode: "PEMBELIAN_SUDAH_DIBALIK", rincian: { kolom: "kredit" } });
    expect((await kredit(baru.id, baru.id, 1)).kode).toBe("KREDIT_TIDAK_CUKUP");
    const j = await kredit(lama.id, baru.id, 149_999);
    expect(j.ok).toBe(true);
    expect(j.data).toMatchObject({ pembayaran_supplier: null, mutasi_uang_id: null });
    expect([await sisaUtang(k, lama.id), await sisaUtang(k, baru.id)]).toEqual([-50_001, 1]);
    const rows = await k.query("SELECT sumber, jumlah::int, dari_pembelian_id FROM alokasi_utang_supplier WHERE permintaan_aksi_id = (SELECT id FROM permintaan_aksi WHERE kunci = $1)",
      [j.kunci]);
    expect(rows.rows).toEqual(expect.arrayContaining([{ sumber: "pindahan", jumlah: -149_999, dari_pembelian_id: lama.id },
      { sumber: "pindahan", jumlah: 149_999, dari_pembelian_id: lama.id }]));
    expect(Number((await saldo()).kredit)).toBe(Number(s0.kredit) - 149_999);
  });
});

describe("batalkan_pembayaran_supplier (4.8)", () => {
  it("restores the debt and puts the money back into today's drawer; PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK; _TIDAK_DITEMUKAN from the other store", async () => {
    const a = await beliNon(300_000);
    const p = await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "laci", jumlah: 120_000,
      alokasi: [{ pembelian_id: a.id, jumlah: 120_000 }] }, o1);
    const ps = p.data.pembayaran_supplier.id as string;
    const laci0 = await laci();
    expect((await aksi(k, PEMILIK, TOKO2, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: ps, alasan: "Salah",
      persetujuan_id: UMUM }, o2)).kode).toBe("PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN");
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: UMUM, alasan: "Salah",
      persetujuan_id: UMUM }, o1)).kode).toBe("PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN");
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, ps);
    expect((await aksi(k, SENIOR, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: ps, alasan: "Salah",
      persetujuan_id: s }, o1)).kode).toBe("PERAN_TIDAK_BOLEH");
    const j = await aksiOk(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: ps, alasan: "Salah supplier",
      persetujuan_id: s }, o1);
    expect(j.data).toMatchObject({ pembayaran_supplier: { membalik_pembayaran_id: ps, jumlah: -120_000, tempat: "laci" },
      tagihan: [{ id: a.id, sisa_sesudah: 300_000 }] });
    expect(await laci()).toBe(laci0 + 120_000);
    expect(await sisaUtang(k, a.id)).toBe(300_000);
    expect((await k.query("SELECT jumlah::int, jenis, sesi_kas_id FROM mutasi_uang WHERE id = $1", [j.data.mutasi_uang_id])).rows[0])
      .toEqual({ jumlah: 120_000, jenis: "bayar_supplier", sesi_kas_id: SESI });
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: ps, alasan: "Lagi",
      persetujuan_id: s }, o1)).kode).toBe("PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK");
    expect((await aksi(k, PEMILIK, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan_pembayaran_supplier", alasan: "x",
      rujukan_id: ps, rincian: {} }, o1)).kode).toBe("PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK");
    // the reversal row cannot itself be reversed
    expect((await aksi(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: j.data.pembayaran_supplier.id,
      alasan: "x", persetujuan_id: s }, o1)).kode).toBe("PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN");
  });

  it("review R-E5: bill A paid, koreksi_pembelian to A2; PEMBAYARAN_SUDAH_DIPINDAH; TARIK_TIDAK_SAMA; TARIK_LEBIH_DARI_KREDIT; tarik [{A2}]", async () => {
    const a = await beliNon(100_000);
    const bayar = await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "rekening", jumlah: 100_000,
      alokasi: [{ pembelian_id: a.id, jumlah: 100_000 }] }, o1);
    const ps = bayar.data.pembayaran_supplier.id as string;
    const pengganti = muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 100_000, { nomor_nota: a.nomor_nota, total_tampil: 100_000, catatan: "Koreksi" });
    delete pengganti.versi;
    const sk = await setuju(k, PEMILIK, CV, "koreksi_pembelian", { pengganti }, a.id);
    const kor = await aksiOk(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: a.id, alasan: "Catatan salah", persetujuan_id: sk,
      pengganti }, o1);
    const a2 = kor.data.pembelian_baru.pembelian.id as string;
    // min(paid, new total) carried: nothing left as a credit
    expect(kor.data).toMatchObject({ pindahan: 100_000, kredit_supplier: 0 });
    expect([await sisaUtang(k, a.id), await sisaUtang(k, a2)]).toEqual([0, 0]);
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, ps);
    const batal = (tarik?: unknown) => aksi(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: ps,
      alasan: "Transfer gagal", persetujuan_id: s, ...(tarik ? { tarik } : {}) }, o1);
    expect(await batal()).toMatchObject({ kode: "PEMBAYARAN_SUDAH_DIPINDAH", rincian: { tagihan: [{ id: a.id, nomor: a.nomor_nota, dipindah_ke: [a2] }] } });
    expect(await batal([{ pembelian_id: a2, jumlah: 60_000 }])).toMatchObject({ kode: "TARIK_TIDAK_SAMA", rincian: { jumlah: 100_000, ditarik: 60_000 } });
    expect(await batal([{ pembelian_id: a.id, jumlah: 100_000 }])).toMatchObject({ kode: "TARIK_LEBIH_DARI_KREDIT", rincian: { indeks: 1, kredit: 0 } });
    expect(await batal([{ pembelian_id: UMUM, jumlah: 100_000 }])).toMatchObject({ kode: "TAGIHAN_TIDAK_DITEMUKAN" });
    const j = await batal([{ pembelian_id: a2, jumlah: 100_000 }]);
    expect(j.ok).toBe(true);
    expect([await sisaUtang(k, a.id), await sisaUtang(k, a2)]).toEqual([0, 100_000]);
    // no reversed bill owes anything
    const owed = await view("VUtangSupplier", "dibalik AND sisa > 0");
    expect(owed).toEqual([]);
  });

  it("[rev 3.8] (decision 221) tarik on a bill not reversed: at most what it has been paid; an unpaid bill cannot be made to owe more than its total", async () => {
    const a = await beliNon(100_000);
    const b = await beliNon(100_000);
    const c = await beliNon(50_000);
    const bayar = await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "rekening", jumlah: 100_000,
      alokasi: [{ pembelian_id: a.id, jumlah: 100_000 }] }, o1);
    const ps = bayar.data.pembayaran_supplier.id as string;
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, ps);
    const batal = (tarik: unknown) => aksi(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: ps,
      alasan: "Transfer gagal", persetujuan_id: s, tarik }, o1);
    const n0 = await hitungBaris(k, "alokasi_utang_supplier");
    // the review's cases: an unrelated unpaid bill (B 100 of 100, C 100 on a 50 bill)
    expect(await batal([{ pembelian_id: b.id, jumlah: 100_000 }])).toMatchObject({ kode: "TARIK_LEBIH_DARI_KREDIT", rincian: { indeks: 1, dibayar: 0 } });
    expect(await batal([{ pembelian_id: c.id, jumlah: 100_000 }])).toMatchObject({ kode: "TARIK_LEBIH_DARI_KREDIT", rincian: { indeks: 1, dibayar: 0 } });
    // the paid bill named twice: the sum counts
    expect(await batal([{ pembelian_id: a.id, jumlah: 60_000 }, { pembelian_id: a.id, jumlah: 60_000 }]))
      .toMatchObject({ kode: "TARIK_LEBIH_DARI_KREDIT", rincian: { indeks: 2, dibayar: 100_000 } });
    expect(await hitungBaris(k, "alokasi_utang_supplier")).toBe(n0);
    expect([await sisaUtang(k, a.id), await sisaUtang(k, b.id), await sisaUtang(k, c.id)]).toEqual([0, 100_000, 50_000]);
    // where the money really is: accepted, and A owes its own total again
    const j = await batal([{ pembelian_id: a.id, jumlah: 100_000 }]);
    expect(j.ok, j.kode).toBe(true);
    expect([await sisaUtang(k, a.id), await sisaUtang(k, b.id), await sisaUtang(k, c.id)]).toEqual([100_000, 100_000, 50_000]);
  });

  it("[rev 3.56] without tarik a bill gives back at most what it has been paid: PEMBAYARAN_SUDAH_DIPINDAH, then the owner's tarik", async () => {
    const [a, b] = [await beliNon(100_000), await beliNon(100_000)];
    const bayar = async (id: string) => (await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "rekening",
      jumlah: 100_000, alokasi: [{ pembelian_id: id, jumlah: 100_000 }] }, o1)).data.pembayaran_supplier.id as string;
    const [p1, p2] = [await bayar(a.id), await bayar(b.id)];
    const batal = async (id: string, s: string, lain: Record<string, unknown> = {}) => aksi(k, PEMILIK, CV, "batalkan_pembayaran_supplier",
      { versi: 1, pembayaran_supplier_id: id, alasan: "Transfer gagal", persetujuan_id: s, ...lain }, o1);
    const s1 = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, p1);
    const s2 = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, p2);
    // payment 1 (of A) is taken back from B: B owes its whole total, A still shows paid
    expect((await batal(p1, s1, { tarik: [{ pembelian_id: b.id, jumlah: 100_000 }] })).ok).toBe(true);
    expect([await sisaUtang(k, a.id), await sisaUtang(k, b.id)]).toEqual([0, 100_000]);
    const j0 = await jejak(k);
    const tolak = await batal(p2, s2);
    expect(await sisaUtang(k, b.id), "a bill owes at most its own total").toBe(100_000);
    expect(tolak).toMatchObject({ kode: "PEMBAYARAN_SUDAH_DIPINDAH", rincian: { tagihan: [{ id: b.id, nomor: b.nomor_nota, dipindah_ke: [] }] } });
    expect(await jejak(k)).toEqual(j0);
    expect((await batal(p2, s2, { tarik: [{ pembelian_id: a.id, jumlah: 100_000 }] })).ok).toBe(true);
    expect([await sisaUtang(k, a.id), await sisaUtang(k, b.id)]).toEqual([100_000, 100_000]);
  });

  it("review R-E14: a paid freight bill reversed; its credit moved by kredit to a purchase (dari_pembagian_ongkir_id)", async () => {
    const p = await beliNon(500_000);
    const pe = await beliNon(80_000, { supplier_id: SUP.eks });
    const o = (await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: "EKS-R14",
      tanggal_tagihan: "2027-01-05", jumlah: 60_000, cara_bayar: "tempo", pembelian_id: [p.id],
      bayar: { tempat: "rekening", jumlah: 60_000 } }, o1)).data.pembagian_ongkir;
    expect(await sisaUtang(k, null, o.id)).toBe(0);
    const s = await setuju(k, PEMILIK, CV, "batalkan_pembagian_ongkir", {}, o.id);
    const r = await aksiOk(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: o.id, alasan: "Tagihan dobel", persetujuan_id: s }, o1);
    expect(r.data.kredit_supplier).toBe(60_000);
    expect(r.peringatan).toContainEqual(expect.objectContaining({ kode: "LEBIH_BAYAR_SUPPLIER" }));
    expect(await sisaUtang(k, null, o.id)).toBe(-60_000);
    const j = await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.eks, tempat: "rekening", jumlah: 0,
      kredit: [{ dari: { pembagian_ongkir_id: o.id }, ke: { pembelian_id: pe.id }, jumlah: 60_000 }] }, o1);
    expect(j.data.tagihan).toEqual(expect.arrayContaining([{ id: o.id, sisa_sesudah: 0 }, { id: pe.id, sisa_sesudah: 20_000 }]));
    const rows = await k.query("SELECT pembelian_id, pembagian_ongkir_id, jumlah::int, dari_pembelian_id, dari_pembagian_ongkir_id FROM alokasi_utang_supplier WHERE sumber = 'pindahan' AND dari_pembagian_ongkir_id = $1 ORDER BY jumlah", [o.id]);
    expect(rows.rows).toEqual([
      { pembelian_id: null, pembagian_ongkir_id: o.id, jumlah: -60_000, dari_pembelian_id: null, dari_pembagian_ongkir_id: o.id },
      { pembelian_id: pe.id, pembagian_ongkir_id: null, jumlah: 60_000, dari_pembelian_id: null, dari_pembagian_ongkir_id: o.id }]);
  });
});

describe("catat_kas_keluar and the supplier money (4.10, 4.8)", () => {
  it("bayar_supplier is not a cash-out entry; rekening from a kasir; pembelian_tunai on rekening", async () => {
    expect((await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "bayar_supplier", jumlah: 1, catatan: "Uji" }, o1)).kode)
      .toBe("JENIS_KAS_TIDAK_BOLEH");
    expect(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", tempat: "rekening", jumlah: 1, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat" } });
    expect((await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "pembelian_tunai", tempat: "rekening", jumlah: 1, catatan: "Uji" }, o1)).kode)
      .toBe("JENIS_TIDAK_BOLEH_DI_REKENING");
  });

  it("the closing summary lists the drawer's supplier payments (tutup_sesi_kas ringkasan.bayar_supplier)", async () => {
    const a = await beliNon(70_000);
    await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "laci", jumlah: 70_000, referensi: "KW-TUTUP",
      alokasi: [{ pembelian_id: a.id, jumlah: 70_000 }] }, o1);
    const seharusnya = 5_000_000 + (await laci());
    const t = await aksiOk(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: SESI, uang_dihitung: seharusnya }, o1);
    expect(t.data.sesi_kas).toMatchObject({ uang_seharusnya: seharusnya, selisih: 0 });
    const by = t.data.ringkasan.bayar_supplier as { supplier_nama: string; jumlah: number; referensi: string | null }[];
    expect(by).toContainEqual(expect.objectContaining({ supplier_nama: "Toko Paku Uji", jumlah: 70_000, referensi: "KW-TUTUP" }));
    expect(by).toContainEqual(expect.objectContaining({ supplier_nama: "Toko Paku Uji", jumlah: 200_000, referensi: "KW-UJI-1" }));
    // a reversed payment's money came back into the drawer: its row is in per_jenis, netted
    expect(t.data.ringkasan.per_jenis.bayar_supplier).toBe(-(await k.query(
      "SELECT -sum(jumlah)::int AS s FROM mutasi_uang WHERE sesi_kas_id = $1 AND jenis = 'bayar_supplier'", [SESI])).rows[0].s);
  });
});

describe("replay and packages/kontrak", () => {
  it("a replayed bayar_supplier writes nothing and answers the same", async () => {
    const a = await beliNon(10_000);
    const kunci = kunciBaru();
    const m = { versi: 1, supplier_id: SUP.non, tempat: "rekening", jumlah: 10_000, alokasi: [{ pembelian_id: a.id, jumlah: 10_000 }] };
    const j1 = await aksiOk(k, PEMILIK, CV, "bayar_supplier", m, { ...o1, kunci });
    const j0 = await jejak(k);
    const j2 = await aksi(k, PEMILIK, CV, "bayar_supplier", m, { ...o1, kunci });
    expect(j2.ulangan).toBe(true);
    expect(j2.data).toEqual(j1.data);
    expect(await jejak(k)).toEqual(j0);
    expect((await aksi(k, PEMILIK, CV, "bayar_supplier", { ...m, jumlah: 5_000, alokasi: [{ pembelian_id: a.id, jumlah: 5_000 }] }, { ...o1, kunci })).kode)
      .toBe("KUNCI_SUDAH_DIPAKAI");
  });

  it("the zod schemas accept every payload the routines accepted in this file", async () => {
    const { ditolak, aksi: dilihat } = await zodMenerima(k);
    expect(ditolak).toEqual([]);
    for (const a of ["kaitkan_kas_pembelian", "bayar_supplier", "batalkan_pembayaran_supplier", "koreksi_pembelian"]) expect(dilihat).toContain(a);
  });
});

// Last in the file: its bills add to the supplier's totals that the tests above read.
describe("VUtangSupplier.lewat on both sides of today (4.8)", () => {
  it("lewat: owed past the due date, yes, from the day after and also when partly paid; due later, due today, paid in full, cancelled or in credit, no; VSaldoSupplier.lewat adds the same bills", async () => {
    // the bills carry their own due dates: 8 Dec 2026 is before any day these tests run on, 2099 after (the bill of
    // the first test is due on 19 Jan 2027 and shows one side only, whichever day it is). Every note is dated
    // 1 Dec 2026, a past day: a view that compared the note's date would call the bill due in 2099 overdue
    const lama = { tanggal_nota: "2026-12-01", jatuh_tempo: "2026-12-08" };
    const lalu = await beliNon(110_000, lama);
    const nanti = await beliNon(120_000, { tanggal_nota: "2026-12-01", jatuh_tempo: "2099-12-31" });
    const lunas = await beliNon(130_000, { ...lama, bayar: { tempat: "rekening", jumlah: 130_000 } });
    // due today and due yesterday, on the database's own clock: a bill is overdue from the day after its due date,
    // not later. The bill due yesterday is partly paid: what is left of it is overdue
    const { h: hariDb, k: kemarin } = (await k.query("SELECT tanggal_wib(now())::text AS h, (tanggal_wib(now()) - 1)::text AS k")).rows[0] as { h: string; k: string };
    const kini = await beliNon(140_000, { tanggal_nota: "2026-12-01", jatuh_tempo: hariDb });
    const baruLewat = await beliNon(160_000, { tanggal_nota: "2026-12-01", jatuh_tempo: kemarin, bayar: { tempat: "rekening", jumlah: 10_000 } });
    // cancelled before anything was paid: nothing is owed on it, although its total is above what was paid
    const batal = await beliNon(170_000, lama);
    await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: batal.id, alasan: "Supplier salah",
      persetujuan_id: await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, batal.id) }, o1);
    // paid by transfer, then cancelled: the payment stays as a credit on the bill (sisa below zero), past its due date
    const kredit = await beliNon(150_000, { ...lama, bayar: { tempat: "rekening", jumlah: 150_000 } });
    await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: kredit.id, alasan: "Supplier salah",
      persetujuan_id: await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, kredit.id) }, o1);
    const baris = async (id: string) => (await k.query(`SELECT jatuh_tempo::text AS j, sisa::int AS sisa, lewat,
        umur_hari = tanggal_wib(now()) - jatuh_tempo AS umur_benar FROM (${sqlView("VUtangSupplier")}) v WHERE pembelian_id = $1`, [id])).rows;
    expect(await baris(lalu.id)).toEqual([{ j: "2026-12-08", sisa: 110_000, lewat: true, umur_benar: true }]);
    expect(await baris(nanti.id)).toEqual([{ j: "2099-12-31", sisa: 120_000, lewat: false, umur_benar: true }]);
    expect(await baris(lunas.id)).toEqual([{ j: "2026-12-08", sisa: 0, lewat: false, umur_benar: true }]);
    expect(await baris(kredit.id)).toEqual([{ j: "2026-12-08", sisa: -150_000, lewat: false, umur_benar: true }]);
    expect(await baris(batal.id)).toEqual([{ j: "2026-12-08", sisa: 0, lewat: false, umur_benar: true }]);
    expect(await baris(baruLewat.id)).toEqual([{ j: kemarin, sisa: 150_000, lewat: true, umur_benar: true }]);
    // the bill due today: the day is read in the same statement, so a run across midnight compares like with like
    const k1 = (await k.query(`SELECT jatuh_tempo::text AS j, sisa::int AS sisa, lewat, umur_hari::int AS umur, tanggal_wib(now())::text AS hari
        FROM (${sqlView("VUtangSupplier")}) v WHERE pembelian_id = $1`, [kini.id])).rows[0] as { j: string; sisa: number; lewat: boolean; umur: number; hari: string };
    expect([k1.j, k1.sisa]).toEqual([hariDb, 140_000]);
    expect(k1.lewat).toBe(k1.j < k1.hari);
    if (k1.hari === hariDb) expect([k1.lewat, k1.umur]).toEqual([false, 0]);
    // the supplier's total of overdue debt adds the same bills (bills, total and day come from one statement)
    type Tagihan = { j: string; sisa: number; lewat: boolean; hari: string; lewat_saldo: number };
    const t = (await k.query(`SELECT v.jatuh_tempo::text AS j, v.sisa::int AS sisa, v.lewat, tanggal_wib(now())::text AS hari,
        (SELECT s.lewat::int FROM (${sqlView("VSaldoSupplier")}) s WHERE s.toko_id = v.toko_id AND s.supplier_id = v.supplier_id) AS lewat_saldo
        FROM (${sqlView("VUtangSupplier")}) v WHERE v.toko_id = $1 AND v.supplier_id = $2`, [CV, SUP.non])).rows as Tagihan[];
    const jumlah = (f: (x: Tagihan) => boolean): number => t.filter((x) => x.sisa > 0 && f(x)).reduce((n, x) => n + x.sisa, 0);
    // every bill of this supplier, those of the tests above too: overdue is "still owed and past its due date"
    for (const x of t) expect(x.lewat, `due ${x.j}, sisa ${x.sisa}, today ${x.hari}`).toBe(x.sisa > 0 && x.j < x.hari);
    const harap = jumlah((x) => x.j < x.hari);
    expect(harap).toBeGreaterThanOrEqual(110_000 + 150_000);
    // the sums a wrong view would give are other numbers here, so the comparison below tells them apart: one that
    // compared the other way round, one without the date, one that never calls a bill overdue ...
    for (const lain of [jumlah((x) => x.j > x.hari), jumlah(() => true), 0]) expect(lain).not.toBe(harap);
    // ... and one that calls a bill overdue on its due date (a bill is due today, unless midnight has just passed)
    if (t[0]!.hari === hariDb) expect(jumlah((x) => x.j === x.hari)).toBeGreaterThanOrEqual(140_000);
    expect(new Set(t.map((x) => x.lewat_saldo))).toEqual(new Set([harap]));
  });
});

void W2;
