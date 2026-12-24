// [rev 3.56] (decision 416; spec 2.3.57, 4.3 "Stale snapshots") kunci_urut, the row twin of the advisory locks: two tills
// never both act on the same old picture of the books, whatever the isolation level of the call.
// The stale call is built on purpose, never by luck: B opens its transaction and reads (its snapshot is taken), A's action
// commits, then B sends its action. The store lock is free by then, so B never waits and only the counter can stop it.
//   REPEATABLE READ, SERIALIZABLE: B fails with 40001, nothing is written, and the same request sent again is right.
//   READ COMMITTED: B reads the books as A left them; no 40001.
// Worked figures (each once per level): a tempo nota of 115,000; a drawer opened with 300,000 and a cash sale of 120,000
// (closed at 420,000); a supplier bill of 2 x 100,000; office cash of 500,000; an opening receivable of 700,000.
// Every name and figure here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUP, W2, beli, muatanBeli, nomorBaru, o1, siapkanBeli, sisaUtang } from "./beli-bantu.ts";
import { type DbUji, PERAN_PENULIS_UJI, galatDari } from "./hitung-bantu.ts";
import { BRG, CV, type Jawaban, KASIR, PEMILIK, PLG1, SENIOR, SJ, TOKO2, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { isiPiutangAwal, isiStok, rutin, simpanNota } from "./jual-bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
const BASI = "40001:could not serialize access due to concurrent update"; // the counter's own message, not the wait check's
let db: DbUji;
let k: pg.Client;
let a: pg.Client;
let b: pg.Client;
let penulis: pg.Client;

beforeAll(async () => {
  db = await isiUji("kunci_urut");
  k = db.klien;
  await siapkanBeli(k);
  await isiStok(k, CV, BRG.trip, "100", 90000);
  a = await db.bukaLagi();
  b = await db.bukaLagi();
  penulis = await db.bukaSebagai(PERAN_PENULIS_UJI);
  await b.query("SET statement_timeout = '15s'"); // a wait nobody ends fails here, not at the test's own limit
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

const satu = async (sql: string, param: unknown[] = []): Promise<J> => (await k.query(sql, param)).rows[0];
/** The count of an advisory lock's row, 0 when there is none; `kunci` is SQL for its second key. */
const urut = async (kelas: number, kunci: string, param: unknown[] = []): Promise<number> =>
  Number((await satu(`SELECT coalesce((SELECT urut FROM kunci_urut WHERE kelas = ${kelas} AND kunci = ${kunci}), 0) AS n`, param)).n);
const urutToko = (toko: string) => urut(7102, "hashtext($1)", [toko]);

/** Row count and content hash of every table. */
async function sidik(): Promise<Record<string, string>> {
  const hasil: Record<string, string> = {};
  const t = await k.query("SELECT tablename AS t FROM pg_tables WHERE schemaname = 'public' ORDER BY 1");
  for (const { t: nama } of t.rows) {
    const r = await satu(`SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM ${k.escapeIdentifier(nama)} x`);
    hasil[nama] = `${r.n} ${r.h}`;
  }
  return hasil;
}

/** What a device sends: one key, whatever the number of times it is sent. */
interface Kiriman { uid: string; toko: string; aksi: string; muatan: J; kunci: string; waktu: string }
const kiriman = (uid: string, nama: string, muatan: J, toko = CV, waktu = o1.waktu!): Kiriman =>
  ({ uid, toko, aksi: nama, muatan: { versi: 1, ...muatan }, kunci: kunciBaru(), waktu });
/** The code of the answer, or "<sqlstate>:<message>" when the call failed without one. */
const kirim = (kl: pg.Client, x: Kiriman): Promise<string> =>
  aksi(kl, x.uid, x.toko, x.aksi, x.muatan, { kunci: x.kunci, waktu: x.waktu }).then((j) => j.kode, (e: { code?: string; message: string }) => `${e.code}:${e.message}`);

/** B's snapshot is taken first, then `dulu` commits on another line, then B sends `x`; ends with nothing open. */
async function sesudahFoto(tingkat: string, dulu: () => Promise<unknown>, x: Kiriman, antara: () => Promise<void> = async () => {}): Promise<string> {
  await b.query(`BEGIN ISOLATION LEVEL ${tingkat}`);
  try {
    await b.query("SELECT count(*) FROM toko");
    await dulu();
    await antara();
    const h = await kirim(b, x);
    if (h.startsWith("40")) return h;
    await b.query("COMMIT");
    return h;
  } finally {
    await b.query("ROLLBACK"); // after COMMIT: a warning, nothing else
  }
}

interface Skenario {
  /** makes the debt, the drawer or the cash both tills will act on */
  siap: () => Promise<J>;
  /** A's action, B's action */
  dulu: (s: J) => Kiriman;
  lalu: (s: J) => Kiriman;
  /** B's answer once it sees what A did, and the books at the end */
  jawab: string;
  buku: (s: J) => Promise<J>;
  harap: J;
}
const lunas = async (kolom: "nota_id" | "piutang_awal_id", id: string) => {
  const r = await satu(`SELECT count(*)::int AS kali, coalesce(sum(jumlah), 0)::int AS dibayar FROM pembayaran WHERE ${kolom} = $1 AND jenis = 'pelunasan'`, [id]);
  return { kali: r.kali, dibayar: r.dibayar };
};
const SKENARIO: Record<string, Skenario> = {
  "one tempo debt of 115,000 paid by two tills": {
    siap: async () => {
      const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }], pelanggan_id: PLG1, bayar: "tempo" }, o1);
      expect([j.kode, j.data?.nota?.total]).toEqual(["OK", 115000]);
      return j.data.nota;
    },
    dulu: (n) => kiriman(KASIR, "terima_pembayaran_tempo", { nota_id: n.id, metode: "transfer", jumlah: 115000, minta_cetak: false }),
    lalu: (n) => kiriman(SENIOR, "terima_pembayaran_tempo", { nota_id: n.id, metode: "transfer", jumlah: 115000, minta_cetak: false }),
    jawab: "TAGIHAN_SUDAH_LUNAS",
    buku: (n) => lunas("nota_id", n.id),
    harap: { kali: 1, dibayar: 115000 },
  },
  "a drawer closed after a cash sale of 120,000": {
    siap: async () => (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, o1)).data.sesi_kas,
    dulu: () => kiriman(KASIR, "simpan_nota", { jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
      baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1", harga_manual: null }], diskon_nota: null, ongkir: 0,
      persetujuan_ongkir_id: null, pembayaran: [{ metode: "tunai", jumlah: 120000, uang_diterima: null, referensi: null }],
      persetujuan_tempo_id: null, komisi: null, total_tampil: 120000, minta_cetak: false, salinan: null, perangkat: null, catatan: null }),
    lalu: (s) => kiriman(SENIOR, "tutup_sesi_kas", { sesi_kas_id: s.id, uang_dihitung: 420000, minta_cetak: false }),
    jawab: "OK",
    buku: (s) => satu(`SELECT ditutup_pada IS NOT NULL AS tutup, uang_seharusnya::int AS seharusnya, _uang_seharusnya_sesi(id)::int AS menurut_buku,
      uang_dihitung::int AS dihitung, selisih::int AS selisih FROM sesi_kas WHERE id = $1`, [s.id]),
    harap: { tutup: true, seharusnya: 420000, menurut_buku: 420000, dihitung: 420000, selisih: 0 },
  },
  "one supplier bill of 200,000 paid twice": {
    siap: async () => {
      const j = await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "2", 100000));
      expect(j.kode).toBe("OK");
      return j.data.pembelian;
    },
    dulu: (p) => kiriman(PEMILIK, "bayar_supplier", { supplier_id: SUP.non, tempat: "rekening", jumlah: 200000, alokasi: [{ pembelian_id: p.id, jumlah: 200000 }] }),
    lalu: (p) => kiriman(PEMILIK, "bayar_supplier", { supplier_id: SUP.non, tempat: "rekening", jumlah: 200000, alokasi: [{ pembelian_id: p.id, jumlah: 200000 }] }),
    jawab: "BAYAR_LEBIH_DARI_SISA",
    buku: async (p) => ({ sisa: await sisaUtang(k, p.id), kali: await hitungBaris(k, "alokasi_utang_supplier", "pembelian_id = $1", [p.id]) }),
    harap: { sisa: 0, kali: 1 },
  },
  "500,000 of office cash moved to the bank twice": {
    siap: async () => {
      await aksiOk(k, PEMILIK, CV, "catat_uang_pemilik", { versi: 1, jenis: "setoran_modal", tempat: "kas", jumlah: 500000, catatan: "modal uji" }, o1);
      const s = await satu("SELECT _saldo_kas($1)::int AS kas, (SELECT count(*)::int FROM pindah_uang) AS pindah", [CV]);
      expect(s.kas).toBe(500000);
      return s;
    },
    dulu: () => kiriman(PEMILIK, "pindah_uang", { dari: "kas", ke: "rekening", jumlah: 500000 }),
    lalu: () => kiriman(PEMILIK, "pindah_uang", { dari: "kas", ke: "rekening", jumlah: 500000 }),
    jawab: "SALDO_KAS_KURANG",
    buku: async (s) => satu("SELECT _saldo_kas($1)::int AS kas, (SELECT count(*)::int FROM pindah_uang) - $2::int AS kali", [CV, s.pindah]),
    harap: { kas: 0, kali: 1 },
  },
  "one opening receivable of 700,000 paid by two tills": {
    siap: async () => ({ id: await isiPiutangAwal(k, CV, PLG1, 700000, "2027-01-30", nomorBaru("TQ")) }),
    dulu: (p) => kiriman(KASIR, "terima_pembayaran_tempo", { piutang_awal_id: p.id, metode: "transfer", jumlah: 700000, minta_cetak: false }),
    lalu: (p) => kiriman(SENIOR, "terima_pembayaran_tempo", { piutang_awal_id: p.id, metode: "transfer", jumlah: 700000, minta_cetak: false }),
    jawab: "TAGIHAN_SUDAH_LUNAS",
    buku: (p) => lunas("piutang_awal_id", p.id),
    harap: { kali: 1, dibayar: 700000 },
  },
};

describe.each(["REPEATABLE READ", "SERIALIZABLE"])("%s: a snapshot older than the last holder's commit, no wait", (tingkat) => {
  it.each(Object.entries(SKENARIO))("%s: 40001, nothing written; the resend is right and the books are too", async (_n, sk) => {
    const s = await sk.siap();
    const x = sk.lalu(s);
    let sebelum: J = {};
    const h = await sesudahFoto(tingkat, async () => expect(await kirim(a, sk.dulu(s))).toBe("OK"), x, async () => {
      sebelum = await sidik();
    });
    // the books first: without the counter the failure then names the wrong figures
    expect.soft(h).toBe(BASI);
    if (h !== BASI) expect(await sk.buku(s)).toEqual(sk.harap);
    expect(await sidik()).toEqual(sebelum);

    await b.query(`BEGIN ISOLATION LEVEL ${tingkat}`);
    const ulang = await kirim(b, x);
    await b.query("COMMIT");
    expect(ulang).toBe(sk.jawab);
    expect(await sk.buku(s)).toEqual(sk.harap);
  });

  it("route B's slip, sent by the writer role as the app does: 40001 and no slip; the same key again is refused by its code", async () => {
    const j = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }], pelanggan_id: PLG1, bayar: "tempo" });
    const n = j.data.nota as J;
    const m = { versi: 1, nota_id: n.id, metode: "transfer", jumlah: n.total, minta_cetak: false };
    const kunci = kunciBaru();
    const slip = () => penulis.query("INSERT INTO permintaan_aksi SELECT * FROM jsonb_populate_record(NULL::permintaan_aksi, $1::jsonb) RETURNING kode",
      [JSON.stringify({ id: kunciBaru(), kunci, aksi: "terima_pembayaran_tempo", toko_id: CV, uid_pemanggil: SENIOR, jalur: "B", muatan: m,
        dibuat_pada: "2000-01-01T00:00:00Z" })]).then((r) => r.rows[0].kode as string, (e: { code?: string; message: string }) => `${e.code}:${e.message}`);
    const kali = async (dulu: () => Promise<unknown>) => {
      await penulis.query(`BEGIN ISOLATION LEVEL ${tingkat}`);
      try {
        await penulis.query("SELECT count(*) FROM toko");
        await dulu();
        return await slip();
      } finally {
        await penulis.query("COMMIT"); // of a failed transaction: a rollback
      }
    };
    const sekali = await kali(() => aksiOk(a, KASIR, CV, "terima_pembayaran_tempo", m));
    expect.soft(sekali).toBe(BASI);
    if (sekali !== BASI) expect(await lunas("nota_id", n.id)).toEqual({ kali: 1, dibayar: 115000 });
    expect(await hitungBaris(k, "permintaan_aksi", "kunci = $1", [kunci])).toBe(0);
    expect(await kali(async () => {})).toBe("TAGIHAN_SUDAH_LUNAS");
    expect(await lunas("nota_id", n.id)).toEqual({ kali: 1, dibayar: 115000 });
  });

  it("a refused or rolled-back holder leaves no mark: the stale call behind it goes through", async () => {
    const x = kiriman(PEMILIK, "simpan_toko", { telepon: "0210000001" });
    const n = await urutToko(CV);
    const h = await sesudahFoto(tingkat, async () => {
      expect(await kirim(a, kiriman(PEMILIK, "pindah_uang", { dari: "kas", ke: "rekening", jumlah: 9_000_000_000 }))).toBe("SALDO_KAS_KURANG");
      await a.query("BEGIN");
      expect(await kirim(a, kiriman(PEMILIK, "simpan_toko", { telepon: "0210000002" }))).toBe("OK");
      await a.query("ROLLBACK");
    }, x);
    expect(h).toBe("OK");
    expect(await urutToko(CV)).toBe(n + 1);
  });

  it("the other store's work does not stop a call", async () => {
    const h = await sesudahFoto(tingkat, async () => expect(await kirim(a, kiriman(PEMILIK, "simpan_toko", { telepon: "0210000003" }, TOKO2))).toBe("OK"),
      kiriman(PEMILIK, "simpan_toko", { telepon: "0210000004" }));
    expect(h).toBe("OK");
  });
});

describe("READ COMMITTED: the same steps as before the counter", () => {
  it.each(Object.entries(SKENARIO))("%s: B sees what A did, no 40001, and the row was counted up", async (_n, sk) => {
    const s = await sk.siap();
    const n = await urutToko(CV);
    const h = await sesudahFoto("READ COMMITTED", async () => {
      expect(await kirim(a, sk.dulu(s))).toBe("OK");
      expect(await urutToko(CV)).toBe(n + 1);
    }, sk.lalu(s));
    expect(h).toBe(sk.jawab);
    expect(await sk.buku(s)).toEqual(sk.harap);
    expect(await urutToko(CV)).toBe(n + (sk.jawab === "OK" ? 2 : 1)); // a refusal undoes its own count
  });
  it("two stores at the same time do not wait for each other; two calls of one store queue on the advisory lock, and both go through", async () => {
    const pantau = await db.bukaSebagai("postgres");
    const [cv, dua] = [await urutToko(CV), await urutToko(TOKO2)];
    await a.query("BEGIN");
    try {
      expect(await kirim(a, kiriman(PEMILIK, "simpan_toko", { telepon: "0210000005" }))).toBe("OK"); // holds the CV until its COMMIT
      expect(await kirim(b, kiriman(PEMILIK, "simpan_toko", { telepon: "0210000006" }, TOKO2))).toBe("OK"); // answered while a is still open
      const antre = kirim(b, kiriman(PEMILIK, "simpan_toko", { telepon: "0210000007" }));
      let tunggu: J[] = [];
      for (let i = 0; i < 400 && tunggu.length === 0; i++) {
        tunggu = (await pantau.query("SELECT wait_event FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'")).rows;
        if (tunggu.length === 0) await new Promise((r) => setTimeout(r, 10));
      }
      expect(tunggu).toEqual([{ wait_event: "advisory" }]); // never on the counter's row
      await a.query("COMMIT");
      expect(await antre).toBe("OK");
    } finally {
      await a.query("ROLLBACK");
    }
    expect([await urutToko(CV), await urutToko(TOKO2)]).toEqual([cv + 2, dua + 1]);
    expect((await satu("SELECT telepon FROM toko WHERE id = $1", [CV])).telepon).toBe("0210000007");
  });
});

describe("the rows of the three lock classes", () => {
  it("the first holder ever: a stale call finds no row it can see and still gets 40001, never 23505", async () => {
    const baru = "00000000-0000-4000-8000-00000000f001"; // a store id nobody has locked
    for (const [kelas, kunci, sql] of [
      [7102, `hashtext('${baru}')`, `SELECT _kunci_toko('${baru}')`],
      [7104, `hashtext('${baru}:ongkir:uji-1')`, `SELECT _kunci_dokumen_supplier('${baru}', 'ongkir', 'uji-1')`],
    ] as const) {
      expect(await urut(kelas, kunci)).toBe(0);
      await b.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      await b.query("SELECT count(*) FROM toko");
      await a.query(sql);
      expect(await galatDari(b, sql)).toBe(BASI);
      await b.query("ROLLBACK");
      expect(await urut(kelas, kunci)).toBe(1);
      await b.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
      expect(await galatDari(b, sql)).toBe("OK");
      await b.query("COMMIT");
      expect(await urut(kelas, kunci)).toBe(2);
    }
  });
  it("one supplier document entered in both stores: only the document's row can stop the second store's stale call", async () => {
    const nomor = nomorBaru("INV-DUA");
    const m2 = { ...muatanBeli(SUP.non, BRG.cat, SJ.cat_kaleng, "1", 100000), nomor_nota: nomor, tanggal_nota: "2027-02-03", tanggal_terima: "2027-02-03", total_tampil: 100000 };
    const x = kiriman(PEMILIK, "simpan_pembelian", m2, TOKO2, W2);
    const dua = await urutToko(TOKO2);
    const h = await sesudahFoto("REPEATABLE READ", async () => {
      const j = await beli(a, PEMILIK, CV, { ...muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 100000), nomor_nota: nomor });
      expect(j.kode).toBe("OK");
    }, x);
    expect.soft(h).toBe(BASI);
    expect(await urutToko(TOKO2)).toBe(dua);
    expect.soft(await hitungBaris(k, "pembelian", "nomor_nota = $1 AND toko_id = $2", [nomor, TOKO2])).toBe(0);
    expect(await kirim(b, x)).toBe("DOKUMEN_ADA_DI_TOKO_LAIN");
    expect(await hitungBaris(k, "pembelian", "nomor_nota = $1", [nomor])).toBe(1);
  });
  it("a stale supplier-list lock gets 40001 too", async () => {
    await b.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    await b.query("SELECT count(*) FROM toko");
    await a.query("SELECT _kunci_supplier()");
    expect(await galatDari(b, "SELECT _kunci_supplier()")).toBe(BASI);
    await b.query("ROLLBACK");
  });
  it("each store has its own row, the supplier list one, and a document one per key (supplier, kind and number)", async () => {
    const [cv, dua, daftar] = [await urutToko(CV), await urutToko(TOKO2), await urut(7103, "0")];
    expect(Math.min(cv, dua, daftar)).toBeGreaterThan(0);
    // a supplier is both stores' and the list's: one of each
    await aksiOk(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: SUP.non, telepon: "0210000008" } }, o1);
    expect([await urutToko(CV), await urutToko(TOKO2), await urut(7103, "0")]).toEqual([cv + 1, dua + 1, daftar + 1]);
    expect(await hitungBaris(k, "kunci_urut", "kelas = 7103")).toBe(1);
    expect(await hitungBaris(k, "kunci_urut", "kelas = 7102 AND kunci IN (SELECT hashtext(id::text) FROM toko)")).toBe(2);

    const n = await hitungBaris(k, "kunci_urut", "kelas = 7104");
    const [x, y] = [nomorBaru("INV-KUNCI"), nomorBaru("INV-KUNCI")];
    for (const nomor of [x, y]) {
      expect((await beli(k, PEMILIK, CV, { ...muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 100000), nomor_nota: nomor })).kode).toBe("OK");
    }
    const dok = "hashtext($1 || ':' || $2 || ':' || $3)";
    expect(await urut(7104, dok, [SUP.non, "pembelian", x.toLowerCase()])).toBe(1);
    await k.query("SELECT _kunci_dokumen_supplier($1, 'pembelian', $2)", [SUP.non, x.toLowerCase()]); // the same key: the same row
    expect(await urut(7104, dok, [SUP.non, "pembelian", x.toLowerCase()])).toBe(2);
    await k.query("SELECT _kunci_dokumen_supplier($1, 'ongkir', $2)", [SUP.non, x.toLowerCase()]); // another kind: another row
    expect(await hitungBaris(k, "kunci_urut", "kelas = 7104")).toBe(n + 3);
  });
});

describe("_kunci_urut and pos.rutin, and who may touch the table", () => {
  const rutinKini = async () => (await satu("SELECT coalesce(current_setting('pos.rutin', true), '') AS r")).r;
  it("outside a routine it works and leaves pos.rutin empty, so the next direct write is refused; inside one the routine's name stays", async () => {
    await k.query("BEGIN");
    await k.query("SELECT _kunci_urut(7102, 11), _kunci_urut(7102, 11)");
    expect(await rutinKini()).toBe("");
    expect(await galatDari(k, "UPDATE kunci_urut SET urut = urut + 1 WHERE kelas = 7102 AND kunci = 11")).toBe("PT422:TULIS_LANGSUNG_DITOLAK: kunci_urut");
    await k.query("ROLLBACK");
    await rutin(k, async () => {
      await k.query("SELECT _kunci_urut(7102, 11)");
      expect(await rutinKini()).toBe("uji");
      await k.query("SELECT _kunci_urut(7102, 11)");
    });
    expect(await rutinKini()).toBe("");
    expect(await urut(7102, "11")).toBe(2);
  });
  it.each([
    ["INSERT", "INSERT INTO kunci_urut VALUES (7102, 12, 1)", "PT422:TULIS_LANGSUNG_DITOLAK: kunci_urut"],
    ["UPDATE", "UPDATE kunci_urut SET urut = 1", "PT422:TULIS_LANGSUNG_DITOLAK: kunci_urut"],
    ["DELETE", "DELETE FROM kunci_urut", "PT422:HAPUS_DITOLAK: kunci_urut"],
  ])("a direct %s is refused by the guard, for the owner and for the writer", async (_n, sql, harap) => {
    expect(await galatDari(k, sql)).toBe(harap);
    expect(await galatDari(penulis, sql)).toBe(harap);
  });
  it("TRUNCATE is refused; so are another lock class and a count below 1, inside a routine too", async () => {
    expect(await galatDari(k, "TRUNCATE kunci_urut")).toBe("PT422:TRUNCATE_DITOLAK: kunci_urut");
    expect(await galatDari(penulis, "TRUNCATE kunci_urut")).toMatch(/^42501:/);
    expect(await galatDari(k, "SELECT _kunci_urut(7101, 0)")).toMatch(/^23514:/);
    await expect(rutin(k, () => k.query("UPDATE kunci_urut SET urut = 0"))).rejects.toMatchObject({ code: "23514" });
  });
  it("the writer role may execute neither _kunci_urut nor the three lock helpers (42501)", async () => {
    for (const f of ["_kunci_urut(7102, 1)", `_kunci_toko('${CV}')`, "_kunci_supplier()", `_kunci_dokumen_supplier('${CV}', 'ongkir', 'x')`]) {
      expect(await galatDari(penulis, `SELECT ${f}`), f).toMatch(/^42501:/);
    }
  });
});
