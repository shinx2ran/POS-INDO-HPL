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

/**
 * The smallest OSA distance between `q` and any prefix of `w` (the whole of `w` included), or
 * `batas + 1` as soon as it is certain to exceed `batas`.
 */
export function jarakAwalan(q: string, w: string, batas: number): number {
  const m = q.length;
  const n = w.length;
  if (m === 0) return 0;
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
  for (let j = 0; j <= n; j++) lalu[j] = j;
  for (let i = 1; i <= m; i++) {
    kini[0] = i;
    let minBaris = i;
    const qi = q.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const wj = w.charCodeAt(j - 1);
      const biaya = qi === wj ? 0 : 1;
      let v = lalu[j - 1]! + biaya;
      const hapus = lalu[j]! + 1;
      if (hapus < v) v = hapus;
      const sisip = kini[j - 1]! + 1;
      if (sisip < v) v = sisip;
      if (i > 1 && j > 1 && qi === w.charCodeAt(j - 2) && q.charCodeAt(i - 2) === wj) {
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
  return terbaik > batas ? batas + 1 : terbaik;
}
