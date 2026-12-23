// pesan_kode() (0010_dasar.sql) ≡ PESAN_KODE (packages/kontrak/src/kode.ts) ≡ the Appendix A tables of the
// spec (spec 1.6 "A db test compares the two", Appendix A). rev 3.4: QTY_PECAHAN_TIDAK_VALID and the warning
// PECAHAN_KOSONG_TETAP added, NAMA_TOQOO_GANDA removed.
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PESAN_KODE, pesanKode } from "../../packages/kontrak/src/index.ts";
import { AKAR } from "../../tools/lib/koneksi.mjs";
import { type DbUji, siapkanDbUji } from "./hitung-bantu.ts";

/** The code rows of Appendix A (both tables), struck-out rows left out: code -> message. */
function lampiranA(): Map<string, string> {
  const spec = fs.readFileSync(path.join(AKAR, "docs", "spec", "phase1-spec.md"), "utf8");
  const a = spec.slice(spec.indexOf("## Appendix A."), spec.indexOf("## Appendix B."));
  return new Map([...a.matchAll(/^\| `([A-Z][A-Z0-9_]*)`[^|]*\| (.*?) \|$/gm)].map((m) => [m[1], m[2]]));
}

/** The VALUES list of pesan_kode() in 0010_dasar.sql, in file order. */
function daftarSql(): [string, string][] {
  const sql = fs.readFileSync(path.join(AKAR, "db", "migrations", "0010_dasar.sql"), "utf8");
  const badan = /FUNCTION\s+pesan_kode\s*\([\s\S]*?\$\$([\s\S]*?)\$\$/i.exec(sql)![1];
  return [...badan.matchAll(/\(\s*'([A-Z][A-Z0-9_]*)'\s*,\s*'((?:[^']|'')*)'\s*\)/g)].map((m) => [m[1], m[2].replaceAll("''", "'")]);
}

let db: DbUji;
beforeAll(async () => {
  db = await siapkanDbUji("kode");
});
afterAll(async () => {
  await db?.tutup();
});

describe("pesan_kode() ≡ PESAN_KODE ≡ Appendix A", () => {
  it("PESAN_KODE lists the same codes as pesan_kode(), in the same order, with the same messages", () => {
    expect(Object.entries(PESAN_KODE)).toEqual(daftarSql());
  });
  it("Appendix A (230 codes + 5 guard codes; rev 3.28 KEMBARAN_TIDAK_VALID, rev 3.31 KEMBARAN_MASIH_ADA, rev 3.45 the 7 loan and asset codes, rev 3.47 NPWP_SUPPLIER_TIDAK_DIPERBARUI, rev 3.48 FAKTUR_SUDAH_DIGANTI, rev 3.49 SALDO_KAS_KURANG, BIAYA_TIDAK_DITEMUKAN, BIAYA_SUDAH_DIBATALKAN, SALDO_LACI_KURANG, rev 3.50 the 5 PO codes, rev 3.51 the 6 payroll codes, rev 3.52 the 4 project codes and KOMISI_BERUBAH, rev 3.53 the 5 commission payment codes, rev 3.54 KOMISI_BADAN_DITAHAN, KOMISI_SALDO_BERUBAH and the warning KOMISI_LEBIH_BAYAR, rev 3.56 PELANGGAN_MASIH_BERUTANG and ISI_SATUAN_BERUBAH) is exactly PESAN_KODE", () => {
    const a = lampiranA();
    expect(a.size).toBe(235);
    expect(Object.fromEntries(a)).toEqual({ ...PESAN_KODE });
  });
  it("the database answers every PESAN_KODE message, and NULL for an unknown code", async () => {
    const kode = Object.keys(PESAN_KODE);
    const { rows } = await db.klien.query("SELECT k, pesan_kode(k) AS p FROM unnest($1::text[]) AS k", [kode]);
    expect(Object.fromEntries(rows.map((r: { k: string; p: string }) => [r.k, r.p]))).toEqual({ ...PESAN_KODE });
    expect((await db.klien.query("SELECT pesan_kode('NAMA_TOQOO_GANDA') AS p")).rows[0].p).toBeNull();
  });
  it("rev 3.4: the new code and warning are in, the Toqoo customer-name code is out", () => {
    expect(PESAN_KODE.QTY_PECAHAN_TIDAK_VALID).toBe("Pecahan paling kecil 0,1 (satu angka di belakang koma)");
    expect(PESAN_KODE.PECAHAN_KOSONG_TETAP).toBe("Barang meter: kolom Boleh dijual pecahan kosong, tetap Tidak; isi Ya untuk mengubah");
    expect(Object.hasOwn(PESAN_KODE, "NAMA_TOQOO_GANDA")).toBe(false);
    expect(pesanKode("NAMA_TOQOO_GANDA")).toBe("Terjadi kesalahan (NAMA_TOQOO_GANDA)");
    expect(pesanKode("QTY_HARUS_BULAT")).toBe("Jumlah harus bilangan bulat");
  });
});
