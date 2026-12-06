import { defineProject } from "vitest/config";

// Project "emu" (spec 10.4): end-to-end against the SQL Connect, Auth and Functions emulators.
// Run through `npm run test:emu` (tools/emu.mjs uji), which starts the emulators on local
// PostgreSQL, applies db/migrations, sets the *_EMULATOR_HOST variables and stops them afterwards.
// The emulator runs one operation at a time, so files run one after another.
export default defineProject({
  test: {
    name: "emu",
    include: ["**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
