# Build plan: the reports (spec 8.4)

The orchestrator's plan for the reports milestone. One phase per worker brief; each phase ends with
test-runner, the orchestrator's read of every money and stock line with one worked example, an Opus
review, fixes with failing-first tests, and a commit. Later phases follow the same pattern.

State on 8 Dec 2026: of the 21 report views in 8.4, four exist (`VTagihanTerbuka`, `VUtangSupplier`,
`VSaldoSupplier`, `VKasPembelianTunai`). No report read query, Excel/PDF export or `tools/beban.mjs` exists.

| Phase | Scope | Views | Status |
|---|---|---|---|
| R1 | Laporan stok | `VLaporanStok`, `VLaporanStokNilai`, `VStokAkhirBulan`, `VStokAkhirBulanNilai` | done; Opus review: ship |
| R2 | Laporan penjualan (HPP per decision 241) | `VLaporanPenjualan`, `VPenjualanHarian`, `VPenjualanMargin` | done; Opus review: ship after 2 fixes (decision 262) |
| R3 | Laporan pembelian and input PPN | `VLaporanPembelian`, `VLaporanPembelianBaris`, `VLaporanOngkir`, `VPpnMasukan` (+ `VKeputusanPpn`) | done; Opus review: ship after 6 fixes (decisions 263-270, 274) |
| R4 | Piutang dan hutang, pengeluaran | `VPiutangUmur`, `VLaporanPengeluaran`, `VLaporanPengeluaranNilai` | done; Opus review: ship |
| R5 | Laporan stok opname | `VLaporanOpname`, `VLaporanOpnameBaris`, `VLaporanOpnameNilai` | done; Opus review: ship after 1 fix (decision 275) |
| R6 | Report screens with Excel and PDF download (A4, 9B-25) | the views above | done: 7 groups, Excel + A4 print; reviewed twice, 10 fixes |
| R7 | `tools/beban.mjs`: `EXPLAIN (ANALYZE, BUFFERS)` of each report over a synthetic year, 2 s budget | all | done: every view under 160 ms |

Each phase R1–R5 delivers, for its views:

- the `@view(sql:)` types in `dataconnect/schema/schema.gql`, as 8.4 gives them (scalar fields, quantities as
  text, every field nullable), and the owner-only columns in the separate `…Nilai` views;
- named read queries in `dataconnect/connector/baca.gql` that start with the 8.1 checks (member, class,
  `laporan_pemilik_saja` for the second store, owner only for `…Nilai`), and the store filter;
- db tests in `db/tests/` (one file per report): figures against hand-worked examples, store separation, and
  that a past period gives the same answer after a later correction;
- class checks in `tests/emu/` for each query (who may read, who is refused);
- the fake backend reads in `web/src/data/palsu.ts` only when R6 needs them.

Rules for every phase: whole rupiah as integers, no float; no view reads a mutable column for a past figure
(8.4 "append-only ledgers"); the two stores never mix; `npm run db:skema` after a schema change and
`npm run dc:bangun` with 0 not accepted.

## Export decision (8 Dec 2026, orchestrator)

- **Excel:** a small hand-written .xlsx writer (store-only zip, sheet XML, CRC32), no library. Whole rupiah as
  numeric cells with `#,##0`, quantities as numeric cells with up to 3 decimals, other columns as inline text;
  column widths and a frozen header row. Rejected: SheetJS on npm (0.18.5, deprecated; maintained builds only on
  its own CDN), ExcelJS (large, stalled), write-excel-file (depends on a Node-only zip package). Tests: the file
  round-trips through the project's own reader (`web/src/data/xlsx.ts`), and one sample is opened in LibreOffice.
- **PDF:** the browser's print to PDF (`window.print()`, `@page { size: A4 }`, `thead { display:
  table-header-group }`), as the nota print already does. Revisit with jsPDF (lazy-loaded) only if reliable
  "page X of Y" on phones is required.

## Added on 8 Dec 2026 (after the planned phases)

| Addition | State | Where |
|---|---|---|
| Paper nota mode in the till (decision 282) | Built; reviewed on Opus in five rounds, every confirmed finding fixed with a test | `web/src/hal/Kasir.tsx`, `web/src/data/keranjang.ts`, `0400_aksi_nota.sql` (`simpan_nota_kertas`), `web/test/nota-kertas.test.tsx` |
| Store brand and per-store nota message (decision 283) | Built; Opus review found no bug | `toko.merek_cetak` / `toko.pesan_nota`, snapshot on each nota, `packages/kontrak/src/cetak.ts`, `web/src/hal/PengaturanNota.tsx` |
| Money-screen safety round (decision 281) | Signed off | `web/src/komponen/niat.ts` and the screens that use it |
| Screen and dialog enter animations (from the owner's other app, adapted) | Built; reviewed | `web/src/komponen/gerak.ts`, `useGerak.ts`, `web/src/gaya/app.css` |
| Emulator dress rehearsal of a full selling day | Built; all figures reconcile | `tests/emu/gladi.test.ts` |
| Fake backend keys saved actions by key alone, as the database does | Fixed | `web/src/data/palsu.ts` (`kunciTetap`) |
| Both stores start on Sun 3 Jan 2027; the two-store cart (decision 284): one press, two notas, payment, discount and ongkir per store | Built. Database half: Opus review, no bug. Screen: Opus review found 7 points, all fixed with tests, re-check passed | `0400_aksi_nota.sql` part 4, `db/tests/keranjang.test.ts`, `web/src/hal/Kasir.tsx`, `web/src/data/keranjang.ts`, `web/test/kasir-dua-toko.test.tsx` |
| First practice release on Google (8 Dec, started early) | Green on the 8th run (Rilis #8): tests on PostgreSQL 16 and 18, database, tables, rules, five functions, the app and the smoke test. Next: the owner's trial checks, the count-link check (release guide Part 2 step 7), the production project's setup | `.github/workflows/`, `docs/release-guide.md` (block 3b added) |

Open follow-ups:
- Two-store cart: faktur pajak type and manual price are single-store only; a part total of 0 gives an unhelpful
  message; a held cart of a store that is not selling yet makes Simpan do nothing without a message (old behaviour).
- The second store has no unpaid tempo notas from 2026 (owner, 9 Dec 2026): its opening load is stock and float only;
  the opening-balance tool's "loaded in neither store" rule for such rows stays as it is.
- [8 Dec] The release guide, templates notes, proposal, spec and the consultant's Indonesian question sheet (`docs/pertanyaan-konsultan-pajak.md`) now state that the second store starts on 3 Jan. Still old: the texts and Cek rules built into the Excel templates (`tools/templat/build_templates.py`, store 2 limit 31 Jan, first selling day 1 Feb) and `docs/formulir-konsultan-pajak.docx` / `.pdf`; regenerate them after the owner decides.
- Print the brand font on the real 80 mm printer during the Google trial (21 to 23 Dec).
- Paper mode: the device's tier and discount checks use today's prices (the database decides at the paper date).
- `_aksi_tarik_tautan_hitung` has no status check.
- Live Claude call test for the chat count during the Google trial.

## Added on 9 and 10 Dec 2026

| Addition | State | Where |
|---|---|---|
| Grouped sidebar, price tiers, brand, harga modal, ekspedisi, FIFO for both stores, Barang screen, quick Kasir bar | Built and reviewed (see the decision rows up to 290) | spec decisions 286 to 290 |
| Stock count typed on the PC, without phone links (decisions 291, 292): any counter may revise any area, selling units, the database refuses a send based on an outdated count | Built; three Opus reviews, findings fixed with tests; the last two commits tested, not re-reviewed | `0460_aksi_opname.sql` (`kirim_hitung_pc`), `web/src/hal/HitungPc.tsx` |
| Kasir: entry locked while a send is in doubt; "Periksa" remembers the store of the send | Built; Opus re-check found one bug of mine (hook order), fixed with a test | `web/src/hal/Kasir.tsx` |
| Pelanggan screen (list, add, edit, owner's terms) | Built; Sonnet review, findings fixed | `web/src/hal/Pelanggan.tsx`, `PelangganForm.tsx` |
| Practice release of 10 Dec | Green (82c98e6). A removed connector field failed one run: released operations only gain fields, old ones are `@retired` (rule in `CLAUDE.md`) | `rilis.yml` |
| Owner screens "Pengaturan toko" and "Pengaturan pajak" (decision 293) | Built; Opus review, findings fixed with tests; on the practice app | `web/src/hal/PengaturanToko.tsx`, `PengaturanPajak.tsx` |
| "PIN" screen and the 5-minute sign-in rule for setting a PIN (decision 294) | Built; Opus review and re-check, signed off; on the practice app | `web/src/hal/Pin.tsx`, `functions/src/pin.ts` |
| Filters on Riwayat and Pembelian | Built; Sonnet review, findings fixed; on the practice app | `web/src/komponen/SaringDaftar.tsx` |
| Owner screen "Anggota toko" (decision 295): role change, switch off/on | Built; Opus review, findings fixed with tests | `web/src/hal/Anggota.tsx` |
| Customer import screen (`impor_pelanggan`) | Built; Opus review, findings fixed with tests, fixes not re-reviewed | `web/src/hal/PelangganImpor.tsx` |
| Owner screens "Sesi kas" and "Kartu stok" | Built; reviewed | `web/src/hal/SesiKas.tsx`, `KartuStok.tsx` |
| Number separators (thousand dots) in the money fields | Built; reviewed | `web/src/komponen/KotakUang.tsx`, `web/src/data/uang-ketik.ts` |
| Purchase item picker with search | Built; reviewed | `web/src/hal/FormPembelian.tsx` |
| Kasir "Harga manual" dialog: modal, bound to its line, scanner guard | Built; reviewed | `web/src/hal/Kasir.tsx`, `web/src/data/pindaian.ts` |
| Price list download (the bulk price update goes through the Barang import) | Built; reviewed | `web/src/data/daftar-harga.ts`, `web/src/hal/BarangImpor.tsx` |
| `catat_coretax` action and `VTugasCoretax` (decisions 298, 299) | Built; reviewed | `db/migrations/0400_aksi_nota.sql`, `dataconnect/schema/schema.gql` |
| Coretax screens: "Catat Coretax" form and owner screen "Tugas Coretax" | Built; reviewed, findings fixed with tests | `web/src/komponen/CatatCoretax.tsx`, `web/src/hal/TugasCoretax.tsx` |
| Owner screen "Keputusan PPN masukan" (`putuskan_ppn_masukan`) | Built; reviewed, findings fixed with tests | `web/src/hal/KeputusanPpn.tsx`, `web/src/komponen/PutuskanPpn.tsx` |

Known and left as is: `_cek_pemanggil` reads the caller's membership before the store lock and does not lock it, so
an owner action already under way when another owner demotes that caller can still complete (a window of
milliseconds; the same result as if it had arrived just before). Reported by the review of decision 295, not
reproduced; it holds for every action, not only `ubah_keanggotaan`.

Also known and left as is:
- The Coretax number check lets zero-width characters through in SQL (the screen strips them).
- `MutasiSesiKas` has a limit of 2000.
- Coretax form: a kept intent of a nota reopens frozen until it is settled.
- Barcode scanner guard (`web/src/data/pindaian.ts`): a scanner slower than about 37 ms a character, or one that sends no Enter, is not caught.

Queue, in order: customer import; opening stock
with cost (waits for the owner's yes).

## Old stock first ("kembaran") and store-login tightening (owner, 11 Dec 2026)

Owner decisions (11 Dec, after the tax consultant's advice): the personal store's old stock (bought without faktur pajak) is sold
first through Toko kedua; when an item's old stock is gone the CV sells it with PPN. The full count of 30-31 Dec 2026 enters the
old stock as Toko kedua opening stock. Not built yet; each phase is one worker brief and goes through the review cycle
(stock and money logic; phase P is permission code and stays on the main session).

Settled:

| # | Decision |
|---|---|
| A | The database refuses a CV sale of a twin item while its Toko kedua twin still has stock (not only the screen). No faktur-pajak exception (the owner: such a request is almost never made). |
| B | The CV item keeps today's code; the old-stock item is the same code with `-P` appended (codes stay globally unique). The cashier types or scans the plain code. |
| C | A selling unit larger than the old stock left is filled from both: the old pieces first, the rest from the CV (two lines, two notas, the unit's price shared per base unit). Old stock reaches zero as fast as possible. |
| D | No yearly-turnover line for Toko kedua. |
| Price | Each store's item keeps its own price (the CV's may be higher); a sale that crosses the boundary shows two prices. |
| Logins | Five logins as role x store on Anggota toko, no new role: pemilik both; pemilik CV; pemilik Toko kedua; kasir both; kasir Toko kedua. |
| F | Customers and suppliers stay one shared list. |
| G | A kasir opens only notas they saved themselves (today a nota number is enough). |
| Fixes | The other store's overdue amount is no longer sent to a cashier (a yes/no warning only); the audit log shows a customer's identity number as the last 4 digits. |

Open design points for the spec text (main session, before phase K2): how the shared unit price is rounded in decision C so the
two lines add up to the unit's price in each store's own tariff; what Koreksi and Batalkan do to a pair of notas made by a split;
which roles may set a twin link (it names an item of each store, so: pemilik of both).

Phases:

| Phase | What | Who |
|---|---|---|
| P | **Done** (rev 3.29, 3.30, 3.32; decisions 301, 302, 304: the own-nota rule also on NotaByKunci, RiwayatHariIni and minta_cetak). Permission fixes: overdue warning without the amount; identity number masked in the audit read; nota reads by id or number limited for kasir to their own notas (G). Spec decision rows; tests that fail first. | main session, opus review |
| K1 | **Done** (rev 3.28; item template version 7 carries column O Kembaran). Twin link in the database: a nullable link on the Toko kedua item to its CV item (other store, same base unit, one-to-one), set by the item import (new column) and `simpan_barang` by a pemilik of both stores; Toko kedua set to `stok_minus = 'blokir'`; catalogue read carries the link. Tests. | opus worker |
| K2 | **Done** (also rev 3.33 and 3.34, decisions 305 and 306: what counts as old stock left). The guard (A) in `simpan_nota` / `simpan_keranjang` / `koreksi_nota` (`_cek_kembaran_jual`, `KEMBARAN_MASIH_ADA`, rev 3.31, decision 303), checked after the request's own stock moves so a cart that empties the old stock and takes the rest from the twin passes (C); paper notas exempt; races between two tills; Koreksi (only a higher twin quantity is checked) and Batalkan. Tests. Not in K2: the shared unit price of a unit split across both stores (open design point above). | opus worker |
| K3 | **Done** (`web/src/data/kembaran.ts`; three opus review rounds; typing rule: a number on the plain old-stock line is that unit's total, any other line sets itself). Kasir: one search result per twin pair, automatic split into two lines by stock, re-split and "see before save" after a stock refusal; fake backend twin. | sonnet worker, effort high, opus review |
| K4 | The two item import files from the owner's list (private, never committed), opening-count guide for 30-31 Dec, fresh practice load, owner trial. | main session |
| K5 | After the first selling day: routine count of twin items (spec decision 308: one shelf count, the difference is the old stock's while any is left). Stock logic: Opus worker and the full review cycle. | Opus worker |

## Financial statements per store (owner, 12 Dec 2026; spec 8.6, rev 3.44, decisions 317-324)

| Phase | What | Due | State |
|---|---|---|---|
| L1 | New money kinds (`setoran_modal`, `terima_pinjaman`, `bayar_pinjaman`, `beli_aset`, `jual_aset`, `setor_pajak`; `kas_masuk_lain.sumber`, `kas_keluar_lain.utang_lama`), tables `aset_tetap`, `pinjaman`, `saldo_awal_neraca` with their actions, and the owner screen "Saldo awal neraca" plus the new kinds on Kas harian | before Sun 3 Jan 2027 | done 12 Dec: database, owner reads, Keuangan page, Uang pemilik (decision 325; 4 breaker rounds) |
| L2 | Expense categories with the fiscal mark (`kategori_biaya.fiskal`, `pasal`): the Biaya screen pulled forward from Phase 3 | January 2027 | to do |
| L3 | Commercial laba rugi, neraca, arus kas (views and reads) with the balance tests (8.6 point 9) | Q1 2027 | to do |
| L4 | Fiscal version (`koreksi_fiskal`, fiscal depreciation, PPh badan estimate) and the PP 55 recap (`pengaturan_pajak.rezim_pph`) | Q1 2027 | to do |
| L5 | Screens, Excel and print for the five statements | Q1 2027 | to do |

Rules: database work by Opus workers; each phase tried by `breaker` with throwaway tests (CLAUDE.md); the balance identity (Selisih 0) is the acceptance test of L3.

Open with the consultant: Toko kedua's regime in 2027 (the owner's 2026 personal turnover passed Rp 4.8 billion, which may end PP 55 for 2027); whether commission is a cost at sale or at payment; how the CV's opening stock enters its equity (question 10).

## Admin back office (owner, 15 Dec 2026)

Owner request (15 Dec): one back-office "admin" account that does the CV's administration (purchases with a purchase order
and its realisation, the check of input faktur pajak against supplier and freight invoices, operating expenses) and the
payroll slips of the employees of **both** stores, so the cashiers only sell. The admin account is never used at the till
and is not mixed with the selling logins. Owner answers (15 Dec): the admin starts about mid-January 2027 (when the CV
becomes PKP), so this is built on its own branch and is **not** part of the 3 Jan release; expenses are paid from the CV's
office cash ("kas CV") or its bank account; the owner approves each PO, a realisation that matches its PO needs no further
approval and a difference does; the admin makes the slips for the employees of the CV and of Toko kedua.

This reverses the 11 Dec "no new role" line above (Logins): a fifth role is added. Spec revision 3.47, decisions from 328.

### Design (orchestrator, 15 Dec)

**Role `admin` (per store membership, like every role).**
- New value `admin` in `keanggotaan_toko.peran`. It is in no till action: no drawer session, nota, payment at the till,
  stock adjustment, count, item or price change, member or setting change. It has no PIN and approves nothing.
- New store setting `toko.admin_penuh boolean NOT NULL DEFAULT false` (owner, Pengaturan toko): where it is on, an admin
  member may do the purchase, faktur and expense work of that store; where it is off (Toko kedua), the admin may only do
  payroll there. Default off, so nothing opens by itself; the owner turns it on for the CV.
- Admin actions that already exist (stores with `admin_penuh`): `simpan_supplier`, `simpan_syarat_supplier`,
  `catat_faktur_masukan` (record and cancel), `simpan_pembelian` (an approved PO covers it, A4; otherwise the existing
  `pembelian` approval, as the senior path), `simpan_pembagian_ongkir` and `bayar_supplier` (with the existing owner
  approvals of those kinds), `minta_persetujuan` (for those kinds). Corrections and reversals of purchases, freight bills
  and payments, and `putuskan_ppn_masukan`, stay with the owner.
- Reads: class pembelian and class pajak gain `admin` where `admin_penuh`; new class `admin` (pemilik, or admin where
  `admin_penuh`) for kas, expenses and PO; new class `gaji` (pemilik, or admin of that store) for employees and slips.
  Every operational read is reviewed: an admin reads no nota, drawer or sales data.
- Screens: an admin opens on its own home page `/admin` (work lists: PO waiting, faktur not checked, expenses, slips);
  no Kasir, no F7 quick till, no Kas harian; `tokoJual` excludes admin; the menu shows only the admin items.

**A2 faktur check.** New column `faktur_masukan.npwp_penjual` (nullable, as typed). New append-only table
`cek_faktur_masukan` (the standing faktur row, `hasil` `cocok` | `beda`, `catatan` required for `beda`, who, when);
action `cek_faktur_masukan` (pemilik, admin). View `VCekFaktur` (class pajak): per purchase and per freight bill,
invoice side (number, date, supplier NPWP, DPP and PPN as computed at entry) beside the faktur side (number, date, NPWP,
DPP, PPN as typed), the differences computed by the database, and a status `menunggu_faktur` | `belum_dicek` | `cocok` |
`beda`. A cancelled-and-replaced faktur needs a new check. Screen "Cek faktur pajak" with tabs Supplier and Ekspedisi.

**A3 office cash and expenses.** New money place `kas` (a store's office cash, apart from the till drawer; no session) in
`mutasi_uang.tempat` and `pembayaran_supplier.tempat`. New kind `pindah` (two rows, minus on the source, plus on the
destination; not a cash flow) through `pindah_uang {dari, ke, jumlah, catatan}`, owner only, between laci (today's open
session), kas and rekening. `catat_uang_pemilik` may put owner money into kas. New action `catat_biaya {tempat: kas |
rekening, kategori_biaya_id, jumlah, penerima, nomor_bukti, catatan, persetujuan_id}` (pemilik, admin with
`admin_penuh`) writes a `biaya` row and its category tag in one action. The kas balance may never go below zero
(`SALDO_KAS_KURANG`, checked under the store lock). `bayar_supplier` may pay from kas. The planned Biaya actions
(`simpan_kategori_biaya`, `tandai_kategori_biaya`, file `0470_aksi_biaya.sql`) are built now for pemilik and admin; the
fiscal marks of L2 stay owner-only and later. Spec 8.6: the neraca's Kas is laci plus kas.

A3 detail (orchestrator, 15 Dec; spec rev 3.49, decisions from 337):
- **Place `kas`.** Allowed in `mutasi_uang` and `pembayaran_supplier`; no session (the session rule stays "exactly when
  laci"). Only these kinds may sit on kas: `pindah`, `biaya`, `bayar_supplier`, `setoran_modal`, `terima_pinjaman`,
  `bayar_pinjaman`, `setor_pajak` (hard rule in `_cek_mutasi_uang`). `setor_bank` stays laci to rekening only (its sign
  rule now names both places, so kas is refused, not forced positive). Only pemilik and admin (where `admin_penuh`) write
  kas rows; a kasir_senior choosing kas is `PERAN_TIDAK_BOLEH {kolom: 'tempat'}`. Kas before the store's `mulai_jual`
  is `BELUM_MULAI_JUAL`, as rekening. Kas starts at 0 (no opening field): the owner funds it with `pindah_uang` or owner
  money.
- **Balance.** `_saldo_kas(toko)` = sum of the store's kas rows. Every action that writes a minus kas row checks it under
  the store lock first: `SALDO_KAS_KURANG {saldo, jumlah}` (new code). `_cek_mutasi_uang` repeats it as a hard rule, so
  no writer can take kas below 0.
- **Transfer.** New insert-only table `pindah_uang` (store, `dari`, `ke`, `jumlah` > 0, `catatan`, who, when, request
  id) and `mutasi_uang.pindah_uang_id`. Kind `pindah` exactly when the link is set; the row's store, place and signed
  amount must match its header (minus on `dari`, plus on `ke`); one row per header and place. One side is always kas;
  laci to rekening stays `setor_bank`. A laci side needs that store's open session (the existing laci rules). Action
  `pindah_uang` is owner only (the admin never touches laci; a top-up is the owner's call). No reversal: a wrong
  transfer is undone by a transfer back.
- **Expense.** `catat_biaya` writes one `biaya` row (minus, kas or rekening) and its `kategori_mutasi_uang` row in one
  action. New nullable columns `mutasi_uang.penerima` (1..80) and `nomor_bukti` (1..40), `biaya` rows only. The category
  is required, active and of this store (`KATEGORI_TIDAK_DITEMUKAN`). Dated by the database clock (today, WIB). An
  admin's expense above `toko.batas_kas_keluar_bebas` needs an approved request of a new kind `biaya`: asked by the admin
  (or owner), decided by the owner only, bound to the exact payload (key `muatan`, as the purchase kinds), 30 minutes.
  Not `kas_keluar`: a senior may decide that one, and it binds only the amount.
- **Cancel.** `batalkan_biaya {mutasi_uang_id, alasan}`, owner only: one mirror row (kind `biaya`, plus, same place,
  new column `mutasi_uang.membalik_mutasi_id`, at most one per row), dated today; reports read it as a negative expense
  in its own period under the original's category. Only a kas or rekening `biaya` row that is not itself a reversal.
- **Categories (0470).** `simpan_kategori_biaya` and `tandai_kategori_biaya` as spec 2799, for pemilik and admin (where
  `admin_penuh`). An admin may tag only kas and rekening rows (a laci row is drawer data: `PERAN_TIDAK_BOLEH {kolom:
  'tempat'}`).
- **Owner money and supplier payments.** `catat_uang_pemilik` takes `tempat` kas. `bayar_supplier` takes kas for pemilik
  and admin; its reversal puts the money back on kas.
- **Reads (new class `admin`: pemilik, or admin where `admin_penuh`).** `SaldoKasKantor` (view `VSaldoKas`), `MutasiKasKantor`
  (kas rows with category, penerima, nomor_bukti, the transfer's other side), `BiayaKantor` (biaya and kas_keluar_lain on
  kas and rekening, newest category, fixed filter in the operation), `KategoriBiayaToko`. The owner's view of all places
  stays `LaporanPengeluaranNilai`.
- **What must not mis-count.** `VLaporanPengeluaranNilai` leaves out `pindah` (as `setor_bank`); `VSesiKas` gets a column
  `pindah` so modal plus the columns still equals `uang_seharusnya`; `_ringkasan_sesi` and the closing paper name the
  transfer; spec 8.6: neraca Kas = laci plus kas, `pindah` is not a cash flow, Beban usaha includes kas and rekening
  `biaya`.
- **Screens.** `/kas-kantor` (pemilik, admin): balance, ledger, "Pindah uang" (owner). `/biaya` (pemilik, admin): list,
  "Catat biaya" (asks the owner's approval above the limit, like the purchase path), change category, a Kategori tab.
  UtangSupplier and the owner's money card offer "Kas kantor". KasHarian shows a laci transfer as its own line. Laporan
  pengeluaran: Tempat filter and labels know kas. Admin home tiles: kas balance, this month's expenses. Menu for both.

**A4 purchase order.** Tables `pesanan_pembelian` (store, number `<awalan>-PO-<YYMM>-<n>`, supplier, date,
`harga_termasuk_ppn`, note, who) and `baris_pesanan_pembelian` (item, selling unit, qty, unit price), both insert-only, and
an append-only event table for the decision, cancel and close. Actions `simpan_po` (admin, pemilik), `putuskan_po`
(owner: approve or reject, no expiry, from the phone), `batalkan_po` (before any receipt), `tutup_po` (the rest is not
coming). `simpan_pembelian` takes an optional `po_id` and per line `po_baris_id`; the database checks same store and
supplier, PO approved and open, same item, unit and price basis, qty not above what is still open (active purchases only,
so a correction or reversal gives the quantity back) and price not above the PO price. When every line passes, an
admin's purchase needs no approval; any difference (more qty, higher price, a line not in the PO) needs the owner's
`pembelian` approval. Print the PO on A4 with the store letterhead. The realisation form opens pre-filled from the PO.

A4 detail (orchestrator, 15 Dec; spec rev 3.50, decisions from 352; facts from the A4 map: approvals expire after 30
minutes and are used once, so a PO decision is its own action and event table, not an approval kind; only notas are
numbered today; no letterhead A4 print and no amount-in-words helper exist):
- **Tables (all insert-only).** `pesanan_pembelian` (store, `nomor` unique per store `<awalan_nota>-PO-<YYMM>-<n>` with
  `n` = this store's POs of that month + 1 under the store lock, supplier, `tanggal` = today WIB, `harga_termasuk_ppn`,
  `catatan`, the estimate `total` from `hitung_pembelian` with the supplier's PKP at that time, who, when, request id);
  `baris_pesanan_pembelian` (PO, store, `urutan`, item, `satuan_jual_id`, `qty`, `qty_dasar`, `harga_satuan`, as a
  purchase line); `kejadian_po` (PO, store, `jenis` `disetujui` | `ditolak` | `dibatalkan` | `ditutup`, `catatan`, who,
  when; at most one `disetujui`, and at most one ending row (`ditolak`, `dibatalkan`, `ditutup`) through a unique
  `po_akhir` column as `kejadian_opname.opname_akhir`). New column `baris_pembelian.po_baris_id` and
  `pembelian.po_id` (nullable).
- **Status (computed, one helper used by every action and the view).** `menunggu` (no event), `ditolak`, `dibatalkan`,
  `disetujui` (open), `selesai` (approved, every line's received base qty >= ordered), `ditutup`. Received = sum of
  `qty_dasar` of the linked lines of ACTIVE purchases (no reversal row; not replaced), so a correction or reversal gives
  the quantity back.
- **Actions.** `simpan_po {supplier_id, harga_termasuk_ppn, catatan, baris[{barang_id, satuan_jual_id, qty,
  harga_satuan}] (1..150)}`: pemilik, admin (where `admin_penuh`); the owner's own PO is approved in the same action
  (a `disetujui` row). `putuskan_po {po_id, keputusan disetujui|ditolak, catatan}`: pemilik only, no expiry, from the
  phone. `batalkan_po {po_id, alasan}`: pemilik, admin; only before anything is received and while not ended.
  `tutup_po {po_id, alasan}`: pemilik, admin; an approved PO whose rest is not coming. Codes: `PO_TIDAK_DITEMUKAN`,
  `PO_SUDAH_DIPUTUSKAN`, `PO_TIDAK_TERBUKA {status}`, `PO_SUDAH_DITERIMA` (cancel after a receipt), `PO_TIDAK_COCOK
  {kolom, baris}`.
- **Realisation.** `simpan_pembelian` (and the Koreksi `pengganti`) take optional `po_id` and per line `po_baris_id`
  (the shared reader `_baca_muatan_pembelian`). With `po_id`: same store, same supplier, same `harga_termasuk_ppn`, PO
  status `disetujui` (else `PO_TIDAK_TERBUKA`/`PO_TIDAK_COCOK`); a linked line must be a line of that PO with the same
  item and unit (`PO_TIDAK_COCOK {kolom: 'po_baris_id', baris}`). The purchase "matches" when every line is linked,
  each line's qty is at most the line's open qty and its price at most the PO price. A matching purchase of an admin
  or kasir_senior needs no `pembelian` approval; any difference (more qty, a higher price, an unlinked line) needs it
  as today. The owner never needs one. Under the store lock (two receipts of one PO race on the open qty).
- **Reads (class pembelian).** View `VPo` (header, status, totals ordered/received, the store's letterhead fields for
  the print: `nama_nota`, alamat, telepon, NPWP when PKP) and `VPoBaris` (ordered, received, open per line); reads
  `DaftarPo($toko, $status, $dari, $sampai, $batas, $lewati)`, `DetailPo($toko, $id)`; the owner's phone list reads
  the waiting POs.
- **Screens.** `/po` list (status filter) and `/po/baru` form (as the purchase form, without payment and faktur);
  `/po/:id` detail with lines ordered/received/open, Batalkan, Tutup, Cetak, and "Terima barang" opening the purchase
  form pre-filled from the open lines (`formDariPo`). The owner decides on `/persetujuan` (a section "PO menunggu",
  Setujui/Tolak). Print A4 with the letterhead and the total in words (new `terbilang` helper in packages/kontrak, used
  again by A5). Admin home tiles "PO menunggu persetujuan" and "PO terbuka". Menu "Pesanan pembelian (PO)" for pemilik
  and admin.

**A5 payroll.** Tables `karyawan` (store, name, position, start date, monthly base pay, attendance pay per day, active)
and `slip_gaji` (store, employee, period `YYYY-MM`, working days, days present, base pay, attendance pay per day,
`uang_kehadiran` = days present x rate computed by the database, insentif, other additions and deductions with a note,
PPh 21 as typed, total; insert-only; one active slip per employee and period; a wrong slip is cancelled and made again).
Actions `simpan_karyawan`, `simpan_slip_gaji`, `batalkan_slip_gaji`, `bayar_gaji {slip_id, tempat kas | rekening,
persetujuan_id}` writing new money kind `gaji` (negative, kas or rekening; Operasi in the cash flow) with a new owner
approval kind `gaji`. An employee belongs to one store and is paid from that store's money (the two stores never mix).
Print the slip on A4 with the amount in words. PPh 21 and BPJS go to the tax consultant (new questions); until answered
PPh 21 is a typed line, default 0.

A5 detail (orchestrator, 15 Dec; spec rev 3.51, decisions from 372; facts from the A5 map: money kinds live in one list
in `_cek_mutasi_uang` (0040) with a second list for kas; rekening has no balance; an approval belongs to one store and
`muatan` binds the whole payload; `_cek_senior_pembelian` already says an admin without `admin_penuh` "does payroll
only"; no employee table exists; `pengguna` is logins only and is not reused):
- **Who.** Payroll is the one admin job that does NOT need `admin_penuh`: any `admin` member of a store (and the pemilik)
  may keep that store's employees and make, cancel (unpaid) and pay (with approval) its slips. kasir, kasir_senior and
  konsultan neither write nor read anything of payroll. A person in both stores acts per store (ctx `toko_id`); nothing
  of one store names the other's employee, slip or money (row rules).
- **`karyawan`** (editable, audited): store, `nama` (1-100), `jabatan` (optional), `tanggal_masuk`, `gaji_pokok` and
  `uang_hadir_per_hari` (whole rupiah >= 0), `aktif`, `catatan`. The store never changes. `simpan_karyawan {versi,
  karyawan: {id|null, ...}}` (pemilik, admin). A slip copies the amounts it used, so an edit never changes a past slip.
- **`slip_gaji`** (insert-only): store, employee, `nomor` unique per store `<awalan_nota>-GJ-<YYMM of periode>-<nnn>`
  (count of the store's slips of that period + 1 under the lock), `periode` 'YYYY-MM' (not before 2026-12, not after next
  month WIB), `hari_kerja` 0-31, `hari_hadir` 0..hari_kerja, `gaji_pokok`, `uang_hadir_per_hari`, `uang_kehadiran` =
  hari_hadir x rate (row rule), `insentif`, `tambahan` + `tambahan_catatan`, `potongan` (e.g. kasbon) + `potongan_catatan`
  (a note is required when the amount is above 0), `pph21` (typed, default 0), `total` = gaji_pokok + uang_kehadiran +
  insentif + tambahan - potongan - pph21 (row rule; below 0 refused), `catatan`, who, when. `simpan_slip_gaji` (pemilik,
  admin) takes the amounts (pre-filled on screen from the employee; may be typed, e.g. a part month) and `total_tampil`
  (must equal the computed total, as purchases). The employee must be of this store and active. One active slip per
  employee and period: refused `SLIP_GAJI_SUDAH_ADA {slip_id, nomor}` under the lock, with a row rule as backstop.
- **`slip_gaji_batal`** (insert-only, one per slip): `batalkan_slip_gaji {slip_id, alasan, sudah_dibayar}` (the status the screen showed; a mismatch is refused, decision 382). Unpaid: pemilik or admin.
  Paid: pemilik only, and the same action writes the payment's mirror row (kind `gaji`, plus, `membalik_mutasi_id`,
  same place, dated today). Then a new slip for that period may be made.
- **Payment.** New money kind `gaji` (minus; kas or rekening, never laci; mirror plus as `biaya`'s), new column
  `mutasi_uang.slip_gaji_id` (required for `gaji`, same store; at most one non-reversal row per slip).
  `bayar_gaji {versi, slip_ids [1..200], tempat 'kas'|'rekening', persetujuan_id?}`: all slips of this store, active,
  unpaid, total > 0; one row per slip (penerima = employee name, nomor_bukti = slip nomor), dated today; kas checked for
  the sum (`SALDO_KAS_KURANG`). pemilik pays directly; an admin always needs the owner's approval of new kind `gaji`
  (owner-only decide, bound to the exact payload with `muatan`, `nilai_banding` = the sum, 30 minutes): one approval per
  store per batch, so a month's pay is one PIN per store. Codes: `KARYAWAN_TIDAK_DITEMUKAN`, `KARYAWAN_TIDAK_AKTIF`,
  `SLIP_GAJI_TIDAK_DITEMUKAN`, `SLIP_GAJI_SUDAH_ADA`, `SLIP_GAJI_SUDAH_DIBATALKAN`, `SLIP_GAJI_SUDAH_DIBAYAR`.
- **Reports.** `VLaporanPengeluaranNilai` shows `gaji` as category "Gaji" (cancel as a minus in its own period); spec
  8.6 laba rugi: Beban gaji. Paying the withheld PPh 21 stays the existing `setor_pajak` 'pph21'.
- **Reads (new class `penggajian`: pemilik, or admin; check field and @redact as class admin).** `DaftarKaryawan`,
  `SlipGajiPeriode` (view `VSlipGaji`: status `belum_dibayar` / `dibayar` / `dibatalkan`, payment place and date),
  `DetailSlipGaji` (with the store letterhead; NPWP only while PKP, as VPo). `PersetujuanMenungguPemilik` adds `gaji`.
- **Screens.** `/karyawan` (list, add, edit, active switch). `/gaji` (pick period; each active employee with slip status;
  "Buat slip" form pre-filled, live total; slip detail; "Batalkan slip"; "Cetak slip" A4 with letterhead, lines, total,
  Terbilang, "Diterima oleh" / "Disetujui oleh"; "Cetak semua" one slip per page; "Bayar gaji": tick unpaid slips, kas or
  rekening, total; the admin's approval dialog keterangan "Gaji <periode> · N slip · Rp <total> · <tempat>"). Owner's
  `/persetujuan` shows a `gaji` request with each slip's number, name and amount. Admin tiles "Slip gaji bulan ini" (made
  / unpaid). Menu "Karyawan" and "Gaji karyawan" for pemilik and every admin, also where `admin_penuh` is off (there the
  admin sees only these). Tests use invented names and amounts only.

### Phases

| Phase | What | Who | State |
|---|---|---|---|
| A1 | Role `admin`, `toko.admin_penuh`, action matrix and read classes, admin home and menu, no till; spec rev 3.47 | main session (permissions); tests by an Opus worker; Opus review | done (08fbda9..8940a67; all checks pass; final Opus re-checks: ship) |
| A2 | Faktur check (table, action, view, screen) | Opus worker (DB), worker (screen); breaker | done (7b5a5a0, 20dd670; all checks pass; Opus re-checks: ship) |
| A3 | Office cash `kas`, `pindah_uang`, `catat_biaya`, expense categories, reads, screens | Opus worker; breaker (money) | done (a415d4f, d660cfb, a8c6d04 + re-check fixes; all checks pass; Opus re-checks: ship) |
| A4 | Purchase order and its realisation | Opus worker; breaker (money, stock) | done (a5ce0d1, 76b5fd3 + five re-check rounds; all checks pass; last Opus re-check: ship) |
| A5 | Employees, payroll slips, payment, print | Opus worker; breaker (money) | done (review: 3 web fixes, decision 382) |

A1 review notes (15 Dec): reviews found and fixed (each with a test that failed first) the admin's reach into the other store
through the shared supplier record: edits, the Barang K link, a rename that orphaned waiting items, the faktur NPWP fill and
the purchase PKP fill. The rule now (decision 330): a caller who is not the owner never writes the shared supplier row while
another store uses the supplier (`_supplier_dipakai_toko_lain`); it covers a kasir_senior with `pembelian_oleh_senior` too.
Also fixed: a member who is kasir in one store and admin in the other kept losing the cart on a store switch; an admin's
restored drawer request. Accepted: the two fills lock only their own store (a first use in the other store at the same moment
is not serialized); the owner may approve a purchase that the PKP rule then refuses at save (the approval request does not
read the supplier); /galat and /riwayat-perubahan show the refusal to an admin, as to other roles that may not open them.

A2 review notes (15 Dec): fixed with tests: a faktur cancel now names its faktur (decision 336); admin tiles per tab over a
4-month window; the consultant's menu item; tab on return; page dedupe. Accepted (all older than A2 or needing very unlikely
timing): checks and faktur rows are ordered by their transaction's start time, so a write overtaken by two others during a
stall can look older (`_faktur_berlaku`, newest check); offset paging past 500 rows can skip a row that leaves the filter
between two page reads; the purchase detail reads 10 faktur rows, so a purchase with 11+ receive/cancel rows shows no
standing faktur there; the audit row of a named cancel does not repeat the named id (the new row copies the cancelled
faktur's number and amounts). The smoke test's file-chooser step (step 17) misses its 5 s wait when other test runs load the
machine: run uji:web alone, in the foreground.

A3 follow-up (owner, 15 Dec: "biasa kas harian 300rb, disiapkan cash oleh kasir"): the cashier prepares about Rp 300,000
a day from the drawer for the office cash, so kasir and kasir_senior may also do `pindah_uang` laci to kas (only that
direction, own open session); above `batas_kas_keluar_bebas` it needs a new owner-only approval kind `pindah_uang`, bound
to the payload (decision 348). The PWA's single bundle passed workbox's 2 MiB precache limit with A3; the limit is raised to
4 MiB (web/vite.config.ts). To do later: split the back-office routes into their own chunks.

A3 review notes (15 Dec): fixed with tests that failed first: a transfer header with one row only (deferred pair check,
decision 349); a cashier moving more than the drawer holds into kas (SALDO_LACI_KURANG, decision 350); splitting a cashier
transfer round the free limit (a per-store daily free total, decision 351); the owner approving an expense without seeing
its place, category, payee, receipt or note (list and PIN dialog); Ubah kategori on a switched-off category; a failed
category-name read never retried. Accepted: an admin's expenses stay limited per expense, not per day (several small
expenses a day are normal; every row is in Biaya); catat_kas_keluar may still take the drawer below 0 (older rule; the count
at closing shows it); an approval decided by someone made pemilik and later demoted still works (as the purchase kinds); a
commit-time pair error has no daftar_galat row (a backstop that only fires on a bug).

A4 review notes (15 Dec): fixed with tests that failed first: the supplier's PKP flag or a unit's isi changed after the PO
was approved still matched (the PO now keeps both; a change is a difference, decisions 359-360); a nota or receipt dated
before the PO matched (decisions 361, 368); a Koreksi dropped the PO link (decision 362) and, in four later rounds, moved
received quantity off the PO by unlinked splits, unit changes, two PO lines of one item, and an over-receipt hidden by the
open-quantity clamp, each letting an admin receive the same goods again without approval. Final rule (decision 371): a
Koreksi may never lower any PO line's received base quantity (unclamped); lowering a PO receipt is cancel and re-enter
(the cancel takes the goods out of stock and gives the quantity back together). Screen fixes: Koreksi carries the PO link,
decision results and refusals always shown, exact quantity compare, A4 print Subtotal and PPN. Accepted: a matching receipt
lets the admin or senior choose cara bayar, jatuh tempo and faktur without the owner seeing them (paying keeps its own
approval); a linked decrease on an over-received line is also refused (stricter than needed; cancel and re-enter); the
senior has no PO menu item (receives through the PO link only).

Order: A1, A2, A3, A4, A5; all on branch `claude/exciting-curie-z4kqtw`, merged after the first selling day on the owner's
word, then practice release for the admin's trial, production before mid-January. Owner steps later: create the admin
login, add it as member (CV: admin; Toko kedua: admin), turn on `admin_penuh` for the CV, make the expense categories.

## Projects and commissions (owner, 21 Dec 2026)

Owner request (21 Dec): record for which **project** a sale is made ("tukang Bang Andi buys for the house of Bang Adib"),
so a commission can be worked out per tukang per project; the commission never shows on the buyer's struk (the house owner
pays a price that already holds it); the profit figures show commission as its own deduction; the CV withholds PPh 21 on
each commission with a clear record; a sortable list of commissions per day, week, month and year.

Owner answers (21 Dec): the commission is the **price difference** between what the buyer pays (standard price, or a price
the cashier raised: "kadang ada tukang minta untuk naikkan harga") and the tukang's own tier price; it is for certain
tukang, but the cashier must be able to give one easily, also to a tukang who is not a regular; PPh 21 is **withheld from**
the commission; the commission is usually **paid at once from the drawer** when the nota is made, so payment is part of
the first release; whether the PPN inside the difference is carried by the tukang or by the store is a **setting**
(default: carried by the tukang); built in phases, the till part before the first selling day (3 Jan 2027).

What exists already (map of 21 Dec): `nota.komisi_penerima_id` / `komisi_jumlah` and step 14 of `simpan_nota` (a typed
amount, recipient must have `terima_komisi`); no control on the Kasir screen; the struk prints nothing about commission
(`cetak.ts`); `komisi_dibayar` is a cash-out kind without a recipient; `pengaturan_pajak.komisi_dasar_persen` (50),
`komisi_tarif_bp` (500), `komisi_kode_objek`; laba rugi line "Beban komisi" and neraca line "Utang komisi" are designed
(8.6, decision 323) and come with L3. Consultant questions 22 to 24 (when PPh 21 on commission is due, the object code,
commission on Toko kedua's sales) are not answered: the assumptions below are settings, not constants.

Spec revision 3.52, decisions from 383.

### Design (orchestrator, 21 Dec)

**Truth of the nota (unchanged rule).** A nota always shows the prices really charged and its total is the money really
received. A commission is never a hidden price: it is recorded on the nota (`komisi_*`), is an expense of that store when
the nota is sold (decision 323), and is paid out as its own recorded money row. It is only not printed.

**K1 Project.** New shared table `proyek` (like `pelanggan`, not per store): `id`, `nama` (1..80), `tukang_id` → pelanggan
(required; not Umum, not `jenis 'internal'`; fixed after creation), `pemilik_rumah` (free text ≤ 80, the house owner's name),
`alamat` (≤ 200), `catatan`, `aktif`, the usual created/changed columns; unique (`tukang_id`, lower(`nama`)). Action
`simpan_proyek {versi, proyek: {id | null, nama, tukang_id, pemilik_rumah, alamat, catatan, aktif}}` for every selling role
(kasir, kasir_senior, pemilik), audited. New nullable `nota.proyek_id`; the `simpan_nota` and `simpan_keranjang` payloads
gain the optional `proyek_id` per nota (an older device sends none). The project must exist (`PROYEK_TIDAK_VALID`); an
inactive project is only hidden from the picker, never refused. A project nota need not carry a commission (the tukang
buying at his own price has no difference), and a commission need not name a project.

**K1 Commission is computed, never typed.** For a nota with commission recipient R in store S:
- R's tier is `syarat_pelanggan_toko(R, S).tingkat_harga`, `standar` when there is no row. Only the owner sets a tier
  (`simpan_syarat_pelanggan`), so a customer the cashier has just registered is `standar` and earns only from a raised price.
- Per goods line (`jenis_baris 'barang'`; ongkir never counts): `dasar_i = bagi_bulat(qty_milli × harga_R_i, 1000)`, where
  `harga_R_i` is the price of that selling unit at R's tier at the nota's price time (Standar fallback as `_harga_berlaku`;
  a unit with no price at all gives `dasar_i = jumlah_i`, so no difference). `jumlah_i` is the line's net amount after its
  share of the nota discount (`hitung_nota`).
- `selisih = Σ (jumlah_i − dasar_i)`, netted over the nota (a line sold below R's price reduces it).
- `komisi = selisih` when the store is not PKP or `pengaturan_pajak.komisi_selisih_penuh`; otherwise
  `komisi = pecah_ppn(selisih, pajak).harga_jual` (the difference without its PPN). `selisih <= 0` → no commission.
- Pure function `hitung_komisi` in `0100_hitung.sql` with the twin `hitungKomisi` in `packages/hitung` (cross-check tests).
- Step 14: the payload keeps `komisi: null | {penerima_id, jumlah}`; the database computes the amount and refuses
  `KOMISI_BERUBAH {komisi}` when `jumlah` differs or the computed amount is below 1 (the device shows the new figure).
  Recipient: exists, active, not Umum, not `internal`, and equal to the project's tukang when the nota names a project,
  else `KOMISI_PENERIMA_TIDAK_VALID`. `terima_komisi` is **no longer required** to be named on a nota (owner: the cashier
  gives a commission easily); it stays the owner's mark of a regular commission tukang (shown first in the picker) and
  keeps its identity rule (decision 166).
- Two-store cart: each store's nota carries its own `proyek_id` and `komisi`, computed from its own lines; decision 284
  point (e) is replaced. Koreksi: the replacement is a normal save (computed again); an ended nota's commission drops out.
- New setting `pengaturan_pajak.komisi_selisih_penuh boolean NOT NULL DEFAULT false` (owner, with the other komisi settings).

Worked example (PKP, urutan_coretax, 12 % × 11/12): one line, buyer pays 111,000, R's price 99,900: selisih 11,100;
default: komisi 10,000 (PPN 1,100 stays with the store, which keeps 90,000 before PPN, as when selling at R's price);
`komisi_selisih_penuh`: komisi 11,100. Not PKP: 11,100 either way.

**K2 Payment with PPh 21.** New table `bayar_komisi`: store, recipient, date (WIB), `bruto` (> 0), the `dasar_persen`,
`tarif_bp` and `kode_objek` used, `pph21` (≥ 0), `neto = bruto − pph21`, `tempat` (`laci` | `kas` | `rekening`), the drawer
session for `laci`, optional `nota_id` (paid at the till for that nota), a snapshot of the recipient's name and identity
kind and number, note, who and when, and its cancellation. Balance per (store, recipient) = Σ `komisi_jumlah` of that store's
notas that have not ended − Σ `bruto` of payments not cancelled; it may be negative (a paid nota was ended later: the
excess is taken off the next payments by the same rule).
- Action `bayar_komisi {versi, penerima_id, bruto, tempat, nota_id | null, catatan, neto_tampil}`: `laci` for every selling
  role with an open session, `kas` and `rekening` owner only; `1 <= bruto <= balance` else `KOMISI_MELEBIHI_SALDO {saldo}`;
  `pph21 = bagi_bulat(bruto × dasar_persen × tarif_bp, 1,000,000)` from the tax row in force on the payment date;
  `pph21 > 0` needs a recipient with a 16-digit NIK or NPWP (`KOMISI_PERLU_IDENTITAS`); `neto_tampil` must equal the
  computed neto (`KOMISI_BERUBAH`); writes one `mutasi_uang` `komisi_dibayar` of −neto; no approval (the balance bounds
  it); payments of one recipient in one store are serialized. Twin `potongKomisi` in `packages/hitung`.
- Action `batalkan_bayar_komisi {versi, bayar_komisi_id, alasan}`: owner only; the plus mirror row at the same place, the
  payment and its PPh 21 leave every sum (the pattern of `batalkan_biaya`, decisions 345 and 382).
- `catat_kas_keluar` no longer takes `komisi_dibayar` (`KOMISI_LEWAT_MENU_KOMISI`): a commission payment always names
  its recipient. Old rows stay in the ledgers.
- Statements: "Beban komisi" is the accrued commission (bruto); "Utang komisi" = accrued − Σ bruto paid; the PPh 21
  withheld is "Utang pajak" PPh 21 until `setor_pajak` `pph21`. Assumption until the consultant answers: PPh 21 is due in
  the month of payment; rate = `komisi_dasar_persen` × `komisi_tarif_bp` (50 % × 5 % = 2.5 %); Toko kedua has its own
  tax row, so its rate can be set to 0.

Worked example: bruto 10,000, 50 %, 500 bp: pph21 = bagi_bulat(10,000 × 50 × 500, 1,000,000) = 250, neto 9,750.

**Reads.** `VProyek` (selling roles: the picker and the project list). Owner-only views (class as the margin report):
`VKomisiNota` (one row per nota that names a recipient or a project: date, number, status, buyer, project, recipient,
total, komisi, who saved it), `VBayarKomisi` (payments with bruto, PPh 21, neto, place, status, identity) and
`VSaldoKomisi` (per store and recipient: accrued, paid, balance).

**Screens.**
- Kasir: under the customer, "Proyek" (search by project or tukang; "Proyek baru" in place) and "Komisi untuk" (the
  project's tukang by default, or any customer; regular commission tukang first); the computed "Komisi" is shown to the
  cashier and never printed. After a nota with commission is saved: "Bayar komisi sekarang?" with bruto, PPh 21 and the
  amount the tukang receives; "Bayar dari laci" or "Nanti".
- "Proyek & Komisi" (menu, selling roles for the Proyek tab; owner for the rest): Proyek; Komisi (sortable columns, grouped
  per hari / minggu / bulan / tahun, filters tukang and proyek, totals, Excel); Pembayaran (list with PPh 21, pay an
  accumulated balance, cancel); Saldo per tukang.
- Laporan → Margin summary: "Komisi" and "Margin setelah komisi". Pengaturan pajak: the `komisi_selisih_penuh` switch.
  Kas harian: a commission row names its recipient.

### Phases

| Phase | What | Who | State |
|---|---|---|---|
| K1 | `proyek`, `simpan_proyek`, `nota.proyek_id`, `hitung_komisi` and its twin, step 14, the setting, views `VProyek` and `VKomisiNota`; spec rev 3.52 | Opus worker (DB); breaker (money) | **Done** (rev 3.52; breaker: ship; lock fix in K2) |
| K2 | `bayar_komisi`, `batalkan_bayar_komisi`, the `catat_kas_keluar` change, views `VBayarKomisi` and `VSaldoKomisi`, twin `potongKomisi` | Opus worker (DB); breaker (money) | **Done** (rev 3.53, decisions 389 to 399; breaker held on arithmetic, drawer, locks, stores; two rules tightened, decision 399) |
| K3 | Kasir: project and commission pickers, computed commission, pay at once; fake backend | worker at effort high; Opus review (till screen) | **Done** (decision 398: the device always names the recipient; `PajakKasir` read; "Bayar komisi sekarang?"; two Opus reviews, findings fixed with tests) |
| K4 | "Proyek & Komisi" screens, sortable grouped list, margin summary, the setting, Kas harian label | worker; reviewer | **Done** (page `/komisi`: Proyek, Komisi, Pembayaran, Saldo; Margin lines; `komisi_selisih_penuh` switch; Opus review: unknown-outcome double pay in Saldo fixed). Open: owner decision on a drawer limit for cashier-paid commissions; real-backend reads first run on the practice release |
| K5 (January / Q1) | Bukti potong PPh 21 sheet in the consultant's format, commission receipt print, laba rugi and neraca lines with L3 | after the consultant answers 22 to 24 | later |

### Review of 22 Dec 2026: what the bug hunt changes (rev 3.54, decisions from 400)

A hunt with a real browser, the emulators and a random database test found one release blocker (fixed: unused filters sent
as null found nothing) and the points below. Nothing of this feature has been released yet (the last release is 58dba88),
so its own views and operations may still be changed in place (until 60e719f); operations that exist at 58dba88 keep their fields and
variables (add beside them).

**Status 22 Dec 2026:** R1 to R4 are built and reviewed, merged into the default branch and released to practice (60e719f, 22 Dec 2026; not to production). From now on
the commission views and operations count as released: add beside them, never rename or remove. Left out on
purpose: R2c "Enter never skips the panel" (an Enter too many closes it and pays nothing; the commission stays in "Belum dibayar").
Added on the way: the newest payment in the lists and the dialog (decision 412). A second hunt found that two people could still pay one
commission from an old balance: a payment from the balance now names the balance it was shown (decision 413), and a nota's limit also
counts what was paid from the balance since the sale (decision 414). The permanent hunt: `npm run uji:acak` (new seeds every run).

**R1 Database and connector**
- R1a (400) **A payment that names a nota is bounded by that nota too**: `bayar_komisi` with `nota_id` takes at most
  `least(balance, komisi_jumlah of the nota - Σ bruto of his payments not cancelled that name it or a nota it replaced)`; above it
  `KOMISI_MELEBIHI_SALDO {saldo: <that limit, may be 0 or less>}`. Without `nota_id`: the balance, as before.
- R1b (401) **Commission to a business is held** (consultant question 22, interim rule): `bayar_komisi` to a recipient with
  `orang_badan = 'badan'` is `KOMISI_BADAN_DITAHAN {penerima_id}`, "Komisi untuk badan usaha belum bisa dibayar: menunggu
  jawaban konsultan pajak. Komisinya tetap tercatat."; checked right after the recipient is found. It stays in the balance.
- R1c (402) **The identity of a paid recipient is the owner's**: in `simpan_pelanggan` a customer who has a `bayar_komisi` row
  and a stored 16-digit NPWP/NIK is treated like a `terima_komisi` customer (jenis_identitas, nomor_identitas, nama,
  orang_badan: `UBAH_KHUSUS_PEMILIK`). The first entry of an identity stays open to the cashier.
- R1d (403) **Warnings when a paid commission is left behind**: `batalkan_nota` and `koreksi_nota` add a `peringatan`
  `KOMISI_LEBIH_BAYAR {penerima_id, nama, lebih}` when the old nota had a commission and the recipient's balance in the store is
  below 0 after the action: "Komisi <nama> sudah terbayar lebih Rp <lebih>. Kelebihannya dipotong dari komisi berikutnya."
- R1e (404) **Commission in a period follows the sale and the ending, each on its own date** (as `VPenjualanMargin`, spec 8.6,
  decision 323): new view `VKomisiMargin` (one row +komisi on `nota.tanggal`, one row -komisi on `kejadian_nota.tanggal` of the
  event that ended it; toko, tanggal, arah `jual`|`balik`, nota, nomor, penerima, jumlah) and the owner's query
  `KomisiMargin($toko, $dari, $sampai, $batas, $lewati)`. Margin's "Komisi" is minus the sum of its rows.
- R1f (405) **`VKomisiNota` names the project's tukang and says what was paid**: `tukang_id`, `tukang_nama` (the recipient, else the
  project's tukang), `dibayar_nota` (Σ bruto of payments not cancelled naming the nota), `berakhir_tanggal`. `KomisiNota`'s
  filter by person filters `tukang_id`. `VBayarKomisi` gains `nota_status`, `orang_badan` (the recipient's, now) and
  `dibatalkan_oleh_nama`.
- R1g (406) **Unpaid commissions for the till**: view `VKomisiBelumDibayar` (per store and recipient with balance >= 1:
  penerima_id, nama, orang_badan, identitas_lengkap, saldo, nota_terakhir = date of his newest nota with a commission that has not
  ended) and `KomisiBelumDibayar($toko, $batas, $lewati)` for the selling roles (never admin), newest first. No identity number
  and no other figure. It opens no new right: a kasir may already pay a balance from the drawer (decision 391).
- R1h (407) **Search ignores case**: new operations beside the released ones: `CariPelanggan($toko, $pola, $batas, $lewati)`
  (as `DaftarPelanggan`) and `CariPenerimaKomisi($toko, $pola, $batas, $lewati)` (never Umum, never internal, `terima_komisi`
  first, then nama), both with `pattern: {like: $pola, ignoreCase: true}` on nama and kode; `DaftarProyek` takes `$pola` the same way,
  an optional `$tukangAktif`, and `VProyek` gains `tukang_aktif` (active and not internal). New `ProyekById($toko, $id)`. The device sends `%text%`
  with `\`, `%` and `_` escaped.
- R1i (408) **Laporan pengeluaran names a commission**: category "Komisi" and the nota number of the payment for `komisi_dibayar` rows.
- R1j (409) The nota's audit row keeps how the commission was computed (tingkat, selisih, komisi) when there is one.

**R2 Till**
- R2a **The two rows cost no height**: with nothing chosen the pickers sit on the "Pelanggan" line; the total and Proses stay visible
  at 1366x768 and at 690 px height (sticky at the bottom of the panel).
- R2b (410) **The amount is not shown until asked**, because the house owner stands at the counter: the rows are named "Proyek"
  and "Tukang", the amount is behind "Lihat" (off again with every new cart), the panel after the sale is titled "Untuk tukang" and shows
  names and figures only after "Buka". The struk stays without any of it.
- R2c **Unpaid commissions**: on /komisi the non-owner gets a second tab "Belum dibayar" (R1g): name, balance, last nota, "Bayar"
  (drawer only) with the same dialog as Saldo. After "Nanti", a Koreksi or a paper nota the message says where: "Komisi <nama> belum
  dibayar. Bisa dibayar nanti di Proyek & Komisi." The panel survives Surat jalan and back; Enter never skips it.
- R2d **NIK in place**: a chosen tukang without NIK/NPWP is marked before the sale ("NIK/NPWP belum ada: komisi belum bisa dibayar"),
  and "Isi NIK/NPWP" (a small form through `simpan_pelanggan`) is offered there, in the panel and in "Belum dibayar".
- R2e (411) **A new tukang in place**: both searches say "Tidak ditemukan" and offer "Tukang baru" (nama, telepon, NIK optional; jenis
  tukang, orang pribadi; code `TK-<yymmdd>-<hhmm>` in WIB, a suffix `-2`.. when taken).
- R2f **Tempo**: the panel says "Nota ini tempo, pembeli belum membayar." (paying stays possible until the owner decides).
- R2g Robustness: late answers, resumed carts, lost answers and changed tax rows never move a commission to another cart, drop it
  silently or pay it twice (findings 36, 43 to 47, 50 to 57 of the hunt).

**R3 Owner's lists**
- R3a Margin uses R1e. R3b person filter and groups use R1f; "Per kasir" added; project names carry the tukang; paid column; period
  views start at the beginning of the year; filters are filled at once; the active filters are named on print and in the file name;
  sortable headers show it. R3c the PPh 21 record shows Kode objek, identity kind and number in their own columns, also per tukang, and the
  cancellation's date and name. R3d Pengaturan pajak: "Dasar PPh 21 komisi (%)", "Tarif PPh 21 komisi (%)", "Kode objek pajak". R3e labels in
  Riwayat perubahan, Kas kantor, Kas harian, Sesi kas. R3f nota detail in Riwayat names project and commission (behind "Lihat").

**R4 Guide**: `docs/panduan-proyek-komisi.md` (Indonesian, one page for the cashier, one for the owner) and a line in
`docs/start-checklist.md`: fill in the NIK of the regular tukang before the first selling day.

**Later (January):** the PPh 21 amount to deposit per month in "Setor pajak" (payroll and commission together) with K5; totals per
project in the Proyek tab.

**Owner decisions still open:** a limit for commissions a cashier pays from the drawer; whether a commission of an unpaid tempo nota may be
paid at once; Toko kedua's PPh 21 rate (question 24; the owner said the CV withholds, so 0 % is proposed there).

## Before the first selling day: backups and emergencies (23 Dec 2026, spec decision 415)

- [x] Production release switches backups, rewind and deletion protection on, and stops while they are off.
- [x] Cek kesehatan rows; restore drill with its workflow; pages in `docs/darurat/` (cash steps proven by `db/tests/pulih-laci.test.ts`).
- [x] Merged into the default branch 23 Dec 2026 (6bd5b95), on the owner's word.
- [x] GitHub safeguards on the repository, switched on by the owner 23 Dec 2026: leaked-key warnings, push protection, library and malware warnings, ruleset "Main branch" (no deletion, no force push).
- [ ] After 3 Jan: review Dependabot's proposals (#4 and later); nothing of them is merged before opening.
- [ ] First production release: read the summary of step "Database instance".
- [ ] **Go-live condition:** "Uji pulih cadangan" with `pulihkan` green once, minutes written down, copy deleted.
- [ ] Numbered paper books for both stores, printed price list, cash float, hotspot phone, printed pages at the till.

After opening: a copy outside Google, a lock file for the functions, a second factor for the owner, the branch in Google's production rule.

## Go-live: the last checks and the code freeze (24 Dec 2026)

- [x] Bug hunt, repair rounds 1 to 1l and independent re-checks 1 to 6 (22 to 24 Dec). Every check found new points and the last
  repairs caused most of the last findings, so the repairs stop here: what is left is rare, loud, or has a way out in a guide.
  After check 6 only three small fixes went in, each with its own re-check (7 to 9): the readiness check's early-payment
  reminder, and the opening load's rule for a sales export that was pasted together (each amount column on its own).
- [x] The points left open, with scenario and fix idea each: `docs/backlog-after-opening.md`. This is the work list after 3 Jan;
  its largest item is a database action that burns an idempotency key (a sale whose outcome is unknown).
- [x] The owner's steps from 24 Dec to 3 Jan, numbered: `docs/go-live-runbook.md`. Guides for the count and for purchases:
  `docs/panduan-hitung-stok.md`, `docs/panduan-pembelian.md`.
- [x] Spec rev 3.56: the header line, the decision rows 417 to 478 and the log entry for everything marked `[rev 3.56]` in the
  code and tests. Drafted per area from the code comments (nine agents), merged into the spec (three), then compared with the
  code by independent readers in three rounds: 64, 6 and 11 corrections. The text was written after the code; its log entry
  says how to treat a difference between the two. Eight points read in the code on the way are in
  `docs/backlog-after-opening.md` (the older open points at its end).
- [x] The test workflow (Uji) on GitHub's machines for the work branch at d4af8d2 (24 Dec, run 51579822192): Node 24, PostgreSQL
  16 (every step) and PostgreSQL 18 (types, arithmetic, search, database, tools), all passed. Until then the commits since the
  practice release of 22 Dec had been tested on the builder's machine only (Node 22, PostgreSQL 16); production is PostgreSQL 18.
  The same workflow runs again as the first step of every release.
- [x] Merge the work branch into the default branch (Fri 25 Dec, about 03:40 WIB; a fast-forward, on the owner's reply "continue" to the
  merge question): GitHub shows the go-live workflows (Siapkan produksi, Kosongkan produksi, Muat saldo awal, Periksa siap jual,
  Akun pertama) only once their files are there. The merge starts no workflow: only `latihan-isi/permintaan.txt` and
  `ujian-situs/versi.txt` (and the exam site's own workflow file) start one on a push, and the merge changes none of them.
- [x] Review of the hunt itself (25 Dec; four read-only mappers and a critic, checked against the first hunt's records): the hunt
  by agents is finished for the opening, and the rest needs the real file, printer, PC, server and cashiers. Where it was
  thin, the seven areas never hunted, and the rules for the next hunt: the last section of `docs/backlog-after-opening.md`.
  The runbook gained from it: the second store's Stok minus is Peringatan during the rehearsal (step 31, back at step 65),
  the rehearsal compares both stores added together (48) and also tries a purchase, a two-store cart and a held sale (50),
  a first print at the real till (6), a price check after the final import (68), and a recount of about 25 items before
  the test nota (80).
- [x] The owner's answer of 25 Dec: the shop is open until 31 Dec, closed on 1 and 2 Jan, opens again on 3 Jan (as the
  runbook assumed).
- [x] Practice release from the default branch at 26d58ba (Fri 25 Dec, 05:31 to 05:50 WIB, run 51678779500, on the owner's
  "run now"): the tests on PostgreSQL 16 and 18 and every step of the practice job passed.
- [ ] The first production release. Approved by the owner on Fri 25 Dec about 06:20 WIB ("start production release"); the
  builder starts it at 18:00 WIB that day (a reminder is set), never in store hours, never with the emergency switch, never
  as a Re-run. Pre-flight of 25 Dec, all read-only:
  - Cek kesehatan for `produksi` (run 51686425743): no FAIL. It shows that release guide Part 1 is NOT done for
    `kasir-toko-ih` (no `pos-fungsi`, the build account lacks its role, the deploy account cannot see the secrets). Until the
    owner has done it, the release stops at "One-time setup in place". The builder runs the check again shortly before 18:00
    and does not start the release while Part 1 is missing.
  - "Users cannot create their own account" reads as still open on both projects (Google console, Authentication,
    Settings, User actions). Runbook step 13 wants PASS on production before the staff accounts are made.
  - Cek kesehatan for `latihan` (run 51686790133) ended red on a false alarm: the role that release guide Part 1 block 3
    gives the deploy account (`secretmanager.viewer`) was reported as "extra". Fixed on the work branch with a test
    (155 checks of `npm run uji:cek-kesehatan` pass). GitHub runs the check from the default branch, so production's
    check shows the same false alarm after Part 1 until that fix is there.
  - Read by 7 agents (6 readers, 1 critic) against the logs of the practice project's first releases (8 Dec) and the
    source of firebase-tools 15.38.1; the main points were then confirmed by the builder in those logs and that source:
    - **The likely first-run stop.** On 8 Dec the practice project's first run ended in "Database instance": the deploy
      that creates the database made the service at 16:11:21 UTC, asked for the instance at 16:11:30 and ended at
      16:11:34 with "Could not validate the Cloud SQL instance: permission_denied ... serviceUsageConsumer". The deploy
      account had held that role since job 2 (Cek kesehatan of 7 Dec: the 12 roles, `serviceusage.services.use` = yes), so
      release guide Part 1 block 3b was not the cure; the run 16 minutes later found the instance RUNNABLE and built the
      tables. Production is in the state the practice project was in before that run, so the same stop is likely
      (the builder's estimate: 3 in 4 or more). Spec rev 3.57, decision 479: the release tool now goes on after such an
      error when the instance exists, and tries the table step three times. Work branch only until the owner's word.
      Why Google answered so is not proven: no public report of this message on a first deploy was found (25 Dec), and
      Google's own text says a new permission "may take a few minutes". After such an error the table step may also stop
      with a text about SQL permissions (firebase-tools shows a failed link only in its debug log): wait 15 minutes and
      start a new run.
    - **The other first-run path has never run.** When that deploy passes while the instance is still being created,
      firebase-tools stores the schema with `schemaMigration: MIGRATE_COMPATIBLE` and leaves the tables to Google. Until
      Google is done the table step answers "is being created". What it finds afterwards is not known: tables set up
      like firebase-tools' own (then it goes on), or not (then it stops with `isn't set up ... interactive mode` or
      "Brownfield", a repeat does not help, and the cure is `firebase dataconnect:sql:setup` typed by the owner in Cloud
      Shell; it asks one question there and cannot run without a person). When a run goes this way the step's log has a
      line "pastikan-instance: NOTE: the first dataconnect deploy passed while ...", the step waits 10 minutes after
      RUNNABLE before anything else touches the instance (the safety settings restart it), and the run summary says so.
      Looked up on 25 Dec (search summaries of the firebase-tools change that brought this in, not its full text): the
      deploy starts an operation at Google that waits for the instance and sets up the tables afterwards, and a later
      deploy or migrate fails while that operation is pending, which its authors call expected. Which roles and owners
      such tables get: not found.
    - **Do not create the instance by hand**: with an instance present the tool skips the only deploy that creates the
      SQL Connect service.
    - **The safety settings** (three `gcloud sql instances patch` commands) have never run against Google. Checked on
      25 Dec with the real gcloud 570.0.0 parser, without a sign-in and with a made-up project: the command lines of
      stages 1 and 2 are accepted (they stop at the missing sign-in), and a made-up flag is refused. Stage 3 needs the
      `beta` component, which is not installed here; it is only reported when it fails. Google's documentation says that
      switching backups on ends the no-cost trial (billing starts), which is what the plan expects. gcloud's own help
      says 7 days of logs is both the default and the most the Enterprise edition keeps, so stage 2 asks for a valid
      number. Google's page on point-in-time recovery (search summary) says switching it on restarts the instance. Not
      confirmed: whether Google accepts point-in-time recovery on the smallest machine. If stage 2 is refused, the summary says
      "STOPPED, the database safety settings are not confirmed" with "The daily backups and the deletion protection ARE
      on": do not repeat blindly; going on without point-in-time recovery is the owner's decision.
    - **The main deploy** is tried twice by design. On a project's first release the first try ends with an error even
      when the functions deploy (no image cleanup policy yet; on practice also three of five builds failed and one bucket
      race). "trying once more" in the log is expected.
    - **Hosting.** A non-interactive deploy stops before anything is deployed when the project has no default Hosting
      site ("Unable to deploy to Hosting as there is no Hosting site"). Firebase's documentation (read 25 Dec): since
      15 Oct 2026 a new project no longer gets that site by itself; it is made on demand, among others when
      Authentication is switched on in the console. The practice project's first releases (8 Dec) deployed to its site
      although nobody had created one by hand, and production's Cek kesehatan of 25 Dec shows Email/Password sign-in
      enabled (the same owner step), so production most likely has its site; nobody has seen it. Cek kesehatan now names
      the site in the row "Firebase added to the project" (work branch). If it is missing: Firebase console, Hosting,
      Get started, or `firebase hosting:sites:create kasir-toko-ih --project kasir-toko-ih` in Cloud Shell. The site
      must carry the project's id: the smoke test reads `https://<project id>.web.app`.
    - **A test that failed by the clock.** `tools/uji/muat-saldo-dua-arti.test.mjs` looked for the invented numbers 77,
      66 and 55 in the bucket tool's public text, which also carries the report's clock stamp. The stamp holds "55" in
      5.8 % of all seconds (4,998 of 86,400), and the tool tests run in both test jobs of every release, so by
      arithmetic about one release run in nine (1 - 0.942 x 0.942 = 11 %) would stop at "tests" for no fault of the app.
      Seen once, in a local run on 24 Dec at 23:56:55 UTC; no release is known to have stopped this way. Fixed with
      `tanpaCapWaktu` in the tests' helper. Three lines in `muat-dari-wadah.test.mjs` got the same: two that read text
      with a real clock stamp (300 and 700, each in under 1 % of all seconds) and one (45) whose text carries a pinned
      clock and was never at risk. Work branch only until the owner's word.
    - **Tests that fail by the calendar (found 25 Dec).** No suite had ever been run on a date other than the day it
      was written. Run with every clock moved, the default branch's tests fail by the date alone: 13 screen tests from
      1 Jan 2027 (29 by mid-2027, 42 in 2028), `kunci-tidur` from 15 Jan; of the database tests `simpan-nota` on the
      real 1 Jan and on 3 Feb 2027, `persetujuan` and three of `impor-isi-harga` from 5 Jan, `utang` from 20 Jan; the
      tool test `saldo-awal-penjualan` from 26 Nov 2027. Every release runs the tests first, so from 1 Jan no release
      could start: not the first one, and not a repair in the opening week. None of it is a fault of the app; the tests
      carried fixed moments close to the day they were written.
      - *What was done.* Test files only (the app and database folders do not differ from the default branch). The
        screen tests run on one fixed clock (Fri 25 Dec 2026 05:40 WIB, `web/test/jam-uji.ts`; `POS_JAM_UJI=mesin`
        switches it off). The database and tool tests take their days from the database, or carry dates on both sides
        of any day they can run on. Three rounds of independent checks of the fixes (Opus and Sonnet); the last one
        signed off the database and tool tests and asked for corrections to notes only.
      - *Method.* A clock library loaded into Node, the test browser and the PostgreSQL server, so that only the time
        of day moves and waits keep their real length; a fresh emulator database for every date.
      - *Results on the final code* (work branch, commit f00f6b8; every line is a full pass unless it says otherwise).
        Screen tests (3,710 in 174 files): their fixed clock; with the machine's clock on 15 Jul 2027 and on 1 Jan 2028
        too (3,704 each, before the last additions), so the machine's date no longer matters to them. Arithmetic (235)
        and search (222): 1 Jan 2027 00:10, across midnight of 31 Dec, 15 Jul 2027, 29 Feb 2028. Database and functions
        tests (4,753 in 96 files): 02:00 WIB on each day 31 Dec to 10 Jan (11 runs); 19:00 on each day 25 Dec to 31 Jan
        and on 26 later dates up to 1 Mar 2028, among them the days written into the tests, as far as the sweep found
        them, and both sides of 29 Feb 2028 (64 runs, those up to 7 Jan before the last test changes). The test files
        changed after a run went through its days again by themselves: the four changed files at 19:00 on 25 Dec to 7
        Jan (14 runs), `utang` and `simpan-nota` in their final form on every day and hour above up to 10 Jan (25 runs).
        Tool tests (807): 19:00 on their 20 literal dates from 28 Dec 2026 to 31 Dec 2027, 02:00 on 1 and 3 Jan.
        Emulator suite with the real browser (598 in 35 files): today, 1 Jan 00:10 and 19:00, 3 Jan, 5 Jan, 20 Jan, 1
        Feb, 3 Feb, 28 Feb, 15 Jul and 31 Dec 2027, 1 Jan 2028; on 31 Dec 2035 one test fails on a literal date of its
        own (filed). Template checks (366) and health-check tests (157): 1 Jan, 3 Jan, 1 Feb and 1 Mar 2027, 1 Jan 2028.
        The normal run of every check on the real clock, and GitHub's test job on both PostgreSQL versions (run
        51726665926): green.
      - *The browser smoke test* (`npm run uji:web`, 35 steps; not part of GitHub's test job) failed on five clocks out
        of five when first run this way, today's clock included. Two timing faults of the test itself: it asked the
        browser to report the file chooser a moment too late (lost in 11 of 22 tries), and it typed a report's dates
        while the report before it was still on the screen, which only December 2026 hid. Fixed in the test; 35 of 35
        steps on today's clock, 1 Jan 2027 00:10, 3 Jan, 1 Feb 2027 and 1 Jan 2028, and 5 runs of 5 with four busy
        cores. A third timing fault showed only with the page slowed 4 times or more: after "Lanjutkan" the test typed a
        discount while the till was still reserved for the continued cart, which a person cannot do. Fixed in the test
        the same day (slowed 4 times: 2 runs of 2, before 1 of 2; normal speed 3 of 3). Two reviewers found the fixes
        sound; what they and the slowed runs leave open is filed in `docs/backlog-after-opening.md`, with one limit of
        the app itself: on a very slow PC the scanner guard of Harga manual does not catch a scan (the store uses no
        scanner). Since commit f00f6b8 only this smoke test and documents have changed.
      - *Not covered.* A run that crosses midnight WIB (ten places, `docs/backlog-after-opening.md`, "Tests and the
        calendar"): **no release is started between 23:40 and 00:10 WIB, and red tests in a run that crossed midnight
        mean start again.** The screen tests' fixed clock says nothing about the screens on other dates; for that there
        are the emulator suite's browser test and the smoke test on moved clocks, which walk a few paths, not every
        screen. Google's side of a release. Dates between the ones tried after 31 Jan 2027, and any date after 1 Mar
        2028.
      - **These fixes must be on the default branch before 1 Jan 2027** (the owner's word is needed for that push).
    - **What a red step means tonight** (a repeat is always a new Run workflow, never Re-run, never the emergency
      switch): tests, practice, sign-in or "One-time setup in place" = production untouched, fix and start again;
      "Database instance" with "run the release again later" = wait and start again (on a project's first release,
      with either tool: start again only once the read-only health check shows pos-instance RUNNABLE; the tests and
      the practice part then give Google's own work on the tables 20 more minutes before production's step touches
      the instance, because a second run does not wait by itself); with "and pos-instance does not
      exist" = read the error first; with "waiting will not change that" = stop, Google could not make the database or
      it is switched off; "STOPPED, the database safety settings" = see above; "Database tables": look FIRST for
      "interactive mode" or "Brownfield" anywhere in the red text (firebase-tools prints "interactive mode" inside
      "Cannot setup Postgres SQL permissions") = stop, the owner's Cloud Shell command; without those two, "is being
      created", a text about SQL permissions or "Could not validate the Cloud SQL instance" = start again after 15
      minutes; the setup step or the rules = a new run is safe (the setup step makes only what
      is missing, the rules go in as one transaction; every practice release repeats both); "Deploy" with "there is no
      Hosting site" = nothing was deployed, make the site (see Hosting above) and start again; "Deploy" red twice = the
      tables and rules are in and the app page is not, a new run is safe unless the text says "Explicit acknowledgement
      required"; smoke test = read it first.
    - **Independent re-check of the release tool (25 Dec, 16:30 WIB), before it becomes the default branch.** An Opus
      breaker ran the old tool (26d58ba) and the new one side by side under the fake Google tools in 57 scenarios, with
      the real default waits on a simulated clock; an Opus reviewer read the change against the workflow, the guide and
      the health check. Both: safe to make the default branch. On an instance that exists and is healthy the two tools
      issue the same commands in the same order with the same exit codes (practice, and production with every setting
      on or every setting to switch on). The creating deploy never ran twice; `--force` never appeared; a missing
      backup setting, a wrong region, a vanished instance and a refused migrate all still end red.
      *One gap, fixed the same hour, test first:* the 10-minute wait was skipped when the creating deploy ended with an
      error AFTER it had handed the tables to Google (the schema goes first, the connectors after it; a 503 there still
      ends with exit 1). Reading that fix, the builder saw the same gap for a deploy that runs longer than Google
      takes to make the instance. So the rule is now the simplest one: a run that created the instance always waits
      10 minutes after RUNNABLE, however the deploy ended and whatever state was seen. This costs 10 minutes once in
      a project's life (tonight, for production).
      *Filed, not fixed (all low):* a FAILED or SUSPENDED state that would have passed by itself now stops the release
      (safe; a new start passes); after a list command that wrongly answered "no instance" for an existing one, the
      summary says "created by the first SQL Connect deploy"; the "going on" lines describe any deploy error as the
      practice one; neither tool has a total cap under the job's 120 minutes when all three setting stages are busy
      (new: 108 minutes of waiting in the extreme case, old: 98); the health check never proved the one-time setup
      (its rows about `pos-fungsi`, the build account and the secrets are notes; the release's own first step is the
      proof). *Not proven by anyone:* what Google does when a restart meets its own table work, and any real Google
      answer; the fakes cannot show either.
      *Re-check of the fix (17:00 WIB, one more Opus breaker):* the fix holds. 180 first-run cases (18 instance
      histories, both projects, the deploy ending with exit 0, 1, 137 or killed by a signal) with the real default
      waits on a simulated clock: every run that went on had one deploy and then the 600-second wait directly after
      the look that showed RUNNABLE and before the first settings call; the others ended with exit 1 and no settings
      call. 28 cases of the tool before the fix against the tool after it for an instance that exists before the
      step: no difference. Four mutants of the fix each failed 2 to 6 tests. Two test gaps and one path outside the
      rule (a second run after an interrupted first run does not wait) are filed in the backlog under "Release tool".
- [ ] Still unseen by the builder: a real Toqoo Laporan Penjualan. The replay tool and the opening load read it by its headings;
  run both on the real file as soon as the owner uploads it (scratchpad only, never committed).
- [ ] The nine go-live checks, in the runbook's order. No start is recommended if check 2, 3 or 4 has failed.
