# Phase 1 build spec: POS on SQL Connect (Data Connect) + PostgreSQL

Version 2, 6 Dec 2026: version 1 revised against the spike report and two independent reviews (fidelity and engineering). Every review issue and what was done with it is in the "Review log" at the end. For the builders of Phase 1. Written in English. Domain names (tables, columns, routines, codes, screen text) are Indonesian and must be used exactly as written here.

Sources, in order of authority:
1. `docs/proposal-phase0.md` (approved), including the owner's 9A answers and the 9B defaults.
2. `docs/pos-app-build-brief-2026-12.md`, where the proposal is silent.
3. `docs/pertanyaan-konsultan-pajak.md`, for the tax defaults that apply until the consultant answers.
4. The import templates: `scratchpad/job2/templates-notes.md` (version 2).
5. The emulator spike: `scratchpad/p1/spike-report.md` and `scratchpad/p1/spike/logs/*`. It ran SQL Connect emulator 3.4.29 against PostgreSQL 16.15, with firebase-tools 15.38.1 and Node 22.23.5.

Markers used below:
- **[Builder decision]** marks a choice the sources leave open. Each one has a one-line reason and is listed again in section 12.
- **[Spike: …]** marks a point that the spike proved on the emulator. The named log file holds the evidence.
- **[Checked 6 Dec: …]** marks a point settled by a quick experiment on local PostgreSQL 16.15 or by the SQL Connect 3.4.29 prelude while revising this spec (scripts in `scratchpad/p1/rev-cek/`).
- **[Open 12.3 #n]** marks a point neither the spike nor a local check could settle. The working assumption is stated with it, and 12.3 says where it is settled (the first local emulator test or the trial on Google) and what the fallback is.

Hard rules that apply everywhere:
- **Devices ask, the database decides.** A device never sends a total, tax, cost, nota number, date or time for the database to use. The only money a device sends is money a person typed: discount, delivery fee, cash received, commission amount, and a manual price that has been approved. The device also sends `total_tampil`, but only as a check.
- **The caller uid never comes from the device.** In route A and route B it comes from `auth.uid` inside the SQL Connect operation, through `{_expr: "auth.uid"}` or `uidPemanggil_expr`. In route C it comes from `request.auth.uid` in the function. In jalur S (the server function, after a PIN check) it comes from the verified approver. No connector operation has a uid variable that a device can fill.
- **Every sale is recorded on the store that owns the item.** No routine, payload field or setting lets an item of one store appear on another store's nota. `BARANG_TOKO_LAIN` refuses that. A cart with items of both stores is saved by `simpan_keranjang` as two notas, one per owning store (from 1 Feb 2027). No path saves a sale without a nota, a number and its ledger rows.
- **Only the owner opens the second store's reports and stock value** (proposal section 3, decided 6 Dec). Cashiers still sell its items, print and reprint its notas, take its tempo payments and close its drawer. The rule is a store setting, `toko.laporan_pemilik_saja` (true for `TOKO2`), and every read is classified in the per-store read matrix (8.1). A `konsultan` membership in a store is granted only by the owner (`ubah_keanggotaan` is role P), and on a `laporan_pemilik_saja` store it still sees no reports.
- **Every typed money figure is limited by role or needs approval** (proposal section 3): nota discount (`batas_diskon_bebas`), delivery fee (`batas_ongkir_bebas`), cash out (`batas_kas_keluar_bebas`), manual price (always), commission amount (at most the nota total, recorded only).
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

---

## 1. Repository layout

### 1.1 Tree

```
/                                   repo root (POS-INDO-HPL)
├─ package.json                     npm workspaces; root scripts (1.4)
├─ package-lock.json                committed
├─ .nvmrc                           24
├─ tsconfig.base.json               TS 6.0, strict, module/moduleResolution "nodenext", target ES2023
├─ vitest.config.ts                 test.projects: hitung, db, fungsi, emu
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
│  └─ kontrak/                      [Builder decision] shared between web, functions and tests (1.6)
│     └─ src/{aksi.ts,kode.ts,muatan.ts,jawaban.ts,uuid.ts,cetak.ts,index.ts}
├─ functions/                       Cloud Functions (Node 24): route C now; PIN, user admin and approvals later
│  ├─ package.json
│  ├─ src/{index.ts,aksi-pos.ts,db.ts}
│  └─ test/aksi-pos.test.ts
├─ web/                             later (React 19.3, Vite 8.4, Tailwind 4.3, vite-plugin-pwa 2.0, React Router 8.5)
├─ tests/emu/                       end-to-end tests against the emulators (10.4)
└─ tools/
   ├─ pg-lokal.mjs                  local PG16: mulai | henti | status | pastikan | psql
   ├─ emu.mjs                       emulator against local PG: mulai | henti | uji | skema | bangun
   ├─ terapkan-sql.mjs              migration applier (1.5)
   ├─ periksa.mjs                   runs periksa_aturan(<lingkungan>) and prints the JSON
   ├─ muat-saldo-awal.mjs           opening-load tool: maps Toqoo keys, checks, --coba dry run, calls muat_saldo_awal (4.5, 11.2)
   ├─ pengguna.mjs                  owner's user tool (Admin SDK): creates Auth accounts with the pos_anggota claim (7.1)
   ├─ kosongkan-produksi.mjs        empties production before the first real nota; deleted after 3 Jan (11.2)
   ├─ lib/{koneksi.mjs,migrasi.mjs} shared by the tools and by db/tests
   └─ uji-coba/                     trial kit (section 11; built in the next run)
```

`web/` is created later. Until then the root `workspaces` lists only `packages/*` and `functions`.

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
No generated SDK in Phase 1 until web/ exists. When web/ is added, add `generate: javascriptSdk:` pointing into web/.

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

### 1.4 Root `package.json`

```json
{
  "name": "pos-indo-hpl",
  "private": true,
  "type": "module",
  "workspaces": ["packages/*", "functions"],
  "engines": { "node": ">=22.23.5" },
  "scripts": {
    "test": "npm run test:hitung && npm run test:db && npm run test:emu",
    "test:hitung": "vitest run --project hitung",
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
- `packages/kontrak` depends on `zod` `^4.0.0`.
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
| `0010_dasar.sql` | `tanggal_wib`, `bagi_bulat`, `pesan_kode`, `_tolak`, `_kode_dari_sqlstate`, payload readers `_m_*` |
| `0020_tabel_tangan.sql` | `rahasia_pengguna` (CREATE TABLE IF NOT EXISTS) |
| `0030_penjaga.sql` | `_penjaga()`, `_tanpa_truncate()`, and attaching both to all 28 tables (2.3) |
| `0040_cek.sql` | the `_cek_<tabel>()` row-rule functions and their `<tabel>_cek` triggers (section 2) |
| `0050_indeks.sql` | hand-written non-unique indexes (2.4) |
| `0100_hitung.sql` | `pecah_ppn`, `bagi_proporsional`, `hitung_nota` (3.6) |
| `0200_bantuan.sql` | `_peran_boleh`, `_cek_pemanggil`, `_kunci_toko`, `_nomor_nota_berikut`, `_pengaturan_pajak_berlaku`, `_harga_berlaku`, `_saldo_tempo`, `_ambil_stok_fifo`, `_audit`, `_catat_galat` |
| `0300_amplop.sql` | `_proses_aksi`, `jalankan_aksi`, `jalankan_aksi_server`, `jalankan_aksi_pipa`, the `permintaan_aksi` trigger, the public per-action functions |
| `0400_aksi_nota.sql` | `_aksi_simpan_nota` (later: koreksi, batalkan, kertas, tahan, keranjang) |
| `0410_aksi_kas.sql` | `_aksi_buka_sesi_kas` (later: tutup, kas, setor, tempo) |
| `0420_aksi_master.sql` | master-data actions |
| `0430_aksi_stok.sql` | `sesuaikan_stok`, `muat_saldo_awal` |
| `0440_aksi_persetujuan_cetak.sql` | approvals and printing |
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

### 1.6 `packages/kontrak` [Builder decision]

It holds the action names, the role matrix, the code → message table, the zod payload schemas and the answer types, all in one place. Reason: web, functions and tests must not each keep their own copy.

- `aksi.ts`: `export const AKSI = [...] as const` (the 4.5 list); `PERAN_AKSI: Record<Aksi, Peran[]>`; `JALUR_AKSI: Record<Aksi, Jalur[]>`. A db test compares these with the SQL functions `_peran_boleh()` and `_jalur_boleh()`.
- `kode.ts`: `PESAN_KODE: Record<string, string>`, equal to SQL `pesan_kode()` (Appendix A). A db test compares the two.
- `muatan.ts`: one zod schema per action payload (`MuatanSimpanNota`, …). Field names are exactly those of section 5 and 4.5. zod 4 rules [Checked 6 Dec, Context7 zod v4 source]:
  - ids use `z.preprocess(normalUuid, z.guid())`, never `z.uuid()`: `z.uuid()` enforces RFC 9562 version and variant bits and refuses the seeded Umum id `00000000-0000-0000-0000-000000000001`;
  - records use the two-argument form `z.record(z.string(), z.unknown())`; the one-argument form does not type-check in v4;
  - money is `z.number().int()` within the 4.3 reader bounds; quantities are strings matching the `_m_qty` pattern, never numbers.
- `jawaban.ts`: `Jawaban<TData>`, shaped as in 4.2.
- `uuid.ts`: `normalUuid(s)` returns lower-case with dashes. SQL Connect returns UUIDs as 32 hex characters with no dashes in generated reads; routine answers use dashes. Always compare after `normalUuid`.
- `cetak.ts`: `notaDariBaca(r: HasilNotaById): NotaLengkap` turns the `NotaById` read into the 5.4 shape (UUIDs through `normalUuid`, numerics as strings); `notaUntukCetak(n: NotaLengkap): NotaCetak` is the **only** mapper from a nota to the printed layout, used for the first print (from the `simpan_nota` answer) and for every reprint (from `notaDariBaca`) (5.4).

---

## 2. Tables (28)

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
7. **Quantities** are `numeric(14,3)`. Phase 1 sells whole units only: `toko.qty_pecahan_boleh` is `false`, so `QTY_HARUS_BULAT` refuses fractions. The tables already accept 3 decimals.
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
| `tambah` (append-only) | pengaturan_pajak, harga, piutang_awal, nota, baris_nota, pembayaran, kejadian_nota, mutasi_stok, mutasi_uang, permintaan_persetujuan, log_audit, daftar_galat, batch_saldo_awal | only inside a routine (`pos.rutin` set) | refused `HANYA_TAMBAH` | refused |
| `bebas_tambah` | permintaan_aksi | allowed (route B inserts through SQL Connect) | refused | refused |
| `ubah` + column list | toko, pengguna, keanggotaan_toko, rahasia_pengguna, penghitung_nota, barang, barang_toqoo, satuan_jual, pelanggan, syarat_pelanggan_toko, lapisan_stok, sesi_kas, nota_ditahan, antrian_cetak | only inside a routine | only inside a routine, and only the listed columns, else `KOLOM_TIDAK_BOLEH_DIUBAH` | refused |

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
  awalanNota: String! @unique(indexName: "toko_awalan_nota_uidx")  # awalan_nota ^[A-Z0-9]{2,5}$; may change only while the store has no nota
  mulaiJual: Date!                           # mulai_jual: first WIB date a nota may be saved (CV 2027-01-01, store 2 2027-02-01)
  modalAwalDefault: Int64!                   # modal_awal_default 0..100000000 (300000)
  batasPersetujuanSenior: Int64!             # batas_persetujuan_senior (3000000)
  batasKasKeluarBebas: Int64!                # batas_kas_keluar_bebas (500000)
  batasDiskonBebas: Int64!                   # batas_diskon_bebas (0)
  batasOngkirBebas: Int64!                   # batas_ongkir_bebas 0..100000000 (500000): a typed delivery fee above it needs approval
  stokMinus: String!                         # stok_minus 'peringatan'|'blokir' ('peringatan')
  salinanCetak: Int!                         # salinan_cetak 1..5 (2)
  kunciLayarMenit: Int!                      # kunci_layar_menit 1..60 (5)
  qtyPecahanBoleh: Boolean!                  # qty_pecahan_boleh (false)
  bayarCampurBoleh: Boolean!                 # bayar_campur_boleh (false; Phase 1 = one method per nota)
  transferAktif: Boolean!                    # transfer_aktif (true): payment method Transfer offered in this store
  tempoAktif: Boolean!                       # tempo_aktif (true): payment method Tempo offered in this store
  laporanPemilikSaja: Boolean!               # laporan_pemilik_saja: only pemilik opens this store's reports and stock value (CV false, TOKO2 true)
  aktif: Boolean!
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
- Mutable: `nama, nama_nota, npwp, alamat, telepon, rekening_bank, awalan_nota, mulai_jual, modal_awal_default, batas_persetujuan_senior, batas_kas_keluar_bebas, batas_diskon_bebas, batas_ongkir_bebas, stok_minus, salinan_cetak, kunci_layar_menit, qty_pecahan_boleh, bayar_campur_boleh, transfer_aktif, tempo_aktif, laporan_pemilik_saja, aktif, diubah_pada, diubah_oleh`.
- **Payment methods (Pengaturan, proposal 8).** [Builder decision] The Phase 1 payment-method setting is: Tunai always on; Transfer and Tempo switchable per store (`transfer_aktif`, `tempo_aktif`); the transfer account(s) printed on the nota are the free text `rekening_bank`. Reason: the proposal lists "payment methods" under Pengaturan, and the brief's screen 15 names them, but neither asks for methods beyond Tunai, Transfer and Tempo.
- `laporan_pemilik_saja` is set to `true` for `TOKO2` by `pasang_awal`, and changing it is role P only.
- `_cek_toko` enforces:
  - the formats above;
  - `awalan_nota` unchanged if any `nota` row exists for the store;
  - `mulai_jual` unchanged if any `nota` exists with `tanggal < NEW.mulai_jual`.
- PKP status is **not** on toko. It lives in `pengaturan_pajak`, which has a start date. [Builder decision] Reason: the proposal makes PPN "a setting with a start date".

#### 2.3.2 `pengaturan_pajak` — append-only
```graphql
type PengaturanPajak @table(name: "pengaturan_pajak")
  @unique(indexName: "pengaturan_pajak_toko_berlaku_dibuat_uidx", fields: ["toko", "berlakuMulai", "dibuatPada"]) {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # toko_id
  berlakuMulai: Date!                        # berlaku_mulai; on insert must be >= tanggal_wib(ctx.waktu)
  pkp: Boolean!                              # false = no PPN (store 2 for now)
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
  catatan: String
  dibuatPada: Timestamp!
  dibuatOleh: String!
}
```
The effective row for (toko, date): the row with the largest `berlaku_mulai <= date`; on a tie, the latest `dibuat_pada`. See `_pengaturan_pajak_berlaku` (4.3).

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
  peran: String!                             # 'pemilik'|'kasir_senior'|'kasir'|'konsultan'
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
- **PIN hash.** `pin_hash = 'v1$' || scrypt(HMAC-SHA256(pepper, PIN), salt, N=2^15, r=8, p=1)` with a 16-byte random salt, all computed in the server function. The pepper is a 32-byte secret in Secret Manager, readable only by the PIN function's service account, and never stored in the database or the repository. Reason: a 6-digit PIN has only 10^6 values, so a bare scrypt hash that leaks through a SQL Connect log could be brute-forced; without the pepper it cannot (proposal 3: a PIN "must not travel through SQL Connect, where it could end up in a log").
- **The counters count approval tries asked by this user**, not tries on this user's PIN: `salah_berturut` and `terkunci_sampai` on row U lock U's own requests after 5 wrong tries for 15 minutes (proposal 3: "counted against the person at the till who is asking … a cashier cannot lock your PIN by guessing"). The per-device lock-screen counter is designed in the PIN phase (12.3 #13).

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

#### 2.3.7 `barang` — mutable (template sheet Barang, columns A, B, D–K)
```graphql
type Barang @table(name: "barang") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!                                # toko_id: owning store, set once (template E)
  kode: String!                              # kode ^\S{1,20}$ (template A); immutable
  kodeKunci: String! @unique(indexName: "barang_kode_kunci_uidx")  # kode_kunci = lower(kode); global, case-insensitive uniqueness
  nama: String!                              # nama 1..100 (template B)
  kategori: String!                          # kategori 1..40 (template D)
  satuanDasar: String!                       # satuan_dasar 1..20 (template F); may change only while the item has no mutasi_stok
  tebalMm: Float @col(dataType: "numeric(6,2)")      # tebal_mm 0..200 (template G)
  ukuranLembar: String                       # ukuran_lembar <=40 (template H)
  volumeM3: Float @col(dataType: "numeric(12,5)")    # volume_m3 >0 and <10, 5 decimals (template I)
  stokMinimum: Float @col(dataType: "numeric(14,3)") # stok_minimum >=0, whole (template J); NULL = no warning
  supplierUtama: String                      # supplier_utama <=100 (template K; typed name in Phase 1)
  kodeBarangDjp: String                      # kode_barang_djp <=20 (job 12)
  aktif: Boolean!
  dibuatPada: Timestamp!
  dibuatOleh: String!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
- Mutable: `nama, kategori, satuan_dasar, tebal_mm, ukuran_lembar, volume_m3, stok_minimum, supplier_utama, kode_barang_djp, aktif, diubah_pada, diubah_oleh`.
- `kode` and `kode_kunci` are unique across **both** stores, as the template requires.
- Template column C (Toqoo IDs) goes to `barang_toqoo`. Template column L (Catatan) is not imported.

#### 2.3.8 `barang_toqoo` — mutable (template Barang column C) [Builder decision: the 28th table]

Reason: the templates propose a mapping "Kode Toqoo → Barang, many to one" for the opening load, the replay and Piutang awal lookups.
```graphql
type BarangToqoo @table(name: "barang_toqoo", key: "kodeKunci") {
  kodeKunci: String!                         # kode_kunci = lower(trim(kode_toqoo)) PK
  kodeToqoo: String!                         # kode_toqoo as typed, 1..100
  barang: Barang!                            # barang_id
  dibuatPada: Timestamp!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
Mutable: `kode_toqoo, barang_id, diubah_pada, diubah_oleh`. An import re-run may move an ID to another item, and the import report shows that.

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

#### 2.3.11 `pelanggan` — mutable (template Pelanggan, columns A–I, R, S, T)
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
  namaToqoo: String                          # nama_toqoo <=100 (T); never printed
  namaToqooKunci: String @unique(indexName: "pelanggan_nama_toqoo_kunci_uidx")  # lower(trim(nama_toqoo)); NULLs allowed
  aktif: Boolean!
  dibuatPada: Timestamp!
  dibuatOleh: String!
  diubahPada: Timestamp!
  diubahOleh: String!
}
```
- Mutable: `nama, telepon, alamat, jenis, orang_badan, jenis_identitas, nomor_identitas, jenis_nota_biasa, terima_komisi, rekening_komisi, status_ptkp, catatan_kasir, nama_toqoo, nama_toqoo_kunci, aktif, diubah_pada, diubah_oleh`.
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
  nomorAsal: String!                         # nomor_asal: Toqoo nota number 1..40
  tanggalAsal: Date!
  jatuhTempo: Date!                          # >= tanggal_asal
  jumlah: Int64!                             # amount still owed at load, > 0
  batchSaldoAwal: BatchSaldoAwal!            # batch_saldo_awal_id
  catatan: String
  dibuatPada: Timestamp!
  dibuatOleh: String!
}
```
- The open balance is `jumlah − Σ pembayaran.jumlah WHERE piutang_awal_id = id AND jenis = 'pelunasan'`.
- No PPN. Rows cannot be corrected or cancelled.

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
- `tugas_coretax` rows are written by `koreksi_nota` and `batalkan_nota` when the old nota has a `coretax` row (proposal 6 rule 6: "the app opens a Coretax task (faktur pengganti or pembatalan)"). The task is done when a `coretax` row is added to the replacement (pengganti) or to the old nota with status `dibatalkan` (pembatalan).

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
  biayaSatuan: Int64!                        # biaya_satuan: cost per base unit, whole rupiah, >= 0
  sumber: String!                            # 'saldo_awal'|'penyesuaian'|'pembelian' (Phase 2)
  batchSaldoAwal: BatchSaldoAwal
  dibuatPada: Timestamp!
}
```
Mutable: `qty_sisa`. A sale lowers it. A cancellation that returns stock to its original layer raises it again, never above `qty_masuk`.

#### 2.3.20 `mutasi_stok` — append-only
```graphql
type MutasiStok @table(name: "mutasi_stok") {
  id: UUID! @default(expr: "uuidV4()")
  toko: Toko!
  barang: Barang!
  lapisanStok: LapisanStok                   # lapisan_stok_id; NULL for an open movement
  tanggal: Date!                             # WIB
  waktu: Timestamp!
  jenis: String!                             # 'penjualan'|'koreksi'|'pembatalan'|'saldo_awal'|'penyesuaian'
  qty: Float! @col(dataType: "numeric(14,3)")  # signed base units, <> 0 (sale negative)
  biayaSatuan: Int64!                        # layer cost, or the provisional cost when terbuka
  nilai: Int64!                              # signed; = sign(qty) * bagi_bulat(|qty|*1000 * biaya_satuan, 1000)
  terbuka: Boolean!                          # true = sold below zero, no layer (settled in Phase 2)
  biayaSementara: Boolean!                   # true when biaya_satuan is provisional
  nota: Nota
  barisNota: BarisNota
  membalikMutasiId: UUID @unique(indexName: "mutasi_stok_membalik_uidx")  # membalik_mutasi_id: the movement this one reverses (once)
  batchSaldoAwal: BatchSaldoAwal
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
- `Σ lapisan_stok.qty_sisa` = `Σ mutasi_stok.qty` over the movements that have a `lapisan_stok_id`, because every layer is created together with its incoming movement.
- So stock = `Σ qty_sisa + Σ qty` of the open movements (`terbuka`).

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
  selisih: Int64                             # = uang_dihitung - uang_seharusnya (signed)
  catatanTutup: String
}
```
Mutable: `toko_terbuka, ditutup_oleh, ditutup_pada, uang_seharusnya, uang_dihitung, selisih, catatan_tutup`. They change once, while `OLD.ditutup_pada IS NULL`. Closing sets `toko_terbuka = NULL`.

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
  persetujuanId: UUID
  catatan: String                            # <=200
  returToqoo: Boolean!                       # retur_toqoo: refund for a Toqoo-era sale (consultant Q12: flagged); jenis 'pengembalian' only
  dibuatOleh: String!
  permintaanAksiId: UUID
  dibuatPada: Timestamp!
}
```
Rows with `retur_toqoo = true` (here and in `mutasi_stok`) are listed apart in the closing summary and in every later report, so they can be moved between the two sets of books when the consultant answers question 12.

Sign rule (checked):
- Positive: `penjualan, pelunasan_tempo, pelunasan_piutang_awal, kas_masuk_lain`.
- Negative: `pengembalian, biaya, pembelian_tunai, prive, komisi_dibayar, kas_keluar_lain`.
- `setor_bank`: negative on `laci`, positive on `rekening` (two rows per deposit).

Expected drawer = `sesi_kas.modal_awal + Σ jumlah WHERE sesi_kas_id = s AND tempat = 'laci'`. That covers every term of the proposal's section 7 item 3 formula.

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
  jalur: String!                             # 'A'|'B'|'C'|'S'|'T'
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
  jenisAksi: String!                         # 'koreksi'|'batalkan'|'harga_manual'|'diskon'|'ongkir'|'tingkat_murah'|'tempo_lewat'|'kas_keluar'|'nota_kertas'|'penyesuaian_stok'
  nota: Nota                                 # the nota concerned, if any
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
  catatan: String
  dibuatOleh: String!
  dibuatPada: Timestamp!
}
```
Loading the same batch twice is refused by the unique index (`BATCH_SUDAH_DIMUAT`, checked in the routine before the insert).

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
- all 28 tables exist;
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
- A new row must have `berlaku_mulai >= tanggal_wib(ctx.waktu)`, which means no back-dating (`TANGGAL_BERLAKU_LAMPAU`).
- Seed rows, entered by `tambah_pengaturan_pajak` at setup:
  - **CV, from 2027-01-01:** `pkp true`, `tarif_ppn_bp 1200`, `11/12`, `harga_termasuk_ppn true`, `urutan_coretax`, `per_baris` for Faktur, `total` for Eceran, `koreksi_bulan_lalu_kurangi_ppn false`, `komisi 50 % / 500 bp`, `kode_transaksi_default '04'`.
  - **Store 2, from 2027-02-01:** `pkp false`, other fields the same.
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
| `bagiProporsional(jumlah: number, bobot: string[]): number[]` | `bagi_proporsional(p_jumlah bigint, p_bobot numeric[]) RETURNS bigint[]` | Weights ≥ 0 with at most 5 decimals, given as decimal strings in TS; both sides scale them to integers ×10^5 first, so the floor is exact. Floor shares, leftover to the largest weight (ties: lowest index) |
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

TS-only now, SQL in their phase [Builder decision; reason: Phase 1 does not use them]. These exist so that all 9 fixtures are tests:
- `hargaSebelumPpn(total)` = `bb(total·100, 111)`, for purchases (fixtures 4, 5);
- `ongkosAngkut(volume_milli, tarif_per_m3, biaya_tetap)`;
- `bagiOngkosAngkut(ongkos, volumes[])` = `bagiProporsional`;
- `biayaPerLembar(bagian, qty)` = `bb`;
- `marginPermil(hargaJual, modal)` = `bb((hj − modal)·1000, hj)`;
- `grossUpKomisi(diterima, tarifBp)` = `{bruto: bb(diterima·10000, 10000 − tarifBp), pph: bruto − diterima}`;
- `ppnBulanan(keluaran[], masukan)`;
- `pphBadanFasilitas(peredaran, pkp)`: share `bb(pkp·4_800_000_000, peredaran)` at 11 %, the rest at 22 %.

---

## 4. Routines

### 4.1 Conventions

- **One action = one PL/pgSQL body function** `_aksi_<aksi>(ctx jsonb, m jsonb) RETURNS jsonb`. The body returns `{"data": {...}, "peringatan": [...]}`, or refuses with `_tolak`. Each body starts with the membership and role check `_cek_pemanggil(ctx)`.
- **Public entry per action** (tools and tests; owner role only; routes A and C call the generic `jalankan_aksi`):

  `<aksi>(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`, whose body is `SELECT jalankan_aksi('<aksi>', p_uid, p_toko, p_kunci, p_muatan)`.

  Example: `simpan_nota(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`.
- **Generic entries:**
  - `jalankan_aksi(p_aksi text, p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`. Jalur is `'C'` when `pg_has_role(session_user, 'pos_peran_fungsi', 'MEMBER')` (route C's login), else `'A'`. No session setting is read: a GUC is not a gate.
  - `jalankan_aksi_server(...)`, same arguments. Jalur is `'S'`. It is called only from `server.gql` NO_ACCESS operations (7.4).
  - `jalankan_aksi_pipa(...)`, same arguments. Jalur is `'T'`, with `now()`. For the pipeline tools (`muat_saldo_awal`, setup). EXECUTE is held by the owner role only.
  - `_jalankan_aksi_pada(p_waktu timestamptz, p_aksi, p_uid, p_toko, p_kunci, p_muatan) RETURNS jsonb`. Jalur is `'T'`, with the given time. It lives in `db/latihan/9000_waktu_uji.sql`, so it exists only locally, in tests and on the practice copy, never in production; EXECUTE is held by the owner role only. See section 9.
- `jalankan_aksi`, `jalankan_aksi_server`, `jalankan_aksi_pipa`, `_permintaan_aksi_proses` (the route B trigger) and the public entries are `SECURITY DEFINER SET search_path = public, pg_temp`, owned by `firebaseowner_posdb_public`. Reason: callers hold EXECUTE on the entry only, never on the bodies or the tables' write paths.
- **Privileges** (`0980_hak.sql`, re-applied on every run, after every function file) [Checked 6 Dec: PostgreSQL grants EXECUTE to PUBLIC by default, and the Firebase CLI grants the writer role EXECUTE on all functions]:
  1. `REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, firebasewriter_posdb_public, firebasereader_posdb_public;` and `ALTER DEFAULT PRIVILEGES FOR ROLE firebaseowner_posdb_public IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;`.
  2. Writer-role allowlist (the role SQL Connect runs as): `jalankan_aksi`, `jalankan_aksi_server`, and the functions used inside `@view` SQL: `tanggal_wib`, `bagi_bulat`, `_saldo_tempo`, `_iso`. Nothing else: route B's trigger is SECURITY DEFINER, and a trigger fires without EXECUTE on its function [Checked 6 Dec].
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
    WHEN p_muatan IS NOT NULL AND octet_length(p_muatan::text) > 262144 THEN 'MUATAN_TERLALU_BESAR'
    WHEN p_kunci IS NULL OR p_toko IS NULL OR p_aksi IS NULL
         OR p_muatan IS NULL OR jsonb_typeof(p_muatan) <> 'object' THEN 'MUATAN_TIDAK_VALID'
    WHEN coalesce(p_uid, '') = ''                    THEN 'PENGGUNA_TIDAK_DIKENAL'
    WHEN NOT _aksi_dikenal(p_aksi)                   THEN 'AKSI_TIDAK_DIKENAL'
    WHEN NOT (p_jalur = ANY (_jalur_boleh(p_aksi)))  THEN 'JALUR_TIDAK_BOLEH'
  END;

  IF v_kode IS NULL THEN
    -- 2. key lock and replay: only an 'ok' answer is final
    PERFORM pg_advisory_xact_lock(7101, hashtext(p_kunci::text));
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
DECLARE r permintaan_aksi;
        v_jalur text := CASE WHEN pg_has_role(session_user, 'pos_peran_fungsi', 'MEMBER') THEN 'C' ELSE 'A' END;
BEGIN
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

**Store lock** `_kunci_toko(p_toko uuid)`: `PERFORM pg_advisory_xact_lock(7102, hashtext(p_toko::text))`.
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

**FIFO with a below-zero open movement and provisional cost** `_ambil_stok_fifo(ctx jsonb, p_barang uuid, p_qty numeric, p_jenis text, p_nota uuid, p_baris uuid) RETURNS jsonb {nilai, peringatan}`:
```sql
v_sisa := p_qty;                                    -- base units, > 0
FOR v_l IN SELECT * FROM lapisan_stok
            WHERE barang_id = p_barang AND qty_sisa > 0
            ORDER BY tanggal_masuk, dibuat_pada, id FOR UPDATE LOOP
  EXIT WHEN v_sisa = 0;
  v_ambil := least(v_sisa, v_l.qty_sisa);
  UPDATE lapisan_stok SET qty_sisa = qty_sisa - v_ambil WHERE id = v_l.id;
  v_nilai := bagi_bulat(v_ambil * 1000 * v_l.biaya_satuan, 1000);
  INSERT INTO mutasi_stok (id, toko_id, barang_id, lapisan_stok_id, tanggal, waktu, jenis, qty,
      biaya_satuan, nilai, terbuka, biaya_sementara, nota_id, baris_nota_id, dibuat_oleh, permintaan_aksi_id, dibuat_pada)
  VALUES (gen_random_uuid(), v_toko, p_barang, v_l.id, v_tanggal, v_waktu, p_jenis, -v_ambil,
      v_l.biaya_satuan, -v_nilai, false, false, p_nota, p_baris, v_uid, v_pid, v_waktu);
  v_total := v_total + v_nilai; v_sisa := v_sisa - v_ambil;
END LOOP;
IF v_sisa > 0 THEN                                  -- sold below zero
  SELECT biaya_satuan INTO v_biaya FROM lapisan_stok WHERE barang_id = p_barang
   ORDER BY tanggal_masuk DESC, dibuat_pada DESC, id DESC LIMIT 1;   -- last known cost (used-up layers count)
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
- Settlement of open movements against a later purchase is Phase 2.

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

Unknown keys in a payload are ignored. [Builder decision] Reason: an older device can then talk to a newer database; `versi` covers breaking changes.

### 4.4 `buka_sesi_kas` (full)

- Public entry: `buka_sesi_kas(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`.
- Payload: `{ "versi": 1, "modal_awal": 300000, "catatan": null }`.
- Roles: `kasir`, `kasir_senior`, `pemilik`.

```sql
CREATE OR REPLACE FUNCTION _aksi_buka_sesi_kas(ctx jsonb, m jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  v_toko uuid := (ctx->>'toko_id')::uuid; v_waktu timestamptz := (ctx->>'waktu')::timestamptz;
  v_tanggal date := (ctx->>'tanggal')::date; v_t toko; v_s sesi_kas; v_modal bigint; v_catatan text;
  v_id uuid := gen_random_uuid(); v_peringatan jsonb := '[]';
BEGIN
  PERFORM _cek_pemanggil(ctx);                                           -- 1
  PERFORM _m_versi(m, 1);                                                -- 2 (VERSI_MUATAN_TIDAK_DIDUKUNG unless versi = 1)
  v_modal := _m_uang(m, 'modal_awal', true, 'modal_awal', 0, 100000000);
  v_catatan := _m_teks(m, 'catatan', false, 'catatan', 200);
  PERFORM _kunci_toko(v_toko);                                           -- 3
  SELECT * INTO v_t FROM toko WHERE id = v_toko;
  SELECT * INTO v_s FROM sesi_kas WHERE toko_terbuka = v_toko;           -- 4
  IF FOUND THEN
    PERFORM _tolak('SESI_SUDAH_DIBUKA', jsonb_build_object('sesi_kas_id', v_s.id,
      'tanggal', v_s.tanggal, 'dibuka_oleh', v_s.dibuka_oleh));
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
  RETURN jsonb_build_object('data', jsonb_build_object('sesi_kas', jsonb_build_object(
    'id', v_id, 'toko_id', v_toko, 'tanggal', v_tanggal, 'modal_awal', v_modal,
    'dibuka_oleh', ctx->>'uid', 'dibuka_pada', _iso(v_waktu))), 'peringatan', v_peringatan);   -- 8
END $$;
```
- An open session from an earlier day must be closed first (`SESI_SUDAH_DIBUKA`, with its date in `rincian`).
- `toko_terbuka @unique` backs this up even without the lock.
- Refusal codes: `MUATAN_TIDAK_VALID`, `VERSI_MUATAN_TIDAK_DIDUKUNG`, `SESI_SUDAH_DIBUKA`, plus the caller-check codes.

### 4.5 Catalogue

Common to all entries:
- Every action has the public entry `<aksi>(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb`, and the answer is the 4.2 envelope. The table gives only the payload, the `data` shape, the roles, the allowed routes (jalur), and the codes the action adds to the common ones.
- Common codes for every action: `MUATAN_TIDAK_VALID`, `MUATAN_TERLALU_BESAR`, `VERSI_MUATAN_TIDAK_DIDUKUNG`, `AKSI_TIDAK_DIKENAL`, `AKSI_BELUM_TERSEDIA`, `JALUR_TIDAK_BOLEH`, `KUNCI_SUDAH_DIPAKAI`, `TOKO_TIDAK_DIKENAL`, `TOKO_NONAKTIF`, `PENGGUNA_TIDAK_DIKENAL`, `BUKAN_ANGGOTA`, `PERAN_TIDAK_BOLEH`, and the error codes `BENTROK_DATA`, `ATURAN_DILANGGAR`, `SIBUK`, `GALAT_SISTEM`. A statement timeout is a request failure, not a code (4.2).
- Every payload starts with `"versi": 1`.

Role sets: **J** = `kasir, kasir_senior, pemilik`. **S** = `kasir_senior, pemilik`. **P** = `pemilik`. `konsultan` runs no actions.
Route sets: **D** = `A, B, C, T` (device routes plus tests). **SV** = `S, T` (server function after a PIN or phone check). **TL** = `T` only (tools run from the pipeline).

| Action | Roles | Jalur | Payload (besides `versi`) | `data` | Extra codes | Phase 1 slot |
|---|---|---|---|---|---|---|
| `simpan_nota` | J | D | section 5 | `{nota, antrian_cetak_id}` | section 5 | **full now** |
| `buka_sesi_kas` | J | D | `{modal_awal, catatan}` | `{sesi_kas}` | `SESI_SUDAH_DIBUKA` | **full now** (4.4) |
| `tutup_sesi_kas` | J | D | `{sesi_kas_id, uang_dihitung, catatan, minta_cetak, perangkat}` | `{sesi_kas: {…, uang_seharusnya, uang_dihitung, selisih}, ringkasan: {per_jenis: {<jenis>: jumlah}, jumlah_nota, total_penjualan, diskon: [{nomor, jumlah, persetujuan_id}], ongkir_disetujui: [{nomor, ongkir, persetujuan_id}], persetujuan: [{id, jenis_aksi, nomor, nilai_banding, diminta_oleh, diputuskan_oleh, cara, catatan, sendiri}], kas_keluar: [{jenis, jumlah, catatan, dibuat_oleh, persetujuan_id}], koreksi_batal: [{nomor, jenis, nota_pengganti, alasan}], tempo_hari_ini: [{nomor, pembeli_nama, jumlah, jatuh_tempo}], retur_toqoo: [{tabel, id, jumlah_atau_qty, catatan}]}, antrian_cetak_id}`. The lists cover the store's business date of the session | `SESI_TIDAK_DITEMUKAN`, `SESI_SUDAH_DITUTUP` | by 20 Dec |
| `catat_kas_masuk` | J | D | `{jenis: 'kas_masuk_lain', jumlah, catatan}` (catatan required) | `{mutasi_uang: {id, jumlah}}` | `SESI_KAS_BELUM_DIBUKA`, `SESI_KAS_HARI_LALU` | by 20 Dec |
| `catat_kas_keluar` | J | D | `{jenis: 'biaya'\|'pembelian_tunai'\|'prive'\|'komisi_dibayar'\|'pengembalian'\|'kas_keluar_lain', jumlah, catatan (required), persetujuan_id, retur_toqoo: bool (default false; true only with jenis 'pengembalian', for a refund of a sale made in Toqoo before the first selling day; the catatan names the Toqoo nota)}` | `{mutasi_uang}` | `KAS_KELUAR_PERLU_PERSETUJUAN` (jumlah > `batas_kas_keluar_bebas` without an approval), `PERSETUJUAN_*`, session codes | by 20 Dec (approval 21–23 Dec) |
| `setor_bank` | J | D | `{jumlah, referensi, catatan}` | `{mutasi_uang: [laci, rekening]}` | session codes | by 20 Dec |
| `terima_pembayaran_tempo` | J | D | `{nota_id \| piutang_awal_id (exactly one), metode: 'tunai'\|'transfer', jumlah, uang_diterima, referensi, minta_cetak, perangkat}` | `{pembayaran: {id, sisa_sesudah}, antrian_cetak_id}` (kwitansi) | `TAGIHAN_TIDAK_DITEMUKAN`, `TAGIHAN_SUDAH_LUNAS`, `BAYAR_LEBIH_DARI_SISA`, `NOTA_SUDAH_BERAKHIR`, `UANG_KURANG`, session codes | by 20 Dec |
| `tahan_nota` | J | D | `{nama_tahan, keranjang: <simpan_nota payload>}` | `{nota_ditahan: {id}}` | — | by 20 Dec (cut first if late) |
| `lanjutkan_nota_ditahan` | J | D | `{nota_ditahan_id, status: 'dilanjutkan'\|'dibuang'}` | `{nota_ditahan: {id, status, keranjang}}` | `NOTA_DITAHAN_TIDAK_DITEMUKAN`, `NOTA_DITAHAN_SUDAH_SELESAI` | by 20 Dec |
| `minta_cetak` | J | D | `{jenis_dokumen, nota_id \| pembayaran_id \| sesi_kas_id, salinan, perangkat}` | `{antrian_cetak: {id, cetak_ulang}}` | `DOKUMEN_TIDAK_DITEMUKAN` | 21–23 Dec |
| `tandai_cetak` | J | D | `{antrian_cetak_id, status: 'dicetak'\|'dibatalkan'}` | `{antrian_cetak}` | `ANTRIAN_TIDAK_DITEMUKAN`, `ANTRIAN_SUDAH_SELESAI` | 21–23 Dec |
| `minta_persetujuan` | J | D | `{jenis_aksi, nota_id, alasan, rincian}`. The database computes `nilai_banding` and `nilai_selisih` from `rincian` (for example the new cart for `koreksi`); the device never sends them | `{permintaan_persetujuan: {id, kedaluwarsa_pada, nilai_banding}}` | `NOTA_TIDAK_DITEMUKAN`, `ALASAN_WAJIB` | 21–23 Dec |
| `putuskan_persetujuan` | S | SV | `{permintaan_id, keputusan: 'disetujui'\|'ditolak', cara: 'pin_di_kasir'\|'ponsel', catatan}`. The approver is `ctx.uid`, verified by the server function. `catatan` is required to approve a `tempo_lewat` request (proposal 5) | `{putusan: {id, sendiri}}` | `ALASAN_WAJIB` (tempo_lewat approved without catatan), `PERSETUJUAN_TIDAK_DITEMUKAN`, `PERSETUJUAN_KEDALUWARSA`, `PERSETUJUAN_SUDAH_DIPUTUSKAN`, `BATAS_PERSETUJUAN_LEWAT` (senior and `nilai_banding > batas_persetujuan_senior`), `PERSETUJUAN_SENDIRI_DILARANG` (senior's own Batalkan of a nota with a tunai payment, or own `kas_keluar` above the limit; any `penyesuaian_stok` not decided by `pemilik`) | 21–23 Dec |
| `koreksi_nota` | J | D | `{nota_id, alasan, persetujuan_id, pengganti: <simpan_nota payload without versi and pembayaran>, selisih: {metode: 'tunai'\|'transfer'\|'tempo', uang_diterima, referensi} \| null}`. The database computes the difference; the device only chooses how it is settled | `{nota_lama: {id, nomor}, nota_baru: <as simpan_nota>, pindahan, selisih: {arah: 'tambah'\|'kembali'\|'nol', jumlah, pembayaran_id}, tugas_coretax}` | `NOTA_TIDAK_DITEMUKAN`, `NOTA_SUDAH_BERAKHIR`, `KOREKSI_SELISIH_TIDAK_VALID`, `PERSETUJUAN_*`, every `simpan_nota` code | 21–23 Dec |
| `batalkan_nota` | J | D | `{nota_id, alasan, persetujuan_id, pengembalian: {metode: 'tunai'\|'transfer', referensi} \| null}` | `{nota: {id, nomor, status: 'dibatalkan'}, pengembalian: {jumlah, pembayaran_id} \| null, tugas_coretax}` | `NOTA_TIDAK_DITEMUKAN`, `NOTA_SUDAH_BERAKHIR`, `PENGEMBALIAN_WAJIB` (paid amount > 0 and `pengembalian` null), `PERSETUJUAN_*`, session codes | 21–23 Dec |
| `simpan_nota_kertas` | J | D | `{nomor_kertas, tanggal_kertas, persetujuan_id, nota: <simpan_nota payload without versi>}` | `{nota}` | `NOMOR_KERTAS_SUDAH_ADA`, `TANGGAL_KERTAS_TIDAK_VALID` (in the future, or before `mulai_jual`), `PERSETUJUAN_*`, every `simpan_nota` code | 24–30 Dec |
| `sesuaikan_stok` | S | D | `{barang_id, arah: 'tambah'\|'kurang', qty, alasan, biaya_satuan \| null, retur_toqoo: bool (default false; tambah only: goods sold in Toqoo before the first selling day and brought back), persetujuan_id}` (the approval must be decided by `pemilik`). `biaya_satuan` may be sent by `pemilik` only, and only with tambah; otherwise the cost is the newest layer's cost (`BIAYA_TIDAK_DIKETAHUI` warning if none). Reason: only the owner sees cost (proposal 5) | `{mutasi_stok: [{id, qty, terbuka}]}`; `biaya_satuan` and `nilai` are added only when the caller is `pemilik` | `BARANG_TIDAK_DITEMUKAN`, `QTY_TIDAK_VALID`, `ALASAN_WAJIB`, `PERAN_TIDAK_BOLEH {kolom: 'biaya_satuan'}`, `PERSETUJUAN_*` | 24–30 Dec |
| `muat_saldo_awal` | P | TL | `{jenis: 'stok'\|'piutang_awal'\|'modal_awal', nomor_batch, berkas_sha256, tanggal, jumlah_baris, total_nilai, baris: [...]}`. stok rows: `{no, kode_barang, qty, biaya_satuan, tanggal_masuk}` (qty and cost per base unit); piutang rows: `{no, kode_pelanggan, nomor_asal, tanggal_asal, jatuh_tempo, jumlah}`; modal_awal: `baris: [{no: 1, jumlah}]`, which opens the store's first `sesi_kas`. Called only through `jalankan_aksi_pipa` by `tools/muat-saldo-awal.mjs` (below) | `{batch: {id, jumlah_baris, total_qty, total_nilai}}` | `BATCH_SUDAH_DIMUAT`, `TOTAL_KONTROL_BEDA`, `BARIS_TIDAK_VALID` (rincian: row numbers), `BARANG_TOKO_LAIN`, `PELANGGAN_TIDAK_DITEMUKAN`, `SESI_SUDAH_PERNAH_ADA` | 24–30 Dec |
| `simpan_toko` | P | D | `{<toko fields of 2.3.1 except kode>}`, including `batas_ongkir_bebas`, `transfer_aktif`, `tempo_aktif`, `laporan_pemilik_saja` | `{toko}` | `AWALAN_SUDAH_DIPAKAI` | by 13 Dec |
| `catat_coretax` | P | D | `{nota_id, coretax_nomor, coretax_tanggal, coretax_status}` (typed from Coretax after the owner's or consultant's upload) | `{kejadian_nota: {id}}` | `NOTA_TIDAK_DITEMUKAN`, `NOTA_BUKAN_FAKTUR` (an eceran nota) | about 10 Jan 2027 (before the first monthly Coretax upload) |
| `tambah_pengaturan_pajak` | P | D | `{<pengaturan_pajak fields of 2.3.2>}` | `{pengaturan_pajak}` | `TANGGAL_BERLAKU_LAMPAU`, `PENGATURAN_PAJAK_TIDAK_DIDUKUNG` | by 13 Dec |
| `simpan_barang` | P | D | `{barang: {id \| null, kode, nama, …}, satuan: [{id \| null, satuan, isi, kode_satuan_djp, urutan, aktif}], kode_toqoo: [..]}` | `{barang, satuan}` | `KODE_SUDAH_DIPAKAI`, `SATUAN_DASAR_WAJIB_ISI_1`, `SATUAN_DASAR_TERKUNCI` | by 13 Dec |
| `ubah_harga` | P | D | `{harga: [{satuan_jual_id, tingkat, harga \| null}]}` | `{harga: [{id}]}` | `SATUAN_TIDAK_VALID`, `HARGA_STANDAR_WAJIB` | by 13 Dec |
| `impor_barang` | P | D | `{batch_impor, barang: [sheet Barang rows, keys a..l by column letter, plus baris (sheet row number)], satuan_harga: [sheet Satuan & Harga rows, keys a..g, plus baris]}` (parsed by the web app; the formula columns are not sent; rules below) | `{laporan: {barang_baru, barang_diubah, satuan_baru, harga_baru, kode_toqoo_dipindah, peringatan: [{baris, pesan}]}}` | `IMPOR_ADA_GALAT` (rincian: every row error; nothing is saved) | by 13 Dec |
| `simpan_pelanggan` | J | D | `{pelanggan: {id \| null, kode, nama, …}}`. Only `pemilik` may set `terima_komisi` | `{pelanggan}` | `KODE_SUDAH_DIPAKAI`, `IDENTITAS_TIDAK_VALID`, `UBAH_KHUSUS_PEMILIK` | by 13 Dec |
| `simpan_syarat_pelanggan` | P | D | `{pelanggan_id, tingkat_harga, tempo_boleh, limit_tempo, lama_tempo_hari}` | `{syarat}` | `PELANGGAN_TIDAK_DITEMUKAN` | by 13 Dec |
| `impor_pelanggan` | P | D | `{batch_impor, pelanggan: [sheet Pelanggan rows, keys a..t, plus baris]}` (rules below) | `{laporan: {pelanggan_baru, pelanggan_diubah, syarat_baru, syarat_diubah, diturunkan: [{baris, kode, dari, ke}], peringatan: [{baris, pesan}]}}` | `IMPOR_ADA_GALAT` | by 13 Dec |
| `ubah_keanggotaan` | P | D | `{pengguna_uid, peran, aktif}` (on `p_toko`) | `{keanggotaan}` | `PEMILIK_TERAKHIR` | by 13 Dec |
| `simpan_pengguna` | P | SV | `{uid, nama, aktif}` (after the server function created the Auth account) | `{pengguna}` | — | by 13 Dec (PIN phase) |
| `simpan_keranjang` | J in **each** store | D | `{keranjang_id, bagian: [{toko_id, <simpan_nota payload without versi>}] (exactly 2, different stores)}` | `{nota: [<nota>, <nota>]}` | `KERANJANG_TIDAK_VALID`, every `simpan_nota` code with `rincian.toko_id` | from 1 Feb 2027 |

Notes on the signature-only actions:
- **Approval use (21–23 Dec).** Each approval-dependent option takes an approval id. The helper `_pakai_persetujuan(ctx, p_id, p_jenis_aksi, p_nilai_banding)` checks:
  - the `minta` row exists in this store, with this `jenis_aksi`;
  - a `putusan` row says `disetujui`;
  - not expired;
  - the recomputed `nilai_banding` is not above the approved one.

  It then inserts the `dipakai` row (`kunci_pakai` unique: one use per approval). Codes: `PERSETUJUAN_TIDAK_DITEMUKAN`, `PERSETUJUAN_BELUM_DIPUTUSKAN`, `PERSETUJUAN_DITOLAK`, `PERSETUJUAN_KEDALUWARSA`, `PERSETUJUAN_SUDAH_DIPAKAI`, `PERSETUJUAN_TIDAK_COCOK`.

  [Builder decision] Every Koreksi and Batalkan carries an approval row, also when the actor is pemilik. Reason: one path, and every one appears in the closing summary as the proposal asks. The server function creates the `minta` and `putusan` rows in one go after the PIN when the actor may approve their own request.
- **Koreksi and Batalkan (rule 6).** Common parts:
  - Dated the day they are made (`ctx.tanggal`). Cash moves only through the session open that day (`SESI_KAS_BELUM_DIBUKA`, `SESI_KAS_HARI_LALU`).
  - The store lock is taken first (4.3 order). A second Koreksi or Batalkan of the same nota waits on it, then reads the first one's `kejadian_nota` row and gets `NOTA_SUDAH_BERAKHIR` (under REPEATABLE READ it fails with 40001 instead and the resend gets that code, 4.2). `kejadian_nota_nota_akhir_uidx` is the last guard.
  - The old nota gets `kejadian_nota` (`diganti` or `dibatalkan`, `nota_akhir` = old id, `alasan`, `persetujuan_id`).
  - Its stock comes back through reversing movements (`membalik_mutasi_id`), back into the original layers. An open movement is reversed as an open movement.
  - **Coretax task.** If the old nota has a `coretax` row (its faktur was already uploaded), a `tugas_coretax` row is added on the old nota with `coretax_status` `'perlu_pengganti'` (Koreksi) or `'perlu_pembatalan'` (Batalkan); `data.tugas_coretax` is then true and the owner's Coretax list shows it until done (2.3.17). A nota without a `coretax` row needs no task: an ended nota is left out of the monthly Coretax list.
  - The senior limit and self-approval rules of `putuskan_persetujuan` apply through the approval.
- **Koreksi money** (`koreksi_nota`). `pengganti` carries no `pembayaran`; the database settles the money:
  1. `P := _dibayar(old)` (2.3.16); `T := v_h.total` of the replacement.
  2. **Carried:** `B := least(P, T)`. If `B > 0`, a `pembayaran` row `jenis 'pindahan'`, `metode 'pindahan'`, `jumlah B`, `nota_id` = new, `nota_asal_id` = old. No money row.
  3. **More to pay** (`T > P`): `selisih` must be present (else `KOREKSI_SELISIH_TIDAK_VALID {arah: 'tambah', jumlah: T − P}`); a `pada_nota` row on the new nota with `selisih.metode` (`tunai`, `transfer` or `tempo`) for `T − P`, with all the checks of 5.3 step 13. For tempo, `_saldo_tempo(…, p_kecuali => old)` so the old nota's own tempo is not counted twice, and the approval `pengganti.persetujuan_tempo_id` applies as in `simpan_nota`. For an unpaid tempo nota this is the "amount owed changes instead of a refund" case: `P = 0`, and the whole new total is tempo.
  4. **Money back** (`P > T`): `selisih` must be present with metode `tunai` or `transfer` (else `KOREKSI_SELISIH_TIDAK_VALID {arah: 'kembali', jumlah: P − T}`); a `pembayaran` row `jenis 'pengembalian'` on the **old** nota for `P − T`, and `mutasi_uang 'pengembalian'` (−) on `laci` (today's session) or `rekening`.
  5. **Equal** (`P = T`): `selisih` must be null (else `KOREKSI_SELISIH_TIDAK_VALID {arah: 'nol', jumlah: 0}`). [Builder decision] A mismatch is refused, not ignored. Reason: the cashier must see the same direction and amount the database will book; the device computes them with `packages/hitung` from the old nota's payments (`NotaById`).
  6. The replacement is saved by `_simpan_satu_nota` with `asal 'pengganti'`, `nomor` `<old base>-K`, then `-K2`, `-K3`, `mengganti_nota_id` = old, `pembayaran_tetap` = the rows of steps 2–3 (5.2).
  7. The commission is asked again, pre-filled with the old one.

  Check (test): after a Koreksi, `_dibayar(new) = T` when settled by tunai or transfer, and `_dibayar(new) + tempo owed(new) = T` when settled by tempo.
- **Batalkan money** (`batalkan_nota`). `R := _dibayar(old)`. `R > 0` and `pengembalian` null → `PENGEMBALIAN_WAJIB {jumlah: R}`. Otherwise a `pembayaran` row `jenis 'pengembalian'` on the old nota for `R` through `pengembalian.metode`, and its `mutasi_uang` (−). Tempo still owed on the old nota needs no row: an ended nota leaves `_saldo_tempo`.
- **Paper nota** (`simpan_nota_kertas`). The business date is `tanggal_kertas` (proposal 4: "it keeps the date and number written on the paper"):
  - `TANGGAL_KERTAS_TIDAK_VALID` if `tanggal_kertas > ctx.tanggal` or `< toko.mulai_jual`;
  - the tax settings in force on `tanggal_kertas`; `nota.tanggal = tanggal_kertas`; `tanggal_dimasukkan = ctx.tanggal`; `jatuh_tempo = tanggal_kertas + lama_tempo_hari`;
  - prices in force at the end of the paper date: `_harga_berlaku(…, least(ctx.waktu, ((tanggal_kertas + 1)::timestamp AT TIME ZONE 'Asia/Jakarta') − interval '1 microsecond'))`; a different price written on the paper goes through `harga_manual` with approval;
  - overdue and limit checks as of today (`ctx.tanggal`);
  - `nomor = nomor_kertas`, `nomor_urut` NULL; an existing number in the store gives `NOMOR_KERTAS_SUDAH_ADA` (checked under the store lock; `nota_toko_nomor_uidx` is the last guard);
  - cash goes into today's session (the drawer that holds it when it is entered).
- **`catat_coretax`** writes one `kejadian_nota` row `jenis 'coretax'` with the typed number, date (not in the future) and status (≤ 40 characters) on a `faktur_pajak` nota of the store. A later row supersedes an earlier one. Role P only; the consultant reads (`konsultan` runs no actions).
- **Imports** (`impor_barang`, `impor_pelanggan`; templates of job 2). The web app parses the sheets and sends the input columns by letter; the database applies the rules, so a re-run from any device gives the same result. All or nothing: any row error gives `IMPOR_ADA_GALAT` with every error in `rincian.baris: [{lembar, baris, kolom, kode, pesan}]`, and nothing is saved.
  - A row whose input columns are all blank (after trim) is skipped silently.
  - **Example rows are refused** (`BARIS_CONTOH`): a code (Kode barang, Kode pelanggan) or a name (Nama barang, Nama, Nama di Toqoo) that starts with `CONTOH` (case-insensitive, after trim), or a note (Barang L, Satuan & Harga G, Pelanggan R) that contains the exact text `CONTOH - hapus`. A note that merely contains the word "contoh" is not an example row.
  - List values (Kategori, Satuan, Toko pemilik, Jenis, Orang/Badan, Jenis identitas, Jenis nota biasa, Ya/Tidak, Tingkat harga) are compared without case and stored in the database's own spelling.
  - Keys: Kode barang; Kode barang + Satuan jual; Kode pelanggan. Trimmed, compared without case. A key used twice in one file is a row error.
  - Each Toqoo ID (Barang C, split on commas and trimmed) appears once per file (`KODE_TOQOO_GANDA`); one that belongs to another item in the database is moved and reported in `kode_toqoo_dipindah`.
  - **Prices:** an empty price cell keeps the current price. A filled cell adds a `harga` row (`sumber 'impor'`, `batch_impor`) only where it differs from the current price.
  - **Units:** a unit row missing from the file is reported in `peringatan`, never deleted or deactivated.
  - **Items:** `toko` (Barang E) is set on insert; a re-run that names another store for an existing item is a row error (`TOKO_TIDAK_BOLEH_BERUBAH`).
  - **Customers:** an empty cell keeps the stored value (on insert: the template default). After merging the row with the stored values, a customer with `jenis_nota_biasa 'faktur_pajak'` or `terima_komisi` but no 16-digit NPWP/NIK (or, for faktur, no address) is **downgraded** to `eceran` / false and listed in `laporan.diturunkan` (templates note: the copy sent without identity numbers). A later import of the full copy, matched on Kode pelanggan, restores them.
  - **Syarat rows:** created or changed for a store only when at least one of that store's four columns (J–M for the CV, N–Q for store 2) is filled.
  - `Nama di Toqoo` used twice in the file, or already on another customer, is a row error (`NAMA_TOQOO_GANDA`).
  - `aktif` is set to true on insert only; a re-run never reactivates or deactivates.
- **Opening load** (`tools/muat-saldo-awal.mjs`, run from the pipeline; jalur T through `jalankan_aksi_pipa`). Input: Toqoo's stock report (with Harga Modal) and the owner's count sheets for stock; Toqoo's unpaid-nota list for piutang awal; the float. Before any call it:
  - maps each Toqoo ID to an item through `barang_toqoo` and each Toqoo customer name through `pelanggan.nama_toqoo_kunci`;
  - converts Harga Modal (per Toqoo unit) to cost per base unit through that unit's `isi`, rounding half up to whole rupiah;
  - where several Toqoo IDs map to one item (a merge), loads one row with the summed qty and the qty-weighted average cost, and reports it;
  - writes a report of every unmatched or merged row and stops on any unmatched row unless run with `--lanjut-tanpa <file of accepted row numbers>`;
  - computes `jumlah_baris`, `total_nilai` and `berkas_sha256`, then calls the action once per batch. The three control totals are compared with the count sheets and with Toqoo's report before the store's first nota (11.2).
- **The senior limit.** It is compared with `nilai_banding`: for Koreksi, the larger of the old and new totals (9B default); for Batalkan, manual price, discount, cheaper tier, tempo override and paper nota, the nota total; for cash out, the amount.
- **`pasang_awal(p_uid text, p_nama text, p_toko jsonb) RETURNS jsonb`** is a bootstrap function, not an action. The pipeline tool runs it once, as the migration role. It refuses if any `pengguna` row exists. Inside `pos.rutin = 'pasang_awal'` it creates the store rows (`laporan_pemilik_saja` true for `TOKO2`, false for `CV`), the owner's `pengguna`, and a `pemilik` membership in each store. No connector operation may reference it (lint, 10.2).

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

The device never sends: a price (except an approved manual price), a total other than `total_tampil`, tax, cost, a number, a date or a time.

### 5.2 Structure

- `_aksi_simpan_nota(ctx, m)` = step 1, step 2, `_kunci_toko(toko)`, then `_simpan_satu_nota(ctx, toko, m, '{}')`.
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
7. **Approval references (Phase 1 now):** if any of `persetujuan_tingkat_id`, `baris[].harga_manual.persetujuan_id`, `diskon_nota.persetujuan_id`, `persetujuan_ongkir_id` or `persetujuan_tempo_id` is not null → `PERSETUJUAN_BELUM_DIDUKUNG {kolom}`. From 21–23 Dec this step calls `_pakai_persetujuan` for each reference instead, after step 13.
8. **Lines**, in cart order (`i` = 1..n):
   - `barang` exists → else `BARANG_TIDAK_DITEMUKAN {baris: i}`;
   - `barang.toko_id = toko` → else `BARANG_TOKO_LAIN {baris: i, kode, toko_pemilik}` (never re-routed to another store);
   - `aktif` → else `BARANG_NONAKTIF`;
   - `satuan_jual` exists, belongs to the barang and is active → else `SATUAN_TIDAK_VALID {baris: i}`;
   - `toko.qty_pecahan_boleh = false` and `qty <> trunc(qty)` → `QTY_HARUS_BULAT {baris: i}`;
   - `qty_dasar := qty * isi`; it must equal `round(qty_dasar, 3)` and be ≤ 99,999,999,999.999 → else `QTY_TIDAK_VALID`;
   - `harga_manual` not null → `HARGA_MANUAL_PERLU_PERSETUJUAN {baris: i}` (manual price always needs approval, 9B);
   - `v_harga_i := _harga_berlaku(satuan_jual, tingkat, coalesce(p_opsi.waktu_harga, ctx.waktu))` (`HARGA_TIDAK_ADA`). The time bound keeps a replay on the practice copy on the prices of its own day (11.3). `pakai_standar` adds the warning `HARGA_STANDAR_DIPAKAI {baris: i}`.
9. **Cheaper tier:** if `tingkat <> tingkat_sendiri`, then for each line, if `v_harga_i.harga < _harga_berlaku(satuan_jual, tingkat_sendiri, <same time>).harga` → `TINGKAT_PERLU_PERSETUJUAN {baris: i, harga_tingkat, harga_sendiri}`. [Builder decision] "Cheaper than the customer's own tier" is judged per line on the effective prices. Reason: tiers are not ordered for every item, and a missing tier falls back to Standar.
10. **Discount and fee:**
    - `diskon := coalesce(diskon_nota.jumlah, 0)`. `diskon > toko.batas_diskon_bebas` → `DISKON_PERLU_PERSETUJUAN {batas}`. The default limit is 0, so any discount needs approval.
    - `ongkir` outside 0..100,000,000 → `ONGKIR_TIDAK_VALID`. `ongkir > toko.batas_ongkir_bebas` without `persetujuan_ongkir_id` → `ONGKIR_PERLU_PERSETUJUAN {batas}` (proposal 3: every typed money figure is limited or approved; default limit Rp 500,000, owner to confirm, 12.3).
11. **Compute:** `v_h := hitung_nota({pajak: v_pajak subset, jenis_nota, baris: [{qty, harga_satuan: v_harga_i.harga}], diskon, ongkir})`. Its own codes (`DISKON_TIDAK_VALID`, `TOTAL_TIDAK_VALID`, …) are refusals.
12. **"Harga berubah, muat ulang":** `total_tampil <> v_h.total` → `HARGA_BERUBAH`. The `pesan` is exactly `Harga berubah, muat ulang`; the rincian is `{total_tampil, total, baris: [{no_baris, harga_satuan}]}`. The device reloads, shows the new total, and the cashier resends with the **same key**.
13. **Payments** (the entries are `p_opsi.pembayaran_tetap` when set, else `m.pembayaran`):
    - `count > 1 AND NOT toko.bayar_campur_boleh` → `BAYAR_CAMPUR_BELUM` (Phase 1: one method per nota, owner's answer 9A-5; the workaround is Tempo with a later payment for a registered customer, or two notas for a walk-in).
    - metode `transfer` with `NOT toko.transfer_aktif`, or `tempo` with `NOT toko.tempo_aktif` → `METODE_TIDAK_AKTIF {metode}`.
    - `Σ jumlah <> v_h.total` → `BAYAR_TIDAK_SAMA_TOTAL {total, dibayar}`.
    - **tunai:** `uang_diterima := coalesce(uang_diterima, jumlah)`; `< jumlah` → `UANG_KURANG`; `kembalian := uang_diterima − jumlah`.
      - The session is `sesi_kas WHERE toko_terbuka = toko`. None → `SESI_KAS_BELUM_DIBUKA`.
      - `sesi.tanggal < ctx.tanggal` → `SESI_KAS_HARI_LALU {tanggal}`. [Builder decision] Cash must go into a session opened that day. Reason: each day's cash belongs to that day's closing (rule 6, proposal 7 item 3).
      - Transfer and tempo need no session.
    - **transfer:** `uang_diterima` must be null.
    - **tempo:**
      - the customer is Umum → `TEMPO_PERLU_PELANGGAN`;
      - `(limit, hari)` := the usable syarat (2.3.12), or `(0, 0)` when there is none;
      - `(saldo, lewat) := _saldo_tempo(toko, pelanggan, ctx.tanggal, p_opsi.mengganti_nota_id)` (overdue is always judged as of today);
      - without `persetujuan_tempo_id`: no usable syarat → `TEMPO_TIDAK_DIIZINKAN`; `lewat > 0` → `TEMPO_JATUH_TEMPO {saldo_lewat}`; `saldo + jumlah > limit` → `TEMPO_LEWAT_LIMIT {limit, saldo, jumlah}`. Each of the three is overridable by one `tempo_lewat` approval for this nota (proposal 5 row "Tempo above the limit, or to an overdue customer"; 2.3.12 for the no-terms case);
      - for every other store where the customer has `lewat > 0`, add the warning `TEMPO_JATUH_TEMPO_TOKO_LAIN {toko_id, saldo_lewat}`. It is a warning only (9B);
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
    "toko": { "nama_nota": "…", "alamat": "…", "npwp": "…", "telepon": "…", "rekening_bank": "…", "pkp": true },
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
- The printed nota is laid out from this object alone, through `notaUntukCetak` (1.6). A reprint reads the same rows back through `NotaById` (8.2) and `notaDariBaca`.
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
  IF NEW.jalur NOT IN ('B', 'S') THEN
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
- The trigger accepts `'B'` (AjukanAksi and AksiLangsungDml) and `'S'` (AjukanAksiServer, 7.4). It trusts `uid_pemanggil` and `jalur` from the row, so **which operations may write a slip is enforced by the allowlist lint** (`tests/emu/operasi.test.ts`, 10.4), which parses every `.gql` operation and fails unless:
  - the only operations that insert into `permintaan_aksi` (generated `permintaanAksi_insert` or native `INSERT INTO permintaan_aksi`) are `AjukanAksi` and `AksiLangsungDml` with the literal jalur `"B"` and the uid from `auth.uid` (`uidPemanggil_expr: "auth.uid"` or a `{_expr: "auth.uid"}` param), and `AjukanAksiServer` in `server.gql` under `NO_ACCESS` with the literal `"S"`;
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

### 7.4 Server operations (jalur S; PIN phase, listed so names are fixed)

`dataconnect/connector/server.gql`. Every operation is `@auth(level: NO_ACCESS)` and is called only by the PIN function through the Admin SDK **as admin, without `impersonate`** [Checked 6 Dec: with `impersonate` the operation's `@auth` is evaluated, so a NO_ACCESS operation always refuses; without it the Admin SDK has admin rights]. There is therefore no `auth.uid`: the verified uid is passed as the variable `$uid`, which only the function fills, after it has checked the PIN (or the phone sign-in) itself.
- `AjukanAksiServer($aksi, $uid, $toko, $kunci, $muatan)` inserts a slip with `uidPemanggil: $uid, jalur: "S"`.
- `AksiLangsungServer($aksi, $uid, $toko, $kunci, $muatan)` is `_executeReturningFirst("SELECT jalankan_aksi_server($1::text, $2::text, $3::uuid, $4::uuid, $5::jsonb) AS jawaban")`.
- `SimpanHashPin($uid, $hash)` and `AmbilHashPin($uid)` are native SQL on `rahasia_pengguna`. The PIN itself never enters SQL Connect; only the peppered hash does (2.3.5), and a logged hash is useless without the pepper in Secret Manager.
- [Builder decision] The PIN function uses these operations, not its own `pg` line to the database. Reason: proposal 3 says the function "does not keep its own line to the database in normal use"; the pepper already makes a leaked hash worthless.
- Lint (part of the allowlist lint, 7.2): a uid-carrying variable (`$uid`, or any variable that feeds `uidPemanggil`, a uid param, or a `pengguna`/`keanggotaan` key) is allowed **only** in `server.gql` and only under `NO_ACCESS`. `putuskan_persetujuan`, `simpan_pengguna`, `jalankan_aksi_server`, `rahasia_pengguna`, `_proses_aksi` and `pasang_awal` appear in no operation whose `@auth` is not `NO_ACCESS`; `_jalankan_aksi_pada` and `jalankan_aksi_pipa` appear in no operation at all.
- Before the PIN phase starts, an emulator test runs `AjukanAksiServer` through the Admin SDK without impersonation, and checks that a signed-in device token calling it is refused [Open 12.3 #13].

### 7.5 Route switch in the client

`kirimAksi({aksi, toko, kunci, muatan}): Promise<Jawaban>`:
- `RUTE` comes from the build config: `'B'` (preferred), `'A'`, `'A_DML'` or `'C'`.
- B calls `AjukanAksi` and returns `data.query.permintaanAksi.jawaban`.
- A calls `AksiLangsung`, and A_DML calls `AksiLangsungDml`; both return `data.hasil.jawaban`.
- C calls `httpsCallable(functions, 'aksiPos')`.
- The routine and the answer are identical on all three, so switching routes changes no screen.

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
- Report queries add the store-report check instead (proposal 3: only the owner opens store 2's reports):
  ```graphql
  laporan: keanggotaanToko(key: { penggunaUid_expr: "auth.uid", tokoId: $toko })
    @check(expr: "this != null && (this.peran == 'pemilik' || !this.toko.laporanPemilikSaja)", message: "PERAN_TIDAK_BOLEH")
    @redact { peran toko { laporanPemilikSaja } }
  ```
- **Per-store read matrix.** Every named query in 8.2 is in exactly one class, and `tests/emu/baca.test.ts` checks each class with a kasir, a kasir_senior, a konsultan and the pemilik on both stores:

  | Class | Check | Who reads it on `CV` | Who reads it on `TOKO2` (`laporan_pemilik_saja`) |
  |---|---|---|---|
  | **operasional**: what a till needs to sell, print, reprint, take a tempo payment and close the drawer | anggota | every member | every member |
  | **laporan**: sales over a date range | anggota + laporan | every member | pemilik only |
  | **pemilik**: cost, stock value, margin, error and audit logs, opening-stock list | anggota + wewenang | pemilik only | pemilik only |

  [Builder decision] The current drawer session, a customer's open bills and balance, today's notas, and a nota looked up by number or id stay **operasional** on store 2. Reason: the owner's rule names reports and stock value, and cashiers must still close store 2's drawer, take its tempo payments and reprint or correct its notas (proposal 3, decided 6 Dec).
- Every data field then filters on the same store: `where: { tokoId: { eq: $toko } … }`.
- Every list sets `limit` explicitly (the default is 100 [Spike: Q2]). Long lists page with `$batas` / `$lewati`.
- All queries use the claim `@auth(expr: "has(auth.token.pos_anggota) && auth.token.pos_anggota == true")` of 7.1. No query takes a uid variable.
- CEL notes [Spike: Q5]: use `has(...)`, never `nil` or `null` comparisons on `auth`. In CEL, UUIDs are 32 hex characters without dashes.

### 8.2 Named queries (`dataconnect/connector/baca.gql`)

| Query | Variables | Class / check | Returns |
|---|---|---|---|
| `SiapaSaya` | — | own uid | `pengguna(key: {uid_expr: "auth.uid"}) { uid nama aktif keanggotaanTokos_on_pengguna(where: {aktif: {eq: true}}, limit: 10) { peran toko { id kode nama namaNota mulaiJual salinanCetak kunciLayarMenit stokMinus transferAktif tempoAktif laporanPemilikSaja aktif } } }` |
| `KatalogKasir` (Barang list with prices and stock) | `$toko, $batas, $lewati` | operasional | `vKatalogs(where: {tokoId: {eq: $toko}, aktif: {eq: true}}, orderBy: [{kode: ASC}, {urutan: ASC}], limit: $batas, offset: $lewati)`: one row per selling unit. No cost columns |
| `KatalogPemilik` | `$toko, $batas, $lewati` | pemilik | `vStokNilais(...)`: stock, last cost, stock value, open quantity (cost and margin are pemilik only) |
| `DaftarPelanggan` | `$toko, $cari, $batas, $lewati` | operasional | `vPelangganTokos(where: {tokoId: {eq: $toko}, aktif: {eq: true}, _or: [{nama: {contains: $cari}}, {kode: {contains: $cari}}]}, orderBy: [{nama: ASC}], limit: $batas, offset: $lewati)` |
| `NotaByKunci` (nota by key, for "Periksa nota ini") | `$toko, $kunci` | operasional | `notas(where: {tokoId: {eq: $toko}, kunciPerangkat: {eq: $kunci}}, limit: 2) { <NotaLengkap> }` |
| `NotaById` (detail and reprint) | `$toko, $id` | operasional | `notas(where: {tokoId: {eq: $toko}, id: {eq: $id}}, limit: 1) { <NotaLengkap> }` |
| `Riwayat` | `$toko, $dari: Date!, $sampai: Date!, $batas, $lewati` | laporan | `vRiwayatNotas(where: {tokoId: {eq: $toko}, tanggal: {ge: $dari, le: $sampai}}, orderBy: [{waktu: DESC}], limit: $batas, offset: $lewati)` |
| `RiwayatHariIni` (today's notas: reprint, Koreksi, "Periksa nota ini") | `$toko, $batas, $lewati` | operasional | `vRiwayatNotas(where: {tokoId: {eq: $toko}, hariIni: {eq: true}}, orderBy: [{waktu: DESC}], limit: $batas, offset: $lewati)` |
| `NotaByNomor` (a customer brings an older nota back) | `$toko, $nomor` | operasional | `notas(where: {tokoId: {eq: $toko}, nomor: {eq: $nomor}}, limit: 1) { <NotaLengkap> }` |
| `TagihanPelanggan` (open bills for the tempo-payment screen) | `$toko, $pelanggan` | operasional | `vTagihanTerbukas(where: {tokoId: {eq: $toko}, pelangganId: {eq: $pelanggan}}, orderBy: [{jatuhTempo: ASC}], limit: 200)`: open tempo notas and open Piutang awal rows, each with `sisa`; `terima_pembayaran_tempo` takes the chosen row's `nota_id` or `piutang_awal_id` |
| `LembarHitung` (count sheet per store, printed before the count) | `$toko` | operasional | `barangs(where: {tokoId: {eq: $toko}, aktif: {eq: true}}, orderBy: [{kategori: ASC}, {kode: ASC}], limit: 5000) { kode nama kategori satuanDasar ukuranLembar barangToqoos_on_barang(limit: 20) { kodeToqoo } }`; the page adds empty "Qty" and "Jam" columns (proposal 9A-6: the time on each sheet). No quantity or cost is printed |
| `DaftarStokAwal` (the signed opening-stock list, proposal 8) | `$toko, $batch` | pemilik | `batchSaldoAwals(where: {id: {eq: $batch}, tokoId: {eq: $toko}, jenis: {eq: "stok"}}, limit: 1) { nomorBatch dibuatPada jumlahBaris totalQty totalNilai berkasSha256 }` and `lapisanStoks(where: {tokoId: {eq: $toko}, batchSaldoAwal: {id: {eq: $batch}}}, limit: 5000) { barang { kode nama satuanDasar } qtyMasuk biayaSatuan }`; the page sorts by kode and prints qty × Harga Modal per row (`bagi_bulat` as in 2.3.20) and the total, with signature lines for the owner and the consultant |
| `AntrianCetak` (print list) | `$toko` | operasional | `antrianCetaks(where: {tokoId: {eq: $toko}, status: {eq: "menunggu"}}, orderBy: [{dimintaPada: ASC}], limit: 50) { id jenisDokumen salinan cetakUlang perangkat dimintaPada nota { <NotaLengkap> } pembayaran { … } sesiKas { id } }` |
| `SesiKasAktif` (drawer state) | `$toko` | operasional | `vSesiKases(where: {tokoId: {eq: $toko}, terbuka: {eq: true}}, limit: 1)`, plus `mutasiUangs(where: {tokoId: {eq: $toko}, sesiKas: {tokoTerbuka: {eq: $toko}}}, orderBy: [{waktu: ASC}], limit: 500) { jenis jumlah catatan waktu dibuatOleh }` |
| `JawabanAksi` | `$toko, $kunci` | own uid (operasional) | 7.2 |
| `DaftarGalat` | `$toko, $dari: Timestamp!, $sampai: Timestamp!` | pemilik | `daftarGalats(where: {tokoId: {eq: $toko}, waktu: {ge: $dari, lt: $sampai}}, orderBy: [{waktu: DESC}], limit: 500)` |
| `LogAudit` | same | pemilik | `logAudits(...)` |
| `StokMinus` | `$toko` | pemilik | `mutasiStoks(where: {tokoId: {eq: $toko}, terbuka: {eq: true}}, orderBy: [{waktu: DESC}], limit: 500) { barang { kode nama } qty biayaSatuan nota { nomor tanggal } }` |
| `DaftarHarga` (printable price list) | `$toko` | operasional | `vKatalogs(where: {tokoId: {eq: $toko}, aktif: {eq: true}}, orderBy: [{kategori: ASC}, {kode: ASC}], limit: 5000)` |
| `PersetujuanMenunggu` | `$toko` | operasional | open `minta` rows of `permintaan_persetujuan` with no `putusan` and not expired (added 21–23 Dec with the approval actions) |

`<NotaLengkap>` is a fixed selection:
- every `nota` column, `barisNotas_on_nota(orderBy: [{noBaris: ASC}], limit: 200) { all columns }`;
- `pembayarans_on_nota(limit: 50) { all }`;
- `kejadianNotas_on_nota(limit: 20) { all }`;
- `pelanggan { kode }`.

All roles may read nota details, `konsultan` included. The consultant types early fakturs from the nota detail (proposal section 8); `catat_coretax` (role P) records the result.

### 8.3 Views (`@view(sql:)` in schema.gql)

Views use **scalar fields only**, with no `@ref`. [Builder decision] Reason: filtering on a ref of a view was not tested; scalar `tokoId` works the same way as on tables. Quantities are cast to text, and money stays `Int64`. Every field is nullable (a rule for views).

```graphql
type VKatalog @view(sql: """
  SELECT b.toko_id, b.id AS barang_id, sj.id AS satuan_jual_id, b.kode, b.nama, b.kategori,
         b.satuan_dasar, b.tebal_mm::text AS tebal_mm, b.ukuran_lembar, sj.satuan, sj.isi::text AS isi, sj.urutan,
         (b.aktif AND sj.aktif) AS aktif,
         (SELECT h.harga FROM harga h WHERE h.satuan_jual_id = sj.id AND h.tingkat = 'standar'
           ORDER BY h.dibuat_pada DESC LIMIT 1) AS harga_standar,
         (SELECT h.harga FROM harga h WHERE h.satuan_jual_id = sj.id AND h.tingkat = 'tukang'
           ORDER BY h.dibuat_pada DESC LIMIT 1) AS harga_tukang,
         (SELECT h.harga FROM harga h WHERE h.satuan_jual_id = sj.id AND h.tingkat = 'langganan'
           ORDER BY h.dibuat_pada DESC LIMIT 1) AS harga_langganan,
         coalesce((SELECT sum(m.qty) FROM mutasi_stok m WHERE m.barang_id = b.id), 0)::text AS stok_dasar,
         b.stok_minimum::text AS stok_minimum
    FROM barang b JOIN satuan_jual sj ON sj.barang_id = b.id
""") {
  tokoId: UUID  barangId: UUID  satuanJualId: UUID  kode: String  nama: String  kategori: String
  satuanDasar: String  tebalMm: String  ukuranLembar: String  satuan: String  isi: String  urutan: Int
  aktif: Boolean  hargaStandar: Int64  hargaTukang: Int64  hargaLangganan: Int64
  stokDasar: String  stokMinimum: String
}
```
A NULL tier price means "not set or withdrawn": the screen shows the Standar price and marks it, the same rule as `_harga_berlaku`.

The other views, with their columns:

| View | Columns | Source |
|---|---|---|
| `VStokNilai` | `toko_id, barang_id, kode, nama, stok_dasar (text), qty_terbuka (text), biaya_terakhir, nilai_stok` | `nilai_stok = Σ bagi_bulat(qty_sisa*1000*biaya_satuan, 1000)` over layers; `biaya_terakhir` = newest layer's cost |
| `VPelangganToko` | `toko_id, pelanggan_id, kode, nama, telepon, alamat, jenis, orang_badan, jenis_identitas, identitas_akhir (last 4 digits), identitas_lengkap (bool: 16 digits present), jenis_nota_biasa, terima_komisi, catatan_kasir, aktif, tingkat_harga, tempo_aktif, limit_tempo, lama_tempo_hari, saldo_tempo, saldo_lewat` | `pelanggan CROSS JOIN toko LEFT JOIN syarat_pelanggan_toko LEFT JOIN LATERAL _saldo_tempo(t.id, p.id, tanggal_wib(now()))`. [Builder decision] The cashier list shows only the last 4 identity digits. Reason: the full NIK is personal data and is needed only on the nota snapshot |
| `VRiwayatNota` | `toko_id, nota_id, nomor, tanggal, hari_ini (bool: tanggal = tanggal_wib(now())), waktu, asal, jenis_nota, pelanggan_id, pembeli_nama, kasir_uid, kasir_nama, total, ppn, metode (text, comma list), status ('aktif'\|'diganti'\|'dibatalkan'), nota_pengganti_id, sisa_tempo, kunci_perangkat` | `nota` (its own `kasir_nama` snapshot; no join to `pengguna`) + subqueries on `pembayaran` / `kejadian_nota` |
| `VTagihanTerbuka` | `toko_id, pelanggan_id, jenis ('nota'\|'piutang_awal'), nota_id, piutang_awal_id, nomor, tanggal, jatuh_tempo, jumlah_awal, sisa, lewat (bool: jatuh_tempo < tanggal_wib(now()))` | `UNION ALL` of: notas not ended with tempo still owed > 0 (2.3.16), and `piutang_awal` rows with `jumlah − Σ pelunasan > 0` (2.3.13); the same sums as `_saldo_tempo`, which a test compares row by row |
| `VSesiKas` | `toko_id, sesi_kas_id, tanggal, terbuka (bool), dibuka_oleh, dibuka_pada, modal_awal, uang_seharusnya, penjualan_tunai, pelunasan, kas_masuk, kas_keluar, setor_bank, ditutup_pada, ditutup_oleh, uang_dihitung, selisih` | `sesi_kas LEFT JOIN mutasi_uang (tempat 'laci')`, `GROUP BY` |

`@view(sql:)` was not run in the spike [Open 12.3 #6]. Working assumption: it works as documented (the SQL is used as a subquery, and fields map by snake_case). It is settled by the first local emulator test (10.4).
- Fallback 1: the same SQL as persisted views created in `0060_pandangan.sql` (`CREATE OR REPLACE VIEW`) with `@view(name:)`. `periksa_aturan` then checks that they exist.
- Fallback 2: a native `_select` with the same SQL plus `JOIN keanggotaan_toko k ON k.toko_id = <x>.toko_id AND k.pengguna_uid = $1 AND k.aktif`, params `[{_expr: "auth.uid"}, $toko]` [Spike: Q5 pattern 3]. That depends on Preview native SQL.

**Cost as data grows.** `VKatalog` sums `mutasi_stok.qty` per item; `mutasi_stok_barang_qty_idx ON mutasi_stok (barang_id) INCLUDE (qty)` (2.4) lets that be an index-only scan. `VPelangganToko` calls `_saldo_tempo` once per customer row left after the store and name filters. [Builder decision] No running-balance table (`saldo_stok`). Reason: a second copy of stock that routines must keep in step is a new way to be wrong, and one year is about 30,000 movements. The trial runs `EXPLAIN (ANALYZE, BUFFERS)` for `KatalogKasir`, `DaftarHarga` and `DaftarPelanggan` on a synthetic year (`tools/uji-coba/beban.mjs`) [Open 12.3 #14]; a running balance is added only if a plan misses its budget (300 ms).

---

## 9. Time

- **The nota date is the store's WIB calendar date, set by the database.**
  - `ctx.waktu` is `now()` taken inside `jalankan_aksi` or the route B trigger, which is the transaction start.
  - `ctx.tanggal = tanggal_wib(ctx.waktu)`, i.e. `(ctx.waktu AT TIME ZONE 'Asia/Jakarta')::date`.
  - Bodies use only `ctx.waktu` and `ctx.tanggal`.
  - The session TimeZone is UTC on the emulator and on Cloud SQL, so `current_date` would be wrong for 7 hours a day [Spike: Q8].
- The one exception is a paper nota: `simpan_nota_kertas` uses the approved `tanggal_kertas` as the business date (tax settings, `mulai_jual`, `nota.tanggal`, due date and prices of that day, 4.5), and `tanggal_dimasukkan` records the entry date. Its cash goes into today's session.
- Koreksi and Batalkan are dated the day they are made.
- **No production path lets a device set the time:**
  1. No payload field is read as a date or time, except `tanggal_kertas` (approval-gated, checked to be ≤ today and ≥ `mulai_jual`) and `muat_saldo_awal.tanggal` (jalur T only). Unknown keys such as `tanggal`, `waktu` or `nomor` are ignored, and a test sends them and proves they change nothing.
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
- Property tests for `bagiProporsional`: the sum is exact, and each share is within 1 of the exact proportion (the leftover-line share within n).
- `eceran.test.ts` (3.3): one line of Rp 5,000 saves with `P = −1` and no refusal; 7 lines of Rp 16 (brief order) and 40 lines of Rp 16 (Coretax order) give `PECAHAN_NEGATIF`; 200,000 seeded carts with `n ≤ 150` and a largest line ≥ Rp 1,000 never do; the HJ, PPN and P differences sum to 0 on every cart.
- `bulat.test.ts` (3.6 integer rules): `bagiBulat` on negative halves (−5/10 → −1, −15/10 → −2, −25/10 → −3) equals the SQL results; quantities `"0.001"`, `"1.005"`, `"99999999999.999"` parse to exact thousandths and `"1.0005"`, `"1e3"`, `" 1"` are refused; a total above 9e12 is refused before any product; no `Math.round` or float division appears in `packages/hitung/src` (lint).

### 10.2 `test:db` (Vitest project `db`, `db/tests`, PG16 on port 54329)

**Harness:**
- `globalSetup` runs `pg-lokal pastikan`. It recreates `pos_templat` from `db/skema/skema.sql`, then runs `terapkan-sql` on it.
- Each test file runs `CREATE DATABASE uji_<file>_<pid> TEMPLATE pos_templat`.
- Roles mirror production: migrations run as `pos_pemilik_uji` (NOSUPERUSER, owner of every table and function, standing in for `firebaseowner_posdb_public`); actions run as `pos_penulis_uji`, standing in for `firebasewriter_posdb_public`, with SELECT, INSERT, UPDATE, DELETE on all tables and **only** the EXECUTE rights `0980_hak.sql` grants the writer; route C runs as a login in `pos_peran_fungsi`. The superuser only creates the roles and databases.
- CI runs the whole db project twice, on `postgres:16` and `postgres:18` service containers (`.github/workflows/periksa.yml`); locally PG16 on port 54329.
- `db/tests/isi-uji.ts` seeds through `pasang_awal` and actions:
  - two stores, `CV` (`mulai_jual 2026-12-01`, PKP, `laporan_pemilik_saja` false) and `TOKO2` (`2027-02-01`, non-PKP, `laporan_pemilik_saja` true);
  - users `pemilik`, `senior`, `kasir`, `konsultan`, plus `luar` with no membership;
  - items with 2 units and three prices; layers;
  - a customer with tempo; Umum.
- Helpers: `aksi(uid, toko, aksi, muatan, {waktu?, kunci?})`; with `waktu` it calls `_jalankan_aksi_pada` (present because tests apply `db/latihan/`).
- Every payload reader is also tested with an explicit JSON `null`, a wrong JSON type and a missing key, and must give the same result on PG 16 and PG 18 (4.3).

| File | Proves |
|---|---|
| `hitung-silang.test.ts` | TS vs PL/pgSQL. In SQL, the same exhaustive counts and checksum over `generate_series(1, 5000000)` for both orders equal `checksum.json`. `hitung_nota` on all 5,000 `nota-acak.json` cases deep-equals TS. `bagi_proporsional` on 2,000 seeded cases. Refusal codes are equal |
| `penjaga.test.ts` | As `pos_penulis_uji` **and** as the owner: UPDATE, DELETE and TRUNCATE are refused on all 13 append-only tables and `permintaan_aksi`. INSERT without `pos.rutin` is refused on every non-`bebas_tambah` table. An unlisted column change is refused on every mutable table. A cascaded `DELETE FROM toko` and `DELETE FROM pengguna` are refused. Each `_cek_` rule refuses one bad row |
| `simpan-nota.test.ts` | Happy paths: Eceran tunai with change; transfer; tempo with due date; Faktur pajak per line; discount spread; ongkir line; Standar fallback warning; below zero with the provisional cost; a 60-line nota. **Every refusal code of 5.3**, one case each, including `METODE_TIDAK_AKTIF`, `ONGKIR_PERLU_PERSETUJUAN` and `TEMPO_TIDAK_DIIZINKAN` for a registered customer without terms. Numbers stay gap-free across refusals. `HARGA_BERUBAH`, then a resend with the same key and the new `total_tampil`, gives ok. `BARANG_TOKO_LAIN` for a TOKO2 item on a CV nota. Snapshots (cashier name, store phone and bank account, buyer, item) unchanged after the user, store, customer and item are edited |
| `koreksi.test.ts` (21–23 Dec) | Brief fixture 2: a Rp 2,985,000 cash nota corrected to Rp 2,485,000 gives a `pindahan` of 2,485,000 on the new nota, a `pengembalian` of 500,000 on the old one, PPN difference −49,550, and `_dibayar(new) = 2,485,000`. A partly paid tempo nota corrected upward: `pindahan` = paid, the rest as tempo, `_saldo_tempo` counts the old nota once. An unpaid tempo nota corrected: no refund, the amount owed changes. `KOREKSI_SELISIH_TIDAK_VALID` for each mismatch. Brief fixture 3: Batalkan of a Rp 596,000 cash nota gives a refund of 596,000 and reverses PPN 59,063 / HJ 536,937; `PENGEMBALIAN_WAJIB` without a method. A nota with a `coretax` row gets a `tugas_coretax` row on Koreksi and on Batalkan |
| `impor.test.ts` | Template rules (4.5 "Imports"): blank rows skipped; each CONTOH form refused (code, name, Nama di Toqoo, the exact note marker) and a note "minta contoh warna" accepted; list values in any case; a Toqoo ID twice; an empty price keeps the price and an unchanged price adds no row; a missing unit row is reported, not deleted; a faktur or komisi customer without a 16-digit ID is downgraded and listed, then restored by a full-copy re-run; syarat rows only for filled stores; a duplicate Nama di Toqoo refused; `aktif` untouched on re-run; a second identical run changes nothing |
| `acl.test.ts` | As `pos_penulis_uji`: every function except the writer allowlist (4.1) gives 42501 `permission denied`; `jalankan_aksi_pipa`, every `_aksi_*`, every per-action entry and `pasang_awal` included. As a login in `pos_peran_fungsi`: only `jalankan_aksi`, and its jalur is `'C'`. As a fresh login with no grants: nothing is executable. `has_function_privilege('public', oid, 'EXECUTE')` is false for every function in the schema. `periksa_aturan('produksi')` fails on a database where `db/latihan/` was applied |
| `samaan.test.ts` | Two or more separate `pg` clients, started together: the same key in flight gives 1 nota and 1 `ulangan` (route A entry and route B slip insert); different carts in the same store both save; Koreksi vs a tempo payment on the same nota, Batalkan vs Koreksi of one nota, and `simpan_keranjang` vs a single-store save on each store finish with no deadlock and one winner where only one may win. Repeated with `SET default_transaction_isolation = 'repeatable read'`: the waiting call fails with 40001, nothing is logged, and a resend with the same key saves or replays (pins down 4.2) |
| `terapkan.test.ts` | `terapkan-sql` runs twice in a row on a fresh database with no error and no change in `periksa_aturan`; a seed row already present does not fail the second run; a changed index definition without a new name is refused by `periksa_aturan` |
| `idempotensi.test.ts` | A replay returns a byte-identical `jawaban` with `ulangan: true` and no new ledger rows. The same key with a changed payload, store, action or user gives `KUNCI_SUDAH_DIPAKAI`, logged. A refusal, then the same key with a fixed payload, gives ok. A direct slip insert (route B simulation, `jalur 'B'`) and its duplicate give `hasil 'ok'` then `'ulangan'` with the same `nomor` |
| `keanggotaan.test.ts` | For every action in `AKSI`: `luar` gives `BUKAN_ANGGOTA` with a stub `muatan` (2.3.26); inactive membership gives `BUKAN_ANGGOTA`; inactive user gives `PENGGUNA_TIDAK_DIKENAL`; a CV member on TOKO2 gives `BUKAN_ANGGOTA`; each role outside `_peran_boleh` gives `PERAN_TIDAK_BOLEH`. `putuskan_persetujuan` / `simpan_pengguna` through jalur A or B, and `muat_saldo_awal` through A, B or C, give `JALUR_TIDAK_BOLEH`. A payload over 262,144 bytes gives `MUATAN_TERLALU_BESAR` with no copy kept |
| `waktu.test.ts` | Section 9 |
| `serentak.test.ts` | **Concurrency:** 30 separate `pg` connections × 10 rounds, all calls at once (`Promise.all`); each call is `simpan_nota` with 1–4 random lines over 5 items (3 layers of 40 each). Assertions: no thrown error and no 40P01; `nomor` distinct and contiguous from 001; in SQL numeric, per item `awal − terjual = Σ qty_sisa = −Σ qty of layer movements`; no FIFO violation; `daftar_galat` rows = refusals. A second run in `blokir` mode with mixed `buka_sesi_kas` and `catat_kas_*`. A third run in `peringatan` mode with stock exhausted, checking open movements |
| `fifo.test.ts` | Layer order, partial layers, provisional cost = newest layer, `BIAYA_TIDAK_DIKETAHUI`, the `blokir` refusal |
| `kontrak.test.ts` | `PESAN_KODE` ≡ `pesan_kode()`; `PERAN_AKSI` ≡ `_peran_boleh`; `JALUR_AKSI` ≡ `_jalur_boleh`; the zod schemas accept every payload used in the SQL tests, including the seeded Umum id |
| `lint.test.ts` | No clock calls outside the allowed functions (4.1). No `ADD CONSTRAINT`, `CHECK (`, `UNIQUE` or `DROP TABLE` aimed at a managed table in `db/migrations`. Every `_tolak('<KODE>'` literal in `db/` has a row in Appendix A and in `PESAN_KODE`. No `_jalankan_aksi_pada` under `db/migrations/`. The forbidden names of section 9 rule 4. (The connector rules are the allowlist lint, `operasi.test.ts`, 10.4) |
| `periksa.test.ts` | `periksa_aturan()` is ok after apply. Dropping one trigger and one index gives `ok: false` with both names |

### 10.3 `fungsi` (Vitest project `fungsi`, `functions/test`, PG16)

`tanganiAksiPos` is called with fake requests against a test database:
- no `auth` → `unauthenticated`;
- `auth.uid` is used and a `uid` field in the payload is ignored;
- a nota is saved with `permintaan_aksi.jalur = 'C'` when the test login is a member of `pos_peran_fungsi`, and `'A'` otherwise;
- the transaction is READ COMMITTED even with `default_transaction_isolation = 'repeatable read'` on the database;
- a token without the `pos_anggota` claim → `permission-denied`;
- the seeded Umum id passes the zod schema;
- a refusal returns `ok: false`;
- an action outside `AKSI_RUTE_C` → `invalid-argument`;
- a date column comes back as text.

### 10.4 `test:emu` (Vitest project `emu`, `tests/emu`)

- The emulator runs on local PG through `tools/emu.mjs uji`.
- Users come from the Auth emulator: Admin SDK `createUser`, then web SDK `signInWithEmailAndPassword` with `connectDataConnectEmulator(dc, '127.0.0.1', 9399)` [Spike: Q5 way 1].
- Seeding is the same as in 10.2.

| File | Proves |
|---|---|
| `rute-b.test.ts` | **Run first** (settles 12.3 #3 locally). `AjukanAksi`: one saved nota (answer in the same request, `ok: true`, number format); one refused save (`HARGA_BERUBAH`) with `ok: false`, `ref_galat` and a `daftar_galat` row; a duplicate with the same key gives `hasil 'ulangan'` with the same `nomor`, no error and no second nota; `JawabanAksi` as another user gives `[]` |
| `rute-a.test.ts` | `AksiLangsung` and `AksiLangsungDml`: one saved, one refused, a duplicate, the same assertions |
| `operasi.test.ts` | The allowlist lint of 7.2 and 7.4 over every `.gql` file, plus: every list field has `limit`; every non-`NO_ACCESS` operation has the claim `@auth`. A deliberately bad fixture operation (a `$pemanggil` variable feeding `uidPemanggil`, a `jalur` variable) makes it fail |
| `klaim.test.ts` | A signed-in user without the `pos_anggota` claim is refused by every action and read operation; with the claim and no membership, the action answers `BUKAN_ANGGOTA` |
| `cetak_ulang.test.ts` | 5.4: `notaDariBaca(NotaById)` deep-equals the saving answer's `data.nota` for fixtures 1–3 and a Koreksi replacement |
| `rute-c.test.ts` | `httpsCallable('aksiPos')` against the Functions emulator (local `POS_PG_URL`): one saved, one refused |
| `baca.test.ts` | Each 8.2 query against the read matrix of 8.1: a member gets data; `luar` gets `PERMISSION_DENIED "BUKAN_ANGGOTA"`; a kasir on a pemilik query gets `"PERAN_TIDAK_BOLEH"`; a kasir and a konsultan who are TOKO2 members get `"PERAN_TIDAK_BOLEH"` on `Riwayat` for TOKO2 and data on CV, and get data from every operasional query on TOKO2; views return text quantities; `VTagihanTerbuka` equals `_saldo_tempo` per customer; `limit` is respected. The `@view(sql:)` assumption (12.3 #6) is settled here |
| `skema.test.ts` | `db/skema/skema.sql` equals a fresh `db:skema` output. After an emulator reload: `periksa_aturan` reports what the reconcile removed (expected: nothing, since nothing removable exists); after `terapkan-sql` it is ok |

The emulator runs operations one at a time on one backend [Spike: Q6], so concurrency is proven only in 10.2 and in the trial week. The emulator accepts unsigned tokens [Spike: Q5], so token security is proven only on the real service.

---

## 11. Trial-week kit and the go-live procedures (described only; built in the next run)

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
| `.github/workflows/rilis.yml` and `periksa.yml` | The pipeline in the 1.5 order, with a manual run for produksi; the read-only health check started by the owner |
| `tools/uji-coba/pulihkan.mjs` | Backups on; one timed restore of the empty production database into a new instance; then `periksa_aturan` and one nota |
| `tools/uji-coba/beban.mjs` | Load test: two stations at 5× the normal pace plus a month-end report query; records CPU and connections to fix the database size. Then loads a synthetic year (about 15,000 notas, 30,000 stock movements, 1,200 items, 500 customers) and records `EXPLAIN (ANALYZE, BUFFERS)` for `KatalogKasir`, `DaftarHarga`, `DaftarPelanggan` and `TagihanPelanggan` (8.3, 12.3 #14) |
| `web/public/uji-loket.html` | The counter-PC page: save time over the shop's connection (route B, practice copy, test user) and one test nota through the normal print window |
| `tools/uji-coba/siapkan-latihan.mjs` | Writes practice-copy versions of the import files with every Toko pemilik set to "CV", because the practice copy has one store, marked LATIHAN. The production importer has **no** override. [Builder decision] Reason: production code must have no way to move an item to the other store |
| `tools/uji-coba/putar-ulang.mjs` | Replay of the past Toqoo weeks into the practice copy (11.3). Practice project only |
| `tools/kosongkan-produksi.mjs` | Empties production before the first real nota (proposal 5: "Until the first real nota, production may be emptied and reloaded"), 11.2 |

### 11.2 Production dress rehearsal (28–30 Dec) and the opening load (1 Jan)

1. **By Mon 28 Dec**, through the pipeline: `pasang_awal`, settings, users (Auth accounts with the `pos_anggota` claim; `pengguna`; PINs), items, January prices and customers. The CV gets **rehearsal settings**: `mulai_jual` 2026-12-28, a `pengaturan_pajak` row from 2026-12-28 with the real values, and `nama_nota` "GLADI - BUKAN NOTA ASLI". A rehearsal float is loaded with `muat_saldo_awal` `modal_awal` (batch `GLADI-1`).
2. **28–30 Dec, rehearsal:** real users and PINs, a nota from each device, printing from the PC and from a phone, a Koreksi with approval, closing the day.
3. **Wed 30 Dec, after the rehearsal:** `kosongkan-produksi`, then the pipeline loads the same files again, now with the real settings (3.1: `mulai_jual` 2027-01-01 for the CV, 2027-02-01 for store 2; tax rows from those dates; the real `nama_nota`). `kosongkan-produksi` leaves Firebase Auth and `rahasia_pengguna` untouched, so **users and PINs survive** and the owner is told so beforehand (proposal 8). Then `periksa_aturan('produksi')`.
4. **Thu 31 Dec:** count on `LembarHitung` sheets (8.2) with the time on each sheet; Toqoo exports after closing (job 11).
5. **Fri 1 Jan:**
   1. `tools/muat-saldo-awal.mjs --coba` for stock, Piutang awal and float: the action runs inside a transaction that is rolled back, and the tool prints the totals and every unmatched row (4.5 "Opening load").
   2. The real load, batch by batch.
   3. **Reconcile three totals:** number of items, stock value (`DaftarStokAwal`) against the count sheets, Piutang awal against Toqoo's list. If they do not reconcile, the load is fixed by emptying and reloading (steps 3 and 5.1–5.2), which is allowed only because no real nota exists yet; it may run into Sat 2 Jan, the spare day.
   4. **Only after the three totals reconcile:** one test nota is saved, printed, corrected and cancelled, through today's session opened by the float batch. It stays in the CV's books with no effect on sales or PPN (proposal 8). This first nota dated in 2027 **closes the emptying window**: `kosongkan-produksi` refuses from then on.
   5. The owner signs `DaftarStokAwal`; the drawer session is closed. On Sun 3 Jan the cashier opens the day as usual.
6. **Sun 31 Jan, store 2:** the same load for store 2 (stock, float, its January 2027 tempo notas). Production can no longer be emptied, so the load runs `--coba` first and is checked against the count before the real run; a wrong stock row is then fixed only by `sesuaikan_stok` with the owner's approval, and a wrong Piutang awal row cannot be corrected (2.3.13).

**`kosongkan-produksi` guards** [Builder decision: the owner's rule allows emptying until the first real nota, so a loaded opening batch does not block it]:
- It refuses if any `nota` has `tanggal >= '2027-01-01'` (the 1 Jan test nota included).
- It refuses unless run from the manual `rilis.yml` job with `--lingkungan produksi` and the operator types the project id and the word `KOSONGKAN`.
- As the owner role, in one transaction: `ALTER TABLE … DISABLE TRIGGER USER` on the 28 tables of schema.gql, delete their rows, re-enable the triggers, then `periksa_aturan('produksi')`. `rahasia_pengguna` and `_migrasi_sql` are not touched.
- The job and the tool are deleted from the repository after the first selling day (Sun 3 Jan), so the pipeline can no longer run them.

### 11.3 Replay of past Toqoo weeks (practice copy only)

The replay is the arithmetic proof from about Sun 20 Dec and part of go-live check 4 (proposal 8: "two full past weeks of Toqoo sales, Mon 30 Nov to Sat 12 Dec, through the same saving routine, at the prices Toqoo sold at"). It needs Toqoo's sales export with nota lines and times (job 4) [Open 12.3 #15]; without it, the cashiers key the days instead (9A-6).
- **Where:** the practice project only, through `_jalankan_aksi_pada` (`db/latihan/`, jalur T, owner role). Nothing of it exists in production.
- **Store:** the one practice store (all items, 11.1 `siapkan-latihan.mjs`), with `mulai_jual` and a `pengaturan_pajak` row from 2026-11-30 (3.1), `stok_minus 'peringatan'`, and `batas_diskon_bebas` and `batas_ongkir_bebas` at their maximum, because Toqoo's past discounts and fees were given without this app's approvals.
- **Order of calls, per day, in time order** (each call with its own Toqoo instant as `p_waktu`):
  1. `buka_sesi_kas` at the day's first nota minus one minute.
  2. Before each nota, for each line whose sold price differs from the price in force at that instant: `ubah_harga` at the nota's instant minus 1 ms, so `_harga_berlaku(…, ctx.waktu)` (4.3) finds the price as sold. Price rows are time-bounded, so these past rows never change today's prices.
  3. `simpan_nota` with the Toqoo nota's lines, payment method and customer (mapped through `barang_toqoo` and `nama_toqoo_kunci`, as the opening load does); `total_tampil` is Toqoo's total.
  4. `tutup_sesi_kas` after the day's last nota, counting the expected drawer.
- **Report:** per day and payment method, the app's sales against Toqoo's own report, to the rupiah; every refused nota with its code and Toqoo number. A refusal is explained one by one; it never changes a rule.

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
| 8 | `barang_toqoo` as the 28th table | The template's proposed "Kode Toqoo" mapping |
| 9 | Codes unique case-insensitively through `kode_kunci` (lower) columns with `@unique` | Templates compare codes without case; functional unique indexes would be dropped |
| 10 | `harga.harga NULL` = tier withdrawn | "To stop selling a tier, the owner tells me" needs a record |
| 11 | Delivery fee is not discounted | It is a separate taxable line; ask the consultant |
| 12 | Nota total must be > 0 | Payment rows need `jumlah > 0` |
| 13 | Fixture functions 4–9 TS-only for now | Phase 1 does not use them in SQL |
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
| 30 | `muat_saldo_awal` is jalur T only, through the owner-only `jalankan_aksi_pipa`; the `modal_awal` batch opens the first session; the tool maps Toqoo keys and has a dry run | The load runs from the pipeline; the float needs a drawer; Toqoo's files carry Toqoo keys |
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
| 47 | The opening load converts Harga Modal through `isi` and uses a qty-weighted average for merged Toqoo items | Toqoo's report is per Toqoo unit and per Toqoo item |
| 48 | Route A keeps the SELECT form; the DML slip form is deployed beside it in the trial | SELECT is proven end to end; DML is the documented statement kind |
| 49 | Paper notas use the paper date for settings, prices and due date; cash goes to today's drawer | Proposal 4: the paper nota keeps its date; the cash is in today's drawer |
| 50 | The PIN hash is peppered (HMAC with a Secret Manager key) and still travels through `server.gql`; the function has no own database line | Proposal 3: no own line in normal use; a leaked hash is useless without the pepper |

### 12.3 Open unknowns (not settled by the spike or a local check)

Each item: the working assumption, where it is settled, and the fallback. Items 3 and 6 are settled by the first local emulator tests (10.4); the rest in the trial week on Google or later as stated.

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
11. **Live updates** on `AntrianCetak`.
12. **Backups:** restore on the smallest size, point-in-time recovery, the location of the logs.
13. **PIN phase:** the per-device lock-screen counter, cashier take-over by PIN (custom tokens), approval from a phone, and jalur S through the Admin SDK without impersonation (7.4; the hash format with pepper is fixed, 2.3.5). Settled by an emulator test before the PIN phase starts.
14. **Database size and read plans** from `beban.mjs`, including `EXPLAIN` on a synthetic year (8.3). Fallback: a running stock balance only if a plan misses 300 ms.
15. **Toqoo's exports (job 4, job 11):** the format of Toqoo IDs, whether the customer export has a code, and whether the sales export has nota lines and times. The replay (11.3) and the 31 Dec "sold while counting" correction need lines and times. Fallback: cashiers key the days (9A-6).
16. **Consultant answers** that can change settings before 1 Jan:
    - the rounding order;
    - per line or on the total;
    - whether ongkir is taxable and discountable;
    - store 2's PKP status;
    - the DJP goods and unit codes;
    - a Koreksi in an earlier month;
    - Q12: which books the flagged Toqoo-era returns belong to.

### 12.4 Points for the owner (the default is used until answered)

1. `batas_ongkir_bebas` default **Rp 500,000** (decision 42); any delivery fee above it needs approval.
2. A registered customer without tempo terms can still pay part now and part later only through a tempo approval due the same day (decision 41); this is how 9A-5 "Tempo with two payments" works for customers the owner has not given terms.
3. Merged Toqoo items load at the qty-weighted average Harga Modal (decision 47); the load report lists each merge.
4. Store 2's 31 Jan load cannot be emptied and reloaded, because CV notas exist by then (11.2 step 6).
5. If the 1 Jan load does not reconcile by 18:00, the test nota is made on Sat 2 Jan and is dated 2 Jan (11.2 step 5.4).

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
| `NAMA_TOQOO_GANDA` | Nama di Toqoo dipakai lebih dari sekali |
| `TOKO_TIDAK_BOLEH_BERUBAH` | Toko pemilik barang tidak boleh diubah |
| `IDENTITAS_TIDAK_VALID` | Nomor identitas tidak valid |
| `UBAH_KHUSUS_PEMILIK` | Perubahan ini khusus Pemilik |
| `PEMILIK_TERAKHIR` | Tidak bisa mencabut Pemilik terakhir |
| `KERANJANG_TIDAK_VALID` | Keranjang dua toko tidak valid |

Guard codes (PT422, raised by triggers; the device sees `ATURAN_DILANGGAR`; the original message is in `daftar_galat.rincian.message`):

| Code | Pesan |
|---|---|
| `TULIS_LANGSUNG_DITOLAK` | Tulis langsung ke tabel ditolak |
| `HANYA_TAMBAH` | Data ini hanya boleh ditambah |
| `HAPUS_DITOLAK` | Data tidak boleh dihapus |
| `KOLOM_TIDAK_BOLEH_DIUBAH` | Kolom ini tidak boleh diubah |
| `TRUNCATE_DITOLAK` | Pengosongan tabel ditolak |
| `ATURAN:<tabel>:<aturan>` | Row rule from `_cek_<tabel>`, reported as `ATURAN_DILANGGAR` |

Device-only texts (not database codes): `MASUK_DULU` "Silakan masuk dulu", `Periksa nota ini`, `Masuk ulang`, `Tidak ada koneksi`.

## Appendix B. Function inventory (checked by `periksa_aturan`)

- Pure: `tanggal_wib`, `bagi_bulat`, `pecah_ppn`, `bagi_proporsional`, `hitung_nota`, `pesan_kode`.
- Envelope: `_proses_aksi`, `jalankan_aksi`, `jalankan_aksi_server`, `jalankan_aksi_pipa`, `_jalankan_badan`, `_permintaan_aksi_proses`, `_aksi_dikenal`, `_peran_boleh`, `_jalur_boleh`, `_kode_dari_sqlstate`, `_tolak`, `_catat_galat`, `_audit`, `_jsonb_aman`, `_muatan_stub`, `_iso`.
- Outside production only (`db/latihan/`): `_jalankan_aksi_pada`. `periksa_aturan('produksi')` requires it to be **absent**.
- Helpers: `_cek_pemanggil`, `_kunci_toko`, `_nomor_nota_berikut`, `_pengaturan_pajak_berlaku`, `_harga_berlaku`, `_saldo_tempo`, `_dibayar`, `_ambil_stok_fifo`, `_simpan_satu_nota`, `_nota_json`, `_pakai_persetujuan` (21–23 Dec), and the readers `_m_uuid`, `_m_uuid_aman`, `_m_uang`, `_m_int`, `_m_qty`, `_m_teks`, `_m_pilihan`, `_m_bool`, `_m_versi`.
- Guards: `_penjaga`, `_tanpa_truncate`, and one `_cek_<tabel>` per table that has rules.
- Bodies now: `_aksi_simpan_nota`, `_aksi_buka_sesi_kas`.
- Public entries now: `simpan_nota`, `buka_sesi_kas`. The others are added with their bodies, one per row of 4.5.
- Health and setup: `periksa_aturan`, `pasang_awal`.
- Privileges (`0980_hak.sql`, 4.1): the writer may execute only `jalankan_aksi`, `jalankan_aksi_server`, `tanggal_wib`, `bagi_bulat`, `_saldo_tempo`, `_iso`; `pos_peran_fungsi` only `jalankan_aksi`; PUBLIC nothing. `periksa_aturan` checks all three.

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
| F5 | major | ACCEPT, modified | Proposal 9A-5 promises "Tempo with two payments (registered customer)". A customer without terms now has limit 0, so tempo works with one `tempo_lewat` approval, due the same day; the three tempo refusals are approvable. Not by enabling `bayar_campur`: the owner answered "one method per nota" (2.3.12, 5.3 step 13, 12.4 #2) |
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
| F18 | minor | ACCEPT | Proposal 3: every typed money figure is limited or approved. `batas_ongkir_bebas` (default Rp 500,000, owner to confirm), `persetujuan_ongkir_id`, `ONGKIR_PERLU_PERSETUJUAN`, approval kind `ongkir` (2.3.1, 5.1, 5.3, 12.4 #1) |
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
