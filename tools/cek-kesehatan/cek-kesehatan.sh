#!/usr/bin/env bash
# Cek kesehatan (health check): READS one Google project and writes a PASS / FAIL / CANNOT-READ / NOTE
# table. Changes nothing. Used by .github/workflows/periksa.yml; can also run locally.
# How to read the result: docs/notes/cek-kesehatan.md. Setup it checks: docs/job2-guide-github-google.md.
#
#   bash tools/cek-kesehatan/cek-kesehatan.sh --label latihan|produksi \
#        --project-id <ID> --project-number <NUMBER> [--summary <file>] [--dry-run] [--local] [--user-project]
#   bash tools/cek-kesehatan/cek-kesehatan.sh --auth-refused latihan|produksi [--summary <file>]
#
#   --dry-run       print every call it would make (method, URL, permission it needs); calls nothing,
#                   not even gcloud.
#   --local         run with your own gcloud sign-in instead of the deploy account (identity row is NOTE,
#                   your account name is not printed).
#   --user-project  send x-goog-user-project: <project id> (some APIs need it with a person's sign-in).
#   --auth-refused  only write the "Google refused the sign-in" explanation (used by the workflow when
#                   the sign-in step failed) and exit 0.
#
# Read-only by construction: every HTTP call goes through api(), which allows only plain
# https://<name>.googleapis.com/<path> URLs (no "#", "@" or spaces), with GET and, as the only POSTs,
# Resource Manager ":testIamPermissions" and ":getIamPolicy" (both read-only; Google defines them as POST).
# gcloud is used only for "config get-value account", "auth list" and "auth print-access-token".
# gcloud itself makes two token-exchange POSTs to get that token (sts.googleapis.com/v1/token and
# iamcredentials.googleapis.com/...:generateAccessToken); they turn the GitHub sign-in into a Google
# access token and change nothing in the project.
# The token is written to a 0600 header file read by curl (-H @file): it is never on a command line
# and never printed. In GitHub Actions it is also registered with ::add-mask::.
#
# Exit: 0 when nothing FAILED (CANNOT-READ and NOTE do not fail the run), 1 when a check FAILED or the
# check stopped early (the rows that finished are still written),
# 2 on wrong arguments.

set -u -o pipefail

# ---- What job 2 set up (docs/job2-guide-github-google.md) --------------------------------------
SA_NAME="github-deploy"
EXPECTED_REGION="asia-southeast2"
OWNER_ACTOR_ID="6465917"
WEB_APP_NAME="kasir"

# B8 / C6: the deploy account's project roles, exactly.
B8_ROLES=(
  roles/firebasehosting.admin roles/firebasedataconnect.admin roles/cloudsql.admin
  roles/cloudfunctions.admin roles/iam.serviceAccountUser roles/serviceusage.serviceUsageConsumer
  roles/run.admin roles/artifactregistry.admin roles/cloudscheduler.admin roles/firebaseauth.admin
  roles/monitoring.alertPolicyEditor roles/monitoring.notificationChannelEditor
)
# Release guide Part 1 block 3 gives the deploy account one more project role after job 2. With it,
# "firebase deploy" can see that the function secrets exist; it cannot read one. Expected once the owner
# has done that block; until then the section "Permissions the release pipeline will need" lists the gap.
# Any other role beyond B8 is still a FAIL.
RILIS_ROLES=(roles/secretmanager.viewer)

# B6 / C4: services switched on.
SERVICES=(
  iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com
  cloudresourcemanager.googleapis.com serviceusage.googleapis.com cloudbilling.googleapis.com
  firebase.googleapis.com firebasehosting.googleapis.com firebasedataconnect.googleapis.com
  sqladmin.googleapis.com identitytoolkit.googleapis.com secretmanager.googleapis.com
  cloudfunctions.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com
  run.googleapis.com eventarc.googleapis.com pubsub.googleapis.com storage.googleapis.com
  cloudscheduler.googleapis.com monitoring.googleapis.com
)

# One sample permission per B8 role ("role|permission"). Holding it shows the role (or a bigger one) is there.
ROLE_MARKERS=(
  "roles/firebasehosting.admin|firebasehosting.sites.update"
  "roles/firebasedataconnect.admin|firebasedataconnect.services.create"
  "roles/cloudsql.admin|cloudsql.users.create"
  "roles/cloudfunctions.admin|cloudfunctions.functions.setIamPolicy"
  "roles/iam.serviceAccountUser|iam.serviceAccounts.actAs"
  "roles/serviceusage.serviceUsageConsumer|serviceusage.services.use"
  "roles/run.admin|run.services.setIamPolicy"
  "roles/artifactregistry.admin|artifactregistry.repositories.create"
  "roles/cloudscheduler.admin|cloudscheduler.jobs.create"
  "roles/firebaseauth.admin|firebaseauth.configs.update"
  "roles/monitoring.alertPolicyEditor|monitoring.alertPolicies.create"
  "roles/monitoring.notificationChannelEditor|monitoring.notificationChannels.create"
)

# Permissions the deploy account must NOT have ("permission|why"). B8 says it cannot add people.
MUST_NOT=(
  "resourcemanager.projects.setIamPolicy|could add people to the project"
  "resourcemanager.projects.delete|could delete the project"
  "iam.serviceAccountKeys.create|could make password files"
  "serviceusage.services.enable|could switch services on (owner does that in B6/C4)"
  "firebase.clients.create|could register apps (owner does that in A5)"
  "secretmanager.versions.access|could read the PIN and link peppers and the assistant key"
)

# The permission each read of this check needs ("check|permission"); tested so a refused read is explained.
READ_PERMS=(
  "Project name and number|resourcemanager.projects.get"
  "Billing (Blaze) on|resourcemanager.projects.get"
  "Services from B6/C4 on|serviceusage.services.list"
  "Firebase added to the project|firebase.projects.get"
  "Web app \"kasir\" registered (A5)|firebase.clients.list"
  "Web app config readable (for the build)|firebase.clients.get"
  "Email/Password sign-in on (A6)|firebaseauth.configs.get"
  "Deploy account roles = B8/C6 (read from the project's role list)|resourcemanager.projects.getIamPolicy"
  "SQL Connect (Data Connect) service|firebasedataconnect.services.list"
  "Cloud SQL instance|cloudsql.instances.list"
  "Newest good database backup|cloudsql.backupRuns.list"
  "Functions runtime account pos-fungsi|iam.serviceAccounts.get"
)

# The exact permission set "firebase deploy" tests on itself before it deploys hosting, functions and
# dataconnect, and stops if any is missing (firebase-tools 15.38.1: lib/requirePermissions.js
# BASE_PERMISSIONS and lib/deploy/index.js TARGET_PERMISSIONS). All are in B8's roles: PASS expected.
DEPLOY_PREFLIGHT=(
  firebase.projects.get
  firebasehosting.sites.update
  cloudfunctions.functions.list cloudfunctions.functions.create cloudfunctions.functions.get
  cloudfunctions.functions.update cloudfunctions.functions.delete cloudfunctions.operations.get
  cloudsql.databases.create cloudsql.databases.update
  cloudsql.instances.connect cloudsql.instances.create cloudsql.instances.get cloudsql.instances.list
  cloudsql.instances.update cloudsql.users.create
  firebasedataconnect.connectors.create firebasedataconnect.connectors.delete
  firebasedataconnect.connectors.list firebasedataconnect.connectors.update
  firebasedataconnect.operations.get
  firebasedataconnect.services.create firebasedataconnect.services.delete
  firebasedataconnect.services.update firebasedataconnect.services.list
  firebasedataconnect.schemas.create firebasedataconnect.schemas.delete
  firebasedataconnect.schemas.list firebasedataconnect.schemas.update
)

# Permissions the release pipeline will need beyond the deploy preflight ("permission|for what|fix").
# Any not held is listed in a VISIBLE section "Permissions the release pipeline will need but the deploy
# account lacks". Secret Manager: firebase-tools reads each function secret's latest version
# (lib/deploy/functions/validate.js getSecretVersion) and each secret's access list
# (lib/deploy/functions/ensure.js -> secretManager.checkServiceAgentRole -> getIamPolicy); no B8 role holds these.
PIPELINE_LATER=(
  "secretmanager.versions.get|firebase deploy checks each function secret (PEPPER_PIN, PEPPER_TAUTAN, ANTHROPIC_API_KEY) exists|owner grants roles/secretmanager.viewer to github-deploy (B8a/C6a)"
  "secretmanager.secrets.get|firebase deploy reads each function secret|owner grants roles/secretmanager.viewer to github-deploy (B8a/C6a)"
  "secretmanager.secrets.getIamPolicy|firebase deploy reads each secret's access list|owner grants roles/secretmanager.viewer to github-deploy, and pre-grants roles/secretmanager.secretAccessor on each function secret to pos-fungsi (B8a/C6a)"
  "cloudsql.instances.login|terapkan-sql --cloud logs in to the database with IAM (spec 1.5)|tell the agent: expected in roles/cloudsql.admin"
  "cloudbuild.builds.get|follow the functions build|tell the agent"
)

# ---- Arguments ------------------------------------------------------------------------------------
LABEL=""; PROJECT_ID=""; PROJECT_NUMBER=""; SUMMARY="${GITHUB_STEP_SUMMARY:-}"
DRY=0; LOCAL=0; USER_PROJECT=0; AUTH_REFUSED=""

die_usage() { echo "cek-kesehatan: $1" >&2; exit 2; }

while [ $# -gt 0 ]; do
  case "$1" in
    --label) LABEL="${2:-}"; shift 2 ;;
    --project-id) PROJECT_ID="${2:-}"; shift 2 ;;
    --project-number) PROJECT_NUMBER="${2:-}"; shift 2 ;;
    --summary) SUMMARY="${2:-}"; shift 2 ;;
    --dry-run) DRY=1; shift ;;
    --local) LOCAL=1; shift ;;
    --user-project) USER_PROJECT=1; shift ;;
    --auth-refused) AUTH_REFUSED="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,31p' "$0"; exit 0 ;;
    *) die_usage "unknown argument: $1" ;;
  esac
done

# ---- Output helpers -------------------------------------------------------------------------------
out() { # append a line to the summary (and print it)
  printf '%s\n' "$*"
  if [ -n "$SUMMARY" ]; then printf '%s\n' "$*" >>"$SUMMARY"; fi
}

production_note() {
  out ""
  out "> **Production only accepts a run you start yourself.** If production says the sign-in was refused:"
  out "> did you press **Re-run**? Google refuses re-runs on production. Press **Run workflow** again instead"
  out "> (Actions tab → Cek kesehatan → Run workflow). It must be started from the owner's GitHub account."
}

if [ -n "$AUTH_REFUSED" ]; then
  case "$AUTH_REFUSED" in latihan|produksi) ;; *) die_usage "--auth-refused needs latihan or produksi" ;; esac
  out "## Cek kesehatan: ${AUTH_REFUSED}: FAIL, no sign-in"
  out ""
  out "There was no sign-in to Google (the run's own pre-check stopped it, or Google refused it), so nothing in this project was read."
  out "The red error text above says which."
  if [ "$AUTH_REFUSED" = "produksi" ]; then
    out "For production this is expected when the run was a **Re-run**, was started by someone other than the owner,"
    out "or was started from a branch other than the default one (leave \"Use workflow from\" as it is)."
    production_note
  else
    out "For practice, the usual causes are: the pool, provider or deploy account is missing (job 2 B9 to B11),"
    out "or the IAM Credentials / STS services are off (B6). Send the agent the red error text of the sign-in step."
  fi
  exit 0
fi

case "$LABEL" in latihan|produksi) ;; *) die_usage "--label must be latihan or produksi" ;; esac
[[ "$PROJECT_ID" =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ ]] || die_usage "--project-id looks wrong: '$PROJECT_ID'"
[[ "$PROJECT_NUMBER" =~ ^[0-9]{6,20}$ ]] || die_usage "--project-number must be digits"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

umask 077
WORK="$(mktemp -d)"
HDR="$WORK/h"

ROWS=(); REFUSED=(); PERM_ROWS=(); GAPS=(); FAILS=0; CANNOT=0; NOTES=0; PASSES=0
HAVE_TOKEN=0; HTTP=""; HELD_KNOWN=0; MAIN_STARTED=0; RENDERED=0
declare -A HELD=()

on_exit() { # on any exit: if main() stopped before writing its table, write what it has so far
  local rc=$?
  if [ "$MAIN_STARTED" = 1 ] && [ "$RENDERED" = 0 ]; then
    render_summary "stopped early (exit code $rc): the rows below are the checks that finished. Send the agent the red step text."
    rc=1
  fi
  rm -rf "$WORK"
  exit "$rc"
}
trap on_exit EXIT
trap 'exit 143' TERM INT

md() { # make a value safe for one markdown table cell
  printf '%s' "$1" | tr '\n\r|' '  /' | cut -c1-300
}

row() { # row STATUS CHECK DETAIL
  local s="$1"
  case "$s" in
    PASS) PASSES=$((PASSES + 1)) ;;
    FAIL) FAILS=$((FAILS + 1)) ;;
    CANNOT-READ) CANNOT=$((CANNOT + 1)) ;;
    NOTE) NOTES=$((NOTES + 1)) ;;
  esac
  local icon=""
  case "$s" in PASS) icon="✅ " ;; FAIL) icon="❌ " ;; CANNOT-READ) icon="⚠️ " ;; NOTE) icon="ℹ️ " ;; esac
  ROWS+=("| $(md "$2") | ${icon}**$s** | $(md "$3") |")
}

# ---- The only way this script talks to Google ----------------------------------------------------
# api METHOD URL [JSON_BODY]: sets HTTP (status code, 000 on network error, "dry" in dry-run) and
# leaves the response body in $WORK/resp. Refuses (return 3) anything that is not a read.
API_URL_RE='^https://[a-z0-9-]+(\.[a-z0-9-]+)*\.googleapis\.com/[A-Za-z0-9/._:~%-]*(\?[A-Za-z0-9_.~%=&:-]*)?$'
api() {
  local method="$1" url="$2" body="${3:-}" path="${2%%\?*}"
  [[ "$url" =~ $API_URL_RE ]] || { echo "cek-kesehatan: REFUSED (not a plain Google API URL): $method" >&2; HTTP="refused"; return 3; }
  case "${path,,}" in *%3f*|*%3a*|*%2f*) echo "cek-kesehatan: REFUSED (encoded ? : / in path): $method" >&2; HTTP="refused"; return 3 ;; esac
  case "$method" in
    GET) [ -z "$body" ] || { echo "cek-kesehatan: REFUSED (GET with body)" >&2; HTTP="refused"; return 3; } ;;
    POST)
      case "$path" in
        *:testIamPermissions|*:getIamPolicy) ;;
        *) echo "cek-kesehatan: REFUSED (not read-only): POST $path" >&2; HTTP="refused"; return 3 ;;
      esac ;;
    *) echo "cek-kesehatan: REFUSED (not read-only): $method $path" >&2; HTTP="refused"; return 3 ;;
  esac
  if [ "$DRY" = 1 ]; then
    printf 'would call: %s %s%s\n' "$method" "$url" "${body:+   body: $body}"
    HTTP="dry"; echo '{}' >"$WORK/resp"; return 0
  fi
  if [ "$HAVE_TOKEN" != 1 ]; then HTTP="notoken"; echo '{}' >"$WORK/resp"; return 0; fi
  local args=(-sS --connect-timeout 10 -m 20 -X "$method" -H "@$HDR" -o "$WORK/resp" -w '%{http_code}')
  if [ -n "$body" ]; then
    printf '%s' "$body" >"$WORK/body"
    args+=(-H "Content-Type: application/json" --data-binary "@$WORK/body")
  fi
  : >"$WORK/resp"
  HTTP="$(curl "${args[@]}" "$url" 2>"$WORK/curlerr")" || HTTP="000"
  [ -n "$HTTP" ] || HTTP="000"
  [ -s "$WORK/resp" ] || echo '{}' >"$WORK/resp"
  if [[ "$HTTP" == 2?? ]] && ! jq -e 'type == "object"' "$WORK/resp" >/dev/null 2>&1; then
    printf 'the reply was not JSON (a proxy page or a cut-off reply)' >"$WORK/curlerr"; HTTP="badjson"
  fi
  return 0
}

j() { jq -r "$@" "$WORK/resp" 2>/dev/null; }

err_text() { # short reason from a Google error body
  if [ "$HTTP" = "000" ]; then printf 'network error: %s' "$(head -c 150 "$WORK/curlerr" 2>/dev/null)"; return; fi
  if [ "$HTTP" = "badjson" ]; then printf 'HTTP 200 but %s' "$(head -c 150 "$WORK/curlerr" 2>/dev/null)"; return; fi
  if [ "$HTTP" = "notoken" ]; then printf 'no access token (see the Signed in row)'; return; fi
  local status reason msg
  status="$(j '.error.status // empty')"
  reason="$(j '[.error.details[]? | .reason? // empty] | first // empty')"
  msg="$(j '.error.message // empty' | head -c 180)"
  printf 'HTTP %s %s%s: %s' "$HTTP" "${status:-?}" "${reason:+ ($reason)}" "${msg:-no message}"
}

err_reason() { j '[.error.details[]? | .reason? // empty] | first // empty'; }

cannot() { # cannot CHECK PERMISSION : records a refused read
  local check="$1" perm="$2" why reason status
  why="$(err_text)"; reason="$(err_reason)"; status="$(j '.error.status // empty')"
  if [ "$HTTP" = "403" ] && [ "$reason" = "SERVICE_DISABLED" ]; then
    row CANNOT-READ "$check" "the API is switched off in this project (B6/C4): $why"
  elif [ "$HTTP" = "403" ] && [ "$status" = "PERMISSION_DENIED" ] && { [ -z "$reason" ] || [ "$reason" = "IAM_PERMISSION_DENIED" ]; }; then
    if [ "${HELD[$perm]:-}" = 1 ]; then
      # The permission test says the account holds what we think this read needs: our guess is wrong.
      row CANNOT-READ "$check" "refused although \`$perm\` is held: this read needs something else; tell the agent. $why"
    else
      row CANNOT-READ "$check" "$why"
      REFUSED+=("| $(md "$check") | \`$perm\` | $(md "$why") |")
    fi
  elif [ "$HTTP" = "403" ]; then
    row CANNOT-READ "$check" "not a missing role: ${reason:-${status:-?}}. $why"
  elif [ "$HTTP" = "401" ]; then
    row CANNOT-READ "$check" "sign-in problem (HTTP 401), not a missing role: $why"
  else
    row CANNOT-READ "$check" "$why"
  fi
}

dry_row() { row NOTE "$1" "dry run: not called (needs \`$2\`)"; }

# ---- Checks ---------------------------------------------------------------------------------------
check_identity() {
  local acct=""
  if [ "$DRY" = 1 ]; then
    echo "would run: gcloud config get-value account; gcloud auth print-access-token (token never printed)"
    row NOTE "Signed in as" "dry run: expected $SA_EMAIL"; return
  fi
  acct="$(gcloud config get-value account 2>/dev/null </dev/null | tr -d '[:space:]')"
  if [ -z "$acct" ] || [ "$acct" = "(unset)" ]; then
    acct="$(gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null </dev/null | head -n 1 | tr -d '[:space:]')"
  fi
  local token
  token="$(gcloud auth print-access-token 2>"$WORK/gerr" </dev/null | tr -d '[:space:]')"
  if [ -n "$token" ]; then
    if [ "${GITHUB_ACTIONS:-}" = "true" ]; then echo "::add-mask::$token"; fi
    {
      printf 'Authorization: Bearer %s\n' "$token"
      if [ "$USER_PROJECT" = 1 ]; then printf 'x-goog-user-project: %s\n' "$PROJECT_ID"; fi
    } >"$HDR"
    HAVE_TOKEN=1
  fi
  token=""
  if [ "$HAVE_TOKEN" != 1 ]; then
    # Only fixed keywords are taken from gcloud's error text (never the text itself).
    local why
    why="$(grep -oE 'PERMISSION_DENIED|iam\.serviceAccounts\.getAccessToken|SERVICE_DISABLED|UNAUTHENTICATED|invalid_grant|unauthorized_client|IAM Service Account Credentials API|Security Token Service API|[Pp]ermission denied|has not been used|is disabled' "$WORK/gerr" 2>/dev/null | sort -u | head -n 5 | paste -sd ' ' -)"
    row FAIL "Signed in as" "Google issued no access token for $SA_EMAIL (${why:-no reason given}). Usually the B11/C9 permission (roles/iam.workloadIdentityUser for the pool) is missing, or IAM Credentials / STS is off (B6/C4)."
  elif [ "$LOCAL" = 1 ]; then
    if [ "$acct" = "$SA_EMAIL" ]; then row PASS "Signed in as" "$acct (local run)"
    else row NOTE "Signed in as" "local run with your own sign-in (account name not shown); the deploy account's rights are only tested in GitHub"; fi
  elif [ "$acct" = "$SA_EMAIL" ]; then
    row PASS "Signed in as" "$acct (through the GitHub pool github-actions, provider pos-indo-hpl)"
  elif [ -z "$acct" ]; then
    row NOTE "Signed in as" "gcloud did not name the account; a token was issued. Expected $SA_EMAIL"
  else
    row FAIL "Signed in as" "$acct, expected $SA_EMAIL"
  fi
}

check_project() {
  local c="Project name and number" p="resourcemanager.projects.get"
  api GET "https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT_ID}"
  [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
  [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
  local num name state parent
  num="$(j '.projectNumber // empty')"; name="$(j '.name // empty')"; state="$(j '.lifecycleState // empty')"
  parent="$(j 'if .parent then "\(.parent.type) \(.parent.id)" else "none" end')"
  if [ "$num" = "$PROJECT_NUMBER" ] && [ "$state" = "ACTIVE" ]; then
    row PASS "$c" "$name, $PROJECT_ID, number $num, $state, parent $parent"
  else
    row FAIL "$c" "$name, number ${num:-?} (expected $PROJECT_NUMBER), state ${state:-?}"
  fi
}

check_billing() {
  local c="Billing (Blaze) on" p="resourcemanager.projects.get"
  api GET "https://cloudbilling.googleapis.com/v1/projects/${PROJECT_ID}/billingInfo"
  [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
  [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
  if [ "$(j '.billingEnabled // false')" = "true" ]; then row PASS "$c" "billing is on (billing account not shown)"
  else row FAIL "$c" "billing is OFF: the database and functions need Blaze (job 1)"; fi
}

check_services() {
  local c="Services from B6/C4 on" p="serviceusage.services.list"
  local base="https://serviceusage.googleapis.com/v1/projects/${PROJECT_NUMBER}/services?filter=state%3AENABLED&pageSize=200"
  local page_token="" page=0 on=""
  while :; do
    api GET "${base}${page_token:+&pageToken=$page_token}"
    [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
    [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
    on+=" $(j '[.services[]?.config.name // empty] | join(" ")')"
    page_token="$(j '.nextPageToken // empty')"
    page=$((page + 1))
    [ -n "$page_token" ] && [ "$page" -lt 10 ] || break
    [[ "$page_token" =~ ^[A-Za-z0-9_=-]+$ ]] || break
  done
  local s off=() n=0
  for s in "${SERVICES[@]}"; do
    if [[ " $on " == *" $s "* ]]; then n=$((n + 1)); else off+=("${s%.googleapis.com}"); fi
  done
  if [ ${#off[@]} -eq 0 ]; then row PASS "$c" "all ${#SERVICES[@]} on"
  else row FAIL "$c" "$n of ${#SERVICES[@]} on; OFF: ${off[*]}"; fi
}

check_firebase() {
  local c="Firebase added to the project" p="firebase.projects.get"
  api GET "https://firebase.googleapis.com/v1beta1/projects/${PROJECT_ID}"
  [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
  [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
  local state; state="$(j '.state // empty')"
  if [ "$state" = "ACTIVE" ] || { [ -z "$state" ] && [ "$(j '.projectNumber // empty')" = "$PROJECT_NUMBER" ]; }; then
    # The release's deploy needs the project's default Hosting site and cannot make one (firebase-tools stops with
    # "no Hosting site" in a non-interactive deploy). Named here when the project's own record lists it; "not listed"
    # is not a failure (firebase-tools then asks Hosting itself), only a reason to look before a first release.
    row PASS "$c" "$(j '.displayName // ""') ${state}; default Hosting site: $(j '.resources.hostingSite // "not listed in the project record"')"
  else row FAIL "$c" "Firebase project state $state"; fi
}

check_webapp() {
  local c="Web app \"$WEB_APP_NAME\" registered (A5)" p="firebase.clients.list"
  api GET "https://firebase.googleapis.com/v1beta1/projects/${PROJECT_ID}/webApps?pageSize=100"
  [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
  [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
  local n all
  n="$(jq -r --arg n "$WEB_APP_NAME" '[.apps[]? | select(.displayName == $n and ((.state // "ACTIVE") == "ACTIVE"))] | length' "$WORK/resp")"
  all="$(j '[.apps[]?] | length')"
  case "$n" in
    1) row PASS "$c" "one web app named $WEB_APP_NAME ($all web app(s) in total)"
       check_webapp_config "$(jq -r --arg n "$WEB_APP_NAME" '[.apps[]? | select(.displayName == $n and ((.state // "ACTIVE") == "ACTIVE"))][0].appId // empty' "$WORK/resp")" ;;
    0) row FAIL "$c" "no web app named $WEB_APP_NAME ($all web app(s) in total): do job 2 step A5" ;;
    *) row FAIL "$c" "$n web apps named $WEB_APP_NAME: A5 said not to add a second one. Remove nothing; tell the agent" ;;
  esac
}

check_webapp_config() { # the build reads this config (firebase apps:sdkconfig); nothing of it is printed
  local app="$1" c="Web app config readable (for the build)" p="firebase.clients.get"
  if ! [[ "$app" =~ ^1:[0-9]+:web:[0-9a-f]+$ ]]; then row FAIL "$c" "the kasir web app has no usable app id; tell the agent"; return; fi
  api GET "https://firebase.googleapis.com/v1beta1/projects/${PROJECT_ID}/webApps/${app}/config"
  [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
  if [ "$(j '.projectId // empty')" = "$PROJECT_ID" ] && [ "$(j '.appId // empty')" = "$app" ] && [ -n "$(j '.apiKey // empty')" ]; then
    row PASS "$c" "project id, app id and web key present (values not shown)"
  else
    row FAIL "$c" "the config is incomplete (project id, app id or web key missing); tell the agent"
  fi
}

check_email() {
  local c="Email/Password sign-in on (A6)" p="firebaseauth.configs.get"
  api GET "https://identitytoolkit.googleapis.com/admin/v2/projects/${PROJECT_ID}/config"
  [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
  if [ "$HTTP" = 404 ]; then
    row FAIL "$c" "Authentication is not started in this project: do A6 (Get started). $(err_text)"; return
  fi
  [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
  if [ "$(j '.signIn.email.enabled // false')" = "true" ]; then
    row PASS "$c" "Email/Password is enabled"
    if [ "$(j '.signIn.email.passwordRequired // false')" = "true" ]; then
      row PASS "Email link (passwordless) off" "a password is required"
    else
      row NOTE "Email link (passwordless) off" "Email link is also on; A6 said leave it off. Harmless, but switch it off"
    fi
  else
    row FAIL "$c" "Email/Password is OFF: do job 2 step A6"
  fi
  # Same answer, no extra call. Not "// empty": jq would treat a plain false as missing.
  c="Users cannot create their own account"
  case "$(j '.client.permissions.disabledUserSignup | tostring')" in
    true) row PASS "$c" "sign-up by end users is switched off (disabledUserSignup)" ;;
    false) row FAIL "$c" "anyone who has the app's web address can create an account: Google console, Authentication, Settings, User actions, switch off \"Enable create (sign-up)\"" ;;
    *) row CANNOT-READ "$c" "Google's answer does not hold the field disabledUserSignup. Its documentation says only what true means (users cannot sign up), so this is probably still OPEN: look in the Google console, Authentication, Settings, User actions" ;;
  esac
}

check_permissions() { # testIamPermissions: fills HELD[]
  local perms=() e
  for e in "${ROLE_MARKERS[@]}" "${READ_PERMS[@]}"; do perms+=("${e##*|}"); done
  for e in "${MUST_NOT[@]}" "${PIPELINE_LATER[@]}" "${DEPLOY_PREFLIGHT[@]}"; do perms+=("${e%%|*}"); done
  mapfile -t perms < <(printf '%s\n' "${perms[@]}" | sort -u)
  local url="https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT_ID}:testIamPermissions"
  local body; body="$(printf '%s\n' "${perms[@]}" | jq -R . | jq -cs '{permissions: .}')"
  api POST "$url" "$body"
  if [ "$HTTP" = dry ]; then row NOTE "Deploy account rights (permission test)" "dry run: not called"; return; fi
  if [ "$HTTP" = 200 ]; then
    while IFS= read -r e; do [ -n "$e" ] && HELD["$e"]=1; done < <(j '.permissions[]?')
    HELD_KNOWN=1
  elif [ "$HTTP" = 400 ]; then
    # One permission name Google does not know fails the whole call: test them one by one.
    # Stops after 3 network errors in a row or 4 minutes, so the job's 10-minute limit is never reached.
    local q neterr=0 start=$SECONDS
    for q in "${perms[@]}"; do
      if [ "$neterr" -ge 3 ] || [ $((SECONDS - start)) -gt 240 ]; then
        HELD["$q"]="?"; PERM_ROWS+=("| \`$q\` | not tested: stopped after network errors or time limit |"); continue
      fi
      api POST "$url" "{\"permissions\":[\"$q\"]}"
      if [ "$HTTP" = 200 ]; then
        neterr=0; [ "$(j '.permissions[0] // empty')" = "$q" ] && HELD["$q"]=1
      else
        [ "$HTTP" = 000 ] && neterr=$((neterr + 1))
        HELD["$q"]="?"; PERM_ROWS+=("| \`$q\` | unknown to Google here: $(md "$(err_text)") |")
      fi
    done
    HELD_KNOWN=1
  else
    cannot "Deploy account rights (permission test)" "(none needed)"
    return
  fi
  local missing=() extra=() unknown=() r pm
  for e in "${ROLE_MARKERS[@]}"; do
    r="${e%%|*}"; pm="${e##*|}"
    case "${HELD[$pm]:-}" in 1) ;; "?") unknown+=("$pm") ;; *) missing+=("${r#roles/}") ;; esac
  done
  for e in "${MUST_NOT[@]}"; do
    pm="${e%%|*}"; [ "${HELD[$pm]:-}" = 1 ] && extra+=("$pm")
  done
  if [ "$LOCAL" = 1 ]; then
    row NOTE "Deploy account rights (permission test)" "local run: this tested YOUR rights, not the deploy account's; see the details below"
  elif [ ${#missing[@]} -eq 0 ] && [ ${#extra[@]} -eq 0 ] && [ ${#unknown[@]} -gt 0 ]; then
    row NOTE "Deploy account rights (permission test)" "no role missing, but Google did not know: ${unknown[*]} (tell the agent)"
  elif [ ${#missing[@]} -eq 0 ] && [ ${#extra[@]} -eq 0 ]; then
    row PASS "Deploy account rights (permission test)" "each B8 role's sample permission is held (run.admin cannot be told apart from cloudfunctions.admin; the role-list row is authoritative); none of the ${#MUST_NOT[@]} must-not permissions"
  else
    row FAIL "Deploy account rights (permission test)" "${missing[*]:+missing role(s): ${missing[*]}. }${extra[*]:+MORE than B8, holds: ${extra[*]}}"
  fi

  # The exact check "firebase deploy" makes on itself (hosting, functions, dataconnect).
  local pf_missing=() pf_unknown=()
  for pm in "${DEPLOY_PREFLIGHT[@]}"; do
    case "${HELD[$pm]:-}" in 1) ;; "?") pf_unknown+=("$pm") ;; *) pf_missing+=("$pm") ;; esac
  done
  local pc="firebase deploy permission check (hosting, functions, dataconnect)"
  if [ "$LOCAL" = 1 ]; then
    row NOTE "$pc" "local run: tested YOUR rights"
  elif [ ${#pf_missing[@]} -gt 0 ]; then
    row FAIL "$pc" "missing ${#pf_missing[@]} of ${#DEPLOY_PREFLIGHT[@]}: ${pf_missing[*]}"
  elif [ ${#pf_unknown[@]} -gt 0 ]; then
    row NOTE "$pc" "no permission missing, but Google did not know: ${pf_unknown[*]} (tell the agent)"
  else
    row PASS "$pc" "all ${#DEPLOY_PREFLIGHT[@]} permissions firebase deploy checks for are held"
  fi

  # Permissions the release pipeline will need beyond that (shown in their own visible section).
  local what fix
  for e in "${PIPELINE_LATER[@]}"; do
    pm="${e%%|*}"; what="${e#*|}"; fix="${what#*|}"; what="${what%%|*}"
    [ "${HELD[$pm]:-}" = 1 ] || GAPS+=("| \`$pm\` | $(md "$what") | $(md "$fix") |")
  done
}

check_roles_policy() {
  local c="Deploy account roles = B8/C6 (read from the project's role list)" p="resourcemanager.projects.getIamPolicy"
  api POST "https://cloudresourcemanager.googleapis.com/v1/projects/${PROJECT_ID}:getIamPolicy" '{"options":{"requestedPolicyVersion":3}}'
  [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
  if [ "$HTTP" != 200 ]; then
    cannot "$c" "$p"
    if [ "$HELD_KNOWN" = 1 ]; then ROWS[-1]="${ROWS[-1]% |} (the permission test row above answers the same question) |"; fi
    return
  fi
  cp "$WORK/resp" "$WORK/policy"
  # Only the deploy account's own roles are taken from the policy; no other member is printed.
  local have
  have="$(jq -r --arg m "serviceAccount:${SA_EMAIL}" \
    '[.bindings[]? | select((.members // []) | index($m)) | .role + (if .condition then " (with condition)" else "" end)] | unique | .[]' "$WORK/resp")"
  local missing=() extra=() plus=() r
  for r in "${B8_ROLES[@]}"; do grep -qxF "$r" <<<"$have" || missing+=("${r#roles/}"); done
  while IFS= read -r r; do
    [ -n "$r" ] || continue
    printf '%s\n' "${B8_ROLES[@]}" | grep -qxF "$r" && continue
    if printf '%s\n' "${RILIS_ROLES[@]}" | grep -qxF "$r"; then plus+=("${r#roles/}"); else extra+=("${r#roles/}"); fi
  done <<<"$have"
  if [ ${#missing[@]} -eq 0 ] && [ ${#extra[@]} -eq 0 ]; then
    if [ ${#plus[@]} -eq 0 ]; then
      row PASS "$c" "exactly the ${#B8_ROLES[@]} roles of B8"
    else
      row PASS "$c" "the ${#B8_ROLES[@]} roles of B8, and ${plus[*]} (release guide Part 1 block 3)"
    fi
  else
    row FAIL "$c" "${missing[*]:+missing: ${missing[*]}. }${extra[*]:+extra: ${extra[*]}}"
  fi
}

member_roles() { # member_roles MEMBER : that member's role names from the saved policy, nothing else
  jq -r --arg m "$1" '[.bindings[]? | select((.members // []) | index($m)) | .role] | unique | join(" ")' "$WORK/policy" 2>/dev/null
}

check_runtime_accounts() { # NOTE rows only (B8a/C6a, docs/notes/gcp-organization-plan.md); never FAIL
  local c="Functions runtime account pos-fungsi" p="iam.serviceAccounts.get"
  local fn="pos-fungsi@${PROJECT_ID}.iam.gserviceaccount.com"
  api GET "https://iam.googleapis.com/v1/projects/${PROJECT_ID}/serviceAccounts/pos-fungsi%40${PROJECT_ID}.iam.gserviceaccount.com"
  [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
  if [ "$HTTP" = 404 ]; then row NOTE "$c" "not created yet (owner step B8a/C6a, before the first functions deploy)"
  elif [ "$HTTP" = 200 ]; then row NOTE "$c" "exists"
  else cannot "$c" "$p"; fi
  [ -s "$WORK/policy" ] || return
  local have
  have="$(member_roles "serviceAccount:${fn}")"
  row NOTE "pos-fungsi project roles (want cloudsql.client, cloudsql.instanceUser, firebasedataconnect.dataAdmin)" "${have:-none yet}"
  have="$(member_roles "serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com")"
  if [[ " $have " == *" roles/cloudbuild.builds.builder "* ]]; then
    row NOTE "Build account has cloudbuild.builds.builder (B8a/C6a)" "yes"
  else
    row NOTE "Build account has cloudbuild.builds.builder (B8a/C6a)" "not yet: needed before the first functions deploy"
  fi
}

REGION_FOUND=(); REGION_BAD=()

check_dataconnect() {
  local c="SQL Connect (Data Connect) service" p="firebasedataconnect.services.list"
  local base="https://firebasedataconnect.googleapis.com/v1/projects/${PROJECT_ID}/locations"
  api GET "${base}/-/services"
  [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
  if [ "$HTTP" = 400 ] || [ "$HTTP" = 404 ]; then api GET "${base}/${EXPECTED_REGION}/services"; fi
  [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
  local names; names="$(j '.services[]?.name // empty')"
  if [ -z "$names" ]; then
    row NOTE "$c" "none yet. Expected: the pipeline creates it at stage 5. Not a failure"; return
  fi
  local n loc list=()
  while IFS= read -r n; do
    loc="$(cut -d/ -f4 <<<"$n")"; list+=("${n##*/} in $loc"); REGION_FOUND+=("SQL Connect ${n##*/}: $loc")
    [ "$loc" = "$EXPECTED_REGION" ] || REGION_BAD+=("SQL Connect ${n##*/} is in $loc")
  done <<<"$names"
  row NOTE "$c" "exists: ${list[*]}"
}

check_sql() {
  local c="Cloud SQL instance" p="cloudsql.instances.list"
  api GET "https://sqladmin.googleapis.com/v1/projects/${PROJECT_ID}/instances"
  [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
  [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
  if [ "$(j '(.warnings // []) | length')" != 0 ]; then
    row CANNOT-READ "$c" "Google could not list every database just now (a region was unreachable): run this check again in an hour"; return
  fi
  local lines; lines="$(j '.items[]? | "\(.name) \(.region // "?") \(.state // "?")"')"
  if [ -z "$lines" ]; then
    row NOTE "$c" "none yet. Expected: the pipeline creates it at stage 5. Not a failure"; check_backups; return
  fi
  local name region state v list=()
  while read -r name region state; do
    list+=("$name in $region ($state)"); REGION_FOUND+=("Cloud SQL $name: $region")
    [ "$region" = "$EXPECTED_REGION" ] || REGION_BAD+=("Cloud SQL $name is in $region")
  done <<<"$lines"
  v="$(j '.items[]? | select(.name == "pos-instance") | .state // "?"')"
  if [ "$LABEL" = produksi ] && [ -n "$v" ] && [ "$v" != RUNNABLE ]; then row FAIL "$c" "pos-instance is $v, not RUNNABLE: run this check again in an hour; still so: tell the agent at once"
  elif [ "$LABEL" = produksi ] && [ "$(j '.items[]? | select(.name == "pos-instance") | .settings.activationPolicy == "NEVER"')" = true ]; then row FAIL "$c" "pos-instance was stopped by hand (activation policy NEVER), so the app cannot work: tell the agent at once"
  else row NOTE "$c" "exists: ${list[*]}"; fi
  v="$(j '[.items[]?.name | select(startswith("uji-pulih-"))] | join(", ")')"
  if [ -n "$v" ] && [ -z "$(j '.items[]? | select(.name == "pos-instance") | .name')" ]; then
    row FAIL "Live database missing" "pos-instance is gone and $v may be the last running copy of the data: do NOT delete it. Sell on paper and tell the agent at once"
  elif [ -n "$v" ]; then row FAIL "Restore-drill copy left behind" "$v holds a full copy of the store's data and costs money: run \"Uji pulih cadangan\" with hapus and that name"; fi
  check_backups
}

check_backups() { # reads the instance list check_sql has just fetched; the release switches these on (tools/rilis.mjs)
  local c="Database backups" db='.items[]? | select(.name == "pos-instance") | .settings' v
  local fix="run a production release: its step \"Database instance\" switches it on"
  local on; on="$(j "$db | .backupConfiguration.enabled == true")"
  if [ "$LABEL" = latihan ]; then
    if [ "$on" = true ]; then row NOTE "$c" "ON in the practice copy, where they are meant to be off: Google's free trial may have ended. Tell the agent"
    else row NOTE "$c" "off on purpose: switching them on would end the practice copy's free trial, and it holds no real data"; fi
    return
  fi
  if [ -z "$on" ]; then row NOTE "$c" "no pos-instance yet, so nothing to check; the first production release switches backups on. If the shop already sells with the app, this is an EMERGENCY: sell on paper and tell the agent"; return; fi
  v="$(j "$db | .backupConfiguration.backupRetentionSettings.retainedBackups // 0")"
  if [ "$on" != true ]; then row FAIL "$c" "daily backup is OFF: $fix"
  elif [ "$v" -ge 7 ] 2>/dev/null; then row PASS "$c" "daily backup is on, $v kept"
  else row FAIL "$c" "daily backup is on, but only ${v:-?} kept instead of 7: $fix"; fi
  c="Database point-in-time recovery"
  v="$(j "$db | .backupConfiguration.transactionLogRetentionDays // 0")"
  if [ "$(j "$db | .backupConfiguration.pointInTimeRecoveryEnabled == true")" != true ]; then row FAIL "$c" "OFF: $fix"
  elif [ "$v" -ge 7 ] 2>/dev/null; then row PASS "$c" "on, $v days of logs"
  else row FAIL "$c" "on, but only ${v:-?} days of logs instead of 7: $fix"; fi
  c="Database deletion protection"
  if [ "$(j "$db | .deletionProtectionEnabled == true")" != true ]; then row FAIL "$c" "OFF: $fix"
  elif [ "$(j "$db | .retainBackupsOnDelete == true and .finalBackupConfig.enabled == true")" != true ]; then row FAIL "$c" "on, but the backups would not be kept after a deletion: $fix"
  else row PASS "$c" "on, and backups are kept after a deletion"; fi
  c="Database backups stored in Jakarta"
  v="$(j "$db | .backupConfiguration.location // empty")"
  if [ "$v" = "$EXPECTED_REGION" ]; then row PASS "$c" "$v"
  else row FAIL "$c" "${v:-not set, so Google chooses a wider area}, not $EXPECTED_REGION: $fix"; fi
  [ "$on" = true ] && check_backup_baru "$(j '.items[]? | select(.name == "pos-instance") | .createTime // empty')"
  return 0
}

check_backup_baru() { # check_backup_baru CREATE_TIME: the setting says nothing about daily backups that keep failing
  local c="Newest good database backup" batas last
  batas="$(date -u -d '-48 hours' +%Y-%m-%dT%H:%M:%S)"
  api GET "https://sqladmin.googleapis.com/v1/projects/${PROJECT_ID}/backups?pageSize=500"
  [ "$HTTP" = 200 ] || { cannot "$c" "cloudsql.backupRuns.list"; return; }
  last="$(j '[.backups[]? | select(.state == "SUCCESSFUL" and ((.instance // "") | split("/") | last) == "pos-instance") | .backupInterval | (.endTime // .startTime // "")] | max // empty')"
  if [ -n "$last" ] && [[ "$last" > "$batas" ]]; then row PASS "$c" "${last:0:16} UTC"
  elif [ "$(j '((.warnings // []) | length) > 0 or ((.nextPageToken // "") != "")')" = true ]; then
    row CANNOT-READ "$c" "Google did not send the whole list just now: run this check again in an hour"
  elif [ -z "$last" ] && [[ "$1" > "$batas" ]]; then row NOTE "$c" "none yet: the database is new. Run this check again tomorrow; then it must say PASS"
  else row FAIL "$c" "$([ -n "$last" ] && echo "the newest is of ${last:0:16} UTC, more than 2 days old" || echo "none at all"): the daily backup keeps failing. Tell the agent today"; fi
}

check_region() {
  local c="Region is Jakarta ($EXPECTED_REGION)"
  [ "$DRY" = 1 ] && { row NOTE "$c" "dry run"; return; }
  if [ ${#REGION_BAD[@]} -gt 0 ]; then row FAIL "$c" "${REGION_BAD[*]}"
  elif [ ${#REGION_FOUND[@]} -gt 0 ]; then row PASS "$c" "${REGION_FOUND[*]}"
  else row NOTE "$c" "nothing created yet, so nothing to check (the database comes at stage 5)"; fi
}

# ---- Run ----------------------------------------------------------------------------------------
main() {
  MAIN_STARTED=1
  check_identity
  check_permissions   # first, so a refused read can be compared with what the account holds
  check_project
  check_billing
  check_services
  check_firebase
  check_webapp
  check_email
  check_roles_policy
  check_runtime_accounts
  check_dataconnect
  check_sql
  check_region

  render_summary ""
  [ "$FAILS" -eq 0 ] || return 1
  return 0
}

render_summary() { # render_summary STOPPED_NOTE : writes the whole table once
  RENDERED=1
  local stopped="$1" e pm sha="${GITHUB_SHA:-local}"
  local title="latihan (practice)"; [ "$LABEL" = produksi ] && title="produksi (production)"
  out "## Cek kesehatan: $title, \`$PROJECT_ID\`"
  out ""
  out "Read-only: this run changed nothing. Branch \`${GITHUB_REF_NAME:-local}\`, commit \`${sha:0:7}\`, started by event \`${GITHUB_EVENT_NAME:-local}\`, run attempt \`${GITHUB_RUN_ATTEMPT:-1}\`, GitHub account id \`${GITHUB_ACTOR_ID:-local}\` (owner: \`$OWNER_ACTOR_ID\`)."
  [ "$DRY" = 1 ] && out "" && out "**Dry run:** nothing was called; the calls are listed in the log."
  [ -n "$stopped" ] && out "" && out "❌ **The check $stopped**"
  out ""
  out "**$PASSES PASS, $FAILS FAIL, $CANNOT CANNOT-READ, $NOTES NOTE**"
  out ""
  out "| Check | Result | Detail |"
  out "|---|---|---|"
  local r; for r in "${ROWS[@]}"; do out "$r"; done
  out ""
  out "### Reads refused for lack of a role"
  out ""
  if [ ${#REFUSED[@]} -eq 0 ]; then
    if [ "$DRY" = 1 ]; then out "Dry run: nothing tested."
    elif [ -n "$stopped" ]; then out "None among the checks that finished."
    else out "None: every read of this check succeeded (or failed for a reason other than a role). For what the release pipeline will need, see the next section."; fi
  else
    out "These reads need a permission the deploy account lacks. Tell the agent; it decides whether the pipeline needs it."
    out ""
    out "| Read | Permission it needs | What Google said |"
    out "|---|---|---|"
    for r in "${REFUSED[@]}"; do out "$r"; done
  fi
  if [ "$HELD_KNOWN" = 1 ] && [ "$LOCAL" != 1 ]; then
    out ""
    out "### Permissions the release pipeline will need but the deploy account lacks"
    out ""
    if [ ${#GAPS[@]} -eq 0 ]; then
      out "None: the deploy account holds every permission on this list."
    else
      out "Not a fault in job 2: B8/C6 did not include these. The agent prepares the exact Cloud Shell lines; the owner pastes them before the first release."
      out ""
      out "| Permission | What for | Suggested fix |"
      out "|---|---|---|"
      for r in "${GAPS[@]}"; do out "$r"; done
    fi
  fi
  if [ "$HELD_KNOWN" = 1 ]; then
    out ""
    out "<details><summary>Permission test details (testIamPermissions, read-only)</summary>"
    out ""
    out "| Permission | Why it is tested | Held |"
    out "|---|---|---|"
    for e in "${ROLE_MARKERS[@]}"; do
      pm="${e##*|}"
      local why="sample of ${e%%|*} (must hold)"
      [ "${e%%|*}" = roles/run.admin ] && why="sample of roles/run.admin, shared with cloudfunctions.admin: cannot detect run.admin alone"
      out "| \`$pm\` | $why | $( [ "${HELD[$pm]:-}" = 1 ] && echo yes || echo NO) |"
    done
    for e in "${MUST_NOT[@]}"; do pm="${e%%|*}"; out "| \`$pm\` | must NOT hold: ${e##*|} | $( [ "${HELD[$pm]:-}" = 1 ] && echo YES || echo no) |"; done
    for e in "${READ_PERMS[@]}"; do pm="${e##*|}"; out "| \`$pm\` | read by this check: ${e%%|*} | $( [ "${HELD[$pm]:-}" = 1 ] && echo yes || echo no) |"; done
    for e in "${PIPELINE_LATER[@]}"; do pm="${e%%|*}"; e="${e#*|}"; out "| \`$pm\` | pipeline later: ${e%%|*} | $( [ "${HELD[$pm]:-}" = 1 ] && echo yes || echo no) |"; done
    for pm in "${DEPLOY_PREFLIGHT[@]}"; do out "| \`$pm\` | firebase deploy checks for it | $( [ "${HELD[$pm]:-}" = 1 ] && echo yes || echo NO) |"; done
    for r in "${PERM_ROWS[@]}"; do out "$r"; done
    out ""
    out "</details>"
  fi
  out ""
  out "**How to read this:** PASS = as job 2 set it up. FAIL = something to fix; the Detail says which job 2 step."
  out "CANNOT-READ = Google refused the read; the Detail gives Google's reason (not a failure of the project itself)."
  out "NOTE = information, for example \"not created yet\", which is expected before stage 5."
  [ "$LABEL" = produksi ] && production_note
  out ""

  if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ "$CANNOT" -gt 0 ]; then
    echo "::warning title=Cek kesehatan $LABEL::$CANNOT read(s) refused; see the job summary"
  fi
  if [ "${GITHUB_ACTIONS:-}" = "true" ] && [ ${#GAPS[@]} -gt 0 ] && [ "$LOCAL" != 1 ]; then
    echo "::warning title=Cek kesehatan $LABEL::${#GAPS[@]} permission(s) the release pipeline will need are missing; see the job summary"
  fi
  return 0
}

# Run main only when executed (the test sources this file to reach api()).
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main
  exit $?
fi
