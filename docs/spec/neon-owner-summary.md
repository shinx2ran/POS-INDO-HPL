# Neon or Supabase? A short summary for the owner (6 Dec 2026)

Nothing has been signed up for. Prices include 11% PPN in case it is charged, at Rp 18,100 per US dollar.

## What Neon is

Neon is an online database service, like Supabase. It uses the same database type (PostgreSQL) that all the shop's rules are built in, so the app's core would work on either. Neon is owned by Databricks, a large US data company. It now offers the same parts we need: a login service for cashiers, a way for the app to talk to the database, and small server programs for PINs and stock-count links. Most of these parts became fully released only in September 2026.

## Side by side

| | Supabase (current plan) | Neon |
|---|---|---|
| Price per month, database only | Rp 502,275, fixed | About Rp 207,000 (if it sleeps at night) to Rp 406,000 (always on). About Rp 795,000 if the shop needs the next size up. |
| Price per month incl. GitHub (needed for both) | Rp 582,639 | About Rp 287,500 to Rp 486,400 (about Rp 875,000 if the next size up is needed) |
| Over 8 years incl. GitHub | About Rp 56 million | About Rp 28-47 million, or about Rp 84 million on the next size up |
| Where the data sits | Singapore | Singapore |
| "Go back in time" to any minute of the last 7 days | Not included. Costs about Rp 2 million more a month, so it is left out. We rely on our own hourly copies in Indonesia instead. | Included, for a few hundred rupiah a month |
| Sunday-morning maintenance time and a bill warning by e-mail (both promised in revision 3) | Neither is available | Both available |
| Accounts you sign up for | 2 paid (Supabase, GitHub) | 2 paid (Neon, GitHub) + 1 free (Cloudflare, needed so iPhones stay signed in) |
| Your setup time | About 2 hours over two evenings. About Rp 502,000 charged on the first evening. | About 2 hours over two evenings. Nothing charged until 1 January. |
| Main risks | The Supabase web address has been blocked by governments in three other countries for a week or more each time. No "go back in time". | The parts are new. iPhones need an extra workaround that is not yet proven. Help covers billing only. The bill changes each month. About 2-4 more days of my work before 3 January. |

## My recommendation (this is my opinion, not a fact)

Stay with **Supabase** for the opening on Sunday 3 January. Keep Neon written up as the backup plan, and look at it again at the first yearly review in 2027.

The main reason is time. Neon would add about 2 to 4 days of work and several tests in the next week. The new Purchasing module would then most likely start in January. Selling on 3 January is protected either way. The second reason is that Neon's login does not yet work simply on iPhones, which are among the shop's devices.

Two things you should accept if you choose Supabase:
1. Three things I promised in revision 3 are dropped: the 7-day "go back in time", the fixed Sunday maintenance time, and the e-mail bill warning.
2. Before you pay on Wednesday 9 December, I will ask you to open one test link on the shop PC and on a phone. This checks that Supabase is not blocked by the shop's internet providers.

## What I might be wrong about

1. **"Neon is too new to trust for the opening."**
   Against this: Neon's main parts are officially released, and its owner, Databricks, is large and stable. The app's core is standard and can move in a few days. The risk may be smaller than I think.
2. **"Our own hourly copies are enough, so we don't need 'go back in time'."**
   Against this: the hourly copies run on the counter PC. If that PC is off or broken, the only fallback on Supabase is a daily backup, and restoring it takes the system offline. On Neon, "go back in time" is built in and does not need any shop hardware.
3. **"The money saved is not worth the delay."**
   Against this: Neon could save about Rp 9-28 million over 8 years. It is also not exposed to the government blocks that have hit Supabase abroad. But the saving holds only if the smallest size is fast enough, and that is still untested. If it is not fast enough, Neon costs more than Supabase.

Questions for you:
- Are you comfortable dropping those three promises?
- Will cashiers use iPhones or Android phones?
