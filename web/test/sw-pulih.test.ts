// public/sw-pulih.js: the service worker's one-time rescue of a device stuck on a build from before "prompt" (10 Dec 2026).
// The file is a classic worker script, so it is run here against a stand-in for the worker's globals.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

/** the tests run from the repository root or from web/ */
const baca = (berkas: string): string => readFileSync(existsSync(`web/${berkas}`) ? `web/${berkas}` : berkas, "utf8");
const sumber = baca("public/sw-pulih.js");
const ASAL = "https://toko.example";
const halaman = (bundel: string) => `<!doctype html><html><head><script type="module" crossorigin src="${bundel}"></script></head><body></body></html>`;

/** Runs the script with a precache holding `isi` (url -> text). Returns what the install event did. */
async function pasang(isi: Record<string, string>, opsi: { aktif?: boolean; namaCache?: string; rusak?: boolean } = {}) {
  const kunci = Object.keys(isi).map((u) => ({ url: ASAL + u }));
  const cache = {
    keys: async () => kunci,
    match: async (p: string | { url: string }, o?: { ignoreSearch?: boolean }) => {
      const url = typeof p === "string" ? p : p.url;
      const cocok = Object.keys(isi).find((u) => (o?.ignoreSearch ? (ASAL + u).split("?")[0] === url.split("?")[0] : ASAL + u === url));
      return cocok === undefined ? undefined : { text: async () => isi[cocok]! };
    },
  };
  const pendengar: Array<(e: { waitUntil: (p: Promise<unknown>) => void }) => void> = [];
  const skipWaiting = vi.fn(async () => {});
  const diri: Record<string, unknown> = {
    location: { origin: ASAL }, registration: { active: opsi.aktif === false ? null : {} }, skipWaiting,
    addEventListener: (nama: string, f: (typeof pendengar)[number]) => { if (nama === "install") pendengar.push(f); },
  };
  const caches = {
    keys: async () => { if (opsi.rusak) throw new Error("no storage"); return [opsi.namaCache ?? `workbox-precache-v2-${ASAL}/`]; },
    open: async () => cache,
  };
  new Function("self", "caches", sumber)(diri, caches);
  const tunggu: Promise<unknown>[] = [];
  for (const f of pendengar) f({ waitUntil: (p) => { tunggu.push(p); } });
  await Promise.all(tunggu);
  return { ambilAlih: skipWaiting.mock.calls.length, penanda: (diri.__posPulih as { PENANDA: string[] }).PENANDA };
}

const LAMA = { "/index.html?__WB_REVISION__=aaa": halaman("/assets/index-LAMA.js"), "/assets/index-LAMA.js": "function app(){return 'Kasir'}" };
const TANYA = { "/index.html?__WB_REVISION__=bbb": halaman("/assets/index-TANYA.js"), "/assets/index-TANYA.js": "const t='Versi baru tersedia.';" };

describe("sw-pulih: a device stuck on a build that never asks for the take-over", () => {
  it("an app without the banner's text is replaced at once", async () => {
    expect((await pasang(LAMA)).ambilAlih).toBe(1);
  });
  it("the same with a newer app already waiting beside it (the owner's iPad: old app in use, a later version waiting)", async () => {
    expect((await pasang({ ...LAMA, ...TANYA })).ambilAlih).toBe(1);
  });
  it("an app that shows the banner keeps the rule: the new version waits", async () => {
    expect((await pasang(TANYA)).ambilAlih).toBe(0);
  });
  it("nothing is concluded from what cannot be read: bundle not cached, no script in the page, no page, another cache, a first visit, broken storage", async () => {
    expect((await pasang({ "/index.html?__WB_REVISION__=ccc": halaman("/assets/index-BELUM.js") })).ambilAlih).toBe(0);
    expect((await pasang({ "/index.html": "<html></html>" })).ambilAlih).toBe(0);
    expect((await pasang({ "/assets/workbox-window.prod.es5-X.js": "no text here" })).ambilAlih).toBe(0);
    expect((await pasang(LAMA, { namaCache: "firebase-data" })).ambilAlih).toBe(0);
    expect((await pasang(LAMA, { aktif: false })).ambilAlih).toBe(0);
    expect((await pasang(LAMA, { rusak: true })).ambilAlih).toBe(0);
  });
  it("an app with the page mark but another banner text still keeps the rule (the banner's wording may change)", async () => {
    const BARU = { "/index.html?__WB_REVISION__=ddd": halaman("/assets/index-BARU.js"), "/assets/index-BARU.js": "d.dataset.pembaruan='pos-pembaruan-tanya';const t='Ada versi baru.'" };
    expect((await pasang(BARU)).ambilAlih).toBe(0);
  });
  it("the marks: the page mark set in main.tsx and the banner text of the builds of 10 to 12 Dec; the worker loads this file", async () => {
    const { penanda } = await pasang({});
    expect(penanda).toEqual(["pos-pembaruan-tanya", "Versi baru tersedia"]);
    expect(baca("src/main.tsx")).toContain('dataset.pembaruan = "pos-pembaruan-tanya"');
    expect(baca("vite.config.ts")).toContain('importScripts: ["sw-pulih.js"]');
  });
});
