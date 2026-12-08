// [rev 3.13] The store's brand and nota message (toko.merek_cetak, toko.pesan_nota; spec 2.3.1, decision row of
// rev 3.13): simpan_toko tidies and checks them as packages/kontrak does (zod and rapikanTeksCetak against the
// SQL), only pemilik sets them, each store keeps its own, and every nota keeps the values of the moment it was
// saved (toko_merek, toko_pesan_nota), so a reprint prints the same lines. The kwitansi carries the brand of
// its nota, or the store's own for a Piutang awal. Every name and text here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MUATAN, kwitansiUntukCetak, notaUntukCetak, rapikanTeksCetak } from "../../packages/kontrak/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SENIOR, SJ, TOKO2, W1, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { isiPiutangAwal, isiStok, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
const o1 = { waktu: W1 };
const W2 = "2027-02-03T03:00:00.000Z";
const trip = (qty: string) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty });

beforeAll(async () => {
  db = await isiUji("merek_pesan");
  k = db.klien;
  await isiStok(k, CV, BRG.trip, "100", 80000);
  await isiStok(k, TOKO2, BRG.cat, "20", 200000);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, o1);
  await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { waktu: W2 });
});
afterAll(async () => {
  await db?.tutup();
});

const toko = async (id: string) =>
  (await k.query("SELECT merek_cetak, pesan_nota FROM toko WHERE id = $1", [id])).rows[0] as { merek_cetak: string | null; pesan_nota: string | null };
const setel = (m: Record<string, unknown>, id = CV) => aksiOk(k, PEMILIK, id, "simpan_toko", { versi: 1, ...m }, o1);
const notaJson = async (id: string) => (await k.query("SELECT _nota_json($1) AS j", [id])).rows[0].j;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const jual = async (o: Record<string, unknown> = {}, uid = KASIR, id = CV, opsi = o1): Promise<any> => {
  const j = await simpanNota(k, uid, id, { baris: [id === CV ? trip("1") : { barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }],
    uang_diterima: 1_000_000, ...o }, opsi);
  if (!j.ok) throw new Error(`simpan_nota: ${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data;
};

describe("simpan_toko: merek_cetak and pesan_nota", () => {
  const P = (n: number, c = "x") => c.repeat(n);
  // [payload change, accepted?, stored merek_cetak / pesan_nota when accepted]
  const kasus: [string, Record<string, unknown>, boolean, Record<string, string | null>?][] = [
    ["a brand, trimmed", { merek_cetak: "  Contoh HPL \t" }, true, { merek_cetak: "Contoh HPL" }],
    ["a brand of exactly 30", { merek_cetak: P(30, "M") }, true, { merek_cetak: P(30, "M") }],
    ["a brand of 31", { merek_cetak: P(31, "M") }, false],
    ["a brand of 30 with spaces around it", { merek_cetak: `  ${P(30, "M")}  ` }, true, { merek_cetak: P(30, "M") }],
    ["a brand on two lines", { merek_cetak: "Contoh\nHPL" }, false],
    ["a brand with a line break at its end only", { merek_cetak: "Contoh HPL\r\n" }, true, { merek_cetak: "Contoh HPL" }],
    ["a brand as a number", { merek_cetak: 7 }, false],
    ["a brand cleared with ''", { merek_cetak: "" }, true, { merek_cetak: null }],
    ["a brand cleared with spaces", { merek_cetak: "   " }, true, { merek_cetak: null }],
    ["a brand cleared with null", { merek_cetak: null }, true, { merek_cetak: null }],
    ["a message: lines trimmed, empty lines dropped, CR LF and CR read as line breaks",
      { pesan_nota: "  Barang yang sudah dibeli  \r\n\r\n   \ttidak dapat dikembalikan\t\rPromo akhir tahun\n\n" }, true,
      { pesan_nota: "Barang yang sudah dibeli\ntidak dapat dikembalikan\nPromo akhir tahun" }],
    ["a message of 5 lines", { pesan_nota: "1\n2\n3\n4\n5" }, true, { pesan_nota: "1\n2\n3\n4\n5" }],
    ["a message of 6 lines", { pesan_nota: "1\n2\n3\n4\n5\n6" }, false],
    ["6 typed lines, one of them empty: 5 lines", { pesan_nota: "1\n2\n\n4\n5\n6" }, true, { pesan_nota: "1\n2\n4\n5\n6" }],
    ["a message of exactly 300 (line feeds counted)", { pesan_nota: `${P(149)}\n${P(150)}` }, true, { pesan_nota: `${P(149)}\n${P(150)}` }],
    ["a message of 301", { pesan_nota: `${P(150)}\n${P(150)}` }, false],
    ["a message of 301 on one line", { pesan_nota: P(301) }, false],
    ["300 after the spaces are trimmed", { pesan_nota: `   ${P(300)}   ` }, true, { pesan_nota: P(300) }],
    ["a message as a list", { pesan_nota: ["a"] }, false],
    ["a message cleared with ''", { pesan_nota: "" }, true, { pesan_nota: null }],
    ["a message of empty lines only", { pesan_nota: " \n\t\n" }, true, { pesan_nota: null }],
    ["a message cleared with null", { pesan_nota: null }, true, { pesan_nota: null }],
  ];
  it.each(kasus)("%s", async (_n, ubah, boleh, simpan) => {
    const m = { versi: 1, ...ubah };
    const j = await aksi(k, PEMILIK, CV, "simpan_toko", m, o1);
    // zod (packages/kontrak) and the database agree on every case
    expect([MUATAN.simpan_toko!.safeParse(m).success, j.ok], JSON.stringify(j.rincian)).toEqual([boleh, boleh]);
    if (boleh) {
      expect(await toko(CV)).toMatchObject(simpan!);
      expect(j.data.toko).toMatchObject(simpan!);
    } else {
      expect(j).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: Object.keys(ubah)[0] } });
    }
  });

  it("rapikanTeksCetak (kontrak) is _rapikan_teks_cetak (SQL)", async () => {
    const teks = ["", " ", "a", " a ", "a\nb", "a\r\nb", "a\rb", "a\n\n\nb", "\n a \n", "\t a\tb \t", "a ", "a \nb",
      "Pesan 😀 satu\n  dua  ", "a\r\n\r\nb\r", "x\n \n \ny"];
    const r = await k.query("SELECT x, _rapikan_teks_cetak(x) AS t FROM unnest($1::text[]) WITH ORDINALITY u(x, n) ORDER BY n", [teks]);
    expect(r.rows.map((x) => x.t)).toEqual(teks.map(rapikanTeksCetak));
  });

  it("an identical second call changes nothing; a change is audited with the whole row", async () => {
    await setel({ merek_cetak: "Contoh HPL", pesan_nota: "Satu\nDua" });
    const audit = async () => Number((await k.query("SELECT count(*) AS n FROM log_audit WHERE tabel = 'toko'")).rows[0].n);
    const n = await audit();
    await setel({ merek_cetak: " Contoh HPL ", pesan_nota: "Satu \n\nDua" });
    expect(await audit()).toBe(n);
    await setel({ pesan_nota: "Satu\nTiga" });
    const a = await k.query("SELECT sebelum, sesudah FROM log_audit WHERE tabel = 'toko' AND sesudah ->> 'pesan_nota' = $1", ["Satu\nTiga"]);
    expect(a.rows.length).toBe(1);
    expect(a.rows[0].sebelum).toMatchObject({ merek_cetak: "Contoh HPL", pesan_nota: "Satu\nDua" });
    expect(a.rows[0].sesudah).toMatchObject({ merek_cetak: "Contoh HPL", pesan_nota: "Satu\nTiga" });
  });

  it("only pemilik sets them (a senior and a kasir are refused PERAN_TIDAK_BOLEH, nothing changes)", async () => {
    const sebelum = await toko(CV);
    for (const uid of [KASIR, SENIOR]) {
      expect((await aksi(k, uid, CV, "simpan_toko", { versi: 1, merek_cetak: "Lain" }, o1)).kode).toBe("PERAN_TIDAK_BOLEH");
      expect((await aksi(k, uid, CV, "simpan_toko", { versi: 1, pesan_nota: "Lain" }, o1)).kode).toBe("PERAN_TIDAK_BOLEH");
    }
    expect(await toko(CV)).toEqual(sebelum);
  });

  it("each store keeps its own: the CV's brand and message leave store 2 empty", async () => {
    await setel({ merek_cetak: "Contoh HPL", pesan_nota: "Pesan CV" });
    expect(await toko(TOKO2)).toEqual({ merek_cetak: null, pesan_nota: null });
    await setel({ pesan_nota: "Pesan toko dua" }, TOKO2);
    expect(await toko(CV)).toEqual({ merek_cetak: "Contoh HPL", pesan_nota: "Pesan CV" });
    await setel({ pesan_nota: null }, TOKO2);
  });
});

describe("the nota keeps the brand and message of the moment it was saved", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let lama: any;
  beforeAll(async () => {
    await setel({ merek_cetak: "Contoh HPL", pesan_nota: "Barang yang sudah dibeli\ntidak dapat dikembalikan" });
    lama = (await jual()).nota;
  });

  it("the answer's nota carries them in toko, and they print: the brand on its own, the message before Terima kasih", () => {
    expect(lama.toko).toMatchObject({ merek: "Contoh HPL", pesan_nota: "Barang yang sudah dibeli\ntidak dapat dikembalikan" });
    const c = notaUntukCetak(lama);
    expect(c.merek).toBe("Contoh HPL");
    expect(c.kepala[0]).toBe("CV UJI SENTOSA");
    // the CV is PKP in the test world: the PPN line first, then the message, then Terima kasih
    expect(c.kaki).toEqual(["Harga sudah termasuk PPN", "Barang yang sudah dibeli", "tidak dapat dikembalikan", "Terima kasih"]);
  });

  it("a change after the sale leaves the old nota as it was; a new nota has the new values", async () => {
    await setel({ merek_cetak: "Contoh Baru", pesan_nota: "Promo akhir tahun" });
    const r = await k.query("SELECT toko_merek, toko_pesan_nota FROM nota WHERE id = $1", [lama.id]);
    expect(r.rows[0]).toEqual({ toko_merek: "Contoh HPL", toko_pesan_nota: "Barang yang sudah dibeli\ntidak dapat dikembalikan" });
    expect(await notaJson(lama.id)).toEqual(lama);
    const baru = (await jual()).nota;
    expect(baru.toko).toMatchObject({ merek: "Contoh Baru", pesan_nota: "Promo akhir tahun" });
    expect(notaUntukCetak(baru).kaki).toEqual(["Harga sudah termasuk PPN", "Promo akhir tahun", "Terima kasih"]);
  });

  it("cleared: a new nota has none and prints as before (no brand, no message lines)", async () => {
    await setel({ merek_cetak: null, pesan_nota: "" });
    const n = (await jual()).nota;
    expect(n.toko).toMatchObject({ merek: null, pesan_nota: null });
    const c = notaUntukCetak(n);
    expect(c.merek).toBeNull();
    expect(c.kaki).toEqual(["Harga sudah termasuk PPN", "Terima kasih"]);
    // and the first nota still has its own
    expect((await notaJson(lama.id)).toko.merek).toBe("Contoh HPL");
  });

  it("the other store's nota has neither while the CV has both", async () => {
    await setel({ merek_cetak: "Contoh HPL", pesan_nota: "Pesan CV" });
    const n = (await jual({}, PEMILIK, TOKO2, { waktu: W2 })).nota;
    expect(n.toko).toMatchObject({ merek: null, pesan_nota: null, nama_nota: "TOKO UJI DUA" });
    const c = notaUntukCetak(n);
    expect(c.merek).toBeNull();
    expect(c.kaki).toEqual(["Terima kasih"]); // store 2 is not PKP in the test world
  });
});

describe("the kwitansi carries the brand", () => {
  it("of its nota's snapshot, kept when the store's brand changes later", async () => {
    await setel({ merek_cetak: "Contoh HPL", pesan_nota: "Pesan CV" });
    const n = (await jual({ pelanggan_id: PLG1, bayar: "tempo", uang_diterima: null })).nota;
    const j = await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: n.id, metode: "tunai", jumlah: 10000,
      uang_diterima: 10000 }, o1);
    expect(j.data.kwitansi.toko).toMatchObject({ merek: "Contoh HPL", nama_nota: "CV UJI SENTOSA" });
    const c = kwitansiUntukCetak(j.data.kwitansi);
    expect(c.merek).toBe("Contoh HPL");
    expect(c.kaki).toEqual(["Terima kasih"]); // the nota message is not printed on a kwitansi
    await setel({ merek_cetak: "Contoh Baru" });
    const lagi = (await k.query("SELECT _kwitansi_json($1) AS j", [j.data.pembayaran.id])).rows[0].j;
    expect(lagi).toEqual(j.data.kwitansi);
  });

  it("of the store as it is now for a Piutang awal (no nota snapshot)", async () => {
    await setel({ merek_cetak: "Contoh HPL" });
    const awal = await isiPiutangAwal(k, CV, PLG1, 50000, "2027-01-31", "PA-MEREK-1");
    const j = await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: awal, metode: "tunai", jumlah: 10000,
      uang_diterima: 10000 }, o1);
    expect(j.data.kwitansi.toko.merek).toBe("Contoh HPL");
    await setel({ merek_cetak: null });
    expect((await k.query("SELECT _kwitansi_json($1) AS j", [j.data.pembayaran.id])).rows[0].j.toko.merek).toBeNull();
  });
});
