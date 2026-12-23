// [rev 3.56] setor_bank never takes the drawer below 0 (as pindah_uang out of 'laci', decision 350): SALDO_LACI_KURANG {saldo, jumlah}
// when the expected drawer of today's session holds less than the amount; exactly 0 left is allowed. Invented figures.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, SENIOR, SJ, TOKO2, aksi, aksiOk, isiUji } from "./isi-uji.ts";
import { isiStok, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
let k2: pg.Client;
const wib = (jam: string, hari = "2027-01-05") => ({ waktu: new Date(`${hari}T${jam}:00+07:00`).toISOString() });
const buka = async (toko: string, modal_awal: number, o: { waktu: string }, uid = KASIR) =>
  (await aksiOk(k, uid, toko, "buka_sesi_kas", { versi: 1, modal_awal }, o)).data.sesi_kas.id as string;
const laci = async (sesi: string) => Number((await k.query("SELECT _uang_seharusnya_sesi($1) AS j", [sesi])).rows[0].j);
const rekening = async (toko: string) =>
  Number((await k.query("SELECT coalesce(sum(jumlah), 0) AS j FROM mutasi_uang WHERE toko_id = $1 AND tempat = 'rekening'", [toko])).rows[0].j);
const barisSetor = async () => Number((await k.query("SELECT count(*) AS n FROM mutasi_uang WHERE jenis = 'setor_bank'")).rows[0].n);

beforeAll(async () => {
  db = await isiUji("setor_bank");
  k = db.klien;
  k2 = await db.bukaLagi();
  await isiStok(k, CV, BRG.trip, "10", 80000);
}, 120_000);
afterAll(async () => {
  await db?.tutup();
});

describe("setor_bank and the drawer's money", () => {
  let sesi = "";
  it("drawer 500,000: 500,001 and two zeros too many are refused and write nothing, for a kasir and for the pemilik", async () => {
    sesi = await buka(CV, 500_000, wib("08:00"));
    for (const [uid, jumlah] of [[KASIR, 500_001], [KASIR, 50_000_000], [PEMILIK, 500_001]] as const) {
      expect(await aksi(k, uid, CV, "setor_bank", { versi: 1, jumlah }, wib("09:00")))
        .toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: 500_000, jumlah } });
    }
    expect([await laci(sesi), await rekening(CV), await barisSetor()]).toEqual([500_000, 0, 0]);
  });

  it("500,000 is accepted: 0 left in the drawer, 500,000 on the account; one rupiah more is refused", async () => {
    await aksiOk(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 500_000 }, wib("09:10"));
    expect([await laci(sesi), await rekening(CV), await barisSetor()]).toEqual([0, 500_000, 2]);
    expect(await aksi(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 1 }, wib("09:11")))
      .toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: 0, jumlah: 1 } });
  });

  it("the day's cash sale counts; the other store's full drawer does not", async () => {
    const lain = await buka(TOKO2, 9_000_000, wib("08:00"), PEMILIK);
    const n = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }] }, wib("10:00"));
    expect(n.ok, JSON.stringify(n)).toBe(true);
    const total = n.data.nota.total as number;
    expect(await laci(sesi)).toBe(total);
    expect(await aksi(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: total + 1 }, wib("10:01")))
      .toMatchObject({ ok: false, kode: "SALDO_LACI_KURANG", rincian: { saldo: total, jumlah: total + 1 } });
    await aksiOk(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: total }, wib("10:02"));
    expect([await laci(sesi), await laci(lain), await rekening(TOKO2)]).toEqual([0, 9_000_000, 0]);
  });

  it("two deposits at the same moment cannot take more than the drawer holds together", async () => {
    const s = await buka(CV, 500_000, wib("08:00", "2027-01-06"));   // closes the session of the 5th on its own
    const j = await Promise.all([
      aksi(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 300_000 }, wib("09:00", "2027-01-06")),
      aksi(k2, SENIOR, CV, "setor_bank", { versi: 1, jumlah: 300_000 }, wib("09:00", "2027-01-06")),
    ]);
    expect(j.filter((x) => x.ok)).toHaveLength(1);
    expect(j.find((x) => !x.ok)).toMatchObject({ kode: "SALDO_LACI_KURANG", rincian: { saldo: 200_000, jumlah: 300_000 } });
    expect(await laci(s)).toBe(200_000);
  });

  it("the session codes still come first", async () => {
    expect((await aksi(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 50_000_000 }, wib("08:00", "2027-01-07"))).kode).toBe("SESI_KAS_HARI_LALU");
  });
});
