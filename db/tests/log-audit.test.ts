// The audit log as the owner's "Riwayat perubahan" screen will show it (spec 4.3 _audit, 2.3.25 log_audit):
//   (a) no secret ever lands in sebelum / sesudah: no PIN hash, link code, code hash or device hash, no key named
//       like a secret holding a value, no 'v1$...' string;
//   (b) every successful action call leaves a trail: at least one row of its request (permintaan_aksi_id), each
//       with the caller's uid, the action, jalur, kunci and the request's time, on the envelope store (NULL only
//       for the global tables); the transaction time at the real clock too;
//   (c) edits keep the old and the new value of the field changed; a price change keeps the old price in harga;
//   (d) store separation: an action in one store writes no row with the other store's id (the two by-design
//       multi-store actions, simpan_keranjang and impor_barang, log each row on the store of the data it wrote).
// One broad run of actions in beforeAll (the CV's day on 2027-01-05, the count on 2027-01-06, both stores on
// 2027-02-03, at fixed times through _jalankan_aksi_pada), then the checks read the whole log.
// Every name and figure here is invented.
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DbUji } from "./hitung-bantu.ts";
import { BRG, CV, type Jawaban, KASIR, KONSULTAN, PEMILIK, PLG1, SENIOR, SJ, TOKO2, aksi, isiUji, kunciBaru } from "./isi-uji.ts";
import { muatanNota, simpanNota } from "./jual-bantu.ts";
import { beli, muatanBeli, nomorBaru, setuju } from "./beli-bantu.ts";
import { mintaSetuju, muatOk, muatanStok } from "./saldo-bantu.ts";
import { PONSEL1, WIB, buatTautan, buka, kirimOk, mulaiOk, pada, setujui, tarik, tutup } from "./opname-bantu.ts";

let db: DbUji;
let k: pg.Client;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

const JAN = "2027-01-05", JAN6 = "2027-01-06", FEB = "2027-02-03";
const jan = (jam: string) => pada(jam, JAN);
const feb = (jam: string) => pada(jam, FEB);

/** A PIN hash as the server function makes it: 'v1$' + 22-char salt + '$' + 43-char hash (base64url). */
const HASH_PIN = (c: string) => `v1$${c.repeat(22)}$${c.repeat(43)}`;
/** Every secret written in this file: PIN hashes, link codes (and their hashes, read back from tautan_hitung). */
const RAHASIA: string[] = [];
/** The edits of (c): the audit row each one wrote is looked up by its request key. */
const UBAH: Record<string, { kunci: string; tabel: string; rekaman: string; kolom: string; lama: unknown; baru: unknown }> = {};
let hargaUbah = { kunci: "", satuan: "", lama: 0, baru: 0 };

const ok = (j: Jawaban): J => {
  expect(j.ok, JSON.stringify(j)).toBe(true);
  return j.data;
};
/** One field edit for (c): run `fn` with a fresh key, remember the audit row to look for. */
async function ubah(nama: string, tabel: string, rekaman: string, kolom: string, lama: unknown, baru: unknown,
  fn: (kunci: string) => Promise<Jawaban>): Promise<void> {
  const kunci = kunciBaru();
  ok(await fn(kunci));
  UBAH[nama] = { kunci, tabel, rekaman, kolom, lama, baru };
}

beforeAll(async () => {
  db = await isiUji("log_audit");
  k = db.klien;
  // the opening loads (jalur T) start both stores
  await muatOk(k, CV, muatanStok([{ kode: "UJI-TRP9", qty: "40", biaya: 90000 }, { kode: "UJI-KBL", qty: "200", biaya: 7000 }]));
  await muatOk(k, TOKO2, muatanStok([{ kode: "UJI-CAT", qty: "20", biaya: 200000 }]));

  // ---- users, memberships and PINs (simpan_pengguna, simpan_pin, catat_coba_pin are jalur SV; T here)
  await ubah("pengguna", "pengguna", SENIOR, "nama", "Senior Uji", "Senior Uji Baru", (kunci) =>
    aksi(k, PEMILIK, CV, "simpan_pengguna", { versi: 1, uid: SENIOR, nama: "Senior Uji Baru" }, { ...jan("07:00"), kunci }));
  await ubah("keanggotaan", "keanggotaan_toko", `${KONSULTAN}/${CV}`, "peran", "konsultan", "kasir", (kunci) =>
    aksi(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: KONSULTAN, peran: "kasir" }, { ...jan("07:01"), kunci }));
  ok(await aksi(k, PEMILIK, CV, "ubah_keanggotaan", { versi: 1, pengguna_uid: KONSULTAN, peran: "konsultan" }, jan("07:02")));
  for (const [uid, untuk, c, jam] of [[KASIR, null, "a", "07:03"], [PEMILIK, SENIOR, "b", "07:04"], [KASIR, null, "c", "07:05"],
    [PEMILIK, null, "d", "07:06"]] as const) {
    RAHASIA.push(HASH_PIN(c));
    ok(await aksi(k, uid, CV, "simpan_pin", { versi: 1, pin_hash: HASH_PIN(c), ...(untuk ? { pengguna_uid: untuk } : {}) }, jan(jam)));
  }
  ok(await aksi(k, KASIR, CV, "catat_coba_pin", { versi: 1, berhasil: false, tujuan_uid: PEMILIK }, jan("07:07")));
  ok(await aksi(k, KASIR, CV, "catat_coba_pin", { versi: 1, berhasil: true, tujuan_uid: PEMILIK }, jan("07:08")));

  // ---- master data: store, item, price, customer, supplier, imports
  ok(await aksi(k, PEMILIK, CV, "simpan_toko", { versi: 1, telepon: "0210000009" }, jan("07:10")));
  ok(await aksi(k, PEMILIK, CV, "tambah_pengaturan_pajak", { versi: 1, berlaku_mulai: "2027-03-01", pkp: true }, jan("07:11")));
  await ubah("barang", "barang", BRG.trip, "nama", "Triplek Uji 9 mm", "Triplek Uji 9 mm Baru", (kunci) =>
    aksi(k, PEMILIK, CV, "simpan_barang", { versi: 1, barang: { id: BRG.trip, nama: "Triplek Uji 9 mm Baru" } }, { ...jan("07:12"), kunci }));
  hargaUbah = { kunci: kunciBaru(), satuan: SJ.kabel_rol, lama: 420000, baru: 430000 };
  ok(await aksi(k, PEMILIK, CV, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: SJ.kabel_rol, tingkat: "standar", harga: 430000 }] },
    { ...jan("07:13"), kunci: hargaUbah.kunci }));
  await ubah("pelanggan", "pelanggan", PLG1, "nama", "Bengkel Uji Makmur", "Bengkel Uji Makmur Jaya", (kunci) =>
    aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: PLG1, nama: "Bengkel Uji Makmur Jaya" } }, { ...jan("07:14"), kunci }));
  ok(await aksi(k, PEMILIK, CV, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, tempo_boleh: true, limit_tempo: 6000000, lama_tempo_hari: 30 }, jan("07:15")));
  ok(await aksi(k, PEMILIK, CV, "impor_barang", { versi: 1, batch_impor: "la", barang: [{ baris: 2, a: "LA-1", b: "Barang Log Uji", d: "Uji",
    e: "CV", f: "lembar" }], satuan_harga: [{ baris: 2, a: "LA-1", b: "lembar", c: 1, d: 1000 }] }, jan("07:16")));
  ok(await aksi(k, PEMILIK, CV, "impor_pelanggan", { versi: 1, batch_impor: "lp", pelanggan: [{ baris: 2, s: "LP-1", a: "Pelanggan Log Uji",
    d: "Tukang", e: "Badan" }] }, jan("07:17")));
  const sup = async (nama: string, lain: J, jam: string) =>
    ok(await aksi(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: null, nama, ...lain } }, jan(jam))).supplier.id as string;
  const SUP_NON = await sup("Toko Paku Log Uji", { pkp: false, harga_termasuk_ppn: false, tempo_hari: 14 }, "07:18");
  const SUP_PKP = await sup("PT Kayu Log Uji", { npwp: "0123456789012345", pkp: true, harga_termasuk_ppn: false, tempo_hari: 30 }, "07:19");
  const SUP_EKS = await sup("Ekspedisi Log Uji", { pkp: false, harga_termasuk_ppn: false, ekspedisi: true }, "07:20");
  await ubah("supplier", "supplier", SUP_NON, "nama", "Toko Paku Log Uji", "Toko Paku Log Uji Baru", (kunci) =>
    aksi(k, PEMILIK, CV, "simpan_supplier", { versi: 1, supplier: { id: SUP_NON, nama: "Toko Paku Log Uji Baru" } }, { ...jan("07:21"), kunci }));
  ok(await aksi(k, PEMILIK, CV, "simpan_syarat_supplier", { versi: 1, supplier_id: SUP_NON, tempo_hari: 7 }, jan("07:22")));
  ok(await aksi(k, PEMILIK, CV, "impor_supplier", { versi: 1, batch_impor: "ls", supplier: [{ baris: 2, a: "PT Impor Log Uji", c: "Tidak", f: 30 }] },
    jan("07:23")));

  // ---- the CV's selling day
  const sesi = ok(await aksi(k, KASIR, CV, "buka_sesi_kas", { versi: 1, modal_awal: 500000, catatan: null }, jan("08:00"))).sesi_kas.id as string;
  const tunai = ok(await simpanNota(k, KASIR, CV, { baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "2" },
    { barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "1.5" }], ongkir: 20000, uang_diterima: 500000 }, jan("09:00"))).nota as J;
  const tempo = ok(await simpanNota(k, KASIR, CV, { pelanggan_id: PLG1, bayar: "tempo",
    baris: [{ barang_id: BRG.trip, satuan_jual_id: SJ.trip_lembar, qty: "1" }] }, jan("09:05"))).nota as J;
  ok(await aksi(k, KASIR, CV, "terima_pembayaran_tempo", { versi: 1, nota_id: tempo.id, metode: "tunai", jumlah: 50000, uang_diterima: 100000,
    referensi: null, minta_cetak: false, salinan: null, perangkat: null }, jan("09:10")));
  ok(await aksi(k, KASIR, CV, "catat_kas_masuk", { versi: 1, jumlah: 10000, catatan: "Titipan uji" }, jan("09:15")));
  ok(await aksi(k, KASIR, CV, "catat_kas_keluar", { versi: 1, jenis: "biaya", jumlah: 15000, catatan: "Air minum uji" }, jan("09:16")));
  ok(await aksi(k, KASIR, CV, "setor_bank", { versi: 1, jumlah: 100000, referensi: "SB-LA-1", catatan: null }, jan("09:17")));
  const cetak = ok(await aksi(k, KASIR, CV, "minta_cetak", { versi: 1, jenis_dokumen: "nota", nota_id: tunai.id, salinan: 1, perangkat: "K1" },
    jan("09:18"))).antrian_cetak.id as string;
  ok(await aksi(k, KASIR, CV, "tandai_cetak", { versi: 1, antrian_cetak_id: cetak, status: "dicetak" }, jan("09:19")));
  const tahan = ok(await aksi(k, KASIR, CV, "tahan_nota", { versi: 1, nama_tahan: "Pak Log Uji", keranjang: { baris: [{ qty: "1" }] } },
    jan("09:20"))).nota_ditahan.id as string;
  ok(await aksi(k, KASIR, CV, "lanjutkan_nota_ditahan", { versi: 1, nota_ditahan_id: tahan, status: "dibuang" }, jan("09:21")));
  // a faktur nota and its Coretax record (catat_coretax, P)
  const plgFaktur = ok(await aksi(k, PEMILIK, CV, "simpan_pelanggan", { versi: 1, pelanggan: { id: null, kode: "PLG-LA-F",
    nama: "PT Log Uji Faktur", jenis: "kontraktor", orang_badan: "badan", jenis_identitas: "npwp", nomor_identitas: "0123456789012345",
    alamat: "Jl. Log Uji 2", jenis_nota_biasa: "faktur_pajak" } }, jan("09:22"))).pelanggan.id as string;
  const faktur = ok(await simpanNota(k, KASIR, CV, { jenis_nota: "faktur_pajak", pelanggan_id: plgFaktur,
    baris: [{ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "2" }], bayar: "transfer" }, jan("09:23"))).nota as J;
  ok(await aksi(k, PEMILIK, CV, "catat_coretax", { versi: 1, nota_id: faktur.id, coretax_nomor: "04002700000123", coretax_tanggal: JAN,
    coretax_status: "Approved" }, jan("09:24")));
  // an approval by PIN at the till: asked by the cashier, decided by the owner (the PIN is checked by the function)
  const setujuNota = async (jenis: string, nota: string, rincian: J | null, jam: string) => {
    const m = ok(await aksi(k, KASIR, CV, "minta_persetujuan", { versi: 1, jenis_aksi: jenis, nota_id: nota, alasan: "Uji log", rincian },
      jan(jam)));
    ok(await aksi(k, PEMILIK, CV, "putuskan_persetujuan", { versi: 1, permintaan_id: m.permintaan_persetujuan.id, keputusan: "disetujui",
      cara: "pin_di_kasir", catatan: null }, jan(jam)));
    return m.permintaan_persetujuan.id as string;
  };
  const pengganti = { jenis_nota: "eceran", pelanggan_id: null, tingkat_harga: null, persetujuan_tingkat_id: null,
    baris: (tunai.baris as J[]).filter((b) => b.barang_id).map((b) => ({ barang_id: b.barang_id, satuan_jual_id: b.satuan_jual_id, qty: b.qty,
      harga_manual: null })),
    diskon_nota: null, ongkir: tunai.ongkir, persetujuan_ongkir_id: null, persetujuan_tempo_id: null, komisi: null,
    total_tampil: tunai.total, minta_cetak: false, salinan: null, perangkat: null, catatan: null };
  ok(await aksi(k, KASIR, CV, "koreksi_nota", { versi: 1, nota_id: tunai.id, alasan: "Uji log", selisih: null, pengganti,
    persetujuan_id: await setujuNota("koreksi", tunai.id, { pengganti: { total_tampil: tunai.total } }, "09:30") }, jan("09:30")));
  ok(await aksi(k, KASIR, CV, "batalkan_nota", { versi: 1, nota_id: tempo.id, alasan: "Uji log",
    persetujuan_id: await setujuNota("batalkan", tempo.id, null, "09:35"), pengembalian: { metode: "transfer", referensi: "TRF-LA" } },
  jan("09:35")));
  // a paper nota: the database's total, the approval for that key and total, then the save on that key
  const kertasKunci = kunciBaru();
  const kertas = (total: number, s: string) => {
    const { versi: _v, ...nota } = muatanNota({ baris: [{ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "3" }] }, total);
    return { versi: 1, nomor_kertas: "LA-0457", tanggal_kertas: "2027-01-03", persetujuan_id: s, nota };
  };
  const total = (await aksi(k, KASIR, CV, "simpan_nota_kertas", kertas(1, kunciBaru()), jan("09:40"))).rincian.total as number;
  const sk = await mintaSetuju(k, KASIR, CV, "nota_kertas", { total_tampil: total, nomor_kertas: "LA-0457", tanggal_kertas: "2027-01-03",
    kunci_perangkat: kertasKunci, pelanggan_id: null }, jan("09:40"));
  ok(await aksi(k, KASIR, CV, "simpan_nota_kertas", kertas(total, sk), { ...jan("09:40"), kunci: kertasKunci }));
  // a stock adjustment
  const ss = await mintaSetuju(k, SENIOR, CV, "penyesuaian_stok", { barang_id: BRG.trip, arah: "kurang", qty: "1" }, jan("09:45"));
  ok(await aksi(k, SENIOR, CV, "sesuaikan_stok", { versi: 1, barang_id: BRG.trip, arah: "kurang", qty: "1", alasan: "Rusak uji", persetujuan_id: ss },
    jan("09:45")));

  // ---- purchases and supplier debt
  const beliOk = async (s: string, qty: string, harga: number, jam: string, lain: J = {}) =>
    ok(await beli(k, PEMILIK, CV, muatanBeli(s, BRG.trip, SJ.trip_lembar, qty, harga, { tanggal_nota: JAN, tanggal_terima: JAN, ...lain }),
      jan(jam))).pembelian as J;
  const p1 = await beliOk(SUP_NON, "2", 100000, "11:00");
  const p2 = await beliOk(SUP_PKP, "2", 100000, "11:01");
  const p3 = await beliOk(SUP_PKP, "2", 100000, "11:02");
  const p4 = await beliOk(SUP_NON, "1", 100000, "11:03");
  ok(await aksi(k, PEMILIK, CV, "catat_faktur_masukan", { versi: 1, pembelian_id: p2.id, jenis: "diterima", nomor_faktur: "0100002700000071",
    tanggal_faktur: JAN, dpp: 183333, ppn: 22000 }, jan("11:05")));
  ok(await aksi(k, PEMILIK, CV, "putuskan_ppn_masukan", { versi: 1, pembelian_id: p3.id, jenis: "dibebankan", alasan: "Faktur uji tidak ada" },
    jan("11:06")));
  const pg1 = { ...muatanBeli(SUP_NON, BRG.trip, SJ.trip_lembar, "3", 100000, { nomor_nota: p1.nomor_nota ?? nomorBaru(), tanggal_nota: JAN,
    tanggal_terima: JAN }), total_tampil: 300000 } as J;
  delete pg1.versi;
  const sp = await setuju(k, PEMILIK, CV, "koreksi_pembelian", { pengganti: pg1 }, p1.id, jan("11:10"));
  ok(await aksi(k, PEMILIK, CV, "koreksi_pembelian", { versi: 1, pembelian_id: p1.id, alasan: "Qty uji", persetujuan_id: sp, pengganti: pg1 },
    jan("11:10")));
  const sb = await setuju(k, PEMILIK, CV, "batalkan_pembelian", {}, p3.id, jan("11:12"));
  ok(await aksi(k, PEMILIK, CV, "batalkan_pembelian", { versi: 1, pembelian_id: p3.id, alasan: "Nota uji salah", persetujuan_id: sb }, jan("11:12")));
  const o = ok(await aksi(k, PEMILIK, CV, "simpan_pembagian_ongkir", { versi: 1, supplier_id: SUP_EKS, nomor_tagihan: nomorBaru("EKS"),
    tanggal_tagihan: JAN, jumlah: 50000, metode: "qty", cara_bayar: "tempo", pembelian_id: [p2.id] }, jan("11:15"))).pembagian_ongkir as J;
  const so = await setuju(k, PEMILIK, CV, "batalkan_pembagian_ongkir", {}, o.id, jan("11:16"));
  ok(await aksi(k, PEMILIK, CV, "batalkan_pembagian_ongkir", { versi: 1, pembagian_ongkir_id: o.id, alasan: "Tagihan uji salah", persetujuan_id: so },
    jan("11:16")));
  const mu = ok(await aksi(k, PEMILIK, CV, "catat_kas_keluar", { versi: 1, jenis: "pembelian_tunai", jumlah: 50000, catatan: "Beli paku uji" },
    jan("11:20"))).mutasi_uang.id as string;
  ok(await aksi(k, PEMILIK, CV, "kaitkan_kas_pembelian", { versi: 1, mutasi_uang_id: mu, pembelian_id: p4.id, jumlah: 50000 }, jan("11:21")));
  const ps = ok(await aksi(k, PEMILIK, CV, "bayar_supplier", { versi: 1, supplier_id: SUP_NON, tempat: "rekening", jumlah: 50000,
    alokasi: [{ pembelian_id: p4.id, jumlah: 50000 }] }, jan("11:22"))).pembayaran_supplier.id as string;
  const sbs = await setuju(k, PEMILIK, CV, "batalkan_pembayaran_supplier", {}, ps, jan("11:23"));
  ok(await aksi(k, PEMILIK, CV, "batalkan_pembayaran_supplier", { versi: 1, pembayaran_supplier_id: ps, alasan: "Salah uji", persetujuan_id: sbs },
    jan("11:23")));
  const seharusnya = (await k.query(`SELECT (s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u
      WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0))::bigint AS n FROM sesi_kas s WHERE s.id = $1`, [sesi])).rows[0].n;
  ok(await aksi(k, KASIR, CV, "tutup_sesi_kas", { versi: 1, sesi_kas_id: sesi, uang_dihitung: Number(seharusnya), catatan: null }, jan("17:00")));

  // ---- the stock count on 2027-01-06: two links (one opened and sent, one withdrawn), closed, approved; a second count cancelled
  const op = await mulaiOk(k, CV, { area: ["Gudang"], judul: "Opname log uji" }, pada("08:00", JAN6));
  const l1 = await buatTautan(k, CV, op, { nama_penghitung: "Andi Log Uji", area: ["Gudang"] }, pada("08:05", JAN6));
  const l2 = await buatTautan(k, CV, op, { nama_penghitung: "Budi Log Uji", area: ["Gudang"], hitung_ulang: true }, pada("08:06", JAN6));
  ok(l1);
  ok(l2);
  RAHASIA.push(l1.kode_tautan, l2.kode_tautan);
  const t1 = l1.data.tautan_hitung.id as string, t2 = l2.data.tautan_hitung.id as string;
  ok(await buka(k, CV, t1, pada("08:10", JAN6)));
  await kirimOk(k, CV, t1, [{ barang_id: BRG.kabel, satuan_jual_id: SJ.kabel_meter, qty: "190", area: "Gudang",
    diketik_pada: WIB("08:20", JAN6) }], pada("08:20", JAN6));
  ok(await tarik(k, CV, t2, pada("08:25", JAN6)));
  ok(await tutup(k, CV, op, pada("09:00", JAN6)));
  ok(await setujui(k, CV, op, pada("09:10", JAN6)));
  const op2 = await mulaiOk(k, CV, { area: ["Gudang"], judul: "Opname log uji batal" }, pada("10:00", JAN6));
  ok(await aksi(k, PEMILIK, CV, "batalkan_opname", { versi: 1, stok_opname_id: op2, alasan: "Salah mulai uji" }, pada("10:05", JAN6)));

  // ---- both stores on 2027-02-03 (TOKO2 sells from 2027-02-01): a two-store cart and TOKO2's own actions
  ok(await aksi(k, PEMILIK, CV, "buka_sesi_kas", { versi: 1, modal_awal: 300000 }, feb("08:00")));
  ok(await aksi(k, PEMILIK, TOKO2, "buka_sesi_kas", { versi: 1, modal_awal: 200000 }, feb("08:00")));
  const bagian = (toko: string, barang: string, satuan: string, qty: string, t: number) => {
    const { versi: _v, ...isi } = muatanNota({ baris: [{ barang_id: barang, satuan_jual_id: satuan, qty }], bayar: "transfer" }, t);
    return { toko_id: toko, ...isi, pembayaran: [{ metode: "transfer", jumlah: t, uang_diterima: null, referensi: "TRF-LA-K" }] };
  };
  ok(await aksi(k, PEMILIK, CV, "simpan_keranjang", { versi: 1, keranjang_id: kunciBaru(),
    bagian: [bagian(CV, BRG.kabel, SJ.kabel_meter, "2", 18000), bagian(TOKO2, BRG.cat, SJ.cat_kaleng, "1", 250000)] }, feb("09:00")));
  ok(await simpanNota(k, PEMILIK, TOKO2, { baris: [{ barang_id: BRG.cat, satuan_jual_id: SJ.cat_kaleng, qty: "1" }], bayar: "transfer" },
    feb("09:10")));
  ok(await aksi(k, PEMILIK, TOKO2, "simpan_barang", { versi: 1, barang: { id: BRG.cat, nama: "Cat Uji Putih 5 kg Baru" } }, feb("09:20")));
  ok(await aksi(k, PEMILIK, TOKO2, "ubah_harga", { versi: 1, harga: [{ satuan_jual_id: SJ.cat_kaleng, tingkat: "standar", harga: 255000 }] },
    feb("09:21")));
  ok(await aksi(k, PEMILIK, TOKO2, "simpan_syarat_pelanggan", { versi: 1, pelanggan_id: PLG1, tingkat_harga: "tukang" }, feb("09:22")));
  // the hashes the database holds for the links and devices are secrets too
  const h = await k.query(`SELECT kode_hash AS x FROM tautan_hitung UNION SELECT perangkat_hash FROM tautan_hitung
    UNION SELECT perangkat_kirim_hash FROM tautan_hitung UNION SELECT pin_hash FROM rahasia_pengguna`);
  RAHASIA.push(...h.rows.map((r) => r.x as string | null).filter((x): x is string => !!x), PONSEL1);
}, 240_000);
afterAll(async () => {
  await db?.tutup();
});

/** Every action of the dispatcher (_jalankan_badan's CASE in 0300_amplop.sql). */
const AMPLOP = readFileSync(new URL("../migrations/0300_amplop.sql", import.meta.url), "utf8");
const AKSI_AMPLOP = [...AMPLOP.matchAll(/^\s+WHEN '([a-z_]+)'\s+THEN RETURN _aksi_\1\(ctx, m\);$/gm)].map((m) => m[1]!).sort();
/** Tables whose rows are global by design: their audit rows carry toko_id NULL (4.3; the store is inside sesudah, or none). */
const TABEL_GLOBAL = ["pelanggan", "pengguna", "rahasia_pengguna"];
/** The two actions that write in more than one store by design (a two-store cart; an import whose column E names the store). */
const AKSI_DUA_TOKO = ["impor_barang", "simpan_keranjang"];
const POLA_KUNCI = /pin|hash|token|sandi|rahasia|secret|password/i;

interface BarisAudit { id: string; toko_id: string | null; uid: string; aksi: string; tabel: string; rekaman_id: string; sebelum: unknown;
  sesudah: unknown; jalur: string; kunci: string | null; permintaan_aksi_id: string | null; waktu: Date }
const semuaAudit = async (): Promise<BarisAudit[]> => (await k.query("SELECT * FROM log_audit ORDER BY waktu, id")).rows;

/** Every key path of a JSON value whose key looks like a secret, and every string value, with its path. */
function telusuri(v: unknown, jalan: string, kunci: { jalan: string; nilai: unknown }[], teks: { jalan: string; nilai: string }[]): void {
  if (typeof v === "string") teks.push({ jalan, nilai: v });
  else if (Array.isArray(v)) v.forEach((x, i) => telusuri(x, `${jalan}[${i}]`, kunci, teks));
  else if (v && typeof v === "object") {
    for (const [kk, x] of Object.entries(v)) {
      if (POLA_KUNCI.test(kk)) kunci.push({ jalan: `${jalan}.${kk}`, nilai: x });
      telusuri(x, `${jalan}.${kk}`, kunci, teks);
    }
  }
}

describe("(a) no secret in the log", () => {
  it("the run wrote PIN hashes, link codes and their hashes (the scan has something to find)", async () => {
    expect(RAHASIA.filter((x) => x.startsWith("v1$")).length).toBeGreaterThanOrEqual(4);
    expect(RAHASIA.filter((x) => /^[0-9a-f]{64}$/.test(x)).length).toBeGreaterThanOrEqual(3);
    expect(await k.query("SELECT count(*)::int AS n FROM log_audit WHERE tabel IN ('rahasia_pengguna', 'tautan_hitung', 'permintaan_persetujuan')")
      .then((r) => r.rows[0].n)).toBeGreaterThanOrEqual(10);
  });

  it("no sebelum / sesudah holds a secret, a 'v1$' string, or a secret-named key with a text or number value", async () => {
    const temuan: string[] = [];
    const rahasia = [...new Set(RAHASIA)];
    for (const a of await semuaAudit()) {
      const kunci: { jalan: string; nilai: unknown }[] = [];
      const teks: { jalan: string; nilai: string }[] = [];
      telusuri(a.sebelum, "sebelum", kunci, teks);
      telusuri(a.sesudah, "sesudah", kunci, teks);
      const label = `${a.aksi}/${a.tabel}`;
      for (const x of kunci) {
        // a flag (true/false/null) saying that a PIN changed is not a secret; any text or number under such a key is reported
        if (!(typeof x.nilai === "boolean" || x.nilai === null)) temuan.push(`${label} key ${x.jalan} = ${JSON.stringify(x.nilai)}`);
      }
      for (const x of teks) {
        if (x.nilai.includes("v1$")) temuan.push(`${label} ${x.jalan} looks like a PIN hash`);
        for (const r of rahasia) if (x.nilai.includes(r)) temuan.push(`${label} ${x.jalan} holds a secret`);
      }
      // keys too (a secret used as an object key)
      const s = `${JSON.stringify(a.sebelum)} ${JSON.stringify(a.sesudah)}`;
      for (const r of rahasia) if (s.includes(r) && !temuan.some((t) => t.startsWith(label))) temuan.push(`${label} holds a secret in a key`);
    }
    expect(temuan).toEqual([]);
  });

  it("the secret-named keys that do appear are the PIN flags only (simpan_pin: pin_diubah, pin_baru, booleans)", async () => {
    const ada = new Set<string>();
    for (const a of await semuaAudit()) {
      const kunci: { jalan: string; nilai: unknown }[] = [];
      telusuri(a.sebelum, "sebelum", kunci, []);
      telusuri(a.sesudah, "sesudah", kunci, []);
      for (const x of kunci) ada.add(`${a.aksi}/${a.tabel}:${x.jalan}:${typeof x.nilai}`);
    }
    expect([...ada].sort()).toEqual(["simpan_pin/rahasia_pengguna:sesudah.pin_baru:boolean", "simpan_pin/rahasia_pengguna:sesudah.pin_diubah:boolean"]);
  });
});

describe("(b) every successful action leaves a trail", () => {
  it("the dispatcher's list is read from 0300_amplop.sql (53 actions)", () => {
    expect(AKSI_AMPLOP.length).toBe(53);
    expect(AKSI_AMPLOP).toContain("simpan_nota");
  });

  it("this run called every action of the dispatcher, each with an ok answer", async () => {
    const r = await k.query("SELECT DISTINCT aksi FROM permintaan_aksi WHERE hasil = 'ok' ORDER BY 1");
    const dipanggil = r.rows.map((x) => x.aksi as string);
    expect(AKSI_AMPLOP.filter((a) => !dipanggil.includes(a))).toEqual([]);
  });

  it("each ok request has >= 1 row of its own, with its uid, aksi, jalur, kunci and time, on its store (NULL only for the global tables)", async () => {
    const p = await k.query(`SELECT id, aksi, uid_pemanggil, toko_id, jalur, kunci, dibuat_pada FROM permintaan_aksi WHERE hasil = 'ok'`);
    expect(p.rows.length).toBeGreaterThan(100);
    const per = new Map<string, BarisAudit[]>();
    for (const a of await semuaAudit()) if (a.permintaan_aksi_id) per.set(a.permintaan_aksi_id, [...(per.get(a.permintaan_aksi_id) ?? []), a]);
    const salah: string[] = [];
    for (const q of p.rows) {
      const baris = per.get(q.id) ?? [];
      if (baris.length === 0) { salah.push(`${q.aksi} ${q.id}: no audit row`); continue; }
      for (const a of baris) {
        const beda = [["uid", a.uid, q.uid_pemanggil], ["aksi", a.aksi, q.aksi], ["jalur", a.jalur, q.jalur], ["kunci", a.kunci, q.kunci],
          ["waktu", a.waktu.toISOString(), q.dibuat_pada.toISOString()]].filter(([, x, y]) => x !== y);
        for (const [kolom, x, y] of beda) salah.push(`${q.aksi}/${a.tabel}: ${kolom} ${x} <> ${y}`);
        if (a.toko_id === null && !TABEL_GLOBAL.includes(a.tabel)) salah.push(`${q.aksi}/${a.tabel}: toko_id NULL`);
        if (a.toko_id !== null && TABEL_GLOBAL.includes(a.tabel)) salah.push(`${q.aksi}/${a.tabel}: a global table on store ${a.toko_id}`);
      }
      // at least one row on the envelope store, unless every row of the call is a global one
      if (!baris.some((a) => a.toko_id === q.toko_id) && !baris.every((a) => a.toko_id === null)) {
        salah.push(`${q.aksi} ${q.id}: no row on the envelope store`);
      }
    }
    expect(salah).toEqual([]);
  });

  it("the global-by-design actions: the rows with toko_id NULL are of users, PINs and customers only", async () => {
    const r = await k.query("SELECT DISTINCT aksi, tabel FROM log_audit WHERE toko_id IS NULL ORDER BY 1, 2");
    expect(r.rows.map((x) => `${x.aksi}/${x.tabel}`)).toEqual(["catat_coba_pin/rahasia_pengguna", "impor_pelanggan/pelanggan",
      "simpan_pelanggan/pelanggan", "simpan_pengguna/pengguna", "simpan_pin/rahasia_pengguna"]);
  });

  it("at the real clock (routes A and S): waktu is the transaction's now()", async () => {
    for (const [fn, nama, uid, m] of [["jalankan_aksi", "simpan_toko", PEMILIK, { versi: 1, telepon: "0210000010" }],
      ["jalankan_aksi_server", "catat_coba_pin", KASIR, { versi: 1, berhasil: true, tujuan_uid: PEMILIK }]] as const) {
      const kunci = kunciBaru();
      await k.query("BEGIN");
      try {
        const now = (await k.query("SELECT now() AS t")).rows[0].t as Date;
        const j = (await k.query(`SELECT ${fn}($1, $2, $3::uuid, $4::uuid, $5::jsonb) AS j`, [nama, uid, CV, kunci, JSON.stringify(m)])).rows[0].j;
        expect(j.ok, JSON.stringify(j)).toBe(true);
        const a = await k.query("SELECT uid, aksi, jalur, waktu, toko_id FROM log_audit WHERE kunci = $1", [kunci]);
        expect(a.rows).toEqual([{ uid, aksi: nama, jalur: fn === "jalankan_aksi" ? "A" : "S", waktu: now,
          toko_id: nama === "simpan_toko" ? CV : null }]);
        await k.query("COMMIT");
      } catch (e) {
        await k.query("ROLLBACK");
        throw e;
      }
    }
  });
});

describe("(c) edits keep the value before and after", () => {
  it.each(["barang", "pelanggan", "supplier", "pengguna", "keanggotaan"])("%s: sebelum holds the old value, sesudah the new one", async (nama) => {
    const u = UBAH[nama]!;
    const r = await k.query(`SELECT a.tabel, a.rekaman_id, a.sebelum, a.sesudah FROM log_audit a JOIN permintaan_aksi p ON p.id = a.permintaan_aksi_id
      WHERE p.kunci = $1 AND a.tabel = $2`, [u.kunci, u.tabel]);
    expect(r.rows).toHaveLength(1);
    const a = r.rows[0];
    expect([a.rekaman_id, a.sebelum?.[u.kolom], a.sesudah?.[u.kolom]]).toEqual([u.rekaman, u.lama, u.baru]);
  });

  it("ubah_harga: sesudah holds the new price; the old one is still in harga (append-only), older", async () => {
    const r = await k.query(`SELECT a.tabel, a.sebelum, a.sesudah, a.toko_id FROM log_audit a JOIN permintaan_aksi p ON p.id = a.permintaan_aksi_id
      WHERE p.kunci = $1`, [hargaUbah.kunci]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ tabel: "harga", sebelum: null, toko_id: CV });
    expect(r.rows[0].sesudah).toEqual([expect.objectContaining({ satuan_jual_id: hargaUbah.satuan, tingkat: "standar", harga: hargaUbah.baru })]);
    const h = await k.query("SELECT harga::int AS harga FROM harga WHERE satuan_jual_id = $1 AND tingkat = 'standar' ORDER BY dibuat_pada",
      [hargaUbah.satuan]);
    expect(h.rows.map((x) => x.harga)).toEqual([hargaUbah.lama, hargaUbah.baru]);
  });
});

describe("(d) store separation", () => {
  it("an action in one store writes no row with the other store's id (the two-store actions aside)", async () => {
    const r = await k.query(`SELECT a.aksi, a.tabel, p.toko_id AS amplop, a.toko_id FROM log_audit a JOIN permintaan_aksi p ON p.id = a.permintaan_aksi_id
      WHERE a.toko_id IS NOT NULL AND a.toko_id <> p.toko_id AND NOT (a.aksi = ANY ($1))`, [AKSI_DUA_TOKO]);
    expect(r.rows).toEqual([]);
    // both stores have rows of their own
    const n = await k.query("SELECT toko_id, count(*)::int AS n FROM log_audit WHERE toko_id IS NOT NULL GROUP BY 1 ORDER BY 1");
    expect(n.rows.map((x) => x.toko_id)).toEqual([CV, TOKO2].sort());
  });

  it("TOKO2's own calls wrote TOKO2 rows (or global ones) only", async () => {
    const r = await k.query(`SELECT DISTINCT a.toko_id FROM log_audit a JOIN permintaan_aksi p ON p.id = a.permintaan_aksi_id
      WHERE p.toko_id = $1 ORDER BY 1`, [TOKO2]);
    expect(r.rows.map((x) => x.toko_id)).toEqual([TOKO2]);
  });

  it("the two-store cart, sent in the CV: each nota's row is on the nota's own store", async () => {
    const r = await k.query(`SELECT a.toko_id, n.toko_id AS nota_toko FROM log_audit a JOIN nota n ON n.id::text = a.rekaman_id
      WHERE a.aksi = 'simpan_keranjang' AND a.tabel = 'nota'`);
    expect(r.rows).toHaveLength(2);
    for (const x of r.rows) expect(x.toko_id).toBe(x.nota_toko);
    expect(r.rows.map((x) => x.toko_id).sort()).toEqual([CV, TOKO2].sort());
    const s = await k.query(`SELECT DISTINCT a.toko_id FROM log_audit a WHERE a.aksi = 'simpan_keranjang' ORDER BY 1`);
    expect(s.rows.map((x) => x.toko_id)).toEqual([CV, TOKO2].sort());
  });

  it("a CV-only import (column E = CV) writes CV rows only", async () => {
    const r = await k.query("SELECT DISTINCT toko_id FROM log_audit WHERE aksi = 'impor_barang'");
    expect(r.rows.map((x) => x.toko_id)).toEqual([CV]);
  });
});

// [rev 3.15, decision 285] VLogAudit (schema.gql, read by LogAudit): toko_lihat is the store whose owner sees a row.
// The global rows of users and PINs carry the store they happened in inside their JSON (sesudah.toko_id), so a
// filter on toko_id alone gave the CV's owner TOKO2's user edits, PIN changes and PIN tries. This block runs last,
// in one transaction rolled back after it, so the checks above see the log of the run only.
describe("(e) VLogAudit: the store whose owner sees each row", () => {
  const SKEMA = readFileSync(new URL("../../dataconnect/schema/schema.gql", import.meta.url), "utf8");
  /** The view's SQL as Data Connect deploys it (as utang.test.ts reads its views). */
  const sqlView = (): string => {
    const m = /type VLogAudit @view\(sql: """([\s\S]*?)"""\)/.exec(SKEMA);
    if (!m) throw new Error("view VLogAudit tidak ada di schema.gql");
    return m[1]!;
  };
  const lihat = async (where = "true", args: unknown[] = []): Promise<J[]> =>
    (await k.query(`SELECT * FROM (${sqlView()}) v WHERE ${where} ORDER BY v.waktu, v.id`, args)).rows;
  /** The LogAudit filter of baca.gql for one store. */
  const UNTUK = "(v.toko_lihat = $1 OR v.toko_lihat IS NULL)";
  const DUA = "uid-log-dua-uji";
  /** Rows written straight into log_audit with odd JSON: [label, sebelum, sesudah, expected toko_lihat]. */
  const ANEH: [string, unknown, unknown, string | null][] = [
    ["teks-bukan-uuid", null, { toko_id: "bukan-uuid" }, null],
    ["uuid-tanpa-tanda", null, { toko_id: TOKO2.replace(/-/g, "") }, null],
    ["uuid-berkurung", null, { toko_id: `{${TOKO2}}` }, null],
    ["uuid-berspasi", null, { toko_id: ` ${TOKO2}` }, null],
    ["uuid-baris-baru", null, { toko_id: `${TOKO2}\n` }, null],
    ["angka", null, { toko_id: 5 }, null],
    ["objek", null, { toko_id: { id: TOKO2 } }, null],
    ["daftar-toko", null, { toko_id: [TOKO2] }, null],
    ["toko-null", null, { toko_id: null }, null],
    ["json-teks", "teks biasa", TOKO2, null],
    ["json-daftar", [TOKO2], [{ toko_id: TOKO2 }], null],
    ["json-null", "null-json", "null-json", null],
    ["huruf-besar", null, { toko_id: "ABCDEF01-0000-4000-8000-0000000000AB" }, "abcdef01-0000-4000-8000-0000000000ab"],
    ["sebelum-saja", { toko_id: CV }, { toko_id: "bukan-uuid" }, CV],
    ["sesudah-menang", { toko_id: CV }, { toko_id: TOKO2 }, TOKO2],
  ];

  beforeAll(async () => {
    await k.query("BEGIN");
    // TOKO2's own user, membership, PIN and PIN tries (jalur T at fixed times; the server function's calls in real life)
    ok(await aksi(k, PEMILIK, TOKO2, "simpan_pengguna", { versi: 1, uid: DUA, nama: "Senior Dua Log Uji" }, feb("10:00")));
    ok(await aksi(k, PEMILIK, TOKO2, "ubah_keanggotaan", { versi: 1, pengguna_uid: DUA, peran: "kasir_senior" }, feb("10:01")));
    ok(await aksi(k, PEMILIK, TOKO2, "simpan_pengguna", { versi: 1, uid: DUA, nama: "Senior Dua Log Uji Baru" }, feb("10:02")));
    ok(await aksi(k, PEMILIK, TOKO2, "simpan_pin", { versi: 1, pin_hash: HASH_PIN("e"), pengguna_uid: DUA }, feb("10:03")));
    ok(await aksi(k, DUA, TOKO2, "catat_coba_pin", { versi: 1, berhasil: false, tujuan_uid: PEMILIK }, feb("10:04")));
    ok(await aksi(k, DUA, TOKO2, "catat_coba_pin", { versi: 1, berhasil: true, tujuan_uid: PEMILIK }, feb("10:05")));
    // odd JSON no action writes today: the view must never raise on it ('null-json' stands for the JSON null)
    await k.query("SELECT set_config('pos.rutin', 'uji', true)");
    for (const [label, sebelum, sesudah] of ANEH) {
      const j = (x: unknown) => (x === null ? null : x === "null-json" ? "null" : JSON.stringify(x));
      await k.query(`INSERT INTO log_audit (id, toko_id, uid, aksi, tabel, rekaman_id, sebelum, sesudah, jalur, kunci, permintaan_aksi_id, waktu)
        VALUES (gen_random_uuid(), NULL, 'uid-uji-aneh', 'uji_json', 'uji_json', $1, $2::jsonb, $3::jsonb, 'T', NULL, NULL, $4)`,
      [label, j(sebelum), j(sesudah), WIB("12:00", FEB)]);
    }
  }, 60_000);
  afterAll(async () => {
    await k.query("ROLLBACK");
  });

  it("holds every log_audit row with every column as stored (a customer's identity number as its last 4 digits, rev 3.29), plus toko_lihat", async () => {
    const tabel = (await k.query("SELECT * FROM log_audit ORDER BY waktu, id")).rows;
    const v = await lihat();
    expect(v.length).toBe(tabel.length);
    const no = (j: unknown): string | null => { const n = (j as { nomor_identitas?: unknown } | null)?.nomor_identitas; return typeof n === "string" ? n : null; };
    const tutup = (j: unknown, t: string, lain: unknown, sesudah: boolean): unknown => {
      const n = no(j), l = no(lain);
      if (t !== "pelanggan" || n === null) return j;
      const tanda = sesudah && l !== null && l !== n && l.slice(-4) === n.slice(-4) ? " (diubah)" : "";
      return { ...(j as object), nomor_identitas: "…" + n.slice(-4) + tanda };
    };
    expect(v.map(({ toko_lihat: _t, ...x }) => x)).toEqual(tabel.map((x) => ({ ...x, sebelum: tutup(x.sebelum, x.tabel, x.sesudah, false), sesudah: tutup(x.sesudah, x.tabel, x.sebelum, true) })));
    expect(Object.keys(v[0]!).sort()).toEqual([...Object.keys(tabel[0]), "toko_lihat"].sort());
  });

  it("a row with a store keeps it: toko_lihat = toko_id", async () => {
    expect((await lihat("v.toko_id IS NOT NULL AND v.toko_lihat IS DISTINCT FROM v.toko_id")).length).toBe(0);
    expect((await lihat("v.toko_id IS NOT NULL")).length).toBeGreaterThan(100);
  });

  it("user edits, PIN changes and PIN tries (toko_id NULL) show to the store they happened in", async () => {
    const r = (await k.query(`SELECT p.toko_id AS amplop, v.aksi, v.toko_id, v.toko_lihat FROM (${sqlView()}) v
      JOIN permintaan_aksi p ON p.id = v.permintaan_aksi_id WHERE v.tabel IN ('pengguna', 'rahasia_pengguna')`)).rows;
    expect(r.length).toBeGreaterThan(10);
    for (const x of r) expect([x.aksi, x.toko_id, x.toko_lihat]).toEqual([x.aksi, null, x.amplop]);
    const aksiDi = (toko: string) => [...new Set(r.filter((x) => x.amplop === toko).map((x) => x.aksi as string))].sort();
    expect(aksiDi(TOKO2)).toEqual(["catat_coba_pin", "simpan_pengguna", "simpan_pin"]);
    expect(aksiDi(CV)).toEqual(["catat_coba_pin", "simpan_pengguna", "simpan_pin"]);
  });

  it("the CV's filter excludes TOKO2's user and PIN rows (the old toko_id filter let them in); TOKO2's filter holds them", async () => {
    const dua = (await k.query(`SELECT a.id FROM log_audit a JOIN permintaan_aksi p ON p.id = a.permintaan_aksi_id
      WHERE p.toko_id = $1 AND a.tabel IN ('pengguna', 'rahasia_pengguna')`, [TOKO2])).rows.map((x) => x.id as string);
    expect(dua.length).toBe(5);
    const idCv = (await lihat(UNTUK, [CV])).map((x) => x.id as string);
    const idDua = (await lihat(UNTUK, [TOKO2])).map((x) => x.id as string);
    expect(dua.filter((x) => idCv.includes(x))).toEqual([]);
    expect(dua.filter((x) => !idDua.includes(x))).toEqual([]);
    const lama = (await lihat("(v.toko_id = $1 OR v.toko_id IS NULL)", [CV])).map((x) => x.id as string);
    expect(dua.filter((x) => lama.includes(x))).toEqual(dua);
    // and the other way: no CV user or PIN row reaches TOKO2's owner
    const cv = (await k.query(`SELECT a.id FROM log_audit a JOIN permintaan_aksi p ON p.id = a.permintaan_aksi_id
      WHERE p.toko_id = $1 AND a.tabel IN ('pengguna', 'rahasia_pengguna')`, [CV])).rows.map((x) => x.id as string);
    expect(cv.length).toBeGreaterThan(5);
    expect(cv.filter((x) => idDua.includes(x))).toEqual([]);
    // each store's read holds rows of that store or of none
    for (const [toko, baris] of [[CV, await lihat(UNTUK, [CV])], [TOKO2, await lihat(UNTUK, [TOKO2])]] as const) {
      expect(new Set(baris.map((x) => x.toko_lihat))).toEqual(new Set([toko, null]));
    }
  });

  it("[rev 3.29] a customer row shows the identity number as its last 4 digits only, before and after; the table keeps the full number", async () => {
    const p = await lihat("v.tabel = 'pelanggan' AND v.sesudah ->> 'nama' = 'PT Log Uji Faktur'");
    expect(p.length).toBeGreaterThanOrEqual(1);
    for (const x of p) {
      expect((x.sesudah as { nomor_identitas: string }).nomor_identitas).toBe("…2345");
      expect(JSON.stringify(x)).not.toContain("0123456789012345");
    }
    const asli = await k.query("SELECT count(*)::int AS n FROM log_audit WHERE tabel = 'pelanggan' AND sesudah ->> 'nomor_identitas' = '0123456789012345'");
    expect(asli.rows[0].n).toBeGreaterThanOrEqual(1);
    // a change that keeps the last 4 characters is still seen as a change (the row is taken back: the log itself is append-only)
    await k.query("SAVEPOINT sama4");
    await k.query(`INSERT INTO log_audit (id, toko_id, uid, aksi, tabel, rekaman_id, sebelum, sesudah, jalur, kunci, permintaan_aksi_id, waktu)
      VALUES (gen_random_uuid(), NULL, 'uid-uji-aneh', 'uji_json', 'pelanggan', 'uji-sama-4', $1::jsonb, $2::jsonb, 'T', NULL, NULL, $3)`,
    [JSON.stringify({ nomor_identitas: "1111111111111234" }), JSON.stringify({ nomor_identitas: "2222222222221234" }), WIB("12:30", FEB)]);
    const sama = (await lihat("v.rekaman_id = 'uji-sama-4'"))[0]!;
    expect(sama.sebelum).toEqual({ nomor_identitas: "…1234" });
    expect(sama.sesudah).toEqual({ nomor_identitas: "…1234 (diubah)" });
    await k.query("ROLLBACK TO SAVEPOINT sama4");
    // a row without the number (NULL) is left as it is
    const kosong = await lihat("v.tabel = 'pelanggan' AND v.sesudah -> 'nomor_identitas' = 'null'::jsonb");
    for (const x of kosong) expect((x.sesudah as { nomor_identitas: null }).nomor_identitas).toBeNull();
  });

  it("a customer row names no store: toko_lihat NULL, shown to both; the only action rows without a store are customers'", async () => {
    const p = await lihat("v.tabel = 'pelanggan'");
    expect(p.length).toBeGreaterThanOrEqual(3);
    for (const x of p) expect(x.toko_lihat).toBeNull();
    const r = await k.query(`SELECT DISTINCT v.tabel FROM (${sqlView()}) v WHERE v.toko_lihat IS NULL AND v.aksi <> 'uji_json' ORDER BY 1`);
    expect(r.rows.map((x) => x.tabel)).toEqual(["pelanggan"]);
  });

  it("odd JSON never raises: only a uuid-shaped toko_id text (any case) counts, sesudah before sebelum", async () => {
    const r = await lihat("v.aksi = 'uji_json'");
    expect(Object.fromEntries(r.map((x) => [x.rekaman_id, x.toko_lihat]))).toEqual(Object.fromEntries(ANEH.map(([label, , , hasil]) => [label, hasil])));
    expect(r.length).toBe(ANEH.length);
    // the filters run over those rows too
    expect((await lihat(`${UNTUK} AND v.aksi = 'uji_json'`, [CV])).map((x) => x.rekaman_id)).not.toContain("sesudah-menang");
  });
});
