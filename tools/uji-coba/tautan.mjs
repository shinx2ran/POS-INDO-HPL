#!/usr/bin/env node
// Trial-project check of the count-link throttle's client IP (spec 7.6, 12.3 #17; [rev 3.10] decision 246).
// Calls the deployed public function tautanHitung 21 times with a made-up code (each call a different, made-up
// leftmost X-Forwarded-For entry) and reports whether the 21st call is refused SIBUK. SIBUK shows that the
// throttle keyed every call on the same address, so the spoofed leftmost entries were ignored. Then, from
// another network (a phone hotspot, say), `--satu` makes one call, which should not be SIBUK (the key is the
// client's address, not a proxy's or a load balancer's shared one). [rev 3.10] One such call proves nothing on
// its own: the throttle is per instance and there may be 2, so the call may have reached the instance that
// never saw the 21 calls. The pair is run within the same minute, 3 times; 12.3 #17 is settled only if all 3
// pairs are ok.
//
//   node tools/uji-coba/tautan.mjs https://asia-southeast2-<project>.cloudfunctions.net/tautanHitung
//   node tools/uji-coba/tautan.mjs <the same URL> --satu
//
// Needs no secret and reads no .env: the codes are random and match no link, so nothing is written to the
// database. The calling address is blocked from count links for 15 minutes afterwards (on that instance).
// The throttle is per instance (maxInstances 2): if the calls were spread over two instances the 21st may
// pass; run it again. Exit code 0 when the check passed, 1 when it did not, 2 on a usage error.
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

const rahasia = () => randomBytes(32).toString("base64url");
/** A made-up address from TEST-NET-3 (203.0.113.0/24, for documentation), never a real client. */
const ipPalsu = (i) => `203.0.113.${(i % 250) + 1}`;

/** One call: {http, kode} where kode is the answer's code (TAUTAN_TIDAK_BERLAKU), the error message (SIBUK, ...)
 *  or null when the body could not be read. */
export async function panggil(url, fetchFn, xff) {
  const r = await fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...(xff ? { "x-forwarded-for": xff } : {}) },
    body: JSON.stringify({ data: { metode: "buka", kode: rahasia(), perangkat: rahasia() } }),
  });
  let j = null;
  try {
    j = await r.json();
  } catch {
    j = null;
  }
  return { http: r.status, kode: j?.result?.jawaban?.kode ?? j?.error?.message ?? null };
}

/** The 21-call check: ok when calls 1..jumlah-1 answer TAUTAN_TIDAK_BERLAKU and the last one SIBUK. */
export async function periksaIpKlien({ url, fetchFn = fetch, jumlah = 21 }) {
  const hasil = [];
  for (let i = 0; i < jumlah; i++) hasil.push(await panggil(url, fetchFn, ipPalsu(i)));
  const awal = hasil.slice(0, -1).every((h) => h.kode === "TAUTAN_TIDAK_BERLAKU");
  const akhir = hasil.at(-1)?.kode === "SIBUK";
  return { ok: awal && akhir, hasil };
}

export function periksaUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  return (u.protocol === "https:" || (u.protocol === "http:" && ["127.0.0.1", "localhost"].includes(u.hostname)))
    && u.pathname.endsWith("/tautanHitung");
}

export async function utama(argv, { fetchFn = fetch, tulis = (s) => process.stdout.write(`${s}\n`) } = {}) {
  const [url, ...lain] = argv;
  if (!url || !periksaUrl(url) || lain.some((x) => x !== "--satu")) {
    tulis("usage: node tools/uji-coba/tautan.mjs <https://...cloudfunctions.net/tautanHitung> [--satu]");
    return 2;
  }
  if (lain.includes("--satu")) {
    const h = await panggil(url, fetchFn, ipPalsu(0));
    if (h.kode === "TAUTAN_TIDAK_BERLAKU") {
      tulis("INCONCLUSIVE: ok on this call; run the 21-call step and --satu within the same minute, 3 times; settled only if all 3 are ok"
        + " (with 2 instances this call may have reached the one that never saw the 21 calls).");
      return 0;
    }
    tulis(`NOT OK: the call answered ${h.kode ?? `HTTP ${h.http}`}. If SIBUK, every client shares one key (a proxy's address).`);
    return 1;
  }
  const { ok, hasil } = await periksaIpKlien({ url, fetchFn });
  hasil.forEach((h, i) => tulis(`call ${String(i + 1).padStart(2)}: HTTP ${h.http} ${h.kode ?? "(no code)"}`));
  if (ok) {
    tulis("OK: the 21st call is SIBUK although every call sent another leftmost X-Forwarded-For entry: the spoofed entry is ignored.");
    tulis("Next, within the same minute, from another network: node tools/uji-coba/tautan.mjs <the same URL> --satu"
      + " (do the pair 3 times; settled only if all 3 are ok).");
    return 0;
  }
  tulis("NOT OK: the 21st call is not SIBUK (or an earlier call was refused). Either the throttle keys on the spoofed entry,"
    + " or the calls went to two instances: run it again once; if it fails again, report it (decision 246).");
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = await utama(process.argv.slice(2));
}
