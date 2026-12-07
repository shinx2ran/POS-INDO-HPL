#!/usr/bin/env bash
# Test of tools/cek-kesehatan/cek-kesehatan.sh with a fake gcloud and curl on PATH (uji/palsu/).
# Proves: only read calls are made (GET, plus the two read-only POSTs :testIamPermissions and
# :getIamPolicy), the token is never on a command line or in the output, permission-denied is reported
# as CANNOT-READ with Google's reason, and the summary table renders.
#
#   bash tools/cek-kesehatan/uji/uji.sh        (or: npm run uji:cek-kesehatan)
set -u -o pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/../cek-kesehatan.sh"
T="$(mktemp -d)"
[ -n "${UJI_SIMPAN:-}" ] || trap 'rm -rf "$T"' EXIT   # UJI_SIMPAN=1 keeps the outputs for reading

export PATH="$HERE/palsu:$PATH"
export FAKE_TOKEN="ya29.FAKE-TOKEN-must-never-appear-0123456789"
export FAKE_LOG="$T/calls.log"
export FAKE_BASE="$T/base"
PID="indo-hpl-pos-latihan"; NUM="438077257381"
SA="github-deploy@${PID}.iam.gserviceaccount.com"
export FAKE_ACCOUNT="$SA"
unset GITHUB_ACTIONS GITHUB_STEP_SUMMARY GITHUB_RUN_ATTEMPT GITHUB_ACTOR_ID GITHUB_EVENT_NAME

PASSED=0; FAILED=0
ok()  { PASSED=$((PASSED + 1)); printf '  ok   %s\n' "$1"; }
bad() { FAILED=$((FAILED + 1)); printf '  FAIL %s\n' "$1"; }
has()    { if grep -qF -- "$2" "$3"; then ok "$1"; else bad "$1 (missing: $2)"; fi; }
hasnot() { if grep -qF -- "$2" "$3"; then bad "$1 (found: $2)"; else ok "$1"; fi; }
eq()     { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (got '$2', want '$3')"; fi; }

# ---- Happy-path fixtures (everything as job 2 set it up) ----------------------------------------
mkdir -p "$FAKE_BASE"
cat >"$FAKE_BASE/project.json" <<EOF
{"projectNumber":"$NUM","projectId":"$PID","lifecycleState":"ACTIVE","name":"INDO HPL POS LATIHAN","parent":{"type":"organization","id":"280013845632"}}
EOF
echo '{"billingEnabled":true,"billingAccountName":"billingAccounts/0X0X0X-SECRETISH-0X0X0X"}' >"$FAKE_BASE/billing.json"
svc() { printf '{"name":"projects/%s/services/%s","config":{"name":"%s"},"state":"ENABLED"}' "$NUM" "$1" "$1"; }
P1="iam iamcredentials sts cloudresourcemanager serviceusage cloudbilling firebase firebasehosting firebasedataconnect sqladmin identitytoolkit"
P2="secretmanager cloudfunctions cloudbuild artifactregistry run eventarc pubsub storage cloudscheduler monitoring logging"
mkpage() { local first=1 s; printf '{"services":['; for s in $1; do [ $first = 1 ] || printf ','; first=0; svc "$s.googleapis.com"; done; printf ']%s}' "$2"; }
mkpage "$P1" ',"nextPageToken":"p2"' >"$FAKE_BASE/services.json"
mkpage "$P2" '' >"$FAKE_BASE/services_p2.json"
echo '{"projectId":"'$PID'","projectNumber":"'$NUM'","displayName":"INDO HPL POS LATIHAN","state":"ACTIVE"}' >"$FAKE_BASE/firebaseproject.json"
echo '{"apps":[{"name":"projects/'$PID'/webApps/1:'$NUM':web:abc","appId":"1:'$NUM':web:abc","displayName":"kasir","state":"ACTIVE"}]}' >"$FAKE_BASE/webapps.json"
echo '{"signIn":{"email":{"enabled":true,"passwordRequired":true}}}' >"$FAKE_BASE/authconfig.json"
ROLES="firebasehosting.admin firebasedataconnect.admin cloudsql.admin cloudfunctions.admin iam.serviceAccountUser serviceusage.serviceUsageConsumer run.admin artifactregistry.admin cloudscheduler.admin firebaseauth.admin monitoring.alertPolicyEditor monitoring.notificationChannelEditor"
mkpolicy() { # mkpolicy "<roles for the SA>"
  local first=1 r
  printf '{"version":1,"etag":"x","bindings":[{"role":"roles/owner","members":["user:private.person@example.com"]}'
  for r in $1; do printf ',{"role":"roles/%s","members":["serviceAccount:%s","user:private.person@example.com"]}' "$r" "$SA"; done
  printf ']}'
}
mkpolicy "$ROLES" >"$FAKE_BASE/getiampolicy.json"
cat >"$FAKE_BASE/held.txt" <<'EOF'
firebasehosting.sites.update
firebasedataconnect.services.create
cloudsql.users.create
cloudfunctions.functions.setIamPolicy
iam.serviceAccounts.actAs
serviceusage.services.use
run.services.setIamPolicy
artifactregistry.repositories.create
cloudscheduler.jobs.create
firebaseauth.configs.update
monitoring.alertPolicies.create
monitoring.notificationChannels.create
resourcemanager.projects.get
serviceusage.services.list
firebase.projects.get
firebase.clients.list
firebase.clients.get
firebaseauth.configs.get
resourcemanager.projects.getIamPolicy
firebasedataconnect.services.list
cloudsql.instances.list
cloudsql.instances.get
EOF
echo '{}' >"$FAKE_BASE/dataconnect.json"
echo '{}' >"$FAKE_BASE/sql.json"

run() { # run NAME [extra args...]: runs the check in scenario dir $T/NAME; sets RC, OUT, ERR, SUM
  local name="$1"; shift
  export FAKE_DIR="$T/$name"; mkdir -p "$FAKE_DIR"
  SUM="$T/$name.summary.md"; OUT="$T/$name.out"; ERR="$T/$name.err"
  : >"$SUM"
  bash "$SCRIPT" --label latihan --project-id "$PID" --project-number "$NUM" --summary "$SUM" "$@" >"$OUT" 2>"$ERR"
  RC=$?
  cp "$FAKE_LOG" "$T/$name.calls.log" 2>/dev/null || : >"$T/$name.calls.log"
  : >"$FAKE_LOG"
}
: >"$FAKE_LOG"

echo "1. Everything as job 2 set it up"
run happy
eq "exit code 0" "$RC" 0
has "summary table header renders" "| Check | Result | Detail |" "$SUM"
has "identity PASS" "| Signed in as | ✅ **PASS** | $SA" "$SUM"
has "project name and number PASS" "INDO HPL POS LATIHAN, $PID, number $NUM, ACTIVE, parent organization 280013845632" "$SUM"
has "services PASS across two pages" "| Services from B6/C4 on | ✅ **PASS** | all 21 on |" "$SUM"
has "web app kasir PASS" "one web app named kasir" "$SUM"
has "email PASS" "| Email/Password sign-in on (A6) | ✅ **PASS** |" "$SUM"
has "roles from the policy PASS" "exactly the 12 roles of B8" "$SUM"
has "permission test PASS" "| Deploy account rights (permission test) | ✅ **PASS** |" "$SUM"
has "SQL Connect not yet is a NOTE" "| SQL Connect (Data Connect) service | ℹ️ **NOTE** | none yet. Expected" "$SUM"
has "Cloud SQL not yet is a NOTE" "| Cloud SQL instance | ℹ️ **NOTE** | none yet." "$SUM"
has "region NOTE when nothing exists" "nothing created yet, so nothing to check" "$SUM"
has "no refused reads" "None: the deploy account could make every read" "$SUM"
has "counts line" "**10 PASS, 0 FAIL, 0 CANNOT-READ, 3 NOTE**" "$SUM"
hasnot "other members of the role list are not printed" "private.person@example.com" "$SUM"
hasnot "billing account is not printed" "SECRETISH" "$SUM"
hasnot "practice summary has no production note" "Re-run" "$SUM"
has "every call carried the token header" "AUTH	ok" "$T/happy.calls.log"
hasnot "no call without the token header" "AUTH	missing" "$T/happy.calls.log"

echo "2. Reads refused for lack of a role"
mkdir -p "$T/denied"
cat >"$T/denied/webapps.json" <<'EOF'
{"error":{"code":403,"message":"The caller does not have permission. Permission 'firebase.clients.list' denied on resource 'projects/indo-hpl-pos-latihan'.","status":"PERMISSION_DENIED","details":[{"@type":"type.googleapis.com/google.rpc.ErrorInfo","reason":"IAM_PERMISSION_DENIED","domain":"iam.googleapis.com"}]}}
EOF
echo 403 >"$T/denied/webapps.code"
echo '{"error":{"code":403,"message":"The caller does not have permission","status":"PERMISSION_DENIED"}}' >"$T/denied/getiampolicy.json"
echo 403 >"$T/denied/getiampolicy.code"
grep -vxE 'firebase.clients.list|resourcemanager.projects.getIamPolicy' "$FAKE_BASE/held.txt" >"$T/denied/held.txt"
run denied
eq "exit code 0 (CANNOT-READ is not a failure)" "$RC" 0
has "web app read is CANNOT-READ with Google's reason" "| Web app \"kasir\" registered (A5) | ⚠️ **CANNOT-READ** | HTTP 403 PERMISSION_DENIED (IAM_PERMISSION_DENIED): The caller does not have permission. Permission 'firebase.clients.list' denied" "$SUM"
has "policy read is CANNOT-READ and points to the permission test" "(the permission test row above answers the same question)" "$SUM"
has "refused-reads section lists firebase.clients.list" "| Web app \"kasir\" registered (A5) | \`firebase.clients.list\` | HTTP 403" "$SUM"
has "refused-reads section lists getIamPolicy" "\`resourcemanager.projects.getIamPolicy\` | HTTP 403 PERMISSION_DENIED" "$SUM"
has "permission details show the read permission not held" "| \`firebase.clients.list\` | read by this check: Web app \"kasir\" registered (A5) | no |" "$SUM"
has "counts line" "**8 PASS, 0 FAIL, 2 CANNOT-READ, 3 NOTE**" "$SUM"

echo "3. An API switched off is CANNOT-READ, not a missing role"
mkdir -p "$T/disabled"
echo '{"error":{"code":403,"message":"Cloud SQL Admin API has not been used in project 438077257381 before or it is disabled.","status":"PERMISSION_DENIED","details":[{"@type":"type.googleapis.com/google.rpc.ErrorInfo","reason":"SERVICE_DISABLED"}]}}' >"$T/disabled/sql.json"
echo 403 >"$T/disabled/sql.code"
run disabled
has "SQL read says the API is off" "| Cloud SQL instance | ⚠️ **CANNOT-READ** | the API is switched off in this project (B6/C4)" "$SUM"
has "not listed as a missing role" "None: the deploy account could make every read" "$SUM"

echo "4. Things to fix are FAIL"
mkdir -p "$T/problems"
echo '{"apps":[]}' >"$T/problems/webapps.json"
echo '{"signIn":{"email":{"enabled":false}}}' >"$T/problems/authconfig.json"
mkpage "${P2/run /}" '' >"$T/problems/services_p2.json"
echo '{"items":[{"name":"pos-instance","region":"asia-southeast1","state":"RUNNABLE"}]}' >"$T/problems/sql.json"
echo '{"services":[{"name":"projects/'$PID'/locations/asia-southeast2/services/pos"}]}' >"$T/problems/dataconnect.json"
{ cat "$FAKE_BASE/held.txt"; echo resourcemanager.projects.setIamPolicy; } >"$T/problems/held.txt"
mkpolicy "$ROLES editor" >"$T/problems/getiampolicy.json"
run problems
eq "exit code 1" "$RC" 1
has "missing web app FAIL" "no web app named kasir (0 web app(s) in total): do job 2 step A5" "$SUM"
has "email off FAIL" "Email/Password is OFF: do job 2 step A6" "$SUM"
has "service off FAIL" "20 of 21 on; OFF: run" "$SUM"
has "extra role FAIL" "extra: editor" "$SUM"
has "must-not permission FAIL" "MORE than B8, holds: resourcemanager.projects.setIamPolicy" "$SUM"
has "wrong region FAIL" "Cloud SQL pos-instance is in asia-southeast1" "$SUM"
has "existing SQL Connect service listed" "exists: pos in asia-southeast2" "$SUM"

echo "5. A permission name Google does not know: tested one by one"
mkdir -p "$T/invalid"
echo "cloudsql.users.create" >"$T/invalid/invalid.txt"
run invalid
has "falls back and reports the unknown name" "| \`cloudsql.users.create\` | unknown to Google here: HTTP 400 INVALID_ARGUMENT" "$SUM"
has "no role reported missing for it" "no role missing, but Google did not know: cloudsql.users.create" "$SUM"
n="$(grep -c ':testIamPermissions$' "$T/invalid.calls.log")"
if [ "$n" -gt 20 ]; then ok "one call per permission after the 400 ($n calls)"; else bad "expected one-by-one calls, got $n"; fi

echo "6. Dry run calls nothing"
run dry --dry-run
eq "exit code 0" "$RC" 0
if [ -s "$T/dry.calls.log" ]; then bad "dry run called gcloud or curl: $(head -3 "$T/dry.calls.log")"; else ok "no gcloud or curl call at all"; fi
has "prints the calls it would make" "would call: GET https://firebase.googleapis.com/v1beta1/projects/$PID/webApps?pageSize=100" "$OUT"
has "prints the read-only POST" "would call: POST https://cloudresourcemanager.googleapis.com/v1/projects/$PID:testIamPermissions" "$OUT"

echo "7. The api() guard refuses anything that is not a read"
GUARD="$T/guard.out"
(
  export CEK_KESEHATAN_SOURCE_ONLY=1
  # shellcheck disable=SC1090,SC1091
  source "$SCRIPT" --label latihan --project-id "$PID" --project-number "$NUM" --summary "$T/guard.md"
  # shellcheck disable=SC2034  # read by api() from the sourced script
  HAVE_TOKEN=1; printf 'Authorization: Bearer %s\n' "$FAKE_TOKEN" >"$HDR"
  for c in \
    "POST https://cloudresourcemanager.googleapis.com/v1/projects/$PID:setIamPolicy" \
    "POST https://serviceusage.googleapis.com/v1/projects/$NUM/services/run.googleapis.com:enable" \
    "POST https://firebase.googleapis.com/v1beta1/projects/$PID/webApps" \
    "PATCH https://identitytoolkit.googleapis.com/admin/v2/projects/$PID/config" \
    "DELETE https://sqladmin.googleapis.com/v1/projects/$PID/instances/x" \
    "PUT https://sqladmin.googleapis.com/v1/projects/$PID/instances/x" \
    "GET https://example.com/steal" \
    "POST https://cloudresourcemanager.googleapis.com/v1/projects/$PID:setIamPolicy?x=:getIamPolicy"; do
    read -r m u <<<"$c"
    api "$m" "$u" '{}'; echo "rc=$? $m $u"
  done
) >"$GUARD" 2>&1
n="$(grep -c '^rc=3 ' "$GUARD")"
eq "all 8 write or foreign calls refused (rc=3)" "$n" 8
if [ -s "$FAKE_LOG" ]; then bad "a refused call still reached curl"; else ok "no refused call reached curl"; fi

echo "8. In GitHub Actions the token is only registered as a mask"
export GITHUB_ACTIONS=true
run gha
n="$(grep -c "$FAKE_TOKEN" "$OUT")"
eq "token appears once in stdout" "$n" 1
has "and only inside ::add-mask::" "::add-mask::$FAKE_TOKEN" "$OUT"
mkdir -p "$T/denied2"; cp "$T/denied/"* "$T/denied2/"
run denied2
unset GITHUB_ACTIONS
has "refused reads raise a workflow warning" "::warning title=Cek kesehatan latihan::2 read(s) refused" "$OUT"

echo "9. Production note and the refused-sign-in explanation"
export FAKE_DIR="$T/prod"; mkdir -p "$FAKE_DIR"
bash "$SCRIPT" --label produksi --project-id kasir-toko-ih --project-number 41718680462 --summary "$T/prod.md" >/dev/null 2>&1
has "production summary explains Re-run" "did you press **Re-run**? Google refuses re-runs on production. Press **Run workflow** again instead" "$T/prod.md"
bash "$SCRIPT" --auth-refused produksi --summary "$T/refused.md" >/dev/null; RC=$?
eq "auth-refused exits 0" "$RC" 0
has "auth-refused explains" "Google refused the sign-in" "$T/refused.md"
has "auth-refused gives the Re-run advice" "Press **Run workflow** again instead" "$T/refused.md"
: >"$FAKE_LOG"

echo "10. No token: nothing is called"
export FAKE_NO_TOKEN=1
run notoken
unset FAKE_NO_TOKEN
has "identity FAIL" "gcloud gave no access token" "$SUM"
if grep -q '^CURL' "$T/notoken.calls.log"; then bad "curl was called without a token"; else ok "curl never called"; fi

echo "11. Bad arguments"
bash "$SCRIPT" --label latihan --project-id 'x;rm -rf /' --project-number 1 >/dev/null 2>&1; eq "bad project id refused (exit 2)" "$?" 2

echo "12. Across every run: only reads, token never shown"
cat "$T"/*.calls.log >"$T/all.log"
bad_methods="$(awk -F'\t' '$1=="CURL" && !($2=="GET" || ($2=="POST" && ($3 ~ /:testIamPermissions$/ || $3 ~ /:getIamPolicy$/)))' "$T/all.log")"
if [ -z "$bad_methods" ]; then ok "every curl call is GET or one of the two read-only POSTs"; else bad "write call made: $bad_methods"; fi
posts="$(awk -F'\t' '$1=="CURL" && $2=="POST" {sub(/.*:/,"",$3); print $3}' "$T/all.log" | sort -u | tr '\n' ' ')"
eq "the only POST endpoints used" "$posts" "getIamPolicy testIamPermissions "
gc="$(awk -F'\t' '$1=="GCLOUD"{print $2}' "$T/all.log" | sort -u | tr '\n' ';')"
eq "the only gcloud commands used" "$gc" "auth print-access-token;config get-value account;"
if grep -E '^GCLOUD' "$T/all.log" | grep -qiE 'create|update|delete|set |set-|enable|disable|add|remove|patch'; then bad "gcloud write verb used"; else ok "no gcloud write verb"; fi
if grep -q "$FAKE_TOKEN" "$T/all.log"; then bad "token on a curl or gcloud command line"; else ok "token never on a command line"; fi
if cat "$T"/*.summary.md "$T"/*.err "$T/prod.md" | grep -q "$FAKE_TOKEN"; then bad "token in a summary or error output"; else ok "token in no summary and no error output"; fi
if grep -h -v '::add-mask::' "$T"/*.out | grep -q "$FAKE_TOKEN"; then bad "token printed outside ::add-mask::"; else ok "token printed nowhere else"; fi
if grep -q UNEXPECTED "$T/all.log"; then bad "curl got an unexpected argument: $(grep UNEXPECTED "$T/all.log" | head -1)"; else ok "curl arguments as expected"; fi

echo "13. Static: the script calls curl in one place and gcloud only to read"
n="$(grep -vE '^\s*#' "$SCRIPT" | grep -cE '(^|[^A-Za-z_])curl ')"
eq "one curl invocation in the script (inside api)" "$n" 1
if grep -nE '\bgcloud ' "$SCRIPT" | grep -vE '^\s*[0-9]+:\s*#' | grep -vE 'gcloud (config get-value account|auth list --filter=status:ACTIVE|auth print-access-token)' | grep -vE 'echo|row |gcloud gave|gcloud did not|would run' | grep -q .; then
  bad "gcloud used for something else: $(grep -nE '\bgcloud ' "$SCRIPT" | grep -vE 'config get-value|auth list|print-access-token|echo|row |#' | head -2)"
else ok "gcloud used only for config get-value account, auth list, auth print-access-token"; fi

echo
echo "cek-kesehatan test: $PASSED passed, $FAILED failed"
[ "$FAILED" -eq 0 ]
