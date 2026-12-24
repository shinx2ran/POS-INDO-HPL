// kirimAksi: the device rules of 6.3 on top of the adapter's single call.
//   1. the key is made by the caller when a cart (or a cash entry, a payment, ...) starts and kept until ok;
//   2. on a transport error / GraphQL error / HttpsError (outcome unknown) resend the SAME key and
//      payload after 1 s, 2 s and 4 s, each plus 0-500 ms; then stop: "Periksa nota ini";
//   3. ok:false is returned as it is (the screen shows kode and pesan and keeps the cart and the key);
//   4. ulangan:true is treated exactly as ok;
//   5. 401/403 -> "Masuk ulang" (checked before the retry, as the SDK reports it like a network failure);
//   6. [rev 3.13] (decision 281) a try that has no answer after 30 s is given up and counts as a transport failure
//      (rule 2 goes on with the same key), so the end is always an answer or "periksa", never a send stuck for good.
//      A late answer of a given-up try is ignored; the same key makes a duplicate a replay on the server.
//   7. [rev 3.54] a resend goes out only while the user who started it is the one signed in: after another user signed in
//      in the same tab (or nobody is) it would be recorded under the wrong name, so it stops as "Masuk ulang".
//   8. [rev 3.56] a caller may pass `lanjut`: asked before every resend, false ends the loop as "periksa" (the outcome is unknown).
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
  /** how long one try may take before it is given up, ms (default 30 s; tests pass small ones) */
  batasTry?: number;
  /** [rev 3.56] asked before every resend, never before the first try: false = send nothing more ("periksa"). Only the till's saves pass it. */
  lanjut?: () => boolean;
}

/** One try's time limit (decision 281). */
export const BATAS_TRY_BAWAAN = 30_000;

/**
 * Runs one try and gives it up after `batasMs`: the result is then a GalatTransport (code "timeout"), the same as a
 * lost connection. The timer is cleared when the try settles; whatever the given-up try yields later (an answer or an
 * error) is dropped here, so nothing is left unhandled and the caller has moved on.
 */
export function denganBatas<T>(mulai: () => Promise<T>, batasMs: number): Promise<T> {
  return new Promise<T>((selesai, gagal) => {
    const pewaktu = setTimeout(() => gagal(new GalatTransport("Waktu habis menunggu jawaban", "timeout")), batasMs);
    let p: Promise<T>;
    try { p = mulai(); } catch (e) { clearTimeout(pewaktu); gagal(e); return; }
    p.then(
      (v) => { clearTimeout(pewaktu); selesai(v); },
      (e) => { clearTimeout(pewaktu); gagal(e); },
    );
  });
}

const JEDA_BAWAAN = [1000, 2000, 4000] as const;
/** [rev 3.56] The longest a whole send can take, ms: every try up to its limit, and the longest wait before each resend. */
export const BATAS_KIRIM_BAWAAN = (JEDA_BAWAAN.length + 1) * BATAS_TRY_BAWAAN + JEDA_BAWAAN.reduce((a, j) => a + j + 500, 0);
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
  const batasTry = opsi.batasTry ?? BATAS_TRY_BAWAAN;
  let galatTerakhir = "";
  const pengirim = adapter.penggunaKini();
  for (let percobaan = 0; percobaan <= jeda.length; percobaan++) {
    if (percobaan > 0) await tidur(jeda[percobaan - 1]! + Math.floor(acak() * 500));
    if (adapter.penggunaKini() !== pengirim) return { jenis: "masuk_ulang" };
    if (percobaan > 0 && opsi.lanjut && !opsi.lanjut()) break;
    try {
      const j = (await denganBatas(() => adapter.aksiSekali(aksi, toko, kunci, muatan), batasTry)) as Jawaban<T>;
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
