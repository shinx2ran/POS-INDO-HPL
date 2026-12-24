// Utang supplier (4.8): debt and credit per supplier of this store, one supplier's bills with what is
// left, a payment allocated over chosen bills (bayar_supplier, from the drawer or the bank; a kasir_senior
// with the owner's approval), the owner's credit move from a reversed bill to an owed one, and the list of
// payments with the owner's Batalkan (batalkan_pembayaran_supplier). When the money of a payment has since
// moved (PEMBAYARAN_SUDAH_DIPINDAH) the owner says where to take it back from (tarik), starting from the
// proposal of usulTarik. [rev 3.8] (decision 225) The proposal and the bills the owner may add are read with
// TagihanSupplierSemua, settled bills included: a bill the money moved to may be paid off (a Koreksi replacement),
// and the open-bills read alone would leave the whole payment on the reversed bill, which the database refuses.
// [rev 3.13 re-check] (decision 281) One request key per intent (useNiat, storage name `utang`): the payment, the credit move and the
// reversal each keep their key after a refusal (also the reversal's second send with the tarik, under the approval it already has) and
// end it at ok. When the outcome is unknown the request is FROZEN with its key: the form, the supplier list and the store select are
// locked; only "Kirim ulang" (the same request) or "Periksa" (what the database stored) is possible. It comes back frozen after leaving
// the screen (the form as it was sent is kept in the intent's display copy), and an ok that landed meanwhile is shown once on return.
import type { Aksi, DataBayarSupplier, Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PembayaranSupplierBaris, SaldoSupplier, TagihanSupplier } from "../data/jenis.ts";
import { jawabanLokal } from "../data/kirim.ts";
import { labelTempat } from "../data/label-laporan.ts";
import { dokTagihan, usulTarik } from "../data/pembelian.ts";
import { bidangTanggal, saring } from "../data/saring.ts";
import { rupiah, tanggalTampil, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { BannerBelumPasti, DaftarPeringatan, GerbangPembelian, geserHari, periksaNiat, statusTagihan } from "../komponen/beli.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { adaUangSalah, fokusUangSalah, InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

export function HalUtangSupplier() {
  return <GerbangPembelian><IsiUtang /></GerbangPembelian>;
}

type BarisTarik = ReturnType<typeof usulTarik>[number];
type M = Record<string, unknown>;
type Kredit = { dari: string; ke: string; jumlah: number };
const KREDIT_KOSONG: Kredit = { dari: "", ke: "", jumlah: 0 };

/** The intents of this screen: a payment, a credit move (both bayar_supplier) and the reversal of a payment. */
type Nama = "bayar" | "kredit" | "batal";
const NAMA_NIAT: readonly Nama[] = ["bayar", "kredit", "batal"];
const AKSI_NIAT: Record<Nama, Aksi> = { bayar: "bayar_supplier", kredit: "bayar_supplier", batal: "batalkan_pembayaran_supplier" };
const SEBUTAN: Record<Nama, string> = { bayar: "pembayaran", kredit: "pemakaian kredit", batal: "pembatalan pembayaran" };
/** The display copy kept with an intent: the banner's label, what the answer's text needs, and the form as it was sent. */
interface Tampil {
  label: string;
  supplierId: string;
  /** [rev 3.56] the supplier's name, for a refusal told after the screen was left */
  supplier?: string;
  jumlah: number;
  tempat?: Tempat;
  /** a payment the owner approved for a kasir_senior (its answer text is the shorter one) */
  senior?: boolean;
  /** the bill a credit was used for */
  keNomor?: string;
  isi?: Record<string, number>;
  referensi?: string;
  catatan?: string;
  kredit?: Kredit;
}
/** [rev 3.49] (decision 342) 'kas': the office cash, for the owner and the admin (a senior's choice is refused PERAN_TIDAK_BOLEH) */
type Tempat = "laci" | "rekening" | "kas";
type Batal = { p: PembayaranSupplierBaris; alasan: string; tahap: "alasan" | "minta" | "tarik" | "kirim"; pid: string | null; tarik: BarisTarik[]; semua: TagihanSupplier[] };

/** The text of an ok answer, from what was sent (also an answer that arrived while the screen was closed). */
function teksHasil(nama: Nama, t: Tampil, jawaban: Jawaban): string {
  if (nama === "kredit") return `Kredit ${rupiah(t.jumlah)} dipakai untuk ${t.keNomor ?? ""}`;
  if (nama === "batal") return `Pembayaran ${rupiah(t.jumlah)} dibatalkan${t.tempat === "laci" ? "; uang kembali ke laci" : t.tempat === "kas" ? "; uang kembali ke kas kantor" : ""}`;
  if (t.senior) return `Pembayaran ${rupiah(t.jumlah)} tercatat`;
  const d = jawaban.data as DataBayarSupplier;
  return `Pembayaran ${rupiah(t.jumlah)} tercatat (${labelTempat(t.tempat ?? "rekening").toLowerCase()}). ${d.tagihan.filter((x) => x.sisa_sesudah === 0).length} tagihan lunas.`;
}

/** [rev 3.47] (decision 330) The place an admin's NEW payment is built with: never the drawer (only the resend of a restored request sends it).
 *  [rev 3.49] (decision 342) The office cash stays the office cash. */
export function tempatBayarBaru(tempat: Tempat, admin: boolean): Tempat {
  return admin && tempat === "laci" ? "rekening" : tempat;
}

function IsiUtang() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  const niat = useNiat(toko, { simpan: "utang", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const pemilik = tokoAktif!.peran === "pemilik";
  // [rev 3.47] (decision 330) the admin is the non-owner path too (the owner's approval first), and never pays from the drawer
  const admin = tokoAktif!.peran === "admin";
  const senior = tokoAktif!.peran === "kasir_senior" || admin;
  const hari = tanggalWib(new Date());
  // a request restored frozen (this screen was left and opened again) shows its supplier and form, locked, as it was sent
  const [pulih] = useState<Tampil | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? ((niat.tampilnya(n) as Tampil | undefined) ?? null) : null;
  });
  const [saldo, setSaldo] = useState<SaldoSupplier[] | null>(null);
  const [pilih, setPilih] = useState<string>(pulih?.supplierId ?? "");
  const [tagihan, setTagihan] = useState<TagihanSupplier[]>([]);
  const [bayarList, setBayarList] = useState<PembayaranSupplierBaris[]>([]);
  // [rev 3.56] the bills and payments on screen are always the chosen supplier's: an answer for another supplier, or an older read of this
  // one, is dropped, and `muat` says whether the chosen supplier's rows are on screen yet
  const dipilih = useRef(pilih);
  const bacaKe = useRef(0);
  const [muat, setMuat] = useState<"memuat" | "siap" | "gagal">("memuat");
  const [isi, setIsi] = useState<Record<string, number>>(pulih?.isi ?? {});
  // a restored request shows the place it was sent with (also "laci" for a member who became admin since: the resend sends the stored payload)
  const [tempat, setTempat] = useState<Tempat>(pulih?.tempat ?? "rekening");
  // [rev 3.49] (decision 342) the office cash is offered to the owner and the admin only
  const bolehKas = pemilik || admin;
  const [referensi, setReferensi] = useState(pulih?.referensi ?? "");
  const [catatan, setCatatan] = useState(pulih?.catatan ?? "");
  const [kredit, setKredit] = useState<Kredit>(pulih?.kredit ?? KREDIT_KOSONG);
  const [cari, setCari] = useState("");
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<{ teks: string; peringatan: Jawaban["peringatan"] } | null>(null);
  const [minta, setMinta] = useState<Record<string, unknown> | null>(null);
  const [batal, setBatal] = useState<Batal | null>(null);
  /** [rev 3.56] counts the presses that start or drop a cancellation (Batalkan on a payment, another supplier opened): a read for the tarik form
   *  that comes back after a newer press is dropped, so it never replaces the form that was last asked for */
  const tekanBatal = useRef(0);
  /** The request whose outcome is unknown, if any: while there is one the form and the supplier list are locked and nothing else may be sent. */
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunciForm = beku !== null || niat.sibuk;
  // [rev 3.47] a restored "laci" ends with its request, whatever the outcome (ok, refused, or settled by Periksa): an admin's form is back on
  // the bank account, its only place
  useEffect(() => {
    if (beku === null && admin) setTempat((t) => (t === "laci" ? "rekening" : t));
  }, [beku, admin]);

  const muatSaldo = useCallback(async () => {
    const h = await baca(() => adapter.saldoSupplier(toko));
    if (h.ok) setSaldo(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko]);
  const muatSupplier = useCallback(async (sid: string) => {
    if (!sid || sid !== dipilih.current) return;
    const ke = ++bacaKe.current;
    const h = await baca(() => Promise.all([adapter.tagihanSupplier(toko, sid), adapter.daftarPembayaranSupplier(toko, geserHari(hari, -365))]));
    if (ke !== bacaKe.current || sid !== dipilih.current) return;
    if (!h.ok) { setMuat((m) => (m === "siap" ? m : "gagal")); return setPesan(h.pesan); }
    setTagihan(h.nilai[0]);
    setBayarList(h.nilai[1].filter((p) => p.supplierId === sid));
    setMuat("siap");
  }, [adapter, baca, toko, hari]);
  useEffect(() => { void muatSaldo(); }, [muatSaldo]);
  useEffect(() => { void muatSupplier(pilih); }, [muatSupplier, pilih]);

  const segarkan = () => { void muatSaldo(); void muatSupplier(pilih); };
  const owed = tagihan.filter((t) => !t.dibalik && t.sisa > 0);
  const lebih = tagihan.filter((t) => t.sisa < 0);
  const alokasi = owed.filter((t) => (isi[t.tagihanId] ?? 0) > 0).map((t) => ({ ...dokTagihan(t), jumlah: isi[t.tagihanId]! }));
  const jumlah = alokasi.reduce((a, x) => a + x.jumlah, 0);
  const dibalikIds = useMemo(() => new Set(bayarList.filter((p) => p.jenis === "pembalikan").map((p) => p.membalikPembayaranId)), [bayarList]);

  /** Show the ok answer of a request (also one that landed while this screen was closed). */
  const tampilkanHasil = (nama: Nama, jawaban: Jawaban, t: Tampil | undefined) => {
    setHasil({ teks: t ? teksHasil(nama, t, jawaban) : "Tercatat", peringatan: jawaban.peringatan });
    if (nama === "batal") setBatal(null);
    else {
      if (admin) setTempat((x) => (x === "laci" ? "rekening" : x));   // an admin never pays from the drawer: a restored "laci" ends with its request
      setIsi({});
      setReferensi("");
      setCatatan("");
      setKredit(KREDIT_KOSONG);
    }
    segarkan();
  };
  /** The request is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (nama: Nama, jawaban: Jawaban) => {
    const t = niat.tampilnya(nama) as Tampil | undefined;
    niat.selesai(nama);
    tampilkanHasil(nama, jawaban, t);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    for (const nama of NAMA_NIAT) {
      const x = niat.hasilTertunda(nama);
      if (!x) continue;
      niat.buangHasilTertunda(nama);
      if (x.tolak) {
        setTolak(x.jawaban as Jawaban);
        setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as Tampil | undefined)?.label, (x.tampil as Tampil | undefined)?.supplier));
        continue;
      }
      tampilkanHasil(nama, x.jawaban as Jawaban, x.tampil as Tampil | undefined);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A refusal of the reversal: the money of the payment has moved (the owner says where to take it back from), or the plain refusal. */
  const tolakBatal = async (jawaban: Jawaban, b: Batal | null) => {
    if (jawaban.kode === "PEMBAYARAN_SUDAH_DIPINDAH" && b) {
      const pid = String(niat.tertahan("batal")?.muatan.persetujuan_id ?? "");
      const dipindah = ((jawaban.rincian?.tagihan ?? []) as { id: string; dipindah_ke: string[] }[]);
      const ke = tekanBatal.current;
      const s = await baca(() => adapter.tagihanSupplierSemua(toko, b.p.supplierId));
      // [rev 3.56] another supplier was opened while the bills were being read (this form does not belong under that supplier's heading), or
      // Batalkan was pressed again, for this payment or another
      if (ke !== tekanBatal.current || b.p.supplierId !== dipilih.current) return;
      const semua = s.ok ? s.nilai : tagihan;
      if (!s.ok) setPesan(s.pesan);
      setBatal({ ...b, tahap: "tarik", pid, tarik: usulTarik(b.p, dipindah, semua), semua });
      setTolak(jawaban);
    } else { setTolak(jawaban); setBatal(b?.tahap === "tarik" ? b : null); }
  };
  const urus = async (nama: Nama, h: HasilTulis<M>, b: Batal | null = null) => {
    if (h.jenis === "ok") selesai(nama, h.jawaban);
    else if (h.jenis === "tolak") { if (nama === "batal") await tolakBatal(h.jawaban, b); else setTolak(h.jawaban); }
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    else if (h.jenis === "sibuk" && b) setBatal(b);
    // "tertunda": the screen was left before the ok landed; the result is shown once when it is opened again (nothing here)
    // "periksa": the request is frozen; the banner offers the same request again
  };

  /** The form as it is now, kept with the intent (a screen opened again shows it, locked, when the outcome is unknown). */
  const salinan = (label: string, lain: Partial<Tampil>): Tampil => ({ label, supplierId: pilih, supplier: sup?.supplierNama, jumlah, tempat, isi, referensi, catatan, kredit, ...lain });

  const kirimBayar = async (nama: "bayar" | "kredit", m: M, tampil: Tampil) => {
    setTolak(null);
    setPesan(null);
    await urus(nama, await niat.tulis(nama, "bayar_supplier", m, tampil));
  };

  const bayar = () => {
    if (niat.tertutup("bayar")) return;   // [rev 3.56] a press right after the ok, while the old form is still there, is not a second payment
    setPesan(null);
    setHasil(null);
    if (jumlah <= 0) return setPesan("Isi jumlah yang dibayar pada tagihan");
    const m = { versi: 1, supplier_id: pilih, tempat: tempatBayarBaru(tempat, admin), jumlah, referensi: referensi.trim() || null, catatan: catatan.trim() || null, alokasi, kredit: null };
    // [rev 3.56] an unreadable amount is refused before the owner is asked (the same rule as Pembelian baru)
    if (senior && adaUangSalah()) {
      fokusUangSalah();
      return setTolak(jawabanLokal("bayar_supplier", "", "MUATAN_TIDAK_VALID", { kolom: "uang", lokal: true }));
    }
    if (senior) { const { versi: _v, ...r } = m; setMinta(r); return; }
    void kirimBayar("bayar", m, salinan(`Pembayaran ${rupiah(jumlah)}`, {}));
  };

  const pindahKredit = () => {
    if (niat.tertutup("kredit")) return;
    setPesan(null);
    setHasil(null);
    const dari = tagihan.find((t) => t.tagihanId === kredit.dari);
    const ke = tagihan.find((t) => t.tagihanId === kredit.ke);
    if (!dari || !ke || kredit.jumlah <= 0) return setPesan("Pilih kredit, tagihan, dan jumlah");
    void kirimBayar("kredit", { versi: 1, supplier_id: pilih, tempat: "rekening", jumlah: 0, alokasi: [], kredit: [{ dari: dokTagihan(dari), ke: dokTagihan(ke), jumlah: kredit.jumlah }] },
      salinan(`Pemakaian kredit ${rupiah(kredit.jumlah)} untuk ${ke.nomor}`, { jumlah: kredit.jumlah, keNomor: ke.nomor }));
  };

  /** A reversal restored frozen after leaving the screen has no `batal` state: rebuild its row from the payment list and the kept request, so a PEMBAYARAN_SUDAH_DIPINDAH refusal can open the tarik form. */
  const barisBatalTertahan = (): Batal | null => {
    const m = niat.tertahan("batal")?.muatan;
    const p = bayarList.find((x) => x.id === m?.pembayaran_supplier_id);
    if (!m || !p) return null;
    return { p, alasan: String(m.alasan ?? ""), tahap: "kirim", pid: typeof m.persetujuan_id === "string" ? m.persetujuan_id : null, tarik: [], semua: [] };
  };

  const kirimBatal = async (b: Batal, pid: string, tarik: BarisTarik[] | null) => {
    if (niat.tertutup("batal")) return;
    setPesan(null);
    // [rev 3.56] an unreadable amount is refused while the tarik form is still on show: hiding it first would lose the text, and the form would
    // come back with the app's own figure
    if (tarik && adaUangSalah()) {
      fokusUangSalah();
      return setTolak(jawabanLokal("batalkan_pembayaran_supplier", "", "MUATAN_TIDAK_VALID", { kolom: "uang", lokal: true }));
    }
    setTolak(null);
    // the approval dialog and the tarik form give way to the banner while the request is on its way or frozen
    setBatal({ ...b, tahap: "kirim" });
    const tampil: Tampil = { label: `Pembatalan pembayaran ${rupiah(b.p.jumlah)}`, supplierId: b.p.supplierId, supplier: sup?.supplierNama, jumlah: b.p.jumlah, tempat: b.p.tempat };
    await urus("batal", await niat.tulis("batal", "batalkan_pembayaran_supplier", {
      versi: 1, pembayaran_supplier_id: b.p.id, alasan: b.alasan.trim(), persetujuan_id: pid,
      ...(tarik ? { tarik: tarik.filter((t) => t.jumlah > 0).map((t) => ({ ...dokTagihan(t), jumlah: t.jumlah })) } : {}),
    }, tampil), b);
  };

  const ulangKirim = async () => {
    if (!beku) return;
    setPesan(null);
    setTolak(null);
    await urus(beku, await niat.ulang(beku, AKSI_NIAT[beku]), beku === "batal" ? (batal ?? barisBatalTertahan()) : null);
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    if (!beku) return;
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, beku);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(beku, j);
  };

  const sup = saldo?.find((s) => s.supplierId === pilih);
  const tampilSaldo = saring(saldo ?? [], cari, (x) => [x.supplierNama, x.utang, x.kredit || null, x.lewat || null, x.jumlahTagihan, ...bidangTanggal(x.jatuhTempoTerdekat)]);
  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul>Utang supplier</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {hasil ? <div><PesanInfo warna="hijau">{hasil.teks}</PesanInfo><DaftarPeringatan peringatan={hasil.peringatan} /></div> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(beku) as Tampil | undefined)?.label} sebutan={SEBUTAN[beku]} sibuk={niat.sibuk}
          onUlang={() => void ulangKirim()} onPeriksa={() => void periksa()} />
      ) : null}
      {/* [rev 3.56] a refusal that landed while this screen was closed: no supplier is open yet, so it stands above the list */}
      {pilih ? null : <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>}
      {saldo?.length ? <SaringDaftar nilai={cari} ubah={setCari} placeholder="Cari supplier, jumlah, jatuh tempo" hasil={{ tampil: tampilSaldo.length, total: saldo.length }} /> : null}
      <table className="w-full bg-white text-sm" aria-label="Saldo supplier">
        <thead><tr className="border-b text-left"><th className="p-1">Supplier</th><th className="text-right">Utang</th><th className="text-right">Kredit</th><th className="text-right">Lewat jatuh tempo</th><th>Tagihan</th><th>Jatuh tempo terdekat</th><th /></tr></thead>
        <tbody>
          {tampilSaldo.map((s) => (
            <tr key={s.supplierId} className={`border-b ${s.supplierId === pilih ? "bg-blue-50" : ""}`}>
              <td className="p-1">{s.supplierNama}</td>
              <td className="text-right" data-testid={`utang-${s.supplierNama}`}>{rupiah(s.utang)}</td>
              <td className="text-right">{s.kredit ? rupiah(s.kredit) : ""}</td>
              <td className="text-right">{s.lewat ? rupiah(s.lewat) : ""}</td>
              <td>{s.jumlahTagihan}</td>
              <td>{tanggalTampil(s.jatuhTempoTerdekat)}</td>
              <td><Tombol varian="kedua" aria-label={`Buka ${s.supplierNama}`} disabled={kunciForm} onClick={() => {
                setHasil(null);
                setTolak(null);
                setPesan(null);
                // another supplier starts an empty form with no row of the previous one; the one already open keeps what was typed and is read again
                if (s.supplierId !== pilih) {
                  dipilih.current = s.supplierId;
                  setIsi({});
                  setKredit(KREDIT_KOSONG);
                  setTagihan([]);
                  setBayarList([]);
                  tekanBatal.current++;
                  setBatal(null);
                  setMuat("memuat");
                  setPilih(s.supplierId);
                } else {
                  setMuat((m) => (m === "gagal" ? "memuat" : m));
                  void muatSupplier(s.supplierId);
                }
              }}>Buka</Tombol></td>
            </tr>
          ))}
        </tbody>
      </table>
      {saldo?.length === 0 ? <p className="text-slate-400">Tidak ada utang supplier</p> : null}
      {!!saldo?.length && !tampilSaldo.length ? <TidakCocok onHapus={() => setCari("")} /> : null}

      {pilih ? (
        <section aria-label="Tagihan supplier" className="rounded bg-white p-3 text-sm">
          <fieldset disabled={kunciForm} className="flex flex-col gap-2">
            <h2 className="font-semibold">Tagihan {sup?.supplierNama ?? tagihan[0]?.supplierNama ?? ""}</h2>
            <table className="w-full" aria-label="Tagihan">
              <thead><tr className="border-b text-left"><th>Nomor</th><th>Tanggal</th><th>Jatuh tempo</th><th className="text-right">Total</th><th className="text-right">Dibayar</th><th className="text-right">Sisa</th><th>Status</th><th>Bayar</th></tr></thead>
              <tbody>
                {tagihan.map((t) => (
                  <tr key={t.tagihanId} className="border-b">
                    <td>{t.jenis === "ongkir" ? "Ongkir " : ""}{t.nomor}</td>
                    <td>{tanggalTampil(t.tanggalDokumen)}</td>
                    <td>{tanggalTampil(t.jatuhTempo)}{t.lewat ? ` (lewat ${t.umurHari ?? ""} hari)` : ""}</td>
                    <td className="text-right">{rupiah(t.total)}</td>
                    <td className="text-right">{rupiah(t.dibayar)}</td>
                    <td className="text-right" data-testid={`sisa-${t.nomor}`}>{rupiah(t.sisa)}</td>
                    <td>{statusTagihan(t)}</td>
                    <td className="w-40">{!t.dibalik && t.sisa > 0 ? <InputUang id={`bayar-${t.tagihanId}`} label={`Bayar ${t.nomor}`} nilai={isi[t.tagihanId] ?? 0} ubah={(n) => setIsi({ ...isi, [t.tagihanId]: n })} /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {owed.length ? (
              <div className="flex flex-wrap items-end gap-2">
                <Tombol varian="kedua" onClick={() => setIsi(Object.fromEntries(owed.map((t) => [t.tagihanId, t.sisa])))}>Isi semua sisa</Tombol>
                <label className="flex flex-col">Dari
                  <select aria-label="Bayar dari" className="rounded border px-2 py-1" value={tempat} onChange={(e) => setTempat(e.target.value as Tempat)}>
                    <option value="rekening">Rekening bank</option>{bolehKas || tempat === "kas" ? <option value="kas">Kas kantor</option> : null}
                    {admin && !(beku !== null && tempat === "laci") ? null : <option value="laci">Laci kasir (sesi hari ini)</option>}
                  </select>
                </label>
                <label className="flex flex-col">Referensi<input aria-label="Referensi pembayaran" maxLength={100} className="rounded border px-2 py-1" value={referensi} onChange={(e) => setReferensi(e.target.value)} /></label>
                <label className="flex flex-col">Catatan<input aria-label="Catatan pembayaran" maxLength={200} className="rounded border px-2 py-1" value={catatan} onChange={(e) => setCatatan(e.target.value)} /></label>
                <Tombol disabled={jumlah <= 0} onClick={bayar}>{senior ? "Minta persetujuan & bayar" : "Bayar"} {rupiah(jumlah)}</Tombol>
              </div>
            ) : <p className="text-slate-500">{muat === "siap" ? "Tidak ada tagihan yang belum lunas." : muat === "gagal" ? "Tagihan belum terbaca. Tekan Buka lagi." : "Memuat…"}</p>}
            {pemilik && lebih.length && owed.length ? (
              <div className="flex flex-wrap items-end gap-2 border-t pt-2">
                <label className="flex flex-col">Pakai kredit dari
                  <select aria-label="Kredit dari" className="rounded border px-2 py-1" value={kredit.dari} onChange={(e) => { const t = lebih.find((x) => x.tagihanId === e.target.value); setKredit({ ...kredit, dari: e.target.value, jumlah: t ? -t.sisa : 0 }); }}>
                    <option value="">– pilih –</option>
                    {lebih.map((t) => <option key={t.tagihanId} value={t.tagihanId}>{t.nomor} ({rupiah(-t.sisa)})</option>)}
                  </select>
                </label>
                <label className="flex flex-col">untuk tagihan
                  <select aria-label="Kredit ke" className="rounded border px-2 py-1" value={kredit.ke} onChange={(e) => setKredit({ ...kredit, ke: e.target.value })}>
                    <option value="">– pilih –</option>
                    {owed.map((t) => <option key={t.tagihanId} value={t.tagihanId}>{t.nomor} (sisa {rupiah(t.sisa)})</option>)}
                  </select>
                </label>
                <InputUang id="jumlah-kredit" label="Jumlah kredit" nilai={kredit.jumlah} ubah={(n) => setKredit({ ...kredit, jumlah: n })} />
                <Tombol varian="kedua" onClick={pindahKredit}>Pakai kredit</Tombol>
              </div>
            ) : null}
            <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>

            <h2 className="mt-3 font-semibold">Pembayaran (12 bulan terakhir)</h2>
            <table className="w-full" aria-label="Pembayaran supplier">
              <thead><tr className="border-b text-left"><th>Waktu</th><th>Jenis</th><th>Dari</th><th className="text-right">Jumlah</th><th>Referensi</th><th>Untuk</th><th /></tr></thead>
              <tbody>
                {bayarList.map((p) => (
                  <tr key={p.id} className="border-b">
                    <td>{waktuTampil(p.waktu)}</td>
                    <td>{p.jenis === "bayar" ? "Bayar" : `Pembatalan${p.alasan ? `: ${p.alasan}` : ""}`}</td>
                    <td>{labelTempat(p.tempat)}</td>
                    <td className="text-right">{rupiah(p.jumlah)}</td>
                    <td>{p.referensi ?? ""}</td>
                    <td className="text-xs">{p.alokasi.map((a) => `${tagihan.find((t) => t.tagihanId === (a.pembelianId ?? a.pembagianOngkirId))?.nomor ?? "?"}: ${rupiah(a.jumlah)}`).join("; ")}</td>
                    <td>{pemilik && p.jenis === "bayar" && !dibalikIds.has(p.id) ? <Tombol varian="bahaya" onClick={() => { tekanBatal.current++; setTolak(null); setHasil(null); setBatal({ p, alasan: "", tahap: "alasan", pid: null, tarik: [], semua: [] }); }}>Batalkan</Tombol> : dibalikIds.has(p.id) ? "Dibatalkan" : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </fieldset>
        </section>
      ) : null}

      {batal?.tahap === "alasan" ? (
        <section aria-label="Batalkan pembayaran" className="flex items-end gap-2 rounded bg-white p-3 text-sm">
          <label className="flex flex-col">Alasan membatalkan pembayaran {rupiah(batal.p.jumlah)}<input aria-label="Alasan batal pembayaran" maxLength={200} className="rounded border px-2 py-1" value={batal.alasan} onChange={(e) => setBatal({ ...batal, alasan: e.target.value })} /></label>
          <Tombol varian="bahaya" disabled={!batal.alasan.trim()} onClick={() => setBatal({ ...batal, tahap: "minta" })}>Batalkan pembayaran</Tombol>
          <Tombol varian="kedua" onClick={() => setBatal(null)}>Tutup</Tombol>
        </section>
      ) : null}
      {batal?.tahap === "minta" ? (
        <DialogPersetujuan toko={toko} jenisAksi="batalkan_pembayaran_supplier" rujukanId={batal.p.id} rincian={{ jumlah: batal.p.jumlah, tempat: batal.p.tempat }}
          alasanAwal={batal.alasan} keterangan={`${batal.p.supplierNama} · Pembayaran ${rupiah(batal.p.jumlah)} ${tanggalTampil(batal.p.tanggal)}`} onTutup={() => setBatal({ ...batal, tahap: "alasan" })}
          onDisetujui={(pid) => void kirimBatal(batal, pid, null)} />
      ) : null}
      {batal?.tahap === "tarik" ? (
        <section aria-label="Tarik pembayaran" className="flex flex-col gap-2 rounded border border-amber-300 bg-amber-50 p-3 text-sm">
          <p>Uang pembayaran ini sudah dipindah. Tentukan dari tagihan mana {rupiah(batal.p.jumlah)} ditarik kembali (jumlahnya harus sama):</p>
          {batal.tarik.map((t, i) => (
            <div key={t.tagihanId} className="w-64"><InputUang id={`tarik-${t.tagihanId}`} label={`Tarik dari ${t.nomor}${t.dibalik ? " (dibalik)" : ""}`} nilai={t.jumlah} disabled={kunciForm}
              ubah={(n) => setBatal({ ...batal, tarik: batal.tarik.map((x, k) => (k === i ? { ...x, jumlah: n } : x)) })} /></div>
          ))}
          {(() => {
            // any other bill of the supplier that holds money (paid, or a reversed bill's credit) can be added
            const lain = batal.semua.filter((t) => !batal.tarik.some((x) => x.tagihanId === t.tagihanId) && (t.dibalik ? t.sisa < 0 : t.dibayar > 0));
            return lain.length ? (
              <label className="flex w-96 flex-col">Tambah tagihan
                <select aria-label="Tambah tagihan tarik" className="rounded border px-2 py-1" value="" disabled={kunciForm}
                  onChange={(e) => { const t = lain.find((x) => x.tagihanId === e.target.value); if (t) setBatal({ ...batal, tarik: [...batal.tarik,
                    { tagihanId: t.tagihanId, pembelianId: t.pembelianId, pembagianOngkirId: t.pembagianOngkirId, nomor: t.nomor, dibalik: t.dibalik, jumlah: 0 }] }); }}>
                  <option value="">– pilih –</option>
                  {lain.map((t) => <option key={t.tagihanId} value={t.tagihanId}>{t.jenis === "ongkir" ? "Ongkir " : ""}{t.nomor} ({t.dibalik ? `kredit ${rupiah(-t.sisa)}` : `dibayar ${rupiah(t.dibayar)}`})</option>)}
                </select>
              </label>
            ) : null;
          })()}
          <p>Jumlah ditarik: {rupiah(batal.tarik.reduce((a, x) => a + x.jumlah, 0))}</p>
          <div className="flex gap-2">
            <Tombol varian="bahaya" disabled={kunciForm} onClick={() => void kirimBatal(batal, batal.pid!, batal.tarik)}>Batalkan dengan tarik ini</Tombol>
            <Tombol varian="kedua" onClick={() => setBatal(null)}>Tutup</Tombol>
          </div>
        </section>
      ) : null}
      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="bayar_supplier" rincian={minta} alasanAwal={admin ? "Bayar supplier oleh admin" : "Bayar supplier oleh kasir senior"} keterangan={`${sup?.supplierNama ?? ""} · ${rupiah(jumlah)}`}
          onTutup={() => setMinta(null)} onDisetujui={(pid) => { const r = minta; setMinta(null); void kirimBayar("bayar", { versi: 1, ...r, persetujuan_id: pid }, salinan(`Pembayaran ${rupiah(jumlah)}`, { senior: true })); }} />
      ) : null}
    </div>
  );
}
