# Cek kesehatan (health check): how to read the result

Written Mon 7 Dec 2026. Workflow `.github/workflows/periksa.yml` (display name "Cek kesehatan"), checks in `tools/cek-kesehatan/cek-kesehatan.sh`, test `tools/cek-kesehatan/uji/uji.sh` (`npm run uji:cek-kesehatan`). How the owner starts it: `docs/start-checklist.md` stage 4.

## What it does

The owner presses **Run workflow** and picks `keduanya` (both, the default), `latihan` or `produksi`. One job per project; the two jobs are independent, so a failure in one never hides the other's table. Each job signs in through the workload identity pool `github-actions`, provider `pos-indo-hpl`, as `github-deploy@<project>.iam.gserviceaccount.com` (job 2 B9 to B11, C7 to C9), and then only **reads**. The result is a table in the run's summary (the page you get by clicking the run).

It changes nothing: every call goes through one function that allows only GET, plus the two read-only POSTs Google defines (`:testIamPermissions`, `:getIamPolicy`). gcloud is used only to name the account and print a token, which is never shown. The test proves both with a fake gcloud and curl.

## The four results

| Result | Meaning | What to do |
|---|---|---|
| ✅ PASS | As job 2 set it up | Nothing |
| ❌ FAIL | Something to fix. The Detail names the job 2 step (A5, A6, B6, ...) | Owner: tell the agent; do not fix by guessing |
| ⚠️ CANNOT-READ | Google refused the read. The Detail is Google's own reason | Agent: see "Reads refused" below |
| ℹ️ NOTE | Information, e.g. "none yet" for the database | Nothing |

The run shows a red cross only when a row is FAIL (or the sign-in failed). CANNOT-READ leaves it green with a yellow warning, because it says something about the deploy account's rights, not about the project.

## The rows

| Row | Read (API call) | Permission it needs | In B8's roles? |
|---|---|---|---|
| Signed in as | `gcloud config get-value account` after the sign-in | (sign-in itself: `roles/iam.workloadIdentityUser` on the deploy account, B11/C9) | n/a |
| Project name and number | GET `cloudresourcemanager.googleapis.com/v1/projects/<id>` | `resourcemanager.projects.get` | Yes: in every Firebase product role (firebasehosting.admin, firebaseauth.admin) and in firebasedataconnect.admin [Checked: firebase.google.com/docs/projects/iam/roles-predefined-product; firebase.google.com/docs/sql-connect/iam-configuration] |
| Billing (Blaze) on | GET `cloudbilling.googleapis.com/v1/projects/<id>/billingInfo` | `resourcemanager.projects.get` [Not checked: from memory of the Cloud Billing reference] | Yes, if that is the permission |
| Services from B6/C4 on | GET `serviceusage.googleapis.com/v1/projects/<number>/services?filter=state:ENABLED` | `serviceusage.services.list` | Yes: serviceusage.serviceUsageConsumer [Checked: docs.cloud.google.com/iam/docs/roles-permissions/serviceusage]. Filter syntax [Not checked] |
| Firebase added to the project | GET `firebase.googleapis.com/v1beta1/projects/<id>` | `firebase.projects.get` | Yes: every Firebase product role [Checked: roles-predefined-product] |
| Web app "kasir" (A5) | GET `firebase.googleapis.com/v1beta1/projects/<id>/webApps` | `firebase.clients.list` | Yes: every Firebase product role [Checked: roles-predefined-product; endpoint: firebase.google.com/docs/reference/firebase-management/rest] |
| Email/Password (A6), Email link off | GET `identitytoolkit.googleapis.com/admin/v2/projects/<id>/config` → `signIn.email.enabled`, `passwordRequired` | `firebaseauth.configs.get` | Yes: firebaseauth.admin [Checked: docs.cloud.google.com/identity-platform/docs/access-control and reference/rest/v2/Config] |
| Deploy account rights (permission test) | POST `cloudresourcemanager.googleapis.com/v1/projects/<id>:testIamPermissions` | none (tests the caller's own rights) [Checked: docs.cloud.google.com/iam/docs/testing-permissions shows the call; "needs no permission" Not checked] | n/a |
| Deploy account roles = B8/C6 | POST `.../v1/projects/<id>:getIamPolicy` (only the deploy account's own roles are taken; no other member is printed) | `resourcemanager.projects.getIamPolicy` | **Probably not**: not in the Firebase product roles nor in firebasedataconnect.admin [Checked]; the other B8 roles [Not checked]. Expected CANNOT-READ; the permission-test row answers the same question |
| SQL Connect (Data Connect) service | GET `firebasedataconnect.googleapis.com/v1/projects/<id>/locations/-/services` (falls back to `asia-southeast2`) | `firebasedataconnect.services.list` | Yes: firebasedataconnect.admin [Checked: firebase.google.com/docs/reference/sql-connect/rest]. `-` for all locations [Checked for the SQL Connect MCP tool only] |
| Cloud SQL instance | GET `sqladmin.googleapis.com/v1/projects/<id>/instances` | `cloudsql.instances.list` | Yes: cloudsql.admin [Not checked in detail: the role "provides full control of Cloud SQL resources"] |
| Region is Jakarta | from the two rows above | | |

Before stage 5 the SQL Connect and Cloud SQL rows say **"none yet"** (NOTE). That is expected, not a failure. Once they exist, the region row becomes PASS when both are in `asia-southeast2` and FAIL otherwise.

## The permission test

One `testIamPermissions` call asks Google which of these the deploy account holds (details in the collapsed part of the summary):

- one sample permission per B8 role (e.g. `firebasehosting.sites.update` for firebasehosting.admin, `cloudsql.users.create` for cloudsql.admin, `iam.serviceAccounts.actAs` for iam.serviceAccountUser). All held → PASS. Some samples are also in other roles (cloudfunctions.admin contains Cloud Run permissions [Checked: roles-permissions/run]), so this shows "at least these rights", not the exact role list;
- five permissions it must **not** hold (`resourcemanager.projects.setIamPolicy`, `resourcemanager.projects.delete`, `iam.serviceAccountKeys.create`, `serviceusage.services.enable`, `firebase.clients.create`). Any held → FAIL "MORE than B8";
- the permission each read above needs, and a few the pipeline will probably need later (`firebase.clients.get`, `iam.serviceAccounts.get`, `cloudbuild.builds.get`, `cloudsql.instances.get`; `resourcemanager.projects.getIamPolicy` is already tested as a read). These are shown, not judged.

If Google does not know one of the permission names, the call is repeated one permission at a time and the unknown name is listed.

## Reads refused for lack of a role

This section lists every read that Google refused with PERMISSION_DENIED, with the permission it needs and Google's message. It is the early answer to "are B8's roles enough for the pipeline?". A refusal because an API is switched off (SERVICE_DISABLED) is shown in its row but not listed here, since it is not about roles. Expected on the first run: `resourcemanager.projects.getIamPolicy` only. If the Firebase CLI's function deploy needs it (it reads the project's roles), the fix is a small extra role, decided by the agent and pasted by the owner in Cloud Shell; never granted by the pipeline itself.

## Production

Production accepts only a run that the owner started with **Run workflow**, as the first attempt (C3's rule: `event_name == 'workflow_dispatch'`, `actor_id == '6465917'`, `run_attempt == '1'`). The production job checks this first and stops with a clear message instead of a confusing sign-in error. **If production says the sign-in was refused: did you press Re-run? Press Run workflow again instead.** The practice job has no such rule.

## Running it locally (agent)

- `bash tools/cek-kesehatan/cek-kesehatan.sh --label latihan --project-id indo-hpl-pos-latihan --project-number 438077257381 --dry-run` prints every call it would make and calls nothing.
- With `--local` (and `--user-project` if an API asks for a quota project) it runs with your own gcloud sign-in; the identity row then does not print the account name, and the permission test shows your rights, not the deploy account's.
- `npm run uji:cek-kesehatan` runs the test (65 checks: only reads, token never shown, CANNOT-READ reporting, table rendering, dry run, refused write calls).
