// Page motion for the routed content area (ported from Woombad's pageMotion.ts, with POS's own depth table).
// Pure: from/to paths in, one of four kinds out. CSS (gaya/app.css) plays the enter animation; nothing waits for it.

/**
 * - 'tab': between menu entries (and between the report sub-pages): the new content fades in with a tiny rise;
 * - 'push': a page opened from another (a purchase from the list): slides in a little from the right;
 * - 'pop': back up to the shallower page: slides in a little from the left;
 * - 'none': same path (only search params or hash changed), or a page that must never animate (/cetak).
 */
export type Gerak = "tab" | "push" | "pop" | "none";

/**
 * How deep a page sits: a menu entry is 1; a page opened from it is deeper (/pembelian/baru, /pembelian/:id = 2,
 * /pembelian/:id/koreksi = 3, /opname/:id = 2). The report sub-pages (/laporan/*) are the report tabs, so they are
 * all 1 (a sub-menu switch is a tab change); /stok/penyesuaian is a menu entry of its own.
 */
export function kedalaman(pathname: string): number {
  const bagian = pathname.split("/").filter(Boolean);
  if (bagian.length === 0) return 0;
  if (bagian[0] === "laporan" || bagian[0] === "stok") return 1;
  return bagian.length;
}

function rapikan(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

function akar(pathname: string): string {
  return pathname.split("/").filter(Boolean)[0] ?? "";
}

/** The printed page is never animated: a print must not capture a half-faded page. */
const TANPA_GERAK = new Set(["/cetak"]);

/** The motion for a page change made by a link or navigate() (forward in history). */
export function gerakAntara(dari: string, ke: string): Gerak {
  const a = rapikan(dari);
  const b = rapikan(ke);
  if (a === b || TANPA_GERAK.has(b)) return "none";
  const da = kedalaman(a);
  const db = kedalaman(b);
  if (da === 0 || db === 0) return "tab";
  if (db === 1) {
    if (da === 1) return "tab";
    // back up to the list the page belongs to; another section's menu entry is a tab switch
    return akar(a) === akar(b) ? "pop" : "tab";
  }
  if (db < da) return "pop";
  // deeper, or a sibling / cross link (new purchase -> shipping): opened on top
  return "push";
}

/** The motion for a back/forward step: back plays the reverse of the step that led here, forward replays it. */
export function gerakRiwayat(dari: string, ke: string, arah: "mundur" | "maju"): Gerak {
  if (arah === "maju") return gerakAntara(dari, ke);
  if (TANPA_GERAK.has(rapikan(ke))) return "none";
  const asal = gerakAntara(ke, dari);
  if (asal === "push") return "pop";
  if (asal === "pop") return "push";
  return asal;
}
