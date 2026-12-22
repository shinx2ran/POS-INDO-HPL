# latihan-isi

Request file for the workflow `.github/workflows/isi-latihan.yml`, which runs `tools/isi-latihan.mjs` on the PRACTICE
copy of the app (`indo-hpl-pos-latihan`). Production cannot be reached from it.

- `permintaan.txt` holds one word: `lihat` (counts only, writes nothing) or `isi` (adds the sample data, then the counts).
- The workflow runs when that file changes on one of the branches named in the workflow; by hand once it is on the default branch.
- `isi` adds INVENTED suppliers, tukang, customers, projects, missing prices, opening stock and purchases
  (`tools/lib/isi-latihan-data.mjs`) beside the items already there. Names start with "Contoh ". Nothing existing is
  changed or removed; a second run adds nothing. It is one transaction: a refusal leaves nothing behind.
- The repository and its Actions logs are public, and the items in the practice copy are real: the tool prints counts
  only, never a name, a code or a price.
- To start again, empty the practice copy with the workflow "Akun pertama (latihan)" and its `atur_ulang` option.
