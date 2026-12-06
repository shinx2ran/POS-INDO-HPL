# How the app would run on Neon (exploration, not a decision)

> **Revised Sun 6 Dec 2026 after two reviews.** Changes: iPhone Safari sign-in now treated as failing without a same-site proxy, so the Cloudflare proxy and production hosting on Cloudflare Pages are part of the plan (2.7, 3.6, 10); the project key can unprotect branches (6.2); protected-branch limit housekeeping after restores (2.1, 7.1, 9.4); full-object Data API settings update (6.1); Allow Localhost off and trusted domains (3.1, 9.1); spending-notification suspension watch (2.1); PG major upgrade = new project (2.1); Supabase PITR priced at USD 125/129 without a compute upgrade (0, 8); Supabase scoped tokens no longer alpha (6.2); cost labels and rounding (8); 0.25 CU caveat and (a2) scenario (0, 8). Pre-review copy: `neon-architecture.pre-review.md`.

Written 6 Dec 2026, in English, for the lead developer and the owner's decision. Nothing has been signed up for, no key was created, and nothing in the repository was changed. This is written as a counterpart to `docs/spec/supabase-design.md` revision 2 ("the Supabase design"). Its sections 2-3 and 6-9 are matched here. Spec domain names (`jalankan_aksi`, `pengguna`, `nota`, jalur A/S/T/H …) are unchanged.

**Sources**
- `facts.md`: `/tmp/claude-0/s/762637706252/scratchpad/neon/facts.md`. This is the Neon fact sheet. It is drawn from Neon's docs repo `github.com/neondatabase/website` at commit `98928993` (2026-12-05), which was read on 2026-12-06. A local copy is in `/tmp/claude-0/s/762637706252/scratchpad/neon/src/website/content/docs/`.
- Additional pages read for this document, from the same commit:
  - `data-api/access-control.md`, `data-api/manage.md` and `data-api/troubleshooting.md`
  - `extensions/pg_session_jwt.md`
  - `manage/roles.md`, `manage/api-keys.md` and `manage/updates.md`
  - `compute/functions/authentication.md`, `compute/functions/environment-variables.md` and `compute/functions/reference/runtime-limits.md`
  - `introduction/plans.md` (Functions billing), `introduction/scale-to-zero.md` and `introduction/compute-lifecycle.md`
  - `auth/guides/plugins/jwt.md`, `auth/guides/plugins/admin.md`, `auth/authentication-flow.md` and `auth/troubleshooting.md`
  - `cli/neon-auth.md` and `reference/neon-ts.md`
- Neon CLI package `neon@9.15.0`, from the npm registry on 2026-12-06. Its `neon-auth config email-password update` command has a `--disable-sign-up` option ("Disable new user sign ups").
- `proof/`: `/tmp/claude-0/s/762637706252/scratchpad/neon/proof/` (run with `run-proof.sh`). This is a plain PostgreSQL 16 cluster on port 54332 with a Neon stand-in. All 24 checks passed, and the cluster was stopped afterwards. Results are in `proof/out/results.txt`.
  - What was **not** run: the real Data API, `pg_session_jwt` in JWK mode, Managed Better Auth and Neon Functions. Neon's sites cannot be reached from this session, and nothing may be signed up.

**Markers**
- **[H]** stated in Neon's current docs or in the CLI source.
- **[M]** inferred from official sources, or from documented PostgREST/Better Auth behaviour.
- **[U] UNCONFIRMED.** Each one names where it gets checked.
- **[P]** proved on the local PG16 stand-in.
- **[D]** a decision in this document, with its reason.

---

## 0. The short answer

The app's core moves to Neon unchanged, as it would to Supabase:
- The browser calls `api.jalankan_aksi` through Neon's **Data API**. This is PostgREST-compatible HTTP. The caller's identity is `auth.user_id()`, the JWT `sub` from **Managed Better Auth** (Neon's login service).
- PIN checks and the count links run in **Neon Functions** in Singapore. No second backend vendor is needed.

What Neon does better for this shop:
- Point-in-time restore for **7 days costs cents a month**. On Supabase it costs about USD 100 a month more (USD 125 database only; PITR now works on Micro), and switching it on stops Supabase's daily backups.
- **Email spend alerts** exist.
- A **fixed weekly maintenance window** can be chosen (e.g. early Sunday WIB). This was a revision-3 promise that Supabase could not keep.
- **No monthly minimum.**
- A protected production branch.
- A **throw-away copy of production** can be made in seconds for a dress rehearsal of every release.

What Neon does worse:
- The browser login uses a **cross-site cookie** (`SameSite=None` on Neon's auth domain). iPhone/iPad Safari blocks third-party cookies by default, and Neon's own roadmap says separate front-end/back-end domains are "not yet supported". With the app on `github.io`, iPhone sign-in should be **expected to fail**; the same-site proxy (2.7) is therefore **required**, not a fallback, and it is itself unconfirmed. The owner's in-app account screens (admin calls) have the same cookie need (3.6).
- On the Launch plan there is **no uptime promise** and **support covers billing only**.
- The bill is **metered**, with no hard cap.
- The browser library is still **0.x**.
- Managed Better Auth gives no ready "log in as another cashier by PIN" (lock-screen take-over). The fallback design is needed (3.6).
- Neon is **newer to its owner (Databricks)** and has changed its products a lot in 2025-26.

Cost (section 8), including GitHub Pro, with 11% PPN *if* charged:

| Option | USD/month | Rp/month |
|---|---|---|
| (a) sleeps when idle | ~14 | ~Rp 287,000 (range Rp 234,000-329,000) |
| (a2) sleeps when idle, autoscale 0.25-1 CU (if 0.25 CU fixed fails the load test) | ~17 | ~Rp 336,000 [E] |
| (b) always on, 0.25 CU | ~24 | ~Rp 486,400 |
| (c) always on, 0.5 CU | ~44 | ~Rp 875,000 |
| Supabase plan A (for comparison) | 29 | Rp 582,639 |

All Neon figures assume production fits in **0.25 CU (about 1/4 vCPU, 1 GB RAM)**. That is untested (`beban.mjs`). If it must run always on at 0.5 CU, Neon is **dearer** than Supabase. Add, for the Safari proxy, possibly a domain (USD ~10-15/year).

My recommendation, if Neon is chosen: **Launch plan, production fixed at 0.25 CU, scale-to-zero on**, with the counter PC keeping it awake during opening hours (2.3). Move to always-on with one setting if cold starts annoy the cashiers.

---

## 2. Architecture on Neon

### 2.1 Organizations, projects, branches [D]

| Item | Decision | Reason |
|---|---|---|
| Account | The owner's own Neon login with email and a strong password, not "Sign in with Google/GitHub". 2FA on. A second owner is an **Admin** of the production organization | Billing, the tax ID and project deletion belong to organization Admins [H facts §2.3; `manage/organizations.md`]. Passkeys and org-wide 2FA exist [H facts §6] |
| Organizations | **Two.** `produksi` on **Launch**, holding only the production project. `latihan` on **Free**, holding only the practice project. The owner creates `latihan` and invites the developer as Admin there. The developer is **not** a member of `produksi` | Neon API keys cannot be limited to one branch. A project-scoped key has **Editor rights on the whole project**, every branch included, and only org Admins can create one [H `manage/api-keys.md`]. A practice *branch* inside the production project would therefore give the developer's key, and every automatic practice deploy, a door to production data. Separate orgs keep the Supabase design's rule: "a practice token cannot reach production". Free also costs nothing (section 8) |
| Why not practice as a child branch of production (Neon's selling point) | **Rejected for day-to-day practice** | The access reason above. Also, a child branch of production carries **real customers' NIK/NPWP**, which the Supabase design keeps out of practice until the consultant answers (7.4 there). Instead, Neon branching is used **inside the owner-only release workflow**: the `gladi` rehearsal branch (6.1) |
| Projects | `pos-produksi` (org `produksi`, Launch) and `pos-latihan` (org `latihan`, Free) | Same Postgres major version and the same pipeline. The compute differs: Free sleeps after 5 minutes and that cannot be changed [H] |
| Region | **AWS Asia Pacific (Singapore), `aws-ap-southeast-1`**, chosen by name | There is no Indonesian region. The region **cannot be changed later**: moving means a new project and copying the data [H facts §1]. Singapore has every product: Postgres, Auth, Data API and Functions [H] |
| Postgres | **18** (Neon's default). The spec's test rule returns to "PG 16 and PG 18", the rule that held before the Supabase rework | `pg_session_jwt`, which the Data API needs, supports PG 14-18 but **not 19** [H `pg_session_jwt.md`]. A later major upgrade means a new project plus a copy (in-place upgrade is only on the roadmap) [H]. That is a planned upkeep item, probably around 2030-31 [M] (PG 18 support ends about Nov 2030). **Each major upgrade = a new project:** new Data API URL, new auth domain and JWKS (every device signs in again; proxy and trusted domains redone), new Function URLs, a new project key in GitHub, and `neon_auth` users moved with the data [U]. Estimate 2-4 developer days each [E]. Supabase upgrades a project in place (button, downtime) and keeps its URLs [M `platform/upgrading.mdx`] |
| Production branch | The default branch `main`, marked **protected**. Launch allows **2** protected branches per project, and every restore of a protected branch adds another **protected backup branch** that counts toward that limit [H `protected-branches.md`] | A protected branch cannot be deleted or reset **through the normal path**; anyone with Editor rights (the project key included) can first unprotect it (`"protected": false`) [H]. Copies made from it get **new role passwords** automatically [H facts §6]. [D] After the drill and after every confirmed restore, the `main_old_*` backup branch is unprotected and deleted (9.4); `sehat-produksi` alerts if protected branches ≠ 1 or `main` is unprotected |
| Compute | Production: **fixed size, minimum = maximum = 0.25 CU** (about 1 GB RAM), **scale-to-zero on** (2.3). Practice: Free plan, 0.25 CU, always sleeps | A fixed size also caps the compute bill: whatever happens, compute cannot cost more than always-on at that size, USD 19.35 a month (section 8). 0.25 CU is about a quarter of a vCPU with 1 GB RAM; Supabase Micro is 1 GB with a shared CPU [H both]. Whether 0.25 CU is enough is **untested**, and the cost lead depends on it. Neon has no hard spend cap [H]. The load test (`beban.mjs`, on empty production before go-live) decides whether production goes to 0.5 CU. Resizing is a short restart [M] |
| Update window | **Paid plans can choose it** [H `manage/updates.md`]. Set it to **Sunday 01:00-02:00 WIB**, which is entered as Saturday 18:00-19:00 UTC | Keeps revision 3's promise (b1), which Supabase could not keep. Planned platform maintenance also happens in that window, but "essential platform maintenance" can still come at other times [H]. On Launch the notice is given in the Console only, with no e-mail [H]. `sehat-produksi` reads the planned updates through the API |
| Instant restore (PITR) window | **7 days** (the Launch maximum) | USD 0.20 per GB-month of change history, i.e. cents (section 8) [H]. This restores the 7-day rewind that the Supabase design had to drop |
| Scheduled snapshots | Daily, keep 14 days | USD 0.09/GB-month and incremental [H]. A second, independent restore point inside Neon |
| Spending notifications | Org `produksi`: an alert e-mail at 80% and 100% of **USD 30/month**, sent to org **Admins** (both owners are Admins) | This exists on Launch [H]. It replaces the Supabase design's "monthly usage-page check". That check stays, but at 2 minutes instead of 5. **Watch:** Neon says automatic *project suspension* at the threshold is "coming soon" (computes pause until the threshold is raised or the month ends) [H `spending-notifications.md`]. Re-check at each review; if it ships, raise the threshold well above the always-on figure (e.g. USD 60) or drop it for a consumption-API check in `sehat-produksi`, so a selling day can never be paused by it |
| Data API, Auth, Functions | Enabled on both projects (2.2-2.7) | — |
| Logical replication | **Off, and never switched on** [D] | Switching it on cannot be undone. While a subscriber is connected the compute never sleeps, and an inactive slot is dropped after ~40 h [H facts §7]. The copy in Indonesia uses `pg_dump` instead (7.1) |
| IP Allow / Private Networking | Not used (Scale plan only). It would also break Managed Better Auth and Functions [H] | — |

### 2.2 Schemas and what the Data API exposes [D]

| Schema | Exposed through the Data API | Contents | Who has rights |
|---|---|---|---|
| `public` | **No.** `db_schemas` = `["api"]` | All 45 tables, the views, the `_aksi_*` bodies, the helpers, `_proses_aksi`, `jalankan_aksi_inti`, `periksa_aturan` | `neondb_owner` (owner) only. `authenticated` and `anonymous` have **no** table, sequence or function rights, and lose even `USAGE` on the schema. RLS is on for every table, with no policies [P T2, T3] |
| `api` | **Yes, the only exposed schema** | `jalankan_aksi` and the `baca_*` read functions | `USAGE` and explicit `EXECUTE` for `authenticated` only [P T1, T11-T13, T20] |
| `api_server` | **No** (an improvement on Supabase, where it had to be exposed so Edge Functions could reach it) | `jalankan_aksi_server` (jalur S), `jalankan_aksi_tautan` (H), `cari_tautan`, `daftar_barang_tautan`, `simpan_hash_pin`, `periksa_pin`, `periksa_pemilik`, `catat_gagal_tautan`, `catat_gagal_global` | `USAGE` and `EXECUTE` for **`pos_fungsi`** only. `pos_fungsi` is the Functions' own Postgres login (2.7). It has no table rights and no rights on `api` [P T13-T18] |
| `ekstensi` (name to fix in the spec) | No | `pgcrypto` (a trusted extension, installed by `neondb_owner` without superuser rights [P]) | Called fully qualified: `ekstensi.crypt` and `ekstensi.gen_salt` |
| `auth` | No | Comes from `pg_session_jwt`, which Neon installs when the Data API is switched on: `auth.user_id()`, `auth.uid()` and `auth.session()` (alias `auth.jwt()`) [H] | Read-only use inside our routines |
| `neon_auth` | **No, never** | Managed Better Auth's users, sessions and accounts. These live in our own database and branch with it [H] | Must stay unexposed: the Data API settings list it as "available" [H manage.md]. `sehat-produksi` and `periksa_aturan` check it [D] |

**Neon's default grants must be undone [H, P].** When the Data API is enabled with "Grant public schema access" (the Console's default) or with `add_default_grants: true`, Neon grants `authenticated` SELECT, INSERT, UPDATE and DELETE on **all current and future tables in `public`** [H `manage.md`, `access-control.md`].
- The owner unticks that box in job 1.
- The grants script (3.1) also revokes the grants and the default privileges every time it runs, whichever way the box was set. The proof installs exactly those default grants first and then shows `authenticated` cannot read or insert into `public.nota` [P T2, T3].

### 2.3 Compute size and scale-to-zero: are cold starts acceptable at the counter?

**What Neon says.**
- A sleeping compute "reactivates automatically within a few hundred milliseconds", and "slightly longer" if the project has been idle for over 7 days [H].
- Memory buffers are cold after waking, so the first queries are slower [H].
- On Launch the only choices are "sleep after 5 minutes" or "never sleep". The 1-minute-to-always range is Scale-only [H facts §2].

**What a cold start means at this counter.**
- The cashier's first save after a sleep pays roughly: compute wake (a few hundred ms [H]) + cold buffers + the Data API's own reconnect [U] + the Indonesia-Singapore round trip (measured in job 3).
- My estimate is **0.5-2 s on the first save, then normal**. This is unmeasured. `jangkauan.mjs` measures it on practice, which always sleeps and so shows the worst case. **[U]**
- The PIN Function adds its own cold start when its isolate has been evicted [H that eviction happens; time not documented]. **[U]** measured the same way.

**When it would sleep.**
- The compute sleeps only after **5 minutes with no query at all**.
- The app already polls during opening hours (the spec's cached-and-polled reads: price list, stock, open counts). While the counter PC is on, the database therefore stays awake all day.
- Cold starts happen about **once a day, at opening**, plus after any 5-minute pause with every device closed.
- [D] When the app starts or wakes from the lock screen it sends one `api.siapa_saya()` read. That read wakes the compute before the first cart is finished.

**At night.** Nothing should touch the database except the nightly copy (about 10 minutes) and `sehat-produksi` (daily, a few seconds).
- Anything else that polls at night keeps it awake: an uptime ping that calls the Data API, a phone left with the app open, `pg_cron`.
- [D] So the uptime ping (7.2 b5) checks the **app page and the Neon status page, not the database**. The phones' app stops polling when it is in the background.
- `sehat-produksi` reports last night's "awake hours" (consumption API [M]) so a leak is seen within a day.

**Verdict.**
- Cold starts are acceptable for this counter if the morning wake-up call is in place: one slow first request a day, which is far less than the cost of a paper nota.
- The case is weaker for the count-link phones during a stock count. Those sit for long minutes, but the count's own polling keeps the database awake.
- If the cashiers still notice delays, the owner switches scale-to-zero **off**: one setting, no restart [M]. The bill then moves from option (a) to option (b).

### 2.4 The single saving route

```ts
// packages/kontrak kirimAksi(), used by web/
import { createClient } from '@neon/neon-js';            // 0.10.2, pinned (5.3 there) [H npm]
const neon = createClient(import.meta.env.VITE_NEON_DATA_API_URL, { /* auth: Managed Better Auth */ });
const { data, error } = await neon.schema('api').rpc('jalankan_aksi', {
  p_aksi: 'simpan_nota', p_toko: tokoId, p_kunci: kunci, p_muatan: muatan,
});
```
- `POST https://ep-….apirest.ap-southeast-1.aws.neon.tech/neondb/rest/v1/rpc/jalankan_aksi`, with `Authorization: Bearer <JWT>` added by the SDK [H facts §3].
- Whether `@neon/neon-js` 0.10.2 exposes `.schema('api')` (the `Content-Profile` header) exactly as supabase-js does is **[U]**: check on the first practice call. The fallback is `@neon/postgrest-js` 0.3.0 directly, or a 30-line `fetch` wrapper in `kontrak`. Data API compatibility is defined at the HTTP level, not by the SDK.

```sql
CREATE OR REPLACE FUNCTION api.jalankan_aksi(p_aksi text, p_toko uuid, p_kunci uuid, p_muatan jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = '' SET statement_timeout = '20s' AS $$
BEGIN
  RETURN public.jalankan_aksi_inti('A', p_aksi, (SELECT auth.user_id()), p_toko, p_kunci, p_muatan);
END $$;
```
- **The uid comes only from the verified JWT.** The Data API checks the token against Managed Better Auth's JWKS, then `SET ROLE`s to the token's `role` claim (`authenticated`). `pg_session_jwt` makes `sub` available as `auth.user_id()` (text) [H].
  - Better Auth's `sub` is `neon_auth.user.id`, a UUID string [H]. So `pengguna.uid` holds exactly that text, as with Supabase.
  - The proof imitates this with PostgREST-style `request.jwt.claims` (`pg_session_jwt`'s documented fallback mode) and a `SET LOCAL ROLE authenticated` per request [P T4-T10].
  - Whether `auth.user_id()` still returns the caller's `sub` **inside a SECURITY DEFINER function** in JWK mode is **[M]**. The session JWT is session state, not tied to `current_user`. It is proved only with the stand-in, and checked by the first practice call (`api.siapa_saya()` returns the uid).
- **Membership gate, Neon edition [D].**
  - Supabase used an `app_metadata.pos_anggota` claim. Better Auth's JWT has no admin-only claim we control, so the gate moves into the database.
  - `jalankan_aksi_inti` first checks that `auth.user_id()` is an **active row in `pengguna`**. If not, it returns `BUKAN_ANGGOTA` and writes **no** row. A stranger with a valid token, for example if sign-up were ever switched on by mistake, cannot fill the append-only logs [P T9, T10].
  - Sign-up is also switched off (3.6).

### 2.5 Refusals, logging and transactions under the Data API

| Fact | Consequence |
|---|---|
| One HTTP request = one transaction; `POST /rpc` is read-write [M: inferred from "100% PostgREST compatibility"; no Neon page says it] | Same as the Supabase design. A refusal returns `ok:false` with HTTP 200, and its `daftar_galat` and `permintaan_aksi` rows commit [P T7]. An error that escapes rolls everything back [P T8]. **[U]** checked by `serentak.mjs` on practice: a refusal row must survive while an escaped error leaves none |
| Isolation level | Postgres default READ COMMITTED; Neon does not change it [M]. `serentak.mjs` reads `current_setting('transaction_isolation')` |
| Statement timeouts: **not documented** for the Data API [facts §3, Low] | PostgREST applies a function's own `SET statement_timeout` before the call. Whether Neon's Rust rewrite does too is **[U]**. Checked on practice with a `pg_sleep(25)` read that must be cancelled at 20 s. Fallback: `ALTER ROLE authenticated SET statement_timeout = '20s'`, **if** the Data API applies role settings (PostgREST does) [U]. `lock_timeout` = 3 s inside `_proses_aksi` is unaffected (55P03 → `SIBUK`) |
| Rate limits on the Data API: **not documented** [Low] | Same retry rule as the Supabase design (6.3 rule 2: same key, 1/2/4 s plus jitter). A 429 counts as "outcome unknown" |
| `max_rows`: default **unlimited** (Supabase: 1000) [H] | Set `db_max_rows` = 1000 as a backstop. Long lists still return one `jsonb` document (the Supabase design's 2.5 rule) |
| GET reads put arguments in the URL | Same rule as the Supabase design: free text and identity numbers are POST-only. Whether Neon logs query strings is **[U]**, so treat it as "yes" |
| The PostgREST schema cache | It must be refreshed after every migration that changes `api` [H]. The pipeline runs `neon data-api refresh-schema --database neondb` [H CLI] |
| The `SET` time zone does not survive the pooler (transaction mode) [H] | Unchanged in substance: `tanggal_wib()` converts explicitly with `AT TIME ZONE 'Asia/Jakarta'`. It is proved independent of the session time zone [P T24] |

The HTTP-status mapping in `kontrak`, `SIBUK`, "outcome unknown" and "Periksa nota ini" are unchanged from the Supabase design 2.5-2.6. Idempotency is unchanged [P T5, T6].

### 2.6 Neon Functions (replaces Supabase Edge Functions) [D]

| Function (slug ≤ 20 chars, `[a-z0-9]`) | Caller check | Purpose | Calls (as `pos_fungsi`) |
|---|---|---|---|
| `pin` | JWT verified with `jose` against `NEON_AUTH_JWKS_URL`, issuer pinned to this branch's `NEON_AUTH_BASE_URL` [H `functions/authentication.md`]; then `sub` must be an active `pengguna` | Set or change a PIN; approve with a PIN (jalur S); take-over (3.6) | `api_server.simpan_hash_pin`, `periksa_pin`, `jalankan_aksi_server` |
| `tautanhitung` | None for `buka`/`kirim` (public). `buat` verifies the JWT as above | One-time count links (spec 7.6) | `jalankan_aksi_server` (buat), `cari_tautan`, `jalankan_aksi_tautan`, `daftar_barang_tautan`, `catat_gagal_tautan` |
| `pengguna` | JWT + `periksa_pemilik` | Owner-only staff account jobs (3.6) | `periksa_pemilik`, `jalankan_aksi_server('simpan_pengguna')` |

- **Function URLs are public and have no platform gate** [H]. Every handler checks its caller first, answers CORS itself, and accepts only the app origin(s).
  - Verify `iss` as well as the signature. All branches of a project share signing keys, so the signature alone does not show which branch issued a token [H `oauth-provider.md`; M that this applies to session JWTs too]. Practice and production are separate projects anyway.
- **Database login: `pos_fungsi`, not the injected `DATABASE_URL`** [D].
  - Neon injects `DATABASE_URL`, most likely as `neondb_owner` [M]. That role is a `neon_superuser` member with BYPASSRLS, `pg_read_all_data` and `pg_write_all_data` [H `roles.md`], so it is far too strong for a public URL.
  - The pipeline overrides `DATABASE_URL` with a pooled connection string for `pos_fungsi`. User-defined variables with the same name override injected ones [H env-vars doc].
  - `pos_fungsi` can execute the `api_server` allowlist only [P T13-T18].
- **Peppers** `PEPPER_PIN` and `PEPPER_TAUTAN` are Function environment variables. The pipeline sets them with `neon functions deploy … --env` or `neon.ts` `env`, **generated in the workflow** and never typed by anyone (6.3).
  - Earlier `--env` values carry over unless named [H], so a deploy never needs to resend them.
  - Whether a variable's value can be **read back** from the Console or API is **[U]** (check job 1 / first deploy). If it can, that is weaker than Supabase's write-only secrets, and the reason to keep the peppers out of Vault-like places is unchanged.
- Limits [H]:
  - Node 24, 2 GB, 15 minutes to the first byte.
  - **100 concurrent calls per account**, then 429. A flood on the public link function could therefore also slow the PIN function. [D] The link handler answers known-bad codes from a small in-memory LRU before touching the database.
  - Practice sits in another org, so a practice bug cannot use up production's slots. Whether the limit is per user account or per organization is **[U]**.
- **Rate limit for the public links:** the same table-based limits as the Supabase design 3.7: per-IP-HMAC, 20 failures in 10 minutes, then 15 minutes of 429; a global cap of 200 failures in 10 minutes switches `buka`/`kirim` off.
  - **Which header carries the client IP** in front of Neon Functions is not documented. **[U]** Checked on practice with a spoofed `x-forwarded-for`, exactly as in the Supabase plan.
  - The clean-up of old rows runs as a **scheduled Function trigger** (it fires even when the database sleeps, and wakes it for a second) rather than `pg_cron`. `pg_cron` runs only while the compute is awake [H].
- **Handler code** is plain TypeScript with injected dependencies, tested under Vitest in Node, as in the Supabase design 2.7. Neon Functions run Node 24 natively, so the Deno bundling question (Supabase [U] #4) disappears. `packages/kontrak` is imported normally.
- **Cost:** billed only while a request runs. USD 0.10 per active and 0.025 per waiting capacity-hour, plus USD 0.60 per million calls [H]. A few thousand short calls a month comes to **cents**.

### 2.7 Hosting the app

- The same as the Supabase design 2.8 at first: **GitHub Pages** for production, deployed only by `rilis-produksi`; **Cloudflare Pages** (developer's account) for practice, on a separate origin. The Neon client keeps its session state per origin, so the separate-origin argument holds.
- **The Safari risk changes the picture [M, U].**
  - Managed Better Auth keeps the session in an HTTP-only `SameSite=None` cookie **on Neon's auth domain** (`ep-….neonauth.ap-southeast-1.aws.neon.tech`). The app on `github.io` reaches it cross-site [H `authentication-flow.md`].
  - Neon's own JWT page warns that "cross-domain setups have further limitations, notably Safari ITP blocking third-party cookies, with reverse-proxy or shared-parent-domain workarounds" [H].
  - On an iPhone, sign-in may work and then fail to stay signed in, or fail outright.
  - Chrome and Edge on the counter PC are expected to work [M].
- **Revised after review [D]: treat the iOS failure as expected.** Safari blocks third-party cookies by default; Neon's roadmap: "Architectures where frontend and backend are separate deployments … are not yet supported … cookies cannot be securely shared between frontend and backend applications on different domains" [H `auth/roadmap.md`]; `@neon/auth` 0.8.2 gets the JWT only from `getSession()` (cookie), with no bearer/local-storage path [H package source]. iPhone/iPad are decided devices (proposal §2). So option 1 below is the **plan**, not a fallback, and production hosting moves to Cloudflare Pages on the owner's account. Spike (1) tests the proxy path, on iPhone Safari and on Chrome with third-party cookies blocked.
- **Options, in order [D]:**
  1. Production on **Cloudflare Pages** with a same-origin proxy route (`/auth/*` → the Neon auth URL, as a Pages Function). This means one more free account for the owner. Whether Better Auth accepts the proxied origin is **[U]**.
  2. A cheap domain for both the app and a Function custom domain on the same parent domain, the "shared parent domain" workaround (USD ~10-15/yr [M]).
  3. Another JWT issuer through the Data API's JWKS setting (any provider that can put `role: authenticated` in the token) [H]. This is not proposed, because it adds a vendor.

---

## 3. Security

### 3.1 Grants and revokes (`db/rutin/0980_hak.sql`, re-applied on every run)

These were proved as written in `proof/sql/20_hak.sql`, including a second run (idempotent) [P].

```sql
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public, api, api_server FROM PUBLIC, authenticated, anonymous;
-- undo Neon's Data API default grants
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public REVOKE ALL ON TABLES    FROM authenticated, anonymous;
ALTER DEFAULT PRIVILEGES FOR ROLE neondb_owner IN SCHEMA public REVOKE ALL ON SEQUENCES FROM authenticated, anonymous;
REVOKE ALL ON ALL TABLES    IN SCHEMA public FROM authenticated, anonymous;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated, anonymous;
REVOKE USAGE  ON SCHEMA public FROM authenticated, anonymous;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
-- the API surface
GRANT USAGE ON SCHEMA api TO authenticated;
GRANT EXECUTE ON FUNCTION api.jalankan_aksi(text, uuid, uuid, jsonb) TO authenticated;
-- + one GRANT per api.baca_* (Appendix B allowlist)
-- Functions' login and the backup login (created once; passwords: 6.3, 7.1)
CREATE ROLE pos_fungsi   LOGIN NOINHERIT;              -- EXECUTE on api_server.* only
CREATE ROLE pos_cadangan LOGIN NOINHERIT BYPASSRLS;    -- SELECT only
GRANT USAGE ON SCHEMA api_server TO pos_fungsi;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA api_server TO pos_fungsi;
GRANT SELECT ON ALL TABLES, SEQUENCES IN SCHEMA public TO pos_cadangan;   -- (two statements in the file)
```

- **Role mapping:**

| Supabase design | Neon |
|---|---|
| `postgres` (owner of everything, not a superuser, bypasses RLS) | `neondb_owner`: also not a superuser, a member of `neon_superuser`, BYPASSRLS [H `roles.md`] |
| `authenticated` | `authenticated` (same name) [H] |
| `anon` | `anonymous` (no grants by default) [H] |
| `service_role` (Edge Functions) | `pos_fungsi`, our own SQL-created login |
| `pos_cadangan` | `pos_cadangan` |
| `authenticator` (PostgREST login) | `authenticator`. Custom roles must be granted to it; we add none [H] |

- **Can `neondb_owner` create a BYPASSRLS login?** In PG 16+ only a role that itself has BYPASSRLS can. Neon's docs say `neondb_owner` "inherently has BYPASSRLS" [H `guides/rls-query-execution.md`]. The proof shows a non-superuser with that attribute can do it [P T21]. Neon's own platform is **[U]**: checked on the first practice push, with the same fallback as the Supabase design 7.1 (dump without `neon_auth`, export identities separately).
- **`periksa_aturan` additions.** This is the Supabase list (3.1 there), with these changes:
  - role names as mapped above;
  - nothing for `authenticated`/`anonymous` on `neon_auth` or `auth` tables;
  - `pos_fungsi` holds EXECUTE on the `api_server` allowlist and nothing else;
  - `pos_cadangan` is `LOGIN NOINHERIT BYPASSRLS` with SELECT only;
  - no role other than `neondb_owner`, `pos_cadangan` and Neon's internal roles (`neon_superuser`, `neon_service`, `authenticator`, …) has BYPASSRLS.
- **Data API settings check** (in `sehat-produksi`, read through the API [H]). It fails unless:
  - `db_schemas = ["api"]`;
  - `db_anon_role = "anonymous"`;
  - `db_max_rows = 1000`;
  - `db_aggregates_enabled = false`;
  - CORS = the app origin(s) only (the default is **any origin** [H]);
  - OpenAPI is off;
  - `jwt_role_claim_key = ".role"`;
  - the auth provider is `neon_auth`;
  - Better Auth **Allow Localhost is off** and the **trusted domains** are exactly the app origin(s) [H `auth/production-checklist.md`: localhost access is on by default and should be off in production];
  - exactly one protected branch (`main`), and the restore window is still 7 days (a leaked key could shorten it).
- **No Supabase-style "advisors" CLI.** Neon has Data API advisors (`data-api/database-advisor.md`) that scan for RLS and grant mistakes. They run only while the compute is awake [H]. Running them from the pipeline after each practice deploy is **[U]** (CLI/API command not read). `periksa_aturan` is the gate that matters either way.

### 3.2 SECURITY DEFINER and `search_path`

This is unchanged from the Supabase design 3.2, with `neondb_owner` in place of `postgres`:
- Exposed wrappers use `SET search_path = ''` and fully qualified names (`public.…`, `auth.user_id()`, `ekstensi.crypt`).
- Internal functions keep `public, pg_temp`.
- The table owner bypasses RLS, so the routine is the gate [P T4, T11].
- Migrations run as `neondb_owner` over the **direct** (non-pooled) connection [H].

### 3.3 RLS on every table, deny by default; views `security_invoker`

Unchanged from the Supabase design 3.3:
- RLS is on with no policies [P T2, T3].
- No `FORCE ROW LEVEL SECURITY`.
- Views use `security_invoker = true`.
- Reads go through `api.baca_*` functions, so a device cannot invent its own query.

Neon's Console shows "RLS disabled" warnings only. It will show none here, which is correct.

### 3.4 Membership and role inside the routines

Unchanged in substance from the Supabase design 3.4:
- `ctx.uid = auth.user_id()`, the text UUID.
- `_cek_pemanggil` reads `pengguna` and `keanggotaan_toko` on every call. A deactivated user or a changed role takes effect at the next call, even though Better Auth JWTs live 15 minutes [H].
- The JWT is never trusted for roles or stores.

### 3.5 Read side

Unchanged from the Supabase design 3.5. Proved:
- a member reads their store's nota;
- a read of another store is refused with `42501`;
- a later function in `api` is executable by nobody until granted [P T11, T12, T20].

### 3.6 Sign-up, accounts and PINs

**Accounts [D].**
- **Sign-up off:** `neon neon-auth config email-password update --disable-sign-up` [H, CLI 9.15.0 source], applied by the pipeline on both projects and checked by the owner in job 1.
  - One Neon page (`authentication-flow.md`, updated 2026-11-09) still says "Support for restricted signups is coming soon". Newer pages (webhooks, 2026-11-27) and the CLI have the switch.
  - **[U]** On practice, confirm that `signUp.email` is refused while the switch is on. The `pengguna`-row gate (2.4) protects the logs in any case.
- **Staff accounts.**
  - The owner's own account and the second owner's are created by the pipeline (jalur T) with `neon neon-auth user create` / the Neon API `/auth/users` [H]. That command takes an e-mail and a name. Whether it can **set a password** without sending an e-mail is **[U]**.
  - Staff accounts are created in the app by the owner. The owner holds Better Auth's **admin** role ("Make admin" in the Console [H]) and calls `authClient.admin.createUser({ email, password, name })` [H]. Then `simpan_pengguna` is filed through the `pengguna` Function as jalur S. If that refuses, the auth user is removed again.
  - Deactivating a user: `admin.banUser` + `revokeSessions` [H], plus `pengguna.aktif = false` (immediate, 3.4).
  - **[U] critical**: whether an admin user's JWT still carries `"role": "authenticated"`. The Data API `SET ROLE`s to the token's `role` claim [H]. If Better Auth put `"admin"` there, the owner's app would fail with `role "admin" does not exist`. Neon's sample payloads show `"role": "authenticated"` with the admin plugin's fields present [H `jwt.md`], so it is probably fine [M]. A spike on practice settles it **by Sun 13 Dec**.
  - **Cookie need:** admin operations "require an authenticated session (HTTP-only cookies) … your admin tooling must run on the same site that can send those cookies" [H `auth/guides/plugins/admin.md`]. So in-app `createUser`/`banUser` have the same cross-site problem as sign-in, even on desktop browsers that block third-party cookies. They work only through the same-site proxy (2.7).
  - **Default, revised after review [D]:** owner jobs on accounts are done by the pipeline on the owner's click (`neon neon-auth user create`), and no Better Auth admin role is used. In-app account screens come back only once spike (1) shows admin calls work through the proxy.
- No e-mail is sent in Phase 1. Placeholder addresses work as in the Supabase design; whether Better Auth accepts `.invalid` is **[U]**. The shared sender is rate-limited and production needs custom SMTP if mail is ever used [H].
- **Sessions:**
  - The JWT lives 15 minutes and is refreshed by the SDK from the session cookie [H].
  - The session lifetime and an "inactivity timeout" equal to Supabase's 72 h setting were **not found** in Neon's docs. **[U]**
  - Better Auth's default is a 7-day session with sliding renewal [M, Better Auth defaults]. It is not configurable on the managed service as far as read.
  - [D] The app signs a take-over session out at re-lock. The owner's user page lists sessions and offers "sign out everywhere" (`admin.revokeSessions`) [H].
- **No MFA yet** [H]. This is equal in practice to the Supabase design, which also left MFA off in Phase 1.

**PINs [D].** The same design as Supabase 3.6, with the Function in place of the Edge Function:
1. The device sends the PIN to `pin`.
2. `pin` computes `HMAC-SHA256(PEPPER_PIN, uid ':' PIN)`.
3. Only the HMAC reaches `api_server.periksa_pin`. That function compares `ekstensi.crypt(h, pin_hash)` with `pin_versi = 2` and counts failures.

Proved: right HMAC accepted, wrong counted, a cashier cannot set another cashier's PIN, `pos_fungsi` cannot read tables [P T14-T17]. The PIN never passes through the Data API or Postgres logs.

**Lock-screen take-over by PIN: changes on Neon [D].**
- The Supabase plan minted Y's session with `auth.admin.generateLink` + `verifyOtp`.
- Managed Better Auth has no documented server-side "issue a session for user Y". Admin **impersonation** exists, but it needs an admin session and is capped at 1 hour [H], so it is not for cashiers.
- **Neon design = the Supabase design's own fallback:** X's session stays on the device. Y's actions go through `pin` as jalur S, with Y's uid as actor and approver and X recorded as the device's signed-in user.
- The spec's take-over screens stay. Each sensitive action asks Y's PIN again for up to 12 hours, until the screen is re-locked; the Function keeps a short-lived, DB-stored `ambil_alih` row keyed to X's session.
- This costs about **1 developer day** more than the Supabase plan and is slower per action (one extra hop).

### 3.7 One-time count links through `tautanhitung`

Same threat table as the Supabase design 3.7. Differences:
- `anonymous` holds nothing, and the links never touch the Data API. The code goes only to the Function in a POST body, and only `HMAC(PEPPER_TAUTAN, code)` reaches Postgres.
- A flood costs Function calls (USD 0.60/M) and **keeps the database awake**. Thanks to the fixed 0.25 CU size, the worst case is "always-on for that month" (+USD ~10), not an open-ended bill.
- The account-wide 100-concurrency limit (2.6) is the new shared resource.

---

## 6. Deploy pipeline (GitHub Actions)

### 6.1 Branches and workflows

The git branches (`kerja` → `main` by owner-approved pull request) and the workflow layout are the same as the Supabase design 6.1. The steps change:

| Workflow | Environment | Does (Neon) |
|---|---|---|
| `periksa.yml` | none | Same as before, with `postgres:16` and `postgres:18` services, the `pg_session_jwt` stand-in shim (`proof/sql/00_neon_shim.sql` grows into `db/uji/shim_neon.sql`), and Function handler tests in Node. No Docker-based local Neon stack is assumed: `neon dev` serves Functions locally [H], but there is no documented local Data API [U] |
| `rilis-latihan.yml` (push to `kerja`) | `latihan` | Install the pinned `neon` CLI. Then: migrations + `terapkan-sql` over the practice **direct** connection string, fetched with the practice API key [H CLI `connection-string`]; grants script; Data API settings update sending the **full** settings object every time (`db_schemas ["api"]`, `db_anon_role`, `db_max_rows`, `db_aggregates_enabled false`, `jwt_role_claim_key ".role"`, CORS = the app origin, OpenAPI off), because the object **replaces** the stored one and omitted fields reset to defaults (CORS back to any origin) [H `data-api/manage.md`], then read back and compared, then `refresh-schema` [H]; Better Auth trusted domain = the app origin and Allow Localhost off (`neon neon-auth domain add …`) [H]; `neon-auth … --disable-sign-up` [H]; peppers (generated if missing, practice only); `neon functions deploy` with `DATABASE_URL` = `pos_fungsi` [H]; `periksa_aturan('latihan')`; practice web to Cloudflare Pages; smoke test; commit status. **Automatic** |
| `rilis-produksi.yml` (`workflow_dispatch` on `main`, owner only) | `produksi` | Step-0 guards exactly as in the Supabase design. Then, **new on Neon**: (1) create a **`gladi` child branch of production** (copy-on-write, seconds [H]; it gets new role passwords because production is protected [H]); (2) apply the migrations, grants and `periksa_aturan` on `gladi`, plus a read-only smoke test against real data; (3) only if all pass, the same steps against production; (4) delete `gladi` (or let its TTL expire [H]); (5) the Pages deploy; (6) a `rilis-YYYYMMDD-HHMM` tag and a **manual snapshot** named after the tag [H]. A failed migration on `gladi` stops the release before production is touched |
| `sehat-produksi.yml` (daily, read-only; also owner-dispatchable) | `produksi` | `periksa_aturan('produksi')`, the Data API settings check (3.1), sign-up still off, today's refusals by code, the **last backup time** (7.1), **this month's usage** from the consumption API (compute hours, storage, egress) [H that the API exists; M on the exact fields], planned compute updates, and the number of Pages sites on the owner's account |

- **`gladi` is a real improvement over Supabase:** each production release is rehearsed on a byte-for-byte copy of production's current data and schema, within the owner's click, at a cost of minutes of compute. It holds real data, so it lives only inside the protected workflow and is deleted at once.
- Practice data: the identity-stripped customer copy and test users only, as in the Supabase design 6.2 layer 7.

### 6.2 Making production "only the owner's click"

The layers are the same as the Supabase design 6.2: environment secrets only in `produksi`; the `main`-only deployment branch; branch protection with CODEOWNERS; the actor + triggering-actor check; a required reviewer if the plan offers it.

| Layer | Neon specifics |
|---|---|
| Token | A **project-scoped API key** for `pos-produksi`. Only an org Admin (the owner) can create one. It has **Editor** rights on that one project: it can read and modify, but it **cannot delete the project or manage access** [H `api-keys.md`]. Supabase's scoped personal access tokens are now normal and on by default (full-access tokens carry a "Legacy" badge) [H Supabase `personal-access-tokens.mdx`, Dec 2026], so on this point the two are now **equal**. It has no expiry ("valid until revoked") [H]. [D] A yearly calendar reminder to rotate it |
| Practice token | The developer's own key for the `latihan` org. It cannot see `produksi`, because the developer is not a member |
| Protected branch | Protects against slips, **not against a leaked key**: the key has Editor rights, which include changing project settings, editing/deleting branches, deleting snapshots and changing the restore window, and protection is removed by updating the branch with `"protected": false` [H `user-permissions.md`, `protected-branches.md`]. The key **cannot delete the project** [H]. The real protections are the 7-day deleted-project recovery (project only), the copies in Indonesia, GitHub's owner-click gate, and the `sehat-produksi` alert on unprotection or a changed restore window. `neon deploy` asks before touching a protected branch and stops in CI unless a flag is passed [H] |
| Neon has no approval feature | The owner's approval click remains GitHub's (Environments + CODEOWNERS + actor check) [M facts §6]. GitHub Pro is still required, [U] as in the Supabase plan, job 2 hard stop |

### 6.3 Secrets (names only)

| Where | Name | Comes from |
|---|---|---|
| GitHub env `latihan` | `NEON_API_KEY`, `NEON_PROJECT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | the developer |
| GitHub env `produksi` | `NEON_API_KEY` (project-scoped), `NEON_PROJECT_ID` | the **owner** pastes them (job 2) |
| GitHub variables | `PEMILIK_GITHUB`, `NEON_PROJECT_LATIHAN`, `NEON_PROJECT_PRODUKSI`, `JAM_BUKA`, `JAM_TUTUP`, `ASAL_APLIKASI` (CORS origins) | not secret |
| Neon Function env (per project) | `PEPPER_PIN`, `PEPPER_TAUTAN`, `DATABASE_URL` (as `pos_fungsi`) | **generated by the workflow**; nobody types or sees them |
| Job-9 machine | the `pos_cadangan` password, the storage key, the `age` public key | that machine only (7.1) |

- **Fewer secrets than Supabase.** No database password is stored in GitHub. The pipeline fetches a connection string with the API key at run time (`neon connection-string`) [H]. The API key is therefore as sensitive as full database access, which is why it lives only in `produksi`.
- **Neon refuses password hashes** [H `roles.md`].
  - Neon requires plaintext passwords of at least 60 bits of entropy. It rejects SCRAM verifiers ("Neon only supports being given plaintext passwords").
  - `pg_stat_statements` records the text of `ALTER ROLE … PASSWORD` [H].
  - So the Supabase design's "paste a SCRAM verifier" does **not** work here. Instead:
    - **`pos_fungsi`:** the workflow generates the password into a masked mode-600 file and sets it with `neon roles reset-password`-style API calls, or with `ALTER ROLE` over the direct connection followed by `SELECT pg_stat_statements_reset()` (which `neon_superuser` may run [H]). It then passes it into the Function's `DATABASE_URL`. It is regenerated on every production release and on `buat_pepper`. **[U]** whether the API's reset-password works on a role created by SQL.
    - **`pos_cadangan`:** see 7.1.
- **Peppers, fail closed:** same as the Supabase design 6.3. Production generates a pepper only when the owner ticks `buat_pepper`, and never overwrites one.
  - Neon's "a deploy doesn't wipe variables set by earlier deploys" [H] means a normal release cannot lose them.
  - If `neon.ts` is used, the peppers must be declared with `onUndefined: "skip"`, never `required`. Otherwise an unset value is **removed** from the function [H]. [D] The peppers are set only with `neon functions deploy --env` and are not declared in `neon.ts`.

---

## 7. Backups and data location

### 7.1 Layers

| Layer | What | RPO / kept | Where | Status |
|---|---|---|---|---|
| **Instant restore (PITR)** | Restore the production branch to any second in the window. A **backup branch is created automatically** so the restore can be undone. "Time Travel Assist" lets you query a past moment read-only first [H] | Seconds; **7 days** | Neon storage in Singapore (S3, replicated across zones) [H] | **On**, Launch maximum. About USD 0.15/month |
| Scheduled snapshots | Daily, kept 14 days; manual snapshot per release (6.1) | 24 h; 14 days | same | On |
| Deleted-project recovery | 7 days [H] | — | same | Automatic |
| **Own copy in Indonesia** (job 9) | Unchanged from the Supabase design 7.1: nightly `pg_dump` (18 client) of `public` + `neon_auth` (roles excluded), hourly incremental copies during opening hours, `age`-encrypted, counter PC by default, sent on to an Indonesian storage service; the weekly restore test into local PostgreSQL 18 + `periksa_aturan` + row counts | ≤ 1 h in opening hours; 30 daily, 12 monthly, yearly | Indonesia | Job 9 |
| Monthly archive per store | Phase 3, unchanged | — | stores | P3 §4 |

Notes on the copy in Indonesia:
- **Neon keeps no copy outside its region, and exporting backups is only on the roadmap** [H]. So the copy in Indonesia is still the out-of-region copy, the answer to the tax-law "books in Indonesia" reading and the vendor-exit path.
- It connects over the **direct** endpoint (`ep-….ap-southeast-1.aws.neon.tech:5432`, IPv4 free [H]) as `pos_cadangan`. `pg_dump` needs a direct session (it uses `SET` and a snapshot).
- **BYPASSRLS is needed** exactly as on Supabase: a SELECT-only login without it cannot dump RLS tables [P T23]. With it, the dump contains every row [P T22].
- **Its password, Neon edition [D].**
  - Neon rejects SCRAM verifiers, so the installer cannot show a hash for the owner to paste.
  - Instead, in job 9 the owner opens Console → Roles → `pos_cadangan` → **Reset password**. Neon applies it as a SCRAM verifier, so the plaintext never enters `pg_stat_statements` or the SQL Editor history [H].
  - The owner copies the password shown **once** straight into the installer's password box, and it is stored only there (Windows Credential Manager).
  - The plaintext passes the owner's screen once. That is slightly weaker than the Supabase design, where the plaintext never left the PC.
  - **[U]** whether Reset password is offered for a role created by SQL.
- **The nightly dump wakes a sleeping compute** for about 10 minutes, a few cents a month. The hourly copies run while the compute is awake anyway.
- **Egress:** 500 GB/project/month is included on Launch [H]. 31 nightly dumps of a ~1 GB database ≈ 31 GB, far inside the allowance (Supabase: 250 GB).
- **After a restore** (PITR, a snapshot or a new project):
  - Function peppers are untouched, because they are Function variables, not database data. PINs and open links keep working [M].
  - `pos_fungsi`/`pos_cadangan` passwords revert to those of the restore point [M]. The next release resets `pos_fungsi`. The installer's "set password again" step re-runs if needed.
  - `neon_auth` users are restored with the data [H, they live in the database].
- **Restore paths (go-live check 3):**
  - (1) PITR in the Console. This is the owner's own button: choose the time, check with Time Travel Assist, restore [H]. A Console job of a few minutes, guided by a one-page Indonesian checklist.
  - (2) A snapshot restore [H].
  - (3) `psql` restore of the Indonesian copy into a new Neon project, or into plain PostgreSQL 18 anywhere for reading the books.
  - The restore drill (by Wed 23 Dec) does (1) on the still-empty production and (3) on the job-9 machine. After (1), the protected `main_old_*` backup branch is unprotected and deleted, otherwise Launch's limit of 2 protected branches is reached and the next protect/restore can fail [H].

### 7.2 Revision-3 commitments, one by one (Neon edition)

| Revision-3 item | On Neon | Status |
|---|---|---|
| Daily backup + **7-day rewind** | PITR 7 days + daily snapshots [H]; region Singapore, not Jakarta | **Kept** (Supabase: dropped) |
| (a) Automatic weekly restore test | Job-9 machine, unchanged | Kept |
| (b1) Maintenance restarts fixed to early Sunday WIB | Update window Sunday 01:00-02:00 WIB [H]; essential platform maintenance can still come at other times [H] | **Kept** (Supabase: probably not possible) |
| (b2) Deletion protection | Protected branch (no delete/reset by ordinary use; Editors, the key included, can unprotect it) [H]; project deletion only by org Admins (the two owners); a deleted project can be recovered for 7 days [H] | Kept |
| (b3) Disk grows by itself | Storage is unlimited and billed at USD 0.35/GB-month [H] | Kept |
| (b4) Budget alert by e-mail | Spending notifications at 80%/100% of USD 30 [H]. Warns, never stops **today**; automatic suspension at the threshold is announced as "coming soon" (see 2.1) | **Kept** (Supabase: no alerts) |
| (b5) Alerts when down / backup fails | An outside uptime ping on the app page and Neon's status page. It deliberately does not call the database (2.3). Backup: the "last backup" check in `sehat-produksi`. Launch has **no e-mail notice of updates** (Console only) [H], so `sehat-produksi` lists planned updates | Replaced |
| (c) Dress rehearsal, then empty and reload | Unchanged mechanism (`kosongkan-produksi` as jalur T behind the owner's click). **New:** a manual snapshot first, and the whole emptying can be tried on a `gladi` branch the day before [H] | Kept, safer |
| Data in Jakarta | **Moves to Singapore**, the same as Supabase. The consultant question in the Supabase design 7.3 applies word for word, with "Supabase" replaced by "Neon (Databricks group)". The fallbacks of 7.4 there apply unchanged | Changed (same as Supabase) |

---

## 8. Cost

- Rate: Rp 18,100/USD. 11% PPN is shown "if applicable" (Neon's PPN handling is **[U]**, consultant Q3).
- Neon prices are from `introduction/plans.md` (updated 2026-12-01) [H]. GitHub Pro is [M], as in the Supabase design.
- 730 h/month.
- "Extras" means storage of ~1.5 GB (USD 0.53), 7-day PITR history of ~0.75 GB (0.15), daily snapshots of ~1.5 GB (0.14) and Functions (~0.05), giving **≈ USD 0.86**. My estimate; it grows slowly with the data.

**Monthly, production on Launch (practice on a Free org: USD 0)**

| Scenario | Compute USD | + extras = Neon USD | Rp before PPN | Rp with PPN | **+ GitHub Pro: USD** | **Rp with PPN** |
|---|---|---|---|---|---|---|
| **(a) Scale-to-zero, 0.25 CU fixed**, awake ~11.7 h/day (opening + morning wake + nightly copy) | 9.45 | 10.31 | 186,611 | 207,138 | **14.31** | **287,502** |
| (a-low) awake ~8.4 h/day | 6.77 | 7.63 | 138,103 | 153,294 | 11.63 | 233,658 |
| (a-high) awake ~14.3 h/day | 11.50 | 12.36 | 223,716 | 248,325 | 16.36 | 328,689 |
| (a2) scale-to-zero, **autoscale 0.25-1 CU**, ~11.7 h/day awake incl. ~1 h/day at 1 CU [E] | 11.87 | 12.73 | 230,413 | 255,758 | 16.73 | 336,122 |
| **(b) Always on, 0.25 CU** | 19.35 | 20.21 | 365,801 | 406,039 | **24.21** | **486,403** |
| **(c) Always on, 0.5 CU** | 38.69 | 39.55 | 715,855 | 794,599 | **43.55** | **874,963** |
| (b) on **Scale** (SLA 99.95% on compute, 30-day PITR, Standard support) | 40.52 | 41.38 | 748,978 | 831,366 | 45.38 | 911,730 |
| (c) on Scale | 81.03 | 81.89 | 1,482,209 | 1,645,252 | 85.89 | 1,725,616 |
| GitHub Pro alone [M] | — | — | 72,400 | 80,364 | 4 | 80,364 |
| Job-9 machine: counter PC / Indonesian VPS (option) | — | — | 0 / 50,000-75,000 | 0 / 55,500-83,250 | — | — |
| Practice web on Cloudflare Pages | 0 | 0 | 0 | 0 | 0 | 0 |
| If the Safari fallback needs a domain (2.7 option 2) | — | ~1 (USD 10-15/yr) [M] | ~18,000 | ~20,000 | — | — |

**For comparison:** Supabase plan A + GitHub Pro = **USD 29 = Rp 582,639** with PPN. That figure has **no** 7-day rewind; with one it is USD 129 = Rp 2,591,739 (USD 125 database only = Rp 2,511,375). PITR now works on Micro, so no compute upgrade is needed; Supabase's own billing example (USD 130) uses Small compute. Enabling PITR on Supabase stops its daily backups [H Supabase `backups.mdx`].

**Over 8 years**, at today's prices and rate, with GitHub Pro:
- (a) ≈ **Rp 27.6 million**;
- (a2) ≈ Rp 32.3 million;
- (b) ≈ **Rp 46.7 million**;
- (c) ≈ Rp 84.0 million (more than Supabase);
- Supabase A ≈ Rp 56 million.

**Honest caveats on the bill**
- **It is metered, not flat.** Under (a) each month differs by a few thousand rupiah, according to opening hours and whether anything keeps the database awake.
- **There is no hard cap** (on the roadmap only) [H]. The fixed compute size caps compute at the always-on figure. The 500 GB egress allowance and Function calls are the remaining open-ended items, both far above this shop's use. The USD 30 alert catches surprises.
- **Charged on the 1st of each month in arrears, by card, in USD, through Stripe** [H]. There is no prepaid credit like Supabase's [M]. A declined card: the consequence (suspension after how long?) is **[U]**; read the Platform Terms once `neon.com` is reachable. Keep a second card on file.
- **The first charge is small:** nothing is charged in advance. Supabase charges USD 25 on the day the org is created. Pre-go-live cost (9 Dec - 3 Jan, production mostly empty and asleep): Neon about Rp 0-50,000, Supabase about Rp 502,000 [E].
- **The saving depends on 0.25 CU passing the load test.** If production needs 0.5 CU always on, Neon costs Rp 874,963/month with GitHub against Supabase's 582,639, i.e. about Rp 28 million **more** over 8 years. The realistic middle if 0.25 fixed is too small is (a2) autoscale 0.25-1 CU with sleep (~USD 16.73 = Rp 336,000 with GitHub [E], assuming ~1 h/day of peaks); it gives up the fixed-size cap on compute.
- **Who bills:** "Neon, LLC" (US) [M]. The tax ID can be added or changed later and affects future invoices only [H]. That suits the CV's NPWP not existing yet, like Supabase.
- **What Launch does not give:** no uptime SLA and **support for billing questions only** [H]. A database problem at 8 a.m. on a selling day goes to the community Discord and the status page. Scale (about +Rp 425,000/month over (b)) buys **Standard support** (tickets for any issue) and a 99.95% SLA on compute endpoints only, which excludes maintenance announced 24 h ahead and emergency maintenance [H `legal/sla.md`]. Not proposed: paper notas cover outages, as decided in P3 §4.

**Second vendor needed?**
- **No second backend vendor.** Neon Functions cover the PIN and the count links in Singapore.
- The vendors outside Neon are the same as in the Supabase plan: GitHub (Pro), the developer's Cloudflare Pages for practice, a free uptime-ping service, and the Indonesian storage service for the copies.
- Production **moves to Cloudflare Pages** for the same-site auth proxy (2.7, revised). That is one more (free) account for the owner and a move of production hosting off GitHub Pages.

---

## 9. Owner jobs

### 9.1 Job 1: Neon (about 45 minutes; a weekday evening)

1. **Before:** an authenticator app on the phone. A card enabled for international USD charges. Nothing is charged on the day, and the first bill comes on the 1st of the next month.
2. **Sign up** at neon.com with **email and password**, not "Sign in with Google/GitHub". Switch on 2FA. (~8 min)
3. Create org **`produksi`**, plan **Launch**. Billing: the card, a second card, the billing address. **Tax ID: leave empty** for now, because it can be added later [H]. Spending notification: **USD 30**, to your e-mail. (~8 min)
4. In `produksi`, create project **`pos-produksi`**: region **AWS Asia Pacific (Singapore)**, Postgres **18**. (~3 min)
5. In the project:
   - (a) Compute: **min 0.25, max 0.25 CU**, scale-to-zero **on** (or off if you chose (b)).
   - (b) Settings → Updates: **Saturday 18:00-19:00 UTC** (Sunday 01:00-02:00 WIB).
   - (c) Branches → `main` → **Set as protected**.
   - (d) Backup & restore: restore window **7 days**; scheduled snapshots **daily, keep 14 days**.
   - (e) Enable **Auth** and the **Data API**, with "Grant public schema access" **unticked**.
   - (f) Auth → Email & password: **sign-up off**; Settings → Better Auth: **Allow Localhost off**; trusted domain = the app's address (the pipeline sets and checks all three).

   (~12 min)
6. **Second owner:** invite them to `produksi` as **Admin**. They switch on 2FA. Nobody else is a member; I am not. (~3 min + their time)
7. Create org **`latihan`**, plan **Free**, with project **`pos-latihan`**, same region and version. Invite me as **Admin** of this org only. (~5 min)
8. In org `produksi` → Settings → API keys → **Create new → Project-scoped → `pos-produksi`**. Keep the tab open: the key is pasted straight into GitHub in job 2 and never saved elsewhere. (~3 min)
9. **Send me:** the two project IDs and a screenshot of each project's region and protected-branch line. **Never** passwords or keys.
10. **Tell me your opening hours** (release window, backup window, keep-awake time).

### 9.2 Job 2: GitHub (about 45 minutes; the next evening)

This is the Supabase job 2 with only the secret names changed:
- Upgrade to GitHub Pro, with the **hard stop** screenshots (Environments, Code Owners, Pages).
- Collaborators list.
- Protect `main` with the same rules.
- Environments `latihan` (`kerja`) and `produksi` (`main`).
- Paste **two** production secrets into `produksi`: `NEON_API_KEY` from job 1 step 8, and `NEON_PROJECT_ID`.
- Repository variables.
- Pages source "GitHub Actions".
- The first `rilis-produksi` with `buat_pepper` ticked, when I ask.

**Per release:** approve one pull request, then one "Run workflow" click (unchanged).

**Monthly (2 minutes):** look at the Neon invoice e-mail on the 1st. The USD 30 alert covers surprises in between.

### 9.3 Job 9 changes

- The counter-PC installer as in the Supabase plan, but with **PostgreSQL 18** client tools.
- The password step is the Console's **Roles → `pos_cadangan` → Reset password**, copied once into the installer (7.1), instead of pasting a SCRAM line.
- About 30 minutes.

### 9.4 Restore job (new, written as a one-page Indonesian checklist)

1. Console → Backup & restore → choose the time.
2. Preview with Time Travel Assist.
3. Restore. Neon keeps an automatic backup branch (`main_old_…`), so the restore can be undone.
4. Send me a screenshot.
5. **When we agree the restore is good** (same day or next): on the `main_old_…` branch choose **Set as unprotected**, then **Delete**. Launch allows only 2 protected branches, and each restore adds one.

About 10 minutes, practised once in the drill.

**Time compared:**
- Supabase jobs 1 + 2: about 60 + 50 minutes.
- Neon jobs 1 + 2: about 45 + 45 minutes.
- **No** money is charged on the job-1 day.

---

## 10. Timeline and risks (short; the Supabase design 10.1 applies with the names changed)

- **Developer days versus the Supabase plan:**
  - Neon removes the Deno/Edge bundling item and the `api_server` exposure.
  - It adds:
    - the take-over redesign (~0-1 day, 3.6: only if the Supabase take-over spike would have passed; its fallback is this same design);
    - the Data API checks that PostgREST-on-Supabase had documented (timeouts, `.schema('api')`, transaction behaviour; ~0.5 day);
    - the `gladi` step (~0.5 day);
    - the Safari same-site proxy on Cloudflare Pages, production hosting moved there, trusted domains (~1-2 days, now required);
    - the full-object Data API settings step and the protected-branch housekeeping (~0.5 day).
  - **Net about +2 to +4 days** against the Supabase plan, whose margin was already about zero. Any overrun goes to the cut list (Pembelian slips first), as before.
- **Deciding spikes, all on the free practice project, by Sun 13 Dec:**
  - (1) **through the Cloudflare same-site proxy**: iOS Safari sign-in stays signed in for 24 h on the cashiers' actual phones, and the owner's admin calls work on iPhone Safari and on Chrome with third-party cookies blocked (plain cross-site sign-in is expected to fail);
  - (2) the admin user's JWT `role` claim;
  - (3) `auth.user_id()` inside SECURITY DEFINER via the real Data API;
  - (4) refusal rows commit, escaped errors roll back;
  - (5) the function-level `statement_timeout` is honoured;
  - (6) sign-up off really refuses;
  - (7) `neondb_owner` can create the BYPASSRLS backup login;
  - (8) the cold-start time from the shop's connection.

  If (1) or (2) fails without a cheap fix, **Supabase stays the plan**.

| Risk | Likelihood / impact | Mitigation |
|---|---|---|
| iOS Safari blocks the auth cookie | **High** (without proxy) / high for iPhone users | Same-site proxy planned from the start (2.7); spike (1) tests it; shared-domain option second; counter PC unaffected |
| Leaked production key unprotects `main` and destroys data inside the project | Low / high | Key only in GitHub `produksi`; `sehat-produksi` alert on protection/restore-window changes; copies in Indonesia; deleted-project recovery 7 days |
| 0.25 CU too small (load test) | Medium / medium (cost) | (a2) autoscale 0.25-1 CU; at 0.5 CU always on Neon is dearer than Supabase |
| Spending-notification suspension ships | Low-medium / high on a selling day | Re-check at each review; threshold well above the always-on figure |
| PG major upgrade = new project (~2030) | Certain within 8 years / medium | Plan 2-4 developer days; devices sign in again |
| Launch: no SLA, billing-only support | Certain / medium | Paper notas; status page; Scale upgrade available with one click (compute price ×2.09; Standard support, SLA on compute only) |
| Neon/Databricks product churn (the Auth rewrite in 2026, SDK renamed in Oct 2026, Azure regions withdrawn) | Medium / medium | Pin versions; the core is plain Postgres + PostgREST-shaped HTTP; the copy in Indonesia; exit = any PostgREST host or self-hosted PostgREST + Better Auth (both open source) |
| Data API undocumented limits (timeouts, rate limits) | Medium / low | Spikes (4), (5); `serentak.mjs`/`beban.mjs` on empty production |
| Metered bill, no hard cap | Low / low | Fixed compute size; USD 30 alert; daily usage line |
| A night-time leak keeps the compute awake | Medium / low (+USD ~10/month at most) | The awake-hours line in `sehat-produksi`; the ping does not touch the DB |
| `*.neon.tech` blocked by an ISP | Low (no reports found) / high | Same as Supabase: ISP test in job 3, paper notas, VPN on the counter card |
| Data in Singapore; the consultant says no | Medium / medium | Identical to the Supabase plan 7.3-7.4 |

---

## Unconfirmed facts collected

1. Whether iOS Safari keeps the Managed Better Auth session for an app on another site (cookie `SameSite=None` on the Neon auth domain). Checked by spike (1) on the cashiers' phones. Fallback 2.7.
2. Whether an admin user's JWT carries `"role": "authenticated"`. Checked by spike (2). The fallback is pipeline-made accounts.
3. Whether `auth.user_id()` returns the caller inside a SECURITY DEFINER function under the real Data API in JWK mode. Checked by spike (3). It was proved only with the fallback-mode stand-in.
4. Data API transaction behaviour, isolation level, function-level `statement_timeout`, role settings, timeouts, rate limits, and whether query strings are logged. Checked by spikes (4) and (5) and by `serentak.mjs`.
5. Whether `@neon/neon-js` 0.10.2 supports `.schema('api').rpc()`. Checked on the first practice call. The fallback is `@neon/postgrest-js` or `fetch`.
6. That sign-up off (`--disable-sign-up`) refuses `signUp.email`. One doc page still says "coming soon". Checked by spike (6).
7. Whether `neon neon-auth user create` can set a password, and whether Better Auth accepts `.invalid` e-mail addresses.
8. The session lifetime and inactivity timeout of Managed Better Auth (no setting found).
9. Whether `neondb_owner` on Neon can `CREATE ROLE … BYPASSRLS` and grant SELECT on `neon_auth`. Checked by spike (7).
10. Whether the Console/API "Reset password" works for SQL-created roles (`pos_cadangan`, `pos_fungsi`).
11. Whether Function environment variables (the peppers) can be read back in the Console/API.
12. Which request header carries the client IP in front of Neon Functions, and whether the 100-concurrency limit is per account or per organization.
13. Whether the injected `DATABASE_URL` uses `neondb_owner` (assumed; overridden anyway).
14. Cold-start time (compute + Data API + Function) from the shop's ISPs. Checked by spike (8) / job 3.
15. Whether Neon's Data API advisors can run from the pipeline (CLI/API command).
16. A local Data API for `periksa.yml` (none documented; the stand-in shim is used).
17. What happens on a declined card (grace period, suspension). Read in the Platform Terms once `neon.com` is reachable.
18. Neon's Indonesian PPN handling, and who invoices (Neon, LLC vs a Databricks entity). Consultant Q3; Platform Terms.
19. The consumption API fields for the daily awake-hours and egress line.
20. GitHub plan facts, the same as Supabase [U] #10 (job 2 hard stop).

**Proof files:** `/tmp/claude-0/s/762637706252/scratchpad/neon/proof/run-proof.sh` and `proof/sql/00_neon_shim.sql`, `10_schema.sql`, `20_hak.sql`, `30_tests.sql` and `40_later.sql`. The output is `proof/out/results.txt`: 24 checks, 0 failed. The cluster at `/var/lib/postgresql/16/neon-proof` (port 54332) is stopped.
