// End-to-end: the built cashier PWA (web/, `vite build --mode emu`, the Firebase adapter) in Chromium
// (Playwright) against the SQL Connect + Auth emulators on local PostgreSQL (spec 0.1 cashier core, 7.1,
// 7.2, 8.2, 10.4). A test cashier signs in -> opens the drawer -> searches and sells a cash nota on the CV
// (a PKP store: the print view shows the PPN block, checked against the saved row) -> sees it in Riwayat
// -> reprints it from the nota detail -> closes the drawer with the closing summary. Invented data only
// (the seeded world of db/tests/isi-uji.ts). posdb keeps its rows between runs: a session left open is
// closed first, and nothing counts rows of the whole store.
// [rev 3.8] Then the owner signs in, enters a purchase with PPN from a PKP supplier (4.6), sees the stock and
// the debt, pays the supplier from the bank (4.8) and the debt is cleared.
// [Builder decision] Playwright is the global install (NODE_PATH, PLAYWRIGHT_BROWSERS_PATH), as for
// web/e2e/asap.mjs; it is not a repo dependency.
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { httpsCallable } from "firebase/functions";
import { BRG, CV, KASIR, PEMILIK, SENIOR } from "../../db/tests/isi-uji.ts";
import { isiStok } from "../../db/tests/jual-bantu.ts";
import { klienPosdb, masuk, mutasi, pastikanAkun, pastikanDunia } from "./bantu.ts";

const AKAR = path.resolve(import.meta.dirname, "..", "..");
const WEB = path.join(AKAR, "web");
const VITE = path.join(AKAR, "node_modules", "vite", "bin", "vite.js");
const PORT = 4183;
const URL = `http://127.0.0.1:${PORT}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Apa = any;
const pw = createRequire(import.meta.url)("playwright") as { chromium: { launch: () => Promise<Apa> } };

let k: pg.Client;
let server: ChildProcess | undefined;
let browser: Apa;
let page: Apa;
const galatHalaman: string[] = [];
/** "1.234.567": the thousands dots of the printed amounts */
const titik = (x: string | number) => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Closes the CV drawer left open by an earlier test or run (route A as the owner, counted = expected). */
async function tutupLaciTerbuka(): Promise<void> {
  const s = await k.query(`SELECT s.id, s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u
      WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS seharusnya
    FROM sesi_kas s WHERE s.toko_id = $1 AND s.toko_terbuka IS NOT NULL`, [CV]);
  if (!s.rows[0]) return;
  const p = await masuk(PEMILIK);
  try {
    const d = await mutasi<{ hasil: { jawaban: { ok: boolean } } }>(p.dc, "AksiLangsung", {
      aksi: "tutup_sesi_kas", toko: CV, kunci: randomUUID(),
      muatan: { versi: 1, sesi_kas_id: s.rows[0].id, uang_dihitung: Number(s.rows[0].seharusnya) },
    });
    expect(d.hasil.jawaban.ok).toBe(true);
  } finally {
    await p.tutup();
  }
}

async function tungguServer(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(URL)).ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("vite preview did not start");
}

beforeAll(async () => {
  k = await klienPosdb();
  await pastikanDunia(k);
  await pastikanAkun();
  await tutupLaciTerbuka();
  const b = spawnSync(process.execPath, [VITE, "build", "--mode", "emu"], { cwd: WEB, encoding: "utf8" });
  if (b.status !== 0) throw new Error(`vite build --mode emu failed:\n${b.stdout}${b.stderr}`);
  server = spawn(process.execPath, [VITE, "preview", "--mode", "emu", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"],
    { cwd: WEB, stdio: "ignore" });
  await tungguServer();
  browser = await pw.chromium.launch();
  page = await browser.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (e: Error) => galatHalaman.push(String(e)));
}, 120_000);

afterAll(async () => {
  await browser?.close();
  server?.kill();
  await k?.end();
});

describe("the cashier PWA against the emulators", () => {
  let nomor = "";

  it("a test cashier signs in", async () => {
    await page.goto(URL);
    await page.getByLabel("Email").fill(`${KASIR}@uji.invalid`);
    await page.getByLabel("Sandi").fill("sandi-uji-rahasia");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await page.getByRole("link", { name: "Kasir" }).waitFor();
  });

  it("opens the drawer (buka_sesi_kas on route B)", async () => {
    await page.getByRole("link", { name: "Kas harian" }).click();
    await page.getByLabel("Modal awal (uang di laci)").fill("300000");
    await page.getByRole("button", { name: "Buka laci" }).click();
    await expect.poll(() => page.getByTestId("uang-seharusnya").textContent()).toMatch(/300\.000/);
    const s = await k.query("SELECT dibuka_oleh, modal_awal FROM sesi_kas WHERE toko_terbuka = $1", [CV]);
    expect(s.rows[0]).toEqual({ dibuka_oleh: KASIR, modal_awal: "300000" });
  });

  it("searches, sells for cash, and the print view shows the CV's PPN block (PKP store)", async () => {
    await page.getByRole("link", { name: "Kasir" }).click();
    const cari = page.getByRole("textbox", { name: "Cari barang" });
    await cari.fill("triplek uji");
    await page.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
    await cari.press("Enter");
    await page.getByTestId("baris-keranjang").first().waitFor();
    await page.getByLabel("Uang diterima").fill("1000000");
    await page.getByRole("button", { name: /Proses/ }).click();
    await page.getByTestId("kertas-nota").first().waitFor();
    nomor = String(await page.getByTestId("nomor-nota").textContent()).trim();
    expect(nomor).toMatch(/^CV-\d{6}-\d{3}$/);

    const n = await k.query(`SELECT n.toko_id, n.kasir_uid, n.pkp, n.total, n.dpp_nilai_lain, n.ppn,
        (SELECT p.metode FROM pembayaran p WHERE p.nota_id = n.id) AS metode
      FROM nota n WHERE n.nomor = $1`, [nomor]);
    expect(n.rows).toHaveLength(1);
    const r = n.rows[0];
    expect(r).toMatchObject({ toko_id: CV, kasir_uid: KASIR, pkp: true, metode: "tunai" });
    expect(Number(r.ppn)).toBeGreaterThan(0);
    const kertas = String(await page.getByTestId("kertas-nota").first().textContent());
    expect(kertas).toContain(nomor);
    expect(kertas).toContain("Harga sudah termasuk PPN");
    // [rev 3.6] kontrak's layout (1.6): label and amount in two cells
    expect(kertas).toContain(`PPN${titik(r.ppn)}`);
    expect(kertas).toContain(`DPP nilai lain${titik(r.dpp_nilai_lain)}`);
    expect(kertas).toContain(titik(r.total));
  });

  it("sees the nota in Riwayat, and its detail reprints the same nota", async () => {
    await page.getByRole("button", { name: "Kembali" }).click();
    await page.getByRole("link", { name: "Riwayat" }).click();
    const sel = page.getByRole("table", { name: "Daftar nota" }).getByText(nomor);
    await sel.waitFor();
    await sel.click();
    const detail = page.getByRole("dialog", { name: "Detail nota" });
    await detail.getByRole("button", { name: "Cetak ulang" }).click();
    await page.getByTestId("kertas-nota").first().waitFor();
    expect(String(await page.getByTestId("nomor-nota").textContent()).trim()).toBe(nomor);
    expect(String(await page.getByTestId("kertas-nota").first().textContent())).toContain("Harga sudah termasuk PPN");
  });

  it("[rev 3.7] a discount above the free limit is approved at the counter with the senior's PIN (pinPos), then saved", async () => {
    // the senior sets an invented PIN through pinPos 'atur' (simpan_pin keeps only the server's hash)
    const sen = await masuk(SENIOR);
    try {
      const atur = await httpsCallable<Record<string, unknown>, { ok: boolean; kode: string }>(sen.fungsi, "pinPos")(
        { metode: "atur", toko: CV, kunci: randomUUID(), pin: "482913" });
      expect(atur.data.ok, atur.data.kode).toBe(true);
    } finally {
      await sen.tutup();
    }
    await page.getByRole("button", { name: "Kembali" }).click();
    await page.getByRole("link", { name: "Kasir" }).click();
    const cari = page.getByRole("textbox", { name: "Cari barang" });
    await cari.fill("triplek uji");
    await page.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
    await cari.press("Enter");
    await page.getByTestId("baris-keranjang").first().waitFor();
    // 20.000 off 120.000 is above 10 % (batas_diskon_bebas_persen): the save waits for an approval
    await page.getByLabel("Diskon nota").fill("20000");
    await page.getByRole("button", { name: "Diskon: perlu persetujuan" }).click();
    const d = page.getByRole("dialog", { name: "Persetujuan" });
    await d.getByLabel("Alasan").fill("Pelanggan lama");
    await d.getByRole("button", { name: "Minta persetujuan" }).click();
    await d.getByRole("combobox", { name: "Penyetuju" }).selectOption(SENIOR);
    // a wrong PIN first: refused at the counter, nothing decided
    await d.getByLabel("PIN penyetuju").fill("111111");
    await d.getByRole("button", { name: "Setujui", exact: true }).click();
    await d.getByText("PIN salah").waitFor();
    await d.getByLabel("PIN penyetuju").fill("482913");
    await d.getByRole("button", { name: "Setujui", exact: true }).click();
    await page.getByText("Diskon disetujui").waitFor();
    await page.getByLabel("Uang diterima").fill("200000");
    await page.getByRole("button", { name: /Proses/ }).click();
    await page.getByTestId("kertas-nota").first().waitFor();
    const nomorDiskon = String(await page.getByTestId("nomor-nota").textContent()).trim();
    const n = await k.query(`SELECT n.diskon, n.total, p.keputusan, p.diputuskan_oleh, p.cara,
        (SELECT count(*)::int FROM permintaan_persetujuan d WHERE d.kunci_pakai = n.diskon_persetujuan_id) AS dipakai
      FROM nota n JOIN permintaan_persetujuan p ON p.kunci_putusan = n.diskon_persetujuan_id WHERE n.nomor = $1`, [nomorDiskon]);
    expect(n.rows[0]).toMatchObject({ diskon: "20000", total: "100000", keputusan: "disetujui", diputuskan_oleh: SENIOR, cara: "pin_di_kasir", dipakai: 1 });
  });

  it("closes the drawer with the counted cash and prints the closing summary", async () => {
    await page.getByRole("button", { name: "Kembali" }).click();
    await page.getByRole("link", { name: "Kas harian" }).click();
    const s = await k.query(`SELECT s.id, s.modal_awal + coalesce((SELECT sum(u.jumlah) FROM mutasi_uang u
        WHERE u.sesi_kas_id = s.id AND u.tempat = 'laci'), 0) AS seharusnya FROM sesi_kas s WHERE s.toko_terbuka = $1`, [CV]);
    const seharusnya = Number(s.rows[0].seharusnya);
    await expect.poll(() => page.getByTestId("uang-seharusnya").textContent()).toContain(titik(seharusnya));
    await page.getByRole("button", { name: "Tutup laci" }).click();
    await page.getByLabel("Uang dihitung di laci").fill(String(seharusnya));
    await page.getByRole("button", { name: "Simpan" }).click();
    await page.getByTestId("kertas-ringkasan").first().waitFor();
    const t = await k.query("SELECT toko_terbuka, ditutup_oleh, uang_dihitung, selisih FROM sesi_kas WHERE id = $1", [s.rows[0].id]);
    expect(t.rows[0]).toEqual({ toko_terbuka: null, ditutup_oleh: KASIR, uang_dihitung: String(seharusnya), selisih: "0" });
    expect(galatHalaman).toEqual([]);
  });
});

describe("[rev 3.8] the owner's purchase and supplier payment in the PWA", () => {
  const TAG = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const nama = `PT Emu Laminasi ${TAG}`;
  const nomorNota = `EMU-WEB-${TAG}`;
  let supplier = "";
  let pembelian = "";
  let total = 0;
  /** waits for a locator; on a timeout the page's visible text goes into the error, for the log */
  const tunggu = (l: Apa) => l.waitFor().catch(async (e: Error) => {
    throw new Error(`${e.message}\n# ${String(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 2000)}`);
  });
  const stokTrip = async () => Number((await k.query("SELECT coalesce(sum(qty), 0)::numeric AS q FROM mutasi_stok WHERE toko_id = $1 AND barang_id = $2", [CV, BRG.trip])).rows[0].q);

  beforeAll(async () => {
    // the CV has started (4.6 step 4a): its opening stock, once on posdb
    if ((await k.query("SELECT 1 FROM batch_saldo_awal WHERE toko_id = $1 AND jenis = 'stok'", [CV])).rowCount === 0) {
      await isiStok(k, CV, BRG.trip, "10", 150_000);
    }
    const p = await masuk(PEMILIK);
    try {
      const d = await mutasi<{ hasil: { jawaban: { ok: boolean; data: { supplier: { id: string } } } } }>(p.dc, "AksiLangsung", {
        aksi: "simpan_supplier", toko: CV, kunci: randomUUID(),
        muatan: { versi: 1, supplier: { id: null, nama, npwp: "0123456789012340", pkp: true, harga_termasuk_ppn: false, tempo_hari: 30 } },
      });
      expect(d.hasil.jawaban.ok, JSON.stringify(d.hasil.jawaban)).toBe(true);
      supplier = d.hasil.jawaban.data.supplier.id;
    } finally {
      await p.tutup();
    }
  }, 60_000);

  it("the owner signs in and enters a purchase with PPN; the stock rises", async () => {
    const sebelum = await stokTrip();
    await page.getByRole("button", { name: "Keluar" }).click();
    await page.getByLabel("Email").fill(`${PEMILIK}@uji.invalid`);
    await page.getByLabel("Sandi").fill("sandi-uji-rahasia");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    // the sidebar groups its links; PEMBELIAN is closed until opened once
    const grupBeli = page.getByRole("button", { name: "PEMBELIAN", exact: true });
    if ((await grupBeli.getAttribute("aria-expanded")) !== "true") await grupBeli.click();
    await page.getByRole("link", { name: "Pembelian", exact: true }).click();
    await page.getByRole("button", { name: "Pembelian baru" }).click();
    await page.getByRole("combobox", { name: "Supplier" }).selectOption({ label: nama });
    await page.getByLabel("Nomor nota").fill(nomorNota);
    await page.getByLabel("Cari barang").fill("UJI-TRP9");
    const pilihan = page.getByRole("list", { name: "Pilihan barang" }).getByRole("button", { name: /^UJI-TRP9 · .* · lembar$/ });
    await tunggu(pilihan);
    await pilihan.click();
    await page.getByLabel("Qty baris 1").fill("3");
    await page.getByLabel("Harga baris 1").fill("100000");
    const tampil = String(await page.getByTestId("total-pembelian").textContent()).trim();
    await page.getByRole("button", { name: /Simpan pembelian/ }).click();
    await tunggu(page.getByText(`Pembelian ${nomorNota} disimpan`, { exact: false }));

    const r = await k.query(`SELECT id, toko_id, supplier_id, dibuat_oleh, harga_jual, ppn, total, ppn_dapat_dikreditkan, supplier_pkp
      FROM pembelian WHERE nomor_nota = $1`, [nomorNota]);
    expect(r.rows).toHaveLength(1);
    const b = r.rows[0];
    expect(b).toMatchObject({ toko_id: CV, supplier_id: supplier, dibuat_oleh: PEMILIK, harga_jual: "300000", ppn_dapat_dikreditkan: true, supplier_pkp: true });
    // 300.000 excluding PPN: DPP nilai lain 11/12 = 275.000, PPN 12 % = 33.000
    expect(Number(b.ppn)).toBe(33_000);
    total = Number(b.total);
    expect(total).toBe(333_000);
    expect(tampil).toBe(`Rp ${titik(total)}`);
    pembelian = b.id;
    expect(await stokTrip()).toBe(sebelum + 3);
  });

  it("the debt shows on Utang supplier; the owner pays it from the bank and it is cleared", async () => {
    expect(Number((await k.query("SELECT _sisa_utang($1::uuid, NULL)::bigint AS s", [pembelian])).rows[0].s)).toBe(total);
    await page.getByRole("link", { name: "Utang supplier" }).click();
    await expect.poll(() => page.getByTestId(`utang-${nama}`).textContent()).toBe(`Rp ${titik(total)}`);
    await page.getByRole("button", { name: `Buka ${nama}` }).click();
    await page.getByRole("button", { name: "Isi semua sisa" }).click();
    await page.getByLabel("Referensi pembayaran").fill(`TRF-${TAG}`);
    await page.getByRole("button", { name: `Bayar Rp ${titik(total)}` }).click();
    await tunggu(page.getByText("1 tagihan lunas", { exact: false }));
    expect(Number((await k.query("SELECT _sisa_utang($1::uuid, NULL)::bigint AS s", [pembelian])).rows[0].s)).toBe(0);
    const ps = await k.query("SELECT toko_id, tempat, jumlah, referensi, dibuat_oleh FROM pembayaran_supplier WHERE supplier_id = $1", [supplier]);
    expect(ps.rows).toEqual([{ toko_id: CV, tempat: "rekening", jumlah: String(total), referensi: `TRF-${TAG}`, dibuat_oleh: PEMILIK }]);
    await expect.poll(() => page.getByTestId(`utang-${nama}`).count()).toBe(0);
    expect(galatHalaman).toEqual([]);
  });
});
