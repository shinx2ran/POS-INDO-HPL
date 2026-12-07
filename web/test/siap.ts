// Vitest setup for the web project (jsdom): clean the DOM and the browser storages after every test.
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { pengaturanKirim } from "../src/komponen/kirim.ts";

// resends wait a few ms in tests instead of 1/2/4 s
pengaturanKirim.opsi = { jeda: [1, 1, 1], acak: () => 0 };

afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});
