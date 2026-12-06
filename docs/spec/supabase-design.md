# Migration design: Firebase SQL Connect to Supabase

For the lead developer and the Phase 1 builders. Written 6 Dec 2026, in English. Domain names are Indonesian and match `docs/spec/phase1-spec.md` ("the spec") exactly.

**Revision 2 (6 Dec 2026, after two reviews).** Main changes: the practice copy moves to its own Free organization and its own web origin; the developer works on branch `kerja`, and `main` takes only owner-approved merges; the backup login gets `BYPASSRLS`; the PIN hash keeps its version in a separate column; SIBUK counts as "outcome unknown"; the spend cap is off on production with a monthly usage check; hourly copies are incremental; the backup machine defaults to the counter PC; revision-3 commitments are mapped one by one (7.2); cost, consultant text and timeline corrected. Revision 1 is kept as `migration-design.rev1.md`.

**Status:** this is a design. Nothing has been created on Supabase. The repository and the spec have not been changed. Another agent is still extending the spec, so section 4 below is a list of edits to apply after that work lands. It is not a patch.

**Sources:**
- `facts.md`: `/tmp/claude-0/s/762637706252/scratchpad/supabase/facts.md`. Supabase's own docs and pricing from its repository at commit `9140cc71`, read 6 Dec 2026, each fact with a confidence level.
- `proof/`: `/tmp/claude-0/s/762637706252/scratchpad/supabase/proof/`. The plain-PostgreSQL-16 proof with an auth stand-in ("shim"). All its checks passed. The HTTP layer (PostgREST) was not run.
- The spec and `docs/proposal-phase0.md` revision 3 ("P3").
- The npm registry and `git ls-remote`, 6 Dec 2026.

**Confidence markers used below:**
- **[H]** High: read today in Supabase's or GitHub's current docs, or proved locally.
- **[M]** Medium: an official but indirect source, or inference from official sources.
- **[U] UNCONFIRMED:** to be checked before anything depends on it. The place where it is checked is named each time.
- **[D]** a decision made in this document, with its reason.

---

## 1. Decision summary and what stays unchanged

**The owner's decision (6 Dec 2026, final):** the database moves from Firebase SQL Connect on Cloud SQL Jakarta to Supabase. He found the Google/Firebase setup too hard. The CV's NPWP is also not ready, and Google's billing tax details cannot be changed later, whereas Supabase's Tax ID can be added or changed at any time [H, facts §2, §9].

**Conditions given to the owner:**
- ask the tax consultant early whether customer NIK/NPWP may be stored on a server in Singapore (section 7.3 here);
- the cost was given as about Rp 250,000 a month more than Google. Corrected in section 8: with the practice copy on a Free organization the running bill is about Rp 580,000–670,000 a month with PPN (Supabase Pro + GitHub Pro, plus a VPS only if the counter PC is not used for backups). Against Google that is about Rp 200,000–400,000 more until March, and from April somewhere between about Rp 50,000 less and Rp 160,000 more, **without** a 7-day rewind (the hourly copy replaces it). The owner is told the corrected figure.

**What does not change.** The core of the design was ordinary PostgreSQL from the start, and all of it carries over:

| Kept as is | Spec reference | Note |
|---|---|---|
| "Devices ask, the database decides"; the device never sends totals, tax, cost, numbers, dates or times | Hard rules; P3 §3 | Unchanged |
| The caller's uid never comes from the device | Hard rules | Now taken from `auth.uid()` (the JWT verified by PostgREST) inside the entry function. There is no uid parameter on any exposed function (section 3.4) |
| No hidden or off-the-books sale path: every sale has a nota, a number and ledger rows; every sale is on the owning store; `BARANG_TOKO_LAIN` | Hard rules; 4.5; 5 | Unchanged. The single route makes this easier to audit (one exposed entry for writes) |
| All 45 tables, their columns, policies and mutable-column lists | 2.2, 2.3 | Only the DDL form changes: SQL instead of `schema.gql` (section 4) |
| Append-only ledgers enforced by triggers (`_penjaga`, `_tanpa_truncate`); delete refused everywhere | 2.5 | Unchanged. `permintaan_aksi` moves from `bebas_tambah` to `tambah` (section 2.4) |
| One PL/pgSQL body per action, membership and role check inside (`_cek_pemanggil`), envelope `_proses_aksi`, idempotency key, only `ok` final, refusals as JSON and logged in `daftar_galat` | 4.1, 4.2, 6.1 | Unchanged in substance. Proven under PostgREST transaction semantics in `proof/` (d) [H] |
| Lock order, store advisory lock, gap-free numbers | 4.3; 12.1 #4 | Unchanged |
| The time enters only at the entry points; `tanggal_wib()`; `_jalankan_aksi_pada` only in `db/latihan/` | 4.1; 9 | Unchanged. The Supabase database runs in UTC like Cloud SQL, so the same tests apply (to be checked in the first practice-project run) [M] |
| Integer rupiah, `numeric(14,3)` quantities, all tax arithmetic, `packages/hitung` ≡ `0100_hitung.sql` | 3.x | Unchanged |
| `simpan_nota` in full | 5 | Unchanged |
| Read matrix: operasional / laporan / pemilik; store 2 reports for the owner only | 8.1 | Same classes. The enforcement moves from `@check` into read functions (section 3.5) |
| The six report views | 8.4 | Same SQL. They become ordinary views (`security_invoker`) |
| Appendix A codes and messages | App. A | Kept. Two codes added (section 4, App. A) |
| `packages/hitung` and `packages/kontrak` | 1.6 | Kept. `kontrak` loses the route switch |
| Test files of 10.1 and almost all of 10.2 | 10 | Kept. The harness gains the auth shim and Supabase's roles |
| Paper-nota fallback, go-live checks 1 to 9, cut list | P3 §8 | Unchanged, apart from the dates in section 10 here |

**What changes, in one paragraph.**
- There are no more three routes, no route trial, and no emulator or reconcile workarounds.
- One saving route: `supabase.rpc('jalankan_aksi', …)` into an exposed `api` schema.
- Reads go through `api.baca_*` functions.
- PIN checks and one-time count links go through two Supabase Edge Functions, which call server-only functions that only `service_role` may execute.
- Constraints return to normal CHECK, UNIQUE and FK.
- The app is hosted as a static site outside Supabase (section 2.8).
- The production deploy is a GitHub Actions workflow that only the owner can start.

---

## 2. Architecture on Supabase

### 2.1 Organizations and projects [D]

| Item | Decision | Reason |
|---|---|---|
| Account | The owner's personal Supabase login (email + password + authenticator-app 2FA), plus a second owner as Owner member | Billing and Tax ID sit on the organization, not on the login, and can be edited later [H/M facts §2] |
| Organizations | **Two.** `Pro` organization holding only `pos-produksi`. A separate **Free** organization holding only `pos-latihan`; the owner creates it and invites the developer as a member. The developer is **not** a member of the production organization | Isolation: Fair Use restrictions are "generally applied to all projects of the restricted organization" [H, billing FAQ], so a flood or a bug on practice must not be able to restrict production; and a practice token (even a full-access "legacy" one) then cannot reach production (6.2). Also cheaper (section 8). Costs of the Free choice: practice pauses after 7 idle days (a resume click; `rilis-latihan` fails with a clear message), has no backups, runs on Nano compute, and has the Free quotas. The load test (`beban.mjs`) therefore runs on the empty production project before go-live, not on practice |
| Spend cap (production org) | **Off** [D], with a monthly look at the organization's usage page by the owner and the second owner (job "bulanan") and an `egress` line in `sehat-produksi` | With the cap on, going over any covered quota (Edge Function invocations, egress, disk size, logs …) "disallows further usage until the next billing cycle" and can lead to Fair Use restrictions: paused projects, read-only database, 402 on all API requests [H, cost-control, billing FAQ]. A stopped till costs more than overage (egress USD 0.09/GB; invocations about USD 2 per million). Supabase sends no budget alerts [H], hence the manual monthly check. The Free practice org has hard limits by nature |
| Projects | `pos-produksi` (production, Pro org) and `pos-latihan` (practice, Free org) | Same Postgres major version (17), same config pushed by the same pipeline; compute differs (Micro vs Nano), so timings are measured on production |
| Region | **Southeast Asia (Singapore), `ap-southeast-1`, picked explicitly**, never the general "APAC" choice | There is no Indonesian region [H]. A general region can land anywhere in APAC [H]. **The region cannot be changed later** [H] |
| Compute | Production **Micro** at the start (covered by the USD 10 credit). The load test (`beban.mjs`, 11.1, on empty production) decides whether it goes up to Small (+USD 5) | Resizing is a short restart [M] |
| Postgres | 17 (the platform default; 18 is not offered) [H] | The spec's "PG 16 and PG 18" rule becomes "PG 16 and PG 17" (section 4, Hard rules) |
| PITR | **Off** at the start. Production keeps daily backups (7 days) plus our own **hourly** copy in Indonesia during opening hours (section 7) | PITR costs about USD 100/month (section 8). The hourly own copy gives RPO ≤ 1 h at almost no cost. Switching PITR on later also needs at least **Small** compute [H, backups doc as published; the repository copy of 4 Dec says "all compute sizes", so treat Small as required], i.e. a compute change with a short restart outside opening hours |
| Custom domain | Not at the start. Budgeted as an option (USD 10/month) and decided after the ISP reachability test (section 10) | It helps only against DNS blocks [M facts §8] |
| API keys | The new `sb_publishable_…` key in the browser and `sb_secret_…` only in Edge Functions. The legacy `anon`/`service_role` JWT keys are **switched off in job 1** on both projects | Supabase's pages disagree on the date (the deprecation note says "early 2027", the migration guide says they "keep working until the end of 2026") [H, both]. Switching them off ourselves removes the question, and a legacy anon JWT can then no longer pass an Edge Function's `verify_jwt` |
| Realtime and Storage | Not used in Phase 1. Realtime: "Allow public access" **off** (private channels only) on both projects; no `realtime.messages` policies, so no channel is usable. Storage: no buckets | Public Broadcast/Presence would be a free relay for anyone holding the publishable key, and usage counts toward quotas. Checked by `periksa_aturan` (no policies on `realtime.messages`) and by the config push |
| Auth sessions | **Inactivity timeout 72 h** on production (Pro feature) [D]. No time-box | Refresh tokens otherwise never expire [H]. The counter PC is used daily, so 72 h only ends sessions of devices unused for three days (lost phone, ex-staff, a take-over session left behind); the user then signs in with the password again |

### 2.2 Schemas [D]

| Schema | Exposed through the Data API (PostgREST) | Contents | Who has rights |
|---|---|---|---|
| `public` | **No.** Removed from "Exposed schemas" | All 45 tables, all views, all bodies `_aksi_*`, helpers, `_proses_aksi`, `jalankan_aksi_inti`, `jalankan_aksi_pipa`, `periksa_aturan`, the per-action owner entries | `postgres` (owner) only. `anon`, `authenticated` and `service_role` have **no** table, view, sequence or function rights. RLS is enabled on every table with no policies |
| `api` | **Yes** | `jalankan_aksi` (the single write entry) and the `baca_*` read functions (section 3.5). Nothing else: no tables, no views | `USAGE` and explicit `EXECUTE` for `authenticated` only |
| `api_server` | **Yes** (it must be, so Edge Functions can call it with `supabase.rpc`) | `jalankan_aksi_server` (jalur S), `jalankan_aksi_tautan` (jalur H), `cari_tautan`, `daftar_barang_tautan`, `simpan_hash_pin`, `periksa_pin`, `periksa_pemilik`, `catat_gagal_tautan`, `catat_gagal_global` | `USAGE` and `EXECUTE` for `service_role` only. `anon` and `authenticated` get nothing, so a signed-in device that calls them gets 401/403 |
| `extensions` | No | `pgcrypto` (Supabase installs extensions here) | Called fully qualified: `extensions.crypt`, `extensions.gen_salt`, `extensions.hmac` |
| `graphql_public` | **No.** Removed from the exposed list; `pg_graphql` disabled if the dashboard allows it [M] | — | Less surface |

**Why the tables stay in `public` and are not moved to a private schema (as `inti` in the proof) [D].**
- The spec's SQL uses unqualified names with `search_path = public, pg_temp` everywhere, so there is no rename churn while another agent is still writing it.
- `public` is safe here because (1) it is not exposed, (2) every right of `anon`, `authenticated` and `service_role` on it is revoked, (3) `CREATE` on `public` is revoked from everyone except `postgres`, and (4) `periksa_aturan` proves all three (section 3.1).
- The proof showed the trap this guards against: Supabase's default grants made a careless `public.bocor` table readable by anon [H, proof (a)].

### 2.3 The single saving route

```ts
// packages/kontrak kirimAksi(), used by web/
const { data, error } = await supabase.rpc('jalankan_aksi', {
  p_aksi: 'simpan_nota', p_toko: tokoId, p_kunci: kunci, p_muatan: muatan,
});
// data = the 4.2 envelope (ok true/false). error = a request failure (section 2.5).
```
- The client is created with `db: { schema: 'api' }` (or `supabase.schema('api').rpc(...)`).
- The call is `POST /rest/v1/rpc/jalankan_aksi`, GA [H].
- Function names in `api` must be unique, because overloads are not supported [H].

```sql
CREATE OR REPLACE FUNCTION api.jalankan_aksi(p_aksi text, p_toko uuid, p_kunci uuid, p_muatan jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  RETURN public.jalankan_aksi_inti('A', p_aksi, (SELECT auth.uid())::text, p_toko, p_kunci, p_muatan);
END $$;
REVOKE ALL ON FUNCTION api.jalankan_aksi(text, uuid, uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION api.jalankan_aksi(text, uuid, uuid, jsonb) TO authenticated;
```
- `public.jalankan_aksi_inti(p_jalur, p_aksi, p_uid, p_toko, p_kunci, p_muatan)` is the spec's `jalankan_aksi` body (4.2) with the jalur passed in instead of guessed from `pg_has_role`.
  - It calls `_proses_aksi(gen_random_uuid(), now(), …)` and inserts the `permintaan_aksi` row.
  - It is owned by `postgres` and executable by nobody else. The SECURITY DEFINER wrappers in `api` and `api_server` call it as their owner.
- A null `auth.uid()` (no or expired token) gives `PENGGUNA_TIDAK_DIKENAL` and is logged, as in the proof's `BELUM_MASUK` case [H, proof (d)]. In practice PostgREST already refuses anon, because `anon` has no EXECUTE.
- **Membership claim gate [D].**
  - `jalankan_aksi_inti` first checks `auth.jwt() -> 'app_metadata' ->> 'pos_anggota' = 'true'`. The owner's user function sets this when it creates an account; `app_metadata` cannot be changed by the user [H facts §4].
  - Without the claim, the call returns `BUKAN_ANGGOTA` and writes **no** row.
  - Reason: this replaces the Firebase `@auth` claim (spec 7.1). If sign-up were ever switched on by mistake, a stranger's account still could not fill the append-only `daftar_galat` and `permintaan_aksi`.
  - This is not the beta Custom Access Token Hook: `app_metadata` is in the default token.
- **Routes A, B and C, and `kirimAksi`'s route switch (spec 7.1 to 7.5), are removed.** The data layer stays, so the screens are unchanged.

### 2.4 `permintaan_aksi`: keep it as the idempotency record and request log; drop the slip role [D]

| Option | Verdict |
|---|---|
| Drop the table and keep idempotency in `nota.kunci_perangkat` etc. | **Rejected.** Replay needs the stored *answer* (`jawaban`) for every action, not only notas. "Periksa nota ini" (6.3) needs the last answer for a key. The table is also the request audit trail (who, which route, duration) that `daftar_galat`/`ref_galat` link to |
| Keep it as both slip and record (route B) | **Rejected.** There is no insert route any more. A slip table that the API could insert into would be a second write door |
| **Keep it as the record only** | **Chosen.** Rows are written only by `jalankan_aksi_inti` (one per attempt, including `ulangan` and `kunci_bentrok`) |

Consequences for the spec (details in section 4):
- Policy `bebas_tambah` becomes **`tambah`**.
- The `permintaan_aksi_a_proses` trigger, `_permintaan_aksi_proses()` and `pos.sisip_internal` are deleted.
- `jalur` ∈ {`A` app via PostgREST, `S` Edge Function after a PIN, `T` pipeline/tools/tests, `H` count link}. `B` and `C` are gone.
- `kunci_tetap` may stay as is. Alternatively it becomes a partial unique index `UNIQUE (kunci) WHERE hasil = 'ok'` (section 4, 2.x).
- `JawabanAksi` becomes the read function `api.baca_jawaban_aksi(p_toko, p_kunci)`, filtered on the caller's own uid.

### 2.5 Refusals, logging and transactions under PostgREST

| Fact [H unless marked] | Consequence |
|---|---|
| One HTTP request = one transaction; the function's writes commit when it **returns** | A refusal returns the envelope (`ok:false`) with HTTP 200, and its `daftar_galat` and `permintaan_aksi` rows commit. Proved: proof (d) |
| Any RAISE that escapes the function rolls back everything (HTTP 400 for P0001) | Exactly the spec's "request failure" (6.1). `_tolak` (PT400) never escapes `_proses_aksi`'s inner block. Only class 40 (re-raised), 57014 (statement timeout, not catchable) and faults outside the inner block escape |
| A rolled-back insert still uses up identity values | Nota numbers already come from `penghitung_nota` inside the subtransaction, never from a sequence (spec 4.3). Keep it that way; `log_tolak` ids in the proof came out as 1 and 3 [H, proof] |
| PostgREST runs at the database default isolation, which is READ COMMITTED on Supabase [M] | The spec's READ COMMITTED behaviour (4.2: duplicate in flight → `ulangan`; two carts queue) applies. Open item 12.3 #4 closes once `serentak.mjs` reads `current_setting('transaction_isolation')` on the practice project. The design is correct under both levels anyway |
| Statement timeout: `authenticated` 8 s, `anon` 3 s; changeable per role or per function (Data API max 60 s). A function-level `SET statement_timeout` works only because PostgREST applies the function's settings before the call [H, Timeouts doc]; Postgres itself does not apply it to the statement already running [H, proved on PG16: a function declared `20s` was cancelled at 2.000 s under a session value of 2 s] | `lock_timeout` applies to **each** lock wait, not the request, so several waits (key lock, store lock, stock rows) can add up. [D] `api.jalankan_aksi` gets `SET statement_timeout = '20s'` (works under PostgREST); `_proses_aksi` lowers `lock_timeout` to **3 s** (55P03 → `SIBUK`, logged). `serentak.mjs` and `beban.mjs` measure the worst 60-line nota under contention on production Micro before go-live; the numbers go in 12.3. Report read functions also get `SET statement_timeout = '20s'` (budget 2 s per report, 12.3 #21). Jalur T (`muat_saldo_awal`, `kosongkan-produksi`) runs over the Session pooler and sets the timeout **in the session** (`SET statement_timeout = '10min'` before the call), never as a function attribute |
| supabase-js ≥ 2.102 retries only GET/HEAD/OPTIONS; `rpc()` POSTs are **never** retried | `kirimAksi` keeps the spec's own retry (6.3 rule 2): same key, same payload, after 1 s, 2 s and 4 s, each plus 0 to 500 ms jitter. Any `error` without a JSON envelope counts as "outcome unknown" |
| Read functions can be STABLE and called with `rpc(name, args, { get: true })`; GET puts the arguments in the URL, and Supabase's edge logs keep request paths and query strings [H] | [D] GET (with supabase-js's built-in retries [M]) **only** for reads whose arguments are ids, dates, codes and limits. Any read taking free text or an identity number (customer search by name, phone, NIK/NPWP) is **POST-only**: the catalog lint (`katalog.test.ts`) fails if an `api.baca_*` function with a `text` parameter not on the "codes" list is not marked post-only in Appendix B, and `kontrak` calls such functions without `get: true`. The PIN and link code never go through `api` (3.6, 3.7) |
| PostgREST `max_rows` (1000 by default) caps rows returned | Lists that the spec allows up to 5000 rows (`LembarHitung`, `DaftarHarga`, `DaftarStokAwal`, `TinjauOpname`, reports) either return one `jsonb` document (not capped by `max_rows`) or page. [D] Return `jsonb` for these |

**HTTP status mapping in `kontrak` [D].** The app never branches on SQLSTATE. It sees one of three cases:
- `data.ok === true` (or `ulangan`): treat as ok;
- `data.ok === false` with a **final** code: a refusal; show `kode` and `pesan`, keep the cart and the key;
- `data.ok === false` with `SIBUK` (or any other lock-related code listed in `kontrak` as "not final"): **outcome unknown**, because an earlier attempt with the same key may still be running and may commit. Resend with the same key (the 6.3 back-off); the screen says "Sedang diproses, mencoba lagi";
- `error` (any HTTP ≥ 400 or a network failure): outcome unknown; resend with the same key. A 401 after a failed token refresh shows "Masuk ulang".
- While a key is unresolved (outcome unknown), the app **never** offers "new cart"/"clear" for that cart; it offers only "resend" and "Periksa nota ini" (6.3), which reads `api.baca_jawaban_aksi`. This prevents a second sale with a new key.

### 2.6 Idempotency

- Unchanged from spec 4.2: the key comes from `crypto.randomUUID()` per cart, the key advisory lock, replay only of `ok`, and `KUNCI_SUDAH_DIPAKAI` for the same key with a different payload.
- New: because the HTTP client never retries a POST, every resend is deliberate and carries the same key. The silent SDK resend that route B was designed for no longer happens. Replay still covers the case where a response is lost after commit.
- `SIBUK` is never final (2.5): a resend that waited on the key lock while the first attempt was still running gets `SIBUK`, and the first attempt may commit. Only the stored answer for the key decides.

### 2.7 Edge Functions [D]

| Function | `verify_jwt` | Purpose | Calls |
|---|---|---|---|
| `pin` | true | Set or change a PIN; approve with PIN (jalur S); lock-screen take-over | `api_server.simpan_hash_pin`, `api_server.periksa_pin`, `api_server.jalankan_aksi_server`; for take-over, `auth.admin.generateLink` (section 3.6) |
| `tautan-hitung` | **false** (the only door without sign-in) | `buat` / `buka` / `kirim` of the one-time count links (spec 7.6) | `api_server.jalankan_aksi_server` (buat, with the owner's verified uid), `cari_tautan`, `jalankan_aksi_tautan`, `daftar_barang_tautan`, `catat_gagal_tautan` |
| `pengguna` | true | Owner-only: create or deactivate staff accounts, reset passwords (replaces `tools/pengguna.mjs` and the Admin SDK) | **First** `api_server.periksa_pemilik(p_uid)` (owner role P, from the verified claims); only then `auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { pos_anggota: true } })`, then `api_server.jalankan_aksi_server('simpan_pengguna', …)`. If the last step refuses, the new Auth user is deleted again in the same call |

- **Caller check in code, not only the platform's `verify_jwt` [D].** The platform check accepts any valid project JWT, including the legacy anon-key JWT while legacy keys are on [H, auth-headers doc]. Every handler therefore calls `supabase.auth.getClaims(token)` and requires `claims.role === 'authenticated'` and `claims.app_metadata.pos_anggota === true`; the uid is `claims.sub`, never a body field. Role and store checks then happen in the routine, before any `auth.admin` call.
- Region pinned to `ap-southeast-1` with `FunctionRegion` / `x-region` [H].
- Limits: 2 s CPU, 400 s wall clock, 256 MB [H]. All three are I/O-bound.
- They call the database with supabase-js using the secret key (role `service_role`), never `SUPABASE_DB_URL` (which is `postgres`). Reason: least privilege. `service_role` can execute only the `api_server` allowlist and has no table rights.
- Logs: functions log only `{metode, kode, ms}`. They never log the request body, the PIN, the link code or the device secret (spec 7.6 rule kept).
- **Handler code is plain TypeScript with injected dependencies** (`supabase/functions/_shared/*.ts`), tested under Vitest in Node. The Deno `index.ts` is a thin entry. Reason: no Deno in the build environment, and the spec's `fungsi` tests (10.3) carry over almost unchanged.
- Sharing `packages/kontrak` with Deno: import by relative path if the pinned CLI's bundler accepts files outside `supabase/functions` [U: settled by the first `supabase functions deploy` to the practice project]. Fallback: `tools/salin-kontrak.mjs` copies `packages/kontrak/src` to `supabase/functions/_shared/kontrak/`, and a test fails if the two differ.

### 2.8 Hosting the app (new: Firebase Hosting is gone) [D]

- **Production: GitHub Pages** of the owner's repository, deployed **only** by `rilis-produksi` from the released commit (`actions/deploy-pages`). A Pages deployment replaces the whole site, so no other workflow may deploy Pages; `periksa.yml` fails if any other workflow file contains `deploy-pages`.
- Reason: no new vendor or account for the owner. It needs GitHub Pro for a private repository, which section 6 already requires [U: checked in job 2, hard stop].
- The page is public, which is fine: it is a static bundle that holds only the publishable key.
- The count-link page `/hitung#k=…` works unchanged, because the fragment is never sent to the host.
- **Practice app: a different web origin** [D], so it cannot read the production app's storage. Browsers share `localStorage`, IndexedDB and service workers per origin; supabase-js keeps the session (with a refresh token that otherwise never expires) in `localStorage` under `sb-<ref>-auth-token`. Practice code deploys automatically, so on the same origin it could read the counter PC's production session. Practice is published to **Cloudflare Pages under the developer's own account** (`<name>.pages.dev`, free), deployed by `rilis-latihan` with the developer's Cloudflare token in the `latihan` environment. No owner job.
- **One Pages site per owner account.** GitHub project sites of one account all live under `<owner>.github.io`, i.e. **one origin**. So the owner's account must have no other Pages site; job 2 checks this, and `sehat-produksi` lists the account's Pages sites (`gh api`) and fails if there is more than one. If that ever cannot be kept, production moves to its own domain (the custom-domain option) or to Cloudflare Pages.
- Fallback for production: Cloudflare Pages (free), at the cost of one more account for the owner.

---

## 3. Security

### 3.1 Grants and revokes (`db/rutin/0980_hak.sql`, re-applied on every run)

```sql
-- functions: nothing for PUBLIC, ever (global default + per-schema)
ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public, api, api_server
  REVOKE EXECUTE ON FUNCTIONS FROM anon, authenticated, service_role;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public, api, api_server FROM PUBLIC, anon, authenticated, service_role;
-- tables, views, sequences in public: nothing for the API roles
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM anon, authenticated, service_role;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated, service_role;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated, service_role;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, anon, authenticated, service_role;
REVOKE CREATE ON SCHEMA api, api_server FROM PUBLIC, anon, authenticated, service_role;
-- the API surface
GRANT USAGE ON SCHEMA api TO authenticated;
GRANT USAGE ON SCHEMA api_server TO service_role;
GRANT EXECUTE ON FUNCTION api.jalankan_aksi(text, uuid, uuid, jsonb) TO authenticated;
-- + one GRANT per api.baca_* (Appendix B allowlist) TO authenticated
-- + one GRANT per api_server.* TO service_role
```
- This follows Supabase's lock-down recipe [H facts §3]. The global default revoke is needed because the per-schema revoke cannot remove PUBLIC's EXECUTE [H].
- `USAGE` on `public` is **left as it is** (revision 1 had a `REVOKE USAGE … FROM anon, authenticated` line; it did nothing, because PUBLIC holds `USAGE` on `public`, and revoking it from PUBLIC could disturb Supabase internals). Proved on PG16: after the full script `has_schema_privilege('anon'|'authenticated'|'service_role', 'public', 'USAGE')` is true, yet no table is readable and a function created later in `api`/`api_server` is executable by none of them [H]. The protection is the per-object revokes plus the default-privilege revokes.
- Also switch off "Automatically expose new tables" (Data API settings, or `api.auto_expose_new_tables = false` in config) [H].
- **`periksa_aturan` additions** (spec 2.5). It must report `ok: false` if any of these fails:
  - any table, view or sequence in `public` is accessible to `anon`, `authenticated` or `service_role` (`has_table_privilege`, `has_sequence_privilege`);
  - any table lacks `relrowsecurity`;
  - any table has a policy (`pg_policy`): we want none;
  - any view lacks `security_invoker=true` (`pg_class.reloptions`);
  - any function in `public`, `api` or `api_server` is executable by PUBLIC or `anon`;
  - the EXECUTE grants of `authenticated` and `service_role` differ from the Appendix B allowlist;
  - any `api.*` function has a parameter named like `%uid%` or `p_jalur`;
  - any `SECURITY DEFINER` function lacks a fixed `proconfig` `search_path`;
  - `CREATE` on `public`, `api` or `api_server` is held by anyone but `postgres`;
  - `pg_default_acl` for `postgres` differs from the expected snapshot kept in `db/rutin/0990_periksa.sql` (catches a dashboard click that re-adds default grants);
  - any role outside Supabase's platform roles has `BYPASSRLS`, other than `pos_cadangan` (7.1); `pos_cadangan` must be `LOGIN NOINHERIT BYPASSRLS`, not a member of any role, with `SELECT` only (no other table privilege, no `EXECUTE`);
  - any policy exists on `realtime.messages` (2.1: Realtime unused).

### 3.2 SECURITY DEFINER and `search_path`

- Exposed wrappers (`api.*`, `api_server.*`): `SECURITY DEFINER SET search_path = ''`, with every name fully qualified (`public.jalankan_aksi_inti`, `auth.uid()`, `extensions.crypt`). This matches Supabase's recommendation [H].
- Internal functions in `public`: they keep the spec's `SET search_path = public, pg_temp`. That is a fixed path, so lint 0011 (mutable search_path) passes [M on the lint's exact test]. It is safe because only `postgres` can create objects in `public` (3.1).
- Owner: every function is created by migrations as `postgres` [H]. `postgres` is not a superuser on Supabase but bypasses RLS [H]. This is why the membership and role checks stay inside every routine, exactly as designed.
- Replaces the spec's `firebaseowner_posdb_public` / `firebasewriter_posdb_public` / `pos_peran_fungsi` roles:

| Spec role | Supabase role |
|---|---|
| `firebaseowner_posdb_public` (owner) | `postgres` |
| `firebasewriter_posdb_public` (the app's writer) | `authenticated`, with **no table rights at all** (stronger than before) |
| `firebasereader_posdb_public` | — (`anon`: nothing) |
| `pos_peran_fungsi` (route C login) | `service_role`, used only by Edge Functions, with EXECUTE on `api_server.*` only |

### 3.3 RLS on every table, deny by default; views `security_invoker`

- `ALTER TABLE … ENABLE ROW LEVEL SECURITY` on all 45 tables, with **no policies**. App roles have no grants anyway; RLS is the second wall, and it keeps advisor 0013 clean.
- Advisor 0008 (`rls_enabled_no_policy`) is INFO and expected on every table. Record it as intentional.
- **No `FORCE ROW LEVEL SECURITY`.** Routines run as `postgres`, which bypasses RLS. That is intended: the routine is the gate.
- Views (8.3, 8.4): `CREATE OR REPLACE VIEW … WITH (security_invoker = true)` in `public`.
  - They are read only by SECURITY DEFINER read functions (which run as `postgres`).
  - The option makes any accidental exposure obey the tables' deny-all RLS, and keeps advisor 0010 (security definer view) clean [H/M].
- **Why not RLS policies plus exposed views for reads [D].**
  - PostgREST would let a device compose its own filters, embeds and orders over exposed relations. That breaks P3 §3's "a device cannot invent its own query".
  - The three-class matrix (8.1) would have to be repeated as policies on many tables, where the per-row policy cost hurts report views.
  - Read functions keep one check per call and a fixed set of queries.

### 3.4 Membership and role inside the routines; claims

- `ctx.uid = auth.uid()::text`: the uuid with dashes, lower case. `pengguna.uid` holds exactly that text. `normalUuid` stays for safety.
- `_cek_pemanggil(ctx)` is unchanged. It reads `pengguna` and `keanggotaan_toko` on every call, so a deactivated user or a changed role takes effect immediately. Token claims could be up to 1 hour stale [H].
- **Custom access-token hook: not used** (it is beta [H]). `app_metadata.pos_anggota` is the only claim read, as a pre-gate (2.3). Roles and stores are never read from the token.
- Owner-only routines may later also require `auth.jwt()->>'aal' = 'aal2'` (TOTP MFA, free) [H]. This is off in Phase 1, because the owner is not technical; it is listed in 12.4.

### 3.5 Read side: `api.baca_*` functions

- One function per named query of spec 8.2, same variables, snake case. For example `SiapaSaya` → `api.siapa_saya()`, `KatalogKasir` → `api.baca_katalog_kasir(p_toko, p_batas, p_lewati)`, `NotaById` → `api.baca_nota(p_toko, p_id)`, `DaftarGalat` → `api.baca_daftar_galat(p_toko, p_dari, p_sampai)`, and so on.
- Each is `STABLE SECURITY DEFINER SET search_path = ''`. Each starts with `public._cek_baca(p_toko, '<kelas>')`, which raises `42501` with the message `BUKAN_ANGGOTA` or `PERAN_TIDAK_BOLEH`. Reads log nothing, as in the spec (a refused read gets HTTP 403 and the app shows the code).
- Lists use `RETURNS TABLE(…)` with `p_batas` capped at 500 inside. Documents and long lists use `RETURNS jsonb` (`<NotaLengkap>`, `LembarHitung`, `DaftarHarga`, reports), so `max_rows` does not truncate them silently (2.5).
- Quantities are returned as text, money as bigint (supabase-js gives a JS number; all amounts are ≤ 9e12 < 2^53) [H], UUIDs with dashes. Instants use `_iso()` text.
- `kontrak/cetak.ts notaDariBaca` maps `api.baca_nota`'s jsonb. The `simpan_nota` answer and `baca_nota` share one SQL builder (`_nota_lengkap(nota_id)`), so the first print and the reprint come from the same code [D].

### 3.6 Sign-up, accounts and PINs [D]

**Accounts.**
- Sign-up disabled (`auth.enable_signup = false`; also `auth.email.enable_signup = false`) [H], pushed by the pipeline with `supabase config push` [M], and checked by hand by the owner in job 1.
- Staff accounts are created only by the `pengguna` Edge Function, in this order: owner check (`api_server.periksa_pemilik`), then `createUser`, then `simpan_pengguna` through jalur S (2.7). The owner's own account and the second owner's are created in the first setup run by `tools/pasang-awal.mjs` (jalur T).
- No email is sent in Phase 1:
  - `email_confirm: true`;
  - passwords are set or reset by the owner through the app (the `pengguna` function);
  - custom SMTP is not needed (the built-in mailer allows about 2 emails an hour) [H];
  - staff may get placeholder addresses such as `budi@staf.<toko>.invalid`. **[U]** that Auth accepts a `.invalid` domain with `email_confirm`; fallback: any address the owner controls.
- Sessions: 1-hour access token with automatic refresh; refresh tokens do not expire by themselves [H], so production sets an **inactivity timeout of 72 h** (2.1). The counter PC signs in once and stays signed in while it is used. Deactivating a user takes effect at their next call (membership check) and the `pengguna` function also signs them out (`auth.admin.signOut`) [M].

**PINs: in an Edge Function, with the hash compare in the database. Not a database-only routine.**
- **Why not a database-only routine.** The PIN would travel in a PostgREST request body into Postgres, where it can appear in a log. Postgres logs statement parameters on errors or slow statements if logging is set so; Supabase's log settings are not ours to fix [U]. The proposal promised the PIN goes nowhere it could be logged (P3 §3).
- **Flow:**
  1. The device sends the PIN over HTTPS to `pin` (JWT verified).
  2. The function computes `h = hex(HMAC-SHA256(PEPPER_PIN, uid || ':' || PIN))` with WebCrypto.
  3. It calls `api_server.periksa_pin(p_uid_peminta, p_uid_pemilik_pin, p_h)`. That compares `extensions.crypt(p_h, pin_hash) = pin_hash` in `rahasia_pengguna` (with `pin_versi = 2`), counts failures against the **asking** user (spec 2.3.5: 5 wrong tries lock for 15 minutes), logs the attempt, and returns JSON.
  4. Only the HMAC reaches the database, and without the pepper the HMAC is worthless.
- **Hash format:** `pin_hash = extensions.crypt(h, extensions.gen_salt('bf', 10))` and a separate column `pin_versi smallint NOT NULL CHECK (pin_versi IN (2))` (2 = bcrypt over the peppered HMAC), set by `api_server.simpan_hash_pin`. Revision 1 put a `'v2$'` prefix into `pin_hash`; then `crypt(h, pin_hash)` reads the prefix as the salt and **no PIN ever matches** [H, proved on PG16: prefixed `f`, unprefixed `t`]. This replaces the spec's scrypt-in-function: bcrypt runs inside Postgres, keeping the Edge Function well inside its 2 s CPU limit.
- **Who may set whose PIN.** `pin` takes the uid for "set my PIN" only from the verified claims (`claims.sub`), together with the user's current password check done by the app before (re-sign-in). `api_server.simpan_hash_pin(p_uid_peminta, p_uid_target, p_h)` allows `p_uid_peminta = p_uid_target`, or a reset of another user's PIN **only** when `p_uid_peminta` has role P (owner) in a store of the target; every set or reset is logged. Unit test in `edge` and `db`: set a PIN, check the right HMAC (ok), a wrong one (refused, counted), a cashier trying to set another cashier's PIN (`PERAN_TIDAK_BOLEH`).
- **`PEPPER_PIN`:** an Edge Function secret, 32 random bytes. The workflow generates it as described in 6.3 (practice: when missing; production: only when the owner ticks `buat_pepper`, otherwise a missing pepper stops the run), through a masked mode-600 file, never on a command line. Nobody, the developer included, ever sees it. Secrets cannot be read back [H]. If it is lost (the project is lost or moved), every PIN is set once more, and passwords still work. Not kept in Vault: a leaked database copy must not be enough to brute-force 10^6 PINs.
- **Approval with PIN (jalur S):** after `ok` from `periksa_pin`, the function calls `api_server.jalankan_aksi_server(p_aksi, p_uid_peminta, p_uid_penyetuju, p_toko, p_kunci, p_muatan)`, which is `jalankan_aksi_inti('S', …)`. **Both** uids are stored: the asker (from the JWT of the device's session, i.e. who was operating) in `permintaan_aksi.uid` and the approver (from the PIN) in the action's approval column (`disetujui_oleh`) and in `permintaan_aksi.uid_penyetuju` (new column). Revision 1 passed the approver only, which lost who was at the device. For jalur S calls without a PIN (`pengguna`, `buat` in `tautan-hitung`) `p_uid_penyetuju` is null.
- **Lock-screen take-over by PIN.** The device is signed in as cashier X; cashier Y taps their name and enters a PIN.
  1. `pin` checks Y's PIN (kasir and kasir_senior only). Failures are counted against the **asking uid** (X, from the JWT, which the device cannot fake) as well as the target Y (spec 2.3.5) and the device key in `kunci_perangkat` (which the device can fake, so it is only an extra counter): 5 tries on any of them → 15 min.
  2. It calls `auth.admin.generateLink({ type: 'magiclink', email: Y.email })` and returns only `hashed_token`.
  3. The device calls `supabase.auth.verifyOtp({ token_hash, type: 'magiclink' })` and holds Y's session.
  4. Limits [D]: knowing Y's 6-digit PIN on any signed-in device yields Y's full session. So the app signs the take-over session out (`signOut({ scope: 'local' })`, which revokes its refresh token) when the screen is locked again or after 12 hours, whichever is first; the 72 h inactivity timeout (2.1) is the server-side backstop; each take-over is logged with X, Y and the device; the owner's user page lists Y's open sessions with "sign out everywhere".
  **[U] spike before the PIN phase (by Sun 13 Dec):** that this works without sending mail and with sign-up off. Fallback: take-over keeps X's session and files actions through `pin` as jalur S with Y's uid (slower, but correct).

### 3.7 One-time count links through the `tautan-hitung` Edge Function

The spec 7.6 design carries over. Changes:
- The code (32 bytes, base64url, 43 characters, in the `#k=` fragment) goes only to the Edge Function in a POST body.
- The database sees `kode_hash = hex(HMAC-SHA256(PEPPER_TAUTAN, code))` and `perangkat_hash` likewise. `PEPPER_TAUTAN` is a separate Edge secret generated by the pipeline.
- `verify_jwt = false` for `buka` and `kirim`. `buat` checks the caller's JWT inside the function (`getClaims`, as 2.7) and files `buat_tautan_hitung` as jalur S with the owner's uid. The routine checks role P.
- CORS: only the app origin(s), answered by the function itself [M].

| Threat | What stops it on Supabase |
|---|---|
| Guessing a code | 256-bit code; only an exact HMAC match finds a link; no listing endpoint without sign-in; `anon` holds no right on any function (advisor 0028 stays clean) |
| Load from guessing (rate limit) | **There is no built-in rate limit** [H], and every call counts as an Edge Function invocation before the function can answer [H]. [D] (1) `api_server.catat_gagal_tautan(p_ip_hash)` upserts one row per `HMAC(PEPPER_TAUTAN, client IP)` in `batas_tautan(ip_hash pk, jendela_mulai, gagal)`; after 20 failures in 10 minutes that IP gets 429 for 15 minutes. (2) The client IP is the **rightmost** `x-forwarded-for` entry added by Supabase's own proxy, not the leftmost (which the client can set); which hop that is gets verified on practice with a spoofed header and written into the handler test [U]. (3) A **global** cap: `batas_tautan` holds at most 2,000 rows, and more than 200 failures across all IPs in 10 minutes switch `buka`/`kirim` off for 15 minutes (one row `batas_tautan_global`); the owner sees "tautan dihentikan sementara" and counts on sheets. So spoofed or rotating IPs cannot make the table or the database writes grow without bound. (4) A daily `pg_cron` job deletes rows older than 1 day [M]. (5) The spend cap is off on production (2.1), so a flood costs overage (about USD 2 per million calls) instead of an org-wide restriction; practice is in its own org. Not Upstash: no third vendor |
| Replay of a sent count | Same key → stored answer, no new rows (4.2); new key after use → `TAUTAN_SUDAH_DIPAKAI` |
| Forwarding the link or a QR screenshot | Bound to the first phone (`perangkat_hash`) → `TAUTAN_PERANGKAT_LAIN`; the owner sees "dibuka di ponsel" and can withdraw it |
| Expiry, a closed or withdrawn count | `_cek_tautan` under the store lock: `TAUTAN_KEDALUWARSA` at the end of the WIB day (or earlier) / `TAUTAN_TIDAK_BERLAKU` |
| The code leaking into logs | Fragment, not query string; POST body to the function, which never logs bodies; only the HMAC reaches PostgREST and Postgres |
| A leaked database copy (including our own nightly dump in Indonesia) | Holds HMACs only; the pepper is not in the database; links expire within the day |
| Steering the count | `daftar_barang_tautan` returns names, codes and units only |
| A link used as a user | `tautan:<id>` uids are refused by `_cek_pemanggil`; H actions refuse other jalur |
| Flood of rows | 1,500 rows per link, 256 KiB payload cap, 30 links per count, one open count per store (unchanged) |

Fallback if Edge Functions disappoint in the trial: an `anon`-callable `api.tautan_*` routine that hashes with a pepper from Vault. Advisor 0028 then fires and must be marked intentional. Not preferred, because the code would then pass through PostgREST.

### 3.8 Supabase advisors

- The pipeline runs the advisors (`supabase db advisors`, or the Management API) after every practice deploy, and **fails on any ERROR** and on any WARN not in `supabase/advisor-diizinkan.json` [M on the CLI command name and output format; check against the pinned CLI 3.5.0].
- Expected intentional findings:
  - 0029 (`authenticated` can execute a SECURITY DEFINER function) on `api.jalankan_aksi` and each `api.baca_*`. These validate their inputs and check membership.
  - 0008 on every table.
- Must be absent: 0013, 0028, 0010, 0011.
- The Performance advisor's unindexed-FK finding must also be clean. SQL Connect used to create FK indexes automatically; now `0050_indeks.sql` must add one per FK (section 4, 2.4).

---

## 4. Spec changes, section by section

Apply after the other agent's extension is merged. "Delete" means remove the text; "Rewrite" means the substance is given here.

| Spec section | Change |
|---|---|
| Title, version line, Sources | Title "Phase 1 build spec: POS on Supabase (PostgreSQL 17 + PostgREST)". Version 4. Source 5 (the emulator spike) is now history only. Add `migration-design.md` (this file) and `facts.md` as sources |
| Markers | Add **[Supabase: …]** for platform facts with their confidence. [Spike: …] marks stay only where they are about PostgreSQL itself (Q6 concurrency, Q7 log survives, Q8 WIB) |
| Hard rules | (1) "The caller uid": route A/B/C wording → "`auth.uid()` inside `api.jalankan_aksi`; jalur S/H uids come only from Edge Functions through `api_server`, which only `service_role` can execute; no exposed function has a uid parameter (checked by `periksa_aturan`)". (2) "No function is executable by PUBLIC": add "nor by `anon`; `authenticated` and `service_role` only by the Appendix B allowlist". (3) PG features: "PG 16 (local) and **PG 17** (Supabase)"; CI runs both. (4) Others unchanged |
| **0 Spike status** | Rewrite as "0. Platform status". Replace the table with: the facts of section 2.5 here; RLS and grants (proof a); idempotency (proof b, c); refusal logging and rollback (proof d); identity gaps (proof). Rows about reconcile, `schemaValidation`, `@default(expr)`, Float numeric writes, route A forms, `debugDetails`, route B, `@unique` repeatable, the Admin SDK, `_executeReturningFirst`, `@check` in mutations, `@view(sql:)`, generated `LIMIT 100`: **delete** (obsolete). Keep: function privileges (now 3.1 here), the seed-row/guard interaction, `statement_timeout` vs `lock_timeout`, JSON-null casting, 30 concurrent saves, error log survival, WIB date |
| 0.1 Build table | Dates per section 10 here. "Deploy pipeline and `terapkan-sql` tested against the emulator by Fri 18 Dec" → "against the real practice project from Mon 14 Dec". "Trial on Google" → "practice project live" |
| **1.1 Tree** | Rewrite as in section 5 here |
| 1.2 `dataconnect.yaml`, 1.3 `firebase.json` | **Delete.** Replaced by 1.2 "`supabase/config.jsonc`" (exposed schemas `api`, `api_server`; `auto_expose_new_tables false`; `auth.enable_signup false`; `db.major_version 17`; functions `tautan-hitung` `verify_jwt false`; `[db.pooler]` stays disabled locally because its port 54329 collides with `pg-lokal`) |
| 1.4 `package.json` | As section 5 here |
| **1.5** | `pg-lokal.mjs`: unchanged, plus it creates the Supabase-like roles (10.2). `emu.mjs`: **delete**. `terapkan-sql.mjs`: `--cloud` → `--url` (Session pooler URL built from `SUPABASE_PROJECT_ID` + `SUPABASE_DB_PASSWORD`, `sslmode=require`); `--peran` defaults to none (connects as `postgres`); `--lingkungan` unchanged. It now applies **only** `db/rutin/` (and `db/latihan/` off production). Tables come from `supabase/migrations` (section 5, "two kinds of SQL"). Step 4 of the production order (re-apply after reconcile) is **deleted**. New production order: (1) `supabase db push --yes` (tables, once-only), (2) `terapkan-sql --lingkungan produksi` (routines, grants, `periksa_aturan`), (3) `supabase functions deploy`, (4) advisors, (5) Pages deploy, (6) smoke test. The store-hours rule stays, but its window comes from one setting (`JAM_BUKA`/`JAM_TUTUP`, repository variables set from the owner's answer) instead of the fixed 07:00–18:00; the hourly backup window (7.1) is derived from the same setting. The file-rules list: drop "never adds CHECK/UNIQUE to a managed table" and "never changes a managed FK" (they now live in migrations); keep the re-runnable rules for `db/rutin`. The file table: `0020_tabel_tangan.sql` and `skema.sql` move to `supabase/migrations`; `0030`–`0050`, `0100`–`0990` stay re-runnable under `db/rutin/`. New `0060_pandangan.sql` (views), `0310_api.sql` (the `api` wrappers and reads), `0320_api_server.sql` |
| 1.6 `kontrak` | `kirimAksi` has one path (2.3, 2.5 here). `uuid.ts` stays (PostgREST already returns dashed UUIDs). `cetak.ts`: `notaDariBaca` takes `api.baca_nota`'s jsonb. `JALUR_AKSI` values become A/S/T/H |
| **2.1 Conventions** | The type mapping becomes **SQL DDL**: uuid PK `DEFAULT gen_random_uuid()`; `text`; `integer`; `bigint` money; `numeric(14,3)`, `numeric(12,5)`, `numeric(6,2)`; `boolean`; `date`; `timestamptz`; `jsonb`. Rule 1 (`@table(name:)`): delete. Rule 2 (coded values): **CHECK constraints** `CHECK (x IN (…))`; still no PG enums [D: altering an enum value is awkward in forward-only migrations]. Rule 3 (routines supply every column): keep for times and ids (the clock rule of 4.1); defaults now work and may be added for `aktif` etc. Rules 4, 5 (plain-text actor columns, self-references): keep (no CASCADE path, fewer indexes). Rule 8: static row rules become CHECK constraints named `<tabel>_<aturan>_ck` (see the list below); `_cek_<tabel>()` keeps only the rules that compare OLD and NEW or read other rows. `_kode_dari_sqlstate`: add `23514` (check violation) and `23P01` → `ATURAN_DILANGGAR`. Rule 9: **FKs become `ON DELETE RESTRICT`** (`NO ACTION` for self-refs); the `_penjaga` delete refusal stays as the second wall |
| 2.2 | `permintaan_aksi` → `tambah` (20 + 7 = 27 append-only tables). The `bebas_tambah` row and its explanation: delete. Add the hand-written tables `rahasia_pengguna` (ubah), `kunci_perangkat` (ubah) and `batas_tautan` (ubah), each with RLS and the guard. Their count does not change "45 business tables"; `periksa_aturan` lists them separately |
| 2.3.x | Every `type … @table` block becomes `CREATE TABLE` in `supabase/migrations/…_tabel.sql`. `@unique` becomes `UNIQUE` (named exactly as `indexName`, so `periksa_aturan` and the tests keep their names). 2.3.5 `rahasia_pengguna`: now an ordinary table; `pin_hash` is plain bcrypt over the HMAC and the version is the new column `pin_versi` (3.6 here; no prefix inside the hash); who may set whose PIN per 3.6; the pepper is an Edge secret, not Secret Manager. 2.3.23 `permintaan_aksi`: jalur list A/S/T/H; new column `uid_penyetuju` (jalur S approvals, 3.6); `_cek_permintaan_aksi`'s "iff" rule becomes a CHECK. 2.3.41 `tautan_hitung`: `PEPPER_TAUTAN` is an Edge secret |
| 2.4 Indexes | Keep all. **Add one index per FK column** (SQL Connect made these automatically; the names stay `"<table>_<x>Id_idx"` → rename to snake `<table>_<x>_id_idx` [D]). Partial unique indexes are now allowed (list below) |
| 2.5 Guard | `_penjaga` and `_tanpa_truncate` unchanged. Trigger-order paragraph: drop `permintaan_aksi_a_proses`. `periksa_aturan`: drop the writer-role and `pos_peran_fungsi` checks; add the checks of 3.1 here; "after an emulator restart" sentence: delete |
| 3 | No change (`hitung_*` SQL unchanged; pgcrypto calls, if any, qualified `extensions.`) |
| **4.1** | Entries: `api.jalankan_aksi` (authenticated); `api_server.jalankan_aksi_server`, `api_server.jalankan_aksi_tautan` (service_role); `jalankan_aksi_pipa` and the per-action entries (`postgres` only); `_jalankan_aksi_pada` (latihan; `postgres` only). The `pg_has_role(session_user, 'pos_peran_fungsi')` jalur rule: delete. SECURITY DEFINER owner `postgres`. **Privileges:** replace items 1 to 5 with 3.1 here. The clock-reader list: replace "the route B trigger" with `jalankan_aksi_inti` |
| **4.2** | Envelope and `_proses_aksi`: unchanged except (a) the `jalur` list; (b) `jalankan_aksi` → `jalankan_aksi_inti(p_jalur, …)` with the claim pre-gate (2.3 here); (c) the "Concurrency" paragraph: READ COMMITTED is the expected level under PostgREST [M], confirmed by `serentak.mjs`; the REPEATABLE READ paragraph stays as the documented fallback analysis; (d) the 57014 sentence: "the device resends" stays; "The route C function … logs it" → "PostgREST returns an error; `kirimAksi` records `{status, code}` in the device's local error list". `pos.sisip_internal`: delete |
| 4.3–4.10 | No change in algorithms. 4.9: `buat_tautan_hitung` is called through jalur S by `tautan-hitung` (not `AjukanAksiServer`); `buka`/`kirim` through jalur H by `api_server.jalankan_aksi_tautan`. Every reference to `server.gql`, SQL Connect or Secret Manager → `api_server` and Edge secrets |
| 5 | No change |
| **6** | 6.1 table: "HTTP 200, no GraphQL error" → "HTTP 200"; request failure: "GraphQL error (route A/B) or HttpsError (route C)" → "HTTP error from PostgREST (`error` in supabase-js), nothing logged in the database". The `debugDetails` bullet: delete. 6.2: **rewrite** as "Interaction with PostgREST": one request = one transaction; the function returns the envelope and commits; only escaping errors roll back; the `@transaction` rules are deleted. 6.3: rule 2 "GraphQL error or HttpsError" → "any `error`"; add "supabase-js does not retry POST"; rule 5 → "on 401 after the client's own token refresh, show `Masuk ulang`". 6.4: `DaftarGalat` → `api.baca_daftar_galat` |
| **7 The three routes** | **Rewrite** as "7. The saving route and the Edge Functions": 7.1 `api.jalankan_aksi` (2.3 here); 7.2 and 7.3: **delete** (routes B and C); 7.4 → "Server functions (jalur S)": the `pin` and `pengguna` Edge Functions and the `api_server` allowlist (3.6 here); the GraphQL lint becomes the catalog lint (10 below); 7.5 route switch: **delete**; 7.6 count links: keep the link, code, fragment, stored hash and `metode` table; replace `onCall`/`defineSecret`/`req.rawRequest.ip`/in-memory throttle with 3.7 here |
| **8** | 8.1: the `@check` GraphQL snippets → `_cek_baca(p_toko, kelas)`; matrix unchanged; "All queries use the claim `@auth`" → "all read functions are granted to `authenticated` only; the claim pre-gate applies"; CEL notes: delete. 8.2: the table's left column becomes the function name; the GraphQL selections become the SQL of each function (same columns, same filters, same limits; nested selections become `jsonb_agg`). 8.3: `@view(sql:)` → `CREATE OR REPLACE VIEW … WITH (security_invoker = true)` in `db/rutin/0060_pandangan.sql`; the views may now use `@ref`-style joins, `generate_series` and window functions freely; fallbacks 1 and 2: delete; "Every field is nullable": delete. 8.4: views as 8.3; read functions per report |
| 9 Time | Unchanged. Rule 4's lint paths: `dataconnect/`, `functions/src/` → `supabase/functions/`, `web/src/`, `api` and `api_server` function bodies. Add: the database time zone stays UTC on Supabase; never `ALTER DATABASE … SET timezone` [D] |
| **10 Test plan** | 10.1: no change. 10.2: harness per section 5 here (shim, roles `postgres` NOSUPERUSER owner / `authenticated` / `service_role` / `anon`, JWT claims set per call as PostgREST does); CI on `postgres:16` **and `postgres:17`**; `acl.test.ts` rewritten for the new roles (as `authenticated`: only `api.*` allowlist; as `service_role`: only `api_server.*`; as `anon`: nothing; no table readable by any; a fresh table in `public` created by `postgres` is not readable by `anon`, which catches Supabase's default grants); new `rls.test.ts` (every table has RLS and no policy; every view `security_invoker`); `idempotensi.test.ts`: drop "direct slip insert (route B)"; `samaan.test.ts`: drop "route B slip insert" and the route C login; `keanggotaan.test.ts`: jalur A/S/T/H matrix, the claim pre-gate (no claim → `BUKAN_ANGGOTA`, zero rows written); `lint.test.ts`: drop "managed table" constraint rules. 10.3 `fungsi` → **`edge`** (Vitest, Node): the `pin`, `tautan-hitung` and `pengguna` handlers with fake `Request`s and a fake or real `rpc` client against the test database: PIN never in any DB parameter (only the 64-hex HMAC); 21 failed `buka` from one IP → 429; `kirim` twice with one key → one set of rows; logs carry no body. 10.4 `test:emu` → **`test:api`** (`tests/api`, against `supabase start`): `rute.test.ts` (rpc saves, refuses, replays; HTTP shapes), `klaim.test.ts` (sign-up refused; no claim → `BUKAN_ANGGOTA`; anon → 401), `baca.test.ts` (the 8.1 matrix over HTTP with real Auth JWTs), `katalog.test.ts` (the **catalog lint**, replacing `operasi.test.ts`: exposed schemas contain only allowlisted functions, no tables or views; no `api` function has a uid parameter; every `api_server` function is executable only by `service_role`), `cetak_ulang.test.ts`, `edge.test.ts` (`supabase functions serve`). `skema.test.ts`: delete. Runs in CI (Docker on GitHub runners [M]) and on a developer machine; **not** in this build container (image pulls blocked [H]) |
| **11 Trial kit** | Trial "on Google" → "on the practice project". `rute.mjs`: one route; latency from the shop's connection to Singapore; 60-line nota; refusal shape. `serentak.mjs`: unchanged, reads the isolation level through a `jalur T` probe. `keanggotaan.mjs`: real JWTs, sign-up refused. `app-check.mjs`: **delete** (no App Check on Supabase; sign-up off plus the claim gate take its place). `fungsi-bangun.mjs` → `edge-bangun.mjs` (Edge Function cold and warm latency). `langsung.mjs`: **delete** (Realtime not used in Phase 1; polling stays). `ubah-skema.sh`: **delete** (no reconcile). `pulihkan.mjs`: restore a production daily backup (practice, on Free, has none) to a new project once, including the `pos_cadangan` password step, and restore the nightly Indonesian dump into a fresh plain PostgreSQL 17 and into a new Supabase project (go-live check 3). `beban.mjs`: unchanged; decides Micro vs Small. New `jangkauan.mjs`: reachability of `<ref>.supabase.co` and the Pages host from each shop connection. 11.2: production can be created any time (no free-months constraint); `kosongkan-produksi.mjs`: mechanism and what survives as in 7.2 (c) here |
| **12** | 12.1 #1 → "Rules as CHECK/UNIQUE/FK where static, triggers where they compare rows; append-only by trigger; RLS deny-all". 12.1 #2: "for all three routes" → "for every jalur". 12.1 #3 → 2.4 here. 12.2: every decision mentioning SQL Connect, routes, the reconcile, `@unique`, the writer role or route C is re-examined (most are deleted). 12.3: #1, #2, #3, #5, #6, #9, #10, #11, #17, #20 **closed** (obsolete); #4, #7, #8, #12, #13, #14 rewritten for Supabase; new items from section 10.2 here |
| App. A | Add `SIBUK` (already there), and add `TERLALU_SERING` (429 from `tautan-hitung` and `pin`) and `TAUTAN_DIHENTIKAN` (global link stop, 3.7). Mark `SIBUK` "not final" (2.5). Remove route-only codes if any. `pesan_kode()` ≡ `PESAN_KODE` unchanged |
| App. B | Becomes the **allowlist**: schema, signature, `SECURITY DEFINER` yes or no, grantee (`authenticated` / `service_role` / `postgres` only). `periksa_aturan` and `katalog.test.ts` both read it |
| Review log | Add "Version 4: platform move" with a pointer to this file |

**Trigger workarounds that can return to plain constraints** (spec 12.1 #1, 2.1 rule 8):

| Workaround (SQL Connect) | On Supabase | Recommendation for Phase 1 |
|---|---|---|
| `_cek_<tabel>` static row rules (coded values, ranges `0 ≤ x ≤ 9e12`, NOT NULL combinations, "iff" rules such as `kunci_tetap = kunci iff hasil = 'ok'`, `nama_penghitung` length, `salah_berturut >= 0`) | `CHECK` constraints | **Convert now.** Cheaper, declarative, and visible to `pg_dump`. The `_cek_` trigger keeps only OLD-vs-NEW rules (`penghitung_nota` +1, set-once columns of `tautan_hitung`, `sesi_kas` closing once) and cross-row rules |
| All uniqueness only through `@unique` | `UNIQUE` constraints and indexes | Convert (names unchanged) |
| Nullable "single-use" `@unique` columns instead of partial unique indexes: `kunci_tetap`, `toko_terbuka`, `kunci_putusan`, `kunci_pakai` | Partial unique indexes, e.g. `UNIQUE (kunci) WHERE hasil = 'ok'`, `UNIQUE (toko_id) WHERE ditutup_pada IS NULL` | **Optional; keep the columns in Phase 1** [D]. They are pure helpers; converting them changes routine code that the other agent is writing now. Revisit after go-live |
| `mengganti_nota_id`, `nota_akhir`, `membalik_mutasi_id` with `@unique` | Same, plus they could be real self-FKs | Keep them as data columns with `UNIQUE`; add self-FKs `ON DELETE NO ACTION` [D] (cheap integrity) |
| FKs forced to `ON DELETE CASCADE`, with the delete guard as the only stop | `ON DELETE RESTRICT` | **Convert now.** The guard stays |
| No SQL DEFAULTs from `@default(expr:)` | Defaults work | Allowed for flags and counters; ids and times still supplied by routines (clock rule) |
| jsonb `ctx` instead of a composite type (reconcile unknown) | Composite types work | **Keep jsonb** (no reason to churn) |
| No PG enums | Enums work | Keep text + CHECK (see 2.1) |
| `periksa_aturan` re-run after every deploy to catch reconcile drops | Nothing drops | Keep `periksa_aturan` as the release gate (it now checks security, 3.1) |
| `db/skema/skema.sql` generated from the emulator | Tables are hand-written | Delete `db:skema`; `pg_dump --schema-only` of the local DB is kept only as a diff aid |

---

## 5. Scaffold changes

### 5.1 Delete

| Path | Reason |
|---|---|
| `dataconnect/` (whole tree) | No SQL Connect |
| `firebase.json`, `.firebaserc` | No Firebase |
| `tools/emu.mjs` | No emulator |
| `tests/emu/` | Replaced by `tests/api/` |
| `functions/` workspace (`firebase-functions`, `firebase-admin`, `@google-cloud/cloud-sql-connector`) | Replaced by `supabase/functions/`. Its tests move to `supabase/functions/_shared/test/` |
| `db/skema/skema.sql` | Tables are now in `supabase/migrations` |
| Root devDependencies `firebase`, `firebase-admin`, `firebase-tools`, `@google-cloud/cloud-sql-connector`, `graphql` | — |
| `.gitignore` Firebase block (`.firebase/`, `.dataconnect/`, `firebase-debug*.log`, `dataconnect-debug.log`, `ui-debug.log`, `emulator-data/`, `web/src/dataconnect-generated/`) | Replace with `supabase/.temp/`, `supabase/.branches/`, `.env*` (kept) |
| `docs/job2-guide-github-google.md` | Obsolete. Keep it in git history and replace it with `docs/job1-2-panduan-supabase-github.md` (section 9) |

### 5.2 Add

```
supabase/
  config.jsonc                 written by `npx supabase init` (CLI 3.5.0 writes JSONC, not config.toml [H, proof])
  migrations/
    20261207000000_skema_dasar.sql   schemas api, api_server; extensions; 0980-style default-privilege revokes
    20261207000100_tabel.sql         all 45 tables + rahasia_pengguna, kunci_perangkat, batas_tautan; CHECK/UNIQUE/FK; RLS on
    20261207000200_indeks.sql        2.4 + one per FK
    …                                later table changes: one new timestamped file each, forward-only
  functions/
    _shared/                   handlers (plain TS), kontrak copy if needed (2.7), test/
    pin/index.ts
    tautan-hitung/index.ts
    pengguna/index.ts
  advisor-diizinkan.json       intentional advisor findings (3.8)
db/
  rutin/                       re-runnable: 0010_dasar … 0060_pandangan, 0100_hitung, 0200_bantuan, 0300_amplop,
                               0310_api, 0320_api_server, 0400–0470 aksi, 0900_isi_awal, 0980_hak, 0990_periksa
  latihan/9000_waktu_uji.sql   unchanged
  uji/00_shim_supabase.sql     test-only auth shim (from proof/sql/00_supabase_shim.sql); NEVER applied to a Supabase project
  tests/                       as spec 10.2, harness updated
tests/api/                     10.4 replacement, against `supabase start`
tools/
  pg-lokal.mjs                 + `initdb -U supabase_admin`, then a NOSUPERUSER `postgres` role that owns everything, as on Supabase [D]
  terapkan-sql.mjs             --url / --lingkungan (1.5 above)
  pasang-awal.mjs              first owner accounts (Auth admin API) + pasang_awal (jalur T)
  cadangan/                    the job-9 package for the counter PC or a VPS: nightly pg_dump 17 + hourly incremental COPY, row-count check,
                               age encryption, upload, weekly restore test, SCRAM verifier for pos_cadangan, restore drill
  salin-kontrak.mjs            only if needed (2.7)
.github/workflows/periksa.yml, rilis-latihan.yml, rilis-produksi.yml, sehat-produksi.yml (section 6)
```

**Two kinds of SQL [D].**
- *Tables* (and anything else that holds data) go in `supabase/migrations`. These are once-only, timestamped and forward-only, applied by `supabase db push` and tracked in `supabase_migrations.schema_migrations` [H].
- *Routines, triggers, views, grants and `periksa_aturan`* stay as the spec's re-runnable files in `db/rutin/`, applied by `terapkan-sql` in one transaction with the advisory lock, and gated by `periksa_aturan`.
- Reason: routines change daily in December. One readable file per area with `CREATE OR REPLACE` gives clean diffs and review, whereas Supabase migrations would need a full copy of each changed function in a new file. Both steps run in the same workflow, in that order.
- Local `supabase db reset` does not know `db/rutin`. The script `npm run db:lokal` runs migrations then `terapkan-sql`.

### 5.3 Package versions to pin (npm registry, 6 Dec 2026) [H]

| Package | Pin | Where | Note |
|---|---|---|---|
| `supabase` (CLI) | **3.5.0** exact | root devDependency | `latest`; `v2.stable` is 2.122.1. v3: DB commands are local unless `--remote`; CI needs `--yes` [H] |
| `@supabase/supabase-js` | **2.120.0** exact | `web`, `packages/kontrak` (types only), `tests/api`, `tools`, Edge Functions (`npm:@supabase/supabase-js@2.120.0`) | `latest` 30 Nov 2026. Not `3.0.0-next` |
| `pg` / `@types/pg` | 8.23.1 / 8.23.1 | tools, db tests | unchanged |
| `zod` | 4.6.7 | kontrak, Edge Functions | unchanged |
| `typescript`, `vitest`, `tsx`, `@types/node` | unchanged (6.0.3, 5.1.2, 4.23.15, 24.19.4) | | |
| GitHub Action `supabase/setup-cli` | `v3.2.0` tag pinned **by commit SHA**, with `version: 3.5.0` | workflows | otherwise it installs the latest CLI [H] |
| PostgreSQL client for dumps | 17.x | job-9 machine, CI | the PG16 `pg_dump` refuses a 17 server [H] |

Not used: `postgres` (postgres.js 4.2.0), because Edge Functions use supabase-js `rpc`; `@supabase/ssr` (no server rendering).

### 5.4 Root `package.json` scripts

```json
"scripts": {
  "test": "npm run test:hitung && npm run test:db && npm run test:edge",
  "test:hitung": "vitest run --project hitung",
  "test:db": "node tools/pg-lokal.mjs pastikan && vitest run --project db",
  "test:edge": "vitest run --project edge",
  "test:api": "supabase start && npm run db:lokal -- --url $SB_LOKAL_DB && vitest run --project api; supabase stop",
  "db:lokal": "node tools/terapkan-sql.mjs",
  "db:terapkan": "node tools/terapkan-sql.mjs",
  "pg:mulai": "node tools/pg-lokal.mjs mulai",
  "pg:henti": "node tools/pg-lokal.mjs henti",
  "periksa": "node tools/periksa.mjs",
  "tipe": "tsc -p tsconfig.json --noEmit",
  "lint": "tsc -p tsconfig.json --noEmit"
}
```
- Workspaces: `packages/*` (and `web` later). `functions` is removed.
- `vitest.config.ts` projects: hitung, db, edge, api.
- The `.nvmrc` mismatch: the spec says 24, the file says 22. Settle on Node 22 (the build machine) for tools and CI; Edge Functions run Deno and have no Node version [D].

---

## 6. Deploy pipeline (GitHub Actions)

### 6.1 Branches and workflows [D]

**Branches.** The developer works on **`kerja`** and pushes there many times a day; every push to `kerja` deploys the practice copy without the owner. **`main`** takes changes only by pull request from `kerja`, approved by the owner through CODEOWNERS (6.2); one approved merge per production release, then the owner's "Run workflow" click. So the owner reviews once per release, not every change.

| Workflow | Trigger | Environment | Does |
|---|---|---|---|
| `periksa.yml` | every push and pull request | none (no secrets) | hitung; db tests on `postgres:16` and `postgres:17` services with the shim; edge tests; `tests/api` with `supabase start` (Docker on the runner) [M]; plpgsql_check lint (`supabase db lint` on the local stack) [M]; catalog lint; a workflow lint (only `rilis-produksi.yml` may contain `deploy-pages` or reference `environment: produksi`; no `pull_request_target`; no `workflow_run`) |
| `rilis-latihan.yml` | **`on: push: branches: [kerja]`** (and `workflow_dispatch` on `kerja`). Its deploy job `needs:` the check jobs, which run in the **same** workflow (it calls `periksa.yml` as a reusable workflow). No `workflow_run` trigger: that runs in the default-branch context with secrets even when the triggering run came from a pull request or a fork | `latihan` (deployment branches: `kerja` only) | `supabase link --project-ref $SUPABASE_PROJECT_ID`; `supabase db push --yes --remote`; `terapkan-sql --lingkungan latihan` over the Session pooler; `supabase config push` [M]; peppers (6.3, generated if missing: practice only); `supabase functions deploy --project-ref …`; advisors gate (3.8); practice web build published to the practice origin (Cloudflare Pages, 2.8); smoke test (`rute.mjs --cepat`). Sets a commit status `rilis-latihan` = success on the SHA. **Automatic** |
| `rilis-produksi.yml` | **`workflow_dispatch` only** | `produksi` (deployment branches: `main` only) | Step 0 guards: `github.ref == 'refs/heads/main'`; `github.actor == vars.PEMILIK_GITHUB && github.triggering_actor == vars.PEMILIK_GITHUB`; the tree of `HEAD` (`git rev-parse HEAD^{tree}`) equals the tree of a `kerja` commit with a successful `rilis-latihan` (so a merge commit counts as tested only if it changes nothing); refuse during opening hours (`vars.JAM_BUKA`–`vars.JAM_TUTUP` WIB) unless the input `darurat` is ticked. Then the same steps against production (peppers only as in 6.3); the **only** Pages deploy, built from this SHA; smoke test with read-only checks; tag `rilis-YYYYMMDD-HHMM` |
| `sehat-produksi.yml` | `workflow_dispatch`, owner only; also scheduled daily (read-only) | `produksi` | Read-only health check (P3 §8): `periksa_aturan('produksi')`, advisors, counts of today's refusals by code, **last backup time** (from the job-9 machine's heartbeat row, 7.1), **egress and disk used this cycle** (Management API usage, if the scoped token allows it [U]), the number of Pages sites on the owner's account (2.8). Writes a short JSON artifact with no customer data. A failure e-mails the repository's watchers (GitHub's own notification) |

### 6.2 Making production "only the owner's click" [D]

On Google the guarantee came from the cloud side: Google's OIDC condition accepted only a `workflow_dispatch` by the owner's GitHub id (job-2 guide). On Supabase the deploy uses **stored secrets**. So the guarantee must come from GitHub, which means anyone who can make a workflow read the production secrets can deploy. Layers:

1. **The production secrets are environment secrets of `produksi`, never repository secrets.**
2. **Deployment-branch rule on `produksi`: `main` only.** A workflow pushed on another branch cannot open the environment. `latihan` allows `kerja` only.
3. **`main` is protected:** no direct pushes, no force pushes, include administrators; a pull request is required with **"Require review from Code Owners"**, **"Dismiss stale pull request approvals when new commits are pushed"** and **"Require approval of the most recent reviewable push"** on; required status checks `periksa` and `rilis-latihan`, branch up to date. `.github/CODEOWNERS` contains `* @<owner-login>` (at least `.github/`, `supabase/`, `db/`), so only the owner's approval counts; without CODEOWNERS any collaborator with write access could approve. The developer therefore cannot add commits (including workflow changes) after the owner's approval and still merge.
4. **Actor check** in step 0 (above). A rerun by someone else fails, because `triggering_actor` is checked too.
5. **Required reviewer = the owner on `produksi`**, if the plan offers it for a private repository (the job-2 guide found it Enterprise-only). "Prevent self-review" stays **off**, because the owner both starts and approves.
6. **Tokens.** Production: the owner's personal access token, **scoped** to `pos-produksi` with only the permissions the steps need, expiring in 1 year (calendar reminder). Scoped tokens are in **public alpha, rolling out gradually** [H, published docs]; a scoped token starts with `sbp_fc`. **[U] checked first in job 1:** if the owner's account cannot scope tokens, the only token is a full-access ("legacy") one that reaches every organization the owner belongs to; it is then still acceptable **only** in `produksi`, behind layers 1–5, and the scoped token replaces it as soon as available. Practice: the **developer's own** token. The developer is a member only of the practice organization (2.1), so even a full-access developer token cannot reach production.
   - Permissions for the production token (job 1 step 7 lists them with a screenshot check): for `link`: Project settings, API keys, API key secrets (Read only) [H]; for `db push`, `config push`, `functions deploy`, `secrets list/set` and advisors: the Database, Auth config, Edge Functions and Secrets permissions with Read and write, and Advisors Read [M: names checked against the "Permission scopes" table when the token is made; a missing permission fails the first practice-style dry run, not production].
7. **Real customer data stays out of practice** unless practice gets production-grade protection: practice holds the identity-stripped customer copy only (7.4), and test users.

**[U] GitHub plan.** Environments with secrets and branch rules, branch protection and Pages on a **private** repository need a paid plan; the claims and the USD 4/month price rest on earlier notes (docs.github.com is blocked here). The repository is on the owner's personal account, so **GitHub Pro** is the plan.
- **Job 2 step 1 is a hard stop:** after upgrading, the owner checks (screenshot) that Settings shows Environments with "Deployment branches", branch protection with "Require review from Code Owners", and Pages with source "GitHub Actions" — **before any secret is pasted**.
- Without them, the production secrets would be readable by any workflow a writer pushes, which is not acceptable. Fallback (not proposed): the owner keeps the production DB password and token out of GitHub and releases through Supabase's GitHub integration on merges to `main` ("only after the owner merges").

### 6.3 Secrets (names only; they are never sent to the developer, except the developer's own practice tokens)

| Where | Name | Value comes from |
|---|---|---|
| GitHub environment `latihan` | `SUPABASE_ACCESS_TOKEN` | the **developer's** token (scoped to `pos-latihan` if possible) |
| | `SUPABASE_DB_PASSWORD` | the practice project's database password |
| | `SUPABASE_PROJECT_ID`, `SUPABASE_PUBLISHABLE_KEY` | practice project ref and `sb_publishable_…` (not secret) |
| | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | the developer's Cloudflare Pages token (Pages edit only) |
| GitHub environment `produksi` | `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`, `SUPABASE_PUBLISHABLE_KEY` for `pos-produksi` | the **owner** pastes them (job 2) |
| GitHub variables (repository) | `PEMILIK_GITHUB`, `SUPABASE_REF_LATIHAN`, `SUPABASE_REF_PRODUKSI`, `JAM_BUKA`, `JAM_TUTUP` | not secret |
| Supabase Edge secrets (per project) | `PEPPER_PIN`, `PEPPER_TAUTAN` | **generated by the workflow**; nobody types or sees them |
| Job-9 machine in Indonesia | the backup login's password (generated on that machine, 7.1), the storage key, the encryption public key | that machine only |

**Pepper generation [D].**
- The value is written by `openssl rand -base64 32` into a mode-600 temp file as `NAME=value`, masked with `::add-mask::` before anything else runs, set with `supabase secrets set --env-file <file> --project-ref …`, and the file is deleted (`trap`) even on failure. It never appears on a command line, so a CLI error or `--debug` cannot print it.
- **Practice:** generated when `supabase secrets list` (parsed as JSON with `-o json`) does not contain the name.
- **Production: fail closed.** If a pepper is missing, the run **stops** with "pepper belum ada". It is generated only when the owner ticks the workflow input `buat_pepper` (first release, or after a restore into a new project, 7.1). An existing pepper is never overwritten by the workflow: overwriting it would silently invalidate every PIN and every open count link.

Not needed: the `sb_secret_…` key. Edge Functions receive it automatically [H].

---

## 7. Backups and data location

### 7.1 Layers

| Layer | What | RPO / kept | Where | Status |
|---|---|---|---|---|
| Supabase daily backups (Pro) | Physical, automatic | 24 h; 7 days; restore only, **not downloadable**; deleted with the project; **custom-role passwords are not kept** [H] | Supabase's storage; **region not stated in the docs** [U, Low] | Automatic on the production project. Practice (Free) has none |
| PITR | Optional add-on, USD ~100/month, needs Small compute | 2 min; 7 days | as above | **Off** (2.1) |
| **Own copy: nightly full + hourly incremental during opening hours** (job 9) | **Nightly** (at closing time + 30 min, or at the machine's next start if missed): `pg_dump` 17 custom format of `public` + `auth.users` (roles excluded). **Hourly** (from `JAM_BUKA` to `JAM_TUTUP`): a `COPY … TO STDOUT` of the rows of the append-only tables created since the last nightly (by their creation time), plus the small mutable tables in full. Each file encrypted with `age` to a public key whose private half is on paper with the owner | ≤ 1 h during opening hours; 30 daily, 12 monthly, yearly (P3 §4 rule kept); hourly ones kept 48 h | **A machine in Indonesia: the counter PC by default** (a packaged installer and a scheduled task, written by me), **or an Indonesian VPS** as an option; copies sent on to an Indonesian storage service | Job 9 |
| Weekly restore test | Every Sunday night on the job-9 machine: the latest nightly + today's hourly files are restored into a local PostgreSQL 17, then `periksa_aturan` runs and row counts of key tables are compared with the counts recorded at dump time. A failure shows on the machine's status line and in `sehat-produksi` (the machine writes a heartbeat row, see below) | — | job-9 machine | Replaces P3 §4's "automatic weekly test" |
| Monthly archive per store | Phase 3 (unchanged) | — | each store's disk + a second disk | P3 §4 |

- The copy connects through the Session pooler `postgres.<ref>@aws-0-ap-southeast-1.pooler.supabase.com:5432` (IPv4, free) [H], so data goes Singapore → Indonesia directly and never through GitHub's machines abroad (P3 §4 principle kept).
- **Backup login [D].** Every table has RLS on and no policy (3.3), so a SELECT-only login **cannot** dump: `pg_dump` exits 1 with "query would be affected by row-level security policy", and with `--enable-row-security` it exits 0 with **empty** tables [H, proved on PG16]. Adding a policy would break the "no policies" rule, and dumping as `postgres` puts the strongest password on the machine. So:
  - `pos_cadangan` is created by a migration as `LOGIN NOINHERIT BYPASSRLS` with no password, `SELECT` on all `public` tables and on `auth.users`, nothing else. **[U] checked on the first production-like push to practice:** that Supabase's `postgres` may give `BYPASSRLS` (on PG16, a non-superuser can only if it has `BYPASSRLS` itself, which Supabase's `postgres` has [H facts §3]) and may grant SELECT on `auth.users`. Fallback for `auth.users` only: the nightly dump leaves it out and a jalur-T export of uid, e-mail and metadata (no password hashes) is made instead; users then set a new password after a full restore.
  - `periksa_aturan` allows exactly this one `BYPASSRLS` login outside Supabase's platform roles (3.1).
  - The dump script **refuses** `--enable-row-security` and, after every run, compares the row counts of `nota`, `baris_nota`, `mutasi_stok` and `mutasi_uang` in the file with a `count(*)` on the live database taken in the same snapshot (`pg_dump --snapshot` / one transaction); any difference fails loudly.
  - **Password without plain text on Supabase:** the job-9 setup generates the password on the machine, stores it there (Windows Credential Manager or a mode-600 file), computes its **SCRAM-SHA-256 verifier** and prints one line, `ALTER ROLE pos_cadangan PASSWORD 'SCRAM-SHA-256$4096:…'`. The owner pastes that line into the Supabase SQL editor. The plain password never leaves the machine and never appears in the editor history or logs.
  - **After any restore of a Supabase daily backup**, this password must be set again (Supabase does not keep custom-role passwords [H]): the restore drill and the restore checklist include "re-run the job-9 password step".
- **"Last backup" check.** The backup login has SELECT only, so the machine cannot write a heartbeat into the database. `sehat-produksi` instead reads the newest file's time from the Indonesian storage service's listing (a list-only key in the `produksi` environment; file names carry no customer data) [D]; older than 2 hours during opening hours, or 26 hours otherwise, fails the check.
- **Restore paths (go-live check 3):** into a new Supabase project (`psql` restore, then `supabase db push` and `terapkan-sql`, then the peppers with `buat_pepper` ticked: PINs are set again, passwords survive), or into plain PostgreSQL 17 anywhere for reading the books. Vault secrets would not decrypt in a new project [H, Vault docs], one more reason the peppers are not in Vault.
- **Egress.** `pg_dump` receives table data uncompressed (the custom format compresses only on the receiving machine), so egress per run ≈ raw table size. Revision 1's "14 full dumps a day stay far inside 250 GB" was wrong: 14 × 31 = 434 runs a month leaves only about 576 MB per run before any app traffic. With hourly **incremental** copies only the nightly run moves the whole database: 31 × size (a 1 GB database = 31 GB a month) plus small hourly files. This also keeps the shop's own internet line free when the counter PC is the backup machine. `sehat-produksi` shows egress used this cycle; the monthly owner check looks at it too. Disk: production grows automatically; with the cap off, growth beyond 8 GB is billed (USD 0.125/GB), not stopped [H].

### 7.2 What changes versus P3 §4 and §8 (revision-3 commitments, one by one)

- "Daily backup and 7-day rewind in Jakarta" becomes "daily backup in Supabase (region to be read in the data-residency FAQ) plus an hourly/nightly copy in Indonesia". The 7-day rewind is **dropped** (the hourly copy replaces it, RPO ≤ 1 h instead of minutes); the owner is told this together with the cost (section 8).
- **The main copy of customers' personal data moves from Jakarta to Singapore.** That is why the consultant question below exists.

| Revision-3 item | On Supabase | Status |
|---|---|---|
| (a) Automatic weekly restore test of the outside copy, checking routines and rules | Weekly restore test on the job-9 machine into local PostgreSQL 17 + `periksa_aturan` + row counts (7.1) | Kept, moved |
| (b1) Maintenance restarts fixed to early Sunday WIB | **[U]** No per-project maintenance-window setting was found in Supabase's docs; platform maintenance is announced by e-mail and on the status page. Checked in job 1 (project settings) and recorded. Our own restarts (compute resize, PITR) happen outside opening hours by the owner's click | Changed: probably cannot be fixed |
| (b2) Deletion protection | Only **Owner** and **Administrator** members can delete a project [H, access-control doc]. Production org: the two Owners only, both with 2FA; nobody is Administrator; the developer is not a member. No separate switch exists [M] | Replaced |
| (b3) Disk grows by itself | Pro disks grow automatically at 90 % (by 50 %, at most 4 times in 24 h; read-only at 95 % if that quota is used up) [H]; with the spend cap off the extra GB are billed (USD 0.125/GB-month), not stopped | Kept |
| (b4) Budget alert by e-mail | Supabase has **no** budget alerts [H]. Replaced by: the monthly owner check of the usage page (5 minutes, both owners), the invoice e-mail to both owners, and the egress line in `sehat-produksi` | Replaced, weaker |
| (b5) E-mail alerts when the database is down or a backup fails | Down: an outside uptime ping (a free uptime service calling `https://<ref>.supabase.co/rest/v1/` and the app URL every 5 minutes) that e-mails or messages the owner's phone [D; the service is chosen in the job-9 guide, no shop name in it]. Backup: the "last backup" check in `sehat-produksi` (daily schedule) and the job-9 machine's status line | Replaced |
| (c) Dress rehearsal on production Mon 28 – Wed 30 Dec, then production emptied and reloaded; the owner told whether PINs survive | `kosongkan-produksi` (spec 11.2) runs **inside the pipeline as jalur T** over the Session pooler as `postgres`, behind the owner's click on `rilis-produksi` with input `kosongkan` and a typed confirmation, **after a fresh nightly-style dump**. It uses the spec's own emptying routine (the guard's emptying exception, allowed only until the first 2027 nota), not `supabase db reset` (which would also drop `auth.users`). It does **not** touch `auth.users`, `rahasia_pengguna` or the Edge peppers. So **accounts, passwords and PINs survive**; the owner is told this beforehand | Kept, mechanism named |
| (d) First week: "Google's alert e-mails go to you" | The uptime ping and the daily `sehat-produksi` failure e-mails go to the owner; Supabase's own platform e-mails go to both owners | Replaced |

### 7.3 The Singapore question for the consultant

**For the form (Indonesian):**

> **Pertanyaan tambahan (Desember 2026): lokasi server database**
>
> *Pertanyaan ini menggantikan bagian database pada pertanyaan 25; database tidak lagi di Google Jakarta.*
>
> Aplikasi kasir kedua toko akan memakai layanan database **Supabase**. Server utamanya berada di **Singapura** (Amazon Web Services, ap-southeast-1), karena Supabase belum mempunyai server di Indonesia. Supabase adalah perusahaan Amerika Serikat; cadangan harian, log dan sub-pemroses dapat berada di luar Singapura (lokasinya belum kami pastikan). Di database tersebut disimpan: (a) seluruh data penjualan, pembelian, stok, kas dan piutang/utang CV dan toko kedua; (b) data pelanggan: nama, alamat, nomor telepon, serta **NIK dan/atau NPWP** (untuk faktur pajak dan bukti potong PPh 21 komisi); (c) nama dan e-mail staf. Setiap jam selama toko buka dibuat salinan perubahan dan setiap malam **salinan lengkap yang disimpan di Indonesia**, dan mulai Februari 2027 arsip pembukuan bulanan disimpan di masing-masing toko.
>
> 1. Menurut PP 71/2019 dan UU 27/2022 tentang Pelindungan Data Pribadi beserta PP 33/2026 (berlaku 16 Januari 2027), **bolehkah data pelanggan termasuk NIK/NPWP disimpan di server di Singapura?** Jika boleh, syarat apa yang harus dipenuhi (misalnya persetujuan pelanggan, pemberitahuan, perjanjian pemrosesan data dengan Supabase, pencatatan transfer ke luar negeri)?
> 2. Apakah pembukuan yang diselenggarakan dengan server di Singapura, ditambah salinan harian dan arsip bulanan di Indonesia, **memenuhi Pasal 28 ayat (4) dan (11) UU KUP serta PMK 81/2024**?
> 3. Supabase menagih dalam **USD dengan kartu kredit**, dari entitas pembayaran di Singapura. Apakah ada **PPN PMSE** yang dipungut, atau apakah PPN atas pemanfaatan jasa dari luar negeri harus disetor sendiri? **Atas nama siapa** sebaiknya tagihan dibuat (pribadi pemilik atau CV, mengingat NPWP CV belum terbit)?
>
> 4. Sambil menunggu jawaban, bolehkah data pelanggan **tanpa NIK/NPWP** (nama, alamat, telepon) dimuat ke database di Singapura untuk latihan dan uji coba?
>
> Jawaban: ☐ Boleh ☐ Boleh dengan syarat: …………… ☐ Tidak boleh ☐ Di luar keahlian kami, mohon tanyakan ke konsultan hukum. Mohon dijawab **paling lambat Senin, 14 Desember 2026**.

**Short WhatsApp version:**

> Pak/Bu, satu pertanyaan tambahan soal aplikasi kasir, **menggantikan bagian database di pertanyaan 25** (database tidak jadi di Google Jakarta): database-nya akan di Supabase (perusahaan AS), servernya di **Singapura** (belum ada server di Indonesia); cadangan harian, log dan sub-pemrosesnya mungkin di luar Singapura. Isinya data penjualan & pembukuan kedua toko, plus data pelanggan termasuk **NIK/NPWP**. Salinan tiap jam dan tiap malam disimpan di Indonesia. (1) Bolehkah data pelanggan dengan NIK/NPWP disimpan di sana menurut PP 71/2019 dan UU PDP/PP 33/2026 (berlaku 16 Jan 2027)? Kalau boleh, apa syaratnya? (2) Apakah ini tetap memenuhi Pasal 28 ayat (4) dan (11) UU KUP serta PMK 81/2024? (3) Tagihan Supabase dalam USD dari Singapura: ada PPN PMSE atau harus setor sendiri, dan sebaiknya atas nama pribadi atau CV? (4) Sambil menunggu, bolehkah data pelanggan tanpa NIK/NPWP dimuat untuk latihan? Kalau soal data pribadi di luar keahlian Bapak/Ibu, mohon kabari agar kami tanyakan ke konsultan hukum. Mohon jawaban paling lambat Senin, 14 Desember 2026. Terima kasih.

### 7.4 Fallbacks if the answer is "no" or "only with conditions we cannot meet"

| Option | What | Cost and effort | When it fits |
|---|---|---|---|
| A. **Conditions met** (consent line, DPA, register) | Add a consent sentence to the customer form; accept Supabase's DPA (owner, dashboard [U where]); keep a processing record | small | "Boleh dengan syarat" |
| B. **Keep NIK/NPWP out of Supabase** | Supabase stores only `identitas_akhir` (last 4 digits), `identitas_lengkap` (bool) and an HMAC of the number for matching. The full numbers live in a small database on the **Indonesian** job-9 machine (the counter PC by default), keyed by `pelanggan_id`, entered there by a small local screen; the **HMAC key is generated on that machine** and its copy kept on the owner's paper sheet with the `age` key (it never goes to Supabase or GitHub). **Phase 1 touchpoints:** (1) `simpan_nota` step 6 checks `identitas_lengkap = true` instead of `nomor_identitas ~ '^[0-9]{16}$'` for `FAKTUR_IDENTITAS_KURANG` (spec 5); (2) the buyer snapshot `pembeli_nomor_identitas` holds only the last 4 digits, and the Faktur pajak nota prints them (or the counter PC fills in the full number when it prints), in a printed form the consultant agrees to; (3) the customer import splits the identity numbers off into the local database. Faktur and PPh 21 exports (Phase 3) run on that machine and join the number in. The machine becomes a live part of production for faktur work | About **3–5 days**, of which about 2 in Phase 1 (check, snapshot, print, import split). If needed before 3 Jan, **Pembelian slips first** (head of the cut list), never selling | "Tidak boleh" for personal identity data but the books may be abroad. **Preferred fallback** [D] |
| C. Encrypt NIK/NPWP columns | Encrypt in the database with a key outside Supabase | Does not change *where* the data is stored; regulators may still count encrypted personal data as stored abroad | Only if the consultant says encryption suffices |
| D. **Move the database to Indonesia** | Self-hosted Supabase (open source) or plain PostgreSQL 17 + PostgREST on an Indonesian cloud or VPS. The design is portable (PostgreSQL + PostgREST + JWT); Auth and Edge Functions would need self-hosting | Large: operations burden for an 8-year life with a non-technical owner; weeks. **It cannot be finished by Sun 3 Jan.** The owner then chooses: go live on Supabase with the Indonesian copies while D is built (if the consultant accepts that as a transition), or sell on paper notas until D is ready | "Tidak boleh" for the books themselves (UU KUP reading) |

**Customers in the practice copy before the answer [D]:** load the identity-stripped customer copy now (the spec's import already downgrades customers sent without identity numbers, spec 11 import rules), so the side-by-side run has its tempo customers; load the full copy only after a "boleh" (and then only into production, 6.2 layer 7).

Timing: if the answer arrives after go-live, B can still be applied. Deleting the full numbers from Supabase is a migration plus a re-import, and Supabase's daily backups age out in 7 days. The region itself cannot change, so D means a new project.

---

## 8. Cost

Rate Rp 18,100/USD. PPN 11% shown "if applicable" [U: consultant Q3]. If the bill is in the CV's name and its PPN is creditable input tax, the CV's net cost is the "before PPN" column. Prices from Supabase's pricing files, 6 Dec 2026 [H], except GitHub Pro [M] and the VPS (earlier notes, `dbcompare/non_postgres_and_selfhost.txt`) [M].

**Monthly**

| Scenario | USD/month | Rp before PPN | Rp with 11% PPN |
|---|---|---|---|
| **A. Recommended:** Pro org with production Micro (covered by the USD 10 credit), PITR off; practice on a separate **Free** org | 25 + 10 − 10 = **25** | 452,500 | **502,275** |
| A0. Revision 1's layout: practice Micro in the same Pro org (not recommended, 2.1) | 35 | 633,500 | 703,185 |
| C. A + PITR 7 days (needs production on Small) | 25 + 15 + 100 − 10 = 130 | 2,353,000 | 2,611,830 |
| D. A with production on Small (if the load test asks) | 30 | 543,000 | 602,730 |
| E. A with production on Medium | 75 | 1,357,500 | 1,506,825 |
| Add-on: custom domain (production) | +10 | +181,000 | +200,910 |
| GitHub Pro for the owner (6.2) [M] | +4 | +72,400 | +80,364 |
| Job-9 machine: counter PC (default) | 0 | 0 | 0 |
| Job-9 machine: Indonesian VPS (option) | — | Rp 50,000–75,000 | Rp 55,500–83,250 |
| Practice web on Cloudflare Pages (developer's account) | 0 | 0 | 0 |
| Edge Function calls (2 M included), egress (250 GB included), MAU | 0 at this shop's volume (7.1 egress); overage billed, not stopped (spend cap off) | 0 | 0 |

**Total that the owner pays each month (A + GitHub Pro):** Rp 582,639 with PPN (Rp 524,900 before PPN) with the counter PC as backup machine; **Rp 638,139–665,889** with a VPS.

**Yearly**

| Scenario | USD/year | Rp before PPN | Rp with PPN |
|---|---|---|---|
| A | 300 | 5,430,000 | 6,027,300 |
| A + GitHub Pro | 348 | 6,298,800 | 6,991,668 |
| C | 1,560 | 28,236,000 | 31,341,960 |
| D | 360 | 6,516,000 | 7,232,760 |
| E | 900 | 16,290,000 | 18,081,900 |

- Over 8 years at today's prices and rate, A + GitHub Pro comes to about **Rp 56 million** with PPN (Rp 61–64 million with a VPS).
- **Against Google (P3 §4), stated honestly.** Google in revision 3: production about Rp 251,000 plus under Rp 20,000; the practice copy free until about 21 March, then about Rp 245,000; the nightly-copy transfer Rp 11,000–115,000. So Google was about Rp 262,000–386,000 a month until March and Rp 507,000–631,000 from April.
  - **Dec – Mar:** Supabase (A + GitHub Pro, ± VPS) Rp 582,639–665,889 → about **Rp 200,000–400,000 more** a month.
  - **From April:** between about **Rp 50,000 less and Rp 160,000 more** a month.
  - This compares **without** the 7-day rewind that Google's figure included; the hourly copy replaces it (RPO ≤ 1 h). Like for like with PITR (C + GitHub Pro, Rp 2,692,194) Supabase would be about Rp 2.1–2.4 million more.
  - The owner was told "about Rp 250,000 more". The corrected figure above is given to him with the first-charge note below.
- **Billing practicalities:**
  - **First charge:** the Pro fee is charged in advance on the day the Pro organization is created (the billing cycle starts that day) [H]: about **USD 25 = Rp 502,275** (Rp 452,500 before PPN) at once, then about the same on that day of every month (usage such as compute is billed in arrears and, for production Micro, covered by the credit). If job 1 is on Wed 9 Dec, the charge date is the 9th. The card limit and the international-payments setting must allow this **before** job 1;
  - the card is charged in USD by a Singapore entity; a second card on file;
  - top up prepaid credits for 2–3 months, so a declined renewal does not pause production (an overdue invoice pauses the projects and drops the org to Free [H]);
  - the spend cap is **off** on production (2.1); the monthly owner check of the usage page replaces a budget alert, which Supabase does not offer [H].

---

## 9. Owner jobs that change

### 9.1 New job 1: Supabase (replaces old job 1; about 60 minutes; proposed on a weekday evening, Wed 9 – Fri 11 Dec)

1. **Before:** an authenticator app on the phone; the credit card ready, enabled for international online USD charges, with room for about Rp 500,000 charged at once (section 8); a password manager or a sealed paper sheet for two database passwords.
2. **Sign up** at supabase.com with email and a strong password (not "Sign in with GitHub", so the two accounts stay separate). Switch on 2FA (authenticator) at once. (~10 min)
3. **Production organization** (name: the shop's trade name), plan **Pro**. Billing: card, second card, billing address (CV or personal, as the consultant answers). **Tax ID: leave empty** until the CV's NPWP exists, because it can be added later [H]. **Spend cap: off** (2.1). Optionally buy prepaid credits. About USD 25 is charged at once. (~10 min)
4. **Project `pos-produksi`** in it: region **Southeast Asia (Singapore)**, chosen by name and not "APAC"; compute Micro; let it generate the database password and save it. (~5 min plus provisioning)
5. **Practice organization**, plan **Free** (no card), with project **`pos-latihan`**, same region. Invite me to **this organization only** (role Developer). I never become a member of the production organization. (~5 min)
6. In `pos-produksi`: (a) Authentication → Sign In / Providers → **"Allow new users to sign up" off**; (b) Authentication → Sessions → **Inactivity timeout 72 hours**; (c) Settings → API Keys → **legacy `anon`/`service_role` keys off**; (d) Realtime → Settings → **"Allow public access" off**. The pipeline sets what it can as well; these are the belt. I do the same in practice. (~8 min)
7. **Second owner:** invite the trusted person to the production organization as **Owner**; they switch on 2FA. Nobody else is Owner or Administrator. (~5 min, plus their time)
8. **Access token** (Account → Access Tokens) for production only: when creating it, check that you can **choose permissions** (scoped tokens are still rolling out). If you can: scope it to `pos-produksi`, tick exactly the permissions listed in the guide (6.2 layer 6), expiry 1 year, and send me a **screenshot of the permission list** (not the token). The token starts with `sbp_fc`; it is pasted straight into GitHub in job 2 and never saved elsewhere. If you cannot choose permissions, stop at this step and tell me; we then decide together (6.2). (~5 min)
9. **Send me:** the two **project refs** and a screenshot of each region line. **Never** passwords, tokens or keys.
10. **Tell me your opening hours** (earliest opening and latest closing, both stores): they set the release window and the hourly backup window (6.1, 7.1).

### 9.2 New job 2: GitHub (replaces old job 2; about 50 minutes; the evening after job 1)

1. 2FA on GitHub (if not already). **Upgrade to GitHub Pro.** **Hard stop:** send me screenshots showing Settings → Environments (with "Deployment branches"), Settings → Branches (with "Require review from Code Owners") and Settings → Pages (source "GitHub Actions"). Nothing is pasted before I confirm. Also check that no other repository of yours has Pages switched on (2.8). (~15 min)
2. Settings → Collaborators: send me the list (remove no one yet).
3. Settings → Branches: protect `main`: pull request required; **Require review from Code Owners**; **Dismiss stale approvals**; **Require approval of the most recent push**; required checks `periksa` and `rilis-latihan`; no force pushes; include administrators. The `CODEOWNERS` file naming you comes with my first pull request, which you approve. (~8 min)
4. Settings → Environments: create `latihan` (deployment branches: `kerja`) and `produksi` (deployment branches: `main`; required reviewer = you, if offered). Paste the four production secrets of 6.3 into `produksi`. I fill `latihan` with my own practice tokens. Add the repository variables `PEMILIK_GITHUB`, `SUPABASE_REF_LATIHAN`, `SUPABASE_REF_PRODUKSI`, `JAM_BUKA`, `JAM_TUTUP`. (~15 min)
5. Settings → Pages: source "GitHub Actions". (~2 min)
6. Production's first run follows when I ask, with **your** click on `rilis-produksi` (and the box `buat_pepper` ticked that first time only).

**From then on, per production release:** one pull request from `kerja` to `main` to approve (I send a one-paragraph summary in Indonesian of what changes), then your "Run workflow" click. Day-to-day changes to the practice copy need nothing from you.

**Monthly (new, 5 minutes, you and the second owner):** open the organization's Usage page and the invoice e-mail; anything unusual, send me a screenshot. This replaces the budget alert Supabase does not have.

**Job 9 changes:**
- The "5-minute Cloud Shell step" is gone.
- **Default: the counter PC.** I send a packaged installer: it installs PostgreSQL 17's client tools and the scheduled copies (nightly at closing, hourly while the PC is on during opening hours, the weekly restore test), generates the backup login's password on the PC, and shows **one line** (`ALTER ROLE pos_cadangan PASSWORD 'SCRAM-SHA-256$…'`) that you paste into the Supabase SQL editor of `pos-produksi`. The plain password never leaves the PC. About 30 minutes, plus the storage account and the paper key as before.
- **Option: an Indonesian VPS** (about Rp 55,500–83,250 a month with PPN) if the counter PC is often off. Upkeep: I patch it twice a year (a line in the yearly maintenance list), and a VPS outage only stops copies, never selling.
- **After any restore of a Supabase backup** the installer's "set password again" step is repeated (Supabase does not keep this password in its backups).

**Time compared with before:** jobs 1 and 2 were about 30 minutes + 1 hour; now about 1 hour + 50 minutes, on two weekday evenings. Job 2 needs no Google Cloud steps (no workload identity, no IAM), which is the part the owner found too hard.

---

## 10. Timeline impact and risks

### 10.1 Timeline (P3 §8, revision 3)

| P3 item | Before | Now [D, subject to the owner's agreement] |
|---|---|---|
| Jobs 1 and 2 | Sat 19 – Sun 20 Dec | **Two weekday evenings, Wed 9 – Fri 11 Dec** (job 1, then job 2 the next evening), so they do not compete with the item list (job 7, due Sun 13 Dec, one to two full days) and the proposal answers due Sat 12 Dec. No NPWP is needed and the Tax ID can be added later. About USD 25 (Rp ~500,000) is charged on the job-1 day (section 8) |
| First contact with the real service | Mon 21 Dec | **Mon 14 Dec**: the first `rilis-latihan` run with the tables and the cashier routines built so far |
| Pipeline tested | against the emulator by Fri 18 Dec | against the **real practice project** from Mon 14 Dec |
| The trial Mon 21 – Wed 23 Dec | route trial, membership, concurrency, Functions wake-up, restore, load, live updates | The route question is gone. **First pass** of `keanggotaan`, `edge-bangun`, `jangkauan`, `serentak` and `pulihkan` on practice **Tue 15 – Fri 18 Dec**, on the routines built so far (saving at the till is complete only by Sun 20 Dec). **Second, deciding pass** of `serentak`, `beban` (on empty production, 2.1) and `pulihkan` **Mon 21 – Wed 23 Dec**, beside the cashier practice. The Wed 23 Dec decision rule stays |
| Production created | Tue 22 / Wed 23 Dec (owner's click), forced late by Google's free months | The empty project exists from job 1. First `rilis-produksi` (owner's click, `buat_pepper` ticked) **Sat 19 Dec**, with one restore drill while empty |
| ISP reachability | — | **New, Tue 15 Dec at the latest** (job 3): open `https://<ref>.supabase.co/rest/v1/`, the production Pages URL and the practice URL from the counter PC and from each phone's mobile data; the delay to Singapore measured by `jangkauan.mjs` |
| Consultant: Singapore question | — | Sent **Mon 7 Dec**; answer wanted by Mon 14 Dec; identity-stripped customers loaded meanwhile (7.4); fallback B decided by Mon 21 Dec if needed |
| Spec rework (lead) | — | Mon 7 – Tue 8 Dec (1.5 days), after the other agent's extension lands; scaffold change (section 5) Tue 8 Dec (0.5 day). The builders have not written migrations yet (`db/migrations` is empty), so nothing built is thrown away |
| Dress rehearsal and reload | Mon 28 – Wed 30 Dec | Unchanged; the reload mechanism is named in 7.2 (c); accounts, passwords and PINs survive |
| Job 9 (backup machine) | Cloud Shell step | Counter-PC installer ready by Mon 21 Dec; installed by the owner by Wed 23 Dec; first timed restore of the outside copy during the counted days (go-live check 3) |
| Counted days, opening count, first selling day | Thu 24 Dec … Sun 3 Jan | **Unchanged** |

**Days ledger against revision 3's "about two days to spare" (developer days, estimates):**

| Removed | Days | Added | Days |
|---|---|---|---|
| Route trial preparation and evaluation (routes A/B/C) | 1.0 | Spec rework + scaffold change | 2.0 |
| Route B trigger and slip handling | 0.5 | Read functions (`api.baca_*`, replacing `baca.gql`, slightly larger) | 0.5 |
| Emulator tooling, reconcile workarounds, `skema.sql` generation | 1.0 | Edge Functions vs callables (similar size) and the shim harness | 0.5 |
| GraphQL connectors (`baca.gql`, `server.gql`) | 1.0 | GitHub hardening, CODEOWNERS, two-org pipeline, Cloudflare practice deploy | 1.0 |
| | | Backup: `BYPASSRLS` login, incremental hourly copies, row-count check, counter-PC installer, weekly restore test | 1.5 |
| **Total removed** | **3.5** | **Total added** | **5.5** |

- Net about **+2 days**, which uses up revision 3's two spare days. Any overrun is absorbed by the cut list in its order: **Pembelian slips first**, then Stok opname with count links, then reports. Selling is never cut. If fallback B is needed (7.4), its Phase 1 part (about 2 days) also comes out of Pembelian.

**Net effect:**
- The biggest risk in revision 3 (first contact with the real service three days before the counted days) moves one week earlier.
- The route trial disappears; fewer moving parts (no route B trigger, no GraphQL connectors, no emulator tooling).
- The margin is now about zero; the cut list protects selling.

### 10.2 Risks and mitigations

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| **`*.supabase.co` blocked in Indonesia** (as UAE, Yemen, India in 2025–26, each caused by one abusive project) [H elsewhere; Low evidence for Indonesia] | Low / high (no selling on the app) | ISP test before go-live; paper-nota fallback (unchanged); the counter card names a free VPN (for example Cloudflare WARP) as the emergency route [M: VPNs worked in all three blocks]; a custom domain prepared but not switched on (USD 10/month only when used; helps against DNS blocks, not IP blocks) |
| **Region:** data in Singapore; the consultant says no | Medium / medium | Asked on Mon 7 Dec; fallback B (7.4, 3–5 days) keeps the plan; the region cannot change. Practice gets only the identity-stripped customer copy (7.4); full identity numbers go only into production and only after a "boleh" |
| **Latency** to Singapore from the shop's connection | Low / low | Measured Tue 15 Dec; one RPC per save; reads cached and polled |
| **Price and rupiah**: USD billing, rate swings, plan changes | Medium / low | Pro has been USD 25 since 2021 [H]; budget at Rp 19,000/USD; yearly review |
| **Card declined → projects paused** | Low / high | Second card, prepaid credits, billing contact = owner + second owner |
| **Vendor**: Supabase changes, outage, or ends | Low / high | The core is plain PostgreSQL + PostgREST (both open source); hourly/nightly dumps in Indonesia; restore drill into plain PG17 (go-live check 3); Supabase can be self-hosted (fallback D) |
| **Unconfirmed security assumptions** (`BYPASSRLS` and `auth.users` grant for the backup login, advisor CLI command, `config push` coverage, Edge bundling of `kontrak`, magic-link take-over, the trusted `x-forwarded-for` hop) | Medium / low each | Each has a named fallback and is settled on the practice project Mon 14 – Fri 18 Dec |
| **Scoped access tokens not available** to the owner's account | Medium / medium | Checked in job 1 step 8; full-access token only in `produksi` behind layers 1–5; practice uses the developer's own token in a separate org (6.2) |
| **Flood on the link function** (no key needed) | Low / medium | Spend cap off on production, per-IP and global limits, practice in its own org (2.1, 3.7) |
| **Backup machine off or broken** (counter PC) | Medium / low | "Last backup" check in `sehat-produksi`; Supabase daily backups as the second layer; VPS option |
| **GitHub plan** does not give environment protections on a private repository | Medium / high (production secrets exposed to any writer) | Hard stop in job 2 step 1; GitHub Pro; branch protection with CODEOWNERS; actor check |
| **Legacy keys removed** (end of 2026 or early 2027; Supabase's pages differ) | Certain / none if followed | Publishable/secret keys from day one; legacy keys switched off in job 1 |
| **CLI v3 behaviour** (local by default; `--yes`) | — | Pinned 3.5.0; every remote command spelled with `--remote`/`--project-ref` and `--yes` |
| **Docker images blocked in this build container** | Certain here / low | Plain PG + shim is the gate here; `tests/api` runs on GitHub runners and developer machines; allowing `pkg-containers.githubusercontent.com` and the ECR CloudFront host in this session's network settings would let it run here too |
| **Daily-backup location unknown** | — / low | Read Supabase's data-residency FAQ once `supabase.com` is reachable from the session; it goes in the consultant's facts |

---

## Unconfirmed facts collected

1. PostgREST transaction isolation on Supabase is READ COMMITTED (M). Checked by `serentak.mjs`.
2. Supabase's `postgres` may create `pos_cadangan` with `BYPASSRLS` and grant it SELECT on `auth.users`. Checked on the practice project (7.1); fallback named.
3. The `supabase db advisors` command name and output in CLI 3.5.0, and `supabase config push` coverage of the exposed schemas, sign-up, session timeout and Realtime public access. Checked in `rilis-latihan`.
4. Edge Function bundling of files outside `supabase/functions`. Checked on the first functions deploy.
5. Magic-link (`generateLink` + `verifyOtp`) take-over with sign-up off and no mail sent. A spike by Sun 13 Dec.
6. Auth accepts `.invalid` email addresses with `email_confirm: true`.
7. Which `x-forwarded-for` entry is added by Supabase's proxy in front of Edge Functions (3.7). Checked on practice with a spoofed header.
8. The location of Supabase's daily backups (Low). Read the data-residency FAQ.
9. Whether Supabase charges Indonesian PPN, and how (Low). Consultant.
10. Which GitHub plan gives environment secrets, branch rules, CODEOWNERS review and Pages on a private repository, and the USD 4 price. Job 2 step 1 (hard stop); GitHub's pricing page once reachable.
11. Scoped personal access tokens on the owner's account (public alpha), and the exact permission names for each CLI step. Job 1 step 8.
12. A per-project maintenance window on Pro (probably none). Job 1.
13. The counter PC's operating system (for the job-9 installer) and the VPS price. Job-9 guide.
14. Supabase reachability from the shop's ISPs. Job 3, Tue 15 Dec.
15. `pg_cron` availability for the `batas_tautan` clean-up (M). Practice project.
16. Whether a `sehat-produksi` token can read the organization's usage (egress) through the Management API. Practice/production first run.
