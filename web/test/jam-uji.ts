// One clock for the test world (web project). Kept apart from siap.ts and bantu.ts so that the setup file loads no
// app module before a test file mocks it.
//
// The fake backend of these tests lives on 7 Dec 2026, 10:00 WIB (SEKARANG in bantu.ts), while the screens read the
// machine's clock: "this month", "today" and "sells from" then follow the day the tests are run on. Run with the
// machine's clock moved (25 Dec 2026), 13 tests failed from 1 Jan 2027, 29 by mid-2027 and 42 in 2028, none for a
// fault of the app. So in every test file the clock the screens read starts on the backend's moment and runs on from
// there. A test that sets its own time (vi.useFakeTimers, vi.setSystemTime, its own Date.now) still does, and gets
// this clock back when it returns the timers or the function. Timers (setTimeout and the rest) are not touched.

/** The moment every test file starts on: the same as SEKARANG in bantu.ts (jam-uji.test.ts holds them together). */
export const AWAL_JAM_UJI = Date.UTC(2026, 11, 7, 3, 0, 0);

const JamAsli = Date;
/** The machine's own Date.now, kept aside: a test may put its own function in its place. */
const sekarangAsli = JamAsli.now;
const geser = AWAL_JAM_UJI - sekarangAsli();
/** Date.now of the test clock. One function, so a test can save it and put it back. */
const sekarangUji = (): number => sekarangAsli() + geser;
/** A Date.now that a test has put in place by hand (Date.now = ..., vi.spyOn(Date, "now")). It is kept here, not written
 *  onto the machine's Date, and is gone again when the test puts back the function it saved (koreksi.test.tsx). */
let sekarangTes: (() => number) | null = null;
const gantiSekarang = (f: unknown): boolean => {
  sekarangTes = f === sekarangUji ? null : (f as () => number);
  return true;
};
const JamUji: DateConstructor = new Proxy(JamAsli, {
  // new Date() and Date() read the clock itself, never Date.now: as with the machine's clock
  construct: (t, a, baru) => Reflect.construct(t, a.length === 0 ? [sekarangUji()] : a, baru),
  apply: () => new JamAsli(sekarangUji()).toString(),
  get: (t, k, r) => (k === "now" ? sekarangTes ?? sekarangUji : Reflect.get(t, k, r)),
  // only an assignment to this clock itself: a class built on it (the Date of Vitest's fake timers is one) that sets
  // its own `now` arrives here too, with itself as the receiver, and must get the property on itself
  set: (t, k, v, r) => (k === "now" && r === JamUji ? gantiSekarang(v) : Reflect.set(t, k, v, r)),
  defineProperty: (t, k, d) =>
    (k === "now" && "value" in d && d.configurable !== false ? gantiSekarang(d.value) : Reflect.defineProperty(t, k, d)),
  getOwnPropertyDescriptor: (t, k) => (k === "now"
    ? { value: sekarangTes ?? sekarangUji, writable: true, enumerable: false, configurable: true }
    : Reflect.getOwnPropertyDescriptor(t, k)),
});

/** Puts the test clock in place where the machine's own clock is showing (never over a clock a test has set). */
export function pasangJamUji(): void {
  if (globalThis.Date === JamAsli) globalThis.Date = JamUji;
}

/** True while the clock the screens read is the test clock (not the machine's, not one a test has set). */
export function jamUjiTerpasang(): boolean {
  return globalThis.Date === JamUji;
}
