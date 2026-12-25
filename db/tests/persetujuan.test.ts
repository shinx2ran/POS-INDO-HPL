// Approvals (spec 4.5 minta_persetujuan, putuskan_persetujuan, "Approval use", "The senior limit"; 2.3.24;
// decision 22) and held notas (tahan_nota, lanjutkan_nota_ditahan, 2.3.18). Each refusal code, the senior
// limit and the self-approval rules, expiry, one decision and one use per approval, replay, a concurrent
// decision, and the two stores apart. Every name here is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, KONSULTAN, LUAR, PEMILIK, SENIOR, SJ, TOKO2, W1, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { buatPersetujuan, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
const o1 = { waktu: W1 };
const W2 = "2027-02-03T03:00:00.000Z";
const nanti = (menit: number) => new Date(Date.parse(W1) + menit * 60_000).toISOString();
let NOTA_TUNAI = "";
let NOTA_TRANSFER = "";
let NOTA_TOKO2 = "";
const trip = (qty: string) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty });

beforeAll(async () => {
  db = await isiUji("persetujuan");
  k = db.klien;
  await isiStok(k, CV, BRG.trip, "100", 80000);
  await isiStok(k, TOKO2, BRG.cat, "20", 200000);
  await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 1000000 }, o1);
  await aksiOk(k, PEMILIK, CV, "simpan_toko", { versi: 1, transfer_aktif: true }, o1);
  NOTA_TUNAI = (await simpanNota(k, KASIR, CV, { baris: [trip("2")] }, o1)).data.nota.id;
  NOTA_TRANSFER = (await simpanNota(k, KASIR, CV, { baris: [trip("1")], bayar: "transfer" }, o1)).data.nota.id;
  await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 0 }, { waktu: W2 });
  const t2 = await simpanNota(k, PEMILIK, TOKO2, { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }] }, { waktu: W2 });
  if (!t2.ok) throw new Error(JSON.stringify(t2));
  NOTA_TOKO2 = t2.data.nota.id;
});
afterAll(async () => {
  await db?.tutup();
});

const minta = (uid: string, m: Record<string, unknown>, opsi: Record<string, unknown> = o1, toko = CV) =>
  aksi(k, uid, toko, "minta_persetujuan", { versi: 1, alasan: "Uji alasan", ...m }, opsi);
const putuskan = (uid: string, id: string, m: Record<string, unknown> = {}, opsi: Record<string, unknown> = o1, toko = CV) =>
  aksi(k, uid, toko, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir", ...m }, opsi);
const baris = async (id: string) => (await k.query("SELECT * FROM permintaan_persetujuan WHERE id = $1", [id])).rows[0];

describe("minta_persetujuan", () => {
  it("koreksi: nilai_banding is the larger of the old and new totals, nilai_selisih new total - paid; 30 minutes", async () => {
    const j = await minta(KASIR, { jenis_aksi: "koreksi", nota_id: NOTA_TUNAI, rincian: { pengganti: { total_tampil: 360000 } } });
    expect(j.data.permintaan_persetujuan).toEqual({ id: expect.any(String), jenis_aksi: "koreksi",
      kedaluwarsa_pada: "2027-01-05T03:30:00.000Z", nilai_banding: 360000, nilai_selisih: 120000 });
    const r = await baris(j.data.permintaan_persetujuan.id);
    expect(r).toMatchObject({ jenis_baris: "minta", toko_id: CV, nota_id: NOTA_TUNAI, diminta_oleh: KASIR, alasan: "Uji alasan",
      rincian: { pengganti: { total_tampil: 360000 } }, keputusan: null });
    const turun = await minta(KASIR, { jenis_aksi: "koreksi", nota_id: NOTA_TUNAI, rincian: { pengganti: { total_tampil: 120000 } } });
    expect(turun.data.permintaan_persetujuan).toMatchObject({ nilai_banding: 240000, nilai_selisih: -120000 });
  });

  it("batalkan: the nota total, minus what was paid; the cart kinds: the cart total; kas_keluar: the amount", async () => {
    expect((await minta(KASIR, { jenis_aksi: "batalkan", nota_id: NOTA_TUNAI })).data.permintaan_persetujuan)
      .toMatchObject({ nilai_banding: 240000, nilai_selisih: -240000 });
    expect((await minta(KASIR, { jenis_aksi: "diskon", rincian: { total_tampil: 500000, jumlah: 25000, kunci_perangkat: kunciBaru() } })).data.permintaan_persetujuan)
      .toMatchObject({ nilai_banding: 500000, nilai_selisih: 25000 });
    expect((await minta(KASIR, { jenis_aksi: "tempo_lewat", rincian: { total_tampil: 700000, pelanggan_id: kunciBaru(), kunci_perangkat: kunciBaru() } })).data.permintaan_persetujuan)
      .toMatchObject({ nilai_banding: 700000, nilai_selisih: null });
    expect((await minta(KASIR, { jenis_aksi: "kas_keluar", rincian: { jumlah: 800000 } })).data.permintaan_persetujuan)
      .toMatchObject({ nilai_banding: 800000 });
  });

  it("refusals: ALASAN_WAJIB, MUATAN_TIDAK_VALID, NOTA_TIDAK_DITEMUKAN (also the other store's nota), PERSETUJUAN_BELUM_DIDUKUNG", async () => {
    const n = await hitungBaris(k, "permintaan_persetujuan");
    expect(await minta(KASIR, { jenis_aksi: "batalkan", nota_id: NOTA_TUNAI, alasan: "   " })).toMatchObject({ kode: "ALASAN_WAJIB" });
    expect(await minta(KASIR, { jenis_aksi: "batalkan" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nota_id" } });
    expect(await minta(KASIR, { jenis_aksi: "koreksi", nota_id: NOTA_TUNAI }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.pengganti" } });
    expect(await minta(KASIR, { jenis_aksi: "diskon", rincian: {} }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "rincian.total_tampil" } });
    expect(await minta(KASIR, { jenis_aksi: "kas_keluar", nota_id: NOTA_TUNAI, rincian: { jumlah: 1 } }))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nota_id" } });
    expect(await minta(KASIR, { jenis_aksi: "batalkan", nota_id: NOTA_TOKO2 }))
      .toMatchObject({ kode: "NOTA_TIDAK_DITEMUKAN", rincian: { nota_id: NOTA_TOKO2 } });
    expect(await minta(KASIR, { jenis_aksi: "batalkan", nota_id: kunciBaru() })).toMatchObject({ kode: "NOTA_TIDAK_DITEMUKAN" });
    for (const jenis of ["pajak_surut"]) {
      expect(await minta(PEMILIK, { jenis_aksi: jenis, rincian: { total_tampil: 1 } }))
        .toMatchObject({ kode: "PERSETUJUAN_BELUM_DIDUKUNG", rincian: { jenis_aksi: jenis } });
    }
    expect(await minta(PEMILIK, { jenis_aksi: "bukan_jenis" })).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jenis_aksi" } });
    expect((await minta(KONSULTAN, { jenis_aksi: "batalkan", nota_id: NOTA_TUNAI })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await minta(LUAR, { jenis_aksi: "batalkan", nota_id: NOTA_TUNAI })).kode).toBe("BUKAN_ANGGOTA");
    expect(await hitungBaris(k, "permintaan_persetujuan")).toBe(n);
  });

  it("a resend with the same key replays the answer and writes one row", async () => {
    const kunci = kunciBaru();
    const m = { jenis_aksi: "batalkan", nota_id: NOTA_TRANSFER };
    const a = await minta(KASIR, m, { ...o1, kunci });
    const n = await hitungBaris(k, "permintaan_persetujuan");
    const b = await minta(KASIR, m, { ...o1, kunci });
    expect(b).toMatchObject({ ok: true, ulangan: true, data: a.data });
    expect(await hitungBaris(k, "permintaan_persetujuan")).toBe(n);
  });
});

describe("putuskan_persetujuan", () => {
  it("only on jalur S or T, only by kasir_senior or pemilik", async () => {
    // Jalur S exists only with the database's own clock, so the request is made on that clock too. (Made at W1 and
    // decided "now", this test passed only until the real 5 Jan 2027 10:30 WIB, when that request runs out.)
    const id = (await minta(KASIR, { jenis_aksi: "batalkan", nota_id: NOTA_TUNAI }, {})).data.permintaan_persetujuan.id;
    expect((await putuskan(SENIOR, id, {}, {})).kode).toBe("JALUR_TIDAK_BOLEH");
    expect((await putuskan(KASIR, id, {}, { jalur: "S" })).kode).toBe("PERAN_TIDAK_BOLEH");
    expect((await putuskan(LUAR, id, {}, { jalur: "S" })).kode).toBe("BUKAN_ANGGOTA");
    const j = await putuskan(SENIOR, id, { cara: "ponsel" }, { jalur: "S" });
    expect(j).toMatchObject({ ok: true, data: { putusan: { id: expect.any(String), permintaan_id: id, keputusan: "disetujui", sendiri: false } } });
    expect(await baris(j.data.putusan.id)).toMatchObject({ jenis_baris: "putusan", permintaan_id: id, kunci_putusan: id,
      keputusan: "disetujui", diputuskan_oleh: SENIOR, cara: "ponsel", nota_id: NOTA_TUNAI, nilai_banding: "240000" });
  });

  it("one decision per request (PERSETUJUAN_SUDAH_DIPUTUSKAN); a refusal is used as PERSETUJUAN_DITOLAK", async () => {
    const id = (await minta(KASIR, { jenis_aksi: "kas_keluar", rincian: { jumlah: 600000 } })).data.permintaan_persetujuan.id;
    expect((await putuskan(SENIOR, id, { keputusan: "ditolak", catatan: "Tidak perlu" })).ok).toBe(true);
    expect(await putuskan(PEMILIK, id)).toMatchObject({ kode: "PERSETUJUAN_SUDAH_DIPUTUSKAN",
      rincian: { keputusan: "ditolak", diputuskan_oleh: SENIOR } });
    expect(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 600000, catatan: "Uji", persetujuan_id: id }, o1))
      .toMatchObject({ kode: "PERSETUJUAN_DITOLAK", rincian: { catatan: "Tidak perlu" } });
  });

  it("an approval is used once, before it expires; a decision after expiry is PERSETUJUAN_KEDALUWARSA", async () => {
    const id = (await minta(KASIR, { jenis_aksi: "kas_keluar", rincian: { jumlah: 600000 } })).data.permintaan_persetujuan.id;
    expect(await putuskan(SENIOR, id, {}, { waktu: nanti(31) })).toMatchObject({ kode: "PERSETUJUAN_KEDALUWARSA",
      rincian: { kedaluwarsa_pada: "2027-01-05T03:30:00.000Z" } });
    expect((await putuskan(SENIOR, id, {}, { waktu: nanti(29) })).ok).toBe(true);
    const m = { versi: 1, jenis: "biaya", jumlah: 600000, catatan: "Uji", persetujuan_id: id };
    expect((await aksi(k, KASIR, CV, "catat_kas_keluar", m, { waktu: nanti(30) })).ok).toBe(true);
    expect((await aksi(k, KASIR, CV, "catat_kas_keluar", m, { waktu: nanti(30) })).kode).toBe("PERSETUJUAN_SUDAH_DIPAKAI");
    const lewat = (await minta(KASIR, { jenis_aksi: "kas_keluar", rincian: { jumlah: 600000 } })).data.permintaan_persetujuan.id;
    expect((await putuskan(SENIOR, lewat, {}, { waktu: nanti(10) })).ok).toBe(true);
    expect((await aksi(k, KASIR, CV, "catat_kas_keluar", { ...m, persetujuan_id: lewat }, { waktu: nanti(31) })).kode)
      .toBe("PERSETUJUAN_KEDALUWARSA");
  });

  it("the senior limit: a senior approves up to batas_persetujuan_senior, the owner above it; a refusal is not bound", async () => {
    const atas = (await minta(KASIR, { jenis_aksi: "diskon", rincian: { total_tampil: 3000001, jumlah: 1, kunci_perangkat: kunciBaru() } })).data.permintaan_persetujuan.id;
    expect(await putuskan(SENIOR, atas)).toMatchObject({ kode: "BATAS_PERSETUJUAN_LEWAT", rincian: { nilai_banding: 3000001, batas: 3000000 } });
    expect((await putuskan(PEMILIK, atas)).ok).toBe(true);
    const pas = (await minta(KASIR, { jenis_aksi: "diskon", rincian: { total_tampil: 3000000, jumlah: 1, kunci_perangkat: kunciBaru() } })).data.permintaan_persetujuan.id;
    expect((await putuskan(SENIOR, pas)).ok).toBe(true);
    const tolak = (await minta(KASIR, { jenis_aksi: "diskon", rincian: { total_tampil: 9000000, jumlah: 1, kunci_perangkat: kunciBaru() } })).data.permintaan_persetujuan.id;
    expect((await putuskan(SENIOR, tolak, { keputusan: "ditolak" })).ok).toBe(true);
  });

  it("tempo_lewat is approved only with a catatan (ALASAN_WAJIB); refused without one", async () => {
    const id = (await minta(KASIR, { jenis_aksi: "tempo_lewat", rincian: { total_tampil: 100000, pelanggan_id: kunciBaru(), kunci_perangkat: kunciBaru() } })).data.permintaan_persetujuan.id;
    expect(await putuskan(SENIOR, id, { catatan: "  " })).toMatchObject({ kode: "ALASAN_WAJIB", rincian: { kolom: "catatan" } });
    expect((await putuskan(SENIOR, id, { catatan: "Pelanggan lama, bayar Jumat" })).ok).toBe(true);
    const lain = (await minta(KASIR, { jenis_aksi: "tempo_lewat", rincian: { total_tampil: 100000, pelanggan_id: kunciBaru(), kunci_perangkat: kunciBaru() } })).data.permintaan_persetujuan.id;
    expect((await putuskan(SENIOR, lain, { keputusan: "ditolak" })).ok).toBe(true);
  });

  it("self-approval: sendiri true after the PIN; a senior may not approve their own Batalkan of a paid nota [rev 3.6]", async () => {
    const tunai = (await minta(SENIOR, { jenis_aksi: "batalkan", nota_id: NOTA_TUNAI })).data.permintaan_persetujuan.id;
    expect(await putuskan(SENIOR, tunai)).toMatchObject({ kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "batalkan" } });
    // [rev 3.6] paid by transfer is barred too: the refund could still be taken in tunai
    const transfer = (await minta(SENIOR, { jenis_aksi: "batalkan", nota_id: NOTA_TRANSFER })).data.permintaan_persetujuan.id;
    expect((await putuskan(SENIOR, transfer)).kode).toBe("PERSETUJUAN_SENDIRI_DILARANG");
    const koreksi = (await minta(SENIOR, { jenis_aksi: "koreksi", nota_id: NOTA_TRANSFER, rincian: { pengganti: { total_tampil: 240000 } } }))
      .data.permintaan_persetujuan.id;
    expect((await putuskan(SENIOR, koreksi)).data.putusan.sendiri).toBe(true);
    const pemilik = (await minta(PEMILIK, { jenis_aksi: "batalkan", nota_id: NOTA_TUNAI })).data.permintaan_persetujuan.id;
    expect((await putuskan(PEMILIK, pemilik)).data.putusan.sendiri).toBe(true);
    // the senior's own request decided by the owner is not a self-approval
    expect((await putuskan(PEMILIK, tunai)).data.putusan.sendiri).toBe(false);
  });

  it("a senior's own kas_keluar above the free limit is the owner's; another's is the senior's", async () => {
    const sendiri = (await minta(SENIOR, { jenis_aksi: "kas_keluar", rincian: { jumlah: 500001 } })).data.permintaan_persetujuan.id;
    expect(await putuskan(SENIOR, sendiri)).toMatchObject({ kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "kas_keluar" } });
    const kasir = (await minta(KASIR, { jenis_aksi: "kas_keluar", rincian: { jumlah: 500001 } })).data.permintaan_persetujuan.id;
    expect((await putuskan(SENIOR, kasir)).ok).toBe(true);
  });

  it("a self-approval from the phone (cara ponsel) is refused: it needs the PIN", async () => {
    const id = (await minta(PEMILIK, { jenis_aksi: "kas_keluar", rincian: { jumlah: 700000 } })).data.permintaan_persetujuan.id;
    expect(await putuskan(PEMILIK, id, { cara: "ponsel" })).toMatchObject({ kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { cara: "ponsel" } });
    expect((await putuskan(PEMILIK, id, { cara: "pin_di_kasir" })).data.putusan.sendiri).toBe(true);
  });

  it("the owner's kinds: a senior gets PERAN_TIDAK_BOLEH (purchase kinds, pajak_surut) or PERSETUJUAN_SENDIRI_DILARANG (penyesuaian_stok)", async () => {
    const pajak = await buatPersetujuan(k, "pajak_surut", { keputusan: null, waktu: W1, nilai: 0 });
    expect(await putuskan(SENIOR, pajak)).toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { jenis_aksi: "pajak_surut" } });
    const beli = await buatPersetujuan(k, "pembelian", { keputusan: null, waktu: W1, nilai: 10 });
    expect(await putuskan(SENIOR, beli, { keputusan: "ditolak" })).toMatchObject({ kode: "PERAN_TIDAK_BOLEH" });
    const stok = await buatPersetujuan(k, "penyesuaian_stok", { keputusan: null, waktu: W1, nilai: 10, diminta: KASIR });
    expect(await putuskan(SENIOR, stok)).toMatchObject({ kode: "PERSETUJUAN_SENDIRI_DILARANG", rincian: { jenis_aksi: "penyesuaian_stok" } });
    expect((await putuskan(PEMILIK, stok)).ok).toBe(true);
    expect((await putuskan(PEMILIK, pajak)).ok).toBe(true);
  });

  it("the two stores apart: a request of TOKO2 is not found under the CV, its approval is not usable there", async () => {
    const id = (await minta(PEMILIK, { jenis_aksi: "batalkan", nota_id: NOTA_TOKO2 }, { waktu: W2 }, TOKO2)).data.permintaan_persetujuan.id;
    expect(await putuskan(PEMILIK, id, {}, { waktu: W2 })).toMatchObject({ kode: "PERSETUJUAN_TIDAK_DITEMUKAN", rincian: { persetujuan_id: id } });
    expect((await putuskan(SENIOR, id, {}, { waktu: W2 }, TOKO2)).kode).toBe("BUKAN_ANGGOTA");
    expect((await putuskan(PEMILIK, id, {}, { waktu: W2 }, TOKO2)).ok).toBe(true);
    expect(await aksi(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: NOTA_TUNAI, alasan: "Uji", persetujuan_id: id,
      pengembalian: { metode: "tunai" } }, o1)).toMatchObject({ kode: "PERSETUJUAN_TIDAK_DITEMUKAN" });
  });

  it("a replay gives the same decision; two approvers at once: one decides, the other gets PERSETUJUAN_SUDAH_DIPUTUSKAN", async () => {
    const id = (await minta(KASIR, { jenis_aksi: "kas_keluar", rincian: { jumlah: 510000 } })).data.permintaan_persetujuan.id;
    const kunci = kunciBaru();
    const a = await putuskan(SENIOR, id, {}, { ...o1, kunci });
    expect(await putuskan(SENIOR, id, {}, { ...o1, kunci })).toMatchObject({ ok: true, ulangan: true, data: a.data });
    const id2 = (await minta(KASIR, { jenis_aksi: "kas_keluar", rincian: { jumlah: 520000 } })).data.permintaan_persetujuan.id;
    const k2 = await db.bukaLagi();
    try {
      const [x, y] = await Promise.all([
        aksi(k, SENIOR, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id2, keputusan: "disetujui", cara: "ponsel" }, o1),
        aksi(k2, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: id2, keputusan: "ditolak", cara: "ponsel" }, o1)]);
      expect([x.kode, y.kode].sort()).toEqual(["OK", "PERSETUJUAN_SUDAH_DIPUTUSKAN"]);
      expect(await hitungBaris(k, "permintaan_persetujuan", "kunci_putusan = $1", [id2])).toBe(1);
    } finally {
      await k2.end();
    }
  });
});

describe("tahan_nota and lanjutkan_nota_ditahan", () => {
  const keranjang = () => muatanNota({ baris: [trip("3")] }, 360000);
  it("holds the cart as sent, with no number, stock or money", async () => {
    const [nota, mutasi, uang] = [await hitungBaris(k, "nota"), await hitungBaris(k, "mutasi_stok"), await hitungBaris(k, "mutasi_uang")];
    const j = await aksiOk(k, KASIR, CV, "tahan_nota", { versi: 1, nama_tahan: "  Pak Budi uji  ", keranjang: keranjang() }, o1);
    const r = (await k.query("SELECT * FROM nota_ditahan WHERE id = $1", [j.data.nota_ditahan.id])).rows[0];
    expect(r).toMatchObject({ toko_id: CV, kasir_uid: KASIR, nama_tahan: "Pak Budi uji", status: "ditahan", muatan: keranjang(),
      selesai_pada: null, selesai_oleh: null });
    expect([await hitungBaris(k, "nota"), await hitungBaris(k, "mutasi_stok"), await hitungBaris(k, "mutasi_uang")]).toEqual([nota, mutasi, uang]);
    expect(await aksi(k, KASIR, CV, "tahan_nota", { versi: 1, nama_tahan: " ", keranjang: {} }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nama_tahan" } });
    expect(await aksi(k, KASIR, CV, "tahan_nota", { versi: 1, nama_tahan: "x".repeat(41), keranjang: {} }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nama_tahan" } });
    expect(await aksi(k, KASIR, CV, "tahan_nota", { versi: 1, nama_tahan: "Uji", keranjang: [] }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "keranjang" } });
  });

  it("continued once, by any cashier of the store; dropped; the other store's held nota is not found", async () => {
    const id = (await aksiOk(k, KASIR, CV, "tahan_nota", { versi: 1, nama_tahan: "Uji lanjut", keranjang: keranjang() }, o1)).data.nota_ditahan.id;
    const kunci = kunciBaru();
    const j = await aksiOk(k, SENIOR, CV, "lanjutkan_nota_ditahan", { versi: 1, nota_ditahan_id: id, status: "dilanjutkan" }, { ...o1, kunci });
    expect(j.data.nota_ditahan).toEqual({ id, status: "dilanjutkan", nama_tahan: "Uji lanjut", keranjang: keranjang() });
    expect(await k.query("SELECT status, selesai_oleh, selesai_pada FROM nota_ditahan WHERE id = $1", [id]).then((r) => r.rows[0]))
      .toEqual({ status: "dilanjutkan", selesai_oleh: SENIOR, selesai_pada: new Date(W1) });
    expect((await aksi(k, SENIOR, CV, "lanjutkan_nota_ditahan", { versi: 1, nota_ditahan_id: id, status: "dilanjutkan" }, { ...o1, kunci })).ulangan).toBe(true);
    expect(await aksi(k, KASIR, CV, "lanjutkan_nota_ditahan", { versi: 1, nota_ditahan_id: id, status: "dibuang" }, o1))
      .toMatchObject({ kode: "NOTA_DITAHAN_SUDAH_SELESAI", rincian: { status: "dilanjutkan", selesai_oleh: SENIOR } });
    const buang = (await aksiOk(k, KASIR, CV, "tahan_nota", { versi: 1, nama_tahan: "Uji buang", keranjang: {} }, o1)).data.nota_ditahan.id;
    expect((await aksiOk(k, KASIR, CV, "lanjutkan_nota_ditahan", { versi: 1, nota_ditahan_id: buang, status: "dibuang" }, o1)).data.nota_ditahan.status).toBe("dibuang");
    const lain = (await aksiOk(k, PEMILIK, TOKO2, "tahan_nota", { versi: 1, nama_tahan: "Uji toko dua", keranjang: {} }, { waktu: W2 })).data.nota_ditahan.id;
    expect(await aksi(k, PEMILIK, CV, "lanjutkan_nota_ditahan", { versi: 1, nota_ditahan_id: lain, status: "dibuang" }, { waktu: W2 }))
      .toMatchObject({ kode: "NOTA_DITAHAN_TIDAK_DITEMUKAN", rincian: { nota_ditahan_id: lain } });
    expect(await aksi(k, KASIR, CV, "lanjutkan_nota_ditahan", { versi: 1, nota_ditahan_id: id, status: "ditahan" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "status" } });
    expect((await aksi(k, KONSULTAN, CV, "tahan_nota", { versi: 1, nama_tahan: "Uji", keranjang: {} }, o1)).kode).toBe("PERAN_TIDAK_BOLEH");
  });
});
