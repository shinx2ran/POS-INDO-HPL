# Job 2: connect GitHub to your two Google projects

Written Sun 6 Dec 2026. Do it right after job 1 (`docs/job1-guide-firebase.md`), any day; at the latest Sun 20 Dec. Allow about an hour.

**What this job does.** My changes reach Google only through GitHub (the "pipeline", section 4 of the proposal). In this job you tell each of your two Google projects: "trust this one GitHub repository, and let it deploy, but nothing else". You also register the app and switch on e-mail sign-in in each project, because the pipeline is not allowed to do those two things. You copy and paste; there is nothing to program and nothing to install on your computer. The commands run in **Cloud Shell**, a black command window inside Google's own website.

**The connection needs no password file.** Google checks a short-lived pass that GitHub issues for each run. The old fallback, a password file (Part E), is probably blocked by your Google Cloud organization's rules; using it would need an exception to those rules, which I would explain to you in writing first. Do Part E **only if I ask you**.

> **Never send me (or anyone) a password, a key, a code or a recovery code.** Not in this chat, not by e-mail, not as a screenshot. Nothing in Parts A to D asks you to. What you send me: the word "done", the two project IDs and the two project numbers (none of these is secret). Only when a step or Part F asks for it: a screenshot of a list of names or of a screen that looks different, or a text from Cloud Shell. Never a screenshot in Part E, and never of the code block in A5.

**Order:** Part A (GitHub safety, then the app's sign-in in the Firebase console), then Part B (practice copy), then Part C (production), then Part D (what to send me). If anything fails in Part B, stop and tell me before starting Part C.

**Menu names may differ a little** from what I write, because my build environment cannot open Google's or GitHub's help pages directly. If a screen looks different, send me a screenshot of that screen before clicking. The exceptions are Part E and the code block in A5: never take a screenshot there.

---

## Before you start

You need:

- The Chrome browser on your PC or laptop (not the phone).
- The Google account that owns the two projects (job 1). If Chrome is signed in to several Google accounts, check the round picture at the top right of every Google page: it must be the owner account.
- Your GitHub account, `shinx2ran`, with its password.
- Your phone, for the 2-step login codes.
- The two project IDs from job 1 (Firebase console, gear icon, **Project settings**, "Project ID"). Below they are called:
  - `<PRACTICE_PROJECT_ID>`: `indo-hpl-pos-latihan`, the project named "INDO HPL POS LATIHAN"
  - `<PRODUCTION_PROJECT_ID>`: `kasir-toko-ih`, the project named "Kasir Toko IH"

Nothing in this job costs money. Google does not charge for the connection itself.

### The values block (filled in once)

Every Cloud Shell step below uses the values in this block. I have filled them in; **do not change them**. You paste this block once, in step B3. The two project IDs are not in it: Cloud Shell asks you for them in steps B4 and C2.

```bash
cat > ~/job2-values.sh <<'EOF'
# Filled in by the agent on 6 Dec 2026. Do not change.
GITHUB_REPO="shinx2ran/POS-INDO-HPL"
GITHUB_OWNER_ID="6465917"        # the number of your GitHub account
GITHUB_REPO_ID="1484585802"      # the number of this repository
POOL_ID="github-actions"
PROVIDER_ID="pos-indo-hpl"
SA_NAME="github-deploy"
MAPPING="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.actor_id=assertion.actor_id,attribute.event_name=assertion.event_name,attribute.ref=assertion.ref,attribute.run_attempt=assertion.run_attempt"
EOF
source ~/job2-values.sh && echo "Values saved."
```

---

## Part A. GitHub safety and the app's sign-in (about 20 minutes)

### On GitHub

**A1. Switch on 2-step login on GitHub.**
Go to github.com and sign in. Click your profile picture (top right), then **Settings**. In the left menu, under "Access", click **Password and authentication**. Under "Two-factor authentication", click **Enable two-factor authentication**, choose the authenticator app on your phone (for example Google Authenticator; install it from the app store first if needed), scan the square code with it, and type the 6-digit number the app shows.
*You should see:* GitHub offers your **recovery codes**. Click **Download**, print the file or write the codes on paper, keep the paper with the shop's legal papers, delete the downloaded file, then click **I have saved my recovery codes**.
*If the page already says two-factor authentication is on:* nothing to do; go to A2.

**A2. Check who else can change the repository.**
Open github.com/shinx2ran/POS-INDO-HPL. Click **Settings** (the gear tab above the files). In the left menu, under "Access", click **Collaborators**.
*You should see:* nobody listed except you (GitHub may say you have not invited any collaborators).
*If anyone is listed:* do not remove anyone. Send me a screenshot of the list (it shows only names and pictures, nothing secret). I will tell you which to remove. You do not need to wait for my answer: carry on with A3.

**A3. Check the deploy keys page is empty.**
Still in **Settings**, in the left menu under "Security", click **Deploy keys**.
*You should see:* no keys. If any key is listed, do not delete it; send me a screenshot of the list (it shows only names, nothing secret).

### In the Firebase console, once for each project

The pipeline is not allowed to register the app or to switch on sign-in, so you do these two things by hand: first in the practice project, then in production.

**A4. Open the practice project.**
In Chrome, go to **console.firebase.google.com** and click the project **INDO HPL POS LATIHAN**.

**A5. Register the web app.**
On the project's start page, click the **Web** icon (`</>`) in the middle of the page. (If you see an **Add app** button instead, click it, then the `</>` icon.) App nickname: `kasir`. Leave the box **Also set up Firebase Hosting for this app** unticked. Click **Register app**.
Google then shows a block of code. Do not copy it, do not take a picture of it, and do not send it to anyone: the pipeline reads it by itself. Click **Continue to console**.
*You should see:* under the gear icon, **Project settings**, in "Your apps": a Web app named `kasir`.
*If `kasir` is already there:* do not add a second one. Go to A6.

**A6. Switch on e-mail sign-in.**
In the left menu, click **Authentication**. (It sits under **Security**; on older screens under **Build**. You can also type "Authentication" in the search box at the top.) If a **Get started** button shows, click it. Open the **Sign-in method** tab and click **Email/Password**. Switch on the first switch, **Email/Password**. Leave the second switch, **Email link (passwordless sign-in)**, off. Click **Save**.
*You should see:* Email/Password in the list, marked **Enabled**.

**A7. Do the same in production.**
Go back to the list of projects (click the Firebase logo at the top left). Open **Kasir Toko IH** and do A5 and A6 again there, with the same nickname `kasir`.
*You should see:* in both projects, the Web app `kasir` and Email/Password **Enabled**.

---

## Part B. The practice copy (about 20 minutes)

**B1. Open Google Cloud's console.**
In Chrome, go to **console.cloud.google.com**. This is the same Google as the Firebase console, with the same projects and the same sign-in. (The Firebase console has no Cloud Shell button; that is why we use this page.)
*You should see:* the Google Cloud welcome page, and your owner account's picture at the top right.

**B2. Open Cloud Shell.**
At the top right of the page, click the small **Activate Cloud Shell** button (a square with `>_` in it). A black panel opens at the bottom of the page. The first time, Google may show a short welcome text: click **Continue**. Wait until the last line ends with a `$` sign.
*Tip:* the button with a square and arrow on the Cloud Shell bar opens it in a bigger window. You can also go straight to **shell.cloud.google.com**.
*How to paste into Cloud Shell:* click inside the black panel, then press **Ctrl+V** (on a Mac **Cmd+V**), or right-click and choose **Paste**. After pasting, press **Enter** if the command has not started by itself. If Chrome asks whether to allow pasting, allow it.
*Rule for the whole job:* paste the next block only when the last line ends with `$` again and nothing is moving.

**B2a. Check the organization's rules (read-only).**
Your two projects sit under a Google Cloud "organization", which can have its own safety rules. This block only reads those rules. It changes nothing and shows no password; any e-mail address in the rules is shortened to `...@` and its domain. Paste it and wait one to three minutes, until the line `===== END` appears.
The first time, a window **Authorize Cloud Shell** may appear: click **Authorize**.

```bash
( P_LIST="indo-hpl-pos-latihan kasir-toko-ih"
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
RULES="iam.allowedPolicyMemberDomains iam.managed.allowedPolicyMembers
 iam.disableServiceAccountKeyCreation iam.managed.disableServiceAccountKeyCreation
 iam.automaticIamGrantsForDefaultServiceAccounts iam.workloadIdentityPoolProviders
 sql.restrictPublicIp gcp.resourceLocations gcp.restrictServiceUsage gcp.restrictNonCmekServices
 serviceuser.services cloudbuild.allowedWorkerPools cloudfunctions.restrictAllowedGenerations
 run.allowedIngress cloudfunctions.allowedIngressSettings run.requireInvokerIam run.managed.requireInvokerIam"
PYP='import json,re,sys
d=json.load(sys.stdin); out=[]
if sys.argv[1]=="v1":
    t=["reset to default"] if "restoreDefault" in d else []
    b=d.get("booleanPolicy"); l=d.get("listPolicy") or {}
    if b is not None: t.append("ON" if b.get("enforced") else "off")
    if l.get("allValues")=="ALLOW": t.append("allow all")
    if l.get("allValues")=="DENY": t.append("DENY ALL")
    if l.get("allowedValues"): t.append("only: "+", ".join(l["allowedValues"]))
    if l.get("deniedValues"): t.append("denied: "+", ".join(l["deniedValues"]))
    out=[(" ".join(t) or "not set")+" (v1)"]
else:
    s=d.get("spec") or {}; out=["reset to default"] if s.get("reset") else []
    for r in s.get("rules") or []:
        t=[]; v=r.get("values") or {}
        if "enforce" in r: t.append("ON" if r["enforce"] else "off")
        if r.get("allowAll"): t.append("allow all")
        if r.get("denyAll"): t.append("DENY ALL")
        if v.get("allowedValues"): t.append("only: "+", ".join(v["allowedValues"]))
        if v.get("deniedValues"): t.append("denied: "+", ".join(v["deniedValues"]))
        if r.get("parameters"): t.append("params: "+json.dumps(r["parameters"],separators=(",",":")))
        if r.get("condition"): t.append("(with condition)")
        out.append(" ".join(t) or "?")
print(re.sub(r"[\w.+-]+@","...@","; ".join(out) or "not set"))'
PYR='import json,os,sys
me="user:"+os.environ.get("ACCT","").lower()
r=[b.get("role","").replace("roles/","") for b in json.load(sys.stdin).get("bindings",[]) if me in [m.lower() for m in b.get("members",[])]]
print(", ".join(r) or "none")'
PYT='import json,sys
d=json.load(sys.stdin)
print("cannot read ("+str(d["error"].get("status",""))+")" if "error" in d else ("yes" if sys.argv[1] in d.get("permissions",[]) else "no"))'
E="$(mktemp)"; ORGS=""; QP=""; NOV2=""; ANC=""
DIS='SERVICE_DISABLED|has not been used in project'
ACCT="$(gcloud config get-value account 2>/dev/null </dev/null)"
TOKEN="$(gcloud auth print-access-token 2>/dev/null </dev/null)"
g() { CLOUDSDK_BILLING_QUOTA_PROJECT=LEGACY gcloud "$@" </dev/null 2>"$E" && return 0
  grep -qE "$DIS" "$E" || return 1
  CLOUDSDK_BILLING_QUOTA_PROJECT="$QP" gcloud "$@" </dev/null 2>"$E"; }
why() { if grep -qE "$DIS" "$E"; then W=SERVICE_DISABLED; else
  W="$(grep -oE 'PERMISSION_DENIED|INVALID_ARGUMENT|NOT_FOUND|FAILED_PRECONDITION|UNAUTHENTICATED' "$E" | head -1)"; fi
  echo "cannot read${W:+ ($W)}"; }
tip() { [ -n "$TOKEN" ] || { echo "cannot read"; return; }
  curl -s -m 20 -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
    -d "{\"permissions\":[\"$2\"]}" "https://cloudresourcemanager.googleapis.com/v1/$1:testIamPermissions" 2>/dev/null \
  | python3 -c "$PYT" "$2" 2>/dev/null || echo "cannot read"; }
lst() { S=""
  if L="$(g org-policies list "$1" --format='value(constraint)')"; then :
  elif grep -qE "$DIS" "$E" && L="$(g resource-manager org-policies list "$1" --format='value(constraint)')"; then S=" (v1)"
  else L="$(why)"; return; fi
  L="$(echo $L | sed 's#constraints/##g; s/ /, /g')"; L="${L:-none}$S"; }
rd() { case " $NOV2 " in *" $2 "*) ;; *)
    if J="$(g org-policies describe "$1" --project="$2" --effective --format=json)"; then
      V="$(printf '%s' "$J" | python3 -c "$PYP" v2 2>/dev/null)" || V="cannot read"; return; fi
    grep -qE "$DIS" "$E" || { V="$(why)"; return; }
    NOV2="$NOV2 $2";; esac
  case "$1" in *.managed.*) V="cannot read (SERVICE_DISABLED)"; return;; esac
  if J="$(g resource-manager org-policies describe "$1" --project="$2" --effective --format=json)"; then
    V="$(printf '%s' "$J" | python3 -c "$PYP" v1 2>/dev/null)" || V="cannot read"
  else V="$(why)"; fi; }
echo "===== ORGANIZATION CHECK (read-only, changes nothing) ====="
OKP=""
for P in $P_LIST; do
  QP="$P"; echo "--- Project $P"
  if ! X="$(g projects describe "$P" --format='value[separator=" / number "](name,projectNumber)')"; then
    echo "  $(why)"; continue; fi
  OKP="$OKP $P"; echo "  Name:   $X"
  if A="$(g projects get-ancestors "$P" --format='value[separator=" "](type,id)')"; then
    ANC=yes; ORG="$(echo "$A" | awk '$1=="organization"{print $2}')"
    [ -n "$ORG" ] && case " $ORGS " in *" $ORG "*) ;; *) ORGS="$ORGS $ORG";; esac
    PA="$(echo "$A" | tail -n +2 | paste -sd'>' - | sed 's/>/ > /g')"; echo "  Parent: ${PA:-none}"
  else echo "  Parent: $(why)"; fi
  lst --project="$P"; echo "  Rules set on the project itself: $L"
  echo "  You may change rules on this project: $(tip "projects/$P" orgpolicy.policy.set)"
done
echo "--- Effective rules on:$(echo "$OKP" | sed 's/ / | /2g')"
for C in $RULES; do
  LINE=""; PREV=""
  for P in $OKP; do
    QP="$P"; rd "$C" "$P"
    if [ -z "$LINE" ]; then LINE="$V"; elif [ "$V" = "$PREV" ]; then LINE="$LINE | same"; else LINE="$LINE | $V"; fi
    PREV="$V"
  done
  printf '  %-48s %s\n' "$C" "${LINE:-cannot read}"
done
for ORG in $ORGS; do
  echo "--- Organization $ORG"
  C="$(g organizations describe "$ORG" --format='value(owner.directoryCustomerId)')" && C="${C:-none}" || C="$(why)"
  echo "  Workspace / Cloud Identity customer: $C"
  R="$(g organizations get-iam-policy "$ORG" --format=json)" \
    && R="$(printf '%s' "$R" | ACCT="$ACCT" python3 -c "$PYR" 2>/dev/null || echo "cannot read")" || R="$(why)"
  echo "  Your roles on the organization: $R"
  echo "  You may change rules (orgpolicy.policy.set): $(tip "organizations/$ORG" orgpolicy.policy.set)"
  echo "  You may give roles (organizations.setIamPolicy): $(tip "organizations/$ORG" resourcemanager.organizations.setIamPolicy)"
  lst --organization="$ORG"; echo "  Rules set on the organization: $L"
done
if [ -n "$ORGS" ]; then :; elif [ -n "$ANC" ]; then echo "--- No organization found above the projects."
else echo "--- Organization: cannot read"; fi
rm -f "$E"; echo "===== END. Take a screenshot of everything from ORGANIZATION CHECK to END. =====" )
```

*You should see:* lines from `===== ORGANIZATION CHECK` down to `===== END`. Some lines may say `cannot read` or end in `(v1)`; that is fine.
**Send me a screenshot of the output**, from `ORGANIZATION CHECK` to `END`. If it does not fit, open Cloud Shell in the bigger window (tip in B2) or take two screenshots. **Then wait for my answer before B3.** I may send you one more short block to paste first.

**B3. Save the values.**
Paste this block (the same values block as in "Before you start"; it is printed again here so you need not scroll up):

```bash
cat > ~/job2-values.sh <<'EOF'
# Filled in by the agent on 6 Dec 2026. Do not change.
GITHUB_REPO="shinx2ran/POS-INDO-HPL"
GITHUB_OWNER_ID="6465917"        # the number of your GitHub account
GITHUB_REPO_ID="1484585802"      # the number of this repository
POOL_ID="github-actions"
PROVIDER_ID="pos-indo-hpl"
SA_NAME="github-deploy"
MAPPING="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.repository_id=assertion.repository_id,attribute.repository_owner_id=assertion.repository_owner_id,attribute.actor_id=assertion.actor_id,attribute.event_name=assertion.event_name,attribute.ref=assertion.ref,attribute.run_attempt=assertion.run_attempt"
EOF
source ~/job2-values.sh && echo "Values saved."
```

*You should see:* `Values saved.`

**B4. Tell Cloud Shell the practice project ID.**
Paste this single line, press Enter, then type (or paste) `<PRACTICE_PROJECT_ID>` and press Enter again:

```bash
read -r -p "Type the PRACTICE project ID, then press Enter: " PROJECT_ID
```

*You should see:* the question, your answer, and then the `$` prompt again.

**B5. Save the practice settings and check the project.**
Paste this block:

```bash
STAGE=""; source ~/job2-values.sh
CONDITION="assertion.repository_owner_id == '${GITHUB_OWNER_ID}' && assertion.repository_id == '${GITHUB_REPO_ID}'"
PROJECT_NUMBER=""; [ -n "$PROJECT_ID" ] && PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
if [ ! -s ~/job2-values.sh ]; then
  echo "STOP: values missing. Paste the values block (B3) again, then do B4 and B5."
elif [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then
  echo "STOP: project ID or number missing. Do B4 again, then B5."
elif [ -z "${PROJECT_ID//[0-9]/}" ]; then
  echo "STOP: that is the project number, not the project ID. Do B4 again with the ID (it has letters), then B5."
elif grep -qxE "declare -[-a-z]+ PROJECT_ID=\"${PROJECT_ID}\"" ~/job2-production.env 2>/dev/null; then
  echo "STOP: that is the PRODUCTION project ID. Do B4 again with the PRACTICE ID, then B5."
else
  STAGE="practice"
  { cat ~/job2-values.sh; declare -p PROJECT_ID PROJECT_NUMBER SA_EMAIL STAGE CONDITION; } > ~/job2-${STAGE}.env
  gcloud projects describe "$PROJECT_ID" \
    --format="table(name,projectId,projectNumber,parent.type:label=PARENT_TYPE,parent.id:label=PARENT_ID)"
  echo "Project number: ${PROJECT_NUMBER}"
fi
```

The first time, a window **Authorize Cloud Shell** may appear: click **Authorize**.
*You should see:* a small table with NAME `INDO HPL POS LATIHAN`, your practice project ID, a long project number, PARENT_TYPE `organization` and PARENT_ID (the organization number from B2a). Then a line `Project number:` followed by the same long number.
*If the name is "Kasir Toko IH" (production):* you typed the wrong ID. Go back to B4.
*If you have not yet had my answer to your B2a screenshot, or PARENT_TYPE says `folder`:* stop and tell me before going on.
*If a line starts with `STOP:`:* nothing was saved. Do what the line says.

**B6. Switch on the Google services the pipeline uses.**
Paste this block. It can take one to three minutes.

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  gcloud services enable \
    iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
    cloudresourcemanager.googleapis.com serviceusage.googleapis.com cloudbilling.googleapis.com \
    firebase.googleapis.com firebasehosting.googleapis.com firebasedataconnect.googleapis.com \
    sqladmin.googleapis.com identitytoolkit.googleapis.com secretmanager.googleapis.com \
    --project="$PROJECT_ID" \
  && gcloud services enable \
    cloudfunctions.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
    run.googleapis.com eventarc.googleapis.com pubsub.googleapis.com storage.googleapis.com \
    cloudscheduler.googleapis.com monitoring.googleapis.com \
    --project="$PROJECT_ID" \
  && echo "Services are on."
fi
```

*You should see:* up to two lines ending in `finished successfully`, then `Services are on.` (If every service was already on, only `Services are on.` appears.) Switching a service on costs nothing by itself.

**B7. Create the deploy account.**
This is a robot account that only the pipeline uses. It has no password.

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  gcloud iam service-accounts describe "$SA_EMAIL" --project="$PROJECT_ID" >/dev/null 2>&1 \
    || gcloud iam service-accounts create "$SA_NAME" --project="$PROJECT_ID" \
         --display-name="GitHub deploy for ${GITHUB_REPO}"
  gcloud iam service-accounts describe "$SA_EMAIL" --project="$PROJECT_ID" --format="value(email)"
fi
```

*You should see:* `Created service account [github-deploy]` (only the first time), then the account's address, which ends in `.iam.gserviceaccount.com`.

**B8. Give the deploy account what it needs.**
It may put the app on the website, update the server function, update the database layout, change the database settings, and set up Google's alert e-mails. It cannot add people to your project. It can run programs inside your project, so treat access to the repository like access to the project.

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  for ROLE in roles/firebasehosting.admin roles/firebasedataconnect.admin roles/cloudsql.admin \
      roles/cloudfunctions.admin roles/iam.serviceAccountUser roles/serviceusage.serviceUsageConsumer \
      roles/run.admin roles/artifactregistry.admin roles/cloudscheduler.admin roles/firebaseauth.admin \
      roles/monitoring.alertPolicyEditor roles/monitoring.notificationChannelEditor; do
    gcloud projects add-iam-policy-binding "$PROJECT_ID" \
      --member="serviceAccount:${SA_EMAIL}" --role="$ROLE" --condition=None --format=none \
      && echo "added $ROLE"
  done
fi
```

*You should see:* twelve lines that start with `added roles/`, each after a line `Updated IAM policy for project`.
*If you see "does not exist":* the account from B7 is still being set up. Wait one minute and paste the same block again.

**B9. Create the GitHub "pool".**
The pool is the place in Google where outside systems are allowed to knock.

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  gcloud iam workload-identity-pools describe "$POOL_ID" --project="$PROJECT_ID" --location=global >/dev/null 2>&1 \
    || gcloud iam workload-identity-pools create "$POOL_ID" --project="$PROJECT_ID" --location=global \
         --display-name="GitHub Actions"
  echo "Pool step finished."
fi
```

*You should see:* `Created workload identity pool [github-actions]` (only the first time), then `Pool step finished.`

**B10. Tell the pool to accept only this one repository.**
This adds GitHub as the only allowed caller, and only for runs of `shinx2ran/POS-INDO-HPL`, checked by the repository's and your account's fixed numbers rather than by their names.

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  if gcloud iam workload-identity-pools providers describe "$PROVIDER_ID" --project="$PROJECT_ID" \
       --location=global --workload-identity-pool="$POOL_ID" >/dev/null 2>&1; then
    gcloud iam workload-identity-pools providers update-oidc "$PROVIDER_ID" --project="$PROJECT_ID" \
      --location=global --workload-identity-pool="$POOL_ID" \
      --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"
  else
    gcloud iam workload-identity-pools providers create-oidc "$PROVIDER_ID" --project="$PROJECT_ID" \
      --location=global --workload-identity-pool="$POOL_ID" \
      --display-name="POS-INDO-HPL repository" \
      --issuer-uri="https://token.actions.githubusercontent.com" \
      --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"
  fi
fi
```

*You should see:* `Created workload identity pool provider [pos-indo-hpl]` (or `Updated ...` if you run it a second time).
*If you see NOT_FOUND about the pool:* wait one minute and paste the same block again.

**B11. Let the repository use the deploy account.**

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" --project="$PROJECT_ID" \
    --role="roles/iam.workloadIdentityUser" \
    --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/attribute.repository_id/${GITHUB_REPO_ID}" \
    --condition=None --format=none && echo "The repository may now use ${SA_EMAIL}"
fi
```

*You should see:* `Updated IAM policy for serviceAccount`, then `The repository may now use github-deploy@...`.

**B12. Check the result, and note the two values for me.**

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  ACCOUNT_CHECK="MISSING"
  gcloud iam service-accounts describe "$SA_EMAIL" --project="$PROJECT_ID" >/dev/null 2>&1 && ACCOUNT_CHECK="found"
  PROVIDER_CHECK="$(gcloud iam workload-identity-pools providers describe "$PROVIDER_ID" --project="$PROJECT_ID" \
    --location=global --workload-identity-pool="$POOL_ID" --format='value(state)' 2>/dev/null)"
  RULE_CHECK="$(gcloud iam workload-identity-pools providers describe "$PROVIDER_ID" --project="$PROJECT_ID" \
    --location=global --workload-identity-pool="$POOL_ID" --format='value(attributeCondition)' 2>/dev/null)"
  echo
  echo "For:             ${STAGE}"
  echo "Project ID:      ${PROJECT_ID}"
  echo "Project number:  ${PROJECT_NUMBER}"
  echo "Deploy account:  ${ACCOUNT_CHECK}"
  echo "Provider:        ${PROVIDER_CHECK:-MISSING}"
  echo "Rule:            ${RULE_CHECK:-MISSING}"
fi
```

*You should see:* six lines:

- `For:` `practice`
- `Project ID:` your practice project ID
- `Project number:` a long number
- `Deploy account:` `found`
- `Provider:` `ACTIVE`
- `Rule:` a line that mentions `6465917` and `1484585802`

*If a line says `MISSING`:* wait one minute and paste the same block again. If it still says `MISSING`, or Provider shows anything other than `ACTIVE`, stop and tell me.
Write down the project ID and the project number, or copy them: select the text with the mouse, then press **Ctrl+C** (Mac **Cmd+C**) or right-click and choose **Copy**. Neither is secret. (The project number is also shown in the Firebase console, gear icon, **Project settings**.)

**B13. Tell me the practice copy is done.**
Send me one line: `Job 2 practice done: <PRACTICE_PROJECT_ID>, number <PRACTICE_PROJECT_NUMBER>`. I can then start testing on the practice copy while you do Part C.

---

## Part C. Production (about 20 minutes)

The same steps, with one difference that matters: Google will accept a production run **only if you started it yourself**, by pressing **Run workflow** on GitHub while signed in as `shinx2ran`. A run started any other way (by a change I send, by a timer, by anyone else, or by pressing **Re-run** on an earlier run) is refused by Google. This is how "a release to production waits for your approval click" is kept.

(Why not GitHub's own "required approval" button: GitHub offers it for a private repository only on its Enterprise plan. The rule above gives a similar lock at no cost: the button can only be pressed by someone signed in to GitHub as you.)

Every block is printed again below, so you never copy a block from Part B. Paste them in order.

**C1. Open Cloud Shell.** If it is still open from Part B, click inside it and press Enter once. If it was closed, do B1 and B2 again. You do not need B3 again: the values are saved.

**C2. Tell Cloud Shell the production project ID.**
Paste this line, press Enter, then type `<PRODUCTION_PROJECT_ID>` and press Enter:

```bash
read -r -p "Type the PRODUCTION project ID, then press Enter: " PROJECT_ID
```

**C3. Save the production settings and check the project.**
This block differs from B5: its rule also demands "started by hand", "started from your account" and "not a re-run".

```bash
STAGE=""; source ~/job2-values.sh
CONDITION="assertion.repository_owner_id == '${GITHUB_OWNER_ID}' && assertion.repository_id == '${GITHUB_REPO_ID}' && assertion.event_name == 'workflow_dispatch' && assertion.actor_id == '${GITHUB_OWNER_ID}' && assertion.run_attempt == '1'"
PROJECT_NUMBER=""; [ -n "$PROJECT_ID" ] && PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
if [ ! -s ~/job2-values.sh ]; then
  echo "STOP: values missing. Paste the values block (B3) again, then do C2 and C3."
elif [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then
  echo "STOP: project ID or number missing. Do C2 again, then C3."
elif [ -z "${PROJECT_ID//[0-9]/}" ]; then
  echo "STOP: that is the project number, not the project ID. Do C2 again with the ID (it has letters), then C3."
elif grep -qxE "declare -[-a-z]+ PROJECT_ID=\"${PROJECT_ID}\"" ~/job2-practice.env 2>/dev/null; then
  echo "STOP: that is the PRACTICE project ID. Do C2 again with the PRODUCTION ID, then C3."
else
  STAGE="production"
  { cat ~/job2-values.sh; declare -p PROJECT_ID PROJECT_NUMBER SA_EMAIL STAGE CONDITION; } > ~/job2-${STAGE}.env
  gcloud projects describe "$PROJECT_ID" \
    --format="table(name,projectId,projectNumber,parent.type:label=PARENT_TYPE,parent.id:label=PARENT_ID)"
  echo "Project number: ${PROJECT_NUMBER}"
fi
```

*You should see:* a small table with NAME `Kasir Toko IH`, your production project ID, a long project number, PARENT_TYPE `organization` and PARENT_ID (the same organization number as in B2a). Then a line `Project number:` followed by the same long number.
*If it says "LATIHAN":* you typed the practice ID. Go back to C2.
*If PARENT_TYPE says `folder`, or PARENT_ID differs from B2a:* stop and tell me before going on.
*If a line starts with `STOP:`:* nothing was saved. Do what the line says.

**C4. Switch on the Google services (same as B6).** It can take one to three minutes.

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  gcloud services enable \
    iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
    cloudresourcemanager.googleapis.com serviceusage.googleapis.com cloudbilling.googleapis.com \
    firebase.googleapis.com firebasehosting.googleapis.com firebasedataconnect.googleapis.com \
    sqladmin.googleapis.com identitytoolkit.googleapis.com secretmanager.googleapis.com \
    --project="$PROJECT_ID" \
  && gcloud services enable \
    cloudfunctions.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
    run.googleapis.com eventarc.googleapis.com pubsub.googleapis.com storage.googleapis.com \
    cloudscheduler.googleapis.com monitoring.googleapis.com \
    --project="$PROJECT_ID" \
  && echo "Services are on."
fi
```

*You should see:* up to two lines ending in `finished successfully`, then `Services are on.`

**C5. Create the deploy account (same as B7).**

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  gcloud iam service-accounts describe "$SA_EMAIL" --project="$PROJECT_ID" >/dev/null 2>&1 \
    || gcloud iam service-accounts create "$SA_NAME" --project="$PROJECT_ID" \
         --display-name="GitHub deploy for ${GITHUB_REPO}"
  gcloud iam service-accounts describe "$SA_EMAIL" --project="$PROJECT_ID" --format="value(email)"
fi
```

*You should see:* `Created service account [github-deploy]` (only the first time), then the account's address.

**C6. Give the deploy account what it needs (same as B8).**

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  for ROLE in roles/firebasehosting.admin roles/firebasedataconnect.admin roles/cloudsql.admin \
      roles/cloudfunctions.admin roles/iam.serviceAccountUser roles/serviceusage.serviceUsageConsumer \
      roles/run.admin roles/artifactregistry.admin roles/cloudscheduler.admin roles/firebaseauth.admin \
      roles/monitoring.alertPolicyEditor roles/monitoring.notificationChannelEditor; do
    gcloud projects add-iam-policy-binding "$PROJECT_ID" \
      --member="serviceAccount:${SA_EMAIL}" --role="$ROLE" --condition=None --format=none \
      && echo "added $ROLE"
  done
fi
```

*You should see:* twelve lines that start with `added roles/`. If you see "does not exist", wait one minute and paste the same block again.

**C7. Create the GitHub "pool" (same as B9).**

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  gcloud iam workload-identity-pools describe "$POOL_ID" --project="$PROJECT_ID" --location=global >/dev/null 2>&1 \
    || gcloud iam workload-identity-pools create "$POOL_ID" --project="$PROJECT_ID" --location=global \
         --display-name="GitHub Actions"
  echo "Pool step finished."
fi
```

*You should see:* `Created workload identity pool [github-actions]` (only the first time), then `Pool step finished.`

**C8. Tell the pool to accept only this one repository (same as B10).**

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  if gcloud iam workload-identity-pools providers describe "$PROVIDER_ID" --project="$PROJECT_ID" \
       --location=global --workload-identity-pool="$POOL_ID" >/dev/null 2>&1; then
    gcloud iam workload-identity-pools providers update-oidc "$PROVIDER_ID" --project="$PROJECT_ID" \
      --location=global --workload-identity-pool="$POOL_ID" \
      --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"
  else
    gcloud iam workload-identity-pools providers create-oidc "$PROVIDER_ID" --project="$PROJECT_ID" \
      --location=global --workload-identity-pool="$POOL_ID" \
      --display-name="POS-INDO-HPL repository" \
      --issuer-uri="https://token.actions.githubusercontent.com" \
      --attribute-mapping="$MAPPING" --attribute-condition="$CONDITION"
  fi
fi
```

*You should see:* `Created workload identity pool provider [pos-indo-hpl]` (or `Updated ...`). If you see NOT_FOUND about the pool, wait one minute and paste the same block again.

**C9. Let the repository use the deploy account (same as B11).**

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" --project="$PROJECT_ID" \
    --role="roles/iam.workloadIdentityUser" \
    --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL_ID}/attribute.repository_id/${GITHUB_REPO_ID}" \
    --condition=None --format=none && echo "The repository may now use ${SA_EMAIL}"
fi
```

*You should see:* `Updated IAM policy for serviceAccount`, then `The repository may now use github-deploy@...`.

**C10. Check the result, and note the two values for me (same as B12).**

```bash
if [ -z "$STAGE" ] || [ -z "$PROJECT_ID" ] || [ -z "$PROJECT_NUMBER" ]; then echo "STOP: settings missing. See Part F."; else
  ACCOUNT_CHECK="MISSING"
  gcloud iam service-accounts describe "$SA_EMAIL" --project="$PROJECT_ID" >/dev/null 2>&1 && ACCOUNT_CHECK="found"
  PROVIDER_CHECK="$(gcloud iam workload-identity-pools providers describe "$PROVIDER_ID" --project="$PROJECT_ID" \
    --location=global --workload-identity-pool="$POOL_ID" --format='value(state)' 2>/dev/null)"
  RULE_CHECK="$(gcloud iam workload-identity-pools providers describe "$PROVIDER_ID" --project="$PROJECT_ID" \
    --location=global --workload-identity-pool="$POOL_ID" --format='value(attributeCondition)' 2>/dev/null)"
  echo
  echo "For:             ${STAGE}"
  echo "Project ID:      ${PROJECT_ID}"
  echo "Project number:  ${PROJECT_NUMBER}"
  echo "Deploy account:  ${ACCOUNT_CHECK}"
  echo "Provider:        ${PROVIDER_CHECK:-MISSING}"
  echo "Rule:            ${RULE_CHECK:-MISSING}"
fi
```

*You should see:* `For:` `production`, your production project ID, a long project number, `found`, `ACTIVE`, and a `Rule:` line that also contains `workflow_dispatch` and `run_attempt == '1'`. If the Rule line lacks either, stop and tell me. If a line says `MISSING`, wait one minute and paste the same block again; if it still says `MISSING`, or Provider shows anything other than `ACTIVE`, stop and tell me.
Write down (or copy) the production project ID and project number for Part D.

**C11.** Close Cloud Shell (the X on its bar). Nothing needs saving.

---

## Part D. What to send me

One message, with only this:

```text
Job 2 done. Web app kasir registered and Email/Password on, in both projects.
Practice: <PRACTICE_PROJECT_ID>, number <PRACTICE_PROJECT_NUMBER>
Production: <PRODUCTION_PROJECT_ID>, number <PRODUCTION_PROJECT_NUMBER>
```

The numbers are the long project numbers from B12 and C10. Nothing else is needed. If you stopped because of an error in Part B or C, the error text from Cloud Shell is fine to send; it contains no secrets.

**What happens next.** I add the pipeline files to the repository and run a first test on the practice copy. For production, I will ask you once to open the repository's **Actions** tab, choose the release, and press **Run workflow**. That same button is your approval for every production release afterwards. Every job on production, including a read-only health check, starts with your own **Run workflow** click; I cannot start one myself.

**Never press Re-run on a production run.** If a production run fails, press **Run workflow** again instead. Google refuses re-runs on production.

Job 9 will include a 5-minute Cloud Shell step like this one, for the nightly copy. Please do not delete or re-create the GitHub repository, and tell me before renaming it.

---

## Part E. Fallback: the password file. ONLY IF I ASK YOU

> Skip this part unless I write "please do Part E for practice" (or "for production"). If I do, I name the project, and you do it for that project only. If I ask for this for production, I will first explain in writing what it changes about your approval click, and you decide.

A password file (Google calls it a service account key) works like a password for the deploy account, and it does not expire by itself. It goes into exactly one place: a **Secret** on GitHub's settings page. It must never be e-mailed, sent in chat, photographed, printed, or saved on your computer, Google Drive or a USB stick. Your projects belong to a Google Cloud organization (see B2a), and its rules usually block these files. Then E3 is refused. That is expected: tell me, and I will not ask you to change that rule without explaining it in writing first.

**E1.** Open Cloud Shell (B1 and B2).

**E2. Load the saved settings** for the project I named. For practice:

```bash
source ~/job2-practice.env && echo "Ready for ${SA_EMAIL}"
```

For production, use `~/job2-production.env` instead.
*You should see:* `Ready for github-deploy@...`. If it says `No such file`, do B3 to B5 (or B3, C2, C3) again first.

**E3. Create the file in Cloud Shell, as one line.**

```bash
gcloud iam service-accounts keys create ~/deploy-key-full.json --iam-account="$SA_EMAIL" --project="$PROJECT_ID" \
  && { if command -v jq >/dev/null; then jq -c . ~/deploy-key-full.json > ~/deploy-key.json; else cp ~/deploy-key-full.json ~/deploy-key.json; fi; } \
  && rm -f ~/deploy-key-full.json && echo "File ready. Now open it, copy it, paste it into GitHub, delete it."
```

*You should see:* `created key [...] of type [json]`, then `File ready...`.
*If you see `disableServiceAccountKeyCreation` (in any form, for example `iam.managed.disableServiceAccountKeyCreation`) or `FAILED_PRECONDITION`:* the organization blocks password files. Stop and tell me. Do nothing else.

**E4. Open the file and copy it.**

```bash
cloudshell edit ~/deploy-key.json
```

The Cloud Shell editor opens and shows the file (one long line starting with `{"type":"service_account"`). Click inside the text, press **Ctrl+A** (select all), then **Ctrl+C** (copy). On a Mac: Cmd+A, Cmd+C.
**Do not take a screenshot or photo of this screen, even if it looks different from this guide; describe it to me in words instead.**

**E5. Paste it into GitHub as a Secret.**
In GitHub: **Settings**, **Secrets and variables**, **Actions**, then the **Secrets** tab (not Variables). Click **New repository secret**. Name: `PRACTICE_GCP_SA_KEY` (for production: `PRODUCTION_GCP_SA_KEY`). In the **Secret** box press Ctrl+V. Click **Add secret**.
*You should see:* the name in the list and no value. That is normal: GitHub never shows a secret again, not even to you.

**E6. Delete the file from Cloud Shell.**
Close the editor's tab with the file (if asked to save, choose **Don't save**). Click **Open Terminal** on the Cloud Shell bar to get the black window back, and paste:

```bash
rm -f ~/deploy-key.json ~/deploy-key-full.json; ls ~/deploy-key* 2>/dev/null || echo "Deleted. No copy left in Cloud Shell."
```

*You should see:* `Deleted. No copy left in Cloud Shell.`

**E7. Clear your clipboard.** Copy any harmless word (for example the word "done" on this page). On Windows, if you use clipboard history (Windows key + V), open it and click **Clear all**.

**E8. Tell me:** `Key added for practice` (or production). Never the key itself.

**If a password file may have leaked** (sent somewhere, shown on a screen share, saved by mistake): tell me at once, then switch it off in Cloud Shell. For practice (for production use `~/job2-production.env`):

```bash
if source ~/job2-practice.env && [ -n "$SA_EMAIL" ] && [ -n "$PROJECT_ID" ]; then
  for K in $(gcloud iam service-accounts keys list --iam-account="$SA_EMAIL" --project="$PROJECT_ID" \
      --managed-by=user --format="value(name.basename())"); do
    gcloud iam service-accounts keys delete "$K" --iam-account="$SA_EMAIL" --project="$PROJECT_ID" --quiet
  done
  if LEFT="$(gcloud iam service-accounts keys list --iam-account="$SA_EMAIL" --project="$PROJECT_ID" \
      --managed-by=user --format="value(name.basename())")" && [ -z "$LEFT" ]; then
    echo "All password files for ${SA_EMAIL} are switched off."
  else
    echo "$LEFT"; echo "NOT DONE: a password file may still work. Tell me at once and send me the lines above."
  fi
else
  echo "NOT DONE: saved settings missing. Do B3 to B5 (for production: B3, C2, C3), then paste this block again."
fi
```

*You should see:* `All password files for github-deploy@... are switched off.` If a line starts with `NOT DONE:`, do what it says. The lines above it hold no secret.
The pipeline then stops working until a new file is made (E3 to E8).

---

## Part F. If something goes wrong

| What you see | What it means and what to do |
|---|---|
| `PERMISSION_DENIED`, `does not have permission`, or `not found or permission denied` on a project | Cloud Shell is signed in with another Google account, or the project ID has a typo. Check the picture at the top right is the owner account; then redo B4 and B5 (or C2 and C3). |
| `billing` or `Blaze` when switching services on (B6 or C4) | The project is not on the Blaze plan yet. Finish job 1, step 4, then paste the same block again. |
| `ALREADY_EXISTS` | That part was done before. Carry on with the next step. |
| `NOT_FOUND` or `does not exist` right after creating something | Google needs a moment. Wait one minute, then paste the same block again. |
| Cloud Shell asks a question ending in `(y/N)` | In this job that question asks to switch on a Google service: type `y` and press Enter. If it asks anything about deleting, type `n` and send me the text. |
| `STOP: settings missing`, or Cloud Shell was closed or says "reconnecting" | The session lost its settings. In Part B paste `source ~/job2-practice.env`; in Part C paste `source ~/job2-production.env`. Then paste the block you were on again. If that says `No such file`, start again at B3 for practice, or at B3 and then C2 for production. Repeating any step is safe. |
| Any other line that starts with `STOP:` | That block changed nothing. Do what the line says. |
| Pasting does nothing | Click inside the black panel first, then Ctrl+V (Mac Cmd+V), or right-click and Paste. |
| An "Authorize Cloud Shell" window appears | Click **Authorize**. If you clicked Reject, paste the same block again and choose Authorize. |
| GitHub shows no **Settings** tab | You are not signed in as `shinx2ran`, or the window is narrow: look under the `...` menu at the end of the tabs. |
| A Google, Firebase or GitHub screen looks different from this guide | Stop and send me a screenshot of that screen. Never a screenshot of a password file, a recovery code, the block of code Firebase shows in A5, the Secrets page while you are typing a secret, or anything in Part E. |
| You lost your phone for GitHub's 2-step login | Use one of the paper recovery codes from A1 to sign in, then set up the new phone. |
| You pasted something into the wrong place | Tell me what and where. If it was the password file (Part E), follow "If a password file may have leaked". |
