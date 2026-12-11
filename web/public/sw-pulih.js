// Loaded into the generated service worker (vite.config.ts, workbox.importScripts). One job: free a device that is stuck on a build
// from before the evening of 10 Dec 2026.
//
// Until then the app updated silently: the new worker took over by itself and the page reloaded when it did. Since then a new worker
// WAITS until the page asks it to take over (the banner "Versi baru tersedia." and its button, or by itself on a page nobody has used).
// A page of the older kind has no banner and never asks. So on such a device the new worker waits for ever and every reload shows the
// old app again (found on the owner's iPad, 12 Dec 2026).
//
// The rule: while this worker installs, look at the app it would replace (still in the precache). If that app's main bundle carries
// none of the marks below, it is of the older kind: take over at once. Its page then reloads by itself, which is how that build was
// made to update. In every other case, and whenever anything here fails, do nothing: the worker waits as before.
//
// An app "asks" if its main bundle carries one of these: the mark main.tsx sets on the page (every build since 12 Dec 2026), or the
// banner's text as it was in the builds of 10 to 12 Dec, which have no mark. Never remove an entry: a build that carries none of them
// would be taken over under a page in use. web/test/sw-pulih.test.ts and the smoke test (e2e/asap.mjs) pin the mark in the bundle.
const PENANDA = ["pos-pembaruan-tanya", "Versi baru tersedia"];

/** True only when a cached app's main bundle was found and it carries none of the marks. */
async function appLamaTanpaTanya() {
  for (const nama of await caches.keys()) {
    if (!nama.includes("precache")) continue;
    const cache = await caches.open(nama);
    for (const permintaan of await cache.keys()) {
      if (new URL(permintaan.url).pathname !== "/index.html") continue;
      const halaman = await cache.match(permintaan);
      const src = /<script[^>]+src="([^"]+\.js)"/.exec(halaman ? await halaman.text() : "");
      if (!src) continue;
      // the new app's own bundle may not be cached yet at this moment: then there is nothing to read and nothing is concluded from it
      const bundel = await cache.match(new URL(src[1], self.location.origin).href, { ignoreSearch: true });
      if (!bundel) continue;
      const teks = await bundel.text();
      if (!PENANDA.some((p) => teks.includes(p))) return true;
    }
  }
  return false;
}

self.addEventListener("install", (e) => {
  if (!self.registration.active) return;   // a first visit: nothing to replace
  e.waitUntil(appLamaTanpaTanya().then((lama) => { if (lama) return self.skipWaiting(); }).catch(() => {}));
});

self.__posPulih = { PENANDA, appLamaTanpaTanya };   // (tests)
