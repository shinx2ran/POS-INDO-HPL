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

**Block 3b. The release robot may use the project's Google services.** (Added 8 Dec: the first release stopped at "Database instance" with `permission_denied ... roles/serviceusage.serviceUsageConsumer`.)

```bash
gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${DEPLOY}" \
  --role=roles/serviceusage.serviceUsageConsumer --condition=None --format=none && echo "github-deploy may use the project's services"
```

*You should see:* `github-deploy may use the project's services`.

*You should see:* `github-deploy may list secrets`.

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
if gcloud secrets describe "$SECRET" --project="$PROJECT_ID" >/dev/null 2>&1; then
  gcloud secrets add-iam-policy-binding "$SECRET" --project="$PROJECT_ID" --member="serviceAccount:${FUNGSI}" \
    --role=roles/secretmanager.secretAccessor --condition=None --format=none && echo "pos-fungsi may read $SECRET"
fi
```

*You should see:* `ANTHROPIC_API_KEY created` (or `already exists`; or `Nothing was typed`, in which case nothing was created and you paste the block again), then `pos-fungsi may read ANTHROPIC_API_KEY`. Do not send me the key; I never need it. To switch the assistant on or off later, add a new version (`printf '%s' kosong | gcloud secrets versions add ANTHROPIC_API_KEY --data-file=- --project="$PROJECT_ID"`, or the real key instead of `kosong`); it takes effect at the next release (deploy), because the deploy pins the secret's latest version at that moment.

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

The release checks all of this in its first step ("prasyarat") and stops with a list if anything is missing.

---

## Part 2. A practice release (any time)

1. Open **github.com/shinx2ran/POS-INDO-HPL**, signed in as `shinx2ran`.
2. Click **Actions**, then **Rilis** in the left list.
3. Click the grey **Run workflow** button. Leave "Use workflow from" as it is. Leave **Where to** on `latihan`. Leave the other boxes empty or as they are.
4. Click the green **Run workflow**.
5. Wait. The first release of each project takes up to an hour, because Google creates the database (you get Google's no-cost trial on the practice copy). Later releases take about 15 to 20 minutes.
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
| Red cross on **Store hours** | It is between 06:00 and 18:00 Jakarta time. Start again after 18:00 (or before 06:00) |
| Red cross on **One-time setup in place** | A block of Part 1 is missing for that project. The run's summary lists which. Paste that block again in Cloud Shell |
| Red cross on **Sign in to Google** | Run **Cek kesehatan** (Actions, Cek kesehatan, Run workflow) and send me a screenshot of its tables |
| Red cross on **Database instance**, saying "run the release again later" | Google is still creating the database. Wait 30 minutes and press Run workflow again |
| Red cross on **Database instance** in the production part, with "STOPPED, the database safety settings are not confirmed" in the summary | A backup or protection setting could not be switched on, so the release stopped before the tables and the app. Send me the red text (Part 7) |
| Any other red cross | Send me a screenshot of the red step's text. Do not change anything in Google yourself |

The run's text never contains a password or key, so a screenshot of it is safe to send.

---

## Part 6. Loading the opening balances (stock, customers' debts, the cash float)

Written Mon 7 Dec 2026. This is how the starting figures get into the app on Fri 1 Jan, for the CV and the second store together (updated 8 Dec: the second store starts selling on the same first day, Sun 3 Jan, not on 1 Feb; each store has its own count, its own files and its own float). The technical rules are in the spec, section 4.5 "Opening load" and section 11.2. **I run these commands for you** (they need access to the database); this part tells you what you hand me and what you will see.

**What you hand me**

- **Stock:** the count of Thu 31 Dec as an Excel file. One sheet per shelf or area; the sheet's name starts with `Hitung`; row 1 has the headings `Kode barang` and `Qty` (quantity in the smallest unit, for example batang or kaleng), and may have a third heading `Jam`: the time written on the paper sheet when that row was counted, as `10:15` or `10.15`. Counting the same item on two sheets is fine: the app adds them up. An item counted 0 is simply not loaded. If anything was sold in Toqoo on the count day while you were counting, fill in `Jam` on every row with stock and hand me the same two Toqoo exports as below; then the tool takes out every sale typed after that row was counted. Without the Toqoo files, `Jam` may stay empty.
- **Stock counted with links instead** (an opening count on phones, approved by you): the count's number instead of the Excel file. If anything was sold in Toqoo on the count day after counting began, also two Toqoo exports: **Laporan Penjualan** covering every count day (if counting ran over two or more days, every one of those days) and **Laporan Stok Aktual** (the second only tells the tool each product's unit). The tool takes out every sale typed into Toqoo after that item was counted.
- **The cost of each item:** column G, **Harga modal**, of the sheet *Satuan & Harga* in your item file (`templat-barang.xlsx`), on one row per item. Write it in rupiah, for example `300000` or `Rp 300.000`. An item that is counted but has no Harga modal stops the load: fill it in, or type `0` if it really cost nothing.
- **Customers' old debts:** the sheet *Piutang awal* of your customer file (`templat-pelanggan.xlsx`). The list is optional; an empty sheet loads nothing.
- **The cash float** (the money in the drawer at the start): one amount, up to Rp 100.000.000.

**Old stock and the twin items (added Fri 11 Dec 2026; owner decisions of 11 Dec, spec decisions 303 to 306)**

The goods on the shelves on 31 Dec were bought personally, without a faktur pajak. They are the second store's stock and are sold first, through the second store. The CV sells an item only once that item's old stock is gone.

- **The item file has two rows for such an item.** The CV's row keeps the code (for example `HPL-001`). The old-stock row has the same code with `-P` (`HPL-001-P`), store *Toko kedua*, and in column O, **Kembaran**, the CV's code. Items only the second store sells have one row, as before.
- **The count of 30 and 31 Dec is one count, for the second store.** Count each shelf once. Write every row with the `-P` code (or with the second store's own code for its own lines). Do not split a shelf between the stores.
- **The CV gets no stock load.** Its stock starts at zero and comes in through purchases with a faktur pajak, entered in the app under the CV's code. Never enter a purchase under a `-P` code: old stock only goes down. [Added 13 Dec 2026, spec decision 326] The CV still needs one **empty** opening load, which tells the app "the CV starts with nothing". Without it the app refuses every CV purchase ("stok awal belum dimuat"). It is one command, with no file:

```
node tools/muat-saldo-awal.mjs stok --toko CV --stok-nol --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs stok --toko CV --stok-nol --cloud --lingkungan produksi --muat
```

  If the CV has goods of its own (the exception below), load their count instead of this.
- **Exception:** goods the CV itself bought with a faktur pajak and still has on 31 Dec. Tell me before the count; they are counted on their own sheet under the CV's code and loaded for the CV, and they must be told apart on the shelf.
- **Harga modal goes on the `-P` row** (and on the second store's own rows): column G of *Satuan & Harga*, what you paid. The CV's rows need none.
- **Negative stock.** Before the first sale, in *Pengaturan toko*, set the second store's **Stok minus** to **Blokir**. Then the old stock cannot be sold below zero, and the till moves to the CV's stock by itself when the old stock runs out.
- **Later counts.** Old and new sheets of one item lie on the same shelf and look the same. The app treats the old ones as sold first. The rule is agreed (owner, 11 Dec; spec decision 308): the shelf is counted once, and while old stock is left the difference is the old stock's. It is built after the first selling day; until then, do routine counts of twin items only after their old stock shows zero.

Commands for the old stock (the same steps as below, store `TOKO2`; you paste them in Cloud Shell after uploading the two files there, and send me what it prints; the files are never put on GitHub):

```
node tools/muat-saldo-awal.mjs stok --toko TOKO2 --hitung hitung-31-des.xlsx --barang templat-barang.xlsx --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs stok --toko TOKO2 --hitung hitung-31-des.xlsx --barang templat-barang.xlsx --cloud --lingkungan produksi --muat
```

**The tool always shows first and writes only when told.** Every command below, as written, is a **dry run**: it checks the files, prints what it would load (rows, totals in rupiah, every problem with its Excel row number such as `Hitung!12` or `Piutang awal!7`) and writes nothing. Only the same command with `--muat` added loads for real. A file loads once: running the same file again is refused ("sudah dimuat"), so a double click cannot double the stock. Two loads started at the same moment cannot both go in either: the second stops ("DIHENTIKAN") and asks to be run again. If the store already has opening stock (for example a re-saved copy of the same count file), the stock load stops and names the batches already there and the item codes concerned; add `--stok-tambahan` only when you really mean to load more stock on top (a second shelf, a late count).

**Commands** (store `CV`; use `TOKO2` for the second store, run the same steps for it on the same days; practice copy: `--cloud --lingkungan latihan`, production: `--cloud --lingkungan produksi`):

```
# 1. Stock: look first, then load
node tools/muat-saldo-awal.mjs stok --toko CV --hitung hitung-31-des.xlsx --barang templat-barang.xlsx --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs stok --toko CV --hitung hitung-31-des.xlsx --barang templat-barang.xlsx --cloud --lingkungan produksi --muat

# 1a. Stock from the paper count, with the count day's Toqoo sales (the date the sheets were counted)
node tools/muat-saldo-awal.mjs stok --toko CV --hitung hitung-31-des.xlsx --barang templat-barang.xlsx --tanggal-hitung 2026-12-31 --penjualan laporan-penjualan.xlsx --stok-toqoo laporan-stok-aktual.xlsx --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs stok --toko CV --hitung hitung-31-des.xlsx --barang templat-barang.xlsx --tanggal-hitung 2026-12-31 --penjualan laporan-penjualan.xlsx --stok-toqoo laporan-stok-aktual.xlsx --cloud --lingkungan produksi --muat

# 1b. Stock from an approved count with links (the count's number from the app), with the count day's Toqoo sales
node tools/muat-saldo-awal.mjs stok --toko CV --dari-opname <count number> --barang templat-barang.xlsx --penjualan laporan-penjualan.xlsx --stok-toqoo laporan-stok-aktual.xlsx --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs stok --toko CV --dari-opname <count number> --barang templat-barang.xlsx --penjualan laporan-penjualan.xlsx --stok-toqoo laporan-stok-aktual.xlsx --cloud --lingkungan produksi --muat

# 2. Customers' debts
node tools/muat-saldo-awal.mjs piutang_awal --toko CV --pelanggan templat-pelanggan.xlsx --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs piutang_awal --toko CV --pelanggan templat-pelanggan.xlsx --cloud --lingkungan produksi --muat

# 3. The cash float (this also opens the first day's drawer session)
node tools/muat-saldo-awal.mjs modal_awal --toko CV --jumlah 500000 --cloud --lingkungan produksi
node tools/muat-saldo-awal.mjs modal_awal --toko CV --jumlah 500000 --cloud --lingkungan produksi --muat
```

**Reading the report**

- *Stock:* the number of items, the total quantity and the total value (quantity times cost per smallest unit). The cost per unit is Harga modal divided by the unit's contents, rounded half up: a dus of 15 at Rp 300.000 is Rp 20.000 per batang. Compare the totals with your count sheets before the first nota.
- *Stock with the count day's Toqoo sales (paper count or a count with links):* one line per item: counted, minus sold after it was counted, equals loaded, with the Toqoo rows taken out (for example `Penjualan!57`). Below that, every sales row **not** taken out, with its row and the reason: a return nota, a row typed into Toqoo on a later day, a product name that matches no item or two items, an item not in this count, a unit the tool cannot tell (for example "pcs" for an item sold by meter and by roll), a sale made between two times the same item was counted (on two shelves, or on two days), because the export cannot say which shelf it came from ("antara dua jam hitung"), or a sale typed in the same minute as the `Jam` on the sheet (with links: the same second as the count), because then nobody can tell whether it left before or after the count ("sama menit/detik dengan jam hitung"). A sale typed after an item was counted is taken out even when it falls on the next day of a count that took two days. Check those items against the count by hand. If the report says `Tidak ada baris penjualan untuk <date>: apakah ekspor mencakup hari itu?`, the Laporan Penjualan has no row on that count day: if the store sold anything that day, export Laporan Penjualan again covering every count day and run the tool again (this is a warning; the tool does not stop). If the sales would take an item below 0, nothing is loaded: check that item's count or its sales rows. A paper row with stock and no `Jam` (or a `Jam` the tool cannot read) also stops the load, with its row number; the tool never guesses a time. Only an approved opening count of the same store is accepted, and a count loads once: running it again is refused, even with `--stok-tambahan`. The loaded batch carries the note "Opname" and the count's number. Without the two Toqoo files nothing is taken out, and the report says so.
- *Debts:* the total is compared with the line **Total Sisa CV (Rp)** (or **Total Sisa Toko kedua**) in your customer file. Rows marked "Belum dicek dengan pelanggan" are loaded, and listed so you can confirm them with the customers. A 2026 debt written under *Toko kedua* is loaded in neither store and is listed. The second store has no unpaid tempo notas from 2026 (owner, 9 Dec 2026), so no opening debts are loaded for it: its opening load is stock and float only. A customer who already has debts loaded stops the run until you confirm each new row as a separate debt.
- *Problems:* when the report says MASALAH, nothing is loaded. Fix the Excel file and run again. A row you want to leave out on purpose goes into a small text file (one row number per line) given with `--lanjut-tanpa`; it is then not loaded.

**Emptying production before the first real nota (rehearsal clean-up, Wed 30 Dec)**

```
node tools/kosongkan-produksi.mjs --cloud --lingkungan produksi --coba
```

`--coba` shows what would be removed (the 45 data tables; users' PINs and Google accounts stay) and removes nothing. The real run is allowed only from the manual **Kosongkan produksi** workflow (GitHub: Actions, Kosongkan produksi, Run workflow; never from a terminal), only while no nota dated 1 Jan 2027 or later exists, and only after you type the project id (`kasir-toko-ih`) and the word `KOSONGKAN` into the two boxes of that workflow; it first runs the `--coba` check and shows it in the run summary, then does the real run. Only the owner's GitHub account, on the first attempt of a run from the default branch, can start it. **Export the approved opening count (`HasilHitungAwal`) first: it is removed too.** After the first nota of 2027 this tool refuses, and the tool and the workflow file are deleted from the repository after Sun 3 Jan.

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
