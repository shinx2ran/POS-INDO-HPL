# Neon facts (read 2026-12-06)

Scope: hosted Neon facts the cashier/stock/tax app depends on. Not legal or tax advice. Nothing was signed up for and no keys were created.

## Sources and how they were read

- **Main source: Neon's official docs repo**, `github.com/neondatabase/website`, `content/docs` and `content/changelog`, at commit `98928993d39bf421dc504b55b8c4be18816dbc46` (committed 2026-12-05). Cloned 2026-12-06. Local copy: `/tmp/claude-0/s/762637706252/scratchpad/neon/src/website/content/`. Each page's `updatedOn` date is given below. Doc paths map to `https://neon.com/docs/<path without .md>`.
- **neon.com, neonstatus.com and pajak.go.id do not resolve from this session** (proxy 403 / ENOTFOUND). So the live pricing page, Platform Terms/MSA, status history and the DJP PMSE list were **not** read directly. To read them, `neon.com`, `neonstatus.com` and `www.pajak.go.id` must be allowed in the session's network settings.
- npm registry (`registry.npmjs.org`), read 2026-12-06, for SDK versions.
- Web search (2026-12-06) for incidents, ISP blocks and tax. Search summaries are second-hand and marked as such.

Confidence: **High** = stated on an official doc page at the commit above. **Medium** = official but indirect, or inferred from documented PostgREST/Better Auth behaviour. **Low** = third-party or search summary only, or not found.

Exchange rate used for rupiah (same as the Supabase fact sheet): Rp 18,100/USD x 1.11 PPN = **Rp 20,091 per USD**, *if* PPN is charged (see 2.10).

---

## 1. Company, ownership, regions

| Fact | Source (updatedOn) | Conf. |
|---|---|---|
| **Neon joined Databricks in May 2025** (acquisition). The Neon storage/compute design is now branded **"Lakebase Postgres"** and is sold in two places: on Neon (developer/startup product) and inside Databricks ("Lakebase"). "Same infrastructure, same technology, same core feature set." | `introduction/neon-and-lakebase.md` (2026-08-03); changelog `2026-01-02.md` | High |
| **Product changes since then:** Neon grew from "serverless Postgres" into a "backend": Managed Better Auth, Data API, Object Storage, **Neon Functions** (server code), AI Gateway, Realtime (beta). Declared **GA on 2026-09-18** ("The Neon backend is generally available"). Electric (sync engine) joined Neon at Databricks (Aug 2026). Support replies now come from `help@databricks.com`. | changelog `2026-09-18.md`, `2026-08-14.md`, `2025-11-28.md` | High |
| **Plan/price changes since the acquisition:** usage-based Launch/Scale plans introduced Aug 2025 (with a USD 5 minimum). Compute price cut on 2025-11-07: Launch USD 0.14 to **0.106**/CU-hour, Scale USD 0.26 to **0.222**. **USD 5 monthly minimum removed 2025-12-12** ("if you use $3 one month, that's the bill"). Egress cut from USD 0.10 to 0.09/GB. Free plan grew to 100 projects and 1 GB per project. AWS Marketplace billing deprecated (2026-06). | changelog `2025-08-15`, `2025-11-07`, `2025-12-12`; `introduction/roadmap.md` (2026-12-05); `introduction/billing-aws-marketplace.md` (2026-06-05) | High |
| **Contracting entity: "Neon, LLC."** (named in the SLA as the party to the Agreement). The current Platform Terms/MSA could not be read (neon.com blocked). | `legal/sla.md` (2026-10-23) | Medium |
| **AWS regions (8):** us-east-1 (N. Virginia), us-east-2 (Ohio), us-west-2 (Oregon), eu-central-1 (Frankfurt), eu-west-2 (London), **ap-southeast-1 (Singapore)**, ap-southeast-2 (Sydney), sa-east-1 (São Paulo). | `introduction/regions.md` (2026-11-21) | High |
| **Azure: deprecated.** You can no longer create projects in azure-eastus2, azure-westus3 or azure-gwc. Neon itself now runs on AWS only, with no GCP. | `shared-content/azure-regions-deprecation.md`; `neon-and-lakebase.md` | High |
| **Indonesia/Jakarta: no region.** Singapore is the nearest. The roadmap says "More regions for paid plans" with no list or date. | `regions.md`; `roadmap.md` | High |
| **Singapore has every product:** Postgres, Managed Better Auth, Object Storage, Functions, AI Gateway and Realtime. Oregon, London, Sydney and São Paulo have only Postgres and Auth. | `regions.md` product table | High |
| **Region cannot be changed later.** "Region is fixed when the project is created." To move, create a new project and migrate (dump/restore or logical replication). | `regions.md` | High |

## 2. Plans and prices (USD)

Plan names: **Free, Launch, Scale** (plus an Agent plan for platforms, not relevant). Source for this section: `introduction/plans.md` (updatedOn 2026-12-01), unless stated. Confidence High unless marked.

| Item | Free | Launch | Scale |
|---|---|---|---|
| Monthly minimum | USD 0 | **none**, pay for use (invoices under USD 0.50 are not collected) | none |
| Compute | 100 CU-hours/project/month (= 0.25 CU for 400 h), then suspended until next month | **USD 0.106/CU-hour** | **USD 0.222/CU-hour** |
| Max size | autoscale to 2 CU | autoscale to 16 CU | 16 CU autoscale; fixed up to 56 CU |
| Scale to zero | after 5 min, **cannot be disabled** | after 5 min, **can be disabled** (always on) | 1 min to always on, configurable |
| Storage | 1 GB/project, 20 GB total | **USD 0.35/GB-month**, unlimited | same |
| Projects | 100 | 100 | 1,000 |
| Branches/project incl. | 10 | 10 (extra USD 1.50/branch-month, max 5,000) | 25 |
| Instant restore (PITR) history window | up to **6 h**, max 1 GB of changes, free | up to **7 days**, **USD 0.20/GB-month** of change history (default window 1 day) | up to **30 days**, USD 0.20/GB-month |
| Snapshots | 1 manual | 100 manual + scheduled daily/weekly/monthly; **USD 0.09/GB-month** | same |
| Public egress | 5 GB/project | 500 GB/project, then USD 0.09/GB | same |
| Managed Better Auth | 60k MAU/project | 1M MAU/project | 1M MAU/project |
| Data API | no separate charge (uses compute + egress) | same | same |
| Functions | 10 active + 400 waiting capacity-hours + 1M invocations/project | USD 0.10 active / 0.025 waiting per capacity-hour, USD 0.60/M invocations | USD 0.12 / 0.03, USD 0.60/M |
| Protected branches | no | **2/project** | 5/project |
| Spending notifications | no | yes | yes |
| Uptime SLA | no | **no** | yes (99.95%) |
| Support | community (Discord) | **billing tickets only** | standard tickets for any issue |
| Monitoring retention | 1 day | 3 days | 14 days |
| Compliance (SOC 2, ISO, HIPAA), IP Allow, Private Networking | no | no | yes |

**Cold start:** a sleeping compute "reactivates automatically within a few hundred milliseconds" on the next query. It can take "slightly longer" if the project has been idle for over 7 days. Sources: `introduction/scale-to-zero.md` (2026-11-04), `compute-lifecycle.md` (2026-09-16). Confidence: High (vendor claim). Real latency from Indonesia to Singapore adds to this.

**Worked costs for this shop** (my arithmetic from the rates above. 730 h/month. Rupiah uses x 20,091 and assumes 11% PPN):

| Scenario | CU-hours | Launch USD | Launch Rp | Scale USD |
|---|---|---|---|---|
| Always on, 0.25 CU (1 GB RAM) | 182.5 | **19.34** | **388,660** | 40.52 |
| Always on, 0.5 CU (2 GB RAM) | 365 | 38.69 | 777,321 | 81.03 |
| Sleeps, awake ~8 h x 30 days at 0.25 CU | 60 | 6.36 | 127,779 | 13.32 |
| Sleeps, awake ~14 h x 31 days at 0.25 CU | 108.5 | 11.50 | 231,067 | 24.09 |

Add roughly: storage of ~1-2 GB = USD 0.35-0.70. A 7-day instant-restore history of perhaps 0.5-2 GB of changes = USD 0.10-0.40. Daily snapshots = USD 0.09/GB-month (incremental after the first). Every query wakes the compute, including PIN checks, phone polling, pg_cron and logical replication, and it then stays awake at least 5 more minutes. A replication subscriber keeps it awake permanently (see 7). So the "sleeps" rows hold only if nothing polls the database outside shop hours. Confidence: High for the rates, Medium for the usage assumptions.

**2.1 Spend limits.** There is **no hard dollar cap yet**: "Spend limits" is listed under "What's coming". Today Launch and Scale have **spending notifications** (email at 80% and 100% of a USD threshold set by the org). Projects keep running and charges continue. Per-project **consumption quotas** (compute, storage, transfer) can suspend computes, set through the API. `introduction/spending-notifications.md` (2026-12-01), `roadmap.md`. High.

**2.2 Payment.** Billing runs on **Stripe**. "Charges are applied to your card on the first day of the month", with a manual "Pay invoice" fallback. Invoices are in USD. No bank transfer or other local method is documented. AWS Marketplace is no longer available for self-serve plans. `introduction/manage-billing.md` (2026-11-19). High for card, Medium that card is the only method.

**2.3 Tax ID and billing details.** Company name, address, country and **"VAT or tax ID"** can be edited at any time under Billing > Payment info. The change applies to future invoices only, and past invoices are not reissued. Nothing says a tax ID is required at signup. Signup is by Google, GitHub, Microsoft, ChatGPT or email login. `manage-billing.md`; `roadmap.md`. High that it is editable, Medium that it is optional at signup.

**2.4 Taxes (VAT/GST/PPN).** **Not documented** in the docs repo. The Neon docs do not say whether Neon adds VAT/GST. A web search found only an older ("previous") Neon MSA: fees are in USD, due within 30 days, and the customer bears withholding taxes. I found no evidence that Neon, LLC or Databricks is a designated **pemungut PPN PMSE**: DJP had 280 collectors by end-Sept 2026, and no search result named Neon. Per a DDTC Q&A, PPN on foreign digital services can still be due through self-assessment when the seller is not a collector. This is the same open question as for Supabase. Low (not verified). **Ask the tax consultant**, and read neon.com/platform-terms once the site is allowed.

## 3. Calling PL/pgSQL from the browser securely

| Fact | Source (updatedOn) | Conf. |
|---|---|---|
| **Neon Data API** is a **PostgREST-compatible** HTTP API ("fully compatible with PostgREST"). It was rebuilt in Rust in Oct 2025 "while maintaining 100% PostgREST compatibility". It is meant for **browsers**, edge and serverless. URL form: `https://ep-….apirest.<region>.aws.neon.tech/<db>/rest/v1`. | `data-api/overview.md` (2026-11-12); changelog `2025-10-03` | High |
| **Status:** early access May 2025, then open beta June 2025, then listed as part of **"The Neon backend is generally available" (2026-09-18)**. The Data API pages carry no beta label. Caveat: no stand-alone "Data API GA" note, and it is **not HIPAA-covered** yet. | changelog `2026-09-18`, `2025-05-16`; `data-api/overview.md` | Medium-High |
| **Calling routines:** `client.rpc('function_name', {…})` in the JS SDK, i.e. PostgREST `POST /rpc/<fn>`. Neon's docs show "a function with security rules, accessible via RPC". | `data-api/get-started.md`; `reference/javascript-sdk.md` (2026-12-01) | High |
| **Auth model:** **any JWT issuer with a JWKS URL.** Documented examples: Managed Better Auth (zero setup), Auth0, Clerk, Cognito, Azure AD, Descope, Firebase/GCP, Google Identity, Keycloak, PropelAuth, Stack Auth, Stytch, SuperTokens, WorkOS. An optional `aud` check is available. The API runs `SET ROLE` to the JWT's **`role` claim** (`authenticated`, or a custom role granted to `authenticator`). With no role claim it uses `anonymous`, which has no grants by default. | `data-api/access-control.md` (2026-11-28); `custom-authentication-providers.md` (2026-10-30) | High |
| **"The Data API has no permission layer of its own"**: access is entirely Postgres GRANTs + RLS. **User id in SQL: `auth.user_id()`** returns the JWT `sub` (text). It comes from the `pg_session_jwt` extension (0.5.0, PG14-18, not PG19 yet). | `access-control.md`; `extensions/pg-extensions.md` | High |
| **Settings:** exposed schemas (default `public`), extra search path, anonymous role, max rows, JWT role claim key, JWT cache lifetime, **CORS allowed origins (default: any)**, OpenAPI (off), Server-Timing. Enabled **per branch per database**, so a practice branch gets its own URL. | `data-api/manage.md` | High |
| **Transaction per call:** not stated on Neon pages. By PostgREST compatibility, each request is one transaction: `POST /rpc` is read-write and `GET` is read-only, and a raised exception rolls the call back. | inferred from PostgREST compatibility | Medium |
| **Timeouts / rate limits for the Data API:** **not documented**. Presumably the role's `statement_timeout` applies (Postgres behaviour). | not found | Low |
| **Library:** `@neon/neon-js` **0.10.2** (published 2026-10-30, package created 2026-10-26) and `@neon/postgrest-js` 0.3.0. They replace `@neondatabase/neon-js`, whose last tag was `0.9.0-beta` (2026-10-21). So the client library is **still 0.x**, though no longer tagged beta. | npm registry, read 2026-12-06; changelog `2026-10-30` | High |
| **Serverless driver** `@neondatabase/serverless` **1.2.2** (GA since Mar 2025). HTTP mode sends one query, or one **non-interactive** `transaction([...])`, per fetch. WebSocket `Pool`/`Client` mode supports interactive transactions. It **needs a connection string with a password**. In a browser it prints "Running SQL directly from the browser can have security implications". So it is for a **backend or Function**, not for cashier browsers. | `serverless/serverless-driver.md` (2026-11-18); npm | High |

## 4. Auth

| Fact | Source (updatedOn) | Conf. |
|---|---|---|
| **Neon Auth is now "Managed Better Auth"**, built on the open-source **Better Auth** (server 1.7.12, SDK `@neon/auth` 0.8.x). It **replaced the Stack Auth-based** version (migration guide "from legacy Stack Auth"). **GA** (roadmap: "Managed Better Auth general availability"). | `auth/about.md` (2026-12-02); `auth/roadmap.md` (2026-11-09) | High |
| Users, sessions and accounts live **in your own database, schema `neon_auth`** (`neon_auth.user`, `neon_auth.account`, …). They **branch with the data**: each branch has its own users and auth URL. | `auth/about.md`; `authentication-flow.md` | High |
| **Email + password: supported.** Also OTP, magic link, phone, OAuth (Google, GitHub, Microsoft, Apple, Discord, Vercel), JWT and Admin plugins. Organization is partial. **MFA is not yet available** ("coming soon"). | `auth/roadmap.md` | High |
| **Admin-created users:** the Admin plugin `authClient.admin.createUser`, setRole, setUserPassword, banUser, revoke sessions. The caller must be a user with the **admin** role (set in Console: Auth > Users > "Make admin"). It works only from a site that can send the HTTP-only session cookies. | `auth/guides/plugins/admin.md` | High |
| **Disabling public sign-up:** there is a "sign-up switch in your project's email and password settings" (docs: "If sign-up is disabled in your project's email and password settings…"). Magic link has `disable_sign_up`. The exact Console label was not read. | `auth/guides/webhooks.md`, `plugins/email-otp.md`, `plugins/magic-link.md` | Medium |
| **How the user id reaches SQL:** the SDK obtains a JWT (`sub` = `neon_auth.user.id`, a UUID string, `role` = `authenticated`, ~15 min life) and sends it as a Bearer token to the Data API. SQL reads it with **`auth.user_id()`**. This maps directly onto the design's "caller's user id checked inside the routine". | `auth/authentication-flow.md`; `data-api/troubleshooting.md` | High |
| **Frameworks:** Next.js, **Vite + React**, React Router and TanStack Router are supported. "Standalone frontend + separate backend" is **not yet** supported. Sessions use an **HTTP-only, SameSite=None cookie on the Neon auth domain** (`ep-….neonauth.<region>.aws.neon.tech`). Docs warn that cross-domain setups hit **Safari ITP third-party-cookie blocking**. No custom domain for the auth endpoint is documented. **Risk for iPhones**: test sign-in on iOS Safari before committing. | `auth/roadmap.md`; `authentication-flow.md`; `auth/guides/plugins/jwt.md` | Medium |
| Production checklist: custom SMTP is required for production email (the shared `auth@mail.myneon.app` is rate-limited). Set trusted domains. The shared Google OAuth is for development only. Managed Better Auth **does not work with IP Allow / Private Networking**. | `auth/production-checklist.md`; `auth/about.md` | High |
| **Other providers** work through the JWKS setting (Firebase Auth, Clerk, Auth0, etc.), provided they issue `role: authenticated` and `sub`. Better Auth can also be self-hosted (in a Neon Function) and registered as a custom provider through its JWT plugin. | `custom-authentication-providers.md`; `auth/about.md` | High |

## 5. Server-side functions (PIN check, one-time count links)

| Fact | Source (updatedOn) | Conf. |
|---|---|---|
| **Neon now HAS its own server functions: "Neon Functions"**, GA since 2026-09-18. They run **Node.js 24 (JS/TS only)** next to the branch, **available in Singapore**, get `DATABASE_URL` and `NEON_AUTH_JWKS_URL` injected, **branch with the project** (the practice branch gets its own copy and URL), support custom domains with automatic TLS, and **cron / storage triggers** that fire even at scale-to-zero. | `compute/functions/overview.md` (2026-11-27); changelog `2026-09-18` | High |
| Limits: 15-min time-to-first-byte, 2048 MiB fixed memory, microVM per isolate, **100 concurrent invocations per account** (429 above that). **Public HTTPS URL with no platform gate**: "authenticate the caller yourself". **No built-in rate limiter** is documented, so a rate limit for the public count link must be coded, e.g. a Postgres table. Idle functions are evicted (cold start). They cannot reach Postgres if IP Allow / Private Networking is on. | `functions/reference/runtime-limits.md` (2026-11-11); `functions/authentication.md` | High |
| Cost for this shop: the PIN check plus count links are a few thousand short calls a month. At USD 0.10/active capacity-hour and USD 0.60 per million invocations that is **well under USD 1/month** on Launch. The Free plan gets 10 active capacity-hours + 1M invocations per project. My estimate. | `plans.md` | Medium |
| **Postgres-only alternative:** a PIN check as a `SECURITY DEFINER` PL/pgSQL routine via the Data API (hash with `pgcrypto`, attempt counter in a table). Count links: a token-checked routine callable by the `anonymous` role (needs an anonymous JWT; Managed Better Auth issues one with `allowAnonymous: true`). The rate limit would be a table-based counter, which is weaker than an edge rate limit. | `access-control.md`; `extensions/pg-extensions.md` | Medium |
| **pg_cron** 1.6 is available, but it "runs only while the compute is active" and Neon recommends scheduled Function Triggers instead. | `extensions/pg_cron.md` | High |
| External hosts (Cloudflare Workers, Vercel, Netlify, Deno Deploy) were **not researched here**: Neon Functions in Singapore make them optional. Neon docs have guides for Cloudflare Workers/Hyperdrive, Vercel and Netlify Functions. | `guides/*` | n/a |

## 6. Branching, migrations, CI, protecting production

| Fact | Source (updatedOn) | Conf. |
|---|---|---|
| Branches are **copy-on-write**: created in seconds and they cost nothing until they diverge. Child-branch storage is billed as min(changes since creation, logical size). | `neon-and-lakebase.md`; `plans.md` | High |
| **Practice copy as a child branch of production: yes.** It has its own compute (billed, can sleep), its own Data API URL, its own auth users, and its own Functions. **Reset from parent** overwrites the child with the parent's latest data instantly, with no backup kept. Root branches cannot be reset. Branches can **expire** automatically (TTL up to 30 days). | `guides/reset-from-parent.md` (2026-11-14); changelog `2025-08-15` | High |
| **Schema-only branches** copy structure with no rows. **Anonymized branches** use PostgreSQL Anonymizer (`anon` 2.5.1, not on PG19) with masking rules through the API. The feature is marked **beta**, and anonymized branches cannot be restored. | `guides/branching-schema-only.md` (2026-11-10); `workflows/data-anonymization*.md` (2026-11-10) | High |
| **Protected branches** (Launch: 2/project, Scale: 5): the branch cannot be deleted, reset or archived, and child branches get **new role passwords** automatically. `neon deploy` asks before applying to a protected branch and stops in CI unless a flag is passed. | `guides/protected-branches.md` (2026-11-12); `functions/deploy.md` | High |
| **Official GitHub Actions:** `neondatabase/create-branch-action@v6`, `delete-branch-action@v3`, reset-branch action, schema-diff action (posts a PR comment). The **GitHub integration** sets `NEON_API_KEY`/`NEON_PROJECT_ID` secrets. Migrations use any tool (Flyway, Liquibase, Prisma, Drizzle, plain SQL through psql) over the **direct** (non-pooled) connection. New: `neon.ts` config + `neon deploy` / `neon config plan`. Official Terraform provider (beta). | `guides/branching-github-actions.md` (2026-12-01); `roadmap.md` | High |
| Owner-click approval for production releases is **not a Neon feature**. It comes from GitHub Environments with required reviewers (GitHub side), plus the protected branch. | inference | Medium |
| Project permissions: org roles Admin/Editor/Viewer/Collaborator and per-project Viewer/Editor/Admin. Org-wide 2FA can be required. Passkeys are supported. | `roadmap.md` | High |

## 7. Backups and export

| Fact | Source (updatedOn) | Conf. |
|---|---|---|
| **Instant restore (PITR)** restores a branch to any timestamp or LSN inside the history window. It overwrites all databases on that branch and **automatically creates a backup branch** to undo. **Time Travel Assist** runs read-only queries at a past point first. Windows: Free 6 h, Launch **≤7 days**, Scale ≤30 days. Billed USD 0.20/GB-month of WAL history (root branches only). | `postgres/backup-restore/branch-restore.md` (2026-11-06); `plans.md` | High |
| **Snapshots:** manual (Launch 100, never expire unless an expiry is set) and **scheduled daily/weekly/monthly** (paid plans, root branches only, retention 1 h to **max 35 days**). USD 0.09/GB-month, incremental after the first scheduled one. Restore from a snapshot is supported. | `guides/backup-restore.md` (2026-12-02) | High |
| Backups live **inside Neon's region** (object storage, 11 nines durability, replicated across AZs). **Exported/off-Neon backups and cross-region backups are only on the roadmap.** So own copies outside Neon are still needed. | `introduction/high-availability.md` (2026-10-23); `roadmap.md` | High |
| **pg_dump from outside: yes**, over the direct connection string. Docs include a nightly pg_dump-to-S3 GitHub Actions recipe. This can equally target a machine in Indonesia. | `postgres/backup-restore/backups.md`; `manage/backup-pg-dump-automate.md` (2026-11-04) | High |
| **Logical replication out** to any external Postgres (e.g. a PC/server in Indonesia): supported (`wal_level=logical`, publication on Neon, subscription at the destination). Enabling it is **irreversible per project and restarts computes**. **Computes stay active while a subscriber is connected**, which defeats scale-to-zero and pushes cost to the always-on rows. Inactive slots are dropped after ~40 h. The egress counts toward the 500 GB allowance. | `guides/logical-replication-postgres.md`; `logical-replication-concepts.md` | High |
| Deleted projects are recoverable for 7 days. Deleted-branch recovery is only on the roadmap. | `roadmap.md` | High |

## 8. Postgres version, extensions, pooling, IPv4

| Fact | Source (updatedOn) | Conf. |
|---|---|---|
| Postgres **14, 15, 16, 17, 18, 19**. **18 is the default**, and 19 is selectable at project creation. Minor versions update automatically on compute restart. A **major upgrade means a new project + migration** (in-place upgrade on a branch is only on the roadmap). | `postgresql/postgres-version-support.md` (2026-11-20); `roadmap.md` | High |
| Extensions: 85 listed, including **pgcrypto** 1.3/1.4, **pg_cron** 1.6, pg_session_jwt 0.5.0, anon 2.5.1, pg_stat_statements, timescaledb, pg_partman. | `extensions/pg-extensions.md` | High |
| **Connection pooling:** PgBouncer in **transaction mode**, up to 10,000 clients, via the `-pooler` hostname. SET, temp tables and SQL PREPARE do not persist. Use the direct connection for migrations, pg_dump and replication. | `connect/connection-pooling.md` | High |
| **IPv4 and IPv6 both supported** on AWS projects (no paid IPv4 add-on, unlike Supabase). | `connect/connect-from-any-app.md` | High |
| WIB dates: Postgres timezone settings are standard (`SET TIME ZONE` / `AT TIME ZONE 'Asia/Jakarta'`). Note that **SET does not persist on pooled connections**, so routines should convert explicitly. | `connection-pooling.md` + Postgres behaviour | Medium |

## 9. Reliability

| Fact | Source | Conf. |
|---|---|---|
| **SLA only on Scale** (and legacy Business): 99.95% monthly uptime of **compute endpoints only**. Credits are 10% / 15% / 20% / 80%. Claims need a ticket within 24 h. It does not cover other services (Auth, Data API, Functions). **Launch and Free have no SLA.** | `legal/sla.md` (last modified 2026-02-20) | High |
| **No compute high availability yet:** "Compute that survives a zone outage" is on the roadmap. Storage is replicated across AZs. Documented recovery: VM failure in seconds, node failure 1-2 min, AZ failure **1-10 min**. No cross-region replication. | `introduction/high-availability.md`; `roadmap.md`; `neon-and-lakebase.md` (HA "coming soon" on Neon, available on Databricks) | High |
| **Incidents 2025-26:** May-June 2025 instability (Neon blog "an apology and a recap on May-June stability": a plan regression left idle computes unable to suspend, plus IP exhaustion). 2026 status-page entries: us-east-1 connectivity ~4 h on **2026-11-13**; us-east-1 cell 6 connectivity (~1,000 projects) May 2026; us-east-1 cell 4, 12 min, 2026-03-06; us-east-2 cold-start slowdown Mar 2026. **None found for Singapore**, but the status history could not be read directly (neonstatus.com blocked). The status page now lists Data API, Auth, Object Storage, Functions and AI Gateway per region. | web search summary of isdown.app / neonstatus.com / neon.com blog (2026-12-06); changelog `2026-10-30` | Low-Medium |
| **ISP blocking:** **no reports found** of `*.neon.tech` being blocked in Indonesia or India. For contrast, Supabase's `supabase.co` was blocked by some Indian ISPs in Feb-Mar 2026. Indonesia's Kominfo forces port-53 DNS redirection, so a mistaken block would hit everyone on that ISP. Endpoints in use would be `*.aws.neon.tech` (Postgres, `apirest`, `neonauth`, `compute` Functions), `console.neon.tech`, and `neon.com`. | web search 2026-12-06 | Low (absence of evidence) |

## 10. Summary differences that matter versus the Supabase plan (for the parent)

- **Cheaper at idle, similar always-on:** Launch has no minimum. Always-on 0.25 CU ≈ USD 19.3 (Rp ~389k), against Supabase Pro USD 25 (Rp 502k). Everything is metered, so the bill varies month to month. There is no hard spend cap yet, only email alerts and API quotas.
- **PITR is affordable:** a 7-day instant restore costs cents per month, against Supabase's ~USD 100 + Small compute. Daily snapshots up to 35 days are included in pricing. Neon still keeps no copy outside its region, so own copies in Indonesia are still needed.
- **Same app model as Supabase:** PostgREST-compatible Data API + RLS + `auth.user_id()`, with Managed Better Auth (GA) or any JWKS provider, and Neon Functions in Singapore for PIN/count links. Weaker points: client SDK still 0.x (renamed Oct 2026), MFA not yet available, cross-site cookie/Safari risk, Launch has **billing-only support** and **no SLA** (Scale doubles the compute price to USD 0.222).
- **Unknowns to resolve before choosing:** Indonesian PPN/tax handling by Neon, LLC; current Platform Terms; exact sign-up-disable control; Data API timeouts/rate limits; iOS Safari login test.
