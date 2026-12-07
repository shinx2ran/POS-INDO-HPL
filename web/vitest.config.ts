import react from "@vitejs/plugin-react";
import { defineProject } from "vitest/config";

// Vitest project "web": components and the data adapter against the fake backend (jsdom).
export default defineProject({
  plugins: [react()],
  test: {
    name: "web",
    environment: "jsdom",
    include: ["test/**/*.test.{ts,tsx}"],
    setupFiles: ["test/siap.ts"],
    testTimeout: 20_000,
  },
});
