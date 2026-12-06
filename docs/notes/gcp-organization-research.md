# The two projects sit under a Google Cloud organization: research for jobs 1 and 2

Researched Sun 6 Dec 2026, for the practice project (number 438077257381) and the production project (number 41718680462). No owner name, e-mail, org name, shop name or project ID went into any search or request.

**Access.** The proxy blocked docs.cloud.google.com, cloud.google.com/…/docs (it redirects to docs.cloud.google.com), docs.cloud.google.cn, firebase.google.com and web.archive.org. cloud.google.com/blog could be read, and I read one post there in full. The other sources:
- Context7 mirrors: `/websites/cloud_google`, `/websites/cloud_google_iam`, `/websites/firebase_google`.
- WebSearch snippets of the official pages. The search tool paraphrases, so treat these as secondary.
- The local Google Cloud SDK 570.0.0: command help and the generated orgpolicy v2 message docs.
- The firebase-tools 15.38.1 source at `/tmp/claude-0/s/762637706252/scratchpad/proto/node_modules/firebase-tools`.
- The community copy of Google's role-to-permission lists at `/tmp/claude-0/s/762637706252/scratchpad/job2/chk2/iamds/role_permissions.json`.

**Confidence labels.**
- **High**: read in an official page through a Context7 mirror (with the page URL), in the official blog, or in SDK or firebase-tools source.
- **Medium**: official page known only from a search snippet, or a strong inference from High facts.
- **Low**: inference or memory; must be checked on the real project with the read-only commands in section 4.

---

## 0. Bottom line (short)

1. The most likely cause is a **standalone organization**. Google now creates one automatically for **new Free Trial customers who sign up with an ordinary Google account (gmail included)**. No Workspace or Cloud Identity is needed. The account gets the **Organization Owner** role. The other possibility is that the owner signed in with a Workspace or Cloud Identity account on a domain. (Medium. Source: the standalone-organization-overview page and the creating-managing-organization page, via search snippets.)
2. Any organization created on or after **3 May 2024** carries the **security baseline** policies. The current official list has 7 constraints (High):
   - `iam.managed.disableServiceAccountKeyCreation`
   - `iam.disableServiceAccountKeyUpload`
   - `iam.automaticIamGrantsForDefaultServiceAccounts`
   - `iam.allowedPolicyMemberDomains` (domain-restricted sharing, "DRS")
   - `essentialcontacts.managed.allowedContactDomains`
   - `compute.managed.restrictProtocolForwardingCreationForTypes`
   - `storage.uniformBucketLevelAccess`

   **None of the `sql.*`, `run.*` or `gcp.resourceLocations` constraints is in the baseline.**
3. What this breaks in our plan:
   - **(a) WIF pool, provider and principalSet binding:** should work. Low risk. (Medium)
   - **(b) Part E key fallback:** blocked. (High)
   - **(c) A @gmail.com second Owner:** blocked by DRS unless overridden. (High for Workspace or Cloud Identity orgs; Medium for a standalone org)
   - **(d) Cloud SQL with a public IP:** not affected. (High that it is not in the baseline; check `sql.restrictPublicIp` anyway)
   - **(e) Public Cloud Functions (PIN check, count link):** firebase-tools makes them public by granting `allUsers` `roles/run.invoker`, and DRS rejects `allUsers`. The first deploy of each public function fails at the "set invoker" step. (High for the mechanism; Medium that DRS rejects `allUsers` in this exact case)
   - **(e, continued) Functions build:** the default compute service account no longer gets Editor, so a Functions build may need `roles/cloudbuild.builds.builder` granted to it. (Medium-High)
   - **(f) Hosting:** not affected. (Medium-High)
   - **(g) Locations:** not affected unless someone set `gcp.resourceLocations`. (High that it is not in the baseline)
4. The cleanest fix keeps the organization and adds **per-project overrides**: `gcloud org-policies reset iam.allowedPolicyMemberDomains --project=…` on both projects. This needs `roles/orgpolicy.policyAdmin` **on the organization**. Project Owner does not include it. The Organization Administrator can grant it to themselves. Whether the owner already holds Organization Administrator must be checked; see section 4.
5. Leave the organization in place. Do not try to delete it (High that deletion means deleting every project first).

---

## 1. How a personal user ends up with an organization

| # | Finding | Source | Confidence |
|---|---|---|---|
| 1.1 | "Standalone organizations" exist. When you sign up for Google Cloud with a Google e-mail address, Google creates the standalone organization automatically and grants you the **Organization Owner** role. No Cloud Identity and no DNS domain are needed. It is "available for all new Free Trial Google Cloud customers" and "not available for existing Google Cloud accounts". One organization per user account. Owners can be Google Accounts (gmail included) or workforce-pool principals; service accounts cannot be owners. At least one active Google Account must always be an owner. | docs.cloud.google.com/resource-manager/docs/standalone-organization-overview (search snippets, 3 searches); a snippet of the Korean page says "Preview" | Medium |
| 1.2 | "Google Cloud automatically creates an organization resource for new customers, including Free Trial customers, and enforces a default set of organization policies on it." | docs.cloud.google.com/resource-manager/docs/creating-managing-organization (search snippet) | Medium |
| 1.3 | Classic path: for a *domain*, Google auto-provisions an organization when "a user from your domain logs in for the first time" or "a user creates a billing account that does not have an associated organization resource". | docs.cloud.google.com/resource-manager/docs/manage-baseline-constraints (Context7) | High |
| 1.4 | Classic path: Workspace or Cloud Identity is a prerequisite. "When a user with a Google Workspace or Cloud Identity account creates a Google Cloud project resource, an organization resource is automatically provisioned". The initial allow policy grants Project Creator and Billing Account Creator to the whole domain. | docs.cloud.google.com/resource-manager/docs/cloud-platform-resource-hierarchy (Context7) | High |
| 1.5 | Cloud Identity: "The super administrator who created the Google Cloud organization resource is assigned the Organization Administrator role". In Workspace, the super admin "is granted the ability to assign IAM roles by default". | identity/docs/how-to/set-up-cloud-identity-admin; cloud-platform-resource-hierarchy (Context7) | High |
| 1.6 | Standalone organization: the Organization Owner role "is managed outside of IAM". It lets the holder manage owners and administrators from the **Organization details** page. The owner can grant **Organization Administrator** to other users; the page notes this helps "if you have inadvertently removed Organization Administrator permissions from all users". A user who accepts an owner invitation is "automatically granted the role of an Organization Administrator". Inviting an owner sends an e-mail that must be accepted within 30 days. | standalone-organization-overview (search snippets) | Medium |
| 1.7 | Firebase auto-creating an organization: no evidence found. The trigger is Google Cloud sign-up or Free Trial, or (for domains) billing-account creation. | absence in searches | Low |

**What this implies for the owner (Medium):**
- **Ordinary personal or gmail account plus a new Free Trial** (job 1 Step 5/6 may have produced a Free Trial billing account): almost certainly a standalone organization. The owner is **Organization Owner**, and per 1.6 probably also Organization Administrator.
- **Account on their own domain (Workspace or Cloud Identity):** the owner is probably the **super admin**, hence Organization Administrator (or able to grant it). If the account's domain is managed by someone else (an IT vendor, a family member's Workspace), **that person** controls the organization. We must ask.

To tell which case it is (read-only, section 4): `gcloud organizations list`. A Workspace or Cloud Identity organization shows a `DIRECTORY_CUSTOMER_ID` (C0…). For a standalone organization I expect it to be empty, but that is **Low** confidence because I have not seen it. The Cloud console's **IAM & Admin → Organization details** page (named in the standalone docs) exists only for standalone organizations (Medium).

Why both projects show the organization although they were created before the billing account (Step 5): the organization was probably created at first Google Cloud or Free Trial sign-up, or the projects were placed under it automatically (Low). This does not change the conclusions.

## 2. Security-baseline ("secure by default") constraints

### 2.1 Official current list (High)

Source: docs.cloud.google.com/resource-manager/docs/manage-baseline-constraints, read through Context7. "Google Cloud security baseline constraints are enforced for all organizations created on or after May 3, 2024. Some organizations created between February 2024 and April 2024 might also have these default policy enforcements set."

| Name | Constraint (as listed today) | Legacy or alternative name to check as well |
|---|---|---|
| Disable service account key creation | `constraints/iam.managed.disableServiceAccountKeyCreation` | `iam.disableServiceAccountKeyCreation` (the name used in the March 2024 blog) |
| Disable service account key upload | `constraints/iam.disableServiceAccountKeyUpload` | `iam.managed.disableServiceAccountKeyUpload` (may exist; Low) |
| Prevent the Editor role for default service accounts | `constraints/iam.automaticIamGrantsForDefaultServiceAccounts` | |
| Restrict identities by domain (DRS) | `constraints/iam.allowedPolicyMemberDomains` | managed `iam.managed.allowedPolicyMembers` (Medium that it exists) |
| Restrict contacts by domain | `constraints/essentialcontacts.managed.allowedContactDomains` | `essentialcontacts.allowedContactDomains` (blog) |
| Restrict protocol forwarding by IP type | `constraints/compute.managed.restrictProtocolForwardingCreationForTypes` | `compute.restrictProtocolForwardingCreationForTypes` ("For some organizations created after August 15, 2024 … might already be applied") |
| Uniform bucket-level access | `constraints/storage.uniformBucketLevelAccess` | |

- The original blog of 20 Mar 2024 ("Introducing stronger default Org Policies for our customers", cloud.google.com/blog/products/identity-security/introducing-stronger-default-org-policies-for-our-customers, **fetched in full**, High) listed six: `iam.disableServiceAccountKeyCreation`, `iam.automaticIamGrantsForDefaultServiceAccounts`, `iam.disableServiceAccountKeyUpload`, `iam.allowedPolicyMemberDomains`, `storage.uniformBucketLevelAccess`, `essentialcontacts.allowedContactDomains`. The blog also says to "modify the policy as narrowly as possible to grant an exception to the relevant projects".
- A search snippet also mentions `compute.setNewProjectDefaultToZonalDNSOnly` on the baseline page (Medium). It is harmless for us.
- **Not in the baseline** (High, absent from both official lists): `sql.restrictPublicIp`, `sql.restrictAuthorizedNetworks`, `storage.publicAccessPrevention`, `run.allowedIngress`, `run.requireInvokerIam` / `run.managed.requireInvokerIam`, `cloudfunctions.allowedIngressSettings`, `gcp.resourceLocations`, `iam.workloadIdentityPoolProviders`. They apply only if someone set them. The check in section 4 covers them.
- **Standalone organizations.** I could not read which value DRS gets there, or whether the full baseline applies. Snippet 1.2 says "a default set of organization policies" is enforced on organizations for new Free Trial customers (Medium). A standalone organization has no Workspace customer ID, so the allowed value is presumably the **organization principal set** (`//cloudresourcemanager.googleapis.com/organizations/ORG_ID`). Low; **must be checked** with `describe --effective`.

### 2.2 What domain-restricted sharing allows (for 3a, 3c, 3e)

- The allowed values can be a Workspace **customer ID** or an **organization principal set**. Neither is added automatically. (Medium; snippets of organization-policy/restrict-domains and domain-restricted-sharing)
- Allowing a customer ID or the organization principal set also covers "all service accounts and workload identity pools in any project in the organization", workforce pools of the organization, and the organization's service agents. (Medium; snippets of the same pages, Italian and English)
- "This constraint doesn't let you configure exceptions for specific principals." Exceptions only work with custom constraints, or with the managed `iam.managed.allowedPolicyMembers` (parameters for allowed member subjects and principal sets; parameter names not read; Low). (Medium)
- Cloud Run docs: "To ensure that only members of your organization can invoke a Cloud Run service … configure the Domain restricted sharing (`constraints/iam.allowedPolicyMemberDomains`) constraint and the `constraints/run.requireInvokerIam` … which prevents disabling the Invoker IAM check." Cloud Run quickstarts: "If you are under a domain restriction organization policy restricting unauthenticated invocations for your project…". So DRS blocks `allUsers` invoker bindings. (High that the docs say this; docs.cloud.google.com/run/docs/securing/security and the run quickstarts via Context7)
- Owner role: "you must use the Google Cloud console to grant the Owner role [when] the user … isn't part of your organization [or] the project … isn't part of any organization." For custom constraints, invitations are still *sent*, but "If invited users try to accept the invitation, they'll encounter an error". (High; iam/docs/roles-overview and iam/docs/org-policy-custom-constraints via Context7. That the same applies to legacy DRS is my inference: Medium)

## 3. Effect of each constraint on our plan

### (a) WIF pool, OIDC provider and `principalSet://…/workloadIdentityPools/github-actions/attribute.repository_id/…` binding (B9–B11, C7–C9)

- **No baseline constraint restricts creating a pool or provider.** The constraints that could (`iam.workloadIdentityPoolProviders`, which limits allowed issuer URIs, and `iam.workloadIdentityPoolAwsAccounts`) are not in the baseline. (High that they are absent; check the first anyway.)
- **The B11 binding under DRS:** a workload identity pool in a project inside the organization is covered by the allowed customer ID or organization principal set (2.2). So `roles/iam.workloadIdentityUser` for the principalSet should be accepted. (Medium) If it fails, the error will read "One or more users named in the policy do not belong to a permitted customer". The fix is the DRS reset in section 4.
- B8 (12 roles to `serviceAccount:github-deploy@<project>.iam.gserviceaccount.com`): a service account of a project in the organization is allowed under DRS. (Medium-High)
- `iam.automaticIamGrantsForDefaultServiceAccounts` does not affect our own `github-deploy` account. (High)
- **Guide impact:** B5 and C3 currently say "If PARENT_TYPE says organization … stop and tell me". The owner will hit that. The guide needs a new branch: run the read-only check in section 4 and send the output.

### (b) Part E key fallback

- **Blocked.** `iam.managed.disableServiceAccountKeyCreation` is enforced. (High) The error text will probably name `iam.managed.disableServiceAccountKeyCreation`, not the legacy `constraints/iam.disableServiceAccountKeyCreation` that Part E's E3 looks for. **Change E3's "If you see …" to match `disableServiceAccountKeyCreation` in either form.** (Medium on the exact error text)
- An exception is possible per project: `gcloud org-policies reset iam.managed.disableServiceAccountKeyCreation --project=P` (and the legacy name if it is also set), by an org-policy admin. Google recommends against it. Since Part E is only a fallback, recommend: **do not override; WIF is the plan.**

### (c) A @gmail.com second Owner (job 1 Step 8)

- **Workspace or Cloud Identity organization:** DRS allows only the customer ID's identities, so a gmail user can be **invited** but acceptance fails, or the grant is refused. (High that DRS blocks consumer accounts; Medium on exactly where it fails)
- **Standalone organization:** if DRS is set to the organization principal set, the gmail user is outside it and is blocked in the same way. Low; check with `describe --effective`.
- **Console requirement:** a user outside the organization still has to be granted Owner **in the console** (invitation, accept). gcloud cannot do it. (High)
- **Options:**
  1. An org-policy admin resets DRS on both projects (`gcloud org-policies reset iam.allowedPolicyMemberDomains --project=P`). Then Step 8 works as written. Side effect: public functions also work (see e). **Recommended.**
  2. Standalone organization only: also add the second person as an **Organization Owner** (Organization details page, invitation valid 30 days). Organization Owner sits outside IAM and gives a stronger recovery path. Whether DRS interferes with this is unknown (Low).
  3. Workspace org: the second person could get an account in the owner's domain. This is overkill.

### (d) Cloud SQL instance created by `firebase deploy --only dataconnect`

- firebase-tools 15.38.1 creates the instance with `ipConfiguration: { authorizedNetworks: [] }` and nothing else, so the API defaults apply: public IPv4 on, no authorized networks. It also sets `cloudsql.iam_authentication=on`, tier `db-f1-micro`, `POSTGRES_18`. (High; `lib/gcp/cloudsql/cloudsqladmin.js` `createInstance`)
- `sql.restrictPublicIp` is **not** in the baseline, so creation should succeed. If someone set it, instance creation fails with an org-policy error. `firebase-tools` `handleCreateInstanceError` has no special message for that case. `sql.restrictAuthorizedNetworks` would not matter: we add no networks. (High on the baseline absence; Medium on the failure mode)
- **Private IP only?** firebase-tools accepts an existing private-IP instance. It patches `enablePrivatePathForGoogleCloudServices` on when a `privateNetwork` is set, and warns: "does not have a public IP. `firebase dataconnect:sql:migrate` will only work within its VPC (e.g. GCE, GKE)." (High; `lib/dataconnect/provisionCloudSql.js` `getUpdateReason`) The Firebase SQL Connect docs say that when an existing instance is linked, the CLI checks "compatible settings, such as IAM authentication and public IP addresses". (High; Context7 `/websites/firebase_google`, sql-connect/cli-reference)
- **Cost and complexity of private only (Medium):**
  - We would have to create the instance ourselves rather than let the CLI create it, with a VPC, a Private Service Access allocated range, the servicenetworking API and peering, and "private path for Google Cloud services" on.
  - GitHub-hosted runners could no longer run schema migrations or `sql:grant`. That needs a runner inside the VPC (a small VM, or a Cloud Build private pool, about USD 7+/month for a small VM) or a bastion.
  - Probably no Cloud SQL free-trial instance.
  - **Recommendation:** keep the public IP (no authorized networks, IAM auth only, connections only through the connector). If `sql.restrictPublicIp` turns out to be enforced, reset it per project rather than go private.

### (e) Cloud Functions 2nd gen / Cloud Run (PIN check and count-link endpoints must be public)

- **Invoker mechanism (High, firebase-tools source):**
  - On **create** of an `onRequest` function with no `invoker`, or of any `onCall` function, the CLI calls `run.setInvokerCreate(…, ["public"])`, which becomes the member `allUsers` (`lib/gcp/proto.js` `getInvokerMembers`; `lib/deploy/functions/release/fabricator.js` lines ~503–538).
  - On failure the deploy reports "Unable to set the invoker for the IAM policy on the following functions … - An organization policy that restricts Network Access on your project." (`reporter.js` `printIamErrors`).
  - Invoker is **not** re-applied on updates ("Functions are not implicitly made public on updates").
- **With DRS enforced:** the `allUsers` binding is rejected (2.2), so the first deploy of each public function fails. The function exists but returns HTTP 403 to the browser. (Medium-High)
- **Workarounds:**
  1. **Reset DRS on the project** (same as c). Simplest and recommended.
  2. Without touching DRS, after a function's first deploy run `gcloud run services update SERVICE --region=asia-southeast2 --no-invoker-iam-check` ("Allow public access … disable the Cloud Run Invoker IAM check"). The flag exists in gcloud 570.0.0, first-hand. It is blocked only if `run.requireInvokerIam` / `run.managed.requireInvokerIam` is enforced, and that is not in the baseline. Downsides: the pipeline must tolerate the first-deploy "set invoker" failure, and firebase-tools 15.38.1 has no functions option to set `invokerIamDisabled` (only `deploy/run` uses it). The permission needed to disable the check was not confirmed: probably `run.services.update` plus maybe `run.services.setIamPolicy`; deploy SA has `run.admin`. (Low)
- `run.allowedIngress` and `cloudfunctions.allowedIngressSettings` are not in the baseline (High). The firebase-tools default ingress is "all".
- **`iam.automaticIamGrantsForDefaultServiceAccounts`:** the default compute service account `NUMBER-compute@developer.gserviceaccount.com` gets **no Editor**. Cloud Build (used to build 2nd-gen functions) uses that account by default. Google's docs say to grant it `roles/cloudbuild.builds.builder` (or `roles/run.builder` for Cloud Run source deploys) when the Editor auto-grant is disabled. gcloud 485.0.0 release notes: "Warning will be prompted when `roles/cloudbuild.builds.builder` is missing". (High that docs say this, via Context7: run/artifact-registry/SDK release notes. Medium that our first functions build fails without it.) **Owner action in Cloud Shell:** `gcloud projects add-iam-policy-binding P --member=serviceAccount:NUMBER-compute@developer.gserviceaccount.com --role=roles/cloudbuild.builds.builder --condition=None`.
- **Runtime side of the missing Editor role (added after verification):** the functions also *run* as a service account, and spec 7.3 has them log in to Cloud SQL with IAM (`@google-cloud/cloud-sql-connector`, `authType: 'IAM'`, user = the function's service account; DB user `pos-fungsi@…`) and call SQL Connect through the Admin SDK (7.4). Without Editor, the default compute account has none of `cloudsql.instances.connect` (in `cloudsql.client`, `cloudsql.editor`, `cloudsql.admin`, `editor`), `cloudsql.instances.login` (in `cloudsql.instanceUser`, `cloudsql.admin`, `editor`) and `firebasedataconnect.services.executeGraphql` (in `firebasedataconnect.dataAdmin`, `firebasedataconnect.admin`, `editor`). (High; IAM role dataset `role_permissions.json`, secondary.) So a deploy can succeed and the function still fail to open its database connection. **Owner action (B8a/C6a):** create a dedicated runtime account `pos-fungsi` per project and grant it `roles/cloudsql.client`, `roles/cloudsql.instanceUser` and `roles/firebasedataconnect.dataAdmin`; fallback: the same roles on `NUMBER-compute@developer.gserviceaccount.com`. Note: `secretmanager.versions.access` is not in Editor either; firebase-tools grants `secretAccessor` on each secret at deploy (`lib/deploy/functions/ensure.js`), which needs `secretmanager.secrets.setIamPolicy` that `github-deploy` lacks, so the owner pre-grants it on the pepper secrets (firebase-tools checks first and skips the grant if present). (High, firebase-tools 15.38.1 source.)
- **Related, not caused by the organization:** on the first deploy of *event or scheduled* functions, firebase-tools tries to add project bindings itself: `roles/run.invoker` and `roles/eventarc.eventReceiver` for the compute account, and token creator for the Pub/Sub agent (`checkIam.js` `ensureServiceAgentRoles`). Our deploy SA lacks `resourcemanager.projects.setIamPolicy`, so that step throws "We failed to modify the IAM policy for the project" unless the owner pre-grants those bindings. Mention to the job-2 author. (High that the code does this)

### (f) Firebase Hosting

- No baseline constraint applies. Hosting is not a Cloud Storage bucket the project owns. (Medium-High)
- Rewrites from Hosting to a function still need that function to be publicly invokable; see (e).
- `storage.uniformBucketLevelAccess` only affects buckets that use per-object ACLs. The `gcf-*` / Artifact Registry sources used by Functions deploys work with UBLA (Medium). We create no Storage bucket.

### (g) `gcp.resourceLocations`

- Not in the baseline (High). If someone set it and it excludes `asia-southeast2`, the Cloud SQL, Functions and Artifact Registry creates fail. Check with `describe --effective` (section 4).

### Other baseline items

- `essentialcontacts.managed.allowedContactDomains` only limits **Essential Contacts**. It does not affect budget alert e-mails (sent to billing admins) or Monitoring notification channels. (Medium-High)
- `compute.managed.restrictProtocolForwardingCreationForTypes` and `compute.setNewProjectDefaultToZonalDNSOnly`: we create no Compute resources. No effect. (High)

## 4. Seeing and changing the policies from Cloud Shell

### Who can do what (High; role dataset plus official text)

- **Read:** `orgpolicy.policy.get`, `orgpolicy.policies.list` and `orgpolicy.constraints.list` are in **Owner**, Editor, Viewer, `orgpolicy.policyViewer` and `resourcemanager.organizationAdmin`. So the project Owner can read the effective policies of their own project.
- **Change:** `orgpolicy.policy.set` / `orgpolicy.policies.create|update` are only in `roles/orgpolicy.policyAdmin` (plus Assured Workloads and Security Posture admin roles). They are **not** in Owner and **not** in Organization Administrator. Official: "ask your administrator to grant you the Organization policy administrator (`roles/orgpolicy.policyAdmin`) IAM role on the organization." The baseline page asks for it **on the organization**; some pages say "organization, folder, or project".
- `resourcemanager.organizations.setIamPolicy` is in `roles/resourcemanager.organizationAdmin` (and `iam.securityAdmin`). So an **Organization Administrator can grant themselves `roles/orgpolicy.policyAdmin`**. The creator does **not** hold policyAdmin by default (High for Workspace or Cloud Identity, where the creator gets Organization Administrator only; Medium for standalone, where the Organization Owner can grant Organization Administrator).

### Read-only commands (paste as-is in Cloud Shell; they change nothing)

gcloud 570.0.0 syntax, checked against local help (High).

```bash
P=<PROJECT_ID>
gcloud projects get-ancestors "$P"            # shows project -> (folder) -> organization ID
gcloud organizations list                      # DISPLAY_NAME, ID, DIRECTORY_CUSTOMER_ID (empty => likely standalone; Low)
ORG=$(gcloud projects get-ancestors "$P" --format='value(id)' --filter='type=organization')
gcloud organizations get-iam-policy "$ORG" --flatten='bindings[].members' \
  --filter="bindings.members:user:$(gcloud config get-value account 2>/dev/null)" \
  --format='value(bindings.role)'              # does the owner hold organizationAdmin / orgpolicy.policyAdmin? (may be PERMISSION_DENIED if not org admin)
gcloud org-policies list --organization="$ORG"  # policies set on the org (needs org-level read; may be denied)
gcloud org-policies list --project="$P"         # policies set directly on the project (usually none)
for C in iam.allowedPolicyMemberDomains iam.managed.allowedPolicyMembers \
         iam.disableServiceAccountKeyCreation iam.managed.disableServiceAccountKeyCreation \
         iam.disableServiceAccountKeyUpload iam.managed.disableServiceAccountKeyUpload \
         iam.automaticIamGrantsForDefaultServiceAccounts iam.workloadIdentityPoolProviders \
         essentialcontacts.allowedContactDomains essentialcontacts.managed.allowedContactDomains \
         storage.uniformBucketLevelAccess storage.publicAccessPrevention \
         compute.restrictProtocolForwardingCreationForTypes compute.managed.restrictProtocolForwardingCreationForTypes \
         sql.restrictPublicIp sql.restrictAuthorizedNetworks \
         run.allowedIngress run.requireInvokerIam run.managed.requireInvokerIam \
         cloudfunctions.allowedIngressSettings gcp.resourceLocations; do
  echo "=== $C"; gcloud org-policies describe "$C" --project="$P" --effective 2>&1 | grep -vE '^(name|etag|updateTime):'
done
```

- `--effective` exists on `gcloud org-policies describe` and shows the merged (inherited) result for the project (High, local help).
- A constraint that does not exist (for example a managed name not available) prints an error line. That is harmless.
- `gcloud org-policies list --project=P --show-unset` lists every constraint available (High, local help).
- The older `gcloud resource-manager org-policies list --organization=ORG_ID` is what the baseline page shows (High). Both work.

### Changing at project level only (needs policyAdmin on the organization)

1. If needed, grant the role to yourself (run by an Organization Administrator):
   `gcloud organizations add-iam-policy-binding "$ORG" --member="user:<OWNER_EMAIL>" --role=roles/orgpolicy.policyAdmin --condition=None`
   (Medium; standard syntax, not run.)
2. **Simplest override: reset.**
   - `gcloud org-policies reset CONSTRAINT --project="$P"`.
   - Per the orgpolicy v2 field docs in the local SDK: `reset` "Ignores policies set above this resource and restores the `constraint_default` enforcement behavior … If set, `rules` must be empty and `inherit_from_parent` must be set to false." (High)
   - For `iam.allowedPolicyMemberDomains` the constraint default is "allow all" (High, by definition of the legacy constraint). So `gcloud org-policies reset iam.allowedPolicyMemberDomains --project="$P"` lifts DRS on that project only and leaves the organization's baseline intact for any future project.
3. **Explicit YAML alternative**, then `gcloud org-policies set-policy file.yaml` (YAML schema High from local help and v2 docs):
   ```yaml
   name: projects/PROJECT_ID/policies/iam.allowedPolicyMemberDomains
   spec:
     inheritFromParent: false
     rules:
     - allowAll: true
   ```
   For a boolean or managed constraint, for example the key fallback (not recommended):
   ```yaml
   name: projects/PROJECT_ID/policies/iam.managed.disableServiceAccountKeyCreation
   spec:
     rules:
     - enforce: false
   ```
4. **Timing and undo:** changes "require up to 15 minutes to take effect" (High, several official pages). To undo: `gcloud org-policies delete CONSTRAINT --project="$P"`, which falls back to inherited (High, local help).
5. **Narrower alternative to a full DRS reset:** use the managed `iam.managed.allowedPolicyMembers`, listing the organization plus the one gmail user plus `allUsers`. Its parameter names were not read (Low). Not worth it for a two-project shop.

## 5. Billing, the job 1 Step 8 Owner, and deleting the organization

- **Billing account type:** "Individual" is a payments-profile property, independent of the organization (Medium-High).
  - Billing accounts "can be created without an associated organization resource", and Workspace or Cloud Identity customers can migrate them into the organization (High, billing/docs/how-to/modify-billing-account via Context7).
  - The billing account may show the organization as parent. That changes nothing for invoices, NIK or tax, or budgets (Medium). Check with `gcloud billing accounts describe <BILLING_ACCOUNT_ID> --format='value(parent)'` (field exists in recent gcloud; Low).
  - The later move to the CV's Business billing account is unchanged: the person needs Billing Account User on the new account and project Owner (Medium).
- **Free Trial → Paid** (job 1 Step 6): standalone organizations are offered to new Free Trial customers. Nothing found says activating a Paid account removes or changes the organization (Low).
- **Job 1 Step 8 (second Owner):** see 3(c).
  - With DRS enforced, a gmail Owner **cannot** be added until an org-policy admin resets DRS on both projects.
  - Owner for someone outside the organization must still go through the **console invitation** (High).
  - On a standalone organization, also consider the second person as **Organization Owner** (Organization details page, accept within 30 days). That is the real recovery path for the organization itself (Medium).
  - The billing-account step (Billing Account Administrator) is a billing IAM grant on the billing account. DRS applies to IAM policies of resources *in* the organization; if the billing account is parented by the organization, the gmail grant may be refused too (Low). Check after the DRS decision.
- **Deleting the organization:**
  - **Cloud Identity or Workspace:** an organization cannot be deleted in isolation; it goes away only when the Cloud Identity or Workspace account is deleted (Medium, snippet of delete-standalone-org and Workspace help).
  - **Standalone:** it *can* be deleted by an Organization Owner or Administrator, but only after **all projects and folders are deleted**, with a 30-day soft delete then purge (Medium, snippet of docs.cloud.google.com/resource-manager/docs/delete-standalone-org).
  - Projects cannot simply be moved out to "No organization" (Low; migration is org-to-org).
  - **Recommendation: leave the organization in place.** It is free, it protects against losing the projects, and per-project resets cover our needs.

## 6. What the guides need

1. **Job 2 B5/C3:** the "PARENT_TYPE organization → stop" branch will fire. Replace it with "send me the output of the read-only check" (section 4), run once for each project.
2. **Before Part B, a one-time owner step** (only if the check shows DRS enforced):
   - Grant self `roles/orgpolicy.policyAdmin` on the organization.
   - `gcloud org-policies reset iam.allowedPolicyMemberDomains --project=<each>`.
   - Wait 15 minutes.
   - If `sql.restrictPublicIp` or `gcp.resourceLocations` show up as enforced, reset them on both projects too.

   This must be a block the agent writes after seeing the check output, because the organization ID and the owner's roles must be known first.
3. **Job 2:** add `roles/cloudbuild.builds.builder` for `NUMBER-compute@developer.gserviceaccount.com` (Editor is no longer auto-granted), and create the runtime account `pos-fungsi` with `roles/cloudsql.client`, `roles/cloudsql.instanceUser` and `roles/firebasedataconnect.dataAdmin` (3e, runtime side). Consider pre-granting the event-function service-agent bindings that firebase-tools would otherwise try to add itself (3e, last bullet).
4. **Part E:** state that keys are blocked by the organization (`iam.managed.disableServiceAccountKeyCreation`), and widen the E3 error match. Keep Part E only as "ask me first; needs an org-policy exception".
5. **Job 1 Step 8:** do it only after DRS is reset. On a standalone organization, add the second person as Organization Owner as well.
6. **Job 1 Step 9 / Part D:** ask the owner to send the `gcloud organizations list` output. Org ID and customer ID are not secret, but the display name can show a domain or name, so tell them it may be blacked out.
