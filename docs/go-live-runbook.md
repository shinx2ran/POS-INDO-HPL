# Go-live runbook: 24 Dec 2026 to 3 Jan 2027

Written Thu 24 Dec 2026 for the owner. Do the steps in order. The step numbers run through the whole document.

Each step tells you where, what to press and what you should see. Send the builder what a step asks for. When something is red or unclear, stop and send a screenshot: nothing on these screens is secret. Never send a password, PIN, key or code.

The details are in other guides: **release guide** means `docs/release-guide.md`; the others are named by file.

## Overview

| Day | What happens | Who |
|---|---|---|
| Thu 24 to Sat 26 Dec | Send files, answer questions, practice, counter supplies, Cloud Shell setup | You, cashiers |
| Fri 25 or Sat 26 Dec, from 18:00 | The first production release (the merge was done on 25 Dec) | You |
| Sun 27 Dec | Health check, restore drill, set up production for the rehearsal | You |
| Mon 28 Dec, before opening | Shelf test and rehearsal loads | You, two counters |
| Mon 28 to Wed 30 Dec | Rehearsal on production, three counted days | Everyone |
| Wed 30 Dec, evening | Decide, empty production, set it up for real | You |
| Thu 31 Dec | Stock count | You, counters |
| Fri 1 Jan | Opening load, test nota | You |
| Sat 2 Jan | Spare day | You, only if needed |
| Sun 3 Jan | First selling day | Everyone |

The shop is open until Thu 31 Dec, closed on 1 and 2 Jan, and opens again on Sun 3 Jan (the owner's answer of 25 Dec; the plan already assumed this). So the count of 31 Dec is made while the shop sells: the time on every row matters (step 71).

## A. Thu 24 to Sat 26 Dec: nothing here needs a release

1. In Toqoo, export **Laporan Penjualan** from Mon 30 Nov 2026 to today, as **one** file with **one** sheet. Keep every column. Never paste two exports together.
2. Upload that file into the chat. It stays private. The builder uses it to replay two past weeks (check 4) and to try the opening load on the real shape.
3. Answer the questions in **Still to decide** at the end, at least whether prices change on 1 January.
4. Give each cashier one copy of `docs/lembar-latihan-kasir.md`. They practice on the **practice** app, `https://indo-hpl-pos-latihan.web.app`, which shows **LATIHAN - BUKAN NOTA ASLI**.
5. Collect the signed sheets (check 6).
6. Put at the counter: the numbered paper nota books, a printed price list, the cash float, a phone that can be a hotspot, and printed copies of `docs/darurat/kartu-kasir.md` and `docs/darurat/kalau-salah-catat.md` (check 7).
    - Once, at the real till (the counter PC with its printer), on the **practice** app: print one short nota, one nota of about 30 lines and the drawer closing slip. Leave the PC until the screen locks, then unlock it. Type one nota on a phone and print it at the PC from **Daftar cetak**. Send the builder a photo of each print. The app has never met your printer and your PC: better now than on 28 Dec.
7. In Cloud Shell, do release guide Part 1, all blocks (1 to 5, with 3b and 4b), once for `indo-hpl-pos-latihan` and once for `kasir-toko-ih`. Running a block again is safe. Block 5 makes the private bucket for the opening files. You should see no line starting with `ERROR`.

## B. Fri 25 or Sat 26 Dec, from 18:00 WIB: the first production release

The earlier evening is the better one: these release steps have never run on production, and a day gained is a day to repair.

8. Done on 25 Dec: the work is on the repository's default branch (the one GitHub shows when you open the repository).
9. Nothing to do. The merge started nothing: no release, and no tests either (they run as the first step of every release and stop it when one fails).
10. On GitHub, open **Actions**. You should now see **Siapkan produksi**, **Kosongkan produksi**, **Muat saldo awal** and **Periksa siap jual**.
11. From 18:00 WIB (or before 06:00), make the first production release: release guide Part 3, with **Where to** on `latihan-lalu-produksi`. The first one can take up to an hour and a half. From this release Google charges for the production database (about Rp 250,000 a month).
12. Send the builder the result: a green tick, or a screenshot of the red step. A red **One-time setup in place** means a block of release guide Part 1 is missing: the summary names it.

## C. Sun 27 Dec: check production and set it up for the rehearsal

13. Run **Cek kesehatan** for `produksi` (release guide Part 7). The four **Database** rows and **Users cannot create their own account** must say PASS. **Newest good database backup** must say PASS (on the first day it may say "none yet").
14. Run **Uji pulih cadangan**: `cara` = `pulihkan`, the project id in `konfirmasi_proyek` (release guide Part 7). It needs one finished nightly backup: if it finds none, try again the next morning.
15. Write down the date and the minutes from the summary.
16. Run **Uji pulih cadangan** again: `cara` = `hapus`, the name `uji-pulih-...` in `nama_salinan`, and the project id in `konfirmasi_proyek`. This is check 3. Do not start selling with the app before it has worked once.
17. In the Firebase console of `kasir-toko-ih`, add **your own** account only (release guide 8.1).
18. Run **Actions**, **Siapkan produksi**: `langkah` = `pasang-gladi`, your name in `nama`, the project id in `konfirmasi_proyek` (release guide 8.2).
19. Open `https://kasir-toko-ih.web.app`, type **Email** and **Sandi**, press **Masuk**. You should see a bar with **GLADI - BUKAN NOTA ASLI**.
20. Open **PENGATURAN**, **PIN**. Fill **PIN baru (6 angka)**, **Ketik PIN baru sekali lagi** and **Sandi akun Anda**, then press **Simpan PIN**.
21. Add **one** staff member's account in the Firebase console.
22. Run **Siapkan produksi** with `tambah-anggota`, the person's `nama`, `peran` and `toko`, and the project id in `konfirmasi_proyek`. Read the summary: you should see **One member was added**.
    - If it says **So nobody was added in this run**, the run only repaired an earlier member: run it again for the new person.
    - Never delete the sign-in account of someone who is still a staff member. If such a person cannot sign in, tell the builder.
23. Repeat steps 21 and 22 for the next person, one at a time. Two people need names that tell them apart. At least one `kasir` besides you in each store.
24. Each person signs in once. Senior cashiers set their own PIN: they press **PIN** in the menu (for them there is no **PENGATURAN** group) and fill it in as in step 20.
25. Open **PENGATURAN**, **Pengaturan toko**, for the first store. Fill **Alamat**, **Telepon**, **NPWP**, **Rekening bank**, **Modal awal laci** (more than 0) and **Kunci layar setelah** (not 1 minute). Press **Simpan**, then **Ya, simpan**.
    - **Do not change Nama di nota yet.** It stays **GLADI - BUKAN NOTA ASLI** until 30 Dec. These other settings are kept through the emptying.
26. Do step 25 for the second store.
27. Open **PEMBELIAN**, **Supplier**. Under **Impor dari templat (lembar “Supplier”)** choose your file in **Berkas templat**, press **Impor**.
28. Open **BARANG & STOK**, **Barang**. Under **Impor dari templat** choose your item file in **Berkas templat barang**, and Toqoo's **Laporan Stok Aktual** in **Berkas Laporan Stok Aktual Toqoo**. Read the check on screen, then press **Muat**.
    - To change an item's **Satuan dasar** by file, the sheet *Satuan & Harga* needs a row for **every** unit the item has in the app (switched-off ones too), each with its **Isi** in the new base unit and a **Harga Standar**. **Unduh daftar harga (Excel)** leaves out switched-off units and units without a Standar price: add those rows by hand. If the page still refuses, or the item already has stock or a twin (**Kembaran**), its base unit can no longer change: tell the builder.
    - When you change **Satuan dasar** in the item form instead, correct the **Isi** of every other unit in the same save.
29. Open **PENJUALAN**, **Pelanggan**, press **Impor dari templat**, choose your file in **Berkas templat pelanggan**, press **Muat**.
30. Run **Actions**, **Periksa siap jual**, `produksi` (release guide 8.3). Today the last line is still `BELUM SIAP`: the stock and cash float rows are loaded tomorrow. Fix every other `[BELUM]` line.
    - If the CV has no NPWP yet, **The NPWP is not filled** stays during the rehearsal, because the rehearsal CV is PKP. Tell the builder.

## D. Mon 28 Dec, before the shop opens: shelf test and rehearsal loads

The shelf test decides whether the count of 31 Dec uses paper or phone links.

31. **The second store's stock rule in the rehearsal (the builder's answer, 25 Dec).** Its **Stok minus** is **Blokir**, so the app refuses a second-store sale of an item with no stock (**Stok tidak cukup**), and only the counted shelf will have stock. Leave it on **Blokir** until step 43 is done. Then open **Pengaturan toko** of the second store, set **Stok minus** to **Peringatan**, press **Simpan**, then **Ya, simpan**: for the three rehearsal days every sale can then be typed in. Step 65 sets it back.
    - From then until step 65, **Periksa siap jual** shows this row as `[BELUM]`. That is expected.
    - A pair of twin items (**Kembaran**) whose old stock is not loaded is sold as the CV's item during the rehearsal. From 3 Jan, with the real count loaded, the old stock is sold first.
32. Fill **Harga modal** (column G of sheet *Satuan & Harga*) for the shelf's items in your item file.
33. Choose the second store in the app. Open **BARANG & STOK**, **Stok opname**, press **Mulai opname**. In **Jenis** pick **Hitung awal (stok awal toko, sebelum ada stok)**, fill **Judul** and **Area**, press **Mulai**.
34. Count one shelf of about 50 items with links on two phones, then close and approve it (`docs/panduan-hitung-stok.md`, sections 3, 4, 6 and 7).
35. Copy the count's id from the address bar: the part after `/opname/`.
36. Upload the item file as `templat-barang.xlsx` to the folder `masuk/TOKO2/` of the bucket `kasir-toko-ih-saldo-awal` (release guide 6.3).
37. Run **Actions**, **Muat saldo awal** with: `lingkungan` `produksi`, `jenis` `stok`, `toko` `TOKO2`, `opname` the id, `nomor_batch` `GLADI-STOK-1`, `konfirmasi_proyek` the project id, `muat` **off** (it only looks).
38. Read the report (release guide 6.4). You should see `Result: OK`.
39. Press **Run workflow** again (never **Re-run**), fill every box again, and tick `muat`.
40. Do the same pair of runs with `jenis` `stok-nol`, `toko` `CV` (no file, no `opname`, `nomor_batch` `GLADI-STOK-1`).
41. Do the same pair with `jenis` `modal_awal`, `toko` `CV`, `nomor_batch` `GLADI-1`. The amount comes from **Modal awal laci**.
42. Do it again with `toko` `TOKO2`.
43. Run **Periksa siap jual**, `produksi`. The last line should be `SIAP UNTUK GLADI (rehearsal only: NOT ready for real selling)`. If not, send the builder a screenshot.
44. Tell the builder whether the phone links worked well.

## E. Mon 28, Tue 29, Wed 30 Dec: rehearsal and three counted days

The shop still sells with Toqoo. Every sale is **also** typed into the production app. Its nota says it is not a real nota: do not give it to a buyer.

45. On 28 Dec the float load already opened the drawer. On 29 and 30 Dec open it in **KEUANGAN**, **Kas harian**, **Buka laci**.
46. Type every sale of the day into the app too.
47. At closing, close the drawer of each store and print the slip (`docs/panduan-kasir-harian.md`, section 10).
48. Compare the app with Toqoo: sales per payment method and the money expected in the drawer. Add the app's two stores together first: in the rehearsal the app puts most sales on the CV, because the old stock is not loaded, and Toqoo does not know the two stores. The money must agree to the rupiah (check 4). The number of notas may be higher in the app: one sale with goods of both stores is two notas there.
49. Send the builder both sets of totals each evening. A difference is looked into the same evening.
50. During these three days, do each of these at least once:
    - a nota from the PC and one from a phone, and print from both;
    - a **Koreksi nota** with approval, and a **Batalkan nota**;
    - a tempo nota and its payment;
    - a paper nota typed in afterwards;
    - a purchase (**PEMBELIAN**, **Pembelian baru**);
    - one sale with goods of both stores in the same cart;
    - a sale put on hold with **Tahan** and taken up again with **Lanjutkan**;
    - closing the day.
51. Sign a printed sample of each: Eceran nota, Faktur pajak nota, replacement nota, a 30-line nota, surat jalan, kwitansi and the drawer closing slip (check 5).
52. Any of these days, about 10 minutes, on the **practice** app: sign in as owner and open `https://indo-hpl-pos-latihan.web.app/uji-serentak`. Open today's drawer if asked. Nobody else may sell on the practice copy meanwhile.
53. In **Barang untuk uji** pick an item, press **Mulai uji**, wait while it shows **Uji berjalan…**.
54. Read **HASIL:**. `LULUS` passes. `BELUM PASTI` is not a pass and does not mean wrong data: check the connection and run again. `GAGAL`: stop and send a screenshot (check 2). The test notas stay on the practice copy.
55. Read the line **Kiriman ulang**. If it says `0 kiriman ulang`, press **Mulai uji** again, up to three runs in all (release guide 8.4).
56. Send the builder a screenshot of the whole result of every run.
57. Any day from 27 to 30 Dec: do one look-only run of **Muat saldo awal** on `latihan` with your files in `indo-hpl-pos-latihan-saldo-awal` (release guide Part 6). A `Report:` line means the bucket works.
58. By Wed 30 Dec: get the tax consultant's answers, or write your acceptance of the defaults (check 9).
59. By Wed 30 Dec: tell the builder the CV's PKP date, or "not yet".

## F. Wed 30 Dec, after closing: decide, empty production, set it up for real

60. Read the builder's status of checks 1 to 7 and 9. Decide: start on the app on Sun 3 Jan, or sell on paper notas until the failed checks pass.
61. Decide: paper count sheets or phone links for 31 Dec.
62. If the shelf count must be kept, tell the builder **now**. The emptying removes it and the app has no export button.
63. Run **Actions**, **Kosongkan produksi**: `konfirmasi_proyek` `kasir-toko-ih`, `konfirmasi_kata` `KOSONGKAN`, leave `tanpa_pulih` off (release guide Part 6, "Emptying production before the first real nota").
    - Removed: all shop data (sales, purchases, cash, stock, items, prices, customers, suppliers).
    - Kept: staff, PINs, sign-in accounts, store settings.
    - Reset: the nota header (becomes **NAMA TOKO BELUM DIISI**), tax settings (non-PKP from 1 Jan 2027), first selling date (1 Jan 2027).
64. In **Pengaturan toko**, type the real **Nama di nota** for each store (two different names). Press **Simpan**, then **Ya, simpan**.
65. Set **Stok minus** of the second store back to **Blokir** (it was **Peringatan** for the rehearsal, step 31). The CV stays on **Peringatan**. Press **Simpan**, then **Ya, simpan**.
66. In **Pengaturan nota**, check **Pesan di nota** and **Merek di nota** in both stores: no rehearsal text.
67. If the CV's PKP date is known, open **Pengaturan pajak** of the CV. Under **Tambah pengaturan pajak** fill that date and **PKP**, press **Tambah**, then **Ya, tambahkan**. If the date is not known, add it later.
68. Import the **final** files again, as in steps 27 to 29 (suppliers, items with the January prices, customers).
    - Then compare your 30 best-selling items in **Barang** with the printed price list: every price and the **Isi** of each larger unit. No check in the app can know that a typed price is wrong.
69. On every till, phone and PC used in the rehearsal, open **Kasir** and press **Muat ulang katalog**.
70. Run **Periksa siap jual**, `produksi`. Read every `[BELUM]` line. Only the opening stock and cash float rows should remain. Fix any other.

## G. Thu 31 Dec: the count

From the moment counting starts until the load of 1 Jan is done: import no items and change no unit (**Satuan dasar**, **Isi**) in the app. Count when the shop is closed, or when the area is not being sold from. On every phone that counts, switch **Tanggal & waktu otomatis** on; if a red box about the phone's clock appears, set the clock, reload the page, and do not count through **Chat** meanwhile (`docs/panduan-hitung-stok.md`, section 4).

71. Count the second store's old stock: one count. Write old stock with the code ending in `-P`, and items that only the second store sells with their own code. Write the time on every row and count the two items of a twin pair close together (`docs/panduan-hitung-stok.md` section 8 and release guide Part 6).
    - On paper: type it into Excel, sheet names starting with `Hitung`, headings `Kode barang`, `Qty`, `Jam`. If you count on two days (30 and 31 Dec), add the heading `Tanggal` and fill in the date on every row.
    - `Qty` is always in the item's smallest unit (3 dus of 15 is `45`). `Jam` is typed with a colon, 24-hour form (`13:45`, `00:45`). All rules for the file: release guide 6.2.
    - With links: close and approve the count (**Setujui opname**), then copy its id as in step 35.
72. If you start counting on 30 Dec, do the whole count on paper: a count by link made before step 63 is erased.
73. Fill **Harga modal** for every counted item in the item file.
74. After closing, **after the last sale and the last count**, export from Toqoo exactly two files, each **one** file with **one** sheet: **Laporan Penjualan** covering every count day, and **Laporan Stok Aktual**.
75. Finish the sheet **Piutang awal** in your customer file.
76. Finish the sheet **Utang lama** in your item file. It is your record only: the load does not read it.

## H. Fri 1 Jan: the opening load

Details, boxes and messages: release guide Part 6. Run one load at a time. Never press **Re-run**. If the result is not known (exit code 4), **do not load again** and tell the builder.

77. Upload to `kasir-toko-ih-saldo-awal`, folder `masuk/TOKO2/`: `templat-barang.xlsx` (the final one, over the rehearsal one), `laporan-penjualan.xlsx`, `laporan-stok-aktual.xlsx`, and `hitung.xlsx` (paper count only).
78. Upload `templat-pelanggan.xlsx` to `masuk/CV/`.
79. For each row below, run **Muat saldo awal** with `produksi` and `konfirmasi_proyek` `kasir-toko-ih`, first with `muat` off, and read the report in `keluar/<TOKO>/`. Then press **Run workflow** again (never **Re-run**), fill in every box again (the form goes back to `latihan`, `stok` and `CV`) and tick `muat`. Leave `nomor_batch` empty. On each look-only run, read every line of the log: a number above 0 must be explained before you tick `muat` (release guide 6.6).

| Order | `jenis` | `toko` | Also fill in |
|---|---|---|---|
| 1 | `stok` | `TOKO2` | Paper: `tanggal_hitung` `2026-12-31` (for a count over two days, the `Tanggal` column gives each row its day). Links: `opname`, and leave `tanggal_hitung` empty |
| 2 | `stok-nol` | `CV` | nothing |
| 3 | `piutang_awal` | `CV` | nothing (skip if the list is empty) |
| 4 | `modal_awal` | `CV` | nothing |
| 5 | `modal_awal` | `TOKO2` | nothing |

80. Compare three totals with your count sheets and lists: number of items and total quantity, stock value, old debts (release guide Part 6, "Reading the report"). If they do not agree, stop here and tell the builder.
    - The totals cannot show **which** item is wrong. So, before the test nota, count about 25 items again at the shelf: 10 valuable ones, 10 that were sold on 31 Dec, and 5 whose shelf is empty. Compare each with **Laporan**, **Stok**, **Stok sekarang** of the second store. If one differs and you cannot explain it, stop here and tell the builder.
81. Only when they agree: in the app save **one test nota**, and print it.
82. Correct it with **Koreksi nota**.
83. Cancel the replacement nota with **Batalkan nota**. From the test nota on, emptying production is refused for good.
84. Run **Periksa siap jual**, `produksi`. The last line must be exactly `SIAP`.
85. Download and print the load reports. Sign the opening stock list and the opening debts list (check 8).
86. Close the drawer of 1 January in **Kas harian**, for each store.

After the load, nothing is "just a test" any more: a stock count started to try something is **cancelled**, never approved, and no payment is recorded on an opening debt unless the customer really paid.

## I. Sat 2 Jan: the spare day

87. Only if the totals did not agree **and** no test nota was saved. If the count of 31 Dec was made with phone links, **stop and tell the builder first**: emptying production also removes the approved count, and the app has no export button. If it was counted on paper: empty production (step 63), then repeat steps 64 to 70 and 77 to 86.
88. Otherwise do nothing. Do not change settings or prices.

## J. Sun 3 Jan: the first selling day

89. Cashiers open the day as usual (`docs/panduan-kasir-harian.md`, section 1). The paper nota books lie ready.
90. Stay reachable for approvals. Keep the chat with the builder open.
91. If the app or the internet stops: paper notas (`docs/darurat/kartu-kasir.md`), typed in afterwards.
92. At closing, close both drawers, print the slips and send the builder the day's totals.
    - Every evening of the first week: look through **Riwayat** for two notas with the same total a few minutes apart (a sale saved twice), and compare **Laporan**, **Penjualan**, **Harian** with both drawer slips.

## The nine go-live checks

The builder reports on checks 1 to 7 and 9 on Wed 30 Dec, and on check 8 on Fri 1 Jan. The builder's rule: "I will not recommend starting if check 2, 3 or 4 has failed."

| # | Check | What proves it | Step |
|---|---|---|---|
| 1 | The calculation examples pass as automatic tests | The builder's test report | 60 |
| 2 | Two cashiers saving at once: no shared number, no lost stock | `LULUS` and the screenshots | 52 to 56 |
| 3 | A backup can be restored | The drill, with date and minutes | 14 to 16 |
| 4 | Past weeks replayed, and three counted days equal Toqoo | The builder's replay; your daily totals | 2, 45 to 49 |
| 5 | Printed papers are right | Your signed samples | 51 |
| 6 | Each cashier did the practice drill | Signed practice sheets | 4, 5 |
| 7 | Counter ready for paper | Nota books and price list at the counter | 6 |
| 8 | Production ready and the opening totals agree | Health check, every device signed in, the counter PC prints, the signed lists | 13, 50, 80 to 85 |
| 9 | Tax answers | Consultant's answers or your written acceptance | 58 |

## If something goes wrong

| You see | What to do |
|---|---|
| A red cross on a release or another workflow | Release guide Part 5 |
| A red run of **Muat saldo awal** | Release guide 6.7 |
| `BELUM SIAP` | Do what each `[BELUM]` line says and run again |
| The app or internet stops at the counter | `docs/darurat/kartu-kasir.md` |
| A wrong entry | `docs/darurat/kalau-salah-catat.md` |
| A phone is lost or a staff member leaves | `docs/darurat/hp-hilang-karyawan-keluar.md` |
| The database must be restored | Call for help first, then `docs/darurat/setelah-pemulihan.md` |
| The load is not finished on 1 Jan | Finish on Sat 2 Jan, the spare day |
| Not ready to start on 3 Jan | Sell on paper notas (`docs/darurat/kartu-kasir.md`) |

## Still to decide

The default applies when you say nothing.

| Question | Default |
|---|---|
| Do prices change on 1 January | No change. If they do: the January prices go into the final item file of step 68, and the price list at the counter is printed again |
| Second store in the rehearsal: sales of items without stock are refused (step 31) | No change. Ask the builder before 28 Dec |
| The CV's PKP start date | "Not yet": the CV starts non-PKP, the date is added later |
| Tax consultant's answers | The defaults in `docs/pertanyaan-konsultan-pajak.md`, with your written acceptance by 30 Dec |
| QRIS | Recorded as Transfer, the reference starting with "QRIS" |
| Count of 31 Dec on paper or with phone links | Paper with the time on each row; links only if the shelf test went well |
| May a kasir pay commissions from the drawer without a limit | Yes, as built |
| May the commission of a tempo nota be paid before the buyer paid | Yes, with a reminder, as built |
| The second store's PPh 21 rate on commissions | 2.5 % as built (ask the consultant) |
| Who is the second Google owner | Nobody yet |
| The two-cashier test on the practice copy (13 small notas stay there per run) | Not done until you say yes |
