// Playwright smoke test of the built app with the fake adapter (dist-palsu/, `vite build --mode palsu`):
// sign in -> open the drawer -> search -> sell for cash -> print view -> Riwayat -> [rev 3.7] Koreksi of that
// nota (senior PIN at the counter, NOTA PENGGANTI) -> a faktur tempo sale (NOTA (FAKTUR PAJAK)) -> Bayar tempo
// (KWITANSI) -> Daftar cetak (a tablet's kwitansi request, printed through kontrak's mapper) -> Pelanggan (add one, see it listed) -> Ditahan
// (Tahan, Lanjutkan) -> Persetujuan (a waiting request decided with a PIN) -> [rev 3.8] the owner's purchase with
// PPN -> Utang supplier paid off -> [8.4] Laporan > Penjualan (table, Excel) -> [4.9] Stok opname (start, link, count from the phone page, approve) -> the count-link phone page at /hitung#k=... without a sign-in. Invented data only.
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

/** Opens a sidebar group (a button with aria-expanded) unless it is open already. */
const bukaGrup = async (page, nama) => {
  const g = page.getByRole("button", { name: nama, exact: true });
  if ((await g.getAttribute("aria-expanded")) !== "true") await g.click();
};

let langkah = 0;
const ok = (teks) => console.log(`ok ${++langkah} - ${teks}`);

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
  await detailTolak.getByText("Kasir masih berisi pekerjaan yang belum selesai. Simpan, tahan, atau kosongkan dulu.").waitFor();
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
  await page.getByRole("button", { name: /Simpan koreksi/ }).click();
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
  await page.getByRole("button", { name: /Simpan/ }).click();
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
  await page.getByRole("button", { name: "Tahan" }).click();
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
  await page.getByRole("button", { name: "Tahan" }).click();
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
  await page.getByLabel("Diskon nota").fill("50000");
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
  await page.getByRole("navigation", { name: "Jenis laporan" }).getByRole("link", { name: "Pembelian", exact: true }).click();
  await page.getByRole("button", { name: "Muat", exact: true }).click();
  await page.getByRole("table", { name: "Laporan pembelian" }).getByText("INV-ASAP-1").waitFor();
  await page.getByTestId("total-Total pembelian").waitFor();
  await page.getByRole("navigation", { name: "Jenis laporan" }).getByRole("link", { name: "Opname", exact: true }).click();
  await page.getByLabel("Dari").fill("2026-12-01");
  await page.getByLabel("Sampai").fill("2026-12-31");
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
  await browser.close();
  server.kill();
}
console.log(gagal ? "# smoke test FAILED" : `# smoke test passed (${langkah} steps)`);
process.exit(gagal ? 1 : 0);
