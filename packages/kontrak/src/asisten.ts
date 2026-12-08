// The count assistant's contract (spec 4.9, decisions 277 and 278): the public function `bacaBarisHitung` takes the
// lines the phone could not read and answers proposals. Shared by the function, the page and the fake backend.
// A proposal is never taken as typed: the page shows it read back and the counter taps to accept it.
import { z } from "zod";

/** At most this many lines per call, of at most this many characters; and calls per link (decision 278). */
export const ASISTEN_BARIS_MAKS = 20;
export const ASISTEN_PANJANG_MAKS = 300;
export const ASISTEN_PANGGILAN_MAKS = 200;
/** Candidate codes of one question. */
export const ASISTEN_KANDIDAT_MAKS = 5;

/** Codes only the assistant function answers (like ASAL_TIDAK_BOLEH, they are not in PESAN_KODE: that table equals
 *  SQL pesan_kode() and Appendix A, and no database action refuses with these). The page words them from here. */
export const PESAN_ASISTEN: Readonly<Record<string, string>> = Object.freeze({
  ASISTEN_TIDAK_TERSEDIA: "Asisten hitung belum aktif",
  ASISTEN_BATAS: "Batas pemakaian asisten untuk tautan ini sudah tercapai",
});

const Rahasia43 = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** The request body of `bacaBarisHitung`: the link code and the device secret (as `tautanHitung` method buka) and the lines. */
export const MuatanBacaBaris = z.object({
  kode: Rahasia43,
  perangkat: Rahasia43,
  baris: z.array(z.string().min(1).max(ASISTEN_PANJANG_MAKS)).min(1).max(ASISTEN_BARIS_MAKS),
});
export type MuatanBacaBaris = z.infer<typeof MuatanBacaBaris>;

/** One proposed entry: an item code of the link's list, an area of the link or null (the rack in effect on the
 *  page), and the quantity text in the item's base unit as the page's reader takes it ("5", "12.5"). */
export interface UsulanAsisten {
  kode: string;
  area: string | null;
  qty: string;
}
/** A question with up to ASISTEN_KANDIDAT_MAKS candidate codes (all in the link's list). */
export interface PertanyaanAsisten {
  teks: string;
  kandidat: string[];
}
/** The answer for one line; `baris` is the line's number in the request, from 1. A line with no usable proposal
 *  and no question is "belum terbaca". */
export interface HasilBarisAsisten {
  baris: number;
  usulan: UsulanAsisten[];
  pertanyaan: PertanyaanAsisten | null;
}

export type HasilBacaBaris =
  | { ok: true; hasil: HasilBarisAsisten[] }
  | { ok: false; kode: string; pesan: string };
