#!/usr/bin/env node
/*
 * Pembuat "Formulir jawaban konsultan pajak" (.docx) dari questions.json.
 *
 * Pemakaian:
 *   node buat_formulir.js                       -> tulis formulir-konsultan-pajak.docx di folder ini
 *   node buat_formulir.js --out lain.docx       -> tulis ke file lain
 *   node buat_formulir.js --data data.json      -> pakai file data lain
 *   node buat_formulir.js --markdown            -> cetak data sebagai Markdown halaman sumber
 *                                                  (untuk di-diff dengan docs/pertanyaan-konsultan-pajak.md)
 *   node buat_formulir.js --cetak --out x.docx  -> versi cetak (untuk PDF): kotak abu-abu kosong tanpa
 *                                                  "Ketik di sini", petunjuk untuk tulisan tangan
 *
 * Teks pertanyaan, isi, anggapan sementara dan latar belakang diambil apa adanya dari
 * questions.json (cerminan halaman sumber). Kotak centang dibuat sebagai content control
 * Word (w14:checkbox) dan kotak isian sebagai content control teks biasa dengan placeholder
 * "Ketik di sini". Setiap control punya tag unik (misalnya q02c_boleh) yang dibaca oleh
 * baca_jawaban.py.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const d = require('docx');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType,
  BorderStyle, AlignmentType, HeadingLevel, TabStopType, HeightRule, VerticalAlign, LevelFormat,
  Footer, PageNumber, Tab, TableLayoutType, ImportedXmlComponent,
} = d;

// ---------------------------------------------------------------- argumen
const argv = process.argv.slice(2);
function opt(name, def) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
}
const DATA_PATH = path.resolve(opt('--data', path.join(__dirname, 'questions.json')));
const DATA = JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
const FORM = DATA.formulir;
const OUT = path.resolve(opt('--out', path.join(__dirname, '..', '..', 'docs', FORM.nama_file + '.docx')));
const CETAK = argv.includes('--cetak');
// penanda baris yang tidak dijawab oleh anggapan sementara (dipakai juga di "Cara mengisi")
const TANDA_TERBUKA = 'Tidak tercakup dalam anggapan sementara; mohon tetap dijawab.';

// ---------------------------------------------------------------- Markdown balik
function keMarkdown(data) {
  const L = [];
  L.push('# ' + data.judul, '');
  for (const p of data.pembuka) L.push(p, '');
  L.push('## ' + data.latar_belakang.judul, '');
  for (const b of data.latar_belakang.butir) L.push('- ' + b);
  L.push('');
  for (const k of data.kelompok) {
    L.push('## ' + k.judul, '');
    if (k.tujuan) L.push(k.tujuan, '');
    for (const bl of k.blok) {
      if (bl.jenis === 'pertanyaan') {
        L.push(`**${bl.nomor}. ${bl.judul}**`, ...bl.isi, 'Anggapan sementara: ' + bl.anggapan, '');
      } else {
        L.push(bl.teks, '');
      }
    }
  }
  while (L.length && L[L.length - 1] === '') L.pop();
  return L.join('\n') + '\n';
}

if (argv.includes('--markdown')) {
  process.stdout.write(keMarkdown(DATA));
  process.exit(0);
}

// ---------------------------------------------------------------- ukuran & warna
const PAGE_W = 11906, PAGE_H = 16838;          // A4 (DXA)
const MARGIN_LR = 1134, MARGIN_T = 1077, MARGIN_B = 1134;
const W = PAGE_W - 2 * MARGIN_LR;              // 9638
const COL_L = 3900, COL_R = W - COL_L;         // kolom label | kolom jawaban
const CELL_PAD = 108;
const FONT = 'Arial';
const BODY = 21;                               // 10,5 pt
const C = {
  biru: '1F3864', abuTeks: '595959', kotak: 'EDEDED', garisKotak: '8C8C8C', garis: 'A6A6A6',
  kepala: 'D9E2F3', anggapan: 'FFF2CC', garisAnggapan: 'BF9000', pintas: 'E2EFDA', cara: 'EAF1FB',
  garisCara: '8EAADB', subjudul: 'F2F2F2', merah: 'C00000',
};
const TINGGI = { pendek: 540, sedang: 900, 'sedang+': 1250, panjang: 1800 };

// ---------------------------------------------------------------- content control (SDT)
let nextId = 1000;
const TAGS = new Set();
function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function daftarTag(tag) {
  if (!/^[A-Za-z0-9_]+$/.test(tag)) throw new Error('tag tidak sah: ' + tag);
  if (TAGS.has(tag)) throw new Error('tag ganda: ' + tag);
  TAGS.add(tag);
}
function raw(xml) {
  const c = ImportedXmlComponent.fromXmlString(xml);
  // fromXmlString membungkus elemen dalam akar tanpa nama; ambil elemennya
  return c.root && c.root.length === 1 && typeof c.root[0] !== 'string' ? c.root[0] : c;
}
const GOTHIC = '<w:rFonts w:ascii="MS Gothic" w:eastAsia="MS Gothic" w:hAnsi="MS Gothic" w:hint="eastAsia"/>'
  + '<w:sz w:val="32"/><w:szCs w:val="32"/>';
function kotakCentang(tag, alias) {
  daftarTag(tag);
  cekAlias(alias);
  const id = nextId++;
  return raw(
    `<w:sdt><w:sdtPr><w:rPr>${GOTHIC}</w:rPr><w:alias w:val="${esc(alias)}"/><w:tag w:val="${tag}"/>`
    + `<w:id w:val="${id}"/><w:lock w:val="sdtLocked"/>`
    + '<w14:checkbox><w14:checked w14:val="0"/><w14:checkedState w14:val="2612" w14:font="MS Gothic"/>'
    + '<w14:uncheckedState w14:val="2610" w14:font="MS Gothic"/></w14:checkbox></w:sdtPr>'
    + `<w:sdtContent><w:r><w:rPr>${GOTHIC}</w:rPr><w:t>☐</w:t></w:r></w:sdtContent></w:sdt>`);
}
const ALIAS_MAKS = 64;   // batas aman judul content control di Word
function cekAlias(alias) {
  if (alias.length > ALIAS_MAKS) throw new Error(`judul control terlalu panjang (${alias.length}): ${alias}`);
  return alias;
}
function kotakTeks(tag, alias) {
  daftarTag(tag);
  cekAlias(alias);
  if (CETAK) return new TextRun('');   // versi cetak: kotak abu-abu kosong untuk tulisan tangan
  const id = nextId++;
  return raw(
    `<w:sdt><w:sdtPr><w:rPr><w:color w:val="${C.biru}"/></w:rPr><w:alias w:val="${esc(alias)}"/>`
    + `<w:tag w:val="${tag}"/><w:id w:val="${id}"/><w:lock w:val="sdtLocked"/><w:showingPlcHdr/>`
    + '<w:text w:multiLine="1"/></w:sdtPr><w:sdtContent><w:r><w:rPr><w:rStyle w:val="PlaceholderText"/></w:rPr>'
    + '<w:t xml:space="preserve">Ketik di sini</w:t></w:r></w:sdtContent></w:sdt>');
}

// ---------------------------------------------------------------- teks
// Tanda kutip lurus dari halaman sumber menjadi tanda kutip melengkung (hanya di formulir;
// data dan Markdown balik tetap memakai tanda kutip lurus seperti sumbernya).
function kutip(s) {
  return s.replace(/"([^"]*)"/g, '\u201C$1\u201D');
}
// Kode seperti `INV-270102-014` atau `-K`: tanda hubung tidak boleh menjadi tempat pindah baris.
function runKode(text, base) {
  const rpr = ['<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>'];
  if (base.bold) rpr.push('<w:b/><w:bCs/>');
  if (base.italics) rpr.push('<w:i/><w:iCs/>');
  if (base.color) rpr.push(`<w:color w:val="${base.color}"/>`);
  if (base.size) rpr.push(`<w:sz w:val="${base.size}"/><w:szCs w:val="${base.size}"/>`);
  const isi = text.split('-').map((x) => (x ? `<w:t xml:space="preserve">${esc(x)}</w:t>` : '')).join('<w:noBreakHyphen/>');
  return raw(`<w:r><w:rPr>${rpr.join('')}</w:rPr>${isi}</w:r>`);
}
// Markdown sebaris: **tebal** dan `kode`
function runs(md, base = {}) {
  md = kutip(md);
  const out = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0, m;
  while ((m = re.exec(md))) {
    if (m.index > last) out.push(new TextRun({ ...base, text: md.slice(last, m.index) }));
    const t = m[0];
    if (t.startsWith('**')) out.push(new TextRun({ ...base, text: t.slice(2, -2), bold: true }));
    else out.push(runKode(t.slice(1, -1), base));
    last = re.lastIndex;
  }
  if (last < md.length) out.push(new TextRun({ ...base, text: md.slice(last) }));
  return out;
}
function p(md, o = {}) {
  const { run = {}, ...rest } = o;
  return new Paragraph({ ...rest, children: runs(md, run) });
}

// ---------------------------------------------------------------- tabel bantu
const NONE = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const tipis = (color = C.garis, size = 4) => ({ style: BorderStyle.SINGLE, size, color });
function borders(b) { return { top: b, bottom: b, left: b, right: b }; }
function cell(children, o = {}) {
  return new TableCell({
    children,
    width: { size: o.width, type: WidthType.DXA },
    columnSpan: o.span,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    borders: o.borders,
    verticalAlign: o.valign || VerticalAlign.TOP,
    margins: { top: 70, bottom: 70, left: CELL_PAD, right: CELL_PAD },
  });
}
function row(cells, o = {}) {
  return new TableRow({
    children: cells, cantSplit: o.bolehPisah ? undefined : true,
    height: o.min ? { value: o.min, rule: HeightRule.ATLEAST } : undefined,
  });
}
function table(rows, widths, o = {}) {
  return new Table({
    rows,
    width: { size: widths.reduce((a, b) => a + b, 0), type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    borders: o.borders || {
      top: tipis('7F7F7F', 6), bottom: tipis('7F7F7F', 6), left: tipis('7F7F7F', 6), right: tipis('7F7F7F', 6),
      insideHorizontal: tipis('BFBFBF', 4), insideVertical: tipis('BFBFBF', 4),
    },
  });
}
function kotakAbu(tag, alias, width, kn, span) {
  return cell([new Paragraph({ keepNext: kn, spacing: { after: 0 }, children: [kotakTeks(tag, alias)] })],
    { width, span, fill: C.kotak, borders: borders(tipis(C.garisKotak, 6)) });
}
// paragraf berisi kotak centang; pendek -> satu baris dengan tab, panjang -> satu baris per opsi
function paragrafCentang(opsi, width, kn, aliasPrefix, tabTetap) {
  const isi = width - 2 * CELL_PAD;
  // perkiraan lebar: kotak ~360 DXA, huruf ~110 DXA (Arial 10,5 pt)
  const satuBaris = tabTetap || (opsi.length <= 3
    && opsi.every((o) => 360 + (o.label.length + 2) * 110 <= Math.floor(isi / opsi.length)));
  const satu = (o) => [kotakCentang(o.tag, aliasPrefix + (o.singkat || o.label.replace(/`/g, '').replace(/\s*\(.*\)$/, ''))),
    ...runs(' ' + o.label)];
  if (satuBaris) {
    const step = Math.floor(isi / opsi.length);
    const tabStops = opsi.slice(1).map((_, i) => ({ type: TabStopType.LEFT, position: tabTetap || step * (i + 1) }));
    const children = [];
    opsi.forEach((o, i) => { if (i) children.push(new TextRun({ children: [new Tab()] })); children.push(...satu(o)); });
    return [new Paragraph({ keepNext: kn, tabStops, spacing: { after: 0 }, children })];
  }
  return opsi.map((o, i) => new Paragraph({
    keepNext: kn, spacing: { after: i === opsi.length - 1 ? 0 : 40 }, indent: { left: 340, hanging: 340 },
    children: satu(o),
  }));
}
function labelSub(b) { return (b.sub ? `(${b.sub}) ` : '') + b.label; }
// baris kecil berwarna di bawah label: bagian ini tidak dijawab oleh anggapan sementara
function tandaTerbuka(kn) {
  return new Paragraph({ keepNext: kn, spacing: { before: 30, after: 0 },
    children: [new TextRun({ text: TANDA_TERBUKA, italics: true, size: 17, color: C.merah })] });
}

// ---------------------------------------------------------------- tabel jawaban per blok
function tabelJawaban(bl) {
  const j = bl.jawaban;
  const nomor = bl.jenis === 'pertanyaan' ? bl.nomor : null;
  // judul content control (tampil di Word saat kursor di kotak): nomor, bagian, baris, pilihan
  const awal = (b) => (nomor ? `No. ${nomor}` : j.singkat) + (b && b.sub ? ` (${b.sub})` : '') + ': ';
  const ap = (b) => awal(b) + (b ? b.singkat.replace(/`/g, '') + ' \u2014 ' : '');
  // Setiap baris dibuat sebagai fungsi kn ("keep with next"), supaya aturan
  // penjagaan halaman bisa ditentukan setelah jumlah baris diketahui.
  const rows = [];
  const meta = {};   // nomor baris -> butir (untuk menjaga baris yang berkaitan tetap bersama)
  const kepala = j.judul || `Jawaban nomor ${nomor}`;
  rows.push((kn) => new TableRow({ tableHeader: true, cantSplit: true, children: [cell([new Paragraph({
    keepNext: kn, spacing: { after: 0 }, children: [new TextRun({ text: kepala, bold: true, color: C.biru })] })],
  { width: W, span: 2, fill: C.kepala })] }));
  const umum = [];
  if (j.setuju) umum.push({ tag: j.prefix + '_setuju', label: 'Setuju dengan anggapan sementara' });
  if (j.bahas) umum.push({ tag: j.prefix + '_bahas', label: 'Perlu dibahas dulu (telepon atau bertemu)' });
  umum.forEach((o) => { o.singkat = o.label.replace(/\s*\(.*\)$/, ''); });
  rows.push((kn) => row([cell(paragrafCentang(umum, W, kn, awal(), umum.length === 2 ? 4400 : undefined),
    { width: W, span: 2, valign: VerticalAlign.CENTER })], { min: 520 }));
  let dalamJudulTerbuka = false;
  for (const b of j.butir) {
    if (b.jenis === 'judul') {
      dalamJudulTerbuka = !!b.terbuka;
      rows.push((kn) => {
        const kiri = [p(b.kiri, { keepNext: true, spacing: { after: 0 }, run: { bold: true } })];
        if (b.terbuka) kiri.push(tandaTerbuka(true));
        const cs = [cell(kiri,
          { width: b.kanan ? COL_L : W, span: b.kanan ? undefined : 2, fill: C.subjudul })];
        if (b.kanan) cs.push(cell([p(b.kanan, { keepNext: true, spacing: { after: 0 }, run: { bold: true } })],
          { width: COL_R, fill: C.subjudul }));
        return row(cs);  // subjudul selalu ikut baris berikutnya
      });
      continue;
    }
    const lab = (kn) => {
      const a = [p(labelSub(b), { keepNext: kn, spacing: { after: 0 } })];
      if (b.terbuka && !dalamJudulTerbuka) a.push(tandaTerbuka(kn));
      if (b.tenggat) a.push(p(b.tenggat, { keepNext: kn, spacing: { before: 40, after: 0 }, run: { bold: true, color: C.merah } }));
      return a;
    };
    if (b.jenis === 'pilihan') {
      meta[rows.length] = b;
      rows.push((kn) => row([cell(lab(kn), { width: COL_L }),
        cell(paragrafCentang(b.opsi, COL_R, kn, ap(b)), { width: COL_R })], { min: 520 }));
    } else if (b.jenis === 'isian') {
      meta[rows.length] = b;
      rows.push((kn) => row([cell(lab(kn), { width: COL_L }), kotakAbu(b.tag, awal(b) + b.singkat.replace(/`/g, ''), COL_R, kn)],
        { min: TINGGI[b.ukuran] || TINGGI.pendek }));
    } else {
      throw new Error('jenis butir tidak dikenal: ' + b.jenis);
    }
  }
  rows.push(() => {
    const isi = [new Paragraph({ keepNext: true, spacing: { after: 0 },
      children: [new TextRun({ text: j.catatan_label, bold: true })] })];
    if (j.catatan_terbuka) isi.push(tandaTerbuka(true));
    return row([cell(isi, { width: W, span: 2 })]);
  });
  // kotak catatan boleh terpotong pindah halaman: jawaban yang sangat panjang tidak terpotong di Word
  rows.push(() => row([kotakAbu(j.prefix + '_catatan', awal() + j.catatan_label, W, false, 2)],
    { min: TINGGI[j.catatan_ukuran] || TINGGI['sedang+'], bolehPisah: true }));
  // Tabel pendek dijaga utuh dalam satu halaman. Tabel panjang boleh pindah halaman di
  // antara butir, tetapi judul + pilihan umum + butir pertama tetap bersama, butir terakhir
  // tetap bersama kotak catatan, baris dengan huruf bagian yang sama (mis. dua baris "(c)")
  // dan baris "Kalau ..." tetap bersama baris sebelumnya; judul "Jawaban nomor N" diulang di
  // halaman berikutnya.
  const n = rows.length;
  const sambung = (i) => {
    const a = meta[i], b = meta[i + 1];
    return !!(a && b && ((a.sub && a.sub === b.sub) || b.bersyarat));
  };
  const kn = (i) => (n <= 7 ? i < n - 1 : i < 3 || i >= n - 3 || sambung(i));
  return table(rows.map((f, i) => f(kn(i))), [COL_L, COL_R]);
}

// ---------------------------------------------------------------- isi pertanyaan (paragraf + tabel Markdown)
function isiBlok(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.trim() === '') { i++; continue; }
    if (ln.startsWith('|')) {
      const tl = [];
      while (i < lines.length && lines[i].startsWith('|')) tl.push(lines[i++]);
      out.push(tabelMd(tl));
      out.push(new Paragraph({ keepNext: true, spacing: { after: 0 }, children: [] }));
      continue;
    }
    // isi pertanyaan selalu ikut anggapan sementara dan baris pertama tabel jawabannya
    out.push(p(ln, { keepLines: true, keepNext: true }));
    i++;
  }
  return out;
}
function tabelMd(tl) {
  const sel = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((s) => s.trim());
  const kepala = sel(tl[0]);
  const badan = tl.slice(2).map(sel);
  const n = kepala.length;
  const first = 2000;
  const rest = Math.floor((W - first) / (n - 1));
  const widths = [first, ...Array(n - 1).fill(rest)];
  widths[n - 1] = W - first - rest * (n - 2);
  const mk = (cells, head) => row(cells.map((t, k) => cell([p(t, {
    keepNext: true, spacing: { after: 0 }, run: head || k === 0 ? { bold: true } : {},
  })], { width: widths[k], fill: head ? C.subjudul : undefined })));
  return table([mk(kepala, true), ...badan.map((r) => mk(r, false))], widths);
}

function blokPertanyaan(bl) {
  const out = [];
  out.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: runs(`${bl.nomor}. ${bl.judul}`) }));
  out.push(...isiBlok(bl.isi));
  out.push(new Paragraph({
    keepNext: true, keepLines: true, spacing: { before: 60, after: 120 },
    shading: { type: ShadingType.CLEAR, color: 'auto', fill: C.anggapan },
    border: { left: { style: BorderStyle.SINGLE, size: 24, color: C.garisAnggapan, space: 6 } },
    indent: { left: 140 },
    children: [new TextRun({ text: 'Anggapan sementara: ', bold: true }), ...runs(bl.anggapan)],
  }));
  out.push(tabelJawaban(bl));
  return out;
}
function blokCatatan(bl) {
  return [
    p(bl.teks, { keepNext: true, keepLines: true, spacing: { before: 280, after: 120 } }),
    tabelJawaban(bl),
  ];
}

// ---------------------------------------------------------------- bagian awal
// Nomor pertanyaan satu kelompok: rentang berurutan digabung, misalnya "10–13 dan 26" atau
// "14–17, 27 dan 28" (pertanyaan baru diberi nomor sesudah 25 supaya nomor lama tidak bergeser).
function nomorKelompok(k) {
  const n = k.blok.filter((b) => b.jenis === 'pertanyaan').map((b) => b.nomor).sort((a, b) => a - b);
  const bagian = [];
  for (let i = 0; i < n.length;) {
    let j = i;
    while (j + 1 < n.length && n[j + 1] === n[j] + 1) j++;
    if (j - i >= 2) bagian.push(`${n[i]}–${n[j]}`);
    else for (let x = i; x <= j; x++) bagian.push(String(n[x]));
    i = j + 1;
  }
  return bagian.length > 1 ? `${bagian.slice(0, -1).join(', ')} dan ${bagian[bagian.length - 1]}` : bagian[0];
}
function bagianAwal() {
  const out = [];
  out.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(FORM.judul)] }));
  out.push(p(`Disiapkan ${FORM.disiapkan}, diperbarui ${FORM.diperbarui}, oleh pembuat aplikasi kasir baru `
    + 'Toko Indo HPL atas permintaan pemilik toko' + (CETAK ? ' (versi cetak)' : ''),
  { run: { color: C.abuTeks }, spacing: { after: 60 } }));
  out.push(p(`Formulir ini memuat pertanyaan yang sama dengan halaman “${DATA.judul}”, berdiri sendiri, `
    + 'dan boleh diteruskan apa adanya. Dalam pertanyaan dan pemberitahuan di bawah, “saya” berarti '
    + 'pembuat aplikasi; “kami” berarti pemilik toko dan pembuat aplikasi.', { spacing: { after: 200 } }));
  // catatan perubahan dari halaman sumber ("**Perubahan sejak versi ...:** ..."), untuk konsultan
  // yang sudah memegang versi sebelumnya
  for (const para of DATA.pembuka.filter((x) => x.startsWith('**Perubahan sejak'))) {
    out.push(p(para, {
      spacing: { after: 200 }, keepLines: true,
      shading: { type: ShadingType.CLEAR, color: 'auto', fill: C.cara },
      border: { left: { style: BorderStyle.SINGLE, size: 24, color: C.garisCara, space: 6 } },
      indent: { left: 140 },
    }));
  }

  // identitas
  const rows = [];
  rows.push(row([cell([new Paragraph({ keepNext: true, spacing: { after: 0 },
    children: [new TextRun({ text: 'Diisi oleh konsultan pajak', bold: true, color: C.biru })] })],
  { width: W, span: 2, fill: C.kepala })]));
  const IL = 2900, IR = W - IL;
  rows.push(row([cell([p('Nama konsultan / kantor', { keepNext: true, spacing: { after: 0 } })], { width: IL }),
    kotakAbu('id_nama', 'Identitas: nama konsultan / kantor', IR, true)], { min: 640 }));
  rows.push(row([cell([p('Tanggal diisi', { keepNext: true, spacing: { after: 0 } })], { width: IL }),
    kotakAbu('id_tanggal', 'Identitas: tanggal diisi', IR, true)], { min: 640 }));
  const opsi = DATA.kelompok.map((k) => ({
    tag: 'id_kirim_' + k.huruf,
    label: `${k.huruf} (nomor ${nomorKelompok(k)}): paling lambat ${k.tenggat}`,
  }));
  rows.push(row([cell([p('Kelompok yang dijawab dalam pengiriman ini', { keepNext: true, spacing: { after: 0 } })], { width: IL }),
    cell(opsi.map((o, i) => new Paragraph({ spacing: { after: i === opsi.length - 1 ? 0 : 30 },
      children: [kotakCentang(o.tag, 'Dikirim: kelompok ' + o.tag.slice(-1)), new TextRun(' ' + o.label)] })), { width: IR })]));
  out.push(table(rows, [IL, IR]));
  out.push(new Paragraph({ spacing: { after: 160 }, children: [] }));

  // cara mengisi
  const singkat = 'Cukup jawaban singkat: ya/tidak, tanggal, atau satu-dua kalimat, beserta dasar hukumnya bila ada.';
  const setuju = 'Kalau Bapak/Ibu setuju dengan anggapan sementara, cukup centang “Setuju dengan anggapan sementara”. '
    + 'Di bawah judul setiap kelompok juga ada kotak untuk menyetujui semua anggapan di kelompok itu sekaligus. '
    + `Centang itu hanya menyetujui isi anggapan sementara; baris bertanda “${TANDA_TERBUKA.split(';')[0]}” mohon tetap dijawab.`;
  const langkah = CETAK ? [
    'Versi ini untuk dicetak dan diisi dengan tulisan tangan. Untuk mengisi di komputer, mohon pakai file Word (.docx) formulir yang sama.',
    'Beri tanda X atau ✓ di kotak ☐ yang dipilih.',
    'Tulis jawaban di kotak abu-abu. Kalau tempatnya kurang, lanjutkan di kertas lain dengan menyebut nomor pertanyaannya.',
    singkat,
    setuju,
    'Kelompok boleh dijawab dan dikirim terpisah, sesuai tanggalnya. Mohon tandai kelompok yang dijawab pada kotak di atas.',
    'Foto atau pindai semua halaman yang sudah diisi, lalu kirim kembali ke pemilik toko lewat WhatsApp atau surel (e-mail).',
  ] : [
    'Kalau file ini dibuka dari WhatsApp atau surel (e-mail) dan muncul pita kuning “Tampilan Terproteksi” (Protected View), '
      + 'klik “Aktifkan Pengeditan” (Enable Editing) dulu.',
    'Klik kotak ☐ untuk mencentangnya (klik sekali lagi untuk membatalkan). Kalau kotak tidak bisa diklik, ketik huruf X '
      + 'di dalam kotak itu atau tepat di sebelahnya.',
    'Ketik jawaban di kotak abu-abu bertuliskan “Ketik di sini”, bukan sebagai komentar. Kotak itu memanjang ke bawah '
      + 'dengan sendirinya mengikuti panjang tulisan.',
    singkat,
    setuju,
    'Kelompok boleh dijawab dan dikirim terpisah, sesuai tanggalnya. Mohon centang kelompok yang dijawab pada kotak di atas. '
      + 'Untuk kiriman berikutnya, lanjutkan di file yang sama.',
    `Kirim kembali file ini ke pemilik toko lewat WhatsApp atau surel (e-mail), dengan nama file yang sama ditambah huruf `
      + `semua kelompok yang sudah dijawab, misalnya ${FORM.nama_file}-A.docx, lalu ${FORM.nama_file}-AB.docx.`,
    'Formulir ini juga boleh dicetak, diisi dengan tulisan tangan, lalu difoto atau dipindai dan dikirim kembali ke pemilik toko.',
  ];
  const caraIsi = [new Paragraph({ keepNext: true, spacing: { after: 80 }, children: [new TextRun({ text: 'Cara mengisi', bold: true, color: C.biru, size: 24 })] })];
  langkah.forEach((t, i) => caraIsi.push(new Paragraph({
    numbering: { reference: 'langkah', level: 0 }, keepNext: i < langkah.length - 1,
    spacing: { after: i === langkah.length - 1 ? 0 : 50 }, children: runs(t),
  })));
  out.push(table([row([cell(caraIsi, { width: W, fill: C.cara })])], [W],
    { borders: { top: tipis(C.garisCara, 8), bottom: tipis(C.garisCara, 8), left: tipis(C.garisCara, 8), right: tipis(C.garisCara, 8), insideHorizontal: NONE, insideVertical: NONE } }));

  // latar belakang (lengkap)
  out.push(new Paragraph({ heading: HeadingLevel.HEADING_1, spacing: { before: 360, after: 120 }, children: [new TextRun(DATA.latar_belakang.judul)] }));
  for (const b of DATA.latar_belakang.butir) {
    out.push(p(b, { numbering: { reference: 'butir', level: 0 }, keepLines: true, spacing: { after: 70 } }));
  }
  return out;
}

// ---------------------------------------------------------------- kelompok
function bagianKelompok(k) {
  const out = [];
  out.push(new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: true, children: [new TextRun(k.judul)] }));
  if (k.tujuan) for (const ln of k.tujuan.split('\n')) out.push(p(ln, { keepNext: true, run: { italics: true } }));
  // pengingat bagian lain yang tenggatnya jatuh di kelompok ini (butir dengan "tenggat"; saat ini tidak ada)
  for (const k2 of DATA.kelompok) {
    if (k2 === k) continue;
    for (const bl of k2.blok) {
      for (const b of (bl.jawaban && bl.jawaban.butir) || []) {
        if (b.tenggat && b.tenggat.includes(k.tenggat)) {
          out.push(p(`Catatan: bagian (${b.sub}) pertanyaan ${bl.nomor} (kelompok ${k2.huruf}), ${b.ringkas}, `
            + `mohon dijawab paling lambat ${k.tenggat}, kalau memungkinkan.`, { keepNext: true, run: { color: C.merah } }));
        }
      }
    }
  }
  const kiri = [new Paragraph({ keepNext: true, spacing: { after: 0 }, children: [
    kotakCentang(`grp${k.huruf}_setuju_semua`, `Kelompok ${k.huruf}: setuju dengan semua anggapan sementara`),
    new TextRun({ text: ` Saya setuju dengan semua anggapan sementara di kelompok ini (nomor ${nomorKelompok(k)}), kecuali nomor:`, bold: true }),
  ] })];
  const LW = 6000;
  out.push(new Paragraph({ keepNext: true, spacing: { before: 80, after: 0 }, children: [] }));
  out.push(table([row([cell(kiri, { width: LW, fill: C.pintas, valign: VerticalAlign.CENTER }),
    kotakAbu(`grp${k.huruf}_kecuali`, `Kelompok ${k.huruf}: kecuali nomor`, W - LW, false)], { min: 640 })], [LW, W - LW]));
  for (const bl of k.blok) {
    out.push(...(bl.jenis === 'pertanyaan' ? blokPertanyaan(bl) : blokCatatan(bl)));
  }
  return out;
}

// ---------------------------------------------------------------- dokumen
const children = [...bagianAwal()];
for (const k of DATA.kelompok) children.push(...bagianKelompok(k));

// Kaki halaman: setiap bagian field (begin / instrText / separate / hasil / end) di run sendiri dengan
// format yang sama, supaya nomor halaman tampil sekecil dan seabu-abu kata "Halaman".
const RPR_KAKI = `<w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:cs="${FONT}"/><w:color w:val="${C.abuTeks}"/>`
  + '<w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>';
const rk = (isi) => `<w:r>${RPR_KAKI}${isi}</w:r>`;
const field = (instr, hasil) => rk('<w:fldChar w:fldCharType="begin"/>')
  + rk(`<w:instrText xml:space="preserve"> ${instr} </w:instrText>`) + rk('<w:fldChar w:fldCharType="separate"/>')
  + rk(`<w:t>${hasil}</w:t>`) + rk('<w:fldChar w:fldCharType="end"/>');
const footer = new Footer({
  children: [raw('<w:p><w:pPr><w:pBdr><w:top w:val="single" w:color="A6A6A6" w:sz="4" w:space="4"/></w:pBdr>'
    + `<w:tabs><w:tab w:val="right" w:pos="${W}"/></w:tabs><w:spacing w:after="0"/></w:pPr>`
    + rk(`<w:t xml:space="preserve">${esc(FORM.judul)} \u00B7 versi ${esc(FORM.diperbarui)}</w:t>`)
    + rk('<w:tab/>') + rk('<w:t xml:space="preserve">Halaman </w:t>') + field('PAGE', '1')
    + rk('<w:t xml:space="preserve"> dari </w:t>') + field('NUMPAGES', '1') + '</w:p>')],
});

const doc = new Document({
  creator: 'Pembuat aplikasi kasir',
  lastModifiedBy: 'Pembuat aplikasi kasir',
  title: CETAK ? FORM.judul + ' (versi cetak)' : FORM.judul,
  description: `Versi ${FORM.diperbarui}. Memuat pertanyaan yang sama dengan halaman "${DATA.judul}".`,
  styles: {
    default: {
      document: { run: { font: FONT, size: BODY, language: { value: 'id-ID' } }, paragraph: { spacing: { after: 100, line: 259 } } },
      title: { run: { font: FONT, size: 36, bold: true, color: C.biru }, paragraph: { spacing: { before: 0, after: 80 }, keepNext: true } },
      heading1: { run: { font: FONT, size: 28, bold: true, color: C.biru }, paragraph: { spacing: { before: 0, after: 120 }, keepNext: true, keepLines: true } },
      heading2: { run: { font: FONT, size: 22, bold: true, color: '000000' }, paragraph: { spacing: { before: 320, after: 100 }, keepNext: true, keepLines: true } },
    },
    characterStyles: [
      { id: 'PlaceholderText', name: 'Placeholder Text', basedOn: 'DefaultParagraphFont', run: { color: '808080' } },
    ],
  },
  numbering: {
    config: [
      { reference: 'langkah', levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 360, hanging: 300 } } } }] },
      { reference: 'butir', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT,
        style: { paragraph: { indent: { left: 360, hanging: 260 } } } }] },
    ],
  },
  sections: [{
    properties: {
      page: { size: { width: PAGE_W, height: PAGE_H },
        margin: { top: MARGIN_T, bottom: MARGIN_B, left: MARGIN_LR, right: MARGIN_LR, header: 567, footer: 510 } },
    },
    footers: { default: footer },
    children,
  }],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  console.log(`Ditulis: ${OUT} (${TAGS.size} kotak isian/centang)`);
});
