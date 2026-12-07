#!/usr/bin/env python3
"""Perbarui teks pertanyaan di questions.json dari halaman Markdown sumber.

Pemakaian:
    python3 impor_md.py docs/pertanyaan-konsultan-pajak.md questions.json

Teks halaman (judul, pembuka, latar belakang, judul kelompok, pertanyaan,
anggapan sementara, pemberitahuan) diambil dari Markdown. Rancangan isian
jawaban ("jawaban") yang sudah ada di questions.json dipertahankan, dicocokkan
menurut nomor pertanyaan (atau kalimat pembuka untuk pemberitahuan).
Pertanyaan baru tanpa rancangan jawaban diberi rancangan dasar (Setuju,
Perlu dibahas, kotak catatan) dan dilaporkan sebagai peringatan.

Setelah menjalankan skrip ini, jalankan:
    node buat_formulir.js --markdown | diff - ../../docs/pertanyaan-konsultan-pajak.md
untuk memastikan data sama persis dengan halaman.
"""
import json
import re
import sys

JUDUL_PERTANYAAN = re.compile(r"^\*\*(\d+)\. (.*)\*\*$")
CATATAN_TEBAL = re.compile(r"^\*\*([^*]+)\*\*")
ID_CATATAN = {
    "Pemberitahuan.": "uji01jan",
    "Permintaan untuk minggu pertama Januari 2027.": "minggu1",
    "Permintaan untuk minggu pertama setelah CV menjadi PKP.": "minggu1",
}


def paragraf(baris):
    """Kelompokkan baris menjadi paragraf (dipisah baris kosong)."""
    hasil, kini = [], []
    for b in baris:
        if b.strip() == "":
            if kini:
                hasil.append("\n".join(kini))
                kini = []
        else:
            kini.append(b)
    if kini:
        hasil.append("\n".join(kini))
    return hasil


def urai(teks):
    baris = teks.split("\n")
    if baris and baris[-1] == "":
        baris = baris[:-1]
    assert baris[0].startswith("# "), "baris pertama harus judul '# ...'"
    data = {"judul": baris[0][2:], "pembuka": [], "latar_belakang": None, "kelompok": []}
    # potong per bagian "## "
    bagian, kini = [], None
    for b in baris[1:]:
        if b.startswith("## "):
            kini = {"judul": b[3:], "baris": []}
            bagian.append(kini)
        elif kini is None:
            data["pembuka"].append(b)
        else:
            kini["baris"].append(b)
    data["pembuka"] = paragraf(data["pembuka"])
    for bg in bagian:
        # judul kelompok: "A. <topik>" (versi lama: "A. Paling lambat <tanggal>")
        m = re.match(r"^([A-Z])\. (.*)$", bg["judul"])
        if not m:
            butir = [b[2:] for b in bg["baris"] if b.startswith("- ")]
            lain = [b for b in bg["baris"] if b.strip() and not b.startswith("- ")]
            assert not lain, "bagian non-kelompok hanya boleh berisi butir: %r" % lain
            data["latar_belakang"] = {"judul": bg["judul"], "butir": butir}
            continue
        kel = {"huruf": m.group(1), "judul": bg["judul"], "tujuan": None, "blok": []}
        mt = re.match(r"^Paling lambat (.*)$", m.group(2))
        if mt:   # halaman versi lama dengan tanggal per kelompok
            kel = {"huruf": m.group(1), "judul": bg["judul"], "tenggat": mt.group(1), "tujuan": None, "blok": []}
        bs = bg["baris"]
        i = 0
        while i < len(bs):
            b = bs[i]
            if b.strip() == "":
                i += 1
                continue
            mq = JUDUL_PERTANYAAN.match(b)
            if mq:
                j = i + 1
                while not bs[j].startswith("Anggapan sementara: "):
                    j += 1
                kel["blok"].append({
                    "jenis": "pertanyaan", "nomor": int(mq.group(1)), "judul": mq.group(2),
                    "isi": bs[i + 1:j], "anggapan": bs[j][len("Anggapan sementara: "):],
                })
                i = j + 1
                continue
            # paragraf biasa: tujuan kelompok (sebelum blok pertama) atau pemberitahuan
            j = i
            while j < len(bs) and bs[j].strip() != "":
                j += 1
            para = "\n".join(bs[i:j])
            mc = CATATAN_TEBAL.match(para)
            if mc:
                pembuka = mc.group(1)
                kel["blok"].append({"jenis": "catatan",
                                    "id": ID_CATATAN.get(pembuka, re.sub(r"\W+", "_", pembuka.lower()).strip("_")),
                                    "pembuka": pembuka, "teks": para})
            else:
                assert not kel["blok"] and kel["tujuan"] is None, "paragraf tak dikenal: %r" % para
                kel["tujuan"] = para
            i = j
        data["kelompok"].append(kel)
    return data


def jawaban_dasar(prefix, setuju=True):
    return {"prefix": prefix, "setuju": setuju, "bahas": True,
            "catatan_label": "Jawaban / dasar hukum / catatan", "butir": []}


def gabung(baru, lama):
    peringatan = []
    jw_q, jw_c = {}, {}
    if lama:
        for k in lama.get("kelompok", []):
            for bl in k["blok"]:
                if bl["jenis"] == "pertanyaan":
                    jw_q[bl["nomor"]] = bl.get("jawaban")
                else:
                    jw_c[bl.get("pembuka")] = (bl.get("id"), bl.get("jawaban"))
        depan = {k: lama[k] for k in ("sumber", "formulir") if k in lama}
        baru = {**depan, **baru}
    dipakai = set()
    for k in baru["kelompok"]:
        for bl in k["blok"]:
            if bl["jenis"] == "pertanyaan":
                n = bl["nomor"]
                if jw_q.get(n):
                    bl["jawaban"] = jw_q[n]
                    dipakai.add(("q", n))
                else:
                    bl["jawaban"] = jawaban_dasar("q%02d" % n)
                    peringatan.append("Pertanyaan %d baru: diberi isian dasar saja, mohon lengkapi 'jawaban'." % n)
            else:
                if bl["pembuka"] in jw_c:
                    bl["id"], bl["jawaban"] = jw_c[bl["pembuka"]]
                    dipakai.add(("c", bl["pembuka"]))
                else:
                    bl["jawaban"] = jawaban_dasar(bl["id"], setuju=False)
                    peringatan.append("Catatan '%s' baru: diberi isian dasar saja." % bl["pembuka"])
    for n in jw_q:
        if ("q", n) not in dipakai:
            peringatan.append("Pertanyaan %d hilang dari halaman; rancangan jawabannya dibuang." % n)
    for p in jw_c:
        if ("c", p) not in dipakai:
            peringatan.append("Catatan '%s' hilang dari halaman." % p)
    return baru, peringatan


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        sys.exit(2)
    md, js = sys.argv[1], sys.argv[2]
    with open(md, encoding="utf-8") as f:
        baru = urai(f.read())
    try:
        with open(js, encoding="utf-8") as f:
            lama = json.load(f)
    except FileNotFoundError:
        lama = None
    baru, peringatan = gabung(baru, lama)
    with open(js, "w", encoding="utf-8") as f:
        json.dump(baru, f, ensure_ascii=False, indent=2)
        f.write("\n")
    for p in peringatan:
        print("PERINGATAN:", p)
    print("Ditulis:", js)


if __name__ == "__main__":
    main()
