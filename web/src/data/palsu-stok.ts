// The stock adjustment of the fake backend (spec 4.5 sesuaikan_stok, 4.7), written to the order and the refusals
// of `_aksi_sesuaikan_stok` (db/migrations/0430_aksi_stok.sql): the payload readers, the role and cost rules, the
// store's opening stock, the item of this store, the quantity rule, the movement (a new layer for tambah, FIFO for
// kurang, never below zero) and, last, the use of the approval. Every name and figure here is invented.
//
// The fake keeps one stock figure per item (BarangPalsu.stokMilli) and no layers of its own for sales and purchases,
// so the layers here are made level with that figure whenever an adjustment touches the item (selaraskan): goods
// that left meanwhile come off the oldest layers, goods that arrived meanwhile are one layer of unknown cost
// (cost 0 when taken out). This is the one place where the fake is looser than the database: a stocked item has no
// cost on record until an adjustment (or a purchase in the database) gives it one.
import { PERAN_AKSI } from "@pos/kontrak";
import { type BarangPalsu, bb, type Ctx, type M, milli, type MutasiStokPalsu, Tolak, UUID } from "./palsu-dasar.ts";

type Peringatan = (kode: string, rincian?: unknown) => void;

/** One FIFO layer: `biaya` null = no cost on record (an item stocked before any adjustment). */
export interface LapisanPalsu {
  id: string;
  tokoId: string;
  barangId: string;
  sisa: bigint;
  biaya: number | null;
}

export interface IndukStok {
  barang: BarangPalsu[];
  idBaru: (awal: string) => string;
  /** the store has its opening stock (4.6 step 4a) */
  stokAwal: (toko: string) => boolean;
  /** _pakai_persetujuan of the adapter */
  pakai: (c: Ctx, idP: string, jenis: string, nilai: number | null, cocok: M) => void;
  /** [rev 3.13] records the adjustment's stock movement (decision 280); absent: nothing recorded */
  catatStok?: (m: MutasiStokPalsu) => void;
}

const salah = (kolom: string) => new Tolak("MUATAN_TIDAK_VALID", { kolom });
const ada = (v: unknown) => v !== undefined && v !== null;
const QTY = /^[0-9]{1,11}(\.[0-9]{1,3})?$/;

/** numeric(14,3)::text: always three decimals ("3.000", "-20.000"). */
export const teks3 = (m: bigint): string => {
  const x = m < 0n ? -m : m;
  return `${m < 0n ? "-" : ""}${x / 1000n}.${(x % 1000n).toString().padStart(3, "0")}`;
};

/** _m_uuid */
function bacaUuid(m: M, k: string, label = k): string {
  const v = m[k];
  if (!ada(v) || typeof v !== "string" || !UUID.test(v)) throw salah(label);
  return v.toLowerCase();
}
/** _m_qty: a string "11 digits and up to 3 decimals", above 0 */
function bacaQty(m: M, k: string, label = k): string {
  const v = m[k];
  if (typeof v !== "string" || !QTY.test(v) || milli(v) <= 0n) throw salah(label);
  return v;
}
/** _m_bool */
function bacaBool(m: M, k: string, label = k): boolean {
  const v = m[k];
  if (!ada(v)) return false;
  if (typeof v !== "boolean") throw salah(label);
  return v;
}
const bacaArah = (m: M, label = "arah"): "tambah" | "kurang" => {
  const v = m.arah;
  if (v !== "tambah" && v !== "kurang") throw salah(label);
  return v;
};

/**
 * The rincian of a penyesuaian_stok request in the form the database stores (minta_persetujuan, decision 229):
 * barang_id, arah, qty as typed, retur_toqoo (false when absent; true only with tambah).
 */
export function rincianPenyesuaian(r: M): M {
  const barang = bacaUuid(r, "barang_id", "rincian.barang_id");
  const arah = bacaArah(r, "rincian.arah");
  const qty = bacaQty(r, "qty", "rincian.qty");
  const retur = bacaBool(r, "retur_toqoo", "rincian.retur_toqoo");
  if (retur && arah !== "tambah") throw salah("rincian.retur_toqoo");
  return { ...r, barang_id: barang, arah, qty, retur_toqoo: retur };
}

export class StokPalsu {
  private readonly lapisan: LapisanPalsu[] = [];
  private readonly i: IndukStok;

  constructor(i: IndukStok) {
    this.i = i;
  }

  /** the mutable arrays (the adapter's cadangkan() copies and restores them) */
  daftar(): unknown[][] {
    return [this.lapisan];
  }

  /** The body of sesuaikan_stok; null when the action is not this one. */
  jalankan(aksi: string, c: Ctx, m: M, per: Peringatan): unknown {
    if (aksi !== "sesuaikan_stok") return null;
    if (!PERAN_AKSI.sesuaikan_stok.includes(c.peran)) throw new Tolak("PERAN_TIDAK_BOLEH", { peran: c.peran, aksi });
    const pemilik = c.peran === "pemilik";
    // the readers (4.3), in the database's order
    const idB = bacaUuid(m, "barang_id");
    const arah = bacaArah(m);
    const qtyTeks = bacaQty(m, "qty");
    if (ada(m.alasan) && typeof m.alasan !== "string") throw salah("alasan");
    const alasan = typeof m.alasan === "string" ? m.alasan.trim() : "";
    if (alasan.length > 200) throw salah("alasan");
    let biaya: number | null = null;
    if (ada(m.biaya_satuan)) {
      const v = m.biaya_satuan;
      if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 9_000_000_000_000) throw salah("biaya_satuan");
      biaya = v;
    }
    const retur = bacaBool(m, "retur_toqoo");
    const setuju = bacaUuid(m, "persetujuan_id");
    if (!alasan) throw new Tolak("ALASAN_WAJIB", { kolom: "alasan" });
    if (biaya !== null && !pemilik) throw new Tolak("PERAN_TIDAK_BOLEH", { kolom: "biaya_satuan", peran: c.peran, toko_id: c.toko });
    if (biaya !== null && arah !== "tambah") throw salah("biaya_satuan");
    if (retur && arah !== "tambah") throw salah("retur_toqoo");
    // 4. the store has started
    if (!this.i.stokAwal(c.toko)) throw new Tolak("STOK_AWAL_BELUM_DIMUAT", { toko_id: c.toko });
    // 5. the item, of this store only
    const b = this.i.barang.find((x) => x.id === idB && x.tokoId === c.toko);
    if (!b) throw new Tolak("BARANG_TIDAK_DITEMUKAN", { barang_id: idB });
    // 6. the quantity rule (2.1 rule 7) in base units
    const q = milli(qtyTeks);
    if (!b.qtyPecahanBoleh && q % 1000n !== 0n) throw new Tolak("QTY_HARUS_BULAT", { baris: 1, barang_id: idB });
    if (q % 100n !== 0n) throw new Tolak("QTY_PECAHAN_TIDAK_VALID", { baris: 1, barang_id: idB });
    // 7. the movement
    const lapisan = this.selaraskan(b);
    const mutasi: M[] = [];
    const baris = (jumlah: bigint, biayaSatuan: number) => {
      const nilai = bb(jumlah * BigInt(biayaSatuan), 1000n);
      mutasi.push({ id: this.i.idBaru("a6"), qty: teks3(jumlah), terbuka: false, ...(pemilik ? { biaya_satuan: biayaSatuan, nilai: Number(nilai) } : {}) });
    };
    if (arah === "tambah") {
      if (biaya === null) {
        biaya = this.biayaTerakhir(b.id);
        if (biaya === null) {
          biaya = 0;
          per("BIAYA_TIDAK_DIKETAHUI", { barang_id: b.id, kode: b.kode });
        }
      }
      // sales below zero are settled by the new goods (4.7), at this layer's cost
      const buka = b.stokMilli < 0n ? -b.stokMilli : 0n;
      const selesai = buka < q ? buka : q;
      this.lapisan.push({ id: this.i.idBaru("a5"), tokoId: c.toko, barangId: b.id, sisa: q - selesai, biaya });
      b.stokMilli += q;
      this.i.catatStok?.({ tokoId: b.tokoId, barangId: b.id, waktu: c.waktu, jenis: "penyesuaian", qtyMilli: q, hasilOpnameId: null, oleh: c.uid, alasan, biayaSatuan: biaya ?? 0 });
      baris(q, biaya);
      if (selesai > 0n) {
        per("STOK_MINUS_DISELESAIKAN", { barang: [{ barang_id: b.id, qty: teks3(selesai), ...(pemilik ? { nilai_hpp: Number(bb(selesai * BigInt(biaya), 1000n)) } : {}) }] });
      }
    } else {
      // never below zero (decision 231): the stock on hand, 0 when already below zero
      const tersedia = b.stokMilli > 0n ? b.stokMilli : 0n;
      if (q > tersedia) throw new Tolak("STOK_TIDAK_CUKUP", { barang_id: b.id, kode: b.kode, butuh: teks3(q), tersedia: teks3(tersedia) });
      let sisa = q;
      for (const l of lapisan) {
        if (sisa === 0n) break;
        if (l.sisa === 0n) continue;
        const ambil = l.sisa < sisa ? l.sisa : sisa;
        l.sisa -= ambil;
        sisa -= ambil;
        const nilai = bb(ambil * BigInt(l.biaya ?? 0), 1000n);
        mutasi.push({ id: this.i.idBaru("a6"), qty: teks3(-ambil), terbuka: false, ...(pemilik ? { biaya_satuan: l.biaya ?? 0, nilai: Number(-nilai) } : {}) });
      }
      b.stokMilli -= q;
      this.i.catatStok?.({ tokoId: b.tokoId, barangId: b.id, waktu: c.waktu, jenis: "penyesuaian", qtyMilli: -q, hasilOpnameId: null, oleh: c.uid, alasan });
    }
    b.diubah = c.waktu;
    // 8. the approval, bound to this item, direction, quantity and the retur_toqoo flag; the use is the last check
    this.i.pakai(c, setuju, "penyesuaian_stok", 0, { nota_id: null, barang_id: idB, arah, qty: qtyTeks, retur_toqoo: retur, oleh_pemilik: true });
    return { mutasi_stok: mutasi };
  }

  /** The layers of the item made level with its stock figure (see the header); oldest first. */
  private selaraskan(b: BarangPalsu): LapisanPalsu[] {
    const punya = this.lapisan.filter((l) => l.barangId === b.id);
    const sasaran = b.stokMilli > 0n ? b.stokMilli : 0n;
    let jumlah = punya.reduce((a, l) => a + l.sisa, 0n);
    for (const l of punya) {
      if (jumlah <= sasaran) break;
      const ambil = l.sisa < jumlah - sasaran ? l.sisa : jumlah - sasaran;
      l.sisa -= ambil;
      jumlah -= ambil;
    }
    if (jumlah < sasaran) {
      const l: LapisanPalsu = { id: this.i.idBaru("a5"), tokoId: b.tokoId, barangId: b.id, sisa: sasaran - jumlah, biaya: null };
      this.lapisan.push(l);
      punya.push(l);
    }
    return punya;
  }

  /** _biaya_terakhir: the cost of the item's newest layer that has one, null when none. */
  private biayaTerakhir(barangId: string): number | null {
    for (let k = this.lapisan.length - 1; k >= 0; k--) {
      const l = this.lapisan[k]!;
      if (l.barangId === barangId && l.biaya !== null) return l.biaya;
    }
    return null;
  }
}
