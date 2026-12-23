// Persetujuan (7.4): the requests waiting in the store in the top bar. An approver decides from the phone
// (cara 'ponsel', signed in as themselves) or a request is decided at the counter with a PIN.
// [rev 3.50] (decisions 354, 357) The owner's section "PO menunggu" (PoMenunggu): each waiting purchase order with its supplier, number,
// estimate and lines, decided with "Setujui"/"Tolak" and a note (putuskan_po through KeputusanPo, no expiry); read again with the list.
// [rev 3.50] (decision 365) A PO whose decision is still open in this tab (on its way or frozen) stays listed, as it was when the decision
// was sent, also once PoMenunggu no longer lists it (and after leaving and coming back), so the decision is settled here and the store stays
// locked meanwhile; a refused decision is shown with the PO's number, also when the PO leaves the list. [rev 3.50] (decision 369) An ok
// decision that landed after the owner left this page is shown here once on coming back ("PO X disetujui/ditolak"), then dropped.
// [rev 3.51] (decision 379) An admin's payment of pay slips ('gaji', the bayar_gaji payload): the place, and each slip's number, employee
// name and total, read by id (DetailSlipGaji, the owner only; a failed read is asked again on the next refresh).
// Each request lists the figures it is about (angkaPermintaan, from its rincian and the amounts the database computed). "Setujui" and "Tolak"
// only open a confirmation that repeats the request; its own button sends, with a new key per press. The note belongs to one request. While
// the person acts on a card (its confirmation is open, or the cursor is in a card's box) a refresh moves and removes nothing: see `gabung`.
// [rev 3.56] The result of a decision names its request and stays when the list read after it fails; a lost answer says that the outcome is
// unknown and reads the list again. The item, the customer and the supplier a request carries by id are named, read here when this device does
// not know them. The requests (and the owner's POs) waiting in another store of the user are announced, with a button that opens that store.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import type { Jawaban } from "@pos/kontrak";
import { GalatTransport } from "../data/adapter.ts";
import type { SlipGaji } from "../data/gaji.ts";
import type { Persetujuan as P } from "../data/jenis.ts";
import type { Katalog } from "../data/katalog.ts";
import type { PoRingkas } from "../data/po.ts";
import { kunciBaru } from "../data/kirim.ts";
import { labelJenisKeluar, labelTempat } from "../data/label-laporan.ts";
import { TINGKAT_PELANGGAN } from "../data/pelanggan-form.ts";
import { persenDariBp } from "../data/pengaturan.ts";
import { saring } from "../data/saring.ts";
import { qtyTampil, rupiah, tanggalTampil, waktuTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { Konfirmasi } from "../komponen/Konfirmasi.tsx";
import { useAdaNiatTerbuka } from "../komponen/niat.ts";
import { FormPin, JUDUL_JENIS } from "../komponen/Persetujuan.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useJumlahPerToko } from "../komponen/useJumlahPersetujuan.ts";
import { useApp } from "../konteks.tsx";
import { KeputusanPo, poPutusTerbuka } from "./Po.tsx";

const PERAN_PENYETUJU = new Set(["kasir_senior", "pemilik"]);

/** [rev 3.49] What an office expense ('biaya', the admin's catat_biaya payload) or a transfer ('pindah_uang', the cashier's pindah_uang
 *  payload) is, from its rincian: each part only when present. `kategori`: the store's category names by id (the id when not found). */
function RincianKantor({ p, kategori }: { p: P; kategori: Record<string, string> }) {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const teks = (k: string) => (typeof r[k] === "string" && r[k] !== "" ? (r[k] as string) : null);
  const bagian: [string, string | null][] = p.jenisAksi === "biaya"
    ? [["Bayar dari", teks("tempat") && labelTempat(teks("tempat"))], ["Kategori", teks("kategori_biaya_id") && (kategori[teks("kategori_biaya_id")!] ?? teks("kategori_biaya_id"))],
      ["Penerima", teks("penerima")], ["Nomor bukti", teks("nomor_bukti")], ["Catatan", teks("catatan")]]
    : [["Dari", teks("dari") && labelTempat(teks("dari"))], ["Ke", teks("ke") && labelTempat(teks("ke"))], ["Catatan", teks("catatan")]];
  const ada = bagian.filter((b): b is [string, string] => !!b[1]);
  if (!ada.length) return null;
  return <div className="text-xs text-slate-600" data-testid="rincian-kantor">{ada.map(([l, v]) => `${l} ${v}`).join(" · ")}</div>;
}

/** [rev 3.51] The slip ids of a 'gaji' request's rincian (the bayar_gaji payload), in its order; anything else is left out. */
const idSlipRincian = (p: P): string[] => {
  const ids = ((p.rincian ?? {}) as Record<string, unknown>).slip_ids;
  return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
};

/** [rev 3.51] What an admin's payment of pay slips is: the place, then each slip's number, employee name and total (undefined: not read yet;
 *  null: the store has no such slip). */
function RincianGaji({ p, slip }: { p: P; slip: Record<string, SlipGaji | null> }) {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const ids = idSlipRincian(p);
  return (
    <div className="text-xs text-slate-600" data-testid="rincian-gaji">
      <div>{ids.length} slip{typeof r.tempat === "string" ? ` · Bayar dari ${labelTempat(r.tempat)}` : ""}</div>
      <ul aria-label="Slip gaji yang dibayar">
        {ids.map((id) => {
          const s = slip[id];
          return <li key={id}>{s ? `${s.nomor} · ${s.karyawanNama} · ${rupiah(s.total)}` : s === null ? "Slip tidak ditemukan" : "Memuat slip…"}</li>;
        })}
      </ul>
    </div>
  );
}

/** One figure of a request: its label, its value as shown, and whether the confirmation's one line repeats it (as `kalimat`, when given). */
interface AngkaMinta { label: string; nilai: string; inti: boolean; kalimat?: string }

/** [rev 3.56] A customer or supplier read by id: the name and, of a customer, what is overdue in this store. Null: the read failed (asked
 *  again at the next refresh); not there: still being read. */
type Pihak = Record<string, { nama: string; lewat: number } | null>;

/** [rev 3.56] Whom a request is about, when it carries the id, and its key in `Pihak`: a customer per request (the overdue amount is as of that
 *  request), a supplier once. */
function pihakPermintaan(p: P): { jenis: "pelanggan" | "supplier"; id: string; kunci: string } | null {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? {}) as Record<string, unknown>;
  const pelanggan = p.jenisAksi === "tempo_lewat" ? r.pelanggan_id : p.jenisAksi === "koreksi" ? pg.pelanggan_id : null;
  if (typeof pelanggan === "string" && pelanggan) return { jenis: "pelanggan", id: pelanggan, kunci: `pelanggan ${p.id}` };
  const supplier = ["bayar_supplier", "pembelian", "pembagian_ongkir"].includes(p.jenisAksi) ? r.supplier_id : p.jenisAksi === "koreksi_pembelian" ? pg.supplier_id : null;
  if (typeof supplier === "string" && supplier) return { jenis: "supplier", id: supplier.toLowerCase(), kunci: `supplier ${supplier.toLowerCase()}` };
  return null;
}

const NAMA_BARANG_KOSONG = "Nama barang belum terbaca di perangkat ini";

/** [rev 3.56] Whether the request names an item (or a selling unit) that this device's catalogue copy does not hold. */
function barangBelumDikenal(p: P, katalog: Katalog): boolean {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  if (p.jenisAksi === "penyesuaian_stok") return typeof r.barang_id === "string" && !katalog.barang(r.barang_id);
  if (p.jenisAksi !== "harga_manual" || typeof r.satuan_jual_id !== "string") return false;
  const s = katalog.barisSatuan(r.satuan_jual_id);
  return !s || !katalog.barang(s.barangId);
}

/** [rev 3.56] The result of a decision, which names its request: "Disetujui: Diskon nota · Rp 15.000". The amount is what was decided (the
 *  discount, not the nota's total); a stock adjustment has none. */
function hasilPutusan({ p, keputusan }: Tanya): string {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? {}) as Record<string, unknown>;
  const angka = p.jenisAksi === "diskon" ? r.jumlah : p.jenisAksi === "ongkir" ? r.ongkir : p.jenisAksi === "harga_manual" ? r.harga
    : p.jenisAksi === "koreksi" || p.jenisAksi === "koreksi_pembelian" ? pg.total_tampil : p.jenisAksi === "penyesuaian_stok" ? null : p.nilaiBanding;
  return `${keputusan === "disetujui" ? "Disetujui" : "Ditolak"}: ${JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi}${typeof angka === "number" ? ` · ${rupiah(angka)}` : ""}`;
}

/** `jumlah` as a percentage of `dari`, to two decimals (15.000 of 120.000 -> "12,5"); exact integers, so no float is shown. */
function persenDari(jumlah: number, dari: number): string {
  const d = BigInt(dari);
  return persenDariBp(Number((BigInt(jumlah) * 20_000n + d) / (2n * d)));
}

/**
 * The figures of a request, per kind, from its rincian and from nilaiBanding / nilaiSelisih (which the database computes, 4.5): each only when
 * the request carries it, and nothing under a name this screen does not know. Null: the kind has no list here (its amount and its own part, if
 * any, are shown instead). The item of a stock adjustment or a manual price is named from the device's catalogue copy, the customer or the
 * supplier from `pihak`; the page reads both when they are not known.
 */
function angkaPermintaan(p: P, katalog: Katalog, pihak: Pihak): AngkaMinta[] | null {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? {}) as Record<string, unknown>;
  const teks = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
  const uang = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) ? v : null);
  const hasil: AngkaMinta[] = [];
  const isi = (label: string, nilai: string | null, inti = false) => { if (nilai !== null) hasil.push({ label, nilai, inti }); };
  const barang = (nama: string | null) => hasil.push(nama === null ? { label: "Barang", nilai: NAMA_BARANG_KOSONG, inti: true, kalimat: NAMA_BARANG_KOSONG } : { label: "Barang", nilai: nama, inti: true });
  /** [rev 3.56] whom the request is about: nothing while the name is being read */
  const siapa = () => {
    const x = pihakPermintaan(p);
    const siap = x ? pihak[x.kunci] : undefined;
    if (!x || siap === undefined) return;
    const label = x.jenis === "pelanggan" ? "Pelanggan" : "Supplier";
    const nama = siap?.nama ?? "Nama belum terbaca";
    hasil.push({ label, nilai: nama, inti: true, kalimat: `${label}: ${nama}` });
    if (siap && siap.lewat > 0) hasil.push({ label: "Tagihan lewat tempo", nilai: rupiah(siap.lewat), inti: true, kalimat: `Tagihan lewat tempo: ${rupiah(siap.lewat)}` });
  };
  const rp = (label: string, v: unknown, inti = false) => { const n = uang(v); if (n !== null) isi(label, rupiah(n), inti); };
  const tanggal = (label: string, v: unknown) => { const t = teks(v); if (t) isi(label, tanggalTampil(t)); };
  const banyak = (label: string, v: unknown, satuan: string) => { if (Array.isArray(v)) isi(label, `${v.length} ${satuan}`); };
  const tempat = (v: unknown) => { const t = teks(v); return t && labelTempat(t); };
  /** the replacement's total against the old one: nilaiBanding is the larger of the two, so the old total is known only when it was larger */
  const totalKoreksi = () => {
    const baru = uang(pg.total_tampil);
    if (baru !== null && p.nilaiBanding !== null && p.nilaiBanding > baru) rp("Total lama", p.nilaiBanding, true);
    rp("Total baru", baru, true);
  };
  /** a purchase or freight bill, as the document says it */
  const tagihan = (m: Record<string, unknown>) => {
    if (m.cara_bayar === "tempo") tanggal("Jatuh tempo", m.jatuh_tempo);
    const bayar = (m.bayar ?? {}) as Record<string, unknown>;
    if (uang(bayar.jumlah) !== null) isi("Dibayar", `${rupiah(uang(bayar.jumlah))}${tempat(bayar.tempat) ? ` dari ${tempat(bayar.tempat)}` : ""}`);
    isi("Catatan dokumen", teks(m.catatan));
  };
  switch (p.jenisAksi) {
    case "diskon": {
      const jumlah = uang(r.jumlah);
      const subtotal = uang(r.subtotal);
      if (jumlah !== null) isi("Diskon", `${rupiah(jumlah)}${subtotal !== null && subtotal > 0 && jumlah >= 0 ? ` (${persenDari(jumlah, subtotal)}% dari subtotal)` : ""}`, true);
      rp("Subtotal", subtotal);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    }
    case "ongkir":
      rp("Ongkos kirim", r.ongkir, true);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    case "tingkat_murah":
      isi("Tingkat harga", TINGKAT_PELANGGAN.find((t) => t.kunci === r.tingkat_harga)?.nama ?? null, true);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    case "harga_manual": {
      const s = teks(r.satuan_jual_id) ? katalog.barisSatuan(teks(r.satuan_jual_id)!) : null;
      const b = s && katalog.barang(s.barangId);
      if (teks(r.satuan_jual_id)) barang(b ? `${b.nama} (${s.satuan})` : null);
      rp("Harga manual", r.harga, true);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    }
    case "tempo_lewat":
      siapa();
      rp("Utang pelanggan sekarang", r.saldo, true);
      if (r.limit === null) isi("Limit tempo", "belum ada", true);
      else rp("Limit tempo", r.limit, true);
      rp("Nota baru", p.nilaiBanding, true);
      return hasil;
    case "koreksi":
      siapa();
      totalKoreksi();
      // + more to pay, - money back, against what was really paid on the old nota (the words of the Koreksi screen)
      if (p.nilaiSelisih === 0) isi("Selisih", "Tidak ada selisih", true);
      else if (p.nilaiSelisih !== null) rp(p.nilaiSelisih > 0 ? "Kurang bayar" : "Uang kembali", Math.abs(p.nilaiSelisih), true);
      banyak("Isi nota baru", pg.baris, "baris");
      return hasil;
    case "batalkan":
      rp("Total nota", p.nilaiBanding, true);
      if (p.nilaiSelisih !== null) rp("Uang kembali", Math.abs(p.nilaiSelisih), true);
      return hasil;
    case "kas_keluar":
      rp("Jumlah", p.nilaiBanding, true);
      isi("Jenis", teks(r.jenis) && labelJenisKeluar(teks(r.jenis)), true);
      return hasil;
    case "nota_kertas":
      // [rev 3.13] a paper nota: the approver sees the number and the date written on the paper (decision 228 binds both)
      isi("Nomor nota kertas", teks(r.nomor_kertas), true);
      tanggal("Tanggal nota kertas", r.tanggal_kertas);
      rp("Total nota", p.nilaiBanding, true);
      return hasil;
    case "penyesuaian_stok": {
      const b = teks(r.barang_id) ? katalog.barang(teks(r.barang_id)!) : null;
      if (teks(r.barang_id)) barang(b ? `${b.kode} · ${b.nama}` : null);
      if (teks(r.qty) && (r.arah === "tambah" || r.arah === "kurang")) isi("Stok", `${r.arah} ${qtyTampil(teks(r.qty))}${b ? ` ${b.satuanDasar}` : ""}`, true);
      if (r.retur_toqoo === true) isi("Retur penjualan Toqoo", "ya", true);
      return hasil;
    }
    case "pembelian":
      siapa();
      isi("Nomor nota", teks(r.nomor_nota), true);
      tanggal("Tanggal nota", r.tanggal_nota);
      banyak("Isi", r.baris, "baris");
      rp("Total", p.nilaiBanding, true);
      tagihan(r);
      return hasil;
    case "koreksi_pembelian":
      siapa();
      isi("Nomor nota", teks(pg.nomor_nota), true);
      tanggal("Tanggal nota", pg.tanggal_nota);
      banyak("Isi", pg.baris, "baris");
      totalKoreksi();
      tagihan(pg);
      return hasil;
    case "batalkan_pembelian":
      isi("Nomor nota", teks(r.nomor_nota), true);
      rp("Total", p.nilaiBanding, true);
      return hasil;
    case "pembagian_ongkir":
      siapa();
      isi("Nomor tagihan", teks(r.nomor_tagihan), true);
      tanggal("Tanggal tagihan", r.tanggal_tagihan);
      rp("Jumlah", p.nilaiBanding, true);
      tagihan(r);
      return hasil;
    case "batalkan_pembagian_ongkir":
      isi("Nomor tagihan", teks(r.nomor), true);
      rp("Jumlah", p.nilaiBanding, true);
      return hasil;
    case "bayar_supplier":
      siapa();
      rp("Jumlah", p.nilaiBanding, true);
      isi("Bayar dari", tempat(r.tempat), true);
      banyak("Untuk", r.alokasi, "tagihan");
      isi("Referensi", teks(r.referensi));
      isi("Catatan pembayaran", teks(r.catatan));
      return hasil;
    case "batalkan_pembayaran_supplier":
      rp("Jumlah", p.nilaiBanding, true);
      isi("Dibayar dari", tempat(r.tempat), true);
      return hasil;
    default:
      return null;
  }
}

/** The request in one line, for its confirmation: the kind, the nota, the main figures and who asks. */
function ringkasPermintaan(p: P, angka: AngkaMinta[] | null): string {
  const isi = angka ? angka.filter((a) => a.inti).map((a) => a.kalimat ?? `${a.label} ${a.nilai}`) : p.nilaiBanding !== null ? [rupiah(p.nilaiBanding)] : [];
  return [JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi, ...(p.notaNomor ? [p.notaNomor] : []), ...isi, `dari ${p.dimintaOlehNama ?? "?"}`].join(" · ");
}

/** What the card says about its request: the figures, or the part of its own kind (an expense, a transfer, a payment of pay slips). */
function RincianPermintaan({ p, angka, kategori, slip }: { p: P; angka: AngkaMinta[] | null; kategori: Record<string, string>; slip: Record<string, SlipGaji | null> }) {
  if (p.jenisAksi === "biaya" || p.jenisAksi === "pindah_uang") return <RincianKantor p={p} kategori={kategori} />;
  if (p.jenisAksi === "gaji") return <RincianGaji p={p} slip={slip} />;
  if (!angka?.length) return null;
  return (
    <dl className="my-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm" data-testid="angka-permintaan">
      {angka.map((a) => (
        <div key={a.label} className="contents">
          <dt className="text-slate-600">{a.label}</dt>
          <dd className={`min-w-0 break-words${a.inti ? " font-semibold" : ""}`}>{a.nilai}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The document number a request names in its rincian. */
function nomorRincian(p: P): string | null {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? null) as Record<string, unknown> | null;
  const n = r.nomor_kertas ?? r.nomor_nota ?? r.nomor_tagihan ?? r.nomor ?? pg?.nomor_nota ?? null;
  return typeof n === "string" ? n : null;
}

const TEKS_HILANG = "Permintaan ini sudah diputuskan atau sudah kedaluwarsa.";

/** A refresh that arrives while the person acts on a card: every card stays where it is, and new requests come after them. */
const gabung = (lama: P[], baru: P[]): P[] => [...lama, ...baru.filter((b) => !lama.some((l) => l.id === b.id))];

/** The decision asked for, waiting for its confirmation; the request is the one that was tapped, whatever the list does meanwhile. */
interface Tanya { p: P; keputusan: "disetujui" | "ditolak" }

export function HalPersetujuan() {
  const { adapter, katalog, tokoAktif, saya, tandaiKoneksi, pilihToko } = useApp();
  useSyncExternalStore((f) => katalog.dengar(f), () => katalog.nomorVersi);
  const baca = useBaca();
  const toko = tokoAktif?.toko.id ?? null;
  const [daftar, setDaftar] = useState<P[] | null>(null);
  const { perToko, hitungUlang } = useJumlahPerToko();
  const niatTerbuka = useAdaNiatTerbuka();
  /** what became of the last decision; [rev 3.56] apart from the error of a list read, which must not take its place */
  const [pesan, setPesan] = useState<{ teks: string; warna: "biru" | "kuning" } | null>(null);
  /** [rev 3.56] why the last list read failed, until the next good one */
  const [galatBaca, setGalatBaca] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.50] (decision 365) the refusal of the owner's decision of a PO, with its number */
  const [tolakPo, setTolakPo] = useState<{ nomor: string; jawaban: Jawaban } | null>(null);
  /** [rev 3.50] the finished PO decisions to show ("PO <nomor> disetujui/ditolak"): several may finish at once (also those that landed while
   *  the page was closed), so each is kept, not only the last */
  const [pesanPo, setPesanPo] = useState<string[]>([]);
  const [pin, setPin] = useState<string | null>(null);
  /** the note of each request, by its id */
  const [catatan, setCatatan] = useState<Record<string, string>>({});
  /** the ids of the last read: a card kept in place that is not in it was decided elsewhere, or expired */
  const [masihAda, setMasihAda] = useState<ReadonlySet<string>>(new Set());
  const [tanya, setTanya] = useState<Tanya | null>(null);
  /** the same as `tanya`, for a refresh that lands between two renders */
  const tanyaKini = useRef<Tanya | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const refDaftar = useRef<HTMLUListElement>(null);
  /** the store on the screen, and the number of the last list read started and shown: an answer that comes late is not shown over a newer one */
  const tokoKini = useRef(toko);
  const urutanBaca = useRef({ mulai: 0, tampil: 0 });
  const [cari, setCari] = useState("");
  /** [rev 3.49] the store's expense category names by id, read (owner only) when a 'biaya' request names one not known yet */
  const [kategori, setKategori] = useState<Record<string, string>>({});
  /** [rev 3.50] the owner's waiting purchase orders (null until read; a failed read keeps the last list) */
  const [poMenunggu, setPoMenunggu] = useState<PoRingkas[] | null>(null);
  const kategoriDiminta = useRef(new Set<string>());
  /** [rev 3.51] the slips a 'gaji' request names, by id, read (owner only) when not known yet; null: not found in this store */
  const [slipGaji, setSlipGaji] = useState<Record<string, SlipGaji | null>>({});
  const slipDiminta = useRef(new Set<string>());
  /** [rev 3.56] the customers and suppliers the requests carry by id */
  const [pihak, setPihak] = useState<Pihak>({});
  const pihakDiminta = useRef(new Set<string>());
  /** [rev 3.56] the store `daftar` was read for: right after a switch it still holds the other store's requests, and nothing is read for those */
  const tokoDaftar = useRef<string | null>(null);
  /** [rev 3.56] the stores whose catalogue copy is being read for this page */
  const katalogDibaca = useRef(new Set<string>());

  const bukaTanya = useCallback((t: Tanya | null) => { tanyaKini.current = t; setTanya(t); }, []);
  // another store: its requests are not this one's, and a decision asked for there is not taken along
  useEffect(() => {
    if (tokoKini.current === toko) return;
    tokoKini.current = toko;
    setDaftar(null);
    bukaTanya(null);
    // [rev 3.56] nor are its waiting POs, and what was said about its last decision does not stand over this store's requests
    setPoMenunggu(null);
    setPesan(null);
    setTolak(null);
    setGalatBaca(null);
  }, [toko, bukaTanya]);

  const terapkan = useCallback((baru: P[]) => {
    const kotak = document.activeElement;
    const sedangIsi = !!kotak?.matches("input, select") && !!refDaftar.current?.contains(kotak);
    setMasihAda(new Set(baru.map((p) => p.id)));
    setDaftar((lama) => (lama && (tanyaKini.current || sedangIsi) ? gabung(lama, baru) : baru));
  }, []);
  // a note goes with its request
  useEffect(() => {
    if (!daftar) return;
    setCatatan((x) => {
      const tetap = Object.entries(x).filter(([id]) => daftar.some((p) => p.id === id));
      return tetap.length === Object.keys(x).length ? x : Object.fromEntries(tetap);
    });
  }, [daftar]);

  const pemilik = tokoAktif?.peran === "pemilik";
  const muat = useCallback(async () => {
    if (!toko) return;
    const no = ++urutanBaca.current.mulai;
    // [rev 3.8] the owner also sees the kinds only the owner decides (PersetujuanMenungguPemilik)
    const h = await baca(async () => {
      const [a, b] = await Promise.all([adapter.persetujuanMenunggu(toko), pemilik ? adapter.persetujuanMenungguPemilik(toko) : Promise.resolve([])]);
      return [...b, ...a].sort((x, y) => y.dibuatPada.localeCompare(x.dibuatPada));
    });
    if (tokoKini.current !== toko) return;
    if (!h.ok) {
      if (no > urutanBaca.current.tampil) setGalatBaca(h.masukUlang ? "Masuk ulang" : h.pesan);
      // [rev 3.56] the server answered that the sign-in ended: that is not a lost connection, and the read below would end the same way
      if (h.masukUlang) { tandaiKoneksi(false); return; }
    } else if (no > urutanBaca.current.tampil) {
      urutanBaca.current.tampil = no;
      tokoDaftar.current = toko;
      setGalatBaca(null);
      terapkan(h.nilai);
    }
    // [rev 3.50] the waiting POs: the owner only (putuskan_po is the owner's); a read of its own, so a failure does not hide the requests
    if (pemilik) {
      const hp = await baca(() => adapter.poMenunggu(toko));
      if (hp.ok && tokoKini.current === toko) setPoMenunggu(hp.nilai);
    }
  }, [adapter, baca, toko, pemilik, terapkan, tandaiKoneksi]);
  useEffect(() => {
    void muat();
    const t = setInterval(() => { if (document.visibilityState === "visible") void muat(); }, 10_000);
    return () => clearInterval(t);
  }, [muat]);

  useEffect(() => {
    if (!toko || !pemilik) return;
    const baru = (daftar ?? []).filter((p) => p.jenisAksi === "biaya").map((p) => (p.rincian as Record<string, unknown> | null)?.kategori_biaya_id)
      .filter((id): id is string => typeof id === "string" && !kategoriDiminta.current.has(id));
    if (!baru.length) return;
    for (const id of baru) kategoriDiminta.current.add(id);
    // a side read, never cancelled by the next refresh (ids are unique across stores, so names are only added); when it fails the id is
    // shown in place of the name until a later refresh reads it
    adapter.kategoriBiayaToko(toko).then((k) => setKategori((x) => ({ ...x, ...Object.fromEntries(k.map((y) => [y.id, y.nama])) }))).catch(() => {
      // asked again on the next refresh
      for (const id of baru) kategoriDiminta.current.delete(id);
    });
  }, [adapter, toko, pemilik, daftar]);

  useEffect(() => {
    if (!toko || !pemilik) return;
    const baru = [...new Set((daftar ?? []).filter((p) => p.jenisAksi === "gaji").flatMap(idSlipRincian))].filter((id) => !slipDiminta.current.has(id));
    for (const id of baru) {
      slipDiminta.current.add(id);
      // a side read per slip, never cancelled by the next refresh (ids are unique across stores, and the read is of this store); when it
      // fails the slip shows "Memuat slip…" and is asked again on the next refresh
      adapter.detailSlipGaji(toko, id).then((s) => setSlipGaji((x) => ({ ...x, [id]: s }))).catch(() => { slipDiminta.current.delete(id); });
    }
  }, [adapter, toko, pemilik, daftar]);

  // [rev 3.56] whom each request is about: side reads, never cancelled by the next refresh; a failed one is asked again then
  useEffect(() => {
    if (!toko || tokoDaftar.current !== toko) return;
    const baru = new Map((daftar ?? []).flatMap((p) => pihakPermintaan(p) ?? []).filter((x) => !pihakDiminta.current.has(x.kunci)).map((x) => [x.kunci, x]));
    if (!baru.size) return;
    for (const kunci of baru.keys()) pihakDiminta.current.add(kunci);
    const catat = (kunci: string, isi: Pihak[string]) => {
      if (!isi) pihakDiminta.current.delete(kunci);
      setPihak((x) => ({ ...x, [kunci]: isi }));
    };
    const supplier = [...baru.values()].filter((x) => x.jenis === "supplier");
    for (const x of baru.values()) {
      if (x.jenis === "pelanggan") adapter.pelangganById(toko, x.id).then((o) => catat(x.kunci, o && { nama: o.nama, lewat: o.saldoLewat }), () => catat(x.kunci, null));
    }
    if (supplier.length) {
      adapter.daftarSupplier(toko, "", 1000, 0).then(
        (semua) => { for (const x of supplier) { const s = semua.find((y) => y.id === x.id); catat(x.kunci, s ? { nama: s.nama, lewat: 0 } : null); } },
        () => { for (const x of supplier) catat(x.kunci, null); },
      );
    }
  }, [adapter, toko, daftar]);

  // [rev 3.56] a phone that never opened Kasir has no catalogue copy: it is read in the background when a request names an item this device
  // does not know, and again at the next refresh while the item is still unknown
  useEffect(() => {
    if (!toko || tokoDaftar.current !== toko || katalogDibaca.current.has(toko) || !daftar?.some((p) => barangBelumDikenal(p, katalog))) return;
    katalogDibaca.current.add(toko);
    void katalog.pastikan(toko).catch(() => undefined).finally(() => { katalogDibaca.current.delete(toko); });
  }, [katalog, toko, daftar]);

  const putuskan = async ({ p, keputusan }: Tanya) => {
    if (!toko) return;
    /** [rev 3.56] the store may be changed while the decision is on its way: then the answer touches nothing on the other store's page */
    const pindah = () => tokoKini.current !== toko;
    const tutup = () => { if (tanyaKini.current?.p.id === p.id) bukaTanya(null); };
    setTolak(null);
    setPesan(null);
    setPesanPo([]);
    setSibuk(true);
    try {
      const j = await adapter.putuskanPersetujuan({ toko, kunci: kunciBaru(), permintaan_id: p.id, keputusan, cara: "ponsel", catatan: catatan[p.id]?.trim() || null });
      tandaiKoneksi(false);
      hitungUlang();
      if (pindah()) return;
      if (j.ok) {
        setPesan({ teks: hasilPutusan({ p, keputusan }), warna: "biru" });
        // decided here: the card leaves now, and a list read before the decision does not bring it back
        urutanBaca.current.tampil = urutanBaca.current.mulai;
        setDaftar((x) => x && x.filter((y) => y.id !== p.id));
      } else setTolak(j);
      tutup();
      void muat();
    } catch (e) {
      // [rev 3.56] an ended sign-in was answered by the server: nothing was decided. Any other failure leaves the outcome unknown
      const masukUlang = e instanceof GalatTransport && e.perluMasukUlang;
      tandaiKoneksi(!masukUlang);
      if (pindah()) return;
      setPesan({ teks: masukUlang ? "Masuk ulang" : "Hasil belum diketahui. Daftar dibaca ulang.", warna: "kuning" });
      tutup();
      if (!masukUlang) { hitungUlang(); void muat(); }
    } finally {
      setSibuk(false);
    }
  };
  const tutupTanya = () => {
    const hilang = tanya && !masihAda.has(tanya.p.id);
    bukaTanya(null);
    if (hilang) void muat();
  };

  if (!toko) return null;
  const bolehPutus = PERAN_PENYETUJU.has(tokoAktif?.peran ?? "");
  // [rev 3.50] (decision 365) the waiting POs, then those no longer waiting whose decision is still open in this tab (read on every render)
  const poTampil = pemilik ? (poMenunggu ?? []).filter((p) => p.tokoId === toko) : [];
  if (pemilik && saya) for (const p of poPutusTerbuka(saya.uid, toko)) if (!poTampil.some((x) => x.id === p.id)) poTampil.push(p);
  const angkaDari = (p: P) => angkaPermintaan(p, katalog, pihak);
  /** [rev 3.56] for a request already decided the refusal says how */
  const putusanLama = tolak?.kode === "PERSETUJUAN_SUDAH_DIPUTUSKAN" ? (tolak.rincian as Record<string, unknown> | null)?.keputusan : null;
  const tampil = saring(daftar ?? [], cari, (p) => [JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi, p.notaNomor, nomorRincian(p), p.nilaiBanding, ...(angkaDari(p) ?? []).map((a) => a.nilai), p.alasan, p.dimintaOlehNama, waktuTampil(p.dibuatPada)]);
  return (
    <div className="max-w-5xl">
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Persetujuan</Judul>
      {pesan ? <PesanInfo warna={pesan.warna}>{pesan.teks}</PesanInfo> : null}
      {galatBaca && galatBaca !== pesan?.teks ? <PesanInfo warna="kuning">{galatBaca}</PesanInfo> : null}
      {pesanPo.map((t) => <PesanInfo key={t}>{t}</PesanInfo>)}
      <PesanTolak jawaban={tolak} judul={putusanLama === "disetujui" || putusanLama === "ditolak" ? `Permintaan ini sudah ${putusanLama}.` : undefined} />
      {tolakPo ? <PesanTolak jawaban={tolakPo.jawaban}><div className="text-sm">PO {tolakPo.nomor}</div></PesanTolak> : null}
      {perToko.filter((x) => x.toko.id !== toko && x.jumlah > 0).map((x) => (
        <PesanInfo key={x.toko.id}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{`${x.jumlah} permintaan menunggu di ${x.toko.nama}.`}</span>
            {/* as the store select of the frame: not while a PO decision is on its way or its outcome is unknown */}
            <Tombol varian="kedua" disabled={niatTerbuka} title={niatTerbuka ? "Selesaikan pengiriman yang belum pasti dulu" : undefined} onClick={() => pilihToko(x.toko.id)}>Buka toko itu</Tombol>
          </div>
        </PesanInfo>
      ))}
      {poTampil.length ? (
        <section aria-label="PO menunggu" className="mb-4 flex flex-col gap-2">
          <h2 className="font-semibold">PO menunggu</h2>
          <ul className="flex flex-col gap-2" aria-label="Daftar PO menunggu">
            {poTampil.map((po) => (
              <li key={po.id} aria-label={`PO ${po.nomor}`} className="rounded bg-white p-3">
                <div className="flex justify-between">
                  <b>{po.supplierNama} · <Link className="text-blue-700 underline" to={`/po/${po.id}`}>{po.nomor}</Link></b>
                  <span>{rupiah(po.total)}</span>
                </div>
                <div className="text-xs text-slate-600">
                  {po.jumlahBaris} baris · {po.hargaTermasukPpn ? "harga termasuk PPN" : "harga belum termasuk PPN"}{po.catatan ? ` · ${po.catatan}` : ""}
                </div>
                <div className="text-xs text-slate-500">dari {po.dibuatOlehNama ?? "?"} · {waktuTampil(po.dibuatPada)}</div>
                <div className="mt-2">
                  <KeputusanPo toko={toko} po={po} onSelesai={(teks) => { setTolakPo(null); setPesan(null); setPesanPo((x) => [...x.filter((y) => y !== teks), teks]); hitungUlang(); void muat(); }}
                    onTolak={(j) => { setPesan(null); setPesanPo([]); setTolakPo({ nomor: po.nomor, jawaban: j }); void muat(); }} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {daftar?.length ? <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari jenis, nomor, jumlah, alasan, peminta" hasil={{ tampil: tampil.length, total: daftar.length }} /> : null}
      {daftar?.length === 0 ? <p className="text-slate-400">Tidak ada permintaan</p> : null}
      {!!daftar?.length && !tampil.length ? <TidakCocok onHapus={() => setCari("")} /> : null}
      <ul ref={refDaftar} className="flex flex-col gap-2" aria-label="Permintaan persetujuan">
        {tampil.map((p) => {
          const angka = angkaDari(p);
          const ditanya = tanya?.p.id === p.id;
          const hilang = !masihAda.has(p.id) && !ditanya;
          return (
          <li key={p.id} className="rounded bg-white p-3">
            <div className="flex justify-between">
              <b>{JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi}{p.notaNomor ? ` · ${p.notaNomor}` : ""}</b>
              {/* the kinds with a list of figures name this amount there: alone it reads as the discount, when it is the nota's total */}
              <span>{!angka && p.nilaiBanding !== null ? rupiah(p.nilaiBanding) : ""}</span>
            </div>
            <div className="text-sm">{p.alasan}</div>
            <RincianPermintaan p={p} angka={angka} kategori={kategori} slip={slipGaji} />
            <div className="text-xs text-slate-500">dari {p.dimintaOlehNama ?? "?"} · {waktuTampil(p.dibuatPada)} · berlaku s.d. {waktuTampil(p.kedaluwarsaPada)}</div>
            {bolehPutus && p.dimintaOleh !== saya?.uid ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {hilang ? <p className="w-full text-sm font-semibold text-amber-900">{TEKS_HILANG}</p> : null}
                <input aria-label="Catatan" placeholder="Catatan" className="rounded border px-2 py-1 text-sm" value={catatan[p.id] ?? ""} disabled={ditanya}
                  onChange={(e) => { const teks = e.target.value; setCatatan((x) => ({ ...x, [p.id]: teks })); }} />
                <Tombol disabled={tanya !== null || hilang} onClick={() => bukaTanya({ p, keputusan: "disetujui" })}>Setujui</Tombol>
                <Tombol varian="bahaya" disabled={tanya !== null || hilang} onClick={() => bukaTanya({ p, keputusan: "ditolak" })}>Tolak</Tombol>
              </div>
            ) : (
              <div className="mt-2">
                {pin === p.id ? <FormPin toko={toko} permintaanId={p.id} jenisAksi={p.jenisAksi} onSelesai={() => { setPin(null); hitungUlang(); void muat(); }} />
                  : <Tombol varian="kedua" onClick={() => setPin(p.id)}>Putuskan dengan PIN</Tombol>}
              </div>
            )}
          </li>
          );
        })}
      </ul>
      {tanya ? (
        <Konfirmasi judul={tanya.keputusan === "disetujui" ? "Setujui permintaan ini?" : "Tolak permintaan ini?"} ya={tanya.keputusan === "disetujui" ? "Ya, setujui" : "Ya, tolak"}
          bahaya={tanya.keputusan === "ditolak"} nonaktif={sibuk} yaNonaktif={!masihAda.has(tanya.p.id)} onYa={() => void putuskan(tanya)} onBatal={tutupTanya}>
          <p>{ringkasPermintaan(tanya.p, angkaDari(tanya.p))}</p>
          {catatan[tanya.p.id]?.trim() ? <p>Catatan: {catatan[tanya.p.id]!.trim()}</p> : null}
          {/* while the decision is on its way the request may leave the list because of this very decision */}
          {!sibuk && !masihAda.has(tanya.p.id) ? <PesanInfo warna="kuning">{TEKS_HILANG}</PesanInfo> : null}
        </Konfirmasi>
      ) : null}
    </div>
  );
}
