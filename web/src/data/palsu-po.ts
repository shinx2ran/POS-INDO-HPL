// [rev 3.50] (decisions 352-358) The purchase order of the fake backend: simpan_po, putuskan_po, batalkan_po and tutup_po
// (0465_aksi_po.sql), the computed status (_status_po: the ending row, else menunggu without an approval, else selesai when every line's
// received base quantity reached the ordered one, else disetujui), the received quantity (_diterima_po_baris: the linked lines of ACTIVE
// purchases, jenis 'pembelian' with no reversal, so a reversal or a Koreksi gives the quantity back), the numbering
// (<awalan_nota>-PO-<YYMM>-<n>, n = the store's POs of that WIB month + 1, three digits), the reads (DaftarPo, DetailPo, PoMenunggu: VPo
// and VPoBaris, the caller checks class pembelian), and step 9a of simpan_pembelian (decision 358: the realisation's hard refusals and the
// "matches" rule that lets the admin's or the senior's purchase save without the owner's approval).
// [rev 3.50] Review fixes (decisions 359-362): the PO keeps the supplier's PKP (supplier_pkp) and each line its unit's isi; a receipt while
// the supplier's PKP is another, a nota dated before the PO, or a unit whose isi changed since is a difference; the received quantity in
// the unit ordered is the base quantity over the PO line's isi; a Koreksi replacement keeps its PO also when complete or closed (a closed
// PO is the difference 'status').
// [Builder decision] The fake is not the authority: no store lock (one action runs at a time here), no audit rows; a refused action is
// rolled back by the adapter (palsu.ts cadangkan), as the database does. All data is invented.
import { GalatHitung, hitungPembelian } from "@pos/hitung";
import { PERAN_AKSI, type Aksi, type StatusPo } from "@pos/kontrak";
import type { Toko } from "./jenis.ts";
import type { BeliPalsu, PembelianPalsu } from "./palsu-beli.ts";
import { type BarangPalsu, bb, type Ctx, type M, milli, type SatuanPalsu, Tolak } from "./palsu-dasar.ts";
import { bacaBilangan, bacaPilihan, bacaTeks, bacaUuid } from "./palsu-keuangan.ts";
import type { TokoLain } from "./palsu-pengaturan.ts";
import { teks3 } from "./palsu-stok.ts";
import type { FilterPo, KopPo, PoBaris, PoDetail, PoRingkas } from "./po.ts";

const salah = (kolom: string) => new Tolak("MUATAN_TIDAK_VALID", { kolom });
const QTY = /^[0-9]{1,11}(\.[0-9]{1,3})?$/;

export interface IndukPo {
  readonly toko: Toko[];
  readonly barang: BarangPalsu[];
  readonly beli: PembelianPalsu;
  /** the store's settings row (alamat, telepon, npwp, awalan_nota) */
  tokoLain(toko: string): Pick<TokoLain, "alamat" | "telepon" | "npwp" | "awalanNota">;
  idBaru(awal: string): string;
  /** pengguna.nama of a uid, null when unknown */
  nama(uid: string): string | null;
}

interface PoPalsu {
  id: string; tokoId: string; nomor: string; supplierId: string; tanggal: string; hargaTermasukPpn: boolean; catatan: string | null; total: number;
  /** [rev 3.50] (decision 359) the supplier's PKP at the PO */
  supplierPkp: boolean;
  dibuatOleh: string; dibuatPada: string;
}
interface BarisPoPalsu {
  id: string; poId: string; tokoId: string; urutan: number; barangId: string; satuanJualId: string; qty: string;
  /** [rev 3.50] (decision 360) the unit's isi at the PO */
  isi: string;
  qtyDasar: string; hargaSatuan: number;
}
interface KejadianPoPalsu {
  id: string; poId: string; tokoId: string; jenis: "disetujui" | "ditolak" | "dibatalkan" | "ditutup"; catatan: string | null; dibuatOleh: string;
  dibuatPada: string;
}

/** One checked purchase line as simpan_pembelian has read it (step 9). */
export interface BarisRealisasi {
  b: BarangPalsu;
  sj: SatuanPalsu;
  qty: string;
  harga: number;
}

/** What step 9a needs besides the payload: the supplier's PKP of this purchase (stored, or the answer sent while unknown) and whether it
 *  is a Koreksi replacement (koreksi_pembelian has checked that it names the old purchase's PO). */
export interface KonteksRealisasi {
  supplierId: string;
  supplierPkp: boolean;
  koreksi: boolean;
}

/** Step 9a's verdict: the PO, whether the purchase matches it, and the first difference when it does not. */
export interface HasilRealisasi {
  poId: string;
  nomor: string;
  cocok: boolean;
  beda: M | null;
}

const AKSI_PO = ["simpan_po", "putuskan_po", "batalkan_po", "tutup_po"] as const;
const AKHIR = ["ditolak", "dibatalkan", "ditutup"] as const;

export class PoFake {
  readonly po: PoPalsu[] = [];
  readonly baris: BarisPoPalsu[] = [];
  readonly kejadian: KejadianPoPalsu[] = [];
  private readonly i: IndukPo;
  constructor(induk: IndukPo) {
    this.i = induk;
  }

  /** The arrays a refused action puts back (palsu.ts cadangkan). */
  daftar(): unknown[][] {
    return [this.po, this.baris, this.kejadian];
  }

  // ---------------------------------------------------------------- the computed parts

  /** an active purchase: jenis 'pembelian' and not reversed */
  private aktif(b: BeliPalsu): boolean {
    return b.jenis === "pembelian" && !this.i.beli.pembelian.some((r) => r.membalikId === b.id);
  }
  /** _diterima_po_baris: the base quantity received (milli units) of the linked lines of active purchases */
  diterima(barisId: string): { qtyDasar: bigint } {
    let qtyDasar = 0n;
    for (const b of this.i.beli.pembelian) {
      if (!this.aktif(b)) continue;
      for (const x of b.baris) if (x.poBarisId === barisId) qtyDasar += milli(x.qtyDasar);
    }
    return { qtyDasar };
  }
  private akhirnya(p: PoPalsu): KejadianPoPalsu | undefined {
    return this.kejadian.find((k) => k.poId === p.id && (AKHIR as readonly string[]).includes(k.jenis));
  }
  /** _status_po */
  status(p: PoPalsu): StatusPo {
    const a = this.akhirnya(p);
    if (a) return a.jenis as StatusPo;
    if (!this.kejadian.some((k) => k.poId === p.id && k.jenis === "disetujui")) return "menunggu";
    const garis = this.baris.filter((b) => b.poId === p.id);
    return garis.every((b) => this.diterima(b.id).qtyDasar >= milli(b.qtyDasar)) ? "selesai" : "disetujui";
  }
  /** _nomor_po_berikut: <awalan>-PO-<YYMM>-<n>, n = the store's POs of that month + 1 (three digits, more when needed) */
  private nomorBerikut(toko: string, tanggal: string): string {
    const bulan = tanggal.slice(0, 7);
    const n = this.po.filter((p) => p.tokoId === toko && p.tanggal.slice(0, 7) === bulan).length + 1;
    return `${this.i.tokoLain(toko).awalanNota}-PO-${tanggal.slice(2, 4)}${tanggal.slice(5, 7)}-${n < 1000 ? String(n).padStart(3, "0") : String(n)}`;
  }
  /** _po_json */
  private json(p: PoPalsu): M {
    return {
      id: p.id, nomor: p.nomor, tanggal: p.tanggal, supplier_id: p.supplierId, harga_termasuk_ppn: p.hargaTermasukPpn, catatan: p.catatan, total: p.total,
      status: this.status(p), supplier_pkp: p.supplierPkp,
      baris: this.baris.filter((b) => b.poId === p.id).sort((a, b) => a.urutan - b.urutan).map((b) => ({
        id: b.id, urutan: b.urutan, barang_id: b.barangId, satuan_jual_id: b.satuanJualId, qty: b.qty, isi: b.isi, qty_dasar: b.qtyDasar,
        harga_satuan: b.hargaSatuan,
      })),
    };
  }

  // ---------------------------------------------------------------- reads (VPo, VPoBaris; the caller checks class pembelian)

  private ringkas(p: PoPalsu): PoRingkas {
    const s = this.i.beli.supplier.find((x) => x.id === p.supplierId)!;
    const kep = this.kejadian.find((k) => k.poId === p.id && k.jenis === "disetujui") ?? this.kejadian.find((k) => k.poId === p.id && k.jenis === "ditolak");
    const akhir = this.akhirnya(p);
    const garis = this.baris.filter((b) => b.poId === p.id);
    let totalDiterima = 0;
    for (const b of this.i.beli.pembelian) {
      if (!this.aktif(b)) continue;
      for (const x of b.baris) if (x.poBarisId && garis.some((g) => g.id === x.poBarisId)) totalDiterima += x.hargaJual + x.ppn + x.pembulatan;
    }
    return {
      id: p.id, tokoId: p.tokoId, nomor: p.nomor, tanggal: p.tanggal, supplierId: s.id, supplierNama: s.nama, supplierAlamat: s.alamat, supplierTelepon: s.telepon,
      supplierNpwp: s.npwp, supplierPkp: p.supplierPkp, hargaTermasukPpn: p.hargaTermasukPpn, catatan: p.catatan, total: p.total, dibuatOleh: p.dibuatOleh,
      dibuatOlehNama: this.i.nama(p.dibuatOleh), dibuatPada: p.dibuatPada, status: this.status(p),
      keputusan: (kep?.jenis as "disetujui" | "ditolak" | undefined) ?? null, keputusanCatatan: kep?.catatan ?? null, keputusanOleh: kep?.dibuatOleh ?? null,
      keputusanOlehNama: kep ? this.i.nama(kep.dibuatOleh) : null, keputusanPada: kep?.dibuatPada ?? null,
      akhir: (akhir?.jenis as PoRingkas["akhir"] | undefined) ?? null, akhirCatatan: akhir?.catatan ?? null, akhirOleh: akhir?.dibuatOleh ?? null,
      akhirOlehNama: akhir ? this.i.nama(akhir.dibuatOleh) : null, akhirPada: akhir?.dibuatPada ?? null,
      jumlahBaris: garis.length, barisSelesai: garis.filter((b) => this.diterima(b.id).qtyDasar >= milli(b.qtyDasar)).length, totalDiterima,
    };
  }
  private kop(p: PoPalsu): KopPo {
    const t = this.i.toko.find((x) => x.id === p.tokoId)!;
    const l = this.i.tokoLain(p.tokoId);
    const pkp = this.i.beli.berlaku(p.tokoId, p.tanggal)?.pkp ?? false;
    return { namaNota: t.namaNota, alamat: l.alamat, telepon: l.telepon, npwp: pkp ? l.npwp : null };
  }
  private vBaris(b: BarisPoPalsu): PoBaris {
    const br = this.i.barang.find((x) => x.id === b.barangId)!;
    const sj = br.satuan.find((x) => x.id === b.satuanJualId)!;
    const d = this.diterima(b.id);
    const sisa = (a: bigint, c: bigint) => (a - c > 0n ? a - c : 0n);
    // in the unit ordered: the base quantity over the PO line's isi, rounded to 3 decimals half away from zero (numeric(14,3))
    const isi = milli(b.isi);
    const sisaPo = milli(b.qty) * isi - d.qtyDasar * 1000n;
    return {
      id: b.id, poId: b.poId, urutan: b.urutan, barangId: br.id, kode: br.kode, nama: br.nama, satuanDasar: br.satuanDasar, satuanJualId: sj.id, satuan: sj.satuan,
      isi: teks3(isi), isiSekarang: teks3(milli(sj.isi)), qty: teks3(milli(b.qty)), qtyDasar: teks3(milli(b.qtyDasar)), hargaSatuan: b.hargaSatuan,
      jumlah: Number(bb(milli(b.qty) * BigInt(b.hargaSatuan), 1000n)), qtyDiterima: teks3(bb(d.qtyDasar * 1000n, isi)), qtyDasarDiterima: teks3(d.qtyDasar),
      qtySisa: teks3(sisaPo > 0n ? bb(sisaPo, isi) : 0n), qtyDasarSisa: teks3(sisa(milli(b.qtyDasar), d.qtyDasar)),
    };
  }
  /** DaftarPo: tanggal in dari..sampai, optionally one status; tanggal DESC, nomor DESC, id ASC */
  daftarPo(toko: string, f: FilterPo): PoRingkas[] {
    return this.po.filter((p) => p.tokoId === toko && p.tanggal >= f.dari && p.tanggal <= f.sampai).map((p) => this.ringkas(p))
      .filter((p) => f.status === null || p.status === f.status)
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.nomor.localeCompare(a.nomor) || a.id.localeCompare(b.id));
  }
  detailPo(toko: string, idPo: string): PoDetail | null {
    const p = this.po.find((x) => x.id === idPo.toLowerCase() && x.tokoId === toko);
    if (!p) return null;
    return { po: this.ringkas(p), kop: this.kop(p), baris: this.baris.filter((b) => b.poId === p.id).sort((a, b) => a.urutan - b.urutan).map((b) => this.vBaris(b)) };
  }
  /** PoMenunggu: status menunggu, dibuat_pada ASC, id ASC, at most 100 */
  poMenunggu(toko: string): PoRingkas[] {
    return this.po.filter((p) => p.tokoId === toko && this.status(p) === "menunggu").map((p) => this.ringkas(p))
      .sort((a, b) => a.dibuatPada.localeCompare(b.dibuatPada) || a.id.localeCompare(b.id)).slice(0, 100);
  }

  // ---------------------------------------------------------------- actions

  /** The body of one PO action; null when the action is not one of this part. */
  jalankan(aksi: string, c: Ctx, m: M, per: (kode: string, rincian?: unknown) => void): unknown {
    if (!(AKSI_PO as readonly string[]).includes(aksi)) return null;
    // _cek_pemanggil (the role list), then _cek_senior_pembelian (the admin only where admin_penuh)
    if (!PERAN_AKSI[aksi as Aksi].includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
    if (aksi !== "putuskan_po") this.i.beli.senior(c);
    switch (aksi) {
      case "simpan_po": return this.simpan(c, m, per);
      case "putuskan_po": return this.putuskan(c, m);
      case "batalkan_po": return this.akhiri(c, m, "dibatalkan");
      default: return this.akhiri(c, m, "ditutup");
    }
  }

  private catat(c: Ctx, p: PoPalsu, jenis: KejadianPoPalsu["jenis"], catatan: string | null): string {
    const id = this.i.idBaru("4e");
    this.kejadian.push({ id, poId: p.id, tokoId: p.tokoId, jenis, catatan, dibuatOleh: c.uid, dibuatPada: c.waktu });
    return id;
  }
  private poToko(c: Ctx, idPo: string): PoPalsu {
    const p = this.po.find((x) => x.id === idPo && x.tokoId === c.toko);
    if (!p) throw new Tolak("PO_TIDAK_DITEMUKAN", { po_id: idPo });
    return p;
  }

  private simpan(c: Ctx, m: M, per: (kode: string, rincian?: unknown) => void) {
    // 2. the payload
    const supId = bacaUuid(m, "supplier_id", true, "supplier_id")!;
    if (typeof m.harga_termasuk_ppn !== "boolean") throw salah("harga_termasuk_ppn");
    const incl = m.harga_termasuk_ppn;
    const catatan = bacaTeks(m, "catatan", false, "catatan", 200);
    if (!Array.isArray(m.baris)) throw salah("baris");
    if (m.baris.length === 0) throw new Tolak("BARIS_KOSONG");
    if (m.baris.length > 150) throw new Tolak("BARIS_TERLALU_BANYAK", { maks: 150 });
    const masuk = (m.baris as unknown[]).map((x, k) => {
      const l = `baris[${k + 1}]`;
      if (typeof x !== "object" || x === null || Array.isArray(x)) throw salah(l);
      const o = x as M;
      const barangId = bacaUuid(o, "barang_id", true, `${l}.barang_id`)!;
      const satuanId = bacaUuid(o, "satuan_jual_id", true, `${l}.satuan_jual_id`)!;
      if (typeof o.qty !== "string" || !QTY.test(o.qty) || milli(o.qty) <= 0n) throw salah(`${l}.qty`);
      const harga = bacaBilangan(o, "harga_satuan", true, `${l}.harga_satuan`, 0, 9_000_000_000_000)!;
      return { barangId, satuanId, qty: o.qty, harga };
    });
    // 4. the supplier
    const s = this.i.beli.supplier.find((x) => x.id === supId);
    if (!s) throw new Tolak("SUPPLIER_TIDAK_DITEMUKAN", { supplier_id: supId });
    if (!s.aktif) throw new Tolak("SUPPLIER_NONAKTIF", { supplier_id: s.id });
    if (s.pkp === null) throw new Tolak("SUPPLIER_PKP_BELUM_DIKETAHUI", { supplier_id: s.id });
    // 5. the tax settings in force today (none yet: the earliest row's parameters, pkp_pembeli false)
    const berlaku = this.i.beli.berlaku(c.toko, c.tanggal);
    const pkpBeli = berlaku?.pkp ?? false;
    const p = berlaku ?? [...(this.i.beli.pajak[c.toko] ?? [])].sort((a, b) => a.berlakuMulai.localeCompare(b.berlakuMulai) || a.dibuatPada.localeCompare(b.dibuatPada))[0];
    if (!p) throw new Tolak("PENGATURAN_PAJAK_TIDAK_ADA", { tanggal: c.tanggal });
    // 6. each line as simpan_pembelian step 9
    const info = masuk.map((x, k) => {
      const b = this.i.barang.find((y) => y.id === x.barangId);
      if (!b) throw new Tolak("BARANG_TIDAK_DITEMUKAN", { baris: k + 1 });
      if (b.tokoId !== c.toko) throw new Tolak("BARANG_TOKO_LAIN", { baris: k + 1, kode: b.kode, toko_pemilik: this.i.toko.find((t) => t.id === b.tokoId)?.kode });
      const sj = b.satuan.find((y) => y.id === x.satuanId);
      if (!sj) throw new Tolak("SATUAN_TIDAK_VALID", { baris: k + 1 });
      const q = milli(x.qty);
      const qi = q * milli(sj.isi);
      if (!b.qtyPecahanBoleh && (q % 1000n !== 0n || qi % 1_000_000n !== 0n)) throw new Tolak("QTY_HARUS_BULAT", { baris: k + 1 });
      if (q % 100n !== 0n) throw new Tolak("QTY_PECAHAN_TIDAK_VALID", { baris: k + 1 });
      if (qi % 1000n !== 0n || qi > 99_999_999_999_999_000n) throw new Tolak("QTY_TIDAK_VALID", { baris: k + 1 });
      if (!b.aktif) per("BARANG_NONAKTIF", { baris: k + 1, kode: b.kode });
      return { b, sj, qty: x.qty, qtyDasar: qi / 1000n, harga: x.harga };
    });
    // 7. the estimate
    let h;
    try {
      h = hitungPembelian({
        pajak: { pkp: pkpBeli, aturan_pembulatan: p.aturanPembulatan, tarif_ppn_bp: p.tarifPpnBp, dpp_pembilang: p.dppPembilang, dpp_penyebut: p.dppPenyebut },
        supplier_pkp: s.pkp, harga_termasuk_ppn: incl, baris: info.map((x) => ({ qty: x.qty, isi: x.sj.isi, harga_satuan: x.harga })),
      });
    } catch (e) {
      if (e instanceof GalatHitung) throw new Tolak(e.kode, e.rincian ?? null);
      throw e;
    }
    // 8-9. number, header, lines
    const po: PoPalsu = {
      id: this.i.idBaru("4c"), tokoId: c.toko, nomor: this.nomorBerikut(c.toko, c.tanggal), supplierId: s.id, tanggal: c.tanggal, hargaTermasukPpn: incl,
      catatan, total: h.total, supplierPkp: s.pkp, dibuatOleh: c.uid, dibuatPada: c.waktu,
    };
    this.po.push(po);
    info.forEach((x, k) => this.baris.push({
      id: this.i.idBaru("4d"), poId: po.id, tokoId: c.toko, urutan: k + 1, barangId: x.b.id, satuanJualId: x.sj.id, qty: teks3(milli(x.qty)),
      isi: teks3(milli(x.sj.isi)), qtyDasar: teks3(x.qtyDasar), hargaSatuan: x.harga,
    }));
    // 10. the owner's own PO is approved in the same action
    const kej = c.peran === "pemilik" ? this.catat(c, po, "disetujui", null) : null;
    return { pesanan_pembelian: this.json(po), kejadian_po_id: kej };
  }

  private putuskan(c: Ctx, m: M) {
    const idPo = bacaUuid(m, "po_id", true, "po_id")!;
    const keputusan = bacaPilihan(m, "keputusan", true, "keputusan", ["disetujui", "ditolak"]) as "disetujui" | "ditolak";
    const catatan = bacaTeks(m, "catatan", false, "catatan", 200);
    const p = this.poToko(c, idPo);
    const st = this.status(p);
    if (st === "dibatalkan") throw new Tolak("PO_TIDAK_TERBUKA", { po_id: p.id, status: st });
    if (st !== "menunggu") throw new Tolak("PO_SUDAH_DIPUTUSKAN", { po_id: p.id, status: st });
    const kej = this.catat(c, p, keputusan, catatan);
    return { pesanan_pembelian: this.json(p), kejadian_po_id: kej };
  }

  private akhiri(c: Ctx, m: M, jenis: "dibatalkan" | "ditutup") {
    const idPo = bacaUuid(m, "po_id", true, "po_id")!;
    const alasan = bacaTeks(m, "alasan", false, "alasan", 200);
    if (alasan === null) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    const p = this.poToko(c, idPo);
    const st = this.status(p);
    if (jenis === "dibatalkan") {
      if (st === "ditolak" || st === "dibatalkan" || st === "ditutup") throw new Tolak("PO_TIDAK_TERBUKA", { po_id: p.id, status: st });
      if (this.baris.some((b) => b.poId === p.id && this.diterima(b.id).qtyDasar > 0n)) throw new Tolak("PO_SUDAH_DITERIMA", { po_id: p.id, status: st });
    } else if (st !== "disetujui") throw new Tolak("PO_TIDAK_TERBUKA", { po_id: p.id, status: st });
    const kej = this.catat(c, p, jenis, alasan);
    return { pesanan_pembelian: this.json(p), kejadian_po_id: kej };
  }

  // ---------------------------------------------------------------- simpan_pembelian step 9a (decision 358)

  /**
   * With `po_id` (already read as a uuid): the PO of this store, approved and open, the purchase's supplier and price basis, each linked line a
   * line of this PO with the same item and unit (hard refusals, for every caller). Then whether the purchase MATCHES: every line linked, the
   * linked base quantities summed per PO line at most what is open, each price at most the PO line's, and no money attached.
   * [rev 3.50] Also differences, before the lines: a closed PO of a Koreksi replacement ('status', decision 362), the supplier's PKP other
   * than the PO's ('supplier_pkp', decision 359), a tanggal_nota before the PO's date ('tanggal_nota', decision 361); per line, before the
   * price, the unit's isi now other than the PO line's ('isi', decision 360). A Koreksi replacement is also taken by a 'selesai' or
   * 'ditutup' PO. [rev 3.50] A tanggal_terima before the PO's date is a difference after tanggal_nota ('tanggal_terima', decision 368); a
   * Koreksi replacement may link a PO line of the same item in another unit, the difference 'isi', counted in base units (decision 367).
   */
  realisasi(c: Ctx, n: M, info: BarisRealisasi[], kon: KonteksRealisasi): HasilRealisasi | null {
    if (typeof n.po_id !== "string") return null;
    const idPo = n.po_id.toLowerCase();
    const p = this.po.find((x) => x.id === idPo && x.tokoId === c.toko);
    if (!p) throw new Tolak("PO_TIDAK_DITEMUKAN", { po_id: idPo });
    const st = this.status(p);
    if (st !== "disetujui" && !(kon.koreksi && (st === "selesai" || st === "ditutup"))) throw new Tolak("PO_TIDAK_TERBUKA", { po_id: p.id, status: st });
    if (p.supplierId !== kon.supplierId) throw new Tolak("PO_TIDAK_COCOK", { kolom: "supplier_id", baris: null, po_id: p.id });
    if (p.hargaTermasukPpn !== (n.harga_termasuk_ppn === true)) throw new Tolak("PO_TIDAK_COCOK", { kolom: "harga_termasuk_ppn", baris: null, po_id: p.id });
    let beda: M | null = null;
    if (st === "ditutup") beda = { kolom: "status", baris: null };
    if (kon.supplierPkp !== p.supplierPkp) beda ??= { kolom: "supplier_pkp", baris: null };
    if (String(n.tanggal_nota) < p.tanggal) beda ??= { kolom: "tanggal_nota", baris: null };
    if (String(n.tanggal_terima) < p.tanggal) beda ??= { kolom: "tanggal_terima", baris: null };   // [rev 3.50] decision 368
    const ambil = new Map<string, bigint>();
    const garis = n.baris as M[];
    for (let k = 0; k < garis.length; k += 1) {
      const bn = garis[k]!;
      const pb = typeof bn.po_baris_id === "string" ? bn.po_baris_id.toLowerCase() : null;
      if (pb === null) { beda ??= { kolom: "po_baris_id", baris: k + 1 }; continue; }
      const x = info[k]!;
      const pob = this.baris.find((y) => y.id === pb && y.poId === p.id);
      // [rev 3.50] (decision 367) a Koreksi replacement may link a line of the same item in another unit (a difference 'isi')
      if (!pob || pob.barangId !== x.b.id || (pob.satuanJualId !== x.sj.id && !kon.koreksi)) {
        throw new Tolak("PO_TIDAK_COCOK", { kolom: "po_baris_id", baris: k + 1, po_id: p.id });
      }
      ambil.set(pb, (ambil.get(pb) ?? 0n) + milli(x.qty) * milli(x.sj.isi) / 1000n);
      const terima = this.diterima(pob.id).qtyDasar;
      const sisa = milli(pob.qtyDasar) - terima > 0n ? milli(pob.qtyDasar) - terima : 0n;
      if (milli(x.sj.isi) !== milli(pob.isi) || pob.satuanJualId !== x.sj.id) beda ??= { kolom: "isi", baris: k + 1 };
      else if (x.harga > pob.hargaSatuan) beda ??= { kolom: "harga_satuan", baris: k + 1 };
      else if (ambil.get(pb)! > sisa) beda ??= { kolom: "qty", baris: k + 1 };
    }
    if (typeof n.bayar === "object" && n.bayar !== null && !Array.isArray(n.bayar)) beda ??= { kolom: "bayar", baris: null };
    if (Array.isArray(n.kas_tunai) && n.kas_tunai.length > 0) beda ??= { kolom: "kas_tunai", baris: null };
    return { poId: p.id, nomor: p.nomor, cocok: beda === null, beda };
  }
  /** The PO's status now (the answer's `po.status` after the receipt). */
  statusId(idPo: string): StatusPo {
    return this.status(this.po.find((x) => x.id === idPo)!);
  }
}
