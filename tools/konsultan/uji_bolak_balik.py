#!/usr/bin/env python3
"""Uji bolak-balik: isi formulir seperti konsultan, baca lagi, periksa ringkasannya.

Pemakaian:  python3 uji_bolak_balik.py [--md path/ke/pertanyaan-konsultan-pajak.md]

Langkah:
 0. (kalau --md diberikan) data questions.json dicetak balik ke Markdown dan dibandingkan
    dengan halaman sumber.
 1. Salin formulir kosong, lalu isi lewat XML persis seperti yang dilakukan Word:
    kotak dicentang (w14:checked=1, simbol menjadi ☒), teks diketik di kotak isian,
    satu pintasan kelompok dipakai, satu huruf X diketik di samping kotak, satu tulisan di
    luar kotak, satu teks diketik di kotak abu-abu tetapi di luar content control, satu
    konflik (Setuju + Perlu dibahas), sebagian dibiarkan kosong.
 2. Jalankan baca_jawaban.py dan periksa hasilnya.
 3. Buka salinan terisi dengan LibreOffice (ubah ke PDF) untuk membuktikan file tetap sah.
 4. Versi "teks biasa": semua content control dibuang (seperti setelah dibuka di Google Docs),
    dan versi sebagian (control nomor 13 saja yang dibuang). Pembaca harus tetap jalan dan
    melaporkan teks mentah.
 5. Kasus dari pemeriksa, dibuat ulang pada formulir kosong (hasil di uji/kasus/): jalur tercepat
    A+B (tanpa peringatan, bagian yang tidak tercakup anggapan), isi kotak "kecuali nomor"
    ("2 s/d 4", "nomor dua dan empat", teks yang tidak terbaca pasti), centang yang bertentangan
    dengan anggapan sementara, pilihan dicoret/dihapus/disorot, tanda ✅/✔️ dari ponsel, control
    dibuang dengan tab menjadi spasi, jawaban sebagai komentar Word, X/☒ di dalam kotak tanpa
    diklik, w14:checkbox hilang (Word 2007), formulir versi lain (6 Desember, dan 7 Desember awal
    yang masih punya tanggal per kelompok), serta file .odt dan .doc.
 6. PDF versi cetak: tanpa "Ketik di sini", petunjuk untuk tulisan tangan.
Butuh: lxml (sudah terpasang bersama python-docx), LibreOffice (soffice).
"""
import argparse
import copy
import json
import os
import shutil
import subprocess
import sys
import zipfile

from lxml import etree

DIR = os.path.dirname(os.path.abspath(__file__))
DOCS = os.path.join(DIR, "..", "..", "docs")
KOSONG = os.path.join(DOCS, "formulir-konsultan-pajak.docx")
OUT = os.path.join(DIR, "uji")
WNS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
W14NS = "http://schemas.microsoft.com/office/word/2010/wordml"
W = "{%s}" % WNS
W14 = "{%s}" % W14NS
NS = {"w": WNS, "w14": W14NS}

sys.path.insert(0, DIR)
import baca_jawaban  # noqa: E402


# ------------------------------------------------------------------ alat isi
def buka(path):
    with zipfile.ZipFile(path) as z:
        return {n: z.read(n) for n in z.namelist()}


def simpan(files, doc, path):
    files = dict(files)
    files["word/document.xml"] = etree.tostring(doc, xml_declaration=True, encoding="UTF-8", standalone=True)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        for n, b in files.items():
            z.writestr(n, b)


def sdt(doc, tag):
    r = doc.xpath("//w:sdt[w:sdtPr/w:tag/@w:val=$t]", namespaces=NS, t=tag)
    assert len(r) == 1, "tag %s ditemukan %d kali" % (tag, len(r))
    return r[0]


def sdt_ada(doc, tag):
    return any(x.get(W + "val") == tag for x in doc.iter(W + "tag"))


def centang(doc, tag):
    """Seperti klik di Word: w14:checked=1 dan simbol menjadi ☒."""
    s = sdt(doc, tag)
    s.find(".//w14:checkbox/w14:checked", NS).set(W14 + "val", "1")
    s.find("w:sdtContent//w:t", NS).text = "☒"


def ketik(doc, tag, teks):
    """Seperti mengetik di kotak isian teks biasa (multiLine): placeholder hilang."""
    s = sdt(doc, tag)
    pr = s.find("w:sdtPr", NS)
    ph = pr.find("w:showingPlcHdr", NS)
    if ph is not None:
        pr.remove(ph)
    content = s.find("w:sdtContent", NS)
    for ch in list(content):
        content.remove(ch)
    r = etree.SubElement(content, W + "r")
    rpr = pr.find("w:rPr", NS)
    if rpr is not None:
        r.append(copy.deepcopy(rpr))
    for i, baris in enumerate(teks.split("\n")):
        if i:
            etree.SubElement(r, W + "br")
        t = etree.SubElement(r, W + "t")
        t.text = baris
        t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")


def ketik_di_awal_run_sesudah(doc, tag, teks):
    """Seperti klik tepat di kanan kotak centang lalu mengetik: teks masuk ke awal run berikutnya."""
    s = sdt(doc, tag)
    nxt = s.getnext()
    while nxt is not None and nxt.tag != W + "r":
        nxt = nxt.getnext()
    t = nxt.find("w:t", NS)
    t.text = teks + t.text
    t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")


def ketik_sesudah_control(doc, tag, teks):
    """Teks diketik di kotak abu-abu, tetapi di luar content control (sesudahnya)."""
    s = sdt(doc, tag)
    r = etree.Element(W + "r")
    t = etree.SubElement(r, W + "t")
    t.text = teks
    t.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    s.addnext(r)


def paragraf_baru_sesudah(doc, teks_awal, teks):
    """Tulisan di luar kotak: paragraf baru sesudah paragraf yang diawali teks_awal."""
    for p in doc.iter(W + "p"):
        isi = "".join(p.itertext())
        if isi.startswith(teks_awal):
            baru = etree.Element(W + "p")
            r = etree.SubElement(baru, W + "r")
            t = etree.SubElement(r, W + "t")
            t.text = teks
            p.addnext(baru)
            return
    raise AssertionError("paragraf tidak ditemukan: " + teks_awal)


def buang_control(doc, awalan=None):
    """Seperti Google Docs/WPS yang mengubah content control menjadi teks biasa."""
    n = 0
    for s in list(doc.iter(W + "sdt")):
        tag = s.find("w:sdtPr/w:tag", NS)
        tv = tag.get(W + "val") if tag is not None else ""
        if awalan and not tv.startswith(awalan):
            continue
        content = s.find("w:sdtContent", NS)
        parent = s.getparent()
        i = parent.index(s)
        for ch in list(content):
            parent.insert(i, ch)
            i += 1
        parent.remove(s)
        n += 1
    return n


# ------------------------------------------------------------------ pemeriksa
class Cek:
    def __init__(self):
        self.lulus = 0
        self.gagal = []

    def __call__(self, nama, nyata, harap):
        if nyata == harap:
            self.lulus += 1
            print("  LULUS  %s" % nama)
        else:
            self.gagal.append(nama)
            print("  GAGAL  %s\n         harap: %r\n         nyata: %r" % (nama, harap, nyata))


def baca(path, kosong=KOSONG, ambil_kosong_lama=baca_jawaban.kosong_7des_awal,
         ambil_versi_lama=baca_jawaban.versi_dari_git):
    data = json.load(open(os.path.join(DIR, "questions.json"), encoding="utf-8"))
    peta = baca_jawaban.Peta(data)
    hasil = baca_jawaban.analisis_lengkap(path, peta, baca_jawaban.baca_docx(kosong), ambil_kosong_lama,
                                          ambil_versi_lama)
    return hasil, baca_jawaban.md(hasil, peta)


def dari_git(ref, nama):
    """Formulir kosong versi lama dari riwayat git (None kalau tidak tersedia)."""
    r = subprocess.run(["git", "-C", DIR, "show", ref], capture_output=True)
    if r.returncode != 0 or not r.stdout.startswith(b"PK"):
        return None
    os.makedirs(KASUS, exist_ok=True)
    path = os.path.join(KASUS, nama)
    open(path, "wb").write(r.stdout)
    return path


def soffice(args, cwd):
    return subprocess.run(["soffice", "--headless"] + args, cwd=cwd, capture_output=True, text=True, timeout=240)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--md", help="halaman sumber pertanyaan-konsultan-pajak.md untuk dibandingkan")
    a = ap.parse_args()
    cek = Cek()
    os.makedirs(OUT, exist_ok=True)

    if a.md:
        print("0. Data questions.json dibandingkan dengan halaman sumber")
        r = subprocess.run(["node", os.path.join(DIR, "buat_formulir.js"), "--markdown"], capture_output=True, text=True)
        cek("Markdown dari data sama persis dengan %s" % os.path.basename(a.md), r.stdout, open(a.md, encoding="utf-8").read())

    print("1. Mengisi salinan formulir seperti konsultan")
    files = buka(KOSONG)
    doc = etree.fromstring(files["word/document.xml"])
    ketik(doc, "id_nama", "Kantor Konsultan Pajak Contoh")
    ketik(doc, "id_tanggal", "10 Desember 2026")
    centang(doc, "q01_setuju")                                   # 1: setuju
    centang(doc, "q02a_ya")                                      # 2: dijawab rinci
    ketik(doc, "q02a_tanggal", "1 Januari 2027")
    centang(doc, "q02b_tidak_boleh")
    centang(doc, "q02c_boleh_syarat")
    ketik(doc, "q02c_catatan", "Laci, rekening dan nomor nota harus benar-benar terpisah.")
    ketik(doc, "q02_catatan", "Toko kedua ikut menjadi PKP.\nDasar hukum menyusul.")
    centang(doc, "q03_bahas")                                    # 3: perlu dibahas
    centang(doc, "q04_cara_b")                                   # 4: dijawab
    centang(doc, "q04_nota_boleh")
    centang(doc, "q04_faktur_tidak_boleh")
    ketik(doc, "q04_catatan", "Di faktur pajak tidak ada baris pembulatan.")
    centang(doc, "q05_setuju")                                   # 5: konflik
    centang(doc, "q05_bahas")
    # 6: dibiarkan kosong
    ketik_di_awal_run_sesudah(doc, "q07_ya", "X")                # 7: X diketik di samping kotak "Ya"
    # 8: dibiarkan kosong
    paragraf_baru_sesudah(doc, "9. Penjualan ke proyek interior",  # 9: tulisan di luar kotak
                          "Menurut saya dasar PPN-nya harga pasar.")
    centang(doc, "grpB_setuju_semua")                            # B: pintasan kelompok
    ketik(doc, "grpB_kecuali", "11 dan 13")
    centang(doc, "q11_piutang_pribadi")
    centang(doc, "q11_lunas_pribadi")
    centang(doc, "q13a_ditolak")
    ketik(doc, "q13a_rincian", "Konverter menolak baris PPN 495.")
    centang(doc, "uji01jan_boleh")
    centang(doc, "q15a_boleh")                                   # C
    centang(doc, "q15b_tidak_boleh")
    ketik_sesudah_control(doc, "q15b_dokumen", "Nota retur")     # di kotak abu-abu, di luar control
    centang(doc, "q25b_memenuhi")                                # E: 25 (b) saja
    ketik(doc, "q25_catatan", "Bagian (a) menyusul.")
    terisi = os.path.join(OUT, "formulir-konsultan-pajak-AB.docx")
    simpan(files, doc, terisi)
    print("   ditulis:", terisi)

    print("2. Membaca kembali dengan baca_jawaban.py")
    h, teks = baca(terisi)
    open(os.path.join(OUT, "ringkasan-AB.md"), "w", encoding="utf-8").write(teks)
    b = h["blok"]
    cek("mode baca", h["mode"], "kotak isian utuh")
    cek("nama konsultan", h["identitas"]["nama"], "Kantor Konsultan Pajak Contoh")
    cek("tanggal diisi", h["identitas"]["tanggal"], "10 Desember 2026")
    cek("tidak ada lagi kotak 'kelompok yang dijawab' (seluruh formulir dijawab sekaligus)",
        (h["identitas"]["kelompok_dikirim"], [t for t in baca_jawaban.Peta(json.load(open(os.path.join(DIR, "questions.json"),
         encoding="utf-8"))).tag if t.startswith("id_kirim_") and sdt_ada(doc, t)]), ([], []))
    cek("ringkasan tanpa baris 'kelompok yang dicentang'", "Kelompok yang dicentang" in teks, False)
    cek("judul kelompok di ringkasan memakai topik", "## B. Peralihan ke CV" in teks and "paling lambat" not in teks, True)
    cek("pintasan kelompok B dipakai", h["kelompok"]["B"]["dipakai"], True)
    cek("pintasan B kecuali", h["kelompok"]["B"]["kecuali"], [11, 13])
    cek("pintasan kelompok lain tidak dipakai", [k for k, g in h["kelompok"].items() if g["dipakai"]], ["B"])
    cek("setuju lewat pintasan", h["lewat_pintasan"], ["10", "12", "26"])
    cek("belum disentuh", h["belum_disentuh"],
        ["6", "8", "14", "16", "17", "27", "28", "Permintaan untuk minggu pertama setelah CV menjadi PKP", "18", "19", "20", "21",
         "22", "23", "24", "29"])
    cek("perlu dibahas", h["perlu_dibahas"], ["3", "5"])
    cek("konflik hanya di nomor 5", list(h["konflik"]), ["5"])
    cek("isi konflik nomor 5", h["konflik"]["5"],
        ["Setuju / Perlu dibahas: Setuju dengan anggapan sementara + Perlu dibahas dulu (telepon atau bertemu)"])
    cek("status 1 (setuju; baris 1 Januari 2027 tidak tercakup anggapan)", b["q01"]["status"],
        "setuju dengan anggapan sementara; belum dijawab: PKP mulai 1 Januari 2027")
    cek("status 2 (bagian d kosong dan tidak tercakup anggapan)", b["q02"]["status"],
        "dijawab; belum dijawab: (d) Pajang terpisah")
    cek("2 dicentang", b["q02"]["dicentang"], ["q02a_ya", "q02b_tidak_boleh", "q02c_boleh_syarat"])
    cek("2 isian", dict(b["q02"]["isian"]), {
        "q02_catatan": "Toko kedua ikut menjadi PKP.\nDasar hukum menyusul.",
        "q02a_tanggal": "1 Januari 2027",
        "q02c_catatan": "Laci, rekening dan nomor nota harus benar-benar terpisah."})
    cek("status 3", b["q03"]["status"], "perlu dibahas")
    cek("status 5", b["q05"]["status"], "KONFLIK")
    cek("status 6", b["q06"]["status"], "belum disentuh")
    cek("7: X diketik di samping kotak Ya", dict(b["q07"]["ditandai_tangan"]), {"q07_ya": "X"})
    cek("7: tidak ada kotak yang diklik", b["q07"]["dicentang"], [])
    cek("ringkasan: ditandai ketikan", h["ditandai_tangan"], ["7"])
    cek("9: tulisan di luar kotak", b["q09"]["luar_kotak"], ["Menurut saya dasar PPN-nya harga pasar."])
    cek("ringkasan: tulisan di luar kotak", h["luar_kotak"], ["9"])
    cek("status 10 (pintasan; cara masuk tidak tercakup anggapan)", b["q10"]["status"],
        "setuju dengan anggapan sementara (lewat pintasan kelompok B); belum dijawab: Cara masuk")
    cek("status 11 (dikecualikan, dijawab)", (b["q11"]["status"], b["q11"]["dicentang"]),
        ("dijawab; belum dijawab: Utang ke supplier", ["q11_piutang_pribadi", "q11_lunas_pribadi"]))
    cek("ringkasan: bagian yang masih terbuka", dict(h["masih_terbuka"]),
        {"1": ["PKP mulai 1 Januari 2027"], "2": ["(d) Pajang terpisah"], "10": ["Cara masuk"],
         "11": ["Utang ke supplier"], "12": ["Pembukuan"],
         "26": ["(a) PPN penjualan di antara tanggal", "(b) PPN masukan dikreditkan"]})
    cek("status 26 (pintasan B; bagian (a) dan (b) tidak tercakup anggapan)", b["q26"]["status"],
        "setuju dengan anggapan sementara (lewat pintasan kelompok B); belum dijawab: "
        "(a) PPN penjualan di antara tanggal, (b) PPN masukan dikreditkan")
    cek("tidak ada peringatan", h["peringatan"], [])
    cek("13 isian", dict(b["q13"]["isian"]), {"q13a_rincian": "Konverter menolak baris PPN 495."})
    cek("pemberitahuan nota uji", b["uji01jan"]["dicentang"], ["uji01jan_boleh"])
    cek("15: teks di kotak abu-abu di luar control tetap terbaca", b["q15"]["isian"].get("q15b_dokumen"), "Nota retur")
    cek("25 (b)", b["q25"]["dicentang"], ["q25b_memenuhi"])
    cek("kelompok berisi jawaban", h["kelompok_berisi"], ["A", "B", "C", "E"])
    cek("tidak ada blok teks biasa", h["teks_biasa"], [])

    print("3. Membuka salinan terisi di LibreOffice (ubah ke PDF)")
    r = soffice(["--convert-to", "pdf", "--outdir", OUT, terisi], OUT)
    pdf = os.path.join(OUT, "formulir-konsultan-pajak-AB.pdf")
    cek("LibreOffice berhasil membuat PDF dari salinan terisi", os.path.exists(pdf) and os.path.getsize(pdf) > 10000, True)
    # simpan ulang lewat LibreOffice sebagai .docx lalu baca lagi (seperti konsultan yang memakai LibreOffice)
    lo_dir = os.path.join(OUT, "lo")
    os.makedirs(lo_dir, exist_ok=True)
    soffice(["--convert-to", "docx:MS Word 2007 XML", "--outdir", lo_dir, terisi], OUT)
    lo_docx = os.path.join(lo_dir, "formulir-konsultan-pajak-AB.docx")
    if os.path.exists(lo_docx):
        h_lo, teks_lo = baca(lo_docx)
        open(os.path.join(OUT, "ringkasan-AB-disimpan-libreoffice.md"), "w", encoding="utf-8").write(teks_lo)
        cek("disimpan ulang LibreOffice: pembaca tetap jalan", "blok" in h_lo, True)
        sama = all(h_lo["blok"][k]["dicentang"] == h["blok"][k]["dicentang"] and
                   dict(h_lo["blok"][k]["isian"]) == dict(h["blok"][k]["isian"]) for k in h["blok"])
        print("   info: setelah disimpan ulang LibreOffice, mode = %s; centang & isian sama = %s"
              % (h_lo["mode"], sama))

    print("4. Content control dibuang (seperti Google Docs / WPS)")
    doc2 = etree.fromstring(open_bytes(terisi))
    n = buang_control(doc2)
    polos = os.path.join(OUT, "formulir-konsultan-pajak-AB-teks-biasa.docx")
    simpan(buka(terisi), doc2, polos)
    h2, teks2 = baca(polos)
    open(os.path.join(OUT, "ringkasan-AB-teks-biasa.md"), "w", encoding="utf-8").write(teks2)
    cek("teks biasa: %d control dibuang, pembaca tetap jalan" % n, h2["mode"], "teks biasa (semua kotak isian hilang)")
    cek("teks biasa: semua blok dibaca sebagai teks", len(h2["teks_biasa"]), len(h2["blok"]))
    cek("teks biasa: teks mentah nomor 2 memuat centang Ya",
        "☒ Ya" in b2(h2, "q02")["teks_mentah"], True)
    cek("teks biasa: tebakan centang nomor 2", b2(h2, "q02")["tebakan_centang"],
        ["q02a_ya", "q02b_tidak_boleh", "q02c_boleh_syarat"])
    cek("teks biasa: tebakan X nomor 7", b2(h2, "q07")["tebakan_centang"], ["q07_ya"])
    cek("teks biasa: jawaban nomor 15 ada di baris berubah", any("Nota retur" in x for x in b2(h2, "q15")["baris_berubah"]), True)
    cek("teks biasa: identitas dibaca dari tabel", (h2["identitas"]["nama"], h2["identitas"]["tanggal"], h2["identitas"]["kelompok_dikirim"]),
        ("Kantor Konsultan Pajak Contoh", "10 Desember 2026", []))
    cek("teks biasa: pintasan kelompok B terbaca", (h2["kelompok"]["B"]["dipakai"], h2["kelompok"]["B"]["kecuali"]), (True, [11, 13]))
    cek("teks biasa: isian nomor 2 dibaca dari tabel", dict(b2(h2, "q02")["tebakan_isian"]), {
        "q02a_tanggal": "1 Januari 2027",
        "q02c_catatan": "Laci, rekening dan nomor nota harus benar-benar terpisah.",
        "q02_catatan": "Toko kedua ikut menjadi PKP.\nDasar hukum menyusul."})
    cek("teks biasa: isian nomor 15 dibaca dari tabel", dict(b2(h2, "q15")["tebakan_isian"]), {"q15b_dokumen": "Nota retur"})
    cek("teks biasa: nomor 6 tanpa perubahan", b2(h2, "q06")["status"],
        "dibaca sebagai teks biasa (kotak isian hilang); tidak ada perubahan dibanding formulir kosong")

    doc3 = etree.fromstring(open_bytes(terisi))
    n3 = buang_control(doc3, awalan="q13")
    sebagian = os.path.join(OUT, "formulir-konsultan-pajak-AB-sebagian.docx")
    simpan(buka(terisi), doc3, sebagian)
    h3, teks3 = baca(sebagian)
    open(os.path.join(OUT, "ringkasan-AB-sebagian.md"), "w", encoding="utf-8").write(teks3)
    cek("sebagian: hanya nomor 13 dibaca sebagai teks (%d control dibuang)" % n3, h3["teks_biasa"], ["13"])
    cek("sebagian: teks mentah 13 memuat jawaban", "Konverter menolak baris PPN 495." in b2(h3, "q13")["teks_mentah"], True)
    cek("sebagian: nomor lain tetap terbaca", b2(h3, "q02")["dicentang"], ["q02a_ya", "q02b_tidak_boleh", "q02c_boleh_syarat"])

    print("5. Kasus dari pemeriksa (dibuat ulang pada formulir kosong yang baru)")
    kasus_pemeriksa(cek, terisi)

    print("6. PDF versi cetak")
    pdf_cetak = os.path.join(DOCS, "formulir-konsultan-pajak.pdf")
    if os.path.exists(pdf_cetak):
        t = subprocess.run(["pdftotext", pdf_cetak, "-"], capture_output=True, text=True).stdout
        cek("PDF cetak: tidak ada tulisan 'Ketik di sini'", t.count("Ketik di sini"), 0)
        cek("PDF cetak: petunjuk untuk tulisan tangan", "Beri tanda X" in t and "Klik kotak" not in t, True)
        t1 = " ".join(t.split())
        cek("PDF cetak: nomor tiap kelompok (pertanyaan baru 26-29)",
            [("kelompok ini (nomor %s), kecuali nomor" % x) in t1 for x in (
                "1–9", "10–13 dan 26", "14–17, 27 dan 28", "18–21", "22–25 dan 29")], [True] * 5)
        cek("PDF cetak: tanpa tanggal per kelompok, minta seluruh formulir dijawab",
            ("paling lambat" in t1.lower(), "Kelompok yang dijawab" in t1, "sesuai tanggalnya" in t1,
             "Mohon semua nomor (1–29) dijawab, lalu formulir dikirim kembali sekaligus." in t1), (False, False, False, True))
        cek("PDF cetak: nama aplikasi kasir lama tidak disebut", ("toqoo" in t1.lower(), "aplikasi kasir lama" in t1), (False, True))
        cek("PDF cetak: catatan perubahan di halaman pertama",
            "Perubahan sejak versi 6 Desember:" in subprocess.run(
                ["pdftotext", "-l", "1", pdf_cetak, "-"], capture_output=True, text=True).stdout, True)
        cek("PDF cetak: tidak ada lagi pertanyaan database di luar Indonesia", "Singapura" in t, False)

    print()
    print("Hasil: %d lulus, %d gagal" % (cek.lulus, len(cek.gagal)))
    print("Ringkasan Markdown: %s" % os.path.join(OUT, "ringkasan-AB.md"))
    sys.exit(1 if cek.gagal else 0)


# ------------------------------------------------------------------ kasus dari pemeriksa
KASUS = os.path.join(OUT, "kasus")


class Salinan:
    """Salinan formulir kosong yang diubah lewat XML, seperti yang dilakukan Word atau konsultan."""

    def __init__(self, path=KOSONG):
        self.files = buka(path)
        self.doc = etree.fromstring(self.files["word/document.xml"])

    def simpan(self, nama):
        os.makedirs(KASUS, exist_ok=True)
        path = os.path.join(KASUS, nama)
        simpan(self.files, self.doc, path)
        return path

    def label_run(self, tag):
        s = sdt(self.doc, tag)
        n = s.getnext()
        while n is not None and n.tag != W + "r":
            n = n.getnext()
        return n

    def format_label(self, tag, elemen, **attr):
        r = self.label_run(tag)
        rpr = r.find("w:rPr", NS)
        if rpr is None:
            rpr = etree.Element(W + "rPr")
            r.insert(0, rpr)
        e = etree.SubElement(rpr, W + elemen)
        for k, v in attr.items():
            e.set(W + k, v)

    def hapus_label(self, tag):
        r = self.label_run(tag)
        r.getparent().remove(r)

    def isi_kotak(self, tag, teks):
        """Teks di dalam kotak centang, status Word (w14:checked) tidak diubah."""
        sdt(self.doc, tag).find("w:sdtContent//w:t", NS).text = teks

    def komentar(self, awal_teks, penulis, isi):
        """Komentar Word pada paragraf yang diawali awal_teks (seperti Review > New Comment)."""
        cid = "0"
        for para in self.doc.iter(W + "p"):
            if "".join(para.itertext()).startswith(awal_teks):
                break
        else:
            raise AssertionError(awal_teks)
        runs = para.findall("w:r", NS)
        mulai = etree.Element(W + "commentRangeStart")
        mulai.set(W + "id", cid)
        runs[0].addprevious(mulai)
        akhir = etree.Element(W + "commentRangeEnd")
        akhir.set(W + "id", cid)
        runs[-1].addnext(akhir)
        ref = etree.Element(W + "r")
        etree.SubElement(ref, W + "commentReference").set(W + "id", cid)
        akhir.addnext(ref)
        self.files["word/comments.xml"] = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:comments xmlns:w="%s"><w:comment w:id="%s" w:author="%s" w:date="2026-12-10T10:00:00Z" w:initials="K">'
            '<w:p><w:r><w:t xml:space="preserve">%s</w:t></w:r></w:p></w:comment></w:comments>' % (WNS, cid, penulis, isi)
        ).encode("utf-8")
        rels = self.files["word/_rels/document.xml.rels"].decode("utf-8")
        rels = rels.replace("</Relationships>",
                            '<Relationship Id="rIdKomentar" Type="http://schemas.openxmlformats.org/officeDocument/2006/'
                            'relationships/comments" Target="comments.xml"/></Relationships>')
        self.files["word/_rels/document.xml.rels"] = rels.encode("utf-8")
        ct = self.files["[Content_Types].xml"].decode("utf-8")
        if "comments.xml" not in ct:
            ct = ct.replace("</Types>", '<Override PartName="/word/comments.xml" ContentType="application/'
                            'vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>')
        self.files["[Content_Types].xml"] = ct.encode("utf-8")


def kasus_pemeriksa(cek, terisi):
    # S1: jalur tercepat A dan B: hanya pintasan kelompok
    d = Salinan()
    for t in ("grpA_setuju_semua", "grpB_setuju_semua"):
        centang(d.doc, t)
    h, _ = baca(d.simpan("S1-cepat-AB.docx"))
    cek("S1: 1-13 dan 26 setuju lewat pintasan", h["lewat_pintasan"], [str(n) for n in range(1, 14)] + ["26"])
    cek("S1: tidak ada peringatan", h["peringatan"], [])
    cek("S1: nota uji tanpa tanggapan = tidak ada keberatan", (h["blok"]["uji01jan"]["status"].startswith(
        "belum ditanggapi; tanpa tanggapan berarti tidak ada keberatan"), h["tanpa_tanggapan"]),
        (True, ["Pemberitahuan"]))
    cek("S1: bagian tidak tercakup anggapan dilaporkan", list(h["masih_terbuka"]), ["1", "2", "10", "11", "12", "26"])
    cek("S1: nomor 2 (b) dan (d) masih terbuka", h["masih_terbuka"]["2"],
        ["(b) Kasir lama selama Januari", "(d) Pajang terpisah"])
    # S2: isi kotak "kecuali nomor"
    for i, (isi, harap_kec, harap_ragu) in enumerate([
            ("2 s/d 4", [2, 3, 4], False), ("nomor dua dan empat", [2, 4], False),
            ("2 sampai dengan 4", [2, 3, 4], False), ("4 (lihat catatan, berlaku 1 Januari 2027)", [1, 4], True),
            ("4 dan 6 (per PER-11/PJ/2025)", [4, 6], True), ("tidak ada", [], False)]):
        d = Salinan()
        centang(d.doc, "grpA_setuju_semua")
        ketik(d.doc, "grpA_kecuali", isi)
        h, teks = baca(d.simpan("S2-kecuali-%d.docx" % i))
        g = h["kelompok"]["A"]
        cek("S2: kecuali \"%s\"" % isi, (g["kecuali"], g["ragu"]), (harap_kec, harap_ragu))
        if harap_ragu:
            cek("S2: \"%s\": tidak ada nomor A yang dianggap setuju" % isi,
                [n for n in h["lewat_pintasan"] if n in [str(x) for x in range(1, 10)]], [])
            cek("S2: \"%s\": nomor 1 ditandai untuk diperiksa" % isi, h["blok"]["q01"]["status"].startswith("PERIKSA"), True)
            cek("S2: \"%s\": muncul di peringatan" % isi, any("kecuali nomor' kelompok A" in x for x in h["peringatan"]), True)
        elif i == 0:
            cek("S2: nomor 3 (di tengah rentang) belum disentuh, bukan setuju", h["blok"]["q03"]["status"], "belum disentuh")
    # S3: centang yang bertentangan dengan anggapan sementara
    d = Salinan()
    centang(d.doc, "q02_setuju")
    centang(d.doc, "q02a_ya")
    centang(d.doc, "q07_setuju")
    centang(d.doc, "q07_tidak")
    centang(d.doc, "grpA_setuju_semua")
    centang(d.doc, "q04_cara_a")
    centang(d.doc, "q04_nota_tidak_boleh")
    centang(d.doc, "q27_setuju")
    centang(d.doc, "q27b_dibagi")
    h, _ = baca(d.simpan("S3-kontradiksi.docx"))
    cek("S3: Setuju + pilihan lain di nomor 2, 7, 27; pintasan + pilihan lain di nomor 4", list(h["konflik"]),
        ["2", "4", "7", "27"])
    cek("S3: isi konflik 27", h["konflik"]["27"], [
        "'Setuju dengan anggapan sementara' dicentang, tetapi pada \"(b) Tagihan ongkos angkut\" dipilih "
        "\"Boleh dibagi ke dua pembukuan\"; anggapan sementara: \"Harus diterbitkan ulang per pihak\""])
    cek("S3: status 7", h["blok"]["q07"]["status"], "KONFLIK")
    cek("S3: isi konflik 7", h["konflik"]["7"], [
        "'Setuju dengan anggapan sementara' dicentang, tetapi pada \"Ongkos kirim\" dipilih \"Tidak\"; "
        "anggapan sementara: \"Ya\""])
    # S3b: rentang di kotak "kecuali nomor" untuk kelompok yang nomornya melompat
    d = Salinan()
    centang(d.doc, "grpE_setuju_semua")
    ketik(d.doc, "grpE_kecuali", "25-29")
    centang(d.doc, "grpC_setuju_semua")
    ketik(d.doc, "grpC_kecuali", "26 s/d 28")
    h, teks = baca(d.simpan("S3b-rentang-melompat.docx"))
    cek("S3b: E \"25-29\" dibaca 25 dan 29, pintasan tetap dipakai",
        (h["kelompok"]["E"]["kecuali"], h["kelompok"]["E"]["ragu"]), ([25, 29], False))
    cek("S3b: cara baca rentang E ada di ringkasan", "rentang 25-29 dibaca sebagai 25, 29" in teks, True)
    cek("S3b: E setuju lewat pintasan", [n for n in h["lewat_pintasan"] if n in ("22", "23", "24", "25", "29")],
        ["22", "23", "24"])
    cek("S3b: C \"26 s/d 28\" (26 di kelompok B) tetap tidak dipakai", h["kelompok"]["C"]["ragu"], True)
    # S4: coret yang tidak perlu / sorot
    d = Salinan()
    d.hapus_label("q02a_tidak")
    d.format_label("q02b_tidak_boleh", "strike")
    d.format_label("q02d_ya", "highlight", val="yellow")
    h, _ = baca(d.simpan("S4-tanda-lain.docx"))
    r = h["blok"]["q02"]
    cek("S4: pilihan yang dihapus, dicoret, disorot terbaca", dict(r["pilihan_ditandai"]), {
        "q02a_tidak": "teks pilihan dihapus", "q02b_tidak_boleh": "dicoret", "q02d_ya": "disorot"})
    cek("S4: tebakan pilihan dari tanda", r["tebakan_tanda"], ["q02a_ya", "q02b_boleh", "q02d_ya"])
    cek("S4: nomor 2 tidak lagi 'belum disentuh'", r["status"].startswith("dijawab"), True)
    # S9: tanda dari papan ketik ponsel
    d = Salinan()
    ketik_di_awal_run_sesudah(d.doc, "q02a_ya", "\u2705")
    ketik_di_awal_run_sesudah(d.doc, "q02b_boleh", "\u2714\ufe0f")
    h, _ = baca(d.simpan("S9-tanda-hp.docx"))
    cek("S9: ✅ dan ✔️ di samping kotak dihitung centang", sorted(h["blok"]["q02"]["ditandai_tangan"]),
        ["q02a_ya", "q02b_boleh"])
    # S10: control dibuang, tab menjadi spasi, ✅ menggantikan ☐
    d = Salinan()
    p07 = sdt(d.doc, "q07_ya").getparent()
    p09 = sdt(d.doc, "q09_faktur_tidak").getparent()
    buang_control(d.doc)
    t = [x for x in p07.iter(W + "t")]
    t[0].text = "\u2612"
    tab = p07.find(".//w:tab", NS)
    r_tab = tab.getparent()
    r_tab.remove(tab)
    etree.SubElement(r_tab, W + "t").text = "    "
    r_tab[-1].set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
    t9 = [x for x in p09.iter(W + "t") if x.text == "\u2610"]
    t9[-1].text = "\u2705"
    h, _ = baca(d.simpan("S10-seperti-gdocs.docx"))
    cek("S10: tab menjadi spasi, tebakan nomor 7", h["blok"]["q07"]["tebakan_centang"], ["q07_ya"])
    cek("S10: ✅ menggantikan kotak, tebakan nomor 9", h["blok"]["q09"]["tebakan_centang"], ["q09_faktur_tidak"])
    # S11: jawaban sebagai komentar Word
    d = Salinan()
    centang(d.doc, "grpA_setuju_semua")
    ketik(d.doc, "grpA_kecuali", "4")
    d.komentar("4. Aturan pembulatan", "Konsultan", "Pakai Cara A. PPN = 11/111 x harga; jangan tampilkan pembulatan di faktur.")
    h, teks = baca(d.simpan("S11-komentar.docx"))
    cek("S11: komentar terbaca di nomor 4", [k["teks"] for k in h["blok"]["q04"]["komentar"]],
        ["Pakai Cara A. PPN = 11/111 x harga; jangan tampilkan pembulatan di faktur."])
    cek("S11: status 4", h["blok"]["q04"]["status"], "dijawab, hanya dengan komentar Word")
    cek("S11: komentar ada di ringkasan Markdown", "Pakai Cara A." in teks, True)
    # S12: X atau ☒ di dalam kotak, tanpa diklik
    d = Salinan()
    d.isi_kotak("q07_ya", "X")
    d.isi_kotak("q03_faktur", "\u2612")
    d.isi_kotak("q09_faktur_tidak", "\u2610X")
    h, _ = baca(d.simpan("S12-x-di-dalam-kotak.docx"))
    cek("S12: tanda di dalam kotak dihitung", [sorted(h["blok"][a]["ditandai_tangan"]) for a in ("q03", "q07", "q09")],
        [["q03_faktur"], ["q07_ya"], ["q09_faktur_tidak"]])
    cek("S12: kotak itu ditandai untuk diperiksa", h["periksa_kotak"], ["3", "7", "9"])
    # S13: w14:checkbox hilang (Word 2007 membuang bagian w14 saat menyimpan)
    d = Salinan()
    centang(d.doc, "grpC_setuju_semua")
    centang(d.doc, "q02a_ya")
    ketik(d.doc, "q02a_tanggal", "1 Januari 2027")
    n = 0
    for cb in list(d.doc.iter(W14 + "checkbox")):
        cb.getparent().remove(cb)
        n += 1
    h, _ = baca(d.simpan("S13-tanpa-w14.docx"))
    cek("S13: %d kotak tanpa w14 tetap dibaca sebagai kotak centang" % n, h["kotak_tanpa_w14"], n)
    cek("S13: pintasan kelompok C terbaca dari simbol ☒", h["kelompok"]["C"]["dipakai"], True)
    cek("S13: nomor 1 belum disentuh (☐ bukan jawaban)", h["blok"]["q01"]["status"], "belum disentuh")
    cek("S13: nomor 2 (a) Ya terbaca", (h["blok"]["q02"]["dicentang"], dict(h["blok"]["q02"]["isian"])),
        (["q02a_ya"], {"q02a_tanggal": "1 Januari 2027"}))
    # S14: formulir versi lain (mis. 6 Desember, sebelum nomor 26-29) tanpa riwayat git: dibaca dengan data
    # versi ini, dengan peringatan bahwa status di bawahnya tidak bisa dipercaya
    d = Salinan()
    for t in d.doc.iter(W + "t"):
        if t.text and "diperbarui 7 Desember 2026" in t.text:
            t.text = t.text.replace("diperbarui 7 Desember 2026", "diperbarui 6 Desember 2026")
    h, _ = baca(d.simpan("S14-versi-lain.docx"), ambil_versi_lama=None)
    cek("S14: versi formulir terbaca", h["versi_formulir"], "6 Desember 2026")
    cek("S14: peringatan versi berbeda", [x.split(".")[0] for x in h["peringatan"]],
        ["Formulir ini versi 6 Desember 2026, tetapi pembaca memakai data versi 7 Desember 2026"])
    cek("S14: peringatan menyebut status tidak bisa dipercaya", "tidak bisa dipercaya" in h["peringatan"][0], True)
    # S14b: formulir 6 Desember yang asli (dari riwayat git): dibaca dengan data dan formulir kosong versi itu
    # (juga dari git), jadi status tiap nomor benar; hanya peringatan versi, tidak ada peringatan lain
    lama6 = dari_git("07c00a9:docs/formulir-konsultan-pajak.docx", "kosong-6des.docx")
    if lama6:
        d = Salinan(lama6)
        for t in ("id_kirim_A", "id_kirim_B", "grpA_setuju_semua", "grpB_setuju_semua", "q02a_ya"):
            centang(d.doc, t)
        f6 = d.simpan("S14b-6des-asli.docx")
        h, teks = baca(f6)
        cek("S14b: 6 Desember asli: versi dan peringatan versi saja",
            (h["versi_formulir"], [x.split(".")[0] for x in h["peringatan"]]),
            ("6 Desember 2026", ["Formulir ini versi 6 Desember 2026, tetapi pembaca memakai data versi 7 Desember 2026"]))
        cek("S14b: peringatan menyebut nomor yang belum ada di formulir 6 Desember",
            "Nomor 26, 27, 28, 29 belum ada di formulir ini" in h["peringatan"][0], True)
        cek("S14b: 6 Desember asli: kelompok A dan nomor 2 (a) terbaca",
            (h["identitas"]["kelompok_dikirim"], h["blok"]["q02"]["dicentang"]), (["A", "B"], ["q02a_ya"]))
        cek("S14b: tidak ada tulisan di luar kotak", (h["luar_kotak"], h["luar_kotak_lain"], h["tag_tak_dikenal"]),
            ([], [], []))
        cek("S14b: pintasan A dan B tanpa nomor 26 (belum ada di formulir 6 Desember)", h["lewat_pintasan"],
            ["1", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13"])
        cek("S14b: nomor 14-25 belum disentuh", [x for x in h["belum_disentuh"] if x.isdigit()],
            [str(n) for n in range(14, 26)])
        cek("S14b: ringkasan memakai judul kelompok versi 6 Desember", "## A. Paling lambat" in teks, True)
        # tanpa riwayat git: peringatan bahwa status tidak bisa dipercaya
        h2, _ = baca(f6, ambil_versi_lama=None)
        cek("S14b: tanpa riwayat git: peringatan versi dan status tidak bisa dipercaya",
            ([x.split(".")[0] for x in h2["peringatan"]], "tidak bisa dipercaya" in h2["peringatan"][0]),
            (["Formulir ini versi 6 Desember 2026, tetapi pembaca memakai data versi 7 Desember 2026"], True))
    else:
        print("  info: formulir 6 Desember tidak ada di riwayat git; S14b dilewati")
    # S15: formulir 7 Desember awal (tanggal per kelompok, nama aplikasi kasir lama), tag sama dengan versi ini
    lama7 = dari_git(baca_jawaban.KOSONG_7DES_AWAL, "kosong-7des-awal.docx")
    if lama7:
        d = Salinan(lama7)
        for t in ("id_kirim_A", "id_kirim_B", "grpB_setuju_semua", "q02a_ya", "q13b_konsep_dihapus"):
            centang(d.doc, t)
        ketik(d.doc, "grpB_kecuali", "13")
        ketik(d.doc, "q02_catatan", "Dasar hukum menyusul.")
        f7 = d.simpan("S15-7des-awal.docx")
        h, teks = baca(f7)
        cek("S15: 7 Desember awal: dibandingkan dengan formulir kosong versi itu, tanpa peringatan",
            (bool(h.get("pembanding_kosong_versi")), h["peringatan"]), (True, []))
        cek("S15: kelompok yang dicentang dikirim terbaca", h["identitas"]["kelompok_dikirim"], ["A", "B"])
        cek("S15: tidak ada tulisan di luar kotak", (h["luar_kotak"], h["luar_kotak_lain"], h["tag_tak_dikenal"]), ([], [], []))
        cek("S15: jawaban terbaca", (h["blok"]["q02"]["dicentang"], dict(h["blok"]["q02"]["isian"]),
                                     h["blok"]["q13"]["dicentang"], h["kelompok"]["B"]["kecuali"]),
            (["q02a_ya"], {"q02_catatan": "Dasar hukum menyusul."}, ["q13b_konsep_dihapus"], [13]))
        cek("S15: setuju lewat pintasan B", h["lewat_pintasan"], ["10", "11", "12", "26"])
        cek("S15: ringkasan menyebut kelompok yang dicentang", "Kelompok yang dicentang sebagai dijawab (formulir lama): A, B" in teks, True)
        # tanpa riwayat git: jawaban tetap terbaca, dengan peringatan
        h2, _ = baca(f7, ambil_kosong_lama=None)
        cek("S15: tanpa formulir kosong lama: peringatan 7 Desember awal",
            [x.split(".")[0] for x in h2["peringatan"]],
            ["Formulir ini versi 7 Desember 2026 yang lebih awal (masih dengan tanggal per kelompok)"])
        cek("S15: tanpa formulir kosong lama: peringatan menyebut status bisa keliru",
            "status beberapa nomor" in h2["peringatan"][0], True)
        cek("S15: tanpa formulir kosong lama: centang dan isian sama",
            all(h2["blok"][k]["dicentang"] == h["blok"][k]["dicentang"] and
                dict(h2["blok"][k]["isian"]) == dict(h["blok"][k]["isian"]) for k in h["blok"]), True)
        # teks biasa (control dibuang): judul "A. Paling lambat ..." tetap dikenali sebagai kelompok
        d2 = etree.fromstring(open_bytes(f7))
        buang_control(d2)
        polos7 = os.path.join(KASUS, "S15-7des-awal-teks-biasa.docx")
        simpan(buka(f7), d2, polos7)
        h3, _ = baca(polos7)
        cek("S15: teks biasa: pintasan B dan kelompok dikirim terbaca",
            ((h3["kelompok"]["B"]["dipakai"], h3["kelompok"]["B"]["kecuali"]), h3["identitas"]["kelompok_dikirim"]),
            ((True, [13]), ["A", "B"]))
    else:
        print("  info: formulir 7 Desember awal tidak ada di riwayat git; S15 dilewati")
    # .odt dan .doc: diubah dulu ke .docx dengan LibreOffice
    h0, _ = baca(terisi)
    for ext, filt in (("odt", "odt"), ("doc", "doc:MS Word 97")):
        outdir = os.path.join(KASUS, ext)
        os.makedirs(outdir, exist_ok=True)
        soffice(["--convert-to", filt, "--outdir", outdir, terisi], outdir)
        f = os.path.join(outdir, "formulir-konsultan-pajak-AB." + ext)
        r = subprocess.run([sys.executable, os.path.join(DIR, "baca_jawaban.py"), f, "--json"],
                           capture_output=True, text=True, timeout=300)
        ok = r.returncode == 0 and r.stdout.lstrip().startswith("{")
        cek(".%s: pembaca mengubah ke .docx lalu membaca" % ext, ok, True)
        if ok:
            hx = json.loads(r.stdout)
            if ext == "odt":
                sama = all(hx["blok"][k]["dicentang"] == h0["blok"][k]["dicentang"] and
                           hx["blok"][k]["isian"] == dict(h0["blok"][k]["isian"]) for k in h0["blok"])
                cek(".odt: centang dan isian sama dengan .docx", sama, True)
            else:
                cek(".doc: tebakan centang nomor 2 dari teks", hx["blok"]["q02"].get("tebakan_centang"),
                    ["q02a_ya", "q02b_tidak_boleh", "q02c_boleh_syarat"])


def open_bytes(path):
    with zipfile.ZipFile(path) as z:
        return z.read("word/document.xml")


def b2(h, area):
    return h["blok"][area]


if __name__ == "__main__":
    main()
