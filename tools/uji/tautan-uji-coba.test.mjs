// tools/uji-coba/tautan.mjs (12.3 #17; [rev 3.10] decision 246) with a fake fetch: nothing reaches Google.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { periksaUrl, utama } from "../uji-coba/tautan.mjs";

const URL_UJI = "https://asia-southeast2-pos-uji.cloudfunctions.net/tautanHitung";
/** A fake deployed function whose throttle keys on `kunci(xff)`: 20 failures, then SIBUK (HTTP 429). */
const fungsiPalsu = (kunci) => {
  const gagal = new Map();
  const panggilan = [];
  const fetchFn = async (url, init) => {
    const xff = init.headers["x-forwarded-for"];
    panggilan.push({ url, xff, body: JSON.parse(init.body) });
    const k = kunci(xff);
    const n = gagal.get(k) ?? 0;
    if (n >= 20) return new Response(JSON.stringify({ error: { status: "RESOURCE_EXHAUSTED", message: "SIBUK" } }), { status: 429 });
    gagal.set(k, n + 1);
    return new Response(JSON.stringify({ result: { jawaban: { ok: false, kode: "TAUTAN_TIDAK_BERLAKU" } } }), { status: 200 });
  };
  return { fetchFn, panggilan };
};

describe("tools/uji-coba/tautan.mjs", () => {
  it("a function keyed on the rightmost entry (here: the caller's) blocks the 21st call: OK, exit 0", async () => {
    const f = fungsiPalsu(() => "alamat-klien");
    const keluar = [];
    assert.equal(await utama([URL_UJI], { fetchFn: f.fetchFn, tulis: (s) => keluar.push(s) }), 0);
    assert.equal(f.panggilan.length, 21);
    assert.equal(new Set(f.panggilan.map((p) => p.xff)).size, 21); // a different spoofed entry each time
    for (const p of f.panggilan) {
      assert.equal(p.url, URL_UJI);
      assert.equal(p.body.data.metode, "buka");
      assert.match(p.body.data.kode, /^[A-Za-z0-9_-]{43}$/);
    }
    assert.match(keluar.at(-2), /^OK: the 21st call is SIBUK/);
    assert.match(keluar.at(-1), /within the same minute.*3 times; settled only if all 3 are ok/);
  });
  it("a function keyed on the spoofed leftmost entry never blocks: NOT OK, exit 1", async () => {
    const f = fungsiPalsu((xff) => xff);
    const keluar = [];
    assert.equal(await utama([URL_UJI], { fetchFn: f.fetchFn, tulis: (s) => keluar.push(s) }), 1);
    assert.match(keluar.at(-1), /^NOT OK/);
  });
  it("--satu: one call; not blocked → INCONCLUSIVE alone (the call may have reached the other instance), SIBUK → NOT OK", async () => {
    const satu = [];
    assert.equal(await utama([URL_UJI, "--satu"], { fetchFn: fungsiPalsu(() => "x").fetchFn, tulis: (s) => satu.push(s) }), 0);
    assert.equal(satu.length, 1);
    assert.match(satu[0], /^INCONCLUSIVE: ok on this call; run the 21-call step and --satu within the same minute, 3 times; settled only if all 3 are ok/);
    assert.doesNotMatch(satu[0], /settled\)|^OK/);
    const diblok = async () => new Response(JSON.stringify({ error: { message: "SIBUK" } }), { status: 429 });
    const keluar = [];
    assert.equal(await utama([URL_UJI, "--satu"], { fetchFn: diblok, tulis: (s) => keluar.push(s) }), 1);
    assert.match(keluar[0], /SIBUK/);
  });
  it("a URL that is not https (or local) or not tautanHitung, or an unknown flag: usage, exit 2, no call", async () => {
    let n = 0;
    const fetchFn = async () => { n++; return new Response("{}"); };
    for (const a of [[], ["http://contoh.example/tautanHitung"], ["https://contoh.example/aksiPos"], [URL_UJI, "--semua"]]) {
      assert.equal(await utama(a, { fetchFn, tulis: () => {} }), 2, JSON.stringify(a));
    }
    assert.equal(n, 0);
    assert.equal(periksaUrl("http://127.0.0.1:5001/demo-pos/asia-southeast2/tautanHitung"), true);
  });
});
