// [rev 3.56] A refusal that landed after its screen was left (useNiat `simpanTolak`) is told when the screen is opened again. The form it came from is
// empty by then, so one line under the refusal says what was not recorded. The line belongs to that one answer: a later refusal never shows it.
import type { Jawaban } from "@pos/kontrak";

export interface UntukTolak { jawaban: Jawaban; teks: string }
/** What a kept refusal was about: the parts of its display copy that are there (the label first). */
export const untukTolak = (jawaban: Jawaban, ...bagian: (string | null | undefined)[]): UntukTolak => ({ jawaban, teks: bagian.map((x) => x?.trim()).filter(Boolean).join(", ") });
/** Inside `PesanTolak`: "Belum tercatat: Kas keluar Rp 50.000, Beli galon". */
export function BelumTercatat({ untuk, tolak }: { untuk: UntukTolak | null; tolak: Jawaban | null }) {
  return untuk?.teks && untuk.jawaban === tolak ? <div className="mt-1 text-sm">Belum tercatat: {untuk.teks}</div> : null;
}
