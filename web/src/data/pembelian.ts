// Pure helpers of the purchase screens (4.6-4.8): the tax row in force on a nota date, the total the
// database will compute (hitungPembelian of @pos/hitung, the SQL twin's TS form, so screen and database
// agree to the rupiah), the payloads the screens send, and the tarik proposal of a payment reversal.
// No cost is invented here: every figure comes from the reads or from hitungPembelian.
import { GalatHitung, type HasilHitungPembelian, hitungPembelian } from "@pos/hitung";
import type { PembayaranSupplierBaris, PembelianDetail, PengaturanPajakBaris, TagihanSupplier } from "./jenis.ts";

/** One line of the entry form. */
export interface BarisFormBeli {
  kunci: string;
  barangId: string;
  satuanJualId: string;
  kode: string;
  nama: string;
  satuan: string;
  /** satuan_jual.isi (base units per unit bought) */
  isi: string;
  /** the payload form of the quantity ("2.5"), or null while what was typed is not a quantity */
  qty: string | null;
  qtyTeks: string;
  harga: number;
  /** [rev 3.50] (decision 358) the PO line this line receives (a purchase that realises a PO); absent or null = none */
  poBarisId?: string | null;
}

export interface FakturForm {
  nomor: string;
  tanggal: string;
  dpp: number;
  ppn: number;
  npwp: string;
  /** [rev 3.56] the user changed this box, also to an unreadable text: the figure no longer follows the purchase's lines (ikutHitungan); never sent */
  dppDiketik?: boolean;
  ppnDiketik?: boolean;
}

/** The entry form (simpan_pembelian, and koreksi_pembelian's pengganti). */
export interface FormBeli {
  supplierId: string;
  /** asked only while the supplier's PKP is not known (supplier.pkp null) */
  supplierPkp: boolean | null;
  nomorNota: string;
  tanggalNota: string;
  tanggalTerima: string;
  caraBayar: "tunai" | "tempo";
  /** "" = the supplier's terms (the database fills it) */
  jatuhTempo: string;
  hargaTermasukPpn: boolean;
  baris: BarisFormBeli[];
  faktur: FakturForm | null;
  kasTunai: { mutasiUangId: string; jumlah: number }[];
  /** [rev 3.56] `diketik`: the user changed the box, also to an unreadable text (ikutHitungan); `takTerbaca`: it holds such a text now; never sent */
  bayar: { tempat: "laci" | "rekening"; jumlah: number; referensi: string; diketik?: boolean; takTerbaca?: boolean } | null;
  catatan: string;
  /** [rev 3.50] (decision 358) the approved purchase order this purchase realises; absent or null = none */
  poId?: string | null;
}

/**
 * 4.6 step 8: the store's pengaturan_pajak row in force on the nota date (berlaku_mulai <= date, newest
 * berlaku_mulai then newest dibuat_pada), pkp_pembeli = its pkp; with none, the earliest row's parameters
 * and pkp_pembeli false. null when the store has no row at all (PENGATURAN_PAJAK_TIDAK_ADA).
 */
export function pajakBerlaku(daftar: readonly PengaturanPajakBaris[], tanggal: string): { baris: PengaturanPajakBaris; pkpPembeli: boolean } | null {
  const berlaku = [...daftar].filter((p) => p.berlakuMulai <= tanggal)
    .sort((a, b) => b.berlakuMulai.localeCompare(a.berlakuMulai) || b.dibuatPada.localeCompare(a.dibuatPada))[0];
  if (berlaku) return { baris: berlaku, pkpPembeli: berlaku.pkp };
  const awal = [...daftar].sort((a, b) => a.berlakuMulai.localeCompare(b.berlakuMulai) || a.dibuatPada.localeCompare(b.dibuatPada))[0];
  return awal ? { baris: awal, pkpPembeli: false } : null;
}

export type Pratinjau = { ok: true; hasil: HasilHitungPembelian } | { ok: false; kode: string; rincian: Record<string, unknown> | null };

/** The total the database will compute for this form (4.6 step 10), or the refusal it would give. */
export function pratinjauPembelian(pajak: readonly PengaturanPajakBaris[], f: Pick<FormBeli, "tanggalNota" | "hargaTermasukPpn" | "baris">,
  supplierPkp: boolean | null): Pratinjau {
  if (supplierPkp === null) return { ok: false, kode: "SUPPLIER_PKP_BELUM_DIKETAHUI", rincian: null };
  const p = pajakBerlaku(pajak, f.tanggalNota);
  if (!p) return { ok: false, kode: "PENGATURAN_PAJAK_TIDAK_ADA", rincian: null };
  const salah = f.baris.findIndex((b) => b.qty === null);
  if (salah >= 0) return { ok: false, kode: "QTY_TIDAK_VALID", rincian: { baris: salah + 1 } };
  try {
    return {
      ok: true,
      hasil: hitungPembelian({
        pajak: { pkp: p.pkpPembeli, aturan_pembulatan: p.baris.aturanPembulatan, tarif_ppn_bp: p.baris.tarifPpnBp, dpp_pembilang: p.baris.dppPembilang,
          dpp_penyebut: p.baris.dppPenyebut },
        supplier_pkp: supplierPkp, harga_termasuk_ppn: f.hargaTermasukPpn,
        baris: f.baris.map((b) => ({ qty: b.qty!, isi: b.isi, harga_satuan: b.harga })),
      }),
    };
  } catch (e) {
    if (e instanceof GalatHitung) return { ok: false, kode: e.kode, rincian: e.rincian ?? null };
    throw e;
  }
}

/**
 * [rev 3.56] The figures the app filled in follow the lines until the user changes the box in any way: the amount paid now is the current
 * total, the faktur's DPP and PPN are the current preview's. 0 while the lines cannot be computed. A figure the user typed is kept; for an
 * unreadable text the figure stands still, so that the text stays in its box (InputUang) and holds the save back.
 */
export function ikutHitungan(f: FormBeli, pratinjau: Pratinjau | null): FormBeli {
  const h = pratinjau?.ok ? pratinjau.hasil : null;
  return {
    ...f,
    bayar: f.bayar && !f.bayar.diketik ? { ...f.bayar, jumlah: h?.total ?? 0 } : f.bayar,
    faktur: f.faktur ? { ...f.faktur, ...(f.faktur.dppDiketik ? {} : { dpp: h?.dpp_nilai_lain ?? 0 }), ...(f.faktur.ppnDiketik ? {} : { ppn: h?.ppn ?? 0 }) } : null,
  };
}

const teks = (s: string): string | null => (s.trim() ? s.trim() : null);

/**
 * The simpan_pembelian payload of a form (4.6). Deterministic, with no undefined key, so the payload a
 * senior's approval was asked for (rincian = this without versi and persetujuan_id) is exactly the one sent.
 * `pengganti` gives koreksi_pembelian's replacement (no versi, no bayar).
 */
export function muatanPembelian(f: FormBeli, totalTampil: number, opsi: { supplierPkpDiketahui: boolean; dokumenLain?: boolean; pengganti?: boolean } ): Record<string, unknown> {
  const m: Record<string, unknown> = {
    ...(opsi.pengganti ? {} : { versi: 1 }),
    supplier_id: f.supplierId,
    supplier_pkp: opsi.supplierPkpDiketahui ? null : f.supplierPkp,
    nomor_nota: f.nomorNota.trim(),
    tanggal_nota: f.tanggalNota,
    tanggal_terima: f.tanggalTerima,
    cara_bayar: f.caraBayar,
    jatuh_tempo: f.caraBayar === "tempo" && f.jatuhTempo ? f.jatuhTempo : null,
    harga_termasuk_ppn: f.hargaTermasukPpn,
    // [rev 3.50] (decision 358) po_baris_id only on a purchase that names its PO (an older payload carries neither key)
    baris: f.baris.map((b) => ({ barang_id: b.barangId, satuan_jual_id: b.satuanJualId, qty: b.qty, harga_satuan: b.harga,
      ...(f.poId ? { po_baris_id: b.poBarisId ?? null } : {}) })),
    total_tampil: totalTampil,
    faktur: f.faktur ? {
      nomor_faktur: f.faktur.nomor.trim(), tanggal_faktur: f.faktur.tanggal, dpp: f.faktur.dpp, ppn: f.faktur.ppn,
      npwp_penjual: teks(f.faktur.npwp),
    } : null,
    kas_tunai: f.kasTunai.map((k) => ({ mutasi_uang_id: k.mutasiUangId, jumlah: k.jumlah })),
    catatan: teks(f.catatan),
  };
  if (!opsi.pengganti) m.bayar = f.bayar ? { tempat: f.bayar.tempat, jumlah: f.bayar.jumlah, referensi: teks(f.bayar.referensi) } : null;
  if (opsi.dokumenLain) m.dokumen_lain_dikonfirmasi = true;
  if (f.poId) m.po_id = f.poId;
  return m;
}

/**
 * A form filled from a stored purchase (the Koreksi screen starts from the old purchase). [rev 3.50] (decision 363) With the old purchase's
 * PO link: its po_id and each line's po_baris_id, so the replacement names the same PO and lines (koreksi_pembelian step 2a refuses a
 * replacement that drops or adds the PO, or leaves a linked PO line unlinked).
 */
export function formDariPembelian(p: PembelianDetail, hari: string): FormBeli {
  return {
    supplierId: p.supplierId, supplierPkp: p.supplierPkp, nomorNota: p.nomorNota, tanggalNota: p.tanggalNota, tanggalTerima: p.tanggalTerima,
    caraBayar: p.caraBayar, jatuhTempo: p.caraBayar === "tempo" ? p.jatuhTempo : "", hargaTermasukPpn: p.hargaTermasukPpn,
    baris: p.baris.map((b, i) => ({
      kunci: `${hari}-${i}`, barangId: b.barangId, satuanJualId: b.satuanJualId, kode: b.kodeBarang, nama: b.namaBarang, satuan: b.satuan,
      isi: b.isi, qty: b.qty, qtyTeks: b.qty.replace(".", ","), harga: b.hargaSatuan, poBarisId: b.poBarisId,
    })),
    faktur: null, kasTunai: [], bayar: null, catatan: p.catatan ?? "", poId: p.poId,
  };
}

/** The bill an entry of alokasi/kredit/tarik names. */
export const dokTagihan = (t: Pick<TagihanSupplier, "pembelianId" | "pembagianOngkirId">) =>
  (t.pembelianId ? { pembelian_id: t.pembelianId } : { pembagian_ongkir_id: t.pembagianOngkirId });

/**
 * The tarik proposal after PEMBAYARAN_SUDAH_DIPINDAH (4.8 batalkan_pembayaran_supplier step 6), a
 * [Builder decision]: each allocation of the payment is taken back from where its money is now. A bill
 * the database names as moved gives its amount to the bills it was moved to (in order, each up to its
 * credit when that bill is reversed, else up to what it holds), and what is left stays on the bill itself.
 * The owner can edit every amount before sending; the database checks the sums (TARIK_TIDAK_SAMA,
 * TARIK_LEBIH_DARI_KREDIT). [rev 3.8] (decision 225) `tagihan` must hold every bill of the supplier, settled ones
 * included (TagihanSupplierSemua): a bill the money moved to may be paid off, and an unknown bill has no room.
 */
export function usulTarik(bayar: PembayaranSupplierBaris, dipindah: { id: string; dipindah_ke: string[] }[], tagihan: readonly TagihanSupplier[]):
  { tagihanId: string; pembelianId: string | null; pembagianOngkirId: string | null; nomor: string; dibalik: boolean; jumlah: number }[] {
  const keluar = new Map<string, number>();
  const cari = (idT: string) => tagihan.find((t) => t.tagihanId === idT);
  const tambah = (idT: string, j: number) => { if (j > 0) keluar.set(idT, (keluar.get(idT) ?? 0) + j); };
  for (const a of bayar.alokasi) {
    const idT = (a.pembelianId ?? a.pembagianOngkirId)!;
    let sisa = a.jumlah;
    const d = dipindah.find((x) => x.id === idT);
    for (const ke of d?.dipindah_ke ?? []) {
      if (sisa <= 0) break;
      const t = cari(ke);
      const ruang = t ? (t.dibalik ? Math.max(-t.sisa, 0) : Math.max(t.dibayar - (keluar.get(ke) ?? 0), 0)) : 0;
      const j = Math.min(sisa, ruang);
      tambah(ke, j);
      sisa -= j;
    }
    tambah(idT, sisa);
  }
  return [...keluar.entries()].map(([idT, jumlah]) => {
    const t = cari(idT);
    const a = bayar.alokasi.find((x) => (x.pembelianId ?? x.pembagianOngkirId) === idT);
    return {
      tagihanId: idT, pembelianId: t?.pembelianId ?? a?.pembelianId ?? null, pembagianOngkirId: t?.pembagianOngkirId ?? a?.pembagianOngkirId ?? null,
      nomor: t?.nomor ?? idT.slice(0, 8), dibalik: t?.dibalik ?? false, jumlah,
    };
  });
}

/** The cells of one sheet row as impor_supplier takes them: text or number, blank cells left out. */
export type SelImpor = string | number;

/**
 * Rows of the template sheet "Supplier" (row 1 the header, data from row 2; columns A..I) into the
 * impor_supplier rows `{baris, a..i}`. Column J (Cek) and anything after it is never sent.
 */
export function barisImporSupplier(sel: readonly (readonly (SelImpor | null)[])[]): Record<string, unknown>[] {
  const huruf = ["a", "b", "c", "d", "e", "f", "g", "h", "i"];
  const hasil: Record<string, unknown>[] = [];
  sel.forEach((r, i) => {
    if (i === 0) return;
    const o: Record<string, unknown> = { baris: i + 1 };
    let ada = false;
    huruf.forEach((h, k) => {
      const v = r[k];
      if (v === null || v === undefined || v === "") return;
      o[h] = v;
      ada = true;
    });
    if (ada) hasil.push(o);
  });
  return hasil;
}
