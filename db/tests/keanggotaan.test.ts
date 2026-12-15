// Membership, roles and routes (spec 4.3 _cek_pemanggil, 4.5 roles and jalur, 10.2 keanggotaan.test.ts).
// Every action of AKSI except the two jalur-H ones (their caller check is _cek_tautan, 4.9).
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AKSI, JALUR_AKSI, PERAN, PERAN_AKSI } from "../../packages/kontrak/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { ADMIN, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, TOKO2, aksi, aksiOk, isiUji, kunciBaru } from "./isi-uji.ts";

let db: DbUji;
let k: pg.Client;
beforeAll(async () => {
  db = await isiUji("keanggotaan");
  k = db.klien;
});
afterAll(async () => {
  await db?.tutup();
});

const BUKAN_H = AKSI.filter((a) => !JALUR_AKSI[a].includes("H"));
/** 4.6 Roles: P, or S when the store's pembelian_oleh_senior is true (false in the fixtures) */
const SENIOR_TOKO: readonly string[] = ["simpan_pembelian", "catat_faktur_masukan", "simpan_pembagian_ongkir", "bayar_supplier"];
/** [rev 3.47] (decisions 329, 330) the purchase actions an admin may run only where the store's admin_penuh is true (false in the fixtures) */
const ADMIN_TOKO: readonly string[] = [
  "simpan_supplier", "simpan_syarat_supplier", ...SENIOR_TOKO, "cek_faktur_masukan", // [rev 3.48] (decision 335)
  "catat_biaya", "simpan_kategori_biaya", "tandai_kategori_biaya", // [rev 3.49] (decisions 343, 346)
  "simpan_po", "batalkan_po", "tutup_po", // [rev 3.50] (decision 354)
];
const UID_PERAN: Record<(typeof PERAN)[number], string> = { pemilik: PEMILIK, kasir_senior: SENIOR, kasir: KASIR, konsultan: KONSULTAN, admin: ADMIN };
/** jalur T reaches every non-H action, so the caller check is what answers */
const lewatT = (uid: string, toko: string, nama: string, muatan: unknown = { versi: 1, rahasia: "jangan disimpan" }) =>
  aksi(k, uid, toko, nama, muatan, { jalur: "T" });

describe("the caller check, for every action", () => {
  it.each(BUKAN_H)("%s: luar gives BUKAN_ANGGOTA with a stub muatan", async (nama) => {
    const kunci = kunciBaru();
    const j = await aksi(k, LUAR, CV, nama, { versi: 1, rahasia: "jangan disimpan" }, { jalur: "T", kunci });
    expect(j).toMatchObject({ ok: false, kode: "BUKAN_ANGGOTA", rincian: { toko_id: CV } });
    const r = await k.query("SELECT p.muatan, g.muatan AS mg FROM permintaan_aksi p JOIN daftar_galat g ON g.id = p.ref_galat WHERE p.kunci = $1", [kunci]);
    expect(Object.keys(r.rows[0].muatan).sort()).toEqual(["dibuang", "sha256", "ukuran"]);
    expect(r.rows[0].mg).toEqual(r.rows[0].muatan);
  });
  it.each(BUKAN_H)("%s: a CV member on TOKO2 gives BUKAN_ANGGOTA", async (nama) => {
    expect((await lewatT(KASIR, TOKO2, nama)).kode).toBe("BUKAN_ANGGOTA");
  });
  it.each(BUKAN_H.flatMap((a) => PERAN.filter((p) => !PERAN_AKSI[a].includes(p)).map((p) => [a, p] as const)))(
    "%s: role %s gives PERAN_TIDAK_BOLEH {toko_id, peran, aksi}", async (nama, peran) => {
      const j = await lewatT(UID_PERAN[peran], CV, nama);
      expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { toko_id: CV, peran, aksi: nama } });
    });
  it.each(BUKAN_H.flatMap((a) => PERAN_AKSI[a].map((p) => [a, p] as const)))("%s: role %s passes the caller check", async (nama, peran) => {
    const j = await lewatT(UID_PERAN[peran], CV, nama);
    // [rev 3.8] 4.6 Roles: the four purchase bodies refuse a senior after the caller check while the store's
    // pembelian_oleh_senior is false, naming the column; that is not the caller check answering
    if (peran === "kasir_senior" && SENIOR_TOKO.includes(nama)) {
      expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "pembelian_oleh_senior" } });
      return;
    }
    if (peran === "admin" && ADMIN_TOKO.includes(nama)) {
      expect(j).toMatchObject({ ok: false, kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "admin_penuh" } });
      return;
    }
    expect(["BUKAN_ANGGOTA", "PERAN_TIDAK_BOLEH", "PENGGUNA_TIDAK_DIKENAL", "TOKO_TIDAK_DIKENAL"]).not.toContain(j.kode);
  });
});

describe("inactive memberships, users and stores", () => {
  it("an inactive membership gives BUKAN_ANGGOTA, an inactive user PENGGUNA_TIDAK_DIKENAL", async () => {
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: KONSULTAN, aktif: false });
    for (const nama of BUKAN_H) expect((await lewatT(KONSULTAN, CV, nama)).kode).toBe("BUKAN_ANGGOTA");
    await aksiOk(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: KONSULTAN, aktif: true });
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: SENIOR, aktif: false }, { jalur: "T" });
    for (const nama of BUKAN_H) expect((await lewatT(SENIOR, CV, nama)).kode).toBe("PENGGUNA_TIDAK_DIKENAL");
    await aksiOk(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: SENIOR, aktif: true }, { jalur: "T" });
    expect((await lewatT(SENIOR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 })).ok).toBe(true);
  });
  it("an unknown user, a tautan: uid and an empty uid give PENGGUNA_TIDAK_DIKENAL; an unknown store TOKO_TIDAK_DIKENAL", async () => {
    expect((await lewatT("uid-tidak-ada", CV, "simpan_pelanggan")).kode).toBe("PENGGUNA_TIDAK_DIKENAL");
    expect((await lewatT("tautan:00000000-0000-4000-8000-000000000999", CV, "simpan_pelanggan")).kode).toBe("PENGGUNA_TIDAK_DIKENAL");
    expect((await lewatT("", CV, "simpan_pelanggan")).kode).toBe("PENGGUNA_TIDAK_DIKENAL");
    const j = await lewatT(PEMILIK, "00000000-0000-4000-8000-00000000abcd", "simpan_pelanggan");
    expect(j).toMatchObject({ kode: "TOKO_TIDAK_DIKENAL", rincian: { toko_id: "00000000-0000-4000-8000-00000000abcd" } });
  });
});

describe("routes", () => {
  it.each([
    ["putuskan_persetujuan", ["A", "B"]], ["simpan_pengguna", ["A", "B"]], ["muat_saldo_awal", ["A", "B", "C"]],
    ["simpan_pin", ["A", "B", "C"]], ["catat_coba_pin", ["A", "B", "C"]], ["buka_tautan_hitung", ["A", "B", "C", "S"]],
    ["kirim_hitung", ["A", "B", "C", "S"]], ["buat_tautan_hitung", ["A", "B", "C", "H"]],
  ])("%s through %j gives JALUR_TIDAK_BOLEH", async (nama, jalur) => {
    for (const j of jalur as string[]) {
      const r = await k.query("SELECT _jalankan(now(), $1, $2, $3, $4::uuid, $5::uuid, '{\"versi\":1}'::jsonb) AS j",
        [j, nama, PEMILIK, CV, kunciBaru()]);
      expect([j, r.rows[0].j.kode]).toEqual([j, "JALUR_TIDAK_BOLEH"]);
    }
  });
});

describe("payload size", () => {
  it("a payload over 262,144 bytes gives MUATAN_TERLALU_BESAR with no copy kept", async () => {
    const kunci = kunciBaru();
    const j = await aksi(k, PEMILIK, CV, "simpan_toko", { versi: 1, catatan: "x".repeat(262145) }, { kunci });
    expect(j.kode).toBe("MUATAN_TERLALU_BESAR");
    const r = await k.query("SELECT p.muatan, octet_length(g.muatan::text) AS n FROM permintaan_aksi p JOIN daftar_galat g ON g.id = p.ref_galat WHERE p.kunci = $1", [kunci]);
    expect(Object.keys(r.rows[0].muatan).sort()).toEqual(["dibuang", "sha256", "ukuran"]);
    expect(r.rows[0].n).toBeLessThan(200);
  });
});
