// Kas harian (cash drawer): open the day's session with the opening float, record cash in and out,
// deposit to the bank, close with the counted cash and print the closing summary. The drawer belongs
// to the store in the top bar only: nothing here can touch the other store's cash. The screen is keyed by store (a switch
// reopens it empty), and the top bar does not allow a switch while an entry is frozen or on its way (komponen/niat.ts).
// One request key per entry (useNiat): kept after a refusal (the form may be edited and sent again, also with the approval
// the database asked for), ended at ok. When the outcome is unknown the entry is FROZEN with its key: the form cannot be
// edited or closed; only "Kirim ulang" (the same request) or "Periksa" (what the database stored) is possible.
// [rev 3.56] Once Periksa found nothing recorded, "Buang catatan ini" may drop it. A frozen entry typed for another drawer than the one open now
// says so: its payload names no drawer (but for the count), so it would be booked in the drawer of now. (k7C-2) "Bila belum tercatat": a first
// try that did land stands in the earlier drawer, and Kirim ulang then only repeats the database's stored answer.
// The entry survives leaving the screen (useNiat `simpan`, as Penyesuaian does): it comes back frozen with the same key and
// its form (which form, the amount, the note, the kind, the reference: kept in the intent's display copy `Tampil`), and the
// top bar locks the store again. An ok that landed while the screen was closed is shown once when it is opened (decision 281).
// [rev 3.49] (decision 348) "Pindah ke kas kantor": a kasir, kasir_senior or the owner moves cash from the open drawer to the office cash
// (pindah_uang dari 'laci' ke 'kas'). A cashier's transfer above batas_kas_keluar_bebas is refused with MUATAN_TIDAK_VALID
// {kolom: 'persetujuan_id'}; the screen then asks the owner's approval of kind 'pindah_uang' (rincian = the payload without versi) and sends
// that same payload with the approved persetujuan_id under the same key (the Biaya screen's flow). The owner never needs one.
import { type Aksi, type DataBukaSesiKas, type Jawaban, panjangCatatan } from "@pos/kontrak";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { KeadaanLaci, MutasiLaci, SesiKas } from "../data/jenis.ts";
import { perluPersetujuanBiaya } from "../data/biaya.ts";
import { type FormUangPemilik, formUangPemilikKosong, JENIS_PAJAK, JENIS_UANG_PEMILIK, type JenisUangPemilik, muatanUangPemilik, type Pinjaman, SUMBER_KAS_MASUK } from "../data/keuangan.ts";
import { saring } from "../data/saring.ts";
import { type KelompokKas as Kelompok, kelompokJenisKas as kelompokJenis, labelJenisKas } from "../data/sesi-kas.ts";
import { angka, rupiah, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { DaftarPeringatan } from "../komponen/beli.tsx";
import { bolehSemuaNota } from "../komponen/Kerangka.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useAdaNiatTerbuka, useNiat } from "../komponen/niat.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { AngkaUtama, Bantuan, BarisRincian, ChipSaring, Kartu, Lencana, Rincian, ThUrut, type Urutan, type WarnaLencana } from "../komponen/tampil.tsx";
import { InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useNamaAnggota } from "../komponen/useNamaAnggota.ts";
import { TransaksiHariIni } from "../komponen/TransaksiHariIni.tsx";
import { useApp } from "../konteks.tsx";

/** "2026-12-09" -> "09 Des 2026": the app's date style (waktuTampil), display only. */
const tanggalPanjang = (t: string) => waktuTampil(`${t}T00:00:00+07:00`).slice(0, 11);

// [rev 3.53] (decision 393) "Komisi dibayar" is not offered: a commission is paid by bayar_komisi (at the till after the sale), which names the
// tukang and withholds PPh 21 (catat_kas_keluar refuses it: KOMISI_LEWAT_MENU_KOMISI). Old rows keep their label in the lists.
// [rev 3.56] (decision 44) "Pengembalian barang Toqoo": cash back for goods sold in Toqoo, always sent with retur_toqoo.
const JENIS_KELUAR = [
  ["biaya", "Biaya"], ["pembelian_tunai", "Pembelian tunai"], ["prive", "Prive"], ["pengembalian", "Pengembalian barang Toqoo"], ["kas_keluar_lain", "Lainnya"],
] as const;
/** [rev 3.56] Kas keluar "Lainnya": which old debt it pays, and the one flag each choice sends (never both; 4.8 utang_supplier_lama, decision 325 utang_lama). */
type UtangLama = "bukan" | "supplier" | "lain";
const UTANG_LAMA: readonly [UtangLama, string, Record<string, unknown>][] = [
  ["bukan", "Bukan utang lama", {}], ["supplier", "Nota supplier lama (sebelum mulai jual)", { utang_supplier_lama: true }],
  ["lain", "Utang lain sebelum mulai jual", { utang_lama: true }],
];

/** The quick filter of "Mutasi laci" (the groups: data/sesi-kas.ts kelompokJenisKas). */
const KELOMPOK: readonly { kunci: Kelompok; nama: string; warna: WarnaLencana }[] = [
  { kunci: "penjualan", nama: "Penjualan", warna: "hijau" }, { kunci: "pelunasan", nama: "Pelunasan", warna: "biru" },
  { kunci: "masuk", nama: "Masuk", warna: "hijau" }, { kunci: "keluar", nama: "Keluar", warna: "merah" }, { kunci: "setor", nama: "Setor", warna: "kuning" },
  // [rev 3.49] (decision 340) a transfer with the office cash: neither money in nor out
  { kunci: "pindah", nama: "Pindah", warna: "biru" },
];
const awalBesar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
type KunciUrut = "waktu" | "jenis" | "catatan" | "petugas" | "jumlah";

/** The drawer's sum, line by line, ending in the cash that should be in it. */
function RincianLaci({ x, testid }: { x: SesiKas; testid: string }) {
  return (
    <Rincian>
      <BarisRincian label="Modal awal">{rupiah(x.modalAwal)}</BarisRincian>
      <BarisRincian label="Penjualan tunai" tanda="+" redup={!x.penjualanTunai}>{rupiah(x.penjualanTunai)}</BarisRincian>
      <BarisRincian label="Pelunasan tunai" tanda="+" redup={!x.pelunasan}>{rupiah(x.pelunasan)}</BarisRincian>
      <BarisRincian label="Kas masuk" tanda="+" redup={!x.kasMasuk}>{rupiah(x.kasMasuk)}</BarisRincian>
      {/* stored signed (normally negative); a reversal booked today can make the day's sum positive, so the sign follows the value */}
      <BarisRincian label="Kas keluar" tanda={x.kasKeluar > 0 ? "+" : "\u2212"} redup={!x.kasKeluar}>{rupiah(Math.abs(x.kasKeluar))}</BarisRincian>
      <BarisRincian label="Setor bank" tanda={x.setorBank > 0 ? "+" : "\u2212"} redup={!x.setorBank}>{rupiah(Math.abs(x.setorBank))}</BarisRincian>
      {/* [rev 3.49] (decision 340) the net transfers with the office cash, its own line (never in kas masuk / keluar), shown when there were any */}
      {x.pindah ? <BarisRincian label="Pindah kas kantor" tanda={x.pindah > 0 ? "+" : "\u2212"}><span data-testid={`${testid}-pindah`}>{rupiah(Math.abs(x.pindah))}</span></BarisRincian> : null}
      <BarisRincian label="Uang seharusnya" total><span data-testid={testid}>{rupiah(x.uangSeharusnya)}</span></BarisRincian>
    </Rincian>
  );
}

type Form = "masuk" | "keluar" | "setor" | "pindah" | "tutup" | null;
/** The intents of this screen: the five forms, the owner's money form (Uang pemilik) and the opening of the drawer. */
type Nama = "masuk" | "keluar" | "setor" | "pindah" | "tutup" | "buka" | "pemilik";
const NAMA_NIAT: readonly Nama[] = ["buka", "masuk", "keluar", "setor", "pindah", "tutup", "pemilik"];
const BERHASIL: Record<Nama, string> = {
  buka: "Laci dibuka", masuk: "Kas masuk dicatat", keluar: "Kas keluar dicatat", setor: "Setor bank dicatat", pindah: "Uang dipindah ke kas kantor",
  tutup: "Sesi kas ditutup", pemilik: "Uang pemilik dicatat",
};
const JUDUL_FORM: Record<Exclude<Form, null>, string> = {
  masuk: "Kas masuk", keluar: "Kas keluar", setor: "Setor bank", pindah: "Pindah ke kas kantor", tutup: "Tutup laci",
};
/** [rev 3.49] (decision 348) who may move the drawer's cash to the office cash (the 4.5 matrix of pindah_uang; the admin never touches the drawer) */
const PERAN_PINDAH: ReadonlySet<string> = new Set(["kasir", "kasir_senior", "pemilik"]);
/** The display copy kept with an intent: the banner's label, what the closing summary needs, and the form as it was sent. */
interface Tampil {
  label?: string; tanggal?: string; form?: Form; jumlah?: number | null; catatan?: string; jenis?: string; referensi?: string;
  /** [rev 3.45] the extra fields of Kas masuk (tempat, sumber) and Kas keluar (which old debt), and the owner's money form when it was the one sent */
  tempat?: "laci" | "rekening"; sumber?: string; jenisUtang?: UtangLama; uangPemilik?: FormUangPemilik | null;
  /** [rev 3.56] the drawer (session id) the form was filled in for; null: no drawer was open */
  sesi?: string | null;
}
const SEBUTAN: Record<Nama, string> = {
  buka: "pembukaan laci", masuk: "kas masuk", keluar: "kas keluar", setor: "setoran bank", pindah: "pindah ke kas kantor", tutup: "penutupan laci",
  pemilik: "uang pemilik",
};
const AKSI_NIAT: Record<Nama, Aksi> = {
  buka: "buka_sesi_kas", masuk: "catat_kas_masuk", keluar: "catat_kas_keluar", setor: "setor_bank", pindah: "pindah_uang", tutup: "tutup_sesi_kas",
  pemilik: "catat_uang_pemilik",
};

/** [rev 3.56] The drawer just opened, as the opening's own answer gives it: nothing but its float has been in it yet. */
function laciBaru(toko: string, data: unknown): KeadaanLaci | null {
  const x = (data as Partial<DataBukaSesiKas> | null)?.sesi_kas as Partial<DataBukaSesiKas["sesi_kas"]> | undefined;
  if (!x?.id || !x.tanggal) return null;
  const modal = Number(x.modal_awal);
  return {
    sesi: {
      tokoId: toko, sesiKasId: x.id, tanggal: x.tanggal, terbuka: true, dibukaOleh: x.dibuka_oleh ?? "", dibukaPada: x.dibuka_pada ?? "", modalAwal: modal, uangSeharusnya: modal,
      penjualanTunai: 0, pelunasan: 0, kasMasuk: 0, kasKeluar: 0, setorBank: 0, pindah: 0, ditutupPada: null, ditutupOleh: null, uangDihitung: null, selisih: null,
    },
    mutasi: [],
  };
}

/** Keyed by store: a switch reopens the screen empty, so nothing of the other store's drawer, form or approval dialog stays. */
export function KasHarian() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  return <KasHarianToko key={tokoAktif.toko.id} toko={tokoAktif.toko.id} />;
}

function KasHarianToko({ toko }: { toko: string }) {
  const { adapter, perangkat, aturCetakan, tokoJual, pilihToko, tokoAktif } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const niat = useNiat(toko, { simpan: "kas", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  // [rev 3.41] a drawer row names its nota; the number is a link only for a member who may open any nota of the store (decision 304)
  const tautNota = bolehSemuaNota(tokoAktif);
  const [laci, setLaci] = useState<KeadaanLaci | null>(null);
  const [cariMutasi, setCariMutasi] = useState("");
  const [kelompok, setKelompok] = useState<Kelompok | null>(null);
  const [urutan, setUrutan] = useState<Urutan<KunciUrut>>({ kunci: "waktu", naik: true });
  const namaUid = useNamaAnggota(toko);
  // a member's name where the device knows it; an id it cannot name is never shown raw
  const petugas = useCallback((uid: string) => { const n = namaUid(uid); return n === uid && uid.length >= 20 && !uid.includes(" ") ? "Petugas lain" : n; }, [namaUid]);
  const [pesan, setPesan0] = useState<string | null>(null);
  // a finished entry ("Laci dibuka") is a green success notice; every other message stays yellow
  const [pesanOk, setPesanOk] = useState(false);
  // [rev 3.56] the warnings of an ok answer (MODAL_BERBEDA at the opening) stand and go with its notice
  const [peringatan, setPeringatan] = useState<Jawaban["peringatan"]>([]);
  const setPesan = (teks: string | null, ok = false, p: Jawaban["peringatan"] = []) => { setPesan0(teks); setPesanOk(ok); setPeringatan(p); };
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] a refusal that landed while this screen was closed: what was refused, under the refusal */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  // an entry restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<Tampil | null>(() => {
    const n = NAMA_NIAT.find((x) => niat.tidakPasti(x));
    return n ? ((niat.tampilnya(n) as Tampil | undefined) ?? null) : null;
  });
  const [form, setForm] = useState<Form>(pulih?.form ?? null);
  // [rev 3.56] null = nothing typed: "not filled", never sent as 0; a typed 0 is an amount.
  // The opening amount (Modal awal) is its own: it cannot be edited afterwards, so it is never an amount typed in a drawer form.
  const [jumlah, setJumlah] = useState<number | null>(niat.tidakPasti("buka") ? null : pulih?.jumlah ?? null);
  const [modalAwal, setModalAwal] = useState<number | null>(niat.tidakPasti("buka") ? pulih?.jumlah ?? null : null);
  // [rev 3.56] whether the text in the amount box is an amount (`jumlah` keeps the last readable one while it is not)
  const [terbaca, setTerbaca] = useState(true);
  // [rev 3.56] the drawer (session id, null = none open) the typed amounts are for; undefined until the drawer is read
  const [sesiIsian, setSesiIsian] = useState<string | null | undefined>(pulih?.sesi);
  const [catatan, setCatatan] = useState(pulih?.catatan ?? "");
  const [jenis, setJenis] = useState<string>(pulih?.jenis ?? "biaya");
  const [referensi, setReferensi] = useState(pulih?.referensi ?? "");
  // [rev 3.45] (decision 325) Kas masuk: where the money goes (the pemilik may choose the bank account) and its source; Kas keluar lain: an opening debt paid
  const [tempat, setTempat] = useState<"laci" | "rekening">(pulih?.tempat ?? "laci");
  const [sumber, setSumber] = useState(pulih?.sumber ?? "lain");
  const [utangLama, setUtangLama] = useState<UtangLama>(pulih?.jenisUtang ?? "bukan");
  // [rev 3.45] "Uang pemilik" (pemilik only): the four money kinds of the owner; the form is open while `uangPemilik` is set
  const pemilik = tokoAktif?.peran === "pemilik";
  const [uangPemilik, setUangPemilik] = useState<FormUangPemilik | null>(pulih?.uangPemilik ?? null);
  const [pinjaman, setPinjaman] = useState<Pinjaman[] | null>(null);
  const [minta, setMinta] = useState(false);
  // [rev 3.49] (decision 348) a cashier's transfer to the office cash waiting for the owner's approval: the payload without versi (the rincian)
  const [mintaPindah, setMintaPindah] = useState<Record<string, unknown> | null>(null);
  const bolehPindah = PERAN_PINDAH.has(tokoAktif?.peran ?? "");
  // [rev 3.38] the opening form shown over an open session of an earlier day ("Buka laci hari ini"); a frozen opening keeps it shown
  const [bukaBaru, setBukaBaru] = useState(() => niat.tidakPasti("buka"));

  // A user who sells in two stores sees both drawers side by side (summary "Kas per toko"). The other stores' drawers are read with the
  // same read as this one (the user's own right in that store; a store that refuses is left out, nothing of it shown). Nothing is
  // computed here beyond the sum of the expected amounts; every action still belongs to this store alone.
  const tokoLainId = tokoJual.some((t) => t.toko.id === toko) ? tokoJual.filter((t) => t.toko.id !== toko).map((t) => t.toko.id) : [];
  const kunciLain = tokoLainId.join("|");
  // The summary is one complete picture or nothing: `ringkas` holds every selling store's drawer from ONE reload (the latest), and is
  // emptied when a reload starts. An old card is therefore never added to a fresh one, and an answer that arrives after a newer
  // reload began is dropped.
  const [ringkas, setRingkas] = useState<Record<string, KeadaanLaci> | null>(null);
  const urut = useRef(0);

  const muat = useCallback(async () => {
    const no = ++urut.current;
    const idLain = kunciLain ? kunciLain.split("|") : [];
    setRingkas(null);
    const bacaLain = Promise.all(idLain.map((t) => baca(() => adapter.sesiKasAktif(t))));
    const h = await baca(() => adapter.sesiKasAktif(toko));
    if (no !== urut.current) return;
    if (h.ok) setLaci(h.nilai);
    else setPesan(h.pesan);
    if (!h.ok || !idLain.length) return;
    const lain = await bacaLain;
    if (no !== urut.current) return;
    const semua: Record<string, KeadaanLaci> = { [toko]: h.nilai };
    for (const [i, r] of lain.entries()) {
      if (!r.ok) return;
      semua[idLain[i]!] = r.nilai;
    }
    setRingkas(semua);
  }, [adapter, baca, toko, kunciLain]);
  useEffect(() => { void muat(); }, [muat]);

  const ulang = (f: Form) => {
    setForm(f);
    setUangPemilik(null);
    setBukaBaru(false);
    setJumlah(null);
    setModalAwal(null);
    setTerbaca(true);
    setCatatan("");
    setReferensi("");
    setTempat("laci");
    setSumber("lain");
    setUtangLama("bukan");
    setMintaPindah(null);
    setTolak(null);
    setPesan(null);
  };

  /** [rev 3.45] Open the owner's money form for a kind; the loans are read for the two loan kinds (and for the pick). */
  const bukaUangPemilik = (j: JenisUangPemilik) => {
    ulang(null);
    setUangPemilik(formUangPemilikKosong(j));
    if (j === "terima_pinjaman" || j === "bayar_pinjaman") void muatPinjaman();
  };
  const muatPinjaman = useCallback(async () => {
    const h = await baca(() => adapter.daftarPinjaman(toko));
    if (h.ok) setPinjaman(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko]);

  /** The entry whose outcome is unknown, if any: while there is one, the form is locked and nothing else may be sent. */
  const beku = NAMA_NIAT.find((n) => niat.tidakPasti(n)) ?? null;
  const kunciForm = beku !== null || niat.sibuk;
  /** [rev 3.56] the request key Periksa found nothing recorded for, until the next send: that entry may be dropped */
  const [belumAda, setBelumAda] = useState<string | null>(null);

  // [rev 3.56] another drawer is on screen than the one the typed amounts are for (another till closed or opened it): the open form and the
  // amounts go. While an entry is frozen or on its way they stay as sent; this then happens as soon as its outcome is known.
  const sesiLayar = laci ? (laci.sesi?.sesiKasId ?? null) : undefined;
  if (sesiLayar !== undefined && sesiLayar !== sesiIsian && !kunciForm) {
    setSesiIsian(sesiLayar);
    if (sesiIsian !== undefined) {
      setForm(null);
      setJumlah(null);
      setModalAwal(null);
      setTerbaca(true);
      setBukaBaru(false);
      setMinta(false);
      setMintaPindah(null);
    }
  }

  // [rev 3.56] a frozen entry that goes into the drawer open at the moment it is sent. Not the opening, not the count (it names its drawer), not
  // money of the bank or the office cash. `sesi` undefined: a copy kept by an earlier version of the app, its drawer is not known.
  const sesiBeku = beku ? (niat.tampilnya(beku) as Tampil | undefined)?.sesi : undefined;
  const bekuDiLaci = beku !== null && beku !== "buka" && beku !== "tutup" && (niat.tertahan(beku)?.muatan.tempat ?? "laci") === "laci";
  const bekuLaciLain = bekuDiLaci && sesiLayar !== undefined && sesiBeku !== undefined && sesiBeku !== sesiLayar;
  // off without a drawer to book it in, and until the drawer is read (whether it is another one is not known before)
  const bolehUlang = !bekuDiLaci || (sesiLayar !== undefined && !(bekuLaciLain && sesiLayar === null));

  /** Show the ok answer of an entry (also one that landed while this screen was closed). [rev 3.56] `segar`: recorded just now by
   *  this very send (not an older answer, repeated or found by Periksa). */
  const tampilkanHasil = (nama: Nama, jawaban: Jawaban, tampil: Tampil | undefined, segar = false) => {
    // [rev 3.38] an opening that closed the drawer of an earlier day automatically says so (the answer names that day)
    const otomatis = nama === "buka" ? (jawaban.data as { sesi_ditutup_otomatis?: { tanggal?: string } } | null | undefined)?.sesi_ditutup_otomatis : undefined;
    setPesan(otomatis?.tanggal ? `Laci dibuka. Laci tanggal ${tanggalPanjang(otomatis.tanggal)} ditutup otomatis tanpa dihitung.` : BERHASIL[nama], true, jawaban.peringatan);
    setForm(null);
    setUangPemilik(null);
    setMintaPindah(null);
    // [rev 3.56] the drawer on screen before the opening is out of date from here on (yesterday's, or none). The new one is shown at once from the
    // answer, so what is typed now is for it and stays when it has been read again; after an older answer nothing is shown until that read
    if (nama === "buka") { setBukaBaru(false); setModalAwal(null); setLaci(segar ? laciBaru(toko, jawaban.data) : null); }
    void muat();
    if (nama === "tutup" && jawaban.data) {
      // the slip's first line; this screen is keyed by store, so it is the store whose drawer was closed
      aturCetakan({ jenis: "ringkasan_kas", ringkasan: { ...(jawaban.data as Record<string, unknown>), toko: { nama_nota: tokoAktif?.toko.namaNota } }, salinan: 1, kembaliKe: "/kas", judul: `Tutup kas ${tampil?.tanggal ?? ""}` });
      navigate("/cetak");
    }
  };
  /** The entry is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (nama: Nama, jawaban: Jawaban, segar = false) => {
    const tampil = niat.tampilnya(nama) as Tampil | undefined;
    niat.selesai(nama);
    tampilkanHasil(nama, jawaban, tampil, segar);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    for (const nama of NAMA_NIAT) {
      const x = niat.hasilTertunda(nama);
      if (!x) continue;
      niat.buangHasilTertunda(nama);
      if (x.tolak) {
        // [rev 3.56] a refusal that landed meanwhile: nothing was recorded, and what it was is no longer on screen
        const t = x.tampil as Tampil | undefined;
        setTolak(x.jawaban as Jawaban);
        setTolakUntuk(untukTolak(x.jawaban as Jawaban, t?.label, t?.uangPemilik ? t.uangPemilik.catatan : t?.catatan));
        continue;
      }
      tampilkanHasil(nama, x.jawaban as Jawaban, x.tampil as Tampil | undefined);
    }
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (nama: Nama, h: HasilTulis<Record<string, unknown>>) => {
    if (h.jenis === "ok") selesai(nama, h.jawaban, !h.jawaban.ulangan);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "tertunda": the screen was left before the ok landed; the result is shown once when it is opened again (nothing here)
    // "periksa": the entry is frozen; the banner offers the same request again
  };

  const kirimLaci = async (nama: Nama, aksi: Aksi, muatan: Record<string, unknown>, tampil: Tampil): Promise<HasilTulis<Record<string, unknown>>> => {
    // [rev 3.56] a press right after the ok, while the old form is still there, is not a second entry (and wipes no message)
    if (niat.tertutup(nama)) return { jenis: "sibuk" };
    setTolak(null);
    setPesan(null);
    // the form as it is now is kept with the intent: a screen opened again shows it, locked, if the outcome is unknown
    const salinan: Tampil = { ...tampil, form, jumlah: nama === "buka" ? modalAwal : jumlah, catatan, jenis, referensi, tempat, sumber, jenisUtang: utangLama, uangPemilik, sesi: sesiIsian };
    const h = await niat.tulis<Record<string, unknown>>(nama, aksi, { versi: 1, ...muatan }, salinan);
    urus(nama, h);
    return h;
  };

  const ulangKirim = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    setBelumAda(null);
    const nama = beku;
    const dikirim = niat.tertahan(nama)?.muatan ?? null;
    const h = await niat.ulang<Record<string, unknown>>(nama, AKSI_NIAT[nama]);
    urus(nama, h);
    if (nama === "pindah") mintaBilaPerlu(h, dikirim);
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    if (!beku || niat.tertutup(beku)) return;
    setPesan(null);
    setTolak(null);
    const kunci = niat.tertahan(beku)?.kunci ?? null;
    try {
      const j = await niat.periksa(beku);
      // a send is on its way (the buttons are off then): nothing is asked, nothing is said
      if (j === "sibuk") return;
      if (j) return selesai(beku, j);
      setBelumAda(kunci);
      setPesan("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
    } catch {
      setPesan("Tidak ada koneksi");
    }
  };
  /** [rev 3.56] Periksa found nothing recorded and the cashier does not want the entry any more: it goes with its key and its amounts, nothing is sent. */
  const bisaBuang = beku !== null && belumAda !== null && belumAda === niat.tertahan(beku)?.kunci;
  const buang = () => {
    if (!beku || !bisaBuang || niat.sibuk) return;
    niat.selesai(beku);
    setBelumAda(null);
    ulang(form);
    // the same form stays, unlocked and empty (one of another drawer goes, above)
    if (beku === "buka") setBukaBaru(true);
    if (uangPemilik) setUangPemilik(formUangPemilikKosong(uangPemilik.jenis));
  };

  /** [rev 3.56] What a Kas masuk, Kas keluar or Setor bank still misses, named here (the payload check says only MUATAN_TIDAK_VALID); null = complete. */
  const kurang = (nama: "masuk" | "keluar" | "setor"): string | null =>
    !jumlah ? "Isi jumlah" : nama !== "setor" && !catatan.trim() ? "Isi catatan" : null;
  const simpanForm = async () => {
    if (form === "pindah") return pindahKeKas({ dari: "laci", ke: "kas", jumlah: jumlah ?? 0, catatan: catatan.trim() || null }, null);
    if (form === "tutup") return tutup();
    if (!form) return;
    const k = kurang(form);
    if (k) { setTolak(null); setPesan(k); return; }
    if (form === "masuk") await kirimLaci("masuk", "catat_kas_masuk", { jenis: "kas_masuk_lain", jumlah, catatan: catatan.trim(), sumber, ...(pemilik ? { tempat } : {}) }, { label: `Kas masuk ${rupiah(jumlah ?? 0)}` });
    else if (form === "keluar") await keluar(null);
    else await kirimLaci("setor", "setor_bank", { jumlah, referensi: referensi.trim() || null, catatan: catatan.trim() || null }, { label: `Setor bank ${rupiah(jumlah ?? 0)}` });
  };

  const keluar = async (persetujuanId: string | null) => {
    setMinta(false);
    // the refusal keeps the key: the resend with the approval's id goes under it
    const lama = jenis === "kas_keluar_lain" && utangLama !== "bukan";
    if (lama && panjangCatatan(catatan.trim()) < 5) { setPesan("Catatan minimal 5 karakter untuk utang lama."); return; }
    const tanda = jenis === "pengembalian" ? { retur_toqoo: true } : lama ? UTANG_LAMA.find(([v]) => v === utangLama)![2] : {};
    const h = await kirimLaci("keluar", "catat_kas_keluar", { jenis, jumlah, catatan: catatan.trim(), persetujuan_id: persetujuanId, ...tanda }, { label: `Kas keluar ${rupiah(jumlah ?? 0)}` });
    if (h?.jenis === "tolak" && h.jawaban.kode === "KAS_KELUAR_PERLU_PERSETUJUAN") setMinta(true);
  };

  /** [rev 3.49] (decision 348) a transfer refused for want of the owner's approval (a cashier above the free limit) opens the approval on
   *  the payload sent, instead of the refusal. */
  const mintaBilaPerlu = (h: HasilTulis<Record<string, unknown>>, dikirim: Record<string, unknown> | null) => {
    if (h.jenis !== "tolak" || !dikirim || dikirim.persetujuan_id != null || !perluPersetujuanBiaya(h.jawaban)) return;
    const { versi: _v, persetujuan_id: _p, ...rincian } = dikirim;
    setTolak(null);
    setMintaPindah(rincian);
  };
  /** Pindah ke kas kantor: {dari: 'laci', ke: 'kas', jumlah, catatan}; with the approved id, the approval's own rincian is sent again. */
  const pindahKeKas = async (rincian: Record<string, unknown>, persetujuanId: string | null) => {
    setMintaPindah(null);
    const muatan = persetujuanId ? { ...rincian, persetujuan_id: persetujuanId } : rincian;
    const h = await kirimLaci("pindah", "pindah_uang", muatan, { label: `Pindah ke kas kantor ${rupiah(Number(rincian.jumlah ?? 0))}` });
    mintaBilaPerlu(h, { versi: 1, ...muatan });
  };

  const simpanUangPemilik = async () => {
    if (!uangPemilik) return;
    const h = muatanUangPemilik(uangPemilik);
    if (!h.ok) { setPesan(h.pesan); return; }
    const nama = JENIS_UANG_PEMILIK.find(([v]) => v === uangPemilik.jenis)![1];
    await kirimLaci("pemilik", "catat_uang_pemilik", h.muatan, { label: `${nama} ${rupiah(uangPemilik.jumlah)}` });
  };

  const tutup = async () => {
    if (!laci?.sesi || jumlah === null) return;   // [rev 3.56] not counted is never sent as a count of 0
    await kirimLaci("tutup", "tutup_sesi_kas", {
      sesi_kas_id: laci.sesi.sesiKasId, uang_dihitung: jumlah, catatan: catatan.trim() || null, minta_cetak: perangkat !== "PC kasir", perangkat,
    }, { label: `Penutupan laci, uang dihitung ${rupiah(jumlah)}`, tanggal: laci.sesi.tanggal });
  };

  const s = laci?.sesi ?? null;
  // [rev 3.38] the open session is from an earlier day (WIB): it was not closed that evening; opening today's closes it, not counted
  const basi = !!s && s.tanggal < tanggalWib(new Date());
  // the cards: every selling store's drawer from the same reload
  const kartu = ringkas ? tokoJual.flatMap((t) => { const l = ringkas[t.toko.id]; return l ? [{ toko: t.toko, laci: l }] : []; }) : [];
  const duaToko = ringkas !== null && kartu.length === tokoJual.length && kartu.length > 1;
  const lainBuka = kartu.filter((x) => x.toko.id !== toko && x.laci.sesi);
  const semuaMutasi = laci?.mutasi ?? [];
  const jumlahKelompok = useMemo(() => {
    const j: Record<string, number> = {};
    for (const m of semuaMutasi) { const g = kelompokJenis(m.jenis); j[g] = (j[g] ?? 0) + 1; }
    return j;
  }, [semuaMutasi]);
  const mutasiTampil = useMemo(() => {
    const cocok = saring(semuaMutasi.filter((m) => !kelompok || kelompokJenis(m.jenis) === kelompok), cariMutasi, (m) => [
      waktuTampil(m.waktu), labelJenisKas(m.jenis, m.jumlah), m.jenis, m.notaNomor, m.catatan, m.dibuatOleh, petugas(m.dibuatOleh), m.jumlah,
    ]);
    const nilai = (m: MutasiLaci): string | number =>
      urutan.kunci === "jumlah" ? m.jumlah : urutan.kunci === "jenis" ? labelJenisKas(m.jenis, m.jumlah) : urutan.kunci === "catatan" ? [m.notaNomor, m.catatan].filter(Boolean).join(" ") : urutan.kunci === "petugas" ? petugas(m.dibuatOleh) : m.waktu;
    const arah = urutan.naik ? 1 : -1;
    // a stable sort: rows that tie keep the order of the read (by time)
    return cocok.map((m, i) => ({ m, i })).sort((x, y) => {
      const a = nilai(x.m), b = nilai(y.m);
      const c = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b), "id");
      return c !== 0 ? c * arah : x.i - y.i;
    }).map((x) => x.m);
  }, [semuaMutasi, kelompok, cariMutasi, urutan, petugas]);
  const jumlahTampil = mutasiTampil.reduce((t, m) => t + m.jumlah, 0);
  return (
    <div className="max-w-5xl">
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Kas harian</Judul>
      {duaToko ? <KasPerToko kartu={kartu} aktif={toko} pindah={pilihToko} /> : null}
      {pesan ? <PesanInfo warna={pesanOk ? "hijau" : "kuning"}>{pesan}</PesanInfo> : null}
      {peringatan.length ? <div className="mt-2"><DaftarPeringatan peringatan={peringatan} /></div> : null}
      <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
      {beku ? (
        <div className="mt-2">
          <PesanInfo warna="kuning">
            <div className="mb-1 font-semibold">{(niat.tampilnya(beku) as Tampil | undefined)?.label}</div>
            {niat.sibuk
              ? <div>Permintaan sebelumnya masih dikirim. Tunggu sebentar.</div>
              : <div>Pengiriman belum pasti: tidak ada koneksi atau jawaban tidak sampai. Isian dikunci. Kirim ulang permintaan yang sama, atau periksa apakah {SEBUTAN[beku]} sudah tercatat.</div>}
            {!niat.sibuk && bekuLaciLain
              ? <div>{sesiLayar === null ? "Catatan ini diketik untuk laci sebelumnya, dan sekarang tidak ada laci yang terbuka."
                : "Catatan ini diketik untuk laci sebelumnya. Bila belum tercatat, Kirim ulang akan mencatatnya di laci yang sekarang."}</div>
              : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <Tombol disabled={niat.sibuk || !bolehUlang} onClick={() => void ulangKirim()}>Kirim ulang</Tombol>
              <Tombol varian="kedua" disabled={niat.sibuk} onClick={() => void periksa()}>Periksa</Tombol>
              {bisaBuang ? <Tombol varian="kedua" disabled={niat.sibuk} onClick={buang}>Buang catatan ini</Tombol> : null}
            </div>
          </PesanInfo>
        </div>
      ) : null}
      {s && basi ? (
        <div className="mt-2">
          <PesanInfo warna="kuning">
            <div>Laci ini dari tanggal {tanggalPanjang(s.tanggal)} dan belum ditutup. Hitung dan tutup sekarang, atau buka laci hari ini: laci lama akan ditutup otomatis tanpa dihitung.</div>
            {bukaBaru || beku ? null : <div className="mt-2"><Tombol varian="kedua" disabled={kunciForm} onClick={() => { ulang(null); setBukaBaru(true); }}>Buka laci hari ini</Tombol></div>}
          </PesanInfo>
        </div>
      ) : null}
      {(laci && !s) || (basi && bukaBaru) ? (
        <Kartu className="mt-3 flex max-w-md flex-col gap-3" aria-label="Buka laci" judul="Buka laci">
          <p className="ds-keterangan">Laci belum dibuka hari ini. Hitung uang yang ada di laci, lalu isi sebagai modal awal.</p>
          <InputUang bolehKosong autoFocus id="modal" label="Modal awal (uang di laci)" nilai={modalAwal} ubah={setModalAwal} disabled={kunciForm} />
          {modalAwal === null ? <p className="text-sm text-slate-600">Isi modal awal (ketik 0 bila laci kosong).</p> : null}
          {beku ? null : <Tombol disabled={niat.sibuk || modalAwal === null} onClick={() => kirimLaci("buka", "buka_sesi_kas", { modal_awal: modalAwal, catatan: null }, { label: `Pembukaan laci, modal awal ${rupiah(modalAwal ?? 0)}` })}>Buka laci</Tombol>}
        </Kartu>
      ) : null}
      {s ? (
        <Kartu className="mt-3" aria-label="Sesi kas" judul={basi ? `Laci tanggal ${tanggalPanjang(s.tanggal)}` : "Laci hari ini"}
          kanan={<span className="ds-keterangan">Tanggal <b>{tanggalPanjang(s.tanggal)}</b> · Dibuka {petugas(s.dibukaOleh)} {waktuTampil(s.dibukaPada)}</span>}>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div>
              <RincianLaci x={s} testid="uang-seharusnya" />
              <div className="mt-2">
                <Bantuan>
                  Uang seharusnya adalah uang tunai yang mestinya ada di laci sekarang: modal awal, ditambah penjualan tunai, pelunasan tunai dan kas masuk,
                  dikurangi kas keluar dan setor bank. Transfer dan tempo tidak masuk laci, jadi tidak dihitung di sini. Saat tutup laci, uang yang Anda
                  hitung dibandingkan dengan angka ini.
                </Bantuan>
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <AngkaUtama label="Uang seharusnya di laci" catatan={`${semuaMutasi.length} mutasi hari ini`}>{rupiah(s.uangSeharusnya)}</AngkaUtama>
              <div className="ds-aksi">
                <Tombol varian="kedua" disabled={kunciForm} onClick={() => ulang("masuk")}>Kas masuk</Tombol>
                <Tombol varian="kedua" disabled={kunciForm} onClick={() => ulang("keluar")}>Kas keluar</Tombol>
                <Tombol varian="kedua" disabled={kunciForm} onClick={() => ulang("setor")}>Setor bank</Tombol>
                {bolehPindah ? <Tombol varian="kedua" disabled={kunciForm} onClick={() => ulang("pindah")}>Pindah ke kas kantor</Tombol> : null}
                <Tombol varian="bahaya" className="tombol-bahaya-garis" disabled={kunciForm} onClick={() => ulang("tutup")}>Tutup laci</Tombol>
              </div>
            </div>
          </div>
          {form ? (
            <div className="mt-4 flex max-w-md flex-col gap-2 border-t pt-4" aria-label="Form kas">
              <h3 className="font-semibold">{JUDUL_FORM[form]}</h3>
              {form === "keluar" ? (
                <label className="text-sm">Jenis{" "}
                  <select aria-label="Jenis kas keluar" className="rounded border px-1" disabled={kunciForm} value={jenis} onChange={(e) => setJenis(e.target.value)}>
                    {JENIS_KELUAR.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
              ) : null}
              {form === "masuk" ? (
                <>
                  <label className="text-sm">Sumber{" "}
                    <select aria-label="Sumber kas masuk" className="rounded border px-1" disabled={kunciForm} value={sumber} onChange={(e) => setSumber(e.target.value)}>
                      {SUMBER_KAS_MASUK.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                    </select>
                  </label>
                  {pemilik ? (
                    <label className="text-sm">Tempat{" "}
                      <select aria-label="Tempat kas masuk" className="rounded border px-1" disabled={kunciForm} value={tempat} onChange={(e) => setTempat(e.target.value as "laci" | "rekening")}>
                        <option value="laci">Laci</option>
                        <option value="rekening">Rekening</option>
                      </select>
                    </label>
                  ) : null}
                </>
              ) : null}
              <InputUang bolehKosong autoFocus key={form} id="jumlah-kas" label={form === "tutup" ? "Uang dihitung di laci" : "Jumlah"} nilai={jumlah} ubah={setJumlah} ketik={setTerbaca} disabled={kunciForm} />
              {form === "keluar" && jenis === "kas_keluar_lain" ? (
                <label className="text-sm">Utang lama{" "}
                  <select aria-label="Utang lama" className="rounded border px-1" disabled={kunciForm} value={utangLama} onChange={(e) => setUtangLama(e.target.value as UtangLama)}>
                    {UTANG_LAMA.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                  </select>
                </label>
              ) : null}
              {form === "setor" ? <label className="text-sm">Referensi <input aria-label="Referensi setor" disabled={kunciForm} maxLength={100} className="w-full rounded border px-2 py-1" value={referensi} onChange={(e) => setReferensi(e.target.value)} /></label> : null}
              <label className="text-sm">{form === "keluar" && jenis === "pengembalian" ? "Catatan (wajib): nomor nota Toqoo dan barangnya" : form === "masuk" || form === "keluar" ? "Catatan (wajib)" : "Catatan"} <input aria-label="Catatan kas" disabled={kunciForm} maxLength={200} className="w-full rounded border px-2 py-1" value={catatan} onChange={(e) => setCatatan(e.target.value)} /></label>
              {form === "pindah" && !pemilik ? <p className="text-sm text-slate-600">Di atas batas kas keluar bebas perlu persetujuan pemilik.</p> : null}
              {form !== "tutup" ? null : jumlah === null ? <p className="text-sm text-slate-600">Isi uang yang dihitung (ketik 0 bila laci kosong).</p>
                // [rev 3.56] not worked out from the last readable amount while the box shows something else
                : terbaca ? <p className="text-sm">Selisih: <b>{rupiah(jumlah - s.uangSeharusnya)}</b></p> : null}
              {form === "tutup" && duaToko ? lainBuka.map((x) => (
                <p key={x.toko.id} className="text-sm text-slate-600" data-testid="uang-toko-lain">Uang toko lain yang seharusnya ada: <b>{rupiah(x.laci.sesi!.uangSeharusnya)}</b> ({x.toko.nama})</p>
              )) : null}
              <div className="flex gap-2">
                <Tombol disabled={kunciForm || (form === "tutup" && jumlah === null)} onClick={() => void simpanForm()}>Simpan</Tombol>
                <Tombol varian="kedua" disabled={kunciForm} onClick={() => setForm(null)}>Batal</Tombol>
              </div>
            </div>
          ) : null}
        </Kartu>
      ) : null}
      {pemilik && laci ? (
        <Kartu className="mt-3" aria-label="Uang pemilik" judul="Uang pemilik">
          <p className="ds-keterangan mb-2">Uang yang dimasukkan atau dikeluarkan pemilik: modal, pinjaman dan setoran pajak. Pilih laci, kas kantor atau rekening.</p>
          <div className="ds-aksi">
            {JENIS_UANG_PEMILIK.map(([v, t]) => <Tombol key={v} varian="kedua" disabled={kunciForm} onClick={() => bukaUangPemilik(v)}>{t}</Tombol>)}
          </div>
          {uangPemilik ? (
            <FormUangPemilikIsi f={uangPemilik} ubah={setUangPemilik} pinjaman={pinjaman} kunci={kunciForm} onSimpan={() => void simpanUangPemilik()} onBatal={() => setUangPemilik(null)} />
          ) : null}
        </Kartu>
      ) : null}
      {s ? (
        <Kartu className="mt-3" aria-label="Mutasi laci" judul="Mutasi laci"
          kanan={<Bantuan judul="Cara memakai">
            Daftar ini berisi setiap uang tunai yang masuk atau keluar laci hari ini. Tekan salah satu jenis untuk menyaring, ketik di kotak cari untuk
            mencari nomor nota, catatan, petugas atau jumlah, dan tekan judul kolom untuk mengurutkan. Angka hijau menambah uang di laci, angka merah
            menguranginya. Baris penjualan, pengembalian dan pelunasan tempo memuat nomor notanya{tautNota ? "; tekan nomor itu untuk membuka nota" : ""}.
          </Bantuan>}>
          <div className="ds-chip-baris mb-2" role="group" aria-label="Saring jenis mutasi">
            <ChipSaring aktif={kelompok === null} jumlah={semuaMutasi.length} onClick={() => setKelompok(null)}>Semua</ChipSaring>
            {KELOMPOK.map((g) => (
              <ChipSaring key={g.kunci} aktif={kelompok === g.kunci} jumlah={jumlahKelompok[g.kunci] ?? 0} onClick={() => setKelompok(kelompok === g.kunci ? null : g.kunci)}>{g.nama}</ChipSaring>
            ))}
          </div>
          <SaringDaftar nilai={cariMutasi} ubah={setCariMutasi} placeholder="Cari jenis, nomor nota, catatan, petugas, jumlah, waktu" hasil={{ tampil: mutasiTampil.length, total: laci!.mutasi.length }} />
          {laci!.mutasi.length > 0 && !mutasiTampil.length ? <TidakCocok onHapus={() => { setCariMutasi(""); setKelompok(null); }} /> : null}
          {laci!.mutasi.length === 0 ? <p className="ds-keterangan p-3 text-center">Belum ada mutasi hari ini</p> : null}
          {mutasiTampil.length ? (
            <div className="overflow-x-auto">
              <table className="ds-tabel">
                <thead>
                  <tr>
                    <ThUrut kunci="waktu" urutan={urutan} ubah={setUrutan}>Waktu</ThUrut>
                    <ThUrut kunci="jenis" urutan={urutan} ubah={setUrutan}>Jenis</ThUrut>
                    <ThUrut kunci="catatan" urutan={urutan} ubah={setUrutan}>Nota / catatan</ThUrut>
                    <ThUrut kunci="petugas" urutan={urutan} ubah={setUrutan}>Petugas</ThUrut>
                    <ThUrut kunci="jumlah" urutan={urutan} ubah={setUrutan} kanan>Jumlah</ThUrut>
                  </tr>
                </thead>
                <tbody>
                  {mutasiTampil.map((m, i) => (
                    <tr key={i}>
                      <td className="whitespace-nowrap">{waktuTampil(m.waktu)}</td>
                      <td><Lencana warna={KELOMPOK.find((g) => g.kunci === kelompokJenis(m.jenis))!.warna}>{awalBesar(labelJenisKas(m.jenis, m.jumlah))}</Lencana></td>
                      <td>
                        {m.notaNomor ? (tautNota ? <Link className="ds-tautan" to={`/riwayat?nota=${encodeURIComponent(m.notaNomor)}`}>{m.notaNomor}</Link> : <span className="whitespace-nowrap">{m.notaNomor}</span>) : null}
                        {m.notaNomor && m.catatan ? " \u00b7 " : null}{m.catatan}
                      </td>
                      <td>{petugas(m.dibuatOleh)}</td>
                      <td className={`ds-angka-kolom ${m.jumlah < 0 ? "ds-keluar" : "ds-masuk"}`}>{rupiah(m.jumlah)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr><td colSpan={4}>Jumlah {mutasiTampil.length} baris yang tampil</td><td className="ds-angka-kolom" data-testid="jumlah-mutasi-tampil">{rupiah(jumlahTampil)}</td></tr>
                </tfoot>
              </table>
            </div>
          ) : null}
        </Kartu>
      ) : null}
      {laci ? <TransaksiHariIni toko={toko} pemicu={laci} /> : null}
      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi="kas_keluar" rincian={{ jumlah, jenis }} keterangan={`Kas keluar ${rupiah(jumlah ?? 0)}: ${catatan}`}
          onDisetujui={(id) => void keluar(id)} onTutup={() => setMinta(false)} />
      ) : null}
      {mintaPindah ? (
        <DialogPersetujuan toko={toko} jenisAksi="pindah_uang" rincian={mintaPindah}
          keterangan={`Pindah ke kas kantor ${rupiah(Number(mintaPindah.jumlah ?? 0))}${mintaPindah.catatan ? `: ${String(mintaPindah.catatan)}` : ""}`}
          onDisetujui={(id) => void pindahKeKas(mintaPindah, id)} onTutup={() => setMintaPindah(null)} />
      ) : null}
    </div>
  );
}

/**
 * "Kas per toko": one card per selling store with that store's own drawer figures (as the screen shows them for one store) and the sum
 * of the expected amounts, the cash that should be in the till when both stores share one drawer. Each card's button switches the screen
 * to that store (open, close, cash in and out stay one store at a time); it is off while an entry is open (the top bar's rule).
 */
function KasPerToko({ kartu, aktif, pindah }: { kartu: { toko: { id: string; nama: string }; laci: KeadaanLaci }[]; aktif: string; pindah: (id: string) => void }) {
  const terkunci = useAdaNiatTerbuka();
  const jumlahSeharusnya = kartu.reduce((a, x) => a + (x.laci.sesi?.uangSeharusnya ?? 0), 0);
  return (
    <Kartu className="mt-1" aria-label="Kas per toko" judul="Kas per toko">
      <div className="grid gap-3 sm:grid-cols-2">
        {kartu.map(({ toko, laci }) => {
          const x = laci.sesi;
          return (
            <div key={toko.id} role="group" aria-label={`Kas ${toko.nama}`} className={`ds-kartu flex flex-col gap-2 ${toko.id === aktif ? "ds-kartu-tegas" : ""}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold">{toko.nama}</div>
                {x ? <Lencana warna="hijau">Laci dibuka</Lencana> : <Lencana>Belum dibuka</Lencana>}
              </div>
              {x ? (
                <>
                  <div className="ds-keterangan">Dibuka sejak {waktuTampil(x.dibukaPada)}</div>
                  <RincianLaci x={x} testid={`seharusnya-${toko.id}`} />
                </>
              ) : <div className="ds-keterangan">Laci belum dibuka hari ini</div>}
              <div className="mt-auto pt-1">
                {toko.id === aktif ? <div className="text-xs font-semibold text-blue-800">Toko yang sedang dibuka</div>
                  : <Tombol varian="kedua" disabled={terkunci} aria-label={`Buka kas ${toko.nama}`} onClick={() => pindah(toko.id)}>Buka kas toko ini</Tombol>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="ds-panel-total mt-3"><span>Total uang di laci (dua toko)</span><b data-testid="total-laci">{rupiah(jumlahSeharusnya)}</b></div>
      {kartu.some((x) => !x.laci.sesi) ? <div className="ds-keterangan mt-1">Laci yang belum dibuka tidak dihitung.</div> : null}
    </Kartu>
  );
}

const labelUangPemilik = (j: JenisUangPemilik) => JENIS_UANG_PEMILIK.find(([v]) => v === j)![1];

/** The owner's money form: the kind is chosen by the button that opened it; a loan kind names a loan, setor pajak names the tax and its month. */
function FormUangPemilikIsi({ f, ubah, pinjaman, kunci, onSimpan, onBatal }: {
  f: FormUangPemilik; ubah: (f: FormUangPemilik) => void; pinjaman: Pinjaman[] | null; kunci: boolean; onSimpan: () => void; onBatal: () => void;
}) {
  const set = (p: Partial<FormUangPemilik>) => ubah({ ...f, ...p });
  const pakaiPinjaman = f.jenis === "terima_pinjaman" || f.jenis === "bayar_pinjaman";
  // a closed loan never moves; a repayment needs a balance
  const pilihan = (pinjaman ?? []).filter((p) => !p.lunas && (f.jenis === "terima_pinjaman" || p.sisa > 0));
  return (
    <div className="mt-4 flex max-w-md flex-col gap-2 border-t pt-4" aria-label="Form uang pemilik">
      <h3 className="font-semibold">{labelUangPemilik(f.jenis)}</h3>
      <label className="text-sm">Tempat{" "}
        <select aria-label="Tempat uang" className="rounded border px-1" disabled={kunci} value={f.tempat} onChange={(e) => set({ tempat: e.target.value as FormUangPemilik["tempat"] })}>
          <option value="laci">Laci</option>
          {/* [rev 3.49] (decision 342) the office cash */}
          <option value="kas">Kas kantor</option>
          <option value="rekening">Rekening</option>
        </select>
      </label>
      {pakaiPinjaman ? (
        <label className="text-sm">Pinjaman{" "}
          <select aria-label="Pinjaman" className="rounded border px-1" disabled={kunci} value={f.pinjamanId} onChange={(e) => set({ pinjamanId: e.target.value })}>
            <option value="">Pilih pinjaman</option>
            {pilihan.map((p) => <option key={p.id} value={p.id}>{p.pemberi} (sisa {rupiah(p.sisa)})</option>)}
          </select>
          {pinjaman && !pilihan.length ? <span className="ds-keterangan block">Belum ada pinjaman yang bisa dipilih. Tambahkan pinjaman di halaman <Link className="ds-tautan" to="/keuangan">Keuangan</Link>.</span> : null}
        </label>
      ) : null}
      {f.jenis === "setor_pajak" ? (
        <>
          <label className="text-sm">Jenis pajak{" "}
            <select aria-label="Jenis pajak" className="rounded border px-1" disabled={kunci} value={f.jenisPajak} onChange={(e) => set({ jenisPajak: e.target.value })}>
              {JENIS_PAJAK.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <label className="text-sm">Masa pajak (tahun-bulan){" "}
            <input aria-label="Masa pajak" disabled={kunci} maxLength={7} placeholder="2027-01" className="w-28 rounded border px-2 py-1" value={f.masa} onChange={(e) => set({ masa: e.target.value })} />
          </label>
        </>
      ) : null}
      <InputUang id="jumlah-uang-pemilik" label="Jumlah" nilai={f.jumlah} ubah={(n) => set({ jumlah: n })} disabled={kunci} autoFocus />
      <label className="text-sm">Catatan <input aria-label="Catatan uang pemilik" disabled={kunci} maxLength={200} className="w-full rounded border px-2 py-1" value={f.catatan} onChange={(e) => set({ catatan: e.target.value })} /></label>
      <div className="flex gap-2">
        <Tombol disabled={kunci} onClick={onSimpan}>Simpan</Tombol>
        <Tombol varian="kedua" disabled={kunci} onClick={onBatal}>Batal</Tombol>
      </div>
    </div>
  );
}
