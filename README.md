# POS-INDO-HPL

Cashier, stock and tax PWA for a two-store building-materials shop (store 1: a PKP company that charges
PPN; store 2: a non-PKP business). All screen text is Indonesian; code identifiers, tables and routines
use the Indonesian names fixed in the build spec.

Governing documents: `docs/pos-app-build-brief-2026-12.md` (the brief), `docs/proposal-phase0.md`
(approved plan), `docs/pertanyaan-konsultan-pajak.md` (tax defaults until the consultant answers), and
the Phase 1 build spec.

## The rule: devices ask, the database decides

A device never sends a total, tax, cost, nota number, date or time for the database to use. It sends a
request (an action name and a payload of what a person chose or typed); one PL/pgSQL routine per action
checks the caller's membership and role, computes everything, writes the append-only ledgers and
answers. The caller's uid always comes from the verified token (`auth.uid`), never from the payload.
PINs never travel through SQL Connect; they are checked in a Cloud Function.

Every sale is recorded on the store that owns the item. There is no path that saves a sale without a
nota, a number and its ledger rows.

## Layout

```
package.json            npm workspaces (packages/*, functions); root scripts
tsconfig.base.json      TypeScript 6.0, strict, nodenext, ES2023 (every tsconfig extends it)
vitest.config.ts        Vitest projects: hitung, db, fungsi, emu
firebase.json           SQL Connect, Auth and Functions emulators (project id demo-pos)
.firebaserc             default demo-pos; aliases latihan / produksi filled at job 1
dataconnect/            SQL Connect (Firebase Data Connect) service "pos", database "posdb"
  dataconnect.yaml        location asia-southeast2, schemaValidation COMPATIBLE
  schema/schema.gql       every @table and @view type
  connector/              connector "kasir": aksi.gql, baca.gql, server.gql
db/
  migrations/           HAND-WRITTEN SQL: NNNN_nama.sql, re-runnable, applied everywhere
  latihan/              test and practice-copy SQL; NEVER applied to production
  skema/skema.sql       DDL that SQL Connect generates from schema.gql (npm run db:skema); do not edit
  tests/                Vitest + pg against local PostgreSQL (project db)
packages/hitung/        pure money and tax arithmetic, BigInt inside (project hitung)
packages/kontrak/       action names, roles, codes and messages, zod payloads, shared by all
functions/              Cloud Functions (Node 24): route C, later PIN checks (project fungsi)
tests/emu/              end-to-end tests against the emulators (project emu)
tools/                  pg-lokal.mjs, emu.mjs, terapkan-sql.mjs, periksa.mjs, lib/
web/                    placeholder; the PWA comes later
.lokal/                 git-ignored local state (PostgreSQL data, emulator log)
```

### Where SQL lives

- Tables are declared in `dataconnect/schema/schema.gql`; SQL Connect creates them. Uniqueness only
  through `@unique` (the schema reconcile drops hand-written CHECK and UNIQUE constraints).
- Everything else is hand-written SQL in `db/migrations/`: routines, triggers (row rules, append-only
  guards), non-unique indexes, privileges, seed rows, `periksa_aturan()`. Every file is re-applied on
  every run, so it must be re-runnable (`CREATE OR REPLACE`, `DROP TRIGGER IF EXISTS` + `CREATE TRIGGER`,
  `CREATE INDEX IF NOT EXISTS`, seeds with `ON CONFLICT DO NOTHING`). No `BEGIN`/`COMMIT` inside a file,
  no `DROP TABLE`, no constraint changes on managed tables.
- Use only PostgreSQL features present in both 16 (local) and 18 (production); no `uuidv7()`.

## Requirements

- Node.js 22.23.5 or newer (CI and Cloud Functions use 24, see `.nvmrc`). Everything runs on Node 22.
- PostgreSQL 16 binaries in `/usr/lib/postgresql/16/bin` (override with `PG_BIN`).
- Java (for the Firebase emulators). The SQL Connect emulator binary is downloaded into
  `~/.cache/firebase/emulators` on first use.
- `npm ci` once. The Firebase CLI is a pinned dev dependency: use `npx firebase`, not a global one.

## Local PostgreSQL

```
node tools/pg-lokal.mjs mulai      # (alias start) init if needed, start on 127.0.0.1:54329, create posdb and pos_templat
node tools/pg-lokal.mjs status
node tools/pg-lokal.mjs psql -c "select version()"
node tools/pg-lokal.mjs henti      # (alias stop)
node tools/pg-lokal.mjs atur-ulang # (alias reset) delete the data folder and start fresh
```

The cluster is throwaway: data in `.lokal/pg16` (or `POS_PGDATA`), trust auth on 127.0.0.1 only,
session time zone UTC. Run as root, the server runs as the `postgres` OS user; otherwise as the current
user. With `POS_PG_URL` set (CI service containers), the tools use that server instead.

Connection string: `postgresql://postgres@127.0.0.1:54329/posdb?sslmode=disable`.

## Applying the hand-written SQL

```
npm run db:terapkan                                     # local posdb, lingkungan lokal (also db/latihan)
node tools/terapkan-sql.mjs --url <pg url> [--peran <role>] [--lingkungan lokal|latihan|produksi]
npm run periksa                                         # runs periksa_aturan() and prints its JSON
```

One run applies every file of `db/migrations/` in name order (then `db/latihan/`, except on
`produksi`) inside one transaction, records each in `_migrasi_sql`, runs `periksa_aturan()` and
commits only if it is ok. It prints one line per file (`baru`, `sama` or `berubah`).

## Emulators

```
npm run emu:mulai          # SQL Connect + Auth + Functions on local PostgreSQL, then applies db/migrations
npm run emu:henti
node tools/emu.mjs jalankan [--hanya dataconnect] -- <command>   # start, run the command, stop (like emulators:exec)
npm run db:skema           # regenerate db/skema/skema.sql from schema.gql (in a throwaway database)
npm run dc:bangun          # offline compile of dataconnect/; fails on any unaccepted warning
```

The SQL Connect emulator uses the local PostgreSQL through `FIREBASE_DATACONNECT_POSTGRESQL_STRING`,
never PGlite. It connects to the database named in `dataconnect.yaml` (`posdb`), whatever database the
string names. It reconciles the schema on every start, which is why `mulai` re-applies `db/migrations`.
Emulator project id: `demo-pos` (a `demo-` id never reaches real Google services).

## Tests

```
npm test                 # test:hitung, then test:db, then test:emu
npm run test:hitung      # packages/hitung: pure arithmetic, no database
npm run test:db          # db/tests and functions/test against local PostgreSQL (starts it if needed)
npm run test:emu         # tests/emu: starts the emulators, runs the tests, always stops them
npm run lint             # tsc --noEmit over all TypeScript
```

Run one file: `npx vitest run --project db db/tests/simpan-nota.test.ts`.
