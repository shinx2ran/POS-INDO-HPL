# Indo HPL POS: proposal for approval (revision 3)

Prepared 5 Dec 2026 from the build brief (`docs/pos-app-build-brief-2026-12.md`), your Phase 0 answers, the mockup canvas and two rounds of documentation research. The first draft was then read by four independent reviewers: business and tax rules, arithmetic, technical feasibility, and "can the shop really open in the first days of January". Revision 2 carried their corrections. Work on my machine started after your approval.

**Approved by you on Sun 6 Dec 2026, as written.** Your answers to section 9A are recorded there. The database stays Firebase SQL Connect in Jakarta, chosen again on 6 Dec after comparing Supabase and other options.

**Revision 3, also 6 Dec, after approval:** you asked to focus on the app's logic first and then decided four points in a question form (tax basics now and paperwork later; one-time count links for stock opname; all tables designed now and built in order; Google set up after the code is tested); this revision writes your decisions, and what follows from them, into the plan. Everything else stays as approved.

**What changed since the first draft** (the last four rows: 6 Dec, after approval)

| Area | Before | Now |
|---|---|---|
| Closing the day | Kas harian could not record cash leaving the drawer for expenses, cash purchases or prive, so the day could not close | Cash in and cash out, each with a kind, are in Phase 1 |
| Proof before go-live | The side-by-side run started before the features it needs were built | Re-ordered. Two past weeks of Toqoo sales are replayed through the app, a checkpoint on Sun 20 Dec, and a decision point on Wed 30 Dec |
| PPN rounding | Keep the brief's rule, test it in February | A rule chosen before the first nota, because saved notas can never be edited |
| Saving path | Two routes | Three routes tested in a trial on Google (now Mon 21 to Wed 23 Dec); the one that needs neither a Preview feature nor a server function is preferred. If all three fail, Supabase is the named fallback (section 12, item 1) |
| Monthly cost | About Rp 246,000 | About Rp 250,000 for production. The practice copy is free for its first 3 months (now until about 21 March, because it is created later), then about Rp 245,000 more in any month it runs. If the load test fails: about Rp 720,000 for production |
| Second store | Starts the same day | My recommendation: the CV first, the second store on 1 Feb, if the consultant's answer allows it. Your call, section 9 |
| Records | The nota pointed to the item and the customer | The nota keeps the words it printed. Unpaid 2026 notas are kept apart as "Piutang awal" |
| A wrong statement | "Jakarta is not offered on the free plan" | Removed. That limit belongs to another location. The paid plan is still needed, for other reasons |
| Data location (6 Dec, after comparing other databases) | "The tax law requires books to be kept 10 years in Indonesia", read as "the server must be in Jakarta" | The law asks for the books at the company's own address and does not mention servers; a monthly archive at each store is meant to meet that (consultant question 25). Jakarta stays, for the margin it gives. Backups and the nightly outside copy are to be kept in Indonesia too (section 4) |
| Scope (6 Dec, after approval) | Before the first selling day: selling, correcting and closing the day. Supplier and Pembelian about Sun 10 Jan, Stok opname about Sun 17 Jan, reports by Mon 22 Feb | All tables for the modules you listed (Penjualan, Pelanggan, Supplier, Pembelian, Stok opname and the six reports) designed this week. Built in order: the cashier core first (what selling needs, Koreksi and approvals included, by Sun 20 Dec); Pembelian and Supplier by Sun 20 Dec; Stok opname and six reports by Sun 27 Dec; anything unfinished follows in early January without blocking selling. Retur, deposits and the tax paperwork stay later. [Decided 6 Dec] (sections 5 and 8) |
| Stock opname (6 Dec, after approval) | Paper count sheets keyed into Excel; a Stok opname screen in January | One-time count links in the app: one link or QR code per counter, a phone sends its count once, counts wait as a draft until you approve. Paper count sheets stay as backup. Your idea of a one-time Claude chat link was not taken (section 3). [Decided 6 Dec] |
| Google timing (6 Dec, after approval) | Your jobs 1 and 2 by Mon 7 and Tue 8 Dec; trial on Google Tue 8 to Fri 11 Dec, before the screens were built | Built and tested on my machine first. Jobs 1 and 2 on Sat 19 and Sun 20 Dec; trial on Google Mon 21 to Wed 23 Dec; practice app live on Google by Wed 23 Dec evening. This is tighter; see the risk note in section 8. [Decided 6 Dec] |
| Tax (6 Dec, after approval) | PPN arithmetic in Phase 1; tax files, PPN recap, komisi sheet, month lock and archive in February | The same, now stated as a rule: the PPN-inside-price arithmetic and each nota line's tax fields from the first nota; the choices waiting for the consultant stay settings; the tax paperwork stays in February (section 6). [Decided 6 Dec] |

How sure each statement is:

- **[Decided]** your answer or instruction
- **[Checked]** read in a current source and confirmed by a second, independent pass
- **[Ran]** tried on the Firebase emulator (Google's test copy of the service, running on my build machine and not on Google's servers) on 5 and 6 Dec 2026, with small test routines on PostgreSQL 16. Not yet on a real Google project, where the database will be PostgreSQL 18
- **[Read]** read in a current source, but a second pass could not confirm it first-hand, or it can only be settled on a real Google project
- **[Proposed]** my recommendation, waiting for your yes or no
- **[Open]** needs an answer from you or the tax consultant

Limit of the research: this build environment could not open firebase.google.com, Google Cloud's documentation or pajak.go.id. Firebase facts come from a mirrored copy of the documentation, the published packages and source code, and Google's price pages. Tax facts come from search summaries and open-source tax exporters, not from DJP's own pages.

Two words used throughout: **production** is the real shop's app and data. The **practice copy** (programmers call it staging) is a second, separate copy of the app with its own data, used for trials, training and trying every change first.

## 1. What I need from you

1. **[Done 6 Dec: approved as written]** **Approve or change** the proposals: how the app is put together (section 3), the database set-up and its monthly cost (section 4), the data model (section 5), the calculation rules (section 6), the answers to the mockup's gaps (section 7) and the Phase 1 plan (section 8).
2. **[Done 6 Dec: all answered]** **Answer the six open questions in section 9A** (question 1, the first selling day, is decided). They have no safe silent default. The questions in 9B have defaults; if you say nothing, I use them.
3. **Do the setup jobs in section 10.** Each has a date. As you chose on 6 Dec, jobs 1 and 2 (the Google projects and the GitHub connection) are now on Sat 19 and Sun 20 Dec; if you find a free hour earlier, doing them earlier only helps. New: a supplier list by Sun 20 Dec (job 7).
4. **Forward the consultant page today, or on Mon 7 Dec at the latest** (`docs/pertanyaan-konsultan-pajak.md`, in Indonesian; summary in section 11). Its first nine answers (and, if possible, the Singapore part of question 25) are due Mon 14 Dec. The nine change what is printed on the first selling day, so the consultant needs the whole week. Add one question of your own when you forward it: whose name and NPWP the Google bill should carry (section 10, job 1, step 4), so the answer is there before Sat 19 Dec.
5. **Say yes or change the new proposals of revision 3 by Sat 12 Dec**, while the tables are designed: the count-link details (section 3), the swappable data layer (section 3), what the new records hold, the six reports' access and printing (section 5), and any gap I find in the mockup's Supplier, Pembelian, Utang & piutang, Stok opname and Laporan screens (section 7). If you say nothing, I use them.

## 2. Your Phase 0 answers

| Question | Your answer | What it means for the build |
|---|---|---|
| Internet | Stable, phone hotspot as backup [Decided] | The app needs a connection to save a nota. It shows a clear "Tidak ada koneksi" state. No offline selling is built. Paper notas cover an outage. |
| Devices | Windows PC or laptop, Android tablet, Android phone, iPad or iPhone [Decided] | All can sell and look things up. Only the Windows PC prints. |
| Printer | Thermal 80 mm, on the Windows PC by USB [Decided] | Printing goes through the normal Windows driver. Other devices send the nota to the PC to print. |
| Approval when you are away | Senior cashier up to Rp 3,000,000 per nota [Decided] | Above that, only you approve, at the counter or from your phone. In Phase 1 your phone does not ring: the cashier calls or sends a WhatsApp message, you open the app, see the request and approve with your PIN. |
| Selling below zero stock | Warn but allow [Decided] | The sale goes through and lands on a "sold below zero" list. A setting can switch to blocking later. |
| If the app is not proven by January | No fallback to Toqoo [Decided] | The selling core must be small and tested hard. The modules added on 6 Dec are built after the parts of the cashier core that selling needs, and are the first to be cut. See the decision point and the risk note in section 8. |
| First selling day | Sun 3 Jan 2027 [Decided on 6 Dec] | Thu 31 Dec is the count, Fri 1 Jan the load, Sat 2 Jan a spare day with no selling on the new app. |
| Database | Firebase SQL Connect, latest version [Decided] | The latest versions as of December 2026 are used and then frozen. Sections 3 and 4. |

## 3. How the app is put together

```mermaid
flowchart LR
  subgraph Toko
    PC["PC kasir Windows<br/>+ printer 80 mm<br/>(stasiun cetak)"]
    HP["Tablet, HP Android,<br/>iPad, iPhone"]
    HC["HP penghitung stok<br/>(tautan hitung sekali pakai)"]
  end
  subgraph Google["Google Cloud, Jakarta"]
    HOST["Firebase Hosting<br/>(the app itself)"]
    AUTH["Firebase Authentication<br/>(sign-in)"]
    SC["Firebase SQL Connect<br/>(named reads and named actions)"]
    FN["Server function<br/>(checks the PIN and count links,<br/>makes exports)"]
    DB[("PostgreSQL database<br/>tables + money rules")]
    BK["Backups: daily and 7-day rewind in Jakarta;<br/>nightly copy outside Google, in Indonesia"]
  end
  PC --> HOST
  HP --> HOST
  PC --> AUTH
  HP --> AUTH
  PC -- "read, save nota, print list" --> SC
  HP -- "read, save nota, ask PC to print" --> SC
  PC -- "approve with PIN" --> FN
  HP -- "approve from phone" --> FN
  HC --> HOST
  HC -- "read item list, send count once" --> FN
  FN -- "approved action" --> SC
  SC --> DB
  DB --> BK
```

In words: every device opens the same web app, signs in, and talks to SQL Connect. SQL Connect passes each request to the database, where the money rules live. A small server function checks PINs, and the code of a one-time count link before that link's phone gets its item list or sends its count. Backups sit behind the database.

**The one rule: devices ask, the database decides.** A phone or PC never sends a total, a tax amount, a cost or a nota number for the database to use. It sends what the cashier chose: items, quantities, unit, customer, payment. The database looks up the prices and works out the rest. The only money figures a device sends are ones a person types: nota discount, delivery fee, cash received, commission amount, and an approved manual price. Each is limited by role or needs approval. [Proposed]

**Who is asking is never taken from the device.** Google's server fills in the signed-in user. Every routine begins by checking, inside the database, that this user is an active member of that store with a role allowed to do that action. The check has to live inside the routine, because the database login the app uses is technically able to change any table. [Read] Actions that need a PIN can only be run by the server function, after it has checked the PIN. A count link is the one door without a sign-in; the server function checks it too (below). An automatic test for every read and every action proves that a user of store A cannot see or change store B, and that a Kasir cannot run an approver's action. [Proposed]

**One action, one database routine.** Saving a nota is a single routine inside the database that does all of this or none of it: takes the next nota number, writes the nota and its lines, works out discount, PPN and DPP nilai lain, takes stock out in FIFO order, records the payment and the cash or receivable entry, and writes the audit entry. Koreksi, Batalkan, cash in and out, opening and closing the drawer and receiving a tempo payment each get their own routine, and so do receiving goods, paying a supplier, sending a count and approving a count. [Proposed]

Why this shape:

- Two cashiers saving at the same moment are meant to queue for a few milliseconds, so two notas cannot get the same number and the same stock cannot be sold twice. [Proposed] So far only a small test routine has run, on PostgreSQL 16 rather than 18: 30 stock deductions sent at once gave 30 distinct, correct results. [Ran] The emulator handles one request at a time, so this does not yet prove the two-cashier case. That proof is the trial on the real Jakarta database with the real numbering and FIFO routine (go-live check 2).
- The money rules sit in ordinary PostgreSQL, which will still be supported in 8 years whatever happens to the Firebase layer around it.
- The tax example from the brief (Rp 4,820,000 gives PPN Rp 477,658) came out right from a routine called through SQL Connect on the emulator. [Ran]

**How a request reaches the routine: three routes, one trial.** The routines and the data are the same in all three, so the choice can be changed later without touching the money rules.

| Route | How it works | Depends on | Evidence so far |
|---|---|---|---|
| A. Direct call | The app's named action calls the routine directly | A SQL Connect feature Google calls "native SQL" and labels Preview: no promise against breaking changes [Checked] | Worked on the emulator [Ran]. Google's documentation names database routines as a use of the feature but does not show the calling line |
| B. Request slip | The app adds a row to a "requests" table through an ordinary SQL Connect action. The database runs the routine when the row arrives and writes the answer on the row | Only finished features. No Preview feature, no server function | Worked on the emulator in the second check: returned PPN 477,658 for 4,820,000, and returned a refusal as an answer [Ran] |
| C. Server function | A small program on Google's servers receives the request and passes it to the database | No Preview feature. But it goes to sleep when idle: with a nota every 11 to 18 minutes on average, many saves would wait a few seconds while it wakes (not yet measured), unless it is kept awake. A free timed call every few minutes during opening hours may do that (not yet tried). Paying Google to keep it awake costs about Rp 76,000 a month on a sixth of a processor, which handles one request at a time, so when two stations save at the same moment the second can still wait; or about Rp 231,000 on a full processor (list prices, per function kept awake). It also lets the app's database login have rights on the routines only, none on the tables [Read] | Not run |

None of the three has run on a real Google project. The trial (Mon 21 to Wed 23 Dec, below) tests all three with the same routine. My order of preference if they work: B, then A, then C. B comes first because an app meant to last 8 years should not hinge on a Preview feature. [Proposed]

**The route can be swapped without touching the screens.** The screens never call SQL Connect themselves. They call one small data layer ("save nota", "receive goods", "read stock" and so on), and only that layer knows the route. Moving from B to A or C, or to the Supabase fallback of section 12, item 1, changes that layer only, not the screens and not the money rules. [Proposed]

The server function is needed in every case for one job: a PIN, or the code of a count link, must be checked on the server and must not travel through SQL Connect, where it could end up in a log. After checking it, the function files the approved action or the count, or reads the link's item list, through SQL Connect's admin door. It does not keep its own line to the database in normal use, because the smallest database probably allows only about 25 connections. [Read] A direct line is built and tried once in the trial, as a last-resort door.

**Reading.** Screens read through named SQL Connect queries. A device cannot invent its own query. [Checked] Each query checks that the signed-in user belongs to that store with a role that may see it. Reports are built as database views.

**Keeping screens fresh.** In Phase 1 each list re-reads itself on a timer: the print list and approval requests every 10 to 15 seconds, stock and prices every few minutes, and a "Muat ulang" button is always there. The save routine checks the true stock at the moment of saving, so a slightly old stock figure on screen cannot cause a wrong sale. The same goes for prices: the device also sends the total it showed, only as a check. If the database's own total differs because a price changed since the screen last refreshed, nothing is saved and the cashier sees "Harga berubah, muat ulang". SQL Connect also has a live-update feature, added in April 2026. [Checked] Google does not say whether it is finished or still Preview. It is tried in the trial and switched on later only if it behaves. Nothing in Phase 1 depends on it. [Proposed]

**Printing.** The nota is laid out as a web page 80 mm wide and printed through the Windows driver. Chrome or Edge (version 144 or later) can print straight to the printer without the print window. [Checked] This is switched on by a Windows policy file on the counter PC, not a tick box: you double-click a file I send, then make one normal print to set the printer, paper and margins. From then on that browser prints everything straight to the nota printer, so it is used only for the shop app. Thermal paper gives one copy per print, so the app prints as many copies as you set. A phone or tablet does not print; it puts the nota on the PC's print list. A locked PC keeps printing notas sent from phones. None of this has been tried on your printer yet; it is one of the first tests.

**Sign-in, roles and PIN.** Each person gets an own account that you create, with a password. Every user also has a 6-digit PIN, stored only as a scrambled value in a separate record that no screen can read. Each cashier signs in on the counter PC once with the password; after that, a cashier taps their name and types the PIN to unlock the screen or to take over from a colleague, so every nota and every closing carry the right person. Tapping a name works only for Kasir and Kasir Senior; you and the consultant always sign in with the password. For you and the senior cashier the PIN also approves a request. A PIN never signs anyone in on a new device; that needs the password. The idle lock time is a setting (default 5 minutes). Wrong PIN tries on an approval are counted against the person at the till who is asking: 5 wrong tries lock that person's requests for 15 minutes. So a cashier cannot lock your PIN by guessing. Wrong tries at the lock screen are counted per device: 5 wrong tries stop PIN take-over on that device for 15 minutes, and the password still works. Every try is logged. An approval request expires after 30 minutes. Four roles: Pemilik, Kasir Senior, Kasir, Konsultan (lihat saja). [Proposed]

**Two stores.** One app, a switch in the top bar. Every nota, stock record and cash record belongs to one store. Customers are entered once and can be used by both stores, but tempo terms, limits and balances are kept per store, because the stores are two legal entities. Suppliers are kept the same way: one list, with what each store owes kept per store (section 5). These two lists are the only places I depart from the brief's "every record belongs to one store"; question 9B-22 asks whether you would rather keep two separate customer lists. Whether a store charges PPN is a setting with a start date, so the consultant's answer on your personal NPWP can change it without rebuilding anything. [Proposed]

**One cart, two notas, from Mon 1 Feb.** [Decided 6 Dec] The cashier does not need the switch to sell. Every item belongs to exactly one store, set once in the item list; no product is sold by both. A cart holding items of both stores is saved as two notas, printed one after the other, each with its own seller, number series, PPN treatment and payment. The two are saved together or not at all. Each nota is paid on its own: cash into that store's drawer, a transfer into that store's account. Each store's reports and tax files hold its own notas only, so the CV's monthly report is the CV alone. Only you can open the second store's reports and stock value; cashiers still sell its items and print its nota. The consultant confirms the two-nota setup in question 2.

**Counting stock with one-time count links.** [Decided 6 Dec] You start a count (stok opname) in the app and pick the areas or shelves. The app makes one link per counter, shown as a QR code to scan or sent by WhatsApp. The counter opens it on a phone, searches an item by name or code (or scans its label, where it has one), types the quantity, and at the end sends the whole list. After sending, the link stops working; it also expires, by default at the end of the day it was made. The counts go straight into the database as a draft, with who counted and when. The app then shows each count against the system stock, with the differences highlighted. You check, ask for a recount of a doubtful area on a new link if needed, and approve. Only then is stock adjusted and the "Laporan stok opname" ready to print. Counts never change stock until you approve. How it is meant to work in detail [Proposed, not yet tried]:

- A link needs no account and no password. The link itself is the permission: one count, the areas named on it, nothing else. So the warehouse staff can count without accounts.
- The link carries a long random code. The database keeps only a scrambled copy, as for PINs. The code is checked by the same server function that checks PINs, because a secret should not pass through SQL Connect, where it could end up in a log. Who counted is the name you gave the link, never something the phone says.
- The counter's phone sees item names, codes and units only: no prices, no cost, and no system stock, so the count is not steered.
- The phone gets that item list (the active items of that count's store only) from the server function, after it has checked the link's code. There is no open query that a phone without a sign-in could use.
- The phone keeps the list until the database has saved all of it. If sending fails, it tries again with the same request number, so the count is never saved twice; the link is used up only when the count is saved.
- A link also stops working when you close, approve or cancel its count, or withdraw the link yourself. The server refuses rows for a count that is no longer open.
- Each counted item keeps the time it was typed, so sales made during a count can be taken off, as with the time on the paper sheets.
- In a full count, the approval screen lists every item with system stock that no link counted; you choose to have it recounted or set to zero. In a partial count such items stay as they are.

If the links are ready and proven on a test shelf during the counted days, they may also be used for the opening count on Thu 31 Dec, with the paper count sheets as backup; you decide on Wed 30 Dec (section 8). An opening count works differently, because production holds no stock yet: it is not compared with system stock, and approving it writes no stock movements. Its approved quantities, less the Toqoo sales made after each item's time, go into the same opening-load Excel the paper path uses, at Toqoo's Harga Modal, and are loaded on Fri 1 Jan under the batch-number rule (section 5). The reconciliation then compares the load with the approved count. Items no link counted are listed for a recount or left at zero. The test shelf runs this path too, and the second store's count at the end of January can use it. [Proposed, not yet tried]

Your first idea, sending counts through a one-time Claude chat link, was not taken: I am not a permanent part of the shop's system, I cannot write to the real database (only your own "Run workflow" click can), and each counter would need a Claude account.

**The trial on the real Google service: Mon 21 to Wed 23 Dec, before the counted days.** [Decided 6 Dec: Google after the code is tested] Until then everything is built and tested on my machine, on PostgreSQL 16 and the SQL Connect emulator. The trial needs your jobs 1 and 2, now on Sat 19 and Sun 20 Dec. It runs what is already written and tested: the deploy pipeline (the automatic route by which my changes reach Google, section 4) and the small tool that applies the hand-written database files are tested against the emulator before Sat 19 Dec, so the trial only runs them. The practice app must be live on Google by Wed 23 Dec evening, because the counted days start on Thu 24 Dec. What the trial must prove, and by when:

- By Mon 21 Dec, evening: the deploy pipeline end to end on the practice copy; a schema change (adding a column to a table) on the real service, after which the hand-written database files are still all present (see below); which of the three saving routes the real service accepts; a 60-line nota sent as one piece; how a refused save appears in the app. Aim: the practice app on Google that evening, with the item list, customers and suppliers loaded.
- By Tue 22 Dec: the store-membership checks on the real service; two saves at the same instant with the real numbering routine; the server function's wake-up time; and, at the counter PC (job 3), the save time over the shop's connection and a nota from the practice app printed on your printer. The cashiers start practising.
- By Wed 23 Dec: the production database created, backups switched on and one restore, done while it is still empty, so the practice copy keeps its free months; a load test that fixes the database size; live updates, including a screen left open for over an hour. Then a short result note from me: saving route and database size are fixed.
- Wed 23 Dec, evening, a decision rule: if by then the practice app has not saved and printed a nota on the real service, the counted days shorten, and the decision on Wed 30 Dec may be paper notas from Sun 3 Jan (section 8).

The printing test itself needs no Google: on Thu 10 or Fri 11 Dec you print a page file I send, through the normal print window (job 3). Printing without the window follows with job 9.

**One difference already found on my machine.** [Ran 6 Dec] Each time it starts or reloads the table layout, the emulator drops hand-written rules on the tables it manages, such as "quantity above zero" and "no two notas with the same number", and resets a changed link between two tables to "cascade" (deleting a row would also delete the rows that point to it). Automatic checks that run on every save (programmers call them triggers) and the routines survive, and the add-only rule still refused such a cascaded delete on notas. So: rules on a row are written as such automatic checks; "no two the same" rules are declared in SQL Connect's own table layout; each change to the table layout (programmers call it a migration) re-applies the hand-written database files; and a start-up check confirms they are all present and stops the release if one is missing. [Proposed] On the first day of the trial the real service is checked for the same behaviour.

## 4. The database on SQL Connect

| Choice | Proposal | Mark |
|---|---|---|
| Product | Firebase SQL Connect on Cloud SQL for PostgreSQL 18. The technical names still say "Data Connect"; it was renamed in April 2026. | Decided, Checked |
| Versions | "Latest" means latest at the start of the build, then frozen: Firebase tool 15.38.1, server libraries firebase-admin 14.5.1 and firebase-functions 7.4.0, web library 12.19.0 (13.4.0 only if the trial shows the generated code installs cleanly on it). Nothing updates by itself. Updates are tried on the practice copy first, about once a year or when a security fix requires it. | Read |
| Location | Jakarta (`asia-southeast2`). Moving later would mean a new database and copying the data across. Why Jakarta: see "Where the data sits" below this table. | Checked; legal reading Read |
| Plan | Blaze (pay as you go). The free plan cannot carry a live shop: no server functions, no automatic backups, and a daily cap on use. | Checked |
| Size | Smallest database (shared processor, 0.6 GB memory, 10 GB disk). Not yet measured. It probably allows only about 25 database connections. A load test in the trial (by Wed 23 Dec; two stations at several times normal speed, plus a month-end report) decides the starting size. Moving up later is an evening restart. | Read, not measured |
| Uptime promise | None at this size, and none on any single-server setup. The cheapest setup with a Google uptime promise is about USD 133 a month, about Rp 2.7 million. Not proposed. Paper notas cover an outage. | Checked |
| Backups | Daily backup with 7 kept, plus a 7-day "rewind to any minute". I switch both on through the deploy pipeline on the day the production database is created, because a database made by the Firebase tool has none. [Checked] The daily backups' storage place is set to Jakarta, because Google's default puts them in a wider Asia area that is not limited to Indonesia. [Read] Where the rewind's logs are kept is not yet checked. Whether the rewind works on the smallest size is not yet confirmed. [Read] Plus a nightly copy outside Google, kept as 30 daily, 12 monthly and yearly copies. It holds customers' names and tax numbers, so it is kept in Indonesia too, on an Indonesian storage service named in the job-9 guide, where the weekly restore test can reach it. It is made by a scheduled job inside Google's Jakarta region and sent straight there, so the data does not pass through GitHub's machines abroad. [Proposed] That copy may not include the money routines; if so they are re-applied from the repository after a restore. | Mixed, see text |
| Other settings set before the first real nota | Google's maintenance restarts fixed to early Sunday morning WIB. Deletion protection on. Disk grows by itself up to a limit. A budget alert by email at about one and a half times the expected bill, which warns but never switches anything off. Email alerts if the database is down or a backup fails. | Checked that none is on by default |
| Restore drill | First drill in the trial, by Wed 23 Dec, on the production database while it is still empty (switching Google's backups on would end the practice copy's free months). One full, timed restore before go-live. Then an automatic weekly test of the nightly copy that also checks the routines and rules are present. | Proposed, not yet run |
| Projects | Two: the practice copy and production. | Proposed |
| Deploying | All changes go to the practice copy first. A release to production waits for your approval click: your own "Run workflow" click in GitHub, because Google refuses production runs started any other way (job 2). The pipeline never forces a change that would drop a table or a column; that is a separate job with a fresh backup and your yes. The build environment I work in cannot reach the database [Checked], so the pipeline (GitHub Actions) is the only door to it, including for an urgent repair. It has not yet been run end to end: it is tested against the emulator on my machine before Sat 19 Dec and runs on Google for the first time on Mon 21 Dec. It needs a small tool of mine that applies the hand-written database files again after every change to the table layout and checks they are present (section 3), and a GitHub login with full rights over the database, so access to this repository is as sensitive as access to the Google project. | Proposed, not yet run |

**Where the data sits.** [Read: the legal texts only through third-party copies and search results, because the official sites are blocked here. Not legal advice.]

- The tax law asks for the books, including books kept in an online application, to be kept 10 years in Indonesia at the company's own address (UU KUP Pasal 28 ayat 11). It does not mention servers. The monthly archive kept at each store (section 5; built in Phase 3, its first run covers January 2027) is what answers that most directly. Until then the database in Jakarta and the nightly copy in Indonesia keep the books in Indonesia. Ayat 4 also asks for the bookkeeping to be carried out in Indonesia; whether a server abroad fits that is part of consultant question 25.
- Jakarta adds a margin. It also meets the looser reading ("anywhere in Indonesia") on its own. It keeps the database, the main copy of customers' personal data, in Indonesia when the personal-data regulation PP 33/2026 takes effect on 16 Jan 2027. And on Google it is about USD 0.9 a month cheaper than Singapore.
- Google's sign-in service has no location setting, so it holds staff accounts only, never customers. Staff names and e-mail addresses may still be stored outside Indonesia.
- Wherever the data sits, the same regulation asks for a written processing agreement with Google (Pasal 13 and 14). Whether accepting Google's standard data-processing terms is enough, and whether that needs a click from you in job 1, is not yet checked.

**Monthly cost.** Google's Jakarta list prices read on 5 Dec 2026. Rupiah at about Rp 18,100 per USD (the figure found for 8 Nov 2026). 11% PPN is assumed on top, as in the brief; how Google applies it to your account has not been checked.

| Item | USD before PPN | Rp with PPN |
|---|---|---|
| Production database with backups | 12.5 | about 251,000 |
| SQL Connect requests, Hosting, server function, logs | under 1 | under 20,000 |
| Practice copy database, running: free for its first 3 months (now until about 21 March), then | 12.2 | about 245,000 |
| Practice copy database switched off between releases (it still pays for its disk and its unused address) | 11.7 | about 235,000 |
| Practice copy database deleted between releases and rebuilt before each one (not yet tried) | about 0 | about 0 |
| If the load test fails: production one size up, instead of 12.5 | 35.7 | about 717,000 |
| Optional: keep the server function always awake (per function; a free timed call may do instead, not yet tried) | 3.8 to 11.5 | about 76,000 to 231,000 |
| Nightly copy outside Google: Google's charge for sending it out (USD 0.19 per GB; 0.1 to 1 GB a night), plus the Indonesian storage service (price not yet checked) | 0.6 to 5.7, plus storage | about 11,000 to 115,000, plus storage |

So: budget **about Rp 250,000 a month** for the real system, plus the nightly copy's transfer and storage (above). Google's charges start only when the projects and their databases are created, now in the trial from Mon 21 Dec rather than from Tue 8 Dec; the figures themselves do not change. The practice copy is free for its first 3 months, as long as Google's automatic backups stay off on it. [Read] Counted from its creation in the trial, that is until about 21 March (about 8 March in the approved plan). So the backup and restore drills are done on the production database while it is still empty, and the practice copy gets only the nightly outside copy. After about 21 March the practice copy costs about Rp 245,000 in any month it runs. Deleting it between releases and rebuilding it before each one brings that close to nothing (not yet tried). Only switching it off does not help, because that saves only about Rp 10,000 a month. If the load test in December shows the smallest size is not enough, which the second check considers a realistic outcome, production is about Rp 720,000 instead of about Rp 250,000.

The brief's figure of about Rp 170,000 was the United States price. Jakarta is about 30% dearer in dollars, and the rupiah is weaker than the brief assumed. Over 8 years the production database alone comes to about Rp 24 million at today's prices and rate.

**Upkeep that is certain within the 8 years.** Someone has to do these; plan on a short session about twice a year, plus a few minutes a month for item 5.

1. A PostgreSQL version upgrade, probably around 2030 to 2031. Google has not published the date; it is worked out from the previous version's dates. Skipping it adds about USD 17 a month, about Rp 343,000, more than the database itself. [Read, date inferred]
2. Google retires the server function's Node.js version about every two years: about four small upgrades. [Read]
3. One planned update of the Firebase tools a year, tried on the practice copy first.
4. A test print after browser updates.
5. Once a month, from February 2027: check that each store's archive (section 5) arrived on the store's disk, copy it to a second disk kept elsewhere, and note it in a simple list. The two disks are a one-off purchase, price not checked. Once a year I prove the archive still opens.

## 5. Data model

Ground rules: [Proposed]

- Money is whole rupiah, stored as 64-bit whole numbers. Quantities are stored with decimals even though whole units are the default, so selling per metre can be allowed later without rebuilding.
- Every nota, stock record and cash record carries its store.
- A nota's date is the store's calendar date in WIB, set by the database. Google's servers run on UTC, 7 hours behind, so a sale at 06:30 on the 1st would otherwise fall into the previous tax month. The one exception is a paper nota entered afterwards: it keeps the date and number written on the paper, and needs approval. Tests cover a sale at 00:30 and at 23:30 on a month's first and last day.
- Notas, nota lines, payments, stock movements, money movements, approvals and the audit log can only be added to. A database rule refuses every edit and delete on them, including from the app's own login. A nota row itself never changes: that it was replaced or cancelled, its Coretax faktur number and its later payments are stored as added records that point to it, and the status on screen is worked out from those. Purchases and their lines, freight splits, supplier payments and count rows follow the same rule: a wrong purchase is reversed and entered again with your approval, both pointing to the old one, and a doubtful count is counted again on a new link.
- That rule stops staff and the app. It does not stop someone with owner access to the Google project or the deploy pipeline. That is why that access is limited to you and one trusted second owner, and production releases need your approval.
- Items, customers and suppliers are switched off, never deleted.
- Each nota keeps the tax settings, the item names and units, and the store and buyer details it was printed with. Item names are about to be tidied and customers change address; an old nota must still reprint, and export to Coretax, exactly as it was.
- Every action that changes anything (saving a nota, Koreksi, Batalkan, a tempo payment, cash in or out, a bank deposit, opening and closing the drawer, an approval, a print request, entering a paper nota, receiving goods, paying a supplier, sending a count, approving a count) carries a key made by the device, and the database refuses to apply the same key twice. This is needed because the Firebase library itself re-sends a request when its connection drops. [Checked in its source code] If no answer comes, the device re-sends with the same key up to three times, then stops and offers "Periksa nota ini", which looks the key up. It never makes a new key for the same cart.
- A sale below zero stock records an open stock movement with a provisional cost (the item's last known cost). When the purchase is entered later, a settlement record ties the movement to the new stock layer and posts the cost difference. The nota line is not touched; reports read cost through the movements.
- Until the first real nota, production may be emptied and reloaded, and a wrong opening load is fixed that way. After the first real nota nothing is ever emptied. Each opening-balance file carries a batch number, and loading the same batch twice is refused.

**How the records hang together**

- A store has items. An item has one or more selling units (dus, batang). Each unit has three prices, with history.
- A customer is entered once. Tempo terms and the balance owed are kept per store.
- A nota has lines, payments, and events (replaced, cancelled, Coretax number).
- Each nota line takes stock from the oldest stock layer first, through stock movements.
- Each cash session collects money movements. Each money movement has a kind and says what caused it.
- An approval request points to the nota or the action it is about.
- A supplier is entered once and can be used by both stores; what each store owes it is kept per store, because each store buys in its own name. A freight company such as SPIL is a supplier too.
- A purchase belongs to one store and one supplier. It has lines, can share a freight bill with other purchases, and has payments. Each line makes one new stock layer.
- A stock count belongs to one store. It has count links, one per counter; each link brings count rows. Your approval turns the differences into stock movements.

**Records designed now** [Decided 6 Dec: these tables are designed this week. What each new record holds: Proposed] Rows marked "(new)" are not in the approved Phase 1 records: most were "later records" in revision 2; the count links (Tautan hitung, Baris hitung) and supplier payments are new with this revision. All of them are meant to be built before the first selling day, in the order of section 8.

| Group | Record | What it holds |
|---|---|---|
| Setup | Toko | Name, name on the nota, NPWP, address, bank account, PKP yes or no, nota prefix, opening float, approval limits, warn or block below zero, copies per print, idle lock time |
| | Pengaturan pajak | Per store, each with a start date: PPN rate, DPP fraction (11/12), prices include PPN, the rounding rule of section 6, per line or on the total, and whether a Koreksi or Batalkan of an Eceran nota from an earlier month reduces PPN (default no); for commission the base (50%), the rate (5%) and the tax object code |
| | Pengguna and keanggotaan toko | Account, name, role per store, active or not |
| | Rahasia pengguna | PIN (scrambled), wrong-try counter, locked until. No screen can read it. |
| | Penghitung nota | The last number used, per store and day |
| Barang | Barang | Code, name, owning store (exactly one, set once; no product is sold by both stores), category, base unit, thickness, sheet size, volume per unit (5 decimals), main supplier (a link to the Supplier record; the name typed in the item template is matched to the supplier list when that is loaded), minimum stock, DJP goods code, active or not |
| | Satuan jual | The units an item is sold in and how many base units each holds, for example 1 dus = 15 batang, with the DJP unit code |
| | Harga | Price including PPN per item, unit and tier (Standar, Tukang, Langganan), with who changed it and when. The newest row is the current price. |
| Relasi | Pelanggan | Name, phone, address, type (Langganan, Tukang, Kontraktor, Internal), person or company, identity type (NPWP, NIK, passport, other) and number, usual nota type (Eceran or Faktur pajak), a note shown on Kasir, receives commission (needs a 16-digit NIK or NPWP), commission account, PTKP status (may stay empty until Phase 3). A built-in "Umum" customer. |
| | Syarat pelanggan per toko | Price tier, tempo allowed, limit, days. A blank limit or blank days means no tempo until you fill them in. |
| | Supplier (new) | Name, NPWP, PKP yes or no, address, phone, tempo days, whether its price list includes PPN, ekspedisi (freight company) or not, active or not. Loaded from the supplier sheet of the item template, or typed in the app |
| | Piutang awal | Unpaid tempo notas brought over from Toqoo (the 2026 notas on 1 Jan and, with "CV first", the second store's January notas on 1 Feb): original number, date, customer, amount still owed, due date. No PPN, outside 2027 sales, bonus and tax files. Cannot be corrected or cancelled. Counts for the customer's limit and overdue check, and accepts payments, which get their own kind so they are reported apart. |
| Penjualan | Nota | Number, date, time, cashier, customer, Eceran or Faktur pajak, transaction code (default 04), tier, due date, subtotal, discount and who approved it, delivery fee, total, harga jual, DPP nilai lain, PPN, pembulatan, commission recipient and amount, the nota it replaces, the other store's nota saved from the same cart (if any). As printed: store name, address and NPWP; buyer name, address and identity. For a paper nota: its paper number and the date it was entered. |
| | Baris nota | Item; as printed: item code and name, unit name, base units per selling unit at the time; quantity, price at the time, how the price was set (tier or approved manual price), discount share, line total, its harga jual, DPP nilai lain, PPN and pembulatan, DJP goods and unit codes (may be blank until the consultant answers; a line saved blank takes the item's code when the tax file is made, and the file records that) |
| | Pembayaran | Method (Tunai, Transfer, Tempo), amount, cash received and change; later tempo payments point to their nota or Piutang awal |
| | Kejadian nota | One added row per event on a nota: replaced by which nota, cancelled, with date, reason and approval; Coretax faktur number, date and status |
| | Nota ditahan | A parked cart. It has no number and touches no stock or money. |
| Pembelian | Pembelian (new) | Store, supplier, the supplier's nota number and date, the date the goods arrived, faktur pajak number and date and whether it has been received (input PPN counts only from then), paid at once or tempo, due date, totals before PPN, PPN, freight and total, who entered it; the purchase it reverses, if any |
| | Baris pembelian (new) | Item, unit, quantity, base units per unit, price before PPN, PPN, freight share, cost per base unit (modal), and the stock layer it made |
| | Pembagian ongkir (new) | One freight bill (for example SPIL) split over the lines of one or more purchases: the bill's number, date and amount, its PPN as on the bill (not credited until consultant question 14 is answered), the method (by volume unless you choose otherwise, 9B-17), each line's share, and the rounding amount of section 6, points 4 and 5 |
| | Penyelesaian stok minus (new) | Ties an open sale-below-zero movement to the stock layer that covered it: quantity, provisional cost, true cost, and the difference posted. A freight bill that arrives after the goods were sold is settled the same way. The nota line is never touched. |
| | Utang supplier (new) | Not typed: worked out from tempo purchases and supplier payments, per store and supplier, with due dates. The old store's supplier debts are not loaded (consultant question 11). |
| | Pembayaran supplier (new) | Date, store, supplier, the purchases it pays, amount, from the drawer or the bank account (each also a Mutasi uang), reference, who. The kind "bayar supplier" comes only from this screen. Cash handed to a supplier at the counter when goods arrive is a "pembelian tunai" cash-out in Kas harian, which you attach to the purchase when you enter it. An old 2026 supplier bill paid from January is a cash-out or bank-out entry of kind "kas keluar lain", with the supplier's invoice number, flagged; it is not in Laporan piutang dan hutang until consultant question 11 is answered. [Proposed] |
| Stok | Lapisan stok | One layer per receipt of goods: quantity in, quantity left, cost per unit, date. Filled from the opening stock list, then one layer per Pembelian line. |
| | Mutasi stok | Every movement in or out, with the layer it used, its cost, and its cause: sale, Koreksi, Batalkan, opening load, purchase, stock count, adjustment. A sale below zero is marked open. |
| | Stok opname (new) | One count: store, kind (stock count, or opening count: Thu 31 Dec, and the second store's at the end of January), the areas or shelves you named, full or partial count, started by and when, and added rows for its events (counting closed, approved by you, cancelled). Approving a stock count writes one stock movement per difference, at FIFO cost. Approving an opening count writes none; its quantities go to the opening load (section 3). |
| | Tautan hitung (new) | One one-time count link: the count, the counter's name, the areas it covers, its code (stored only scrambled), made by and when, expiry time, and when it was used up or withdrawn. After sending, expiry or withdrawal, or once its count is no longer open, it opens nothing. |
| | Baris hitung (new) | One row per item counted on a link: item, unit, quantity, base units, area, time typed on the phone, time received. Never edited: a recount of an area comes on a new link and replaces that area's earlier rows; an item found in two areas is added up. The system stock it is compared with is the stock at the time it was counted. |
| Uang | Sesi kas | Per store drawer: opened by and when, float, closed by and when, expected, counted, difference, note |
| | Mutasi uang | Every movement of money, each marked laci (drawer) or rekening (bank account), with its kind (penjualan, pelunasan tempo, pelunasan piutang awal, kas masuk lain, pengembalian, biaya, pembelian tunai, bayar supplier, prive, komisi dibayar, kas keluar lain, setoran bank) and what caused it. Tempo balances are worked out from notas and payments, never typed. |
| | Kategori biaya (new) | Your expense categories, and one added row per money movement that gives it a category. Designed now; filled from the Phase 3 Biaya screen, which attaches a category to an entry already made, so nothing is typed twice. |
| Kontrol | Permintaan aksi | Every request a device sent, with its key and the answer it got. This is what stops a double save. |
| | Permintaan persetujuan | One added row when someone asks (who, what for, the reason, the money difference) and one added row for the decision (who approved or refused, when, at the counter or from a phone). Neither is edited. |
| | Log audit | Who did what, when, to which record, with the before and after |
| | Daftar galat | Every refused or failed save, with a short code the cashier can read out |
| | Antrian cetak | Notas waiting to be printed on the counter PC |
| | Batch saldo awal | Each opening load (stock, Piutang awal, float) with its batch number and totals |

**The six reports** are database views over these records, not records of their own, so they cannot drift from the notas and movements they read. Each is limited to one store. The second store's reports and its stock value are open to you only; cost and margin columns are yours only in every report ("Who may approve what", below). [Proposed]

| Report | What it reads |
|---|---|
| Laporan stok | Stock per item from the layers and movements; quantity for everyone, value at FIFO cost for you only; items below minimum and sold below zero marked |
| Laporan penjualan | Notas, lines, payments and events, per day, cashier, customer, item and payment method, with each line's harga jual, DPP nilai lain, PPN and pembulatan; replaced and cancelled notas shown apart |
| Laporan pembelian | Purchases and their lines per supplier and item, with PPN, freight share and cost, and whether the faktur pajak has been received |
| Laporan piutang dan hutang | What customers owe (notas on tempo and Piutang awal, less payments) and what each store owes its suppliers, by due date, overdue marked |
| Laporan pengeluaran | Money leaving the drawer and the bank account, by kind: biaya, pembelian tunai, bayar supplier, prive, komisi dibayar, pengembalian, kas keluar lain; by category too, once the Phase 3 Biaya screen has attached them |
| Laporan stok opname | Each count: counted against system stock, the difference and its value, who counted each area and when, who approved |

Each report opens on screen and can be downloaded as an Excel or PDF file and printed on an A4 printer. The shop browser on the counter PC prints only to the nota printer (section 3), so a report is printed from another browser on that PC, such as Edge, through the normal print window, or from another device. Whether the shop has an A4 printer is question 9B-25. [Proposed]

**Later records, named now so nothing is forgotten.** Phase 2 (January): Retur penjualan, Retur ke supplier, Deposit pelanggan. Phase 3 (February): Lembar komisi, Masa pajak (to lock a filed month), the tax export files, and a monthly plain archive per store (Excel or CSV of notas, lines, payments, stock and money movements, plus the tax files as sent, and the month's last nightly database copy) kept on a disk at the store, with a second copy on another disk kept elsewhere. Its first run, in February, covers January 2027. The archive matters because the 10 years the law asks for is longer than the 8 years this app is planned for, and because it is what the law's "at the company's own address" asks for most directly (section 4).

**Nota numbers.** The mockup's pattern `INV-MMDD-NNN` has no year and no store, so the same number would return every year and in both stores. Proposed: a prefix per store, then year, month, day, then the day's running number, for example `INV-270102-014`. A replacement nota takes the old number plus `-K`, and `-K2` if it is corrected again. The number is given at the moment of saving; an open cart shows "Nota baru". A nota entered from the paper book keeps the paper book's own pre-printed number. One point for the consultant: a replacement nota is dated the day it is made (section 6, rule 6), which can be a later month than the date inside its number. [Proposed, consultant to confirm against PER-11/PJ/2025 as amended in September 2026]

**Who may approve what.** [Proposed] In every row the senior cashier's approval is valid up to Rp 3,000,000 per nota; above that only you, at the counter or from your phone.

| Action | Kasir | Kasir Senior | Pemilik |
|---|---|---|---|
| Koreksi or Batalkan (cancel) | asks | approves with PIN | approves |
| Manual price on a line | asks | approves with PIN | approves |
| Nota discount above the free limit you set | asks | approves with PIN | approves |
| A cheaper price tier than the customer's own | asks | approves with PIN | approves |
| Tempo above the limit, or to an overdue customer, for one nota | blocked, asks | approves with PIN and a reason | approves |
| Cash out of the drawer above a limit you set | asks | approves with PIN | approves |
| Entering a paper nota afterwards | asks | approves with PIN | approves |
| Stock adjustment | no | asks | approves |
| Starting a stock count, making its links, approving its result | no | no | yes |
| Entering a purchase, reversing one, paying a supplier (9B-24) | no | no | yes |
| Tempo terms, price tier and commission flag of a customer | no | no | yes |
| Price list, users, settings | no | no | yes |
| Seeing cost and margin | no | no | yes |

The amount compared with the Rp 3,000,000 limit: for Koreksi the larger of the old and the new nota total; for Batalkan, a manual price, a discount, a cheaper tier, a tempo override and a paper nota, the nota total; for cash out, the amount of the entry. Every approval, every nota discount and every cash-out entry appears in that day's cash closing. A count link needs no role: whoever holds it can send one count for the areas on it, and nothing else.

## 6. Calculation rules

**Tax: basics now, paperwork later.** [Decided 6 Dec] From the first nota on Sun 3 Jan, every nota and every nota line stores its harga jual, DPP nilai lain, PPN and pembulatan, worked out from the price including PPN by the rules below. Each purchase line likewise stores its price before PPN and its PPN. [Proposed] The reason: a saved nota can never be edited, so these numbers must be right from the first nota; adding the tax fields later would mean rebuilding the sales records, the save routine, the nota print and every sales report. The choices that wait for the consultant (the rounding rule in point 1, per line or on the total in point 2, and whether your personal NPWP is PKP) are settings with a start date, so an answer changes a setting, not the code. The tax paperwork stays in February as planned: the Coretax faktur export, the PPN recap, the PPh 21 komisi sheet, the month lock and the monthly archive (section 8).

All nine fixtures in the brief were recomputed and come out as written. Six things need a rule that the brief does not state.

1. **About 1 amount in 10 cannot satisfy all the tax formulas at once in whole rupiah.** The brief's rule is PPN = total x 11/111, harga jual = total - PPN, DPP nilai lain = harga jual x 11/12. Coretax works the other way round: PPN = 12% x DPP nilai lain. Tested on every amount from Rp 1 to Rp 5,000,000: for 9.9% of them the two disagree by Rp 1. Example: Rp 5,000 gives PPN 495 by the brief's rule, but 12% of its DPP nilai lain (4,130) is 496. Round shop prices are hit just as often. The brief's fixtures 1, 2, 3 and 6 are among the 90% where both agree, so they pass either way.

   This has to be chosen before the first nota on Sun 3 Jan, not at the first export, because a saved nota can never be edited. **Proposed default ("Coretax order"):** harga jual = amount x 100/111; DPP nilai lain = harga jual x 11/12; PPN = 12% x DPP nilai lain; each rounded to whole rupiah, half up. Where harga jual + PPN then differs from the amount paid, which is never by more than Rp 1 per amount, that rupiah is stored and printed as "pembulatan". The customer's total never changes. Reason: the second check on the Coretax research advises not to count on Coretax accepting a PPN that is not 12% of the DPP nilai lain. The rule is a setting, so the consultant's answer can still change it up to 1 Jan. [Open, consultant]

   Two tests come early, not in February. As soon as DJP's templates arrive (section 10), I prepare a file with two Rp 5,000 rows, one worked out by each rule. DJP's converter is a Windows program I cannot run, so you or the consultant run it and, if the CV's Coretax account is already active, import the result as a draft and delete it again, by Mon 28 Dec, so the result is known at the decision on Wed 30 Dec. What it can show: if the converter or Coretax refuses the brief's row, the Coretax order is confirmed. If both rows pass the converter and no draft import was possible, nothing is proven and the default stands untested. The second test: in the first week of January the consultant imports one real faktur into the CV's Coretax as a draft (job 13).

2. **Per line or on the nota total.** The Coretax faktur file is per line; the retail file is per nota. Adding up per line gives a different PPN than working on the total. In a test with made-up notas of 1 to 8 lines, a bit over a third differed, nearly always by Rp 1, occasionally by Rp 2 or 3, and the gap can grow with the number of lines: six lines of Rp 5,000 give 2,970 added up per line against 2,973 on the total under the brief's rule. The mockup's sample nota shows it: its three lines add up to PPN 477,657, its total gives 477,658. Proposed: a Faktur pajak nota is worked out per line and its totals are the sums. An Eceran nota is worked out on its total, and the difference is put on the largest line so the lines add up to the nota. On a Faktur pajak nota every line has the 1-in-10 chance of a Rp 1 pembulatan, so about 1 in 4 three-line fakturs (27%) and 2 in 5 five-line fakturs (41%) will have one. These rupiahs add up over the lines and can be plus or minus, so a Faktur pajak nota can show a pembulatan of Rp 2 or more (about 1 in 25 five-line fakturs). [Open, consultant]

3. **Nota discount and delivery fee.** Coretax takes discounts per line only, so a nota discount is spread over the lines, with the leftover rupiah on the largest line. The delivery fee you charge is part of the taxable price under the PPN law, so it becomes its own line and carries PPN. [Read, consultant to confirm for your ongkir]

4. **Freight split must add up exactly.** Fixture 4's 31,415 and 24,083 per sheet come out when the volume per sheet is taken to 5 decimals (0.04465 and 0.03423 m3, which add up to the brief's 6.995 m3). With the exact volumes the same sum gives 31,414 and 24,084, which is Rp 20 more than the bill. Rule, so the result is the same every time: each line's share = freight x line volume / total volume, rounded down, and the leftover rupiah go to the line with the largest share (fixture 4: 2,513,167 and 2,408,333, together exactly the Rp 4,921,500 bill). Cost per sheet = line share / quantity, rounded half up. The few rupiah this leaves per line (here +33 and -33) go to the rounding amount in point 5. Volume per sheet is stored to 5 decimals; the mockup shows 4, which would give a different modal.

5. **Stock value against money paid.** Whole-rupiah cost per sheet times quantity leaves a few rupiah unaccounted for on each purchase (Rp 29 on the fixture 4 purchase). Rule: that remainder is posted as a small rounding amount at purchase time, so stock value plus rounding always equals what was paid. On a purchase return the freight part is the stock value taken out minus the document value before PPN (fixture 5: 878,812 - 753,153 = 125,659), not sheets times freight per sheet, which would be 125,660. (The purchase part is now built before the first selling day, with Pembelian; the purchase-return part waits for Retur ke supplier in Phase 2.)

6. **A Koreksi or Batalkan never changes a closed day or a locked tax month.** The old nota keeps its date. The reversal and the replacement nota are dated the day they are made, and the money goes through the cash session open on that day. In the same tax month, that month's sales and PPN fall. For an Eceran nota from an earlier month, the brief's retail-return setting applies (default: PPN is not reduced, marked "tanya konsultan"). For a nota that already has a faktur pajak, the app opens a Coretax task (faktur pengganti or pembatalan) and stores its number and date; once the month is locked it needs your approval. The month lock is built before the first PPN filing on Mon 1 Mar. [Proposed, consultant to confirm]

Two smaller points: the Barang screen shows the langganan margin as 10% where fixture 6 says 9.7%, so margins will show one decimal. And commission gross-up will be worked out once per recipient per month, as in fixture 7, not per nota, so the monthly sheet and the expense always agree.

## 7. What the mockup leaves open for Phase 1

The mockup was read screen by screen. These points affect Phase 1; each has a proposed answer. [Proposed]

| # | Gap in the mockup | Proposed answer |
|---|---|---|
| 1 | Batalkan has only a red button | A dialog with reason, how the money goes back, and approval |
| 2 | Retur has no approval step | Same approval as Koreksi (Phase 2) |
| 3 | The drawer formula misses several kinds of cash | Expected drawer = float + cash sales + cash tempo payments (also on Piutang awal) + other cash in - cash refunds - cash expenses - cash purchases - supplier payments in cash - prive taken in cash - commission paid in cash - other cash out - bank deposits. Each is a kind of Mutasi uang. Cash deposits from customers join in Phase 2. |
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
| 24 | Stok opname is one screen where the counts are typed | Counts come from one-time count links on phones (section 3); the screen shows them against system stock, with the differences and their value, and your approval [Decided 6 Dec] |

The mockup's Supplier, Pembelian, Utang & piutang, Stok opname and Laporan screens have not been read this way yet. Because they now come before the first selling day, I read them this week, with the table design. Any gap that needs your answer comes to you by Sat 12 Dec (section 1, item 5).

## 8. Phase 1 plan: what is built before the first selling day, and in which order

**Goal:** the shop can sell, print, correct and close the day on the new app from the first selling day of January 2027, and from the same day receive goods, pay suppliers, count stock and read its reports. Selling comes first: everything after the cashier core can slip into early January without stopping a sale.

**Build order.** [Decided 6 Dec: design all now, build in order] All tables for the modules you listed (Penjualan, Pelanggan, Supplier, Pembelian, Stok opname and the six reports) are designed this week (section 5). Then the modules are built in this order, on my machine until the trial on Google (section 3). Dates are in the timeline below.

**1. The cashier core, first** (what selling needs, Koreksi and the approvals included, by Sun 20 Dec, before Supplier and Pembelian; the smaller parts by Sat 26 Dec, before Stok opname and the reports)

- Sign-in, roles, PIN, user management, idle lock
- Pengaturan: stores, tax settings, payment methods, nota options, limits
- Barang with units, three prices, Excel import that can be re-run
- Pelanggan, for tempo or cash, with tax identity, Excel import that can be re-run; a cashier can add a customer at the counter (9B-6)
- Kasir: search, cart, unit choice, tier, customer, Eceran or Faktur pajak, nota discount, delivery fee, Tunai with change, Transfer, Tempo with limit check, commission recipient and amount, hold nota, save, print
- Riwayat nota with reprint
- Koreksi and Batalkan with approval at the counter or from your phone. This is how a sale is edited: the old nota stays as it was, and a replacement nota is saved and printed.
- Kas harian: open; cash out and other cash in (kind: biaya, pembelian tunai, prive, komisi dibayar, pengembalian, lain-lain; amount, note, who; approval above a limit); bank deposit; close with a printed summary. The same out entry also records money leaving the bank account, so an expense paid by transfer reaches Laporan pengeluaran. The Pembelian screen and the Phase 3 Biaya screen attach a purchase or an expense category to these entries, so nothing is typed twice.
- Receiving a tempo payment (the simple form), also against Piutang awal, with a kwitansi
- Opening load from Excel: stock, Piutang awal, float. Before it: count sheets per store printed from the new item list. After it: an opening-stock list per store (quantity x Harga Modal, total) printed for your signature and for the consultant. If the opening count is made with count links, its approved quantities come into this same Excel (section 3).
- Penyesuaian stok: one item, plus or minus, with a reason, approved by you, for a single miscount between counts.
- Print list from phones and tablets to the PC
- A printable price list per store (item, unit, three prices) for the counter, for selling on paper notas
- "Sold below zero" list, audit list, error list
- Entering a paper nota afterwards, with its paper number and date, and approval
- Backups, alerts, "Tidak ada koneksi" state

**2. Supplier and Pembelian, by Sun 20 Dec**

- Supplier list, from the supplier sheet of the item template (job 7) or typed in the app, also on the spot when a supplier's first purchase arrives
- Pembelian: one supplier nota with its lines, prices before PPN and PPN, faktur pajak number and whether it has been received; a freight bill such as SPIL's split over the lines by volume (section 6, points 4 and 5); a new stock layer per line; the settlement of items sold below zero
- Utang supplier with due dates, and paying a supplier from the drawer or the bank account

**3. Stok opname with count links, and the six reports, by Sun 27 Dec** (built beside the counted days)

- Stok opname: start a count, name the areas, one link or QR code per counter, counts arriving as a draft, count against system stock with the differences and their value, your approval, then the stock adjustment and the printed Laporan stok opname (section 3)
- Laporan stok, Laporan penjualan, Laporan pembelian, Laporan piutang dan hutang, Laporan pengeluaran and Laporan stok opname, each per store (section 5)

**4. Anything unfinished** follows in early January without blocking selling.

**If a week runs late, this goes first, in this order:** (1) the reports beyond the daily closing; (2) the one-time count links (the paper count sheets and the Excel load remain); (3) Pembelian and Supplier (goods received then sell below zero with a provisional cost, as in the approved plan); (4) hold nota; (5) selling from phones and tablets, so only the PC sells while phones still look up and approve. Whatever is cut follows in early January.

**Not in Phase 1: still later, not before the first selling day.** Retur penjualan and Retur ke supplier, and customer deposits (Phase 2, January; deposits also wait for consultant question 17). The tax paperwork (Phase 3, February, before the first filings): the Coretax faktur export, the PPh 21 komisi sheet, the PPN recap, the month lock and the monthly archive, plus the Biaya screen that attaches expense categories. The brief put Retur before go-live; it stays in January. That is the price of the 3 Jan date. Until these exist, or if a cut item slips into January:

- Goods received before Pembelian is live, if it slips: the items sell below zero with a warning and a provisional cost, settled when the purchase is entered. Keep every supplier nota, faktur and SPIL bill from 1 Jan in one folder. Until they are entered, the stock and profit shown for those items are provisional.
- A stock count before the count links work, if they slip: the paper count sheets and the Excel load, as approved, and Penyesuaian stok for a single item.
- The reports, if they slip: the daily closing summary, Riwayat and the lists cover the first days.
- A return on a retail nota made in the app, with goods fit to sell, is handled as a Koreksi. A return on a Faktur pajak nota or of damaged goods is written in the paper book and entered when the Retur screen exists; if money must go back at once, it is a cash-out entry. For goods sold through Toqoo before the first selling day, the money goes back as a cash-out entry and goods fit to sell come in through a stock adjustment you approve, both flagged (consultant question 12).
- A buyer who needs a faktur pajak before the export exists (6 Feb) gets it typed into Coretax by the consultant from the nota detail, which shows each line's harga jual, DPP nilai lain and PPN. The Coretax number is then entered on the nota.

**The side-by-side run.** The practice copy holds Toqoo's current prices, so totals match without price overrides; production gets the January price list. For the run the practice copy holds every Toqoo item in one practice store, panels and plafon PVC included, because Toqoo's daily closing covers all goods. Until Toqoo's unpaid tempo notas are loaded into the practice copy (job 4), a payment on an older tempo nota is entered as "kas masuk lain" with the nota number in the note, so the drawer still matches. Each evening you send a photo of Toqoo's daily closing. Two ways to feed the practice copy, and I can only choose once I see Toqoo's sales export (job 4):

- If the export has nota lines: I replay each day's export through the same saving routine for the arithmetic proof, and the cashiers key about 10 notas a day for training.
- If it does not: someone keys the day's 30 to 50 notas after closing, about an hour a day. Question 9A-6 asks who.

**Proof on past days.** If the export has nota lines, I do not wait for 24 Dec. From the day saving works (about Sun 20 Dec) I replay two full past weeks of Toqoo sales, Mon 30 Nov to Sat 12 Dec, through the same saving routine on my machine, which needs no Google, at the prices Toqoo sold at, and compare each day's sales per payment method with Toqoo's own report. That gives the brief's two weeks of correct days for the arithmetic. The counted days then only have to prove the drawer and your staff's handling.

**Timeline.** It starts from your approval on Sun 6 Dec and the order you chose the same day. The first selling day does not move; a late job shortens the side-by-side run or means starting on paper notas. Your dated jobs are in section 10. The right-hand column below shows only what you see or do together with me on those days. Until Mon 21 Dec, "built" means built and tested on my machine. Every pipeline run on production (creating it in the trial, the releases that complete it by Mon 28 Dec, the reload after the dress rehearsal) starts with your own "Run workflow" click (job 2); I tell you beforehand each time.

| When | I build | You see or do |
|---|---|---|
| Sat 5 to Mon 7 Dec | Guide for job 2 and the Excel templates sent on the day you approve | Approved and 9A answered on Sun 6 Dec; forward the consultant page |
| Mon 7 to Sat 12 Dec | All tables for the modules you listed designed (section 5). The mockup's Supplier, Pembelian, Utang & piutang, Stok opname and Laporan screens read for gaps (section 7). Calculation rules with the fixtures as tests. The supplier sheet added to the item template. A page file for the printing test | On Thu 10 or Fri 11 Dec: open the page file I send on the counter PC and print it once through the normal print window (about 15 minutes); send me a photo. By Sat 12 Dec: your yes or changes to the new proposals and to any gap in those screens (section 1, item 5) |
| By Sun 13 Dec | Tables and rules, sign-in and PIN, Pengaturan, Barang with import, Pelanggan with import | Your item list from the Toqoo export (job 7). I load it on my machine and send you any rows the import refuses |
| By Sun 20 Dec | First, what selling needs from the cashier core: Kasir, saving, the printed nota, Riwayat, Kas harian with cash in and out, tempo payment with kwitansi, held notas, error list, "Tidak ada koneksi" state, and, in the days freed by moving the trial, Koreksi, Batalkan, the approvals at the counter and from the phone, and the print list. The options that need an approval (discount, manual price, cheaper tier, tempo over the limit, cash out above the limit) switch on with the approvals. Then Supplier and Pembelian: receiving goods with PPN and the freight split, supplier debt and payments, the settlement of sales below zero. If this fortnight runs late, Pembelian slips first, not the core. The deploy pipeline and the tool that re-applies the hand-written database files tested against the emulator by Fri 18 Dec | On Mon 14 or Tue 15 Dec you approve the drawing of the printed nota (it needs job 8). By Sun 20 Dec: a nota made by the app on my machine, sent as a page file and printed on your printer; the supplier list (job 7) |
| Sat 19 and Sun 20 Dec | | Your jobs 1 and 2: the Google account and the two projects (about 30 minutes), then the GitHub connection (about an hour), then job 9's 5-minute Cloud Shell step. These come first that weekend (section 10) |
| Sun 20 Dec, evening | One line from me, from my machine: has a nota been saved, printed and corrected with approval, and a day closed? Have Supplier and Pembelian passed their tests? Are jobs 1 and 2 done, so the trial can start on Mon 21 Dec? From here the replay of two past weeks starts, on my machine | If the cashier core is not there, we decide that evening, not on 30 Dec: the cut list applies and the first days of January are planned on paper notas. If jobs 1 and 2 are not done, the trial slips day for day, and the Wed 23 Dec decision rule probably applies |
| Mon 21 to Wed 23 Dec | The trial on the real Google service (section 3). The practice app on Google, aim Mon 21 Dec evening, with the item list, customers and suppliers. Beside it: printable price list, "sold below zero" list, audit list | Tue 22 and Wed 23 Dec: practice days, cashiers try the app, nothing is counted. On Tue 22 Dec at the counter PC: the speed test over the shop's connection and a nota printed from the practice app (job 3). Approving a correction from your phone. Your "Run workflow" click that creates production (Tue 22 or Wed 23 Dec) |
| Wed 23 Dec, evening | One line from me: has the practice app saved and printed a nota on the real service? | If not, the decision rule applies: the counted days shorten, and the decision on Wed 30 Dec may be paper notas from Sun 3 Jan |
| Thu 24 to Wed 30 Dec | Counted days: Thu 24, Sat 26, Mon 28, Tue 29, Wed 30, and Fri 25 or Sun 27 if the shop is open. At most 5 to 7 days. Beside it, by Sat 26 Dec, the rest of the cashier core: stock adjustment, paper nota entry and the opening-load import; then a full rehearsal load into the practice copy from Toqoo's stock report and its list of unpaid tempo notas, timed and reconciled. By Sun 27 Dec: Stok opname with count links and the six reports. Also beside it: the timed restore of the nightly outside copy (go-live check 3); and one shelf of about 50 items counted on the real count sheets, keyed into the real Excel and loaded, so the path from count sheet to load is rehearsed too. The same shelf is also counted through count links on two phones and approved, once as a stock count and once as an opening count taken through the opening-load Excel into a load (section 3), to prove the links before Thu 31 Dec | Daily totals compared with Toqoo to the rupiah |
| By Mon 28 Dec | Production complete except quantities: items, suppliers, January prices, customers, users and PINs, settings, printer, backups on and one nightly copy seen. Count sheets printed per store. The item list is frozen from here | You sign the sample prints. Your "Run workflow" clicks for the releases that complete production |
| Mon 28 to Wed 30 Dec | Dress rehearsal on production: real users and PINs, a nota from each device, printing from the PC and from a phone, a Koreksi with approval, closing the day. Then the rehearsal notas are removed: production is emptied and the same item, supplier, price, customer, user and settings files are loaded again by the pipeline. I tell you beforehand whether PINs survive this or must be set once more on Wed 30 Dec | You approve a correction on the real system. Your "Run workflow" click for the reload |
| Wed 30 Dec, evening | I send the status of go-live checks 1 to 7 and 9, with my recommendation, and whether the count links passed the shelf test | **You decide: (a) start on the app on Sun 3 Jan; (b) sell on paper notas from Sun 3 Jan until the failed checks pass, with a new date from me every two days.** You also decide whether the count links are used on Thu 31 Dec; the paper count sheets are printed either way |
| Thu 31 Dec | | Stock count, with the shop closed or open as you answered in 9A-6. With count links: the counters send their counts from phones, and the paper sheets are the backup. Without them: one person keys counts into the prepared Excel as the sheets come in. After closing: Toqoo exports (job 11) |
| Fri 1 Jan | Load stock, Piutang awal and float. Reconcile three totals: number of items, stock value against the count sheets (or the approved count, if the links were used), Piutang awal against Toqoo. One test nota saved, printed, corrected and cancelled. This test nota and its cancellation stay in the CV's books, dated 1 Jan, with no effect on sales or PPN; the consultant page tells the consultant beforehand. Go-live check 8 is reported by 18:00 | You sign the opening-stock list. **If the three totals do not reconcile by 18:00, the load is finished on Sat 2 Jan, the spare day** |
| Sat 2 Jan | Spare day: the load is finished or repeated if needed; final checks on production | No selling on the new app; the shop is closed (9A-1) |
| Sun 3 Jan | First selling day | |
| Sun 3 to Sat 9 Jan | First-week watch (below). I prepare by hand the file for one real faktur. Anything cut in December follows | The consultant imports that file into the CV's Coretax as a draft and tells us the result (job 13) |
| By about Sun 10 Jan | Entering the Coretax number on a nota | |
| By about Sun 17 Jan | Retur penjualan, Retur ke supplier, deposits | |
| Sat 30 Jan to Mon 1 Feb | If you chose "CV first": the second store's nota drawing is signed and its paper book is at the counter by Mon 25 Jan. On Sun 31 Jan I load its stock, its float and its unpaid tempo notas dated January 2027 from Toqoo (the 2026 notas were loaded on 1 Jan and are not loaded again), and reconcile the same three totals. First second-store nota on Mon 1 Feb | Count of panels and plafon PVC after the last closing of January (with count links if they are in use); Toqoo exports; you sign the second store's opening-stock list |
| By Sat 6 Feb | Faktur pajak export for Coretax | January fakturs must be uploaded and approved by the 20th; tax news sites report the date does not move for a weekend, so treat Fri 19 Feb as the deadline [Read, consultant to confirm] |
| By Mon 8 Feb | Komisi sheet and the PPh 21 figure | PPh 21 for January: pay by Mon 15 Feb, file by Mon 22 Feb |
| By Mon 22 Feb | Biaya with expense categories, PPN recap, month lock, and the first monthly archive per store (January) | PPN for January: by Mon 1 Mar |

**Go-live checks.** I report on checks 1 to 7 and 9 on Wed 30 Dec, and on check 8 on Fri 1 Jan by 18:00. I will not recommend starting if check 2, 3 or 4 has failed.

1. Fixtures 1, 2, 3 and 6, the ones selling uses, pass as automatic tests, and fixture 4 (a purchase with freight) too if Pembelian is in [Proposed]. The others exist as tests and wait for their phase.
2. Two cashiers saving at once on the practice copy, with the real numbering and FIFO routine: no shared number, no lost stock.
3. The nightly outside copy has been restored into a new database, the practice app pointed at it, one nota saved and printed, the routines and rules counted and found present, and the time written down.
4. The two replayed past weeks match Toqoo's sales per payment method to the rupiah, if Toqoo's export allows the replay. And on at least 3 counted days, including the last one, sales per payment method and the expected drawer equal Toqoo's to the rupiah. For every other counted day the difference has a written cause that is not an app fault.
5. You have signed a printed sample of each: Eceran nota, Faktur pajak nota, replacement nota, a 30-line nota, kwitansi, closing summary, in the agreed number of copies. A phone has sent a nota to print.
6. Each cashier has made, corrected and cancelled practice notas, received a tempo payment, recorded cash out, closed a day, and done the paper-nota drill.
7. Pre-numbered paper nota books and a printed price list are at the counter.
8. Production: backups on, settings checked, every device signed in, the counter PC prints, and after the load on 1 Jan the three opening totals reconcile.
9. The consultant has answered the questions due 14 Dec and 28 Dec and returned the converter result, or you have accepted the defaults for the unanswered ones, including the untested rounding rule, in writing.

**The first week, and when something breaks.** I cannot look into the live database from my build environment, so this is arranged beforehand:

- Every refused or failed save shows a short code on screen and is written to the error list, which you can open and send to me.
- A read-only health check that you start with one click in GitHub ("Run workflow"). Production accepts only runs you start yourself (job 2), so I cannot start it alone. Its result is saved where I can read it. [Proposed 6 Dec]
- The counter rule: if saving fails for 10 minutes, switch to paper notas and call you. A one-page counter card in Indonesian covers hotspot, restart and paper.
- Google's alert emails go to you, with one line each from me on what to do.
- An update never interrupts an open cart.
- From Sun 3 to Sat 9 Jan keep this chat open and write to me as soon as a code appears. I receive no alerts and cannot see the shop's system unless you write or start the health check.
- Keep the Toqoo login alive through January, for looking things up.

**Paper notas are the fallback**, for an outage and for a late start. One pre-numbered book per store, with the content the consultant approves: the CV's with name, address, NPWP and "harga sudah termasuk PPN"; the second store's with its own name and no PPN wording. A paper nota is entered into the app before that day's closing where possible, otherwise into the next open cash session with its paper date and a flag. A price list printed from the app each week sits at the counter, because the app shows nothing without a connection.

**Risk note, said plainly.** Four weeks with no fallback to Toqoo is tight. The brief asks for two weeks of correct daily closings before switching. This plan gives at most 5 counted days (7 if the shop opens on Christmas Day and on Sunday 27 Dec), and Phase 1 grew in revision 2. Every late job is paid for out of those days, and check 4 needs 3 of them, so the plan has about two days to spare. The cuts listed above save days, not a week. The replay of two past weeks is what keeps the arithmetic proof from depending on that one week.

Your choices of 6 Dec add two risks, and I want them on paper:

- **More to build in December.** Supplier, Pembelian, Stok opname with count links and six reports now come before the first selling day, 3 to 8 weeks earlier than approved. They are built after the parts of the cashier core that selling needs and head the cut list, so a late week costs them, not selling: if the fortnight to Sun 20 Dec runs late, Pembelian slips first, not the core. If cut, they follow in early January and the approved plan's workarounds apply (above).
- **Google later.** The first contact with the real service moves from Tue 8 Dec to Mon 21 Dec. The trial is squeezed into three days right before the counted days. A connection problem found then leaves little time to fix it, and the cashiers' practice shrinks to Tue 22 and Wed 23 Dec. If none of the three saving routes works on the real service, the Supabase fallback (section 12, item 1) would very likely not be proven in time, so the start would be on paper notas. What reduces the risk: the route sits behind one data layer and can be swapped without touching screens or money rules (section 3); the deploy pipeline and the tool that re-applies the hand-written database files are tested against the emulator before Sat 19 Dec, so the trial only runs them; the one emulator difference found so far is handled, and the real service is checked for it on the trial's first day; the replay of two past weeks runs on my machine from about Sun 20 Dec and needs no Google; the printing test uses a page file on Thu 10 or Fri 11 Dec. And a decision rule: if by Wed 23 Dec evening the practice app has not saved and printed a nota on the real service, the counted days shorten, and the decision on Wed 30 Dec may be paper notas from Sun 3 Jan.

Four things would make it late: setup jobs 1 and 2 slipping past Sun 20 Dec; the trial showing that none of the cheap saving routes works on the real service; the item list or the January prices arriving late; or a counted day that does not match for a reason I cannot find quickly. The decision on Wed 30 Dec exists so that a late start is your choice with the facts in front of you, not a surprise on the morning of the first selling day.

## 9. Open points for you

### 9A. Please answer these. A silent default would be risky.

| # | Question | What hangs on it | My recommendation |
|---|---|---|---|
| 1 | First selling day | **Decided on 6 Dec: Sun 3 Jan.** That leaves Sat 2 Jan as a spare day between the load on 1 Jan and the first sale. Still to tell me: is the shop closed on Fri 1 and Sat 2 Jan? If it sells on Sat 2 Jan, that day is on paper notas. | Sun 3 Jan; confirmed finally on Wed 30 Dec. **Answered 6 Dec: closed on Fri 1 and Sat 2 Jan.** |
| 2 | Both stores on day one, or the CV first? | With "CV first", the second store keeps selling panels and plafon PVC through Toqoo, as today, and moves on Mon 1 Feb. Day one then has one nota layout, one drawer closing and no store switch to train. The count and the stock load shrink only a little, because the second store is about 11% of sales, and a second, smaller count and load follow on the last weekend of January. It works only if all three hold: your Toqoo subscription runs to at least Sun 31 Jan (tell me its end date); the second store may keep printing Toqoo's present nota, under the present name, during January; and the consultant's answer 2 (due Mon 14 Dec) is that your personal NPWP need not charge PPN in January. If any of the three fails, the second store starts in the new app on 3 Jan after all. If the consultant has not answered by Mon 14 Dec, I build for "CV first" and you confirm it with the consultant by phone before Mon 21 Dec. | CV first, if the consultant's answer allows it. **Decided 6 Dec: CV first; from 1 Feb one cart can hold both stores' items and is saved as two notas (section 3).** Toqoo runs to September 2027, so the first condition holds; the other two wait for the consultant (question 2) |
| 3 | How many physical cash drawers are at the counter, and is the second store's cash kept apart from the CV's? | The two sets of books must each close their own cash. If both stores share one drawer today, a second box is needed from the first selling day whichever way you answer question 2: with "CV first" the second store's cash is still closed in Toqoo during January, and the new app's expected drawer counts the CV's cash only. | One drawer or box per store, each with its own float and closing. **Answered 6 Dec: already a separate drawer per store** |
| 4 | May the senior cashier approve their own requests within the limit: their own Koreksi and Batalkan and, when they are the one at the till, their own manual price, nota discount, cheaper tier, tempo over the limit, cash out above the limit and paper-nota entry? | With two cashiers, one of them senior, this decides whether an approval means a second person looked. Cancelling a cash nota and a cash-out entry are the two ways cash can leave the books unseen. | Own Koreksi, manual price, discount, cheaper tier, tempo and paper nota: yes, within Rp 3,000,000. Own Batalkan of a cash nota and own cash out above the limit: no; those go to you. Every self-approval is listed in the daily closing. **Decided 6 Dec: as recommended** |
| 5 | How many notas a week are paid part cash, part transfer? | Phase 1 has one payment method per nota. A split payment would be saved as Tempo with two payments (registered customer) or as two notas (walk-in). If it happens daily, split payment moves into Phase 1 and something else moves out. | One method per nota. **Answered 6 Dec: rare, a few a week; one method per nota** |
| 6 | Which days is the shop open from Thu 24 Dec to Sun 3 Jan? Is it closed to customers on Thu 31 Dec for the stock count, and who counts? And who keys notas into the practice copy, when, if Toqoo's export cannot be replayed? | It sets the real number of counted days, whether the side-by-side run is workable for your staff at year end, and whether about 1,200 items can be counted in one day. If the shop sells during the count, every sale made after a shelf was counted has to be taken off again. | Closed for the count on 31 Dec. If it must stay open: the time is written on each count sheet, and I take later sales off using Toqoo's export of that day, which works only if the export has nota lines. **Answered 6 Dec: open on Thu 31 Dec, counted while selling, with the time on each count sheet; closed Fri 1 and Sat 2 Jan; the cashiers count and key.** So Toqoo's sales export with nota lines and times becomes necessary: please check it with job 4 by Mon 14 Dec |
| 7 | From the first selling day every CV price in the app includes PPN; the second store's prices carry none while it is non-PKP. Are the January shelf prices the same rupiah as today's, or raised? When is the list ready? | Every nota price comes from this list. Toqoo's export has today's prices from a store that does not charge PPN, and only two of the three tiers. | First version by Sun 20 Dec, final by Sat 26 Dec. **Decided 6 Dec: the same rupiah as today.** I import today's Toqoo prices; you supply the tier Toqoo's export lacks and check the list by Sat 26 Dec |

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
| 12 | How many Windows PCs at the counter, and Chrome or Edge? Is a cash drawer wired to the printer? | 1 PC, Chrome, no wired drawer. **Answered 6 Dec: as the default** |
| 13 | Do the three warehouse and driver staff get accounts (a "Gudang" role: sees stock and today's notas for picking, no prices, cannot sell)? | Not in Phase 1. They can still count stock: a count link needs no account |
| 14 | A customer overdue in one store: also blocked from tempo in the other? | A warning only |
| 15 | Commission on goods sold by the second store: which store pays it? (The brief's open question.) | The cashier can enter recipient and amount on a second-store nota so nothing is lost; nothing is posted or paid until you and the consultant answer |
| 16 | Unpaid 2026 tempo notas: loaded into which store? | The CV's store, as Piutang awal, reported apart, until the consultant says whose they are |
| 17 | Default freight split for Pembelian: by volume, value or quantity? | By volume, as SPIL bills |
| 18 | Do 9 mm and 12 mm plywood come from Wijaya or the BT supplier? (Needed for the item list.) | Left as in Toqoo until you say |
| 19 | Do you sell to government offices, schools, village governments or state companies? | No. If yes, tell me before 3 Jan; those notas use a different Coretax code. |
| 20 | The practice copy is free until about 21 March (three months from its creation in the trial). After that: keep it running (about Rp 245,000 a month), or delete it between releases and rebuild it before each one (close to nothing in between; only switching it off still costs about Rp 235,000)? | Deleted between releases from about 21 March |
| 21 | Does a driver ever collect payment on delivery from a customer who has no tempo account? How is it recorded in Toqoo today? | No. If yes, tell me before Sun 20 Dec; in Phase 1 such a nota is saved as Tempo for a registered customer and paid off when the driver returns. |
| 22 | One shared customer list for both stores, with tempo terms and balances kept per store, or two separate lists? | One shared list |
| 23 | If the December load test shows the smallest database is too small, may I move production one size up (about Rp 720,000 a month instead of about Rp 250,000) without asking again? | Yes |
| 24 | Who enters purchases and pays suppliers in the app? (New on 6 Dec, with Pembelian.) | Only you, because a purchase shows cost. If you name the senior cashier, they enter and you approve |
| 25 | Is there an A4 printer at the shop or at home, for the reports and the signed Laporan stok opname? (New on 6 Dec.) | Reports are saved as Excel or PDF and printed wherever an A4 printer is at hand. If there is none, tell me and I add a short 80 mm version of the Laporan stok opname for the nota printer |

## 10. Setup jobs only you can do

A late job shortens the side-by-side run or means starting on paper notas. Your time from 8 to 31 Dec, as an estimate: about half an hour on most days for checking and answering; about an hour and a half over Sat 19 and Sun 20 Dec for jobs 1 and 2; most of the day on 28, 30 and 31 Dec and 1 Jan; and on top of that two Excel jobs that only you can do and that are the most likely to run late: the item list (job 7, about 1,200 items, due Sun 13 Dec) and the January price list (job 10, three prices for every item and unit, first version Sun 20 Dec). Plan one or two full days for each, or name someone who helps you. On Sat 19 and Sun 20 Dec, jobs 1 and 2 come first, then job 9's 5-minute Cloud Shell step. If that weekend runs short, the price list's first version may follow on Mon 21 Dec; the supplier list can come earlier, with the item list.

| # | Job | Needed by | What waits if it is late |
|---|---|---|---|
| 1 | A Google account that owns the project, with 2-step login, a second owner you trust, a payment card, a second card as a backup payment method, and a second billing contact. Two Firebase projects on the Blaze plan: practice copy and production. Steps below this table. Before that day: the billing name and NPWP settled with the consultant (step 4), and the second owner's 2-step login switched on (step 6). | Sat 19 Dec | The trial on Google (Mon 21 to Wed 23 Dec), and with it the practice app and the counted days |
| 2 | Connect this GitHub repository to those projects, following the guide I send on the day you approve. Allow about an hour; you copy and paste, nothing to program. The guide first tries a connection that needs no password file. If Google refuses that, the fallback is a password file that you paste into one settings page of GitHub and keep nowhere else. The job also registers the app and switches on e-mail sign-in in each project. Production will accept only runs you start yourself with "Run workflow" in GitHub; that click is your approval of every production release. At the end you send me the two project IDs and the two project numbers; neither is secret. Before you start, switch on 2-step login on your GitHub account, and check that nobody else has write access to the repository (the guide shows where; remove no one before I have seen the list). | Sun 20 Dec | The trial on Google (Mon 21 to Wed 23 Dec), and with it the practice app and the counted days |
| 3 | The printer's brand and model. Then, on Thu 10 or Fri 11 Dec, open the page file I send on the counter PC, print it once through the normal print window, and send me a photo; this needs no Google. On Tue 22 Dec, in the trial: open the practice app on the counter PC, over the shop's connection, for the speed test, and print one nota from it. | Tue 8 Dec, Fri 11 Dec and Tue 22 Dec | The printing test (11 Dec); on 22 Dec the speed test and the printed nota that the Wed 23 Dec decision rule checks |
| 4 | Raw Toqoo exports: the stock report, the customer list, and one week of sales with nota lines if Toqoo can export them. They supply names and codes, not January prices. By Wed 23 Dec also Toqoo's list of unpaid tempo notas as of that day (number, date, customer, amount owed, due date), for the rehearsal load. And by Mon 14 Dec, if Toqoo can export sales with nota lines: the sales export for Mon 30 Nov to Sat 12 Dec, for the replay. | Tue 8 Dec, Mon 14 Dec and Wed 23 Dec | The imports and the side-by-side method |
| 5 | The staff list with roles, and who is the senior cashier | Tue 8 Dec | Sign-in |
| 6 | DJP's three Coretax template packages (faktur keluaran, retail digunggung, BP21): download the zip files from pajak.go.id and send them to me in this chat. My environment cannot open that site. | Sat 12 Dec | The rounding test of section 6 |
| 7 | The item list in my Excel template: code, name, Toqoo's ID/Kode SKU (all of them where two Toqoo items become one), category, store, base unit, each selling unit and how many base units it holds, today's prices per selling unit as in Toqoo (the January prices come with job 10), thickness, sheet size, minimum stock. And one customer list: at least every customer with an unpaid tempo nota, every commission recipient and your own project customers, with NPWP or NIK and address, and with tier and tempo terms for each store the customer buys from. New on 6 Dec: the supplier list, on the Supplier sheet I add to the item template (name, NPWP, PKP or not, address, phone, tempo days); or type each supplier in the app when its first purchase arrives. | Sun 13 Dec; the supplier list Sun 20 Dec | My import test on your real list waits. If the list comes after Sun 20 Dec, the practice app on Google starts on raw Toqoo names, and completing production by Mon 28 Dec is at risk. Without the supplier list, each supplier is typed at its first purchase |
| 8 | Store details: the CV's NPWP, address and bank account; the second store's name, NPWP, address and account; which items belong to which store. And the consultant's answers due 14 Dec. | Mon 14 Dec | The printed nota and the paper books |
| 9 | Counter PC print setup with my one-page guide, tested with a page file, so it needs no Google. A 5-minute Cloud Shell step like those in job 2, so the pipeline may make the nightly copy; it needs the Google projects, so it is done on Sun 20 Dec right after job 2. An account for the backup storage outside Google and inside Indonesia, which I name in the guide together with its monthly price (not yet checked), and a safe place for its key (a long code that works like a password: written on paper, kept with the shop's legal papers, with a second copy held by the second owner). Order the pre-numbered paper nota books on Tue 15 Dec, the day after the consultant's answers, for delivery by Wed 23 Dec. If the print shop cannot deliver by then: plain pre-numbered nota books and a rubber stamp with the CV's name, address, NPWP and "Harga sudah termasuk PPN", if the consultant accepts a stamp. | Fri 18 Dec; the Cloud Shell step Sun 20 Dec | Go-live checks 3, 5 and 7 |
| 10 | The January price list: Standar, Tukang, Langganan, including PPN, per item and selling unit. Since the prices stay the same rupiah as today (9A-7), this is a check of the imported list plus the tier Toqoo's export lacks | First version Sun 20 Dec, final Sat 26 Dec | Production cannot be completed |
| 11 | On Thu 31 Dec: the stock count during the day, with the time on each count sheet (or, if you chose the count links on Wed 30 Dec, sent from phones, with the sheets as backup); after closing, Toqoo's sales export of that day with nota lines, Toqoo's list of unpaid tempo notas (number, date, customer, amount owed, due date) and Toqoo's stock report for Harga Modal. Before the Toqoo login ends: a full export of 2026 sales, stock and customers. | Thu 31 Dec | The opening load |
| 12 | DJP goods codes for the main categories and unit codes, with the consultant | Sat 30 Jan | The faktur export |
| 13 | Ask the consultant to import one faktur file from me into the CV's Coretax as a draft, and to give the DJP codes for the items on it | Sat 9 Jan | Proof of the rounding rule |
| 14 | On every counted day, Thu 24 to Wed 30 Dec, after closing: a photo of Toqoo's daily closing and that day's Toqoo sales export. If the export cannot be replayed, the person named in 9A-6 keys the day's notas. If by Wed 23 Dec evening the practice app has not saved and printed a nota on the real service, the counted days start later and are fewer (section 8). | Each evening | Go-live check 4 |
| 15 | If "CV first": sign the second store's nota drawing and have its paper book at the counter by Mon 25 Jan; count panels and plafon PVC after the last closing of January; send Toqoo's exports | Mon 25 Jan and Sat 30 Jan | The second store's start on Mon 1 Feb |

**Job 1, step by step.** About 30 minutes, on Sat 19 Dec. Menu names on Google's pages may differ a little from what I write here, because I could not open those pages from my environment; if a screen looks different, send me a screenshot before clicking.

1. Choose the Google account that will own the shop's system. It should be yours alone, not a mailbox the staff share. At myaccount.google.com, under Security, switch on 2-Step Verification.
2. Go to console.firebase.google.com and create a project named "Indo HPL POS Latihan". This is the practice copy. Google Analytics is not needed; switch it off when asked.
3. Create a second project named "Indo HPL POS". This is production.
4. In each project, choose "Upgrade" (bottom left), pick the Blaze plan and add your payment card. Use the same billing account for both projects. If Google asks for an account type or tax details, use the name and NPWP the consultant agreed (section 1, item 4: whether the bill should be in the CV's name with the CV's NPWP); that choice may be hard to change later. If there is still no answer by Fri 18 Dec, tell me that day, so we settle it before the weekend and not at this step.
5. In Google Cloud's billing page (console.cloud.google.com/billing), add a second card as a backup payment method and a second billing contact.
6. In each project, open Project settings (the gear icon), then Users and permissions, and add the second owner you trust with the role Owner. That person needs 2-Step Verification too; ask them to switch it on before Sat 19 Dec.
7. If any screen asks for a location or region, stop and ask me. The database goes in Jakarta (section 4), and I set that up through the pipeline.
8. Send me the two project IDs shown in Project settings. Nothing else: never send a password, a key or a code to anyone, including me.

## 11. Questions for the tax consultant

The page to forward is `docs/pertanyaan-konsultan-pajak.md`. It is in Indonesian, stands alone, and includes the seven questions from the brief. Summary, with the default used if no answer arrives by the date:

| # | Question | Needed by | Default without an answer |
|---|---|---|---|
| 1 | From which date does the CV charge PPN? (brief) | Mon 14 Dec | From 1 Jan 2027 |
| 2 | Personal turnover passed Rp 4.8 billion in 2026: is the personal NPWP PKP from 2027, so the second store also charges PPN? And may the second store keep selling through Toqoo on its current nota during January? (brief) From 1 Feb, may one cart at the shared counter be saved as two notas, a CV nota with PPN and a second-store nota without PPN, each with its own seller, number and payment? Must the second store's goods be displayed apart? | Mon 14 Dec | Second store non-PKP, no PPN on its notas; a setting with a start date; one cart, two notas |
| 3 | Tukang and contractors who buy for their work: faktur pajak with NIK or NPWP, or a retail nota? (brief) | Mon 14 Dec | Retail nota unless the buyer asks for a faktur pajak |
| 4 | The rounding rule of section 6 point 1: which figure gives way, and may the difference be shown as pembulatan? | Mon 14 Dec | "Coretax order" with pembulatan |
| 5 | PPN per line or on the nota total? | Mon 14 Dec | Per line on Faktur pajak notas, on the total for Eceran |
| 6 | Nota number pattern and required content of the retail nota; the paper book's own number series; a replacement nota that keeps the old number plus `-K` but carries the date it was made | Mon 14 Dec | As proposed in section 5 |
| 7 | Does the delivery fee the store charges carry PPN as its own line? | Mon 14 Dec | Yes |
| 8 | Sales to government bodies and state companies, if any: how are those notas made? | Mon 14 Dec | None are made |
| 9 | Sales at cost to your own interior projects: is PPN worked out on the price charged or on the market price, and is a faktur pajak needed? | Mon 14 Dec | A retail nota at the price you approve |
| 10 | Existing stock: how does it enter the CV, at what value, with which document? (brief) | Mon 28 Dec | Counted on 31 Dec at Toqoo's Harga Modal; a signed opening-stock list per store |
| 11 | Unpaid 2026 tempo notas and supplier debts of the old store: do they stay personal or move into the CV, and whose drawer and bank account receive the payments? | Mon 28 Dec | Loaded as Piutang awal, no PPN, reported apart; the old store's supplier debts are not loaded |
| 12 | Goods sold in December and returned in January: in whose books? | Mon 28 Dec | Refund as a cash-out entry, goods through a stock adjustment, both flagged |
| 13 | Run the two-row file I supply through DJP's converter and, if the CV's Coretax account is active, import it as a draft; tell me what happened to each row. I send the file within a few days of receiving DJP's templates (job 6). | Mon 28 Dec | The default of question 4 stands, untested; the first real evidence is then the draft import in the first week of January |
| 14 | Do SPIL freight invoices carry PPN that can be credited? (brief) | Sat 9 Jan | Recorded as on the invoice; not credited until confirmed |
| 15 | Return, Koreksi or Batalkan on a retail nota: (a) in the same month, may that month's sales and PPN simply be reduced? (b) from an earlier month, may PPN be reduced, and with which document? (brief) | Sat 9 Jan | (a) Yes, reduced. (b) PPN not reduced |
| 16 | Koreksi or Batalkan of a nota that already has a faktur pajak: faktur pengganti or pembatalan, and who does it in Coretax? | Sat 9 Jan | The app opens a task; nothing is sent to Coretax by the app |
| 17 | A customer deposit before delivery: how is PPN handled, especially on a Faktur pajak nota? | Sat 9 Jan | Deposits wait for the answer |
| 18 | Retail sales in the SPT Masa PPN: one row per nota, or one row for the month? | Sat 30 Jan | The app can produce both |
| 19 | DJP unit codes for batang, keping, kaleng and dus, and goods codes | Sat 30 Jan | Left blank on the nota lines until answered |
| 20 | A buyer whose faktur used the NIK option reportedly cannot make a nota retur in Coretax. Register faktur customers with a 16-digit NPWP where possible? | Sat 30 Jan | Yes, where the customer has one |
| 21 | Is the faktur upload deadline the 20th of the next month, and does it stay on the 20th when that is a Saturday (20 Feb 2027)? | Sat 30 Jan | Treat Fri 19 Feb as the deadline |
| 22 | Commission: is PPh 21 due in the month of the sale or of the payment? What if the recipient is a company? (brief) | Mon 8 Feb | Month of payment; company recipients held until answered |
| 23 | Commission slips (BP21): is tax object code 21-100-23 right? A NIK appears to be compulsory, so does the 3% no-NIK case still exist in practice? | Mon 8 Feb | A commission recipient needs a NIK or NPWP |
| 24 | Commission on goods sold by the second store: which entity pays and withholds? | Mon 8 Feb | Recorded, not posted or paid |
| 25 | Do the CV and the personal NPWP each need their own 10-year archive? Is a database in Jakarta plus a monthly copy kept at each store's address enough for UU KUP Pasal 28 ayat 4 and ayat 11 and PMK 81/2024, and would a database in Singapore with the same copy also be enough? | Mon 8 Feb; the Singapore part by Mon 14 Dec if possible, as it matters only if the trial (now Mon 21 to Wed 23 Dec) sends us to the fallback in section 12, item 1 | One archive per store, kept at that store; database in Jakarta |

## 12. What I might be wrong about

1. **The saving path.** Three routes exist and none has run on a real Google project. Two worked on the emulator; the emulator cannot show two cashiers colliding. If all three disappoint in the trial (Mon 21 to Wed 23 Dec), the fourth route is outside Google: Supabase, where calling a database routine from the app is a finished feature. [Checked] It would replace SQL Connect, which you chose, so that would be your decision. For the live database alone it costs about twice as much (about Rp 502,000 a month if PPN is charged); if Google's practice copy has to keep running after March, the two are about equal, and Supabase is cheaper if Google needs the next size up. It puts the data in Singapore, which needs the consultant's answer to question 25 and rests on personal-data safeguards whose official form does not exist yet, and the shop's connection must first be checked to reach it. The data layer of section 3 limits the switch to the saving route, not the screens or the money rules, but re-proving everything on it would still take several working days (my estimate), so the date would be in danger; with the trial now right before the counted days, the start would very likely be on paper notas. I think that is unlikely, because route C uses only long-established parts, but it is the slow one.
2. **Putting the money rules inside the database.** It gives the strongest protection against two cashiers colliding and against a device sending wrong numbers. The counter-argument: database routines are harder to read and change than ordinary app code, they sit outside Google's tooling (they need their own small installer, and a check after every schema change and every restore that they are still in place), and the cart preview on screen repeats some of the same arithmetic. I plan to guard that with tests that compare the two on thousands of random carts. My own tests here run on PostgreSQL 16; the pipeline must run them on 18.
3. **The date and the scope.** Phase 1 grew in revision 2, because the reviewers were right that a shop cannot close its day without cash-out entries, a customer list and a way to fix a miscount, and again in revision 3, by your choice (item 10). The date did not move. I have not built on SQL Connect in production before this project. If the trial or the counted days turn up something structural, the honest answer is a later start on paper notas.
4. **"CV first" (9A-2).** I recommend it because it takes the second nota layout, the second drawer closing and the store switch out of day one. The counter-argument: the second store is only about 11% of sales, so the saving is in setup and training, not in volume; two systems sit at the counter for a month; there is a second count and load at the end of January; and it fails outright if Toqoo cannot be used in January, if the second store must print a new name on its notas from 1 Jan, or if the consultant says your personal NPWP must charge PPN from January. You and the consultant know those facts; I do not.
5. **Tax details, and the rounding rule in particular.** Everything about Coretax formats comes from secondary sources. My proposed rounding rule departs from the brief's wording on the strength of one research finding. Both rules give the same figures on 90% of amounts and on all your fixtures, and the rule is a setting, but the consultant should choose it, not me.
6. **Backup and restore.** Read, not run. If the 7-day rewind does not work on the smallest database, the next size (about Rp 720,000 a month) is needed.
7. **The deploy pipeline.** Not yet run end to end, and it is the only way I can reach the database. It is tested against the emulator before Sat 19 Dec; its first run on Google is on Mon 21 Dec.
8. **Database size.** The smallest size is unproven. The load test may move the monthly cost from about Rp 250,000 to about Rp 720,000.
9. **The later Google start.** What I cannot know yet is how much only shows on the real service: a saving route refused, the membership checks behaving differently, the hand-written database files dropped as on the emulator, the pipeline's sign-in to Google. The money rules are ordinary PostgreSQL, so my tests on my machine may catch most problems, and the one surprise the emulator has shown so far is already handled. If something bigger shows on Mon 21 to Wed 23 Dec, there is little time to repair it; the risk note in section 8 says what reduces that and what the decision rule on Wed 23 Dec does.
10. **Pulling Pembelian, Stok opname and the reports forward.** You chose to design these tables now and build these modules before the first selling day. For it: tables designed together fit together, nothing has to be rebuilt later, goods received from 3 Jan carry their real cost at once, the opening count may already use the count links, and the year starts with real reports. Against it: this is 3 to 8 weeks earlier than the approved plan, in the same December as the cashier core, the Google trial and the counted days; every extra screen is more to test and more for the cashiers to learn in two practice days; and the count links are a new kind of door, a link without a sign-in, that must be locked down well. What protects selling: the build order and the cut list. Nothing in Pembelian, Stok opname or the reports is needed to sell on Sun 3 Jan.
