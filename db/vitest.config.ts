import { defineProject } from "vitest/config";

// Project "db" (spec 10.2): Vitest + pg against local PostgreSQL 16 on port 54329
// (CI: PostgreSQL 16 and 18 service containers through POS_PG_URL).
export default defineProject({
  test: {
    name: "db",
    include: ["tests/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests/siapkan-global.ts"],
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
