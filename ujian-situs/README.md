# Recruitment test site (not part of the POS app)

The admin recruitment test is a separate app: repository `shinx2ran/ujian-admin` (public), data in its own
Supabase project. Its static files are served to candidates from Firebase Hosting site `rekrutmen-indohpl`
of the PRACTICE project, so the address is `https://rekrutmen-indohpl.web.app/` (owner's request, 21 Dec
2026: no personal GitHub name in the link).

It is published from this repository only because Google accepts sign-ins from this repository alone
(`docs/job2-guide-github-google.md`). Nothing of the POS app is involved: the site has its own id, the
workflow `.github/workflows/situs-rekrutmen.yml` deploys hosting of that one site only, and a POS release
(`rilis.yml`) deploys the project's default site only.

To publish a new build: put the full commit id of `ujian-admin`'s `gh-pages` branch in `versi.txt` and push.
The workflow fetches exactly that commit, publishes it, and then compares every served file with it.
