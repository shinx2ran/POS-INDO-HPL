# What we do for each result of the B2a check

Inputs: the screenshot from B2a (`check-block.md`) and `research.md` (confidence labels used here are from there).

**Basic rule.**
- Change rules only on our two projects, never on the organization.
- Change only a rule that actually blocks us.
- Prefer "add one allowed value" over "switch the rule off".
- Every override needs `orgpolicy.policy.set`. Of the roles we would use, it is in `roles/orgpolicy.policyAdmin` (held on the organization); it is also in the Assured Workloads Admin/Editor and Security Posture Admin/Deployer roles, which we do not use. Project Owner and Organization Administrator never have it.

## 0. Who may apply an override (read the "Organization" lines)

| Check shows | Meaning | What the owner does |
|---|---|---|
| `You may change rules: yes` | Already holds policyAdmin | Paste the override block **without** the add and remove lines (I send that version), so an existing grant is not removed. |
| `change rules: no`, `give roles: yes` | Organization Administrator, the usual case for the creator | Paste the override block. It grants policyAdmin to the owner, resets, then removes policyAdmin again. |
| Both `no` or `cannot read`, customer `none` or `cannot read` | Probably a standalone organization where the owner is "Organization Owner" (outside IAM) but not Organization Administrator | Console: **IAM & Admin → Organization details** (only on standalone organizations; Medium). Give their own account **Organization Administrator**, wait 2 minutes, paste B2a again, expect `give roles: yes`. If that page does not exist or refuses, they send me a screenshot. |
| Both `no`, customer `C0…` | Workspace / Cloud Identity organization; someone else may be its super admin | Ask the owner who manages that domain. That person grants Organization Administrator (or policyAdmin) to the owner, or applies the override themselves. Until then, use the "keep the rule" fallbacks below. |
| Parent shows `folder … >` | A folder sits between the project and the organization; unusual for a one-person organization | Same as above. The override is still per project. Ask the owner whether someone else set it up. |

## 1. Each rule, by result

| Rule (either name of a legacy/managed pair) | If `not set` / `off` / `reset to default` / allowed values already include ours | If enforced: effect | What we do if enforced | Override (per project) |
|---|---|---|---|---|
| `iam.allowedPolicyMemberDomains` (DRS) or `iam.managed.allowedPolicyMembers` | Nothing changes | (1) Job 1 Step 8: a `@gmail.com` Owner is refused (High for Workspace orgs, Low for standalone). (2) The first deploy of each public function (PIN check, count link) cannot grant `allUsers` the invoker role, so the functions answer 403 (Medium-High). (3) WIF principalSet (B11/C9) and `github-deploy` grants (B8/C6) are still allowed, because DRS allows identities of projects in the organization (Medium). | **Override on both projects** (recommended). Without it, the shop has no second owner and no public PIN check. | `gcloud org-policies reset iam.allowedPolicyMemberDomains --project=P` (the managed name too, if that one shows `ON`). Reset brings back the built-in default, "allow all", on that project only (High). |
| `iam.managed.disableServiceAccountKeyCreation` / `iam.disableServiceAccountKeyCreation` | Part E stays possible | Part E (key file) fails at E3 (High) | **No override.** Workload Identity (no key) is the plan. Only if Workload Identity cannot work at all would I propose a reset on **practice only**, in writing first. | (not now) `gcloud org-policies reset iam.managed.disableServiceAccountKeyCreation --project=<practice>` |
| `iam.automaticIamGrantsForDefaultServiceAccounts` | Nothing changes | The default compute account (`NUMBER-compute@developer.gserviceaccount.com`) has no Editor, so Functions builds may fail (Medium-High) | **No override.** Add one grant in job 2 after B8/C6 (see section 2). | none |
| `iam.workloadIdentityPoolProviders` | Nothing changes (not in the baseline; High) | B10/C8 fails: the GitHub issuer is not on the allowed list | **Add one allowed value** on each project, keeping the organization's list | `set-policy` YAML below (inherit + add `https://token.actions.githubusercontent.com`) |
| `sql.restrictPublicIp` | Nothing changes (not in the baseline; High) | `firebase deploy --only dataconnect` cannot create the Cloud SQL instance | **Override on both projects.** A private-only database needs a VPC and a runner inside it (about USD 7+/month); rejected. | `gcloud org-policies reset sql.restrictPublicIp --project=P` |
| `gcp.resourceLocations` | Nothing changes. Also nothing to do if the value already covers Jakarta (`in:asia-locations`, `in:asia-southeast2-locations`, `asia-southeast2`). | Cloud SQL, Functions and Artifact Registry in `asia-southeast2` are refused | **Add Jakarta** on each project, keeping the organization's list | YAML below (inherit + `in:asia-southeast2-locations`) |
| `gcp.restrictServiceUsage` | Nothing changes | B6/C4 fails for any service not on the list | **Add only our services** on each project | YAML with `inheritFromParent: true` and `allowedValues` = the services from B6 that are refused; written after I see the error |
| `gcp.restrictNonCmekServices` | Nothing changes | Cloud SQL (and others) need a customer-managed key; creation fails | **Override on both projects** (CMEK costs money and adds a key to manage) | `gcloud org-policies reset gcp.restrictNonCmekServices --project=P` |
| `run.allowedIngress` / `cloudfunctions.allowedIngressSettings` | Nothing changes | Functions with ingress "all" are refused, so the PIN check cannot be reached from the browser | **Override on both projects** | `gcloud org-policies reset run.allowedIngress --project=P` (and the functions one, if it shows a limit) |
| `cloudbuild.allowedWorkerPools` | Nothing changes | Functions builds use the default Cloud Build pool and are refused | **Override on both projects** (a private pool costs money) | `gcloud org-policies reset cloudbuild.allowedWorkerPools --project=P` |
| `cloudfunctions.restrictAllowedGenerations` | Nothing changes, or the allowed list includes `2ndGen` | 2nd-gen functions are refused | **Override on both projects** | `gcloud org-policies reset cloudfunctions.restrictAllowedGenerations --project=P` |
| `serviceuser.services` (older form of `gcp.restrictServiceUsage`) | Nothing changes | B6/C4 fails for services not on the list | Same as `gcp.restrictServiceUsage` | YAML after I see the refused services |
| `run.requireInvokerIam` / `run.managed.requireInvokerIam` | Nothing changes | Only blocks the DRS fallback (`--no-invoker-iam-check`). Irrelevant once DRS is reset. | Nothing, unless DRS cannot be reset | `gcloud org-policies reset run.managed.requireInvokerIam --project=P` (only in the fallback case) |
| Lines ending in `(v1)`, and the `*.managed.*` lines showing `cannot read (SERVICE_DISABLED)` | The newer Org Policy API is off for the quota project; the block read the older rules through Resource Manager v1. This is a likely first-run result. | The `(v1)` values are valid. The managed lines (`iam.managed.disableServiceAccountKeyCreation`, `iam.managed.allowedPolicyMembers`, `run.managed.requireInvokerIam`) are unknown; assume key creation is blocked (baseline) and check the other two only if DRS or the invoker step fails. | If needed: owner opens console **IAM & Admin → Organization policies** with the practice project selected and sends a screenshot filtered to "Enforced" / "Customized", or I send a one-line block that switches on `orgpolicy.googleapis.com` in the practice project (free, harmless), then B2a again. | none |
| Everything `cannot read`, v1 included | Neither API could be read | We cannot judge yet | Same as the row above. | none |

**One plain safety sentence per override (for the owner's message):**
- **DRS reset:** "After this, only you (and owners you add) can let other Google accounts into these two projects. That is the same as a project without an organization, the situation our plan was made for. The organization keeps the stricter rule for any new project."
- **Workload identity issuer:** "Only GitHub is added to the list of outside systems these two projects may trust. Everything else the organization blocks stays blocked."
- **Public database IP:** "The database gets a public address, but it accepts no networks and only Google-checked logins through Google's connector, so nobody can log in with just the address."
- **Jakarta location:** "Only Jakarta is added to the allowed places; the organization's other limits stay."
- **Ingress / CMEK:** "These two projects go back to Google's normal setting; other projects keep the stricter one."
- **Key creation (not proposed now):** "A key file is a password that never expires. Allowing it means one leaked file could deploy to the project, so we keep it blocked."

## 2. The override block (I fill in `<ORG_ID>` and the `RESET` list after seeing the check)

- **Use:** for rules that only need a reset: `iam.allowedPolicyMemberDomains`, plus `sql.restrictPublicIp`, `gcp.restrictNonCmekServices`, `run.allowedIngress`, `cloudfunctions.allowedIngressSettings`, `cloudbuild.allowedWorkerPools` or `cloudfunctions.restrictAllowedGenerations` if B2a showed them enforced.
- **Run by:** the owner, once, in Cloud Shell, after my answer to B2a and before B3.
- **What it does:**
  1. Switches on `orgpolicy.googleapis.com` in both projects (free; needed because the resets are charged to the project itself with `--billing-project`, so they do not depend on whether gcloud's own client project has that API on).
  2. Gives the owner policyAdmin on the organization.
  3. Resets the rules on both projects, retrying up to 6 times 30 seconds apart while the new role spreads (a new role usually works within a minute or two).
  4. **Always** removes policyAdmin again, also when a reset failed, and says so if removing fails.
  5. Ends with `Done` or with `NOT DONE` lines plus "send me a screenshot; do not paste again until I answer", so there is no paste-again loop.
- **Tested:** `bash -n` passes, no tabs or non-ASCII. Run against a stub `gcloud` in six cases: success; the reset refused for the first tries and then accepted; one reset refused permanently (FAILED_PRECONDITION); the grant refused; the removal refused; the placeholder left unfilled.

```bash
( ORG="<ORG_ID>"; RESET="iam.allowedPolicyMemberDomains"
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
ME="$(gcloud config get-value account 2>/dev/null </dev/null)"; E="$(mktemp)"; LEFT=""
case "$ORG" in *[!0-9]*|"") echo "STOP: organization number missing. Wait for my corrected block."; exit 0;; esac
for P in indo-hpl-pos-latihan kasir-toko-ih; do
  gcloud services enable orgpolicy.googleapis.com --project="$P" --format=none </dev/null 2>"$E" \
    || echo "NOTE: could not switch on the rules service in $P. Carrying on."
  for C in $RESET; do LEFT="$LEFT $C@$P"; done
done
gcloud organizations add-iam-policy-binding "$ORG" --member="user:$ME" \
  --role=roles/orgpolicy.policyAdmin --condition=None --format=none </dev/null 2>"$E" \
  && echo "You may now change rules." || { echo "STOP: could not get the right to change rules. Send me a screenshot."; exit 0; }
for TRY in 1 2 3 4 5 6; do
  TODO="$LEFT"; LEFT=""
  for X in $TODO; do C="${X%@*}"; P="${X#*@}"
    if gcloud org-policies reset "$C" --project="$P" --billing-project="$P" --format=none </dev/null 2>"$E"; then
      echo "Reset $C on $P"
    else LEFT="$LEFT $X"
      [ "$TRY" = 6 ] && echo "NOT DONE: $C on $P ($(grep -oE 'PERMISSION_DENIED|SERVICE_DISABLED|INVALID_ARGUMENT|FAILED_PRECONDITION|NOT_FOUND' "$E" | head -1))"
    fi
  done
  [ -z "$LEFT" ] && break
  [ "$TRY" = 6 ] || { echo "Google is not ready yet. Waiting 30 seconds (try $TRY of 6)..."; sleep 30; }
done
gcloud organizations remove-iam-policy-binding "$ORG" --member="user:$ME" \
  --role=roles/orgpolicy.policyAdmin --condition=None --format=none </dev/null 2>"$E" \
  && echo "Right removed again." || echo "NOT DONE: could not remove the right again. Tell me."
rm -f "$E"
if [ -z "$LEFT" ]; then echo "Done. Wait 15 minutes before the next step."
else echo "Send me a screenshot of these lines. Do not paste this block again until I answer."; fi )
```

- **If B2a showed `You may change rules: yes`:** I send the block without the add and remove commands.
- **Timing:** a reset takes up to 15 minutes to apply (High). The block says "wait 15 minutes" at the end.
- **Check afterwards:** paste B2a again. The B2a table shows the **effective** value, which after a reset may read `not set`, `allow all` (list rule), `off` (on/off rule) or `reset to default`; any of these is a success. The reset rule must also appear under "Rules set on the project itself". For certainty, `gcloud org-policies describe C --project=P` (without `--effective`) should show `reset: true` (Medium; from the reset source: `spec.reset=True`, rules empty, `inheritFromParent` false).
- **Undo, per rule and project:** `gcloud org-policies delete C --project=P`. This needs policyAdmin again.

**Narrow "add one value" policies** (only if B2a shows those rules set; same rights needed). `gcloud org-policies set-policy` takes **one policy per file**, so these are two separate files and two commands. Per project:

File `wif.yaml`, then `gcloud org-policies set-policy wif.yaml --billing-project=PROJECT_ID`:

```yaml
name: projects/PROJECT_ID/policies/iam.workloadIdentityPoolProviders
spec:
  inheritFromParent: true
  rules:
  - values:
      allowedValues:
      - https://token.actions.githubusercontent.com
```

File `loc.yaml`, then `gcloud org-policies set-policy loc.yaml --billing-project=PROJECT_ID`:

```yaml
name: projects/PROJECT_ID/policies/gcp.resourceLocations
spec:
  inheritFromParent: true
  rules:
  - values:
      allowedValues:
      - in:asia-southeast2-locations
```

## 3. Fallback if nobody can change the rules (DRS stays on)

- **Job 1 Step 8:** skip the `@gmail.com` Owner.
  - **Standalone organization:** invite the second person as **Organization Owner** on IAM & Admin → Organization details. The invitation must be accepted within 30 days, and it may itself be refused by DRS (Low).
  - **Workspace organization:** the second person gets an account in that domain, or we accept "no second owner" and rely on Firebase support.
- **Public functions:** after the first deploy of each public function, run `gcloud run services update SERVICE --region=asia-southeast2 --no-invoker-iam-check`.
  - The owner runs it, or the pipeline does if `run.admin` turns out to be enough (Low).
  - This only works if `run.managed.requireInvokerIam` is not enforced.
  - It must be repeated for each new public function, so it is worse than the reset.
- Everything else in job 2 works unchanged.

## 4. Job 2 / job 1 steps that change

| Result | Steps affected |
|---|---|
| Always (organization present) | **New B2a** (check, screenshot, wait). **B5/C3:** PARENT_TYPE `organization` is expected; continue only after my answer to B2a. **Part E:** may be blocked by the organization. |
| DRS enforced and the owner can change rules | **New B2b**, run once: the override block above. **Job 1 Step 8** runs only after B2b (and 15 minutes). The billing-account admin grant (Step 8.4) may still be refused if the billing account sits under the organization; it is optional, so skip it then. |
| DRS enforced and nobody can change rules | Section 3 fallbacks. The pipeline gets a post-deploy `--no-invoker-iam-check` step for the PIN-check and count-link services. |
| `automaticIamGrantsForDefaultServiceAccounts` ON (expected) | **New B8a/C6a** (not an org-policy override), owner, per project. Two sides lose the old automatic Editor role: **(1) Build:** `gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role=roles/cloudbuild.builds.builder --condition=None --format=none`. **(2) Runtime:** the functions run as a service account that must log in to Cloud SQL with IAM (spec 7.3: connector `authType: 'IAM'`, user = the function's service account; DB user `pos-fungsi@…`) and call SQL Connect through the Admin SDK (spec 7.4). Without Editor it has neither `cloudsql.instances.connect` nor `cloudsql.instances.login` nor `firebasedataconnect.services.executeGraphql` (IAM role dataset: connect is in `cloudsql.client`/`editor`, login in `cloudsql.instanceUser`/`editor`, executeGraphql in `firebasedataconnect.dataAdmin`/`admin`/`editor`). **Plan:** a dedicated runtime account `pos-fungsi@PROJECT_ID.iam.gserviceaccount.com`, created by the owner (the deploy account cannot create accounts), with `roles/cloudsql.client`, `roles/cloudsql.instanceUser` and `roles/firebasedataconnect.dataAdmin`; the functions set `serviceAccount: pos-fungsi@…`; `github-deploy` already has project-level `iam.serviceAccountUser` to deploy as it. This also matches the spec's "pepper readable only by the PIN function's service account". Fallback if we keep the default compute account: the same three roles on `NUMBER-compute@developer.gserviceaccount.com`. **Still open, not caused by the organization:** firebase-tools grants `roles/secretmanager.secretAccessor` on each secret to the runtime account at deploy (`lib/deploy/functions/ensure.js`, `ensureServiceAgentRole`), which needs `secretmanager.secrets.setIamPolicy`; `github-deploy` lacks it, so the owner pre-grants accessor on the pepper secrets (job-9 step). Also pre-grant the bindings firebase-tools wants for event and scheduled functions (research 3e, last bullet). |
| `iam.workloadIdentityPoolProviders` set without GitHub | YAML above before B10/C8 |
| `sql.restrictPublicIp`, `gcp.resourceLocations` (without Jakarta), `gcp.restrictNonCmekServices`, ingress rules | Add to `RESET` (or the YAML) in B2b. Without that, the first `firebase deploy` fails. |
| `gcp.restrictServiceUsage` set | B6/C4 may fail. I write the allow-list YAML from the exact refused services. |
| Key creation ON (expected) | Part E unavailable. No override. |

## 5. Not changed

- **The organization stays.** Deleting a standalone organization means deleting both projects first and then waiting 30 days. A Workspace organization cannot be deleted on its own.
- **Billing is unaffected:** the account type (Individual), the NIK, the budget and the later move to the CV's billing account all stay as they are.
