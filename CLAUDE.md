# POS Indo HPL

Cashier, stock and tax app (PWA, Indonesian UI) for a building-materials store with two stores: CV Indo HPL Kencana Pura (PKP from about mid-January 2027) and the owner's personal non-PKP store (also from the first selling day; owner decision 8 Dec 2026). Replaces Toqoo; first selling day Sun 3 Jan 2027. The cashier uses it all day.

The full design is `docs/spec/phase1-spec.md` (the source of truth; build order in section 0.1). Model routing follows claude-kit 2.0 (`.claude/rules/model-routing.md`, `playbook.md`, `branch-work.md`; version in `.claude/kit-version`), with the project additions below. Where they differ, this file wins: the git rule below (no pull requests unless the owner asks) replaces the kit's pull-request steps, and database code goes to Opus workers from the start.

## Stack

- Language / framework: TypeScript 6 (strict), React + Vite PWA in `web/`, Node 24 Cloud Functions in `functions/`
- Database: Firebase SQL Connect (Data Connect) on Cloud SQL PostgreSQL 18 in Jakarta; local PostgreSQL 16 for tests
- Runs on: web browser at the till (PC), phones for approvals and count links

## Commands

- Install: `npm install`
- Run locally: `npm run web:dev` (fake backend: see `web/README.md`); emulators: `node tools/emu.mjs mulai`
- Test: `npm run test:db`, `npm run test:hitung`, `npm run test:cari`, `npm run test:emu`, `npm run test:web`, `npm run uji:web`, `python3 tools/templat/test_checks.py`
- Build: `npm run dc:bangun` (connector, must report 0 not accepted); `npm run db:skema` after any `schema.gql` change
- Lint / type-check: `npm run tipe` (SQL lint runs inside `test:db`)

## Throwaway tests for reviewers

- Where they go: database `db/tests/zz-<name>.test.ts`; screens `web/test/zz-<name>.test.tsx`. Other places (the scratchpad, /tmp) are not picked up by the test config. Never commit them.
- Start from: database `db/tests/opname-riwayat-tarik.test.ts` (fixtures `isiUji` and `aksiOk` from `isi-uji.ts`, plus `jual-bantu.ts`, `beli-bantu.ts`, `saldo-bantu.ts`); screens `web/test/kasir-hari-pertama.test.tsx` (`AdapterPalsu`, `PenyediaApp`, `MemoryRouter`). The database name given to `isiUji("zz_<name>")` must be unique.
- Run one file: database `node tools/pg-lokal.mjs pastikan && npx vitest run --project db db/tests/zz-<name>.test.ts`; screens `npx vitest run --project web web/test/zz-<name>.test.tsx` (both from the repository root). Never run two database or emulator commands at once.
- See its output: add `--silent=false`; without it `console.log` is hidden.
- Clean up: delete only the files you created, by name (no wildcards: another reviewer's `zz-*` file may be there).

## Where things are

| Folder | What's in it |
|---|---|
| `dataconnect/` | `schema/schema.gql` (all tables and views), `connector/*.gql` (operations) |
| `db/migrations/` | Hand-written SQL: guards, row rules, every action (`_aksi_*`), numbered and re-runnable |
| `db/tests/` | Database tests (Vitest + pg), fixtures in `dunia.ts` |
| `packages/hitung/` | Money and tax arithmetic (TS twin of the SQL; must agree) |
| `packages/cari/` | Cashier item search |
| `packages/kontrak/` | Shared payload/answer types (zod), codes (`PESAN_KODE`), print layout |
| `functions/` | PIN, approvals, count links |
| `web/` | The PWA; `src/data/adapter.ts` (real) and `src/data/palsu.ts` (fake backend) |
| `tests/emu/` | End-to-end tests against the emulators |
| `tools/` | Local PG, emulator, migrations, release, owner tools |
| `docs/` | Spec, owner guides, templates notes |

## Sensitive areas

- **Money, tax and stock logic** (worker at effort `high`; reviewer on `opus`; the main session reads every changed line and checks one worked example by hand): `db/migrations/0100_hitung.sql`, `0400_aksi_nota.sql`, `0410_aksi_kas.sql`, `0450_aksi_pembelian.sql` and any later stock/opname/report SQL, `packages/hitung/`, `packages/kontrak/src/cetak.ts`
- **Database schema and migrations** (main session decides; reviewed on `opus`): `dataconnect/schema/`, `db/migrations/`
- **Writing database code and its tests** (worker on `opus`, effort `high`, from the start, not only as an escalation): every action and helper in `db/migrations/`, and the tests that prove them in `db/tests/` and `tests/emu/` (refusals, replay, races between two users, store separation, money and stock exactness). Simple mechanical tests and the TypeScript types that mirror the SQL stay on `sonnet`.
- **Running tests** stays on `test-runner` (`haiku`): a test passes or fails whichever model runs it.
- **Screen code that moves money or guards the till** (worker at effort `high`; reviewed on `opus` with the review cycle below): in `web/src/`, anything that saves a sale or payment (Kasir, Koreksi, Batalkan, tempo payment, cash drawer, purchases and supplier payments), retry and offline behaviour and idempotency keys (`konteks.tsx`, `data/adapter.ts`), the screen lock, and the approval dialogs. Display-only screens are not in this group.
- **Login, permissions, PIN, approvals, security rules** (main session only; reviewed on `opus`): `functions/src/pin.ts`, `0300_amplop.sql`, `0440_aksi_persetujuan_cetak.sql`, `0990_periksa.sql`, connector `@auth` levels, `web/src/komponen/KunciLayar.tsx`
- **Never read or print:** `.env`, `functions/.secret.local`, any key, password or code. Never send a password, key or code to anyone, the owner included.
- **Private business data:** the owner's Toqoo exports, item and customer names, cost prices. Keep them in the session scratchpad only; never commit them or send them to an outside service. Tests use invented items, customers and users only.

## Project rules

- **Review cycle for the sensitive areas above:** build, then independent reviewers on `opus` that try to break it (money/tax/stock and security), fix with a test that fails before the fix, then an independent re-check before sign-off. Display-only screens and low-risk code: one `sonnet` reviewer. Reviewers of the sensitive areas reproduce each problem before reporting it.
- **Two stores never mix:** no sale, stock, cash or debt of one store is written as, or moved to, the other. No hidden or off-the-books sales; every nota is numbered and recorded.
- Money: whole rupiah as integers (BigInt in TS); rounding exactly as spec section 3; SQL and `packages/hitung` must agree (cross-check tests).
- Stock: changes only through stock movements and FIFO layers written by actions, never by editing quantities.
- Devices ask, the database decides: every write goes through an action in `db/migrations/`; refusal codes are in `pesan_kode` = `PESAN_KODE` = spec Appendix A.
- UI text: Bahasa Indonesia, exactly as the spec gives it. Code, comments, commits and docs for builders: English.
- Dates: WIB; the database clock is read only at the allowed entry points (spec section 9).
- Connector operations already released: never remove or rename a field or variable of an operation in `dataconnect/connector/*.gql`; keep the old one marked `@retired(reason: ...)` and add the new one beside it. The deploy refuses a removal (older app versions still call it), and local checks cannot see this.
- Spec changes only where it is silent or contradictory: mark the text with the revision and add a decision row.
- Git: work on `claude/new-session-8qr4vb`; no pull requests unless the owner asks.
- Replies to the owner: keep two clearly separate sections under their own headings, in this order: **What you need to do** (the owner's steps, numbered, or "Nothing" when there are none) and **What I did / am doing** (Claude's work and its status). Never mix the owner's steps into the account of Claude's work. Short paragraphs, one topic each.

## Done means

- `npm run tipe` clean; `test:db`, `test:hitung`, `test:cari`, `test:emu`, `test:web`, `uji:web` and the template checks pass; `dc:bangun` has 0 not accepted.
- For the sensitive areas, the review cycle above is complete and every confirmed finding is fixed with a test.
- No real item or customer names, and no secrets, in the commit.
