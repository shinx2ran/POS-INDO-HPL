// The customer import (4.5 impor_pelanggan) on the device: the sheet "Pelanggan" of templat-pelanggan (version 4) is CHECKED here first
// (nothing is sent), the rows that are fine are grouped into parts, and each part is one impor_pelanggan call. [Builder decision]
//   * The database decides (all or nothing per call, IMPOR_ADA_GALAT lists every bad row: _aksi_impor_pelanggan and
//     _impor_pelanggan_gabung, 0420_aksi_master.sql). This module only keeps out of a part the rows the database CERTAINLY refuses, so one
//     typo does not stop the other rows: an example row (CONTOH), a row without Kode pelanggan (S), a code the database does not take (not 1 to 20 characters of the allowed class, or UMUM), a code twice in the file, and a cell
//     the file holds as a formula error or a date (it cannot be sent as a value). Every other cell (lists, lengths, identity numbers,
//     terms) goes to the database as it is in the file, and a row it refuses there costs a refused part, never a wrong value.
//   * Cells are sent by column letter, a..s, with the sheet row number in `baris`. Column T of the sheet ("Cek (otomatis)", the
//     template's own formula column, and "Nama di Toqoo" in templates of version 3 and earlier) is NEVER read or sent: a row that carries
//     key `t` refuses the whole call (MUATAN_TIDAK_VALID, `pelanggan.t`).
//   * An empty cell is not sent: the database keeps the stored value for it (on insert, the template default). A row that has nothing in
//     A..S is skipped silently, as the database does.
//   * Re-running the SAME file is safe (every rule of the action is a re-run rule), which is also what makes "Lanjutkan" after a break
//     safe. A part is at most 200 KiB so it stays under the 256 KiB the envelope accepts.
import { KODE_POLA } from "@pos/kontrak";
import { BATAS_BYTE_BAGIAN, sel } from "./barang-impor.ts";
import { type Sel, type SelBaca, SelTandai } from "./xlsx.ts";

export const LEMBAR_PELANGGAN = "Pelanggan";

/** The headers of templat-pelanggan version 4, columns A..S of the sheet Pelanggan (row 1). Column T is the template's Cek and is not checked. */
export const JUDUL_PELANGGAN = [
  "Nama", "Telepon", "Alamat", "Jenis", "Orang/Badan", "Jenis identitas", "Nomor identitas", "Jenis nota biasa", "Terima komisi",
  "CV - Tingkat harga", "CV - Tempo boleh", "CV - Limit (Rp)", "CV - Lama tempo (hari)",
  "Toko kedua - Tingkat harga", "Toko kedua - Tempo boleh", "Toko kedua - Limit (Rp)", "Toko kedua - Lama tempo (hari)",
  "Catatan kasir", "Kode pelanggan",
] as const;

/** A part is at most this many bytes of payload (spec 4.5 "Size of a call": 200 KiB under the envelope's 262,144). */
export { BATAS_BYTE_BAGIAN };
/** Tests make the parts small (and so many); the screen reads it when a file is checked. */
export const pengaturanImporPelanggan: { batasByte: number } = { batasByte: BATAS_BYTE_BAGIAN };

type Rec = Record<string, Sel>;
type Baris = readonly (SelBaca | undefined)[];

const huruf = (i: number) => String.fromCharCode(65 + i);
const rapi = (s: SelBaca | undefined) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();

/** Row 1 must carry the template's headers (A..S): null when it does, else a sentence for the owner. */
export function periksaJudulPelanggan(baris: readonly Baris[]): string | null {
  const kepala = baris[0] ?? [];
  for (let i = 0; i < JUDUL_PELANGGAN.length; i++) {
    if (rapi(kepala[i]) !== rapi(JUDUL_PELANGGAN[i])) {
      return `Lembar "${LEMBAR_PELANGGAN}": kolom ${huruf(i)} harus berjudul "${JUDUL_PELANGGAN[i]}" (ditemukan: "${String(kepala[i] ?? "").trim()}"). Pakai templat pelanggan versi 4.`;
    }
  }
  return null;
}

// ---------------------------------------------------------------- the check

export interface MasalahBaris {
  /** the row number in the sheet (as Excel shows it) */
  baris: number;
  /** the column letter */
  kolom: string;
  alasan: string;
  /** contoh: an example row (CONTOH); salah: the row itself is wrong */
  jenis: "contoh" | "salah";
}

/** What the preview shows of a row that will be sent. */
export interface RingkasBaris {
  baris: number;
  kode: string;
  /** null: the cell is empty (the database keeps the stored value of a customer it has; for a new one it refuses the row) */
  nama: string | null;
  jenis: string | null;
  orangBadan: string | null;
  /** which stores' terms the row carries (any of that store's four columns filled) */
  syarat: { cv: boolean; toko2: boolean };
}

export interface HasilCekPelanggan {
  /** the rows that will be sent, in file order, as they go to the database */
  kirim: Rec[];
  ringkas: RingkasBaris[];
  masalah: MasalahBaris[];
  /** rows of the examples (CONTOH) left out */
  contoh: number;
  /** rows with something in A..S, examples apart */
  dibaca: number;
  /** rows that will not be sent, examples included (a row counted once however many reasons it has) */
  dilewati: number;
}

const MARKA_CONTOH = "CONTOH - hapus";
/** _contoh: a code or a name that starts with CONTOH (without case), or a note holding the exact marker. */
const adalahContoh = (kode: string | null, nama: string | null, catatan: string | null) =>
  (kode ?? "").toUpperCase().startsWith("CONTOH") || (nama ?? "").toUpperCase().startsWith("CONTOH") || (catatan ?? "").includes(MARKA_CONTOH);

/** Why a cell cannot be sent as a value: a formula error or a number the cell shows as a date (marked by bacaXlsx). */
function sebabSel(v: SelBaca | undefined): string | null {
  if (v instanceof SelTandai) return v.jenis === "galat" ? `Sel berisi galat rumus (${v.teks})` : "Sel berisi tanggal";
  return null;
}

/** Columns A..S: 0..18. */
const JUMLAH_KOLOM = JUDUL_PELANGGAN.length;
const KUNCI = Array.from({ length: JUMLAH_KOLOM }, (_, i) => String.fromCharCode(97 + i));

/**
 * Check the sheet (the rows as bacaXlsx gives them, row 1 the header). Never throws. A row that is refused is left out of `kirim` and
 * listed in `masalah` with its sheet row, column and reason; the rest is what will be sent.
 */
export function cekPelanggan(sheet: readonly Baris[]): HasilCekPelanggan {
  const masalah: MasalahBaris[] = [];
  const dilewati = new Set<number>();
  const tolak = (baris: number, kolom: string, alasan: string, jenis: MasalahBaris["jenis"] = "salah") => {
    masalah.push({ baris, kolom, alasan, jenis });
    dilewati.add(baris);
  };
  let contoh = 0;
  let dibaca = 0;
  interface Isi { baris: number; mentah: Baris; c: (string | null)[]; kode: string | null; kunci: string | null }
  const isi: Isi[] = [];
  for (let i = 1; i < sheet.length; i++) {
    const mentah = sheet[i] ?? [];
    const c = Array.from({ length: JUMLAH_KOLOM }, (_, k) => sel(mentah[k]));
    // a row with nothing in A..S is skipped silently (the template's Cek column, T, is not looked at)
    if (c.every((x) => x === null)) continue;
    const baris = i + 1;
    const kode = c[18]!;
    if (adalahContoh(kode, c[0]!, c[17]!)) {
      contoh += 1;
      tolak(baris, kode !== null && kode.toUpperCase().startsWith("CONTOH") ? "S" : (c[0] ?? "").toUpperCase().startsWith("CONTOH") ? "A" : "R", "Baris contoh (CONTOH): dilewati", "contoh");
      continue;
    }
    dibaca += 1;
    isi.push({ baris, mentah, c, kode, kunci: kode !== null && KODE_POLA.test(kode) ? kode.toLowerCase() : null });
  }

  // the codes that occur twice (the database refuses the second; which of the two is meant cannot be known, so both are left out)
  const perKunci = new Map<string, number[]>();
  for (const r of isi) if (r.kunci !== null && r.kunci !== "umum") perKunci.set(r.kunci, [...(perKunci.get(r.kunci) ?? []), r.baris]);

  const kirim: Rec[] = [];
  const ringkas: RingkasBaris[] = [];
  for (const r of isi) {
    const { baris, c, mentah, kode } = r;
    const salah: { kolom: string; alasan: string }[] = [];
    const s = (kolom: string, alasan: string) => salah.push({ kolom, alasan });
    for (let k = 0; k < JUMLAH_KOLOM; k++) {
      const a = sebabSel(mentah[k]);
      if (a) s(huruf(k), a);
    }
    const tandai = new Set(salah.map((x) => x.kolom));
    if (!tandai.has("S")) {
      if (kode === null) s("S", "Kode pelanggan kosong");
      else if (r.kunci === null) s("S", "Kode pelanggan lebih dari 20 karakter, atau berisi spasi atau karakter yang tidak boleh");
      else if (r.kunci === "umum") s("S", 'Kode "UMUM" dipakai pelanggan Umum bawaan');
      else if ((perKunci.get(r.kunci)?.length ?? 0) > 1) s("S", `Kode pelanggan "${kode}" dobel di berkas (baris ${perKunci.get(r.kunci)!.join(" dan ")})`);
    }
    if (salah.length) {
      for (const x of salah) tolak(baris, x.kolom, x.alasan);
      continue;
    }
    // the cells as they are in the file, by column letter; an empty cell is not sent (the stored value stays)
    const p: Rec = { baris };
    KUNCI.forEach((h, k) => {
      const v = mentah[k];
      if (v !== null && v !== undefined && !(typeof v === "string" && sel(v) === null)) p[h] = v as Sel; // (a marked cell was refused above)
    });
    kirim.push(p);
    ringkas.push({
      baris, kode: kode!, nama: c[0], jenis: c[3], orangBadan: c[4],
      syarat: { cv: c.slice(9, 13).some((x) => x !== null), toko2: c.slice(13, 17).some((x) => x !== null) },
    });
  }
  masalah.sort((x, y) => x.baris - y.baris || (x.kolom < y.kolom ? -1 : x.kolom > y.kolom ? 1 : 0));
  return { kirim, ringkas, masalah, contoh, dibaca, dilewati: dilewati.size };
}

// ---------------------------------------------------------------- the parts

export interface Bagian {
  pelanggan: Rec[];
}

const enc = new TextEncoder();
/** The size of a row as PostgreSQL prints the payload (jsonb text puts a space after each ':' and ','), a little over. */
function ukuranBaris(r: Rec): number {
  return enc.encode(JSON.stringify(r)).length + 2 * Object.keys(r).length + 2;
}

/** The checked rows as parts, in file order, a part closed when the next row would take it over `batas` bytes. */
export function bagiBagian(kirim: readonly Rec[], batas: number = BATAS_BYTE_BAGIAN): Bagian[] {
  const hasil: Bagian[] = [];
  let kini: Bagian | null = null;
  let ukuran = 0;
  for (const r of kirim) {
    const u = ukuranBaris(r);
    if (!kini || (ukuran + u > batas && kini.pelanggan.length > 0)) {
      kini = { pelanggan: [] };
      hasil.push(kini);
      ukuran = 0;
    }
    kini.pelanggan.push(r);
    ukuran += u;
  }
  return hasil;
}

/** The first `n` characters (code points) of a text: never cuts through the middle of an emoji. */
export const potong = (t: string, n: number): string => Array.from(t).slice(0, n).join("");

/** The payload of one part. `batch` is the label of this file's load; the part number is added to it (spec 4.5: "…-1", "…-2"). */
export function muatanBagian(b: Bagian, batch: string, nomor: number): Record<string, unknown> {
  return { versi: 1, batch_impor: `${potong(batch, 90)}-${nomor}`, pelanggan: b.pelanggan };
}
