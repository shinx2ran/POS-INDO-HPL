import { defineProject } from "vitest/config";

// Project "fungsi" (spec 10.3): tanganiAksiPos with fake requests against local PostgreSQL 16.
export default defineProject({
  test: {
    name: "fungsi",
    include: ["test/**/*.test.ts"],
    environment: "node",
    globalSetup: ["../db/tests/siapkan-global.ts"],
  },
});
