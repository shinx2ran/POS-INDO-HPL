// "Putuskan PPN masukan": the owner's decision on one purchase or freight bill (putuskan_ppn_masukan, 4.6): charge its input PPN to cost
// (dibebankan), credit it (dikreditkan), or undo the decision there is (pembalikan). The form says what will happen and asks once more
// before it sends; the database decides the amount and whether the decision fits. One request key per intent (useNiat): kept after a
// refusal, and when the answer is lost the form is locked and only "Kirim ulang" (the same request) or "Periksa" is possible.
import type { Jawaban } from "@pos/kontrak";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { type DokumenPpn, type JenisKeputusan, kalimatKonfirmasi, muatanKeputusan, NAMA_DOKUMEN, periksaAlasan, pesanKeputusan, ALASAN_MAKS, TEKS_KEPUTUSAN } from "../data/ppn-keputusan.ts";
import { BannerBelumPasti, periksaNiat } from "./beli.tsx";
import { type HasilTulis, useNiat } from "./niat.ts";
import { PesanInfo, Tombol } from "./umum.tsx";
import { jebakTab, useBelakangInert } from "./useJebakFokus.ts";

type M = Record<string, unknown>;
/** What is kept with the intent: the line of the banner, and the reason as it was sent (a form opened again after an unknown outcome shows it, locked). */
export interface TampilPutuskan { label: string; alasan: string; dokumen: DokumenPpn; jenis: JenisKeputusan; keputusan: { id: string; jenis: string } | null }
type Tampil = TampilPutuskan;
/** The intent name of one decision on one document (an undo carries the decision it undoes). */
export const namaNiatPutuskan = (d: Pick<DokumenPpn, "jenisDokumen" | "dokumenId">, jenis: JenisKeputusan, keputusanId?: string | null) =>
  `putuskan-${d.jenisDokumen}-${d.dokumenId}-${jenis}${jenis === "pembalikan" ? `-${keputusanId ?? ""}` : ""}`;

export function PutuskanPpn({ toko, dokumen, jenis, keputusan = null, onTutup, onSelesai }: {
  toko: string;
  dokumen: DokumenPpn;
  jenis: JenisKeputusan;
  /** the decision to undo (pembalikan only): its id and kind */
  keputusan?: { id: string; jenis: string } | null;
  onTutup: () => void;
  /** the decision is stored: the answer, so the screen can reload */
  onSelesai: (j: Jawaban, dokumen: DokumenPpn, jenis: JenisKeputusan) => void;
}) {
  // one intent per document and kind of decision (an undo per decision), kept across leaving the screen: an unknown outcome is not dropped,
  // and the form of that document opened again sends the same request under the same key
  const navigasi = useNavigate();
  const niat = useNiat(toko, { simpan: "ppn-keputusan", tutupSetelahOk: "sampai-bersih", simpanTolak: true });
  const NAMA = namaNiatPutuskan(dokumen, jenis, keputusan?.id);
  const [pulih] = useState<Tampil | null>(() => (niat.tidakPasti(NAMA) ? ((niat.tampilnya(NAMA) as Tampil | undefined) ?? null) : null));
  const [alasan, setAlasan] = useState(pulih?.alasan ?? "");
  const [langkah, setLangkah] = useState<"isi" | "yakin">(pulih ? "yakin" : "isi");
  const [galat, setGalat] = useState<string | null>(null);
  const [tolak, setTolak] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useBelakangInert(dialog);
  const beku = niat.tidakPasti(NAMA);
  const kunci = beku || niat.sibuk;
  const teks = TEKS_KEPUTUSAN[jenis];

  /** The intent is finished. An undo that landed proves the document's earlier decision landed too: its leftover intents go as well (they would replay an old answer). */
  const selesaiNiat = () => {
    niat.selesai(NAMA);
    if (jenis !== "pembalikan") return;
    for (const j of ["dibebankan", "dikreditkan"] as const) {
      const lain = namaNiatPutuskan(dokumen, j);
      niat.selesai(lain);
      niat.buangHasilTertunda(lain);
    }
  };
  const urus = (h: HasilTulis<M>) => {
    if (h.jenis === "ok") { selesaiNiat(); onSelesai(h.jawaban as Jawaban, dokumen, jenis); }
    else if (h.jenis === "tolak") { setTolak(pesanKeputusan(h.jawaban)); setLangkah("isi"); }
    else if (h.jenis === "masuk_ulang") setPesan("Masuk ulang");
    // "periksa": the form is locked and the banner offers the same request again
  };
  const lanjut = () => {
    setTolak(null);
    setPesan(null);
    const g = periksaAlasan(alasan);
    setGalat(g);
    if (!g) setLangkah("yakin");
  };
  const kirim = async () => {
    if (niat.tertutup(NAMA)) return;   // [rev 3.56] a press right after the ok, while the form is still there, is not a second decision
    setTolak(null);
    setPesan(null);
    const g = periksaAlasan(alasan);
    if (g) { setGalat(g); setLangkah("isi"); return; }
    const salinan: Tampil = { label: `${teks.judul}: ${NAMA_DOKUMEN[dokumen.jenisDokumen]} ${dokumen.nomor}`, alasan, dokumen, jenis, keputusan };
    urus(await niat.tulis<M>(NAMA, "putuskan_ppn_masukan", muatanKeputusan({ dokumen, jenis, keputusanId: keputusan?.id, alasan }), salinan));
  };
  const ulang = async () => { if (niat.tertutup(NAMA)) return; setPesan(null); setTolak(null); urus(await niat.ulang<M>(NAMA, "putuskan_ppn_masukan")); };
  const periksa = async () => {
    if (niat.tertutup(NAMA)) return;
    setPesan(null);
    setTolak(null);
    const j = await periksaNiat(niat, NAMA);
    if (j === null) return;
    if (typeof j === "string") return setPesan(j);
    selesaiNiat();
    onSelesai(j, dokumen, jenis);
  };
  // an ok answer that arrived while this form was closed (decision 281): shown once as a finished result, then dropped
  useEffect(() => {
    const x = niat.hasilTertunda(NAMA);
    if (!x) return;
    niat.buangHasilTertunda(NAMA);
    if (x.tolak) {
      // [rev 3.56] a refusal that landed meanwhile: told with the reason back in the form (its list opens this form by itself)
      setAlasan((x.tampil as Tampil | undefined)?.alasan ?? "");
      return setTolak(pesanKeputusan(x.jawaban as Jawaban));
    }
    onSelesai(x.jawaban as Jawaban, dokumen, jenis);
    // once, when the form is opened
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={dialog} role="dialog" aria-modal="true" aria-label={teks.judul} className="jangan-cetak dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => { if (jebakTab(e)) return; if (e.key === "Escape" && !kunci) onTutup(); }}>
      <div className="dialog-panel flex w-full max-w-md flex-col gap-2 rounded bg-white p-4 shadow-lg">
        <h2 className="text-lg font-bold">{teks.judul}</h2>
        <p className="text-sm text-slate-600">{NAMA_DOKUMEN[dokumen.jenisDokumen]} {dokumen.nomor}, {dokumen.supplierNama}.</p>
        <label className="flex flex-col text-sm">Alasan
          <textarea aria-label="Alasan" autoFocus disabled={kunci || langkah === "yakin"} rows={3} maxLength={ALASAN_MAKS}
            className={`rounded border px-2 py-1 ${galat ? "border-red-500" : "border-slate-300"}`} value={alasan} onChange={(e) => setAlasan(e.target.value)} />
          {galat ? <div role="alert" className="text-xs text-red-700">{galat}</div> : null}
        </label>
        {langkah === "yakin" ? (
          <div className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900" aria-label="Yang akan terjadi">
            {kalimatKonfirmasi(jenis, dokumen, keputusan?.jenis).map((k) => <p key={k}>{k}</p>)}
          </div>
        ) : null}
        {tolak ? <div role="alert" className="rounded border border-red-300 bg-red-50 p-2 text-sm text-red-900">{tolak}</div> : null}
        {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
        {beku ? <BannerBelumPasti label={(niat.tampilnya(NAMA) as Tampil | undefined)?.label} sebutan="keputusan PPN ini" sibuk={niat.sibuk} onUlang={() => void ulang()} onPeriksa={() => void periksa()} /> : null}
        {/* a frozen form cannot be closed: the page itself can be left (the kept request is still here when the form is opened again) */}
        {beku ? <Tombol varian="kedua" onClick={() => navigasi("/kasir")}>Tinggalkan halaman ini</Tombol> : null}
        <div className="flex justify-end gap-2">
          <Tombol varian="kedua" disabled={kunci} onClick={langkah === "yakin" ? () => setLangkah("isi") : onTutup}>{langkah === "yakin" ? "Kembali" : "Batal"}</Tombol>
          {beku ? null : langkah === "isi"
            ? <Tombol disabled={niat.sibuk} onClick={lanjut}>Lanjut</Tombol>
            : <Tombol disabled={niat.sibuk} onClick={() => void kirim()}>{niat.sibuk ? "Menyimpan…" : "Ya, catat keputusan"}</Tombol>}
        </div>
      </div>
    </div>
  );
}
