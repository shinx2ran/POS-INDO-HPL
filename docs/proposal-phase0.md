# Indo HPL POS: proposal for approval

Prepared 5 Dec 2026 from the build brief (`docs/pos-app-build-brief-2026-12.md`), your Phase 0 answers, the mockup canvas and a round of documentation research. Nothing is built yet. No code will be written until you approve this.

How sure each statement is:

- **[Decided]** your answer or instruction
- **[Checked]** read in a current source and re-checked by a second pass
- **[Ran]** tried on the local Firebase emulator on 5 Dec 2026, not yet on a real Google project
- **[Read]** read in a current source by one pass only, second check still running
- **[Proposed]** my recommendation, waiting for your yes or no
- **[Open]** needs an answer from you or the tax consultant

Limit of the research: this build environment could not open firebase.google.com, Google Cloud's documentation or pajak.go.id. Firebase facts come from a mirrored copy of the documentation, the published packages and source code, and Google's price pages. Tax facts come from search summaries and open-source tax exporters, not from DJP's own pages.

## 1. What I need from you

1. **Approve or change** the four proposals: how the app is put together (section 3), the data model (section 5), the calculation rules (section 6) and the Phase 1 plan (section 8).
2. **Decide the open points in section 9.** Each has a default. If you say nothing, I use the default.
3. **Do the setup jobs in section 10**, which only you can do: Google account and billing, item list, store details, printer model.
4. **Pass section 11 to the tax consultant.** Two of those questions affect what is printed on the nota.

## 2. Your Phase 0 answers

| Question | Your answer | What it means for the build |
|---|---|---|
| Internet | Stable, phone hotspot as backup [Decided] | The app needs a connection to save a nota. It shows a clear "Tidak ada koneksi" state. No offline selling is built. |
| Devices | Windows PC or laptop, Android tablet, Android phone, iPad or iPhone [Decided] | All can sell and look things up. Only the Windows PC prints. |
| Printer | Thermal 80 mm, on the Windows PC by USB [Decided] | Printing goes through the normal Windows driver. Other devices send the nota to the PC to print. |
| Approval when you are away | Senior cashier up to Rp 3,000,000 per nota [Decided] | Above that, only you approve, at the counter or from your phone. The limit is a setting. |
| Selling below zero stock | Warn but allow [Decided] | The sale goes through and lands on a "sold below zero" list. A setting can switch to blocking later. |
| If the app is not proven by January | No fallback to Toqoo [Decided] | The first version must be small and tested hard. See the risk note in section 8. |
| Database | Firebase SQL Connect, latest version [Decided] | Section 3 and 4. |

## 3. How the app is put together

```mermaid
flowchart LR
  subgraph Toko
    PC["PC kasir Windows<br/>+ printer 80 mm<br/>(stasiun cetak)"]
    HP["Tablet, HP Android,<br/>iPad, iPhone"]
  end
  subgraph Google["Google Cloud, Jakarta"]
    HOST["Firebase Hosting<br/>(the app itself)"]
    AUTH["Firebase Authentication<br/>(sign-in)"]
    SC["Firebase SQL Connect<br/>(named reads and named actions)"]
    FN["Server function<br/>(PIN approvals, exports,<br/>spare door for saving)"]
    DB[("PostgreSQL database<br/>tables + money rules")]
    BK["Backups: daily, 7-day rewind,<br/>nightly copy outside Google"]
  end
  PC --> HOST
  HP --> HOST
  PC --> AUTH
  HP --> AUTH
  PC -- "read, save nota, print queue" --> SC
  HP -- "read, save nota, ask PC to print" --> SC
  PC -- "approve with PIN" --> FN
  HP -- "approve from phone" --> FN
  SC --> DB
  FN --> DB
  DB --> BK
```

**The one rule: devices ask, the database decides.** A phone or PC never sends a total, a tax amount, a cost or a nota number. It sends what the cashier chose: items, quantities, unit, price tier, customer, payment. The database looks up the prices and works out everything else. [Proposed]

**One action, one database routine.** Saving a nota is a single routine inside the database that does all of this or none of it: takes the next nota number, writes the nota and its lines, works out discount, PPN and DPP nilai lain, takes stock out in FIFO order with its cost, records the payment and the cash or receivable entry, and writes the audit entry. Koreksi, Batalkan, opening and closing the drawer and receiving a tempo payment each get their own routine. [Proposed]

Why this shape:

- Two cashiers saving at the same moment queue for a few milliseconds, so two notas cannot get the same number and the same stock cannot be sold twice. In a test on the emulator with a real PostgreSQL, 30 sales sent at the same time gave 30 correct, distinct results. [Ran]
- The money rules sit in ordinary PostgreSQL, which will still be supported in 8 years whatever happens to the Firebase layer around it.
- The tax example from the brief (Rp 4,820,000 gives PPN Rp 477,658) already came out right from a routine called through SQL Connect on the emulator. [Ran]

**How the app reaches those routines.** SQL Connect lets the app call them directly through a feature Google calls "native SQL". That is the fast path: no waiting, no extra cost. Google still labels this feature Preview, meaning it could change. [Checked] So the plan carries a second path from the start: a small server function that calls the same routines. It is needed anyway, because a PIN must be checked on the server and must not travel through SQL Connect, where it could end up in a log. If Google ever changes the Preview feature, saving a nota is switched to the server function, with no change to the routines or the data. [Proposed]

**Reading.** Screens read through named SQL Connect queries. A device cannot invent its own query. [Checked] Each query checks that the signed-in user belongs to that store with a role that may see it. Reports are built as database views.

**Live updates.** SQL Connect can re-send a list to a screen when something changes, with a timer as a safety net. [Checked] The app uses this for three lists: notas waiting to be printed on the PC, approval requests waiting for you, and stock and prices on the two cashier screens.

**Printing.** The nota is laid out as a web page 80 mm wide and printed through the Windows driver. A setting in Chrome or Edge (version 144 or later) prints straight to the printer without the print window. [Checked] Thermal paper gives one copy per print, so the app prints as many copies as you set (section 9). A phone or tablet does not print; it puts the nota in the PC's print queue. Printing on the real printer has not been tried yet and is one of the first tests.

**Sign-in and roles.** Each person gets an own account that you create. Four roles: Pemilik, Kasir Senior, Kasir, Konsultan (lihat saja). An account that sits idle on the counter PC locks and needs the PIN to continue. Approvers (you and the senior cashier) have a 6-digit PIN, stored only as a scrambled value, with a lock after 5 wrong tries. [Proposed]

**Two stores.** One app, a switch in the top bar. Every record carries its store. Whether a store charges PPN is a setting with a start date, so the consultant's answer on your personal NPWP can change it without rebuilding anything. [Proposed]

**What Google must confirm on a real project before screens are built.** A two-day trial on a real Jakarta project settles what the emulator cannot: whether the direct call behaves the same in production, how a refused save appears in the app, how long a save takes from the store's connection, whether live updates fire when the server function does the saving, and that a schema change leaves the hand-written database rules alone. If the direct call fails, the server function path is used from day one. That costs about a day and changes nothing else.

## 4. The database on SQL Connect

| Choice | Proposal | Mark |
|---|---|---|
| Product | Firebase SQL Connect on Cloud SQL for PostgreSQL 18. The technical names still say "Data Connect"; it was renamed in April 2026. | Decided, Checked |
| Location | Jakarta (`asia-southeast2`). It cannot be changed later. The tax law requires books to be kept 10 years in Indonesia. | Checked |
| Plan | Blaze (pay as you go). Jakarta is not offered on the free trial plan. | Checked |
| Size | Smallest database (shared processor, 0.6 GB memory, 10 GB disk). Move one size up if saving a nota regularly takes over 1 to 2 seconds or memory stays above about 85%. Moving up is an evening restart. | Read |
| Uptime promise | None at this size, and none on any single-server setup. The cheapest setup with a Google uptime promise is about USD 133 a month. Not proposed. The paper nota book in section 8 covers an outage. | Checked |
| Backups | Daily backup with 7 kept, plus a 7-day "rewind to any minute", plus a nightly copy to storage only you can log in to. A database created by the Firebase tool has backups switched off, so this is done by hand on day one. | Read |
| Restore drill | One full restore before go-live, then an automatic weekly test of the nightly copy. | Proposed |
| Projects | Two: staging (for trials and practice) and production (the real store). | Proposed |
| Deploying | All changes go to staging first, then production, through GitHub Actions. The build environment I work in cannot reach the database directly, so it only builds and tests. | Read |

**Monthly cost.** Google's Jakarta list prices read on 5 Dec 2026. Rupiah at Rp 17,750 per USD (the end of August 2026 rate, the latest found) with 11% PPN added.

| Item | USD before PPN | Rp with PPN |
|---|---|---|
| Production database with backups | 12.5 | about 246,000 |
| SQL Connect operations, Hosting, server functions, logs | 0 | 0 |
| Staging database: free for its first 3 months, then | 12.2 | about 241,000 |
| Optional: keep the server function always awake | 11.5 | about 227,000 |
| If needed later: database one size up, instead of 12.5 | 35.7 | about 704,000 |

So: about **Rp 246,000 a month from January**, and about Rp 487,000 from roughly April if staging is kept. The brief's figure of about Rp 170,000 was the United States price. Jakarta is about 30% dearer in dollars, and the rupiah rate used here is weaker than the brief's. Over 8 years the production database alone comes to about Rp 24 million at today's prices.

One upkeep job is certain within the 8 years: PostgreSQL 18 will need a version upgrade around 2030 to 2031. Skipping it adds about USD 17 a month. [Read]

## 5. Data model

Ground rules: [Proposed]

- Money is whole rupiah, stored as 64-bit whole numbers.
- Every record carries its store.
- A nota's date is the store's calendar date in WIB, set by the database. Google's servers run on UTC, 7 hours behind, so a sale at 06:30 on the 1st would otherwise fall into the previous tax month.
- Notas, stock movements, money movements and the audit log can only be added to. The database refuses any edit or delete on them, even from the app's own connection. A nota's status (Diganti, Dibatalkan) is the only thing that changes, and only through its routine.
- Items, customers and suppliers are switched off, never deleted.
- Every save carries a key made by the device. If the answer to a save is lost and the device sends it again, the database returns the nota it already saved.
- Each nota keeps the tax settings it was made with, so an old nota reprints the same after a rate change.

```mermaid
erDiagram
  TOKO ||--o{ BARANG : has
  BARANG ||--|{ SATUAN_JUAL : "sold in"
  SATUAN_JUAL ||--o{ HARGA : "3 tiers, with history"
  TOKO ||--o{ PELANGGAN : has
  PELANGGAN ||--o{ NOTA : buys
  NOTA ||--|{ BARIS_NOTA : contains
  BARIS_NOTA }o--|| BARANG : of
  NOTA ||--o{ PEMBAYARAN : "paid by"
  BARANG ||--o{ LAPISAN_STOK : "FIFO layers"
  LAPISAN_STOK ||--o{ MUTASI_STOK : "used by"
  BARIS_NOTA ||--o{ MUTASI_STOK : causes
  SESI_KAS ||--o{ MUTASI_UANG : collects
  NOTA ||--o{ MUTASI_UANG : causes
  NOTA ||--o| NOTA : "replaced by"
  PERMINTAAN_PERSETUJUAN ||--o| NOTA : about
```

**Phase 1 records**

| Group | Record | What it holds |
|---|---|---|
| Setup | Toko | Name, name on the nota, NPWP, address, bank account, PKP yes or no, nota prefix, opening float, approval limit, warn or block below zero, copies per print |
| | Pengaturan pajak | Per store, with a start date: PPN rate, DPP fraction (11/12), prices include PPN, commission tax rates |
| | Pengguna and keanggotaan toko | Account, name, role per store, active or not, PIN (scrambled), wrong-try counter |
| | Penghitung nota | The last number used, per store and day |
| Barang | Barang | Code, name, category, base unit, thickness and sheet size or volume (6 decimals), main supplier, minimum stock, DJP goods code, active or not |
| | Satuan jual | The units an item is sold in and how many base units each holds, for example 1 dus = 15 batang, with the DJP unit code |
| | Harga | Price including PPN per item, unit and tier (Standar, Tukang, Langganan), with who changed it and when. The newest row is the current price. |
| Relasi | Pelanggan | Name, phone, address, type (Langganan, Tukang, Kontraktor, Internal), price tier, identity type (NPWP, NIK, passport, other) and number, tempo allowed, limit, days, receives commission, commission account, internal flag. A built-in "Umum" customer. |
| Penjualan | Nota | Number, date, time, cashier, customer, Eceran or Faktur pajak, tier, due date, subtotal, discount, total, harga jual, DPP nilai lain, PPN, commission recipient and amount, status, the nota it replaces or is replaced by, Coretax faktur number and status |
| | Baris nota | Item, unit, quantity, price at the time, how the price was set (tier or approved manual price), discount share, line total, its harga jual, DPP nilai lain and PPN, and the cost taken from stock |
| | Pembayaran | Method (Tunai, Transfer, Tempo), amount, cash received and change |
| | Nota ditahan | A parked cart. It has no number and touches no stock or money. |
| Stok | Lapisan stok | One layer per receipt of goods: quantity in, quantity left, cost per unit, date. Phase 1 fills these from the opening stock list. |
| | Mutasi stok | Every movement in or out, with the layer it used, its cost, and what caused it. A sale below zero is marked. |
| Uang | Sesi kas | Opened by and when, float, closed by and when, expected, counted, difference, note |
| | Mutasi uang | Every movement of money in the drawer or the bank account, with what caused it. Tempo balances are worked out from notas and payments, never typed. |
| Kontrol | Permintaan persetujuan | Who asked, what for, the reason, the money difference, who approved or refused, when, at the counter or from a phone |
| | Log audit | Who did what, when, to which record, with the before and after |
| | Antrian cetak | Notas waiting to be printed on the counter PC |

**Later records, named now so nothing is forgotten.** Phase 2: Supplier, Pembelian and its lines, Pembagian ongkir, Retur penjualan, Retur ke supplier, Stok opname, Deposit pelanggan, Utang supplier. Phase 3: Biaya, Prive, Lembar komisi, Masa pajak (to lock a filed month), the tax export files. The Phase 1 records already hold what these need, for example the commission typed on each nota and the tax figures per line.

**Nota numbers.** The mockup's pattern `INV-MMDD-NNN` has no year and no store, so the same number would return every year and in both stores. Proposed: a prefix per store, then year, month, day, then the day's running number, for example `INV-270102-014`. A replacement nota takes the old number plus `-K`, and `-K2` if it is corrected again. The number is given at the moment of saving; an open cart shows "Nota baru". [Proposed, consultant to confirm against PER-11/PJ/2025 as amended in September 2026]

**Who may approve what.** [Proposed]

| Action | Kasir | Kasir Senior | Pemilik |
|---|---|---|---|
| Koreksi, Batalkan, Retur up to Rp 3,000,000 | asks | approves with PIN | approves |
| Koreksi, Batalkan, Retur above Rp 3,000,000 | asks | asks | approves, at the counter or from the phone |
| Manual price on a line | asks | approves with PIN | approves |
| Change the price list, users, settings | no | no | yes |

The amount compared with the limit: for Koreksi the difference between old and new total, for Batalkan the nota total, for Retur the value returned. Every approval appears in that day's cash closing.

## 6. Calculation rules

All nine fixtures in the brief were recomputed and come out as written. Five things need a rule that the brief does not state.

1. **About 1 nota total in 10 cannot satisfy all three tax formulas at once.** The brief's rule is PPN = total x 11/111, harga jual = total - PPN, DPP nilai lain = harga jual x 11/12. Coretax also expects PPN = 12% x DPP nilai lain. Tested on every total from Rp 1 to Rp 5,000,000: for 9.9% of them no whole-rupiah split makes all of these true together, and one figure is off by Rp 1. Example: a Rp 5,000 total gives PPN 495 by the brief's rule but 496 as 12% of the DPP nilai lain. All the brief's fixtures happen to be consistent. Proposed: keep the brief's rule, and test a Rp 5,000 row in DJP's own converter before the first export. [Open, consultant]
2. **Adding up per line gives a different PPN than working on the nota total.** In a test of 20,000 random notas, 38% differed, by at most Rp 2. The brief's own example shows it: the three lines of the Rp 4,820,000 nota add up to PPN 477,657, the total gives 477,658. This matters because the Coretax faktur file is per line while the retail file is per nota. Proposed: an Eceran nota is worked out on its total, as in the brief. A Faktur pajak nota is worked out per line and its totals are the sums. [Open, consultant]
3. **Nota discount and delivery fee.** Coretax takes discounts per line only, so a nota discount is spread over the lines, with the leftover rupiah on the largest line. The delivery fee you charge is part of the taxable price under the PPN law, so it becomes its own line and carries PPN. [Read, consultant to confirm for your ongkir]
4. **Freight split must add up exactly.** Fixture 4's 31,415 and 24,083 per sheet only come out if one line is rounded down and the other takes the remainder, so the split equals the Rp 4,921,500 bill. Plain rounding gives 31,414 and 24,084, which is Rp 20 over. Rule: round every line down, give the remainder to the line with the largest share. Volume per sheet must be stored to at least 5 decimals; the mockup shows 4, which would give a wrong modal.
5. **Stock value against money paid.** Whole-rupiah cost per sheet times quantity leaves a few rupiah unaccounted for on each purchase (Rp 29 on the fixture 4 purchase). Rule: that remainder is posted as a small rounding amount at purchase time, so stock value plus rounding always equals what was paid. (Phase 2.)

Two smaller points: the Barang screen shows the langganan margin as 10% where fixture 6 says 9.7%, so margins will show one decimal. And commission gross-up will be worked out once per recipient per month, as in fixture 7, not per nota, so the monthly sheet and the expense always agree.

## 7. What the mockup leaves open for Phase 1

The mockup was read screen by screen. These points affect Phase 1; each has a proposed answer. [Proposed]

| # | Gap in the mockup | Proposed answer |
|---|---|---|
| 1 | Batalkan has only a red button | A dialog with reason, how the money goes back, and approval |
| 2 | Retur has no approval step | Same approval as Koreksi |
| 3 | The drawer formula has no line for cash paid back | Expected drawer = float + cash sales + cash tempo payments + cash deposits received - cash refunds - cash expenses - cash purchases - bank deposits |
| 4 | No price override on Kasir | A manual price on a line, with approval, shown on the nota history |
| 5 | An item has one unit | Several selling units per item, each with its own three prices (dus and batang for plafon PVC) |
| 6 | Faktur pajak can be chosen for "Umum" | Faktur pajak needs a registered customer with NPWP or NIK and an address |
| 7 | No place for the Coretax faktur number | Number and status on the nota, shown in Riwayat |
| 8 | The printed nota is not drawn | I draw the 80 mm nota first and show it to you before building Kasir |
| 9 | No cash received and change | Added for Tunai |
| 10 | Tempo due date is mentioned but not drawn | Defaults to nota date plus the customer's days; limit and overdue are checked at saving |
| 11 | Delivery fee has no line in the total | Shown as its own line, inside the total and the PPN |
| 12 | Customer form lacks type, internal flag, identity type | Added |
| 13 | Item form lacks code, thickness, active flag | Added |
| 14 | Koreksi only covers a paid nota | For an unpaid tempo nota the amount owed changes instead of a refund |
| 15 | "Jadi deposit" offered to "Umum" | Needs a registered customer |
| 16 | Commission after a Koreksi | The replacement nota asks for the new commission amount, pre-filled with the old one |
| 17 | Settings lack float, limit, prefix, copies, warn or block | Added to Pengaturan |
| 18 | No audit screen | A simple list for Pemilik |
| 19 | Plafon PVC and wall panel shown inside the CV | Follows which store each item is loaded into |

## 8. Phase 1 plan

**Goal:** both stores can sell, print, correct and close the day on the new app from the first selling day of January 2027.

**In Phase 1**

- Sign-in, roles, user management, idle lock
- Pengaturan: stores, tax settings, payment methods, nota options
- Barang with units, three prices, Excel import that can be re-run
- Pelanggan with tempo terms and tax identity
- Kasir: search, cart, unit choice, tier, customer, Eceran or Faktur pajak, nota discount, delivery fee, Tunai with change, Transfer, Tempo with limit check, commission recipient and amount, hold nota, save, print
- Riwayat nota with reprint
- Koreksi and Batalkan with approval at the counter or from your phone
- Kas harian: open, bank deposit, close
- Receiving a tempo payment (the simple form only)
- Loading opening stock, open tempo notas and the float from Excel
- Print queue from phones and tablets to the PC
- "Sold below zero" list, audit list
- A way to enter a paper nota afterwards, with its own date and approval
- Backups, alerts, "Tidak ada koneksi" state

**Not in Phase 1** (Phase 2, during January): Supplier and Pembelian with FIFO and freight, Stok opname screen, Retur screens, the full Utang & piutang. Until Pembelian is ready, goods received in January are entered late; the items sell below zero with a warning and their cost is settled when the purchase is entered. A goods return before the Retur screen exists is handled as a Koreksi. Pembelian is built first in Phase 2.

**Timeline**, assuming approval by Mon 7 Dec and your setup jobs done by Tue 8 Dec. Every day of delay there moves everything after it.

| When | What | You see |
|---|---|---|
| Sat 5 to Mon 7 Dec | Your approval and decisions | This document |
| Tue 8 to Wed 9 Dec | Two-day trial on the staging project: saving path, two cashiers at once, speed, live updates, printing | A short result note; the saving path is fixed |
| By Sun 13 Dec | Calculation rules with all fixtures as tests, database, sign-in, Pengaturan, Barang with import, Pelanggan | Your real item list in the app on staging |
| By Sun 20 Dec | Kasir, saving, the printed nota, Riwayat, Kas harian, held notas | A nota printed on your printer |
| Mon 21 to Thu 24 Dec | Koreksi, Batalkan, approvals, print queue, tempo payment, opening-balance import | Approving a correction from your phone |
| Mon 21 to Wed 30 Dec | Side-by-side run: cashiers key each day's Toqoo notas into staging and close the day in both | Daily totals compared to the rupiah |
| Thu 31 Dec | Stock count | |
| Fri 1 Jan | Load opening stock, open tempo notas and float into production; final checks | |
| Sat 2 Jan | First selling day on the new app | |
| By about Sun 10 Jan | Pembelian and Supplier | |
| By about Sun 17 Jan | Rest of Phase 2 | |
| By Sat 6 Feb | Faktur pajak export for Coretax | January fakturs must be uploaded and approved by Fri 19 Feb |
| By mid February | Phase 3: Biaya, Komisi, reports, tax recap | PPh 21 for January: pay by Mon 15 Feb, file by Mon 22 Feb. PPN: by Mon 1 Mar. |

**Go-live checklist.** All must be true on 1 Jan:

1. Every fixture in the brief passes as an automatic test.
2. Two cashiers saving at once on staging: no shared number, no lost stock.
3. One full restore from backup has been done and timed.
4. Five days in a row where the new app's daily closing matched Toqoo to the rupiah.
5. Notas print correctly on the real printer, and a phone can send one to print.
6. Both cashiers have made, corrected and cancelled practice notas themselves.
7. A paper nota book with the CV's name and NPWP is at the counter.

**Risk note, said plainly.** Four weeks with no fallback is tight. The brief asks for two weeks of correct daily closings before switching; this plan gives about nine shop days. Three things would make it late: the setup jobs in section 10 slipping, the two-day trial showing the direct saving path does not work in production (costs about a day), or the item list not being ready for import by 13 Dec. The paper nota book is not a fallback to Toqoo. It is what the cashier uses when the internet or power is out, and it is needed for as long as the app requires a connection. I would also keep the Toqoo login alive through January, only for looking things up.

## 9. Open points for you

If you do not answer, the default is used.

| # | Question | Default |
|---|---|---|
| 1 | Is the first selling day Sat 2 Jan or Mon 4 Jan? | Sat 2 Jan |
| 2 | Do both stores start on that day? | Yes |
| 3 | One cash drawer per store, or one per cashier station? | One per store |
| 4 | How many copies per nota, and who gets each? | 2: customer and store |
| 5 | May the senior cashier approve their own correction or void within the limit? | Yes, and it is listed for you in the daily closing |
| 6 | Manual price on a line: always needs approval, or only below the langganan price? | Always |
| 7 | Split payment (part cash, part transfer) or a down payment on a tempo nota in Phase 1? | No, one method per nota |
| 8 | Own interior projects at cost ("Modal"): a fourth price mode now, or a manual price you approve? | Manual price you approve, until Phase 2 |
| 9 | Do you sell anything in fractions (per metre, half a sheet)? | No, whole units only |
| 10 | Nota number pattern `INV-270102-014`, and the prefix for the second store | As shown; second store's prefix chosen with its name |
| 11 | How many Windows PCs at the counter, and Chrome or Edge? | 1 PC, Chrome |
| 12 | Keep the staging project after March (about Rp 241,000 a month)? | Keep through the first quarter, then decide |

## 10. Setup jobs only you can do

I will write a click-by-click guide for items 1 and 2 as the first thing after approval.

1. A Google account that owns the project, with 2-step login, a second owner you trust, and a payment card. Two Firebase projects on the Blaze plan: staging and production.
2. Connect this GitHub repository to those projects so changes can be deployed.
3. The item list in Excel, tidied as you planned, or the raw Toqoo export to start with.
4. Store details: the CV's NPWP, address and bank account; the second store's name, NPWP, address and account; which items belong to which store.
5. The printer's brand and model.
6. The staff list with roles, and who is the senior cashier.
7. Download DJP's three Coretax template packages (faktur keluaran, retail digunggung, BP21) from pajak.go.id and add them to the project. My environment cannot open that site, and DJP's page was updated on 20 Nov 2026.

## 11. Questions for the tax consultant

Added to the seven in the brief. The first two affect the printed nota.

1. For a nota with several lines, is PPN worked out on the nota total or per line and added up? They can differ by Rp 1 to 2. (Section 6, points 1 and 2.)
2. Is one nota number series per store, restarting each day, in the pattern `INV-270102-014`, acceptable for a retail nota under PER-11/PJ/2025 as amended by PER-12/PJ/2026?
3. Retail sales in the SPT Masa PPN: one row per nota, or one row for the month?
4. Does the delivery fee the store charges carry PPN as its own line?
5. A customer deposit before delivery: PPN is due when the money is received. How should a deposit on a Faktur pajak nota be handled?
6. Which DJP unit codes for batang, keping, kaleng and dus?
7. Commission slips (BP21): is tax object code 21-100-23 right for commission to customers and tukang? A NIK appears to be compulsory, so does the 3% no-NIK case in the brief still exist in practice?
8. A buyer whose faktur was issued under the NIK option reportedly cannot make a nota retur in Coretax. Should faktur customers be registered with a 16-digit NPWP where possible?

## 12. What I might be wrong about

1. **The direct saving path.** It worked on the emulator but has not been run on a real Google project, and the feature is Preview. The two-day trial exists to find out, and the server function path is the answer if it fails. If you would rather not depend on a Preview feature at all, the server function can be the only path from day one; the cost is a short wait on the first save after a quiet spell, or about Rp 227,000 a month to keep it awake.
2. **Putting the money rules inside the database.** It gives the strongest protection against two cashiers colliding and against a device sending wrong numbers. The counter-argument is that database routines are harder to read and change than ordinary app code, and the cart preview on the screen repeats some of the same arithmetic. I plan to guard that with tests that compare the two on thousands of random carts.
3. **The date.** I have sized Phase 1 to fit 2 Jan, but I have not built on SQL Connect in production before this project, and several facts here were read, not run. If the two-day trial or the side-by-side run turns up something structural, the honest answer may be a later start with paper notas or Toqoo covering the first days, which you have said you do not want.
4. **Tax details.** Everything about Coretax file formats comes from secondary sources. The data model stores enough to produce the files either way, but the formats must be checked against DJP's real templates before the first export.
