#!/usr/bin/env bash
# Buat ulang formulir (.docx untuk diisi di komputer), PDF versi cetak, dan gambar tiap halaman.
# Pemakaian: bash buat_semua.sh [path/ke/pertanyaan-konsultan-pajak.md]
#
# Hasil:
#   docs/formulir-konsultan-pajak.docx   formulir untuk diisi di Word / WPS (kotak centang dan kotak isian)
#   docs/formulir-konsultan-pajak.pdf    versi cetak: kotak abu-abu kosong, petunjuk untuk tulisan tangan
#   pages/halaman-NN.png            tampilan .docx (dibuat LibreOffice), untuk diperiksa
#   pages/cetak-NN.png              tampilan PDF versi cetak
set -euo pipefail
cd "$(dirname "$0")"
DOCS="../../docs"
MD="${1:-}"
if [ -n "$MD" ]; then
  # pastikan data sama persis dengan halaman sumber
  node buat_formulir.js --markdown | diff - "$MD" && echo "Data sama persis dengan $MD"
fi
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
node buat_formulir.js
node buat_formulir.js --cetak --out "$TMP/formulir-konsultan-pajak.docx" >/dev/null
# buang entri folder di dalam ZIP (Word di layanan cloud kadang menolaknya)
zip -q -d "$DOCS/formulir-konsultan-pajak.docx" '*/' >/dev/null 2>&1 || true
# PDF versi cetak
soffice --headless --convert-to pdf --outdir "$DOCS" "$TMP/formulir-konsultan-pajak.docx" >/dev/null
# tampilan .docx (hanya untuk diperiksa; tidak dikirim)
mkdir -p "$TMP/layar"
soffice --headless --convert-to pdf --outdir "$TMP/layar" "$DOCS/formulir-konsultan-pajak.docx" >/dev/null
mkdir -p pages && rm -f pages/halaman-*.png pages/cetak-*.png
pdftoppm -png -r 80 "$TMP/layar/formulir-konsultan-pajak.pdf" pages/halaman
pdftoppm -png -r 80 "$DOCS/formulir-konsultan-pajak.pdf" pages/cetak
echo "Formulir .docx: $(pdfinfo "$TMP/layar/formulir-konsultan-pajak.pdf" | awk '/^Pages/ {print $2}') halaman (pages/halaman-*.png)"
echo "PDF versi cetak: $(pdfinfo "$DOCS/formulir-konsultan-pajak.pdf" | awk '/^Pages/ {print $2}') halaman (pages/cetak-*.png)"
