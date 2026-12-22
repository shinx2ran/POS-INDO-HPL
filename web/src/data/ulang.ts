// A read that is tried again a few times before it is given up (the commission's tier and tax facts at the till, [rev 3.53] decision 398):
// a failed read must not be taken for an answer ("no terms" = Standar, "no settings" = not PKP).

import { denganBatas } from "./kirim.ts";

/** How long one try may take (ms): a read that hangs counts as failed, so the screen gets its "Coba lagi" instead of waiting for good. */
export const BATAS_BACA = 15_000;
/** The waits (ms) before each further try: the first try is at once, so 3 tries in all. */
export const JEDA_ULANG_BACA: readonly number[] = [300, 900];

export type HasilBacaUlang<T> = { ok: true; nilai: T } | { ok: false; batal: boolean };

/**
 * Runs `baca`; when it throws or has no answer within BATAS_BACA, waits and tries again (see JEDA_ULANG_BACA). `masihPerlu` is asked before each further try: false stops
 * the tries (`batal` true: nobody wants the answer any more, so the caller changes nothing). After the last failed try `batal` is false.
 */
export async function bacaDenganUlang<T>(baca: () => Promise<T>, masihPerlu: () => boolean, jeda: readonly number[] = JEDA_ULANG_BACA): Promise<HasilBacaUlang<T>> {
  for (let i = 0; ; i++) {
    try {
      return { ok: true, nilai: await denganBatas(baca, BATAS_BACA) };
    } catch {
      if (i >= jeda.length) return { ok: false, batal: false };
      await new Promise((r) => setTimeout(r, jeda[i]));
      if (!masihPerlu()) return { ok: false, batal: true };
    }
  }
}
