// The "PIN" screen's own rules (spec 2.3.5 "Setting a PIN"; functions/src/pin.ts method `atur`). A PIN is six
// digits. The server function accepts any six digits; the screen also refuses the ones anybody would guess
// first, because a PIN approves discounts, corrections and cancellations at the till.
export const PIN_PANJANG = 6;

/** Six digits, nothing else. */
export const pinBentukSah = (s: string): boolean => /^[0-9]{6}$/.test(s);

/** A PIN anyone would try first: one digit six times, or six digits running up or down (123456, 987654, 890123). */
export function pinMudahDitebak(s: string): boolean {
  if (!pinBentukSah(s)) return false;
  const d = [...s].map(Number);
  const beda = d.slice(1).map((x, i) => (x - d[i]! + 10) % 10);
  return beda.every((b) => b === 0) || beda.every((b) => b === 1) || beda.every((b) => b === 9);
}

/** The message under the PIN fields, or null when the pair may be sent. Empty fields give no message. */
export function pesanPin(pin: string, ulang: string): string | null {
  if (!pin && !ulang) return null;
  if (!pinBentukSah(pin)) return "PIN harus 6 angka";
  if (pinMudahDitebak(pin)) return "PIN terlalu mudah ditebak, pilih angka lain";
  if (ulang && ulang !== pin) return "Kedua PIN tidak sama";
  return null;
}

/** Whether the pair may be sent. */
export const pinSiap = (pin: string, ulang: string): boolean =>
  pinBentukSah(pin) && !pinMudahDitebak(pin) && ulang === pin;
