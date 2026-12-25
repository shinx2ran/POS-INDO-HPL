# Release guide: putting the app on Google

Written Mon 7 Dec 2026 for the owner. The technical description is in the spec, `docs/spec/phase1-spec.md` section 1.5 ("The pipeline as built"). Updated Thu 24 Dec 2026: Parts 1, 5, 6 and the new Part 8.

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

**Block 3b. The release robot may use the project's Google services.** (Added 8 Dec, when the practice project's first release stopped at "Database instance" with `permission_denied ... roles/serviceusage.serviceUsageConsumer`. Read again on 25 Dec: job 2 had already given the robot this role the day before, so this block was not the cure. The next run, 16 minutes later, got past that step and built the tables with no change to the roles; the most likely cause is a short delay on Google's side right after a new database service is made. Where job 2 was done, the block changes nothing; pasting it is harmless.)

```bash
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${DEPLOY}" \
  --role=roles/serviceusage.serviceUsageConsumer --condition=None --format=none && echo "github-deploy may use the project's services"
```

*You should see:* `github-deploy may use the project's services`.

**Block 4. The function secrets: the PIN secret, the count-link secret and (block 4b) the assistant's key.** [rev 3.10] For each of the first two, Google makes a random secret, keeps it in Jakarta, and lets only `pos-fungsi` read it. Nobody sees them; they are not printed. Running the block again keeps a secret that already exists.

```bash
for SECRET in PEPPER_PIN PEPPER_TAUTAN; do
  if gcloud secrets describe "$SECRET" --project="$PROJECT_ID" >/dev/null 2>&1; then
    echo "$SECRET already exists: kept as it is"
  else
    openssl rand -hex 32 | tr -d '\n' | gcloud secrets create "$SECRET" --project="$PROJECT_ID" \
      --replication-policy=user-managed --locations=asia-southeast2 --data-file=- && echo "$SECRET created"
  fi
  gcloud secrets add-iam-policy-binding "$SECRET" --project="$PROJECT_ID" --member="serviceAccount:${FUNGSI}" \
    --role=roles/secretmanager.secretAccessor --condition=None --format=none && echo "pos-fungsi may read $SECRET"
done
```

*You should see:* for each of `PEPPER_PIN` and `PEPPER_TAUTAN`, `created` (or `already exists`), then `pos-fungsi may read` it.
If you ran Block 4 before (with `PEPPER_PIN` only), run it once more: it adds `PEPPER_TAUTAN` and keeps `PEPPER_PIN`.
**Never delete or replace PEPPER_PIN** once people have set their PINs: every PIN would stop working and everyone would have to set a new one. Replacing `PEPPER_TAUTAN` only kills the count links made before (each lives one day at most).

**Block 4b. The count assistant's key.** [rev 3.13 review] The count assistant (decisions 277 and 278) reads its key from a third secret, `ANTHROPIC_API_KEY`. The function names it, so **the release stops for every function if this secret does not exist**, even when you do not want the assistant. Create it either with your Anthropic API key from the Claude Console (console.anthropic.com), or with the word `kosong` to leave the assistant off (the count page then simply says "belum terbaca" for lines it cannot read itself; no call is made). You can change it later by adding a new version. Run it in Cloud Shell: it asks you to paste the key, or type `kosong`, and shows nothing while you type.

```bash
SECRET=ANTHROPIC_API_KEY
if gcloud secrets describe "$SECRET" --project="$PROJECT_ID" >/dev/null 2>&1; then
  echo "$SECRET already exists: kept as it is"
else
  read -r -s -p "Paste your Anthropic API key, or type kosong, then press Enter: " VALUE; echo
  if [ -z "${VALUE//[[:space:]]/}" ]; then
    echo "Nothing was typed: $SECRET was NOT created. Paste this block again."
  else
    printf '%s' "$VALUE" | gcloud secrets create "$SECRET" --project="$PROJECT_ID" \
      --replication-policy=user-managed --locations=asia-southeast2 --data-file=- && echo "$SECRET created"
  fi
  unset VALUE
fi
```

It stops and asks; nothing shows while you type. This block is in two halves on purpose, so that nothing pasted after the question can be taken for your answer. When the first half has answered, paste the second:

```bash
if gcloud secrets describe "$SECRET" --project="$PROJECT_ID" >/dev/null 2>&1; then
  gcloud secrets add-iam-policy-binding "$SECRET" --project="$PROJECT_ID" --member="serviceAccount:${FUNGSI}" \
    --role=roles/secretmanager.secretAccessor --condition=None --format=none && echo "pos-fungsi may read $SECRET"
fi
```

*You should see:* after the first half `ANTHROPIC_API_KEY created` (or `already exists`; or `Nothing was typed`, in which case nothing was created and you paste the first half again), after the second half `pos-fungsi may read ANTHROPIC_API_KEY`. If the first half did not stop to ask, tell me before you go on. Do not send me the key; I never need it. To switch the assistant on or off later, add a new version (`printf '%s' kosong | gcloud secrets versions add ANTHROPIC_API_KEY --data-file=- --project="$PROJECT_ID"`, or the real key instead of `kosong`); it takes effect at the next release (deploy), because the deploy pins the secret's latest version at that moment.

**Block 5. The private bucket for the opening files.** (Added 24 Dec.) The opening load (Part 6) reads your files from a private Google folder, a bucket, and writes its reports there. This block makes it, lets the release robot use it, and sets Google to delete its files after 30 days. Paste it **once in EACH of the two projects**. To switch project, do step 3 with the other project ID, then step 4, then this block. If you closed Cloud Shell since you did Part 1, do steps 3 and 4 first.

```bash
B="gs://${PROJECT_ID}-saldo-awal"
gcloud storage buckets describe "$B" >/dev/null 2>&1 || gcloud storage buckets create "$B" --project="$PROJECT_ID" --location=asia-southeast2 --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets add-iam-policy-binding "$B" --member="serviceAccount:github-deploy@${PROJECT_ID}.iam.gserviceaccount.com" --role=roles/storage.objectAdmin
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":30}}]}' > lifecycle.json
gcloud storage buckets update "$B" --lifecycle-file=lifecycle.json
```

*You should see:* no line starting with `ERROR`, and in the console under **Cloud Storage** a bucket named after the project ID with `-saldo-awal` at the end. If there is an `ERROR`, send me a screenshot. The release does not check this bucket: if it is missing, the workflow **Muat saldo awal** ends red with `Refused or stopped: list: refused by Cloud Storage (HTTP 404)`.

5. Send me one line: `Release setup done: <PROJECT_ID>`. Then do Part 1 again for the other project.

What these blocks give, and why (for the record):

| Who | Role | Why |
|---|---|---|
| `pos-fungsi` (new) | `roles/cloudsql.client`, `roles/cloudsql.instanceUser` | The route C function logs in to the database with its Google identity, no password |
| `pos-fungsi` | `roles/firebasedataconnect.dataAdmin` | The PIN function calls the app's database service |
| `pos-fungsi` | `roles/secretmanager.secretAccessor` on `PEPPER_PIN`, `PEPPER_TAUTAN` and `ANTHROPIC_API_KEY` only | The PIN function reads the PIN secret, the count-link functions the count-link secret, the count assistant its key; nobody else can |
| build account `<number>-compute@developer.gserviceaccount.com` | `roles/cloudbuild.builds.builder` | Google builds the functions with it; your organization's rules no longer give it this role automatically |
| `github-deploy` | `roles/secretmanager.viewer` | The deploy checks that the three secrets exist before it deploys; this role cannot read a secret's value |
| `github-deploy` | `roles/serviceusage.serviceUsageConsumer` | Linking the new database to the app's database service is checked against the project's own service usage; the role lets the robot call services the project has switched on, nothing more |
| `github-deploy` | `roles/storage.objectAdmin` on the bucket `<project id>-saldo-awal` only | The opening load reads your files from it and writes its reports there |

The release checks blocks 1, 2, 3, 4 and 4b in its first step ("One-time setup in place") and stops with a list if anything is missing. It does not check the role of block 3b (job 2 gives it too; **Cek kesehatan** shows it in the row "Deploy account roles") or the bucket of block 5.

---

## Part 2. A practice release (any time)

1. Open **github.com/shinx2ran/POS-INDO-HPL**, signed in as `shinx2ran`.
2. Click **Actions**, then **Rilis** in the left list.
3. Click the grey **Run workflow** button. Leave "Use workflow from" as it is. Leave **Where to** on `latihan`. Leave the other boxes empty or as they are.
4. Click the green **Run workflow**.
5. Wait. The first release of each project takes about an hour (production's first one up to an hour and a half: it also switches on the backups), because Google creates the database (you get Google's no-cost trial on the practice copy). Later releases take about 15 to 20 minutes.
6. A green tick means the practice copy is updated and passed its checks. The app is then at `https://indo-hpl-pos-latihan.web.app`.
7. Once, after the first practice release (only when I ask you to; it needs no secret): in Cloud Shell, in the project folder, run
   `node tools/uji-coba/tautan.mjs https://asia-southeast2-indo-hpl-pos-latihan.cloudfunctions.net/tautanHitung`.
   It should end with `OK`. Then, within the same minute and from another network (for example a phone hotspot), run the same line with ` --satu` at the end; it should say `INCONCLUSIVE: ok on this call`. Do this pair three times, 15 minutes apart (the block lasts 15 minutes). It is settled only if all three pairs are ok. Send me all the outputs. (This checks how the count-link function sees the caller's address, 12.3 #17.)

**Seeing the new version on a device.** [rev 3.40] A release changes the server at once; each device then switches like this:

- Under **Keluar** in the side menu the app shows its build, for example `Versi 8ba5696 · 2026-12-11 23:15` (the release's code and its time in WIB). When I report a release I give you this line, so you can check which version a device runs.
- A page nobody has touched since it opened switches by itself. So reloading the tab, or closing and opening it, is always enough: the page loads, and a few seconds later it reloads once onto the new version.
- A page that is in use is never reloaded under your hands. It shows a blue bar **"Versi baru tersedia."**, at the latest 30 minutes after the release, or as soon as you come back to the tab. Tap **Muat ulang sekarang** when no nota is in progress.
- One time only, for a device that had the practice app open before the evening of 10 Dec 2026: close every tab of the app and open it again. That old build updated in a different way and cannot switch on a reload.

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
| Red cross on **check the request** in **Siapkan produksi**, **Muat saldo awal** or **Kosongkan produksi**, step **Check the inputs (no Google access)** | The message says which: `Not confirmed` (the project ID was not typed; for Kosongkan also the word KOSONGKAN; Muat saldo awal asks for the ID only for `produksi`); a Re-run or a run not started by your account (press **Run workflow** again, never Re-run); not started from the default branch (leave "Use workflow from" as it is) |
| Red cross in **Periksa siap jual**, step **Check this run may sign in** | It was a Re-run, not started by your account, or not from the default branch. Press **Run workflow** again |
| Red cross on **Store hours** | It is between 06:00 and 18:00 Jakarta time. Start again after 18:00 (or before 06:00) |
| Red cross on **One-time setup in place** | A block of Part 1 is missing for that project. The run's summary lists which. Paste that block again in Cloud Shell |
| Red cross on **Sign in to Google** | Run **Cek kesehatan** (Actions, Cek kesehatan, Run workflow) and send me a screenshot of its tables |
| Red cross on **Database instance**, saying "run the release again later" | Google is still creating the database. Wait 30 minutes and press Run workflow again |
| Red cross on **Database instance**, and the last lines are `Could not validate the Cloud SQL instance` and `exited with 1`, without `does not exist` (only on a project's first release, and only with the release tool from before spec rev 3.57) | Known from the practice project's first release: the database was already being created when the error came. Press Run workflow again; the tests and the practice part (about 20 minutes) are the wait. (The later release tool goes on by itself after this error, waits 10 minutes once the database is ready, and notes it in the summary) |
| Red cross on **Database instance**, with `and pos-instance does not exist` | Google did not start the database at all. Send me the red text before you run anything again |
| Red cross on **Database instance**, with `waiting will not change that` | Google could not make the database, or it is switched off. Send me the red text; do not run it again |
| Red cross on **Database tables**, with `is being created` | Google was still busy with the new database after three tries. Wait 15 minutes and press Run workflow again |
| Red cross on **Database tables**, with `isn't set up` and `interactive mode`, or with `Brownfield` | Do **not** run it again: a repeat ends the same way. Send me the red text; the cure is one command in Cloud Shell, which I will give you |
| Red cross on **Database tables**, with `Could not validate the Cloud SQL instance` or `Cannot setup Postgres SQL permissions`, and neither `interactive mode` nor `Brownfield` anywhere in the red text | The new database was not ready to be linked after three tries. Send me the red text. A repeat does no harm here: if you cannot reach me, wait 15 minutes and press Run workflow again |
| Red cross on **Deploy**, with `there is no Hosting site` | The project has no web address yet; nothing was deployed, and the database part is in and stays. In the Firebase console open the project, then **Hosting**, and click **Get started** to the end; when it asks for a site name, type the project's id exactly (for production `kasir-toko-ih`). Or paste in Cloud Shell: `firebase hosting:sites:create kasir-toko-ih --project kasir-toko-ih`. Then press Run workflow again |
| The **Deploy** step shows an error and then `the deploy failed; setting the image cleanup policy and trying once more` | Expected on a project's first release. Only the result of the second try counts |
| Red cross on **Database instance** in the production part, with "STOPPED, the database safety settings are not confirmed" in the summary | A backup or protection setting could not be switched on, so the release stopped before the tables and the app. Send me the red text (Part 7) |
| Any other red cross | Send me a screenshot of the red step's text. Do not change anything in Google yourself |

The run's text never contains a password or key, so a screenshot of it is safe to send.

---

## Part 6. Loading the opening balances (stock, customers' debts, the cash float)

Written Mon 7 Dec 2026, rewritten Thu 24 Dec. This is how the starting figures get into the app on Fri 1 Jan, for the CV and the second store together (updated 8 Dec: the second store starts selling on the same first day, Sun 3 Jan, not on 1 Feb; each store has its own count, its own files and its own float). The technical rules are in the spec, section 4.5 "Opening load" and section 11.2. **You run this yourself:** you put your files in a private folder in Google (the **bucket**), then start the workflow **Muat saldo awal** on GitHub. The workflow appears under **Actions** only after the work branch has been merged into the default branch (`main`).

The repository and its logs are public, so your files are **never put on GitHub**. The log on GitHub shows only fixed sentences and counts. The full report, with item names, costs and debts, goes back into the bucket.

Before the real day, do one look-only run on the practice copy (`latihan`) with your files, to see that the bucket works. Part 1, block 5 makes the bucket. The run may end red with `MASALAH` if the practice copy does not have your items: a `Report:` line in the log means the bucket works.

### 6.1 What you prepare

- **Stock:** the count as an Excel file named `hitung.xlsx`. One sheet per shelf or area; every sheet name starts with `Hitung`; row 1 has the headings `Kode barang` and `Qty` (quantity in the smallest unit, for example batang or kaleng), and may have a third heading `Jam`: the time written on the paper sheet when that row was counted, in 24-hour form and always with a colon: `10:15`, `13:45`, `00:45` (a time typed with a dot, such as `0.45` for 00:45, is read as another time). Counting the same item on two sheets is fine: the app adds them up. An item counted 0 is simply not loaded. A count over more than one day also needs the date of each row under the heading `Tanggal` (on every row of a sheet, or leave the column out: a sheet without it was counted on the day you type in `tanggal_hitung`). If anything was sold in Toqoo on the count day while you were counting, fill in `Jam` on every row with stock and add the two Toqoo exports below; then the tool takes out every sale typed after that row was counted. Without the Toqoo files, `Jam` may stay empty.
- **Stock counted with links instead** (an opening count on phones, approved by you): the count's id instead of the Excel file. You find it in the address bar when you open that count in the app (the part after `/opname/`). If anything was sold in Toqoo on the count day after counting began, also the two Toqoo exports.
- **The two Toqoo exports** (both or neither): **Laporan Penjualan** as `laporan-penjualan.xlsx`, covering every count day (if counting ran over two or more days, every one of those days) and the days after, up to the last day the shop sold in Toqoo; and **Laporan Stok Aktual** as `laporan-stok-aktual.xlsx` (it only tells the tool each product's unit).
- **The cost of each item:** column G, **Harga modal**, of the sheet *Satuan & Harga* in your item file, named `templat-barang.xlsx`, on one row per item. Write it in rupiah, for example `300000` or `Rp 300.000`. An item that is counted but has no Harga modal stops the load: fill it in, or type `0` if it really cost nothing.
- **Customers' old debts:** the sheet *Piutang awal* of your customer file, named `templat-pelanggan.xlsx`. The list is optional; an empty sheet loads nothing.
- **The cash float** (the money in the drawer at the start): no file and nothing to type in the workflow. The workflow takes each store's **Modal awal laci** from **Pengaturan toko** in the app (up to Rp 100.000.000). Set it for both stores before you load it.
- **Items and customers are already in the app** (imported with **Impor dari templat** on the **Barang** and **Pelanggan** pages). The load stops on a code the database does not know.

### 6.2 Before you upload

1. Export each Toqoo report as **one** file with **one** sheet for the whole period. Never paste exports together, and do not sort or edit them. Keep the **ID/Kode SKU** column.
2. Name every count sheet starting with `Hitung`. Dates go under the heading `Tanggal`.
3. One column each for codes, quantities and times on a sheet. Put a second table below the first, or on its own `Hitung` sheet.
4. No hidden sheet with a count on it: unhide it and rename it to `Hitung...`, or delete it. Rows hidden by a filter are read like any other row.
5. Write afternoon times as `13:45`, not `1:45`. A time before 06:00 without a `Tanggal` stops the load; if it was counted after midnight, fill in `Tanggal` on every row of that sheet.
6. No row twice with the same item, quantity and time: delete a copied sheet, or write an item found in two places as one row with the sum (or give the second row its own time).
7. Count the two items of a twin pair close together in time.
8. `Qty` is always in the item's smallest unit: 3 dus of 15 is written `45`, never `3`. The heading is just `Qty`. A column `Satuan` (or `Unit`) may be left out; if it is there, it holds the item's smallest unit. Another unit, there or in brackets behind `Qty`, stops the load.
9. Make the two Toqoo exports only **after** the last sale and the last count: a sale made after the export is in no list.
10. From the moment counting starts until the load is done: import no items and change no unit (**Satuan dasar**, **Isi**) in the app.
11. Count when the shop is closed, or when the area is not being sold from.

### 6.3 Put the files in the bucket

The bucket is `indo-hpl-pos-latihan-saldo-awal` for practice and `kasir-toko-ih-saldo-awal` for production. Open **console.cloud.google.com**, pick the project, open **Cloud Storage**, open the bucket, make the folders and upload the files. (I have not been able to check the exact button names Google uses there; if a step is unclear, send me a screenshot.)

| Folder | Files that may lie in it |
|---|---|
| `masuk/TOKO2/` | `hitung.xlsx`, `templat-barang.xlsx`, `laporan-penjualan.xlsx`, `laporan-stok-aktual.xlsx`, `lanjut-tanpa-stok.txt` |
| `masuk/CV/` | `templat-pelanggan.xlsx`, `lanjut-tanpa-piutang.txt`, `muat-juga.txt` (and the stock files, only if the CV has goods of its own) |

- The names must be written exactly like this. **Any other file** directly in a folder stops the run, for example `hitung (1).xlsx`, `Copy of hitung.xlsx` or `Laporan Penjualan.xlsx`. The log gives the number of such files, the report their names.
- Move old files into a folder of their own, `masuk/TOKO2/lama/` (or `masuk/CV/lama/`). It is not read.
- `lanjut-tanpa-stok.txt` and `lanjut-tanpa-piutang.txt` list rows you leave out on purpose: every line `<sheet>!<row>`, for example `Hitung!12`. `muat-juga.txt` lists, the same way, debts you confirm as separate ones. Upload each of these **after** the Excel file it belongs to.
- Google **deletes files in the bucket after 30 days**, reports included. Download any report you want to keep.

### 6.4 Run it: look first, then load

1. Open **github.com/shinx2ran/POS-INDO-HPL**, click **Actions**, then **Muat saldo awal** in the left list.
2. Click **Run workflow**. Leave "Use workflow from" as it is.
3. Fill in the boxes (table below). Leave **Load for real** off.
4. Click the green **Run workflow** and open the run.
5. Read the lines in the run's summary, **Muat saldo awal**, then open the report (below).
6. When the figures are right, press **Run workflow** again (never **Re-run**) and **fill in every box again** as for the look: the form goes back to `latihan`, `stok` and `CV`. Then tick **Load for real; leave off to look first**. Without that tick nothing is written to the database.

| Box (input name) | The text on the screen | What to put |
|---|---|---|
| `lingkungan` | Which copy: latihan (practice) or produksi (the real one) | `latihan` or `produksi` |
| `jenis` | What to load: stok (count), stok-nol (CV opens with no stock), piutang_awal (old debts), modal_awal (cash float) | what you load now |
| `toko` | Store | `CV` or `TOKO2` |
| `muat` | Load for real; leave off to look first | off, then on |
| `tanggal_hitung` | stok only: the count day, YYYY-MM-DD (needed with laporan-penjualan.xlsx and laporan-stok-aktual.xlsx; without them sales after the count are NOT taken out) | for example `2026-12-31`, only when both Toqoo files are there and the count is the Excel file; else empty |
| `opname` | stok only: the id of an approved opening count made with links (then hitung.xlsx is not used and lanjut-tanpa-stok.txt must not be there) | only for a count with links |
| `nomor_batch` | Batch number (leave empty: the next free one) | empty (rehearsal in production: see below) |
| `stok_tambahan` | stok only: the store already has an opening stock load and this one comes ON TOP of it | only for a late sheet |
| `tambah_barang_sama` | stok only, with the box above: the late sheet holds items that were loaded before, found in a second place: add this quantity to them | only when more of an item was really found |
| `konfirmasi_proyek` | Only for produksi: type the production project id to confirm | `kasir-toko-ih` for produksi |

**Where the report is.** The log has a line `Report: keluar/<TOKO>/<time>-<jenis>-<coba or muat>.txt in the bucket <bucket>`. Open the bucket, folder `keluar`, then the store's folder, and open that file. `coba` is a look, `muat` is a real load. If there is no `Report:` line, no report was written. The report starts with the files used.

### 6.5 The order on Fri 1 Jan

Look first, then load, for each line. The CV's and the second store's loads are separate runs.

| # | `jenis` | `toko` | Notes |
|---|---|---|---|
| 1 | `stok` | `TOKO2` | the second store's old stock, with `tanggal_hitung` and the two Toqoo reports |
| 2 | `stok-nol` | `CV` | no file: tells the app "the CV starts with nothing" (only the CV; see below) |
| 3 | `piutang_awal` | `CV` | the CV's old debts (the second store has none) |
| 4 | `modal_awal` | `CV` | the amount is the CV's **Modal awal laci** |
| 5 | `modal_awal` | `TOKO2` | the amount is the second store's **Modal awal laci** |

A float load also opens the first day's drawer session: close the drawer of 1 January in **Kas harian** the same day. In `produksi`, `modal_awal` is refused before 1 January 2027, even as a look, unless the batch number starts with `GLADI` (for the rehearsal type for example `GLADI-1` in `nomor_batch`).

Then run **Periksa siap jual** (Part 8).

### 6.6 The lines of the log worth reading

A number above 0 means: open the report. On the look-only run, every such line must be 0 or explained before you tick **Load for real**.

| Line in the log | What to do |
|---|---|
| `Visible sheets of hitung.xlsx that were NOT read: N` | Open the report and rename the sheet |
| `Hidden sheets of hitung.xlsx that were NOT read: N` | These are the other hidden sheets that hold something; their names are in the report |
| `Count rows that are in the file twice (same item, quantity and time): N` | Delete the copy, or merge the rows (6.2, point 6) |
| `Count rows whose time is a bare number below 1 (0.45 = 10:48 as read; 00:45 if it was typed with a dot): N` | The report lists the rows. A time you typed with a colon and that reads right (12:00, 10:48) is fine; a time typed with a dot: retype it with a colon and fill in `Tanggal` if it was after midnight |
| `Count rows with a time before 06:00: N` | Right only if those rows were really counted at night; `1:45` written for 13:45 must be retyped |
| `Items of this file that already have opening stock: N` | Your late sheet holds items loaded before; the report gives both quantities |
| `Reminder: a late sheet is being loaded; items the first load sold out are not checked: see the report` | Take out of the late sheet also the items the **first** report lists as "Habis terjual" |
| `Rows left out on request (...): N` | Check it is the number you meant |
| `Sales rows taken out of the count: N` | Compare with what you expect |
| `Sales rows NOT taken out: N` | Correct those items by hand, from the report |
| `Sales rows of a twin item typed before its old stock was counted (not taken out): N` | Compare the count times of the two twins |
| `Sales export ends before the last count time (1 = yes, 0 = no): N` | `1`: export again after the shop has closed, unless nothing at all was sold after the export was made |
| `Rows not loaded in any store: N` | 2026 debts written under *Toko kedua*: see "Reading the report" |
| `Toqoo reports (...): none read; sales after the count are NOT taken out` | Right only if nothing was sold after counting |

### 6.7 What the result means

A red run shows the exit code at the end of the red step.

| Exit code | What the log says | What to do |
|---|---|---|
| 0 | `Result: OK` | Done (on a look: now load) |
| 1 | `Refused...`, or `Result: MASALAH or refused` | Nothing was loaded. Read the line or the report, correct the files or the boxes, run again |
| 2 | `The report could NOT be uploaded`, or `It is NOT KNOWN whether the report was uploaded` | First look for the report file it names. The lines above say whether the load was done |
| 3 | `NOTHING was loaded: no row to load and no batch was written.` | A real run with nothing to load. Read the report |
| 4, or any other number on a real load without a `Result:` line | `Result: NOT KNOWN`, or `It is NOT KNOWN whether the load was done` | **Do not load again, do not change the files, do not empty anything.** Run **Periksa siap jual** and report to me |
| 5 | `The load itself was done: do not run it again.` | The load was done. Never run it again |
| (cancelled or out of time) | The last step says what is known | If it says `it is NOT KNOWN whether the load was done`, treat it like exit code 4 |

If the log says `Refused or stopped: list: refused by Cloud Storage (HTTP 404)`, the bucket does not exist: do Part 1, block 5. `HTTP 403` means the release robot may not use it: paste block 5 again.

### Old stock and the twin items (added Fri 11 Dec 2026; owner decisions of 11 Dec, spec decisions 303 to 306)

The goods on the shelves on 31 Dec were bought personally, without a faktur pajak. They are the second store's stock and are sold first, through the second store. The CV sells an item only once that item's old stock is gone.

- **The item file has two rows for such an item.** The CV's row keeps the code (for example `HPL-001`). The old-stock row has the same code with `-P` (`HPL-001-P`), store *Toko kedua*, and in column O, **Kembaran**, the CV's code. Items only the second store sells have one row, as before.
- **The count of 30 and 31 Dec is one count, for the second store.** Count each shelf once. Write every row with the `-P` code (or with the second store's own code for its own lines). Do not split a shelf between the stores.
- **The CV gets no stock load.** Its stock starts at zero and comes in through purchases with a faktur pajak, entered in the app under the CV's code. Never enter a purchase under a `-P` code: old stock only goes down. [Added 13 Dec 2026, spec decision 326] The CV still needs one **empty** opening load, which tells the app "the CV starts with nothing". Without it the app refuses every CV purchase ("stok awal belum dimuat"). It is one run of the workflow with `jenis` `stok-nol` and `toko` `CV`, with no file. If the CV has goods of its own (the exception below), load their count instead of this.
- **Exception:** goods the CV itself bought with a faktur pajak and still has on 31 Dec. Tell me before the count; they are counted on their own sheet under the CV's code and loaded for the CV, and they must be told apart on the shelf. The CV's report then also lists the sales of twin items from the 14 days before its count: check which shelf they came from.
- **Harga modal goes on the `-P` row** (and on the second store's own rows): column G of *Satuan & Harga*, what you paid. The CV's rows need none.
- **Negative stock.** In **Pengaturan toko**, **Stok minus** of the second store must be **Blokir** (the production setup of Part 8 already sets it; check it). Then the old stock cannot be sold below zero, and the till moves to the CV's stock by itself when the old stock runs out. The CV's **Stok minus** must be **Peringatan** while the CV opens without stock.
- **Later counts.** Old and new sheets of one item lie on the same shelf and look the same. The app treats the old ones as sold first. The rule is agreed (owner, 11 Dec; spec decision 308): the shelf is counted once, and while old stock is left the difference is the old stock's. It is built after the first selling day; until then, do routine counts of twin items only after their old stock shows zero.

### Reading the report

The report is written in Indonesian. When it says `MASALAH`, nothing is loaded. It gives every problem with its Excel row, such as `Hitung!12` or `Piutang awal!7`.

- *Stock:* the number of items, the total quantity and the total value (quantity times cost per smallest unit). The cost per unit is Harga modal divided by the unit's contents, rounded half up: a dus of 15 at Rp 300.000 is Rp 20.000 per batang. Compare the totals with your count sheets before the first nota. With the two Toqoo reports (Excel count), it also gives the earliest and latest count time of each day: compare them with when counting really started and ended.
- *Stock with the count day's Toqoo sales (paper count or a count with links):* one line per item: counted, minus sold after it was counted, equals loaded, with the Toqoo rows taken out (for example `Penjualan!57`). Below that, every sales row **not** taken out, with its row and the reason: a return nota, a row typed into Toqoo on a later day than its sale (unless both days are after the item's count day), a product name that matches no item or two items, an item not in this count, a unit the tool cannot tell (for example "pcs" for an item sold by meter and by roll, or a unit that holds a different number on the two twins), a sale made between two times the same item was counted (on two shelves, or on two days), because the export cannot say which shelf it came from ("antara dua jam hitung"), a sale typed in the same minute as the `Jam` on the sheet (with links: the same second as the count), because then nobody can tell whether it left before or after the count ("sama menit/detik dengan jam hitung"), or rows that are in the export twice (check them against the nota in Toqoo). Check those items against the count by hand. Three or more notas with doubled lines stop the load: export again as one file. A nota that was edited in Toqoo between two exports pasted together is not recognised, and neither is a copy whose amounts came out as other numbers in the paste (10.000 turned into 10), so always give one single export. A sale above the heading row stops the load: export again. A sale typed after an item was counted is taken out even when it falls on the next day of a count that took two days. If the report says `Tidak ada baris penjualan untuk <date>: apakah ekspor mencakup hari itu?`, the Laporan Penjualan has no row on that count day: if the store sold anything that day, export Laporan Penjualan again covering every count day and run again (this is a warning; the tool does not stop). If the sales would take an item below 0, nothing is loaded: check that item's count or its sales rows. A paper row with stock and no `Jam` (or a `Jam` the tool cannot read) also stops the load, with its row number; the tool never guesses a time. Only an approved opening count of the same store is accepted, and a count loads once: running it again is refused, even with `stok_tambahan`. The loaded batch carries the note "Opname" and the count's id. Without the two Toqoo files nothing is taken out, and the report says so.
- *Debts:* the total is compared with the line **Total Sisa CV (Rp)** (or **Total Sisa Toko kedua**) in your customer file. Rows marked "Belum dicek dengan pelanggan" are loaded, and listed so you can confirm them with the customers. A 2026 debt written under *Toko kedua* is loaded in neither store and is listed. The second store has no unpaid tempo notas from 2026 (owner, 9 Dec 2026), so no opening debts are loaded for it: its opening load is stock and float only. A customer who already has debts loaded stops the run until you confirm each new row as a separate debt, in `muat-juga.txt`.
- *Problems:* fix the Excel file, upload it again and run again. A row you want to leave out on purpose goes into `lanjut-tanpa-stok.txt` or `lanjut-tanpa-piutang.txt` (one `<sheet>!<row>` per line); it is then not loaded.
- *Loading twice:* a file loads once: running the same count again is refused ("sudah dimuat"), so a double click cannot double the stock. Two loads started at the same moment cannot both go in either: the second stops ("DIHENTIKAN") and asks to be run again. If the store already has opening stock, the stock load stops and names the batches already there and the item codes concerned.
- *A late sheet* (a second shelf, a late count): put only the rows that are **not loaded yet** in a new `hitung.xlsx` (move the old one to `lama/`) and tick `stok_tambahan`. Tick `tambah_barang_sama` too only when more of an item was really found in a second place. With the Toqoo reports it stops for an item already loaded that has sales to take out: count that late sheet again with the shop closed, move both Toqoo files to `lama/`, leave `tanggal_hitung` empty and run again with `stok_tambahan` and `tambah_barang_sama` ticked.

### Emptying production before the first real nota (rehearsal clean-up, Wed 30 Dec)

1. GitHub: **Actions**, **Kosongkan produksi**, **Run workflow**.
2. Fill in the two boxes and leave the third off.
3. Click the green **Run workflow**. It first shows what would be removed in the run summary (step "1. What would be removed (--coba: nothing is removed)"), then does the real run.

| Box (input name) | The text on the screen | What to put |
|---|---|---|
| `konfirmasi_proyek` | Type the production project id to confirm | `kasir-toko-ih` |
| `konfirmasi_kata` | Type the word KOSONGKAN to confirm (all shop data in production is removed; staff and store settings are kept; tax settings, mulai jual and the rehearsal nota header are reset) | `KOSONGKAN` |
| `tanpa_pulih` | Leave this off. Only when a normal run was refused and the agent says so: staff and store settings are then removed too | off |

- **Removed:** all shop data (sales, purchases, cash, stock, items, prices, customers, suppliers), which is the 49 data tables.
- **Kept:** the staff (names, roles, stores, who is switched off), their PINs and sign-in accounts, and the store settings (Pengaturan toko: name, address, bank account, limits, printing). If they cannot be put back, nothing is removed at all.
- **Reset:** the rehearsal nota header (it becomes `NAMA TOKO BELUM DIISI` until you type the real one), the tax settings (non-PKP from 1 Jan 2027; you add the PKP date in the app) and mulai jual (1 Jan 2027).
- With `tanpa_pulih` the staff and store settings are removed too. Set production up again as the `tanpa_pulih` row in Part 8.2 says.

**Afterwards:** check **Nama di nota** in **Pengaturan toko**, **Pesan di nota** and **Merek di nota** in **Pengaturan nota**, and the CV's **Stok minus**. Import items and customers again. On every till, phone and PC used before, open **Kasir** and press **Muat ulang katalog** once the items are loaded.

It is possible only while no nota dated 1 Jan 2027 or later exists. Only the owner's GitHub account, on the first attempt of a run from the default branch, can start it; it never runs from a terminal. **Export the approved opening count (`HasilHitungAwal`) first: it is removed too.** (The app has no button for this: tell me before you run it.) After the first nota of 2027 this tool refuses, and the tool and the workflow file are deleted from the repository after Sun 3 Jan.

### The builder can run the same loads by hand

You do not need this. It needs access to the database. Every line without `--muat` is a look; add `--muat` to load. Practice copy: `--lingkungan latihan`.

```
node tools/muat-saldo-awal.mjs stok --toko TOKO2 --hitung hitung-31-des.xlsx --barang templat-barang.xlsx --tanggal-hitung 2026-12-31 --penjualan laporan-penjualan.xlsx --stok-toqoo laporan-stok-aktual.xlsx --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs stok --toko TOKO2 --dari-opname <count id> --barang templat-barang.xlsx --penjualan laporan-penjualan.xlsx --stok-toqoo laporan-stok-aktual.xlsx --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs stok --toko CV --stok-nol --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs piutang_awal --toko CV --pelanggan templat-pelanggan.xlsx --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs modal_awal --toko CV --jumlah 500000 --cloud --lingkungan produksi
```

Leave out `--tanggal-hitung`, `--penjualan` and `--stok-toqoo` when nothing was sold after counting. Without `--jumlah` the float is the store's **Modal awal laci**. The emptying check alone, which removes nothing: `node tools/kosongkan-produksi.mjs --cloud --lingkungan produksi --coba`.

---

## Part 7. Backups

**What a release does.** Every production release first looks at the database's safety settings, in the step "Database instance". It switches on only what is missing, reads the settings back, and **stops before it touches the tables or the app if one is still off**. When everything is already on, it changes nothing, so a normal release does not restart the database. (Switching on the rewind for the first time does restart it, for a short moment.) The run's summary says which of the two happened.

| Setting | Value |
|---|---|
| Daily backup | Starts at 01:00 WIB, 7 kept, stored in Jakarta |
| Rewind to any minute (point-in-time recovery) | The last 7 days |
| Deletion protection | On: the database cannot be deleted by accident |
| If the database is deleted anyway | Its backups are kept, and a final backup is kept for 30 days |
| Disk | Grows by itself, up to 50 GB |
| Google's maintenance | Sunday, about 03:00 WIB |

The backups and the deletion protection are switched on first. If Google then refuses the rewind (not confirmed for the smallest database size), the backups are on all the same, the release stops, and the summary says so: send it to me. The disk limit only limits the bill; if it cannot be set, the release goes on and says so.

If you choose something stronger in the Google console (more backups kept, more days, a larger disk limit), the release leaves it. If you switch one off, the next release switches it on again. The first release that switches backups on also ends any free trial on the production database: normal billing starts then.

**The practice copy has no backups, on purpose.** Switching them on would end its free trial, and it holds no real data.

**Reading the health check** (Actions, Cek kesehatan, choose `produksi`). The four rows that start with **Database** and the row **Newest good database backup** must say PASS (the last one may say "none yet" on the first day). The last one matters most: the setting can be on while the nightly backup fails, and it says FAIL when the newest good backup is more than 2 days old. **Restore-drill copy left behind** appears only when a copy still has to be deleted. Look at this check every Monday. FAIL means that setting is off: run a production release, and tell me. "no pos-instance yet" (NOTE) is normal before the first production release. In `latihan` the row says "off on purpose", which is correct. The row **Users cannot create their own account** must say PASS too; if it does not, send me a screenshot.

**The restore drill.** It copies the newest backup into a new, separate database and measures how long that takes. It never touches the live database. It needs at least one finished backup, so do it the morning after the first production release. **Do not start selling with the app before it has worked once.**

1. GitHub: Actions, **Uji pulih cadangan**, Run workflow. Leave the branch as it is, choose **pulihkan**, type the production project id, press Run workflow. (**lihat** only shows which backup it would use and whether an old copy is still there; it also ends with a red cross when the newest backup is more than 2 days old.) A new copy is refused while an old one exists.
2. Wait for the green tick and open the run. The summary says `RESTORED into uji-pulih-... in ... minutes`: how long a real rescue would take. Write down the date and the minutes. It must also say `periksa_aturan('produksi') on the restored copy: ok`: the app's rules are all present in the copy.
3. Copy the name `uji-pulih-...` from the summary. Run the workflow again with **hapus**, the project id and that name. Until then the copy costs money, and it holds all your data. This workflow cannot delete `pos-instance`: it accepts only names that start with `uji-pulih-`.

Repeat the drill every three months, and after a big change to the database.

A red cross: send me a screenshot of the run's summary. If the drill made a copy, delete it with step 3 all the same.

**In a real emergency** do not use this workflow. Sell on paper (docs/darurat/kartu-kasir.md) and call for help: which moment to go back to must be decided first. Afterwards follow docs/darurat/setelah-pemulihan.md.

---

## Part 8. Setting up production and checking it

Added Thu 24 Dec 2026.

**Before you start.** The work branch must be merged into the repository's default branch (the one GitHub shows when you open the repository; here it is named `claude/new-session-8qr4vb`, there is no `main`): until then **Siapkan produksi**, **Muat saldo awal**, **Periksa siap jual**, **Akun pertama (latihan)** and **Kosongkan produksi** do not appear in GitHub's **Actions** list. Release first (Part 3): the release updates the database first and the app after, so there is nothing for you to order by hand.

### 8.1 Add a sign-in account (Firebase console)

1. Open **console.firebase.google.com**, signed in with your owner account, and open the production project (`kasir-toko-ih`).
2. Open **Security**, then **Authentication** (click **Get started** if it shows).
3. Open **Users** and click **Add user**.
4. Type the person's e-mail and a password, and save. Never send the password to me or anyone else on a chat; the person types it at the till.

To shut a person out for good: the three dots next to their account, **Disable account**.

### 8.2 The workflow Siapkan produksi

1. On GitHub: **Actions**, **Siapkan produksi**, **Run workflow**. Leave "Use workflow from" as it is.
2. Fill in the boxes (table below).
3. Click the green **Run workflow**. Open the run and read its summary, **Siapkan produksi**.

| Box (input name) | The text on the screen | What to put |
|---|---|---|
| `langkah` | What to do: pasang-gladi (set up for the rehearsal), pasang-asli (set up for real selling), tambah-anggota (add one person) | see below |
| `nama` | Name shown in the app, not an e-mail. With pasang: the owner's (empty = Pemilik). With tambah-anggota: the new person's | a name |
| `peran` | Only with tambah-anggota: the person's role | `kasir`, `kasir_senior`, `admin`, `konsultan` or `pemilik` |
| `toko` | Only with tambah-anggota: the person's store | `keduanya`, `CV` or `TOKO2` |
| `konfirmasi_proyek` | Type the production project id to confirm | `kasir-toko-ih` |

**pasang-gladi** (first setup for the dress rehearsal) and **pasang-asli** (first setup for real selling from 1 Jan 2027):

1. For the first setup, add **only your own** account in the console (8.1). With more than one, the run is refused and nothing changes.
2. Run with `pasang-gladi` or `pasang-asli`.
3. A green tick means you and the stores CV and TOKO2 are set up and you can sign in. Rehearsal: the nota header says that it is not a real nota, CV sells as PKP and TOKO2 as non-PKP. Real selling: both stores non-PKP, first selling day 1 Jan 2027; now type the real nota header in **Pengaturan toko**.
4. After a normal **Kosongkan produksi** you do **not** need `pasang-asli`: the emptying puts the staff and the stores back. With `tanpa_pulih` it does not (see the table below). A second setup run changes nothing in the database ("Production was already set up").

**tambah-anggota** (one person per run):

1. Add **one** new account in the console (8.1).
2. Run with `tambah-anggota`, the person's name, role and store.
3. Read the summary, also on a green tick. `One member was added` means the person is in; it also says how many new accounts still wait. If it says `So nobody was added in this run. To add the next person, run this again...`, the run only repaired the sign-in right of an earlier member: run `tambah-anggota` again with the new person's name, role and store.
4. For the next person: add (or enable) the next account and run again.

| You see | What to do |
|---|---|
| Two staff members have the same or nearly the same name | Give names that tell them apart. Names hold Latin letters only and are compared by letters and digits only |
| `More than one new sign-in account exists` | Disable all but one in the console, run again, then enable the next one |
| `No new sign-in account found` | This step adds **new** accounts only (added in the console and never a member before). Add it first (8.1) |
| `...sign-in account(s) without a member are not new: they were members before, or their right to sign in was taken away` | A right taken away on purpose is not given back by this step. These accounts belong to nobody in the app's staff list: delete that sign-in account in the console, add it again, run `tambah-anggota` again |
| `The one enabled sign-in account had its right to sign in taken away, so it is not made the owner` (first setup) | Nothing was changed. In the console enable your own account and disable this one, then run again. If it **is** your own account, tell me |
| `Stopped by an error outside the tool's own steps, most likely a lost connection to the database` | Run again with the same choices. If it stops the same way, tell me. One exception, practice copy only: if you had ticked `atur_ulang` and the log above already says `emptied`, run again **without** `atur_ulang` and tick `tambah_kasir`, or the other accounts are no cashiers any more |
| `A member with this name already exists...` (red) | A name a member already has adds nobody. It ends red when the role or store differs, or a new account is waiting. For the same person with another role or store, tell me. For another person, use another name. If it adds `...but cannot sign in to the app`, the person is still in the staff list but their sign-in account is disabled, gone or had its right taken away: **do not delete or add an account for them**, tell me |
| Green, `...nobody was added in this run: for the same person nothing more is needed` | Nothing to do for that person |
| `...store(s) have no owner who can sign in` | The setup run ends red. If it says `Enable it in the Firebase console`, enable the owner's account (three dots, **Enable account**) and run again; else tell me |
| You emptied production with `tanpa_pulih` | The stores and the staff are gone. In the console delete every staff account and keep only your own. Run `pasang-asli`, then type the store settings again in **Pengaturan toko**. Then, for one person at a time, add the account again (8.1) and run `tambah-anggota` |
| Practice copy only: you used **Start the practice copy again** (`atur_ulang` in **Akun pertama (latihan)**) | Every other account is now "Kasir n". For another name or role, delete the account and add it again |

### 8.3 The workflow Periksa siap jual (is it ready to sell?)

It only reads. It changes nothing.

1. On GitHub: **Actions**, **Periksa siap jual**, **Run workflow**.
2. In **Which database to check (read-only)** choose `latihan` or `produksi`.
3. Click the green **Run workflow**, open the run and read the summary **Periksa siap jual**.

A green tick only means the check ran. **The verdict is the last line of the summary:**

| Verdict | Meaning |
|---|---|
| `SIAP` | Ready for real selling |
| `SIAP UNTUK GLADI (rehearsal only: NOT ready for real selling)` | Rehearsal only |
| `SIAP UNTUK LATIHAN (practice only: NOT ready for real selling)` | Practice copy only |
| `BELUM SIAP (n rows)` | Something is missing or wrong |

- Every line starting with `[BELUM]` says what is wrong and what to do. Do it and run the check again.
- A line that says `Reminder` counts as OK, but read it. Two of them matter after the real opening load: `stock counts that are neither approved nor cancelled` (a test count is **cancelled** in **Stok opname**, never approved: approving it can change the stock) and `debt payments dated before the first selling day` (right only if a customer really paid: never record a test payment on a real opening debt).
- `[BELUM]` for the second store with `Opening stock batches with rows: N, but active items with opening stock: 0`: the second store blocks selling below zero, so nothing could be sold. If the items were switched off by mistake, switch them on in **Barang**; else tell me.
- The check cannot see whether each person can really sign in: let each cashier sign in once before the first selling day.
- Run it again after the test nota of 1 January is cancelled.

### 8.4 The two-cashier test (practice copy, only you)

This saves 13 small practice notas, several at the same instant, then checks the nota numbers, the stock and the drawer. The notas stay on the practice copy.

1. Sign in to the practice app as the owner, then open `https://indo-hpl-pos-latihan.web.app/uji-serentak` (there is no menu entry).
2. Open the drawer for today in **Kas harian** if the page asks for it.
3. Make sure nobody else is selling or recording cash on the practice copy.
4. In **Barang untuk uji**, choose an item (**Pilih barang**).
5. Press **Mulai uji** and wait while it shows **Uji berjalan…**.
6. Read **Hasil uji**. The large line **HASIL:** shows one of these.

| Result | Meaning |
|---|---|
| `LULUS` | Passed: no double nota, and numbers, stock and drawer money are right |
| `GAGAL` | Failed: send me a screenshot |
| `BELUM PASTI` | Not a pass, and not wrong data either: check the connection and run again |

7. Read the line **Kiriman ulang**.
   - `... kiriman ulang: simpan bersamaan gagal lalu berhasil saat dikirim ulang` with 1 or more: a save met another one in the database, was refused whole, and was saved correctly when the device sent it again. This is how the app is meant to work, and it shows that the saves really met.
   - `0 kiriman ulang: tidak ada percobaan simpan yang gagal`: the saves did not meet this time. The result is still valid for numbers, stock and cash, but press **Mulai uji** again (up to three runs) to see at least one run with a kiriman ulang.
8. Send me a screenshot of the whole result of every run.

The page cannot see whether the saves met inside the database; I check that separately, from the request times in the database.
