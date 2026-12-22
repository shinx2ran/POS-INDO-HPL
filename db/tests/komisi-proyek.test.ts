// [rev 3.52] Projects and the computed commission (spec 3.6, 4.5 simpan_proyek, 5.3 step 14, 8.3 VKomisiNota;
// decisions 383-388): the database computes the commission as the price difference against the recipient's own tier
// in the nota's store (without its PPN on the PKP CV), refuses a different amount with KOMISI_BERUBAH, checks the
// recipient and the project; simpan_proyek's rules, roles and audit; the report view. Every name here is invented.
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hitungKomisi } from "../../packages/hitung/src/index.ts";
import type { DbUji } from "./hitung-bantu.ts";
import {
  ADMIN, BRG, CV, type Jawaban, KASIR, KONSULTAN, type OpsiAksi, PEMILIK, PLG1, SENIOR, SJ, TOKO2, UMUM, W0, W1, aksi, aksiOk, isiUji, kunciBaru,
} from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { bacaView } from "./saldo-bantu.ts";

type J = Record<string, unknown>;
let db: DbUji;
let k: pg.Client;
/** 2027-02-03 10:00 WIB: both stores sell (store 2 from 2027-02-01, not PKP) */
const W2 = "2027-02-03T03:00:00.000Z";
const o1 = { waktu: W1 };
const o2 = { waktu: W2 };
let TANPA = "", MATI = "", INTERNAL = "", LAIN = "", ULANG = "";
let PRY_A = "", PRY_X = "";

const trip = (qty: string, harga?: number) =>
  ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty, ...(harga === undefined ? {} : { harga_manual: { harga } }) });
const kabel = (qty: string) => ({ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty });
const cat = (qty: string) => ({ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty });
/** pecah_ppn harga_jual on the CV (12 %, 11/12, urutan_coretax): bb(x x 120,000 / 133,200) */
const hjCv = (x: number) => hitungKomisi({ pajak: { pkp: true, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 1200, dpp_pembilang: 11,
  dpp_penyebut: 12 }, selisih_penuh: false, baris: [{ jumlah: x, qty: "1", harga_dasar: 0 }] }).komisi;
const proyek = (uid: string, p: J, opsi: OpsiAksi = o1, toko = CV) => aksi(k, uid, toko, "simpan_proyek", { versi: 1, proyek: p }, opsi);

beforeAll(async () => {
  db = await isiUji("komisi_proyek");
  k = db.klien;
  await aksiOk(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: KASIR, peran: "kasir" }, { waktu: W0 });
  await isiStok(k, CV, BRG.trip, "200", 80000);
  await isiStok(k, CV, BRG.kabel, "500", 5000);
  await isiStok(k, TOKO2, BRG.cat, "50", 150000);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, { waktu: "2027-01-05T01:00:00.000Z" });
  const p = async (kode: string, nama: string, x: J) =>
    (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode, nama, jenis: "tukang",
      orang_badan: "orang_pribadi", ...x } }, { waktu: W0 })).data.pelanggan.id as string;
  TANPA = await p("PLG-UJI-K1", "Tukang Uji Tanpa Syarat", {});
  MATI = await p("PLG-UJI-K2", "Tukang Uji Nonaktif", { aktif: false });
  INTERNAL = await p("PLG-UJI-K3", "Internal Uji", { jenis: "internal" });
  LAIN = await p("PLG-UJI-K4", "Tukang Uji Toko Dua", {});
  ULANG = await p("PLG-UJI-K5", "Tukang Uji Koreksi", {});
  // LAIN is a tukang in store 2 only; ULANG a tukang in the CV
  await aksiOk(k, PEMILIK, TOKO2, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: LAIN, tingkat_harga: "tukang",
    tempo_boleh: false, limit_tempo: 0, lama_tempo_hari: null }, { waktu: W0 });
  await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: ULANG, tingkat_harga: "tukang",
    tempo_boleh: false, limit_tempo: 0, lama_tempo_hari: null }, { waktu: W0 });
});
afterAll(async () => {
  await db?.tutup();
});

describe("simpan_proyek (4.5, decision 385)", () => {
  it("a kasir creates a project: the row, its name key, the answer and the audit row", async () => {
    const kunci = kunciBaru();
    const isi = { id: null, nama: "  Rumah Uji  Melati ", tukang_id: PLG1, pemilik_rumah: "Ibu Uji", alamat: "Jl. Uji 7", catatan: null };
    const j = await proyek(KASIR, isi, { ...o1, kunci });
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const r = j.data.proyek;
    PRY_A = r.id;
    expect(r).toMatchObject({ nama: "Rumah Uji  Melati", nama_kunci: "rumah uji melati", tukang_id: PLG1, pemilik_rumah: "Ibu Uji",
      alamat: "Jl. Uji 7", catatan: null, aktif: true, dibuat_oleh: KASIR, diubah_oleh: KASIR });
    const a = await k.query("SELECT uid, aksi, kunci, toko_id FROM log_audit WHERE tabel = 'proyek' AND rekaman_id = $1", [PRY_A]);
    expect(a.rows).toEqual([{ uid: KASIR, aksi: "simpan_proyek", kunci, toko_id: null }]);
    // the same key again: the stored answer, nothing new
    const u = await proyek(KASIR, isi, { ...o1, kunci });
    expect([u.ok, u.ulangan, u.data.proyek.id]).toEqual([true, true, PRY_A]);
    expect((await k.query("SELECT count(*)::int AS n FROM proyek")).rows[0].n).toBe(1);
  });
  it("the senior and the owner may save; the admin, the consultant and an outsider may not", async () => {
    PRY_X = (await aksiOk(k, SENIOR, CV, "simpan_proyek", { versi: 1, proyek: { id: null, nama: "Ruko Uji", tukang_id: LAIN } }, o1)).data.proyek.id;
    expect((await proyek(PEMILIK, { id: PRY_X, catatan: "Lantai dua" })).ok).toBe(true);
    // a project is shared: the store 2 envelope edits it too
    expect((await proyek(KASIR, { id: PRY_X, alamat: "Jl. Ruko Uji 3" }, o2, TOKO2)).ok).toBe(true);
    const admin = await proyek(ADMIN, { id: null, nama: "Admin Uji", tukang_id: PLG1 });
    expect([admin.kode, admin.rincian]).toEqual(["PERAN_TIDAK_BOLEH", expect.objectContaining({ peran: "admin" })]);
    expect((await proyek(KONSULTAN, { id: null, nama: "Konsultan Uji", tukang_id: PLG1 })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await k.query("SELECT count(*)::int AS n FROM proyek")).rows[0].n).toBe(2);
  });
  it("edit keeps what is not sent; deactivate; a project's tukang never changes", async () => {
    const e = await proyek(SENIOR, { id: PRY_A, nama: "Rumah Uji Melati Baru", pemilik_rumah: null });
    expect(e.data.proyek).toMatchObject({ id: PRY_A, nama: "Rumah Uji Melati Baru", nama_kunci: "rumah uji melati baru", tukang_id: PLG1,
      pemilik_rumah: null, alamat: "Jl. Uji 7", aktif: true, dibuat_oleh: KASIR, diubah_oleh: SENIOR });
    const m = await proyek(KASIR, { id: PRY_X, aktif: false });
    expect(m.data.proyek).toMatchObject({ aktif: false, catatan: "Lantai dua", alamat: "Jl. Ruko Uji 3" });
    const t = await proyek(KASIR, { id: PRY_A, tukang_id: TANPA });
    expect([t.kode, t.rincian]).toEqual(["PROYEK_TUKANG_TETAP", { proyek_id: PRY_A, tukang_id: PLG1 }]);   // the stored tukang
    // the stored tukang sent again is no change
    expect((await proyek(KASIR, { id: PRY_A, tukang_id: PLG1, catatan: "Cat ulang" })).ok).toBe(true);
    const a = await k.query("SELECT count(*)::int AS n FROM log_audit WHERE tabel = 'proyek' AND rekaman_id = $1", [PRY_A]);
    expect(a.rows[0].n).toBe(3);
  });
  it("a duplicate name of the same tukang (case and spaces folded) is PROYEK_SUDAH_ADA; another tukang may use it", async () => {
    const d = await proyek(KASIR, { id: null, nama: "rumah  UJI melati baru", tukang_id: PLG1 });
    expect([d.kode, d.rincian]).toEqual(["PROYEK_SUDAH_ADA", { proyek_id: PRY_A }]);
    const b = (await aksiOk(k, KASIR, CV, "simpan_proyek", { versi: 1, proyek: { id: null, nama: "Rumah Uji Kedua", tukang_id: PLG1 } }, o1)).data.proyek.id;
    const r = await proyek(KASIR, { id: b, nama: "RUMAH UJI MELATI BARU" });
    expect([r.kode, r.rincian]).toEqual(["PROYEK_SUDAH_ADA", { proyek_id: PRY_A }]);
    expect((await proyek(KASIR, { id: null, nama: "Rumah Uji Melati Baru", tukang_id: TANPA })).ok).toBe(true);
  });
  it("a bad tukang (unknown, Umum, inactive, internal) is PROYEK_TUKANG_TIDAK_VALID; an unknown id PROYEK_TIDAK_VALID", async () => {
    for (const t of [randomUUID(), UMUM, MATI, INTERNAL]) {
      const j = await proyek(KASIR, { id: null, nama: "Proyek Uji Salah", tukang_id: t });
      expect([j.kode, j.rincian], t).toEqual(["PROYEK_TUKANG_TIDAK_VALID", { tukang_id: t }]);
    }
    const x = randomUUID();
    const j = await proyek(KASIR, { id: x, nama: "Tidak Ada" });
    expect([j.kode, j.rincian]).toEqual(["PROYEK_TIDAK_VALID", { proyek_id: x }]);
  });
  it("payload checks: a name is needed to create, and the length limits", async () => {
    expect((await proyek(KASIR, { id: null, tukang_id: PLG1 })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await proyek(KASIR, { id: null, nama: "  ", tukang_id: PLG1 })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await proyek(KASIR, { id: null, nama: "Uji", tukang_id: null })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await proyek(KASIR, { id: null, nama: "x".repeat(81), tukang_id: PLG1 })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await proyek(KASIR, { id: PRY_A, alamat: "x".repeat(201) })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await proyek(KASIR, { id: PRY_A, pemilik_rumah: "x".repeat(81) })).kode).toBe("MUATAN_TIDAK_VALID");
    expect((await proyek(KASIR, { id: PRY_A, catatan: "x".repeat(201) })).kode).toBe("MUATAN_TIDAK_VALID");
  });
});

const komisi = (n: NotaUji, penerima: string, jumlah: number, opsi: OpsiAksi = o1, toko = CV) =>
  simpanNota(k, KASIR, toko, { ...n, komisi: { penerima_id: penerima, jumlah } }, opsi);
const berubah = (j: Jawaban) => [j.kode, j.rincian];

describe("simpan_nota step 14: the computed commission (decisions 383, 384, 388)", () => {
  it("worked example: buyer Umum at Standar 120,000, PLG1 (tier tukang 115,000) earns bb(5,000 x 120,000 / 133,200) = 4,505", async () => {
    expect(hjCv(5000)).toBe(4505);
    const j = await komisi({ baris: [trip("1")] }, PLG1, 4505);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ komisi: { penerima_id: PLG1, jumlah: 4505 }, proyek_id: null, total: 120000 });
    const r = await k.query("SELECT komisi_penerima_id, komisi_jumlah::int, proyek_id FROM nota WHERE id = $1", [j.data.nota.id]);
    expect(r.rows[0]).toEqual({ komisi_penerima_id: PLG1, komisi_jumlah: 4505, proyek_id: null });
  });
  it("PLG1 has terima_komisi false: no longer required", async () => {
    expect((await k.query("SELECT terima_komisi FROM pelanggan WHERE id = $1", [PLG1])).rows[0].terima_komisi).toBe(false);
  });
  it("a wrong amount is KOMISI_BERUBAH {komisi, selisih} with the computed figure; nothing written", async () => {
    const n = (await k.query("SELECT count(*)::int AS n FROM nota")).rows[0].n;
    expect(berubah(await komisi({ baris: [trip("1")] }, PLG1, 5000))).toEqual(["KOMISI_BERUBAH", { komisi: 4505, selisih: 5000 }]);
    expect(berubah(await komisi({ baris: [trip("1")] }, PLG1, 4504))).toEqual(["KOMISI_BERUBAH", { komisi: 4505, selisih: 5000 }]);
    expect((await k.query("SELECT count(*)::int AS n FROM nota")).rows[0].n).toBe(n);
  });
  it("a recipient without a terms row is at Standar: he earns only from a manual price above Standar", async () => {
    expect(berubah(await komisi({ baris: [trip("1")] }, TANPA, 1))).toEqual(["KOMISI_BERUBAH", { komisi: 0, selisih: 0 }]);
    const j = await komisi({ baris: [trip("1", 125000)] }, TANPA, 4505);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota.komisi).toEqual({ penerima_id: TANPA, jumlah: 4505 });
  });
  it("a manual price below the recipient's price reduces it (the lines net): +5,000 − 2,000 = 3,000 -> 2,703", async () => {
    expect(hjCv(3000)).toBe(2703);
    expect(berubah(await komisi({ baris: [trip("1"), trip("1", 113000)] }, PLG1, 4505))).toEqual(["KOMISI_BERUBAH", { komisi: 2703, selisih: 3000 }]);
    expect((await komisi({ baris: [trip("1"), trip("1", 113000)] }, PLG1, 2703)).ok).toBe(true);
  });
  it("a nota discount reduces it: 2 sheets, selisih 10,000 -> 9,009; with a 4,000 discount 6,000 -> 5,405", async () => {
    expect([hjCv(10000), hjCv(6000)]).toEqual([9009, 5405]);
    expect(berubah(await komisi({ baris: [trip("2")] }, PLG1, 1))).toEqual(["KOMISI_BERUBAH", { komisi: 9009, selisih: 10000 }]);
    const d = { baris: [trip("2")], diskon_nota: { jumlah: 4000, persetujuan_id: null } };
    expect(berubah(await komisi(d, PLG1, 9009))).toEqual(["KOMISI_BERUBAH", { komisi: 5405, selisih: 6000 }]);
    expect((await komisi(d, PLG1, 5405)).ok).toBe(true);
  });
  it("ongkir never counts", async () => {
    const j = await komisi({ baris: [trip("1")], ongkir: 50000 }, PLG1, 4505);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ ongkir: 50000, total: 170000, komisi: { penerima_id: PLG1, jumlah: 4505 } });
  });
  it("a fractional quantity and two items: 2.5 m kabel at 9,000 against 8,500 plus 1 sheet: 1,250 + 5,000 -> 5,631", async () => {
    expect(hjCv(6250)).toBe(5631);
    expect(berubah(await komisi({ baris: [kabel("2.5"), trip("1")] }, PLG1, 1))).toEqual(["KOMISI_BERUBAH", { komisi: 5631, selisih: 6250 }]);
  });
  it("a computed 0 with a commission sent is KOMISI_BERUBAH {0, ...}: the buyer at the recipient's own tier", async () => {
    expect(berubah(await komisi({ pelanggan_id: PLG1, baris: [trip("1")] }, PLG1, 4505))).toEqual(["KOMISI_BERUBAH", { komisi: 0, selisih: 0 }]);
    expect(berubah(await komisi({ baris: [trip("1", 110000)] }, PLG1, 1))).toEqual(["KOMISI_BERUBAH", { komisi: 0, selisih: -5000 }]);
  });
  // [rev 3.53] (decision 398) The device names the recipient even when its own figure is 0, so the database always
  // computes: a device that is behind (a stale price list, a recipient tier it could not read) cannot lose a commission.
  it("jumlah 0 with a recipient: the database still computes; a real difference is KOMISI_BERUBAH, none saves without commission", async () => {
    expect(berubah(await komisi({ baris: [trip("1")] }, PLG1, 0))).toEqual(["KOMISI_BERUBAH", { komisi: 4505, selisih: 5000 }]);
    const j = await komisi({ pelanggan_id: PLG1, baris: [trip("1")] }, PLG1, 0);   // the buyer at the recipient's own tier
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ komisi: null, total: 115000 });
    const r = await k.query("SELECT komisi_penerima_id, komisi_jumlah FROM nota WHERE id = $1", [j.data.nota.id]);
    expect(r.rows[0]).toEqual({ komisi_penerima_id: null, komisi_jumlah: null });
    // the recipient rules hold for jumlah 0 too
    expect((await komisi({ baris: [trip("1")] }, UMUM, 0)).kode).toBe("KOMISI_PENERIMA_TIDAK_VALID");
  });
  it("Umum, an inactive, an internal and an unknown recipient are KOMISI_PENERIMA_TIDAK_VALID", async () => {
    for (const p of [UMUM, MATI, INTERNAL, randomUUID()]) {
      const j = await komisi({ baris: [trip("1")] }, p, 4505);
      expect([j.kode, j.rincian], p).toEqual(["KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: p }]);
    }
  });
  it("the recipient's tier in the OTHER store is ignored", async () => {
    // LAIN is a tukang in store 2 only: on the CV he is at Standar
    expect(berubah(await komisi({ baris: [trip("1")] }, LAIN, 4505))).toEqual(["KOMISI_BERUBAH", { komisi: 0, selisih: 0 }]);
    // PLG1 is a tukang on the CV only: on store 2 (not PKP) he is at Standar; LAIN earns 250,000 − 240,000 in full
    await aksiOk(k, KASIR, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 100000 }, { waktu: "2027-02-03T01:00:00.000Z" });
    expect(berubah(await komisi({ baris: [cat("1")] }, PLG1, 1, o2, TOKO2))).toEqual(["KOMISI_BERUBAH", { komisi: 0, selisih: 0 }]);
    const j = await komisi({ baris: [cat("1")] }, LAIN, 10000, o2, TOKO2);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ toko_id: TOKO2, komisi: { penerima_id: LAIN, jumlah: 10000 } });
  });
  it("a replay of the same key returns the stored answer", async () => {
    const kunci = kunciBaru();
    const j = await komisi({ baris: [trip("1")] }, PLG1, 4505, { ...o1, kunci });
    expect(j.ok).toBe(true);
    const u = await aksi(k, KASIR, CV, "simpan_nota", muatanNota({ baris: [trip("1")], komisi: { penerima_id: PLG1, jumlah: 4505 } }, 120000), { ...o1, kunci });
    expect([u.ok, u.ulangan, u.data.nota]).toEqual([true, true, j.data.nota]);
  });
});

describe("simpan_nota step 14: the project (decision 385)", () => {
  it("a project nota without a commission is saved; the project is stored and answered", async () => {
    const j = await simpanNota(k, KASIR, CV, { baris: [trip("1")], proyek_id: PRY_A }, o1);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    expect(j.data.nota).toMatchObject({ proyek_id: PRY_A, komisi: null });
    expect((await k.query("SELECT proyek_id FROM nota WHERE id = $1", [j.data.nota.id])).rows[0].proyek_id).toBe(PRY_A);
  });
  it("a project and its tukang's commission; an inactive project is accepted", async () => {
    const j = await komisi({ baris: [trip("1")], proyek_id: PRY_A }, PLG1, 4505);
    expect(j.data.nota).toMatchObject({ proyek_id: PRY_A, komisi: { penerima_id: PLG1, jumlah: 4505 } });
    const x = await simpanNota(k, KASIR, CV, { baris: [trip("1")], proyek_id: PRY_X }, o1);   // PRY_X is inactive
    expect(x.ok, JSON.stringify(x)).toBe(true);
  });
  it("a recipient other than the project's tukang is KOMISI_PENERIMA_TIDAK_VALID", async () => {
    const j = await komisi({ baris: [trip("1", 125000)], proyek_id: PRY_A }, TANPA, 4505);
    expect([j.kode, j.rincian]).toEqual(["KOMISI_PENERIMA_TIDAK_VALID", { penerima_id: TANPA }]);
  });
  it("an unknown project is PROYEK_TIDAK_VALID {proyek_id}; a malformed one MUATAN_TIDAK_VALID", async () => {
    const x = randomUUID();
    const j = await simpanNota(k, KASIR, CV, { baris: [trip("1")], proyek_id: x }, o1);
    expect([j.kode, j.rincian]).toEqual(["PROYEK_TIDAK_VALID", { proyek_id: x }]);
    expect((await simpanNota(k, KASIR, CV, { baris: [trip("1")], proyek_id: "bukan-uuid" }, o1)).kode).toBe("MUATAN_TIDAK_VALID");
  });
});

describe("koreksi_nota and simpan_keranjang compute the commission again", () => {
  const setujui = async (jenis: string, notaId: string, rincian: J = {}) => {
    const m = await aksiOk(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: notaId, alasan: "Uji komisi", rincian }, o1);
    const id = m.data.permintaan_persetujuan.id as string;
    await aksiOk(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o1);
    return id;
  };
  const pengganti = (n: NotaUji): J => {
    const { versi: _v, pembayaran: _p, ...p } = muatanNota(n, 120000);
    return p;
  };
  let LAMA = "";
  it("a Koreksi replacement is checked against the recipient's tier now: ULANG went tukang -> langganan", async () => {
    const j = await komisi({ baris: [trip("1")], proyek_id: null, bayar: "transfer" }, ULANG, 4505);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    LAMA = j.data.nota.id;
    await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: ULANG, tingkat_harga: "langganan",
      tempo_boleh: false, limit_tempo: 0, lama_tempo_hari: null }, o1);
    const pid = await setujui("koreksi", LAMA, { pengganti: { total_tampil: 120000 } });
    const kirim = (jumlah: number) => aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: LAMA, alasan: "Salah komisi uji", persetujuan_id: pid,
      pengganti: pengganti({ baris: [trip("1")], komisi: { penerima_id: ULANG, jumlah } }), selisih: null }, o1);
    // 120,000 − 112,000 = 8,000 -> bb(8,000 x 120,000 / 133,200) = 7,207
    expect(berubah(await kirim(4505))).toEqual(["KOMISI_BERUBAH", { komisi: 7207, selisih: 8000 }]);
    const ok = await kirim(7207);
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
    const baru = await k.query("SELECT komisi_jumlah::int, komisi_penerima_id FROM nota WHERE mengganti_nota_id = $1", [LAMA]);
    expect(baru.rows).toEqual([{ komisi_jumlah: 7207, komisi_penerima_id: ULANG }]);
  });
  it("a two-store cart: each part carries its own project and commission", async () => {
    const bagian = (toko: string, n: NotaUji, total: number) => {
      const { versi: _v, ...isi } = muatanNota({ ...n, bayar: "transfer" }, total);
      return { toko_id: toko, ...isi };
    };
    const m = { versi: 1, keranjang_id: randomUUID(), bagian: [
      bagian(CV, { baris: [trip("1")], proyek_id: PRY_A, komisi: { penerima_id: PLG1, jumlah: 4505 } }, 120000),
      bagian(TOKO2, { baris: [cat("1")], proyek_id: PRY_X, komisi: { penerima_id: LAIN, jumlah: 10000 } }, 250000),
    ] };
    const j = await aksi(k, KASIR, CV, "simpan_keranjang", m, o2);
    expect(j.ok, JSON.stringify(j)).toBe(true);
    const [a, b] = j.data.nota;
    expect([a.toko_id, a.proyek_id, a.komisi, b.toko_id, b.proyek_id, b.komisi]).toEqual([
      CV, PRY_A, { penerima_id: PLG1, jumlah: 4505 }, TOKO2, PRY_X, { penerima_id: LAIN, jumlah: 10000 }]);
    // a wrong amount in one part refuses the whole cart, naming the part's store
    const salah = { ...m, keranjang_id: randomUUID(), bagian: [m.bagian[0], { ...m.bagian[1], komisi: { penerima_id: LAIN, jumlah: 9999 } }] };
    const r = await aksi(k, KASIR, CV, "simpan_keranjang", salah, o2);
    expect(r.kode).toBe("KOMISI_BERUBAH");
    expect(r.rincian).toMatchObject({ komisi: 10000, selisih: 10000, toko_id: TOKO2 });
  });

  it("VKomisiNota lists commission and project notas with their status; a cancel shows 'dibatalkan', a Koreksi 'diganti'", async () => {
    const j = await komisi({ baris: [trip("1")], proyek_id: PRY_A, bayar: "transfer" }, PLG1, 4505);
    const id = j.data.nota.id as string;
    const v = await bacaView(k, "VKomisiNota", "v.nota_id = $1", [id]);
    expect(v).toEqual([expect.objectContaining({ toko_id: CV, nota_id: id, nomor: j.data.nota.nomor, status: "aktif", pelanggan_id: UMUM,
      pembeli_nama: "Umum", proyek_id: PRY_A, proyek_nama: "Rumah Uji Melati Baru", penerima_id: PLG1, penerima_nama: "Bengkel Uji Makmur",
      kasir_uid: KASIR, kasir_nama: "Kasir Uji" })]);
    expect([Number(v[0]!.total), Number(v[0]!.komisi_jumlah)]).toEqual([120000, 4505]);
    const pid = await setujui("batalkan", id);
    const b = await aksi(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: id, alasan: "Batal uji", persetujuan_id: pid,
      pengembalian: { metode: "transfer", referensi: "RFD-UJI-K1" } }, o1);
    expect(b.ok, JSON.stringify(b)).toBe(true);
    expect((await bacaView(k, "VKomisiNota", "v.nota_id = $1", [id]))[0]!.status).toBe("dibatalkan");
    expect((await bacaView(k, "VKomisiNota", "v.nota_id = $1", [LAMA]))[0]!.status).toBe("diganti");
    // a nota with neither is not listed
    const polos = await simpanNota(k, KASIR, CV, { baris: [trip("1")] }, o1);
    expect(await bacaView(k, "VKomisiNota", "v.nota_id = $1", [polos.data.nota.id])).toEqual([]);
  });
  it("VProyek lists every project once per store, with its tukang", async () => {
    const v = await bacaView(k, "VProyek", "v.proyek_id = $1 ORDER BY v.toko_id", [PRY_A]);
    expect(v.map((r) => [r.toko_id, r.nama, r.tukang_id, r.tukang_nama, r.aktif])).toEqual([
      [CV, "Rumah Uji Melati Baru", PLG1, "Bengkel Uji Makmur", true], [TOKO2, "Rumah Uji Melati Baru", PLG1, "Bengkel Uji Makmur", true]]);
  });
});

describe("komisi_selisih_penuh (decision 387)", () => {
  it("a settings row with it on: the whole difference, PPN included", async () => {
    const t = await aksi(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-03-01", pkp: true, komisi_selisih_penuh: true }, o1);
    expect(t.ok, JSON.stringify(t)).toBe(true);
    const w = { waktu: "2027-03-02T03:00:00.000Z" };
    const j = await komisi({ baris: [trip("1")], bayar: "transfer" }, PLG1, 4505, w);
    expect(berubah(j)).toEqual(["KOMISI_BERUBAH", { komisi: 5000, selisih: 5000 }]);
    expect((await komisi({ baris: [trip("1")], bayar: "transfer" }, PLG1, 5000, w)).ok).toBe(true);
  });
});
