// Helpers for the selling tests (simpan_nota, kas, tempo, print list). Opening stock, Piutang awal and
// approval rows are written directly by the owner inside pos.rutin, as the loading tool and the approval
// actions (later builds) would; everything else goes through the actions. Every name here is invented.
import type pg from "pg";
import { CV, type Jawaban, type OpsiAksi, PEMILIK, aksi, kunciBaru } from "./isi-uji.ts";

let urut = 0;
const sha = () => (++urut).toString(16).padStart(64, "0");

/** Runs fn inside a committed transaction with pos.rutin set (direct owner writes). */
export async function rutin<T>(k: pg.Client, fn: () => Promise<T>): Promise<T> {
  await k.query("BEGIN");
  try {
    await k.query("SELECT set_config('pos.rutin', 'uji', true)");
    const r = await fn();
    await k.query("COMMIT");
    return r;
  } catch (e) {
    await k.query("ROLLBACK");
    throw e;
  }
}

/** An opening-stock layer of `qty` base units at `biaya` per unit (batch, layer and saldo_awal movement). */
export async function isiStok(k: pg.Client, toko: string, barang: string, qty: string, biaya: number,
  waktu = "2026-11-25T03:00:00.000Z"): Promise<string> {
  return rutin(k, async () => {
    const b = await k.query(`INSERT INTO batch_saldo_awal (id, toko_id, jenis, nomor_batch, berkas_sha256, jumlah_baris, total_qty,
        total_nilai, catatan, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, 'stok', $2, $3, 1, $4::numeric, round($4::numeric * $5::bigint)::bigint, NULL, $6, $7) RETURNING id`,
      [toko, `S-${urut}`, sha(), qty, biaya, PEMILIK, waktu]);
    const l = await k.query(`INSERT INTO lapisan_stok (id, toko_id, barang_id, sumber, batch_saldo_awal_id, tanggal_masuk, qty_masuk,
        qty_sisa, biaya_satuan, biaya_tambahan, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, 'saldo_awal', $3, tanggal_wib($6::timestamptz), $4, $4, $5, 0, $6) RETURNING id`,
      [toko, barang, b.rows[0].id, qty, biaya, waktu]);
    await k.query(`INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty, biaya_satuan, nilai,
        terbuka, biaya_sementara, batch_saldo_awal_id, retur_toqoo, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, $3, tanggal_wib($7::timestamptz), $7, 'saldo_awal', $4::numeric, $5::bigint,
        bagi_bulat($4::numeric * 1000 * $5::bigint, 1000), false, false, $6, false, $8, $7)`,
      [toko, barang, l.rows[0].id, qty, biaya, b.rows[0].id, waktu, PEMILIK]);
    return l.rows[0].id as string;
  });
}

/** A Piutang awal row of `pelanggan` in `toko` (its own batch). */
export async function isiPiutangAwal(k: pg.Client, toko: string, pelanggan: string, jumlah: number, jatuhTempo: string,
  nomor: string): Promise<string> {
  return rutin(k, async () => {
    const b = await k.query(`INSERT INTO batch_saldo_awal (id, toko_id, jenis, nomor_batch, berkas_sha256, jumlah_baris, total_qty,
        total_nilai, catatan, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, 'piutang_awal', $2, $3, 1, NULL, $4, NULL, $5, '2026-11-25T03:00:00Z') RETURNING id`,
      [toko, `P-${urut}`, sha(), jumlah, PEMILIK]);
    const a = await k.query(`INSERT INTO piutang_awal (id, toko_id, pelanggan_id, nomor_asal, tanggal_asal, jatuh_tempo, jumlah,
        batch_saldo_awal_id, catatan, dibuat_oleh, dibuat_pada)
      VALUES (gen_random_uuid(), $1, $2, $3, '2026-11-01', $4, $5, $6, NULL, $7, '2026-11-25T03:00:00Z') RETURNING id`,
      [toko, pelanggan, nomor, jatuhTempo, jumlah, b.rows[0].id, PEMILIK]);
    return a.rows[0].id as string;
  });
}

export interface OpsiSetuju {
  toko?: string;
  nilai?: number;
  keputusan?: "disetujui" | "ditolak" | null;
  diminta?: string;
  diputuskan?: string;
  /** the minta row's time; kedaluwarsa_pada is 30 minutes later */
  waktu?: string;
  catatan?: string | null;
  /** the request's rincian: the figure it approves (rev 3.6, compared at use) */
  rincian?: Record<string, unknown> | null;
  /** the nota concerned (koreksi, batalkan, or the nota a cart replaces) */
  nota?: string | null;
}

/** An approval request ('minta') and, unless keputusan is null, its decision ('putusan'); returns the request id. */
export async function buatPersetujuan(k: pg.Client, jenis: string, o: OpsiSetuju = {}): Promise<string> {
  const waktu = o.waktu ?? "2027-01-05T02:50:00.000Z";
  return rutin(k, async () => {
    const m = await k.query(`INSERT INTO permintaan_persetujuan (id, toko_id, jenis_baris, jenis_aksi, nilai_banding, alasan,
        diminta_oleh, kedaluwarsa_pada, permintaan_aksi_id, dibuat_pada, rincian, nota_id)
      VALUES (gen_random_uuid(), $1, 'minta', $2, $3, 'Uji persetujuan', $4, $5::timestamptz + interval '30 minutes', $6, $5, $7, $8)
      RETURNING id`, [o.toko ?? CV, jenis, o.nilai ?? 100_000_000, o.diminta ?? PEMILIK, waktu, kunciBaru(),
        o.rincian == null ? null : JSON.stringify(o.rincian), o.nota ?? null]);
    const id = m.rows[0].id as string;
    if (o.keputusan !== null) {
      await k.query(`INSERT INTO permintaan_persetujuan (id, toko_id, jenis_baris, permintaan_id, kunci_putusan, jenis_aksi, keputusan,
          diputuskan_oleh, cara, catatan, permintaan_aksi_id, dibuat_pada)
        VALUES (gen_random_uuid(), $1, 'putusan', $2, $2, $3, $4, $5, 'pin_di_kasir', $6, $7, $8::timestamptz + interval '1 minute')`,
        [o.toko ?? CV, id, jenis, o.keputusan ?? "disetujui", o.diputuskan ?? PEMILIK,
          o.catatan === undefined ? "Disetujui uji" : o.catatan, kunciBaru(), waktu]);
    }
    return id;
  });
}

/** Sum of qty_sisa of an item's layers, as text with 3 decimals. */
export async function sisaStok(k: pg.Client, barang: string): Promise<string> {
  const r = await k.query("SELECT coalesce(sum(qty_sisa), 0)::numeric(14,3)::text AS s FROM lapisan_stok WHERE barang_id = $1", [barang]);
  return r.rows[0].s;
}

export interface NotaUji {
  jenis_nota?: "eceran" | "faktur_pajak";
  pelanggan_id?: string | null;
  tingkat_harga?: string | null;
  persetujuan_tingkat_id?: string | null;
  baris: { barang_id: string; satuan_jual_id: string; qty: string; harga_manual?: { harga: number; persetujuan_id?: string | null } | null }[];
  diskon_nota?: { jumlah: number; persetujuan_id: string | null } | null;
  ongkir?: number;
  persetujuan_ongkir_id?: string | null;
  /** the payment method (one entry for the whole total), or the entries themselves */
  bayar?: "tunai" | "transfer" | "tempo" | { metode: string; jumlah: number; uang_diterima?: number | null; referensi?: string | null }[];
  uang_diterima?: number | null;
  persetujuan_tempo_id?: string | null;
  komisi?: { penerima_id: string; jumlah: number } | null;
  /** [rev 3.52] sent only when set (absent = no project) */
  proyek_id?: string | null;
  total_tampil?: number;
  minta_cetak?: boolean;
  salinan?: number | null;
  perangkat?: string | null;
  catatan?: string | null;
}

/** The 5.1 payload of a test nota: total_tampil and the single payment are filled with `total`. */
export function muatanNota(n: NotaUji, total: number): Record<string, unknown> {
  const bayar = n.bayar ?? "tunai";
  return {
    versi: 1, jenis_nota: n.jenis_nota ?? "eceran", pelanggan_id: n.pelanggan_id ?? null, tingkat_harga: n.tingkat_harga ?? null,
    persetujuan_tingkat_id: n.persetujuan_tingkat_id ?? null,
    baris: n.baris.map((b) => ({ harga_manual: null, ...b })),
    diskon_nota: n.diskon_nota ?? null, ongkir: n.ongkir ?? 0, persetujuan_ongkir_id: n.persetujuan_ongkir_id ?? null,
    pembayaran: typeof bayar === "string"
      ? [{ metode: bayar, jumlah: total, uang_diterima: bayar === "tunai" ? (n.uang_diterima ?? null) : null, referensi: null }]
      : bayar,
    persetujuan_tempo_id: n.persetujuan_tempo_id ?? null, komisi: n.komisi ?? null,
    total_tampil: n.total_tampil ?? total, minta_cetak: n.minta_cetak ?? false, salinan: n.salinan ?? null,
    perangkat: n.perangkat ?? null, catatan: n.catatan ?? null,
    ...(n.proyek_id !== undefined ? { proyek_id: n.proyek_id } : {}),
  };
}

/**
 * Saves a test nota as a device does: the first send shows total 1, the database answers HARGA_BERUBAH with
 * the real total, and the same key is sent again with it (5.3 step 12). Any other answer of the first send
 * is returned as it is.
 */
export async function simpanNota(k: pg.Client, uid: string, toko: string, n: NotaUji, opsi: OpsiAksi = {}): Promise<Jawaban> {
  const kunci = opsi.kunci ?? kunciBaru();
  if (n.total_tampil !== undefined) return aksi(k, uid, toko, "simpan_nota", muatanNota(n, n.total_tampil), { ...opsi, kunci });
  const a = await aksi(k, uid, toko, "simpan_nota", muatanNota(n, 1), { ...opsi, kunci });
  if (a.kode !== "HARGA_BERUBAH") return a;
  return aksi(k, uid, toko, "simpan_nota", muatanNota(n, a.rincian.total), { ...opsi, kunci });
}
