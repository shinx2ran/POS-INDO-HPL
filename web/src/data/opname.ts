// The stock-count screens' data (spec 4.9, 7.6, 8.2 DaftarOpname / TinjauOpname / TautanOpname): the shapes the
// adapter returns, the mapping of the SQL Connect rows, the payloads, the one call that is not an action
// (the signed-in function buatTautanHitung) with the device rules of 6.3 around it, and the small rules the
// screens share (the status of an area, the status of a link). The database decides every rule; the checks
// here only keep a malformed payload from leaving the device.
import { type DataBuatTautanHitung, type Jawaban, normalUuid, PESAN_KODE, type StatusOpname } from "@pos/kontrak";
import { type Adapter, GalatTransport } from "./adapter.ts";
import { BATAS_TRY_BAWAAN, denganBatas, type OpsiKirim } from "./kirim.ts";

// ---- what the reads return ----

/** DaftarOpname (VStokOpname): one count. `area` is the list the view carries as JSON text. */
export interface OpnameRingkas {
  stokOpnameId: string;
  jenis: "stok" | "awal";
  lengkap: boolean;
  area: string[];
  judul: string;
  catatan: string | null;
  tanggal: string;
  dimulaiPada: string;
  dimulaiOleh: string;
  status: StatusOpname;
  selesaiPada: string | null;
  jumlahTautan: number;
  jumlahBaris: number;
}

/** `VTinjauOpname.status_area` (decision 247): the same on every row of a count. */
export interface StatusAreaBaris {
  area: string;
  status: "dihitung" | "belum";
}

/** TinjauOpname (VTinjauOpname): one item of the review before approval. Quantities are text with up to 3 decimals. */
export interface BarisTinjau {
  barangId: string;
  kode: string;
  nama: string;
  /** null: the item has no effective row (uncounted with stock, or rows of withdrawn links only) */
  qtyHitung: string | null;
  waktuAcuan: string | null;
  /** null on an opening count (no comparison) and on an item with no effective row */
  qtySistemSaatItu: string | null;
  selisih: string | null;
  stokSekarang: string;
  nilaiPerkiraan: number | null;
  /** the counted areas, joined by ", " by the view */
  area: string | null;
  penghitung: string | null;
  waktuDisesuaikan: boolean;
  tidakDihitung: boolean;
  terjualDiAntara: string | null;
  tidakDihitungUlang: string | null;
  dariTautanDitarik: string | null;
  dikirimDariPonselLain: boolean;
  dicatatSetelahHitung: boolean;
  statusArea: StatusAreaBaris[];
}

/**
 * RiwayatStokOpname (VRiwayatStokOpname, decision 280): one item's stock history since its base, split at the item's
 * count time. Quantities are base units as text with 3 decimals; every figure is the database's, and `cocok` says
 * whether base + the groups up to the count equal the stock at the count, and that + the groups after it equal the
 * system stock (false is an error to show, never hidden).
 */
export interface BarisRiwayatStok {
  barangId: string;
  kode: string;
  nama: string;
  satuanDasar: string;
  /** 'opname': the last approved count's result; 'saldo_awal': the opening load; 'kosong': neither (0) */
  dasarJenis: "opname" | "saldo_awal" | "kosong";
  dasarStokOpnameId: string | null;
  dasarJudul: string | null;
  /** the base count's waktu_acuan, or the latest opening-load movement; null for 'kosong' */
  dasarWaktu: string | null;
  dasarQty: string;
  /** the count time the stock is compared at (the review's waktuAcuan; for an uncounted item the approval's instant);
   *  null: not counted and not approved, so the split is "now" (every movement before it) */
  waktuHitung: string | null;
  /** the groups from the base up to the count time */
  pembelian: string;
  pembalikanPembelian: string;
  penjualan: string;
  /** Koreksi, Batalkan and (later) returns: the goods that came back from a nota */
  kembaliNota: string;
  penyesuaian: string;
  opname: string;
  lain: string;
  /** the system stock at the count time (the review's qtySistemSaatItu for a counted item) */
  stokSaatDihitung: string;
  /** the groups after the count time (this count's own result included) */
  pembelianSesudah: string;
  pembalikanPembelianSesudah: string;
  penjualanSesudah: string;
  kembaliNotaSesudah: string;
  penyesuaianSesudah: string;
  opnameSesudah: string;
  lainSesudah: string;
  stokSistem: string;
  cocok: boolean;
}

/** TautanOpname (VTautanHitung): one link of a count. There is no code or hash here (7.6). */
export interface TautanOpnameBaris {
  tautanHitungId: string;
  namaPenghitung: string;
  area: string[];
  hitungUlang: boolean;
  ikatPonsel: boolean;
  dibuatPada: string;
  dibukaPada: string | null;
  dipakaiPada: string | null;
  ditarikPada: string | null;
  kedaluwarsaPada: string;
  jumlahBaris: number;
  /** the `_cek_tautan` conditions on the row, at the server's now (VTautanHitung.berlaku) */
  berlaku: boolean;
  dikirimDariPonselLain: boolean;
  /** [rev 3.21] (decision 291) a count typed on the PC (kirim_hitung_pc): `namaPenghitung` is the user's name; no code, no phone */
  diketikDiPc: boolean;
}

// ---- counting on the PC (4.9 kirim_hitung_pc, decision 291; the read HitungPc) ----

/** A selling unit of an item as the PC count sheet knows it (never a price): `isi` is the database's number as text (base units per unit). */
export interface SatuanHitungPc {
  id: string;
  satuan: string;
  isi: string;
  aktif: boolean;
}

/** One item of the PC count sheet: what the phone list gives, never a stock, price or cost. */
export interface BarangHitungPc {
  id: string;
  kode: string;
  nama: string;
  kategori: string | null;
  merek: string | null;
  satuanDasar: string;
  qtyPecahanBoleh: boolean;
  /** the item's old Toqoo names (search only) */
  namaToqoo: string[];
  /** [rev 3.22] (decision 292) its selling units in the database's order, inactive ones included */
  satuan: SatuanHitungPc[];
}

/**
 * One row of a send. `qtyDasar` is the database's text in base units (up to 3 decimals); [rev 3.22] `satuanJualId`, `satuan`, `isi` and `qty`
 * are the unit the row was typed in (null when the read did not give them).
 */
export interface BarisKirimanPc {
  noBaris: number;
  barangId: string;
  satuanJualId: string | null;
  satuan: string | null;
  isi: string | null;
  qty: string | null;
  area: string;
  qtyDasar: string;
  catatan: string | null;
  /** [rev 3.56] the row's count time exactly as the database gives it (a revision of the area sends it back for a row nobody touched);
   *  null when the read does not give it: that row then goes without a time and takes the send's */
  diketikPada: string | null;
  /** [rev 3.56] the row carries the mark "Waktu hitung tidak pasti" (waktu_disesuaikan); false when the read does not give it */
  waktuDisesuaikan: boolean;
}

/**
 * One send of a count, from any counter [rev 3.22] (decision 292): a PC call (an internal count link: sent once, whole;
 * `diketikDiPc`) or a used phone link. The read gives no uid, so whose it is is known only by `namaPenghitung`.
 */
export interface KirimanPc {
  id: string;
  stokOpnameId: string;
  area: string[];
  namaPenghitung: string;
  /** a recount link: it ranks with the PC calls */
  hitungUlang: boolean;
  /** typed on the PC (the read's `pcs`), not sent from a phone link (`ponsels`) */
  diketikDiPc: boolean;
  dipakaiPada: string | null;
  /** the owner withdrew it: its rows no longer count */
  ditarikPada: string | null;
  baris: BarisKirimanPc[];
}

/** HitungPc: the store's counts that have not ended (the database gives the newest one), the items, and every send of those counts (withdrawn ones too), newest first. */
export interface DataHitungPc {
  opname: OpnameRingkas[];
  barang: BarangHitungPc[];
  kiriman: KirimanPc[];
}

/** The rows kirim_hitung_pc takes, 1..1,500 (`BATAS_BARIS_KIRIM` of the phone page is the same number). */
export const BATAS_BARIS_PC = 1500;

// ---- the signed-in function buatTautanHitung (7.6) ----

/** The function's request: the payload of buat_tautan_hitung without the code's hash (the function makes it). */
export interface MasukanBuatTautan {
  toko: string;
  kunci: string;
  stok_opname_id: string;
  nama_penghitung: string;
  area: string[];
  hitung_ulang: boolean;
  ikat_ponsel: boolean;
  /** an ISO instant, or null for the end of the WIB day */
  berlaku_sampai: string | null;
}

/** The function's reply: the link with its code only on the first ok; `kode_hilang` after a lost first answer. */
export interface HasilBuatTautan {
  jawaban: Jawaban<DataBuatTautanHitung>;
  tautan?: string;
  tautan_hitung_id?: string;
  kode_hilang?: true;
}

export type HasilKirimBuat =
  | { jenis: "hasil"; hasil: HasilBuatTautan }
  /** every try failed: the outcome is unknown; the same key is sent again by the screen */
  | { jenis: "periksa"; galat: string }
  /** the function refused the request before it reached the database: nothing was made */
  | { jenis: "ditolak"; jawaban: Jawaban }
  | { jenis: "masuk_ulang" };

const JEDA_BAWAAN = [1000, 2000, 4000] as const;
const tidurBawaan = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** HttpsError codes that mean the request never reached the database (the function checked it first). */
const KODE_TOLAK: Record<string, string> = { "invalid-argument": "MUATAN_TIDAK_VALID", "failed-precondition": "GALAT_SISTEM" };

/**
 * 6.3 around the function call: the SAME key and payload are sent again after 1 s, 2 s and 4 s (each plus
 * 0-500 ms) when the outcome is unknown. A resend after a lost first answer gets `kode_hilang` (the function's
 * rule, 7.6), never a second link. A try with no answer after 30 s (`batasTry`) is given up and counts as a failure
 * (decision 281).
 */
export async function kirimBuatTautan(adapter: Adapter, m: MasukanBuatTautan, opsi: OpsiKirim = {}): Promise<HasilKirimBuat> {
  const jeda = opsi.jeda ?? JEDA_BAWAAN;
  const acak = opsi.acak ?? Math.random;
  const tidur = opsi.tidur ?? tidurBawaan;
  const batasTry = opsi.batasTry ?? BATAS_TRY_BAWAAN;
  let galatTerakhir = "";
  for (let percobaan = 0; percobaan <= jeda.length; percobaan++) {
    if (percobaan > 0) await tidur(jeda[percobaan - 1]! + Math.floor(acak() * 500));
    try {
      return { jenis: "hasil", hasil: await denganBatas(() => adapter.buatTautanHitung(m), batasTry) };
    } catch (e) {
      if (e instanceof GalatTransport) {
        if (e.perluMasukUlang) return { jenis: "masuk_ulang" };
        const kode = KODE_TOLAK[e.kode];
        if (kode) {
          return { jenis: "ditolak", jawaban: { ok: false, kode, pesan: PESAN_KODE[kode] ?? kode, aksi: "buat_tautan_hitung", kunci: m.kunci,
            ulangan: false, ref_galat: null, data: null, rincian: null, peringatan: [] } };
        }
      }
      galatTerakhir = e instanceof Error ? e.message : String(e);
    }
  }
  return { jenis: "periksa", galat: galatTerakhir };
}

// ---- mapping of the SQL Connect rows (camelCase, ids as 32 hex characters) ----

type R = Record<string, unknown>;
const u = (v: unknown): string => String(normalUuid(v));
const s = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const n = (v: unknown): number => (v === null || v === undefined ? 0 : typeof v === "string" ? Number(v) : (v as number));

/** A JSON list that arrives as text (the views' `area`) or already parsed. */
export function daftarTeks(v: unknown): string[] {
  let x: unknown = v;
  if (typeof x === "string") {
    try { x = JSON.parse(x); } catch { return []; }
  }
  return Array.isArray(x) ? x.map(String) : [];
}

function statusArea(v: unknown): StatusAreaBaris[] {
  let x: unknown = v;
  if (typeof x === "string") {
    try { x = JSON.parse(x); } catch { return []; }
  }
  if (!Array.isArray(x)) return [];
  return x.map((e: R) => ({ area: String(e.area ?? ""), status: e.status === "dihitung" ? "dihitung" : "belum" }));
}

export const petaOpname = {
  ringkas: (r: R): OpnameRingkas => ({
    stokOpnameId: u(r.stokOpnameId), jenis: r.jenis === "awal" ? "awal" : "stok", lengkap: r.lengkap === true, area: daftarTeks(r.area),
    judul: String(r.judul ?? ""), catatan: s(r.catatan), tanggal: String(r.tanggal ?? ""), dimulaiPada: String(r.dimulaiPada ?? ""),
    dimulaiOleh: String(r.dimulaiOleh ?? ""), status: (["dibuka", "ditutup", "disetujui", "dibatalkan"].includes(String(r.status)) ? r.status : "dibuka") as StatusOpname,
    selesaiPada: s(r.selesaiPada), jumlahTautan: n(r.jumlahTautan), jumlahBaris: n(r.jumlahBaris),
  }),
  tinjau: (r: R): BarisTinjau => ({
    barangId: u(r.barangId), kode: String(r.kode ?? ""), nama: String(r.nama ?? ""), qtyHitung: s(r.qtyHitung), waktuAcuan: s(r.waktuAcuan),
    qtySistemSaatItu: s(r.qtySistemSaatItu), selisih: s(r.selisih), stokSekarang: String(r.stokSekarang ?? "0"),
    nilaiPerkiraan: r.nilaiPerkiraan === null || r.nilaiPerkiraan === undefined ? null : n(r.nilaiPerkiraan), area: s(r.area), penghitung: s(r.penghitung),
    waktuDisesuaikan: r.waktuDisesuaikan === true, tidakDihitung: r.tidakDihitung === true, terjualDiAntara: s(r.terjualDiAntara),
    tidakDihitungUlang: s(r.tidakDihitungUlang), dariTautanDitarik: s(r.dariTautanDitarik), dikirimDariPonselLain: r.dikirimDariPonselLain === true,
    dicatatSetelahHitung: r.dicatatSetelahHitung === true, statusArea: statusArea(r.statusArea),
  }),
  riwayat: (r: R): BarisRiwayatStok => ({
    barangId: u(r.barangId), kode: String(r.kode ?? ""), nama: String(r.nama ?? ""), satuanDasar: String(r.satuanDasar ?? ""),
    dasarJenis: r.dasarJenis === "opname" || r.dasarJenis === "saldo_awal" ? r.dasarJenis : "kosong",
    dasarStokOpnameId: r.dasarStokOpnameId === null || r.dasarStokOpnameId === undefined ? null : u(r.dasarStokOpnameId),
    dasarJudul: s(r.dasarJudul), dasarWaktu: s(r.dasarWaktu), dasarQty: String(r.dasarQty ?? "0"), waktuHitung: s(r.waktuHitung),
    pembelian: String(r.pembelian ?? "0"), pembalikanPembelian: String(r.pembalikanPembelian ?? "0"), penjualan: String(r.penjualan ?? "0"),
    kembaliNota: String(r.kembaliNota ?? "0"), penyesuaian: String(r.penyesuaian ?? "0"), opname: String(r.opname ?? "0"),
    lain: String(r.lain ?? "0"), stokSaatDihitung: String(r.stokSaatDihitung ?? "0"), pembelianSesudah: String(r.pembelianSesudah ?? "0"),
    pembalikanPembelianSesudah: String(r.pembalikanPembelianSesudah ?? "0"), penjualanSesudah: String(r.penjualanSesudah ?? "0"),
    kembaliNotaSesudah: String(r.kembaliNotaSesudah ?? "0"), penyesuaianSesudah: String(r.penyesuaianSesudah ?? "0"),
    opnameSesudah: String(r.opnameSesudah ?? "0"), lainSesudah: String(r.lainSesudah ?? "0"),
    stokSistem: String(r.stokSistem ?? "0"), cocok: r.cocok === true,
  }),
  tautan: (r: R): TautanOpnameBaris => ({
    tautanHitungId: u(r.tautanHitungId), namaPenghitung: String(r.namaPenghitung ?? ""), area: daftarTeks(r.area), hitungUlang: r.hitungUlang === true,
    ikatPonsel: r.ikatPonsel === true, dibuatPada: String(r.dibuatPada ?? ""), dibukaPada: s(r.dibukaPada), dipakaiPada: s(r.dipakaiPada),
    ditarikPada: s(r.ditarikPada), kedaluwarsaPada: String(r.kedaluwarsaPada ?? ""), jumlahBaris: n(r.jumlahBaris), berlaku: r.berlaku === true,
    dikirimDariPonselLain: r.dikirimDariPonselLain === true, diketikDiPc: r.diketikDiPc === true,
  }),
  /** HitungPc `vStokOpnames`: the same shape as DaftarOpname with what the PC read does not give left empty. */
  opnamePc: (r: R): OpnameRingkas => ({
    stokOpnameId: u(r.stokOpnameId), jenis: r.jenis === "awal" ? "awal" : "stok", lengkap: r.lengkap === true, area: daftarTeks(r.area),
    judul: String(r.judul ?? ""), catatan: null, tanggal: String(r.tanggal ?? ""), dimulaiPada: "", dimulaiOleh: "",
    status: r.status === "ditutup" ? "ditutup" : "dibuka", selesaiPada: null, jumlahTautan: 0, jumlahBaris: 0,
  }),
  barangPc: (r: R): BarangHitungPc => ({
    id: u(r.id), kode: String(r.kode ?? ""), nama: String(r.nama ?? ""), kategori: s(r.kategori), merek: s(r.merek), satuanDasar: String(r.satuanDasar ?? ""),
    qtyPecahanBoleh: r.qtyPecahanBoleh === true,
    namaToqoo: (Array.isArray(r.barangToqoos_on_barang) ? (r.barangToqoos_on_barang as R[]) : []).map((x) => String(x.namaToqoo ?? "")).filter(Boolean),
    satuan: (Array.isArray(r.satuanJuals_on_barang) ? (r.satuanJuals_on_barang as R[]) : []).map((x) => ({
      id: u(x.id), satuan: String(x.satuan ?? ""), isi: String(x.isi ?? "1"), aktif: x.aktif === true,
    })),
  }),
  /** HitungPc `pcs` (`diketikDiPc` true) and `ponsels` (false): the same fields. */
  kirimanPc: (r: R, diketikDiPc: boolean): KirimanPc => ({
    id: u(r.id), stokOpnameId: u(r.stokOpnameId), area: daftarTeks(r.area), namaPenghitung: String(r.namaPenghitung ?? ""), hitungUlang: r.hitungUlang === true,
    diketikDiPc, dipakaiPada: s(r.dipakaiPada), ditarikPada: s(r.ditarikPada),
    baris: (Array.isArray(r.barisHitungs_on_tautanHitung) ? (r.barisHitungs_on_tautanHitung as R[]) : []).map((x) => ({
      noBaris: n(x.noBaris), barangId: u(x.barangId), satuanJualId: x.satuanJualId === null || x.satuanJualId === undefined ? null : u(x.satuanJualId),
      satuan: s(x.satuan), isi: s(x.isi), qty: s(x.qty), area: String(x.area ?? ""), qtyDasar: String(x.qtyDasar ?? "0"), catatan: s(x.catatan), diketikPada: s(x.diketikPada), waktuDisesuaikan: x.waktuDisesuaikan === true,
    })),
  }),
};

// ---- rules the screens share ----

/** The areas of a count with their status: the review's `status_area`; a count with no row yet has none, so all `belum`. */
export function statusAreaLengkap(area: readonly string[], tinjau: readonly BarisTinjau[]): StatusAreaBaris[] {
  const dari = tinjau[0]?.statusArea ?? [];
  return area.map((a) => ({ area: a, status: dari.find((x) => x.area === a)?.status ?? "belum" }));
}

export type StatusAreaTampil = "dihitung" | "sedang" | "belum";

/**
 * What the owner sees for an area: `dihitung` (it has effective rows: the review says so), `sedang` (not yet, but a
 * live link that covers it has been opened on a phone), else `belum`. "Sedang" is read from the links; the review has
 * only dihitung / belum (decision 247).
 */
export function statusAreaTampil(a: StatusAreaBaris, tautan: readonly TautanOpnameBaris[]): { status: StatusAreaTampil; oleh: string[] } {
  const hidup = tautan.filter((t) => t.berlaku && t.area.includes(a.area));
  const dibuka = hidup.filter((t) => t.dibukaPada !== null);
  if (a.status === "dihitung") return { status: "dihitung", oleh: [] };
  if (dibuka.length) return { status: "sedang", oleh: dibuka.map((t) => t.namaPenghitung) };
  return { status: "belum", oleh: hidup.map((t) => t.namaPenghitung) };
}

export const LABEL_STATUS_AREA: Record<StatusAreaTampil, string> = { dihitung: "Sudah dihitung", sedang: "Sedang dihitung", belum: "Belum dihitung" };

export type StatusTautan = "ditarik" | "dikirim" | "berlaku" | "kedaluwarsa" | "mati";

/** A link's state for the table: withdrawn, sent, still able to be used, expired by the clock, or dead for another reason. */
export function statusTautan(t: TautanOpnameBaris, sekarang: Date): StatusTautan {
  if (t.ditarikPada) return "ditarik";
  if (t.dipakaiPada) return "dikirim";
  if (t.berlaku) return "berlaku";
  return Date.parse(t.kedaluwarsaPada) <= sekarang.getTime() ? "kedaluwarsa" : "mati";
}

export const LABEL_STATUS_TAUTAN: Record<StatusTautan, string> = {
  ditarik: "Ditarik", dikirim: "Sudah dikirim", berlaku: "Berlaku", kedaluwarsa: "Kedaluwarsa", mati: "Tidak berlaku",
};

/** [rev 3.13] (decision 280) The areas a new count starts with when the store has had none: the racks (Rak X: the shorter racks). */
export const RAK_BAWAAN: readonly string[] = ["Rak A", "Rak B", "Rak C", "Rak D", "Rak E", "Rak F", "Rak X"];

/** The start form's areas (decision 280): those of the store's most recent count (any status), else RAK_BAWAAN. */
export function areaBawaan(daftar: readonly OpnameRingkas[]): string[] {
  const terbaru = [...daftar].sort((a, b) => b.dimulaiPada.localeCompare(a.dimulaiPada) || b.stokOpnameId.localeCompare(a.stokOpnameId))[0];
  return terbaru && terbaru.area.length ? [...terbaru.area] : [...RAK_BAWAAN];
}

/** "[a, b]" text of the review's joined area column back into names (the view joins with ", "). */
export const pecahArea = (t: string | null): string[] => (t ? t.split(", ").map((x) => x.trim()).filter(Boolean) : []);

/** The area box of the start form: one area per line, blank lines ignored; returns the names and the first problem. */
export function bacaAreaBaris(teks: string): { area: string[]; salah: string | null } {
  const area = teks.split(/\r?\n/).map((x) => x.trim()).filter((x) => x.length > 0);
  if (area.length === 0) return { area, salah: "Isi minimal satu area" };
  if (area.length > 50) return { area, salah: "Area maksimal 50" };
  const panjang = area.findIndex((x) => x.length > 40);
  if (panjang >= 0) return { area, salah: `Area ${panjang + 1} lebih dari 40 huruf` };
  const ulang = area.findIndex((x, i) => area.indexOf(x) !== i);
  if (ulang >= 0) return { area, salah: `Area ${ulang + 1} (${area[ulang]}) dobel` };
  return { area, salah: null };
}

/** The "Berlaku sampai" box (HH:MM, WIB) as the instant of that time today (WIB); null when blank, `salah` when it is not a time. */
export function waktuBerlakuSampai(jam: string, sekarang: Date): string | null | "salah" {
  const t = jam.trim();
  if (!t) return null;
  const m = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(t);
  if (!m) return "salah";
  const hari = new Date(sekarang.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
  return new Date(`${hari}T${m[1]}:${m[2]}:00+07:00`).toISOString();
}

/**
 * A kept "Berlaku sampai" instant (from an earlier request of a link that is being remade) that the database would
 * now refuse: not later than now + 15 minutes, or on another WIB day (spec 0460, MUATAN_TIDAK_VALID berlaku_sampai).
 * One spare minute covers the trip to the server.
 */
export function berlakuSudahLewat(iso: string, sekarang: Date): boolean {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return true;
  const hari = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
  return t <= sekarang.getTime() + 16 * 60_000 || hari(t) !== hari(sekarang.getTime());
}

const HALAMAN_DAFTAR = 200;

/**
 * One count by its id. No read by id exists (DaftarOpname lists newest first), so the list is paged until the count
 * turns up; `dari` is the offset it was found at last time, tried first so a poll reads one page.
 */
export async function cariOpname(adapter: Adapter, toko: string, id: string, dari = 0): Promise<{ opname: OpnameRingkas | null; lewati: number }> {
  for (const mulai of dari > 0 ? [dari, 0] : [0]) {
    for (let lewati = mulai, n = 0; n < 50; lewati += HALAMAN_DAFTAR, n++) {
      const d = await adapter.daftarOpname(toko, HALAMAN_DAFTAR, lewati);
      const x = d.find((r) => r.stokOpnameId === id);
      if (x) return { opname: x, lewati: Math.max(0, lewati) };
      if (d.length < HALAMAN_DAFTAR) break;
    }
  }
  return { opname: null, lewati: 0 };
}
