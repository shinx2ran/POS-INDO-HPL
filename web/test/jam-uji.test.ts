// The one clock of the web tests (jam-uji.ts): where it starts, that it runs on, and that a test's own clock wins and
// leaves cleanly. If this file fails, tests that lean on "today" or "this month" follow the calendar again.
import { afterEach, describe, expect, it, vi } from "vitest";
import { tanggalWib } from "../src/data/waktu.ts";
import { SEKARANG } from "./bantu.ts";
import { AWAL_JAM_UJI, jamUjiTerpasang } from "./jam-uji.ts";

const JAM = 3_600_000;
/** A test file takes seconds; a clock that is hours past its start is the machine's own. */
const dekatAwal = (t: number): boolean => t >= AWAL_JAM_UJI - 1000 && t < AWAL_JAM_UJI + 6 * JAM;

describe("the clock of the web tests", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("starts on its fixed moment, whatever day the tests are run on", () => {
    expect(new Date(AWAL_JAM_UJI).toISOString()).toBe("2026-12-24T22:40:00.000Z");
    expect(jamUjiTerpasang()).toBe(true);
    expect(dekatAwal(Date.now())).toBe(true);
    expect(dekatAwal(new Date().getTime())).toBe(true);
    expect(dekatAwal(Date.parse(Date()))).toBe(true);       // Date() called as a function: no milliseconds
    expect(tanggalWib(new Date())).toBe("2026-12-25");
  });

  it("the fixed moment keeps what the tests lean on: the backend's month, another day, and a UTC day that is not the WIB day", () => {
    const [uji, backend] = [tanggalWib(new Date(AWAL_JAM_UJI)), tanggalWib(SEKARANG)];
    expect(backend).toBe("2026-12-07");
    expect(uji.slice(0, 7)).toBe(backend.slice(0, 7));       // "this month" on the screens is the backend's month
    expect(uji > backend).toBe(true);                        // typing the backend's day into a date field changes the field
    // a screen that takes the day from UTC shows the 24th where a test of its starting day expects the 25th
    expect(new Date(AWAL_JAM_UJI).toISOString().slice(0, 10)).toBe("2026-12-24");
    expect(new Date(AWAL_JAM_UJI + 60 * 60_000).toISOString().slice(0, 10)).toBe("2026-12-24");   // also an hour into a file
  });

  it("runs on: two looks a moment apart differ, and the ways of reading it agree", async () => {
    const a = Date.now();
    await new Promise((r) => setTimeout(r, 40));
    const b = Date.now();
    expect(b - a).toBeGreaterThanOrEqual(30);
    expect(b - a).toBeLessThan(10_000);
    expect(Math.abs(new Date().getTime() - Date.now())).toBeLessThan(1000);
  });

  it("a moment given by hand is kept as it is, and the rest of Date still works", () => {
    expect(new Date("2027-01-03T02:00:00Z").toISOString()).toBe("2027-01-03T02:00:00.000Z");
    expect(new Date(0).getTime()).toBe(0);
    expect(new Date(2027, 0, 3, 12).getFullYear()).toBe(2027);
    expect(Date.UTC(2027, 0, 1)).toBe(1_798_761_600_000);
    expect(Date.parse("2027-01-01T00:00:00Z")).toBe(1_798_761_600_000);
    expect(new Date() instanceof Date).toBe(true);
    expect(Object.prototype.toString.call(new Date())).toBe("[object Date]");
    class Turunan extends Date {}
    expect(new Turunan(5).getTime()).toBe(5);
    expect(new Turunan(5) instanceof Date).toBe(true);
  });

  it("a test's own clock wins, and this clock is back when the test returns the timers", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2027-03-01T00:00:00Z") });
    expect(new Date().toISOString()).toBe("2027-03-01T00:00:00.000Z");
    expect(jamUjiTerpasang()).toBe(false);
    vi.useRealTimers();
    expect(jamUjiTerpasang()).toBe(true);
    expect(dekatAwal(Date.now())).toBe(true);

    vi.setSystemTime(new Date("2027-04-01T00:00:00Z"));     // a date alone, without fake timers
    expect(new Date().toISOString().slice(0, 10)).toBe("2027-04-01");
    vi.useRealTimers();
    expect(jamUjiTerpasang()).toBe(true);
    expect(dekatAwal(Date.now())).toBe(true);

    vi.useFakeTimers({ now: new Date("2027-05-01T00:00:00Z") });   // all timers, and Date.now of that clock
    expect(new Date(Date.now()).toISOString()).toBe("2027-05-01T00:00:00.000Z");
    vi.useRealTimers();
    expect(dekatAwal(Date.now())).toBe(true);                // not the clock the fake timers stopped at
    expect(dekatAwal(new Date().getTime())).toBe(true);
  });

  it("a Date.now put in place by hand is used, reads this clock, and can be taken back (as koreksi.test.tsx does)", () => {
    const simpan = Date.now;
    expect(Date.now).toBe(simpan);                           // one function, not a new one at every look
    Date.now = () => simpan() + 5 * JAM;
    expect(dekatAwal(Date.now() - 5 * JAM)).toBe(true);
    expect(dekatAwal(new Date().getTime())).toBe(true);      // new Date() never reads Date.now, as on the machine's clock
    Date.now = () => simpan() + 7 * JAM;                     // a second one replaces the first, it is not stacked on it
    expect(dekatAwal(Date.now() - 7 * JAM)).toBe(true);
    Date.now = simpan;
    expect(Date.now).toBe(simpan);
    expect(dekatAwal(Date.now())).toBe(true);
    expect(jamUjiTerpasang()).toBe(true);
  });

  it("vi.spyOn(Date, 'now') works on this clock and leaves cleanly", () => {
    const tetap = vi.spyOn(Date, "now").mockReturnValue(123);
    expect(Date.now()).toBe(123);
    tetap.mockRestore();
    expect(dekatAwal(Date.now())).toBe(true);
    const lihat = vi.spyOn(Date, "now");                     // a spy that only watches passes this clock through
    expect(dekatAwal(Date.now())).toBe(true);
    expect(lihat).toHaveBeenCalledTimes(1);
    lihat.mockRestore();
    expect(dekatAwal(Date.now())).toBe(true);
    expect(jamUjiTerpasang()).toBe(true);
  });

  it("a getter for Date.now is refused with an error, and the clock is left as it was", () => {
    // (the cast: Vitest's types offer the getter form only for properties that are not functions)
    expect(() => vi.spyOn(Date as unknown as { now: number }, "now", "get")).toThrow(/jam-uji\.ts: Date\.now takes a function/);
    expect(() => Object.defineProperty(Date, "now", { get: () => () => 5, configurable: true })).toThrow(TypeError);
    expect(typeof Date.now).toBe("function");
    expect(dekatAwal(Date.now())).toBe(true);
    expect(jamUjiTerpasang()).toBe(true);
  });

  it("fake timers started without a moment start on this clock, not on the machine's", () => {
    vi.useFakeTimers();
    expect(dekatAwal(Date.now())).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(dekatAwal(Date.now())).toBe(true);
  });
});
