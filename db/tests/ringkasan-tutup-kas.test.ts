// The closing summary of the drawer (tutup_sesi_kas -> _ringkasan_sesi, spec 4.5): which approvals it carries to the cashier's device,
// the notas of an earlier day ended today, and the cash-out rows (a cancelled commission, the nota of a refund).
// [rev 3.56] Everything goes through the real actions; every name is invented.
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SUP, beli, muatanBeli, muatanFikstur4, setuju, siapkanBeli } from "./beli-bantu.ts";
import type { DbUji } from "./hitung-bantu.ts";
import { ADMIN, BRG, CV, KASIR, PEMILIK, PLG1, SENIOR, SJ, TOKO2, W0, aksiOk, aturAdminPenuh, isiUji, kunciBaru } from "./isi-uji.ts";
import { type NotaUji, isiStok, muatanNota, simpanNota } from "./jual-bantu.ts";
import { bacaView } from "./saldo-bantu.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;
let db: DbUji;
let k: pg.Client;
/** 10.00 WIB on a day of January 2027 (or the given month). */
const hari = (tanggal: string, bulan = "01") => ({ waktu: `2027-${bulan}-${tanggal}T03:00:00.000Z` });
const trip = (qty: string) => ({ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty });

beforeAll(async () => {
  db = await isiUji("ringkasan_tutup_kas");
  k = db.klien;
  await siapkanBeli(k);
  await isiStok(k, CV, BRG.trip, "1000", 80000);
  // round figures for the worked examples: a sheet is 100.000 (standard) or 90.000 (tukang)
  await aksiOk(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: SJ.trip_lembar, tingkat: "standar", harga: 100_000 },
    { satuan_jual_id: SJ.trip_lembar, tingkat: "tukang", harga: 90_000 }] }, { waktu: "2026-11-21T03:00:00.000Z" });
}, 120_000);
afterAll(async () => { await db?.tutup(); });

const buka = async (o: J, toko = CV, modal = 5_000_000) =>
  (await aksiOk(k, toko === CV ? KASIR : PEMILIK, toko, "buka_sesi_kas", { versi: 1, modal_awal: modal }, o)).data.sesi_kas.id as string;
/** Closes the drawer as the kasir does and gives the summary that reaches that device. */
const tutup = async (sesi: string, o: J, toko = CV): Promise<J> =>
  (await aksiOk(k, toko === CV ? KASIR : PEMILIK, toko, "tutup_sesi_kas", { versi: 1, sesi_kas_id: sesi, uang_dihitung: 0 }, o)).data.ringkasan;
const jual = async (n: NotaUji, o: J, toko = CV): Promise<J> => {
  const j = await simpanNota(k, toko === CV ? KASIR : PEMILIK, toko, n, o);
  if (!j.ok) throw new Error(`${j.kode} ${JSON.stringify(j.rincian)}`);
  return j.data.nota;
};
/** An approval on a nota: asked by the kasir, given by the owner. */
const izinNota = async (jenis: string, nota: string, rincian: J, o: J, toko = CV) => {
  const id = (await aksiOk(k, toko === CV ? KASIR : PEMILIK, toko, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: nota, alasan: "Uji", rincian }, o)).data.permintaan_persetujuan.id as string;
  await aksiOk(k, PEMILIK, toko, "putuskan_persetujuan", { versi: 1, permintaan_id: id, keputusan: "disetujui", cara: "pin_di_kasir" }, o);
  return id;
};
const koreksi = async (nota: J, n: NotaUji, total: number, selisih: J, o: J): Promise<J> => {
  const { versi: _v, pembayaran: _p, ...pengganti } = muatanNota(n, total) as J;
  const persetujuan_id = await izinNota("koreksi", nota.id, { pengganti }, o);
  return (await aksiOk(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: nota.id, alasan: "Salah jumlah", persetujuan_id, pengganti, selisih }, o)).data.nota_baru;
};
const batalkan = async (nota: J, o: J, toko = CV, pengembalian: J | null = { metode: "tunai", referensi: null }) => {
  const persetujuan_id = await izinNota("batalkan", nota.id, {}, o, toko);
  await aksiOk(k, toko === CV ? KASIR : PEMILIK, toko, "batalkan_nota", { versi: 1, nota_id: nota.id, alasan: "Batal beli", persetujuan_id, pengembalian }, o);
};
/** The day's net sales as Laporan penjualan shows them. */
const laporan = async (tanggal: string) =>
  (await bacaView(k, "VLaporanPenjualan", "tanggal = $1 AND toko_id = $2", [tanggal, CV])).reduce((a, x) => a + Number(x.jumlah), 0);

describe("the approvals in the closing answer are the till's own kinds", () => {
  const o = hari("05");
  let r: J;
  const jenis = () => [...new Set((r.persetujuan as J[]).map((p) => p.jenis_aksi as string))].sort();
  const pemilikMemutus: string[] = [];

  beforeAll(async () => {
    const sesi = await buka(o);
    // payroll: the admin asks, the owner approves 3.500.000, the admin pays from the bank
    const kar = (await aksiOk(k, PEMILIK, CV, "simpan_karyawan", { versi: 1, karyawan: { nama: "Karyawan Uji", tanggal_masuk: "2026-12-01", gaji_pokok: 3_500_000, uang_hadir_per_hari: 0 } }, o)).data.karyawan;
    const slip = (await aksiOk(k, ADMIN, CV, "simpan_slip_gaji", { versi: 1, karyawan_id: kar.id, periode: "2026-12", hari_kerja: 26, hari_hadir: 26,
      gaji_pokok: 3_500_000, uang_hadir_per_hari: 0, total_tampil: 3_500_000 }, o)).data.slip_gaji;
    const gaji = { slip_ids: [slip.id], tempat: "rekening" };
    pemilikMemutus.push(await setuju(k, ADMIN, CV, "gaji", gaji, null, o));
    await aksiOk(k, ADMIN, CV, "bayar_gaji", { versi: 1, ...gaji, persetujuan_id: pemilikMemutus[0] }, o);
    // an office expense of 7.000.000 from the bank
    await aturAdminPenuh(k, CV, true, o);
    const kategori = (await aksiOk(k, PEMILIK, CV, "simpan_kategori_biaya", { versi: 1, kategori: { nama: "Sewa uji" } }, o)).data as Record<string, { id: string }>;
    pemilikMemutus.push(await setuju(k, ADMIN, CV, "biaya", { tempat: "rekening", kategori_biaya_id: Object.values(kategori)[0]!.id, jumlah: 7_000_000, catatan: "Sewa gudang uji" }, null, o));
    // the owner cancels a purchase of 34.820.000, and a supplier payment of 70.000, on his own approval (the only way the actions allow)
    const p = (await beli(k, PEMILIK, CV, muatanFikstur4(), o)).data.pembelian;
    const s1 = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p.id, o);
    await aksiOk(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p.id, alasan: "Salah supplier", persetujuan_id: s1 }, o);
    const pb = (await beli(k, PEMILIK, CV, muatanBeli(SUP.non, BRG.trip, SJ.trip_lembar, "1", 70_000), o)).data.pembelian;
    const by = (await aksiOk(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP.non, tempat: "rekening", jumlah: 70_000, referensi: "KW-1", alokasi: [{ pembelian_id: pb.id, jumlah: 70_000 }] }, o)).data;
    const byId = by.pembayaran_supplier?.id ?? by.pembayaran_supplier_id;
    const s2 = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, byId, o);
    await aksiOk(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: byId, alasan: "Salah catat", persetujuan_id: s2 }, o);
    pemilikMemutus.push(s1, s2);
    // the till's own: a senior's self-approved discount and cash-out, a cancelled nota, a transfer to the office cash above the free limit
    const kunci = kunciBaru();
    const d = (await aksiOk(k, SENIOR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: "diskon", alasan: "Uji",
      rincian: { total_tampil: 395_000, jumlah: 5_000, kunci_perangkat: kunci, pelanggan_id: null } }, o)).data.permintaan_persetujuan.id;
    await aksiOk(k, SENIOR, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: d, keputusan: "disetujui", cara: "pin_di_kasir" }, o);
    await aksiOk(k, SENIOR, CV, "simpan_nota", muatanNota({ baris: [trip("4")], diskon_nota: { jumlah: 5_000, persetujuan_id: d } }, 395_000), { ...o, kunci });
    await batalkan(await jual({ baris: [trip("1")] }, o), o);
    await setuju(k, SENIOR, CV, "kas_keluar", { jumlah: 900_000 }, null, o);
    await setuju(k, KASIR, CV, "pindah_uang", { dari: "laci", ke: "kas", jumlah: 4_000_000, catatan: "Simpan" }, null, o);
    r = await tutup(sesi, o);
  });

  it("a payroll approval of the day is not in it (decision 372: a kasir reads nothing of payroll)", () => {
    expect((r.persetujuan as J[]).filter((p) => p.jenis_aksi === "gaji")).toEqual([]);
    expect(JSON.stringify(r)).not.toContain("3500000");
  });

  it("nor an office expense, a cancelled purchase or a cancelled supplier payment", () => {
    const ids = (r.persetujuan as J[]).map((p) => p.id);
    expect(pemilikMemutus).toHaveLength(4);
    expect(ids.filter((id) => pemilikMemutus.includes(id))).toEqual([]);
    expect(JSON.stringify(r)).not.toMatch(/34820000|7000000/);
  });

  it("the till's own kinds stay, a self-approval still marked sendiri", () => {
    expect(jenis()).toEqual(["batalkan", "diskon", "kas_keluar", "pindah_uang"]);
    expect((r.persetujuan as J[]).find((p) => p.jenis_aksi === "diskon")).toMatchObject({ sendiri: true, diminta_oleh: SENIOR, diputuskan_oleh: SENIOR, nilai_banding: 395_000 });
  });
});

describe("kas_keluar", () => {
  const o = hari("06"), besok = hari("07");
  let r: J;
  let rBesok: J;
  let batal: J;
  beforeAll(async () => {
    const tk = (await aksiOk(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "KB-901", nama: "Tukang Uji Sembilan",
      jenis: "tukang", orang_badan: "orang_pribadi", jenis_identitas: "nik", nomor_identitas: "3201000000000901" } }, { waktu: W0 })).data.pelanggan.id;
    await aksiOk(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: tk, tingkat_harga: "tukang", tempo_boleh: false, limit_tempo: 0, lama_tempo_hari: null }, { waktu: W0 });
    const sesi = await buka(o);
    await jual({ baris: [trip("1")], komisi: { penerima_id: tk, jumlah: 9_009 } }, o);
    const bayar = async (saldo: number) => (await aksiOk(k, KASIR, CV, "bayar_komisi", { versi: 1, penerima_id: tk, bruto: 4_000, tempat: "laci", nota_id: null, catatan: null, neto_tampil: 3_900, saldo_tampil: saldo }, o)).data.bayar_komisi.id;
    // paid and cancelled the same day: bruto 4.000 - PPh 21 100 = 3.900 out, 3.900 back
    await aksiOk(k, PEMILIK, CV, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: await bayar(9_009), alasan: "Salah orang" }, o);
    const kedua = await bayar(9_009);   // stays today, cancelled tomorrow
    await aksiOk(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 50_000, catatan: "Bensin uji" }, o);
    batal = await jual({ baris: [trip("2")] }, o);
    await batalkan(batal, o);
    r = await tutup(sesi, o);
    const s2 = await buka(besok);
    await aksiOk(k, PEMILIK, CV, "batalkan_bayar_komisi", { versi: 1, bayar_komisi_id: kedua, alasan: "Salah bayar" }, besok);
    rBesok = await tutup(s2, besok);
  });
  const komisi = (x: J) => (x.kas_keluar as J[]).filter((b) => b.jenis === "komisi_dibayar").map((b) => b.jumlah as number);

  it("a commission paid and cancelled the same day is both rows, so the rows add up to the drawer's figure", () => {
    // 3.900 - 3.900 (cancelled) + 3.900 (the second payment) = 3.900
    expect(komisi(r).sort()).toEqual([-3_900, 3_900, 3_900]);
    expect(komisi(r).reduce((a, b) => a + b, 0)).toBe(-r.per_jenis.komisi_dibayar);
    expect(r.per_jenis.komisi_dibayar).toBe(-3_900);
  });

  it("a payment of an earlier day cancelled today is the minus row alone", () => {
    expect(rBesok.per_jenis).toEqual({ komisi_dibayar: 3_900 });
    expect(rBesok.kas_keluar).toEqual([expect.objectContaining({ jenis: "komisi_dibayar", jumlah: -3_900, catatan: "Salah bayar" })]);
  });

  it("a refund names its nota; a row without a nota has none", () => {
    const baris = (jenis: string) => (r.kas_keluar as J[]).filter((b) => b.jenis === jenis).map((b) => [b.nomor, b.jumlah]);
    expect(baris("pengembalian")).toEqual([[batal.nomor, 200_000]]);
    expect(baris("biaya")).toEqual([[null, 50_000]]);
  });
});

describe("nota_hari_lalu_diakhiri: notas of an earlier day replaced or cancelled today", () => {
  it("worked example: 1.000.000 of yesterday corrected to 900.000, one new sale of 200.000", async () => {
    const kemarin = hari("08"), ini = hari("09");
    const s1 = await buka(kemarin);
    const lama = await jual({ baris: [trip("10")] }, kemarin);
    expect(lama.total).toBe(1_000_000);
    // the day of the nota itself: nothing ended yet
    expect(await tutup(s1, kemarin)).toMatchObject({ jumlah_nota: 1, total_penjualan: 1_000_000, nota_hari_lalu_diakhiri: 0 });
    const s2 = await buka(ini);
    await jual({ baris: [trip("2")] }, ini);
    await koreksi(lama, { baris: [trip("9")] }, 900_000, { metode: "tunai", uang_diterima: null, referensi: null }, ini);
    const r = await tutup(s2, ini);
    // total_penjualan keeps its meaning (900.000 + 200.000); net 1.100.000 - 1.000.000 = 100.000, as Laporan penjualan shows for the day
    expect(r).toMatchObject({ jumlah_nota: 2, total_penjualan: 1_100_000, nota_hari_lalu_diakhiri: 1_000_000 });
    expect(r.total_penjualan - r.nota_hari_lalu_diakhiri).toBe(100_000);
    expect(await laporan("2027-01-09")).toBe(100_000);
  });

  it("a cancelled nota and a corrected tempo nota of an earlier day count; one sold and cancelled the same day does not; the tempo replacement is listed once", async () => {
    const kemarin = hari("11"), ini = hari("12");
    const s1 = await buka(kemarin);
    const tempo = await jual({ pelanggan_id: PLG1, baris: [trip("2")], bayar: "tempo" }, kemarin);   // 180.000
    const tunai = await jual({ baris: [trip("5")] }, kemarin);                                         // 500.000
    await tutup(s1, kemarin);
    const s2 = await buka(ini);
    const baru = await koreksi(tempo, { pelanggan_id: PLG1, baris: [trip("3")] }, 270_000, { metode: "tempo", uang_diterima: null, referensi: null }, ini);
    await batalkan(tunai, ini);
    await batalkan(await jual({ baris: [trip("4")] }, ini), ini);
    const r = await tutup(s2, ini);
    expect(r).toMatchObject({ jumlah_nota: 1, total_penjualan: 270_000, nota_hari_lalu_diakhiri: 680_000 });
    expect(await laporan("2027-01-12")).toBe(270_000 - 680_000);
    expect((r.tempo_hari_ini as J[]).map((t) => [t.nomor, t.jumlah])).toEqual([[baru.nomor, 270_000]]);
  });

  // [rev 3.56] The slip of a day tells the sales as they stood at the end of that day, whenever the drawer is counted; so a nota ended on
  // the next morning is taken off once, on the slip of that next day, as Laporan penjualan does.
  describe("yesterday's drawer closed late, after notas of yesterday were ended this morning", () => {
    const TRANSFER = { metode: "transfer", uang_diterima: null, referensi: null }, BALIK_TRANSFER = { metode: "transfer", referensi: null };
    const jam = (tanggal: string, utc: string) => ({ waktu: `2027-01-${tanggal}T${utc}:00.000Z` });
    const bersih = (r: J): number => r.total_penjualan - r.nota_hari_lalu_diakhiri;

    it("worked example: 100.000 cash and 1.000.000 transfer, the transfer nota corrected to 900.000 the next morning", async () => {
      const s15 = await buka(hari("15"));
      const tunai = await jual({ baris: [trip("1")] }, hari("15"));
      const lama = await jual({ baris: [trip("10")], bayar: "transfer" }, hari("15"));
      expect([tunai.total, lama.total]).toEqual([100_000, 1_000_000]);
      const baru = await koreksi(lama, { baris: [trip("9")] }, 900_000, TRANSFER, jam("16", "01:00"));   // 08.00 WIB
      expect(baru).toMatchObject({ total: 900_000, tanggal: "2027-01-16" });
      const r15 = await tutup(s15, jam("16", "01:30"));                                                  // 08.30 WIB
      const s16 = await buka(jam("16", "01:35"));
      const r16 = await tutup(s16, jam("16", "10:00"));
      expect(r15).toMatchObject({ jumlah_nota: 2, total_penjualan: 1_100_000, nota_hari_lalu_diakhiri: 0, koreksi_batal: [], per_jenis: { penjualan: 100_000 } });
      expect(r16).toMatchObject({ jumlah_nota: 1, total_penjualan: 900_000, nota_hari_lalu_diakhiri: 1_000_000, per_jenis: {} });
      expect((r16.koreksi_batal as J[]).map((x) => [x.nomor, x.jenis, x.nota_pengganti])).toEqual([[lama.nomor, "diganti", baru.nomor]]);
      expect([bersih(r15), bersih(r16)]).toEqual([1_100_000, -100_000]);
      expect([await laporan("2027-01-15"), await laporan("2027-01-16")]).toEqual([1_100_000, -100_000]);
      expect(bersih(r15) + bersih(r16)).toBe(tunai.total + baru.total);   // 1.000.000, the notas that stand
    });

    it("every list of the late slip is what it was at the end of that day: discount, freight, tempo, approvals, drawer rows", async () => {
      const kemarin = hari("17"), pagi = jam("18", "01:00");
      const s17 = await buka(kemarin);
      const izinKeranjang = async (jenis: string, rincian: J) => {
        const kunci = kunciBaru();
        return { kunci, id: await setuju(k, KASIR, CV, jenis, { ...rincian, kunci_perangkat: kunci, pelanggan_id: null }, null, kemarin) };
      };
      const tetap = await jual({ baris: [trip("1")] }, kemarin);                                                                    // 100.000
      const d = await izinKeranjang("diskon", { total_tampil: 295_000, jumlah: 5_000 });
      const diskon = await jual({ baris: [trip("3")], diskon_nota: { jumlah: 5_000, persetujuan_id: d.id }, bayar: "transfer" }, { ...kemarin, kunci: d.kunci });   // 295.000
      const f = await izinKeranjang("ongkir", { total_tampil: 250_000, ongkir: 50_000 });
      const ongkir = await jual({ baris: [trip("2")], ongkir: 50_000, persetujuan_ongkir_id: f.id, bayar: "transfer" }, { ...kemarin, kunci: f.kunci });              // 250.000
      const tempo = await jual({ pelanggan_id: PLG1, baris: [trip("2")], bayar: "tempo" }, kemarin);                                // 180.000
      await batalkan(await jual({ baris: [trip("4")] }, kemarin), kemarin);                                                         // ended on its own day: on no slip
      const malamItu = (await k.query("SELECT _ringkasan_sesi($1) AS r", [s17])).rows[0].r as J;                                    // as if closed that evening
      expect(malamItu).toMatchObject({ jumlah_nota: 4, total_penjualan: 825_000, nota_hari_lalu_diakhiri: 0, per_jenis: { penjualan: 500_000, pengembalian: -400_000 } });

      await batalkan(diskon, pagi, CV, BALIK_TRANSFER);
      await batalkan(tempo, pagi, CV, null);                                                                                        // unpaid: no money goes back
      const antara = await koreksi(ongkir, { baris: [trip("4")], bayar: "transfer" }, 400_000, TRANSFER, pagi);                     // corrected twice: 400.000, then 100.000
      const akhir = await koreksi(antara, { baris: [trip("1")] }, 100_000, TRANSFER, jam("18", "01:10"));
      const r17 = await tutup(s17, jam("18", "01:30"));
      expect(r17).toEqual(malamItu);
      expect((r17.diskon as J[]).map((x) => [x.nomor, x.jumlah])).toEqual([[diskon.nomor, 5_000]]);
      expect((r17.ongkir_disetujui as J[]).map((x) => [x.nomor, x.ongkir])).toEqual([[ongkir.nomor, 50_000]]);
      expect((r17.tempo_hari_ini as J[]).map((x) => [x.nomor, x.jumlah])).toEqual([[tempo.nomor, 180_000]]);

      const r18 = await tutup(await buka(jam("18", "01:35")), jam("18", "10:00"));
      // the three notas of yesterday, once: 295.000 + 250.000 + 180.000 = 725.000; the replacement in between is in neither figure
      expect(r18).toMatchObject({ jumlah_nota: 1, total_penjualan: 100_000, nota_hari_lalu_diakhiri: 725_000, diskon: [], ongkir_disetujui: [], tempo_hari_ini: [], per_jenis: {} });
      expect(r18.koreksi_batal).toHaveLength(4);
      expect([await laporan("2027-01-17"), await laporan("2027-01-18")]).toEqual([bersih(r17), bersih(r18)]);
      expect(bersih(r17) + bersih(r18)).toBe(tetap.total + akhir.total);   // 825.000 - 625.000 = 200.000
    });
  });

  it("the other store's ended nota is not counted", async () => {
    const kemarin = hari("02", "02"), ini = hari("03", "02");
    await buka(kemarin, TOKO2, 0);
    const n = await jual({ baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }] }, kemarin, TOKO2);
    const s2 = await buka(ini, TOKO2, 500_000), sCv = await buka(ini);
    await batalkan(n, ini, TOKO2);
    expect(await tutup(s2, ini, TOKO2)).toMatchObject({ total_penjualan: 0, nota_hari_lalu_diakhiri: 250_000 });
    expect(await tutup(sCv, ini)).toMatchObject({ total_penjualan: 0, nota_hari_lalu_diakhiri: 0 });
  });
});
