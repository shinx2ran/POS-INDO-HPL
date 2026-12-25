// Playwright smoke test of the built app with the fake adapter (dist-palsu/, `vite build --mode palsu`):
// sign in -> open the drawer -> search -> sell for cash -> print view -> Riwayat -> [rev 3.7] Koreksi of that
// nota (senior PIN at the counter, NOTA PENGGANTI) -> a faktur tempo sale (NOTA (FAKTUR PAJAK)) -> Bayar tempo
// (KWITANSI) -> Daftar cetak (a tablet's kwitansi request, printed through kontrak's mapper) -> Pelanggan (add one, see it listed) -> Ditahan
// (Tahan, Lanjutkan) -> Persetujuan (a waiting request decided with a PIN) -> [rev 3.8] the owner's purchase with
// PPN -> Utang supplier paid off -> [8.4] Laporan > Penjualan (table, Excel) -> [4.9] Stok opname (start, link, count from the phone page, approve) -> the count-link phone page at /hitung#k=... without a sign-in. Invented data only.
// Run with `npm run uji:web` (builds first). Chromium comes from the global Playwright install.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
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

/** Opens a sidebar group (a button with aria-expanded) unless it is open already. */
const bukaGrup = async (page, nama) => {
  const g = page.getByRole("button", { name: nama, exact: true });
  if ((await g.getAttribute("aria-expanded")) !== "true") await g.click();
};

let langkah = 0;
const ok = (teks) => console.log(`ok ${++langkah} - ${teks}`);
/** The built worker file: the "new version" steps change it on disk and put it back. */
const berkasSw = join(web, "dist-palsu", "sw.js");
const swAsli = readFileSync(berkasSw, "utf8");
// The built main bundle (the one index.html names) carries the mark public/sw-pulih.js looks for. A build without it would be taken
// over by the next version under a page in use (decision 315).
{
  const src = /<script[^>]+src="([^"]+\.js)"/.exec(readFileSync(join(web, "dist-palsu", "index.html"), "utf8"))?.[1];
  if (!src || !readFileSync(join(web, "dist-palsu", src), "utf8").includes("pos-pembaruan-tanya")) throw new Error(`the main bundle ${src ?? "(none in index.html)"} lacks the mark "pos-pembaruan-tanya" (main.tsx, public/sw-pulih.js)`);
}

const browser = await (async () => { await tunggu(); return chromium.launch(); })();
let gagal = false;
let page;
try {
  page = await browser.newPage();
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
  await page.getByRole("button", { name: /Proses/ }).click();
  await page.getByTestId("kertas-nota").first().waitFor();
  const nomor = (await page.getByTestId("nomor-nota").textContent())?.trim();
  const kertas = await page.getByTestId("kertas-nota").first().textContent();
  if (!nomor || !kertas?.includes(nomor) || !kertas.includes("Harga sudah termasuk PPN")) throw new Error(`nota ${nomor}: ${kertas}`);
  ok(`sell for cash, print view shows ${nomor}`);

  await page.getByRole("button", { name: "Kembali" }).click();
  await page.getByRole("link", { name: "Riwayat" }).click();
  await page.getByRole("table", { name: "Daftar nota" }).getByText(nomor).waitFor();
  ok("Riwayat lists the nota");

  // the quick Kasir: the real Kasir over Riwayat; closing keeps the cart (badge), the page under it is not touched
  await page.getByRole("button", { name: "Buka Kasir cepat" }).click();
  const cepat = page.getByRole("dialog", { name: "Kasir cepat" });
  await cepat.waitFor();
  const cariCepat = cepat.getByRole("textbox", { name: "Cari barang" });
  if (!(await cariCepat.evaluate((e) => e === document.activeElement))) throw new Error("the quick Kasir did not focus the item search");
  await cariCepat.fill("hpl putih");
  await cepat.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
  await cariCepat.press("Enter");
  await cepat.getByTestId("baris-keranjang").first().waitFor();
  await cepat.getByRole("button", { name: "Tutup" }).click();
  await cepat.waitFor({ state: "hidden" });
  if ((await page.getByTestId("lencana-kasir-cepat").textContent())?.trim() !== "1") throw new Error("the badge does not show 1 line");
  await page.getByRole("table", { name: "Daftar nota" }).getByText(nomor).waitFor();
  await page.getByRole("button", { name: "Buka Kasir cepat" }).click();
  await cepat.waitFor();
  if ((await cepat.getByTestId("baris-keranjang").count()) !== 1) throw new Error("the cart did not survive closing the quick Kasir");
  // the cart is unfinished: Koreksi nota is refused on this page (nothing is sent to Kasir), and "Buka Kasir" opens the panel
  await cepat.getByRole("button", { name: "Tutup" }).click();
  await cepat.waitFor({ state: "hidden" });
  await page.getByRole("table", { name: "Daftar nota" }).getByText(nomor).click();
  const detailTolak = page.getByRole("dialog", { name: "Detail nota" });
  await detailTolak.getByRole("button", { name: "Koreksi nota" }).click();
  await detailTolak.getByText("Kasir masih berisi pekerjaan yang belum selesai. Proses, tahan, atau kosongkan dulu.").waitFor();
  if (await page.getByRole("region", { name: "Koreksi nota" }).count()) throw new Error("a Koreksi was loaded into an unfinished Kasir");
  await detailTolak.getByRole("button", { name: "Buka Kasir" }).click();
  await cepat.waitFor();
  if ((await cepat.getByTestId("baris-keranjang").count()) !== 1) throw new Error("the refused Koreksi changed the cart");
  await cepat.getByRole("button", { name: "Kosongkan" }).click();
  await cepat.getByRole("button", { name: "Tutup" }).click();
  await cepat.waitFor({ state: "hidden" });
  await detailTolak.getByRole("button", { name: "Tutup" }).click();
  ok("quick Kasir: opens over Riwayat, keeps its cart when closed; a Koreksi is refused while it holds work");

  /** The approver's name and PIN at the counter (the fake's invented senior). */
  const pinSenior = async (wadah) => {
    await wadah.getByRole("combobox", { name: "Penyetuju" }).selectOption("uid-senior-1");
    await wadah.getByLabel("PIN penyetuju").fill("111111");
    await wadah.getByRole("button", { name: "Setujui", exact: true }).click();
  };
  const judul = async (id, harus) => {
    const t = (await page.getByTestId(id).first().textContent())?.trim();
    if (t !== harus) throw new Error(`${id}: ${t} (expected ${harus})`);
  };

  // [rev 3.7] Koreksi from Riwayat: one more sheet, the senior approves at the counter, NOTA PENGGANTI <old>-K
  await page.getByRole("table", { name: "Daftar nota" }).getByText(nomor).click();
  await page.getByRole("dialog", { name: "Detail nota" }).getByRole("button", { name: "Koreksi nota" }).click();
  await page.getByRole("region", { name: "Koreksi nota" }).waitFor();
  await page.getByTestId("baris-keranjang").first().waitFor();
  await page.getByLabel("Qty baris 1").fill("2");
  await page.getByLabel("Qty baris 1").press("Enter");
  await page.getByTestId("selisih-koreksi").getByText(/Kurang bayar/).waitFor();
  await page.getByLabel("Alasan koreksi").fill("salah qty");
  await page.getByRole("button", { name: /Proses koreksi/ }).click();
  const dk = page.getByRole("dialog", { name: "Persetujuan" });
  await dk.getByRole("button", { name: "Minta persetujuan" }).click();
  await pinSenior(dk);
  await page.getByTestId("kertas-nota").first().waitFor();
  await judul("judul-nota", "NOTA PENGGANTI");
  await judul("nomor-nota", `${nomor}-K`);
  ok(`Koreksi prints NOTA PENGGANTI ${nomor}-K`);

  // a faktur customer on tempo: the print says NOTA (FAKTUR PAJAK)
  await page.getByRole("button", { name: "Kembali" }).click();
  await page.getByRole("link", { name: "Kasir" }).click();
  await cari.fill("hpl putih");
  await page.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
  await cari.press("Enter");
  await page.getByTestId("baris-keranjang").first().waitFor();
  await page.getByRole("button", { name: "Ganti" }).click();
  await page.getByLabel("Cari pelanggan").fill("Interior");
  await page.getByRole("button", { name: /CV Contoh Interior/ }).click();
  const faktur = page.getByRole("checkbox", { name: "Faktur pajak" });
  if (!(await faktur.isChecked())) await faktur.check();
  await page.getByRole("button", { name: "Tempo", exact: true }).click();
  await page.getByRole("button", { name: /Proses/ }).click();
  await page.getByTestId("kertas-nota").first().waitFor();
  await judul("judul-nota", "NOTA (FAKTUR PAJAK)");
  const nomorTempo = (await page.getByTestId("nomor-nota").textContent())?.trim();
  ok(`a faktur tempo sale prints NOTA (FAKTUR PAJAK) ${nomorTempo}`);

  // Bayar tempo: the whole bill in cash, the answer's kwitansi printed
  await page.getByRole("button", { name: "Kembali" }).click();
  await page.getByRole("link", { name: "Bayar tempo" }).click();
  await page.getByLabel("Cari pelanggan").fill("Interior");
  await page.getByRole("button", { name: /CV Contoh Interior/ }).click();
  await page.getByRole("list", { name: "Tagihan" }).getByRole("button", { name: new RegExp(nomorTempo) }).click();
  await page.getByRole("button", { name: "Bayar", exact: true }).click();
  await page.getByTestId("kertas-kwitansi").first().waitFor();
  await judul("judul-kwitansi", "KWITANSI");
  if (!(await page.getByTestId("kertas-kwitansi").first().textContent())?.includes(nomorTempo)) throw new Error("kwitansi without the nota number");
  ok("Bayar tempo prints the KWITANSI");

  // Daftar cetak: a tablet asks the PC to print that kwitansi again (the fake's own minta_cetak), the PC prints it
  await page.evaluate(async () => {
    const a = window.__palsu;
    const p = a.pelunasan.at(-1);
    const j = await a.aksiSekali("minta_cetak", p.tokoId, crypto.randomUUID(), { versi: 1, jenis_dokumen: "kwitansi", pembayaran_id: p.id, salinan: 1, perangkat: "Tablet gudang" });
    if (!j.ok) throw new Error(j.kode);
  });
  await page.getByRole("button", { name: "Kembali" }).click();
  await page.getByRole("link", { name: "Daftar cetak" }).click();
  await page.getByText(/Tablet gudang/).waitFor();
  await page.getByRole("button", { name: "Cetak", exact: true }).click();
  await page.getByTestId("kertas-kwitansi").first().waitFor();
  await judul("judul-kwitansi", "KWITANSI");
  await page.getByRole("button", { name: "Sudah tercetak" }).click();
  await page.getByText("Daftar cetak kosong").waitFor();
  ok("Daftar cetak prints a tablet's kwitansi and marks it done");

  // Pelanggan: the cashier adds a customer (simpan_pelanggan) and sees it listed
  await page.getByRole("link", { name: "Pelanggan" }).click();
  await page.getByTestId("pelanggan-P-001").waitFor();
  await page.getByRole("button", { name: "Tambah pelanggan" }).click();
  await page.getByLabel("Kode pelanggan").fill("UJI-1");
  await page.getByLabel("Nama pelanggan").fill("Bu Uji Satu");
  await page.getByLabel("Telepon").fill("0811-1111");
  await page.getByRole("button", { name: "Simpan pelanggan" }).click();
  await page.getByText("Pelanggan UJI-1 disimpan").waitFor();
  const barisUji = await page.getByTestId("pelanggan-UJI-1").textContent();
  if (!/Bu Uji Satu/.test(barisUji ?? "") || !/0811-1111/.test(barisUji ?? "")) throw new Error(`pelanggan row ${barisUji}`);
  await page.getByRole("dialog", { name: "Form pelanggan" }).getByRole("button", { name: "Tutup" }).click();
  ok("Pelanggan: a customer added by the cashier and listed");

  // Ditahan: a cart held under a name, then continued on the Kasir screen
  await page.getByRole("link", { name: "Kasir" }).click();
  await cari.fill("hpl putih");
  await page.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
  await cari.press("Enter");
  await page.getByTestId("baris-keranjang").first().waitFor();
  await page.getByRole("button", { name: "Tahan", exact: true }).click();
  const kotakNama = page.getByRole("dialog", { name: "Nama nota ditahan" }).getByRole("textbox");
  await kotakNama.fill("Pak Uji Tahan");
  await kotakNama.press("Enter");
  await page.getByRole("link", { name: "Ditahan" }).click();
  await page.getByText("Pak Uji Tahan", { exact: true }).waitFor();   // exact: the Kasir kept underneath (hidden) says "Nota ditahan: Pak Uji Tahan"
  await page.getByRole("button", { name: "Lanjutkan" }).click();
  await page.getByTestId("baris-keranjang").first().waitFor();
  ok("Ditahan: held and continued");

  // Lanjutkan uses the held cart up before it reaches Kasir: while that request is on its way Kasir is reserved (inert), so nothing
  // can be added to it by hand, and the cart then lands in an empty Kasir
  await page.getByRole("link", { name: "Kasir" }).click();
  await page.getByRole("button", { name: "Kosongkan" }).click();
  await cari.fill("hpl putih");
  await page.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
  await cari.press("Enter");
  await page.getByTestId("baris-keranjang").first().waitFor();
  await page.getByRole("button", { name: "Tahan", exact: true }).click();
  const kotakNama2 = page.getByRole("dialog", { name: "Nama nota ditahan" }).getByRole("textbox");
  await kotakNama2.fill("Pak Uji Dua");
  await kotakNama2.press("Enter");
  await page.getByRole("link", { name: "Ditahan" }).click();
  await page.getByText("Pak Uji Dua", { exact: true }).waitFor();
  await page.evaluate(() => {
    const a = window.__palsu;
    const asli = a.aksiSekali.bind(a);
    const tahanan = new Promise((r) => { window.__lepasLanjutkan = r; });
    a.aksiSekali = async (...x) => { if (x[0] === "lanjutkan_nota_ditahan") await tahanan; return asli(...x); };
  });
  await page.getByRole("button", { name: "Lanjutkan" }).click();
  await page.getByRole("link", { name: "Kasir" }).click();
  let bisaDiisi = true;
  try { await cari.click({ timeout: 1500 }); } catch { bisaDiisi = false; }   // an inert box takes no pointer events
  if (bisaDiisi) throw new Error("Kasir took input while Lanjutkan was reserving it");
  await page.evaluate(() => window.__lepasLanjutkan());
  await page.getByTestId("baris-keranjang").first().waitFor();
  if ((await page.getByTestId("baris-keranjang").count()) !== 1) throw new Error("the held cart did not land in Kasir");
  ok("Lanjutkan reserves Kasir while its request runs; the held cart lands in an empty Kasir");

  // Persetujuan: a discount request left waiting, decided on the Persetujuan screen with the senior's PIN
  // The till stays reserved (inert) for one more render after the continued cart shows. A person cannot type into it
  // then; fill() does not notice, and its text went nowhere: the box stayed empty and the button below never came
  // (with the page slowed 8 times in 2 runs of 2, slowed 4 times in 1 of 2, at normal speed never). So the box is
  // tapped first, as a person does: the tap waits until the till takes input again.
  const kotakDiskon = page.getByLabel("Diskon nota");
  await kotakDiskon.click();
  await kotakDiskon.fill("50000");
  await page.getByRole("button", { name: "Diskon: perlu persetujuan" }).click();
  const dd = page.getByRole("dialog", { name: "Persetujuan" });
  await dd.getByLabel("Alasan").fill("Pelanggan lama");
  await dd.getByRole("button", { name: "Minta persetujuan" }).click();
  await dd.getByRole("button", { name: "Tutup" }).click();
  await page.getByRole("link", { name: "Persetujuan" }).click();
  const daftarP = page.getByRole("list", { name: "Permintaan persetujuan" });
  await daftarP.getByText("Diskon nota").waitFor();
  await daftarP.getByRole("button", { name: "Putuskan dengan PIN" }).click();
  await pinSenior(daftarP);
  await page.getByText("Tidak ada permintaan").waitFor();
  ok("Persetujuan: a waiting request decided with a PIN");

  // [rev 3.8] Pembelian: the owner enters a purchase with PPN, the debt shows on Utang supplier, a payment clears it
  await page.getByRole("button", { name: "Keluar" }).click();
  await page.getByLabel("Email").fill("pemilik@contoh.test");
  await page.getByLabel("Sandi").fill("sandi123");
  await page.getByRole("button", { name: "Masuk", exact: true }).click();
  await bukaGrup(page, "PEMBELIAN");
  await page.getByRole("link", { name: "Pembelian", exact: true }).click();
  await page.getByRole("button", { name: "Pembelian baru" }).click();
  await page.getByRole("combobox", { name: "Supplier" }).selectOption({ label: "PT Contoh Laminasi" });
  await page.getByLabel("Nomor nota").fill("INV-ASAP-1");
  await page.getByLabel("Cari barang").fill("HPL-0001");
  await page.getByRole("list", { name: "Pilihan barang" }).getByRole("button").first().click();
  await page.getByLabel("Qty baris 1").fill("10");
  await page.getByLabel("Harga baris 1").fill("150000");
  const totalBeli = (await page.getByTestId("total-pembelian").textContent())?.trim();
  if (totalBeli !== "Rp 1.665.000") throw new Error(`total pembelian ${totalBeli}`);
  await page.getByRole("button", { name: /Simpan pembelian/ }).click();
  await page.getByText("Pembelian INV-ASAP-1 disimpan", { exact: false }).waitFor();
  ok("Pembelian: a purchase with PPN saved (Rp 1.665.000)");

  await page.getByRole("link", { name: "Utang supplier" }).click();
  const utang = (await page.getByTestId("utang-PT Contoh Laminasi").textContent())?.trim();
  if (utang !== "Rp 1.665.000") throw new Error(`utang ${utang}`);
  await page.getByRole("button", { name: "Buka PT Contoh Laminasi" }).click();
  await page.getByRole("button", { name: "Isi semua sisa" }).click();
  await page.getByRole("button", { name: "Bayar Rp 1.665.000" }).click();
  await page.getByText("Tidak ada utang supplier").waitFor();
  ok("Utang supplier: the debt shown and paid off");

  // The import screens' file picker: a tap on the DRAWN "Pilih berkas" button must open the device's file chooser (the real
  // input lies invisible over it). A pointer click at the button's centre, as a finger or a mouse does, not a click on the input.
  // The browser reports the chooser to this script only while a "filechooser" listener is registered, and switching
  // that on takes it a moment. Asked for in the same breath as the tap, it sometimes came too late: the tap reached
  // the file input, nothing cancelled it, and no chooser was reported (11 of 22 tries of a script that did only
  // this, and this step in 3 runs of 5). So the listener is registered before the screen is opened (42 of 42 tries
  // of that script).
  const dengarPemilih = () => {};
  page.on("filechooser", dengarPemilih);
  await page.evaluate(() => { history.pushState({}, "", "/pelanggan/impor"); dispatchEvent(new PopStateEvent("popstate")); });
  const tombolBerkas = page.locator(".pilih-berkas-tombol").first();
  await tombolBerkas.waitFor();
  const kotak = await tombolBerkas.boundingBox();
  if (!kotak) throw new Error("the Pilih berkas button has no box");
  const [pemilih] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 5000 }),
    page.mouse.click(kotak.x + kotak.width / 2, kotak.y + kotak.height / 2),
  ]);
  page.off("filechooser", dengarPemilih);
  if (pemilih.isMultiple()) throw new Error("the file chooser takes several files");
  ok("Impor: a tap on the Pilih berkas button opens the file chooser");

  // [8.4] Laporan > Penjualan as the owner: the day's sale lines in a table, the owner's Margin tab, the Excel download
  await page.getByRole("link", { name: "Laporan", exact: true }).click();
  await page.getByRole("link", { name: "Penjualan", exact: true }).click();
  await page.getByRole("tab", { name: "Margin" }).waitFor();
  await page.getByRole("button", { name: "Muat", exact: true }).click();
  await page.getByRole("table", { name: "Laporan penjualan" }).getByText(nomor).first().waitFor();
  const [unduhan] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Unduh Excel" }).click()]);
  if (!/^laporan-penjualan_cv_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}\.xlsx$/.test(unduhan.suggestedFilename())) throw new Error(`excel file name ${unduhan.suggestedFilename()}`);
  ok("Laporan > Penjualan: the sale lines in a table and the Excel download");

  // [8.4, second half] Laporan > Pembelian (the purchase just entered, its PPN state) and > Opname (the approved count)
  // The reports this step walks through (Penjualan, where it comes from, then Pembelian and Opname) each have a
  // "Muat" button and "Dari"/"Sampai" boxes of their own, and the report asked for takes a moment to replace the one
  // on the screen: wait for it before touching them. Without the wait, one or both of the dates below went into the
  // report that was being left, and the new one kept its own (5 of 9 tries: 2 of 3 at normal speed, none of 3 with
  // the page slowed 6 times, 3 of 3 slowed 20 times). The count of 5 Dec 2026 was then found only while "the 1st of
  // this month up to today" happened to hold it, that is from 5 to 31 Dec 2026: with the browser's clock on 1 Feb
  // 2027 and on 1 Jan 2028 this step failed.
  await page.getByRole("navigation", { name: "Jenis laporan" }).getByRole("link", { name: "Pembelian", exact: true }).click();
  await page.getByRole("tablist", { name: "Tampilan pembelian" }).waitFor();
  await page.getByRole("button", { name: "Muat", exact: true }).click();
  await page.getByRole("table", { name: "Laporan pembelian" }).getByText("INV-ASAP-1").waitFor();
  await page.getByTestId("total-Total pembelian").waitFor();
  await page.getByRole("navigation", { name: "Jenis laporan" }).getByRole("link", { name: "Opname", exact: true }).click();
  await page.getByRole("tablist", { name: "Tampilan opname" }).waitFor();
  // the fake backend's approved count is dated 5 Dec 2026, whatever day the browser is on
  await page.getByLabel("Dari").fill("2026-12-01");
  await page.getByLabel("Sampai").fill("2026-12-31");
  const rentang = [await page.getByLabel("Dari").inputValue(), await page.getByLabel("Sampai").inputValue()].join(" .. ");
  if (rentang !== "2026-12-01 .. 2026-12-31") throw new Error(`the Opname report's dates are ${rentang}`);
  await page.getByRole("button", { name: "Muat", exact: true }).click();
  await page.getByRole("table", { name: "Laporan stok opname" }).getByText("Opname contoh gudang").waitFor();
  ok("Laporan > Pembelian and Opname: the rows and totals shown");

  // [4.9] Stok opname: the owner starts a count and makes a link; the counter's phone page (the same app, the fake keeps
  // its state in memory, so the link is opened by a client-side move to /hitung) sends a count; the area turns "Sudah
  // dihitung"; counting is closed and the count approved with the other area declared empty
  await bukaGrup(page, "BARANG & STOK");
  await page.getByRole("link", { name: "Stok opname" }).click();
  await page.getByRole("button", { name: "Mulai opname" }).click();
  await page.getByLabel("Judul opname").fill("Opname uji asap");
  await page.getByLabel("Daftar area").fill("Gudang\nToko");
  await page.getByRole("button", { name: "Mulai", exact: true }).click();
  await page.getByRole("heading", { name: "Opname uji asap" }).waitFor();
  const idOpname = page.url().split("/opname/")[1];
  await page.getByLabel("Nama penghitung").fill("Pak Uji");
  await page.getByLabel("Area Gudang", { exact: true }).check();
  await page.getByRole("button", { name: "Buat tautan" }).click();
  const tautanHitung = await page.getByLabel("Tautan Pak Uji", { exact: true }).inputValue();
  if (!/\/hitung#k=[A-Za-z0-9_-]{43}$/.test(tautanHitung)) throw new Error(`count link ${tautanHitung}`);
  const gerak = (jalan) => page.evaluate((j) => { history.pushState({}, "", j); dispatchEvent(new PopStateEvent("popstate")); }, jalan);
  await gerak(`/hitung${tautanHitung.slice(tautanHitung.indexOf("#"))}`);
  await page.getByLabel("Jumlah HPL Putih Doff 0,8mm").fill("4");
  await page.getByRole("button", { name: /Periksa dan kirim/ }).click();
  await page.getByRole("button", { name: /Kirim hitungan/ }).click();
  await page.getByRole("heading", { name: "Hitungan terkirim" }).waitFor();
  await gerak(`/opname/${idOpname}`);
  await page.getByText("Sudah dihitung", { exact: true }).first().waitFor();
  if ((await page.getByTestId("status-area-Toko").textContent())?.trim() !== "Belum dihitung") throw new Error("Toko should still be belum");
  // [4.9 kirim_hitung_pc] the owner counts Gudang again on the PC (replaces the phone count of that area), then comes back to the count
  await page.getByRole("link", { name: "Hitung di PC ini" }).click();
  // [rev 3.22] the sheet starts from the phone count of the area, whoever typed it, and the send says it replaces that count
  await page.getByText(/Isian diambil dari hitungan terakhir area ini \(oleh Pak Uji, /).waitFor();
  if ((await page.getByLabel("Jumlah HPL Putih Doff 0,8mm").inputValue()) !== "4") throw new Error("the PC sheet should start from the phone count (4)");
  await page.getByRole("button", { name: /^Gudang \(sudah dihitung\)$/ }).waitFor();
  await page.getByLabel("Jumlah HPL Putih Doff 0,8mm").fill("6");
  await page.getByRole("button", { name: "Kirim hitungan area ini" }).click();
  const dialogKirim = page.getByRole("dialog", { name: "Kirim hitungan area ini?" });
  await dialogKirim.getByText(/Area ini sudah dihitung oleh Pak Uji \(.+\)\. Kiriman baru menggantikan hitungan itu untuk area ini\./).waitFor();
  await dialogKirim.getByRole("button", { name: "Kirim", exact: true }).click();
  await page.getByText("Hitungan area Gudang terkirim (1 barang). Menunggu persetujuan pemilik.").waitFor();
  // the send states the count it replaces (berlaku_sebelum) and the database accepted it: no "counted by someone else" dialog came up
  if ((await page.getByRole("dialog", { name: "Area ini sudah dihitung orang lain" }).count()) !== 0) throw new Error("the PC send was refused as outdated");
  await page.getByRole("region", { name: "Kiriman hitungan" }).getByText("Diganti hitungan lain", { exact: true }).waitFor();   // the phone count is replaced by the PC call
  await gerak(`/opname/${idOpname}`);
  await page.getByText("Diketik di PC", { exact: true }).waitFor();
  ok("Hitung stok: a count typed on the PC, sent, shown to the owner as 'Diketik di PC'");
  await page.getByRole("button", { name: "Tutup penghitungan" }).click();
  await page.getByRole("dialog", { name: "Tutup penghitungan?" }).getByRole("button", { name: "Tutup penghitungan" }).click();
  await page.getByLabel("Area kosong Toko", { exact: true }).check();
  await page.getByRole("button", { name: "Setujui opname" }).click();
  await page.getByRole("dialog", { name: "Setujui opname?" }).getByRole("button", { name: "Setujui", exact: true }).click();
  await page.getByRole("region", { name: "Hasil persetujuan" }).waitFor();
  ok("Stok opname: a count started, a link made and sent from the phone page, Gudang counted, Toko declared empty, approved");

  // [real browser] the modal behaviour jsdom cannot prove (it does not enforce `inert`): real Tab, real mouse, a native-dialog watcher
  const asli = [];
  page.on("dialog", (d) => { asli.push(d.message()); void d.dismiss(); });
  const dalam = (sel) => page.evaluate((s) => !!document.activeElement?.closest(s), sel);

  // 1. Harga manual: focus stays inside, a click behind changes nothing, Escape returns focus to the price button
  await page.getByRole("link", { name: "Kasir", exact: true }).click();
  const cariK = page.getByLabel("Cari barang");
  await cariK.fill("hpl putih");
  await page.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
  await cariK.press("Enter");
  await page.getByTestId("baris-keranjang").first().waitFor();
  const hargaTombol = page.locator('button[title="Harga manual"]').first();
  const hargaAwal = (await hargaTombol.textContent())?.trim();
  await hargaTombol.click();
  const hm = page.getByRole("dialog", { name: "Harga manual" });
  await hm.waitFor();
  const kotakHm = hm.getByRole("textbox", { name: "Harga manual per satuan" });
  for (const tombol of ["Tab", "Shift+Tab"]) {
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(tombol);
      if (!(await dalam('[role="dialog"][aria-label="Harga manual"]'))) throw new Error(`${tombol} press ${i + 1} left the Harga manual dialog`);
    }
  }
  const baris = await page.getByTestId("baris-keranjang").count();
  await page.getByRole("button", { name: "Hapus baris 1" }).click({ force: true });
  if ((await page.getByTestId("baris-keranjang").count()) !== baris) throw new Error("a click behind the Harga manual dialog removed a cart line");
  await hm.waitFor();
  await page.keyboard.press("Escape");
  await hm.waitFor({ state: "hidden" });
  // (the focus is given back a moment after the dialog is gone: wait for it, then say where it went if it never came)
  await page.waitForFunction(() => document.activeElement?.getAttribute("title") === "Harga manual", null, { timeout: 3000 }).catch(async () => {
    throw new Error("focus did not return to the price button: " + await page.evaluate(() => { const a = document.activeElement; return a?.tagName + " " + (a?.getAttribute("title") ?? a?.getAttribute("aria-label") ?? ""); }));
  });
  ok("Harga manual (real browser): Tab and Shift+Tab stay inside, a click behind does nothing, Escape returns the focus");

  // 2. the scanner guard and a slowly typed price
  await hargaTombol.click();
  await kotakHm.waitFor();
  await page.keyboard.type("12345670", { delay: 5 });
  await page.keyboard.press("Enter");
  await hm.getByText("Terbaca seperti pindaian barcode. Harga tidak diubah.").waitFor();
  if ((await hargaTombol.textContent())?.trim() !== hargaAwal) throw new Error("a scanned number changed the price");
  await kotakHm.press("Control+A");
  await page.keyboard.type("200000", { delay: 120 });
  await page.keyboard.press("Enter");
  await hm.waitFor({ state: "hidden" });
  if ((await hargaTombol.textContent())?.trim() !== "200.000") throw new Error(`the typed price was not applied: ${await hargaTombol.textContent()}`);
  ok("Harga manual (real browser): a scanner-speed number is refused, a slowly typed price is applied");

  // 3. Tahan: the name dialog (never a browser prompt), Tab stays inside, Enter holds the cart
  await page.getByRole("button", { name: "Tahan", exact: true }).click();
  const nm = page.getByRole("dialog", { name: "Nama nota ditahan" });
  await nm.waitFor();
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    if (!(await dalam('[role="dialog"][aria-label="Nama nota ditahan"]'))) throw new Error(`Tab press ${i + 1} left the Tahan dialog`);
  }
  await nm.getByRole("textbox").focus();
  await page.keyboard.type("Pak Contoh", { delay: 80 });
  await page.keyboard.press("Enter");
  await nm.waitFor({ state: "hidden" });
  await page.getByText(/ditahan/i).first().waitFor();
  if ((await page.getByTestId("baris-keranjang").count()) !== 0) throw new Error("the cart was not emptied after Tahan");
  if (asli.length) throw new Error(`a native browser dialog appeared: ${asli.join("; ")}`);
  ok("Tahan (real browser): the name dialog, Tab stays inside, Enter holds the cart, no browser prompt");

  // 4 to 6. a modal form (Catat Coretax on the faktur nota, in Riwayat), F7, the lock and the side menu
  await page.getByRole("link", { name: "Riwayat" }).click();
  await page.getByRole("table", { name: "Daftar nota" }).getByText(nomorTempo).click();
  await page.getByRole("dialog", { name: "Detail nota" }).getByRole("button", { name: "Catat Coretax" }).click();
  const cc = page.getByRole("dialog", { name: "Catat Coretax" });
  await cc.waitFor();
  const kotakCc = cc.getByRole("textbox", { name: "Nomor Coretax" });
  await kotakCc.click();
  await page.keyboard.press("F7");
  await page.waitForTimeout(300);
  if (await page.getByRole("dialog", { name: "Kasir cepat" }).count()) throw new Error("F7 opened the quick Kasir over a modal form");
  await page.keyboard.type("0100", { delay: 20 });
  if ((await kotakCc.inputValue()) !== "0100") throw new Error(`the form's input did not accept typing after F7: ${await kotakCc.inputValue()}`);
  ok("modal form (real browser): F7 does not open the quick Kasir and the input still accepts typing");

  // the lock arrives as another tab's lock would (the stored state and the storage event), the form stays open underneath
  await page.evaluate(() => {
    localStorage.setItem("pos:terkunci", "uid-pemilik-1");
    window.dispatchEvent(new StorageEvent("storage", { key: "pos:terkunci", newValue: "uid-pemilik-1", storageArea: localStorage }));
  });
  const kunciDlg = page.getByRole("dialog", { name: "Layar terkunci" });
  await kunciDlg.waitFor();
  const kotakSandi = kunciDlg.getByLabel("Sandi");
  await kotakSandi.click();
  if (!(await kotakSandi.evaluate((e) => e === document.activeElement))) throw new Error("the lock's password box could not be focused (is the lock inert?)");
  await page.keyboard.type("sandi123", { delay: 10 });
  if ((await kotakSandi.inputValue()) !== "sandi123") throw new Error("the lock's password box did not take typing");
  await kunciDlg.getByRole("button", { name: "Buka", exact: true }).click();
  await kunciDlg.waitFor({ state: "hidden" });
  await cc.waitFor();
  await kotakCc.click();
  await page.keyboard.type("5", { delay: 20 });
  if ((await kotakCc.inputValue()) !== "01005") throw new Error(`the form was not usable after unlocking: ${await kotakCc.inputValue()}`);
  ok("modal form (real browser): the lock's password box takes focus and typing, unlocking returns to a usable form");

  // 6. the side menu is not inert. A real mouse click on its links is stopped by the dimmed backdrop (z-40, over the whole screen) of the form:
  // reported to the planner, not changed here. So: the menu is not inert, and after Escape closes the form its link navigates.
  if (await page.evaluate(() => !!document.querySelector("#menu-samping")?.closest("[inert]") || document.querySelector("#menu-samping")?.hasAttribute("inert"))) throw new Error("the side menu is inert under a modal form");
  await page.keyboard.press("Escape");
  await cc.waitFor({ state: "hidden" });
  await page.getByRole("dialog", { name: "Detail nota" }).getByRole("button", { name: "Tutup" }).click();
  await page.getByRole("link", { name: "Kasir", exact: true }).click();
  await page.waitForURL(/\/kasir/);
  ok("modal form (real browser): the side menu is not inert; a click on its link navigates (the backdrop covers it while the form is open)");
  if (asli.length) throw new Error(`a native browser dialog appeared: ${asli.join("; ")}`);

  // [real browser] thousands dots appear WHILE typing (no leaving of the field): 1250000 typed key by key into Kas harian and a Kasir qty box
  const ketikLambat = async (kotak, teks) => {
    await kotak.click();
    await kotak.press("Control+A");
    await kotak.press("Delete");
    const nilai = [];
    for (const ch of teks) { await page.keyboard.type(ch, { delay: 60 }); nilai.push(await kotak.inputValue()); }
    return nilai;
  };
  await page.getByRole("link", { name: "Kas harian" }).click();
  await page.getByRole("button", { name: /Tutup laci/i }).first().click();
  const kotakKas = await ketikLambat(page.getByLabel("Uang dihitung di laci"), "1250000");
  if (kotakKas[3] !== "1.250" || kotakKas.at(-1) !== "1.250.000") throw new Error(`Kas harian does not group while typing: ${kotakKas.join(" | ")}`);
  await page.getByRole("button", { name: /Batal/ }).first().click();
  await page.getByRole("link", { name: "Kasir", exact: true }).click();
  await page.getByLabel("Cari barang").fill("hpl putih");
  await page.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
  await page.getByLabel("Cari barang").press("Enter");
  await page.getByTestId("baris-keranjang").first().waitFor();
  const kotakQty = await ketikLambat(page.getByLabel("Qty baris 1"), "1250000");
  if (kotakQty[3] !== "1.250" || kotakQty.at(-1) !== "1.250.000") throw new Error(`the Kasir qty box does not group while typing: ${kotakQty.join(" | ")}`);
  await page.getByLabel("Qty baris 1").press("Escape");
  await page.getByRole("button", { name: "Kosongkan" }).click();
  ok("separators appear while typing (real browser): Kas harian and a Kasir qty box, 1250000 key by key");

  // [rev 3.41] Kas harian > Transaksi hari ini: the day's notas with their payment type; a chip narrows them, a nota number opens the nota.
  // POS_FOTO=<file.png> saves a picture of the whole screen at this point (for a look at the layout; not part of the test).
  await page.getByRole("link", { name: "Kas harian" }).click();
  const trx = page.getByRole("region", { name: "Transaksi hari ini" });
  await trx.locator("tbody tr").first().waitFor();
  const semuaNota = await trx.locator("tbody tr").count();
  await trx.getByRole("group", { name: "Saring cara bayar" }).getByRole("button", { name: /^Tempo/ }).click();
  const notaTempo = await trx.locator("tbody tr").count();
  if (!(notaTempo >= 1 && notaTempo < semuaNota)) throw new Error(`Transaksi hari ini: the Tempo chip shows ${notaTempo} of ${semuaNota} notas`);
  if (await trx.locator("tbody tr").filter({ hasNotText: /Tempo/ }).count()) throw new Error("Transaksi hari ini: a nota without Tempo is listed under the Tempo chip");
  await trx.getByRole("group", { name: "Saring cara bayar" }).getByRole("button", { name: /^Semua/ }).click();
  // animations off: a full-page capture lays the page out again, and the sidebar's width transition would be caught half-way
  if (process.env.POS_FOTO) await page.screenshot({ path: process.env.POS_FOTO, fullPage: true, animations: "disabled" });
  // A narrow screen (a tablet held upright, then a phone): in both tables every amount is whole and inside its card (the amount
  // column is pinned to the right edge when the table has to scroll sideways), a nota number stays on one line, the four figures
  // stand two by two, and the page itself never scrolls sideways.
  for (const lebar of [820, 390]) {
    await page.setViewportSize({ width: lebar, height: 1180 });
    await trx.locator("tbody tr").first().waitFor();
    await page.waitForTimeout(350);   // the sidebar's 200 ms transition
    const sempit = await page.evaluate(() => {
      const galat = [];
      const tabel = [...document.querySelectorAll("table.ds-tabel")];
      for (const t of tabel) {
        const wadah = t.parentElement.getBoundingClientRect();
        for (const sel of t.querySelectorAll("tr > :last-child")) {
          const k = sel.getBoundingClientRect();
          if (k.left < wadah.left - 0.5 || k.right > wadah.right + 0.5) galat.push(`the amount "${sel.textContent}" spans ${Math.round(k.left)}..${Math.round(k.right)}, its card ${Math.round(wadah.left)}..${Math.round(wadah.right)}`);
        }
        for (const a of t.querySelectorAll("a.ds-tautan")) if (a.getClientRects().length !== 1) galat.push(`the nota number ${a.textContent} is broken over ${a.getClientRects().length} lines`);
      }
      const atas = [...document.querySelectorAll(".ds-petak")].map((x) => Math.round(x.getBoundingClientRect().top));
      if (document.documentElement.scrollWidth > window.innerWidth) galat.push(`the page is ${document.documentElement.scrollWidth} wide on a ${window.innerWidth} screen`);
      return { galat, tabel: tabel.length, gulir: tabel.map((t) => t.scrollWidth > t.parentElement.clientWidth), petak: [...new Set(atas)].map((y) => atas.filter((x) => x === y).length) };
    });
    if (sempit.tabel !== 2) throw new Error(`Kas harian at ${lebar}px: ${sempit.tabel} tables found, expected Mutasi laci and Transaksi hari ini`);
    if (sempit.galat.length) throw new Error(`Kas harian at ${lebar}px: ${sempit.galat.join("; ")}`);
    if (sempit.petak.join(",") !== "2,2") throw new Error(`Kas harian at ${lebar}px: the four figures stand ${sempit.petak.join(" + ")}, expected 2 + 2`);
    if (lebar === 390 && !sempit.gulir.every(Boolean)) throw new Error("Kas harian at 390px: the tables were expected to scroll sideways (the pinned amount column is not exercised)");
  }
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(350);
  const nomorTrx = (await trx.locator("tbody tr a").first().innerText()).trim();
  await trx.locator("tbody tr a").first().click();
  await page.waitForURL(/\/riwayat/);
  await page.getByRole("dialog", { name: "Detail nota" }).getByText(nomorTrx).first().waitFor();
  await page.getByRole("dialog", { name: "Detail nota" }).getByRole("button", { name: "Tutup" }).click();
  await page.getByRole("link", { name: "Kasir", exact: true }).click();
  await page.waitForURL(/\/kasir/);
  ok(`Kas harian > Transaksi hari ini: ${semuaNota} notas today, ${notaTempo} under the Tempo chip; on a narrow screen (820 and 390 px) every amount stays whole and in view; a nota number opens that nota's detail`);

  // [release prompt] the build is served with a service worker in "prompt" mode; the shell shows the version line and no banner until a new version waits
  const swAda = await page.evaluate(async () => { const r = await navigator.serviceWorker?.getRegistration(); return !!r; });
  if (!swAda) throw new Error("no service worker registration on the preview build");
  const garisVersi = (await page.getByTestId("teks-versi").textContent())?.trim() ?? "";
  if (!/^Versi \S+/.test(garisVersi)) throw new Error(`version line: ${garisVersi}`);
  if (await page.getByTestId("banner-versi").count()) throw new Error("the new-version banner showed without a new version");
  ok(`service worker registered (prompt mode); ${garisVersi}; no banner without a new version`);

  // [rev 3.40] new versions are released while the app is open (here: the worker file changes on the preview server)
  let muat = 0;
  page.on("load", () => { muat++; });
  const tungguMuat = async (n, apa) => { for (let i = 0; i < 200 && muat < n; i++) await page.waitForTimeout(100); if (muat < n) throw new Error(apa); };
  const terbit = async (tanda) => {
    writeFileSync(berkasSw, `${swAsli}\n// ${tanda}\n`);
    await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
  };
  /** The page runs under the newest worker, nothing waits, no banner. */
  const versiDipakai = async (apa) => {
    await page.getByTestId("teks-versi").waitFor();
    await page.waitForFunction(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!r && !r.waiting && !r.installing && r.active?.state === "activated"; }, null, { timeout: 20000 })
      .catch(() => { throw new Error(`a version still waits ${apa}`); });
    if (await page.getByTestId("banner-versi").count()) throw new Error(`the banner is still there ${apa}`);
  };
  const bannerVersi = page.getByTestId("banner-versi");
  const tombolVersi = page.getByRole("button", { name: "Muat ulang sekarang" });

  // a) this page is in use, and its worker does not control it (the first visit on this "device"): only the banner; the button still reloads
  if (await page.evaluate(() => !!navigator.serviceWorker.controller)) throw new Error("expected the first visit's page to be without a controlling worker");
  let n = muat;
  await terbit("uji versi 1");
  await bannerVersi.getByText("Versi baru tersedia.").waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  if (muat !== n) throw new Error("a page in use reloaded by itself");
  await tombolVersi.click();
  await tungguMuat(n + 1, "the button did not reload a page its worker does not control");
  await versiDipakai("after the button on the first visit");
  ok("new version, page in use on its first visit: only the banner 'Versi baru tersedia.'; the button reloads onto it");

  // b) in use again; a version waits; the cashier just reloads the tab: the reloaded page, which nobody has used, takes it by itself
  await page.getByRole("textbox", { name: "Cari barang" }).click();
  n = muat;
  await terbit("uji versi 2");
  await bannerVersi.waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  if (muat !== n) throw new Error("a page in use reloaded by itself (2)");
  await page.reload();
  await tungguMuat(n + 2, "a reload with a version waiting did not end on the new version by itself");
  await versiDipakai("after a reload with a version waiting");
  ok("new version waiting, the tab is reloaded: the page takes it by itself (two loads, no banner left)");

  // c) not twice within a minute in one tab: the next version only shows the banner; its button takes over the normal way
  n = muat;
  await terbit("uji versi 3");
  await bannerVersi.waitFor({ timeout: 20000 });
  await page.waitForTimeout(3500);
  if (muat !== n) throw new Error("a second automatic reload within a minute");
  await tombolVersi.click();
  await tungguMuat(n + 1, "the button did not reload");
  await versiDipakai("after the button");
  // d) a page nobody has used takes a version found while it is open (the minute is over: the note of the last automatic take-over is removed)
  await page.evaluate(() => sessionStorage.removeItem("pos:versi:otomatis"));
  n = muat;
  await terbit("uji versi 4");
  await tungguMuat(n + 1, "an unused page did not take the new version by itself");
  await versiDipakai("after the automatic take-over");
  await page.waitForTimeout(3500);
  if (muat !== n + 1) throw new Error("the page reloaded more than once for one version");
  writeFileSync(berkasSw, swAsli);
  ok("new version, unused page: taken by itself, once; within a minute of that only the banner and its button");

  // [rev 3.54] (PLAN.md R2a, R2b) the till with a project, a tukang and every item of the store in the cart: the total, the change and Proses are inside the
  // window and on top at both heights of the shop's screen, also with the amount shown, and on a phone; nothing chosen adds no row; the word
  // "komisi" is not in the cart before "Lihat".
  await page.getByRole("link", { name: "Kasir", exact: true }).click();
  const kj = page.getByRole("region", { name: "Keranjang" });
  await kj.waitFor();
  const lihatProses = async (keadaan) => {
    for (const [width, height] of [[1366, 768], [1366, 690], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(300);
      // where the cashier is while the change matters: the panel scrolls that box clear of the block with the total
      // (left first: a box that already has the focus is not scrolled to again after a change of the window)
      if (width > 600) { await kj.getByLabel("Diskon nota").focus(); await kj.getByLabel("Uang diterima").focus(); }
      const salah = await page.evaluate(() => {
        const g = [];
        const tombol = [...document.querySelectorAll("[data-testid=kasir-lekat] button")].find((b) => b.textContent.startsWith("Proses"));
        for (const [nama, el] of [["Proses", tombol], ["the total", document.querySelector("[data-testid=total]")], // a phone is not the till: there the change scrolls with the form
          ...(window.innerWidth > 600 ? [["the change", document.querySelector("[data-testid=kembalian]")]] : [])]) {
          const k = el.getBoundingClientRect();
          if (k.top < 0 || k.bottom > window.innerHeight) g.push(`${nama} spans ${Math.round(k.top)}..${Math.round(k.bottom)} of ${window.innerHeight}`);
          const atas = document.elementFromPoint(k.left + k.width / 2, k.top + k.height / 2);
          if (!el.contains(atas)) g.push(`${nama} is covered`);
        }
        if (document.documentElement.scrollWidth > window.innerWidth) g.push("the page scrolls sideways");
        return g;
      });
      if (salah.length) throw new Error(`Kasir at ${width}x${height}, ${keadaan}: ${salah.join("; ")}`);
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(300);
  };
  const tengah = async (l) => { const k = await l.boundingBox(); return k.y + k.height / 2; };
  const tombolProyek = kj.getByRole("button", { name: "Proyek", exact: true });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForTimeout(300);
  for (const t of [tombolProyek, kj.getByRole("button", { name: "Tukang", exact: true })]) {
    if (Math.abs(await tengah(t) - await tengah(kj.getByRole("button", { name: "Ganti", exact: true }))) > 4) throw new Error("Proyek and Tukang are not on the customer line");
  }
  // ten lines: all seven items, and the three that have a second unit once more (their first line is moved to that unit)
  for (const [kata, satuan] of [["hpl putih"], ["plywood"], ["engsel"], ["sekrup"], ["lem kuning", "dus"], ["lem kuning"], ["edging", "roll"], ["edging"], ["baut", "pak"], ["baut"]]) {
    const n = await page.getByTestId("baris-keranjang").count();
    await cari.fill(kata);
    await page.getByRole("listbox", { name: "Hasil cari" }).getByRole("option").first().waitFor();
    await cari.press("Enter");
    await page.getByTestId("baris-keranjang").nth(n).waitFor();
    if (satuan) await page.getByTestId("baris-keranjang").nth(n).getByRole("combobox").selectOption({ label: satuan });
  }
  await tombolProyek.click();
  await page.getByRole("dialog", { name: "Pilih proyek" }).getByRole("button", { name: "Proyek baru" }).click();
  await page.getByLabel("Nama proyek").fill("Rumah Contoh Asap");
  await page.getByRole("textbox", { name: "Tukang" }).fill("andi");
  await page.getByRole("list", { name: "Daftar tukang" }).getByRole("button", { name: /Pak Andi Tukang/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Simpan", exact: true }).click();
  await page.getByTestId("komisi-untuk").waitFor();
  // [rev 3.54] (PLAN.md R2g) a real browser gives an inert page no focus: after a picker the focus must still land in the item search, and Escape must
  // close the picker when the focus has fallen on the page
  const diCari = () => page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Cari barang", undefined, { timeout: 3000 });
  await diCari();
  await kj.getByRole("button", { name: "Ganti proyek" }).click();
  await page.getByRole("dialog", { name: "Pilih proyek" }).waitFor();
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.keyboard.press("F9");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name: "Pilih proyek" }).waitFor({ state: "detached" });
  await diCari();
  if (/komisi/i.test(await kj.innerText())) throw new Error("the cart says komisi before Lihat");
  await lihatProses("a project, a tukang and 10 lines");
  await kj.getByRole("button", { name: "Lihat", exact: true }).click();
  await page.getByTestId("komisi-hitung").waitFor();
  await lihatProses("with the amount shown");
  // on a phone the last line can be scrolled clear of the block
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const tertutup = await page.evaluate(() => {
    const l = [...document.querySelectorAll("[data-testid=baris-keranjang]")].at(-1);
    l.scrollIntoView({ block: "center" });
    return l.getBoundingClientRect().bottom - document.querySelector("[data-testid=kasir-lekat]").getBoundingClientRect().top;
  });
  if (tertutup > 0) throw new Error(`the last line of the cart stays ${Math.round(tertutup)}px under the total on a phone`);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(350);
  await kj.getByRole("button", { name: "Kosongkan" }).click();
  ok("Kasir with a project, a tukang and 10 lines: the total and Proses in view at 1366x768, 1366x690 and 390x844, the change too while the money is typed at the till; no komisi before Lihat");

  // [rev 3 count links] the phone page, in a fresh browser context (no sign-in, no session) on a 360 px screen
  const ponsel = await browser.newContext({ viewport: { width: 360, height: 640 } });
  const hal = await ponsel.newPage();
  const galatPonsel = [];
  hal.on("pageerror", (e) => galatPonsel.push(String(e)));
  await hal.goto(`${URL}/hitung#k=ContohKodeTautanHitungUntukDemoSaja01234567`);
  await hal.getByRole("heading", { name: "Hitung contoh akhir tahun" }).waitFor();
  if (hal.url().includes("#k=")) throw new Error(`the code stayed in the address: ${hal.url()}`);
  if (await hal.getByLabel("Email").count()) throw new Error("the count page asked for a sign-in");
  const lebar = await hal.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (lebar > 0) throw new Error(`the count page is ${lebar}px wider than a 360 px screen`);
  await hal.getByLabel("Jumlah Edging PVC Putih 22 mm").fill("12,5");
  await hal.getByRole("button", { name: /Periksa dan kirim/ }).click();
  await hal.getByText("12,5 meter").waitFor();
  await hal.getByRole("button", { name: /Kirim hitungan/ }).click();
  await hal.getByRole("heading", { name: "Hitungan terkirim" }).waitFor();
  if (galatPonsel.length) throw new Error(`count page errors: ${galatPonsel.join("; ")}`);
  await ponsel.close();
  ok("Hitung: the count-link page opens without a sign-in on a 360 px screen, 12,5 m sent");
  if (galatHalaman.length) throw new Error(`page errors: ${galatHalaman.join("; ")}`);
} catch (e) {
  gagal = true;
  console.error(`not ok ${++langkah} -`, e);
  // where it stopped: the address and the visible text, for the log
  if (page) console.error(`# at ${page.url()}\n# ${(await page.locator("body").innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 1500)}`);
} finally {
  writeFileSync(berkasSw, swAsli);
  await browser.close();
  server.kill();
}
console.log(gagal ? "# smoke test FAILED" : `# smoke test passed (${langkah} steps)`);
process.exit(gagal ? 1 : 0);
