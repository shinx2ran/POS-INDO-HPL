// One clock for the screens in the web tests. It imports nothing of the app, and it puts itself in place when it is
// imported: siap.ts imports it first, so the app modules the setup file loads after it already see this clock.
//
// The screens read the machine's clock ("today", "this month", "sells from"), while the fake backend of these tests
// lives in December 2026 (SEKARANG in bantu.ts: 7 Dec 2026, 10:00 WIB). Run with the machine's clock moved, 13 tests
// failed from 1 Jan 2027, 29 by mid-2027 and 42 in 2028, none for a fault of the app. So in every test file the
// clock the screens read starts on one fixed moment and runs on from there, whatever day the tests are run on.
//
// The fixed moment is Fri 25 Dec 2026, 05:40 WIB: inside the release run of that morning, the last time the whole
// suite passed on the machine's own clock. It is chosen for three things, and jam-uji.test.ts holds each of them:
//   - the same WIB month and year as the fake backend's moment, as the tests were written;
//   - not the backend's day: a test that types 2026-12-07 into a date field really changes the field;
//   - an hour at which the UTC day (the 24th) is not the WIB day (the 25th): a test that looks at the day a screen
//     starts on can tell a screen that takes it from UTC, on every run and not only between 00:00 and 07:00 WIB.
//     Only a test that looks at such a day can: hari-bawaan.test.tsx (the day five list screens start on),
//     daftar-harga.test.tsx (the day in a downloaded file's name), saring-daftar.test.tsx (the "Hari ini" button)
//     and, on a clock of its own, sesi-kas.test.tsx (the day the drawer list starts on). Most screens have no
//     such test yet (docs/backlog-after-opening.md, "Tests and the calendar"). A month taken from UTC cannot be
//     told this way: both days are in December.
//
// A test that sets its own time (vi.useFakeTimers, vi.setSystemTime, vi.spyOn(Date, "now"), its own Date.now) still
// does, and gets this clock back when it returns the timers or the function. Timers (setTimeout and the rest) are
// not touched.
//
// What this clock does not cover:
//   - Moving the machine's clock no longer moves these tests: a green run says nothing about how a screen behaves on
//     another date. Tests that set their own moment do that, and the emulator suite's browser test (tests/emu/
//     web.test.ts) runs the real app on the machine's clock. POS_JAM_UJI=mesin switches this clock off for a
//     rehearsal with a moved machine clock (the date-bound tests and jam-uji.test.ts then fail, by design).
//   - Intl.DateTimeFormat().format() without an argument and vi.getRealSystemTime() still give the machine's time
//     (neither is used in web/src or packages/*/src).
//   - new Date().constructor is the machine's Date, not this clock (instanceof Date works both ways).
//   - A getter for Date.now (vi.spyOn(Date, "now", "get")) is refused with an error: use vi.spyOn(Date, "now").

/** The moment every test file starts on: Fri 25 Dec 2026, 05:40 WIB (22:40 UTC on the 24th). */
export const AWAL_JAM_UJI = Date.UTC(2026, 11, 24, 22, 40, 0);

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
  defineProperty: (t, k, d) => {
    if (k !== "now") return Reflect.defineProperty(t, k, d);
    // a getter would land on the machine's Date and stay there after the test: refused, loudly
    if (!("value" in d) || d.configurable === false) {
      throw new TypeError("jam-uji.ts: Date.now takes a function here (vi.spyOn(Date, \"now\") or Date.now = f), not a getter or a fixed property");
    }
    return gantiSekarang(d.value);
  },
  getOwnPropertyDescriptor: (t, k) => (k === "now"
    ? { value: sekarangTes ?? sekarangUji, writable: true, enumerable: false, configurable: true }
    : Reflect.getOwnPropertyDescriptor(t, k)),
});

/** Puts the test clock in place where the machine's own clock is showing (never over a clock a test has set). */
export function pasangJamUji(): void {
  if (process.env.POS_JAM_UJI === "mesin") return;
  if (globalThis.Date === JamAsli) globalThis.Date = JamUji;
}

/** True while the clock the screens read is the test clock (not the machine's, not one a test has set). */
export function jamUjiTerpasang(): boolean {
  return globalThis.Date === JamUji;
}

// in place from the moment this file is imported (siap.ts repeats it before every test)
pasangJamUji();
