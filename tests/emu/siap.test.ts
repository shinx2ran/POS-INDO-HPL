// Harness check: run through `npm run test:emu`; the emulators are up and the env is set by tools/emu.mjs.
import { describe, expect, it } from "vitest";

describe("emulator siap", () => {
  it("SQL Connect dan Auth menjawab, proyek demo-pos", async () => {
    expect(process.env.GCLOUD_PROJECT).toBe("demo-pos");
    const dc = await fetch(`http://${process.env.DATA_CONNECT_EMULATOR_HOST}/emulator/info`);
    expect(dc.ok).toBe(true);
    const auth = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/demo-pos/config`);
    expect(auth.ok).toBe(true);
  });
});
