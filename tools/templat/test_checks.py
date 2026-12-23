#!/usr/bin/env python3
"""Make test copies with good and bad rows; LibreOffice recalculates them and we compare the Cek column.

Version 2 (6 Dec 2026): new columns (Toko (otomatis), Kode pelanggan, Nama di Toqoo), new Cek tests,
example rows counted as to fix, 'Langganan empty (job 10)', list ranges that end at the last filled cell.
Re-check (6 Dec 2026): three rows with the word "contoh" in a real note (expected OK, not an example row).
Version 3 of templat-barang (Sun 6 Dec 2026): sheet Supplier (every Cek message, names with * and ?, names that
differ only in case and spaces, NPWP with dots and dashes or as a number, phone as a number, Tempo limits), the
Barang warning 'Supplier utama not in sheet Supplier' (also in two extra copies whose Supplier sheet holds only
the example rows, or nothing), and the Supplier lines of the Petunjuk status block.
Version 3 review (Sun 6 Dec 2026): every NPWP number red, Telepon number yellow, '  CONTOH' trimmed, Tempo as text,
renamed PPN messages, and three extra copies with an error value in sheet Supplier (in column C, A or E),
where the Barang rows keep their normal messages instead of #N/A.
Version 4 of templat-barang and version 3 of templat-pelanggan (Mon 7 Dec 2026): sheet 'Utang lama' (every Cek message,
names matched to sheet Supplier without case and spaces, duplicates per supplier, dates, Sisa) and sheet 'Piutang awal'
(every Cek message, Nama pelanggan (otomatis), duplicate numbers per store, the 'Belum dicek' reminder, the status lines
and the totals per store); copies whose Cek formulas have TODAY() replaced by 1 Mar 2027, for the checks that only
fire after a load date; copies with 'CONTOH' taken out of the example rows, which must then pass; and the Utang lama
row in the three copies with an error value in sheet Supplier.
Review (Mon 7 Dec 2026): Kode pelanggan with * or ? is not a wildcard (Cek and Nama); a ' CV ' row counts in Total Sisa
CV; CV rows dated 1 Jan 2027 are red; a 2026 row under Toko kedua is red; Utang lama rows marked 'Toko kedua' in
Catatan (the 2027 check and their own status total).
Version 5 of templat-barang and version 4 of templat-pelanggan (Mon 7 Dec 2026, spec rev 3.4): four Barang and six
Satuan & Harga example rows (test rows from 6 and 8); Barang column M 'Boleh dijual pecahan' (empty, Ya/Tidak with
case and spaces, meter with Tidak, meter left empty (yellow since the rev 3.4 review), Ya on lembar, '0,5', '*' and a
number); Isi not whole names Boleh dijual pecahan Ya; Satuan & Harga column G 'Harga modal'
(text, negative, decimal, above Standar, 0, on two rows of one item, on the dus row only) and the Barang reminder
'Harga modal empty (by Thu 31 Dec)' with its status lines; Pelanggan without 'Nama di Toqoo'.
Update 8-9 Dec 2026 (decision 284): Toko kedua follows the CV's dates: Piutang awal rows of Toko kedua dated 1, 2, 3,
15, 31 Jan and 1 Feb 2027 are red (like a CV row), a 2026 row is red with the 'no debts from 2026' message; Utang lama
warns for any 2027 date, also when 'Toko kedua' is in Catatan.
Version 6 of templat-barang (Thu 10 Dec 2026): Barang column N 'Merek' (exactly 40 characters OK, 41 red, spaces only OK,
a long brand wins over the duplicate Toqoo ID message) and Cek moved to column O; the status block still counts it.
Version 7 of templat-barang (Fri 11 Dec 2026): Barang column O 'Kembaran' (no Cek rule: a code, spaces only and the item's
own code all stay OK), Cek moved to column P; headers N, O, P and the status block (which counts column P) are checked.
Spec rev 3.56 (Wed 23 Dec 2026): a price of 0 is red in Harga Standar, Tukang and Langganan (Harga modal 0 stays allowed).
Usage: python3 test_checks.py [folder with the two templates, default: docs/templat]
       (writes test copies and CSVs to tools/templat/test/checks-v2/, which git ignores)
"""
import csv
import datetime
import os
import subprocess
import sys

from openpyxl import load_workbook

BASE = os.path.dirname(os.path.abspath(__file__))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(BASE, "..", "..", "docs", "templat")
TEST = os.path.join(BASE, "test", "checks-v2")
os.makedirs(TEST, exist_ok=True)
PROFILE = "file://" + os.path.join(BASE, "test", "lo-profile")

# ---------------------------------------------------------------- barang (rows from 6; examples are rows 2-5)
B_START = 6  # templat-barang version 5: four example rows in Barang (a meter item added)
S_START = 8  # ... and six in Satuan & Harga
MODAL = "Harga modal empty (by Thu 31 Dec)"
MODAL_TWICE = "Harga modal on two rows of this item: keep one"
MODAL_BAD = "Harga modal must be whole rupiah, 0 or more"
MODAL_HIGH = "Check: Harga modal above Harga Standar"
HARGA_BAD = "Price must be whole rupiah, 1 or more (0 is not a price)"
PECAHAN_BAD = "Boleh dijual pecahan must be Ya or Tidak"
PECAHAN_METER = "Check: meter item not sold in fractions (Tidak)"
PECAHAN_YA = "Check: sold in fractions, but the base unit is not meter"
PECAHAN_KOSONG = "Check: meter item, Boleh dijual pecahan empty (type Ya)"
MEREK_LONG = "Merek longer than 40 characters"
B_ROWS = [  # (values A..N, expected Cek)
    (dict(A="T-DUP", B="Dup one", C="X1", D="HPL", E="CV", F="lembar"), "Kode barang used twice (dobel)"),
    (dict(A="t-dup", B="Dup two", C="X2", D="HPL", E="CV", F="lembar"), "Kode barang used twice (dobel)"),
    (dict(A="T 1", B="Space", C="X3", D="HPL", E="CV", F="lembar"), "Kode barang has a space"),
    (dict(A="T-ABCDEFGHIJKLMNOPQRS", B="Long", C="X4", D="HPL", E="CV", F="lembar"),
     "Kode barang longer than 20 characters"),
    (dict(A="T-NONAME", C="X5", D="HPL", E="CV", F="lembar"), "Nama barang missing"),
    (dict(A="T-NOKAT", B="No kategori", C="X6", E="CV", F="lembar"), "Kategori missing"),
    (dict(A="T-BADKAT", B="Bad kategori", C="X7", D="Foo", E="CV", F="lembar"), "Kategori not in list (Daftar)"),
    (dict(A="T-NOTOKO", B="No toko", C="X8", D="HPL", F="lembar"), "Toko pemilik must be CV or Toko kedua"),
    (dict(A="T-BADTOKO", B="Bad toko", C="X9", D="HPL", E="Toko 3", F="lembar"),
     "Toko pemilik must be CV or Toko kedua"),
    (dict(A="T-NOSAT", B="No satuan", C="X10", D="HPL", E="CV"), "Satuan dasar missing"),
    (dict(A="T-BADSAT", B="Bad satuan", C="X11", D="HPL", E="CV", F="ton"), "Satuan dasar not in list (Daftar)"),
    (dict(A="T-VOL", B="Bad volume", C="X12", D="HPL", E="CV", F="lembar", I="abc"), "Volume must be a number"),
    (dict(A="T-NOUNIT", B="No unit row", C="X13", D="HPL", E="CV", F="lembar"), "No row in Satuan & Harga yet"),
    (dict(A="T-NOTQ", B="No Toqoo", D="HPL", E="Toko kedua", F="lembar"), "Check: no Toqoo ID (new item?)"),
    (dict(L="only a note"), "Kode barang missing (wajib)"),
    (dict(A="T-OK", B="Good item", C="X14", D="Plafon PVC", E="Toko kedua", F="batang", I=0.0064, J=5), "OK"),
    (dict(A="T-BASE", B="Base unit test", C="X15", D="HPL", E="CV", F="lembar"), "OK"),
    (dict(A=1001, B="Numeric code", C="X16", D="HPL", E="CV", F="lembar"),
     "Check: code or Toqoo ID stored as a number (leading 0 lost?)"),
    # new in version 2
    (dict(A="T-TEBAL", B="Tebal teks", C="X17", D="HPL", E="CV", F="lembar", G="18mm"), "Tebal must be a number of mm"),
    (dict(A="T-TEBAL2", B="Tebal 300", C="X18", D="HPL", E="CV", F="lembar", G=300), "Tebal must be a number of mm"),
    (dict(A="T-STOK", B="Stok teks", C="X19", D="HPL", E="CV", F="lembar", J="10 lbr"),
     "Stok minimum must be a whole number"),
    (dict(A="T-STOK2", B="Stok negatif", C="X20", D="HPL", E="CV", F="lembar", J=-5),
     "Stok minimum must be a whole number"),
    (dict(A="T-STOK3", B="Stok pecahan", C="X21", D="HPL", E="CV", F="lembar", J=2.5),
     "Stok minimum must be a whole number"),
    (dict(A="T-TQDUP1", B="Toqoo dobel 1", C="TQ-9", D="HPL", E="CV", F="lembar"), "Toqoo ID used on two rows"),
    (dict(A="T-TQDUP2", B="Toqoo dobel 2", C="tq-9", D="HPL", E="CV", F="lembar"), "Toqoo ID used on two rows"),
    (dict(A="T-TQLONG1", B="Long numeric ID 1", C="8991234567890123", D="HPL", E="CV", F="lembar"), "OK"),
    (dict(A="T-TQLONG2", B="Long numeric ID 2", C="8991234567890124", D="HPL", E="CV", F="lembar"), "OK"),
    (dict(A="T-TQNUM", B="Toqoo ID as number", C=12345, D="HPL", E="CV", F="lembar"),
     "Check: code or Toqoo ID stored as a number (leading 0 lost?)"),
    (dict(A="CONTOH-X", B="Typed over an example", C="X22", D="HPL", E="CV", F="lembar"),
     "Example row (CONTOH): delete the whole row"),
    (dict(A="T-NOTE", B="Example note left", C="X23", D="HPL", E="CV", F="lembar", L="CONTOH - hapus"),
     "Example row (CONTOH): delete the whole row"),
    (dict(A="T-NEWKAT", B="New category below the list", C="X24", D="Kayu solid", E="CV", F="lembar"), "OK"),
    (dict(A="T-GAPKAT", B="Category after a gap", C="X25", D="Setelah celah", E="CV", F="lembar"),
     "Kategori not in list (Daftar)"),
    (dict(A="T-NEWSAT", B="New unit below the list", C="X26", D="HPL", E="CV", F="ikat"), "OK"),
    (dict(A="T-DEC", B="Decimal tebal", C="X27", D="HPL", E="CV", F="lembar", G=0.8, I=0.05358, J=0), "OK"),
    # re-check: 'contoh' in a real note ('for example' / 'sample') is not the example marker
    (dict(A="T-NOTECONTOH", B="Note with contoh", C="X28", D="HPL", E="CV", F="lembar",
          L="Toqoo punya dua nama, contoh: PLY 9 dan PLYWOOD 9"), "OK"),
    # version 3: Supplier utama compared with sheet Supplier (trimmed, without case, no wildcards, examples excluded)
    (dict(A="T-SUP1", B="Supplier present", C="X29", D="HPL", E="CV", F="lembar", K="T Sup OK"), "OK"),
    (dict(A="T-SUP2", B="Supplier other case and spaces", C="X30", D="HPL", E="CV", F="lembar", K="  t SUP ok "),
     "OK"),
    (dict(A="T-SUP3", B="Supplier absent", C="X31", D="HPL", E="CV", F="lembar", K="PT Tidak Ada"),
     "Check: Supplier utama not in sheet Supplier"),
    (dict(A="T-SUP4", B="Supplier only as an example row", C="X32", D="HPL", E="CV", F="lembar",
          K="CONTOH PT Bahan Interior"), "Check: Supplier utama not in sheet Supplier"),
    (dict(A="T-SUP5", B="Supplier absent and no Toqoo ID", D="HPL", E="CV", F="lembar", K="PT Tidak Ada"),
     "Check: Supplier utama not in sheet Supplier"),
    (dict(A="T-SUP6", B="Supplier with a star", C="X33", D="HPL", E="CV", F="lembar", K="T Sup O*"),
     "Check: Supplier utama not in sheet Supplier"),
    (dict(A="T-SUP7", B="Supplier with a star, present", C="X34", D="HPL", E="CV", F="lembar", K="T Sup*"), "OK"),
    (dict(A="T-SUP8", B="Supplier only as an example with spaces", C="X35", D="HPL", E="CV", F="lembar",
          K="  CONTOH PT Spaces"), "Check: Supplier utama not in sheet Supplier"),
    # version 5: Boleh dijual pecahan (column M) and the Harga modal reminder
    (dict(A="T-MTR1", B="Meter, pecahan empty", C="X60", D="Edging & list", E="CV", F="meter"), PECAHAN_KOSONG),
    (dict(A="T-MTR2", B="Meter, pecahan Tidak", C="X61", D="Edging & list", E="CV", F="meter", M="Tidak"),
     PECAHAN_METER),
    (dict(A="T-MTR3", B="Meter, pecahan ya with spaces", C="X62", D="Edging & list", E="CV", F="meter", M=" ya "),
     "OK"),
    (dict(A="T-PCYA", B="Lembar, pecahan Ya", C="X63", D="HPL", E="CV", F="lembar", M="Ya"), PECAHAN_YA),
    (dict(A="T-PCTIDAK", B="Lembar, pecahan Tidak", C="X64", D="HPL", E="CV", F="lembar", M="Tidak"), "OK"),
    (dict(A="T-PCBAD", B="Pecahan 0,5", C="X65", D="HPL", E="CV", F="meter", M="0,5"), PECAHAN_BAD),
    (dict(A="T-PCSTAR", B="Pecahan star", C="X66", D="HPL", E="CV", F="meter", M="*"), PECAHAN_BAD),
    (dict(A="T-PCNUM", B="Pecahan 1", C="X67", D="HPL", E="CV", F="meter", M=1), PECAHAN_BAD),
    (dict(A="T-NOMODAL", B="No Harga modal on its unit row", C="X68", D="HPL", E="CV", F="lembar"), MODAL),
    (dict(A="T-NOMODAL2", B="No Harga modal, no Toqoo ID", D="HPL", E="CV", F="lembar"),
     "Check: no Toqoo ID (new item?)"),
    (dict(A="T-MB1", B="Harga modal text", C="X70", D="HPL", E="CV", F="lembar"), "OK"),
    (dict(A="T-MB2", B="Harga modal negative", C="X71", D="HPL", E="CV", F="lembar"), "OK"),
    (dict(A="T-MB3", B="Harga modal decimal", C="X72", D="HPL", E="CV", F="lembar"), "OK"),
    (dict(A="T-MB4", B="Harga modal above Standar", C="X73", D="HPL", E="CV", F="lembar"), "OK"),
    (dict(A="T-MB5", B="Harga modal 0", C="X74", D="HPL", E="CV", F="lembar"), "OK"),
    (dict(A="T-MB6", B="Harga modal on two rows", C="X75", D="HPL", E="CV", F="lembar"), "OK"),
    (dict(A="T-MB7", B="Harga modal on the dus row only", C="X76", D="HPL", E="CV", F="lembar"), "OK"),
    # version 6: Merek (column N), max 40 characters; Cek moved to column O
    (dict(A="T-MRK1", B="Merek given", C="X80", D="HPL", E="CV", F="lembar", N="Nusa Laminate"), "OK"),
    (dict(A="T-MRK2", B="Merek exactly 40", C="X81", D="HPL", E="CV", F="lembar", N="M" * 40), "OK"),
    (dict(A="T-MRK3", B="Merek 41", C="X82", D="HPL", E="CV", F="lembar", N="M" * 41), MEREK_LONG),
    (dict(A="T-MRK4", B="Merek only spaces", C="X83", D="HPL", E="CV", F="lembar", N="   "), "OK"),
    # version 7: Kembaran (column O), optional, no Cek rule; Cek moved to column P
    (dict(A="T-KMB1-P", B="Kembaran given", C="X84", D="HPL", E="Toko kedua", F="lembar", O="T-KMB1"), "OK"),
    (dict(A="T-KMB2", B="Kembaran only spaces", C="X85", D="HPL", E="CV", F="lembar", O="   "), "OK"),
    (dict(A="T-KMB3", B="Kembaran same as own code", C="X86", D="HPL", E="CV", F="lembar", O="T-KMB3"), "OK"),
    (dict(A="T-KMB4", B="Kembaran and a long Merek", C="X87", D="HPL", E="CV", F="lembar", N="M" * 41, O="T-X"),
     MEREK_LONG),
    (dict(A="T-MRK5", B="Merek 41 and a Toqoo ID twice", C="TQ-9", D="HPL", E="CV", F="lembar", N="M" * 41),
     MEREK_LONG),
]
# Daftar additions: 'Kayu solid' directly below the last category (B11), 'Setelah celah' after a gap (B13),
# 'ikat' directly below the last unit (C14)
DAFTAR_ADD = {"B11": "Kayu solid", "B13": "Setelah celah", "C14": "ikat"}

S_ROWS = [  # (values A..H, expected Cek, expected Toko (otomatis) or None); G = Harga modal, H = Catatan
    (dict(A="T-DUP", B="lembar", C=1, D=1000, F=1000), "Same unit twice for this item", "CV"),
    (dict(A="t-dup", B="lembar", C=1, D=1000, F=1000), "Same unit twice for this item", "CV"),
    (dict(A="T-OK", B="batang", C=1, D=25000, E=24000, F=23000, G=20000), "OK", "Toko kedua"),
    (dict(A="T-OK", B="dus", C=15, D=360000, E=345000, F=330000), "OK", "Toko kedua"),
    (dict(A="NOPE", B="dus", C=1, D=1000), "Kode barang not in sheet Barang", "?"),
    (dict(A="T-OK", C=1, D=1000), "Satuan jual missing", "Toko kedua"),
    (dict(A="T-OK", B="ton", C=1, D=1000), "Satuan jual not in list (Daftar)", None),
    (dict(A="T-OK", B="kotak", C=10, D=1000), "Same unit twice for this item", None),
    (dict(A="T-OK", B="kotak", C=10, D=1000), "Same unit twice for this item", None),
    (dict(A="T-NOTQ", B="set", D=1000), "Isi missing", "Toko kedua"),
    (dict(A="T-VOL", B="set", C="dua", D=1000), "Isi must be a number", None),
    (dict(A="T-OK", B="roll", C=0, D=1000), "Isi must be above 0", None),
    (dict(A="T-BASE", B="lembar", C=2, D=1000, F=1000, G=500), "Base unit row must have Isi 1", "CV"),
    (dict(A="T-OK", B="pcs", C=1, F=1000), "Harga Standar missing", None),
    (dict(A="T-OK", B="meter", C=1, D="350.000", F=1000), "Price must be a number (digits only)", None),
    (dict(A="T-OK", B="sak", C=1, D=350000.5, F=1000), HARGA_BAD, None),
    (dict(A="T-OK", B="kg", C=1, D=5000, E=-1, F=1000), HARGA_BAD, None),
    # spec rev 3.56: 0 is not a price, in any of the three columns (an empty Tukang or Langganan stays fine)
    (dict(A="T-NOMODAL", B="dus", C=10, D=0, E=4000, F=4000), HARGA_BAD, "CV"),
    (dict(A="T-NOMODAL", B="kotak", C=10, D=50000, E=0, F=40000), HARGA_BAD, "CV"),
    (dict(A="T-NOMODAL", B="roll", C=10, D=50000, F=0), HARGA_BAD, "CV"),
    (dict(A="T-NOMODAL", B="sak", C=10, D=50000, F=40000), "OK", "CV"),
    (dict(A="T-OK", B="keping", C=1, D=5000, E=6000, F=4000), "Check: Tukang or Langganan above Standar", None),
    (dict(A="T-OK", B="kaleng", C=1, D=350, E=300, F=300), "Check: a price below Rp 1,000", None),
    (dict(A="T-OK", B="lembar", C=2.5, D=5000, E=4000, F=4000), "Check: Isi is not a whole number (needs Boleh dijual pecahan Ya)", None),
    (dict(A="T-NOTQ", B="dus", C=10, D=5000), "Langganan empty (job 10)", "Toko kedua"),
    (dict(A=1001, B="lembar", C=1, D=1000, F=1000), "OK", "CV"),
    # new in version 2
    (dict(A="T-NOTQ", B="lembar", C=1, D=5000, H="CONTOH - hapus"), "Example row (CONTOH): delete the whole row", None),
    (dict(A="CONTOH-PLY18", B="pcs", C=1, D=5000), "Example row (CONTOH): delete the whole row", "CV"),
    (dict(A="T-NOTOKO", B="lembar", C=1, D=1000, F=1000), "OK", ""),
    (dict(A="T-OK", B="set", C=1, D=50000, F=40000), "Check: Isi 1, but this is not the base unit", "Toko kedua"),
    # re-check: 'contoh' in a real note is not the example marker
    (dict(A="T-NOTECONTOH", B="dus", C=10, D=50000, F=40000, H="harga lama, contoh dari Toqoo"), "OK", "CV"),
    # version 5: Harga modal (column G)
    (dict(A="T-NOMODAL", B="lembar", C=1, D=5000, F=4000), "OK", "CV"),
    (dict(A="T-NOMODAL2", B="lembar", C=1, D=5000, F=4000), "OK", "CV"),
    (dict(A="T-MB1", B="lembar", C=1, D=5000, F=4000, G="abc"), MODAL_BAD, "CV"),
    (dict(A="T-MB2", B="lembar", C=1, D=5000, F=4000, G=-1), MODAL_BAD, None),
    (dict(A="T-MB3", B="lembar", C=1, D=5000, F=4000, G=10.5), MODAL_BAD, None),
    (dict(A="T-MB4", B="lembar", C=1, D=5000, F=4000, G=6000), MODAL_HIGH, None),
    (dict(A="T-MB5", B="lembar", C=1, D=5000, F=4000, G=0), "OK", None),
    (dict(A="T-MB6", B="lembar", C=1, D=5000, F=4000, G=4000), MODAL_TWICE, None),
    (dict(A="T-MB6", B="dus", C=10, D=50000, F=40000, G=40000), MODAL_TWICE, None),
    (dict(A="T-MB7", B="lembar", C=1, D=5000, F=4000), "OK", None),
    (dict(A="T-MB7", B="dus", C=10, D=50000, F=40000, G=40000), "OK", None),
    (dict(A="T-MTR1", B="meter", C=1, D=3500, F=3000, G=2500), "OK", "CV"),
]
# every Barang test item that should not show 'No row in Satuan & Harga yet' needs one unit row
# (with a Harga modal, so they do not show the Harga modal reminder)
HAS_UNIT = {"T-NOUNIT", "T-DUP", "t-dup", "T-OK", "T-BASE", 1001, "T-NOTQ", "T-VOL", "T-NOTOKO", "T-NOMODAL",
            "T-NOMODAL2", "T-MTR1", "T-MB1", "T-MB2", "T-MB3", "T-MB4", "T-MB5", "T-MB6", "T-MB7"}
NEED_UNIT = [v["A"] for v, _ in B_ROWS if v.get("A") is not None and v.get("A") not in HAS_UNIT]
for code in NEED_UNIT:
    S_ROWS.append((dict(A=code, B="lembar", C=1, D=1000, F=1000, G=500), None, None))
for code in ("T 1", "T-ABCDEFGHIJKLMNOPQRS", "T-NONAME", "T-NOKAT", "T-BADKAT", "T-BADTOKO", "T-NOSAT", "T-BADSAT"):
    assert code in NEED_UNIT

# ---------------------------------------------------------------- supplier (rows from 5; examples are rows 2-4)
EXAMPLE = "Example row (CONTOH): delete the whole row"
EXAMPLE_NOTE_TEXT = "CONTOH - hapus"
NUMBER = "Check: Telepon stored as a number (leading 0 lost?)"
NPWP_NUM = "NPWP stored as a number: retype it as text"
NPWP_BAD = "NPWP must be 15 or 16 digits"
TEMPO_BAD = "Tempo must be whole days from 0 to 365"
TEMPO_TEXT = "Tempo must be a number: retype it"
ERROR_MSG = "Error value (#N/A ...) in this row or in column A: retype it"
SUP_MSG = "Check: Supplier utama not in sheet Supplier"
U_ROWS = [  # (values A..I, expected Cek)
    (dict(A="T Sup OK", B="01.234.567.8-901.000", C="Ya", D="Jl. Uji 1", E="081200001111", F=30, G="Tidak",
          H="Tidak"), "OK"),
    (dict(A="T Sup Dup", C="Tidak"), "Nama supplier used twice (dobel)"),
    (dict(A="  t sup DUP ", C="Tidak"), "Nama supplier used twice (dobel)"),
    (dict(I="only a note"), "Nama supplier missing (wajib)"),
    (dict(A="   ", B="0012345678901000", C="Ya"), "Nama supplier missing (wajib)"),
    (dict(A="T " + "x" * 99), "Nama supplier longer than 100 characters"),
    (dict(A="T " + "y" * 98), "OK"),
    (dict(A="T npwp 14", B="12.345.678.9-012.34", C="Ya"), NPWP_BAD),
    (dict(A="T npwp 17", B="00123456789010001", C="Ya"), NPWP_BAD),
    (dict(A="T npwp letter", B="01.234.567.8-901.00A", C="Ya"), NPWP_BAD),
    (dict(A="T npwp slash", B="01/234/567/8/901/000", C="Ya"), NPWP_BAD),
    (dict(A="T npwp num16", B=3201234567890123, C="Ya"), NPWP_NUM),
    (dict(A="T npwp num15", B=212345678901000, C="Ya"), NPWP_NUM),
    (dict(A="T npwp num14", B=12345678901000, C="Ya"), NPWP_NUM),  # 01.234.567.8-901.000 pasted as a number
    (dict(A="T npwp decimal", B=1234567890.12345, C="Ya"), NPWP_NUM),
    (dict(A="T phone num", E=81234567890), NUMBER),
    (dict(A="T PKP Y", C="Y"), "PKP must be Ya or Tidak"),
    (dict(A="T PPN yes", G="Yes"), "Harga sudah termasuk PPN must be Ya or Tidak"),
    (dict(A="T eksp iya", H="iya"), "Ekspedisi must be Ya or Tidak"),
    (dict(A="T eksp star", H="*"), "Ekspedisi must be Ya or Tidak"),
    (dict(A="T tempo 366", F=366), TEMPO_BAD),
    (dict(A="T tempo 2.5", F=2.5), TEMPO_BAD),
    (dict(A="T tempo text", F="30 hari"), TEMPO_TEXT),
    (dict(A="T tempo text 30", F="30"), TEMPO_TEXT),  # pasted as text: the cell shows 30
    (dict(A="T tempo neg", F=-1), TEMPO_BAD),
    (dict(A="T tempo 0", F=0), "OK"),
    (dict(A="T tempo 365", F=365), "OK"),
    (dict(A="T PKP no NPWP", C="Ya"), "Check: PKP is Ya but NPWP is empty"),
    (dict(A="T PPN not PKP", C="Tidak", G="Ya"), "Check: Harga sudah termasuk PPN is Ya but PKP is Tidak"),
    (dict(A="T Sup*", C="Tidak"), "OK"),
    (dict(A="T Sup?", C="Tidak"), "OK"),
    (dict(A="T Supa", C="Tidak"), "OK"),  # COUNTIF would match 'T Sup*' and 'T Sup?' to this name
    (dict(A="T npwp 16 text", B="0012345678901000", C="Ya", G="Ya"), "OK"),
    (dict(A="T npwp spaces", B="0012 3456 7890 1000", C="ya", G="tidak", H=" Tidak "), "OK"),
    (dict(A="T ekspedisi", F=14, H="Ya"), "OK"),
    (dict(A="T note contoh", I="contoh harga dari sales"), "OK"),
    (dict(A="CONTOH Typed over", C="Ya", B="0012345678901000"), EXAMPLE),
    (dict(A="T note marker", I="contoh - hapus"), EXAMPLE),
    (dict(A="  CONTOH PT Spaces"), EXAMPLE),  # the example test trims, as the importer does
]

# Barang rows checked again in copies whose sheet Supplier holds only the example rows, or nothing:
# no 'Supplier utama' warning while there is no real supplier yet
V_ROWS = [
    (dict(A="T-SUPX", B="Supplier list not sent yet", C="X40", D="HPL", E="CV", F="lembar", K="PT Belum Ada"), "OK"),
    (dict(A="T-SUPY", B="Example supplier named", C="X41", D="HPL", E="CV", F="lembar",
          K="CONTOH PT Bahan Interior"), "OK"),
]
V_UNITS = [(dict(A=v["A"], B="lembar", C=1, D=1000, F=1000, G=500), None) for v, _ in V_ROWS]

# Copies with an error value in sheet Supplier (#N/A typed into a General cell, or =NA() pasted from a lookup).
# The Barang rows must keep their normal messages, not #N/A, also with Supplier utama empty.
E_SUP = [dict(A="T Err Real", C="Ya", B="0012345678901000")]
E_ROWS = [  # (values A..L, expected with the error in Supplier C6, expected with =NA() in Supplier A6)
    (dict(A="T-ERR1", B="K empty", C="X50", D="HPL", E="CV", F="lembar"), "OK", "OK"),
    (dict(A="T-ERR2", B="K empty, no Toqoo ID", D="HPL", E="CV", F="lembar"), "Check: no Toqoo ID (new item?)",
     "Check: no Toqoo ID (new item?)"),
    (dict(A="T-ERR3", B="K present", C="X51", D="HPL", E="CV", F="lembar", K="t err real"), "OK", "OK"),
    # with column A broken the names cannot be compared, so no Supplier utama warning (sheet Supplier shows red)
    (dict(A="T-ERR4", B="K absent", C="X52", D="HPL", E="CV", F="lembar", K="PT Tidak Ada"), SUP_MSG, "OK"),
]
E_UNITS = [(dict(A=v["A"], B="lembar", C=1, D=1000, F=1000, G=500), None) for v, *_ in E_ROWS]
# one Utang lama row in the same copies: with =NA() in Supplier A6 the names cannot be compared (error message)
E_UTANG = [(dict(A="t err real", B="E-1", C=datetime.date(2026, 11, 2), E=5000), "OK", None)]
UTANG_ERR = "Error value (#N/A ...) in this row or in sheet Supplier: retype it"

D = datetime.date
# ---------------------------------------------------------------- utang lama (rows from 4; examples are rows 2-3)
L_ROWS = [  # (values A..F, expected Cek); supplier names come from U_ROWS (sheet Supplier of the same copy)
    (dict(A="T Sup OK", B="INV-1", C=D(2026, 11, 15), D=D(2026, 12, 15), E=2500000), "OK"),
    (dict(A="  t sup OK ", B="INV-2", C=D(2026, 11, 1), E=1000), "OK"),  # case and spaces do not matter
    (dict(F="only a note"), "Supplier missing (wajib)"),
    (dict(A="PT Tidak Ada", B="X-1", C=D(2026, 11, 1), E=5000), "Supplier not in sheet Supplier (add it there first)"),
    (dict(A="CONTOH PT Bahan Interior", B="X-2", C=D(2026, 11, 1), E=5000), "Example row (CONTOH): delete the whole row"),
    (dict(A="T Sup OK", B="X-3", C=D(2026, 11, 1), E=5000, F="contoh - hapus"), "Example row (CONTOH): delete the whole row"),
    (dict(A="T Supa", B="D-1", C=D(2026, 11, 1), E=5000), "Same supplier and Nomor nota twice (dobel)"),
    (dict(A="t supa", B=" D-1 ", C=D(2026, 11, 2), E=6000), "Same supplier and Nomor nota twice (dobel)"),
    (dict(A="T Sup*", B="D-1", C=D(2026, 11, 1), E=5000), "OK"),  # same number, other supplier; '*' is no wildcard
    (dict(A="T Sup OK", C=D(2026, 11, 1), E=1000), "Nomor nota supplier missing (wajib)"),
    (dict(A="T Sup OK", B="N" * 41, C=D(2026, 11, 1), E=1000), "Nomor nota supplier longer than 40 characters"),
    (dict(A="T Sup OK", B="N" * 40, C=D(2026, 11, 1), E=1000), "OK"),
    (dict(A="T Sup OK", B="N-NODATE", E=5000), "Tanggal missing (wajib)"),
    (dict(A="T Sup OK", B="N-TEXTDATE", C="15/11/2026", E=5000), "Tanggal must be a date (2010 or later)"),
    (dict(A="T Sup OK", B="N-OLD", C=D(2009, 12, 31), E=5000), "Tanggal must be a date (2010 or later)"),
    (dict(A="T Sup OK", B="N-FUT", C=D(2030, 1, 1), E=5000), "Tanggal is in the future"),
    (dict(A="T Sup OK", B="N-JT", C=D(2026, 11, 15), D="bulan depan", E=5000), "Jatuh tempo must be a date"),
    (dict(A="T Sup OK", B="N-JT2", C=D(2026, 11, 15), D=D(2026, 11, 1), E=5000), "Jatuh tempo before Tanggal"),
    (dict(A="T Sup OK", B="N-JT3", C=D(2026, 11, 15), D=D(2026, 11, 15), E=5000), "OK"),
    (dict(A="T Sup OK", B="N-NOSISA", C=D(2026, 11, 1)), "Sisa missing (wajib)"),
    (dict(A="T Sup OK", B="N-SISATEXT", C=D(2026, 11, 1), E="2.500.000"), "Sisa must be a number (digits only)"),
    (dict(A="T Sup OK", B="N-SISADEC", C=D(2026, 11, 1), E=2500.5), "Sisa must be whole rupiah, above 0"),
    (dict(A="T Sup OK", B="N-SISA0", C=D(2026, 11, 1), E=0), "Sisa must be whole rupiah, above 0"),
    (dict(A="T Sup OK", B="N-SISANEG", C=D(2026, 11, 1), E=-5), "Sisa must be whole rupiah, above 0"),
    (dict(A="T Sup OK", B=12345, C=D(2026, 11, 1), E=5000), "Check: Nomor nota stored as a number (leading 0 lost?)"),
    (dict(A="T Sup OK", B="N-SMALL", C=D(2026, 11, 1), E=500), "Check: Sisa below Rp 1,000"),
    (dict(A="T Sup OK", B="N-NOTE", C=D(2026, 11, 1), E=5000, F="contoh: sudah dicicil"), "OK"),
    (dict(A="T Sup OK", B="TK-1", C=D(2026, 12, 5), E=7000, F="Toko kedua"), "OK"),  # store 2's goods
    (dict(A="T Sup OK", B="TK-2", C=D(2026, 12, 6), E=3000, F="plafon, toko KEDUA"), "OK"),  # any case, inside text
]
# checks that only fire in 2027, run in a copy whose Cek formulas read 1 Mar 2027 instead of TODAY()
U2027 = "Check: Tanggal in 2027 (purchases from 2027, of both stores, are entered in the app)"
L_LATER = [
    (dict(A="T Sup OK", B="L-2027", C=D(2027, 1, 10), E=5000), U2027),
    (dict(A="T Sup OK", B="L-2026", C=D(2026, 12, 31), E=5000), "OK"),
    # decision 284: store 2 buys in the app from its load on 1 Jan like the CV, so 'Toko kedua' in Catatan no longer
    # excuses a 2027 date (any date in 2027 warns); a 31 Dec 2026 row marked Toko kedua is a normal old debt
    (dict(A="T Sup OK", B="L-TK1", C=D(2027, 1, 10), E=5000, F="Toko kedua"), U2027),
    (dict(A="T Sup OK", B="L-TK2", C=D(2027, 1, 2), E=5000, F="toko kedua"), U2027),
    (dict(A="T Sup OK", B="L-TK3", C=D(2027, 2, 1), E=5000, F="Toko kedua"), U2027),
    (dict(A="T Sup OK", B="L-TK4", C=D(2026, 12, 31), E=5000, F="Toko kedua"), "OK"),
]

# ---------------------------------------------------------------- piutang awal (rows from 5; examples are rows 2-4)
BELUM = "Belum dicek dengan pelanggan"
TK2026 = ("Toko kedua has no debts from 2026 (the load ignores this row): delete it, "
          "or write it under CV if it is a CV debt")
TK2027 = "Toko kedua: Tanggal jual in 2027 (sales from 1 Jan 2027 are notas in the app)"
A_ROWS = [  # (values A..I, expected Cek, expected Nama pelanggan (otomatis) or None); codes come from P_ROWS
    (dict(A="P0123", C="CV", D="Nota 0457", E=D(2026, 11, 14), F=D(2026, 12, 14), G=2500000, H="Ya"), "OK",
     "T ok paspor"),
    (dict(A="p0124", C="cv", E=D(2026, 10, 1), G=1500000, H="ya"), "OK", "T ok npwp"),  # list values in any case
    (dict(A="P0123", C="CV", D="Buku hal. 12", E=D(2026, 12, 2), G=750000), BELUM, None),  # empty = Belum
    (dict(A="P0123", C="CV", E=D(2026, 9, 1), G=12000000, H="Belum"), BELUM, None),
    (dict(I="only a note"), "Kode pelanggan missing (wajib)", ""),
    (dict(A="P9999", C="CV", E=D(2026, 11, 1), G=1000), "Kode pelanggan not in sheet Pelanggan", "?"),
    (dict(A="CONTOH-P0001", C="CV", E=D(2026, 11, 1), G=1000), "Example row (CONTOH): delete the whole row", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 1), G=1000, I="contoh - hapus"), "Example row (CONTOH): delete the whole row",
     None),
    (dict(A="P0124", E=D(2026, 11, 1), G=5000), "Toko missing (wajib)", None),
    (dict(A="P0124", C="Toko 3", E=D(2026, 11, 1), G=5000), "Toko must be CV or Toko kedua", None),
    (dict(A="P0124", C="CV", D="N" * 41, E=D(2026, 11, 1), G=5000), "Nomor nota / catatan longer than 40 characters",
     None),
    (dict(A="P0124", C="CV", D="awal-P0124-1", E=D(2026, 11, 1), G=5000),
     "Nomor nota must not start with AWAL- (the app makes those)", None),
    (dict(A="P0124", C="CV", D="NOTA-DUP", E=D(2026, 11, 1), G=5000, H="Ya"), "Nomor nota used twice in one store (dobel)",
     None),
    (dict(A="P0123", C="CV", D=" nota-dup ", E=D(2026, 11, 2), G=6000, H="Ya"),
     "Nomor nota used twice in one store (dobel)", None),
    # the same number in the other store is no duplicate (this row only gets the 2026 warning)
    (dict(A="P0124", C="Toko kedua", D="NOTA-DUP", E=D(2026, 12, 1), G=5000, H="Ya"), TK2026, None),
    (dict(A="P0124", C="CV", G=5000), "Tanggal jual missing (wajib)", None),
    (dict(A="P0124", C="CV", E="14/11/2026", G=5000), "Tanggal jual must be a date (2010 or later)", None),
    (dict(A="P0124", C="CV", E=D(2009, 1, 1), G=5000), "Tanggal jual must be a date (2010 or later)", None),
    (dict(A="P0124", C="CV", E=D(2030, 1, 1), G=5000), "Tanggal jual is in the future", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 1), F="besok", G=5000), "Jatuh tempo must be a date", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 1), F=D(2026, 10, 31), G=5000), "Jatuh tempo before Tanggal jual", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 3), F=D(2026, 11, 3), G=5000, H="Ya"), "OK", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 1)), "Sisa missing (wajib)", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 1), G="2.500.000"), "Sisa must be a number (digits only)", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 1), G=2500.5), "Sisa must be whole rupiah, above 0", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 1), G=0), "Sisa must be whole rupiah, above 0", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 1), G=5000, H="Sudah"), "Sudah dicek must be Ya or Belum", None),
    (dict(A="P0124", C="CV", D=457, E=D(2026, 11, 1), G=5000, H="Ya"),
     "Check: Nomor nota stored as a number (leading 0 lost?)", None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 1), G=500, H="Ya"), "Check: Sisa below Rp 1,000", None),
    (dict(A="P0115", C="CV", E=D(2026, 8, 8), G=777000, H="Ya"), "Check: same customer, Tanggal jual and Sisa twice",
     None),
    (dict(A="P0115", C="CV", E=D(2026, 8, 8), G=777000, H="Ya"), "Check: same customer, Tanggal jual and Sisa twice",
     None),
    (dict(A="P0124", C="CV", E=D(2026, 11, 4), G=5000, H=" Ya ", I="contoh: sudah dicicil 2 kali"), "OK", None),
    (dict(A=" P0123 ", C="CV", E=D(2026, 11, 5), G=1000, H="Ya"), "OK", "T ok paspor"),  # code with spaces
    (dict(A="P0124", C="Toko kedua", E=D(2026, 11, 6), G=3000), TK2026, None),
    # review: * and ? in a code are plain characters, not wildcards (COUNTIF/MATCH would find P0123 / P0124)
    (dict(A="P*", C="CV", E=D(2026, 11, 1), G=1000), "Kode pelanggan not in sheet Pelanggan", "?"),
    (dict(A="P012?", C="CV", E=D(2026, 11, 1), G=1000), "Kode pelanggan not in sheet Pelanggan", "?"),
    # review: a Toko pasted with spaces passes Cek and counts in Total Sisa CV (the load tool trims too)
    (dict(A="P0124", C=" CV ", E=D(2026, 11, 7), G=100000, H="Ya"), "OK", "T ok npwp"),
]
CV2027 = "CV: Tanggal jual in 2027 (CV sales from 1 Jan 2027 are notas in the app)"
A_LATER = [  # in a copy whose Cek formulas read 1 Mar 2027 instead of TODAY()
    (dict(A="P0123", C="CV", E=D(2027, 1, 2), G=5000, H="Ya"), CV2027, None),
    (dict(A="P0123", C="CV", E=D(2027, 1, 1), G=5000, H="Ya"), CV2027, None),  # 1 Jan is the CV's mulai_jual
    (dict(A="P0123", C="CV", E=D(2026, 12, 31), G=5000, H="Ya"), "OK", None),
    # decision 284: Toko kedua follows the CV's dates, so a January 2027 row (1 Jan, 2 Jan, 15 Jan, 31 Jan) is red
    # like a CV row; its first selling day is the CV's, Sun 3 Jan
    (dict(A="P0123", C="Toko kedua", E=D(2027, 1, 1), G=5000, H="Ya"), TK2027, None),
    (dict(A="P0123", C="Toko kedua", E=D(2027, 1, 2), G=5000, H="Ya"), TK2027, None),
    (dict(A="P0123", C="Toko kedua", E=D(2027, 1, 3), G=5000, H="Ya"), TK2027, None),
    (dict(A="P0123", C="Toko kedua", E=D(2027, 1, 15), G=5000, H="Ya"), TK2027, None),
    (dict(A="P0123", C="Toko kedua", E=D(2027, 1, 31), G=5000, H="Ya"), TK2027, None),
    (dict(A="P0123", C="Toko kedua", E=D(2027, 2, 1), G=5000, H="Ya"), TK2027, None),
    (dict(A="P0123", C="Toko kedua", E=D(2026, 12, 31), G=5100, H="Ya"), TK2026, None),
    (dict(A="P0123", C="Toko kedua", E=D(2026, 12, 30), G=5000, H="Ya"), TK2026, None),
]

# ---------------------------------------------------------------- pelanggan (rows from 4; examples are rows 2-3)
P_ROWS = [  # (values A..S, expected Cek)
    (dict(B="0812", S="P0101"), "Nama missing"),
    (dict(A="T Jenis", E="Badan", S="P0102"), "Jenis missing"),
    (dict(A="T Jenis2", D="Pembeli", E="Badan", S="P0103"), "Jenis not in list"),
    (dict(A="T OB", D="Tukang", S="P0104"), "Orang/Badan missing"),
    (dict(A="T OB2", D="Tukang", E="Perusahaan", S="P0105"), "Orang/Badan not in list"),
    (dict(A="T noidtype", D="Tukang", E="Orang pribadi", G="3200000000000001", S="P0106"), "Choose Jenis identitas"),
    (dict(A="T nik15", D="Tukang", E="Orang pribadi", F="NIK", G="320000000000001", S="P0107"),
     "NIK/NPWP must be 16 digits"),
    (dict(A="T nikdot", D="Tukang", E="Orang pribadi", F="NIK", G="3200.00000000001", S="P0108"),
     "NIK/NPWP must be 16 digits"),
    (dict(A="T nikspace", D="Tukang", E="Orang pribadi", F="NIK", G="3200 0000000001 ", S="P0109"),
     "NIK/NPWP must be 16 digits"),
    (dict(A="T niknum", D="Tukang", E="Orang pribadi", F="NIK", G=3200000000000001, S="P0110"),
     "Nomor identitas stored as a number: retype it as text"),
    (dict(A="T phonenum", B=81234567890, D="Tukang", E="Orang pribadi", S="P0111"),
     "Telepon stored as a number: retype it with the leading 0"),
    (dict(A="T nikempty", D="Tukang", E="Orang pribadi", F="NPWP", S="P0112"), "NIK/NPWP must be 16 digits"),
    (dict(A="T fp paspor", C="Jl. X", D="Kontraktor", E="Orang pribadi", F="Paspor", G="A1234567",
          H="Faktur pajak", S="P0113"), "Faktur pajak needs NIK/NPWP and Alamat"),
    (dict(A="T fp noaddr", D="Kontraktor", E="Badan", F="NPWP", G="0012345678901000", H="Faktur pajak", S="P0114"),
     "Faktur pajak needs NIK/NPWP and Alamat"),
    (dict(A="T komisi", D="Tukang", E="Orang pribadi", F="Lainnya", G="SIM 123", I="Ya", S="P0115"),
     "Komisi needs a 16-digit NIK or NPWP"),
    (dict(A="T komisi2", D="Tukang", E="Orang pribadi", I="Ya", S="P0116"), "Komisi needs a 16-digit NIK or NPWP"),
    (dict(A="T cvtempo", D="Langganan", E="Badan", K="Ya", L=1000000, S="P0117"),
     "Check: CV tempo has no limit or days yet"),
    (dict(A="T tk2tempo", D="Langganan", E="Badan", O="Ya", Q=30, S="P0118"),
     "Check: Toko kedua tempo has no limit or days yet"),
    (dict(A="T cvlimit", D="Langganan", E="Badan", K="Tidak", L=1000000, S="P0119"),
     "Check: CV limit or days filled, Tempo boleh not Ya"),
    (dict(A="T tk2limit", D="Langganan", E="Badan", Q=14, S="P0120"),
     "Check: Toko kedua limit or days filled, Tempo boleh not Ya"),
    (dict(A="T same", D="Tukang", E="Orang pribadi", S="P0121"), "Check: same name twice"),
    (dict(A="t SAME", D="Tukang", E="Orang pribadi", S="P0122"), "Check: same name twice"),
    (dict(A="T ok paspor", D="Langganan", E="Orang pribadi", F="Paspor", G="A1234567", H="Eceran",
          J="Langganan", K="Ya", L=5000000, M=30, S="P0123"), "OK"),
    (dict(A="T ok npwp", C="Jl. Y", D="Kontraktor", E="Badan", F="NPWP", G="0012345678901000", H="Faktur pajak",
          I="Tidak", N="Tukang", O="Ya", P=1000000, Q=7, S="P0124"), "OK"),
    # new in version 2: key columns
    (dict(A="T nokode", D="Tukang", E="Orang pribadi"), "Kode pelanggan missing (wajib)"),
    (dict(A="T kodedup1", D="Tukang", E="Orang pribadi", S="P0200"), "Kode pelanggan used twice (dobel)"),
    (dict(A="T kodedup2", D="Tukang", E="Orang pribadi", S="p0200"), "Kode pelanggan used twice (dobel)"),
    (dict(A="T kodespace", D="Tukang", E="Orang pribadi", S="P 0201"), "Kode pelanggan has a space"),
    (dict(A="T kodelong", D="Tukang", E="Orang pribadi", S="P-ABCDEFGHIJKLMNOPQRS"),
     "Kode pelanggan longer than 20 characters"),
    (dict(A="T kodenum", D="Tukang", E="Orang pribadi", S=202),
     "Check: Kode pelanggan stored as a number (leading 0 lost?)"),
    (dict(A="T contoh kode", D="Tukang", E="Orang pribadi", S="CONTOH-P0009"),
     "Example row (CONTOH): delete the whole row"),
    (dict(A="T contoh note", D="Tukang", E="Orang pribadi", R="contoh - hapus", S="P0207"),
     "Example row (CONTOH): delete the whole row"),
    # new in version 2: values pasted past the dropdowns
    (dict(A="T KTP", C="Jl A", D="Tukang", E="Orang pribadi", F="KTP", G="3200000000000002", S="P0300"),
     "Jenis identitas not in list"),
    (dict(A="T Faktur typo", D="Tukang", E="Orang pribadi", H="Faktur", S="P0301"), "Jenis nota biasa not in list"),
    (dict(A="T Yes", D="Tukang", E="Orang pribadi", I="Yes", S="P0302"), "Terima komisi must be Ya or Tidak"),
    (dict(A="T Grosir", D="Tukang", E="Orang pribadi", J="Grosir", S="P0303"), "Tingkat harga not in list"),
    (dict(A="T Grosir2", D="Tukang", E="Orang pribadi", N="Grosir", S="P0304"), "Tingkat harga not in list"),
    (dict(A="T tempo Y", D="Tukang", E="Orang pribadi", K="Y", S="P0305"), "Tempo boleh must be Ya or Tidak"),
    (dict(A="T tempo Y2", D="Tukang", E="Orang pribadi", O="Iya", S="P0306"), "Tempo boleh must be Ya or Tidak"),
    (dict(A="T limit text", D="Tukang", E="Orang pribadi", K="Ya", L="20 juta", M=30, S="P0307"),
     "Limit must be whole rupiah, digits only"),
    (dict(A="T limit neg", D="Tukang", E="Orang pribadi", O="Ya", P=-5, Q=30, S="P0308"),
     "Limit must be whole rupiah, digits only"),
    (dict(A="T limit dec", D="Tukang", E="Orang pribadi", K="Ya", L=1000.5, M=30, S="P0309"),
     "Limit must be whole rupiah, digits only"),
    (dict(A="T days 0", D="Tukang", E="Orang pribadi", K="Ya", L=1000000, M=0, S="P0310"),
     "Lama tempo must be 1 to 365 days"),
    (dict(A="T days 400", D="Tukang", E="Orang pribadi", O="Ya", P=1000000, Q=400, S="P0311"),
     "Lama tempo must be 1 to 365 days"),
    (dict(A="T days text", D="Tukang", E="Orang pribadi", K="Ya", L=1000000, M="30 hari", S="P0312"),
     "Lama tempo must be 1 to 365 days"),
    (dict(A="T Badan NIK", C="Jl B", D="Kontraktor", E="Badan", F="NIK", G="3200000000000003", S="P0313"),
     "Check: a Badan usually has an NPWP"),
    (dict(A="T lower ok", D="tukang", E="orang pribadi", F="nik", G="3200000000000004", J="langganan", S="P0314"),
     "OK"),
    # re-check: 'contoh' in a real cashier note ('sample') is not the example marker
    (dict(A="T note contoh", D="Tukang", E="Orang pribadi", R="Minta contoh warna dulu", S="P0315"), "OK"),
]


def fill(ws, start_row, rows):
    for k, row in enumerate(rows):
        for col, v in row[0].items():
            ws[f"{col}{start_row + k}"] = v


def run_lo(path):
    subprocess.run(["soffice", f"-env:UserInstallation={PROFILE}", "--headless", "--convert-to",
                    "csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1",
                    "--outdir", TEST, path], check=True, capture_output=True, timeout=600)


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.reader(f))


def check(data, header, start_row, rows, label, pos=1):
    idx = data[0].index(header)
    bad = 0
    for k, row in enumerate(rows):
        exp = row[pos]
        if exp is None:
            continue
        got = data[start_row - 1 + k][idx]
        ok = got == exp
        bad += not ok
        print(f"  {'ok ' if ok else 'BAD'} {label} row {start_row + k}: expected {exp!r} got {got!r}")
    return bad


def show_status(path):
    for row in read_csv(path)[:32]:
        if len(row) > 2 and row[2] != "":
            print(f"  status: {row[0]} = {row[2]}")


def show_examples(data, header, rows, label):
    idx = data[0].index(header)
    for r in rows:
        print(f"  example {label} row {r}: {data[r - 1][0]!r} -> {data[r - 1][idx]!r}")


def check_supplier_status(path):
    """The three Supplier lines of the status block against the expected messages (3 example rows included)."""
    rows = read_csv(path)
    i = next(k for k, row in enumerate(rows) if row and row[0] == "Suppliers filled in 'Supplier' (rows)")
    total = 3 + len(U_ROWS)
    yellow = sum(1 for _, e in U_ROWS if e.startswith("Check"))
    red = total - yellow - sum(1 for _, e in U_ROWS if e == "OK")
    bad = 0
    for k, exp in enumerate((total, red, yellow)):
        got = rows[i + k][2]
        ok = got == str(exp)
        bad += not ok
        print(f"  {'ok ' if ok else 'BAD'} status {rows[i + k][0].strip()!r}: expected {exp} got {got!r}")
    return bad


def check_status_lines(path, first_label, expected):
    """Status lines from the one labelled first_label, compared with the expected values in order."""
    rows = read_csv(path)
    i = next(k for k, row in enumerate(rows) if row and row[0] == first_label)
    bad = 0
    for k, exp in enumerate(expected):
        got = rows[i + k][2]
        ok = got == str(exp)
        bad += not ok
        print(f"  {'ok ' if ok else 'BAD'} status {rows[i + k][0].strip()!r}: expected {exp} got {got!r}")
    return bad


def counts(rows, n_examples, reminder=None):
    """Total, red, yellow and reminder counts of the status block for test rows plus the example rows."""
    total = n_examples + len(rows)
    yellow = sum(1 for r in rows if r[1].startswith("Check"))
    rem = sum(1 for r in rows if r[1] == reminder)
    red = total - yellow - rem - sum(1 for r in rows if r[1] == "OK")
    return total, red, yellow, rem


def num(x):
    """A number as LibreOffice's CSV export writes it (unformatted)."""
    return str(int(x)) if float(x).is_integer() else str(x)


def shift_today(ws, col, last_row, when="DATE(2027,3,1)"):
    """Replace TODAY() in the Cek formulas of a test copy, for the checks that fire only after a load date."""
    for r in range(2, last_row + 1):
        c = ws[f"{col}{r}"]
        if isinstance(c.value, str) and "TODAY()" in c.value:
            c.value = c.value.replace("TODAY()", when)


def error_variant(name, cell, value, pos):
    """A fresh copy with one error value in sheet Supplier: Barang rows keep their messages; Supplier rows say so."""
    wb = load_workbook(os.path.join(SRC, "templat-barang.xlsx"))
    fill(wb["Barang"], B_START, E_ROWS)
    fill(wb["Satuan & Harga"], S_START, E_UNITS)
    fill(wb["Supplier"], 5, [(r, None) for r in E_SUP])
    fill(wb["Utang lama"], 4, E_UTANG)
    wb["Supplier"]["A6"] = "T Err Row"
    wb["Supplier"][cell] = value
    p = os.path.join(TEST, f"test-barang-{name}.xlsx")
    wb.save(p)
    run_lo(p)
    data = read_csv(os.path.join(TEST, f"test-barang-{name}-Barang.csv"))
    udata = read_csv(os.path.join(TEST, f"test-barang-{name}-Supplier.csv"))
    ldata = read_csv(os.path.join(TEST, f"test-barang-{name}-Utang lama.csv"))
    exp_u = [("OK" if pos == 1 else ERROR_MSG), ERROR_MSG]
    bad = check(udata, "Cek (otomatis)", 5, [(None, e) for e in exp_u], f"Supplier ({name})")
    exp_l = [(None, "OK" if pos == 1 else UTANG_ERR)]
    bad += check(ldata, "Cek (otomatis)", 4, exp_l, f"Utang lama ({name})")
    return bad + check(data, "Cek (otomatis)", B_START, E_ROWS, f"Barang ({name})", pos=pos)


def barang_variant(name, clear_examples):
    """A fresh copy whose sheet Supplier keeps only its example rows (or nothing): no Supplier utama warning."""
    wb = load_workbook(os.path.join(SRC, "templat-barang.xlsx"))
    fill(wb["Barang"], B_START, V_ROWS)
    fill(wb["Satuan & Harga"], S_START, V_UNITS)
    if clear_examples:
        for r in range(2, 5):
            for col in "ABCDEFGHI":
                wb["Supplier"][f"{col}{r}"] = None
    p = os.path.join(TEST, f"test-barang-{name}.xlsx")
    wb.save(p)
    run_lo(p)
    data = read_csv(os.path.join(TEST, f"test-barang-{name}-Barang.csv"))
    udata = read_csv(os.path.join(TEST, f"test-barang-{name}-Supplier.csv"))
    print(f"  ({name}) Supplier Cek rows 2-4: {[udata[r - 1][-1] for r in range(2, 5)]}")
    return check(data, "Cek (otomatis)", B_START, V_ROWS, f"Barang ({name})")


bad = 0
wb = load_workbook(os.path.join(SRC, "templat-barang.xlsx"))
fill(wb["Barang"], B_START, B_ROWS)
fill(wb["Satuan & Harga"], S_START, S_ROWS)
fill(wb["Supplier"], 5, U_ROWS)
fill(wb["Utang lama"], 4, L_ROWS)
for ref, v in DAFTAR_ADD.items():
    wb["Daftar"][ref] = v
p = os.path.join(TEST, "test-barang.xlsx")
wb.save(p)
run_lo(p)
bdata = read_csv(os.path.join(TEST, "test-barang-Barang.csv"))
sdata = read_csv(os.path.join(TEST, "test-barang-Satuan & Harga.csv"))
udata = read_csv(os.path.join(TEST, "test-barang-Supplier.csv"))
ldata = read_csv(os.path.join(TEST, "test-barang-Utang lama.csv"))
show_examples(bdata, "Cek (otomatis)", range(2, B_START), "Barang")
show_examples(sdata, "Cek (otomatis)", range(2, S_START), "Satuan")
show_examples(udata, "Cek (otomatis)", range(2, 5), "Supplier")
bad += check(bdata, "Cek (otomatis)", B_START, B_ROWS, "Barang")
# version 7: Merek at N, Kembaran at O, Cek at P (the Cek column is also found by its name above)
for i, head in ((13, "Merek"), (14, "Kembaran"), (15, "Cek (otomatis)")):
    ok = len(bdata[0]) > i and bdata[0][i] == head
    bad += not ok
    print(f"  {'ok ' if ok else 'BAD'} Barang header column {chr(65 + i)}: expected {head!r} got {bdata[0][i] if len(bdata[0]) > i else None!r}")
bad += check(sdata, "Cek (otomatis)", S_START, S_ROWS, "Satuan")
print("  Toko (otomatis):")
bad += check(sdata, "Toko (otomatis)", S_START, S_ROWS, "Satuan Toko", pos=2)
b_total, b_red, b_yellow, b_modal = counts(B_ROWS, B_START - 2, reminder=MODAL)
bad += check_status_lines(os.path.join(TEST, "test-barang-Petunjuk.csv"), "Items filled in 'Barang' (rows)", [b_total])
bad += check_status_lines(os.path.join(TEST, "test-barang-Petunjuk.csv"), "  ... to fix (red)",
                          [b_red, b_yellow, b_modal])
bad += check(udata, "Cek (otomatis)", 5, U_ROWS, "Supplier")
show_status(os.path.join(TEST, "test-barang-Petunjuk.csv"))
bad += check_supplier_status(os.path.join(TEST, "test-barang-Petunjuk.csv"))
show_examples(ldata, "Cek (otomatis)", range(2, 4), "Utang lama")
bad += check(ldata, "Cek (otomatis)", 4, L_ROWS, "Utang lama")
l_total, l_red, l_yellow, _ = counts(L_ROWS, 2)
l_sum = sum(v.get("E") for v, e in L_ROWS
            if e != EXAMPLE and isinstance(v.get("E"), (int, float)))
l_tk = sum(v.get("E") for v, e in L_ROWS if e != EXAMPLE and isinstance(v.get("E"), (int, float))
           and "toko kedua" in str(v.get("F", "")).lower())
bad += check_status_lines(os.path.join(TEST, "test-barang-Petunjuk.csv"), "Old supplier notas in 'Utang lama' (rows)",
                          [l_total, l_red, l_yellow, num(l_sum), num(l_tk)])


def barang_later():
    """Utang lama in a copy whose Cek reads 1 Mar 2027 for TODAY(): the 2027 warning."""
    wb = load_workbook(os.path.join(SRC, "templat-barang.xlsx"))
    fill(wb["Supplier"], 5, [(dict(A="T Sup OK"), None)])
    fill(wb["Utang lama"], 4, L_LATER)
    shift_today(wb["Utang lama"], "G", 3 + len(L_LATER))
    p = os.path.join(TEST, "test-barang-later.xlsx")
    wb.save(p)
    run_lo(p)
    return check(read_csv(os.path.join(TEST, "test-barang-later-Utang lama.csv")), "Cek (otomatis)", 4, L_LATER,
                 "Utang lama (1 Mar 2027)")


def barang_uncontoh():
    """With CONTOH taken out of the Supplier and Utang lama example rows, the Utang lama examples are OK."""
    wb = load_workbook(os.path.join(SRC, "templat-barang.xlsx"))
    for ws, name_col, note_col, rows in ((wb["Supplier"], "A", "I", range(2, 5)), (wb["Utang lama"], "A", "F", range(2, 4))):
        for r in rows:
            ws[f"{name_col}{r}"] = ws[f"{name_col}{r}"].value.replace("CONTOH ", "")
            ws[f"{note_col}{r}"] = ws[f"{note_col}{r}"].value.replace(EXAMPLE_NOTE_TEXT, "dulu contoh")
    p = os.path.join(TEST, "test-barang-uncontoh.xlsx")
    wb.save(p)
    run_lo(p)
    data = read_csv(os.path.join(TEST, "test-barang-uncontoh-Utang lama.csv"))
    return check(data, "Cek (otomatis)", 2, [(None, "OK"), (None, "OK")], "Utang lama (CONTOH taken out)")


bad += barang_later()
bad += barang_uncontoh()
bad += barang_variant("sup-examples-only", clear_examples=False)
bad += barang_variant("sup-empty", clear_examples=True)
bad += error_variant("sup-error-c", "C6", "#N/A", pos=1)  # openpyxl stores "#N/A" as an error value
bad += error_variant("sup-error-a", "A6", "=NA()", pos=2)
bad += error_variant("sup-error-e", "E6", "#N/A", pos=1)  # Telepon: no other step reads it as text

wb = load_workbook(os.path.join(SRC, "templat-pelanggan.xlsx"))
fill(wb["Pelanggan"], 4, P_ROWS)
fill(wb["Piutang awal"], 5, A_ROWS)
p = os.path.join(TEST, "test-pelanggan.xlsx")
wb.save(p)
run_lo(p)
pdata = read_csv(os.path.join(TEST, "test-pelanggan-Pelanggan.csv"))
adata = read_csv(os.path.join(TEST, "test-pelanggan-Piutang awal.csv"))
show_examples(pdata, "Cek (otomatis)", range(2, 4), "Pelanggan")
bad += check(pdata, "Cek (otomatis)", 4, P_ROWS, "Pelanggan")
show_examples(adata, "Cek (otomatis)", range(2, 5), "Piutang awal")
bad += check(adata, "Cek (otomatis)", 5, A_ROWS, "Piutang awal")
print("  Nama pelanggan (otomatis):")
bad += check(adata, "Nama pelanggan (otomatis)", 5, A_ROWS, "Piutang awal Nama", pos=2)
show_status(os.path.join(TEST, "test-pelanggan-Petunjuk.csv"))
a_total, a_red, a_yellow, a_belum_msg = counts(A_ROWS, 3, reminder=BELUM)
# Belum: every filled non-example row whose Sudah dicek is not Ya (trimmed, without case)
a_belum = sum(1 for v, e, _ in A_ROWS if e != EXAMPLE and str(v.get("H", "")).strip().lower() != "ya")


def total_for(store):
    return sum(v["G"] for v, e, _ in A_ROWS if e != EXAMPLE and str(v.get("C", "")).strip().lower() == store.lower()
               and isinstance(v.get("G"), (int, float)))


bad += check_status_lines(os.path.join(TEST, "test-pelanggan-Petunjuk.csv"), "Unpaid notas in 'Piutang awal' (rows)",
                          [a_total, a_red, a_yellow, a_belum, num(total_for("CV")), num(total_for("Toko kedua"))])


def pelanggan_later():
    """Piutang awal in a copy whose Cek reads 1 Mar 2027 for TODAY(): the per-store load-date checks."""
    wb = load_workbook(os.path.join(SRC, "templat-pelanggan.xlsx"))
    fill(wb["Pelanggan"], 4, P_ROWS)
    fill(wb["Piutang awal"], 5, A_LATER)
    shift_today(wb["Piutang awal"], "J", 4 + len(A_LATER))
    p = os.path.join(TEST, "test-pelanggan-later.xlsx")
    wb.save(p)
    run_lo(p)
    return check(read_csv(os.path.join(TEST, "test-pelanggan-later-Piutang awal.csv")), "Cek (otomatis)", 5, A_LATER,
                 "Piutang awal (1 Mar 2027)")


def pelanggan_uncontoh():
    """With CONTOH taken out of the Pelanggan and Piutang awal example rows, the Piutang awal examples pass."""
    wb = load_workbook(os.path.join(SRC, "templat-pelanggan.xlsx"))
    ws = wb["Pelanggan"]
    for r in (2, 3):
        for col in "AS":
            ws[f"{col}{r}"] = ws[f"{col}{r}"].value.replace("CONTOH-", "X-").replace("CONTOH ", "")
        ws[f"R{r}"] = ws[f"R{r}"].value.replace(EXAMPLE_NOTE_TEXT, "dulu contoh")
    ws = wb["Piutang awal"]
    for r in (2, 3, 4):
        ws[f"A{r}"] = ws[f"A{r}"].value.replace("CONTOH-", "X-")
        ws[f"I{r}"] = ws[f"I{r}"].value.replace(EXAMPLE_NOTE_TEXT, "dulu contoh")
    p = os.path.join(TEST, "test-pelanggan-uncontoh.xlsx")
    wb.save(p)
    run_lo(p)
    data = read_csv(os.path.join(TEST, "test-pelanggan-uncontoh-Piutang awal.csv"))
    exp = [(None, "OK", "Budi Santoso"), (None, BELUM, "Budi Santoso"), (None, BELUM, "CV Maju Bangun")]
    return (check(data, "Cek (otomatis)", 2, exp, "Piutang awal (CONTOH taken out)")
            + check(data, "Nama pelanggan (otomatis)", 2, exp, "Piutang awal Nama (CONTOH taken out)", pos=2))


bad += pelanggan_later()
bad += pelanggan_uncontoh()
n = 3 + sum(1 for _, e in B_ROWS) + sum(1 for r in S_ROWS if r[1] is not None) + sum(1 for r in S_ROWS if r[2] is not None) \
    + 4 + len(P_ROWS) + len(U_ROWS) + 3 + 2 * len(V_ROWS) + 3 * (len(E_ROWS) + 3) \
    + len(L_ROWS) + 5 + len(L_LATER) + 2 \
    + len(A_ROWS) + sum(1 for r in A_ROWS if r[2] is not None) + 6 + len(A_LATER) + 6
print("CHECKED:", n, "FAILURES:", bad)
sys.exit(1 if bad else 0)
