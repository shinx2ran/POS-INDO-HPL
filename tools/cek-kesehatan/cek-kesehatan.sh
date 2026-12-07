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
# Read-only by construction: every HTTP call goes through api(), which allows GET and, as the only POSTs,
# Resource Manager ":testIamPermissions" and ":getIamPolicy" (both read-only; Google defines them as POST).
# gcloud is used only for "config get-value account", "auth list" and "auth print-access-token".
# The token is written to a 0600 header file read by curl (-H @file): it is never on a command line
# and never printed. In GitHub Actions it is also registered with ::add-mask::.
#
# Exit: 0 when nothing FAILED (CANNOT-READ and NOTE do not fail the run), 1 when a check FAILED,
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
)

# The permission each read of this check needs ("check|permission"); tested so a refused read is explained.
READ_PERMS=(
  "Project name and number|resourcemanager.projects.get"
  "Billing (Blaze) on|resourcemanager.projects.get"
  "Services from B6/C4 on|serviceusage.services.list"
  "Firebase added to the project|firebase.projects.get"
  "Web app \"kasir\" registered (A5)|firebase.clients.list"
  "Email/Password sign-in on (A6)|firebaseauth.configs.get"
  "Deploy account roles = B8/C6 (read from the project's role list)|resourcemanager.projects.getIamPolicy"
  "SQL Connect (Data Connect) service|firebasedataconnect.services.list"
  "Cloud SQL instance|cloudsql.instances.list"
)

# Not checked as PASS/FAIL: permissions the pipeline will probably use later ("permission|for what").
PIPELINE_LATER=(
  "firebase.clients.get|read the kasir web app's settings for the build"
  "iam.serviceAccounts.get|look up the functions' runtime account"
  "cloudbuild.builds.get|follow the functions build"
  "cloudsql.instances.get|read the database instance"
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
    -h|--help) sed -n '2,26p' "$0"; exit 0 ;;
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
  out "## Cek kesehatan: ${AUTH_REFUSED}: FAIL, Google refused the sign-in"
  out ""
  out "The step **Sign in to Google** failed, so nothing in this project was read."
  if [ "$AUTH_REFUSED" = "produksi" ]; then
    out "For production this is expected when the run was a **Re-run**, or was started by someone other than the owner."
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
trap 'rm -rf "$WORK"' EXIT
HDR="$WORK/h"

ROWS=(); REFUSED=(); PERM_ROWS=(); FAILS=0; CANNOT=0; NOTES=0; PASSES=0
HAVE_TOKEN=0; HTTP=""; HELD_KNOWN=0
declare -A HELD=()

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
api() {
  local method="$1" url="$2" body="${3:-}" path="${2%%\?*}"
  case "$url" in
    https://*.googleapis.com/*) ;;
    *) echo "cek-kesehatan: REFUSED (not a Google API URL): $method $url" >&2; HTTP="refused"; return 3 ;;
  esac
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
  local args=(-sS -m 30 -X "$method" -H "@$HDR" -o "$WORK/resp" -w '%{http_code}')
  if [ -n "$body" ]; then
    printf '%s' "$body" >"$WORK/body"
    args+=(-H "Content-Type: application/json" --data-binary "@$WORK/body")
  fi
  : >"$WORK/resp"
  HTTP="$(curl "${args[@]}" "$url" 2>"$WORK/curlerr")" || HTTP="000"
  [ -n "$HTTP" ] || HTTP="000"
  [ -s "$WORK/resp" ] || echo '{}' >"$WORK/resp"
  return 0
}

j() { jq -r "$@" "$WORK/resp" 2>/dev/null; }

err_text() { # short reason from a Google error body
  if [ "$HTTP" = "000" ]; then printf 'network error: %s' "$(head -c 150 "$WORK/curlerr" 2>/dev/null)"; return; fi
  if [ "$HTTP" = "notoken" ]; then printf 'no access token (see the Signed in row)'; return; fi
  local status reason msg
  status="$(j '.error.status // empty')"
  reason="$(j '[.error.details[]? | .reason? // empty] | first // empty')"
  msg="$(j '.error.message // empty' | head -c 180)"
  printf 'HTTP %s %s%s: %s' "$HTTP" "${status:-?}" "${reason:+ ($reason)}" "${msg:-no message}"
}

err_reason() { j '[.error.details[]? | .reason? // empty] | first // empty'; }

cannot() { # cannot CHECK PERMISSION : records a refused read
  local check="$1" perm="$2" why reason
  why="$(err_text)"; reason="$(err_reason)"
  if [ "$HTTP" = "403" ] && [ "$reason" = "SERVICE_DISABLED" ]; then
    row CANNOT-READ "$check" "the API is switched off in this project (B6/C4): $why"
  elif [ "$HTTP" = "403" ] || [ "$HTTP" = "401" ]; then
    row CANNOT-READ "$check" "$why"
    REFUSED+=("| $(md "$check") | \`$perm\` | $(md "$why") |")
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
  token="$(gcloud auth print-access-token 2>/dev/null </dev/null | tr -d '[:space:]')"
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
    row FAIL "Signed in as" "gcloud gave no access token, so nothing below could be read"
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
  local token="" page=0 on=""
  while :; do
    api GET "${base}${token:+&pageToken=$token}"
    [ "$HTTP" = dry ] && { dry_row "$c" "$p"; return; }
    [ "$HTTP" = 200 ] || { cannot "$c" "$p"; return; }
    on+=" $(j '[.services[]?.config.name // empty] | join(" ")')"
    token="$(j '.nextPageToken // empty')"
    page=$((page + 1))
    [ -n "$token" ] && [ "$page" -lt 10 ] || break
    [[ "$token" =~ ^[A-Za-z0-9_=-]+$ ]] || break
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
  if [ "$state" = "ACTIVE" ] || [ -z "$state" ]; then row PASS "$c" "$(j '.displayName // ""') ${state}"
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
    1) row PASS "$c" "one web app named $WEB_APP_NAME ($all web app(s) in total)" ;;
    0) row FAIL "$c" "no web app named $WEB_APP_NAME ($all web app(s) in total): do job 2 step A5" ;;
    *) row FAIL "$c" "$n web apps named $WEB_APP_NAME: A5 said not to add a second one. Remove nothing; tell the agent" ;;
  esac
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
}

check_permissions() { # testIamPermissions: fills HELD[]
  local perms=() e
  for e in "${ROLE_MARKERS[@]}" "${READ_PERMS[@]}"; do perms+=("${e##*|}"); done
  for e in "${MUST_NOT[@]}" "${PIPELINE_LATER[@]}"; do perms+=("${e%%|*}"); done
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
    local q
    for q in "${perms[@]}"; do
      api POST "$url" "{\"permissions\":[\"$q\"]}"
      if [ "$HTTP" = 200 ]; then
        [ "$(j '.permissions[0] // empty')" = "$q" ] && HELD["$q"]=1
      else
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
    row PASS "Deploy account rights (permission test)" "a sample permission of each of the ${#ROLE_MARKERS[@]} B8 roles is held; none of the ${#MUST_NOT[@]} must-not permissions"
  else
    row FAIL "Deploy account rights (permission test)" "${missing[*]:+missing role(s): ${missing[*]}. }${extra[*]:+MORE than B8, holds: ${extra[*]}}"
  fi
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
  # Only the deploy account's own roles are taken from the policy; no other member is printed.
  local have
  have="$(jq -r --arg m "serviceAccount:${SA_EMAIL}" \
    '[.bindings[]? | select((.members // []) | index($m)) | .role + (if .condition then " (with condition)" else "" end)] | unique | .[]' "$WORK/resp")"
  local missing=() extra=() r
  for r in "${B8_ROLES[@]}"; do grep -qxF "$r" <<<"$have" || missing+=("${r#roles/}"); done
  while IFS= read -r r; do
    [ -n "$r" ] || continue
    printf '%s\n' "${B8_ROLES[@]}" | grep -qxF "$r" || extra+=("${r#roles/}")
  done <<<"$have"
  if [ ${#missing[@]} -eq 0 ] && [ ${#extra[@]} -eq 0 ]; then
    row PASS "$c" "exactly the ${#B8_ROLES[@]} roles of B8"
  else
    row FAIL "$c" "${missing[*]:+missing: ${missing[*]}. }${extra[*]:+extra: ${extra[*]}}"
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
  local lines; lines="$(j '.items[]? | "\(.name) \(.region // "?") \(.state // "?")"')"
  if [ -z "$lines" ]; then
    row NOTE "$c" "none yet. Expected: the pipeline creates it at stage 5. Not a failure"; return
  fi
  local name region state list=()
  while read -r name region state; do
    list+=("$name in $region ($state)"); REGION_FOUND+=("Cloud SQL $name: $region")
    [ "$region" = "$EXPECTED_REGION" ] || REGION_BAD+=("Cloud SQL $name is in $region")
  done <<<"$lines"
  row NOTE "$c" "exists: ${list[*]}"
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
  check_identity
  check_project
  check_billing
  check_services
  check_firebase
  check_webapp
  check_email
  check_permissions
  check_roles_policy
  check_dataconnect
  check_sql
  check_region

  local e pm
  local title="latihan (practice)"; [ "$LABEL" = produksi ] && title="produksi (production)"
  out "## Cek kesehatan: $title, \`$PROJECT_ID\`"
  out ""
  out "Read-only: this run changed nothing. Started by event \`${GITHUB_EVENT_NAME:-local}\`, run attempt \`${GITHUB_RUN_ATTEMPT:-1}\`, GitHub account id \`${GITHUB_ACTOR_ID:-local}\` (owner: \`$OWNER_ACTOR_ID\`)."
  [ "$DRY" = 1 ] && out "" && out "**Dry run:** nothing was called; the calls are listed in the log."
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
    else out "None: the deploy account could make every read this check needs."; fi
  else
    out "These reads need a permission the deploy account lacks. Tell the agent; it decides whether the pipeline needs it."
    out ""
    out "| Read | Permission it needs | What Google said |"
    out "|---|---|---|"
    for r in "${REFUSED[@]}"; do out "$r"; done
  fi
  if [ "$HELD_KNOWN" = 1 ]; then
    out ""
    out "<details><summary>Permission test details (testIamPermissions, read-only)</summary>"
    out ""
    out "| Permission | Why it is tested | Held |"
    out "|---|---|---|"
    for e in "${ROLE_MARKERS[@]}"; do pm="${e##*|}"; out "| \`$pm\` | sample of ${e%%|*} (must hold) | $( [ "${HELD[$pm]:-}" = 1 ] && echo yes || echo NO) |"; done
    for e in "${MUST_NOT[@]}"; do pm="${e%%|*}"; out "| \`$pm\` | must NOT hold: ${e##*|} | $( [ "${HELD[$pm]:-}" = 1 ] && echo YES || echo no) |"; done
    for e in "${READ_PERMS[@]}"; do pm="${e##*|}"; out "| \`$pm\` | read by this check: ${e%%|*} | $( [ "${HELD[$pm]:-}" = 1 ] && echo yes || echo no) |"; done
    for e in "${PIPELINE_LATER[@]}"; do pm="${e%%|*}"; out "| \`$pm\` | pipeline later: ${e##*|} | $( [ "${HELD[$pm]:-}" = 1 ] && echo yes || echo no) |"; done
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
  [ "$FAILS" -eq 0 ] || return 1
  return 0
}

if [ "${CEK_KESEHATAN_SOURCE_ONLY:-0}" != 1 ]; then
  main
  exit $?
fi
