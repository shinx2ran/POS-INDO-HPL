// Riwayat (8.2 RiwayatHariIni / Riwayat): today's notas of the store in the top bar, or a date range;
// a nota opens from NotaById and can be printed again (the same 5.4 object) or cancelled with approval.
import type { Jawaban } from "@pos/kontrak";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { alamatKirimAwal, notaUntukCetak, suratJalanUntukCetak, type NotaLengkapKontrak } from "../data/cetak.ts";
import type { BarisRiwayat, CatatanCoretax, NotaLengkap } from "../data/jenis.ts";
import { dibayarNota } from "../data/keranjang.ts";
import { teksPeringatan } from "../data/kabar-komisi.ts";
import { kunciBaru } from "../data/kirim.ts";
import { metodeTampil } from "../data/metode.ts";
import { ambilPeringatan } from "../data/titipan-peringatan.ts";
import { bidangTanggal, miripNomorNota, saring } from "../data/saring.ts";
import { rupiah, tanggalWib, waktuTampil } from "../data/waktu.ts";
import { periksaNiat } from "../komponen/beli.tsx";
import { CatatCoretax } from "../komponen/CatatCoretax.tsx";
import { Kertas } from "../komponen/Kertas.tsx";
import { KertasSuratJalan } from "../komponen/KertasSuratJalan.tsx";
import { PesanKasirPenuh, usePenolakanKasir } from "../komponen/Kerangka.tsx";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { BelumTercatat, type UntukTolak, untukTolak } from "../komponen/BelumTercatat.tsx";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { DialogPersetujuan } from "../komponen/Persetujuan.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import type { ModeKoreksi } from "./Kasir.tsx";

/** The most rows one read of the list brings (the read and the "Hanya N baris" note both use it). */
export const BATAS_RIWAYAT = 200;
const STATUS: Record<string, string> = { aktif: "", diganti: "diganti", dibatalkan: "dibatalkan" };
const PILIHAN_STATUS = [
  { nilai: "", label: "Semua" }, { nilai: "aktif", label: "Aktif" }, { nilai: "dibatalkan", label: "Dibatalkan" }, { nilai: "diganti", label: "Diganti" },
] as const;
/** What the search box looks at in a row: what the table shows, plus the plain status word and the date. */
const bidangRiwayat = (r: BarisRiwayat) => [
  r.nomor, r.pembeliNama, r.kasirNama, r.total, r.metode, metodeTampil(r.metode), r.status, r.asal === "kertas" ? "kertas" : null,
  r.sisaTempo > 0 ? r.sisaTempo : null, waktuTampil(r.waktu), ...bidangTanggal(r.tanggal),
];

const awalBesar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Arsip nota / Arsip surat jalan: the same list, opened view-only (no print, correction, cancel or Coretax). */
export type ModeArsip = "nota" | "surat_jalan";

/** View-only detail of the archive: the nota paper or its surat jalan layout, a switch between them, and Tutup. Reads only; writes nothing. */
function DetailArsip({ toko, baris, tutup, arsip }: { toko: string; baris: BarisRiwayat; tutup: () => void; arsip: ModeArsip }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const [nota, setNota] = useState<NotaLengkap | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  // the surat jalan layout is offered for an active nota only (the same condition as the print button in Riwayat)
  const bisaSuratJalan = baris.status === "aktif";
  const [lembar, setLembar] = useState<"nota" | "surat_jalan">(arsip === "surat_jalan" && bisaSuratJalan ? "surat_jalan" : "nota");
  useEffect(() => {
    void baca(() => adapter.notaById(toko, baris.notaId)).then((h) => (!h.ok ? setPesan(h.pesan) : h.nilai ? setNota(h.nilai) : setPesan("Nota tidak ditemukan")));
  }, [adapter, baca, toko, baris.notaId]);
  const sj = nota && lembar === "surat_jalan" ? (() => { const n = nota as unknown as NotaLengkapKontrak; return suratJalanUntukCetak(n, { alamatKirim: alamatKirimAwal(n), catatan: "" }, 1); })() : null;
  return (
    <div role="dialog" aria-label="Detail nota" className="dialog-latar fixed inset-0 z-30 flex justify-end bg-black/30">
      <div className="dialog-panel-sisi flex h-full w-full max-w-md flex-col gap-2 overflow-auto bg-white p-4">
        <div className="flex flex-wrap gap-2">
          <Tombol varian="kedua" onClick={tutup}>Tutup</Tombol>
          {bisaSuratJalan ? (
            <div role="group" aria-label="Tampilan" className="flex gap-1">
              <Tombol varian={lembar === "nota" ? "pilih" : "kedua"} aria-pressed={lembar === "nota"} onClick={() => setLembar("nota")}>Nota</Tombol>
              <Tombol varian={lembar === "surat_jalan" ? "pilih" : "kedua"} aria-pressed={lembar === "surat_jalan"} onClick={() => setLembar("surat_jalan")}>Surat jalan</Tombol>
            </div>
          ) : null}
        </div>
        {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
        {nota && baris.status !== "aktif" ? <PesanInfo>Nota ini sudah {baris.status}.</PesanInfo> : null}
        {nota && sj ? <div className="self-center border"><KertasSuratJalan c={sj} ukuran="thermal" tunggal /></div> : null}
        {nota && !sj ? <div className="self-center border"><Kertas c={notaUntukCetak(nota)} /></div> : null}
      </div>
    </div>
  );
}

/** Batalkan's request (useNiat): its name, the ok answer read here, and the copy kept with it (the refund method chosen, for a resend or the message). */
const NIAT_BATAL = "batal";
type DataBatal = { pengembalian: { jumlah: number } | null };
type Pengembalian = { metode: "tunai" | "transfer"; referensi: string | null };
type TampilBatal = { alasan: string; kembali: Pengembalian };

function DetailNota({ toko, baris, tutup, muatUlang }: { toko: string; baris: BarisRiwayat; tutup: () => void; muatUlang: () => void }) {
  const notaId = baris.notaId;
  const { adapter, aturCetakan, perangkat, tokoAktif } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const { kasir, penuh: kasirPenuh, setPenuh: setKasirPenuh } = usePenolakanKasir();
  const navigate = useNavigate();
  const [nota, setNota] = useState<NotaLengkap | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  // success notices (reprint queued, nota cancelled) are green; "Masuk ulang" and the like stay yellow
  const [pesanOk, setPesanOk] = useState(false);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.56] what a refusal that landed while this screen was closed was about */
  const [tolakUntuk, setTolakUntuk] = useState<UntukTolak | null>(null);
  const [minta, setMinta] = useState(false);
  const [alasan, setAlasan] = useState("");
  /** [rev 3.56] what the cashier must hand back after a Batalkan (the answer's `pengembalian`), under the cancel's own message only */
  const [kembalikan, setKembalikan] = useState<string | null>(null);
  /** [rev 3.56] the answer of a reprint that was pressed before a cancel and landed after it: on its own line, the cancel's message stays */
  const [pesanCetak, setPesanCetak] = useState<{ teks: string; ok: boolean } | null>(null);
  /** [rev 3.56] a new message of the panel (or none): the money of an earlier Batalkan is never repeated under another one */
  const kabari = (teks: string | null, ok = false, kembali: string | null = null) => { setPesan(teks); setPesanOk(ok); setKembalikan(kembali); setPesanCetak(null); };
  /** [rev 3.56] goes up at each finished cancel, so a reprint can tell that one finished since it was pressed */
  const batalSelesai = useRef(0);
  // [rev 3.56] (6.3 rules 1 and 2) one key per nota until ok; when no answer came the request is frozen with its key and approval, also after
  // the panel is closed and opened again: only "Periksa nota ini" and "Kirim ulang" are left, and the store cannot be switched meanwhile
  // [rev 3.56] a nota is cancelled once: from the ok on nothing more is sent from this panel, also while the list is read again
  const niat = useNiat(toko, { simpan: `batalkan-nota-${notaId}`, tutupSetelahOk: true, simpanTolak: true });
  // the warnings of a Batalkan's answer; one about a commission without its amount (decision 410)
  const [peringatan, setPeringatan] = useState<string[]>([]);
  const [caraKembali, setCaraKembali] = useState<"tunai" | "transfer">("tunai");
  const [refKembali, setRefKembali] = useState("");

  useEffect(() => {
    // [rev 3.56] a failed read does not replace the message of a cancel that landed while the panel was closed: it is told only once, with its money
    const gagal = (teks: string) => setPesan((p) => p ?? teks);
    void baca(() => adapter.notaById(toko, notaId)).then((h) => (!h.ok ? gagal(h.pesan) : h.nilai ? setNota(h.nilai) : gagal("Nota tidak ditemukan")));
  }, [adapter, baca, toko, notaId]);

  // [rev 3.54] the project and the tukang (the recipient, else the project's) of the nota; the commission amount is shown only after "Lihat"
  // (the house owner may be standing at the counter), and hidden again for every nota that is opened
  const [namaProyek, setNamaProyek] = useState<{ proyek: string; tukang: string } | null>(null);
  const [lihatKomisi, setLihatKomisi] = useState(false);
  const proyekId = nota?.proyek_id ?? null;
  const penerimaId = nota?.komisi?.penerima_id ?? null;
  useEffect(() => {
    if (!proyekId && !penerimaId) return;
    void Promise.all([
      proyekId ? baca(() => adapter.proyekById(toko, proyekId)) : null,
      penerimaId ? baca(() => adapter.pelangganById(toko, penerimaId)) : null,
    ]).then(([p, t]) => {
      const proyek = p?.ok ? p.nilai : null;
      const tukang = penerimaId ? (t?.ok ? t.nilai?.nama : null) : proyek?.tukangNama;
      setNamaProyek({ proyek: proyek?.nama ?? "tidak bisa dimuat", tukang: tukang ?? "tidak bisa dimuat" });
    });
  }, [adapter, baca, toko, proyekId, penerimaId]);

  // the Coretax records of a faktur pajak nota (the owner and the consultant see them; only the owner records)
  const [coretax, setCoretax] = useState<CatatanCoretax[] | null>(null);
  const [catatCoretax, setCatatCoretax] = useState(false);
  const lihatCoretax = nota?.jenis_nota === "faktur_pajak" && (tokoAktif?.peran === "pemilik" || tokoAktif?.peran === "konsultan");
  const [coretaxUlang, setCoretaxUlang] = useState(0);
  useEffect(() => {
    if (!lihatCoretax) return;
    void baca(() => adapter.catatanCoretax(toko, notaId)).then((h) => (h.ok ? setCoretax(h.nilai) : setCoretax([])));
  }, [adapter, baca, toko, notaId, lihatCoretax, coretaxUlang]);

  /** [rev 3.56] one reprint for one press: off while it is on its way and once it is on the list; the nota opened again can ask another */
  const [cetakDiminta, setCetakDiminta] = useState(false);
  const sedangCetak = useRef(false);
  const cetakUlang = async () => {
    if (!nota || sedangCetak.current) return;
    if (perangkat === "PC kasir") {
      aturCetakan({ jenis: "nota", nota, salinan: 1, kembaliKe: "/riwayat" });
      navigate("/cetak");
      return;
    }
    // a phone or tablet puts the reprint on the PC's print list (minta_cetak, cetak_ulang)
    sedangCetak.current = true;
    setCetakDiminta(true);
    const sebelum = batalSelesai.current;
    const h = await kirim("minta_cetak", toko, kunciBaru(), { versi: 1, jenis_dokumen: "nota", nota_id: nota.id, salinan: 1, perangkat });
    // [rev 3.56] a cancel finished since the press: its message, with the money to hand back, is told only once and is never taken away here
    const adaBatal = batalSelesai.current !== sebelum;
    const kabarCetak = (teks: string, ok: boolean) => (adaBatal ? setPesanCetak({ teks, ok }) : kabari(teks, ok));
    if (h.jenis === "jawaban" && h.jawaban.ok) return kabarCetak("Masuk daftar cetak PC kasir", true);
    sedangCetak.current = false;
    setCetakDiminta(false);
    if (h.jenis !== "jawaban") return kabarCetak("Tidak ada koneksi", false);
    setTolak(h.jawaban);
    if (!adaBatal) { setKembalikan(null); setPesanCetak(null); }
  };

  /** Display-only: the surat jalan of this nota's current lines (a Koreksi replacement is the current nota). */
  const suratJalan = () => {
    if (!nota) return;
    aturCetakan({ jenis: "nota", nota, salinan: 1, kembaliKe: "/riwayat" });
    navigate("/surat-jalan");
  };

  /** The nota is cancelled (the ok answer of a send, of a Periksa, or one that landed after the panel was left). */
  const selesaiBatal = (j: Jawaban<DataBatal>, tampil: TampilBatal | undefined) => {
    const uang = j.data?.pengembalian;
    batalSelesai.current++;
    setPeringatan(j.peringatan.map(teksPeringatan));
    kabari(`Nota ${baris.nomor} dibatalkan`, true, uang ? `Kembalikan ${rupiah(uang.jumlah)} ${tampil?.kembali.metode === "transfer" ? "lewat transfer" : "tunai dari laci"}` : null);
    niat.selesai(NIAT_BATAL);
    muatUlang();
  };
  useEffect(() => {
    const x = niat.hasilTertunda(NIAT_BATAL);
    if (!x) return;
    niat.buangHasilTertunda(NIAT_BATAL);
    if (x.tolak) {
      setTolak(x.jawaban as Jawaban);
      return setTolakUntuk(untukTolak(x.jawaban as Jawaban, `Pembatalan nota ${baris.nomor}`, (x.tampil as TampilBatal | undefined)?.alasan));
    }
    selesaiBatal(x.jawaban as Jawaban<DataBatal>, x.tampil as TampilBatal | undefined);
    // once, when the panel is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * The answer of a send of Batalkan. The database refunds R = _dibayar(nota), which also counts tempo payments made later (pelunasan), not
   * on this nota object (5.4). So the device guesses from what it sees (anything paid, or a tempo row that may have been paid since) and
   * follows the database's answer, once: PENGEMBALIAN_WAJIB {jumlah} -> resend with the chosen method; MUATAN_TIDAK_VALID {kolom:
   * 'pengembalian'} (nothing was paid) -> resend without. A refused send stores nothing, so the same key is sent again (6.3 rule 1).
   */
  const urusBatal = async (awal: HasilTulis<DataBatal>) => {
    const tampil = niat.tampilnya(NIAT_BATAL) as TampilBatal | undefined;
    let h = awal;
    if (h.jenis === "tolak") {
      const muatan = niat.tertahan(NIAT_BATAL)?.muatan;
      const kolom = (h.jawaban.rincian as { kolom?: string } | null)?.kolom;
      if (muatan && tampil && h.jawaban.kode === "PENGEMBALIAN_WAJIB") h = await niat.tulis(NIAT_BATAL, "batalkan_nota", { ...muatan, pengembalian: tampil.kembali });
      else if (muatan && h.jawaban.kode === "MUATAN_TIDAK_VALID" && kolom === "pengembalian") h = await niat.tulis(NIAT_BATAL, "batalkan_nota", { ...muatan, pengembalian: null });
    }
    if (h.jenis === "ok") selesaiBatal(h.jawaban, tampil);
    else if (h.jenis === "tolak") setTolak(h.jawaban);
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the request is frozen, the banner offers the way on; "tertunda": told when this nota is opened again
    return h;
  };
  const bersihkanPesan = () => { setTolak(null); kabari(null); };

  const batalkan = async (persetujuanId: string) => {
    if (!nota || niat.tertutup(NIAT_BATAL)) return;
    setMinta(false);
    bersihkanPesan();
    const kembali: Pengembalian = { metode: caraKembali, referensi: caraKembali === "transfer" ? (refKembali.trim() || null) : null };
    const mungkinDibayar = nota.pembayaran.some((p) => p.jumlah > 0);
    await urusBatal(await niat.tulis<DataBatal>(NIAT_BATAL, "batalkan_nota", {
      versi: 1, nota_id: nota.id, alasan: alasan.trim(), persetujuan_id: persetujuanId, pengembalian: mungkinDibayar ? kembali : null,
    }, { alasan: alasan.trim(), kembali } satisfies TampilBatal));
  };
  /** The frozen request again: the same key, the same approval, the same payload. */
  const ulangBatal = async () => {
    if (niat.tertutup(NIAT_BATAL)) return;
    bersihkanPesan();
    const h = await urusBatal(await niat.ulang<DataBatal>(NIAT_BATAL, "batalkan_nota"));
    if (h.jenis === "tolak") muatUlang();   // e.g. ended at another till meanwhile: the row shows it
  };
  const periksaBatal = async () => {
    if (niat.tertutup(NIAT_BATAL)) return;
    bersihkanPesan();
    const j = await periksaNiat(niat, NIAT_BATAL);
    if (j === null) return;
    if (typeof j === "string") { setPesan(j); muatUlang(); return; }
    selesaiBatal(j as Jawaban<DataBatal>, niat.tampilnya(NIAT_BATAL) as TampilBatal | undefined);
  };
  const beku = niat.tidakPasti(NIAT_BATAL);
  const tampilBeku = beku ? (niat.tampilnya(NIAT_BATAL) as TampilBatal | undefined) : undefined;
  const kunciPanel = beku || niat.sibuk;

  return (
    <div role="dialog" aria-label="Detail nota" className="dialog-latar fixed inset-0 z-30 flex justify-end bg-black/30">
      <div className="dialog-panel-sisi flex h-full w-full max-w-md flex-col gap-2 overflow-auto bg-white p-4">
        <div className="flex gap-2">
          <Tombol varian="kedua" disabled={niat.sibuk} onClick={tutup}>Tutup</Tombol>
          <Tombol disabled={!nota || kunciPanel || cetakDiminta} onClick={cetakUlang}>Cetak ulang</Tombol>
          {baris.status === "aktif" && perangkat === "PC kasir" ? <Tombol varian="kedua" disabled={!nota || kunciPanel} onClick={suratJalan}>Surat jalan</Tombol> : null}
        </div>
        {beku ? (
          <PesanInfo warna="kuning">
            {tampilBeku ? <div className="mb-1 font-semibold">Batalkan {baris.nomor}: {tampilBeku.alasan}</div> : null}
            <div>{niat.sibuk ? "Permintaan sebelumnya masih dikirim. Tunggu sebentar." : "Hasil pembatalan belum diketahui."}</div>
            <div className="mt-2 flex gap-2">
              <Tombol disabled={niat.sibuk} onClick={() => void periksaBatal()}>Periksa nota ini</Tombol>
              <Tombol varian="kedua" disabled={niat.sibuk} onClick={() => void ulangBatal()}>Kirim ulang</Tombol>
            </div>
          </PesanInfo>
        ) : null}
        {pesan ? <PesanInfo warna={pesanOk ? "hijau" : "kuning"}>{pesan}{kembalikan ? <div className="mt-1 text-base font-bold">{kembalikan}</div> : null}</PesanInfo> : null}
        {pesanCetak ? <PesanInfo warna={pesanCetak.ok ? "hijau" : "kuning"}>{pesanCetak.teks}</PesanInfo> : null}
        {peringatan.map((t) => <PesanInfo key={t} warna="kuning">{t}</PesanInfo>)}
        <PesanTolak jawaban={tolak}><BelumTercatat untuk={tolakUntuk} tolak={tolak} /></PesanTolak>
        {nota && (proyekId || penerimaId) ? (
          <section aria-label="Proyek dan tukang" className="flex flex-col gap-1 border-b pb-2 text-sm">
            {proyekId ? <p>Proyek: <span className="font-semibold">{namaProyek?.proyek ?? "Memuat…"}</span></p> : null}
            <p>Tukang: <span className="font-semibold">{namaProyek?.tukang ?? "Memuat…"}</span></p>
            {nota.komisi ? (
              <>
                <div className="flex items-center gap-2">
                  Komisi:
                  {lihatKomisi ? <span className="font-semibold" data-testid="nota-komisi">{rupiah(nota.komisi.jumlah)}</span>
                    : <Tombol varian="kedua" className="px-2 py-0.5" onClick={() => setLihatKomisi(true)}>Lihat</Tombol>}
                </div>
                <p className="text-xs text-slate-500">Komisi tidak dicetak di struk.</p>
              </>
            ) : null}
          </section>
        ) : null}
        {nota ? <div className="self-center border"><Kertas c={notaUntukCetak(nota)} /></div> : null}
        {nota && lihatCoretax ? (
          <section aria-label="Catatan Coretax" className="flex flex-col gap-1 border-t pt-2 text-sm">
            <h3 className="font-semibold">Catatan Coretax</h3>
            {coretax === null ? <p className="text-slate-500">Memuat…</p> : coretax.length === 0 ? <p className="text-slate-500">Belum dicatat di Coretax</p> : (
              <ul className="flex flex-col gap-1">
                {coretax.map((c) => <li key={c.id} className="rounded bg-slate-50 px-2 py-1"><span className="font-mono">{c.nomor}</span> · {c.tanggal} · {c.status}</li>)}
              </ul>
            )}
            {tokoAktif?.peran === "pemilik" ? <div><Tombol varian="kedua" onClick={() => setCatatCoretax(true)}>Catat Coretax</Tombol></div> : null}
          </section>
        ) : null}
        {catatCoretax && nota ? (
          <CatatCoretax key={nota.id} toko={toko} nota={{ id: nota.id, nomor: nota.nomor, tanggal: nota.tanggal }} onTutup={() => setCatatCoretax(false)}
            onSelesai={(_j, n) => { setCatatCoretax(false); setCoretaxUlang((x) => x + 1); kabari(`Catatan Coretax nota ${n.nomor} disimpan`, true); }} />
        ) : null}
        {nota && baris.status === "aktif" && tokoAktif && tokoAktif.peran !== "konsultan" ? (
          // [rev 3.7] Koreksi: the replacement is built on the Kasir screen from this nota (4.5 koreksi_nota)
          <div className="flex flex-col gap-1 border-t pt-2">
            <Tombol varian="kedua" disabled={kasir.serah || kunciPanel} onClick={() => {
              // (disabled while Ditahan has Kasir reserved for a held cart on its way) Kasir still holds work: nothing is sent to it and this nota is left as it is
              if (kasir.belumSelesai) return setKasirPenuh(true);
              setKasirPenuh(false);
              navigate("/kasir", { state: { koreksi: { nota, dibayar: dibayarNota(nota, baris.sisaTempo), sisaTempo: baris.sisaTempo } satisfies ModeKoreksi } });
            }}>Koreksi nota</Tombol>
            {kasirPenuh ? <PesanKasirPenuh /> : null}
          </div>
        ) : null}
        {nota && baris.status !== "aktif" ? <PesanInfo>Nota ini sudah {baris.status}.</PesanInfo> : null}
        {nota && baris.status === "aktif" && tokoAktif && tokoAktif.peran !== "konsultan" ? (
          <div className="mt-4 flex flex-col gap-1 border-t pt-4">
            <label className="text-sm">Alasan batal <input aria-label="Alasan batal" disabled={kunciPanel} maxLength={200} className="w-full rounded border border-slate-300 px-2 py-1" value={alasan} onChange={(e) => setAlasan(e.target.value)} /></label>
            <label className="text-sm">Uang dikembalikan lewat (bila sudah dibayar)
              <select aria-label="Cara pengembalian" disabled={kunciPanel} className="ml-2 rounded border border-slate-300 px-1" value={caraKembali}
                onChange={(e) => setCaraKembali(e.target.value === "transfer" ? "transfer" : "tunai")}>
                <option value="tunai">Tunai (laci)</option><option value="transfer">Transfer</option>
              </select>
            </label>
            {caraKembali === "transfer" ? (
              <label className="text-sm">Referensi transfer <input aria-label="Referensi pengembalian" disabled={kunciPanel} maxLength={100} className="w-full rounded border border-slate-300 px-2 py-1" value={refKembali} onChange={(e) => setRefKembali(e.target.value)} /></label>
            ) : null}
            <Tombol varian="bahaya" className="tombol-bahaya-garis mt-2" disabled={!alasan.trim() || kunciPanel || niat.tertutup(NIAT_BATAL)} onClick={() => setMinta(true)}>Batalkan nota</Tombol>
          </div>
        ) : null}
        {minta && nota ? (
          <DialogPersetujuan toko={toko} jenisAksi="batalkan" notaId={nota.id} rincian={{ total: nota.total }} keterangan={`Batalkan ${nota.nomor} (${rupiah(nota.total)}): ${alasan}`} alasanAwal={alasan.trim()}
            onDisetujui={batalkan} onTutup={() => setMinta(false)} />
        ) : null}
      </div>
    </div>
  );
}

/** [rev 3.56] Keyed by store: a switch reopens the list (and the archives) empty, so no row, total, search or open nota of the other store stays. */
export function Riwayat({ arsip }: { arsip?: ModeArsip } = {}) {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  return <RiwayatToko key={tokoAktif.toko.id} toko={tokoAktif.toko.id} arsip={arsip} />;
}

function RiwayatToko({ toko, arsip }: { toko: string; arsip: ModeArsip | undefined }) {
  const { adapter, saya } = useApp();
  const baca = useBaca();
  const hari = tanggalWib(new Date());
  const [dari, setDari] = useState(hari);
  const [sampai, setSampai] = useState(hari);
  const [daftar, setDaftar] = useState<BarisRiwayat[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [buka, setBuka] = useState<string | null>(null);
  const [cari, setCari] = useState("");
  const [status, setStatus] = useState("");
  const [bayar, setBayar] = useState("");
  const [kasirPilih, setKasirPilih] = useState("");
  const [tempo, setTempo] = useState("");
  /** the row of the open nota as it was opened: one found by its number on another date is not in `daftar`, and [rev 3.56] one opened from the
   *  list may be gone from it after a later read; the panel (and the money to hand back it tells) stays */
  const [luar, setLuar] = useState<BarisRiwayat | null>(null);
  const [infoCari, setInfoCari] = useState<string | null>(null);
  const [mencari, setMencari] = useState(false);
  // the warnings of a Koreksi saved just before coming back here (data/titipan-peringatan.ts)
  const uid = saya?.uid ?? null;
  const [titipan, setTitipan] = useState<{ toko: string; teks: string } | null>(null);
  useEffect(() => {
    if (!uid) return;
    const teks = ambilPeringatan(uid, toko);
    setTitipan((lama) => (teks ? { toko, teks } : lama?.toko === toko ? lama : null));
  }, [toko, uid]);

  // a chosen value that no longer occurs in the loaded rows is cleared for good, so it cannot come back with a later reload
  useEffect(() => {
    if (!daftar) return;
    const ada = (f: (r: BarisRiwayat) => string | null | undefined) => new Set(daftar.map(f));
    const metodeAda = ada((r) => r.metode);
    const uidAda = ada((r) => r.kasirUid);
    setBayar((b) => (b === "" || metodeAda.has(b) ? b : ""));
    setKasirPilih((k) => (k === "" || (uidAda.size > 1 && uidAda.has(k)) ? k : ""));
    if (!daftar.some((r) => r.sisaTempo > 0)) setTempo("");
  }, [daftar]);

  const nomorBaca = useRef(0);   // [rev 3.56] only the newest read may set the list: an older, slower one is of another date range
  const muat = useCallback(async () => {
    const nomor = ++nomorBaca.current;
    setPesan(null);
    const h = await baca(() => (dari === hari && sampai === hari ? adapter.riwayatHariIni(toko, BATAS_RIWAYAT, 0) : adapter.riwayat(toko, dari, sampai, BATAS_RIWAYAT, 0)));
    if (nomor !== nomorBaca.current) return;
    if (h.ok) setDaftar(h.nilai);
    else setPesan(h.pesan);
  }, [adapter, baca, toko, dari, sampai, hari]);
  useEffect(() => { void muat(); }, [muat]);

  /** The list row of a nota (status and what is left to pay). */
  const barisNota = async (notaId: string) => {
    // [rev 3.35] one row by the nota's id: a kasir of an owner-only-reports store may not read the list of an earlier date
    return baca(() => adapter.riwayatNota(toko, notaId)).then((h) => (h.ok ? { baris: h.nilai } : { pesan: h.pesan }));
  };
  /** [rev 3.56] the number of the newest lookup; it also goes up when the cashier moves on (a nota opened or closed, the search text changed) */
  const nomorCari = useRef(0);
  const pindah = () => { nomorCari.current++; setMencari(false); };
  const bukaDariDaftar = (r: BarisRiwayat) => { pindah(); setLuar(r); setBuka(r.notaId); };
  const tutupNota = () => { pindah(); setBuka(null); };
  /**
   * "Cari nomor ini di semua tanggal": the nota with exactly this number on any date, opened in the detail dialog. [rev 3.56] Only the newest
   * lookup opens its nota, and only when the cashier did not move on meanwhile: another nota may be open, with a cancel under way.
   */
  const cariSemuaTanggal = async (nomorLangsung?: string, linkDitinggal = () => false) => {
    const nomor = (nomorLangsung ?? cari).trim();
    const ini = ++nomorCari.current;
    const ditinggal = () => ini !== nomorCari.current || linkDitinggal();
    setInfoCari(null);
    setMencari(true);
    try {
      const h = await baca(async () => (await adapter.notaByNomor(toko, nomor)) ?? (nomor !== nomor.toUpperCase() ? adapter.notaByNomor(toko, nomor.toUpperCase()) : null));
      if (ditinggal()) return;
      if (!h.ok) return setInfoCari(h.pesan);
      if (!h.nilai) return setInfoCari("Nota tidak ditemukan");
      const r = await barisNota(h.nilai.id);
      if (ditinggal()) return;
      if (r && "pesan" in r) return setInfoCari(r.pesan ?? null);
      if (!r?.baris) return setInfoCari("Nota tidak ditemukan");
      setLuar(r.baris);
      setBuka(r.baris.notaId);
    } finally {
      if (ini === nomorCari.current) setMencari(false);
    }
  };
  /** After a cancel: read the row of the open nota again so the dialog shows its new status, also when the list does not hold the nota. */
  const muatUlangLuar = async (b: BarisRiwayat) => {
    const r = await barisNota(b.notaId);
    // [rev 3.56] a late row does not take the place of the nota opened after it
    if (r && "baris" in r && r.baris) { const baru = r.baris; setLuar((lama) => (lama?.notaId === baru.notaId ? baru : lama)); }
  };

  // /riwayat?nota=<nomor>: a link from another screen (Tugas Coretax) opens that nota's detail, whatever its date
  const [param, aturParam] = useSearchParams();
  const notaDiminta = param.get("nota");
  const [dariLink, setDariLink] = useState(false);
  useEffect(() => {
    if (!notaDiminta) return;
    setDariLink(true);
    // the parameter goes (replace, not push) once the lookup is over, so a reload or a store switch does not open the nota again
    // [rev 3.56] a lookup that ends after the page (or this link) was left does nothing: aturParam is a navigation, it would bring Riwayat back
    let ditinggal = false;
    void cariSemuaTanggal(notaDiminta, () => ditinggal).finally(() => { if (!ditinggal) aturParam((p) => { const n = new URLSearchParams(p); n.delete("nota"); return n; }, { replace: true }); });
    return () => { ditinggal = true; };
    // once per number asked for
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notaDiminta, toko]);

  const ubahCari = (t: string) => { if (t !== cari) pindah(); setCari(t); setInfoCari(null); setDariLink(false); };
  // options come from the loaded rows; a chosen value that no longer occurs (after a reload) counts as "Semua"
  const muatan = daftar ?? [];
  const caraBayar = [...new Set(muatan.map((r) => r.metode).filter((m): m is string => !!m))]
    .map((m) => ({ nilai: m, label: awalBesar(metodeTampil(m)) })).sort((a, b) => a.label.localeCompare(b.label, "id"));
  const kasirAda = [...new Map(muatan.map((r) => [r.kasirUid, r.kasirNama])).entries()].sort((a, b) => a[1].localeCompare(b[1], "id"));
  const adaTempo = muatan.some((r) => r.sisaTempo > 0);
  const bayarEf = caraBayar.some((c) => c.nilai === bayar) ? bayar : "";
  const kasirEf = kasirAda.length > 1 && kasirAda.some(([uid]) => uid === kasirPilih) ? kasirPilih : "";
  const tempoEf = adaTempo ? tempo : "";
  const saringan = [
    { label: "Status", nilai: status, ubah: setStatus, pilihan: PILIHAN_STATUS },
    { label: "Bayar", nilai: bayarEf, ubah: setBayar, pilihan: [{ nilai: "", label: "Semua" }, ...caraBayar] },
    ...(kasirAda.length > 1 ? [{ label: "Kasir", nilai: kasirEf, ubah: setKasirPilih, pilihan: [{ nilai: "", label: "Semua" }, ...kasirAda.map(([uid, nama]) => ({ nilai: uid, label: nama }))] }] : []),
    ...(adaTempo ? [{ label: "Tempo", nilai: tempoEf, ubah: setTempo, pilihan: [{ nilai: "", label: "Semua" }, { nilai: "belum", label: "Belum lunas" }] }] : []),
  ];
  const tampil = saring(muatan.filter((r) => (!status || r.status === status) && (!bayarEf || r.metode === bayarEf) && (!kasirEf || r.kasirUid === kasirEf)
    && (!tempoEf || (r.sisaTempo > 0 && r.status === "aktif"))), cari, bidangRiwayat);
  const filterAktif = cari.trim() !== "" || status !== "" || bayarEf !== "" || kasirEf !== "" || tempoEf !== "";
  const aktif = tampil.filter((r) => r.status === "aktif");
  const bukaBaris = daftar?.find((r) => r.notaId === buka) ?? (luar && luar.notaId === buka ? luar : null);
  return (
    <div className="max-w-5xl">
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>{arsip === "nota" ? "Arsip nota" : arsip === "surat_jalan" ? "Arsip surat jalan" : "Riwayat"}</Judul>
      {arsip ? <p className="mb-2 text-sm text-slate-600">Hanya untuk mencari dan melihat. Cetak ulang, koreksi dan pembatalan ada di menu Riwayat.</p> : null}
      <SaringDaftar nilai={cari} ubah={ubahCari} placeholder="Cari nomor, pembeli, kasir, jumlah, status"
        tanggal={{ dari, sampai, ubahDari: setDari, ubahSampai: setSampai }}
        saringan={saringan} sesudahHapus={() => { setStatus(""); setBayar(""); setKasirPilih(""); setTempo(""); }}
        hasil={{ tampil: tampil.length, total: daftar?.length ?? 0 }} />
      <div className="mb-2 flex justify-end text-sm">
        <span>{filterAktif ? "Jumlah yang tampil: " : ""}{aktif.length} nota · {rupiah(aktif.reduce((a, r) => a + r.total, 0))}{daftar && daftar.length >= BATAS_RIWAYAT ? " (hanya dari baris yang dimuat)" : ""}</span>
      </div>
      {titipan ? <PesanInfo warna="kuning">{titipan.teks}</PesanInfo> : null}
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {dariLink && infoCari ? <PesanInfo warna="kuning">{infoCari}</PesanInfo> : null}
      {daftar && daftar.length >= BATAS_RIWAYAT ? <PesanInfo warna="kuning">Hanya {daftar.length} baris pertama yang dimuat. Persempit tanggal untuk melihat sisanya.</PesanInfo> : null}
      <div className="overflow-x-auto rounded bg-white">
        <table className="tabel-daftar w-full text-sm" aria-label="Daftar nota">
          <thead><tr className="border-b text-left text-xs text-slate-500"><th>Nomor</th><th>Waktu</th><th>Pembeli</th><th>Kasir</th><th>Bayar</th><th className="text-right">Total</th><th>Status</th></tr></thead>
          <tbody>
            {tampil.map((r) => (
              <tr key={r.notaId} className={`cursor-pointer border-b hover:bg-blue-50 ${r.status !== "aktif" ? "text-slate-400 line-through" : ""}`} onClick={() => bukaDariDaftar(r)}>
                <td className="whitespace-nowrap font-mono">{r.nomor}{r.asal === "kertas" ? <span className="ml-1 rounded bg-yellow-200 px-1 font-sans text-xs text-yellow-950" title="Nota kertas">kertas</span> : null}</td>
                <td className="whitespace-nowrap">{waktuTampil(r.waktu)}</td><td>{r.pembeliNama}</td><td>{r.kasirNama}</td>
                <td className="capitalize">{metodeTampil(r.metode)}{r.sisaTempo > 0 ? ` (sisa ${rupiah(r.sisaTempo)})` : ""}</td>
                <td className="whitespace-nowrap text-right">{rupiah(r.total)}</td><td className="text-xs">{STATUS[r.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {daftar && !daftar.length ? <p className="p-4 text-center text-slate-400">Belum ada nota</p> : null}
      {!!daftar?.length && !tampil.length ? <TidakCocok onHapus={() => { if (cari) pindah(); setCari(""); setStatus(""); setBayar(""); setKasirPilih(""); setTempo(""); setInfoCari(null); }} /> : null}
      {daftar && !tampil.length && cari.trim() && miripNomorNota(cari) ? (
        <div className="flex flex-col items-center gap-2 p-2">
          <Tombol disabled={mencari} onClick={() => void cariSemuaTanggal()}>Cari nomor ini di semua tanggal</Tombol>
          {infoCari ? <PesanInfo warna="kuning">{infoCari}</PesanInfo> : null}
        </div>
      ) : null}
      {bukaBaris && arsip ? <DetailArsip key={bukaBaris.notaId} toko={toko} baris={bukaBaris} arsip={arsip} tutup={tutupNota} /> : null}
      {bukaBaris && !arsip ? <DetailNota key={bukaBaris.notaId} toko={toko} baris={bukaBaris} tutup={tutupNota} muatUlang={() => { void muat(); void muatUlangLuar(bukaBaris); }} /> : null}
    </div>
  );
}
