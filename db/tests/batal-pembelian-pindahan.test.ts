// [rev 3.56] batalkan_pembelian after koreksi_pembelian (spec 4.6): the drawer cash that the Koreksi carried to the
// replacement (sumber 'pindahan') is freed with the cancelled replacement, so it can pay the purchase entered again
// under the right supplier. The cancel without a Koreksi is in utang.test.ts. Every name and amount is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUP, barangBaru, beli, jejak, muatanBeli, nomorBaru, o1, o2, setuju, siapkanBeli, sisaUtang } from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { CV, type Jawaban, KASIR, PEMILIK, TOKO2, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";
import { bacaView } from "./saldo-bantu.ts";

let db: DbUji;
let k: pg.Client;
let B: { id: string; sj: string };
let SESI = "";
beforeAll(async () => {
  db = await isiUji("batal_pindahan");
  k = db.klien;
  await siapkanBeli(k);
  B = await barangBaru(k, CV);
  SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 5_000_000 }, o1)).data.sesi_kas.id;
}, 120_000);
afterAll(async () => { await db?.tutup(); });

type Kas = [string, number][];
const lampir = (kas: Kas) => kas.map(([mutasi_uang_id, jumlah]) => ({ mutasi_uang_id, jumlah }));
const kasTunai = async (jumlah: number): Promise<string> => (await aksiOk(k, KASIR, CV, "catat_kas_keluar",
  { versi: 1, jenis: "pembelian_tunai", jumlah, catatan: "Beli barang uji" }, o1)).data.mutasi_uang.id;
/** The amount of a cash-out that can still be attached. */
const kasSisa = async (mu: string) => Number((await bacaView(k, "VKasPembelianTunai", "v.mutasi_uang_id = $1", [mu]))[0]!.sisa);
const saldo = async (sup: string) => {
  const x = (await bacaView(k, "VSaldoSupplier", "v.toko_id = $1 AND v.supplier_id = $2", [CV, sup]))[0];
  return { utang: Number(x?.utang ?? 0), kredit: Number(x?.kredit ?? 0) };
};
const laci = async () => Number((await k.query("SELECT coalesce(sum(jumlah), 0)::bigint s FROM mutasi_uang WHERE sesi_kas_id = $1", [SESI])).rows[0].s);
const supplierBaru = async (nama: string): Promise<string> => (await aksiOk(k, PEMILIK, CV, "simpan_supplier",
  { versi: 1, supplier: { id: null, nama, pkp: false, harga_termasuk_ppn: false } }, o1)).data.supplier.id;

const beliSatu = (sup: string, total: number, kas: Kas = []) => beli(k, PEMILIK, CV, muatanBeli(sup, B.id, B.sj, "1", total,
  { total_tampil: total, kas_tunai: lampir(kas) }));
async function beliOk(sup: string, total: number, kas: Kas = []): Promise<string> {
  const j = await beliSatu(sup, total, kas);
  if (!j.ok) throw new Error(`${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.pembelian.id;
}
async function koreksi(id: string, sup: string, total: number, kas: Kas = []): Promise<{ id: string; pindahan: number; kredit: number }> {
  const pengganti = muatanBeli(sup, B.id, B.sj, "1", total, { total_tampil: total, kas_tunai: lampir(kas) });
  delete pengganti.versi;
  const d = (await aksiOk(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: id, alasan: "Harga salah", pengganti,
    persetujuan_id: await setuju(k, PEMILIK, CV, "koreksi_pembelian", { pengganti }, id) }, o1)).data;
  return { id: d.pembelian_baru.pembelian.id, pindahan: d.pindahan, kredit: d.kredit_supplier };
}
const bayarRek = async (sup: string, id: string, jumlah: number): Promise<string> => (await aksiOk(k, PEMILIK, CV, "bayar_supplier",
  { versi: 1, supplier_id: sup, tempat: "rekening", jumlah, alokasi: [{ pembelian_id: id, jumlah }] }, o1)).data.pembayaran_supplier.id;
const batalBayar = async (ps: string, tarik: Kas | null) => aksi(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1,
  pembayaran_supplier_id: ps, alasan: "Salah transfer", persetujuan_id: await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, ps),
  ...(tarik ? { tarik: tarik.map(([pembelian_id, jumlah]) => ({ pembelian_id, jumlah })) } : {}) }, o1);
/** Takes `jumlah` of the money on bill `dari` back: a transfer on another bill of the supplier is reversed from it. */
async function tarikDari(sup: string, dari: string, jumlah: number) {
  const ps = await bayarRek(sup, await beliOk(sup, jumlah), jumlah);
  expect((await batalBayar(ps, [[dari, jumlah]])).kode).toBe("OK");
}

const buku = async () => {
  const sisa = Object.fromEntries((await k.query("SELECT id, _sisa_utang(id, NULL)::bigint s FROM pembelian WHERE jenis = 'pembelian'")).rows
    .map((x) => [x.id as string, Number(x.s)]));
  const kas = Object.fromEntries((await k.query(`SELECT mutasi_uang_id m, sum(jumlah)::bigint s FROM alokasi_utang_supplier WHERE sumber = 'kas_tunai'
    GROUP BY 1`)).rows.map((x) => [x.m as string, Number(x.s)]));
  const pindahan = Number((await k.query("SELECT coalesce(sum(jumlah), 0)::bigint s FROM alokasi_utang_supplier WHERE sumber = 'pindahan'")).rows[0].s);
  return { sisa, kas, pindahan };
};
const mintaBatal = (id: string) => setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, id);
const kirimBatal = (id: string, s: string, kunci = kunciBaru()): Promise<Jawaban> => aksi(k, PEMILIK, CV, "batalkan_pembelian",
  { versi: 1, pembelian_id: id, alasan: "Supplier salah", persetujuan_id: s }, { ...o1, kunci });
/** Cancels, and checks what holds for every cancel: no other bill's balance moves, the 'pindahan' rows still sum to 0, no
 *  cash-out is attached below 0, the cancelled bill keeps exactly kredit_supplier, the drawer is untouched, the warning agrees. */
async function batal(id: string, kunci = kunciBaru(), setujuan?: string): Promise<number> {
  const s = setujuan ?? await mintaBatal(id);
  const total = Number((await k.query("SELECT total FROM pembelian WHERE id = $1", [id])).rows[0].total);
  const [b0, l0] = [await buku(), await laci()];
  const j = await kirimBatal(id, s, kunci);
  expect(j.ok, `${j.kode} ${JSON.stringify(j.rincian)}`).toBe(true);
  const b1 = await buku();
  const kredit = j.data.kredit_supplier as number;
  expect(b1.sisa).toEqual({ ...b0.sisa, [id]: 0 - kredit });
  expect(b1.pindahan).toBe(0);
  const lepas = Object.keys(b0.kas).reduce((a, m) => a + b0.kas[m]! - b1.kas[m]!, 0);
  expect(lepas, "freed cash + credit left = what was paid on the bill").toBe(total - b0.sisa[id]! - kredit);
  expect(Object.values(b1.kas).every((x) => x >= 0)).toBe(true);
  expect(await laci()).toBe(l0);
  expect(j.peringatan.filter((x: { kode: string }) => x.kode === "LEBIH_BAYAR_SUPPLIER").map((x: { rincian: unknown }) => x.rincian))
    .toEqual(kredit > 0 ? [{ jumlah: kredit }] : []);
  return kredit;
}
/** The rows of a bill, by source, then amount. */
const baris = async (id: string) => (await k.query(`SELECT a.sumber, a.jumlah::int, a.mutasi_uang_id mu, a.dari_pembelian_id dari FROM alokasi_utang_supplier a
  WHERE a.pembelian_id = $1 ORDER BY a.sumber, a.jumlah DESC`, [id])).rows;

describe("batalkan_pembelian of a Koreksi replacement frees the drawer cash it was paid with", () => {
  it("price corrected, then the wrong supplier found: the cash is free, pays the right bill, and nobody owes anybody", async () => {
    const [benar, salah] = [await supplierBaru("Toko Lem Uji"), await supplierBaru("Toko Engsel Uji")];
    const mu = await kasTunai(100_000);
    const a = await beliOk(salah, 110_000, [[mu, 100_000]]);
    const b = await koreksi(a, salah, 100_000);
    expect(b).toMatchObject({ pindahan: 100_000, kredit: 0 });
    expect(await kasSisa(mu)).toBe(0);

    const kunci = kunciBaru();
    const [s, s2] = [await mintaBatal(b.id), await mintaBatal(b.id)];
    expect(await batal(b.id, kunci, s), "no credit is left at the wrong supplier").toBe(0);
    expect(await kasSisa(mu), "the cash is free again").toBe(100_000);
    expect(await saldo(salah)).toEqual({ utang: 0, kredit: 0 });
    // each bill's own rows tell where the money went
    expect(await baris(b.id)).toEqual([{ sumber: "pindahan", jumlah: 100_000, mu: null, dari: a }, { sumber: "pindahan", jumlah: -100_000, mu: null, dari: b.id }]);
    expect(await baris(a)).toEqual([{ sumber: "kas_tunai", jumlah: 100_000, mu, dari: null }, { sumber: "kas_tunai", jumlah: -100_000, mu, dari: null },
      { sumber: "pindahan", jumlah: 100_000, mu: null, dari: b.id }, { sumber: "pindahan", jumlah: -100_000, mu: null, dari: a }]);
    const log = (await k.query(`SELECT l.sesudah FROM log_audit l JOIN alokasi_utang_supplier x ON x.id::text = l.rekaman_id JOIN permintaan_aksi p ON p.id = x.permintaan_aksi_id
      WHERE l.tabel = 'alokasi_utang_supplier' AND p.aksi = 'batalkan_pembelian' AND x.pembelian_id = ANY($1) ORDER BY x.sumber, x.jumlah`, [[a, b.id]])).rows;
    expect(log.map((x) => x.sesudah)).toMatchObject([{ pembelian_id: a, mutasi_uang_id: mu, jumlah: -100_000, sumber: "kas_tunai" },
      { pembelian_id: b.id, dari_pembelian_id: b.id, jumlah: -100_000, sumber: "pindahan" }, { pembelian_id: a, dari_pembelian_id: b.id, jumlah: 100_000, sumber: "pindahan" }]);

    // the same request again, and a second cancel, free nothing more
    const j0 = await jejak(k);
    expect(await kirimBatal(b.id, s, kunci)).toMatchObject({ ok: true, ulangan: true });
    expect((await kirimBatal(b.id, s2)).kode).toBe("PEMBELIAN_SUDAH_DIBALIK");
    expect(await jejak(k)).toEqual(j0);
    expect(await kasSisa(mu)).toBe(100_000);

    // exactly the freed amount pays the purchase of the right supplier, not one rupiah more
    expect(await beliSatu(benar, 100_001, [[mu, 100_001]])).toMatchObject({ kode: "KAS_SUDAH_DIKAITKAN", rincian: { sisa: 100_000 } });
    const c = await beliOk(benar, 100_000, [[mu, 100_000]]);
    expect([await sisaUtang(k, a), await sisaUtang(k, b.id), await sisaUtang(k, c), await kasSisa(mu)]).toEqual([0, 0, 0, 0]);
    expect([await saldo(salah), await saldo(benar)]).toEqual([{ utang: 0, kredit: 0 }, { utang: 0, kredit: 0 }]);
    expect(await beliSatu(benar, 1, [[mu, 1]])).toMatchObject({ kode: "KAS_SUDAH_DIKAITKAN", rincian: { sisa: 0 } });
  });

  it("the old bill had a transfer and drawer cash: only the cash is freed; the transfer stays a credit and is taken back by tarik", async () => {
    const sup = await supplierBaru("Toko Transfer Uji");
    const [m1, m2] = [await kasTunai(25_000), await kasTunai(15_000)];
    const a = await beliOk(sup, 110_000, [[m1, 25_000], [m2, 15_000]]);
    const ps = await bayarRek(sup, a, 60_000);
    const b = await koreksi(a, sup, 100_000);
    expect(b).toMatchObject({ pindahan: 100_000, kredit: 0 });
    expect(await batal(b.id)).toBe(60_000);
    expect([await kasSisa(m1), await kasSisa(m2)]).toEqual([25_000, 15_000]);
    expect(await saldo(sup)).toEqual({ utang: 0, kredit: 60_000 });
    // the payment's money sits on the cancelled replacement, and the refusal says so
    expect(await batalBayar(ps, null)).toMatchObject({ kode: "PEMBAYARAN_SUDAH_DIPINDAH", rincian: { tagihan: [{ id: a, dipindah_ke: [b.id] }] } });
    expect((await batalBayar(ps, [[b.id, 60_000]])).kode).toBe("OK");
    expect(await saldo(sup)).toEqual({ utang: 0, kredit: 0 });
  });

  it("a payment made on the replacement itself stays its credit", async () => {
    const sup = await supplierBaru("Toko Bayar Susulan Uji");
    const mu = await kasTunai(70_000);
    const b = await koreksi(await beliOk(sup, 90_000, [[mu, 70_000]]), sup, 100_000);
    const ps = await bayarRek(sup, b.id, 30_000);
    expect(await batal(b.id)).toBe(30_000);
    expect(await kasSisa(mu)).toBe(70_000);
    expect((await batalBayar(ps, [[b.id, 30_000]])).kode).toBe("OK");
    expect(await saldo(sup)).toEqual({ utang: 0, kredit: 0 });
  });

  it("part of the money was taken back by a tarik before the cancel: only what the bill still holds is freed, oldest cash-out first", async () => {
    const sup = await supplierBaru("Toko Tarik Uji");
    const [m1, m2] = [await kasTunai(60_000), await kasTunai(40_000)];
    const a = await beliOk(sup, 120_000, [[m1, 60_000]]);
    await aksiOk(k, PEMILIK, CV, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: m2, pembelian_id: a, jumlah: 40_000 }, { waktu: "2027-01-05T04:00:00.000Z" });
    const b = await koreksi(a, sup, 100_000);
    await tarikDari(sup, b.id, 30_000);
    expect(await batal(b.id)).toBe(0);
    expect([await kasSisa(m1), await kasSisa(m2)], "60,000 of the first, 10,000 of the second").toEqual([60_000, 10_000]);
    expect(await sisaUtang(k, a)).toBe(0);
  });

  it("Koreksi twice, each bill with its own cash: all of it is freed; capped, the nearest bill's cash goes first", async () => {
    const sup = await supplierBaru("Toko Rantai Uji");
    const rantai = async () => {
      const [m1, m2, m3] = [await kasTunai(60_000), await kasTunai(30_000), await kasTunai(10_000)];
      const a = await beliOk(sup, 110_000, [[m1, 60_000]]);
      const b = await koreksi(a, sup, 105_000, [[m2, 30_000]]);
      const c = await koreksi(b.id, sup, 100_000, [[m3, 10_000]]);
      expect([b.pindahan, c.pindahan]).toEqual([60_000, 90_000]);
      return { c: c.id, bebas: async () => [await kasSisa(m1), await kasSisa(m2), await kasSisa(m3)] };
    };
    const x = await rantai();
    expect(await batal(x.c)).toBe(0);
    expect(await x.bebas()).toEqual([60_000, 30_000, 10_000]);
    const y = await rantai();
    await tarikDari(sup, y.c, 65_000);
    expect(await batal(y.c)).toBe(0);
    expect(await y.bebas(), "35,000 left on the bill: 10,000 of its own cash, then 25,000 of the bill before it").toEqual([0, 25_000, 10_000]);
  });

  it("a narrow Koreksi in the middle of the chain limits what comes back from before it", async () => {
    const sup = await supplierBaru("Toko Sempit Uji");
    const mu = await kasTunai(100_000);
    const a = await beliOk(sup, 100_000, [[mu, 100_000]]);
    const b = await koreksi(a, sup, 70_000);
    expect(b).toMatchObject({ pindahan: 70_000, kredit: 30_000 });
    const c = await koreksi(b.id, sup, 90_000);
    await bayarRek(sup, c.id, 20_000);
    expect(await batal(c.id), "the transfer").toBe(20_000);
    expect(await kasSisa(mu)).toBe(70_000);
    expect(await sisaUtang(k, a)).toBe(-30_000);
  });

  it("credit moved onto the replacement from an unrelated bill stays a credit; that bill's cash is not touched", async () => {
    const sup = await supplierBaru("Toko Kredit Uji");
    const [m1, m2] = [await kasTunai(50_000), await kasTunai(60_000)];
    const lain = await beliOk(sup, 60_000, [[m2, 60_000]]);
    await koreksi(lain, sup, 40_000);                                          // 20,000 stays as credit on `lain`
    const b = await koreksi(await beliOk(sup, 80_000, [[m1, 50_000]]), sup, 70_000);
    await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: sup, tempat: "rekening", jumlah: 0, alokasi: [],
      kredit: [{ dari: { pembelian_id: lain }, ke: { pembelian_id: b.id }, jumlah: 20_000 }] }, o1);
    expect(await batal(b.id)).toBe(20_000);
    expect([await kasSisa(m1), await kasSisa(m2)]).toEqual([50_000, 0]);
  });

  it("the two stores stay apart: the other store can neither cancel the replacement nor use the freed cash", async () => {
    const mu = await kasTunai(20_000);
    const b = await koreksi(await beliOk(SUP.non, 30_000, [[mu, 20_000]]), SUP.non, 20_000);
    const s = await mintaBatal(b.id);
    const j0 = await jejak(k);
    expect((await aksi(k, PEMILIK, TOKO2, "batalkan_pembelian", { versi: 1, pembelian_id: b.id, alasan: "Uji", persetujuan_id: s }, o2)).ok).toBe(false);
    expect(await jejak(k)).toEqual(j0);
    expect(await batal(b.id)).toBe(0);
    const b2 = await barangBaru(k, TOKO2);
    expect((await beli(k, PEMILIK, TOKO2, muatanBeli(SUP.non, b2.id, b2.sj, "1", 20_000, { total_tampil: 20_000, tanggal_nota: "2027-02-03",
      tanggal_terima: "2027-02-03", kas_tunai: lampir([[mu, 20_000]]) }), o2)).kode).toBe("KAS_BUKAN_PEMBELIAN_TUNAI");
    expect(await kasSisa(mu)).toBe(20_000);
  });
});

// As it is today, written down so that a change is a decision (lane P4 of rev 3.56, decision 4): not a wish.
describe("drawer cash that no action frees yet", () => {
  it("Koreksi to a lower total: the part the replacement did not need stays attached, a credit usable only at the same supplier", async () => {
    const [sup, lain] = [await supplierBaru("Toko Lebih Uji"), await supplierBaru("Toko Lain Uji")];
    const mu = await kasTunai(100_000);
    const a = await beliOk(sup, 100_000, [[mu, 100_000]]);
    const b = await koreksi(a, sup, 80_000);
    expect(b).toMatchObject({ pindahan: 80_000, kredit: 20_000 });
    expect(await batal(b.id)).toBe(0);
    expect([await kasSisa(mu), await sisaUtang(k, a), await sisaUtang(k, b.id)]).toEqual([80_000, -20_000, 0]);
    expect(await saldo(sup)).toEqual({ utang: 0, kredit: 20_000 });
    expect(await beliSatu(lain, 100_000, [[mu, 100_000]])).toMatchObject({ kode: "KAS_SUDAH_DIKAITKAN", rincian: { sisa: 80_000 } });
    // the old bill cannot be cancelled again (the approval is refused already)
    await expect(mintaBatal(a)).rejects.toThrow(/PEMBELIAN_SUDAH_DIBALIK/);
    const kredit = (ke: string) => aksi(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: sup, tempat: "rekening", jumlah: 0, alokasi: [],
      kredit: [{ dari: { pembelian_id: a }, ke: { pembelian_id: ke }, jumlah: 20_000 }] }, o1);
    expect((await kredit(await beliOk(lain, 20_000))).kode).toBe("TAGIHAN_TIDAK_DITEMUKAN");
    expect((await kredit(await beliOk(sup, 20_000))).kode).toBe("OK");
    expect([await kasSisa(mu), await sisaUtang(k, a)]).toEqual([80_000, 0]);
  });

  it("a cancelled freight bill keeps its drawer cash as a credit (the freight form sends no kas_tunai)", async () => {
    const mu = await kasTunai(5_000);
    const p = await beliOk(SUP.non, 100_000);
    const og = (await aksiOk(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP.eks, nomor_tagihan: nomorBaru("ONG"), tanggal_tagihan: "2027-01-05",
      jumlah: 5_000, metode: "qty", cara_bayar: "tempo", pembelian_id: [p], kas_tunai: lampir([[mu, 5_000]]) }, o1)).data.pembagian_ongkir.id;
    const j = await aksiOk(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: og, alasan: "Uji",
      persetujuan_id: await setuju(k, PEMILIK, CV, "batalkan_pembagian_ongkir", {}, og) }, o1);
    expect(j.data.kredit_supplier).toBe(5_000);
    expect([await kasSisa(mu), await sisaUtang(k, null, og)]).toEqual([0, -5_000]);
  });
});
