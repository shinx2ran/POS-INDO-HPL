// The deployed options of every callable (spec 7.3 [rev 3.8], decision 224): each onCall runs as the service
// account pos-fungsi ("pos-fungsi@", completed with the project by firebase-tools), which holds the Cloud SQL and
// secret roles; the pipeline's smoke test (tools/rilis.mjs asap) checks the deployed account. This lint fails a
// callable added without it, before any deploy.
import { afterEach, describe, expect, it, vi } from "vitest";
import * as fungsi from "../src/index.ts";

describe("onCall options (7.3)", () => {
  const callable = Object.entries(fungsi).filter(([, f]) => typeof f === "function" && "__endpoint" in f) as
    [string, { __endpoint: { serviceAccountEmail?: string; region?: string[]; callableTrigger?: unknown } }][];
  it("aksiPos, pinPos and the count-link callables (with the assistant) are exported", () => {
    expect(callable.map(([n]) => n).sort()).toEqual(expect.arrayContaining(["aksiPos", "bacaBarisHitung", "buatTautanHitung", "pinPos", "tautanHitung"]));
  });
  it.each(callable.map(([n, f]) => [n, f] as const))("%s runs as pos-fungsi@ in asia-southeast2", (_n, f) => {
    expect(f.__endpoint.callableTrigger).toBeDefined();
    const proyek = process.env.GCLOUD_PROJECT;
    expect(f.__endpoint.serviceAccountEmail).toBe(proyek ? `pos-fungsi@${proyek}.iam.gserviceaccount.com` : "pos-fungsi@");
    expect(f.__endpoint.region).toEqual(["asia-southeast2"]);
  });

  // [practice release 6] at deploy firebase-tools reads the file with GCLOUD_PROJECT set: the account must be the
  // full address, or the deploy tries to grant the secrets to the literal "pos-fungsi@" and Google refuses it
  describe("with the project known (deploy)", () => {
    const lama = process.env.GCLOUD_PROJECT;
    afterEach(() => { if (lama === undefined) delete process.env.GCLOUD_PROJECT; else process.env.GCLOUD_PROJECT = lama; vi.resetModules(); });
    it("every callable names the full service account address of that project", async () => {
      process.env.GCLOUD_PROJECT = "proyek-uji";
      vi.resetModules();
      const m = await import("../src/index.ts") as Record<string, unknown>;
      const semua = Object.values(m).filter((f) => typeof f === "function" && "__endpoint" in (f as object)) as { __endpoint: { serviceAccountEmail?: string } }[];
      expect(semua.length).toBeGreaterThanOrEqual(5);
      for (const f of semua) expect(f.__endpoint.serviceAccountEmail).toBe("pos-fungsi@proyek-uji.iam.gserviceaccount.com");
    });
  });
});
