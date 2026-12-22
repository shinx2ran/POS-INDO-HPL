// [rev 3.54] What the review of 22 Dec 2026 changed in projects and commissions (docs/PLAN.md, R1; decisions 400-409): a
// payment that names a nota is bounded by that nota, a commission to a business is held, the identity of a paid recipient
// is the owner's, a warning when a paid commission is left behind, the commission by period (VKomisiMargin), the new
// columns of VKomisiNota, VBayarKomisi and VProyek, the unpaid commissions of the till, the category and nota of a
// commission in the expenses report, and the computation kept in the nota's audit row. Every name, number and figure
// here is invented.
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import {
  BRG, CV, type Jawaban, KASIR, type OpsiAksi, PEMILIK, SENIOR, SJ, TOKO2, UMUM, W0, W1, aksi, aksiOk, isiUji, kunciBaru,
} from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { bacaView as bacaViewAsli } from "./saldo-bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
let db: DbUji;
let k: pg.Client;
/** 2027-01-05 10:00 WIB */
const o1: OpsiAksi = { waktu: W1 };
/** 2027-02-03 10:00 WIB: store 2 sells too */
const o2: OpsiAksi = { waktu: "2027-02-03T03:00:00.000Z" };
const P: Record<string, string> = {};
/** bacaView with each date column (a Date at local midnight) as its text, "2027-01-05". */
const bacaView: typeof bacaViewAsli = async (...a) => (await bacaViewAsli(...a)).map((x) => Object.fromEntries(Object.entries(x).map(([kolom, v]) =>
  [kolom, v instanceof Date && /^(tanggal|berakhir_tanggal|nota_terakhir)$/.test(kolom) ? [v.getFullYear(), v.getMonth() + 1, v.getDate()].map((n) => String(n).padStart(2, "0")).join("-") : v])));
const trip = (qty = "1", manual?: number) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty, ...(manual ? { harga_manual: { harga: manual } } : {}) });
const cat = () => ({ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" });
const tolak = (j: Jawaban) => [j.kode, j.rincian ?? null];

/** A nota of one sheet for Umum paid by transfer, with the recipient's commission: 5,000 -> 4,505 in the CV (PKP), 10,000 in store 2. */
const jual = async (penerima: string, lain: Partial<NotaUji> = {}, opsi: OpsiAksi = o1, toko = CV): Promise<string> => {
  const j = await simpanNota(k, KASIR, toko, { baris: [toko === CV ? trip() : cat()], bayar: "transfer",
    komisi: { penerima_id: penerima, jumlah: toko === CV ? 4505 : 10000 }, ...lain }, opsi);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data.nota.id as string;
};
const muatan = (penerima: string, bruto: number, lain: J = {}): J => ({ versi: 1, penerima_id: penerima, bruto, tempat: "laci",
  nota_id: null, catatan: null, neto_tampil: bruto - Math.floor((bruto * 25 + 500) / 1000), ...lain });
/** Without a nota the balance now goes with it, as an up-to-date screen sends it (decision 413; its own tests are in komisi-bayar.test.ts). */
const bayar = async (penerima: string, bruto: number, lain: J = {}, opsi: OpsiAksi = o1, toko = CV, uid = KASIR): Promise<Jawaban> =>
  aksi(k, uid, toko, "bayar_komisi", muatan(penerima, bruto, lain.nota_id ? lain : { saldo_tampil: await saldo(penerima, toko), ...lain }), opsi);
const bayarOk = async (...a: Parameters<typeof bayar>): Promise<J> => {
  const j = await bayar(...a);
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data as J;
};
const batalBayar = (id: string, opsi: OpsiAksi = o1, alasan = "Salah bayar uji") =>
  aksiOk(k, PEMILIK, CV, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: id, alasan }, opsi);
const saldo = async (penerima: string, toko = CV): Promise<number> =>
  Number((await k.query("SELECT _saldo_komisi($1, $2) AS s", [toko, penerima])).rows[0].s);
const setujui = async (jenis: string, notaId: string, rincian: J, opsi: OpsiAksi) => {
  const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: notaId, alasan: "Uji komisi", rincian }, opsi);
  const id = m.data.permintaan_persetujuan.id as string;
  await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, opsi);
  return id;
};
const batalkan = async (notaId: string, opsi: OpsiAksi = o1): Promise<Jawaban> => aksiOk(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: notaId,
  alasan: "Batal uji", persetujuan_id: await setujui("batalkan", notaId, {}, opsi), pengembalian: { metode: "transfer", referensi: "TRF-KA-1" } }, opsi);
/** Koreksi to one sheet at `harga` (total = harga) with the given commission; the difference goes by transfer. */
const koreksi = async (notaId: string, komisi: J | null, harga = 120000, opsi: OpsiAksi = o1): Promise<Jawaban> => {
  const lama = Number((await k.query("SELECT total FROM nota WHERE id = $1", [notaId])).rows[0].total);
  const { versi: _v, pembayaran: _p, ...pengganti } = muatanNota({ baris: [trip("1", harga === 120000 ? undefined : harga)], komisi } as NotaUji, harga);
  return aksiOk(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: notaId, alasan: "Koreksi uji",
    persetujuan_id: await setujui("koreksi", notaId, { pengganti: { total_tampil: harga } }, opsi), pengganti,
    selisih: harga === lama ? null : { metode: "transfer", referensi: "TRF-KA-2" } }, opsi);
};
const lebihBayar = (j: Jawaban) => j.peringatan.filter((x) => x.kode === "KOMISI_LEBIH_BAYAR");

beforeAll(async () => {
  db = await isiUji("komisi_aturan");
  k = db.klien;
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, { waktu: W0 });
  const tukang = async (no: number, nama: string, x: J = {}) => {
    const id = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: `KA-${no}`, nama, jenis: "tukang",
      orang_badan: "orang_pribadi", jenis_identitas: "nik", nomor_identitas: `3201000000000${no}`, ...x } }, { waktu: W0 })).data.pelanggan.id as string;
    for (const toko of [CV, TOKO2]) {
      await aksiOk(k, PEMILIK, toko, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: id, tingkat_harga: "tukang", tempo_boleh: false,
        limit_tempo: 0, lama_tempo_hari: null }, { waktu: W0 });
    }
    return id;
  };
  P.a = await tukang(201, "Tukang Uji Angsana");
  P.b = await tukang(202, "Tukang Uji Beringin");
  P.c = await tukang(203, "Tukang Uji Cendana");
  P.d = await tukang(204, "Tukang Uji Durian");
  P.e = await tukang(205, "Tukang Uji Ebony");
  P.f = await tukang(206, "Tukang Uji Flamboyan");
  P.g = await tukang(207, "Tukang Uji Gaharu");
  P.h = await tukang(208, "Tukang Uji Hanjuang");
  P.i = await tukang(209, "Tukang Uji Ilalang");
  P.badan = await tukang(210, "CV Uji Borongan", { orang_badan: "badan", jenis_identitas: "npwp", nomor_identitas: "0100000000000210" });
  P.tanpa = await tukang(211, "Tukang Uji Tanpa Nomor", { jenis_identitas: null, nomor_identitas: null });
  await isiStok(k, CV, BRG.trip, "300", 80000);
  await isiStok(k, TOKO2, BRG.cat, "50", 150000);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000 }, { waktu: "2027-01-05T01:00:00.000Z" });
});
afterAll(async () => {
  await db?.tutup();
});

describe("a payment that waits for a change of the recipient sees the change (401, 402)", () => {
  /** `a` in an open transaction on a second connection, `b` started meanwhile, then `a` commits. */
  const balap = async (a: (c: pg.Client) => Promise<Jawaban>, b: () => Promise<Jawaban>): Promise<[Jawaban, Jawaban]> => {
    const k2 = await db.bukaLagi();
    try {
      await k2.query("BEGIN");
      const x = await a(k2), y = b();
      await new Promise((r) => setTimeout(r, 300));
      await k2.query("COMMIT");
      return [x, await y];
    } finally { await k2.end(); }
  };
  const orang = async (kode: string, nik: string): Promise<string> => {
    const id = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode, nama: `Tukang ${kode}`, jenis: "tukang",
      orang_badan: "orang_pribadi", jenis_identitas: "nik", nomor_identitas: nik } }, o1)).data.pelanggan.id as string;
    await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: id, tingkat_harga: "tukang", tempo_boleh: false,
      limit_tempo: 0, lama_tempo_hari: null }, o1);
    return id;
  };

  it("a new identity number is the one the PPh 21 is recorded under", async () => {
    const id = await orang("KB-1", "3201000000005551");
    await jual(id);
    const [x, y] = await balap((c) => aksi(c, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, nomor_identitas: "3201000000005552" } }, o1),
      () => bayar(id, 1000));
    expect([x.ok, y.ok]).toEqual([true, true]);
    expect(y.data.bayar_komisi.nomor_identitas).toBe("3201000000005552");
  });

  it("a recipient who became a business is held", async () => {
    const id = await orang("KB-2", "3201000000005553");
    await jual(id);
    const [x, y] = await balap((c) => aksi(c, KASIR, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, orang_badan: "badan" } }, o1), () => bayar(id, 1000));
    expect(x.ok, JSON.stringify(x)).toBe(true);
    expect(tolak(y)).toEqual(["KOMISI_BADAN_DITAHAN", { penerima_id: id }]);
  });
});

describe("R1a (400): a payment that names a nota is bounded by that nota", () => {
  it("at most the nota's commission less what was paid for it, also when the balance is larger; a cancelled payment frees it again", async () => {
    const n1 = await jual(P.a!), n2 = await jual(P.a!);
    expect(await saldo(P.a!)).toBe(9010);
    expect(tolak(await bayar(P.a!, 4506, { nota_id: n1 }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 4505 }]);
    const x = await bayarOk(P.a!, 3000, { nota_id: n1 });
    expect(tolak(await bayar(P.a!, 1506, { nota_id: n1 }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 1505 }]);
    await bayarOk(P.a!, 1505, { nota_id: n1 });
    expect(tolak(await bayar(P.a!, 1, { nota_id: n1, neto_tampil: 1 }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 0 }]);
    // the other nota has its own room, and without a nota the balance is the only bound
    expect(tolak(await bayar(P.a!, 4506, { nota_id: n2 }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 4505 }]);
    await batalBayar(x.bayar_komisi.id);
    expect(tolak(await bayar(P.a!, 3001, { nota_id: n1 }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 3000 }]);
    await bayarOk(P.a!, 3000, { nota_id: n1 });
    expect((await bayarOk(P.a!, 4505)).saldo).toBe(0);
  });

  it("a balance smaller than the nota's room is still the bound", async () => {
    // 4,000 paid for a nota that was cancelled afterwards: the next nota has its whole room of 4,505, the balance only 505
    const lama = await jual(P.b!);
    await bayarOk(P.b!, 4000, { nota_id: lama });
    await batalkan(lama);
    const n = await jual(P.b!);
    expect(await saldo(P.b!)).toBe(505);
    expect(tolak(await bayar(P.b!, 506, { nota_id: n }))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 505 }]);
    expect((await bayarOk(P.b!, 505, { nota_id: n })).saldo).toBe(0);
  });

  it("a Koreksi does not give a paid nota its room back: what was paid for the nota it replaced counts, for the same recipient only", async () => {
    // later than the balance payment of the first test: a payment from the balance before the sale takes nothing from its room (414)
    const o: OpsiAksi = { waktu: "2027-01-05T03:30:00.000Z" };
    const n1 = await jual(P.a!, {}, o), n2 = await jual(P.a!, {}, o);
    const awal = await saldo(P.a!);
    const x = await bayarOk(P.a!, 3000, { nota_id: n1 }, o);
    const r1 = (await koreksi(n1, { penerima_id: P.a, jumlah: 4505 }, 120000, o)).data.nota_baru.id as string;
    expect(tolak(await bayar(P.a!, 1506, { nota_id: r1 }, o))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 1505 }]);
    await bayarOk(P.a!, 1505, { nota_id: r1 }, o);
    // a second Koreksi: the whole chain counts; the other nota keeps its own room
    const r2 = (await koreksi(r1, { penerima_id: P.a, jumlah: 4505 }, 120000, o)).data.nota_baru.id as string;
    expect(tolak(await bayar(P.a!, 1, { nota_id: r2, neto_tampil: 1 }, o))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 0 }]);
    const nota = async (id: string) => (await bacaView(k, "VKomisiNota", "v.nota_id = $1", [id]))[0]!;
    expect([(await nota(n1)).dibayar_nota, (await nota(r1)).dibayar_nota, (await nota(r2)).dibayar_nota, (await nota(n2)).dibayar_nota].map(Number)).toEqual([3000, 4505, 4505, 0]);
    // a cancelled payment of the first nota gives its part back to the newest one
    await batalBayar(x.bayar_komisi.id, o);
    expect(tolak(await bayar(P.a!, 3001, { nota_id: r2 }, o))).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 3000 }]);
    await bayarOk(P.a!, 3000, { nota_id: r2 }, o);
    // to another recipient: what the first one received is his, the new one has the full room
    const r3 = (await koreksi(r2, { penerima_id: P.b, jumlah: 4505 }, 120000, o)).data.nota_baru.id as string;
    expect(Number((await nota(r3)).dibayar_nota)).toBe(0);
    const ruangB = Math.min(4505, await saldo(P.b!));
    expect((await bayarOk(P.b!, ruangB, { nota_id: r3 }, o)).bayar_komisi.bruto).toBe(ruangB);
    expect(await saldo(P.a!)).toBe(awal - 4505 - 4505);
  });

  it("two tills paying the same nota at once, with a balance for both: the second waits, then is refused {saldo: 0}", async () => {
    const n = await jual(P.c!);
    await jual(P.c!);
    const k2 = await db.bukaLagi();
    try {
      await k2.query("BEGIN");
      const pertama = await aksi(k2, KASIR, CV, "bayar_komisi", muatan(P.c!, 4505, { nota_id: n }), o1);
      expect(pertama.ok, JSON.stringify(pertama)).toBe(true);
      let selesai = false;
      const kedua = aksi(k, SENIOR, CV, "bayar_komisi", muatan(P.c!, 4505, { nota_id: n }), o1).then((x) => { selesai = true; return x; });
      await new Promise((r) => setTimeout(r, 400));
      expect(selesai).toBe(false);
      await k2.query("COMMIT");
      expect(tolak(await kedua)).toEqual(["KOMISI_MELEBIHI_SALDO", { saldo: 0 }]);
    } finally {
      await k2.query("ROLLBACK").catch(() => undefined);
      await k2.end();
    }
    expect(await saldo(P.c!)).toBe(4505);
  });
});

describe("(414) a payment that names a nota counts what was paid from the balance since the sale", () => {
  const jam = (menit: number): OpsiAksi => ({ waktu: new Date(Date.parse("2027-01-05T04:00:00.000Z") + menit * 60_000).toISOString() });
  const lewat = (saldo: number) => ["KOMISI_MELEBIHI_SALDO", { saldo }];
  let urut = 0, T = "";
  /** A tukang of his own for each test: what earlier tests paid never counts. */
  beforeEach(async () => {
    urut += 1;
    T = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: `KA-414-${urut}`, nama: `Tukang Uji Sejak ${urut}`, jenis: "tukang",
      orang_badan: "orang_pribadi", jenis_identitas: "nik", nomor_identitas: `320100000041400${urut}` } }, o1)).data.pelanggan.id as string;
    for (const toko of [CV, TOKO2]) {
      await aksiOk(k, PEMILIK, toko, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: T, tingkat_harga: "tukang", tempo_boleh: false, limit_tempo: 0,
        lama_tempo_hari: null }, o1);
    }
  });

  it("sale, then the same amount from the balance, then the nota: refused {saldo: 0}, although an older commission leaves a balance", async () => {
    await jual(T, {}, jam(0));
    const n = await jual(T, {}, jam(1));
    expect((await bayarOk(T, 4505, {}, jam(2))).saldo).toBe(4505);
    expect(tolak(await bayar(T, 4505, { nota_id: n }, jam(3)))).toEqual(lewat(0));
    expect(tolak(await bayar(T, 1, { nota_id: n, neto_tampil: 1 }, jam(3)))).toEqual(lewat(0));
    // what is left is paid from the balance
    expect((await bayarOk(T, 4505, {}, jam(4))).saldo).toBe(0);
    // more was paid from the balance than the nota gives: the limit is below 0
    expect(tolak(await bayar(T, 1, { nota_id: n, neto_tampil: 1 }, jam(5)))).toEqual(lewat(-4505));
  });

  it("a payment from the balance BEFORE the sale takes nothing; one at the very instant of the sale counts", async () => {
    await jual(T, {}, jam(0));
    await bayarOk(T, 4000, {}, jam(1));
    const n = await jual(T, {}, jam(2));
    expect(tolak(await bayar(T, 4506, { nota_id: n }, jam(3)))).toEqual(lewat(4505));
    const x = await bayarOk(T, 100, {}, jam(2));
    expect(tolak(await bayar(T, 4406, { nota_id: n }, jam(3)))).toEqual(lewat(4405));
    await batalBayar(x.bayar_komisi.id, jam(3));
    expect((await bayarOk(T, 4505, { nota_id: n }, jam(4))).saldo).toBe(505);
  });

  it("partly paid from the balance and partly for the nota: both count; a cancelled balance payment does not", async () => {
    await jual(T, {}, jam(0));
    const n = await jual(T, {}, jam(1));
    const x = await bayarOk(T, 1500, {}, jam(2));
    expect(tolak(await bayar(T, 3006, { nota_id: n }, jam(3)))).toEqual(lewat(3005));
    await bayarOk(T, 1000, { nota_id: n }, jam(3));
    expect(tolak(await bayar(T, 2006, { nota_id: n }, jam(4)))).toEqual(lewat(2005));
    await batalBayar(x.bayar_komisi.id, jam(5));
    expect(tolak(await bayar(T, 3506, { nota_id: n }, jam(6)))).toEqual(lewat(3505));
    expect((await bayarOk(T, 3505, { nota_id: n }, jam(6))).saldo).toBe(4505);
    // the paid column of the nota is still only what was paid in its name
    expect(Number((await bacaView(k, "VKomisiNota", "nota_id = $1", [n]))[0]!.dibayar_nota)).toBe(4505);
  });

  it("after a Koreksi the time of the FIRST nota counts, also after a second one; for the new recipient his own payments", async () => {
    await jual(T, {}, jam(0));
    await bayarOk(T, 5, { neto_tampil: 5 }, jam(1));            // before the first nota of the chain: never counts
    const n = await jual(T, {}, jam(2));
    await bayarOk(T, 2000, {}, jam(3));                         // between the sale and its Koreksi
    const r1 = (await koreksi(n, { penerima_id: T, jumlah: 4505 }, 120000, jam(4))).data.nota_baru.id as string;
    expect(tolak(await bayar(T, 2506, { nota_id: r1 }, jam(5)))).toEqual(lewat(2505));
    const r2 = (await koreksi(r1, { penerima_id: T, jumlah: 4505 }, 120000, jam(6))).data.nota_baru.id as string;
    expect(tolak(await bayar(T, 2506, { nota_id: r2 }, jam(7)))).toEqual(lewat(2505));
    // a nota of its own sold after the payment has its whole room
    const lain = await jual(T, {}, jam(7));
    expect(tolak(await bayar(T, 4506, { nota_id: lain }, jam(8)))).toEqual(lewat(4505));
    const r3 = (await koreksi(r2, { penerima_id: P.c, jumlah: 4505 }, 120000, jam(9))).data.nota_baru.id as string;
    expect(tolak(await bayar(P.c!, 4506, { nota_id: r3 }, jam(10)))).toEqual(lewat(4505));
  });

  it("the other store's payments do not count, and those for another nota do not either", async () => {
    await jual(T, {}, o2, TOKO2);
    const n1 = await jual(T, {}, jam(0)), n2 = await jual(T, {}, jam(0));
    const dua = (await bayarOk(T, 4000, { tempat: "rekening" }, o2, TOKO2, PEMILIK)).bayar_komisi;
    expect([dua.toko_id, dua.nota_id]).toEqual([TOKO2, null]);
    await bayarOk(T, 4505, { nota_id: n1 }, jam(1));
    expect(tolak(await bayar(T, 4506, { nota_id: n2 }, jam(2)))).toEqual(lewat(4505));
    expect((await bayarOk(T, 4505, { nota_id: n2 }, jam(2))).saldo).toBe(0);
  });
});

describe("R1b (401): a commission to a business is held", () => {
  it("it is recorded on the nota and stays in the balance; paying is KOMISI_BADAN_DITAHAN, before anything about the nota", async () => {
    const n = await jual(P.badan!);
    for (const nota of [n, null, "00000000-0000-4000-8000-00000000beef"]) {
      expect(tolak(await bayar(P.badan!, 1000, { nota_id: nota }))).toEqual(["KOMISI_BADAN_DITAHAN", { penerima_id: P.badan }]);
    }
    expect(tolak(await bayar(P.badan!, 1000, { tempat: "rekening" }, o1, CV, PEMILIK))).toEqual(["KOMISI_BADAN_DITAHAN", { penerima_id: P.badan }]);
    expect(await saldo(P.badan!)).toBe(4505);
    expect((await bayar(P.badan!, 1000)).pesan).toBe(
      "Komisi untuk badan usaha belum bisa dibayar: menunggu jawaban konsultan pajak. Komisinya tetap tercatat.");
  });
});

describe("R1c (402): the identity of a paid recipient is the owner's", () => {
  const ubah = (uid: string, id: string, isi: J) => aksi(k, uid, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id, ...isi } }, o1);
  const KUNCI: [string, J][] = [["jenis_identitas", { jenis_identitas: "npwp" }], ["nomor_identitas", { nomor_identitas: "3201000000009999" }],
    ["nama", { nama: "Orang Lain Uji" }], ["orang_badan", { orang_badan: "badan" }]];

  it("before a payment a kasir may correct it; after one it is UBAH_KHUSUS_PEMILIK {kolom}, also when the payment was cancelled", async () => {
    await jual(P.d!);
    expect((await ubah(KASIR, P.d!, { nomor_identitas: "3201000000000294" })).ok).toBe(true);
    const x = await bayarOk(P.d!, 1000);
    for (const [kolom, isi] of KUNCI) {
      for (const uid of [KASIR, SENIOR]) expect(tolak(await ubah(uid, P.d!, isi))).toEqual(["UBAH_KHUSUS_PEMILIK", { kolom }]);
    }
    expect((await ubah(KASIR, P.d!, { telepon: "0800-000-204", nama: "Tukang Uji Durian" })).ok).toBe(true);
    await batalBayar(x.bayar_komisi.id);
    expect(tolak(await ubah(KASIR, P.d!, KUNCI[1]![1]))).toEqual(["UBAH_KHUSUS_PEMILIK", { kolom: "nomor_identitas" }]);
    expect((await ubah(PEMILIK, P.d!, { nomor_identitas: "3201000000000204" })).ok).toBe(true);
  });

  it("the first entry of an identity stays open to the kasir, also for a recipient paid without one (rate 0); then it is locked", async () => {
    await aksiOk(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-01-20", pkp: true, komisi_tarif_bp: 0 }, { waktu: W0 });
    await jual(P.tanpa!);
    await bayarOk(P.tanpa!, 1000, { tempat: "rekening", neto_tampil: 1000 }, { waktu: "2027-01-20T03:00:00.000Z" }, CV, PEMILIK);
    expect((await ubah(KASIR, P.tanpa!, { jenis_identitas: "nik", nomor_identitas: "3201000000000211" })).ok).toBe(true);
    expect(tolak(await ubah(KASIR, P.tanpa!, { nomor_identitas: "3201000000000299" }))).toEqual(["UBAH_KHUSUS_PEMILIK", { kolom: "nomor_identitas" }]);
  });
});

describe("R1d (403): KOMISI_LEBIH_BAYAR when a paid commission is left behind", () => {
  const harap = (id: string, nama: string, lebih: number, teks: string) => [{ kode: "KOMISI_LEBIH_BAYAR", rincian: { penerima_id: id, nama, lebih },
    pesan: `Komisi ${nama} sudah terbayar lebih Rp ${teks}. Kelebihannya dipotong dari komisi berikutnya.` }];

  it("batalkan_nota: no warning while nothing is overpaid; then the name and the amount, the same on a replay", async () => {
    const n1 = await jual(P.e!), n2 = await jual(P.e!), n3 = await jual(P.e!);
    await bayarOk(P.e!, 4505, { nota_id: n2 });
    expect(lebihBayar(await batalkan(n1))).toEqual([]);          // 9,010 accrued, 4,505 paid
    expect(lebihBayar(await batalkan(n3))).toEqual([]);          // exactly 0
    const pid = await setujui("batalkan", n2, {}, o1), kunci = kunciBaru();
    const m = { versi: 1, nota_id: n2, alasan: "Batal uji", persetujuan_id: pid, pengembalian: { metode: "transfer", referensi: "TRF-KA-3" } };
    const j = await aksiOk(k, KASIR, CV, "batalkan_nota", m, { ...o1, kunci });
    expect(lebihBayar(j)).toEqual(harap(P.e!, "Tukang Uji Ebony", 4505, "4.505"));
    expect((await aksi(k, KASIR, CV, "batalkan_nota", m, { ...o1, kunci })).peringatan).toEqual(j.peringatan);
  });

  it("a nota ended while he was already overpaid by an older one warns with the whole excess; a nota without commission never warns", async () => {
    // P.e is 4,505 overpaid; a new nota brings him to 0, ending it back to -4,505
    expect(lebihBayar(await batalkan(await jual(P.e!)))).toEqual(harap(P.e!, "Tukang Uji Ebony", 4505, "4.505"));
    const polos = (await simpanNota(k, KASIR, CV, { baris: [trip()], bayar: "transfer" }, o1)).data.nota.id as string;
    expect(lebihBayar(await batalkan(polos))).toEqual([]);
  });

  it("koreksi_nota compares after the replacement: the same commission gives none, a smaller one the difference", async () => {
    const n = await jual(P.f!);
    await bayarOk(P.f!, 4505, { nota_id: n });
    const sama = await koreksi(n, { penerima_id: P.f, jumlah: 4505 });
    expect(lebihBayar(sama)).toEqual([]);
    // 118,000 - 115,000 = 3,000 -> 2,703
    const kurang = await koreksi(sama.data.nota_baru.id, { penerima_id: P.f, jumlah: 2703 }, 118000);
    expect(lebihBayar(kurang)).toEqual(harap(P.f!, "Tukang Uji Flamboyan", 1802, "1.802"));
  });

  it("a Koreksi to another recipient, or to none, warns for the OLD recipient; a large amount is written with its dots", async () => {
    const n = await jual(P.g!, { baris: [trip("1", 1465000)], komisi: { penerima_id: P.g!, jumlah: 1216216 } });
    await bayarOk(P.g!, 1216216, { nota_id: n });
    const j = await koreksi(n, { penerima_id: P.h, jumlah: 4505 });
    expect(lebihBayar(j)).toEqual(harap(P.g!, "Tukang Uji Gaharu", 1216216, "1.216.216"));
    const n2 = await jual(P.i!);
    await bayarOk(P.i!, 4505, { nota_id: n2 });
    expect(lebihBayar(await koreksi(n2, null))).toEqual(harap(P.i!, "Tukang Uji Ilalang", 4505, "4.505"));
  });
});

describe("the views and the audit row", () => {
  it("R1e (404) VKomisiMargin: + on the nota's date, - on the date it ended, a replacement its own +; a same-day end nets to 0", async () => {
    const lama = await jual(P.h!), hariSama = await jual(P.h!);
    const oFeb = { waktu: "2027-02-02T03:00:00.000Z" };
    await batalkan(hariSama);
    const baru = (await koreksi(lama, { penerima_id: P.h, jumlah: 2703 }, 118000, oFeb)).data.nota_baru;
    const v = async (id: string) => (await bacaView(k, "VKomisiMargin", "nota_id = $1 ORDER BY tanggal, arah DESC", [id]))
      .map((x) => [x.toko_id, x.tanggal, x.arah, x.penerima_id, x.penerima_nama, Number(x.jumlah)]);
    const nm = "Tukang Uji Hanjuang";
    expect(await v(lama)).toEqual([[CV, "2027-01-05", "jual", P.h, nm, 4505], [CV, "2027-02-02", "balik", P.h, nm, -4505]]);
    expect(await v(hariSama)).toEqual([[CV, "2027-01-05", "jual", P.h, nm, 4505], [CV, "2027-01-05", "balik", P.h, nm, -4505]]);
    expect(await v(baru.id)).toEqual([[CV, "2027-02-02", "jual", P.h, nm, 2703]]);
    expect((await bacaView(k, "VKomisiMargin", "nota_id = $1", [baru.id]))[0]!.nomor).toBe(baru.nomor);
    // over all time the rows are the commissions of the notas that still count
    const s = await k.query(`SELECT n.toko_id, sum(n.komisi_jumlah)::int AS s FROM nota n WHERE NOT EXISTS (SELECT 1 FROM kejadian_nota x WHERE x.nota_akhir = n.id)
      GROUP BY 1 HAVING sum(n.komisi_jumlah) IS NOT NULL ORDER BY 1`);
    const sum = new Map<string, number>();
    for (const x of await bacaView(k, "VKomisiMargin")) sum.set(x.toko_id as string, (sum.get(x.toko_id as string) ?? 0) + Number(x.jumlah));
    expect(Object.fromEntries(sum)).toEqual(Object.fromEntries(s.rows.map((x) => [x.toko_id, x.s])));
  });

  it("R1f (405) VKomisiNota: the project's tukang when nobody is named, what was paid for the nota, and the date it ended", async () => {
    const proyek = (await aksiOk(k, KASIR, CV, "simpan_proyek", { versi: 1, proyek: { id: null, nama: "Rumah Uji Jati", tukang_id: P.i } }, o1)).data.proyek.id;
    const tanpa = await jual(P.i!, { komisi: null, proyek_id: proyek });
    const n = await jual(P.h!);
    const x = await bayarOk(P.h!, 1000, { nota_id: n }), y = await bayarOk(P.h!, 500, { nota_id: n });
    await bayarOk(P.h!, 200);
    await batalBayar(y.bayar_komisi.id);
    const v = async (id: string) => (await bacaView(k, "VKomisiNota", "nota_id = $1", [id]))[0]!;
    const a = await v(tanpa), b = await v(n);
    expect(a).toMatchObject({ penerima_id: null, tukang_id: P.i, tukang_nama: "Tukang Uji Ilalang", komisi_jumlah: null, berakhir_tanggal: null, status: "aktif" });
    expect(Number(a.dibayar_nota)).toBe(0);
    expect(b).toMatchObject({ penerima_id: P.h, tukang_id: P.h, tukang_nama: "Tukang Uji Hanjuang", berakhir_tanggal: null });
    expect(Number(b.dibayar_nota)).toBe(1000);

    // VBayarKomisi: the nota's status, the recipient's kind now, who cancelled
    const bk = async (id: string) => (await bacaView(k, "VBayarKomisi", "bayar_komisi_id = $1", [id]))[0]!;
    expect(await bk(x.bayar_komisi.id)).toMatchObject({ nota_status: "aktif", orang_badan: "orang_pribadi", dibatalkan_oleh_nama: null });
    const pemilik = (await k.query("SELECT nama FROM pengguna WHERE uid = $1", [PEMILIK])).rows[0].nama;
    expect(await bk(y.bayar_komisi.id)).toMatchObject({ status: "dibatalkan", dibatalkan_oleh_nama: pemilik });
    await batalkan(n, { waktu: "2027-01-05T04:00:00.000Z" });
    expect(await v(n)).toMatchObject({ status: "dibatalkan", berakhir_tanggal: "2027-01-05" });
    expect((await bk(x.bayar_komisi.id)).nota_status).toBe("dibatalkan");
    const tanpaNota = await bacaView(k, "VBayarKomisi", "penerima_id = $1 AND nota_id IS NULL", [P.h]);
    expect(tanpaNota.map((r) => r.nota_status)).toEqual([null]);
  });

  it("R1g (406) VKomisiBelumDibayar: each store's recipients with a balance of at least 1, with the date of the newest nota that counts", async () => {
    const dua = await jual(P.d!, {}, o2, TOKO2);
    expect(dua).toBeTruthy();
    const v = await bacaView(k, "VKomisiBelumDibayar", "true ORDER BY nota_terakhir DESC, nama");
    const pasangan = (await k.query(`SELECT t.id AS toko, p.id AS org, _saldo_komisi(t.id, p.id)::int AS s FROM toko t CROSS JOIN pelanggan p
      WHERE _saldo_komisi(t.id, p.id) >= 1`)).rows;
    expect(v.map((x) => `${x.toko_id}/${x.penerima_id}/${x.saldo}`).sort()).toEqual(pasangan.map((x) => `${x.toko}/${x.org}/${x.s}`).sort());
    expect(v[0]).toMatchObject({ toko_id: TOKO2, penerima_id: P.d, nama: "Tukang Uji Durian", orang_badan: "orang_pribadi", identitas_lengkap: true,
      nota_terakhir: "2027-02-03" });
    expect(v.find((x) => x.penerima_id === P.badan)).toMatchObject({ orang_badan: "badan", nota_terakhir: "2027-01-05" });
    expect(Object.keys(v[0]!).sort()).toEqual(["identitas_lengkap", "nama", "nota_terakhir", "orang_badan", "penerima_id", "saldo", "terakhir_bayar_bruto", "terakhir_bayar_pada", "toko_id"]);
    // an ended nota is not his newest one
    const nanti = await jual(P.d!, {}, { waktu: "2027-01-10T03:00:00.000Z" });
    await batalkan(nanti, { waktu: "2027-01-10T04:00:00.000Z" });
    expect((await bacaView(k, "VKomisiBelumDibayar", "toko_id = $1 AND penerima_id = $2", [CV, P.d]))[0]).toMatchObject({ nota_terakhir: "2027-01-05" });
  });

  it("(412) both balance views name the newest payment that is not cancelled, of that store only; none: null", async () => {
    const a = await jual(P.d!, {}, { waktu: "2027-01-12T03:00:00.000Z" });
    expect(a).toBeTruthy();
    const kini = async (view: string, toko: string) => {
      const [x] = await bacaView(k, view, "toko_id = $1 AND penerima_id = $2", [toko, P.d]);
      return x && [x.terakhir_bayar_pada === null ? null : new Date(x.terakhir_bayar_pada as string).toISOString(), x.terakhir_bayar_bruto === null ? null : Number(x.terakhir_bayar_bruto)];
    };
    const bayarPada = async (bruto: number, waktu: string) => (await bayarOk(P.d!, bruto, { tempat: "rekening" }, { waktu }, CV, PEMILIK)).bayar_komisi.id as string;
    const semula = await kini("VSaldoKomisi", TOKO2);
    await bayarPada(101, "2027-01-12T05:00:00.000Z");
    const dua = await bayarPada(102, "2027-01-12T06:00:00.000Z");
    for (const v of ["VKomisiBelumDibayar", "VSaldoKomisi"]) expect(await kini(v, CV), v).toEqual(["2027-01-12T06:00:00.000Z", 102]);
    await batalBayar(dua, { waktu: "2027-01-12T07:00:00.000Z" });
    for (const v of ["VKomisiBelumDibayar", "VSaldoKomisi"]) expect(await kini(v, CV), v).toEqual(["2027-01-12T05:00:00.000Z", 101]);
    expect(await kini("VSaldoKomisi", TOKO2)).toEqual(semula);
    // every row of both views, against the payments themselves
    for (const v of ["VKomisiBelumDibayar", "VSaldoKomisi"]) {
      for (const x of await bacaView(k, v, "true")) {
        const b = (await k.query(`SELECT b.bruto::text AS bruto FROM bayar_komisi b WHERE b.toko_id = $1 AND b.penerima_id = $2 AND NOT EXISTS
          (SELECT 1 FROM mutasi_uang c WHERE c.bayar_komisi_id = b.id AND c.membalik_mutasi_id IS NOT NULL) ORDER BY b.dibuat_pada DESC, b.id DESC LIMIT 1`, [x.toko_id, x.penerima_id])).rows[0];
        expect(x.terakhir_bayar_bruto === null ? null : String(x.terakhir_bayar_bruto)).toBe(b?.bruto ?? null);
      }
    }
  });

  it("R1h (407) VProyek.tukang_aktif: false when the project's tukang is inactive or internal", async () => {
    const id = (await aksiOk(k, KASIR, CV, "simpan_proyek", { versi: 1, proyek: { id: null, nama: "Ruko Uji Sonokeling", tukang_id: P.b } }, o1)).data.proyek.id;
    const v = async () => (await bacaView(k, "VProyek", "proyek_id = $1 AND toko_id = $2", [id, CV]))[0]!.tukang_aktif;
    const ubah = (isi: J) => aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: P.b, ...isi } }, o1);
    expect(await v()).toBe(true);
    await ubah({ aktif: false });
    expect(await v()).toBe(false);
    await ubah({ aktif: true, jenis: "internal" });
    expect(await v()).toBe(false);
    await ubah({ jenis: "tukang" });
    expect(await v()).toBe(true);
  });

  it("R1i (408) the expenses report: category Komisi and the payment's nota, also on the row that cancels it; other rows unchanged", async () => {
    const n = await jual(P.f!, { baris: [trip("5")], komisi: { penerima_id: P.f!, jumlah: 22523 } });
    const nomor = (await k.query("SELECT nomor FROM nota WHERE id = $1", [n])).rows[0].nomor;
    const x = await bayarOk(P.f!, 2000, { nota_id: n }), y = await bayarOk(P.f!, 1000);
    const m = await batalBayar(x.bayar_komisi.id);
    const biaya = await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", jumlah: 1000, catatan: "Parkir uji" }, o1);
    for (const nama of ["VLaporanPengeluaran", "VLaporanPengeluaranNilai"]) {
      const v = async (id: string) => (await bacaView(k, nama, "mutasi_uang_id = $1", [id]))[0]!;
      const isi = (r: J) => [Number(r.jumlah), r.kategori_biaya, r.kategori_biaya_id, r.nota_id, r.nomor_nota, r.catatan];
      expect(isi(await v(x.mutasi_uang.id)), nama).toEqual([1950, "Komisi", null, n, nomor, "Komisi Tukang Uji Flamboyan"]);
      expect(isi(await v(m.data.mutasi_uang.id)), nama).toEqual([-1950, "Komisi", null, n, nomor, "Salah bayar uji"]);
      expect(isi(await v(y.mutasi_uang.id)), nama).toEqual([975, "Komisi", null, null, null, "Komisi Tukang Uji Flamboyan"]);
      expect(isi(await v(biaya.data.mutasi_uang.id)), nama).toEqual([1000, null, null, null, null, "Parkir uji"]);
    }
  });

  it("R1j (409) the nota's audit row keeps how the commission was computed, only when a recipient is named", async () => {
    const audit = async (id: string) => (await k.query("SELECT sesudah FROM log_audit WHERE tabel = 'nota' AND rekaman_id = $1", [id])).rows.map((x) => x.sesudah);
    expect(await audit(await jual(P.h!))).toEqual([expect.objectContaining({ total: 120000, komisi: { penerima_id: P.h, tingkat: "tukang", selisih: 5000, komisi: 4505 } })]);
    // a recipient named, but sold at his own price: the audit row says why there is no commission
    const nol = await simpanNota(k, KASIR, CV, { baris: [trip("1", 115000)], bayar: "transfer", komisi: { penerima_id: P.h!, jumlah: 0 } }, o1);
    expect(nol.ok, JSON.stringify(nol)).toBe(true);
    expect((await audit(nol.data.nota.id))[0].komisi).toEqual({ penerima_id: P.h, tingkat: "tukang", selisih: 0, komisi: 0 });
    const polos = await simpanNota(k, KASIR, CV, { baris: [trip()], bayar: "transfer", pelanggan_id: UMUM }, o1);
    expect((await audit(polos.data.nota.id))[0]).not.toHaveProperty("komisi");
  });
});
