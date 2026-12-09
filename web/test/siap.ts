// Vitest setup for the web project (jsdom): clean the DOM and the browser storages after every test.
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { pengaturanKirim } from "../src/komponen/kirim.ts";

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
