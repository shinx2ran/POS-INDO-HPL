// Payload checks before sending (6.3). The database's readers stay the authority; these only stop a
// malformed payload at the device. `skemaMuatan(aksi)` prefers the schema of `packages/kontrak`
// (MUATAN), which the backend fills as each action body is built; for the cashier-core actions that
// kontrak does not have yet, it uses the schemas below, written from 4.5 and 5.1.
// [Builder decision] Local twins of the kontrak schemas for the cashier actions. Reason: kontrak is
// being extended in parallel and the web must build now; kontrak wins as soon as it has the action.
import { type Aksi, Id, MUATAN, Qty, Uang } from "@pos/kontrak";
import { z } from "zod";

const IdAtauNull = z.union([Id, z.null()]);
const TeksNull = (maks: number) => z.union([z.string().max(maks), z.null()]);
const Versi = z.literal(1);

const BarisNota = z.object({
  barang_id: Id,
  satuan_jual_id: Id,
  qty: Qty,
  harga_manual: z.union([z.null(), z.object({ harga: Uang, persetujuan_id: IdAtauNull.optional() })]).optional(),
});
const Pembayaran = z.object({
  metode: z.enum(["tunai", "transfer", "tempo"]),
  jumlah: Uang.refine((n) => n > 0),
  uang_diterima: z.union([Uang, z.null()]).optional(),
  referensi: TeksNull(100).optional(),
});

/** simpan_nota (5.1) without `versi`: the cart as tahan_nota keeps it, and koreksi's `pengganti`. */
export const IsiNota = z.object({
  jenis_nota: z.enum(["eceran", "faktur_pajak"]),
  pelanggan_id: IdAtauNull,
  tingkat_harga: z.union([z.enum(["standar", "tukang", "langganan"]), z.null()]),
  persetujuan_tingkat_id: IdAtauNull,
  baris: z.array(BarisNota).min(1).max(150),
  diskon_nota: z.union([z.null(), z.object({ jumlah: Uang, persetujuan_id: IdAtauNull })]),
  ongkir: Uang.max(100_000_000),
  persetujuan_ongkir_id: IdAtauNull,
  pembayaran: z.array(Pembayaran).min(1).max(3),
  persetujuan_tempo_id: IdAtauNull,
  komisi: z.union([z.null(), z.object({ penerima_id: Id, jumlah: Uang })]),   // [rev 3.53] (decision 398) 0 is allowed: the recipient is named whenever one is chosen
  /** [rev 3.52] (decision 385) the project the sale is for; absent = none (an older held cart) */
  proyek_id: IdAtauNull.optional(),
  total_tampil: Uang,
  minta_cetak: z.boolean(),
  salinan: z.union([z.number().int().min(1).max(5), z.null()]),
  perangkat: TeksNull(40),
  catatan: TeksNull(200),
});
export const MuatanSimpanNota = IsiNota.extend({ versi: Versi });

const WEB: Partial<Record<Aksi, z.ZodType>> = {
  simpan_nota: MuatanSimpanNota,
  tutup_sesi_kas: z.object({
    versi: Versi, sesi_kas_id: Id, uang_dihitung: Uang, catatan: TeksNull(200), minta_cetak: z.boolean(), perangkat: TeksNull(40),
  }),
  catat_kas_masuk: z.object({ versi: Versi, jenis: z.literal("kas_masuk_lain"), jumlah: Uang.refine((n) => n > 0), catatan: z.string().min(1).max(200) }),
  catat_kas_keluar: z.object({
    versi: Versi,
    jenis: z.enum(["biaya", "pembelian_tunai", "prive", "pengembalian", "kas_keluar_lain"]),   // [rev 3.53] no "komisi_dibayar" (KOMISI_LEWAT_MENU_KOMISI)
    tempat: z.enum(["laci", "rekening"]).optional(),
    jumlah: Uang.refine((n) => n > 0),
    catatan: z.string().min(1).max(200),
    persetujuan_id: IdAtauNull,
    retur_toqoo: z.boolean().optional(),
  }),
  setor_bank: z.object({ versi: Versi, jumlah: Uang.refine((n) => n > 0), referensi: TeksNull(100), catatan: TeksNull(200) }),
  terima_pembayaran_tempo: z.object({
    versi: Versi, nota_id: Id.optional(), piutang_awal_id: Id.optional(), metode: z.enum(["tunai", "transfer"]),
    jumlah: Uang.refine((n) => n > 0), uang_diterima: z.union([Uang, z.null()]), referensi: TeksNull(100),
    minta_cetak: z.boolean(), perangkat: TeksNull(40),
  }).refine((m) => (m.nota_id === undefined) !== (m.piutang_awal_id === undefined)),
  tahan_nota: z.object({ versi: Versi, nama_tahan: z.string().min(1).max(40), keranjang: z.record(z.string(), z.unknown()) }),
  lanjutkan_nota_ditahan: z.object({ versi: Versi, nota_ditahan_id: Id, status: z.enum(["dilanjutkan", "dibuang"]) }),
  minta_cetak: z.object({
    versi: Versi, jenis_dokumen: z.enum(["nota", "kwitansi", "ringkasan_kas", "daftar_harga"]),
    nota_id: Id.optional(), pembayaran_id: Id.optional(), sesi_kas_id: Id.optional(),
    salinan: z.union([z.number().int().min(1).max(5), z.null()]), perangkat: TeksNull(40),
  }),
  tandai_cetak: z.object({ versi: Versi, antrian_cetak_id: Id, status: z.enum(["dicetak", "dibatalkan"]) }),
  minta_persetujuan: z.object({
    versi: Versi,
    jenis_aksi: z.enum(["koreksi", "batalkan", "harga_manual", "diskon", "ongkir", "tingkat_murah", "tempo_lewat", "kas_keluar", "nota_kertas", "penyesuaian_stok"]),
    nota_id: IdAtauNull, alasan: z.string().min(1).max(200), rincian: z.record(z.string(), z.unknown()),
  }),
  batalkan_nota: z.object({
    versi: Versi, nota_id: Id, alasan: z.string().min(1).max(200), persetujuan_id: Id,
    pengembalian: z.union([z.null(), z.object({ metode: z.enum(["tunai", "transfer"]), referensi: TeksNull(100) })]),
  }),
};

/** The schema to check a payload with: kontrak's when it has one, else the web's twin, else none. */
export function skemaMuatan(aksi: Aksi): z.ZodType | null {
  return MUATAN[aksi] ?? WEB[aksi] ?? null;
}

export type IsiNotaT = z.infer<typeof IsiNota>;
