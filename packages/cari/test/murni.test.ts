// packages/cari stays pure (spec 8.5, 1.1): no DOM, no storage, no clock, no imports outside src.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(import.meta.dirname, "..", "src");
const berkas = readdirSync(DIR).filter((f) => f.endsWith(".ts"));

describe("pure package", () => {
  it.each(berkas)("%s uses no DOM, storage, clock or outside import", (f) => {
    const s = readFileSync(join(DIR, f), "utf8").replace(/\/\/.*$/gm, "");
    expect(s).not.toMatch(/\b(window|document|localStorage|indexedDB|navigator|Date\.now|new Date|Math\.random|performance)\b/);
    for (const m of s.matchAll(/from\s+"([^"]+)"/g)) expect(m[1]).toMatch(/^\.\/[a-z]+\.ts$/);
  });
});
