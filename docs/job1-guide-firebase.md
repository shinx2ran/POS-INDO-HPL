# Job 1: your Google account, two Firebase projects and Blaze

Written Sun 6 Dec 2026. About 45 minutes. Do it before job 2 (`docs/job2-guide-github-google.md`).

**What you will have at the end**

```
 Your Google account (2-Step Verification on)
   └─ Billing account: Individual, your name, your NIK   ← pays
        ├─ Project "INDO HPL POS LATIHAN"  (practice copy)   Blaze
        └─ Project "Kasir Toko IH"         (production)      Blaze
             (the database in Jakarta comes later, created by the pipeline)
```

**Cost today: Rp 0.** Blaze is pay-as-you-go; nothing is billed until something is created. The database is created later by the pipeline, when the code is ready.

**Golden rules**
1. Never send a password, a 2-Step code, a recovery code or a key to anyone, including me. Project IDs and project numbers are not secret.
2. Create only what this guide says. **No database, no "SQL Connect"/"Data Connect", no Cloud SQL, no Hosting, no Storage** now.
3. If any screen asks for a **region or location**, stop and send me a screenshot (the only region we use is Jakarta, `asia-southeast2`, and the pipeline sets it).
4. If a screen looks different from this guide, send me a screenshot before clicking. Google changes its screens often; menu names here may differ a little.

**You need:** Chrome on a PC or laptop; your phone; a credit or debit card that allows online payments (a second card is a good backup); your KTP (for the NIK).

---

## Step 1. Secure your Google account (5 minutes)

1. Use the Google account that will own the shop's system: yours alone, not one the staff share.
2. Go to **myaccount.google.com** → **Security** (may be called "Security & sign-in") → **2-Step Verification** → switch it on. Choose the phone prompt or an authenticator app.
3. On the same page, open **Backup codes**, write them on paper, and keep the paper with the shop's legal papers. Do not photograph them.
4. Check the **Recovery phone** and **Recovery email** are yours and current.

Google has required 2-Step Verification for the Firebase and Google Cloud consoles since May 2025, so this step is needed anyway.

## Step 2. Create the practice project (5 minutes)

**Done.** You created it as "INDO HPL POS LATIHAN", ID `indo-hpl-pos-latihan`, number 438077257381. Steps 2 to 4 are kept here only as a record.

1. Open **console.firebase.google.com**. Check the round picture at the top right is your owner account.
2. Click the button to create a new project (it may say **Create a project**, **Create a Firebase project** or **Get started**).
3. Project name: `Indo HPL POS Latihan`. Google makes a **Project ID** from it (for example `indo-hpl-pos-latihan`, maybe with extra letters or numbers). **Accept the ID it suggests; do not edit it.** The ID can never be changed later; the name can.
4. Accept the terms if asked → **Continue**.
5. If asked about **Gemini in Firebase** (AI assistance): leave it off.
6. **Google Analytics: switch it OFF.** (With it on, Google asks for a "reporting location", which we do not want.)
7. Click **Create project**, wait, then **Continue**.

## Step 3. Create the production project (5 minutes)

**Done.** You created it as "Kasir Toko IH", ID `kasir-toko-ih`, number 41718680462.

Click the Firebase logo (top left) to go back to the project list and repeat Step 2 with the production name. Analytics off again.

## Step 4. Write down the IDs and numbers (3 minutes)

In each project: gear icon (or **Settings**) → **Project settings** → **General**. Write on paper:

| | Project ID | Project number |
|---|---|---|
| Practice: INDO HPL POS LATIHAN | `indo-hpl-pos-latihan` | 438077257381 |
| Production: Kasir Toko IH | `kasir-toko-ih` | 41718680462 |

The project number is a long number (about 12 digits). Neither is secret.

## Step 5. Blaze and the billing account (10 to 15 minutes)

Start in the **practice** project.

1. At the bottom of the left menu you see the plan name **Spark** with an **Upgrade** button. Click **Upgrade**, choose **Blaze** (pay as you go).
   (Also possible: gear → **Usage and billing** → **Details & settings**.)
2. Google asks for a **billing account**. Choose **create a new billing account**.
3. **Country:** Indonesia. **Currency** will be IDR. Neither can be changed later.
4. **Account type: choose `Individual`** (Perorangan). This can **never** be changed later.
   - If the screen offers **only** Business/Organization, or shows an existing payments profile you do not recognise: **stop and send me a screenshot.**
5. **Name and address:** exactly as on your KTP / tax registration, so Google's tax invoice (Faktur Pajak) is valid.
6. **Tax information:** if asked, enter your **NIK** (16 digits). For individuals, Google uses the NIK as the tax number since 2025; the NIK is your personal NPWP. This field can be updated later; the account type cannot.
7. **Payment method:** your card. Google may put a small temporary hold on the card to check it; it disappears by itself.
8. Google offers a **budget alert** during the upgrade: set it now (amount **Rp 500,000**), or do Step 7. It only warns you by e-mail; it never stops anything.
9. Finish. The left menu now shows **Blaze**.

**Production project:** open **Kasir Toko IH**, click **Upgrade** → Blaze, and this time **choose the existing billing account** you just made. Do not create a second one.

## Step 6. Make sure the billing account is "Paid", not "Free trial" (3 minutes)

New accounts sometimes start as a **Free Trial** account (USD 300 credit for 90 days). A Free Trial account **stops all projects after 90 days** unless it is activated.

1. Open **console.cloud.google.com/billing** → click your billing account → **Overview**.
2. If it says **Free trial account**, click **Activate** (or **Upgrade**) to make it a **Paid account**. The unused credit is kept until day 90, so you lose nothing.
3. If it already says **Paid account**, nothing to do.
4. Still on this page, under **Payment method**, add a **second card** as a backup if you have one.

## Step 7. Budget alert (5 minutes, skip if done in Step 5)

1. **console.cloud.google.com/billing** → your billing account → **Budgets & alerts** → **Create budget**.
2. Name: `POS bulanan`. Scope: **all projects**, **all services**.
3. Amount: **Specified amount**, **Rp 500,000**.
4. Alert thresholds: keep **50%, 90%, 100%** of actual spend.
5. Leave **Email alerts to billing admins and users** on. **Finish.**

Note: the Firebase "spend caps" (only for Functions and a few services) are **not** set. Do not set one for Cloud Functions on production; a cap would stop the PIN check during selling.

## Step 8. A second owner you trust (5 minutes; may be done later)

**Wait: do this step only after I have answered your organization check (job 2, step B2a).** Your projects belong to a Google Cloud organization whose rules may refuse an outside address such as a `@gmail.com` one. I will tell you when this step can work, or what to do instead.

Why: if you lose your phone and account, a second owner can still reach the system. Without one, recovery goes through Firebase support.

1. The second person needs a Google account with **2-Step Verification on**.
2. In each project: gear → **Project settings** → **Users and permissions** → **Add member** → their e-mail → role **Owner** → **Add member**.
3. They must open Google's invitation e-mail and **accept** it while signed in with that account.
   If an error appears when you click **Add member**, or when they accept, stop, send me a screenshot of the message, and wait for my answer.
4. Optional: on the billing account (console.cloud.google.com/billing → **Account management**), add them as **Billing Account Administrator**, so they can see the bills.

## Step 9. Check and send

Check:

- [ ] 2-Step Verification on; backup codes on paper
- [ ] Two projects: "INDO HPL POS LATIHAN" and "Kasir Toko IH", Analytics off
- [ ] Both on **Blaze**, both on the **same** billing account
- [ ] Billing account type **Individual**, name as on KTP, NIK entered if asked
- [ ] Billing account says **Paid account**, not Free trial
- [ ] Budget alert Rp 500,000 with e-mails
- [ ] Nothing else created (no database, no SQL Connect, no Hosting, no Storage)
- [ ] Second owner: waiting for my answer to the organization check (job 2, B2a)

Then send me:

> Job 1 done. Blaze on both, Individual billing account, Paid, budget alert on.
> Practice: <ID>, number <N>
> Production: <ID>, number <N>
> Second owner: waiting for the organization check

Then continue with job 2 (`docs/job2-guide-github-google.md`).

---

## Later: moving the bill to the CV (when the CV's NPWP arrives)

The projects and data stay where they are; only who pays changes.

1. Create a new billing account in the CV's name: **console.cloud.google.com/billing** → **Create account** → type **Business**, the CV's name and address exactly as registered, the CV's 16-digit NPWP, the CV's card. You become its administrator automatically.
2. **Billing** → **My projects** → in each project's row, **Actions** (three dots) → **Change billing** → choose the CV's account → **Set account**. Nothing stops or moves.
3. Make a new Rp 500,000 budget alert on the CV's account (budgets belong to a billing account).
4. **Only after both projects show the CV's account**, you may close the personal billing account (**Account management** → **Close billing account**) or leave it open with no projects; an empty account costs nothing. Never close it while a project is still linked to it: that stops the projects.

## If something goes wrong

| Problem | What to do |
|---|---|
| Card refused | Try another card, or ask the bank to allow online/international transactions; then retry the upgrade |
| You chose Business by mistake | Stop and tell me. The type cannot be changed; we make a new Individual billing account and link the projects to it |
| A screen asks for a region or location | Stop, send a screenshot |
| You created a project twice | Tell me the IDs; we delete the extra one (gear → Project settings → bottom of General → Delete project) |
| You created a database, SQL Connect or Cloud SQL by accident | Tell me at once; it bills from creation. Do not delete it yourself until I have seen the screen |
| Lost your phone | Sign in with a backup code from the paper, then set up 2-Step Verification on the new phone |
| A screen looks different | Screenshot, send, wait |
