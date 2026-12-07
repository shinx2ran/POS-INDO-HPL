// The answer envelope of every action (spec 4.2), the same on routes A, B and C.
import type { Aksi } from "./aksi.ts";

export interface Peringatan {
  kode: string;
  pesan: string;
  rincian: unknown;
}

export interface Jawaban<TData = unknown> {
  ok: boolean;
  /** "OK" or an Appendix A code */
  kode: string;
  /** PESAN_KODE[kode] (or the message of an unexpected error) */
  pesan: string;
  aksi: Aksi | string;
  kunci: string;
  /** true when this is the stored answer of an earlier identical request */
  ulangan: boolean;
  /** daftar_galat.id of a refusal or an error; null when ok */
  ref_galat: string | null;
  data: TData | null;
  rincian: Record<string, unknown> | null;
  peringatan: Peringatan[];
}

export type JawabanOk<TData> = Jawaban<TData> & { ok: true; data: TData };
export const jawabanOk = <TData>(j: Jawaban<TData>): j is JawabanOk<TData> => j.ok;
