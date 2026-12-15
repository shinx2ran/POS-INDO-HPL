# Phase 1 build spec: POS on SQL Connect (Data Connect) + PostgreSQL

Version 3.7, 7 Dec 2026: the verification of the cashier core: a cart approval is asked for one cart (the key it is saved under) and one customer, a manual price approval covers one line, and the self-approval rules are judged again when a Koreksi or Batalkan approval is used; rev 3.7 text is marked **[rev 3.7]** and what changed is in "Revision 3.7" at the end of the review log (decisions 182–184); the same day the web screens of the cashier core were completed (Koreksi from Riwayat, the screen lock, one kwitansi mapper in kontrak; decisions 185–188, "Revision 3.7 web"), and a review of both bound the money a Koreksi or Batalkan gives back to what its approver saw, judged a senior's own kas keluar again at use, read the cart's customer by id for the cart's store and kept the screen lock across tabs (decisions 189–192, "Revision 3.7 review"). Version 3.6, 7 Dec 2026: the review of the cashier core settled in the spec: an approval is bound to the entry it was asked for (the nota a Koreksi or Batalkan ends, the nota a cart replaces, and the figure each cart kind approves), a senior never self-approves money going back, a Koreksi of an overdue tempo nota needs a `tempo_lewat` approval, and the delivery fee is printed once; rev 3.6 text is marked **[rev 3.6]** and what changed is in "Revision 3.6" at the end of the review log (decisions 176–181). Version 3.5, 7 Dec 2026: the review of milestone 1b (sign-in and PIN, Pengaturan, Barang and Pelanggan with their imports) settled in the spec: how a PIN check is counted, when it gives a verdict, whose PIN may be tried at a store's till and a throttle (2.3.5), the PIN function's two actions `simpan_pin` and `catat_coba_pin` added to 4.5 (55 actions), another user's PIN or account only by a pemilik of every store that user belongs to, the identity of a commission or faktur customer changed only by pemilik, codes checked against a character allowlist, whole-number import cells that take digits only, `impor_barang` locking every store before it reads, lock waits under REPEATABLE READ failing with 40001, route C recognised by `USAGE`, and Lupa sandi as the first-password path; rev 3.5 text is marked **[rev 3.5]** and what changed is in "Revision 3.5" at the end of the review log (decisions 160–175). Version 3.4, 7 Dec 2026: the fresh start. From Toqoo only the item names are reused (with units and selling prices as a starting point in the item file); Harga modal comes from the suppliers' price lists through a new column of the item file, suppliers and customers are typed fresh, old debts come only from the owner's optional lists, and the opening stock is the 31 Dec count valued with the item file's cost; Toqoo's exports serve only the practice replay and the count-day sales, mapped by item name; an item may be sold in tenths when its own switch says so (meter items), replacing the store-wide switch; two owner-pending store settings (a discount free up to a percentage of the nota, a one-tap delivery fee); rev 3.4 text is marked **[rev 3.4]** and what changed is in "Revision 3.4" at the end of the review log; the same day the item search was fixed against the owner's item list (codes typed joined, a slipped letter in a code, leading zeros, four synonym groups, Toqoo IDs no longer searched, a hint when several items match a code equally; decisions 146–150, "Revision 3.4 search fixes"); a review the same day added decisions 151–159 (text marked **[rev 3.4 review]**, listed in "Revision 3.4 review"). Version 3.3, 7 Dec 2026: Piutang awal comes from the owner's own list (new sheet Piutang awal of the customer template), not from Toqoo, after the owner's note of 7 Dec that Toqoo recorded sales only and its receivables were not kept up to date; a later Piutang awal batch is allowed after go-live; the old store's supplier debts are listed in a new sheet Utang lama of the item template but still not loaded; rev 3.3 text is marked **[rev 3.3]** and what changed is in "Revision 3.3" at the end of the review log; a review the same day added decisions 133–134 (text marked **[rev 3.3 review]**, listed in "Revision 3.3 review"). Version 3.2, 7 Dec 2026: the cashier's item search added as section 8.5, at the owner's request of 7 Dec ("like Toqoo: type and the list comes instantly"), with the pure package `packages/cari` and its test project; rev 3.2 text is marked **[rev 3.2]** and what changed is in "Revision 3.2" at the end of the review log. Version 3.1, 6 Dec 2026: version 3 revised against two independent reviews of its revision 3 parts (fidelity R-F1–R-F14, engineering R-E1–R-E20); every issue and what was done with it is in "Revision 3 reviews" at the end of the review log. Version 3, 6 Dec 2026: revision 3 of the proposal added. Every module the proposal now builds before the first selling day is designed here to the same depth (Supplier, Pembelian, settlement of sales below zero, Utang and Pembayaran supplier, Stok opname with one-time count links, Pengeluaran, the six reports), and every date follows revision 3 (0.1). Rev 3 text is marked **[rev 3]**; what changed is in "Revision 3" at the end of the review log. Version 2, also 6 Dec: version 1 revised against the spike report and two independent reviews (fidelity and engineering). Every review issue and what was done with it is in the "Review log" at the end. For the builders of Phase 1. Written in English. Domain names (tables, columns, routines, codes, screen text) are Indonesian and must be used exactly as written here.

Sources, in order of authority:
1. `docs/proposal-phase0.md` (approved), including the owner's 9A answers and the 9B defaults.
2. `docs/pos-app-build-brief-2026-12.md`, where the proposal is silent.
3. `docs/pertanyaan-konsultan-pajak.md`, for the tax defaults that apply until the consultant answers.
4. The import templates: `docs/notes/templates-notes.md` (templat-barang version 6, with sheets Supplier and Utang lama, the columns Harga modal and Boleh dijual pecahan [rev 3.4] and Merek [rev 3.19]; templat-pelanggan version 4, with sheet Piutang awal and without Nama di Toqoo [rev 3.4]) and `docs/templat/`.
5. The emulator spike: `docs/spec/spike-report.md` (logs in `scratchpad/p1/spike/logs/*`). It ran SQL Connect emulator 3.4.29 against PostgreSQL 16.15, with firebase-tools 15.38.1 and Node 22.23.5.

Markers used below:
- **[Builder decision]** marks a choice the sources leave open. Each one has a one-line reason and is listed again in section 12.
- **[Spike: …]** marks a point that the spike proved on the emulator. The named log file holds the evidence.
- **[Checked 6 Dec: …]** marks a point settled by a quick experiment on local PostgreSQL 16.15 or by the SQL Connect 3.4.29 prelude while revising this spec (scripts in `scratchpad/p1/rev-cek/`).
- **[Open 12.3 #n]** marks a point neither the spike nor a local check could settle. The working assumption is stated with it, and 12.3 says where it is settled (the first local emulator test or the trial on Google) and what the fallback is.

Hard rules that apply everywhere:
- **Devices ask, the database decides.** A device never sends a total, tax, cost, nota number, date or time for the database to use. The only money a device sends is money a person typed: discount, delivery fee, cash received, commission amount, and a manual price ([rev 3.16] no approval needed, decision 286). The device also sends `total_tampil`, but only as a check.
- **The caller uid never comes from the device.** In route A and route B it comes from `auth.uid` inside the SQL Connect operation, through `{_expr: "auth.uid"}` or `uidPemanggil_expr`. In route C it comes from `request.auth.uid` in the function. In jalur S (the server function, after a PIN check) it comes from the verified approver. No connector operation has a uid variable that a device can fill.
- **Every purchase, freight bill, supplier payment and stock count is recorded on one store, the store that owns the goods or pays the money** [rev 3]. `BARANG_TOKO_LAIN` refuses another store's item on a purchase line or a count row, `ONGKIR_TOKO_LAIN` refuses a freight bill over both stores' lines, and a payment can only reduce its own store's bills. One supplier document is entered in one store only: the same supplier's invoice or freight-bill number already entered in the other store is refused (`DOKUMEN_ADA_DI_TOKO_LAIN`, 4.6), and a document addressed to one store that lists the other store's goods is not entered at all until the supplier reissues it per store (12.4 #17). There is no purchase, sale or stock movement without its record: goods received before their purchase is entered sell below zero with a warning and are settled when it is entered (4.7).
- **PKP is a dated setting, never a store code** [rev 3]. Whether a store charges PPN on a sale or may credit PPN on a purchase is read from `pengaturan_pajak` for the document's date. The CV's akta, NPWP and PKP were still in progress on 6 Dec (owner's note), so no routine, view or test fixture assumes "the CV is PKP": the test seed gives the CV a `pkp true` settings row as test data, and `pembelian.test.ts` switches PKP on later through a dated row. Whether a purchase's PPN is cost or creditable is decided once, from the buying store's row on the invoice date, and the faktur receipt follows that same decision (3.7, 4.6); a later disagreement is recorded as a dated decision row, never by changing a saved row (`keputusan_ppn_masukan`, 2.3.46).
- **Every sale is recorded on the store that owns the item.** No routine, payload field or setting lets an item of one store appear on another store's nota. `BARANG_TOKO_LAIN` refuses that. A cart with items of both stores is saved by `simpan_keranjang` as two notas, one per owning store ([rev 3.14] from the first selling day, decision 284; before: from 1 Feb 2027). No path saves a sale without a nota, a number and its ledger rows.
- **Only the owner opens the second store's reports and stock value** (proposal section 3, decided 6 Dec). Cashiers still sell its items, print and reprint its notas, take its tempo payments and close its drawer. The rule is a store setting, `toko.laporan_pemilik_saja` (true for `TOKO2`), and every read is classified in the per-store read matrix (8.1). A `konsultan` membership in a store is granted only by the owner (`ubah_keanggotaan` is role P), and on a `laporan_pemilik_saja` store it still sees no reports.
- **Every typed money figure is limited by role or needs approval** (proposal section 3): nota discount (`batas_diskon_bebas`, and since rev 3.4 `batas_diskon_bebas_persen`), delivery fee (`batas_ongkir_bebas`), cash out (`batas_kas_keluar_bebas`), manual price ([rev 3.16] no longer: a manual price needs no approval, decision 286; the line records `sumber_harga = 'manual'` and the nota its cashier), commission amount (at most the nota total, recorded only).
- **No function is executable by PUBLIC.** Every function's EXECUTE right is granted explicitly (4.1, "Privileges"), and `periksa_aturan()` fails if any function in the schema is executable by PUBLIC. A session setting (GUC) is never a security gate.
- **Nothing that can set a past time exists in production.** The time-shifted entry used by tests and by the practice-copy replay lives in `db/latihan/`, which the production pipeline never applies (1.5, section 9).
- PostgreSQL features: use only features present in both PG 16 (local and tests) and PG 18 (production). No `uuidv7()`. Use `gen_random_uuid()` (core since PG 13). Where PG 16 and PG 18 behave differently (for example a JSON `null` cast to a scalar: an error on 16, SQL NULL on 18), code must not depend on either behaviour, and CI runs the db tests on both (10.2).
- Do not commit, push or open issues or PRs. The orchestrator commits.

---

## 0. Spike status (aligned with `spike-report.md`)

| Question | Status | Consequence in this spec |
|---|---|---|
| Hand-written CHECK / UNIQUE on managed tables | Dropped at every emulator start and reload. A hand-changed FK is reset to CASCADE [Spike: Q1, `logs/snapshot*`, `dc-debug-0[2-4]*`] | All row rules are BEFORE triggers. All uniqueness is `@unique` in schema.gql. There are no partial unique indexes; nullable "single-use" columns with `@unique` take their place. FKs stay CASCADE, and the delete trigger is the backstop |
| Survives a restart or reload | Triggers (row and TRUNCATE), functions, extra tables, extra columns, non-unique indexes (plain and partial) [Spike: Q1] | Hand-written SQL is limited to those kinds of object |
| `schemaValidation` placement | Must sit directly under `schema.datasource.postgresql`. Placed under `cloudSql:`, or set to STRICT, it drops extra tables and columns [Spike: Q1 contrast] | See 1.2 |
| `@default(expr: "request.time" \| "auth.uid")` | Creates no SQL DEFAULT [Spike: Q1] | Routines always supply every column themselves |
| Exact quantities | `Float @col(dataType:"numeric(14,3)")` works for reads. Generated writes go through float64. `String` on a numeric column fails [Spike: Q2] | Quantities are written only by routines, from JSON text. Views return them as text |
| Route A forms | `_executeReturningFirst "SELECT fn(...)"` works with a `String` or an `Any` payload, including a 60-line nota [Spike: Q3 A1, A2] | Route A uses an `Any` payload (7.1) |
| A RAISE in a routine | Reaches the client as `"raise exception"` FAILED_PRECONDITION. The text is only in `debugDetails` [Spike: Q3 A5] | Refusals are returned as data (section 6) |
| Route B: insert, trigger, read-back | Works in one request [Spike: Q4 B1] | Adopted. Difference from the spike: the key is `id`, not `kunci`, and a duplicate becomes a replay row. Its parts are proven (a BEFORE INSERT trigger filling columns, a read-back by `*_expr`); the whole is [Open 12.3 #3], the first local emulator test (10.4), with the spike's `key: kunci` slip as the fallback |
| Same-key duplicate in flight, route A and route B slip | Under READ COMMITTED: one nota, the second answer is `ulangan` [Checked 6 Dec by the engineering review on PG 16.15, runs E1 and E2] | 4.2 |
| Any two concurrent saves in one store under REPEATABLE READ | The waiting call fails with 40001 at the counter upsert, not logged [Checked 6 Dec by the engineering review, runs E3 and E4] | Route C sets READ COMMITTED; devices resend on 40001; the level SQL Connect uses is [Open 12.3 #4] |
| Repeated object-level `@unique` | The 3.4.29 prelude declares `directive @unique(...) repeatable on FIELD_DEFINITION \| OBJECT` [Checked 6 Dec: `emu/prelude_schema_directives.txt` line 687] | Four `@unique` on `nota` are allowed; `dc:bangun` keeps it as a regression check |
| Admin SDK and `@auth` | With `impersonate`, the operation's `@auth` applies, so a NO_ACCESS operation always refuses; without it, the Admin SDK runs with admin rights and ignores `@auth` [Checked 6 Dec: prelude NO_ACCESS text; `deepdive/research_security_reads.txt` line 75] | Jalur S calls its NO_ACCESS operations as admin, without impersonation (7.4) |
| `_executeReturningFirst` statement kind | The prelude documents `SQL_Mutation` as DML only; the emulator and the offline build accepted a `SELECT fn(...)` without warning [Spike: Q3; Checked 6 Dec: `emu/prelude_sql.txt` lines 38–39] | Route A keeps the proven SELECT form; the trial deploys it and the spike's A3 DML form side by side [Open 12.3 #2] |
| Function privileges | PostgreSQL grants EXECUTE on every new function to PUBLIC; a trigger fires without EXECUTE on its function; `REVOKE … FROM PUBLIC` plus `ALTER DEFAULT PRIVILEGES` closes it [Checked 6 Dec: `rev-cek/a.sql`]. The Firebase CLI grants the writer role EXECUTE on all functions [research_write_path line 45] | `0980_hak.sql` (4.1 "Privileges") |
| Seed rows and the guard trigger | A BEFORE INSERT trigger fires before `ON CONFLICT DO NOTHING`, so a seed insert without `pos.rutin` fails even when the row exists [Checked 6 Dec: `rev-cek/a.sql`] | `0900_isi_awal.sql` sets `pos.rutin` (1.5) |
| `statement_timeout` and `lock_timeout` | `WHEN OTHERS` does not catch a statement timeout (57014); a `lock_timeout` on an advisory lock raises 55P03, which is caught [Checked 6 Dec] | `_proses_aksi` sets `lock_timeout` (4.2) |
| JSON `null` cast to a scalar | PG 16: error `cannot cast jsonb null to type bigint` [Checked 6 Dec]; PG 18 returns SQL NULL (release notes) | Payload readers test `jsonb_typeof` first and never cast directly (4.3) |
| Store-scoped reads | `@check` on the membership row aborts the query for a non-member [Spike: Q5 pattern 1] | Used by every read (section 8) |
| `@check` inside a mutation | Runs after the routine and rolls the routine back [Spike: Q3 A13] | No `@check` step in action operations |
| 30 concurrent saves on PG16 | Distinct, gap-free numbers; no lost stock; no deadlocks when locks are taken in a fixed order [Spike: Q6] | Lock order in 4.3 |
| Error log survives a refusal | Yes, through the inner block, on both routes [Spike: Q7] | 4.2 `_proses_aksi` |
| WIB date | `(t AT TIME ZONE 'Asia/Jakarta')::date` is correct. The session TimeZone is UTC [Spike: Q8] | `tanggal_wib()`; never `current_date` |
| Generated list queries | Add `LIMIT 100` on their own [Spike: Q2 side finding] | Every list sets `limit` explicitly |
| `@view(sql:)` | Not run | [Open 12.3 #6]: first local emulator test (10.4); fallbacks in 8.3 |
| Isolation level on Cloud SQL through SQL Connect | Unknown. The emulator uses READ COMMITTED [Spike: Q6] | [Open 12.3 #4]: read in the trial; the design is safe under both levels (4.2) |
| Production reconcile, Preview native SQL, Functions, live updates | Not testable locally | Trial on Google (section 11) |


### 0.1 Revision 3: what is built when (proposal section 8, decided 6 Dec) [rev 3]

All tables of every module are designed in this spec now (section 2: 46 tables). They are built in this order. "Built" means built and tested on the developer's machine until the trial; the trial on the real Google service is **Mon 21 to Wed 23 Dec** (practice app aim Mon 21 Dec evening).

| By | Built | Spec sections |
|---|---|---|
| Sun 13 Dec | Tables and rules (all 46, with guards and `_cek_` triggers), sign-in and PIN, Pengaturan, Barang with import, Pelanggan with import | 2, 3.1–3.6, 4.1–4.4, 7.4 |
| Sun 20 Dec, first | **Cashier core:** the sign-in screen with Lupa sandi (7.1) [rev 3.5], Kasir with the item search (8.5) [rev 3.2], `simpan_nota`, the printed nota, Riwayat, Kas harian with cash in and out, tempo payment with kwitansi, held notas, error list, "Tidak ada koneksi"; then Koreksi, Batalkan, the approvals at the counter and from the phone, the print list, and the options that need an approval | 4.5 rows "by Sun 20 Dec", 5, 6, 8.5 |
| Sun 20 Dec, then | **Supplier and Pembelian:** suppliers and their import, purchases with PPN and the freight split, the faktur receipt, purchase reversal, supplier debt and payments, the settlement of sales below zero. If the fortnight runs late, this slips first, not the core | 3.7, 4.6–4.8, 8.4 (no reports yet) |
| Fri 18 Dec | Deploy pipeline and `terapkan-sql` tested against the emulator | 1.5, 11.1 |
| Mon 21 – Wed 23 Dec | Trial on Google (practice project) | 11.1, 12.3 |
| Sat 26 Dec | The rest of the cashier core: `sesuaikan_stok`, `simpan_nota_kertas`, `muat_saldo_awal` and its tool; a full rehearsal load into the practice copy | 4.5 rows "by Sat 26 Dec", 11.2 |
| Sun 27 Dec | **Stok opname with count links, and the six reports** | 4.9, 7.6, 8.4 |
| Mon 28 – Wed 30 Dec | Dress rehearsal on production; the count links proven on one shelf: as a stock count on the practice copy, and as an opening count on **production on Mon 28 Dec before the first rehearsal nota**, loaded as the rehearsal stock (11.1, 11.2 step 1a). By Wed 30 Dec: the CV's PKP start date, or "not yet", is a go-live input (3.1, 12.3 #22) | 11.1, 11.2 |
| Thu 31 Dec – Sun 3 Jan | Opening count (paper sheets, or count links if the owner chooses on Wed 30 Dec), load on Fri 1 Jan, first selling day Sun 3 Jan | 11.2 |
| about Sun 10 Jan | `catat_coretax` | 4.5 |
| about Sun 17 Jan (Phase 2) | Retur penjualan, Retur ke supplier, Deposit pelanggan | hooks named in 2.3.31, 4.6, 12.2 |
| Feb (Phase 3) | Coretax faktur export, PPh 21 komisi sheet, PPN recap, month lock (`_cek_masa_terbuka`), monthly archive, the Biaya screen (`simpan_kategori_biaya`, `tandai_kategori_biaya`) | 4.10, 12.2 |

**Cut list, in this order, if a week runs late** (proposal 8): (1) the reports beyond the daily closing (8.4 views stay in the schema; the screens wait); (2) the one-time count links (7.6, `buat_tautan_hitung` … `kirim_hitung`; the paper count sheets and the Excel load remain, and `sesuaikan_stok` for a single item); (3) Pembelian and Supplier (goods received sell below zero with a provisional cost, 4.3, and are settled when the purchase is entered, 4.7); (4) hold nota; (5) selling from phones and tablets. Whatever is cut follows in early January. Nothing on this list changes a table: every table is created by Sun 13 Dec, so a cut module is switched on later by deploying its routines only (`_jalankan_badan` answers `AKSI_BELUM_TERSEDIA` until then).

**Not in Phase 1, with the hooks already in this spec:** Retur penjualan (Phase 2: its own tables, reversing movements with `membalik_mutasi_id` into the original layers, `mutasi_stok.jenis 'retur_jual'` reserved); Retur ke supplier (Phase 2: `retur_supplier` on `baris_pembelian`, `mutasi_stok.jenis 'retur_beli'` and `alokasi_utang_supplier.sumber 'retur'` reserved, fixture 5 in 3.7); Deposit pelanggan (Phase 2, waits for consultant Q17: `mutasi_uang.jenis 'deposit'` reserved); the tax paperwork (Phase 3: `faktur_masukan.ppn` is the figure the PPN recap credits; `_cek_masa_terbuka(toko, tanggal)` is called by every dated write and is a no-op until the month lock exists; `kategori_mutasi_uang` is the Biaya screen's table).

---

## 1. Repository layout

### 1.1 Tree

```
/                                   repo root (POS-INDO-HPL)
├─ package.json                     npm workspaces; root scripts (1.4)
├─ package-lock.json                committed
├─ .nvmrc                           24
├─ tsconfig.base.json               TS 6.0, strict, module/moduleResolution "nodenext", target ES2023
├─ vitest.config.ts                 test.projects: hitung, cari, db, fungsi, emu
├─ firebase.json                    (1.3)
├─ .firebaserc                      aliases: latihan (practice copy), produksi (production); project IDs filled at job 1
├─ dataconnect/
│  ├─ dataconnect.yaml              (1.2)
│  ├─ schema/schema.gql             all @table and @view types (section 2, 8.3)
│  └─ connector/
│     ├─ connector.yaml             connectorId: kasir
│     ├─ aksi.gql                   AksiLangsung (route A), AjukanAksi (route B), JawabanAksi
│     ├─ baca.gql                   read queries (section 8)
│     └─ server.gql                 NO_ACCESS operations for the server function (jalur S; PIN phase)
├─ db/
│  ├─ migrations/                   numbered, re-runnable .sql, applied everywhere (1.5)
│  ├─ latihan/                      practice-copy and test-only .sql (the time-shifted entry); NEVER applied to production (1.5, section 9)
│  ├─ skema/skema.sql               DDL produced by SQL Connect from schema.gql (pg_dump --schema-only); regenerated by `npm run db:skema`
│  └─ tests/                        Vitest + pg against local PG16; CI also PG18 (section 10)
├─ packages/
│  ├─ hitung/                       pure money and tax arithmetic, BigInt inside (3.6)
│  │  ├─ src/{bagi.ts,pajak.ts,nota.ts,pembelian.ts,komisi.ts,pph.ts,index.ts}
│  │  └─ test/{fikstur.test.ts,menyeluruh.test.ts,nota-acak.test.ts}
│  ├─ cari/                         [rev 3.2] the cashier's item search: normalising, matching, ranking, recents and favourites; pure, no DOM (8.5)
│  │  ├─ src/{normalisasi.ts,jarak.ts,sinonim.ts,indeks.ts,riwayat.ts,qty.ts,index.ts}
│  │  └─ test/{normalisasi,jarak,cocok,riwayat,emas,emas-toko,acak,kinerja,murni}.test.ts, katalog-sintetis.ts, katalog-toko.ts (10.5)
│  └─ kontrak/                      [Builder decision] shared between web, functions and tests (1.6)
│     └─ src/{aksi.ts,kode.ts,muatan.ts,jawaban.ts,uuid.ts,cetak.ts,index.ts}
├─ functions/                       Cloud Functions (Node 24): route C and the count-link function; PIN, user admin and approvals with the PIN phase (by Sun 13 Dec)
│  ├─ package.json
│  ├─ src/{index.ts,aksi-pos.ts,db.ts,tautan-hitung.ts,tautan-buat.ts}   tautan-hitung.ts: the public count-link function; tautan-buat.ts: the signed-in owner's link maker (7.6) [rev 3]
│  └─ test/{aksi-pos.test.ts,tautan-hitung.test.ts}
├─ web/                             with the screens, from the cashier core (React 19.3, Vite 8.4, Tailwind 4.3, vite-plugin-pwa 2.0, React Router 8.5)
├─ tests/emu/                       end-to-end tests against the emulators (10.4)
├─ .github/workflows/              [rev 3.8] rilis.yml (the release pipeline, 1.5, 11.1), uji.yml (the tests, 10.2), periksa.yml (the read-only health check)
└─ tools/
   ├─ pg-lokal.mjs                  local PG16: mulai | henti | status | pastikan | psql
   ├─ emu.mjs                       emulator against local PG: mulai | henti | uji | skema | bangun
   ├─ terapkan-sql.mjs              migration applier (1.5)
   ├─ periksa.mjs                   runs periksa_aturan(<lingkungan>) and prints the JSON
   ├─ muat-saldo-awal.mjs           opening-load tool: reads the count and the item file's Harga modal [rev 3.4], the owner's Piutang awal sheet [rev 3.3], checks, --coba dry run, calls muat_saldo_awal (4.5, 11.2)
   ├─ pengguna.mjs                  owner's user tool (Admin SDK): creates Auth accounts with the pos_anggota claim (7.1)
   ├─ kosongkan-produksi.mjs        empties production before the first real nota; deleted after 3 Jan (11.2)
   ├─ rilis.mjs                     [rev 3.8] the release pipeline's steps, one per workflow step (1.5 "The pipeline as built")
   ├─ lib/{koneksi.mjs,migrasi.mjs} shared by the tools and by db/tests; [rev 3.8] lib/rilis.mjs: the pipeline's names, setup SQL and smoke checks
   ├─ uji/                          [rev 3.8] the tools' tests (node:test, `npm run uji:alat`) and the emulator rehearsal of the release order (`npm run uji:rilis-emu`)
   └─ uji-coba/                     trial kit (section 11; for the trial Mon 21 – Wed 23 Dec)
```

`web/` is created with the cashier-core screens. Until then the root `workspaces` lists only `packages/*` and `functions`.

### 1.2 `dataconnect/dataconnect.yaml`

```yaml
specVersion: "v1"
serviceId: "pos"
location: "asia-southeast2"
schema:
  source: "./schema"
  datasource:
    postgresql:
      database: "posdb"
      cloudSql:
        instanceId: "pos-instance"
      schemaValidation: "COMPATIBLE"
connectorDirs: ["./connector"]
```

`connector/connector.yaml`:
```yaml
connectorId: "kasir"
```
No generated SDK in Phase 1 until web/ exists. When web/ is added, add `generate: javascriptSdk:` pointing into web/. [rev 3.2] SQL Connect sends realtime updates only to SDKs generated with `clientCache` [Checked: Context7, firebase.google.com/docs/sql-connect/realtime "you must enable client-side caching for all of your generated SDKs"]; the web SDK caches in memory only [Checked: Context7, sql-connect/web-sdk]. So `generate.javascriptSdk.clientCache: {maxAge: "0"}` is set when web/ is added (with `maxAge` 0 the SDK still always asks the server), and the live print list (12.3 #11) and the catalogue trial (12.3 #26) depend on it.

[Builder decision] Use the names `pos` / `posdb` / `pos-instance` in both projects, so the role names `firebaseowner_posdb_public` and `firebasewriter_posdb_public` are the same in both. Reason: the tools and tests can then hard-code them.

### 1.3 `firebase.json`

```json
{
  "dataconnect": { "source": "dataconnect" },
  "functions": [{ "source": "functions", "codebase": "pos", "runtime": "nodejs24" }],
  "emulators": {
    "dataconnect": { "host": "127.0.0.1", "port": 9399 },
    "auth":        { "host": "127.0.0.1", "port": 9099 },
    "functions":   { "host": "127.0.0.1", "port": 5001 },
    "hub":         { "host": "127.0.0.1", "port": 4400 },
    "logging":     { "host": "127.0.0.1", "port": 4500 },
    "ui": { "enabled": false },
    "singleProjectMode": true
  }
}
```
The emulator project id is always `demo-pos`.

[rev 3.8] The spec was silent on how the cashier app reaches the devices. `firebase.json` also holds a `hosting` block: `public: "web/dist"`, every path rewritten to `/index.html` (the app's own routes, the count-link page `/hitung` of 7.6), `no-cache` on `index.html`, `sw.js` and the manifest, a year's cache on the hashed `/assets/**`, and `nosniff`, `Referrer-Policy: no-referrer` and `X-Frame-Options: DENY` on every answer; and the functions entry gets an `ignore` list (firebase-tools' defaults, among them `*.local`, which keeps the emulator's `functions/.secret.local` out of every upload, plus `src`, `test` and the configs). The emulators ignore both. [Builder decision] Reason: the practice app of Mon 21 Dec needs an address, and the deploy account already holds `firebasehosting.admin` (job 2 B8) for it.

### 1.4 Root `package.json`

```json
{
  "name": "pos-indo-hpl",
  "private": true,
  "type": "module",
  "workspaces": ["packages/*", "functions"],
  "engines": { "node": ">=22.23.5" },
  "scripts": {
    "test": "npm run test:hitung && npm run test:cari && npm run test:db && npm run test:emu",
    "test:hitung": "vitest run --project hitung",
    "test:cari": "vitest run --project cari",
    "test:db": "node tools/pg-lokal.mjs pastikan && vitest run --project db --project fungsi",
    "test:emu": "node tools/emu.mjs uji",
    "pg:mulai": "node tools/pg-lokal.mjs mulai",
    "pg:henti": "node tools/pg-lokal.mjs henti",
    "emu:mulai": "node tools/emu.mjs mulai",
    "emu:henti": "node tools/emu.mjs henti",
    "db:terapkan": "node tools/terapkan-sql.mjs",
    "db:skema": "node tools/emu.mjs skema",
    "dc:bangun": "node tools/emu.mjs bangun",
    "periksa": "node tools/periksa.mjs",
    "tipe": "tsc -b"
  },
  "devDependencies": {
    "typescript": "~6.0.0",
    "vitest": "~5.1.0",
    "firebase-tools": "15.38.1",
    "firebase": "12.19.0",
    "firebase-admin": "14.5.1",
    "pg": "^8.23.1",
    "@types/pg": "^8",
    "@types/node": "^24",
    "@google-cloud/cloud-sql-connector": "^1"
  }
}
```
- [rev 3.8] Scripts added: `uji:alat` (the tools' tests, `node --test` on `tools/uji/*.test.mjs`, local PG or `POS_PG_URL`), `uji:rilis-emu` (the release order rehearsed against the emulators, 1.5) and `rilis` (`node tools/rilis.mjs`).
- `packages/kontrak` depends on `zod` `^4.0.0`. `packages/cari` [rev 3.2] has no dependencies.
- `functions` depends on `firebase-functions` 7.4.0, `firebase-admin` 14.5.1, `pg` `^8.23.1`, `@google-cloud/cloud-sql-connector`, `zod` `^4.0.0` and `@pos/kontrak`. Its `engines.node` is `"24"`.
- `read-excel-file` and `write-excel-file` arrive with web/. The import routines take already-parsed rows (4.5).
- **Node:** CI and Functions run Node 24. Every tool and test must also run on Node 22.23.5. So: no APIs that are new in Node 24, ESM only, and `node:` imports.

### 1.5 Local PostgreSQL, emulator, migrations

**`tools/pg-lokal.mjs`**
- Uses PG 16 binaries from `PG_BIN` (default `/usr/lib/postgresql/16/bin`).
- Data directory `POS_PGDATA` (default `/var/lib/postgresql/16/pos-lokal`). [Spike: setup] The `postgres` OS user cannot reach the scratchpad or the repo. When the tool runs as root it uses `runuser -u postgres --`.
- Server options: `-p 54329 -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c timezone=UTC -c max_connections=100`.
- `pastikan` starts the server if needed, then creates the databases `posdb` (for the emulator) and `pos_templat` (the test template) if they are missing.
- The connection string is `postgresql://postgres@127.0.0.1:54329/<db>?sslmode=disable` (trust auth on 127.0.0.1 only).

**`tools/emu.mjs`**
- `mulai`:
  1. Sets `FIREBASE_DATACONNECT_POSTGRESQL_STRING` to `posdb`.
  2. Spawns `firebase emulators:start --only dataconnect,auth,functions --project demo-pos`.
  3. Waits for "All emulators ready" (90 s at most).
  4. Runs `terapkan-sql` against `posdb`.
  5. Runs `periksa_aturan()`, and fails if `ok` is false.

  The emulator reconciles the schema on every start and reload, so step 4 is not optional.
- `henti`: SIGINT, then waits up to 30 s.
- `uji`: `mulai`, then `vitest run --project emu`, then `henti` (always, even after a failure).
- `skema`:
  1. Creates a fresh database `pos_skema` and starts the dataconnect emulator on it.
  2. Waits until it is ready, then stops it.
  3. Writes `pg_dump --schema-only --no-owner --no-privileges pos_skema` to `db/skema/skema.sql`, after removing the `SET`/comment noise lines.
  4. Drops `pos_skema`.
- `bangun`: runs the toolkit's offline compiler, `dataconnect-emulator-* build --config_dir=dataconnect` [Spike: Q3 build check], and fails on any warning other than the known INSECURE warnings, which are listed in the tool.

**`tools/terapkan-sql.mjs`** (the migration applier, shared code in `tools/lib/migrasi.mjs`)
- Arguments:
  - `--url <pg url>` (default `POS_PG_URL`, else local `posdb`).
  - `--cloud`: connects with `@google-cloud/cloud-sql-connector`, `authType: 'IAM'`, instance `POS_SQL_INSTANCE` (`<project>:asia-southeast2:pos-instance`), user = the pipeline's IAM database user.
  - `--peran <role>`: runs `SET ROLE <role>` first. The cloud projects use `firebaseowner_posdb_public`; tests use the local NOSUPERUSER role of the same name (10.2).
  - `--lingkungan lokal|latihan|produksi` (required with `--cloud`; default `lokal`). `lokal` and `latihan` also apply `db/latihan/`; `produksi` never does, and the tool refuses `--lingkungan produksi` together with any `db/latihan` path.
- Steps, all in **one transaction**:
  1. `SET LOCAL lock_timeout = '5s'` and `SELECT pg_advisory_xact_lock(7100, 1)`. A lock wait longer than 5 s aborts the run instead of queueing every sale behind it [Checked 6 Dec: `lock_timeout` applies to advisory locks].
  2. `CREATE TABLE IF NOT EXISTS _migrasi_sql (nama text PRIMARY KEY, sha256 text NOT NULL, diterapkan_pada timestamptz NOT NULL, kali integer NOT NULL)`.
  3. For **every** file in `db/migrations/` in name order, then (not on `produksi`) every file in `db/latihan/`: run its whole text as one simple query, then upsert its `_migrasi_sql` row (new sha256, `now()`, `kali + 1`).
  4. `SELECT periksa_aturan('<lingkungan>')`. If `ok` is false, ROLLBACK and exit 1, printing `hilang`.
  5. COMMIT.
- On production the tool runs only outside store hours (before 07:00 or after closing WIB); the workflow refuses a manual run between 07:00 and 18:00 WIB unless `--darurat` is given. Reason: re-creating triggers takes table locks until COMMIT.
  - [rev 3.8] The spec did not say what "after closing" is, nor what happens when a release crosses 07:00. The tool refuses `--lingkungan produksi` from 07:00 to 17:59 WIB on **every** run, `--cloud` or not, unless `--darurat`. The workflow's production job starts only before 06:00 or from 18:00 WIB (`rilis.mjs cek-jam`; a release takes up to an hour, longer on the first run, which creates the instance), and step 4 always runs with `--darurat`: it repairs what step 3's reconcile may have removed, and refusing it would leave production broken in store hours (decision 194). [Builder decision] `POS_WAKTU_UJI` (an ISO instant) replaces the clock for this check in the tools' tests only; it moves no database time.
  - [rev 3.8] Test hook [Builder decision]: with `POS_SQL_PALSU_URL` set to a `127.0.0.1` server, `--cloud` connects there instead, logged in as a local role named like the IAM user, so the tests drive the `--cloud` path (instance and user names, `--peran`) without Google. Any other host is refused.
- Every file is re-applied on every run. The file rules that make that safe:
  - `CREATE OR REPLACE FUNCTION`.
  - `DROP TRIGGER IF EXISTS x ON t; CREATE TRIGGER x …`.
  - `CREATE INDEX IF NOT EXISTS`. An index whose definition changes gets a new name (and `DROP INDEX IF EXISTS <old name>`), because `IF NOT EXISTS` would silently keep the old definition. `periksa_aturan` compares `pg_get_indexdef()` of every hand-written index with the expected text.
  - `CREATE TABLE IF NOT EXISTS`, only for the tables that are not in schema.gql.
  - `INSERT … ON CONFLICT DO NOTHING` for seed rows, between `SELECT set_config('pos.rutin', 'isi_awal', true)` and `SELECT set_config('pos.rutin', '', true)`. The guard trigger fires before the conflict check, so without the setting the seed fails on every run [Checked 6 Dec].
  - A function whose signature, **return type or any parameter name** changes gets `DROP FUNCTION IF EXISTS <old signature>;` in the same file, before the new definition (`CREATE OR REPLACE` cannot change those).
  - Hand-written SQL never runs `DROP TABLE`, never adds a CHECK or UNIQUE constraint to a managed table, and never changes a managed FK.
  - Privileges are (re)set by `0980_hak.sql`, which runs after every function file, so a function created or replaced in this run is never left executable by PUBLIC or by the writer role beyond the allowlist (4.1).
- File names: `NNNN_nama.sql`, four digits, in steps of 10:

| File | Contents |
|---|---|
| `0010_dasar.sql` | `tanggal_wib`, `bagi_bulat`, `pesan_kode`, `_tolak`, `_kode_dari_sqlstate`, payload readers `_m_*`, `_nama_kunci` [rev 3] |
| `0020_tabel_tangan.sql` | `rahasia_pengguna` (CREATE TABLE IF NOT EXISTS) |
| `0030_penjaga.sql` | `_penjaga()`, `_tanpa_truncate()`, and attaching both to all 46 tables (2.3) |
| `0040_cek.sql` | the `_cek_<tabel>()` row-rule functions and their `<tabel>_cek` triggers (section 2; rev 3.1 adds `_cek_keputusan_ppn_masukan`) |
| `0050_indeks.sql` | hand-written non-unique indexes (2.4) |
| `0100_hitung.sql` | `pecah_ppn`, `bagi_proporsional`, `hitung_nota` (3.6), `hitung_pembelian` (3.7) [rev 3] |
| `0200_bantuan.sql` | `_peran_boleh`, `_cek_pemanggil`, `_kunci_toko`, `_nomor_nota_berikut`, `_pengaturan_pajak_berlaku`, `_harga_berlaku`, `_saldo_tempo`, `_ambil_stok_fifo`, `_audit`, `_catat_galat`; rev 3: the 4.7 layer and settlement helpers, `_sisa_utang`, `_stok_pada`, `_cek_tautan`, `_cek_masa_terbuka`, `_baris_hitung_berlaku`, `_balik_pembelian`, `_simpan_satu_pembelian`; rev 3.1: `_nilai_fifo_pratinjau`, `_status_opname`, `_kredit_ppn_efektif` |
| `0300_amplop.sql` | `_proses_aksi`, `jalankan_aksi`, `jalankan_aksi_server`, `jalankan_aksi_pipa`, the `permintaan_aksi` trigger, the public per-action functions |
| `0400_aksi_nota.sql` | `_aksi_simpan_nota` (later: koreksi, batalkan, kertas, tahan, keranjang) |
| `0410_aksi_kas.sql` | `_aksi_buka_sesi_kas` (later: tutup, kas, setor, tempo) |
| `0420_aksi_master.sql` | master-data actions |
| `0430_aksi_stok.sql` | `sesuaikan_stok`, `muat_saldo_awal` |
| `0440_aksi_persetujuan_cetak.sql` | approvals and printing |
| `0450_aksi_pembelian.sql` [rev 3] | supplier, purchase, faktur, freight, cash link, supplier payment actions (4.6, 4.8); rev 3.1: `putuskan_ppn_masukan` |
| `0455_aksi_cek_faktur.sql` [rev 3.48] | `_selisih_faktur`, `_aksi_cek_faktur_masukan`: the faktur check (4.6, decisions 332-335) |
| `0460_aksi_opname.sql` [rev 3] | count and count-link actions (4.9) |
| `0470_aksi_biaya.sql` [rev 3] | `simpan_kategori_biaya`, `tandai_kategori_biaya` (4.10; Phase 3) |
| `0900_isi_awal.sql` | the built-in customer Umum (inside `pos.rutin = 'isi_awal'`) |
| `0980_hak.sql` | REVOKE and GRANT of every function's EXECUTE right (4.1 "Privileges"); runs after all function files |
| `0990_periksa.sql` | `periksa_aturan(p_lingkungan text)` |
| `db/latihan/9000_waktu_uji.sql` | `_jalankan_aksi_pada` (time-shifted entry, jalur T) and its grant to the owner role only. Applied on `lokal` and `latihan`, never on `produksi` |

**Production order** (pipeline, section 11):
1. `firebase dataconnect:sql:migrate --project produksi` (never `--force`).
2. `terapkan-sql --cloud --lingkungan produksi --peran firebaseowner_posdb_public`.
3. `firebase deploy --only dataconnect,functions --project produksi`.
4. `terapkan-sql` again, which restores anything the deploy's reconcile removed, re-applies the privileges (the CLI may grant the writer role EXECUTE on all functions again), and runs `periksa_aturan('produksi')`.
5. Smoke test.

[rev 3.8] **The pipeline as built** (`.github/workflows/rilis.yml`, one `node tools/rilis.mjs <step>` per workflow step; the owner's guide is `docs/release-guide.md`). The order above was silent on the first run (no instance exists, and `sql:migrate` needs one), on where the setup step of 7.3 sits, on building the functions and the app, and on what the smoke test checks. Filled in, per project:
- **Trigger and gate** (decision 193). `workflow_dispatch` only; never on push. Input `tujuan`: `latihan` (default) or `latihan-lalu-produksi`. Production runs **in the same run, after the practice project passed its smoke test**, on the same commit. Its gate (GitHub's required reviewers are not available to a private repository on GitHub Free, docs/notes/job2-guide-notes.md): the production project id typed into the run's form, the owner's GitHub account id, first attempt, the default branch (checked before the tests start and again in the production job, before the sign-in), plus Google's own rule on the production pool (job 2 C3). Input `darurat` allows production in store hours; input `rute` (default `B`) is the app's route (7.5). One release at a time (`concurrency`, never cancelled).
- **Tests first**: `uji.yml` (10.2), with no Google access.
- **Sign-in**: workload identity federation as `github-deploy@<project>` (job 2), the same values as `periksa.yml`. No key file and no GitHub secret; the only secret the app has, `PEPPER_PIN`, stays in Secret Manager and is named, never read, by the pipeline.
- **0. `prasyarat`**: reads (changes nothing) that the owner's one-time grants exist: `pos-fungsi` with `cloudsql.client`, `cloudsql.instanceUser`, `firebasedataconnect.dataAdmin`; the build account with `cloudbuild.builds.builder`; each function secret exists and `pos-fungsi` may read it. Stops with the list of what is missing.
- **0. `pastikan-instance`**: if `pos-instance` does not exist, `firebase deploy --only dataconnect` creates it (the first run of each project: firebase-tools creates it with the no-cost trial label where eligible), then waits until it is `RUNNABLE` (40 minutes at most); an instance outside `asia-southeast2` stops the release.
- **1. `migrasi`**: `firebase dataconnect:sql:migrate --project <alias> --non-interactive`. Non-interactive without `--force` refuses a destructive change.
- **1. `siapkan-db`, the setup step of 7.3** (decision 195): creates the IAM database user `pos-fungsi@<project>.iam` when missing (`gcloud sql users create … --type=cloud_iam_service_account`); connects as `github-deploy@<project>.iam`; if that login is not yet a member of the owner role, `firebase dataconnect:sql:grant --role owner`; then, as `cloudsqlsuperuser` (the owner role is its member through firebase-tools' setup, so the deploy login may `SET ROLE` to it [Not checked on Cloud SQL], 12.3 #29), creates `pos_peran_fungsi NOLOGIN` if missing and grants it to `pos-fungsi@<project>.iam` `WITH INHERIT TRUE`; sets the role settings of 8.2 on the login roles; and refuses when `createrole_self_grant` includes `inherit` or the deploy login itself inherits the group (decision 169). It runs before step 2, so `0980_hak.sql` finds the group.
- **2. `terapkan`**: `terapkan-sql --cloud` as above.
- **3. `siapkan-fungsi`, `bangun-web`, `deploy`** (decisions 196, 197): builds `functions/lib`; compiles `@pos/kontrak` to JavaScript into `functions/vendor/kontrak` and points the dependency there (`file:`) in the runner's checkout only, because Cloud Build installs `functions/package.json` from npm, where the workspace package does not exist, and Node strips no types under `node_modules`; writes `functions/.env.<alias>` with `POS_SQL_INSTANCE`, `POS_SQL_USER` (`pos-fungsi@<project>.iam`) and `POS_SQL_DB` (7.3); builds `web/dist` with the project's web app "kasir" config (job 2 A5; the build must name its project and not the other one); then `firebase deploy --only dataconnect,functions,hosting --project <alias> --non-interactive`, never `--force`.
- **4. `terapkan`** again, also when step 3 failed half-way (it runs whenever step 2 succeeded), always with `--darurat`.
- **5. `asap`, the smoke test**: `periksa_aturan('<lingkungan>')` ok; on production no `_jalankan_aksi_pada` and no `db/latihan` row in `_migrasi_sql`; `pos-fungsi@<project>.iam` inherits `pos_peran_fungsi` and may execute `jalankan_aksi`; `aksiPos` and `pinPos` called without a sign-in answer HTTP 401 `UNAUTHENTICATED` (deployed, public to call as a callable must be, running our code); both functions run as `pos-fungsi@<project>.iam.gserviceaccount.com`; the hosting address serves the app, its manifest and a deep link. It writes no row.
- **Tested without Google** (`npm run uji:alat`, `npm run uji:rilis-emu`): `terapkan-sql` as a child process twice on a fresh project-like database, the store-hours rule, the 5 s lock timeout, `latihan` then `produksi` refused; the setup step with non-superuser stand-ins for `cloudsqlsuperuser`, the owner role and the two IAM logins; every step's command lines with fake `gcloud` and `firebase`; the `--cloud` path of steps 2 and 4 and the setup step against local roles named like the cloud ones; the workflow files (triggers, pins, rights, step order, gate, `bash -n`); and the release order against the emulators: reconcile, setup, terapkan, a restart with a hand-written trigger dropped, the smoke test failing, terapkan again, the smoke test passing against the Functions emulator.

### 1.6 `packages/kontrak` [Builder decision]

It holds the action names, the role matrix, the code → message table, the zod payload schemas and the answer types, all in one place. Reason: web, functions and tests must not each keep their own copy.

- `aksi.ts`: `export const AKSI = [...] as const` (the 4.5 list); `PERAN_AKSI: Record<Aksi, Peran[]>`; `JALUR_AKSI: Record<Aksi, Jalur[]>`. A db test compares these with the SQL functions `_peran_boleh()` and `_jalur_boleh()`.
- `kode.ts`: `PESAN_KODE: Record<string, string>`, equal to SQL `pesan_kode()` (Appendix A). A db test compares the two.
- `muatan.ts`: one zod schema per action payload (`MuatanSimpanNota`, …). Field names are exactly those of section 5 and 4.5. zod 4 rules [Checked 6 Dec, Context7 zod v4 source]:
  - ids use `z.preprocess(normalUuid, z.guid())`, never `z.uuid()`: `z.uuid()` enforces RFC 9562 version and variant bits and refuses the seeded Umum id `00000000-0000-0000-0000-000000000001`;
  - records use the two-argument form `z.record(z.string(), z.unknown())`; the one-argument form does not type-check in v4;
  - money is `z.number().int()` within the 4.3 reader bounds; quantities are strings matching the `_m_qty` pattern, never numbers, and above 0 as `_m_qty` requires (so `'0'` is refused by zod too) [rev 3.5]. A unit's `isi` in `simpan_barang` is such a quantity string; `stok_minimum` is a string of digits (whole units) or null; `tebal_mm` and `volume_m3` are measurements, never summed or multiplied by a price, and also take a JSON number (decision 172);
  - an unknown key is accepted whatever its value, as the database ignores it (4.3) [rev 3.5].
- `jawaban.ts`: `Jawaban<TData>`, shaped as in 4.2.
- `uuid.ts`: `normalUuid(s)` returns lower-case with dashes. SQL Connect returns UUIDs as 32 hex characters with no dashes in generated reads; routine answers use dashes. Always compare after `normalUuid`.
- `cetak.ts`: `notaDariBaca(r: HasilNotaById): NotaLengkap` turns the `NotaById` read into the 5.4 shape (UUIDs through `normalUuid`, numerics as strings); `notaUntukCetak(n: NotaLengkap): NotaCetak` is the **only** mapper from a nota to the printed layout, used for the first print (from the `simpan_nota` answer) and for every reprint (from `notaDariBaca`) (5.4). [rev 3.6] The web prints through it (and `kwitansiUntukCetak` for the answer of `terima_pembayaran_tempo`); it keeps no layout of its own. A kwitansi reprinted from a payment read, which has no bill snapshot, is laid out in the same `KwitansiCetak` shape by the web's `kwitansiDariBaca` (decision 181). [rev 3.7] `kwitansiDariBaca(p: PembayaranKwitansiBaca): Kwitansi` now lives in kontrak's `cetak.ts`: it rebuilds the 5.4 kwitansi object of `_kwitansi_json` from the print list's payment read (8.2 `AntrianCetak`), the bill being the tempo part of the nota (or the opening receivable's amount) and the balances the pelunasan rows before this one (by `waktu`, then id); the web, the fake backend and the tests all print a kwitansi through `kwitansiUntukCetak` of that object, and `db/tests/kontrak.test.ts` checks it equals the `terima_pembayaran_tempo` answer for the same payment (decision 185).

---

## 2. Tables (46)

### 2.1 Conventions

**Type mapping** [Spike: Q1]

| schema.gql | PostgreSQL | Use |
|---|---|---|
| `UUID!` key with `@default(expr: "uuidV4()")` | `uuid NOT NULL DEFAULT uuid_generate_v4()` | ids. Routines still supply `gen_random_uuid()` explicitly |
| `String` | `text` | codes, names, coded values |
| `Int` | `integer` | small counts, basis points |
| `Int64` | `bigint` | **all money (whole rupiah)**. Travels as a JSON string in generated reads |
| `Float @col(dataType: "numeric(14,3)")` | `numeric(14,3)` | **quantities**. No `@default` on these columns |
| `Float @col(dataType: "numeric(12,5)")` | `numeric(12,5)` | volume per base unit, m3 |
| `Float @col(dataType: "numeric(6,2)")` | `numeric(6,2)` | thickness in mm |
| `Float @col(dataType: "numeric(22,8)")` | `numeric(22,8)` | freight-split weights only (`baris_pembagian_ongkir.bobot`, 2.3.35) [rev 3.1] |
| `Boolean` | `boolean` | |
| `Date` | `date` | business dates (WIB) |
| `Timestamp` | `timestamptz` | instants |
| `Any` | `jsonb` | payloads, answers, snapshots |
| `x: T!` (a reference) | `x_id uuid NOT NULL` + FK `ON DELETE CASCADE` + index `"<table>_xId_idx"` | required reference |
| `x: T` | `x_id uuid NULL` + FK `ON DELETE SET NULL` + index | optional reference |

**Rules for every table**
1. Every type sets `@table(name: "<snake_name>")` so the table names are pinned.
2. **Coded values** are lower-case snake text, checked by the table's `_cek_` trigger. There are no PG enums and no custom types. [Builder decision] Reason: the reconcile behaviour for enums and composite types is unknown.
3. **Routines supply every column on INSERT**, including ids (`gen_random_uuid()`) and timestamps (`ctx.waktu`). They never rely on a column default [Spike: Q1].
4. **Actor columns** (`dibuat_oleh`, `kasir_uid`, `diubah_oleh`, …) are plain `text` uids, not references. [Builder decision] Reason: this avoids a CASCADE path from `pengguna` to every ledger and saves an index per table. Routines check that the uid exists. Users are deactivated, never deleted.
5. **Self-references** (`nota.mengganti_nota_id`, `kejadian_nota.nota_akhir`, `mutasi_stok.membalik_mutasi_id`, `permintaan_persetujuan.permintaan_id`) are plain `UUID` columns, checked by trigger. [Builder decision] Reason: this avoids odd generated relation fields and SET NULL actions on append-only rows.
6. **Money** is `Int64`, whole rupiah. Ranges are checked as `0 ≤ x ≤ 9 000 000 000 000` unless a column says otherwise (signed columns say so).
7. **Quantities** are `numeric(14,3)`. [rev 3.4] Whether a quantity may be fractional is decided **per item**, by `barang.qty_pecahan_boleh` (2.3.7; the owner's meter items are sold in tenths, 0,5 or 2,7 m). **The quantity rule**, applied in this order wherever a quantity of an item is entered (a sale line, 5.3 step 8; a purchase line, 4.6 step 9; a count row, 4.9; `sesuaikan_stok`; an opening-load stock row, 4.5), to the quantity `q` in the unit it was entered in and that unit's `isi`:
   1. `NOT barang.qty_pecahan_boleh` and (`q <> trunc(q)` or `q * isi <> trunc(q * isi)`) → `QTY_HARUS_BULAT {baris}` [rev 3.4 review: the base quantity too, so a selling unit with a non-whole `isi` (a "setengah lembar" unit, `isi` 0.5) cannot sell half a sheet of an item whose switch is off; decision 151];
   2. `q * 10 <> trunc(q * 10)` (more than one decimal of the unit entered) → `QTY_PECAHAN_TIDAK_VALID {baris}`;
   3. `qty_dasar := q * isi` must equal `round(qty_dasar, 3)` → else `QTY_TIDAK_VALID` (as before).

   `toko.qty_pecahan_boleh` is retired [Builder decision, 12.2 #141]: no routine reads it and the schema drops it (2.3.1). The calculation functions take any quantity with up to 3 decimals and compute a fractional line exactly (3.6; fixed cases in 10.1). Stock and the count totals keep 3 decimals; `stok_minimum` stays a whole number (2.3.7, template Barang J). [rev 3.4 review, decision 152] The opening load (`muat_saldo_awal`, 4.5) applies the same three checks to each stock row but reports a refused quantity as `BARIS_TIDAK_VALID` with the row numbers in `rincian`, like its other row checks; the actions that take one line at a time return the three codes above.
8. **Row rules** live in `_cek_<tabel>()`, a BEFORE INSERT OR UPDATE trigger named `<tabel>_cek`. A failure raises `SQLSTATE 'PT422'` with the message `ATURAN:<tabel>:<rule>`. Routines validate first, so a PT422 inside a routine is a bug, reported as `ATURAN_DILANGGAR`.
9. **Cascade FK note.**
   - Every required reference is `ON DELETE CASCADE`, and the reconcile resets any hand change [Spike: Q1]. So deletion is never used.
   - Toko, pengguna, keanggotaan, barang, satuan jual and pelanggan are **deactivated** (`aktif = false`).
   - The `<tabel>_penjaga` trigger refuses **every DELETE on every table**, including deletes cascaded from a parent. PostgreSQL fires the child's row triggers for RI cascades [Spike: Q1 "a cascaded DELETE FROM toko is also refused"].
   - `<tabel>_tanpa_truncate` refuses TRUNCATE, including `TRUNCATE … CASCADE`.

### 2.2 Write policy per table

`_penjaga(kebijakan text [, kolom_boleh text])` is attached to every table as `<tabel>_penjaga` (BEFORE INSERT OR UPDATE OR DELETE, FOR EACH ROW). `_tanpa_truncate()` is attached as `<tabel>_tanpa_truncate` (BEFORE TRUNCATE, FOR EACH STATEMENT).

| Policy | Tables | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `tambah` (append-only) | pengaturan_pajak, harga, piutang_awal, nota, baris_nota, pembayaran, kejadian_nota, mutasi_stok, mutasi_uang, permintaan_persetujuan, log_audit, daftar_galat, batch_saldo_awal; rev 3: pembelian, baris_pembelian, faktur_masukan, pembagian_ongkir, baris_pembagian_ongkir, penyelesaian_stok, pembayaran_supplier, alokasi_utang_supplier, stok_opname, kejadian_opname, baris_hitung, hasil_opname, kategori_mutasi_uang; rev 3.1: keputusan_ppn_masukan (27 in all); [rev 3.48] cek_faktur_masukan | only inside a routine (`pos.rutin` set) | refused `HANYA_TAMBAH` | refused |
| `bebas_tambah` | permintaan_aksi | allowed (route B inserts through SQL Connect) | refused | refused |
| `ubah` + column list | toko, pengguna, keanggotaan_toko, rahasia_pengguna, penghitung_nota, barang, barang_toqoo, satuan_jual, pelanggan, syarat_pelanggan_toko, lapisan_stok, sesi_kas, nota_ditahan, antrian_cetak; rev 3: supplier, syarat_supplier_toko, tautan_hitung, kategori_biaya (18 in all) | only inside a routine | only inside a routine, and only the listed columns, else `KOLOM_TIDAK_BOLEH_DIUBAH` | refused |

`pos.rutin` is a transaction-local setting. `_proses_aksi` sets it to the action name and clears it at the end (4.2).
- It **is not a security boundary**: SQL that sets it by hand could write rows. It stops accidental direct writes, for example a generated `_insert` operation.
- The append-only rule (UPDATE and DELETE refused) does not depend on it, and holds for every role, the app's writer role included.

### 2.3 Tables

Each block is the exact schema.gql text. The comment on each field gives the PG column, type and rule. "Mutable" lists the columns `_penjaga` allows to change.

#### 2.3.1 `toko` — mutable (settings)
```graphql
type Toko @table(name: "toko") {
  id: UUID! @default(expr: "uuidV4()")       # id uuid PK
  kode: String! @unique(indexName: "toko_kode_uidx")   # kode text; ^[A-Z0-9]{2,10}$; immutable. Import labels: "CV" -> 'CV', "Toko kedua" -> 'TOKO2'
  nama: String!                              # nama text 1..100
  namaNota: String!                          # nama_nota 1..100 (printed)
  npwp: String                               # npwp; ^[0-9]{16}$ when set
  alamat: String                             # alamat <=250 (required to print; job 8)
  telepon: String                            # telepon <=40
  rekeningBank: String                       # rekening_bank <=200 (printed text)
  merekCetak: String                         # [rev 3.13] merek_cetak <=30, one line: the brand printed large above the store name on the nota and kwitansi; NULL = none (decision 283)
  pesanNota: String                          # [rev 3.13] pesan_nota <=300, at most 5 lines: printed centred at the foot of the nota; NULL = none (decision 283)
  awalanNota: String! @unique(indexName: "toko_awalan_nota_uidx")  # awalan_nota ^[A-Z0-9]{2,5}$; may change only while the store has no nota
  mulaiJual: Date!                           # mulai_jual: first WIB date a nota may be saved (CV 2027-01-01; store 2 the same as the CV [rev 3.14, decision 284; was 2027-02-01])
  modalAwalDefault: Int64!                   # modal_awal_default 0..100000000 (300000)
  batasPersetujuanSenior: Int64!             # batas_persetujuan_senior (3000000)
  batasKasKeluarBebas: Int64!                # batas_kas_keluar_bebas (500000)
  batasDiskonBebas: Int64!                   # batas_diskon_bebas (0): a nota discount up to this many rupiah needs no approval
  batasDiskonBebasPersen: Int!               # batas_diskon_bebas_persen 0..100 (10): ... nor one up to this percentage of the goods subtotal [rev 3.4; owner-pending, 12.5 #11]
  batasOngkirBebas: Int64!                   # batas_ongkir_bebas 0..100000000 (500000): a typed delivery fee above it needs approval
  ongkirCepat: Int64!                        # ongkir_cepat 0..100000000 (30000): the delivery fee the Kasir's one-tap button fills in; 0 = no button [rev 3.4; owner-pending, 12.5 #12]
  stokMinus: String!                         # stok_minus 'peringatan'|'blokir' ('peringatan')
  salinanCetak: Int!                         # salinan_cetak 1..5 (1) [rev 3.18]
  kunciLayarMenit: Int!                      # kunci_layar_menit 1..60 (5)
  bayarCampurBoleh: Boolean!                 # bayar_campur_boleh (default false; [rev 3.17] the owner may switch it on: tunai + transfer, decision 287)
  transferAktif: Boolean!                    # transfer_aktif (true): payment method Transfer offered in this store
  tempoAktif: Boolean!                       # tempo_aktif (true): payment method Tempo offered in this store
  laporanPemilikSaja: Boolean!               # laporan_pemilik_saja: only pemilik opens this store's reports and stock value (CV false, TOKO2 true)
  pembelianOlehSenior: Boolean!              # pembelian_oleh_senior (false): 9B-24 "if you name the senior cashier, they enter and you approve" (4.6 Roles, 8.1 class pembelian) [rev 3.1]
  adminPenuh: Boolean! @default(value: false) # admin_penuh (false): an admin member does this store's purchases, faktur and expenses; off = payroll only (decision 329; 4.6 Roles, 8.1 classes pembelian and pajak) [rev 3.47]
  aktif: Boolean!
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
- Mutable: `nama, nama_nota, npwp, alamat, telepon, rekening_bank, awalan_nota, mulai_jual, modal_awal_default, batas_persetujuan_senior, batas_kas_keluar_bebas, batas_diskon_bebas, batas_diskon_bebas_persen, batas_ongkir_bebas, ongkir_cepat, stok_minus, salinan_cetak, kunci_layar_menit, bayar_campur_boleh, transfer_aktif, tempo_aktif, laporan_pemilik_saja, pembelian_oleh_senior, admin_penuh [rev 3.47], aktif, diubah_pada, diubah_oleh`.
- **Payment methods (Pengaturan, proposal 8).** [Builder decision] The Phase 1 payment-method setting is: Tunai always on; Transfer and Tempo switchable per store (`transfer_aktif`, `tempo_aktif`); the transfer account(s) printed on the nota are the free text `rekening_bank`. Reason: the proposal lists "payment methods" under Pengaturan, and the brief's screen 15 names them, but neither asks for methods beyond Tunai, Transfer and Tempo.
- `laporan_pemilik_saja` is set to `true` for `TOKO2` by `pasang_awal`, and changing it is role P only. `pembelian_oleh_senior` is false on both stores until the owner answers 9B-24 otherwise; changing it is role P only [rev 3.1]. [rev 3.47] `admin_penuh` is false on both stores until the owner switches it on in Pengaturan toko (the CV; Toko kedua stays off, decision 329); changing it is role P only (`simpan_toko`).
- `_cek_toko` enforces:
  - the formats above;
  - `awalan_nota` unchanged if any `nota` row exists for the store;
  - `mulai_jual` unchanged if any `nota` exists with `tanggal < NEW.mulai_jual`.
- PKP status is **not** on toko. It lives in `pengaturan_pajak`, which has a start date. [Builder decision] Reason: the proposal makes PPN "a setting with a start date".
- [rev 3.4] `qty_pecahan_boleh` is **no longer a toko column**: fractions are allowed per item (`barang.qty_pecahan_boleh`, 2.1 rule 7, decision 141). `_cek_toko`: `batas_diskon_bebas_persen` 0..100 and `ongkir_cepat` 0..100,000,000.
- [rev 3.4] **Free discount** (5.3 step 10, decision 144): a nota discount needs no approval when `diskon <= batas_diskon_bebas` **or** `diskon * 100 <= batas_diskon_bebas_persen * subtotal` (subtotal = the goods lines' gross, before the delivery fee; integers, no rounding). Both settings are the owner's (role P, `simpan_toko`); 0 in both means every discount needs approval.
- [rev 3.4] **One-tap delivery fee** (decision 145): Kasir shows a button "Ongkir Rp 30.000" (the amount from `ongkir_cepat`, from `SiapaSaya`, 8.2) that fills the delivery-fee field; the cashier can still type another amount. It is a device shortcut only: the database treats the fee like any typed fee (`batas_ongkir_bebas` and approval as before, 5.3 step 10), and no column records whether the button was used.

#### 2.3.2 `pengaturan_pajak` — append-only
```graphql
type PengaturanPajak @table(name: "pengaturan_pajak")
  @unique(indexName: "pengaturan_pajak_toko_berlaku_dibuat_uidx", fields: ["toko", "berlakuMulai", "dibuatPada"]) {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # toko_id
  berlakuMulai: Date!                        # berlaku_mulai; on insert must be >= tanggal_wib(ctx.waktu), except an approved back-dated row (3.1 "Back-dated row") [rev 3.1]
  berlakuSurut: Boolean!                     # berlaku_surut: true on an approved back-dated row (3.1); false otherwise [rev 3.1]
  persetujuanId: UUID                        # the 'pajak_surut' approval of a back-dated row [rev 3.1]
  pkp: Boolean!                              # false = no PPN (store 2 for now; the CV until its PKP date, 3.1) [rev 3]
  tarifPpnBp: Int!                           # tarif_ppn_bp 0..10000 (1200 = 12.00%)
  dppPembilang: Int!                         # dpp_pembilang 1..1000 (11)
  dppPenyebut: Int!                          # dpp_penyebut 1..1000, >= pembilang (12)
  hargaTermasukPpn: Boolean!                 # harga_termasuk_ppn; Phase 1 accepts only true
  aturanPembulatan: String!                  # aturan_pembulatan 'urutan_coretax'|'urutan_brief' (default 'urutan_coretax')
  dasarPpnFaktur: String!                    # dasar_ppn_faktur 'per_baris'|'total' (default 'per_baris')
  dasarPpnEceran: String!                    # dasar_ppn_eceran 'per_baris'|'total' (default 'total')
  koreksiBulanLaluKurangiPpn: Boolean!       # koreksi_bulan_lalu_kurangi_ppn (false)
  komisiDasarPersen: Int!                    # komisi_dasar_persen 0..100 (50)
  komisiTarifBp: Int!                        # komisi_tarif_bp 0..10000 (500)
  komisiKodeObjek: String                    # komisi_kode_objek <=20
  kodeTransaksiDefault: String!              # kode_transaksi_default ^[0-9]{2}$ ('04')
  ppnOngkirDikreditkan: Boolean!             # ppn_ongkir_dikreditkan: may PPN on a freight bill be credited (false until consultant Q14) [rev 3]
  catatan: String
  dibuatPada: Timestamp!
  dibuatOleh: String!
}
```
The effective row for (toko, date): the row with the largest `berlaku_mulai <= date`; on a tie, the latest `dibuat_pada`. See `_pengaturan_pajak_berlaku` (4.3). [rev 3] The same rule decides purchases: `pkp` on the invoice date says whether the buying store may credit input PPN (3.7), so a store becoming PKP is one new row, read by sales and purchases alike.

#### 2.3.3 `pengguna` — mutable
```graphql
type Pengguna @table(name: "pengguna", key: "uid") {
  uid: String!                               # uid text PK (Firebase Auth uid), 1..128
  nama: String!                              # nama 1..60 (shown on nota as kasir)
  aktif: Boolean!
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
}
```
- Mutable: `nama, aktif, diubah_pada`.
- No e-mail column. E-mail stays in Firebase Auth only. [Builder decision] Reason: the proposal keeps staff e-mail out of the Indonesian database.

#### 2.3.4 `keanggotaan_toko` — mutable
```graphql
type KeanggotaanToko @table(name: "keanggotaan_toko", key: ["pengguna", "toko"]) {
  pengguna: Pengguna!                        # pengguna_uid text  (PK part)
  toko: Toko!                                # toko_id uuid       (PK part)
  peran: String!                             # 'pemilik'|'kasir_senior'|'kasir'|'konsultan'|'admin' [rev 3.47] (decision 328)
  aktif: Boolean!
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
Mutable: `peran, aktif, diubah_pada, diubah_oleh`.

#### 2.3.5 `rahasia_pengguna` — hand-written table, NOT in schema.gql, mutable

It is not in schema.gql, so no generated operation can ever read it. Only `server.gql` NO_ACCESS native operations touch it (PIN phase). The spike shows extra tables survive the reconcile [Spike: Q1].

```sql
CREATE TABLE IF NOT EXISTS rahasia_pengguna (
  pengguna_uid    text PRIMARY KEY,               -- no FK (checked by routines)
  pin_hash        text NULL,                      -- scrypt over HMAC-SHA256(pepper, PIN); see below
  salah_berturut  integer NOT NULL DEFAULT 0 CHECK (salah_berturut >= 0),
  terkunci_sampai timestamptz NULL,
  diubah_pada     timestamptz NOT NULL
);
```
- Mutable: `pin_hash, salah_berturut, terkunci_sampai, diubah_pada`.
- A CHECK constraint is allowed here, because the table is not managed.
- **PIN hash.** `pin_hash = 'v1$' || base64url(salt) || '$' || base64url(scrypt(HMAC-SHA256(pepper, PIN), salt, N=2^15, r=8, p=1))` (a 16-byte salt and a 32-byte output: 22 and 43 characters), all computed in the server function (`functions/src/pin.ts`). [rev 3.5] The salt is not random: it is the first 16 bytes of `HMAC-SHA256(pepper, 'garam|' || kunci || '|' || uid)`, where `kunci` is the device's random request key of that `simpan_pin` call and `uid` the user whose PIN is set (decision 160). Reason: a resend of the same request (same key, same PIN) then gives the same hash, so the envelope replays it (`ulangan`) instead of answering `KUNCI_SUDAH_DIPAKAI`; the key is new for every setting, so the salt is still unique per setting, and without the pepper it cannot be predicted. The pepper is a 32-byte secret in Secret Manager, readable only by the PIN function's service account, and never stored in the database or the repository. Reason: a 6-digit PIN has only 10^6 values, so a bare scrypt hash that leaks through a SQL Connect log could be brute-forced; without the pepper it cannot (proposal 3: a PIN "must not travel through SQL Connect, where it could end up in a log").
- **The counters count approval tries asked by this user**, not tries on this user's PIN: `salah_berturut` and `terkunci_sampai` on row U lock U's own requests after 5 wrong tries for 15 minutes (proposal 3: "counted against the person at the till who is asking … a cashier cannot lock your PIN by guessing"). The per-device lock-screen counter is designed in the PIN phase (12.3 #13). [rev 3.7] Until then the screen lock (`toko.kunci_layar_menit`, proposal 3) opens with the signed-in user's own **password** (a Firebase re-authentication on the device; nothing is counted in the database), and `Keluar` on the lock screen signs out so another cashier can sign in; the cart stays under the lock and no key reaches the screen while it is locked; a reload stays locked. **[rev 3.7]** (decision 192) The lock and the user's last activity are kept in the device's `localStorage` (shared by every tab and window of the app and outliving them, as the signed-in Firebase session does), not in one tab's session storage: a reload, a new tab or reopening the installed app opens locked when the screen was locked or the user's last activity on any tab is older than `kunci_layar_menit`, and every open tab locks and opens together. Only a password typed on this device clears it (the lock's `Buka`, or a sign-in on the sign-in screen); signing out does not. PIN unlock and take-over by PIN wait for the PIN phase (decision 186).
- **Checking a PIN** [rev 3.5] (the PIN function's method `periksa`, then the action `catat_coba_pin`, 4.5 and 7.4; decisions 161–164):
  - The function records every check under a fresh random key of its own; the device's key is ignored. Reason: under the device's key every wrong guess sent with one key has the same payload, so the envelope would replay the first answer (nothing counted, no lock), and an old key would answer while the asker is locked. A resend after a lost answer is therefore counted again, which can only cost the asker a try.
  - The target (`tujuan_uid`) must hold an active `kasir_senior` or `pemilik` membership in the envelope store; otherwise `catat_coba_pin` refuses `BUKAN_ANGGOTA {pengguna_uid}`, nothing is counted, and the function gives no verdict. An approver's PIN is tried only at that store's till; there is no cross-store PIN oracle.
  - Order in the function: the per-uid throttle (below); the asker's own row (`AmbilHashPin`): while its `terkunci_sampai` is more than 5 s ahead of the function's clock, no scrypt runs and `catat_coba_pin` is called with `berhasil false`; otherwise the target's hash is read and compared in constant time (a user without a PIN never matches, and the try still counts; the same scrypt work is done either way); then `catat_coba_pin`. The routine, on the database clock, stays the authority on the lock.
  - `catat_coba_pin` locks the asker's `rahasia_pengguna` row `FOR UPDATE` (creating it with `pin_hash` NULL if absent). While the asker is locked (`terkunci_sampai > ctx.waktu`) nothing is counted and the answer is **ok** with `data {terkunci: true, terkunci_sampai, salah_berturut}`: the locked state is not a refusal, because the try happened and the row must commit. Otherwise a wrong try adds 1, and the 5th wrong try in a row sets `terkunci_sampai = ctx.waktu + 15 minutes` and starts the count again at 0. A right try resets the count **only when every wrong try of the current run was on that same target**; the run's order is the order in which the tries were serialized under the asker's row lock (not the transactions' start times). So a PIN the asker knows (their own, or one seen over a shoulder) cannot clear wrong guesses at another approver's PIN, while an approver who mistyped and then typed it right clears the count as before. How it is built: each counted try writes one `log_audit` row (a try made while the asker is locked writes none and takes no `urut`; `tabel 'rahasia_pengguna'`, `toko_id` NULL as for every global row, `sesudah {berhasil, tujuan_uid, toko_id, salah_berturut, terkunci_sampai, urut, tujuan_run}`), where `urut` is a per-asker number and `tujuan_run` the open run's one target (`'*'` once the run mixed targets, null when no run is open), both written under the asker's row lock. The next try reads the row with the highest `urut`, so the run follows the order the lock serialized the tries in, and no clock is read.
  - A verdict (`data.cocok`) is returned only on a fresh `ok` answer (`ulangan false`) that is not `terkunci`, and only when the function did not find the asker locked; every other answer is returned without `cocok`. The device words the locked state itself: "Terlalu banyak salah PIN. Coba lagi dalam 15 menit." (Appendix A, device-only texts). There is no `PIN_TERKUNCI` code.
  - **Throttle**, per function instance and in memory: more than 10 calls of one uid (either method) within 60 s are refused `HttpsError('resource-exhausted', 'SIBUK')` for 5 minutes, before any server operation (each check costs a scrypt of about 32 MiB). The PIN function `pinPos` runs with 512 MiB, `cpu` 1, `concurrency` 4 and `maxInstances` 2.
- **Setting a PIN** [rev 3.5] (method `atur`, then the action `simpan_pin`; decision 165): [rev 3.23] (decision 294) the function first requires a sign-in or re-authentication at most 5 minutes old (`auth_time`), else `failed-precondition` `SANDI_DULU`. without `pengguna_uid` the caller sets their own PIN. Another user's PIN only by a `pemilik` of the envelope store (else `UBAH_KHUSUS_PEMILIK {kolom: 'pengguna_uid'}`), for a target who is an active member of the envelope store, and only when the caller is `pemilik` of **every** store where the target holds an active membership, of any role (else `BUKAN_ANGGOTA {pengguna_uid}`, naming no other store). Reason: a PIN is global and works in every store where its owner approves, so a pemilik of one store must not set the PIN of someone who approves in the other. The payload is never kept (`permintaan_aksi.muatan` holds only its stub, `_aksi_rahasia`, and a replay compares stubs); the audit row (`toko_id` NULL, the envelope store inside `sesudah`) says only that the PIN changed and who changed it. The counters are not touched: they count tries asked by a user.

#### 2.3.6 `penghitung_nota` — mutable (counter)
```graphql
type PenghitungNota @table(name: "penghitung_nota", key: ["toko", "tanggal"]) {
  toko: Toko!                                # toko_id (PK part)
  tanggal: Date!                             # WIB business date (PK part)
  nomorTerakhir: Int!                        # nomor_terakhir >= 1
  diubahPada: Timestamp!
}
```
- Mutable: `nomor_terakhir, diubah_pada`.
- `_cek_penghitung_nota`: on INSERT, `nomor_terakhir = 1`; on UPDATE, `NEW.nomor_terakhir = OLD.nomor_terakhir + 1`.

#### 2.3.7 `barang` — mutable (template sheet Barang, columns A, B, D–K, M, N [rev 3.19], O [rev 3.28])
```graphql
type Barang @table(name: "barang") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # toko_id: owning store, set once (template E)
  kode: String!                              # kode ^\S{1,20}$ (template A); immutable
  kodeKunci: String! @unique(indexName: "barang_kode_kunci_uidx")  # kode_kunci = lower(kode); global, case-insensitive uniqueness
  nama: String!                              # nama 1..100 (template B)
  kategori: String!                          # kategori 1..40 (template D)
  merek: String                              # merek 1..40 or NULL: the item's brand, free text like kategori (template N) [rev 3.19]
  satuanDasar: String!                       # satuan_dasar 1..20 (template F); may change only while the item has no mutasi_stok
  tebalMm: Float @col(dataType: "numeric(6,2)")      # tebal_mm 0..200 (template G)
  ukuranLembar: String                       # ukuran_lembar <=40 (template H)
  volumeM3: Float @col(dataType: "numeric(12,5)")    # volume_m3 >0 and <10, 5 decimals (template I)
  stokMinimum: Float @col(dataType: "numeric(14,3)") # stok_minimum >=0, whole (template J); NULL = no warning
  supplierUtama: Supplier                    # supplier_utama_id: template K matched by _nama_kunci to supplier.nama_kunci (4.6) [rev 3]
  supplierUtamaTertunda: String              # supplier_utama_tertunda <=100: the typed K name while no supplier matches; NULL once linked [rev 3]
  kodeBarangDjp: String                      # kode_barang_djp <=20 (job 12)
  qtyPecahanBoleh: Boolean!                  # qty_pecahan_boleh (template M; empty on insert: true when satuan_dasar is 'meter', else false; empty on a re-run keeps it): quantities of this item may have one decimal of the unit entered (2.1 rule 7) [rev 3.4]
  aktif: Boolean!
  dibuatPada: Timestamp!
  dibuatOleh: String!
  diubahPada: Timestamp!
  diubahOleh: String!
  kembaran: Barang @unique(indexName: "barang_kembaran_uidx")  # kembaran_id: the twin, the item of the OTHER store that sells the same goods once this item's stock is gone; NULL = none; one item is the twin of at most one item (template O) [rev 3.28]
}
```
- Mutable: `nama, kategori, merek, satuan_dasar, tebal_mm, ukuran_lembar, volume_m3, stok_minimum, supplier_utama_id, supplier_utama_tertunda, kode_barang_djp, qty_pecahan_boleh, aktif, diubah_pada, diubah_oleh, kembaran_id` [rev 3.19: `merek`; rev 3.28: `kembaran_id`].
- [rev 3.28] `kembaran_id` (decision 300): the item's **twin**, the item of the other store that is the same physical goods and takes over selling when this item's stock is gone. The link is on the item whose stock goes first: the Toko kedua old-stock item (code with `-P`) names its CV item, for example `HPL-001-P` → `HPL-001`. Rules (`_cek_barang`, refused first by the actions with `KEMBARAN_TIDAK_VALID`): (a) the twin is not the item itself (`ATURAN:barang:kembaran_diri`); (b) it belongs to another store (`kembaran_toko`); (c) it has the same `satuan_dasar` and the same `qty_pecahan_boleh` (`kembaran_satuan`), and this holds from both sides while linked, so neither item of a pair may change either column until the link is removed; (d) no chain or cycle: the twin names no twin of its own and no item names the linking item (`kembaran_berantai`). An item is the twin of at most one item (`barang_kembaran_uidx`; NULLs are not compared). Set by `simpan_barang` (`kembaran_kode`) and by `impor_barang` (template column O, the twin's code; empty or absent keeps the link), both through `_cari_kembaran`, by a caller who is an active `pemilik` of both stores (4.5). The link is part of the item row: setting or removing it writes the item's audit row and `diubah_pada`, so `KatalogKasirSejak` brings the item again (8.5.2); `VKatalog` carries it as `kembaran_id` (8.3). In this revision the link is stored, checked and read only; nothing sells by it yet. The selling guard (a CV sale of a twin while the old stock lasts) and the fill rule (a unit larger than the old stock left) come in a later revision. [rev 3.31] (decision 303) The selling rule now exists: the item named as a twin is not sold while the item naming it still has sellable stock (`_cek_kembaran_jual`, 5.2; `KEMBARAN_MASIH_ADA`); a request that takes the old stock to zero and the rest from the twin passes. The till's automatic split into two lines is phase K3.
- [rev 3.19] `merek` (decision 289): the item's brand, optional free text handled like `kategori` (trimmed, at most 40 characters, no list or foreign key); NULL = none. `_cek_barang`: NULL or 1..40 (`ATURAN:barang:merek`). Set by `simpan_barang` (absent keeps it; null or blank clears it) and by `impor_barang` (template column N; empty or absent keeps it). It is in `VKatalog` (8.3) and `LembarHitung` (8.2).
- [rev 3.4] `qty_pecahan_boleh` (decision 141): set by `impor_barang` (template column M, Ya/Tidak; empty on the first import: true when `satuan_dasar` is `meter` (without case), else false; empty on a re-run keeps the stored value) and by `simpan_barang`. [rev 3.4 review, decision 156] The template says the same (an empty cell decides only on the first load; to change a loaded item, type Ya or Tidak), Cek is yellow for a meter item left empty, and the import report warns, without refusing, for each meter item whose M is empty and whose stored value is false (`PECAHAN_KOSONG_TETAP`, one entry per item in the answer's `peringatan` list, 4.2). Turning it off does not touch past rows; later fractional entries of the item are refused `QTY_HARUS_BULAT`. It is in `VKatalog` (8.3), so Kasir knows before sending.
- [rev 3] Template K is free text, so the owner may fill items before suppliers (templates notes, sheet Barang K): an unmatched name is kept in `supplier_utama_tertunda`, listed in the import report, and linked when the supplier import runs or a supplier of that name is saved (`simpan_supplier` step 5). `_cek_barang`: at most one of the two is set. The main supplier is a hint for the Pembelian screen only; it never limits who an item may be bought from.
- `kode` and `kode_kunci` are unique across **both** stores, as the template requires.
- Template column C (Toqoo IDs) goes to `barang_toqoo`. Template column L (Catatan) is not imported. [rev 3.4] No cost is stored on `barang`: the item file's Harga modal (Satuan & Harga column G) is read only by the opening load (4.5) and becomes the cost of the opening stock layer. [rev 3.19] The Barang screen shows the owner the latest layer cost read from the layers (`BiayaTerakhirBarang`, 8.2; decision 289); no item action writes or accepts a cost.

#### 2.3.8 `barang_toqoo` — mutable (template Barang column C) [Builder decision: the 28th table]

Reason: the templates propose a mapping "Kode Toqoo → Barang, many to one" (rev 3.3: Piutang awal no longer uses Toqoo keys, 2.3.13). [rev 3.4] Its only use now is the item's **old Toqoo name** (`nama_toqoo`): the cashier's search looks in it (8.5), and Toqoo's sales export, which has no SKU ID, is matched to items by that name for the practice replay (11.3) and the count-day sales (4.9). The opening load no longer reads Toqoo (no Toqoo stock, no Toqoo Harga Modal, 4.5); the Toqoo ID itself is only the key that fetches the name from Toqoo's stock report.
```graphql
type BarangToqoo @table(name: "barang_toqoo", key: "kodeKunci") {
  kodeKunci: String!                         # kode_kunci = lower(trim(kode_toqoo)) PK
  kodeToqoo: String!                         # kode_toqoo as typed, 1..100
  namaToqoo: String                          # nama_toqoo <=100: the item's name in Toqoo, from Toqoo's Laporan Stok Aktual (ID/Kode SKU → Nama SKU, job 4) [rev 3.4]; NULL until loaded [rev 3.2]
  barang: Barang!                            # barang_id
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
Mutable: `kode_toqoo, nama_toqoo, barang_id, diubah_pada, diubah_oleh`. An import re-run may move an ID to another item, and the import report shows that.
- [rev 3.2] `nama_toqoo` is the "old Toqoo name" the cashier's search also looks in (8.5.1); it is never printed. Moving an ID to another item (`impor_barang`, `simpan_barang`, 4.5) also sets `diubah_pada` and `diubah_oleh` on **both** items, so the catalogue's change marker carries the move to every device (8.5.2). Setting `nama_toqoo` sets this row's `diubah_pada` and `diubah_oleh`, which the change marker also reads (8.3).

#### 2.3.9 `satuan_jual` — mutable (template Satuan & Harga, columns A–C)
```graphql
type SatuanJual @table(name: "satuan_jual")
  @unique(indexName: "satuan_jual_barang_satuan_uidx", fields: ["barang", "satuan"]) {
  id: UUID! @default(expr: "uuidV4()")
  barang: Barang!                            # barang_id
  toko: Toko!                                # toko_id; must equal barang.toko_id (denormalised for reads)
  satuan: String!                            # satuan 1..20, lower case (list value)
  isi: Float! @col(dataType: "numeric(14,3)")   # isi > 0 base units; = 1 when satuan = barang.satuan_dasar
  kodeSatuanDjp: String                      # kode_satuan_djp <=20
  urutan: Int!                               # display order >= 1
  aktif: Boolean!
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
Mutable: `isi, kode_satuan_djp, urutan, aktif, diubah_pada, diubah_oleh`. Saved lines keep their own copy of `isi`.

#### 2.3.10 `harga` — append-only (template Satuan & Harga, columns D–F)
```graphql
type Harga @table(name: "harga")
  @unique(indexName: "harga_satuan_tingkat_dibuat_uidx", fields: ["satuanJual", "tingkat", "dibuatPada"]) {
  id: UUID! @default(expr: "uuidV4()")
  satuanJual: SatuanJual!                    # satuan_jual_id
  barang: Barang!                            # barang_id = satuan_jual.barang_id (checked)
  toko: Toko!                                # toko_id  = barang.toko_id (checked)
  tingkat: String!                           # 'standar'|'tukang'|'langganan'
  harga: Int64                               # price per selling unit, incl. PPN for a PKP store; NULL = this tier withdrawn (never NULL for 'standar')
  sumber: String!                            # 'layar'|'impor'
  batchImpor: String                         # batch_impor label of the import run
  dibuatPada: Timestamp!                     # "when"
  dibuatOleh: String!                        # "who"
}
```
- The current price for a (unit, tier) is the newest row by `dibuat_pada`. A NULL or missing tier price falls back to Standar (4.3 `_harga_berlaku`).
- An import re-run adds a row only where the price changed. An empty template cell adds nothing.

#### 2.3.11 `pelanggan` — mutable (template Pelanggan, columns A–I, R, S)
```graphql
type Pelanggan @table(name: "pelanggan") {
  id: UUID! @default(expr: "uuidV4()")       # Umum = 00000000-0000-0000-0000-000000000001 (seeded)
  kode: String!                              # kode ^\S{1,20}$ (template S, re-run key); immutable; Umum = 'UMUM'
  kodeKunci: String! @unique(indexName: "pelanggan_kode_kunci_uidx")   # lower(kode)
  nama: String!                              # nama 1..100 (A)
  telepon: String                            # telepon <=40 (B)
  alamat: String                             # alamat <=250 (C)
  jenis: String!                             # 'langganan'|'tukang'|'kontraktor'|'internal' (D); 'umum' only on the built-in row
  orangBadan: String!                        # orang_badan 'orang_pribadi'|'badan' (E)
  jenisIdentitas: String                     # jenis_identitas 'npwp'|'nik'|'paspor'|'lainnya' (F)
  nomorIdentitas: String                     # nomor_identitas (G): needs jenis_identitas; ^[0-9]{16}$ for npwp/nik; <=40 otherwise
  jenisNotaBiasa: String!                    # jenis_nota_biasa 'eceran'|'faktur_pajak' (H); faktur_pajak needs a 16-digit npwp/nik AND alamat
  terimaKomisi: Boolean!                     # terima_komisi (I); true needs a 16-digit npwp/nik
  rekeningKomisi: String                     # rekening_komisi (Phase 3)
  statusPtkp: String                         # status_ptkp (Phase 3)
  catatanKasir: String                       # catatan_kasir <=200 (R)
  aktif: Boolean!
  dibuatPada: Timestamp!
  dibuatOleh: String!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
- Mutable: `nama, telepon, alamat, jenis, orang_badan, jenis_identitas, nomor_identitas, jenis_nota_biasa, terima_komisi, rekening_komisi, status_ptkp, catatan_kasir, aktif, diubah_pada, diubah_oleh`.
- [rev 3.4] Customers are typed fresh (templat-pelanggan version 4, or Pelanggan screen); nothing comes from Toqoo's customer list. `nama_toqoo` and `nama_toqoo_kunci` (with the index `pelanggan_nama_toqoo_kunci_uidx`) are dropped: the replay sells to Umum (11.3, decision 138), so no Toqoo customer name is needed anywhere.
- `_cek_pelanggan` refuses any UPDATE of the Umum row and any INSERT with `jenis = 'umum'`, except the seed: an INSERT with `id = '00000000-0000-0000-0000-000000000001'`, `kode = 'UMUM'` and `pos.rutin = 'isi_awal'`.
- Template columns J–Q go to `syarat_pelanggan_toko`.
- Who may change which field is enforced in the routine, not by the trigger: any selling role may create a customer, and only `pemilik` may set `terima_komisi` (4.5 `simpan_pelanggan`).

#### 2.3.12 `syarat_pelanggan_toko` — mutable (template Pelanggan J–M for CV, N–Q for store 2)
```graphql
type SyaratPelangganToko @table(name: "syarat_pelanggan_toko", key: ["pelanggan", "toko"]) {
  pelanggan: Pelanggan!                      # pelanggan_id (PK part); never Umum
  toko: Toko!                                # toko_id (PK part)
  tingkatHarga: String!                      # tingkat_harga 'standar'|'tukang'|'langganan'
  tempoBoleh: Boolean!                       # tempo_boleh
  limitTempo: Int64                          # limit_tempo >= 0; NULL = no tempo
  lamaTempoHari: Int                         # lama_tempo_hari 1..365; NULL = no tempo
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
- Mutable: `tingkat_harga, tempo_boleh, limit_tempo, lama_tempo_hari, diubah_pada, diubah_oleh`.
- Tempo is usable without approval only when `tempo_boleh AND limit_tempo IS NOT NULL AND lama_tempo_hari IS NOT NULL`.
- A customer with no row in a store gets Standar and no tempo there.
- A registered customer without usable terms is treated as having a tempo limit of 0: tempo for one nota is then possible only with a `tempo_lewat` approval, and is due the same day (5.3 step 13). This keeps the 9A-5 workaround ("Tempo with two payments", for a rare split payment) open to every registered customer without changing any terms.

#### 2.3.13 `piutang_awal` — append-only
```graphql
type PiutangAwal @table(name: "piutang_awal")
  @unique(indexName: "piutang_awal_toko_nomor_asal_uidx", fields: ["toko", "nomorAsal"]) {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  pelanggan: Pelanggan!                      # never Umum
  nomorAsal: String!                         # nomor_asal 1..40: the owner's reference (paper nota number, notebook page) or AWAL-<kode>-<n> made by the load tool [rev 3.3]
  tanggalAsal: Date!                         # the customer's own sale date, kept as given (may be approximate) [rev 3.3]
  jatuhTempo: Date!                          # >= tanggal_asal
  jumlah: Int64!                             # amount still owed at load, > 0
  batchSaldoAwal: BatchSaldoAwal!            # batch_saldo_awal_id
  catatan: String                            # <=250 [rev 3.3]: sheet column I (<=200); on rows not checked with the customer prefixed 'Belum dicek dengan pelanggan saat dimuat; '
  dibuatPada: Timestamp!
  dibuatOleh: String!
}
```
- The open balance is `jumlah − Σ pembayaran.jumlah WHERE piutang_awal_id = id AND jenis = 'pelunasan'`.
- No PPN. Rows cannot be corrected or cancelled.
- [rev 3.3] **Source: the owner's own list**, sheet Piutang awal of templat-pelanggan (templates notes), one row per unpaid nota where the owner knows the notas, otherwise one row per customer with the total owed and the oldest date; rows are keyed by Kode pelanggan. Toqoo's Laporan Piutang is no input (owner, 7 Dec: Toqoo recorded sales only) and, from rev 3.4, is not compared with the list either. [rev 3.4] **The list is optional**: an empty sheet (or no file) loads no rows; the tool reports `Piutang awal: tidak ada` and the reconciliation is 0 against 0 (4.5, 11.2).
- [rev 3.3] **A later batch is allowed.** A debt the owner remembers after go-live is loaded as a new `batch_saldo_awal` of `jenis 'piutang_awal'` with a new `nomor_batch`, at any time, also after the store's notas exist: owner only (`muat_saldo_awal` is role P, jalur T through the owner-only `jalankan_aksi_pipa`, from the pipeline's manual job), logged like every action (`permintaan_aksi`, `log_audit`) plus its batch row, with the customer's original date in `tanggal_asal` (before the store's `mulai_jual`, like every row: next point). It is **never a 2027 sale**: a Piutang awal row is not a nota, so it is outside Laporan penjualan, PPN, bonus and the tax files, and its payments are `pelunasan_piutang_awal` (2.3.22). A later batch is read from a copy of the owner's file whose sheet Piutang awal holds **only the new rows** (the rows already loaded deleted), so that copy's "Total Sisa" line for the store is that batch's total; the batch is reconciled against it and signed on its own `DaftarPiutangAwal` (8.2, 11.2) [rev 3.3 review]. From its load on it counts in the customer's limit and overdue checks like the first batch, and its rows are marked "dimuat kemudian" in the receivables report when the store already had a nota at its load (8.3, 8.4). Nothing in the rules before rev 3.3 forbade such a batch (`BATCH_SUDAH_DIMUAT` refuses only the same `(toko, jenis, nomor_batch)`; `SESI_SUDAH_PERNAH_ADA` concerns `modal_awal` only); three places read as if Piutang awal were loaded once, and are now explicit: `nomor_asal` stays unique per store across batches (the routine refuses a number already loaded, compared trimmed and without case; the tool continues the `AWAL-<kode>-<n>` numbers), each batch is reconciled and signed on its own (`DaftarPiutangAwal`, 8.2; 11.2), and proposal 8's "the 2026 notas … are not loaded again" means the same notas are never loaded twice, which the tool checks (4.5 "Opening load": in a later batch, every row of a customer who already has Piutang awal in that store stops the run until the owner confirms it as a separate debt).
- [rev 3.3 review] **Dates.** Every row's `tanggal_asal` is before the store's `mulai_jual` (production: the CV's rows before 2027-01-01, store 2's before the same date [rev 3.14, decision 284; was 2027-02-01]) and ≤ the batch `tanggal`, which is ≤ `ctx.tanggal`. `muat_saldo_awal` refuses any other row (`BARIS_TIDAK_VALID`, 4.5), in the first batch and in every later one, so a credit sale on or after the store's selling start can only be a nota, never Piutang awal (decision 134). The practice copy is the one exception, and it is in the tool, not in the routine: its single store sells from 2026-11-30 for the replay (11.3), so when the owner's list is loaded there (`--lingkungan latihan` only) the tool moves every `tanggal_asal` on or after that day to 2026-11-29 and lists the rows it moved; production has no such option.

#### 2.3.14 `nota` — append-only
```graphql
type Nota @table(name: "nota")
  @unique(indexName: "nota_toko_nomor_uidx", fields: ["toko", "nomor"])
  @unique(indexName: "nota_toko_kunci_uidx", fields: ["toko", "kunciPerangkat"])
  @unique(indexName: "nota_toko_tanggal_urut_uidx", fields: ["toko", "tanggal", "nomorUrut"])
  @unique(indexName: "nota_toko_keranjang_uidx", fields: ["toko", "keranjangId"]) {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # owning store of every line
  nomor: String!                             # 'INV-270102-014'; replacement '<old>-K', '<old>-K2'; paper = paper number
  nomorUrut: Int                             # nomor_urut: counter value; NULL for asal 'pengganti' and 'kertas'
  asal: String!                              # 'kasir'|'pengganti'|'kertas'
  tanggal: Date!                             # WIB business date = tanggal_wib(ctx.waktu); for 'kertas' the paper date
  waktu: Timestamp!                          # instant of saving (ctx.waktu)
  tanggalDimasukkan: Date                    # tanggal_dimasukkan: only for 'kertas' = tanggal_wib(ctx.waktu)
  nomorKertas: String                        # nomor_kertas: only for 'kertas'
  kasirUid: String!                          # kasir_uid = ctx.uid
  kasirNama: String!                         # kasir_nama snapshot of pengguna.nama at saving (printed)
  sesiKas: SesiKas                           # sesi_kas_id: the session that took the cash (NULL if no tunai)
  pelanggan: Pelanggan!                      # pelanggan_id (Umum for walk-in)
  jenisNota: String!                         # jenis_nota 'eceran'|'faktur_pajak'
  kodeTransaksi: String!                     # kode_transaksi ^[0-9]{2}$ (from pengaturan, default '04')
  tingkatHarga: String!                      # tingkat_harga requested for the nota
  jatuhTempo: Date                           # jatuh_tempo: only when a tempo payment exists = tanggal + lama_tempo_hari
  subtotal: Int64!                           # sum of goods-line bruto
  diskon: Int64!                             # nota discount >= 0
  diskonPersetujuanId: UUID                  # diskon_persetujuan_id (approval phase)
  ongkir: Int64!                             # delivery fee >= 0
  total: Int64!                              # = subtotal - diskon + ongkir, > 0
  hargaJual: Int64!                          # harga_jual  } identity:
  dppNilaiLain: Int64!                       # dpp_nilai_lain } harga_jual + ppn + pembulatan = total
  ppn: Int64!                                # ppn         }
  pembulatan: Int64!                         # pembulatan (signed)
  komisiPenerima: Pelanggan                  # komisi_penerima_id
  komisiJumlah: Int64                        # komisi_jumlah > 0 when komisi_penerima_id is set, else NULL
  menggantiNotaId: UUID @unique(indexName: "nota_mengganti_nota_uidx")  # mengganti_nota_id: the nota this one replaces
  keranjangId: UUID                          # keranjang_id: shared by the two notas of one cart (simpan_keranjang)
  pengaturanPajak: PengaturanPajak!          # pengaturan_pajak_id used (the snapshot of tax settings)
  pkp: Boolean!                              # copied from pengaturan
  aturanPembulatan: String!                  # copied from pengaturan
  tarifPpnBp: Int!                           # copied from pengaturan
  tokoNamaNota: String!                      # toko_nama_nota  } store snapshot
  tokoAlamat: String                         # toko_alamat     }
  tokoNpwp: String                           # toko_npwp       }
  tokoTelepon: String                        # toko_telepon    }
  tokoRekeningBank: String                   # toko_rekening_bank }
  tokoMerek: String                          # [rev 3.13] toko_merek: snapshot of toko.merek_cetak (decision 283)
  tokoPesanNota: String                      # [rev 3.13] toko_pesan_nota: snapshot of toko.pesan_nota (decision 283)
  pembeliNama: String!                       # pembeli_nama    } buyer snapshot
  pembeliAlamat: String                      # pembeli_alamat  }
  pembeliOrangBadan: String!                 # pembeli_orang_badan }
  pembeliJenisIdentitas: String              # pembeli_jenis_identitas }
  pembeliNomorIdentitas: String              # pembeli_nomor_identitas }
  kunciPerangkat: UUID!                      # kunci_perangkat: the device key of the action
  permintaanAksiId: UUID!                    # permintaan_aksi_id (no FK: the request row is written after or around it)
  catatan: String                            # <=200
  dibuatPada: Timestamp!
}
```
- `_cek_nota` enforces:
  - the total and tax identities;
  - `asal` / `nomor_urut` / `nomor_kertas` consistency;
  - that `mengganti_nota_id` exists in the same store;
  - `komisi_*` both set or both NULL;
  - `jenis_nota = 'faktur_pajak'` only when `pkp`.
- The status (aktif / diganti / dibatalkan), the Coretax number and later payments are derived from `kejadian_nota` and `pembayaran`. The nota row never changes.
- Everything printed on a nota is a snapshot column of the nota or of its lines and payments (store name, address, NPWP, phone, bank account; buyer; cashier name; item names, units and codes). A reprint never reads `toko`, `pengguna`, `pelanggan` or `barang` (proposal 5: "an old nota must still reprint … exactly as it was").
- Four object-level `@unique` directives on one type are allowed: the 3.4.29 prelude declares `@unique` `repeatable on FIELD_DEFINITION | OBJECT` [Checked 6 Dec]. `npm run dc:bangun` keeps this as a regression check.

#### 2.3.15 `baris_nota` — append-only
```graphql
type BarisNota @table(name: "baris_nota")
  @unique(indexName: "baris_nota_nota_no_uidx", fields: ["nota", "noBaris"]) {
  id: UUID! @default(expr: "uuidV4()")
  nota: Nota!
  toko: Toko!                                # = nota.toko_id
  noBaris: Int!                              # no_baris 1..n; goods lines first in cart order, ongkir last
  jenisBaris: String!                        # jenis_baris 'barang'|'ongkir'
  barang: Barang                             # barang_id; NULL for ongkir; barang.toko_id must = toko_id
  satuanJual: SatuanJual                     # satuan_jual_id; NULL for ongkir
  kodeBarang: String                         # kode_barang snapshot
  namaBarang: String!                        # nama_barang snapshot ('Ongkos kirim' for ongkir)
  satuan: String                             # satuan snapshot
  isi: Float @col(dataType: "numeric(14,3)") # isi snapshot
  qty: Float! @col(dataType: "numeric(14,3)")        # qty > 0 (1 for ongkir)
  qtyDasar: Float! @col(dataType: "numeric(14,3)")   # qty_dasar = qty * isi (0 for ongkir); must fit 3 decimals
  hargaSatuan: Int64!                        # harga_satuan per selling unit at the time
  sumberHarga: String!                       # sumber_harga 'tingkat'|'standar_pengganti'|'manual'|'ongkir'
  tingkatDipakai: String                     # tingkat_dipakai: tier whose price was used
  hargaPersetujuanId: UUID                   # harga_persetujuan_id (manual price; approval phase)
  bruto: Int64!                              # = bagi_bulat(qty_milli * harga_satuan, 1000)
  diskonBagian: Int64!                       # diskon_bagian >= 0 (0 for ongkir)
  jumlah: Int64!                             # = bruto - diskon_bagian >= 0
  hargaJual: Int64!
  dppNilaiLain: Int64!
  ppn: Int64!
  pembulatan: Int64!                         # harga_jual + ppn + pembulatan = jumlah
  kodeBarangDjp: String                      # snapshot (may be blank)
  kodeSatuanDjp: String                      # snapshot (may be blank)
  dibuatPada: Timestamp!
}
```
- [rev 3.4] `qty` has one decimal on a line of an item with `qty_pecahan_boleh` (2.1 rule 7), e.g. 0.5 m; `bruto`, the discount share and the PPN split of such a line are exact integers like any other (3.2–3.6; fixed cases `meter pecahan …` in 10.1). The nota prints the quantity with a decimal comma (`0,5`, `2,7`).

#### 2.3.16 `pembayaran` — append-only
```graphql
type Pembayaran @table(name: "pembayaran") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  jenis: String!                             # 'pada_nota' (with the nota) | 'pelunasan' (later tempo payment) | 'pengembalian' (refund, Koreksi/Batalkan) | 'pindahan' (money already paid on the old nota, carried to its replacement)
  metode: String!                            # 'tunai'|'transfer'|'tempo'|'pindahan'  ('tempo' only with jenis 'pada_nota'; 'pindahan' iff jenis 'pindahan')
  jumlah: Int64!                             # > 0
  uangDiterima: Int64                        # uang_diterima: tunai only, >= jumlah
  kembalian: Int64                           # = uang_diterima - jumlah (tunai only)
  referensi: String                          # transfer reference <=100
  nota: Nota                                 # nota_id
  notaAsalId: UUID                           # nota_asal_id: jenis 'pindahan' only: the replaced nota the money was paid on (plain UUID, rule 5)
  piutangAwal: PiutangAwal                   # piutang_awal_id (jenis 'pelunasan' only)
  tanggal: Date!                             # WIB date of the event
  waktu: Timestamp!
  sesiKas: SesiKas                           # session that took/paid the cash (tunai)
  kasirUid: String!
  kasirNama: String!                         # kasir_nama snapshot (printed on the kwitansi)
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
`_cek_pembayaran` requires:
- exactly one of `nota_id` / `piutang_awal_id`; for `pada_nota`, `pengembalian` and `pindahan`, `nota_id`;
- `sesi_kas_id` whenever `metode = 'tunai'`;
- for `pindahan`: `metode = 'pindahan'`, `nota_asal_id` set, the nota at `nota_id` has `mengganti_nota_id = nota_asal_id`, and no `sesi_kas_id`, `uang_diterima`, `kembalian` or `referensi`.

A `pindahan` row moves no money: it has no `mutasi_uang` row. Money already received stays where it was received (on the old nota's day, method and drawer); only the difference of a Koreksi moves money today (4.5 "Koreksi and Batalkan").

**Paid amount of a nota** `_dibayar(nota)` = Σ `jumlah` of its rows with jenis `pada_nota` and metode `tunai`/`transfer`, plus `pindahan`, plus `pelunasan`, minus Σ `pengembalian`. **Tempo still owed** = Σ `pada_nota` metode `tempo` − Σ `pelunasan` (as in `_saldo_tempo`).

#### 2.3.17 `kejadian_nota` — append-only
```graphql
type KejadianNota @table(name: "kejadian_nota") {
  id: UUID! @default(expr: "uuidV4()")
  nota: Nota!
  toko: Toko!
  jenis: String!                             # 'diganti'|'dibatalkan'|'coretax'|'tugas_coretax'
  notaAkhir: UUID @unique(indexName: "kejadian_nota_nota_akhir_uidx")  # nota_akhir = nota_id for 'diganti'/'dibatalkan', NULL otherwise: a nota ends at most once
  notaPengganti: Nota                        # nota_pengganti_id (jenis 'diganti')
  tanggal: Date!                             # WIB date the event was made (rule 6)
  waktu: Timestamp!
  alasan: String                             # required for diganti/dibatalkan, <=200
  persetujuanId: UUID                        # persetujuan_id
  coretaxNomor: String                       # coretax_* only for jenis 'coretax'
  coretaxTanggal: Date
  coretaxStatus: String                      # 'coretax': status text <=40; 'tugas_coretax': 'perlu_pengganti'|'perlu_pembatalan'
  dibuatOleh: String!
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
- `coretax` rows are written by `catat_coretax` (4.5): the faktur number, date and status typed from Coretax. A nota may get more than one (a later row supersedes; the newest by `dibuat_pada` is shown).
- `tugas_coretax` rows are written by `koreksi_nota` and `batalkan_nota` when the old nota has a `coretax` row (proposal 6 rule 6: "the app opens a Coretax task (faktur pengganti or pembatalan)"). The task is done when a `coretax` row is added to the replacement (pengganti) or to the old nota with status `dibatalkan` (pembatalan). [rev 3.26] (decision 298) The task kind follows what Coretax needs: `perlu_pengganti` when the nota was replaced by another `faktur_pajak` nota, `perlu_pembatalan` when it was cancelled or replaced by an eceran nota. `catat_coretax` opens the same task itself when it records, with a status other than `dibatalkan`, a nota that has already ended and has no task row yet, so the order of the two calls does not matter. A task is open or done by the rows that exist, never by comparing times. [rev 3.27] (decision 299) A replacement chain is followed to its live end: from the old nota's replacement, each next replacement while the nota reached ended by Koreksi with no `coretax` row of its own. The kind Coretax needs is `perlu_pengganti` when that last nota has a `coretax` row or is an active `faktur_pajak` nota (its record closes the task), and `perlu_pembatalan` of the old nota when the chain ends cancelled or in an eceran nota; the walk stops at an eceran nota, so once a replacement is eceran the old faktur needs a pembatalan whatever happens to that nota later (a faktur it is corrected into is a new faktur with its own record and tasks); a `perlu_pembatalan` task is done while the old nota's newest `coretax` row (by `dibuat_pada`, then id) has status `dibatalkan`, so a later row with another status (the owner correcting a wrongly typed `dibatalkan`) opens it again; `VTugasCoretax` gives the stored and this effective kind, the nota to record, and whether the task is done.

#### 2.3.18 `nota_ditahan` — mutable (status once)
```graphql
type NotaDitahan @table(name: "nota_ditahan") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  kasirUid: String!
  namaTahan: String!                         # nama_tahan label 1..40
  muatan: Any!                               # the cart, as a simpan_nota payload
  status: String!                            # 'ditahan' -> 'dilanjutkan'|'dibuang' (once)
  dibuatPada: Timestamp!
  selesaiPada: Timestamp
  selesaiOleh: String
}
```
Mutable: `status, selesai_pada, selesai_oleh`, and only while `OLD.status = 'ditahan'`. A held cart touches no number, stock or money.

#### 2.3.19 `lapisan_stok` — mutable (`qty_sisa` only)
```graphql
type LapisanStok @table(name: "lapisan_stok") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  barang: Barang!                            # barang.toko_id = toko_id
  tanggalMasuk: Date!
  qtyMasuk: Float! @col(dataType: "numeric(14,3)")   # > 0 (base units)
  qtySisa: Float! @col(dataType: "numeric(14,3)")    # 0 <= qty_sisa <= qty_masuk
  biayaSatuan: Int64!                        # biaya_satuan: cost per base unit, whole rupiah, >= 0 (goods only, 3.7)
  biayaTambahan: Int64!                      # biaya_tambahan >= 0: freight added after the layer was made (Σ ongkir_satuan of its active freight rows); 0 on insert [rev 3]
  sumber: String!                            # 'saldo_awal'|'penyesuaian'|'pembelian'|'opname' [rev 3]; 'retur_jual' reserved (Phase 2)
  batchSaldoAwal: BatchSaldoAwal
  dibuatPada: Timestamp!
}
```
Mutable: `qty_sisa`, `biaya_tambahan` [rev 3]. A sale, a settlement (4.7) or a purchase reversal lowers `qty_sisa`; a cancellation that returns stock to its original layer, or the undoing of a settlement, raises it again, never above `qty_masuk`. `biaya_tambahan` changes only through `simpan_pembagian_ongkir` and `batalkan_pembagian_ongkir`, never below 0. The **effective cost** of a layer is `biaya_satuan + biaya_tambahan` (3.7). A purchase line points to its layer (`baris_pembelian.lapisan_stok_id`, unique), and a count movement to its `hasil_opname`.

#### 2.3.20 `mutasi_stok` — append-only
```graphql
type MutasiStok @table(name: "mutasi_stok") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  barang: Barang!
  lapisanStok: LapisanStok                   # lapisan_stok_id; NULL for an open movement
  tanggal: Date!                             # WIB
  waktu: Timestamp!
  jenis: String!                             # 'penjualan'|'koreksi'|'pembatalan'|'saldo_awal'|'penyesuaian'; rev 3: 'pembelian'|'balik_pembelian'|'opname'|'pindah_lapisan' (rev 3.1, 4.6 `_balik_pembelian`); reserved 'retur_jual'|'retur_beli' (Phase 2)
  qty: Float! @col(dataType: "numeric(14,3)")  # signed base units, <> 0 (sale negative)
  biayaSatuan: Int64!                        # the layer's effective cost at that moment (rev 3), or the provisional cost when terbuka
  nilai: Int64!                              # signed; = sign(qty) * bagi_bulat(|qty|*1000 * biaya_satuan, 1000)
  terbuka: Boolean!                          # true = out below zero, no layer; settled by penyelesaian_stok rows (4.7) [rev 3]
  biayaSementara: Boolean!                   # true when biaya_satuan is provisional
  nota: Nota
  barisNota: BarisNota
  membalikMutasiId: UUID @unique(indexName: "mutasi_stok_membalik_uidx")  # membalik_mutasi_id: the movement this one reverses (once)
  batchSaldoAwal: BatchSaldoAwal
  barisPembelian: BarisPembelian             # 'pembelian', 'balik_pembelian' and 'pindah_lapisan' [rev 3]
  hasilOpname: HasilOpname                   # 'opname' [rev 3]
  persetujuanId: UUID
  alasan: String
  returToqoo: Boolean!                       # retur_toqoo: goods sold through Toqoo before the first selling day, returned (consultant Q12: flagged); 'penyesuaian' only
  dibuatOleh: String!
  permintaanAksiId: UUID
  dibuatPada: Timestamp!
}
```
Identities, checked by tests:
- Stock of an item = `Σ mutasi_stok.qty` (it can be negative).
- `Σ lapisan_stok.qty_sisa` = stock + `Σ _sisa_terbuka` over the open outgoing movements: what was sold below zero and not yet covered (4.7) [rev 3]. (Version 2's "`Σ qty_sisa` = Σ layer movements" held only while nothing was ever settled: a settlement lowers `qty_sisa` without a movement.)
- Stock value = `Σ mutasi_stok.nilai + Σ penyelesaian_stok.nilai_stok` (4.7).

#### 2.3.21 `sesi_kas` — mutable (closing fields once)
```graphql
type SesiKas @table(name: "sesi_kas") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  tanggal: Date!                             # WIB date of opening
  dibukaOleh: String!
  dibukaPada: Timestamp!
  modalAwal: Int64!                          # modal_awal float >= 0
  catatanBuka: String
  tokoTerbuka: UUID @unique(indexName: "sesi_kas_toko_terbuka_uidx")  # toko_terbuka = toko_id while open, NULL after closing: one open drawer per store
  batchSaldoAwal: BatchSaldoAwal             # set when opened by the float load
  ditutupOleh: String
  ditutupPada: Timestamp
  uangSeharusnya: Int64                      # uang_seharusnya at closing
  uangDihitung: Int64                        # uang_dihitung >= 0
  selisih: Int64                             # = uang_dihitung - uang_seharusnya (signed); NULL with tutup_otomatis [rev 3.38]
  catatanTutup: String
  tutupOtomatis: Boolean! @default(value: false)  # [rev 3.38] (decision 310) closed by the next day's buka_sesi_kas, NOT counted
}
```
Mutable: `toko_terbuka, ditutup_oleh, ditutup_pada, uang_seharusnya, uang_dihitung, selisih, catatan_tutup`, [rev 3.38] `tutup_otomatis`. They change once, while `OLD.ditutup_pada IS NULL`. Closing sets `toko_terbuka = NULL`. [rev 3.38] (decision 310) Row rule: an open session has `tutup_otomatis = false`; a closed one has `uang_seharusnya`, and either `tutup_otomatis = false` with `uang_dihitung` set and `selisih = uang_dihitung − uang_seharusnya` (counted, `tutup_sesi_kas`), or `tutup_otomatis = true` with `uang_dihitung` and `selisih` both NULL (not counted, closed automatically by 4.4 step 4a). NULL means "not counted" and is never read as 0.

#### 2.3.22 `mutasi_uang` — append-only
```graphql
type MutasiUang @table(name: "mutasi_uang") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  tempat: String!                            # 'laci'|'rekening'
  sesiKas: SesiKas                           # required iff tempat = 'laci'
  jenis: String!                             # see sign table below
  jumlah: Int64!                             # signed, <> 0
  tanggal: Date!
  waktu: Timestamp!
  nota: Nota
  pembayaran: Pembayaran
  piutangAwal: PiutangAwal
  pembayaranSupplier: PembayaranSupplier     # jenis 'bayar_supplier' [rev 3]
  persetujuanId: UUID
  catatan: String                            # <=200
  utangSupplierLama: Boolean!                # utang_supplier_lama: a 2026 supplier bill paid from January (proposal 5), jenis 'kas_keluar_lain' only [rev 3]; [rev 3.3] also store 2's January 2027 bills received in Toqoo and unpaid at its load (4.8)
  returToqoo: Boolean!                       # retur_toqoo: refund for a Toqoo-era sale (consultant Q12: flagged); jenis 'pengembalian' only
  dibuatOleh: String!
  permintaanAksiId: UUID
  dibuatPada: Timestamp!
}
```
Rows with `retur_toqoo = true` (here and in `mutasi_stok`) are listed apart in the closing summary and in every later report, so they can be moved between the two sets of books when the consultant answers question 12.

Sign rule (checked):
- Positive: `penjualan, pelunasan_tempo, pelunasan_piutang_awal, kas_masuk_lain`.
- Negative: `pengembalian, biaya, pembelian_tunai, prive, komisi_dibayar, kas_keluar_lain`, and `bayar_supplier` [rev 3].
- `bayar_supplier` is positive only on the row of a reversed supplier payment (`pembayaran_supplier.jenis 'pembalikan'`, 4.8); it requires `pembayaran_supplier_id` and is written only by the 4.6/4.8 actions.
- `tempat 'rekening'` rows without a nota or payment are written only by `pemilik` (4.10). Reserved for Phase 2: `deposit`.
- `setor_bank`: negative on `laci`, positive on `rekening` (two rows per deposit).

Expected drawer = `sesi_kas.modal_awal + Σ jumlah WHERE sesi_kas_id = s AND tempat = 'laci'`. That covers every term of the proposal's section 7 item 3 formula, including a supplier paid from the drawer [rev 3] (4.8).

#### 2.3.23 `permintaan_aksi` — `bebas_tambah` (the request slip and the idempotency record)
```graphql
type PermintaanAksi @table(name: "permintaan_aksi") {
  id: UUID! @default(expr: "uuidV4()")       # one row per attempt
  kunci: UUID!                               # device key (not unique alone: replays add rows)
  kunciTetap: UUID @unique(indexName: "permintaan_aksi_kunci_tetap_uidx")  # kunci_tetap = kunci only when hasil = 'ok'
  tokoId: UUID!                              # toko_id plain (no FK: an unknown store must still be recorded)
  aksi: String!
  muatan: Any!
  uidPemanggil: String!                      # uid_pemanggil: from auth.uid, never a variable
  jalur: String!                             # 'A'|'B'|'C'|'S'|'T'|'H' (H = a count link through the server function, 7.6) [rev 3]
  hasil: String                              # set by the routine: 'ok'|'ditolak'|'galat'|'ulangan'|'kunci_bentrok'
  kode: String
  jawaban: Any                               # the answer envelope (4.2)
  refGalat: UUID                             # ref_galat -> daftar_galat.id
  durasiMs: Int
  dibuatPada: Timestamp! @default(sql: "now()")   # the trigger overwrites it with the server time
  selesaiPada: Timestamp
}
```
`_cek_permintaan_aksi` (after processing):
- `hasil`, `kode` and `jawaban` are NOT NULL;
- `kunci_tetap = kunci` iff `hasil = 'ok'`;
- `jalur` is in the list.

#### 2.3.24 `permintaan_persetujuan` — append-only
```graphql
type PermintaanPersetujuan @table(name: "permintaan_persetujuan") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  jenisBaris: String!                        # jenis_baris 'minta'|'putusan'|'dipakai'
  permintaanId: UUID                         # for 'putusan'/'dipakai': the 'minta' row
  kunciPutusan: UUID @unique(indexName: "permintaan_persetujuan_putusan_uidx")  # = permintaan_id on 'putusan' rows: one decision per request
  kunciPakai: UUID @unique(indexName: "permintaan_persetujuan_pakai_uidx")      # = permintaan_id on 'dipakai' rows: one use per approval
  jenisAksi: String!                         # 'koreksi'|'batalkan'|'harga_manual'|'diskon'|'ongkir'|'tingkat_murah'|'tempo_lewat'|'kas_keluar'|'nota_kertas'|'penyesuaian_stok'; rev 3: 'koreksi_pembelian'|'batalkan_pembelian'|'batalkan_pembagian_ongkir'|'batalkan_pembayaran_supplier'; rev 3.1: 'pembelian'|'pembagian_ongkir'|'bayar_supplier' (a senior's entry, 4.6 Roles)|'pajak_surut' (3.1)
  nota: Nota                                 # the nota concerned, if any
  rujukanId: UUID                            # rujukan_id: the purchase, freight bill or supplier payment concerned (rev 3 kinds) [rev 3]
  nilaiBanding: Int64                        # nilai_banding: the amount compared with the senior limit (5: larger of old/new total for koreksi)
  nilaiSelisih: Int64                        # nilai_selisih: the money difference shown to the approver
  alasan: String                             # required on 'minta' <=200
  rincian: Any                               # what exactly is asked (line, price, tier, amount)
  dimintaOleh: String                        # 'minta' rows
  kedaluwarsaPada: Timestamp                 # 'minta' rows: ctx.waktu + 30 minutes
  keputusan: String                          # 'putusan' rows: 'disetujui'|'ditolak'
  diputuskanOleh: String                     # 'putusan' rows: verified approver uid
  cara: String                               # 'putusan' rows: 'pin_di_kasir'|'ponsel'
  catatan: String                            # 'putusan' rows: the approver's reason <=200; required for 'tempo_lewat' when 'disetujui' (proposal 5: "approves with PIN and a reason")
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
- A decision is a **self-approval** when `diputuskan_oleh` equals the `minta` row's `diminta_oleh`. It is not stored; the closing summary (`tutup_sesi_kas`, 4.5) derives it as `sendiri` and lists every one (proposal 9A-4: "Every self-approval is listed in the daily closing").

#### 2.3.25 `log_audit` — append-only
```graphql
type LogAudit @table(name: "log_audit") {
  id: UUID! @default(expr: "uuidV4()")
  tokoId: UUID                               # toko_id plain (NULL for global actions)
  uid: String!
  aksi: String!
  tabel: String!
  rekamanId: String!                         # rekaman_id as text (uuid or composite key)
  sebelum: Any
  sesudah: Any
  jalur: String
  kunci: UUID
  permintaanAksiId: UUID
  waktu: Timestamp!
}
```

#### 2.3.26 `daftar_galat` — append-only
```graphql
type DaftarGalat @table(name: "daftar_galat") {
  id: UUID! @default(expr: "uuidV4()")
  tokoId: UUID                               # plain (may be an unknown store)
  uid: String
  aksi: String
  kunci: UUID
  jalur: String
  jenis: String!                             # 'penolakan' (business refusal) | 'galat' (unexpected error)
  kode: String!                              # Appendix A code, shown to the cashier
  pesan: String!                             # Indonesian message
  rincian: Any                               # refusal details, or {sqlstate, message, detail, hint, context} for errors
  sqlstate: String
  muatan: Any                                # copy of the payload; a stub for envelope refusals (4.2 step 1)
  permintaanAksiId: UUID
  waktu: Timestamp!
}
```
For the envelope refusals `MUATAN_TIDAK_VALID`, `MUATAN_TERLALU_BESAR`, `PENGGUNA_TIDAK_DIKENAL`, `BUKAN_ANGGOTA`, `TOKO_TIDAK_DIKENAL` and `AKSI_TIDAK_DIKENAL`, `muatan` here and in `permintaan_aksi` holds only the stub `{"dibuang": true, "ukuran": <octet_length>, "sha256": "<hex>"}`. Reason: these rows can be made by a caller who is not a member, and both tables are append-only forever.

#### 2.3.27 `antrian_cetak` — mutable (status once)
```graphql
type AntrianCetak @table(name: "antrian_cetak") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  jenisDokumen: String!                      # jenis_dokumen 'nota'|'kwitansi'|'ringkasan_kas'|'daftar_harga'
  nota: Nota
  pembayaran: Pembayaran                     # kwitansi
  sesiKas: SesiKas                           # ringkasan_kas
  salinan: Int!                              # 1..5
  cetakUlang: Boolean!                       # cetak_ulang (reprint)
  dimintaOleh: String!
  dimintaPada: Timestamp!
  perangkat: String                          # device label <=40
  status: String!                            # 'menunggu' -> 'dicetak'|'dibatalkan' (once)
  dicetakPada: Timestamp
  dicetakOleh: String
}
```
Mutable: `status, dicetak_pada, dicetak_oleh`, and only while `OLD.status = 'menunggu'`.

#### 2.3.28 `batch_saldo_awal` — append-only
```graphql
type BatchSaldoAwal @table(name: "batch_saldo_awal")
  @unique(indexName: "batch_saldo_awal_toko_jenis_nomor_uidx", fields: ["toko", "jenis", "nomorBatch"]) {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  jenis: String!                             # 'stok'|'piutang_awal'|'modal_awal'
  nomorBatch: String!                        # nomor_batch from the file, 1..40
  jumlahBaris: Int!
  totalQty: Float @col(dataType: "numeric(14,3)")    # stok only
  totalNilai: Int64!                         # stock value / receivable total / float
  berkasSha256: String!                      # berkas_sha256 of the source file
  catatan: String                            # [rev 3.11] the payload's optional catatan, 1..200 trimmed ("Opname <id>" from a count with links, decision 250)
  dibuatOleh: String!
  dibuatPada: Timestamp!
}
```
Loading the same batch twice is refused by the unique index (`BATCH_SUDAH_DIMUAT`, checked in the routine before the insert). [rev 3.3] A further `piutang_awal` batch with a new `nomor_batch` is allowed at any time, also after the store's first nota (2.3.13).

#### 2.3.29 `supplier` — mutable (template Barang, sheet Supplier, columns A–H) [rev 3]

One list for both stores (proposal 3 and 5). What each store owes a supplier is never stored: it is worked out from `pembelian`, `pembagian_ongkir` and `alokasi_utang_supplier` (2.3.38, 4.8). A freight company (ekspedisi) is a supplier with `ekspedisi = true`.
```graphql
type Supplier @table(name: "supplier") {
  id: UUID! @default(expr: "uuidV4()")
  nama: String!                              # nama 1..100 (A): btrim of U+0020, inner runs of U+0020 collapsed to one, otherwise as typed
  namaKunci: String! @unique(indexName: "supplier_nama_kunci_uidx")  # nama_kunci = _nama_kunci(nama): the import key and the Barang K match key
  npwp: String                               # npwp (B): digits only, ^[0-9]{15,16}$; NEVER padded from 15 to 16
  pkp: Boolean                               # pkp (C): NULL = not known yet; never defaulted to false
  alamat: String                             # alamat <=200 (D)
  telepon: String                            # telepon <=40 (E), kept as text
  tempoHari: Int!                            # tempo_hari 0..365 (F; empty on create = 0 = pays at once): default terms for both stores
  hargaTermasukPpn: Boolean                  # harga_termasuk_ppn (G): NULL = not known yet; the Pembelian screen's default for the price basis
  ekspedisi: Boolean!                        # ekspedisi (H; empty on create = false): may carry freight bills (pembagian_ongkir)
  catatan: String                            # catatan <=200; typed in the app only (template I is not imported)
  aktif: Boolean!                            # switched off, never deleted; set true on create, never changed by an import
  dibuatPada: Timestamp!
  dibuatOleh: String!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
- Mutable: `nama, nama_kunci, npwp, pkp, alamat, telepon, tempo_hari, harga_termasuk_ppn, ekspedisi, catatan, aktif, diubah_pada, diubah_oleh`. A rename in the app changes `nama_kunci` too; the templates note says to rename only in the app after the first import, because the name is the import key.
- `_nama_kunci(p text) RETURNS text` (IMMUTABLE, `0010_dasar.sql`): `lower(regexp_replace(btrim(p, ' '), ' {2,}', ' ', 'g'))`. Only the ordinary space U+0020 is folded, as Excel's and LibreOffice's TRIM do, so the importer agrees with the sheet's Cek (templates notes, sheet Supplier A). A name that differs from another only by U+00A0 or other whitespace is a second supplier; the import reports it as `mirip` (4.6).
- `_cek_supplier`: the formats above; `nama_kunci = _nama_kunci(nama)`; `npwp` digits only, 15 or 16.
- `pkp` and `harga_termasuk_ppn` stay NULL until known (templates notes departure 16). `simpan_pembelian` refuses a purchase from a supplier whose `pkp` is NULL unless the payload answers it, and stores the answer on the supplier (4.6 step 5).

#### 2.3.30 `syarat_supplier_toko` — mutable [rev 3]

Per-store terms, as for customers (2.3.12): the two stores are two legal entities and a supplier may give them different terms.
```graphql
type SyaratSupplierToko @table(name: "syarat_supplier_toko", key: ["supplier", "toko"]) {
  supplier: Supplier!                        # supplier_id (PK part)
  toko: Toko!                                # toko_id (PK part)
  tempoHari: Int!                            # tempo_hari 0..365: overrides supplier.tempo_hari in this store
  catatan: String                            # <=200
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
- Mutable: `tempo_hari, catatan, diubah_pada, diubah_oleh`. No row = `supplier.tempo_hari`. [Builder decision] Reason: the task's "shared list with per-store terms"; the sheet has one Tempo column, so the row is typed in the app only.

#### 2.3.31 `pembelian` — append-only [rev 3]

One supplier invoice received by one store, or the reversal of one (`jenis 'pembalikan'`). A wrong purchase is never changed: `koreksi_pembelian` reverses it and saves the replacement in one action; `batalkan_pembelian` only reverses it (4.6). The old row, its reversal and its replacement point to each other through `membalik_pembelian_id` and `mengganti_pembelian_id`.
```graphql
type Pembelian @table(name: "pembelian")
  @unique(indexName: "pembelian_toko_kunci_uidx", fields: ["toko", "kunciPerangkat"]) {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # the buying store (the legal entity on the invoice)
  supplier: Supplier!
  jenis: String!                             # 'pembelian' | 'pembalikan'
  nomorNota: String!                         # nomor_nota: the supplier's invoice number 1..60 (as printed)
  nomorNotaKunci: String!                    # lower(btrim(nomor_nota)); the duplicate check (4.6 step 6)
  tanggalNota: Date!                         # tanggal_nota: the invoice date (a document fact, typed)
  tanggalTerima: Date!                       # tanggal_terima: the day the goods arrived (typed, <= tanggal)
  tanggal: Date!                             # WIB posting date = ctx.tanggal: layers, movements and reports use this
  waktu: Timestamp!
  caraBayar: String!                         # cara_bayar 'tunai'|'tempo' (what the invoice says)
  jatuhTempo: Date!                          # jatuh_tempo: tunai = tanggal_nota; tempo = typed or tanggal_nota + terms (4.6 step 10)
  hargaTermasukPpn: Boolean!                 # harga_termasuk_ppn: how the line prices were typed
  supplierPkp: Boolean!                      # supplier_pkp: snapshot of the supplier's PKP status used for this invoice
  pkpPembeli: Boolean!                       # pkp_pembeli: the buying store's pkp in pengaturan_pajak on tanggal_nota
  ppnDapatDikreditkan: Boolean!              # ppn_dapat_dikreditkan = supplier_pkp AND pkp_pembeli: decides the cost basis (3.7)
  pengaturanPajak: PengaturanPajak           # pengaturan_pajak_id in force on tanggal_nota (NULL when the invoice predates every row: the earliest row's parameters are used for the split, 4.6 step 8, and pkp_pembeli = false)
  hargaJual: Int64!                          # harga_jual = sum of line harga_jual (price before PPN)     } signed on
  dppNilaiLain: Int64!                       # dpp_nilai_lain = sum of lines                              } 'pembalikan'
  ppn: Int64!                                # ppn = sum of lines (computed; the faktur's own figure is in faktur_masukan)
  pembulatanPajak: Int64!                    # pembulatan_pajak = sum of line pembulatan
  total: Int64!                              # total payable = harga_jual + ppn + pembulatan_pajak (> 0; < 0 on 'pembalikan')
  dasarBiaya: Int64!                         # dasar_biaya = harga_jual if ppn_dapat_dikreditkan else total: the money that becomes stock
  nilaiStok: Int64!                          # nilai_stok = sum over lines of bagi_bulat(qty_dasar*1000*biaya_satuan, 1000)
  pembulatanNilai: Int64!                    # pembulatan_nilai = dasar_biaya - nilai_stok (signed; proposal 6 point 5: "stock value plus rounding = what was paid")
  membalikPembelianId: UUID @unique(indexName: "pembelian_membalik_uidx")    # 'pembalikan' only: the purchase it reverses (once)
  menggantiPembelianId: UUID @unique(indexName: "pembelian_mengganti_uidx")  # the purchase this one replaces (koreksi_pembelian), once
  alasan: String                             # required on 'pembalikan' <=200
  catatan: String                            # <=200
  kunciPerangkat: UUID!                      # kunci_perangkat (ctx.kunci); a reversal row uses ctx.kunci too, so it gets its own permintaan
  permintaanAksiId: UUID!
  dibuatOleh: String!
  dibuatPada: Timestamp!
}
```
- `_cek_pembelian`: the money identities above; `jenis 'pembalikan'` ⇔ `membalik_pembelian_id` set, every amount the negation of the reversed row's, same `toko_id` and `supplier_id`, `alasan` set; `mengganti_pembelian_id` points to a reversed purchase of the same store and supplier; `ppn_dapat_dikreditkan = supplier_pkp AND pkp_pembeli`; `ppn = 0` and `dpp_nilai_lain = 0` when `NOT supplier_pkp`; `tanggal_terima <= tanggal`; `jatuh_tempo >= tanggal_nota`.
- `toko_id` and `kunci_perangkat` are unique together, as on `nota`, so a resend can never make a second purchase even outside the envelope. In `koreksi_pembelian` and `batalkan_pembelian` the `pembalikan` row stores `md5(ctx.kunci::text || ':pembalikan')::uuid` and the replacement stores `ctx.kunci`. [Builder decision] Reason: both rows come from one request; the derived key is deterministic and needs no extension.
- **Status** (derived, never stored): `aktif`; `dibalik` when a `pembalikan` row points to it; `pengganti` when `mengganti_pembelian_id` is set (and it is itself `aktif` or `dibalik`).
- **Hooks (later, not built now):** Retur ke supplier (Phase 2) gets its own table `retur_supplier` pointing to `baris_pembelian`; it reads the line's `biaya_satuan` and its freight shares (2.3.35) for fixture 5 and reduces the debt through `alokasi_utang_supplier.sumber 'retur'` (reserved value). [rev 3.1, review R-E17] The split of a return's stock value is fixed now: stock value out = q × the layer's effective cost (fixture 5: 4 × 219,703 = 878,812); the goods part = the return document's amount before PPN (`bb(836,000·100, 111)` = 753,153); the **freight part = stock value out − goods part** (125,659). The goods part differs from q × `biaya_satuan` (4 × 188,288 = 753,152) by the per-unit rounding; that 1 rupiah is posted as the return's own `pembulatan_nilai`, so fixture 5 keeps asserting 125,659 and money = stock + HPP + rounding still holds. The Phase 3 month lock calls `_cek_masa_terbuka(toko, tanggal)` (a no-op until then) from every action that writes a dated row here.

#### 2.3.32 `baris_pembelian` — append-only [rev 3]

Each line of a `jenis 'pembelian'` row makes exactly one new stock layer (proposal 5). A `pembalikan` row has no lines: its stock movements point to the reversed lines.
```graphql
type BarisPembelian @table(name: "baris_pembelian")
  @unique(indexName: "baris_pembelian_pembelian_no_uidx", fields: ["pembelian", "noBaris"])
  @unique(indexName: "baris_pembelian_lapisan_uidx", fields: ["lapisanStok"]) {
  id: UUID! @default(expr: "uuidV4()")
  pembelian: Pembelian!
  toko: Toko!                                # = pembelian.toko_id = barang.toko_id
  noBaris: Int!                              # 1..n in the order typed
  barang: Barang!
  satuanJual: SatuanJual!                    # the unit bought; its isi converts to base units [Builder decision: a purchase unit must be a satuan_jual of the item, so isi is known]
  kodeBarang: String!                        # snapshot
  namaBarang: String!                        # snapshot
  satuan: String!                            # snapshot
  isi: Float! @col(dataType: "numeric(14,3)")        # snapshot
  qty: Float! @col(dataType: "numeric(14,3)")        # > 0, in the unit bought
  qtyDasar: Float! @col(dataType: "numeric(14,3)")   # = qty * isi, exact to 3 decimals
  hargaSatuan: Int64!                        # harga_satuan typed per unit bought, incl. or excl. PPN per pembelian.harga_termasuk_ppn; 0 allowed (bonus goods)
  jumlah: Int64!                             # = bagi_bulat(qty_milli * harga_satuan, 1000): the typed basis of the line
  hargaJual: Int64!                          # price before PPN of the line   } 3.7; harga_jual + ppn + pembulatan
  dppNilaiLain: Int64!                       #                                } = the payable line amount
  ppn: Int64!                                #                                }
  pembulatan: Int64!                         # signed, |p| <= 1
  dasarBiaya: Int64!                         # dasar_biaya: harga_jual, or harga_jual + ppn + pembulatan when PPN is not creditable
  biayaSatuan: Int64!                        # biaya_satuan per base unit = bagi_bulat(dasar_biaya * 1000, qty_milli_dasar) (3.7)
  pembulatanNilai: Int64!                    # = dasar_biaya - bagi_bulat(qty_dasar*1000*biaya_satuan, 1000)
  lapisanStok: LapisanStok!                  # the layer this line made; one line per layer through the type-level @unique above [rev 3.1: type-level, the form the spike proved; Open 12.3 #24]
  dibuatPada: Timestamp!
}
```
- `_cek_baris_pembelian`: the identities; `barang.toko_id = toko_id`; the layer is of the same item and store with `sumber 'pembelian'`, `qty_masuk = qty_dasar` and `biaya_satuan = biaya_satuan`.
- The freight share and the cost with freight (modal) are not stored here; they are read from `baris_pembagian_ongkir` (Laporan pembelian, 8.4): modal per base unit = `biaya_satuan + Σ ongkir_satuan` of the line's freight rows (fixture 4: 188,288 + 31,415 = 219,703).

#### 2.3.33 `faktur_masukan` — append-only [rev 3]

"Whether the faktur pajak has been received" (proposal 5) as an added record, because the purchase row never changes. Input PPN counts only from the receipt, and only for a document whose PPN was kept out of cost at entry (`ppn_dapat_dikreditkan`, decided by the buying store's PKP status on the invoice date) [rev 3.1: one decision, not two]. When the store's PKP status on the faktur date differs, the receipt is still recorded, with the warning `PKP_TANGGAL_BEDA`, and the case goes to the consultant; the outcome is a dated `keputusan_ppn_masukan` row (2.3.46), never a silent credit.
```graphql
type FakturMasukan @table(name: "faktur_masukan") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  pembelian: Pembelian                       # exactly one of pembelian_id / pembagian_ongkir_id
  pembagianOngkir: PembagianOngkir           #   (a freight bill's faktur, when consultant question 14 allows it)
  jenis: String!                             # 'diterima' | 'dibatalkan' (a wrong receipt is cancelled by a later row; the newest row per document counts)
  nomorFaktur: String                        # nomor_faktur as printed, digits only, 13..20 [Read: Coretax numbers; the consultant confirms the length]; required on 'diterima'
  tanggalFaktur: Date                        # tanggal_faktur (document fact, typed); required on 'diterima'; <= tanggal
  dpp: Int64                                 # dpp as printed on the faktur (typed), >= 0
  ppn: Int64                                 # ppn as printed on the faktur (typed), >= 0: the figure the Phase 3 PPN recap credits
  npwpPenjual: String                        # [rev 3.48] (decision 332) npwp_penjual as typed from the faktur, 15 or 16 digits; 'diterima' only (NULL when not typed, on 'dibatalkan' and on rows before rev 3.48)
  pkpPembeliPadaFaktur: Boolean              # pkp of the buying store in pengaturan_pajak on tanggal_faktur (computed; recorded to flag PKP_TANGGAL_BEDA)
  dapatDikreditkan: Boolean!                 # = jenis 'diterima' AND the document's ppn_dapat_dikreditkan (pembelian) / ppn_dikreditkan (pembagian_ongkir) (computed) [rev 3.1: the same decision as the cost basis]
  tanggal: Date!                             # WIB date of the receipt = ctx.tanggal: "input PPN counts only from then"
  alasan: String                             # required on 'dibatalkan'
  dibuatOleh: String!
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
- The effective receipt of a document is its newest row by `dibuat_pada`; a document whose newest row is `dibatalkan`, or that has none, has no faktur received.
- `_cek_faktur_masukan`: exactly one document; `nomor_faktur ~ '^[0-9]{13,20}$'` on `diterima`; the computed columns; [rev 3.48] `npwp_penjual` NULL or `^[0-9]{15,16}$`, and only on `diterima` (rule `npwp_penjual`).
- One decision per document [rev 3.1, review R-E2/R-F5]: the cost basis fixed at entry and the credit follow the same flag, so a document's PPN is either in stock cost or credited (once its faktur is received), never both and never neither. The two dates can still disagree around a store's PKP start (still at the notary for the CV, owner's note of 6 Dec): invoice before the `pkp true` row and faktur after it (PPN is in cost; the faktur says it may be credited), or the reverse. Then `catat_faktur_masukan` warns `PKP_TANGGAL_BEDA`, the document is listed "perlu keputusan" in Laporan pembelian, and the consultant's answer is entered as a `keputusan_ppn_masukan` row on its own day (2.3.46). The **effective** credit of a document = its newest active decision row if any (`dikreditkan` true, `dibebankan` false), else its own flag; it counts for the PPN recap only while the newest `faktur_masukan` row is `diterima`.

#### 2.3.34 `pembagian_ongkir` — append-only [rev 3]

One freight bill (for example the sea-freight company's) split over lines of one or more purchases of **the same store** (proposal 5, 6 points 4 and 5). It is also a bill the store owes the ekspedisi, so it enters Utang supplier like a purchase.
```graphql
type PembagianOngkir @table(name: "pembagian_ongkir")
  @unique(indexName: "pembagian_ongkir_toko_kunci_uidx", fields: ["toko", "kunciPerangkat"]) {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # every line split here belongs to this store (ONGKIR_TOKO_LAIN)
  supplier: Supplier!                        # the ekspedisi; supplier.ekspedisi must be true
  jenis: String!                             # 'ongkir' | 'pembalikan'
  nomorTagihan: String!                      # the bill's number 1..60
  tanggalTagihan: Date!                      # typed document date
  tanggal: Date!                             # WIB posting date = ctx.tanggal
  waktu: Timestamp!
  jumlah: Int64!                             # the bill's amount payable (signed on 'pembalikan')
  ppnTertera: Int64!                         # ppn_tertera: PPN as printed on the bill, 0..jumlah (proposal 5: recorded, not credited until consultant Q14)
  ppnDikreditkan: Boolean!                   # = supplier pkp AND the store's pkp on tanggal_tagihan AND pengaturan_pajak.ppn_ongkir_dikreditkan
  nilaiDibagi: Int64!                        # nilai_dibagi = jumlah - (ppn_tertera if ppn_dikreditkan else 0): what becomes stock cost
  metode: String!                            # 'volume' (default, 9B-17) | 'nilai' | 'qty'
  pembulatanNilai: Int64!                    # = Σ line pembulatan_nilai (signed; fixture 4: -33 + 33 = 0)
  caraBayar: String!                         # 'tunai'|'tempo'
  jatuhTempo: Date!
  membalikPembagianId: UUID @unique(indexName: "pembagian_ongkir_membalik_uidx")
  alasan: String
  catatan: String
  kunciPerangkat: UUID!
  permintaanAksiId: UUID!
  dibuatOleh: String!
  dibuatPada: Timestamp!
}
```
- `_cek_pembagian_ongkir`: `0 <= ppn_tertera <= jumlah` (sign-adjusted on `pembalikan`), `nilai_dibagi` identity, a `pembalikan` row is the negation of its target, `jatuh_tempo >= tanggal_tagihan`.
- [Builder decision] A freight bill is a separate action, also when it arrives with the goods. Reason: one bill can cover several purchases, and it often arrives later; one path (late or not) means one set of tests.

#### 2.3.35 `baris_pembagian_ongkir` — append-only [rev 3]
```graphql
type BarisPembagianOngkir @table(name: "baris_pembagian_ongkir")
  @unique(indexName: "baris_pembagian_ongkir_uidx", fields: ["pembagianOngkir", "barisPembelian"]) {
  id: UUID! @default(expr: "uuidV4()")
  pembagianOngkir: PembagianOngkir!
  toko: Toko!
  barisPembelian: BarisPembelian!            # its pembelian must be aktif when the split is made
  lapisanStok: LapisanStok!                  # = baris_pembelian.lapisan_stok_id
  bobot: Float! @col(dataType: "numeric(22,8)")      # weight (8 decimals so fractional quantities keep exact weights, 12.3 #19) [rev 3.1]: qty_dasar * barang.volume_m3 ('volume'), dasar_biaya ('nilai') or qty_dasar ('qty')
  bagian: Int64!                             # the line's share of nilai_dibagi (bagi_proporsional: floor, leftover to the largest weight)
  qtyDasar: Float! @col(dataType: "numeric(14,3)")
  ongkirSatuan: Int64!                       # ongkir_satuan per base unit = bagi_bulat(bagian*1000, qty_milli_dasar) (half up)
  pembulatanNilai: Int64!                    # = bagian - bagi_bulat(qty_dasar*1000*ongkir_satuan, 1000)
  dibuatPada: Timestamp!
}
```
A `pembalikan` row of a freight bill has no lines; its settlement rows (2.3.36) point to the reversed lines.

#### 2.3.36 `penyelesaian_stok` — append-only [rev 3]

The settlement record of proposal 5 ("ties an open sale-below-zero movement to the stock layer that covered it … the nota line is never touched"), and its three relatives. Each row moves value between stock and cost of goods sold (HPP); none moves quantity on the ledger.
```graphql
type PenyelesaianStok @table(name: "penyelesaian_stok") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  barang: Barang!
  jenis: String!                             # 'stok_minus' | 'balik_stok_minus' | 'ongkir_susulan' | 'balik_ongkir_susulan'
  mutasiStok: MutasiStok                     # stok_minus / balik_stok_minus: the open movement (terbuka) being settled or unsettled
  lapisanStok: LapisanStok!                  # the layer that covered it (stok_minus kinds) or that received the freight (ongkir kinds)
  qty: Float! @col(dataType: "numeric(14,3)")        # stok_minus: base units covered (> 0); balik_stok_minus: < 0; ongkir kinds: units already consumed from the layer (>= 0)
  biayaSementara: Int64                      # stok_minus kinds: the open movement's provisional cost
  biayaSebenarnya: Int64                     # stok_minus kinds: the covering layer's effective cost at this moment (2.3.19)
  ongkirSatuan: Int64                        # ongkir kinds: freight per base unit added (+) or removed (-)
  nilaiHpp: Int64!                           # signed effect on cost of goods sold
  nilaiStok: Int64!                          # signed effect on stock value
  tanggal: Date!                             # WIB posting date = ctx.tanggal (never the nota's date: a closed month does not move)
  waktu: Timestamp!
  barisPembagianOngkir: BarisPembagianOngkir # ongkir kinds
  membalikPenyelesaianId: UUID @unique(indexName: "penyelesaian_stok_membalik_uidx")  # balik_stok_minus: the stok_minus row it undoes (once)
  dibuatOleh: String!
  permintaanAksiId: UUID
  dibuatPada: Timestamp!
}
```
Value rules (checked by `_cek_penyelesaian_stok`; proved on PG 16, 3.7):
- `stok_minus`: `nilai_hpp = bagi_bulat(qty*1000*(biaya_sebenarnya − biaya_sementara), 1000)`, `nilai_stok = −nilai_hpp`. The covering layer's `qty_sisa` falls by `qty` in the same action.
- `balik_stok_minus` (the open movement's sale is reversed after it was settled): `qty` = −(the settled qty), `biaya_sebenarnya` = the layer's effective cost **now**; `nilai_hpp = −bagi_bulat(|qty|*1000*(biaya_sebenarnya − biaya_sementara), 1000)`, `nilai_stok = −nilai_hpp`; the layer's `qty_sisa` rises by `|qty|`.
- `ongkir_susulan`: `qty` = `qty_masuk − qty_sisa` of the layer at that moment, `nilai_stok = bagi_bulat(qty_sisa*1000*ongkir_satuan, 1000)`, `nilai_hpp = bagi_bulat(qty_masuk*1000*ongkir_satuan, 1000) − nilai_stok` **[rev 3.8]** (decision 219; was `bagi_bulat(qty*1000*ongkir_satuan, 1000)`, equal for whole units); `lapisan_stok.biaya_tambahan` rises by `ongkir_satuan` in the same action. `nilai_hpp + nilai_stok = bagi_bulat(qty_masuk*1000*ongkir_satuan, 1000)` for every quantity: the freight paid for that layer.
- `balik_ongkir_susulan`: the same with the sign reversed and the quantities of the moment of reversal.

Every row is dated the day it is made, so the provisional cost of a past day stays in that day's figures and the correction appears on the settlement day ("HPP per tanggal posting", 8.4). [Builder decision] Freight that arrives late is settled per layer, not per consuming nota line. Reason: one row per layer is enough for stock value and HPP per period; the per-nota margin view (8.4) then shows late freight only in the period totals, which the report labels.

#### 2.3.37 `pembayaran_supplier` — append-only [rev 3]
```graphql
type PembayaranSupplier @table(name: "pembayaran_supplier") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # the paying store (never the other store's money)
  supplier: Supplier!
  jenis: String!                             # 'bayar' | 'pembalikan' (a wrong payment entry, reversed)
  tempat: String!                            # 'laci' | 'rekening'
  sesiKas: SesiKas                           # required iff tempat = 'laci': the session open today
  jumlah: Int64!                             # > 0 on 'bayar', < 0 on 'pembalikan'
  referensi: String                          # transfer reference or the supplier's receipt number <=100
  catatan: String                            # <=200
  tanggal: Date!                             # ctx.tanggal
  waktu: Timestamp!
  membalikPembayaranId: UUID @unique(indexName: "pembayaran_supplier_membalik_uidx")
  alasan: String
  dibuatOleh: String!
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
- Each row has exactly one `mutasi_uang` row of kind `bayar_supplier` (2.3.22), on the same `tempat` and session, `jumlah` = −this `jumlah`. The kind `bayar_supplier` is written only by `bayar_supplier`, `simpan_pembelian` / `simpan_pembagian_ongkir` (their optional immediate payment) and `batalkan_pembayaran_supplier` (proposal 5: "the kind comes only from this screen").

#### 2.3.38 `alokasi_utang_supplier` — append-only [rev 3]

What reduces a bill. Utang supplier is never typed: per bill, `sisa = total − Σ alokasi` (4.8).
```graphql
type AlokasiUtangSupplier @table(name: "alokasi_utang_supplier") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  supplier: Supplier!
  pembelian: Pembelian                       # exactly one of pembelian_id / pembagian_ongkir_id (the bill reduced)
  pembagianOngkir: PembagianOngkir
  sumber: String!                            # 'pembayaran' | 'kas_tunai' | 'pindahan'  (reserved: 'retur', Phase 2)
  pembayaranSupplier: PembayaranSupplier     # sumber 'pembayaran'
  mutasiUang: MutasiUang                     # sumber 'kas_tunai': a 'pembelian_tunai' cash-out made at the counter (proposal 5)
  dariPembelianId: UUID                      # sumber 'pindahan': the purchase whose money is moved (a reversed purchase carried to its replacement, or a `kredit` entry from a purchase)
  dariPembagianOngkirId: UUID                # sumber 'pindahan': the freight bill whose money is moved (a `kredit` entry from a reversed freight bill) [rev 3.1]
  jumlah: Int64!                             # signed; negative only to undo (a reversed payment)
  tanggal: Date!
  dibuatOleh: String!
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
- `_cek_alokasi_utang_supplier`: exactly one bill; the source column that matches `sumber` (for `pindahan` exactly one of `dari_pembelian_id` / `dari_pembagian_ongkir_id`) [rev 3.1]; the bill, the payment and the cash-out are of the same store; the bill's supplier = `supplier_id`; a `kas_tunai` cash-out has `jenis 'pembelian_tunai'`.
- Over-allocation is refused in the routines under the store lock (`BAYAR_LEBIH_DARI_SISA`, `KAS_SUDAH_DIKAITKAN`), not by trigger, because the sums need the lock.

#### 2.3.39 `stok_opname` — append-only [rev 3]
```graphql
type StokOpname @table(name: "stok_opname") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  jenis: String!                             # 'stok' (compared with system stock; approval adjusts stock) | 'awal' (opening count: no comparison, no movements)
  lengkap: Boolean!                          # full count (uncounted items with stock must be decided) or partial
  area: Any!                                 # jsonb array of 1..50 distinct area names (text 1..40), e.g. ["Rak A", "Gudang belakang"]
  judul: String!                             # 1..60, e.g. "Opname akhir Januari"
  tanggal: Date!                             # ctx.tanggal at start
  dimulaiOleh: String!
  dimulaiPada: Timestamp!
  catatan: String
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```

#### 2.3.40 `kejadian_opname` — append-only [rev 3]
```graphql
type KejadianOpname @table(name: "kejadian_opname") {
  id: UUID! @default(expr: "uuidV4()")
  stokOpname: StokOpname!
  toko: Toko!
  jenis: String!                             # 'ditutup' (counting closed) | 'dibuka_lagi' | 'disetujui' | 'dibatalkan'
  opnameAkhir: UUID @unique(indexName: "kejadian_opname_akhir_uidx")   # = stok_opname_id on 'disetujui'/'dibatalkan': a count ends once
  alasan: String                             # required on 'dibatalkan'
  catatan: String
  tanggal: Date!
  waktu: Timestamp!
  dibuatOleh: String!
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
Status (derived): `disetujui` or `dibatalkan` if an ending row exists; otherwise `ditutup` if the newest of `ditutup`/`dibuka_lagi` is `ditutup`; otherwise `dibuka`. Links work only while `dibuka`.

#### 2.3.41 `tautan_hitung` — mutable (set-once columns) [rev 3]

One one-time count link (proposal 3, decided 6 Dec). The code itself is never stored, and never passes through SQL Connect (7.6).
```graphql
type TautanHitung @table(name: "tautan_hitung") {
  id: UUID! @default(expr: "uuidV4()")
  stokOpname: StokOpname!
  toko: Toko!
  namaPenghitung: String!                    # nama_penghitung 1..40: "who counted is the name you gave the link"
  area: Any!                                 # jsonb array: a non-empty subset of stok_opname.area
  hitungUlang: Boolean!                      # hitung_ulang: made as a recount; its rows replace earlier rows of the areas it sent rows for (4.9)
  ikatPonsel: Boolean!                       # ikat_ponsel (false): when true the link works only on the phone that opened it first [rev 3.1; Proposed until 12.4 #6]
  kodeHash: String! @unique(indexName: "tautan_hitung_kode_hash_uidx")  # hex HMAC-SHA256(pepper_tautan, code), 64 chars
  perangkatHash: String                      # set once at the first open: hex HMAC-SHA256(pepper_tautan, device secret)
  perangkatKirimHash: String                 # set once with dipakai_pada: the device that sent the count (shown as "dikirim dari ponsel lain" when it differs) [rev 3.1]
  dibukaPada: Timestamp                      # set once at the first open
  kedaluwarsaPada: Timestamp!                # <= the end of the WIB day it was made (default exactly that)
  dipakaiPada: Timestamp                     # set once when its count is saved: single use
  ditarikPada: Timestamp                     # set once when the owner withdraws it
  ditarikOleh: String
  penghitungUid: String                      # [rev 3.21] (decision 291) a count typed on the PC (kirim_hitung_pc): the counter's uid (= dibuat_oleh); NULL for a phone link
  dibuatOleh: String!
  dibuatPada: Timestamp!
  permintaanAksiId: UUID!
}
```
- [rev 3.21] (decision 291) `penghitung_uid` (immutable) marks the internal link of a PC count (4.9 `kirim_hitung_pc`). `_cek_tautan_hitung` (`ATURAN:tautan_hitung:pc`): when set it equals `dibuat_oleh` and a known user, `hitung_ulang` and `ikat_ponsel` are false, no device hash and no `dibuka_pada`, and `kode_hash` is the hex sha256 of `'pc:' || id`; such a row sets `dipakai_pada` without `perangkat_kirim_hash` (the pairing below holds for phone links only). `VTautanHitung.diketik_di_pc` shows it to the owner (8.3).
- Mutable: `perangkat_hash, dibuka_pada, dipakai_pada, perangkat_kirim_hash, ditarik_pada, ditarik_oleh`. `_cek_tautan_hitung` allows each of them to change only from NULL to a value, never back (set once), `dibuka_pada` and `perangkat_hash` together, `dipakai_pada` and `perangkat_kirim_hash` together, `ditarik_pada` and `ditarik_oleh` together.
- A link **opens nothing** unless all hold at `ctx.waktu`: `dipakai_pada IS NULL`, `ditarik_pada IS NULL`, `ctx.waktu < kedaluwarsa_pada`, its count's status is `dibuka`, and its count has no `ditutup` event made at or after the link (closing a count kills its unused links for good; after `dibuka_lagi` only new links work) [rev 3.1] (4.9 `_cek_tautan`).

#### 2.3.42 `baris_hitung` — append-only [rev 3]
```graphql
type BarisHitung @table(name: "baris_hitung")
  @unique(indexName: "baris_hitung_tautan_no_uidx", fields: ["tautanHitung", "noBaris"]) {
  id: UUID! @default(expr: "uuidV4()")
  tautanHitung: TautanHitung!
  stokOpname: StokOpname!
  toko: Toko!
  noBaris: Int!                              # 1..n as sent
  barang: Barang!                            # barang.toko_id = toko_id
  satuanJual: SatuanJual!
  satuan: String!                            # snapshot
  isi: Float! @col(dataType: "numeric(14,3)")        # snapshot
  qty: Float! @col(dataType: "numeric(14,3)")        # >= 0 (0 = looked, found none)
  qtyDasar: Float! @col(dataType: "numeric(14,3)")
  area: String!                              # one of the link's areas
  diketikPada: Timestamp!                    # the phone's time of typing, clamped (4.9 step 7)
  waktuDisesuaikan: Boolean!                 # true when the phone's time was outside the allowed window and was clamped
  diterimaPada: Timestamp!                   # ctx.waktu
  catatan: String                            # [rev 3.21] (decision 291) a PC row's optional note (kirim_hitung_pc), trimmed, 1..80; NULL on a phone link's rows
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
[rev 3.21] (decision 291) `_cek_baris_hitung`: `catatan` only on a PC link's rows, trimmed, 1..80 (`ATURAN:baris_hitung:catatan`; [rev 3.21 review] 80, not 200, so 1,500 rows with full notes fit the envelope); a PC link's rows have `waktu_disesuaikan false` and `diketik_pada = diterima_pada` (`ATURAN:baris_hitung:pc`; [rev 3.22] (decision 292) no longer `isi` 1: a PC row may be in any unit of its item).
Rows are drafts: they never change stock. "An item found in two areas is added up"; a recount link's rows replace the earlier rows of its areas (4.9).

#### 2.3.43 `hasil_opname` — append-only [rev 3]

The approved result per item, written once by `setujui_opname`, so Laporan stok opname never has to recompute a past approval.
```graphql
type HasilOpname @table(name: "hasil_opname")
  @unique(indexName: "hasil_opname_opname_barang_uidx", fields: ["stokOpname", "barang"]) {
  id: UUID! @default(expr: "uuidV4()")
  stokOpname: StokOpname!
  toko: Toko!
  barang: Barang!
  sumber: String!                            # 'dihitung' | 'tidak_dihitung_nol' (full count, owner chose "set to zero")
  qtyHitung: Float! @col(dataType: "numeric(14,3)")  # counted base units (0 for tidak_dihitung_nol)
  waktuAcuan: Timestamp!                     # the time the system stock is taken at (4.9 step 5)
  qtySistem: Float @col(dataType: "numeric(14,3)")   # system stock at waktu_acuan; NULL for jenis 'awal'
  selisih: Float @col(dataType: "numeric(14,3)")     # qty_hitung - qty_sistem; NULL for 'awal'
  nilaiSelisih: Int64                        # value of the adjustment movements (pemilik only in reads); NULL for 'awal'
  penghitung: String!                        # names of the links whose rows were used, comma list
  rincianArea: Any                           # [rev 3.12] (decision 275) jsonb: per area of the rows used {area, qty, penghitung, diterima_pada}; NULL for tidak_dihitung_nol
  dibuatPada: Timestamp!
}
```

#### 2.3.44 `kategori_biaya` — mutable [rev 3; screen in Phase 3]
```graphql
type KategoriBiaya @table(name: "kategori_biaya")
  @unique(indexName: "kategori_biaya_toko_nama_uidx", fields: ["toko", "namaKunci"]) {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # per store: two sets of books [Builder decision]
  nama: String!                              # 1..60
  namaKunci: String!                         # _nama_kunci(nama)
  urutan: Int!
  aktif: Boolean!
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
Mutable: `nama, nama_kunci, urutan, aktif, diubah_pada, diubah_oleh`.

#### 2.3.45 `kategori_mutasi_uang` — append-only [rev 3; screen in Phase 3]

"One added row per money movement that gives it a category" (proposal 5): the Phase 3 Biaya screen attaches a category to an entry already made, so nothing is typed twice.
```graphql
type KategoriMutasiUang @table(name: "kategori_mutasi_uang") {
  id: UUID! @default(expr: "uuidV4()")
  mutasiUang: MutasiUang!                    # jenis 'biaya' (or 'kas_keluar_lain'), same store
  toko: Toko!
  kategoriBiaya: KategoriBiaya               # NULL = category removed
  dibuatOleh: String!
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
The category of a money movement is the newest row's. `_cek_kategori_mutasi_uang`: same store; the category active.

#### 2.3.46 `keputusan_ppn_masukan` — append-only [rev 3.1]

A decision, entered by the owner on the consultant's answer, that changes whether one purchase's or freight bill's input PPN is credited after the document was saved (review R-E2, R-F3, R-F5). The document never changes; the decision is dated the day it is made, so a past month's figures stay as filed.
```graphql
type KeputusanPpnMasukan @table(name: "keputusan_ppn_masukan") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  pembelian: Pembelian                       # exactly one of pembelian_id / pembagian_ongkir_id
  pembagianOngkir: PembagianOngkir
  jenis: String!                             # 'dibebankan' | 'dikreditkan' | 'pembalikan'
  jumlah: Int64!                             # the PPN concerned, > 0: the faktur's ppn when one is received, else the document's computed ppn (ppn_tertera for a freight bill)
  alasan: String!                            # 1..200: the consultant's answer in a line, e.g. "faktur tidak pernah diterima" or "PKP berlaku surut sejak 4 Jan"
  membalikKeputusanId: UUID @unique(indexName: "keputusan_ppn_masukan_membalik_uidx")  # 'pembalikan' only: the decision it undoes (once)
  tanggal: Date!                             # ctx.tanggal: the day the effect is posted
  waktu: Timestamp!
  dibuatOleh: String!
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
- `dibebankan` (only on a document whose own flag is creditable): its input PPN is **not** credited, and `jumlah` is a cost of the period on `tanggal` ("PPN masukan tidak dapat dikreditkan"), for example a faktur that never arrived (12.4 #2) or a faktur dated before the store's PKP start.
- `dikreditkan` (only on a document whose own flag is not creditable and whose supplier is PKP): its input PPN **is** credited once a faktur is received, and `jumlah` reduces the cost of the period on `tanggal` ("PPN masukan dikreditkan kemudian"), for example purchases made between a PKP start that became known late and the day it was entered (3.1). The stock layers keep their cost: the units still in stock carry that PPN until sold, so over time the cost is the price before PPN; Laporan pembelian shows the row on its day.
- `pembalikan` undoes a wrong decision (`membalik_keputusan_id`); the document's own flag applies again from that day, with the opposite cost row.
- At most one active (not undone) decision per document (`KEPUTUSAN_PPN_SUDAH_ADA`, checked under the store lock); `_cek_keputusan_ppn_masukan`: exactly one document, of this store; the rules above; `jumlah > 0`.

#### 2.3.47 `cek_faktur_masukan` — append-only [rev 3.48]

The faktur check (decisions 332-335): the owner or the admin compares a received faktur with its invoice and records the result. A record of the check, not a tax decision: it changes no money, credit, PPN state, supplier or document.
```graphql
type CekFakturMasukan @table(name: "cek_faktur_masukan") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # = the faktur row's store
  fakturMasukan: FakturMasukan!              # the document's standing 'diterima' row at the moment of the check
  hasil: String!                             # 'cocok' | 'beda'
  catatan: String                            # <=200; required on 'beda', and on 'cocok' while ada_selisih
  adaSelisih: Boolean!                       # ada_selisih: _selisih_faktur saw a difference at the check (what the screen showed)
  dibuatOleh: String!
  permintaanAksiId: UUID!
  dibuatPada: Timestamp!
}
```
- A check belongs to one `faktur_masukan` row. The newest check of that row (`dibuat_pada DESC, id DESC`) is its status; earlier ones stay as history. A faktur that is cancelled and received again is a new row with no check, so the document shows "belum dicek" again (decision 334).
- `_cek_cek_faktur_masukan`: the faktur row is of the same store and `jenis 'diterima'` (rule `faktur`); `hasil` in (`cocok`, `beda`) (rule `hasil`); `catatan` at most 200 characters (rule `catatan`); `catatan` not blank when `hasil 'beda'` or `ada_selisih` (rule `catatan_wajib`).
- No hand-written index: the generated `faktur_masukan_id` index serves the newest-check lookup.

### 2.4 Hand-written non-unique indexes (`0050_indeks.sql`)

These survive the reconcile [Spike: Q1]. The automatic FK indexes are not repeated here.

```sql
CREATE INDEX IF NOT EXISTS lapisan_stok_fifo_idx ON lapisan_stok (barang_id, tanggal_masuk, dibuat_pada, id) WHERE qty_sisa > 0;
CREATE INDEX IF NOT EXISTS nota_toko_tanggal_idx ON nota (toko_id, tanggal);
CREATE INDEX IF NOT EXISTS nota_pelanggan_toko_idx ON nota (pelanggan_id, toko_id);
CREATE INDEX IF NOT EXISTS mutasi_stok_terbuka_idx ON mutasi_stok (toko_id, barang_id) WHERE terbuka;
CREATE INDEX IF NOT EXISTS permintaan_aksi_kunci_idx ON permintaan_aksi (kunci);
CREATE INDEX IF NOT EXISTS permintaan_aksi_toko_waktu_idx ON permintaan_aksi (toko_id, dibuat_pada);
CREATE INDEX IF NOT EXISTS daftar_galat_toko_waktu_idx ON daftar_galat (toko_id, waktu);
CREATE INDEX IF NOT EXISTS log_audit_toko_waktu_idx ON log_audit (toko_id, waktu);
CREATE INDEX IF NOT EXISTS antrian_cetak_menunggu_idx ON antrian_cetak (toko_id, diminta_pada) WHERE status = 'menunggu';
CREATE INDEX IF NOT EXISTS piutang_awal_pelanggan_idx ON piutang_awal (pelanggan_id, toko_id);
CREATE INDEX IF NOT EXISTS pembayaran_nota_jenis_idx ON pembayaran (nota_id, jenis);
CREATE INDEX IF NOT EXISTS pembayaran_piutang_awal_idx ON pembayaran (piutang_awal_id) WHERE piutang_awal_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mutasi_stok_barang_qty_idx ON mutasi_stok (barang_id) INCLUDE (qty);   -- index-only stock sums for VKatalog
-- rev 3
CREATE INDEX IF NOT EXISTS mutasi_stok_terbuka_waktu_idx ON mutasi_stok (barang_id, waktu, id) WHERE terbuka AND qty < 0;   -- _selesaikan_stok_minus
CREATE INDEX IF NOT EXISTS mutasi_stok_barang_waktu_idx ON mutasi_stok (barang_id, waktu) INCLUDE (qty);       -- _stok_pada (4.9)
CREATE INDEX IF NOT EXISTS mutasi_stok_barang_tanggal_idx ON mutasi_stok (barang_id, tanggal) INCLUDE (qty, nilai);   -- 8.4
CREATE INDEX IF NOT EXISTS mutasi_stok_membalik_idx ON mutasi_stok (membalik_mutasi_id) WHERE membalik_mutasi_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS penyelesaian_stok_mutasi_idx ON penyelesaian_stok (mutasi_stok_id) WHERE mutasi_stok_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS penyelesaian_stok_barang_tanggal_idx ON penyelesaian_stok (barang_id, tanggal);
CREATE INDEX IF NOT EXISTS pembelian_toko_supplier_nomor_idx ON pembelian (toko_id, supplier_id, nomor_nota_kunci);
CREATE INDEX IF NOT EXISTS alokasi_utang_pembelian_idx ON alokasi_utang_supplier (pembelian_id) WHERE pembelian_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS alokasi_utang_ongkir_idx ON alokasi_utang_supplier (pembagian_ongkir_id) WHERE pembagian_ongkir_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS alokasi_utang_kas_idx ON alokasi_utang_supplier (mutasi_uang_id) WHERE mutasi_uang_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS mutasi_uang_toko_tanggal_idx ON mutasi_uang (toko_id, tanggal);
CREATE INDEX IF NOT EXISTS baris_hitung_opname_barang_idx ON baris_hitung (stok_opname_id, barang_id);
CREATE INDEX IF NOT EXISTS kategori_mutasi_uang_mutasi_idx ON kategori_mutasi_uang (mutasi_uang_id, dibuat_pada);
-- rev 3.1
CREATE INDEX IF NOT EXISTS pembelian_supplier_nomor_idx ON pembelian (supplier_id, nomor_nota_kunci);   -- DOKUMEN_ADA_DI_TOKO_LAIN (4.6 step 6)
CREATE INDEX IF NOT EXISTS pembagian_ongkir_supplier_nomor_idx ON pembagian_ongkir (supplier_id, nomor_tagihan);
CREATE INDEX IF NOT EXISTS mutasi_stok_lapisan_idx ON mutasi_stok (lapisan_stok_id) WHERE lapisan_stok_id IS NOT NULL AND qty < 0;   -- _balik_pembelian step 5b
CREATE INDEX IF NOT EXISTS penyelesaian_stok_lapisan_idx ON penyelesaian_stok (lapisan_stok_id, mutasi_stok_id);   -- _balik_pembelian step 5a
CREATE INDEX IF NOT EXISTS keputusan_ppn_masukan_pembelian_idx ON keputusan_ppn_masukan (pembelian_id, dibuat_pada) WHERE pembelian_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS keputusan_ppn_masukan_ongkir_idx ON keputusan_ppn_masukan (pembagian_ongkir_id, dibuat_pada) WHERE pembagian_ongkir_id IS NOT NULL;
-- rev 3.2
CREATE INDEX IF NOT EXISTS mutasi_stok_barang_dibuat_idx ON mutasi_stok (barang_id, dibuat_pada);   -- VKatalog.diubah_terakhir (8.3, 8.5.2)
```
(The price lookup "newest row at or before a time" uses the unique index `harga_satuan_tingkat_dibuat_uidx`, so it needs no extra index.)

### 2.5 The guard trigger (`0030_penjaga.sql`)

```sql
CREATE OR REPLACE FUNCTION _penjaga() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_kebijakan text   := TG_ARGV[0];                                  -- 'tambah' | 'bebas_tambah' | 'ubah'
  v_boleh     text[] := CASE WHEN TG_NARGS > 1 THEN string_to_array(TG_ARGV[1], ',') ELSE '{}'::text[] END;
  v_kolom     text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'HAPUS_DITOLAK: %', TG_TABLE_NAME USING ERRCODE = 'PT422';
  END IF;
  IF v_kebijakan <> 'bebas_tambah' AND coalesce(current_setting('pos.rutin', true), '') = '' THEN
    RAISE EXCEPTION 'TULIS_LANGSUNG_DITOLAK: %', TG_TABLE_NAME USING ERRCODE = 'PT422';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF v_kebijakan IN ('tambah', 'bebas_tambah') THEN
      RAISE EXCEPTION 'HANYA_TAMBAH: %', TG_TABLE_NAME USING ERRCODE = 'PT422';
    END IF;
    FOR v_kolom IN
      SELECT n.key FROM jsonb_each(to_jsonb(NEW)) AS n
       WHERE n.value IS DISTINCT FROM (to_jsonb(OLD) -> n.key)
    LOOP
      IF NOT (v_kolom = ANY (v_boleh)) THEN
        RAISE EXCEPTION 'KOLOM_TIDAK_BOLEH_DIUBAH: %.%', TG_TABLE_NAME, v_kolom USING ERRCODE = 'PT422';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION _tanpa_truncate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'TRUNCATE_DITOLAK: %', TG_TABLE_NAME USING ERRCODE = 'PT422';
END $$;
```

`0030_penjaga.sql` attaches the triggers with one `DO` block over a literal array of `(tabel, kebijakan, kolom_boleh)`. The column lists are exactly the "Mutable" lists in 2.3:
```sql
-- for each (t, k, c):
EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_penjaga', t);
EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION _penjaga(%L, %L)', t || '_penjaga', t, k, coalesce(c, ''));
EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_tanpa_truncate', t);
EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %I FOR EACH STATEMENT EXECUTE FUNCTION _tanpa_truncate()', t || '_tanpa_truncate', t);
```

Trigger order on one table is alphabetical by name. For `permintaan_aksi` this gives `permintaan_aksi_a_proses` (route B processing, 7.2), then `permintaan_aksi_cek`, then `permintaan_aksi_penjaga`. Every other table has `<t>_cek`, then `<t>_penjaga`.

`periksa_aturan(p_lingkungan text)` (`0990_periksa.sql`; `p_lingkungan` is `'lokal'`, `'latihan'` or `'produksi'`) returns `jsonb {ok boolean, hilang text[]}`. It checks that:
- all 46 tables exist;
- each table has `<t>_penjaga` and `<t>_tanpa_truncate`, enabled (`tgenabled = 'O'`);
- each `<t>_cek` exists where 2.3 defines rules, and `permintaan_aksi_a_proses` exists;
- every function named in sections 3–4 exists;
- every `indexName` in 2.3 and every index in 2.4 exists, and each 2.4 index's `pg_get_indexdef()` equals the expected text;
- the Umum row exists;
- **privileges**: no function in schema `public` is executable by PUBLIC (`has_function_privilege('public', oid, 'EXECUTE')` is false for all); the writer role `firebasewriter_posdb_public` can execute exactly the allowlist of 4.1 "Privileges" and nothing else; `pos_peran_fungsi` (where it exists) can execute only `jalankan_aksi`;
- **environment**: with `'produksi'`, `_jalankan_aksi_pada` does **not** exist; with `'lokal'` or `'latihan'` it exists and is executable only by the owner role.

The expected names are literal arrays in the function. `tests/emu` asserts that it reports `ok: false` right after an emulator restart, before re-applying, if the reconcile removed anything, and `ok: true` after `terapkan-sql`.

---

## 3. Tax settings and the calculation rules

### 3.1 Settings

- Each store has `pengaturan_pajak` rows (2.3.2). The routine uses the row effective on the nota's WIB date and records its id on the nota (`pengaturan_pajak_id`), plus copies of `pkp`, `aturan_pembulatan` and `tarif_ppn_bp`.
- A new row must have `berlaku_mulai >= tanggal_wib(ctx.waktu)`, which means no back-dating (`TANGGAL_BERLAKU_LAMPAU`), with one exception:
- **Back-dated row** [rev 3.1, review R-F3]. `tambah_pengaturan_pajak` with `berlaku_surut true`, role P, with a `pajak_surut` approval decided by `pemilik` (self-approval after the PIN, decision 22; `nilai_banding` 0), and `alasan` (the document, e.g. "SPPKP tgl …"; stored in the row's `catatan`, required when `berlaku_surut`). It is accepted only when all hold, else `PENGATURAN_SURUT_TIDAK_BOLEH {sebab}`: `berlaku_mulai >= toko.mulai_jual − 31`; no `nota` of the store has `tanggal >= berlaku_mulai` (a saved nota is never re-read: its PPN cannot change); no other row of the store has `berlaku_mulai > ` the new one. Saved purchases keep their snapshot (`pkp_pembeli`, `ppn_dapat_dikreditkan`); the answer lists every purchase and freight bill dated on or after `berlaku_mulai` whose snapshot now differs from the row in force (`perlu_keputusan`), and each is settled by `koreksi_pembelian` (which re-reads the settings) or a `keputusan_ppn_masukan` row (2.3.46). Audit row with the whole new row.
- **If the CV's PKP start becomes known only after notas were saved on or after it** (the SPPKP arrives late, or a registration takes effect retroactively), the back-dated row is refused. Then: a normal row from today (`pkp true`); the notas saved in between stay as saved (no PPN); their treatment, and the treatment of the purchases in between, is the consultant's (12.6 #2); purchases are then settled with `keputusan_ppn_masukan` rows as the consultant answers. The app never rewrites a nota.
- Seed rows, entered by `tambah_pengaturan_pajak` at setup:
  - **CV, from 2027-01-01** [rev 3: `pkp` per the CV's PKP status, never assumed]: `pkp true` only if the CV's PKP confirmation is dated on or before 2027-01-01; otherwise this row has `pkp false` and a second row with `pkp true` starts on the confirmation date (owner's note of 6 Dec: akta, NPWP and PKP still in progress; 12.3 #22, 12.4 #16). **This departs from the approved consultant default** (question 1: "from 1 Jan 2027"), which assumed the CV would be PKP by then; the default is now "not PKP until the confirmation date is known", because charging PPN without being PKP is not allowed. What changes while `pkp false`: the CV's nota prints no PPN lines and no "harga sudah termasuk PPN" wording (the same rupiah is charged, 9A-7); Faktur pajak notas are refused (`FAKTUR_TOKO_NON_PKP`), so customers who want one wait for the PKP date; purchases keep the supplier's PPN in cost; the paper nota book ordered on Tue 15 Dec (job 9) must not carry "Harga sudah termasuk PPN" unless the PKP date is known by then (the stamp of job 9 is added once it is). **Go-live input by Wed 30 Dec:** the PKP date or "not yet" (0.1, 11.2 step 3). Other fields: `tarif_ppn_bp 1200`, `11/12`, `harga_termasuk_ppn true`, `urutan_coretax`, `per_baris` for Faktur, `total` for Eceran, `koreksi_bulan_lalu_kurangi_ppn false`, `komisi 50 % / 500 bp`, `kode_transaksi_default '04'`, `ppn_ongkir_dikreditkan false` (consultant Q14).
  - **Store 2, from its `mulai_jual` (the CV's date) [rev 3.14, decision 284; was 2027-02-01]:** `pkp false`, other fields the same.
- The practice copy uses the same values with `berlaku_mulai` set to its first practice day (for the replay of past Toqoo weeks: 2026-11-30, entered through the time-shifted entry, 11.3).
- **The production dress rehearsal (28–30 Dec) uses rehearsal settings**, not these: the CV's `mulai_jual` and a `pengaturan_pajak` row from the first rehearsal day, and `nama_nota` "GLADI - BUKAN NOTA ASLI". After the rehearsal, production is emptied and the real settings above are loaded (11.2). Without this, every rehearsal nota would be refused `BELUM_MULAI_JUAL`.

### 3.2 Integer arithmetic (identical in TypeScript and PL/pgSQL)

Half-up division of integers, symmetric for negatives:

`bagi_bulat(a, b) = sign(a) · floor((2·|a| + b) / (2·b))` for `b > 0`.

- SQL: `bagi_bulat(a numeric, b numeric) RETURNS numeric`. It raises PT422 when `b <= 0` or when an argument is not an integer value. The body is `sign(a) * div(2*abs(a) + b, 2*b)`.
- TS: `bagiBulat(a: bigint, b: bigint): bigint`. The body is `s * ((2n*x + b) / (2n*b))`, with `x = |a|` and `s = sign(a)`.

For a line or nota amount `T` (incl. PPN), the settings give `N` = dpp_pembilang (11), `D` = dpp_penyebut (12) and `bp` = tarif_ppn_bp (1200). `pecah_ppn(T)` gives `{harga_jual HJ, dpp_nilai_lain DPP, ppn PPN, pembulatan P}`:

| Order | Formulas | Property |
|---|---|---|
| `urutan_coretax` (default; consultant Cara B) | `HJ = bb(T·D·10000, D·10000 + N·bp)` (= T×100/111)<br>`DPP = bb(HJ·N, D)`<br>`PPN = bb(DPP·bp, 10000)`<br>`P = T − HJ − PPN` | PPN is always 12 % × DPP; \|P\| ≤ 1 |
| `urutan_brief` | `PPN = bb(T·N·bp, D·10000 + N·bp)` (= T×11/111)<br>`HJ = T − PPN`<br>`DPP = bb(HJ·N, D)`<br>`P = 0` | P is always 0 |
| store not PKP (`pkp = false`) | `HJ = T, DPP = 0, PPN = 0, P = 0` | — |

Checked over every T in 1..5,000,000 (the same counts must come out of the tests, 10.1):
- PPN differs between the orders for 495,496 amounts (9.91 %). HJ and DPP never differ.
- Coretax order: P = +1 for 225,225 amounts and −1 for 270,271; never beyond ±1.
- Brief order: `PPN ≠ bb(DPP·bp, 10000)` for exactly the same 495,496 amounts.

Fixture values:
- T = 4,820,000 → HJ 4,342,342, DPP 3,980,480, PPN 477,658, P 0.
- T = 5,000 → Coretax order HJ 4,505, DPP 4,130, PPN 496, P −1; brief order PPN 495, P 0.

### 3.3 Per line or on the total

- **Faktur pajak** (`dasar_ppn_faktur = 'per_baris'`): each line's `jumlah` is split with `pecah_ppn`. The nota's HJ, DPP, PPN and P are the sums of the lines.
- **Eceran** (`dasar_ppn_eceran = 'total'`):
  1. Split the nota total `T`: `S = pecah_ppn(T)`.
  2. Split each line: `s_i = pecah_ppn(L_i)`.
  3. For each of the four components, the difference `S.x − Σ s_i.x` is added to the **largest line** (largest `jumlah`; ties go to the lowest `no_baris`). The ongkir line counts as a line.
  4. The identity `HJ + PPN + P = jumlah` still holds on every line, because the HJ, PPN and P differences add up to 0 (`S` and every `s_i` satisfy `HJ + PPN + P = amount`). DPP is not part of that identity; its difference is carried the same way.
  5. **Guard.** If the largest line's `harga_jual`, `dpp_nilai_lain` or `ppn` would become negative, the routine refuses `PECAHAN_NEGATIF` (a refusal through `_tolak`, logged; the cashier splits the nota). `pembulatan` is signed by design and is never checked: a one-line Eceran nota of Rp 5,000 keeps `P = −1` [Checked 6 Dec: 5,406 of the amounts 1..100,000 have `P = −1` on one line].
  6. **When the guard cannot fire (proved, and tested in `hitung`).** With `n` lines, every rounding is half up, so `|ΔHJ| ≤ (n+1)/2`, `|ΔDPP| ≤ (11/12 + 1)(n+1)/2 < 0.96(n+1)`, and `|ΔPPN| ≤ (0.12·0.96 + 0.5)(n+1) < 0.62(n+1)` in the Coretax order (`≤ (n+1)/2` in the brief order). For `n ≤ 150` (the payload limit) that is at most 75, 144 and 93, while a line of `jumlah ≥ Rp 1,000` has `HJ ≥ 901`, `DPP ≥ 826`, `PPN ≥ 99`. So **no component goes negative when the largest line's `jumlah` is at least Rp 1,000**. Below that it can: 7 lines of Rp 16 give `PPN −1` (brief order), 40 lines of Rp 16 give `PPN −15` (Coretax order) [Checked 6 Dec: `rev-cek/eceran.mjs`; 200,000 random carts with `n ≤ 150` and a largest line ≥ Rp 1,000 gave no negative].
- `'total'` for Faktur and `'per_baris'` for Eceran are accepted settings and use the same two procedures.

### 3.4 Nota discount

- The discount `D` is spread over the **goods lines only**. [Builder decision] The delivery fee is not discounted. Reason: the proposal discounts the goods sold, and the fee is a separate taxable line; the consultant can be asked.
- `share_i = floor(D · G_i / ΣG)`, where `G_i` is the line's `bruto`. The leftover `D − Σ share_i` goes to the line with the largest `G_i` (ties: lowest `no_baris`).
- `jumlah_i = G_i − share_i`, which must be `>= 0`, else `DISKON_TIDAK_VALID`.
- Refused unless `0 <= D <= ΣG`.

### 3.5 Delivery fee

`ongkir > 0` becomes its own last line:
- `jenis_baris 'ongkir'`, `nama_barang 'Ongkos kirim'`, `qty 1`, `harga_satuan = ongkir`, `sumber_harga 'ongkir'`;
- it carries PPN like any line (consultant default: the fee is taxable);
- no stock.

### 3.6 Shared pure functions (`packages/hitung` ↔ `0100_hitung.sql`)

**Integer rules on both sides** (so TS and SQL cannot drift):
- TS money arithmetic is `bigint` from input to output inside `packages/hitung`. Public functions take and return `number` only at the boundary, after checking `Number.isSafeInteger`. No `Math.round`, `Math.floor` or float division anywhere in `packages/hitung` (lint): `Math.round(-2.5)` is `−2` while `bagi_bulat(-5, 2)` is `−3` [Checked 6 Dec].
- Quantities are parsed from their decimal string into integer thousandths (`"0.034"` → `34n`), never through `Number` or `parseFloat` (`0.03423*1e5` is `3422.9999999999995` in JavaScript).
- SQL does products in `numeric`, never `bigint` (`3100000000::bigint * 3100000000` overflows). `bagi_proporsional` computes `jumlah · bobot_i` in `numeric`.
- Money inputs are capped at `9 000 000 000 000`, so every product of two money-sized factors still fits in `numeric` exactly and in a `bigint` result after division.

| TS (`packages/hitung`) | SQL | I/O |
|---|---|---|
| `bagiBulat(a: bigint, b: bigint): bigint` | `bagi_bulat(a numeric, b numeric) RETURNS numeric` | 3.2 |
| `pecahPpn(jumlah: number, pajak: PajakNota): PecahanPpn` | `pecah_ppn(p_jumlah bigint, p_pajak jsonb) RETURNS jsonb` | `pajak` = `{pkp, aturan_pembulatan, tarif_ppn_bp, dpp_pembilang, dpp_penyebut}`; returns `{harga_jual, dpp_nilai_lain, ppn, pembulatan}` |
| `bagiProporsional(jumlah: number, bobot: string[]): number[]` | `bagi_proporsional(p_jumlah bigint, p_bobot numeric[]) RETURNS bigint[]` | Weights ≥ 0 with at most 8 decimals [rev 3.4; 5 before], given as decimal strings in TS; both sides scale them to integers ×10^8 first, so the floor is exact (one scale for every weight, so 5-decimal weights get the same shares as before). Floor shares, leftover to the largest weight (ties: lowest index) |
| `hitungNota(m: MasukanHitungNota): HasilHitungNota` | `hitung_nota(p_masukan jsonb) RETURNS jsonb` (IMMUTABLE) | Below |

`hitung_nota` input (JSON, snake_case, identical on both sides):
```json
{
  "pajak": { "pkp": true, "aturan_pembulatan": "urutan_coretax", "tarif_ppn_bp": 1200,
             "dpp_pembilang": 11, "dpp_penyebut": 12,
             "dasar_ppn_faktur": "per_baris", "dasar_ppn_eceran": "total" },
  "jenis_nota": "eceran",
  "baris": [ { "qty": "2", "harga_satuan": 150000 } ],
  "diskon": 0,
  "ongkir": 0
}
```

Output:
```json
{
  "subtotal": 300000, "diskon": 0, "ongkir": 0, "total": 300000,
  "harga_jual": 270270, "dpp_nilai_lain": 247748, "ppn": 29730, "pembulatan": 0,
  "baris": [ { "no_baris": 1, "jenis_baris": "barang", "qty": "2.000", "harga_satuan": 150000,
               "bruto": 300000, "diskon_bagian": 0, "jumlah": 300000,
               "harga_jual": 270270, "dpp_nilai_lain": 247748, "ppn": 29730, "pembulatan": 0 } ]
}
```
(Example values computed with the Coretax order.)

Algorithm:
1. Validate. `baris` is 1..150 entries. `qty` matches `^[0-9]{1,11}(\.[0-9]{1,3})?$` and is > 0. `harga_satuan` is an integer, 0..9e12. `diskon` and `ongkir` are integers ≥ 0.
2. `qty_milli = qty × 1000` (exact integer). `bruto_i = bb(qty_milli · harga_satuan, 1000)`. `subtotal = Σ bruto`.
3. Discount shares (3.4). `jumlah_i = bruto_i − share_i`.
4. Append the ongkir line (3.5) if `ongkir > 0`.
5. `total = subtotal − diskon + ongkir`. It must be > 0 (`TOTAL_TIDAK_VALID`). [Builder decision] Reason: a payment row needs `jumlah > 0`, and a zero-total sale has no business meaning in the sources.
6. Split per 3.3, using the basis that matches `jenis_nota`.
7. Nota components = Σ line components. Check `harga_jual + ppn + pembulatan = total`.

Errors: TS throws `GalatHitung(kode)`. SQL calls `_tolak(kode)`. Both use the same codes: `QTY_TIDAK_VALID`, `HARGA_TIDAK_VALID`, `DISKON_TIDAK_VALID`, `ONGKIR_TIDAK_VALID`, `TOTAL_TIDAK_VALID`, `BARIS_KOSONG`, `BARIS_TERLALU_BANYAK`, `PECAHAN_NEGATIF`.

TS-only now, SQL in their phase [Builder decision; reason: Phase 1 does not use them in SQL; the purchase arithmetic of fixture 4 has its SQL twin `hitung_pembelian` with `bagi_proporsional` (3.7, rev 3), so only the TS helpers below stay TS-only]. These exist so that all 9 fixtures are tests:
- `hargaSebelumPpn(total)` = `bb(total·100, 111)`, for purchases (fixtures 4, 5);
- `ongkosAngkut(volume_milli, tarif_per_m3, biaya_tetap)`;
- `bagiOngkosAngkut(ongkos, volumes[])` = `bagiProporsional`;
- `biayaPerLembar(bagian, qty)` = `bb`;
- `marginPermil(hargaJual, modal)` = `bb((hj − modal)·1000, hj)`;
- `grossUpKomisi(diterima, tarifBp)` = `{bruto: bb(diterima·10000, 10000 − tarifBp), pph: bruto − diterima}`;
- `ppnBulanan(keluaran[], masukan)`;
- `pphBadanFasilitas(peredaran, pkp)`: share `bb(pkp·4_800_000_000, peredaran)` at 11 %, the rest at 22 %.

### 3.7 Purchases, freight split, settlement and stock value [rev 3]

All in whole rupiah, with `bagi_bulat` (bb) and `bagi_proporsional` of 3.2 and 3.6. Quantities in thousandths (`qty_milli`). The numbers below were run on local PostgreSQL 16 [Checked 6 Dec: `scratchpad/modul/02_fikstur4.sql`, `03_fifo.sql`, `04_jalankan.sql`, `05_balik_beli.sql`; outputs in `04_hasil.txt`, `05_hasil.txt`].

**Purchase line split (per line, like a Faktur pajak).** The supplier's faktur is per line, so each purchase line is split on its own and the purchase totals are the sums. [Builder decision] Reason: the input PPN that is credited is the faktur's, which Coretax computes per line. The parameters (`tarif_ppn_bp`, `dpp_pembilang`/`dpp_penyebut`, `aturan_pembulatan`) are the buying store's `pengaturan_pajak` row in force on `tanggal_nota` (or its earliest row), also when that row has `pkp = false`: a non-PKP buyer still pays the supplier's PPN. Let `L = jumlah` of the line:

| Supplier PKP | Prices typed | `harga_jual` (HJ) | `dpp_nilai_lain` | `ppn` | `pembulatan` | payable |
|---|---|---|---|---|---|---|
| yes | incl. PPN | `pecah_ppn(L)` with `pkp = true` (3.2) | from `pecah_ppn` | from `pecah_ppn` | from `pecah_ppn` | `L` |
| yes | excl. PPN | `L` | `bb(L·N, D)` | `bb(DPP·bp, 10000)` | 0 | `L + ppn` |
| no | either | `L` | 0 | 0 | 0 | `L` |

**Cost basis.** `ppn_dapat_dikreditkan = supplier_pkp AND pkp_pembeli` (the buying store's `pkp` on `tanggal_nota`). The line's `dasar_biaya` is HJ when it is true, otherwise the whole payable amount (PPN that cannot be credited is part of the cost). [rev 3.1] The same flag decides the credit when the faktur is received (2.3.33), so a document's PPN is either cost or credit, never both and never neither; a disagreement between the invoice date and the faktur date (around a PKP start) is flagged `PKP_TANGGAL_BEDA` and resolved by a dated `keputusan_ppn_masukan` row (2.3.46). Example: fixture 4 dated 28 Jan 2027 with the CV's `pkp true` row from 1 Feb and the faktur dated 2 Feb: `dasar_biaya` 34,820,000 (PPN 3,450,631 in cost), `faktur_masukan.dapat_dikreditkan` false with `PKP_TANGGAL_BEDA`; if the consultant allows the credit, a `dikreditkan` row of 3,450,631 lowers that day's cost and the recap credits it. `biaya_satuan = bb(dasar_biaya·1000, qty_milli_dasar)` per base unit, half up. `pembulatan_nilai = dasar_biaya − bb(qty_dasar·1000·biaya_satuan, 1000)`.

**Freight split** (proposal 6 point 4; `simpan_pembagian_ongkir`, 4.6). `nilai_dibagi` is split with `bagi_proporsional` over the weights (floor, leftover rupiah to the largest weight, ties to the lowest line). Weight by `metode`: `volume` = `qty_dasar × barang.volume_m3` (up to 8 decimals; refused if the volume is missing); `nilai` = `dasar_biaya`; `qty` = `qty_dasar`. Per line `ongkir_satuan = bb(bagian·1000, qty_milli_dasar)` and `pembulatan_nilai = bagian − bb(qty_dasar·1000·ongkir_satuan, 1000)`. The weights stay exact: a `qty_dasar` with up to 3 decimals times a 5-decimal volume has at most 8 decimals, the scale `bagi_proporsional` uses [rev 3.4]. So a meter item bought in tenths (2.1 rule 7) is split like any other line; `bagiOngkir` no longer refuses it (it refused `QTY_HARUS_BULAT` while `bagi_proporsional` took 5 decimals; 12.3 #19 is closed). Example (10.1): 1,000 split by volume over 12.3 × 0.04465 = 0.549195 and 1 × 0.03423 gives 942 and 58; `ongkir_satuan` 77 and 58; `pembulatan_nilai` −5 and 0.

**Modal** (cost per base unit with freight) = `biaya_satuan + Σ ongkir_satuan` of the line's freight rows. The layer holds it as `biaya_satuan + biaya_tambahan` (2.3.19). [Builder decision] Goods and freight are each rounded once per base unit, then added, exactly as fixture 4 writes "188,288 + 31,415 = 219,703". Rounding the sum once gives the same modal on fixture 4 (219,703 and 187,146) but would hide the two remainders that proposal 6 point 5 wants posted.

**Fixture 4, as run** (Coretax order; CV PKP; supplier PKP; prices incl. PPN):

| Line | Qty | Amount | HJ | DPP nilai lain | PPN | P | `biaya_satuan` | goods remainder |
|---|---|---|---|---|---|---|---|---|
| 1 (15 mm) | 80 | 16,720,000 | 15,063,063 | 13,807,808 | 1,656,937 | 0 | 188,288 | +23 |
| 2 (11.5 mm) | 100 | 18,100,000 | 16,306,306 | 14,947,447 | 1,793,694 | 0 | 163,063 | +6 |
| Total | | 34,820,000 | **31,369,369** | 28,755,255 | **3,450,631** | 0 | | **+29** |

The per-line sums equal the fixture's figures on the total (`bb(34,820,000·100, 111)` = 31,369,369; PPN 3,450,631).

| Freight 6.995 × 700,000 + 25,000 = 4,921,500, by volume | Weight (m3) | Share | `ongkir_satuan` | Modal | Layer value | freight remainder |
|---|---|---|---|---|---|---|
| Line 1 | 80 × 0.04465 = 3.57200 | 2,513,167 (floor 2,513,166 + leftover 1) | 31,415 | **219,703** | 17,576,240 | −33 |
| Line 2 | 100 × 0.03423 = 3.42300 | 2,408,333 | 24,083 | **187,146** | 18,714,600 | +33 |
| Total | 6.99500 | 4,921,500 | | | **36,290,840** | **0** |

Money paid before PPN 31,369,369 + 4,921,500 = 36,290,869 = stock value 36,290,840 + rounding 29 (`pembelian.pembulatan_nilai` 29 + `pembagian_ongkir.pembulatan_nilai` 0). With the exact sheet volumes (1.22 × 2.44 × 0.015 and × 0.0115, not stored to 5 decimals) the per-sheet freight would be 31,414 and 24,084 instead, which is why `barang.volume_m3` is stored to 5 decimals (proposal 6 point 4). Fixture 5 (Retur ke supplier, Phase 2) from the same layer: 4 × 219,703 = 878,812; document before PPN `bb(836,000·100, 111)` = 753,153; freight part 878,812 − 753,153 = **125,659** (not 4 × 31,415 = 125,660).

**Effective cost of a layer** = `biaya_satuan + biaya_tambahan`. Every outflow (sale, adjustment, count, purchase reversal) is valued at the effective cost at that moment, and every return into a layer (Koreksi, Batalkan, the unsettling of a settlement) is valued at the layer's effective cost **now**, not at the original movement's cost. That one rule keeps `money paid = stock value + HPP + rounding` when freight arrives between a sale and its reversal.

**Settlement of sales below zero** (`_selesaikan_stok_minus`, 4.7). Whenever a layer gains quantity (purchase, adjustment or count plus, a reversal into a layer, an opening load), the open movements of that item with quantity still uncovered are settled oldest first (`waktu`, then `id`) against the layers with `qty_sisa > 0` in FIFO order: a `penyelesaian_stok` row `stok_minus` with `nilai_hpp = q·(true − provisional)`, and the layer's `qty_sisa` falls by `q`. The nota line is never touched. So the k-th unit sold always costs the k-th unit received (FIFO), whatever the order in which sales and purchases were entered.

**Late freight** (`ongkir_susulan`): the layer's consumed part `s = qty_masuk − qty_sisa` gets `s·f` as HPP, the part in stock gets `qty_sisa·f` as stock value, and `biaya_tambahan` rises by `f`. **[rev 3.8]** (decision 219) In whole rupiah the layer's whole share `bb(qty_masuk·1000·f, 1000)` is posted once and split: `nilai_stok = bb(qty_sisa·1000·f, 1000)`, `nilai_hpp` = the share − `nilai_stok`. With whole units this is exactly `s·f` and `qty_sisa·f`; with a fractional quantity (2.1 rule 7) two separately rounded parts could add up to a rupiah more or less than the share (1.0 m bought, 0.5 m sold, `f` = 1: 1 + 1 = 2 for a 1-rupiah bill), which no rounding row records, so money paid ≠ stock value + HPP + rounding. The reversal (`balik_ongkir_susulan`) takes the same whole share off, split at the quantities of its own moment.

**Reversal of a wrong purchase** (`_balik_pembelian`, 4.6) [rev 3.1, review R-E4]: before a line's layer L is emptied, everything that still uses L is taken off it: (a) every settlement L made for an open movement is undone (`balik_stok_minus`), so that movement is open again; (b) every outgoing movement that took units straight from L (a sale, an adjustment, a count) is moved off L by a `pindah_lapisan` pair: `+q` back into L reversing it, and a new **open** movement `−q` that carries the same nota line (or adjustment) at L's effective cost. L then holds all it received and is emptied in full (`balik_pembelian`). Nothing points to L afterwards, so a later Koreksi or Batalkan of those sales can never put units back into a reversed purchase's layer; the reopened and moved quantities are settled oldest first by the next layers, as any sale below zero.

**What the runs showed** (one item, whole units, integer costs; the mini model in `03_fifo.sql` follows 4.7 exactly):
- 1,500 random sequences of 40 events (purchases, sales above and below zero, late freight on a random past layer), each closed with a final purchase so nothing stays open: HPP and stock value equal the FIFO oracle ("k-th unit sold takes the k-th unit received at its final cost") in **1,500 of 1,500**; money paid = stock value + HPP in 1,500; Σ ledger quantity = Σ `qty_sisa` and `0 <= qty_sisa <= qty_masuk` in 1,500.
- 1,500 sequences that also reverse random earlier sales (Batalkan): money paid = stock value + HPP, and ledger value (Σ `mutasi_stok.nilai` + Σ `penyelesaian_stok.nilai_stok`) = layer value, in **1,500 of 1,500**.
- Worked example: layer 10 @ 100,000; one sale of 15 (10 from the layer, 5 open at provisional 100,000); purchase 20 @ 120,000 → settlement 5 units, `nilai_hpp` +100,000; HPP 1,600,000 = FIFO 10 × 100,000 + 5 × 120,000; stock 15 × 120,000 = 1,800,000. Then late freight 3,000 per unit on the 120,000 layer → `ongkir_susulan` qty 5, HPP +15,000, stock +45,000 (money 3,460,000 = 1,845,000 + 1,615,000). Then Batalkan of the sale → the 10 units return to layer 1 at 100,000, the settlement is undone at the layer's effective cost now (`balik_stok_minus` −5, HPP −115,000), the open part is reversed at its provisional cost → HPP 0, stock 30 units worth 3,460,000 = money paid.
- Wrong purchase 10 @ 100,000 (true price 120,000), 4 sold, purchase reversed [rev 3.1, re-run with the revised reversal, `scratchpad/modul/06_balik_beli_v2.sql`, `07_jalankan_v2.sql`, output `07_hasil_bersih.txt`]: the sale's 4 units move off the layer (`pindah_lapisan` +4 and open −4 at 100,000), the layer goes out whole (−10); stock −4 with HPP 400,000 provisional; re-entered 10 @ 120,000 → settlement of the 4 open units +80,000 → HPP 480,000 = 4 × 120,000, stock 6 × 120,000 = 720,000, money 1,200,000.
- The review's case (R-E4): buy 2 @ 90; sell 6 (4 open); buy 10 @ 100 (wrong; settles the 4); reverse it; re-enter 10 @ 120; Batalkan of the sale → the reversed layer holds 0, HPP 0, stock 2 × 90 + 10 × 120 = 1,380 = money (version 3 gave 4 units left in the reversed layer at 100, HPP 80, stock 1,300). The direct path (buy 10 @ 100, sell 2 from it, reverse, re-enter 10 @ 120, Batalkan) → HPP 0, stock 1,200 = money.
- 1,500 random sequences with purchase reversals (with and without re-entry) and no sale cancellations: after **every** step money = stock value + HPP, ledger value = layer value, Σ ledger quantity = Σ `qty_sisa` − Σ open, no reversed layer holds stock and nothing live points to one, in **1,500 of 1,500**; after a closing purchase HPP and stock value equal the FIFO oracle over the layers of purchases not reversed in **1,500 of 1,500**.
- 1,500 random sequences with purchase reversals interleaved with sale cancellations: the same checks after every step in **1,500 of 1,500**; then every remaining sale is cancelled: HPP = 0 and stock value = Σ received × effective cost of the live layers = money, in **1,500 of 1,500**.

**Stock count arithmetic** (4.9): difference = counted − system stock at the time of counting; it is posted at approval. Example: counted 47 at 10:00 when the system had 50; 3 sold at 11:00; approved at 16:00 with system 47 → movement −3 → 44 = what is on the shelf (47 − 3).

---

## 4. Routines

### 4.1 Conventions

- **One action = one PL/pgSQL body function** `_aksi_<aksi>(ctx jsonb, m jsonb) RETURNS jsonb`. The body returns `{"data": {...}, "peringatan": [...]}`, or refuses with `_tolak`. Each body starts with the membership and role check `_cek_pemanggil(ctx)`.
- **Public entry per action** (tools and tests; owner role only; routes A and C call the generic `jalankan_aksi`):

  `<aksi>(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`, whose body is `SELECT jalankan_aksi('<aksi>', p_uid, p_toko, p_kunci, p_muatan)`.

  Example: `simpan_nota(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`.
- **Generic entries:**
  - `jalankan_aksi(p_aksi text, p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`. Jalur is `'C'` when the login (`session_user`) is not a superuser and `pg_has_role(session_user, 'pos_peran_fungsi', 'USAGE')` (route C's login, an inheriting member as a plain GRANT makes it), else `'A'`. No session setting is read: a GUC is not a gate. [rev 3.5] `USAGE`, not `MEMBER` (decision 169): on PostgreSQL 16 a non-superuser CREATEROLE login that creates the group role becomes an implicit member WITH ADMIN OPTION but INHERIT and SET false, which `MEMBER` counts, so the pipeline's setup login (Cloud SQL has no superuser) would be labelled `'C'`. The pipeline must therefore not set `createrole_self_grant` to include `inherit`, which would make that login an inheriting member again. A superuser (the local tests and the emulator connect as one) is never `'C'`, because `pg_has_role` is true for a superuser and any role. The label is audit only: routes A and C allow the same actions.
  - `jalankan_aksi_server(...)`, same arguments. Jalur is `'S'`. It is called only from `server.gql` NO_ACCESS operations (7.4).
  - `jalankan_aksi_pipa(...)`, same arguments. Jalur is `'T'`, with `now()`. For the pipeline tools (`muat_saldo_awal`, setup). EXECUTE is held by the owner role only.
  - `_jalankan_aksi_pada(p_waktu timestamptz, p_aksi, p_uid, p_toko, p_kunci, p_muatan) RETURNS jsonb`. Jalur is `'T'`, with the given time. It lives in `db/latihan/9000_waktu_uji.sql`, so it exists only locally, in tests and on the practice copy, never in production; EXECUTE is held by the owner role only. See section 9.
- `jalankan_aksi`, `jalankan_aksi_server`, `jalankan_aksi_pipa`, `_permintaan_aksi_proses` (the route B trigger) and the public entries are `SECURITY DEFINER SET search_path = public, pg_temp`, owned by `firebaseowner_posdb_public`. Reason: callers hold EXECUTE on the entry only, never on the bodies or the tables' write paths.
- **Privileges** (`0980_hak.sql`, re-applied on every run, after every function file) [Checked 6 Dec: PostgreSQL grants EXECUTE to PUBLIC by default, and the Firebase CLI grants the writer role EXECUTE on all functions]:
  1. `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, firebasewriter_posdb_public, firebasereader_posdb_public;` and `ALTER DEFAULT PRIVILEGES FOR ROLE firebaseowner_posdb_public IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;`.
  2. Writer-role allowlist (the role SQL Connect runs as): `jalankan_aksi`, `jalankan_aksi_server`, and the functions used inside `@view` SQL: `tanggal_wib`, `bagi_bulat`, `_saldo_tempo`, `_iso`; rev 3.1 (review R-E3), the read-only helpers the 8.4 views call: `_sisa_utang`, `_sisa_terbuka`, `_stok_pada`, `_biaya_terakhir`, `_baris_hitung_berlaku`, `_nilai_fifo_pratinjau`, `_status_opname`, `_kredit_ppn_efektif`; [rev 3.48] (decision 333) `_selisih_faktur` (`VCekFaktur`). Each of these is `STABLE`, SECURITY INVOKER, takes no lock (no `FOR UPDATE`), writes nothing and reads only tables the writer can already read, so granting it opens nothing new. Nothing else: route B's trigger is SECURITY DEFINER, and a trigger fires without EXECUTE on its function [Checked 6 Dec]. **Lint** (`lint.test.ts`): every function called inside any `@view(sql:)` of `schema.gql` is on this list, every function on this list is `STABLE` or `IMMUTABLE` and contains no `FOR UPDATE`, `INSERT`, `UPDATE` or `DELETE`; `periksa_aturan` and `acl.test.ts` check the same list.
  3. `pos_peran_fungsi` (a NOLOGIN group role created by the pipeline's setup step; route C's IAM user is made a member): `USAGE ON SCHEMA public` and `EXECUTE ON FUNCTION jalankan_aksi(text, text, uuid, uuid, jsonb)` only. No table rights.
  4. The reader role, PUBLIC and any other login: nothing.
  5. `pasang_awal`, `jalankan_aksi_pipa`, `_jalankan_aksi_pada`, `periksa_aturan` and every body, helper and per-action entry: owner role only (the per-action entries exist for tools and tests).

  `periksa_aturan` checks the result (2.5), and `db/tests/acl.test.ts` proves it (10.2).
- **ctx** is a jsonb object built by `_proses_aksi`: `{waktu, tanggal, jalur, aksi, uid, toko_id, kunci, permintaan_id}`. [Builder decision] jsonb, not a composite type. Reason: unknown reconcile behaviour for custom types.
- **No routine body reads the clock.** `now()`, `current_date`, `localtimestamp` and `clock_timestamp()` appear only in `jalankan_aksi`, `jalankan_aksi_server`, `jalankan_aksi_pipa`, the route B trigger, the duration measurement in `_proses_aksi`, and the view SQL (`tanggal_wib(now())` for "today" columns). `db/tests/lint.test.ts` scans `db/migrations/*.sql` and enforces this.
- **Instants in answers** are written by `_iso(p timestamptz) RETURNS text` = `to_char(p AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`, never by `to_jsonb(timestamptz)`, whose text depends on the session TimeZone (a route C or tool session in Asia/Jakarta would print `+07:00`).

### 4.2 The envelope: `_proses_aksi`, idempotency, refusals, logging

Answer envelope (the same on every route):
```json
{ "ok": true, "kode": "OK", "pesan": "Berhasil disimpan", "aksi": "simpan_nota",
  "kunci": "6f1c…", "ulangan": false, "ref_galat": null,
  "data": { … }, "rincian": null, "peringatan": [ { "kode": "STOK_MINUS", "pesan": "…", "rincian": { … } } ] }
```
- Refusal: `ok false`, `kode` from Appendix A, Indonesian `pesan`, `ref_galat` = the `daftar_galat.id`, `data null`, and `rincian` = details (for example `{kolom}` or the stock shortage).
- Money is a JSON integer. Quantities are strings with 3 decimals. UUIDs are strings with dashes. Dates are `YYYY-MM-DD`. Instants are `_iso()` text, always `YYYY-MM-DDTHH:MM:SS.mmmZ` (4.1).

```sql
CREATE OR REPLACE FUNCTION _proses_aksi(
  p_id uuid, p_waktu timestamptz, p_jalur text, p_aksi text,
  p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb
) RETURNS permintaan_aksi LANGUAGE plpgsql AS $$
DECLARE
  r permintaan_aksi; v_lama permintaan_aksi; ctx jsonb; v_hasil jsonb;
  v_kode text; v_pesan text; v_hint text; v_state text; v_detail text; v_konteks text;
  v_mulai timestamptz := clock_timestamp(); v_ref uuid; v_rincian jsonb;
BEGIN
  r.id := p_id; r.kunci := p_kunci; r.toko_id := p_toko; r.aksi := coalesce(p_aksi, '');
  r.muatan := coalesce(p_muatan, 'null'::jsonb); r.uid_pemanggil := coalesce(p_uid, '');
  r.jalur := p_jalur; r.dibuat_pada := p_waktu;
  PERFORM set_config('pos.rutin', coalesce(p_aksi, '?'), true);
  PERFORM set_config('lock_timeout', '5s', true);   -- a lock wait becomes 55P03 -> SIBUK, caught and logged;
                                                    -- a statement_timeout (57014) is NOT catchable [Checked 6 Dec]

  -- 1. envelope checks (no lock needed; a refusal here is logged like any other)
  v_kode := CASE
    -- [rev 3.10] (decision 237) kirim_hitung 393,216 bytes, every other action 262,144;
    -- [rev 3.21] (decision 291) kirim_hitung_pc the same
    WHEN p_muatan IS NOT NULL
         AND octet_length(p_muatan::text) > CASE WHEN p_aksi IN ('kirim_hitung', 'kirim_hitung_pc') THEN 393216 ELSE 262144 END
      THEN 'MUATAN_TERLALU_BESAR'
    WHEN p_kunci IS NULL OR p_toko IS NULL OR p_aksi IS NULL
         OR p_muatan IS NULL OR jsonb_typeof(p_muatan) <> 'object' THEN 'MUATAN_TIDAK_VALID'
    WHEN coalesce(p_uid, '') = ''                    THEN 'PENGGUNA_TIDAK_DIKENAL'
    WHEN NOT _aksi_dikenal(p_aksi)                   THEN 'AKSI_TIDAK_DIKENAL'
    WHEN NOT (p_jalur = ANY (_jalur_boleh(p_aksi)))  THEN 'JALUR_TIDAK_BOLEH'
  END;

  IF v_kode IS NULL THEN
    -- 2. key lock and replay: only an 'ok' answer is final
    IF NOT pg_try_advisory_xact_lock(7101, hashtext(p_kunci::text)) THEN   -- [rev 3.5] a wait under
      PERFORM pg_advisory_xact_lock(7101, hashtext(p_kunci::text));         -- REPEATABLE READ is 40001 (below)
      IF current_setting('transaction_isolation') <> 'read committed' THEN
        RAISE EXCEPTION USING ERRCODE = 'serialization_failure', MESSAGE = 'could not serialize access: the same key was in flight';
      END IF;
    END IF;
    SELECT * INTO v_lama FROM permintaan_aksi WHERE kunci_tetap = p_kunci;
    IF FOUND THEN
      IF v_lama.aksi = p_aksi AND v_lama.toko_id = p_toko
         AND v_lama.uid_pemanggil = p_uid AND v_lama.muatan = p_muatan THEN
        r.hasil := 'ulangan'; r.kode := 'OK';
        r.jawaban := v_lama.jawaban || jsonb_build_object('ulangan', true);
      ELSE
        v_kode := 'KUNCI_SUDAH_DIPAKAI'; r.hasil := 'kunci_bentrok';
      END IF;
    END IF;
  END IF;

  IF v_kode IS NULL AND r.hasil IS NULL THEN
    ctx := jsonb_build_object('waktu', p_waktu, 'tanggal', tanggal_wib(p_waktu), 'jalur', p_jalur,
             'aksi', p_aksi, 'uid', p_uid, 'toko_id', p_toko, 'kunci', p_kunci, 'permintaan_id', p_id);
    -- 3. inner block = subtransaction: any refusal or error undoes every write of the action,
    --    including the nota counter, so numbers stay gap-free
    BEGIN
      v_hasil := _jalankan_badan(ctx, p_muatan);       -- static CASE over p_aksi -> _aksi_<aksi>(ctx, m)
      r.hasil := 'ok'; r.kode := 'OK'; r.kunci_tetap := p_kunci;
      r.jawaban := jsonb_build_object('ok', true, 'kode', 'OK', 'pesan', pesan_kode('OK'),
        'aksi', p_aksi, 'kunci', p_kunci, 'ulangan', false, 'ref_galat', NULL,
        'data', v_hasil -> 'data', 'rincian', NULL,
        'peringatan', coalesce(v_hasil -> 'peringatan', '[]'::jsonb));
    EXCEPTION
      WHEN SQLSTATE 'PT400' THEN
        GET STACKED DIAGNOSTICS v_kode = MESSAGE_TEXT, v_pesan = PG_EXCEPTION_DETAIL, v_hint = PG_EXCEPTION_HINT;
        r.hasil := 'ditolak';
        v_rincian := _jsonb_aman(v_hint);   -- NULL for '' ; {"teks": hint} if the hint is not valid JSON; never raises
      WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_pesan = MESSAGE_TEXT,
                                v_detail = PG_EXCEPTION_DETAIL, v_konteks = PG_EXCEPTION_CONTEXT;
        IF v_state LIKE '40%' THEN RAISE; END IF;      -- deadlock/serialization: whole request fails, device resends
        r.hasil := 'galat'; v_kode := _kode_dari_sqlstate(v_state);
        v_rincian := jsonb_build_object('sqlstate', v_state, 'message', v_pesan, 'detail', v_detail, 'context', v_konteks);
        v_pesan := NULL;
    END;
  END IF;

  -- 4. refusals and errors: logged at the OUTER level, so the log row survives
  IF v_kode IS NOT NULL THEN
    r.hasil := coalesce(r.hasil, 'ditolak'); r.kode := v_kode;
    v_pesan := coalesce(v_pesan, pesan_kode(v_kode), 'Terjadi kesalahan (' || v_kode || ')');   -- pesan is NOT NULL
    IF v_kode IN ('MUATAN_TIDAK_VALID', 'MUATAN_TERLALU_BESAR', 'PENGGUNA_TIDAK_DIKENAL',
                  'BUKAN_ANGGOTA', 'TOKO_TIDAK_DIKENAL', 'AKSI_TIDAK_DIKENAL') THEN
      r.muatan := _muatan_stub(p_muatan);   -- {"dibuang": true, "ukuran": n, "sha256": hex}; no copy kept (2.3.26)
    END IF;
    v_ref := _catat_galat(coalesce(_m_uuid_aman(v_rincian, 'toko_id'), p_toko), p_uid, p_aksi, p_kunci, p_jalur,
               CASE WHEN r.hasil = 'galat' THEN 'galat' ELSE 'penolakan' END,
               v_kode, v_pesan, v_rincian, v_state, r.muatan, p_id, p_waktu);   -- a store-2 refusal inside a two-store cart is logged on store 2
    r.ref_galat := v_ref;
    r.jawaban := jsonb_build_object('ok', false, 'kode', v_kode, 'pesan', v_pesan, 'aksi', p_aksi,
      'kunci', p_kunci, 'ulangan', false, 'ref_galat', v_ref, 'data', NULL,
      'rincian', CASE WHEN r.hasil = 'galat' THEN NULL ELSE v_rincian END,   -- error internals stay in daftar_galat
      'peringatan', '[]'::jsonb);
  END IF;

  r.durasi_ms := (extract(epoch FROM clock_timestamp() - v_mulai) * 1000)::int;
  r.selesai_pada := p_waktu + (clock_timestamp() - v_mulai);
  PERFORM set_config('pos.rutin', '', true);
  RETURN r;
END $$;
```

```sql
CREATE OR REPLACE FUNCTION jalankan_aksi(p_aksi text, p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r permintaan_aksi; v_jalur text := 'A';
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pos_peran_fungsi')
     AND NOT coalesce((SELECT rolsuper FROM pg_roles WHERE rolname = session_user), false) THEN
    IF pg_has_role(session_user, 'pos_peran_fungsi', 'USAGE') THEN v_jalur := 'C'; END IF;   -- [rev 3.5] USAGE, 4.1
  END IF;
  r := _proses_aksi(gen_random_uuid(), now(), v_jalur, p_aksi, p_uid, p_toko, p_kunci, p_muatan);
  PERFORM set_config('pos.sisip_internal', r.id::text, true);
  INSERT INTO permintaan_aksi SELECT r.*;                -- the request record for routes A and C
  PERFORM set_config('pos.sisip_internal', '', true);
  RETURN r.jawaban;
END $$;
```
`jalankan_aksi_server` and `jalankan_aksi_pipa` are the same with a fixed jalur `'S'` and `'T'`; `_jalankan_aksi_pada` is the same with jalur `'T'` and `p_waktu` in place of `now()`. Where `pos_peran_fungsi` does not exist (local, emulator), `pg_has_role` is guarded by a `pg_roles` lookup and the jalur is `'A'`. `pos.sisip_internal` only lets `jalankan_aksi`'s own insert skip the route B processing; setting it by hand gains nothing, because such a row is then stored unprocessed and fails `_cek_permintaan_aksi` (`hasil`, `kode`, `jawaban` NOT NULL).

- `_kode_dari_sqlstate(s)`:

  | SQLSTATE | Code |
  |---|---|
  | `23505`, `23503` | `BENTROK_DATA` |
  | `22P02`, `22003`, `22023`, `22007`, `22008`, `2202E`, `42804` | `MUATAN_TIDAK_VALID` |
  | `PT422` | `ATURAN_DILANGGAR` |
  | `55P03` (the 5 s `lock_timeout` of `_proses_aksi`) | `SIBUK` |
  | anything else | `GALAT_SISTEM` |

  A statement timeout (57014) is not catchable in PL/pgSQL, so it is a **request failure** (6.1): nothing is logged in the database, and the device resends the same key. The route C function and the trial kit log it on their side. There is no `WAKTU_HABIS` database code.

- `_jalankan_badan(ctx, m)` is a static `CASE ctx->>'aksi' WHEN 'simpan_nota' THEN _aksi_simpan_nota(ctx, m) … END`. There is no dynamic SQL. An action listed in `_aksi_dikenal` whose body does not exist yet gives `_tolak('AKSI_BELUM_TERSEDIA')`.
- **Why only `ok` is final.** A refusal leaves nothing behind: no number, no stock, no money. So the device keeps the same key for the same cart and may resend after fixing the cause; for example it reloads prices after `HARGA_BERUBAH`, or the cashier opens the drawer after `SESI_KAS_BELUM_DIBUKA`. That matches the proposal: "it never makes a new key for the same cart". The key changes only when a new cart starts, after an `ok`.
- **Concurrency depends on the isolation level** [Checked 6 Dec by the engineering review on PG 16.15, runs E1–E4 in `p1/review-eng/`]:
  - **READ COMMITTED** (the emulator's level; route C sets it explicitly with `BEGIN ISOLATION LEVEL READ COMMITTED`). Each statement inside the routine takes a fresh snapshot. A duplicate in flight waits on the key lock, then sees the first call's committed `kunci_tetap` row and replays it: one nota, the second answer has `ulangan: true` (E1 route A, E2 route B slip). Two different carts in one store queue on the store lock and both save.
  - **REPEATABLE READ.** The snapshot is taken at the first statement, before the advisory locks. So **any** second save in the same store that waited on the store lock (a duplicate or a different cart) fails at the counter upsert with 40001 `could not serialize access due to concurrent update` (E3, E4). Class 40 is re-raised, so the whole request fails with no `daftar_galat` row and no nota; the device resends the same key (6.3 rule 2), and the resend saves or replays. No wrong data results, but a cashier waits about a second, and nothing is logged.
  - [rev 3.5] **A lock wait is itself the 40001** (decision 171). The three advisory locks of the fixed order (4.3), the key lock in `_proses_aksi`, the store lock `_kunci_toko` and the global supplier lock `_kunci_supplier` (4.6), each first try `pg_try_advisory_xact_lock`; when the lock was free they go on. When it was held, they wait for it with `pg_advisory_xact_lock` and then, unless `current_setting('transaction_isolation')` is `read committed`, raise SQLSTATE 40001 (`serialization_failure`) themselves. Reason: the snapshot was taken before the wait, so after it the call would read rows from before the holder's commit; raised on the wait, every routine fails the same way (re-raised, unlogged, resent), not only those that reach the counter upsert, and a duplicate in flight never reaches a unique violation that would be logged as `BENTROK_DATA`. A holder that rolled back costs one resend. Under READ COMMITTED nothing changes.
  - Which level SQL Connect uses on Cloud SQL is [Open 12.3 #4]. The trial reads it and runs two concurrent different carts (11.1).

### 4.3 Shared helpers (full algorithms)

```sql
-- WIB business date. The session TimeZone is UTC [Spike: Q8]; never use current_date.
CREATE OR REPLACE FUNCTION tanggal_wib(p_waktu timestamptz) RETURNS date
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$ SELECT (p_waktu AT TIME ZONE 'Asia/Jakarta')::date $$;

-- Business refusal. Raised ONLY inside an action body (inside _proses_aksi's inner block).
CREATE OR REPLACE FUNCTION _tolak(p_kode text, p_rincian jsonb DEFAULT NULL, p_pesan text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'PT400', MESSAGE = p_kode,
    DETAIL = coalesce(p_pesan, pesan_kode(p_kode), 'Terjadi kesalahan (' || p_kode || ')'),
    HINT = coalesce(p_rincian::text, '');           -- jsonb::text is always valid JSON
END $$;
```
`lint.test.ts` checks that every `_tolak('X'…)` literal in `db/migrations` has a row in Appendix A, so `pesan_kode` never returns NULL for a real code.

Small envelope helpers (`0010_dasar.sql`), none of which can raise:
- `_jsonb_aman(p text) RETURNS jsonb`: NULL for NULL or `''`; the parsed value if `p` is valid JSON; otherwise `{"teks": p}` (inner `BEGIN … EXCEPTION`).
- `_muatan_stub(p jsonb) RETURNS jsonb`: `{"dibuang": true, "ukuran": octet_length(p::text), "sha256": encode(sha256(convert_to(p::text, 'UTF8')), 'hex')}`.
- `_m_uuid_aman(o jsonb, k text) RETURNS uuid`: the uuid at `o->>k`, or NULL if absent or malformed.
- `_iso(p timestamptz) RETURNS text` (4.1).

**Caller check** `_cek_pemanggil(ctx jsonb, p_toko uuid DEFAULT NULL) RETURNS text` (returns the role). It is the first statement of every action body.
1. `v_toko := coalesce(p_toko, ctx->>'toko_id')`. If there is no `toko` row: `TOKO_TIDAK_DIKENAL`. If `NOT aktif`: `TOKO_NONAKTIF`.
2. If there is no `pengguna` row for `ctx->>'uid'`, or it is inactive: `PENGGUNA_TIDAK_DIKENAL`.
3. If there is no `keanggotaan_toko (uid, v_toko)` row, or it is inactive: `BUKAN_ANGGOTA`.
4. If `peran` is not in `_peran_boleh(ctx->>'aksi')`: `PERAN_TIDAK_BOLEH`, rincian `{peran, aksi}`.
5. Return `peran`.

`_peran_boleh(aksi) RETURNS text[]` and `_jalur_boleh(aksi) RETURNS text[]` are IMMUTABLE `CASE` functions holding the matrix in 4.5. `_aksi_dikenal(aksi)` is true for every action in 4.5.

**Store lock** `_kunci_toko(p_toko uuid)`: `pg_advisory_xact_lock(7102, hashtext(p_toko::text))`, tried first with `pg_try_advisory_xact_lock`; a call that had to wait fails with 40001 under REPEATABLE READ or SERIALIZABLE (4.2) [rev 3.5].
- Every action that reads and then writes stock, money, numbers, prices, sessions or approvals of a store takes it, right after the payload checks.
- `simpan_keranjang` takes both stores' locks in ascending `toko_id` order.

**Fixed lock order** (deadlock-free by construction [Spike: Q6 control: random order deadlocked 126/150, a fixed order 0/150]):
1. key lock `(7101, hashtext(kunci))`;
2. store lock(s) `(7102, hashtext(toko_id))`, ascending `toko_id`;
3. the counter row (`penghitung_nota` upsert), taken at write time after all checks;
4. `lapisan_stok` rows `FOR UPDATE`, per item in ascending `barang_id`, each in FIFO order;
5. any other row updates (`sesi_kas`, `antrian_cetak`, …).

Under the store lock only one transaction per store is past step 2, so steps 3–5 never wait on each other.

**Next nota number** `_nomor_nota_berikut(p_toko uuid, p_tanggal date, p_awalan text, p_waktu timestamptz) RETURNS jsonb {nomor, nomor_urut}`:
```sql
INSERT INTO penghitung_nota AS c (toko_id, tanggal, nomor_terakhir, diubah_pada)
VALUES (p_toko, p_tanggal, 1, p_waktu)
ON CONFLICT (toko_id, tanggal) DO UPDATE SET nomor_terakhir = c.nomor_terakhir + 1, diubah_pada = EXCLUDED.diubah_pada
RETURNING nomor_terakhir INTO v_n;
v_nomor := p_awalan || '-' || to_char(p_tanggal, 'YYMMDD') || '-'
        || CASE WHEN v_n < 1000 THEN lpad(v_n::text, 3, '0') ELSE v_n::text END;   -- lpad would truncate 4 digits
```
- Example: `INV-270102-014`.
- It is called **after** every check (step 16 of 5.3), so a refusal before it uses no number. A refusal or error after it is undone with the inner block's subtransaction, so the series stays gap-free [Spike: Q6/Q7].
- [rev 3.9] (decision 232) The upsert and the number are repeated while a nota of the store already holds the number (`nota.nomor = v_nomor`, as `nota_toko_nomor_uidx` compares): the counter passes over a taken number, as `_nomor_pengganti` does, so a number taken by any other path never blocks the till with `BENTROK_DATA`. The passed-over number is in use, so no number of the series is left unused.

**Effective tax settings** `_pengaturan_pajak_berlaku(p_toko uuid, p_tanggal date) RETURNS pengaturan_pajak`:

`SELECT * FROM pengaturan_pajak WHERE toko_id = p_toko AND berlaku_mulai <= p_tanggal ORDER BY berlaku_mulai DESC, dibuat_pada DESC LIMIT 1`. NULL → the caller refuses `PENGATURAN_PAJAK_TIDAK_ADA`.

**Price lookup with Standar fallback** `_harga_berlaku(p_satuan_jual uuid, p_tingkat text, p_waktu timestamptz) RETURNS jsonb {harga, tingkat_dipakai, pakai_standar, harga_id}`:
1. Take the newest `harga` row for (`p_satuan_jual`, `p_tingkat`) with `dibuat_pada <= p_waktu`, by `dibuat_pada DESC`. If it exists and `harga IS NOT NULL`, return it with `pakai_standar false`.
2. If `p_tingkat <> 'standar'`, take the newest `'standar'` row with `dibuat_pada <= p_waktu`. If its `harga IS NOT NULL`, return it with `tingkat_dipakai 'standar'` and `pakai_standar true`. The nota line then gets `sumber_harga 'standar_pengganti'`, and the answer gets the warning `HARGA_STANDAR_DIPAKAI` (proposal 7 item 21).
3. Otherwise refuse `HARGA_TIDAK_ADA`, rincian `{satuan_jual_id}`.

`p_waktu` is `ctx.waktu`. In production every price row is older than `now()`, so this is the newest row; the bound matters only for the time-shifted replay on the practice copy (11.3), where past price rows must not be hidden by the current price list.

**Tempo balances** `_saldo_tempo(p_toko uuid, p_pelanggan uuid, p_tanggal date, p_kecuali uuid DEFAULT NULL) RETURNS TABLE (saldo bigint, saldo_lewat bigint)`:
- For each nota of the customer in the store that has not ended (no `kejadian_nota` with `nota_akhir = nota.id`), other than `p_kecuali` (the nota a Koreksi is replacing): `sisa = Σ pembayaran.jumlah (pada_nota, tempo) − Σ pembayaran.jumlah (pelunasan)`.
- For each `piutang_awal`: `sisa = jumlah − Σ pelunasan`.
- `saldo = Σ sisa`. `saldo_lewat = Σ sisa` where `jatuh_tempo < p_tanggal` and `sisa > 0`. Overdue means the due date has passed; the due date itself is not overdue.

**Paid amount** `_dibayar(p_nota uuid) RETURNS bigint`: the 2.3.16 formula (Σ `pada_nota` tunai/transfer + Σ `pindahan` + Σ `pelunasan` − Σ `pengembalian` on that nota). Used by `koreksi_nota` and `batalkan_nota` under the store lock.

**FIFO with a below-zero open movement and provisional cost** `_ambil_stok_fifo(ctx jsonb, p_barang uuid, p_qty numeric, p_jenis text, p_nota uuid, p_baris uuid, p_rujukan jsonb DEFAULT '{}') RETURNS jsonb {nilai, peringatan}` (rev 3: `p_rujukan` carries `hasil_opname_id`, `persetujuan_id`, `alasan` for non-sale outflows; every cost below is the layer's **effective** cost `biaya_satuan + biaya_tambahan`, 3.7):
```sql
v_sisa := p_qty;                                    -- base units, > 0
FOR v_l IN SELECT * FROM lapisan_stok
            WHERE barang_id = p_barang AND qty_sisa > 0
            ORDER BY tanggal_masuk, dibuat_pada, id FOR UPDATE LOOP
  EXIT WHEN v_sisa = 0;
  v_ambil := least(v_sisa, v_l.qty_sisa);
  UPDATE lapisan_stok SET qty_sisa = qty_sisa - v_ambil WHERE id = v_l.id;
  v_e := v_l.biaya_satuan + v_l.biaya_tambahan;      -- effective cost now [rev 3]
  v_nilai := bagi_bulat(v_ambil * 1000 * v_e, 1000);
  INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
      biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, p_barang, v_l.id, v_tanggal, v_waktu, p_jenis, -v_ambil,
      v_e, -v_nilai, false, false, p_nota, p_baris, v_uid, v_pid, v_waktu);
  v_total := v_total + v_nilai; v_sisa := v_sisa - v_ambil;
END LOOP;
IF v_sisa > 0 THEN                                  -- sold below zero
  SELECT biaya_satuan + biaya_tambahan INTO v_biaya FROM lapisan_stok WHERE barang_id = p_barang
   ORDER BY tanggal_masuk DESC, dibuat_pada DESC, biaya_satuan + biaya_tambahan DESC, id DESC LIMIT 1;   -- last known cost (used-up layers count; [rev 3.20] the order of _biaya_terakhir, decision 290)
  IF NOT FOUND THEN v_biaya := 0; v_peringatan := v_peringatan || <BIAYA_TIDAK_DIKETAHUI {barang_id}>; END IF;
  v_nilai := bagi_bulat(v_sisa * 1000 * v_biaya, 1000);
  INSERT INTO mutasi_stok (… lapisan_stok_id NULL, qty -v_sisa, biaya_satuan v_biaya, nilai -v_nilai,
                           terbuka true, biaya_sementara true …);
  v_total := v_total + v_nilai;
  v_peringatan := v_peringatan || <STOK_MINUS {barang_id, kode, kurang: v_sisa::text}>;
END IF;
RETURN jsonb_build_object('nilai', v_total, 'peringatan', v_peringatan);
```
- In `blokir` mode, `simpan_nota` has already refused a shortage before any write (5.3 step 15). So the open-movement branch only runs in `peringatan` mode.
- [rev 3] An open movement is settled later by `_selesaikan_stok_minus` (4.7) when a layer arrives or stock returns: settlement rows tie it to the covering layer and post the difference between true and provisional cost; the movement and its nota line never change.

**Idempotency**: see 4.2. The rules are:
- `kunci_tetap` is unique and set only on `ok`.
- A replay requires the same `aksi`, `toko`, `uid` and an equal `muatan` (jsonb equality, which ignores key order and whitespace).
- The same key with a different payload, store, action or user gives `KUNCI_SUDAH_DIPAKAI`, logged.
- Each attempt is one `permintaan_aksi` row.

**Error log that survives a refusal** `_catat_galat(p_toko, p_uid, p_aksi, p_kunci, p_jalur, p_jenis, p_kode, p_pesan, p_rincian, p_sqlstate, p_muatan, p_permintaan, p_waktu) RETURNS uuid`:
- It inserts one `daftar_galat` row and returns its id.
- It is called only at the outer level of `_proses_aksi`, after the inner block has rolled back. So the row commits with the request [Spike: Q7].
- It is lost only if the whole SQL Connect request rolls back afterwards. That is why action operations contain no later step that can fail (7.1, 7.2).

**Audit entry** `_audit(ctx jsonb, p_toko uuid, p_tabel text, p_rekaman text, p_sebelum jsonb, p_sesudah jsonb)` inserts one `log_audit` row with `toko_id = p_toko` (NULL for global actions such as `simpan_pengguna`), and `uid`, `aksi`, `jalur`, `kunci`, `permintaan_aksi_id` and `waktu` taken from ctx. The store is always passed explicitly, so in a two-store cart the store-2 nota's entry is on store 2.
- [Builder decision] One entry per action on its main record, with a compact before/after (for a nota: `{nomor, tanggal, total, ppn, pelanggan_id, metode, jumlah_baris}`). Reason: the ledger rows are themselves the full record and never change.
- Master-data actions log the full before/after row (`to_jsonb(OLD/NEW)`).

**Payload readers** (`0010_dasar.sql`). Each refuses `MUATAN_TIDAK_VALID` with rincian `{kolom: p_label}`. Every reader first looks at `jsonb_typeof(o->k)`: a missing key and an explicit JSON `null` both mean "absent" (refused when `wajib`); a value of the wrong JSON type is refused; only then is the text converted (`(o->>k)::numeric` and so on). A reader never casts a `jsonb` value directly to a scalar, because PG 16 raises on a JSON `null` and PG 18 returns SQL NULL [Checked 6 Dec on 16.15]:
- `_m_uuid(o jsonb, k text, wajib boolean, label text) RETURNS uuid`: a string, with or without dashes.
- `_m_uang(o, k, wajib, label, p_min bigint DEFAULT 0, p_maks bigint DEFAULT 9000000000000) RETURNS bigint`: a JSON number with an integer value.
- `_m_int(o, k, wajib, label, p_min int, p_maks int) RETURNS int`.
- `_m_qty(o, k, label) RETURNS numeric`: a JSON string matching `^[0-9]{1,11}(\.[0-9]{1,3})?$`, > 0.
- `_m_teks(o, k, wajib, label, p_maks int) RETURNS text`: trimmed; `''` becomes NULL; length ≤ maks.
- `_m_pilihan(o, k, wajib, label, p_pilihan text[]) RETURNS text`.
- `_m_bool(o, k, label, p_bawaan boolean) RETURNS boolean`.
- `_m_versi(o, p_versi int)`: refuses `VERSI_MUATAN_TIDAK_DIDUKUNG` unless `o->'versi'` is the number `p_versi`.

Unknown keys in a payload are ignored, whatever the type of their value (an object or an array under an unknown key too; the zod schemas of `packages/kontrak` accept the same payloads) [rev 3.5]. [Builder decision] Reason: an older device can then talk to a newer database; `versi` covers breaking changes. [rev 3.5] Two deliberate exceptions (decision 167), each refusing the whole call `MUATAN_TIDAK_VALID`: `satuan_harga.g` in `impor_barang` (`{kolom: 'satuan_harga.g'}`: Harga modal, so cost cannot enter through the catalogue, 4.5) and `pelanggan.t` in `impor_pelanggan` (`{kolom: 'pelanggan.t'}`: column T Nama di Toqoo of templat-pelanggan version 3 or earlier; such a file is moved into version 4, templates notes). A known key with an object or array value is refused as before.

### 4.4 `buka_sesi_kas` (full)

- Public entry: `buka_sesi_kas(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`.
- Payload: `{ "versi": 1, "modal_awal": 300000, "catatan": null }`.
- Roles: `kasir`, `kasir_senior`, `pemilik`.

```sql
CREATE OR REPLACE FUNCTION _aksi_buka_sesi_kas(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx->>'toko_id')::uuid; v_waktu timestamptz := (ctx->>'waktu')::timestamptz;
  v_tanggal date := (ctx->>'tanggal')::date; v_t toko; v_s sesi_kas; v_modal bigint; v_catatan text;
  v_id uuid := gen_random_uuid(); v_peringatan jsonb := '[]'; v_seharusnya bigint; v_data jsonb;   -- [rev 3.38]
BEGIN
  PERFORM _cek_pemanggil(ctx);                                           -- 1
  PERFORM _m_versi(m, 1);                                                -- 2 (VERSI_MUATAN_TIDAK_DIDUKUNG unless versi = 1)
  v_modal := _m_uang(m, 'modal_awal', true, 'modal_awal', 0, 100000000);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  PERFORM _kunci_toko(v_toko);                                           -- 3
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  SELECT * INTO v_s FROM sesi_kas WHERE toko_terbuka = v_toko;           -- 4
  IF FOUND AND v_s.tanggal >= v_tanggal THEN                             -- [rev 3.38] same day only
    PERFORM _tolak('SESI_SUDAH_DIBUKA', jsonb_build_object('sesi_kas_id', v_s.id,
      'tanggal', v_s.tanggal, 'dibuka_oleh', v_s.dibuka_oleh));
  END IF;
  IF v_s.id IS NOT NULL THEN                                             -- 4a [rev 3.38] from an earlier day
    v_seharusnya := _uang_seharusnya_sesi(v_s.id);
    UPDATE sesi_kas SET toko_terbuka = NULL, ditutup_oleh = ctx->>'uid', ditutup_pada = v_waktu,
           uang_seharusnya = v_seharusnya, uang_dihitung = NULL, selisih = NULL, catatan_tutup = NULL, tutup_otomatis = true
     WHERE id = v_s.id;
    PERFORM _audit(ctx, v_toko, 'sesi_kas', v_s.id::text, jsonb_build_object('ditutup_pada', NULL),
      jsonb_build_object('tutup_otomatis', true, 'tanggal', v_s.tanggal, 'uang_seharusnya', v_seharusnya,
                         'uang_dihitung', NULL, 'selisih', NULL));
  END IF;
  INSERT INTO sesi_kas (id, toko_id, tanggal, dibuka_oleh, dibuka_pada, modal_awal, catatan_buka,
                        toko_terbuka, batch_saldo_awal_id, ditutup_oleh, ditutup_pada,
                        uang_seharusnya, uang_dihitung, selisih, catatan_tutup)
  VALUES (v_id, v_toko, v_tanggal, ctx->>'uid', v_waktu, v_modal, v_catatan,
          v_toko, NULL, NULL, NULL, NULL, NULL, NULL, NULL);             -- 5
  IF v_modal <> v_t.modal_awal_default THEN                              -- 6
    v_peringatan := v_peringatan || jsonb_build_array(jsonb_build_object('kode', 'MODAL_BERBEDA',
      'pesan', pesan_kode('MODAL_BERBEDA'), 'rincian', jsonb_build_object('bawaan', v_t.modal_awal_default)));
  END IF;
  PERFORM _audit(ctx, v_toko, 'sesi_kas', v_id::text, NULL,
    jsonb_build_object('tanggal', v_tanggal, 'modal_awal', v_modal));     -- 7
  v_data := jsonb_build_object('sesi_kas', jsonb_build_object(
    'id', v_id, 'toko_id', v_toko, 'tanggal', v_tanggal, 'modal_awal', v_modal,
    'dibuka_oleh', ctx->>'uid', 'dibuka_pada', _iso(v_waktu)));
  IF v_s.id IS NOT NULL THEN                                             -- [rev 3.38] only when step 4a closed one
    v_data := v_data || jsonb_build_object('sesi_ditutup_otomatis', jsonb_build_object('id', v_s.id, 'tanggal', v_s.tanggal));
  END IF;
  RETURN jsonb_build_object('data', v_data, 'peringatan', v_peringatan); -- 8
END $$;
```
- [rev 3.38] (decision 310; replaces "an open session from an earlier day must be closed first") An open session of the same day is refused (`SESI_SUDAH_DIBUKA`, with its date in `rincian`). An open session from an earlier day (`tanggal < ctx.tanggal`) is closed automatically in the same transaction (step 4a) and today's session then opens as asked. The automatic close writes `ditutup_pada = ctx.waktu`, `ditutup_oleh` = the caller, `tutup_otomatis = true`, `uang_seharusnya` by the same formula as `tutup_sesi_kas` (`_uang_seharusnya_sesi`: `modal_awal + Σ mutasi_uang.jumlah`, `tempat 'laci'`, that session), and leaves `uang_dihitung`, `selisih` and `catatan_tutup` NULL: the drawer was not counted. No print request; an audit row of its own (`sebelum {ditutup_pada: null}`, `sesudah {tutup_otomatis: true, tanggal, uang_seharusnya, uang_dihitung: null, selisih: null}`). The answer then carries `data.sesi_ditutup_otomatis = {id, tanggal}`, absent otherwise. A session already closed by hand is never touched; `tutup_sesi_kas` on a stale session (a late count) works as before; cash on a stale session is still `SESI_KAS_HARI_LALU`.
- `toko_terbuka @unique` backs this up even without the lock.
- Refusal codes: `MUATAN_TIDAK_VALID`, `VERSI_MUATAN_TIDAK_DIDUKUNG`, `SESI_SUDAH_DIBUKA`, plus the caller-check codes.

### 4.5 Catalogue

Common to all entries:
- Every action has the public entry `<aksi>(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`, and the answer is the 4.2 envelope. The table gives only the payload, the `data` shape, the roles, the allowed routes (jalur), and the codes the action adds to the common ones.
- Common codes for every action: `MUATAN_TIDAK_VALID`, `MUATAN_TERLALU_BESAR`, `VERSI_MUATAN_TIDAK_DIDUKUNG`, `AKSI_TIDAK_DIKENAL`, `AKSI_BELUM_TERSEDIA`, `JALUR_TIDAK_BOLEH`, `KUNCI_SUDAH_DIPAKAI`, `TOKO_TIDAK_DIKENAL`, `TOKO_NONAKTIF`, `PENGGUNA_TIDAK_DIKENAL`, `BUKAN_ANGGOTA`, `PERAN_TIDAK_BOLEH`, and the error codes `BENTROK_DATA`, `ATURAN_DILANGGAR`, `SIBUK`, `GALAT_SISTEM`. A statement timeout is a request failure, not a code (4.2).
- Every payload starts with `"versi": 1`.

Role sets: **J** = `kasir, kasir_senior, pemilik`. **S** = `kasir_senior, pemilik`. **P** = `pemilik`. `konsultan` runs no actions. **[rev 3.47]** **A** = `admin` (decision 328): the back office, added to a set only where the row says "+ A"; on no till action, and on the purchase actions only where the store's `admin_penuh` is on (4.6 Roles, "The admin path").
Route sets: **D** = `A, B, C, T` (device routes plus tests). **SV** = `S, T` (server function after a PIN or phone check, or, for `buat_tautan_hitung`, after verifying the owner's ID token, 7.6). **TL** = `T` only (tools run from the pipeline). **H** = `H, T` (a count link through the server function, 7.6) [rev 3].

| Action | Roles | Jalur | Payload (besides `versi`) | `data` | Extra codes | Built by (revision 3, 0.1) |
|---|---|---|---|---|---|---|
| `simpan_nota` | J | D | section 5 | `{nota, antrian_cetak_id}` | section 5; [rev 3.31] `KEMBARAN_MASIH_ADA` after step 23 (5.2, decision 303) | **full now** |
| `buka_sesi_kas` | J | D | `{modal_awal, catatan}` | `{sesi_kas}`; [rev 3.38] plus `sesi_ditutup_otomatis: {id, tanggal}` when an earlier day's session was closed automatically (4.4 step 4a) | `SESI_SUDAH_DIBUKA` (an open session of the same day; [rev 3.38] one of an earlier day is closed instead) | **full now** (4.4) |
| `tutup_sesi_kas` | J | D | `{sesi_kas_id, uang_dihitung, catatan, minta_cetak, perangkat}` | `{sesi_kas: {…, uang_seharusnya, uang_dihitung, selisih}, ringkasan: {per_jenis: {<jenis>: jumlah}, jumlah_nota, total_penjualan, diskon: [{nomor, jumlah, persetujuan_id}], ongkir_disetujui: [{nomor, ongkir, persetujuan_id}], persetujuan: [{id, jenis_aksi, nomor, nilai_banding, diminta_oleh, diputuskan_oleh, cara, catatan, sendiri}], kas_keluar: [{jenis, jumlah, catatan, dibuat_oleh, persetujuan_id}], koreksi_batal: [{nomor, jenis, nota_pengganti, alasan}], tempo_hari_ini: [{nomor, pembeli_nama, jumlah, jatuh_tempo}], retur_toqoo: [{tabel, id, jumlah_atau_qty, catatan}]}, antrian_cetak_id}`. The lists cover the store's business date of the session | `SESI_TIDAK_DITEMUKAN`, `SESI_SUDAH_DITUTUP` | by Sun 20 Dec |
| `catat_kas_masuk` | J | D | `{jenis: 'kas_masuk_lain', jumlah, catatan}` (catatan required) | `{mutasi_uang: {id, jumlah}}` | `SESI_KAS_BELUM_DIBUKA`, `SESI_KAS_HARI_LALU` | by Sun 20 Dec |
| `catat_kas_keluar` | J | D | `{jenis: 'biaya'\|'pembelian_tunai'\|'prive'\|'komisi_dibayar'\|'pengembalian'\|'kas_keluar_lain', tempat: 'laci'\|'rekening' (rev 3; default 'laci'; 'rekening' P only, 4.10), utang_supplier_lama: bool (rev 3; kas_keluar_lain only, 4.8), jumlah, catatan (required), persetujuan_id, retur_toqoo: bool (default false; true only with jenis 'pengembalian', for a refund of a sale made in Toqoo before the first selling day; the catatan names the Toqoo nota)}` | `{mutasi_uang}` | `KAS_KELUAR_PERLU_PERSETUJUAN` (jumlah > `batas_kas_keluar_bebas` without an approval), `PERSETUJUAN_*`, session codes | by Sun 20 Dec (with its approval) |
| `setor_bank` | J | D | `{jumlah, referensi, catatan}` | `{mutasi_uang: [laci, rekening]}` | session codes | by Sun 20 Dec |
| `terima_pembayaran_tempo` | J | D | `{nota_id \| piutang_awal_id (exactly one), metode: 'tunai'\|'transfer', jumlah, uang_diterima, referensi, minta_cetak, perangkat}` | `{pembayaran: {id, sisa_sesudah}, antrian_cetak_id}` (kwitansi) | `TAGIHAN_TIDAK_DITEMUKAN`, `TAGIHAN_SUDAH_LUNAS`, `BAYAR_LEBIH_DARI_SISA`, `NOTA_SUDAH_BERAKHIR`, `UANG_KURANG`, session codes | by Sun 20 Dec |
| `tahan_nota` | J | D | `{nama_tahan, keranjang: <simpan_nota payload>}` | `{nota_ditahan: {id}}` | — | by Sun 20 Dec (4th on the cut list) |
| `lanjutkan_nota_ditahan` | J | D | `{nota_ditahan_id, status: 'dilanjutkan'\|'dibuang'}` | `{nota_ditahan: {id, status, keranjang}}` | `NOTA_DITAHAN_TIDAK_DITEMUKAN`, `NOTA_DITAHAN_SUDAH_SELESAI` | by Sun 20 Dec |
| `minta_cetak` | J | D | `{jenis_dokumen, nota_id \| pembayaran_id \| sesi_kas_id, salinan, perangkat}` | `{antrian_cetak: {id, cetak_ulang}}` | `DOKUMEN_TIDAK_DITEMUKAN` ([rev 3.32] also for a nota the caller may not open, decision 304) | by Sun 20 Dec |
| `tandai_cetak` | J | D | `{antrian_cetak_id, status: 'dicetak'\|'dibatalkan'}` | `{antrian_cetak}` | `ANTRIAN_TIDAK_DITEMUKAN`, `ANTRIAN_SUDAH_SELESAI` | by Sun 20 Dec |
| `minta_persetujuan` | J + A [rev 3.47] (A: the kinds `pembelian`, `pembagian_ongkir`, `bayar_supplier` only, "Approval kinds" below) | D | `{jenis_aksi, nota_id, alasan, rincian}`. The database computes `nilai_banding` and `nilai_selisih` from `rincian` (for example the new cart for `koreksi`); the device never sends them. [rev 3.6] Each cart kind names in `rincian` the figure it approves, required: `diskon` `jumlah` (≥ 1), `ongkir` `ongkir`, `harga_manual` `satuan_jual_id` and `harga`, `tingkat_murah` `tingkat_harga`, `tempo_lewat` `pelanggan_id` (else `MUATAN_TIDAK_VALID {kolom: 'rincian.<field>'}`); for a cart that replaces a nota (Koreksi) `nota_id` is that nota (decision 177). **[rev 3.7]** Each cart kind also names the cart it is asked for (decision 182): `rincian.kunci_perangkat`, required, the envelope key the cart will be saved under (the `simpan_nota` key the device keeps for that cart until its ok answer, 6.3 rule 1; for a Koreksi replacement the `koreksi_nota` key), and `rincian.pelanggan_id`, optional for the kinds other than `tempo_lewat` (absent or null = Pelanggan umum); a value that is not a uuid is `MUATAN_TIDAK_VALID {kolom: 'rincian.kunci_perangkat' \| 'rincian.pelanggan_id'}`; both are stored in canonical form | `{permintaan_persetujuan: {id, kedaluwarsa_pada, nilai_banding}}` | `NOTA_TIDAK_DITEMUKAN`, `ALASAN_WAJIB` | by Sun 20 Dec |
| `putuskan_persetujuan` | S | SV | `{permintaan_id, keputusan: 'disetujui'\|'ditolak', cara: 'pin_di_kasir'\|'ponsel', catatan}`. The approver is `ctx.uid`, verified by the server function. `catatan` is required to approve a `tempo_lewat` request (proposal 5) | `{putusan: {id, sendiri}}` | `ALASAN_WAJIB` (tempo_lewat approved without catatan), `PERSETUJUAN_TIDAK_DITEMUKAN`, `PERSETUJUAN_KEDALUWARSA`, `PERSETUJUAN_SUDAH_DIPUTUSKAN`, `BATAS_PERSETUJUAN_LEWAT` (senior and `nilai_banding > batas_persetujuan_senior`), `PERSETUJUAN_SENDIRI_DILARANG` (senior's own Batalkan of a nota with a tunai payment [rev 3.6: of a nota with anything paid, `_dibayar > 0`, and own Koreksi that takes money back, `nilai_selisih < 0`; decision 178], or own `kas_keluar` above the limit; any `penyesuaian_stok` not decided by `pemilik`; **[rev 3.7]** judged again at use, see "Approval use", decision 183) | by Sun 20 Dec |
| `koreksi_nota` | J | D | `{nota_id, alasan, persetujuan_id, pengganti: <simpan_nota payload without versi and pembayaran>, selisih: {metode: 'tunai'\|'transfer'\|'tempo', uang_diterima, referensi} \| null}`. The database computes the difference; the device only chooses how it is settled | `{nota_lama: {id, nomor}, nota_baru: <as simpan_nota>, pindahan, selisih: {arah: 'tambah'\|'kembali'\|'nol', jumlah, pembayaran_id}, tugas_coretax}` | `NOTA_TIDAK_DITEMUKAN`, `NOTA_SUDAH_BERAKHIR`, `KOREKSI_SELISIH_TIDAK_VALID`, `PERSETUJUAN_*`, every `simpan_nota` code; [rev 3.31] `KEMBARAN_MASIH_ADA` only when the replacement sells more of a twin item than the old nota did (decision 303) | by Sun 20 Dec |
| `batalkan_nota` | J | D | `{nota_id, alasan, persetujuan_id, pengembalian: {metode: 'tunai'\|'transfer', referensi} \| null}` | `{nota: {id, nomor, status: 'dibatalkan'}, pengembalian: {jumlah, pembayaran_id} \| null, tugas_coretax}` | `NOTA_TIDAK_DITEMUKAN`, `NOTA_SUDAH_BERAKHIR`, `PENGEMBALIAN_WAJIB` (paid amount > 0 and `pengembalian` null), `PERSETUJUAN_*`, session codes | by Sun 20 Dec |
| `simpan_nota_kertas` | J | D | `{nomor_kertas, tanggal_kertas, persetujuan_id, nota: <simpan_nota payload without versi>}`. [rev 3.9] The `nota_kertas` approval's `rincian` holds `nomor_kertas`, `tanggal_kertas` and the nota's `pelanggan_id`, no `nota_id`; at use it binds the device key, the customer, the number and the date, and its value is the nota's total (decision 228). [rev 3.9] A `nomor_kertas` of the till's own pattern `^<awalan_nota>-[0-9]{6}-[0-9]+(-K[0-9]*)?$` (without case) is `MUATAN_TIDAK_VALID {kolom: 'nomor_kertas', sebab: 'pola_mesin'}` (decision 232); `NOMOR_KERTAS_SUDAH_ADA` compares without case or outer spaces (decision 233) | `{nota}` | `NOMOR_KERTAS_SUDAH_ADA`, `TANGGAL_KERTAS_TIDAK_VALID` (in the future, or before `mulai_jual`), `PERSETUJUAN_*`, every `simpan_nota` code except [rev 3.31] `KEMBARAN_MASIH_ADA`: a paper nota records a sale that already happened, so it is never refused for old stock (decision 303) | by Sat 26 Dec |
| `sesuaikan_stok` | S | D | [rev 3.1: refused `STOK_AWAL_BELUM_DIMUAT` before the store's first stock batch, 4.6 step 4a] `{barang_id, arah: 'tambah'\|'kurang', qty, alasan, biaya_satuan \| null, retur_toqoo: bool (default false; tambah only: goods sold in Toqoo before the first selling day and brought back), persetujuan_id}` (the approval must be decided by `pemilik`; [rev 3.9] its `rincian` is `{barang_id, arah, qty, retur_toqoo}`, bound at use, value 0, and its decider must still be `pemilik` of the store, decision 229). [rev 3.9] An adjustment never goes below zero: `kurang` above the item's stock on hand (Σ `lapisan_stok.qty_sisa`, 0 when already below zero) is `STOK_TIDAK_CUKUP {barang_id, kode, butuh, tersedia}` whatever `toko.stok_minus` says, so it never writes an open movement; more missing goods than the stock is a stock count (decision 231). `biaya_satuan` may be sent by `pemilik` only, and only with tambah; otherwise the cost is the newest layer's cost (`BIAYA_TIDAK_DIKETAHUI` warning if none). Reason: only the owner sees cost (proposal 5) | `{mutasi_stok: [{id, qty, terbuka}]}`; `biaya_satuan` and `nilai` are added only when the caller is `pemilik` | `BARANG_TIDAK_DITEMUKAN`, `QTY_TIDAK_VALID`, `QTY_HARUS_BULAT`, `QTY_PECAHAN_TIDAK_VALID` (2.1 rule 7, in base units) [rev 3.4] ([rev 3.9] `QTY_TIDAK_VALID` cannot occur here: more than 3 decimals is `MUATAN_TIDAK_VALID {kolom: 'qty'}`, decision 230), [rev 3.9] `STOK_TIDAK_CUKUP` (decision 231), `ALASAN_WAJIB`, `STOK_AWAL_BELUM_DIMUAT`, `PERAN_TIDAK_BOLEH {kolom: 'biaya_satuan'}`, `PERSETUJUAN_*` | by Sat 26 Dec |
| `muat_saldo_awal` | P | TL | `{jenis: 'stok'\|'piutang_awal'\|'modal_awal', nomor_batch, berkas_sha256, tanggal, jumlah_baris, total_nilai, baris: [...]}`; [rev 3.11] optional `catatan` (a string of 1..200 characters after trimming, or absent or null; else `MUATAN_TIDAK_VALID {kolom: 'catatan'}`), stored in the batch row (decision 250). stok rows: `{no, kode_barang, qty, biaya_satuan, tanggal_masuk}` (qty and cost per base unit; [rev 3.9] `tanggal_masuk` optional, ≤ the batch `tanggal`, not stored: the layer is dated `ctx.tanggal` (decision 226); a `kode_barang` twice in one batch is `BARIS_TIDAK_VALID` (decision 227); rev 3.4: `qty` follows the quantity rule of 2.1 rule 7 in base units, else `BARIS_TIDAK_VALID`; `biaya_satuan` is the item file's Harga modal converted by the tool, 0 allowed); piutang rows: `{no, kode_pelanggan, nomor_asal, tanggal_asal, jatuh_tempo, jumlah, catatan}` (rev 3.3: from the owner's sheet Piutang awal; `catatan` added, ≤ 250 characters or null; the batch `tanggal` ≤ `ctx.tanggal`; each row's `tanggal_asal` ≤ `tanggal` and < `toko.mulai_jual` (production: CV before 2027-01-01, TOKO2 before 2027-02-01; first and later batches alike, 2.3.13) and `jatuh_tempo` ≥ `tanggal_asal`; a `nomor_asal` used twice in the payload, or already loaded in the store in any batch, compared as `lower(trim())`; each of these is `BARIS_TIDAK_VALID` (rincian: row numbers), checked before the insert, so nothing of the batch is written; `nomor_asal` is stored trimmed; a later batch after notas exist is allowed, 2.3.13); modal_awal: `baris: [{no: 1, jumlah}]`, which opens the store's first `sesi_kas` ([rev 3.9] `jumlah` 0..100,000,000, the cap of `buka_sesi_kas`, else `MUATAN_TIDAK_VALID {kolom: 'baris[1].jumlah'}`, decision 234). [rev 3.9] A `berkas_sha256` already loaded in the store for the same `jenis` is `BATCH_SUDAH_DIMUAT {sebab: 'berkas_sama', nomor_batch: <the earlier batch's>}` (decision 235). Called only through `jalankan_aksi_pipa` by `tools/muat-saldo-awal.mjs` (below) | `{batch: {id, jumlah_baris, total_qty, total_nilai}}` ([rev 3.9] plus `jenis`, `nomor_batch` and `sesi_kas_id`, decision 227) | `BATCH_SUDAH_DIMUAT`, `TOTAL_KONTROL_BEDA`, `BARIS_TIDAK_VALID` (rincian: row numbers), `BARANG_TOKO_LAIN`, `PELANGGAN_TIDAK_DITEMUKAN`, `SESI_SUDAH_PERNAH_ADA` | by Sat 26 Dec |
| `simpan_toko` | P | D | `{<toko fields of 2.3.1 except kode>}`, including `batas_ongkir_bebas`, `batas_diskon_bebas_persen` and `ongkir_cepat` [rev 3.4], `transfer_aktif`, `tempo_aktif`, `laporan_pemilik_saja` | `{toko}` | `AWALAN_SUDAH_DIPAKAI` | by 13 Dec |
| `catat_coretax` | P | D | `{nota_id, coretax_nomor, coretax_tanggal, coretax_status}` (typed from Coretax after the owner's or consultant's upload) | `{kejadian_nota: {id}}` | `NOTA_TIDAK_DITEMUKAN`, `NOTA_BUKAN_FAKTUR` (an eceran nota) | about 10 Jan 2027 (before the first monthly Coretax upload) |
| `tambah_pengaturan_pajak` | P | D | `{<pengaturan_pajak fields of 2.3.2>}`; rev 3.1: `berlaku_surut` (default false), with `persetujuan_id` and `alasan` when true (3.1 "Back-dated row") | `{pengaturan_pajak}`; with `berlaku_surut`: `perlu_keputusan: [{pembelian_id \| pembagian_ongkir_id, nomor, tanggal_nota}]` | `TANGGAL_BERLAKU_LAMPAU`, `PENGATURAN_PAJAK_TIDAK_DIDUKUNG`, `PENGATURAN_SURUT_TIDAK_BOLEH`, `PERSETUJUAN_*` | by 13 Dec (back-dated rows by Sun 20 Dec) |
| `simpan_barang` | P | D | `{barang: {id \| null, kode, nama, kategori, merek, …}, satuan: [{id \| null, satuan, isi, kode_satuan_djp, urutan, aktif}], kode_toqoo: [..]}`. [rev 3.2] A `kode_toqoo` that belongs to another item is **moved** to this one, as in `impor_barang`, and both items get `diubah_pada = ctx.waktu` (2.3.8; 12.2 #124). [rev 3.19] `merek` (optional, decision 289) is read as `kategori` (trimmed, at most 40, else `MUATAN_TIDAK_VALID {kolom: 'barang.merek'}`); absent keeps the stored brand, null or blank clears it. [rev 3.28] `kembaran_kode` (optional, decision 300): the twin's item code (2.3.7); absent keeps the link, null or blank removes it, a code sets it. The caller must also be an active `pemilik` of the twin's store, also to remove or move a link (`PERAN_TIDAK_BOLEH`): a code of a store the caller is not pemilik of and a code that exists nowhere get the same answer, `PERAN_TIDAK_BOLEH {kolom: 'barang.kembaran_kode'}`, so the answer tells nothing about the other store's items; only a caller who is pemilik of every other store gets `KEMBARAN_TIDAK_VALID {sebab: 'tidak_ditemukan'}` for an unknown code. A rule (a)–(d) of 2.3.7 that fails is `KEMBARAN_TIDAK_VALID {kolom: 'barang.kembaran_kode', sebab: 'diri_sendiri' \| 'toko_sama' \| 'satuan' \| 'berantai' \| 'sudah_dipakai'}`; a change of `satuan_dasar` or `qty_pecahan_boleh` of a linked item (either end) is `KEMBARAN_TIDAK_VALID {kolom: 'barang.satuan_dasar' \| 'barang.qty_pecahan_boleh', sebab: 'satuan'}` unless the same call removes its own link. A code in the payload locks every store the caller is pemilik of (4.3 order), so the twin's store is locked without a lookup first | `{barang, satuan, kode_toqoo_dipindah: [{kode_toqoo, dari_barang}]}` (`barang.kembaran_id` [rev 3.28]) | `KODE_SUDAH_DIPAKAI`, `SATUAN_DASAR_WAJIB_ISI_1`, `SATUAN_DASAR_TERKUNCI`, `KEMBARAN_TIDAK_VALID` [rev 3.28], `PERAN_TIDAK_BOLEH` (the twin's store) [rev 3.28] | by 13 Dec |
| `ubah_harga` | P | D | `{harga: [{satuan_jual_id, tingkat, harga \| null}]}` | `{harga: [{id}]}` | `SATUAN_TIDAK_VALID`, `HARGA_STANDAR_WAJIB` | by 13 Dec |
| `impor_barang` | P | D | `{batch_impor, barang: [sheet Barang rows, keys a..m by column letter (rev 3.4: m = Boleh dijual pecahan; [rev 3.19] n = Merek, optional: a version 5 file without it keeps the stored brand; [rev 3.28] o = Kembaran, optional, the twin's item code: empty or absent keeps the link (an import never removes one), a bad code is `BARIS_TIDAK_VALID`; the links are set after every item of the call is written, in row order, by the rule of `simpan_barang` (2.3.7, decision 300), and a refusal is a row error of column O (`PERAN_TIDAK_BOLEH`, the same for another store's code and an unknown one, or `KEMBARAN_TIDAK_VALID` with the reason); a changed F or M on an item linked now is `KEMBARAN_TIDAK_VALID` in that column), plus baris (sheet row number)], satuan_harga: [sheet Satuan & Harga rows, keys a..f and h, plus baris (rev 3.4: column G Harga modal is never sent: cost stays out of the catalogue, 4.5 "Opening load", and a row with key g refuses the call, 4.3; [rev 3.5] column H Catatan is sent only for the example-row rule and is never stored, like `impor_supplier`'s column I)], toqoo: [{baris, kode_toqoo, nama_toqoo}] (rev 3.2, optional; rev 3.4: rows of Toqoo's Laporan Stok Aktual, ID/Kode SKU and Nama SKU, job 4)}` (parsed by the web app; the formula columns are not sent; rules below) | `{laporan: {barang_baru, barang_diubah, satuan_baru, harga_baru, kode_toqoo_dipindah, supplier_belum_cocok: [{baris, kode, nama}] (rev 3.5: Barang K matched to no supplier, 4.6), peringatan: [{baris, pesan}]}}` | `IMPOR_ADA_GALAT` (rincian: every row error; nothing is saved) | by 13 Dec |
| `simpan_pelanggan` | J | D | `{pelanggan: {id \| null, kode, nama, …}}`. Only `pemilik` may set `terima_komisi`. [rev 3.5] On an existing customer with `terima_komisi` true (stored or new) or with `jenis_nota_biasa` `faktur_pajak`, only `pemilik` may change `jenis_identitas`, `nomor_identitas`, `nama` and `orang_badan` (decision 166): they are the commission payee's and the faktur buyer's tax identity. Only `pemilik` may move an existing customer off `jenis_nota_biasa` `faktur_pajak` (`UBAH_KHUSUS_PEMILIK {kolom: 'jenis_nota_biasa'}`), so the rule cannot be passed by switching to `eceran`, changing the identity, and switching back; any selling role may switch an `eceran` customer to `faktur_pajak` | `{pelanggan}` | `KODE_SUDAH_DIPAKAI`, `IDENTITAS_TIDAK_VALID` (rincian `{kolom}`; [rev 3.5] `{kolom, sebab: 'faktur_pajak'}` for a `faktur_pajak` customer without a 16-digit NPWP/NIK or without an address, not `simpan_nota`'s `FAKTUR_IDENTITAS_KURANG` / `FAKTUR_ALAMAT_KURANG`), `UBAH_KHUSUS_PEMILIK {kolom}` | by 13 Dec |
| `simpan_syarat_pelanggan` | P | D | `{pelanggan_id, tingkat_harga, tempo_boleh, limit_tempo, lama_tempo_hari}` | `{syarat}` | `PELANGGAN_TIDAK_DITEMUKAN` | by 13 Dec |
| `impor_pelanggan` | P | D | `{batch_impor, pelanggan: [sheet Pelanggan rows, keys a..s, plus baris]}` (rev 3.4: column T Nama di Toqoo is gone; rules below) | `{laporan: {pelanggan_baru, pelanggan_diubah, syarat_baru, syarat_diubah, diturunkan: [{baris, kode, dari, ke}], peringatan: [{baris, pesan}]}}` | `IMPOR_ADA_GALAT` | by 13 Dec |
| `ubah_keanggotaan` | P | D | `{pengguna_uid, peran, aktif}` (on `p_toko`). [rev 3.5] After the store lock it takes the target's `pengguna` row, and when a `pemilik` steps down the other owners' rows, `FOR SHARE`, so it waits for a `simpan_pengguna` switching one of them off (decision 165) | `{keanggotaan}` | `PEMILIK_TERAKHIR` | by 13 Dec |
| `simpan_pengguna` | P | SV | `{uid, nama, aktif}` (after the server function created the Auth account). [rev 3.5] A `uid` containing `:` is refused `MUATAN_TIDAK_VALID {kolom: 'uid'}` (4.9: a link is never a user). On a user other than the caller who already exists, that user must have a membership (active or not) in the envelope store and the caller must be `pemilik` of **every** store where that user holds an active membership, else `BUKAN_ANGGOTA {pengguna_uid}`; a new uid (the server function's first call, before `ubah_keanggotaan`) is not limited. Switching a user off first takes `_kunci_toko` of every store where that user is an active `pemilik`, in ascending id and before the user's row lock, then checks under those locks that each such store keeps another active pemilik (decision 165). The set is read again after the user's row lock: a store where the user became `pemilik` meanwhile fails the call with 40001, unlogged, and the device resends (4.2). The audit row carries `toko_id` NULL and the envelope store inside `sesudah` | `{pengguna}` | `PEMILIK_TERAKHIR {pengguna_uid, toko_id}` [rev 3.5] | by 13 Dec (PIN phase) |
| `simpan_keranjang` | J in **each** store | D | `{keranjang_id, bagian: [{toko_id, <simpan_nota payload without versi>}] (exactly 2, different stores)}` | `{nota: [<nota>, <nota>]}` | `KERANJANG_TIDAK_VALID`, every `simpan_nota` code with `rincian.toko_id`; [rev 3.31] `KEMBARAN_MASIH_ADA` is checked once both parts have taken their stock, per part in ascending `toko_id`, so a cart that takes the old stock to zero in one store and the rest from its twin in the other passes (decision 303, decision C) | [rev 3.14] from the first selling day (decision 284; was 1 Feb 2027) |
| `simpan_supplier` [rev 3] | P + A [rev 3.47] (A where `admin_penuh`) | D | `{supplier: {id \| null, nama, npwp, pkp, alamat, telepon, tempo_hari, harga_termasuk_ppn, ekspedisi, catatan, aktif}}` | `{supplier, barang_ditautkan}` | `NAMA_SUPPLIER_SUDAH_ADA`, `NPWP_TIDAK_VALID`, `SUPPLIER_TIDAK_DITEMUKAN` | by Sun 20 Dec (4.6) |
| `simpan_syarat_supplier` [rev 3] | P + A [rev 3.47] (A where `admin_penuh`) | D | `{supplier_id, tempo_hari, catatan}` | `{syarat}` | `SUPPLIER_TIDAK_DITEMUKAN` | by Sun 20 Dec |
| `impor_supplier` [rev 3] | P | D | `{batch_impor, supplier: [sheet Supplier rows, keys a..i, plus baris]}` (rev 3.1: column I is sent for the example-row rule only, never stored) | `{laporan: {supplier_baru, supplier_diubah, barang_ditautkan, mirip, npwp_15, telepon_angka, tidak_ada_di_berkas, barang_belum_cocok, peringatan}}` | `IMPOR_ADA_GALAT` (row codes `BARIS_CONTOH`, `NAMA_SUPPLIER_GANDA`, `NPWP_TIDAK_VALID`, `NPWP_SEBAGAI_ANGKA`) | by Sun 20 Dec |
| `simpan_pembelian` [rev 3] | P (S with an owner's approval when `pembelian_oleh_senior`, 4.6 Roles; [rev 3.47] + A with an owner's approval where `admin_penuh`) | D | 4.6 | `{pembelian, penyelesaian, faktur_masukan_id, pembayaran_supplier_id}` | 4.6 | by Sun 20 Dec (**full**, 4.6) |
| `catat_faktur_masukan` [rev 3] | P (S when `pembelian_oleh_senior`; [rev 3.47] + A where `admin_penuh`) | D | `{pembelian_id \| pembagian_ongkir_id, jenis, nomor_faktur, tanggal_faktur, dpp, ppn, npwp_penjual \| null, alasan}`; [rev 3.48] `dibatalkan` also `faktur_masukan_id \| null` (optional, decision 336) | `{faktur_masukan: {id, dapat_dikreditkan}}`; warnings `PKP_TANGGAL_BEDA`, `PPN_FAKTUR_BEDA`, `NPWP_SUPPLIER_DIPERBARUI`, `NPWP_FAKTUR_BEDA`, [rev 3.47] `NPWP_SUPPLIER_TIDAK_DIPERBARUI` | `PEMBELIAN_TIDAK_DITEMUKAN`, `PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN`, `FAKTUR_SUDAH_DITERIMA`, `FAKTUR_BELUM_DITERIMA`, `FAKTUR_SUPPLIER_NON_PKP`, `PEMBELIAN_SUDAH_DIBALIK`, `NPWP_TIDAK_VALID`, `ALASAN_WAJIB`, [rev 3.48] `DOKUMEN_TIDAK_DITEMUKAN {kolom: 'faktur_masukan_id'}`, `FAKTUR_SUDAH_DIGANTI {faktur_masukan_id, faktur_berlaku_id}` | by Sun 20 Dec |
| `cek_faktur_masukan` [rev 3.48] | P + A (A where `admin_penuh`); never S (decision 335) | D | `{faktur_masukan_id, hasil: 'cocok' \| 'beda', catatan \| null}` (4.6) | `{cek_faktur_masukan: {id, faktur_masukan_id, hasil, catatan, ada_selisih}, selisih: {npwp_beda, selisih_dpp, dpp_beda, selisih_ppn, ppn_beda, faktur_setelah_invoice}}` | `DOKUMEN_TIDAK_DITEMUKAN {kolom: 'faktur_masukan_id'}`, `PEMBELIAN_SUDAH_DIBALIK`, `PEMBAGIAN_ONGKIR_SUDAH_DIBALIK`, `FAKTUR_SUDAH_DIGANTI {faktur_berlaku_id}`, `ALASAN_WAJIB {kolom: 'catatan', ada_selisih}` | admin back office A2 |
| `koreksi_pembelian` [rev 3] | P | D | `{pembelian_id, alasan, persetujuan_id, pengganti}` | `{pembelian_lama, pembelian_baru, pindahan, kredit_supplier}` | `PEMBELIAN_SUDAH_DIBALIK`, `PEMBELIAN_ADA_ONGKIR`, `KOREKSI_SUPPLIER_BEDA`, `PERSETUJUAN_*`, every `simpan_pembelian` code | by Sun 20 Dec |
| `batalkan_pembelian` [rev 3] | P | D | `{pembelian_id, alasan, persetujuan_id}` | `{pembelian, pembalikan_id, kredit_supplier}` | `PEMBELIAN_TIDAK_DITEMUKAN`, `PEMBELIAN_SUDAH_DIBALIK`, `PEMBELIAN_ADA_ONGKIR`, `PERSETUJUAN_*` | by Sun 20 Dec |
| `simpan_pembagian_ongkir` [rev 3] | P (S with an owner's approval when `pembelian_oleh_senior`; [rev 3.47] + A with an owner's approval where `admin_penuh`) | D | 4.6 | `{pembagian_ongkir}` | `SUPPLIER_TIDAK_DITEMUKAN`, `SUPPLIER_NONAKTIF`, `SUPPLIER_BUKAN_EKSPEDISI`, `TAGIHAN_ONGKIR_GANDA`, `DOKUMEN_ADA_DI_TOKO_LAIN`, `TANGGAL_DOKUMEN_TIDAK_VALID`, `PERSETUJUAN_*` (senior), `STOK_AWAL_BELUM_DIMUAT`, `ONGKIR_TOKO_LAIN`, `VOLUME_BARANG_KOSONG`, `PEMBELIAN_SUDAH_DIBALIK`, payment codes | by Sun 20 Dec |
| `batalkan_pembagian_ongkir` [rev 3] | P | D | `{pembagian_ongkir_id, alasan, persetujuan_id}` | `{pembagian_ongkir: {id, status: 'dibalik'}, kredit_supplier}` | `PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN`, `PEMBAGIAN_ONGKIR_SUDAH_DIBALIK`, `PERSETUJUAN_*` | by Sun 20 Dec |
| `kaitkan_kas_pembelian` [rev 3] | P | D | `{mutasi_uang_id, pembelian_id \| pembagian_ongkir_id, jumlah}` | `{alokasi: {id, sisa_sesudah}}` | `KAS_BUKAN_PEMBELIAN_TUNAI`, `KAS_SUDAH_DIKAITKAN`, `BAYAR_LEBIH_DARI_SISA`, `TAGIHAN_TIDAK_DITEMUKAN` | by Sun 20 Dec |
| `bayar_supplier` [rev 3] | P (S with an owner's approval when `pembelian_oleh_senior`; [rev 3.47] + A with an owner's approval where `admin_penuh`, never `tempat 'laci'`) | D | 4.8 | `{pembayaran_supplier, mutasi_uang_id, tagihan}` | `BAYAR_ALOKASI_TIDAK_SAMA`, `BAYAR_LEBIH_DARI_SISA`, `KREDIT_TIDAK_CUKUP`, `TAGIHAN_TIDAK_DITEMUKAN`, `SUPPLIER_TIDAK_DITEMUKAN`, `PEMBELIAN_SUDAH_DIBALIK`, `PERSETUJUAN_*` (senior), session codes | by Sun 20 Dec |
| `batalkan_pembayaran_supplier` [rev 3] | P | D | `{pembayaran_supplier_id, alasan, persetujuan_id, tarik: [{pembelian_id \| pembagian_ongkir_id, jumlah}] \| null}` (rev 3.1, 4.8) | `{pembayaran_supplier: {id, status: 'dibalik'}, tagihan: [{id, sisa_sesudah}]}` | `PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN`, `PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK`, `PEMBAYARAN_SUDAH_DIPINDAH`, `TARIK_TIDAK_SAMA`, `TARIK_LEBIH_DARI_KREDIT`, `TAGIHAN_TIDAK_DITEMUKAN`, `PERSETUJUAN_*`, session codes | by Sun 20 Dec |
| `mulai_opname` [rev 3] | P | D | `{jenis, lengkap, area, judul, catatan}` | `{stok_opname}` | `OPNAME_MASIH_TERBUKA`, `OPNAME_AWAL_ADA_STOK`, `AREA_TIDAK_VALID`, `STOK_AWAL_BELUM_DIMUAT` (`jenis 'stok'`, rev 3.10) | by Sun 27 Dec (4.9) |
| `buat_tautan_hitung` [rev 3] | P | SV | `{stok_opname_id, nama_penghitung, area, hitung_ulang, ikat_ponsel, kode_hash, berlaku_sampai}` (filled by the signed-in `buatTautanHitung` function through `BuatTautanServer`, 7.6) | `{tautan_hitung}` (no code) | `OPNAME_TIDAK_TERBUKA`, `TAUTAN_AREA_BENTROK`, `TAUTAN_TERLALU_BANYAK`, `AREA_TIDAK_VALID` | by Sun 27 Dec |
| `tarik_tautan_hitung` [rev 3] | P | D | `{tautan_hitung_id}` | `{tautan_hitung: {id, ditarik_pada}}` | `TAUTAN_TIDAK_DITEMUKAN`, `TAUTAN_SUDAH_DITARIK` | by Sun 27 Dec |
| `buka_tautan_hitung` [rev 3] | the link (no role) | H | `{tautan_hitung_id, perangkat_hash}` (filled by the function; a fresh request key on every open, 7.6) | `{tautan}` | `TAUTAN_TIDAK_BERLAKU`, `TAUTAN_KEDALUWARSA`, `TAUTAN_SUDAH_DIPAKAI`, `TAUTAN_PERANGKAT_LAIN` (only when `ikat_ponsel`) | by Sun 27 Dec |
| `kirim_hitung` [rev 3] | the link (no role) | H | `{tautan_hitung_id, perangkat_hash, waktu_kirim_ponsel, baris}` | `{tautan_hitung_id, jumlah_baris, diterima_pada}` | the four link codes, `BARIS_HITUNG_TERLALU_BANYAK`, `BARIS_HITUNG_AREA_LAIN`, `BARANG_TOKO_LAIN`, `SATUAN_TIDAK_VALID`, `QTY_HARUS_BULAT`, `QTY_PECAHAN_TIDAK_VALID` (2.1 rule 7, per item) [rev 3.4] | by Sun 27 Dec |
| `kirim_hitung_pc` [rev 3.21] (decision 291) | J | D | `{stok_opname_id, baris: [{barang_id, satuan_jual_id, qty, area, catatan}], berlaku_sebelum}` (`qty` in the item's base unit, or [rev 3.22] (decision 292) in the unit `satuan_jual_id` names; `satuan_jual_id`, `catatan` and [rev 3.22] `berlaku_sebelum {"<area>": tautan_hitung_id \| null}` optional) | `{tautan_hitung_id, stok_opname_id, area, jumlah_baris, diterima_pada}` (no stock, no cost) | `OPNAME_TIDAK_DITEMUKAN`, `OPNAME_TIDAK_TERBUKA {stok_opname_id, status}`, `BARIS_HITUNG_TERLALU_BANYAK`, `BARANG_TOKO_LAIN`, `SATUAN_TIDAK_VALID`, `BARIS_HITUNG_AREA_LAIN`, `QTY_HARUS_BULAT`, `QTY_PECAHAN_TIDAK_VALID`, `QTY_TIDAK_VALID` (kirim_hitung's row checks and `rincian`); [rev 3.21 review] `TAUTAN_TERLALU_BANYAK {batas: 100}` ([rev 3.22] (decision 292) no longer for a non-owner on an area counted by someone else: any caller may replace any area's count); [rev 3.22] `TAUTAN_AREA_BENTROK {area, nama_penghitung, tautan_hitung_id, dipakai_pada}` when `berlaku_sebelum` names another link than the one counting the area now (4.9 step 6) | with the count screens |
| `tutup_hitung_opname` [rev 3] | P | D | `{stok_opname_id, buka_lagi}` | `{stok_opname: {id, status}}` | `OPNAME_TIDAK_DITEMUKAN`, `OPNAME_TIDAK_TERBUKA`, `OPNAME_SUDAH_SELESAI`, `OPNAME_MASIH_TERBUKA` (reopening an open count, rev 3.10) | by Sun 27 Dec |
| `setujui_opname` [rev 3] | P | D | `{stok_opname_id, tidak_dihitung, catatan}`; [rev 3.10] `area_kosong` (decision 247) | `{stok_opname, ringkasan, hasil}`; [rev 3.10] `area_kosong`; warning `PEMBALIKAN_SETELAH_HITUNG` (decision 242) | `OPNAME_BELUM_DITUTUP`, `OPNAME_SUDAH_SELESAI`, `OPNAME_KOSONG`, `OPNAME_BELUM_LENGKAP`; [rev 3.10] `OPNAME_AREA_BELUM_DIHITUNG`, `AREA_TIDAK_VALID` | by Sun 27 Dec |
| `batalkan_opname` [rev 3] | P | D | `{stok_opname_id, alasan}` | `{stok_opname: {id, status: 'dibatalkan'}}` | `OPNAME_SUDAH_SELESAI`, `ALASAN_WAJIB` | by Sun 27 Dec |
| `simpan_kategori_biaya` [rev 3] | P | D | `{kategori: {id \| null, nama, urutan, aktif}}` | `{kategori_biaya}` | `KATEGORI_SUDAH_ADA`, `KATEGORI_TIDAK_DITEMUKAN` | Phase 3 (Biaya screen, about Mon 22 Feb) |
| `tandai_kategori_biaya` [rev 3] | P | D | `{mutasi_uang_id, kategori_biaya_id \| null}` | `{kategori_mutasi_uang: {id}}` | `MUTASI_BUKAN_BIAYA`, `KATEGORI_TIDAK_DITEMUKAN` | Phase 3 |
| `putuskan_ppn_masukan` [rev 3.1] | P | D | `{pembelian_id \| pembagian_ongkir_id, jenis: 'dibebankan'\|'dikreditkan'\|'pembalikan', keputusan_id (pembalikan only), alasan}` (4.6) | `{keputusan_ppn_masukan: {id, jumlah, kredit_efektif}}` | `PEMBELIAN_TIDAK_DITEMUKAN`, `PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN`, `KEPUTUSAN_PPN_SUDAH_ADA`, `KEPUTUSAN_PPN_TIDAK_SESUAI`, `KEPUTUSAN_TIDAK_DITEMUKAN`, `ALASAN_WAJIB` | by Sun 20 Dec |
| `simpan_pin` [rev 3.5] | J | SV | `{pin_hash, pengguna_uid?}`: `pin_hash` is the PIN function's `v1$<salt>$<hash>` (2.3.5); without `pengguna_uid` the caller's own PIN, another user's only as 2.3.5 "Setting a PIN" says. Sent only by the PIN function (method `atur`) under the device's key; the payload is kept only as a stub (`_aksi_rahasia`) | `{pengguna_uid, diubah_pada}` | `UBAH_KHUSUS_PEMILIK`, `BUKAN_ANGGOTA {pengguna_uid}` | by 13 Dec (PIN phase) |
| `catat_coba_pin` [rev 3.5] | J | SV | `{berhasil, tujuan_uid}`, sent only by the PIN function (method `periksa`) after its own comparison, under a random key of its own (2.3.5 "Checking a PIN"). The try is counted against the caller, the asker | `{terkunci, terkunci_sampai, salah_berturut}`; the function adds `cocok` only on a fresh answer that is not `terkunci` (2.3.5) | `BUKAN_ANGGOTA {pengguna_uid}` (`tujuan_uid` is not an active `kasir_senior` or `pemilik` of the store; nothing is counted) | by 13 Dec (PIN phase) |

Notes on the signature-only actions:
- **`simpan_keranjang` and the envelope store** (checked 6 Dec, rev 3). The envelope's `p_toko` must be one of the two `bagian` stores (else `KERANJANG_TIDAK_VALID`); it is only the store under which `permintaan_aksi` and `JawabanAksi` find the request. The body:
  1. reads both parts; exactly two, different stores, each a store the caller belongs to;
  2. runs `_cek_pemanggil(ctx, bagian.toko_id)` for **each** part (roles J in each store; `BUKAN_ANGGOTA` / `PERAN_TIDAK_BOLEH` carry `rincian.toko_id`);
  3. takes both store locks in ascending `toko_id` (4.3);
  4. calls `_simpan_satu_nota(ctx, bagian.toko_id, bagian, {keranjang_id})` per part in ascending `toko_id`. Each part gets its own number from its own store's counter and prefix (`penghitung_nota (toko_id, tanggal)`; prefixes differ by `AWALAN_SUDAH_DIPAKAI`, so a number is never shared between stores), its own tax settings, its own customer terms and its own drawer;
  5. any refusal in either part refuses the whole cart (the inner subtransaction, 4.2): both notas or none. `nota_toko_kunci_uidx` is per store, so both notas carry the same `kunci_perangkat`; `nota_toko_keranjang_uidx` stops a second nota of the same cart in one store.

  The Kasir screen therefore loads `KatalogKasir` for **every** store the user is a member of (one call per store whose selling has started; the device copy and its freshness are 8.5) and splits the cart by `barang.toko_id`; nothing in the cart decides an item's store but the item itself (hard rule). [rev 3.14] (decision 284) Both stores start on the first selling day, so the screen sends `simpan_keranjang` for a two-store cart from then on; a one-store cart sends `simpan_nota` as before.
- **Numbering per store** (checked 6 Dec): `_nomor_nota_berikut(toko, ctx.tanggal, toko.awalan_nota, …)` keys the counter by store and WIB date, inside the store lock, after every check; a Koreksi replacement takes `<old>-K…` of its own store; a paper nota keeps the paper number, unique per store (`nota_toko_nomor_uidx`). No other routine in rev 3 uses the nota counter: purchases keep the supplier's own number (`pembelian.nomor_nota`, unique per store and supplier while not reversed), and counts, links and payments have ids only.
- **Approval kinds (rev 3):** `permintaan_persetujuan.jenis_aksi` adds `koreksi_pembelian`, `batalkan_pembelian`, `batalkan_pembagian_ongkir`, `batalkan_pembayaran_supplier`; `minta_persetujuan` takes `rujukan_id` (the purchase, freight bill or payment) instead of `nota_id` for these kinds, and `nilai_banding` is computed from that record (4.6, 4.8). Rev 3.1 adds `pembelian`, `pembagian_ongkir` and `bayar_supplier` (a senior's entry when `pembelian_oleh_senior`, 4.6 Roles; `rincian` carries the whole payload the senior will send, `nilai_banding` its total, computed by the database) and `pajak_surut` (3.1). Only `pemilik` may decide any of them (`PERSETUJUAN_SENDIRI_DILARANG` / `BATAS_PERSETUJUAN_LEWAT` never apply because a senior cannot decide them at all: `PERAN_TIDAK_BOLEH`). **[rev 3.8]** (decision 201) For these kinds the payload has no `nota_id` (`MUATAN_TIDAK_VALID {kolom: 'nota_id'}`) and `rincian` is an object; the four reversal kinds are asked by `pemilik` only, with `rujukan_id` required (the document of this store, not reversed: the `…_TIDAK_DITEMUKAN` / `…_SUDAH_DIBALIK` codes of the using action), `nilai_banding` = its total (Koreksi: `greatest(old total, rincian.pengganti.total_tampil)`, `rincian.pengganti` required), the freight bill's `jumlah`, the payment's `jumlah`; the three senior kinds are asked by `kasir_senior` (with `pembelian_oleh_senior`) or `pemilik`, without `rujukan_id`, `nilai_banding` = `rincian.total_tampil` (`pembelian`) or `rincian.jumlah`. At use `_pakai_persetujuan` binds `rujukan_id` (the document), `muatan` (the senior's payload without `versi` and `persetujuan_id`, compared whole) and `pengganti` (Koreksi's replacement, compared whole): `PERSETUJUAN_TIDAK_COCOK {kolom}`. `pajak_surut` stays `PERSETUJUAN_BELUM_DIDUKUNG` until its action exists. **[rev 3.47]** (decision 330) An `admin` asks only for the three senior kinds, on a store whose `admin_penuh` is on (else `PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'}`); any other kind, the counter's and the four reversal kinds included, is `PERAN_TIDAK_BOLEH {jenis_aksi, peran: 'admin'}`. An admin decides no approval (`putuskan_persetujuan` is S).
- **Route sets (rev 3):** **H** = `H, T`: the count-link server function (7.6) and tests. `_jalur_boleh` for the two H actions is `{H, T}` (H from the function; T only for tests and tools, `_cek_tautan` step 1); `_peran_boleh` is not consulted for them (`_cek_tautan` replaces `_cek_pemanggil`, 4.9).
- **Approval use (by Sun 20 Dec).** Each approval-dependent option takes an approval id. The helper `_pakai_persetujuan(ctx, p_id, p_jenis_aksi, p_nilai_banding)` checks:
  - the `minta` row exists in this store, with this `jenis_aksi`;
  - a `putusan` row says `disetujui`;
  - not expired;
  - the recomputed `nilai_banding` is not above the approved one;
  - [rev 3.6] it is for this entry (decision 176, 177): the 5-argument form `_pakai_persetujuan(ctx, p_id, p_jenis_aksi, p_nilai_banding, p_cocok jsonb)` compares what the using action is about to write with the request, each mismatch `PERSETUJUAN_TIDAK_COCOK`:
    - `nota_id`: the request's `nota_id` equals the nota ended by `koreksi_nota` / `batalkan_nota`, or `p_opsi.mengganti_nota_id` for a cart approval (NULL for a new sale) `{nota_id, diharapkan}`. An approval asked for nota A never ends or replaces nota B;
    - `diskon` not above the approved `rincian.jumlah`; `ongkir` not above `rincian.ongkir`; the nota's tier equal to `rincian.tingkat_harga`; the tempo customer equal to `rincian.pelanggan_id`; every line using a `harga_manual` approval of `rincian.satuan_jual_id` at a price not below `rincian.harga` `{kolom, nilai, disetujui}`;
    - `koreksi`: the replacement total not below the approved `rincian.pengganti.total_tampil` `{kolom: 'total_baru', ...}`, so no more money goes back than the approver saw. **[rev 3.7]** That holds only while nothing is paid after the decision; the money back itself is compared too (next bullet, decision 189).
    - **[rev 3.7]** (decision 189) `koreksi` and `batalkan`: `uang_kembali`, the money that goes back at this use (below), not above the money back the approver saw, `greatest(0, −nilai_selisih)` of the request (Batalkan: `_dibayar(old)` at the request; Koreksi: `_dibayar(old) − total_tampil`) `{kolom: 'uang_kembali', nilai, disetujui}`, whoever decided it, `pemilik` included. A payment taken after the decision (a `terima_pembayaran_tempo`) is therefore never refunded on that approval; a new approval, asked after the payment, shows the refund.
    - **[rev 3.7]** (decision 182) every cart kind: `kunci_perangkat` = `ctx.kunci` of the saving action (`simpan_nota`, or `koreksi_nota` for a replacement) equal to the request's `rincian.kunci_perangkat` `{kolom: 'kunci_perangkat', nilai, disetujui}`, so an approval asked for one sale is never used on another; `pelanggan_id` = the nota's customer equal to the request's `rincian.pelanggan_id` (Pelanggan umum when the request named none) `{kolom: 'pelanggan_id', ...}`, for every cart kind; a `harga_manual` approval used by more than one line `{kolom: 'baris', nilai}`.

  **[rev 3.7]** (decision 183) The self-approval rules of `putuskan_persetujuan` are judged again at use. `koreksi_nota` and `batalkan_nota` pass `uang_kembali` in `p_cocok`, the money that goes back at this use (Batalkan: `_dibayar(old)`; Koreksi: `greatest(0, _dibayar(old) − new total)`). When it is above 0 and the `putusan` row's `diputuskan_oleh` is the requester (`diminta_oleh`) or the caller using the approval (`ctx.uid`), and that approver is not `pemilik` of the store now (`_peran_di`), the use is `PERSETUJUAN_SENDIRI_DILARANG {jenis_aksi, uang_kembali}` and nothing is written. Reason: a senior may approve their own Batalkan of an unpaid tempo nota (decision 178), and a `terima_pembayaran_tempo` taken after the decision would otherwise be refunded from the drawer on that approval; the same holds for an approval the senior decided for a cashier and then uses themselves. This check runs after the entry checks, before the `dipakai` row. **[rev 3.7]** (decision 190) `catat_kas_keluar` passes `kas_keluar` (the amount) and `batas_bebas` (`batas_kas_keluar_bebas`) in `p_cocok`: an amount above the free limit on an approval decided by its requester or by the caller using it, not `pemilik` of the store now, is `PERSETUJUAN_SENDIRI_DILARANG {jenis_aksi: 'kas_keluar', jumlah}`, the "own `kas_keluar` above the limit" rule judged again at use (a senior never takes out cash above the limit on an approval only they decided). Then the `uang_kembali` comparison above (decision 189), after the self-approval rules.

    The `dipakai` row keeps `p_cocok` in `rincian` (what was actually used). **[rev 3.7]** `kas_keluar` now uses the 5-argument form too (decision 190); no built action uses the 4-argument form, which stays for the actions still to come.

  It then inserts the `dipakai` row (`kunci_pakai` unique: one use per approval). Codes: `PERSETUJUAN_TIDAK_DITEMUKAN`, `PERSETUJUAN_BELUM_DIPUTUSKAN`, `PERSETUJUAN_DITOLAK`, `PERSETUJUAN_KEDALUWARSA`, `PERSETUJUAN_SUDAH_DIPAKAI`, `PERSETUJUAN_TIDAK_COCOK`, **[rev 3.7]** `PERSETUJUAN_SENDIRI_DILARANG`.

  [Builder decision] Every Koreksi and Batalkan carries an approval row, also when the actor is pemilik. Reason: one path, and every one appears in the closing summary as the proposal asks. The server function creates the `minta` and `putusan` rows in one go after the PIN when the actor may approve their own request.
- **Koreksi and Batalkan (rule 6).** Common parts:
  - Dated the day they are made (`ctx.tanggal`). Cash moves only through the session open that day (`SESI_KAS_BELUM_DIBUKA`, `SESI_KAS_HARI_LALU`).
  - The store lock is taken first (4.3 order). A second Koreksi or Batalkan of the same nota waits on it, then reads the first one's `kejadian_nota` row and gets `NOTA_SUDAH_BERAKHIR` (under REPEATABLE READ it fails with 40001 instead and the resend gets that code, 4.2). `kejadian_nota_nota_akhir_uidx` is the last guard.
  - The old nota gets `kejadian_nota` (`diganti` or `dibatalkan`, `nota_akhir` = old id, `alasan`, `persetujuan_id`).
  - Its stock comes back through reversing movements (`membalik_mutasi_id`), back into the original layers, at each layer's **effective cost now** (`_kembali_ke_lapisan`, 4.7) [rev 3]. An open movement is reversed as an open movement, after its settlements are undone (`_balik_terbuka`, 4.7). Then `_selesaikan_stok_minus` runs for each item, because the returned stock may cover another sale's open quantity.
  - **Coretax task.** If the old nota has a `coretax` row (its faktur was already uploaded), a `tugas_coretax` row is added on the old nota with `coretax_status` `'perlu_pengganti'` (Koreksi) or `'perlu_pembatalan'` (Batalkan); `data.tugas_coretax` is then true and the owner's Coretax list shows it until done (2.3.17). A nota without a `coretax` row needs no task: an ended nota is left out of the monthly Coretax list.
  - The senior limit and self-approval rules of `putuskan_persetujuan` apply through the approval.
  - [rev 3.31] (decision 303) Old stock first: a Koreksi replacement is refused `KEMBARAN_MASIH_ADA` only when it sells more of a twin item (base units, summed over its lines) than the old nota did while the old stock lasts (5.2 `_cek_kembaran_jual`); a correction that keeps or lowers that quantity is never refused, so a nota made before the old stock came back can always be corrected. A Batalkan needs no rule: the old stock it returns is sold first by the next sale.
- **Koreksi money** (`koreksi_nota`). `pengganti` carries no `pembayaran`; the database settles the money:
  1. `P := _dibayar(old)` (2.3.16); `T := v_h.total` of the replacement.
  2. **Carried:** `B := least(P, T)`. If `B > 0`, a `pembayaran` row `jenis 'pindahan'`, `metode 'pindahan'`, `jumlah B`, `nota_id` = new, `nota_asal_id` = old. No money row.
  3. **More to pay** (`T > P`): `selisih` must be present (else `KOREKSI_SELISIH_TIDAK_VALID {arah: 'tambah', jumlah: T − P}`); a `pada_nota` row on the new nota with `selisih.metode` (`tunai`, `transfer` or `tempo`) for `T − P`, with all the checks of 5.3 step 13. For tempo, `_saldo_tempo(…, p_kecuali => old)` so the old nota's own tempo is not counted twice, and the approval `pengganti.persetujuan_tempo_id` applies as in `simpan_nota`. For an unpaid tempo nota this is the "amount owed changes instead of a refund" case: `P = 0`, and the whole new total is tempo.
  4. **Money back** (`P > T`): `selisih` must be present with metode `tunai` or `transfer` (else `KOREKSI_SELISIH_TIDAK_VALID {arah: 'kembali', jumlah: P − T}`); a `pembayaran` row `jenis 'pengembalian'` on the **old** nota for `P − T`, and `mutasi_uang 'pengembalian'` (−) on `laci` (today's session) or `rekening`.
  5. **Equal** (`P = T`): `selisih` must be null (else `KOREKSI_SELISIH_TIDAK_VALID {arah: 'nol', jumlah: 0}`). [Builder decision] A mismatch is refused, not ignored. Reason: the cashier must see the same direction and amount the database will book; the device computes them with `packages/hitung` from the old nota's payments (`NotaById`).
  6. The replacement is saved by `_simpan_satu_nota` with `asal 'pengganti'`, `nomor` `<old base>-K`, then `-K2`, `-K3`, `mengganti_nota_id` = old, `pembayaran_tetap` = the rows of steps 2–3 (5.2).
  7. The commission is asked again, pre-filled with the old one.

  Check (test): after a Koreksi, `_dibayar(new) = T` when settled by tunai or transfer, and `_dibayar(new) + tempo owed(new) = T` when settled by tempo.

  [rev 3.7] **The Koreksi screen.** Riwayat's nota detail offers `Koreksi nota` (and `Batalkan nota`) on an `aktif` nota to every role that runs actions (J: kasir, kasir_senior, pemilik; not konsultan); an ended nota shows "Nota ini sudah diganti." or "Nota ini sudah dibatalkan." and neither button. Koreksi opens the Kasir screen in Koreksi mode: the old nota's item lines, units, quantities, tier, discount, delivery fee and customer, prices read again from the copy, under a new key that is the `koreksi_nota` envelope key (kept until its ok answer, and named by the replacement's cart approvals, decision 182). The screen takes `P` as the old nota's paid amount (its payments with pindahan, less refunds, plus later pelunasan as `VRiwayatNota.sisa_tempo` tells) and shows the difference as "Kurang bayar", "Uang kembali" or "Tidak ada selisih"; it offers tunai, transfer or tempo for more to pay, tunai or transfer for money back, nothing when equal; `Alasan koreksi` is carried into the approval's Alasan. `Proses koreksi (F9)` [rev 3.43] asks one `koreksi` approval for this replacement (`rincian.pengganti.total_tampil`) and reuses it while the replacement is unchanged; on `KOREKSI_SELISIH_TIDAK_VALID {arah, jumlah}` the screen takes the database's direction and amount and the cashier saves again on the same key. **[rev 3.7]** (decision 189) The approval is reused only while the money back is not more than when it was asked; when the database's answer (`KOREKSI_SELISIH_TIDAK_VALID`, or `PERSETUJUAN_TIDAK_COCOK {kolom: 'uang_kembali', nilai}`, after which the screen shows "Uang kembali" of `nilai`) gives more money back, `Proses koreksi` asks a new approval. (decision 191) The old nota's customer is read by id (`PelangganById`, 8.2), not found in a page of `DaftarPelanggan`; `Simpan koreksi` waits while it loads and is refused on the device when it cannot be read ("Pelanggan … tidak bisa dimuat; pilih pelanggan lagi atau batal"), so a replacement never becomes Pelanggan umum unseen; the same holds for a held cart taken back from Ditahan. The item search offers only the old nota's store's items, and a line of another store is refused on the device before any approval is asked ("Koreksi tetap di toko nota lama (…); hapus barang toko lain"). Holding (Tahan) is off in Koreksi mode. The replacement prints as `NOTA PENGGANTI` (5.4; decision 187).
- **Batalkan money** (`batalkan_nota`). `R := _dibayar(old)`. `R > 0` and `pengembalian` null → `PENGEMBALIAN_WAJIB {jumlah: R}`. Otherwise a `pembayaran` row `jenis 'pengembalian'` on the old nota for `R` through `pengembalian.metode`, and its `mutasi_uang` (−). Tempo still owed on the old nota needs no row: an ended nota leaves `_saldo_tempo`.
- **Paper nota** (`simpan_nota_kertas`). The business date is `tanggal_kertas` (proposal 4: "it keeps the date and number written on the paper"):
  - `TANGGAL_KERTAS_TIDAK_VALID` if `tanggal_kertas > ctx.tanggal` or `< toko.mulai_jual`;
  - the tax settings in force on `tanggal_kertas`; `nota.tanggal = tanggal_kertas`; `tanggal_dimasukkan = ctx.tanggal`; `jatuh_tempo = tanggal_kertas + lama_tempo_hari`;
  - prices in force at the end of the paper date: `_harga_berlaku(…, least(ctx.waktu, ((tanggal_kertas + 1)::timestamp AT TIME ZONE 'Asia/Jakarta') − interval '1 microsecond'))`; a different price written on the paper goes through `harga_manual` ([rev 3.16] without approval, decision 286);
  - overdue and limit checks as of today (`ctx.tanggal`);
  - `nomor = nomor_kertas`, `nomor_urut` NULL; an existing number in the store gives `NOMOR_KERTAS_SUDAH_ADA` (checked under the store lock; `nota_toko_nomor_uidx` is the last guard); [rev 3.9] compared as `lower(btrim())` (decision 233), and a number of the till's own pattern is refused `MUATAN_TIDAK_VALID {kolom: 'nomor_kertas', sebab: 'pola_mesin'}` (decision 232);
  - [rev 3.9] `_cek_masa_terbuka(toko, tanggal_kertas)` after the store lock (decision 236);
  - cash goes into today's session (the drawer that holds it when it is entered).
- **`catat_coretax`** writes one `kejadian_nota` row `jenis 'coretax'` with the typed number, date (not in the future) and status (≤ 40 characters) on a `faktur_pajak` nota of the store. A later row supersedes an earlier one. Role P only; the consultant reads (`konsultan` runs no actions). [rev 3.26] (decision 298) `coretax_nomor` holds no whitespace of any kind (MUATAN_TIDAK_VALID {kolom: 'coretax_nomor', sebab: 'spasi'}); `coretax_tanggal` is not before the nota's `tanggal` (MUATAN_TIDAK_VALID {kolom: 'coretax_tanggal', sebab: 'sebelum_nota'}) and not after today (sebab 'masa_depan'); a `coretax_status` that reads `dibatalkan` in any letter case is stored as exactly `dibatalkan`, every other status as typed after trimming.
- **Imports** (`impor_barang`, `impor_pelanggan`; templates of job 2). The web app parses the sheets and sends the input columns by letter; the database applies the rules, so a re-run from any device gives the same result. All or nothing: any row error gives `IMPOR_ADA_GALAT` with every error in `rincian.baris: [{lembar, baris, kolom, kode, pesan}]`, and nothing is saved.
  - A row whose input columns are all blank (after trim) is skipped silently.
  - **Example rows are refused** (`BARIS_CONTOH`): a code (Kode barang, Kode pelanggan) or a name (Nama barang, Nama) that starts with `CONTOH` (case-insensitive, after trim), or a note (Barang L, Satuan & Harga H [rev 3.4; G before templat-barang version 5; rev 3.5: H is sent for this rule only and never stored], Pelanggan R) that contains the exact text `CONTOH - hapus`. A note that merely contains the word "contoh" is not an example row.
  - List values (Kategori, Satuan, Toko pemilik, Jenis, Orang/Badan, Jenis identitas, Jenis nota biasa, Ya/Tidak, Tingkat harga) are compared without case and stored in the database's own spelling.
  - Keys: Kode barang; Kode barang + Satuan jual; Kode pelanggan. Trimmed, compared without case. A key used twice in one file is a row error.
  - [rev 3.5] **Characters of a code** (decision 168). A Kode barang or Kode pelanggan taken by an action (`impor_barang`, `impor_pelanggan`, `simpan_barang`, `simpan_pelanggan`) is checked by `_kode_sah` against an allowlist stricter than the row rule `^\S{1,20}$` of 2.3.7 and 2.3.11, which stays as the backstop: 1–20 characters, each one printable ASCII (U+0021–U+007E) or a Latin letter or sign from U+00A1–U+00AC or U+00AE–U+024F. So no control or format character, space or separator of any kind (U+00A0 included), combining mark, filler (the Hangul fillers), variation selector, soft hyphen (U+00AD) or bidi control can be in a code. Toqoo IDs are Toqoo's own codes and are not narrowed (they are trimmed of spaces, tabs, line breaks and U+00A0). Reason: PostgreSQL's `\S` lets such characters through, and a code that looks like `PL2` but holds an invisible character is a different key that no search finds, so a later file could add a visual duplicate. A bad code is a row error `BARIS_TIDAK_VALID` (column A or S) in an import and `MUATAN_TIDAK_VALID {kolom: 'barang.kode' | 'pelanggan.kode'}` in `simpan_barang` / `simpan_pelanggan`; the zod schemas of `packages/kontrak` use the same class (`KODE_POLA`).
  - Each Toqoo ID (Barang C, split on commas and trimmed) appears once per file (`KODE_TOQOO_GANDA`); one that belongs to another item in the database is moved, reported in `kode_toqoo_dipindah`, and both items get `diubah_pada = ctx.waktu` [rev 3.2] (8.5.2).
  - [rev 3.4] **Boleh dijual pecahan** (Barang M, Ya/Tidak like the other list values): sets `barang.qty_pecahan_boleh`. Empty on insert: true when Satuan dasar (F) is `meter` (without case), else false; empty on a re-run keeps the stored value, and for a meter item stored false the report warns (`PECAHAN_KOSONG_TETAP`, decision 156: the template's "empty means Ya for meter" holds only on the first load); any other value is a row error. **Harga modal** (Satuan & Harga G) is never sent: the web app leaves the column out, so cost never passes through the catalogue routines (it is read only by the opening-load tool, below).
  - [rev 3.2] **Toqoo names** (`toqoo`, optional): each row sets `nama_toqoo` (trimmed), `diubah_pada` and `diubah_oleh` on the `barang_toqoo` row whose `kode_kunci` = `lower(trim(kode_toqoo))`, after the Barang rows are applied; a code that matches no row is listed in `peringatan` and creates nothing; an empty name leaves the stored one. [rev 3.2 review fix] A name longer than 100 characters is cut to 100 and listed in `peringatan`; `toqoo` rows never cause `IMPOR_ADA_GALAT` (Toqoo's export is a foreign file and must not block the owner's catalogue). The web app reads the export's ID and name columns; nothing else of it is sent. [rev 3.4] The file is Toqoo's **Laporan Stok Aktual** (columns ID/Kode SKU, Nama SKU, Tipe SKU, Lokasi SKU, Stok, Satuan, Harga Modal, Harga Jual Standar, Harga Jual Minimum, Total Nominal Stok, Merchant, Cabang; 12.3 #15): only ID/Kode SKU and Nama SKU are sent. Its Stok and Harga Modal are not used anywhere (decision 135).
  - [rev 3.2 review fix] **Size of a call.** The envelope refuses a payload over 262,144 bytes (`MUATAN_TERLALU_BESAR`, 4.2), and a whole catalogue file does not fit (estimate [Not measured]: about 1,200 Barang rows × 180 B + 2,200 Satuan & Harga rows × 90 B ≈ 415 KB, plus about 85 KB of `toqoo` rows). So the web app sends `impor_barang` in parts of at most 200 KiB: first the Barang rows in parts (with their own Satuan & Harga rows in the same part, so each part is complete and all-or-nothing on its own), then the Toqoo names as their own calls (`barang` and `satuan_harga` empty, which is allowed). Each part has its own key and `batch_impor` suffix (`…-1`, `…-2`); the screen lists every part's report and, when a part is refused, which parts were saved; re-sending the whole file is safe because every rule above is a re-run rule. The measured size of the real files goes into the trial (12.3 #27).
  - **Prices:** an empty price cell keeps the current price. A filled cell adds a `harga` row (`sumber 'impor'`, `batch_impor`) only where it differs from the current price. [rev 3.5] The price rows an import adds are audited per store, as `ubah_harga` audits its own (decision 170): one `log_audit` row per store, `tabel 'harga'`, `rekaman_id` the request id, `sesudah` the list `[{id, satuan_jual_id, barang_id, tingkat, harga, harga_lama}]`.
  - [rev 3.5] **Whole-number cells** (decision 172): Harga Standar, Tukang and Langganan (Satuan & Harga D–F), Stok minimum (Barang J), Limit (Pelanggan L and P) and Lama tempo (Pelanggan M and Q) take a JSON integer, or a text of digits only. A `.` or `,` in such a cell is a row error, `HARGA_TIDAK_VALID` for a price cell and `BARIS_TIDAK_VALID` for the others, never a thousands separator read as a decimal one. Reason: read as a decimal, a price typed `10.000` (Indonesian thousands dot) or `350,000` became Rp 10 or Rp 350 with no error.
  - [rev 3.5] **Locks of `impor_barang`** (decision 170): right after the payload checks and before it reads any table, the store locks of **every** active store in ascending id, whatever the caller's role there, then the global supplier lock `(7103, 0)` (4.6, 4.7 lock order 2a). Every check that reads the database (whether an item exists, `TOKO_TIDAK_BOLEH_BERUBAH`, `SATUAN_DASAR_TERKUNCI`, `HARGA_STANDAR_WAJIB`, the Toqoo IDs, the column K match) runs after them, so two imports of one new code, or an import and `simpan_barang` on the other store, cannot both find it absent. Backstop: the apply loops re-read each item `FOR UPDATE`, and an item that exists now but did not at the check (or is another one, or belongs to another store or to a store the caller is not pemilik of) refuses the whole call `IMPOR_ADA_GALAT` with that row (`TOKO_TIDAK_BOLEH_BERUBAH`, "berubah selama impor"), never an update of what the checks did not see.
  - **Units:** a unit row missing from the file is reported in `peringatan`, never deleted or deactivated.
  - **Items:** `toko` (Barang E) is set on insert; a re-run that names another store for an existing item is a row error (`TOKO_TIDAK_BOLEH_BERUBAH`).
  - **Customers:** an empty cell keeps the stored value (on insert: the template default). [rev 3.5] `impor_pelanggan` merges each row again onto the customer row it has locked `FOR UPDATE` at write time, and works out the downgrade below on that merge, so an edit saved by `simpan_pelanggan` while the import runs (which takes no store lock) is kept for every cell the file leaves empty (decision 170). After merging the row with the stored values, a customer with `jenis_nota_biasa 'faktur_pajak'` or `terima_komisi` but no 16-digit NPWP/NIK (or, for faktur, no address) is **downgraded** to `eceran` / false and listed in `laporan.diturunkan` (templates note: the copy sent without identity numbers). A later import of the full copy, matched on Kode pelanggan, restores them.
  - **Syarat rows:** created or changed for a store only when at least one of that store's four columns (J–M for the CV, N–Q for store 2) is filled.
  - [rev 3.4] Customers carry no Toqoo name (templat-pelanggan version 4); `NAMA_TOQOO_GANDA` is gone. An earlier file's column T is ignored by the web app; if it is sent, the database refuses the call (`pelanggan.t`, 4.3) [rev 3.5].
  - `aktif` is set to true on insert only; a re-run never reactivates or deactivates.
- **Opening load** (`tools/muat-saldo-awal.mjs`, run from the pipeline; jalur T through `jalankan_aksi_pipa`). [rev 3.4, the fresh start] Input: **for stock**, the count of Thu 31 Dec, in base units by Kode barang (the `LembarHitung` sheets typed into the opening-load Excel, or `HasilHitungAwal` of a `jenis 'awal'` count with links, 4.9), and the owner's item file (templat-barang version 5) for the **cost**: column G Harga modal of sheet Satuan & Harga, taken from the suppliers' price lists (decision 136); **for Piutang awal, sheet Piutang awal of the owner's templat-pelanggan file** [rev 3.3; it was Toqoo's unpaid-nota list until the owner's note of 7 Dec: Toqoo recorded sales only and its receivables were not kept up to date], optional; the float; [rev 3.4 review, decision 153] **for a count with a reference time** (`--dari-opname`, and the paper sheets with their written times: [rev 3.11] (decision 253) the optional Jam column of the Hitung sheets with `--tanggal-hitung`), Toqoo's Laporan Penjualan covering every count day [rev 3.11] (`--penjualan`) and Toqoo's Laporan Stok Aktual (`--stok-toqoo`, read only for its ID/Kode SKU, Nama SKU and Satuan columns), 4.9 "Count-day sales". **No stock, cost or customer figure is read from Toqoo** for the load (its stock report and Harga Modal were the stock input until rev 3.4); Toqoo's two exports serve only to take out the sales made after a count's reference time on count day (4.9). Before any call it:
  - maps each counted row to an item of the store being loaded by Kode barang (trimmed, without case, `barang.kode_kunci`); a code not in the database, or an item of the other store, stops the run; several rows of one item (several sheets or areas) are summed;
  - applies the quantity rule (2.1 rule 7) to each item's quantity in base units, and stops on a refused one;
  - takes the item's Harga modal from the one Satuan & Harga row of that item whose column G is filled (two filled rows stop the run, as the sheet's Cek does); the row's Satuan jual must be a unit of the item in the database, whose `isi` (in thousandths) converts it: `biaya_satuan = bb(harga_modal × 1000, isi_milli)`, whole rupiah per base unit, half up (3.2). Example: a dus of 15 batang at Rp 300,000 → Rp 20,000 per batang; a dus of 12 at Rp 100,000 → Rp 8,333;
  - **stops on every item counted with stock above 0 and no Harga modal**, listing them all; `--lanjut-tanpa` does not apply to them (a cost of 0 would enter the stock value, the margins and the HPP at nothing): the owner fills the Harga modal, or types 0 for an item that really cost nothing, which is loaded and listed under "Harga modal 0";
  - loads no row for an item counted 0, and ignores the Harga modal of items not counted;
  - writes a report of every unmatched row and stops on any unmatched row unless run with `--lanjut-tanpa <file of accepted row numbers>`, which always means "go on **without** the listed rows": they are not loaded [rev 3.3 review];
  - computes `jumlah_baris`, `total_nilai` and `berkas_sha256` (over the count and the item file), then calls the action once per batch. The control totals are compared with the count sheets and with the owner's Piutang awal list before the store's first nota (11.2).
  - [rev 3.11] (decision 252) runs each call in one transaction that first takes the store lock (the advisory lock of `_kunci_toko`) and reads the store's batches of that `jenis` again: a batch that came in after the run began stops the run with no call, so two loads started together cannot both pass the tool's checks.

  [rev 3.4] Decision 47 (Harga Modal from Toqoo's report through the Toqoo unit's `isi`, and a qty-weighted average where several Toqoo items became one item) is superseded: the count is per item already, and the cost is the owner's one figure per item.

  [rev 3.3] **Piutang awal rows** (sheet Piutang awal, columns A–I; templates notes). The tool:
  - reads only the rows of the store being loaded (column C: "CV" → `CV`, "Toko kedua" → `TOKO2`, decision 32), skips blank rows, and refuses example rows (`CONTOH` code or the `CONTOH - hapus` marker) and every row whose Cek would be red (the same rules, applied in the tool), listing them; it never loads one store's row into the other store; a "Toko kedua" row with a 2026 Tanggal jual is red in the sheet and refused like any red row: it is loaded in neither store, store 2's run goes on without it, [rev 3.14: the owner said on 9 Dec 2026 that store 2 has no unpaid tempo notas from 2026, so this case does not arise for it; decision 284] and the report tells the owner to write it under CV (proposal 9B #16: 2026 notas are the CV's until consultant Q11 is answered), as a later CV batch if the CV's first batch is already loaded; the CV's run lists such rows too, so they can be moved before the CV's load [rev 3.3 review];
  - maps Kode pelanggan (column A, trimmed, without case) through `pelanggan.kode_kunci`, never through a Toqoo name; a code not in the database stops the run before any call (`PELANGGAN_TIDAK_DITEMUKAN` in the tool's report; the fix is a re-run of the Pelanggan import from the same file, then the load);
  - `nomor_asal` = column D, trimmed; empty → `AWAL-<kode>-<n>`, where n is the next free number for that store and customer after the numbers already loaded (the tool reads them as the owner role); a filled number already used in the file or already loaded in that store (trimmed, without case) stops the run;
  - `tanggal_asal` = column E as given, before the store's `mulai_jual` (CV: 31 Dec 2026 at the latest, store 2: the same [rev 3.14, decision 284; was 31 Jan 2027], as the sheet's Cek and the routine, 2.3.13) [rev 3.3 review]; `jatuh_tempo` = column F, or when empty the store's first selling day, taken from the tool's run settings (`hari_jual_pertama`: 2027-01-03 for the CV and, [rev 3.14, decision 284] for store 2 too; was 2027-02-01) and checked ≥ `toko.mulai_jual`;
  - `jumlah` = column G; `catatan` = column I, and for a row whose column H is not "Ya" (empty or "Belum") the `catatan` starts with "Belum dicek dengan pelanggan saat dimuat; " (≤ 250 characters in all, 2.3.13); those rows **are loaded**, and the report lists them per customer under "Belum dicek dengan pelanggan" so the owner sees them;
  - for a batch after the store's first one (a later batch, 2.3.13, read from a copy of the file holding only the new rows): lists every row of a customer who already has Piutang awal in that store, beside that customer's loaded rows, and marks as "likely the same debt" each row with the same `tanggal_asal` as a loaded row, whatever its `jumlah` (a balance re-sent after a part payment has a new amount); the run stops on any listed row unless the owner confirms it as a separate debt with `--muat-juga <file of row numbers>`, which loads the listed rows (`--lanjut-tanpa` only ever leaves rows out) [rev 3.3 review];
  - prints the batch total per store, which must equal the "Total Sisa" line of the sheet's status block for that store (11.2; for a later batch the sheet holds only that batch's rows, 2.3.13). [rev 3.4] Toqoo's Laporan Piutang is not read (the `--banding-toqoo` cross-check is dropped: Toqoo's receivables were never kept, and customers are typed fresh). **An empty list is fine**: a sheet with no rows for the store (or no file) makes no `piutang_awal` call; the report says `Piutang awal: tidak ada`, `DaftarPiutangAwal` prints "tidak ada" with total 0, and the reconciliation is 0 against the sheet's 0 (11.2).
- **The senior limit.** It is compared with `nilai_banding`: for Koreksi, the larger of the old and new totals (9B default); for Batalkan, manual price ([rev 3.16] only when one is still asked for, decision 286), discount, cheaper tier, tempo override and paper nota, the nota total; for cash out, the amount.
- **`pasang_awal(p_uid text, p_nama text, p_toko jsonb) RETURNS jsonb`** is a bootstrap function, not an action. The pipeline tool runs it once, as the migration role. It refuses if any `pengguna` row exists. Inside `pos.rutin = 'pasang_awal'` it creates the store rows (`laporan_pemilik_saja` true for `TOKO2`, false for `CV`), the owner's `pengguna`, and a `pemilik` membership in each store. No connector operation may reference it (lint, 10.2).

### 4.6 Supplier and Pembelian [rev 3]

Roles: every action in 4.6–4.9 is role **P** (`pemilik`): "Entering a purchase, reversing one, paying a supplier" and "Starting a stock count, making its links, approving its result" are owner only (proposal 5, 9B-24). The count-link actions of jalur H have no role: the link is the permission (4.9).

**The senior path (9B-24: "If you name the senior cashier, they enter and you approve")** [rev 3.1, review R-F4]. It is the store setting `toko.pembelian_oleh_senior` (false until the owner says otherwise), not a code change:
- `_peran_boleh` (IMMUTABLE, per action only) returns `{kasir_senior, pemilik}` for `simpan_pembelian`, `simpan_pembagian_ongkir`, `bayar_supplier` and `catat_faktur_masukan`; each of the four bodies then refuses a `kasir_senior` with `PERAN_TIDAK_BOLEH {kolom: 'pembelian_oleh_senior'}` while the store's setting is false (step 1). So with it on, a senior may run them. The first three then require `persetujuan_id` of kind `pembelian` / `pembagian_ongkir` / `bayar_supplier`, decided by `pemilik` (at the counter with the PIN or from the phone), whose `rincian` equals the payload being sent (`_pakai_persetujuan` compares them; `PERSETUJUAN_TIDAK_COCOK` otherwise) and whose `nilai_banding` is the total the database computed. So nothing a senior enters moves stock, debt or money until the owner has approved exactly that entry. `catat_faktur_masukan` needs no approval: it records a document received, and it changes no cost. `pemilik` itself never needs these approvals.
- Reversals, `kaitkan_kas_pembelian`, `putuskan_ppn_masukan`, `simpan_supplier`, `impor_supplier` and every count action stay **P**.
- Reads: with the setting on, the `pembelian` read class (8.1) admits the senior on that store: Supplier, Pembelian, freight, `KasPembelianTunai`, `TagihanSupplier`, Laporan pembelian and Laporan hutang. **The senior then sees purchase cost** (prices before PPN, freight shares and modal); the owner is told so when switching it on (12.4 #20). Stock value, margin and every other `…Nilai` view stay pemilik only.

**The admin path** [rev 3.47] (decisions 328-331). The back-office role `admin` is the second non-owner purchase path, set by the store setting `toko.admin_penuh` (false until the owner switches it on; the CV on, Toko kedua off). It works as the senior path above, with these differences:
- `_peran_boleh` lists `admin` on `simpan_supplier`, `simpan_syarat_supplier`, `simpan_pembelian`, `catat_faktur_masukan`, `simpan_pembagian_ongkir`, `bayar_supplier` and `minta_persetujuan`, and on no till action (selling, drawer, tempo payments, notas, stock adjustments, counts, approvals' decisions, PIN, settings, members). Each of the six purchase bodies refuses an admin with `PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'}` while the store's setting is false (`_cek_senior_pembelian`, step 1); where it is off an admin member does payroll only (Phase A5).
- `simpan_supplier` and `simpan_syarat_supplier` (the senior never runs them) and `catat_faktur_masukan` need no approval. `simpan_pembelian`, `simpan_pembagian_ongkir` and `bayar_supplier` require `persetujuan_id` of the same kind, decided by `pemilik`, whose `rincian` equals the payload (`muatan`), exactly as for the senior (until an approved PO covers a purchase, Phase A4).
- An admin never pays with the drawer's money: `bayar.tempat 'laci'` of a purchase or freight bill and `bayar_supplier` `tempat 'laci'` are `PERAN_TIDAK_BOLEH {kolom: 'tempat'}`, even with an approval of that payload. As for the senior, `dokumen_lain_dikonfirmasi` is `PERAN_TIDAK_BOLEH {kolom: 'dokumen_lain_dikonfirmasi'}` and a supplier-credit move (`kredit`) `PERAN_TIDAK_BOLEH {kolom: 'kredit'}`; reversals, corrections, `kaitkan_kas_pembelian`, `impor_supplier` and `putuskan_ppn_masukan` stay **P**.
- `minta_persetujuan` by an admin: the three purchase-path kinds only (4.5 "Approval kinds"). An admin decides none.
- **[rev 3.47] (decision 330, re-check) The shared supplier row**, a rule for both non-owner paths: a caller who is not `pemilik` (the admin, or a senior with `pembelian_oleh_senior`) never writes the shared supplier row while another store uses the supplier (`_supplier_dipakai_toko_lain(supplier, p_toko)`, `simpan_supplier` step 2). This covers `simpan_supplier` (step 2), the faktur's NPWP (`catat_faktur_masukan` step 6a: not stored, warning `NPWP_SUPPLIER_TIDAK_DIPERBARUI`) and the purchase's PKP answer (`simpan_pembelian` step 5: `PERAN_TIDAK_BOLEH {kolom: 'supplier_pkp', toko_lain: true}`).
- Reads (8.1): with the setting on, the classes `pembelian` and `pajak` admit the admin on that store; the class `laporan` never does, and the new class `jual` (the till's reads) refuses it. The admin keeps the operasional catalogue, price list and approvers' names, which its purchase orders need. An admin of the CV is no member of Toko kedua unless the owner adds it there, and there its `admin_penuh` decides again.

Every action here takes the store lock right after its payload checks and follows the 4.3 lock order; every dated row it writes is dated `ctx.tanggal` (the posting date), while the supplier's own dates are stored as typed document facts and never decide a posting date (section 9). Each calls `_cek_masa_terbuka(toko, ctx.tanggal)` after the lock: a no-op returning nothing until the Phase 3 month lock exists.

**`simpan_supplier`** — payload `{supplier: {id | null, nama, npwp, pkp, alamat, telepon, tempo_hari, harga_termasuk_ppn, ekspedisi, catatan, aktif}}`. Global record, so the envelope store `p_toko` only decides the caller check (the caller must be `pemilik` in that store, or **[rev 3.47]** `admin` where `admin_penuh` is on) and the audit store. **[rev 3.47] (decision 330)** A caller who is not `pemilik` (the admin) may add suppliers, but may change one only while no other store uses it (step 2), and its step 5 touches only its own store's items.
1. `_cek_pemanggil(ctx)`; payload readers: `nama` 1..100 after the U+0020 fold of 2.3.29; `npwp` digits after removing `.`, `-`, U+0020 and U+00A0, `^[0-9]{15,16}$` else `NPWP_TIDAK_VALID`; `pkp`, `harga_termasuk_ppn` true/false/null; `tempo_hari` 0..365 (null on insert = 0); `ekspedisi` (null on insert = false); `aktif` (insert: true).
2. Locks [rev 3.1, review R-E13]: both store locks in ascending `toko.id` (step 5 writes `barang` rows of both stores, which the 4.3 rule puts under their store locks), then the global supplier lock `pg_advisory_xact_lock(7103, 0)` (supplier names are global; one writer at a time) [Builder decision] Reason: `nama_kunci` uniqueness must be checked before the insert to give a readable refusal; `supplier_nama_kunci_uidx` is the backstop. The order (stores ascending, then 7103) is the one every action that takes 7103 follows (4.7 lock order). **[rev 3.47] (decision 330)** Then an existing `id` is read `FOR UPDATE` (`SUPPLIER_TIDAK_DITEMUKAN`), and a caller who is not `pemilik` is refused `PERAN_TIDAK_BOLEH {kolom: 'supplier_id', toko_lain: true, supplier_id}` when another store uses the supplier: a row with `toko_id <> p_toko` in `syarat_supplier_toko`, `pembelian`, `pembagian_ongkir` (the ekspedisi), `pembayaran_supplier` or `alokasi_utang_supplier`, or a `barang` of another store whose `supplier_utama_id` is it, or **[rev 3.47] (re-check)** a `barang` of another store still waiting for it by name (`supplier_utama_id IS NULL`, `_nama_kunci(supplier_utama_tertunda)` = the supplier's current `nama_kunci`: a rename would leave that item waiting for a name no supplier has). The test is the helper `_supplier_dipakai_toko_lain(p_supplier, p_toko) RETURNS boolean` (STABLE), used again by `catat_faktur_masukan` 6a and `simpan_pembelian` 5. Checked under both store locks, so another store's first use either committed before or waits. A supplier only `p_toko` uses, or none, stays editable; a new supplier is always allowed.
3. Another row with the same `nama_kunci` → `NAMA_SUPPLIER_SUDAH_ADA {supplier_id}`. A name equal to another only after folding every Unicode space (U+00A0, U+2007, U+202F, tabs) → warning `NAMA_SUPPLIER_MIRIP {supplier_id, nama}`.
4. Insert or update (`diubah_*`). A 15-digit `npwp` gives the warning `NPWP_15_DIGIT` (never padded).
5. **Barang K link:** every `barang` with `supplier_utama_id IS NULL AND _nama_kunci(supplier_utama_tertunda) = nama_kunci` gets `supplier_utama_id` set and `supplier_utama_tertunda` NULL (both stores; it is a reference, not a sale or a purchase). **[rev 3.47] (decision 330)** For a caller who is not `pemilik`, only the items of `p_toko`: the other store's items keep waiting until the owner's next save of this supplier (any `simpan_supplier` by `pemilik`, even unchanged) links them. `data.barang_ditautkan` = how many.
6. `_audit` with the full row (store `p_toko`). Answer `{supplier, barang_ditautkan}`.
- Switched off, never deleted: `aktif false` keeps every purchase and debt; an inactive supplier cannot get new purchases or freight bills (`SUPPLIER_NONAKTIF`) but can still be paid (old debt).

**`simpan_syarat_supplier`** — `{supplier_id, tempo_hari, catatan}` on `p_toko`; upsert of `syarat_supplier_toko (supplier, p_toko)`. Codes `SUPPLIER_TIDAK_DITEMUKAN`. `tempo_hari = null` is refused; to fall back to the shared terms the owner types the shared value [Builder decision] Reason: no deletes, and the row is mutable.

**`impor_supplier`** — `{batch_impor, supplier: [sheet Supplier rows, keys a..i, plus baris]}`; column I (Catatan) is sent only for the example-row rule and is never stored (the app's `catatan` is typed in the app), column J (Cek) is not sent [rev 3.1, reviews R-F6/R-E16]. Locks as `simpan_supplier` step 2 (both stores, then 7103), held for the whole import. Rules (templates notes, sheet Supplier), all or nothing like 4.5 "Imports" (`IMPOR_ADA_GALAT`, `rincian.baris: [{lembar, baris, kolom, kode, pesan}]`):
- blank rows skipped (columns A–H all blank; I alone does not make a row); example rows refused (`BARIS_CONTOH`): Nama starting with `CONTOH` (case-insensitive after trim), **or** Catatan (I) containing the exact text `CONTOH - hapus`, the same exact-marker rule as 4.5 "Imports" (a note that merely contains "contoh" is not an example row);
- A: the U+0020 fold, 1..100; the key is `nama_kunci`; a key twice in the file is a row error (`NAMA_SUPPLIER_GANDA`); two names equal only after folding other whitespace are both loaded and listed in `laporan.mirip`;
- B: a JSON number is refused (`NPWP_SEBAGAI_ANGKA`: "retype it as text"); otherwise digits only, 15 or 16, never padded; 15-digit numbers listed in `laporan.npwp_15`;
- C, G: Ya/Tidak (any case, after trimming U+0020 **and U+00A0** at both ends, templates notes) → true/false; empty → NULL ("not known yet", never turned into false);
- D ≤ 200; E ≤ 40, a number stored as its digits and listed in `laporan.telepon_angka`;
- F whole 0..365; H Ya/Tidak (trimmed as C), empty = false;
- on a re-run an **empty cell keeps the stored value**; `aktif` is set true on insert only and never changed; a stored supplier missing from the file is listed in `laporan.tidak_ada_di_berkas`, never switched off;
- after the upsert, step 5 of `simpan_supplier` links pending Barang K names; `laporan.barang_belum_cocok` lists the `supplier_utama_tertunda` names still unmatched.
- Answer `{laporan: {supplier_baru, supplier_diubah, barang_ditautkan, mirip, npwp_15, telepon_angka, tidak_ada_di_berkas, barang_belum_cocok, peringatan}}`.
- `impor_barang` (4.5) column K: under its store locks (rev 3.5: every active store, ascending, taken before it reads any table; 4.5 "Locks of `impor_barang`") it also takes the supplier lock `(7103, 0)` before matching [rev 3.1, review R-E13: a supplier created at the same moment is then either seen or waits], then `_nama_kunci(K)` matched to `supplier.nama_kunci`; a match sets `supplier_utama_id` (and clears `supplier_utama_tertunda`); no match keeps the item, stores the typed name in `supplier_utama_tertunda` and lists it in `laporan.supplier_belum_cocok` (`[{baris, kode, nama}]`, not in `peringatan` [rev 3.5]); an empty K keeps the stored link (templates notes, sheet Barang K).

**`simpan_pembelian`** (full). Payload (versi 1):
```json
{ "versi": 1, "supplier_id": "…", "supplier_pkp": null,
  "nomor_nota": "INV/BT/2701/0042", "tanggal_nota": "2027-01-04", "tanggal_terima": "2027-01-05",
  "cara_bayar": "tempo", "jatuh_tempo": null, "harga_termasuk_ppn": true,
  "baris": [ { "barang_id": "…", "satuan_jual_id": "…", "qty": "80", "harga_satuan": 209000 } ],
  "total_tampil": 34820000,
  "faktur": null, "kas_tunai": [], "bayar": null, "catatan": null }
```
| Field | Rule |
|---|---|
| `supplier_id` | uuid, required |
| `supplier_pkp` | bool or null; required when `supplier.pkp IS NULL` (the screen asks), ignored otherwise |
| `nomor_nota` | 1..60 as printed |
| `tanggal_nota`, `tanggal_terima` | `YYYY-MM-DD`; document facts |
| `cara_bayar` | `'tunai'\|'tempo'` |
| `jatuh_tempo` | date or null (tempo only; null = `tanggal_nota` + terms) |
| `harga_termasuk_ppn` | bool, required (the screen pre-fills `supplier.harga_termasuk_ppn`) |
| `baris` | 1..150; `qty` as `_m_qty`; `harga_satuan` int 0..9e12 per unit bought |
| `total_tampil` | int: the payable total the screen showed |
| `faktur` | null or `{nomor_faktur, tanggal_faktur, dpp, ppn}` (as `catat_faktur_masukan`) |
| `kas_tunai` | array of `{mutasi_uang_id, jumlah}`: counter cash already paid for these goods (as `kaitkan_kas_pembelian`) |
| `bayar` | null or `{tempat, jumlah, referensi}`: paid now (as `bayar_supplier`, allocated to this purchase) |
| `dokumen_lain_dikonfirmasi` | bool, default false [rev 3.1]: `pemilik` only; confirms that a document with the same number in the other store is a different document (step 6) |
| `persetujuan_id` | uuid or null [rev 3.1]: required when the caller is `kasir_senior` (4.6 Roles) |

Steps (fixed order):
1. `_cek_pemanggil(ctx)` (P, or S when `pembelian_oleh_senior`). 2. `_m_versi`, readers (labels `baris[3].qty`). 3. `_kunci_toko(toko)`. 4. `_cek_masa_terbuka(toko, ctx.tanggal)`.
4a. **Store started** [rev 3.1, review R-F8]: the store has a `batch_saldo_awal` of `jenis 'stok'` → else `STOK_AWAL_BELUM_DIMUAT`. Goods bought before a store's opening load are on the shelf and arrive in the app through the count and that load [rev 3.4 review: Toqoo's stock is no longer read, decision 136] (the CV's and, [rev 3.14, decision 284] store 2's on Fri 1 Jan, 11.2; was Sun 31 Jan for store 2); entering them as a purchase too would count them twice, and its movements would make the store's opening count impossible (`OPNAME_AWAL_ADA_STOK`). The same check guards `simpan_pembagian_ongkir` and `sesuaikan_stok`. [rev 3.46] A store that opens with no stock (the CV, decision 326) loads an empty stock batch, which satisfies this step.
5. **Supplier:** exists (`SUPPLIER_TIDAK_DITEMUKAN`), `aktif` (`SUPPLIER_NONAKTIF`). `v_pkp_sup := coalesce(supplier.pkp, m.supplier_pkp)`; NULL → `SUPPLIER_PKP_BELUM_DIKETAHUI`. When `supplier.pkp` was NULL the answer is written to the supplier (`diubah_*`, audit) in step 13 [Builder decision] Reason: the templates allow "not known yet"; the first purchase is where the owner learns it. [rev 3.1, review R-E13] The write is `UPDATE supplier SET pkp = $x … WHERE id = $id AND pkp IS NULL`; if it changes no row, the row is re-read, and a stored value different from the answer refuses the whole purchase with `SUPPLIER_PKP_BERUBAH {pkp}` (the other store answered first; the screen reloads the supplier). **[rev 3.47] (decision 330, re-check)** When `supplier.pkp` is NULL, the caller is not `pemilik` (`_peran_di(uid, toko)`) and `_supplier_dipakai_toko_lain(supplier, toko)`: `PERAN_TIDAK_BOLEH {kolom: 'supplier_pkp', toko_lain: true, supplier_id}`, before any write (the approval is not used). The owner answers it (`simpan_supplier` or the owner's own purchase). `minta_persetujuan` for kind `pembelian` does not read the supplier (it stores the payload as `rincian`), so it does not refuse this earlier. Only this store is locked here, so another store's first use committing at the same moment as this fill is not serialized against it: accepted (as 6a of `catat_faktur_masukan`).
5a. **Senior entry:** caller `kasir_senior` → `_pakai_persetujuan(ctx, m.persetujuan_id, 'pembelian', total)` after step 10, comparing the approval's `rincian` with this payload (4.6 Roles).
6. **Duplicate:** **[rev 3.8]** first the supplier-document lock `_kunci_dokumen_supplier(supplier_id, 'pembelian', nomor_nota_kunci)` (decision 223): `pg_advisory_xact_lock(7104, hashtext(supplier_id || ':' || kind || ':' || key))`, tried first and a 40001 after a wait under REPEATABLE READ (decision 171). The store lock does not cover the other-store check below, because the other store's purchase is written under its own store lock; without a lock both share, the same invoice entered in both stores at once saved twice. Then: a purchase of this store and supplier with `jenis 'pembelian'`, the same `nomor_nota_kunci` and no reversal → `PEMBELIAN_GANDA {pembelian_id, tanggal}`. A reversed purchase does not count, so a wrongly entered invoice can be entered again. [rev 3.1, review R-F1] **The other store:** an active purchase of the **other** store from the same supplier with the same `nomor_nota_kunci` → `DOKUMEN_ADA_DI_TOKO_LAIN {toko_kode, tanggal}` (no amounts: the caller may not read the other store). One supplier document is one store's document; an invoice addressed to the CV that lists store 2's goods is not entered in either store until the supplier reissues it per store (12.4 #17). Only when the two really are different documents that share a number may `pemilik` send `dokumen_lain_dikonfirmasi true`: the purchase is saved with the warning `DOKUMEN_ADA_DI_TOKO_LAIN` and the audit row records the confirmation; a senior's entry cannot carry it.
7. **Dates:** `tanggal_nota <= ctx.tanggal`, `tanggal_terima <= ctx.tanggal`, `tanggal_terima >= tanggal_nota − 31`, `tanggal_nota >= ctx.tanggal − 366` → else `TANGGAL_DOKUMEN_TIDAK_VALID {kolom}`.
8. **Tax parameters** (3.7): `v_aturan := _pengaturan_pajak_berlaku(toko, tanggal_nota)`, or the store's earliest row when the invoice predates every row; none at all → `PENGATURAN_PAJAK_TIDAK_ADA`. `pkp_pembeli := coalesce(_pengaturan_pajak_berlaku(toko, tanggal_nota).pkp, false)`. Never a store code: the CV is PKP only from the `berlaku_mulai` of a `pkp true` row (owner's note of 6 Dec: akta, NPWP and PKP still in progress; 3.1).
9. **Lines**, `i` = 1..n: `barang` exists, `barang.toko_id = toko` → else `BARANG_TOKO_LAIN {baris: i, kode, toko_pemilik}` (a purchase is never booked on the other store's goods, hard rule); `satuan_jual` belongs to the item → else `SATUAN_TIDAK_VALID`; the quantity rule of 2.1 rule 7 [rev 3.4: per item, `barang.qty_pecahan_boleh`; `QTY_HARUS_BULAT`, `QTY_PECAHAN_TIDAK_VALID`, `QTY_TIDAK_VALID` with `{baris: i}`], so `qty_dasar = qty × isi` is exact to 3 decimals. An inactive item may be bought (it may be switched on again) and gives the warning `BARANG_NONAKTIF`.
10. **Compute** with `hitung_pembelian(...)` (`0100_hitung.sql` ≡ `packages/hitung/src/pembelian.ts`, 3.7): per line `jumlah`, `harga_jual`, `dpp_nilai_lain`, `ppn`, `pembulatan`, `dasar_biaya`, `biaya_satuan`, `pembulatan_nilai`; header sums. `total <= 0` → `TOTAL_TIDAK_VALID`. `total_tampil <> total` → `TOTAL_BEDA {total, total_tampil, baris: [{no_baris, jumlah, ppn}]}`.
11. **Due date:** tunai → `tanggal_nota`; tempo → `coalesce(m.jatuh_tempo, tanggal_nota + coalesce(syarat_supplier_toko.tempo_hari, supplier.tempo_hari))`; `< tanggal_nota` → `TANGGAL_DOKUMEN_TIDAK_VALID {kolom: 'jatuh_tempo'}`.
12. **Attachments checked before any write:** `faktur` as `catat_faktur_masukan` steps 4–5; each `kas_tunai` entry as `kaitkan_kas_pembelian` steps 3–5, with the bill's remaining amount = `total` minus the entries before it; `bayar` as `bayar_supplier` step 4 (session for `laci`), its amount ≤ what is left. Over → `BAYAR_LEBIH_DARI_SISA`.
13. **Write:** `pembelian` row (`jenis 'pembelian'`, `tanggal = ctx.tanggal`, `kunci_perangkat = ctx.kunci`, snapshots `supplier_pkp`, `pkp_pembeli`, `ppn_dapat_dikreditkan`, `pengaturan_pajak_id`); the supplier's PKP answer (step 5).
14. **Lines and layers**, in line order: `v_l := _buat_lapisan(ctx, barang, qty_dasar, biaya_satuan, 'pembelian')`, then the `baris_pembelian` row with `lapisan_stok_id = v_l`, then `_mutasi_masuk(ctx, v_l, 'pembelian', {"baris_pembelian_id": <line id>})` (4.7). The order follows the references: the line points to its layer, the movement to both.
15. **Settle sales below zero:** `_selesaikan_stok_minus(ctx, barang_id)` for each distinct item, in ascending `barang_id` (lock order 4.3 step 4). Collect `{barang_id, qty, nilai_hpp}`; warning `STOK_MINUS_DISELESAIKAN` when any.
16. **Attachments written:** `faktur_masukan`; `alokasi_utang_supplier` rows `sumber 'kas_tunai'`; for `bayar`, one `pembayaran_supplier` + its `mutasi_uang 'bayar_supplier'` + one allocation.
17. `cara_bayar 'tunai'` and nothing paid or attached → warning `PEMBELIAN_TUNAI_BELUM_DIBAYAR` (the debt stays open until a cash-out is attached or a payment made: nothing is assumed paid).
18. `_audit(ctx, toko, 'pembelian', id, NULL, {supplier_id, nomor_nota, total, ppn, dasar_biaya, jumlah_baris})`.
19. Answer `{pembelian: {id, nomor_nota, tanggal, jatuh_tempo, harga_jual, ppn, pembulatan_pajak, total, dasar_biaya, nilai_stok, pembulatan_nilai, ppn_dapat_dikreditkan, sisa_utang, baris: [{id, no_baris, lapisan_stok_id, qty_dasar, biaya_satuan}]}, penyelesaian: [...], faktur_masukan_id, pembayaran_supplier_id}`.

Refusal codes: `SUPPLIER_TIDAK_DITEMUKAN`, `SUPPLIER_NONAKTIF`, `SUPPLIER_PKP_BELUM_DIKETAHUI`, `SUPPLIER_PKP_BERUBAH`, `STOK_AWAL_BELUM_DIMUAT`, `DOKUMEN_ADA_DI_TOKO_LAIN`, `PERSETUJUAN_*` (senior entry), `PEMBELIAN_GANDA`, `TANGGAL_DOKUMEN_TIDAK_VALID`, `PENGATURAN_PAJAK_TIDAK_ADA`, `BARANG_TIDAK_DITEMUKAN`, `BARANG_TOKO_LAIN`, `SATUAN_TIDAK_VALID`, `QTY_HARUS_BULAT`, `QTY_PECAHAN_TIDAK_VALID` [rev 3.4], `QTY_TIDAK_VALID`, `TOTAL_TIDAK_VALID`, `TOTAL_BEDA`, `BAYAR_LEBIH_DARI_SISA`, the faktur, cash-link and payment codes below, and the session codes for `bayar.tempat 'laci'`.

**`catat_faktur_masukan`** — `{pembelian_id | pembagian_ongkir_id (exactly one), jenis: 'diterima' | 'dibatalkan', nomor_faktur, tanggal_faktur, dpp, ppn, npwp_penjual | null, alasan}`; [rev 3.48] (decision 336) on `dibatalkan` also `faktur_masukan_id | null`, optional (on `diterima` it is an unknown key and ignored, 4.3).
1. Caller P (or S when `pembelian_oleh_senior`); readers (`nomor_faktur` digits after removing `.`, `-`, spaces: `^[0-9]{13,20}$`; `npwp_penjual` null or digits as `simpan_supplier`). 2. Store lock. 3. The document exists in this store (`PEMBELIAN_TIDAK_DITEMUKAN`, `PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN`) and is not reversed (`PEMBELIAN_SUDAH_DIBALIK`).
4. `diterima`: the supplier must be PKP on the document (`FAKTUR_SUPPLIER_NON_PKP`); the newest row of the document must not already be `diterima` (`FAKTUR_SUDAH_DITERIMA {nomor_faktur}`; a wrong one is first cancelled with `dibatalkan`); `tanggal_faktur <= ctx.tanggal`.
5. `dibatalkan`: [rev 3.48] (decision 336) when `faktur_masukan_id` is given (the faktur the user means; a uuid, else `MUATAN_TIDAK_VALID {kolom: 'faktur_masukan_id'}`), checked first, under the store lock: it is a `faktur_masukan` row of this store and of this document (else `DOKUMEN_TIDAK_DITEMUKAN {kolom: 'faktur_masukan_id', faktur_masukan_id}`; another store's or another document's row looks the same as a missing one), and it is the document's standing faktur, `jenis 'diterima'` and the row `_faktur_berlaku` gives (else `FAKTUR_SUDAH_DIGANTI {faktur_masukan_id, faktur_berlaku_id}`, `faktur_berlaku_id` NULL when none stands: the faktur was cancelled, or cancelled and received again, since the screen was loaded). Without it (older app versions) the standing faktur is cancelled, as before. Then the newest row must be `diterima` (`FAKTUR_BELUM_DITERIMA`); `alasan` required (`ALASAN_WAJIB`).
6. Insert with `pkp_pembeli_pada_faktur := coalesce(_pengaturan_pajak_berlaku(toko, tanggal_faktur).pkp, false)` and [rev 3.1, review R-E2] `dapat_dikreditkan := jenis = 'diterima' AND pembelian.ppn_dapat_dikreditkan` (for a freight bill `AND pembagian_ongkir.ppn_dikreditkan`): the decision made at entry, never a second one, `tanggal = ctx.tanggal`. When `jenis 'diterima'` and `pkp_pembeli_pada_faktur <> pembelian.pkp_pembeli` (or, for a freight bill, the store's `pkp` on `tanggal_faktur` differs from its `pkp` on `tanggal_tagihan`) → warning `PKP_TANGGAL_BEDA {pkp_nota, pkp_faktur}`; the document is listed `perlu_keputusan` (8.4) until a `keputusan_ppn_masukan` row settles it.
6a. **Supplier NPWP** [rev 3.1, templates notes sheet Supplier B: "the Pembelian screen can update it from a 16-digit faktur"]: with `npwp_penjual` of 16 digits and `supplier.npwp` of 15 digits equal to `npwp_penjual` without its leading `0`, the supplier's `npwp` becomes the 16 digits (`UPDATE … WHERE npwp = <old>`, `diubah_*`, audit; warning `NPWP_SUPPLIER_DIPERBARUI`). Any other difference → warning `NPWP_FAKTUR_BEDA {npwp_supplier, npwp_faktur}`, nothing changed. An empty `supplier.npwp` is filled the same way. **[rev 3.47] (decision 330, re-check)** When the fill would change the row, the caller is not `pemilik` (`_peran_di(uid, toko)`) and `_supplier_dipakai_toko_lain(supplier, toko)`: the supplier is not changed, the faktur is still recorded, and the warning is `NPWP_SUPPLIER_TIDAK_DIPERBARUI {supplier_id, npwp}` (`npwp` = the faktur's `npwp_penjual`); the owner fills it on the Supplier page. Only this store is locked here (no store lock of the other store, no supplier lock), so another store's first use of the supplier committing at the same moment as this fill is not serialized against it: accepted.
7. `ppn` typed differs from the purchase's computed `ppn` by more than Rp 1 per line → warning `PPN_FAKTUR_BEDA {dihitung, tertera}` (the faktur's figure is what Phase 3 credits; the purchase row never changes).
- [rev 3.48] (decision 332) `npwp_penjual` as typed is stored on the `diterima` row (NULL on `dibatalkan`), so the faktur check compares it later. The Koreksi faktur copy (`koreksi_pembelian`) carries it over and does not run step 6a again.
- **Cost does not change** with the receipt. The cost basis was fixed at entry by `ppn_dapat_dikreditkan` (supplier PKP and buyer PKP on the invoice date), and the receipt follows it. [Builder decision] Reason: stock already sold cannot be revalued, and "input PPN counts only from the receipt" is a tax-period rule that the Phase 3 PPN recap reads from `faktur_masukan.tanggal` and the document's effective credit (2.3.33). [rev 3.1] A creditable purchase whose faktur never arrives, or a `PKP_TANGGAL_BEDA` case, is settled by `putuskan_ppn_masukan` (below), never by changing the purchase.

**`cek_faktur_masukan`** [rev 3.48] (decisions 332-335) — `{faktur_masukan_id, hasil: 'cocok' | 'beda', catatan | null}` (`0455_aksi_cek_faktur.sql`). The faktur check: the owner or the admin compares a received faktur with its invoice and records `cocok` or `beda`.
1. Caller P, or A where `admin_penuh` (`_cek_senior_pembelian`: an admin on a store with `admin_penuh` off → `PERAN_TIDAK_BOLEH {kolom: 'admin_penuh'}`). The senior never checks fakturs, whatever `pembelian_oleh_senior` says.
2. Readers: `versi` 1; `faktur_masukan_id` a uuid, required; `hasil` in (`cocok`, `beda`); `catatan` trimmed text of at most 200 characters, NULL when empty (`MUATAN_TIDAK_VALID {kolom}`). Unknown keys are ignored (4.3).
3. Store lock.
4. The `faktur_masukan` row exists in this store → else `DOKUMEN_TIDAK_DITEMUKAN {kolom: 'faktur_masukan_id', faktur_masukan_id}` (another store's row looks the same as a missing one).
5. Its document is not reversed → else `PEMBELIAN_SUDAH_DIBALIK {pembelian_id}` / `PEMBAGIAN_ONGKIR_SUDAH_DIBALIK {pembagian_ongkir_id}`.
6. It is the document's standing faktur: `jenis 'diterima'` and the row `_faktur_berlaku` gives → else `FAKTUR_SUDAH_DIGANTI {faktur_masukan_id, faktur_berlaku_id}` (the faktur was cancelled, or cancelled and received again, since the screen was loaded).
7. `_selisih_faktur(faktur_masukan_id)` gives the differences. `catatan` NULL and (`hasil 'beda'` or `ada_selisih`) → `ALASAN_WAJIB {kolom: 'catatan', ada_selisih}`: a `beda` always says what differs, and a `cocok` over a difference the database sees says why it is still accepted.
8. Insert `cek_faktur_masukan` (`ada_selisih` as computed, `dibuat_pada = ctx.waktu`) and its `log_audit` row. Nothing else is written: no money, credit, PPN state, supplier or document changes. A second check of the same faktur is allowed; the newest one counts.
- **`_selisih_faktur(p_faktur uuid)`** (STABLE, no lock, on the writer allowlist, 4.1) is the one definition of the differences, used by this action and by `VCekFaktur`, with the definitions of the `catat_faktur_masukan` warnings. For a `diterima` row (no row otherwise): `npwp_beda` = the faktur's `npwp_penjual` and the supplier's current `npwp` are both present and differ, where a 16-digit NPWP equal to `'0'` + the 15-digit one is the same (step 6a); `selisih_dpp` = faktur `dpp` − the purchase's `dpp_nilai_lain` (NULL on a freight bill, which has no DPP); `selisih_ppn` = faktur `ppn` − the purchase's `ppn` (a freight bill's `ppn_tertera`); `dpp_beda` / `ppn_beda` = the absolute difference is more than Rp 1 per purchase line (at least 1; 1 on a freight bill), the `PPN_FAKTUR_BEDA` tolerance; `faktur_setelah_invoice` = `tanggal_faktur` is after the invoice date (`tanggal_nota`; a bill's `tanggal_tagihan`); `ada_selisih` = any of the four.

**`putuskan_ppn_masukan`** [rev 3.1, reviews R-E2, R-F3, R-F5] — `{pembelian_id | pembagian_ongkir_id, jenis, keputusan_id, alasan}` (P): 1. Caller P; `alasan` 1..200 (`ALASAN_WAJIB`). 2. Store lock; `_cek_masa_terbuka`. 3. The document exists in this store with `jenis 'pembelian'` / `'ongkir'` and is not reversed. 4. `dibebankan`: the document's own flag is creditable and it has no active decision (`KEPUTUSAN_PPN_SUDAH_ADA`; else `KEPUTUSAN_PPN_TIDAK_SESUAI`); `dikreditkan`: its own flag is not creditable, its supplier is PKP and it has no active decision; **[rev 3.8]** (decision 220) and the buyer is PKP: the standing faktur's `pkp_pembeli_pada_faktur`, or without a standing faktur the store's `pkp` on the document's date (`tanggal_nota`; `tanggal_tagihan` for a freight bill); else `KEPUTUSAN_PPN_TIDAK_SESUAI {jenis, sebab: 'pembeli_non_pkp'}` (a non-PKP store's input PPN is in its cost, 3.7, and is never also credited); `pembalikan`: `keputusan_id` is the active decision of this document (`KEPUTUSAN_TIDAK_DITEMUKAN`). 5. `jumlah` := the newest `diterima` faktur's `ppn` if any, else the document's computed `ppn` (`ppn_tertera` for a freight bill); for `pembalikan` the undone row's `jumlah`. 6. Insert `keputusan_ppn_masukan` (`tanggal = ctx.tanggal`); audit. Answer `{keputusan_ppn_masukan: {id, jumlah, kredit_efektif}}` with `kredit_efektif = _kredit_ppn_efektif(document)`. No stock, debt or money row changes.
- `_kredit_ppn_efektif(p_pembelian uuid, p_pembagian_ongkir uuid) RETURNS boolean` (STABLE, no lock; on the view allowlist, 4.1): the newest active `keputusan_ppn_masukan` row's answer (`dikreditkan` true, `dibebankan` false) if any, else the document's own flag (`ppn_dapat_dikreditkan` / `ppn_dikreditkan`). Input PPN counts in the Phase 3 recap when this is true **and** the newest `faktur_masukan` row is `diterima`.

**Reversal with approval** (`koreksi_pembelian`, `batalkan_pembelian`). Proposal 5: "a wrong purchase is reversed and entered again with your approval, both pointing to the old one". Both need `persetujuan_id` of kind `koreksi_pembelian` / `batalkan_pembelian`, `rujukan_id` = the purchase, `nilai_banding` = the old total (for Koreksi the larger of the old and new totals), decided by `pemilik` (self-approval after the PIN, as decision 22). Shared steps `_balik_pembelian(ctx, p_lama, p_alasan, p_persetujuan) RETURNS jsonb`:
1. Load the purchase with `FOR UPDATE`-free reads under the store lock: exists in this store with `jenis 'pembelian'` (`PEMBELIAN_TIDAK_DITEMUKAN`); no reversal row points to it (`PEMBELIAN_SUDAH_DIBALIK`; `pembelian_membalik_uidx` is the backstop).
2. An active freight split on any of its lines (a `baris_pembagian_ongkir` whose `pembagian_ongkir` has no reversal) → `PEMBELIAN_ADA_ONGKIR {pembagian_ongkir_id: [...]}`. [Builder decision] Reason: one freight bill spans several purchases; the owner reverses the bill first and splits it again over the corrected lines, so every freight rupiah stays on a visible line.
3. `_pakai_persetujuan(ctx, p_persetujuan, '<kind>', nilai_banding)`.
4. Insert the `pembalikan` row: every amount negated, same store and supplier, `membalik_pembelian_id` = old, `alasan`, `kunci_perangkat = md5(ctx.kunci::text || ':pembalikan')::uuid`.
5. Per line, in ascending `barang_id` then `no_baris`, its layer `L` `FOR UPDATE`; `e := L.biaya_satuan + L.biaya_tambahan` (effective cost now; `biaya_tambahan` is 0 here, because step 2 requires every freight split reversed first). [rev 3.1, review R-E4: version 3 emptied only `qty_sisa` and turned the consumed part into an open movement, which left earlier settlements and sales pointing at L, so a later Batalkan put units back into the reversed layer at the wrong price.] Everything that still uses L is taken off it first:
   - **5a. Undo L's settlements.** For each open movement `m` with `Σ penyelesaian_stok.qty > 0` on (`m`, L) (ascending `m.waktu, m.id`): `L.qty_sisa += q`; a `balik_stok_minus` row with `qty = −q`, `biaya_sementara = m.biaya_satuan`, `biaya_sebenarnya = e`, `nilai_hpp = −bb(q·1000·(e − m.biaya_satuan), 1000)`, `nilai_stok = −nilai_hpp`, `membalik_penyelesaian_id` = the newest unreversed `stok_minus` row of the pair (as `_balik_terbuka` step 1). `m` is open again by `q`.
   - **5b. Move direct consumption off L.** For each outgoing movement `m` with `lapisan_stok_id = L`, `qty < 0` and no reversal (ascending `waktu, id`): a `mutasi_stok` `jenis 'pindah_lapisan'`, `lapisan_stok_id = L`, `qty = +|m.qty|`, `biaya_satuan = e`, `nilai = bb(|m.qty|·1000·e, 1000)`, `membalik_mutasi_id = m.id`, `baris_pembelian_id`; `L.qty_sisa += |m.qty|`; and a new **open** movement `jenis 'pindah_lapisan'`, `lapisan_stok_id NULL`, `qty = −|m.qty|`, `terbuka true`, `biaya_sementara true`, `biaya_satuan = e`, `nilai = −` the same, carrying `m`'s references (`nota_id`, `baris_nota_id`, `hasil_opname_id`, `persetujuan_id`, `alasan`, `retur_toqoo`) and `baris_pembelian_id`. The pair moves the units, not their value: a sale's HPP keeps its provisional cost until settled. **[rev 3.8]** (decision 199) `nota_id`, `baris_nota_id`, `hasil_opname_id`, `persetujuan_id` and `alasan` go on **both** rows of the pair, so the 4.7 HPP (movements with a nota line) nets the `+` row against the moved one; `retur_toqoo` is **not** carried (false on both): the 2.3.20 row rule allows it only on `jenis 'penyesuaian'`, and the moved movement keeps its own flag.
   - **5c. Empty L.** Now `L.qty_sisa = L.qty_masuk` (`ATURAN_DILANGGAR` otherwise: a bug). One movement `jenis 'balik_pembelian'`, `lapisan_stok_id = L`, `qty = −qty_masuk`, `biaya_satuan = e`, `nilai = −bb(qty_masuk·1000·e, 1000)`, `baris_pembelian_id`; `L.qty_sisa := 0`. No open `balik_pembelian` movement exists any more.
   - **5d.** After every line: `_selesaikan_stok_minus` for each item, ascending `barang_id`: the reopened and moved quantities are covered by the item's other layers that hold stock, oldest open first, as any sale below zero; in `koreksi_pembelian` the replacement is saved next, and its own step 15 settles what is still open.
   - Afterwards nothing live points to L: no unreversed outgoing movement and no settlement with a positive balance. So no Koreksi or Batalkan of a sale can return units into a reversed purchase's layer (`_kembali_ke_lapisan` and `_balik_terbuka` only ever see the moved open movement), and as a last guard `_kembali_ke_lapisan`, `_balik_terbuka` and `_selesaikan_stok_minus` refuse with `ATURAN_DILANGGAR` to raise or take from the layer of a reversed purchase line (step 5 itself is the only writer that raises such a layer, before emptying it in the same action), and `stok-nilai.test.ts` asserts after every action that no such layer holds stock. [Checked 6 Dec, 3.7: the review's case and 3,000 random runs.]
6. Faktur: if the newest `faktur_masukan` of the old purchase is `diterima`, a `dibatalkan` row is added on it (`alasan` "pembelian dibalik"); Koreksi copies it to the replacement unless the payload brings a new `faktur`. **[rev 3.12]** 6a. PPN decision: if the old purchase has an active `keputusan_ppn_masukan` (2.3.46), its `pembalikan` row is written here, as `putuskan_ppn_masukan` `pembalikan` writes it (`jumlah` = the undone row's, `tanggal = ctx.tanggal`, `alasan` "pembelian dibalik", audit), because `putuskan_ppn_masukan` refuses a reversed document (step 3) and the decision's cost row would otherwise stay for good; `batalkan_pembelian` and `koreksi_pembelian` both pass here, and Koreksi's replacement starts with no decision. Answers unchanged.
7. Payments already allocated stay on the old bill, whose remaining amount becomes `−Σ alokasi` (a credit; 4.8).
8. `_audit`. Returns `{pembalikan_id, dibayar: Σ alokasi of the old bill}`.

**`batalkan_pembelian`** — `{pembelian_id, alasan, persetujuan_id}` → `_balik_pembelian`; answer `{pembelian: {id, status: 'dibalik'}, pembalikan_id, kredit_supplier}` where `kredit_supplier` = what was already paid (warning `LEBIH_BAYAR_SUPPLIER` when > 0).

**`koreksi_pembelian`** — `{pembelian_id, alasan, persetujuan_id, pengganti: <simpan_pembelian payload without versi and bayar>}`:
1. Caller, readers, store lock. 2. `pengganti.supplier_id` must equal the old supplier (`KOREKSI_SUPPLIER_BEDA`; a purchase from the wrong supplier is cancelled and entered anew). 3. `_balik_pembelian`. 4. The replacement through `_simpan_satu_pembelian(ctx, toko, pengganti, {mengganti_pembelian_id: old})` (steps 5–19 of `simpan_pembelian`; step 6 skips the old purchase). 5. **Carry the payments:** `P := Σ alokasi(old)`, `B := least(P, new.total)`; if `B > 0`: `alokasi_utang_supplier` `sumber 'pindahan'` `+B` on the new bill and `−B` on the old bill, both with `dari_pembelian_id = old`. 6. `P > B` → warning `LEBIH_BAYAR_SUPPLIER {jumlah: P − B}`; the credit stays on the old bill (4.8). 7. Answer `{pembelian_lama: {id, status: 'dibalik'}, pembelian_baru: <as simpan_pembelian>, pindahan: B, kredit_supplier: P − B}`.

**`simpan_pembagian_ongkir`** — `{supplier_id, nomor_tagihan, tanggal_tagihan, jumlah, ppn_tertera, metode: 'volume' | 'nilai' | 'qty', baris_pembelian_id: [...] | pembelian_id: [...], cara_bayar, jatuh_tempo, kas_tunai, bayar, catatan}`. `pembelian_id` means every line of those purchases.
1. Caller P (or S with a `pembagian_ongkir` approval when `pembelian_oleh_senior`, 4.6 Roles); readers (`jumlah` 1..9e12, `ppn_tertera` 0..jumlah, `metode` default `'volume'` (9B-17)). 2. Store lock; `_cek_masa_terbuka`; `STOK_AWAL_BELUM_DIMUAT` as `simpan_pembelian` step 4a.
3. Supplier exists, active, `ekspedisi` (`SUPPLIER_BUKAN_EKSPEDISI`); **[rev 3.8]** the supplier-document lock `_kunci_dokumen_supplier(supplier, 'ongkir', lower(nomor_tagihan))` (decision 223, as `simpan_pembelian` step 6); duplicate `nomor_tagihan` of this store and supplier not reversed → `TAGIHAN_ONGKIR_GANDA`; the same supplier's `nomor_tagihan` active in the **other** store → `DOKUMEN_ADA_DI_TOKO_LAIN`, with the same owner-only confirmation as `simpan_pembelian` step 6 [rev 3.1, review R-F1]; `tanggal_tagihan <= ctx.tanggal` (`TANGGAL_DOKUMEN_TIDAK_VALID`).
4. Lines: 1..300, distinct; each `baris_pembelian` exists and `toko_id = toko` → else `ONGKIR_TOKO_LAIN {baris_pembelian_id}` (a bill that covers both stores' goods is refused and is not entered at all until the ekspedisi bills each store separately, 12.4 #1; it is never split on paper by the owner [rev 3.1, review R-F1]); its purchase not reversed (`PEMBELIAN_SUDAH_DIBALIK`); `metode 'volume'` and `barang.volume_m3 IS NULL` → `VOLUME_BARANG_KOSONG {kode: [...]}`.
5. `ppn_dikreditkan := v_pkp_sup AND coalesce(_pengaturan_pajak_berlaku(toko, tanggal_tagihan).pkp, false) AND that row's ppn_ongkir_dikreditkan` (false until consultant Q14); `nilai_dibagi := jumlah − (ppn_tertera if ppn_dikreditkan else 0)`.
6. Weights and shares with `bagi_proporsional` (3.7); per line `ongkir_satuan = bb(bagian·1000, qty_milli_dasar)`, `pembulatan_nilai`. All shares 0 is impossible (`nilai_dibagi >= 1`) **once some weight is above 0**; a line whose `ongkir_satuan` is 0 gets warning `ONGKIR_NOL {baris_pembelian_id}`. **[rev 3.8]** (decision 222) The weights can all be 0: `metode 'nilai'` over lines bought at `harga_satuan` 0 (bonus goods) has `dasar_biaya` 0 on every line. Then nothing can be split by that method: `MUATAN_TIDAK_VALID {kolom: 'metode', metode, sebab: 'bobot_nol'}` before `bagi_proporsional`, so the screen can say why (the owner picks `qty` or `volume`).
7. Due date as `simpan_pembelian` step 11 from `tanggal_tagihan`.
8. Write the header and lines. Then per line, layers in ascending `barang_id` `FOR UPDATE`: `s := qty_masuk − qty_sisa`; `penyelesaian_stok` `jenis 'ongkir_susulan'`, `qty = s`, `ongkir_satuan = f`, `nilai_stok = bb(qty_sisa·1000·f, 1000)`, `nilai_hpp = bb(qty_masuk·1000·f, 1000) − nilai_stok` **[rev 3.8]** (decision 219: the two parts add up to the layer's share also for a fractional quantity; version 3.7 rounded `bb(s·1000·f, 1000)` on its own), `baris_pembagian_ongkir_id`; `L.biaya_tambahan += f`. One row per line, also when `s = 0`, so stock value = Σ ledger (3.7). **[rev 3.8]** (decision 200) A line whose `ongkir_satuan` is 0 (step 6, `ONGKIR_NOL`) gets **no** `ongkir_susulan` row and no change of `biaya_tambahan`: the 2.3.36 row rule wants `ongkir_satuan > 0`, and such a row would move no value; its `baris_pembagian_ongkir` row is still written (`bagian` 0).
9. Attachments (`kas_tunai`, `bayar`) as in `simpan_pembelian`. 10. Audit. Answer `{pembagian_ongkir: {id, jumlah, nilai_dibagi, pembulatan_nilai, baris: [{baris_pembelian_id, bobot, bagian, ongkir_satuan, modal}]}}` with `modal = biaya_satuan + Σ ongkir_satuan`.

**`batalkan_pembagian_ongkir`** — `{pembagian_ongkir_id, alasan, persetujuan_id}` (approval kind `batalkan_pembagian_ongkir`): exists, not reversed (`PEMBAGIAN_ONGKIR_SUDAH_DIBALIK`); the `pembalikan` header (negated amounts); per line, layer `FOR UPDATE`: `penyelesaian_stok 'balik_ongkir_susulan'` with the quantities of this moment (`s`, `qty_sisa`) and `−f` (**[rev 3.8]** decision 219: `nilai_stok = −bb(qty_sisa·1000·f, 1000)`, `nilai_hpp = −bb(qty_masuk·1000·f, 1000) − nilai_stok`, so exactly the share step 8 posted comes off); `biaya_tambahan −= f` (never below 0: `ATURAN_DILANGGAR` would mean a bug). Payments stay on the bill as a credit, as for purchases. Its received faktur gets a `dibatalkan` row. **[rev 3.12]** Its active `keputusan_ppn_masukan` gets its `pembalikan` row in the same action, as `_balik_pembelian` step 6a (`alasan` "pembagian ongkir dibalik").

**`kaitkan_kas_pembelian`** — `{mutasi_uang_id, pembelian_id | pembagian_ongkir_id, jumlah}`: "cash handed to a supplier at the counter when goods arrive is a pembelian tunai cash-out in Kas harian, which you attach to the purchase when you enter it" (proposal 5).
1. Caller P; store lock. 2. The bill exists in this store, not reversed. 3. The money row exists in this store with `jenis 'pembelian_tunai'` (`KAS_BUKAN_PEMBELIAN_TUNAI`) and `jumlah < 0`. 4. `Σ` of its earlier `kas_tunai` allocations + `jumlah` ≤ `|mutasi_uang.jumlah|` → else `KAS_SUDAH_DIKAITKAN {sisa}`. 5. `jumlah` ≤ the bill's remaining amount (`BAYAR_LEBIH_DARI_SISA`). 6. `alokasi_utang_supplier` `sumber 'kas_tunai'`. The drawer is not touched again: the cash left it when the cashier recorded the cash-out.

### 4.7 Stock layers in and back, and the settlement of sales below zero [rev 3]

Helpers (`0200_bantuan.sql`), called only from action bodies, always under the store lock, always with layers locked in the 4.3 order (per item ascending `barang_id`, each in FIFO order). They are the only writers of `lapisan_stok` and `penyelesaian_stok`.

- `_biaya_lapisan(p_l lapisan_stok) RETURNS bigint` = `p_l.biaya_satuan + p_l.biaya_tambahan`: the **effective cost** used for every outflow and every return (3.7).
- `_biaya_terakhir(p_barang uuid) RETURNS bigint` (STABLE, no lock): the effective cost of the item's newest layer (used-up layers count) **that is not the layer of a reversed purchase line** [rev 3.1, review R-E19: a wrong price that was reversed must not become the next provisional or found-goods cost], NULL if none. Used for the provisional cost of an open movement (`_ambil_stok_fifo`) and for found goods in a count (4.9). [rev 3.20] (decision 290) "Newest" is the order `tanggal_masuk DESC, dibuat_pada DESC, biaya_satuan + biaya_tambahan DESC, id DESC`: among layers tied on date and creation time (the lines of one purchase, which share `ctx.tanggal` and `ctx.waktu`) the one with the highest effective cost wins, and `id` is only the last tie-break. The same order is used by `VBiayaTerakhirBarang` (8.3), by `sesuaikan_stok` `tambah` without a cost and by `VLaporanStokNilai.biaya_terakhir`, which call or mirror this function. FIFO consumption order is unchanged.
- `_nilai_fifo_pratinjau(p_barang uuid, p_qty numeric) RETURNS bigint` (STABLE, no lock, writes nothing) [rev 3.1, review R-E3/R-E10]: the value `_ambil_stok_fifo` would post for taking `p_qty` now: layers with `qty_sisa > 0` in FIFO order at their effective cost, and any rest at `coalesce(_biaya_terakhir, 0)`, each part rounded as `_ambil_stok_fifo` rounds it. Used by `VTinjauOpname` and by `setujui_opname` (4.9 step 5).
- `_buat_lapisan(ctx, p_barang, p_qty, p_biaya, p_sumber) RETURNS uuid`: inserts a layer `qty_masuk = qty_sisa = p_qty`, `biaya_tambahan = 0`, `tanggal_masuk = ctx.tanggal`.
- `_mutasi_masuk(ctx, p_lapisan, p_jenis, p_rujukan jsonb) RETURNS uuid`: the incoming movement of a new layer: `qty = qty_masuk`, `biaya_satuan`, `nilai = bb(qty·1000·biaya, 1000)`, refs from `p_rujukan` (`baris_pembelian_id`, `hasil_opname_id`, `batch_saldo_awal_id`, `persetujuan_id`, `alasan`).
- `_masuk_lapisan(ctx, p_barang, p_qty, p_biaya, p_jenis, p_rujukan) RETURNS uuid` = `_buat_lapisan` + `_mutasi_masuk` (adjustment plus, count plus, opening load). Every caller then runs `_selesaikan_stok_minus` for the item.
- `_kembali_ke_lapisan(ctx, p_mutasi mutasi_stok, p_jenis) RETURNS uuid`: the reversal of an outgoing layer movement (Koreksi, Batalkan): layer `FOR UPDATE`; `qty_sisa += |qty|` (never above `qty_masuk`: `_cek_lapisan_stok`); movement `qty = +|qty|`, `biaya_satuan = _biaya_lapisan(L)` **now**, `nilai = bb(|qty|·1000·that, 1000)`, `membalik_mutasi_id = p_mutasi.id`.
- `_balik_terbuka(ctx, p_mutasi, p_jenis) RETURNS uuid`: the reversal of an open outgoing movement `m` (a sale below zero being corrected or cancelled):
  1. for each covering layer with `Σ penyelesaian_stok.qty > 0` over `mutasi_stok_id = m.id` (grouped by `lapisan_stok_id`, ascending `barang_id`, layer order): layer `FOR UPDATE`, `qty_sisa += q`, row `balik_stok_minus` with `qty = −q`, `biaya_sementara = m.biaya_satuan`, `biaya_sebenarnya = _biaya_lapisan(L)` now, `nilai_hpp = −bb(q·1000·(sebenarnya − sementara), 1000)`, `nilai_stok = −nilai_hpp`, `membalik_penyelesaian_id` = the newest unreversed `stok_minus` row of that pair;
  2. the reversing open movement: `qty = +|m.qty|`, `terbuka true`, `biaya_sementara true`, `biaya_satuan = m.biaya_satuan`, `nilai = +|m.nilai|`, `membalik_mutasi_id = m.id`.
  Run 4 of 3.7 ("Batalkan") is exactly this.
- `_sisa_terbuka(p_mutasi uuid) RETURNS numeric`: for an open outgoing movement `m`: `−m.qty − Σ penyelesaian_stok.qty (mutasi_stok_id = m.id)`, and 0 once a movement reverses `m`. "Open" in every report means `_sisa_terbuka > 0`.

**`_selesaikan_stok_minus(ctx jsonb, p_barang uuid) RETURNS jsonb`** (the settlement record of proposal 5):
```sql
FOR v_m IN SELECT m.* FROM mutasi_stok m
            WHERE m.barang_id = p_barang AND m.terbuka AND m.qty < 0
              AND NOT EXISTS (SELECT 1 FROM mutasi_stok r WHERE r.membalik_mutasi_id = m.id)
            ORDER BY m.waktu, m.id LOOP                          -- oldest open first
  v_sisa := -v_m.qty - coalesce((SELECT sum(p.qty) FROM penyelesaian_stok p WHERE p.mutasi_stok_id = v_m.id), 0);
  CONTINUE WHEN v_sisa = 0;
  FOR v_l IN SELECT * FROM lapisan_stok WHERE barang_id = p_barang AND qty_sisa > 0
              ORDER BY tanggal_masuk, dibuat_pada, id FOR UPDATE LOOP   -- FIFO, the 4.3 lock order
    EXIT WHEN v_sisa = 0;
    v_q := least(v_sisa, v_l.qty_sisa);
    v_e := v_l.biaya_satuan + v_l.biaya_tambahan;
    v_hpp := bagi_bulat(v_q * 1000 * (v_e - v_m.biaya_satuan), 1000);
    UPDATE lapisan_stok SET qty_sisa = qty_sisa - v_q WHERE id = v_l.id;
    INSERT INTO penyelesaian_stok (id, toko_id, barang_id, jenis, mutasi_stok_id, lapisan_stok_id, qty,
        biaya_sementara, biaya_sebenarnya, nilai_hpp, nilai_stok, tanggal, waktu, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
    VALUES (gen_random_uuid(), v_m.toko_id, p_barang, 'stok_minus', v_m.id, v_l.id, v_q,
        v_m.biaya_satuan, v_e, v_hpp, -v_hpp, ctx_tanggal, ctx_waktu, ctx_uid, ctx_pid, ctx_waktu);
    v_sisa := v_sisa - v_q;
    v_hasil := v_hasil || jsonb_build_object('mutasi_stok_id', v_m.id, 'qty', v_q::text, 'nilai_hpp', v_hpp);
  END LOOP;
  EXIT WHEN NOT EXISTS (SELECT 1 FROM lapisan_stok WHERE barang_id = p_barang AND qty_sisa > 0);
END LOOP;
RETURN v_hasil;
```
- Called after **every** action that raises a layer's `qty_sisa` or creates a layer: `simpan_pembelian`, `koreksi_pembelian`, `sesuaikan_stok` (tambah), `setujui_opname` (plus), `muat_saldo_awal` (stok), and `koreksi_nota` / `batalkan_nota` (stock returned into a layer can cover another sale's open quantity).
- It never touches the nota line or the open movement (proposal 5): it adds rows, and the layer's `qty_sisa` falls by what it covered. `mutasi_stok_terbuka_waktu_idx` (2.4) serves the outer loop.
- **Result** (3.7, run on PG 16 with 1,500 random sequences): the k-th unit sold costs the k-th unit received at that unit's final cost, whatever the order of entry; HPP and stock value equal the FIFO oracle; money paid = stock value + HPP.

**Identities** (checked by `stok-nilai.test.ts`, 10.2, after every action of a random sequence):
- Stock of an item = `Σ mutasi_stok.qty` (unchanged).
- `Σ lapisan_stok.qty_sisa` = stock + `Σ _sisa_terbuka` over its open movements (replaces the 2.3.20 identity, which held while nothing was ever settled).
- Stock value (ledger) = `Σ mutasi_stok.nilai + Σ penyelesaian_stok.nilai_stok` = `Σ bb(qty_sisa·1000·effective cost, 1000)` − `Σ bb(_sisa_terbuka·1000·biaya_satuan, 1000)` over open movements, with whole units exactly (rounding of fractional quantities may differ by the posted rounding rows).
- HPP of a period = `−Σ mutasi_stok.nilai` of the movements that carry a nota line (`baris_nota_id IS NOT NULL`: `penjualan`, `koreksi`, `pembatalan`, and the `pindah_lapisan` pairs of sale movements) dated in the period + `Σ penyelesaian_stok.nilai_hpp` dated in the period **of the settlement rows whose settled movement is a sale** (`mutasi_stok.baris_nota_id IS NOT NULL`) [rev 3.10] (decision 241): settling the open part of a count's minus or of another movement without a nota line is not HPP; its `nilai_hpp` belongs to the stock-difference (selisih stok) figure of the report. [rev 3.1, review R-E1] `balik_pembelian` is never in HPP: it only takes the reversed layer's value off stock, and the units sold from that layer stay in HPP through their own sale movements (moved off the layer by `pindah_lapisan`, 4.6 step 5b) and their settlement rows. On the wrong-purchase run (3.7) this gives 480,000, the true HPP; version 3's formula, which also counted the open `balik_pembelian` part, gave 880,000.
- With purchases and freight only (no adjustment, count or opening load): money for goods (`Σ pembelian.dasar_biaya + Σ pembagian_ongkir.nilai_dibagi`) = stock value + HPP + the posted rounding (`Σ pembulatan_nilai` of purchases and freight bills). Adjustments, counts and the opening load add their own movements' value on the stock side, and each is listed in its own report.

**Lock order, extended:** 1 key; 2 store (an action that needs both stores takes them in ascending `toko.id`); 2a the global supplier lock `(7103, 0)` (only `simpan_supplier`, `impor_supplier` and `impor_barang`, always after their store locks) [rev 3.1, review R-E13]; 2b **[rev 3.8]** the supplier-document lock `(7104, hashtext(supplier:kind:number))` (`simpan_pembelian` and `koreksi_pembelian`'s replacement at step 6, `simpan_pembagian_ongkir` at step 3; decision 223), after the store lock and, in `koreksi_pembelian`, after the reversal's layers: its holder takes nothing of the other store, so no wait cycle can form; 3 counter (notas only); 4 layers `FOR UPDATE` per item ascending `barang_id` (sales, purchases, reversals, freight, settlement and counts all take their layers here; within one action an item's layers are locked once by the first helper and re-locking in the same transaction does not wait); 5 other rows (`sesi_kas`, `antrian_cetak`, `tautan_hitung`, the `supplier` PKP answer as a conditional update, 4.6 step 5). Version 3 let `simpan_supplier` write both stores' `barang` rows without their store locks, so it could deadlock with `impor_barang` (40P01, resent) and `impor_barang` could miss a supplier made at the same moment.

### 4.8 Utang supplier and Pembayaran supplier [rev 3]

**Bills** are the `pembelian` rows of `jenis 'pembelian'` and the `pembagian_ongkir` rows of `jenis 'ongkir'`. Utang supplier is never typed (proposal 5). Per bill:

`sisa(bill) = bill.total + Σ total of its pembalikan row (0 or −bill.total) − Σ alokasi_utang_supplier.jumlah (on that bill)`

(for a freight bill read `jumlah` for `total`). `_sisa_utang(p_pembelian uuid, p_pembagian_ongkir uuid) RETURNS bigint` computes it; `VUtangSupplier` (8.4) is the same sum per row, and a test compares them bill by bill.
- `sisa > 0`: owed, `lewat` when `jatuh_tempo < today`.
- `sisa < 0`: **credit** (lebih bayar): a reversed bill that had been paid, or a corrected one whose replacement is smaller. It is shown per supplier in `VSaldoSupplier` and can be carried to another open bill of the same store and supplier with a `kredit` entry of `bayar_supplier`. Getting the money back from the supplier is 12.4 #5.
- Per store and supplier: `utang = Σ sisa`, never mixing stores (each store buys in its own name).
- The old store's 2026 supplier debts are not loaded (consultant Q11). Paying one from January is `catat_kas_keluar` `jenis 'kas_keluar_lain'`, `utang_supplier_lama true`, the supplier's invoice number in `catatan` (required), from the drawer or (owner only) the bank account. These rows are listed apart in Laporan pengeluaran and are **not** in Laporan piutang dan hutang until Q11 is answered. [rev 3.3] The owner lists these debts in sheet Utang lama of templat-barang (version 4: Supplier, Nomor nota supplier, Tanggal, Jatuh tempo, Sisa, Catatan; templates notes), a draft by Sun 27 Dec and the final list after the closing of Thu 31 Dec. The list is **not loaded**: it is the owner's record of what the old store still owes, and each `utang_supplier_lama` payment's `catatan` names the supplier and the nomor nota as written in that list, so the payments can be ticked off against it (Laporan pengeluaran, `utang_supplier_lama` rows). A record `utang_awal` that would load the list is designed only once Q11 is answered (12.3 #28). [rev 3.3 review] **No debt moves between the stores** (decision 133). A listed debt for goods of Toko kedua (wall panel, plafon PVC: goods that go into TOKO2's stock at its load) is marked "Toko kedua" in the row's Catatan and is paid by store 2 only: outside the app until store 2's load on Fri 1 Jan 2027 [rev 3.14, decision 284; was Sun 31 Jan], then `catat_kas_keluar` `jenis 'kas_keluar_lain'`, `utang_supplier_lama true` in a TOKO2 session or (owner only) from TOKO2's account, never from the CV's drawer or account. Store 2's own January 2027 bills, for goods received in Toqoo before its load (step 4a of 4.6 refuses them in the app, `STOK_AWAL_BELUM_DIMUAT`), are listed in the same sheet with "Toko kedua" in Catatan when still unpaid at that load (final before Fri 1 Jan [rev 3.14; was Sun 31 Jan]) and are settled the same way until `utang_awal` is designed. If Q11 puts the old store's 2026 debts elsewhere, only these marks are read again; no row moves on its own.

**`bayar_supplier`** — payload `{supplier_id, tempat: 'laci' | 'rekening', jumlah, referensi, catatan, alokasi: [{pembelian_id | pembagian_ongkir_id, jumlah}], kredit: [{dari: {pembelian_id | pembagian_ongkir_id}, ke: {pembelian_id | pembagian_ongkir_id}, jumlah}]}`.
1. Caller P (or S with a `bayar_supplier` approval when `pembelian_oleh_senior`, 4.6 Roles; a senior's payment carries no `kredit` entries); readers (`jumlah` 0..9e12; `alokasi` 0..200 entries, each `jumlah > 0`; `kredit` 0..50). `jumlah = Σ alokasi.jumlah` → else `BAYAR_ALOKASI_TIDAK_SAMA {jumlah, dialokasikan}`. [Builder decision] Every payment is allocated in full to named bills. Reason: proposal 5 "the purchases it pays"; an unallocated advance would be a debt nobody can see. `jumlah` 0 with no `alokasi` and at least one `kredit` entry is allowed: then only the `kredit` rows of step 7 are written (no `pembayaran_supplier` and no money row).
2. Store lock; `_cek_masa_terbuka`.
3. Supplier exists (it may be inactive: old debt can still be paid).
4. `tempat 'laci'`: the open session, opened today (`SESI_KAS_BELUM_DIBUKA`, `SESI_KAS_HARI_LALU`). `tempat 'rekening'`: no session.
5. Each bill: exists in **this** store, of this supplier (`TAGIHAN_TIDAK_DITEMUKAN {indeks}`), not reversed (`PEMBELIAN_SUDAH_DIBALIK`); `jumlah <= sisa` (`BAYAR_LEBIH_DARI_SISA {indeks, sisa}`). A bill named twice is a payload error.
6. Each `kredit`: `dari` has `sisa < 0`, `jumlah <= −sisa(dari)` and `<= sisa(ke)` after step 5's allocations (`KREDIT_TIDAK_CUKUP`); same store and supplier.
7. Write `pembayaran_supplier` (`jenis 'bayar'`), one `mutasi_uang` (`tempat`, `sesi_kas_id`, `jenis 'bayar_supplier'`, `jumlah = −jumlah`, `pembayaran_supplier_id`, `catatan` = supplier name + reference), one `alokasi_utang_supplier` `sumber 'pembayaran'` per entry, and per `kredit` two rows `sumber 'pindahan'` (`−jumlah` on `dari`, `+jumlah` on `ke`, with `dari_pembelian_id` = the `dari` bill when it is a purchase, or `dari_pembagian_ongkir_id` when it is a freight bill [rev 3.1, review R-E14: version 3 had no source column for a freight bill's credit, so the trigger refused it]).
8. Audit. Answer `{pembayaran_supplier: {id, jumlah, tempat}, mutasi_uang_id, tagihan: [{id, sisa_sesudah}]}`.

**`batalkan_pembayaran_supplier`** — `{pembayaran_supplier_id, alasan, persetujuan_id}` (approval kind `batalkan_pembayaran_supplier`, `nilai_banding` = the amount; a wrongly typed payment is reversed, never edited):
1. Caller P; store lock. 2. Exists in this store, `jenis 'bayar'`, no reversal (`PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK`). 3. `_pakai_persetujuan`. 4. `tempat 'laci'`: today's open session (the money comes back into today's drawer, whatever day it left). 5. Reversal row `jenis 'pembalikan'`, `jumlah = −old`, `membalik_pembayaran_id`; `mutasi_uang 'bayar_supplier'` with `+old` (the one positive `bayar_supplier` case, 2.3.22).
6. **Where the money is taken back from** [rev 3.1, review R-E5]. Without `tarik`: one allocation `−a` (`sumber 'pembayaran'`, `pembayaran_supplier_id` = the reversal row) per original allocation, **only if** none of those bills is reversed and none has a `pindahan` row out of it (`−`) made after the payment; otherwise → `PEMBAYARAN_SUDAH_DIPINDAH {tagihan: [{id, nomor, dipindah_ke}]}`, because the money now sits on another bill (a reversed bill's payments were carried to its replacement, or moved by a `kredit` entry), and writing `−a` on the old bill would show a reversed bill as owed while the replacement still looks paid. The owner then sends `tarik: [{pembelian_id | pembagian_ongkir_id, jumlah}]`, which the screen proposes by following the `pindahan` rows from each original bill (newest first, up to each moved amount; the rest stays on the original bill): bills of this store and supplier (`TAGIHAN_TIDAK_DITEMUKAN {indeks}`), `Σ jumlah = old` (`TARIK_TIDAK_SAMA`), each `jumlah > 0`, and on a reversed bill at most its credit `−sisa`, so it ends at 0 at most (`TARIK_LEBIH_DARI_KREDIT`); **[rev 3.8]** (decision 221) on any other bill at most what it has been paid, `total − sisa` (net of earlier tarik), so it ends owing at most its own total (`TARIK_LEBIH_DARI_KREDIT {indeks, dibayar}`); a bill named twice counts with the sum of its entries; one `−jumlah` allocation per entry. Example: bill A 100 paid 100; `koreksi_pembelian` moves 100 to A′; reversing the payment with `tarik [{A′, 100}]` leaves A at 0 and A′ owing 100 (version 3 left A′ paid and a reversed A owing 100). A bill may then be owed again; a reversed bill never is.

**Drawer.** Unchanged formula (2.3.22): expected = `modal_awal + Σ mutasi_uang.jumlah (tempat 'laci', this session)`. With rev 3 its terms are: + penjualan tunai + pelunasan tempo and piutang awal tunai + kas masuk lain − pengembalian tunai − biaya − pembelian tunai − **bayar supplier from the drawer** − prive − komisi dibayar − kas keluar lain − setor bank (proposal 7 item 3). `tutup_sesi_kas.ringkasan.per_jenis` gains `bayar_supplier`, and `ringkasan.bayar_supplier: [{supplier_nama, jumlah, referensi, dibuat_oleh}]` lists each one, as cash-out entries are listed. A counter cash-out for goods (`pembelian_tunai`) stays a cashier entry with its own limit and approval (4.5); the owner attaches it to the purchase later (`kaitkan_kas_pembelian`), so the drawer is never touched twice.

### 4.9 Stok opname and the one-time count links [rev 3]

A count belongs to one store (proposal 5). It is started, closed, approved or cancelled by `pemilik`; its links are made and withdrawn by `pemilik` through the server function (7.6); a link's phone opens it and sends its count through the server function as jalur **H**. Counts are drafts: nothing but `setujui_opname` changes stock.

**Status** of a count (derived from `kejadian_opname`, 2.3.40): `dibuka` → `ditutup` (counting closed, for review) ⇄ `dibuka` (`dibuka_lagi`, for a recount) → `disetujui` | `dibatalkan` (final, once: `kejadian_opname_akhir_uidx`).

**`mulai_opname`** — `{jenis: 'stok' | 'awal', lengkap, area: [text 1..40, 1..50 distinct after trim], judul, catatan}`.
1. Caller P; readers (`AREA_TIDAK_VALID {indeks}` for an empty, too long or repeated area). 2. Store lock.
3. A count of this store that is not `disetujui`/`dibatalkan` → `OPNAME_MASIH_TERBUKA {stok_opname_id, judul}`. [Builder decision] One open count per store. Reason: two counts at once would compare the same shelf twice and approve two adjustments for one difference (12.4 #8).
4. `jenis 'awal'`: any `mutasi_stok` of this store → `OPNAME_AWAL_ADA_STOK`. The opening count is only for a store with no stock yet in this database (the CV and, [rev 3.14, decision 284] store 2, on 31 Dec after the reload; was the end of January for store 2). [rev 3.10] (decision 239) `jenis 'stok'`: the store has no `batch_saldo_awal` of `jenis 'stok'` → `STOK_AWAL_BELUM_DIMUAT {toko_id}` (as the other stock actions, 4.6 step 4a): there is no system stock to compare with before the opening load.
5. Insert `stok_opname`; answer `{stok_opname: {id, jenis, lengkap, area, judul, tanggal}}`.

**`buat_tautan_hitung`** — jalur **SV** only, through the signed-in function `buatTautanHitung` (7.6), which generates the code and sends only its hash. Payload `{stok_opname_id, nama_penghitung, area: [...], hitung_ulang, ikat_ponsel (default false), kode_hash, berlaku_sampai | null}`.
1. `_cek_pemanggil(ctx)` (P: the function passes the signed-in owner's uid from the verified ID token). 2. Readers: `kode_hash ~ '^[0-9a-f]{64}$'`; `nama_penghitung` 1..40; `area` a non-empty subset of the count's areas (`AREA_TIDAK_VALID`). 3. Store lock.
4. The count exists in this store (`OPNAME_TIDAK_DITEMUKAN`) and is `dibuka` (`OPNAME_TIDAK_TERBUKA`).
5. `hitung_ulang false`: an area already on another regular link of this count that is not withdrawn and is either used or still able to be used (not expired, made after the count's last `ditutup`) → `TAUTAN_AREA_BENTROK {area, nama_penghitung}`. Regular links split the areas between counters; a recount link (`hitung_ulang true`) may cover any area at any time while the count is open. [rev 3.1, review R-E9] A used regular link must be withdrawn before another regular link may take its areas; its rows then stop counting (below).
6. `kedaluwarsa_pada := (ctx.tanggal + 1)::timestamp AT TIME ZONE 'Asia/Jakarta'` (the end of the WIB day the link was made) [Checked 6 Dec: made 2026-12-31 01:00Z or 16:30Z → 2026-12-31 17:00Z; made 17:30Z → 2027-01-01 17:00Z]; `berlaku_sampai` may only shorten it and must be > `ctx.waktu + 15 minutes`.
7. Insert `tautan_hitung`; at most 30 links per count (`TAUTAN_TERLALU_BANYAK`). Answer `{tautan_hitung: {id, nama_penghitung, area, kedaluwarsa_pada}}`. The answer holds **no code**: the function adds the code to its own reply to the owner's browser only (7.6), so a replayed answer (`ulangan`) never reveals it; a lost code means withdrawing the link and making a new one.

**`tarik_tautan_hitung`** — `{tautan_hitung_id}` (P, jalur D): sets `ditarik_pada`, `ditarik_oleh` once (`TAUTAN_SUDAH_DITARIK`). Rows already sent stay stored, but [rev 3.1, review R-E9] **the rows of a withdrawn link never count**: withdrawing a used link is how the owner rejects its rows; the review screen still shows them, marked `ditarik`, and the areas are recounted on a new link.

**`_cek_tautan(ctx jsonb, p_tautan uuid, p_perangkat_hash text) RETURNS tautan_hitung`** (the first statement of both jalur H bodies, in place of `_cek_pemanggil`):
1. `ctx.jalur IN ('H', 'T')` and `ctx.uid = 'tautan:' || p_tautan` → else `JALUR_TIDAK_BOLEH`. (`_cek_pemanggil` refuses any uid beginning `tautan:` with `PENGGUNA_TIDAK_DIKENAL`, and `simpan_pengguna` refuses a uid containing `:`, so a link can never act as a user, nor a user as a link.)
2. Store lock; the link `FOR UPDATE` (4.3 step 5) exists in `ctx.toko_id` → else `TAUTAN_TIDAK_BERLAKU`.
3. `ditarik_pada IS NOT NULL`, or its count is not `dibuka`, or its count has a `ditutup` event with `waktu >= dibuat_pada` of the link [rev 3.1, review R-F7: closing a count kills its unused links for good; after `dibuka_lagi` only links made afterwards work, normally recount links] → `TAUTAN_TIDAK_BERLAKU`; `ctx.waktu >= kedaluwarsa_pada` → `TAUTAN_KEDALUWARSA`; `dipakai_pada IS NOT NULL` → `TAUTAN_SUDAH_DIPAKAI`.
4. `ikat_ponsel AND perangkat_hash IS NOT NULL AND perangkat_hash <> p_perangkat_hash` → `TAUTAN_PERANGKAT_LAIN`. [rev 3.1, review R-F9] Without `ikat_ponsel` (the default until 12.4 #6 is answered) another phone or browser may open and send, as proposal 5 says ("whoever holds it can send one count"); the first device is still recorded, and a count sent from a different one is shown "dikirim dari ponsel lain" in the review.
The refusals carry no detail about the count or the store.

**`buka_tautan_hitung`** — jalur H; `{tautan_hitung_id, perangkat_hash}` (both filled by the function, 7.6). `_cek_tautan` runs on **every** open (the function sends a fresh request key each time, 7.6), so a dead link never answers `ok` again; on the first open it sets `perangkat_hash` and `dibuka_pada` (set once; a binding only when `ikat_ponsel`). Answer `{tautan: {id, nama_penghitung, area, kedaluwarsa_pada, toko_nama, judul, stok_opname_id, hitung_ulang}}` ([rev 3.12] the last two added, decision 261). The item list is **not** in the answer (answers are kept in `permintaan_aksi` forever): the function reads it separately with `DaftarBarangTautan` (7.6).

**`kirim_hitung`** — jalur H; `{tautan_hitung_id, perangkat_hash, waktu_kirim_ponsel, baris: [{barang_id, satuan_jual_id, qty, area, diketik_pada}]}`.
1. `_cek_tautan` (an unopened link is opened by this call: `perangkat_hash` and `dibuka_pada` are set here if NULL).
2. Readers: `baris` 1..1,500 (`BARIS_HITUNG_TERLALU_BANYAK`; [rev 3.10] (decision 237) a row costs about 190 bytes as the envelope measures it (`jsonb::text`, dashed ids, milliseconds), so `kirim_hitung` alone has a 393,216-byte (384 KiB) envelope cap, which holds a full list of 1,500 rows (about 285,000 bytes); the "about 120 bytes a row" of rev 3 was wrong); `qty` as `_m_qty` but ≥ 0 (`"0"` = looked, found none); instants as ISO text.
3. Per row: `barang` of this store (`BARANG_TOKO_LAIN`), active or not; `satuan_jual` of that item (`SATUAN_TIDAK_VALID`); `area` one of the link's areas (`BARIS_HITUNG_AREA_LAIN {indeks}`); the quantity rule of 2.1 rule 7 on the quantity in its `satuan_jual` [rev 3.4: per item; a meter item may be counted as 12,5 m]. Any bad row refuses the whole count with every bad row in `rincian` (nothing saved; the phone keeps its list and fixes it).
4. **Phone time** [Builder decision] Reason: a phone clock can be wrong by minutes or hours, and the time decides which sales are taken off. `geser := ctx.waktu − waktu_kirim_ponsel`; when `|geser| <= 2 minutes` it is treated as 0. `diketik_pada := row time + geser`, then clamped into `[coalesce(dibuka_pada, dibuat_pada) − 5 minutes, ctx.waktu]`; a clamped row has `waktu_disesuaikan true` and the answer the warning `WAKTU_PONSEL_DISESUAIKAN {jumlah_baris}`.
5. Insert the `baris_hitung` rows (`qty_dasar = qty × isi`, `diterima_pada = ctx.waktu`); set `dipakai_pada = ctx.waktu` and `perangkat_kirim_hash = p_perangkat_hash` (single use). Answer `{tautan_hitung_id, jumlah_baris, diterima_pada}`.
- A resend with the same request key after a lost answer is an ordinary replay (4.2): the phone gets the stored answer, and nothing is saved twice. A different key after use → `TAUTAN_SUDAH_DIPAKAI`.

**`kirim_hitung_pc`** [rev 3.21] (decision 291) — J, jalur D (route A, B or C; no link, no code, no phone). A signed-in member of the store (`kasir`, `kasir_senior` or `pemilik`) types counts on the PC for the store's running count; only the owner starts, closes, reviews, approves and cancels a count, and stock changes only at `setujui_opname`. Payload `{stok_opname_id, baris: [{barang_id, satuan_jual_id, qty, area, catatan}], berlaku_sebelum}` ([rev 3.22] (decision 292) `satuan_jual_id` and `berlaku_sebelum` optional).
1. `_cek_pemanggil` (J: an inactive store, user or membership, a `konsultan`, or a member of the other store only is refused as for every action).
2. Readers: `baris` 1..1,500 (`BARIS_HITUNG_TERLALU_BANYAK {jumlah, batas}`; empty or not an array `MUATAN_TIDAK_VALID {kolom: 'baris'}`); per row `barang_id` uuid, `qty` text `^[0-9]{1,11}(\.[0-9]{1,3})?$` in the **item's base unit** (`"0"` = looked, found none), or [rev 3.22] (decision 292) in the selling unit named by the optional `satuan_jual_id` (a uuid; absent or null = the base unit), `area` non-blank text, `catatan` optional text, trimmed, at most 80 characters (blank = none; `CATATAN_HITUNG_PC_MAKS` in `packages/kontrak`); else `MUATAN_TIDAK_VALID {kolom: 'baris[i].…'}`. [rev 3.21 review] The envelope cap is `kirim_hitung`'s 393,216 bytes (4.2, decision 237): 1,500 rows with 80-character notes, a 40-character area and the longest quantity measure about 340,000 bytes (`opname-pc.test.ts`); notes of many-byte characters can still exceed it (`MUATAN_TERLALU_BESAR`).
3. Store lock. The count is of this store (`OPNAME_TIDAK_DITEMUKAN {stok_opname_id}`) and `dibuka` (`OPNAME_TIDAK_TERBUKA {stok_opname_id, status}`: closed for review, approved or cancelled). [rev 3.21 review] At most 100 PC calls per count, withdrawn ones included: the 101st is `TAUTAN_TERLALU_BANYAK {stok_opname_id, batas: 100}` (the code of the 30-link cap), so the owner's `TautanOpname` (200 rows, newest first) always lists every link and every PC call.
4. Per row, `kirim_hitung` step 3 in its order and with its `rincian {indeks, baris: [{indeks, kode, barang_id}]}`: `BARANG_TOKO_LAIN`; `SATUAN_TIDAK_VALID` when the row names no unit and the item has no selling unit named as its `satuan_dasar` (that unit, `isi` 1, is the row's `satuan_jual`), or [rev 3.22] (decision 292) when the named `satuan_jual_id` is not a unit of that item (active or not, as `kirim_hitung` checks it); the quantity checks apply to the quantity in the row's unit and to `qty × isi`, as in `kirim_hitung`; `BARIS_HITUNG_AREA_LAIN` (not one of the count's areas); `QTY_HARUS_BULAT`; `QTY_PECAHAN_TIDAK_VALID`; `QTY_TIDAK_VALID`. Any bad row refuses the whole call; nothing is saved.
4a. [rev 3.22] (decision 292) **Any caller may replace the count of any area, whoever counted it before** (another user's PC call, the owner's, a used phone link or a recount link); nothing is refused for that. Which send counts is the rule for an item counted twice below: a PC call ranks with recount links, and the newest of them counts. The own-count-only rule of the rev 3.21 review (a non-owner refused `TAUTAN_AREA_BENTROK` on an area counted by someone else) is withdrawn. Reason: the owner wants the cashier to be able to revise every area; the screen fills an area's sheet with the area's current count, whoever typed it (`HitungPc`, 8.2), so a revision of one item resends the area's other items and drops none.
5. [Builder decision] Each call is recorded as **one internal count link**, made and used in the call: a `tautan_hitung` row with `penghitung_uid = dibuat_oleh = ctx.uid` (2.3.41), `nama_penghitung` = the user's name (first 40 characters), `area` = the rows' areas in the count's order, `hitung_ulang false`, `ikat_ponsel false`, `kode_hash = hex sha256('pc:' || id)` (there is no code; no link can match it), `kedaluwarsa_pada = dipakai_pada = ctx.waktu`, no device hashes; then its `baris_hitung` rows (`satuan_jual` the base unit, `isi` 1, `qty_dasar = qty`; [rev 3.22] (decision 292) with a named unit, stored as `kirim_hitung` stores a row: that `satuan_jual`, its `satuan` and `isi`, `qty` in that unit, `qty_dasar = qty × isi`; `catatan` 2.3.42, `diketik_pada = diterima_pada = ctx.waktu`, `waktu_disesuaikan false`, `no_baris` the place in the list). PC calls are not among the 30 links of `buat_tautan_hitung` step 7. Answer `{tautan_hitung_id, stok_opname_id, area, jumlah_baris, diterima_pada}`: no stock, no cost, nothing of another counter.
6. [rev 3.22] (decision 292) **The count the call replaces** (optional; devices ask, the database decides). `berlaku_sebelum` = `{"<area>": "<tautan_hitung id>" | null, …}`: for each area of the call, the link whose rows were the area's effective count when the sheet was started (null = none). Absent: no check (phone links and older clients). Present: a JSON object (else `MUATAN_TIDAK_VALID {kolom: 'berlaku_sebelum'}`, `null` included), each value a uuid or null (else `{kolom: 'berlaku_sebelum.<key>'}`), and its keys exactly the call's areas, the rows' trimmed areas: an area of the call missing (the first in row order) or a key that is not an area of the call (the first by key) is `MUATAN_TIDAK_VALID {kolom: 'berlaku_sebelum.<area>'}` ([Builder decision] strict: an extra key is refused, not ignored); these readers run before the lock. After the store lock and the row checks (step 4), per area of the call in the count's order: the link whose rows count for the area now (`_baris_hitung_berlaku`, none = null) must be the one stated; the first area where it is not is refused `TAUTAN_AREA_BENTROK {area, nama_penghitung, tautan_hitung_id, dipakai_pada}` of that current link (all three null when the area has no count now, e.g. the stated link was withdrawn), and nothing is saved. Reason: the screen opens an area's sheet with its current count and a sheet may stay open for an hour; without this, a revision started before another user's send would silently replace it. Two calls stating the same link: the first to take the store lock saves, the other finds it and is refused. A refusal is not final (4.2): a resend with the same key is checked again.
- Reason: the rows are then ordinary count rows. `_baris_hitung_berlaku`, `VTinjauOpname`, `tutup_hitung_opname` and `setujui_opname` read them with no special case, and an approval of PC counts writes exactly the `hasil_opname`, movements and layers a link count with the same numbers and times writes (`opname-pc.test.ts`).
- **An item counted twice** follows the rule for links ("Effective count rows" below), where [rev 3.22] (decision 292) a PC call ranks in the same class as a recount link: (1) among the PC calls and recount links that sent rows for an area, the newest send counts; (2) any PC call or recount link beats a regular phone link, whenever that link sends; (3) among regular phone links only, the newest, as before. So a later PC call for an area replaces that area's earlier rows whoever sent them (anyone's PC call, a recount link, a regular phone link); a later recount link replaces a PC call's; a regular phone link never does; rows of one item in two areas, or twice in one area of one call, add up. Example: a recount link sends at 1, a PC call at 2, and a regular link made before both sends at 3: the PC call counts. Two users sending for the same area at once both save; the one with the later request time counts (`ctx.waktu`, the time of its request, read before the store lock, becomes `dipakai_pada`), even when it saved first. The screen therefore sends each area once, when that area is finished, with every item of the area (a resend replaces the area's rows); two people do not split one area between them. `diketik_pada` is the server's time of the call, so resending an area moves its comparison time to the resend.
- The owner withdraws a PC call like a link (`tarik_tautan_hitung`): its rows no longer count, and when it was the area's only count the area is free again, for a phone link or another counter. A regular link for an area a PC call has counted gets `TAUTAN_AREA_BENTROK` with the user's name (step 5 of `buat_tautan_hitung`); a recount link is allowed. [Builder note] A PC call into an area held only by an unused phone link is not refused (that link has no effective rows yet); [rev 3.22] (decision 292) when the phone sends later, its rows do not replace the call's (rule (2) above; a regular link made earlier must not undo a deliberate later count), and count only if the owner withdraws the call.
- A replay with the same key returns the stored answer (4.2); nothing is saved twice.
- Blind count: a counter reads the items (`HitungPc`, 8.2: what the phone list gives, never a stock, price or cost) and, [rev 3.22] (decision 292), every used link of the running count with its rows (counted quantities in base units, never a stock), so an area's sheet opens with its current count; the review (system stock and differences) and `TautanOpname` stay owner-only.

**Effective count rows** (`_baris_hitung_berlaku(p_opname)`, STABLE, no lock; used by the review screen and by the approval) [rev 3.1, review R-E9]:
- Only used links that are **not withdrawn** count.
- Per area: the rows of that area from the most recently used link (`dipakai_pada`) that **sent at least one row for that area**, recount links before regular ones; "a recount of an area comes on a new link and replaces that area's earlier rows" (proposal 5). [rev 3.22] (decision 292) A PC call (`kirim_hitung_pc`, `penghitung_uid` set) is in the recount class: the order is `(hitung_ulang OR penghitung_uid IS NOT NULL) DESC, dipakai_pada DESC, dibuat_pada DESC, id DESC`. This function is the only place the order lives (`VTinjauOpname` with `status_area`, `VRiwayatStokOpname` and `setujui_opname` read it). A recount link that sent no row for one of its areas replaces nothing there: that area keeps its earlier rows and is flagged `tidak_dihitung_ulang` in the review (a counter who looked and found nothing sends `"0"` rows, which do count).
- Per item: `qty_hitung = Σ qty_dasar` of its effective rows over all areas ("an item found in two areas is added up"); `waktu_acuan = max(diketik_pada)` of those rows (12.4 #9).
- **Sales between the area times** [rev 3.1, reviews R-E20/R-F11]: when an item's effective rows span a time window in which its stock moved (`_stok_pada(item, min diketik_pada) <> _stok_pada(item, max diketik_pada)`), the review flags it `terjual_di_antara` with the quantity, because no single comparison time is then right (a unit sold from the area counted first is counted once too often). The approval answer lists these items and the screen offers a recount link for them; the comparison itself stays at `max`.
- **Recorded after the count** [rev 3.10] (decision 242): a movement posted after an item's `waktu_acuan` for something that happened at or before it is already in the shelf figure and comes again in the stock: a reversal (`membalik_mutasi_id`) posted after `waktu_acuan` of a movement at or before it (a void, a correction, a purchase reversed or corrected), or a `pembelian` movement posted after `waktu_acuan` whose purchase `tanggal_terima` is on or before the WIB day of `waktu_acuan`. The review flags such an item `dicatat_setelah_hitung`, and the approval still goes through with the warning `PEMBALIKAN_SETELAH_HITUNG {barang: [{barang_id, kode}]}` (ascending `barang_id`), so the owner checks the difference (and adjusts with `sesuaikan_stok` or a recount when it is counted twice). Example: 20 on the shelf, a duplicate nota of 2 at 09:00, counted 20 at 10:00 (system 18, plus 2), the nota voided at 11:30 → stock 22: flagged.
- `_status_opname(p_opname) RETURNS text` (STABLE): the status of 2.3.40, used by `_cek_tautan`, the views and the actions.

**`tutup_hitung_opname`** — `{stok_opname_id, buka_lagi: false | true}`: `buka_lagi false` writes `ditutup` (status must be `dibuka`, else `OPNAME_TIDAK_TERBUKA`); `true` writes `dibuka_lagi` (status must be `ditutup`; [rev 3.10] (decision 238) a count that is still `dibuka` → `OPNAME_MASIH_TERBUKA {stok_opname_id, judul, status}`). Links work only while `dibuka`, and [rev 3.1, review R-F7] closing kills every unused link of the count for good (`_cek_tautan` step 3): reopening revives none, so an old QR code or WhatsApp link cannot count again once the owner has started reviewing; a doubtful area is recounted on a new link.

**`setujui_opname`** — `{stok_opname_id, tidak_dihitung: [{barang_id, pilihan: 'nol'}], catatan}`; [rev 3.10] also `area_kosong: [area]` (decision 247).
1. Caller P; readers. 2. Store lock; `_cek_masa_terbuka`. 3. The count exists; status `ditutup` (`OPNAME_BELUM_DITUTUP`; `OPNAME_SUDAH_SELESAI` when ended). [Builder decision] Approval needs counting closed first. Reason: no link can add rows while the owner reviews. [rev 3.10] (decision 239) `jenis 'awal'`: any `mutasi_stok` of this store now → `OPNAME_AWAL_ADA_STOK` (the check of `mulai_opname` step 4 again): an opening load made meanwhile, for example from the paper sheets, would otherwise be loaded twice.
4. Effective rows; none at all → `OPNAME_KOSONG`.
   - [rev 3.10] (decision 247) **Every area is counted or declared empty.** `area_kosong` (absent, null or `[]` = none) names the count's areas the owner declares empty at approval: a list as `mulai_opname`'s `area` (trimmed, 1..40 characters, none repeated, at most 50: `AREA_TIDAK_VALID {indeks}`; not an array: `MUATAN_TIDAK_VALID {kolom: 'area_kosong'}`); a name that is not an area of this count (another store's area included) → `AREA_TIDAK_VALID {indeks, area}`; an area that has **any** count row, effective or not (rows of a withdrawn or replaced link included) → `MUATAN_TIDAK_VALID {kolom: 'area_kosong', sebab: 'area_kosong_berisi', area}`: somebody counted goods there, so it is recounted on a new link, never declared empty (an area whose only rows are a withdrawn link's and that is not declared stays `OPNAME_AREA_BELUM_DIHITUNG`). Then any area of `stok_opname.area` with no effective row and not in `area_kosong` → `OPNAME_AREA_BELUM_DIHITUNG {area: [...]}` (in the count's order), before anything is written. Reason: an area listed and never counted would otherwise count its goods as missing (an item with 5 in Gudang and 3 in Toko, only Gudang counted, would be written down to 5). The list is part of the payload, so a resend with another list under the same key is `KUNCI_SUDAH_DIPAKAI` and a different list needs a new approval; it is in the answer (`area_kosong`) and the audit row. The phone page is unchanged: a counter who finds an area empty tells the owner, who declares it here; the review shows each area `dihitung` or `belum` (`VTinjauOpname.status_area`).
5. `jenis 'stok'`, per counted item, in ascending `barang_id`:
   - `qty_sistem := _stok_pada(barang, waktu_acuan)` = `Σ mutasi_stok.qty WHERE barang_id = … AND waktu <= waktu_acuan` ("the stock at the time it was counted", proposal 5); `selisih := qty_hitung − qty_sistem`.
   - The adjustment posted now is `selisih`. Sales between the count and the approval stay where they are, so the stock after approval = what is on the shelf now. [Checked 6 Dec, 3.7: counted 47 at 10:00 with system 50, 3 sold at 11:00, approved at 16:00 → movement −3 → stock 44 = 47 − 3.]
   - [rev 3.1, review R-E10: `hasil_opname` is append-only and the movements point to it, so its value must be known before the movements exist] **Value first:** `v_nilai := −_nilai_fifo_pratinjau(barang, |selisih|)` for `selisih < 0`; `v_nilai := bb(selisih·1000·coalesce(_biaya_terakhir(barang), 0), 1000)` for `selisih > 0`; 0 for no difference. The layers are already locked (4.3 step 4, taken for every counted item in ascending `barang_id` before this loop), so nothing can change them between the preview and the posting.
   - **Then** the `hasil_opname` row (`sumber 'dihitung'`, `nilai_selisih = v_nilai`).
   - **Then** the movements pointing to it: `selisih < 0`: `_ambil_stok_fifo(ctx, barang, |selisih|, 'opname', NULL, NULL, {hasil_opname_id})` at FIFO cost (an open movement if the layers run out); `selisih > 0`: `_masuk_lapisan(ctx, barang, selisih, coalesce(_biaya_terakhir(barang), 0), 'opname', {hasil_opname_id})` (found goods at the latest effective cost, 12.4 #10; warning `BIAYA_TIDAK_DIKETAHUI` when there is none), then `_selesaikan_stok_minus`.
   - **Assert** `Σ nilai` of the movements just made `= v_nilai`, else `ATURAN_DILANGGAR` (a bug: the preview and the posting disagree; the whole approval is rolled back).
6. `lengkap true`: every active or inactive item of the store with no effective row and `stok <> 0` now must be in `tidak_dihitung` with `pilihan 'nol'` → else `OPNAME_BELUM_LENGKAP {barang: [{barang_id, kode, nama, stok}]}`; the owner either reopens for a recount on a new link or answers `nol`. Each `nol`: `waktu_acuan = ctx.waktu`, `qty_hitung 0`, `selisih = −stok`, movements as in step 5, `sumber 'tidak_dihitung_nol'`. `lengkap false`: uncounted items are untouched, and `tidak_dihitung` must be empty.
7. `jenis 'awal'`: `hasil_opname` rows with `qty_sistem`, `selisih`, `nilai_selisih` NULL; **no movements** (proposal 3: approving an opening count writes none). Uncounted items in a full opening count: listed in the answer, left at zero (proposal 3 "listed for a recount or left at zero"); `tidak_dihitung` is not required.
8. `kejadian_opname 'disetujui'` (`opname_akhir = id`). Every unused, unwithdrawn link of the count is dead from now on (status). Audit `{jumlah_barang, jumlah_selisih, nilai_selisih}`.
9. Answer `{stok_opname: {id, status: 'disetujui'}, ringkasan: {barang_dihitung, barang_selisih, qty_plus, qty_minus}, hasil: [{barang_id, qty_hitung, qty_sistem, selisih}]}`; `nilai_*` only for `pemilik` (always, since the role is P).

- **Lock time** [rev 3.1, review R-E12; Open 12.3 #25]. The approval holds the store lock for its whole run, and every till of that store waits behind it with `lock_timeout` 5 s (then `SIBUK` and a resend). Budget: a 1,000-item approval within 3 s on the trial database; measured by `beban.mjs` (11.1) for 1,000 and 3,000 items and a 1,500-row `kirim_hitung` while 2 tills run `simpan_nota`. Until it is measured, the approval screen tells the owner to approve a full count after closing time (an opening count writes no movements and is quick). Fallback if the budget is missed: the approval runs in item batches of 300 under one count (`setujui_opname` with `bagian: {dari_barang_id, jumlah}`, each batch its own action and transaction; the `disetujui` event is written by the last batch, and links stay dead throughout because the count is `ditutup`).

**`batalkan_opname`** — `{stok_opname_id, alasan}`: status not ended; `alasan` required; `kejadian_opname 'dibatalkan'`. Rows stay as a record; nothing changes stock.

**Opening count through the opening-load Excel** (proposal 3; `jenis 'awal'`): after approval, the owner-only read `HasilHitungAwal` (8.2) lists per item `kode, nama, satuan_dasar, qty_hitung, waktu_acuan, penghitung`. `tools/muat-saldo-awal.mjs --dari-opname <stok_opname_id>` writes the same stock sheet the paper path uses, subtracts Toqoo sales of each item made after its `waktu_acuan`, takes the cost from the item file's Harga modal, and stops on any item with stock and no Harga modal (4.5 "Opening load") [rev 3.4; Harga Modal came from Toqoo's stock report before]. **Count-day sales** [rev 3.4; rev 3.4 review, decisions 153 and 154]: the tool's inputs are `--penjualan` (Toqoo's Laporan Penjualan covering every count day [rev 3.11]; decision 254) and `--stok-toqoo` (Toqoo's Laporan Stok Aktual, for the units only), the exports 11.2 step 4 lists. Laporan Penjualan (job 11; columns Tgl Input, Tgl Transaksi, No Invoice, Nama Penerima, Alamat Penerima, Nama Alias, Nama Pelanggan, Tipe Pelanggan, Nama SKU, Harga Jual, QTY, Gross Price, Total Diskon/SKU, Net Price, Grand Diskon/Inv, Total Biaya Tambahan/Inv, Total Price/Inv, Kode Retur/Inv, Nama Sales, Input By, Merchant, Cabang, Faktur Pajak) has **no SKU ID**, so a line is matched to an item by its Nama SKU, normalised (lower case, trimmed, inner runs of white space made one space) and compared with the normalised `barang_toqoo.nama_toqoo` of the store's items (decision 137). **Which lines** (decision 154): Tgl Transaksi carries the sale's date only, Tgl Input the date and time the line was typed into Toqoo. A line is subtracted when its Tgl Transaksi is the count day and its Tgl Input is after the item's `waktu_acuan`. Tgl Input is when the line was typed, not when the goods left the shelf, and lines are sometimes typed on a later day (measured on the owner's 2026 export: 246 lines of 52 of 6,506 invoices); a line whose Tgl Input date differs from its Tgl Transaksi date is **listed, not subtracted**, and the owner checks those items against the count by hand. **Units** (decision 153): the line's unit is the Satuan Laporan Stok Aktual gives that product (matched by the same normalised Nama SKU), compared trimmed and without case with the item's `satuan_jual` units, through a fixed map of Toqoo's short forms (kpg → keping, btg → batang, ktk and perktk → kotak, lbr → lembar, rol → roll, klg and klng → kaleng, mtr and m → meter); the matched unit's `isi` converts QTY to base units. [rev 3.11] (decision 153 amended) An item with **one** selling unit takes QTY in that unit, converted by its `isi` (QTY is base units only when that unit's `isi` is 1); when Laporan Stok Aktual names the product with one Satuan, that Satuan must match the unit (as written or through the map), else the line is listed like a several-unit line ("Satuan ... tidak cocok"); several Satuan values are listed; only a product missing from Laporan Stok Aktual, or listed there with a blank Satuan only (which counts as missing), takes QTY in the one unit without that check. A line of an item with several units whose Satuan matches none of them (or whose product is missing from Laporan Stok Aktual, or has a blank Satuan there) is **listed and not subtracted**, never taken as base units: subtracting 1 dus as 1 batang would load a wrong count without a trace. Measured on the 2026 export: 765 of 2,048 product units match no template unit as written, 61 after the map (bks, btl, bungkus, blik, botol, tabung, psg, for which the template has no unit). A name that matches no item, or items of more than one `barang`, is listed and not subtracted (the owner corrects that item's count by hand); a line of a nota with Kode Retur/Inv is listed, not subtracted. The same subtraction applies to the paper sheets, with each sheet's written time as `waktu_acuan`. [rev 3.11] (decision 253) The opening-load Excel's Hitung sheets carry an optional **Jam** column (the `LembarHitung` sheet's Jam, HH:MM or HH.MM, WIB); with `--penjualan` the tool needs `--tanggal-hitung YYYY-MM-DD` (the count day), a row's `waktu_acuan` is that day at its Jam, and a row with stock and no Jam, or a Jam it cannot read, stops the run with its Excel row; without `--penjualan` the column is optional and not read. An item counted at several times (several rows, or several effective count-link rows) takes its sales out only after the **latest** time, and lists the sales between the earliest and the latest time ("antara dua jam hitung"), never subtracting them: whether such a sale was counted depends on the shelf it came from. (decision 254) This holds across days: a sale after an item's latest time is taken out whichever count day it falls on, and no per-item same-day check applies. A line whose Tgl Input falls in the same second as an item's earliest or latest count time (a count with links; Toqoo's Tgl Input is to the second) or in the same minute as the Jam (paper) is listed ("sama detik/menit dengan jam hitung"), never taken as before or after. `HasilHitungAwal` gives one `waktu_acuan` per item (the latest); the earliest is read from the count's effective rows (`_baris_hitung_berlaku`, as `setujui_opname` reads them). The load then runs as in 11.2 (`muat_saldo_awal`, batch-number rule), and the reconciliation compares the load with the approved count. The approved count is kept: it is not loaded twice, and the batch's `catatan` names the `stok_opname_id`. [rev 3.11] (decision 250) The tool reads the count through its own owner connection with `HasilHitungAwal`'s filter and refuses, in Indonesian, a count that is unknown, of the other store, not of `jenis 'awal'`, or not approved; the batch's `berkas_sha256` is over the count's id only, so the one-file-once rule (decision 235) refuses the same count again whatever item or sales files come with it; the batch `catatan` is "Opname <stok_opname_id>". (decision 251; decision 254 replaces its day rule) The count days are every WIB day from the earliest count time of any counted item to the latest, inclusive (a day between, with no count of its own, is a count day too); a line whose Tgl Transaksi and Tgl Input both fall on no count day is ignored and only counted in the report; a count day that no line's Tgl Transaksi or Tgl Input names is printed as a warning, not a stop ("Tidak ada baris penjualan untuk <tanggal>: apakah ekspor mencakup hari itu?"), since the export may not cover it; otherwise instants alone decide, per item (decision 254); a line of an item that is not in the count is listed; a nota is a retur nota when any of its lines carries Kode Retur/Inv; a Satuan is compared as written first and through the short-form map second (so an item's own unit `rol` still matches `rol`); a Tgl Transaksi, a Tgl Input with its time, or a QTY the tool cannot read stops the run, as does a QTY × `isi` that is not exact to the thousandth (for every item, with one selling unit or several); an item sold to exactly 0 is not loaded and is listed.

**Threats** are in 7.6.

### 4.10 Pengeluaran: money-out kinds and Kategori biaya [rev 3]

Every rupiah that leaves a store is one `mutasi_uang` row with a kind and a place (2.3.22). Laporan pengeluaran (8.4) reads only these rows.

| `jenis` | Sign | Place | Written by | Notes |
|---|---|---|---|---|
| `pengembalian` | − | laci or rekening | `koreksi_nota`, `batalkan_nota`, `catat_kas_keluar` (`retur_toqoo`) | refunds |
| `biaya` | − | laci; rekening (P) | `catat_kas_keluar` | categorised later by the Phase 3 Biaya screen |
| `pembelian_tunai` | − | laci | `catat_kas_keluar` | counter cash for goods; attached to the purchase by `kaitkan_kas_pembelian` (4.6) |
| `bayar_supplier` | − (+ only on a reversed payment) | laci or rekening | `bayar_supplier`, `simpan_pembelian` / `simpan_pembagian_ongkir` (`bayar`), `batalkan_pembayaran_supplier` | "comes only from this screen" (proposal 5) |
| `prive` | − | laci; rekening (P) | `catat_kas_keluar` | owner's drawings |
| `komisi_dibayar` | − | laci; rekening (P) | `catat_kas_keluar` | posted in Phase 3 with the komisi sheet |
| `kas_keluar_lain` | − | laci; rekening (P) | `catat_kas_keluar` | with `utang_supplier_lama` for an old supplier bill listed in sheet Utang lama (4.8) |
| `setor_bank` | − laci / + rekening | both | `setor_bank` | a transfer between places, not an expense |
| reserved: `deposit` | | | Phase 2 | not accepted by `_cek_mutasi_uang` yet |

**`catat_kas_keluar` (changed, rev 3).** Payload adds `tempat: 'laci' | 'rekening'` (default `'laci'`) and `utang_supplier_lama: bool` (default false).
- `tempat 'rekening'`: only `pemilik` (`PERAN_TIDAK_BOLEH {kolom: 'tempat'}`), only for `biaya, prive, komisi_dibayar, kas_keluar_lain` (`JENIS_TIDAK_BOLEH_DI_REKENING`), no session; the approval limit `batas_kas_keluar_bebas` applies to the drawer only. [Builder decision] Reason: a bank-out entry is recorded by the account holder; the cashiers do not see the bank account (12.4 #12).
- `utang_supplier_lama true`: only with `jenis 'kas_keluar_lain'` (`MUATAN_TIDAK_VALID {kolom}`), `catatan` must name the supplier and its invoice number (required, ≥ 5 characters).
- `jenis 'bayar_supplier'` is not accepted here (`JENIS_KAS_TIDAK_BOLEH`): it comes only from Pembayaran supplier.

**Kategori biaya** (designed now; the screen is the Phase 3 Biaya screen, about Mon 22 Feb):
- **`simpan_kategori_biaya`** — `{kategori: {id | null, nama, urutan, aktif}}` on `p_toko` (P). `nama_kunci` unique per store (`KATEGORI_SUDAH_ADA`). Switched off, never deleted.
- **`tandai_kategori_biaya`** — `{mutasi_uang_id, kategori_biaya_id | null}` (P): the money row exists in this store with `jenis IN ('biaya', 'kas_keluar_lain')` (`MUTASI_BUKAN_BIAYA`), the category is of this store and active (`KATEGORI_TIDAK_DITEMUKAN`); inserts one `kategori_mutasi_uang` row. The newest row is the category; `null` removes it. The money row itself never changes, and nothing is typed twice (proposal 5).

---

## 5. `simpan_nota` in full

### 5.1 Payload (versi 1)

```json
{
  "versi": 1,
  "jenis_nota": "eceran",
  "pelanggan_id": null,
  "tingkat_harga": null,
  "persetujuan_tingkat_id": null,
  "baris": [
    { "barang_id": "0b6c…", "satuan_jual_id": "51e2…", "qty": "2", "harga_manual": null }
  ],
  "diskon_nota": null,
  "ongkir": 0,
  "persetujuan_ongkir_id": null,
  "pembayaran": [ { "metode": "tunai", "jumlah": 300000, "uang_diterima": 500000, "referensi": null } ],
  "persetujuan_tempo_id": null,
  "komisi": null,
  "total_tampil": 300000,
  "minta_cetak": false,
  "salinan": null,
  "perangkat": "PC kasir",
  "catatan": null
}
```

| Field | Type / rule |
|---|---|
| `jenis_nota` | `'eceran'\|'faktur_pajak'`, required |
| `pelanggan_id` | uuid or null. Null means Umum (`00000000-0000-0000-0000-000000000001`) |
| `tingkat_harga` | `'standar'\|'tukang'\|'langganan'` or null. Null means the customer's own tier in this store |
| `persetujuan_tingkat_id` | uuid or null (approval for a cheaper tier) |
| `baris` | array, 1..150 entries [Builder decision: 150 is a technical guard; the trial needs 60] |
| `baris[].barang_id`, `baris[].satuan_jual_id` | uuid, required |
| `baris[].qty` | string `^[0-9]{1,11}(\.[0-9]{1,3})?$`, > 0 |
| `baris[].harga_manual` | null or `{ "harga": <int 0..9e12>, "persetujuan_id": <uuid or null> }` |
| `diskon_nota` | null or `{ "jumlah": <int ≥ 0>, "persetujuan_id": <uuid or null> }` |
| `ongkir` | int 0..100,000,000; missing means 0 |
| `persetujuan_ongkir_id` | uuid or null (approval for a delivery fee above `toko.batas_ongkir_bebas`) |
| `pembayaran` | array, 1..3 entries; `{ "metode": 'tunai'\|'transfer'\|'tempo', "jumlah": int > 0, "uang_diterima": int or null (tunai only), "referensi": string ≤ 100 or null (transfer only) }` |
| `persetujuan_tempo_id` | uuid or null (approval `tempo_lewat`: tempo above the limit, to an overdue customer, or for a registered customer without usable tempo terms) |
| `komisi` | null or `{ "penerima_id": uuid, "jumlah": int > 0 }` |
| `total_tampil` | int, required: the total the screen showed |
| `minta_cetak` | bool (default false). True puts the nota on the PC's print list; phones and tablets send true, and the PC prints directly |
| `salinan` | int 1..5 or null (null = `toko.salinan_cetak`) |
| `perangkat` | string ≤ 40 or null (a label for the print list) |
| `catatan` | string ≤ 200 or null |

The device never sends: a price (except a manual price; [rev 3.16] no approval needed, decision 286), a total other than `total_tampil`, tax, cost, a number, a date or a time.

### 5.2 Structure

- `_aksi_simpan_nota(ctx, m)` = step 1, step 2, `_kunci_toko(toko)`, then `_simpan_satu_nota(ctx, toko, m, '{}')`; [rev 3.31] then `_cek_kembaran_jual(ctx, nota_id)`.
- [rev 3.31] (decision 303) `_cek_kembaran_jual(ctx, p_nota, p_lama uuid DEFAULT NULL)`: the old-stock rule, run on a nota already written, after every nota of the request has taken its stock (`simpan_nota` and `koreksi_nota` after their one nota, `simpan_keranjang` after both parts, `simpan_nota_kertas` too, where it returns at once). For each distinct item Y on the nota's lines that an item X names (`X.kembaran_id = Y`), with `sisa` = X's stock now (Σ `mutasi_stok.qty`, as `VKatalog.stok_dasar`), the request is refused `KEMBARAN_MASIH_ADA` when all hold: (1) `sisa > 0`, and `sisa >= 1` when X does not sell fractions ([rev 3.33] (decision 305): when X does not sell fractions, `sisa >=` the smallest `isi` of X's active selling units, and never when X has no active selling unit; for an X that sells fractions `sisa > 0` stays); (2) X is sellable: `X.aktif`, X's store `aktif`, and the nota's `tanggal >= ` X's store's `mulai_jual`; (3) the nota is not `asal 'kertas'`; (4) for a Koreksi replacement (`p_lama` = the old nota), the replacement sells more of Y in base units, summed over its lines, than the old nota did. `rincian {baris: [{barang_id, kode}]}` names Y (ascending `barang_id`); ~~`kembaran_id` (X) and `sisa` (text, 3 decimals) are added to an entry only when the caller is an active member of X's store (`_peran_di`)~~ [rev 3.33] (decision 305) the same for every caller: X's id and stock are never sent. X's store is not locked: the stock is read once, as committed; a concurrent change in X's store only decides which request counts as first (the comment in `0400_aksi_nota.sql`). The refusal undoes the whole request and is logged like any other (4.2); only an ok answer is final, so a resend runs again.
- `_simpan_satu_nota(ctx jsonb, p_toko uuid, m jsonb, p_opsi jsonb) RETURNS jsonb` holds steps 4–23. `p_opsi` is set only by other routine bodies, never from a payload:
  - `keranjang_id` (uuid): `simpan_keranjang`, which calls it once per store after taking both store locks in `toko_id` order;
  - `asal` (`'kasir'` default, `'pengganti'`, `'kertas'`), `nomor` (fixed number for `pengganti` and `kertas`; step 16 is then skipped), `mengganti_nota_id`;
  - `tanggal_usaha` (date; default `ctx.tanggal`): the business date of the nota. `simpan_nota_kertas` sets it to `tanggal_kertas`; `waktu_harga` (timestamptz; default `ctx.waktu`) likewise;
  - `pembayaran_tetap` (array): the payment rows `koreksi_nota` computed (4.5); step 13 then checks these instead of `m.pembayaran`, and `m.pembayaran` must be absent.

### 5.3 Steps (fixed order; the lock order of 4.3 follows from it)

1. **Caller:** `_cek_pemanggil(ctx)`. Roles J.
2. **Payload:** `_m_versi(m, 1)`, then every field of 5.1 through the `_m_*` readers. Labels look like `baris[3].qty`. No table is read yet.
3. **Store lock:** `_kunci_toko(toko)`.
4. **Store and tax:**
   - load `toko`;
   - `v_tanggal := coalesce(p_opsi.tanggal_usaha, ctx.tanggal)`. Every later step that says "the nota date" uses `v_tanggal`;
   - `v_tanggal < toko.mulai_jual` → `BELUM_MULAI_JUAL {mulai_jual}`;
   - `v_pajak := _pengaturan_pajak_berlaku(toko, v_tanggal)`; NULL → `PENGATURAN_PAJAK_TIDAK_ADA`;
   - `harga_termasuk_ppn = false` → `PENGATURAN_PAJAK_TIDAK_DIDUKUNG`.
5. **Customer:**
   - load `pelanggan` (`PELANGGAN_TIDAK_DITEMUKAN`, `PELANGGAN_NONAKTIF`);
   - load `syarat_pelanggan_toko (pelanggan, toko)`, which may be absent;
   - `tingkat_sendiri := coalesce(syarat.tingkat_harga, 'standar')`;
   - `tingkat := coalesce(m.tingkat_harga, tingkat_sendiri)`.
6. **Faktur pajak identity** (only when `jenis_nota = 'faktur_pajak'`):
   - `NOT v_pajak.pkp` → `FAKTUR_TOKO_NON_PKP`;
   - the customer is Umum → `FAKTUR_PERLU_PELANGGAN`;
   - not (`jenis_identitas IN ('npwp','nik')` and `nomor_identitas ~ '^[0-9]{16}$'`) → `FAKTUR_IDENTITAS_KURANG`;
   - `alamat` blank → `FAKTUR_ALAMAT_KURANG`.
7. **Approval references (Phase 1 now):** if any of `persetujuan_tingkat_id`, `baris[].harga_manual.persetujuan_id`, `diskon_nota.persetujuan_id`, `persetujuan_ongkir_id` or `persetujuan_tempo_id` is not null → `PERSETUJUAN_BELUM_DIDUKUNG {kolom}`. From the approval build (by Sun 20 Dec) this step calls `_pakai_persetujuan` for each reference instead, after step 13.
8. **Lines**, in cart order (`i` = 1..n):
   - `barang` exists → else `BARANG_TIDAK_DITEMUKAN {baris: i}`;
   - `barang.toko_id = toko` → else `BARANG_TOKO_LAIN {baris: i, kode, toko_pemilik}` (never re-routed to another store);
   - `aktif` → else `BARANG_NONAKTIF`;
   - `satuan_jual` exists, belongs to the barang and is active → else `SATUAN_TIDAK_VALID {baris: i}`;
   - the quantity rule of 2.1 rule 7 [rev 3.4: per item]: `NOT barang.qty_pecahan_boleh` and (`qty <> trunc(qty)` or `qty * isi <> trunc(qty * isi)`) → `QTY_HARUS_BULAT {baris: i}` [rev 3.4 review, decision 151: the base quantity is whole too]; `qty * 10 <> trunc(qty * 10)` → `QTY_PECAHAN_TIDAK_VALID {baris: i}` (a meter item sells 0,5 or 2,7 m, never 2,25);
   - `qty_dasar := qty * isi`; it must equal `round(qty_dasar, 3)` and be ≤ 99,999,999,999.999 → else `QTY_TIDAK_VALID`;
   - `harga_manual` not null → `HARGA_MANUAL_PERLU_PERSETUJUAN {baris: i}` (manual price always needs approval, 9B). [rev 3.16] Removed (decision 286): a line with `harga_manual` is accepted without `persetujuan_id` (price = the typed price, `sumber_harga` 'manual', `tingkat_dipakai` NULL); a line that still carries a `persetujuan_id` is checked and used as before; the code is no longer raised;
   - `v_harga_i := _harga_berlaku(satuan_jual, tingkat, coalesce(p_opsi.waktu_harga, ctx.waktu))` (`HARGA_TIDAK_ADA`). The time bound keeps a replay on the practice copy on the prices of its own day (11.3). `pakai_standar` adds the warning `HARGA_STANDAR_DIPAKAI {baris: i}`.
9. **Cheaper tier:** if `tingkat <> tingkat_sendiri`, then for each line, if `v_harga_i.harga < _harga_berlaku(satuan_jual, tingkat_sendiri, <same time>).harga` → `TINGKAT_PERLU_PERSETUJUAN {baris: i, harga_tingkat, harga_sendiri}`. [Builder decision] "Cheaper than the customer's own tier" is judged per line on the effective prices. Reason: tiers are not ordered for every item, and a missing tier falls back to Standar.
10. **Discount and fee:**
    - `diskon := coalesce(diskon_nota.jumlah, 0)`. [rev 3.4, owner-pending, decision 144] A discount is free when `diskon <= toko.batas_diskon_bebas` **or** `diskon * 100 <= toko.batas_diskon_bebas_persen * subtotal`, where `subtotal` = Σ `bb(qty_milli · harga_satuan, 1000)` over the goods lines (the delivery fee not included; exact integers, the same `bruto` values `hitung_nota` computes in step 11). Otherwise → `DISKON_PERLU_PERSETUJUAN {batas, batas_persen, subtotal}`. With the defaults (Rp 0 and 10 %) a discount up to 10 % of the goods needs no approval; above it, it does.
    - `ongkir` outside 0..100,000,000 → `ONGKIR_TIDAK_VALID`. `ongkir > toko.batas_ongkir_bebas` without `persetujuan_ongkir_id` → `ONGKIR_PERLU_PERSETUJUAN {batas}` (proposal 3: every typed money figure is limited or approved; default limit Rp 500,000, owner to confirm, 12.3). [rev 3.4] A fee filled by the one-tap button (`toko.ongkir_cepat`, 2.3.1) arrives as an ordinary `ongkir`; the database does not know or record the button.
11. **Compute:** `v_h := hitung_nota({pajak: v_pajak subset, jenis_nota, baris: [{qty, harga_satuan: v_harga_i.harga}], diskon, ongkir})`. Its own codes (`DISKON_TIDAK_VALID`, `TOTAL_TIDAK_VALID`, …) are refusals.
12. **"Harga berubah, muat ulang":** `total_tampil <> v_h.total` → `HARGA_BERUBAH`. The `pesan` is exactly `Harga berubah, muat ulang`; the rincian is `{total_tampil, total, baris: [{no_baris, harga_satuan}]}`. The device reloads, shows the new total, and the cashier resends with the **same key**.
13. **Payments** (the entries are `p_opsi.pembayaran_tetap` when set, else `m.pembayaran`):
    - `count > 1 AND NOT toko.bayar_campur_boleh` → `BAYAR_CAMPUR_BELUM` (Phase 1: one method per nota, owner's answer 9A-5; the workaround is Tempo with a later payment for a registered customer, or two notas for a walk-in). [rev 3.17] (decision 287) With `toko.bayar_campur_boleh` true, `count > 1` is accepted only as exactly one `tunai` row plus one `transfer` row; any other combination → `BAYAR_CAMPUR_BELUM {sebab: 'kombinasi'}`. `simpan_toko` takes the flag true or false (pemilik).
    - metode `transfer` with `NOT toko.transfer_aktif`, or `tempo` with `NOT toko.tempo_aktif` → `METODE_TIDAK_AKTIF {metode}`.
    - `Σ jumlah <> v_h.total` → `BAYAR_TIDAK_SAMA_TOTAL {total, dibayar}`.
    - **tunai:** `uang_diterima := coalesce(uang_diterima, jumlah)`; `< jumlah` → `UANG_KURANG`; `kembalian := uang_diterima − jumlah`.
      - The session is `sesi_kas WHERE toko_terbuka = toko`. None → `SESI_KAS_BELUM_DIBUKA`.
      - `sesi.tanggal < ctx.tanggal` → `SESI_KAS_HARI_LALU {tanggal}`. [Builder decision] Cash must go into a session opened that day. Reason: each day's cash belongs to that day's closing (rule 6, proposal 7 item 3). [rev 3.38] Opening today's drawer closes the stale one automatically, not counted (4.4 step 4a, decision 310).
      - Transfer and tempo need no session.
    - **transfer:** `uang_diterima` must be null.
    - **tempo:**
      - the customer is Umum → `TEMPO_PERLU_PELANGGAN`;
      - `(limit, hari)` := the usable syarat (2.3.12), or `(0, 0)` when there is none;
      - `(saldo, lewat) := _saldo_tempo(toko, pelanggan, ctx.tanggal, p_opsi.mengganti_nota_id)` (overdue is always judged as of today); [rev 3.6] `lewat` is taken without `p_kecuali`: the replaced nota is left out of the limit sum only, so a Koreksi that keeps tempo on an overdue debt needs a `tempo_lewat` approval like any tempo sale to that customer (decision 179);
      - without `persetujuan_tempo_id`: no usable syarat → `TEMPO_TIDAK_DIIZINKAN`; `lewat > 0` → `TEMPO_JATUH_TEMPO {saldo_lewat}`; `saldo + jumlah > limit` → `TEMPO_LEWAT_LIMIT {limit, saldo, jumlah}`. Each of the three is overridable by one `tempo_lewat` approval for this nota (proposal 5 row "Tempo above the limit, or to an overdue customer"; 2.3.12 for the no-terms case);
      - for every other store where the customer has `lewat > 0`, add the warning `TEMPO_JATUH_TEMPO_TOKO_LAIN {toko_id, saldo_lewat}`. It is a warning only (9B); [rev 3.29, decision 301] `rincian` carries `{toko_id, saldo_lewat}` only when the caller is an active member of that other store (`_peran_di` not NULL); any other caller gets the warning with `rincian = {}`.
      - `jatuh_tempo := v_tanggal + hari` (same day when there are no terms).
14. **Commission:** if `komisi` is not null:
    - the recipient exists, is active, is not Umum and has `terima_komisi` → else `KOMISI_PENERIMA_TIDAK_VALID`;
    - `1 <= jumlah <= v_h.total` → else `KOMISI_TIDAK_VALID`.

    [Builder decision] The upper bound is the nota total. Reason: the sources set no other limit for a typed commission. It is recorded on the nota and not posted (store 2 likewise).
15. **Stock in `blokir` mode** (`toko.stok_minus = 'blokir'`): for each item, the sum of `qty_dasar` over its lines must be `<= Σ lapisan_stok.qty_sisa` → else `STOK_TIDAK_CUKUP {baris: [{barang_id, kode, butuh, ada}]}`. In `peringatan` mode there is no check; step 19 records open movements.
16. **Number:** `_nomor_nota_berikut(toko, ctx.tanggal, toko.awalan_nota, ctx.waktu)` gives `{nomor, nomor_urut}`, unless `p_opsi.nomor` is set (`pengganti`, `kertas`: `nomor_urut` NULL, no counter). Nothing before this step wrote anything.
17. **Nota row:** `INSERT INTO nota` with:
    - `id = gen_random_uuid()`, `asal = coalesce(p_opsi.asal, 'kasir')`, `tanggal = v_tanggal`, `waktu = ctx.waktu`, `tanggal_dimasukkan` (kertas only) `= ctx.tanggal`, `kasir_uid = ctx.uid`, `kasir_nama` = the caller's `pengguna.nama`;
    - `sesi_kas_id` (tunai only);
    - the amounts from `v_h`;
    - `kode_transaksi = v_pajak.kode_transaksi_default`;
    - `pengaturan_pajak_id`, `pkp`, `aturan_pembulatan`, `tarif_ppn_bp`;
    - the store snapshot (`toko_nama_nota, toko_alamat, toko_npwp, toko_telepon, toko_rekening_bank`);
    - the buyer snapshot from `pelanggan` (`pembeli_nama, pembeli_alamat, pembeli_orang_badan, pembeli_jenis_identitas, pembeli_nomor_identitas`). For Umum: `'Umum'`, NULL, `'orang_pribadi'`, NULL, NULL;
    - `komisi_*`, `jatuh_tempo`;
    - `mengganti_nota_id = p_opsi.mengganti_nota_id`, `nomor_kertas` (kertas only);
    - `kunci_perangkat = ctx.kunci`, `permintaan_aksi_id = ctx.permintaan_id`, `keranjang_id = p_opsi.keranjang_id`.
18. **Line rows:** `INSERT INTO baris_nota`, one per `v_h.baris`, with the snapshots (`kode_barang, nama_barang, satuan, isi, kode_barang_djp, kode_satuan_djp`), `sumber_harga` (`'tingkat'` or `'standar_pengganti'`, and `'ongkir'` for the fee line) and `tingkat_dipakai`.
19. **Stock:** for the goods lines, ordered by `(barang_id, no_baris)`: `_ambil_stok_fifo(ctx, barang_id, qty_dasar, 'penjualan', nota_id, baris_id)`. Collect its warnings (`STOK_MINUS`, `BIAYA_TIDAK_DIKETAHUI`).
20. **Payments and money:**
    - one `pembayaran` row per entry: `jenis 'pada_nota'` (or `'pindahan'` for a Koreksi carry, 4.5), `tanggal = ctx.tanggal` (the day the money moved), `waktu`, `kasir_uid`, `kasir_nama`, `sesi_kas_id` for tunai, `uang_diterima` and `kembalian` for tunai, `referensi` for transfer;
    - then `mutasi_uang`:
      - tunai → `(tempat 'laci', sesi_kas_id, jenis 'penjualan', +jumlah, nota_id, pembayaran_id)`;
      - transfer → `(tempat 'rekening', NULL, 'penjualan', +jumlah, …)`;
      - tempo → no money row (the receivable is the `pembayaran` tempo row).
21. **Print list:** if `minta_cetak`: `INSERT INTO antrian_cetak` (`jenis_dokumen 'nota'`, `salinan = coalesce(m.salinan, toko.salinan_cetak)`, `cetak_ulang false`, `status 'menunggu'`, `diminta_oleh`, `diminta_pada`, `perangkat`).
22. **Audit:** `_audit(ctx, p_toko, 'nota', nota_id, NULL, {nomor, tanggal, total, ppn, pelanggan_id, metode, jumlah_baris})`.
23. **Answer:** `{data: {nota: _nota_json(nota_id), antrian_cetak_id}, peringatan}` (5.4).

### 5.4 Answer `data`

```json
{
  "nota": {
    "id": "…", "nomor": "INV-270103-001", "tanggal": "2027-01-03", "waktu": "2027-01-03T01:12:09.120Z",
    "toko_id": "…", "asal": "kasir", "jenis_nota": "eceran", "kode_transaksi": "04",
    "nomor_kertas": null, "tanggal_dimasukkan": null, "mengganti_nota_id": null,
    "kasir_uid": "…", "kasir_nama": "…",
    "toko": { "nama_nota": "…", "alamat": "…", "npwp": "…", "telepon": "…", "rekening_bank": "…", "pkp": true, "merek": null, "pesan_nota": null },
    "pelanggan_id": "00000000-0000-0000-0000-000000000001",
    "pembeli": { "nama": "Umum", "alamat": null, "jenis_identitas": null, "nomor_identitas": null },
    "tingkat_harga": "standar",
    "subtotal": 300000, "diskon": 0, "ongkir": 0, "total": 300000,
    "harga_jual": 270270, "dpp_nilai_lain": 247748, "ppn": 29730, "pembulatan": 0,
    "jatuh_tempo": null,
    "pembayaran": [ { "id": "…", "jenis": "pada_nota", "metode": "tunai", "jumlah": 300000, "uang_diterima": 500000, "kembalian": 200000, "referensi": null, "nota_asal_id": null } ],
    "komisi": null,
    "baris": [ { "no_baris": 1, "jenis_baris": "barang", "barang_id": "…", "satuan_jual_id": "…",
                 "kode_barang": "HPL-001", "nama_barang": "…", "satuan": "lembar", "isi": "1.000",
                 "qty": "2.000", "harga_satuan": 150000, "sumber_harga": "tingkat", "tingkat_dipakai": "standar",
                 "bruto": 300000, "diskon_bagian": 0, "jumlah": 300000,
                 "harga_jual": 270270, "dpp_nilai_lain": 247748, "ppn": 29730, "pembulatan": 0 } ]
  },
  "antrian_cetak_id": null
}
```
- The object is built by one SQL function, `_nota_json(p_nota uuid) RETURNS jsonb`, from the snapshot columns only (2.3.14). Instants go through `_iso` (4.3). `pembayaran` lists the rows saved with the nota (`pada_nota` and `pindahan`); later payments and refunds are not on the nota.
- The printed nota is laid out from this object alone, through `notaUntukCetak` (1.6). A reprint reads the same rows back through `NotaById` (8.2) and `notaDariBaca`. [rev 3.6] The delivery fee is printed once, as `Ongkos kirim` in the summary under `Subtotal`; the `ongkir` line of `baris` is not repeated among the items, so the printed item lines add up to the printed Subtotal (decision 180).
- Test (`cetak_ulang.test.ts`, 10.4): for fixtures 1–3 and a Koreksi replacement, `notaDariBaca(NotaById(id))` deep-equals `data.nota` of the saving answer, so a reprint is the same nota.

---

## 6. Refusals and errors

### 6.1 Three outcomes

| Outcome | Where | Device sees | Logged |
|---|---|---|---|
| **ok** | body finished | `jawaban.ok = true`, data, warnings | `permintaan_aksi` (hasil `ok`), `log_audit` |
| **refusal** (business rule) | `_tolak` inside the body → caught by the inner block | `jawaban.ok = false`, `kode`, Indonesian `pesan`, `rincian`, `ref_galat`; HTTP 200, no GraphQL error | `daftar_galat` (jenis `penolakan`) + `permintaan_aksi` (hasil `ditolak`) |
| **unexpected error** inside the body | any other SQLSTATE except class 40 → caught | `jawaban.ok = false`, `kode` from `_kode_dari_sqlstate` (`GALAT_SISTEM`, `BENTROK_DATA`, …), generic `pesan`, `ref_galat` | `daftar_galat` (jenis `galat`, with sqlstate, message, detail and context in `rincian`) + `permintaan_aksi` (hasil `galat`) |
| **request failure** | class 40 (deadlock, serialization, including the REPEATABLE READ case of 4.2) re-raised; a statement timeout (57014, not catchable); or a failure outside the inner block | GraphQL error (route A/B) or `HttpsError` (route C) | nothing in the database; the whole request rolled back. Route C logs `{code}` in Cloud Logging |

- Refusals are always **returned as data**. A RAISE reaching SQL Connect shows the client only `"raise exception"` FAILED_PRECONDITION; the text is in `debugDetails`, which production may hide [Spike: Q3 A5].
- `_tolak` (SQLSTATE `PT400`) is raised only inside action bodies and helpers called by them. Row-rule triggers raise `PT422`, which inside an action becomes `ATURAN_DILANGGAR`, a bug signal.
- The inner block is a subtransaction. Everything the body wrote is undone: the counter, the layers, the rows. The outer level then writes `daftar_galat` and, for routes A, C and T, the `permintaan_aksi` row. Both commit with the request [Spike: Q7].

### 6.2 Interaction with the routes and with `@transaction`

- **Route A:**
  - `AksiLangsung` has **exactly one** native field (7.1). A refusal or caught error commits normally, with the answer in `data.hasil.jawaban`.
  - Only a request failure produces a GraphQL error. There is then nothing to undo, and nothing was logged.
- **Route B:**
  - `AjukanAksi` is one generated insert plus its read-back, under `@transaction`. The emulator runs them as `BEGIN; insert; select; COMMIT` [Spike: Q4].
  - A refusal is written on the slip row, which commits, and the read-back returns it.
  - A request failure (class 40, or a trigger error outside `_proses_aksi`) rolls back the slip, the nota and the log together.
- **Route C:** the function runs `BEGIN ISOLATION LEVEL READ COMMITTED; SELECT jalankan_aksi(…); COMMIT`. The jalur `'C'` comes from the login's membership in `pos_peran_fungsi` (4.1), not from a setting. A failure gives ROLLBACK, then `HttpsError('unavailable' | 'internal', 'GALAT_SISTEM')`.
- **`@transaction` rules** for action operations:
  1. One action per operation.
  2. No `@check` step. It runs after the routine and would roll back the routine and its error log [Spike: Q3 A13]. The membership check is inside the routine.
  3. No further write step after the routine.
  4. Never two native fields that both write.

### 6.3 Device rules (`packages/kontrak` `kirimAksi`, used by web/)

1. Make the key with `crypto.randomUUID()` when a cart (or a cash entry, a payment, …) starts. Keep it until an `ok` answer.
2. On a transport error, a GraphQL error or an `HttpsError` (outcome unknown, including a 40001 under REPEATABLE READ, 4.2), resend the **same** key and payload after 1 s, 2 s and 4 s, each plus a random 0–500 ms so two tills that collided do not collide again. Then stop and show `Periksa nota ini`, which calls `JawabanAksi` and `NotaByKunci`.
3. On `ok: false`, show `kode` and `pesan` and keep the cart and the key. After `HARGA_BERUBAH`, reload the catalogue and show the new total; the cashier resends.
4. On `ulangan: true`, treat it exactly as `ok` (it is the original answer).
5. On `@auth` 401/403, show `Masuk ulang`. The SDK reports these with the same class as a network failure [Spike: error shapes], so check the HTTP status first.

### 6.4 The error list

- `daftar_galat` is read by `DaftarGalat($toko, $dari, $sampai)` (pemilik only, 8.2).
- The cashier reads out `kode`, and the owner can send the list.
- `ref_galat` in every refusal links the screen to the row.

---

## 7. The three routes (concrete artifacts)

### 7.1 Route A — direct call through native SQL (Preview)

`dataconnect/connector/aksi.gql`:
```graphql
mutation AksiLangsung($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!)
  @auth(expr: "has(auth.token.pos_anggota) && auth.token.pos_anggota == true") @transaction {
  hasil: _executeReturningFirst(
    sql: "SELECT jalankan_aksi($1::text, $2::text, $3::uuid, $4::uuid, $5::jsonb) AS jawaban"
    params: [$aksi, { _expr: "auth.uid" }, $toko, $kunci, $muatan]
  )
}

# The DML form (spike A3 shape): the same request slip as route B, written by native SQL.
mutation AksiLangsungDml($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!)
  @auth(expr: "has(auth.token.pos_anggota) && auth.token.pos_anggota == true") @transaction {
  hasil: _executeReturningFirst(
    sql: "INSERT INTO permintaan_aksi (id, kunci, toko_id, aksi, muatan, uid_pemanggil, jalur, dibuat_pada) VALUES (gen_random_uuid(), $3::uuid, $2::uuid, $1::text, $4::jsonb, $5::text, 'B', now()) RETURNING jawaban"
    params: [$aksi, $toko, $kunci, $muatan, { _expr: "auth.uid" }]
  )
}
```
- The uid is `{_expr: "auth.uid"}`; there is no uid variable.
- The payload is `Any`, bound as `::jsonb` [Spike: Q3 A2, 60 lines].
- The answer is `data.hasil.jawaban` in both forms.
- **Which form.** `_executeReturningFirst` takes `SQL_Mutation`, which the 3.4.29 prelude documents as DML only, while the emulator and the offline build accepted the `SELECT` form without warning [Spike: Q3; Checked 6 Dec]. `AksiLangsung` (SELECT) stays the primary route A form because it was proven end to end, including idempotent replay (A1). `AksiLangsungDml` is the spike's A3 shape (`INSERT … RETURNING`) aimed at the slip table: the route B trigger processes it, so it is labelled jalur `'B'` and returns the same envelope. The trial deploys both and records any deploy warning or refusal [Open 12.3 #2]; if production refuses or warns on the SELECT form, `kirimAksi` switches to the DML form with no database change.
- **`@auth` on every client operation** (actions and reads) is the claim expression above, never `level: USER`. The custom claim `pos_anggota: true` is set by the owner's user tool (`tools/pengguna.mjs`, Admin SDK) on the accounts it creates; account creation by users is disabled in Firebase Authentication (Identity Platform "allow users to sign up" off). A stranger's self-made account therefore cannot reach any operation, and so cannot add rows to the append-only `permintaan_aksi` and `daftar_galat` (E7). Membership and role are still checked inside the routine and by each read's `@check`. Exactly one of `level` and `expr` may be given [Checked 6 Dec, SQL Connect directive reference]. App Check enforcement is a trial item, not a Phase 1 requirement [Open 12.3 #9].
- **First password and Lupa sandi** [rev 3.5] (decision 174). `tools/pengguna.mjs buat --email <e> --nama <n>` creates the Auth account with the claim and prints its uid; the password is never a command-line argument (shell history, the process list, CI logs). By default it is random and never printed; only where a known first password is needed (the emulator, a rehearsal) it is read from the environment variable `POS_SANDI`, never echoed. The documented way a new user gets a first password is therefore **Lupa sandi** on the sign-in screen: it sends Firebase's password-reset e-mail (`sendPasswordResetEmail`) to the address typed, and the user sets the password from that e-mail. The answer is the same whether or not the address has an account. The screen is built with the cashier core (0.1); until then accounts on the emulator and the practice copy use `POS_SANDI`. The tool touches Authentication only: the `pengguna` row and the memberships are written by `simpan_pengguna` and `ubah_keanggotaan` with the printed uid.

### 7.2 Route B — request slip (GA features only)

`aksi.gql`:
```graphql
mutation AjukanAksi($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!)
  @auth(expr: "has(auth.token.pos_anggota) && auth.token.pos_anggota == true") @transaction {
  permintaanAksi_insert(data: {
    aksi: $aksi, tokoId: $toko, kunci: $kunci, muatan: $muatan,
    uidPemanggil_expr: "auth.uid", jalur: "B"
  })
  query {
    permintaanAksi(key: { id_expr: "response.permintaanAksi_insert.id" }) {
      id hasil kode jawaban dibuatPada
    }
  }
}

query JawabanAksi($toko: UUID!, $kunci: UUID!) @auth(expr: "has(auth.token.pos_anggota) && auth.token.pos_anggota == true") {
  permintaanAksis(
    where: { tokoId: { eq: $toko }, kunci: { eq: $kunci }, uidPemanggil: { eq_expr: "auth.uid" } }
    orderBy: [{ dibuatPada: DESC }]
    limit: 10
  ) { id hasil kode jawaban dibuatPada }
}
```
`0300_amplop.sql`:
```sql
CREATE OR REPLACE FUNCTION _permintaan_aksi_proses() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r permintaan_aksi;
BEGIN
  IF coalesce(current_setting('pos.sisip_internal', true), '') = NEW.id::text THEN
    RETURN NEW;                                        -- row written by jalankan_aksi (routes A, C, T)
  END IF;
  IF NEW.jalur NOT IN ('B', 'S', 'H') THEN
    RAISE EXCEPTION 'JALUR_TIDAK_BOLEH: %', NEW.jalur USING ERRCODE = 'PT422';
  END IF;
  r := _proses_aksi(NEW.id, now(), NEW.jalur, NEW.aksi, NEW.uid_pemanggil, NEW.toko_id, NEW.kunci, NEW.muatan);
  RETURN r;                                            -- the row is stored with hasil, kode, jawaban, kunci_tetap, …
END $$;
DROP TRIGGER IF EXISTS permintaan_aksi_a_proses ON permintaan_aksi;
CREATE TRIGGER permintaan_aksi_a_proses BEFORE INSERT ON permintaan_aksi
  FOR EACH ROW EXECUTE FUNCTION _permintaan_aksi_proses();
```
- `id` is generated by SQL Connect, the uid comes from `auth.uid`, and `jalur` is a literal. A device controls only `aksi`, `toko`, `kunci` and `muatan`.
- The trigger accepts `'B'` (AjukanAksi and AksiLangsungDml), `'S'` (AjukanAksiServer and, rev 3.1, BuatTautanServer, 7.4, 7.6) and `'H'` (AjukanAksiTautan, 7.6) [rev 3.1, review R-E7: version 3 named H only in prose]. It trusts `uid_pemanggil` and `jalur` from the row, so **which operations may write a slip is enforced by the allowlist lint** (`tests/emu/operasi.test.ts`, 10.4), which parses every `.gql` operation and fails unless:
  - the only operations that insert into `permintaan_aksi` (generated `permintaanAksi_insert` or native `INSERT INTO permintaan_aksi`) are `AjukanAksi` and `AksiLangsungDml` with the literal jalur `"B"` and the uid from `auth.uid` (`uidPemanggil_expr: "auth.uid"` or a `{_expr: "auth.uid"}` param), and `AjukanAksiServer` in `server.gql` under `NO_ACCESS` with the literal `"S"`; and [rev 3.1] `BuatTautanServer` in `server.gql` under `NO_ACCESS` with the literal jalur `"S"` **and the literal aksi `"buat_tautan_hitung"`**, and `AjukanAksiTautan` in `server.gql` under `NO_ACCESS` with the literal jalur `"H"`;
  - the only operations that mention `jalankan_aksi` are `AksiLangsung` (its uid param is `{_expr: "auth.uid"}`) and, for `jalankan_aksi_server`, `AksiLangsungServer` under `NO_ACCESS`;
  - no other operation uses `_execute`, `_executeReturning`, `_executeReturningFirst`, `_select`, `_insert`, `_upsert`, `_update` or `_delete`, except the reads listed in 8.2 and the `server.gql` operations under `NO_ACCESS`;
  - every non-`NO_ACCESS` operation uses the claim `@auth` of 7.1;
  - a variable that feeds `uidPemanggil`, `jalur`, a uid param or a `pengguna`/`keanggotaan` key exists only in `server.gql` under `NO_ACCESS`.
  This replaces the name-based "no variable named like uid" rule.
- **A duplicate send** (the SDK resends silently after a stream drop) inserts a new row with `hasil 'ulangan'` and the original answer, returned by the same read-back. It never gets `ALREADY_EXISTS`.
  - This differs from the spike's `key: "kunci"` slip, which answered `ALREADY_EXISTS` and needed a second call [Spike: Q4].
  - Its parts are proven [Spike: Q4 B1: a BEFORE INSERT trigger filling columns, and a read-back by `*_expr`], and the in-flight duplicate was run against the slip table on PG16 [Checked 6 Dec, engineering review run E2: one nota, the second row `ulangan`]. The whole operation through the emulator is the first emulator test (10.4) [Open 12.3 #3].

### 7.3 Route C — server function using `pg`

`functions/src/index.ts`:
```ts
import { onCall } from "firebase-functions/https";
import { tanganiAksiPos } from "./aksi-pos.js";
import { ambilPool } from "./db.js";
export const aksiPos = onCall({ region: "asia-southeast2", timeoutSeconds: 30, maxInstances: 2 },
  (req) => tanganiAksiPos(req, ambilPool()));
```

`functions/src/aksi-pos.ts`, `tanganiAksiPos(req, pool)`:
1. If `!req.auth?.uid`, throw `HttpsError('unauthenticated', 'MASUK_DULU')`.
2. If `req.auth.token.pos_anggota !== true`, throw `HttpsError('permission-denied', 'BUKAN_ANGGOTA')` (the same claim as 7.1).
3. Parse `req.data` with zod: `{aksi: z.enum(AKSI_RUTE_C), toko: z.preprocess(normalUuid, z.guid()), kunci: z.preprocess(normalUuid, z.guid()), muatan: z.record(z.string(), z.unknown())}` (1.6 rules: `z.uuid()` would refuse the seeded Umum id, and the one-argument `z.record` does not compile in zod 4) [Checked 6 Dec, Context7 zod v4]. `AKSI_RUTE_C` comes from `@pos/kontrak` and is every action whose `JALUR_AKSI` contains `C`. On failure, throw `HttpsError('invalid-argument', 'MUATAN_TIDAK_VALID')`.
4. Run:
   ```
   client = await pool.connect();
   BEGIN ISOLATION LEVEL READ COMMITTED;
   SELECT jalankan_aksi($1, $2, $3, $4, $5::jsonb) AS jawaban;
   COMMIT;
   ```
   The jalur is `'C'` because the login is a member of `pos_peran_fungsi` (4.1); the function sets no session variable.
   The parameters are `[aksi, req.auth.uid, toko, kunci, JSON.stringify(muatan)]`. **The uid is only ever `req.auth.uid`.**
5. Return `jawaban`.
6. On a pg error: ROLLBACK, log `{code, message}` (never the payload), and throw `HttpsError(code starts '40', is '57014', or is a connection error ? 'unavailable' : 'internal', 'GALAT_SISTEM')`.

`functions/src/db.ts`:
- Locally, `new pg.Pool({connectionString: process.env.POS_PG_URL, max: 2})`.
- In production, `@google-cloud/cloud-sql-connector` with `authType: 'IAM'`, `ipType: 'PUBLIC'` (or `'PRIVATE'` if the trial sets up a VPC), instance `POS_SQL_INSTANCE`, user = the function's service account IAM user, `max: 2`.
- Type parsers: `types.setTypeParser(1082, v => v)` (date stays text [Spike: Q8 pitfall 4]), and `20` / `1700` stay strings.
- Database role for the function: an IAM user `pos-fungsi@…`, made a member of the NOLOGIN group `pos_peran_fungsi`, which holds `USAGE ON SCHEMA public` and `EXECUTE ON FUNCTION jalankan_aksi(text, text, uuid, uuid, jsonb)` only, with no table rights (`0980_hak.sql`, 4.1). `jalankan_aksi` is `SECURITY DEFINER`. Creating the IAM user and the `GRANT pos_peran_fungsi TO "<iam user>"` is a hand-written statement in the pipeline's setup step, not a migration file, because the user name depends on the project.
- [rev 3.8] The setup step is `tools/rilis.mjs siapkan-db` (1.5 "The pipeline as built"); its SQL is `siapkanPeranFungsi` in `tools/lib/rilis.mjs`. The functions must run as `pos-fungsi@<project>.iam.gserviceaccount.com`: each `onCall` sets `serviceAccount: "pos-fungsi@"` (firebase-tools completes the project), which the smoke test checks **and `functions/test/opsi.test.ts` checks for every exported callable before any deploy** (decision 224); without it they run as the default compute account, which holds none of the three roles (docs/notes/gcp-organization-plan.md). `POS_SQL_INSTANCE`, `POS_SQL_USER` and `POS_SQL_DB` reach the functions through `functions/.env.<alias>`, written by the pipeline.

### 7.4 Server operations (jalur S; PIN phase, listed so names are fixed)

`dataconnect/connector/server.gql`. Every operation is `@auth(level: NO_ACCESS)` and is called only by the PIN function through the Admin SDK **as admin, without `impersonate`** [Checked 6 Dec: with `impersonate` the operation's `@auth` is evaluated, so a NO_ACCESS operation always refuses; without it the Admin SDK has admin rights]. There is therefore no `auth.uid`: the verified uid is passed as the variable `$uid`, which only the function fills, after it has checked the PIN (or the phone sign-in) itself.
- `AjukanAksiServer($aksi, $uid, $toko, $kunci, $muatan)` inserts a slip with `uidPemanggil: $uid, jalur: "S"`.
- `AksiLangsungServer($aksi, $uid, $toko, $kunci, $muatan)` is `_executeReturningFirst("SELECT jalankan_aksi_server($1::text, $2::text, $3::uuid, $4::uuid, $5::jsonb) AS jawaban")`.
- `AmbilHashPin($uid)` is native SQL on `rahasia_pengguna` (`pin_hash, salah_berturut, terkunci_sampai`; no row: null). [rev 3.5] `SimpanHashPin` is not built: the PIN function writes through the actions `simpan_pin` and `catat_coba_pin` (4.5, jalur S through `AksiLangsungServer`), so the routine checks membership and the owner rule, audits, and keeps no copy of the hash in `permintaan_aksi` (decision 175). The PIN itself never enters SQL Connect; only the peppered hash does (2.3.5), and a logged hash is useless without the pepper in Secret Manager.
- [Builder decision] The PIN function uses these operations, not its own `pg` line to the database. Reason: proposal 3 says the function "does not keep its own line to the database in normal use"; the pepper already makes a leaked hash worthless.
- Lint (part of the allowlist lint, 7.2): a uid-carrying variable (`$uid`, or any variable that feeds `uidPemanggil`, a uid param, or a `pengguna`/`keanggotaan` key) is allowed **only** in `server.gql` and only under `NO_ACCESS`. `putuskan_persetujuan`, `simpan_pengguna`, `jalankan_aksi_server`, `rahasia_pengguna`, `_proses_aksi` and `pasang_awal` appear in no operation whose `@auth` is not `NO_ACCESS`; `_jalankan_aksi_pada` and `jalankan_aksi_pipa` appear in no operation at all.
- [rev 3; rev 3.1, review R-E7] The public count-link function `tautanHitung` holds only `CariTautan`, `AjukanAksiTautan` (jalur `H`) and `DaftarBarangTautan`; it never calls `AjukanAksiServer`, so a parsing bug in its unauthenticated code cannot post a jalur S slip (which `putuskan_persetujuan` and `simpan_pengguna` trust as PIN-checked). Links are made by a separate, signed-in function `buatTautanHitung` (`functions/src/tautan-buat.ts`) through its own operation `BuatTautanServer`, whose aksi is the literal `"buat_tautan_hitung"`, and looked up after a lost answer through `TautanDariKunci` (7.6). Lint (`functions/test`): `tautan-hitung.ts` references no operation but its three; `tautan-buat.ts` none but `BuatTautanServer` and `TautanDariKunci`; `AjukanAksiServer` appears only in the PIN function.
- Before the PIN phase starts, an emulator test runs `AjukanAksiServer` through the Admin SDK without impersonation, and checks that a signed-in device token calling it is refused [Open 12.3 #13].

### 7.5 Route switch in the client

`kirimAksi({aksi, toko, kunci, muatan}): Promise<Jawaban>`:
- `RUTE` comes from the build config: `'B'` (preferred), `'A'`, `'A_DML'` or `'C'`.
- B calls `AjukanAksi` and returns `data.query.permintaanAksi.jawaban`.
- A calls `AksiLangsung`, and A_DML calls `AksiLangsungDml`; both return `data.hasil.jawaban`.
- C calls `httpsCallable(functions, 'aksiPos')`.
- The routine and the answer are identical on all three, so switching routes changes no screen.

### 7.6 The count-link server function (jalur H) [rev 3]

Proposal 3: "A count link is the one door without a sign-in; the server function checks it too", and "a secret should not pass through SQL Connect, where it could end up in a log". So the link's code reaches only the function; SQL Connect, the database, `permintaan_aksi` and every log see at most its keyed hash.

**The link.** `https://<app host>/hitung#k=<code>`. `<code>` = 32 random bytes from `crypto.randomBytes(32)` in base64url, **43 characters** (256 bits) [Checked 6 Dec: 32 bytes give 43 base64url characters]. It travels in the **fragment** (`#k=`), which browsers never send in an HTTP request, so it is in no hosting or proxy log and no `Referer`; the page reads it with `location.hash`, then removes it with `history.replaceState` so a screenshot of the address bar or a later share of the page URL does not carry it. The QR code and the WhatsApp text carry the full link. [Builder decision] Reason: a query string (`?k=`) would be written to the hosting logs on every open.

**Stored:** `tautan_hitung.kode_hash = hex(HMAC-SHA256(PEPPER_TAUTAN, code))`. `PEPPER_TAUTAN` is a Secret Manager secret of its own (`defineSecret("PEPPER_TAUTAN")`, `secrets: [PEPPER_TAUTAN]`), separate from the PIN pepper, so rotating one does not touch the other. The device secret is stored the same way (`perangkat_hash`).

**`functions/src/tautan-hitung.ts`** (public, no sign-in), `export const tautanHitung = onCall({region: "asia-southeast2", timeoutSeconds: 30, maxInstances: 2, secrets: [PEPPER_TAUTAN], cors: [<app origins>]}, tangani)` ([rev 3.10] decision 240: see "Origins" below), with the methods `buka` and `kirim`. **`functions/src/tautan-buat.ts`** (signed-in owner) [rev 3.1, review R-E7], `export const buatTautanHitung = onCall({region: "asia-southeast2", timeoutSeconds: 30, maxInstances: 2, secrets: [PEPPER_TAUTAN], cors: [<app origins>]}, buat)`. **Origins** [rev 3.10] (decision 240): the app's origins are not computed when the module loads; each function reads the project at request time (`GCLOUD_PROJECT`, else `FIREBASE_CONFIG.projectId`) and allows `https://<project>.web.app` and `https://<project>.firebaseapp.com` (plus the local web server under the emulator). When the project cannot be determined the call is refused (`failed-precondition`, fail closed); a browser `Origin` that is not one of them is refused (`permission-denied`); the framework's `cors` option only answers the preflight. Both run as `pos-fungsi@` (7.3) and the release checks `PEPPER_TAUTAN` like `PEPPER_PIN`; the smoke test expects `tautanHitung` to answer an empty call with `INVALID_ARGUMENT` / `MUATAN_TIDAK_VALID` (it needs no sign-in). `req.data` is parsed with zod (1.6 rules); a parse failure gives `invalid-argument`. Neither function logs `req.data`, the code or the device secret; each logs `{metode, kode: <answer code>, ms}` only.

| Function / `metode` | Caller | Steps |
|---|---|---|
| `buatTautanHitung` | signed-in owner (`req.auth` present, `pos_anggota` claim; else `unauthenticated` / `permission-denied`) | 1. zod `{toko, kunci, stok_opname_id, nama_penghitung, area, hitung_ulang, ikat_ponsel, berlaku_sampai}`. 2. `code := randomBytes(32).toString('base64url')`; `kode_hash := HMAC(pepper, code)`. 3. `BuatTautanServer(uid = req.auth.uid, toko, kunci, {…, kode_hash})` as admin (7.4); the routine checks the role (P) itself. 4. On `ok` and not `ulangan`: return `{jawaban, tautan: "https://<host>/hitung#k=" + code}`. 5. **Lost answer** [rev 3.1, review R-E15]: a resend with the same `kunci` carries a new random code, so its payload differs and the envelope answers `KUNCI_SUDAH_DIPAKAI`; the function then calls `TautanDariKunci(uid, toko, kunci)` and, if that request made a link, returns `{tautan_hitung_id, kode_hilang: true}`. The owner's screen offers "Tarik & buat ulang" in one tap (`tarik_tautan_hitung`, then a new `buat` with a new key), so a link whose code nobody holds never blocks its areas. The code exists only in the first reply and in the owner's browser memory, from which the app draws the QR code and the WhatsApp text |
| `tautanHitung` `buka` | anyone holding the link | 1. zod `{kode: 43 chars base64url, perangkat: 43 chars base64url}` (the page makes `perangkat` once with `crypto.getRandomValues` and keeps it in `localStorage`). 2. Throttle (below). 3. `CariTautan(kode_hash)` → `{id, toko_id}` or nothing → `TAUTAN_TIDAK_BERLAKU`. 4. `AjukanAksiTautan('buka_tautan_hitung', uid = 'tautan:' + id, toko_id, kunci = crypto.randomUUID(), {tautan_hitung_id: id, perangkat_hash})` [rev 3.1, review R-E6: a **fresh key on every open**, so `_cek_tautan` decides every time; version 3's fixed key per (link, device) replayed a stored `ok` for a link that had since been used, withdrawn, closed or expired]. 5. Only on `ok` with `ulangan false`: `DaftarBarangTautan(toko_id)` and return `{tautan, barang: [{barang_id, kode, nama, kategori, satuan: [{satuan_jual_id, satuan, isi}]}]}`: **no price, no cost, no stock** (proposal 3: the count is not steered); on any refusal only `jawaban` |
| `tautanHitung` `kirim` | the holder of the link (the first phone only when `ikat_ponsel`) | 1. zod `{kode, perangkat, kunci, waktu_kirim_ponsel, baris}`. 2. Throttle. 3. `CariTautan`. 4. `AjukanAksiTautan('kirim_hitung', 'tautan:' + id, toko_id, kunci, {tautan_hitung_id, perangkat_hash, waktu_kirim_ponsel, baris})`. 5. Return `jawaban`. `kunci` is made by the phone once per finished list and kept until an `ok` answer, so a resend replays (4.2) |

- Each open writes one `permintaan_aksi` row (and a `daftar_galat` row when refused); the throttle bounds them.
- **Device binding** [rev 3.1, review R-F9; Proposed until 12.4 #6]: off by default (`ikat_ponsel false`), because proposal 5 says "whoever holds it can send one count", and a counter whose browser loses its `localStorage`, or who opens the QR code in the camera app and then the WhatsApp link, would otherwise be locked out during a count made while the shop is open. The first device and the sending device are both recorded (`perangkat_hash`, `perangkat_kirim_hash`), and the review shows "dikirim dari ponsel lain" when they differ. The owner may tick "hanya ponsel pertama" (`ikat_ponsel true`) per link; then another device gets `TAUTAN_PERANGKAT_LAIN`.
- **Throttle** [Builder decision; rev 3.1, review R-E8] Reason: with a 256-bit code guessing is hopeless anyway, so the throttle only limits load and log growth. Per instance, in memory: (a) per client IP: after 20 **non-ok answers** of any kind (lookup misses and link refusals alike) in 10 minutes, every call from that IP gets `resource-exhausted` for 15 minutes; (b) per link id: after 10 non-ok answers in 10 minutes, or more than 5 distinct `perangkat` values seen for it, calls for that link get `resource-exhausted` for 15 minutes. Lookup misses are not written to the database; a refusal of a found link is (one `permintaan_aksi` and one `daftar_galat` row), so (b) caps what one leaked link can write at about 2 instances × 10 rows per 10 minutes. Which address `req.rawRequest.ip` carries behind Google's front end (the client, or a proxy; `X-Forwarded-For` is not trusted) is checked on the trial project (12.3 #17); if it is not the client's, (a) falls back to (b) alone. The callable is included in the App Check monitor run (`app-check.mjs`, 12.3 #9).
  - [rev 3.10] (decision 243) **Calls in flight and successes.** A call is counted before its first `await`: the calls in flight of an IP and of a link count against (a) and (b) like non-ok answers (parallel calls cannot all pass before the first one fails), at most **2 calls of one link** run at once, and a link answers at most **30 successful `buka` and 10 successful `kirim`** (replays included) in 10 minutes; beyond that `SIBUK`. Each in-memory map holds at most 10,000 keys and drops the least recently used one before adding a key (never the one being added). Every figure is per instance: N instances allow N times as much. [rev 3.10] (decision 249) A key that is blocked or has calls in flight is never dropped; the least recently used of the rest is; when every key is blocked or in flight, a new key is refused `SIBUK` instead of the map growing. The IP key of an IPv6 client is its /64 (`ipKlien` → `kunciIp`: `::` expanded, lower case, the first 4 hextets, `a:b:c:d::/64`); `::ffff:a.b.c.d` is keyed as `a.b.c.d`; IPv4 is the whole address; a malformed address is keyed as sent. Each server operation (`CariTautan`, `AjukanAksiTautan`, `DaftarBarangTautan`) is raced against a 25 s timer: on timeout the call answers `unavailable` `GALAT_SISTEM` and its slots are released once (a late answer is dropped), so an operation that never answers cannot hold a link for the instance's life.
  - [rev 3.10] (decision 246) **The client IP** is one function, `ipKlien`: the **rightmost** `X-Forwarded-For` entry (the one Google's front end appends for the connection it received; entries to its left are whatever the client sent), else `req.rawRequest.ip`. The leftmost entry (Express's `req.ip` under "trust proxy") is never used, so a spoofed header does not change the throttle key. The header's real shape is confirmed on the trial project (12.3 #17).
  - [rev 3.10] (decision 245) A refused or failed jalur-H request keeps only the digest and size of its payload (`{dibuang, ukuran, sha256}`) in `permintaan_aksi.muatan` and `daftar_galat.muatan`, as the envelope's own refusals do (4.2); an accepted one keeps it (its rows and the replay need it).
- The page `web/src/halaman/Hitung.tsx` is the only route served without sign-in. It keeps the typed list in `localStorage` (per link id) until an `ok`; with a dead link it keeps the list and shows "Minta tautan baru ke pemilik"; a **new link opened in the same browser** offers to send the kept rows whose areas are on the new link (each row keeps its area and typed time). [rev 3.12] (decisions 259 to 261) Quantity entry refuses "1.000" as ambiguous; a send whose outcome is unknown locks the list until a definite answer; entries of items that left the list are dropped and named; the page re-reads its list when another tab changes it; and the offer for a new link is built (the count is told by store name and title).

**New `server.gql` operations** (all `@auth(level: NO_ACCESS)`, called by the function as admin without `impersonate`, 7.4):
- `CariTautan($kodeHash: String!)`: `tautanHitungs(where: {kodeHash: {eq: $kodeHash}}, limit: 1) { id toko { id } }`. Only the hash travels. [rev 3.10] (decision 244) `CariTautan($kodeHash: String!, $sekarang: String!)`, a native `_selectFirst` returning `{id, toko_id}` of a **live** link only: `ditarik_pada IS NULL`, `kedaluwarsa_pada > $sekarang` (the function's clock, not the database's) and no ending event of its count (`kejadian_opname.opname_akhir`). A withdrawn, expired or ended link's code is then answered exactly like an unknown code (`TAUTAN_TIDAK_BERLAKU`, `rincian` null) with no database row. A used link is still found, so a lost `kirim` answer is replayed. [rev 3.10] (decision 248) Exactly: an **unused** link (`dipakai_pada IS NULL`) is found only when `_cek_tautan` would let it through steps 2–3: store active, not withdrawn, `kedaluwarsa_pada > $sekarang`, `_status_opname = 'dibuka'`, no `ditutup` event at or after the link's `dibuat_pada`; a **used** link while it is not withdrawn and its count has not ended, even after expiry or a close (the envelope replays a resend with its key; a new key is refused by `_cek_tautan` and logged). Both places carry a comment that they must agree.
- `AjukanAksiTautan($aksi, $uid, $toko, $kunci, $muatan)`: inserts a slip with `uidPemanggil: $uid, jalur: "H"` (as `AjukanAksiServer`, with the fixed jalur `H`). The lint of 7.4 allows `$uid` here; it additionally requires that `AjukanAksiTautan` is called only from `tautan-hitung.ts` (`functions/test` greps the call sites) and that its `$aksi` is one of the two H actions (the routine also refuses others: `_jalur_boleh`).
- `BuatTautanServer($uid, $toko, $kunci, $muatan)` [rev 3.1]: inserts a slip with `aksi: "buat_tautan_hitung"`, `uidPemanggil: $uid`, `jalur: "S"`, all but the uid, store, key and payload literal; used only by `tautan-buat.ts`.
- `TautanDariKunci($uid: String!, $toko: UUID!, $kunci: UUID!)` [rev 3.1]: native read `SELECT t.id FROM tautan_hitung t JOIN permintaan_aksi p ON p.id = t.permintaan_aksi_id WHERE p.kunci = $kunci AND p.toko_id = $toko AND p.uid_pemanggil = $uid AND p.aksi = 'buat_tautan_hitung'`; no hash column.
- `DaftarBarangTautan($toko: UUID!)`: `barangs(where: {tokoId: {eq: $toko}, aktif: {eq: true}}, orderBy: [{kategori: ASC}, {kode: ASC}], limit: 5000) { id kode nama kategori satuanJuals_on_barang(where: {aktif: {eq: true}}, limit: 20) { id satuan isi } }`.
- Allowlist lint (`operasi.test.ts`, 10.4): no operation outside `server.gql` selects `kodeHash` or `perangkatHash`; `VTautanHitung` (8.2) does not have them.

**Threats** (proposal 3, "How it is meant to work"; each row is a test in 10.2/10.3 or a trial check in 11.1):

| Threat | What stops it | Where |
|---|---|---|
| **Guessing** a code | 256-bit random code; only an exact HMAC match finds a link; per-IP throttle against load; no endpoint lists links without a sign-in | 7.6, `tautan.test.ts` |
| **Replay** of a sent count (same request resent, or a captured request sent again) | Same key → stored answer, no new rows (4.2); a new key → `TAUTAN_SUDAH_DIPAKAI` (single use: `dipakai_pada` set once, `_cek_tautan_hitung`) | 4.9, `tautan.test.ts` |
| **Forwarding** the link or a screenshot of the QR code | Single use: whoever sends first uses it up, and the owner sees who it was meant for, when it was opened and whether it was **sent from a different device than the one that opened it** ("dikirim dari ponsel lain"); a doubtful count is rejected by withdrawing the link (its rows stop counting) and recounted on a new link. Binding to the first phone (`ikat_ponsel`, `TAUTAN_PERANGKAT_LAIN`) is a per-link option, off by default until 12.4 #6 is answered [rev 3.1, review R-F9] | 4.9, 7.6 |
| **Counting after expiry**, or after the count was closed, approved or cancelled, or the link withdrawn | `_cek_tautan` at every open (fresh key, rev 3.1) and at send time under the store lock; closing a count kills its unused links for good (rev 3.1): `TAUTAN_KEDALUWARSA` (end of the WIB day, or earlier if the owner chose) / `TAUTAN_TIDAK_BERLAKU`; rows are never accepted afterwards ("the server refuses rows for a count that is no longer open") | 4.9 |
| The code leaking into logs | Fragment, not query; POST body of a callable, which the function never logs; only the HMAC enters SQL Connect and `permintaan_aksi`; the code is never stored | 7.6 |
| A leaked database copy | Holds `kode_hash` only; without `PEPPER_TAUTAN` (Secret Manager) the hash cannot be tested against guesses; links expire within the day | 2.3.41 |
| Steering the count | The phone sees names, codes and units only; no system stock, price or cost (`DaftarBarangTautan`) | 7.6 |
| Counting another store or another count | The link names one count of one store; `kirim_hitung` refuses items of another store (`BARANG_TOKO_LAIN`) and areas not on the link (`BARIS_HITUNG_AREA_LAIN`) | 4.9 |
| A wrong phone clock moving the "sold while counting" time | Offset from `waktu_kirim_ponsel`, then clamped into the link's open window; clamped rows flagged `waktu_disesuaikan` | 4.9 step 4 |
| A flood of rows | 1,500 rows per link, 384 KiB envelope cap for `kirim_hitung` [rev 3.10] (256 KiB for every other action), 30 links per count, one open count per store | 4.2, 4.9 |
| A link used as a user, or a user as a link | `tautan:` uids are refused by `_cek_pemanggil`; H actions refuse any other jalur; no role is granted to a link | 4.9 `_cek_tautan` |
| Approving before all counts are in | Approval needs counting closed (`ditutup`); a full count lists every uncounted item with stock | 4.9 |

---

## 8. Read side

### 8.1 How every read enforces membership and role

- Every named query begins with the membership lookup and a `@check`. A non-member gets `PERMISSION_DENIED "BUKAN_ANGGOTA (aborted)"`, and the data fields are aborted [Spike: Q5 pattern 1]:
  ```graphql
  anggota: keanggotaanToko(key: { penggunaUid_expr: "auth.uid", tokoId: $toko })
    @check(expr: "this != null && this.aktif && this.pengguna.aktif", message: "BUKAN_ANGGOTA")
    @redact { aktif peran pengguna { aktif } }
  ```
- Owner-only queries add a second field:
  ```graphql
  wewenang: keanggotaanToko(key: { penggunaUid_expr: "auth.uid", tokoId: $toko })
    @check(expr: "this != null && this.peran == 'pemilik'", message: "PERAN_TIDAK_BOLEH") @redact { peran }
  ```
- Report queries add the store-report check instead (proposal 3: only the owner opens store 2's reports; [rev 3.47] an admin opens none, decision 331):
  ```graphql
  laporan: keanggotaanToko(key: { penggunaUid_expr: "auth.uid", tokoId: $toko })
    @check(expr: "this != null && this.peran != 'admin' && (this.peran == 'pemilik' || !this.toko.laporanPemilikSaja)", message: "PERAN_TIDAK_BOLEH")
    @redact { peran toko { laporanPemilikSaja } }
  ```
- [rev 3.47] (decision 331) The till's reads add the seller check (class **jual**): an admin is never at the till, so it reads no sale, customer, drawer or count:
  ```graphql
  penjual: keanggotaanToko(key: { penggunaUid_expr: "auth.uid", tokoId: $toko })
    @check(expr: "this != null && this.peran != 'admin'", message: "PERAN_TIDAK_BOLEH") @redact { peran }
  ```
- **Per-store read matrix.** Every named query in 8.2 is in exactly one class, and `tests/emu/baca.test.ts` checks each class with a kasir, a kasir_senior, a konsultan and the pemilik on both stores:

  | Class | Check | Who reads it on `CV` | Who reads it on `TOKO2` (`laporan_pemilik_saja`) |
  |---|---|---|---|
  | **operasional**: what a till needs to sell, print, reprint, take a tempo payment and close the drawer; [rev 3.47] now only the catalogue, the price list and the approvers' names (`KatalogKasir`, `KatalogKasirSejak`, `DaftarHarga`, `PenyetujuToko`) | anggota | every member | every member |
  | **jual** [rev 3.47]: the till's reads: `NotaByKunci`, `NotaById`, `NotaByNomor`, `RiwayatHariIni`, `RiwayatNota`, `TagihanPelanggan`, `AntrianCetak`, `SesiKasAktif`, `PersetujuanMenunggu`, `NotaDitahan`, `PelangganById`, `DaftarPelanggan`, `LembarHitung`, `HitungPc` (marked operasional in 8.2) | anggota + penjual | every member but an admin | every member but an admin |
  | **laporan**: sales over a date range | anggota + laporan | every member but an admin [rev 3.47] | pemilik only |
  | **pemilik**: cost, stock value, margin, error and audit logs, opening-stock list | anggota + wewenang | pemilik only | pemilik only |
  | **pembelian** [rev 3.1]: suppliers, purchases, freight, Laporan pembelian | anggota + pembeli | pemilik; kasir_senior when `pembelian_oleh_senior`; [rev 3.47] admin when `admin_penuh` | the same rule on store 2 |
  | **pajak** [rev 3.1]: the input-PPN list; [rev 3.48] the faktur check (`CekFaktur`) | anggota + pajak | pemilik, konsultan; [rev 3.47] admin when `admin_penuh` | pemilik only; [rev 3.47] admin when `admin_penuh` |

  [Builder decision] The current drawer session, a customer's open bills and balance, today's notas, and a nota looked up by number or id stay **operasional** on store 2. Reason: the owner's rule names reports and stock value, and cashiers must still close store 2's drawer, take its tempo payments and reprint or correct its notas (proposal 3, decided 6 Dec).
- [rev 3] Classes of the new reads: Stok opname review and links are **pemilik** (owner-only actions, proposal 5); Supplier, Pembelian, freight, Utang supplier and Pembayaran supplier are **pembelian** (rev 3.1, below: pemilik, plus the senior only when `pembelian_oleh_senior`, 9B-24); the six reports are classified in 8.4. A count link reads nothing through `baca.gql`: its phone has no sign-in and gets its list only from the function (7.6).
- [rev 3.1] Two more classes:
  - **pembelian** (review R-F4): the Supplier, Pembelian, freight, `KasPembelianTunai`, `TagihanSupplier` reads and Laporan pembelian. `pemilik`, plus `kasir_senior` on a store whose `pembelian_oleh_senior` is true (4.6 Roles):
    ```graphql
    pembeli: keanggotaanToko(key: { penggunaUid_expr: "auth.uid", tokoId: $toko })
      @check(expr: "this != null && (this.peran == 'pemilik' || (this.peran == 'kasir_senior' && this.toko.pembelianOlehSenior) || (this.peran == 'admin' && this.toko.adminPenuh))", message: "PERAN_TIDAK_BOLEH")
      @redact { peran toko { pembelianOlehSenior adminPenuh } }
    ```
    [rev 3.47] (decision 331) The third alternative admits an admin on a store whose `admin_penuh` is on (4.6 Roles, "The admin path").
    Utang supplier (`VUtangSupplier`, `VSaldoSupplier`, Laporan hutang) is in this class too, because a senior who pays suppliers must see what is owed; stock value, margin and every `…Nilai` view stay pemilik.
  - **pajak** (review R-F12): `VPpnMasukan` (8.4), the input-PPN list without stock value, modal or freight: `pemilik` or `konsultan` (`this.peran == 'pemilik' || (this.peran == 'konsultan' && !this.toko.laporanPemilikSaja)`; [rev 3.47] `|| (this.peran == 'admin' && this.toko.adminPenuh)`, decision 331, the admin records the faktur, redacting `adminPenuh` too). [Builder decision] Reason: the consultant files the PPN return and needs the faktur figures; it already sees every sale's tax figures through the laporan class; 12.4 #21 asks the owner. [rev 3.48] (decision 335) `VCekFaktur` (8.4) and its query `CekFaktur` are class pajak with this check expression word for word: the consultant may see the faktur check; only the owner and the admin record it.
- [rev 3.2] **No cost in an operasional read** [review fix: an exact field list and a named deny-list replace the earlier name-prefix rule, which would have refused `modalAwal` and `nilaiBanding` and missed `pembulatanNilai`, `dasarBiaya`, `ongkirSatuan`, `bagian`]:
  - (a) `KatalogKasir` and `KatalogKasirSejak` select exactly the 23 fields listed in 8.2, no more [rev 3.4: `qtyPecahanBoleh` made 21; 20 again if `kodeToqoo` is dropped, decision 140; rev 3.19: `merek` made 22, decision 289; rev 3.28: `kembaranId` made 23, decision 300]; `operasi.test.ts` compares each selection with that list, and `baca.test.ts` checks that every row of their answers, for a kasir, a kasir_senior and a konsultan on both stores, has exactly those keys.
  - (b) No operasional query selects a cost field: `biayaSatuan`, `biayaTambahan`, `biayaSementara`, `biayaSebenarnya`, `biayaTerakhir`, `nilai` (of `mutasiStok`), `nilaiStok`, `nilaiHpp`, `nilaiDibagi`, `pembulatanNilai`, `dasarBiaya`, `ongkirSatuan`, `bagian`, `qtyTerbuka`, or any field of a `…Nilai` view (`VStokNilai`, `VLaporanPengeluaranNilai`, …); the list lives in `operasi.test.ts`, and a bad fixture selecting `biayaTerakhir` makes it fail. `modalAwal` (the drawer float, 2.3.21) and `nilaiBanding`/`nilaiSelisih` (approval amounts, 2.3.24) are not cost and stay allowed.
  - (c) An `Any` field cannot be checked by name, so the one operasional read that returns one, `PersetujuanMenunggu` (`rincian`), is limited to the counter's approval kinds (8.2); the purchase, freight, supplier-payment, `pajak_surut` and `penyesuaian_stok` kinds, whose `rincian` carries supplier names and purchase prices (4.6), are read by `PersetujuanMenungguPemilik` (class pemilik).
  - So the cashier's device copy of the catalogue (8.5.1), built from the two catalogue queries only, and every other operasional answer hold no harga modal, nilai stok or purchase price.
- Every data field then filters on the same store: `where: { tokoId: { eq: $toko } … }`.
- Every list sets `limit` explicitly (the default is 100 [Spike: Q2]). Long lists page with `$batas` / `$lewati`.
- All queries use the claim `@auth(expr: "has(auth.token.pos_anggota) && auth.token.pos_anggota == true")` of 7.1. No query takes a uid variable.
- CEL notes [Spike: Q5]: use `has(...)`, never `nil` or `null` comparisons on `auth`. In CEL, UUIDs are 32 hex characters without dashes.

### 8.2 Named queries (`dataconnect/connector/baca.gql`)

| Query | Variables | Class / check | Returns |
|---|---|---|---|
| `SiapaSaya` | — | own uid | `pengguna(key: {uid_expr: "auth.uid"}) { uid nama aktif keanggotaanTokos_on_pengguna(where: {aktif: {eq: true}}, limit: 10) { peran toko { id kode nama namaNota mulaiJual salinanCetak kunciLayarMenit stokMinus transferAktif tempoAktif laporanPemilikSaja batasDiskonBebas batasDiskonBebasPersen batasOngkirBebas ongkirCepat aktif } } }` [rev 3.4: `qtyPecahanBoleh` moved to the item (`KatalogKasir`); the discount and fee limits so the cart can say "perlu persetujuan" before sending, and `ongkirCepat` for the one-tap fee button (2.3.1)] **[rev 3.8]** (decision 209) `toko` also selects `pembelianOlehSenior`, so the menu shows Pembelian, Utang supplier and Supplier to a kasir_senior only while the store allows it (4.6 Roles) |
| `KatalogKasir` (Barang list with prices and stock; the device copy of 8.5.1) | `$toko, $batas, $lewati` | operasional | `vKatalogs(where: {tokoId: {eq: $toko}}, orderBy: [{satuanJualId: ASC}], limit: $batas, offset: $lewati) { barangId satuanJualId kode nama kategori merek satuanDasar tebalMm ukuranLembar satuan isi urutan aktif hargaStandar hargaTukang hargaLangganan stokDasar stokMinimum qtyPecahanBoleh kodeToqoo namaToqoo kembaranId diubahTerakhir }`: one row per selling unit, paged by 1,000 [rev 3.28: `kembaranId`, the twin's item id (2.3.7), decision 300; rev 3.19: `merek`, decision 289; rev 3.2: the last three fields; rev 3.4: `qtyPecahanBoleh`, so the cart refuses a fraction of a whole-unit item, and more than one decimal, before sending (2.1 rule 7, 8.5.5)]. [rev 3.2 review fix] **No `aktif` filter**, like `KatalogKasirSejak`, and pages ordered by the unit's id, which never changes: rows are never deleted (2.1 rule 9), so a change between two pages (a new unit, which may sort anywhere) can only repeat a row on the next page, never skip one. With the filter, a unit deactivated between page 1 and page 2 shifted every later row left and one unchanged row was never downloaded until the next full load; ordering by `kode` had the same fault when a code was changed between pages. The device keys rows by `satuanJualId`, so a repeat replaces itself, and drops rows with `aktif false` (8.5.2). Exactly these 23 fields [rev 3.4; rev 3.19; rev 3.28]; no cost columns (8.1) |
| `KatalogKasirSejak` (what changed since the device's copy) [rev 3.2] | `$toko, $sejak: Timestamp!, $batas` | operasional | `vKatalogs(where: {tokoId: {eq: $toko}, diubahTerakhir: {gt: $sejak}}, orderBy: [{diubahTerakhir: ASC}, {kode: ASC}, {urutan: ASC}], limit: $batas)` with the same fields. **No `aktif` filter**, so a deactivated item or unit reaches the device as a row with `aktif false` and is removed there (8.5.2). `$batas` 1,000; a full answer means "too much changed" and the device reloads with `KatalogKasir` |
| `KatalogPemilik` | `$toko, $batas, $lewati` | pemilik | `vStokNilais(...)`: stock, last cost, stock value, open quantity (cost and margin are pemilik only) |
| `DaftarPelanggan` | `$toko, $cari, $batas, $lewati` | operasional | `vPelangganTokos(where: {tokoId: {eq: $toko}, aktif: {eq: true}, _or: [{nama: {contains: $cari}}, {kode: {contains: $cari}}]}, orderBy: [{nama: ASC}], limit: $batas, offset: $lewati)` |
| `PelangganById` (the cart's customer for the cart's store) **[rev 3.7]** | `$toko, $id` | operasional | `vPelangganTokos(where: {tokoId: {eq: $toko}, pelangganId: {eq: $id}}, limit: 1)` with the fields of `DaftarPelanggan`; **no `aktif` filter**. The Koreksi screen and a held cart read the old nota's customer by it, and Kasir reads the customer again when the cart's store changes (its first line moves to the other store), so another store's tier, tempo limit and balance never stay on the cart; a customer that store does not have becomes Pelanggan umum, said on the screen (4.5 "The Koreksi screen"; decision 191) |
| `NotaByKunci` (nota by key, for "Periksa nota ini") | `$toko, $kunci` | operasional | `notas(where: {tokoId: {eq: $toko}, kunciPerangkat: {eq: $kunci}}, limit: 2) { <NotaLengkap> }` |
| `NotaById` (detail and reprint) | `$toko, $id` | operasional | `notas(where: {tokoId: {eq: $toko}, id: {eq: $id}}, limit: 1) { <NotaLengkap> }`. [rev 3.30, decision 302] The `notas` filter also requires `_or: [{kasirUid: {eq_expr: "auth.uid"}}, {toko: {laporanPemilikSaja: {eq: false}}}, {toko: {keanggotaanTokos_on_toko: {exist: {penggunaUid: {eq_expr: "auth.uid"}, peran: {in: [pemilik, kasir_senior]}, aktif: {eq: true}}}}}]`: in a store whose reports are the owner's only, a kasir or konsultan opens only a nota they saved themselves, and pemilik and kasir_senior of that store open any; with the switch off nothing changes. A nota the caller may not open reads as an empty `notas`, the same answer as for one that does not exist. The `BUKAN_ANGGOTA` check before it is unchanged |
| `Riwayat` | `$toko, $dari: Date!, $sampai: Date!, $batas, $lewati` | laporan | `vRiwayatNotas(where: {tokoId: {eq: $toko}, tanggal: {ge: $dari, le: $sampai}}, orderBy: [{waktu: DESC}], limit: $batas, offset: $lewati)` |
| `RiwayatHariIni` (today's notas: reprint, Koreksi, "Periksa nota ini") | `$toko, $batas, $lewati` | operasional | `vRiwayatNotas(where: {tokoId: {eq: $toko}, hariIni: {eq: true}}, orderBy: [{waktu: DESC}], limit: $batas, offset: $lewati)` |
| `RiwayatNota` [rev 3.35] (the list row of one nota of any date, for a nota found by its number) | `$toko, $nota` | operasional | `vRiwayatNotas` where `tokoId` = `$toko`, `notaId` = `$nota` and the own-nota rule of decisions 302 and 304, `limit: 1` |
| `NotaByNomor` (a customer brings an older nota back) | `$toko, $nomor` | operasional | `notas(where: {tokoId: {eq: $toko}, nomor: {eq: $nomor}}, limit: 1) { <NotaLengkap> }`. [rev 3.30, decision 302] The `notas` filter also requires `_or: [{kasirUid: {eq_expr: "auth.uid"}}, {toko: {laporanPemilikSaja: {eq: false}}}, {toko: {keanggotaanTokos_on_toko: {exist: {penggunaUid: {eq_expr: "auth.uid"}, peran: {in: [pemilik, kasir_senior]}, aktif: {eq: true}}}}}]`: in a store whose reports are the owner's only, a kasir or konsultan opens only a nota they saved themselves, and pemilik and kasir_senior of that store open any; with the switch off nothing changes. A nota the caller may not open reads as an empty `notas`, the same answer as for one that does not exist. The `BUKAN_ANGGOTA` check before it is unchanged |
| `TagihanPelanggan` (open bills for the tempo-payment screen) | `$toko, $pelanggan` | operasional | `vTagihanTerbukas(where: {tokoId: {eq: $toko}, pelangganId: {eq: $pelanggan}}, orderBy: [{jatuhTempo: ASC}], limit: 200)`: open tempo notas and open Piutang awal rows, each with `sisa`; `terima_pembayaran_tempo` takes the chosen row's `nota_id` or `piutang_awal_id` |
| `LembarHitung` (count sheet per store, printed before the count) | `$toko` | operasional | `barangs(where: {tokoId: {eq: $toko}, aktif: {eq: true}}, orderBy: [{kategori: ASC}, {kode: ASC}], limit: 5000) { kode nama kategori merek satuanDasar ukuranLembar qtyPecahanBoleh barangToqoos_on_barang(limit: 20) { namaToqoo } }` [rev 3.19: `merek`]; the page adds empty "Qty" and "Jam" columns (proposal 9A-6: the time on each sheet). [rev 3.4] It prints the item's **old Toqoo name** in small type under the new name (the counters know the goods by it), not the Toqoo ID, and "boleh desimal (0,5)" on items with `qtyPecahanBoleh`. No quantity or cost is printed |
| `BiayaTerakhirBarang` [rev 3.19, decision 289] (the latest cost per item, for the Barang screen) | `$toko, $batas, $lewati` | pemilik | `vBiayaTerakhirBarangs(where: {tokoId: {eq: $toko}}, orderBy: [{barangId: ASC}], limit: $batas, offset: $lewati) { barangId biayaSatuan biayaTambahan biayaTerakhir tanggalMasuk }`: per item of the store that has a stock layer, its newest layer's `biaya_satuan`, `biaya_tambahan` and their sum `biaya_terakhir` (whole rupiah per base unit, 3.7 "Modal"), and that layer's `tanggal_masuk`; an item with no layer has no row (8.3 `VBiayaTerakhirBarang`). Read only: no item action takes a cost (2.3.7) |
| `DaftarStokAwal` (the signed opening-stock list, proposal 8) | `$toko, $batch` | pemilik | `batchSaldoAwals(where: {id: {eq: $batch}, tokoId: {eq: $toko}, jenis: {eq: "stok"}}, limit: 1) { nomorBatch dibuatPada jumlahBaris totalQty totalNilai berkasSha256 }` and `lapisanStoks(where: {tokoId: {eq: $toko}, batchSaldoAwal: {id: {eq: $batch}}}, limit: 5000) { barang { kode nama satuanDasar } qtyMasuk biayaSatuan }`; the page sorts by kode and prints qty × Harga Modal per row (`bagi_bulat` as in 2.3.20) and the total, with signature lines for the owner and the consultant |
| `DaftarPiutangAwal` (the signed list of a Piutang awal batch) [rev 3.3] | `$toko, $batch` | pemilik | `batchSaldoAwals(where: {id: {eq: $batch}, tokoId: {eq: $toko}, jenis: {eq: "piutang_awal"}}, limit: 1) { nomorBatch dibuatPada jumlahBaris totalNilai berkasSha256 }` and `piutangAwals(where: {tokoId: {eq: $toko}, batchSaldoAwal: {id: {eq: $batch}}}, limit: 5000) { pelanggan { kode nama } nomorAsal tanggalAsal jatuhTempo jumlah catatan }`; the page is titled "Daftar piutang awal", names the store and the batch, groups the rows per customer (sorted by kode, then `tanggal_asal`) with a subtotal per customer, marks the rows whose `catatan` starts with "Belum dicek dengan pelanggan", and prints the batch total, which must equal the total of the owner's list for that batch: the "Total Sisa" line for that store in the file sent for it, which for a later batch holds only its new rows (2.3.13, 11.2); signature lines for the owner and the consultant, as `DaftarStokAwal`. Each later batch (2.3.13) gets its own page |
| `AntrianCetak` (print list) | `$toko` | operasional | `antrianCetaks(where: {tokoId: {eq: $toko}, status: {eq: "menunggu"}}, orderBy: [{dimintaPada: ASC}], limit: 50) { id jenisDokumen salinan cetakUlang perangkat dimintaPada nota { <NotaLengkap> } pembayaran { … } sesiKas { id } }` [rev 3.7] `pembayaran { id jenis metode jumlah uangDiterima kembalian referensi notaId piutangAwalId tanggal waktu kasirUid kasirNama tokoId nota { nomor tanggal jatuhTempo pelangganId pembeliNama tokoNamaNota tokoAlamat tokoNpwp tokoTelepon tokoRekeningBank pembayarans_on_nota(limit: 500) { id jenis metode jumlah waktu } } piutangAwal { nomorAsal tanggalAsal jatuhTempo jumlah pelangganId pelanggan { nama } pembayarans_on_piutangAwal(limit: 500) { id jenis metode jumlah waktu } } toko { id namaNota alamat npwp telepon rekeningBank } }`: what kontrak's `kwitansiDariBaca` needs (1.6; decision 185) |
| `SesiKasAktif` (drawer state) | `$toko` | operasional | `vSesiKases(where: {tokoId: {eq: $toko}, terbuka: {eq: true}}, limit: 1)`, plus `mutasiUangs(where: {tokoId: {eq: $toko}, sesiKas: {tokoTerbuka: {eq: $toko}}}, orderBy: [{waktu: ASC}], limit: 500) { jenis jumlah catatan waktu dibuatOleh nota { nomor } }` ([rev 3.41] `nota`, the number only and never the id: decision 314) |
| `JawabanAksi` | `$toko, $kunci` | own uid (operasional) | 7.2 |
| `DaftarGalat` | `$toko, $dari: Timestamp!, $sampai: Timestamp!` | pemilik | `daftarGalats(where: {tokoId: {eq: $toko}, waktu: {ge: $dari, lt: $sampai}}, orderBy: [{waktu: DESC}], limit: 500)` |
| `LogAudit` [rev 3.15, decision 285] | `$toko, $dari, $sampai, $tabel: [String!]!, $batas, $lewati` | pemilik | [rev 3.15] `logAudits: vLogAudits(where: {_and: [{_or: [{tokoLihat: {eq: $toko}}, {tokoLihat: {isNull: true}}]}, {waktu: {ge: $dari, lt: $sampai}}, {tabel: {in: $tabel}}]}, orderBy: [{waktu: DESC}, {id: DESC}], limit: $batas, offset: $lewati) { id waktu uid aksi tabel rekamanId sebelum sesudah jalur tokoId tokoLihat }` (`VLogAudit`, 8.3) |
| `NamaAnggota` [rev 3.15, decision 285] | `$toko` | pemilik | `keanggotaanTokos(where: {tokoId: {eq: $toko}}, orderBy: [{peran: ASC}], limit: 500) { peran pengguna { uid nama aktif } aktif }` ([rev 3.24] (decision 295) the two `aktif`): the members of the store, active or not, so "Riwayat perubahan" names who acted; no PIN, hash or contact field |
| `SesiKasTutup` [rev 3.25, decision 296] | `$toko, $dari, $sampai, $batas, $lewati` | pemilik | `vSesiKases(where: {tokoId, terbuka: false, tanggal: {ge: $dari, le: $sampai}}, orderBy: [{ditutupPada: DESC}, {sesiKasId: ASC}])` with the session's float, drawer sums by kind, `uangSeharusnya`, `uangDihitung`, `selisih`, who and when, and `catatanTutup` (added to `VSesiKas`); [rev 3.38] `tutupOtomatis` (added; `uangDihitung` and `selisih` are null for such a session, decision 310) |
| `MutasiSesiKas` [rev 3.25, decision 296] | `$toko, $sesi` | pemilik | `mutasiUangs(where: {tokoId, sesiKasId, tempat: "laci"}, orderBy: [{waktu: ASC}, {dibuatPada: ASC}], limit: 2000) { id jenis jumlah catatan waktu dibuatOleh nota { id nomor } }` |
| `KartuStok` [rev 3.25, decision 297] | `$toko, $barang, $batas, $lewati` | pemilik | `mutasiStoks(where: {tokoId, barangId}, orderBy: [{waktu: DESC}, {dibuatPada: DESC}, {id: DESC}]) { id tanggal waktu jenis qty biayaSatuan nilai terbuka biayaSementara alasan returToqoo dibuatOleh nota { id nomor } }` |
| `TugasCoretax` [rev 3.27, decision 299] | `$toko, $selesai, $batas, $lewati` | pemilik | `vTugasCoretaxes(where: {tokoId, selesai: {eq: $selesai}}, orderBy: [{selesai: ASC}, {dibukaPada: DESC}, {tugasId: ASC}])` (`$selesai` left out reads both) { tugasId notaId nomor tanggal total pelangganId pembeliNama jenisTugas jenisEfektif dibukaPada coretaxNomor coretaxTanggal coretaxStatus notaPenggantiId notaPenggantiNomor notaTujuanId notaTujuanNomor selesai selesaiPada }: the owner's Coretax tasks with open or done decided by `VTugasCoretax` (2.3.17) |
| `StokMinus` | `$toko` | pemilik | `mutasiStoks(where: {tokoId: {eq: $toko}, terbuka: {eq: true}}, orderBy: [{waktu: DESC}], limit: 500) { barang { kode nama } qty biayaSatuan nota { nomor tanggal } }` |
| `DaftarHarga` (printable price list) | `$toko` | operasional | `vKatalogs(where: {tokoId: {eq: $toko}, aktif: {eq: true}}, orderBy: [{kategori: ASC}, {kode: ASC}], limit: 5000)` |
| `PersetujuanMenunggu` | `$toko` | operasional | open `minta` rows of `permintaan_persetujuan` with no `putusan` and not expired (added by Sun 20 Dec with the approval actions). [rev 3.2 review fix] `where: {…, jenisAksi: {in: ["koreksi", "batalkan", "harga_manual", "diskon", "ongkir", "tingkat_murah", "tempo_lewat", "kas_keluar", "nota_kertas"]}}`: the counter's kinds only (8.1 (c)) |
| `PersetujuanMenungguPemilik` [rev 3.2] | `$toko` | pemilik | the same rows for the other kinds (`penyesuaian_stok`, `pembelian`, `pembagian_ongkir`, `bayar_supplier`, `koreksi_pembelian`, `batalkan_pembelian`, `batalkan_pembagian_ongkir`, `batalkan_pembayaran_supplier`, `pajak_surut`), which only `pemilik` may decide; their `rincian` carries supplier names and purchase prices (4.6) |
| `DaftarSupplier` [rev 3] | `$toko, $cari, $batas, $lewati` | pembelian | `suppliers(where: {_or: [{nama: {contains: $cari}}]}, orderBy: [{nama: ASC}], limit: $batas, offset: $lewati) { id nama npwp pkp alamat telepon tempoHari hargaTermasukPpn ekspedisi catatan aktif syaratSupplierTokos_on_supplier(where: {tokoId: {eq: $toko}}, limit: 1) { tempoHari catatan } }` (the store check only decides who may read; the list is shared) |
| `PembelianById` [rev 3] | `$toko, $id` | pembelian | `pembelians(where: {tokoId: {eq: $toko}, id: {eq: $id}}, limit: 1) { all columns, supplier { nama }, barisPembelians_on_pembelian(orderBy: [{noBaris: ASC}], limit: 200) { all, barisPembagianOngkirs_on_barisPembelian(limit: 20) { bagian ongkirSatuan pembagianOngkir { nomorTagihan jenis } } }, fakturMasukans_on_pembelian(orderBy: [{dibuatPada: DESC}], limit: 10) { all } }` |
| `PembelianByNomor` [rev 3] | `$toko, $supplier, $nomor` | pembelian | duplicate check on the screen before saving (`nomorNotaKunci`) |
| `KasPembelianTunai` [rev 3] | `$toko, $dari: Date!` | pembelian | `vKasPembelianTunais(where: {tokoId: {eq: $toko}, tanggal: {ge: $dari}, sisa: {gt: 0}}, limit: 200)`: counter cash-outs for goods not yet fully attached |
| `TagihanSupplier` [rev 3] | `$toko, $supplier` | pembelian | `vUtangSuppliers(where: {tokoId: {eq: $toko}, supplierId: {eq: $supplier}, sisa: {ne: 0}}, orderBy: [{jatuhTempo: ASC}], limit: 500)`: the bills a payment can be allocated to, and credits |
| `SaldoSupplier` **[rev 3.8]** | `$toko` | pembelian | `vSaldoSuppliers(where: {tokoId: {eq: $toko}}, orderBy: [{lewat: DESC}, {utang: DESC}], limit: 500)`: debt, credit (positive), overdue amount, bills owed and the nearest due date per supplier of the store (decision 207) |
| `PengaturanPajakToko` **[rev 3.8]** | `$toko` | pembelian | `pengaturanPajaks(where: {tokoId: {eq: $toko}}, orderBy: [{berlakuMulai: ASC}, {dibuatPada: ASC}], limit: 100) { id berlakuMulai pkp tarifPpnBp dppPembilang dppPenyebut aturanPembulatan ppnOngkirDikreditkan dibuatPada hargaTermasukPpn dasarPpnFaktur dasarPpnEceran koreksiBulanLaluKurangiPpn komisiDasarPersen komisiTarifBp komisiKodeObjek kodeTransaksiDefault catatan berlakuSurut }`: the store's tax rows, so the Pembelian screen computes the total the database will compute before saving (decision 209); [rev 3.23] (decision 293) the rest of the row, so "Pengaturan pajak" carries every parameter into a new row |
| `PengaturanToko` **[rev 3.23]** (decision 293) | `$toko` | pemilik | `toko(id: $toko) { id kode nama namaNota npwp alamat telepon rekeningBank awalanNota mulaiJual modalAwalDefault batasPersetujuanSenior batasKasKeluarBebas batasDiskonBebas batasDiskonBebasPersen batasOngkirBebas ongkirCepat stokMinus kunciLayarMenit bayarCampurBoleh transferAktif tempoAktif laporanPemilikSaja pembelianOlehSenior diubahPada }`: the store's settings for the owner's "Pengaturan toko" screen |
| `TagihanSupplierSemua` **[rev 3.8]** | `$toko, $supplier` | pembelian | `vUtangSuppliers(where: {tokoId: {eq: $toko}, supplierId: {eq: $supplier}}, orderBy: [{tanggalDokumen: DESC}, {nomor: ASC}], limit: 500)`: every bill of the supplier, settled ones included: where a reversed payment's money may be taken back from (4.8 step 6; decision 225) |
| `DaftarPembelian` **[rev 3.8]** | `$toko, $dari, $sampai, $batas, $lewati` | pembelian | `vUtangSuppliers(where: {tokoId: {eq: $toko}, tanggalDokumen: {ge: $dari, le: $sampai}}, orderBy: [{tanggalDokumen: DESC}, {nomor: ASC}], limit: $batas, offset: $lewati)`: every bill of the range, paid, owed or reversed (`TagihanSupplier` lists open bills only) (decision 209) |
| `DaftarPembayaranSupplier` **[rev 3.8]** | `$toko, $dari` | pembelian | `pembayaranSuppliers(where: {tokoId: {eq: $toko}, tanggal: {ge: $dari}}, orderBy: [{waktu: DESC}], limit: 200) { id supplierId jenis tempat jumlah referensi catatan tanggal waktu membalikPembayaranId alasan dibuatOleh supplier { nama } alokasiUtangSuppliers_on_pembayaranSupplier(limit: 200) { pembelianId pembagianOngkirId jumlah } }`: the payments and their reversals with the bills each was allocated to, where a wrong payment is cancelled (4.8) (decision 209) |
| `DaftarOpname` [rev 3] | `$toko, $batas, $lewati` | pemilik | `vStokOpnames(where: {tokoId: {eq: $toko}}, orderBy: [{dimulaiPada: DESC}], limit: $batas, offset: $lewati)` with `status` derived as in 2.3.40 |
| `TinjauOpname` (review before approval) [rev 3] | `$toko, $opname` | pemilik | `vTinjauOpnames(where: {tokoId: {eq: $toko}, stokOpnameId: {eq: $opname}}, limit: 5000)`: per item `qty_hitung, waktu_acuan, qty_sistem_saat_itu, selisih, stok_sekarang, nilai_perkiraan, area, penghitung, waktu_disesuaikan`, plus the uncounted items with stock when `lengkap` |
| `TautanOpname` [rev 3] | `$toko, $opname` | pemilik | `vTautanHitungs(where: {tokoId: {eq: $toko}, stokOpnameId: {eq: $opname}}, orderBy: [{dibuatPada: DESC}, {tautanHitungId: DESC}], limit: 200)` ([rev 3.21 review] newest first; 200 covers 30 links and 100 PC calls; it was 50, oldest first): name, areas, recount flag, made, opened (time only), used, withdrawn, expiry, `jumlah_baris`. No hash columns [rev 3.21] (decision 291) and `diketikDiPc` (a PC call, 4.9 `kirim_hitung_pc`) |
| `HitungPc` [rev 3.21] (decision 291) | `$toko` | operasional | Counting on the PC (4.9 `kirim_hitung_pc`). `vStokOpnames(where: {tokoId: {eq: $toko}, status: {in: ["dibuka", "ditutup"]}}, orderBy: [{dimulaiPada: DESC}], limit: 1) { stokOpnameId jenis lengkap area judul tanggal status }`; `barangs(where: {tokoId: {eq: $toko}, aktif: {eq: true}}, orderBy: [{kategori: ASC}, {kode: ASC}], limit: 5000) { id kode nama kategori merek satuanDasar qtyPecahanBoleh barangToqoos_on_barang(limit: 20) { namaToqoo } satuanJuals_on_barang(orderBy: [{urutan: ASC}, {satuan: ASC}], limit: 20) { id satuan isi aktif } }` (what the phone list `DaftarBarangTautan` gives; never a stock, price or cost; [rev 3.22] (decision 292) the units, active or not, are those a PC row may name); [rev 3.22] (decision 292) every used link of the counts that have not ended, whoever sent it, withdrawn ones included, in two lists so a PC call is told from a phone link without a uid or hash: `pcs: tautanHitungs(where: {tokoId: {eq: $toko}, penghitungUid: {isNull: false}, dipakaiPada: {isNull: false}, stokOpname: {kejadianOpnames_on_stokOpname: {exist: {opnameAkhir: {isNull: false}}, count: {eq: 0}}}}, orderBy: [{dipakaiPada: DESC}, {id: DESC}], limit: 100)` (the PC calls) and `ponsels: tautanHitungs(…the same with penghitungUid: {isNull: true}…, limit: 30)` (the used phone links), each `{ id stokOpnameId area namaPenghitung hitungUlang dipakaiPada ditarikPada barisHitungs_on_tautanHitung(orderBy: [{noBaris: ASC}], limit: 1500) { noBaris barangId satuanJualId satuan isi qty area qtyDasar catatan } }` (`qty` in the unit it was typed in, `qtyDasar` in base units). Never `kodeHash`, a device hash or `penghitungUid`. Per area the screen opens the sheet with what `_baris_hitung_berlaku` counts: among the links not withdrawn that sent rows for the area, PC calls and recount links first, then the newest `dipakaiPada` |

| `HasilHitungAwal` [rev 3] | `$toko, $opname` | pemilik | `hasilOpnames(where: {tokoId: {eq: $toko}, stokOpname: {id: {eq: $opname}, jenis: {eq: "awal"}}}, limit: 5000) { barang { kode nama satuanDasar } qtyHitung waktuAcuan penghitung }` (4.9, the opening-load Excel) |
| `PerluKeputusanPpn` [rev 3.1] | `$toko` | pemilik | `vLaporanPembelians(where: {tokoId: {eq: $toko}, perluKeputusan: {eq: true}}, limit: 500)`: documents with `PKP_TANGGAL_BEDA`, a snapshot that differs from a back-dated settings row, or a creditable PPN whose faktur is not received after 60 days; each is settled by `putuskan_ppn_masukan` (4.6) |
| `PpnMasukan` [rev 3.1] | `$toko, $dari, $sampai` | pajak | `vPpnMasukans(...)` (8.4) |
| `CekFaktur` [rev 3.48] | `$toko, $dari, $sampai` (on `tanggal`, the posting date), optional `$jenis` (`pembelian` \| `ongkir`) and `$status`, `$batas, $lewati` | pajak | `vCekFakturs(...)` (8.4), ordered by `tanggal`, `nomor`, `dokumenId` |
| Laporan queries [rev 3] | 8.4 | 8.4 | one query per report view, each `$toko, $dari, $sampai` (and the report's own filters), `limit` 5000 with paging |

`<NotaLengkap>` is a fixed selection:
- every `nota` column, `barisNotas_on_nota(orderBy: [{noBaris: ASC}], limit: 200) { all columns }`; [rev 3.13] as built, less the internal `nomorUrut`, `keranjangId`, `permintaanAksiId`, `diskonPersetujuanId` and `pengaturanPajakId` (decision 283: SQL Connect's 50-key limit per object);
- `pembayarans_on_nota(limit: 50) { all }`;
- `kejadianNotas_on_nota(limit: 20) { all }`;
- `pelanggan { kode }`.

All roles may read nota details, `konsultan` included. The consultant types early fakturs from the nota detail (proposal section 8); `catat_coretax` (role P) records the result.

### 8.3 Views (`@view(sql:)` in schema.gql)

Views use **scalar fields only**, with no `@ref`. [Builder decision] Reason: filtering on a ref of a view was not tested; scalar `tokoId` works the same way as on tables. Quantities are cast to text, and money stays `Int64`. Every field is nullable (a rule for views).

```graphql
type VKatalog @view(sql: """
  SELECT b.toko_id, b.id AS barang_id, sj.id AS satuan_jual_id, b.kode, b.nama, b.kategori, b.merek,   -- merek: rev 3.19
         b.satuan_dasar, b.tebal_mm::text AS tebal_mm, b.ukuran_lembar, sj.satuan, sj.isi::text AS isi, sj.urutan,
         (b.aktif AND sj.aktif) AS aktif,
         (SELECT h.harga FROM harga h WHERE h.satuan_jual_id = sj.id AND h.tingkat = 'standar'
           ORDER BY h.dibuat_pada DESC LIMIT 1) AS harga_standar,
         (SELECT h.harga FROM harga h WHERE h.satuan_jual_id = sj.id AND h.tingkat = 'tukang'
           ORDER BY h.dibuat_pada DESC LIMIT 1) AS harga_tukang,
         (SELECT h.harga FROM harga h WHERE h.satuan_jual_id = sj.id AND h.tingkat = 'langganan'
           ORDER BY h.dibuat_pada DESC LIMIT 1) AS harga_langganan,
         coalesce((SELECT sum(m.qty) FROM mutasi_stok m WHERE m.barang_id = b.id), 0)::text AS stok_dasar,
         b.stok_minimum::text AS stok_minimum,
         b.qty_pecahan_boleh,                                  -- rev 3.4 (2.1 rule 7)
         -- rev 3.2 (8.5.1), rev 3.4: old Toqoo codes kept for the record (not searched, decision 140); names, one per line, for the search
         (SELECT string_agg(bt.kode_toqoo, E'\n' ORDER BY bt.kode_kunci) FROM barang_toqoo bt WHERE bt.barang_id = b.id) AS kode_toqoo,
         (SELECT string_agg(bt.nama_toqoo, E'\n' ORDER BY bt.kode_kunci) FROM barang_toqoo bt WHERE bt.barang_id = b.id) AS nama_toqoo,
         b.kembaran_id,                                        -- rev 3.28 (2.3.7): the twin; a link change sets b.diubah_pada
         -- rev 3.2 (8.5.2): the change marker; GREATEST ignores NULLs
         GREATEST(b.diubah_pada, sj.diubah_pada,
           (SELECT max(h.dibuat_pada) FROM harga h WHERE h.satuan_jual_id = sj.id),
           (SELECT max(m.dibuat_pada) FROM mutasi_stok m WHERE m.barang_id = b.id),
           (SELECT max(bt.diubah_pada) FROM barang_toqoo bt WHERE bt.barang_id = b.id)) AS diubah_terakhir
    FROM barang b JOIN satuan_jual sj ON sj.barang_id = b.id
""") {
  tokoId: UUID  barangId: UUID  satuanJualId: UUID  kode: String  nama: String  kategori: String  merek: String   # merek: rev 3.19
  satuanDasar: String  tebalMm: String  ukuranLembar: String  satuan: String  isi: String  urutan: Int
  aktif: Boolean  hargaStandar: Int64  hargaTukang: Int64  hargaLangganan: Int64
  stokDasar: String  stokMinimum: String  qtyPecahanBoleh: Boolean   # rev 3.4
  kodeToqoo: String  namaToqoo: String  kembaranId: UUID  diubahTerakhir: Timestamp   # rev 3.2; kembaranId: rev 3.28
}
```
[rev 3.2] `diubah_terakhir` is the newest of: the item's and the unit's `diubah_pada`, the unit's newest price row, the item's newest stock movement (`mutasi_stok_barang_dibuat_idx`, 2.4) and its newest `barang_toqoo` change. Each of these is written by a routine with `ctx.waktu` (12.1 #5), so the marker is the database's clock, never a device's. [rev 3.2 review fix] `ctx.waktu` is a transaction's **start**, so the 5-minute overlap of 8.5.2 is correct only while no write transaction runs longer than 5 minutes. `terapkan-sql` therefore sets `statement_timeout = '120s'` and `idle_in_transaction_session_timeout = '60s'` on the app's writer role and route C's role (`ALTER ROLE … SET`; [rev 3.8] a role setting applies when a session **logs in** as that role, so the pipeline's setup step (1.5; not `terapkan-sql`, which runs as the owner role) sets them on route C's login `pos-fungsi@<project>.iam`, on the writer role, and on SQL Connect's own login `service-<number>@gcp-sa-firebasedataconnect.iam` when it exists; a refusal is a warning, not a failed release, decision 195, 12.3 #30; whether the role SQL Connect manages accepts a role setting is [Not checked], tried with `katalog.mjs`, 12.3 #26; fallback: `SET LOCAL` at the start of `_proses_aksi` for the following statements, and the 12-hour full reload as the last repair); the pipeline tools run their long loads (opening load, replay) outside selling hours, and devices press "Muat ulang katalog" after one. Rows written with a shifted time (`_jalankan_aksi_pada`, practice copy only, 11.3) carry a `dibuat_pada` older than any device's `$sejak` and are never returned by `KatalogKasirSejak`; devices on the practice copy press "Muat ulang katalog" after a replay.
A NULL tier price means "not set or withdrawn": the screen shows the Standar price and marks it, the same rule as `_harga_berlaku`.

The other views, with their columns:

| View | Columns | Source |
|---|---|---|
| `VStokNilai` | `toko_id, barang_id, kode, nama, stok_dasar (text), qty_terbuka (text), biaya_terakhir, nilai_stok` | `nilai_stok = Σ bagi_bulat(qty_sisa*1000*biaya_satuan, 1000)` over layers; `biaya_terakhir` = newest layer's cost |
| `VBiayaTerakhirBarang` [rev 3.19, decision 289] | `toko_id, barang_id, biaya_satuan, biaya_tambahan, biaya_terakhir, tanggal_masuk` | `barang JOIN LATERAL` its newest `lapisan_stok` row of the same store, not the layer of a reversed purchase line, ordered `tanggal_masuk DESC, dibuat_pada DESC, biaya_satuan + biaya_tambahan DESC, id DESC` (the creation order: every layer is dated `ctx.tanggal`; [rev 3.20] among layers tied on both, the highest effective cost, decision 290), exactly the layer `_biaya_terakhir` picks; `biaya_terakhir = biaya_satuan + biaya_tambahan` (`biaya_tambahan` = Σ `ongkir_satuan` of its active freight rows, 2.3.19), = `_biaya_terakhir(barang_id)`. Calls no function. Read by `BiayaTerakhirBarang` (8.2, class pemilik) |
| `VPelangganToko` | `toko_id, pelanggan_id, kode, nama, telepon, alamat, jenis, orang_badan, jenis_identitas, identitas_akhir (last 4 digits), identitas_lengkap (bool: 16 digits present), jenis_nota_biasa, terima_komisi, catatan_kasir, aktif, tingkat_harga, tempo_aktif, limit_tempo, lama_tempo_hari, saldo_tempo, saldo_lewat` | `pelanggan CROSS JOIN toko LEFT JOIN syarat_pelanggan_toko LEFT JOIN LATERAL _saldo_tempo(t.id, p.id, tanggal_wib(now()))`. [Builder decision] The cashier list shows only the last 4 identity digits. Reason: the full NIK is personal data and is needed only on the nota snapshot |
| `VRiwayatNota` | `toko_id, nota_id, nomor, tanggal, hari_ini (bool: tanggal = tanggal_wib(now())), waktu, asal, jenis_nota, pelanggan_id, pembeli_nama, kasir_uid, kasir_nama, total, ppn, metode (text, comma list), status ('aktif'\|'diganti'\|'dibatalkan'), nota_pengganti_id, sisa_tempo, kunci_perangkat` | `nota` (its own `kasir_nama` snapshot; no join to `pengguna`) + subqueries on `pembayaran` / `kejadian_nota` |
| `VTagihanTerbuka` | `toko_id, pelanggan_id, jenis ('nota'\|'piutang_awal'), nota_id, piutang_awal_id, nomor, tanggal, jatuh_tempo, jumlah_awal, sisa, lewat (bool: jatuh_tempo < tanggal_wib(now()))`; [rev 3.3 review] for `piutang_awal` rows also `batch_saldo_awal_id, nomor_batch, dimuat_pada` (`batch_saldo_awal.dibuat_pada`) and `dimuat_kemudian` (bool: the store already had a nota when the batch was created, 2.3.13); NULL and false for notas | `UNION ALL` of: notas not ended with tempo still owed > 0 (2.3.16), and `piutang_awal` rows with `jumlah − Σ pelunasan > 0` (2.3.13); the same sums as `_saldo_tempo`, which a test compares row by row |
| `VSesiKas` | `toko_id, sesi_kas_id, tanggal, terbuka (bool), dibuka_oleh, dibuka_pada, modal_awal, uang_seharusnya, penjualan_tunai, pelunasan, kas_masuk, kas_keluar, setor_bank, ditutup_pada, ditutup_oleh, uang_dihitung, selisih`, [rev 3.38] `tutup_otomatis` (true: not counted, `uang_dihitung` and `selisih` NULL, decision 310) | `sesi_kas LEFT JOIN mutasi_uang (tempat 'laci')`, `GROUP BY` |
| `VLogAudit` [rev 3.15, decision 285] | `id, toko_id, uid, aksi, tabel, rekaman_id, sebelum, sesudah, jalur, kunci, permintaan_aksi_id, waktu, toko_lihat` | `log_audit`; `toko_lihat = coalesce(toko_id, sesudah ->> 'toko_id', sebelum ->> 'toko_id')`, each JSON text cast to uuid only when it is uuid-shaped (odd JSON gives NULL, never an error); NULL only when the row names no store (`pelanggan`) | [rev 3.29, decision 301] In a `pelanggan` row, `sebelum.nomor_identitas` and `sesudah.nomor_identitas` are shown as `…` plus the last 4 characters when they are text (NULL stays NULL); `log_audit` itself keeps the full value. When both are text, differ, and end in the same 4 characters, `sesudah` gets ` (diubah)` after them, so the change is still seen.

`@view(sql:)` was not run in the spike [Open 12.3 #6]. Working assumption: it works as documented (the SQL is used as a subquery, and fields map by snake_case). It is settled by the first local emulator test (10.4).
- Fallback 1: the same SQL as persisted views created in `0060_pandangan.sql` (`CREATE OR REPLACE VIEW`) with `@view(name:)`. `periksa_aturan` then checks that they exist.
- Fallback 2: a native `_select` with the same SQL plus `JOIN keanggotaan_toko k ON k.toko_id = <x>.toko_id AND k.pengguna_uid = $1 AND k.aktif`, params `[{_expr: "auth.uid"}, $toko]` [Spike: Q5 pattern 3]. That depends on Preview native SQL.

**Cost as data grows.** `VKatalog` sums `mutasi_stok.qty` per item; `mutasi_stok_barang_qty_idx ON mutasi_stok (barang_id) INCLUDE (qty)` (2.4) lets that be an index-only scan. `VPelangganToko` calls `_saldo_tempo` once per customer row left after the store and name filters. [Builder decision] No running-balance table (`saldo_stok`). Reason: a second copy of stock that routines must keep in step is a new way to be wrong, and one year is about 30,000 movements. The trial runs `EXPLAIN (ANALYZE, BUFFERS)` for `KatalogKasir`, `DaftarHarga` and `DaftarPelanggan` on a synthetic year (`tools/uji-coba/beban.mjs`) [Open 12.3 #14]; a running balance is added only if a plan misses its budget (300 ms). [rev 3.2] `KatalogKasirSejak` computes the change marker of every row of the store before it filters (about 2,200 rows, five index lookups each), so `beban.mjs` times it too, with a budget of 100 ms: it runs about once a minute per device and store (8.5.2).

### 8.4 The six reports [rev 3]

"The six reports are database views over these records, not records of their own, so they cannot drift from the notas and movements they read. Each is limited to one store" (proposal 5). They are `@view(sql:)` types like 8.3 (scalar fields, quantities as text, every field nullable; the same [Open 12.3 #6] and fallbacks), each read by named queries that start with the 8.1 checks. Screens open them, and download them as Excel or PDF for an A4 printer (9B-25).

**Who reads what** (8.1 classes; the second store's reports are owner only through `laporan_pemilik_saja`; cost and margin are owner only everywhere):

| Report | View(s) | Class | Columns that are owner only (in a separate `…Nilai` view, class pemilik) |
|---|---|---|---|
| Laporan stok | `VLaporanStok`, `VStokAkhirBulan` | laporan | `VLaporanStokNilai`, `VStokAkhirBulanNilai`: stock value, last cost, open provisional value |
| Laporan penjualan | `VLaporanPenjualan` (lines), `VPenjualanHarian` (per day and method) | laporan | `VPenjualanMargin`: HPP, margin, the settlement corrections per day |
| Laporan pembelian | `VLaporanPembelian`, `VLaporanPembelianBaris`, `VLaporanOngkir` | pembelian (rev 3.1: pemilik, and the senior only when `pembelian_oleh_senior`; purchases show cost, 9B-24) | — |
| (input PPN, for the consultant) [rev 3.1] | `VPpnMasukan` | pajak (pemilik, konsultan) | no cost, stock value, modal or freight in it |
| (Cek faktur pajak) [rev 3.48] | `VCekFaktur` | pajak | no cost, stock value, modal or freight in it |
| Laporan piutang dan hutang | `VPiutangUmur` (customers) ; `VUtangSupplier`, `VSaldoSupplier` (suppliers) | piutang: laporan; hutang: pembelian | hutang is owner only (or the named senior, rev 3.1), because a bill shows cost |
| Laporan pengeluaran | `VLaporanPengeluaran` (drawer cash-outs only) | laporan | `VLaporanPengeluaranNilai` (class pemilik): every money-out row, bank-account rows, supplier payments, prive and the totals by kind and category [rev 3.1, review R-E11; 12.4 #11] |
| Laporan stok opname | `VLaporanOpname`, `VLaporanOpnameBaris` | laporan | `VLaporanOpnameNilai`: value of each difference |

[Builder decision] Owner-only columns live in separate `…Nilai` views, not as nullable columns of the shared view. Reason: a column cannot be hidden per role inside one `@view`, and the `wewenang` check works per query (8.1).

**Why append-only ledgers keep the reports right.** Every row is dated the day it was written (`tanggal` = `ctx.tanggal`, WIB) and never changes: a Koreksi, a reversal, a settlement or a late freight bill is a new row on its own day. A report for a past period therefore sums the rows dated in it and gives the same answer every time it is run, before and after later corrections; the correction shows in the period it was made, as Rule 6 and the proposal's tax note require ("PPN not reduced" for an earlier month unless the setting says so). No view reads a mutable column for a past figure: `lapisan_stok.qty_sisa` and `biaya_tambahan` appear only in "now" columns, and every past stock figure comes from `mutasi_stok` and `penyelesaian_stok` sums. Statuses (diganti, dibatalkan, dibalik, lunas) are derived at read time from the added event rows, so they are always current, while the amounts stay on their own dates.

**Laporan stok** (`VLaporanStok`, now):
```sql
SELECT b.toko_id, b.id AS barang_id, b.kode, b.nama, b.kategori, b.satuan_dasar, b.aktif,
       coalesce(s.stok, 0)::text AS stok, b.stok_minimum::text AS stok_minimum,
       (b.stok_minimum IS NOT NULL AND coalesce(s.stok, 0) < b.stok_minimum) AS di_bawah_minimum,
       coalesce(t.terbuka, 0)::text AS qty_terbuka,                       -- sold below zero, not yet settled
       (coalesce(t.terbuka, 0) > 0) AS ada_stok_minus,
       sup.nama AS supplier_utama, b.supplier_utama_tertunda
  FROM barang b
  LEFT JOIN (SELECT barang_id, sum(qty) AS stok FROM mutasi_stok GROUP BY barang_id) s ON s.barang_id = b.id
  LEFT JOIN (SELECT m.barang_id, sum(-m.qty - coalesce(p.q, 0)) AS terbuka
               FROM mutasi_stok m
               LEFT JOIN (SELECT mutasi_stok_id, sum(qty) AS q FROM penyelesaian_stok GROUP BY 1) p ON p.mutasi_stok_id = m.id
              WHERE m.terbuka AND m.qty < 0
                AND NOT EXISTS (SELECT 1 FROM mutasi_stok r WHERE r.membalik_mutasi_id = m.id)
              GROUP BY m.barang_id) t ON t.barang_id = b.id
  LEFT JOIN supplier sup ON sup.id = b.supplier_utama_id
```
Filters: kategori, supplier utama, `di_bawah_minimum`, `ada_stok_minus`, `aktif`. `VLaporanStokNilai` adds per item `nilai_stok` = `Σ mutasi_stok.nilai + Σ penyelesaian_stok.nilai_stok` (the ledger value, 4.7), `nilai_lapisan` = `Σ bb(qty_sisa·1000·(biaya_satuan + biaya_tambahan), 1000)`, `nilai_terbuka_sementara`, `biaya_terakhir`; a test asserts `nilai_stok = nilai_lapisan − nilai_terbuka_sementara` for whole units.

**Stock at a past month end** (`VStokAkhirBulan`; month ends only, 12.4 #13): per item and month from its first movement to the current month, `stok_akhir` (and `nilai_akhir` in the `…Nilai` view):
```sql
WITH baris AS (SELECT barang_id, toko_id, tanggal, qty, nilai, 0::bigint AS nilai_sel FROM mutasi_stok
               UNION ALL
               SELECT barang_id, toko_id, tanggal, 0, 0, nilai_stok FROM penyelesaian_stok),
     bulanan AS (SELECT toko_id, barang_id, date_trunc('month', tanggal)::date AS bulan,
                        sum(qty) AS q, sum(nilai + nilai_sel) AS n FROM baris GROUP BY 1, 2, 3),
     kalender AS (SELECT b.toko_id, b.id AS barang_id, g::date AS bulan
                    FROM barang b, generate_series(date '2026-11-01', date_trunc('month', tanggal_wib(now())), interval '1 month') g)
SELECT k.toko_id, k.barang_id, k.bulan, (k.bulan + interval '1 month' - interval '1 day')::date AS akhir_bulan,
       (sum(coalesce(bl.q, 0)) OVER w)::text AS stok_akhir, sum(coalesce(bl.n, 0)) OVER w AS nilai_akhir
  FROM kalender k LEFT JOIN bulanan bl USING (toko_id, barang_id, bulan)
WINDOW w AS (PARTITION BY k.barang_id ORDER BY k.bulan)
```
(The practice copy's first data is 2026-11-30; production's first movement is the 1 Jan load, so the leading months are zero.)

[rev 3.12] (decision 255) As built in `schema.gql`: quantities are `numeric(14,3)` text (`stok`, `qty_terbuka`, `stok_akhir`), so an item without movements reads `0.000` like every other; the ledger sums of `VLaporanStok` and `VLaporanStokNilai` are grouped by `(toko_id, barang_id)` and joined on both, and the window of `VStokAkhirBulan` is partitioned by `(toko_id, barang_id)`, so a read's store filter applies before the sums (the same rows as the SQL above); both stock views add `supplier_utama_id` (the supplier filter) and the month views add `kode, nama, kategori, satuan_dasar, aktif` (the screen and its kategori and aktif filters); the month calendar runs over `timestamp` values, per item from the month of its **first `mutasi_stok`** (an item with no movement has no row; the generate_series above started every item at 2026-11-01, against "from its first movement"), to the **later** of the current WIB month and the month of the newest `mutasi_stok` or `penyelesaian_stok` row **of the item's store**, the same end in both month views (R1 review follow-up: the first build took the newest movement of every store, and only the `…Nilai` view counted `penyelesaian_stok`, so TOKO2 buying in March ran the CV's rows to March, and a late freight bill gave the two views different months). In production that end is always the current month, since every row is dated `ctx.tanggal`; the tests' fixed clock writes rows dated after the real today, which the SQL above would leave out. `VLaporanStokNilai` carries every `VLaporanStok` column plus `nilai_stok, nilai_lapisan, nilai_terbuka_sementara` (Σ `bb(open quantity·1000·biaya_satuan, 1000)` over the open movements) and `biaya_terakhir` (`_biaya_terakhir`). Queries (8.2 "Laporan queries"): `LaporanStok` and `StokAkhirBulan` (class laporan), `LaporanStokNilai` and `StokAkhirBulanNilai` (class pemilik); each filter is an optional variable (left out, the condition is dropped), the month reads take `$dari, $sampai` on `akhir_bulan`.

**Laporan penjualan** (`VLaporanPenjualan`): one row per nota line **event**: `+` on the nota's date, and for a nota that was replaced or cancelled a mirrored `−` row on the date of its `kejadian_nota` (`diganti`/`dibatalkan`). So a day's sales stay as they were on that day, and a later Koreksi shows on the day it was made (Rule 6). Columns: `toko_id, tanggal, arah ('jual'|'balik'), nota_id, nomor, tanggal_nota, asal, jenis_nota, status, kasir_uid, kasir_nama, pelanggan_id, pembeli_nama, metode, barang_id, kode_barang, nama_barang, kategori, satuan, qty (signed text), jumlah, harga_jual, dpp_nilai_lain, ppn, pembulatan (all signed), retur_toqoo`.
```sql
SELECT n.toko_id, n.tanggal, 'jual' AS arah, n.id, …, bn.qty::text, bn.jumlah, bn.harga_jual, bn.dpp_nilai_lain, bn.ppn, bn.pembulatan
  FROM nota n JOIN baris_nota bn ON bn.nota_id = n.id
UNION ALL
SELECT n.toko_id, k.tanggal, 'balik', n.id, …, (-bn.qty)::text, -bn.jumlah, -bn.harga_jual, -bn.dpp_nilai_lain, -bn.ppn, -bn.pembulatan
  FROM nota n JOIN kejadian_nota k ON k.nota_akhir = n.id JOIN baris_nota bn ON bn.nota_id = n.id
```
The mirrored rows follow `koreksi_bulan_lalu_kurangi_ppn` for display: when the end event is in a later month and the setting is false, the `balik` row's `ppn` column is shown as 0 and its `ppn_tidak_dikurangi` column holds the PPN (consultant Q15 default). Filters: date range, kasir, pelanggan, barang, kategori, metode, jenis_nota; group by day, kasir, customer, item or method on the screen. `VPenjualanHarian`: per `toko_id, tanggal, metode` the money actually taken (`pembayaran` `pada_nota` + `pindahan` − `pengembalian` by `tanggal`), which is the figure compared with Toqoo (go-live check 4). `VPenjualanMargin` (pemilik): per line `hpp = −Σ mutasi_stok.nilai` of the line's movements (with their reversals) and `margin = harga_jual − hpp`, plus one row per day `penyesuaian_hpp = Σ penyelesaian_stok.nilai_hpp` dated that day, labelled "koreksi biaya stok minus / ongkir susulan" (2.3.36).

[rev 3.12] (decisions 257, 258) As built in `schema.gql`: `VLaporanPenjualan` also carries `baris_nota_id, jenis_baris` ('barang' | 'ongkir'; ongkir lines are rows too), `qty_dasar` and `diakhiri_oleh` (the end event's `dibuat_oleh`), and has **no** `retur_toqoo` column (no nota line carries one; Toqoo-era returns are flagged on the cash-out and the adjustment only, decision 44). "The setting" is the store's `pengaturan_pajak` row in force on the end event's date; `ppn_tidak_dikurangi` is signed as its row, so `harga_jual + ppn + ppn_tidak_dikurangi + pembulatan = jumlah` on every row. `VPenjualanHarian` gives per store, day and method `masuk` (`pada_nota`), `kembali` (`pengembalian`), `jumlah = masuk − kembali`, and `pindahan` and `pelunasan` (later tempo and Piutang awal payments) apart, not in `jumlah`; `pindahan` and `tempo` are their own method rows, so `tunai` and `transfer` are the money taken. (decision 262) The `pindahan` row has `masuk = kembali = jumlah = 0` (carried money is not money taken), and on the date an ended nota's `kejadian_nota` (diganti / dibatalkan) is made, the `tempo` row's `kembali` also holds that nota's `pada_nota` `tempo` rows, so tempo `jumlah` is the new credit sales net of the ended ones. `VPenjualanMargin` rows: `jual`/`balik` per line event (dated as in `VLaporanPenjualan`; `hpp` = −Σ `nilai` of the line's `penjualan` movements, or of its `koreksi`/`pembatalan` reversals; `margin = harga_jual − hpp`), `pindah_lapisan` per line and day (−Σ `nilai` of the line's moved-layer movements), and per item and day `penyesuaian_hpp` (Σ `nilai_hpp` of the settlements of sales and of the late-freight rows, in `hpp`) and `selisih_stok` (Σ `nilai_hpp` of the settlements of non-sale movements, decision 241, in `selisih_stok`, never in `hpp`). Queries (8.2 "Laporan queries"): `LaporanPenjualan`, `PenjualanHarian` (class laporan), `PenjualanMargin` (class pemilik), each with `$dari, $sampai` on the row's `tanggal` and the filters as optional variables (`metode` as "contains", a nota's methods being a comma list).

**Laporan pembelian** (class pembelian). `VLaporanPembelian`: per purchase row (both `jenis`) `toko_id, pembelian_id, jenis, status (aktif|dibalik|pengganti), supplier_id, supplier_nama, nomor_nota, tanggal_nota, tanggal_terima, tanggal, cara_bayar, jatuh_tempo, harga_jual, dpp_nilai_lain, ppn, pembulatan_pajak, total, dasar_biaya, ongkir (Σ active freight shares on its lines), pembulatan_nilai, ppn_dapat_dikreditkan, faktur_diterima, nomor_faktur, tanggal_faktur, faktur_dapat_dikreditkan, sisa_utang, membalik_pembelian_id, mengganti_pembelian_id` and [rev 3.1, reviews R-E2/R-F5] `kredit_efektif` (`_kredit_ppn_efektif`), `status_ppn_masukan` (`dikreditkan` = creditable and faktur received; `menunggu_faktur` = creditable, no faktur yet, with `umur_hari`; `dibebankan` = a decision wrote it off; `biaya` = not creditable, part of cost; [rev 3.12] `tanpa_ppn` = no PPN on the document, never awaited nor decided, decision 268), `keputusan_ppn` (the active decision's `jenis`, `jumlah`, `tanggal`, `alasan`) and `perlu_keputusan` (`PKP_TANGGAL_BEDA`, a snapshot that differs from the settings row now in force on `tanggal_nota`, or `menunggu_faktur` for more than 60 days). The screen shows the totals **"PPN masukan dikreditkan"**, **"PPN masukan belum dapat dikreditkan (menunggu faktur)"** and **"PPN masukan tidak dapat dikreditkan (dibebankan)"** for the period, and, from `keputusan_ppn_masukan` rows dated in it, the cost rows "PPN masukan dibebankan" (+) and "PPN masukan dikreditkan kemudian" (−). The same columns are given per freight bill in `VLaporanOngkir`. `VLaporanPembelianBaris`: per line `qty, satuan, qty_dasar, harga_satuan, harga_jual, ppn, biaya_satuan, ongkir_satuan (Σ active), modal = biaya_satuan + ongkir_satuan, lapisan_stok_id, qty_sisa (now)`. `VLaporanOngkir`: per freight bill and line `bobot, bagian, ongkir_satuan, pembulatan_nilai`, so fixture 4 reads straight off the screen. Filters: date range on `tanggal` (posting) or `tanggal_nota`, supplier, item, `faktur_diterima`, status.

[rev 3.12] (decisions 263–265, 268–269) As built in `schema.gql`: the PPN state of a document (a purchase or freight bill; for a `pembalikan` row the one it reverses) is the same in every view: `status_ppn_masukan` gains **`dibalik`** for a reversed document and its `pembalikan` row (neither credited nor awaited); otherwise **`tanpa_ppn`** for a document with no PPN (the standing faktur's `ppn`, without one the document's `ppn` or a freight bill's `ppn_tertera`, is 0), never awaited nor decided (decision 268), unless a decision is active: then the decision's `jenis`, and `perlu_keputusan` true (decision 274); otherwise `dibebankan` (active decision), `biaya` (`kredit_efektif` false), `dikreditkan` (standing faktur, as `_faktur_berlaku`) or `menunggu_faktur` with `umur_hari = today − tanggal_nota` (`tanggal_tagihan`); `perlu_keputusan` = not reversed, with PPN, no active decision, and `PKP_TANGGAL_BEDA` on the standing faktur, or (a PKP supplier's purchase with PPN) `pkp_pembeli` unlike the `pkp` of the settings row now in force on `tanggal_nota` (a freight bill with PPN: `ppn_dikreditkan` unlike the supplier's `pkp` now AND that row's `pkp` AND `ppn_ongkir_dikreditkan`; decision 269), or `menunggu_faktur` for more than 60 days; `beda_pkp` carries the first two reasons. `VLaporanPembelian` gives `sisa_utang` NULL and `ongkir` 0 on a `pembalikan` row, and `keputusan_ppn` as four columns (`keputusan_ppn`, `_jumlah`, `_tanggal`, `_alasan`). `VLaporanPembelianBaris` has rows for `pembelian` rows only (dated by the purchase; a reversal writes no lines) and adds `ongkir` (Σ active `bagian`). `VLaporanOngkir` repeats the bill's columns on each line with `baris_ke` (a bill's totals: `baris_ke` 1), and a `pembalikan` bill mirrors the reversed bill's lines with `bagian`, `ongkir_satuan` and `pembulatan_nilai_baris` negated, so a period's Σ `bagian` = Σ `nilai_dibagi` of its bills. The cost rows "PPN masukan dibebankan" (+) and "dikreditkan kemudian" (−) are the view `VKeputusanPpn` (decision 264). Status, faktur, decision, `sisa_utang`, active freight (`ongkir`, `ongkir_satuan`, `modal`) and `qty_sisa` are read now; the money columns are each row's own. Queries (class pembelian): `LaporanPembelian`, `LaporanPembelianBaris`, `LaporanOngkir`, `LaporanKeputusanPpn`, each `$dari, $sampai` on `tanggal` with `$dokumenDari, $dokumenSampai` on the document date and the filters as optional variables; no owner-only part (8.4 table: purchases show cost to the pembelian class).

**Laporan piutang dan hutang.** Customers: `VPiutangUmur` = `VTagihanTerbuka` (8.3) with `umur_hari = today − jatuh_tempo` and the bucket `belum`, `1-30`, `31-60`, `61-90`, `>90`; Piutang awal rows marked and reported apart (proposal 5); a later batch (2.3.13) appears from its load on like the first, with its own `tanggal_asal` [rev 3.3]; rows with `dimuat_kemudian` are marked "dimuat kemudian" with their load date and batch number and totalled apart per store, so the consultant sees what was added to the opening position after it was signed [rev 3.3 review]. Suppliers (class pembelian, 8.1): `VUtangSupplier` one row per bill: `toko_id, supplier_id, supplier_nama, jenis ('pembelian'|'ongkir'), tagihan_id, nomor, tanggal_dokumen, jatuh_tempo, total, dibalik (bool), dibayar (Σ alokasi), sisa, lewat, umur_hari`, with `sisa` exactly `_sisa_utang` (4.8); `VSaldoSupplier` per store and supplier: `utang (Σ sisa > 0), kredit (Σ sisa < 0), lewat`. The old store's 2026 supplier debts are not in it (consultant Q11); once Q11 is answered, `utang_awal` rows are added here (12.3 #28) [rev 3.3].

[rev 3.12] (decision 266) As built: `VPiutangUmur` is the SQL of `VTagihanTerbuka` with `pelanggan_kode`, `pelanggan_nama` (read now), `umur_hari = today − jatuh_tempo` and `kelompok_umur` `belum` (`umur_hari <= 0`), `1-30`, `31-60`, `61-90`, `>90`. Query `PiutangUmur` (class laporan) lists the bills open now, so it has no date range; `$pelanggan`, `$jenis`, `$kelompokUmur` and `$dimuatKemudian` are optional.

**Laporan pengeluaran** [rev 3.1, review R-E11: version 3 put bank-out rows, prive and supplier payments, which reveal purchase cost, in a view every CV member could read]. `VLaporanPengeluaranNilai` (pemilik): every `mutasi_uang` row with `jumlah < 0` except `setor_bank`, plus the positive `bayar_supplier` reversals as negatives of negatives: `toko_id, tanggal, waktu, tempat, sesi_kas_id, jenis, jumlah (as a positive amount out), catatan, dibuat_oleh, persetujuan_id, retur_toqoo, utang_supplier_lama, kategori_biaya (newest kategori_mutasi_uang row, Phase 3), supplier_nama (bayar_supplier only)`. Filters: date range, jenis, tempat, kategori. Totals per jenis and per category; `utang_supplier_lama` and `retur_toqoo` rows totalled apart. `VLaporanPengeluaran` (laporan): the same columns, limited to `tempat 'laci'` and to the kinds a cashier enters or sees in the closing anyway (`biaya, pembelian_tunai, pengembalian, komisi_dibayar, kas_keluar_lain`), so neither `bayar_supplier`, `prive` nor any bank-account row; no `supplier_nama`.

[rev 3.12] (decision 267) As built: both views also carry `mutasi_uang_id`, `nota_id`, `nomor_nota` (a refund of a nota) and `kategori_biaya_id` next to `kategori_biaya` (the category's name, read now; NULL with no category or a removed one); `jumlah` is the amount out (`−mutasi_uang.jumlah`), so the row of a reversed supplier payment is negative, on its own date. Queries: `LaporanPengeluaran` (laporan) and `LaporanPengeluaranNilai` (pemilik, adds `$tempat`), each `$dari, $sampai` on `tanggal` and `$jenis`, `$kategori` optional.

**Input PPN for the consultant** (`VPpnMasukan`, class pajak) [rev 3.1, review R-F12]: per purchase and freight bill of the store: `toko_id, jenis_dokumen, dokumen_id, supplier_nama, supplier_npwp, nomor_nota, tanggal_nota, nomor_faktur, tanggal_faktur, dpp_faktur, ppn_faktur, ppn_dihitung, faktur_diterima, status_ppn_masukan, keputusan_ppn, perlu_keputusan`. No `dasar_biaya`, `biaya_satuan`, freight share, modal or stock value. Filters: date range on `tanggal_faktur` or `tanggal_nota`, status.

[rev 3.12] (decisions 263, 265) As built: `VPpnMasukan` also carries `supplier_id`, `tanggal` (posting), `keputusan_ppn_jumlah`, `_tanggal`, `_alasan` and `umur_hari`; `nomor_nota` / `tanggal_nota` hold a freight bill's `nomor_tagihan` / `tanggal_tagihan`; reversed documents are listed with status `dibalik`. Query `PpnMasukan` (class pajak): `$dari, $sampai` on `tanggal_nota`, optional `$fakturDari, $fakturSampai` on `tanggal_faktur` and `$statusPpn`. `PerluKeputusanPpn` (pemilik) reads purchases (`vLaporanPembelians`) and freight bills (`vLaporanOngkirs`, `baris_ke` 1).

**Cek faktur pajak** (`VCekFaktur`, class pajak) [rev 3.48] (decisions 332-335): one row per active purchase (`jenis 'pembelian'`, not reversed) of a supplier that was PKP at entry, and per active freight bill (`jenis 'ongkir'`, not reversed) whose ekspedisi is PKP now, or that shows PPN (`ppn_tertera > 0`); either kind also when it has a standing faktur. Reversed documents are not listed. Columns:
- the document: `toko_id`, `jenis` (`pembelian` | `ongkir`), `dokumen_id`, `nomor` (`nomor_nota`; a bill's `nomor_tagihan`), `tanggal_dokumen` (`tanggal_nota`; `tanggal_tagihan`), `tanggal` (posting), `supplier_id`, `supplier_nama`, `supplier_npwp` (the supplier's current NPWP);
- the invoice as computed at entry: `dpp_invoice` (`dpp_nilai_lain`; NULL on a bill), `ppn_invoice` (`ppn`; a bill's `ppn_tertera`), `total_invoice` (`total`; a bill's `jumlah`);
- the standing faktur as typed (NULL while none): `faktur_masukan_id`, `nomor_faktur`, `tanggal_faktur`, `npwp_penjual`, `dpp_faktur`, `ppn_faktur`;
- the differences of `_selisih_faktur` (4.6; NULL while no faktur): `npwp_beda`, `selisih_dpp`, `dpp_beda`, `selisih_ppn`, `ppn_beda`, `faktur_setelah_invoice`, `ada_selisih`;
- `status`: `menunggu_faktur` (no standing faktur), `belum_dicek` (no check on that faktur row), `cocok` or `beda` (the newest check on it);
- that check: `cek_id`, `cek_catatan`, `cek_ada_selisih` (what the checker saw), `cek_oleh` (uid), `cek_oleh_nama` (`pengguna.nama`), `cek_pada`.
No `dasar_biaya`, cost, freight share, modal or stock value.

**The screen "Cek faktur pajak"** [rev 3.48] (menu item and page title "Cek faktur pajak"; owner, admin where `admin_penuh`, and the consultant read only):
- Two tabs, "Supplier" (`jenis 'pembelian'`) and "Ekspedisi" (`jenis 'ongkir'`), over the store and date range chosen.
- [rev 3.48] (decision 336) The period control has the option "4 bulan terakhir": this month and the 3 months before it (on `tanggal`, WIB). It is the usual window in which a faktur masukan can still be credited (UU PPN art. 9(9): in the tax period of the faktur or at the latest 3 periods after it; the consultant confirms).
- Each row shows its status as "Menunggu faktur", "Belum dicek", "Cocok" or "Beda", and three column groups: "Invoice" (number, date, DPP, PPN, total), "Faktur pajak" (number, date, NPWP, DPP, PPN) and "Selisih" (NPWP, DPP, PPN, date; a difference is marked).
- A row with a standing faktur has the buttons "Tandai cocok" and "Tandai beda" and the field "Catatan" (the owner and the admin only). When the row has a difference (`ada_selisih`) or "Tandai beda" is chosen, the field is required and shows the hint "Isi catatan: faktur ini berbeda dengan invoice." The device's check is a convenience; the database refuses with `ALASAN_WAJIB` all the same.
- `FAKTUR_SUDAH_DIGANTI` reloads the list.
- The admin's home page shows two tiles for the store: "Faktur belum dicek" (rows with `status 'belum_dicek'`) and "Menunggu faktur" (rows with `status 'menunggu_faktur'`).
- [rev 3.48] (decision 336) Both tiles count the "4 bulan terakhir" window above and show the total; under it the links "Supplier: <n>" and "Ekspedisi: <n>" (the rows of each tab; a link only when n > 0, plain text otherwise) open the screen on that tab, with that status and the period "4 bulan terakhir".
- [rev 3.48] (decision 336) The consultant, where class pajak lets it read, has the menu item "Cek faktur pajak": the same screen, read only (no buttons, no "Catatan" field).
- [rev 3.48] (decision 336) A faktur's cancellation ("Batalkan faktur" on the Pembelian page and on this screen) sends the `faktur_masukan_id` of the faktur shown, so a faktur replaced in the meantime is refused `FAKTUR_SUDAH_DIGANTI`, not cancelled unseen.

**Laporan stok opname.** `VLaporanOpname`: per count `toko_id, stok_opname_id, judul, jenis, lengkap, area, status, dimulai_oleh, dimulai_pada, ditutup_pada, disetujui_oleh, disetujui_pada, jumlah_barang, jumlah_selisih`; `VLaporanOpnameBaris`: per approved item (from `hasil_opname`: what was approved, never recomputed) `kode, nama, qty_hitung, waktu_acuan, qty_sistem, selisih, sumber`, and per area `penghitung, diterima_pada` from the effective `baris_hitung` rows; `VLaporanOpnameNilai` (pemilik) adds `nilai_selisih` and the totals plus and minus. The printed report carries the approver and a signature line (9B-25).

[rev 3.12] (decisions 271–273, 275) As built in `schema.gql`: `VLaporanOpname` adds `catatan`, `tanggal`, `dimulai_oleh_nama`, `disetujui_oleh_nama`, `tanggal_disetujui`, `dibatalkan_pada` and `alasan_dibatalkan`; `jumlah_barang` and `jumlah_selisih` are NULL until approved (`jumlah_selisih` also for `awal`). `VLaporanOpnameBaris` is one row per `hasil_opname` row with `ada_selisih`, `penghitung` as written, and the per-area figures in `rincian_area` (`{area, qty, penghitung, diterima_pada}`, `hasil_opname.rincian_area` as the approval wrote it, decision 275: a link withdrawn later changes nothing). `VLaporanOpnameNilai` adds `nilai_selisih` and the count's `nilai_plus`, `nilai_minus`, `nilai_selisih_opname`, repeated per row. Queries: `LaporanOpname` (laporan; `$dari, $sampai` on `tanggal`, `$status`, `$jenis`), `LaporanOpnameBaris` (laporan) and `LaporanOpnameNilai` (pemilik), both `$dari, $sampai` on `tanggal_disetujui` with `$opname`, `$barang`, `$kategori`, `$sumber`, `$adaSelisih`.

**Supporting views for the rev 3 screens** (class pemilik, 8.2; `VKasPembelianTunai` class pembelian, rev 3.1):

| View | Columns | Source |
|---|---|---|
| `VKasPembelianTunai` | `toko_id, mutasi_uang_id, tanggal, jumlah (positive), catatan, dibuat_oleh, dikaitkan, sisa` | `mutasi_uang` `jenis 'pembelian_tunai'` minus Σ `alokasi_utang_supplier` `sumber 'kas_tunai'` |
| `VStokOpname` | `toko_id, stok_opname_id, jenis, lengkap, area (text), judul, tanggal, dimulai_pada, status, jumlah_tautan, jumlah_baris` | `stok_opname` + newest `kejadian_opname` (2.3.40) |
| `VTinjauOpname` | `toko_id, stok_opname_id, barang_id, kode, nama, qty_hitung, waktu_acuan, qty_sistem_saat_itu, selisih, stok_sekarang, nilai_perkiraan, area, penghitung, waktu_disesuaikan, tidak_dihitung`; rev 3.1: `terjual_di_antara` (qty), `tidak_dihitung_ulang` (areas a recount link did not resend), `dari_tautan_ditarik` (rows of withdrawn links, shown, not counted), `dikirim_dari_ponsel_lain`; [rev 3.10] `dicatat_setelah_hitung` (bool, decision 242), `status_area` (`[{area, status: 'dihitung' | 'belum'}]` in the count's order, the same on every row; decision 247) | `_baris_hitung_berlaku` (4.9), `_stok_pada`, and for `lengkap` counts the items with stock and no row; `nilai_perkiraan` = `_nilai_fifo_pratinjau` for minus and `_biaya_terakhir` for plus, the same functions the approval uses (4.9 step 5). Every function it calls is on the writer allowlist (4.1) |
| `VTautanHitung` | `toko_id, stok_opname_id, tautan_hitung_id, nama_penghitung, area, hitung_ulang, ikat_ponsel, dibuat_pada, dibuka_pada, dipakai_pada, ditarik_pada, kedaluwarsa_pada, jumlah_baris`; rev 3.1: `berlaku` (the `_cek_tautan` step 3 conditions evaluated on the row and `_status_opname` at `now()`, no lock; `_cek_tautan` itself locks and is not on the writer allowlist), `dikirim_dari_ponsel_lain` (`perangkat_kirim_hash <> perangkat_hash`, as a boolean only) | `tautan_hitung`; **no** `kode_hash`, `perangkat_hash` or `perangkat_kirim_hash` column [rev 3.21] (decision 291) `diketik_di_pc` (`penghitung_uid IS NOT NULL`: a PC call of 4.9 `kirim_hitung_pc`) |

**Cost.** Each view reads ledgers with the 2.4 indexes (`mutasi_stok_barang_tanggal_idx`, `penyelesaian_stok_barang_tanggal_idx`, `mutasi_uang_toko_tanggal_idx`). `beban.mjs` (11.1) adds `EXPLAIN (ANALYZE, BUFFERS)` of each report over a synthetic year; the budget for a report query is 2 s (a report is not on the till's path) [Open 12.3 #21].

### 8.5 The cashier's item search [rev 3.2; rev 3.4 search fixes]

The owner's request (7 Dec): "like Toqoo: each cashier types items, it automatically and instantly gives lists of items based on what is typed, realtime". His answers: no barcode scanner; cashiers type item **names** and similar items should show up; recent items and favourites are fine. The defaults already told to him, built here: results on every keystroke, best match first; words in any order ("putih hpl" finds "HPL Putih Doff"); parts of words ("ply 9" finds "Plywood 9 mm"); search by name, by item code and by the old Toqoo name; keyboard only; each result shows unit, price for the customer's tier and stock; the device keeps a copy of the catalogue, downloaded at sign-in and kept fresh in the background; cashiers never receive harga modal or nilai stok.

The search runs **on the device**, over its copy of the catalogue, with the pure package `packages/cari` (1.1; API in 8.5.3). The database is not asked per keystroke: a round trip to Jakarta per character would be slower than typing, and "devices ask, the database decides" already says the copy is for display only. Prices and stock are decided again by `simpan_nota` (5.3), whatever the copy showed.

#### 8.5.1 The device copy

- **Source.** `KatalogKasir` (8.2), class operasional (8.1), one call per member store whose selling has started (`toko.aktif` and `mulai_jual <= today`), paged by 1,000 rows (`$batas` 1,000, `$lewati` 0, 1,000, …) because the largest `limit` SQL Connect accepts is not known yet [Open 12.3 #6]. One row per selling unit, inactive ones included (the device drops them; rev 3.2 review fix, 8.2), from `VKatalog` (8.3): `barangId, satuanJualId, kode, nama, kategori, merek, satuanDasar, tebalMm, ukuranLembar, satuan, isi, urutan, aktif, hargaStandar, hargaTukang, hargaLangganan, stokDasar, stokMinimum, qtyPecahanBoleh, kodeToqoo, namaToqoo, diubahTerakhir` [rev 3.4: `qtyPecahanBoleh` added, the cart's check of 8.5.5; `kodeToqoo` is still returned but the device no longer reads it, decision 140; rev 3.19: `merek`, decision 289]. The store is the query's `$toko` (every row of a call belongs to it; an item belongs to one store, 2.3.7), so "stock per store" is the row's `stokDasar` in that store. Changes since the copy come from `KatalogKasirSejak` (8.5.2).
- **No cost.** `VKatalog` has no cost column, and 8.1 forbids one in any operasional read (exact field list for the two catalogue queries, a named deny-list for every operasional query, answer scan; 10.4). Harga modal, biaya, nilai stok and margin stay in `VStokNilai` and the reports (pemilik class). The copy therefore holds nothing a cashier may not see on the screen.
- **Old Toqoo name.** `barang` has no such column (2.3.7); `barang_toqoo` (2.3.8) holds the Toqoo IDs. [Builder decision, 12.2 #107] One nullable column `barang_toqoo.nama_toqoo` (≤ 100) is added rather than a column on `barang`, because one item may merge several Toqoo items, each with its own old name; it is filled by `impor_barang` from Toqoo's product export (4.5, optional `toqoo` rows), and stays NULL until then (the search then uses name and code). The view returns all codes and all names of an item, one per line (`kodeToqoo`, `namaToqoo`); the search splits `namaToqoo` [rev 3.4: Toqoo IDs are not searched, decision 140; after the fresh start nobody types them, and on the owner's list their digits only added noise to number queries].
- **Kept on the device** in IndexedDB, per project and store, **not per user** [rev 3.2 review fix; 12.2 #122]: every member of a store receives the same rows from an operasional query, so a shared counter PC with several cashiers (and the PIN take-over of 12.3 #13) keeps one copy per store instead of downloading about 1 MB again at every change of cashier. Stored: the rows, the newest `diubahTerakhir` seen, the app version that loaded it, and the device time of the last successful full load and of the last successful refresh. A signed-in user uses only the copies of the stores in their `SiapaSaya` memberships; a copy of a store that is not in the memberships of the user signing in is deleted at that sign-in (it holds only what every member of that store sees, prices and stock, so it may stay on the device between a sign-out and the next sign-in). At sign-in or take-over, a copy younger than 12 hours from the same app version is refreshed with `KatalogKasirSejak`, not reloaded. A reload of the page or a short loss of the connection starts from it. Recents and favourites are separate and stay per user (8.5.4).
- **Size** [measured on the synthetic catalogue, `kinerja.test.ts`]: 1,200 items with 1 to 2 selling units each give 2,223 rows; as JSON with the field names above, about **1,050 KB raw** (≈ 480 bytes per row) and **125 KB gzip**. For 5,000 items about 4 times that. Whether SQL Connect compresses responses is [Not checked] (12.3 #27); either way it is three requests at sign-in and once a day, and the refreshes of 8.5.2 carry only changed rows.
- **What the search indexes per item** (rows grouped by `barangId`): `id` = barangId, `kode`, `nama`, `tokoId` = the call's `$toko`, `namaLain` = the lines of `namaToqoo`, `teksTambahan` = `kategori`, `ukuranLembar` and `tebalMm` + " mm", `aktif` = whether any unit of the item is active. [rev 3.4] `ItemCari` has no `kodeLain` field any more, so a caller cannot pass the Toqoo IDs by mistake (a row type that carries them is accepted; the extra field is ignored). Exactly one `ItemCari` per `barangId`: `buatIndeks` refuses a repeated id (`RangeError`), so passing one row per selling unit by mistake fails loudly instead of listing an item several times. The **default unit** is the active unit with the lowest `urutan` (normally the base unit, `isi` 1).

#### 8.5.2 Freshness

- **Decision** [Builder decision, 12.2 #108]: **polling** `KatalogKasirSejak` while the Kasir screen is open, not SQL Connect realtime.
  - SQL Connect does have realtime: `subscribe()` on a query reference, with refresh signals implicit for single-row lookups by key and explicit through `@refresh(every: …)` or `@refresh(onMutationExecuted: {operation, condition})` for lists, joins, aggregates and native SQL [Checked: Context7, firebase.google.com/docs/sql-connect/realtime and the `@refresh` directive reference; the installed `@firebase/data-connect` 0.7.4 of `firebase` 12.19.0 exports `subscribe` and has a stream transport]. It is not used for the catalogue in Phase 1 because: (1) a refresh re-runs the subscribed query and the subscriber receives its new result, so a subscription on `KatalogKasir` would resend the whole catalogue page (about 480 KB) per change per device, and on `KatalogKasirSejak` the subscribed `$sejak` is fixed, so its result only grows; (2) `onMutationExecuted` names SQL Connect mutations, and stock and prices change through the generic action operations of routes A and B (a CEL `condition` on `mutation.variables.aksi` and `toko` can narrow the signal to catalogue-changing actions [Checked: Context7, sql-connect/realtime and the `@refresh` directive reference: conditions such as `mutation.variables.roomId == request.variables.roomId`]) and through route C and the pipeline tools, which do not pass through a SQL Connect mutation at all; (3) the feature is recent [Not checked: its release date] and unproven on the emulator here; it also needs `clientCache` in `connector.yaml`, without which the server sends no updates [Checked: Context7, sql-connect/realtime] (1.2). The web SDK's own cache is memory only [Checked: Context7, sql-connect/web-sdk], so the IndexedDB copy (8.5.1, decision 116) stays the app's own either way. Realtime for a tiny "something changed" signal is tried in the trial [Open 12.3 #26]; polling stays the fallback either way.
  - Cost: SQL Connect bills per operation, not per row; on Blaze the first 250,000 client operations a month are free, then $0.90 per million; network egress is free up to 10 GiB a month, then billed at Google Cloud's internet data transfer rate [Checked: Context7, firebase.google.com/docs/sql-connect/pricing].
- **When the device asks.** `$sejak` = the newest `diubahTerakhir` in the copy **minus 5 minutes**. The overlap covers a transaction whose `ctx.waktu` (its start) is older than a row already seen but which committed later; rows that come again simply replace themselves. Asked:
  - every **60 s** while the Kasir screen is visible (`document.visibilityState === "visible"`) and online;
  - at once when the screen becomes visible or the window gets focus, if the last ask was more than 15 s ago;
  - at once after an `ok` answer of any of the device's own actions that writes `mutasi_stok`, `harga`, `barang`, `satuan_jual` or `barang_toqoo` (`packages/kontrak` marks them `ubahKatalog: true`: `simpan_nota`, `simpan_keranjang`, `simpan_nota_kertas`, `koreksi_nota`, `batalkan_nota`, `sesuaikan_stok`, `ubah_harga`, `simpan_barang`, `impor_barang`, the purchase actions `simpan_pembelian`, `koreksi_pembelian`, `batalkan_pembelian` and the opname approval `setujui_opname`), and after the refusals below.
  - a **full reload** (`KatalogKasir`) instead: at the first sign-in on the device for that store (no copy yet), when the copy's last full load is older than 12 hours or is from an earlier app version, when a `KatalogKasirSejak` answer is full (1,000 rows, for example after an import), and from the "Muat ulang katalog" button.
  - The 5-minute overlap assumes no write transaction runs longer than 5 minutes, and rows written with a shifted time on the practice copy are never returned (8.3, note on `diubah_terakhir`).
- **Applying an answer.** Each row replaces the copy's row with the same `satuanJualId`; a row with `aktif false` removes that unit, and an item with no active unit left leaves the search. The search index (8.5.3) is rebuilt only when a searchable field changed (`nama`, `kode`, `kategori`, `ukuranLembar`, `tebalMm`, `namaToqoo`, `aktif`; rev 3.4: not `kodeToqoo`); prices and stock are read from the copy when a row is drawn, so the usual answer (a few stock changes) costs no rebuild. [rev 3.2 review fix] **How a rebuild stays off the keystroke path:** the new index is built while the old one keeps answering every keystroke, then swapped in one assignment (the visible list is re-searched with the new index at the next keystroke, or at once if the box is idle). The build starts when the cashier is not typing (`requestIdleCallback`, or after 1 s without an `input` event, at most 10 s after the change); above 5,000 items it runs in a Web Worker and the index is rebuilt there from the rows. `buatIndeks` is synchronous: measured 18–26 ms for 1,200 items, 64–87 ms for 5,000 and about 330 ms for 20,000 (larger vocabulary; this container, 8.5.6); with the JIT off the review measured 62 ms at 1,200 and 309 ms at 5,000, so on a slow PC a build during typing would freeze input for a frame at 1,200 items and for a noticeable 0.1–0.3 s above 5,000.
- **Requests per day** (12-hour day, about 100 saves per device, a few dozen focus changes): about 720 timed asks + 100 after saves + 50 on focus ≈ **870 per device and store**. [rev 3.14, decision 284] Both stores sell from the first selling day, so from the start (two stores, each device asks for both) 3 devices make about **5,200 a day (157,000 a month)** (before: CV only until 31 Jan, about 2,600 a day, 78,000 a month). The app's other operations (saves, the print list and its live updates, customer search, `SiapaSaya`) are not counted here; any excess over the free 250,000 costs $0.90 per million, cents a month at this volume. **Egress** [review estimate, Not measured]: full loads about 0.2 GB a month; polls re-send each changed row about 5 times because of the overlap, about 25 KB per busy-hour poll, about 1–2 GB a month uncompressed for 3 devices; both under the free 10 GiB [Checked: Context7, sql-connect/pricing]. On the database, each ask computes the store's view once (budget 100 ms, `beban.mjs`, 8.3).
- **What the cashier sees.** By the search box, the age of the copy (device clock since the last successful ask): up to 3 minutes nothing; over **3 minutes** a small grey badge `Data 4 mnt lalu`; over **15 minutes** an amber badge `Data lama (35 mnt) – harga & stok bisa berubah`, next to "Tidak ada koneksi" when offline. Searching and filling the cart still work; saving decides.
- **When saving finds a difference** (the database re-reads prices and stock, 5.3):
  - `HARGA_BERUBAH` (Appendix A, "Harga berubah, muat ulang"; `rincian.baris` gives each line's price): the device asks `KatalogKasirSejak` at once, puts the database's prices on the cart lines, marks the changed lines and the new total, and the cashier presses Simpan again with the **same key** (5.3 step 12).
  - `STOK_TIDAK_CUKUP` (only on a store with `stok_minus 'blokir'`): ask at once, show that line's stock in red; the cashier lowers the quantity or removes the line. With the default `stok_minus 'peringatan'` the nota is saved and `STOK_MINUS` is shown as a warning.
  - `BARANG_NONAKTIF`, `SATUAN_TIDAK_VALID`, `HARGA_TIDAK_ADA`: ask at once; the line is marked and the item may have left the search; the cashier removes or changes the line.
  - The total the device shows and sends as `total_tampil` is computed with `packages/hitung` from the copy's prices, so a price difference that changes the total surfaces as `HARGA_BERUBAH` (5.3 step 12); two line changes that cancel out, or one hidden by rounding, save without it, at the database's line prices. Either way the saved nota carries the database's prices, which the printed nota shows.

#### 8.5.3 Matching and ranking (`packages/cari`)

API (TypeScript, no DOM, no dependencies; `packages/cari/src/index.ts`):
```ts
buatIndeks<T extends ItemCari>(items: readonly T[], opsi?: { sinonim?: string[][] }): IndeksCari<T>   // RangeError on a repeated id
cari<T>(indeks, teks: string, opsi?: { terbaru?: string[]; favorit?: string[]; frekuensi?: Record<string, number>;
        batas?: number /* 30 */; toko?: string[] }): { hasil: { item: T; tingkat: "kode"|"persis"|"awalan"|"sebagian"|"mirip"|"favorit"|"terbaru";
        favorit: boolean; terbaru: boolean; perkiraan: boolean; sorot: { bidang, ke, mulai, akhir }[]; bidangLain: Bidang[] }[];
        jumlahCocok: number; jumlahSetara: number; perkiraan: boolean; kata: string[]; qty: string | null }
normalisasi(s), tokenkan(s), kompak(s), kompakBertanda(tokens), tanpaNolDepan(t), kataKueri(teks), pisahQty(teks), aliasUkuran(t), aliasAngka(t),
bentukAngka(t), kataIndeks(tokens, kode), jarakAwalan(q, w, batas, mulai?, hurufSaja?)
riwayatKosong(), bacaRiwayat(json), catatPakai(r, barangId), ubahFavorit(r, barangId)
ItemCari = { id, kode, nama, tokoId?, namaLain?: string[], teksTambahan?, aktif? }   // rev 3.4: no kodeLain
```
- `cari()` takes the **quantity prefix** off first (`pisahQty`, 8.5.5) and returns it as `qty`; the rest of the text is searched. So `5*lem kuning` gives the list of `lem kuning` with `qty "5"`, and `5*` alone gives the favourites and recents [rev 3.2 review fix: the web no longer has to remember to call `pisahQty` first].
- `sorot` gives the parts of `nama`, `kode` or an old name (`ke` = which one) to highlight, as `[mulai, akhir)` positions in the original text. `bidangLain` lists the fields other than `nama` and `kode` (`namaLain`, `teksTambahan`) that some query word was found **only** in; the row shows exactly those (8.5.5), so a row found through the old Toqoo name or the kategori says why. Both are worked out when first read, so only drawn rows pay for them.
- [rev 3.4] `perkiraan` (on each row and on the answer) marks the rows of the letter-slip fallback below: nothing matched the text itself. `jumlahSetara` is how many matched items are as good as the first row by ranking rules 1–4 (the rest of the order is use and name order); it drives the "N barang cocok" hint of 8.5.5. Both are 0/false for an empty query.
- Options a caller may get wrong are guarded: a `batas` that is not a number, or NaN, means 30 (Infinity means every match; a negative one means none); a use count that is not a finite number, or is inherited rather than the object's own key, counts as 0.

**Normalisation** (the same for item fields and for what is typed; `normalisasi("Ｐｌｙ 9MM") = "ply 9 mm"`):
1. Each character is folded: Unicode NFKD, combining marks removed, lower case ("Kréém" → "kreem").
2. Tokens are: sizes, fractions, numbers, letter runs; everything else (punctuation, dashes, brackets, inch marks, any number of spaces) only separates.
3. A number is digits with one optional decimal part; a decimal comma becomes a point ("0,8" → "0.8"). A **fraction** "1/2", "3/4" is one number token [rev 3.2 review fix: "paku 1/2" used to read as 1 and 2].
4. A **size** is numbers joined by `x`, `X`, `×` or `*`, with or without spaces: "1220x2440", "122 X 244", "122 × 244" → one token "1220x2440" / "122x244".
5. A number and the letters touching it are separate tokens: "9mm" → "9" "mm"; "PLY009" → "ply" "009".
6. Index aliases (item side only):
   - a size's parts ("1220x2440" also indexes "1220", "2440");
   - a sheet size in the other unit when every part has 3 digits (cm, "122x244" → "1220x2440") or 4 digits ending in 0 (mm, "1220x2440" → "122x244"), because this trade writes sheet sizes both ways ("4x8" in feet is left alone);
   - a size written with units ("20cm x 4m", "20 cm x 4 m") also indexes "20x4" (and its other-unit form); its lone "x" is not indexed, so "x" typed alone does not find every such item;
   - [rev 3.2 review fix] **value-equal numbers** (`bentukAngka`, `aliasAngka`): an Indonesian thousands point ("1.220" also indexes "1220", "Lem 1.000 gr" is found by "1000"; 1–3 digits not starting with 0, a point, exactly 3 digits), trailing decimal zeros ("1,50" → "1.5", "1,0" → "1"), the same for each part of a size ("1.220 x 2.440" → "1220x2440", then "122x244"), and leading zeros of a measurement, a number followed by a unit word ("Plywood 09 mm" → "9"). The `kode` field keeps its zeros ("HPL-0001"), or "1" would find every code;
   - [rev 3.4, decision 148] **a whole number with leading zeros in a name, old name or `teksTambahan`** (not all zeros; `tanpaNolDepan`) also indexes the number without them, marked: "TK 048 AB" is found by "tk 48", "S-KR 0703" by "703", "TK 001 AB" by "tk 1 ab". Such a match counts one step below the same match on the number as written (tiers `PERSIS_NOL`, `AWALAN_NOL` in the table below), so the zeros never push a plainly written number down. [rev 3.4 review, decision 157] This holds for a measurement too: "09 mm" is still found by "9" (its alias since rev 3.2), one step below a name that says "9"; before the review a number followed by a unit-like letter kept its plain alias at full rank, so "TK 014 G" (G read as gram) ranked `PERSIS` for "tk 14" and every other "TK 014 …" one step lower. A typed number with leading zeros (query side, below) matches a name number with other zeros the same way: "tk 01 ab" finds "TK 001 AB" as `PERSIS_NOL`.
7. Query side:
   - a lone "x" right after a number joins it ("1220 x" → "1220x"), so a size being typed keeps matching;
   - trailing decimal zeros are dropped ("hpl 1,00" → "1");
   - [rev 3.4 review, decision 159] a whole number typed with leading zeros ("01", "007") also matches a name number that is equal once both lose their zeros ("001", "07"), as `PERSIS_NOL`; it is never read as the start of a longer number ("007" does not find "071"), and its own form as typed still matches as before ("01" starts "0101");
   - a "2" typed right after a letter word of 3+ letters repeats the word, the Indonesian shorthand ("abu2" → "abu abu", "kupu2" → "kupu kupu") [rev 3.2 review fix]. The price: "plywood2" also reads as "plywood plywood" (a space keeps the number: "plywood 2");
   - at most 8 query words are used;
   - text with no letter or digit (spaces, punctuation, emoji) counts as empty.

**Every query word must match a word of the item** (in `nama`, `kode`, an old name or `teksTambahan`), apart from the two code rules after the table (a code typed joined, the letter-slip fallback). The one exception is a **soft** word: a unit right after a number (`mm, mili, milli, cm, senti, m, meter, mtr, ml, l, lt, ltr, liter, kg, g, gr, gram, ons, inch, in, inc, inci, inchi, dim`; "mili", "senti" and "dim" (inch) as said at the counter, rev 3.2 review fix), so "plywood 9mm" also finds "Plywood 9 Meranti" and "paku 2 dim" finds "Paku 2 inch"; when it does match it still adds to the score. A query word's match with an item word, best first:

| Tier | Rule | Applies to |
|---|---|---|
| `PERSIS` (6) | equal (a one-letter query word that equals a one-letter item word counts as `AWALAN`, so "w" puts "Wall Panel" before "HPL … W") | all |
| `PERSIS_NOL` (5) [rev 3.4] | equal to a name number once its leading zeros are dropped ("48" ~ "048"; [rev 3.4 review] also a typed number with zeros, "01" ~ "001", and a measurement's zero-dropped alias, "9" ~ "09 mm") | numbers |
| `AWALAN` (4) | the item word starts with it; "08" also matches "0.8" (and starts of it), the cashier's short form of 0,8 mm | all |
| `AWALAN_NOL` (3) [rev 3.4] | a name number without its leading zeros starts with it ("4" ~ "048"); only for a typed number without leading zeros | numbers |
| `SEBAGIAN` (2) | the item word contains it | letter words of 3 or more characters, against letter item words |
| `MIRIP` (1) | (a) optimal-string-alignment distance (insert, delete, change, swap of two neighbours; each 1) to the item word's best prefix within **1 edit for 4–7 letters, 2 edits for 8 or more**, none below 4, and the item word has the **same first letter**, or the first two letters are swapped ("lpywood"), which uses one of the edits; (b) a query word of 2+ letters **without vowels** (a, i, u, e, o) that starts the item word's consonant skeleton (vowels dropped, repeated letters merged: kuning → kng, putih → pth, laci → lc) and shares its first letter: "lem kng", "lm kuning", "hpl pth", "rl lc 45" | letter words, against letter item words |

[rev 3.4] The tiers were renumbered when the two `_NOL` tiers were added; only their order matters (`TINGKAT` in `indeks.ts`, `KODE` = 7). Numbers and sizes match only `PERSIS` or `AWALAN` (or their `_NOL` forms): "9" finds "9" and "90", never "19" or "2490"; "6x1" finds "6x1" and "6x1,5"; "1" finds "1/2". Reasons for the typo limits: product words here are short ("hpl", "lem", "pvc", "doff", "lis"); one edit on a 3-letter word would make "lem" find "hem" and "lim", while from 4 letters it catches "ptih", "plywod", "kunig", and from 8 letters "mutliplek"/"multipelk"-style double slips. The prefix form matters because the cashier is usually mid-word ("plyw" with a slip still finds Plywood). [rev 3.2 review fix] The first-letter rule removes the worst noise of a typed real word: "seng" no longer finds every Engsel (deleting the first letter), "alam" no longer finds Lampu; nearby words of the same start still match as typos ("meja" → Meranti, "list" → Liter) and are ranked last (rule 2) and divided on the screen (8.5.5).
- A word matched **only in a code** (`kode`) counts at most as `SEBAGIAN`: shop codes start with category letters ("PLY-0009"), and "ply 9" must rank "Plywood 9 mm" above every PLY-coded blockboard. Typing a **whole code** (compared without separators: "HPL-0001" = "hpl0001" = "hpl 0001") puts that item first (tier `kode`). [rev 3.4] Toqoo IDs are not searched (decision 140).
- [rev 3.4, decision 146] **A code typed joined.** Vendor codes sit inside names as several tokens ("TR K05", "TB 17 128 mm", "TR E176"), and cashiers type them without spaces: "trk05" reads as "trk" + "05" and "tb17128" as "tb" + "17128", which match no word. So when the typed text (after the quantity prefix) has letters and digits (a lone "x" of a size does not count as a letter) and is 3 or more characters without separators, each item's `nama` and old names are also read without separators (`kompakBertanda`, built with the index), and the item is admitted when the joined text starts at a **token start** there: `PERSIS` when it also ends at a token end ("trk05" → "TR K05 Polos"), `AWALAN` otherwise ("trk50" → "TR K503"). This match counts for every query word (weakest tier = that tier, sum = tier × words, source 2 in the name, 1 in an old name) and is used only when the word-by-word match failed or was weaker, so "tb17" still lists every "TB 17 …" item by its words. Codes (`kode`) are not read this way: a whole code typed is rule 1 and a code word stays capped at `SEBAGIAN`. [rev 3.4 review] The index keeps every item's joined names in one text per form (as written, and without zeros, below), so one scan finds the items that hold the typed text at all, and only those are checked for a token start; before, each item was searched on its own, which cost about 0.15 ms per keystroke on the owner's list. The highlight is the joined span mapped back to the tokens it covers ("TR", "K05"). [rev 3.4 review, decision 158] **One number into the next.** A joined text that runs over a token start with a digit on both sides (from one number of the name into the next: "tb17128" over "TB" "17" "128") is at most `PERSIS_NOL`, and only when it ends at a token end; when it stops inside that second number ("tb1712", or "tb171" against "TB 17 128 mm") the item is only a **guess**, listed as `perkiraan` (8.5.5) and only when nothing else matched, so "kt296" lists "KT 296 Putih" as an exact match and "TW KT2 96 Hitam" (kt2 + 96) one step below it. [rev 3.4 review, decision 159] **Zeros in a joined code.** Each name and old name is also read joined with its whole numbers' leading zeros dropped (`tokenTanpaNol`), and the typed text with its own numbers' zeros dropped is tried there too: "trk5" and "tk1ab" find "TR K05 Polos" and "TK 001 AB", "skr703" finds "S-KR 0703", at most `PERSIS_NOL` (`AWALAN_NOL` when it stops inside a token). A typed number that lost zeros must end where a name number ends, so "tk001" (a complete number) finds "TK 001 AB" but never "TK 016 …".
- [rev 3.4, decision 147] **A letter slipped in a code, only when nothing matched.** When the search (with the joined-code rule) finds **nothing**, the typed text has letters and digits, and it is 4 or more characters without separators, each item's `nama`, `kode` and old names read without separators are tried from every token start: the item is listed when some prefix there is within **one edit of a letter** of the text (change, drop, add or swap of letters; `jarakAwalan` with a start offset and `hurufSaja`, no string is sliced). **Digits are never edited**, so "tk001as" finds "TK 001 AB", "khh123wp" "KH 123 WP", "gkd127ss" "FKD 127 SS" and "fw38" the FR38 rails, while "tk002ab" finds no "TK 001 AB" (8.5.3 typo rules and decision 111 for digits unchanged). These rows have tier `mirip` and `perkiraan: true`; they are ranked by field (name and code before old name), then rules 5–11. The highlight covers the prefix that matched, to the token end when one of the closest prefixes ends there ("kh123p", a letter dropped, marks "KH 123 WP" whole, and "ttrk05", one added, marks "TR K05"; `jarakAwalanUjung`) [rev 3.4 review fix: an added or dropped letter used to shift the end by one]. Cost [rev 3.4 review, amends decision 147]: the index keeps, per first digit, every place a number token starts in a joined name, code or old name; the fallback visits only the places where the typed text's first run of digits occurs, tries the start within one place of where it is typed, and checks the letters before it with a cheap one-edit test before the full distance. A text that matches nothing costs p95 about 1.2–1.3 ms at 5,000 synthetic items (the 14 texts of `kinerja.test.ts`, which since the review include "qq0q" and "zz0zz": a lone "0" occurs in every zero-padded code) and 0.6–1.3 ms at 5,000 items shaped like the owner's list (private scratch); before the review the same texts cost 2.2–3.6 ms and 1.6–4.9 ms, because every item was scanned (8.5.6).
- **Synonyms** [Builder decision, 12.2 #113]: yes in Phase 1, as data. `SINONIM_BAWAAN` (`sinonim.ts`): `triplek, tripleks, triplex, plywood, multiplek, multipleks, multiplex, multi`; `plafon, plafond, plavon`; `gypsum, gipsum`; `lis, list`; `sekrup, skrup, sekerup, screw`; `engsel, hinge`; `thinner, tiner, tinner`; `papan, board`; `bungkus, bks`; `mirror, miror, cermin`; `silikon, silikone, silicone, silicon`; and the unit words `inch, inci, inchi, dim`; `mm, mili, milli`; `cm, senti` [rev 3.2 review fix: triplex, multiplex, screw, the thinner, papan/board and unit groups; rev 3.4, decision 149: multi, bungkus/bks, the mirror and silikon groups]. [rev 3.4] A member of **5 letters or fewer finds an item word only when they are equal**: "triplek" finds "MULTI 5 MM" through `multi` but never "Gergaji Multifungsi". A query word of 3+ letters that equals a member finds the others as `PERSIS`; one that starts a member ("ply") finds the others as `AWALAN`; [rev 3.2 review fix] one of 5+ letters within the typo limit of a member with the same first letter and a length within 1 ("tripek", "playwood") finds the whole group as `MIRIP`. A synonym match never counts as a direct name match (rule 4). Reason: cashiers and customers say triplek, multiplek and plywood for the same sheets, and Toqoo's names mix them; the list is a parameter of `buatIndeks`, so the owner's own list (a store setting) can replace it in Phase 2 without a code change.

**Ranking**, compared in this order (`IndeksCari.cari` packs it into one exact 53-bit number per item) [rev 3.2 review fix: rule 4 changed, rules 7 and 9 added, rules 8 and 10 changed, 11 added; 12.2 #120, #127]:
1. whole code typed (tier `kode`) first;
2. the **weakest** query word's tier (soft words left out): an item where every word matched exactly beats one with a single typo;
3. the sum of the query words' tiers;
4. **where the words matched**, summed over the query words: 2 for a direct match in `nama` or `kode`; 1 for a synonym match there, or a direct match in an old name (rev 3.4: Toqoo codes are no longer searched); 0 for a match only in `teksTambahan` (kategori, sizes) or a synonym outside `nama` and `kode`. So "triplek 9" lists Triplek, then Plywood and Multiplek 9 mm (synonym in the name), then MDF 9mm, found only because the shop's kategori "Plywood" covers MDF; before this change MDF came first by name order;
5. **favourite** (2) > **recent** (1) > neither;
6. use count on this device (`frekuensi`, capped at 4,095);
7. [rev 3.2] **the name starts with a query word** (its first word is matched, directly, by synonym or as a typo): "wall panel" lists the wall panels before "List Wall Panel WPC Penutup Ujung", "plafon pvc" the panels before "List Plafon PVC Putih", "le" the Lem items before "Engsel Lemari Kaca", "hpl p" HPL before "Cutter HPL Pisau Kait";
8. fewer words of `nama` left unmatched (a closer name: "putih hpl" puts "HPL Putih Doff" before "HPL Arsa Marmer Putih Doff"). [rev 3.2] Numbers, unit words and words of 1–2 letters are not counted, so vendor codes ("HPL TK 001 AB Putih Glossy") do not push the plain items below "HPL Postforming Putih";
9. [rev 3.2, 12.2 #127] **how many words at the start of the name the query covers without a gap** (up to 3): "putih hpl" covers 2 of "HPL Putih Doff 0,8mm" but only 1 of "HPL Postforming Putih 0,6mm", so the plain white HPL comes first even when both names leave one word unmatched;
10. name order, **natural** (numbers by value: "Plywood 1,5 mm, 6, 9, 12, 15, 18", not 1,5, 12, 15, 18, 19, 6, 9);
11. then the code without separators, then the `id`, so the order never depends on the order of the input list.

[rev 3.4] The order of the rules is unchanged. Moving rule 7 (the name starts with a query word) before rule 6 (use count) was measured on the owner's list during the 7 Dec review and was a net loss, so it was not made.
- **Result limit:** 30 shown (`batas`), with "30 dari 214" when more matched (`jumlahCocok`). Up to 64 the best rows are kept in one pass without sorting the rest; a larger limit sorts every match (the one-pass method costs items × limit: 357 ms for 15,000 rows of 20,000 items before the change, 29 ms after). A "show all" list pages through results rather than asking for a large limit.
- **Empty query** (or only spaces, punctuation or a quantity prefix): the favourites in the order they were starred, then the recents newest first, without repeats, up to 30.
- **Stores:** `toko` limits the search to the stores the device sells for now (member stores whose selling has started). [rev 3.14, decision 284] Both stores' items are searched from the first selling day, with a badge (8.5.5); before: only the CV's until 1 Feb.
- **Popularity** across the store (a "laris" rank from sales counts) would settle ties such as "putih hpl" (plain white HPL against "HPL Postforming Putih", which no name rule can tell apart) better than per-device use counts, which start empty for every cashier on every device. Not in Phase 1: it is a sales figure on cashiers' devices, an owner question (12.5 #10).

#### 8.5.4 Recents and favourites

[Builder decision, 12.2 #114] **Per user on each device, in `localStorage`** (key `pos:cari:v1:<uid>`, JSON `{versi: 1, terbaru, favorit, frekuensi}`, read with `bacaRiwayat`, which turns anything malformed into an empty or trimmed value). No table and no action in Phase 1. Reason: favourites are a typing convenience, not a record; a table would add an action, a write path and a test set for something the counter PC alone uses most of the time, and nothing in it needs to be decided by the database. The cost: a cashier who moves to a phone starts with empty favourites there (12.5 #6). Item ids are global, so one list covers both stores.
- **Recents:** the last **30** items added to a cart (`catatPakai`, called when a line is added), newest first.
- **Use counts:** per item, at most **500** items (the smallest counts are dropped, never the item just used); when one count reaches 4,096 every count is halved, so old habits fade.
- **Favourites:** at most **60**, in the order starred. A star (☆/★) at the start of every row: a click or tap, or **F2** on the highlighted row, stars or unstars it (`ubahFavorit`); the 61st shows "Favorit penuh (60)". Starred rows show ★ in every list.

#### 8.5.5 Keyboard and screen

- **Focus** is in the search box when the Kasir screen opens, after every add, after a dialog closes, and when Escape is pressed anywhere on the Kasir screen outside a dialog.
- **Search on every keystroke**, no debounce, but **coalesced to the newest text** [rev 3.2 review fix]: the `input` handler stores the text and asks for one animation frame; the frame calls `cari()` on the newest text only and draws at most 30 rows, so on a loaded CPU (where the wait for the processor, not the search, dominates, 8.5.6) the screen never draws results for text that is already stale. Composition-safe: input during an IME composition is searched too (Android keyboards compose every word), but while `event.isComposing` (or `keyCode` 229) no key acts as a command, so the Enter that confirms a composition never adds an item.
- **Keys:** ↓/↑ move the highlight (the first row is highlighted after every search; no wrap-around; PageDown/PageUp by 10). **Enter** adds the highlighted row with its **default unit** and quantity 1, clears the box and returns to the favourites/recents list; **Shift+Enter** adds and keeps the text (several similar items in a row). **Escape** clears the text, or closes the list when the text is already empty. **F2** stars. Mouse and touch: a row adds its default unit; a unit chip on the row adds that unit.
- **Quantity prefix** (trivial, so in): `5*hpl putih` then Enter adds 5 (`pisahQty`, called inside `cari()`, which returns `qty`: 1–4 digits with up to 3 decimals, then `*`, at the very start). Followed by a digit it is not a prefix, so "5*122x244" reads as the size 5x122x244 and finds nothing; the cashier types the name first ("5*plywood 122x244"). A decimal quantity is still checked by the cart and `simpan_nota` (the quantity rule of 2.1 rule 7, 5.3 step 8); the cart refuses it before sending, from the item's `qtyPecahanBoleh` in its catalogue copy (`KatalogKasir`, 8.2) [rev 3.2 review fix: the code named was wrong; rev 3.4: per item, one decimal, typed with a comma or a dot (`2,5*edging` and `2.5*edging` are the same)].
- Adding an item and unit that is already in the cart adds the quantity to that line (12.5 #8).
- **A row shows:** the star; the name with the matched parts in bold (`sorot`), and below it in grey the code and, when `bidangLain` lists it (a query word was found only there), the old Toqoo name with its matched parts in bold (rev 3.4: no Toqoo ID), or a small kategori chip for `teksTambahan` (so "triplek 9" says why MDF 9mm is listed); the default unit; the price of that unit for the cart's customer tier in the item's store (`hargaTukang` or `hargaLangganan`, or `hargaStandar` with a small "std" mark when that tier has no price, the 8.3 rule); the stock in the base unit ("Stok 12 lembar"; red at or below 0, amber at or below `stokMinimum`); chips for the other units with their prices. **Two stores** (from 1 Feb): a store badge per row (the store's `kode`, `CV` or `TOKO2`, each in its own colour), shown only when the device sells for more than one store.
- [rev 3.2 review fix] Rows whose `tingkat` is `mirip` come after every closer row (ranking rule 2); when both kinds are listed, a thin divider "Mungkin maksud:" goes before the first `mirip` row, so a typed real word ("meja") shows its exact rows first and the typo guesses (Meranti) clearly apart.
- [rev 3.4, decision 147] **Guesses.** When the answer is `perkiraan` (nothing matched the text itself; only the guesses of 8.5.3 found rows: a joined text that stops inside a name's second number [rev 3.4 review, decision 158], or the letter-slip fallback), the list starts with the divider "Mungkin maksud:" and **no row is highlighted**: Enter adds nothing until the cashier moves to a row with ↓ (or clicks or taps it), so a slipped code never puts a wrong item in the cart. Shift+Enter likewise.
- [rev 3.4, decision 150] **Several items match equally.** When the typed text has letters and digits (a code) and `jumlahSetara` > 1, a small grey line above the rows says "N barang cocok – ketik ukuran/finishing" (N = `jumlahSetara`): "trk05" lists "TR K05 Polos" and "TR K05G Polos" equally, "tb17" three sizes, and the first row is only the most used, so the cashier adds the size or finish rather than trusting the first row. Not shown for `perkiraan` answers or when the first row is a whole code (`kode`).
- "Tidak ada barang yang cocok" when nothing matches, with the text kept so a typo can be fixed.

#### 8.5.6 Performance budget

- **Budget:** per keystroke, `cari()` p95 **≤ 8 ms** on the counter PC at 1,200 items, computation time (half a 60 Hz frame, leaving the rest for drawing 30 rows); CI asserts p95 **< 15 ms** at 1,200 and at 5,000 items. [rev 3.2 review fix] The budget is the search's own computation and excludes waiting for the CPU: the review measured that sharing one core with three busy processes raised p95 from 0.8 ms to 12–14 ms (max about 50 ms) with p50 unchanged, which no search code can prevent; the keystroke coalescing of 8.5.5 keeps the screen on the newest text when that happens.
- **Method** (`kinerja.test.ts`): 44 realistic queries ("hpl putih doff", "ply 9", "hpl ptih", "1220x2440", "lem kun", codes, typos, single characters) are typed one character at a time, each prefix being one search, with 10 favourites, 30 recents and 100 use counts; the highlights of every returned row are read inside the timing (they are computed on first read, and the screen draws every row). Each pass builds a fresh index (not timed), so the per-word cache starts empty; one warm-up pass, then 3 measured passes (1,542 keystrokes since rev 3.4, when the Toqoo ID query became the joined code "hpl0001x"); `performance.now()` around each `cari()` call. [rev 3.4] A second timing types 14 texts of letters and digits that match **nothing** at 5,000 items ("tk001as", "qq1q", "zx12zz", and since the review "qq0q" and "zz0zz", whose lone "0" occurs in every zero-padded code, …), so each pays for the whole letter-slip fallback (8.5.3); 20 measured passes after one warm-up.
- **Measured** on the build container (4 vCPU Intel Xeon 2.1 GHz, Node 22.23.5), over three runs after the 7 Dec review fixes:

  | Items | Index words | p50 | p95 | max | `buatIndeks` | p95 × 4 (slow device estimate) |
  |---|---|---|---|---|---|---|
  | 1,200 | 1,890 | 0.28–0.31 ms | 0.60–0.73 ms | 1.9–5.2 ms | 18–23 ms | ≈ 2.4–2.9 ms |
  | 5,000 | 7,220 | 0.60–0.67 ms | 1.37–1.46 ms | 2.9–4.5 ms | 64–84 ms | ≈ 5.5–5.8 ms |

  [rev 3.4 search fixes, three runs on the same container while another task's database tests ran beside them] 1,200 items (874 index words: the Toqoo IDs, one distinct word per item, are no longer indexed): p50 0.30–0.39 ms, p95 0.66–1.01 ms, `buatIndeks` 22–26 ms; 5,000 items (3,002 words): p50 0.67–0.69 ms, p95 1.48–1.57 ms, max 3.6–14.5 ms, `buatIndeks` 74–87 ms. A text that matches nothing, fallback included, at 5,000 items: p50 1.1–1.2 ms, **p95 1.5–1.75 ms**, max 2.3–8.6 ms. On the owner's 2,045 items (private scratch, 10.5): per search p95 0.39–0.46 ms, per keystroke p95 0.29 ms.
  [rev 3.4 review, three runs, the rev 3.4 code and the reviewed code alternating on the same container with the same 14 texts] keystrokes: 1,200 items p95 0.57–0.87 ms (rev 3.4: 0.69–0.76), 5,000 items p95 1.51–1.75 ms (rev 3.4: 1.68–1.80), `buatIndeks` 23–30 ms and 83–93 ms (rev 3.4: 23–28 and 87–88), so the zero-dropped joined form, the crossing rule and the joined-text scan cost nothing measurable; a text that matches nothing at 5,000 items: p50 0.6–0.65 ms, **p95 1.16–1.26 ms** (rev 3.4: 2.24–3.56 ms); at 5,000 items shaped like the owner's list, p95 0.6–1.3 ms for "qq0qq", "zz01zz", "kk1kk", "zzz0", "bbb0b0b0", "yy0yy0yy0yy0" (rev 3.4: 1.6–4.9 ms). On the owner's 2,045 items: per search p95 0.46–0.48 ms, per keystroke p95 0.16–0.19 ms (10.5).
  Before the fixes (builder, 7 Dec): 1,200 items p95 0.44–0.56 ms, 5,000 items p95 1.71–1.94 ms; the new rules cost about 0.1–0.2 ms at 1,200 items, and the full sort above 64 rows and the lazy highlights made large limits cheap (20,000 items, 15,115 matches: limit 1,000 8 ms, 15,000 29 ms; before 27 ms and 357 ms). `buatIndeks` with the review's larger vocabulary: 26 ms at 1,200, 87 ms at 5,000, 333 ms at 20,000 items (8.5.2 says how a rebuild stays off the keystroke path).
  The × 4 column follows the usual 4× CPU slowdown used for low-end machines; the review measured × 4–5 with the JIT off. The real counter PC and phones are measured in the browser at the trial (11.1), together with the drawing of 30 rows, which these numbers do not include [Not measured yet].
- **Why it is fast:** words are matched once per distinct index word (about 1,900 for 1,200 items before rev 3.4, about 900 since the Toqoo IDs left the index), not per item; each query word's result is cached per index, so typing "hpl putih" re-uses "hpl"; items are then scored with integer look-ups and the best 30 kept without sorting the rest; highlights are worked out only for rows that are read; [rev 3.4 review] a code typed joined is looked for in one text holding every item's joined names, and the letter-slip fallback starts only where a number of the right first digit starts.

#### 8.5.7 Tests

`test:cari` (Vitest project `cari`, 10.5) covers the package; `baca.test.ts`, `operasi.test.ts` and `katalog.test.ts` (10.4) cover the queries.

---


### 8.6 Laporan keuangan: financial statements per store [rev 3.44]

(owner, 12 Dec 2026: both versions, commercial and fiscal; all three statements; Toko kedua on PP 55; yearly; prepare now. Decisions 317-324.)

**What is built.** For each store separately, for a calendar year (the first year starts at `toko.mulai_jual`), and also "the year so far" up to a chosen date:

| Statement | Commercial | Fiscal |
|---|---|---|
| Laba rugi | yes | yes: the commercial result, then each koreksi fiskal on its own line, then penghasilan neto fiskal; for the CV also the PPh badan estimate (Pasal 17 rate with Pasal 31E) |
| Neraca (laporan posisi keuangan) at a date | yes | the same figures (a fiscal neraca differs only in fixed assets; shown as a note: fiscal book value beside commercial) |
| Arus kas (direct method) | yes | not separate (cash does not change with tax rules) |
| Rekap PP 55 (monthly gross turnover, 0.5%) | Toko kedua only, when its regime is PP 55 | |

The two stores are never added together (no combined statement). Every figure comes from the recorded ledgers below; nothing is typed into a statement except the owner's manual koreksi fiskal (6), and every manual row is listed. A statement for a closed period gives the same answer every time (rows are append-only and dated, 8.4).

Access: pemilik only, both stores (new read class `keuangan`), and the `konsultan` role read-only on a store that is not `laporanPemilikSaja` (like class `pajak`). Screens under Laporan: "Laba rugi", "Neraca", "Arus kas", "Rekonsiliasi fiskal", "Rekap PP 55"; each with Excel and print like the other reports (8.4).

**1. Where each line comes from (commercial, accrual).** Period P = [awal, akhir] by `tanggal` (WIB posting date):

[rev 3.45] Every ledger row counts only from the store's `mulai_jual`: a row dated before it (practice use of the drawer before the first selling day) is outside the books, since the opening position (5) already holds what the business owned that day. So `mulai_jual` never moves later past a recorded money row (as for a nota), and a bank row cannot be written before it (decision 325).

| Line | Source |
|---|---|
| Penjualan barang | Σ `harga_jual` of `jenis_baris 'barang'` lines, `VLaporanPenjualan` rows `jual` in P (net of PPN) |
| Pendapatan ongkos kirim | the same for `jenis_baris 'ongkir'` |
| Koreksi dan pembatalan penjualan | the `balik` rows in P (negative), shown apart so gross sales stay visible |
| Pembulatan penjualan | Σ nota `pembulatan` of the same rows (signed) |
| Harga pokok penjualan | Σ `VPenjualanMargin.hpp` in P (rows `jual`, `balik`, `pindah_lapisan`, `penyesuaian_hpp`) |
| Selisih persediaan | opname and `penyesuaian` stock movements (Σ `mutasi_stok.nilai`, sign reversed) and `selisih_stok` settlements in P |
| PPN masukan dibebankan | `keputusan_ppn_masukan` answers `dibebankan` in P (and their reversals) |
| Beban usaha | `mutasi_uang` `biaya` and `kas_keluar_lain` (not `utang_lama`) in P, by `kategori_biaya` ("Tanpa kategori" when none) |
| Beban komisi | Σ nota `komisi_jumlah` of notas sold in P, less those of notas ended in P (accrual; payment is `komisi_dibayar`) |
| Beban penyusutan | commercial depreciation of fixed assets for P (2) |
| Selisih kas | Σ `sesi_kas.selisih` of sessions closed in P (shortage negative); an automatically closed session has none |
| Pendapatan lain | `kas_masuk_lain` in P, by its `sumber` (3) |
| Pengembalian penjualan lama | `pengembalian` cash-outs marked `retur_toqoo` (a refund of a sale before the store's first selling day) |
| Laba (rugi) sebelum pajak | the sum |
| Taksiran PPh | from the fiscal statement (CV); Toko kedua: the PP 55 tax of P when on PP 55, otherwise none (personal income tax is computed in the owner's own SPT) |

**Neraca at date D:**

| Line | Source |
|---|---|
| Kas | opening cash (the first session's `modal_awal` from the opening load) + Σ `mutasi_uang` `laci` ≤ D + Σ `sesi_kas.selisih` of sessions closed ≤ D. The cash of the business wherever it is (drawer or safe): a later session's float is not new money. Cash the owner takes home is a `prive` or a `setor_bank` row, or it stays in Kas. |
| Bank | `saldo_awal_neraca.saldo_bank` + Σ `mutasi_uang` `rekening` ≤ D |
| Piutang usaha | open tempo of notas and open `piutang_awal` at D (payments ≤ D; a nota ended ≤ D has none) |
| Persediaan | Σ `mutasi_stok.nilai` + Σ `penyelesaian_stok.nilai_stok` with `tanggal` ≤ D |
| PPN masukan | creditable input PPN of faktur received ≤ D, less what the PPN recap has set off (until the Phase 3 recap: all of it) |
| Aset tetap | cost less accumulated commercial depreciation at D (2) |
| Utang usaha | open supplier debt at D (purchases ≤ D less allocations of payments ≤ D) |
| Utang lain | opening other debts (5) less `kas_keluar_lain` rows marked `utang_lama` ≤ D |
| Utang komisi | accrued commission ≤ D less `komisi_dibayar` ≤ D |
| Utang pajak | PPN keluaran of notas ≤ D (net of `balik`) less PPN masukan set off, less `setor_pajak` of that tax ≤ D; PPh: tax due less paid, by kind |
| Pinjaman | per loan: opening balance + `terima_pinjaman` − `bayar_pinjaman` ≤ D |
| Modal awal | opening net assets (assets − liabilities of the opening position, 5) |
| Setoran modal | Σ `setoran_modal` ≤ D |
| Prive | Σ `prive` ≤ D (negative) |
| Laba ditahan | the results of earlier years |
| Laba tahun berjalan | laba rugi from 1 Jan of D's year to D |
| **Selisih (harus 0)** | assets − liabilities − equity. Shown on every neraca. Not 0 means a movement the statements do not classify; the screen then says so in red and the tests prove it is 0 for every kind of movement the app records. |

**Arus kas (direct), period P:** Kas + Bank at the start, then every `mutasi_uang` row in P by group, then Kas + Bank at the end (it must equal the neraca's Kas + Bank; a difference is shown as on the neraca):
- Operasi: penerimaan dari pelanggan (`penjualan`, `pelunasan_tempo`, `pelunasan_piutang_awal`), pengembalian kepada pelanggan, pembayaran kepada supplier (`bayar_supplier`, `pembelian_tunai`), beban (`biaya`, `kas_keluar_lain`), komisi, pajak (`setor_pajak`), pendapatan lain, selisih kas.
- Investasi: `beli_aset`, `jual_aset`.
- Pendanaan: `setoran_modal`, `prive`, `terima_pinjaman`, `bayar_pinjaman`.
- `setor_bank` moves money between Kas and Bank and is not a cash flow.

**2. Fixed assets (`aset_tetap`, new, mutable, pemilik).** `toko_id, nama, tanggal_perolehan, harga_perolehan bigint, kelompok_fiskal ('1','2','3','4','bangunan_permanen','bangunan_tidak_permanen'), umur_komersial_bulan int, metode_fiskal ('garis_lurus','saldo_menurun'; buildings only garis_lurus), akumulasi_komersial_awal, akumulasi_fiskal_awal bigint` (for an asset owned before the store's first selling day: the depreciation already taken, so the opening book value is right), `tanggal_dilepas, harga_jual` (sold or written off). Bought during the year: a `beli_aset` money row creates it in the same action. Depreciation is computed, not stored: monthly from the month of acquisition (Pasal 11(10)), commercial straight line over `umur_komersial_bulan`, fiscal by the group's life (4, 8, 16, 20 years; buildings 20 or 10) at straight-line rates (25, 12.5, 6.25, 5 %) or declining-balance rates (50, 25, 12.5, 10 %), the last year taking the remaining book value; whole rupiah per month, the rounding remainder in the last month. A sale or write-off: gain or loss in Pendapatan lain / Beban lain, commercial and fiscal separately.

**3. New money kinds (`mutasi_uang.jenis`, added beside the twelve).** All by the owner unless said otherwise; `tempat` `laci` or `rekening`; a reason note is required on each:

| jenis | Sign | Links | Meaning |
|---|---|---|---|
| `setoran_modal` | + | | the owner puts money into the business |
| `terima_pinjaman` | + | `pinjaman_id` | a loan received |
| `bayar_pinjaman` | − | `pinjaman_id` | principal repaid (interest is a `biaya` with its category) |
| `beli_aset` | − | `aset_tetap_id` | a fixed asset paid for |
| `jual_aset` | + | `aset_tetap_id` | a fixed asset sold |
| `setor_pajak` | − | `jenis_pajak` ('ppn','pph21','pph23','pph25','pph29','pph_final_umkm','pph4_2','sanksi'), `masa` (yyyy-mm) | tax paid to the state |

`kas_masuk_lain` gains `sumber` ('lain' default, 'bunga_bank', 'penjualan_aset_lain', 'klaim', 'pembulatan') and may be on `rekening` for the owner (bank interest arrives there). `prive` stays as it is. `kas_keluar_lain` gains `utang_lama boolean` beside `utang_supplier_lama` (an opening debt, 5). A kasir may record `setoran_modal` and `setor_pajak` on the drawer only with the owner's approval (the cash-out approval rule of 4.5 applies to `setor_pajak`). [rev 3.45] In L1 only the pemilik records the six kinds; the kasir path is deferred (decision 325).

**4. Loans (`pinjaman`, new, mutable, pemilik).** `toko_id, pemberi, tanggal, saldo_awal bigint` (owed at the store's first selling day for an existing loan, else 0), `catatan`, `lunas boolean`. The balance is computed (3).

**5. Opening position (`saldo_awal_neraca`, new, one row per store, set once, pemilik; corrections only by a new row that replaces it while no statement year is closed).** As of the day before `toko.mulai_jual`: `saldo_bank`, and lines `posisi_awal_lain (jenis 'piutang_lain','uang_muka','utang_lain','utang_pajak', nama, jumlah)`. With what is already loaded (cash float, stock, `piutang_awal`), the fixed assets with their opening accumulated depreciation, and the loans' opening balances, it makes the opening neraca; **Modal awal** is the balancing figure. Entered on a new screen "Saldo awal neraca" before 3 Jan 2027; until it is entered every neraca shows "Saldo awal neraca belum diisi."

**6. Fiscal version (rekonsiliasi fiskal).** Commercial laba before tax, then:
- Koreksi positif (added back): expense categories marked not deductible (`kategori_biaya.fiskal = 'tidak'`, with `pasal` text: e.g. biaya pribadi, sumbangan, jamuan tanpa daftar nominatif, natura); `setor_pajak` of kind `sanksi`; commercial depreciation.
- Koreksi negatif: fiscal depreciation; income already taxed at a final rate (`kas_masuk_lain` `sumber 'bunga_bank'`).
- Manual rows (`koreksi_fiskal`, new, append-only, pemilik or konsultan): `tahun, uraian, jumlah (signed), pasal`; reversed by a negating row. For anything the rules above do not catch.
- Penghasilan neto fiskal. CV: PPh badan = 22% with Pasal 31E (50% of the rate on the part of taxable income in proportion Rp 4.8 billion / gross turnover, when gross turnover ≤ Rp 50 billion), whole rupiah, as an estimate: the consultant's SPT is the filing. Toko kedua: when not on PP 55, the neto fiskal only (the owner's SPT applies PTKP and Pasal 17 rates).

**7. Rekap PP 55 (Toko kedua).** Per month of the year: peredaran bruto = Σ `total` of notas sold in the month (no PPN on a non-PKP store), less `balik` rows of the month as a separate column; cumulative turnover; the Rp 500,000,000 yearly turnover that is not taxed (individual); PPh final 0.5% of the month's turnover above it, whole rupiah; paid (`setor_pajak` `pph_final_umkm` with that `masa`); difference. Which regime a store is on is a dated store setting (`pengaturan_pajak.rezim_pph`: 'pp55' | 'umum'), so a change in the year is handled from its date.

**8. What the app does not do.** No general ledger and no journal entries: every line has one fixed source above. No consolidation of the two stores. No filing: SPT and the PPh calculations are estimates for the owner and the consultant.

**9. Tests (balance identity).** For each store, a seeded year with every money kind, a Koreksi and a Batalkan across a month end, a below-zero sale settled later, a purchase reversed, freight added later, an input-PPN decision each way, an opname with differences, a drawer shortage, an automatically closed session, assets bought, depreciated and sold, a loan received and repaid, capital and prive, tax paid: every neraca at every month end has Selisih 0, the arus kas end equals the neraca's Kas + Bank, the laba rugi of the year equals the change in equity less setoran modal plus prive, and the fiscal figures follow from the commercial ones by the listed corrections only. The two stores' figures never contain each other's rows.

## 9. Time

- **The nota date is the store's WIB calendar date, set by the database.**
  - `ctx.waktu` is `now()` taken inside `jalankan_aksi` or the route B trigger, which is the transaction start.
  - `ctx.tanggal = tanggal_wib(ctx.waktu)`, i.e. `(ctx.waktu AT TIME ZONE 'Asia/Jakarta')::date`.
  - Bodies use only `ctx.waktu` and `ctx.tanggal`.
  - The session TimeZone is UTC on the emulator and on Cloud SQL, so `current_date` would be wrong for 7 hours a day [Spike: Q8].
- The one exception is a paper nota: `simpan_nota_kertas` uses the approved `tanggal_kertas` as the business date (tax settings, `mulai_jual`, `nota.tanggal`, due date and prices of that day, 4.5), and `tanggal_dimasukkan` records the entry date. Its cash goes into today's session.
- Koreksi and Batalkan are dated the day they are made.
- **No production path lets a device set the time:**
  1. No payload field is read as a date or time, except `tanggal_kertas` (approval-gated, checked to be ≤ today and ≥ `mulai_jual`) and `muat_saldo_awal.tanggal` (jalur T only). [rev 3.3] The Piutang awal rows' `tanggal_asal` and `jatuh_tempo` (jalur T only) are stored as facts, `tanggal_asal` ≤ the batch `tanggal` and before the store's `mulai_jual` (decision 134), and never become a posting date: the row is not a nota, so it is in no sales, PPN or bonus period. [rev 3] The supplier's document dates (`tanggal_nota`, `tanggal_terima`, `tanggal_tagihan`, `tanggal_faktur`, a typed `jatuh_tempo`) are stored as facts, checked to be ≤ today, and never become a posting date: purchases, freight, settlements, payments and counts are dated `ctx.tanggal`. A count link's `diketik_pada` is shifted and clamped (4.9 step 4) and only chooses which past sales a count is compared against. Unknown keys such as `tanggal`, `waktu` or `nomor` are ignored, and a test sends them and proves they change nothing.
  2. The public entries take no time argument.
  3. The time-shifted entry `_jalankan_aksi_pada(p_waktu, …)` exists only in `db/latihan/9000_waktu_uji.sql`, which `terapkan-sql --lingkungan produksi` never applies, and `periksa_aturan('produksi')` fails if the function exists (2.5). Where it exists (local, tests, practice copy) only the owner role may execute it (4.1). No session setting gates it: a GUC is not a security boundary.
  4. The lint test fails if any file under `dataconnect/`, `functions/src/` or `web/src/` mentions `_jalankan_aksi_pada`, `jalankan_aksi_pipa`, `_proses_aksi` or `pos.rutin`, or if any file under `db/migrations/` defines `_jalankan_aksi_pada`.
- **Tests** (`db/tests/waktu.test.ts`), all through `_jalankan_aksi_pada`:

  | Instant (UTC) | WIB | Expected |
  |---|---|---|
  | 2026-12-31 16:30:00Z | 31 Dec 23:30 | `tanggal 2026-12-31`, number `…-261231-NNN` |
  | 2026-12-31 17:30:00Z | 1 Jan 00:30 | `tanggal 2027-01-01`, number `…-270101-001` (new counter row), tax settings from 2027-01-01 |
  | 2027-01-31 16:30:00Z | 31 Jan 23:30 | store 2: `BELUM_MULAI_JUAL`; CV: `tanggal 2027-01-31` |
  | 2027-01-31 17:30:00Z | 1 Feb 00:30 | store 2 saves `…-270201-001` with `pkp false`; a CV tunai sale on a session opened 31 Jan → `SESI_KAS_HARI_LALU` |
  | 2027-02-28 16:30:00Z / 17:30:00Z | 28 Feb 23:30 / 1 Mar 00:30 | `2027-02-28` / `2027-03-01` |
  | 2028-02-29 16:59:59Z / 17:00:00Z | 29 Feb 23:59:59 / 1 Mar 00:00 | leap day boundary |

  `penghitung_nota` rows are keyed by the WIB date in every case.

---

## 10. Test plan

### 10.1 `test:hitung` (Vitest project `hitung`, `packages/hitung/test`)

- `fikstur.test.ts`, all 9 brief fixtures:
  1. `pecahPpn(4_820_000)` → HJ 4,342,342, DPP 3,980,480, PPN 477,658, P 0 (both orders).
  2. PPN(2,985,000) − PPN(2,485,000) = 295,811 − 246,261 = 49,550; the refund is 500,000.
  3. `pecahPpn(596_000)` → PPN 59,063, HJ 536,937.
  4. `hargaSebelumPpn(34_820_000)` = 31,369,369, PPN 3,450,631.
     - `ongkosAngkut(6995, 700_000, 25_000)` = 4,921,500.
     - Volumes 80 × 0.04465 = 3.57200 and 100 × 0.03423 = 3.42300 (total 6.995). `bagiOngkosAngkut(4_921_500, ["3.57200","3.42300"])` = [2,513,167, 2,408,333] (floor 2,513,166 + leftover 1).
     - Per sheet `bb(2_513_167, 80)` = 31,415 and `bb(2_408_333, 100)` = 24,083.
     - Modal: 188,288 + 31,415 = 219,703 and 163,063 + 24,083 = 187,146.
  5. `hargaSebelumPpn(836_000)` = 753,153, PPN 82,847. Stock out 4 × 219,703 = 878,812; freight part 878,812 − 753,153 = 125,659.
  6. `pecahPpn(270_000).harga_jual` = 243,243; profit 23,540; `marginPermil` = 97 (9.7 %).
  7. `grossUpKomisi`: (1,160,000, 250) → 1,189,744 / 29,744; (240,000, 300) → 247,423 / 7,423; (600,000, 250) → 615,385 / 15,385.
  8. `ppnBulanan([19_250_000, 44_913_000, -33_000], 46_750_000)` → output 64,130,000, payable 17,380,000.
  9. `pphBadanFasilitas(7_000_000_000, 950_000_000)` → share 651,428,571, tax 71,657,143 + 65,685,714 = 137,342,857.

  Rp 5,000: Coretax order PPN 496 with P −1; brief order PPN 495.
- `menyeluruh.test.ts`, exhaustive over T = 1..5,000,000, for both orders:
  - `HJ + PPN + P = T`;
  - Coretax: `|P| ≤ 1` and `PPN = bb(DPP·1200, 10000)`;
  - brief: `P = 0`;
  - counts exactly: PPN differs 495,496; HJ differs 0; DPP differs 0; P = +1: 225,225; P = −1: 270,271; brief inconsistent with 12 % × DPP: 495,496;
  - non-PKP: identity `HJ = T`.
  - The test emits the checksum `Σ (3·HJ + 5·DPP + 7·PPN + 11·P)` per order to `packages/hitung/test/checksum.json`, which the SQL cross-check uses.
- `nota-acak.test.ts`:
  - 5,000 notas from the seeded PRNG `mulberry32(20261206)`: 1–8 lines, qty `1..20` or 3-decimal values, prices 1,000–5,000,000, discount 0..subtotal/10, ongkir 0..200,000, both `jenis_nota`, both orders, PKP true and false.
  - It checks the identities on every line and on the nota, `Σ line jumlah = total`, `Σ diskon_bagian = diskon`, and Eceran nota PPN = `pecahPpn(total).ppn`.
  - It writes the inputs and outputs to `packages/hitung/test/nota-acak.json` for 10.2.
- Property tests for `bagiProporsional`: the sum is exact, and each share is within 1 of the exact proportion (the leftover-line share within n). [rev 3.4] Weights with 0–8 decimals; a 9th real decimal is refused; `["0.549195", "0.03423"]` over 1,000 → [942, 58].
- [rev 3.4] **Fractional quantities** (2.1 rule 7), fixed cases in `kasus-tetap.ts` shared with the SQL test (`pengaturan.test.ts`, `db/tests/hitung.test.ts`), values from an independent integer model: 0.5 × 8,500 and 0.7 × 12,345 give `bruto` 4,250 and 8,642; Eceran (Coretax order, 11/12, 12 %): total 12,892 → HJ 11,614, DPP 10,646, PPN 1,278, P 0 (line 2 HJ 7,785, DPP 7,136, PPN 857: the total's differences carried to the largest line); Faktur per line: 3,829 / 3,510 / 421 and 7,786 / 7,137 / 856, totals 11,615 / 10,647 / 1,277; the same two lines with a whole line of 2 × 150,000, a discount of 31,289 and a fee of 30,000, as Eceran in both orders and as Faktur.
- `eceran.test.ts` (3.3): one line of Rp 5,000 saves with `P = −1` and no refusal; 7 lines of Rp 16 (brief order) and 40 lines of Rp 16 (Coretax order) give `PECAHAN_NEGATIF`; 200,000 seeded carts with `n ≤ 150` and a largest line ≥ Rp 1,000 never do; the HJ, PPN and P differences sum to 0 on every cart.
- `bulat.test.ts` (3.6 integer rules): `bagiBulat` on negative halves (−5/10 → −1, −15/10 → −2, −25/10 → −3) equals the SQL results; quantities `"0.001"`, `"1.005"`, `"99999999999.999"` parse to exact thousandths and `"1.0005"`, `"1e3"`, `" 1"` are refused; a total above 9e12 is refused before any product; no `Math.round` or float division appears in `packages/hitung/src` (lint).
- `pembelian.test.ts` (`packages/hitung`) [rev 3]: `hitungPembelian` on fixture 4 (per line and totals as 3.7), prices excluding PPN, a non-PKP supplier, a non-PKP buyer; `bagiOngkir` by volume, value and quantity; [rev 3.4] by volume with fractional `qty_dasar` (12.3 × 0.04465 and 1 × 0.03423 over 1,000 → shares 942 / 58, `ongkirSatuan` 77 / 58, `pembulatanNilai` −5 / 0; 0.001 × 0.00001, the smallest weight), no longer refused; per line `ongkirSatuan`/`pembulatanNilai`; fixture 5 (125,659); 20,000 seeded purchases checking `harga_jual + ppn + pembulatan = jumlah` per line, `|pembulatan| <= 1`, Σ shares = `nilai_dibagi`, and that per-line sums equal `pecahPpn(Σ jumlah)` within the number of lines (the per-line rule is chosen, not the total, 3.7). The SQL twin `hitung_pembelian` is compared in `hitung-silang.test.ts`.

### 10.2 `test:db` (Vitest project `db`, `db/tests`, PG16 on port 54329)

**Harness:**
- `globalSetup` runs `pg-lokal pastikan`. It recreates `pos_templat` from `db/skema/skema.sql`, then runs `terapkan-sql` on it.
- Each test file runs `CREATE DATABASE uji_<file>_<pid> TEMPLATE pos_templat`.
- Roles mirror production: migrations run as `pos_pemilik_uji` (NOSUPERUSER, owner of every table and function, standing in for `firebaseowner_posdb_public`); actions run as `pos_penulis_uji`, standing in for `firebasewriter_posdb_public`, with SELECT, INSERT, UPDATE, DELETE on all tables and **only** the EXECUTE rights `0980_hak.sql` grants the writer; route C runs as a login in `pos_peran_fungsi`. The superuser only creates the roles and databases.
- CI runs the whole db project twice, on `postgres:16` and `postgres:18` service containers (`.github/workflows/periksa.yml`); locally PG16 on port 54329. [rev 3.8] The file is `.github/workflows/uji.yml` (decision 198): `periksa.yml` became the owner's read-only health check (11.1). `uji.yml` runs by hand or as the first job of `rilis.yml`, not on push until the owner switches that on; PG 16 and 18 each run `tipe`, `test:hitung`, `test:cari`, `test:db` and `uji:alat`, PG 16 also `test:web`, `dc:bangun` and `test:emu`. `uji:web` (needs a Playwright browser) and `tools/templat/test_checks.py` (needs LibreOffice) stay local.
- `db/tests/isi-uji.ts` seeds through `pasang_awal` and actions:
  - two stores, `CV` (`mulai_jual 2026-12-01`, `laporan_pemilik_saja` false) and `TOKO2` (`2027-02-01`, `laporan_pemilik_saja` true). Tax settings are seeded as **test data** through `tambah_pengaturan_pajak`, never assumed by code: the CV gets a `pkp true` row from 2026-12-01 for the sales tests, TOKO2 a `pkp false` row; `pembelian.test.ts` uses its own store setup in which the CV starts `pkp false` and a later dated row switches PKP on (rev 3.1, review R-F10);
  - an opening stock batch for each store (so purchases are accepted, 4.6 step 4a), except in the tests of `STOK_AWAL_BELUM_DIMUAT`;
  - users `pemilik`, `senior`, `kasir`, `konsultan`, plus `luar` with no membership;
  - items with 2 units and three prices; layers;
  - a customer with tempo; Umum.
- Helpers: `aksi(uid, toko, aksi, muatan, {waktu?, kunci?})`; with `waktu` it calls `_jalankan_aksi_pada` (present because tests apply `db/latihan/`).
- Every payload reader is also tested with an explicit JSON `null`, a wrong JSON type and a missing key, and must give the same result on PG 16 and PG 18 (4.3).

| File | Proves |
|---|---|
| `hitung-silang.test.ts` | TS vs PL/pgSQL. In SQL, the same exhaustive counts and checksum over `generate_series(1, 5000000)` for both orders equal `checksum.json`. `hitung_nota` on all 5,000 `nota-acak.json` cases deep-equals TS. `bagi_proporsional` on 2,000 seeded cases (rev 3.4: weights with up to 8 decimals). `bagiOngkir` ≡ `bagi_proporsional` + `bagi_bulat` on 2,000 seeded splits, fractional `qty_dasar` by volume included, and the 12.3 #19 case equal on both sides. Refusal codes are equal |
| `penjaga.test.ts` | As `pos_penulis_uji` **and** as the owner: UPDATE, DELETE and TRUNCATE are refused on all 27 append-only tables and `permintaan_aksi`. INSERT without `pos.rutin` is refused on every non-`bebas_tambah` table. An unlisted column change is refused on every mutable table. A cascaded `DELETE FROM toko` and `DELETE FROM pengguna` are refused. Each `_cek_` rule refuses one bad row |
| `simpan-nota.test.ts` | Happy paths: Eceran tunai with change; transfer; tempo with due date; Faktur pajak per line; discount spread; ongkir line; Standar fallback warning; below zero with the provisional cost; a 60-line nota. **Every refusal code of 5.3**, one case each, including `METODE_TIDAK_AKTIF`, `ONGKIR_PERLU_PERSETUJUAN` and `TEMPO_TIDAK_DIIZINKAN` for a registered customer without terms. [rev 3.4] A meter item with `qty_pecahan_boleh` sells 0.5 and 2.7 (bruto exact, stock −0.5 and −2.7 in base units); 2.25 of it → `QTY_PECAHAN_TIDAK_VALID`; 0.5 of an item without the flag → `QTY_HARUS_BULAT`; a dus of 15 of a flagged item sold as 0.5 → 7.5 base units, accepted; [rev 3.4 review, decision 151] 1 of a unit with `isi` 0.5 of an item without the flag → `QTY_HARUS_BULAT` (half a base unit), 2 of it accepted (1 base unit); 0.5 of a unit with `isi` 0.333 → `QTY_TIDAK_VALID` (0.1665 base units). Discount limits: with `batas_diskon_bebas_persen` 10, a discount of exactly 10 % of the goods subtotal saves, one rupiah more → `DISKON_PERLU_PERSETUJUAN`, and the delivery fee does not count in the subtotal; with both limits 0 every discount needs approval. Numbers stay gap-free across refusals. `HARGA_BERUBAH`, then a resend with the same key and the new `total_tampil`, gives ok. `BARANG_TOKO_LAIN` for a TOKO2 item on a CV nota. Snapshots (cashier name, store phone and bank account, buyer, item) unchanged after the user, store, customer and item are edited |
| `koreksi.test.ts` (by Sun 20 Dec) | Brief fixture 2: a Rp 2,985,000 cash nota corrected to Rp 2,485,000 gives a `pindahan` of 2,485,000 on the new nota, a `pengembalian` of 500,000 on the old one, PPN difference −49,550, and `_dibayar(new) = 2,485,000`. A partly paid tempo nota corrected upward: `pindahan` = paid, the rest as tempo, `_saldo_tempo` counts the old nota once. An unpaid tempo nota corrected: no refund, the amount owed changes. `KOREKSI_SELISIH_TIDAK_VALID` for each mismatch. Brief fixture 3: Batalkan of a Rp 596,000 cash nota gives a refund of 596,000 and reverses PPN 59,063 / HJ 536,937; `PENGEMBALIAN_WAJIB` without a method. A nota with a `coretax` row gets a `tugas_coretax` row on Koreksi and on Batalkan |
| `impor.test.ts` | Template rules (4.5 "Imports"): blank rows skipped; each CONTOH form refused (code, name, the exact note marker; rev 3.4: Satuan & Harga's marker in column H) and a note "minta contoh warna" accepted; list values in any case; a Toqoo ID twice; an empty price keeps the price and an unchanged price adds no row; a missing unit row is reported, not deleted; a faktur or komisi customer without a 16-digit ID is downgraded and listed, then restored by a full-copy re-run; syarat rows only for filled stores; [rev 3.4] Boleh dijual pecahan: empty on a meter item → true, on another item → false, empty on a re-run keeps, `ya`/`TIDAK` accepted, `0,5` a row error; a `satuan_harga` row carrying key `g` (Harga modal) is refused `MUATAN_TIDAK_VALID`, so cost cannot enter through the catalogue; a `pelanggan` row with key `t` likewise; `aktif` untouched on re-run; a second identical run changes nothing |
| `acl.test.ts` | As `pos_penulis_uji`: every function except the writer allowlist (4.1, including the rev 3.1 read-only view helpers) gives 42501 `permission denied`; each allowlisted view helper runs as the writer and writes nothing (row counts of every table unchanged); `jalankan_aksi_pipa`, every `_aksi_*`, every per-action entry and `pasang_awal` included. As a login in `pos_peran_fungsi`: only `jalankan_aksi`, and its jalur is `'C'`. As a fresh login with no grants: nothing is executable. `has_function_privilege('public', oid, 'EXECUTE')` is false for every function in the schema. `periksa_aturan('produksi')` fails on a database where `db/latihan/` was applied |
| `samaan.test.ts` | Two or more separate `pg` clients, started together: the same key in flight gives 1 nota and 1 `ulangan` (route A entry and route B slip insert); different carts in the same store both save; Koreksi vs a tempo payment on the same nota, Batalkan vs Koreksi of one nota, and `simpan_keranjang` vs a single-store save on each store finish with no deadlock and one winner where only one may win. [rev 3.1, review R-E12/R-E13] Also: `simpan_pembelian` vs `simpan_nota` on the same item; `bayar_supplier` vs `batalkan_pembelian` on the same bill; `simpan_supplier` vs `impor_barang` with overlapping Barang K names (no 40P01, the name linked once); two stores answering a NULL `supplier.pkp` at once (one wins, the other gets `SUPPLIER_PKP_BERUBAH` or agrees); `setujui_opname` of 1,000 items and a 1,500-row `kirim_hitung` while 2 clients run `simpan_nota` (no `SIBUK` locally; the timing on the trial database is `beban.mjs`). Repeated with `SET default_transaction_isolation = 'repeatable read'`: the waiting call fails with 40001, nothing is logged, and a resend with the same key saves or replays (pins down 4.2) |
| `terapkan.test.ts` | `terapkan-sql` runs twice in a row on a fresh database with no error and no change in `periksa_aturan`; a seed row already present does not fail the second run; a changed index definition without a new name is refused by `periksa_aturan` |
| `idempotensi.test.ts` | A replay returns a byte-identical `jawaban` with `ulangan: true` and no new ledger rows. The same key with a changed payload, store, action or user gives `KUNCI_SUDAH_DIPAKAI`, logged. A refusal, then the same key with a fixed payload, gives ok. A direct slip insert (route B simulation, `jalur 'B'`) and its duplicate give `hasil 'ok'` then `'ulangan'` with the same `nomor` |
| `keanggotaan.test.ts` | For every action in `AKSI` except the two jalur H actions (their caller check is `_cek_tautan`, tested in `tautan.test.ts`): `luar` gives `BUKAN_ANGGOTA` with a stub `muatan` (2.3.26); inactive membership gives `BUKAN_ANGGOTA`; inactive user gives `PENGGUNA_TIDAK_DIKENAL`; a CV member on TOKO2 gives `BUKAN_ANGGOTA`; each role outside `_peran_boleh` gives `PERAN_TIDAK_BOLEH`. `putuskan_persetujuan` / `simpan_pengguna` through jalur A or B, and `muat_saldo_awal` through A, B or C, give `JALUR_TIDAK_BOLEH`. A payload over 262,144 bytes gives `MUATAN_TERLALU_BESAR` with no copy kept |
| `waktu.test.ts` | Section 9 |
| `serentak.test.ts` | **Concurrency:** 30 separate `pg` connections × 10 rounds, all calls at once (`Promise.all`); each call is `simpan_nota` with 1–4 random lines over 5 items (3 layers of 40 each). Assertions: no thrown error and no 40P01; `nomor` distinct and contiguous from 001; in SQL numeric, per item `awal − terjual = Σ qty_sisa = −Σ qty of layer movements`; no FIFO violation; `daftar_galat` rows = refusals. A second run in `blokir` mode with mixed `buka_sesi_kas` and `catat_kas_*`. A third run in `peringatan` mode with stock exhausted, checking open movements |
| `fifo.test.ts` | Layer order, partial layers, provisional cost = newest layer, `BIAYA_TIDAK_DIKETAHUI`, the `blokir` refusal |
| `kontrak.test.ts` | `PESAN_KODE` ≡ `pesan_kode()`; `PERAN_AKSI` ≡ `_peran_boleh`; `JALUR_AKSI` ≡ `_jalur_boleh`; the zod schemas accept every payload used in the SQL tests, including the seeded Umum id |
| `lint.test.ts` | No clock calls outside the allowed functions (4.1). Every function called inside a `@view(sql:)` of `schema.gql` is on the writer allowlist, and every allowlisted function is STABLE or IMMUTABLE with no `FOR UPDATE`, `INSERT`, `UPDATE` or `DELETE` (rev 3.1, review R-E3). No `ADD CONSTRAINT`, `CHECK (`, `UNIQUE` or `DROP TABLE` aimed at a managed table in `db/migrations`. Every `_tolak('<KODE>'` literal in `db/` has a row in Appendix A and in `PESAN_KODE`. No `_jalankan_aksi_pada` under `db/migrations/`. The forbidden names of section 9 rule 4. (The connector rules are the allowlist lint, `operasi.test.ts`, 10.4) |
| `periksa.test.ts` | `periksa_aturan()` is ok after apply. Dropping one trigger and one index gives `ok: false` with both names |
| `pembelian.test.ts` [rev 3] | Fixture 4 through `simpan_pembelian` + `simpan_pembagian_ongkir` (volume): line HJ 15,063,063 / 16,306,306, PPN 1,656,937 / 1,793,694, totals 31,369,369 / 3,450,631; `biaya_satuan` 188,288 / 163,063; shares 2,513,167 / 2,408,333; modal 219,703 / 187,146; `pembulatan_nilai` 29 and 0; `dasar_biaya + nilai_dibagi` = stock value + 29. A non-PKP supplier: no PPN, cost = amount. A PKP supplier and a store whose `pengaturan_pajak` row is `pkp false` on `tanggal_nota` (the CV before its PKP date): `ppn_dapat_dikreditkan false`, cost includes PPN; the same invoice dated after a `pkp true` row: cost excludes it (no store code decides it). Prices typed excluding PPN. `PEMBELIAN_GANDA`; the same number after a reversal saves. `BARANG_TOKO_LAIN` for a TOKO2 item on a CV purchase and `ONGKIR_TOKO_LAIN` for a freight bill over both stores. `SUPPLIER_PKP_BELUM_DIKETAHUI`, then the answer stored on the supplier. `TOTAL_BEDA`. Every refusal leaves no layer, movement, debt or money row. [rev 3.1] `DOKUMEN_ADA_DI_TOKO_LAIN` for the same supplier and number in the other store (purchase and freight bill), saved with the owner's `dokumen_lain_dikonfirmasi` and refused with it from a senior; `STOK_AWAL_BELUM_DIMUAT` before the store's stock batch (purchase, freight bill, `sesuaikan_stok`). **PKP dates** (review R-E2): fixture 4 dated 28 Jan with the CV's `pkp true` row from 1 Feb and the faktur dated 2 Feb → PPN in cost, `faktur_masukan.dapat_dikreditkan` false, warning `PKP_TANGGAL_BEDA`, `perlu_keputusan`; then `putuskan_ppn_masukan dikreditkan` → `kredit_efektif` true and a cost row −3,450,631 dated that day; the reverse pair (invoice after, faktur before) → credited flag kept, warning, `dibebankan` decision → cost row +3,450,631; a decision twice → `KEPUTUSAN_PPN_SUDAH_ADA`; `pembalikan` restores the own flag. **Back-dated row** (review R-F3): accepted with a `pajak_surut` approval while no nota is dated on or after it, its answer lists the purchases whose snapshot differs, `koreksi_pembelian` of one re-reads the settings (cost now excludes PPN); refused `PENGATURAN_SURUT_TIDAK_BOLEH` once a nota exists on or after the date. **Senior path** (review R-F4): with `pembelian_oleh_senior` false a senior gets `PERAN_TIDAK_BOLEH`; with it true a senior's purchase without an approval gets `PERSETUJUAN_*`, with an approval whose `rincian` differs `PERSETUJUAN_TIDAK_COCOK`, with the owner's matching approval it saves; a senior's approval decision on these kinds gets `PERAN_TIDAK_BOLEH`. `catat_faktur_masukan` with a 16-digit `npwp_penjual` upgrades a 15-digit supplier NPWP (`NPWP_SUPPLIER_DIPERBARUI`) and only warns on any other difference. [final pass] `FAKTUR_SUDAH_DITERIMA` on a second receipt, then `dibatalkan` and a new `diterima` saves; `FAKTUR_SUPPLIER_NON_PKP`. A `simpan_syarat_supplier` row makes a tempo purchase's `jatuh_tempo` use that store's days, the other store keeps `supplier.tempo_hari`. `PEMBELIAN_ADA_ONGKIR` until the freight bill is reversed. [rev 3.4 review] The quantity rule on purchase lines: 0.5 m of a flagged meter item bought (stock +0.5, its layer at the line's cost per meter); 2.25 m → `QTY_PECAHAN_TIDAK_VALID`; 0.5 of an item without the flag → `QTY_HARUS_BULAT`, and 1 of a unit with `isi` 0.5 of it too (decision 151); a freight bill split by volume over a 12.3 m line and a whole-unit line (8-decimal weights, 3.7; the shares add up to the bill exactly) |
| `cek-faktur.test.ts` [rev 3.48] | `npwp_penjual` stored (and kept by the Koreksi copy); `_selisih_faktur` exact at the tolerance edges (1 and 2 lines), NPWP equivalence, date, freight bill without DPP; helper = view; the four statuses; `FAKTUR_SUDAH_DIGANTI`; reversed documents; the `catatan` rules; payload refusals; roles (admin with `admin_penuh` off, senior, kasir, konsultan, `luar`); store separation; no money or PPN row changes; replay; two checkers at once; a check racing a cancellation; zod parity; [rev 3.48] (decision 336) a cancellation naming its faktur: a stale one refused `FAKTUR_SUDAH_DIGANTI` (the new faktur stands), the right one cancelled, the payload without the key as before, another document's, another store's, an unknown or a malformed id refused before any write, a freight bill's, ignored on `diterima`, replay. `tests/emu/cek-faktur.test.ts`: the `CekFaktur` read class and the admin's check through route A |
| `penyelesaian.test.ts` [rev 3] | The 3.7 runs as SQL tests on the real routines: the worked example (settlement 5 units +100,000; HPP 1,600,000; stock 1,800,000; late freight +15,000 / +45,000; Batalkan → HPP 0, stock 3,460,000); the wrong purchase (rev 3.1: the sale's 4 units move off the layer by `pindah_lapisan` and stay open; the re-entry settles +80,000; HPP 480,000, which the 4.7 HPP formula must also give; stock 720,000); the review's case R-E4 (2 @ 90, sell 6, 10 @ 100 settles 4, reverse, 10 @ 120, Batalkan → reversed layer 0, HPP 0, stock 1,380) and its direct-path twin (stock 1,200); a Koreksi that returns stock into a layer settles another sale's open quantity; `_sisa_terbuka` is 0 for a reversed open movement |
| `stok-nilai.test.ts` [rev 3] | Seeded random sequences (`mulberry32(20261207)`, 300 sequences × 40 actions over 3 items, through the real actions with `_jalankan_aksi_pada`): sales above and below zero, purchases, freight bills on random earlier lines and their reversals (`batalkan_pembagian_ongkir`, `balik_ongkir_susulan`), Koreksi and Batalkan of random notas, purchase reversals and re-entries, adjustments. After **every** action the 4.7 identities hold, **no layer of a reversed purchase line holds stock, and no unreversed outgoing movement or positive settlement balance points to one** (rev 3.1); after a closing purchase per item, HPP and stock value equal the FIFO oracle of 3.7 over the layers of purchases not reversed (sequences without sale cancellations) and money = stock value + HPP + rounding (all sequences). Sequences interleave purchase reversals and sale cancellations (review R-E4), and each ends by cancelling every remaining nota: HPP must then be 0 and stock value = Σ received × effective cost of the live layers. **[rev 3.8]** (decision 219) A twin run on a meter item in tenths checks money = stock value + HPP + rounding (the freight term is each live line's `bagian − pembulatan_nilai`), the quantities and the reversed layers after every step, and a fixed case pins 1.0 bought, 0.5 sold, freight Rp 1 |
| `utang.test.ts` [rev 3] | `_sisa_utang` = `VUtangSupplier.sisa` bill by bill; tunai purchase with `kas_tunai` attached → sisa 0, the drawer unchanged by the attachment; `KAS_SUDAH_DIKAITKAN` on the second attachment; `bayar_supplier` from `laci` lowers the expected drawer by the amount and appears in `tutup_sesi_kas.ringkasan.bayar_supplier`; from `rekening` touches no drawer; `BAYAR_ALOKASI_TIDAK_SAMA`, `BAYAR_LEBIH_DARI_SISA`; reversal of a payment restores the debt and puts the money back into today's drawer; `koreksi_pembelian` carries `min(paid, new total)` and leaves the rest as a credit; a credit moved by `kredit`; a CV payment can never allocate to a TOKO2 bill (`TAGIHAN_TIDAK_DITEMUKAN`); `catat_kas_keluar` refuses `bayar_supplier` (`JENIS_KAS_TIDAK_BOLEH`), `tempat 'rekening'` from a kasir (`PERAN_TIDAK_BOLEH {kolom: 'tempat'}`) and `pembelian_tunai` on `rekening` (`JENIS_TIDAK_BOLEH_DI_REKENING`), and `utang_supplier_lama` rows stay out of `VUtangSupplier`. [rev 3.1] Review R-E5: bill A 100 paid 100, `koreksi_pembelian` to A′, reversing the payment without `tarik` → `PEMBAYARAN_SUDAH_DIPINDAH`; with `tarik [{A′, 100}]` → A 0, A′ owes 100, no reversed bill owes anything; `TARIK_TIDAK_SAMA`, `TARIK_LEBIH_DARI_KREDIT`. Review R-E14: a paid freight bill reversed, its credit moved by `kredit` to a purchase (`dari_pembagian_ongkir_id`) |
| `opname.test.ts` [rev 3] | The 3.7 example (counted 47 at 10:00, system 50, 3 sold at 11:00, approved at 16:00 → movement −3, stock 44). Two areas of one item added up, compared at the later time. A recount link replaces only its areas' rows. Full count: `OPNAME_BELUM_LENGKAP` lists an uncounted item with stock; `nol` zeroes it; a partial count leaves it. Plus difference at the latest effective cost, minus at FIFO cost; a plus settles an open sale. `jenis 'awal'`: `OPNAME_AWAL_ADA_STOK` on a store with movements; approval writes no movement; `HasilHitungAwal` lists the quantities. `OPNAME_MASIH_TERBUKA`; `OPNAME_BELUM_DITUTUP`; nothing changes stock before approval; `hasil_opname` keeps the approved figures after later sales. [rev 3.1] Review R-E9: a recount link for areas A and B that sends rows for A only replaces A and leaves B (flagged `tidak_dihitung_ulang`); a used regular link withdrawn and replaced by a new regular link → only the new rows count, the old ones are shown `ditarik`; `TAUTAN_AREA_BENTROK` while the used link is not withdrawn. Review R-E10: `hasil_opname.nilai_selisih` equals the movements' value for minus with partial layers and an open part, and for plus. Review R-F7: a link made before `ditutup` and unused → `TAUTAN_TIDAK_BERLAKU` after `dibuka_lagi`; a link made after it works. Review R-E20: 10 counted in A at 10:00, 2 sold at 10:30, 5 in B at 11:00 → `terjual_di_antara` 2 on the review and in the approval answer. [final pass] `batalkan_opname`: `ALASAN_WAJIB`; after it the rows stay, stock is unchanged, its links answer `TAUTAN_TIDAK_BERLAKU`, and a new count may start. [rev 3.4 review] Count rows under the quantity rule: 12.5 m of a flagged meter item counted and approved; 0.5 of a whole-unit item → `QTY_HARUS_BULAT`; 12.25 → `QTY_PECAHAN_TIDAK_VALID`. `sesuaikan_stok` (in base units): `kurang` 0.5 of a flagged meter item accepted; 0.5 of an item without the flag → `QTY_HARUS_BULAT`; 2.25 → `QTY_PECAHAN_TIDAK_VALID`; 0.0005 → `QTY_TIDAK_VALID` ([rev 3.9] → `MUATAN_TIDAK_VALID {kolom: 'qty'}`, decision 230; built in `stok.test.ts`) |
| `tautan.test.ts` [rev 3] | Through a direct slip insert with `jalur 'H'` (the route B trigger path the function uses) and, for times, `_jalankan_aksi_pada` (jalur T) [rev 3.1, review R-E7: `jalankan_aksi` can only produce A or C]: `TAUTAN_TIDAK_BERLAKU` for an unknown hash, a withdrawn link, a closed, approved or cancelled count; `TAUTAN_KEDALUWARSA` at exactly `kedaluwarsa_pada` (the WIB end-of-day cases of 4.9 step 6, including 31 Dec 23:30 and 1 Jan 00:30); `TAUTAN_SUDAH_DIPAKAI` with a new key after use, a replay with the same key; `TAUTAN_PERANGKAT_LAIN` only with `ikat_ponsel`, and without it a send from a second device succeeds and sets `dikirim_dari_ponsel_lain`; a second `buka` of a link that has since been used, withdrawn, expired or closed is refused (fresh key, review R-E6); a `tautan:` uid on any other action gives `PENGGUNA_TIDAK_DIKENAL`; H actions on jalur A/B/C give `JALUR_TIDAK_BOLEH`; `TAUTAN_AREA_BENTROK`; 1,501 rows refused; phone time offset and clamping with `waktu_disesuaikan`; the answers of `buka_tautan_hitung` hold no item list, no price and no stock; no table, answer or log row holds a code (the test greps every text column of the database for the 43-character code it used). [rev 3.4 review] `kirim_hitung` rows under the quantity rule: 12.5 of a flagged meter item saved; 0.5 of a whole-unit item → `QTY_HARUS_BULAT` with the row number; 12.25 → `QTY_PECAHAN_TIDAK_VALID`; nothing of a refused send is saved |
| `opname-pc.test.ts` [rev 3.21] (decision 291) | `kirim_hitung_pc` (4.9): a kasir, a kasir_senior and the owner record, each call one link of its counter with no stock in the answer; `PERAN_TIDAK_BOLEH` for a konsultan, `BUKAN_ANGGOTA` for a stranger, a CV cashier on TOKO2 and a switched-off member, `PENGGUNA_TIDAK_DIKENAL` for a switched-off user; another store's count `OPNAME_TIDAK_DITEMUKAN`, its item `BARANG_TOKO_LAIN`; the row checks in order (item, base unit, area, 0.5 of a whole item, 12.25 m; 12.5 m accepted); the readers agree with zod; replay writes once, another payload `KUNCI_SUDAH_DIPAKAI`; an item counted twice (a later call replaces the area, rows add up across areas and within a call) read by `VTinjauOpname`; [rev 3.22] (decision 292) any counter replaces an area counted by another user, by the owner, by a used phone link or by a recount link, and the review reads the newest send; a PC call ranks with recount links (the newer of them counts; a regular phone link sending later does not replace a call; recount at 1, PC call at 2, an older regular link at 3: the PC call counts); a phone row in another unit is stored in base units; a PC row naming a selling unit (an item sold only by the dus and the pak: no unit `SATUAN_TIDAK_VALID`, another item's unit `SATUAN_TIDAK_VALID`, part of a dus `QTY_HARUS_BULAT`; 3 dus stored as `qty_dasar` 30; an inactive unit accepted; a phone's N 3 dus + X 2 resent on the PC as N 3 dus + X 3 reviewed as N 30, X 3; approved by hand); [rev 3.22] `berlaku_sebelum`: the stated link saves; a stale one after another user's call, null stated on a counted area, a withdrawn stated link (the area empty or fallen back to an older link) and the second of two areas stale are `TAUTAN_AREA_BENTROK` with the current link or nulls, nothing written, the same key refused again; two users stating the same link race, exactly one saves; absent, no check; malformed objects and ids `MUATAN_TIDAK_VALID`; two users racing on one area (both save, the later request time counts); a worked example (Gudang counted by the kasir, revised by the senior) approves to the senior's figures only; a regular phone link on a PC-counted area `TAUTAN_AREA_BENTROK`, the owner withdraws PC calls and the area falls back to the next newest, then is free for a phone link and another counter; PC calls outside the 30-link cap; the 101st PC call `TAUTAN_TERLALU_BANYAK {batas: 100}`; 1,500 rows with 80-character notes accepted, one byte over the 393,216-byte envelope `MUATAN_TERLALU_BESAR`; direct writes refused (`TULIS_LANGSUNG_DITOLAK`, `KOLOM_TIDAK_BOLEH_DIUBAH`, `HANYA_TAMBAH`); closed, cancelled and approved counts `OPNAME_TIDAK_TERBUKA {status}`; nothing changes stock before approval; twin counts (PC calls on the CV, phone links on TOKO2, the same numbers and times) approve to the same `hasil_opname`, movements, layers and answer. |
| `supplier.test.ts` [rev 3] | `impor_supplier` on the templates' rules: CONTOH rows refused; NBSP near-duplicates both loaded and listed; a 15-digit NPWP kept as 15 digits; an NPWP sent as a number refused; empty PKP stays NULL; empty cells keep stored values on a re-run; `aktif` untouched; a missing supplier reported, not switched off; Barang K names linked when the supplier arrives (import or `simpan_supplier`), unmatched names listed; a second identical run changes nothing. [rev 3.1] A row whose Catatan (I) contains `CONTOH - hapus` refused `BARIS_CONTOH` although its name is real, and a note "contoh warna" accepted (reviews R-F6/R-E16); `Ya`/`Tidak` with U+00A0 around them accepted (review R-F13); column I is never stored |
| `saldo-awal.test.ts` [rev 3.3] | `muat_saldo_awal` `piutang_awal` (through `jalankan_aksi_pipa`): a first batch loads with `catatan`; the same `(toko, jenis, nomor_batch)` again → `BATCH_SUDAH_DIMUAT`; **a later batch with a new `nomor_batch` after the store's notas exist is accepted**, keeps its `tanggal_asal` (a 2026 date before the fixture's `mulai_jual`), adds nothing to `nota`, `VLaporanPenjualan`, the PPN totals or bonus, and counts at once in `_saldo_tempo` and the overdue check of the next tempo nota; a `nomor_asal` already loaded in that store (any batch, trimmed, without case), or used twice in one payload (`Nota 0457` and ` nota 0457`), → `BARIS_TIDAK_VALID` with the row numbers and nothing of the batch written; [rev 3.3 review] a row whose `tanggal_asal` is on or after `toko.mulai_jual` (in a first batch and in a later batch), a batch `tanggal` after today, or a `catatan` of 251 characters → `BARIS_TIDAK_VALID`, nothing written (250 accepted); the later batch's `VTagihanTerbuka` rows carry its `batch_saldo_awal_id` and `dimuat_kemudian` true, the first batch's false; `tanggal_asal` after the batch `tanggal` or `jatuh_tempo` before `tanggal_asal` → `BARIS_TIDAK_VALID`; a CV customer code in a TOKO2 batch works only if the customer exists (customers are shared, terms per store) and the row lands in TOKO2 only; called as a kasir, or through `jalankan_aksi` instead of `jalankan_aksi_pipa`, → refused by the role and route checks (4.1). [rev 3.4] `stok` rows: 12.5 base units of a meter item load; 12.5 of an item without the flag, or 12.25 of any item → `BARIS_TIDAK_VALID`; `biaya_satuan` 0 accepted. The tool (`muat-saldo-awal.mjs --coba` on fixture files): an empty Piutang awal sheet makes no call and reports `tidak ada`; an item counted with stock and no Harga modal stops the run, also with `--lanjut-tanpa`; two Harga modal rows of one item stop it; a dus price converts by `isi` (300,000 / 15 → 20,000; 100,000 / 12 → 8,333) |
| `kembaran.test.ts` [rev 3.28] (decision 300) | The twin link (2.3.7): `simpan_barang` by a pemilik of both stores sets, keeps (key absent) and removes (null) `kembaran_kode`, also on a new item; each refusal (a) to (d), an unknown code, and two items naming one twin (`sudah_dipakai`); a pemilik of only one store gets the same `PERAN_TIDAK_BOLEH` answer (code, message and `rincian`) for another store's code as for a code that exists nowhere, from either store; a kasir is refused; neither item of a linked pair may change `satuan_dasar` or `qty_pecahan_boleh`, and may once the link is removed; a resent request key gives the same answer as a replay and writes nothing; the audit row holds the item's before/after `kembaran_id`; `VKatalog` returns the twin id on every unit of the item, and a set or removed link brings the item's rows back in the `KatalogKasirSejak` filter; `impor_barang` column O sets a link to an item of the same file, keeps it when empty, refuses the rules as row errors of column O and a changed F or M of a linked item |
| `kembaran-jual.test.ts` [rev 3.31] (decision 303) | Old stock first: Y alone is refused while X has stock and nothing is written; a cart X 200 + Y 10 that empties X passes with exact rupiah (CV: 1,330,000 = HJ 1,198,198 + PPN 131,802, cross-checked with `packages/hitung`; store 2: 26,000,000 without PPN), FIFO cost and money on each store, while X 150 + Y 10 is refused; X at exactly 0, X below zero, and a non-fraction X with 0.5 left let Y sell, a fraction X with 0.5 left does not; [rev 3.33] (decision 305) a non-fraction X sold only by a unit of 10 with 7 left, with its isi-1 unit switched off, or with no active unit lets Y sell, while 10 left, or an isi-1 unit beside the 10, holds Y back; X inactive or X's store not selling yet lets Y sell; a paper nota of Y is saved; a Koreksi with the same or a lower Y quantity passes, a higher one (over two lines) is refused; a Batalkan of an X nota makes the next Y sale wait again; [rev 3.33] every caller, a member of X's store included, gets the same `rincian` (Y only), also in the error log; the refusal is logged and a resend on the same key runs again; two tills at once (two carts emptying X under `blokir`: one saves, the other is `STOK_TIDAK_CUKUP`; a Y sale while X's nota is being cancelled neither waits nor deadlocks; a Y sale waits for a cart holding both stores) |

### 10.3 `fungsi` (Vitest project `fungsi`, `functions/test`, PG16)

`tanganiAksiPos` is called with fake requests against a test database:
- no `auth` → `unauthenticated`;
- `auth.uid` is used and a `uid` field in the payload is ignored;
- a nota is saved with `permintaan_aksi.jalur = 'C'` when the test login (not a superuser) is an inheriting member of `pos_peran_fungsi` (`USAGE`, 4.1) [rev 3.5], and `'A'` otherwise;
- the transaction is READ COMMITTED even with `default_transaction_isolation = 'repeatable read'` on the database;
- a token without the `pos_anggota` claim → `permission-denied`;
- the seeded Umum id passes the zod schema;
- a refusal returns `ok: false`;
- an action outside `AKSI_RUTE_C` → `invalid-argument`;
- a date column comes back as text.

**`tautan-hitung.test.ts`** (rev 3; `tautanHitung` and `buatTautanHitung` with fake requests against a test database): `buatTautanHitung` without `req.auth` → `unauthenticated`; by a kasir → the routine's `PERAN_TIDAK_BOLEH`; by the owner returns a 43-character base64url code once, and a resend with the same key returns `{tautan_hitung_id, kode_hilang: true}` and no code (rev 3.1, review R-E15); `tautanHitung` has no `buat` method and `tautan-hitung.ts` references no operation but `CariTautan`, `AjukanAksiTautan` and `DaftarBarangTautan` (review R-E7); 11 refusals for one link id → `resource-exhausted` for that link, 6 distinct `perangkat` on one link → `resource-exhausted` (review R-E8); `buka` with a wrong code → `TAUTAN_TIDAK_BERLAKU` and no database row; 21 failures from one IP in 10 minutes → `resource-exhausted`; `buka` returns items of the link's store only, without price, cost or stock; `kirim` twice with the same key → one set of rows; the function's log lines (captured) never contain the code, the device secret or `req.data`; `AjukanAksiTautan` is called from no other file. [rev 3.10] 200 parallel failing calls from one IP reach the database at most 20 times, and 200 parallel failing sends on one link at most 10 times, never more than 2 at once (decision 243); after 10,000 other IPs one failing IP is still blocked; 30 successful opens and 10 successful sends of a link, then `SIBUK`; withdrawn, expired and ended links answer like an unknown code with no database row, through the very SQL of `CariTautan` (decision 244); a spoofed leftmost `X-Forwarded-For` entry does not change the throttle key (decision 246).

### 10.4 `test:emu` (Vitest project `emu`, `tests/emu`)

- The emulator runs on local PG through `tools/emu.mjs uji`.
- Users come from the Auth emulator: Admin SDK `createUser`, then web SDK `signInWithEmailAndPassword` with `connectDataConnectEmulator(dc, '127.0.0.1', 9399)` [Spike: Q5 way 1].
- Seeding is the same as in 10.2.

| File | Proves |
|---|---|
| `rute-b.test.ts` | **Run first** (settles 12.3 #3 locally). `AjukanAksi`: one saved nota (answer in the same request, `ok: true`, number format); one refused save (`HARGA_BERUBAH`) with `ok: false`, `ref_galat` and a `daftar_galat` row; a duplicate with the same key gives `hasil 'ulangan'` with the same `nomor`, no error and no second nota; `JawabanAksi` as another user gives `[]` |
| `rute-a.test.ts` | `AksiLangsung` and `AksiLangsungDml`: one saved, one refused, a duplicate, the same assertions |
| `operasi.test.ts` | The allowlist lint of 7.2 and 7.4 over every `.gql` file, plus: every list field has `limit`; every non-`NO_ACCESS` operation has the claim `@auth`. A deliberately bad fixture operation (a `$pemanggil` variable feeding `uidPemanggil`, a `jalur` variable) makes it fail. [rev 3.2, review fix] `KatalogKasir` and `KatalogKasirSejak` select exactly the 21 fields of 8.2 (rev 3.4: `qtyPecahanBoleh`); no operasional query selects a field of the 8.1 (b) deny-list or a field of a `…Nilai` view; `PersetujuanMenunggu` carries the `jenisAksi` filter of 8.2; a bad fixture selecting `biayaTerakhir` in an operasional query makes it fail, and one selecting `modalAwal` or `nilaiBanding` passes |
| `klaim.test.ts` | A signed-in user without the `pos_anggota` claim is refused by every action and read operation; with the claim and no membership, the action answers `BUKAN_ANGGOTA` |
| `cetak_ulang.test.ts` | 5.4: `notaDariBaca(NotaById)` deep-equals the saving answer's `data.nota` for fixtures 1–3 and a Koreksi replacement |
| `rute-c.test.ts` | `httpsCallable('aksiPos')` against the Functions emulator (local `POS_PG_URL`): one saved, one refused |
| `baca.test.ts` | Each 8.2 query against the read matrix of 8.1: a member gets data; `luar` gets `PERMISSION_DENIED "BUKAN_ANGGOTA"`; a kasir on a pemilik query gets `"PERAN_TIDAK_BOLEH"`; a kasir and a konsultan who are TOKO2 members get `"PERAN_TIDAK_BOLEH"` on `Riwayat` for TOKO2 and data on CV, and get data from every operasional query on TOKO2; views return text quantities; `VTagihanTerbuka` equals `_saldo_tempo` per customer; `limit` is respected. The `@view(sql:)` assumption (12.3 #6) is settled here. [rev 3] The 8.4 report views and their `…Nilai` twins against the same matrix: a kasir gets `PERAN_TIDAK_BOLEH` on every `…Nilai` query, on Laporan pembelian and on `VUtangSupplier`, on both stores. [rev 3.1] The `pembelian` class: a kasir_senior gets `PERAN_TIDAK_BOLEH` while `pembelian_oleh_senior` is false and data once it is true, and never gets a `…Nilai` view; the `pajak` class: a konsultan reads `VPpnMasukan` on the CV and not on TOKO2, a kasir never; `VLaporanPengeluaran` read by a CV kasir holds no `rekening`, `bayar_supplier` or `prive` row. [rev 3.2, review fix] Every row of `KatalogKasir` and `KatalogKasirSejak` for a kasir, a kasir_senior and a konsultan on both stores has exactly the 20 keys of 8.2; a kasir's `PersetujuanMenunggu` answer never contains a `pembelian`-family, `pajak_surut` or `penyesuaian_stok` row, and a kasir gets `PERAN_TIDAK_BOLEH` on `PersetujuanMenungguPemilik` |
| `katalog.test.ts` [rev 3.2] | 8.5.1–8.5.2 on seeded data: `KatalogKasir` pages of 1,000 cover every unit (active or not) at least once, and a unit deactivated and an item's `kode` changed between page 1 and page 2 of a full load lose no other row [review fix]; `kodeToqoo`/`namaToqoo` list every Toqoo ID and name of the item; after a saved nota, a price change (`ubah_harga`), a deactivated unit, an item renamed and a Toqoo ID moved by `impor_barang`, `KatalogKasirSejak` with `$sejak` = the previous newest `diubahTerakhir` minus 5 minutes returns exactly the changed rows (the stock row, the price row, the unit with `aktif false`, both items of the moved ID) and nothing older; a row written by a transaction that started before an already-returned row and committed after it is returned by the next ask (the overlap); `impor_barang` with `toqoo` rows sets `nama_toqoo` (and `diubah_pada`) and lists unmatched codes and names cut to 100 characters in `peringatan`, never `IMPOR_ADA_GALAT`; an `impor_barang` call with only `toqoo` rows is accepted; `simpan_barang` with a Toqoo ID of another item moves it and both items' rows come back from `KatalogKasirSejak` |
| `laporan.test.ts` [final pass] | The 8.4 report views on seeded data through their named queries (content; the class matrix is `baca.test.ts`): `VLaporanPenjualan` gives `+` rows on the nota date and mirrored `−` rows on the Koreksi/Batalkan date, and a past day's sum is unchanged after a later Koreksi; `VPenjualanHarian` per method equals the payments taken; `VPenjualanMargin` HPP per line plus the day's `penyesuaian_hpp` equals the 4.7 HPP formula; `VLaporanStokNilai` `nilai_stok = nilai_lapisan − nilai_terbuka_sementara` (whole units); `VStokAkhirBulan` across a month end; `VLaporanPembelian` fixture 4 columns, `kredit_efektif`, `status_ppn_masukan` and `perlu_keputusan` for the 2.3.33 cases; `VLaporanOngkir` fixture 4 weights and shares; `VUtangSupplier.sisa` = `_sisa_utang`; `VLaporanOpname*` equal `hasil_opname`; `VPpnMasukan` has no cost column |
| `skema.test.ts` | [rev 3.1, review R-E18; run with `rute-b.test.ts` as the first emulator tests] The type-level `@unique(indexName: "baris_pembelian_lapisan_uidx", fields: ["lapisanStok"])` on a reference field deploys, the index has that name in `pg_indexes` (`periksa_aturan` checks it), and the reverse field's shape (`barisPembelians_on_lapisanStok` list or single object) is recorded for 8.2 (12.3 #24). `db/skema/skema.sql` equals a fresh `db:skema` output. After an emulator reload: `periksa_aturan` reports what the reconcile removed (expected: nothing, since nothing removable exists); after `terapkan-sql` it is ok |
| `opname-pc.test.ts` [rev 3.21] (decision 291) | `HitungPc` (8.2) as a kasir, a kasir_senior, a konsultan and the owner: the running count and the items, no stock, cost, price or value field at any depth; `BUKAN_ANGGOTA` for a stranger on both stores and a CV cashier on TOKO2; [rev 3.22] (decision 292) every used link of the running count is listed (PC calls in `pcs`, phone links in `ponsels`), with no hash, code or uid key; each item's selling units `{id satuan isi aktif}` and each row's `satuanJualId satuan isi qty`, keys asserted exactly; [rev 3.22] a stale `berlaku_sebelum` through `AksiLangsung` is `TAUTAN_AREA_BENTROK` naming the senior's call, nothing written. A kasir's call through `AksiLangsung` read back with its rows by the kasir, the senior, the konsultan and the owner; a kasir reads the senior's call and a used phone link with their rows; `TautanOpname` marks it `diketikDiPc` for the owner and, [rev 3.21 review], lists all of 56 links newest first; `HitungPc`'s count filter: a `dibuka` and a `ditutup` count are listed with their calls, an approved and a cancelled one are not |

The emulator runs operations one at a time on one backend [Spike: Q6], so concurrency is proven only in 10.2 and in the trial on Google (Mon 21 – Wed 23 Dec). The emulator accepts unsigned tokens [Spike: Q5], so token security is proven only on the real service.

### 10.5 `test:cari` (Vitest project `cari`, `packages/cari/test`) [rev 3.2]

No database, no DOM. 222 tests in 10 files after the rev 3.4 review (214 after the rev 3.4 search fixes, 189 in 9 files after the 7 Dec review fixes and the recheck, 141 in 8 files before them); `npm run test:cari`.

| File | Proves |
|---|---|
| `normalisasi.test.ts` | Case, accents (precomposed and combining), full-width characters, punctuation and repeated spaces; sizes `1220x2440`, `1220X2440`, `122 x 244`, `122 × 244`, `122*244`, `6x1,5`; `9mm` = `9 mm` = `9 MM`; `0,8mm` → `0.8 mm`; codes `PLY-009` = `ply009`; token positions map back to the original text (accents, a split size, characters outside the BMP); `aliasUkuran` (mm ↔ cm for 3- and 4-digit sheet sizes, parts, "4x8" left alone); `kataIndeks` (a size written with units, "20cm x 4m" → "20x4", its lone x not indexed; a word around an x is not a size); [rev 3.4] `kompakBertanda` ("TR K05 Polos" → "trk05polos", token starts 0, 2, 3, 5, 10) and `tanpaNolDepan` ("048" → "48", "0703" → "703"; not "00", "0.8", sizes or fractions); [rev 3.4 review] `tokenTanpaNol` (the zero-dropped tokens keep their place in the original text, so the highlight still falls on "0703") |
| `jarak.test.ts` | Edit limits (0 below 4 letters, 1 from 4, 2 from 8); `jarakAwalan` on known pairs (ptih/putih 1, plywod/plywood 1, swaps, mltplek/multiplek 2), early exit, long words; agreement with a plain full-matrix OSA on 2,000 seeded random pairs; [rev 3.4] a start offset equals slicing, and with `hurufSaja` letters may be edited but a digit is never changed, dropped, added or swapped (`tk001as`/`tk001ab` 1, `tk002ab`, `tk01ab`, `tk0001ab`, `tk010ab` out of reach), checked against a full-matrix reference on 2,000 seeded pairs; [rev 3.4 review] `jarakAwalanUjung` gives where the best prefix ends, a token end first, for a letter added (`ttrk05`), dropped (`kh123p`) or changed (`tk001as`) |
| `cocok.test.ts` | Each tier on a small catalogue (PERSIS > AWALAN > SEBAGIAN; SEBAGIAN needs 3 letters; MIRIP 1 edit from 4 letters, 2 from 8, none below 4); every word must match; any order; numbers only exact or prefix ("9" finds 9 and 90, not 19); mm/cm sizes find each other with or without spaces; size parts; a size typed so far ("1220x", "1220 x", "6x1"); soft unit words; whole code typed any way first; [rev 3.4] a Toqoo ID carried by the row is not searched; a code-only word ranks below a name match ("ply 9"); old names, `teksTambahan`, synonyms (direct ranks above synonym; "ply" finds triplek and multiplek; no synonyms with an empty list); tie-breaks (unmatched name words, favourite > recent, use count, a favourite never beats a better tier); limit and `jumlahCocok`; empty query (favourites in starred order, then recents, no repeats, unknown and inactive ids skipped); the store filter; inactive items not indexed; highlights (exact, prefix, substring, typo, accented text, a size matched through its other unit, code and old-name entries, a size written with units highlighted whole). [review fix] Value-equal numbers (`1.220 x 2.440` found by 1220x2440, 122x244 and 1220; `Lem 1.000 gr` by 1000; `1,0`, `1,00`, `1,50`, `09 mm`; a code's zeros kept); fractions; `batas` NaN or not a number, NaN, string and inherited use counts; a repeated id refused; the id tie-break independent of input order; text with no letter or digit is empty; a limit above 64 gives the head of the unlimited list with the same highlights |
| `riwayat.test.ts` | `catatPakai` (front of recents, counts, 30 / 500 limits, never dropping the item just used, halving at 4,096, input unchanged); `ubahFavorit` (star, unstar, refused at 60 with `penuh`); `bacaRiwayat` (round trip; garbage gives a usable value; bad entries, duplicates and bad counts dropped); `pisahQty` (`5*hpl`, `5 * hpl`, `12*`, `2,5*lem`; not a prefix: `hpl 5*`, `5*122x244`, `0*lem`, 5 digits) |
| `katalog-sintetis.ts` | Not a test: the seeded generator of Indonesian building-material items (HPL with brand-like words, colours, finishes and thicknesses; plywood, triplek, multiplek, blockboard, MDF; PVC board; wall panels; plafon PVC; edging; lem; hardware), with codes per category, Toqoo IDs on 85 % of items (rev 3.4: carried as `kodeToqoo` for the size estimate, never given to the search), upper-case Toqoo-style old names on some, six fixed items first (`HPL-0001` HPL Putih Doff 0,8 mm …), and `barisKatalog` giving the `KatalogKasir` rows for the size estimate. The brand-like words are ordinary Indonesian words, not trademarks |
| `katalog-toko.ts` [review fix] | Not a test: about 300 hand-written items shaped like a real shop's names, from the 7 Dec review: vendor codes in HPL names ("HPL TK 001 AB Putih Glossy 0,8mm"), mouldings and tools named after what they fit ("List Plafon PVC Putih 4m", "Cutter HPL Pisau Kait"), inch sizes and a 1/2 inch fraction, "Kupu-kupu", "Abu-abu", Toqoo-era old names, a kategori in `teksTambahan` that puts MDF, blockboard and particle board under "Plywood", two store-2 copies, one inactive item. Vendor and brand-like words are made up or generic trade words |
| `emas.test.ts` | Golden queries on 1,200 synthetic items: `putih hpl` (HPL-0001 and HPL-0002 first; every result has both words), `hpl putih doff`, `ply 9` (Plywood 9 mm first, never a 19 mm item in 100 results), `hpl ptih` = `hpl putih` (first five, tier `mirip`), `plywod 9`, `1220x2440` = `122 x 244` (the same set), `9mm` = `9 mm`, `lem kun` (every Lem Kuning item before Kunci Lemari), codes (`HPL-0001`, `hpl0001`, `hpl 0001`), an old Toqoo name (`hpl pth dof`) found and a Toqoo ID not found (rev 3.4), `triplek 9` through the synonym, the empty query (favourites, then recents), the store filter, 30 results by default, HPL-0001 kept in the list on every keystroke of `hpl putih doff` from the second word |
| `emas-toko.test.ts` [review fix] | Every query the 7 Dec review found wrong, on `katalog-toko.ts`, added failing before the rules changed: the name-start rule (`wall panel`, `plafon pvc`, `plafon pvc putih`, `plavon kayu`, `plafon`, `h`, `hp`, `hpl`, `hpl p`, `le`); where the words matched (`triplek 9`, `triplek 9mm`, `tripleks 9`, `triplek 18`, `multipleks 12`, `triplek 3`, `plywood 18`, `playwood 9`, `triplek 9 mili`: the plywood family of that thickness before MDF, blockboard and particle board; `bidangLain` names the kategori on the MDF row); the quantity prefix inside `cari()` (`5*`, `5*lem kuning`); `mili` and `dim`; `paku 1/2`; `abu2`, `kupu2`; `lem kng`, `lm kuning`, `hpl pth`, `rl lc 45`; `triplex 9`, `tripek 9`, `multiplex 18`, `tiner`, `screw gypsum`, `papan pvc`; the first-letter typo rule (`seng` no longer highlights Engsel, `alam` no longer Lampu; `egding`, `lpywood 9`, `mutliplek 15` still found); typo rows after closer rows (`meja`); one letter (`w`, `l`, `t`); vendor codes not counted (`putih hpl`, `hpl ptih`); natural name order (`plywood`); the whole highlighted size (`plafon 20x4`); `bidangLain` for an old name only when needed; `hpl 08`; a lone `x` |
| `kode.test.ts` [rev 3.4] | Codes typed the way the owner's list showed, on an invented catalogue of 45 items shaped like it (vendor codes inside names, two numbers in a row, a finish letter that is also a unit word; no name equals one of the owner's, rev 3.4 review): joined `trk05` (both "TR K05" items, `persis`), `tb17128`, `tre176` with the span bold token by token, `trk50` (`awalan`, TR K503 first), `tb17` (every TB 17 item first), `rk05` (no joined match from inside a token, only a guess), an old name joined (`dd07`); [rev 3.4 review] one number into the next: `kt296` lists "KT 296 Putih" above "TW KT2 96 Hitam" (`jumlahSetara` 1), `tb499` and `tb 171` are guesses (`perkiraan`); the fallback `tk001as`, `khh123wp`, `gkd127ss`, `fw38` (`perkiraan`, `mirip`, bold span, ending at the token end when a letter is added or dropped: `ttrk05` → "TR" "K05", `kh123p` → "KH" "123" "WP"), digits never edited (`tk002ab`, `kh124wp`, `fr37` find nothing), not when something matched, not without digits, not below 4 characters, the code searched; leading zeros `tk 48`, `703`, `tk 1 ab` (TK 001 AB above TK 101 AB), `tk 4`, `list 2` (2CM above V02), `5a` (Trafo 5A first), `engsel 1`; [rev 3.4 review] `tk 14` lists TK 014 AB, G and D equally (`jumlahSetara` 3: the G is not read as a measurement's full rank), `trk5`, `tr k5` and `skr703` with the zero-padded token bold, `tk 01 ab` and `tk01ab` (TK 001 AB first; `tk 001` and `tk001` reach other items only below `persis`), `engsel 01` (EK01A); the synonyms `multi` (not Multifungsi), `triplek 5`, `bks`, `mirror`, `silicon`; `jumlahSetara` (`trk05` 2, `tb17` 3, `tb17128` 1, empty 0) |
| `acak.test.ts` | 400 seeded random queries (vocabulary words cut short, with a letter dropped, swapped, changed or taken from inside) give exactly the matched set of a brute-force reference matcher written without the index (it encodes the same tier rules: first-letter typos, the consonant skeleton, one letter, "08"), with results ordered by code match then weakest tier; 300 queries made of an item's own name words, shuffled and with the last cut short, always find that item. [rev 3.4] The reference also encodes the `_NOL` tiers, the joined-code rule and the letter-slip fallback (its own letter-only OSA), and checks `perkiraan`; 300 more seeded queries are codes typed as cashiers do (1–3 consecutive tokens of a name or code, joined or spaced, cut short, a number's zeros dropped, a letter changed), with at least 100 joined matches and 5 fallback answers required so the new paths are reached. [rev 3.4 review] The reference also encodes the zero-dropped joined form, a typed number with zeros (`PERSIS_NOL`, never a prefix), the rule for a joined text running from one number into the next (to a token end at most `PERSIS_NOL`, else a guess) and the `_NOL` flag of a measurement's alias |
| `kinerja.test.ts` | 8.5.6: p95 per keystroke < 15 ms at 1,200 and 5,000 items (highlights of every returned row read inside the timing), `buatIndeks` < 2 s; [rev 3.4] p95 < 15 ms at 5,000 items for 14 texts that match nothing (rev 3.4 review: "qq0q", "zz0zz" and two more added) (the fallback's worst case; every answer there is `perkiraan` or empty); prints p50, p95, max and the size of the `KatalogKasir` answer (8.5.1) |
| `murni.test.ts` | Every file of `packages/cari/src` uses no DOM, storage, clock or random, and imports only its own files |

Measured on the review's own 145 queries over its catalogue (the one `katalog-toko.ts` was made from, with its original vendor and brand words): the right item first in 129 before the fixes and 145 after; all of the first three right in 123 before and 142 after. The three left are ties no name rule can settle ("putih hpl" and "hpl ptih": plain white HPL first, "HPL Postforming Putih" third; "lem 3kg": "Lem Kayu Tahan Air D3" second because its grade code "D3" holds a 3), which is what store-wide popularity would fix (8.5.3, 12.5 #10). On the review's 33 hold-out queries: 32 first; the one miss, "pc board", is a 2-letter typo, below the typo limit.

[rev 3.4] **Measured on the owner's list** (7 Dec; 2,045 distinct items and 17,772 sold lines of the 2026 Toqoo exports, read in a private scratch folder; only these aggregates are recorded). Two seeded harnesses from the 7 Dec review, same seeds before and after: 2,000 code queries drawn by sold lines (vendor codes typed joined, spaced, with zeros dropped, with the finish cut, with one key slip) and 2,000 descriptive-word queries. "Before" is the code of rev 3.2 with the Toqoo IDs indexed (as shipped) and without them (the fresh start alone); use counts are the items' sold lines.

| Harness | Before (Toqoo IDs indexed) | Before (no Toqoo IDs) | After (rev 3.4) |
|---|---|---|---|
| Codes, target first | 1,229 | 1,164 | **1,486** |
| Codes, target in the first 5 | 1,458 | 1,390 | **1,740** |
| Codes, nothing found | 411 | 492 | **145** |
| Words, target first (1,076 unambiguous) | 1,046 | 1,046 | **1,062** |
| Words, target in the first 5 (of 2,000) | 1,930 | 1,927 | **1,973** |
| Words, nothing found | 51 | 58 | **7** |

Per kind of code query (first / first 5 / not found, before with IDs → after): joined vendor codes 76/84/19 → 96/103/0 of 103; zeros dropped 25/26/45 → 87/97/0 of 99; spaced 177/208/13 → 191/221/0 of 226; one key slip in a vendor code 26/30/192 → 119/127/86 of 250 and in a model code 33/38/121 → 78/97/59 of 193 (the rest are digit slips, which stay unmatched by design). 133 of the codes put first are fallback guesses (`perkiraan`), which the cashier must pick with ↓ (8.5.5); no word query needed the fallback. Searches got **worse** for 7 code queries and 1 word query, each a consequence of a rule asked for: two queries that typed a vendor code with a one-letter finish ("TK nnn J" style, invented here) now rank the item with exactly that finish above the more used one whose finish starts with it (S1 `PERSIS`); one digit-dropped typo of a "TK 1nn AB"-style code now reads as the zero-padded "TK 0nn AB" it equals; one query with stray tokens moved from third to fourth behind a moulding with a zero-padded number; three typo queries had been found only through a Toqoo ID's digits; and one word query naming a wood and "multipleks" now lists the more used sheets named "MULTI …" above the one named "MULTIPLEK …" (the `multi` synonym; all are `persis`, use count decides). "1", "5" and "0" alone keep the same first 8 rows; "list 2" and "5a" keep their first rows and list the zero-padded items below the plainly written equal number; "engsel 1", where no hinge has a plain "1", now starts with the three most sold hinges whose model code holds "01" and keeps the old rows below them in their old order (decision 148).

[rev 3.4 review] **After the review's fixes**, same harnesses and seeds (the rev 3.4 code is the "after" column above):

| Harness | rev 3.2, no Toqoo IDs | rev 3.4 | After the review |
|---|---|---|---|
| Codes, target first | 1,164 | 1,486 | **1,501** |
| Codes, target in the first 5 | 1,390 | 1,740 | **1,757** |
| Codes, nothing found | 492 | 145 | **131** |
| Words, target first (1,076 unambiguous) | 1,046 | 1,062 | **1,062** |
| Words, target in the first 5 (of 2,000) | 1,927 | 1,973 | **1,973** |
| Words, nothing found | 58 | 7 | **7** |
| Enter on the first row adds the right item (codes) | 1,164 | 1,353 | **1,366** |
| … a wrong item | 344 | 334 | **336** |
| … nothing (no result, or only guesses) | 492 | 313 | **298** |

Per kind (first / first 5 / not found, rev 3.4 → after the review): one key slip in a vendor code 119/127/86 → 127/136/78 and in a model code 78/97/59 → 83/103/53 (the joined text running into the next number is now a guess instead of nothing, and the highlight and zero rules reach more slips); zeros dropped 87/97/0 → 89/99/0; every other kind unchanged. **Worse than rev 3.4:** 8 code queries and 4 word queries (better: 26 and 6), all from decision 157: a code whose finish is one unit-like letter ("… 014 G", the G read as grams) used to rank its zero-dropped number at full rank, so "tk 14"-style queries put that finish first; now the finishes of the code are equal (`jumlahSetara` 2–3, so the "N barang cocok" line shows) and the most used comes first, which was not the one the harness wanted in these 8; in the word query "6" such an item moved from 9th to 26th. Enter: 8 queries that added the right item now add another finish of the same code (the same 8), 3 that added nothing now add a wrong item (a typo that now reads as a zero-padded code), 15 that added nothing and 8 that added a wrong item now add the right one. Against rev 3.2: 402 code queries better and 12 worse, 52 word queries better and 5 worse. Search time on the owner's list: per search p95 0.46–0.48 ms (rev 3.4: 0.43–0.50), per keystroke p95 0.16–0.19 ms (rev 3.4: 0.30–0.35; the joined-text scan of 8.5.3 is one pass over all names instead of one per item).

[rev 3.4 review, the cost of decision 148] **Keystrokes.** Typing the 2,000 code queries one character at a time (5,490 distinct prefixes): against rev 3.2 the target ranks lower at 138 prefixes and higher at 21; at 29 it loses the first row; never at the full text. The cause is the `_NOL` tiers above `AWALAN`: while "tk 01" is typed on the way to "TK 016 …", "TK 001 …" (equal once the zeros are dropped, `PERSIS_NOL`) ranks above "TK 016 …" (`AWALAN`) until the next digit is typed. Against rev 3.4: 38 lower, 36 higher, 12 lose the first row (the typed-zeros rule of decision 159 adds "tk 01" → "TK 001" first), none at the full text. Accepted: the row changes at the next digit, Enter on a code that is not complete is already a guess at the cashier's intent, and the alternative (a tie-break instead of tiers) does not fit the 53-bit key and below every literal match would list every "TK 1nn AB" before "TK 001 AB" for "tk 1 ab" (decision 148).

---

## 11. Trial kit (trial on Google Mon 21 – Wed 23 Dec) and the go-live procedures

### 11.1 Trial scripts

All scripts target the **practice project** unless named otherwise. Each writes a JSON report to `tools/uji-coba/hasil/<name>-<timestamp>.json`, with no customer data.

| Script | Answers (proposal section 3 trial list) |
|---|---|
| `tools/uji-coba/rute.mjs` | For routes A (both forms, `AksiLangsung` and `AksiLangsungDml`), B and C on the real service: the deploy output (any warning or refusal for either route A form, 12.3 #2), one saved nota, one refusal, a 60-line nota, a duplicate send, an `@auth` failure. Records the raw responses (including whether `debugDetails` is visible) and the latencies. Answers "which routes the real service accepts", "how a refused save appears" and "a 60-line nota" |
| `tools/uji-coba/serentak.mjs` | 2 and then 10 signed-in clients saving at the same instant on the Jakarta database through the chosen route, first with **different carts in one store**, then with one duplicated key; verifies numbers and stock in SQL (go-live check 2). Reads `current_setting('transaction_isolation')` through `UjiIsolasi`, a native read in `tools/uji-coba/connector/`, which is deployed to the practice project only (`rilis.yml` deploys `dataconnect/` alone). Under REPEATABLE READ the different-cart run shows 40001 request failures and resends (4.2); the report counts them (12.3 #4) |
| `tools/uji-coba/keanggotaan.mjs` | The read matrix of 8.1 and the action membership matrix on the real service, with real signed tokens; a self-made account (sign-up switched off must refuse it) and a signed-in account without the `pos_anggota` claim are both refused by every operation (12.3 #7, #8) |
| `tools/uji-coba/app-check.mjs` | App Check in "monitor" mode on SQL Connect and the callable for two days: the share of counter-PC and phone requests that carry a valid token. Enforcement is decided from it (12.3 #9) |
| `tools/uji-coba/fungsi-bangun.mjs` | `aksiPos` cold-start and warm latency over several hours; the free timed-call keep-warm experiment |
| `tools/uji-coba/langsung.mjs` | Live updates on `AntrianCetak` for more than one hour |
| `tools/uji-coba/ubah-skema.sh` | Adds one field to schema.gql with the hand-written rules in place; runs `dataconnect:sql:diff` and `sql:migrate`; takes catalog snapshots before and after (as the spike's `snapshot3.sql`); answers whether the production reconcile drops anything |
| `.github/workflows/rilis.yml` and `periksa.yml` | The pipeline in the 1.5 order, with a manual run for produksi; the read-only health check started by the owner. [rev 3.8] Built (1.5 "The pipeline as built"); the trial runs it on the practice project first and records: the first run's instance creation and wait, `SET ROLE cloudsqlsuperuser` from the deploy login (12.3 #29), the role settings (#30), the non-interactive functions deploy (#31) and the smoke test's answers |
| `tools/uji-coba/pulihkan.mjs` | Backups on; one timed restore of the empty production database into a new instance; then `periksa_aturan` and one nota |
| `tools/uji-coba/beban.mjs` | Load test: two stations at 5× the normal pace plus a month-end report query; records CPU and connections to fix the database size. Then loads a synthetic year (about 15,000 notas, 30,000 stock movements, 1,200 items, 500 customers) and records `EXPLAIN (ANALYZE, BUFFERS)` for `KatalogKasir`, `DaftarHarga`, `DaftarPelanggan` and `TagihanPelanggan` (8.3, 12.3 #14). [rev 3.1, review R-E12] Times `setujui_opname` of 1,000 and 3,000 items and a 1,500-row `kirim_hitung` while 2 tills run `simpan_nota`, and counts `SIBUK` answers (budget 3 s for 1,000 items, 12.3 #25) |
| `web/public/uji-loket.html` | The counter-PC page: save time over the shop's connection (route B, practice copy, test user) and one test nota through the normal print window |
| `tools/uji-coba/katalog.mjs` and `web/public/uji-cari.html` [rev 3.2] | 8.5 on the real service: the `KatalogKasir` pages (time, bytes on the wire, whether the answer is compressed, 12.3 #27) and `KatalogKasirSejak` (time, rows) on the synthetic year; a `subscribe()` on a one-row "newest change" query with `@refresh(onMutationExecuted:)` on the action operations, and whether it fires for route A and route B saves, with `clientCache` set (12.3 #26); whether the role `statement_timeout` of decision 125 is accepted; on the counter PC and both phones, `cari()` per keystroke and the drawing of 30 rows, typed from the 8.5.6 query list |
| `tools/uji-coba/siapkan-latihan.mjs` | Writes practice-copy versions of the import files with every Toko pemilik set to "CV", because the practice copy has one store, marked LATIHAN. The production importer has **no** override. [Builder decision] Reason: production code must have no way to move an item to the other store |
| `tools/uji-coba/putar-ulang.mjs` | Replay of the past Toqoo weeks into the practice copy (11.3). Inputs [rev 3.4 review]: `--penjualan` (Laporan Penjualan of the weeks) and `--stok-toqoo` (Laporan Stok Aktual, for the units). Practice project only |
| `tools/kosongkan-produksi.mjs` | Empties production before the first real nota (proposal 5: "Until the first real nota, production may be emptied and reloaded"), 11.2 |
| `tools/uji-coba/tautan.mjs` [rev 3] | [rev 3.10] Built so far: the client-IP check of 12.3 #17 (decision 246; unit test `tools/uji/tautan-uji-coba.test.mjs`); the rest of this row is still to come. The count-link function on the real service: a call without sign-in reaches it (public invoker, CORS), a wrong code is refused with no database row, one link opened and sent from a phone; the hosting log and the function log are searched for the code; which address `req.rawRequest.ip` carries (the client's or a proxy's) for the throttle (12.3 #17); `buatTautanHitung` refuses a call without sign-in |
| Shelf test, Mon 28 – Wed 30 Dec [rev 3; rev 3.1 names the databases, review R-F2] | About 50 items of one shelf counted through count links on two phones, each opened once from the phone camera's QR scan and once from the WhatsApp text (12.3 #18), including a link opened in one browser and sent from the other, and approved: **(1) as an opening count on production, Mon 28 Dec morning, before the first rehearsal nota** (11.2 step 1a): production then holds no stock movement, so `mulai_opname jenis 'awal'` is accepted (`OPNAME_AWAL_ADA_STOK` is refused only once a movement exists); the approved count goes through `HasilHitungAwal` and `muat-saldo-awal.mjs --dari-opname` into a rehearsal stock load (batch `GLADI-STOK-1`), which the rehearsal notas then sell from, and which `kosongkan-produksi` removes on Wed 30 Dec. This also proves the link function on the very project used on Thu 31 Dec. **(2) as a stock count on the practice copy** (its one store holds all stock and sales). Fallback for (1) if production is not ready on Mon 28 Dec morning: a second, empty practice store `UJIAWAL` on the practice copy, with copies of the shelf's items under codes prefixed `UJI-` (`siapkan-latihan.mjs --toko-uji-awal`; codes are unique across stores, 2.3.7), counted the same way. The result decides, on Wed 30 Dec, whether links are used on Thu 31 Dec (proposal 8) |

### 11.2 Production dress rehearsal (28–30 Dec) and the opening load (1 Jan)

1. **By Mon 28 Dec**, through the pipeline: `pasang_awal`, settings, users (Auth accounts with the `pos_anggota` claim; `pengguna`; PINs), suppliers (`impor_supplier`, before items so Barang K links at once) [rev 3], items, January prices and customers. The CV gets **rehearsal settings**: `mulai_jual` 2026-12-28, a `pengaturan_pajak` row from 2026-12-28 with the real values, and `nama_nota` "GLADI - BUKAN NOTA ASLI". A rehearsal float is loaded with `muat_saldo_awal` `modal_awal` (batch `GLADI-1`).
   1a. **Mon 28 Dec morning, before the first rehearsal nota** [rev 3.1]: the opening-count half of the shelf test (11.1): `mulai_opname jenis 'awal'` with the shelf as its only area, two phones, close, approve, `HasilHitungAwal`, then `muat-saldo-awal.mjs --dari-opname <id> --coba` and the real load as batch `GLADI-STOK-1` (with that day's Laporan Penjualan and Laporan Stok Aktual, `--penjualan` and `--stok-toqoo`, if the shelf's items sold meanwhile, 4.9). Purchases and stock adjustments in the rehearsal are possible only after this batch (`STOK_AWAL_BELUM_DIMUAT`, 4.6 step 4a).
2. **28–30 Dec, rehearsal:** real users and PINs, a nota from each device, printing from the PC and from a phone, a Koreksi with approval, closing the day.
3. **Wed 30 Dec, after the rehearsal:** `kosongkan-produksi`, then the pipeline loads the same files again, now with the real settings (3.1: `mulai_jual` 2027-01-01 for the CV and, [rev 3.14, decision 284] the same for store 2; was 2027-02-01; tax rows from those dates, the CV's `pkp` from the PKP date the owner has sent, or `false` with "not yet" [rev 3.1, a go-live input, 12.3 #22]; the real `nama_nota`). `kosongkan-produksi` leaves Firebase Auth and `rahasia_pengguna` untouched, so **users and PINs survive** and the owner is told so beforehand (proposal 8). Then `periksa_aturan('produksi')`.
4. **Thu 31 Dec:** count on `LembarHitung` sheets (8.2) with the time on each sheet; or, if the owner chose the links on Wed 30 Dec, a `jenis 'awal'` count with links and the sheets as backup (4.9) [rev 3]; after closing, exactly two Toqoo exports (job 11) [rev 3.4 review]: **Laporan Penjualan of Thu 31 Dec** (covering every count day when the count ran over more than one day [rev 3.11], decision 254) and **Laporan Stok Aktual** (for its names and units only), the inputs of 4.9 "Count-day sales"; no customer list, unpaid-tempo list or Harga Modal is exported any more; [rev 3.3] after the closing, the owner finishes the final sheet Piutang awal (templat-pelanggan) and sheet Utang lama (templat-barang) from his draft of Sun 27 Dec, which was loaded into the practice copy when it arrived (the rehearsal from Sat 26 Dec uses a test list in the sheet's format, dated before the rehearsal's `mulai_jual`, decision 134). An approved opening count is exported (`HasilHitungAwal`) to the opening-load Excel **before** any emptying of production, because `kosongkan-produksi` removes it too.
5. **Fri 1 Jan:**
   1. `tools/muat-saldo-awal.mjs --coba` (with `--dari-opname <id>` when the count was made with links, 4.9) for stock, Piutang awal and float: the action runs inside a transaction that is rolled back, and the tool prints the totals and every unmatched row (4.5 "Opening load").
   2. The real load, batch by batch.
   3. **Reconcile three totals:** [rev 3.4 review] the number of items and the total quantity in base units (`DaftarStokAwal`) against the count sheets, after the count-day sales the tool took out (its report lists them); the stock value (`DaftarStokAwal`) against the `--coba` dry run's total of count × Harga modal per base unit, which the dry run prints with the items whose Harga modal is 0 listed, because the count sheets carry no money; Piutang awal (`DaftarPiutangAwal`) against the owner's list (the "Total Sisa CV" line of sheet Piutang awal's status block) [rev 3.3; it was Toqoo's list; rev 3.4: an empty list reconciles as 0 against 0, and no batch is loaded]. The tool's report of rows marked "Belum dicek dengan pelanggan" is handed to the owner with it. If they do not reconcile, the load is fixed by emptying and reloading (steps 3 and 5.1–5.2), which is allowed only because no real nota exists yet; it may run into Sat 2 Jan, the spare day.
   4. **Only after the three totals reconcile:** one test nota is saved, printed, corrected and cancelled, through today's session opened by the float batch. It stays in the CV's books with no effect on sales or PPN (proposal 8). This first nota dated in 2027 **closes the emptying window**: `kosongkan-produksi` refuses from then on.
   5. The owner signs `DaftarStokAwal` and `DaftarPiutangAwal` [rev 3.3]; the drawer session is closed. On Sun 3 Jan the cashier opens the day as usual.
6. **Store 2 is loaded together with the CV** [rev 3.14, decision 284; it was a separate load on Sun 31 Jan]: the count of Thu 31 Dec, the load of Fri 1 Jan (stock, float, `--coba` first, the three totals reconciled and `DaftarStokAwal` signed per store), the test nota and the first selling day Sun 3 Jan are the same days as steps 4 and 5 for the CV, with `--toko TOKO2` and its own batches and its own drawer session. Its tempo notas of January 2027 no longer exist as an opening load, because it sells in the app from 3 Jan; its 2026 tempo notas (the "Toko kedua" rows of the owner's sheet Piutang awal, reconciled against its "Total Sisa Toko kedua" line and signed on `DaftarPiutangAwal` [rev 3.3]) do not exist: the owner said on 9 Dec 2026 that store 2 has no unpaid tempo notas from 2026, so no opening debts are loaded for it and its opening load is stock and float only (the tool loads none for it, 2.3.13, 4.5). The "Toko kedua" rows of sheet Utang lama are made final with the CV's, 4.8 [rev 3.3 review]. [rev 3.1, review R-F8] Store 2's purchases before its load are refused (`STOK_AWAL_BELUM_DIMUAT`); goods bought for it before the load reach the app through the count and the load. Emptying and reloading stays allowed for both stores until the first nota dated in 2027 (step 5.4). A wrong stock row is fixed after that only by `sesuaikan_stok` with the owner's approval, and a wrong Piutang awal row cannot be corrected (2.3.13). [rev 3.3] A debt found later, in either store, is loaded as a later batch (2.3.13), never as a 2027 sale: from a copy of the file whose sheet Piutang awal holds only the new rows, reconciled against that copy's "Total Sisa" line and signed on its own `DaftarPiutangAwal` [rev 3.3 review].

**`kosongkan-produksi` guards** [Builder decision: the owner's rule allows emptying until the first real nota, so a loaded opening batch does not block it]:
- It refuses if any `nota` has `tanggal >= '2027-01-01'` (the 1 Jan test nota included).
- It refuses unless run from the manual `rilis.yml` job with `--lingkungan produksi` and the operator types the project id and the word `KOSONGKAN`.
- As the owner role, in one transaction: `ALTER TABLE … DISABLE TRIGGER USER` on the 45 tables of schema.gql (all of 2.3 except the hand-written `rahasia_pengguna`), delete their rows, re-enable the triggers, then `periksa_aturan('produksi')`. `rahasia_pengguna` and `_migrasi_sql` are not touched.
- The job and the tool are deleted from the repository after the first selling day (Sun 3 Jan), so the pipeline can no longer run them.

### 11.3 Replay of past Toqoo weeks (practice copy only)

The replay is the arithmetic proof from about Sun 20 Dec and part of go-live check 4 (proposal 8: "two full past weeks of Toqoo sales, Mon 30 Nov to Sat 12 Dec, through the same saving routine, at the prices Toqoo sold at"). It needs Toqoo's sales export with nota lines and times (job 4); without it, the cashiers key the days instead (9A-6). [rev 3.4] The export is Toqoo's **Laporan Penjualan**, one row per nota line (columns in 4.9 "Count-day sales"; 12.3 #15 is settled): lines are grouped by No Invoice, the instant is Tgl Input, and there is **no SKU ID, no payment method and no customer key** in it. The tool also reads Toqoo's **Laporan Stok Aktual** (`--stok-toqoo`), only for each product's Satuan (Mapping below). [rev 3.4 review, decision 154] **Day and instant:** a nota belongs to the day of its Tgl Transaksi (the day Toqoo's own reports count it in); its instant is Tgl Input when that falls on the same date. A nota typed on a later day (measured: 52 of 6,506 invoices in the 2026 export) is replayed at the end of its Tgl Transaksi day, after that day's last same-day nota and before `tutup_sesi_kas`, in Tgl Input order, and listed as "diinput belakangan"; its instant is then not the real one, so a price change between the two days is not tested on it.
- **Where:** the practice project only, through `_jalankan_aksi_pada` (`db/latihan/`, jalur T, owner role). Nothing of it exists in production.
- **Store:** the one practice store (all items, 11.1 `siapkan-latihan.mjs`), with `mulai_jual` and a `pengaturan_pajak` row from 2026-11-30 (3.1), `stok_minus 'peringatan'`, and `batas_diskon_bebas`, `batas_diskon_bebas_persen` (100) and `batas_ongkir_bebas` at their maximum, because Toqoo's past discounts and fees were given without this app's approvals.
- [rev 3.4] **Mapping** (decision 137): each line's Nama SKU, normalised (lower case, trimmed, inner runs of white space made one space), is looked up in the normalised `barang_toqoo.nama_toqoo`; the unit is the item's `satuan_jual` that matches the Satuan Toqoo gives that product in its Laporan Stok Aktual, trimmed, without case and through the map of Toqoo's short forms in 4.9 (decision 153); an item with one selling unit takes QTY as base units; a line of an item with several units whose Satuan matches none of them makes the nota **skipped and listed** ("satuan tidak cocok"), never replayed in base units [rev 3.4 review]; QTY as given (a fraction on an item without `qty_pecahan_boleh` is refused `QTY_HARUS_BULAT` and reported, which is what the replay is for). A nota with a line whose name matches no item, or matches items of more than one `barang`, is **skipped and listed** with its lines, never guessed. Measured on the owner's 2026 export against Toqoo's own product names: 1.4 % of sold lines carry a name no current product has (products renamed or deleted since), and 0.7 % a name two Toqoo products share; exact, not normalised, matching would leave 2.7 % unmatched.
- [rev 3.4] **Every replayed nota is sold to Umum and paid tunai**, as `eceran` (decision 138). Why: the export has no payment method; customers are typed fresh, so there is no customer key to map Nama Pelanggan to (`pelanggan.nama_toqoo` is dropped); and price tiers, tempo, faktur pajak and approvals are proven by the db tests (10.2) on the same routine, while the replay proves what only real data can: the arithmetic of real carts (rounding, the PPN split, discounts and fees) and the saving routine under a real day's load. Toqoo's sold price is put in force as the Standar price at the nota's instant (step 2), so Umum pays exactly what Toqoo charged. A nota marked Faktur Pajak in Toqoo is replayed as `eceran` and listed (its total is the same; only the PPN basis per line differs).
- [rev 3.4; rev 3.4 review, decision 155] **Amounts:** the columns ending in /Inv repeat the invoice's figure on each of its lines, so they are read **once per No Invoice** (the tool checks that they are equal on every line of the invoice and skips and lists one where they are not). The delivery fee is Total Biaya Tambahan/Inv; `total_tampil` is Total Price/Inv; the nota discount (the app has one per nota, split over the lines, 3.4) is **derived so that the total is Toqoo's**: Σ Gross Price + Total Biaya Tambahan/Inv − Total Price/Inv. When that differs from Σ Total Diskon/SKU + Grand Diskon/Inv the nota is replayed with the derived discount and listed as "diskon tidak konsisten". Measured on the 2026 export: the derived discount is never negative; it differs from the sum of the discount columns in 442 of 6,506 invoices (6.8 %), mostly a Grand Diskon/Inv that Toqoo shows but did not take off Total Price/Inv (422 of the 1,531 invoices with one); summing the columns would have made those notas disagree with Toqoo's total by design. A nota with Kode Retur/Inv is left out on both sides of the comparison and listed.
- **Order of calls, per day, in time order** (each call with its own Toqoo instant as `p_waktu`):
  1. `buka_sesi_kas` at the day's first nota minus one minute.
  2. Before each nota, for each line whose sold price differs from the price in force at that instant: `ubah_harga` at the nota's instant minus 1 ms, so `_harga_berlaku(…, ctx.waktu)` (4.3) finds the price as sold. Price rows are time-bounded, so these past rows never change today's prices.
  3. `simpan_nota` with the Toqoo nota's lines (mapped by name as above), customer Umum, one `tunai` payment of the total, the discount and the fee as above; `total_tampil` is Toqoo's total [rev 3.4; until rev 3.3 items were mapped by Toqoo ID and customers by `nama_toqoo_kunci`, which the export cannot support].
  4. `tutup_sesi_kas` after the day's last nota, counting the expected drawer.
- **Report:** per day, the app's sales total against Σ Total Price/Inv of the same notas in Toqoo's report, to the rupiah, and the drawer the closing expects against the same sum [rev 3.4: not per payment method, which the export lacks]; every refused or skipped nota with its code (or "nama tidak cocok", "nama ganda", "satuan tidak cocok", "/Inv tidak sama", "retur") and Toqoo number; the notas replayed but listed ("diskon tidak konsisten", "diinput belakangan", a Faktur Pajak nota as `eceran`) with their count per day [rev 3.4 review]. A refusal is explained one by one; it never changes a rule.

---

## 12. Decisions and open unknowns

### 12.1 The five decisions with the most consequence

1. **Rules as triggers, uniqueness only through `@unique`, and re-applied SQL with a health check.**
   - Reason: the reconcile drops hand-written CHECK and UNIQUE constraints and resets FKs [Spike: Q1].
   - Partial unique indexes are replaced by nullable "single-use" columns with `@unique`: `kunci_tetap`, `nota_akhir`, `membalik_mutasi_id`, `toko_terbuka`, `kunci_putusan`, `kunci_pakai`, `mengganti_nota_id`.
   - Deletion is refused by trigger on every table, cascades included.
2. **One envelope (`_proses_aksi`) for all three routes, with refusals as data.**
   - `_tolak` raises PT400 only inside an inner subtransaction. The outer level logs to `daftar_galat` and returns `{ok: false, kode, pesan, ref_galat}`.
   - Reason: a RAISE reaches the device only as `"raise exception"` [Spike: Q3]. The subtransaction keeps numbers gap-free and the log survives [Spike: Q7].
3. **`permintaan_aksi` is both the route-B slip and the idempotency record.**
   - It has an `id` key, one row per attempt, and `kunci_tetap @unique` set only on `ok`. A duplicate gets a replay row in the same request.
   - Only `ok` is final, so the same key can be resent after a refusal.
   - Reason: the SDK resends silently, and the proposal says a cart never gets a new key. This deviates from the spike's `key: kunci` slip, so it is the first emulator test.
4. **A fixed lock order with a store-level advisory lock:** key lock, then store lock(s) by ascending `toko_id`, then the counter at write time, then layers `FOR UPDATE` in FIFO order.
   - Reason: it is deadlock-free by construction, it covers prices, sessions and stock in one place, and two stations need no finer grain [Spike: Q6 control].
5. **The time comes in, and bodies never read the clock.**
   - `ctx.waktu = now()` is set only at the entry points. The WIB date comes from `tanggal_wib`.
   - The time-shifted `_jalankan_aksi_pada` lives in `db/latihan/`, which production never receives, and is owner-only where it exists; `periksa_aturan('produksi')` fails if it is present.
   - Reason: the 00:30 and 23:30 month-boundary tests and the practice replay need a fixed time, and no production path may accept one.

### 12.2 All builder decisions (one line each)

| # | Decision | Reason |
|---|---|---|
| 1 | `packages/kontrak` holds actions, roles, codes, zod payloads | One source for web, functions and tests |
| 2 | Names `pos` / `posdb` / `pos-instance` in both projects | Fixed role names for the tools |
| 3 | Coded values are lower-case text checked by trigger; no enums or custom types | Reconcile behaviour for types unknown |
| 4 | Actor columns are plain uid text | No CASCADE path from users to ledgers |
| 5 | Self-references are plain UUID columns checked by trigger | Avoid SET NULL on append-only rows |
| 6 | PKP lives only in `pengaturan_pajak` | The proposal makes PPN a dated setting |
| 7 | No e-mail column in `pengguna` | Staff e-mail stays in Firebase Auth |
| 8 | `barang_toqoo` as the 28th table [rev 3.4: it now carries only the old Toqoo names for the search and the count-day and replay name mapping, decisions 135, 137] | The template's proposed "Kode Toqoo" mapping |
| 9 | Codes unique case-insensitively through `kode_kunci` (lower) columns with `@unique` | Templates compare codes without case; functional unique indexes would be dropped |
| 10 | `harga.harga NULL` = tier withdrawn | "To stop selling a tier, the owner tells me" needs a record |
| 11 | Delivery fee is not discounted | It is a separate taxable line; ask the consultant |
| 12 | Nota total must be > 0 | Payment rows need `jumlah > 0` |
| 13 | Fixture helpers of 3.6 (5–9, and the fixture-4 helpers) TS-only for now; purchases use the SQL twin `hitung_pembelian` (rev 3) | Phase 1 does not use them in SQL |
| 14 | `ctx` is jsonb | No custom types |
| 15 | Only `ok` is final for a key | A refusal leaves nothing; the same cart keeps its key |
| 16 | Unknown payload keys are ignored; `versi` for breaking changes | Older devices keep working |
| 17 | One compact audit entry per action | The ledger rows are the full record |
| 18 | At most 150 lines per nota | A technical guard; the trial needs 60 |
| 19 | "Cheaper tier" is judged per line on effective prices | Tiers are not ordered for every item |
| 20 | Cash needs a session opened that day | Each day's cash belongs to that day's closing |
| 21 | Commission ≤ nota total | No other limit in the sources |
| 22 | Every Koreksi and Batalkan carries an approval row, also the owner's | One path; it appears in the closing |
| 23 | A store advisory lock instead of item-row locks | Covers prices, sessions and stock; deadlock-free |
| 24 | Route B slip with an `id` key and replay rows | One round trip on a silent resend |
| 25 | `db/skema/skema.sql` committed; `test:db` needs no emulator | Fast CI; a test keeps it current |
| 26 | The time-shifted entry exists only outside production (`db/latihan/`), owner-only, checked by `periksa_aturan` | A GUC is not a gate; no production path may set the time |
| 27 | Imports are all-or-nothing per call, with the template rules (CONTOH refusal, empty keeps, identity downgrade) applied in the database | A re-run never leaves half a file, and every device gets the same result |
| 28 | The production importer has no store override; practice files are rewritten by the kit | No way to put one store's goods under the other |
| 29 | The cashier customer list shows only the last 4 identity digits | Personal data |
| 30 | `muat_saldo_awal` is jalur T only, through the owner-only `jalankan_aksi_pipa`; the `modal_awal` batch opens the first session; the tool maps Toqoo item keys and has a dry run [rev 3.4: it maps Kode barang; nothing is read from Toqoo for the load, decisions 135, 136] | The load runs from the pipeline; the float needs a drawer; Toqoo's files carry Toqoo keys. [rev 3.3] Piutang awal is keyed by Kode pelanggan (decision 128) |
| 31 | Overdue = due date passed (`jatuh_tempo < today`) | The ordinary meaning |
| 32 | Store labels: "CV" → `CV`, "Toko kedua" → `TOKO2` | The template's labels need fixed codes |
| 33 | Views have scalar fields only | Filtering on a view's ref is untested |
| 34 | Route C: `SECURITY DEFINER` entries; the IAM user is a member of `pos_peran_fungsi`, which holds EXECUTE on `jalankan_aksi` only; jalur `'C'` comes from that membership | The proposal's "rights on routines only"; a session setting is not a gate |
| 35 | Only tunai needs a drawer session; transfer and tempo do not | They touch no drawer |
| 36 | No function is executable by PUBLIC; `0980_hak.sql` grants an explicit allowlist | PostgreSQL and the Firebase CLI grant EXECUTE broadly by default |
| 37 | Every client operation uses `@auth(expr:)` on the `pos_anggota` claim; sign-up is off | A self-made account must not reach the append-only tables |
| 38 | Envelope refusals keep a stub, not the payload; payloads over 256 KiB are refused | Non-members can cause these rows, and they are kept forever |
| 39 | `lock_timeout` 5 s inside `_proses_aksi` (→ `SIBUK`); a statement timeout is a request failure | 57014 cannot be caught; 55P03 can |
| 40 | Koreksi settles money with a `pindahan` row plus the difference; a mismatch with the device's `selisih` is refused | Payments must add up to the new total, and money received earlier stays where it was received |
| 41 | A registered customer without tempo terms has limit 0: tempo only with a `tempo_lewat` approval, due the same day | Keeps the 9A-5 "Tempo with two payments" workaround open without new terms |
| 42 | Delivery fee above `batas_ongkir_bebas` (default Rp 500,000) needs approval | Proposal 3: every typed money figure is limited or approved |
| 43 | Transfer and Tempo can be switched off per store; the bank account text is a store setting snapshotted on the nota | Proposal 8 Pengaturan "payment methods"; reprints stay exact |
| 44 | Toqoo-era returns are flagged `retur_toqoo` on the cash-out and on the stock adjustment | Consultant Q12 default: both flagged |
| 45 | The current drawer, a customer's open bills, today's notas and a nota by number stay readable by store 2's cashiers | The owner-only rule names reports and stock value; the till still needs these |
| 46 | `kosongkan-produksi` is allowed until the first 2027 nota, with a typed confirmation, and is deleted after 3 Jan | Proposal 5 allows emptying until the first real nota |
| 47 | ~~The opening load converts Harga Modal through `isi` and uses a qty-weighted average for merged Toqoo items~~ Superseded by decision 136 [rev 3.4] | Toqoo's report is per Toqoo unit and per Toqoo item |
| 48 | Route A keeps the SELECT form; the DML slip form is deployed beside it in the trial | SELECT is proven end to end; DML is the documented statement kind |
| 49 | Paper notas use the paper date for settings, prices and due date; cash goes to today's drawer | Proposal 4: the paper nota keeps its date; the cash is in today's drawer |
| 50 | The PIN hash is peppered (HMAC with a Secret Manager key) and still travels through `server.gql`; the function has no own database line | Proposal 3: no own line in normal use; a leaked hash is useless without the pepper |
| 51 | One supplier list for both stores; terms and debts per store (`syarat_supplier_toko`, `_sisa_utang` per store) [rev 3] | Proposal 5: "entered once … what each store owes it is kept per store" |
| 52 | Supplier names are keyed by `_nama_kunci` (U+0020 folded only) | The sheet's Cek uses TRIM; NBSP names are loaded and reported, not merged |
| 53 | `supplier.pkp` may stay NULL; the first purchase asks and stores the answer | The templates allow "not known yet" and forbid defaulting it to false |
| 54 | Purchase PPN is split per line with the buying store's settings row on `tanggal_nota` | The supplier's faktur is per line; per-line sums equal fixture 4's total figures |
| 55 | Cost basis = price before PPN only when the supplier and the buying store are PKP on the invoice date; never by store code | Owner's note of 6 Dec: the CV's PKP is still in progress |
| 56 | The faktur receipt does not change cost; it decides the PPN period only | Sold stock cannot be revalued; Phase 3 reads `faktur_masukan` |
| 57 | Goods and freight are each rounded once per base unit and added; both remainders are posted | Fixture 4's "188,288 + 31,415"; proposal 6 point 5 |
| 58 | Effective layer cost = `biaya_satuan + biaya_tambahan`; every outflow and return uses it at that moment | Keeps money = stock + HPP with late freight (3.7, 1,500 runs) |
| 59 | Late freight is settled per layer, not per nota line | Stock value and period HPP need no more; the margin view labels it |
| 60 | `_selesaikan_stok_minus` runs after every rise of a layer, oldest open movement first, FIFO layers | The k-th unit sold costs the k-th unit received (oracle, 3.7) |
| 61 | A purchase reversal first undoes the layer's settlements and moves every sale taken from it to an open movement (`pindah_lapisan`), then empties the whole layer; the replacement or the next layers settle them [rev 3.1, R-E4] | Nothing can return into a reversed layer; 3,000 random runs (3.7) |
| 62 | A purchase with an active freight split cannot be reversed until the split is reversed | Every freight rupiah stays on a visible line |
| 63 | Purchase, freight and supplier-payment reversals carry an approval decided by `pemilik` | Proposal 5 "with your approval"; the Koreksi path of decision 22 |
| 64 | The reversal row's key is `md5(kunci || ':pembalikan')` | One request, two rows, deterministic, no extension |
| 65 | A freight bill covers one store's lines only (`ONGKIR_TOKO_LAIN`) | Two legal entities; never one store's costs on the other's goods |
| 66 | A freight bill is always its own action, also when it comes with the goods | One path for late and early bills |
| 67 | Every supplier payment is allocated in full to named bills | "The purchases it pays"; no invisible advances |
| 68 | An overpayment stays as a credit on the bill and can be carried to another bill (`kredit`) | No refund path until the owner answers (12.4 #5) |
| 69 | Bank-out entries (`tempat 'rekening'`) are owner only | The account holder records the account |
| 70 | Counter cash for goods stays a cashier's `pembelian_tunai` entry, attached to the purchase later | Proposal 5; the drawer is moved once |
| 71 | One open stock count per store | Two counts would adjust one difference twice |
| 72 | A count is approved only after counting is closed | No rows arrive during review |
| 73 | Link code in the URL fragment; HMAC with its own pepper; never stored | No code in logs or in a leaked copy |
| 74 | [rev 3.1, R-F9] A link is single use and records the opening and the sending device; binding to the first phone is a per-link option, off by default (12.4 #6) | Proposal 5 "whoever holds it can send one count"; a counter must not be locked out mid-count |
| 75 | Phone times are shifted by the send-time offset, then clamped and flagged | A wrong phone clock must not move the sold-while-counting time |
| 76 | The link's item list is a separate NO_ACCESS read, never in an answer | Answers are stored forever in `permintaan_aksi` |
| 77 | Throttle in memory only, per IP and per link, counting every non-ok answer [rev 3.1, R-E8] | 256-bit codes; failures must not fill the database |
| 78 | Regular links split areas; a recount link replaces its areas' rows | Proposal 5; no double count |
| 79 | An item counted in several areas is compared at its latest typed time | One comparison per item (12.4 #9) |
| 80 | Found goods enter at the latest effective cost; missing goods leave at FIFO | No cost on a phone; proposal 5 "at FIFO cost" |
| 81 | Owner-only report columns are separate `…Nilai` views | A column cannot be hidden per role in one view |
| 82 | Past stock is reported at month ends (`VStokAkhirBulan`) | A per-day view is items × days rows (12.4 #13) |
| 83 | Sales report rows by event date: + on the nota date, − on the end date | Rule 6; past periods never change |
| 84 | Expense categories per store | Two sets of books |
| 85 | Purchases keep the supplier's own invoice number; no app number | The invoice is the supplier's document |
| 86 | A purchase unit must be a `satuan_jual` of the item | Its `isi` is then known |
| 87 | Supplier writes take both store locks, then the global lock `(7103, 0)`; `impor_barang` takes 7103 after its store lock [rev 3.1, R-E13] | Readable name refusals; no deadlock with `impor_barang` |
| 88 | Link callers are `tautan:<id>`; user uids may not contain `:` | A link can never act as a user |
| 89 | `pengaturan_pajak.ppn_ongkir_dikreditkan` (false) | Consultant Q14 changes a setting, not code |
| 90 | A 2026 supplier bill paid from January is `kas_keluar_lain` with `utang_supplier_lama` [rev 3.3: in the store whose goods it bought, decision 133] | Proposal 5; consultant Q11 |
| 91 | The faktur credit follows the purchase's own cost decision; a date disagreement is a warning and a dated `keputusan_ppn_masukan` row [R-E2, R-F5] | One decision per document: PPN is cost or credit, never both, never neither |
| 92 | A back-dated `pengaturan_pajak` row only with an owner's approval and only while no nota is dated on or after it [R-F3] | A saved nota never changes; purchases are settled by Koreksi or a decision |
| 93 | The CV's default is "not PKP until the date is known", departing from consultant Q1 [R-F3] | Charging PPN without being PKP is not allowed |
| 94 | One supplier document in one store: the other store's same supplier and number refused, owner-confirmed exception [R-F1] | Never one legal entity's invoice in the other's books |
| 95 | No purchase, freight bill or adjustment before the store's opening stock batch (`STOK_AWAL_BELUM_DIMUAT`) [R-F8] | Goods bought before it are on the shelf and arrive through the count and the load [rev 3.4 review wording] |
| 96 | The senior path is the setting `pembelian_oleh_senior` with an owner's approval per entry, and a `pembelian` read class [R-F4] | 9B-24 "they enter and you approve" |
| 97 | The writer allowlist includes the read-only helpers the views call; a lint keeps them STABLE and lock-free [R-E3] | Views run as the writer role |
| 98 | `buka` uses a fresh key on every open [R-E6] | A dead link must never answer `ok` again |
| 99 | Links are made by a separate signed-in function with a literal-aksi operation; the public function holds no jalur S operation [R-E7] | A bug in unauthenticated code must not reach PIN-trusted actions |
| 100 | Effective count rows: newest used, not withdrawn link that sent rows for the area; withdrawn links never count [R-E9] | No area wiped by a recount that skipped it; one rule for every case |
| 101 | Closing a count kills its unused links for good [R-F7] | Proposal 5; no old QR code counts during review |
| 102 | `setujui_opname` previews each value, writes `hasil_opname`, posts, then asserts equality [R-E10] | `hasil_opname` is append-only and is pointed to |
| 103 | Laporan pengeluaran split: drawer cash-outs in the laporan class, everything else owner only [R-E11] | Bank rows and supplier payments reveal cost |
| 104 | Reversing a payment whose bill was corrected or credited away needs `tarik` [R-E5] | A reversed bill must never show as owed |
| 105 | `bobot numeric(22,8)`; type-level `@unique` on `baris_pembelian.lapisanStok` [R-E18] | Exact weights for fractions; the proven `@unique` form |
| 106 | The consultant reads a cost-free input-PPN view (class `pajak`) [R-F12] | The consultant files the PPN return; 12.4 #21 |
| 107 | `barang_toqoo.nama_toqoo` (nullable, ≤ 100), filled by `impor_barang` from Toqoo's product export (optional `toqoo` rows) [rev 3.2; rev 3.4: the export is Laporan Stok Aktual, decision 135] | The search looks in the old Toqoo name; one item can merge several Toqoo items, each with its own name, so the name sits on the existing per-ID row, not on `barang`; no new table |
| 108 | The device copy stays fresh by polling `KatalogKasirSejak` every 60 s while the Kasir screen is visible, at once on focus and after own saves, with a 5-minute overlap; SQL Connect realtime not used for it in Phase 1 [rev 3.2] | A realtime refresh resends the whole query result and does not see route C or tool writes; polling is about 157,000 operations a month for 3 devices and 2 stores; any excess over the free 250,000 (with the app's other operations) costs cents, and egress (about 1–2 GB a month) stays under the free 10 GiB |
| 109 | `VKatalog.diubah_terakhir` (newest of item, unit, price, stock movement, Toqoo row) with index `mutasi_stok (barang_id, dibuat_pada)`; moving a Toqoo ID touches both items [rev 3.2] | A change marker without a new table or trigger; every source is written with the database's `ctx.waktu` |
| 110 | The search runs on the device over its copy (`packages/cari`), never as a database query per keystroke [rev 3.2] | A round trip per character is slower than typing; prices and stock are decided at saving anyway |
| 111 | Every query word must match; PERSIS > AWALAN > SEBAGIAN (3+ letters) > MIRIP (1 edit from 4 letters, 2 from 8, same first letter; #119); numbers and sizes only PERSIS or AWALAN; a code-only word counts at most as SEBAGIAN [rev 3.2; rev 3.4: the `_NOL` tiers for zero-padded name numbers, #148; digits still never fuzzy, #147] | 8.5.3: short product words; "9" must not find "19"; category-letter codes must not outrank names |
| 112 | Ranking: whole code, weakest tier, tier sum, where the words matched (#120), favourite, recent, use count, name starts with a query word, unmatched name words, leading name words covered (#127), natural name order, code, id [rev 3.2, review fix] | 8.5.3; the owner's "best match first", then the cashier's own habits |
| 113 | A small synonym list (triplek/triplex/plywood/multiplek, plafon/plafond, sekrup/screw, thinner/tiner, papan/board, the unit words, …) in Phase 1, as data the owner can extend; a 5+ letter typo of a member reaches the group as MIRIP [rev 3.2, review fix; rev 3.4: groups and the short-member rule of #149] | The same sheets are called by all three names at the counter and in Toqoo |
| 114 | Recents (30), favourites (60) and use counts (500) per user per device in `localStorage`; no table or action [rev 3.2] | A typing convenience, not a record; nothing in it needs the database; 12.5 #6 |
| 115 | Search on every keystroke without debounce, coalesced to the newest text once per animation frame; 30 rows; Enter adds the default unit, qty 1 or the `5*` prefix; F2 stars; typo rows under "Mungkin maksud:" [rev 3.2, review fix] | Measured p95 below 2 ms at 5,000 items (8.5.6); on a loaded CPU the frame never draws stale text; keyboard only, as the owner asked |
| 116 | The device copy is kept in IndexedDB; the search index is rebuilt only when a searchable field changes [rev 3.2] | A reload or a short outage starts from the copy; stock and price changes cost no rebuild |
| 117 | No operasional read selects a cost field or a `…Nilai` view, checked by an exact field list for the catalogue queries and a named deny-list for every operasional query; `PersetujuanMenunggu` limited to the counter's kinds [rev 3.2, review fix] | The cashier's device copy must never hold harga modal or nilai stok (owner's rule, proposal 5) |
| 118 | Sheet sizes are indexed in mm and cm; a size written with units also as a plain size; a unit word after a number is soft [rev 3.2] | "1220x2440", "122 x 244" and "20cm x 4m" are all written for the same goods; "9mm" must find "Plywood 9 Meranti" |
| 119 | Matching additions after the 7 Dec review: a typo keeps the first letter (or swaps the first two); a word without vowels matches the consonant skeleton ("kng"); a one-letter exact match counts as a prefix; "abu2" = "abu abu"; fractions are one number; "mili", "senti", "dim" are unit words; value-equal numbers ("1.220" = 1220, "1,50" = 1.5, "09 mm" = 9, "08" = 0.8); the lone x of "20cm x 4m" is not indexed [rev 3.2] | Each is a failing query from the review (10.5 `emas-toko.test.ts`): Indonesian counter spelling, Toqoo-era names and hardware sizes |
| 120 | Ranking rule 4 scores where each word matched (2 name or code, 1 synonym there or old name or Toqoo code (rev 3.4: Toqoo codes no longer searched, #140), 0 kategori only); new rule 7 "the name starts with a query word"; numbers, units and 1–2-letter words are not unmatched name words; natural name order, then code, then id [rev 3.2] | MDF listed under kategori "Plywood" came first for "triplek 9"; mouldings and tools ("List Plafon PVC", "Cutter HPL") came before the goods; vendor codes ("TK 001 AB") pushed plain items down; "plywood" sorted 12 before 6; input order decided exact ties |
| 121 | `cari()` takes off the quantity prefix and returns `qty`; each row gives `bidangLain`, the fields a word was found only in; `sorot` and `bidangLain` are computed on first read; a limit above 64 sorts; bad options are guarded; a repeated id is refused [rev 3.2] | The web cannot forget `pisahQty`; the screen can show the old name or kategori exactly when it explains the row; large limits cost 29 ms instead of 357 ms at 20,000 items |
| 122 | The device copy of the catalogue is kept per project and store, not per user, and a fresh copy is refreshed (not reloaded) at sign-in; `KatalogKasir` pages have no `aktif` filter and are ordered by `satuanJualId` [rev 3.2] | Every member of a store gets the same rows, so a change of cashier need not download 1 MB; a filtered or `kode`-ordered page could skip a row silently until the next full load |
| 123 | `PersetujuanMenunggu` (operasional) returns only the counter's approval kinds; the purchase, freight, supplier-payment, `pajak_surut` and `penyesuaian_stok` kinds move to `PersetujuanMenungguPemilik` (pemilik) [rev 3.2] | Their `rincian` (type Any) carries supplier names and purchase prices, which no field-name check can catch, and only `pemilik` decides them |
| 124 | `simpan_barang` moves a Toqoo ID that belongs to another item (as `impor_barang` does), touches both items and reports the move [rev 3.2] | One rule for both paths; the change marker brings both items to every device |
| 125 | `statement_timeout` 120 s and `idle_in_transaction_session_timeout` 60 s on the app's database roles [rev 3.2] | The 5-minute overlap of `KatalogKasirSejak` holds only if no write transaction runs longer than 5 minutes |
| 126 | `impor_barang` is sent in parts of at most 200 KiB, Barang rows with their own Satuan & Harga rows, then the Toqoo names as their own calls; a Toqoo name over 100 characters is cut and warned, never a row error [rev 3.2] | A whole catalogue file (about 415 KB, plus 85 KB of names) is over the 256 KiB payload cap; a foreign file must not block the owner's import |
| 127 | Ranking rule 9: the number of leading name words (up to 3) the query covers without a gap breaks ties before name order [rev 3.2, recheck] | "putih hpl" listed "HPL Postforming Putih 0,6mm" before "HPL Putih Doff 0,8mm" on an independent catalogue, because both left one word unmatched and "postforming" sorts before "putih"; the owner's own example must put the plain item first without sales data |
| 128 | Piutang awal comes from the owner's own list, sheet Piutang awal of templat-pelanggan (version 3), keyed by Kode pelanggan; Toqoo's Laporan Piutang is an optional cross-check only, and Nama di Toqoo serves the replay only [rev 3.3; rev 3.4: Nama di Toqoo and the cross-check removed, decision 139] | The owner's note of 7 Dec: Toqoo recorded sales only, its receivables were not kept up to date; a list keyed by Toqoo names would carry those gaps into the app |
| 129 | The load tool numbers a row without Nomor nota `AWAL-<kode>-<n>` (unique per store, continued across batches), uses the store's first selling day for an empty Jatuh tempo, and loads rows not yet checked with the customer, marking them in `catatan` and listing them in its report [rev 3.3] | The owner often has no nota number or due date; an unchecked debt is still owed and must count in the customer's limit, while the owner sees which ones to confirm |
| 130 | Each Piutang awal batch is reconciled against the total of the owner's list for that batch, per store (a later batch is read from a copy holding only its new rows), and printed as `DaftarPiutangAwal` (owner only) for the owner's signature, like `DaftarStokAwal` [rev 3.3] | Rows cannot be corrected after the load (2.3.13); the signed page is the owner's agreement with what was loaded |
| 131 | A later `piutang_awal` batch with a new `nomor_batch` is allowed after the store's notas exist: owner only, jalur T through the pipeline, logged, `tanggal_asal` kept, never a 2027 sale; the routine refuses an already-loaded `nomor_asal` (trimmed, without case); the tool stops on every row of a customer who already has Piutang awal in that store until the owner confirms it with `--muat-juga` [rev 3.3; review] | Old debts are poorly documented; one remembered in February must be recordable without inventing a sale, and without loading the same nota twice |
| 132 | The old store's supplier debts are listed in sheet Utang lama of templat-barang (version 4) and not loaded; each `utang_supplier_lama` payment names a listed nota; a record `utang_awal` is designed once consultant Q11 is answered (12.3 #28) [rev 3.3] | The owner's note: hutang must be documented in the new app; whose books the 2026 debts belong to is Q11, so loading them now could put them in the wrong entity |
| 133 | [rev 3.14: store 2 is loaded on Fri 1 Jan with the CV, decision 284; read "Sun 31 Jan" below as that load] A listed old supplier debt for Toko kedua's goods, and store 2's January 2027 bills received in Toqoo and unpaid at its load, carry "Toko kedua" in sheet Utang lama's Catatan and are paid by store 2 only (outside the app until Sun 31 Jan, then in a TOKO2 session or from TOKO2's account), never with the CV's money [rev 3.3 review] | Those goods enter TOKO2's stock at its load; paying for them from the CV's drawer in January (the only session then) would move one store's debt to the other. Store 2's January bills cannot be purchases in the app before its load (decision 95) and had no place at all |
| 134 | Every Piutang awal row is dated before its store's `mulai_jual` and the batch is dated no later than today; `muat_saldo_awal` refuses any other row, in the first batch and in later ones (the practice copy's dates are moved by the tool, not the routine) [rev 3.3 review] | A later batch may come at any time; without the bound a 2027 credit sale could enter as Piutang awal, outside sales, PPN, bonus and the tax files. Template rules are enforced in the database (decision 27) |
| 135 | The fresh start: from Toqoo only the item names are reused (Laporan Stok Aktual: ID/Kode SKU and Nama SKU into `barang_toqoo`), with its units and selling prices typed into the item file as a starting point; suppliers and customers are typed fresh; Toqoo's Stok and Harga Modal are not read [rev 3.4] | The owner's decision (7 Dec, after the template review): Toqoo's records are not trusted beyond the product names; the new app starts from the owner's own lists and the 31 Dec count |
| 136 | The opening cost is the item file's Harga modal (Satuan & Harga column G, one filled row per item, from the suppliers' price lists), converted to the base unit through `isi`, half up; the load stops on any item counted with stock and no Harga modal (`--lanjut-tanpa` does not apply), 0 typed is loaded and listed; supersedes decision 47 [rev 3.4] | The owner maps the suppliers' price-list PDFs into the file; Toqoo's Harga Modal is not trusted. A missing cost would put stock in at Rp 0 and show false margins all year, so it must be a typed choice |
| 137 | Toqoo's Laporan Penjualan (no SKU ID) is mapped to items by its Nama SKU, normalised (lower case, trimmed, white space runs made one) against the normalised `barang_toqoo.nama_toqoo`; a name matching no item or more than one `barang` is listed, never guessed [rev 3.4] | The export has names only. Measured on the owner's 2026 export: 1.4 % of sold lines carry a name no current product has and 0.7 % a name two products share; exact matching would leave 2.7 % unmatched |
| 138 | The replay (11.3) sells every Toqoo nota to Umum, paid tunai, as `eceran`, at Toqoo's sold prices put in force at the nota's instant; `pelanggan.nama_toqoo` and `nama_toqoo_kunci` are dropped [rev 3.4]; the discount is derived from Toqoo's total (decision 155) [rev 3.4 review] | The export has no payment method and customers are typed fresh with no key to Toqoo's; tiers, tempo, faktur pajak and approvals are proven by the db tests, while the replay proves the arithmetic of real carts and the routine under a real day's load |
| 139 | Template column Nama di Toqoo (templat-pelanggan version 4), the code `NAMA_TOQOO_GANDA` and the Toqoo Laporan Piutang cross-check are removed; an empty sheet Piutang awal is a valid list ("tidak ada"); amends decision 128 [rev 3.4] | The column served only the replay's customer mapping (decision 138); old debts are the owner's own list, which may be empty |
| 140 | Toqoo IDs are no longer a search key; the old Toqoo **name** stays searchable (8.5.1, 8.5.3, 8.5.5: `ItemCari.kodeLain` removed, `kodeToqoo` not read by the device) [rev 3.4] | After the fresh start the Toqoo IDs mean nothing at the counter and no one types them; the old name is what a customer or cashier may still say |
| 141 | Fractional quantities are allowed **per item** (`barang.qty_pecahan_boleh`, default true for items whose base unit is meter): one decimal of the unit entered, `qty_dasar` exact to 3 decimals (2.1 rule 7, `QTY_PECAHAN_TIDAK_VALID`); `toko.qty_pecahan_boleh` is retired [rev 3.4] | The owner sells meter goods in tenths (0,5 or 2,7 m) and nothing else in fractions; a store switch and an item switch could disagree, and a store switch would let a cashier sell half a sheet of plywood |
| 142 | templat-barang version 5: column M "Boleh dijual pecahan" (Ya/Tidak, empty on the first load = Ya for meter, Tidak otherwise, empty on a later load keeps the loaded value [rev 3.4 review]; Cek moves to N) and Satuan & Harga column G "Harga modal" (Catatan moves to H; the sheets' Cek flag a value other than Ya/Tidak, a meter item set Tidak, a non-meter item set Ya, two Harga modal rows of one item, a Harga modal that is not whole rupiah ≥ 0 or is above Harga Standar, and remind of an item with no Harga modal) [rev 3.4] | One item file for both stores (a Toko column per item); the cost sits beside the unit it was quoted in, as on the supplier's price list, and the sheet catches what the load tool would stop on |
| 143 | `bagi_proporsional` / `bagiProporsional` take weights with up to 8 decimals (scaled by 10^8); `bagiOngkir` by volume no longer refuses a fractional `qty_dasar` [rev 3.4] | `qty_dasar` (3 decimals) × `volume_m3` (5 decimals) has 8; the 5-decimal scale would have refused a freight split on a meter line. Closes 12.3 #19 |
| 144 | A nota discount is free when it is at most `batas_diskon_bebas` rupiah **or** at most `batas_diskon_bebas_persen` (default 10) of the goods subtotal (before discount, without the delivery fee); otherwise `DISKON_PERLU_PERSETUJUAN` [rev 3.4, owner-pending 12.5 #11] | The owner's practice: cashiers round down and give up to about 10 % without asking; a fixed rupiah limit is too small on a large nota and too large on a small one |
| 145 | `toko.ongkir_cepat` (default Rp 30,000): Kasir shows a one-tap delivery fee button with that amount; the fee is still checked against `batas_ongkir_bebas` like a typed fee [rev 3.4, owner-pending 12.5 #12] | 605 of the 693 delivery fees in the 2026 sales export were exactly Rp 30,000 |
| 146 | A text of letters and digits (3+ characters without separators) is also matched against each item's name and old names read without separators, from a token start: `PERSIS` when it ends at a token end, `AWALAN` otherwise; used only when the word-by-word match failed or was weaker; codes are not read this way [rev 3.4]; amended by decisions 158 and 159 [rev 3.4 review] | On the owner's list vendor codes sit in names as several tokens ("TR K05", "TB 17 128 mm") and cashiers type them joined; "trk05" and "tb17128" found nothing. Joined codes: first 76 → 96 of 103 queries, not found 19 → 0 (10.5) |
| 147 | Only when nothing matched, a text of letters and digits (4+ characters) may be one letter edit (change, drop, add, swap; never a digit) from a prefix of an item's name, code or old name read without spaces, from a token start; those rows are `perkiraan`, tier `mirip`, shown under "Mungkin maksud:" with no row highlighted, so Enter adds nothing until the cashier picks one [rev 3.4]; [rev 3.4 review] it starts only where a number of the typed text's first digit starts (an index per first digit), and its highlight ends where the closest prefix ends, a token end first | A slip in the letters of a code ("tk001as", "fw38") found nothing; a digit slip is a different item ("TK 002" is not "TK 001"), so digits stay exact (decision 111). Costs p95 about 1.5–1.75 ms at 5,000 items when it runs (rev 3.4); since the review 1.2–1.3 ms, and 0.6–1.3 ms on items shaped like the owner's list, where a lone "0" had cost up to 4.9 ms. Vendor-code slips first 26 → 119 of 250; the guess is never added without a choice |
| 148 | A whole number with leading zeros in a name, old name or `teksTambahan` also matches without them, one tier below the same match on the number as written: `PERSIS` > `PERSIS_NOL` > `AWALAN` > `AWALAN_NOL` > `SEBAGIAN` > `MIRIP` (new tiers, not a tie-break); `kode` keeps its zeros [rev 3.4] | "tk 48", "703", "tk 1 ab" must find "TK 048", "S-KR 0703", "TK 001 AB". A tie-break after rule 3 would need bits the 53-bit key does not have, and below every literal match (a tier under `AWALAN`) "tk 1 ab" would list every "TK 1nn AB" first; the new tiers keep "list 2" (2CM above V02), "5a" and "1" alone as they were. Zeros dropped: first 25 → 87 of 99 code queries. [rev 3.4 review] The cost, measured: while a code is typed, a zero-padded item can lead until the next digit ("tk 01" lists "TK 001" above "TK 016"): at 29 of 5,490 typed prefixes of the owner's codes the target lost the first row against rev 3.2, never at the full text (10.5) |
| 149 | Synonyms added: `multi` in the plywood group, `bungkus/bks`, `mirror/miror/cermin`, `silikon/silikone/silicone/silicon`; a member of 5 letters or fewer finds an item word only when equal [rev 3.4] | All four spellings are on the owner's list and typed at the counter; without the short-member rule `triplek` would also find every word that starts with "multi" (a "multifungsi" tool) as a plywood synonym. On the owner's list the rule changes nothing else: no other short member starts a different item word that the typed word did not already start |
| 150 | `cari()` returns `jumlahSetara` (items equal to the first row by rules 1–4); Kasir shows "N barang cocok – ketik ukuran/finishing" when a code is typed and it is above 1 [rev 3.4] | On the owner's list one code often names several sizes or finishes ("TB 17" in three sizes); the first row is then only the most used, and the cashier should add the size rather than press Enter on it |
| 151 | For an item without `qty_pecahan_boleh`, the quantity **in base units** (`q × isi`) must be whole as well as `q` (`QTY_HARUS_BULAT`), everywhere 2.1 rule 7 applies [rev 3.4 review] | A unit with a non-whole `isi` (a "setengah lembar" unit, `isi` 0.5) would otherwise sell half a sheet of an item whose switch says whole units only; the item switch is about the stock, so the check is on the stock quantity. The template's yellow Check on a non-whole Isi says the item needs Ya |
| 152 | The opening load (`muat_saldo_awal`) reports a stock row refused by the quantity rule as `BARIS_TIDAK_VALID` with its row number, like its other row checks; single-line actions keep `QTY_HARUS_BULAT`, `QTY_PECAHAN_TIDAK_VALID`, `QTY_TIDAK_VALID` [rev 3.4 review] | The load is a batch of rows checked together; one code with every failing row in `rincian` is what the tool lists for the owner, and a mid-batch stop on the first row would hide the rest |
| 153 | Count-day sales and the replay read Toqoo's Laporan Stok Aktual as an explicit input (`--stok-toqoo`, ID/Kode SKU, Nama SKU, Satuan only) and match its Satuan to the item's units trimmed, without case and through a fixed map of Toqoo's short forms (kpg, btg, ktk, perktk, lbr, rol, klg, klng, mtr, m); an item with one unit takes QTY as base units ([rev 3.11] amended: in that unit, through its `isi`; base units only when `isi` is 1; a Satuan in Laporan Stok Aktual must match that unit, else the line is listed; a product missing there, or listed with a blank Satuan only (counted as missing), takes QTY in the one unit); a line of a several-unit item whose Satuan matches no unit is listed and never subtracted or replayed in base units [rev 3.4 review] | Measured on the 2026 export: 765 of 2,048 product units match no template unit as written, 61 after the map. Taking an unmatched dus as one base unit would load or replay a wrong quantity without a trace |
| 154 | Count-day sales subtract a line only when its Tgl Transaksi is the count day and its Tgl Input is after the item's reference time; a line whose Tgl Input date differs from its Tgl Transaksi date is listed, not subtracted; the replay puts such a nota at the end of its Tgl Transaksi day and lists it [rev 3.4 review] [amended by 254] | Tgl Transaksi has no time and Tgl Input is when the line was typed, sometimes days later (246 lines of 52 of 6,506 invoices in 2026); neither tells when the goods left the shelf, so a late-typed line is left to the owner rather than guessed |
| 155 | The replay reads the /Inv columns once per No Invoice (equal on every line, else the nota is skipped and listed) and derives the nota discount as Σ Gross Price + Total Biaya Tambahan/Inv − Total Price/Inv; a nota where that differs from Σ Total Diskon/SKU + Grand Diskon/Inv is replayed with the derived discount and listed "diskon tidak konsisten" [rev 3.4 review] | The replay compares totals to the rupiah; on the 2026 export the discount columns disagree with Toqoo's own total in 442 of 6,506 invoices (6.8 %), mostly a Grand Diskon/Inv shown but not taken off (422 of 1,531). The derived discount is never negative there |
| 156 | Template column M: an empty cell decides only on an item's first load (Ya for meter, Tidak otherwise); on a later load it keeps the stored value. The template's texts say so, Cek is yellow for a meter item left empty, and `impor_barang` warns `PECAHAN_KOSONG_TETAP` for a meter item with M empty and the switch stored off [rev 3.4 review] | The template said "empty = Ya for meter" while the import keeps the stored value on a re-run, so an owner who cleared a Tidak expecting Ya would silently keep whole meters |
| 157 | The zero-dropped form of a name number ranks `PERSIS_NOL` / `AWALAN_NOL` also when the number is a measurement (followed by a unit word or a unit-like letter): "09 mm" is found by "9" one step below a name that says "9" [rev 3.4 review]; amends decision 148 | A finish letter that is also a unit word ("TK 014 G", G as grams) made that finish rank `PERSIS` for "tk 14" and every other finish of the code one step lower; on the owner's list the finishes of a code are now equal and the most used comes first (8 code queries ranked another finish first, 10.5) |
| 158 | A joined text that runs over a token start with a digit on both sides (from one number of the name into the next) matches at most `PERSIS_NOL`, and only when it ends at a token end; stopping inside that second number it is only a guess (`perkiraan`), listed only when nothing else matched [rev 3.4 review]; amends decision 146 | "kt296" found "TW KT2 96 Hitam" as exactly as "KT 296 Putih", and "tb499" or "tb 171" matched "TB 49 96 mm" or "TB 17 160 mm" as a prefix: a number split differently is a different code. As a guess it is still offered, never added by Enter |
| 159 | Zeros in joined and typed codes: each name and old name is also read joined with its numbers' leading zeros dropped, and so is the typed text (its stripped numbers must end where a name number ends); a typed number with zeros matches a name number equal once both lose their zeros as `PERSIS_NOL`, never as a prefix [rev 3.4 review]; amends decisions 146 and 148 | The two rev 3.4 rules did not combine: "trk5" and "skr703" (joined, zeros dropped) and "tk 01 ab" (some of the zeros) found nothing or the wrong item. "007" must not find "071", and "tk001" (a complete number) must not find "TK 016" |
| 160 | The PIN salt is the first 16 bytes of `HMAC-SHA256(pepper, 'garam\|' \|\| kunci \|\| '\|' \|\| uid)` and is stored in the hash text (`v1$<salt>$<hash>`), not a 16-byte random salt [rev 3.5] (2.3.5) | A resend of the same `simpan_pin` request (same key, same PIN) gives the same payload, so the envelope replays it instead of answering `KUNCI_SUDAH_DIPAKAI`; the key is new per setting, so the salt stays unique, and without the pepper it is not predictable |
| 161 | A PIN check is recorded under the function's own random key (the device key is ignored); a verdict is given only on a fresh `ok` answer that is not `terkunci`, while the function did not find the asker locked; the locked state is an `ok` answer with `data.terkunci`, worded on the device (no `PIN_TERKUNCI` code) [rev 3.5] (2.3.5, Appendix A) | Under the device's key every wrong guess replayed the first answer (nothing counted, no lock), the right PIN gave itself away as `KUNCI_SUDAH_DIPAKAI`, and an old key answered while the asker was locked |
| 162 | `catat_coba_pin` takes a `tujuan_uid` only if it is an active `kasir_senior` or `pemilik` of the envelope store, else `BUKAN_ANGGOTA {pengguna_uid}`, nothing counted, no verdict [rev 3.5] (2.3.5, 4.5) | An approver's PIN is tried only at that store's till; otherwise any member had a PIN oracle on users of the other store or of none |
| 163 | A right PIN try resets the asker's count only when every wrong try of the current run was on that same target, the run in the order serialized under the asker's `rahasia_pengguna` row lock [rev 3.5] (2.3.5) | Any right try reset the count, so a cashier could guess 4 times at an approver's PIN, type their own PIN once, and never be locked; ordering by transaction start could still leave a guess out of the run |
| 164 | The PIN function reads the asker's lock before any scrypt, and throttles per uid and instance in memory: more than 10 calls in 60 s → `SIBUK` (`resource-exhausted`) for 5 minutes; `pinPos` 512 MiB, `concurrency` 4, `maxInstances` 2 [rev 3.5] (2.3.5) | Each check is a 32 MiB scrypt: one locked or abusive member could otherwise keep both instances busy and delay every till's approvals |
| 165 | `simpan_pin` and `simpan_pengguna` on another existing user need a target with a membership in the envelope store and a caller who is `pemilik` of every store where that user holds an active membership (else `BUKAN_ANGGOTA {pengguna_uid}`, naming no other store); `simpan_pengguna` refuses a uid containing `:`, and switching a user off takes the store locks of every store where that user is an active pemilik (ascending) before the `PEMILIK_TERAKHIR` check, which its 4.5 row now lists, re-reads that set after the user's row lock (40001 if it grew), and `ubah_keanggotaan` takes the target's and the other owners' `pengguna` rows `FOR SHARE` [rev 3.5] (2.3.5, 4.5) | PINs and users are global: a pemilik of one store could set the approval PIN, or switch off, someone who approves or owns in the other; two owners switching each other off at once both passed an unlocked check and left a store with no pemilik, which no action can repair (and a store set read before its locks let an owner step down beside a user being switched off); `tautan:` alone did not keep every link-shaped uid out (4.9 says `:`) |
| 166 | `simpan_pelanggan`: on a customer with `terima_komisi` true (stored or new) or `jenis_nota_biasa` `faktur_pajak`, only `pemilik` changes `jenis_identitas`, `nomor_identitas`, `nama`, `orang_badan` (`UBAH_KHUSUS_PEMILIK`), and only `pemilik` moves an existing customer off `faktur_pajak` (`UBAH_KHUSUS_PEMILIK {kolom: 'jenis_nota_biasa'}`); a `faktur_pajak` customer without a 16-digit ID or an address is `IDENTITAS_TIDAK_VALID {kolom, sebab: 'faktur_pajak'}` [rev 3.5] (4.5) | Only the flag was owner-only, so a cashier could move a commission payee's NPWP/NIK to another number (and a faktur buyer's, by switching to `eceran` and back); the faktur refusal reuses the row's listed code instead of two `simpan_nota` codes |
| 167 | Unknown payload keys are ignored whatever the type of their value, with two deliberate exceptions that refuse the call: `satuan_harga.g` (`impor_barang`) and `pelanggan.t` (`impor_pelanggan`) [rev 3.5] (4.3) | The database refused an object under an unknown key that zod accepted; `g` keeps cost out of the catalogue, and `t` marks a file of the old customer template that must be moved first |
| 168 | Codes taken by the actions (Kode barang, Kode pelanggan) use a character allowlist stricter than `^\S{1,20}$`: printable ASCII and the Latin letters and signs U+00A1–U+00AC, U+00AE–U+024F, so no control, format, space or separator, combining-mark, filler, variation-selector, soft-hyphen or bidi character; the row rule stays as the backstop; Toqoo IDs are not narrowed [rev 3.5] (4.5) | `\S` lets U+00A0, zero-width and other invisible characters through, making codes that look equal but are different keys no search finds; a list of refused characters had gaps, an allowlist has none |
| 169 | Route C is recognised by `pg_has_role(session_user, 'pos_peran_fungsi', 'USAGE')`, never for a superuser; the pipeline must not set `createrole_self_grant` to include `inherit` [rev 3.5] (4.1) | `MEMBER` counts the implicit non-inheriting membership PG 16 gives a CREATEROLE login that creates the role, so the setup login was labelled C (an audit label only) |
| 170 | `impor_barang` takes the store locks of every active store (ascending) and then `(7103, 0)` before it reads any table, and audits its price rows per store (`tabel 'harga'`); `impor_pelanggan` merges each row again under its `FOR UPDATE` row lock at write time [rev 3.5] (4.5, 4.6); amends decision 87 | Checks ran before the locks, so two imports could both find a new code absent, and an item made on a store the caller did not lock could be updated by them; an import price change left no audit row where `ubah_harga` leaves one; a customer edit made during an import was overwritten with the import's earlier read |
| 171 | The key lock, `_kunci_toko` and `_kunci_supplier` try the lock first; one that had to wait raises 40001 itself under REPEATABLE READ or SERIALIZABLE [rev 3.5] (4.2, 4.3) | After a wait the snapshot predates the holder's commit; failing on the wait makes every routine behave like `simpan_nota` at the counter upsert, and a duplicate in flight never becomes a logged `BENTROK_DATA` |
| 172 | Whole-number import cells (Harga D–F, Stok minimum J, Limit L/P, Lama tempo M/Q) take a JSON integer or digits only; a `.` or `,` is a row error (`HARGA_TIDAK_VALID` / `BARIS_TIDAK_VALID`); quantities in payloads are strings above 0 (zod as `_m_qty`), `stok_minimum` a digit string, and only the measurements `tebal_mm` / `volume_m3` also take a JSON number [rev 3.5] (1.6, 4.5) | "10.000" (Indonesian thousands) or "350,000" was read as a decimal and stored 1,000 times too small with no error; a JSON number quantity reopens the float problem the string rule exists to avoid |
| 173 | `impor_barang` reads Satuan & Harga H (key `h`) for the example-row rule only, never stored, and lists an unmatched Barang K in `laporan.supplier_belum_cocok [{baris, kode, nama}]` [rev 3.5] (4.5, 4.6) | The catalogue row said a..f while the Imports rule refuses a row by its H marker; the rule wins, as for `impor_supplier`'s column I. 4.6 already named the list; the build had put it in `peringatan` |
| 174 | A new user's first password comes from **Lupa sandi** on the sign-in screen (Firebase's reset e-mail), built with the cashier core; `tools/pengguna.mjs` sets a random password nobody sees, or `POS_SANDI` from the environment for the emulator or a rehearsal, never a command-line argument [rev 3.5] (0.1, 7.1) | A password in an argument ends in shell history, the process list and CI logs; without a reset path an account made by the tool could not be signed in to |
| 175 | The PIN function writes through the actions `simpan_pin` and `catat_coba_pin` (J, SV; 55 actions in 4.5) instead of a native `SimpanHashPin`; `simpan_pin`'s payload is kept only as a stub (`_aksi_rahasia`) [rev 3.5] (4.5, 7.4) | The routine then checks membership and the owner rule, audits, refuses through the envelope and is idempotent like every action, and the hash is not copied into `permintaan_aksi` |
| 176 | [rev 3.6] An approval is bound to its nota: `_pakai_persetujuan` (5-argument form) refuses `PERSETUJUAN_TIDAK_COCOK {nota_id, diharapkan}` when the request's `nota_id` is not the nota `koreksi_nota` / `batalkan_nota` ends, or not the nota a cart replaces (NULL for a new sale) (4.5) | An approval asked and decided for nota A could end any other nota of the store whose total was not higher, and the self-approval rule was judged on the requested nota, not the one ended (review of the cashier core) |
| 177 | [rev 3.6] Each cart approval names its figure in `rincian` (`diskon` `jumlah`, `ongkir` `ongkir`, `harga_manual` `satuan_jual_id` + `harga`, `tingkat_murah` `tingkat_harga`, `tempo_lewat` `pelanggan_id`), required by `minta_persetujuan` and compared at use; a Koreksi approval bounds the replacement total from below (`rincian.pengganti.total_tampil`) (4.5) | Each of these options lowers the total, so `nilai_banding` alone never limited the concession: an approval for a Rp 150,000 discount allowed Rp 600,000, a manual price approval allowed Rp 1. Spec point: 4.5 named `nilai_banding` only, while 2.3.24 says `rincian` is what exactly is asked (12.5 #14) |
| 178 | [rev 3.6] A senior may not approve their own Batalkan of a nota with anything paid (`_dibayar > 0`, which counts the `pindahan` rows of a `-K` replacement), nor their own Koreksi with `nilai_selisih < 0`; amends the 4.5 rule "own Batalkan of a nota with a tunai payment" (4.5) | The refund method is chosen only at `batalkan_nota` / `koreksi_nota`, so a transfer-paid nota, or the replacement of a cash nota (whose only row is `pindahan`), could be refunded in tunai from the drawer on the senior's own approval (12.5 #15) |
| 179 | [rev 3.6] For a Koreksi replacement, `_saldo_tempo`'s `p_kecuali` leaves the old nota out of the limit sum only; its overdue balance still counts, so tempo on a corrected overdue nota needs `tempo_lewat` (5.3 step 13) | The replacement gets a new due date (`v_tanggal + hari`), so a correction approved as a Koreksi turned an overdue debt into a current one and unblocked new tempo sales; keeping the old due date is barred by the row rule `jatuh_tempo ≥ tanggal` (12.5 #16) |
| 180 | [rev 3.6] The delivery fee is printed once, in the summary; the `ongkir` line of `baris` is not printed among the items; the title is `NOTA PENGGANTI` on a replacement and carries `(FAKTUR PAJAK)` on a faktur nota, whose foot says the faktur follows from Coretax (5.4, 1.6) | The printed item lines added up to more than the printed Subtotal, so the customer's nota read as if the fee was charged twice |
| 181 | [rev 3.6] The web prints a nota only through kontrak's `notaUntukCetak` and a kwitansi from the action's answer through `kwitansiUntukCetak`; a kwitansi from a payment read (print list, fake backend) is laid out by the web's `kwitansiDariBaca` in kontrak's `KwitansiCetak` shape (1.6) | The web's own twin printed `NOTA` on a replacement, labelled a carried payment by its method only and left out the faktur buyer's identity and the item code; kontrak's tests now cover what is printed. A payment read has no bill snapshot (tagihan, sisa sebelum), so the full kontrak kwitansi needs a read change, left for later |
| 182 | [rev 3.7; rev 3.14: `simpan_keranjang` is built from the first selling day, decision 284] A cart approval (`harga_manual`, `diskon`, `ongkir`, `tingkat_murah`, `tempo_lewat`) names the cart it is asked for: `rincian.kunci_perangkat` (required), the envelope key the cart will be saved under, and `rincian.pelanggan_id` (null = Pelanggan umum); `_pakai_persetujuan` compares them with `ctx.kunci` and the nota's customer, and a `harga_manual` approval covers one line (4.5) | The spec gives a cart no id before it is saved (`keranjang_id` exists only for `simpan_keranjang`, from the first selling day [rev 3.14]), but the device already keeps one key per cart until its ok answer (6.3 rule 1) and the nota stores it as `kunci_perangkat`: the smallest binding the spec allows. Without it an approval asked for one sale could be used on another sale with the same or smaller figures. The line is bound as "one line, of the approved unit" rather than by its number, because the numbers change when a line above is removed |
| 183 | [rev 3.7] The self-approval rules are judged again when a Koreksi or Batalkan approval is used: money going back (`uang_kembali > 0`) on an approval decided by its requester or by the caller using it, not `pemilik`, is `PERSETUJUAN_SENDIRI_DILARANG` (4.5 "Approval use"); amends decision 178 | Decision 178 was checked only at the decision: a senior's own Batalkan of an unpaid tempo nota, then a transfer pelunasan, then the Batalkan with a tunai refund went through (verification of the cashier core) |
| 184 | [rev 3.7] The fake backend (`web/src/data/palsu.ts`) mirrors the approval rules the screens rely on: the senior limit, the self-approval rules at decision and at use, the figure, nota, cart and customer binding, and the database's order of checks (10, web tests) | The web tests run on the fake; a rule it lacks cannot be shown refused on a screen |
| 185 | [rev 3.7] A kwitansi read back from the print list is rebuilt by kontrak's `kwitansiDariBaca` into the 5.4 kwitansi object (bill and balances from the payment rows the read carries) and printed through `kwitansiUntukCetak`; the 8.2 `AntrianCetak` read carries those rows (1.6, 8.2); amends decision 181 | Decision 181 left a web-only layout for a kwitansi from a read, without the bill or the balances, so a reprint differed from the first print; one mapper in kontrak lets its test compare a reprint with the action's answer |
| 186 | [rev 3.7] Until the PIN phase the screen lock after `kunci_layar_menit` idle minutes opens with the signed-in user's password, and `Keluar` hands the till to another cashier by signing out; the lock-screen PIN, its per-device counter and take-over by PIN stay in the PIN phase (2.3.5, 12.3 #13) | The proposal's lock is needed from the first selling day, but its PIN counter is undesigned (12.3 #13) and `catat_coba_pin` counts approval tries only; a password check needs nothing new in the database |
| 187 | [rev 3.7] Koreksi is built on the Kasir screen from Riwayat (4.5 "The Koreksi screen"): the device shows the difference it computes and follows the database's `KOREKSI_SELISIH_TIDAK_VALID` answer; Koreksi and Batalkan are offered to every J role on an `aktif` nota | The database already settles the money and judges the approval (decisions 178, 182, 183); the screen only lets the cashier choose how the difference is settled, and the database's figure wins when a payment came in meanwhile |
| 188 | [rev 3.14: replaced by decision 284] [rev 3.7] Saving a two-store cart stays refused on the device ("Keranjang berisi barang dua toko; simpan per toko (dua nota) mulai 1 Feb") until `simpan_keranjang` (4.5, from 1 Feb); the cashier core sells one store per nota | `simpan_keranjang` is a "from 1 Feb" action; nothing in the core needs two stores in one save, and the two stores must never mix |
| 189 | [rev 3.7] A Koreksi or Batalkan approval never gives back more money than the approver saw: `_pakai_persetujuan` compares `uang_kembali` with `greatest(0, −nilai_selisih)` of the request, for every approver, `pemilik` included (`PERSETUJUAN_TIDAK_COCOK {kolom: 'uang_kembali'}`); the Koreksi screen asks a new approval when the database's answer gives more money back (4.5 "Approval use", "The Koreksi screen"); amends decisions 177 and 187 | A cashier's Batalkan of an unpaid tempo nota approved by a senior, then a pelunasan recorded as transfer, refunded the whole bill in tunai from the drawer with no second person seeing a refund; the `total_baru` check only holds while nothing is paid after the decision. The owner is not exempt: the owner saw no refund either, and asking again costs one PIN |
| 190 | [rev 3.7] "Own `kas_keluar` above the limit" is judged again at use: `catat_kas_keluar` passes its amount and `batas_kas_keluar_bebas` to `_pakai_persetujuan`, and an approval decided by its requester or by the caller using it, not `pemilik`, is `PERSETUJUAN_SENDIRI_DILARANG` above the limit (4.5 "Approval use"); amends decision 183 | Decision 183's reason ("an approval the senior decided for a cashier and then uses themselves") was applied to Koreksi and Batalkan only: a senior approved a cashier's kas keluar of 1,500,000 and took the cash out themselves. Use is not bound to the requester otherwise (a cashier at the same till may use an approval asked by another cashier), as for every other kind |
| 191 | [rev 3.7] The cart's customer belongs to the cart's store: the Koreksi screen and a held cart read the old nota's customer by id (`PelangganById`, 8.2) and Simpan waits for it and is refused when it cannot be read; Kasir reads the customer again when the cart's store changes, dropping the customer-bound approvals; Koreksi searches only the old nota's store and refuses a line of another store on the device (4.5 "The Koreksi screen") | The page of 200 customers used before missed a customer sorting after the 200th, and the replacement silently became Pelanggan umum with the old tier; a cart moved to the other store kept the first store's tier and tempo terms on screen; a Koreksi with the other store's item asked and decided an approval before `BARANG_TOKO_LAIN` stopped it. The two stores must never mix, also on the screen |
| 192 | [rev 3.7] The screen lock and the user's last activity are kept in `localStorage`, shared by every tab and window and outliving them; a new tab, a reload or reopening the app opens locked when the screen was locked or idle too long; only a password typed on the device clears it (2.3.5); amends decision 186 | Firebase Auth keeps the session in IndexedDB (persistent), so with the lock in one tab's session storage a new tab or a reopened app was signed in and unlocked |
| 193 | [rev 3.8] The release pipeline runs practice first and production in the same run after practice's smoke test, started only by hand; the production gate is the typed project id, the owner's account, first attempt and default branch, plus Google's pool rule (1.5 "The pipeline as built") | GitHub's required reviewers are not available to a private repository on GitHub Free; a production release then always ships a commit that has just passed on practice |
| 194 | [rev 3.8] A production release starts only before 06:00 or from 18:00 WIB; `terapkan-sql` refuses `produksi` from 07:00 to 17:59 on every run unless `--darurat`; step 4 always runs with `--darurat` (1.5) | A release takes up to an hour; a step 4 refused at 07:00 would leave triggers missing during selling |
| 195 | [rev 3.8] The setup step creates `pos_peran_fungsi` as `cloudsqlsuperuser` and checks decision 169 itself; the 8.2 role settings go on the login roles, a refusal being a warning (7.3, 8.2) | Cloud SQL has no superuser, and only `cloudsqlsuperuser` holds CREATEROLE; a role setting is read at login only |
| 196 | [rev 3.8] The functions are deployed with `@pos/kontrak` compiled to JavaScript into `functions/vendor/kontrak` on the runner (`file:` dependency), not published or bundled (1.5) | Cloud Build installs from npm, where the workspace package does not exist, and Node strips no types under `node_modules`; the repository's files stay as they are |
| 197 | [rev 3.8] `firebase.json` gains `hosting` (web/dist, single-page rewrite, cache and security headers) and a functions `ignore` list; step 3 deploys `dataconnect,functions,hosting` (1.3, 1.5) | The practice app needs an address on Mon 21 Dec; `*.local` must never be uploaded |
| 198 | [rev 3.8] The CI tests live in `uji.yml` (by hand, or called by `rilis.yml`), not `periksa.yml` (10.2) | `periksa.yml` is the owner's read-only health check (11.1); a test run on every push is the owner's choice (Actions minutes) |
| 199 | [rev 3.8] `_balik_pembelian` step 5b puts the moved movement's `nota_id`, `baris_nota_id`, `hasil_opname_id`, `persetujuan_id` and `alasan` on both rows of the `pindah_lapisan` pair and carries no `retur_toqoo` (4.6 step 5b) | The 4.7 HPP sums the movements with a nota line, so the `+` row must carry the line to net the moved one; the 2.3.20 row rule allows `retur_toqoo` only on `penyesuaian`, so carrying it refused every reversal of a layer a Toqoo return had touched |
| 200 | [rev 3.8] A freight line whose `ongkir_satuan` is 0 gets `ONGKIR_NOL` and no `ongkir_susulan` row (4.6 `simpan_pembagian_ongkir` step 8) | Step 8 wrote "one row per line, also when s = 0", but the 2.3.36 row rule refuses `ongkir_satuan` 0, so a bill with one tiny share failed whole; the row would move no value |
| 201 | [rev 3.8] `minta_persetujuan` for the seven purchase kinds: no `nota_id`; the four reversal kinds `pemilik` only with `rujukan_id`; the three senior kinds without it; at use `_pakai_persetujuan` binds `rujukan_id`, the senior's whole payload (`muatan`) and Koreksi's whole replacement (`pengganti`) (4.5 "Approval kinds") | 4.5 named `rujukan_id` but not who asks, what `rincian` holds or what the use compares; without the binding an approval for one purchase could reverse another, and a senior could save a payload other than the one the owner saw |
| 202 | [rev 3.8] `koreksi_pembelian` carries `least(P, the replacement's remaining amount after its own attachments)` of the old bill's payments to the replacement (`pindahan`); the rest stays on the old bill as the supplier's credit (`LEBIH_BAYAR_SUPPLIER`) (4.6) | 10.2 says "min(paid, new total)"; a replacement with its own `kas_tunai` attachment would otherwise show a credit it never received |
| 203 | [rev 3.8] A document's faktur stands while it has more `diterima` rows than `dibatalkan` rows (counted, not ordered by time); a malformed `nomor_faktur` (not 13–20 digits after dropping `-`, `.` and spaces) is `MUATAN_TIDAK_VALID {kolom}` (4.6 `catat_faktur_masukan`) | Two rows written at one instant (a test clock, or one action) cannot be read in the wrong order; the number format was unstated |
| 204 | [rev 3.8] A senior's purchase or freight bill with `dokumen_lain_dikonfirmasi`, or a senior's `bayar_supplier` with `kredit`, is `PERAN_TIDAK_BOLEH {kolom}` (4.6 Roles, 4.8) | Confirming a document already entered in the other store and moving a credit between bills are the owner's decisions; the senior path covers entry, not those |
| 205 | [rev 3.8] A `kredit` move may not land on a reversed bill (`PEMBELIAN_SUDAH_DIBALIK` / `PEMBAGIAN_ONGKIR_SUDAH_DIBALIK {indeks, kolom: 'kredit'}`), its source may (4.8 step 6) | A reversed bill is where a credit sits; moving money onto it would only make a new credit |
| 206 | [rev 3.8] `batalkan_pembayaran_supplier`: "a pindahan out of a bill after the payment" is a `pindahan` row with `jumlah < 0` written by a later request at or after the payment's instant; `tarik` is accepted whenever sent (within the caps of 4.8 step 6, decision 221); `putuskan_ppn_masukan` on a document with no PPN is `KEPUTUSAN_PPN_TIDAK_SESUAI {sebab: 'ppn_nol'}` (4.8, 4.6) | The spec did not say how "after" is told apart at one instant, nor what a decision of 0 means (the row rule wants >= 1) |
| 207 | [rev 3.8] `VUtangSupplier` adds `pembelian_id` and `pembagian_ongkir_id` next to `tagihan_id`; `VSaldoSupplier.kredit` is a positive amount and a supplier with neither debt nor credit has no row; 8.2 gains `SaldoSupplier($toko)` (class pembelian) (8.2, 8.4) | A payment screen names the bill in `alokasi` without a second read; the owner reads "saldo di supplier Rp x"; 8.4 names the view but no read |
| 208 | [rev 3.8] The purchase payloads and answers are in `packages/kontrak` (`MUATAN`, `Data…` types) and `JENIS_PERSETUJUAN_PEMBELIAN`; `kontrak.test.ts` checks zod against the database payload by payload, and every purchase test file checks that zod accepts every payload its routines accepted (10.2) | The screens build these payloads; a schema looser or stricter than the readers would show the owner a refusal the screen did not predict |
| 209 | [rev 3.8] 8.2 gains `PengaturanPajakToko`, `DaftarPembelian` and `DaftarPembayaranSupplier` (class pembelian, the `pembeli` check of 8.1) and `SiapaSaya.toko.pembelianOlehSenior` | The entry screen needs the tax row in force to show the total before saving; `TagihanSupplier` lists open bills only, so a period's purchases and a list of payments to cancel had no read; the menu needs the store's senior switch |
| 210 | [rev 3.8] The web screens: menu entries Pembelian (`/pembelian`, `/pembelian/baru`, `/pembelian/:id`, `/pembelian/:id/koreksi`, `/pembelian/ongkir`), Utang supplier (`/utang`) and Supplier (`/supplier`), shown and opened only for `pemilik`, and for `kasir_senior` while `pembelian_oleh_senior`; a kasir gets neither the entries nor the pages, so no purchase price or cost reaches a kasir's screen. Supplier edit, store terms, import, Koreksi, Batalkan, freight-bill reversal, cash linking, credit moves and payment reversal are offered to `pemilik` only, as `PERAN_AKSI` says | 4.6–4.8 give the actions and roles but no screen; the read classes (8.1) already refuse a kasir, the screens hide what the reads would refuse |
| 211 | [rev 3.8] The entry screen computes `total_tampil` with `hitungPembelian` of `@pos/hitung` and the tax row of decision 209 chosen as 4.6 step 8 (in force on `tanggal_nota`, else the earliest row with `pkp_pembeli` false) and sends that figure; a `TOTAL_BEDA` answer is shown, never re-sent with the database's total | The screen and the database share one arithmetic (3.7); re-sending the database's figure would let a wrong line through unseen |
| 212 | [rev 3.8] The Supplier import reads the template's sheet "Supplier" in the browser with a small reader, `web/src/data/xlsx.ts` (ZIP central directory, `DecompressionStream('deflate-raw')`, `DOMParser`); cells keep their stored type, so an NPWP typed as a number is sent as a number and refused `NPWP_SEBAGAI_ANGKA` by the database; columns A–I only | No spreadsheet library is in the repository; the database, not the reader, judges every cell |
| 213 | [rev 3.8] (amended by 225) After `PEMBAYARAN_SUDAH_DIPINDAH` the screen proposes a `tarik` (`usulTarik`): each allocation of the payment is taken from the bills its money was moved to, in the order the database names them (a reversed bill up to its credit, another up to what it has been paid), the rest from the bill itself; the owner can change every amount, and the request is re-sent with the same key and the same approval (a refusal binds neither, 6.3) | 4.8 step 6 asks the owner where the money is taken from but gives no default; the database checks the sums (`TARIK_TIDAK_SAMA`, `TARIK_LEBIH_DARI_KREDIT`) |
| 214 | [rev 3.8] Approvals of the purchase kinds on the web: a senior's purchase, freight bill or payment asks `minta_persetujuan` with the payload without `versi` as `rincian` and sends exactly that payload with `persetujuan_id`; the owner's Koreksi, Batalkan, freight-bill reversal and payment reversal ask with `rujukan_id` (Koreksi with `rincian.pengganti`) and are decided at the till with the owner's own PIN; the PIN form offers only `pemilik` for these kinds; the owner's Persetujuan screen adds `PersetujuanMenungguPemilik` | 4.5 (decision 201) binds the payload and the document; a senior cannot decide these kinds, and deciding one's own request from the phone is `PERSETUJUAN_SENDIRI_DILARANG` |
| 215 | [rev 3.8] A purchase's detail screen shows Lunas for a bill no longer in `TagihanSupplier` (open bills only) and Dibalik when `PembelianByNomor` lists a reversal naming it; Koreksi and Batalkan are offered only on a purchase not reversed | Settled `VUtangSupplier` rows are filtered out by that read; the duplicate-check read already carries `membalikPembelianId` |
| 216 | [rev 3.8] `simpan_pembelian`, `koreksi_pembelian` and `batalkan_pembelian` refresh the device's catalogue copy after their ok answer (8.5.2 `ubahKatalog`) | They change the items' `stokDasar`, which the Kasir screen shows |
| 217 | [rev 3.8] The fake adapter (`web/src/data/palsu-beli.ts`) mirrors the purchase rules the screens rely on (the 4.6–4.8 refusal and warning codes, totals by `hitungPembelian`, due dates, attachments, credits, the tarik check, the approval bindings) with four invented suppliers and only the CV's opening stock loaded; it keeps no stock layers, so `penyelesaian.nilai_hpp` is 0, and it has no `putuskan_ppn_masukan` | The screens' tests need the rules, not the FIFO ledger, which the database tests prove (10.2) |
| 218 | [rev 3.8] `bayar_supplier` reads `alokasi: null` and `kredit: null` as empty lists (4.8) | The payload schema allows `null`; the body took the array length of a JSON null and answered `MUATAN_TIDAK_VALID` (found by the browser test) |
| 219 | [rev 3.8] Late freight posts the layer's whole share `bb(qty_masuk·1000·f, 1000)` once, split as `nilai_stok = bb(qty_sisa·1000·f, 1000)` and `nilai_hpp` = the rest; its reversal takes the same share off, split at that moment's quantities; the 2.3.36 row rule checks the split (3.7, 4.6 steps 8 and `batalkan_pembagian_ongkir`) | Two separately rounded parts of a fractional layer (2.1 rule 7) could book a rupiah more or less than the bill, in no rounding row: money paid ≠ stock value + HPP + rounding, and the reversal at later quantities never netted it (review 3.8 #1) |
| 220 | [rev 3.8] `putuskan_ppn_masukan` `dikreditkan` also needs a PKP buyer (the standing faktur's `pkp_pembeli_pada_faktur`, else the store's `pkp` on the document date), else `KEPUTUSAN_PPN_TIDAK_SESUAI {sebab: 'pembeli_non_pkp'}` (4.6) | A non-PKP store (TOKO2) could mark input PPN credited that its cost already holds: cost and credit at once, which 3.7 forbids (review 3.8 #2) |
| 221 | [rev 3.8] `tarik` on a bill not reversed is capped at what it has been paid (`total − sisa`), the sum of a bill's entries counted together; `TARIK_LEBIH_DARI_KREDIT {indeks, dibayar}` (4.8 step 6); the fake mirrors it. The approval still binds only `rujukan_id`: the owner approves their own reversal at the till and then chooses the tarik | Decision 206 accepted `tarik` whenever sent with no cap on an unreversed bill, so a reversed payment could be "taken back" from an unrelated bill: a debt above its invoice, and the paid bill still paid (review 3.8 #3, #6) |
| 222 | [rev 3.8] A freight split whose weights are all 0 (`metode 'nilai'` over goods bought at 0) is `MUATAN_TIDAK_VALID {kolom: 'metode', metode, sebab: 'bobot_nol'}` (4.6 step 6) | Step 6 said all shares 0 was impossible; `bagi_proporsional` raised a bare `MUATAN_TIDAK_VALID` with no `rincian` (review 3.8 #4) |
| 223 | [rev 3.8] The supplier-document lock `_kunci_dokumen_supplier` (advisory `7104`, keyed on supplier, kind and number key), taken before the duplicate and other-store checks of `simpan_pembelian` (and Koreksi's replacement) and `simpan_pembagian_ongkir`; lock order 2b (4.6, 4.7) | The other-store check (`DOKUMEN_ADA_DI_TOKO_LAIN`) ran under the caller's store lock only, which the other store's writer never takes: one invoice entered in CV and TOKO2 at the same moment was booked in both (review 3.8 #5) |
| 224 | [rev 3.8] `aksiPos` and `pinPos` set `serviceAccount: "pos-fungsi@"`; `functions/test/opsi.test.ts` fails any exported callable without it (7.3) | The pipeline's smoke test required it, and the deploy revision could not change `functions/src`: a practice release would run both as the default compute account (review 3.8 #8) |
| 225 | [rev 3.8] 8.2 gains `TagihanSupplierSemua($toko, $supplier)` (class pembelian; every bill of the supplier, settled ones included); after `PEMBAYARAN_SUDAH_DIPINDAH` the Utang supplier screen proposes the `tarik` from it and lets the owner add any other bill of the supplier that holds money; a reversed bill's row reads "(dibalik)"; amends 213 | `TagihanSupplier` lists open bills only: a replacement paid off by the carried payment was unknown, the whole payment was proposed from the reversed bill and refused, and the form could not add a row, so the payment could not be cancelled from the web (review 3.8 #7) |
| 226 | [rev 3.9] `muat_saldo_awal` stok rows: `tanggal_masuk` is optional, must be ≤ the batch `tanggal` (else `BARIS_TIDAK_VALID` kolom `tanggal_masuk`) and is not stored; every opening layer is dated `ctx.tanggal` (4.5, 4.7) [Builder decision] | The 4.5 row lists `tanggal_masuk`, but section 9 and `_buat_lapisan` (4.7) date every layer `ctx.tanggal`; the opening layers all sort before the first sale either way |
| 227 | [rev 3.9] In one `muat_saldo_awal` stok batch a `kode_barang` used twice is `BARIS_TIDAK_VALID` (kolom `kode_barang`); a stok or piutang_awal batch with 0 rows is accepted; an unknown `kode_barang` and the Umum customer's code are `BARIS_TIDAK_VALID`; the answer adds `jenis`, `nomor_batch` and `sesi_kas_id` (4.5) [Builder decision] | The spec was silent: two rows of one item would make two layers from one count; the tool reads the answer's batch id and session |
| 228 | [rev 3.9] The `nota_kertas` approval: `minta_persetujuan` takes `rincian {nomor_kertas, tanggal_kertas, kunci_perangkat?, pelanggan_id?, total_tampil}` (no `nota_id`); `simpan_nota_kertas` binds the device key, `pelanggan_id`, `nomor_kertas` and `tanggal_kertas` (else `PERSETUJUAN_TIDAK_COCOK {kolom}`), with the nota's total as the compared value (4.5, 4.8) [Builder decision] | The spec named the kind and `PERSETUJUAN_*` but not what the approval holds; without the number and date one approval could enter any paper |
| 229 | [rev 3.9] The `penyesuaian_stok` approval: `rincian {barang_id, arah, qty, retur_toqoo}` (no `nota_id`, no `total_tampil`, value 0; `retur_toqoo` a boolean stored `false` when absent, `true` only with `tambah`), bound at use (`PERSETUJUAN_TIDAK_COCOK {kolom}`); at use its decider must be `pemilik` of the store, else `PERSETUJUAN_SENDIRI_DILARANG`; `persetujuan_id` is required from `pemilik` too (4.5, 4.8) [Builder decision] | The spec said the approval must be decided by `pemilik` but not what it binds; a senior cashier's own approval must not cover another item or quantity |
| 230 | [rev 3.9] `sesuaikan_stok` never answers `QTY_TIDAK_VALID`: a `qty` with more than 3 decimals is `MUATAN_TIDAK_VALID {kolom: 'qty'}` (the shared quantity reader), and with `isi` 1 rule 7 catches any other fraction first; the 10.2 `opname.test.ts` example is amended (built in `stok.test.ts`) | The 10.2 row expected `QTY_TIDAK_VALID` for 0.0005, which the payload reader refuses before the quantity rule runs |
| 231 | [rev 3.9] An adjustment never goes below zero: `sesuaikan_stok kurang` above the item's stock on hand (Σ `lapisan_stok.qty_sisa`; 0 when it is already below zero) is `STOK_TIDAK_CUKUP {barang_id, kode, butuh, tersedia}` in every `stok_minus` mode, so an adjustment never writes an open movement; goods missing beyond the stock are a stock count (opname). Replaces the builder decision that let a `kurang` go below zero | An open adjustment settled by a later `tambah` booked HPP (`nilai_hpp`) with no sale behind it: load 5 @150,000, `kurang` 8, `tambah` 4 @130,000 wrote −60,000 of HPP, so the 4.7 HPP formula no longer held (review 3.9) |
| 232 | [rev 3.9] `_nomor_nota_berikut` passes over a number a nota of the store already holds (as `_nomor_pengganti`); `simpan_nota_kertas` refuses a `nomor_kertas` of the till's own pattern `^<awalan_nota>-[0-9]{6}-[0-9]+(-K[0-9]*)?$` (without case) with `MUATAN_TIDAK_VALID {kolom: 'nomor_kertas', sebab: 'pola_mesin'}` (4.3, 4.5) | A paper nota numbered `CV-270105-002` after the till's `-001` made every later sale of the day `BENTROK_DATA` (the counter handed out the taken number again and again), and `CV-270106-001` blocked the next day (review 3.9) |
| 233 | [rev 3.9] `NOMOR_KERTAS_SUDAH_ADA` compares the store's nota numbers as `lower(btrim())`: `PK-77` and `pk-77` are one paper number. No new index (the check runs only for a paper nota) | The exact comparison let one paper be entered twice under two spellings (review 3.9) |
| 234 | [rev 3.9] The `muat_saldo_awal` `modal_awal` float is 0..100,000,000, the cap of `buka_sesi_kas`, refused as `buka_sesi_kas` refuses it: `MUATAN_TIDAK_VALID` (here `{kolom: 'baris[1].jumlah'}`); zod caps it too [Builder decision: the payload code, not `BARIS_TIDAK_VALID`, because the cap is a reader limit in both actions] | The opening float could exceed what any later session may open with (review 3.9) |
| 235 | [rev 3.9] One file loads once: a `muat_saldo_awal` batch whose `berkas_sha256` is already loaded in the store for the same `jenis` is `BATCH_SUDAH_DIMUAT {jenis, nomor_batch: <the earlier batch's>, batch_saldo_awal_id, sebab: 'berkas_sama'}`, checked under the store lock after the batch number; another `jenis` or another store may carry the same hash | The same stock file loaded under a new batch number doubled the opening stock (review 3.9) |
| 236 | [rev 3.9] `sesuaikan_stok`, `simpan_nota_kertas` and `muat_saldo_awal` call `_cek_masa_terbuka` after the store lock, with the business date: `ctx.tanggal`, `tanggal_kertas` (after the date check) and the batch `tanggal` (after the date check). The rows they date `ctx.tanggal` are never earlier than that date | 4.6 and the Phase 3 hook list say every dated write calls it; the three actions did not (review 3.9) |
| 237 | [rev 3.10] `kirim_hitung`'s envelope cap is 393,216 bytes (384 KiB); every other action keeps 262,144 | A count row is about 190 bytes as `jsonb::text` (dashed ids, a millisecond time), so a full list of 1,500 rows is about 285,000 bytes; rev 3's "about 120 bytes a row" did not hold, and a real 1,500-row list was refused `MUATAN_TERLALU_BESAR`. SQL Connect and the Functions HTTP layer (32 MB) carry it (emulator tests) |
| 238 | [rev 3.10] `tutup_hitung_opname buka_lagi true` on a count that is still open → `OPNAME_MASIH_TERBUKA {stok_opname_id, judul, status}` | Its Appendix A text ("Masih ada stok opname yang terbuka di toko ini") fits; `OPNAME_BELUM_DITUTUP`'s text speaks of approving |
| 239 | [rev 3.10] `mulai_opname jenis 'stok'` before the store's opening load → `STOK_AWAL_BELUM_DIMUAT`; `setujui_opname` of a `jenis 'awal'` count re-checks `OPNAME_AWAL_ADA_STOK` | A stock count compares with system stock, which starts at the opening load (as the other stock actions, 4.6 step 4a); a load made while an opening count was open would be loaded twice |
| 240 | [rev 3.10] The count-link functions read the project at request time for the app's origins and refuse the call when it cannot be determined (fail closed) or when a browser Origin is not the app's | Computing the origins at module load depended on the deploy environment and could silently allow none |
| 241 | [rev 3.10] HPP counts the `nilai_hpp` of settlement rows only when the settled movement is a sale (`mutasi_stok.baris_nota_id IS NOT NULL`); settling a count's or another non-sale movement goes to the stock-difference figure | A count minus may leave an open movement whose later settlement books cost without a sale (the issue of decision 231). Built with the reports milestone; no code change in rev 3.10 |
| 242 | [rev 3.10] A reversal posted after an item's count time of a movement at or before it, or a purchase posted after it of goods received by that WIB day, flags the item `dicatat_setelah_hitung` on the review and warns `PEMBALIKAN_SETELAH_HITUNG` on approval; the approval is not refused | Such a movement is in the shelf figure and comes again in the stock (counted twice), but it may also be genuine (goods returned after the count), so only the owner can tell |
| 243 | [rev 3.10] The count-link throttle counts a call before its first await (calls in flight count against the IP and link limits), runs at most 2 calls of one link at once, caps successful calls per link at 30 `buka` and 10 `kirim` per 10 minutes, and keeps at most 10,000 keys per map, dropping the least recently used before adding | Parallel calls passed both limits before the first failure was counted; past 10,000 keys the sweep deleted the key just added, so a failing IP was never blocked; successful calls were never limited. Per instance, as before |
| 244 | [rev 3.10] `CariTautan` finds only a live link (not withdrawn, not expired at the function's clock, its count not ended); a dead link's code is answered like an unknown one with no database row | Each call with a dead link's code wrote a slip and a log row; a leaked or old link should cost nothing |
| 245 | [rev 3.10] A refused or failed jalur-H request stores only the digest and size of its payload | The public function passes anyone's payload (up to 384 KiB) into the request and error logs |
| 246 | [rev 3.10] The client IP for the throttle is the rightmost `X-Forwarded-For` entry, else the request address; never the leftmost; one function (`ipKlien`) | The leftmost entry is set by the client, so a spoofed header gave every call a fresh throttle key. Confirmed on the trial project (12.3 #17) |
| 247 | [rev 3.10] Every area of a count must have effective rows or be declared empty by the owner at approval (`setujui_opname.area_kosong`), else `OPNAME_AREA_BELUM_DIHITUNG`; declaring an area that has any row, effective or not (a withdrawn or replaced link's included), is refused, so such an area is recounted on a new link; the phone page and `kirim_hitung` are unchanged, and the review shows each area `dihitung` or `belum` | An area listed and never counted wrote its goods down (5 in Gudang + 3 in Toko, only Gudang counted → stock 5). Declaring at approval needs no new column and mirrors `tidak_dihitung` |
| 248 | [rev 3.10] `CariTautan` mirrors `_cek_tautan`: an unused link is found only when fully live (store active, not withdrawn, not expired at the function's clock, count `dibuka`, no `ditutup` since it was made); a used link while not withdrawn and its count not ended, even after expiry or a close | A closed or reopened count's old links, or a switched-off store's, still wrote a slip and a log row and answered unlike an unknown code; a used link must still replay a lost send after expiry |
| 249 | [rev 3.10] The throttle never drops a blocked or busy key (a new key is refused `SIBUK` when all are), and each server operation is raced against 25 s (then `GALAT_SISTEM`, slots released once). An IPv6 client is keyed by its /64 (`::` expanded, lower case, the first 4 hextets), the IPv4-mapped form `::ffff:a.b.c.d` as that IPv4 address, IPv4 by the whole address, anything malformed as sent; so filling the map takes 10,000 distinct /64s, not one /64's addresses | Dropping a blocked key unblocked it after 10,000 other addresses; a server call that never answered held a link's two slots for the instance's life |
| 250 | [rev 3.11] `muat-saldo-awal.mjs --dari-opname` reads the approved opening count through the tool's owner connection with `HasilHitungAwal`'s filter (the store, `jenis 'awal'`), refuses an unknown count, another store's, a `stok` count and one not approved, and sets the batch's `berkas_sha256` over the count's id only; `muat_saldo_awal` takes an optional batch `catatan` (1..200 trimmed, else `MUATAN_TIDAK_VALID {kolom: 'catatan'}`), part of the replayed payload, and the tool sends "Opname <id>" | A second load of the same count is then refused by the database itself (decision 235, `BATCH_SUDAH_DIMUAT 'berkas_sama'`), also with `--stok-tambahan`, a new batch number or other item and sales files; the tool reaches the database only through that connection |
| 251 | [rev 3.11] Count-day sales (4.9): [amended by 254: the count days are every WIB day from the earliest count time of any item to the latest, inclusive, and instants alone decide per item] lines on no count day are ignored and counted; a line of an item not in the count is listed; one Kode Retur/Inv marks its whole nota; a Satuan is compared as written, then through the map; an unreadable Tgl Transaksi, Tgl Input (date and time) or QTY, a whole Excel serial as Tgl Input (no time), and a QTY × `isi` not exact to the thousandth (every item, with one selling unit or several) stop the run; an item sold to exactly 0 is listed and not loaded | Every case either takes out an exact quantity or is shown to the owner: a guessed day, time or unit would load a wrong count without a trace (decisions 153, 154); an item's own unit `rol` must not be mapped to `roll` and lost |
| 252 | [rev 3.11] The opening-load tool runs each `muat_saldo_awal` call in one transaction that first takes the store lock (`pg_advisory_xact_lock(7102, hashtext(toko_id))`, as `_kunci_toko`) and re-reads the store's batches of that `jenis`; one that came in since the run began stops the run | Two loads started together with hand-typed batch numbers both passed the tool's own "store already has opening stock" check, which ran before the action's lock; the database allows later stock batches, so both loaded. The lock is re-entrant in the session, so the action takes it again at once |
| 253 | [rev 3.11] The opening-load Excel's Hitung sheets get an optional Jam column (HH:MM or HH.MM, WIB, the printed `LembarHitung` sheet's Jam); `--hitung` with `--penjualan` needs `--tanggal-hitung`, and a row with stock and no readable Jam stops the run; an item counted at several times (paper rows or effective link rows) has its sales taken out after the latest time and those between the earliest and the latest listed ("antara dua jam hitung"), also when the two times fall on different days (decision 254) | The paper sheets had no time the tool could read, so their count-day sales could not be taken out (4.9). Sales before the last part was counted were already off that shelf; a sale between two count times may or may not have been counted, which the export cannot tell, so it is left to the owner |
| 254 | [rev 3.11] Count-day sales by instants: the count days are every WIB day from the earliest count time of any item to the latest, inclusive (amended: first written as the WIB dates of each item's earliest and latest time only, which left out a middle day of a three-day count); a count day that no line of Laporan Penjualan names (Tgl Transaksi or Tgl Input) is printed as a warning, not a stop; a line is ignored only when neither its Tgl Transaksi nor its Tgl Input is a count day; late-typed lines, retur notas and name or unit failures are listed as before; otherwise, per item: in the same second (link count) or minute (paper Jam) as its earliest or latest time, listed ("sama detik/menit dengan jam hitung"); before the earliest, before; between, listed ("antara dua jam hitung"); after the latest, taken out | A count over two WIB days lost sales: an item counted the evening before had its next-day sales ignored (loaded 10 instead of 7), and a sale between an item's two count times on different days was neither listed nor taken out. Toqoo's Tgl Input is to the second and a paper Jam to the minute, so a sale inside that tick cannot be put before or after the count. Item A counted on day 1 and item B on day 3: A's sales on day 2 came after its count and must be taken out; an export that misses a count day would silently take out nothing, so the owner is asked |
| 255 | [rev 3.12] Laporan stok as built (8.4): quantities as `numeric(14,3)` text; ledger sums grouped and the month window partitioned by `(toko_id, barang_id)`; `supplier_utama_id` and, on the month views, the item's `kode, nama, kategori, satuan_dasar, aktif` added; the month calendar of an item starts at the month of its first `mutasi_stok` (no movement, no row) and ends at the later of the current WIB month and the month of the newest `mutasi_stok` or `penyelesaian_stok` row of the item's store, the same in both month views (amended after the R1 review: first built from 2026-11-01 for every item, to the newest movement of any store, with `penyelesaian_stok` in the `…Nilai` view only); the report queries' filters are optional variables | `0` and `0.000` for the same quantity would make the screen and the Excel compare text badly; a store filter outside a whole-table `GROUP BY` or window is applied after every store's rows are summed; the screen filters by supplier and kategori on these columns; the db tests write January and February 2027 rows with a fixed clock, which `date_trunc('month', today)` (December 2026) would cut off, while production never has a movement after today; another store's later rows, or a freight bill seen by one view only, must not add months to a store's report; 8.4 asks for rows from the item's first movement |
| 256 | [rev 3.12] The count-link item list (`DaftarBarangTautan`, the `buka` answer of `tautanHitung`, 7.6) also carries each item's `pecahan_boleh` (`barang.qty_pecahan_boleh`) and `nama_toqoo` (its `barang_toqoo` names joined by ", ", or null) | 4.9 asks the phone page to show the old Toqoo name and to accept a decimal only where the item allows one; without them the page could only learn of a wrong decimal from the server's refusal of the whole send |
| 257 | [rev 3.12] Laporan penjualan as built (8.4): `VLaporanPenjualan` adds `baris_nota_id, jenis_baris, qty_dasar, diakhiri_oleh` and drops `retur_toqoo`; the PPN display rule reads the store's tax settings row in force on the end event's date, and `ppn_tidak_dikurangi` is signed as its row; `VPenjualanHarian` adds `masuk`, `kembali` and `pelunasan` (apart, not in `jumlah`) [amended by 262: `masuk` is `pada_nota` only, `pindahan` its own column, an ended tempo nota's credit back on its end date]; the report queries' filters are optional variables, `metode` matched with "contains" | No nota line has a Toqoo-return flag (decision 44); the setting decides how a correction made on that day is reported, and a signed column keeps the line identity on every row; the screen shows the day's tempo payments next to the sales without counting them as sales twice; a Koreksi gives a nota two methods (`pindahan,transfer`) |
| 258 | [rev 3.12] `VPenjualanMargin` as built (8.4, 4.7, decision 241): line rows dated by their event (the nota's date, the end event's date) with the line's own movements of that event, so a paper nota's cost shows on its paper date while its movements are dated the entry day (4.5 "Paper nota"); `pindah_lapisan` rows per line and day; the settlement rows per item and day (8.4 said per day), `penyesuaian_hpp` holding the settlements of sales **and the late-freight rows** (`ongkir_susulan`, `balik_ongkir_susulan`), `selisih_stok` the settlements of non-sale movements | Margin needs a line's price and cost on one row; a per-item row lets the barang and kategori filters work and sums to the per-day figure; 8.4 labels the day's correction "koreksi biaya stok minus / ongkir susulan", and late freight has no settled movement, so decision 241's test (the settled movement is a sale) cannot apply to it. For every day without a paper nota entered later, Σ `hpp` equals the 4.7 HPP of the day (`laporan-penjualan.test.ts`) |
| 259 | [rev 3.12] Quantity entry on the count-link page (4.9, 7.6; `bacaQty`): a **comma** is the decimal mark; a **dot** followed by 1 or 2 digits at the end is also one (a phone with an English keypad has no comma); a dot followed by **exactly 3 digits** ("1.000", "2.500") is refused as ambiguous, with "Tulis tanpa titik ribuan, misalnya 1000" (and, when the item takes decimals and the decimal reading is valid, ", atau 2,5"); a dot and a comma together, two marks, and inner spaces ("1 2") are refused. Reason: "1.000" for a whole item used to be sent as 1 and "2.500" as 2.5, silently. The server's rule 2.1 rule 7 is unchanged. Builder decision (the page's own text, not an Appendix A code). [rev 3.12] Amended after the re-check: a dot followed by **3 or more** digits is refused the same way ("1.0000" and "10.0000" were read as 1 and 10), the example being the digits without the dot ("misalnya 10000"); when that reads 0 (".000") the text is "Tulis tanpa titik ribuan" with no example. A comma stays the decimal mark ("1,000" = 1). |
| 260 | [rev 3.12] A send whose outcome is unknown locks the count-link page's list (7.6): from the first try until a definite answer (a refusal; an `ok` clears the list) the kept send (`kirim`: key, `waktu_kirim_ponsel` and rows, flagged `tak_pasti`) is the only thing the page offers: "Kirim ulang" under the same key, with its rows shown and "Pengiriman sebelumnya belum pasti. Kirim ulang dulu; setelah ada jawaban, Anda bisa mengubah hitungan." (SIBUK and a reload count as unknown too). Reason: an edit made the page drop the arrived send, its new key got `TAUTAN_SUDAH_DIPAKAI` and the edit was lost. A new key refused with `TAUTAN_SUDAH_DIPAKAI` while a kept uncertain send of the link exists replays the kept key; the success screen lists the rows of the send that was answered. A kept entry whose item or unit is not on the opened list any more is dropped when the list loads (an empty one silently; a typed one named: "N isian lama dihapus karena barangnya tidak ada lagi di daftar: …"), never blocking the send. Two tabs of one link read the list again on the `storage` event ("Daftar ini diubah di tab lain; tampilan diperbarui."). [rev 3.12] Amended after the re-check: a send the function refuses by throwing before it writes anything (transport code `invalid-argument`, e.g. `MUATAN_TIDAK_VALID` from its schema; `permission-denied`; `failed-precondition`) is a definite refusal: not resent, `tak_pasti` cleared, the list unlocked and the error shown on the summary (a code with no Appendix A text reads "Galat sistem, laporkan kode ini" with the code under it). Only other thrown errors (network, timeout, `unavailable`, `internal`, `deadline-exceeded`, `unknown`) leave the outcome unknown. The page refuses a list of more than 1,500 filled rows (the function's cap) before a key is made: "Terlalu banyak baris (N). Maksimal 1.500 baris per kiriman." [rev 3.12] Once any try of a key has ended with an unknown outcome (`pernah_ragu`, kept with the send), a later thrown invalid-argument / permission-denied / failed-precondition is no longer taken as definite: that earlier copy may have arrived, so the list stays locked (resend under the same key only; the owner can withdraw the link and issue a new one). |
| 261 | [rev 3.12] "A new link opened in the same browser offers to send the kept rows" (7.6) as built: the `buka` answer carries no count id, so the page tells the count by **store name and title** (`toko_nama`, `judul`, written with each kept list; one open count per store, 4.9). The offer "Ada hitungan tersimpan dari tautan sebelumnya untuk area ini. Pakai hitungan itu?" (Ya / Tidak) is made for other kept lists of that count with a typed row in an area the new link covers, never for a list with an uncertain send. Ya folds the rows in the new link's areas into the new list (what was typed on the new link wins) and removes them from the old list, which is deleted when nothing is left; Tidak keeps it and is not asked again in this tab. Open: a `stok_opname_id` in the `buka` answer would make the match exact. [rev 3.12] Amended after the re-check (closes the open point): the `buka` answer's `tautan` also carries the link's `stok_opname_id` and `hitung_ulang`; each kept list is written with the `stok_opname_id`, and a kept list is offered only when its `stok_opname_id` equals the new link's (a monthly count with a recurring title is another count; a list written without it by an older build is never offered), and never on a link with `hitung_ulang` true (a recount starts fresh; the doubtful rows must not come back). The rest of the offer is unchanged. |
| 262 | [rev 3.12] `VPenjualanHarian` money and credit (8.4): `masuk` = Σ `pada_nota` rows only; `pindahan` = Σ `pindahan` rows in its own column, on the `pindahan` method row, where `masuk = kembali = jumlah = 0`; on the date of an ended nota's `kejadian_nota` (diganti / dibatalkan) the `tempo` row's `kembali` includes Σ that nota's `pada_nota` `tempo` rows (the whole credit given on it; what was paid is in `pelunasan` and moved on as `pindahan` or went back as `pengembalian`), so tempo `jumlah` = new credit sales net of the ended ones. A refund of money that came in as `pelunasan` still reduces `jumlah` of its method (real money out that day; `pelunasan` is shown apart). The screen (R6) shows "uang masuk" as Σ `jumlah` of `tunai` + `transfer`, `tempo` separately as credit sales, and `pindahan` only as information | A Koreksi's carried money was already counted on the day it was paid, so counting it again overstated the day's money; Σ `jumlah` over every method but `tempo` is then the real money in minus out with the notas that day. A Koreksi or Batalkan of a tempo nota ends its credit, so without the reversal the replaced or cancelled credit stayed in the credit sales; the paid part of a partly paid nota is not reversed on the tempo row, as it was never counted there |
| 263 | [rev 3.12] Laporan pembelian as built (8.4): the PPN state of a document is computed once per document and shown alike in `VLaporanPembelian`, `VLaporanOngkir` and `VPpnMasukan`; a reversed document and its `pembalikan` row have `status` and `status_ppn_masukan` **`dibalik`** (a fifth value) and are never `perlu_keputusan`; `umur_hari` of `menunggu_faktur` counts from `tanggal_nota` (`tanggal_tagihan`), and the 60 days of `perlu_keputusan` from the same date; "a snapshot that differs" compares the buyer PKP (`pkp_pembeli`) with the `pkp` of the settings row now in force on `tanggal_nota` (a freight bill, which has no PKP snapshot: `ppn_dikreditkan` with supplier `pkp` AND that row's `pkp` AND `ppn_ongkir_dikreditkan`); a `pembalikan` row has `sisa_utang` NULL and `ongkir` 0 | A reversed purchase's faktur is cancelled with it (4.6), so it would otherwise read "menunggu faktur" forever; its two rows net to zero and need no decision. The spec names no start for the 60 days; the invoice date is the date a faktur is issued for. The buyer PKP is the snapshot that decides cost and credit (2.3.31); the reversal is not a bill (4.8) and has no lines |
| 264 | [rev 3.12] The cost rows of Laporan pembelian (8.4: "PPN masukan dibebankan" +, "PPN masukan dikreditkan kemudian" −, from `keputusan_ppn_masukan` rows dated in the period) are a fifth view `VKeputusanPpn` (one row per decision row on its `tanggal`, `biaya` = +`jumlah` for `dibebankan`, −`jumlah` for `dikreditkan`, a `pembalikan` row the opposite of the row it undoes), read by `LaporanKeputusanPpn` (class pembelian) | The sign of an undone decision needs the undone row, which a table read cannot join (`membalik_keputusan_id` is a plain UUID); the report sums `biaya` per period |
| 265 | [rev 3.12] Laporan pembelian reads (8.2, 8.4): `$dari, $sampai` (required) on `tanggal`, the document date as optional `$dokumenDari, $dokumenSampai` (`tanggal_nota`; `tanggal_tagihan` for freight); the item filter is on the lines (`LaporanPembelianBaris`) and freight rows (`LaporanOngkir`); `VLaporanOngkir` mirrors a reversed bill's lines on its `pembalikan` row (negated `bagian`, `ongkir_satuan`, `pembulatan_nilai_baris`) and numbers each bill's lines `baris_ke`; `PpnMasukan` takes `$dari, $sampai` on `tanggal_nota` and optional `$fakturDari, $fakturSampai`; `PerluKeputusanPpn` also lists freight bills (`vLaporanOngkirs`, `baris_ke` 1) | A SQL Connect filter cannot switch fields, and `tanggal_nota <= tanggal` (4.6 step 7), so a document-date period is read with `tanggal` from its start; a purchase row has no item; one row per freight line keeps fixture 4 readable while a period's Σ `bagian` stays Σ `nilai_dibagi`; 8.2 named only purchases, but freight bills are decided by the same action (4.6) |
| 266 | [rev 3.12] `VPiutangUmur` as built (8.4): the bills open now with the customer's kode and nama, `umur_hari = today − jatuh_tempo`, `kelompok_umur` `belum` for `umur_hari <= 0` (due today or later), else `1-30`, `31-60`, `61-90`, `>90`; the query `PiutangUmur` takes no date range (8.2's `$dari, $sampai` does not apply to a list of what is open now) | An aging list is read as of today; a bill due today is not yet late (`lewat` is `jatuh_tempo < today`, 8.3), so it is `belum` |
| 267 | [rev 3.12] Laporan pengeluaran as built (8.4): `jumlah` is the amount out (positive; a reversed supplier payment's row negative, on its own date); both views add `mutasi_uang_id`, `nota_id`, `nomor_nota`, `kategori_biaya_id`; the category is read now (a later re-categorisation moves a past row to the new category); `LaporanPengeluaran` is the drawer only, so only `LaporanPengeluaranNilai` filters by `tempat` | The screen sums one positive column per kind and category; a refund names its nota; the category is a Phase 3 label on the row, not a money figure, and the amounts per day never change |
| 268 | [rev 3.12] A document with no PPN has `status_ppn_masukan` `tanpa_ppn` (after `dibalik`, before the others) and is never `perlu_keputusan`, unless a decision is active (decision 274). Its PPN is read as `putuskan_ppn_masukan` reads it: the standing faktur's `ppn`, without one the document's (`ppn` of a purchase, `ppn_tertera` of a freight bill); amended after review: a faktur with PPN may be recorded on a document typed with PPN 0 (`PPN_FAKTUR_BEDA` is a warning only), and that document is then shown and decided like any other | While its PPN is 0 there is nothing to credit or charge: `putuskan_ppn_masukan` refuses it (`KEPUTUSAN_PPN_TIDAK_SESUAI`, `ppn_nol`), so "menunggu faktur" or "perlu keputusan" could never be cleared; once a faktur with PPN stands, the action decides that faktur's amount |
| 269 | [rev 3.12] `beda_pkp`'s settings clause applies only to a document with PPN: a purchase from a PKP supplier with PPN (`pkp_pembeli` vs the settings row now in force), a freight bill with PPN (`ppn_dikreditkan` vs the supplier's `pkp` now AND that row's `pkp` AND `ppn_ongkir_dikreditkan`); the faktur clause (`PKP_TANGGAL_BEDA`) is unchanged; "with PPN" is read as in decision 268 (the standing faktur's `ppn`, else the document's; amended after review) | A non-PKP supplier's purchase carries no PPN, so a later back-dated settings row changes nothing on it and no decision can clear it; the freight clause still reads the supplier's current `pkp` flag (the bill keeps no snapshot of it), so changing a supplier's PKP flag later can raise it on that supplier's bills with PPN |
| 270 | [rev 3.12] The reversal of a purchase (`_balik_pembelian` step 6a: `batalkan_pembelian`, `koreksi_pembelian`) or of a freight bill (`batalkan_pembagian_ongkir`) writes the `pembalikan` row of the document's active `keputusan_ppn_masukan` in the same action (`jumlah` = the undone row's, `tanggal = ctx.tanggal`, `alasan` 'pembelian dibalik' / 'pembagian ongkir dibalik'); a Koreksi's replacement starts with no decision; answers unchanged (4.6, 2.3.46). | `putuskan_ppn_masukan` refuses a reversed document, so a decision on a cancelled document kept its cost row in `VKeputusanPpn` for good (R3 review). |
| 271 | [rev 3.12] Laporan stok opname as built (8.4): `VLaporanOpname` adds `catatan`, `tanggal` (the count's own date), the starter's and approver's names now (`dimulai_oleh_nama`, `disetujui_oleh_nama`), `tanggal_disetujui` (the approval's WIB date, the date of the count's stock movements), and `dibatalkan_pada`, `alasan_dibatalkan`; `ditutup_pada` is the newest `ditutup` event while the count has more `ditutup` than `dibuka_lagi` events (as `_status_opname` counts), else NULL; `jumlah_barang` (its `hasil_opname` rows) and `jumlah_selisih` (those with `selisih` <> 0) are NULL until approved, and `jumlah_selisih` is NULL for an opening count. `LaporanOpname` takes `$dari, $sampai` on `tanggal`, with `$status` and `$jenis`; `LaporanOpnameBaris` and `LaporanOpnameNilai` take `$dari, $sampai` on `tanggal_disetujui`, with `$opname`, `$barang`, `$kategori`, `$sumber` and `$adaSelisih` | A count is listed by the day it started, whatever became of it; its items, and their value, belong to the day its movements were written, so they line up with the stock and HPP of that period; the printed report names the approver (9B-25); the approval's audit row carries the same two counts |
| 272 | [rev 3.12] `VLaporanOpnameBaris` is one row per `hasil_opname` row; "per area" is the column `rincian_area` (jsonb, in the count's area order: `{area, qty, penghitung, diterima_pada}`, Σ `qty` = `qty_hitung`), with `area` (the names) and `diterima_pada` (the latest) beside it; `penghitung` is `hasil_opname.penghitung` as written; `ada_selisih` = `selisih` <> 0 (NULL for `awal`). `rincian_area` is `hasil_opname.rincian_area`, written by the approval (decision 275, amended after review: it was recomputed from the links not withdrawn by the approval's instant); a `tidak_dihitung_nol` row has none (NULL) | One row per approved item keeps Σ `qty_hitung` and Σ `selisih` exact while an item found in two areas shows both; a link may still be withdrawn after the approval (0460), and the approved report must not change with it (8.4 append-only reads) |
| 273 | [rev 3.12] `VLaporanOpnameNilai` is `VLaporanOpnameBaris` plus `nilai_selisih` (`hasil_opname.nilai_selisih` = Σ `nilai` of the item's opname movements) and the count's totals `nilai_plus`, `nilai_minus` (positive), `nilai_selisih_opname` = plus − minus, as the `setujui_opname` answer gives them, repeated on each row of the count (read from one row, never summed); NULL for an opening count | One owner-only view per report (8.4 table); the totals are the approval's own figures, so the screen does not re-add them, and a partial page still shows the count's totals |
| 274 | [rev 3.12] An active PPN decision wins over `tanpa_ppn`: on a document whose PPN (read as in decision 268) is 0, `status_ppn_masukan` is the decision's `jenis` (`dibebankan` or `dikreditkan`) while one is active, and `perlu_keputusan` is true; the owner reviews it and may undo it (`pembalikan`), after which the document is `tanpa_ppn` again. `VLaporanPembelian` and `VLaporanOngkir` add `ppn_faktur` (the standing faktur's `ppn`) | A faktur with PPN may stand on a document typed with PPN 0 and be decided; cancelling that faktur leaves the decision, its amount and `kredit_efektif` in force, so hiding it as "tanpa PPN" would hide a live credit or cost; `putuskan_ppn_masukan` still accepts the `pembalikan` (0450 unchanged) |
| 275 | [rev 3.12] `hasil_opname` gains `rincian_area` (jsonb, nullable; 2.3.43): `setujui_opname` writes, per counted item, one entry per area of the effective rows it used (`_baris_hitung_berlaku` at the approval, one link per area), in the count's area order, `{area, qty (base units, 3 decimals, text), penghitung, diterima_pada (ISO, UTC)}`, Σ `qty` = `qty_hitung`; NULL for `tidak_dihitung_nol`. `VLaporanOpnameBaris` and `VLaporanOpnameNilai` read it, with `area` and `diterima_pada` taken from it | Recomputing it from the links not withdrawn by the approval's `waktu` was wrong: `waktu` is the request's clock, not the store lock's order, so a withdrawal at the same instant, or one whose request started before the approval but took the lock after it, changed an approved report (review of R5). Written once, it never changes; `tarik_tautan_hitung` is unchanged |
| 276 | [rev 3.12] The stock adjustment screen as built (4.5 `sesuaikan_stok`, 4.7; web `hal/Penyesuaian.tsx`): route `/stok/penyesuaian`, menu entry "Penyesuaian stok" for `kasir_senior` and `pemilik` of the active store (a kasir or konsultan who opens the address is told "Halaman penyesuaian stok hanya untuk kasir senior dan pemilik."). The item is picked with the cashier's search box and shown with its code, base unit and stock now (the device copy, read again after an ok). Fields: "Arah" Tambah / Kurang, "Jumlah" in the base unit (device checks: above 0, at most 3 decimals, whole for an item that takes no fractions, and for Kurang not above the stock now, else "Stok tidak cukup"; the 0.1 step and every other rule are the database's), "Alasan" (required), the box "Retur penjualan Toqoo (sebelum 3 Jan 2027)" for Tambah only, and "Biaya per satuan (Rp)" for the owner and Tambah only, optional, hint "Kosongkan untuk memakai biaya terakhir" (a senior never sees the box; the payload then carries `biaya_satuan` null). "Minta persetujuan" opens the approval dialog of kind `penyesuaian_stok` (`rincian` `{barang_id, arah, qty, retur_toqoo}`, the typed reason carried over); only the owner is offered as the approver at the till (the phone list of the owner shows the request, `PersetujuanMenungguPemilik`); on the approved id the screen sends `sesuaikan_stok` under one request key per intent (kept after a refusal, ended at ok; an unknown outcome freezes the form and offers "Kirim ulang" and "Periksa", as the stock-count screens). The held approval goes when the item, direction, quantity or the Toqoo box changes, and after an ok (one approval, one adjustment). After an ok, "Hasil penyesuaian" lists the movements (quantity; for the owner also "Biaya per satuan" and "Nilai"), the warnings with their texts and codes, the stock now, and "Penyesuaian baru" clears the form | The spec gave the action, its approval and its refusals (4.5, decisions 229 and 231) but no screen. A senior cannot decide the approval (`PERSETUJUAN_SENDIRI_DILARANG`), so listing seniors as approvers would only produce a refusal; the cost is the owner's (proposal 5), so the senior's form has no cost box and the answer none |
| 277 | [rev 3.13] (owner, 8 Dec) **Chat-style count entry.** The count-link phone page (4.9, web `hal/Hitung.tsx`) gains a chat box beside the item list. Each message is split into lines; a line carries a rack (`rak A`, `Rak X`, any of the link's areas by name, case and spaces ignored) that holds for the following lines until another rack is named, and/or item entries `<code> <qty>` (several per line, separated by commas; `=`, `:` or `x` allowed between code and qty; a code is matched to the link's item list by exact code, then by code with separators and leading zeros ignored, then letter O read as zero, then [owner, 8 Dec] by the end of the code: the typed code, normalised, is the end of exactly one item's normalised code, starting at a word boundary of the code (start, or after a space, dash, dot or slash) and having at least 3 characters with a digit (`731 bc` reads `XY 731 BC`; `31 bc` and `bc` read nothing); when 2 to 8 items end that way the device asks "<kode> yang mana?" with one button per code, without the assistant; in each entry the last number is the qty and the text before it the code, which may contain spaces; qty as 4.9 step 7). Lines the device reads are added to the typed list at once and read back in the chat ("HPL-0012 Walnut · Rak A · 5 lembar"); nothing is sent to the server until the counter presses Kirim, as before. A line the device cannot read goes to the assistant (decision 278). The item list and the per-rack quantities stay the source of what is sent: the chat only fills them. [rev 3.13 review] A code may itself hold a size or a number (`HPL 4X8`, `XY 731 2`), so before an entry is split the device tries its whole text as a code: equal to an item's code once case is folded and each run of spaces, dashes, dots and slashes is one separator (the separator is kept and digit groups are never joined: `AB-1 5` is `ab 1 5`, not item `AB-15`, so it reads AB-1 with 5; zeros are not dropped either). When the whole text is an item's code and splitting off the last number also leaves the code of another item (`HPL 4` + 8, with `HPL 4X8` an item too), the device never picks one silently: it asks "<entri> yang mana?" with two buttons, "<kode A> jumlah <n>" and "<kode B> (jumlah belum ditulis)"; the second puts nothing in the list and shows "Jumlah belum ditulis untuk <kode B>"; no assistant call. When the whole text is an item's code and no other reading fits, the quantity was left out: the entry, and with it the line, is unread with "Jumlah belum ditulis untuk <kode>" and is not sent to the assistant. An entry waiting behind the question of decision 279 is shown grey as "menunggu" until it is in the list, and after a reload the question comes back for it. |
| 278 | [rev 3.13] (owner, 8 Dec: "app first, Claude for the rest") **The count assistant.** Only a line the device cannot read (decision 277) is sent, with the link's code, to a new public function `bacaBarisHitung` (region and limits as `tautanHitung`; the link is the permission, checked as 4.9 `_cek_tautan`; at most 20 lines of 300 characters per call, 200 calls per link). The function sends to Claude (model `claude-haiku-5-5`, structured output) the line, the link's area names and the link's item list (code, name, base unit: never cost, price, stock or customer data) and returns proposed entries `{kode, area, qty}` (as built: no confidence field; every proposal needs the tap anyway) or a question with up to 5 candidate codes. A proposal is never taken as typed: the page shows it read back and the counter taps to accept it (or chooses a candidate); only then does it enter the list. The assistant never adds, sums or sends: the totals are the database's (4.9). If the function or Claude is unreachable, the line stays in the chat marked "belum terbaca" and the counter may retype it as `<code> <qty>` or use the list. The key is the Firebase secret `ANTHROPIC_API_KEY`, set by the owner; no key in the repository or the page. [rev 3.13 review] The secret is declared by the function, so `firebase deploy` fails for every function while it does not exist: the release guide (Block 4b) has the owner create it, with the Anthropic key or with the word `kosong` to leave the assistant off (the function treats an empty, blank or `kosong` value as no key and answers ASISTEN_TIDAK_TERSEDIA, calling nothing), the release's `prasyarat` step checks it like the peppers, the smoke test knocks on `bacaBarisHitung` like `tautanHitung`, and the emulator gets `kosong`, never a real key. A call is checked in memory before anything is written: the key, the link's 200-call cap and a per-link rate limit of `tautanHitung`'s opens (30 per 10 minutes, 2 at once, per instance); only then is the link checked in the database (`buka_tautan_hitung`, the one write). A refused call counts as one failure of its IP. One deadline of 25 s from the start of the call is shared by the database steps and the call to Claude (no retry; the SDK is given the time left and the request is aborted at the deadline). |
| 279 | [rev 3.13] (owner, 8 Dec) **Same item twice in one rack.** When an entry (from the chat or the list) names an item that already has a quantity in the same rack on this link, the page asks "<kode> sudah ditulis di <rak> (<qty lama>). Tambah jadi <jumlah>, atau ganti jadi <qty baru>?" and does nothing until one is chosen. The same item in another rack is a separate entry (decision 275 keeps the racks apart). |
| 280 | [rev 3.13] (owner, 8 Dec) **Racks as default areas and the stock history in the review.** Starting a count prefills its areas from the store's most recent count, or, for a store with none, `Rak A`, `Rak B`, `Rak C`, `Rak D`, `Rak E`, `Rak F`, `Rak X` (Rak X: the shorter racks); the owner may edit them. The owner's review (`TinjauOpname`, 4.9) gains per item the stock history since the item's base: the qty of the item's last approved count (its `hasil_opname`) or, if none, the opening load; then the sums of its stock movements since that base by kind (purchases in, purchase reversals, sales out, sale corrections/cancellations/returns back, adjustments, count results, other), which add up to the system stock (a check: a mismatch is shown as an error, never hidden); then counted and difference. Owner only (cost-free quantities, but the review is owner only). [Builder decision] As built: `VRiwayatStokOpname`, read by the owner-only `RiwayatStokOpname($toko, $opname)` (ascending `barangId`), quantities as numeric(14,3) text. The base is the item's `hasil_opname` in the latest earlier approved count of `jenis 'stok'` of the same store (earlier = started before this one), with its `qty_hitung` and `waktu_acuan`; an approved `awal` count is never a base (it writes no movement; the load made from it does); else Σ of the item's `saldo_awal` movements (time: the latest of them); else 0 (`kosong`). Since a count base: the movements with `waktu > waktu_acuan`, without the base count's own movements (`hasil_opname_id` = its row), because `setujui_opname` compares with `_stok_pada(waktu_acuan)` and posts the difference at the approval, so `qty_hitung` already holds them and every later movement (one between the count and its approval included) is new; since the opening load or 0: every movement that is not `saldo_awal`, whatever its time. Groups by `mutasi_stok.jenis`: pembelian (`pembelian`), pembalikan pembelian (`balik_pembelian`), penjualan (`penjualan`, a Koreksi's replacement lines too), kembali dari nota (`koreksi`, `pembatalan`, `retur_jual`), penyesuaian, hasil opname (`opname`), lain (`pindah_lapisan`, a later `saldo_awal`, `retur_beli`). [amended after review: one line mixed the stock now with the difference at the count, so a sale between the count and the review read "Stok sistem 6 · Dihitung 8 · Selisih 0"] The history is split at the item's count time `waktu_hitung`: the latest typed time of its effective rows (`_baris_hitung_berlaku`, as `VTinjauOpname.waktu_acuan`); else its `hasil_opname.waktu_acuan` in this count (a `tidak_dihitung_nol` row: the approval's instant); else the approval's instant if approved; else none (not counted, not approved: every movement is before the split). This count's own movements (`hasil_opname_id` = its row) are always after it. The groups up to the split add to `stok_saat_dihitung` (Σ of the item's movements with `waktu <= waktu_hitung`, without its own: `_stok_pada` spelled out, = the review's `qty_sistem_saat_itu`); the `*_sesudah` groups after it add to the stock now. `cocok` = base + Σ groups = `stok_saat_dihitung` AND `stok_saat_dihitung` + Σ `*_sesudah` = Σ of all the item's movements; false (for example a movement written after the base's approval with `waktu <= waktu_acuan`, or an opening-load batch dated after the count time) is shown as an error. The line reads "Dasar 48 (opname …) · +Beli 14 · … = Stok saat dihitung 52 · Dihitung 50 · Selisih −2 · Sesudah dihitung: −Jual 2 = Stok sekarang 50" (the part after the count only when something moved after it; an item with no count time ends "= Stok sekarang …"); the errors read "Riwayat stok tidak cocok: dasar + mutasi = <x>, stok saat dihitung <y>. Periksa sebelum menyetujui." or "Riwayat stok tidak cocok: stok saat dihitung <y> + mutasi sesudahnya = <z>, stok sekarang <n>. Periksa sebelum menyetujui.". The base lookup reads `hasil_opname` by item through its foreign-key index on `barang_id` (no new index). The start form's areas come from the newest count of the store whatever its status. |
| 281 | [rev 3.13] (review of the adjustment screen) **No endless send.** Each try of a device send (web `data/kirim.ts` `kirimAksi`, and the other send loops of 6.3: the link maker, the count page's Kirim) gives up after 30 s (60 s for the count page's Kirim, since the count-link function may legitimately take up to about 50 s) and counts as a transport failure; the resend waits follow and the same key goes again, so the outcome is always an answer or "unknown" (6.3 rule 2) within about 2.5 minutes (about 4 minutes for the count page's Kirim), never a screen stuck busy. While a screen that kept a frozen request (decision 276's adjustment) waits for an earlier screen's send that is still on its way, its banner says "Permintaan sebelumnya masih dikirim. Tunggu sebentar." instead of the frozen-request text. A kept request whose ok answer arrives while its screen is closed is not forgotten: the answer is kept with it, and the screen shows that result ("Penyesuaian tercatat: …") the next time it is opened in that tab, then drops it. [rev 3.13 review] While a request's outcome is unknown or it is being sent, the store in the top bar cannot be switched: the store select is disabled and a note beside it says "Selesaikan pengiriman yang belum pasti dulu" (the cash drawer and tempo payment screens, and every screen that keeps a request this way). A switch with nothing open reopens the screen empty (the money screens are keyed by store): no drawer, form, amount, customer, bill, method, reference or approval dialog of the other store stays. The request keeps its own store as a safeguard: it is sent and checked there. [rev 3.13 re-check] The cash drawer (`hal/KasHarian.tsx`, storage name `kas`) and the tempo payment (`hal/Tempo.tsx`, `tempo`) keep their unknown request across leaving the screen exactly like the adjustment: it comes back frozen with the same key and the same request (a cash-out with its approval too), the drawer form or the payment banner shows it, the store select is locked again, and an ok that landed while the screen was closed is shown once on return. A screen that was left starts no new request: an approval decided after the screen was left (or after a store switch) sends nothing (a send already on its way keeps running). The purchase screens (supplier, purchases, freight, supplier debt) are keyed by store as well, and keep their unknown requests the same way ([rev 3.13 re-check]): every write there (supplier saves and import, a purchase and its Koreksi, the faktur masukan, the cash link, the cancelling of a purchase, a freight bill or a supplier payment, the supplier payment and its credit move) sends under one key per intent, comes back frozen with that key after leaving the screen, locks the store select while frozen or in flight, and starts nothing when its approval is decided after the screen was left. |
| 282 | [rev 3.13] **The paper nota on the till** (4.5 `simpan_nota_kertas`, decisions 49, 228, 232, 233; web `hal/Kasir.tsx`). It is a mode of the cashier's till, not a screen of its own: a button "Nota kertas" (off by default; kasir, kasir_senior, pemilik) turns on a yellow strip "Mode nota kertas: memasukkan penjualan yang ditulis di nota kertas" with the required fields "Nomor nota kertas" (at most 40, trimmed) and "Tanggal nota kertas" (a date, not after the device's WIB day), and "Batal nota kertas". The cart, customer, prices, discounts and payment are those of an ordinary sale. Simpan checks the two fields on the device ("Isi nomor nota kertas", "Isi tanggal nota kertas", "Tanggal nota kertas tidak boleh setelah hari ini"), needs the other cart approvals as usual, and always asks the `nota_kertas` approval (`rincian` {total_tampil, nomor_kertas, tanggal_kertas} plus the cart's save key and customer, as every cart approval); once approved the save is `simpan_nota_kertas` on the SAME save key (no second key for the entry; refusals keep it; an unknown outcome is the till's "Hasil simpan belum diketahui" and "Periksa nota ini" by that key, with the number, date and mode locked meanwhile). The approval given is kept only while the key, customer, number, date, total, payment method and item lines are the ones it was asked for; any change asks a new one (a `PERSETUJUAN_*` refusal drops it too). The nota part is sent with `minta_cetak` false and the till **never prints a paper nota** (the customer holds the paper): after ok it shows "Nota kertas <nomor> tersimpan", the cart is cleared and the mode turns **off**, its fields cleared, so the next ordinary sale can never be saved as a paper nota. Holding ("Tahan") is off in the mode and a Koreksi never combines with it (a held cart and a Koreksi are ordinary carts and start with the mode off). Refusals: `NOMOR_KERTAS_SUDAH_ADA` and `TANGGAL_KERTAS_TIDAK_VALID` show their text with the number or the allowed range ("Tanggal yang boleh: <mulai_jual> sampai <hari_ini>"); `MUATAN_TIDAK_VALID` with `sebab 'pola_mesin'` says at the number's field "Nomor ini seperti nomor nota dari aplikasi. Pakai nomor yang tertulis di nota kertas." Riwayat marks a paper nota with a small "kertas" tag and the phone approval list shows the paper's number and date. [rev 3.13 review] The database prices a paper nota at the end of the paper date, so a price changed since makes the first save answer `HARGA_BERUBAH {total, baris[{no_baris, harga_satuan}]}`: in the mode the till keeps those line prices (not a manual price, no extra approval) as "harga tanggal <tanggal>" on the lines, with "Harga disesuaikan ke harga yang berlaku pada tanggal nota kertas. Periksa total, lalu simpan lagi.", kept per sales unit (a quantity or line change keeps them; a unit without an entry uses the catalog price; a later `HARGA_BERUBAH` adds to them) until the paper date, customer or tier change, the mode ends or the nota is saved; the new total asks a new approval, and when it is higher than the one a cart approval (discount, freight, tier, tempo; [rev 3.16] no longer manual price, decision 286) was given for, those are asked again too; an approval is never sent for a total other than the one its approver saw, and a `PERSETUJUAN_*` refusal drops the approval it names (`rincian.persetujuan_id`: the paper one or the cart's); while a paper send of the key has an unknown outcome the lines, quantities, prices, items, customer, number and date are locked (only Simpan again / Periksa) and the mode cannot be turned off, until a definite answer [Builder decision] | A paper nota is entered at the till the cashier already uses, with every cart rule, instead of a second sales screen that would drift from it; no auto-print and a mode that turns itself off keep a paper nota from being printed twice or an ordinary sale from being saved as paper by accident |
| 283 | [rev 3.13] (owner, 8 Dec) **The store's brand and its own nota message.** Two optional store settings (2.3.1), set by pemilik in the web's "Pengaturan nota" (`simpan_toko`): `merek_cetak` ("Merek di nota", at most 30 characters, one line) and `pesan_nota` ("Pesan di nota", at most 300 characters in at most 5 lines, line feeds counted). Both are tidied before they are checked and stored (`_rapikan_teks_cetak`, kontrak `rapikanTeksCetak`): split at any line break, each line trimmed of spaces and tabs, empty lines dropped, joined by a line feed; nothing left = NULL (none); a brand on more than one line, or either text past its limit, is `MUATAN_TIDAK_VALID {kolom}`; row rules `ATURAN:toko:merek_cetak` / `ATURAN:toko:pesan_nota` back them. Each nota keeps both as they were when it was saved (`nota.toko_merek`, `nota.toko_pesan_nota`, every kind of nota: kasir, pengganti, kertas), in the 5.4 `toko` object as `merek` and `pesan_nota`; the kwitansi's `toko` gains `merek` (the nota's snapshot, or the store row for a Piutang awal), never the message. Printed (kontrak `cetak.ts`): the brand is its own field `merek` of the nota and kwitansi layouts, drawn first, centred, in the display font Racing Sans One (OFL, `@fontsource/racing-sans-one`, bundled and precached, never from a CDN) at about 2.4 times the body size; the print waits for the font when a brand is present; the message lines go into the nota's `kaki` after the other footer lines and before "Terima kasih", each centred. A store with neither prints as before. `SiapaSaya` returns both for the settings screen. [Builder decision] To stay within SQL Connect's 50 keys per object (the comment of `baca.gql`), `<NotaLengkap>` (8.2) no longer selects `diskonPersetujuanId` and `pengaturanPajakId`, two internal links that no reader maps or prints. | The owner asked to print the brand on the store that uses it, and a short message of his own (phone, return rule, promo), without changing the other store; a snapshot keeps "the same nota prints the same lines" (1.6) when the settings change later |
| 284 | [rev 3.14] (owner, 8 Dec) **Both stores start selling on the same day (Sun 3 Jan 2027), and the two-store cart is built for it.** `toko.mulai_jual` of the second store is set to the CV's first selling day (a setting, 2.3.1; the opening-balance tool's default follows). `simpan_keranjang` is built as 4.5 describes, with these points settled: (a) one cart is one buyer: both parts name the same customer, else `KERANJANG_TIDAK_VALID {sebab: 'pelanggan_beda'}`; other reasons are `jumlah_bagian`, `toko_sama {toko_bagian}`, `toko_amplop`, `sudah_disimpan`; (b) the answer is `{nota: [lower toko_id, other], keranjang_id, bagian: [{toko_id, antrian_cetak_id, peringatan}]}`; (c) payment is per store: a transfer per store to that store's own account with its own reference, cash received once at the till and allocated so each part's `jumlah` is its own total and the change is exact, so each store's drawer record holds its own cash; (d) each nota has its own ongkir and its own nota discount, checked against its own store's limits and approvals; (e) komisi is not entered on a two-store cart: a commission is either a nota discount on that store's nota or a later `catat_kas_keluar` (`komisi_dibayar`) from that store's money; faktur pajak type and manual price stay single-store for now ([rev 3.16] manual price no longer: decision 286) | The owner wants the second store live with the CV, and a buyer of HPL and wall panel served in one press; money and tax of the two stores must never mix, so everything that carries money is per nota. A customer rule keeps one press from recording a sale to two buyers |
| 285 | [rev 3.15] (owner, 8 Dec) **The audit log gets its screen, and a surat jalan is printed from a nota.** (a) "Riwayat perubahan" (web `hal/RiwayatPerubahan.tsx`, pemilik only, display-only) reads `LogAudit` (8.2): time, user, action, record and the values before and after, filtered by date, kind (a list of tables) and user, in pages of 200. It shows the rows of the store in the top bar and the rows that belong to no store (`pengguna`, `rahasia_pengguna`, `pelanggan`); [rev 3.15] rows are shown by `toko_lihat` (view `VLogAudit`): the row's store, else the store named in its JSON (`sesudah`/`sebelum` `toko_id`, so a user edit, PIN change or PIN try shows only to the owner of the store where it happened); store-less rows such as customers show to both; the log never holds a PIN hash or a link code (proved by `db/tests/log-audit.test.ts`, which also proves every action of 4.2 leaves a row). Nothing is deleted anywhere (2.2), so there is no "restore a deleted row"; undoing a wrong edit of master data from this screen is a later decision. (b) "Surat jalan" (kontrak `surat-jalan.ts`, web `hal/SuratJalan.tsx`): a delivery note laid out from the nota alone, one per nota (a two-store cart gives two), thermal or A5 chosen at print time, two sheets, item names with quantity and unit and no money figure; the delivery address (prefilled from the buyer snapshot) and a note are typed on the print page and not saved; it writes nothing and is offered only for an `aktif` nota. |
| 286 | [rev 3.16] (owner, 9 Dec) **A manual price needs no approval.** Any user who may sell types a price and saves; `HARGA_MANUAL_PERLU_PERSETUJUAN` is no longer raised (the code and the approval kind `harga_manual` stay for old rows and old devices: a line that still carries an approval id is checked and used as before). Every other rule still applies to the line and the nota: discount and delivery-fee limits, tempo, stock, a Rp 0 total is refused. No below-cost floor (offered to the owner, not asked for). The record is `baris_nota.sumber_harga = 'manual'` with the nota's `kasir_uid`; the cart marks the line "harga manual". Manual price is also allowed in a two-store cart (replaces the last sentence of 284(e): the only reason for the limit was the approval, which was bound to one store and the whole cart) (1, 4.5 step 7) | The owner tried the practice app on 9 Dec and found the approval for every typed price too slow at the till; prices are negotiated at the counter all day |
| 287 | [rev 3.17] (owner, 9 Dec) **One nota may be paid part in cash and the rest by transfer.** The store switch `bayar_campur_boleh` can be set by `simpan_toko` (pemilik); off by default. With it on, `simpan_nota` accepts exactly one `tunai` row plus one `transfer` row whose sum is the total; every other multi-row combination (two of one method, anything with `tempo`, three rows) stays `BAYAR_CAMPUR_BELUM` with `{sebab: 'kombinasi'}`. The cash part goes to the drawer and the transfer part to the account, so a cash session's expected closing cash rises by the cash part only. The screen gives no change in this mode (it sends `uang_diterima` = the cash part); the database still accepts `uang_diterima` above the cash part and records the change on the cash row, and the drawer counts `jumlah` either way. The cashier screen offers "Tunai + Transfer" for a single-store cart only; two-store carts, Koreksi, paper notas and held carts stay on one method on the screen (the database applies the same step-13 rule to a cart part and a paper nota, each part's money staying in its own store). Payment rows are read in the order tunai, transfer, tempo, pindahan, so the nota prints Tunai before Transfer. Batalkan and Koreksi are unchanged: money goes back as one row by the method the cashier picks (the record follows what is physically handed back). In "Baris nota" of the sales report a mixed nota shows "Tunai + Transfer" with its whole amount and a note; money per method is on the Harian tab (2.3.1, 4.5 step 13) | Replaces the owner's earlier answer 9A-5 (one method per nota): customers often pay what cash they carry and transfer the rest; cash + tempo (a deposit) was not asked for and has no rules yet |
| 288 | [rev 3.18] (owner, 9 Dec) **One printed copy by default; the owner switches the second copy on.** A new store starts with `salinan_cetak` 1 (was 2). The Pengaturan nota screen has the switch "Cetak nota rangkap dua" (pemilik; sets `salinan_cetak` to 2 or 1 through `simpan_toko`). The surat jalan prints one copy unless "Rangkap dua" is ticked on its screen; the choice is kept on the device, nothing is written. |
| 289 | [rev 3.19] **A brand on each item, and the latest cost on the Barang screen for the owner.** (a) `barang.merek` (2.3.7): optional free text like `kategori` (trimmed, at most 40 characters, no list), NULL = none; `simpan_barang` takes `merek` (absent keeps it, null or blank clears it) and `impor_barang` takes it from the item file's column N "Merek" (an empty or absent cell keeps the stored brand, so a version 5 file without the column changes nothing; a brand keeps the spelling already stored for it, without case, among the items of the row's own store only); it is in `VKatalog`, `KatalogKasir`/`KatalogKasirSejak` (now 22 fields, 8.1 (a)), `DaftarHarga` and `LembarHitung`. [Builder decision] The template's next version puts Merek in column N and moves Cek (otomatis) to O, as version 5 did for column M; the template and the web import reader follow in their own task. (b) The Barang screen shows the owner each item's latest cost: the newest stock layer's `biaya_satuan + biaya_tambahan` per base unit and its date, read by the owner-only `BiayaTerakhirBarang` (8.2, view `VBiayaTerakhirBarang` 8.3; the same layer as `_biaya_terakhir`, so the layer of a reversed purchase line is skipped). (c) Cost is never edited on the item: it changes only through Pembelian, the freight split, the opening load and stock adjustments (and a count's found goods), each writing stock layers; no item action has a cost key, and the import still refuses Harga modal (rev 3.4) | The owner wants to filter and recognise items by brand, and to see what an item cost last without opening a report; keeping cost in the layers keeps one source for HPP and stock value |
| 290 | [rev 3.20] **The latest cost when two layers tie.** `_biaya_terakhir` (4.7) and `VBiayaTerakhirBarang` (8.3) take the item's newest layer (not a reversed purchase line's) in the order `tanggal_masuk DESC, dibuat_pada DESC, biaya_satuan + biaya_tambahan DESC, id DESC`: among layers tied on date and creation time, as the lines of one purchase are (they share `ctx.tanggal` and `ctx.waktu`), the one with the highest effective cost wins; `id` is only the last tie-break. This reaches the provisional cost of a sale below zero, a `sesuaikan_stok` `tambah` without a cost, found goods in a count and the stock report's `biaya_terakhir`. FIFO consumption order is unchanged (`tanggal_masuk, dibuat_pada, id`) | A purchase with the same item on a bonus line at Rp 0 and a paid line wrote two tied layers, and the random `id` picked the Rp 0 layer for about half the items (reproduced in review). A bonus line at Rp 0 is not the price of the goods, and an adjustment or a below-zero sale must not be costed at 0 by chance; the rule also makes the answer deterministic (`db/tests/biaya-terakhir.test.ts`) |
| 291 | [rev 3.21] (owner, 10 Dec 2026) **Counts may be typed on the PC by any active member of the store; only the owner closes and approves; stock changes only at approval.** New action `kirim_hitung_pc` (J, jalur D, 4.9): each call is one internal count link of the counter (`tautan_hitung.penghitung_uid`, 2.3.41; `baris_hitung.catatan`, 2.3.42), so its rows reach the review and the approval like a phone link's, and an item counted twice follows the existing rule for links (per area the most recently used link counts, recount links first; rows add up across areas). A counter sees the items without stock or cost and only their own calls (`HitungPc`, 8.2). No new refusal code. Starting, closing, reviewing, approving and cancelling stay `pemilik` only. [rev 3.21 review] A non-owner's PC count replaces only their own earlier count of that area; an area already counted by someone else is refused (`TAUTAN_AREA_BENTROK`) until the owner withdraws that count; the owner may replace anyone's. At most 100 PC calls per count (`TAUTAN_TERLALU_BANYAK`); `TautanOpname` lists 200, newest first. A note is at most 80 characters, and the action shares `kirim_hitung`'s 384 KiB envelope cap | The owner: "the cashier types the counts on the PC; I approve with the owner account". Recording a PC call as a link reuses the tested count path (effective rows, withdrawal, approval, FIFO) instead of a second one, and keeps a count blind for the counter. Review (reproduced): a kasir's single row for an area the owner had counted dropped the owner's other items of that area, unseen by the kasir; more than 50 links hid the newest, deciding calls from the owner's list; 1,500 rows with 200-character notes did not fit the envelope |
| 292 | [rev 3.22] (owner, 10 Dec 2026: "I want the cashier to be able to revise all areas") **A cashier may revise every area; reverses the own-count-only rule of the rev 3.21 review.** `kirim_hitung_pc` (4.9 step 4a) no longer refuses a non-owner `TAUTAN_AREA_BENTROK` on an area counted by someone else: any caller of the action (`kasir`, `kasir_senior`, `pemilik`) may replace the count of any area, whoever counted it (another user's PC call, a used phone link, a recount link). Which send counts (4.9 "Effective count rows"): a PC call ranks in the same class as a recount link: (1) among PC calls and recount links of an area the newest send counts; (2) any PC call or recount link beats a regular phone link, whenever that link sends (as in rev 3.1: a regular link made earlier must not undo a deliberate later count; a regular link cannot be made for an area already counted anyway); (3) among regular phone links only, as before. Two users racing on one area both save and the later request time counts. `HitungPc` (8.2) lists every used link of the running count with its rows (PC calls and phone links in two lists; no uid, no hash), still with no stock, price or cost. A PC row may name a selling unit (`satuan_jual_id`, optional), for items that have no selling unit in the base unit: the row is stored as a phone row in that unit (`qty_dasar = qty × isi`), and `HitungPc` gives each item's units and each row's unit. A PC call may state the count it replaces (`berlaku_sebelum`); the database refuses it (`TAUTAN_AREA_BENTROK`) when the area was counted again meanwhile | The rev 3.21 rule existed because a counter saw only their own calls, so one row sent for an area another had counted dropped that area's other items unseen. With every count of the area readable, the screen opens the area's sheet with its current count, whoever typed it, and a revision of one item resends the rest; the owner still reviews, withdraws and approves (`opname-pc.test.ts`) |
| 293 | [rev 3.23] (builder, 10 Dec 2026; the spec named no screen for `simpan_toko` beyond "Pengaturan nota" and none for `tambah_pengaturan_pajak`) **Owner screens "Pengaturan toko" and "Pengaturan pajak".** 8.2 gains `PengaturanToko` (class pemilik) and `PengaturanPajakToko` returns the whole row. "Pengaturan toko" sends `simpan_toko` with only the changed keys; `kode`, `awalan_nota` and `mulai_jual` are shown, not edited. "Pengaturan pajak" adds a row with the date, PKP or not, and a note, and copies every other parameter from the row in force on that date (the database defaults when none is), so a new row never resets a parameter silently; rows stay append-only. No action or table changes. |
| 294 | [rev 3.23] (builder, 10 Dec 2026; 2.3.5 "Setting a PIN" names the function's method `atur` but no screen called it, so no approver could get a PIN in the app) **Screen "PIN"** (menu PENGATURAN, roles kasir, kasir_senior, pemilik). "PIN saya" sets the caller's own PIN; "PIN penyetuju lain" (pemilik only) sets the PIN of another active kasir_senior or pemilik of the store, read from `PenyetujuToko`; who may set whose PIN stays the database's decision (2.3.5). The screen asks for the signed-in user's account password first (the screen lock's re-authentication), takes the PIN twice, refuses on the device one digit six times and six digits running up or down (the function accepts any six digits), clears the fields after a known answer, and resends an unknown outcome under the same key (the function derives the salt from the key, so the same hash is stored). [rev 3.23 review] The password step is enforced by the function, not only by the screen: method `atur` refuses `failed-precondition` `SANDI_DULU` unless the ID token's `auth_time` (the last sign-in or re-authentication) is at most 5 minutes old (`BATAS_MASUK_ATUR_MS`), so a session left open, or its stored token used outside the app, cannot replace a PIN; `periksa` and `putuskan` are unchanged. The screen tells a rejected sign-in, a refused request and the throttle apart from a lost connection, keeps the chosen person while an answer is unknown, and its PIN fields are not offered to the browser's password manager. No action or table changes. |
| 295 | [rev 3.24] (builder, 10 Dec 2026; `ubah_keanggotaan` had no screen) **Owner screen "Anggota toko"** (menu PENGATURAN, pemilik). It lists the store's members from `NamaAnggota`, which now also returns `aktif` and `pengguna { aktif }`, and sends `ubah_keanggotaan` with `pengguna_uid` and either `peran` or `aktif`, after a confirmation that says what the role may do. The signed-in owner's own row is not editable on the screen (the database still decides `PEMILIK_TERAKHIR`); a user whose account is off is shown, not edited. A new person (the Authentication account and `simpan_pengguna`, jalur S) is still made with the owner's tool. No action or table changes. |
| 296 | [rev 3.25] (builder, 10 Dec 2026; the proposal promised the owner the closed sessions, no read or screen existed) **Owner screen "Sesi kas"** (menu KEUANGAN, pemilik): the closed drawer sessions of a date range from `SesiKasTutup`, with float, expected, counted, difference and closing note, shortage and surplus totalled apart; one session's drawer rows from `MutasiSesiKas`, with the check that float plus rows equals the stored expected amount. Display only. `VSesiKas` gains `catatanTutup`. |
| 297 | [rev 3.25] (builder, 10 Dec 2026; the build brief's "kartu stok", not in this spec until now) **Owner screen "Kartu stok"** (pemilik, because each row shows cost): the movements of one item of the store from `KartuStok`, newest first; the balance after each row is worked backwards from the stock now, so rows are read in order without gaps. Display only. |
| 298 | [rev 3.26] (builder, 10 Dec 2026; found by the review of `catat_coretax`: 2.3.17 left the task loop open in three cases) **Coretax tasks close and open by state.** (1) A nota recorded in Coretax after it had already ended gets its task from `catat_coretax` itself. (2) A Koreksi from faktur to eceran opens `perlu_pembatalan`, not `perlu_pengganti`, because no replacement faktur can be recorded. (3) The status `dibatalkan` is stored in one spelling; the number holds no whitespace; the date is between the nota's date and today. |
| 299 | [rev 3.27] (builder, 10 Dec 2026; no screen should derive the Coretax task state itself) **The owner's Coretax tasks, open or done by the database.** `VTugasCoretax` gives one row per `tugas_coretax` row: the old nota (nomor, tanggal, total, buyer) and its newest `coretax` row (by `dibuat_pada`, then id), the stored kind and the kind Coretax needs now, the nota whose `coretax` row closes it, `selesai` and `selesai_pada`; read by `TugasCoretax` (pemilik). `perlu_pembatalan` is done while the old nota's newest `coretax` row has status `dibatalkan`, `perlu_pengganti` by any `coretax` row on the chain's last nota. A replacement chain goes to its live end (2.3.17): a replacement replaced or cancelled before it was recorded passes the task on; a chain ending cancelled or in an eceran nota needs a pembatalan of the old nota, and the walk stops at an eceran nota: a later Koreksi of that eceran nota into a faktur does not change the old nota's task (the new faktur has its own record and tasks). For `perlu_pembatalan` the old nota's newest `coretax` row decides (a later row supersedes, 2.3.17): a later row with another status reopens a done task, so the owner can correct a wrongly typed `dibatalkan`. Display only; no action changes. |
| 300 | [rev 3.28] (owner, 11 Dec 2026, after the tax consultant's advice) **Old stock first: an item of one store names its twin in the other.** The owner's personal old stock (bought without faktur pajak) is sold first through Toko kedua; when an item's old stock is gone the CV sells the item, with PPN. `barang.kembaran_id` (2.3.7) links the two items, and the link is on the item whose stock goes first: the Toko kedua item (the CV code with `-P` appended) names the CV item. Rules: (a) not the item itself; (b) an item of the other store; (c) the same `satuan_dasar` and `qty_pecahan_boleh`, kept from both sides while linked (a change of either column on either item is refused until the link is removed); (d) no chains or cycles (the twin has no twin of its own, and the linking item is nobody's twin); and one item is the twin of at most one item (unique). Set by `simpan_barang` (`kembaran_kode`: a code sets, null removes, absent keeps) and by `impor_barang` (column O, the twin's code; empty keeps), through one routine `_cari_kembaran`, only by a caller who is an active `pemilik` of both stores; a caller who is not pemilik of the twin's store gets `PERAN_TIDAK_BOLEH` whether or not the code exists there, so no answer reveals the other store's items. New refusal code `KEMBARAN_TIDAK_VALID` (Appendix A). The link is audited with the item row, carried by `VKatalog` / `KatalogKasir` / `KatalogKasirSejak` as `kembaranId` (now 23 fields, 8.1 (a)), and a change brings the item to every till (8.5.2). [Builder decision] The template's next version puts Kembaran in column O and moves Cek (otomatis) to P, as version 6 did for Merek; the template and the web import reader follow in their own task. The selling guard (a CV sale of a twin item is refused while its Toko kedua twin still has stock) and the fill rule (a unit larger than the old stock left is filled from both) come in a later revision; until then the link changes no sale | The owner and the consultant want the old, non-PKP stock sold before the CV sells the same goods with PPN; a link on the item, checked by the database, is the one place the till, the guard and the reports can read the pair from, and requiring pemilik of both stores keeps one store's owner from tying or probing the other store's items |
| 301 | [rev 3.29] (owner, 11 Dec 2026, after a review of what a one-store login can learn of the other store) **Two things no longer cross between the stores.** (a) The warning `TEMPO_JATUH_TEMPO_TOKO_LAIN` tells the other store's id and the overdue amount only to a caller who is a member of that store; a cashier of one store is warned without them (4.5 `simpan_nota`). (b) `VLogAudit` shows a customer's identity number as its last 4 characters, as `VPelangganToko` does: customer rows name no store and are shown to the owner of either store, and the full NIK or NPWP was readable there. The owner also decided: customers and suppliers stay one shared list; a kasir is to open only the notas they saved themselves (not built in this revision). | 2.3, 4.5, 8.2 |
| 302 | [rev 3.30] (owner, 11 Dec 2026: "option 1") **Where reports are the owner's only, a kasir opens only the notas they saved.** `NotaById` and `NotaByNomor` (8.2) answer a kasir or konsultan of a store with `laporan_pemilik_saja` = true only for a nota whose `kasir_uid` is the caller; pemilik and kasir_senior of that store (an active membership in that store, not in the other) are unaffected, and a store with the switch off is unchanged. A nota the caller may not open reads as not found, the same answer as a wrong id or number, so the read tells nothing about the store's other notas. Stated cost: in such a store a kasir cannot reprint, or start Koreksi or Batalkan on, a colleague's nota from Riwayat, and asks a senior or the owner. `RiwayatHariIni` still lists today's notas of the store to every member and is not narrowed in this revision; `NotaByKunci` and `Riwayat` are unchanged ([rev 3.32] `RiwayatHariIni`, `NotaByKunci` and `minta_cetak` now follow the rule: decision 304). The "(not built in this revision)" of decision 301 stays as history | 8.2 |
| 303 | [rev 3.31] (owner, 11 Dec 2026: decisions A and C of the old-stock plan) **Old stock first, in the database.** An item Y named as a twin by an item X of the other store (X is the old stock, in practice Toko kedua's item) is not sold while X still has sellable stock: at the end of a save, after every nota of the request has taken its stock, the request is refused `KEMBARAN_MASIH_ADA` (new code, Appendix A) when (1) X's stock (Σ `mutasi_stok.qty`) is above 0, and at least 1 when X does not sell fractions (a half sheet left cannot be sold, so it does not hold the twin back) ([rev 3.33] the smallest active selling unit instead of 1, decision 305); (2) X is sellable: active, its store active and selling on the nota's date; (3) the nota is not a paper nota: a paper nota records a sale that already happened on paper, and the book must be able to hold it; (4) for a Koreksi, only when the replacement sells more of Y than the nota it replaces: a correction that keeps or lowers the quantity changes nothing about which stock goes first, and a nota made before the old stock came back must stay correctable. Checking after the request's own stock moves lets one cart take all of X and the rest from Y (decision C: X 200 left, cart X 200 + Y 10 passes; Y 10 alone or X 150 + Y 10 is refused). A Batalkan needs no rule (the returned old stock is sold first by the next sale). Applies to `simpan_nota`, `simpan_keranjang` (named by the Y part's store) and `koreksi_nota`, through one routine `_cek_kembaran_jual`. `rincian {baris: [{barang_id, kode}]}` names Y; X's id and stock left (`kembaran_id`, `sisa`) are added only for a caller who is an active member of X's store, so a cashier of the CV alone learns neither ([rev 3.33] removed: no caller gets them, decision 305). X's store is not locked by a one-store sale: the stock is read as committed, nothing is written there, and a concurrent change there only decides which request counts as first. Nothing changes for items without a twin or for X's own sales (`stok_minus 'blokir'` on X's store is a setting, not code). The till's automatic split of a line into the old stock and its twin is phase K3 | The owner and the tax consultant want the old, non-PKP stock gone before the CV sells the same goods with PPN; a rule only on the screen could be bypassed by any other till, a resend or a stale catalogue, so the database decides, as for every other sale rule |
| 304 | [rev 3.32] (review of decision 302) **The own-nota rule also holds at the other doors to a whole nota.** Decision 302's "the read tells nothing about the store's other notas" was true of `NotaById` and `NotaByNomor` only: in a store with `laporan_pemilik_saja` = true a kasir could still take a colleague's device key from `RiwayatHariIni` and read the nota with `NotaByKunci`, or ask `minta_cetak` for it and read it in `AntrianCetak`. Now, in such a store, for a kasir or konsultan: `RiwayatHariIni` lists only the caller's own notas of today; `NotaByKunci` answers only for the caller's own nota (another's reads as an unknown key; a resend of that key by another user is refused `KUNCI_SUDAH_DIPAKAI` as before, so nothing is saved twice); `minta_cetak` for a nota the caller did not save is refused `DOKUMEN_TIDAK_DITEMUKAN`, the answer for an unknown id. Pemilik and kasir_senior of that store, and stores with the switch off, are unchanged. Riwayat shows "Nota tidak ditemukan" when a nota cannot be opened. **Known and kept, because daily work needs them:** `TagihanPelanggan` shows any member a customer's open bills (number, dates, amounts) so that any cashier can take a tempo payment; `PersetujuanMenunggu` shows the waiting counter approvals; `AntrianCetak` shows every waiting job in full, each of which was sent to the till printer by someone allowed to open it; a kwitansi can be reprinted by any member | 4.5, 8.2 |
| 305 | [rev 3.33] (review of decision 303) **The old-stock rule, two corrections.** (a) What counts as old stock left: an X that does not sell fractions holds its twin back only while its stock is at least the smallest `isi` of its active selling units (`satuan_jual.aktif`, X's own rows); an X with no active selling unit holds nothing back; an X that sells fractions holds it back while its stock is above 0, as before. With a base unit of `isi` 1 this is the rule of decision 303. (b) `KEMBARAN_MASIH_ADA` carries `rincian {baris: [{barang_id, kode}]}` naming Y only, for every caller (and `toko_id` on the cart path); `kembaran_id` and `sisa` are no longer sent (5.2 `_cek_kembaran_jual`) | (a) Old stock smaller than X's smallest selling unit cannot be sold (7 pieces of an item sold only by the dus of 10), so it must not block the twin for good; where X has a base unit the till fills such a unit from both stores (decision C). (b) The refusal is filed in Y's store's error log (`daftar_galat`), which would show X's stock to an owner of Y's store alone; the till does not need the two fields, it refreshes its catalogue |
| 306 | [rev 3.34] (review of the till's split) **Old stock of a fraction item counts only from the smallest quantity a nota can sell.** For an X that sells fractions, condition (1) of decision 303 was `sisa > 0`; a nota sells such an item in steps of 0.1 of a selling unit (`QTY_PECAHAN_TIDAK_VALID`), so a leftover below 0.1 of X's smallest active unit (2.55 m in stock, 2.5 sold, 0.05 left) could never be sold and held the twin back until a stock count. Now X holds Y back only while `sisa >=` 0.1 × the smallest `isi` of X's active selling units; the rule for items without fractions (decision 305) is unchanged | 5.2 |
| 307 | [rev 3.35] **A nota found by its number opens for whoever may read it, whatever its date.** "Cari nomor ini di semua tanggal" found the nota (`NotaByNomor`) and then read its list row from `Riwayat` for the nota's date, which a kasir of a store with `laporan_pemilik_saja` = true may not read; their own nota of an earlier day ended as "Nota tidak ditemukan". New read `RiwayatNota` (8.2) gives that one row under the same own-nota rule as `NotaById` (decisions 302, 304): the saver, a kasir_senior and the owner get it, anyone else gets nothing, as for an unknown id. It lists nothing, so it opens no view of an earlier day's sales. |
| 308 | [rev 3.36] (owner, 11 Dec 2026: "ok i agree") **A routine count of a twin item: while old stock is left, the difference is the old stock's.** Old stock is the stock of 31 Dec 2026 (the second store's `-P` item X); new stock is what the CV buys from 2027 (item Y). The two lie on one shelf and cannot be told apart, so the shelf is counted once, as X + Y. A shortage is taken from X first and from Y only beyond X's stock; a surplus is added to X while X has stock, and to Y when X has none. Example: books X 10, Y 50; counted 57 gives X 7, Y 50; counted 62 gives X 12, Y 50; counted 45 gives X 0, Y 45. Each store's adjustment is written in its own store by its own stock movement; nothing moves between the stores. **Agreed, not built:** it is built after the first selling day; until then twin items are counted only once X shows zero (release guide, Part 6). Open for the tax consultant: whether losses may rest on the non-PKP stock alone. |
| 309 | [rev 3.37] (owner, 11 Dec 2026) **Arsip nota and Arsip surat jalan: two view-only menu entries.** Under PENJUALAN, after Riwayat, for every role: the same list, date range, search and filters as Riwayat, through the same reads (so the read rules of 8.1 and decisions 302, 304 and 307 hold unchanged; no new read). The detail shows only the nota's paper or its surat jalan layout (thermal, the address the nota carries, no note), a switch "Nota" / "Surat jalan" and "Tutup": no Cetak ulang, Koreksi, Batalkan or Coretax, and nothing is written. The surat jalan layout is offered for a nota with status aktif, on any device. Under the title: "Hanya untuk mencari dan melihat. Cetak ulang, koreksi dan pembatalan ada di menu Riwayat." A surat jalan stays a layout of a nota, not a stored document, and a print from the PC is not recorded, so the archive lists every saved nota, not "printed" ones. |
| 310 | [rev 3.38] (owner, 11 Dec 2026) **A drawer left open from an earlier day is closed automatically when the drawer is next opened, recorded as not counted.** `buka_sesi_kas` refused `SESI_SUDAH_DIBUKA` for any open session of the store, so a cashier who forgot to close yesterday could not open today without counting yesterday's drawer first. Now an open session with `tanggal < ctx.tanggal` is closed in the same transaction (4.4 step 4a): `tutup_otomatis = true` (new column of `sesi_kas`), `ditutup_pada = ctx.waktu`, `ditutup_oleh` = the caller, `uang_seharusnya` by the manual close's formula, `uang_dihitung`, `selisih` and `catatan_tutup` NULL (never 0), no print request, its own audit row; the answer carries `sesi_ditutup_otomatis {id, tanggal}` so the screen can say so. Unchanged: a same-day open session is still `SESI_SUDAH_DIBUKA`, cash on a stale session is still `SESI_KAS_HARI_LALU`, `tutup_sesi_kas` still closes a stale session with a count (a late count), and a session closed by hand is never touched. The row rule of 2.3.21 allows NULL count and difference only with `tutup_otomatis`. Every reader shows NULL as "not counted" (`VSesiKas`, `SesiKasTutup` gain `tutupOtomatis`). A real midnight job that closes open drawers was considered and not chosen. |
| 311 | [rev 3.39] (owner, 11 Dec 2026) **Kasir: a "Ditahan (F8)" button opens the held carts in place.** Beside "Tahan"; it shows the count when there are held carts ("Ditahan (n) (F8)"). The dialog "Nota ditahan" lists the same rows as the Ditahan screen (same read, same rights) with "Lanjutkan" only and a link "Buka daftar lengkap"; Buang stays on the Ditahan screen. Lanjutkan uses the same action and the same loader as the Ditahan screen. It is refused on the screen while the cart has lines ("Keranjang masih berisi. Proses, tahan atau kosongkan dulu." [rev 3.43]), and the button is off during a koreksi, a nota kertas entry and a save in flight. Empty list: "Tidak ada nota ditahan". No new action, read or refusal code. |
| 312 | [rev 3.39] (owner, 11 Dec 2026) **Kas harian redesign; display only.** One card "Laci hari ini" (a drawer of an earlier day: "Laci tanggal {date}") with the breakdown Modal awal, + Penjualan tunai, + Pelunasan tunai, + Kas masuk, − Kas keluar, − Setor bank, = Uang seharusnya (the sign of Kas keluar and Setor bank follows the stored value, since a reversal can make a day's sum positive), the large figure "Uang seharusnya di laci" and the four actions. A second card "Mutasi laci": filter chips Semua, Penjualan, Pelunasan, Masuk, Keluar, Setor with counts, search, sortable columns (Waktu, Jenis, Catatan, Petugas, Jumlah), a footer "Jumlah N baris yang tampil", and help texts "Cara membaca" / "Cara memakai". The figures above the table always stay those of the whole drawer, whatever the filter. With decision 310: a notice on a drawer of an earlier day ("Laci ini dari tanggal {date} dan belum ditutup. Hitung dan tutup sekarang, atau buka laci hari ini: laci lama akan ditutup otomatis tanpa dihitung." with the button "Buka laci hari ini"), the success line "Laci dibuka. Laci tanggal {date} ditutup otomatis tanpa dihitung.", and on Sesi kas, the printed summary and Riwayat perubahan the words "Ditutup otomatis, tidak dihitung" / "Tidak dihitung"; such a session adds nothing to Kurang or Lebih. No action, payload, idempotency key or right changed. The same visual kit (`web/src/komponen/tampil.tsx`) goes to the other screens only after the owner approves this one. |
| 313 | [rev 3.40] (owner report, 11 Dec 2026: a tablet still showed the build of 10 Dec after eleven practice releases) **New versions of the app: a page nobody has used takes them by itself; a page in use is never reloaded.** The spec was silent on how a device gets a new version. The app shell is cached by a service worker that installs a new version in the background and lets it wait; the page asks for the worker file when it loads, every 30 minutes and when the tab is shown again. (a) A page **in use** (a key, tap, click, or typed, pasted or dropped input has reached it since it loaded) shows the banner "Versi baru tersedia." with the button "Muat ulang sekarang"; the button is off while the cart holds lines ("Selesaikan atau tahan nota ini dulu.") and while a send is in doubt or a form is frozen ("Selesaikan pengiriman yang belum pasti dulu."). Nothing reloads by itself. (b) A page **nobody has used since it loaded**, with no send in doubt, asks the waiting version to take over and reloads when it has, so opening or reloading the app is enough to end on the newest version. If a key or tap lands before the take-over, nothing reloads: the banner stays and its button then reloads at once. This happens at most once a minute per tab, so a faulty worker cannot make a page reload in a loop; a page refused by that rule keeps the banner and is not tried again. (c) A take-over that is not reported within 3 seconds (a page its worker does not control: the first visit on a device, a forced reload; there the button used to do nothing) ends in a reload anyway. (d) A tab is never reloaded by another tab's request: it shows "Versi baru sudah dipasang di tab lain. Muat ulang tab ini bila sudah selesai." (a tab that had asked itself keeps "Versi baru tersedia."), and in both cases its button is a plain reload. (e) One rule covers every reload the app starts, the button's included: nothing was typed or tapped between the request and the reload, and no send is in doubt; so a scan that lands half a second after the button is not thrown away. The button does not look at half-typed forms on other screens (only the cart and sends in doubt switch it off): pressing it is the cashier's decision. (f) The app loads none of its code lazily, so a tab in use can keep running its old code under a newer worker; a test keeps it so. The screen lock and an entry in doubt survive every such reload as they survive any reload (localStorage, sessionStorage). Cause of the report, for the record: builds up to 10 Dec 2026 (about 22:00 WIB) updated silently, the worker taking over at once and the page reloading itself under the cashier; since then the worker waits for the page's request, and a page of an older build that is still open can neither show the banner nor be taken over, so it stays until every tab of the app on that device has been closed once. Only the practice project ever served such a build. No new UI text. |
| 314 | [rev 3.41] (owner, 11 Dec 2026: "penelusuran transaksi, filter and sort by type of payment") **Kas harian: a drawer row names its nota, and a card "Transaksi hari ini" lists the day's notas by payment type; display only.** (a) `SesiKasAktif.mutasiUangs` gains `nota { nomor }`, added beside the released fields: the database keeps no note on a sale, refund or tempo-payment row, so such a row said nothing about its nota. The number only, never the nota's id: every member of the store reads the drawer, also a kasir who may open only their own notas (decision 304); a number opens nothing by itself (`NotaByNomor` applies the own-nota rule), while an id is what the actions take, and a field once released cannot be taken back. In "Mutasi laci" the column is headed "Nota / catatan"; the number can be searched ("Cari jenis, nomor nota, catatan, petugas, jumlah, waktu") and sorted, and it is a link to the nota's detail (`/riwayat?nota=<nomor>`) for a member who may open any nota of the store (pemilik, kasir_senior, or a store whose `laporan_pemilik_saja` is false: decision 304); for anyone else it is plain text, so no link answers "Nota tidak ditemukan". (b) The card "Transaksi hari ini" reads `RiwayatHariIni` (unchanged, with its row rule: where reports are the owner's, a kasir sees "Hanya nota yang Anda buat sendiri hari ini yang tampil."), up to 1.000 notas ("Menampilkan N nota terbaru hari ini." when five full pages were read; counts are written with the thousands dot); a nota is listed once, also when a sale saved between two page reads puts it on two pages. Chips "Semua", "Tunai", "Transfer", "Tempo" (and "Pindahan" when the day has one) with counts; a nota paid two ways is under both. Search "Cari nomor nota, pelanggan, kasir, cara bayar, total"; sortable columns Waktu (the hour only, newest first), Nota (a link), Pelanggan, Kasir, Cara bayar, Total; "Memuat…" until the first answer. A read that fails never shows half a list: "Daftar nota tidak dapat dimuat: <pesan>" when nothing was shown yet, "Daftar nota belum diperbarui: <pesan>" when the rows shown before are kept. A replaced or cancelled nota is greyed with "Diganti" / "Dibatalkan" and left out of the footer "Jumlah N nota aktif yang tampil" ("N nota diganti atau dibatalkan tidak dijumlahkan."). Total is always the nota's total, not the part paid one way: the view gives no amount per method (the nota's detail does). Empty: "Belum ada nota hari ini". (c) For a member of class laporan only, the block "Penjualan hari ini per cara bayar" shows "Tunai", "Transfer", "Penjualan tempo (kredit)" and "Pelunasan tempo (terpisah)" (the report's own words) exactly as `PenjualanHarian` gives them for today (decision 262); nothing is worked out from the list, and the read is not made for anyone else. Its help text says why Tunai there can differ from the drawer's "Penjualan tunai" (in the drawer a cash refund is a kas keluar). When this read fails the list stays whole and the card says "Angka per cara bayar tidak dapat dimuat: <pesan>" (no figures yet) or "Angka per cara bayar belum diperbarui: <pesan>" (the earlier figures stay); when both reads fail both lines show, so figures left on the screen are never taken for fresh ones. The help texts ("Cara memakai", "Cara membaca") are worded in the code. On a narrow screen (a tablet held upright, a phone) no figure is ever shown cut off: in both tables of Kas harian the amount column stays pinned to the right edge while the table scrolls sideways, a nota number never breaks over two lines, and the four figures stand two by two (one below the other where even two do not fit, a box under about 330 px). No action, payload, right or table changed. Not in this revision: the amount per method on a split nota and the transfer reference in the list. |
| 315 | [rev 3.42] (owner report, 12 Dec 2026: the tablet still ran the build of 10 Dec after closing the app's tabs and opening it again) **A device stuck on a build from before decision 313 is freed by the new worker itself.** Decision 313 left such a page to "stay until every tab of the app on that device has been closed once"; on the owner's tablet that did not free it, and the page has no banner to ask with. Reproduced in a browser: a page of the last silently-updating build, a newer build published, three reloads: the old page every time, the new worker waiting. Rule: while a new worker installs, it reads the app it would replace from the precache; if that app's main bundle carries neither the page mark `pos-pembaruan-tanya` (set in `main.tsx` since 12 Dec 2026) nor the banner's text "Versi baru tersedia" (the builds of 10 to 12 Dec, which have no mark), so it can never ask, the worker takes over at once, and that page then reloads by itself, which is how those builds were made to update. An app that carries the text keeps decision 313 unchanged (the worker waits), and so does every case where the old app cannot be read (nothing cached, storage error, a first visit). The file is `web/public/sw-pulih.js`, loaded into the generated worker (`workbox.importScripts`) and served `no-cache`; `web/test/sw-pulih.test.ts` pins the rule and the two marks, and the smoke test checks that the built main bundle carries the page mark. The banner's wording is free to change; no entry may ever be removed from the list of marks (review, 12 Dec: with the banner's text as the only mark, a later change of that text would have let the next version take over pages in use). No new UI text. |
| 316 | [rev 3.43] (owner, 12 Dec 2026: "ubah nama simpan kasir jadi proses") **Kasir: the save button is "Proses".** Its labels are "Proses (F9)", "Proses koreksi (F9)" in a Koreksi and "Proses nota kertas (F9)" in the paper mode, and "Memproses…" while it sends. Every message that tells the cashier to press it says "Proses" too ("…lalu tekan Proses lagi.", "Tekan Proses untuk…", "Kasir masih berisi pekerjaan yang belum selesai. Proses, tahan, atau kosongkan dulu.", "…Proses atau batalkan koreksi dulu.", "Keranjang masih berisi. Proses, tahan atau kosongkan dulu."). Only the wording changes: the key (F9), what the button does and when it is off stay as they are. Save buttons on other screens (Pembelian, Kas harian, PIN, Coretax) keep "Simpan". |
| 317 | [rev 3.44] (owner, 12 Dec 2026) **Financial statements per store (8.6): laba rugi, neraca, arus kas, yearly and year-to-date; commercial and fiscal.** Built from the recorded ledgers with one fixed source per line; no general ledger, no journal entries, no combined statement of the two stores. Every neraca shows "Selisih (harus 0)", proven 0 by tests for every recorded kind of movement. Reason: the owner asked for both versions; deriving every line from the ledgers keeps the fiscal version and the commercial version on the same recorded sales, with each correction shown. |
| 318 | [rev 3.44] **Kas in the statements is the business's cash wherever it is** (opening float + drawer movements + recorded drawer differences); a later session's float is not new money. Cash taken from the business must be recorded as Prive or Setor bank, or it stays in Kas. Reason: the drawer is counted and re-floated daily; only recorded movements change what the business owns. |
| 319 | [rev 3.44] **New money kinds** `setoran_modal`, `terima_pinjaman`, `bayar_pinjaman`, `beli_aset`, `jual_aset`, `setor_pajak` (with tax kind and masa); `kas_masuk_lain` gains `sumber` and may be on the bank account for the owner; `kas_keluar_lain` gains `utang_lama`. Added beside the twelve released kinds (nothing renamed). Reason: without them capital, loans, assets and tax payments would fall into "lain-lain" and the neraca could not balance. |
| 320 | [rev 3.44] **Fixed assets** (`aset_tetap`) with commercial straight-line depreciation and fiscal depreciation by Pasal 11 group (straight line or declining balance), computed monthly from the month of acquisition, not stored; **loans** (`pinjaman`); **opening position** (`saldo_awal_neraca`, entered before 3 Jan 2027; Modal awal is the balancing figure). |
| 321 | [rev 3.44] **Fiscal version** = commercial result + koreksi positif (non-deductible expense categories, tax penalties, commercial depreciation) + koreksi negatif (fiscal depreciation, income already finally taxed) + manual rows (`koreksi_fiskal`, append-only, pemilik or konsultan). CV: PPh badan estimate at 22% with Pasal 31E. The consultant's SPT is the filing; the app's figure is an estimate. |
| 322 | [rev 3.44] **Rekap PP 55** for Toko kedua: monthly gross turnover, cumulative, Rp 500 million untaxed (individual), 0.5% above it, paid and difference. The regime is a dated store setting (`pengaturan_pajak.rezim_pph`), because the owner's 2026 personal turnover passed Rp 4.8 billion (consultant question 2), which may put Toko kedua on the general regime from 2027 (then its fiscal version applies). Open with the consultant (12.3). |
| 323 | [rev 3.44] **Commission is an expense when the nota is sold** (accrual) and a liability until `komisi_dibayar`; ended notas reverse it. Refunds of sales before the store's first selling day (`retur_toqoo`) are "Pengembalian penjualan lama", outside the year's sales. |
| 324 | [rev 3.44] **Order of work:** L1 (before 3 Jan 2027) the money kinds, fixed assets, loans and the opening position, so the year is recorded right from its first day; L2 the expense categories with the fiscal mark (the Biaya screen pulled forward from Phase 3); L3 the commercial statements with the balance tests; L4 the fiscal version and the PP 55 recap; L5 the screens and downloads. The first yearly statements are needed after 31 Dec 2027; only L1 is due before the first selling day. |
| 325 | [rev 3.45] **L1 actions and who may record.** The six new money kinds are recorded by the pemilik only in L1 (on `laci` into today's open session, or on `rekening`): a top-up of the drawer by the owner is a `setoran_modal` the owner records from the phone; the kasir path with approval named in 8.6 (3) is deferred until asked. Actions: `catat_uang_pemilik` (setoran_modal, terima_pinjaman, bayar_pinjaman, setor_pajak), `simpan_aset_tetap` (an asset owned before the first selling day: no money row; one bought later: with its `beli_aset` row in the same action), `lepas_aset_tetap` (sold or written off; `jual_aset` row when sold for money), `simpan_pinjaman`, `simpan_saldo_awal_neraca`; `catat_kas_masuk` gains `sumber` (and `rekening` for the pemilik), `catat_kas_keluar` gains `utang_lama`. An asset's money fields can be changed only while it has no money row; `saldo_awal_neraca` rows are append-only, the latest per store counts. After review: `toko.mulai_jual` no longer moves once the store has an asset, a loan, an opening position or an owner money row (MUATAN_TIDAK_VALID {kolom: 'mulai_jual', sebab: 'keuangan_sudah_ada'}); `catat_kas_masuk` on `rekening` before `mulai_jual` is BELUM_MULAI_JUAL; a loan with a money row keeps its `tanggal` on its side of `mulai_jual` and its `saldo_awal` does not go from 0 to above 0; in `VSesiKas` the owner kinds on the drawer are summed into `kas_masuk` / `kas_keluar` so the columns still add up to `uang_seharusnya`. Ledger rows count from `mulai_jual` (8.6 point 1): no `rekening` money row before it (catat_kas_masuk, catat_kas_keluar, bayar_supplier, a purchase paid from the account), no payment of an opening receivable before it, and `mulai_jual` never moves later past a money row (MUATAN_TIDAK_VALID {sebab: 'uang_sudah_ada'}); a drawer `setor_bank` before it is practice use, outside the books. | Spec 8.6 (3) names a kasir path with approval but no action names; the owner can record top-ups and tax payments from the phone, so the narrower rule is safe for 3 Jan. |
| 326 | [rev 3.46] **A store that opens with no stock loads an empty stock batch.** The CV opens on 3 Jan 2027 with no goods of its own (the shelf goods are Toko kedua's old stock, decisions 303 to 306), but 4.6 step 4a refuses a purchase, a stock adjustment and a stock count until the store has a `batch_saldo_awal` of `jenis 'stok'`. So the CV's opening load is an empty stock batch (0 rows, total 0), loaded on purpose with `muat-saldo-awal stok --stok-nol` (the tool still refuses an empty count file, which is a mistake, not a choice). Goods the CV itself bought with a faktur pajak and still has on 31 Dec are counted on their own sheet and loaded instead. The practice sample does the same. | 4a was written when both stores opened with counted stock; found when the practice sample was changed to the real start (13 Dec 2026). |
| 327 | [rev 3.46] **Kasir cepat names its stores.** The till sells for every store the user sells in (each item belongs to its own store; a cart of two stores saves two notas), so the panel's header names them, each as a coloured label (the CV blue, any other store amber): while the cart is empty "Menjual untuk" and every selling store; once it has lines "Nota untuk" and the stores of its lines. No store switch in the panel: the store chosen in the menu does not decide where an item is sold. | Owner, 13 Dec 2026: the panel did not say which store it sells for; a first version named the menu's store, which was misleading, and the owner then asked for a switch, which would not change where items are sold. |
| 328 | [rev 3.47] **Admin role.** A fifth role `admin` (back office), a per-store membership like every role (owner, 15 Dec 2026: one admin does the CV's purchases with PO, the faktur check and the expenses, and the payroll slips of both stores, so the cashiers only sell). This reverses the 11 Dec "no new role" line of the login plan. An admin is on no till action and decides no approval, so it needs no PIN (a PIN the owner sets for a member who is admin here decides nothing in this store: `catat_coba_pin` and `putuskan_persetujuan` refuse an admin; the same person may hold another role, and need the PIN, in the other store), and asks only for the approvals of its own purchase path (decision 330). | One person does the back office; the till logins stay as they are and never see that work |
| 329 | [rev 3.47] **`toko.admin_penuh`** (boolean, default false; owner, Pengaturan toko): where it is on, an admin member does that store's purchase, faktur and expense work; where it is off, an admin member does payroll only (Phase A5). The owner turns it on for the CV; Toko kedua stays off. | Off by default, so a new membership opens nothing by itself; the same pattern as `pembelian_oleh_senior` |
| 330 | [rev 3.47] **The admin is the non-owner purchase path, as the senior with `pembelian_oleh_senior`:** `simpan_supplier` and `simpan_syarat_supplier` (owner and admin; the supplier record is both stores', so the admin adds suppliers but changes one only while no other store uses it, `PERAN_TIDAK_BOLEH {kolom: 'supplier_id', toko_lain: true}`, and its Barang K link touches only its own store's items [rev 3.47]; re-check [rev 3.47]: **a caller who is not the owner (the admin, or the senior with `pembelian_oleh_senior`) never writes the shared supplier row while another store uses the supplier**, which also counts another store's item still waiting for the supplier's name, refuses a non-owner purchase that would store the PKP answer (`PERAN_TIDAK_BOLEH {kolom: 'supplier_pkp', toko_lain: true}`), and keeps a non-owner faktur's NPWP off the record (warning `NPWP_SUPPLIER_TIDAK_DIPERBARUI`); the faktur and purchase paths lock only their own store, so a race with another store's first use at the same moment is accepted), `simpan_pembelian`, `simpan_pembagian_ongkir` and `bayar_supplier` with the owner's approval of the same kind (until an approved PO covers a purchase, Phase A4), `catat_faktur_masukan` without approval. An admin never pays with the drawer's money (`tempat 'laci'` is `PERAN_TIDAK_BOLEH {kolom: 'tempat'}`), but may link drawer cash-outs already recorded at the till (`kas_tunai`): that moves no new money, and the owner's approval covers the exact payload; `dokumen_lain_dikonfirmasi`, supplier credit, reversals, corrections and `putuskan_ppn_masukan` stay the owner's. `_minta_persetujuan` refuses an admin any kind but `pembelian`, `pembagian_ongkir`, `bayar_supplier`. | The owner keeps the money decisions; the admin prepares them |
| 331 | [rev 3.47] **Reads (8.1).** Class pembelian and class pajak add `admin` where `admin_penuh`; class laporan excludes `admin`; a new class **jual** (check field `penjual`: `this != null && this.peran != 'admin'`) guards the till's operational reads (NotaByKunci, NotaById, NotaByNomor, RiwayatHariIni, RiwayatNota, TagihanPelanggan, AntrianCetak, SesiKasAktif, PersetujuanMenunggu, NotaDitahan, PelangganById, DaftarPelanggan, LembarHitung, HitungPc). The catalogue, the price list and the approvers' names stay operasional (the admin's PO needs the items). | An admin reads no sale, customer, drawer or count |
| 332 | [rev 3.48] **Faktur check, records.** `faktur_masukan` gains `npwp_penjual` (the NPWP typed from the faktur, stored by `catat_faktur_masukan` on `diterima`, kept by the Koreksi copy), and a new append-only table `cek_faktur_masukan` (2.3.47) records each check of a standing faktur: `hasil` `cocok` or `beda`, `catatan`, `ada_selisih`. The newest check of a faktur row counts | The admin checks the CV's fakturs against the invoices (decision 328); without the typed NPWP the check cannot compare it, and an append-only record keeps who checked what |
| 333 | [rev 3.48] **The differences, one definition.** `_selisih_faktur` (4.6) gives `npwp_beda`, `selisih_dpp`/`dpp_beda`, `selisih_ppn`/`ppn_beda`, `faktur_setelah_invoice` and `ada_selisih` with the definitions of the `catat_faktur_masukan` warnings: PPN and DPP tolerance Rp 1 per purchase line (at least 1; 1 on a freight bill), DPP against `dpp_nilai_lain` (none on a freight bill), NPWP against the supplier's current NPWP with the 16-digit `'0'` + 15 form equal, a faktur dated after the invoice. The view and the action call the same helper, so it is on the writer allowlist | The screen and the database must agree on what a difference is; a second copy in the view SQL could drift |
| 334 | [rev 3.48] **Notes and a replaced faktur.** `catatan` is required on `beda`, and on `cocok` when the database sees a difference (`ALASAN_WAJIB {kolom: 'catatan'}`). Only the document's standing `diterima` row can be checked; a cancelled or replaced row gives the new code `FAKTUR_SUDAH_DIGANTI`, and a faktur received again needs a new check ("Belum dicek"). A missing or other-store row gives `DOKUMEN_TIDAK_DITEMUKAN`; a reversed document its `…_SUDAH_DIBALIK` code | A check must say why a difference is accepted; a check of an old faktur must not mark the new one checked |
| 335 | [rev 3.48] **Who checks, who reads.** `cek_faktur_masukan` is role P + A (A where `admin_penuh`; never the senior), jalur A, B, C, T, under the store lock, replay-safe. `VCekFaktur` and `CekFaktur` are class pajak (the `PpnMasukan` check, word for word): the consultant reads the check. The check is a record, not a tax decision: it changes no money, credit or PPN state (`putuskan_ppn_masukan` stays the owner's) | The back office does the checking; the tax decision stays with the owner |
| 336 | [rev 3.48] **A cancellation names its faktur; ties; NPWP one way; the 4-month window.** (a) `catat_faktur_masukan` `dibatalkan` takes an optional `faktur_masukan_id`: when given, only that faktur is cancelled, and only while it stands (`FAKTUR_SUDAH_DIGANTI {faktur_masukan_id, faktur_berlaku_id}`; a row of another store or document `DOKUMEN_TIDAK_DITEMUKAN {kolom: 'faktur_masukan_id'}`); without it (older app versions) the standing faktur is cancelled as before. (b) Two checks of the same faktur at the same instant tie on `id`, and a check is ordered by `dibuat_pada` = its transaction's start time (`ctx.waktu`), not its commit: two people checking the same faktur within a millisecond may see either one as the newest. Accepted: one admin checks. (c) The NPWP comparison of `_selisih_faktur` is one-way, as in `catat_faktur_masukan` 6a: a 16-digit faktur NPWP equals `'0'` + a 15-digit supplier NPWP, but a faktur typed with the 15-digit form against a 16-digit supplier NPWP shows as a difference; the admin may mark it `cocok` with a `catatan`. (d) The screen's period option "4 bulan terakhir" (this month and the 3 before) and the admin's home tiles counting that window, with links per tab (8.4); the consultant's menu item "Cek faktur pajak", read only | A user must not cancel a faktur they never saw (someone replaced it meanwhile); one admin checks, so a sub-millisecond tie is not worth a lock; 15 vs 16 digits is rare and a note covers it; a faktur masukan is usually still creditable within 3 periods after its own (UU PPN art. 9(9), the consultant confirms), so the tiles show what can still be acted on |

### 12.3 Open unknowns (not settled by the spike or a local check)

Each item: the working assumption, where it is settled, and the fallback. Items 3, 6 and 24 are settled by the first local emulator tests (10.4); the rest in the trial on Google (Mon 21 – Wed 23 Dec), on the shelf test (Mon 28 – Wed 30 Dec) or later as stated.

1. **Production reconcile.** Assumed: `dataconnect:sql:migrate` and `deploy` on Cloud SQL drop only what the emulator drops (CHECK, UNIQUE, FK actions). Settled by `ubah-skema.sh` (11.1). Fallback: `periksa_aturan` after every deploy and `terapkan-sql` re-applies (1.5).
2. **Route A on the real service** (Preview native SQL): the call form, the `Any` binding, `@transaction`, and whether the `SELECT` form in `_executeReturningFirst` deploys without warning. Settled by `rute.mjs`. Fallback: `AksiLangsungDml` (7.1), then route B.
3. **Route B replay-row design** (decision 24) through SQL Connect. Assumed to work from its proven parts. Settled locally by `rute-b.test.ts`, then on the real service by `rute.mjs`. Fallback: the spike's `key: kunci` slip with a second read call.
4. **Isolation level** SQL Connect uses on Cloud SQL. The design is correct under both; under REPEATABLE READ any concurrent same-store save fails with 40001 and is resent (4.2). Settled by `serentak.mjs`. Fallback if RR and the resends hurt at the counter: route C (READ COMMITTED) for `simpan_nota`.
5. **Error visibility:** whether `debugDetails` is shown in production. Diagnostics only.
6. **`@view(sql:)`** behaviour and the largest accepted `limit`. Settled by `baca.test.ts`. Fallbacks in 8.3.
7. **Claim `@auth` and sign-up off on the real project:** the claim reaches CEL as `auth.token.pos_anggota`; a self-made account is refused. Settled by `keanggotaan.mjs`.
8. **Token security and the read matrix** on the real service (the emulator accepts unsigned tokens). Settled by `keanggotaan.mjs`.
9. **App Check.** Not required in Phase 1. Settled by `app-check.mjs` in monitor mode; enforced only if the counter PC and the phones pass.
10. **Route C:** cold start and keep-warm, the IAM connector, the ~25-connection limit with `max: 2`.
11. **Live updates** on `AntrianCetak`. [rev 3.2] As for #26: they need `clientCache` in `connector.yaml` (1.2), and writes through route C or the tools send no `onMutationExecuted` signal, so the print list keeps a timed fallback (`@refresh(every: {seconds: 15})` or a poll) if `simpan_nota` moves to route C (#4).
12. **Backups:** restore on the smallest size, point-in-time recovery, the location of the logs.
13. **PIN phase:** the per-device lock-screen counter, cashier take-over by PIN (custom tokens), approval from a phone, and jalur S through the Admin SDK without impersonation (7.4; the hash format with pepper is fixed, 2.3.5). Settled by an emulator test before the PIN phase starts.
14. **Database size and read plans** from `beban.mjs`, including `EXPLAIN` on a synthetic year (8.3). Fallback: a running stock balance only if a plan misses 300 ms.
15. **Toqoo's exports (job 4, job 11):** the format of Toqoo IDs, whether the customer export has a code, and whether the sales export has nota lines and times. The replay (11.3) and the 31 Dec "sold while counting" correction need lines and times. Fallback: cashiers key the days (9A-6). [rev 3.4] **Settled for the sales export** from the owner's 2026 files: Laporan Penjualan has one row per nota line (No Invoice, Tgl Transaksi with the date only, Tgl Input with date and time, Nama SKU, Harga Jual, QTY, discounts, extra fees, Kode Retur/Inv, Nama Pelanggan; no SKU ID; columns in 4.9), so the replay and the count-day subtraction map lines by normalised name (4.9, 11.3, decision 137) and take times from Tgl Input; Laporan Stok Aktual carries the SKU ID, Nama SKU and Satuan (decision 135). The customer export is no longer used (decisions 128, 138). Toqoo IDs are kept for the record only (decision 140).
16. **Consultant answers** that can change settings before 1 Jan:
    - the rounding order;
    - per line or on the total;
    - whether ongkir is taxable and discountable;
    - store 2's PKP status;
    - the DJP goods and unit codes;
    - a Koreksi in an earlier month;
    - Q12: which books the flagged Toqoo-era returns belong to;
    - Q14: whether freight PPN may be credited (`ppn_ongkir_dikreditkan`) [rev 3].
17. **A callable without sign-in** (`tautanHitung` `buka`/`kirim`) on the real project: public invoker, CORS from the app origin, no App Check. Settled by `tautan.mjs` in the trial. Fallback: the same handler as an `onRequest` function with explicit CORS. [rev 3] Also settled there [rev 3.1, R-E8]: which address `req.rawRequest.ip` carries behind Google's front end. Fallback if it is a proxy's: the per-link throttle alone. [rev 3.10] (decision 246) The throttle key is `ipKlien`'s rightmost `X-Forwarded-For` entry; `tools/uji-coba/tautan.mjs <function URL>` confirms it on the trial project: 21 calls with a made-up code, each with another made-up leftmost entry, and the 21st must be `SIBUK`; then `--satu` from another network must not be (the key is the client's address, not a proxy's or a load balancer's shared one). One `--satu` call proves nothing alone: the throttle is per instance and there may be 2, so the call may reach the instance that never saw the 21 calls; it prints INCONCLUSIVE ("ok on this call"). The 21-call step and `--satu` are run within the same minute, 3 times; #17 is settled only if all 3 are ok. If it is not, the IP throttle keys on the entry Google's front end adds. It needs no secret; usage in docs/release-guide.md Part 2.
18. **QR scanners and WhatsApp keep the `#k=` fragment** on the shop's phones (Android camera, Google Lens, WhatsApp in-app browser). Settled on the shelf test (11.1, Mon 28 – Wed 30 Dec), with both phones and both paths (camera QR and WhatsApp), including a link opened in one browser and sent from the other [rev 3.1, R-F9], which works while `ikat_ponsel` is off (the default) and is the evidence for 12.4 #6. Fallback: the link page also accepts the code pasted into a field.
19. ~~**Fractional quantities** (a later setting): `qty_dasar × volume_m3` then has 8 decimals; `bagi_proporsional` must scale by 10^8. Not reachable in Phase 1 (`QTY_HARUS_BULAT`).~~ **Closed** [rev 3.4]: fractional quantities are allowed per item (2.1 rule 7, decision 141); `bagi_proporsional` and `bagiOngkir` take weights with 8 decimals (3.6, 3.7, decision 143), tested in both twins (10.1, 10.2).
20. **Report views on SQL Connect** (`generate_series` and window functions inside `@view(sql:)`, `VStokAkhirBulan`). Part of #6; fallback 1 of 8.3 (persisted views) applies.
21. **Report cost** over a synthetic year (budget 2 s per report query). Settled by `beban.mjs`. Fallback: a month-end snapshot table written by the Phase 3 month lock.
22. **The CV's PKP start date** (akta, NPWP and PKP still in progress, owner's note of 6 Dec). **Owner, 7 Dec: NPWP and PKP expected around mid-January 2027**, so the CV opens on 3 Jan with `pkp false` and the `pkp true` row is added from the date on the PKP confirmation. Assumed: known before Mon 28 Dec; the CV's settings rows are entered from it (3.1). **Go-live input by Wed 30 Dec** [rev 3.1, R-F3]: the date, or "not yet". If the CV is not PKP on 3 Jan, its first row is `pkp false` (a departure from consultant Q1's default, 3.1), its notas carry no PPN, its purchases' PPN is cost, and a `pkp true` row from the confirmation date switches both. **Fallback when the date becomes known after it has passed:** a back-dated row with the owner's approval while no nota is dated on or after it (3.1), with the affected purchases listed and settled by `koreksi_pembelian` or `putuskan_ppn_masukan`; once notas exist in the gap, a row from today, the notas stay as saved, and the consultant's procedure for the gap (12.6 #2) is entered as `keputusan_ppn_masukan` rows for the purchases. Nothing in the app rewrites a saved nota or purchase.
23. **Freight PPN** (consultant Q14): `ppn_ongkir_dikreditkan` stays false until answered; a later answer applies to bills dated from the new row's `berlaku_mulai`.
24. **`@unique` on a reference field** [rev 3.1, R-E18]: the spike proved type-level `@unique(fields: [...])` on scalars and references and field-level `@unique` on scalars, not a type-level `@unique` whose only field is a reference (`baris_pembelian.lapisanStok`). Assumed: it deploys with the given index name and leaves the reverse field `barisPembelians_on_lapisanStok` a list. Settled by `skema.test.ts`, the first emulator test. Fallback: a scalar `lapisanStokId: UUID! @unique(indexName: …)` beside the reference, kept equal by `_cek_baris_pembelian`.
25. **Lock time of the long actions** [rev 3.1, R-E12]: `setujui_opname` of 1,000 items within 3 s while tills sell. Settled by `beban.mjs` in the trial. Fallback: approval in item batches (4.9 "Lock time"); until measured, full counts are approved after closing.
26. **Realtime for the catalogue** [rev 3.2]. Not used in Phase 1 (8.5.2, decision 108). The trial (`katalog.mjs`, 11.1) records whether a `subscribe()` on a one-row "newest change in this store" query with `@refresh(onMutationExecuted:)` on `AksiLangsung` / `AjukanAksi` (condition: the same `toko`) fires for route A and route B saves, how fast, and whether it counts as operations. If it works, it is added in January as a trigger for the same `KatalogKasirSejak` ask (route C and the tools are still covered by the 60 s poll). Fallback: polling alone, as designed. [rev 3.2] Realtime needs `generate.javascriptSdk.clientCache` in `connector.yaml` (the server sends no updates without it) [Checked: Context7, sql-connect/realtime]; `katalog.mjs` sets it before testing. The web SDK caches only in memory [Checked: Context7, sql-connect/web-sdk], so the IndexedDB copy (8.5.1) stays the app's own. `katalog.mjs` also checks whether the `statement_timeout` role setting of decision 125 is accepted on Cloud SQL.
27. **Size and time of the catalogue download** [rev 3.2]: whether SQL Connect compresses query answers, the largest accepted `limit` (with #6), and the time of three 1,000-row `KatalogKasir` pages on the shop's connection. Assumed: under 5 s at a device's first sign-in (later sign-ins refresh the stored copy, 8.5.1). [rev 3.2] Also the byte size of `impor_barang` parts made from the owner's real Barang file and Toqoo's export (4.5, estimated about 415 KB plus 85 KB in all [Not measured]). Settled by `katalog.mjs`. Fallback: fewer fields in the full load (`kategori`, `tebalMm`, `ukuranLembar` only on the item's first unit row) or smaller pages.
28. **Old supplier debts in the app (`utang_awal`)** [rev 3.3]. Not designed in Phase 1 until consultant Q11 says whose books the old store's 2026 supplier debts belong to. Assumed: a record mirroring `piutang_awal` (store, supplier, nomor nota supplier, tanggal, jatuh tempo, jumlah, batch), loaded from sheet Utang lama (templat-barang version 4) through `muat_saldo_awal`, paid through `bayar_supplier`, and shown in Laporan piutang dan hutang (8.4). It would also hold store 2's January 2027 bills received in Toqoo and unpaid at its load, in TOKO2 (4.8). Settled by Q11. Until then: rule 4.8 (`kas_keluar_lain` with `utang_supplier_lama`, the sheet kept as the owner's list).
29. **`SET ROLE cloudsqlsuperuser` from the deploy login** [rev 3.8]. Assumed: firebase-tools' setup grants `cloudsqlsuperuser` to `firebaseowner_posdb_public` and the owner role to the deploying IAM user (firebase-tools 15.38.1 `gcp/cloudsql/permissions.js`, `permissionsSetup.js`), both with the SET option PG 16 gives by default, so the setup step may create `pos_peran_fungsi`. Settled by the first practice release. Fallback: the owner runs the step's statements once in Cloud SQL Studio as `postgres` (the agent sends them), and the step then finds the role.
30. **Role settings on Cloud SQL** [rev 3.8]: whether `cloudsqlsuperuser` may `ALTER ROLE … SET` on IAM logins it did not create (PG 16 asks for ADMIN on the role). Settled by the first practice release (a warning in the run when refused). Fallback: 8.2's `SET LOCAL` in `_proses_aksi`.
31. **Non-interactive functions deploy** [rev 3.8]: whether firebase-tools 15.38.1 deploys the first 2nd-gen functions non-interactively without `--force` (the Artifact Registry cleanup policy question, the public invoker under the organization's rules) [Not checked]. Settled by the first practice release. Fallback: the cleanup policy set once with `firebase functions:artifacts:setpolicy`, and the organization override of job 2 if the invoker is refused.

### 12.4 Questions for the owner from the module design [rev 3]

Asked with the rev 3 table review (proposal section 1 item 5: "say yes or change … by Sat 12 Dec"). The default in **bold** is built until answered.

1. **A freight bill that covers goods of both stores** is refused, because the stores are two legal entities. **Default: the ekspedisi bills each store separately; until it does, the bill is not entered** (the goods are already in stock at their purchase cost; the freight is added to their cost when the separate bills come, as late freight). The owner never splits one bill on paper [rev 3.1, review R-F1: splitting one entity's bill would book part of it, and its PPN, in the other store]. If the ekspedisi refuses, tell me; the consultant is asked (12.6 #1).
2. **A faktur masukan that never arrives** for a creditable purchase: **default: the cost stays the price before PPN, the purchase is listed "menunggu faktur" in Laporan pembelian (and "perlu keputusan" after 60 days), and when the consultant decides the PPN cannot be credited, you record that decision ("PPN dibebankan") and the PPN becomes a cost on that day** [rev 3.1: the decision now has its own record, `keputusan_ppn_masukan`].
3. **A purchase is posted on the day it is entered**, not the day the goods arrived (the arrival date is kept). **Default: yes**; goods sold before entry go below zero with a warning and are settled at entry.
4. **Supplier terms per store**: the sheet has one Tempo column for both stores. **Default: the sheet's days for both; a different number for one store is typed in the app.**
5. **An overpayment** (a paid purchase reversed, or corrected to a smaller amount) stays as a **credit with that supplier, used against its next bill**. Should the app also record money paid back by the supplier? **Default: not until you say how it happens (cash or transfer).**
6. **Should a count link work only on the first phone that opens it?** With that, a forwarded link is useless, but a counter whose phone browser is cleared, or who opens the QR code in the camera and then the WhatsApp link, is locked out and needs a new link in the middle of the count. **Default (changed in rev 3.1): no.** Anyone holding the link can send its one count, as the proposal says; the screen shows when a count was sent from a different phone than the one that opened it, and you can reject it by withdrawing the link. You can still tick "hanya ponsel pertama" on any link. The shelf test (28–30 Dec) tries both ways.
7. **A link expires at the end of the day it was made** (WIB), unless you choose earlier. **Default: end of day.**
8. **One open count per store at a time.** **Default: yes.**
9. **An item counted in two areas at different times while the shop sells.** The two counts are added up and compared with the system stock at the later time. If some of it was sold from the area counted first, between the two times, the count is too high by what was sold. Example: 10 counted in rack A at 10:00, 2 sold from rack A at 10:30, 5 counted in the store room at 11:00: the shelves hold 13, the counts add up to 15, the system has 13 at 11:00, so the app would post +2 that are not there. (Comparing at the earlier time is wrong the other way when the sale came from the store room.) **Default: compare at the later time, and the review screen marks every such item "terjual di antara" with the quantity, and offers a recount link for it before you approve.** Counting one item's areas close together avoids it.
10. **Goods found in a count** (more than the system) enter at the item's latest cost. **Default: yes.**
11. **Laporan pengeluaran for cashiers:** **default (changed in rev 3.1): the CV's cashiers see only the drawer's cash-out entries they already see in the daily closing (biaya, pembelian tunai, pengembalian, komisi, kas keluar lain); supplier payments, prive and everything from the bank account are yours only**; store 2's report is yours only. Say if the cashiers should see none of it.
12. **Cash-out and bank-out from the bank account** are entered by you only. **Default: yes.**
13. **Laporan stok for a past date** is given at month ends only (today's is always there). **Default: yes.**
14. **A late freight bill** changes stock value and HPP on the day it is entered; earlier months are not changed. **Default: yes.**
15. **Purchase prices are typed per line, net of any supplier discount;** there is no discount field on the whole invoice. **Default: yes**; an invoice discount is spread over the lines by hand.
16. **The CV's PKP start date.** The akta, NPWP and PKP are still in progress. **Default: the CV's settings say "not PKP" until you send the date on its PKP confirmation**; from that date its notas carry PPN and its purchases' PPN is no longer cost. This changes the consultant's earlier default ("PPN from 1 Jan 2027"): while the CV is not PKP its notas show no PPN and no "harga sudah termasuk PPN", it cannot give a Faktur pajak nota, and the paper nota book you order on Tue 15 Dec must not carry "Harga sudah termasuk PPN" (the stamp is added once PKP is confirmed). Please send the date as soon as you have it, and **by Wed 30 Dec at the latest, or tell me "not yet"**. If the date arrives later and lies in the past, the app can apply it to purchases only while no nota has been made since that date; otherwise the consultant tells us what to do about the notas in between (12.6 #2).
17. **One supplier invoice per store.** An invoice addressed to the CV with goods that belong to store 2 cannot be entered, neither as one purchase nor split into two (one legal entity's invoice, and its PPN, would be booked partly in the other's books) [rev 3.1, review R-F1]. **Default: the supplier reissues it as one invoice per store; until then it is not entered, and the goods sell below zero with a provisional cost and are settled when the right invoice is entered.** The app refuses the same supplier's invoice number in the second store; if two different invoices really share a number, you confirm it once. The consultant is asked how such a mixed invoice is handled (12.6 #1).
18. **A supplier whose PKP status is unknown** is asked once, at its first purchase, and the answer is saved on the supplier. **Default: yes.**
19. **Reversing a purchase that has a freight bill** needs the freight bill reversed first and split again. **Default: yes.**
20. **The senior cashier and purchases (9B-24).** **Default: only you enter purchases and pay suppliers.** If you name the senior cashier (a setting per store), they enter purchases, freight bills and payments and you approve each one with your PIN or from your phone before it is saved; the senior then **sees purchase prices, freight and what each store owes suppliers**, but never stock value or margin [rev 3.1, review R-F4].
21. **The consultant and input PPN.** **Default: the consultant's read-only account sees the list of supplier tax invoices (faktur masukan: number, date, DPP, PPN, received or not), but not cost, freight or stock value** [rev 3.1, review R-F12]. Say if the consultant should not see it.
22. **Purchases before a store's opening load are not entered in the app.** Goods bought for the stores before 1 Jan go into Toqoo and arrive in the app with the stock count and load (the CV's and, [rev 3.14, decision 284] store 2's, on Fri 1 Jan; before: store 2 bought in Toqoo until its load on Sun 31 Jan). **Default: yes** [rev 3.1, review R-F8].

### 12.5 Points for the owner from the cashier core (the default is used until answered)

1. `batas_ongkir_bebas` default **Rp 500,000** (decision 42); any delivery fee above it needs approval.
2. A registered customer without tempo terms can still pay part now and part later only through a tempo approval due the same day (decision 41); this is how 9A-5 "Tempo with two payments" works for customers the owner has not given terms.
3. ~~Merged Toqoo items load at the qty-weighted average Harga Modal (decision 47); the load report lists each merge.~~ [rev 3.4] Superseded: the cost is the Harga modal the owner types in the item file (decision 136); see #13.
4. [rev 3.14, decision 284] Store 2 is loaded with the CV on 1 Jan, so it can be emptied and reloaded together with the CV until the first nota dated in 2027 (11.2); before: its 31 Jan load could not be emptied, because CV notas existed by then.
5. If the 1 Jan load does not reconcile by 18:00, the test nota is made on Sat 2 Jan and is dated 2 Jan (11.2 step 5.4).
6. [rev 3.2] **Favourites and recents are kept per cashier on each device** (8.5.4): starred items on the counter PC do not appear on a phone. Say if they must follow the cashier everywhere (that needs a small table, from January).
7. [rev 3.2] **Words that mean the same item** (8.5.3): the search already treats triplek / tripleks / triplex / plywood / multiplek / multipleks / multiplex / multi, plafon / plafond / plavon, gypsum / gipsum, lis / list, sekrup / skrup / screw, engsel / hinge, thinner / tiner, papan / board, bungkus / bks, mirror / miror / cermin, silikon / silikone / silicone / silicon, and the units inch / inci / dim, mm / mili and cm / senti as the same word [rev 3.4: multi, bks, the mirror and silikon groups added from the 7 Dec review of your item list]. Send other pairs your cashiers use.
8. [rev 3.2] **Adding an item that is already in the cart** adds to that line's quantity instead of making a second line (8.5.5).
9. [rev 3.2] **Searching by the old Toqoo name** needs Toqoo's product export with each product's ID and name (job 4); until it is loaded, the search uses the new name and the code. [rev 3.4] The export is **Laporan Stok Aktual** (Persediaan → Stok Aktual, both stores' branches); only its ID/Kode SKU and Nama SKU are used, and Toqoo IDs are no longer searched (decisions 135, 140).
10. [rev 3.2] **Best sellers first?** When two items match the typed words equally well (for example "putih hpl": plain white HPL and "HPL Postforming Putih"), the search could put the store's best sellers first. That needs each item's sales count on the cashiers' devices (a number, not a price or cost). **Default: no**; ties go by each cashier's own use on that device, then by name. Say if best sellers should come first.
11. [rev 3.4] **Discount without approval up to 10 %** (decision 144): a cashier may give a nota discount without asking when it is at most Rp `batas_diskon_bebas` **or** at most 10 % of the goods (before discount, the delivery fee not counted); above both it needs your approval. Default **10 %**, changeable on the Pengaturan screen (0 turns the percentage off). Say if the percentage should be different, or off.
12. [rev 3.4] **One-tap delivery fee Rp 30.000** (decision 145): 605 of the 693 delivery fees in the 2026 sales were exactly Rp 30.000, so Kasir gets a button "Ongkir Rp 30.000" beside the typed fee. Default **Rp 30.000**, changeable on the Pengaturan screen (0 hides the button). Say if another amount is more common.
13. [rev 3.4] **What Harga modal means** in the item file (decision 136): **default: the price on the supplier's price list for that unit, including PPN when the supplier adds PPN, without freight** (freight is added to cost later by the freight split, 3.7). Say if your price lists are already net of a discount you always get, or if PPN should be left out.
14. [rev 3.6] **An approval is for one entry** (decisions 176–177): an approval for a discount, a manual price, a cheaper tier, a delivery fee or tempo over the limit allows exactly what the approver saw (that discount or less, that price or more, that tier, that fee or less, that customer), and a Koreksi or Batalkan approval only for the nota it was asked for. Say if an approval should allow more.
15. [rev 3.6] **A senior's own approvals** (decision 178): a kasir_senior cannot approve their own Batalkan of a nota on which anything was paid (cash or transfer, also a corrected nota), nor their own Koreksi that gives money back; you (or another senior) must approve those. Default as stated; say if a senior may approve their own refund by transfer.
16. [rev 3.6] **Correcting an overdue tempo nota** (decision 179): a Koreksi that keeps tempo on a nota already past its due date needs a tempo approval (with your reason), because the corrected nota gets a new due date. Say if a correction should instead keep the old due date (that needs the row rule `jatuh_tempo ≥ tanggal` relaxed for replacements).
17. [rev 3.7] **An approval is for one sale** (decision 182): an approval asked while ringing up a sale is used only on that sale and for that customer; if the cashier changes the customer, starts a new sale or resumes a held one, the approval is asked again. Say if changing the customer should keep it.

### 12.6 Questions to add to the consultant page [rev 3.1]

[rev 3.2] Now on the consultant page (version 7 Dec) as numbers 27 (#1), 26 (#2), 28 (#3) and 29 (#4); the page has no answer deadlines (the owner's decision of 7 Dec: the whole form is answered at once). The default holds until answered.
1. **A supplier invoice or freight bill addressed to one entity that lists goods of both stores** (CV and the owner's personal store). May it be split between the two books, or must the supplier reissue it per entity? Default: reissued per entity; not entered until then (12.4 #1, #17).
2. **The CV's PKP takes effect on a date that is already past when the confirmation arrives.** What happens to notas made in between without PPN (same rupiah, 9A-7), and may the input PPN of purchases in between be credited? Default: the notas stay as saved; the purchases' PPN stays cost until the consultant says otherwise, then a dated decision row credits it (3.1, 2.3.46).
3. **A faktur masukan dated before the CV's PKP date, for goods invoiced after it (or the reverse).** Creditable or not? Default: flagged "perlu keputusan", decided case by case (2.3.33).
4. **A faktur masukan that never arrives.** How is its PPN recorded, and from when? Default: the consultant decides per purchase; flagged "perlu keputusan" after 60 days; if decided not creditable, the PPN becomes cost on the date the decision is recorded (12.4 #2).

[rev 3.4] **A correction the owner gives the consultant** (not a new question; the consultant page and its files are not edited here): Q10's interim assumption, "harga modal dari aplikasi kasir lama" (the opening stock valued at the old cashier app's cost), is outdated. The opening stock is the 31 Dec count valued at the Harga modal the owner takes from the suppliers' price lists (decision 136; 12.5 #13 for what the figure includes). The owner tells the consultant with the answers to the page, so the consultant's answer to Q10 rests on the right source.

---

## Appendix A. Codes and Indonesian messages (`pesan_kode()` ≡ `PESAN_KODE`)

| Code | Pesan |
|---|---|
| `OK` | Berhasil disimpan |
| `MUATAN_TIDAK_VALID` | Data permintaan tidak lengkap atau salah |
| `MUATAN_TERLALU_BESAR` | Data permintaan terlalu besar |
| `VERSI_MUATAN_TIDAK_DIDUKUNG` | Versi aplikasi tidak cocok, muat ulang aplikasi |
| `AKSI_TIDAK_DIKENAL` | Aksi tidak dikenal |
| `AKSI_BELUM_TERSEDIA` | Fitur ini belum tersedia |
| `JALUR_TIDAK_BOLEH` | Aksi ini tidak boleh lewat jalur ini |
| `KUNCI_SUDAH_DIPAKAI` | Kunci permintaan sudah dipakai untuk data lain |
| `TOKO_TIDAK_DIKENAL` | Toko tidak dikenal |
| `TOKO_NONAKTIF` | Toko tidak aktif |
| `PENGGUNA_TIDAK_DIKENAL` | Pengguna tidak dikenal atau tidak aktif |
| `BUKAN_ANGGOTA` | Pengguna bukan anggota toko ini |
| `PERAN_TIDAK_BOLEH` | Peran Anda tidak boleh melakukan ini |
| `BENTROK_DATA` | Data bentrok, coba lagi |
| `ATURAN_DILANGGAR` | Aturan data dilanggar, laporkan kode ini |
| `SIBUK` | Sistem sibuk, coba lagi |
| `GALAT_SISTEM` | Galat sistem, laporkan kode ini |
| `BELUM_MULAI_JUAL` | Toko ini belum mulai berjualan di aplikasi |
| `PENGATURAN_PAJAK_TIDAK_ADA` | Pengaturan pajak toko belum ada |
| `PENGATURAN_PAJAK_TIDAK_DIDUKUNG` | Pengaturan pajak ini belum didukung |
| `TANGGAL_BERLAKU_LAMPAU` | Tanggal berlaku tidak boleh lampau |
| `PELANGGAN_TIDAK_DITEMUKAN` | Pelanggan tidak ditemukan |
| `PELANGGAN_NONAKTIF` | Pelanggan tidak aktif |
| `FAKTUR_TOKO_NON_PKP` | Toko ini bukan PKP, tidak bisa Faktur pajak |
| `FAKTUR_PERLU_PELANGGAN` | Faktur pajak perlu pelanggan terdaftar, bukan Umum |
| `FAKTUR_IDENTITAS_KURANG` | Faktur pajak perlu NPWP atau NIK 16 digit |
| `FAKTUR_ALAMAT_KURANG` | Faktur pajak perlu alamat pelanggan |
| `PERSETUJUAN_BELUM_DIDUKUNG` | Persetujuan belum tersedia di versi ini |
| `BARIS_KOSONG` | Keranjang kosong |
| `BARIS_TERLALU_BANYAK` | Baris terlalu banyak, maksimal 150 |
| `BARANG_TIDAK_DITEMUKAN` | Barang tidak ditemukan |
| `BARANG_TOKO_LAIN` | Barang ini milik toko lain |
| `BARANG_NONAKTIF` | Barang tidak aktif |
| `SATUAN_TIDAK_VALID` | Satuan jual tidak valid |
| `QTY_TIDAK_VALID` | Jumlah barang tidak valid |
| `QTY_HARUS_BULAT` | Jumlah harus bilangan bulat |
| `QTY_PECAHAN_TIDAK_VALID` [rev 3.4] | Pecahan paling kecil 0,1 (satu angka di belakang koma) |
| `HARGA_TIDAK_ADA` | Harga barang belum diisi |
| `HARGA_TIDAK_VALID` | Harga tidak valid |
| `HARGA_MANUAL_PERLU_PERSETUJUAN` | Harga manual perlu persetujuan |
| `TINGKAT_PERLU_PERSETUJUAN` | Tingkat harga lebih murah perlu persetujuan |
| `DISKON_TIDAK_VALID` | Diskon tidak valid |
| `DISKON_PERLU_PERSETUJUAN` | Diskon perlu persetujuan |
| `ONGKIR_TIDAK_VALID` | Ongkos kirim tidak valid |
| `ONGKIR_PERLU_PERSETUJUAN` | Ongkos kirim di atas batas perlu persetujuan |
| `TOTAL_TIDAK_VALID` | Total nota harus lebih dari nol |
| `PECAHAN_NEGATIF` | Pajak per baris jadi negatif, pisahkan nota ini |
| `HARGA_BERUBAH` | Harga berubah, muat ulang |
| `BAYAR_CAMPUR_BELUM` | Satu nota hanya satu cara bayar |
| `METODE_TIDAK_AKTIF` | Cara bayar ini tidak aktif di toko ini |
| `BAYAR_TIDAK_SAMA_TOTAL` | Jumlah bayar tidak sama dengan total |
| `UANG_KURANG` | Uang diterima kurang dari jumlah |
| `SESI_KAS_BELUM_DIBUKA` | Laci belum dibuka |
| `SESI_KAS_HARI_LALU` | Laci hari sebelumnya belum ditutup |
| `TEMPO_PERLU_PELANGGAN` | Tempo perlu pelanggan terdaftar |
| `TEMPO_TIDAK_DIIZINKAN` | Pelanggan ini tidak boleh tempo di toko ini |
| `TEMPO_JATUH_TEMPO` | Pelanggan punya tagihan lewat jatuh tempo, perlu persetujuan |
| `TEMPO_LEWAT_LIMIT` | Tempo melebihi limit, perlu persetujuan |
| `KOMISI_PENERIMA_TIDAK_VALID` | Penerima komisi tidak valid |
| `KOMISI_TIDAK_VALID` | Jumlah komisi tidak valid |
| `STOK_TIDAK_CUKUP` | Stok tidak cukup |
| `KEMBARAN_MASIH_ADA` [rev 3.31] | Stok lama barang ini masih ada; jual stok lama dulu |
| `HARGA_STANDAR_DIPAKAI` (warning) | Harga Standar dipakai, tingkat ini belum ada harga |
| `STOK_MINUS` (warning) | Terjual di bawah nol, biaya sementara |
| `BIAYA_TIDAK_DIKETAHUI` (warning) | Biaya barang belum diketahui |
| `TEMPO_JATUH_TEMPO_TOKO_LAIN` (warning) | Pelanggan punya tagihan lewat jatuh tempo di toko lain |
| `MODAL_BERBEDA` (warning) | Modal awal berbeda dari biasanya |
| `SESI_SUDAH_DIBUKA` | Laci toko ini sudah dibuka |
| `SESI_TIDAK_DITEMUKAN` | Sesi kas tidak ditemukan |
| `SESI_SUDAH_DITUTUP` | Sesi kas sudah ditutup |
| `SESI_SUDAH_PERNAH_ADA` | Toko ini sudah pernah membuka laci |
| `KAS_KELUAR_PERLU_PERSETUJUAN` | Kas keluar di atas batas perlu persetujuan |
| `ALASAN_WAJIB` | Alasan wajib diisi |
| `TAGIHAN_TIDAK_DITEMUKAN` | Tagihan tidak ditemukan |
| `TAGIHAN_SUDAH_LUNAS` | Tagihan sudah lunas |
| `BAYAR_LEBIH_DARI_SISA` | Pembayaran melebihi sisa tagihan |
| `NOTA_TIDAK_DITEMUKAN` | Nota tidak ditemukan |
| `NOTA_SUDAH_BERAKHIR` | Nota sudah diganti atau dibatalkan |
| `NOTA_BUKAN_FAKTUR` | Nota ini bukan Faktur pajak |
| `KOREKSI_SELISIH_TIDAK_VALID` | Selisih koreksi tidak cocok, periksa cara bayar selisih |
| `PENGEMBALIAN_WAJIB` | Pilih cara pengembalian uang |
| `NOTA_DITAHAN_TIDAK_DITEMUKAN` | Nota tahan tidak ditemukan |
| `NOTA_DITAHAN_SUDAH_SELESAI` | Nota tahan sudah dilanjutkan atau dibuang |
| `DOKUMEN_TIDAK_DITEMUKAN` | Dokumen tidak ditemukan |
| `ANTRIAN_TIDAK_DITEMUKAN` | Antrian cetak tidak ditemukan |
| `ANTRIAN_SUDAH_SELESAI` | Antrian cetak sudah selesai |
| `PERSETUJUAN_TIDAK_DITEMUKAN` | Permintaan persetujuan tidak ditemukan |
| `PERSETUJUAN_BELUM_DIPUTUSKAN` | Persetujuan belum diputuskan |
| `PERSETUJUAN_DITOLAK` | Persetujuan ditolak |
| `PERSETUJUAN_KEDALUWARSA` | Permintaan persetujuan sudah kedaluwarsa |
| `PERSETUJUAN_SUDAH_DIPUTUSKAN` | Permintaan ini sudah diputuskan |
| `PERSETUJUAN_SUDAH_DIPAKAI` | Persetujuan ini sudah dipakai |
| `PERSETUJUAN_TIDAK_COCOK` | Persetujuan tidak cocok dengan permintaan ini |
| `BATAS_PERSETUJUAN_LEWAT` | Di atas batas Kasir Senior, perlu Pemilik |
| `PERSETUJUAN_SENDIRI_DILARANG` | Tidak boleh menyetujui permintaan sendiri |
| `NOMOR_KERTAS_SUDAH_ADA` | Nomor nota kertas sudah dimasukkan |
| `TANGGAL_KERTAS_TIDAK_VALID` | Tanggal nota kertas tidak valid |
| `BATCH_SUDAH_DIMUAT` | Batch ini sudah pernah dimuat |
| `TOTAL_KONTROL_BEDA` | Total kontrol tidak cocok dengan isi berkas |
| `BARIS_TIDAK_VALID` | Ada baris berkas yang tidak valid |
| `AWALAN_SUDAH_DIPAKAI` | Awalan nota sudah dipakai toko lain |
| `KODE_SUDAH_DIPAKAI` | Kode sudah dipakai |
| `SATUAN_DASAR_WAJIB_ISI_1` | Satuan dasar harus isi 1 |
| `SATUAN_DASAR_TERKUNCI` | Satuan dasar tidak bisa diubah, sudah ada mutasi stok |
| `HARGA_STANDAR_WAJIB` | Harga Standar wajib diisi |
| `IMPOR_ADA_GALAT` | Impor dibatalkan, ada baris yang salah |
| `BARIS_CONTOH` | Baris contoh (CONTOH), hapus seluruh baris |
| `KODE_TOQOO_GANDA` | ID Toqoo dipakai lebih dari sekali |
| ~~`NAMA_TOQOO_GANDA`~~ | Removed [rev 3.4, decision 139]: customers carry no Toqoo name |
| `TOKO_TIDAK_BOLEH_BERUBAH` | Toko pemilik barang tidak boleh diubah |
| `KEMBARAN_TIDAK_VALID` [rev 3.28] | Barang kembaran tidak valid |
| `PECAHAN_KOSONG_TETAP` (warning) [rev 3.4 review] | Barang meter: kolom Boleh dijual pecahan kosong, tetap Tidak; isi Ya untuk mengubah |
| `IDENTITAS_TIDAK_VALID` | Nomor identitas tidak valid |
| `UBAH_KHUSUS_PEMILIK` | Perubahan ini khusus Pemilik |
| `PEMILIK_TERAKHIR` | Tidak bisa mencabut Pemilik terakhir |
| `KERANJANG_TIDAK_VALID` | Keranjang dua toko tidak valid |
| `SUPPLIER_TIDAK_DITEMUKAN` | Supplier tidak ditemukan |
| `SUPPLIER_NONAKTIF` | Supplier tidak aktif |
| `NAMA_SUPPLIER_SUDAH_ADA` | Nama supplier sudah dipakai |
| `NAMA_SUPPLIER_GANDA` | Nama supplier dua kali di berkas |
| `NAMA_SUPPLIER_MIRIP` (warning) | Ada supplier dengan nama yang hampir sama, periksa lagi |
| `NPWP_TIDAK_VALID` | NPWP harus 15 atau 16 digit angka |
| `NPWP_SEBAGAI_ANGKA` | NPWP tersimpan sebagai angka, ketik ulang sebagai teks |
| `NPWP_15_DIGIT` (warning) | NPWP 15 digit disimpan apa adanya |
| `SUPPLIER_PKP_BELUM_DIKETAHUI` | Status PKP supplier belum diisi |
| `SUPPLIER_BUKAN_EKSPEDISI` | Supplier ini bukan ekspedisi |
| `PEMBELIAN_GANDA` | Nota supplier ini sudah pernah dimasukkan |
| `PEMBELIAN_TIDAK_DITEMUKAN` | Pembelian tidak ditemukan |
| `PEMBELIAN_SUDAH_DIBALIK` | Pembelian ini sudah dibatalkan atau dikoreksi |
| `PEMBELIAN_ADA_ONGKIR` | Batalkan dulu pembagian ongkir pada pembelian ini |
| `PEMBELIAN_TUNAI_BELUM_DIBAYAR` (warning) | Pembelian tunai belum dikaitkan dengan pembayaran |
| `KOREKSI_SUPPLIER_BEDA` | Pembelian pengganti harus dari supplier yang sama |
| `TANGGAL_DOKUMEN_TIDAK_VALID` | Tanggal dokumen tidak valid |
| `TOTAL_BEDA` | Total berbeda dengan layar, periksa lagi |
| `FAKTUR_SUDAH_DITERIMA` | Faktur pajak untuk dokumen ini sudah dicatat |
| `FAKTUR_BELUM_DITERIMA` | Belum ada faktur pajak yang dicatat |
| `FAKTUR_SUPPLIER_NON_PKP` | Supplier bukan PKP, tidak ada faktur pajak |
| `PPN_FAKTUR_BEDA` (warning) | PPN di faktur berbeda dengan hitungan pembelian |
| `ONGKIR_TOKO_LAIN` | Ongkir hanya boleh dibagi ke barang toko yang sama |
| `ONGKIR_NOL` (warning) | Bagian ongkir baris ini nol |
| `TAGIHAN_ONGKIR_GANDA` | Tagihan ongkir ini sudah pernah dimasukkan |
| `VOLUME_BARANG_KOSONG` | Volume barang belum diisi |
| `PEMBAGIAN_ONGKIR_TIDAK_DITEMUKAN` | Pembagian ongkir tidak ditemukan |
| `PEMBAGIAN_ONGKIR_SUDAH_DIBALIK` | Pembagian ongkir ini sudah dibatalkan |
| `STOK_MINUS_DISELESAIKAN` (warning) | Stok minus diselesaikan dengan harga beli ini |
| `KAS_BUKAN_PEMBELIAN_TUNAI` | Kas keluar ini bukan pembelian tunai |
| `KAS_SUDAH_DIKAITKAN` | Kas keluar ini sudah dikaitkan |
| `BAYAR_ALOKASI_TIDAK_SAMA` | Jumlah bayar tidak sama dengan pembagiannya |
| `KREDIT_TIDAK_CUKUP` | Saldo lebih bayar tidak cukup |
| `LEBIH_BAYAR_SUPPLIER` (warning) | Pembayaran lebih dari tagihan; sisanya menjadi saldo supplier |
| `PEMBAYARAN_SUPPLIER_TIDAK_DITEMUKAN` | Pembayaran supplier tidak ditemukan |
| `PEMBAYARAN_SUPPLIER_SUDAH_DIBALIK` | Pembayaran supplier ini sudah dibatalkan |
| `JENIS_KAS_TIDAK_BOLEH` | Jenis kas ini tidak boleh dicatat di sini |
| `JENIS_TIDAK_BOLEH_DI_REKENING` | Jenis ini tidak boleh dicatat dari rekening |
| `OPNAME_MASIH_TERBUKA` | Masih ada stok opname yang terbuka di toko ini |
| `OPNAME_TIDAK_DITEMUKAN` | Stok opname tidak ditemukan |
| `OPNAME_TIDAK_TERBUKA` | Stok opname ini tidak sedang dibuka |
| `OPNAME_BELUM_DITUTUP` | Tutup penghitungan dulu sebelum disetujui |
| `OPNAME_SUDAH_SELESAI` | Stok opname ini sudah disetujui atau dibatalkan |
| `OPNAME_BELUM_LENGKAP` | Ada barang berstok yang belum dihitung |
| `OPNAME_AWAL_ADA_STOK` | Hitung awal hanya untuk toko yang belum punya stok |
| `OPNAME_KOSONG` | Belum ada hitungan yang masuk |
| `OPNAME_AREA_BELUM_DIHITUNG` [rev 3.10] | Ada area yang belum dihitung. Hitung dulu, atau tandai area kosong bila memang tidak ada barangnya |
| `AREA_TIDAK_VALID` | Area tidak valid |
| `TAUTAN_AREA_BENTROK` | Area ini sudah ada di tautan hitung lain |
| `TAUTAN_TERLALU_BANYAK` | Tautan hitung terlalu banyak |
| `TAUTAN_TIDAK_DITEMUKAN` | Tautan hitung tidak ditemukan |
| `TAUTAN_SUDAH_DITARIK` | Tautan hitung sudah ditarik |
| `TAUTAN_TIDAK_BERLAKU` | Tautan hitung tidak berlaku |
| `TAUTAN_KEDALUWARSA` | Tautan hitung sudah kedaluwarsa, minta tautan baru |
| `TAUTAN_SUDAH_DIPAKAI` | Hitungan dari tautan ini sudah terkirim |
| `TAUTAN_PERANGKAT_LAIN` | Tautan ini sudah dibuka di ponsel lain |
| `BARIS_HITUNG_TERLALU_BANYAK` | Terlalu banyak baris dalam satu kiriman |
| `BARIS_HITUNG_AREA_LAIN` | Area baris tidak ada di tautan ini |
| `WAKTU_PONSEL_DISESUAIKAN` (warning) | Jam ponsel tidak cocok, waktu disesuaikan |
| `PEMBALIKAN_SETELAH_HITUNG` (warning) [rev 3.10] | Ada pembatalan, koreksi atau pembelian yang dicatat setelah barang dihitung; periksa selisihnya |
| `KATEGORI_SUDAH_ADA` | Nama kategori sudah dipakai |
| `KATEGORI_TIDAK_DITEMUKAN` | Kategori tidak ditemukan atau tidak aktif |
| `MUTASI_BUKAN_BIAYA` | Hanya biaya atau kas keluar lain yang diberi kategori |
| `DOKUMEN_ADA_DI_TOKO_LAIN` [rev 3.1] | Nomor dokumen ini sudah dicatat di toko lain. Satu dokumen hanya untuk satu toko; kalau benar ini dokumen lain, centang konfirmasi |
| `STOK_AWAL_BELUM_DIMUAT` [rev 3.1] | Stok awal toko ini belum dimuat. Muat hitungan stok awal dulu |
| `SUPPLIER_PKP_BERUBAH` [rev 3.1] | Status PKP supplier baru saja diisi dengan jawaban lain, muat ulang data supplier |
| `PKP_TANGGAL_BEDA` (warning) [rev 3.1] | Status PKP toko pada tanggal faktur berbeda dengan tanggal pembelian; pemilik perlu memutuskan PPN masukan |
| `NPWP_SUPPLIER_DIPERBARUI` (warning) [rev 3.1] | NPWP supplier diisi dari faktur pajak ini |
| `NPWP_SUPPLIER_TIDAK_DIPERBARUI` (warning) [rev 3.47] (decision 330) | NPWP dari faktur tidak disimpan ke supplier karena supplier ini juga dipakai toko lain. Pemilik dapat mengisinya di halaman Supplier. |
| `NPWP_FAKTUR_BEDA` (warning) [rev 3.1] | NPWP di faktur pajak berbeda dengan NPWP supplier |
| `PENGATURAN_SURUT_TIDAK_BOLEH` [rev 3.1] | Pengaturan pajak berlaku surut tidak boleh: sudah ada nota pada atau setelah tanggal itu, atau belum ada persetujuan pemilik |
| `KEPUTUSAN_PPN_SUDAH_ADA` [rev 3.1] | Dokumen ini sudah punya keputusan PPN masukan. Batalkan dulu keputusan lama |
| `KEPUTUSAN_PPN_TIDAK_SESUAI` [rev 3.1] | Keputusan PPN ini tidak sesuai dengan status dokumen |
| `KEPUTUSAN_TIDAK_DITEMUKAN` [rev 3.1] | Keputusan PPN tidak ditemukan atau sudah dibatalkan |
| `PEMBAYARAN_SUDAH_DIPINDAH` [rev 3.1] | Saldo dari pembayaran ini sudah dipakai untuk tagihan lain. Tentukan tagihan yang ditarik |
| `TARIK_TIDAK_SAMA` [rev 3.1] | Jumlah yang ditarik tidak sama dengan saldo yang sudah dipakai |
| `TARIK_LEBIH_DARI_KREDIT` [rev 3.1] | Jumlah yang ditarik lebih dari pemakaian saldo pada tagihan itu |
| `PINJAMAN_TIDAK_DITEMUKAN` [rev 3.45] | Pinjaman tidak ditemukan |
| `PINJAMAN_SUDAH_LUNAS` [rev 3.45] | Pinjaman ini sudah ditandai lunas |
| `PINJAMAN_LEBIH_BAYAR` [rev 3.45] | Pembayaran melebihi sisa pinjaman |
| `PINJAMAN_BELUM_LUNAS` [rev 3.45] | Sisa pinjaman belum nol, belum bisa ditandai lunas |
| `ASET_TIDAK_DITEMUKAN` [rev 3.45] | Aset tetap tidak ditemukan |
| `ASET_SUDAH_DIBAYAR` [rev 3.45] | Aset ini sudah dibayar atau dilepas; hanya nama yang bisa diubah |
| `ASET_SUDAH_DILEPAS` [rev 3.45] | Aset ini sudah dijual atau dihapus |
| `FAKTUR_SUDAH_DIGANTI` [rev 3.48] (decision 334) | Faktur pajak ini sudah dibatalkan atau diganti. Muat ulang daftar |

Guard codes (PT422, raised by triggers; the device sees `ATURAN_DILANGGAR`; the original message is in `daftar_galat.rincian.message`):

| Code | Pesan |
|---|---|
| `TULIS_LANGSUNG_DITOLAK` | Tulis langsung ke tabel ditolak |
| `HANYA_TAMBAH` | Data ini hanya boleh ditambah |
| `HAPUS_DITOLAK` | Data tidak boleh dihapus |
| `KOLOM_TIDAK_BOLEH_DIUBAH` | Kolom ini tidak boleh diubah |
| `TRUNCATE_DITOLAK` | Pengosongan tabel ditolak |
| `ATURAN:<tabel>:<aturan>` | Row rule from `_cek_<tabel>`, reported as `ATURAN_DILANGGAR` |

Device-only texts (not database codes): `MASUK_DULU` "Silakan masuk dulu", `Periksa nota ini`, `Masuk ulang`, `Tidak ada koneksi`; [rev 3.5] for a PIN check answered with `data.terkunci` true (2.3.5) "Terlalu banyak salah PIN. Coba lagi dalam 15 menit."; on the sign-in screen `Lupa sandi` and, after the reset e-mail is requested, "Jika email ini terdaftar, tautan untuk mengatur sandi sudah dikirim ke email tersebut." (7.1); [rev 3.7] on the screen lock (2.3.5) the title "Layar terkunci", "Ketik sandi Anda untuk membuka", the buttons `Buka` and `Keluar`, and a wrong password answered as on sign-in ("Email atau sandi salah").

## Appendix B. Function inventory (checked by `periksa_aturan`)

- Pure: `tanggal_wib`, `bagi_bulat`, `pecah_ppn`, `bagi_proporsional`, `hitung_nota`, `pesan_kode`.
- Envelope: `_proses_aksi`, `jalankan_aksi`, `jalankan_aksi_server`, `jalankan_aksi_pipa`, `_jalankan_badan`, `_permintaan_aksi_proses`, `_aksi_dikenal`, `_peran_boleh`, `_jalur_boleh`, `_kode_dari_sqlstate`, `_tolak`, `_catat_galat`, `_audit`, `_jsonb_aman`, `_muatan_stub`, `_iso`.
- Outside production only (`db/latihan/`): `_jalankan_aksi_pada`. `periksa_aturan('produksi')` requires it to be **absent**.
- Helpers: `_cek_pemanggil`, `_kunci_toko`, `_nomor_nota_berikut`, `_pengaturan_pajak_berlaku`, `_harga_berlaku`, `_saldo_tempo`, `_dibayar`, `_ambil_stok_fifo`, `_simpan_satu_nota`, `_nota_json`, `_pakai_persetujuan` (by Sun 20 Dec; [rev 3.6] two forms: `(jsonb, uuid, text, bigint)` and `(jsonb, uuid, text, bigint, jsonb)`), and the readers `_m_uuid`, `_m_uuid_aman`, `_m_uang`, `_m_int`, `_m_qty`, `_m_teks`, `_m_pilihan`, `_m_bool`, `_m_versi`.
- Guards: `_penjaga`, `_tanpa_truncate`, and one `_cek_<tabel>` per table that has rules.
- Bodies now: `_aksi_simpan_nota`, `_aksi_buka_sesi_kas`.
- Public entries now: `simpan_nota`, `buka_sesi_kas`. The others are added with their bodies, one per row of 4.5.
- Health and setup: `periksa_aturan`, `pasang_awal`.
- Privileges (`0980_hak.sql`, 4.1): the writer may execute only `jalankan_aksi`, `jalankan_aksi_server`, `tanggal_wib`, `bagi_bulat`, `_saldo_tempo`, `_iso`, plus the rev 3.1 view helpers listed below; `pos_peran_fungsi` only `jalankan_aksi`; PUBLIC nothing. `periksa_aturan` checks all three.
- Rev 3 pure: `hitung_pembelian`, `_nama_kunci`.
- Rev 3 helpers: `_cek_tautan`, `_cek_masa_terbuka` (no-op until Phase 3), `_biaya_lapisan`, `_biaya_terakhir`, `_buat_lapisan`, `_mutasi_masuk`, `_masuk_lapisan`, `_kembali_ke_lapisan`, `_balik_terbuka`, `_sisa_terbuka`, `_selesaikan_stok_minus`, `_balik_pembelian`, `_simpan_satu_pembelian`, `_sisa_utang`, `_stok_pada`, `_baris_hitung_berlaku`; [rev 3.1] `_nilai_fifo_pratinjau`, `_status_opname`, `_kredit_ppn_efektif`, the guard `_cek_keputusan_ppn_masukan`; bodies `_aksi_<aksi>` for the 23 rev 3 / 3.1 actions of 4.5 (rev 3.1 adds `_aksi_putuskan_ppn_masukan`), added with each slot.
- Rev 3.5 [decisions 165, 168, 171, 175]: helpers `_kunci_supplier` (the global supplier lock, 4.2), `_kode_sah` (the code allowlist, 4.5), `_aksi_rahasia` (actions whose payload is kept only as a stub: `simpan_pin`); bodies `_aksi_simpan_pin`, `_aksi_catat_coba_pin` with their public entries `simpan_pin`, `catat_coba_pin` (owner role only, like every per-action entry).
- [rev 3.21] (decision 291): body `_aksi_kirim_hitung_pc` and its public entry `kirim_hitung_pc` (registered in `_jalankan_badan` and the `periksa_aturan` list with the 0300/0990 change).
- Supplier and Pembelian helpers **[rev 3.8]** (decision 208), checked by `periksa_aturan` beside the rev 3 list above: `_nama_supplier`, `_nama_mirip`, `_npwp_digit`, `_m_npwp`, `_m_tagihan`, `_tagihan`, `_alokasi_supplier`, `_tulis_pembayaran_supplier`, `_baca_lampiran`, `_cek_lampiran`, `_tulis_lampiran`, `_faktur_berlaku`, `_baca_faktur`, `_catat_faktur`, `_tautkan_barang_supplier`, `_baca_muatan_pembelian`, `_pembelian_json`, `_lapisan_dibalik`, `_cek_senior_pembelian`, `_minta_persetujuan_pembelian`, and [rev 3.8] (decision 223) `_kunci_dokumen_supplier`, [rev 3.47] (decision 330) `_supplier_dipakai_toko_lain`; bodies `_aksi_<aksi>` and public entries for the 13 purchase actions of 4.5 (`0450_aksi_pembelian.sql`). `_stok_pada` and `_nilai_fifo_pratinjau` stay listed and come with the 4.9 slot.
- [rev 3.48] (decisions 332-335) `0455_aksi_cek_faktur.sql`: helper `_selisih_faktur` (on the writer allowlist, 4.1), body `_aksi_cek_faktur_masukan` and its public entry `cek_faktur_masukan` (registered in `_jalankan_badan` and the `periksa_aturan` list).
- Rev 3 privileges [rev 3.1, review R-E3]: the writer's allowlist gains exactly the functions used inside the 8.4 view SQL: `_sisa_utang`, `_sisa_terbuka`, `_stok_pada`, `_biaya_terakhir`, `_baris_hitung_berlaku`, `_nilai_fifo_pratinjau`, `_status_opname`, `_kredit_ppn_efektif` (4.1); `0980_hak.sql` and `periksa_aturan` list them, and the lint of 10.2 fails a view that calls a function not on the list.

---

## Review log

Two independent reviews of version 1: FIDELITY (F1–F20: 6 major, 14 minor) and ENGINEERING (E1–E23: 2 blockers, 11 major, 10 minor). Each claim was checked against the governing documents or by a quick run (`scratchpad/p1/rev-cek/`, the engineering review's runs in `scratchpad/p1/review-eng/`) before it was accepted. Result: **38 accepted** (4 of them in a modified form), **5 accepted in part with one part rejected**, **0 rejected outright**.

### Fidelity review

| # | Sev. | Decision | What changed, or why not |
|---|---|---|---|
| F1 | major | ACCEPT | Confirmed: step 13 needs payments = new total and v1 had no way to carry money already paid. Added `pembayaran` jenis/metode `'pindahan'` with `nota_asal_id`, `_dibayar`, and the Koreksi money algorithm (carry `min(paid, new total)`, the rest by `selisih.metode`, the excess refunded on the old nota); `_saldo_tempo(…, p_kecuali)`; `koreksi.test.ts` with brief fixture 2 (2.3.16, 4.3, 4.5, 10.2) |
| F2 | major | ACCEPT | Templates notes require refusing CONTOH rows; payload now carries Barang a..l and Satuan & Harga a..g; `BARIS_CONTOH` with the exact-marker rule (4.5 "Imports") |
| F3 | major | ACCEPT | Templates notes' identity-less copy rule: merge with stored values, then downgrade faktur/komisi without a 16-digit ID and report it; empty cell keeps; syarat rows only when filled; duplicate Nama di Toqoo refused; `aktif` on insert only (4.5, `impor.test.ts`) |
| F4 | major | ACCEPT | No read listed open bills or `piutang_awal`. Added `VTagihanTerbuka` and `TagihanPelanggan` (operasional) (8.2, 8.3) |
| F5 | major | ACCEPT, modified | Proposal 9A-5 promises "Tempo with two payments (registered customer)". A customer without terms now has limit 0, so tempo works with one `tempo_lewat` approval, due the same day; the three tempo refusals are approvable. Not by enabling `bayar_campur`: the owner answered "one method per nota" (2.3.12, 5.3 step 13, 12.5 #2) |
| F6 | major | ACCEPT, modified | Confirmed: real seeds refuse December notas. Rehearsal settings (`mulai_jual` and tax row from 28 Dec, "GLADI" name), then `kosongkan-produksi` and a reload with the real settings (proposal 8). 1 Jan order: dry run, load, reconcile three totals, **then** the test nota, which closes the emptying window (3.1, 11.2) |
| F7 | minor | ACCEPT | `LembarHitung` (count sheets, with a time column per 9A-6) and `DaftarStokAwal` (signed opening-stock list) (8.2) |
| F8 | minor | ACCEPT | Hard rule and `toko.laporan_pemilik_saja`; per-store read matrix (8.1); `_audit(ctx, p_toko, …)` and `_catat_galat` on the store in `rincian.toko_id`, so a store-2 row of a two-store cart is logged on store 2 (4.2, 4.3) |
| F9 | minor | ACCEPT | Snapshots `kasir_nama`, `toko_telepon`, `toko_rekening_bank` on `nota`, `kasir_nama` on `pembayaran`; reprint rule (2.3.14, 5.4) |
| F10 | minor | ACCEPT | Proposal 7 and consultant Q12 say "both flagged": `retur_toqoo` on `mutasi_uang` and `mutasi_stok`, set by `catat_kas_keluar` and `sesuaikan_stok`, listed apart in the closing (2.3.20, 2.3.22, 4.5) |
| F11 | minor | ACCEPT | Proposal 5 "approves with PIN and a reason": `catatan` column and `ALASAN_WAJIB` for an approved `tempo_lewat`; self-approval derived as `sendiri` and listed in the closing (9A-4) (2.3.24, 4.5) |
| F12 | minor | ACCEPT | Proposal 5 "Seeing cost and margin: owner only": `biaya_satuan` accepted from pemilik only; cost and value left out of the answer for others (4.5) |
| F13 | minor | ACCEPT | 10^6 PINs make a bare hash brute-forceable. Pepper (HMAC-SHA256 with a Secret Manager key) inside scrypt; counters count the asker's tries (2.3.5, 7.4) |
| F14 | minor | ACCEPT | A GUC is not a gate. `_jalankan_aksi_pada` moved to `db/latihan/`, never applied to production, owner-only elsewhere; `periksa_aturan('produksi')` requires it absent (1.5, 4.1, 9) |
| F15 | minor | ACCEPT | Proposal 4: a paper nota keeps its date. `tanggal_usaha` option: settings, `mulai_jual`, `nota.tanggal`, due date and prices from the paper date; cash to today's drawer (4.5, 5.2, 5.3, 9) |
| F16 | minor | ACCEPT | Proposal rule 6 and timeline ("entering the Coretax number", about 10 Jan): `catat_coretax` action and `kejadian_nota` jenis `tugas_coretax` written by Koreksi and Batalkan of a nota that has a `coretax` row (2.3.17, 4.5) |
| F17 | minor | ACCEPT | Proposal 8 Pengaturan lists payment methods: `transfer_aktif`, `tempo_aktif` (Tunai always on), `METODE_TIDAK_AKTIF`; the bank-account text stays a store setting, snapshotted (2.3.1, 5.3) |
| F18 | minor | ACCEPT | Proposal 3: every typed money figure is limited or approved. `batas_ongkir_bebas` (default Rp 500,000, owner to confirm), `persetujuan_ongkir_id`, `ONGKIR_PERLU_PERSETUJUAN`, approval kind `ongkir` (2.3.1, 5.1, 5.3, 12.5 #1) |
| F19 | minor | ACCEPT | `tools/muat-saldo-awal.mjs`: Toqoo ID → item via `barang_toqoo`, customer name via `nama_toqoo_kunci`, Harga Modal → base-unit cost via `isi`, weighted average for merged items, unmatched rows stop the run, dry run (4.5, 11.2) |
| F20 | minor | ACCEPT | Replay mechanism settled: practice copy only, `_jalankan_aksi_pada` with each Toqoo instant, past price rows via `ubah_harga` just before each nota, time-bounded `_harga_berlaku` (4.3, 11.3). Only the export's contents stay open (12.3 #15) |

### Engineering review

| # | Sev. | Decision | What changed, or why not |
|---|---|---|---|
| E1 | blocker | ACCEPT | Checked: new functions are executable by PUBLIC, and the Firebase CLI grants the writer EXECUTE on all functions. `0980_hak.sql` revokes and grants an allowlist; jalur `'C'` from `pos_peran_fungsi` membership, no GUC; `jalankan_aksi_pipa` owner-only; `periksa_aturan` and `acl.test.ts` check it (4.1, 2.5, 10.2) |
| E2 | blocker | ACCEPT, modified | Confirmed against proposal 3 (decided 6 Dec). `laporan_pemilik_saja`, the read matrix and the `laporan` check on `Riwayat`. Modified: no `RiwayatKasir` limited to the caller's own notas; instead `RiwayatHariIni`, `NotaByNomor`, `SesiKasAktif`, `TagihanPelanggan` and `DaftarPelanggan` stay operasional, because store 2's cashiers must reprint, correct, take tempo payments and close its drawer (8.1, 8.2, `baca.test.ts`) |
| E3 | major | ACCEPT | The review's runs E3/E4 show 40001 at the counter upsert under REPEATABLE READ, for duplicates and different carts. 4.2 rewritten; route C sets READ COMMITTED; resend with jitter (6.3); trial measures it (11.1, 12.3 #4) |
| E4 | major | ACCEPT | Checked with `rev-cek/eceran.mjs`: a one-line Rp 5,000 nota has P = −1, so the v1 guard would refuse ordinary sales, and the "≥ Rp 10" bound was false (7 or 40 lines of Rp 16 go negative). Guard on HJ, DPP, PPN only; sentence fixed; a proved bound (largest line ≥ Rp 1,000 with n ≤ 150); `PECAHAN_NEGATIF` is a logged refusal (3.3, `eceran.test.ts`) |
| E5 | major | ACCEPT | Checked: `impersonate` evaluates `@auth`, so NO_ACCESS always refuses. Design (a): NO_ACCESS operations called as admin without impersonation, `$uid` passed by the function, allowed only there by lint; emulator test before the PIN phase (7.4) |
| E6 | major | ACCEPT in part | ACCEPT the pepper (2.3.5). REJECT the function's own `pg` line for `rahasia_pengguna`: proposal 3 says the function "does not keep its own line to the database in normal use", and with the pepper a logged hash is useless (7.4, decision 50) |
| E7 | major | ACCEPT, modified | Sign-up off; claim `@auth(expr:)` on `pos_anggota` for every client operation; stub instead of payload for envelope refusals; 256 KiB cap `MUATAN_TERLALU_BESAR`. Modified: App Check is a trial measurement, not enforced in Phase 1, because an unproven enforcement could block the counter PC on the first selling day (7.1, 2.3.26, 4.2, 12.3 #9) |
| E8 | major | ACCEPT in part | ACCEPT the allowlist lint that parses every operation (7.2, `operasi.test.ts`). REJECT "accept only `'B'` in the trigger": jalur S under E5's design (a) writes its slip through the same trigger from a NO_ACCESS admin operation; the lint, not the trigger, decides which operations may write a slip |
| E9 | major | ACCEPT | Checked with `rev-cek/a.sql`: the BEFORE trigger fires before `ON CONFLICT`. Seed inside `pos.rutin = 'isi_awal'`, `_cek_pelanggan` knows the seed by id and code, `terapkan-sql` twice in `terapkan.test.ts` (1.5, 2.3.11) |
| E10 | major | ACCEPT | `nota.kasir_nama` snapshot (F9) and one mapper: `notaDariBaca` + `notaUntukCetak`, with a deep-equal test (1.6, 5.4, `cetak_ulang.test.ts`) |
| E11 | major | ACCEPT in part | ACCEPT deploying the A3-shaped DML form (`AksiLangsungDml`, a slip insert `RETURNING jawaban`) beside the SELECT form and recording deploy warnings in the trial (7.1, 11.1, 12.3 #2). REJECT making it primary: the SELECT form is the one proven end to end in the spike (A1, A2, replay), and the emulator and offline build gave no warning |
| E12 | major | ACCEPT | `samaan.test.ts` (in-flight duplicate, different carts, Koreksi/Batalkan/keranjang races, an RR run), `acl.test.ts`, NOSUPERUSER owner and writer roles in tests, CI on postgres:16 and postgres:18 (10.2) |
| E13 | major | ACCEPT | Checked: PG 16 raises on a JSON null cast to bigint. Readers test `jsonb_typeof` first and never cast directly; null/wrong-type/missing cases tested on both versions (4.3, 10.2) |
| E14 | minor | ACCEPT | Checked: `WHEN OTHERS` does not catch 57014. `WAKTU_HABIS` removed; a statement timeout is a request failure; `lock_timeout` 5 s → `SIBUK` (4.2, 6.1) |
| E15 | minor | ACCEPT | `pesan` fallback `'Terjadi kesalahan (<kode>)'`; `_jsonb_aman` for the hint; lint that every `_tolak` literal is in Appendix A (4.2, 4.3, 10.2) |
| E16 | minor | ACCEPT | BigInt only, no `Math.round` (checked: `Math.round(-2.5)` is −2), quantities as decimal strings to thousandths, products in numeric, 9e12 cap, negative-half tests (3.6, `bulat.test.ts`) |
| E17 | minor | ACCEPT | `_iso()` for every instant in answers (4.1, 4.2, 4.4, 5.4) |
| E18 | minor | ACCEPT | `lock_timeout 5s`, production runs outside 07:00–18:00 WIB, DROP FUNCTION on return-type or parameter-name changes, index renamed on a definition change and checked with `pg_get_indexdef` (1.5, 2.5) |
| E19 | minor | ACCEPT in part | ACCEPT the index `mutasi_stok (barang_id) INCLUDE (qty)` and `EXPLAIN` on a synthetic year in the trial (2.4, 8.3, 11.1). REJECT the mutable `saldo_stok` table for now: a second copy of stock is a new way to be wrong, and a year is about 30,000 movements; it is added only if a plan misses its budget (12.3 #14) |
| E20 | minor | ACCEPT | Checked with Context7 (zod 4): `z.record(z.string(), z.unknown())` and `z.preprocess(normalUuid, z.guid())`, since `z.uuid()` refuses the seeded Umum id (1.6, 7.3) |
| E21 | minor | ACCEPT | The uid-variable rule is part of the allowlist lint and applies outside `server.gql` NO_ACCESS operations only (7.4, 10.4) |
| E22 | minor | ACCEPT in part | ACCEPT a typed confirmation, the manual job only, and deleting the tool and job after 3 Jan (11.2). The "production started" flag is the first nota dated in 2027, which the tool already refuses on. REJECT refusing when `batch_saldo_awal`, `mutasi_uang` or `pembayaran` rows exist: proposal 5 says "Until the first real nota, production may be emptied and reloaded, and a wrong opening load is fixed that way", and the rehearsal float and payments must be emptied on 30 Dec |
| E23 | minor | ACCEPT | Checked in the 3.4.29 prelude: `@unique` is `repeatable`. Marked settled in section 0 and 2.3.14, removed from 12.3; `dc:bangun` keeps it as a regression check |

### Marks that waited on the spike

Every version 1 mark that waited on an unrun spike step is gone:
- settled from the spike report or a local check: repeated object `@unique` (E23), Admin SDK and NO_ACCESS (E5), seed vs guard (E9), timeouts (E14), JSON null casts (E13), function privileges (E1), the replay mechanism (F20);
- moved to 12.3 with an assumption and a fallback: route B as a whole (#3), the route A statement kind (#2), the isolation level (#4), `@view(sql:)` (#6).

### Revision 3 (6 Dec 2026): modules designed, dates moved, checks [rev 3]

| Item | Result |
|---|---|
| New modules | Supplier, Pembelian (lines as FIFO layers, PPN masukan, faktur receipt, tunai/tempo, freight split, reversal with approval, counter cash link), Penyelesaian stok minus, Utang and Pembayaran supplier, Stok opname with one-time count links, Pengeluaran kinds and Kategori biaya, the six reports. Tables 28 → **45** (17 new: 13 append-only, 4 mutable; 2.3.29–2.3.45); actions 30 → **52** (22 new, 4.5); new sections 0.1, 3.7, 4.6–4.10, 7.6, 8.4, 12.4 |
| Dates | Section 0.1, the 4.5 slot column, 5.3 step 7, 10.2, 11, 12.3 moved to revision 3: cashier core then Supplier and Pembelian by Sun 20 Dec, trial on Google Mon 21 – Wed 23 Dec, the rest of the cashier core by Sat 26 Dec, Stok opname and reports by Sun 27 Dec; "Phase 2" for settlement and purchases replaced; Retur, deposits and tax paperwork stay later with named hooks |
| `simpan_keranjang` | Gap found and closed: `_cek_pemanggil` read the envelope store only. The body now checks the caller in **each** part's store, `p_toko` must be one of the two, and the Kasir screen loads the catalogue of every member store (4.5 notes) |
| Per-store numbering | Checked: counter keyed by store and WIB date under the store lock; prefixes unique; no rev 3 routine uses the counter (4.5 notes) |
| 9A answers | Checked against the spec: 9A-1 (closed 1–2 Jan, 11.2), 9A-2 (CV first; `simpan_keranjang` from 1 Feb), 9A-3 (a drawer per store), 9A-4 (self-approval rules), 9A-5 (one method per nota), 9A-6 (count while selling, time per sheet; links keep each typed time, 4.9), 9A-7 (same rupiah). No change needed |
| Barang and Pelanggan columns vs the templates | Pelanggan A–T matches 2.3.11/2.3.12. Barang K changed: `supplier_utama` is now a reference matched by `_nama_kunci`, with `supplier_utama_tertunda` for an unmatched name (templates notes, sheet Barang K); the Supplier sheet A–H maps to 2.3.29 |
| Spike finding | Every new table follows it: row rules as `_cek_` triggers, uniqueness only through `@unique` (single-use columns `membalik_pembelian_id`, `mengganti_pembelian_id`, `membalik_pembagian_id`, `membalik_penyelesaian_id`, `membalik_pembayaran_id`, `opname_akhir`, `kode_hash`, `baris_pembelian.lapisan_stok_id`), only non-unique hand-written indexes, all 45 tables guarded and checked by `periksa_aturan` |
| 6 Dec decisions | Tax basics now and paperwork later (3.7: purchase PPN stored per line now; the recap in Phase 3); count links (4.9, 7.6); all tables designed now and built in order (0.1); Google after the code is tested (0.1, 11); store 2's reports and stock value owner only (8.4 classes) |
| Owner's new fact | The CV's akta, NPWP and PKP are in progress: no routine or view reads a store code for PKP; purchases read `pengaturan_pajak` on the invoice date (3.1, 3.7, 4.6), and 3.1's seed rows no longer assume the CV is PKP on 1 Jan |
| Arithmetic proofs | Run on local PostgreSQL 16 in a throwaway database (`scratchpad/modul/`): fixture 4 and 5 (3.7); 1,500 + 1,500 random FIFO sequences; the worked examples; WIB link expiry; 43-character codes |
| Paths | Sources now point to `docs/notes/templates-notes.md` and `docs/spec/spike-report.md` |
| Fixes found in passing | `mutasi_uang` sign table lacked `bayar_supplier`; `catat_kas_keluar` had no place (`tempat`); 2.3.20's stock identity held only while nothing was settled; `kosongkan-produksi` counted "28 tables of schema.gql" although `rahasia_pengguna` is not in schema.gql |

### Revision 3 reviews (6 Dec 2026) [rev 3.1]

Two independent reviews of the revision 3 parts: FIDELITY (R-F1–R-F14: 3 must-fix, 6 should-fix, 5 minor) and ENGINEERING (R-E1–R-E20: 4 must-fix, 8 should-fix, 8 minor). Each was checked against the proposal (revision 3), the brief, the consultant page and the templates notes, or recomputed on local PostgreSQL 16 in a throwaway database (`scratchpad/modul/06_balik_beli_v2.sql`, `07_jalankan_v2.sql`). Result: **34 accepted, 0 rejected**; R-F14 was about the architect's report, not the spec, and needed no change.

| # | Sev. | Decision | What changed |
|---|---|---|---|
| R-F1 | must | ACCEPT | One legal entity's document is never booked in the other store, and is never split. 12.4 #1 and #17 now default to "the supplier reissues one invoice per store"; `simpan_pembelian` / `simpan_pembagian_ongkir` refuse a supplier number already used in the other store (`DOKUMEN_ADA_DI_TOKO_LAIN`, overridable only by the owner's confirmation that it is a different document); hard rule; consultant question 12.6 #1 (4.6, 12.4, 12.6) |
| R-F2 | must | ACCEPT | The shelf test is now an opening count (`jenis 'awal'`, batch `GLADI-STOK-1`) on production Mon 28 morning before the first rehearsal nota, so `mulai_opname` does not meet a movement; fallback store `UJIAWAL` with `UJI-` codes (0.1, 11.1, 11.2) |
| R-F3 | must | ACCEPT | A back-dated `pengaturan_pajak` row (`berlaku_surut`, `pajak_surut` approval, `PENGATURAN_SURUT_TIDAK_BOLEH` once a nota exists on or after the date); procedure when PKP becomes known late; explicit departure from consultant Q1 (no PPN charged before the PKP date); go-live input by Wed 30 Dec (2.3.2, 3.1, 4.5, 12.4 #16) |
| R-F4 | should | ACCEPT | `toko.pembelian_oleh_senior` (default false): the senior enters purchases, freight, supplier payments and faktur receipts; the owner approves (`pembelian`, `pembagian_ongkir`, `bayar_supplier` approval kinds); read class `pembelian` (2.3.1, 2.3.24, 4.6, 8.1, 8.2, 12.4 #20) |
| R-F5 | should | ACCEPT (with R-E2) | One source decides cost vs credit: the document's own flag; the faktur only confirms it; a disagreement is flagged `PKP_TANGGAL_BEDA` and settled by a dated `keputusan_ppn_masukan` row (new table, action `putuskan_ppn_masukan`); report columns `kredit_efektif`, `status_ppn_masukan`, `perlu_keputusan` (2.3.33, 2.3.46, 3.7, 4.5, 4.6, 8.4) |
| R-F6 | should | ACCEPT (with R-E16) | Column I is sent for the example-row rule (`CONTOH - hapus` → `BARIS_CONTOH`) and never stored (4.6, 10.2) |
| R-F7 | should | ACCEPT | Closing a count kills its unused links for good; reopening revives none (2.3.41, 4.9) |
| R-F8 | should | ACCEPT | Purchases and freight bills are refused before the store's opening stock load (`STOK_AWAL_BELUM_DIMUAT`); 12.4 #22 (4.5, 4.6) |
| R-F9 | should | ACCEPT | Device binding is a per-link option `ikat_ponsel`, off by default and Proposed until 12.4 #6; the sending device is recorded and a different one is shown "dikirim dari ponsel lain" (2.3.41, 4.9, 7.6) |
| R-F10 | minor | ACCEPT | Tax rows are test data, never assumed by code: the shared seed gives the CV a `pkp true` row for the sales tests, and `pembelian.test.ts` starts the CV `pkp false` with a later dated row switching PKP on (10.2, hard rules) |
| R-F11 | minor | ACCEPT (with R-E20) | Each area's count keeps its own time; an item whose rows span a window with sales gets `terjual_di_antara` and the review shows it; 12.4 #9 with a numeric example (4.9, 8.4) |
| R-F12 | minor | ACCEPT | Class `pajak` (owner, or consultant on a store not `laporan_pemilik_saja`) reads `VPpnMasukan` and `PpnMasukan`: no cost, freight or stock value; 12.4 #21 (8.1, 8.2, 8.4) |
| R-F13 | minor | ACCEPT | `Ya`/`Tidak` trimmed of U+00A0; the faktur's 16-digit NPWP updates a 15-digit supplier NPWP (`NPWP_SUPPLIER_DIPERBARUI`), any other difference warns `NPWP_FAKTUR_BEDA` (4.6) |
| R-F14 | minor | ACCEPT (report only) | Correct: 125,659 is the brief's own value and the spec matched it; the report's "1 rupiah below" was wrong. No spec change |
| R-E1 | must | ACCEPT | HPP = movements with `baris_nota_id` (sales and their cancellations) plus settlement `nilai_hpp`; `balik_pembelian` is never HPP. E-1 example: HPP 480,000 (was 880,000 by the old formula), stock 720,000, money 1,200,000 (4.7) |
| R-E2 | must | ACCEPT (with R-F5) | As R-F5 (2.3.33, 2.3.46, 3.7, 4.6) |
| R-E3 | must | ACCEPT | The writer's allowlist names every function the 8.4 views call (`_stok_pada`, `_biaya_terakhir`, `_baris_hitung_berlaku`, `_nilai_fifo_pratinjau`, `_status_opname`, `_kredit_ppn_efektif` added); a lint fails a view that calls anything else (4.1, 10.2, Appendix B) |
| R-E4 | must | ACCEPT | `_balik_pembelian` first undoes the settlements that point at the layer, moves other sales' units to a live layer (`pindah_lapisan`), then empties the whole layer; nothing can return into a reversed layer. Proven: E-4 case HPP 0 and value = money after cancelling; 1,500 + 1,500 random runs ok at every step (2.3.20, 3.7, 4.6) |
| R-E5 | should | ACCEPT | `batalkan_pembayaran_supplier` takes `tarik` when money has moved (`PEMBAYARAN_SUDAH_DIPINDAH`, `TARIK_TIDAK_SAMA`, `TARIK_LEBIH_DARI_KREDIT`); a reversed bill never shows owed (4.5, 4.8) |
| R-E6 | should | ACCEPT | `buka` uses a fresh key on every open, so `_cek_tautan` decides each time (4.9, 7.6) |
| R-E7 | should | ACCEPT | The public function holds only `CariTautan`, `AjukanAksiTautan`, `DaftarBarangTautan`; `buatTautanHitung` is a separate signed-in function (`tautan-buat.ts`, `BuatTautanServer`, `TautanDariKunci`); trigger accepts H only from its op; lint (1.1, 7.2, 7.4, 7.6, 10.3) |
| R-E8 | should | ACCEPT | Throttle per IP and per link, counting every non-ok answer; refusals in memory, not in the database (7.6) |
| R-E9 | should | ACCEPT | Effective rows per area: the newest used, non-withdrawn link that sent rows for that area; withdrawn links never count; an area no link sent is `tidak_dihitung_ulang` (4.9, 8.4) |
| R-E10 | should | ACCEPT | `setujui_opname` computes the value first (preview), inserts `hasil_opname`, then the movements, and asserts they agree (4.9) |
| R-E11 | should | ACCEPT | Pengeluaran split: `VLaporanPengeluaran` (laci rows only, class laporan) and `VLaporanPengeluaranNilai` (all rows, pemilik) (8.4) |
| R-E12 | should | ACCEPT | Lock-time budget 3 s per 1,000 items, batch fallback, `beban.mjs` timing, Open 12.3 #25 (4.9, 10.2, 11.1, 12.3) |
| R-E13 | minor | ACCEPT | `simpan_supplier` / `impor_supplier` take both store locks in ascending order then 7103; `impor_barang` takes 7103; the PKP update is conditional (`SUPPLIER_PKP_BERUBAH`) (4.6, 4.7) |
| R-E14 | minor | ACCEPT | `alokasi_utang_supplier.dari_pembagian_ongkir_id` for a freight bill's credit (2.3.38, 4.8) |
| R-E15 | minor | ACCEPT | A resend of `buatTautanHitung` after a lost answer returns `kode_hilang: true` and no code; the owner withdraws and makes a new link (7.6, 10.3) |
| R-E16 | minor | ACCEPT (with R-F6) | As R-F6 |
| R-E17 | minor | ACCEPT | Fixture 5 split rule fixed now: freight part = stock out − goods part; the 1 rupiah per-unit rounding is the return's own `pembulatan_nilai` (2.3.31) |
| R-E18 | minor | ACCEPT | Type-level `@unique(indexName: "baris_pembelian_lapisan_uidx", fields: ["lapisanStok"])` (the proven form); `bobot numeric(22,8)`; `skema.test.ts` first emulator test; Open 12.3 #24 (2.3.32, 2.3.35, 10.4) |
| R-E19 | minor | ACCEPT | `_biaya_terakhir` skips the layers of reversed purchase lines (4.7) |
| R-E20 | minor | ACCEPT (with R-F11) | As R-F11 |

Counts after this revision: 46 tables (27 append-only), 53 actions, decisions to 106, Open 12.3 to #25, owner questions 12.4 #1–#22, consultant questions 12.6 #1–#4.

### Revision 3.2 (7 Dec 2026): the cashier's item search [rev 3.2]

The owner asked on 7 Dec for Toqoo-style search: type, and the list of items comes at once. His answers: no barcode scanner, item names typed, similar items shown, recents and favourites welcome. Every SQL Connect fact used was checked with Context7 (Firebase docs) or in the installed SDK and is marked in 8.5.2.

| Item | Result |
|---|---|
| New section | 8.5 The cashier's item search: the device copy (8.5.1), freshness (8.5.2), matching and ranking (8.5.3), recents and favourites (8.5.4), keyboard and screen (8.5.5), performance budget with measured numbers (8.5.6), tests (8.5.7, 10.5) |
| New package and test project | `packages/cari` (pure TypeScript, no dependencies) and the Vitest project `cari` with `npm run test:cari` (1.1, 1.4, 10.5): 141 tests in 8 files, green on 7 Dec; `npm run lint` green |
| Schema | `barang_toqoo.nama_toqoo` (2.3.8; one nullable column on a mutable table, no new table); `VKatalog` adds `kode_toqoo`, `nama_toqoo`, `diubah_terakhir` (8.3); index `mutasi_stok_barang_dibuat_idx` (2.4) |
| Reads | `KatalogKasir` lists its fields; new `KatalogKasirSejak` (8.2), both operasional; new 8.1 rule: no cost field in any operasional read, checked by `operasi.test.ts` and `baca.test.ts` (10.4); new `katalog.test.ts` (10.4) |
| Actions | `impor_barang` takes optional `toqoo` rows for `nama_toqoo`; moving a Toqoo ID touches both items (2.3.8, 4.5). No new action |
| Realtime | SQL Connect realtime exists (`subscribe()`, `@refresh`) [Checked: Context7]; not used for the catalogue in Phase 1, for the reasons in 8.5.2; tried in the trial (12.3 #26, `katalog.mjs` in 11.1) |
| Owner points | 12.5 #6–#9: favourites per device, the synonym list, a repeated item adds to its line, Toqoo names need the job 4 export |

Counts after this revision: 46 tables (27 append-only), 53 actions, decisions to 118, Open 12.3 to #27, owner questions 12.4 #1–#22, cashier-core points 12.5 #1–#9, consultant questions 12.6 #1–#4, five Vitest projects.

#### Revision 3.2 review fixes (7 Dec 2026) [rev 3.2]

Three reviews of revision 3.2 (spec and security, search quality, performance and edge cases). Each quality finding's failing queries were first added as golden tests (`emas-toko.test.ts` on the new hand-written catalogue `katalog-toko.ts`, 10.5), then the rules were changed; every earlier golden query still passes. SQL Connect facts used here were checked with Context7 (marked where used).

| Finding | Result |
|---|---|
| The cost rule by field-name prefix clashed with `modalAwal` and `nilaiBanding`/`nilaiSelisih` and missed `pembulatanNilai`, `dasarBiaya`, `ongkirSatuan`, `bagian` and `Any` fields | Fixed: exact 20-field list for the catalogue queries, named deny-list for every operasional query, answer check by exact keys (8.1, 10.4, decision 117) |
| `PersetujuanMenunggu` (operasional) could carry purchase prices and supplier names in `rincian` | Fixed: limited to the counter's kinds; `PersetujuanMenungguPemilik` (pemilik) for the rest (8.1 (c), 8.2, 10.4, decision 123) |
| Offset paging with the `aktif` filter could skip a row | Fixed: no filter, pages ordered by `satuanJualId` (also closes the same fault for a `kode` changed between pages) (8.2, 8.5.1, `katalog.test.ts`, decision 122) |
| `impor_barang` over the 256 KiB payload cap; one long Toqoo name blocking the import | Fixed: parts of at most 200 KiB, Toqoo names as their own calls, long names cut and warned (4.5, 12.3 #27, decision 126) |
| Realtime needs `clientCache`; web cache is memory only; route C and tools give no signal to the print list either | Fixed: 1.2, 8.5.2, 12.3 #11, #26, 11.1 [Checked: Context7] |
| The device copy per user meant a full download at every cashier change | Fixed: per project and store, refreshed at sign-in (8.5.1, 8.5.2, decision 122) |
| 8.5.5 named `QTY_TIDAK_VALID` for a fraction | Fixed: `QTY_HARUS_BULAT`; `SiapaSaya` returns `qtyPecahanBoleh` (8.2, 8.5.5) |
| Nits: list of own actions that refresh, "any price difference", the CEL condition and the unsupported May 2026 date, egress, `simpan_barang` moving a Toqoo ID, `diubah_pada` on a name change, transaction length and shifted-time rows, the 0.1 cell | Fixed: 8.5.2, 2.3.8, 4.5, 8.3, 0.1, decisions 108, 124, 125 |
| Search quality (14 findings: name start, match source, quantity prefix, unit words, fractions, "abu2", no-vowel abbreviations, synonym spellings and typos, first-letter typos, one letter, vendor codes, natural order, highlights and `bidangLain`, number edge cases) | Fixed in `packages/cari` (8.5.3, 8.5.5, decisions 119–121); "0" alone still matches zero-padded codes (as a code-only word) and "5*122x244" still reads as a size, documented. On the review's 145 queries: first result right 129 → 145, first three right 123 → 142 (10.5) |
| Performance and edges: value-equal numbers, rebuild while typing, CPU contention, large limits, bad options, repeated ids, input-order ties, empty-looking text | Fixed: 8.5.2 (swap, idle, Worker), 8.5.3, 8.5.5 (one frame per newest text), 8.5.6 (computation-only budget, new measurements), decisions 121 |

Counts after the review fixes and the recheck: decisions to 127, cashier-core points 12.5 #1–#10, `test:cari` 189 tests in 9 files; the rest unchanged. Recheck (7 Dec): rule 9 added for "putih hpl" (#127); 12.5 #7 lists every shipped synonym; 12.6 aligned with consultant page numbers 26–29.

### Revision 3.3 (7 Dec 2026): Piutang awal from the owner's list [rev 3.3]

The owner wrote on 7 Dec: "laporan piutang is not updated, as my toqoo only used to record sales, while piutang and hutang is rarely managed well, it is not well documented. later with new app, it should be well documented in new app." Toqoo's receivables can therefore not be the source of Piutang awal, which proposal 5 described as "brought over from Toqoo".

| Item | Result |
|---|---|
| Owner's fact | Toqoo holds sales only; receivables and supplier debts were not kept up to date in it |
| Templates | templat-pelanggan version 3: new sheet Piutang awal (Kode pelanggan, Nama pelanggan (formula), Toko, Nomor nota / catatan, Tanggal jual, Jatuh tempo, Sisa, Sudah dicek dengan pelanggan?, Catatan, Cek; status block with totals per store; plain-Indonesian help and a WhatsApp text to check with customers). templat-barang version 4: new sheet Utang lama next to Supplier (Supplier, Nomor nota supplier, Tanggal, Jatuh tempo, Sisa, Catatan, Cek). `tools/templat/test_checks.py` 295 checks, 0 failures |
| 2.3.8, 2.3.11, 2.3.13, 2.3.28 | Toqoo item keys no longer serve Piutang awal; Nama di Toqoo serves the replay only; Piutang awal's source is the owner's list; `nomor_asal` and `tanggal_asal` meanings; a later batch is allowed (decision 131) |
| 4.5 | `muat_saldo_awal` piutang rows carry `catatan`; "Opening load" reads sheet Piutang awal by Kode pelanggan, with the AWAL numbers, due dates and unchecked rows (decision 129) and duplicate checks (decision 131) |
| 4.8 | Old supplier debts listed in sheet Utang lama, not loaded; payments name a listed nota |
| 8.2, 8.4 | New `DaftarPiutangAwal` (pemilik); later batches and, after Q11, `utang_awal` in Laporan piutang dan hutang |
| 9 | Piutang awal dates are facts, never a posting date |
| 10.2 | New `saldo-awal.test.ts` |
| 11.2, 11.3 | Draft lists by Sun 27 Dec, final after the closing of Thu 31 Dec and before the load of Fri 1 Jan; store 2 with its own load on Sun 31 Jan; reconcile against the owner's list and sign `DaftarPiutangAwal`; the replay alone uses Toqoo customer names. No date moved |
| Decisions, open items | 128–134 (133 and 134 from the review below); 12.3 #28 (`utang_awal`, after consultant Q11) |
| Departure from the proposal | Proposal 5's "brought over from Toqoo" for Piutang awal is replaced by the owner's list, on the owner's note above. Proposal 9B #16 (2026 unpaid notas belong to the CV until Q11) is unchanged: the sheet's Cek marks a 2026 debt under Toko kedua red, and the tool never loads one store's row into the other |

#### Revision 3.3 review (7 Dec 2026)

Reviewers checked the rev 3.3 change against the spec, the templates and the owner's note. Every finding was accepted, one with a different fix.

| Finding | Result |
|---|---|
| A later batch named no input file: re-sending the whole sheet would stop on every loaded number, flag every loaded row, and its Status total could never equal the batch | A later batch is read from a copy holding only the new rows; its Total Sisa line is the batch total (2.3.13, 4.5, 8.2, 11.2, decision 130); the sheet's Petunjuk says so in Indonesian |
| Re-sent rows with a new Sisa slipped past the duplicate check (same customer, date and amount) | In a later batch every row of a customer who already has Piutang awal in that store is listed (same `tanggal_asal` = "likely the same debt", any amount) and stops the run until confirmed (4.5, decision 131) |
| `--lanjut-tanpa` meant both "skip" and "confirm" | It only ever skips; confirming a likely duplicate is `--muat-juga` (4.5) |
| `nomor_asal` comparison and payload duplicates were not stated in the routine | `lower(trim())`, against the payload and every batch, `BARIS_TIDAK_VALID` before the insert; stored trimmed (4.5, 10.2) |
| `piutang_awal.catatan` had no limit while the prefix made rows up to about 243 characters | ≤ 250 (2.3.13, 4.5, 10.2) |
| Nothing on the server kept a later batch from carrying a 2027 credit sale | Every row before `toko.mulai_jual` and the batch dated ≤ today, in every batch (decision 134; 2.3.13, 4.5, 9, 10.2). Modified: the review proposed the bound for later batches only, to spare the practice copy; but the practice store already holds replay notas when the draft is loaded there, so the bound applies to all batches and the practice-copy dates are moved by the tool (`--lingkungan latihan` only) |
| A CV row dated 1 Jan 2027 passed the sheet | CV ≤ 31 Dec 2026 in the Cek, the header note and the tool (4.5) |
| A 2026 row under Toko kedua was yellow in the sheet but stopped store 2's whole load | Red in the sheet; the tool refuses and lists it (loaded in neither store), store 2's run goes on, the CV's run lists it too (4.5) |
| A later batch could not be told apart in the receivables report | `VTagihanTerbuka` carries the batch, its load time and `dimuat_kemudian`; Laporan piutang dan hutang marks and totals those rows apart (8.3, 8.4) |
| Sheet Utang lama invited Toko kedua's supplier debts, paid in January from the CV's drawer; store 2's January 2027 Toqoo bills had no place | "Toko kedua" in Catatan; such debts are paid by store 2 only; store 2's January bills unpaid at its load are listed and settled the same way until `utang_awal` (4.8, 12.3 #28, decisions 90 and 133; sheet text, example, check and a status total) |
| Status totals used SUMIFS, which does not trim a pasted " CV" | SUMPRODUCT on the trimmed Toko |
| Kode pelanggan `P*` passed and showed a real customer's name | Exact matching without wildcards (validation, Cek, highlight, name) |
| Smaller sheet points: Sisa error title cut off; Tanggal jual read as "one row per customer"; the WhatsApp text fitted one nota only; "Rows prepared" missed the new sheets | Fixed in the build script |
| Notes and log: a stale "Piutang awal lookups" for Toqoo IDs in the templates notes; this revision's 4.5 row named the wrong decision and missed 2.3.8; the owner's quote misspelt | Fixed |
| `dataconnect/schema/schema.gql` still describes `nomor_asal` as a Toqoo number | Left to the build of milestone 1a, which owns that file: copy the 2.3.13 comments when it is next edited |

Templates after the review: `tools/templat/test_checks.py` 308 checks, 0 failures (templates notes, "Verification done (review ...)").

Counts after this revision and its review: 46 tables (27 append-only), 53 actions, decisions to 134, Open 12.3 to #28, owner questions 12.4 #1–#22, cashier-core points 12.5 #1–#10, consultant questions 12.6 #1–#4; the rest unchanged.

### Revision 3.4 (7 Dec 2026): the fresh start, fractional meter items [rev 3.4]

The owner decided on 7 Dec, after the template review, that the new app starts fresh: from Toqoo only the item names are reused (with units and selling prices as a starting point in the item file); the cost comes from the suppliers' price lists, typed into the item file; suppliers and customers are typed fresh; old debts come only from the owner's optional lists, which may be empty. Meter goods are sold in tenths of a meter. Two counter settings (a free discount up to 10 % and a one-tap delivery fee) are added with defaults until the owner answers. Measurements were made on the owner's 2026 Toqoo exports in a private scratch folder; only aggregates are recorded here, and no real data enters the repository.

| Item | Result |
|---|---|
| Owner's facts | Toqoo's stock and Harga Modal are not trusted; the item names are; meter items sell as 0,5 or 2,7 m |
| Templates | templat-barang version 5: Barang column M "Boleh dijual pecahan" (Cek to N); Satuan & Harga column G "Harga modal" (Catatan to H, the computed columns to I–L); a meter example. templat-pelanggan version 4: column T Nama di Toqoo removed (Cek to T); sheet Piutang awal says it is optional. `tools/templat/test_checks.py` 341 checks, 0 failures |
| 2.1 rule 7, 2.3.1, 2.3.7 | The quantity rule per item (`barang.qty_pecahan_boleh`, `QTY_PECAHAN_TIDAK_VALID`); `toko.qty_pecahan_boleh` retired; new `toko.batas_diskon_bebas_persen` and `toko.ongkir_cepat` (decisions 141, 144, 145) |
| 2.3.8, 2.3.11, 2.3.13 | `barang_toqoo` names come from Laporan Stok Aktual; `pelanggan.nama_toqoo` and `nama_toqoo_kunci` dropped; Piutang awal optional, no Toqoo comparison (decisions 135, 138, 139) |
| 3.6, 3.7 | `bagi_proporsional` weights with 8 decimals; freight by volume on a fractional line (decision 143; 12.3 #19 closed). Code: `packages/hitung` (`bagi.ts`, `pembelian.ts`) and `db/migrations/0100_hitung.sql`, with the tests of 10.1 and `hitung-silang` |
| 4.5 | `impor_barang` keys a..m, Harga modal never sent; `impor_pelanggan` keys a..s; Opening load: count + Harga modal, stop on stock without cost, nothing from Toqoo, empty Piutang awal list fine (decision 136; decision 47 superseded) |
| 4.6, 4.9, 5.3 | Quantity rule per item in purchases, counts and sales; count-day sales mapped by normalised Nama SKU from Laporan Penjualan (decision 137); the discount OR rule and the one-tap fee in `simpan_nota` |
| 8.1, 8.2, 8.3, 8.5.1, 10.4 | `SiapaSaya` carries the two new settings and no store fraction flag; `KatalogKasir` and `VKatalog` carry `qtyPecahanBoleh`, so the catalogue selections have 21 fields (8.1 (a), the 8.5.1 source list and `operasi.test.ts` in 10.4 say so since the review); `LembarHitung` prints the old Toqoo name and "boleh desimal" |
| 10.1, 10.2 | Fractional fixed cases (an independent model), 8-decimal weights, fractional freight; db tests for the quantity rule, the discount percentage, the import columns and the opening-load stops |
| 11.3 | The replay reads Laporan Penjualan, maps by name and sells to Umum, tunai, `eceran` (decision 138, with the reason); reported per day without payment methods |
| 12.3, 12.5, 12.6, Appendix A | 12.3 #15 settled for the sales export, #19 closed; 12.5 #3 superseded, #9 amended, #11–#13 new; 12.6: Q10's interim cost assumption is outdated (the owner tells the consultant; the consultant files are not edited); `QTY_PECAHAN_TIDAK_VALID` added, `NAMA_TOQOO_GANDA` removed |
| Decisions | 135–145; 8, 30, 47, 107 and 128 amended |
| Departures from the proposal | Proposal section 3's opening count "at Toqoo's Harga Modal" is replaced by the item file's Harga modal, on the owner's decision. [rev 3.4 review] Jobs 4 and 11 of the proposal no longer need the customer list, the unpaid-tempo list or Harga Modal from Toqoo: job 4 is Laporan Penjualan of the replay weeks, job 11 is Laporan Penjualan of Thu 31 Dec and Laporan Stok Aktual (11.2 step 4). Proposal section 8 compares the replayed weeks "per payment method" (go-live check 4); Laporan Penjualan has no payment method, so the replayed weeks are compared per day on the total and the expected drawer, and the per-method comparison rests on the counted days. Toqoo IDs leave the search (decision 140); the change to 8.5 is made in "Revision 3.4 search fixes" below |
| Left to the schema task | `dataconnect/schema/schema.gql`, the migrations other than `0100_hitung.sql` and their tests are another task's in this revision: drop `toko.qty_pecahan_boleh`; add `toko.batas_diskon_bebas_persen`, `toko.ongkir_cepat` and `barang.qty_pecahan_boleh` to the schema, the mutable lists and `_cek_`; drop `pelanggan.nama_toqoo`, `nama_toqoo_kunci` and their index; add `QTY_PECAHAN_TIDAK_VALID` and remove `NAMA_TOQOO_GANDA` in `pesan_kode()` and `PESAN_KODE`; `VKatalog.qty_pecahan_boleh`. [rev 3.4 review] Also: the seed of the Umum customer in `0900_isi_awal.sql` (it still fills `nama_toqoo` and `nama_toqoo_kunci`) and the expected index `pelanggan_nama_toqoo_kunci_uidx` in `0990_periksa.sql`, both dropped with the columns; the catalogue selections and `VKatalog` with 21 fields (20 if `kodeToqoo` is dropped, decision 140); the comment of `barang.qtyPecahanBoleh` copied from 2.3.7 ("one decimal of the unit entered", not "fractions of its base unit"); the base-quantity check of 2.1 rule 7 (decision 151) in `_cek_` / the routines of `simpan_nota`, `simpan_pembelian`, `kirim_hitung` and `sesuaikan_stok`, with their tests (10.2); `muat_saldo_awal` reporting rule-7 failures as `BARIS_TIDAK_VALID` (decision 152); the `impor_barang` warning of decision 156 |

Counts after this revision: 46 tables (27 append-only), 53 actions, decisions to 145, Open 12.3 to #28 (#19 closed), owner questions 12.4 #1–#22, cashier-core points 12.5 #1–#13, consultant questions 12.6 #1–#4 (and one correction for Q10); the rest unchanged.

#### Revision 3.4 search fixes (7 Dec 2026) [rev 3.4]

Independent reviewers ran the search over the owner's item list (2,045 items) with seeded code and word queries and verified a set of fixes; this part makes exactly that set, with the ranking order, digit fuzziness and the "3a" glued-letter case left as they were. Measured before and after with the same harnesses and seeds in a private scratch folder; only aggregates enter the spec (10.5).

| Item | Result |
|---|---|
| S1 A code typed joined | "trk05", "tb17128", "tre176" find their items: name and old names read without separators, from a token start, `PERSIS` to a token end, else `AWALAN`, when the word match failed or was weaker; highlight mapped back to the tokens (8.5.3, decision 146) |
| S2 A letter slipped in a code | Only when nothing matched: one letter edit, never a digit, from a token start of name, code or old name ("tk001as", "khh123wp", "gkd127ss", "fw38"); rows `perkiraan`, under "Mungkin maksud:", Enter adds nothing until one is picked; `jarakAwalan` takes a start offset and `hurufSaja`; p95 about 1.5–1.75 ms at 5,000 items (8.5.3, 8.5.5, 8.5.6, decision 147) |
| S3 Leading zeros | "tk 48", "703", "tk 1 ab" find "TK 048", "S-KR 0703", "TK 001 AB": new tiers `PERSIS_NOL` and `AWALAN_NOL`, each one step below the same match on the number as written; tiers renumbered; `acak.test.ts`'s reference updated (8.5.3, decision 148) |
| S4 Synonyms | `multi`, `bungkus/bks`, `mirror/miror/cermin`, `silikon/silikone/silicone/silicon`; a member of 5 letters or fewer matches only an equal word (8.5.3, 12.5 #7, decision 149) |
| S5 Toqoo IDs | Not indexed: `ItemCari.kodeLain` removed, `kodeToqoo` not read by the device, the index has about half the words (8.5.1, 8.5.2, 8.5.3, 8.5.5, decision 140) |
| S6 Equal matches | `jumlahSetara`; "N barang cocok – ketik ukuran/finishing" when a code is typed and it is above 1 (8.5.3, 8.5.5, decision 150) |
| Tests | New `kode.test.ts`; `cocok`, `emas`, `emas-toko` (a Toqoo ID finds nothing), `jarak`, `normalisasi`, `acak` (reference with the new rules; 300 code-shaped queries), `kinerja` (zero-result timing): 214 tests in 10 files, green; `npm run tipe` green (10.5) |
| Owner's list, before → after | Code queries: first 1,229 → 1,486, first five 1,458 → 1,740, not found 411 → 145 of 2,000; word queries: first 1,046 → 1,062 of 1,076 unambiguous, first five 1,930 → 1,973, not found 51 → 7 of 2,000. Worse: 7 code queries and 1 word query, each listed with its cause in 10.5 |
| Decisions | 146–150; 111, 113, 120 and 140 amended; 12.5 #7 |
| Left as it was | Ranking order (rule 7 before use count was a measured net loss, 8.5.3); digits never fuzzy (decision 111); "3a" read as 3 + a. Optional for the schema task: `kodeToqoo` could leave `VKatalog`, `KatalogKasir` and `KatalogKasirSejak` (and the exact field list of 10.4); until then it is carried and ignored |

Counts after the search fixes: decisions to 150, `test:cari` 214 tests in 10 files; the rest unchanged.

#### Revision 3.4 review (7 Dec 2026)

Reviewers checked rev 3.4 and its search fixes against the spec, the templates, the code and the owner's exports (measured in a private scratch folder; only aggregates are recorded). Every finding was accepted; the keystroke cost of the `_NOL` tiers was recorded rather than changed.

| Finding | Result |
|---|---|
| A measurement's zero-dropped alias kept full rank: "TK 014 G" (G as grams) ranked `PERSIS` for "tk 14" | It ranks `_NOL` like every zero-dropped form (8.5.3 normalisation 6; `kode.test.ts` "tk 14": three items equal; decision 157) |
| A joined text crossing from one number into the next matched as a prefix or exactly ("kt296", "tb499", "tb 171") | At most `PERSIS_NOL`, only to a token end; inside the second number only a guess, shown only when nothing matched (8.5.3, 8.5.5; decision 158) |
| The joined rule and the zero rule did not combine ("trk5", "skr703"); a typed number with zeros ("tk 01 ab") was not equal to "001" | A zero-dropped joined form on both sides, its stripped numbers ending at a name number's end; typed zeros match as `PERSIS_NOL`, never as a prefix (8.5.3; decision 159) |
| The letter-slip fallback scanned every item: texts with a common digit ("qq0q") cost several ms | An index of number-token starts per first digit and a cheap one-edit precheck; "qq0q" and "zz0zz" added to the timing; p95 1.2–1.3 ms at 5,000 items, 0.6–1.3 ms on items shaped like the owner's list (8.5.3, 8.5.6, 10.5; decision 147 amended). The joined match now scans one text of all names (per keystroke p95 on the owner's list 0.30–0.35 → 0.16–0.19 ms) |
| `PERSIS_NOL` above `AWALAN` makes a zero-padded item lead while a code is being typed | Measured and recorded (10.5: 29 of 5,490 prefixes lose the first row against rev 3.2, none at the full text); kept, with the reason (decision 148 amended) |
| The fallback's highlight ended one letter off when a letter was added or dropped | `jarakAwalanUjung` returns where the closest prefix ends, a token end first (8.5.3; `jarak.test.ts`, `kode.test.ts`) |
| Template column M said "empty = Ya for meter", but a re-run keeps the stored value | The column's texts and Rules line say "on the first load"; Cek yellow for a meter item left empty; `impor_barang` warns `PECAHAN_KOSONG_TETAP` (2.3.7, 4.5, Appendix A, templates; decision 156) |
| A unit with a non-whole `isi` could sell a fraction of a whole-unit item | Rule 7 also checks `q × isi` (2.1, 5.3 step 8, 10.2; decision 151); the template's Isi check says it needs Ya |
| Toqoo's Satuan was compared as written; an unmatched unit was taken as base units | Trimmed, without case, through a map of Toqoo's short forms; only single-unit items take QTY as base units; an unmatched line is listed, never subtracted or replayed (4.9, 11.3; decision 153) |
| 8.1 (a) and `operasi.test.ts` said 20 catalogue fields; 8.5.1 omitted `qtyPecahanBoleh` | 21 fields (20 if `kodeToqoo` is dropped); 8.5.1's list and the Revision 3.4 row fixed (8.1, 8.5.1, 10.4) |
| The replay summed the /Inv columns per line and took the discount from the discount columns, which disagree with Toqoo's total | /Inv read once per invoice; discount derived from Toqoo's total; "diskon tidak konsisten" listed (11.3; decision 155, decision 138 amended). Measured: 442 of 6,506 invoices |
| `kode.test.ts` and examples of 8.5 and 10.5 used names from the owner's list | Replaced by an invented catalogue of 45 items with the same shapes, checked against the list; the spec's examples follow it (8.5.3, 8.5.5, 10.5, decisions 146–148). Four vendor-code fragments of `katalog-toko.ts` (rev 3.2) that equal names on the list were renamed the same way ("TH nnn AA" → "TK nnn AB", every "TH" series → "TK"); its tests are unchanged. The working commits made before the review still hold the old test file: whether they are rewritten before a push is the owner's decision |
| Laporan Stok Aktual was not an input of the tools; 11.2 did not say which exports are needed on 31 Dec | `--stok-toqoo` (and `--penjualan`) for `muat-saldo-awal.mjs --dari-opname` and `putar-ulang.mjs`; 11.2 step 4 lists exactly Laporan Penjualan of 31 Dec and Laporan Stok Aktual; Departures note that jobs 4 and 11 no longer need customers, unpaid tempo or Harga Modal; templates notes say only ID and name are sent by the import (4.5, 4.9, 11.2, 11.3) |
| "Its time is Tgl Input" ignored late-typed lines | Count day by Tgl Transaksi, after the reference time by Tgl Input, a line typed on another day listed; the replay's caveat (4.9, 11.3; decision 154) |
| Rule 7 and `muat_saldo_awal`'s refusal code disagreed | `BARIS_TIDAK_VALID` with row numbers for the load (2.1 rule 7; decision 152) |
| 10.2 lacked the quantity rule for purchases, counts, links and `sesuaikan_stok` | Added to `pembelian.test.ts`, `opname.test.ts`, `tautan.test.ts`, `simpan-nota.test.ts` (10.2) |
| The "Left to the schema task" row missed the Umum seed, the expected index, the field count and the `qtyPecahanBoleh` comment | Added, with the new checks of decisions 151, 152 and 156 (Revision 3.4 table) |
| Leftovers of the old Toqoo wording and headings | 4.6 step 4a and decision 95 reason (goods on the shelf arrive through the count and load); the `VKatalog` comment; decision 142's reason (one item file for both stores); the hard rule names `batas_diskon_bebas_persen`; 2.3.7 heading names column M |
| 11.2 step 5.3 reconciled the stock value against the count sheets, which carry no money | Item count and total quantity against the sheets; the value against the `--coba` total of count × Harga modal, with Harga modal 0 items listed |
| Two cost figures for the fallback; 8.5.6 pointed at 8.5.7 for the owner's list; no Decisions row in the search-fix table | One figure per measurement; the reference is 10.5; "Decisions" row added |
| templates notes: Harga modal "owner-pending, spec 12.5" | "spec 12.5 #13" |

Tests: `npm run test:cari` 222 tests in 10 files; `python3 tools/templat/test_checks.py` 341 checks, 0 failures (status yellow count 12); `npm run test:hitung` and `npm run tipe` green. Left to the schema task (another task's files): the base-quantity check (decision 151) in `_cek_` and the routines of `simpan_nota`, `simpan_pembelian`, `kirim_hitung` and `sesuaikan_stok`, with their tests; `muat_saldo_awal`'s `BARIS_TIDAK_VALID` for rule 7 (decision 152); `PECAHAN_KOSONG_TETAP` in `pesan_kode()` and `PESAN_KODE`, and its warning in `impor_barang` (decision 156); the items of the Revision 3.4 "Left to the schema task" row.

Counts after the review: decisions to 159; Appendix A gains one warning (`PECAHAN_KOSONG_TETAP`); `test:cari` 222 tests in 10 files; the rest unchanged.

### Revision 3.5 (7 Dec 2026): the milestone 1b review [rev 3.5]

Reviewers checked the build of milestone 1b (sign-in and PIN, Pengaturan, Barang and Pelanggan with their imports; `functions/src/pin.ts`, `db/migrations/0200_bantuan.sql`, `0300_amplop.sql`, `0420_aksi_master.sql`, `packages/kontrak`, `tools/pengguna.mjs`) against this spec, reproduced each finding on a scratch database, and a second pass verified the fixes and swept for new issues. This revision records the rules the code now follows where the spec was silent, contradicted itself or was weaker than the build needed; the code is changed to match in the same round. Tests use invented items, customers and users only.

| Item | Result |
|---|---|
| A PIN check could be brute-forced by reusing one device key (each wrong guess replayed the first answer, nothing counted) | The function records every check under a random key of its own; a verdict only on a fresh, unlocked answer; the locked state is an `ok` answer with `data.terkunci` and a device-only text, no `PIN_TERKUNCI` code (2.3.5, Appendix A; decision 161) |
| The lock could be reset with the asker's own PIN between guesses at an approver's PIN | A right try resets the count only when every wrong try of the run was on that target, in the order serialized under the asker's row lock (2.3.5; decision 163) |
| Any user's PIN could be checked from any store | Only a target who is `kasir_senior` or `pemilik` of the envelope store; else `BUKAN_ANGGOTA`, nothing counted, no verdict (2.3.5, 4.5; decision 162) |
| The PIN function could be kept busy (a 32 MiB scrypt per call, no throttle) | The asker's lock is read before any scrypt; more than 10 calls per uid in 60 s → `SIBUK` for 5 minutes; memory and concurrency set (2.3.5; decision 164) |
| The 2.3.5 salt was "16 random bytes"; the build derives it so that a resend replays | Described as built: `HMAC-SHA256(pepper, 'garam\|' \|\| kunci \|\| '\|' \|\| uid)`, first 16 bytes, stored in `v1$<salt>$<hash>` (2.3.5; decision 160) |
| `simpan_pin` and `simpan_pengguna` let a pemilik of one store act on a user of the other store; two owners could switch each other off at once; a uid like `a:b` was accepted | Pemilik of every store of the target; `:` refused; the pemilik stores locked before `PEMILIK_TERAKHIR`, which the row now lists (2.3.5, 4.5; decision 165) |
| `simpan_pin` and `catat_coba_pin` existed in the code (55 actions) but not in 4.5; 7.4 named a native `SimpanHashPin` | Two rows added to 4.5; 7.4 says the actions replace `SimpanHashPin`; Appendix B lists the new helpers and bodies (decision 175) |
| A cashier could change the NPWP/NIK of a commission customer; `simpan_pelanggan` refused a faktur customer with two `simpan_nota` codes | Owner-only identity fields on a commission or faktur customer; `IDENTITAS_TIDAK_VALID {kolom, sebab: 'faktur_pajak'}` (4.5; decision 166) |
| 4.3 "unknown keys are ignored" against the refusal of `g` and `t`, and of an object under an unknown key | Ignored whatever the value's type; `satuan_harga.g` and `pelanggan.t` are the two deliberate exceptions (4.3, 1.6; decision 167) |
| Invisible characters (U+00A0, U+200B, soft hyphen, bidi, variation selectors, fillers) passed `^\S{1,20}$` in codes | A character allowlist in the actions and in zod; the row rule stays as the backstop (4.5; decision 168) |
| Route C detected with `MEMBER` labelled the setup login C on PG 16 | `USAGE`, superusers excluded; the pipeline must not set `createrole_self_grant` to include `inherit` (4.1, 10.3; decision 169) |
| `impor_barang` read the tables before its locks and never took 7103; an import price change had no audit row; `impor_pelanggan` wrote a stale merge over a concurrent edit | Every active store locked in ascending id, then 7103, before any read; prices audited per store; customers merged again under the row lock (4.5, 4.6; decision 170; decision 87 amended) |
| Under REPEATABLE READ a call that waited on a lock read stale rows until some later statement failed | The key lock, `_kunci_toko` and `_kunci_supplier` raise 40001 themselves after a wait (4.2, 4.3; decision 171) |
| `325.000` or `350,000` in a price cell was stored as Rp 325 or Rp 350 | Whole-number cells take a JSON integer or digits only; `.` or `,` is a row error; quantities are strings above 0 (1.6, 4.5; decision 172) |
| The 4.5 catalogue row said Satuan & Harga keys a..f, the Imports rule reads H's marker; the build put unmatched Barang K names in `peringatan` | Keys a..f and h, h never stored; `laporan.supplier_belum_cocok [{baris, kode, nama}]` in the answer (4.5, 4.6; decision 173) |
| `tools/pengguna.mjs` took the password as an argument, and an account made without one had no way to set it | No argument; random password or `POS_SANDI`; Lupa sandi on the sign-in screen, with the cashier core (0.1, 7.1, Appendix A; decision 174) |
| Left as they were | Tests only (the `PECAHAN_KOSONG_TETAP` cases, the exact code of the route B slip test) and the audit store of customer rows (`toko_id` NULL as 4.3 already says for global rows) needed no spec change |

Counts after this revision: 46 tables (27 append-only), 55 actions (with `simpan_pin` and `catat_coba_pin`), decisions to 175 (87 amended), Appendix A unchanged in its codes (one device-only text for the PIN lock and two for Lupa sandi); the rest unchanged.

### Revision 3.6 (7 Dec 2026): the cashier core review [rev 3.6]

Reviewers checked the cashier core (`0400_aksi_nota.sql`, `0410_aksi_kas.sql`, `0440_aksi_persetujuan_cetak.sql`, `packages/kontrak`, `web/`) against this spec and reproduced each finding on a throwaway database or the fake-backend build. Every finding was checked against the code and the spec; each fix has a test that fails before it (`db/tests/ikatan-persetujuan.test.ts`, `web/test/tinjauan.test.tsx`, `web/test/cetak.test.ts`, `db/tests/kontrak.test.ts`).

| Item | Result |
|---|---|
| A Koreksi or Batalkan approval was not tied to its nota: an approval for nota A ended nota B (two reports) | Bound by `nota_id` (4.5 "Approval use"; decision 176) |
| A senior's self-approval rule could be bypassed: a self-approved Batalkan of a transfer nota used on a cash nota, or a self-approved Batalkan of the `-K` replacement of a cash nota | Bound by nota (176); own Batalkan barred when anything was paid, own Koreksi barred when money goes back (decision 178) |
| Cart approvals checked only `total ≤ nilai_banding`, so a larger discount or a lower manual price passed (two reports); a tempo approval was usable for another customer | Each kind's figure required in `rincian` and compared at use; a Koreksi approval bounds the replacement total from below (decision 177). The spec named `nilai_banding` only: spec point 12.5 #14 |
| A Koreksi of an overdue tempo nota made the debt current without a tempo approval | The old nota's overdue balance still counts (decision 179; the suggested "keep the old due date" is barred by the row rule `jatuh_tempo ≥ tanggal`); 12.5 #16 |
| Kasir stayed "Tidak ada koneksi" after the connection came back, with Simpan disabled while "Periksa nota ini" asked to press it | The failed flag clears on the browser's `online` event and on any read that succeeds (the catalogue poll, "Periksa nota ini") (0.1, 6.3) |
| A tempo nota paid in part later could not be cancelled from Riwayat (`PENGEMBALIAN_WAJIB` every time; tunai hard-coded) | Riwayat offers tunai or transfer (with a reference) and follows the database's answer (`PENGEMBALIAN_WAJIB` → resend with the method; `MUATAN_TIDAK_VALID {kolom: 'pengembalian'}` → resend without), same key |
| Enter before the next frame added a row of the stale list | Enter, Shift+Enter and F2 run the search on the newest text when a frame is pending (8.5.5, decision 147) |
| A new approval request after a rejection reused the first request's key (`KUNCI_SUDAH_DIPAKAI`) | A new key after each ok `minta_persetujuan` answer (6.3 rule 1) |
| The delivery fee was printed twice (item line and summary) | Printed once, in the summary (5.4; decision 180) |
| The web printed through its own twin of `notaUntukCetak` | The web prints through kontrak's mapper (1.6; decision 181) |
| Escape on an empty search box left the list open | Closes the list until the next input (8.5.5) |
| Left as they were | The fake backend (`web/src/data/palsu.ts`) also kept a refused key, unlike the database (10.2 `idempotensi.test.ts`: "a refusal, then the same key with a fixed payload, gives ok"); fixed with the Riwayat test |

Counts after this revision: 46 tables, 55 actions, decisions to 181, Appendix A unchanged (no new code: every refusal above uses `PERSETUJUAN_TIDAK_COCOK`, `PERSETUJUAN_SENDIRI_DILARANG`, `TEMPO_JATUH_TEMPO` or `MUATAN_TIDAK_VALID`); Appendix B lists the 5-argument `_pakai_persetujuan`.

### Revision 3.7 (7 Dec 2026): verification of the cashier core [rev 3.7]

A verifier ran the cashier core after revision 3.6 against probes on a throwaway database. Each finding below was reproduced, fixed and given a test that fails before the fix (`db/tests/ikatan-persetujuan.test.ts`, `web/test/ikatan.test.tsx`, `web/test/palsu.test.ts`, `db/tests/kontrak.test.ts`).

| Item | Result |
|---|---|
| A senior's own Batalkan approval of an unpaid tempo nota stayed usable after a transfer pelunasan of the whole bill; the Batalkan then refunded it in tunai from the drawer (the verifier's "residual probe") | The self-approval rules are judged again at use with the money that goes back then (`uang_kembali`), also for Koreksi and for an approval the senior decided and then uses (4.5 "Approval use"; decision 183) |
| A cart approval (discount, manual price, cheaper tier, delivery fee, tempo) was bound to its figure but not to the sale it was asked for: it could be used on another sale of the store with the same or smaller figures, and (except tempo) for another customer | The spec gives a cart no id before it is saved (`keranjang_id` is for `simpan_keranjang` only, from 1 Feb). The smallest binding it allows: the request names the key the cart will be saved under (`rincian.kunci_perangkat`, the device's one key per cart, 6.3 rule 1, stored as `nota.kunci_perangkat`) and its customer; a manual price approval covers one line (4.5; decision 182). Kasir asks with both and drops every cart approval when the customer changes |
| The fake backend lacked the senior limit, the self-approval rules (own Batalkan of a paid nota, own Koreksi with money back, own kas keluar above the free limit, own from the phone), refused an approval of another kind as `PERSETUJUAN_TIDAK_DITEMUKAN` and checked the approval of a Batalkan before `PENGEMBALIAN_WAJIB` | Mirrors the database, so the screens can be tested on these refusals (decision 184) |
| Left as they were | The approval's line number (`rincian.baris`, sent by Kasir for the screen) is not compared: removing a line above renumbers the lines. A Koreksi's cart approvals use the `koreksi_nota` key; its screen followed the same day ("Revision 3.7 web") |

Counts after this revision: 46 tables, 55 actions, decisions to 184, Appendix A and Appendix B unchanged (no new code or function: the refusals use `PERSETUJUAN_TIDAK_COCOK`, `PERSETUJUAN_SENDIRI_DILARANG` and `MUATAN_TIDAK_VALID`).

### Revision 3.7 web (7 Dec 2026): the cashier core's screens completed [rev 3.7]

The web part of the cashier core (0.1 "Sun 20 Dec, first") was finished against the spec as it stood after revision 3.7. Each item has a test: `web/test/koreksi.test.tsx`, `web/test/batal.test.tsx`, `web/test/kunci.test.tsx`, `web/test/cetak.test.ts`, `db/tests/kontrak.test.ts`, `tests/emu/web-adapter.test.ts`, `tests/emu/web.test.ts` and the browser smoke test `web/e2e/asap.mjs`.

| Item | Result |
|---|---|
| Koreksi had no screen | Riwayat → `Koreksi nota` → Kasir in Koreksi mode → one `koreksi` approval → `koreksi_nota` → `NOTA PENGGANTI <old>-K` (4.5 "The Koreksi screen"; decision 187) |
| A kwitansi reprinted from the print list was laid out by a web-only mapper without the bill or the balances | kontrak's `kwitansiDariBaca` and the wider `AntrianCetak` read (1.6, 8.2; decision 185) |
| `kunci_layar_menit` was stored but nothing locked the screen | The lock opens with the user's password until the PIN phase (2.3.5; decision 186); its texts are in Appendix A's device-only texts |
| Batalkan with a refund by transfer and the follow of the database's refund answer had no screen test | `web/test/batal.test.tsx` |
| The counter PIN approval had no browser test against the emulators | `tests/emu/web.test.ts`: the senior sets a PIN through `pinPos` `atur`, a wrong PIN is refused, the right one approves a discount, the nota stores the approval |
| The fake backend gave non-hex ids to held notas and refunds (refused as `MUATAN_TIDAK_VALID` by kontrak's `Id` when sent back, so Lanjutkan of a held nota failed), and `batalkan_nota` answered a refund id other than the row it wrote | Fixed in `web/src/data/palsu.ts`; caught by the browser smoke test |
| Left as they were | A two-store cart is still refused on save until `simpan_keranjang` (from 1 Feb; decision 188). The lock-screen PIN, its counter and take-over by PIN stay in the PIN phase (12.3 #13) |

Counts after this revision: 46 tables, 55 actions, decisions to 188 (decision 181 amended by 185), Appendix A gains device-only texts for the screen lock and no code, Appendix B unchanged.

### Revision 3.7 review (7 Dec 2026): review of the cashier core's database and screens [rev 3.7]

A review reproduced six findings on a throwaway database and the fake build. Each was checked against the code and the spec, fixed, and given a test that fails before the fix: `db/tests/ikatan-persetujuan.test.ts`, `db/tests/kas.test.ts`, `web/test/palsu.test.ts`, `web/test/koreksi.test.tsx`, `web/test/pelanggan-cart.test.tsx`, `web/test/kunci.test.tsx`.

| Item | Result |
|---|---|
| The refund a Batalkan or Koreksi paid at use was never compared with what the approver saw: a cashier's Batalkan of an unpaid tempo nota approved by a senior, then a transfer pelunasan, refunded the whole bill in tunai; a Koreksi approved as "Kurang bayar" refunded after a pelunasan; the Koreksi screen reused such an approval after `KOREKSI_SELISIH_TIDAK_VALID` | `uang_kembali` not above `greatest(0, −nilai_selisih)` of the request, for every approver (4.5 "Approval use"; decision 189). The text "no more money goes back than the approver saw" of the `total_baru` check was true only while nothing was paid after the decision, and is corrected. The screen asks a new approval when the money back grows, and shows the database's refund on `PERSETUJUAN_TIDAK_COCOK {kolom: 'uang_kembali'}` |
| `catat_kas_keluar` used the approval with no check at use, so a senior could approve a cashier's kas keluar above the free limit and take the cash themselves | Judged again at use (decision 190); the fake mirrors it |
| Koreksi found the old nota's customer in the first 200 customers by name: with more, the replacement silently became Pelanggan umum with the old tier and faktur flag (also a held cart) | Read by id (`PelangganById`, 8.2); Simpan waits and is refused on the device when it cannot be read (decision 191) |
| The screen lock lived in one tab's session storage while the Firebase session is persistent: a new tab or a reopened app was unlocked | `localStorage`, every tab follows, a stale last activity locks on start; only a password clears it (2.3.5; decision 192) |
| Koreksi offered the other store's items; a Koreksi with one asked and got an approval before `BARANG_TOKO_LAIN` | The search offers only the old nota's store; a line of another store is refused on the device first (decision 191) |
| A cart that moved to the other store kept the first store's customer terms (tier, tempo limit) on screen and offered Tempo on them | The customer is read again for the new store; the customer-bound approvals go; a customer the store lacks becomes Pelanggan umum, said on the screen (decision 191) |
| Left as they were | Use of an approval is still not bound to its requester (decision 190, reason). A store with more than 200 customers still pages `DaftarPelanggan` in the picker by what is typed (20 rows), as before |

Counts after this revision: 46 tables, 55 actions, decisions to 192 (decisions 177, 183, 186 and 187 amended by 189–192), 8.2 gains `PelangganById`, Appendix A unchanged in its codes (two device texts of the Kasir screen are quoted in 4.5 "The Koreksi screen"), Appendix B unchanged (the 4-argument `_pakai_persetujuan` stays listed).

### Revision 3.8 (7 Dec 2026): the deploy pipeline [rev 3.8]

0.1 row "Fri 18 Dec": the deploy pipeline and `terapkan-sql` tested against the emulator. Built: `.github/workflows/rilis.yml` and `uji.yml`, `tools/rilis.mjs` and `tools/lib/rilis.mjs`, the `hosting` block of `firebase.json`, the tools' tests (`tools/uji/`, `npm run uji:alat`) and the emulator rehearsal (`npm run uji:rilis-emu`), and the owner's guide `docs/release-guide.md`. Where the spec was silent or contradicted itself:

| Item | Result |
|---|---|
| 1.5's order did not say how the first run works: `dataconnect:sql:migrate` needs an instance, which only the first SQL Connect deploy creates | Step 0 `pastikan-instance` (1.5 "The pipeline as built") |
| 7.3 named "the pipeline's setup step" without placing it or saying which role may create `pos_peran_fungsi` on Cloud SQL | After step 1, before step 2, as `cloudsqlsuperuser`; decision 169 checked by the step (decision 195; 12.3 #29) |
| 8.2 put the role timeouts in `terapkan-sql`, which runs as the owner role, on roles that are not logins | On the login roles, by the setup step, a refusal a warning (decision 195; 12.3 #30) |
| 10.2 named `periksa.yml` for the CI tests; 11.1 and the repository use it for the owner's health check | `uji.yml` (decision 198) |
| How the app reaches the devices was not specified | Firebase Hosting in step 3 (decision 197) |
| The functions depend on the workspace package `@pos/kontrak`, which Cloud Build cannot install | Compiled into `functions/vendor/kontrak` on the runner (decision 196) |
| "After closing", and a release crossing 07:00 | Start before 06:00 or from 18:00; step 4 always `--darurat` (decision 194) |
| How production is approved | The same run after practice, the typed project id, the owner's account (decision 193) |
| Left as they were | The order of steps 1 to 5; never `--force`; `kosongkan-produksi` and the opening-load jobs of 11.2 (built with their tools, by Sat 26 Dec); `tools/uji-coba/` |
| Outside the files this revision could change | `functions/src/index.ts` must set `serviceAccount: "pos-fungsi@"` on `aksiPos` and `pinPos` (7.3); the smoke test fails until it does |

Counts after this revision: 46 tables, 55 actions, decisions to 198, 12.3 to 31, Appendix A and Appendix B unchanged (no SQL function or code added).

### Revision 3.8 purchases (7 Dec 2026): Supplier and Pembelian built [rev 3.8]

0.1 row "Sun 20 Dec, then": the back end of Supplier and Pembelian (3.7, 4.6–4.8, the 4.5 rows of the thirteen purchase actions, the 8.4 read side the screens need, no reports yet). Built: `db/migrations/0450_aksi_pembelian.sql` (the thirteen bodies and their helpers), the purchase approval kinds in `0440_aksi_persetujuan_cetak.sql`, the views `VUtangSupplier`, `VSaldoSupplier`, `VKasPembelianTunai` (schema.gql) and the reads `DaftarSupplier`, `PembelianById`, `PembelianByNomor`, `KasPembelianTunai`, `TagihanSupplier`, `SaldoSupplier` (baca.gql, class pembelian), the payloads and answers in `packages/kontrak`, and the tests `supplier`, `pembelian`, `penyelesaian`, `utang`, `stok-nilai` (db/tests), additions to `samaan` and `kontrak`, and `tests/emu/pembelian.test.ts`. Where the spec was silent or contradicted itself:

| Item | Result |
|---|---|
| 4.6 step 5b carried `retur_toqoo` onto the `pindah_lapisan` pair, which the 2.3.20 row rule refuses | Not carried; the nota references go on both rows (decision 199) |
| 4.6 `simpan_pembagian_ongkir` step 8 wrote an `ongkir_susulan` row for every line, which the 2.3.36 row rule refuses for `ongkir_satuan` 0 | No row for such a line, `ONGKIR_NOL` (decision 200) |
| 4.5 named `rujukan_id` for the purchase approvals but not who asks, what `rincian` holds or what the use compares | Decision 201 |
| Koreksi's carried payments, the faktur state, the faktur number format, the senior's limits, credit onto a reversed bill, "after the payment", a PPN decision of 0 | Decisions 202–206 |
| The views' bill ids and the sign of a credit; no read named for `VSaldoSupplier` | Decision 207 |
| Left as they were | `_stok_pada` and `_nilai_fifo_pratinjau` (4.9, the stock count), the report views (`VLaporanPembelian`, `VLaporanPembelianBaris`, `VLaporanOngkir`, `VPpnMasukan`) and the `PerluKeputusanPpn` / `PpnMasukan` reads come with the reports (0.1 "no reports yet"); `pajak_surut` stays `PERSETUJUAN_BELUM_DIDUKUNG` |

Counts after this revision: 46 tables, 55 actions, decisions to 208, 8.2 gains `SaldoSupplier`, Appendix A unchanged (every purchase code was already listed), Appendix B gains the [rev 3.8] bullet of the 0450 helpers that `periksa_aturan` now pins.

### Revision 3.8 web (7 Dec 2026): the Supplier and Pembelian screens [rev 3.8]

The web side of the purchase back end above: `web/src/hal/Supplier.tsx` (list, the owner's edit, store terms, import of sheet "Supplier"), `web/src/hal/FormPembelian.tsx` (entry with lines in the units bought, PPN preview, faktur, pay now or attach counter cash; Koreksi), `web/src/hal/Pembelian.tsx` (a period's bills, the detail with faktur record and cancel, cash linking, Batalkan, the freight bill and its reversal), `web/src/hal/UtangSupplier.tsx` (debt and credit per supplier, payment over chosen bills, credit move, payment reversal with tarik), the adapter reads (`adapter.ts`, `firebase.ts`) and the fake (`palsu.ts`, `palsu-beli.ts`). Where the spec was silent:

| Item | Result |
|---|---|
| No read for the tax rows, a period's bills or the payment list; the menu could not tell whether a senior may buy | Decision 209 |
| No screen, routes or role gate for Supplier, Pembelian and Utang supplier | Decision 210 |
| How the screen arrives at `total_tampil` | Decision 211 |
| How the browser reads the import template | Decision 212 |
| The default `tarik` after `PEMBAYARAN_SUDAH_DIPINDAH` | Decision 213 |
| How the purchase approval kinds are asked and decided on the web | Decision 214 |
| A settled or reversed purchase is not in `TagihanSupplier` | Decision 215 |
| Stock changed by purchases and the device copy | Decision 216 |
| What the fake keeps | Decision 217 |
| `bayar_supplier` refused `kredit: null`, which the payload schema allows | Fixed in `0450_aksi_pembelian.sql`, a case added to `utang.test.ts` (decision 218) |

Tests: `web/test/pembelian-palsu.test.ts` (the fake's rules, the helpers, the .xlsx reader), `web/test/pembelian.test.tsx` (the screens: a kasir blocked, the owner's purchase with PPN paid off, a senior's purchase with the owner's PIN, a payment reversal with tarik, the import's row errors), two steps in `web/e2e/asap.mjs`, and `tests/emu/web.test.ts` (the owner's purchase with PPN in the browser against the emulators: the stock and the debt, then the payment clears it).

Counts after this revision: 46 tables, 55 actions, decisions to 218, 8.2 gains `PengaturanPajakToko`, `DaftarPembelian` and `DaftarPembayaranSupplier`, Appendix A and Appendix B unchanged (no code or SQL function added).

### Revision 3.8 review (7 Dec 2026): review of Supplier and Pembelian and the deploy settings [rev 3.8]

A review reproduced nine findings on throwaway databases and the fake build. Each was checked against the code and the spec; all nine were confirmed (findings 3 and 6 are one defect) and fixed with a test that fails before the fix: `db/tests/stok-nilai.test.ts`, `db/tests/pembelian.test.ts`, `db/tests/utang.test.ts`, `db/tests/samaan.test.ts`, `functions/test/opsi.test.ts`, `web/test/pembelian.test.tsx`, `web/test/pembelian-palsu.test.ts`.

| Item | Result |
|---|---|
| Late freight on a layer partly sold in fractions booked two separately rounded parts (1.0 m bought, 0.5 m sold, freight Rp 1: Rp 2 booked), in no rounding row; the reversal at later quantities never netted it | The layer's whole share posted once and split; the reversal the same; the 2.3.36 row rule follows (3.7, 4.6; decision 219). A seeded run on a meter item now keeps money = stock value + HPP + rounding after every step. Left as it was: with fractional quantities the ledger may still differ from Σ `bb(qty_sisa·effective cost)` and a fully cancelled history may leave HPP at ±Rp 1, because a sale and its return are each rounded at the cost of their own moment (4.7 Identities: "rounding of fractional quantities may differ") |
| `putuskan_ppn_masukan` let the non-PKP store mark a PKP supplier's input PPN credited, though it is in that store's cost | A PKP buyer is required (4.6; decision 220) |
| `tarik` had no cap on a bill not reversed: a reversed payment could be taken back from an unrelated bill, which then owed more than its invoice | Capped at what the bill has been paid, entries of one bill summed (4.8 step 6; decision 221; the fake too) |
| A freight split by value over goods bought at 0 answered a bare `MUATAN_TIDAK_VALID`; step 6 said it could not happen | `MUATAN_TIDAK_VALID {kolom: 'metode', sebab: 'bobot_nol'}`; step 6 corrected (decision 222) |
| One supplier invoice (or ekspedisi bill number) entered in CV and TOKO2 at the same moment was saved in both: the other-store check ran under the caller's store lock only | The supplier-document lock, lock order 2b (4.6, 4.7; decision 223) |
| After a Koreksi that left the replacement paid off, the owner could not cancel the original supplier payment from the web: the replacement was not among the open bills, so the proposal and the form had only the reversed bill | `TagihanSupplierSemua` (8.2); the proposal reads every bill, the owner can add any bill that holds money (decision 225, amends 213) |
| The functions did not set `serviceAccount: "pos-fungsi@"`, which 7.3 and the smoke test require | Set on `aksiPos` and `pinPos`, linted by `functions/test/opsi.test.ts` (decision 224); the deploy revision's open row above is closed |
| The purchase preview showed codes (`Belum bisa dihitung: SUPPLIER_PKP_BELUM_DIKETAHUI`) where every other screen shows the Appendix A text | `PESAN_KODE` text, the code as the small "Kode:" line (no spec change: Appendix A already gives the texts) |

Counts after this revision: 46 tables, 55 actions, decisions to 225 (decision 213 amended by 225, decision 206's "tarik is accepted whenever sent" narrowed by 221), 8.2 gains `TagihanSupplierSemua`, Appendix A unchanged (the refusals reuse `KEPUTUSAN_PPN_TIDAK_SESUAI`, `TARIK_LEBIH_DARI_KREDIT` and `MUATAN_TIDAK_VALID` with new `rincian`), Appendix B gains `_kunci_dokumen_supplier` (pinned by `periksa_aturan`).
