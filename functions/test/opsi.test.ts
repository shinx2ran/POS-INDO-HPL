// The deployed options of every callable (spec 7.3 [rev 3.8], decision 224): each onCall runs as the service
// account pos-fungsi ("pos-fungsi@", completed with the project by firebase-tools), which holds the Cloud SQL and
// secret roles; the pipeline's smoke test (tools/rilis.mjs asap) checks the deployed account. This lint fails a
// callable added without it, before any deploy.
import { describe, expect, it } from "vitest";
import * as fungsi from "../src/index.ts";

describe("onCall options (7.3)", () => {
  const callable = Object.entries(fungsi).filter(([, f]) => typeof f === "function" && "__endpoint" in f) as
    [string, { __endpoint: { serviceAccountEmail?: string; region?: string[]; callableTrigger?: unknown } }][];
  it("aksiPos, pinPos and the count-link callables (with the assistant) are exported", () => {
    expect(callable.map(([n]) => n).sort()).toEqual(expect.arrayContaining(["aksiPos", "bacaBarisHitung", "buatTautanHitung", "pinPos", "tautanHitung"]));
  });
  it.each(callable.map(([n, f]) => [n, f] as const))("%s runs as pos-fungsi@ in asia-southeast2", (_n, f) => {
    expect(f.__endpoint.callableTrigger).toBeDefined();
    expect(f.__endpoint.serviceAccountEmail).toBe("pos-fungsi@");
    expect(f.__endpoint.region).toEqual(["asia-southeast2"]);
  });
});
