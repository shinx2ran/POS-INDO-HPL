#!/usr/bin/env python3
"""Baca "Formulir jawaban konsultan pajak" yang sudah diisi dan cetak ringkasan Markdown.

Pemakaian:
    python3 baca_jawaban.py formulir-konsultan-pajak-AB.docx
    python3 baca_jawaban.py isi.docx --data questions.json --kosong formulir-konsultan-pajak.docx
    python3 baca_jawaban.py isi.docx --json          # keluaran JSON (untuk program/uji)

--data   : questions.json (judul pertanyaan, label pilihan, tag). Bawaan: di folder skrip ini.
--kosong : formulir kosong hasil buat_formulir.js, untuk menemukan tulisan di luar kotak.
           Bawaan: formulir-konsultan-pajak.docx di folder skrip ini.

Yang dibaca:
- kotak centang (content control w14:checkbox) dan kotak isian (content control teks) menurut tag-nya;
- teks yang diketik di kotak abu-abu tetapi di luar content control (tetap dihitung sebagai jawaban kotak itu);
- huruf X / v / tanda centang yang diketik di samping kotak, bukan diklik;
- tulisan di luar kotak (dibandingkan dengan formulir kosong), dikelompokkan per pertanyaan;
- dokumen yang content control-nya hilang (misalnya setelah dibuka di Google Docs): teks mentah
  bagian jawaban tiap pertanyaan dicetak, ditambah tebakan centang dari simbol ☒/☑/✔/✅/X;
- kotak centang yang status Word-nya (w14) hilang (misalnya disimpan dengan Word 2007), atau yang
  diisi X/☒ di dalam kotak tanpa diklik: dibaca dari simbol di dalam kotak;
- pilihan yang dicoret, dihapus, disorot atau ditebalkan ("coret yang tidak perlu");
- komentar Word (Review > New Comment), dicetak di bawah pertanyaan yang dikomentari;
- kotak "kecuali nomor" pada pintasan kelompok ("2 s/d 4", "nomor dua dan empat"); kalau isinya tidak
  bisa dibaca dengan pasti, pintasan tidak dipakai dan ditandai untuk diperiksa;
- bagian yang tidak tercakup anggapan sementara dan belum dijawab, dan centang yang bertentangan
  dengan anggapan sementara padahal "Setuju" atau pintasan kelompok dicentang;
- formulir versi lama: versi 6 Desember (diberi peringatan) dan versi 7 Desember yang lebih awal, yang
  masih punya tanggal per kelompok dan kotak "Kelompok yang dijawab dalam pengiriman ini". Untuk
  versi 6 Desember, data (questions.json) dan formulir kosong versi itu diambil dari riwayat git
  (VERSI_LAMA), karena nomor 26-29 belum ada dan beberapa kalimatnya sudah diubah. Untuk versi
  7 Desember awal, formulir kosong versi itu diambil dari riwayat git (commit KOSONG_7DES_AWAL)
  sebagai pembanding, karena nomor dan kotaknya sama tetapi beberapa kalimatnya sudah diubah.

File .odt, .doc dan .rtf diubah dulu ke .docx dengan LibreOffice (soffice), kalau terpasang.

Hanya memakai pustaka standar Python (ditambah LibreOffice untuk .odt/.doc/.rtf).
"""
import argparse
import difflib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
import xml.etree.ElementTree as ET
from collections import Counter, OrderedDict

W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
W14 = "{http://schemas.microsoft.com/office/word/2010/wordml}"
PLACEHOLDER = "Ketik di sini"
LABEL_SETUJU = "Setuju dengan anggapan sementara"
LABEL_BAHAS = "Perlu dibahas dulu (telepon atau bertemu)"
TANDA_RE = re.compile("^[\\(\\[]?\\s*([xXvV\u2713\u2714\u221a\u2611\u2612\u25a0\u2717\u2718\u2705\u274e\U0001f5f9])\\s*[\\)\\]]?$")
GLYPH_CENTANG = "\u2612\u2611\u2714\u2713\u25a0\u2717\u2718\u2705\u274e\U0001f5f9"   # ☒☑✔✓■✗✘✅❎🗹
DIR = os.path.dirname(os.path.abspath(__file__))
# Formulir kosong versi 7 Desember 2026 yang lebih awal (masih dengan tanggal per kelompok dan nama
# aplikasi kasir lama), di riwayat git: pembanding untuk formulir terisi versi itu.
KOSONG_7DES_AWAL = "c3354b5:docs/formulir-konsultan-pajak.docx"
# Formulir versi lain (tanggal "diperbarui" berbeda dengan questions.json): commit git tempat data dan
# formulir kosong versi itu tersimpan. Formulir seperti itu dibaca dengan data dan formulir kosong versinya.
VERSI_LAMA = {"6 Desember 2026": "07c00a9"}
JUDUL_BERTENGGAT = re.compile(r"^([A-E])\. Paling lambat ")


def bersih_md(s):
    return s.replace("**", "").replace("`", "")


def tanpa_vs(s):
    """Buang pemilih variasi emoji (✔️ = ✔ + U+FE0F) supaya tanda dari papan ketik ponsel dikenali."""
    return (s or "").replace("\ufe0f", "").replace("\ufe0e", "")


def cocok_tanda(s):
    return bool(TANDA_RE.match(tanpa_vs(s).strip()))


def spasi(s):
    return re.sub(r"\s+", " ", s or "").strip()


def benar(v):
    return (v or "").strip().lower() in ("1", "true", "on")


# ------------------------------------------------------------------ membaca docx
def run_text(r):
    out = []
    for ch in r:
        t = ch.tag
        if t == W + "t":
            out.append(ch.text or "")
        elif t == W + "tab":
            out.append("\t")
        elif t in (W + "br", W + "cr"):
            out.append("\n")
        elif t == W + "noBreakHyphen":
            out.append("-")
        elif t == W + "sym":
            try:
                out.append(chr(int(ch.get(W + "char"), 16)))
            except (TypeError, ValueError):
                pass
    return "".join(out)


def nyala(el):
    return el is not None and (el.get(W + "val") or "true").lower() not in ("0", "false", "off", "none")


def format_run(r):
    """Tanda format pada sebuah run yang bisa berarti 'dipilih' atau 'dicoret'."""
    rpr = r.find(W + "rPr")
    f = set()
    if rpr is None:
        return frozenset()
    if nyala(rpr.find(W + "strike")) or nyala(rpr.find(W + "dstrike")):
        f.add("dicoret")
    h = rpr.find(W + "highlight")
    if h is not None and (h.get(W + "val") or "none") != "none":
        f.add("disorot")
    shd = rpr.find(W + "shd")
    if shd is not None and (shd.get(W + "fill") or "auto").upper() not in ("AUTO", "FFFFFF", ""):
        f.add("disorot")
    if nyala(rpr.find(W + "b")):
        f.add("ditebalkan")
    u = rpr.find(W + "u")
    if u is not None and (u.get(W + "val") or "single") != "none":
        f.add("digarisbawahi")
    c = rpr.find(W + "color")
    if c is not None and (c.get(W + "val") or "auto").upper() not in ("AUTO", "000000"):
        f.add("diberi warna")
    return frozenset(f)


def sdt_info(sdt):
    pr = sdt.find(W + "sdtPr")
    info = {"tag": None, "alias": None, "jenis": "tx", "dicentang": False, "placeholder": False}
    if pr is None:
        return info
    t = pr.find(W + "tag")
    if t is not None:
        info["tag"] = t.get(W + "val")
    a = pr.find(W + "alias")
    if a is not None:
        info["alias"] = a.get(W + "val")
    cb = pr.find(W14 + "checkbox")
    if cb is not None:
        info["jenis"] = "cb"
        c = cb.find(W14 + "checked")
        info["dicentang"] = c is not None and benar(c.get(W14 + "val", "1"))
    ph = pr.find(W + "showingPlcHdr")
    if ph is not None:
        info["placeholder"] = ph.get(W + "val") is None or benar(ph.get(W + "val"))
    return info


def teks_konten(el):
    """Teks di dalam sdtContent (tanpa teks terhapus)."""
    out = []

    def rec(e):
        for ch in e:
            if ch.tag in (W + "del", W + "moveFrom", W + "pPr", W + "rPr"):
                continue
            if ch.tag == W + "r":
                out.append(run_text(ch))
            elif ch.tag == W + "p":
                if out:
                    out.append("\n")
                rec(ch)
            else:
                rec(ch)
    if el is not None:
        rec(el)
    return "".join(out)


class Paragraf:
    def __init__(self, idx, sel, blok):
        self.idx = idx
        self.sel = sel          # nomor sel tabel (None = di luar tabel)
        self.blok = blok        # info sdt tingkat blok yang membungkus paragraf ini
        self.token = []         # ("t", teks, format) | ("sdt", info, teks)
        self.area = None
        self.komentar = []      # id komentar Word yang menempel di paragraf ini

    def teks(self, centang=True):
        out = []
        for tk in self.token:
            if tk[0] == "t":
                out.append(tk[1])
            elif tk[1]["jenis"] == "cb":
                out.append("☒" if (centang and tk[1]["dicentang"]) else "☐")
            else:
                out.append("" if tk[1]["placeholder"] else tk[2])
        return "".join(out)

    def tag_cb(self):
        return [tk[1]["tag"] for tk in self.token if tk[0] == "sdt" and tk[1]["jenis"] == "cb"]

    def tag_tx(self):
        tags = [tk[1]["tag"] for tk in self.token if tk[0] == "sdt" and tk[1]["jenis"] == "tx"]
        if self.blok and self.blok["jenis"] == "tx":
            tags.append(self.blok["tag"])
        return tags


def anak_baris(tbl):
    """Baris langsung sebuah tabel (juga yang dibungkus sdt/customXml)."""
    for ch in tbl:
        if ch.tag == W + "tr":
            yield ch
        elif ch.tag in (W + "sdt", W + "customXml"):
            inner = ch.find(W + "sdtContent") if ch.tag == W + "sdt" else ch
            if inner is not None:
                yield from anak_baris(inner)


def anak_sel(tr):
    """Sel langsung sebuah baris (juga yang dibungkus sdt/customXml)."""
    for ch in tr:
        if ch.tag == W + "tc":
            yield ch
        elif ch.tag in (W + "sdt", W + "customXml"):
            inner = ch.find(W + "sdtContent") if ch.tag == W + "sdt" else ch
            if inner is not None:
                yield from anak_sel(inner)


def baca_komentar(path):
    """id -> {"penulis", "teks"} dari word/comments.xml (kalau ada)."""
    hasil = {}
    with zipfile.ZipFile(path) as z:
        if "word/comments.xml" not in z.namelist():
            return hasil
        root = ET.fromstring(z.read("word/comments.xml"))
    for c in root.iter(W + "comment"):
        baris = []
        for p in c.iter(W + "p"):
            baris.append("".join(run_text(r) for r in p.iter(W + "r")))
        hasil[c.get(W + "id")] = {"penulis": c.get(W + "author") or "", "teks": "\n".join(b for b in baris if b.strip())}
    return hasil


def baca_docx(path):
    with zipfile.ZipFile(path) as z:
        xml = z.read("word/document.xml")
    root = ET.fromstring(xml)
    body = root.find(W + "body")
    paras = []
    sel_hitung = [0]
    tunda = []   # komentar yang dimulai di antara paragraf: tempelkan ke paragraf berikutnya

    def tokens(p, para):
        def rec(el):
            for ch in el:
                t = ch.tag
                if t == W + "r":
                    para.token.append(("t", run_text(ch), format_run(ch)))
                    for cr in ch.iter(W + "commentReference"):
                        para.komentar.append(cr.get(W + "id"))
                elif t in (W + "commentRangeStart", W + "commentReference"):
                    para.komentar.append(ch.get(W + "id"))
                elif t == W + "sdt":
                    info = sdt_info(ch)
                    para.token.append(("sdt", info, teks_konten(ch.find(W + "sdtContent"))))
                elif t in (W + "del", W + "moveFrom", W + "pPr"):
                    continue
                else:
                    rec(ch)
        rec(p)

    def blok(el, sel, info):
        for ch in el:
            t = ch.tag
            if t == W + "p":
                para = Paragraf(len(paras), sel, info)
                para.komentar += tunda
                del tunda[:]
                tokens(ch, para)
                paras.append(para)
            elif t == W + "commentRangeStart":
                tunda.append(ch.get(W + "id"))
            elif t == W + "tbl":
                for tr in anak_baris(ch):
                    for tc in anak_sel(tr):
                        sel_hitung[0] += 1
                        blok(tc, sel_hitung[0], info)
            elif t == W + "sdt":
                blok(ch.find(W + "sdtContent") if ch.find(W + "sdtContent") is not None else [], sel, sdt_info(ch))
            elif t in (W + "customXml",):
                blok(ch, sel, info)
    blok(body, None, None)
    return paras


# ------------------------------------------------------------------ data formulir
class Peta:
    """Struktur formulir: blok (pertanyaan/catatan), tag, label, area."""

    def __init__(self, data):
        self.data = data
        self.blok = OrderedDict()     # area -> info
        self.tag = {}                 # tag -> (area, jenis, label, kelompok_butir)
        self.kelompok = OrderedDict()
        self.jangkar = []             # (teks, area, harus_sama_persis)
        if not data:
            return
        for k in data["kelompok"]:
            hk = k["huruf"]
            nomor = [b["nomor"] for b in k["blok"] if b["jenis"] == "pertanyaan"]
            self.kelompok[hk] = {"judul": k["judul"], "tenggat": k.get("tenggat"), "nomor": nomor}
            self.jangkar.append((k["judul"], "grp" + hk, True))
            self.tag["grp%s_setuju_semua" % hk] = ("grp" + hk, "cb", "Setuju dengan semua anggapan sementara di kelompok ini", None)
            self.tag["grp%s_kecuali" % hk] = ("grp" + hk, "tx", "Kecuali nomor", None)
            # "Kelompok yang dijawab dalam pengiriman ini": hanya ada di formulir lama (tanggal per kelompok)
            self.tag["id_kirim_" + hk] = ("identitas", "cb", "Kelompok " + hk, None)
            for bl in k["blok"]:
                j = bl["jawaban"]
                area = j["prefix"]
                if bl["jenis"] == "pertanyaan":
                    judul = "%d. %s" % (bl["nomor"], bersih_md(bl["judul"]))
                    kepala = j.get("judul") or "Jawaban nomor %d" % bl["nomor"]
                else:
                    judul = bersih_md(bl["teks"])
                    kepala = j["judul"]
                self.jangkar.append((judul[:60], area, False))
                self.jangkar.append((kepala, area, True))
                nama = str(bl["nomor"]) if bl["jenis"] == "pertanyaan" else bersih_md(bl["pembuka"]).rstrip(".")
                info = {"area": area, "kelompok": hk, "nomor": bl.get("nomor"), "judul": judul, "nama": nama,
                        "anggapan": bl.get("anggapan"), "jawaban": j, "kepala": kepala, "eksklusif": []}
                self.blok[area] = info
                umum = []
                if j.get("setuju"):
                    self.tag[area + "_setuju"] = (area, "cb", LABEL_SETUJU, "umum")
                    umum.append(area + "_setuju")
                if j.get("bahas"):
                    self.tag[area + "_bahas"] = (area, "cb", LABEL_BAHAS, "umum")
                    umum.append(area + "_bahas")
                if len(umum) == 2:
                    info["eksklusif"].append(("Setuju / Perlu dibahas", umum))
                for b in j["butir"]:
                    sub = "(%s) " % b["sub"] if b.get("sub") else ""
                    if b["jenis"] == "pilihan":
                        lab = sub + bersih_md(b["label"])
                        tags = [o["tag"] for o in b["opsi"]]
                        for o in b["opsi"]:
                            self.tag[o["tag"]] = (area, "cb", bersih_md(o["label"]), lab)
                        if b.get("tunggal", True) and len(tags) > 1:
                            info["eksklusif"].append((lab, tags))
                    elif b["jenis"] == "isian":
                        self.tag[b["tag"]] = (area, "tx", sub + bersih_md(b["label"]), None)
                self.tag[area + "_catatan"] = (area, "tx", j["catatan_label"], None)
        for t in ("id_nama", "id_tanggal"):
            self.tag[t] = ("identitas", "tx", {"id_nama": "Nama konsultan / kantor", "id_tanggal": "Tanggal diisi"}[t], None)
        self.jangkar += [("Diisi oleh konsultan pajak", "identitas", True), ("Cara mengisi", "cara", True),
                         (data["latar_belakang"]["judul"], "latar", True)]

    def area_tag(self, tag):
        if tag in self.tag:
            return self.tag[tag][0]
        m = re.match(r"^(q\d\d)", tag or "")
        if m:
            return m.group(1)
        m = re.match(r"^(grp[A-E])_", tag or "")
        if m:
            return m.group(1)
        if (tag or "").startswith("id_"):
            return "identitas"
        m = re.match(r"^([a-z0-9]+)_", tag or "")
        return m.group(1) if m else "lain"

    def tag_area(self, area):
        return [t for t, v in self.tag.items() if v[0] == area]


def area_jangkar(peta, teks):
    t = spasi(teks)
    if not t:
        return None
    for awal, area, persis in peta.jangkar:
        if (t == spasi(awal)) if persis else t.startswith(spasi(awal)):
            return area
    # judul kelompok formulir lama ("A. Paling lambat ..."), juga saat dibaca dengan data versi baru
    m = JUDUL_BERTENGGAT.match(t)
    if m:
        return "grp" + m.group(1)
    if not peta.data:
        m = re.match(r"^Jawaban nomor (\d{1,2})$", t)
        if m:
            return "q%02d" % int(m.group(1))
        if t.startswith("Pemberitahuan."):
            return "uji01jan"
        if t.startswith("Permintaan untuk minggu pertama"):
            return "minggu1"
    return None


def sel_isian(paras):
    """Nomor sel tabel yang berisi kotak isian teks (sel abu-abu)."""
    return set(p.sel for p in paras if p.sel is not None and p.tag_tx())


def beri_area(paras, peta):
    kini = "awal"
    isian = sel_isian(paras)
    for p in paras:
        tags = p.tag_cb() + p.tag_tx()
        if tags:
            kini = peta.area_tag(tags[0])
        elif p.sel is None or p.sel not in isian:
            # tulisan konsultan di dalam kotak isian tidak boleh dianggap judul baru
            a = area_jangkar(peta, p.teks())
            if a:
                kini = a
        p.area = kini
    return paras


# ------------------------------------------------------------------ analisis
def label_dari_kosong(paras):
    """tag kotak centang -> teks label sesudahnya (dari formulir kosong)."""
    lab = {}
    for p in paras:
        tk = p.token
        for i, t in enumerate(tk):
            if t[0] == "sdt" and t[1]["jenis"] == "cb":
                seg = []
                for u in tk[i + 1:]:
                    if u[0] == "sdt":
                        break
                    seg.append(u[1])
                lab[t[1]["tag"]] = spasi("".join(seg).split("\t")[0])
    return lab


def cari_tanda(p, label_of):
    """Cari X/v/centang yang diketik di samping kotak dalam satu paragraf.

    Hasil: list (tag, teks_tambahan, apakah_tanda)."""
    hasil = []
    tk = []
    for t in p.token:  # gabungkan teks berurutan
        if t[0] == "t" and tk and tk[-1][0] == "t":
            tk[-1] = ("t", tk[-1][1] + t[1])
        elif t[0] == "t" or t[1]["jenis"] == "cb":
            tk.append(t if t[0] == "t" else ("cb", t[1]))
        else:
            tk.append(("t", t[2] if not t[1]["placeholder"] else ""))
    idx_cb = [i for i, t in enumerate(tk) if t[0] == "cb"]
    if not idx_cb:
        return hasil

    def catat(tag, teks):
        s = teks.strip()
        if s:
            hasil.append((tag, s, cocok_tanda(s)))

    # teks sebelum kotak pertama -> milik kotak pertama
    sebelum = "".join(t[1] for t in tk[:idx_cb[0]] if t[0] == "t")
    catat(tk[idx_cb[0]][1]["tag"], sebelum)
    for n, i in enumerate(idx_cb):
        tag = tk[i][1]["tag"]
        j = idx_cb[n + 1] if n + 1 < len(idx_cb) else len(tk)
        sesudah = "".join(t[1] for t in tk[i + 1:j] if t[0] == "t")
        label = label_of(tag)
        pos = sesudah.find(label) if label else -1
        if pos < 0:
            # label tidak ditemukan: bandingkan secara kasar
            if label and spasi(sesudah) != label:
                sm = difflib.SequenceMatcher(None, label, spasi(sesudah))
                tambah = "".join(spasi(sesudah)[j1:j2] for op, i1, i2, j1, j2 in sm.get_opcodes() if op in ("insert", "replace"))
                catat(tag, tambah)
            continue
        catat(tag, sesudah[:pos])                      # di antara kotak dan label
        sisa = sesudah[pos + len(label):]
        s = sisa.strip()
        if s:
            nempel_kanan = n + 1 < len(idx_cb) and sisa == sisa.rstrip()
            ada_jarak_kiri = sisa != sisa.lstrip()
            milik = tk[idx_cb[n + 1]][1]["tag"] if (nempel_kanan and ada_jarak_kiri) else tag
            catat(milik, sisa)
    return hasil


def tebak_seg(seg, label):
    """True kalau potongan teks berisi label dengan tanda centang (☒, ☑, X, v, ...) di dekatnya."""
    s = spasi(tanpa_vs(seg))
    if not label or label not in s:
        return False
    sisa = spasi(s.replace(label, " ", 1).replace("\u2610", " "))
    return bool(sisa) and cocok_tanda(sisa)


def tebak_centang(ps, info, peta):
    """Mode teks biasa: tebak pilihan yang dicentang dari simbol di teks.

    Pilihan dicari hanya di sel di sebelah kanan sel labelnya, supaya label yang sama
    ("Boleh", "Ya") di baris lain tidak tertukar."""
    sel_teks = OrderedDict()
    for p in ps:
        if p.sel is not None:
            sel_teks.setdefault(p.sel, []).append(p.teks())
    sel_teks = {k: "\n".join(v) for k, v in sel_teks.items()}
    hasil = []

    def cari(sel, opsi):
        if sel not in sel_teks:
            return
        # pilihan dipisah tab, baris baru, atau (setelah Google Docs / WPS) dua spasi atau lebih
        potong = re.split(r"[\t\n]| {2,}", sel_teks[sel])
        for tag, lab in opsi:
            if any(tebak_seg(x, lab) for x in potong):
                hasil.append(tag)

    j = info["jawaban"]
    umum = []
    if j.get("setuju"):
        umum.append((j["prefix"] + "_setuju", LABEL_SETUJU))
    if j.get("bahas"):
        umum.append((j["prefix"] + "_bahas", LABEL_BAHAS))
    for sel, teks in sel_teks.items():
        if any(lab in teks for _, lab in umum):
            cari(sel, umum)
            break
    for b in j["butir"]:
        if b["jenis"] != "pilihan":
            continue
        lab = spasi(("(%s) " % b["sub"] if b.get("sub") else "") + bersih_md(b["label"]))
        for sel, teks in sel_teks.items():
            if spasi(teks).startswith(lab):
                cari(sel + 1, [(o["tag"], bersih_md(o["label"])) for o in b["opsi"]])
                break
    return hasil


def peta_sel(ps):
    """nomor sel -> teks sel, untuk paragraf yang diberikan."""
    st = OrderedDict()
    for p in ps:
        if p.sel is not None:
            st.setdefault(p.sel, []).append(p.teks())
    return OrderedDict((k, "\n".join(v)) for k, v in st.items())


def bersih_isian(teks):
    t = (teks or "").replace(PLACEHOLDER, "")
    return "\n".join(spasi(x) for x in t.split("\n") if spasi(x))


def sel_sesudah(st, label):
    """Teks sel di sebelah kanan (atau di bawah) sel yang teksnya diawali label."""
    lab = spasi(label)
    for sel, teks in st.items():
        if spasi(teks).startswith(lab) and (sel + 1) in st:
            return bersih_isian(st[sel + 1])
    return None


ANGKA_KATA = {"satu": 1, "dua": 2, "tiga": 3, "empat": 4, "lima": 5, "enam": 6, "tujuh": 7, "delapan": 8,
              "sembilan": 9}
_SATUAN = "(satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)"


def kata_ke_angka(s):
    """'dua puluh satu' -> '21', 'empat' -> '4' (cukup untuk nomor 1-29)."""
    s = re.sub(r"\bdua\s+puluh(?:\s+" + _SATUAN + r")?\b",
               lambda m: str(20 + (ANGKA_KATA[m.group(1)] if m.group(1) else 0)), s)
    s = re.sub(r"\bsepuluh\b", "10", s)
    s = re.sub(r"\bsebelas\b", "11", s)
    s = re.sub(r"\b" + _SATUAN + r"\s+belas\b", lambda m: str(10 + ANGKA_KATA[m.group(1)]), s)
    return re.sub(r"\b" + _SATUAN + r"\b", lambda m: str(ANGKA_KATA[m.group(1)]), s)


def baca_kecuali(teks, rentang=None, catatan=None):
    """Isi kotak "kecuali nomor" -> (daftar nomor, daftar masalah).

    Dikenali: angka, rentang ("2-4", "2 s/d 4", "2 sampai dengan 4", "2 hingga 4"), angka dengan kata
    ("dua dan empat"), pemisah (koma, titik koma, "dan", "serta", "nomor", "no."), dan "tidak ada" / "-".
    Kalau ada kata lain, nomor di luar kelompok, atau rentang terbalik, masalahnya dilaporkan; pemanggil
    lalu tidak memakai pintasan kelompok untuk nomor mana pun.
    Nomor kelompok bisa melompat (misalnya E: 22-25 dan 29). Rentang yang kedua ujungnya nomor kelompok
    ini, misalnya "25-29" di E, hanya mengambil nomor kelompok ini di dalamnya (25 dan 29); kalau
    `catatan` (list) diberikan, cara baca itu dicatat di sana. Rentang dengan ujung di luar kelompok
    (misalnya "26-28" di C) tetap dilaporkan sebagai masalah."""
    s = kata_ke_angka(tanpa_vs(teks or "").lower())
    s = re.sub(r"\btidak\s+ada(\s+pengecualian)?\b|\bnihil\b|\bkosong\b", " ", s)
    s = re.sub(r"s\s*/\s*d\.?|\bs\s*\.\s*d\b\.?|\bsd\b|\bsampai\s+dengan\b|\bsampai\b|\bhingga\b|[\u2013\u2014]", "-", s)
    s = re.sub(r"\b(nomor|nomer|nmr|no|nr|dan|serta|juga)\b\.?", " ", s)
    s = re.sub(r"[,;&+/#]", " ", s)
    nomor, masalah = set(), []
    pola = re.compile(r"(\d+)\s*-\s*(\d+)|(\d+)")
    for m in pola.finditer(s):
        if m.group(3):
            nomor.add(int(m.group(3)))
        else:
            a, b = int(m.group(1)), int(m.group(2))
            if a > b:
                masalah.append("rentang terbalik: %d-%d" % (a, b))
            isi = set(range(a, b + 1))
            if rentang is not None and a in rentang and b in rentang and not isi <= set(rentang):
                isi &= set(rentang)
                if catatan is not None:
                    catatan.append("rentang %d-%d dibaca sebagai %s" % (a, b, daftar(sorted(isi))))
            nomor.update(isi)
    sisa = re.sub(r"[\s.:()\-\u00a0]+", "", pola.sub(" ", s))
    if sisa:
        masalah.append("ada kata atau tanda yang tidak dikenal")
    if rentang is not None:
        luar = sorted(n for n in nomor if n not in rentang)
        if luar:
            masalah.append("nomor di luar kelompok ini: %s" % ", ".join(map(str, luar)))
        nomor = set(n for n in nomor if n in rentang)
    return sorted(nomor), masalah


def nomor_dari_teks(s):
    return baca_kecuali(s)[0]


def norm_kosong(p):
    t = p.teks(centang=False).replace(PLACEHOLDER, "")
    return spasi(t)


def centang_dari_simbol(isi):
    """Isi kotak centang -> (dicentang?, sisa teks). '☒', 'X', '☐X', '✔️' dihitung dicentang."""
    sisa = spasi(tanpa_vs(isi or "").replace("☐", " "))
    if not sisa:
        return False, ""
    tanda = GLYPH_CENTANG + "xXvV"
    if cocok_tanda(sisa) or (len(sisa.replace(" ", "")) <= 3 and all(c in tanda + " " for c in sisa)):
        return True, sisa
    return False, sisa


def normalisasi_cb(paras, peta):
    """Kotak centang yang kehilangan w14:checkbox (misalnya disimpan dengan Word 2007) tetap dibaca
    sebagai kotak centang; centangnya dibaca dari simbol di dalam kotak. Hasil: jumlah kotak seperti itu."""
    n = 0
    for p in paras:
        for tk in p.token:
            if tk[0] != "sdt":
                continue
            info = tk[1]
            info.setdefault("isi", tk[2])
            if info["jenis"] != "tx" or not info["tag"]:
                continue
            dikenal = peta.tag.get(info["tag"])
            isi = spasi(tanpa_vs(tk[2])).replace(" ", "")
            mirip_kotak = bool(isi) and len(isi) <= 2 and all(c in "☐" + GLYPH_CENTANG for c in isi)
            if (dikenal and dikenal[1] == "cb") or (not peta.data and mirip_kotak):
                info.update(jenis="cb", tanpa_w14=True, placeholder=False,
                            dicentang=centang_dari_simbol(tk[2])[0])
                n += 1
    return n


def segmen_label(paras):
    """tag kotak centang -> (teks label sesudahnya, tanda format pada label)."""
    seg = {}
    for p in paras:
        tk = p.token
        for i, t in enumerate(tk):
            if not (t[0] == "sdt" and t[1]["jenis"] == "cb" and t[1]["tag"]):
                continue
            teks, fmt = [], set()
            for u in tk[i + 1:]:
                if u[0] == "sdt":
                    break
                bag = u[1]
                putus = "\t" in bag
                if putus:
                    bag = bag.split("\t")[0]
                teks.append(bag)
                if bag.strip() and len(u) > 2:
                    fmt |= u[2]
                if putus:
                    break
            seg[t[1]["tag"]] = (spasi("".join(teks)), frozenset(fmt))
    return seg


TANDA_NEGATIF = ("dicoret", "teks pilihan dihapus")
TANDA_POSITIF = ("disorot", "ditebalkan", "digarisbawahi", "diberi warna")


def pilihan_ditandai_lain(paras, kosong_paras):
    """Pilihan yang ditandai bukan dengan kotak: label dicoret, dihapus, diubah, disorot, ditebalkan."""
    hasil = {}
    if not kosong_paras:
        return hasil
    seg_k = segmen_label(kosong_paras)
    for tag, (tn, fn) in segmen_label(paras).items():
        if tag not in seg_k:
            continue
        tb, fb = seg_k[tag]
        ket = []
        if tb and tb not in tn:
            if not tn:
                ket.append("teks pilihan dihapus")
            elif any(op in ("delete", "replace") for op, *_ in difflib.SequenceMatcher(None, tb, tn).get_opcodes()):
                ket.append("teks pilihan diubah menjadi \"%s\"" % tn)
        ket += sorted(fn - fb)
        if ket:
            hasil[tag] = ", ".join(ket)
    return hasil


def tebak_dari_tanda(jawaban, ditandai):
    """Tebak pilihan dari tanda pada teks pilihan: satu pilihan disorot/ditebalkan -> itu yang dipilih;
    semua pilihan lain dicoret/dihapus -> pilihan yang tersisa yang dipilih."""
    out = []
    for b in jawaban["butir"]:
        if b["jenis"] != "pilihan":
            continue
        tags = [o["tag"] for o in b["opsi"]]
        neg = [t for t in tags if t in ditandai and any(k in ditandai[t] for k in TANDA_NEGATIF)]
        pos = [t for t in tags if t in ditandai and t not in neg and any(k in ditandai[t] for k in TANDA_POSITIF)]
        if len(pos) == 1:
            out.append(pos[0])
        elif neg and not pos and len(tags) > 1 and len(tags) - len(neg) == 1:
            out += [t for t in tags if t not in neg]
    return out


DIJAWAB_TANDA = "dijawab dengan menandai teks pilihan (bukan kotaknya); periksa"


def label_baris(b):
    return ("(%s) " % b["sub"] if b.get("sub") else "") + bersih_md(b.get("singkat") or b.get("label") or "")


def kunci_butir(b):
    return b["tag"] if b["jenis"] == "isian" else b["opsi"][0]["tag"]


def bertenggat(paras, ctl=None):
    """Formulir versi lama dengan tanggal per kelompok: ada kotak id_kirim_* atau judul "A. Paling lambat ..."."""
    if ctl is None:
        ctl = [tk[1]["tag"] for p in paras for tk in p.token if tk[0] == "sdt" and tk[1]["tag"]]
    if any((t or "").startswith("id_kirim_") for t in ctl):
        return True
    return any(JUDUL_BERTENGGAT.match(spasi(p.teks())) for p in paras)


def git_show(ref):
    """Isi file dari riwayat git (bytes); None kalau git atau commit-nya tidak tersedia."""
    try:
        r = subprocess.run(["git", "-C", DIR, "show", ref], capture_output=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return None
    return r.stdout if r.returncode == 0 else None


def docx_dari_git(ref):
    """Formulir .docx dari riwayat git, sudah dibaca (baca_docx); None kalau tidak tersedia."""
    isi = git_show(ref)
    if not isi or not isi.startswith(b"PK"):
        return None
    fd, tmp = tempfile.mkstemp(suffix=".docx", prefix="kosong_lama_")
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(isi)
        return baca_docx(tmp)
    except Exception:
        return None
    finally:
        os.remove(tmp)


def kosong_7des_awal():
    """Formulir kosong versi 7 Desember awal dari riwayat git; None kalau tidak tersedia."""
    return docx_dari_git(KOSONG_7DES_AWAL)


def versi_dari_git(versi):
    """(commit, data, formulir kosong) untuk formulir versi lain (VERSI_LAMA); None kalau tidak tersedia."""
    ref = VERSI_LAMA.get(versi)
    if not ref:
        return None
    isi = git_show(ref + ":tools/konsultan/questions.json")
    kosong = docx_dari_git(ref + ":docs/formulir-konsultan-pajak.docx")
    if not isi or kosong is None:
        return None
    try:
        data = json.loads(isi.decode("utf-8"))
    except ValueError:
        return None
    if ((data.get("formulir") or {}).get("diperbarui")) != versi:
        return None
    return ref, data, kosong


def analisis_lengkap(path, peta, kosong_paras, ambil_kosong_lama=kosong_7des_awal, ambil_versi_lama=versi_dari_git):
    """analisis(), lalu baca ulang formulir versi lama dengan pembanding versi itu:
    - versi lain (mis. 6 Desember): dengan data dan formulir kosong versi itu dari riwayat git; peta versi itu
      disimpan di hasil["_peta"] untuk md();
    - 7 Desember awal (tanggal per kelompok): dengan formulir kosong versi itu."""
    hasil = analisis(path, peta, kosong_paras)
    versi_data = ((peta.data or {}).get("formulir") or {}).get("diperbarui")
    versi_file = hasil.get("versi_formulir")
    if versi_data and versi_file and versi_file != versi_data and ambil_versi_lama:
        lama = ambil_versi_lama(versi_file)
        if lama is not None:
            ref, data_lama, kosong_lama = lama
            peta_lama = Peta(data_lama)
            hasil = analisis(path, peta_lama, kosong_lama)
            nomor_baru = sorted(set(b["nomor"] for b in peta.blok.values() if b.get("nomor"))
                                - set(b["nomor"] for b in peta_lama.blok.values() if b.get("nomor")),
                                key=lambda n: int(n) if str(n).isdigit() else 999)
            hasil["peringatan"].insert(0, (
                "Formulir ini versi %s, tetapi pembaca memakai data versi %s. Karena itu formulir ini dibaca dengan "
                "data dan formulir kosong versi %s dari riwayat git (%s), sehingga status tiap nomor di bawah ini "
                "sesuai formulir yang diisi. %sPertanyaan yang diubah sesudahnya (lihat catatan perubahan di halaman "
                "pertanyaan) mungkin perlu ditanyakan ulang.")
                % (versi_file, versi_data, versi_file, ref,
                   ("Nomor %s belum ada di formulir ini dan belum dijawab. " % ", ".join(map(str, nomor_baru)))
                   if nomor_baru else ""))
            hasil["pembanding_kosong_versi"] = "%s (data dan formulir kosong dari git %s)" % (versi_file, ref)
            hasil["_peta"] = peta_lama
            return hasil
    if hasil.get("perlu_kosong_lama"):
        lama = ambil_kosong_lama() if ambil_kosong_lama else None
        if lama is not None:
            hasil = analisis(path, peta, lama)
            hasil["pembanding_kosong_versi"] = "7 Desember 2026 awal, dengan tanggal per kelompok (git %s)" % KOSONG_7DES_AWAL
    return hasil


def analisis(path, peta, kosong_paras):
    paras = beri_area(baca_docx(path), peta)
    hasil = OrderedDict()
    hasil["kotak_tanpa_w14"] = normalisasi_cb(paras, peta)
    if kosong_paras:
        normalisasi_cb(kosong_paras, peta)
    # ------------------------------------------------ kumpulan control
    ctl = OrderedDict()
    ganda = []
    sel_tx = {}
    for p in paras:
        for tk in p.token:
            if tk[0] == "sdt" and tk[1]["tag"]:
                tag = tk[1]["tag"]
                if tag in ctl:
                    ganda.append(tag)
                    continue
                ctl[tag] = {"jenis": tk[1]["jenis"], "dicentang": tk[1]["dicentang"], "alias": tk[1]["alias"],
                            "teks": "" if tk[1]["placeholder"] else tk[2], "para": p.idx, "sel": p.sel,
                            "area": p.area, "isi": tk[2], "tanpa_w14": tk[1].get("tanpa_w14", False)}
                if tk[1]["jenis"] == "tx" and p.sel is not None:
                    sel_tx.setdefault(p.sel, []).append(tag)
        if p.blok and p.blok.get("tag") and p.blok["tag"] not in ctl:
            b = p.blok
            ctl[b["tag"]] = {"jenis": b["jenis"], "dicentang": b["dicentang"], "alias": b["alias"], "teks": None,
                             "para": p.idx, "sel": p.sel, "area": p.area, "isi": None, "tanpa_w14": False}
            if b["jenis"] == "tx" and p.sel is not None:
                sel_tx.setdefault(p.sel, []).append(b["tag"])
    # teks kotak isian = seluruh teks sel abu-abu (termasuk yang diketik di luar control)
    sel_para = {}
    for p in paras:
        if p.sel is not None:
            sel_para.setdefault(p.sel, []).append(p)
    for sel, tags in sel_tx.items():
        if len(tags) == 1:
            teks = "\n".join(p.teks() for p in sel_para[sel])
            ctl[tags[0]]["teks"] = teks
    for tag, c in ctl.items():
        if c["jenis"] == "tx" and c["teks"] is None:   # control tingkat blok di luar tabel
            c["teks"] = "\n".join(p.teks() for p in paras if p.blok and p.blok.get("tag") == tag)
        if c["jenis"] == "tx":
            t = (c["teks"] or "").replace(PLACEHOLDER, "")
            c["teks"] = "\n".join(spasi(x) for x in t.split("\n") if spasi(x))
    # ------------------------------------------------ label kotak centang
    lab_kosong = label_dari_kosong(kosong_paras) if kosong_paras else {}

    def label_of(tag):
        if tag in lab_kosong:
            return lab_kosong[tag]
        if tag in peta.tag:
            return peta.tag[tag][2]
        alias = (ctl.get(tag) or {}).get("alias")
        return alias.split(": ", 1)[-1] if alias else None

    # ------------------------------------------------ X yang diketik di samping kotak
    tanda = {}       # tag -> teks tanda
    tambahan = []    # (area, tag, teks)
    for p in paras:
        if p.tag_cb():
            for tag, teks, is_tanda in cari_tanda(p, label_of):
                if is_tanda:
                    tanda[tag] = teks
                else:
                    tambahan.append((p.area, tag, teks))
    # ------------------------------------------------ isi di dalam kotak centang
    # Status Word (w14:checked) dan simbol di dalam kotak dibandingkan. Kalau berbeda, kotak
    # ditandai "perlu diperiksa"; simbol centang yang diketik di dalam kotak tetap dihitung.
    periksa = {}     # tag -> catatan
    for tag, c in ctl.items():
        if c["jenis"] != "cb":
            continue
        ya, sisa = centang_dari_simbol(c["isi"])
        if c["tanpa_w14"]:
            if sisa and not ya:
                tambahan.append((c["area"], tag, sisa))
            continue
        if c["dicentang"] and not ya:
            periksa[tag] = "status kotak dicentang, tetapi simbol di dalam kotak bukan tanda centang"
        elif not c["dicentang"] and ya:
            tanda[tag] = "%s (di dalam kotak)" % sisa
            periksa[tag] = ("simbol di dalam kotak (%s) berarti dicentang, tetapi status kotak Word tidak dicentang; "
                            "dihitung sebagai dicentang" % sisa)
        elif sisa and not ya:
            tambahan.append((c["area"], tag, sisa))
    # ------------------------------------------------ pilihan yang dicoret / dihapus / disorot
    ditandai_lain = pilihan_ditandai_lain(paras, kosong_paras)
    # ------------------------------------------------ komentar Word
    isi_komentar = baca_komentar(path)
    area_komentar = OrderedDict()
    for p in paras:
        for cid in p.komentar:
            if cid not in area_komentar:
                area_komentar[cid] = p.area
    for cid in isi_komentar:
        area_komentar.setdefault(cid, "lain")
    komentar_area = {}
    for cid, a in area_komentar.items():
        if cid in isi_komentar:
            komentar_area.setdefault(a, []).append(isi_komentar[cid])
    # ------------------------------------------------ tulisan di luar kotak
    luar = []        # (area, teks)
    pembanding = kosong_paras is not None
    if pembanding:
        sel_k = sel_isian(kosong_paras)
        cnt = Counter(norm_kosong(p) for p in kosong_paras
                      if not p.tag_cb() and not (p.sel is not None and p.sel in sel_k))
        for p in paras:
            if p.tag_cb() or p.tag_tx() or (p.sel is not None and p.sel in sel_tx):
                continue
            n = norm_kosong(p)
            if not n:
                continue
            if cnt[n] > 0:
                cnt[n] -= 1
                continue
            luar.append((p.area, p.teks()))
    # ------------------------------------------------ mode teks biasa (control hilang)
    ada_tag = set(ctl)
    hasil["file"] = os.path.basename(path)
    hasil["pembanding_kosong"] = pembanding
    hasil["tag_ganda"] = sorted(set(ganda))
    hasil["tag_tak_dikenal"] = sorted(t for t in ada_tag if peta.data and t not in peta.tag)
    # identitas
    idn = {"nama": (ctl.get("id_nama") or {}).get("teks", None), "tanggal": (ctl.get("id_tanggal") or {}).get("teks", None),
           "kelompok_dikirim": [], "dibaca_sebagai_teks": False}
    for hk in (peta.kelompok or {h: None for h in "ABCDE"}):
        c = ctl.get("id_kirim_" + hk)
        if c and (c["dicentang"] or ("id_kirim_" + hk) in tanda):
            idn["kelompok_dikirim"].append(hk)
    area_teks = set()     # area yang dibaca lewat struktur tabel karena control hilang
    if not any(t.startswith("id_") for t in ctl):
        st = peta_sel([p for p in paras if p.area == "identitas"])
        n = sel_sesudah(st, "Nama konsultan / kantor")
        t = sel_sesudah(st, "Tanggal diisi")
        k = sel_sesudah(st, "Kelompok yang dijawab dalam pengiriman ini")
        if n is not None or t is not None:
            idn.update(nama=n or None, tanggal=t or None, dibaca_sebagai_teks=True)
            area_teks.add("identitas")
            for baris in (k or "").split("\n"):
                m = re.search(r"\b([A-E]) \(nomor", baris)
                if m and tebak_seg(baris, baris[m.start():].strip()):
                    idn["kelompok_dikirim"].append(m.group(1))
    hasil["identitas"] = idn
    # pintasan kelompok
    grp = OrderedDict()
    for hk, kinfo in peta.kelompok.items():
        c = ctl.get("grp%s_setuju_semua" % hk)
        k = ctl.get("grp%s_kecuali" % hk)
        dipakai = bool(c and (c["dicentang"] or ("grp%s_setuju_semua" % hk) in tanda))
        kec_teks = (k or {}).get("teks") or ""
        sebagai_teks = False
        if c is None and k is None:
            # control hilang: baca dari tabel pintasan (sel kiri = kotak + kalimat, sel kanan = nomor)
            st = peta_sel([p for p in paras if p.area == "grp" + hk])
            for sel, teks in st.items():
                if "Saya setuju dengan semua anggapan sementara" in teks:
                    awal = spasi(tanpa_vs(teks)).replace("☐", "").strip()
                    dipakai = bool(re.match("^[" + GLYPH_CENTANG + r"xXvV]\s*Saya setuju", awal)
                                   or re.search("kecuali nomor:\\s*[" + GLYPH_CENTANG + "xXvV]$", awal))
                    kec_teks = bersih_isian(st.get(sel + 1, ""))
                    sebagai_teks = True
                    area_teks.add("grp" + hk)
                    break
        cat_rentang = []
        kecuali, masalah = baca_kecuali(kec_teks, set(kinfo["nomor"]), cat_rentang)
        grp[hk] = {"dipakai": dipakai, "kecuali_teks": kec_teks, "kecuali": kecuali, "kecuali_masalah": masalah,
                   "kecuali_rentang": cat_rentang,
                   "ragu": bool(dipakai and masalah), "terbaca": c is not None, "dibaca_sebagai_teks": sebagai_teks,
                   "judul": kinfo["judul"], "tenggat": kinfo["tenggat"]}
        if not dipakai and kec_teks:
            grp[hk]["catatan"] = "kotak 'kecuali nomor' diisi, tetapi kotak setuju-semua tidak dicentang"
        if dipakai and masalah:
            grp[hk]["catatan"] = ("pintasan dicentang, tetapi isi kotak 'kecuali nomor' tidak terbaca pasti (%s); "
                                  "pintasan TIDAK dipakai untuk nomor mana pun sampai diperiksa" % "; ".join(masalah))
    hasil["kelompok"] = grp
    # tulisan di luar kotak di area kelompok/identitas
    hasil["luar_kotak_lain"] = [{"area": a, "teks": t} for a, t in luar if a not in peta.blok and a not in area_teks]
    hasil["komentar_lain"] = [dict(k, area=a) for a, ks in komentar_area.items() if a not in peta.blok for k in ks]
    # per blok
    blok = OrderedDict()
    terjawab_butir = {}   # kunci butir -> sudah dijawab?
    kosong_area = {}
    if kosong_paras:
        for p in beri_area(kosong_paras, peta):
            kosong_area.setdefault(p.area, []).append(norm_kosong(p))
    for area, info in peta.blok.items():
        j = info["jawaban"]
        r = OrderedDict()
        r["nomor"] = info["nomor"]
        r["nama"] = info["nama"]
        r["judul"] = info["judul"]
        r["kelompok"] = info["kelompok"]
        harap = peta.tag_area(area)
        ada = [t for t in harap if t in ctl]
        r["teks_biasa"] = len(ada) == 0
        r["control_hilang"] = [t for t in harap if t not in ctl] if 0 < len(ada) < len(harap) else []
        dicentang, isian, ditandai = [], OrderedDict(), OrderedDict()
        for t in harap:
            c = ctl.get(t)
            if not c:
                continue
            if c["jenis"] == "cb":
                if c["dicentang"]:
                    dicentang.append(t)
                if t in tanda:
                    ditandai[t] = tanda[t]
            elif c["teks"]:
                isian[t] = c["teks"]
        r["dicentang"] = dicentang
        r["ditandai_tangan"] = ditandai
        r["isian"] = isian
        r["teks_tambahan"] = [{"dekat": tg, "teks": tx} for a, tg, tx in tambahan if a == area]
        # pada mode teks biasa, perubahan dilaporkan lewat "baris_berubah"
        r["luar_kotak"] = [t for a, t in luar if a == area] if ada else []
        r["komentar"] = komentar_area.get(area, [])
        r["pilihan_ditandai"] = OrderedDict((t, ditandai_lain[t]) for t in harap if t in ditandai_lain)
        r["tebakan_tanda"] = tebak_dari_tanda(j, r["pilihan_ditandai"])
        r["periksa_kotak"] = OrderedDict((t, periksa[t]) for t in harap if t in periksa)
        r["kotak_tanpa_w14"] = [t for t in harap if t in ctl and ctl[t]["tanpa_w14"]]
        terpilih = set(dicentang) | set(ditandai)
        konflik = []
        for lab, tags in info["eksklusif"]:
            on = [t for t in tags if t in terpilih]
            if len(on) > 1:
                konflik.append("%s: %s" % (lab, " + ".join(label_of(t) or t for t in on)))
        r["konflik"] = konflik
        # teks mentah area (mode teks biasa / control hilang)
        if r["teks_biasa"] or r["control_hilang"]:
            ps = [p for p in paras if p.area == area]
            mulai = 0
            for i, p in enumerate(ps):
                if spasi(p.teks()).startswith(info["kepala"]):
                    mulai = i
                    break
            mentah = [p.teks().replace(PLACEHOLDER, "") for p in ps[mulai:]]
            r["teks_mentah"] = "\n".join(x.rstrip() for x in mentah if spasi(x))
            pemb = Counter(kosong_area.get(area, []))
            berubah = []
            for p in ps:
                n = norm_kosong(p)
                if not n:
                    continue
                if pemb[n] > 0:
                    pemb[n] -= 1
                else:
                    berubah.append(p.teks().replace(PLACEHOLDER, "").strip())
            r["baris_berubah"] = berubah if kosong_paras else None
            r["tebakan_centang"] = tebak_centang(ps, info, peta)
            st = peta_sel(ps)
            tebak_isi = OrderedDict()
            for t in harap:
                if t in ctl or peta.tag[t][1] != "tx":
                    continue
                v = sel_sesudah(st, peta.tag[t][2])
                if v:
                    tebak_isi[t] = v
            r["tebakan_isian"] = tebak_isi
            tb = set(r["tebakan_centang"])
            for lab, tags in info["eksklusif"]:
                on = [t for t in tags if t in tb]
                if len(on) > 1:
                    konflik.append("(tebakan dari teks) %s: %s" % (lab, " + ".join(label_of(t) or t for t in on)))
        # semua pilihan yang terbaca (diklik, diketik, ditebak dari teks atau dari tanda pada teks pilihan)
        pilih = terpilih | set(r.get("tebakan_centang") or []) | set(r["tebakan_tanda"])
        isian_semua = set(isian) | set((r.get("tebakan_isian") or {}).keys())
        # pintasan kelompok
        g = grp.get(info["kelompok"], {})
        pintas = bool(g.get("dipakai")) and not g.get("ragu") and info["nomor"] is not None \
            and info["nomor"] not in g.get("kecuali", []) and bool(j.get("setuju"))
        ragu = bool(g.get("ragu")) and info["nomor"] is not None and bool(j.get("setuju"))
        r["lewat_pintasan"] = pintas
        setuju_on = (area + "_setuju") in pilih
        if pintas and (area + "_bahas") in terpilih:
            konflik.append("Pintasan kelompok %s (setuju semua) dicentang, tetapi nomor ini juga dicentang "
                           "'Perlu dibahas dulu'" % info["kelompok"])
        # centang yang bertentangan dengan anggapan sementara
        def_opsi = set(j.get("anggapan_opsi") or [])
        if def_opsi and (setuju_on or pintas):
            sumber = ("'Setuju dengan anggapan sementara'" if setuju_on
                      else "Pintasan kelompok %s (setuju semua)" % info["kelompok"])
            for b in j["butir"]:
                if b["jenis"] != "pilihan":
                    continue
                tags = [o["tag"] for o in b["opsi"]]
                d = [t for t in tags if t in def_opsi]
                beda = [t for t in tags if t in pilih and t not in def_opsi]
                if d and beda:
                    konflik.append("%s dicentang, tetapi pada \"%s\" dipilih \"%s\"; anggapan sementara: \"%s\""
                                   % (sumber, label_baris(b), " + ".join(label_of(t) or t for t in beda),
                                      " / ".join(label_of(t) or t for t in d)))
        # baris jawaban: sudah dijawab atau belum; yang tidak tercakup anggapan sementara
        baris = []
        judul_terbuka = False
        for b in j["butir"]:
            if b["jenis"] == "judul":
                judul_terbuka = bool(b.get("terbuka"))
                continue
            ok = (any(o["tag"] in pilih for o in b["opsi"]) if b["jenis"] == "pilihan" else b["tag"] in isian_semua)
            terjawab_butir[kunci_butir(b)] = ok
            if b.get("bersyarat"):
                continue
            baris.append((label_baris(b), bool(b.get("terbuka") or judul_terbuka), ok))
        if j.get("catatan_terbuka"):
            baris.append((j["catatan_label"], True, (area + "_catatan") in isian_semua))
        # status
        tersentuh = bool(terpilih or isian or r["teks_tambahan"] or r["luar_kotak"] or r["komentar"]
                         or r["pilihan_ditandai"])
        if r["teks_biasa"] or r["control_hilang"]:
            tersentuh = tersentuh or bool(r.get("baris_berubah") or r.get("tebakan_centang") or r.get("tebakan_isian"))
        r["tersentuh"] = tersentuh
        r["tanpa_tanggapan"] = False
        if r["teks_biasa"]:
            if tersentuh and konflik:
                status = "KONFLIK (dibaca sebagai teks biasa; kotak isian hilang)"
            elif tersentuh:
                status = "dibaca sebagai teks biasa (kotak isian hilang); periksa teks mentah"
            elif pintas:
                status = ("setuju dengan anggapan sementara (lewat pintasan kelompok %s); dibaca sebagai teks biasa"
                          % info["kelompok"])
            elif kosong_paras:
                status = "dibaca sebagai teks biasa (kotak isian hilang); tidak ada perubahan dibanding formulir kosong"
            else:
                status = "dibaca sebagai teks biasa (kotak isian hilang); lihat teks mentah"
        elif not tersentuh:
            if pintas:
                status = "setuju dengan anggapan sementara (lewat pintasan kelompok %s)" % info["kelompok"]
            elif ragu:
                status = ("PERIKSA: pintasan kelompok %s dicentang, tetapi isi kotak 'kecuali nomor' tidak terbaca pasti"
                          % info["kelompok"])
            elif j.get("diam"):
                status = j["diam"]["status"]
                r["tanpa_tanggapan"] = True
            else:
                status = "belum disentuh"
        elif konflik:
            status = "KONFLIK"
        elif (area + "_bahas") in pilih:
            status = "perlu dibahas"
        elif setuju_on and not (pilih - {area + "_setuju"}) and not isian:
            status = "setuju dengan anggapan sementara"
        elif not ((terpilih | set(r.get("tebakan_centang") or [])) or isian):
            if r["pilihan_ditandai"]:
                status = DIJAWAB_TANDA
            elif r["komentar"] and not (r["luar_kotak"] or r["teks_tambahan"]):
                status = "dijawab, hanya dengan komentar Word"
            else:
                status = "dijawab, hanya dengan tulisan di luar kotak"
        else:
            status = "dijawab"
        # bagian yang tidak tercakup anggapan sementara dan masih kosong
        r["belum_dijawab"] = []
        r["kosong_anggapan_berlaku"] = []
        if (status in ("dijawab", DIJAWAB_TANDA) or status.startswith("setuju dengan anggapan sementara")) \
                and not r["teks_biasa"]:
            r["belum_dijawab"] = [lab for lab, terbuka, ok in baris if terbuka and not ok]
            if status in ("dijawab", DIJAWAB_TANDA) and not setuju_on and not pintas:
                r["kosong_anggapan_berlaku"] = [lab for lab, terbuka, ok in baris if not terbuka and not ok]
            if r["belum_dijawab"]:
                status += "; belum dijawab: " + ", ".join(r["belum_dijawab"])
        r["status"] = status
        blok[area] = r
    hasil["blok"] = blok
    # ringkasan
    hasil["belum_disentuh"] = [r["nama"] for a, r in blok.items() if r["status"] == "belum disentuh"]
    hasil["lewat_pintasan"] = [r["nama"] for a, r in blok.items() if r["lewat_pintasan"] and not r["tersentuh"]]
    hasil["pintasan_ragu"] = [r["nama"] for a, r in blok.items() if r["status"].startswith("PERIKSA")]
    hasil["tanpa_tanggapan"] = [r["nama"] for a, r in blok.items() if r["tanpa_tanggapan"]]
    hasil["masih_terbuka"] = OrderedDict((r["nama"], r["belum_dijawab"]) for a, r in blok.items() if r["belum_dijawab"])
    hasil["konflik"] = OrderedDict((r["nama"], r["konflik"]) for a, r in blok.items() if r["konflik"])
    hasil["perlu_dibahas"] = [r["nama"] for a, r in blok.items()
                              if (a + "_bahas") in (set(r["dicentang"]) | set(r["ditandai_tangan"])
                                                    | set(r.get("tebakan_centang") or []) | set(r["tebakan_tanda"]))]
    hasil["ditandai_tangan"] = [r["nama"] for a, r in blok.items() if r["ditandai_tangan"]]
    hasil["pilihan_ditandai"] = [r["nama"] for a, r in blok.items() if r["pilihan_ditandai"]]
    hasil["periksa_kotak"] = [r["nama"] for a, r in blok.items() if r["periksa_kotak"]]
    hasil["komentar"] = [r["nama"] for a, r in blok.items() if r["komentar"]]
    hasil["luar_kotak"] = [r["nama"] for a, r in blok.items() if r["luar_kotak"] or r["teks_tambahan"]]
    hasil["teks_biasa"] = [r["nama"] for a, r in blok.items() if r["teks_biasa"] or r["control_hilang"]]
    hasil["kelompok_berisi"] = sorted(set(r["kelompok"] for a, r in blok.items()
                                          if r["status"] != "belum disentuh" and "tidak ada perubahan" not in r["status"]
                                          and not r["tanpa_tanggapan"] and not r["status"].startswith("PERIKSA"))
                                      | set(hk for hk, g in grp.items() if g["dipakai"]))
    # (versi lama punya butir dengan "tenggat_kelompok" dan peringatan "diminta paling lambat ..."; tanggal
    # per kelompok sudah dihapus, jadi butir itu tidak lagi diberi peringatan tenggat)
    peringatan = []
    # versi formulir: formulir lama (mis. 6 Desember, 25 pertanyaan) harus dibaca dengan data dan formulir
    # kosong versi itu, karena nomor 25 (c) dihapus dan nomor 26-29 ditambah pada 7 Desember
    versi_data = ((peta.data or {}).get("formulir") or {}).get("diperbarui")
    versi_file = None
    for p in paras[:12]:
        m = re.search(r"diperbarui (\d{1,2} \w+ \d{4})", p.teks())
        if m:
            versi_file = m.group(1)
            break
    hasil["versi_formulir"] = versi_file
    # formulir 7 Desember awal: tanggal per kelompok, kotak "Kelompok yang dijawab dalam pengiriman ini"
    data_bertenggat = any(k.get("tenggat") for k in (peta.data or {}).get("kelompok", []))
    hasil["formulir_bertenggat"] = bertenggat(paras, ctl)
    hasil["perlu_kosong_lama"] = bool(
        hasil["formulir_bertenggat"] and not data_bertenggat and kosong_paras is not None
        and not bertenggat(kosong_paras) and (versi_file is None or versi_file == versi_data))
    if hasil["perlu_kosong_lama"]:
        peringatan.append("Formulir ini versi %s yang lebih awal (masih dengan tanggal per kelompok). Nomor dan kotaknya "
                          "sama, jadi jawabannya terbaca; tetapi beberapa kalimat formulir sudah diubah sesudahnya, "
                          "sehingga kalimat lama bisa terbaca sebagai tulisan di luar kotak, dan status beberapa nomor (mis. "
                          "\"dijawab, hanya dengan tulisan di luar kotak\", atau bagian yang belum dijawab) bisa keliru. "
                          "Centang dan isian kotak tetap terbaca benar. Baca ulang dengan --kosong formulir kosong versi "
                          "itu (git show %s)." % (versi_data or "7 Desember 2026", KOSONG_7DES_AWAL))
    if versi_data and versi_file and versi_file != versi_data:
        peringatan.append("Formulir ini versi %s, tetapi pembaca memakai data versi %s. Status tiap nomor, pintasan "
                          "kelompok dan tulisan di luar kotak di bawah ini tidak bisa dipercaya (kalimat dan nomor "
                          "formulir berbeda). Baca ulang dengan --data dan --kosong dari versi %s (lihat riwayat git "
                          "questions.json dan docs/formulir-konsultan-pajak.docx)."
                          % (versi_file, versi_data, versi_file))
    for hk, g in grp.items():
        if g["ragu"]:
            peringatan.append("Kotak 'kecuali nomor' kelompok %s tidak terbaca pasti (\"%s\"): pintasan kelompok %s "
                              "tidak dipakai; periksa dan tanyakan ke konsultan." % (hk, g["kecuali_teks"], hk))
    hasil["peringatan"] = peringatan
    jumlah_ctl = len([t for t in ctl if t in peta.tag]) if peta.data else len(ctl)
    hasil["mode"] = ("kotak isian utuh" if hasil["teks_biasa"] == [] else
                     "teks biasa (semua kotak isian hilang)" if jumlah_ctl == 0 else
                     "sebagian kotak isian hilang")
    hasil["_label"] = {t: label_of(t) for t in set(list(ctl) + list(peta.tag))}
    if not peta.data:
        # tanpa questions.json: daftar semua control apa adanya, atau teks mentah dokumen
        hasil["tanpa_data"] = [{"tag": t, "alias": c.get("alias"), "jenis": c["jenis"],
                                "dicentang": c["dicentang"] or t in tanda, "teks": c.get("teks")}
                               for t, c in ctl.items()]
        hasil["teks_dokumen"] = "\n".join(p.teks().replace(PLACEHOLDER, "").rstrip() for p in paras
                                          if spasi(p.teks().replace(PLACEHOLDER, ""))) if not ctl else None
        hasil["mode"] = "tanpa questions.json; " + ("daftar kotak isian apa adanya" if ctl else "teks biasa, dicetak mentah")
    return hasil


# ------------------------------------------------------------------ Markdown
def daftar(x):
    return ", ".join(map(str, x)) or "-"


def md(hasil, peta):
    peta = hasil.get("_peta") or peta   # formulir versi lain: dibaca dengan data versi itu
    L = []
    lab = hasil["_label"]
    nama = lambda t: lab.get(t) or t
    L.append("# Ringkasan jawaban konsultan pajak")
    L.append("")
    L.append("- File: `%s`" % hasil["file"])
    L.append("- Mode baca: %s" % hasil["mode"])
    if hasil.get("kotak_tanpa_w14"):
        L.append("- %d kotak centang kehilangan status Word (w14), mungkin disimpan dengan Word 2007 atau aplikasi "
                 "lain; centangnya dibaca dari simbol di dalam kotak." % hasil["kotak_tanpa_w14"])
    if hasil.get("pembanding_kosong_versi"):
        L.append("- Dibandingkan dengan formulir kosong versi %s." % hasil["pembanding_kosong_versi"])
    if not hasil["pembanding_kosong"]:
        L.append("- Formulir kosong tidak ditemukan: tulisan di luar kotak tidak bisa diperiksa (pakai `--kosong`).")
    idn = hasil["identitas"]
    if idn.get("dibaca_sebagai_teks"):
        L.append("- Identitas dibaca dari tabel (kotak isian hilang); periksa ulang.")
    L.append("- Nama konsultan / kantor: %s" % (idn["nama"] or "(kosong)"))
    L.append("- Tanggal diisi: %s" % (idn["tanggal"] or "(kosong)"))
    if hasil.get("formulir_bertenggat") or idn["kelompok_dikirim"]:
        # hanya formulir lama punya kotak "Kelompok yang dijawab dalam pengiriman ini"
        L.append("- Kelompok yang dicentang sebagai dijawab (formulir lama): %s"
                 % (", ".join(idn["kelompok_dikirim"]) or "(tidak ada)"))
    L.append("- Kelompok yang berisi jawaban: %s" % (", ".join(hasil["kelompok_berisi"]) or "(tidak ada)"))
    L.append("")
    if hasil.get("peringatan"):
        L.append("## Peringatan")
        L.append("")
        for x in hasil["peringatan"]:
            L.append("- **%s**" % x)
        L.append("")
    L.append("## Ringkasan")
    L.append("")
    pint = []
    for hk, g in hasil["kelompok"].items():
        if g["dipakai"] and g.get("ragu"):
            pint.append("%s (TIDAK dipakai: kotak kecuali berisi \"%s\")" % (hk, g["kecuali_teks"]))
        elif g["dipakai"]:
            pint.append("%s (kecuali nomor: %s%s)" % (hk, daftar(g["kecuali"]), "".join(
                "; %s" % x for x in g.get("kecuali_rentang", []))))
    L.append("- Pintasan kelompok dipakai: %s" % ("; ".join(pint) or "tidak ada"))
    L.append("- Setuju lewat pintasan kelompok: %s" % daftar(hasil["lewat_pintasan"]))
    L.append("- Belum disentuh: %s" % daftar(hasil["belum_disentuh"]))
    if hasil.get("pintasan_ragu"):
        L.append("- **Perlu diperiksa (pintasan kelompok tidak terbaca pasti):** %s" % daftar(hasil["pintasan_ragu"]))
    if hasil.get("tanpa_tanggapan"):
        L.append("- Pemberitahuan tanpa tanggapan (diam berarti tidak ada keberatan): %s" % daftar(hasil["tanpa_tanggapan"]))
    if hasil.get("masih_terbuka"):
        L.append("- **Bagian yang tidak tercakup anggapan sementara dan belum dijawab:** %s"
                 % "; ".join("%s: %s" % (k, ", ".join(v)) for k, v in hasil["masih_terbuka"].items()))
    else:
        L.append("- Bagian yang tidak tercakup anggapan sementara dan belum dijawab: -")
    L.append("- Perlu dibahas: %s" % daftar(hasil["perlu_dibahas"]))
    if hasil["konflik"]:
        L.append("- **Konflik centang:** " + "; ".join("%s (%s)" % (k, " / ".join(v)) for k, v in hasil["konflik"].items()))
    else:
        L.append("- Konflik centang: -")
    L.append("- Ditandai dengan ketikan (X/v) di samping atau di dalam kotak: %s" % daftar(hasil["ditandai_tangan"]))
    L.append("- Pilihan dicoret, dihapus, disorot atau ditebalkan: %s" % daftar(hasil["pilihan_ditandai"]))
    L.append("- Kotak yang perlu diperiksa: %s" % daftar(hasil["periksa_kotak"]))
    L.append("- Ada komentar Word: %s" % daftar(hasil["komentar"]))
    L.append("- Ada tulisan di luar kotak: %s" % daftar(hasil["luar_kotak"]))
    L.append("- Dibaca sebagai teks biasa (kotak isian hilang): %s" % daftar(hasil["teks_biasa"]))
    for hk, g in hasil["kelompok"].items():
        if g.get("catatan"):
            L.append("- Kelompok %s: %s (isi: \"%s\")" % (hk, g["catatan"], g["kecuali_teks"]))
    if hasil["tag_ganda"]:
        L.append("- Tag ganda (control tersalin?): %s" % ", ".join(hasil["tag_ganda"]))
    if hasil["tag_tak_dikenal"]:
        L.append("- Tag tak dikenal (formulir versi lain?): %s" % ", ".join(hasil["tag_tak_dikenal"]))
    for x in hasil["luar_kotak_lain"]:
        L.append("- Tulisan di luar kotak (%s): \"%s\"" % (x["area"], spasi(x["teks"])))
    for x in hasil.get("komentar_lain", []):
        L.append("- Komentar Word (%s, %s): \"%s\"" % (x["area"], x["penulis"] or "tanpa nama", spasi(x["teks"])))
    L.append("")
    if "tanpa_data" in hasil:
        L.append("## Semua kotak (tanpa questions.json)")
        L.append("")
        for c in hasil["tanpa_data"]:
            if c["jenis"] == "cb":
                L.append("- [%s] `%s` %s" % ("x" if c["dicentang"] else " ", c["tag"], c["alias"] or ""))
            else:
                L.append("- `%s` %s: %s" % (c["tag"], c["alias"] or "", (c["teks"] or "(kosong)").replace("\n", " / ")))
        if hasil.get("teks_dokumen"):
            L += ["", "## Teks dokumen (mentah)", "", "```text", hasil["teks_dokumen"], "```"]
        return "\n".join(L).rstrip() + "\n"
    kini = None
    for area, r in hasil["blok"].items():
        if r["kelompok"] != kini:
            kini = r["kelompok"]
            g = hasil["kelompok"].get(kini, {})
            L.append("## %s" % (g.get("judul") or "Kelompok %s" % kini))
            L.append("")
            if g.get("dipakai") and g.get("ragu"):
                L.append("Pintasan kelompok: dicentang, tetapi **TIDAK dipakai** karena isi kotak kecuali tidak terbaca "
                         "pasti: \"%s\" (%s)" % (g["kecuali_teks"], "; ".join(g["kecuali_masalah"])))
            elif g.get("dipakai"):
                L.append("Pintasan kelompok: **setuju dengan semua anggapan sementara**, kecuali nomor: %s"
                         % (g["kecuali_teks"] or "-"))
            else:
                L.append("Pintasan kelompok: tidak dipakai")
            L.append("")
        info = peta.blok[area]
        L.append("### %s" % (r["judul"] if r["nomor"] else info["kepala"]))
        L.append("")
        L.append("- Status: **%s**" % r["status"])
        if info.get("anggapan"):
            L.append("- Anggapan sementara: %s" % bersih_md(info["anggapan"]))
        # jawaban dalam urutan formulir
        for t in peta.tag_area(area) or (r["dicentang"] + list(r["ditandai_tangan"]) + list(r["isian"])):
            grup = peta.tag.get(t, (None, None, None, None))[3]
            pre = "" if not grup or grup == "umum" else grup + ": "
            if t in r["ditandai_tangan"]:
                L.append("- [x] %s%s  *(ditandai dengan ketikan \"%s\", bukan diklik)*"
                         % (pre, nama(t), r["ditandai_tangan"][t]))
            elif t in r["dicentang"]:
                L.append("- [x] %s%s" % (pre, nama(t)))
            elif t in r["isian"]:
                baris = r["isian"][t].split("\n")
                L.append("- %s: %s" % (nama(t), baris[0]))
                for b in baris[1:]:
                    L.append("  %s" % b)
        for t in r["tebakan_tanda"]:
            grup = peta.tag.get(t, (None, None, None, None))[3]
            pre = "" if not grup or grup == "umum" else grup + ": "
            L.append("- [x?] %s%s  *(tebakan dari tanda pada teks pilihan)*" % (pre, nama(t)))
        for t, k in r["pilihan_ditandai"].items():
            L.append("- Teks pilihan \"%s\": %s" % (nama(t), k))
        for t, k in r["periksa_kotak"].items():
            L.append("- **Periksa kotak \"%s\":** %s" % (nama(t), k))
        for x in r["teks_tambahan"]:
            L.append("- Teks diketik di samping atau di dalam kotak \"%s\": \"%s\"" % (nama(x["dekat"]), x["teks"]))
        for t in r["luar_kotak"]:
            L.append("- Tulisan di luar kotak: \"%s\"" % spasi(t))
        for k in r["komentar"]:
            L.append("- Komentar Word (%s): \"%s\"" % (k["penulis"] or "tanpa nama", spasi(k["teks"])))
        if r["belum_dijawab"]:
            L.append("- **Belum dijawab (tidak tercakup anggapan sementara):** %s" % ", ".join(r["belum_dijawab"]))
        if r["kosong_anggapan_berlaku"]:
            L.append("- Kosong, anggapan sementara berlaku: %s" % ", ".join(r["kosong_anggapan_berlaku"]))
        for k in r["konflik"]:
            L.append("- **KONFLIK:** %s" % k)
        if r["control_hilang"]:
            L.append("- Kotak isian yang hilang: %s" % ", ".join(r["control_hilang"]))
        if r["teks_biasa"] or r["control_hilang"]:
            for t in r.get("tebakan_centang") or []:
                grup = peta.tag.get(t, (None, None, None, None))[3]
                pre = "" if not grup or grup == "umum" else grup + ": "
                L.append("- [x?] %s%s  *(tebakan dari simbol di teks)*" % (pre, nama(t)))
            for t, v in (r.get("tebakan_isian") or {}).items():
                baris = v.split("\n")
                L.append("- %s: %s  *(dibaca dari tabel)*" % (nama(t), baris[0]))
                for b in baris[1:]:
                    L.append("  %s" % b)
            if r.get("baris_berubah"):
                L.append("- Baris yang berubah dibanding formulir kosong:")
                for b in r["baris_berubah"]:
                    L.append("  - %s" % spasi(b))
            L.append("- Teks mentah bagian jawaban:")
            L.append("")
            L.append("```text")
            L.append(r.get("teks_mentah") or "")
            L.append("```")
        L.append("")
    return "\n".join(L).rstrip() + "\n"


def teks_mentah_darurat(path):
    """Teks semua bagian Word di dalam file, tanpa memahami strukturnya."""
    out = []
    try:
        with zipfile.ZipFile(path) as z:
            for n in z.namelist():
                if n.startswith("word/") and n.endswith(".xml"):
                    x = z.read(n).decode("utf-8", "replace")
                    x = re.sub(r"</w:p>", "\n", x)
                    x = re.sub(r"<w:tab/>", "\t", x)
                    x = re.sub(r"<[^>]+>", "", x)
                    out += [ln for ln in x.split("\n") if ln.strip()]
    except Exception as e:
        out.append("(tidak bisa dibuka: %s)" % e)
    return "\n".join(out)


def jenis_file(path):
    """'docx', 'odt', 'doc', 'rtf' atau None (PDF, foto, dan lain-lain)."""
    with open(path, "rb") as f:
        awal = f.read(8)
    if awal.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        return "doc"
    if awal.startswith(b"{\\rtf"):
        return "rtf"
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as z:
            nama = z.namelist()
            if "word/document.xml" in nama:
                return "docx"
            if "mimetype" in nama and z.read("mimetype").startswith(b"application/vnd.oasis.opendocument.text"):
                return "odt"
    return None


def ke_docx(path):
    """Ubah .odt/.doc/.rtf ke .docx dengan LibreOffice. Hasil: (path .docx, folder sementara)."""
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    perintah = "soffice --headless --convert-to docx --outdir <folder> \"%s\"" % path
    if not soffice:
        sys.exit("File %s bukan .docx. LibreOffice (soffice) tidak ditemukan; ubah dulu ke .docx dengan:\n  %s"
                 % (path, perintah))
    tmp = tempfile.mkdtemp(prefix="baca_jawaban_")
    r = subprocess.run([soffice, "--headless", "--convert-to", "docx", "--outdir", tmp, path],
                       capture_output=True, text=True, timeout=300)
    hasil = os.path.join(tmp, os.path.splitext(os.path.basename(path))[0] + ".docx")
    if not os.path.exists(hasil):
        shutil.rmtree(tmp, ignore_errors=True)
        sys.exit("File %s tidak bisa diubah ke .docx (%s). Coba sendiri:\n  %s"
                 % (path, (r.stderr or r.stdout).strip()[-300:], perintah))
    return hasil, tmp


def main():
    ap = argparse.ArgumentParser(description="Baca formulir jawaban konsultan pajak (.docx; .odt/.doc/.rtf diubah dulu)")
    ap.add_argument("docx")
    ap.add_argument("--data", default=os.path.join(DIR, "questions.json"))
    ap.add_argument("--kosong", default=os.path.join(DIR, "..", "..", "docs", "formulir-konsultan-pajak.docx"))
    ap.add_argument("--json", action="store_true", help="keluaran JSON")
    a = ap.parse_args()
    if not os.path.isfile(a.docx):
        sys.exit("File %s tidak ada." % a.docx)
    jenis = jenis_file(a.docx)
    tmp = None
    path = a.docx
    if jenis is None:
        sys.exit("File %s bukan dokumen Word/LibreOffice (.docx, .odt, .doc, .rtf). "
                 "PDF, foto dan pindaian dibaca manual." % a.docx)
    if jenis != "docx":
        path, tmp = ke_docx(a.docx)
        print("Catatan: %s (.%s) diubah dulu ke .docx dengan LibreOffice." % (os.path.basename(a.docx), jenis),
              file=sys.stderr)
    try:
        data = None
        if a.data and os.path.exists(a.data):
            with open(a.data, encoding="utf-8") as f:
                data = json.load(f)
        else:
            print("Peringatan: %s tidak ada; label pertanyaan diambil dari tag saja." % a.data, file=sys.stderr)
        peta = Peta(data)
        kosong = None
        if a.kosong and os.path.exists(a.kosong) and os.path.abspath(a.kosong) != os.path.abspath(a.docx):
            try:
                kosong = baca_docx(a.kosong)
            except Exception as e:  # formulir kosong rusak: lanjut tanpa pembanding
                print("Peringatan: formulir kosong tidak bisa dibaca: %s" % e, file=sys.stderr)
        try:
            hasil = analisis_lengkap(path, peta, kosong)
        except Exception as e:  # jangan gagal total: cetak teks mentah dokumen, keluar dengan kode 1
            print("# Ringkasan jawaban konsultan pajak\n\nStruktur formulir tidak bisa dibaca (%s: %s). "
                  "Teks mentah dokumen:\n\n```text\n%s\n```" % (type(e).__name__, e, teks_mentah_darurat(path)))
            sys.exit(1)
        if jenis != "docx":
            hasil["file"] = "%s (diubah dari .%s)" % (os.path.basename(a.docx), jenis)
        if a.json:
            out = dict(hasil)
            out.pop("_label", None)
            out.pop("_peta", None)
            print(json.dumps(out, ensure_ascii=False, indent=2))
        else:
            sys.stdout.write(md(hasil, peta))
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
