// [rev 3.53] Paying a commission with PPh 21 withheld (spec 2.3.56, 3.6 potong_komisi, 4.10 "Komisi"; decisions
// 389-394): bayar_komisi and batalkan_bayar_komisi, the balance (_saldo_komisi: accrued on notas not ended − bruto paid
// not cancelled, per store, may be negative), the drawer, the office cash and the bank account, the identity rule, the
// shown neto, replay, two tills at once, store separation, the cancellation, catat_kas_keluar refusing the kind, and
// the owner's views VBayarKomisi and VSaldoKomisi. [rev 3.54] (decision 400) A payment by anyone but the owner needs the
// owner's approval of kind 'komisi', whatever its amount: bayar() sends without one, bayarSetuju() asks, has the owner
// approve and pays. Every name, number and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN } from "../../packages/kontrak/src/index.ts";
import { setuju } from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import {
  ADMIN, BRG, CV, type Jawaban, KASIR, KONSULTAN, type OpsiAksi, PEMILIK, PLG1, SENIOR, SJ, TOKO2, UMUM, W0, W1, aksi, aksiOk, hitungBaris,
  isiAdmin, isiUji, kunciBaru,
} from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { bacaView } from "./saldo-bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
let db: DbUji;
let k: pg.Client;
const o1: OpsiAksi = { waktu: W1 };
/** 2027-02-03 10:00 WIB: store 2 sells (from 2027-02-01) */
const W2 = "2027-02-03T03:00:00.000Z";
const o2: OpsiAksi = { waktu: W2 };
const KASIR_DUA = "uid-kasir-dua-kb";
let SESI = "";
const P: Record<string, string> = {};
const trip = (qty = "1") => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty });
const cat = (qty = "1") => ({ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty });

/** A CV nota of one sheet for Umum with the recipient's commission (120,000 − 115,000 = 5,000 -> 4,505 on the PKP CV). */
const jualKomisi = async (penerima: string, lain: Partial<NotaUji> = {}, opsi: OpsiAksi = o1, toko = CV): Promise<string> => {
  const j = await simpanNota(k, KASIR, toko, { baris: [toko === CV ? trip() : cat()], komisi: { penerima_id: penerima, jumlah: toko === CV ? 4505 : 10000 },
    ...lain }, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data.nota.id as string;
};
/** [review of rev 3.54] A CV nota of one sheet sold at a raised price: the commission is bb((harga − 115,000) / 1.11). */
const jualKomisiHarga = (penerima: string, harga: number, jumlah: number): Promise<string> =>
  jualKomisi(penerima, { baris: [{ ...trip(), harga_manual: { harga } }], komisi: { penerima_id: penerima, jumlah } });
/** The bayar_komisi payload; neto_tampil defaults to bruto − bb(bruto × 2.5 %) (the CV's 50 % × 500 bp). */
const muatan = (penerima: string, bruto: number, lain: J = {}): J => ({ versi: 1, penerima_id: penerima, bruto, tempat: "laci",
  nota_id: null, catatan: null, neto_tampil: bruto - Math.floor((bruto * 25 + 500) / 1000), ...lain });
const bayar = (uid: string, penerima: string, bruto: number, lain: J = {}, opsi: OpsiAksi = o1, toko = CV): Promise<Jawaban> =>
  aksi(k, uid, toko, "bayar_komisi", muatan(penerima, bruto, lain), opsi);
/** The rincian of a 'komisi' request: the payload without versi and persetujuan_id. */
const rincianDari = (m: J): J => {
  const { versi: _v, persetujuan_id: _p, ...r } = m;
  return r;
};
/** [rev 3.54] (decision 400) bayar() with the owner's approval: `uid` asks, the owner approves, `uid` pays. */
const bayarSetuju = async (uid: string, penerima: string, bruto: number, lain: J = {}, opsi: OpsiAksi = o1, toko = CV): Promise<Jawaban> =>
  bayar(uid, penerima, bruto, { ...lain, persetujuan_id: await setuju(k, uid, toko, "komisi", rincianDari(muatan(penerima, bruto, lain)), null, opsi) },
    opsi, toko);
/** [review of rev 3.54] What the request stores: the six keys and the recipient as the database read him (4.5). */
const tersimpan = async (m: J): Promise<J> => ({ ...rincianDari(m),
  ...(await k.query("SELECT nama AS penerima_nama, jenis_identitas, nomor_identitas FROM pelanggan WHERE id = $1", [m.penerima_id])).rows[0] });
const saldo = async (penerima: string, toko = CV): Promise<number> =>
  Number((await k.query("SELECT _saldo_komisi($1, $2) AS s", [toko, penerima])).rows[0].s);
const laci = async (): Promise<number> => Number((await k.query("SELECT _uang_seharusnya_sesi($1::uuid) AS u", [SESI])).rows[0].u);
const tolak = (j: Jawaban) => [j.kode, j.rincian ?? null];

beforeAll(async () => {
  db = await isiUji("komisi_bayar");
  k = db.klien;
  await isiAdmin(k);
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, { waktu: W0 });
  await aksiOk(k, PEMILIK, TOKO2, "simpan_pengguna", { versi: 1, uid: KASIR_DUA, nama: "Kasir Uji Toko Dua" }, { waktu: W0 });
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR_DUA, peran: "kasir" }, { waktu: W0 });
  const tukang = async (kode: string, nama: string, x: J = { jenis_identitas: "nik", nomor_identitas: `3201000000000${kode.slice(-3)}` }) => {
    const id = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode, nama, jenis: "tukang",
      orang_badan: "orang_pribadi", ...x } }, { waktu: W0 })).data.pelanggan.id as string;
    for (const toko of [CV, TOKO2]) {
      await aksiOk(k, PEMILIK, toko, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: id, tingkat_harga: "tukang", tempo_boleh: false,
        limit_tempo: 0, lama_tempo_hari: null }, { waktu: W0 });
    }
    return id;
  };
  P.a = await tukang("KB-101", "Tukang Uji Kamboja");
  P.b = await tukang("KB-102", "Tukang Uji Cempaka");
  P.c = await tukang("KB-103", "Tukang Uji Dahlia");
  P.d = await tukang("KB-104", "Tukang Uji Teratai");
  P.e = await tukang("KB-105", "Tukang Uji Melati");
  P.f = await tukang("KB-107", "Tukang Uji Kenanga");
  P.g = await tukang("KB-108", "Tukang Uji Anggrek");
  P.h = await tukang("KB-109", "Tukang Uji Mawar");
  P.i = await tukang("KB-110", "Tukang Uji Seruni");
  P.j = await tukang("KB-111", "Tukang Uji Lavender");
  P.k = await tukang("KB-112", "Tukang Uji Tulip");
  P.l = await tukang("KB-113", "Tukang Uji Bakung");
  P.m = await tukang("KB-114", "Tukang Uji Kemuning");
  P.n = await tukang("KB-115", "Tukang Uji Flamboyan");
  P.o = await tukang("KB-116", "Tukang Uji Alamanda");
  P.mati = await tukang("KB-106", "Tukang Uji Lama");
  await isiStok(k, CV, BRG.trip, "200", 80000);
  await isiStok(k, TOKO2, BRG.cat, "50", 150000);
  SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { waktu: "2027-01-05T01:00:00.000Z" })).data.sesi_kas.id;
});
afterAll(async () => {
  await db?.tutup();
});

describe("bayar_komisi from the drawer", () => {
  let NOTA = "";
  it("a kasir pays 11,100 of a 13,515 balance: PPh 21 bb(277.5) = 278, neto 10,822; the stored figures; the drawer is 10,822 less", async () => {
    NOTA = await jualKomisiHarga(P.a!, 130002, 13515); // [review of rev 3.54] one nota: a payment naming it is bounded by its commission
    expect(await saldo(P.a)).toBe(13515);
    const sebelum = await laci();
    const j = await bayarSetuju(KASIR, P.a, 11100, { nota_id: NOTA, catatan: "Nota pertama", neto_tampil: 10822 });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.saldo).toBe(2415);
    expect(j.data.bayar_komisi).toMatchObject({ toko_id: CV, penerima_id: P.a, tanggal: "2027-01-05", bruto: 11100, dasar_persen: 50,
      tarif_bp: 500, pph21: 278, neto: 10822, tempat: "laci", sesi_kas_id: SESI, nota_id: NOTA, penerima_nama: "Tukang Uji Kamboja",
      jenis_identitas: "nik", nomor_identitas: "3201000000000101", catatan: "Nota pertama", dibuat_oleh: KASIR });
    expect(j.data.mutasi_uang).toMatchObject({ tempat: "laci", sesi_kas_id: SESI, jenis: "komisi_dibayar", jumlah: -10822,
      catatan: "Komisi Tukang Uji Kamboja; Nota pertama", bayar_komisi_id: j.data.bayar_komisi.id, bayar_komisi_dibayar: j.data.bayar_komisi.id,
      membalik_mutasi_id: null });
    P.bayar1 = j.data.bayar_komisi.id;
    expect(await laci()).toBe(sebelum - 10822);
    expect(await saldo(P.a)).toBe(2415);
    const a = await k.query("SELECT tabel, sesudah FROM log_audit WHERE rekaman_id = $1", [j.data.mutasi_uang.id]);
    expect(a.rows).toHaveLength(1);
    expect(a.rows[0]).toMatchObject({ tabel: "mutasi_uang", sesudah: { jenis: "komisi_dibayar", jumlah: -10822, bayar_komisi_id: P.bayar1,
      bruto: 11100, pph21: 278, neto: 10822, saldo_sesudah: 2415 } });
  });

  it("the worked example 10,000 -> PPh 21 250, neto 9,750; 1 -> 0 / 1", async () => {
    await jualKomisi(P.e);
    await jualKomisi(P.e);
    await jualKomisi(P.e);
    const j = await bayarSetuju(KASIR, P.e, 10000, { neto_tampil: 9750 });
    expect(j.data.bayar_komisi).toMatchObject({ bruto: 10000, pph21: 250, neto: 9750 });
    const s = await bayarSetuju(SENIOR, P.e, 1, { neto_tampil: 1 });
    expect(s.data.bayar_komisi).toMatchObject({ bruto: 1, pph21: 0, neto: 1 });
    expect(s.data.saldo).toBe(13515 - 10001);
  });

  it("a neto_tampil that is not the computed neto is KOMISI_BERUBAH {bruto, pph21, neto}; nothing written", async () => {
    const n = await hitungBaris(k, "bayar_komisi");
    expect(tolak(await bayar(KASIR, P.a, 1000, { neto_tampil: 1000 }))).toEqual(["KOMISI_BERUBAH", { bruto: 1000, pph21: 25, neto: 975 }]);
    expect(tolak(await bayar(KASIR, P.a, 1000, { neto_tampil: 976 }))).toEqual(["KOMISI_BERUBAH", { bruto: 1000, pph21: 25, neto: 975 }]);
    expect(await hitungBaris(k, "bayar_komisi")).toBe(n);
  });

  it("more than the balance is KOMISI_MELEBIHI_SALDO {saldo}; the whole balance is paid", async () => {
    expect(tolak(await bayar(KASIR, P.a, 2416))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 2415 }]);
    const j = await bayarSetuju(KASIR, P.a, 2415);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.saldo).toBe(0);
    expect(tolak(await bayar(KASIR, P.a, 1, { neto_tampil: 1 }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 0 }]);
  });

  it("the payload: bruto 1..9e12, tempat laci | kas | rekening, versi 1", async () => {
    expect((await bayar(KASIR, P.a, 0, { neto_tampil: 0 })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await bayar(KASIR, P.a, 1, { tempat: "bank" })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await bayar(KASIR, P.a, 1, { versi: 2 })).kode).toBe("VERSI_MUATAN_TIDAK_DIDUKUNG");
  });

  it("no session open today: SESI_KAS_BELUM_DIBUKA (store 2 before its drawer opens); a session of a past day: SESI_KAS_HARI_LALU", async () => {
    expect((await bayar(KASIR, P.a, 1, { neto_tampil: 1 }, o2, TOKO2)).kode).toBe("SESI_KAS_BELUM_DIBUKA");
    expect((await bayar(KASIR, P.a, 1, { neto_tampil: 1 }, { waktu: "2027-01-06T03:00:00.000Z" })).kode).toBe("SESI_KAS_HARI_LALU");
  });

  it("the recipient: Umum or an unknown id is KOMISI_PENERIMA_TIDAK_VALID; an inactive recipient is still paid", async () => {
    expect(tolak(await bayar(KASIR, UMUM, 1, { neto_tampil: 1 }))).toEqual(["KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: UMUM }]);
    const asing = "00000000-0000-4000-8000-00000000abcd";
    expect(tolak(await bayar(KASIR, asing, 1, { neto_tampil: 1 }))).toEqual(["KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: asing }]);
    await jualKomisi(P.mati);
    await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: P.mati, aktif: false } }, o1);
    const j = await bayarSetuju(KASIR, P.mati, 4505, { neto_tampil: 4505 - 113 });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.bayar_komisi).toMatchObject({ pph21: 113, neto: 4392 });
  });
});

describe("the office cash and the bank account", () => {
  it("kas and rekening are the owner's only (PERAN_TIDAK_BOLEH {kolom: 'tempat'}); an admin cannot pay at all", async () => {
    await jualKomisi(P.c);
    for (const [uid, tempat] of [[KASIR, "kas"], [SENIOR, "rekening"], [KASIR, "rekening"], [SENIOR, "kas"]] as const) {
      expect(await bayar(uid, P.c, 1000, { tempat })).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat" } });
    }
    for (const tempat of ["laci", "kas", "rekening"]) {
      expect((await bayar(ADMIN, P.c, 1000, { tempat })).kode).toBe("PERAN_TIDAK_BOLEH");
    }
  });

  it("from kas the office cash never goes below 0 (SALDO_KAS_KURANG {saldo, jumlah: neto}); after a transfer in it pays", async () => {
    expect(tolak(await bayar(PEMILIK, P.c, 1000, { tempat: "kas" }))).toEqual(["SALDO_KAS_KURANG", { saldo: 0, jumlah: 975 }]);
    await aksiOk(k, KASIR, CV, "pindah_uang", { versi: 1, dari: "laci", ke: "kas", jumlah: 5000, catatan: "Isi kas uji" }, o1);
    const j = await bayar(PEMILIK, P.c, 1000, { tempat: "kas" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang).toMatchObject({ tempat: "kas", sesi_kas_id: null, jumlah: -975 });
    expect(Number((await k.query("SELECT _saldo_kas($1) AS s", [CV])).rows[0].s)).toBe(4025);
  });

  it("from rekening: the owner, no session", async () => {
    const j = await bayar(PEMILIK, P.c, 2000, { tempat: "rekening" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.bayar_komisi).toMatchObject({ tempat: "rekening", sesi_kas_id: null, pph21: 50, neto: 1950 });
    expect(j.data.saldo).toBe(4505 - 3000);
  });
});

describe("the identity rule", () => {
  it("PPh 21 above 0 needs a 16-digit NIK or NPWP: PLG1 has none (KOMISI_PERLU_IDENTITAS); at a rate of 0 he is paid without", async () => {
    await jualKomisi(PLG1);
    expect(tolak(await bayar(KASIR, PLG1, 1000))).toEqual(["KOMISI_PERLU_IDENTITAS", { penerima_id: PLG1 }]);
    // [review of K2] a bruto whose PPh 21 rounds to 0 needs the identity too while the rate is above 0: paying in
    // pieces of 19 rupiah must not get round the rule
    expect(tolak(await bayar(KASIR, PLG1, 19, { neto_tampil: 19 }))).toEqual(["KOMISI_PERLU_IDENTITAS", { penerima_id: PLG1 }]);
    // from 2027-01-20 the CV withholds nothing (a new tax row): paid from the bank account without identity
    await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-01-20", pkp: true, komisi_tarif_bp: 0 }, { waktu: W0 });
    const j = await bayar(PEMILIK, PLG1, 1000, { tempat: "rekening", neto_tampil: 1000 }, { waktu: "2027-01-20T03:00:00.000Z" });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.bayar_komisi).toMatchObject({ tarif_bp: 0, pph21: 0, neto: 1000, jenis_identitas: null, nomor_identitas: null });
  });
});

describe("nota_id", () => {
  it("a nota of the other store, or of another recipient, is NOTA_TIDAK_DITEMUKAN", async () => {
    await aksiOk(k, KASIR, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 100000 }, { waktu: "2027-02-03T01:00:00.000Z" });
    const dua = await jualKomisi(P.a, {}, o2, TOKO2);
    const lain = await jualKomisi(P.d);
    expect(tolak(await bayar(PEMILIK, P.a, 1000, { tempat: "rekening", nota_id: dua }))).toEqual(["NOTA_TIDAK_DITEMUKAN", { nota_id: dua }]);
    expect(tolak(await bayar(PEMILIK, P.a, 1000, { tempat: "rekening", nota_id: lain }))).toEqual(["NOTA_TIDAK_DITEMUKAN", { nota_id: lain }]);
    P.notaD = lain;
  });
});

describe("the balance", () => {
  const batalkan = async (notaId: string) => {
    const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: notaId, alasan: "Uji komisi", rincian: {} }, o1);
    const id = m.data.permintaan_persetujuan.id as string;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o1);
    return aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: notaId, alasan: "Batal uji", persetujuan_id: id,
      pengembalian: { metode: "transfer", referensi: "TRF-KB-1" } }, o1);
  };
  it("a nota ended after its commission was paid makes the balance negative; a later nota's commission is reduced by it", async () => {
    const n = await jualKomisi(P.b, { bayar: "transfer" });
    expect((await bayarSetuju(KASIR, P.b, 4505, { neto_tampil: 4505 - 113 })).ok).toBe(true);
    expect(await saldo(P.b)).toBe(0);
    await batalkan(n);
    P.notaMati = n;
    expect(await saldo(P.b)).toBe(-4505);
    expect(tolak(await bayar(KASIR, P.b, 1, { neto_tampil: 1 }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: -4505 }]);
    // [review of K2] a payment may not name a nota that has ended as the nota it pays
    expect((await bayar(KASIR, P.b, 1, { neto_tampil: 1, nota_id: n })).kode).toBe("NOTA_SUDAH_BERAKHIR");
    await jualKomisi(P.b);
    expect(await saldo(P.b)).toBe(0);
    await jualKomisi(P.b);
    expect(await saldo(P.b)).toBe(4505);
  });

  it("a Koreksi replacement accrues again: the old nota leaves the balance, the replacement counts", async () => {
    const lama = (await simpanNota(k, KASIR, CV, { baris: [trip()], bayar: "transfer", komisi: { penerima_id: P.d, jumlah: 4505 } }, o1)).data.nota.id;
    expect(await saldo(P.d)).toBe(9010); // with P.notaD
    const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "koreksi", nota_id: lama, alasan: "Uji komisi",
      rincian: { pengganti: { total_tampil: 240000 } } }, o1);
    const pid = m.data.permintaan_persetujuan.id as string;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: pid, keputusan: "disetujui", cara: "pin_di_kasir" }, o1);
    const { versi: _v, pembayaran: _p, ...pengganti } = muatanNota({ baris: [trip("2")], komisi: { penerima_id: P.d, jumlah: 9009 } }, 240000);
    const j = await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: lama, alasan: "Tambah satu uji", persetujuan_id: pid, pengganti,
      selisih: { metode: "transfer", referensi: "TRF-KB-2" } }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(await saldo(P.d)).toBe(4505 + 9009);
  });
});

describe("two tills at once", () => {
  it("two payments of the full balance on two connections: the second waits for the store lock, then is KOMISI_MELEBIHI_SALDO", async () => {
    await jualKomisi(P.e);
    const s = await saldo(P.e);
    // [rev 3.54] each till has its own approval of the full balance (asked while it was still there)
    const [id1, id2] = [await setuju(k, KASIR, CV, "komisi", rincianDari(muatan(P.e, s)), null, o1),
      await setuju(k, SENIOR, CV, "komisi", rincianDari(muatan(P.e, s)), null, o1)];
    const k2 = await db.bukaLagi();
    try {
      await k2.query("BEGIN");
      const pertama = await aksi(k2, KASIR, CV, "bayar_komisi", muatan(P.e, s, { persetujuan_id: id1 }), o1);
      expect(pertama.ok, JSON.stringify(pertama)).toBe(true);
      let selesai = false;
      const kedua = aksi(k, SENIOR, CV, "bayar_komisi", muatan(P.e, s, { persetujuan_id: id2 }), o1).then((x) => { selesai = true; return x; });
      await new Promise((r) => setTimeout(r, 400));
      expect(selesai).toBe(false); // held by the first one's store lock
      await k2.query("COMMIT");
      expect(tolak(await kedua)).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 0 }]);
    } finally {
      await k2.query("ROLLBACK").catch(() => undefined);
      await k2.end();
    }
    expect(await saldo(P.e)).toBe(0);
  });
});

describe("store separation", () => {
  it("the same tukang's balance in store 2 is its own: CV payments leave it alone, store 2 pays from its own drawer", async () => {
    // P.a: 10,000 accrued in store 2 (nota_id test), every CV payment above left it untouched
    expect(await saldo(P.a, TOKO2)).toBe(10000);
    expect(await saldo(P.a)).toBe(0);
    // store 2 is not PKP and has its own tax row (50 % x 500 bp): 10,000 -> 250 / 9,750
    const j = await bayarSetuju(KASIR, P.a, 10000, { neto_tampil: 9750 }, o2, TOKO2);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.bayar_komisi).toMatchObject({ toko_id: TOKO2, pph21: 250, neto: 9750 });
    expect(j.data.mutasi_uang.toko_id).toBe(TOKO2);
    expect([await saldo(P.a, TOKO2), await saldo(P.a)]).toEqual([0, 0]);
  });

  it("a member of only store 2 cannot pay in the CV; a CV payment cannot be cancelled from store 2", async () => {
    await jualKomisi(P.c);
    expect((await bayar(KASIR_DUA, P.c, 1000, {}, o1)).kode).toBe("BUKAN_ANGGOTA");
    expect(tolak(await aksi(k, PEMILIK, TOKO2, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: P.bayar1, alasan: "Salah toko" }, o2)))
      .toEqual(["BAYAR_KOMISI_TIDAK_DITEMUKAN", { bayar_komisi_id: P.bayar1 }]);
  });
});

describe("batalkan_bayar_komisi", () => {
  const batal = (uid: string, id: string, alasan: string | null = "Salah orang uji", opsi: OpsiAksi = o1) =>
    aksi(k, uid, CV, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: id, alasan }, opsi);

  it("a kasir cannot; alasan is required; an unknown id is BAYAR_KOMISI_TIDAK_DITEMUKAN", async () => {
    expect((await batal(KASIR, P.bayar1)).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await batal(SENIOR, P.bayar1)).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await batal(ADMIN, P.bayar1)).kode).toBe("PERAN_TIDAK_BOLEH");
    expect(tolak(await batal(PEMILIK, P.bayar1, null))).toEqual(["ALASAN_WAJIB", { kolom: "alasan" }]);
    expect(tolak(await batal(PEMILIK, P.bayar1, "  "))).toEqual(["ALASAN_WAJIB", { kolom: "alasan" }]);
    const asing = "00000000-0000-4000-8000-00000000dcba";
    expect(tolak(await batal(PEMILIK, asing))).toEqual(["BAYAR_KOMISI_TIDAK_DITEMUKAN", { bayar_komisi_id: asing }]);
  });

  it("the owner cancels the drawer payment: neto back into today's drawer, bruto back into the balance; a second cancel is refused", async () => {
    const sebelum = await laci();
    const s0 = await saldo(P.a);
    const j = await batal(PEMILIK, P.bayar1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data).toMatchObject({ bayar_komisi_id: P.bayar1, saldo: s0 + 11100 });
    expect(j.data.mutasi_uang).toMatchObject({ tempat: "laci", sesi_kas_id: SESI, jenis: "komisi_dibayar", jumlah: 10822,
      catatan: "Salah orang uji", bayar_komisi_id: P.bayar1, bayar_komisi_dibayar: null });
    expect(await laci()).toBe(sebelum + 10822);
    expect(await saldo(P.a)).toBe(s0 + 11100);
    expect(tolak(await batal(PEMILIK, P.bayar1, "Lagi"))).toEqual(["BAYAR_KOMISI_SUDAH_BATAL",
      { bayar_komisi_id: P.bayar1, pembatalan_id: j.data.mutasi_uang.id }]);
    P.batal1 = j.data.mutasi_uang.id;
  });

  it("a kas payment cancelled puts the money back into the office cash", async () => {
    const r = await k.query("SELECT id, neto::int FROM bayar_komisi WHERE tempat = 'kas' AND toko_id = $1", [CV]);
    const kas0 = Number((await k.query("SELECT _saldo_kas($1) AS s", [CV])).rows[0].s);
    const j = await batal(PEMILIK, r.rows[0].id, "Dobel uji");
    expect(j.data.mutasi_uang).toMatchObject({ tempat: "kas", sesi_kas_id: null, jumlah: r.rows[0].neto });
    expect(Number((await k.query("SELECT _saldo_kas($1) AS s", [CV])).rows[0].s)).toBe(kas0 + r.rows[0].neto);
  });
});

describe("replay and catat_kas_keluar", () => {
  it("a key sent again returns the stored answer and writes once", async () => {
    await jualKomisi(P.c);
    const kunci = kunciBaru();
    const n = await hitungBaris(k, "bayar_komisi");
    const m = muatan(P.c, 1000, { persetujuan_id: await setuju(k, KASIR, CV, "komisi", rincianDari(muatan(P.c, 1000)), null, o1) });
    const a = await aksi(k, KASIR, CV, "bayar_komisi", m, { ...o1, kunci });
    const b = await aksi(k, KASIR, CV, "bayar_komisi", m, { ...o1, kunci });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    expect(b.data).toEqual(a.data);
    expect(await hitungBaris(k, "bayar_komisi")).toBe(n + 1);
    expect(await hitungBaris(k, "mutasi_uang", "bayar_komisi_id = $1", [a.data.bayar_komisi.id])).toBe(1);
  });

  it("catat_kas_keluar 'komisi_dibayar' is KOMISI_LEWAT_MENU_KOMISI", async () => {
    expect(tolak(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "komisi_dibayar", jumlah: 1000, catatan: "Komisi uji" }, o1)))
      .toEqual(["KOMISI_LEWAT_MENU_KOMISI", { jenis: "komisi_dibayar" }]);
  });
});

describe("[rev 3.54] (decision 400) a payment by anyone but the owner needs the owner's approval of kind 'komisi'", () => {
  const minta = (uid: string, rincian: J, lain: J = {}, opsi: OpsiAksi = o1, toko = CV) =>
    aksi(k, uid, toko, "minta_persetujuan", { versi: 1, jenis_aksi: "komisi", alasan: "Komisi uji", rincian, ...lain }, opsi);
  const setujuP = (m: J, uid = KASIR, keputusan: "disetujui" | "ditolak" = "disetujui") =>
    setuju(k, uid, CV, "komisi", rincianDari(m), null, o1, keputusan);
  const kirim = (uid: string, m: J, opsi: OpsiAksi = o1) => aksi(k, uid, CV, "bayar_komisi", m, opsi);
  const dipakai = (id: string) => hitungBaris(k, "permintaan_persetujuan", "kunci_pakai = $1", [id]);
  const jejak = async () => ({ bayar: await hitungBaris(k, "bayar_komisi"), uang: await hitungBaris(k, "mutasi_uang"),
    pakai: await hitungBaris(k, "permintaan_persetujuan", "jenis_baris = 'dipakai'"), laci: await laci() });
  let NOTA_F = "";

  it("without one: MUATAN_TIDAK_VALID {kolom: 'persetujuan_id'} for a kasir and a kasir_senior, also at bruto 1; nothing written", async () => {
    NOTA_F = await jualKomisiHarga(P.f!, 130002, 13515); // [review of rev 3.54] 10,000 is paid naming it below
    await jualKomisi(P.f);
    const a = await jejak();
    for (const uid of [KASIR, SENIOR]) {
      for (const m of [muatan(P.f, 10000), muatan(P.f, 1), muatan(P.f, 1000, { persetujuan_id: null })]) {
        expect(tolak(await kirim(uid, m)), `${uid} ${m.bruto}`).toEqual(["MUATAN_TIDAK_VALID", { kolom: "persetujuan_id" }]);
      }
    }
    expect(await jejak()).toEqual(a);
  });

  it("the refusals about the payment itself come first, with or without an approval, and leave the approval unused", async () => {
    expect(await saldo(P.f)).toBe(18020);
    expect(tolak(await kirim(KASIR, muatan(P.f, 18021)))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 18020 }]);
    expect(tolak(await kirim(KASIR, muatan(PLG1, 1000)))).toEqual(["KOMISI_PERLU_IDENTITAS", { penerima_id: PLG1 }]);
    expect(tolak(await kirim(KASIR, muatan(P.f, 1000, { neto_tampil: 1000 })))).toEqual(["KOMISI_BERUBAH", { bruto: 1000, pph21: 25, neto: 975 }]);
    // with an approval: a neto the screen computed wrong is KOMISI_BERUBAH, and the approval stays
    const benar = muatan(P.f, 1000);
    const id = await setujuP(benar);
    expect((await kirim(KASIR, { ...benar, neto_tampil: 1000, persetujuan_id: id })).kode).toBe("KOMISI_BERUBAH");
    expect((await kirim(KASIR, { ...benar, persetujuan_id: id }, { waktu: "2027-01-06T03:00:00.000Z" })).kode).toBe("SESI_KAS_HARI_LALU");
    expect(await dipakai(id)).toBe(0);
  });

  it("the whole way: the kasir asks, the owner approves, the kasir pays 10,000 (PPh 21 250, neto 9,750) from laci; one payment, one money row, the approval used once", async () => {
    const m = muatan(P.f, 10000, { nota_id: NOTA_F, catatan: "Lunas uji", neto_tampil: 9750 });
    const j0 = await minta(KASIR, rincianDari(m));
    expect(j0.ok, JSON.stringify(j0)).toBe(true);
    const id = j0.data.permintaan_persetujuan.id as string;
    expect(j0.data.permintaan_persetujuan).toMatchObject({ jenis_aksi: "komisi", nilai_banding: 10000, nilai_selisih: null, rujukan_id: null });
    const pp = await k.query("SELECT nilai_banding::int AS n, rincian, rujukan_id, nota_id, diminta_oleh FROM permintaan_persetujuan WHERE id = $1", [id]);
    expect(pp.rows[0]).toEqual({ n: 10000, rincian: await tersimpan(m), rujukan_id: null, nota_id: null, diminta_oleh: KASIR });
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "ponsel" }, o1);
    const a = await jejak();
    const j = await kirim(KASIR, { ...m, persetujuan_id: id });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.bayar_komisi).toMatchObject({ penerima_id: P.f, bruto: 10000, pph21: 250, neto: 9750, tempat: "laci", nota_id: NOTA_F, dibuat_oleh: KASIR });
    expect(j.data.mutasi_uang).toMatchObject({ jenis: "komisi_dibayar", tempat: "laci", sesi_kas_id: SESI, jumlah: -9750, persetujuan_id: id });
    expect(j.data.saldo).toBe(8020);
    expect(await jejak()).toEqual({ bayar: a.bayar + 1, uang: a.uang + 1, pakai: a.pakai + 1, laci: a.laci - 9750 });
    expect(await dipakai(id)).toBe(1);
    const log = await k.query("SELECT sesudah FROM log_audit WHERE rekaman_id = $1", [j.data.mutasi_uang.id]);
    expect(log.rows.map((x) => x.sesudah.persetujuan_id)).toEqual([id]);
  });

  it("used twice: PERSETUJUAN_SUDAH_DIPAKAI; the same request key: the same answer, ulangan, no second payment", async () => {
    const m = muatan(P.f, 1000);
    const id = await setujuP(m, SENIOR);
    const o = { ...o1, kunci: kunciBaru() };
    const a = await kirim(SENIOR, { ...m, persetujuan_id: id }, o);
    expect(a.ok, JSON.stringify(a)).toBe(true);
    const n = await jejak();
    expect(await kirim(SENIOR, { ...m, persetujuan_id: id }, o)).toEqual({ ...a, ulangan: true });
    for (const uid of [SENIOR, KASIR]) {
      expect(tolak(await kirim(uid, { ...m, persetujuan_id: id }))).toEqual(["PERSETUJUAN_SUDAH_DIPAKAI", { persetujuan_id: id }]);
    }
    expect(await jejak()).toEqual(n);
    expect(await saldo(P.f)).toBe(7020);
  });

  it("bound to the payload: another bruto, recipient, nota, catatan or place is PERSETUJUAN_TIDAK_COCOK; then the approved payload is paid", async () => {
    await jualKomisi(P.g);
    await jualKomisi(P.g);
    const m = muatan(P.f, 1000, { catatan: "Cocok uji" });
    const id = await setujuP(m);
    const n = await jejak();
    for (const lain of [{ ...m, bruto: 999, neto_tampil: 974 }, { ...m, penerima_id: P.g }, { ...m, nota_id: NOTA_F }, { ...m, catatan: "Lain uji" },
      { ...m, catatan: null }]) {
      expect(tolak(await kirim(KASIR, { ...lain, persetujuan_id: id })), JSON.stringify(lain))
        .toEqual(["PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: id, kolom: "muatan" }]);
    }
    expect(tolak(await kirim(KASIR, { ...m, bruto: 1001, neto_tampil: 976, persetujuan_id: id })))
      .toEqual(["PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: id, nilai_banding: 1001, disetujui: 1000 }]);
    // tempat: a kasir is refused on the role first; the owner, who may pay from rekening, on the approval
    expect((await kirim(KASIR, { ...m, tempat: "rekening", persetujuan_id: id })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect(tolak(await kirim(PEMILIK, { ...m, tempat: "rekening", persetujuan_id: id }))).toEqual(["PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: id, kolom: "muatan" }]);
    expect(await jejak()).toEqual(n);
    expect(await dipakai(id)).toBe(0);
    expect((await kirim(KASIR, { ...m, persetujuan_id: id })).ok).toBe(true);
    expect(await dipakai(id)).toBe(1);
  });

  it("another kind's approval, a refused, an undecided and an expired one, an unknown id: each its own code, nothing written", async () => {
    const m = muatan(P.f, 500);
    const pindah = await setuju(k, KASIR, CV, "pindah_uang", { dari: "laci", ke: "kas", jumlah: 500, catatan: null }, null, o1);
    const ditolak = await setujuP(m, KASIR, "ditolak");
    const belum = (await minta(KASIR, rincianDari(m))).data.permintaan_persetujuan.id as string;
    const lewat = await setujuP(m);
    const n = await jejak();
    expect(tolak(await kirim(KASIR, { ...m, persetujuan_id: pindah })))
      .toEqual(["PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: pindah, jenis_aksi: "pindah_uang", diharapkan: "komisi" }]);
    expect((await kirim(KASIR, { ...m, persetujuan_id: ditolak })).kode).toBe("PERSETUJUAN_DITOLAK");
    expect((await kirim(KASIR, { ...m, persetujuan_id: belum })).kode).toBe("PERSETUJUAN_BELUM_DIPUTUSKAN");
    // 30 minutes and 1 second after it was asked
    const nanti = new Date(Date.parse(W1) + 30 * 60_000 + 1000).toISOString();
    expect((await kirim(KASIR, { ...m, persetujuan_id: lewat }, { waktu: nanti })).kode).toBe("PERSETUJUAN_KEDALUWARSA");
    expect((await kirim(KASIR, { ...m, persetujuan_id: kunciBaru() })).kode).toBe("PERSETUJUAN_TIDAK_DITEMUKAN");
    expect((await kirim(KASIR, { ...m, persetujuan_id: "bukan" })).kode).toBe("MUATAN_TIDAK_VALID");
    expect(await jejak()).toEqual(n);
    // and a 'komisi' approval pays nothing else
    expect(tolak(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 500, catatan: "Uji", persetujuan_id: lewat }, o1)))
      .toEqual(["PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: lewat, jenis_aksi: "komisi", diharapkan: "kas_keluar" }]);
    expect(await dipakai(lewat)).toBe(0);
  });

  it("the two stores never mix: an approval of store 2 is not found in the CV, nor the CV's in store 2; the balance asked is the store's own", async () => {
    // P.h has 10,000 in store 2 and nothing in the CV
    await jualKomisi(P.h, {}, o2, TOKO2);
    const m = muatan(P.h, 1000);
    expect(tolak(await minta(KASIR, rincianDari(m)))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 0 }]);
    await jualKomisi(P.h);
    const dua = await setuju(k, KASIR, TOKO2, "komisi", rincianDari(m), null, o2);
    const cv = await setujuP(m);
    const n = await jejak();
    expect((await kirim(KASIR, { ...m, persetujuan_id: dua })).kode).toBe("PERSETUJUAN_TIDAK_DITEMUKAN");
    expect((await aksi(k, KASIR, TOKO2, "bayar_komisi", { ...m, persetujuan_id: cv }, o2)).kode).toBe("PERSETUJUAN_TIDAK_DITEMUKAN");
    expect(await jejak()).toEqual(n);
    expect((await minta(KASIR_DUA, rincianDari(m))).kode).toBe("BUKAN_ANGGOTA");
    const j = await aksi(k, KASIR, TOKO2, "bayar_komisi", { ...m, persetujuan_id: dua }, o2);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect([await saldo(P.h, TOKO2), await saldo(P.h), await dipakai(dua), await dipakai(cv)]).toEqual([9000, 4505, 1, 0]);
  });

  it("asking: kasir, senior and owner; admin and konsultan PERAN_TIDAK_BOLEH; a non-owner's kas or rekening; the recipient; the balance; the fields (zod agrees)", async () => {
    const r = rincianDari(muatan(P.g, 1000));
    for (const uid of [KASIR, SENIOR, PEMILIK]) expect((await minta(uid, r)).data.permintaan_persetujuan.nilai_banding, uid).toBe(1000);
    // versi and persetujuan_id sent along are not stored
    const j = await minta(KASIR, { ...r, versi: 1, persetujuan_id: null });
    expect((await k.query("SELECT rincian FROM permintaan_persetujuan WHERE id = $1", [j.data.permintaan_persetujuan.id])).rows[0].rincian).toEqual(await tersimpan(r));
    const n = await hitungBaris(k, "permintaan_persetujuan");
    expect(await minta(ADMIN, r)).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { jenis_aksi: "komisi", peran: "admin" } });
    expect((await minta(KONSULTAN, r)).kode).toBe("PERAN_TIDAK_BOLEH");
    for (const [uid, tempat] of [[KASIR, "kas"], [KASIR, "rekening"], [SENIOR, "kas"], [SENIOR, "rekening"]] as const) {
      expect(await minta(uid, { ...r, tempat }), `${uid} ${tempat}`).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat" } });
    }
    const asing = "00000000-0000-4000-8000-00000000abcd";
    for (const p of [UMUM, asing]) expect(tolak(await minta(KASIR, { ...r, penerima_id: p }))).toEqual(["KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: p }]);
    expect(tolak(await minta(KASIR, { ...r, bruto: 9011 }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 9010 }]);
    expect((await minta(KASIR, r, { alasan: " " })).kode).toBe("ALASAN_WAJIB");
    const z = (rincian: J, lain: J = {}) => MUATAN.minta_persetujuan!.safeParse({ versi: 1, jenis_aksi: "komisi", alasan: "x", rincian, ...lain }).success;
    expect(z(r)).toBe(true);
    const { bruto: _b, ...tanpaBruto } = r;
    const { penerima_id: _p, ...tanpaPenerima } = r;
    for (const [rincian, kolom] of [[tanpaBruto, "rincian.bruto"], [{ ...r, bruto: 0 }, "rincian.bruto"], [tanpaPenerima, "rincian.penerima_id"],
      [{ ...r, tempat: "bank" }, "rincian.tempat"]] as [J, string][]) {
      expect(await minta(KASIR, rincian), kolom).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
      expect(z(rincian), kolom).toBe(false);
    }
    for (const kolom of ["nota_id", "rujukan_id"]) {
      expect(await minta(KASIR, r, { [kolom]: NOTA_F }), kolom).toMatchObject({ ok: false, kode: "MUATAN_TIDAK_VALID", rincian: { kolom } });
      expect(z(r, { [kolom]: NOTA_F }), kolom).toBe(false);
    }
    expect(await hitungBaris(k, "permintaan_persetujuan")).toBe(n);
    expect(MUATAN.bayar_komisi!.safeParse(muatan(P.g, 1, { persetujuan_id: NOTA_F })).success).toBe(true);
    expect(MUATAN.bayar_komisi!.safeParse(muatan(P.g, 1, { persetujuan_id: "bukan" })).success).toBe(false);
  });

  it("deciding: the owner only; a senior PERAN_TIDAK_BOLEH {jenis_aksi: 'komisi'} at bruto 1 too, also on their own request", async () => {
    const m = muatan(P.g, 1);
    for (const uid of [KASIR, SENIOR]) {
      const id = (await minta(uid, rincianDari(m))).data.permintaan_persetujuan.id as string;
      for (const [keputusan, cara] of [["disetujui", "pin_di_kasir"], ["disetujui", "ponsel"], ["ditolak", "pin_di_kasir"]]) {
        expect(await aksi(k, SENIOR, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan, cara }, o1), `${uid} ${keputusan} ${cara}`)
          .toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { jenis_aksi: "komisi", peran: "kasir_senior" } });
      }
      expect(await hitungBaris(k, "permintaan_persetujuan", "kunci_putusan = $1", [id])).toBe(0);
      expect((await aksi(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o1)).ok).toBe(true);
    }
  });

  it("the owner pays without one from laci, kas and rekening (no approval on the row); one the owner sends is used", async () => {
    for (const tempat of ["laci", "kas", "rekening"]) {
      const j = await kirim(PEMILIK, muatan(P.f, 100, { tempat }));
      expect(j.ok, JSON.stringify(j)).toBe(true);
      expect(j.data.mutasi_uang).toMatchObject({ tempat, jumlah: -97, persetujuan_id: null }); // PPh 21 bb(2.5) = 3
    }
    const m = muatan(P.f, 100);
    const id = await setujuP(m);
    const j = await kirim(PEMILIK, { ...m, persetujuan_id: id });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.mutasi_uang.persetujuan_id).toBe(id);
    expect(await dipakai(id)).toBe(1);
  });

  it("cancelled by the owner: the mirror row carries no approval, and the used approval does not come back", async () => {
    const m = muatan(P.f, 200);
    const id = await setujuP(m);
    const j = await kirim(KASIR, { ...m, persetujuan_id: id });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const b = await aksiOk(k, PEMILIK, CV, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: j.data.bayar_komisi.id, alasan: "Salah uji" }, o1);
    expect(b.data.mutasi_uang).toMatchObject({ jumlah: 195, persetujuan_id: null });
    expect((await kirim(KASIR, { ...m, persetujuan_id: id })).kode).toBe("PERSETUJUAN_SUDAH_DIPAKAI");
  });

  /** `a` runs in an open transaction on a second connection, `b` starts and must wait for its store lock; then `a` commits. */
  const lomba = async (a: J, b: J): Promise<[Jawaban, Jawaban]> => {
    const k2 = await db.bukaLagi();
    try {
      await k2.query("BEGIN");
      const pertama = await aksi(k2, KASIR, CV, "bayar_komisi", a, o1);
      let selesai = false;
      const kedua = kirim(SENIOR, b).then((x) => { selesai = true; return x; });
      await new Promise((r) => setTimeout(r, 400));
      expect(selesai).toBe(false);
      await k2.query("COMMIT");
      return [pertama, await kedua];
    } finally {
      await k2.query("ROLLBACK").catch(() => undefined);
      await k2.end();
    }
  };
  it("race: two approved requests of 6,000 and 5,000 on a balance of 9,010: the second is KOMISI_MELEBIHI_SALDO and keeps its approval, usable once the balance allows it", async () => {
    expect(await saldo(P.g)).toBe(9010);
    const [m1, m2] = [muatan(P.g, 6000), muatan(P.g, 5000)];
    const [id1, id2] = [await setujuP(m1), await setujuP(m2, SENIOR)];
    const [a, b] = await lomba({ ...m1, persetujuan_id: id1 }, { ...m2, persetujuan_id: id2 });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    expect(tolak(b)).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 3010 }]);
    expect([await dipakai(id1), await dipakai(id2), await saldo(P.g)]).toEqual([1, 0, 3010]);
    await jualKomisi(P.g);
    expect((await kirim(SENIOR, { ...m2, persetujuan_id: id2 })).ok).toBe(true);
    expect([await dipakai(id2), await saldo(P.g)]).toEqual([1, 2515]);
  });
  it("race: one approval used at two tills at once pays once; the second is PERSETUJUAN_SUDAH_DIPAKAI", async () => {
    const m = muatan(P.g, 1000);
    const id = await setujuP(m);
    const [a, b] = await lomba({ ...m, persetujuan_id: id }, { ...m, persetujuan_id: id });
    expect(a.ok, JSON.stringify(a)).toBe(true);
    expect(tolak(b)).toEqual(["PERSETUJUAN_SUDAH_DIPAKAI", { persetujuan_id: id }]);
    expect([await dipakai(id), await saldo(P.g)]).toEqual([1, 1515]);
  });

  it("no payment by a non-owner is without an approval, and every ok request parses with its zod schema", async () => {
    const r = await k.query(`SELECT u.dibuat_oleh, u.persetujuan_id IS NULL AS tanpa, count(*)::int AS n FROM mutasi_uang u
      WHERE u.bayar_komisi_dibayar IS NOT NULL GROUP BY 1, 2`);
    expect(r.rows.filter((x) => x.dibuat_oleh !== PEMILIK && x.tanpa)).toEqual([]);
    expect(r.rows.filter((x) => x.dibuat_oleh === KASIR).length).toBe(1);
    const p = await k.query(`SELECT aksi, muatan FROM permintaan_aksi WHERE hasil = 'ok' AND (aksi = 'bayar_komisi'
      OR (aksi = 'minta_persetujuan' AND muatan ->> 'jenis_aksi' = 'komisi'))`);
    expect(p.rows.length).toBeGreaterThan(30);
    expect(p.rows.filter((x) => !MUATAN[x.aksi as keyof typeof MUATAN]!.safeParse(x.muatan).success)).toEqual([]);
  });
});

describe("[review of rev 3.54] what the owner approves is what is paid: the six-key form, the checks at the request, the decider's role", () => {
  const minta = (uid: string, rincian: J) => aksi(k, uid, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "komisi", alasan: "Komisi uji", rincian }, o1);
  const kirim = (uid: string, m: J) => aksi(k, uid, CV, "bayar_komisi", m, o1);
  const simpanan = async (id: string) => (await k.query("SELECT rincian FROM permintaan_persetujuan WHERE id = $1", [id])).rows[0].rincian as J;
  const jejak = async () => ({ bayar: await hitungBaris(k, "bayar_komisi"), uang: await hitungBaris(k, "mutasi_uang"),
    minta: await hitungBaris(k, "permintaan_persetujuan"), laci: await laci() });
  let NOTA_I = "";
  beforeAll(async () => {
    NOTA_I = await jualKomisi(P.i);
    await jualKomisi(P.i);
  });

  it("asked: a payment that cannot happen is refused with the payment's own code; nothing stored", async () => {
    const r = rincianDari(muatan(P.i, 1000));
    const n = await jejak();
    // a neto the owner would see and that is never paid
    expect(tolak(await minta(KASIR, { ...r, neto_tampil: 500 }))).toEqual(["KOMISI_BERUBAH", { bruto: 1000, pph21: 25, neto: 975 }]);
    // a nota of another recipient; one that has ended
    expect(tolak(await minta(KASIR, { ...r, nota_id: P.notaD }))).toEqual(["NOTA_TIDAK_DITEMUKAN", { nota_id: P.notaD }]);
    expect(tolak(await minta(KASIR, rincianDari(muatan(P.b, 1, { nota_id: P.notaMati }))))).toEqual(["NOTA_SUDAH_BERAKHIR", { nota_id: P.notaMati }]);
    // no NIK or NPWP
    expect(tolak(await minta(KASIR, rincianDari(muatan(PLG1, 1000))))).toEqual(["KOMISI_PERLU_IDENTITAS", { penerima_id: PLG1 }]);
    const { neto_tampil: _n, ...tanpaNeto } = r;
    for (const [rincian, kolom] of [[{ ...r, neto_tampil: "975" }, "rincian.neto_tampil"], [tanpaNeto, "rincian.neto_tampil"], [{ ...r, bruto: "1000" }, "rincian.bruto"],
      [{ ...r, nota_id: "bukan" }, "rincian.nota_id"], [{ ...r, catatan: { teks: "x" } }, "rincian.catatan"], [{ ...r, catatan: "x".repeat(500) }, "rincian.catatan"],
      [{ ...r, penerima_id: 7 }, "rincian.penerima_id"]] as [J, string][]) {
      expect(tolak(await minta(KASIR, rincian)), kolom).toEqual(["MUATAN_TIDAK_VALID", { kolom }]);
      expect(MUATAN.minta_persetujuan!.safeParse({ versi: 1, jenis_aksi: "komisi", alasan: "x", rincian }).success, kolom).toBe(false);
    }
    expect(await jejak()).toEqual(n);
  });

  it("keys the payment does not have (neto, saldo) are never stored; the recipient's name and identity are the database's, whatever the device sends; the payment still matches", async () => {
    const m = muatan(P.i, 1000, { nota_id: NOTA_I, catatan: "Enam kunci" });
    const j = await minta(KASIR, { ...rincianDari(m), penerima_nama: "Nama Karangan", jenis_identitas: "npwp", nomor_identitas: "9999999999999999",
      neto: 1, saldo: 99 });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const id = j.data.permintaan_persetujuan.id as string;
    expect(await simpanan(id)).toEqual({ penerima_id: P.i, bruto: 1000, tempat: "laci", nota_id: NOTA_I, catatan: "Enam kunci", neto_tampil: 975,
      penerima_nama: "Tukang Uji Seruni", jenis_identitas: "nik", nomor_identitas: "3201000000000110" });
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o1);
    const b = await kirim(KASIR, { ...m, penerima_nama: "Nama lain", persetujuan_id: id });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(b.data.bayar_komisi).toMatchObject({ penerima_nama: "Tukang Uji Seruni", neto: 975, catatan: "Enam kunci" });
  });

  it("nota_id and catatan absent, null or blank mean the same on either side; a uuid's case and a text's outer spaces too", async () => {
    const r = rincianDari(muatan(P.i, 100));
    const { nota_id: _n, catatan: _c, ...tanpa } = r;
    for (const [diminta, dibayar] of [[tanpa, r], [r, tanpa], [tanpa, tanpa], [{ ...r, catatan: "  " }, tanpa], [{ ...r, catatan: " Sama " }, { ...r, catatan: "Sama" }],
      [{ ...r, penerima_id: P.i!.toUpperCase(), nota_id: NOTA_I.replace(/-/g, "") }, { ...r, nota_id: NOTA_I }]] as [J, J][]) {
      const id = await setuju(k, KASIR, CV, "komisi", diminta, null, o1);
      expect(Object.keys(await simpanan(id)).sort()).toEqual(["bruto", "catatan", "jenis_identitas", "neto_tampil", "nomor_identitas", "nota_id",
        "penerima_id", "penerima_nama", "tempat"]);
      const j = await kirim(KASIR, { versi: 1, ...dibayar, persetujuan_id: id });
      expect(j.ok, JSON.stringify([diminta, j])).toBe(true);
    }
  });

  it("an approval decided by someone who is no longer pemilik of the store is PERSETUJUAN_SENDIRI_DILARANG, for the kasir and for the former owner; nothing written", async () => {
    const DUA = "uid-pemilik-dua-kb";
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: DUA, nama: "Pemilik Uji Dua" }, o1);
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: DUA, peran: "pemilik" }, o1);
    const m = muatan(P.i, 1000);
    const ids: string[] = [];
    for (let i = 0; i < 2; i++) {
      const id = (await minta(KASIR, rincianDari(m))).data.permintaan_persetujuan.id as string;
      await aksiOk(k, DUA, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o1);
      ids.push(id);
    }
    // while DUA is an owner the approval works
    expect((await kirim(KASIR, { ...m, persetujuan_id: ids[0] })).ok).toBe(true);
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: DUA, peran: "kasir" }, o1);
    const n = await jejak();
    for (const uid of [KASIR, DUA]) {
      expect(tolak(await kirim(uid, { ...m, persetujuan_id: ids[1] })), uid)
        .toEqual(["PERSETUJUAN_SENDIRI_DILARANG", { persetujuan_id: ids[1], jenis_aksi: "komisi", diputuskan_oleh: DUA }]);
    }
    expect(await jejak()).toEqual(n);
    expect(await hitungBaris(k, "permintaan_persetujuan", "kunci_pakai = $1", [ids[1]])).toBe(0);
  });

  const ubah = (c: pg.Client, id: string, lain: J, opsi: OpsiAksi = o1) =>
    aksiOk(c, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, ...lain } }, opsi);
  const dipakai = (id: string) => hitungBaris(k, "permintaan_persetujuan", "kunci_pakai = $1", [id]);
  const barisPelanggan = async (id: string) => (await k.query("SELECT to_jsonb(p) AS b FROM pelanggan p WHERE id = $1", [id])).rows[0].b as J;
  const plus = (detik: number): OpsiAksi => ({ waktu: new Date(Date.parse(W1) + detik * 1000).toISOString() });

  it("the recipient's name, identity kind or number changed after the owner approved: PERSETUJUAN_TIDAK_COCOK {kolom: 'penerima'}, nothing paid; changed back or asked again it is paid", async () => {
    await jualKomisi(P.j);
    const m = muatan(P.j, 1000);
    const id = await setuju(k, KASIR, CV, "komisi", rincianDari(m), null, o1);
    const asli = { nama: "Tukang Uji Lavender", jenis_identitas: "nik", nomor_identitas: "3201000000000111" };
    const n = await jejak();
    for (const lain of [{ nama: "Orang Lain Uji", nomor_identitas: "3201999999999999" }, { nama: "Orang Lain Uji" },
      { nomor_identitas: "3201999999999999" }, { jenis_identitas: "npwp" }]) {
      await ubah(k, P.j!, { ...asli, ...lain });
      for (const uid of [KASIR, PEMILIK]) {
        expect(tolak(await kirim(uid, { ...m, persetujuan_id: id })), JSON.stringify(lain))
          .toEqual(["PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: id, kolom: "penerima" }]);
      }
    }
    expect([await jejak(), await dipakai(id)]).toEqual([n, 0]);
    // asked again: paid to the new name and number, the ones the owner now sees
    await ubah(k, P.j!, { nama: "Orang Lain Uji", jenis_identitas: "nik", nomor_identitas: "3201999999999999" });
    const baru = await setuju(k, KASIR, CV, "komisi", rincianDari(m), null, o1);
    expect(await simpanan(baru)).toMatchObject({ penerima_nama: "Orang Lain Uji", nomor_identitas: "3201999999999999" });
    const b = await kirim(KASIR, { ...m, persetujuan_id: baru });
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(b.data.bayar_komisi).toMatchObject({ penerima_nama: "Orang Lain Uji", jenis_identitas: "nik", nomor_identitas: "3201999999999999" });
    // a used approval stays "used" after an edit: the till must learn that this payment was made
    await ubah(k, P.j!, asli);
    expect((await kirim(KASIR, { ...m, persetujuan_id: baru })).kode).toBe("PERSETUJUAN_SUDAH_DIPAKAI");
    // the first approval names the recipient as he is again
    expect((await kirim(KASIR, { ...m, persetujuan_id: id })).ok).toBe(true);
  });

  it("an edit of the recipient begun before the request and committed after it is seen too; a phone and notes edit does not refuse", async () => {
    const m = muatan(P.j, 500);
    const k2 = await db.bukaLagi();
    let id = "";
    try {
      await k2.query("BEGIN");
      await ubah(k2, P.j!, { nama: "Orang Lain Uji", nomor_identitas: "3201999999999999" });
      id = (await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "komisi", alasan: "Uji", rincian: rincianDari(m) }, plus(1)))
        .data.permintaan_persetujuan.id as string;
      await k2.query("COMMIT");
    } finally {
      await k2.query("ROLLBACK").catch(() => undefined);
      await k2.end();
    }
    expect(await simpanan(id)).toMatchObject({ penerima_nama: "Tukang Uji Lavender" });
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, plus(2));
    const n = await jejak();
    expect(tolak(await aksi(k, KASIR, CV, "bayar_komisi", { ...m, persetujuan_id: id }, plus(3))))
      .toEqual(["PERSETUJUAN_TIDAK_COCOK", { persetujuan_id: id, kolom: "penerima" }]);
    expect([await jejak(), await dipakai(id)]).toEqual([n, 0]);

    const lagi = await setuju(k, KASIR, CV, "komisi", rincianDari(m), null, o1);
    await ubah(k, P.j!, { telepon: "0800000111", catatan_kasir: "Catatan uji" }, plus(4));
    const b = await aksi(k, KASIR, CV, "bayar_komisi", { ...m, persetujuan_id: lagi }, plus(5));
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect(b.data.bayar_komisi.penerima_nama).toBe("Orang Lain Uji");
  });

  it("under REPEATABLE READ (4.2) a payment whose snapshot is older than another payment of the same recipient fails with 40001, nothing written; resent it is KOMISI_MELEBIHI_SALDO", async () => {
    await jualKomisi(P.k);
    const m = muatan(P.k, 4505);
    const [id1, id2] = [await setuju(k, KASIR, CV, "komisi", rincianDari(m), null, o1), await setuju(k, SENIOR, CV, "komisi", rincianDari(m), null, o1)];
    const orang = await barisPelanggan(P.k!);
    const audit = await hitungBaris(k, "log_audit", "rekaman_id = $1", [P.k]);
    const galat = await hitungBaris(k, "daftar_galat");
    const kunci = kunciBaru();
    const k2 = await db.bukaLagi();
    try {
      await k2.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      await k2.query("SELECT 1 FROM toko LIMIT 1"); // the snapshot, before the first payment commits
      expect((await kirim(KASIR, { ...m, persetujuan_id: id1 })).ok).toBe(true);
      const kedua = await aksi(k2, SENIOR, CV, "bayar_komisi", { ...m, persetujuan_id: id2 }, { ...o1, kunci })
        .then((x) => x.kode, (e: { code?: string }) => e.code);
      await k2.query(kedua === "40001" ? "ROLLBACK" : "COMMIT");
      expect(kedua).toBe("40001");
      expect([await saldo(P.k), await dipakai(id2), await hitungBaris(k, "daftar_galat")]).toEqual([0, 0, galat]);
      expect(tolak(await aksi(k2, SENIOR, CV, "bayar_komisi", { ...m, persetujuan_id: id2 }, { ...o1, kunci }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 0 }]);
    } finally {
      await k2.query("ROLLBACK").catch(() => undefined);
      await k2.end();
    }
    // the payment leaves the recipient's row and its history as they were
    expect(await barisPelanggan(P.k!)).toEqual(orang);
    expect(await hitungBaris(k, "log_audit", "rekaman_id = $1", [P.k])).toBe(audit);
  });

  it("one recipient paid by both stores at once: the second waits for the first, then both are paid, each from its own balance; a sale of the other store naming him does not wait", async () => {
    await jualKomisi(P.l);
    await jualKomisi(P.l, {}, o2, TOKO2);
    const m = muatan(P.l, 1000);
    const [cv, dua] = [await setuju(k, KASIR, CV, "komisi", rincianDari(m), null, o1), await setuju(k, KASIR, TOKO2, "komisi", rincianDari(m), null, o2)];
    const k2 = await db.bukaLagi();
    try {
      await k2.query("BEGIN");
      expect((await aksi(k2, KASIR, CV, "bayar_komisi", { ...m, persetujuan_id: cv }, o1)).ok).toBe(true);
      await k.query("SET lock_timeout = '2s'");
      await jualKomisi(P.l, {}, o2, TOKO2);
      await k.query("RESET lock_timeout");
      const kedua = aksi(k, KASIR, TOKO2, "bayar_komisi", { ...m, persetujuan_id: dua }, o2);
      await new Promise((r) => setTimeout(r, 300));
      await k2.query("COMMIT");
      const b = await kedua;
      expect(b.ok, JSON.stringify(b)).toBe(true);
    } finally {
      await k2.query("ROLLBACK").catch(() => undefined);
      await k2.end();
    }
    expect([await saldo(P.l), await saldo(P.l, TOKO2)]).toEqual([3505, 19000]);
  });
});

describe("[review of rev 3.54] a payment naming a nota pays at most that nota's commission", () => {
  const minta = (m: J, opsi: OpsiAksi = o1) => aksi(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "komisi", alasan: "Komisi uji",
    rincian: rincianDari(m) }, opsi);
  const setujuP = (m: J, uid = KASIR) => setuju(k, uid, CV, "komisi", rincianDari(m), null, o1);
  const kirim = (uid: string, m: J, id: string | null, opsi: OpsiAksi = o1) => aksi(k, uid, CV, "bayar_komisi", { ...m, persetujuan_id: id }, opsi);
  const dipakai = (id: string) => hitungBaris(k, "permintaan_persetujuan", "kunci_pakai = $1", [id]);
  const lebih = (saldoNota: number, nota: string) => ["KOMISI_MELEBIHI_SALDO", { saldo: saldoNota, nota_id: nota }];
  /** nota A with 10,000 and nota B with 6,306: a balance of 16,306 */
  const duaNota = async (p: string): Promise<[string, string]> => [await jualKomisiHarga(p, 126100, 10000), await jualKomisiHarga(p, 122000, 6306)];

  it("the worked example: A 10,000 and B 6,306; 10,000 naming A is paid; a second approved payment naming A is refused {saldo: 0, nota_id: A}, its approval unused; 6,306 naming B is paid", async () => {
    const [A, B] = await duaNota(P.m!);
    expect(await saldo(P.m)).toBe(16306);
    const [m1, m2, m3] = [muatan(P.m, 10000, { nota_id: A }), muatan(P.m, 6306, { nota_id: A }), muatan(P.m, 6306, { nota_id: B })];
    const [id1, id2] = [await setujuP(m1), await setujuP(m2)]; // both asked while A was unpaid
    const o = { ...o1, kunci: kunciBaru() };
    const j1 = await kirim(KASIR, m1, id1, o);
    expect(j1.ok, JSON.stringify(j1)).toBe(true);
    expect(j1.data.bayar_komisi).toMatchObject({ bruto: 10000, pph21: 250, neto: 9750, nota_id: A });
    const n = await hitungBaris(k, "bayar_komisi");
    expect(tolak(await kirim(KASIR, m2, id2))).toEqual(lebih(0, A));
    expect(tolak(await kirim(PEMILIK, { ...m2, tempat: "rekening" }, null))).toEqual(lebih(0, A)); // the owner too
    expect([await hitungBaris(k, "bayar_komisi"), await dipakai(id2), await saldo(P.m)]).toEqual([n, 0, 6306]);
    expect(tolak(await minta(m2))).toEqual(lebih(0, A)); // asked now: refused before the owner sees it
    const j3 = await kirim(KASIR, m3, await setujuP(m3));
    expect(j3.ok, JSON.stringify(j3)).toBe(true);
    expect(j3.data.bayar_komisi).toMatchObject({ bruto: 6306, pph21: 158, neto: 6148, nota_id: B });
    expect(j3.data.saldo).toBe(0);
    // the first request sent again: its first answer, no second payment; above the balance the refusal is the balance's
    expect(await kirim(KASIR, m1, id1, o)).toEqual({ ...j1, ulangan: true });
    expect(tolak(await minta(m2))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 0 }]);
  });

  it("in parts: 4,000 and then the 6,000 left; payments without nota_id and those of the other store do not count; a cancelled payment frees the nota again", async () => {
    const [A] = await duaNota(P.n!);
    await jualKomisi(P.n);
    const dua = await jualKomisi(P.n, {}, o2, TOKO2);
    expect((await bayarSetuju(KASIR, P.n!, 9000, { nota_id: dua }, o2, TOKO2)).ok).toBe(true);
    const naming = (bruto: number) => muatan(P.n, bruto, { nota_id: A });
    const j = await bayarSetuju(KASIR, P.n!, 4000, { nota_id: A });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect((await bayarSetuju(KASIR, P.n!, 3000)).ok).toBe(true); // no nota named: the balance only
    expect(tolak(await minta(naming(6001)))).toEqual(lebih(6000, A));
    expect((await bayarSetuju(KASIR, P.n!, 6000, { nota_id: A })).ok).toBe(true);
    expect(tolak(await minta(naming(1)))).toEqual(lebih(0, A));
    expect(await saldo(P.n)).toBe(16306 + 4505 - 13000);
    await aksiOk(k, PEMILIK, CV, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: j.data.bayar_komisi.id, alasan: "Salah uji" }, o1);
    expect(tolak(await minta(naming(4001)))).toEqual(lebih(4000, A));
    expect((await bayarSetuju(KASIR, P.n!, 4000, { nota_id: A })).ok).toBe(true);
    expect(tolak(await minta(naming(1)))).toEqual(lebih(0, A));
    // a nota without a commission names no recipient
    const tanpa = (await simpanNota(k, KASIR, CV, { baris: [trip()] }, o1)).data.nota.id as string;
    expect(tolak(await minta(muatan(P.n, 1, { nota_id: tanpa })))).toEqual(["NOTA_TIDAK_DITEMUKAN", { nota_id: tanpa }]);
  });

  it("two tills with an approval each for the same nota, the balance enough for both: the second waits, then is refused; with an older REPEATABLE READ snapshot 40001, resent it is refused", async () => {
    const [A, B] = await duaNota(P.o!);
    await jualKomisiHarga(P.o!, 126100, 10000);
    const k2 = await db.bukaLagi();
    try {
      const a = muatan(P.o, 10000, { nota_id: A });
      const [a1, a2] = [await setujuP(a), await setujuP(a, SENIOR)];
      await k2.query("BEGIN");
      expect((await aksi(k2, KASIR, CV, "bayar_komisi", { ...a, persetujuan_id: a1 }, o1)).ok).toBe(true);
      let selesai = false;
      const kedua = kirim(SENIOR, a, a2).then((x) => { selesai = true; return x; });
      await new Promise((r) => setTimeout(r, 400));
      expect(selesai).toBe(false);
      await k2.query("COMMIT");
      expect(tolak(await kedua)).toEqual(lebih(0, A));

      const b = muatan(P.o, 6306, { nota_id: B });
      const [b1, b2] = [await setujuP(b), await setujuP(b, SENIOR)];
      const o = { ...o1, kunci: kunciBaru() };
      await k2.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      await k2.query("SELECT 1 FROM toko LIMIT 1"); // the snapshot, before the first payment commits
      expect((await kirim(KASIR, b, b1)).ok).toBe(true);
      expect(await aksi(k2, SENIOR, CV, "bayar_komisi", { ...b, persetujuan_id: b2 }, o).then((x) => x.kode, (e: { code?: string }) => e.code)).toBe("40001");
      await k2.query("ROLLBACK");
      expect(tolak(await aksi(k2, SENIOR, CV, "bayar_komisi", { ...b, persetujuan_id: b2 }, o))).toEqual(lebih(0, B));
      expect([await dipakai(a2), await dipakai(b2), await saldo(P.o)]).toEqual([0, 0, 10000]);
    } finally {
      await k2.query("ROLLBACK").catch(() => undefined);
      await k2.end();
    }
  });

  it("the answer of minta_persetujuan names the recipient as stored, with the last 4 characters of his number only; null without an identity; other kinds have no penerima", async () => {
    const m = muatan(P.o, 1000);
    const j = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "komisi", alasan: "Uji",
      rincian: { ...rincianDari(m), penerima_nama: "Nama Karangan", nomor_identitas: "9999999999999999" } }, o1);
    expect(j.data.permintaan_persetujuan.penerima).toEqual({ nama: "Tukang Uji Alamanda", jenis_identitas: "nik", nomor_identitas_akhir: "0116" });
    expect(JSON.stringify(j)).not.toContain("3201000000000116");
    // PLG1 has no identity; on 20 January the CV withholds nothing (see "the identity rule")
    const t = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "komisi", alasan: "Uji",
      rincian: rincianDari(muatan(PLG1, 1000, { neto_tampil: 1000 })) }, { waktu: "2027-01-20T03:00:00.000Z" });
    const nama = (await k.query("SELECT nama FROM pelanggan WHERE id = $1", [PLG1])).rows[0].nama;
    expect(t.data.permintaan_persetujuan.penerima).toEqual({ nama, jenis_identitas: null, nomor_identitas_akhir: null });
    const lain = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "pindah_uang", alasan: "Uji",
      rincian: { dari: "laci", ke: "kas", jumlah: 500, catatan: null } }, o1);
    expect(lain.data.permintaan_persetujuan).not.toHaveProperty("penerima");
    const nota = (await simpanNota(k, KASIR, CV, { baris: [trip()] }, o1)).data.nota.id as string;
    const batal = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "batalkan", nota_id: nota, alasan: "Uji", rincian: {} }, o1);
    expect(batal.data.permintaan_persetujuan).not.toHaveProperty("penerima");
  });
});

describe("the owner's views", () => {
  it("VBayarKomisi: P.a's payments with figures, status, the cancellation and the payer's name", async () => {
    const v = await bacaView(k, "VBayarKomisi", "penerima_id = $1 ORDER BY toko_id, dibuat_pada, bruto DESC", [P.a]);
    expect(v.map((x) => [x.toko_id, Number(x.bruto), Number(x.pph21), Number(x.neto), x.tempat, x.status])).toEqual([
      [CV, 11100, 278, 10822, "laci", "dibatalkan"], [CV, 2415, 60, 2355, "laci", "dibayar"], [TOKO2, 10000, 250, 9750, "laci", "dibayar"]]);
    expect(v[0]).toMatchObject({ bayar_komisi_id: P.bayar1, alasan_batal: "Salah orang uji", dibatalkan_oleh: PEMILIK, dibuat_oleh: KASIR,
      penerima_nama: "Tukang Uji Kamboja", jenis_identitas: "nik", nomor_identitas: "3201000000000101", dasar_persen: 50, tarif_bp: 500 });
    expect(v[0]!.nota_nomor).toMatch(/^CV-/);
    expect(v[0]!.dibuat_oleh_nama).toBeTruthy();
    expect(v[1]).toMatchObject({ alasan_batal: null, dibatalkan_pada: null, nota_id: null, nota_nomor: null });
  });

  it("VSaldoKomisi: accrued, paid and PPh 21 without the cancelled payment; balance = _saldo_komisi; per store", async () => {
    const v = await bacaView(k, "VSaldoKomisi", "penerima_id = $1 ORDER BY toko_id", [P.a]);
    expect(v.map((x) => [x.toko_id, Number(x.akrual), Number(x.dibayar), Number(x.pph21), Number(x.saldo), x.identitas_lengkap, x.nama])).toEqual([
      [CV, 13515, 2415, 60, 11100, true, "Tukang Uji Kamboja"], [TOKO2, 10000, 10000, 250, 0, true, "Tukang Uji Kamboja"]]);
    const b = await bacaView(k, "VSaldoKomisi", "penerima_id = $1", [P.b]);
    expect(b.map((x) => [Number(x.akrual), Number(x.dibayar), Number(x.saldo)])).toEqual([[9010, 4505, 4505]]);
    const plg = await bacaView(k, "VSaldoKomisi", "penerima_id = $1", [PLG1]);
    expect(plg[0]).toMatchObject({ toko_id: CV, identitas_lengkap: false });
    // only recipients with a nota commission or a payment in that store
    const semua = await bacaView(k, "VSaldoKomisi", "true");
    const r = await k.query(`SELECT DISTINCT toko_id, komisi_penerima_id AS p FROM nota WHERE komisi_penerima_id IS NOT NULL
      UNION SELECT toko_id, penerima_id FROM bayar_komisi`);
    expect(semua.length).toBe(r.rows.length);
    for (const x of semua) expect(Number(x.saldo)).toBe(await saldo(x.penerima_id as string, x.toko_id as string));
  });
});
