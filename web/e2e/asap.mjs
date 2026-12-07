// Playwright smoke test of the built app with the fake adapter (dist-palsu/, `vite build --mode palsu`):
// sign in -> open the drawer -> search -> sell for cash -> print view -> Riwayat. Invented data only.
// Run with `npm run uji:web` (builds first). Chromium comes from the global Playwright install.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 4179;
const URL = `http://127.0.0.1:${PORT}`;

const server = spawn(process.execPath, [join(web, "..", "node_modules", "vite", "bin", "vite.js"), "preview", "--mode", "palsu", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"], {
  cwd: web, stdio: ["ignore", "pipe", "pipe"],
});
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));

async function tunggu() {
  for (let i = 0; i < 100; i++) {
    try {
      const r = await fetch(URL);
      if (r.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`preview did not start:\n${log}`);
}

let langkah = 0;
const ok = (teks) => console.log(`ok ${++langkah} - ${teks}`);

const browser = await (async () => { await tunggu(); return chromium.launch(); })();
let gagal = false;
try {
  const page = await browser.newPage();
  const galatHalaman = [];
  page.on("pageerror", (e) => galatHalaman.push(String(e)));
  await page.goto(URL);
  await page.getByLabel("Email").fill("kasir@contoh.test");
  await page.getByLabel("Sandi").fill("sandi123");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await page.getByRole("link", { name: "Kasir" }).waitFor();
  ok("sign in");

  await page.getByRole("link", { name: "Kas harian" }).click();
  await page.getByLabel("Modal awal (uang di laci)").fill("500000");
  await page.getByRole("button", { name: "Buka laci" }).click();
  await page.getByTestId("uang-seharusnya").waitFor();
  ok("open the drawer");

  await page.getByRole("link", { name: "Kasir" }).click();
  const cari = page.getByRole("textbox", { name: "Cari barang" });
  await cari.fill("hpl putih");
  await page.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
  await cari.press("Enter");
  await page.getByTestId("baris-keranjang").first().waitFor();
  ok("search and add to the cart");

  await page.getByLabel("Uang diterima").fill("200000");
  const kembali = await page.getByTestId("kembalian").textContent();
  if (!/15\.000/.test(kembali ?? "")) throw new Error(`kembalian ${kembali}`);
  await page.getByRole("button", { name: /Simpan/ }).click();
  await page.getByTestId("kertas-nota").first().waitFor();
  const nomor = (await page.getByTestId("nomor-nota").textContent())?.trim();
  const kertas = await page.getByTestId("kertas-nota").first().textContent();
  if (!nomor || !kertas?.includes(nomor) || !kertas.includes("Harga sudah termasuk PPN")) throw new Error(`nota ${nomor}: ${kertas}`);
  ok(`sell for cash, print view shows ${nomor}`);

  await page.getByRole("button", { name: "Kembali" }).click();
  await page.getByRole("link", { name: "Riwayat" }).click();
  await page.getByRole("table", { name: "Daftar nota" }).getByText(nomor).waitFor();
  ok("Riwayat lists the nota");
  if (galatHalaman.length) throw new Error(`page errors: ${galatHalaman.join("; ")}`);
} catch (e) {
  gagal = true;
  console.error(`not ok ${++langkah} -`, e);
} finally {
  await browser.close();
  server.kill();
}
console.log(gagal ? "# smoke test FAILED" : `# smoke test passed (${langkah} steps)`);
process.exit(gagal ? 1 : 0);
