// Scaffold check: the package resolves through the workspace and Vitest runs.
// Replace with fikstur.test.ts, menyeluruh.test.ts, nota-acak.test.ts (spec 10.1).
import { describe, expect, it } from "vitest";
import * as hitung from "@pos/hitung";

describe("kerangka @pos/hitung", () => {
  it("modul dapat dimuat", () => {
    expect(typeof hitung).toBe("object");
  });

  it("BigInt tersedia (pembagian BigInt memotong ke arah nol)", () => {
    expect(7n / 2n).toBe(3n);
  });
});
