import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    name: "cari",
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 60_000,
  },
});
