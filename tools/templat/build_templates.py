#!/usr/bin/env python3
"""Build the two Excel templates for setup job 7 (item list and customer list).

Usage: python3 build_templates.py [output_dir]
Writes templat-barang.xlsx and templat-pelanggan.xlsx.
Column definitions here are the single source for headers, comments,
validation prompts and the Petunjuk tables.

Version 2 (6 Dec 2026): Kode pelanggan and Nama di Toqoo, Toko (otomatis), more Cek tests,
example rows counted as to fix, 'Langganan empty (job 10)', list ranges ending at the last
filled cell, Protected View line, decimal-comma and paste-values wording, shorter paragraphs.
Re-check (6 Dec 2026): a note marks an example row only with the full marker 'CONTOH - hapus' ('contoh' is
everyday Indonesian for 'for example' and 'sample'); 'secret code' wording; Nama di Toqoo shared by two
Toqoo customers; withheld identity numbers also imported on the real system; Daftar note on middle gaps.
Version 3 of templat-barang (Sun 6 Dec 2026): sheet 'Supplier' (one row = one supplier, both stores; due Sun 20 Dec),
Barang warning 'Supplier utama not in sheet Supplier', Daftar gets the Ya/Tidak list and two hidden check helpers
(DigitChars, JumlahSupplier). templat-pelanggan is unchanged and stays version 2.
Version 3 review (Sun 6 Dec 2026): an error value in sheet Supplier no longer turns Barang Cek into #N/A (IFERROR);
Supplier Cek: any NPWP number red, Telepon-only yellow, trimmed CONTOH test, Tempo as text, error values, header-name
messages; Volume date, example note, two-file and two-send wording on Petunjuk.
Version 4 of templat-barang and version 3 of templat-pelanggan (Mon 7 Dec 2026), after the owner's note of 7 Dec that
Toqoo recorded sales only and its receivables report is not up to date: templat-pelanggan gets sheet 'Piutang awal'
(the owner's own list of unpaid notas, keyed by Kode pelanggan; Daftar gets the Toko and Ya/Belum lists), and
templat-barang gets sheet 'Utang lama' (the owner's list of the old store's unpaid supplier notas, not loaded until
consultant question 11 is answered). Both new sheets have a Petunjuk section in plain Indonesian. Nama di Toqoo is now
described as the key for the practice replay of past Toqoo sales only; the practice-copy date in the customer
Petunjuk is brought in line with revision 3.
Version 4 / version 3 review (Mon 7 Dec 2026): Piutang awal: Kode pelanggan matched without wildcards (validation,
Cek, highlight, Nama pelanggan by LOOKUP); CV rows dated before 2027 (31 Dec 2026 at the latest); a 2026 row under
Toko kedua is red; status totals compare Toko trimmed (SUMPRODUCT); a later debt is sent in a copy holding only the
new rows; Tanggal jual and WhatsApp wording for a per-customer total. Utang lama: a debt for Toko kedua's goods (and
store 2's January 2027 Toqoo bills) carries 'Toko kedua' in Catatan and is paid by Toko kedua only; its 2027 check
and a status total for those rows. Both: 'Sisa' error title, rows prepared in the Rules line.
Version 5 of templat-barang and version 4 of templat-pelanggan (Mon 7 Dec 2026), for the fresh start (spec rev 3.4):
from Toqoo only item names, units and today's selling prices are reused. Barang gets column M 'Boleh dijual pecahan'
(Ya/Tidak; empty on the first load = Ya for base unit meter, on a later load empty keeps the loaded value; Cek moves
to N: red if not Ya/Tidak, yellow for meter with Tidak or empty (rev 3.4 review) or Ya on another unit; Satuan & Harga's
'Isi is not a whole number' says it needs Ya) and a fourth example row (a meter item); Satuan & Harga gets column G 'Harga modal' (from the suppliers'
price lists, one row per item; Catatan moves to H, the automatic columns to I-L), checked in Satuan & Harga (whole
rupiah, one row per item, yellow above Harga Standar) and reminded in Barang ('Harga modal empty (by Thu 31 Dec)',
no colour, with its own status line). Column C ID/Kode SKU Toqoo only links the item to its old Toqoo name.
templat-pelanggan loses 'Nama di Toqoo' (customers are typed fresh; Cek moves to T), the Toqoo customer code
wording and the offer to compare Piutang awal with Toqoo's receivables report; an empty Piutang awal is fine.
Update 8-9 Dec 2026 (spec decision 284; the owner's note of 9 Dec): both stores start together, first selling day
Sun 3 Jan 2027, opening load Fri 1 Jan. This supersedes the store-2 dates in the notes above (31 Jan 2027, Mon 1 Feb,
'CV first', store 2's January 2027 Toqoo bills): Piutang awal Tanggal jual is 31 Dec 2026 at the latest for both stores
(validation and Cek), a Toko kedua row dated 1 Jan 2027 or later is red like a CV row, and a Toko kedua row dated 2026
is red because Toko kedua has no 2026 debts (the load tool lists it and loads it in neither store); Utang lama warns
for any 2027 date, for both stores. No columns, sheets or cell positions changed.
Version 6 of templat-barang (Thu 10 Dec 2026): Barang gets column N 'Merek' (optional brand, max 40 characters; an
empty cell keeps the brand already stored, it never clears it; Cek moves to O, red above 40 characters). The app reads
the column by its header name and still accepts a version 5 file, where column N is 'Cek (otomatis)' and is never read
as a brand. No other sheet changed.
Version 7 of templat-barang (Fri 11 Dec 2026): Barang gets column O 'Kembaran' (optional: the item code of the twin item in
the other store; filled on the old-stock item, whose code ends with -P; an empty cell keeps the stored twin, import never
clears it; spec rev 3.28, decision 300); Cek moves to P. The app reads the column by its header name and still accepts a
version 5 or 6 file. No new Cek rule. No other sheet changed.
Version 7 review (Wed 23 Dec 2026, spec rev 3.56): sheet Satuan flags a price of 0 (the entry check of the three price
columns and the Cek text "Price must be whole rupiah, 1 or more (0 is not a price)"), because the import refuses it; an
empty Tukang or Langganan price still means "no such price". No column changed, so the version stays 7 and a file that was
filled in before this review loads as before.
"""
import datetime
import math
import os
import sys

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, PatternFill, Protection, Side
from openpyxl.utils import get_column_letter
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.workbook.properties import CalcProperties
from openpyxl.worksheet.datavalidation import DataValidation

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.abspath(__file__))

# Prepared rows (data rows start at row 2)
LAST_BARANG = 3001      # 3,000 items
LAST_SATUAN = 4001      # 4,000 selling units
LAST_PELANGGAN = 1001   # 1,000 customers
LAST_SUPPLIER = 301     # 300 suppliers
LAST_UTANG_LAMA = 501   # 500 old supplier notas (templat-barang sheet Utang lama, version 4)
LAST_PIUTANG = 2001     # 2,000 unpaid customer notas (templat-pelanggan sheet Piutang awal, version 3)

# ---------------------------------------------------------------- styles
THIN = Side(style="thin", color="808080")
BORDER = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
FILL_REQ = PatternFill("solid", fgColor="1F4E78")
FONT_REQ = Font(bold=True, color="FFFFFF")
FILL_OPT = PatternFill("solid", fgColor="BDD7EE")
FONT_OPT = Font(bold=True, color="1F1F1F")
FILL_AUTO = PatternFill("solid", fgColor="D9D9D9")
FONT_AUTO = Font(bold=True, italic=True, color="404040")
FILL_AUTOCELL = PatternFill("solid", fgColor="F2F2F2")
FONT_AUTOCELL = Font(italic=True, color="595959")
FILL_EXAMPLE = PatternFill("solid", fgColor="FCE4D6")
FONT_EXAMPLE = Font(italic=True, color="833C0B")
FILL_EDIT = PatternFill("solid", fgColor="FFF2CC")
FILL_RED = PatternFill("solid", fgColor="FFC7CE", bgColor="FFC7CE")
FONT_RED = Font(color="9C0006", bold=True)
FILL_YELLOW = PatternFill("solid", fgColor="FFEB9C", bgColor="FFEB9C")
FONT_YELLOW = Font(color="9C5700")
FONT_GREEN = Font(color="006100")
FILL_FIRST = PatternFill("solid", fgColor="FFF2CC")
FONT_FIRST = Font(bold=True, color="9C0006")
HEAD_ALIGN = Alignment(wrap_text=True, vertical="center", horizontal="center")
WRAP_TOP = Alignment(wrap_text=True, vertical="top")

EXAMPLE_NOTE = "CONTOH - hapus"
VERSION_BARANG = "Template version 7, Fri 11 Dec 2026."
VERSION_PELANGGAN = "Template version 4, Mon 7 Dec 2026."

# First line of both Petunjuk sheets (files from a chat open in Protected View, which does not calculate)
PROTECTED_VIEW_LINE = (
    "If Excel shows a yellow PROTECTED VIEW bar, click Enable Editing (Aktifkan Pengeditan). The Cek column "
    "and the status block fill in only after that, and only in Excel or LibreOffice on a computer, not in a "
    "phone preview.")

LEGEND = ("Header colours: dark blue = required (wajib); light blue = optional, or required only in some cases: "
          "the header note says when; grey '(otomatis)' = fills itself, do not type there. Point at a header, or "
          "click a cell, to see a short explanation.")

PASTE_VALUES = (
    "Copying from Toqoo or another file: paste values only: Home > Paste > Paste Values, or press Ctrl+Alt+V, "
    "then V, then Enter. If Toqoo's own file already shows a code, ID or phone without its leading 0, or as "
    "3.2E+15, it is already damaged there: retype it, or tell me and I take it from the export file.")

EXAMPLE_ROWS_LINE = ("Orange rows marked 'CONTOH - hapus' are examples (contoh). Delete those whole rows before you "
                     "send the file. Until you delete them, they are counted as to fix. Do not start a real code or "
                     "name with the word CONTOH: Cek would count that row as an example.")

NO_SECRETS_LINE = ("This file holds no passwords. Never write a password, PIN, key or secret code (such as a login "
                   "code) into this file or into our chat.")

EXAMPLE_MSG = "Example row (CONTOH): delete the whole row"
LANGGANAN_MSG = "Langganan empty (job 10)"
MODAL_MSG = "Harga modal empty (by Thu 31 Dec)"  # Barang reminder (no colour): no unit row has Harga modal
MODAL_TWICE_MSG = "Harga modal on two rows of this item: keep one"
MODAL_BAD_MSG = "Harga modal must be whole rupiah, 0 or more"
MODAL_HIGH_MSG = "Check: Harga modal above Harga Standar"
HARGA_BAD_MSG = "Price must be whole rupiah, 1 or more (0 is not a price)"  # spec rev 3.56: the import refuses a 0
PECAHAN_BAD_MSG = "Boleh dijual pecahan must be Ya or Tidak"
MEREK_LONG_MSG = "Merek longer than 40 characters"
PECAHAN_METER_MSG = "Check: meter item not sold in fractions (Tidak)"
PECAHAN_YA_MSG = "Check: sold in fractions, but the base unit is not meter"
PECAHAN_KOSONG_MSG = "Check: meter item, Boleh dijual pecahan empty (type Ya)"
ISI_PECAHAN_MSG = "Check: Isi is not a whole number (needs Boleh dijual pecahan Ya)"
SUPPLIER_UTAMA_MSG = "Check: Supplier utama not in sheet Supplier"
NPWP_NUMBER_MSG = "NPWP stored as a number: retype it as text"
TEMPO_TEXT_MSG = "Tempo must be a number: retype it"
SUPPLIER_ERROR_MSG = "Error value (#N/A ...) in this row or in column A: retype it"
UTANG_ERROR_MSG = "Error value (#N/A ...) in this row or in sheet Supplier: retype it"
PIUTANG_ERROR_MSG = "Error value (#N/A ...) in this row, in column C or D, or in sheet Pelanggan column S: retype it"
TOKO_KEDUA_NOTE = "Toko kedua"  # Utang lama: written in Catatan for a debt that store 2 pays
BELUM_DICEK_MSG = "Belum dicek dengan pelanggan"
TK2026_MSG = ("Toko kedua has no debts from 2026 (the load ignores this row): delete it, "
              "or write it under CV if it is a CV debt")
TK2027_MSG = "Toko kedua: Tanggal jual in 2027 (sales from 1 Jan 2027 are notas in the app)"


def add_name(wb, name, ref):
    wb.defined_names[name] = DefinedName(name, attr_text=ref)


def make_dv(spec, col_letter, last_row):
    """Build a DataValidation from a column spec's 'dv' dict."""
    d = spec["dv"]
    dv = DataValidation(
        type=d["type"],
        operator=d.get("operator"),
        formula1=d.get("formula1"),
        formula2=d.get("formula2"),
        allow_blank=True,
        showErrorMessage=True,
        showInputMessage=True,
        errorStyle=d.get("style", "stop"),
        promptTitle=d.get("prompt_title", spec["h"])[:32],
        prompt=d.get("prompt", "")[:255],
        errorTitle=d.get("error_title", spec["h"])[:32],
        error=d.get("error", "")[:225],
    )
    dv.add(f"{col_letter}2:{col_letter}{last_row}")
    return dv


def build_data_sheet(ws, cols, last_row, freeze, examples):
    """Headers, widths, formats, formulas, validations and example rows."""
    for i, spec in enumerate(cols, start=1):
        col = get_column_letter(i)
        c = ws.cell(row=1, column=i, value=spec["h"])
        kind = spec["kind"]  # req / opt / auto
        c.fill = {"req": FILL_REQ, "opt": FILL_OPT, "auto": FILL_AUTO}[kind]
        c.font = {"req": FONT_REQ, "opt": FONT_OPT, "auto": FONT_AUTO}[kind]
        c.alignment = HEAD_ALIGN
        c.border = BORDER
        label = {"req": "REQUIRED (wajib)", "opt": "Optional (boleh kosong)",
                 "auto": "Automatic (otomatis) - do not type here"}[kind]
        if spec.get("req_text"):
            label = spec["req_text"]
        text = f"{spec['h']}\n{label}\n\n{spec['meaning']}"
        if spec.get("example"):
            text += f"\n\nExample: {spec['example']}"
        cm = Comment(text, "Template")
        cm.width = 320
        cm.height = 40 + 15 * math.ceil(len(text) / 45)
        c.comment = cm
        ws.column_dimensions[col].width = spec["w"]
        fmt = spec.get("fmt")
        formula = spec.get("formula")
        if fmt or formula:
            for r in range(2, last_row + 1):
                cell = ws.cell(row=r, column=i)
                if fmt:
                    cell.number_format = fmt
                if formula:
                    cell.value = "=" + formula.replace("{r}", str(r))
                    cell.fill = FILL_AUTOCELL
                    cell.font = FONT_AUTOCELL
        if spec.get("dv"):
            ws.add_data_validation(make_dv(spec, col, last_row))
    ws.row_dimensions[1].height = 48
    ws.print_title_rows = "1:1"
    ws.page_setup.orientation = "landscape"
    ws.freeze_panes = freeze
    ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{last_row}"
    # example rows
    for r_off, row in enumerate(examples):
        r = 2 + r_off
        for i, spec in enumerate(cols, start=1):
            if spec["kind"] == "auto":
                continue
            cell = ws.cell(row=r, column=i)
            v = row.get(spec["h"])
            if v is not None:
                cell.value = v
            cell.fill = FILL_EXAMPLE
            cell.font = FONT_EXAMPLE


def add_cek_formatting(ws, cek_col, last_row, reminder="Langganan"):
    """Red for errors, yellow for 'Check: ...', green OK; a message starting with `reminder` gets no colour."""
    rng = f"{cek_col}2:{cek_col}{last_row}"
    ref = f"${cek_col}2"
    ws.conditional_formatting.add(rng, FormulaRule(
        formula=[f'AND({ref}<>"",{ref}<>"OK",LEFT({ref},5)<>"Check",LEFT({ref},{len(reminder)})<>"{reminder}")'],
        fill=FILL_RED, font=FONT_RED, stopIfTrue=True))
    ws.conditional_formatting.add(rng, FormulaRule(
        formula=[f'LEFT({ref},5)="Check"'], fill=FILL_YELLOW, font=FONT_YELLOW, stopIfTrue=True))
    ws.conditional_formatting.add(rng, FormulaRule(
        formula=[f'{ref}="OK"'], font=FONT_GREEN, stopIfTrue=True))


def est_lines(text, width_chars):
    lines = 0
    for part in str(text).split("\n"):
        lines += max(1, math.ceil(len(part) / max(1.0, width_chars * 1.05)))
    return lines


def build_petunjuk(ws, title, subtitle, status_rows, sections, col_table, widths):
    """Instruction sheet: Protected View line, title, status block, paragraphs, column table."""
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w
    total_w = sum(widths)
    ncols = len(widths)
    last_col = get_column_letter(ncols)
    r = 1
    c = ws.cell(row=r, column=1, value=PROTECTED_VIEW_LINE)
    c.font = FONT_FIRST
    c.fill = FILL_FIRST
    c.alignment = WRAP_TOP
    ws.merge_cells(f"A{r}:{last_col}{r}")
    ws.row_dimensions[r].height = 15 * est_lines(PROTECTED_VIEW_LINE, total_w * 0.9) + 4
    r += 1
    ws.cell(row=r, column=1, value=title).font = Font(bold=True, size=16, color="1F4E78")
    ws.merge_cells(f"A{r}:{last_col}{r}")
    ws.row_dimensions[r].height = 26
    r += 1
    c = ws.cell(row=r, column=1, value=subtitle)
    c.alignment = WRAP_TOP
    ws.merge_cells(f"A{r}:{last_col}{r}")
    ws.row_dimensions[r].height = 15 * est_lines(subtitle, total_w) + 4
    r += 2
    # status block
    ws.cell(row=r, column=1, value="Status (fills itself)").font = Font(bold=True, size=12, color="1F4E78")
    r += 1
    for label, formula in status_rows:
        a = ws.cell(row=r, column=1, value=label)
        a.font = Font(bold=True)
        ws.merge_cells(f"A{r}:B{r}")
        b = ws.cell(row=r, column=3, value="=" + formula)
        b.number_format = "#,##0"
        b.font = Font(bold=True)
        b.alignment = Alignment(horizontal="left")
        r += 1
    r += 1
    for heading, paras in sections:
        ws.cell(row=r, column=1, value=heading).font = Font(bold=True, size=12, color="1F4E78")
        r += 1
        for p in paras:
            c = ws.cell(row=r, column=1, value=p)
            c.alignment = WRAP_TOP
            ws.merge_cells(f"A{r}:{last_col}{r}")
            ws.row_dimensions[r].height = 15 * est_lines(p, total_w) + 3
            r += 1
        r += 1
    # column table
    ws.cell(row=r, column=1, value="Columns (kolom)").font = Font(bold=True, size=12, color="1F4E78")
    r += 1
    heads = ["Sheet", "Column (kolom)", "Required? (wajib?)", "What to write (isi)", "Example (contoh)"]
    for i, h in enumerate(heads, start=1):
        c = ws.cell(row=r, column=i, value=h)
        c.fill = FILL_REQ
        c.font = FONT_REQ
        c.alignment = HEAD_ALIGN
        c.border = BORDER
    ws.freeze_panes = None
    r += 1
    for sheet, spec in col_table:
        req = {"req": "Yes (wajib)", "opt": "No (boleh kosong)",
               "auto": "Automatic (otomatis)"}[spec["kind"]]
        if spec.get("req_text"):
            req = spec["req_text"]
        vals = [sheet, spec["h"], req, spec["meaning"], spec.get("example", "")]
        n = 1
        for i, v in enumerate(vals):
            c = ws.cell(row=r, column=i + 1, value=v)
            c.alignment = WRAP_TOP
            c.border = BORDER
            n = max(n, est_lines(v, widths[i]))
        ws.cell(row=r, column=2).font = Font(bold=True)
        ws.row_dimensions[r].height = 15 * n + 3
        r += 1
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True


def style_daftar_header(cell):
    cell.fill = FILL_REQ
    cell.font = FONT_REQ
    cell.alignment = HEAD_ALIGN
    cell.border = BORDER


def finish_workbook(wb, title):
    wb.calculation = CalcProperties(fullCalcOnLoad=True)
    wb.properties.title = title
    wb.properties.creator = "POS setup, job 7"
    wb.properties.lastModifiedBy = "POS setup, job 7"
    wb.active = 0


# =================================================================== BARANG
def barang_columns():
    L = LAST_BARANG
    return [
        dict(h="Kode barang", kind="req", w=16, fmt="@",
             meaning="Your own short code for the item (kode barang). Unique: never the same code for two items, "
                     "also not across the two stores. Max 20 characters, no spaces; letters, digits and '-' are safest. "
                     "It is printed on the nota, so do not change it after the first real nota.",
             example="PLY-18", feeds="Barang: code (unique; printed on the nota line)",
             dv=dict(type="custom",
                     formula1=f'AND(LEN(A2)<=20,ISERROR(FIND(" ",A2)),COUNTIF(ListKodeBarang,A2)=1)',
                     prompt_title="Kode barang (wajib)",
                     prompt="Unique code, max 20 characters, no spaces. Example: PLY-18",
                     error_title="Kode barang",
                     error="This code is already used in this sheet, is longer than 20 characters or has a space. "
                           "Each item needs its own code.")),
        dict(h="Nama barang", kind="req", w=40, fmt="@",
             meaning="Item name as cashiers search for it and as it is printed on the nota (nama barang). "
                     "Thickness and size in the name help, e.g. 'Plywood 18 mm 122 x 244'.",
             example="Plywood 18 mm 122 x 244", feeds="Barang: name (copied onto each nota line as printed)",
             dv=dict(type="textLength", operator="between", formula1="1", formula2="100",
                     prompt_title="Nama barang (wajib)", prompt="Item name, max 100 characters.",
                     error="Max 100 characters.")),
        dict(h="ID/Kode SKU Toqoo", kind="req", w=22, fmt="@", req_text="Yes, for every item that is in Toqoo",
             meaning="Toqoo's ID/Kode SKU, copied exactly from Toqoo's stock report. It only links the item to its "
                     "old name in Toqoo, so cashiers still find it by that name and Toqoo's past sales can be "
                     "matched to it; stock and cost do not come from Toqoo. Where two Toqoo items become one "
                     "item here, list all their IDs in this one cell, separated by commas. Each Toqoo ID may appear "
                     "only once in the whole file. Leave empty only for an item that is not in Toqoo (Cek then "
                     "shows a yellow 'Check').",
             example="<ID 1>, <ID 2>",
             feeds="Import link to the item's old Toqoo name (search by the old name; practice replay; sales on "
                   "count day). Not a field in section 5: see notes",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="250",
                     prompt_title="ID/Kode SKU Toqoo",
                     prompt="Copy from Toqoo's stock report. Two Toqoo items that become one item: list both, "
                            "separated by commas.",
                     error="Max 250 characters.")),
        dict(h="Kategori", kind="req", w=16,
             meaning="Category (kategori), chosen from the list. New categories can be added in sheet 'Daftar', "
                     "directly below the last one.",
             example="Plywood", feeds="Barang: category",
             dv=dict(type="list", formula1="DaftarKategori", prompt_title="Kategori (wajib)",
                     prompt="Choose from the list. To add a category, type it in sheet 'Daftar', directly below "
                            "the last one.",
                     error="Choose a category from the list (sheet 'Daftar').")),
        dict(h="Toko pemilik", kind="req", w=14,
             meaning="The store that owns and sells the item (toko pemilik). CV = the CV, PKP; its prices include "
                     "PPN; its sales and reports are the CV's alone. Toko kedua = your own store under your personal "
                     "NPWP, not PKP for now (consultant question 2): wall panels and plafon PVC from non-PKP "
                     "suppliers. Every item belongs to exactly one of the two; no product is sold by both.",
             example="CV", feeds="Barang: owning store (link to the Toko record; set once)",
             dv=dict(type="list", formula1="DaftarToko", prompt_title="Toko pemilik (wajib)",
                     prompt="CV, or Toko kedua (your own store under your personal NPWP: wall panels and plafon "
                            "PVC from non-PKP suppliers). Every item belongs to exactly one store.",
                     error="Choose CV or Toko kedua.")),
        dict(h="Satuan dasar", kind="req", w=13,
             meaning="Base unit (satuan dasar): the smallest unit the item is counted and sold in. Stock is counted in "
                     "it. Plafon PVC: batang (1 dus = 15 batang). Wall panel: batang (Toqoo's 'KPG' label is wrong).",
             example="lembar", feeds="Barang: base unit",
             dv=dict(type="list", formula1="DaftarSatuan", prompt_title="Satuan dasar (wajib)",
                     prompt="The smallest unit you count and sell. Stock is counted in this unit.",
                     error="Choose a unit from the list (sheet 'Daftar').")),
        dict(h="Tebal (mm)", kind="opt", w=10,
             meaning="Thickness in millimetres (tebal), for sheets and boards. Decimals allowed, e.g. 18, or 0,8 "
                     "for HPL on Indonesian settings (0.8 on English settings).",
             example="18", feeds="Barang: thickness",
             dv=dict(type="decimal", operator="between", formula1="0", formula2="200",
                     prompt_title="Tebal (mm)",
                     prompt="Thickness in mm, e.g. 18, or 0,8 on Indonesian settings (0.8 on English settings). "
                            "Leave empty if not a sheet.",
                     error="A number of millimetres between 0 and 200. Decimals: 0,8 on Indonesian settings, "
                           "0.8 on English settings.")),
        dict(h="Ukuran lembar", kind="opt", w=18, fmt="@",
             meaning="Sheet size (ukuran lembar): width x length, with the unit.",
             example="122 x 244 cm", feeds="Barang: sheet size",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="40",
                     prompt_title="Ukuran lembar", prompt="e.g. 122 x 244 cm",
                     error="Max 40 characters.")),
        dict(h="Volume per satuan dasar (m3)", kind="opt", w=16, fmt="0.00000",
             req_text="Optional now (needed for purchases from Sun 3 Jan)",
             meaning="Volume of one base unit in cubic metres, up to 5 decimals (volume per satuan dasar). Used to "
                     "split freight over a purchase. 122 x 244 cm x 18 mm = 1,22 x 2,44 x 0,018 = 0,05358. "
                     "Type the decimal mark your Excel uses: a comma on Indonesian settings (0,05358), a dot on "
                     "English settings (0.05358).",
             example="0,05358 (0.05358 on English settings)", feeds="Barang: volume per unit (5 decimals)",
             dv=dict(type="custom", formula1="AND(ISNUMBER(I2),I2>0,I2<10,ROUND(I2,5)=I2)",
                     prompt_title="Volume (m3), optional now",
                     prompt="m3 of one base unit, max 5 decimals. Example: 0,05358 on Indonesian settings "
                            "(0.05358 on English settings).",
                     error="Enter cubic metres above 0 and below 10, with at most 5 decimals: 0,05358 on "
                           "Indonesian settings, 0.05358 on English settings.")),
        dict(h="Stok minimum", kind="opt", w=11, fmt="#,##0",
             meaning="Low-stock level in base units, whole number (stok minimum). Empty means no low-stock warning.",
             example="10", feeds="Barang: minimum stock",
             dv=dict(type="whole", operator="greaterThanOrEqual", formula1="0",
                     prompt_title="Stok minimum", prompt="Whole number of base units, 0 or more.",
                     error="A whole number, 0 or more.")),
        dict(h="Supplier utama", kind="opt", w=22, fmt="@",
             meaning="Main supplier's name (supplier utama). Write the same name as in sheet 'Supplier', column "
                     "'Nama supplier'; upper or lower case and extra spaces do not matter. You may fill items before "
                     "suppliers. Once sheet 'Supplier' has suppliers, Cek shows a yellow 'Check' for a name that is "
                     "not there.",
             example="CONTOH PT Bahan Interior",
             feeds="Barang: main supplier (link to the Supplier record, matched by name to sheet Supplier)",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="100",
                     prompt_title="Supplier utama",
                     prompt="Optional. The same name as in sheet 'Supplier' (column 'Nama supplier').",
                     error="Max 100 characters.")),
        dict(h="Catatan", kind="opt", w=30, fmt="@",
             meaning="A note for me (catatan): a question, or which Toqoo items were merged. Not printed and not "
                     "imported. Example rows say 'CONTOH - hapus'.",
             example="Toqoo had two names for this item", feeds="Not imported (read by the developer)"),
        dict(h="Boleh dijual pecahan", kind="opt", w=13, req_text="Optional (empty on the first load: Ya for meter, else Tidak)",
             meaning="Ya: the cashier may sell this item in tenths of a unit, e.g. 2,5 meter (boleh dijual pecahan). "
                     "Tidak: whole units only. Empty on the first load: Ya when the base unit is meter, Tidak for every "
                     "other unit; empty on a later load keeps what was loaded before, so type Ya or Tidak to change "
                     "it. Rows pre-filled from your Toqoo export already say Ya for meter items.",
             example="Ya", feeds="Barang: may be sold in fractions (one decimal of the selling unit)",
             dv=dict(type="list", formula1="DaftarYaTidak", prompt_title="Boleh dijual pecahan",
                     prompt="Ya: sold in tenths (2,5 meter). Tidak: whole units only. Empty: Ya for meter, "
                            "Tidak otherwise, on the first load; later it keeps the loaded value.",
                     error="Choose Ya or Tidak.")),
        dict(h="Merek", kind="opt", w=18, fmt="@",
             meaning="The brand of the item (merek), e.g. the HPL or plywood make. Max 40 characters. Empty keeps the "
                     "brand already stored in the app (an empty cell never clears a brand); on the first load the item "
                     "then has no brand. Write one brand the same way every time: upper or lower case does not make "
                     "a brand different in the app's brand filter.",
             example="Nusa Laminate", feeds="Barang: brand (merek; shown in the item list and its brand filter)",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="40",
                     prompt_title="Merek", prompt="Optional. The brand, max 40 characters.",
                     error="Max 40 characters.")),
        dict(h="Kembaran", kind="opt", w=18, fmt="@",
             meaning="Kode barang kembaran di toko lain (diisi pada barang stok lama, kode berakhiran -P). Kosongkan "
                     "bila tidak ada. The item code of the same goods in the other store (kembaran = twin). Fill it on "
                     "the old-stock item of the second store (its code ends with -P) and write the code of the CV item. "
                     "Empty keeps the twin already stored in the app (an empty cell never clears it).",
             example="PLY18", feeds="Barang: twin item in the other store (kembaran; spec rev 3.28, decision 300)",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="20",
                     prompt_title="Kembaran",
                     prompt="Optional. Kode barang kembaran di toko lain (barang stok lama, kode berakhiran -P). "
                            "Kosongkan bila tidak ada.",
                     error="Max 20 characters.")),
        dict(h="Cek (otomatis)", kind="auto", w=42,
             meaning="Fills itself: OK, or what is missing. Red: must be fixed before import (example rows too, "
                     "until deleted). Yellow ('Check: ...'): please look, it may be correct. '" + MODAL_MSG + "', "
                     "without colour: only a reminder that the item still has no Harga modal (sheet 'Satuan & Harga').",
             feeds="Not imported",
             formula=(
                 'IF(COUNTA($A{r}:$O{r})=0,"",'
                 'IF(OR(LEFT($A{r},6)="CONTOH",LEFT($B{r},6)="CONTOH",ISNUMBER(SEARCH("' + EXAMPLE_NOTE + '",$L{r}))),'
                 '"' + EXAMPLE_MSG + '",'
                 'IF($A{r}="","Kode barang missing (wajib)",'
                 'IF(COUNTIF(ListKodeBarang,$A{r})>1,"Kode barang used twice (dobel)",'
                 'IF(ISNUMBER(FIND(" ",$A{r})),"Kode barang has a space",'
                 'IF(LEN($A{r})>20,"Kode barang longer than 20 characters",'
                 'IF($B{r}="","Nama barang missing",'
                 'IF($D{r}="","Kategori missing",'
                 'IF(COUNTIF(DaftarKategori,$D{r})=0,"Kategori not in list (Daftar)",'
                 'IF(COUNTIF(DaftarToko,$E{r})=0,"Toko pemilik must be CV or Toko kedua",'
                 'IF($F{r}="","Satuan dasar missing",'
                 'IF(COUNTIF(DaftarSatuan,$F{r})=0,"Satuan dasar not in list (Daftar)",'
                 'IF(AND($G{r}<>"",OR(NOT(ISNUMBER($G{r})),N($G{r})<0,N($G{r})>200)),"Tebal must be a number of mm",'
                 'IF(AND($I{r}<>"",NOT(ISNUMBER($I{r}))),"Volume must be a number",'
                 'IF(AND($J{r}<>"",OR(NOT(ISNUMBER($J{r})),N($J{r})<0,MOD(N($J{r}),1)<>0)),'
                 '"Stok minimum must be a whole number",'
                 'IF(AND(TRIM($M{r})<>"",SUMPRODUCT(--(DaftarYaTidak=TRIM($M{r})))=0),"' + PECAHAN_BAD_MSG + '",'
                 'IF(LEN($N{r})>40,"' + MEREK_LONG_MSG + '",'
                 'IF(AND($C{r}<>"",SUMPRODUCT(--(ListToqoo=$C{r}))>1),"Toqoo ID used on two rows",'
                 'IF(COUNTIF(ListKodeSH,$A{r})=0,"No row in Satuan & Harga yet",'
                 'IF(OR(ISNUMBER($A{r}),ISNUMBER($C{r})),"Check: code or Toqoo ID stored as a number (leading 0 lost?)",'
                 # only once sheet Supplier holds a real (non-example) name; example supplier rows do not count.
                 # IFERROR: an error value in sheet Supplier (or a deleted sheet) must not turn every Barang row
                 # into #N/A; AND() evaluates all its arguments, so the error would reach rows with K empty too.
                 'IF(IFERROR(AND(TRIM($K{r})<>"",JumlahSupplier>0,'
                 'SUMPRODUCT((TRIM(ListNamaSupplier)=TRIM($K{r}))*(ListCekSupplier<>"' + EXAMPLE_MSG + '"))=0),FALSE),'
                 '"' + SUPPLIER_UTAMA_MSG + '",'
                 'IF(AND(TRIM($F{r})="meter",TRIM($M{r})="Tidak"),"' + PECAHAN_METER_MSG + '",'
                 'IF(AND(TRIM($F{r})<>"meter",TRIM($M{r})="Ya"),"' + PECAHAN_YA_MSG + '",'
                 'IF(AND(TRIM($F{r})="meter",TRIM($M{r})=""),"' + PECAHAN_KOSONG_MSG + '",'
                 'IF($C{r}="","Check: no Toqoo ID (new item?)",'
                 'IF(COUNTIFS(ListKodeSH,$A{r},ListModalSH,"<>")=0,"' + MODAL_MSG + '","OK"' + ")" * 26
             )),
    ]


def satuan_columns():
    return [
        dict(h="Kode barang", kind="req", w=16, fmt="@",
             meaning="The item's code from sheet 'Barang' (kode barang). One row per selling unit: an item sold per dus "
                     "and per batang has two rows with the same code.",
             example="PLF-PTH", feeds="Satuan jual: item; Harga: item",
             dv=dict(type="custom", formula1="COUNTIF(ListKodeBarang,A2)>0",
                     prompt_title="Kode barang (wajib)",
                     prompt="A code that exists in sheet 'Barang'. One row per selling unit.",
                     error="This code is not in sheet 'Barang'. Add the item there first.")),
        dict(h="Satuan jual", kind="req", w=13,
             meaning="The unit this row sells in (satuan jual), from the list.",
             example="dus", feeds="Satuan jual: unit",
             dv=dict(type="list", formula1="DaftarSatuan", prompt_title="Satuan jual (wajib)",
                     prompt="The unit this row sells in. Each unit only once per item.",
                     error="Choose a unit from the list (sheet 'Daftar').")),
        dict(h="Isi (berapa satuan dasar)", kind="req", w=13,
             meaning="How many base units one selling unit holds (isi). The base unit's own row: 1. "
                     "1 dus of 15 batang: 15.",
             example="15", feeds="Satuan jual: base units per selling unit",
             dv=dict(type="whole", operator="greaterThanOrEqual", formula1="1", style="warning",
                     prompt_title="Isi (wajib)",
                     prompt="How many base units in one of this unit. Base unit row: 1. 1 dus = 15 batang: 15.",
                     error="Isi is normally a whole number, 1 or more. Choose the smallest unit as Satuan dasar. "
                           "Continue only if you are sure.")),
        dict(h="Harga Standar", kind="req", w=15, fmt="#,##0",
             meaning="Normal price for one selling unit, whole rupiah (harga standar). Type digits only, no 'Rp', dots "
                     "or commas. From Toqoo 'Harga Jual Standar'. CV items: the price the customer pays, PPN included.",
             example="350000", feeds="Harga: price, tier Standar",
             dv=dict(type="whole", operator="greaterThanOrEqual", formula1="1",
                     prompt_title="Harga Standar (wajib)",
                     prompt="Whole rupiah, digits only (350000). CV items: PPN included.",
                     error="Whole rupiah, digits only, 1 or more (0 is not a price). No dots, commas or 'Rp'.")),
        dict(h="Harga Tukang", kind="opt", w=15, fmt="#,##0", req_text="Fill where Toqoo has it",
             meaning="Tukang price, whole rupiah (harga tukang). From Toqoo 'Harga Jual Minimum'. Empty: the app uses "
                     "Harga Standar.",
             example="340000", feeds="Harga: price, tier Tukang",
             dv=dict(type="whole", operator="greaterThanOrEqual", formula1="1",
                     prompt_title="Harga Tukang",
                     prompt="Whole rupiah, digits only. From Toqoo 'Harga Jual Minimum'.",
                     error="Whole rupiah, digits only, 1 or more. No price: leave it empty, not 0. No dots, commas or 'Rp'.")),
        dict(h="Harga Langganan", kind="opt", w=15, fmt="#,##0", req_text="Optional now (job 10, by Sat 26 Dec)",
             meaning="Regular-customer price, whole rupiah (harga langganan). Toqoo does not have it. Fill it if ready, "
                     "or leave it empty now and complete it with job 10. Empty: Cek shows 'Langganan empty (job 10)' "
                     "without colour, and the app uses Harga Standar and shows that it did.",
             example="330000", feeds="Harga: price, tier Langganan",
             dv=dict(type="whole", operator="greaterThanOrEqual", formula1="1",
                     prompt_title="Harga Langganan",
                     prompt="Whole rupiah, digits only. Not in Toqoo; may stay empty until job 10.",
                     error="Whole rupiah, digits only, 1 or more. No price: leave it empty, not 0. No dots, commas or 'Rp'.")),
        dict(h="Harga modal", kind="opt", w=15, fmt="#,##0",
             req_text="In one row of every item (by Thu 31 Dec)",
             meaning="Cost of one of this selling unit, whole rupiah (harga modal), from the supplier's price list: "
                     "what you pay the supplier for one unit, PPN included when the supplier adds PPN, freight not "
                     "included. Fill it in one row of each item only: the unit the price list uses (dus or batang). "
                     "The app values the stock counted on Thu 31 Dec with it. Never printed, never shown to cashiers.",
             example="300000", feeds="Opening stock value (cost per base unit = Harga modal / Isi); not a catalogue field",
             dv=dict(type="whole", operator="greaterThanOrEqual", formula1="0",
                     prompt_title="Harga modal",
                     prompt="Whole rupiah from the supplier's price list, for this unit. One row per item only.",
                     error="Whole rupiah, digits only, 0 or more. No dots, commas or 'Rp'.")),
        dict(h="Catatan", kind="opt", w=22, fmt="@",
             meaning="A note for me (catatan). Not imported. Example rows say 'CONTOH - hapus'.",
             example="", feeds="Not imported (read by the developer)"),
        dict(h="Nama barang (otomatis)", kind="auto", w=34,
             meaning="Shows the item name for the code, so you can see you have the right item. '?' means the code "
                     "is not in sheet 'Barang'.",
             feeds="Not imported",
             formula='IF($A{r}="","",IFERROR(INDEX(ListNamaBarang,MATCH($A{r},ListKodeBarang,0)),"?"))'),
        dict(h="Satuan dasar (otomatis)", kind="auto", w=13,
             meaning="Shows the item's base unit, to help with 'Isi'.",
             feeds="Not imported",
             formula='IF($A{r}="","",IFERROR(INDEX(ListSatuanDasar,MATCH($A{r},ListKodeBarang,0)),"?"))'),
        dict(h="Toko (otomatis)", kind="auto", w=12,
             meaning="Shows the item's store (Toko pemilik in sheet 'Barang'): CV or Toko kedua, so you see the "
                     "split while you enter prices; job 10 is done per store. '?' means the code is not in sheet "
                     "'Barang'.",
             feeds="Not imported",
             formula='IF($A{r}="","",IFERROR(INDEX(ListTokoBarang,MATCH($A{r},ListKodeBarang,0))&"","?"))'),
        dict(h="Cek (otomatis)", kind="auto", w=44,
             meaning="Fills itself: OK, or what is missing. Red: must be fixed before import (example rows too, "
                     "until deleted). Yellow ('Check: ...'): please look, it may be correct. 'Langganan empty "
                     "(job 10)', without colour: only a reminder for job 10.",
             feeds="Not imported",
             formula=(
                 'IF(COUNTA($A{r}:$H{r})=0,"",'
                 'IF(OR(LEFT($A{r},6)="CONTOH",ISNUMBER(SEARCH("' + EXAMPLE_NOTE + '",$H{r}))),"' + EXAMPLE_MSG + '",'
                 'IF($A{r}="","Kode barang missing",'
                 'IF(COUNTIF(ListKodeBarang,$A{r})=0,"Kode barang not in sheet Barang",'
                 'IF($B{r}="","Satuan jual missing",'
                 'IF(COUNTIF(DaftarSatuan,$B{r})=0,"Satuan jual not in list (Daftar)",'
                 'IF(COUNTIFS(ListKodeSH,$A{r},ListSatuanSH,$B{r})>1,"Same unit twice for this item",'
                 'IF($C{r}="","Isi missing",'
                 'IF(NOT(ISNUMBER($C{r})),"Isi must be a number",'
                 'IF($C{r}<=0,"Isi must be above 0",'
                 'IF(AND($B{r}=$J{r},$C{r}<>1),"Base unit row must have Isi 1",'
                 'IF($D{r}="","Harga Standar missing",'
                 'IF(OR(NOT(ISNUMBER($D{r})),AND($E{r}<>"",NOT(ISNUMBER($E{r}))),AND($F{r}<>"",NOT(ISNUMBER($F{r})))),'
                 '"Price must be a number (digits only)",'
                 'IF(OR(MOD($D{r},1)<>0,MOD(N($E{r}),1)<>0,MOD(N($F{r}),1)<>0,$D{r}<=0,'
                 'AND($E{r}<>"",N($E{r})<=0),AND($F{r}<>"",N($F{r})<=0)),"' + HARGA_BAD_MSG + '",'
                 'IF(AND($G{r}<>"",OR(NOT(ISNUMBER($G{r})),N($G{r})<0,MOD(N($G{r}),1)<>0)),"' + MODAL_BAD_MSG + '",'
                 'IF(AND($G{r}<>"",COUNTIFS(ListKodeSH,$A{r},ListModalSH,"<>")>1),"' + MODAL_TWICE_MSG + '",'
                 'IF(OR(N($E{r})>$D{r},N($F{r})>$D{r}),"Check: Tukang or Langganan above Standar",'
                 'IF(N($G{r})>$D{r},"' + MODAL_HIGH_MSG + '",'
                 'IF(OR($D{r}<1000,AND($E{r}<>"",N($E{r})<1000),AND($F{r}<>"",N($F{r})<1000)),'
                 '"Check: a price below Rp 1,000",'
                 'IF(AND($C{r}<>1,$B{r}<>$J{r},COUNTIF(DaftarSatuan,$J{r})>0,$C{r}<>INT($C{r})),'
                 '"' + ISI_PECAHAN_MSG + '",'
                 'IF(AND($C{r}=1,$B{r}<>$J{r},COUNTIF(DaftarSatuan,$J{r})>0),'
                 '"Check: Isi 1, but this is not the base unit",'
                 'IF($F{r}="","' + LANGGANAN_MSG + '","OK"' + ")" * 22
             )),
    ]


def supplier_columns():
    # NPWP digits check, shared by the validation (cell B2) and Cek (row {r}): after removing dots, dashes and
    # spaces, 15 or 16 characters, all digits. Digits are counted with SUBSTITUTE over DigitChars ("0".."9"),
    # which gives the same result in Excel and LibreOffice.
    def npwp_parts(cell):
        n = f'LEN(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE({cell},".",""),"-","")," ",""))'
        d = f'SUMPRODUCT(LEN({cell})-LEN(SUBSTITUTE({cell},DigitChars,"")))'
        return n, d
    n2, d2 = npwp_parts("B2")
    npwp_dv = f"AND(OR({d2}=15,{d2}=16),{d2}={n2})"
    assert len(npwp_dv) <= 255, len(npwp_dv)
    # In Cek any number is caught first: a 15- or 16-digit NPWP as a number has lost its leading 0 (old NPWPs and a
    # company's 16-digit NPWP start with 0) or, from 16 digits, its last digit (Excel keeps only 15).
    nr, dr = npwp_parts("$B{r}")

    def yt_bad(col):  # filled, but not Ya or Tidak (compared without case and surrounding spaces)
        return f'AND(TRIM(${col}{{r}})<>"",SUMPRODUCT(--(DaftarYaTidak=TRIM(${col}{{r}})))=0)'

    return [
        dict(h="Nama supplier", kind="req", w=34, fmt="@",
             meaning="The supplier's name (nama supplier), as you want to see it in the app. Each supplier only once: "
                     "the same name twice is an error, also with other upper or lower case or extra spaces. In sheet "
                     "'Barang', column 'Supplier utama', write the same name.",
             example="CONTOH PT Bahan Interior", feeds="Supplier: name (key for re-running the import)",
             dv=dict(type="custom",
                     formula1='AND(LEN(TRIM(A2))<=100,SUMPRODUCT(--(TRIM(ListNamaSupplier)=TRIM(A2)))=1)',
                     prompt_title="Nama supplier (wajib)",
                     prompt="Supplier or freight company. Each name only once. Max 100 characters.",
                     error_title="Nama supplier",
                     error="This name is already in this sheet (upper or lower case and extra spaces do not count), "
                           "or it is longer than 100 characters. Each supplier only once.")),
        dict(h="NPWP", kind="opt", w=22, fmt="@", req_text="No (empty if none or not known)",
             meaning="The supplier's tax number (NPWP), kept as text: 15 or 16 digits. Copy it as printed on its "
                     "nota or faktur pajak: dots, dashes and spaces are fine. Empty if it has none or you do not "
                     "know it.",
             example="01.234.567.8-901.000", feeds="Supplier: NPWP (stored as digits only)",
             dv=dict(type="custom", formula1=npwp_dv,
                     prompt_title="NPWP",
                     prompt="15 or 16 digits. Dots, dashes and spaces are fine. Empty if none or not known.",
                     error="An NPWP has 15 or 16 digits. Only dots, dashes and spaces may be added.")),
        dict(h="PKP", kind="opt", w=9, req_text="No (empty = not known yet)",
             meaning="Is the supplier PKP (registered for PPN; it gives you a faktur pajak)? Ya or Tidak. Empty = "
                     "not known yet; fill it in when you know.",
             example="Ya", feeds="Supplier: PKP yes or no (empty = unknown)",
             dv=dict(type="list", formula1="DaftarYaTidak", prompt_title="PKP",
                     prompt="Ya or Tidak. Empty = not known yet.", error="Choose Ya or Tidak.")),
        dict(h="Alamat", kind="opt", w=36, fmt="@",
             meaning="The supplier's address (alamat).",
             example="Jl. Contoh Industri No. 5", feeds="Supplier: address",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="200",
                     prompt_title="Alamat", prompt="Optional. Max 200 characters.", error="Max 200 characters.")),
        dict(h="Telepon", kind="opt", w=18, fmt="@",
             meaning="Phone (telepon) as you dial it, with the leading 0. Two numbers: separate with '/'.",
             example="081234567890", feeds="Supplier: phone (text)",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="40",
                     prompt_title="Telepon", prompt="With the leading 0, e.g. 081234567890.",
                     error="Max 40 characters.")),
        dict(h="Tempo (hari)", kind="opt", w=11, req_text="No (empty or 0 = pays at once)",
             meaning="Days until a purchase from this supplier must be paid (tempo), whole number 0 to 365. "
                     "Empty or 0 = you pay at once (tunai).",
             example="30", feeds="Supplier: tempo days (empty = 0)",
             dv=dict(type="whole", operator="between", formula1="0", formula2="365",
                     prompt_title="Tempo (hari)",
                     prompt="Days, 0 to 365. Empty or 0 = you pay at once (tunai).",
                     error="A whole number of days from 0 to 365.")),
        dict(h="Harga sudah termasuk PPN", kind="opt", w=14, req_text="No (empty = not known yet)",
             meaning="Do this supplier's prices already include PPN (harga sudah termasuk PPN)? Ya or Tidak. A "
                     "supplier that is not PKP adds no PPN: Tidak. Empty = not known yet; fill it in when you know.",
             example="Tidak", feeds="Supplier: price list includes PPN (empty = unknown)",
             dv=dict(type="list", formula1="DaftarYaTidak", prompt_title="Harga sudah termasuk PPN",
                     prompt="Ya or Tidak. A supplier that is not PKP: Tidak.", error="Choose Ya or Tidak.")),
        dict(h="Ekspedisi", kind="opt", w=11, req_text="No (empty = Tidak)",
             meaning="Ya for a freight company (ekspedisi) that carries your goods and bills you for freight, such "
                     "as your sea-freight company. Empty = Tidak.",
             example="Tidak", feeds="Supplier: freight company or not (empty = no)",
             dv=dict(type="list", formula1="DaftarYaTidak", prompt_title="Ekspedisi",
                     prompt="Ya for a freight company. Empty = Tidak.", error="Choose Ya or Tidak.")),
        dict(h="Catatan", kind="opt", w=30, fmt="@",
             meaning="A note for me (catatan). Not imported. Example rows say 'CONTOH - hapus'.",
             example="", feeds="Not imported (read by the developer)"),
        dict(h="Cek (otomatis)", kind="auto", w=44,
             meaning="Fills itself: OK, or what is missing. Red: must be fixed before import (example rows too, "
                     "until deleted). Yellow ('Check: ...'): please look, it may be correct.",
             feeds="Not imported",
             formula=(
                 # IFERROR: an error value (#N/A ...) in this row, or in column A of any row, gives a red message
                 # instead of the error itself, which Excel's COUNTIF in the status block would skip
                 'IFERROR('
                 'IF(COUNTA($A{r}:$I{r})=0,"",'
                 # an error value in a column that no later step reads (Alamat, Telepon, Catatan) would give OK
                 'IF(SUMPRODUCT(--ISERROR($A{r}:$I{r}))>0,"' + SUPPLIER_ERROR_MSG + '",'
                 'IF(OR(LEFT(TRIM($A{r}),6)="CONTOH",ISNUMBER(SEARCH("' + EXAMPLE_NOTE + '",$I{r}))),"' + EXAMPLE_MSG + '",'
                 'IF(TRIM($A{r})="","Nama supplier missing (wajib)",'
                 'IF(SUMPRODUCT(--(TRIM(ListNamaSupplier)=TRIM($A{r})))>1,"Nama supplier used twice (dobel)",'
                 'IF(LEN(TRIM($A{r}))>100,"Nama supplier longer than 100 characters",'
                 'IF(ISNUMBER($B{r}),"' + NPWP_NUMBER_MSG + '",'
                 'IF(AND(TRIM($B{r})<>"",OR(AND(' + nr + '<>15,' + nr + '<>16),' + dr + '<>' + nr + ')),'
                 '"NPWP must be 15 or 16 digits",'
                 'IF(' + yt_bad("C") + ',"PKP must be Ya or Tidak",'
                 'IF(' + yt_bad("G") + ',"Harga sudah termasuk PPN must be Ya or Tidak",'
                 'IF(' + yt_bad("H") + ',"Ekspedisi must be Ya or Tidak",'
                 'IF(AND($F{r}<>"",NOT(ISNUMBER($F{r}))),"' + TEMPO_TEXT_MSG + '",'
                 'IF(AND($F{r}<>"",OR(N($F{r})<0,N($F{r})>365,MOD(N($F{r}),1)<>0)),'
                 '"Tempo must be whole days from 0 to 365",'
                 'IF(ISNUMBER($E{r}),"Check: Telepon stored as a number (leading 0 lost?)",'
                 'IF(AND(TRIM($C{r})="Ya",TRIM($B{r})=""),"Check: PKP is Ya but NPWP is empty",'
                 'IF(AND(TRIM($G{r})="Ya",TRIM($C{r})="Tidak"),"Check: Harga sudah termasuk PPN is Ya but PKP is Tidak",'
                 '"OK"' + ")" * 16 + ',"' + SUPPLIER_ERROR_MSG + '")'
             )),
    ]


SUPPLIER_EXAMPLES = [
    {"Nama supplier": "CONTOH PT Bahan Interior", "NPWP": "01.234.567.8-901.000", "PKP": "Ya",
     "Alamat": "Jl. Contoh Industri No. 5", "Telepon": "081200000001", "Tempo (hari)": 30,
     "Harga sudah termasuk PPN": "Tidak", "Ekspedisi": "Tidak",
     "Catatan": EXAMPLE_NOTE + " (PKP supplier; NPWP with dots and dashes is fine)"},
    {"Nama supplier": "CONTOH UD Plafon PVC", "PKP": "Tidak", "Alamat": "Jl. Contoh Pasar No. 7",
     "Telepon": "081200000002", "Tempo (hari)": 0, "Harga sudah termasuk PPN": "Tidak", "Ekspedisi": "Tidak",
     "Catatan": EXAMPLE_NOTE + " (not PKP: no PPN; NPWP not known, so left empty; Tempo 0 = pays at once)"},
    {"Nama supplier": "CONTOH Ekspedisi Laut", "Alamat": "Jl. Contoh Pelabuhan No. 9", "Telepon": "081200000003",
     "Tempo (hari)": 14, "Ekspedisi": "Ya",
     "Catatan": EXAMPLE_NOTE + " (freight company: Ekspedisi Ya; PKP empty = not known yet)"},
]


def utang_lama_columns():
    """Sheet 'Utang lama' (version 4): the old store's unpaid supplier notas. Not imported (consultant question 11)."""
    return [
        dict(h="Supplier", kind="req", w=34, fmt="@",
             meaning="Nama supplier, sama seperti di sheet 'Supplier' (kolom 'Nama supplier'). Huruf besar/kecil dan "
                     "spasi tambahan tidak apa-apa. Supplier yang belum ada: tambahkan dulu di sheet 'Supplier'.",
             example="CONTOH PT Bahan Interior",
             feeds="Not imported (consultant question 11). Matched to sheet Supplier like Barang K",
             dv=dict(type="custom", formula1='SUMPRODUCT(--(TRIM(ListNamaSupplier)=TRIM(A2)))>0',
                     prompt_title="Supplier (wajib)",
                     prompt="Nama yang sama seperti di sheet 'Supplier'. Belum ada? Tambahkan dulu di sana.",
                     error_title="Supplier",
                     error="Nama ini tidak ada di sheet 'Supplier'. Tambahkan supplier itu dulu di sheet 'Supplier'.")),
        dict(h="Nomor nota supplier", kind="req", w=22, fmt="@",
             meaning="Nomor nota atau faktur dari supplier, seperti tertulis di kertasnya. Kalau tidak ada nomor, tulis "
                     "sesuatu yang mudah dikenali, misalnya 'tanpa nomor 12 Nov'. Satu nomor hanya sekali per "
                     "supplier. Maks. 40 karakter.",
             example="INV-2026-0815", feeds="Not imported. Named in the catatan of each utang_supplier_lama payment",
             dv=dict(type="custom",
                     formula1='AND(LEN(TRIM(B2))<=40,SUMPRODUCT((TRIM(ListSupplierUtangLama)=TRIM(A2))*'
                              '(TRIM(ListNomorUtangLama)=TRIM(B2)))=1)',
                     prompt_title="Nomor nota supplier (wajib)",
                     prompt="Seperti tertulis di nota supplier. Satu nomor hanya sekali per supplier.",
                     error_title="Nomor nota supplier",
                     error="Nomor ini sudah ada untuk supplier yang sama, atau lebih dari 40 karakter.")),
        dict(h="Tanggal", kind="req", w=13, fmt="d mmm yyyy",
             meaning="Tanggal nota supplier. Kalau tidak tahu persis, tanggal kira-kira. Ketik tanggal seperti biasa "
                     "di Excel Anda, lalu lihat apakah bulannya benar.",
             example="15 Nov 2026", feeds="Not imported",
             dv=dict(type="date", operator="greaterThanOrEqual", formula1="DATE(2010,1,1)",
                     prompt_title="Tanggal (wajib)",
                     prompt="Tanggal nota supplier (kira-kira boleh). Periksa bulannya setelah diketik.",
                     error="Ketik sebuah tanggal, tahun 2010 atau sesudahnya.")),
        dict(h="Jatuh tempo", kind="opt", w=13, fmt="d mmm yyyy",
             meaning="Tanggal nota ini harus dibayar, kalau ada. Boleh kosong. Tidak boleh sebelum Tanggal.",
             example="15 Des 2026", feeds="Not imported",
             dv=dict(type="custom", formula1="AND(ISNUMBER(D2),D2>=N(C2))",
                     prompt_title="Jatuh tempo",
                     prompt="Boleh kosong. Tidak boleh sebelum Tanggal.",
                     error="Ketik sebuah tanggal, sama dengan atau sesudah Tanggal.")),
        dict(h="Sisa yang masih harus dibayar (Rp)", kind="req", w=17, fmt="#,##0",
             meaning="Rupiah yang masih harus dibayar ke supplier untuk nota ini (sesudah dikurangi yang sudah "
                     "dibayar). Angka saja, tanpa 'Rp', titik atau koma: ketik 2500000.",
             example="2500000", feeds="Not imported",
             dv=dict(type="whole", operator="greaterThanOrEqual", formula1="1",
                     prompt_title="Sisa (wajib)",
                     prompt="Rupiah bulat, angka saja (2500000). Tanpa 'Rp', titik atau koma.",
                     error_title="Sisa",
                     error="Rupiah bulat, angka saja, lebih dari 0. Tanpa titik, koma atau 'Rp'.")),
        dict(h="Catatan", kind="opt", w=30, fmt="@",
             meaning="Catatan untuk saya (catatan). Utang untuk barang Toko kedua (wall panel, plafon PVC): tulis "
                     "'Toko kedua' di sini; utang itu dibayar oleh Toko kedua saja. Baris contoh berisi 'CONTOH - hapus'.",
             example="sudah dicicil 1 juta",
             feeds="Not imported. 'Toko kedua' here: the debt is paid by store 2 only (spec 4.8, decision 133)",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="200",
                     prompt_title="Catatan", prompt="Boleh kosong. Maks. 200 karakter.",
                     error="Maks. 200 karakter.")),
        dict(h="Cek (otomatis)", kind="auto", w=44,
             meaning="Fills itself: OK, or what is missing. Red: must be fixed (example rows too, until deleted). "
                     "Yellow ('Check: ...'): please look, it may be correct.",
             feeds="Not imported",
             formula=(
                 'IFERROR('
                 'IF(COUNTA($A{r}:$F{r})=0,"",'
                 'IF(SUMPRODUCT(--ISERROR($A{r}:$F{r}))>0,"' + UTANG_ERROR_MSG + '",'
                 'IF(OR(LEFT(TRIM($A{r}),6)="CONTOH",ISNUMBER(SEARCH("' + EXAMPLE_NOTE + '",$F{r}))),"' + EXAMPLE_MSG + '",'
                 'IF(TRIM($A{r})="","Supplier missing (wajib)",'
                 'IF(SUMPRODUCT((TRIM(ListNamaSupplier)=TRIM($A{r}))*(ListCekSupplier<>"' + EXAMPLE_MSG + '"))=0,'
                 '"Supplier not in sheet Supplier (add it there first)",'
                 'IF(TRIM($B{r})="","Nomor nota supplier missing (wajib)",'
                 'IF(LEN(TRIM($B{r}))>40,"Nomor nota supplier longer than 40 characters",'
                 'IF(SUMPRODUCT((TRIM(ListSupplierUtangLama)=TRIM($A{r}))*(TRIM(ListNomorUtangLama)=TRIM($B{r})))>1,'
                 '"Same supplier and Nomor nota twice (dobel)",'
                 'IF($C{r}="","Tanggal missing (wajib)",'
                 'IF(OR(NOT(ISNUMBER($C{r})),N($C{r})<DATE(2010,1,1)),"Tanggal must be a date (2010 or later)",'
                 'IF($C{r}>TODAY(),"Tanggal is in the future",'
                 'IF(AND($D{r}<>"",NOT(ISNUMBER($D{r}))),"Jatuh tempo must be a date",'
                 'IF(AND($D{r}<>"",N($D{r})<$C{r}),"Jatuh tempo before Tanggal",'
                 'IF($E{r}="","Sisa missing (wajib)",'
                 'IF(NOT(ISNUMBER($E{r})),"Sisa must be a number (digits only)",'
                 'IF(OR(MOD($E{r},1)<>0,$E{r}<=0),"Sisa must be whole rupiah, above 0",'
                 'IF(ISNUMBER($B{r}),"Check: Nomor nota stored as a number (leading 0 lost?)",'
                 'IF($E{r}<1000,"Check: Sisa below Rp 1,000",'
                 # both stores buy in the app from 1 Jan 2027: a 2027 date is not an old debt
                 'IF($C{r}>=DATE(2027,1,1),"' + UTANG_2027_MSG + '",'
                 '"OK"' + ")" * 19 + ',"' + UTANG_ERROR_MSG + '")'
             )),
    ]


UTANG_2027_MSG = "Check: Tanggal in 2027 (purchases from 2027, of both stores, are entered in the app)"

UTANG_LAMA_EXAMPLES = [
    {"Supplier": "CONTOH PT Bahan Interior", "Nomor nota supplier": "INV-2026-0815",
     "Tanggal": datetime.date(2026, 11, 15), "Jatuh tempo": datetime.date(2026, 12, 15),
     "Sisa yang masih harus dibayar (Rp)": 12500000, "Catatan": EXAMPLE_NOTE + " (satu baris = satu nota supplier)"},
    {"Supplier": "CONTOH UD Plafon PVC", "Nomor nota supplier": "tanpa nomor 2 Des",
     "Tanggal": datetime.date(2026, 12, 2), "Sisa yang masih harus dibayar (Rp)": 3600000,
     "Catatan": TOKO_KEDUA_NOTE + " - " + EXAMPLE_NOTE + " (barang Toko kedua: dibayar Toko kedua; nota tanpa nomor; "
                                                  "jatuh tempo tidak diketahui)"},
]


def piutang_awal_columns():
    """Sheet 'Piutang awal' (version 3): the owner's own list of unpaid customer notas, read by muat-saldo-awal.mjs."""
    belum_or_ya = 'SUMPRODUCT(--(DaftarSudahDicek=TRIM($H{r})))=0'
    return [
        dict(h="Kode pelanggan", kind="req", w=17, fmt="@",
             meaning="Kode pelanggan dari sheet 'Pelanggan' (kolom 'Kode pelanggan'). Pelanggan yang belum ada: "
                     "tambahkan dulu di sheet 'Pelanggan'. Nama pelanggan muncul sendiri di kolom berikutnya.",
             example="P0001", feeds="piutang_awal.pelanggan_id (through pelanggan.kode_kunci)",
             dv=dict(type="custom", formula1="SUMPRODUCT(--(TRIM(ListKodePelanggan)=TRIM(A2)))>0",
                     prompt_title="Kode pelanggan (wajib)",
                     prompt="Kode yang ada di sheet 'Pelanggan'. Nama pelanggan muncul sendiri.",
                     error_title="Kode pelanggan",
                     error="Kode ini tidak ada di sheet 'Pelanggan'. Tambahkan pelanggan itu dulu di sana.")),
        dict(h="Nama pelanggan (otomatis)", kind="auto", w=28,
             meaning="Muncul sendiri dari sheet 'Pelanggan', supaya Anda lihat pelanggannya benar. '?' berarti kode "
                     "tidak ada di sheet 'Pelanggan'. Jangan diketik.",
             feeds="Not imported",
             # exact match, no wildcards (* and ? in a code are plain characters); LOOKUP(2,1/...) takes the last match
             formula='IF(TRIM($A{r})="","",IFERROR(LOOKUP(2,1/(TRIM(ListKodePelanggan)=TRIM($A{r})),'
                     'ListNamaPelanggan)&"","?"))'),
        dict(h="Toko", kind="req", w=13,
             meaning="Toko yang memiliki piutang ini: CV atau Toko kedua. Piutang dari penjualan tahun 2026: CV "
                     "(keputusan sementara, sampai konsultan pajak menjawab pertanyaan 11). Toko kedua tidak punya "
                     "piutang dari 2026, jadi barisnya tidak diharapkan (tidak dimuat).",
             example="CV", feeds="piutang_awal.toko_id (CV → CV, Toko kedua → TOKO2); one batch per store",
             dv=dict(type="list", formula1="DaftarToko", prompt_title="Toko (wajib)",
                     prompt="CV. Toko kedua tidak punya piutang dari 2026 (barisnya tidak diharapkan).",
                     error="Pilih CV atau Toko kedua.")),
        dict(h="Nomor nota / catatan", kind="opt", w=20, fmt="@", req_text="No (empty = the app makes a number)",
             meaning="Rujukan Anda sendiri: nomor nota kertas, atau halaman buku catatan ('Buku hal. 12'). Boleh "
                     "kosong: aplikasi membuat nomor sendiri (AWAL-kode-1, AWAL-kode-2, ...). Kalau diisi, nomor yang "
                     "sama tidak boleh dua kali di satu toko, dan jangan mulai dengan 'AWAL-'. Maks. 40 karakter.",
             example="Nota 0457", feeds="piutang_awal.nomor_asal (empty: AWAL-<kode>-<n>, made by the load tool)",
             dv=dict(type="custom",
                     formula1='AND(LEN(TRIM(D2))<=40,LEFT(UPPER(TRIM(D2)),5)<>"AWAL-",'
                              'SUMPRODUCT((TRIM(ListNomorPiutang)=TRIM(D2))*(TRIM(ListTokoPiutang)=TRIM(C2))*'
                              '(LEFT(TRIM(ListKodePiutang),6)<>"CONTOH"))<=1)',
                     prompt_title="Nomor nota / catatan",
                     prompt="Nomor nota kertas atau halaman buku. Boleh kosong: aplikasi membuat nomor sendiri.",
                     error_title="Nomor nota / catatan",
                     error="Nomor ini sudah dipakai di toko yang sama, mulai dengan 'AWAL-' (dipakai aplikasi), "
                           "atau lebih dari 40 karakter.")),
        dict(h="Tanggal jual", kind="req", w=13, fmt="d mmm yyyy",
             meaning="Tanggal nota (tanggal jual). Kalau tidak tahu persis, tanggal kira-kira. Kalau satu baris berisi "
                     "total satu pelanggan (notanya tidak diketahui): tulis tanggal nota tertua. Ketik tanggal seperti "
                     "biasa di Excel Anda, lalu lihat apakah bulannya benar. Paling lambat 31 Des 2026, hari "
                     "terakhir sebelum toko mulai berjualan di aplikasi (CV dan Toko kedua sama).",
             example="14 Nov 2026", feeds="piutang_awal.tanggal_asal (kept as the customer's own date)",
             dv=dict(type="date", operator="between", formula1="DATE(2010,1,1)", formula2="DATE(2026,12,31)",
                     prompt_title="Tanggal jual (wajib)",
                     prompt="Tanggal nota (kira-kira boleh). Baris total per pelanggan: tanggal tertua. Periksa "
                            "bulannya setelah diketik.",
                     error="Ketik sebuah tanggal dari tahun 2010 sampai 31 Des 2026.")),
        dict(h="Jatuh tempo", kind="opt", w=13, fmt="d mmm yyyy",
             req_text="No (empty = the store's first selling day)",
             meaning="Tanggal piutang ini harus dibayar. Boleh kosong: kosong berarti jatuh tempo pada hari jual "
                     "pertama toko di aplikasi (Minggu 3 Jan 2027, sama untuk CV dan Toko kedua). Tidak boleh "
                     "sebelum Tanggal jual.",
             example="14 Des 2026", feeds="piutang_awal.jatuh_tempo (empty: the store's first selling day)",
             dv=dict(type="custom", formula1="AND(ISNUMBER(F2),F2>=N(E2))",
                     prompt_title="Jatuh tempo",
                     prompt="Boleh kosong (= hari jual pertama toko di aplikasi). Tidak boleh sebelum Tanggal jual.",
                     error="Ketik sebuah tanggal, sama dengan atau sesudah Tanggal jual.")),
        dict(h="Sisa yang masih harus dibayar (Rp)", kind="req", w=17, fmt="#,##0",
             meaning="Rupiah yang masih harus dibayar pelanggan (sesudah dikurangi cicilan yang sudah masuk). Angka "
                     "saja, tanpa 'Rp', titik atau koma: ketik 2500000.",
             example="2500000", feeds="piutang_awal.jumlah (> 0, whole rupiah, no PPN)",
             dv=dict(type="whole", operator="greaterThanOrEqual", formula1="1",
                     prompt_title="Sisa (wajib)",
                     prompt="Rupiah bulat, angka saja (2500000). Tanpa 'Rp', titik atau koma.",
                     error_title="Sisa",
                     error="Rupiah bulat, angka saja, lebih dari 0. Tanpa titik, koma atau 'Rp'.")),
        dict(h="Sudah dicek dengan pelanggan?", kind="opt", w=14, req_text="No (empty = Belum)",
             meaning="Ya kalau pelanggan sudah membenarkan jumlah ini; Belum (atau kosong) kalau belum. Baris "
                     "'Belum' tetap dimuat, tetapi tercantum di laporan pemuatan, supaya Anda ingat untuk mengecek.",
             example="Belum",
             feeds="Not a field: Belum rows are listed in the load report and their catatan says so (4.5)",
             dv=dict(type="list", formula1="DaftarSudahDicek", prompt_title="Sudah dicek dengan pelanggan?",
                     prompt="Ya = pelanggan sudah membenarkan jumlahnya. Kosong = Belum.",
                     error="Pilih Ya atau Belum.")),
        dict(h="Catatan", kind="opt", w=30, fmt="@",
             meaning="Catatan untuk saya, misalnya 'sudah dicicil 2 kali'. Ikut dimuat sebagai catatan piutang. Baris "
                     "contoh berisi 'CONTOH - hapus'.",
             example="sudah dicicil 2 kali", feeds="piutang_awal.catatan",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="200",
                     prompt_title="Catatan", prompt="Boleh kosong. Maks. 200 karakter.",
                     error="Maks. 200 karakter.")),
        dict(h="Cek (otomatis)", kind="auto", w=50,
             meaning="Fills itself: OK, or what is missing. Red: must be fixed before the load (example rows too, "
                     "until deleted). Yellow ('Check: ...'): please look, it may be correct. '" + BELUM_DICEK_MSG +
                     "', without colour: the row is fine but not yet confirmed with the customer.",
             feeds="Not imported",
             formula=(
                 'IFERROR('
                 # column B is a formula: Excel's COUNTA counts its "" as filled, so B is left out of the empty test
                 'IF(COUNTA($A{r},$C{r}:$I{r})=0,"",'
                 'IF(SUMPRODUCT(--ISERROR($A{r}:$I{r}))>0,"' + PIUTANG_ERROR_MSG + '",'
                 'IF(OR(LEFT(TRIM($A{r}),6)="CONTOH",ISNUMBER(SEARCH("' + EXAMPLE_NOTE + '",$I{r}))),"' + EXAMPLE_MSG + '",'
                 'IF(TRIM($A{r})="","Kode pelanggan missing (wajib)",'
                 'IF(SUMPRODUCT(--(TRIM(ListKodePelanggan)=TRIM($A{r})))=0,"Kode pelanggan not in sheet Pelanggan",'
                 'IF(TRIM($C{r})="","Toko missing (wajib)",'
                 'IF(SUMPRODUCT(--(DaftarToko=TRIM($C{r})))=0,"Toko must be CV or Toko kedua",'
                 'IF(LEN(TRIM($D{r}))>40,"Nomor nota / catatan longer than 40 characters",'
                 'IF(LEFT(UPPER(TRIM($D{r})),5)="AWAL-","Nomor nota must not start with AWAL- (the app makes those)",'
                 # example rows (code starting with CONTOH) are left out, so a real row may reuse their numbers
                 'IF(AND(TRIM($D{r})<>"",SUMPRODUCT((TRIM(ListNomorPiutang)=TRIM($D{r}))*'
                 '(TRIM(ListTokoPiutang)=TRIM($C{r}))*(LEFT(TRIM(ListKodePiutang),6)<>"CONTOH"))>1),'
                 '"Nomor nota used twice in one store (dobel)",'
                 'IF($E{r}="","Tanggal jual missing (wajib)",'
                 'IF(OR(NOT(ISNUMBER($E{r})),N($E{r})<DATE(2010,1,1)),"Tanggal jual must be a date (2010 or later)",'
                 'IF($E{r}>TODAY(),"Tanggal jual is in the future",'
                 'IF(AND(TRIM($C{r})="CV",$E{r}>=DATE(2027,1,1)),'
                 '"CV: Tanggal jual in 2027 (CV sales from 1 Jan 2027 are notas in the app)",'
                 'IF(AND(TRIM($C{r})="Toko kedua",$E{r}>=DATE(2027,1,1)),"' + TK2027_MSG + '",'
                 'IF(TRIM($C{r})="Toko kedua","' + TK2026_MSG + '",'
                 'IF(AND($F{r}<>"",NOT(ISNUMBER($F{r}))),"Jatuh tempo must be a date",'
                 'IF(AND($F{r}<>"",N($F{r})<$E{r}),"Jatuh tempo before Tanggal jual",'
                 'IF($G{r}="","Sisa missing (wajib)",'
                 'IF(NOT(ISNUMBER($G{r})),"Sisa must be a number (digits only)",'
                 'IF(OR(MOD($G{r},1)<>0,$G{r}<=0),"Sisa must be whole rupiah, above 0",'
                 'IF(AND(TRIM($H{r})<>"",' + belum_or_ya + '),"Sudah dicek must be Ya or Belum",'
                 'IF(ISNUMBER($D{r}),"Check: Nomor nota stored as a number (leading 0 lost?)",'
                 'IF($G{r}<1000,"Check: Sisa below Rp 1,000",'
                 'IF(COUNTIFS(ListKodePiutang,$A{r},ListTanggalPiutang,$E{r},ListSisaPiutang,$G{r})>1,'
                 '"Check: same customer, Tanggal jual and Sisa twice",'
                 'IF(TRIM($H{r})<>"Ya","' + BELUM_DICEK_MSG + '","OK"' + ")" * 26 + ',"' + PIUTANG_ERROR_MSG + '")'
             )),
    ]


PIUTANG_EXAMPLES = [
    {"Kode pelanggan": "CONTOH-P0001", "Toko": "CV", "Nomor nota / catatan": "Nota 0457",
     "Tanggal jual": datetime.date(2026, 11, 14), "Jatuh tempo": datetime.date(2026, 12, 14),
     "Sisa yang masih harus dibayar (Rp)": 2500000, "Sudah dicek dengan pelanggan?": "Ya",
     "Catatan": EXAMPLE_NOTE + " (satu baris = satu nota yang belum lunas)"},
    {"Kode pelanggan": "CONTOH-P0001", "Toko": "CV", "Nomor nota / catatan": "Buku hal. 12",
     "Tanggal jual": datetime.date(2026, 12, 2), "Sisa yang masih harus dibayar (Rp)": 750000,
     "Sudah dicek dengan pelanggan?": "Belum",
     "Catatan": EXAMPLE_NOTE + " (jatuh tempo kosong = hari jual pertama)"},
    {"Kode pelanggan": "CONTOH-P0002", "Toko": "CV", "Tanggal jual": datetime.date(2026, 9, 1),
     "Sisa yang masih harus dibayar (Rp)": 12000000,
     "Catatan": EXAMPLE_NOTE + " (notanya tidak diketahui: satu baris per pelanggan, total dan tanggal tertua; "
                               "nomor kosong = aplikasi membuat nomor)"},
]

WA_TEMPLATE = (
    "Selamat siang Bapak/Ibu [nama]. Kami dari [nama toko]. Kami sedang merapikan catatan sebelum memakai sistem kasir "
    "baru mulai Januari 2027. Menurut catatan kami, masih ada tagihan Rp [jumlah] untuk pembelian tanggal [tanggal] "
    "([nomor nota, kalau ada]). Mohon dibantu dicek apakah jumlah ini sesuai dengan catatan Bapak/Ibu. Kalau ada "
    "perbedaan, mohon dikabari, nanti kami cocokkan bersama. Terima kasih.")
WA_TEMPLATE_TOTAL = (
    "Kalau tagihannya dari beberapa nota (satu baris total per pelanggan), ganti kalimat tagihannya dengan: "
    "\"Menurut catatan kami, total tagihan yang belum dibayar Rp [jumlah], untuk pembelian sejak tanggal "
    "[tanggal tertua].\"")

BARANG_EXAMPLES = [
    {"Kode barang": "CONTOH-PLY18", "Nama barang": "CONTOH Plywood 18 mm 122 x 244",
     "ID/Kode SKU Toqoo": "TQ-CONTOH-1, TQ-CONTOH-2", "Kategori": "Plywood", "Toko pemilik": "CV",
     "Satuan dasar": "lembar", "Tebal (mm)": 18, "Ukuran lembar": "122 x 244 cm",
     "Volume per satuan dasar (m3)": 0.05358, "Stok minimum": 10, "Supplier utama": "CONTOH PT Bahan Interior",
     "Merek": "CONTOH Merek",
     "Catatan": EXAMPLE_NOTE + " (two Toqoo items became one item)"},
    {"Kode barang": "CONTOH-PLF-PTH", "Nama barang": "CONTOH Plafon PVC putih 20 cm x 4 m",
     "ID/Kode SKU Toqoo": "TQ-CONTOH-3", "Kategori": "Plafon PVC", "Toko pemilik": "Toko kedua",
     "Satuan dasar": "batang", "Tebal (mm)": 8, "Ukuran lembar": "20 x 400 cm",
     "Stok minimum": 30, "Supplier utama": "CONTOH UD Plafon PVC",
     "Catatan": EXAMPLE_NOTE + " (volume left empty: optional now)"},
    {"Kode barang": "CONTOH-LEM-1KG", "Nama barang": "CONTOH Lem HPL kaleng 1 kg",
     "ID/Kode SKU Toqoo": "TQ-CONTOH-4", "Kategori": "Lem", "Toko pemilik": "CV",
     "Satuan dasar": "kaleng", "Stok minimum": 24, "Supplier utama": "CONTOH PT Bahan Interior",
     "Catatan": EXAMPLE_NOTE + " (sold per kaleng and per dus of 12)"},
    {"Kode barang": "CONTOH-EDG-22", "Nama barang": "CONTOH Edging PVC 22 mm putih",
     "ID/Kode SKU Toqoo": "TQ-CONTOH-5", "Kategori": "Edging & list", "Toko pemilik": "CV",
     "Satuan dasar": "meter", "Stok minimum": 100, "Supplier utama": "CONTOH PT Bahan Interior",
     "Catatan": EXAMPLE_NOTE + " (sold per meter, also 2,5 meter)", "Boleh dijual pecahan": "Ya"},
]

SATUAN_EXAMPLES = [
    {"Kode barang": "CONTOH-PLY18", "Satuan jual": "lembar", "Isi (berapa satuan dasar)": 1,
     "Harga Standar": 350000, "Harga Tukang": 340000, "Harga Langganan": 330000, "Harga modal": 300000,
     "Catatan": EXAMPLE_NOTE},
    {"Kode barang": "CONTOH-PLF-PTH", "Satuan jual": "batang", "Isi (berapa satuan dasar)": 1,
     "Harga Standar": 25000, "Harga Tukang": 24000, "Catatan": EXAMPLE_NOTE + " (no Langganan yet)"},
    {"Kode barang": "CONTOH-PLF-PTH", "Satuan jual": "dus", "Isi (berapa satuan dasar)": 15,
     "Harga Standar": 360000, "Harga Tukang": 345000, "Harga modal": 300000,
     "Catatan": EXAMPLE_NOTE + " (no Langganan yet; the supplier's price list is per dus)"},
    {"Kode barang": "CONTOH-LEM-1KG", "Satuan jual": "kaleng", "Isi (berapa satuan dasar)": 1,
     "Harga Standar": 85000, "Harga Tukang": 80000, "Harga Langganan": 78000, "Catatan": EXAMPLE_NOTE},
    {"Kode barang": "CONTOH-LEM-1KG", "Satuan jual": "dus", "Isi (berapa satuan dasar)": 12,
     "Harga Standar": 990000, "Harga Tukang": 940000, "Harga Langganan": 920000, "Harga modal": 840000,
     "Catatan": EXAMPLE_NOTE},
    {"Kode barang": "CONTOH-EDG-22", "Satuan jual": "meter", "Isi (berapa satuan dasar)": 1,
     "Harga Standar": 3500, "Harga Tukang": 3200, "Harga Langganan": 3000, "Harga modal": 2500,
     "Catatan": EXAMPLE_NOTE},
]

KATEGORI = ["HPL", "Plywood", "PVC board", "Plafon PVC", "Wall panel", "Lem", "Hardware",
            "Edging & list", "Lain-lain"]
SATUAN = ["lembar", "keping", "batang", "dus", "kotak", "kaleng", "set", "pcs", "meter", "roll", "sak", "kg"]
TOKO = ["CV", "Toko kedua"]
YA_TIDAK = ["Ya", "Tidak"]
DAFTAR_ROWS = 40  # rows 2..41 for categories and units


def build_barang(path):
    wb = Workbook()
    ws_p = wb.active
    ws_p.title = "Petunjuk"
    ws_b = wb.create_sheet("Barang")
    ws_s = wb.create_sheet("Satuan & Harga")
    ws_u = wb.create_sheet("Supplier")
    ws_l = wb.create_sheet("Utang lama")
    ws_d = wb.create_sheet("Daftar")

    # defined names
    add_name(wb, "DaftarToko", "Daftar!$A$2:$A$3")
    add_name(wb, "DaftarYaTidak", "Daftar!$D$2:$D$3")
    # list sources end at the last filled cell, so the dropdowns have no blank entries
    for name, col in (("DaftarKategori", "B"), ("DaftarSatuan", "C")):
        full = f"Daftar!${col}$2:${col}${1 + DAFTAR_ROWS}"
        add_name(wb, name, f"Daftar!${col}$2:INDEX({full},COUNTA({full}))")
    add_name(wb, "ListKodeBarang", f"Barang!$A$2:$A${LAST_BARANG}")
    add_name(wb, "ListNamaBarang", f"Barang!$B$2:$B${LAST_BARANG}")
    add_name(wb, "ListToqoo", f"Barang!$C$2:$C${LAST_BARANG}")
    add_name(wb, "ListTokoBarang", f"Barang!$E$2:$E${LAST_BARANG}")
    add_name(wb, "ListSatuanDasar", f"Barang!$F$2:$F${LAST_BARANG}")
    add_name(wb, "ListKodeSH", f"'Satuan & Harga'!$A$2:$A${LAST_SATUAN}")
    add_name(wb, "ListSatuanSH", f"'Satuan & Harga'!$B$2:$B${LAST_SATUAN}")
    add_name(wb, "ListModalSH", f"'Satuan & Harga'!$G$2:$G${LAST_SATUAN}")
    add_name(wb, "ListNamaSupplier", f"Supplier!$A$2:$A${LAST_SUPPLIER}")
    add_name(wb, "ListCekSupplier", f"Supplier!$J$2:$J${LAST_SUPPLIER}")
    add_name(wb, "ListSupplierUtangLama", f"'Utang lama'!$A$2:$A${LAST_UTANG_LAMA}")
    add_name(wb, "ListNomorUtangLama", f"'Utang lama'!$B$2:$B${LAST_UTANG_LAMA}")
    # hidden helpers on Daftar: the digits "0".."9" for the NPWP check, and the number of real (non-example)
    # supplier names, so Barang warns about Supplier utama only once sheet Supplier holds suppliers
    add_name(wb, "DigitChars", "Daftar!$G$2:$G$11")
    add_name(wb, "JumlahSupplier", "Daftar!$H$2")

    bcols = barang_columns()
    scols = satuan_columns()
    ucols = supplier_columns()
    lcols = utang_lama_columns()
    build_data_sheet(ws_b, bcols, LAST_BARANG, "C2", BARANG_EXAMPLES)
    build_data_sheet(ws_s, scols, LAST_SATUAN, "B2", SATUAN_EXAMPLES)
    build_data_sheet(ws_u, ucols, LAST_SUPPLIER, "B2", SUPPLIER_EXAMPLES)
    build_data_sheet(ws_l, lcols, LAST_UTANG_LAMA, "B2", UTANG_LAMA_EXAMPLES)
    add_cek_formatting(ws_b, "P", LAST_BARANG, reminder=MODAL_MSG)
    add_cek_formatting(ws_s, "L", LAST_SATUAN)
    add_cek_formatting(ws_u, "J", LAST_SUPPLIER)
    add_cek_formatting(ws_l, "G", LAST_UTANG_LAMA)
    # red on a supplier name that is not in sheet Supplier, and on a nota number repeated for the same supplier
    ws_l.conditional_formatting.add(f"A2:A{LAST_UTANG_LAMA}", FormulaRule(
        formula=['IFERROR(AND(TRIM($A2)<>"",SUMPRODUCT(--(TRIM(ListNamaSupplier)=TRIM($A2)))=0),FALSE)'],
        fill=FILL_RED, font=FONT_RED))
    ws_l.conditional_formatting.add(f"B2:B{LAST_UTANG_LAMA}", FormulaRule(
        formula=['IFERROR(AND(TRIM($B2)<>"",SUMPRODUCT((TRIM(ListSupplierUtangLama)=TRIM($A2))*'
                 '(TRIM(ListNomorUtangLama)=TRIM($B2)))>1),FALSE)'],
        fill=FILL_RED, font=FONT_RED))
    # red on a supplier name that repeats another row (trimmed, without case)
    ws_u.conditional_formatting.add(f"A2:A{LAST_SUPPLIER}", FormulaRule(
        formula=['AND(TRIM($A2)<>"",SUMPRODUCT(--(TRIM(ListNamaSupplier)=TRIM($A2)))>1)'],
        fill=FILL_RED, font=FONT_RED))
    # red on duplicate codes and Toqoo IDs in Barang, unknown codes in Satuan & Harga
    ws_b.conditional_formatting.add(f"A2:A{LAST_BARANG}", FormulaRule(
        formula=['AND($A2<>"",COUNTIF(ListKodeBarang,$A2)>1)'], fill=FILL_RED, font=FONT_RED))
    ws_b.conditional_formatting.add(f"C2:C{LAST_BARANG}", FormulaRule(
        formula=['AND($C2<>"",SUMPRODUCT(--(ListToqoo=$C2))>1)'], fill=FILL_RED, font=FONT_RED))
    ws_s.conditional_formatting.add(f"A2:A{LAST_SATUAN}", FormulaRule(
        formula=['AND($A2<>"",COUNTIF(ListKodeBarang,$A2)=0)'], fill=FILL_RED, font=FONT_RED))

    # Daftar
    heads = ["Toko pemilik", "Kategori", "Satuan", "Ya/Tidak"]
    for i, h in enumerate(heads, start=1):
        style_daftar_header(ws_d.cell(row=1, column=i, value=h))
    for i, v in enumerate(TOKO, start=2):
        ws_d.cell(row=i, column=1, value=v)
    for i, v in enumerate(YA_TIDAK, start=2):
        ws_d.cell(row=i, column=4, value=v)
    for r in range(2, 2 + DAFTAR_ROWS):
        for col, values in ((2, KATEGORI), (3, SATUAN)):
            c = ws_d.cell(row=r, column=col)
            idx = r - 2
            if idx < len(values):
                c.value = values[idx]
            c.fill = FILL_EDIT
            c.number_format = "@"
            c.protection = Protection(locked=False)
    ws_d.column_dimensions["A"].width = 16
    ws_d.column_dimensions["B"].width = 20
    ws_d.column_dimensions["C"].width = 14
    ws_d.column_dimensions["D"].width = 10
    ws_d.column_dimensions["E"].width = 3
    ws_d.column_dimensions["F"].width = 80
    # hidden check helpers (column G: digits for the NPWP check; H2: real supplier names in sheet Supplier)
    style_daftar_header(ws_d.cell(row=1, column=7, value="Angka (cek)"))
    for k in range(10):
        c = ws_d.cell(row=2 + k, column=7, value=str(k))
        c.number_format = "@"
    style_daftar_header(ws_d.cell(row=1, column=8, value="Supplier (cek)"))
    ws_d.cell(row=2, column=8,
              value='=IFERROR(SUMPRODUCT((TRIM(ListNamaSupplier)<>"")*(ListCekSupplier<>"' + EXAMPLE_MSG + '")),0)')
    ws_d.column_dimensions["G"].hidden = True
    ws_d.column_dimensions["H"].hidden = True
    notes = [
        "Lists behind the dropdowns (daftar pilihan).",
        "Kategori and Satuan (yellow cells): add new entries directly below the last one, with no empty cell in "
        "between, and do not empty a cell in the middle of a list. An entry after an empty cell does not appear "
        "in the dropdown.",
        "Renaming an entry does not change rows already filled; those rows then show 'not in list' in Cek.",
        "Toko pemilik: do not change. The app links 'CV' and 'Toko kedua' to the two stores; the second "
        "store's real name comes with job 8.",
        "Ya/Tidak (for sheet 'Supplier' and column 'Boleh dijual pecahan' in sheet 'Barang'): do not change; the "
        "app reads these exact words.",
        "This sheet is protected without a password only to prevent accidental edits of the store list and "
        "Ya/Tidak.",
    ]
    for i, t in enumerate(notes, start=1):
        c = ws_d.cell(row=i, column=6, value=t)
        c.alignment = WRAP_TOP
        if i == 1:
            c.font = Font(bold=True)
    ws_d.freeze_panes = "A2"
    ws_d.protection.sheet = True
    ws_d.protection.formatCells = False
    ws_d.protection.formatColumns = False

    # Petunjuk
    bm = f"Barang!$P$2:$P${LAST_BARANG}"
    be = f"Barang!$E$2:$E${LAST_BARANG}"
    sk = f"'Satuan & Harga'!$L$2:$L${LAST_SATUAN}"
    sj = f"'Satuan & Harga'!$K$2:$K${LAST_SATUAN}"
    uj = f"Supplier!$J$2:$J${LAST_SUPPLIER}"
    lg = f"'Utang lama'!$G$2:$G${LAST_UTANG_LAMA}"
    le = f"'Utang lama'!$E$2:$E${LAST_UTANG_LAMA}"
    lf = f"'Utang lama'!$F$2:$F${LAST_UTANG_LAMA}"
    status = [
        ("Items filled in 'Barang' (rows)", f'COUNTIF({bm},"?*")'),
        ("  ... owned by the CV", f'COUNTIF({be},"CV")'),
        ("  ... owned by Toko kedua", f'COUNTIF({be},"Toko kedua")'),
        ("  ... to fix (red)", f'COUNTIF({bm},"?*")-COUNTIF({bm},"OK")-COUNTIF({bm},"Check*")'
                               f'-COUNTIF({bm},"Harga modal empty*")'),
        ("  ... to check (yellow)", f'COUNTIF({bm},"Check*")'),
        ("  ... without Harga modal yet (needed by Thu 31 Dec)", f'COUNTIF({bm},"Harga modal empty*")'),
        ("Selling units filled in 'Satuan & Harga' (rows)", f'COUNTIF({sk},"?*")'),
        ("  ... of CV items", f'COUNTIF({sj},"CV")'),
        ("  ... of Toko kedua items", f'COUNTIF({sj},"Toko kedua")'),
        ("  ... to fix (red)", f'COUNTIF({sk},"?*")-COUNTIF({sk},"OK")-COUNTIF({sk},"Check*")'
                               f'-COUNTIF({sk},"Langganan empty*")'),
        ("  ... to check (yellow)", f'COUNTIF({sk},"Check*")'),
        ("  ... without Harga Langganan (job 10)", f'COUNTIF({sk},"Langganan empty*")'),
        ("Suppliers filled in 'Supplier' (rows)", f'COUNTIF({uj},"?*")'),
        ("  ... to fix (red)", f'COUNTIF({uj},"?*")-COUNTIF({uj},"OK")-COUNTIF({uj},"Check*")'),
        ("  ... to check (yellow)", f'COUNTIF({uj},"Check*")'),
        ("Old supplier notas in 'Utang lama' (rows)", f'COUNTIF({lg},"?*")'),
        ("  ... to fix (red)", f'COUNTIF({lg},"?*")-COUNTIF({lg},"OK")-COUNTIF({lg},"Check*")'),
        ("  ... to check (yellow)", f'COUNTIF({lg},"Check*")'),
        ("  ... total Sisa (Rp), example rows left out", f'SUMIFS({le},{lg},"<>{EXAMPLE_MSG}")'),
        ("  ... of which 'Toko kedua' in Catatan (Rp): paid by Toko kedua",
         f'SUMPRODUCT(--ISNUMBER(SEARCH("{TOKO_KEDUA_NOTE}",{lf})),--({lg}<>"{EXAMPLE_MSG}"),{le})'),
    ]
    sections = [
        ("How this file works (cara pakai)", [
            "1. Sheet 'Barang': one row is one item (satu baris = satu barang).",
            "2. Sheet 'Satuan & Harga': one row is one selling unit of an item (satu baris = satu satuan jual). "
            "An item sold per dus and per batang has two rows there, both with the same Kode barang. Every item "
            "needs at least one row.",
            "3. Sheet 'Supplier': one row is one supplier (satu baris = satu supplier). One list for both stores. "
            "A freight company (ekspedisi) is a supplier too. This sheet is due later than the items: Sun 20 Dec "
            "2026. Earlier is better: Sat 19 and Sun 20 Dec are for setup jobs 1 and 2. A supplier that is not in "
            "the list can also be typed in the app when its first purchase arrives.",
            "4. Sheet 'Utang lama': one row is one unpaid supplier nota of the old store (satu baris = satu nota "
            "supplier yang belum lunas). It is explained in Indonesian in the section 'Sheet Utang lama' below. "
            "Draft by Sun 27 Dec 2026, final after closing on Thu 31 Dec 2026; rows marked 'Toko kedua' too (both "
            "stores load on Fri 1 Jan 2027).",
            "5. Sheet 'Daftar': the lists behind the dropdowns (daftar). You may add categories (kategori) and units "
            "(satuan) in its yellow cells: directly below the last entry, with no empty cell in between.",
            "6. " + LEGEND,
            "7. The last column, 'Cek (otomatis)', says OK or what is wrong. Red = must be fixed before the import. "
            "Yellow ('Check: ...') = please look; it may be correct. 'Langganan empty (job 10)' has no colour: it "
            "only reminds you of job 10. In sheet 'Barang', 'Harga modal empty (by Thu 31 Dec)' has no colour either: "
            "it reminds you that no row of the item in 'Satuan & Harga' has a Harga modal yet. The status block above "
            "counts them.",
            "8. " + EXAMPLE_ROWS_LINE,
            "9. Rows may already be pre-filled from your Toqoo export: names, units and today's selling prices only "
            "(Boleh dijual pecahan already Ya for meter items). Then check them, merge duplicates, and fill what is "
            "missing. Harga modal does not come from Toqoo: copy it from your suppliers' price lists (see Rules). Due (setup job 7): send this file in our chat by Sun 13 Dec 2026 with the items "
            "(sheets 'Barang' and 'Satuan & Harga'); sheet 'Supplier' may still be empty or half done. Send it "
            "again with the suppliers by Sun 20 Dec 2026 at the latest. You may change items in between; I load "
            "the whole file again.",
            "10. Already started an earlier file (version 2, 3 or 4: it has no column 'Harga modal')? Move your rows "
            "into this file and go on in this file only: in the earlier file select the filled rows of sheet 'Barang' "
            "(columns A to L), copy, and in this file click cell A2 of sheet 'Barang' and paste values only (see "
            "'Copying' under Rules). In 'Satuan & Harga' copy columns A to F the same way; this file has 'Harga "
            "modal' in column G, so the earlier column G (Catatan) goes into column H here. 'Supplier' (columns A to "
            "I) and 'Utang lama' (columns A to F) are unchanged. Pasting over the orange example rows is fine. Or "
            "send me the earlier file and I move the rows for you. A file of version 5 (it has 'Boleh dijual "
            "pecahan' in column M and 'Cek (otomatis)' in column N) or of version 6 (it has 'Merek' in column N and "
            "'Cek (otomatis)' in column O) still loads as it is; it just has no kembaran (and, in version 5, no "
            "brand). To add them, copy columns A to N into this file the same way and fill column O 'Kembaran'.",
        ]),
        ("Rules (aturan)", [
            "Kode barang (item code) must be unique (tidak boleh dobel): one code, one item, across both stores. "
            "Max 20 characters, no spaces. Codes are compared without upper/lower case. Do not change a code after "
            "the first real nota, because it is printed on notas.",
            "Toko pemilik (owning store): CV = the CV, PKP; its prices include PPN; its sales and reports are the "
            "CV's alone. Toko kedua = your own store under your personal NPWP, not PKP for now (consultant question "
            "2): wall panels and plafon PVC from non-PKP suppliers. Every item belongs to exactly one of the two; no "
            "product is sold by both.",
            "If the same product is sold by both stores today, choose one store for it and tell me.",
            "Both stores start selling in the app together, on Sun 3 Jan 2027. The status "
            "block counts the items of each store, and sheet 'Satuan & Harga' shows each row's store in "
            "'Toko (otomatis)', so you can check the split at a glance.",
            "ID/Kode SKU Toqoo: copy it exactly from Toqoo's stock report. It only links the item to its old Toqoo "
            "name (cashiers can still search by that name); nothing else is taken from Toqoo for the item. Where two "
            "Toqoo items become one item here "
            "(the same product under two names, or one Toqoo item per dus and one per batang), make one row in "
            "'Barang' and list all their Toqoo IDs in that one cell, separated by commas. Each Toqoo ID only once in "
            "the whole file.",
            "Prices (harga): whole rupiah per selling unit, digits only: no 'Rp', no dots, no commas (type 350000; "
            "Excel shows 350,000 or 350.000 by itself).",
            "January prices are the same rupiah as today, so copy today's Toqoo prices: 'Harga Jual Standar' → "
            "Harga Standar; 'Harga Jual Minimum' → Harga Tukang; in the row of the unit Toqoo sells it in.",
            "Harga Langganan is not in Toqoo: fill it if you can, or leave it empty and complete it with job 10 "
            "(first version Sun 20 Dec, final Sat 26 Dec). While it is empty, the app uses the Standar price and "
            "shows that it did.",
            "Harga modal (cost): from your suppliers' price lists, not from Toqoo. Whole rupiah for one of the unit "
            "in that row: what you pay the supplier for it, PPN included when the supplier adds PPN, freight not "
            "included. Fill it in one row per item only, the unit the price list uses (for plafon PVC usually the "
            "dus row); the app works out the cost per base unit itself. Every item that has stock on Thu 31 Dec needs "
            "it: the opening stock is valued with it, and the load stops at an item with stock but no Harga modal. "
            "Type 0 only for an item that really cost nothing.",
            "Boleh dijual pecahan (sold in fractions): Ya lets the cashier sell the item in tenths of its selling "
            "unit, e.g. 2,5 meter or 0,5 meter, never 2,25. Tidak: whole units only. Empty: Ya for items whose base "
            "unit is meter, Tidak for all others, on the first load; on a later load an empty cell keeps the value "
            "loaded before, so type Ya or Tidak to change it. Cek shows a yellow 'Check' for a meter item with Tidak "
            "or empty and for Ya on any other unit; Tidak and Ya may be right. In 'Satuan & Harga', an Isi that is "
            "not a whole number (a unit of 2,5 meter) needs Ya: with Tidak the app sells only whole base units.",
            "Merek (brand, optional, max 40 characters): the make of the item, e.g. of the HPL sheet or the "
            "plywood. The app shows it in the item list and filters by it. Empty keeps the brand already stored in "
            "the app: an empty cell never clears a brand (to remove one, use the item screen in the app). Cek is "
            "red above 40 characters.",
            "Kembaran (twin, optional): the item code, in the other store, of the same goods. Fill it only on the "
            "old-stock item of the second store (its code ends with -P) and write the code of the CV item. Only the "
            "owner of both stores can set it. Empty keeps the twin already stored in the app: an empty cell never "
            "clears it. Cek has no rule for it: the app checks the code when the file is loaded.",
            "CV items: the price is what the customer pays, PPN included (harga sudah termasuk PPN). Toko kedua items: "
            "the price the customer pays; the second store adds no PPN while it is not PKP (consultant question 2).",
            "Satuan dasar (base unit) is the smallest unit the item is counted and sold in; stock is counted in it. "
            "Isi says how many base units one selling unit holds: the base unit's own row has Isi 1; a dus of 15 "
            "batang has Isi 15.",
            "Decimals (Tebal, Volume): type the decimal mark your Excel uses: 0,8 and 0,05358 on Indonesian "
            "settings; 0.8 and 0.05358 on English settings.",
            "Suppliers (sheet 'Supplier'): one list for both stores; the app keeps what each store owes. Each "
            "supplier only once; upper or lower case and extra spaces do not make a name different. In sheet "
            "'Barang', write 'Supplier utama' with the same name as in sheet 'Supplier'.",
            "While sheet 'Supplier' is not complete, an item whose supplier is not there yet shows a yellow 'Check: "
            "Supplier utama not in sheet Supplier'. That is fine on Sun 13 Dec; it goes when you add the supplier.",
            "NPWP: 15 or 16 digits; dots, dashes and spaces are fine. Here, unlike the customer file, copy the NPWP "
            "as printed on the supplier's nota or faktur; I tidy it. PKP, Harga sudah termasuk PPN and Ekspedisi: "
            "Ya or Tidak. Empty PKP or Harga sudah termasuk PPN = not known yet; empty Ekspedisi = Tidak. Tempo "
            "(hari): days to pay; empty or 0 = you pay at once (tunai).",
            PASTE_VALUES,
            "A small green triangle ('number stored as text') in code, ID, NPWP and phone cells is expected.",
            "Do not rename the sheets, and do not rename, move or insert columns or merge cells: the app reads the "
            f"columns by their header names. Rows prepared: {LAST_BARANG - 1:,} items, {LAST_SATUAN - 1:,} "
            f"selling units, {LAST_SUPPLIER - 1:,} suppliers and {LAST_UTANG_LAMA - 1:,} old supplier notas "
            f"(Utang lama); tell me if you need more.",
            "Not in this file: stock quantities (counted on Thu 31 Dec; the app values them with the Harga modal in "
            "this file), DJP goods and unit codes (job 12, with the consultant). What the old store owes suppliers "
            "today is listed in sheet 'Utang lama' (an empty sheet is fine) but not loaded into the app (consultant "
            "question 11); keep those "
            "bills and pay them as usual; a debt for Toko kedua's goods ('Toko kedua' in Catatan) is paid by Toko kedua "
            "only, never with the CV's money. All imported items and suppliers start as active.",
            NO_SECRETS_LINE,
        ]),
        ("Sheet Utang lama (utang toko lama ke supplier)", [
            "Apa ini: daftar nota supplier yang belum lunas dari toko lama (sebelum aplikasi baru). Daftar ini "
            "belum dimuat ke aplikasi, karena konsultan pajak belum menjawab pertanyaan 11 (utang ini milik siapa). "
            "Bayar utang ini seperti biasa. Kalau dibayar dari aplikasi (kas keluar, tanda 'utang supplier lama'), "
            "tulis di catatannya nama supplier dan nomor nota persis seperti di daftar ini.",
            "Satu baris = satu nota supplier yang belum lunas. Supplier: nama yang sama seperti di sheet 'Supplier' "
            "(tambahkan dulu di sana kalau belum ada). Nomor nota supplier: seperti tertulis di nota; kalau tidak "
            "ada nomor, tulis sesuatu yang mudah dikenali, misalnya 'tanpa nomor 2 Des'.",
            "Tanggal: tanggal nota (kira-kira boleh). Jatuh tempo: boleh kosong. Sisa: rupiah yang masih harus "
            "dibayar, angka saja (ketik 2500000, tanpa 'Rp', titik atau koma).",
            "Utang untuk barang Toko kedua (wall panel, plafon PVC): tulis 'Toko kedua' di Catatan. Utang itu "
            "dibayar oleh Toko kedua saja (di luar aplikasi sampai saldo awal dimuat pada Jumat 1 Jan 2027, lalu dari laci atau rekening Toko "
            "kedua), tidak pernah dari laci atau rekening CV. Blok Status di atas menjumlahkan baris itu tersendiri.",
            "Kapan: draf paling lambat Minggu 27 Des 2026. Daftar final: setelah tutup toko pada hari jual terakhir "
            "di Toqoo, Kamis 31 Des 2026. Baris 'Toko kedua' juga final saat itu: kedua toko dimuat "
            "pada Jumat 1 Jan 2027 dan mulai berjualan Minggu 3 Jan 2027.",
            "Utang ke supplier untuk pembelian mulai Januari 2027, CV maupun Toko kedua, tidak ditulis di sini "
            "(aplikasi mencatatnya). Utang Toko kedua untuk barang yang diterima sampai 31 Des 2026 dan belum lunas "
            "ditulis di sini, dengan 'Toko kedua' di Catatan.",
        ]),
    ]
    table = ([("Barang", c) for c in bcols] + [("Satuan & Harga", c) for c in scols]
             + [("Supplier", c) for c in ucols] + [("Utang lama", c) for c in lcols])
    build_petunjuk(ws_p, "Item list template (templat daftar barang)",
                   "Setup job 7: the item list with each selling unit, today's prices and the cost from your suppliers' "
                   "price lists, the supplier list, and the "
                   "old store's unpaid supplier notas. Send the items back by Sun 13 Dec 2026, the suppliers by Sun 20 "
                   "Dec 2026, and the list in sheet 'Utang lama' by Sun 27 Dec 2026 (final after closing on Thu 31 "
                   "Dec). " + VERSION_BARANG,
                   status, sections, table, widths=[18, 26, 20, 70, 26])
    finish_workbook(wb, "Templat daftar barang (job 7)")
    wb.save(path)


# ================================================================ PELANGGAN
def pelanggan_columns():
    id16 = 'AND(ISTEXT($G{r}),LEN($G{r})=16,SUMPRODUCT(--ISNUMBER(-MID($G{r},DigitPos,1)))=16)'
    cols = [
        dict(h="Nama", kind="req", w=30, fmt="@",
             meaning="The customer's name as printed on the nota (nama). A company: its legal name. You may tidy it; "
                     "customers are typed fresh here, not copied from Toqoo.",
             example="Budi Santoso", feeds="Pelanggan: name (printed on the nota and the faktur)",
             dv=dict(type="textLength", operator="between", formula1="1", formula2="100",
                     prompt_title="Nama (wajib)",
                     prompt="Name printed on the nota. A company: its legal name. Max 100 characters.",
                     error="Max 100 characters.")),
        dict(h="Telepon", kind="opt", w=18, fmt="@",
             meaning="Phone (telepon) as you dial it, with the leading 0. Two numbers: separate with '/'.",
             example="081234567890", feeds="Pelanggan: phone (text)",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="40",
                     prompt_title="Telepon", prompt="With the leading 0, e.g. 081234567890.",
                     error="Max 40 characters.")),
        dict(h="Alamat", kind="opt", w=40, fmt="@", req_text="Yes for Faktur pajak customers",
             meaning="Address (alamat). Needed for a Faktur pajak customer, as on their NPWP or KTP.",
             example="Jl. Contoh No. 1", feeds="Pelanggan: address",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="250",
                     prompt_title="Alamat", prompt="Needed for Faktur pajak customers.",
                     error="Max 250 characters.")),
        dict(h="Jenis", kind="req", w=13,
             meaning="Customer type (jenis): Langganan, Tukang, Kontraktor or Internal (your own interior projects).",
             example="Tukang", feeds="Pelanggan: type",
             dv=dict(type="list", formula1="DaftarJenis", prompt_title="Jenis (wajib)",
                     prompt="Langganan, Tukang, Kontraktor or Internal (own projects).",
                     error="Choose from the list.")),
        dict(h="Orang/Badan", kind="req", w=15,
             meaning="A person (orang pribadi) or a company or other body (badan).",
             example="Orang pribadi", feeds="Pelanggan: person or company",
             dv=dict(type="list", formula1="DaftarOrangBadan", prompt_title="Orang/Badan (wajib)",
                     prompt="Orang pribadi or Badan.", error="Choose from the list.")),
        dict(h="Jenis identitas", kind="opt", w=15, req_text="Yes for Faktur pajak or komisi",
             meaning="Identity type (jenis identitas): NPWP, NIK, Paspor or Lainnya. Needed for a Faktur pajak customer "
                     "and for a commission recipient (NPWP or NIK).",
             example="NIK", feeds="Pelanggan: identity type",
             dv=dict(type="list", formula1="DaftarJenisIdentitas", prompt_title="Jenis identitas",
                     prompt="NPWP, NIK, Paspor or Lainnya.", error="Choose from the list.")),
        dict(h="Nomor identitas", kind="opt", w=20, fmt="@", req_text="Yes for Faktur pajak or komisi",
             meaning="Identity number (nomor identitas), kept as text. NIK and NPWP: 16 digits, no dots, dashes or "
                     "spaces. A company's old 15-digit NPWP becomes 16 digits with a 0 in front; for a resident person "
                     "the NIK is the NPWP. Ask the consultant if unsure.",
             example="3200000000000001", feeds="Pelanggan: identity number (text)",
             dv=dict(type="custom",
                     formula1='OR(AND($F2<>"NIK",$F2<>"NPWP"),AND(ISTEXT(G2),LEN(G2)=16,SUMPRODUCT(--ISNUMBER(-MID(G2,DigitPos,1)))=16))',
                     prompt_title="Nomor identitas",
                     prompt="NIK or NPWP: 16 digits, no dots, dashes or spaces. Old 15-digit company NPWP: put 0 in front.",
                     error="For NIK or NPWP type exactly 16 digits, with no dots, dashes or spaces.")),
        dict(h="Jenis nota biasa", kind="opt", w=16, req_text="No (empty = Eceran)",
             meaning="The customer's usual nota type (jenis nota biasa): Eceran (retail nota) or Faktur pajak. The cashier "
                     "starts from it. Faktur pajak needs NIK or NPWP and an address. Faktur pajak applies to CV notas "
                     "only. Toko kedua notas carry no PPN while it is not PKP (consultant question 2), so they are "
                     "always Eceran.",
             example="Eceran", feeds="Pelanggan: usual nota type",
             dv=dict(type="list", formula1="DaftarJenisNota", prompt_title="Jenis nota biasa",
                     prompt="Eceran or Faktur pajak. Empty = Eceran. Faktur pajak: CV notas only; Toko kedua "
                            "notas are always Eceran.",
                     error="Choose from the list.")),
        dict(h="Terima komisi", kind="opt", w=13, req_text="No (empty = Tidak)",
             meaning="Does this customer receive commission (terima komisi)? Ya needs a 16-digit NIK or NPWP, for the "
                     "PPh 21 slip.",
             example="Tidak", feeds="Pelanggan: receives commission",
             dv=dict(type="list", formula1="DaftarYaTidak", prompt_title="Terima komisi",
                     prompt="Ya or Tidak. Ya needs a 16-digit NIK or NPWP.", error="Choose Ya or Tidak.")),
    ]
    for store, letters in (("CV", "JKLM"), ("Toko kedua", "NOPQ")):
        when = "" if store == "CV" else " Used from Sun 3 Jan 2027, the same first selling day as the CV."
        t, tb, lim, days = letters
        cols += [
            dict(h=f"{store} - Tingkat harga", kind="opt", w=15, req_text="No (empty = Standar)",
                 meaning=f"Price tier at the {store} (tingkat harga): Standar, Tukang or Langganan. Empty = Standar.{when}",
                 example="Tukang", feeds=f"Syarat pelanggan per toko ({store}): price tier",
                 dv=dict(type="list", formula1="DaftarTingkatHarga", prompt_title=f"{store} - Tingkat harga"[:32],
                         prompt="Standar, Tukang or Langganan. Empty = Standar.", error="Choose from the list.")),
            dict(h=f"{store} - Tempo boleh", kind="opt", w=13, req_text="No (empty = Tidak)",
                 meaning=f"May this customer buy on credit at the {store} (tempo boleh)? Ya needs a limit and days.{when}",
                 example="Ya", feeds=f"Syarat pelanggan per toko ({store}): tempo allowed",
                 dv=dict(type="list", formula1="DaftarYaTidak", prompt_title=f"{store} - Tempo boleh"[:32],
                         prompt="Ya or Tidak. Ya needs Limit and Lama tempo.", error="Choose Ya or Tidak.")),
            dict(h=f"{store} - Limit (Rp)", kind="opt", w=16, fmt="#,##0", req_text="Yes if Tempo boleh = Ya",
                 meaning=f"Highest amount this customer may owe the {store}, whole rupiah, digits only (limit). "
                         f"Empty = no tempo until you fill it in.{when}",
                 example="20000000", feeds=f"Syarat pelanggan per toko ({store}): limit",
                 dv=dict(type="whole", operator="greaterThanOrEqual", formula1="0",
                         prompt_title=f"{store} - Limit (Rp)"[:32],
                         prompt="Whole rupiah, digits only. Empty = no tempo yet.",
                         error="Whole rupiah, digits only, 0 or more.")),
            dict(h=f"{store} - Lama tempo (hari)", kind="opt", w=14, req_text="Yes if Tempo boleh = Ya",
                 meaning=f"Days until a tempo nota at the {store} is due (lama tempo). Empty = no tempo until you fill "
                         f"it in.{when}",
                 example="30", feeds=f"Syarat pelanggan per toko ({store}): days",
                 dv=dict(type="whole", operator="between", formula1="1", formula2="365",
                         prompt_title=f"{store} - Lama tempo"[:32],
                         prompt="Days, 1 to 365. Empty = no tempo yet.",
                         error="A whole number of days from 1 to 365.")),
        ]
    cols += [
        dict(h="Catatan kasir", kind="opt", w=34, fmt="@",
             meaning="A short note the cashier sees when choosing this customer (catatan kasir). Example rows say "
                     "'CONTOH - hapus'.",
             example="Goods collected only by Pak Andi", feeds="Pelanggan: note shown on Kasir",
             dv=dict(type="textLength", operator="lessThanOrEqual", formula1="200",
                     prompt_title="Catatan kasir", prompt="Short note shown to the cashier. Max 200 characters.",
                     error="Max 200 characters.")),
        dict(h="Kode pelanggan", kind="req", w=17, fmt="@",
             meaning="The customer's code (kode pelanggan). Unique: never the same code for two customers. Max 20 "
                     "characters, no spaces. P0001, P0002 and so on; a new customer gets the next free number. "
                     "Never change a code: it lets this file be imported again without making a second customer.",
             example="P0001", feeds="Pelanggan: code (key for re-running the import). Not a field in section 5: see notes",
             dv=dict(type="custom",
                     formula1='AND(LEN(S2)<=20,ISERROR(FIND(" ",S2)),COUNTIF(ListKodePelanggan,S2)=1)',
                     prompt_title="Kode pelanggan (wajib)",
                     prompt="Unique code, max 20 characters, no spaces: P0001, P0002 and so on. Never change it.",
                     error_title="Kode pelanggan",
                     error="This code is already used in this sheet, is longer than 20 characters or has a space. "
                           "Each customer needs its own code.")),
        dict(h="Cek (otomatis)", kind="auto", w=56,
             meaning="Fills itself: OK, or what is missing. Red: must be fixed before import (example rows too, "
                     "until deleted). Yellow ('Check: ...'): please look, it may be correct.",
             feeds="Not imported",
             formula=(
                 'IF(COUNTA($A{r}:$S{r})=0,"",'
                 'IF(OR(LEFT($A{r},6)="CONTOH",LEFT($S{r},6)="CONTOH",'
                 'ISNUMBER(SEARCH("' + EXAMPLE_NOTE + '",$R{r}))),"' + EXAMPLE_MSG + '",'
                 'IF($A{r}="","Nama missing",'
                 'IF($S{r}="","Kode pelanggan missing (wajib)",'
                 'IF(COUNTIF(ListKodePelanggan,$S{r})>1,"Kode pelanggan used twice (dobel)",'
                 'IF(ISNUMBER(FIND(" ",$S{r})),"Kode pelanggan has a space",'
                 'IF(LEN($S{r})>20,"Kode pelanggan longer than 20 characters",'
                 'IF(ISNUMBER($B{r}),"Telepon stored as a number: retype it with the leading 0",'
                 'IF($D{r}="","Jenis missing",'
                 'IF(COUNTIF(DaftarJenis,$D{r})=0,"Jenis not in list",'
                 'IF($E{r}="","Orang/Badan missing",'
                 'IF(COUNTIF(DaftarOrangBadan,$E{r})=0,"Orang/Badan not in list",'
                 'IF(AND($F{r}<>"",COUNTIF(DaftarJenisIdentitas,$F{r})=0),"Jenis identitas not in list",'
                 'IF(AND($H{r}<>"",COUNTIF(DaftarJenisNota,$H{r})=0),"Jenis nota biasa not in list",'
                 'IF(AND($I{r}<>"",COUNTIF(DaftarYaTidak,$I{r})=0),"Terima komisi must be Ya or Tidak",'
                 'IF(OR(AND($J{r}<>"",COUNTIF(DaftarTingkatHarga,$J{r})=0),'
                 'AND($N{r}<>"",COUNTIF(DaftarTingkatHarga,$N{r})=0)),"Tingkat harga not in list",'
                 'IF(OR(AND($K{r}<>"",COUNTIF(DaftarYaTidak,$K{r})=0),'
                 'AND($O{r}<>"",COUNTIF(DaftarYaTidak,$O{r})=0)),"Tempo boleh must be Ya or Tidak",'
                 'IF(OR(AND($L{r}<>"",OR(NOT(ISNUMBER($L{r})),N($L{r})<0,MOD(N($L{r}),1)<>0)),'
                 'AND($P{r}<>"",OR(NOT(ISNUMBER($P{r})),N($P{r})<0,MOD(N($P{r}),1)<>0))),'
                 '"Limit must be whole rupiah, digits only",'
                 'IF(OR(AND($M{r}<>"",OR(NOT(ISNUMBER($M{r})),N($M{r})<1,N($M{r})>365,MOD(N($M{r}),1)<>0)),'
                 'AND($Q{r}<>"",OR(NOT(ISNUMBER($Q{r})),N($Q{r})<1,N($Q{r})>365,MOD(N($Q{r}),1)<>0))),'
                 '"Lama tempo must be 1 to 365 days",'
                 'IF(AND($G{r}<>"",$F{r}=""),"Choose Jenis identitas",'
                 'IF(ISNUMBER($G{r}),"Nomor identitas stored as a number: retype it as text",'
                 'IF(AND(OR($F{r}="NIK",$F{r}="NPWP"),NOT(' + id16 + ')),"NIK/NPWP must be 16 digits",'
                 'IF(AND($H{r}="Faktur pajak",OR(AND($F{r}<>"NIK",$F{r}<>"NPWP"),$C{r}="")),'
                 '"Faktur pajak needs NIK/NPWP and Alamat",'
                 'IF(AND($I{r}="Ya",$F{r}<>"NIK",$F{r}<>"NPWP"),"Komisi needs a 16-digit NIK or NPWP",'
                 'IF(ISNUMBER($S{r}),"Check: Kode pelanggan stored as a number (leading 0 lost?)",'
                 'IF(AND($K{r}="Ya",OR($L{r}="",$M{r}="")),"Check: CV tempo has no limit or days yet",'
                 'IF(AND($O{r}="Ya",OR($P{r}="",$Q{r}="")),"Check: Toko kedua tempo has no limit or days yet",'
                 'IF(AND($K{r}<>"Ya",OR($L{r}<>"",$M{r}<>"")),"Check: CV limit or days filled, Tempo boleh not Ya",'
                 'IF(AND($O{r}<>"Ya",OR($P{r}<>"",$Q{r}<>"")),'
                 '"Check: Toko kedua limit or days filled, Tempo boleh not Ya",'
                 'IF(AND($E{r}="Badan",$F{r}="NIK"),"Check: a Badan usually has an NPWP",'
                 'IF(COUNTIF($A$2:$A$' + str(LAST_PELANGGAN) + ',$A{r})>1,"Check: same name twice",'
                 '"OK"' + ")" * 31
             )),
    ]
    return cols


PELANGGAN_EXAMPLES = [
    {"Nama": "CONTOH Budi Santoso", "Telepon": "081234567890", "Alamat": "Jl. Contoh No. 1",
     "Jenis": "Tukang", "Orang/Badan": "Orang pribadi", "Jenis identitas": "NIK",
     "Nomor identitas": "3200000000000001", "Jenis nota biasa": "Eceran", "Terima komisi": "Ya",
     "CV - Tingkat harga": "Tukang", "CV - Tempo boleh": "Tidak",
     "Toko kedua - Tingkat harga": "Tukang", "Toko kedua - Tempo boleh": "Tidak",
     "Catatan kasir": EXAMPLE_NOTE, "Kode pelanggan": "CONTOH-P0001"},
    {"Nama": "CONTOH CV Maju Bangun", "Telepon": "081300000000 / 081300000001",
     "Alamat": "Jl. Contoh Raya No. 2", "Jenis": "Kontraktor", "Orang/Badan": "Badan",
     "Jenis identitas": "NPWP", "Nomor identitas": "0012345678901000", "Jenis nota biasa": "Faktur pajak",
     "Terima komisi": "Tidak",
     "CV - Tingkat harga": "Langganan", "CV - Tempo boleh": "Ya", "CV - Limit (Rp)": 20000000,
     "CV - Lama tempo (hari)": 30,
     "Toko kedua - Tingkat harga": "Standar", "Toko kedua - Tempo boleh": "Ya", "Toko kedua - Limit (Rp)": 5000000,
     "Toko kedua - Lama tempo (hari)": 14,
     "Catatan kasir": EXAMPLE_NOTE + " (company: legal name in Nama)", "Kode pelanggan": "CONTOH-P0002"},
]

# version 3: lists for sheet 'Piutang awal', in Daftar columns L and M (the earlier columns stay where they were)
PELANGGAN_LISTS_V3 = [
    ("Toko", "DaftarToko", TOKO),
    ("Sudah dicek", "DaftarSudahDicek", ["Ya", "Belum"]),
]

PELANGGAN_LISTS = [
    ("Jenis", "DaftarJenis", ["Langganan", "Tukang", "Kontraktor", "Internal"]),
    ("Orang/Badan", "DaftarOrangBadan", ["Orang pribadi", "Badan"]),
    ("Jenis identitas", "DaftarJenisIdentitas", ["NPWP", "NIK", "Paspor", "Lainnya"]),
    ("Jenis nota biasa", "DaftarJenisNota", ["Eceran", "Faktur pajak"]),
    ("Ya/Tidak", "DaftarYaTidak", ["Ya", "Tidak"]),
    ("Tingkat harga", "DaftarTingkatHarga", ["Standar", "Tukang", "Langganan"]),
]


def build_pelanggan(path):
    wb = Workbook()
    ws_p = wb.active
    ws_p.title = "Petunjuk"
    ws_c = wb.create_sheet("Pelanggan")
    ws_a = wb.create_sheet("Piutang awal")
    ws_d = wb.create_sheet("Daftar")

    for i, (head, name, values) in enumerate(PELANGGAN_LISTS, start=1):
        col = get_column_letter(i)
        style_daftar_header(ws_d.cell(row=1, column=i, value=head))
        for j, v in enumerate(values, start=2):
            ws_d.cell(row=j, column=i, value=v)
        ws_d.column_dimensions[col].width = 17
        add_name(wb, name, f"Daftar!${col}$2:${col}${1 + len(values)}")
    # digit positions for the 16-digit check (hidden helper column H)
    style_daftar_header(ws_d.cell(row=1, column=8, value="Posisi digit (cek)"))
    for k in range(1, 17):
        ws_d.cell(row=1 + k, column=8, value=k)
    ws_d.column_dimensions["H"].hidden = True
    add_name(wb, "DigitPos", "Daftar!$H$2:$H$17")
    add_name(wb, "ListKodePelanggan", f"Pelanggan!$S$2:$S${LAST_PELANGGAN}")
    for k, (head, name, values) in enumerate(PELANGGAN_LISTS_V3):
        col = get_column_letter(12 + k)  # L, M
        style_daftar_header(ws_d.cell(row=1, column=12 + k, value=head))
        for j, v in enumerate(values, start=2):
            ws_d.cell(row=j, column=12 + k, value=v)
        ws_d.column_dimensions[col].width = 14
        add_name(wb, name, f"Daftar!${col}$2:${col}${1 + len(values)}")
    add_name(wb, "ListNamaPelanggan", f"Pelanggan!$A$2:$A${LAST_PELANGGAN}")
    for name, col in (("ListKodePiutang", "A"), ("ListTokoPiutang", "C"), ("ListNomorPiutang", "D"),
                      ("ListTanggalPiutang", "E"), ("ListSisaPiutang", "G")):
        add_name(wb, name, f"'Piutang awal'!${col}$2:${col}${LAST_PIUTANG}")
    ws_d.column_dimensions["G"].width = 3
    ws_d.column_dimensions["J"].width = 80
    ws_d.column_dimensions["K"].width = 3
    notes = [
        "Lists behind the dropdowns (daftar pilihan). Do not change them: the app reads these exact words.",
        "This sheet is protected without a password only to prevent accidental edits.",
        "Toko and Sudah dicek (columns L and M) are the lists of sheet 'Piutang awal'. 'CV' and 'Toko kedua' are the "
        "same labels as in the item file.",
    ]
    for i, t in enumerate(notes, start=1):
        c = ws_d.cell(row=i, column=10, value=t)
        c.alignment = WRAP_TOP
    ws_d.freeze_panes = "A2"
    ws_d.protection.sheet = True

    pcols = pelanggan_columns()
    build_data_sheet(ws_c, pcols, LAST_PELANGGAN, "B2", PELANGGAN_EXAMPLES)
    add_cek_formatting(ws_c, "T", LAST_PELANGGAN)
    acols = piutang_awal_columns()
    build_data_sheet(ws_a, acols, LAST_PIUTANG, "C2", PIUTANG_EXAMPLES)
    add_cek_formatting(ws_a, "J", LAST_PIUTANG, reminder=BELUM_DICEK_MSG)
    # red on a code that is not in sheet Pelanggan, and on a nota number repeated in one store
    ws_a.conditional_formatting.add(f"A2:A{LAST_PIUTANG}", FormulaRule(
        formula=['IFERROR(AND(TRIM($A2)<>"",SUMPRODUCT(--(TRIM(ListKodePelanggan)=TRIM($A2)))=0),FALSE)'],
        fill=FILL_RED, font=FONT_RED))
    ws_a.conditional_formatting.add(f"D2:D{LAST_PIUTANG}", FormulaRule(
        formula=['IFERROR(AND(TRIM($D2)<>"",SUMPRODUCT((TRIM(ListNomorPiutang)=TRIM($D2))*'
                 '(TRIM(ListTokoPiutang)=TRIM($C2))*(LEFT(TRIM(ListKodePiutang),6)<>"CONTOH"))>1),FALSE)'],
        fill=FILL_RED, font=FONT_RED))
    # red on a duplicate Kode pelanggan
    ws_c.conditional_formatting.add(f"S2:S{LAST_PELANGGAN}", FormulaRule(
        formula=['AND($S2<>"",COUNTIF(ListKodePelanggan,$S2)>1)'], fill=FILL_RED, font=FONT_RED))
    ws_c.conditional_formatting.add(f"G2:G{LAST_PELANGGAN}", FormulaRule(
        formula=['AND(OR($F2="NIK",$F2="NPWP"),'
                 'NOT(AND(ISTEXT($G2),LEN($G2)=16,SUMPRODUCT(--ISNUMBER(-MID($G2,DigitPos,1)))=16)))'],
        fill=FILL_RED, font=FONT_RED))

    rng = f"Pelanggan!$T$2:$T${LAST_PELANGGAN}"
    status = [
        ("Customers filled in 'Pelanggan' (rows)", f'COUNTIF({rng},"?*")'),
        ("  ... to fix (red)", f'COUNTIF({rng},"?*")-COUNTIF({rng},"OK")-COUNTIF({rng},"Check*")'),
        ("  ... to check (yellow)", f'COUNTIF({rng},"Check*")'),
    ]
    aj = f"'Piutang awal'!$J$2:$J${LAST_PIUTANG}"
    ac = f"'Piutang awal'!$C$2:$C${LAST_PIUTANG}"
    ag = f"'Piutang awal'!$G$2:$G${LAST_PIUTANG}"
    ah = f"'Piutang awal'!$H$2:$H${LAST_PIUTANG}"
    status += [
        ("Unpaid notas in 'Piutang awal' (rows)", f'COUNTIF({aj},"?*")'),
        ("  ... to fix (red)", f'COUNTIF({aj},"?*")-COUNTIF({aj},"OK")-COUNTIF({aj},"Check*")'
                               f'-COUNTIF({aj},"{BELUM_DICEK_MSG}*")'),
        ("  ... to check (yellow)", f'COUNTIF({aj},"Check*")'),
        ("  ... not yet confirmed with the customer (Belum)",
         f'SUMPRODUCT(({aj}<>"")*({aj}<>"{EXAMPLE_MSG}")*(TRIM({ah})<>"Ya"))'),
        # Toko compared trimmed, as Cek and the load tool do (SUMIFS would leave out a pasted ' CV'); text in G counts 0
        ("Total Sisa CV (Rp), example rows left out",
         f'SUMPRODUCT(--(TRIM({ac})="CV"),--({aj}<>"{EXAMPLE_MSG}"),{ag})'),
        ("Total Sisa Toko kedua (Rp), example rows left out",
         f'SUMPRODUCT(--(TRIM({ac})="Toko kedua"),--({aj}<>"{EXAMPLE_MSG}"),{ag})'),
    ]
    sections = [
        ("How this file works (cara pakai)", [
            "1. Sheet 'Pelanggan': one row is one customer (satu baris = satu pelanggan). A customer is entered once "
            "and can buy from both stores.",
            "2. Sheet 'Piutang awal': what customers still owe for sales made before the new app (satu baris = satu "
            "nota yang belum lunas). It is explained in Indonesian in the section 'Sheet Piutang awal' below.",
            "3. " + LEGEND,
            "4. The last column, 'Cek (otomatis)', says OK or what is wrong. Red = must be fixed before the import. "
            "Yellow ('Check: ...') = please look; it may be correct. In 'Piutang awal', '" + BELUM_DICEK_MSG + "' has "
            "no colour: the row is fine, only not yet confirmed with the customer. The status block above counts them.",
            "5. " + EXAMPLE_ROWS_LINE,
            "6. Due: sheet 'Pelanggan' by Sun 13 Dec 2026 (setup job 7). Sheet 'Piutang awal': a draft by Sun 27 Dec "
            "2026 and the final list after closing on Thu 31 Dec 2026 (see the section 'Sheet Piutang awal'). Send "
            "the file back in our chat each time; I load the whole file again.",
            "7. Already started an earlier file (version 2 or 3: it has a column 'Nama di Toqoo')? Move your "
            "customers into this file and go on in this file only: in the earlier file select the filled rows of "
            "sheet 'Pelanggan' (columns A to S, without 'Nama di Toqoo', which is no longer needed), copy, and in this "
            "file click cell A2 of sheet 'Pelanggan' and paste values only (see 'Copying' under Rules); in "
            "'Piutang awal', if you have it, copy column A, then columns C to I (column B fills itself). Pasting over the orange example rows is fine. Or send me "
            "the earlier file and I move the rows for you.",
        ]),
        ("Who to include (siapa)", [
            "At least: every customer with an unpaid tempo nota, every commission recipient (penerima komisi), and "
            "your own interior-project customers (Jenis: Internal). Add any regular customer who gets a Tukang or "
            "Langganan price or may buy on tempo. Walk-in buyers use the app's built-in customer 'Umum'; do not add it.",
        ]),
        ("Rules (aturan)", [
            "Customers are typed fresh in this file; nothing is taken from Toqoo's customer list.",
            "Kode pelanggan: one code per customer, never the same code twice; max 20 characters, no spaces. Use "
            "P0001, P0002 and so on, and give a new customer the next free number. Never change a code: it lets "
            "this file be imported again without making a second customer.",
            "Nama: the name to print on the nota (a company: its legal name).",
            "Telepon and Nomor identitas are text: type them as they are, with the leading 0. A small green triangle "
            "('number stored as text') is expected.",
            PASTE_VALUES,
            "NIK and NPWP: exactly 16 digits, no dots, dashes or spaces. A company's old 15-digit NPWP becomes 16 digits "
            "with a 0 in front; for a resident person the NIK is the NPWP. Register Faktur pajak customers with a "
            "16-digit NPWP where they have one (consultant question 20).",
            "Jenis nota biasa = Faktur pajak needs NIK or NPWP and an address. Faktur pajak applies to CV notas only. "
            "Toko kedua notas carry no PPN while it is not PKP (consultant question 2), so they are always Eceran.",
            "Terima komisi = Ya needs a 16-digit NIK or NPWP.",
            "Price tier and tempo are set per store (per toko), because the two stores are separate legal entities: "
            "fill the 'CV - ...' columns for customers of the CV, and the 'Toko kedua - ...' columns for customers of "
            "the second store (both stores start on Sun 3 Jan 2027).",
            "Tingkat harga empty = Standar. Tempo boleh = Ya needs Limit (Rp) and Lama tempo (hari); an empty limit "
            "or empty days means no tempo until you fill them in.",
            "Only you set price tier, tempo and commission (terima komisi). If someone helps you fill this file, check "
            "those columns yourself.",
            "Limit: whole rupiah, digits only (type 20000000). Lama tempo: days, 1 to 365.",
            "Do not rename the sheets, and do not rename, move or insert columns or merge cells: the app reads the "
            f"columns by their header names. Rows prepared: {LAST_PELANGGAN - 1:,} customers and {LAST_PIUTANG - 1:,} "
            f"unpaid notas (Piutang awal); tell me if you need more.",
            "Not in this file yet: commission bank account and PTKP status (needed for the commission sheet in "
            "February). Unpaid notas from before the new app are in sheet 'Piutang awal' (from your own records, not "
            "from Toqoo).",
            "Personal data: this file holds customers' NIK, NPWP, phones and addresses. Send it only in our chat, not in "
            "group chats, and delete extra copies once the import is confirmed.",
            "This chat is most likely stored outside Indonesia. If you prefer, leave Jenis identitas and Nomor "
            "identitas empty in the copy you send me, and add them yourself in the app's Pelanggan import on the "
            "practice copy (on Google from about Mon 21 Dec), and later on the real system when I tell you. Keep your "
            "full copy. "
            "In the copy you send, Cek then shows red for Faktur pajak and komisi customers; that is expected.",
            NO_SECRETS_LINE,
        ]),
        ("Sheet Piutang awal (piutang pelanggan dari sebelum aplikasi baru)", [
            "Apa ini: daftar uang yang masih harus dibayar pelanggan untuk penjualan sebelum aplikasi baru. Laporan "
            "piutang Toqoo tidak dipakai, karena di Toqoo piutang tidak dicatat dengan rapi. Daftar ini dibuat dari "
            "catatan Anda sendiri: nota kertas, buku catatan, atau ingatan. Mulai Januari 2027, setiap piutang "
            "tercatat di aplikasi.",
            "Satu baris = satu nota yang belum lunas, kalau Anda tahu notanya. Kalau notanya tidak diketahui: satu "
            "baris per pelanggan, dengan total yang masih harus dibayar dan tanggal nota tertua.",
            "Kode pelanggan: harus sudah ada di sheet 'Pelanggan'. Nama pelanggan muncul sendiri. Pelanggan yang "
            "belum ada: tambahkan dulu di sheet 'Pelanggan'.",
            "Toko: piutang dari penjualan tahun 2026 ditulis CV (keputusan sementara, sampai konsultan pajak "
            "menjawab pertanyaan 11: piutang ini milik siapa). Toko kedua tidak punya piutang dari 2026: "
            "barisnya tidak diharapkan dan tidak dimuat, jadi biarkan kosong.",
            "Nomor nota / catatan: nomor nota kertas, atau halaman buku catatan ('Buku hal. 12'). Boleh kosong: "
            "aplikasi membuat nomor sendiri (AWAL-kode-1, AWAL-kode-2, ...). Nomor yang sama tidak boleh dua kali di "
            "satu toko.",
            "Tanggal jual: tanggal nota; kira-kira boleh. Jatuh tempo: boleh kosong; kosong berarti jatuh tempo pada "
            "hari jual pertama toko di aplikasi (Minggu 3 Jan 2027, sama untuk CV dan Toko kedua). Ketik tanggal "
            "seperti biasa di Excel Anda, lalu lihat apakah bulannya benar.",
            "Sisa yang masih harus dibayar: rupiah, sesudah dikurangi cicilan yang sudah masuk. Angka saja (ketik "
            "2500000, tanpa 'Rp', titik atau koma).",
            "Sudah dicek dengan pelanggan?: Ya kalau pelanggan sudah membenarkan jumlahnya; Belum (atau kosong) kalau "
            "belum. Baris 'Belum' tetap dimuat, tetapi tercantum di laporan yang saya kirim, supaya Anda ingat untuk "
            "mengecek.",
            "Saran: tanyakan setiap saldo ke pelanggannya sebelum daftar final. Contoh pesan WhatsApp (ubah "
            "seperlunya):",
            WA_TEMPLATE,
            WA_TEMPLATE_TOTAL,
            "Kapan: draf paling lambat Minggu 27 Des 2026. Daftar final: setelah tutup toko pada hari jual terakhir "
            "di Toqoo (Kamis 31 Des 2026), sebelum saldo awal dimuat pada Jumat 1 Jan 2027. Kedua toko mulai "
            "berjualan di aplikasi pada Minggu 3 Jan 2027.",
            "Periksa daftar final dengan teliti: piutang awal yang sudah dimuat tidak bisa diubah atau dihapus. "
            "Saya mencetak 'Daftar piutang awal' per toko dari aplikasi; totalnya harus sama dengan total di blok "
            "Status di atas, dan Anda menandatanganinya.",
            "Piutang lama yang baru Anda ingat setelah aplikasi berjalan tetap bisa dimuat. Pakai salinan baru file "
            "ini dan hapus dulu semua baris yang sudah dimuat; tulis HANYA piutang yang baru di sheet ini, lalu kirim "
            "ke saya. Jangan kirim lagi piutang yang sudah dimuat, juga kalau sisanya sudah berubah: cicilannya "
            "sudah dicatat di aplikasi. Saya memuatnya sebagai kelompok baru dengan tanggal aslinya; piutang ini "
            "tidak dihitung sebagai penjualan 2027. Total di blok Status harus sama dengan total kelompok baru itu, "
            "dan Anda menandatangani daftarnya juga. Tanggal jual tetap sebelum toko mulai di aplikasi (paling "
            "lambat 31 Des 2026, untuk kedua toko): penjualan sesudahnya selalu nota di "
            "aplikasi.",
            "Daftar ini tidak wajib: kalau tidak ada piutang lama, biarkan sheet ini kosong (cukup hapus baris "
            "contoh). Tidak ada yang dimuat, dan 'Daftar piutang awal' mencetak 'tidak ada'.",
            "Pembayaran piutang awal diterima di aplikasi seperti pembayaran tempo, dengan kwitansi.",
        ]),
    ]
    table = [("Pelanggan", c) for c in pcols] + [("Piutang awal", c) for c in acols]
    build_petunjuk(ws_p, "Customer list template (templat daftar pelanggan)",
                   "Setup job 7: one customer list for both stores, with price tier and tempo per store, and the list "
                   "of unpaid notas from before the new app (sheet 'Piutang awal'). Send the customers back by Sun "
                   "13 Dec 2026 and the unpaid notas by Sun 27 Dec 2026 (final after closing on Thu 31 Dec). "
                   + VERSION_PELANGGAN,
                   status, sections, table, widths=[14, 28, 22, 70, 24])
    finish_workbook(wb, "Templat daftar pelanggan (job 7)")
    wb.save(path)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    build_barang(os.path.join(OUT, "templat-barang.xlsx"))
    build_pelanggan(os.path.join(OUT, "templat-pelanggan.xlsx"))
    print("written:", os.path.join(OUT, "templat-barang.xlsx"), os.path.join(OUT, "templat-pelanggan.xlsx"))
