// The cash-drawer and receipt actions (spec 4.5, 4.10, 2.3.22): catat_kas_masuk, catat_kas_keluar,
// setor_bank, terima_pembayaran_tempo (with the kwitansi), tutup_sesi_kas (expected drawer and the closing
// summary), minta_cetak and tandai_cetak. Each refusal code, idempotent replay, and the two stores apart.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, KASIR, PEMILIK, PLG1, SENIOR, SJ, TOKO2, W1, aksi, aksiOk, hitungBaris, isiUji, kunciBaru } from "./isi-uji.ts";
import { buatPersetujuan, isiPiutangAwal, isiStok, simpanNota } from "./jual-bantu.ts";

let db: DbUji;
let k: pg.Client;
const o1 = { waktu: W1 };
const W2 = "2027-02-03T03:00:00.000Z";
let SESI = "";
let NOTA_TEMPO = "";
let AWAL = "";

beforeAll(async () => {
  db = await isiUji("kas");
  k = db.klien;
  await isiStok(k, CV, BRG.trip, "100", 80000);
  SESI = (await aksiOk(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 2000000 }, o1)).data.sesi_kas.id;
  const t = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "4" }], bayar: "tempo" }, o1);
  if (!t.ok) throw new Error(JSON.stringify(t));
  NOTA_TEMPO = t.data.nota.id;
  AWAL = await isiPiutangAwal(k, CV, PLG1, 750000, "2026-12-20", "AWAL-UJI-1");
});
afterAll(async () => {
  await db?.tutup();
});

const laci = async () => (await k.query(`SELECT s.modal_awal + coalesce(sum(u.jumlah), 0) AS j FROM sesi_kas s
  LEFT JOIN mutasi_uang u ON u.sesi_kas_id = s.id AND u.tempat = 'laci' WHERE s.id = $1 GROUP BY s.id`, [SESI])).rows[0].j as string;

describe("catat_kas_masuk", () => {
  it("adds to today's drawer; catatan is required; replay writes nothing again", async () => {
    const kunci = kunciBaru();
    const m = { versi: 1, jenis: "kas_masuk_lain", jumlah: 50000, catatan: "Kembalian titipan uji" };
    const j = await aksiOk(k, KASIR, CV, "catat_kas_masuk", m, { ...o1, kunci });
    expect(j.data.mutasi_uang).toEqual({ id: expect.any(String), jumlah: 50000 });
    const r = await k.query("SELECT tempat, sesi_kas_id, jumlah::int, jenis FROM mutasi_uang WHERE id = $1", [j.data.mutasi_uang.id]);
    expect(r.rows[0]).toEqual({ tempat: "laci", sesi_kas_id: SESI, jumlah: 50000, jenis: "kas_masuk_lain" });
    const n = await hitungBaris(k, "mutasi_uang");
    expect((await aksi(k, KASIR, CV, "catat_kas_masuk", m, { ...o1, kunci })).ulangan).toBe(true);
    expect(await hitungBaris(k, "mutasi_uang")).toBe(n);
    expect(await aksi(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jumlah: 1 }, o1)).toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "catatan" } });
    expect((await aksi(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jenis: "penjualan", jumlah: 1, catatan: "x" }, o1)).kode).toBe("MUATAN_TIDAK_VALID");
  });

  it("session codes: SESI_KAS_HARI_LALU the next day; SESI_KAS_BELUM_DIBUKA in a store with no open drawer", async () => {
    expect(await aksi(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jumlah: 1, catatan: "Uji" }, { waktu: "2027-01-06T03:00:00.000Z" }))
      .toMatchObject({ kode: "SESI_KAS_HARI_LALU", rincian: { tanggal: "2027-01-05" } });
    expect((await aksi(k, PEMILIK, TOKO2, "catat_kas_masuk", { versi: 1, jumlah: 1, catatan: "Uji" }, { waktu: W2 })).kode).toBe("SESI_KAS_BELUM_DIBUKA");
  });
});

describe("catat_kas_keluar (4.10)", () => {
  it("takes from the drawer up to the free limit; above it needs a kas_keluar approval of at least the amount", async () => {
    const j = await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 500000, catatan: "Bensin uji" }, o1);
    expect(j.data.mutasi_uang).toMatchObject({ jenis: "biaya", jumlah: -500000, tempat: "laci", sesi_kas_id: SESI, retur_toqoo: false,
      utang_supplier_lama: false, waktu: W1 });
    expect(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 500001, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "KAS_KELUAR_PERLU_PERSETUJUAN", rincian: { batas: 500000, jumlah: 500001 } });
    const kecil = await buatPersetujuan(k, "kas_keluar", { nilai: 600000 });
    expect(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 700000, catatan: "Uji", persetujuan_id: kecil }, o1))
      .toMatchObject({ kode: "PERSETUJUAN_TIDAK_COCOK", rincian: { nilai_banding: 700000, disetujui: 600000 } });
    const id = await buatPersetujuan(k, "kas_keluar", { nilai: 700000, diminta: SENIOR, diputuskan: PEMILIK });  // [rev 3.7] not the senior's own (decision 190)
    const ok = await aksiOk(k, SENIOR, CV, "catat_kas_keluar", { versi: 1, jenis: "pembelian_tunai", jumlah: 700000, catatan: "Paku uji", persetujuan_id: id }, o1);
    expect(ok.data.mutasi_uang).toMatchObject({ persetujuan_id: id, jumlah: -700000 });
  });

  it("the bank account: owner only, only biaya / prive / kas_keluar_lain, no drawer, no limit; komisi_dibayar nowhere (rev 3.53)", async () => {
    expect(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", tempat: "rekening", jumlah: 1, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "PERAN_TIDAK_BOLEH", rincian: { kolom: "tempat" } });
    expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "pembelian_tunai", tempat: "rekening", jumlah: 1, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "JENIS_TIDAK_BOLEH_DI_REKENING", rincian: { jenis: "pembelian_tunai" } });
    // [rev 3.53] (decision 393) a commission is paid by bayar_komisi only, on either place, before any other check of the kind
    for (const tempat of ["laci", "rekening"]) {
      expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "komisi_dibayar", tempat, jumlah: 1, catatan: "Komisi uji" }, o1))
        .toMatchObject({ kode: "KOMISI_LEWAT_MENU_KOMISI", rincian: { jenis: "komisi_dibayar" } });
    }
    expect((await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "komisi_dibayar", jumlah: 1, catatan: "Komisi uji" }, o1)).kode)
      .toBe("KOMISI_LEWAT_MENU_KOMISI");
    const j = await aksiOk(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "prive", tempat: "rekening", jumlah: 9000000, catatan: "Prive uji" }, o1);
    expect(j.data.mutasi_uang).toMatchObject({ tempat: "rekening", sesi_kas_id: null, jumlah: -9000000 });
  });

  it("bayar_supplier and money-in kinds are JENIS_KAS_TIDAK_BOLEH; utang_supplier_lama and retur_toqoo only with their kind", async () => {
    expect(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "bayar_supplier", jumlah: 1, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "JENIS_KAS_TIDAK_BOLEH", rincian: { jenis: "bayar_supplier" } });
    expect((await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "setor_bank", jumlah: 1, catatan: "Uji" }, o1)).kode).toBe("JENIS_KAS_TIDAK_BOLEH");
    expect(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", utang_supplier_lama: true, jumlah: 1, catatan: "Supplier Uji A-1" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "utang_supplier_lama" } });
    expect(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", utang_supplier_lama: true, jumlah: 1, catatan: "A-1" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "catatan" } });
    expect(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", retur_toqoo: true, jumlah: 1, catatan: "Uji" }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "retur_toqoo" } });
    const lama = await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "kas_keluar_lain", utang_supplier_lama: true, jumlah: 100000,
      catatan: "Supplier Uji nota A-17" }, o1);
    expect(lama.data.mutasi_uang.utang_supplier_lama).toBe(true);
    const retur = await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "pengembalian", retur_toqoo: true, jumlah: 20000,
      catatan: "Retur nota Toqoo uji 77" }, o1);
    expect(retur.data.mutasi_uang.retur_toqoo).toBe(true);
  });
});

describe("terima_pembayaran_tempo (with kwitansi)", () => {
  it("a tunai payment on a tempo nota: pelunasan row, drawer money, kwitansi data and print request", async () => {
    const j = await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: NOTA_TEMPO, metode: "tunai", jumlah: 160000,
      uang_diterima: 200000, minta_cetak: true, perangkat: "PC Uji" }, o1);
    expect(j.data.pembayaran).toEqual({ id: expect.any(String), sisa_sesudah: 300000 });
    expect(j.data.kwitansi).toMatchObject({ pembayaran_id: j.data.pembayaran.id, metode: "tunai", jumlah: 160000, uang_diterima: 200000,
      kembalian: 40000, nomor: "CV-270105-001", pembeli_nama: "Bengkel Uji Makmur", tagihan: 460000, sisa_sebelum: 460000,
      sisa_sesudah: 300000, kasir_nama: "Kasir Uji", toko: { nama_nota: "CV UJI SENTOSA" }, tanggal: "2027-01-05", waktu: W1 });
    const u = await k.query("SELECT jenis, tempat, jumlah::int, sesi_kas_id FROM mutasi_uang WHERE pembayaran_id = $1", [j.data.pembayaran.id]);
    expect(u.rows).toEqual([{ jenis: "pelunasan_tempo", tempat: "laci", jumlah: 160000, sesi_kas_id: SESI }]);
    const a = await k.query("SELECT jenis_dokumen, pembayaran_id, salinan FROM antrian_cetak WHERE id = $1", [j.data.antrian_cetak_id]);
    expect(a.rows[0]).toEqual({ jenis_dokumen: "kwitansi", pembayaran_id: j.data.pembayaran.id, salinan: 1 });
    const r = await k.query("SELECT _kwitansi_json($1) AS j", [j.data.pembayaran.id]);
    expect(r.rows[0].j).toEqual(j.data.kwitansi);
  });

  it("transfer on Piutang awal; BAYAR_LEBIH_DARI_SISA, TAGIHAN_SUDAH_LUNAS, TAGIHAN_TIDAK_DITEMUKAN, UANG_KURANG", async () => {
    expect(await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: AWAL, metode: "transfer", jumlah: 750001 }, o1))
      .toMatchObject({ kode: "BAYAR_LEBIH_DARI_SISA", rincian: { sisa: 750000 } });
    const j = await aksiOk(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: AWAL, metode: "transfer", jumlah: 750000, referensi: "TRF-UJI" }, o1);
    expect(j.data.pembayaran.sisa_sesudah).toBe(0);
    expect(j.data.kwitansi).toMatchObject({ nomor: "AWAL-UJI-1", referensi: "TRF-UJI", uang_diterima: null });
    const u = await k.query("SELECT jenis, tempat, sesi_kas_id FROM mutasi_uang WHERE pembayaran_id = $1", [j.data.pembayaran.id]);
    expect(u.rows).toEqual([{ jenis: "pelunasan_piutang_awal", tempat: "rekening", sesi_kas_id: null }]);
    expect((await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, piutang_awal_id: AWAL, metode: "transfer", jumlah: 1 }, o1)).kode).toBe("TAGIHAN_SUDAH_LUNAS");
    expect((await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: kunciBaru(), metode: "tunai", jumlah: 1 }, o1)).kode).toBe("TAGIHAN_TIDAK_DITEMUKAN");
    expect(await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: NOTA_TEMPO, metode: "tunai", jumlah: 1000, uang_diterima: 999 }, o1))
      .toMatchObject({ kode: "UANG_KURANG" });
    expect(await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: NOTA_TEMPO, piutang_awal_id: AWAL, metode: "tunai", jumlah: 1 }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "nota_id" } });
    // a cash nota is no bill
    const tunai = await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }] }, o1);
    expect((await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: tunai.data.nota.id, metode: "tunai", jumlah: 1 }, o1)).kode)
      .toBe("TAGIHAN_TIDAK_DITEMUKAN");
  });

  it("a bill of one store is never paid in the other (TAGIHAN_TIDAK_DITEMUKAN)", async () => {
    expect((await aksi(k, PEMILIK, TOKO2, "terima_pembayaran_tempo", { versi: 1, nota_id: NOTA_TEMPO, metode: "transfer", jumlah: 1 }, { waktu: W2 })).kode)
      .toBe("TAGIHAN_TIDAK_DITEMUKAN");
  });

  it("NOTA_SUDAH_BERAKHIR for an ended nota", async () => {
    const t = await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }], bayar: "tempo" }, o1);
    await k.query("BEGIN");
    await k.query("SELECT set_config('pos.rutin', 'uji', true)");
    await k.query(`INSERT INTO kejadian_nota (id, toko_id, nota_id, jenis, nota_akhir, alasan, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, 'dibatalkan', $2, 'Uji batal', '2027-01-05', $3, $4, gen_random_uuid(), $3)`, [CV, t.data.nota.id, W1, PEMILIK]);
    await k.query("COMMIT");
    expect((await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: t.data.nota.id, metode: "transfer", jumlah: 1 }, o1)).kode)
      .toBe("NOTA_SUDAH_BERAKHIR");
  });
});

describe("setor_bank", () => {
  it("two rows: minus on the drawer, plus on the account; the reference is kept in catatan", async () => {
    const j = await aksiOk(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 100000, referensi: "SETOR-UJI-1", catatan: "Setoran siang" }, o1);
    expect(j.data.mutasi_uang).toHaveLength(2);
    expect(j.data.mutasi_uang[0]).toMatchObject({ tempat: "laci", jumlah: -100000, sesi_kas_id: SESI, jenis: "setor_bank", catatan: "Ref SETOR-UJI-1; Setoran siang" });
    expect(j.data.mutasi_uang[1]).toMatchObject({ tempat: "rekening", jumlah: 100000, sesi_kas_id: null, jenis: "setor_bank" });
    expect((await aksi(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 1 }, { waktu: "2027-01-06T03:00:00.000Z" })).kode).toBe("SESI_KAS_HARI_LALU");
    expect((await aksi(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 0 }, o1)).kode).toBe("MUATAN_TIDAK_VALID");
  });
});

describe("tutup_sesi_kas", () => {
  it("closes with the expected drawer, the count and the difference; lists the day; once only", async () => {
    // the day so far: a self-approved cash-out, a Toqoo refund, a tempo payment, a cancelled tempo nota
    const hari = await laci();
    const j = await aksiOk(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: SESI, uang_dihitung: Number(hari) - 1000,
      catatan: "Kurang seribu", minta_cetak: true }, o1);
    expect(j.data.sesi_kas).toMatchObject({ id: SESI, toko_terbuka: null, ditutup_oleh: KASIR, ditutup_pada: W1,
      uang_seharusnya: Number(hari), uang_dihitung: Number(hari) - 1000, selisih: -1000, catatan_tutup: "Kurang seribu" });
    // 2000000 modal + 50000 kas masuk − 500000 − 700000 − 100000 − 20000 + 160000 + cash nota 120000 − 100000 setor
    expect(Number(hari)).toBe(2000000 + 50000 - 500000 - 700000 - 100000 - 20000 + 160000 + 120000 - 100000);
    const s = j.data.ringkasan;
    expect(s.per_jenis).toEqual({ kas_masuk_lain: 50000, biaya: -500000, pembelian_tunai: -700000, kas_keluar_lain: -100000,
      pengembalian: -20000, pelunasan_tempo: 160000, penjualan: 120000, setor_bank: -100000 });
    expect(s.jumlah_nota).toBe(2);
    expect(s.tempo_hari_ini.map((x: { nomor: string }) => x.nomor)).toEqual(["CV-270105-001"]);
    expect(s.kas_keluar).toHaveLength(4);
    expect(s.kas_keluar.find((x: { jenis: string }) => x.jenis === "pembelian_tunai")).toMatchObject({ jumlah: 700000, dibuat_oleh: SENIOR });
    // (rows of one decision time come in id order, so look for each approval by content)
    expect(s.persetujuan).toContainEqual(expect.objectContaining({ jenis_aksi: "kas_keluar", sendiri: true,
      diminta_oleh: PEMILIK, diputuskan_oleh: PEMILIK, cara: "pin_di_kasir" }));
    expect(s.persetujuan).toContainEqual(expect.objectContaining({ jenis_aksi: "kas_keluar", sendiri: false,
      diminta_oleh: SENIOR, diputuskan_oleh: PEMILIK, nilai_banding: 700000 }));
    expect(s.retur_toqoo).toEqual([{ tabel: "mutasi_uang", id: expect.any(String), jumlah_atau_qty: 20000, catatan: "Retur nota Toqoo uji 77" }]);
    expect(s.koreksi_batal).toEqual([{ nomor: "CV-270105-003", jenis: "dibatalkan", nota_pengganti: null, alasan: "Uji batal" }]);
    const a = await k.query("SELECT jenis_dokumen, sesi_kas_id FROM antrian_cetak WHERE id = $1", [j.data.antrian_cetak_id]);
    expect(a.rows[0]).toEqual({ jenis_dokumen: "ringkasan_kas", sesi_kas_id: SESI });
    expect(await aksi(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: SESI, uang_dihitung: 0 }, o1)).toMatchObject({ kode: "SESI_SUDAH_DITUTUP" });
    expect((await aksi(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: kunciBaru(), uang_dihitung: 0 }, o1)).kode).toBe("SESI_TIDAK_DITEMUKAN");
    // a closed drawer takes no more cash; a new one can be opened
    expect((await aksi(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jumlah: 1, catatan: "Uji" }, o1)).kode).toBe("SESI_KAS_BELUM_DIBUKA");
  });

  it("a session of the other store reads as not found", async () => {
    await aksiOk(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 0 }, { waktu: W2 });
    const s2 = (await k.query("SELECT id FROM sesi_kas WHERE toko_terbuka = $1", [TOKO2])).rows[0].id;
    expect((await aksi(k, PEMILIK, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: s2, uang_dihitung: 0 }, { waktu: W2 })).kode).toBe("SESI_TIDAK_DITEMUKAN");
  });
});

describe("minta_cetak and tandai_cetak", () => {
  it("a reprint of a nota, a kwitansi and a ringkasan; DOKUMEN_TIDAK_DITEMUKAN for anything else", async () => {
    const j = await aksiOk(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: NOTA_TEMPO, salinan: 2, perangkat: "PC Uji" }, o1);
    expect(j.data.antrian_cetak).toMatchObject({ jenis_dokumen: "nota", nota_id: NOTA_TEMPO, cetak_ulang: true, salinan: 2, status: "menunggu",
      diminta_oleh: KASIR, diminta_pada: W1 });
    const r = await aksiOk(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "ringkasan_kas", sesi_kas_id: SESI }, o1);
    expect(r.data.antrian_cetak.salinan).toBe(1); // the store default, one copy [rev 3.18]
    const d = await aksiOk(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "daftar_harga" }, o1);
    expect(d.data.antrian_cetak.cetak_ulang).toBe(false);
    const p = (await k.query("SELECT id FROM pembayaran WHERE jenis = 'pelunasan' LIMIT 1")).rows[0].id;
    expect((await aksiOk(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "kwitansi", pembayaran_id: p }, o1)).data.antrian_cetak.pembayaran_id).toBe(p);
    expect((await aksi(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: kunciBaru() }, o1)).kode).toBe("DOKUMEN_TIDAK_DITEMUKAN");
    const pada = (await k.query("SELECT id FROM pembayaran WHERE jenis = 'pada_nota' LIMIT 1")).rows[0].id;
    expect((await aksi(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "kwitansi", pembayaran_id: pada }, o1)).kode).toBe("DOKUMEN_TIDAK_DITEMUKAN");
    expect((await aksi(k, PEMILIK, TOKO2, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: NOTA_TEMPO }, { waktu: W2 })).kode).toBe("DOKUMEN_TIDAK_DITEMUKAN");
    expect(await aksi(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: NOTA_TEMPO, sesi_kas_id: SESI }, o1))
      .toMatchObject({ kode: "MUATAN_TIDAK_VALID", rincian: { kolom: "jenis_dokumen" } });
  });

  it("tandai_cetak marks once; ANTRIAN_SUDAH_SELESAI after; ANTRIAN_TIDAK_DITEMUKAN in the other store", async () => {
    const a = (await aksiOk(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: NOTA_TEMPO }, o1)).data.antrian_cetak.id;
    const j = await aksiOk(k, SENIOR, CV, "tandai_cetak", { versi: 1, antrian_cetak_id: a, status: "dicetak" }, o1);
    expect(j.data.antrian_cetak).toMatchObject({ id: a, status: "dicetak", dicetak_oleh: SENIOR, dicetak_pada: W1 });
    expect(await aksi(k, KASIR, CV, "tandai_cetak", { versi: 1, antrian_cetak_id: a, status: "dibatalkan" }, o1))
      .toMatchObject({ kode: "ANTRIAN_SUDAH_SELESAI", rincian: { status: "dicetak" } });
    const b = (await aksiOk(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: NOTA_TEMPO }, o1)).data.antrian_cetak.id;
    expect((await aksi(k, PEMILIK, TOKO2, "tandai_cetak", { versi: 1, antrian_cetak_id: b, status: "dicetak" }, { waktu: W2 })).kode).toBe("ANTRIAN_TIDAK_DITEMUKAN");
    expect((await aksiOk(k, KASIR, CV, "tandai_cetak", { versi: 1, antrian_cetak_id: b, status: "dibatalkan" }, o1)).data.antrian_cetak.status).toBe("dibatalkan");
    expect((await aksi(k, KASIR, CV, "tandai_cetak", { versi: 1, antrian_cetak_id: b, status: "menunggu" }, o1)).kode).toBe("MUATAN_TIDAK_VALID");
  });
});
