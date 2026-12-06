# Start checklist: everything to set up, in order

Written Mon 7 Dec 2026. Tick each box. Steps marked ⏸️ wait for something from me first.
Detailed clicks are in the guides named in each stage.

```
 Stage 1  Google account + Blaze (job 1)              you, ~30 min   ← now
 Stage 2  GitHub + Firebase console (job 2 Part A)    you, ~20 min   ← now
 Stage 3  Organization check, then Cloud Shell        you, ~45 min   ⏸️ wait for my check
          (job 2 Parts B, C, D)
 Stage 4  Health check: one click in GitHub           you 2 min, me  ⏸️ after stage 3
 Stage 5  The database in Jakarta                     your click     ⏸️ when the code is ready
 Stage 6  Your other jobs with dates                  you            in parallel
```

---

## Stage 1. Google account and Blaze (job 1) — guide: `docs/job1-guide-firebase.md`

Done:
- [x] Practice project `indo-hpl-pos-latihan` (number 438077257381)
- [x] Production project `kasir-toko-ih` (number 41718680462)

To do:
- [ ] **2-Step Verification** on your Google account (myaccount.google.com → Security). Backup codes on paper.
- [ ] **Blaze on the practice project**: left menu bottom → **Upgrade** → Blaze → **create** a billing account:
  - country Indonesia, account type **Individual** (cannot be changed later; if only "Business" is offered, stop and send a screenshot),
  - name and address as on your KTP, tax number = your **NIK** if asked,
  - your card.
- [ ] **Blaze on the production project**: Upgrade → Blaze → **choose the same billing account** (do not make a second one).
- [ ] **Paid, not Free trial**: console.cloud.google.com/billing → your account → Overview. If it says "Free trial account", click **Activate**. (A free-trial account stops the projects after 90 days.)
- [ ] **Budget alert** Rp 500,000/month, e-mails at 50/90/100% (Billing → Budgets & alerts → Create budget, all projects).
- [ ] ⏸️ **Second owner**: wait. Your projects are inside a Google Cloud organization, whose rules may refuse a @gmail.com owner. I tell you after the check (stage 3).
- [ ] Gemini in Firebase: **off** (not needed).
- [ ] Nothing else created: no database, no SQL Connect / Data Connect, no Cloud SQL, no Hosting, no Storage.

## Stage 2. GitHub and Firebase console (job 2 Part A) — guide: `docs/job2-guide-github-google.md`

On GitHub (github.com, account `shinx2ran`):
- [ ] **A1** Two-factor authentication on (Settings → Password and authentication). Recovery codes on paper.
- [ ] **A2** Repository `POS-INDO-HPL` → Settings → Collaborators: nobody else. If someone is listed, **remove no one**; send me a screenshot.
- [ ] **A3** Settings → Deploy keys: empty. If not, screenshot, delete nothing.

In the Firebase console, in **each** project (practice first, then production):
- [ ] **A5** Register the web app: the **Web** `</>` icon on the project's start page → nickname `kasir` → Hosting box **unticked** → Register app → **do not copy or photograph the code shown** → Continue to console.
- [ ] **A6** Email sign-in: **Security → Authentication** → Get started (if shown) → Sign-in method → **Email/Password** → first switch on, "Email link" off → Save.

## Stage 3. ⏸️ Organization check, then Cloud Shell (job 2 Parts B, C, D)

- [ ] ⏸️ Wait for my message with the **read-only check** (a block you paste in Cloud Shell; it changes nothing). Send me a screenshot of its output.
- [ ] I tell you whether any step changes. Then:
- [ ] **Part B**, practice project (B1 to B13): open console.cloud.google.com → Cloud Shell (`>_` button, top right) → paste the blocks one by one. Type `indo-hpl-pos-latihan` when asked for the project ID. If anything fails, **stop** and send a screenshot before Part C.
- [ ] **Part C**, production project (C1 to C11): the same, with `kasir-toko-ih`.
- [ ] **Part D**, send me: "Job 2 done", with the IDs and numbers (already known to me).
- Never send a password, key or code. Never screenshot Part E or the code block in A5.

## Stage 4. ⏸️ Health check (after stage 3)

1. I write a small GitHub workflow that only **reads** both projects (proves the connection works; changes nothing).
2. GitHub shows the **Run workflow** button only for workflows on the repository's main branch. My work sits on a side branch, so I will ask your OK to open a **pull request**; you open it on GitHub and click **Merge pull request** (I explain each screen then).
3. Then: github.com/shinx2ran/POS-INDO-HPL → **Actions** tab → "Cek kesehatan" (health check) → **Run workflow** → **Run workflow**. Takes about 2 minutes; I read the result.

## Stage 5. ⏸️ The database in Jakarta (when the code is ready, about mid-December)

- The pipeline creates it on your **Run workflow** click; you create nothing yourself.
- The practice database starts on Google's **3-month no-cost trial**. Production starts billing (about Rp 251,000/month) once its backups are switched on.
- The budget alert e-mails you if spending passes Rp 250,000 (50%).

## Stage 6. Your other jobs (in parallel, with dates)

| ✔ | Job | By |
|---|---|---|
| [ ] | Forward the **consultant form** (`docs/formulir-konsultan-pajak.docx`); answers back as the .docx | Answers Mon 14 Dec |
| [ ] | Ask the notaris/consultant: **when will the CV have its NPWP and PKP?** Tell me the dates | As soon as known |
| [ ] | My list of about 19 module questions (suppliers, purchases, stock count). Each has a default | Sat 12 Dec |
| [ ] | **Job 7** item list in the Excel template (sheets Barang, Satuan & Harga), and the customer list | Sun 13 Dec |
| [ ] | **Job 7** supplier list (sheet Supplier in template version 3) | Sun 20 Dec |
| [ ] | **Job 8** store details: the CV's NPWP, address, bank account; second store's details | Mon 14 Dec |
| [ ] | **Job 9** counter PC print test with the page file I send; order the paper nota books | Thu 10 to Fri 18 Dec |
| [ ] | **Job 10** January price list, first version | Sun 20 Dec |
| [ ] | Tell me: do cashiers use **Android or iPhone**? | Any time |

Note: the Supabase "Singapore" question for the consultant is **no longer needed**: the database is on Google in Jakarta.
