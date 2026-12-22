# latihan-isi

Request file for the workflow `.github/workflows/isi-latihan.yml`, which runs `tools/isi-latihan.mjs` on the PRACTICE
copy of the app (`indo-hpl-pos-latihan`). Production cannot be reached from it.

- `permintaan.txt` holds one word: `lihat` (counts only, writes nothing) or `isi` (adds the sample data, then the counts).
- The workflow runs when that file changes on one of the branches named in the workflow; by hand once it is on the default
  branch. Set the word back to `lihat` after a run, so that a later merge does not load data again. Do not push the file while
  a release runs or waits: both are in the group `rilis`, where GitHub keeps only the newest waiting run.
- `isi` adds INVENTED suppliers, tukang, customers and projects (`tools/lib/isi-latihan-data.mjs`; names start with
  "Contoh ") beside the items already there, and fills in what those items miss: a supplier, Tukang and Langganan prices, opening
  stock (a store without a stock batch) and eight purchases for the CV. No stored value is overwritten. It is one
  transaction: a refusal leaves nothing behind. A second run adds only what is missing by then.
- After it, an opening count (`jenis 'awal'`) can no longer be started on the practice copy (an ordinary count can), and an
  item file imported later must fill in the Tukang and Langganan prices too: an empty cell keeps the invented price.
- The repository and its Actions logs are public, and the items in the practice copy are real: the tool prints counts
  only, never a name, a code or a price.
- To start again: the workflow "Akun pertama (latihan)" with `atur_ulang`. That removes ALL practice data, the owner's imported
  items too, so only the owner decides it (with `tanpa_contoh`, and the item file imported again afterwards).
