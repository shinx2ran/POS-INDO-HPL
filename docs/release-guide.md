# Release guide: putting the app on Google

Written Mon 7 Dec 2026 for the owner. The technical description is in the spec, `docs/spec/phase1-spec.md` section 1.5 ("The pipeline as built").

A **release** copies the current version of the app from GitHub to Google: the database rules, the server functions and the cashier app's web page. GitHub's robot does it for you when you press one button. It always goes to the **practice copy first** (`indo-hpl-pos-latihan`). Production (`kasir-toko-ih`) is updated only when you ask for it in the same click, and only after the practice copy passed its checks.

> **Never send me (or anyone) a password, a key or a code.** Nothing in this guide asks you to. The PIN secret in Part 1 is made inside Google and is never shown to anyone, including you and me. Project IDs and project numbers are not secret.

---

## Part 1. One-time setup in Cloud Shell (about 10 minutes per project)

Do this once for the practice project, then once for the production project, before the first release. Repeating a block is safe: it skips what already exists.

1. Open **console.cloud.google.com**, signed in with your owner account.
2. Click the **Cloud Shell** button (`>_`, top right). Wait for the black window.
3. Paste this line, press Enter, then type the project ID and press Enter. The first time, type the practice ID `indo-hpl-pos-latihan`; the second time, the production ID `kasir-toko-ih`.

```bash
read -r -p "Type the project ID, then press Enter: " PROJECT_ID
```

4. Paste this block (it only reads; it prepares the names the next blocks use):

```bash
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
FUNGSI="pos-fungsi@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOY="github-deploy@${PROJECT_ID}.iam.gserviceaccount.com"
BUILD="${PROJECT_NUMBER}-compute@developer.gserviceaccount.com"
echo "Project: ${PROJECT_ID}  number: ${PROJECT_NUMBER}"
```

*You should see:* `Project:` with the ID you typed and a long number. If the number is empty, the ID has a typo: do step 3 again.

**Block 1. The server functions' own account, `pos-fungsi`, and its three roles.** The functions run as this account. It may log in to the database and call the app's database service. It cannot change the project.

```bash
gcloud iam service-accounts describe "$FUNGSI" --project="$PROJECT_ID" >/dev/null 2>&1 \
  || gcloud iam service-accounts create pos-fungsi --project="$PROJECT_ID" --display-name="POS server functions"
for ROLE in roles/cloudsql.client roles/cloudsql.instanceUser roles/firebasedataconnect.dataAdmin; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${FUNGSI}" \
    --role="$ROLE" --condition=None --format=none && echo "added $ROLE to pos-fungsi"
done
```

*You should see:* `Created service account [pos-fungsi]` (only the first time), then three lines `added roles/...`. If it says "does not exist", wait one minute and paste the block again.

**Block 2. The build account may build the server functions.**

```bash
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${BUILD}" \
  --role=roles/cloudbuild.builds.builder --condition=None --format=none && echo "build account ready"
```

*You should see:* `build account ready`.

**Block 3. The release robot (`github-deploy`) may see which secrets exist, but not read them.**

```bash
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${DEPLOY}" \
  --role=roles/secretmanager.viewer --condition=None --format=none && echo "github-deploy may list secrets"
```

*You should see:* `github-deploy may list secrets`.

**Block 4. The PIN secret.** Google makes a random secret, keeps it in Jakarta, and lets only `pos-fungsi` read it. Nobody sees it; it is not printed.

```bash
if gcloud secrets describe PEPPER_PIN --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "PEPPER_PIN already exists: kept as it is"
else
  openssl rand -hex 32 | tr -d '\n' | gcloud secrets create PEPPER_PIN --project="$PROJECT_ID" \
    --replication-policy=user-managed --locations=asia-southeast2 --data-file=- && echo "PEPPER_PIN created"
fi
gcloud secrets add-iam-policy-binding PEPPER_PIN --project="$PROJECT_ID" --member="serviceAccount:${FUNGSI}" \
  --role=roles/secretmanager.secretAccessor --condition=None --format=none && echo "pos-fungsi may read PEPPER_PIN"
```

*You should see:* `PEPPER_PIN created` (or `already exists`), then `pos-fungsi may read PEPPER_PIN`.
**Never delete or replace PEPPER_PIN** once people have set their PINs: every PIN would stop working and everyone would have to set a new one.

5. Send me one line: `Release setup done: <PROJECT_ID>`. Then do Part 1 again for the other project.

What these blocks give, and why (for the record):

| Who | Role | Why |
|---|---|---|
| `pos-fungsi` (new) | `roles/cloudsql.client`, `roles/cloudsql.instanceUser` | The route C function logs in to the database with its Google identity, no password |
| `pos-fungsi` | `roles/firebasedataconnect.dataAdmin` | The PIN function calls the app's database service |
| `pos-fungsi` | `roles/secretmanager.secretAccessor` on `PEPPER_PIN` only | The PIN function reads the PIN secret; nobody else can |
| build account `<number>-compute@developer.gserviceaccount.com` | `roles/cloudbuild.builds.builder` | Google builds the functions with it; your organization's rules no longer give it this role automatically |
| `github-deploy` | `roles/secretmanager.viewer` | The deploy checks that the PIN secret exists before it deploys; this role cannot read a secret's value |

The release checks all of this in its first step ("prasyarat") and stops with a list if anything is missing.

---

## Part 2. A practice release (any time)

1. Open **github.com/shinx2ran/POS-INDO-HPL**, signed in as `shinx2ran`.
2. Click **Actions**, then **Rilis** in the left list.
3. Click the grey **Run workflow** button. Leave "Use workflow from" as it is. Leave **Where to** on `latihan`. Leave the other boxes empty or as they are.
4. Click the green **Run workflow**.
5. Wait. The first release of each project takes up to an hour, because Google creates the database (you get Google's no-cost trial on the practice copy). Later releases take about 15 to 20 minutes.
6. A green tick means the practice copy is updated and passed its checks. The app is then at `https://indo-hpl-pos-latihan.web.app`.

---

## Part 3. A production release (only when I ask you to)

Production changes only outside store hours: **start before 06:00 or after 18:00 Jakarta time.** The robot refuses between 06:00 and 18:00, so that it is finished before the store opens at 07:00.

1. Steps 1 to 3 of Part 2, but choose **Where to: `latihan-lalu-produksi`** (practice, then production).
2. In the box **Production only: type the production project id**, type `kasir-toko-ih`.
3. Leave **Emergency** unticked. Tick it only if I ask you to, for an urgent fix during store hours.
4. Click the green **Run workflow**. The practice copy is done first; production starts only if practice passed.

Your click is the approval: production accepts only a run that **you** started with Run workflow, from the default branch, with the project ID typed. **Never press Re-run**: Google refuses a re-run on production. If something failed, press **Run workflow** again.

---

## Part 4. (Optional) Run the tests on every change

The workflow **Uji** runs all the tests on GitHub's machines. It touches nothing on Google. It runs as the first part of every release, and you can run it by hand (Actions, Uji, Run workflow). It does **not** run by itself when I upload changes, because that uses GitHub's free monthly minutes. If you want it to, tell me and I will switch it on.

---

## Part 5. If something goes wrong

| You see | What to do |
|---|---|
| Red cross on **check the request** | Production was asked but the project ID was not typed, or the run was a Re-run. Press Run workflow again with the ID typed |
| Red cross on **Store hours** | It is between 06:00 and 18:00 Jakarta time. Start again after 18:00 (or before 06:00) |
| Red cross on **One-time setup in place** | A block of Part 1 is missing for that project. The run's summary lists which. Paste that block again in Cloud Shell |
| Red cross on **Sign in to Google** | Run **Cek kesehatan** (Actions, Cek kesehatan, Run workflow) and send me a screenshot of its tables |
| Red cross on **Database instance**, saying "run the release again later" | Google is still creating the database. Wait 30 minutes and press Run workflow again |
| Any other red cross | Send me a screenshot of the red step's text. Do not change anything in Google yourself |

The run's text never contains a password or key, so a screenshot of it is safe to send.
