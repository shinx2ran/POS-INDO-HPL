# Cek kesehatan (health check): how to read the result

Written Mon 7 Dec 2026. Workflow `.github/workflows/periksa.yml` (display name "Cek kesehatan"), checks in `tools/cek-kesehatan/cek-kesehatan.sh`, test `tools/cek-kesehatan/uji/uji.sh` (`npm run uji:cek-kesehatan`). How the owner starts it: `docs/start-checklist.md` stage 4.

## What it does

The owner presses **Run workflow** and picks `keduanya` (both, the default), `latihan` or `produksi`. One job per project; the two jobs are independent, so a failure in one never hides the other's table. Each job signs in through the workload identity pool `github-actions`, provider `pos-indo-hpl`, as `github-deploy@<project>.iam.gserviceaccount.com` (job 2 B9 to B11, C7 to C9), and then only **reads**. The result is a table in the run's summary (the page you get by clicking the run).

It changes nothing: every call goes through one function that allows only plain `https://<name>.googleapis.com/...` addresses (no `#`, `@` or spaces) with GET, plus the two read-only POSTs Google defines (`:testIamPermissions`, `:getIamPolicy`). gcloud is used only to name the account and print a token, which is never shown. To make that token, gcloud itself makes two token-exchange POSTs (`sts.googleapis.com/v1/token` and `iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/github-deploy@<id>:generateAccessToken`); they turn the GitHub sign-in into a Google access token and change nothing in the project [Not checked against Context7]. The test proves the rest with a fake gcloud and curl.

The header line of each table names the branch and commit that ran, the event, the run attempt and the GitHub account id.

## The four results

| Result | Meaning | What to do |
|---|---|---|
| ✅ PASS | As job 2 set it up | Nothing |
| ❌ FAIL | Something to fix. The Detail names the job 2 step (A5, A6, B6, ...) | Owner: tell the agent; do not fix by guessing |
| ⚠️ CANNOT-READ | Google refused the read. The Detail is Google's own reason | Agent: see "Reads refused" below |
| ℹ️ NOTE | Information, e.g. "none yet" for the database | Nothing |

The run shows a red cross only when a row is FAIL, the sign-in failed, or the check stopped early. CANNOT-READ leaves it green with a yellow warning, because it says something about the deploy account's rights, not about the project. A reply that is not JSON (for example a proxy page) is CANNOT-READ "the reply was not JSON", never PASS or "none yet".

If the check stops half-way (cancelled, time limit, a script error), the table still shows the rows that finished, under "The check stopped early". If **Set up gcloud** fails, the summary says so in one line.

## The rows

| Row | Read (API call) | Permission it needs | In B8's roles? |
|---|---|---|---|
| Signed in as | `gcloud config get-value account` after the sign-in, then `gcloud auth print-access-token` | (sign-in itself: `roles/iam.workloadIdentityUser` on the deploy account, B11/C9) | n/a. The auth step only swaps GitHub's token at STS; borrowing the deploy account happens at `print-access-token`. If that fails, this row is FAIL with Google's keywords (e.g. `PERMISSION_DENIED iam.serviceAccounts.getAccessToken`): usually B11/C9 is missing or IAM Credentials / STS is off |
| Project name and number | GET `cloudresourcemanager.googleapis.com/v1/projects/<id>` | `resourcemanager.projects.get` | Yes: in every Firebase product role (firebasehosting.admin, firebaseauth.admin) and in firebasedataconnect.admin [Checked: firebase.google.com/docs/projects/iam/roles-predefined-product; firebase.google.com/docs/sql-connect/iam-configuration] |
| Billing (Blaze) on | GET `cloudbilling.googleapis.com/v1/projects/<id>/billingInfo` | `resourcemanager.projects.get` [Not checked: from memory of the Cloud Billing reference] | Yes, if that is the permission |
| Services from B6/C4 on | GET `serviceusage.googleapis.com/v1/projects/<number>/services?filter=state:ENABLED` | `serviceusage.services.list` | Yes: serviceusage.serviceUsageConsumer [Checked: docs.cloud.google.com/iam/docs/roles-permissions/serviceusage]. Filter syntax [Not checked] |
| Firebase added to the project. Since 25 Dec 2026 the Detail also names the **default Hosting site** from the same reply (`resources.hostingSite`), or says "not listed in the project record". Not listed is not a FAIL: `firebase deploy` then asks Hosting itself. But without a default site the release's deploy stops with "there is no Hosting site", so before a project's first release "not listed" is a reason to look in the Firebase console under Hosting | GET `firebase.googleapis.com/v1beta1/projects/<id>` | `firebase.projects.get` | Yes: every Firebase product role [Checked: roles-predefined-product] |
| Web app "kasir" (A5) | GET `firebase.googleapis.com/v1beta1/projects/<id>/webApps` | `firebase.clients.list` | Yes: every Firebase product role [Checked: roles-predefined-product; endpoint: firebase.google.com/docs/reference/firebase-management/rest] |
| Web app config readable (for the build) | GET `firebase.googleapis.com/v1beta1/projects/<id>/webApps/<appId>/config` (only when exactly one "kasir" app exists; nothing of the config is printed: PASS means project id, app id and web key are present) | `firebase.clients.get` | Yes: firebasehosting.admin and firebaseauth.admin [Checked: Context7 /websites/firebase_google roles-predefined-product]. Whether the web key also needs `apikeys.*` [Not checked]: this read shows it |
| Email/Password (A6), Email link off | GET `identitytoolkit.googleapis.com/admin/v2/projects/<id>/config` → `signIn.email.enabled`, `passwordRequired` | `firebaseauth.configs.get` | Yes: firebaseauth.admin [Checked: docs.cloud.google.com/identity-platform/docs/access-control and reference/rest/v2/Config] |
| Users cannot create their own account | the same answer → `client.permissions.disabledUserSignup` (no extra call). `true` = PASS; `false` = FAIL: anyone who has the app's web address can create an account (switch off in the Google console, Authentication, Settings, User actions). Field absent = CANNOT-READ: Google documents only what `true` means ("end users cannot sign up"), not what absence means [Checked: the API description shipped in firebase-tools]; it is probably still open, so look in the console | same | same |
| Deploy account rights (permission test) | POST `cloudresourcemanager.googleapis.com/v1/projects/<id>:testIamPermissions` (runs first, so a refused read can be compared with what the account holds) | none (tests the caller's own rights) [Checked: docs.cloud.google.com/iam/docs/testing-permissions shows the call; "needs no permission" Not checked] | n/a |
| firebase deploy permission check | same call: the 29 permissions `firebase deploy` tests on itself for hosting, functions and dataconnect, and stops if any is missing | n/a | Yes, all, per the IAM role dataset (secondary). FAIL lists the missing ones. [Checked: firebase-tools 15.38.1 source, `lib/requirePermissions.js` BASE_PERMISSIONS and `lib/deploy/index.js` TARGET_PERMISSIONS] |
| Deploy account roles = B8/C6 | POST `.../v1/projects/<id>:getIamPolicy` (only the deploy account's own roles are taken; no other member is printed). PASS = the 12 roles of B8, with or without `roles/secretmanager.viewer` (release guide Part 1 block 3; accepted since 25 Dec 2026: until then that role was reported as extra and the run ended red on a project where Part 1 was done). Any other role beyond B8 = FAIL | `resourcemanager.projects.getIamPolicy` | Probably yes: the IAM role dataset (secondary) lists it in `roles/cloudfunctions.admin`; not in the Firebase product roles nor firebasedataconnect.admin [Checked]; the Context7 IAM page did not list cloudfunctions.admin's permissions [Not checked there]. So this row is most likely PASS or FAIL, and it is the authoritative role check. If it is CANNOT-READ, the permission-test row answers the same question |
| Functions runtime account pos-fungsi (NOTE) | GET `iam.googleapis.com/v1/projects/<id>/serviceAccounts/pos-fungsi%40<id>.iam.gserviceaccount.com`: 404 = "not created yet (B8a/C6a)" | `iam.serviceAccounts.get` | Yes: iam.serviceAccountUser (dataset, secondary) |
| pos-fungsi roles; build account's `cloudbuild.builds.builder` (NOTE) | from the role list already read: role names of `pos-fungsi@…` and `<number>-compute@developer.gserviceaccount.com` only | (same as the role list) | NOTE only, never FAIL (docs/notes/gcp-organization-plan.md, B8a/C6a) |
| SQL Connect (Data Connect) service | GET `firebasedataconnect.googleapis.com/v1/projects/<id>/locations/-/services` (falls back to `asia-southeast2`) | `firebasedataconnect.services.list` | Yes: firebasedataconnect.admin [Checked: firebase.google.com/docs/reference/sql-connect/rest]. `-` for all locations [Checked for the SQL Connect MCP tool only] |
| Cloud SQL instance | GET `sqladmin.googleapis.com/v1/projects/<id>/instances` | `cloudsql.instances.list` | Yes: cloudsql.admin [Not checked in detail: the role "provides full control of Cloud SQL resources"] |
| Database backups; point-in-time recovery; deletion protection; backups stored in Jakarta | from the same Cloud SQL answer (no extra call), for `pos-instance` only. **Production:** FAIL for each one that is not on or weaker than the release demands (7 backups, 7 days of logs, backups kept after a deletion), or when the backups are stored outside `asia-southeast2`; one NOTE while there is no instance. The fix is a production release: its step "Database instance" switches them on (`tools/rilis.mjs`, `setelanKurang`). **Practice:** one NOTE, "off on purpose", because backups would end the free trial; a NOTE too if they are on | same | same |
| Newest good database backup (production) | GET `sqladmin.googleapis.com/v1/projects/ID/backups` | PASS when `pos-instance` has a SUCCESSFUL backup of the last 48 hours; NOTE on the database's first two days; else FAIL. Not PASS on a refused read | same | same |
| Restore-drill copy left behind | from the Cloud SQL answer | FAIL when an instance `uji-pulih-*` exists; no row otherwise. An instance that is not RUNNABLE is a FAIL too, and an answer with a warning (a region was unreachable) is CANNOT-READ | same | same |
| Region is Jakarta | from the two rows above | | |

Before stage 5 the SQL Connect and Cloud SQL rows say **"none yet"** (NOTE). That is expected, not a failure. Once they exist, the region row becomes PASS when both are in `asia-southeast2` and FAIL otherwise.

## The permission test

One `testIamPermissions` call asks Google which of these the deploy account holds (details in the collapsed part of the summary):

- one sample permission per B8 role (e.g. `firebasehosting.sites.update` for firebasehosting.admin, `cloudsql.users.create` for cloudsql.admin, `iam.serviceAccounts.actAs` for iam.serviceAccountUser). All held → PASS. Some samples are also in other roles (cloudfunctions.admin contains Cloud Run permissions [Checked: roles-permissions/run]), so this shows "at least these rights", not the exact role list;
- six permissions it must **not** hold (`resourcemanager.projects.setIamPolicy`, `resourcemanager.projects.delete`, `iam.serviceAccountKeys.create`, `serviceusage.services.enable`, `firebase.clients.create`, `secretmanager.versions.access`, the last because it could read the PIN and link peppers and the assistant key). Any held → FAIL "MORE than B8";
- the 29 permissions `firebase deploy` checks for (row "firebase deploy permission check"): all held → PASS;
- the permission each read above needs (shown in the details);
- the permissions the release pipeline will need beyond that (see the next section but one).

`run.services.setIamPolicy`, the sample for run.admin, is also in cloudfunctions.admin: the test cannot tell a missing run.admin. The role-list row is the authoritative check.

If Google does not know one of the permission names, the call is repeated one permission at a time and the unknown name is listed. That fallback stops after 3 network errors in a row or 4 minutes, so the job's 10-minute limit is never reached; each call waits at most 10 s to connect and 20 s in all.

## Reads refused for lack of a role

This section lists every read of this check that Google refused for lack of a permission (HTTP 403 `PERMISSION_DENIED` with no reason or `IAM_PERMISSION_DENIED`), with the permission it needs and Google's message. Not listed here, only shown in their row: an API switched off (`SERVICE_DISABLED`), any other 403 reason (`BILLING_DISABLED`, `USER_PROJECT_DENIED`, `ACCESS_TOKEN_SCOPE_INSUFFICIENT`, ... shown as "not a missing role"), HTTP 401 ("sign-in problem"), and a read refused although the permission test shows its permission is held (then our guess of the permission is wrong; tell the agent). The billing read's permission is [Not checked], so that last case is most likely there.

Expected on the first run: no read refused.

## Permissions the release pipeline will need but the deploy account lacks

A visible section (not folded), with a yellow warning when it is not empty. It is the answer to "are B8's roles enough for the release pipeline?". Expected on the first run, in both projects:

| Permission | Why the pipeline needs it | Fix (owner, Cloud Shell, prepared by the agent) |
|---|---|---|
| `secretmanager.versions.get` | `firebase deploy` checks each function secret (PEPPER_PIN, PEPPER_TAUTAN, ANTHROPIC_API_KEY) has a version (`lib/deploy/functions/validate.js`, getSecretVersion "latest") | `roles/secretmanager.viewer` for github-deploy (B8a/C6a) |
| `secretmanager.secrets.get` | reads each secret | same role |
| `secretmanager.secrets.getIamPolicy` | reads each secret's access list (`lib/deploy/functions/ensure.js` → `secretManager.checkServiceAgentRole`) | same role; and the owner pre-grants `roles/secretmanager.secretAccessor` on each pepper to `pos-fungsi`, so firebase-tools never needs `secrets.setIamPolicy` |

[Checked: firebase-tools 15.38.1 source in node_modules; no B8 role holds secretmanager.* per the IAM role dataset and Context7 /websites/cloud_google_iam.] Also on the list, expected to be held: `cloudsql.instances.login` (terapkan-sql `--cloud`, IAM database login) and `cloudbuild.builds.get`.

If an event-triggered function (pubsub, storage, eventarc, firestore, alerts) is ever added, its first deploy needs `resourcemanager.projects.setIamPolicy`, which the deploy account must not get: the owner pre-grants the service-agent bindings instead (firebase-tools `lib/deploy/functions/checkIam.js`, ensureBindings; a failed getIamPolicy there only warns, the setIamPolicy that follows throws). Callable, HTTPS and scheduled functions do not need this.

## Production

Production accepts only a run that the owner started with **Run workflow**, as the first attempt (C3's rule: `event_name == 'workflow_dispatch'`, `actor_id == '6465917'`, `run_attempt == '1'`). The production job checks this first and stops with a clear message instead of a confusing sign-in error. It also stops when "Use workflow from" was set to a branch other than the default one (Google's rule does not check the branch yet; see below). **If production says the sign-in was refused: did you press Re-run? Press Run workflow again instead.** The practice job has no such rule.

Simple rule for the owner: **never press Re-run, always press Run workflow.** (Strictly, "Re-run failed jobs" is harmless when only practice failed, but "Re-run all jobs" on a keduanya run turns production red with the refusal message.)

Open point for the agent (deferred, owner action): neither the C3 nor the B3 rule tests `assertion.ref`. Any branch's version of a workflow can act as github-deploy in practice, and in production when the owner starts it from that branch. When the default branch is settled, add `&& assertion.ref == 'refs/heads/<default branch>'` to the production rule (`gcloud iam workload-identity-pools providers update-oidc`), and never rename that branch afterwards without updating the rule.

## Running it locally (agent)

- `bash tools/cek-kesehatan/cek-kesehatan.sh --label latihan --project-id indo-hpl-pos-latihan --project-number 438077257381 --dry-run` prints every call it would make and calls nothing (the web app config read is not listed: its address needs the app id from the web app list).
- With `--local` (and `--user-project` if an API asks for a quota project) it runs with your own gcloud sign-in; the identity row then does not print the account name, and the permission test shows your rights, not the deploy account's.
- `npm run uji:cek-kesehatan` runs the test (145 checks: only reads, the database safety and newest-backup rows and the sign-up row, token never shown, CANNOT-READ reporting and which refusals count as a missing role, replies that are not JSON, table rendering, dry run, 13 refused write or foreign calls, the token-refused reason, the firebase deploy permission check, a check stopped half-way, and a static check that gcloud is called only for the three read commands).
