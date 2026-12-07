// Typo distance (spec 8.5.3): optimal string alignment (Levenshtein plus the swap of two
// neighbouring letters, each costing 1), measured against the item word's best prefix, because the
// cashier is usually still typing the word.

/** Edits allowed for a query word of this length: none below 4 letters, 1 from 4, 2 from 8. */
export function batasSuntingan(panjang: number): number {
  return panjang >= 8 ? 2 : panjang >= 4 ? 1 : 0;
}

let b0 = new Int32Array(32);
let b1 = new Int32Array(32);
let b2 = new Int32Array(32);

/** Whether the UTF-16 unit is an ASCII digit. */
function digit(c: number): boolean {
  return c >= 48 && c <= 57;
}

/**
 * The smallest OSA distance between `q` and any prefix of `w` read from `mulai` (the rest of `w`
 * included), or `batas + 1` as soon as it is certain to exceed `batas`. With `hurufSaja`, an edit
 * may only touch letters: a digit is never changed, dropped, added or swapped, so digits must match
 * one for one (the code fallback of spec 8.5.3: tk001as is one edit away from tk001ab, while
 * tk002ab is out of reach). `mulai` saves the caller a slice per token start.
 */
export function jarakAwalan(q: string, w: string, batas: number, mulai = 0, hurufSaja = false): number {
  return hitung(q, w, batas, mulai, hurufSaja, undefined);
}

function hitung(q: string, w: string, batas: number, mulai: number, hurufSaja: boolean, ujungBaik: ((panjang: number) => boolean) | undefined): number {
  const m = q.length;
  // A prefix longer than m + batas is more than batas edits away, so no column past it is needed.
  const n = Math.min(w.length - mulai, m + batas);
  if (m === 0) return 0;
  if (n < 0) return batas + 1;
  if (n + batas < m) return batas + 1;
  if (b0.length <= n) {
    b0 = new Int32Array(n + 1);
    b1 = new Int32Array(n + 1);
    b2 = new Int32Array(n + 1);
  }
  // Rows over the characters of q; columns over prefixes of w. dp[i][j] = OSA(q[0..i), w[0..j)).
  let duaLalu = b0; // row i-2
  let lalu = b1; // row i-1
  let kini = b2; // row i
  // With hurufSaja an edit that touches a digit costs more than any limit.
  const MAHAL = batas + 1;
  lalu[0] = 0;
  for (let j = 1; j <= n; j++) lalu[j] = lalu[j - 1]! + (hurufSaja && digit(w.charCodeAt(mulai + j - 1)) ? MAHAL : 1);
  for (let i = 1; i <= m; i++) {
    const qi = q.charCodeAt(i - 1);
    const qAngka = hurufSaja && digit(qi);
    kini[0] = lalu[0]! + (qAngka ? MAHAL : 1);
    let minBaris = kini[0]!;
    for (let j = 1; j <= n; j++) {
      const wj = w.charCodeAt(mulai + j - 1);
      const wAngka = hurufSaja && digit(wj);
      const biaya = qi === wj ? 0 : qAngka || wAngka ? MAHAL : 1;
      let v = lalu[j - 1]! + biaya;
      const hapus = lalu[j]! + (qAngka ? MAHAL : 1);
      if (hapus < v) v = hapus;
      const sisip = kini[j - 1]! + (wAngka ? MAHAL : 1);
      if (sisip < v) v = sisip;
      if (i > 1 && j > 1 && !qAngka && !wAngka && qi === w.charCodeAt(mulai + j - 2) && q.charCodeAt(i - 2) === wj) {
        const tukar = duaLalu[j - 2]! + 1;
        if (tukar < v) v = tukar;
      }
      kini[j] = v;
      if (v < minBaris) minBaris = v;
    }
    if (minBaris > batas) return batas + 1;
    const t = duaLalu;
    duaLalu = lalu;
    lalu = kini;
    kini = t;
  }
  let terbaik = lalu[0]!;
  for (let j = 1; j <= n; j++) if (lalu[j]! < terbaik) terbaik = lalu[j]!;
  if (ujungBaik !== undefined && terbaik <= batas) {
    // Where the best prefix ends: among the columns at the smallest distance, one where `ujungBaik`
    // holds (a token end) first, then the length closest to q's, then the longer.
    let skor = -1;
    for (let j = 0; j <= n; j++) {
      if (lalu[j]! !== terbaik) continue;
      const s = (ujungBaik(j) ? 4 * (m + batas + 2) : 0) + 2 * (m + batas + 1 - Math.abs(j - m)) + (j >= m ? 1 : 0);
      if (s > skor) {
        skor = s;
        ujungTerakhir = j;
      }
    }
  }
  return terbaik > batas ? batas + 1 : terbaik;
}

let ujungTerakhir = 0;

/**
 * `jarakAwalan`, and where the best prefix of `w` (from `mulai`) ends, so a caller can highlight
 * exactly the matched part when the edit added or dropped a letter ("ttrk05" ends after "trk05",
 * "tk001b" after "tk001ab"). Among prefixes at the same distance, one whose length `ujungBaik`
 * accepts (the caller passes "ends at a token end") wins, then the length closest to q's. `ujung`
 * is meaningful only when `jarak <= batas`.
 */
export function jarakAwalanUjung(
  q: string,
  w: string,
  batas: number,
  mulai = 0,
  hurufSaja = false,
  ujungBaik: (panjang: number) => boolean = () => false,
): { jarak: number; ujung: number } {
  ujungTerakhir = 0;
  const jarak = hitung(q, w, batas, mulai, hurufSaja, ujungBaik);
  return { jarak, ujung: ujungTerakhir };
}
