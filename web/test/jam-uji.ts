// One clock for the test world (web project). Kept apart from siap.ts and bantu.ts so that the setup file loads no
// app module before a test file mocks it.
//
// The fake backend of these tests lives on 7 Dec 2026, 10:00 WIB (SEKARANG in bantu.ts), while the screens read the
// machine's clock: "this month", "today" and "sells from" then follow the day the tests are run on. Run with the
// machine's clock moved (25 Dec 2026), 13 tests failed from 1 Jan 2027, 29 by mid-2027 and 42 in 2028, none for a
// fault of the app. So in every test file the clock the screens read starts on the backend's moment and runs on from
// there. A test that sets its own time (vi.useFakeTimers, vi.setSystemTime) still does, and gets this clock back when
// it returns the timers. Timers (setTimeout and the rest) are not touched.

/** The moment every test file starts on: the same as SEKARANG in bantu.ts (jam-uji.test.ts holds them together). */
export const AWAL_JAM_UJI = Date.UTC(2026, 11, 7, 3, 0, 0);

const JamAsli = Date;
const geser = AWAL_JAM_UJI - JamAsli.now();
const JamUji = new Proxy(JamAsli, {
  construct: (t, a, baru) => Reflect.construct(t, a.length === 0 ? [JamAsli.now() + geser] : a, baru),
  apply: () => new JamAsli(JamAsli.now() + geser).toString(),
  get: (t, k, r) => (k === "now" ? () => JamAsli.now() + geser : Reflect.get(t, k, r)),
});

/** Puts the test clock in place where the machine's own clock is showing (never over a clock a test has set). */
export function pasangJamUji(): void {
  if (globalThis.Date === JamAsli) globalThis.Date = JamUji;
}

/** True while the clock the screens read is the test clock (not the machine's, not one a test has set). */
export function jamUjiTerpasang(): boolean {
  return globalThis.Date === JamUji;
}
