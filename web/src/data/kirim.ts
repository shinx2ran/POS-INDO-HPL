// kirimAksi: the device rules of 6.3 on top of the adapter's single call.
//   1. the key is made by the caller when a cart (or a cash entry, a payment, ...) starts and kept until ok;
//   2. on a transport error / GraphQL error / HttpsError (outcome unknown) resend the SAME key and
//      payload after 1 s, 2 s and 4 s, each plus 0-500 ms; then stop: "Periksa nota ini";
//   3. ok:false is returned as it is (the screen shows kode and pesan and keeps the cart and the key);
//   4. ulangan:true is treated exactly as ok;
//   5. 401/403 -> "Masuk ulang" (checked before the retry, as the SDK reports it like a network failure).
// The payload is checked with zod first (skemaMuatan); a malformed one is answered locally as
// MUATAN_TIDAK_VALID and never sent.
import { type Aksi, type Jawaban, PESAN_KODE } from "@pos/kontrak";
import { type Adapter, GalatTransport } from "./adapter.ts";
import { skemaMuatan } from "./muatan.ts";

export type HasilKirim<T> =
  | { jenis: "jawaban"; jawaban: Jawaban<T> }
  /** every resend failed: the outcome is unknown, the screen offers "Periksa nota ini" */
  | { jenis: "periksa"; galat: string }
  | { jenis: "masuk_ulang" };

export interface OpsiKirim {
  /** waits between resends, ms (tests pass small ones) */
  jeda?: readonly number[];
  acak?: () => number;
  tidur?: (ms: number) => Promise<void>;
}

const JEDA_BAWAAN = [1000, 2000, 4000] as const;
const tidurBawaan = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A new request key (6.3 rule 1). */
export const kunciBaru = (): string => crypto.randomUUID();

/** A local refusal in the envelope's shape, for a payload that never left the device. */
export function jawabanLokal<T>(aksi: string, kunci: string, kode: string, rincian: Record<string, unknown> | null = null): Jawaban<T> {
  return {
    ok: false, kode, pesan: PESAN_KODE[kode] ?? kode, aksi, kunci, ulangan: false, ref_galat: null, data: null, rincian, peringatan: [],
  };
}

export async function kirimAksi<T = Record<string, unknown>>(
  adapter: Adapter,
  aksi: Aksi,
  toko: string,
  kunci: string,
  muatan: Record<string, unknown>,
  opsi: OpsiKirim = {},
): Promise<HasilKirim<T>> {
  const skema = skemaMuatan(aksi);
  if (skema) {
    const p = skema.safeParse(muatan);
    if (!p.success) {
      const kolom = p.error.issues[0]?.path.join(".") ?? null;
      return { jenis: "jawaban", jawaban: jawabanLokal<T>(aksi, kunci, "MUATAN_TIDAK_VALID", { kolom, lokal: true }) };
    }
  }
  const jeda = opsi.jeda ?? JEDA_BAWAAN;
  const acak = opsi.acak ?? Math.random;
  const tidur = opsi.tidur ?? tidurBawaan;
  let galatTerakhir = "";
  for (let percobaan = 0; percobaan <= jeda.length; percobaan++) {
    if (percobaan > 0) await tidur(jeda[percobaan - 1]! + Math.floor(acak() * 500));
    try {
      const j = (await adapter.aksiSekali(aksi, toko, kunci, muatan)) as Jawaban<T>;
      return { jenis: "jawaban", jawaban: j };
    } catch (e) {
      if (e instanceof GalatTransport && e.perluMasukUlang) return { jenis: "masuk_ulang" };
      galatTerakhir = e instanceof Error ? e.message : String(e);
    }
  }
  return { jenis: "periksa", galat: galatTerakhir };
}

/** The message a screen shows for an answer that is not ok (Indonesian text from PESAN_KODE). */
export function pesanJawaban(j: Pick<Jawaban, "kode" | "pesan">): string {
  return PESAN_KODE[j.kode] ?? j.pesan ?? j.kode;
}
