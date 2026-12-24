// Purchase entry (4.6 simpan_pembelian) and its Koreksi (4.6 koreksi_pembelian): supplier, nota number
// with the duplicate check, dates, lines in the units bought, PPN preview from @pos/hitung (the same
// arithmetic the database runs, so total_tampil agrees to the rupiah), the faktur masukan when it came with
// the goods, and the money: pay now from the drawer or the bank, or attach counter cash-outs already made
// (kas pembelian tunai). A kasir_senior sends with the owner's approval (kind 'pembelian', the payload as
// the rincian). The stock and the debt are written by the database; nothing is computed here but the preview.
// [rev 3.13 re-check] (decision 281) One request key per purchase (useNiat, storage name `pembelian-baru`, or `koreksi-<id>` for a
// Koreksi): kept after a refusal (also the resend with the owner's approval, or with "Ini nota berbeda"), ended at ok. When the outcome
// is unknown the purchase is FROZEN with its key: every field and the store select are locked; only "Kirim ulang" (the same request)
// or "Periksa" (what the database stored) is possible. It comes back frozen after leaving the screen (the whole form is kept in the
// intent's display copy), and an ok that landed meanwhile is shown once on return. An approval decided after the screen was left sends nothing.
// [rev 3.50] (decision 358) "Terima barang" of a PO opens `/pembelian/baru?po=<id>`: the form pre-filled from the PO's open lines (formDariPo),
// the supplier and the price basis fixed to the PO's, each line linked (po_baris_id) and the payload naming po_id. Each line shows its PO line
// and what differs (not in the PO, more than open, a higher price; money attached differs too). An admin's or a senior's purchase that
// matches saves without the owner's approval; with a difference it asks first, as before. The database decides: a PO_TIDAK_COCOK with
// perlu_persetujuan (the open quantity changed meanwhile) opens the approval and the PO is read again. The owner never asks. The PO link is
// part of the form, so a purchase restored frozen keeps it; a purchase of this screen still kept in the tab is restored before any PO opens.
import { type DataKoreksiPembelian, type DataSimpanPembelian, type Jawaban, PESAN_KODE } from "@pos/kontrak";
import { cari as cariBarang } from "@pos/cari";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { BarisKatalog, KasPembelianTunai, PembelianDetail, PengaturanPajakBaris, Supplier } from "../data/jenis.ts";
import { jawabanLokal, kunciBaru } from "../data/kirim.ts";
import { type FormBeli, formDariPembelian, ikutHitungan, muatanPembelian, pratinjauPembelian } from "../data/pembelian.ts";
import { type BedaPo, bedaPo, formDariPo, LABEL_BEDA, LABEL_STATUS_PO, type PoDetail } from "../data/po.ts";
import { qtyMasukan, qtyTampil, rupiah, tanggalWib } from "../data/waktu.ts";
import { BannerBelumPasti, DaftarPeringatan, GerbangPembelian, geserHari, IsianFaktur, judulDppKosong, judulTolakSupplier, PilihSupplier, periksaNiat, tolakDppKosong } from "../komponen/beli.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, niatTersimpan, useNiat } from "../komponen/niat.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { KotakQty } from "../komponen/KotakQty.tsx";
import { adaUangSalah, fokusUangSalah, InputUang, Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

const formKosong = (hari: string): FormBeli => ({
  supplierId: "", supplierPkp: null, nomorNota: "", tanggalNota: hari, tanggalTerima: hari, caraBayar: "tempo", jatuhTempo: "",
  hargaTermasukPpn: false, baris: [], faktur: null, kasTunai: [], bayar: null, catatan: "",
});

export function HalPembelianBaru() {
  return <GerbangPembelian><MuatPembelianBaru /></GerbangPembelian>;
}

/** The storage name of the new purchase's intent (useNiat). */
const SIMPAN_BARU = "pembelian-baru";

function MuatPembelianBaru() {
  const [param] = useSearchParams();
  const idPo = param.get("po");
  if (!idPo) return <FormPembelian lama={null} poAwal={null} />;
  return <MuatPoBeli key={idPo} id={idPo} />;
}

/** [rev 3.50] (decision 358) `/pembelian/baru?po=<id>`: the PO read first (this store's, approved and open), then the form filled from it. */
function MuatPoBeli({ id }: { id: string }) {
  const { adapter, tokoAktif, saya } = useApp();
  const baca = useBaca();
  const toko = tokoAktif!.toko.id;
  // a purchase of this screen still kept in the tab (frozen, or an ok answer waiting to be shown) comes first: the form restores it as it was
  // sent, with its own PO link or none
  const [tersimpan] = useState(() => niatTersimpan(saya?.uid ?? "", toko, SIMPAN_BARU).length > 0);
  const [po, setPo] = useState<PoDetail | null | undefined>(undefined);
  const [pesan, setPesan] = useState<string | null>(null);
  useEffect(() => {
    if (tersimpan) return;
    void baca(() => adapter.detailPo(toko, id)).then((h) => (h.ok ? setPo(h.nilai) : setPesan(h.pesan)));
  }, [adapter, baca, toko, id, tersimpan]);
  if (tersimpan) return <FormPembelian lama={null} poAwal={null} />;
  if (pesan) return <PesanInfo warna="kuning">{pesan}</PesanInfo>;
  if (po === undefined) return <p className="text-slate-500">Memuat…</p>;
  if (po === null) return <PesanInfo warna="kuning">{PESAN_KODE.PO_TIDAK_DITEMUKAN}.</PesanInfo>;
  if (po.po.status !== "disetujui") {
    return <PesanInfo warna="kuning">{PESAN_KODE.PO_TIDAK_TERBUKA} (PO {po.po.nomor}: {LABEL_STATUS_PO[po.po.status]}).</PesanInfo>;
  }
  return <FormPembelian lama={null} poAwal={po} />;
}

/** /pembelian/:id/koreksi: the owner's Koreksi of a purchase, starting from the old one. */
export function HalKoreksiPembelian() {
  return <GerbangPembelian><MuatKoreksi /></GerbangPembelian>;
}

function MuatKoreksi() {
  const { adapter, tokoAktif } = useApp();
  const baca = useBaca();
  const { id = "" } = useParams();
  const [lama, setLama] = useState<PembelianDetail | null | undefined>(undefined);
  const [pesan, setPesan] = useState<string | null>(null);
  useEffect(() => {
    void baca(() => adapter.pembelianById(tokoAktif!.toko.id, id)).then((h) => (h.ok ? setLama(h.nilai) : setPesan(h.pesan)));
  }, [adapter, baca, tokoAktif, id]);
  if (tokoAktif!.peran !== "pemilik") return <PesanInfo warna="kuning">Koreksi pembelian hanya oleh pemilik.</PesanInfo>;
  if (pesan) return <PesanInfo warna="kuning">{pesan}</PesanInfo>;
  if (lama === undefined) return <p className="text-slate-500">Memuat…</p>;
  if (lama === null || lama.jenis !== "pembelian") return <PesanInfo warna="kuning">Pembelian tidak ditemukan.</PesanInfo>;
  return <FormPembelian key={lama.id} lama={lama} poAwal={null} />;
}

interface Hasil {
  id: string;
  nomor: string;
  total: number;
  sisa: number;
  peringatan: Jawaban["peringatan"];
  tambahan: string | null;
  /** [rev 3.50] the PO this purchase received, for "Buka PO" */
  poId: string | null;
}

/** The one intent of this form. Its display copy is the banner's label and the form as it was sent. */
const NAMA = "simpan";
/** Items the picker lists at most (each with its units); the rest is counted ("dan N lainnya"). */
const BATAS_PILIHAN = 15;
interface Tampil { label: string; f: FormBeli; alasan: string }

/** [rev 3.47] (decision 330) The form an admin's NEW purchase is built from: never a payment from the drawer (only the resend of a restored request sends one). */
export function formBeliBaru(f: FormBeli, admin: boolean): FormBeli {
  return admin && f.bayar?.tempat === "laci" ? { ...f, bayar: null } : f;
}

function FormPembelian({ lama, poAwal }: { lama: PembelianDetail | null; poAwal: PoDetail | null }) {
  const { adapter, tokoAktif, katalog: kat, tokoJual } = useApp();
  const baca = useBaca();
  const navigate = useNavigate();
  const toko = tokoAktif!.toko.id;
  const niat = useNiat(toko, { simpan: lama ? `koreksi-${lama.id}` : SIMPAN_BARU, tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const peran = tokoAktif!.peran;
  // [rev 3.47] (decision 330) the admin is the non-owner path too (the owner's approval first), and never pays from the drawer
  const admin = peran === "admin";
  const senior = peran === "kasir_senior" || admin;
  const hari = tanggalWib(new Date());
  const [supplier, setSupplier] = useState<Supplier[]>([]);
  const [pajak, setPajak] = useState<PengaturanPajakBaris[]>([]);
  // the item picker uses the device catalogue and the search of the Kasir screen (see `Barang dibeli`), not a read of its own
  useSyncExternalStore((f) => kat.dengar(f), () => kat.nomorVersi);
  // "gagal" = no copy at all; "siap" with `katGalat` = a copy is searched although it could not be brought up to date
  const [katMuat, setKatMuat] = useState<"memuat" | "siap" | "gagal">("memuat");
  const [katGalat, setKatGalat] = useState<string | null>(null);
  const [katUlang, setKatUlang] = useState(0);
  const [kas, setKas] = useState<KasPembelianTunai[]>([]);
  const [pesan, setPesan] = useState<string | null>(null);
  // a purchase restored frozen (this screen was left and opened again) shows its form, locked, as it was sent
  const [pulih] = useState<Tampil | null>(() => (niat.tidakPasti(NAMA) ? ((niat.tampilnya(NAMA) as Tampil | undefined) ?? null) : null));
  const [f, setF] = useState<FormBeli>(() => pulih?.f ?? (lama ? formDariPembelian(lama, hari) : poAwal ? formDariPo(poAwal, hari) : formKosong(hari)));
  const [cari, setCari] = useState("");
  const [ganda, setGanda] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [hasil, setHasil] = useState<Hasil | null>(null);
  const [minta, setMinta] = useState<{ jenis: "pembelian" | "koreksi_pembelian"; rincian: Record<string, unknown>; muatan: Record<string, unknown> } | null>(null);
  const [alasan, setAlasan] = useState(pulih?.alasan ?? "");
  /** [rev 3.56] the 0 in the faktur's DPP was typed (the form keeps 0 for an empty box too; what was sent with a 0 had it typed) */
  const [dppNol, setDppNol] = useState(pulih?.f.faktur?.dpp === 0);
  const beku = niat.tidakPasti(NAMA);
  const kunciForm = beku || niat.sibuk;
  // [rev 3.50] (decision 358) the PO this purchase receives, as last read: its open lines and prices, for the differences shown and for
  // whether an admin or a senior must ask the owner first (read again after a refusal about the PO)
  const idPo = lama ? null : (f.poId ?? null);
  const [po, setPo] = useState<PoDetail | null>(() => (poAwal && poAwal.po.id === idPo ? poAwal : null));
  const muatPo = useCallback(async () => {
    if (!idPo) return;
    const h = await baca(() => adapter.detailPo(toko, idPo));
    if (h.ok) setPo(h.nilai);
  }, [adapter, baca, toko, idPo]);
  useEffect(() => {
    if (idPo && po?.po.id !== idPo) void muatPo();
    // when the form names another PO (a purchase restored frozen)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idPo]);
  const sup = supplier.find((s) => s.id === f.supplierId) ?? null;
  const pkpEfektif = sup ? (sup.pkp ?? f.supplierPkp) : null;
  // [rev 3.50] (decision 364) with the supplier's PKP as the database will take it (decision 359)
  const beda = useMemo(() => (idPo && po?.po.id === idPo ? bedaPo(f, po, pkpEfektif) : null), [f, po, idPo, pkpEfektif]);
  // an admin or a senior asks the owner first, except for a purchase that matches its PO (decision 358); with the PO not read the database
  // decides (PO_TIDAK_COCOK with perlu_persetujuan opens the approval)
  const perluSetuju = senior && (!idPo || (beda !== null && !beda.cocok));
  // [rev 3.47] a restored request sent from the drawer before this member was made admin shows "laci" while it is frozen; once it ends
  // (ok, refused, or settled by Periksa) an admin's form drops it: "Tidak", so the admin chooses again
  useEffect(() => {
    if (!beku && admin) setF((x) => (x.bayar?.tempat === "laci" ? { ...x, bayar: null } : x));
  }, [beku, admin]);

  useEffect(() => {
    void (async () => {
      const h = await baca(() => Promise.all([adapter.daftarSupplier(toko, "", 500, 0), adapter.pengaturanPajak(toko), adapter.kasPembelianTunai(toko, geserHari(hari, -31))]));
      if (!h.ok) return setPesan(h.pesan);
      const [s, p, ks] = h.nilai;
      setSupplier(s);
      setPajak(p);
      setKas(ks.filter((x) => x.sisa > 0));
    })();
  }, [adapter, baca, toko, hari]);
  // the catalogue copy of this store, brought up to date (paged by the shared catalogue, not one read of a fixed size)
  useEffect(() => {
    let batal = false;
    setKatMuat("memuat");
    setKatGalat(null);
    void baca(() => kat.pastikan(toko)).then((h) => {
      if (batal) return;
      if (h.ok) {
        setKatMuat("siap");
        // only for the "ada di <toko>" hint: the copies of the other stores this person sells in (as Kasir), best effort; their items are never offered here
        for (const k of tokoJual) if (k.toko.id !== toko) kat.pastikan(k.toko.id).catch(() => undefined);
        return;
      }
      if (h.masukUlang) setPesan("Masuk ulang");
      setKatGalat(h.pesan);
      // a copy already in memory or storage keeps being searched (as Kasir does); without any copy the search is hidden
      setKatMuat(kat.adaSalinan(toko) ? "siap" : "gagal");
    });
    return () => { batal = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kat, toko, katUlang, baca]);

  const pratinjau = useMemo(() => (f.baris.length && sup ? pratinjauPembelian(pajak, f, pkpEfektif) : null), [pajak, f, sup, pkpEfektif]);
  const total = pratinjau?.ok ? pratinjau.hasil.total : 0;
  // [rev 3.56] the form as shown and sent (a purchase restored frozen shows exactly what was sent)
  const fKini = beku ? f : ikutHitungan(f, pratinjau);
  // [rev 3.56] the faktur's DPP as its box shows it: null = empty (emptied, or the lines give no amount), which blocks the save; a 0 only when typed
  const dppKini = fKini.faktur ? (fKini.faktur.dpp === 0 && !dppNol ? null : fKini.faktur.dpp) : null;
  // the shared search (packages/cari), as Kasir and Penyesuaian call it: this store's active items, by code, name, words in any order and the
  // old Toqoo name; one entry per active selling unit of each item found, as the list always had
  const versiKat = kat.nomorVersi;
  const teksCari = cari.trim();
  const hasilCari = useMemo(
    () => (teksCari && katMuat === "siap" ? cariBarang(kat.indeksCari, teksCari, { batas: BATAS_PILIHAN, toko: [toko] }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kat, versiKat, teksCari, toko, katMuat],
  );
  const cocok = useMemo(
    () => (hasilCari?.hasil ?? []).map((h) => ({ h, satuan: kat.satuan(h.item.id) })).filter((x) => x.satuan.length),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasilCari, versiKat],
  );
  const lainnya = hasilCari ? Math.max(0, hasilCari.jumlahCocok - hasilCari.hasil.length) : 0;
  // nothing found here: say so, and name the store whose (already loaded) catalogue has it; the item is never taken from there
  const tokoLain = useMemo(() => {
    if (!hasilCari || cocok.length || !teksCari) return [];
    return tokoJual.filter((k) => k.toko.id !== toko && kat.adaSalinan(k.toko.id) && cariBarang(kat.indeksCari, teksCari, { batas: 1, toko: [k.toko.id] }).hasil.length > 0).map((k) => k.toko.nama);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasilCari, cocok, teksCari, tokoJual, toko, versiKat]);

  const ubah = (p: Partial<FormBeli>) => { setF((x) => ({ ...x, ...p })); setTolak(null); };
  /** [rev 3.56] The user changed DPP or PPN of the faktur, readable or not: that figure stops following the lines, as it is shown now. A readable
   *  text is then taken by IsianFaktur's `ubah`; this is for the text it does not hand up. */
  const ketikFaktur = (k: "dpp" | "ppn") => {
    const kini = fKini.faktur;
    if (!kini) return;
    setF((x) => (x.faktur && !x.faktur[`${k}Diketik`] ? { ...x, faktur: { ...x.faktur, [k]: kini[k], [`${k}Diketik`]: true } } : x));
  };
  const pilihSupplier = (idS: string) => {
    const s = supplier.find((x) => x.id === idS);
    ubah({ supplierId: idS, supplierPkp: null, hargaTermasukPpn: s?.hargaTermasukPpn ?? false, faktur: null });
    setGanda(null);
  };
  const tambahBaris = (b: BarisKatalog) => {
    // [rev 3.50] (decision 369) in a Koreksi of a PO receipt, an item added again (its linked line removed, also to change its unit) takes
    // back the first of the old purchase's PO lines of that item no line links now (step 4a, decision 371: no line of the PO may end
    // more open than before; in a Koreksi another unit is a difference the owner's approval covers, decision 367). [rev 3.50] A free one of the same
    // unit first, then one of another unit.
    const dipakai = new Set(f.baris.map((x) => x.poBarisId).filter((x): x is string => !!x));
    const bebas = lama?.poId ? lama.baris.filter((x) => x.barangId === b.barangId && x.poBarisId && !dipakai.has(x.poBarisId)) : [];
    // [rev 3.56] also on "Terima barang": an item added again takes back the PO's first open line of the same item and unit that no line links
    // (only the same unit: outside a Koreksi the database refuses another unit on a PO line)
    const terbuka = idPo && po?.po.id === idPo ? po.baris.find((x) => x.barangId === b.barangId && x.satuanJualId === b.satuanJualId && Number(x.qtySisa) > 0 && !dipakai.has(x.id)) : undefined;
    const poBarisId = terbuka?.id ?? (bebas.find((x) => x.satuanJualId === b.satuanJualId) ?? bebas[0])?.poBarisId ?? null;
    ubah({ baris: [...f.baris, { kunci: kunciBaru(), barangId: b.barangId, satuanJualId: b.satuanJualId, kode: b.kode, nama: b.nama, satuan: b.satuan,
      isi: b.isi, qty: "1", qtyTeks: "1", harga: 0, ...(poBarisId ? { poBarisId } : {}) }] });
    setCari("");
  };
  // [rev 3.50] (decision 371) Koreksi step 4a: the replacement would make a line of the PO more open than before. A form-level message
  // (the PO number is not read on a Koreksi, so it is not named): lowering what was received from a PO is a cancel and a new entry
  const judulTolak = tolak?.kode === "MUATAN_TIDAK_VALID" && tolak.rincian?.kolom === "pengganti.po_baris_id"
    ? "Koreksi tidak boleh mengurangi jumlah yang tercatat diterima dari PO. Untuk menguranginya, batalkan pembelian ini lalu input ulang."
    : judulDppKosong(tolak) ?? judulTolakSupplier(tolak);
  const ubahBaris = (i: number, p: Partial<FormBeli["baris"][number]>) => ubah({ baris: f.baris.map((b, k) => (k === i ? { ...b, ...p } : b)) });

  const periksaGanda = async () => {
    setGanda(null);
    if (!f.supplierId || !f.nomorNota.trim()) return;
    const h = await baca(() => adapter.pembelianByNomor(toko, f.supplierId, f.nomorNota.trim().toLowerCase()));
    if (!h.ok) return;
    const dibalik = new Set(h.nilai.filter((x) => x.jenis === "pembalikan").map((x) => x.membalikPembelianId));
    const aktif = h.nilai.filter((x) => x.jenis === "pembelian" && !dibalik.has(x.id) && x.id !== lama?.id);
    if (aktif.length) setGanda(`Nota ${aktif[0]!.nomorNota} dari supplier ini sudah tercatat (${aktif[0]!.tanggalNota}, ${rupiah(aktif[0]!.total)}).`);
  };

  /** Show the ok answer of the purchase (also one that landed while this screen was closed). */
  const tampilkanHasil = (jawaban: Jawaban) => {
    if (lama) {
      const d = jawaban.data as DataKoreksiPembelian;
      setHasil({ id: d.pembelian_baru.pembelian.id, nomor: d.pembelian_baru.pembelian.nomor_nota, total: d.pembelian_baru.pembelian.total,
        sisa: d.pembelian_baru.pembelian.sisa_utang, peringatan: jawaban.peringatan,
        tambahan: `Pembayaran dipindah ${rupiah(d.pindahan)}${d.kredit_supplier ? `, kredit supplier ${rupiah(d.kredit_supplier)}` : ""}.`, poId: null });
    } else {
      const d = jawaban.data as DataSimpanPembelian;
      setHasil({ id: d.pembelian.id, nomor: d.pembelian.nomor_nota, total: d.pembelian.total, sisa: d.pembelian.sisa_utang, peringatan: jawaban.peringatan,
        tambahan: d.po ? `PO ${d.po.nomor}: ${LABEL_STATUS_PO[d.po.status]}.` : null, poId: d.po?.id ?? null });
    }
  };
  /** The purchase is done (the answer is ok, from the send or from Periksa): its key ends here. */
  const selesai = (jawaban: Jawaban) => {
    niat.selesai(NAMA);
    tampilkanHasil(jawaban);
  };
  // an ok answer that arrived while this screen was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA);
    if (!x) return;
    niat.buangHasilTertunda(NAMA);
    if (x.tolak) {
      setTolak(x.jawaban as Jawaban);
      return setTolakUntuk(untukTolak(x.jawaban as Jawaban, (x.tampil as Tampil | undefined)?.label));
    }
    tampilkanHasil(x.jawaban as Jawaban);
    // once, when the screen is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const urus = (h: HasilTulis<Record<string, unknown>>, terkirim?: Record<string, unknown>) => {
    if (h.jenis === "ok") selesai(h.jawaban);
    else if (h.jenis === "tolak") {
      setTolak(h.jawaban);
      if (idPo && h.jawaban.kode.startsWith("PO_")) void muatPo();
      // [rev 3.50] (decision 358) the purchase does not match its PO (as the database sees it now): the owner's approval of exactly what was
      // sent, then the same request with persetujuan_id under the same key
      const m = terkirim ?? niat.tertahan(NAMA)?.muatan;
      if (h.jawaban.kode === "PO_TIDAK_COCOK" && h.jawaban.rincian?.perlu_persetujuan === true && senior && !lama && m && !m.persetujuan_id) {
        const { versi: _v, persetujuan_id: _p, ...rincian } = m;
        setMinta({ jenis: "pembelian", rincian, muatan: m });
      }
    }
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the purchase is frozen; the banner offers the same request again
  };

  const kirimMuatan = async (muatan: Record<string, unknown>) => {
    setTolak(null);
    setF(fKini);
    // the form as it is now is kept with the intent: a screen opened again shows it, locked, if the outcome is unknown
    const salinan: Tampil = { label: `${lama ? "Koreksi pembelian" : "Pembelian"} nota ${f.nomorNota.trim()}, ${rupiah(total)}`, f: fKini, alasan };
    urus(await niat.tulis(NAMA, lama ? "koreksi_pembelian" : "simpan_pembelian", muatan, salinan), muatan);
  };
  const ulang = async () => {
    setPesan(null);
    setTolak(null);
    urus(await niat.ulang(NAMA, lama ? "koreksi_pembelian" : "simpan_pembelian"));
  };
  /** After an unknown outcome: what the database stored under the kept key (only an ok answer counts as arrived). */
  const periksa = async () => {
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, NAMA);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesai(j);
  };

  const simpan = async (dokumenLain = false) => {
    if (niat.tertutup(NAMA)) return;   // [rev 3.56] a press right after the ok, while the old form is still there, is not a second purchase
    setPesan(null);
    if (!sup) return setPesan("Pilih supplier");
    if (!f.nomorNota.trim()) return setPesan("Nomor nota wajib diisi");
    if (!f.baris.length) return setPesan("Tambahkan barang");
    if (!pratinjau?.ok) return setPesan("Periksa baris yang salah");
    if (lama && !alasan.trim()) return setPesan("Alasan koreksi wajib diisi");
    const diketahui = sup.pkp !== null;
    const aksi = lama ? "koreksi_pembelian" : "simpan_pembelian";
    const tanpaDpp = fKini.faktur !== null && dppKini === null;
    // [rev 3.56] an unreadable amount is refused before the owner is asked: the approval keeps the payload it was opened with, so an amount
    // corrected behind the dialog would not be the one approved and saved (without an approval useKirim refuses the send itself)
    if ((lama || perluSetuju || tanpaDpp) && adaUangSalah()) {
      fokusUangSalah();
      return setTolak(jawabanLokal(aksi, "", "MUATAN_TIDAK_VALID", { kolom: "uang", lokal: true }));
    }
    // [rev 3.56] an empty DPP box is not a DPP of Rp 0
    if (tanpaDpp) return setTolak(tolakDppKosong(aksi));
    if (lama) {
      const pengganti = muatanPembelian(fKini, total, { supplierPkpDiketahui: diketahui, dokumenLain, pengganti: true });
      setMinta({ jenis: "koreksi_pembelian", rincian: { pengganti }, muatan: { versi: 1, pembelian_id: lama.id, alasan: alasan.trim(), pengganti } });
      return;
    }
    const muatan = muatanPembelian(formBeliBaru(fKini, admin), total, { supplierPkpDiketahui: diketahui, dokumenLain });
    if (perluSetuju) {
      const { versi: _v, ...rincian } = muatan;
      setMinta({ jenis: "pembelian", rincian, muatan });
      return;
    }
    await kirimMuatan(muatan);
  };

  if (hasil) {
    return (
      <div className="flex max-w-3xl flex-col gap-2">
        <Judul>{lama ? "Koreksi pembelian" : "Pembelian baru"}</Judul>
        <PesanInfo warna="hijau">Pembelian {hasil.nomor} disimpan. Total {rupiah(hasil.total)}, sisa utang {rupiah(hasil.sisa)}. {hasil.tambahan ?? ""}</PesanInfo>
        <DaftarPeringatan peringatan={hasil.peringatan} />
        <div className="flex gap-2">
          <Tombol onClick={() => navigate(`/pembelian/${hasil.id}`)}>Buka pembelian</Tombol>
          {hasil.poId ? <Tombol varian="kedua" onClick={() => navigate(`/po/${hasil.poId}`)}>Buka PO</Tombol> : null}
          {!lama ? <Tombol varian="kedua" onClick={() => { setHasil(null); setF(formKosong(hari)); setGanda(null); }}>Pembelian lain</Tombol> : null}
          <Tombol varian="kedua" onClick={() => navigate("/pembelian")}>Daftar pembelian</Tombol>
        </div>
      </div>
    );
  }

  const bisaFaktur = pkpEfektif === true;
  return (
    <div className="flex max-w-6xl flex-col gap-3">
      <Judul kanan={<Link className="text-sm text-blue-700 underline" to={lama ? `/pembelian/${lama.id}` : "/pembelian"}>Kembali</Link>}>
        {lama ? `Koreksi pembelian ${lama.nomorNota}` : "Pembelian baru"}
      </Judul>
      {senior && !idPo ? <PesanInfo>{admin ? "Admin" : "Kasir senior"}: pembelian disimpan setelah pemilik menyetujui.</PesanInfo> : null}
      {idPo ? <InfoPo idPo={idPo} nomor={po?.po.nomor ?? null} beda={beda} senior={senior} /> : null}
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {beku ? (
        <BannerBelumPasti label={(niat.tampilnya(NAMA) as Tampil | undefined)?.label} sebutan={lama ? "koreksi pembelian" : "pembelian"} sibuk={niat.sibuk}
          onUlang={() => void ulang()} onPeriksa={() => void periksa()} />
      ) : null}
      <fieldset disabled={kunciForm} className="flex flex-col gap-3">
        <section aria-label="Nota supplier" className="grid grid-cols-2 gap-2 rounded bg-white p-3 sm:grid-cols-4">
          {lama ? <div className="text-sm">Supplier<div className="font-semibold">{lama.supplierNama}</div></div>
            : idPo ? <div className="text-sm">Supplier<div className="font-semibold" data-testid="supplier-po">{sup?.nama ?? po?.po.supplierNama ?? ""}</div></div>
            : <PilihSupplier daftar={supplier.filter((s) => s.aktif && !s.ekspedisi)} nilai={f.supplierId} ubah={pilihSupplier} />}
          {sup && sup.pkp === null ? (
            <label className="flex flex-col text-sm">Supplier PKP? (sekali, disimpan)
              <select aria-label="Supplier PKP" className="rounded border px-2 py-1" value={f.supplierPkp === null ? "" : f.supplierPkp ? "ya" : "tidak"}
                onChange={(e) => ubah({ supplierPkp: e.target.value === "" ? null : e.target.value === "ya", faktur: null })}>
                <option value="">– pilih –</option><option value="ya">Ya, PKP</option><option value="tidak">Tidak</option>
              </select>
            </label>
          ) : null}
          <label className="flex flex-col text-sm">Nomor nota supplier
            <input aria-label="Nomor nota" maxLength={60} className="rounded border px-2 py-1" value={f.nomorNota} onChange={(e) => ubah({ nomorNota: e.target.value })} onBlur={() => void periksaGanda()} />
          </label>
          <label className="flex flex-col text-sm">Tanggal nota<input aria-label="Tanggal nota" type="date" max={hari} className="rounded border px-2 py-1" value={f.tanggalNota} onChange={(e) => ubah({ tanggalNota: e.target.value })} /></label>
          <label className="flex flex-col text-sm">Tanggal barang diterima<input aria-label="Tanggal terima" type="date" max={hari} className="rounded border px-2 py-1" value={f.tanggalTerima} onChange={(e) => ubah({ tanggalTerima: e.target.value })} /></label>
          <label className="flex flex-col text-sm">Cara bayar
            <select aria-label="Cara bayar" className="rounded border px-2 py-1" value={f.caraBayar} onChange={(e) => ubah({ caraBayar: e.target.value as FormBeli["caraBayar"], jatuhTempo: "" })}>
              <option value="tempo">Tempo (utang)</option><option value="tunai">Tunai</option>
            </select>
          </label>
          {f.caraBayar === "tempo" ? (
            <label className="flex flex-col text-sm">Jatuh tempo (kosong = tempo supplier{sup ? `, ${sup.syaratToko?.tempoHari ?? sup.tempoHari} hari` : ""})
              <input aria-label="Jatuh tempo" type="date" className="rounded border px-2 py-1" value={f.jatuhTempo} onChange={(e) => ubah({ jatuhTempo: e.target.value })} />
            </label>
          ) : null}
          {/* [rev 3.50] (decision 369) a Koreksi of a PO receipt keeps the PO's price basis too (another basis: a hard PO_TIDAK_COCOK) */}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Harga termasuk PPN" checked={f.hargaTermasukPpn} disabled={!!idPo || !!lama?.poId} onChange={(e) => ubah({ hargaTermasukPpn: e.target.checked })} />Harga di nota sudah termasuk PPN</label>
          <label className="flex flex-col text-sm sm:col-span-2">Catatan<input aria-label="Catatan pembelian" maxLength={200} className="rounded border px-2 py-1" value={f.catatan} onChange={(e) => ubah({ catatan: e.target.value })} /></label>
        </section>
        {ganda ? <PesanInfo warna="kuning">{ganda}</PesanInfo> : null}

        <section aria-label="Barang dibeli" className="rounded bg-white p-3">
          <div className="relative mb-2 w-96">
            {katMuat === "gagal" ? (
              <PesanInfo warna="kuning">
                <div>Katalog barang tidak bisa dimuat, jadi barang belum bisa dicari.{katGalat && katGalat !== "Tidak ada koneksi" ? ` ${katGalat}.` : ""}</div>
                <Tombol varian="kedua" className="mt-1" onClick={() => setKatUlang((x) => x + 1)}>Coba lagi</Tombol>
              </PesanInfo>
            ) : (
              <>
                {katGalat ? (
                  <PesanInfo warna="kuning">
                    <div>Katalog barang tidak bisa diperbarui; yang dicari adalah salinan terakhir di perangkat.</div>
                    <Tombol varian="kedua" className="mt-1" onClick={() => setKatUlang((x) => x + 1)}>Coba lagi</Tombol>
                  </PesanInfo>
                ) : null}
                <input aria-label="Cari barang" placeholder="Cari kode atau nama barang toko ini" autoComplete="off" className="w-full rounded border px-2 py-1" value={cari} onChange={(e) => setCari(e.target.value)} />
                {katMuat === "memuat" ? <div className="text-xs text-slate-500">Memuat katalog…</div> : null}
              </>
            )}
            {cocok.length ? (
              <ul className="absolute z-10 max-h-96 w-full overflow-auto rounded border bg-white shadow" aria-label="Pilihan barang">
                {hasilCari?.perkiraan ? <li className="px-2 py-1 text-xs text-slate-500">Mungkin maksud:</li> : null}
                {cocok.map(({ h, satuan }) => (
                  <li key={h.item.id}>
                    {satuan.map((b) => (
                      <button key={b.satuanJualId} type="button" className="block w-full px-2 py-1 text-left text-sm hover:bg-slate-100" onClick={() => tambahBaris(b)}>
                        {b.kode} · {b.nama} · {b.satuan}{Number(b.isi) !== 1 ? ` (isi ${qtyTampil(b.isi)} ${b.satuanDasar})` : ""}
                      </button>
                    ))}
                    {h.bidangLain.includes("namaLain") && h.item.namaLain?.length ? <div className="px-2 pb-1 text-xs text-slate-500">Nama di Toqoo: {h.item.namaLain.join(", ")}</div> : null}
                  </li>
                ))}
                {lainnya > 0 ? <li className="px-2 py-1 text-xs text-slate-500">… dan {lainnya} lainnya, ketik lebih lengkap</li> : null}
              </ul>
            ) : null}
            {hasilCari && !cocok.length ? (
              <div className="mt-1 text-sm text-slate-600" role="status">
                Barang tidak ditemukan di toko ini{tokoLain.length ? ` (ada di ${tokoLain.join(", ")})` : ""}
              </div>
            ) : null}
          </div>
          <table className="w-full text-sm" aria-label="Baris pembelian">
            <thead><tr className="border-b text-left"><th>#</th><th>Barang</th><th>Satuan</th><th>Qty</th><th>Harga satuan (nota)</th>{beda ? <th>PO</th> : null}<th className="text-right">Jumlah</th><th className="text-right">PPN</th><th /></tr></thead>
            <tbody>
              {f.baris.map((b, i) => {
                const hb = pratinjau?.ok ? pratinjau.hasil.baris[i] : undefined;
                return (
                  <tr key={b.kunci} className="border-b align-top">
                    <td>{i + 1}</td>
                    <td>{b.kode} · {b.nama}</td>
                    <td>{b.satuan}</td>
                    <td><KotakQty titikKoma aria-label={`Qty baris ${i + 1}`} className={`w-20 rounded border px-1 ${b.qty === null ? "border-red-500" : ""}`} value={b.qtyTeks}
                      onTeks={(t) => ubahBaris(i, { qtyTeks: t, qty: qtyMasukan(t) })} /></td>
                    <td className="w-40"><InputUang id={`harga-${b.kunci}`} label={`Harga baris ${i + 1}`} nilai={b.harga} ubah={(n) => ubahBaris(i, { harga: n })} /></td>
                    {beda ? <SelPo x={beda.baris[i]} no={i + 1} /> : null}
                    <td className="text-right">{hb ? rupiah(hb.jumlah) : "–"}</td>
                    <td className="text-right">{hb ? rupiah(hb.ppn) : "–"}</td>
                    <td><Tombol varian="kedua" aria-label={`Hapus baris ${i + 1}`} onClick={() => ubah({ baris: f.baris.filter((_, k) => k !== i) })}>×</Tombol></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {pratinjau && !pratinjau.ok ? (
            <PesanInfo warna="kuning">
              <div>Belum bisa dihitung: {PESAN_KODE[pratinjau.kode] ?? pratinjau.kode}{pratinjau.rincian?.baris ? ` (baris ${String(pratinjau.rincian.baris)})` : ""}</div>
              <div className="text-xs">Kode: <span className="font-mono">{pratinjau.kode}</span></div>
            </PesanInfo>
          ) : null}
          {pratinjau?.ok ? (
            <dl aria-label="Ringkasan pembelian" className="mt-2 grid w-80 grid-cols-2 gap-x-4 text-sm">
              <dt>Harga barang</dt><dd className="text-right">{rupiah(pratinjau.hasil.harga_jual)}</dd>
              <dt>PPN</dt><dd className="text-right" data-testid="ppn-pembelian">{rupiah(pratinjau.hasil.ppn)}</dd>
              <dt className="font-bold">Total nota</dt><dd className="text-right font-bold" data-testid="total-pembelian">{rupiah(pratinjau.hasil.total)}</dd>
              <dt>PPN dapat dikreditkan</dt><dd className="text-right">{pratinjau.hasil.ppn_dapat_dikreditkan ? "Ya" : "Tidak (masuk modal)"}</dd>
            </dl>
          ) : null}
        </section>

        {bisaFaktur ? (
          <section aria-label="Faktur pajak masukan" className="flex flex-col gap-2 rounded bg-white p-3">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" aria-label="Faktur pajak sudah diterima" checked={f.faktur !== null}
              // [rev 3.56] DPP and PPN follow the lines until typed (ikutHitungan); the NPWP is only what is typed from the faktur (decision 332)
              onChange={(e) => { setDppNol(false); ubah({ faktur: e.target.checked ? { nomor: "", tanggal: f.tanggalNota, dpp: 0, ppn: 0, npwp: "" } : null }); }} />Faktur pajak masukan sudah diterima (bisa dicatat nanti)</label>
            {fKini.faktur ? <IsianFaktur dppBolehKosong nilai={{ ...fKini.faktur, dpp: dppKini }} ketik={ketikFaktur} ubah={(n, bidang) => {
              if (bidang === "dpp") setDppNol(n.dpp === 0);
              ubah({ faktur: { ...n, dpp: n.dpp ?? 0, ...(bidang === "dpp" ? { dppDiketik: true } : {}), ...(bidang === "ppn" ? { ppnDiketik: true } : {}) } });
            }} /> : null}
          </section>
        ) : null}

        <section aria-label="Pembayaran pembelian" className="flex flex-col gap-2 rounded bg-white p-3">
          {!lama ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex flex-col text-sm">Bayar sekarang
                <select aria-label="Bayar sekarang" className="rounded border px-2 py-1" value={f.bayar?.tempat ?? ""}
                  onChange={(e) => ubah({ bayar: e.target.value ? { tempat: e.target.value as "laci" | "rekening", jumlah: f.bayar?.jumlah ?? 0, referensi: f.bayar?.referensi ?? "",
                    // an emptied box gets the total again; a typed amount and an unreadable text stay
                    diketik: !!f.bayar?.diketik && (f.bayar.jumlah > 0 || !!f.bayar.takTerbaca), takTerbaca: !!f.bayar?.takTerbaca } : null })}>
                  <option value="">Tidak</option>{admin && !(beku && f.bayar?.tempat === "laci") ? null : <option value="laci">Dari laci kasir</option>}<option value="rekening">Dari rekening bank</option>
                </select>
              </label>
              {f.bayar ? <>
                <InputUang id="jumlah-bayar-beli" label="Jumlah dibayar" nilai={fKini.bayar!.jumlah} ketik={(terbaca) => ubah({ bayar: { ...fKini.bayar!, diketik: true, takTerbaca: !terbaca } })}
                  ubah={(n) => ubah({ bayar: { ...f.bayar!, jumlah: n, diketik: true, takTerbaca: false } })} />
                <label className="flex flex-col text-sm">Referensi<input aria-label="Referensi bayar" maxLength={100} className="rounded border px-2 py-1" value={f.bayar.referensi} onChange={(e) => ubah({ bayar: { ...f.bayar!, referensi: e.target.value } })} /></label>
              </> : null}
            </div>
          ) : <p className="text-sm text-slate-500">Pembayaran pembelian lama dipindah ke pembelian pengganti; kelebihannya menjadi kredit supplier.</p>}
          {kas.length ? (
            <div className="text-sm">
              <p className="font-semibold">Uang laci yang sudah keluar untuk barang (kas pembelian tunai)</p>
              {kas.map((k) => {
                const pilih = f.kasTunai.find((x) => x.mutasiUangId === k.mutasiUangId);
                return (
                  <div key={k.mutasiUangId} className="flex items-end gap-2">
                    <label className="flex items-center gap-1"><input type="checkbox" aria-label={`Kaitkan kas ${k.tanggal} ${rupiah(k.sisa)}`} checked={!!pilih}
                      onChange={(e) => ubah({ kasTunai: e.target.checked ? [...f.kasTunai, { mutasiUangId: k.mutasiUangId, jumlah: Math.min(k.sisa, total || k.sisa) }] : f.kasTunai.filter((x) => x.mutasiUangId !== k.mutasiUangId) })} />
                      {k.tanggal} · {k.catatan ?? "tanpa catatan"} · sisa {rupiah(k.sisa)}</label>
                    {pilih ? <InputUang id={`kas-${k.mutasiUangId}`} label="Jumlah dikaitkan" nilai={pilih.jumlah}
                      ubah={(n) => ubah({ kasTunai: f.kasTunai.map((x) => (x.mutasiUangId === k.mutasiUangId ? { ...x, jumlah: n } : x)) })} /> : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>

        {lama ? (
          <label className="flex flex-col text-sm">Alasan koreksi<input aria-label="Alasan koreksi" maxLength={200} className="rounded border px-2 py-1" value={alasan} onChange={(e) => setAlasan(e.target.value)} /></label>
        ) : null}
        <PesanTolak jawaban={tolak} judul={judulTolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
        {tolak?.kode === "DOKUMEN_ADA_DI_TOKO_LAIN" && !senior ? (
          <PesanInfo warna="kuning">
            Nomor nota ini sudah tercatat di toko lain{tolak.rincian?.toko_kode ? ` (${String(tolak.rincian.toko_kode)})` : ""}. Barang dan utang tiap toko terpisah; simpan di toko ini hanya bila memang nota yang berbeda.
            <div className="mt-1"><Tombol varian="kedua" onClick={() => void simpan(true)}>Ini nota berbeda, simpan</Tombol></div>
          </PesanInfo>
        ) : null}
        <div className="flex gap-2">
          <Tombol disabled={!pratinjau?.ok} onClick={() => void simpan()}>
            {lama ? "Simpan koreksi" : perluSetuju ? "Minta persetujuan & simpan" : "Simpan pembelian"}{pratinjau?.ok ? ` (${rupiah(total)})` : ""}
          </Tombol>
        </div>
      </fieldset>
      {minta ? (
        <DialogPersetujuan toko={toko} jenisAksi={minta.jenis} rujukanId={lama?.id ?? null} rincian={minta.rincian} alasanAwal={lama ? alasan : admin ? "Pembelian oleh admin" : "Pembelian oleh kasir senior"}
          keterangan={`${sup?.nama ?? lama?.supplierNama ?? ""} · nota ${f.nomorNota} · ${rupiah(total)}${idPo && po ? ` · PO ${po.po.nomor}` : ""}`}
          onTutup={() => setMinta(null)}
          onDisetujui={(pid) => { const m = minta.muatan; setMinta(null); void kirimMuatan({ ...m, persetujuan_id: pid }); }} />
      ) : null}
    </div>
  );
}

/** [rev 3.50] (decision 358) Which PO this purchase receives, and whether it matches (for an admin or a senior: whether the owner is asked). */
function InfoPo({ idPo, nomor, beda, senior }: { idPo: string; nomor: string | null; beda: BedaPo | null; senior: boolean }) {
  const bagian: string[] = [];
  if (beda) {
    // [rev 3.50] (decision 364) the whole purchase first (decisions 359, 361), then the lines
    if (beda.supplierPkp) bagian.push(LABEL_BEDA.supplier_pkp);
    if (beda.tanggalNota) bagian.push(LABEL_BEDA.tanggal_nota);
    if (beda.tanggalTerima) bagian.push(LABEL_BEDA.tanggal_terima);
    for (const jenis of ["tidak_di_po", "isi", "qty", "harga"] as const) {
      const no = beda.baris.flatMap((x, i) => (x.beda.includes(jenis) ? [i + 1] : []));
      if (no.length) bagian.push(`${LABEL_BEDA[jenis]} (baris ${no.join(", ")})`);
    }
    if (beda.bayar) bagian.push("Ada pembayaran");
    if (beda.kasTunai) bagian.push("Ada kas pembelian tunai");
  }
  return (
    <PesanInfo warna={beda && !beda.cocok ? "kuning" : "biru"}>
      <div>Terima barang dari <Link className="underline" to={`/po/${idPo}`}>PO {nomor ?? ""}</Link></div>
      {beda ? (
        <div data-testid="cocok-po">
          {beda.cocok ? "Sesuai PO." : `Berbeda dengan PO: ${bagian.join("; ")}.`}
          {senior ? (beda.cocok ? " Tidak perlu persetujuan pemilik." : " Perlu persetujuan pemilik.") : ""}
        </div>
      ) : null}
    </PesanInfo>
  );
}

/** The PO cell of one line: the PO line's open quantity and price, and what differs. */
function SelPo({ x, no }: { x: BedaPo["baris"][number] | undefined; no: number }) {
  if (!x) return <td />;
  return (
    <td className="text-xs" data-testid={`po-baris-${no}`}>
      {x.po ? <div>Sisa {qtyTampil(x.po.qtySisa)} · {rupiah(x.po.hargaSatuan)}</div> : null}
      {x.beda.map((b) => <div key={b} className="font-semibold text-red-700">{LABEL_BEDA[b]}</div>)}
    </td>
  );
}
