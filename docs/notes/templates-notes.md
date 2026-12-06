# Setup job 7: Excel templates, column notes

Files (template version 2, built 6 Dec 2026 by `build_templates.py` in this folder, openpyxl 3.1.5, Python 3.13):

- `templat-barang.xlsx`: sheets Petunjuk, Barang, Satuan & Harga, Daftar
- `templat-pelanggan.xlsx`: sheets Petunjuk, Pelanggan, Daftar

Data-model references are to `docs/proposal-phase0.md` section 5 (records Toko, Barang, Satuan jual, Harga, Pelanggan, Syarat pelanggan per toko, Piutang awal).

## For the owner to decide

- **Customer personal data and this chat.** The customer file holds NIK, NPWP, phones and addresses, and it is sent through this chat, which is most likely stored outside Indonesia. Section 4 keeps the main copy of customers' personal data in Indonesia (Jakarta database, PP 33/2026 from 16 Jan 2027). The customer Petunjuk now tells the owner this and offers a choice: leave Jenis identitas and Nomor identitas empty in the copy sent, keep the full copy, and add the numbers with the app's Pelanggan import, on the practice copy (ready by Sun 13 Dec) and later on production. The owner decides; the consultant can be asked as well if the owner wants.

## Common to both files

- Row 1 is the header and is frozen. Data starts in row 2. Prepared rows: Barang 2-3001, Satuan & Harga 2-4001, Pelanggan 2-1001 (number formats, validations, check formulas). The importer must skip rows whose input columns are all blank.
- Header colours: dark blue means required, light blue means optional or required only in some cases (the header note says when), grey "(otomatis)" means a formula column. ID/Kode SKU Toqoo is dark blue because nearly every item is in Toqoo; it may stay empty for a new item, and Cek then gives a yellow warning. Each header has a cell comment (meaning, required or not, example). Each validated column has an input message.
- Row 1 of both Petunjuk sheets: "If Excel shows a yellow PROTECTED VIEW bar, click Enable Editing (Aktifkan Pengeditan)...". The files store no calculated results, so a viewer that does not calculate (Protected View, a phone preview) shows Cek and the status block empty.
- Example rows have an orange fill, start with `CONTOH` and carry `CONTOH - hapus` in Catatan or Catatan kasir. Barang has rows 2-4, Satuan & Harga rows 2-6 and Pelanggan rows 2-3. Their Cek shows the red error `Example row (CONTOH): delete the whole row`, so they are counted as to fix until deleted. The same message appears on any row whose code or name starts with `CONTOH` or whose note contains the marker `CONTOH - hapus` (for example real data typed over an example row). **The importer must refuse any row whose code (Kode barang, Kode pelanggan) or name (Nama barang, Nama, Nama di Toqoo) starts with `CONTOH` or whose note contains `CONTOH - hapus`**, in case the owner forgets to delete them. In a note only the full marker counts: "contoh" is everyday Indonesian for "for example" and "sample", so a real note such as "contoh: ..." or "minta contoh warna" must not mark the row as an example (tested). The Petunjuk tells the owner not to start a real code or name with CONTOH; a real item named "Contoh warna ..." would still be caught by the name test.
- `Cek (otomatis)` is the last column of each data sheet. It shows `OK`; an error (red, must be fixed before import); a warning starting with `Check:` (yellow); or, in Satuan & Harga only, `Langganan empty (job 10)` (no fill: a reminder, neither an error nor a warning). The Petunjuk sheet counts the rows, the errors and the warnings; `Langganan empty` has its own count and is left out of both. Formula columns are not imported.
- Text columns use number format `@`. Example identity numbers and phone numbers are stored as strings (openpyxl data type `s`), and a LibreOffice CSV export keeps `081234567890` and `0012345678901000` intact. Cek flags an item code, Toqoo ID, Kode pelanggan, phone or NIK/NPWP that was pasted as a number.
- Paste instruction in both Petunjuk sheets: "Home > Paste > Paste Values, or press Ctrl+Alt+V, then V, then Enter" (Ctrl+Shift+V pastes values only in recent Microsoft 365 builds). Paste-values keeps whatever value the source holds: if Toqoo's own file already shows a code, ID or phone without its leading 0, or as 3.2E+15, it is already damaged there. The owner retypes it, or tells me and I take it from the export file.
- The Daftar sheets are protected without a password, against accidental edits. In templat-barang the Kategori and Satuan cells (yellow, B2:C41) are unlocked so the owner can add entries.
- Lists are named ranges: DaftarToko, DaftarKategori, DaftarSatuan (templat-barang); DaftarJenis, DaftarOrangBadan, DaftarJenisIdentitas, DaftarJenisNota, DaftarYaTidak, DaftarTingkatHarga (templat-pelanggan). DaftarKategori and DaftarSatuan end at the last filled cell: `Daftar!$B$2:INDEX(Daftar!$B$2:$B$41,COUNTA(Daftar!$B$2:$B$41))` (column C likewise), so the dropdowns have no blank entries. The owner adds new entries directly below the last one, with no empty cell in between (Daftar!E2 and Petunjuk point 3 say so); an entry after an empty cell is left out of the list, and Cek then says "not in list".
- Check helpers: in templat-barang ListKodeBarang, ListNamaBarang, ListToqoo (Barang!C), ListTokoBarang (Barang!E), ListSatuanDasar, ListKodeSH, ListSatuanSH; in templat-pelanggan ListKodePelanggan (Pelanggan!S), ListNamaToqoo (Pelanggan!T) and DigitPos (templat-pelanggan only, hidden Daftar!H2:H17, holding 1..16).
- Duplicate checks on values copied from Toqoo (ID/Kode SKU Toqoo, Nama di Toqoo) use `SUMPRODUCT(--(range=cell))`, not COUNTIF: the comparison is exact apart from case and has no wildcards. COUNTIF treats `*` and `?` as wildcards (LibreOffice test: `BUD*` was counted twice, once for `BUDI`; SUMPRODUCT counted it once). Excel's COUNTIF also reads a digit string as a number, so two 16-digit IDs that differ only after the 15th digit count as the same; that is known Excel behaviour, not tested here (LibreOffice does not do it). Kode barang and Kode pelanggan use COUNTIF, as before (short codes without `*` or `?`). Kode pelanggan may come from Toqoo's customer code: if the job-4 export shows long digit strings or codes that differ only in leading zeros, switch its three checks (validation, Cek, highlight) to SUMPRODUCT too.
- Workbook calc is set to `fullCalcOnLoad`, so Excel computes the check columns when the file is opened (after Enable Editing).
- Both Petunjuk sheets say that the file holds no passwords and that no password, PIN, key or secret code (such as a login code) goes into the file or the chat ("secret" because the files themselves ask for item and customer codes). The customer file also warns that it holds personal data (see "For the owner to decide").

### Re-running the imports

The imports are meant to be re-run (section 8, "Excel import that can be re-run"). Keys: Kode barang (Barang); Kode barang + Satuan jual (Satuan jual and Harga); Kode pelanggan (Pelanggan). Rules for a re-run:

- An empty price cell keeps the current price. To stop selling a tier, the owner tells me.
- A unit row missing from the file is reported, not deleted.
- An empty customer field keeps the stored value (to clear one, the owner changes it in the app).
- List values (Kategori, Satuan, Toko pemilik, Jenis, Orang/Badan, Jenis identitas, Jenis nota biasa, Ya/Tidak, Tingkat harga) are compared without case.
- A re-run adds a new Harga row only where a price changed, because the newest row is the current price and history is kept.

## templat-barang.xlsx, sheet `Barang` (one row = one item)

| Col | Header | Req | Format / validation | Feeds (data model) | Importer rule |
|---|---|---|---|---|---|
| A | Kode barang | yes | text; custom: max 20 chars, no space, unique (COUNTIF) | **Barang**: code | Trim. Compare without case, so duplicates are refused. It is the key for re-runs of the import |
| B | Nama barang | yes | text, 1-100 chars | **Barang**: name (copied onto each nota line as printed) | Trim |
| C | ID/Kode SKU Toqoo | yes if the item is in Toqoo (dark blue header; empty gives a yellow warning) | text, max 250 | **Not a field in section 5.** Links to Toqoo for the opening load (Harga Modal from Toqoo's stock report), the replay of past sales, count sheets and Piutang awal lookups | Split on commas and trim. Each Toqoo ID may appear only once in the file: the importer checks each ID; Cek and the red highlight catch only two cells that are identical. Proposed: a small mapping record "Kode Toqoo" (Toqoo ID -> Barang, many to one), loaded in Phase 1 and kept for lookups |
| D | Kategori | yes | list = DaftarKategori (editable, ends at the last filled cell) | **Barang**: category | Must be in the Daftar list (compared without case) |
| E | Toko pemilik | yes | list = DaftarToko (CV / Toko kedua) | **Barang**: owning store, a link to **Toko** (exactly one, set once) | Map "CV" and "Toko kedua" to the two Toko rows. CV = the CV, PKP, prices include PPN, its sales and reports its own. Toko kedua = the owner's own store under the personal NPWP, not PKP for now (consultant question 2): wall panels and plafon PVC from non-PKP suppliers. Store details come from job 8. With "CV first", Toko kedua items are loaded but cannot be sold before Mon 1 Feb 2027. **Practice copy, side-by-side run (section 8): every item goes into the one practice store, whatever Toko pemilik says; Toko pemilik is kept for production** |
| F | Satuan dasar | yes | list = DaftarSatuan (editable, ends at the last filled cell) | **Barang**: base unit | Stock and minimum stock are counted in it |
| G | Tebal (mm) | no | decimal 0-200 | **Barang**: thickness | Prompt, note and Petunjuk: 0,8 on Indonesian settings, 0.8 on English settings |
| H | Ukuran lembar | no | text, max 40 (e.g. `122 x 244 cm`) | **Barang**: sheet size | Free text |
| I | Volume per satuan dasar (m3) | no for now (needed for Pembelian, about 10 Jan) | format `0.00000`; custom: number >0 and <10, `ROUND(x,5)=x` | **Barang**: volume per unit (5 decimals) | Store as numeric(…,5). Prompt: 0,05358 on Indonesian settings, 0.05358 on English settings |
| J | Stok minimum | no | `#,##0`; whole >= 0 | **Barang**: minimum stock | Empty means no low-stock warning |
| K | Supplier utama | no | text, max 100 | **Barang**: main supplier (typed name; the importer links it to the Supplier record, designed now, matching the supplier list due Sun 20 Dec) | |
| L | Catatan | no | text | Not imported. Notes for the developer (merges, questions) | Refuse rows whose note contains `CONTOH - hapus` |
| M | Cek (otomatis) | auto | formula | Not imported | |

The Cek messages for Barang, in order. Errors: example row (CONTOH); Kode barang missing, used twice, has a space, longer than 20; Nama missing; Kategori missing or not in the list; Toko pemilik not CV/Toko kedua; Satuan dasar missing or not in the list; Tebal not a number from 0 to 200; Volume not a number; Stok minimum not a whole number of 0 or more; Toqoo ID used on two rows (identical cells); no row in Satuan & Harga yet. Warnings: code or Toqoo ID stored as a number; no Toqoo ID. Cells A and C are also highlighted red when they repeat another row.

## templat-barang.xlsx, sheet `Satuan & Harga` (one row = one selling unit of an item)

| Col | Header | Req | Format / validation | Feeds (data model) | Importer rule |
|---|---|---|---|---|---|
| A | Kode barang | yes | text; custom: must exist in Barang!A | **Satuan jual**: item; **Harga**: item | Key with B |
| B | Satuan jual | yes | list = DaftarSatuan | **Satuan jual**: unit | (Kode barang, Satuan jual) is unique |
| C | Isi (berapa satuan dasar) | yes | whole >= 1 (warning style, so the owner can override) | **Satuan jual**: base units per selling unit | Must be 1 on the base unit's own row. Stored as a decimal (the data model allows decimals) |
| D | Harga Standar | yes | `#,##0`; whole >= 0 | **Harga**: price, tier Standar | Integer rupiah (64-bit). CV items: price including PPN. Toko kedua items: customer price, no PPN while the store is non-PKP |
| E | Harga Tukang | where Toqoo has it | `#,##0`; whole >= 0 | **Harga**: price, tier Tukang | From Toqoo "Harga Jual Minimum" (brief: Tukang = Toqoo's harga minimum, "decided in the mockup, confirm"). Empty: no Harga row, so the app uses Standar |
| F | Harga Langganan | optional now | `#,##0`; whole >= 0 | **Harga**: price, tier Langganan | Not in Toqoo, completed with job 10 (first version Sun 20 Dec, final Sat 26 Dec). Empty: no Harga row, so the app uses Standar and shows it (section 7, item 21). Cek shows `Langganan empty (job 10)` without colour |
| G | Catatan | no | text | Not imported | Refuse rows whose note contains `CONTOH - hapus` |
| H | Nama barang (otomatis) | auto | INDEX/MATCH on Barang | Not imported | |
| I | Satuan dasar (otomatis) | auto | INDEX/MATCH on Barang | Not imported | |
| J | Toko (otomatis) | auto | INDEX/MATCH on Barang!E (ListTokoBarang); `?` if the code is not in Barang | Not imported | Shows the store while prices are entered; job 10 is done per store |
| K | Cek (otomatis) | auto | formula | Not imported | |

Harga's "who changed it and when" is filled by the importer (the owner's account, import time, batch number).

The Cek messages for Satuan & Harga, in order. Errors: example row (CONTOH); Kode barang missing or not in Barang; Satuan jual missing or not in the list; same unit twice for an item; Isi missing, not a number or <= 0; base unit row without Isi 1; Harga Standar missing; a price not a number; a price not whole or negative. Warnings: Tukang or Langganan above Standar; a price below Rp 1,000 (this catches "350.000" typed on English settings); Isi not whole; Isi 1 on a unit that is not the base unit (for example a dus with Isi 1). Reminder without colour: `Langganan empty (job 10)`.

## templat-barang.xlsx, sheet `Daftar`

- A2:A3 Toko pemilik: CV, Toko kedua (locked). These are labels the importer maps to the two **Toko** records. The second store's real name is not chosen yet (job 8).
- B2:B41 Kategori (editable): HPL, Plywood, PVC board, Plafon PVC, Wall panel, Lem, Hardware, Edging & list, Lain-lain. These are taken from the sales mix in the build brief. The named range DaftarKategori ends at the last filled cell.
- C2:C41 Satuan (editable): lembar, keping, batang, dus, kotak, kaleng, set, pcs, meter, roll, sak, kg. These are the brief's units in use plus the units the task asked for. The named range DaftarSatuan ends at the last filled cell.
- E2: "Kategori and Satuan (yellow cells): add new entries directly below the last one, with no empty cell in between, and do not empty a cell in the middle of a list. An entry after an empty cell does not appear in the dropdown."

## templat-pelanggan.xlsx, sheet `Pelanggan` (one row = one customer, shared by both stores)

| Col | Header | Req | Format / validation | Feeds (data model) | Importer rule |
|---|---|---|---|---|---|
| A | Nama | yes | text, 1-100 | **Pelanggan**: name, printed on the nota and the faktur (a company: its legal name) | Not a key. The owner may tidy it. A duplicate name is a yellow warning only |
| B | Telepon | no | text, max 40 | **Pelanggan**: phone | Keep as text. Several numbers separated by "/" |
| C | Alamat | yes for Faktur pajak | text, max 250 | **Pelanggan**: address | |
| D | Jenis | yes | list: Langganan, Tukang, Kontraktor, Internal | **Pelanggan**: type | Internal = the owner's own interior projects |
| E | Orang/Badan | yes | list: Orang pribadi, Badan | **Pelanggan**: person or company | |
| F | Jenis identitas | yes for Faktur pajak or komisi | list: NPWP, NIK, Paspor, Lainnya | **Pelanggan**: identity type | May be empty in the copy sent through the chat (see "For the owner to decide") |
| G | Nomor identitas | yes for Faktur pajak or komisi | text; custom: for NIK/NPWP it must be text, 16 characters, all digits (SUMPRODUCT/MID over DigitPos) | **Pelanggan**: identity number | Keep as text. NIK/NPWP must match `^[0-9]{16}$`. Old 15-digit company NPWP: 0 in front |
| H | Jenis nota biasa | no (empty = Eceran) | list: Eceran, Faktur pajak | **Pelanggan**: usual nota type | Faktur pajak requires a 16-digit NIK/NPWP and an address (section 7, item 6). **Faktur pajak applies to CV notas only. Toko kedua notas carry no PPN while it is not PKP (consultant question 2), so they are always Eceran** |
| I | Terima komisi | no (empty = Tidak) | list: Ya, Tidak | **Pelanggan**: receives commission | Ya requires a 16-digit NIK or NPWP (data model) |
| J | CV - Tingkat harga | no (empty = Standar) | list: Standar, Tukang, Langganan | **Syarat pelanggan per toko** (CV): price tier | |
| K | CV - Tempo boleh | no (empty = Tidak) | list: Ya, Tidak | **Syarat pelanggan per toko** (CV): tempo allowed | |
| L | CV - Limit (Rp) | yes if K = Ya | `#,##0`; whole >= 0 | **Syarat pelanggan per toko** (CV): limit | Blank means no tempo until filled (data model) |
| M | CV - Lama tempo (hari) | yes if K = Ya | whole 1-365 | **Syarat pelanggan per toko** (CV): days | Blank means no tempo until filled |
| N | Toko kedua - Tingkat harga | no | as J | **Syarat pelanggan per toko** (Toko kedua): price tier | Used from Mon 1 Feb 2027 |
| O | Toko kedua - Tempo boleh | no | as K | **Syarat pelanggan per toko** (Toko kedua): tempo allowed | |
| P | Toko kedua - Limit (Rp) | yes if O = Ya | as L | **Syarat pelanggan per toko** (Toko kedua): limit | |
| Q | Toko kedua - Lama tempo (hari) | yes if O = Ya | as M | **Syarat pelanggan per toko** (Toko kedua): days | |
| R | Catatan kasir | no | text, max 200 | **Pelanggan**: note shown on Kasir | Refuse rows whose note contains `CONTOH - hapus` |
| S | Kode pelanggan | yes | text; custom: max 20 chars, no space, unique (COUNTIF on ListKodePelanggan) | **Not a field in section 5.** Proposed: add a unique code to **Pelanggan** | **The key for re-runs of the import.** Trim, compare without case. Pre-filled from Toqoo's customer code if the job-4 export has one (and it fits: max 20 characters, no spaces, unique); otherwise P0001, P0002 and so on. Never changed once imported |
| T | Nama di Toqoo | yes if the customer is in Toqoo | text; custom: max 100, unique (SUMPRODUCT on ListNamaToqoo) | **Not a field in section 5.** Proposed: keep it on **Pelanggan** (or a small mapping record, as "Kode Toqoo" for items) for the Piutang awal load and the sales replay; never printed | Used only to match Toqoo's unpaid notas (Piutang awal) to the customer: trim, compare without case. Must be unique: refuse a duplicate. A Toqoo nota whose customer name matches no row is reported to the owner (job 11). If Toqoo itself has one name for two customers, the owner leaves T empty on both rows and tells me (header note and Petunjuk say so); their unpaid notas then match no row and are assigned with the owner |
| U | Cek (otomatis) | auto | formula | Not imported | |

S and T come after R (Catatan kasir) and before Cek, so the columns the task specified keep their positions.

The importer creates a Syarat pelanggan per toko row for a store only when one of that store's four columns is filled. Otherwise the customer has the defaults in that store: Standar, no tempo.

Copy sent without identity numbers (the owner's choice above): a row with Faktur pajak or Terima komisi = Ya but no 16-digit NIK/NPWP is loaded as Eceran / Tidak and listed in the import report; the owner's own import of the full copy, matched on Kode pelanggan, then sets the numbers, the nota type and the commission flag. Production gets them the same way: the owner imports the full copy there after each load by the pipeline, including the reload of 28 to 30 Dec (section 8), so the numbers never pass through the chat or the pipeline. The customer Petunjuk says "and later on the real system when I tell you".

The Cek messages for Pelanggan, in order. Errors: example row (CONTOH); Nama missing; Kode pelanggan missing, used twice, has a space, longer than 20; Nama di Toqoo used twice; phone stored as a number; Jenis missing or not in the list; Orang/Badan missing or not in the list; Jenis identitas, Jenis nota biasa, Terima komisi, Tingkat harga (either store) or Tempo boleh (either store) not in its list; Limit not a whole number of 0 or more (either store); Lama tempo not a whole number from 1 to 365 (either store); number given without a Jenis identitas; identity stored as a number; NIK/NPWP not 16 digits; Faktur pajak without NIK/NPWP or address; komisi without NIK/NPWP. Warnings: Kode pelanggan stored as a number; tempo Ya without a limit or days (per store); a limit or days filled while Tempo boleh is not Ya (per store); a Badan with a NIK (usually has an NPWP); the same name twice. Cells S and T are also highlighted red when they repeat another row.

## templat-pelanggan.xlsx, sheet `Daftar`

Locked lists for Jenis, Orang/Badan, Jenis identitas, Jenis nota biasa, Ya/Tidak and Tingkat harga. A hidden column H holds the digit positions 1..16 for the NIK/NPWP check (DigitPos).

## Data-model fields these templates do not fill, and where they come from

- **Barang**: DJP goods code (job 12, with the consultant, by Sat 30 Jan). "Active" is set to yes on import.
- **Satuan jual**: DJP unit code (consultant question 19).
- **Harga**: who changed it and when, filled by the importer.
- **Toko**, **Pengaturan pajak**: job 8 (store details) and Pengaturan, not these files.
- **Pelanggan**: commission account and PTKP status (Phase 3; the Petunjuk says they are not asked yet). The built-in customer "Umum" is created by the app (the Petunjuk says not to add it).
- **Stock** (Lapisan stok), Harga Modal, **Piutang awal**: from the count on 31 Dec and from Toqoo's exports (jobs 4 and 11), not from these templates.

Fields the templates add that section 5 does not have: Kode pelanggan (proposed as a unique field on Pelanggan), Nama di Toqoo and ID/Kode SKU Toqoo (import and migration keys).

## Where I departed from the task text, and why

1. Extra columns: a `Catatan` column in Satuan & Harga (so its example rows can carry `CONTOH - hapus`); `Nama barang (otomatis)`, `Satuan dasar (otomatis)` and `Toko (otomatis)` in Satuan & Harga; `Kode pelanggan` and `Nama di Toqoo` in Pelanggan; and a `Cek (otomatis)` column on every data sheet. All come after the specified columns, so the specified columns keep their order and positions.
2. The third example is a glue can (`Lem HPL kaleng 1 kg`, sold per kaleng and per dus of 12) rather than paint. The brief lists glue among the goods sold and does not mention paint.
3. Orang/Badan values are `Orang pribadi` and `Badan` (the tax terms).
4. Isi is "whole >= 1" with a warning, not a stop, so a legitimate odd case can still be entered. Lama tempo is 1-365 days.
5. Units `keping`, `kotak` and `set` were added because the brief lists them as units in use.
6. The prices in the example rows are invented and do not come from the shop's price list. The example customers are `CONTOH Budi Santoso` and `CONTOH CV Maju Bangun`; their Nama di Toqoo values show that Toqoo's spelling may differ from the printed name.
7. Duplicate checks on Toqoo values use SUMPRODUCT instead of COUNTIF (see "Common to both files").
8. The warning "Isi 1, but this is not the base unit" in Satuan & Harga is my addition. The review's text for that sheet's extra tests was cut off; this one catches its test case "dus with Isi 1".

## Verification done (version 2, 6 Dec 2026)

- `verify_templates.py`: reopened both files with openpyxl and listed the sheets, headers, column widths, header fills, number formats (row 2 and row 500), comments, data validations, conditional formats, defined names, the calc flag and the example rows with their cell data types. Output: `test/verify-output-v2.txt`. No validation formula is longer than 255 characters; all validation titles are at most 32 characters and all messages at most 255 (`check-v2/lens.py`).
- `check-v2/formula_sanity.py`: brackets balance in every formula. The longest Cek formula is 2,662 characters with 33 levels of brackets, under Excel's 8,192 characters and 64 levels.
- `test_checks.py` (rewritten for version 2): LibreOffice 24.2.7 recalculated test copies with deliberately good and bad rows. 128 results were compared with the expected message: 35 Barang rows, 27 Satuan & Harga rows, 14 Toko (otomatis) values and 52 Pelanggan rows. All matched (`test/checks-v2-output.txt`). The run covers the examples (all show the CONTOH error), every new message, a new category and unit added directly below the lists (accepted), a category after an empty cell (refused), two 16-digit Toqoo IDs that differ only in the last digit (not called duplicates), a Nama di Toqoo with `*` (no wildcard match), list values typed in lower case (accepted), and real notes that contain the word "contoh" (OK, not example rows).
- `check-v2/perf.py`: 1,200 items, 1,600 selling units and 1,000 customers filled in; LibreOffice loaded, fully recalculated and exported each file in about 2 seconds, and the status counts came out as expected. Excel's speed on the shop PC is not measured.
- `check-v2/uncontoh.py`: with `CONTOH` removed from the example rows, every example shows `OK` (the two plafon unit rows show `Langganan empty (job 10)`), so the examples are red only because they are examples.
- `check-v2/badrows.py`: the review's own bad rows, with the new key column filled, recalculated by LibreOffice (`check-v2/badrows-output.txt`), plus PDF renders of the test copies (`check-v2/lo-pdf/`) showing the red, yellow and no-fill results, the dark blue headers and the red duplicate cells.

## Not confirmed

- **Excel itself was not run** (there is none in this environment). These are expected to work in Excel 2010 and later, but untested: list validations from named ranges, including the INDEX/COUNTA ranges that end at the last filled cell; custom validations and conditional formats that use names pointing to other sheets; and SUMPRODUCT inside a validation formula (Nomor identitas, Nama di Toqoo). The array constants that Excel forbids in validation and conditional-format formulas are avoided on purpose: the DigitPos range is used instead.
- **Whether Excel refuses a typed value that is not in a list** is still untested. Two search results said that a list whose source contains blank cells accepts any typed value; the lists now end at the last filled cell, which should remove that cause, but this is not confirmed. The Cek "not in list" tests stay as the backstop. Recommended: open each file once in the shop's Excel, type a category that is not in the list, a duplicate code, a 15-digit NIK and a price with a dot, and see the refusals.
- What Protected View and phone previews show was not tested; the Petunjuk line covers the case that they show Cek and the status block empty.
- Google Sheets, WPS and Excel on Android/iPad: not tested.
- The 16-digit NPWP rule (a company's 15-digit NPWP plus a leading 0; for a resident person the NIK is the NPWP; PMK 112/PMK.03/2022, in full use since 1 Jan 2024) comes from search-result snippets of DJP and news pages. pajak.go.id could not be opened. The consultant should confirm it (it links to consultant question 20).
- The format of Toqoo's ID/Kode SKU (numeric or not) and whether Toqoo's customer export has a customer code are unknown until the job 4 export arrives. The placeholder examples are `TQ-CONTOH-1` and `CONTOH-P0001`.
- Toqoo "Harga Jual Minimum" = Tukang is from the build brief, marked "decided in the mockup, confirm".
- Row heights on Petunjuk are estimated. They look right in LibreOffice's PDF but were not checked in Excel.
