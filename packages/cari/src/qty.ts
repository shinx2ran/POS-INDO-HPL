// Quantity prefix (spec 8.5.5): "5*hpl putih" adds 5 of the chosen item. Only at the very start,
// a whole number of 1 to 4 digits (or with up to 3 decimals, which the cart then checks against
// the item's qtyPecahanBoleh: one decimal, rev 3.4, spec 2.1 rule 7), then "*". Followed by a
// digit it is not a prefix ("5*122" stays a size), so it never changes how a size is read.

const POLA_QTY = /^\s*(\d{1,4}(?:[.,]\d{1,3})?)\s*\*(?!\s*\d)\s*/;

export function pisahQty(teks: string): { qty: string | null; teks: string } {
  const m = POLA_QTY.exec(teks);
  if (m === null) return { qty: null, teks };
  const qty = m[1]!.replace(",", ".");
  if (/^0+(?:\.0+)?$/.test(qty)) return { qty: null, teks };
  return { qty, teks: teks.slice(m[0].length) };
}
