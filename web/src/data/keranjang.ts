// The cart: pure functions the Kasir screen uses. The total shown (and sent as total_tampil) is computed
// with packages/hitung from the device copy's prices (8.5.2); the database decides again on saving.
import { bagiBulat, GalatHitung, hitungKomisi, hitungNota, qtyMilli } from "@pos/hitung";
import type { BarisKatalog, NotaLengkap, PajakKasirBaris, PelangganToko, TingkatHarga, Toko } from "./jenis.ts";
import type { IsiNotaT } from "./muatan.ts";

export interface BarisKeranjang {
  barangId: string;
  satuanJualId: string;
  tokoId: string;
  /** payload form ("2", "0.5") */
  qty: string;
  /** [rev 3.16] a typed price; it needs no approval (decision 286) */
  hargaManual: { harga: number } | null;
  /**
   * [old stock first] The line was made by the automatic split of a twin pair (data/kembaran.ts), not typed by the cashier: the part
   * the twin (CV) item supplies, or one half of a selling unit filled from both. Screen-only: never sent to the server.
   */
  bagiKembaran?: true;
  /**
   * [old stock first] Only on a half of a unit "filled from both": its `hargaManual` was worked out by the split from the price of
   * the big unit `besar` (a selling unit row of the line's own item) at the price tier `tingkat`, when that unit's list price was `harga`, so it can be worked out again
   * when the tier or that price changes. [rev 3.56] Only `besar` is sent (`satuan_asal_id`): the commission of the line is measured against that unit.
   */
  hargaBagi?: { besar: string; tingkat: TingkatHarga; harga: number };
  /**
   * [rev 3.56] Only on a half of a unit "filled from both" whose price the cashier typed (`hargaBagi`, the split's own price, is gone then): the big
   * unit it came from, still sent as `satuan_asal_id`. It goes when the unit or the quantity is changed by hand, and it counts only while the partner half
   * is in the cart and the two make whole big units (`lepasAsalYatim`, data/kembaran.ts: judged on the whole cart, a store's part does not hold the partner).
   */
  satuanAsal?: string;
}

/** [rev 3.56] The big unit a half of a unit filled from both came from, whatever its price is now; null for every other line. */
export const asalBaris = (b: Pick<BarisKeranjang, "hargaBagi" | "satuanAsal">): string | null => b.hargaBagi?.besar ?? b.satuanAsal ?? null;

export type Metode = "tunai" | "transfer" | "tempo";
/**
 * [rev 3.17] (decision 287) The single-store cart's choice: one method, or "campur": part in cash (`tunaiCampur`) and the rest by
 * transfer (with `referensi`), while the store allows it. A two-store cart keeps one method per store.
 */
export type MetodeKasir = Metode | "campur";

/**
 * One store's own part of a two-store cart that is not a line: its payment (one method per part, no mixed payment inside a nota,
 * its reference, its tempo approval; [rev 3.56] "campur" = carried in from a "Tunai + Transfer" cart: no method of its own yet, the save asks for one) and its own nota discount and delivery fee with their approvals (each nota has its own).
 */
export interface BayarBagian {
  metode: MetodeKasir;
  referensi: string;
  persetujuanTempoId: string | null;
  diskon: number;
  persetujuanDiskonId: string | null;
  ongkir: number;
  persetujuanOngkirId: string | null;
}
export const BAYAR_AWAL: BayarBagian = {
  metode: "tunai", referensi: "", persetujuanTempoId: null, diskon: 0, persetujuanDiskonId: null, ongkir: 0, persetujuanOngkirId: null,
};

/** [rev 3.52] (decision 385) The project of the sale: its tukang is the only one who may receive the sale's commission. */
export interface ProyekKeranjang {
  id: string;
  nama: string;
  tukangId: string;
  tukangNama: string;
}

/**
 * [rev 3.52] (decisions 383, 384) The commission recipient: a registered customer (never Umum). `tingkat` is his price tier per store (the
 * `tingkatHarga` of his row in that store, null = no terms there = Standar); a store without an entry is not read yet.
 */
export interface PenerimaKomisi {
  id: string;
  nama: string;
  tingkat: Record<string, TingkatHarga | null>;
  /**
   * [rev 3.53] (decision 398) the stores whose tier read kept failing: the entry of `tingkat` is then null but it is NOT "Standar"; the
   * amount is not shown and the nota goes with the recipient and 0, so the database answers with the real figure.
   */
  gagal?: Record<string, true>;
  /** [rev 3.54] a 16-digit NIK or NPWP is on file; absent = not read yet (nothing is said about it) */
  identitasLengkap?: boolean;
  /** [rev 3.54] (decision 401) a business: its commission is recorded but cannot be paid yet; absent = not read yet */
  badan?: boolean;
}

/** [rev 3.54] What the cart keeps of a recipient read from the database (VPelangganToko), beside his tier: never the number itself. */
export const sifatPenerima = (p: Pick<PelangganToko, "identitasLengkap" | "orangBadan">): Pick<PenerimaKomisi, "identitasLengkap" | "badan"> =>
  ({ identitasLengkap: p.identitasLengkap, badan: p.orangBadan === "badan" });

export interface Keranjang {
  kunci: string;
  /** the two-store save's cart id: made once with the cart and kept with `kunci` until the ok answer (6.3 rule 1) */
  keranjangId: string;
  /** a two-store cart's payment per store (toko id); the single-store cart uses `metode`, `referensi` and `persetujuanTempoId` */
  bayarToko: Record<string, BayarBagian>;
  baris: BarisKeranjang[];
  pelanggan: PelangganToko | null;
  jenisNota: "eceran" | "faktur_pajak";
  /** [rev 3.56] "Faktur pajak" was ticked by the customer's usual nota, not by the cashier: it goes off again in a store that is not PKP today. Screen-only. */
  fakturOtomatis?: boolean;
  tingkat: TingkatHarga | null;
  persetujuanTingkatId: string | null;
  diskon: number;
  persetujuanDiskonId: string | null;
  ongkir: number;
  persetujuanOngkirId: string | null;
  metode: MetodeKasir;
  uangDiterima: number | null;
  /** [rev 3.17] the cash part of "Tunai + Transfer" (whole rupiah; no change is given in this mode) */
  tunaiCampur: number | null;
  referensi: string;
  persetujuanTempoId: string | null;
  catatan: string;
  /** [rev 3.52] the project the sale is for, and who gets its commission (computed, never typed; neither is printed) */
  proyek: ProyekKeranjang | null;
  komisiUntuk: PenerimaKomisi | null;
}

export function keranjangKosong(kunci: string, keranjangId: string = crypto.randomUUID()): Keranjang {
  return {
    kunci, keranjangId, bayarToko: {}, baris: [], pelanggan: null, jenisNota: "eceran", tingkat: null, persetujuanTingkatId: null, diskon: 0, persetujuanDiskonId: null,
    ongkir: 0, persetujuanOngkirId: null, metode: "tunai", uangDiterima: null, tunaiCampur: null, referensi: "", persetujuanTempoId: null, catatan: "",
    proyek: null, komisiUntuk: null,
  };
}

/** The tier in force: the one chosen, else the customer's own in this store, else Standar (5.3 step 5). */
export const tingkatSendiri = (k: Pick<Keranjang, "pelanggan">): TingkatHarga => k.pelanggan?.tingkatHarga ?? "standar";
export const tingkatDipakai = (k: Pick<Keranjang, "pelanggan" | "tingkat">): TingkatHarga => k.tingkat ?? tingkatSendiri(k);

/** The price of a unit for a tier, or Standar with a "std" mark when the tier has none (8.3 rule). */
export function hargaUntuk(b: BarisKatalog, t: TingkatHarga): { harga: number | null; standar: boolean } {
  const h = t === "tukang" ? b.hargaTukang : t === "langganan" ? b.hargaLangganan : b.hargaStandar;
  if (h !== null) return { harga: h, standar: false };
  return { harga: b.hargaStandar, standar: t !== "standar" };
}

/**
 * [rev 3.56] The selling unit whose list price a cart line follows: its own, or the big unit of a half of a unit filled from both stores; null for
 * a price the cashier typed (no list price moves it).
 */
export const satuanHarga = (b: Pick<BarisKeranjang, "satuanJualId" | "hargaManual" | "hargaBagi">): string | null =>
  b.hargaBagi ? b.hargaBagi.besar : b.hargaManual ? null : b.satuanJualId;

/** The quantity rule of 2.1 rule 7 (per item since rev 3.4), checked before sending (8.5.5). */
export function periksaQty(qty: string, satuan: Pick<BarisKatalog, "isi" | "qtyPecahanBoleh">): "QTY_TIDAK_VALID" | "QTY_HARUS_BULAT" | "QTY_PECAHAN_TIDAK_VALID" | null {
  let q: bigint;
  let isi: bigint;
  try {
    q = qtyMilli(qty);
    isi = qtyMilli(satuan.isi);
  } catch {
    return "QTY_TIDAK_VALID";
  }
  if (!satuan.qtyPecahanBoleh && (q % 1000n !== 0n || (q * isi) % 1_000_000n !== 0n)) return "QTY_HARUS_BULAT";
  if (q % 100n !== 0n) return "QTY_PECAHAN_TIDAK_VALID";
  return null;
}

/** Add a quantity to the cart; the same item and unit adds to that line (12.5 #8). */
export function tambahBaris(baris: readonly BarisKeranjang[], b: Omit<BarisKeranjang, "hargaManual">): BarisKeranjang[] {
  const i = baris.findIndex((x) => x.satuanJualId === b.satuanJualId && !x.hargaManual);
  if (i < 0) return [...baris, { ...b, hargaManual: null }];
  const lama = baris[i]!;
  const jumlah = qtyMilli(lama.qty) + qtyMilli(b.qty);
  const teks = `${jumlah / 1000n}${jumlah % 1000n ? "." + (jumlah % 1000n).toString().padStart(3, "0").replace(/0+$/, "") : ""}`;
  return baris.map((x, j) => (j === i ? { ...x, qty: teks } : x));
}

// The total does not depend on the tax settings (prices include PPN: total = subtotal − diskon + ongkir),
// so the cart computes it with a neutral non-PKP setting; the database splits the PPN.
const PAJAK_NETRAL = { pkp: false, aturan_pembulatan: "urutan_coretax", tarif_ppn_bp: 0, dpp_pembilang: 1, dpp_penyebut: 1, dasar_ppn_faktur: "per_baris", dasar_ppn_eceran: "total" } as const;

export interface Hitungan {
  subtotal: number;
  total: number;
  /** price per cart line, as sent in total_tampil's computation */
  harga: { harga: number; standar: boolean }[];
  galat: string | null;
}

/**
 * `hargaTetap` (paper nota only, [rev 3.13 review]): the unit price at the paper date of each sales unit (`satuanJualId`) the
 * database priced in a HARGA_BERUBAH answer; it replaces the catalog's price of a non-manual line of that unit (a manual
 * price keeps its own, a unit without an entry keeps the catalog's).
 */
export function hitungKeranjang(k: Keranjang, satuan: (id: string) => BarisKatalog | null, hargaTetap?: Readonly<Record<string, number>> | null): Hitungan {
  const t = tingkatDipakai(k);
  const harga = k.baris.map((b) => {
    if (b.hargaManual) return { harga: b.hargaManual.harga, standar: false };
    const tetap = hargaTetap?.[b.satuanJualId];
    if (tetap !== undefined) return { harga: tetap, standar: false };
    const s = satuan(b.satuanJualId);
    const h = s ? hargaUntuk(s, t) : { harga: null, standar: false };
    return { harga: h.harga ?? 0, standar: h.standar };
  });
  if (k.baris.length === 0) return { subtotal: 0, total: 0, harga, galat: null };
  try {
    const h = hitungNota({ pajak: PAJAK_NETRAL, jenis_nota: "eceran", baris: k.baris.map((b, i) => ({ qty: b.qty, harga_satuan: harga[i]!.harga })), diskon: k.diskon, ongkir: k.ongkir });
    return { subtotal: h.subtotal, total: h.total, harga, galat: null };
  } catch (e) {
    const sub = k.baris.reduce((a, b, i) => a + Number((qtyMilli(b.qty) * BigInt(harga[i]!.harga) + 500n) / 1000n), 0);
    return { subtotal: sub, total: Math.max(0, sub - k.diskon + k.ongkir), harga, galat: e instanceof GalatHitung ? e.kode : "MUATAN_TIDAK_VALID" };
  }
}

/**
 * [rev 3.52] (decisions 383, 387) What hitungKomisi needs of a store's tax settings: `pajak` (the PPN parameters) and the switch
 * `komisiSelisihPenuh`; [rev 3.53] (decision 390) `dasarPersen` and `tarifBp` for the PPh 21 of a payment (potongKomisi). The screen's
 * total does not depend on the PPN (PAJAK_NETRAL), but the commission of a PKP store does. `kunci` names the row in force (its date and
 * creation instant). `gagal`: the read of the settings kept failing, so what is shown is not known to be right.
 */
export interface PajakKomisi {
  pajak: { pkp: boolean; aturan_pembulatan: "urutan_coretax" | "urutan_brief"; tarif_ppn_bp: number; dpp_pembilang: number; dpp_penyebut: number };
  selisihPenuh: boolean;
  dasarPersen: number;
  tarifBp: number;
  kunci: string;
  gagal?: true;
}

/** Nothing is known of the store's tax settings (not read yet, or no row in force): not PKP, the whole difference. The database decides again. */
export const PAJAK_KOMISI_NETRAL: PajakKomisi = { pajak: PAJAK_NETRAL, selisihPenuh: false, dasarPersen: 0, tarifBp: 0, kunci: "" };
/** The settings read kept failing: as the neutral ones, but flagged (the screen does not show a figure it cannot stand behind). */
export const PAJAK_KOMISI_GAGAL: PajakKomisi = { ...PAJAK_KOMISI_NETRAL, gagal: true };

/** Compare two timestamp texts by the real time (the text may carry no, or a different number of, fraction digits); the text itself when one cannot be read. */
function waktuUrut(a: string, b: string): number {
  const x = Date.parse(a);
  const y = Date.parse(b);
  return Number.isNaN(x) || Number.isNaN(y) ? a.localeCompare(b) : x - y;
}

/**
 * The tax row in force on `tanggal`, as the database picks it (_pengaturan_pajak_berlaku): the latest `berlakuMulai` on or before the
 * date, ties by `dibuatPada`; null when no row is in force.
 */
export function pajakBerlaku<T extends Pick<PajakKasirBaris, "berlakuMulai" | "dibuatPada">>(baris: readonly T[], tanggal: string): T | null {
  return [...baris].filter((x) => x.berlakuMulai <= tanggal)
    .sort((a, b) => b.berlakuMulai.localeCompare(a.berlakuMulai) || waktuUrut(b.dibuatPada, a.dibuatPada))[0] ?? null;
}

/** The commission settings of the tax row in force on `tanggal` (PajakKasir rows); null when no row is in force. */
export function pajakKomisiDari(baris: readonly PajakKasirBaris[], tanggal: string): PajakKomisi | null {
  const r = pajakBerlaku(baris, tanggal);
  if (!r) return null;
  return {
    pajak: { pkp: r.pkp, aturan_pembulatan: r.aturanPembulatan, tarif_ppn_bp: r.tarifPpnBp, dpp_pembilang: r.dppPembilang, dpp_penyebut: r.dppPenyebut },
    selisihPenuh: r.komisiSelisihPenuh === true, dasarPersen: r.komisiDasarPersen, tarifBp: r.komisiTarifBp, kunci: `${r.berlakuMulai}|${r.dibuatPada}`,
  };
}

/**
 * [rev 3.53] (decisions 389-391) One saved nota that carries a commission, as the after-save screen offers to pay it ("Bayar komisi
 * sekarang?"): the nota, its store (`tokoNama` only when the cart had two stores), the recipient and the gross commission the database saved.
 */
export interface KomisiBayar {
  tokoId: string;
  tokoNama: string | null;
  notaId: string;
  penerimaId: string;
  penerimaNama: string;
  bruto: number;
  /** the store's tax row the till read for the commission (the panel reads it itself when it is null) */
  pajak: PajakKomisi | null;
  /** [rev 3.54] (decision 401) the recipient is a business: no payment is offered */
  badan: boolean;
  /** [rev 3.54] false: no 16-digit NIK or NPWP on file (null = not known) */
  identitasLengkap: boolean | null;
  /** [rev 3.54] the nota, or a part of it, is on tempo: the buyer has not paid that yet */
  tempo: boolean;
  /** [rev 3.54] when the nota was saved, by the database: a payment from his balance since then holds the panel (kabar-komisi.ts `dibayarSejakNota`) */
  waktuNota: string;
}

/** [rev 3.54] Whether the store withholds PPh 21 from a commission now (a tax row that was read, with a rate above 0): only then is a NIK or NPWP needed. */
export const adaTarifKomisi = (p: PajakKomisi | null | undefined): boolean => !!p && !p.gagal && p.dasarPersen > 0 && p.tarifBp > 0;

/** The computed commission of one store's nota: the difference and the commission (hitungKomisi). */
export interface HasilKomisi {
  tokoId: string;
  selisih: number;
  /** what the device computed (0 = no commission) */
  hitung: number;
  /** what is shown and sent: `hitung`, or the figure the database answered in KOMISI_BERUBAH while the cart is unchanged */
  jumlah: number;
  tetap: boolean;
  /** the recipient's tier (or the store's tax settings) could not be read and no database figure is known yet: no amount is shown */
  takDikenal: boolean;
}

/**
 * [rev 3.52] (decisions 383, 384, 388) The commission of one nota (a single-store cart, or one store's part): per goods line, the line
 * result of hitungNota (`jumlah`, after its share of the nota discount) against the price of the line's selling unit at the recipient's
 * tier in this store (Standar when the tier has no price, no difference when the unit has no price at all), as `hitungKomisi` works it
 * out. null when there is no recipient, no line, or the arithmetic refuses the cart (the total shows why).
 * [rev 3.56] A half of a unit filled from both stores is measured against his price of THAT unit x the line unit's isi / the big unit's isi,
 * half up, exactly as step 14 of the database does with `satuan_asal_id`, also when the cashier typed the half's price (a negotiated dus).
 */
export function komisiBagian(
  sub: Keranjang, h: Hitungan, satuan: (id: string) => BarisKatalog | null, tokoId: string, pajak: PajakKomisi | null,
): { selisih: number; komisi: number; takDikenal: boolean } | null {
  const p = sub.komisiUntuk;
  if (!p || !sub.baris.length || h.galat) return null;
  const tingkat = p.tingkat[tokoId] ?? "standar";
  try {
    const nota = hitungNota({
      pajak: PAJAK_NETRAL, jenis_nota: "eceran", baris: sub.baris.map((b, i) => ({ qty: b.qty, harga_satuan: h.harga[i]!.harga })), diskon: sub.diskon, ongkir: sub.ongkir,
    });
    const baris = nota.baris.filter((x) => x.jenis_baris === "barang").map((x) => {
      const b = sub.baris[x.no_baris - 1]!;
      const s = satuan(b.satuanJualId);
      const asalId = asalBaris(b);
      const asal = asalId ? satuan(asalId) : s;
      const harga = asal ? hargaUntuk(asal, tingkat).harga : null;
      if (!asalId || !s || !asal || harga === null) return { jumlah: x.jumlah, qty: x.qty, harga_dasar: harga };
      return { jumlah: x.jumlah, qty: x.qty, harga_dasar: Number(bagiBulat(BigInt(harga) * qtyMilli(s.isi), qtyMilli(asal.isi))) };
    });
    const k = pajak ?? PAJAK_KOMISI_NETRAL;
    const r = hitungKomisi({ pajak: k.pajak, selisih_penuh: k.selisihPenuh, baris });
    return { selisih: r.selisih, komisi: r.komisi, takDikenal: p.gagal?.[tokoId] === true || k.gagal === true };
  } catch {
    return null;
  }
}

/**
 * [rev 3.52] The commission per store of the cart as it stands: one entry for a single-store cart, one per part of a two-store cart (in
 * ascending store id), none without a recipient. `tetap` holds the figures the database answered in KOMISI_BERUBAH for this very cart.
 */
export function komisiKeranjang(
  k: Keranjang, h: Hitungan, bagian: readonly BagianToko[], satuan: (id: string) => BarisKatalog | null,
  pajak: (tokoId: string) => PajakKomisi | null, tetap: Readonly<Record<string, number>> | null,
): HasilKomisi[] {
  if (!k.komisiUntuk) return [];
  const bagianToko = bagian.length ? bagian.map((b) => ({ tokoId: b.tokoId, sub: b.sub, h: b.h }))
    : k.baris.length ? [{ tokoId: k.baris[0]!.tokoId, sub: k, h }] : [];
  return bagianToko.flatMap((b) => {
    const r = komisiBagian(b.sub, b.h, satuan, b.tokoId, pajak(b.tokoId));
    if (!r) return [];
    const t = tetap?.[b.tokoId];
    // a figure the database answered ends the doubt about an unreadable tier; until then the device's own figure is not shown (it would say 0)
    const takDikenal = r.takDikenal && t === undefined;
    return [{ tokoId: b.tokoId, selisih: r.selisih, hitung: r.komisi, jumlah: t ?? (takDikenal ? 0 : r.komisi), tetap: t !== undefined, takDikenal }];
  });
}

/**
 * The amount each store's nota carries, by store id: [rev 3.53] (decision 398) with a recipient chosen every nota names him, also with an
 * amount of 0 (the database computes every time and answers KOMISI_BERUBAH when the figure differs).
 */
export const jumlahKomisi = (hasil: readonly HasilKomisi[]): Record<string, number> =>
  Object.fromEntries(hasil.map((x) => [x.tokoId, x.jumlah]));

/**
 * [rev 3.52] What a KOMISI_BERUBAH figure holds for: the cart's lines ([rev 3.56] with the big unit a half came from), customer, tier, discounts, ongkir, project and recipient; [rev 3.53] also
 * the prices of the lines (`harga`, as the screen shows them, so a price list read again drops an old figure) and the identity of each
 * store's tax row (`pajak`, in ascending store id). Any change gives another text, so the figure is dropped and the commission is worked
 * out again.
 */
export const sidikKomisi = (k: Keranjang, harga: readonly number[], pajak: readonly (PajakKomisi | null)[]): string => JSON.stringify([
  k.baris.map((b) => [b.barangId, b.satuanJualId, b.tokoId, b.qty, b.hargaManual?.harga ?? null, asalBaris(b)]),
  k.pelanggan?.pelangganId ?? null, k.pelanggan?.tingkatHarga ?? null, k.tingkat, k.diskon, k.ongkir,
  Object.entries(k.bayarToko).sort(([a], [b]) => (a < b ? -1 : 1)).map(([t, b]) => [t, b.diskon, b.ongkir]),
  k.proyek?.id ?? null, k.komisiUntuk?.id ?? null, harga, pajak.map((x) => (x ? [x.kunci, x.gagal === true] : null)),
]);

/** A held cart's or an old nota's project and recipient ids (the names are read by the screen), for the pre-fill. */
export const komisiDariMuatan = (m: Record<string, unknown>): { proyekId: string | null; penerimaId: string | null } => {
  const kom = m.komisi as { penerima_id?: unknown } | null | undefined;
  return {
    proyekId: typeof m.proyek_id === "string" ? m.proyek_id : null,
    penerimaId: kom && typeof kom.penerima_id === "string" ? kom.penerima_id : null,
  };
};
export const komisiDariNota = (n: Pick<NotaLengkap, "komisi" | "proyek_id">): { proyekId: string | null; penerimaId: string | null } => ({
  proyekId: n.proyek_id ?? null, penerimaId: n.komisi?.penerima_id ?? null,
});

export interface Perlu {
  diskon: boolean;
  ongkir: boolean;
  tingkat: boolean;
  tempo: "TEMPO_PERLU_PELANGGAN" | "TEMPO_TIDAK_DIIZINKAN" | "TEMPO_JATUH_TEMPO" | "TEMPO_LEWAT_LIMIT" | null;
}

/** What needs an approval before sending ("perlu persetujuan", SiapaSaya limits, 8.2). */
export function periksaPersetujuan(k: Keranjang, toko: Toko, h: Hitungan, satuan: (id: string) => BarisKatalog | null): Perlu {
  const diskon = k.diskon > 0 && k.diskon > toko.batasDiskonBebas && BigInt(k.diskon) * 100n > BigInt(toko.batasDiskonBebasPersen) * BigInt(h.subtotal);
  const ongkir = k.ongkir > toko.batasOngkirBebas;
  let tingkat = false;
  if (k.tingkat && k.tingkat !== tingkatSendiri(k)) {
    tingkat = k.baris.some((b) => {
      const s = satuan(b.satuanJualId);
      if (!s || b.hargaManual) return false;
      return (hargaUntuk(s, k.tingkat!).harga ?? 0) < (hargaUntuk(s, tingkatSendiri(k)).harga ?? 0);
    });
  }
  let tempo: Perlu["tempo"] = null;
  if (k.metode === "tempo") {
    const p = k.pelanggan;
    if (!p) tempo = "TEMPO_PERLU_PELANGGAN";
    else if (!p.tempoAktif) tempo = "TEMPO_TIDAK_DIIZINKAN";
    else if (p.saldoLewat > 0) tempo = "TEMPO_JATUH_TEMPO";
    else if (p.saldoTempo + h.total > (p.limitTempo ?? 0)) tempo = "TEMPO_LEWAT_LIMIT";
  }
  // [rev 3.16] a manual price needs no approval (decision 286)
  return {
    diskon: diskon && !k.persetujuanDiskonId, ongkir: ongkir && !k.persetujuanOngkirId, tingkat: tingkat && !k.persetujuanTingkatId,
    tempo: tempo && tempo !== "TEMPO_PERLU_PELANGGAN" && k.persetujuanTempoId ? null : tempo,
  };
}

/** [rev 3.17] Why a "Tunai + Transfer" cart cannot be saved yet (the cash part must be above 0 and below the total), or null. */
export function galatCampur(tunai: number | null, total: number): string | null {
  return tunai === null || !Number.isSafeInteger(tunai) || tunai <= 0 || tunai >= total ? "Tunai harus lebih kecil dari total; sisanya transfer" : null;
}

/**
 * [rev 3.17] (decision 287) The two payment rows of "Tunai + Transfer": the cash part with no change (uang_diterima is the part
 * itself) and the rest of the total by transfer with its reference. The database checks again that they add up to the total.
 */
export function bayarCampur(tunai: number, total: number, referensi: string): IsiNotaT["pembayaran"] {
  return [
    { metode: "tunai", jumlah: tunai, uang_diterima: tunai, referensi: null },
    { metode: "transfer", jumlah: total - tunai, uang_diterima: null, referensi: referensi.trim() || null },
  ];
}

/** The simpan_nota payload (5.1) of the cart. */
export function muatanNota(k: Keranjang, h: Hitungan, opsi: { mintaCetak: boolean; perangkat: string | null; komisi?: number | null }): IsiNotaT & { versi: 1 } {
  const tunai = k.metode === "tunai";
  const metode = k.metode;
  return {
    versi: 1,
    jenis_nota: k.jenisNota,
    pelanggan_id: k.pelanggan?.pelangganId ?? null,
    tingkat_harga: k.tingkat,
    persetujuan_tingkat_id: k.persetujuanTingkatId,
    baris: k.baris.map((b) => ({
      barang_id: b.barangId, satuan_jual_id: b.satuanJualId, qty: b.qty,
      harga_manual: b.hargaManual ? { harga: b.hargaManual.harga } : null,
      // [rev 3.56] a half of a unit filled from both stores names that unit (it decides the commission only)
      ...(asalBaris(b) ? { satuan_asal_id: asalBaris(b) } : {}),
    })),
    diskon_nota: k.diskon > 0 ? { jumlah: k.diskon, persetujuan_id: k.persetujuanDiskonId } : null,
    ongkir: k.ongkir,
    persetujuan_ongkir_id: k.ongkir > 0 ? k.persetujuanOngkirId : null,
    pembayaran: metode === "campur" ? bayarCampur(k.tunaiCampur ?? 0, h.total, k.referensi) : [{
      metode, jumlah: h.total,
      uang_diterima: tunai ? (k.uangDiterima ?? h.total) : null,
      referensi: metode === "transfer" ? (k.referensi.trim() || null) : null,
    }],
    persetujuan_tempo_id: k.metode === "tempo" ? k.persetujuanTempoId : null,
    // [rev 3.52] the amount is the one the screen computed (komisiKeranjang); the database computes it again (decision 383)
    // [rev 3.53] (decision 398) a chosen recipient is always named, also with 0; null only without a recipient (or without any figure)
    komisi: k.komisiUntuk && opsi.komisi !== undefined && opsi.komisi !== null && opsi.komisi >= 0 ? { penerima_id: k.komisiUntuk.id, jumlah: opsi.komisi } : null,
    proyek_id: k.proyek?.id ?? null,
    total_tampil: h.total,
    minta_cetak: opsi.mintaCetak,
    salinan: null,
    perangkat: opsi.perangkat,
    catatan: k.catatan.trim() || null,
  };
}

/** The store ids of the cart's lines, ascending (the order the database saves a two-store cart in). */
export const tokoKeranjang = (k: Pick<Keranjang, "baris">): string[] => [...new Set(k.baris.map((b) => b.tokoId))].sort();

/**
 * [rev 3.56] A store's own part of the payment. Until the cashier sets something for that part it has the method chosen for the cart, so a cart
 * that becomes two-store never turns Transfer or Tempo into Tunai; a transfer's reference is each part's own (decision 284 c) and is asked again.
 */
export const bayarBagian = (k: Pick<Keranjang, "bayarToko" | "metode">, tokoId: string): BayarBagian =>
  k.bayarToko[tokoId] ?? { ...BAYAR_AWAL, metode: k.metode };

/**
 * [rev 3.56] A two-store cart back at one store: the remaining part's method and reference become the cart's. The parts themselves go (discount,
 * delivery fee and approvals were each store's own), so a later two-store stage starts from the method the cart has then.
 */
export function kembaliSatuToko(k: Keranjang): Keranjang {
  const t = tokoKeranjang(k);
  const b = t.length === 1 ? bayarBagian(k, t[0]!) : null;
  return { ...k, bayarToko: {}, ...(b ? { metode: b.metode, referensi: b.referensi } : {}) };
}

/** [rev 3.56] The name of a payment method on the screen. */
export const namaMetode = (m: MetodeKasir): string => (m === "tunai" ? "Tunai" : m === "transfer" ? "Transfer" : m === "tempo" ? "Tempo" : "Tunai + Transfer");

/** [rev 3.56] Why the method shown cannot be used in this store (switched off there), or null. The cashier chooses another: it is never changed for him. */
export const galatMetode = (m: MetodeKasir, toko: Pick<Toko, "nama" | "transferAktif" | "tempoAktif">): string | null =>
  ((m === "transfer" && !toko.transferAktif) || (m === "tempo" && !toko.tempoAktif) ? `${toko.nama} tidak menerima ${namaMetode(m)}; pilih cara bayar lain` : null);

/** One store's part of a two-store cart: its lines (`k.baris[idx[j]]`), the part as a cart of its own, and its own total. */
export interface BagianToko {
  tokoId: string;
  idx: number[];
  sub: Keranjang;
  h: Hitungan;
}

/**
 * [two-store cart] The cart split by each line's `tokoId` (nothing else decides a line's store), one part per store in ascending
 * store id. A part is a cart of its own: that store's lines, that store's terms of the customer (`pelanggan(toko)`), the cart's
 * tier choice, that store's payment, its own discount and delivery fee (each nota has its own), and no faktur or approval of the
 * whole cart (a two-store cart cannot carry them; a single discount or delivery fee still set on the cart blocks, `fiturTerpasang`). Its total is the existing single-store arithmetic called for that part: no money arithmetic here.
 */
export function pecahKeranjang(k: Keranjang, satuan: (id: string) => BarisKatalog | null, pelanggan: (toko: string) => PelangganToko | null): BagianToko[] {
  return tokoKeranjang(k).map((tokoId) => {
    const idx = k.baris.flatMap((b, i) => (b.tokoId === tokoId ? [i] : []));
    const bayar = bayarBagian(k, tokoId);
    const sub: Keranjang = {
      ...k, baris: idx.map((i) => k.baris[i]!), pelanggan: pelanggan(tokoId), jenisNota: "eceran", persetujuanTingkatId: null,
      diskon: bayar.diskon, persetujuanDiskonId: bayar.persetujuanDiskonId, ongkir: bayar.ongkir, persetujuanOngkirId: bayar.persetujuanOngkirId,
      metode: bayar.metode, referensi: bayar.referensi, persetujuanTempoId: bayar.persetujuanTempoId, uangDiterima: null,
    };
    return { tokoId, idx, sub, h: hitungKeranjang(sub, satuan) };
  });
}

/** True when a store's part holds a discount or delivery fee of its own (what a cart back at one store would lose). */
export const adaIsianBagian = (k: Pick<Keranjang, "bayarToko">): boolean => Object.values(k.bayarToko).some((b) => b.diskon > 0 || b.ongkir > 0);

/** What the cart carries that a two-store cart cannot (it belongs to one nota and has no owner among two): the names to remove. */
export function fiturTerpasang(k: Keranjang): string[] {
  const nama: string[] = [];
  if (k.diskon > 0) nama.push("diskon nota");
  if (k.ongkir > 0) nama.push("ongkos kirim");
  if (k.jenisNota === "faktur_pajak") nama.push("faktur pajak");
  return nama;
}

/**
 * One "uang diterima" for the cash parts together, shared out so every part's change is exact: each cash part before the last gets
 * exactly its own total, the last cash part gets the rest (its change is the whole change). `null` (nothing typed) and a part that
 * is not cash give `null`, which the payload reads as "exactly the part's total". The caller refuses a sum below the cash total.
 */
export function bagiUangDiterima(bagian: { tunai: boolean; total: number }[], uang: number | null): (number | null)[] {
  const hasil: (number | null)[] = bagian.map(() => null);
  if (uang === null) return hasil;
  const tunai = bagian.flatMap((b, i) => (b.tunai ? [i] : []));
  let sisa = uang;
  tunai.forEach((i, n) => {
    if (n < tunai.length - 1) { hasil[i] = bagian[i]!.total; sisa -= bagian[i]!.total; } else hasil[i] = sisa;
  });
  return hasil;
}

/**
 * The two-store save's payload: `keranjang_id` and one part per store (the store, and the part's simpan_nota payload without
 * versi: its own lines, total_tampil and one payment of its own method). One customer for both; each part prints as a single
 * nota does (`minta_cetak`, `salinan`, `perangkat`). `k.uangDiterima` is shared out by `bagiUangDiterima`.
 */
export function muatanKeranjang(k: Keranjang, bagian: BagianToko[], opsi: { mintaCetak: boolean; perangkat: string | null; komisi?: Readonly<Record<string, number>> | null }): Record<string, unknown> {
  const terima = bagiUangDiterima(bagian.map((b) => ({ tunai: b.sub.metode === "tunai", total: b.h.total })), k.uangDiterima);
  return {
    versi: 1,
    keranjang_id: k.keranjangId,
    bagian: bagian.map((b, i) => {
      const { versi: _versi, ...nota } = muatanNota({ ...b.sub, uangDiterima: terima[i] ?? null }, b.h, { mintaCetak: opsi.mintaCetak, perangkat: opsi.perangkat, komisi: opsi.komisi?.[b.tokoId] ?? null });
      return { toko_id: b.tokoId, ...nota };
    }),
  };
}

/** The paper nota being entered: its number and date as written on the paper (4.5 simpan_nota_kertas). */
export interface IsianKertas {
  nomor: string;
  /** YYYY-MM-DD, empty until typed */
  tanggal: string;
}

/**
 * [rev 3.13] (decision 282) The simpan_nota_kertas payload of the cart: the paper's number (trimmed) and date, the
 * approval, and the cart as a simpan_nota payload without versi. The till never asks to print it (minta_cetak false):
 * the customer already holds the paper.
 */
export function muatanNotaKertas(k: Keranjang, h: Hitungan, perangkat: string | null, kertas: IsianKertas, persetujuanId: string, komisi: number | null = null) {
  const { versi: _versi, ...nota } = muatanNota(k, h, { mintaCetak: false, perangkat, komisi });
  return { versi: 1 as const, nomor_kertas: kertas.nomor.trim(), tanggal_kertas: kertas.tanggal, persetujuan_id: persetujuanId, nota };
}

/**
 * [rev 3.13 review] What the paper-date unit prices (HARGA_BERUBAH's answers, per sales unit) hold for: the paper date, the
 * customer and the tier. Another text drops them; a change of quantity or of the lines does not.
 */
export const sidikHargaKertas = (k: Keranjang, kertas: IsianKertas): string => JSON.stringify([
  kertas.tanggal, k.pelanggan?.pelangganId ?? null, tingkatDipakai(k),
]);

/**
 * The `rincian` of the nota_kertas approval (decision 228): the number, the paper date and the total the approver
 * saw. The cart's save key and customer are added by the approval dialog, as for every cart approval.
 */
export const rincianNotaKertas = (h: Hitungan, kertas: IsianKertas): Record<string, unknown> => ({
  total_tampil: h.total, nomor_kertas: kertas.nomor.trim(), tanggal_kertas: kertas.tanggal,
});

/**
 * What a nota_kertas approval was given for: the cart's save key and customer, the paper's number and date (the
 * database binds these and the total, decision 228) and the lines and method the approver saw. Any change gives a
 * different text, so the approval is dropped and asked again.
 */
export const sidikNotaKertas = (k: Keranjang, h: Hitungan, kertas: IsianKertas): string => JSON.stringify([
  k.kunci, k.pelanggan?.pelangganId ?? null, kertas.nomor.trim(), kertas.tanggal, h.total, k.metode,
  k.baris.map((b) => [b.barangId, b.satuanJualId, b.qty, b.hargaManual?.harga ?? null]),
]);

/**
 * [rev 3.13 review] The cart's own approvals (discount, delivery fee, tier, tempo) with their names; `id` picks
 * one approval, null every one. They are bound to a total, so a paper nota whose total rose has to ask them again.
 */
export function namaPersetujuanKeranjang(k: Keranjang, id: string | null): string[] {
  const cocok = (v: string | null | undefined): boolean => !!v && (id === null || v === id);
  const nama: string[] = [];
  if (cocok(k.persetujuanDiskonId)) nama.push("diskon");
  if (cocok(k.persetujuanOngkirId)) nama.push("ongkos kirim");
  if (cocok(k.persetujuanTingkatId)) nama.push("tingkat harga");
  if (cocok(k.persetujuanTempoId)) nama.push("tempo");
  return nama;
}

/**
 * [two-store cart] The approvals a two-store cart's stores hold (tempo, discount, delivery fee) that are `id` (null: every one),
 * with the store they belong to and their names, so a refusal can say which store's approval no longer holds.
 */
export function persetujuanBagian(k: Pick<Keranjang, "bayarToko">, id: string | null): { tokoId: string; nama: string[] }[] {
  const cocok = (v: string | null | undefined): boolean => !!v && (id === null || v === id);
  return Object.entries(k.bayarToko).flatMap(([tokoId, b]) => {
    const nama: string[] = [];
    if (cocok(b.persetujuanTempoId)) nama.push("tempo");
    if (cocok(b.persetujuanDiskonId)) nama.push("diskon");
    if (cocok(b.persetujuanOngkirId)) nama.push("ongkos kirim");
    return nama.length ? [{ tokoId, nama }] : [];
  });
}

/** The cart without the approval `id` (null: without any of them), a store's own ones included; the buttons "... perlu persetujuan" come back where needed. */
export function tanpaPersetujuan(k: Keranjang, id: string | null): Keranjang {
  const cocok = (v: string | null | undefined): boolean => !!v && (id === null || v === id);
  return {
    ...k,
    bayarToko: Object.fromEntries(Object.entries(k.bayarToko).map(([t, b]) => [t, {
      ...b,
      persetujuanTempoId: cocok(b.persetujuanTempoId) ? null : b.persetujuanTempoId,
      persetujuanDiskonId: cocok(b.persetujuanDiskonId) ? null : b.persetujuanDiskonId,
      persetujuanOngkirId: cocok(b.persetujuanOngkirId) ? null : b.persetujuanOngkirId,
    }])),
    persetujuanDiskonId: cocok(k.persetujuanDiskonId) ? null : k.persetujuanDiskonId,
    persetujuanOngkirId: cocok(k.persetujuanOngkirId) ? null : k.persetujuanOngkirId,
    persetujuanTingkatId: cocok(k.persetujuanTingkatId) ? null : k.persetujuanTingkatId,
    persetujuanTempoId: cocok(k.persetujuanTempoId) ? null : k.persetujuanTempoId,
  };
}

/** The database's limit of a typed (manual) unit price: `_m_uang(..., 0, 9000000000000)`. */
export const HARGA_MANUAL_MAKS = 9_000_000_000_000;

/** A held line's `harga_manual {harga}` back to the cart's form; anything but a whole price in 0..HARGA_MANUAL_MAKS is dropped. */
function hargaManualDariMuatan(v: unknown): { harga: number } | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const h = (v as { harga?: unknown }).harga;
  return typeof h === "number" && Number.isSafeInteger(h) && h >= 0 && h <= HARGA_MANUAL_MAKS ? { harga: h } : null;
}

/**
 * A held cart (tahan_nota's keranjang) back into the screen's cart; prices are re-read from the copy, except a typed
 * (manual) price, which needs no approval (decision 286) and is kept as typed.
 */
export function dariMuatan(m: Record<string, unknown>, kunci: string, toko: string): Keranjang {
  const k = keranjangKosong(kunci);
  const baris = (Array.isArray(m.baris) ? m.baris : []) as Record<string, unknown>[];
  k.baris = baris.map((b) => ({
    barangId: String(b.barang_id), satuanJualId: String(b.satuan_jual_id), qty: String(b.qty),
    tokoId: toko, hargaManual: hargaManualDariMuatan(b.harga_manual),
  }));
  k.jenisNota = m.jenis_nota === "faktur_pajak" ? "faktur_pajak" : "eceran";
  k.tingkat = (m.tingkat_harga as TingkatHarga | null) ?? null;
  const d = m.diskon_nota as { jumlah?: number } | null;
  k.diskon = d?.jumlah ?? 0;
  k.ongkir = typeof m.ongkir === "number" ? m.ongkir : 0;
  const p = (Array.isArray(m.pembayaran) ? m.pembayaran[0] : null) as { metode?: Metode } | null;
  k.metode = p?.metode ?? "tunai";
  k.catatan = typeof m.catatan === "string" ? m.catatan : "";
  return k;
}

/**
 * [rev 3.7] A Koreksi starts from the old nota: its item lines (the units, quantities and a manual price,
 * which needs no approval since rev 3.16), customer tier, discount and delivery fee; prices are re-read from the copy.
 * [rev 3.56] And its payment method: Tempo while the nota is still owed (`sisaTempo` > 0), so a Koreksi that leaves the payment alone leaves the
 * debt a debt; else the method it was paid with. A nota paid with two methods, or only with money carried from an older one, gives
 * "campur", which a Koreksi does not have: the cashier chooses.
 */
export function keranjangDariNota(n: NotaLengkap, kunci: string, sisaTempo: number): Keranjang {
  const k = keranjangKosong(kunci);
  k.baris = n.baris.filter((b) => b.jenis_baris === "barang" && b.barang_id && b.satuan_jual_id).map((b) => ({
    barangId: b.barang_id!, satuanJualId: b.satuan_jual_id!, tokoId: n.toko_id, qty: qtyPendek(b.qty),
    hargaManual: b.sumber_harga === "manual" ? { harga: b.harga_satuan } : null,
  }));
  k.jenisNota = n.jenis_nota;
  k.tingkat = (n.tingkat_harga as TingkatHarga | null) ?? null;
  k.diskon = n.diskon;
  k.ongkir = n.ongkir;
  const cara = [...new Set(n.pembayaran.filter((p) => p.jenis === "pada_nota").map((p) => p.metode))];
  k.metode = sisaTempo > 0 ? "tempo" : cara.length === 1 && cara[0] !== "pindahan" ? cara[0]! : "campur";
  return k;
}

/** "2.000" -> "2", "1.500" -> "1.5" (the payload form). */
function qtyPendek(q: string): string {
  const [u, p = ""] = q.split(".");
  const f = p.replace(/0+$/, "");
  return f ? `${u}.${f}` : u!;
}

/**
 * [rev 3.7] What was paid on a nota, as the database's _dibayar counts it (2.3.16): cash and transfer on the
 * nota, money carried from a replaced nota, less refunds, plus the tempo part already paid later
 * (the tempo rows minus the open balance VRiwayatNota shows). The database decides again at koreksi_nota.
 */
export function dibayarNota(n: Pick<NotaLengkap, "pembayaran">, sisaTempo: number): number {
  let d = 0;
  let tempo = 0;
  for (const p of n.pembayaran) {
    if (p.jenis === "pengembalian") d -= p.jumlah;
    else if (p.metode === "tempo") tempo += p.jumlah;
    else if (p.jenis === "pada_nota" || p.jenis === "pindahan") d += p.jumlah;
  }
  return d + Math.max(0, tempo - sisaTempo);
}
