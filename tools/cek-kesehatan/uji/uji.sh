#!/usr/bin/env bash
# Test of tools/cek-kesehatan/cek-kesehatan.sh with a fake gcloud and curl on PATH (uji/palsu/).
# Proves: only read calls are made (GET, plus the two read-only POSTs :testIamPermissions and
# :getIamPolicy), the token is never on a command line or in the output, permission-denied is reported
# as CANNOT-READ with Google's reason (and other refusals are not called a missing role), a reply that
# is not JSON never turns into PASS or "none yet", the summary table renders, and a check that stops
# early still writes what it has.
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
unset GITHUB_ACTIONS GITHUB_STEP_SUMMARY GITHUB_RUN_ATTEMPT GITHUB_ACTOR_ID GITHUB_EVENT_NAME GITHUB_REF_NAME GITHUB_SHA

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
WEBKEY="AIzaFAKE-web-key-must-never-appear"
echo '{"projectId":"'$PID'","appId":"1:'$NUM':web:abc","apiKey":"'$WEBKEY'","authDomain":"x"}' >"$FAKE_BASE/webappconfig.json"
echo '{"email":"pos-fungsi@'$PID'.iam.gserviceaccount.com"}' >"$FAKE_BASE/iamsa.json"
echo '{"signIn":{"email":{"enabled":true,"passwordRequired":true}},"client":{"apiKey":"'$WEBKEY'","permissions":{"disabledUserSignup":true}}}' >"$FAKE_BASE/authconfig.json"
ROLES="firebasehosting.admin firebasedataconnect.admin cloudsql.admin cloudfunctions.admin iam.serviceAccountUser serviceusage.serviceUsageConsumer run.admin artifactregistry.admin cloudscheduler.admin firebaseauth.admin monitoring.alertPolicyEditor monitoring.notificationChannelEditor"
mkpolicy() { # mkpolicy "<roles for the SA>"
  local first=1 r
  printf '{"version":1,"etag":"x","bindings":[{"role":"roles/owner","members":["user:private.person@example.com"]}'
  for r in $1; do printf ',{"role":"roles/%s","members":["serviceAccount:%s","user:private.person@example.com"]}' "$r" "$SA"; done
  printf ',{"role":"roles/cloudbuild.builds.builder","members":["serviceAccount:%s-compute@developer.gserviceaccount.com"]}' "$NUM"
  printf ',{"role":"roles/cloudsql.client","members":["serviceAccount:pos-fungsi@%s.iam.gserviceaccount.com","user:private.person@example.com"]}' "$PID"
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
iam.serviceAccounts.get
cloudbuild.builds.get
cloudsql.instances.login
EOF
# Everything "firebase deploy" checks for (B8 holds all of it); Secret Manager is left out on purpose.
for p in firebase.projects.get firebasehosting.sites.update \
  cloudfunctions.functions.list cloudfunctions.functions.create cloudfunctions.functions.get \
  cloudfunctions.functions.update cloudfunctions.functions.delete cloudfunctions.operations.get \
  cloudsql.databases.create cloudsql.databases.update cloudsql.instances.connect cloudsql.instances.create \
  cloudsql.instances.get cloudsql.instances.list cloudsql.instances.update cloudsql.users.create \
  firebasedataconnect.connectors.create firebasedataconnect.connectors.delete firebasedataconnect.connectors.list \
  firebasedataconnect.connectors.update firebasedataconnect.operations.get firebasedataconnect.services.create \
  firebasedataconnect.services.delete firebasedataconnect.services.update firebasedataconnect.services.list \
  firebasedataconnect.schemas.create firebasedataconnect.schemas.delete firebasedataconnect.schemas.list \
  firebasedataconnect.schemas.update; do echo "$p"; done >>"$FAKE_BASE/held.txt"
sort -u -o "$FAKE_BASE/held.txt" "$FAKE_BASE/held.txt"
echo '{}' >"$FAKE_BASE/dataconnect.json"
echo '{}' >"$FAKE_BASE/sql.json"
backups() { echo '{"backups":[{"name":"projects/p/backups/a","instance":"pos-instance","state":"SUCCESSFUL","backupInterval":{"endTime":"'"$1"'"}},{"name":"projects/p/backups/b","instance":"pos-instance","state":"FAILED","backupInterval":{"endTime":"'"$(date -u +%FT%TZ)"'"}},{"name":"projects/p/backups/c","instance":"uji-pulih-1","state":"SUCCESSFUL","backupInterval":{"endTime":"'"$(date -u +%FT%TZ)"'"}}]}'; }
backups "$(date -u -d '-20 hours' +%FT%TZ)" >"$FAKE_BASE/backups.json"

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
GITHUB_REF_NAME=claude/new-session-8qr4vb GITHUB_SHA=0123456789abcdef run happy
eq "exit code 0" "$RC" 0
has "header names the branch and commit" "Branch \`claude/new-session-8qr4vb\`, commit \`0123456\`" "$SUM"
has "web app config PASS" "| Web app config readable (for the build) | ✅ **PASS** | project id, app id and web key present (values not shown) |" "$SUM"
hasnot "the web key is never printed" "$WEBKEY" "$SUM"
has "firebase deploy permission check PASS" "| firebase deploy permission check (hosting, functions, dataconnect) | ✅ **PASS** | all 29 permissions" "$SUM"
has "pipeline gaps section is visible (not folded)" "### Permissions the release pipeline will need but the deploy account lacks" "$SUM"
has "Secret Manager gap listed" "| \`secretmanager.secrets.getIamPolicy\` | firebase deploy reads each secret's access list |" "$SUM"
hasnot "a held pipeline permission is not a gap" "| \`cloudsql.instances.login\` | terapkan-sql" "$SUM"
has "pos-fungsi exists (NOTE)" "| Functions runtime account pos-fungsi | ℹ️ **NOTE** | exists |" "$SUM"
has "pos-fungsi roles shown by name only" "| ℹ️ **NOTE** | roles/cloudsql.client |" "$SUM"
has "build account role found" "| Build account has cloudbuild.builds.builder (B8a/C6a) | ℹ️ **NOTE** | yes |" "$SUM"
has "summary table header renders" "| Check | Result | Detail |" "$SUM"
has "identity PASS" "| Signed in as | ✅ **PASS** | $SA" "$SUM"
has "project name and number PASS" "INDO HPL POS LATIHAN, $PID, number $NUM, ACTIVE, parent organization 280013845632" "$SUM"
has "Firebase row: no default Hosting site in the record is said, not failed" "| Firebase added to the project | ✅ **PASS** | INDO HPL POS LATIHAN ACTIVE; default Hosting site: not listed in the project record |" "$SUM"
has "services PASS across two pages" "| Services from B6/C4 on | ✅ **PASS** | all 21 on |" "$SUM"
has "web app kasir PASS" "one web app named kasir" "$SUM"
has "email PASS" "| Email/Password sign-in on (A6) | ✅ **PASS** |" "$SUM"
has "roles from the policy PASS" "exactly the 12 roles of B8" "$SUM"
has "permission test PASS" "| Deploy account rights (permission test) | ✅ **PASS** |" "$SUM"
has "SQL Connect not yet is a NOTE" "| SQL Connect (Data Connect) service | ℹ️ **NOTE** | none yet. Expected" "$SUM"
has "Cloud SQL not yet is a NOTE" "| Cloud SQL instance | ℹ️ **NOTE** | none yet." "$SUM"
has "region NOTE when nothing exists" "nothing created yet, so nothing to check" "$SUM"
has "no refused reads" "None: every read of this check succeeded" "$SUM"
has "counts line" "**13 PASS, 0 FAIL, 0 CANNOT-READ, 7 NOTE**" "$SUM"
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
has "counts line (no web app list, so no config read; no policy, so no runtime-account roles)" "**10 PASS, 0 FAIL, 2 CANNOT-READ, 5 NOTE**" "$SUM"

echo "3. An API switched off is CANNOT-READ, not a missing role"
mkdir -p "$T/disabled"
echo '{"error":{"code":403,"message":"Cloud SQL Admin API has not been used in project 438077257381 before or it is disabled.","status":"PERMISSION_DENIED","details":[{"@type":"type.googleapis.com/google.rpc.ErrorInfo","reason":"SERVICE_DISABLED"}]}}' >"$T/disabled/sql.json"
echo 403 >"$T/disabled/sql.code"
run disabled
has "SQL read says the API is off" "| Cloud SQL instance | ⚠️ **CANNOT-READ** | the API is switched off in this project (B6/C4)" "$SUM"
has "not listed as a missing role" "None: every read of this check succeeded" "$SUM"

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

echo "4b. After release guide Part 1 block 3: secretmanager.viewer is expected, any other extra role is not"
# The practice project as it is since 8 Dec: block 3 gave the deploy account roles/secretmanager.viewer,
# so it holds the three Secret Manager read permissions and its role list has 13 entries. That must not
# turn the run red (it did on 25 Dec: "extra: secretmanager.viewer", exit code 1).
mkdir -p "$T/rilis"
mkpolicy "$ROLES secretmanager.viewer" >"$T/rilis/getiampolicy.json"
echo '{"projectId":"'$PID'","projectNumber":"'$NUM'","displayName":"INDO HPL POS LATIHAN","state":"ACTIVE","resources":{"hostingSite":"'$PID'"}}' >"$T/rilis/firebaseproject.json"
{ cat "$FAKE_BASE/held.txt"; printf '%s\n' secretmanager.versions.get secretmanager.secrets.get secretmanager.secrets.getIamPolicy; } >"$T/rilis/held.txt"
run rilis
eq "exit code 0" "$RC" 0
has "roles row PASS and names the release-guide role" "| Deploy account roles = B8/C6 (read from the project's role list) | ✅ **PASS** | the 12 roles of B8, and secretmanager.viewer (release guide Part 1 block 3) |" "$SUM"
hasnot "the release-guide role is not called extra" "extra: secretmanager.viewer" "$SUM"
has "no pipeline permission missing" "None: the deploy account holds every permission on this list." "$SUM"
has "Firebase row names the default Hosting site" "| Firebase added to the project | ✅ **PASS** | INDO HPL POS LATIHAN ACTIVE; default Hosting site: $PID |" "$SUM"
has "counts line" "**13 PASS, 0 FAIL, 0 CANNOT-READ, 7 NOTE**" "$SUM"
mkdir -p "$T/rilis-lebih"
mkpolicy "$ROLES secretmanager.viewer secretmanager.secretAccessor" >"$T/rilis-lebih/getiampolicy.json"
run rilis-lebih
eq "exit code 1 (a role beyond B8 and block 3)" "$RC" 1
has "only the other role is extra" "| ❌ **FAIL** | extra: secretmanager.secretAccessor |" "$SUM"
mkdir -p "$T/rilis-kurang"
mkpolicy "${ROLES/run.admin /} secretmanager.viewer" >"$T/rilis-kurang/getiampolicy.json"
run rilis-kurang
eq "exit code 1 (a B8 role missing)" "$RC" 1
has "the missing B8 role is named" "| ❌ **FAIL** | missing: run.admin." "$SUM"
hasnot "and the release-guide role is not called extra there" "extra: secretmanager" "$SUM"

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
    "POST https://cloudresourcemanager.googleapis.com/v1/projects/$PID:setIamPolicy?x=:getIamPolicy" \
    "POST https://cloudresourcemanager.googleapis.com/v1/projects/$PID:setIamPolicy#:testIamPermissions" \
    "GET https://evil.example/.googleapis.com/steal" \
    "GET https://user@evil.example/x.googleapis.com/y" \
    "GET https://evil.example#.googleapis.com/x" \
    "GET https://evil.example?.googleapis.com/x"; do
    read -r m u <<<"$c"
    if [ "$m" = GET ]; then api "$m" "$u"; else api "$m" "$u" '{}'; fi   # GETs without a body: the host check itself must refuse
    echo "rc=$? $m $u"
  done
) >"$GUARD" 2>&1
n="$(grep -c '^rc=3 ' "$GUARD")"
eq "all 13 write or foreign calls refused (rc=3)" "$n" 13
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
has "auth-refused explains" "no sign-in" "$T/refused.md"
has "auth-refused gives the Re-run advice" "Press **Run workflow** again instead" "$T/refused.md"
: >"$FAKE_LOG"

echo "10. No token: nothing is called"
export FAKE_NO_TOKEN=1
run notoken
unset FAKE_NO_TOKEN
has "identity FAIL" "Google issued no access token for $SA" "$SUM"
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
# Every "gcloud " outside comments and quoted text must be one of the three exact read commands.
# Text in quotes is dropped unless it holds a command substitution "$(...)"; then every remaining
# "gcloud" must be one of the three, and must sit in command position.
code="$(grep -vE '^\s*#' "$SCRIPT" | perl -pe 's/\x27[^\x27]*\x27//g; s/"((?:[^"\\]|\\.)*)"/index($1, q{$(}) >= 0 ? qq{"$1"} : q{""}/ge')"
calls="$(grep -oE '(^|[;&|({]|\$\(|then |do |else )\s*gcloud [a-z-]+ [a-z-]+' <<<"$code" | sed -E 's/^.*gcloud/gcloud/' | sort | tr '\n' ';')"
eq "gcloud called only as config get-value, auth list, auth print-access-token (once each)" "$calls" "gcloud auth list;gcloud auth print-access-token;gcloud config get-value;"
n="$(grep -oE 'gcloud' <<<"$code" | wc -l | tr -d ' ')"
eq "no other gcloud anywhere outside plain text" "$n" 3
# The same filter must catch a write hidden behind an echo on one line.
n="$(printf '%s\n' 'echo x; gcloud services enable run.googleapis.com' | perl -pe 's/\x27[^\x27]*\x27//g; s/"((?:[^"\\]|\\.)*)"/index($1, q{$(}) >= 0 ? qq{"$1"} : q{""}/ge' | grep -cE '(^|[;&|({]|\$\(|then |do |else )\s*gcloud ')"
eq "the static filter sees 'echo x; gcloud services enable'" "$n" 1

echo "14. Google issues no token: the reason is shown, the token is not"
export FAKE_TOKEN_ERR="ERROR: (gcloud.auth.print-access-token) There was a problem refreshing your current auth tokens: ('Unable to acquire impersonated credentials', '{\"error\": {\"code\": 403, \"message\": \"Permission iam.serviceAccounts.getAccessToken denied on resource (or it may not exist).\", \"status\": \"PERMISSION_DENIED\"}}') ya29.LEAK-looking-thing"
run tokenerr
unset FAKE_TOKEN_ERR
eq "exit code 1" "$RC" 1
has "reason names getAccessToken" "iam.serviceAccounts.getAccessToken" "$SUM"
has "reason names PERMISSION_DENIED" "PERMISSION_DENIED" "$SUM"
has "points to B11/C9" "the B11/C9 permission (roles/iam.workloadIdentityUser for the pool)" "$SUM"
hasnot "gcloud's raw text is not copied" "ya29." "$SUM"
if grep -q '^CURL' "$T/tokenerr.calls.log"; then bad "curl called without a token"; else ok "curl never called"; fi

echo "15. A reply that is not JSON is CANNOT-READ, never PASS or none-yet"
mkdir -p "$T/html"
for k in project billing services firebaseproject webapps authconfig getiampolicy dataconnect sql iamsa; do
  echo '<html><body>proxy login</body></html>' >"$T/html/$k.json"
done
run html
hasnot "no PASS for Firebase" "| Firebase added to the project | ✅ **PASS**" "$SUM"
has "Firebase row CANNOT-READ" "| Firebase added to the project | ⚠️ **CANNOT-READ** | HTTP 200 but the reply was not JSON" "$SUM"
has "SQL Connect row CANNOT-READ" "| SQL Connect (Data Connect) service | ⚠️ **CANNOT-READ** | HTTP 200 but the reply was not JSON" "$SUM"
hasnot "no none-yet from a bad reply" "none yet. Expected" "$SUM"
mkdir -p "$T/emptyfb"; echo '{}' >"$T/emptyfb/firebaseproject.json"
run emptyfb
has "an empty Firebase reply is FAIL, not PASS" "| Firebase added to the project | ❌ **FAIL** |" "$SUM"

echo "16. Refusals that are not a missing role"
mkdir -p "$T/other403"
echo '{"error":{"code":403,"message":"Billing is disabled","status":"PERMISSION_DENIED","details":[{"reason":"BILLING_DISABLED"}]}}' >"$T/other403/sql.json"; echo 403 >"$T/other403/sql.code"
echo '{"error":{"code":401,"message":"Request had invalid authentication credentials.","status":"UNAUTHENTICATED"}}' >"$T/other403/dataconnect.json"; echo 401 >"$T/other403/dataconnect.code"
echo '{"error":{"code":403,"message":"The caller does not have permission","status":"PERMISSION_DENIED"}}' >"$T/other403/billing.json"; echo 403 >"$T/other403/billing.code"
run other403
has "BILLING_DISABLED is not a missing role" "| Cloud SQL instance | ⚠️ **CANNOT-READ** | not a missing role: BILLING_DISABLED." "$SUM"
has "401 is a sign-in problem" "| SQL Connect (Data Connect) service | ⚠️ **CANNOT-READ** | sign-in problem (HTTP 401), not a missing role" "$SUM"
has "billing refused although its permission is held" "refused although \`resourcemanager.projects.get\` is held" "$SUM"
has "none of the three listed as a missing role" "None: every read of this check succeeded" "$SUM"

echo "17. A permission firebase deploy checks for is missing"
mkdir -p "$T/preflight"
grep -vxF cloudfunctions.operations.get "$FAKE_BASE/held.txt" >"$T/preflight/held.txt"
run preflight
eq "exit code 1" "$RC" 1
has "firebase deploy check FAIL names it" "| firebase deploy permission check (hosting, functions, dataconnect) | ❌ **FAIL** | missing 1 of 29: cloudfunctions.operations.get |" "$SUM"

echo "18. The web app config read refused"
mkdir -p "$T/configdenied"
echo '{"error":{"code":403,"message":"Permission denied","status":"PERMISSION_DENIED","details":[{"reason":"IAM_PERMISSION_DENIED"}]}}' >"$T/configdenied/webappconfig.json"; echo 403 >"$T/configdenied/webappconfig.code"
grep -vxF firebase.clients.get "$FAKE_BASE/held.txt" >"$T/configdenied/held.txt"
echo '{"error":{"code":404,"message":"not found","status":"NOT_FOUND"}}' >"$T/configdenied/iamsa.json"; echo 404 >"$T/configdenied/iamsa.code"
run configdenied
has "config row CANNOT-READ" "| Web app config readable (for the build) | ⚠️ **CANNOT-READ** | HTTP 403" "$SUM"
has "listed as a missing role" "| Web app config readable (for the build) | \`firebase.clients.get\` |" "$SUM"
has "pos-fungsi not yet is a NOTE" "| Functions runtime account pos-fungsi | ℹ️ **NOTE** | not created yet" "$SUM"

echo "19. Stopped half-way (runner cancel): the rows so far are still written"
export FAKE_KILL_ON=webapps
run killed
unset FAKE_KILL_ON
if [ "$RC" -ne 0 ]; then ok "non-zero exit ($RC)"; else bad "exit code 0 after a stop"; fi
has "says it stopped early" "**The check stopped early" "$SUM"
has "rows before the stop are written" "| Project name and number | ✅ **PASS**" "$SUM"
hasnot "rows after the stop are not invented" "| Email/Password sign-in on (A6) |" "$SUM"

echo "20. Production database: backups, point-in-time recovery, deletion protection, Jakarta"
dbset() { mkdir -p "$T/$1"; echo '{"items":[{"name":"pos-instance-2","region":"asia-southeast2","state":"RUNNABLE","settings":{}},{"name":"pos-instance","region":"asia-southeast2","state":"'"${3:-RUNNABLE}"'","createTime":"'"${4:-2026-12-28T15:00:00Z}"'","settings":'"$2"'}]}' >"$T/$1/sql.json"; }
ALLON='{"deletionProtectionEnabled":true,"retainBackupsOnDelete":true,"finalBackupConfig":{"enabled":true,"retentionDays":30},"backupConfiguration":{"enabled":true,"location":"asia-southeast2","pointInTimeRecoveryEnabled":true,"transactionLogRetentionDays":7,"backupRetentionSettings":{"retainedBackups":7}}}'
dbset dbon "$ALLON"; run dbon --label produksi
eq "all on: exit code 0" "$RC" 0
has "backups PASS" "| Database backups | ✅ **PASS** | daily backup is on, 7 kept |" "$SUM"
has "point-in-time recovery PASS" "| Database point-in-time recovery | ✅ **PASS** | on, 7 days of logs |" "$SUM"
has "deletion protection PASS" "| Database deletion protection | ✅ **PASS** | on, and backups are kept after a deletion |" "$SUM"
has "location PASS" "| Database backups stored in Jakarta | ✅ **PASS** | asia-southeast2 |" "$SUM"
dbset dboff '{"deletionProtectionEnabled":false,"backupConfiguration":{"enabled":false,"startTime":"03:00"}}'; run dboff --label produksi
eq "all off: exit code 1" "$RC" 1
for k in "Database backups" "Database point-in-time recovery" "Database deletion protection" "Database backups stored in Jakarta"; do
  has "$k off is FAIL" "| $k | ❌ **FAIL** |" "$SUM"
done
dbset dbempty '{}'; run dbempty --label produksi
eq "absent settings: 4 FAIL" "$(grep -c '^| Database .*FAIL' "$SUM")" 4
dbset dbasia "${ALLON/asia-southeast2/asia}"; run dbasia --label produksi
has "backups outside Jakarta FAIL" "| Database backups stored in Jakarta | ❌ **FAIL** | asia, not asia-southeast2" "$SUM"
eq "and it is the only FAIL" "$(grep -c '❌ \*\*FAIL\*\*' "$SUM")" 1
run dbnone --label produksi
eq "no instance yet: exit code 0" "$RC" 0
has "no instance yet is a NOTE" "| Database backups | ℹ️ **NOTE** | no pos-instance yet" "$SUM"
dbset lat '{"backupConfiguration":{"enabled":false}}'; run lat
eq "practice without backups: exit code 0" "$RC" 0
has "practice: off on purpose is a NOTE" "| Database backups | ℹ️ **NOTE** | off on purpose" "$SUM"
hasnot "practice: no other database row" "Database point-in-time recovery" "$SUM"
dbset laton "$ALLON"; run laton
has "practice with backups on is pointed out" "| Database backups | ℹ️ **NOTE** | ON in the practice copy" "$SUM"

has "a backup of the last two days PASS" "| Newest good database backup | ✅ **PASS** |" "$T/dbon.summary.md"
hasnot "no drill copy: no row about one" "Restore-drill copy" "$T/dbon.summary.md"
dbset dblemah "$(echo "$ALLON" | sed 's/"retainedBackups":7/"retainedBackups":1/; s/"transactionLogRetentionDays":7/"transactionLogRetentionDays":1/; s/"retainBackupsOnDelete":true/"retainBackupsOnDelete":false/')"; run dblemah --label produksi
eq "weaker than the release demands: 3 FAIL" "$(grep -c '^| Database .*FAIL' "$SUM")" 3
dbset dbgagal "$ALLON"; backups "$(date -u -d '-60 hours' +%FT%TZ)" >"$T/dbgagal/backups.json"; run dbgagal --label produksi
eq "daily backups keep failing: exit code 1" "$RC" 1
has "and says so" "| Newest good database backup | ❌ **FAIL** | the newest is of" "$SUM"
dbset dbtanpa "$ALLON" RUNNABLE 2026-12-01T15:00:00Z; echo '{}' >"$T/dbtanpa/backups.json"; run dbtanpa --label produksi
has "no backup at all, database not new: FAIL" "| Newest good database backup | ❌ **FAIL** | none at all" "$SUM"
dbset dbbaru "$ALLON" RUNNABLE "$(date -u -d '-3 hours' +%FT%TZ)"; echo '{}' >"$T/dbbaru/backups.json"; run dbbaru --label produksi
eq "a database of today has none yet: exit code 0" "$RC" 0
has "as a NOTE" "| Newest good database backup | ℹ️ **NOTE** | none yet" "$SUM"
dbset dbtolak "$ALLON"; echo '{"error":{"code":403,"message":"no","status":"PERMISSION_DENIED"}}' >"$T/dbtolak/backups.json"; echo 403 >"$T/dbtolak/backups.code"; run dbtolak --label produksi
has "the list refused is CANNOT-READ, never PASS" "| Newest good database backup | ⚠️ **CANNOT-READ** |" "$SUM"
dbset dbhenti "$ALLON" SUSPENDED; run dbhenti --label produksi
has "a database that does not run is FAIL" "| Cloud SQL instance | ❌ **FAIL** | pos-instance is SUSPENDED" "$SUM"
mkdir -p "$T/dbwarn"; echo '{"warnings":[{"code":"REGION_UNREACHABLE","region":"asia-southeast2"}]}' >"$T/dbwarn/sql.json"; run dbwarn --label produksi
has "a list that is not whole is CANNOT-READ" "| Cloud SQL instance | ⚠️ **CANNOT-READ** |" "$SUM"
hasnot "and not \"none yet\"" "| Cloud SQL instance | ℹ️ **NOTE** | none yet" "$SUM"
mkdir -p "$T/dbsalin"; sed 's/"pos-instance-2"/"uji-pulih-1"/' "$T/dbon/sql.json" >"$T/dbsalin/sql.json"; run dbsalin --label produksi
has "a drill copy left behind is FAIL" "| Restore-drill copy left behind | ❌ **FAIL** | uji-pulih-1 holds" "$SUM"

mkdir -p "$T/dbhilang"; echo '{"items":[{"name":"uji-pulih-1","region":"asia-southeast2","state":"RUNNABLE","settings":{}}]}' >"$T/dbhilang/sql.json"; run dbhilang --label produksi
has "the live database is gone and a drill copy is left: FAIL, do not delete it" "| Live database missing | ❌ **FAIL** | pos-instance is gone and uji-pulih-1 may be the last running copy of the data: do NOT delete it" "$SUM"
hasnot "and no advice to delete it" "Restore-drill copy left behind" "$SUM"
dbset dbstop "${ALLON/\{/\{\"activationPolicy\":\"NEVER\",}"; run dbstop --label produksi
has "stopped by hand is FAIL, although Google says RUNNABLE" "| Cloud SQL instance | ❌ **FAIL** | pos-instance was stopped by hand" "$SUM"
dbset dbaneh "${ALLON/\"retainedBackups\":7/\"retainedBackups\":\"\"}"; run dbaneh --label produksi
has "an unreadable number is FAIL, not PASS" "| Database backups | ❌ **FAIL** | daily backup is on, but only ? kept" "$SUM"
for w in '{"warnings":[{"code":"REGION_UNREACHABLE"}]}' '{"backups":[],"nextPageToken":"p2"}'; do
  dbset dbsebagian "$ALLON"; echo "$w" >"$T/dbsebagian/backups.json"; run dbsebagian --label produksi
  has "a backup list that is not whole is CANNOT-READ" "| Newest good database backup | ⚠️ **CANNOT-READ** |" "$SUM"
done

echo "21. End users may not create their own account"
has "switched off PASS" "| Users cannot create their own account | ✅ **PASS** |" "$T/happy.summary.md"
for l in latihan produksi; do
  mkdir -p "$T/signup-$l"; echo '{"signIn":{"email":{"enabled":true,"passwordRequired":true}},"client":{"permissions":{"disabledUserSignup":false}}}' >"$T/signup-$l/authconfig.json"
  run "signup-$l" --label "$l"
  eq "$l: open sign-up: exit code 1" "$RC" 1
  has "$l: open sign-up FAIL" "| Users cannot create their own account | ❌ **FAIL** |" "$SUM"
done
mkdir -p "$T/signupabsent"; echo '{"signIn":{"email":{"enabled":true,"passwordRequired":true}},"client":{"permissions":{}}}' >"$T/signupabsent/authconfig.json"
run signupabsent
has "field absent is CANNOT-READ, not PASS" "| Users cannot create their own account | ⚠️ **CANNOT-READ** | Google's answer does not hold the field" "$SUM"

echo
echo "cek-kesehatan test: $PASSED passed, $FAILED failed"
[ "$FAILED" -eq 0 ]
