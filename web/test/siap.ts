// Vitest setup for the web project (jsdom): clean the DOM and the browser storages after every test.
// The first import: it puts the test clock in place, before the app modules below are loaded.
import { pasangJamUji } from "./jam-uji.ts";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { pengaturanKirim } from "../src/komponen/kirim.ts";

// the screens' clock starts on one fixed moment in every test file (jam-uji.ts says why and which); a test that put
// the machine's clock back gets the test clock again before the next test
beforeEach(pasangJamUji);

// findBy and waitFor give a slow machine 5 s, not 1 s: on a loaded build runner a save can take longer than a second,
// and the wait then fails a test whose screen was right (a passing wait is no slower)
configure({ asyncUtilTimeout: 5000 });

// resends wait a few ms in tests instead of 1/2/4 s
pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };

// the sidebar groups all open, so the many tests that click a menu link find it (menu-grup.test.tsx clears this)
beforeEach(() => {
  localStorage.setItem("pos:menu:grup", JSON.stringify({ penjualan: true, keuangan: true, pembelian: true, barang: true, pengaturan: true }));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});
