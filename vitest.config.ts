import { defineConfig } from "vitest/config";

// Four projects (spec 1.1, section 10). Run one with `vitest run --project <name>`;
// the root npm scripts test:hitung, test:db and test:emu do that.
export default defineConfig({
  test: {
    projects: ["packages/hitung", "db", "functions", "tests/emu"],
  },
});
