# Indo HPL POS: proposal for approval (revision 2)

Prepared 5 Dec 2026 from the build brief (`docs/pos-app-build-brief-2026-12.md`), your Phase 0 answers, the mockup canvas and two rounds of documentation research. The first draft was then read by four independent reviewers: business and tax rules, arithmetic, technical feasibility, and "can the shop really open on 2 Jan". This revision carries their corrections. Nothing is built yet. No code will be written until you approve this.

**What changed since the first draft**

| Area | First draft | Now |
|---|---|---|
| Closing the day | Kas harian could not record cash leaving the drawer for expenses, cash purchases or prive, so the day could not close | Cash in and cash out, each with a kind, are in Phase 1 |
| Proof before go-live | The side-by-side run started before the features it needs were built | Re-ordered, with a decision point on Wed 30 Dec |
| PPN rounding | Keep the brief's rule, test it in February | A rule chosen before 2 Jan, because saved notas can never be edited |
| Saving path | Two routes | Three routes tested in a trial week; the one that uses no Preview feature is preferred |
| Monthly cost | About Rp 246,000 | About Rp 250,000 for production. Budget about Rp 500,000 in the first quarter, and about Rp 720,000 for production if the load test fails |
| Second store | Starts the same day | My recommendation: the CV first, the second store on 1 Feb. Your call, section 9 |
| Records | The nota pointed to the item and the customer | The nota keeps the words it printed. Unpaid 2026 notas are kept apart as "Piutang awal" |
| A wrong statement | "Jakarta is not offered on the free plan" | Removed. That limit belongs to another location. The paid plan is still needed, for other reasons |

How sure each statement is:

- **[Decided]** your answer or instruction
- **[Checked]** read in a current source and confirmed by a second, independent pass
- **[Ran]** tried on the local Firebase emulator on 5 Dec 2026, with small test routines on PostgreSQL 16. Not yet on a real Google project, where the database will be PostgreSQL 18
- **[Read]** read in a current source, but a second pass could not confirm it first-hand, or it can only be settled on a real Google project
- **[Proposed]** my recommendation, waiting for your yes or no
- **[Open]** needs an answer from you or the tax consultant

Limit of the research: this build environment could not open firebase.google.com, Google Cloud's documentation or pajak.go.id. Firebase facts come from a mirrored copy of the documentation, the published packages and source code, and Google's price pages. Tax facts come from search summaries and open-source tax exporters, not from DJP's own pages.

Two words used throughout: **production** is the real shop's app and data. The **practice copy** (programmers call it staging) is a second, separate copy of the app with its own data, used for trials, training and trying every change first.

## 1. What I need from you

1. **Approve or change** the four proposals: how the app is put together (section 3), the data model (section 5), the calculation rules (section 6) and the Phase 1 plan (section 8).
2. **Answer the seven questions in section 9A.** They have no safe silent default. The questions in 9B have defaults; if you say nothing, I use them.
3. **Do the setup jobs in section 10.** Each has a date. Job 1 can start today.
4. **Forward the consultant page** (`docs/pertanyaan-konsultan-pajak.md`, in Indonesian; summary in section 11). Eight of its questions change what is printed on 2 Jan.

## 2. Your Phase 0 answers

| Question | Your answer | What it means for the build |
|---|---|---|
| Internet | Stable, phone hotspot as backup [Decided] | The app needs a connection to save a nota. It shows a clear "Tidak ada koneksi" state. No offline selling is built. Paper notas cover an outage. |
| Devices | Windows PC or laptop, Android tablet, Android phone, iPad or iPhone [Decided] | All can sell and look things up. Only the Windows PC prints. |
| Printer | Thermal 80 mm, on the Windows PC by USB [Decided] | Printing goes through the normal Windows driver. Other devices send the nota to the PC to print. |
| Approval when you are away | Senior cashier up to Rp 3,000,000 per nota [Decided] | Above that, only you approve, at the counter or from your phone. In Phase 1 your phone does not ring: the cashier calls or sends a WhatsApp message, you open the app, see the request and approve with your PIN. |
| Selling below zero stock | Warn but allow [Decided] | The sale goes through and lands on a "sold below zero" list. A setting can switch to blocking later. |
| If the app is not proven by January | No fallback to Toqoo [Decided] | The first version must be small and tested hard. See the decision point and the risk note in section 8. |
| Database | Firebase SQL Connect, latest version [Decided] | The latest versions as of December 2026 are used and then frozen. Sections 3 and 4. |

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
    FN["Server function<br/>(checks the PIN, makes exports)"]
    DB[("PostgreSQL database<br/>tables + money rules")]
    BK["Backups: daily, 7-day rewind,<br/>nightly copy outside Google"]
  end
  PC --> HOST
  HP --> HOST
  PC --> AUTH
  HP --> AUTH
  PC -- "read, save nota, print list" --> SC
  HP -- "read, save nota, ask PC to print" --> SC
  PC -- "approve with PIN" --> FN
  HP -- "approve from phone" --> FN
  FN -- "approved action" --> SC
  SC --> DB
  DB --> BK
```

In words: every device opens the same web app, signs in, and talks to SQL Connect. SQL Connect passes each request to the database, where the money rules live. A small server function checks PINs. Backups sit behind the database.

**The one rule: devices ask, the database decides.** A phone or PC never sends a total, a tax amount, a cost or a nota number. It sends what the cashier chose: items, quantities, unit, customer, payment. The database looks up the prices and works out the rest. The only money figures a device sends are ones a person types: nota discount, delivery fee, cash received, commission amount, and an approved manual price. Each is limited by role or needs approval. [Proposed]

**Who is asking is never taken from the device.** Google's server fills in the signed-in user. Every routine begins by checking, inside the database, that this user is an active member of that store with a role allowed to do that action. The check has to live inside the routine, because the database login the app uses is technically able to change any table. [Read] Actions that need a PIN can only be run by the server function, after it has checked the PIN. An automatic test for every read and every action proves that a user of store A cannot see or change store B, and that a Kasir cannot run an approver's action. [Proposed]

**One action, one database routine.** Saving a nota is a single routine inside the database that does all of this or none of it: takes the next nota number, writes the nota and its lines, works out discount, PPN and DPP nilai lain, takes stock out in FIFO order, records the payment and the cash or receivable entry, and writes the audit entry. Koreksi, Batalkan, cash in and out, opening and closing the drawer and receiving a tempo payment each get their own routine. [Proposed]

Why this shape:

- Two cashiers saving at the same moment are meant to queue for a few milliseconds, so two notas cannot get the same number and the same stock cannot be sold twice. [Proposed] So far only a small test routine has run, on PostgreSQL 16 rather than 18: 30 stock deductions sent at once gave 30 distinct, correct results. [Ran] The emulator handles one request at a time, so this does not yet prove the two-cashier case. That proof is the trial on the real Jakarta database with the real numbering and FIFO routine (go-live check 2).
- The money rules sit in ordinary PostgreSQL, which will still be supported in 8 years whatever happens to the Firebase layer around it.
- The tax example from the brief (Rp 4,820,000 gives PPN Rp 477,658) came out right from a routine called through SQL Connect on the emulator. [Ran]

**How a request reaches the routine: three routes, one trial.** The routines and the data are the same in all three, so the choice can be changed later without touching the money rules.

| Route | How it works | Depends on | Evidence so far |
|---|---|---|---|
| A. Direct call | The app's named action calls the routine directly | A SQL Connect feature Google calls "native SQL" and labels Preview: no promise against breaking changes [Checked] | Worked on the emulator [Ran]. Google's documentation names database routines as a use of the feature but does not show the calling line |
| B. Request slip | The app adds a row to a "requests" table through an ordinary SQL Connect action. The database runs the routine when the row arrives and writes the answer on the row | Only finished features. No Preview feature, no server function | Worked on the emulator in the second check: returned PPN 477,658 for 4,820,000, and returned a refusal as an answer [Ran] |
| C. Server function | A small program on Google's servers receives the request and passes it to the database | No Preview feature. But it goes to sleep when idle: with a nota every 11 to 18 minutes on average, many saves would wait a few seconds while it wakes (not yet measured), unless it is kept awake for about Rp 231,000 a month | Not run |

None of the three has run on a real Google project. The trial week tests all three with the same routine. My order of preference if they work: B, then A, then C. B comes first because an app meant to last 8 years should not hinge on a Preview feature. [Proposed]

The server function is needed in every case for one job: a PIN must be checked on the server and must not travel through SQL Connect, where it could end up in a log. After checking the PIN it files the approved action through SQL Connect's admin door. It does not keep its own line to the database in normal use, because the smallest database probably allows only about 25 connections. [Read] A direct line is built and tried once in the trial, as a last-resort door.

**Reading.** Screens read through named SQL Connect queries. A device cannot invent its own query. [Checked] Each query checks that the signed-in user belongs to that store with a role that may see it. Reports are built as database views.

**Keeping screens fresh.** In Phase 1 each list re-reads itself on a timer: the print list and approval requests every 10 to 15 seconds, stock and prices every few minutes, and a "Muat ulang" button is always there. The save routine checks the true stock at the moment of saving, so a slightly old stock figure on screen cannot cause a wrong sale. SQL Connect also has a live-update feature, added in April 2026. [Checked] Google does not say whether it is finished or still Preview. It is tried in the trial week and switched on later only if it behaves. Nothing in Phase 1 depends on it. [Proposed]

**Printing.** The nota is laid out as a web page 80 mm wide and printed through the Windows driver. Chrome or Edge (version 144 or later) can print straight to the printer without the print window. [Checked] This is switched on by a Windows policy file on the counter PC, not a tick box: you double-click a file I send, then make one normal print to set the printer, paper and margins. From then on that browser prints everything straight to the nota printer, so it is used only for the shop app. Thermal paper gives one copy per print, so the app prints as many copies as you set. A phone or tablet does not print; it puts the nota on the PC's print list. A locked PC keeps printing notas sent from phones. None of this has been tried on your printer yet; it is one of the first tests.

**Sign-in, roles and PIN.** Each person gets an own account that you create, with a password. Every user also has a 6-digit PIN, stored only as a scrambled value. Each cashier signs in on the counter PC once with the password; after that, a cashier taps their name and types the PIN to unlock the screen or to take over from a colleague, so every nota and every closing carry the right person. For you and the senior cashier the same PIN also approves. A PIN never signs anyone in on a new device; that needs the password. The idle lock time is a setting (default 5 minutes). Wrong PIN tries are counted against the person at the till who is asking: 5 wrong tries lock that person's requests for 15 minutes, and every try is logged. So a cashier cannot lock your PIN by guessing. An approval request expires after 30 minutes. Four roles: Pemilik, Kasir Senior, Kasir, Konsultan (lihat saja). [Proposed]

**Two stores.** One app, a switch in the top bar. Every nota, stock record and cash record belongs to one store. Customers are entered once and can be used by both stores, but tempo terms, limits and balances are kept per store, because the stores are two legal entities. Whether a store charges PPN is a setting with a start date, so the consultant's answer on your personal NPWP can change it without rebuilding anything. [Proposed]

**The trial week: what must be proven on a real Google project before screens are built.** Tue 8 to Fri 11 Dec, beside the calculation-rule work, which needs no Google project. It cannot start until setup jobs 1 and 2 are done.

- By Wed 9 Dec: which of the three saving routes the real service accepts; a 60-line nota sent as one piece; how a refused save appears in the app; two saves at the same instant with the real numbering routine; save time from the store's connection.
- By Fri 11 Dec: the store-membership checks on the real service; the server function's wake-up time; live updates, including a screen left open for over an hour; a schema change with the hand-written rules in place; the deploy pipeline end to end; backups switched on and one restore; a load test that fixes the database size; a nota printed on your printer.

## 4. The database on SQL Connect

| Choice | Proposal | Mark |
|---|---|---|
| Product | Firebase SQL Connect on Cloud SQL for PostgreSQL 18. The technical names still say "Data Connect"; it was renamed in April 2026. | Decided, Checked |
| Versions | "Latest" means latest at the start of the build, then frozen: Firebase tool 15.38.1, server libraries firebase-admin 14.5.1 and firebase-functions 7.4.0, web library 12.19.0 (13.4.0 only if the trial shows the generated code installs cleanly on it). Nothing updates by itself. Updates are tried on the practice copy first, about once a year or when a security fix requires it. | Read |
| Location | Jakarta (`asia-southeast2`). Moving later would mean a new database and copying the data across. The tax law requires books to be kept 10 years in Indonesia. | Checked |
| Plan | Blaze (pay as you go). The free plan cannot carry a live shop: no server functions, no automatic backups, and a daily cap on use. | Checked |
| Size | Smallest database (shared processor, 0.6 GB memory, 10 GB disk). Not yet measured. It probably allows only about 25 database connections. A load test in the trial week (two stations at several times normal speed, plus a month-end report) decides the starting size. Moving up later is an evening restart. | Read, not measured |
| Uptime promise | None at this size, and none on any single-server setup. The cheapest setup with a Google uptime promise is about USD 133 a month, about Rp 2.7 million. Not proposed. Paper notas cover an outage. | Checked |
| Backups | Daily backup with 7 kept, plus a 7-day "rewind to any minute". I switch both on through the deploy pipeline on the day the production database is created, because a database made by the Firebase tool has none. [Checked] Whether the rewind works on the smallest size is not yet confirmed. [Read] Plus a nightly copy outside Google, kept as 30 daily, 12 monthly and yearly copies. [Proposed] That copy may not include the money routines; if so they are re-applied from the repository after a restore. | Mixed, see text |
| Other settings set before the first real nota | Google's maintenance restarts fixed to early Sunday morning WIB. Deletion protection on. Disk grows by itself up to a limit. A budget alert by email at about one and a half times the expected bill, which warns but never switches anything off. Email alerts if the database is down or a backup fails. | Checked that none is on by default |
| Restore drill | First drill in the trial week on the practice copy. One full, timed restore before go-live. Then an automatic weekly test of the nightly copy that also checks the routines and rules are present. | Proposed, not yet run |
| Projects | Two: the practice copy and production. | Proposed |
| Deploying | All changes go to the practice copy first. A release to production waits for your approval click. The pipeline never forces a change that would drop a table or a column; that is a separate job with a fresh backup and your yes. The build environment I work in cannot reach the database [Checked], so the pipeline (GitHub Actions) is the only door to it, including for an urgent repair. It has not yet been run end to end. It needs a small tool of mine to apply the hand-written database files, and a GitHub login with full rights over the database, so access to this repository is as sensitive as access to the Google project. | Proposed, not yet run |

**Monthly cost.** Google's Jakarta list prices read on 5 Dec 2026. Rupiah at about Rp 18,100 per USD (the figure found for 8 Nov 2026). 11% PPN is assumed on top, as in the brief; how Google applies it to your account has not been checked.

| Item | USD before PPN | Rp with PPN |
|---|---|---|
| Production database with backups | 12.5 | about 251,000 |
| SQL Connect requests, Hosting, server function, logs | under 1 | under 20,000 |
| Practice copy database, running | 12.2 | about 245,000 |
| Practice copy database switched off between releases (disk only; not yet tried) | 2.2 | about 44,000 |
| If the load test fails: production one size up, instead of 12.5 | 35.7 | about 717,000 |
| Optional: keep the server function always awake | 11.5 | about 231,000 |

So: budget **about Rp 500,000 a month through the first quarter** (production plus the practice copy), then **about Rp 250,000 to 300,000** once the practice copy is switched off between releases. If the load test in December shows the smallest size is not enough, which the second check considers a realistic outcome, production alone is about Rp 720,000. The practice copy has free months at first, but they end as soon as its backups are switched on for the restore drill [Read], so I count it as paid from December.

The brief's figure of about Rp 170,000 was the United States price. Jakarta is about 30% dearer in dollars, and the rupiah is weaker than the brief assumed. Over 8 years the production database alone comes to about Rp 24 million at today's prices and rate.

**Upkeep that is certain within the 8 years.** Someone has to do these; plan on a short session about twice a year.

1. A PostgreSQL version upgrade, probably around 2030 to 2031. Google has not published the date; it is worked out from the previous version's dates. Skipping it adds about USD 17 a month, about Rp 343,000, more than the database itself. [Read, date inferred]
2. Google retires the server function's Node.js version about every two years: about four small upgrades. [Read]
3. One planned update of the Firebase tools a year, tried on the practice copy first.
4. A test print after browser updates.

## 5. Data model

Ground rules: [Proposed]

- Money is whole rupiah, stored as 64-bit whole numbers. Quantities are stored with decimals even though whole units are the default, so selling per metre can be allowed later without rebuilding.
- Every nota, stock record and cash record carries its store.
- A nota's date is the store's calendar date in WIB, set by the database. Google's servers run on UTC, 7 hours behind, so a sale at 06:30 on the 1st would otherwise fall into the previous tax month. The one exception is a paper nota entered afterwards: it keeps the date and number written on the paper, and needs approval. Tests cover a sale at 00:30 and at 23:30 on a month's first and last day.
- Notas, nota lines, payments, stock movements, money movements, approvals and the audit log can only be added to. A database rule refuses every edit and delete on them, including from the app's own login. A nota row itself never changes: that it was replaced or cancelled, its Coretax faktur number and its later payments are stored as added records that point to it, and the status on screen is worked out from those.
- That rule stops staff and the app. It does not stop someone with owner access to the Google project or the deploy pipeline. That is why that access is limited to you and one trusted second owner, and production releases need your approval.
- Items, customers and suppliers are switched off, never deleted.
- Each nota keeps the tax settings, the item names and units, and the store and buyer details it was printed with. Item names are about to be tidied and customers change address; an old nota must still reprint, and export to Coretax, exactly as it was.
- Every action that changes anything (saving a nota, Koreksi, Batalkan, a tempo payment, cash in or out, a bank deposit, opening and closing the drawer, an approval, a print request, entering a paper nota) carries a key made by the device, and the database refuses to apply the same key twice. This is needed because the Firebase library itself re-sends a request when its connection drops. [Checked in its source code] If no answer comes, the device re-sends with the same key up to three times, then stops and offers "Periksa nota ini", which looks the key up. It never makes a new key for the same cart.
- A sale below zero stock records an open stock movement with a provisional cost (the item's last known cost). When the purchase is entered later, a settlement record ties the movement to the new stock layer and posts the cost difference. The nota line is not touched; reports read cost through the movements.
- Until the first real nota, production may be emptied and reloaded, and a wrong opening load is fixed that way. After the first real nota nothing is ever emptied. Each opening-balance file carries a batch number, and loading the same batch twice is refused.

**How the records hang together**

- A store has items. An item has one or more selling units (dus, batang). Each unit has three prices, with history.
- A customer is entered once. Tempo terms and the balance owed are kept per store.
- A nota has lines, payments, and events (replaced, cancelled, Coretax number).
- Each nota line takes stock from the oldest stock layer first, through stock movements.
- Each cash session collects money movements. Each money movement has a kind and says what caused it.
- An approval request points to the nota or the action it is about.

**Phase 1 records**

| Group | Record | What it holds |
|---|---|---|
| Setup | Toko | Name, name on the nota, NPWP, address, bank account, PKP yes or no, nota prefix, opening float, approval limits, warn or block below zero, copies per print, idle lock time |
| | Pengaturan pajak | Per store, each with a start date: PPN rate, DPP fraction (11/12), prices include PPN, the rounding rule of section 6; for commission the base (50%), the rate (5%) and the tax object code |
| | Pengguna and keanggotaan toko | Account, name, role per store, active or not, PIN (scrambled), wrong-try counter |
| | Penghitung nota | The last number used, per store and day |
| Barang | Barang | Code, name, category, base unit, thickness, sheet size, volume per unit (5 decimals), main supplier, minimum stock, DJP goods code, active or not |
| | Satuan jual | The units an item is sold in and how many base units each holds, for example 1 dus = 15 batang, with the DJP unit code |
| | Harga | Price including PPN per item, unit and tier (Standar, Tukang, Langganan), with who changed it and when. The newest row is the current price. |
| Relasi | Pelanggan | Name, phone, address, type (Langganan, Tukang, Kontraktor, Internal), person or company, identity type (NPWP, NIK, passport, other) and number, usual nota type (Eceran or Faktur pajak), a note shown on Kasir, receives commission (needs a 16-digit NIK or NPWP), commission account, PTKP status (may stay empty until Phase 3). A built-in "Umum" customer. |
| | Syarat pelanggan per toko | Price tier, tempo allowed, limit, days |
| | Piutang awal | Unpaid 2026 tempo notas brought over from Toqoo: original number, date, customer, amount still owed, due date. No PPN, outside 2027 sales, bonus and tax files. Cannot be corrected or cancelled. Counts for the customer's limit and overdue check, and accepts payments, which get their own kind so they are reported apart. |
| Penjualan | Nota | Number, date, time, cashier, customer, Eceran or Faktur pajak, transaction code (default 04), tier, due date, subtotal, discount and who approved it, delivery fee, total, harga jual, DPP nilai lain, PPN, pembulatan, commission recipient and amount, the nota it replaces. As printed: store name, address and NPWP; buyer name, address and identity. For a paper nota: its paper number and the date it was entered. |
| | Baris nota | Item; as printed: item code and name, unit name, base units per selling unit at the time; quantity, price at the time, how the price was set (tier or approved manual price), discount share, line total, its harga jual, DPP nilai lain, PPN and pembulatan, DJP goods and unit codes (may be blank until the consultant answers) |
| | Pembayaran | Method (Tunai, Transfer, Tempo), amount, cash received and change; later tempo payments point to their nota or Piutang awal |
| | Kejadian nota | One added row per event on a nota: replaced by which nota, cancelled, with date, reason and approval; Coretax faktur number, date and status |
| | Nota ditahan | A parked cart. It has no number and touches no stock or money. |
| Stok | Lapisan stok | One layer per receipt of goods: quantity in, quantity left, cost per unit, date. Phase 1 fills these from the opening stock list. |
| | Mutasi stok | Every movement in or out, with the layer it used, its cost, and its cause: sale, Koreksi, Batalkan, opening load, adjustment. A sale below zero is marked open. |
| Uang | Sesi kas | Per store drawer: opened by and when, float, closed by and when, expected, counted, difference, note |
| | Mutasi uang | Every movement of money in the drawer or the bank account, with its kind (penjualan tunai, pelunasan tempo, kas masuk lain, pengembalian, biaya, pembelian tunai, prive, komisi dibayar, setoran bank) and what caused it. Tempo balances are worked out from notas and payments, never typed. |
| Kontrol | Permintaan aksi | Every request a device sent, with its key and the answer it got. This is what stops a double save. |
| | Permintaan persetujuan | Who asked, what for, the reason, the money difference, who approved or refused, when, at the counter or from a phone |
| | Log audit | Who did what, when, to which record, with the before and after |
| | Daftar galat | Every refused or failed save, with a short code the cashier can read out |
| | Antrian cetak | Notas waiting to be printed on the counter PC |
| | Batch saldo awal | Each opening load (stock, Piutang awal, float) with its batch number and totals |

**Later records, named now so nothing is forgotten.** Phase 2: Supplier, Pembelian and its lines, Pembagian ongkir, the settlement of sales below zero, Retur penjualan, Retur ke supplier, Stok opname, Deposit pelanggan, Utang supplier. Phase 3: Biaya, Prive, Lembar komisi, Masa pajak (to lock a filed month), the tax export files, and a monthly plain archive per store (Excel or CSV of notas, lines, payments, stock and money movements, plus the tax files as sent) kept on a disk at the store. The archive matters because the 10 years the law asks for is longer than the 8 years this app is planned for.

**Nota numbers.** The mockup's pattern `INV-MMDD-NNN` has no year and no store, so the same number would return every year and in both stores. Proposed: a prefix per store, then year, month, day, then the day's running number, for example `INV-270102-014`. A replacement nota takes the old number plus `-K`, and `-K2` if it is corrected again. The number is given at the moment of saving; an open cart shows "Nota baru". A nota entered from the paper book keeps the paper book's own pre-printed number. [Proposed, consultant to confirm against PER-11/PJ/2025 as amended in September 2026]

**Who may approve what.** [Proposed] In every row the senior cashier's approval is valid up to Rp 3,000,000 per nota; above that only you, at the counter or from your phone.

| Action | Kasir | Kasir Senior | Pemilik |
|---|---|---|---|
| Koreksi or Batalkan (cancel) | asks | approves with PIN | approves |
| Manual price on a line | asks | approves with PIN | approves |
| Nota discount above the free limit you set | asks | approves with PIN | approves |
| A cheaper price tier than the customer's own | asks | approves with PIN | approves |
| Tempo above the limit, or to an overdue customer, for one nota | blocked, asks | approves with a reason | approves |
| Cash out of the drawer above a limit you set | asks | approves with PIN | approves |
| Entering a paper nota afterwards | asks | approves with PIN | approves |
| Stock adjustment | no | asks | approves |
| Tempo terms, price tier and commission flag of a customer | no | no | yes |
| Price list, users, settings | no | no | yes |
| Seeing cost and margin | no | no | yes |

The amount compared with the Rp 3,000,000 limit: for Koreksi the larger of the old and the new nota total, for Batalkan the nota total. Every approval, every nota discount and every cash-out entry appears in that day's cash closing.

## 6. Calculation rules

All nine fixtures in the brief were recomputed and come out as written. Six things need a rule that the brief does not state.

1. **About 1 amount in 10 cannot satisfy all the tax formulas at once in whole rupiah.** The brief's rule is PPN = total x 11/111, harga jual = total - PPN, DPP nilai lain = harga jual x 11/12. Coretax works the other way round: PPN = 12% x DPP nilai lain. Tested on every amount from Rp 1 to Rp 5,000,000: for 9.9% of them the two disagree by Rp 1. Example: Rp 5,000 gives PPN 495 by the brief's rule, but 12% of its DPP nilai lain (4,130) is 496. Round shop prices are hit just as often. The brief's fixtures 1, 2, 3 and 6 are among the 90% where both agree, so they pass either way.

   This has to be chosen before 2 Jan, not at the first export, because a saved nota can never be edited. **Proposed default ("Coretax order"):** harga jual = amount x 100/111; DPP nilai lain = harga jual x 11/12; PPN = 12% x DPP nilai lain; each rounded to whole rupiah, half up. Where harga jual + PPN then differs from the amount paid, which is never by more than Rp 1 per amount, that rupiah is stored and printed as "pembulatan". The customer's total never changes. Reason: the second check on the Coretax research advises not to count on Coretax accepting a PPN that is not 12% of the DPP nilai lain. The rule is a setting, so the consultant's answer can still change it up to 1 Jan. [Open, consultant]

   Two tests come early, not in February. As soon as DJP's templates arrive (section 10), a Rp 5,000 row goes through DJP's own converter; that is a Windows program I cannot run, so you or the consultant run it with a file I supply. And in the first week of January one real faktur is imported into the CV's Coretax as a draft.

2. **Per line or on the nota total.** The Coretax faktur file is per line; the retail file is per nota. Adding up per line gives a different PPN than working on the total. In a test with made-up notas of 1 to 8 lines, a bit over a third differed, nearly always by Rp 1, occasionally by Rp 2 or 3, and the gap can grow with the number of lines: six lines of Rp 5,000 give 2,970 added up per line against 2,973 on the total under the brief's rule. The mockup's sample nota shows it: its three lines add up to PPN 477,657, its total gives 477,658. Proposed: a Faktur pajak nota is worked out per line and its totals are the sums. An Eceran nota is worked out on its total, and the difference is put on the largest line so the lines add up to the nota. On a Faktur pajak nota every line has the 1-in-10 chance of a Rp 1 pembulatan, so about 1 in 4 three-line fakturs (27%) and 2 in 5 five-line fakturs (41%) will show one. [Open, consultant]

3. **Nota discount and delivery fee.** Coretax takes discounts per line only, so a nota discount is spread over the lines, with the leftover rupiah on the largest line. The delivery fee you charge is part of the taxable price under the PPN law, so it becomes its own line and carries PPN. [Read, consultant to confirm for your ongkir]

4. **Freight split must add up exactly.** Fixture 4's 31,415 and 24,083 per sheet come out when the volume per sheet is taken to 5 decimals (0.04465 and 0.03423 m3, which add up to the brief's 6.995 m3). With the exact volumes the same sum gives 31,414 and 24,084, which is Rp 20 more than the bill. Rule, so the result is the same every time: each line's share = freight x line volume / total volume, rounded down, and the leftover rupiah go to the line with the largest share (fixture 4: 2,513,167 and 2,408,333, together exactly the Rp 4,921,500 bill). Cost per sheet = line share / quantity, rounded half up. The few rupiah this leaves per line (here +33 and -33) go to the rounding amount in point 5. Volume per sheet is stored to 5 decimals; the mockup shows 4, which would give a different modal.

5. **Stock value against money paid.** Whole-rupiah cost per sheet times quantity leaves a few rupiah unaccounted for on each purchase (Rp 29 on the fixture 4 purchase). Rule: that remainder is posted as a small rounding amount at purchase time, so stock value plus rounding always equals what was paid. On a purchase return the freight part is the stock value taken out minus the document value before PPN (fixture 5: 878,812 - 753,153 = 125,659), not sheets times freight per sheet, which would be 125,660. (Phase 2.)

6. **A Koreksi or Batalkan never changes a closed day or a locked tax month.** The old nota keeps its date. The reversal and the replacement nota are dated the day they are made, and the money goes through the cash session open on that day. In the same tax month, that month's sales and PPN fall. For an Eceran nota from an earlier month, the brief's retail-return setting applies (default: PPN is not reduced, marked "tanya konsultan"). For a nota that already has a faktur pajak, the app opens a Coretax task (faktur pengganti or pembatalan) and stores its number and date; once the month is locked it needs your approval. The month lock is built before the first PPN filing on Mon 1 Mar. [Proposed, consultant to confirm]

Two smaller points: the Barang screen shows the langganan margin as 10% where fixture 6 says 9.7%, so margins will show one decimal. And commission gross-up will be worked out once per recipient per month, as in fixture 7, not per nota, so the monthly sheet and the expense always agree.

## 7. What the mockup leaves open for Phase 1

The mockup was read screen by screen. These points affect Phase 1; each has a proposed answer. [Proposed]

| # | Gap in the mockup | Proposed answer |
|---|---|---|
| 1 | Batalkan has only a red button | A dialog with reason, how the money goes back, and approval |
| 2 | Retur has no approval step | Same approval as Koreksi (Phase 2) |
| 3 | The drawer formula misses several kinds of cash | Expected drawer = float + cash sales + cash tempo payments + other cash in - cash refunds - cash expenses - cash purchases - prive taken in cash - commission paid in cash - bank deposits. Each is a kind of Mutasi uang. Cash deposits from customers join in Phase 2. |
| 4 | No price override on Kasir | A manual price on a line, with approval, shown on the nota history |
| 5 | An item has one unit | Several selling units per item, each with its own three prices (dus and batang for plafon PVC) |
| 6 | Faktur pajak can be chosen for "Umum" | Faktur pajak needs a registered customer with NPWP or NIK and an address. The choice starts from the customer's usual nota type, not the cashier's memory. |
| 7 | No place for the Coretax faktur number | Number, date and status are added to the nota as an event and shown in Riwayat |
| 8 | The printed nota is not drawn | I draw the 80 mm nota first and show it to you before building Kasir: the CV's nota with PPN, the second store's without PPN wording, and a Faktur pajak sale's nota, which says the faktur follows from Coretax |
| 9 | No cash received and change | Added for Tunai |
| 10 | Tempo due date is mentioned but not drawn | Defaults to nota date plus the customer's days. Limit and overdue are checked at saving. Over the limit or overdue: blocked, unless the senior cashier or you allow that one nota with a reason. |
| 11 | Delivery fee has no line in the total | Shown as its own line, inside the total and the PPN |
| 12 | Customer form lacks type, internal flag, identity type | Added |
| 13 | Item form lacks code, thickness, active flag | Added |
| 14 | Koreksi only covers a paid nota | For an unpaid tempo nota the amount owed changes instead of a refund. A Koreksi with a higher total collects the difference by cash or transfer, or adds it to the tempo balance. |
| 15 | "Jadi deposit" offered as a refund | Hidden until Phase 2, when deposits exist. In Phase 1 refunds are by cash or transfer. |
| 16 | Commission after a Koreksi | The replacement nota asks for the new commission amount, pre-filled with the old one |
| 17 | Settings lack float, limits, prefix, copies, warn or block | Added to Pengaturan |
| 18 | No audit screen | A simple list for Pemilik, plus the error list |
| 19 | Plafon PVC and wall panel shown inside the CV | Follows which store each item is loaded into |
| 20 | Nothing on correcting a nota from an earlier day or month | Rule 6 in section 6 |
| 21 | An item with no price for the nota's tier (Toqoo has two prices, so Langganan starts nearly empty) | The Standar price is used and the line shows that it was |
| 22 | Receipts | A tempo payment prints a kwitansi. Closing the drawer prints a summary. |
| 23 | Practice and real app look the same | The practice copy shows a coloured bar "LATIHAN - bukan nota asli" on every screen and every printed practice nota |

## 8. Phase 1 plan

**Goal:** the shop can sell, print, correct and close the day on the new app from the first selling day of January 2027.

**In Phase 1**

- Sign-in, roles, PIN, user management, idle lock
- Pengaturan: stores, tax settings, payment methods, nota options, limits
- Barang with units, three prices, Excel import that can be re-run
- Pelanggan with tempo terms and tax identity, Excel import that can be re-run
- Kasir: search, cart, unit choice, tier, customer, Eceran or Faktur pajak, nota discount, delivery fee, Tunai with change, Transfer, Tempo with limit check, commission recipient and amount, hold nota, save, print
- Riwayat nota with reprint
- Koreksi and Batalkan with approval at the counter or from your phone
- Kas harian: open; cash out and other cash in (kind: biaya, pembelian tunai, prive, komisi dibayar, lain-lain; amount, note, who; approval above a limit); bank deposit; close with a printed summary. The Phase 2 Pembelian and Phase 3 Biaya screens later attach a purchase or an expense category to these entries, so nothing is typed twice.
- Receiving a tempo payment (the simple form), also against Piutang awal, with a kwitansi
- Opening load from Excel: stock, Piutang awal, float. Before it: count sheets per store printed from the new item list. After it: an opening-stock list per store (quantity x Harga Modal, total) printed for your signature and for the consultant.
- Penyesuaian stok: one item, plus or minus, with a reason, approved by you. Without it a miscount found in the first days could not be fixed until the Stok opname screen.
- Print list from phones and tablets to the PC
- "Sold below zero" list, audit list, error list
- Entering a paper nota afterwards, with its paper number and date, and approval
- Backups, alerts, "Tidak ada koneksi" state

**If a week runs late, this goes first, in this order:** (1) hold nota; (2) selling from phones and tablets, so only the PC sells while phones still look up and approve; (3) the second store on day one, if you chose both at once.

**Not in Phase 1.** The brief put Supplier, Pembelian, Stok opname, Retur and Utang & piutang before go-live. This plan moves them into January. That is the price of the 2 Jan date. Until they exist:

- Goods received in January are entered late. The items sell below zero with a warning and a provisional cost, settled when the purchase is entered. Keep every supplier nota, faktur and SPIL bill from 1 Jan in one folder; they are entered from about 10 Jan. Until then the stock and profit shown for those items are provisional.
- A return on a retail nota made in the app, with goods fit to sell, is handled as a Koreksi. A return on a Faktur pajak nota, of damaged goods, or of goods sold before 2 Jan through Toqoo is written in the paper book and entered when the Retur screen exists; if money must go back at once, it is a cash-out entry.
- A buyer who needs a faktur pajak before the export exists (6 Feb) gets it typed into Coretax by the consultant from the nota detail, which shows each line's harga jual, DPP nilai lain and PPN. The Coretax number is then entered on the nota.

**The side-by-side run.** The practice copy holds Toqoo's current prices, so totals match without price overrides; production gets the January price list. Each evening you send a photo of Toqoo's daily closing. Two ways to feed the practice copy, and I can only choose once I see Toqoo's sales export (job 4):

- If the export has nota lines: I replay each day's export through the same saving routine for the arithmetic proof, and the cashiers key about 10 notas a day for training.
- If it does not: someone keys the day's 30 to 50 notas after closing, about an hour a day. Question 9A-6 asks who.

**Timeline.** It assumes approval by Mon 7 Dec. The first selling day does not move; a late job shortens the side-by-side run or means starting on paper notas.

| When | I build | You see or do |
|---|---|---|
| Sat 5 to Mon 7 Dec | Setup guide and Excel templates sent on the day you approve | Approve; answer 9A; start job 1 |
| Tue 8 to Fri 11 Dec | Trial week on the practice copy (section 3). Beside it: calculation rules with the fixtures as tests | A short result note: saving route and database size are fixed |
| By Sun 13 Dec | Tables and rules, sign-in and PIN, Pengaturan, Barang with import, Pelanggan with import | Your item list from the Toqoo export, in the practice copy |
| By Sun 20 Dec | Kasir, saving, the printed nota, Riwayat, Kas harian with cash in and out, tempo payment, held notas | A nota printed on your printer; a day closed |
| Mon 21 to Wed 23 Dec | Koreksi, Batalkan, approvals at the counter and from the phone, print list. Practice days: cashiers try the app, nothing is counted | Approving a correction from your phone |
| Thu 24 to Wed 30 Dec | Counted days: Thu 24, Sat 26, Mon 28, Tue 29, Wed 30, and Fri 25 or Sun 27 if the shop is open. At most 5 to 7 days. Beside it: stock adjustment, paper nota entry, opening-load import, and a full rehearsal load into the practice copy from Toqoo's stock report, timed | Daily totals compared with Toqoo to the rupiah |
| By Mon 28 Dec | Production complete except quantities: items, January prices, customers, users and PINs, settings, printer, backups on and one nightly copy seen. Count sheets printed per store. The item list is frozen from here | You sign the sample prints |
| Mon 28 to Wed 30 Dec | Dress rehearsal on production: real users and PINs, a nota from each device, printing from the PC and from a phone, a Koreksi with approval, closing the day. Then production is emptied and rebuilt by the pipeline | You approve a correction on the real system |
| Wed 30 Dec, evening | I send the status of every go-live check | **You decide: start Sat 2 Jan, or paper notas on Sat and start Mon 4 Jan** |
| Thu 31 Dec | | Stock count. One person keys counts into the prepared Excel as the sheets come in. After closing: Toqoo exports (job 11) |
| Fri 1 Jan | Load stock, Piutang awal and float. Reconcile three totals: number of items, stock value against the count sheets, Piutang awal against Toqoo. One test nota saved, printed, corrected and cancelled | You sign the opening-stock list |
| Sat 2 Jan | First selling day | |
| Sat 2 to Sat 9 Jan | First-week watch (below). One real faktur imported into Coretax as a draft | |
| By about Sun 10 Jan | Pembelian and Supplier, settlement of sales below zero, entering the Coretax number on a nota | |
| By about Sun 17 Jan | Stok opname, Retur, Utang & piutang, deposits | |
| Mon 1 Feb | Second store goes live, if you chose "CV first" | |
| By Sat 6 Feb | Faktur pajak export for Coretax | January fakturs must be uploaded and approved by the 20th; tax news sites report the date does not move for a weekend, so treat Fri 19 Feb as the deadline [Read, consultant to confirm] |
| By Mon 8 Feb | Komisi sheet and the PPh 21 figure | PPh 21 for January: pay by Mon 15 Feb, file by Mon 22 Feb |
| By Mon 22 Feb | Biaya, reports, PPN recap, month lock | PPN for January: by Mon 1 Mar |

**Go-live checks.** I report on each on Wed 30 Dec.

1. Fixtures 1, 2, 3 and 6, the ones Phase 1 uses, pass as automatic tests. The others exist as tests and wait for their phase.
2. Two cashiers saving at once on the practice copy, with the real numbering and FIFO routine: no shared number, no lost stock.
3. The nightly outside copy has been restored into a new database, the practice app pointed at it, one nota saved and printed, the routines and rules counted and found present, and the time written down.
4. On at least 3 counted days, including the last two, sales per payment method and the expected drawer equal Toqoo's to the rupiah. For every other counted day the difference has a written cause that is not an app fault.
5. You have signed a printed sample of each: Eceran nota, Faktur pajak nota, replacement nota, a 30-line nota, kwitansi, closing summary, in the agreed number of copies. A phone has sent a nota to print.
6. Each cashier has made, corrected and cancelled practice notas, received a tempo payment, recorded cash out, closed a day, and done the paper-nota drill.
7. Pre-numbered paper nota books and a printed price list are at the counter.
8. Production: backups on, settings checked, every device signed in, the counter PC prints, and after the load on 1 Jan the three opening totals reconcile.
9. The consultant has answered the questions due 14 Dec, or you have accepted the defaults in writing.

**The first week, and when something breaks.** I cannot look into the live database from my build environment, so this is arranged beforehand:

- Every refused or failed save shows a short code on screen and is written to the error list, which you can open and send to me.
- A read-only health check that I can run through the pipeline.
- The counter rule: if saving fails for 10 minutes, switch to paper notas and call you. A one-page counter card in Indonesian covers hotspot, restart and paper.
- Google's alert emails go to you, with one line each from me on what to do.
- An update never interrupts an open cart.
- Keep a session open with me from Sat 2 to Sat 9 Jan.
- Keep the Toqoo login alive through January, for looking things up.

**Paper notas are the fallback**, for an outage and for a late start. One pre-numbered book per store, with the content the consultant approves: the CV's with name, address, NPWP and "harga sudah termasuk PPN"; the second store's with its own name and no PPN wording. A paper nota is entered into the app before that day's closing where possible, otherwise into the next open cash session with its paper date and a flag. A price list printed from the app each week sits at the counter, because the app shows nothing without a connection.

**Risk note, said plainly.** Four weeks with no fallback to Toqoo is tight. The brief asks for two weeks of correct daily closings before switching. This plan gives at most 5 counted days (7 if the shop opens on Christmas Day and on Sunday 27 Dec), and Phase 1 grew in this revision. Four things would make it late: setup jobs 1 and 2 slipping past Tue 8 Dec; the trial week showing that none of the cheap saving routes works on the real service; the item list or the January prices arriving late; or a counted day that does not match for a reason I cannot find quickly. The decision on Wed 30 Dec exists so that a late start is your choice with the facts in front of you, not a surprise on Saturday morning.

## 9. Open points for you

### 9A. Please answer these. A silent default would be risky.

| # | Question | What hangs on it | My recommendation |
|---|---|---|---|
| 1 | First selling day: Sat 2 Jan or Mon 4 Jan? | Sat 2 Jan leaves no spare day after the load on 1 Jan. Mon 4 Jan leaves two, but Saturday is sold on paper notas or the shop is closed. | Aim for Sat 2 Jan; decide finally on Wed 30 Dec |
| 2 | Both stores on day one, or the CV first? | With "CV first", the second store keeps selling panels and plafon PVC through Toqoo, as today, and moves on Mon 1 Feb. That halves the load, the training and the printing work on day one, and does not wait for the consultant's answer on your personal NPWP. It only works if Toqoo stays usable in January and the second store may keep its current nota for one more month. | CV first |
| 3 | How many physical cash drawers are at the counter, and is the second store's cash kept apart from the CV's? | The two sets of books must each close their own cash. If both stores share one drawer today, a second box is needed from the day the second store starts. | One drawer or box per store, each with its own float and closing |
| 4 | May the senior cashier approve their own Koreksi and Batalkan within the limit? | Cancelling a cash nota is the way cash can leave the books unseen. | Own Koreksi yes. Own Batalkan of a cash nota no; that goes to you. Every self-approval is listed in the daily closing. |
| 5 | How many notas a week are paid part cash, part transfer? | Phase 1 has one payment method per nota. A split payment would be saved as Tempo with two payments (registered customer) or as two notas (walk-in). If it happens daily, split payment moves into Phase 1 and something else moves out. | One method per nota |
| 6 | Which days is the shop open from Thu 24 Dec to Sun 3 Jan? And who keys notas into the practice copy, when, if Toqoo's export cannot be replayed? | It sets the real number of counted days and whether the side-by-side run is workable for your staff at year end. | — |
| 7 | From 2 Jan every price in the app includes PPN. Are the January shelf prices the same rupiah as today's, or raised? When is the list ready? | Every nota price comes from this list. Toqoo's export has today's prices from a store that does not charge PPN, and only two of the three tiers. | First version by Sun 20 Dec, final by Mon 28 Dec |

### 9B. These have defaults. If you do not answer, the default is used.

| # | Question | Default |
|---|---|---|
| 1 | How many copies per nota, and who gets each? | 2: customer and store |
| 2 | Manual price on a line: always needs approval, or only below the langganan price? | Always |
| 3 | How much nota discount may a cashier give without approval? | None; any nota discount needs approval, like a manual price |
| 4 | May a cashier pick the Tukang or Langganan tier for a customer not registered at that tier? | No; the tier follows the customer, a cheaper tier needs approval |
| 5 | The Rp 3,000,000 limit on a Koreksi: measured on the nota total, or on the money difference? | The nota total (the larger of old and new) |
| 6 | Who may create a customer? | Any cashier may enter name, phone, address and tax identity. Tempo terms, tier and commission flag only you. |
| 7 | Do cashiers see cost and margin? | No |
| 8 | Cash out of the drawer without approval, up to how much? | Rp 500,000 per entry |
| 9 | Own interior projects at cost ("Modal"): a fourth price mode now, or a manual price you approve? | Manual price you approve, until Phase 2 |
| 10 | Do you sell anything in fractions (per metre, half a sheet)? | No, whole units only |
| 11 | Nota number pattern `INV-270102-014`, and the prefix for the second store | As shown; second store's prefix chosen with its name |
| 12 | How many Windows PCs at the counter, and Chrome or Edge? Is a cash drawer wired to the printer? | 1 PC, Chrome, no wired drawer |
| 13 | Do the three warehouse and driver staff get accounts (a "Gudang" role: sees stock and today's notas for picking, no prices, cannot sell)? | Not in Phase 1 |
| 14 | A customer overdue in one store: also blocked from tempo in the other? | A warning only |
| 15 | Commission on goods sold by the second store: which store pays it? (The brief's open question.) | The cashier can enter recipient and amount on a second-store nota so nothing is lost; nothing is posted or paid until you and the consultant answer |
| 16 | Unpaid 2026 tempo notas: loaded into which store? | The CV's store, as Piutang awal, reported apart, until the consultant says whose they are |
| 17 | Default freight split for Pembelian: by volume, value or quantity? | By volume, as SPIL bills |
| 18 | Do 9 mm and 12 mm plywood come from Wijaya or the BT supplier? (Needed for the item list.) | Left as in Toqoo until you say |
| 19 | Do you sell to government offices, schools, village governments or state companies? | No. If yes, tell me before 2 Jan; those notas use a different Coretax code. |
| 20 | Keep the practice copy running after go-live (about Rp 245,000 a month), or switch it off between releases (about Rp 44,000)? | Running through January, then switched off between releases |

## 10. Setup jobs only you can do

A late job shortens the side-by-side run or means starting on paper notas. Your time from 8 to 31 Dec, as an estimate: about half an hour on most days for checking and answering, and most of the day on 28, 30 and 31 Dec and 1 Jan.

| # | Job | Needed by | What waits if it is late |
|---|---|---|---|
| 1 | A Google account that owns the project, with 2-step login, a second owner you trust, a payment card, and a second card or billing contact. Two Firebase projects on the Blaze plan: practice copy and production. **Can start today.** | Mon 7 Dec | The trial week |
| 2 | Connect this GitHub repository to those projects, following the guide I send on the day you approve. I try a keyless login first and fall back to a stored key file. | Tue 8 Dec, morning | The trial week |
| 3 | The printer's brand and model | Tue 8 Dec | The printing test |
| 4 | Raw Toqoo exports: the stock report, the customer list, and one week of sales with nota lines if Toqoo can export them. They supply names and codes, not January prices. | Tue 8 Dec | The imports and the side-by-side method |
| 5 | The staff list with roles, and who is the senior cashier | Tue 8 Dec | Sign-in |
| 6 | DJP's three Coretax template packages (faktur keluaran, retail digunggung, BP21): download the zip files from pajak.go.id and send them to me in this chat. My environment cannot open that site. | Sat 12 Dec | The rounding test of section 6 |
| 7 | The item list in my Excel template: code, name, category, store, base unit, each selling unit and how many base units it holds, the three prices per selling unit, thickness, sheet size, minimum stock. And the customer list per store: at least every customer with an unpaid tempo nota, every commission recipient and your own project customers, with tier, tempo terms, NPWP or NIK and address. | Sun 13 Dec | The practice copy runs on raw Toqoo names |
| 8 | Store details: the CV's NPWP, address and bank account; the second store's name, NPWP, address and account; which items belong to which store. And the consultant's answers due 14 Dec. | Mon 14 Dec | The printed nota and the paper books |
| 9 | Counter PC print setup with my one-page guide. An account for the backup storage outside Google, which I name in the guide, and a safe place for its key. Order the pre-numbered paper nota books. | Fri 18 Dec | Go-live checks 3, 5 and 7 |
| 10 | The January price list: Standar, Tukang, Langganan, including PPN, per item and selling unit | First version Sun 20 Dec, final Mon 28 Dec | Production cannot be completed |
| 11 | On Thu 31 Dec after closing: the stock count, Toqoo's list of unpaid tempo notas (number, date, customer, amount owed, due date) and Toqoo's stock report for Harga Modal. Before the Toqoo login ends: a full export of 2026 sales, stock and customers. | Thu 31 Dec | The opening load |
| 12 | DJP goods codes for the main categories and unit codes, with the consultant | Sat 30 Jan | The faktur export |

## 11. Questions for the tax consultant

The page to forward is `docs/pertanyaan-konsultan-pajak.md`. It is in Indonesian, stands alone, and includes the seven questions from the brief. Summary, with the default used if no answer arrives by the date:

| # | Question | Needed by | Default without an answer |
|---|---|---|---|
| 1 | From which date does the CV charge PPN? (brief) | Mon 14 Dec | From the first selling day of January |
| 2 | Personal turnover passed Rp 4.8 billion in 2026: is the personal NPWP PKP from 2027, so the second store also charges PPN? (brief) | Mon 14 Dec | Second store non-PKP, no PPN on its notas; a setting with a start date |
| 3 | Tukang and contractors who buy for their work: faktur pajak with NIK or NPWP, or a retail nota? (brief) | Mon 14 Dec | Retail nota unless the buyer asks for a faktur pajak |
| 4 | The rounding rule of section 6 point 1: which figure gives way, and may the Rp 1 be shown as pembulatan? | Mon 14 Dec | "Coretax order" with pembulatan |
| 5 | PPN per line or on the nota total? | Mon 14 Dec | Per line on Faktur pajak notas, on the total for Eceran |
| 6 | Nota number pattern and required content of the retail nota; the paper book's own number series | Mon 14 Dec | As proposed in section 5 |
| 7 | Does the delivery fee the store charges carry PPN as its own line? | Mon 14 Dec | Yes |
| 8 | Sales to government bodies and state companies, if any: how are those notas made? | Mon 14 Dec | None are made |
| 9 | Existing stock: how does it enter the CV, at what value, with which document? (brief) | Mon 28 Dec | Counted on 31 Dec at Toqoo's Harga Modal; a signed opening-stock list per store |
| 10 | Unpaid 2026 tempo notas and supplier debts of the old store: do they stay personal or move into the CV, and whose drawer and bank account receive the payments? | Mon 28 Dec | Loaded as Piutang awal, no PPN, reported apart |
| 11 | Goods sold in December and returned in January: in whose books? | Mon 28 Dec | Refund as a cash-out entry, goods through a stock adjustment, both flagged |
| 12 | Do SPIL freight invoices carry PPN that can be credited? (brief) | Sat 9 Jan | Recorded as on the invoice; not credited until confirmed |
| 13 | Return, Koreksi or Batalkan on a retail nota from an earlier month: may PPN be reduced, and with which document? (brief) | Sat 9 Jan | PPN not reduced |
| 14 | Koreksi or Batalkan of a nota that already has a faktur pajak: faktur pengganti or pembatalan, and who does it in Coretax? | Sat 9 Jan | The app opens a task; nothing is sent to Coretax by the app |
| 15 | A customer deposit before delivery: how is PPN handled, especially on a Faktur pajak nota? | Sat 9 Jan | Deposits wait for the answer |
| 16 | Retail sales in the SPT Masa PPN: one row per nota, or one row for the month? | Sat 30 Jan | The app can produce both |
| 17 | DJP unit codes for batang, keping, kaleng and dus, and goods codes | Sat 30 Jan | Left blank on the nota lines until answered |
| 18 | A buyer whose faktur used the NIK option reportedly cannot make a nota retur in Coretax. Register faktur customers with a 16-digit NPWP where possible? | Sat 30 Jan | Yes, where the customer has one |
| 19 | Is the faktur upload deadline the 20th of the next month, and does it stay on the 20th when that is a Saturday (20 Feb 2027)? | Sat 30 Jan | Treat Fri 19 Feb as the deadline |
| 20 | Run the file I supply through DJP's converter and tell me the result | Sat 30 Jan, sooner if possible | — |
| 21 | Commission: is PPh 21 due in the month of the sale or of the payment? What if the recipient is a company? (brief) | Mon 8 Feb | Month of payment; company recipients held until answered |
| 22 | Commission slips (BP21): is tax object code 21-100-23 right? A NIK appears to be compulsory, so does the 3% no-NIK case still exist in practice? | Mon 8 Feb | A commission recipient needs a NIK or NPWP |
| 23 | Commission on goods sold by the second store: which entity pays and withholds? | Mon 8 Feb | Recorded, not posted or paid |
| 24 | Do the CV and the personal NPWP each need their own 10-year archive? | Mon 8 Feb | One archive per store |

## 12. What I might be wrong about

1. **The saving path.** Three routes exist and none has run on a real Google project. Two worked on the emulator; the emulator cannot show two cashiers colliding. If all three disappoint in the trial week, the plan has no fourth route and the date is in danger. I think that is unlikely, because route C uses only long-established parts, but it is the slow one.
2. **Putting the money rules inside the database.** It gives the strongest protection against two cashiers colliding and against a device sending wrong numbers. The counter-argument: database routines are harder to read and change than ordinary app code, they sit outside Google's tooling (they need their own small installer, and a check after every schema change and every restore that they are still in place), and the cart preview on screen repeats some of the same arithmetic. I plan to guard that with tests that compare the two on thousands of random carts. My own tests here run on PostgreSQL 16; the pipeline must run them on 18.
3. **The date and the scope.** Phase 1 grew in this revision, because the reviewers were right that a shop cannot close its day without cash-out entries, a customer list and a way to fix a miscount. The date did not move. I have not built on SQL Connect in production before this project. If the trial week or the counted days turn up something structural, the honest answer is a later start on paper notas.
4. **"CV first" (9A-2).** I recommend it because it halves the work of day one. The counter-argument: two systems at the counter for a month, the second store's January books stay in Toqoo, and it fails outright if Toqoo cannot be used in January or the second store must print a new name on its notas from 1 Jan. You know those facts; I do not.
5. **Tax details, and the rounding rule in particular.** Everything about Coretax formats comes from secondary sources. My proposed rounding rule departs from the brief's wording on the strength of one research finding. Both rules give the same figures on 90% of amounts and on all your fixtures, and the rule is a setting, but the consultant should choose it, not me.
6. **Backup and restore.** Read, not run. If the 7-day rewind does not work on the smallest database, the next size (about Rp 720,000 a month) is needed.
7. **The deploy pipeline.** Not yet run end to end, and it is the only way I can reach the database.
8. **Database size.** The smallest size is unproven. The load test may move the monthly cost from about Rp 250,000 to about Rp 720,000.
