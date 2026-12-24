// The chat of the count-link phone page (spec 4.9, decisions 277, 278, 279). The counter writes lines such as
// "rak a" and "HPL-0012 5"; the device reads them (data/hitung-chat.ts) and puts what it reads into the SAME typed
// list the item list edits; a line it cannot read goes to the count assistant (adapter.bacaBarisHitung), whose
// proposals are only read-back cards the counter taps. Nothing is sent to the server until "Kirim" on the list view,
// as before. An entry for an item that already has a quantity in the same rack waits for "Tambah", "Ganti" or "Batal".
import { PESAN_ASISTEN, PESAN_KODE } from "@pos/kontrak";
import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import type { Adapter } from "../data/adapter.ts";
import {
  type BarangTautanHitung, type KandidatChat, type LaporChat, PESAN_CHAT_MAKS, type PesanChat, satuanAwal, type Simpanan, type UsulanChat,
  type WaktuKetik,
} from "../data/hitung.ts";
import { bacaQty } from "@pos/kontrak";
import {
  angkaTunggal, bacaanEntri, bacaPesan, type EntriChat, entriDariPilihan, pesanGanda, qtyTampil, tambahQty,
} from "../data/hitung-chat.ts";
import { kunciBaru } from "../data/kirim.ts";
import { Besar, Kotak } from "./hitung-ui.tsx";

/** A candidate of a question that is the reading "the whole text is this item's code, no quantity" ([rev 3.13 review]). */
const tanpaJumlah = (k: KandidatChat): boolean => (k as { tanpaJumlah?: boolean }).tanpaJumlah === true;

/** What the page shows under a line the device and the assistant could not read. */
export const PETUNJUK_TULIS_ULANG = "Tulis ulang seperti: HPL-0012 5";

/** One entry waiting to go into the list: where its read-back is, and which proposal it came from. */
interface Butir {
  pesanId: string;
  laporId: string;
  usulanId: string | null;
  entri: EntriChat;
  /** [rev 3.56] when the message was written: the count time of the entry, however late a card or question is tapped */
  saat: WaktuKetik;
}
const waktuPesan = (p: WaktuKetik): WaktuKetik => ({ pada: p.pada, ...(p.selisih_jam_ms === undefined ? {} : { selisih_jam_ms: p.selisih_jam_ms }) });
/** Decision 279: an entry for an item that already has a quantity in this rack on this link. */
export interface Ganda {
  butir: Butir;
  kode: string;
  nama: string;
  area: string;
  /** the quantity text already in the list, with its unit's name */
  lama: string;
  satuanLama: string;
  baru: string;
  satuanBaru: string;
  /** the exact sum, or null when it cannot be offered (another unit, an unreadable old text, a result the page refuses) */
  jumlah: string | null;
  /** the unit the sum is written in */
  satuanId: string;
  sisa: Butir[];
}

interface Masukan {
  adapter: Adapter;
  kode: string;
  perangkat: string;
  area: string[];
  daftar: BarangTautanHitung[];
  barang: Map<string, BarangTautanHitung>;
  simpanan: Simpanan;
  simpananRef: MutableRefObject<Simpanan>;
  ubahSimpanan: (f: (s: Simpanan) => Simpanan) => void;
  /** puts one quantity text in the typed list for (area, item), in the given unit (the list's own writer) */
  isiEntri: (area: string, b: BarangTautanHitung, teks: string, satuanId: string, saat: WaktuKetik) => void;
  /** [rev 3.56] adds a quantity to the entry that is there: `jumlah` is the sum shown, both quantities keep their times */
  tambahEntri: (area: string, b: BarangTautanHitung, jumlah: string, tambahan: string, saat: WaktuKetik) => void;
  /** the time of a message written now, with the phone's clock offset in force */
  waktuTulis: () => WaktuKetik;
  hidup: MutableRefObject<boolean>;
}

const kunciIsian = (area: string, barangId: string) => `${area}\u0000${barangId}`;
const ID = () => kunciBaru().slice(0, 8);

export function useObrolan(d: Masukan) {
  const { adapter, kode, perangkat, area, daftar, barang, simpanan, simpananRef, ubahSimpanan, isiEntri, tambahEntri, waktuTulis, hidup } = d;
  const [teks, setTeks] = useState("");
  const [ganda, setGanda] = useState<Ganda | null>(null);
  const gandaRef = useRef<Ganda | null>(null);
  const aturGanda = (g: Ganda | null) => {
    gandaRef.current = g;
    setGanda(g);
  };
  const obrolan = simpanan.obrolan ?? [];
  const rak = obrolan.at(-1)?.rakAkhir ?? null;
  /** a question of the device waits for the counter (decision 279's, or which rack): no new message, no send yet */
  const tertahan = (): boolean => gandaRef.current !== null || (simpananRef.current.obrolan ?? []).some((p) => p.laporan.some((l) => l.j === "rak_tanya"));
  const menunggu = ganda !== null || obrolan.some((p) => p.laporan.some((l) => l.j === "rak_tanya"));
  /** an entry read but not yet in the list ("menunggu", queued behind a question): sending now would lose it */
  const adaMenunggu = obrolan.some((p) => p.laporan.some((l) => l.j === "baca" && l.ket === "menunggu"));

  const ubahLapor = useCallback((pesanId: string, laporId: string, f: (l: LaporChat) => LaporChat) => {
    // [rev 3.13 review] A late answer (the assistant's, or any step) for a message that is no longer in the kept chat
    // changes nothing and writes nothing: after a confirmed send the list and its chat are cleared, and writing the
    // emptied list back would leave a stale copy in storage.
    if (!simpananRef.current.obrolan?.some((p) => p.id === pesanId)) return;
    ubahSimpanan((s) => ({ ...s, obrolan: (s.obrolan ?? []).map((p) => (p.id !== pesanId ? p : { ...p, laporan: p.laporan.map((l) => (l.id === laporId ? f(l) : l)) })) }));
  }, [ubahSimpanan, simpananRef]);

  const tandai = useCallback((b: Butir, h: "masuk" | "tambah" | "ganti" | "batal" | "menunggu") => {
    ubahLapor(b.pesanId, b.laporId, (l) => {
      if (b.usulanId && l.j === "belum") {
        return { ...l, usulan: l.usulan.map((u) => (u.id === b.usulanId ? { ...u, status: h === "batal" || h === "menunggu" ? "baru" : "dipakai" } : u)) };
      }
      if (l.j === "baca") {
        return { ...l, ket: h === "masuk" ? null : h === "tambah" ? "ditambah" : h === "ganti" ? "diganti" : h === "batal" ? "dibatalkan" : "menunggu" };
      }
      return l;
    });
  }, [ubahLapor]);

  /** Goes through the waiting entries in order; stops at the first one that needs the counter's answer (decision 279). */
  const jalankan = useCallback((antrian: Butir[]) => {
    const sisa = [...antrian];
    while (sisa.length > 0) {
      const b = sisa.shift()!;
      const e = b.entri;
      const brg = barang.get(e.barang_id);
      if (!brg) continue;
      const ada = simpananRef.current.isian.find((x) => kunciIsian(x.area, x.barang_id) === kunciIsian(e.area, e.barang_id) && x.teks.trim() !== "");
      if (!ada) {
        isiEntri(e.area, brg, qtyTampil(e.qty), e.satuan_jual_id, b.saat);
        tandai(b, "masuk");
        continue;
      }
      const nama = (id: string) => brg.satuan.find((s) => s.satuan_jual_id === id)?.satuan ?? "";
      const lamaQ = bacaQty(ada.teks, brg.pecahan_boleh, brg.satuan.find((s) => s.satuan_jual_id === ada.satuan_jual_id)?.isi ?? 1);
      let jumlah: string | null = null;
      if (lamaQ.jenis === "ok" && ada.satuan_jual_id === e.satuan_jual_id) {
        const j = tambahQty(lamaQ.qty, e.qty);
        // the sum must pass the page's own reader too (digits, decimals), else only "Ganti" is offered
        if (j !== null && bacaQty(j, brg.pecahan_boleh, brg.satuan.find((s) => s.satuan_jual_id === e.satuan_jual_id)?.isi ?? 1).jenis === "ok") jumlah = j;
      }
      tandai(b, "menunggu");
      aturGanda({ butir: b, kode: brg.kode, nama: brg.nama, area: e.area, lama: ada.teks.trim(), satuanLama: nama(ada.satuan_jual_id), baru: e.qty,
        satuanBaru: nama(e.satuan_jual_id), jumlah, satuanId: e.satuan_jual_id, sisa });
      return;
    }
  }, [barang, simpananRef, isiEntri, tandai]);

  // [rev 3.13 review] After a reload, the entries still "menunggu" (queued behind a question that the reload closed) go
  // through again, in order, so the question comes back and nothing the counter wrote is lost. Once, when the
  // link's item list is there.
  const dilanjutkan = useRef(false);
  useEffect(() => {
    if (dilanjutkan.current || barang.size === 0) return;
    dilanjutkan.current = true;
    const antrian: Butir[] = [];
    for (const p of simpananRef.current.obrolan ?? []) {
      for (const l of p.laporan) if (l.j === "baca" && l.ket === "menunggu") antrian.push({ pesanId: p.id, laporId: l.id, usulanId: null, entri: l.entri, saat: waktuPesan(p) });
    }
    if (antrian.length > 0) jalankan(antrian);
  }, [barang, simpananRef, jalankan]);

  const jawabGanda = (pilihan: "tambah" | "ganti" | "batal") => {
    const g = gandaRef.current;
    if (!g) return;
    aturGanda(null);
    const b = g.butir;
    const brg = barang.get(b.entri.barang_id);
    if (brg && pilihan === "tambah" && g.jumlah !== null) {
      // [rev 3.56] the entry was changed (in the list, or in another tab) after the question was asked: its sum no longer
      // holds, so the question comes again with the quantity that is there now
      const ada = simpananRef.current.isian.find((x) => kunciIsian(x.area, x.barang_id) === kunciIsian(g.area, b.entri.barang_id));
      if (ada?.teks.trim() !== g.lama || ada.satuan_jual_id !== g.satuanId) {
        jalankan([b, ...g.sisa]);
        return;
      }
      tambahEntri(g.area, brg, qtyTampil(g.jumlah), qtyTampil(b.entri.qty), b.saat);
    }
    if (brg && pilihan === "ganti") isiEntri(g.area, brg, qtyTampil(b.entri.qty), b.entri.satuan_jual_id, b.saat);
    tandai(b, pilihan === "tambah" && g.jumlah === null ? "batal" : pilihan);
    jalankan(g.sisa);
  };

  /** Lines for the assistant: at most 20 of at most 300 characters; the rest stay unread with the hint. */
  const tanyaAsisten = useCallback(async (pesanId: string, baris: { laporId: string; teks: string }[]) => {
    const kirim = baris.slice(0, 20);
    const ubahBelum = (laporId: string, f: (l: Extract<LaporChat, { j: "belum" }>) => Extract<LaporChat, { j: "belum" }>) =>
      ubahLapor(pesanId, laporId, (l) => (l.j === "belum" ? f(l) : l));
    for (const b of baris.slice(20)) ubahBelum(b.laporId, (l) => ({ ...l, menunggu: false, petunjuk: true }));
    if (kirim.length === 0) return;
    const gagal = (alasan: string | null) => {
      if (!hidup.current) return;
      for (const b of kirim) ubahBelum(b.laporId, (l) => ({ ...l, menunggu: false, petunjuk: true, alasan }));
    };
    try {
      const h = await adapter.bacaBarisHitung(kode, perangkat, kirim.map((b) => b.teks));
      if (!hidup.current) return;
      if (!h.ok) {
        gagal(PESAN_KODE[h.kode] ?? PESAN_ASISTEN[h.kode] ?? null);
        return;
      }
      kirim.forEach((b, i) => {
        const r = h.hasil.find((x) => x.baris === i + 1);
        const usulan: UsulanChat[] = [];
        for (const u of r?.usulan ?? []) {
          const brg = daftar.find((x) => x.barang_id !== "" && x.kode === u.kode);
          const s = brg ? satuanAwal(brg) : undefined;
          if (!brg || !s || (u.area !== null && !area.includes(u.area))) continue;
          const q = bacaQty(u.qty, brg.pecahan_boleh, s.isi);
          if (q.jenis !== "ok") continue;
          usulan.push({ id: ID(), barang_id: brg.barang_id, kode: brg.kode, nama: brg.nama, area: u.area, qty: q.qty, satuan_jual_id: s.satuan_jual_id,
            satuan: s.satuan, status: "baru" });
        }
        const kandidat: KandidatChat[] = (r?.pertanyaan?.kandidat ?? []).flatMap((k) => {
          const brg = daftar.find((x) => x.kode === k);
          return brg ? [{ barang_id: brg.barang_id, kode: brg.kode, nama: brg.nama }] : [];
        });
        const tanya = r?.pertanyaan && kandidat.length > 0 ? { teks: r.pertanyaan.teks, kandidat, selesai: false } : null;
        ubahBelum(b.laporId, (l) => ({ ...l, menunggu: false, usulan, tanya, petunjuk: usulan.length === 0 && tanya === null, alasan: null }));
      });
    } catch {
      gagal(null);
    }
  }, [adapter, kode, perangkat, daftar, area, hidup, ubahLapor]);

  /** One piece of text read from a rack in effect: what the chat answers under it, the entries to put in the list, and
   *  the lines for the assistant. A rack that fits several areas stops the reading there (rak_tanya holds the rest). */
  const susun = (pesanId: string, bagian: string, rakAwal: string | null, saat: WaktuKetik) => {
    const h = bacaPesan(bagian, area, daftar, rakAwal);
    const laporan: LaporChat[] = [];
    const antrian: Butir[] = [];
    const keAsisten: { laporId: string; teks: string }[] = [];
    for (const b of h.baris) {
      if (b.rakTanya) laporan.push({ j: "rak_tanya", id: ID(), teks: b.teks, kandidat: b.rakTanya, sisa: h.tertunda });
      if (b.rak) laporan.push({ j: "rak", id: ID(), area: b.rak });
      for (const e of b.entri) {
        const brg = barang.get(e.barang_id)!;
        const s = brg.satuan.find((x) => x.satuan_jual_id === e.satuan_jual_id);
        const id = ID();
        // [rev 3.13 review] "menunggu" (grey) until the entry is really in the list: one queued behind an open question of
        // decision 279 is not entered yet (`tandai` clears it when it is)
        laporan.push({ j: "baca", id, teks: bacaanEntri(brg.kode, brg.nama, e.area, e.qty, s?.satuan ?? ""), entri: { barang_id: e.barang_id, kode: e.kode, area: e.area, qty: e.qty,
          satuan_jual_id: e.satuan_jual_id }, ket: "menunggu" });
        antrian.push({ pesanId, laporId: id, usulanId: null, entri: e, saat });
      }
      for (const q of b.tanya) laporan.push({ j: "kode", id: ID(), kodeKetik: q.kodeKetik, area: q.area, qty: q.qty, kandidat: q.kandidat });
      if (b.belum) {
        const id = ID();
        const kirimIni = b.belum.kirimAsisten && b.teks.length <= 300;
        laporan.push({ j: "belum", id, teks: b.teks, rak: b.rakBerlaku, pesan: b.belum.pesan ?? null, kirimAsisten: kirimIni, menunggu: kirimIni,
          petunjuk: !kirimIni && b.belum.sebab !== "qty_salah" && b.belum.sebab !== "jumlah_belum", alasan: null, usulan: [], tanya: null });
        if (kirimIni) keAsisten.push({ laporId: id, teks: b.teks });
      }
    }
    return { laporan, antrian, keAsisten, rakAkhir: h.rakAkhir };
  };

  const kirimPesan = () => {
    const t = teks.trim();
    if (t === "" || tertahan()) return;
    const awal = simpananRef.current.obrolan?.at(-1)?.rakAkhir ?? null;
    const pesanId = ID();
    const saat = waktuTulis();
    const r = susun(pesanId, t, awal, saat);
    const pesan: PesanChat = { id: pesanId, teks: t, ...saat, laporan: r.laporan, rakAkhir: r.rakAkhir };
    ubahSimpanan((s) => ({ ...s, obrolan: [...(s.obrolan ?? []), pesan].slice(-PESAN_CHAT_MAKS) }));
    setTeks("");
    jalankan(r.antrian);
    if (r.keAsisten.length > 0) void tanyaAsisten(pesanId, r.keAsisten);
  };

  /** The counter chose among areas of the same name: the rack is set and the rest of the message is read from it. */
  const pilihRak = (pesanId: string, laporId: string, pilihan: string) => {
    const p = simpananRef.current.obrolan?.find((x) => x.id === pesanId);
    const l = p?.laporan.find((x) => x.id === laporId);
    if (!p || !l || l.j !== "rak_tanya" || !l.kandidat.includes(pilihan) || gandaRef.current) return;
    const r = l.sisa ? susun(pesanId, l.sisa, pilihan, waktuPesan(p)) : { laporan: [], antrian: [], keAsisten: [], rakAkhir: pilihan };
    ubahSimpanan((s) => ({ ...s, obrolan: (s.obrolan ?? []).map((x) => (x.id !== pesanId ? x : {
      ...x, rakAkhir: r.rakAkhir,
      laporan: x.laporan.flatMap((y) => (y.id === laporId ? [{ j: "rak", id: laporId, area: pilihan } as LaporChat, ...r.laporan] : [y])),
    })) }));
    jalankan(r.antrian);
    if (r.keAsisten.length > 0) void tanyaAsisten(pesanId, r.keAsisten);
  };

  /** A candidate of the device's own question (decision 277: a code that fits several items by its end). */
  const pilihKode = (pesanId: string, laporId: string, barangId: string) => {
    const p = simpananRef.current.obrolan?.find((x) => x.id === pesanId);
    const l = p?.laporan.find((x) => x.id === laporId);
    if (!p || !l || l.j !== "kode" || gandaRef.current) return;
    // [rev 3.13 review] the reading "whole text = this item's code, no quantity": nothing goes in the list
    if (l.kandidat.find((k) => k.barang_id === barangId && tanpaJumlah(k))) {
      const k = l.kandidat.find((x) => x.barang_id === barangId)!;
      ubahLapor(pesanId, laporId, () => ({ j: "belum", id: laporId, teks: l.kodeKetik, rak: l.area, pesan: `Jumlah belum ditulis untuk ${k.kode}`, kirimAsisten: false,
        menunggu: false, petunjuk: false, alasan: null, usulan: [], tanya: null }));
      return;
    }
    const r = entriDariPilihan({ kodeKetik: l.kodeKetik, area: l.area, qty: l.qty, kandidat: l.kandidat }, barangId, barang);
    if (!r || "salah" in r) return;
    const brg = barang.get(barangId)!;
    const s = brg.satuan.find((x) => x.satuan_jual_id === r.entri.satuan_jual_id);
    ubahLapor(pesanId, laporId, () => ({ j: "baca", id: laporId, teks: bacaanEntri(brg.kode, brg.nama, r.entri.area, r.entri.qty, s?.satuan ?? ""), entri: r.entri, ket: "menunggu" }));
    jalankan([{ pesanId, laporId, usulanId: null, entri: r.entri, saat: waktuPesan(p) }]);
  };

  /** "Pakai" on a card of the assistant (decision 278); `areaPilihan` when the card names no rack and none was in effect. */
  const pakaiUsulan = (pesanId: string, laporId: string, usulanId: string, areaPilihan?: string) => {
    const p = simpananRef.current.obrolan?.find((x) => x.id === pesanId);
    const l = p?.laporan.find((x) => x.id === laporId);
    if (!p || !l || l.j !== "belum" || gandaRef.current) return;
    const u = l.usulan.find((x) => x.id === usulanId);
    const a = areaPilihan ?? u?.area ?? l.rak;
    if (!u || u.status === "dipakai" || !a) return;
    jalankan([{ pesanId, laporId, usulanId, entri: { barang_id: u.barang_id, kode: u.kode, area: a, qty: u.qty, satuan_jual_id: u.satuan_jual_id },
      saat: waktuPesan(p) }]);
  };
  const lewatiUsulan = (pesanId: string, laporId: string, usulanId: string) =>
    ubahLapor(pesanId, laporId, (l) => (l.j === "belum" ? { ...l, usulan: l.usulan.map((u) => (u.id === usulanId ? { ...u, status: "dilewati" } : u)) } : l));

  /** A candidate of the assistant's question: the quantity is the one number of the line (the assistant gives none
   *  with a question); without one, or without a rack, the box is filled with the code for the counter to finish. */
  const pilihKandidat = (pesanId: string, laporId: string, barangId: string) => {
    const p = simpananRef.current.obrolan?.find((x) => x.id === pesanId);
    const l = p?.laporan.find((x) => x.id === laporId);
    const brg = barang.get(barangId);
    const s = brg ? satuanAwal(brg) : undefined;
    if (!p || !l || l.j !== "belum" || !brg || !s || gandaRef.current) return;
    const angka = angkaTunggal(l.teks);
    const q = angka ? bacaQty(angka, brg.pecahan_boleh, s.isi) : null;
    if (!l.rak || !q || q.jenis !== "ok") {
      setTeks(`${brg.kode} `);
      return;
    }
    const usulanId = ID();
    const u: UsulanChat = { id: usulanId, barang_id: brg.barang_id, kode: brg.kode, nama: brg.nama, area: l.rak, qty: q.qty, satuan_jual_id: s.satuan_jual_id, satuan: s.satuan, status: "baru" };
    ubahLapor(pesanId, laporId, (x) => (x.j === "belum" && x.tanya ? { ...x, usulan: [...x.usulan, u], tanya: { ...x.tanya, selesai: true } } : x));
    jalankan([{ pesanId, laporId, usulanId, entri: { barang_id: u.barang_id, kode: u.kode, area: l.rak, qty: u.qty, satuan_jual_id: u.satuan_jual_id },
      saat: waktuPesan(p) }]);
  };

  return { teks, setTeks, obrolan, rak, ganda, menunggu, adaMenunggu, jawabGanda, kirimPesan, pilihRak, pilihKode, pakaiUsulan, lewatiUsulan, pilihKandidat };
}

export type Obrolan = ReturnType<typeof useObrolan>;

/** Decision 279's question; shown over both views until the counter chooses. */
export function PertanyaanGanda({ g, jawab }: { g: Ganda; jawab: (p: "tambah" | "ganti" | "batal") => void }) {
  const tulis = g.jumlah !== null
    ? pesanGanda(g.kode, g.area, g.lama, g.jumlah, g.baru)
    // another unit, or a quantity that cannot be added: only "Ganti" is offered
    : `${g.kode} sudah ditulis di ${g.area} (${qtyTampil(g.lama)} ${g.satuanLama}). Ganti jadi ${qtyTampil(g.baru)} ${g.satuanBaru}?`;
  return (
    <section aria-label="Tulisan ganda" className="flex flex-col gap-2 rounded border border-amber-400 bg-amber-50 p-3">
      <p className="font-semibold">{tulis}</p>
      <p className="text-sm text-slate-700">{g.nama}</p>
      <div className="flex gap-2">
        {g.jumlah !== null ? <Besar onClick={() => jawab("tambah")}>Tambah</Besar> : null}
        <Besar onClick={() => jawab("ganti")}>Ganti</Besar>
        <Besar varian="kedua" onClick={() => jawab("batal")}>Batal</Besar>
      </div>
    </section>
  );
}

const KET: Record<string, string> = { menunggu: "menunggu", ditambah: "ditambahkan", diganti: "diganti", dibatalkan: "dibatalkan" };

/** The chat panel: the messages with their read-back lines, and the box. */
export function PanelChat({ o, area }: { o: Obrolan; area: string[] }) {
  const terkunci = o.menunggu;
  return (
    <section aria-label="Chat hitung" className="flex flex-col gap-3">
      <p className="text-sm text-slate-700">
        {o.rak ? <>Rak sekarang: <span className="font-semibold">{o.rak}</span></> : "Tulis dulu raknya, misalnya: rak a"}
      </p>
      {o.obrolan.length === 0 ? <p className="text-sm text-slate-600">Tulis rak dan hitungan, misalnya &quot;rak a&quot; lalu &quot;HPL-0012 5&quot;. Beberapa barang boleh dalam satu baris, dipisah koma.</p> : null}
      <ul aria-label="Pesan" className="flex flex-col gap-3">
        {o.obrolan.map((p) => (
          <li key={p.id} className="flex flex-col gap-1">
            <div className="self-end whitespace-pre-wrap break-words rounded bg-blue-800 px-3 py-2 text-white">{p.teks}</div>
            <ul className="flex flex-col gap-1">
              {p.laporan.map((l) => <li key={l.id}><Lapor p={p} l={l} o={o} area={area} /></li>)}
            </ul>
          </li>
        ))}
      </ul>
      <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); o.kirimPesan(); }}>
        <textarea aria-label="Pesan hitung" rows={3} maxLength={2000} value={o.teks} onChange={(e) => o.setTeks(e.target.value)}
          placeholder="rak a&#10;HPL-0012 5, HPL-0120 3"
          className="min-h-20 w-full rounded border border-slate-400 px-3 py-2 text-lg" />
        {terkunci ? <p className="text-sm text-amber-800">Jawab pertanyaan di atas dulu.</p> : null}
        <button type="submit" disabled={terkunci || o.teks.trim() === ""} className="min-h-12 w-full rounded bg-blue-800 px-4 text-base font-semibold text-white disabled:bg-slate-400">
          Kirim pesan
        </button>
      </form>
    </section>
  );
}

function Lapor({ p, l, o, area }: { p: PesanChat; l: LaporChat; o: Obrolan; area: string[] }) {
  if (l.j === "rak_tanya") {
    return (
      <div role="group" aria-label="Rak yang mana?" className="flex flex-col gap-1 rounded border border-amber-300 bg-amber-50 p-2 text-sm">
        <div className="font-semibold">Rak yang mana?</div>
        <div className="flex flex-wrap gap-2">
          {l.kandidat.map((a) => <button key={a} type="button" onClick={() => o.pilihRak(p.id, l.id, a)} className="min-h-10 rounded border border-slate-400 bg-white px-3 font-semibold">{a}</button>)}
        </div>
      </div>
    );
  }
  if (l.j === "rak") return <div className="rounded bg-slate-100 px-3 py-1.5 text-sm">Rak: <span className="font-semibold">{l.area}</span></div>;
  if (l.j === "baca") {
    return (
      <div className={`rounded px-3 py-1.5 text-sm ${l.ket === "dibatalkan" ? "bg-slate-100 text-slate-500 line-through" : l.ket === "menunggu" ? "bg-slate-100 text-slate-600" : "bg-green-50 text-green-900"}`}>
        {l.teks}{l.ket ? <span className="no-underline"> · {KET[l.ket]}</span> : null}
      </div>
    );
  }
  if (l.j === "kode") {
    return (
      <div role="group" aria-label={`${l.kodeKetik} yang mana?`} className="flex flex-col gap-1 rounded border border-amber-300 bg-amber-50 p-2 text-sm">
        <div className="font-semibold">{l.kodeKetik} yang mana?</div>
        <div className="flex flex-wrap gap-2">
          {l.kandidat.map((k) => (
            <button key={k.barang_id} type="button" onClick={() => o.pilihKode(p.id, l.id, k.barang_id)}
              className="min-h-10 rounded border border-slate-400 bg-white px-3 font-semibold">
              {tanpaJumlah(k) ? `${k.kode} (jumlah belum ditulis)` : l.kandidat.some(tanpaJumlah) ? `${k.kode} jumlah ${qtyTampil(l.qty)}` : k.kode}
              <span className="ml-1 font-normal text-slate-600">{k.nama}</span></button>
          ))}
        </div>
        <div className="text-xs text-slate-600">{l.kandidat.some(tanpaJumlah) ? `di ${l.area}` : `${l.qty.replace(".", ",")} di ${l.area}`}</div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 rounded border border-amber-300 bg-amber-50 p-2 text-sm">
      <div className="break-words">{l.teks}</div>
      <div className="font-semibold text-amber-900">belum terbaca</div>
      {l.pesan ? <div className="text-red-700">{l.pesan}</div> : null}
      {l.menunggu ? <Kotak warna="biru">Asisten sedang membaca…</Kotak> : null}
      {l.usulan.map((u) => <KartuUsulan key={u.id} u={u} l={l} p={p} o={o} area={area} />)}
      {l.tanya ? (
        <div role="group" aria-label="Pertanyaan asisten" className="flex flex-col gap-1">
          <div>{l.tanya.teks}</div>
          {l.tanya.selesai ? null : (
            <div className="flex flex-wrap gap-2">
              {l.tanya.kandidat.map((k) => (
                <button key={k.barang_id} type="button" onClick={() => o.pilihKandidat(p.id, l.id, k.barang_id)}
                  className="min-h-10 rounded border border-slate-400 bg-white px-3 font-semibold">{k.kode}<span className="ml-1 font-normal text-slate-600">{k.nama}</span></button>
              ))}
            </div>
          )}
        </div>
      ) : null}
      {l.petunjuk ? <div className="text-slate-700">{l.alasan ? `${l.alasan}. ` : ""}{PETUNJUK_TULIS_ULANG}</div> : null}
    </div>
  );
}

function KartuUsulan({ u, l, p, o, area }: { u: UsulanChat; l: Extract<LaporChat, { j: "belum" }>; p: PesanChat; o: Obrolan; area: string[] }) {
  const rak = u.area ?? l.rak;
  const baca = bacaanEntri(u.kode, u.nama, rak ?? "(pilih rak)", u.qty, u.satuan);
  if (u.status === "dilewati") return <div className="rounded bg-slate-100 px-3 py-1.5 text-slate-500 line-through">{baca}</div>;
  if (u.status === "dipakai") return <div className="rounded bg-green-50 px-3 py-1.5 text-green-900">{baca} · dipakai</div>;
  return (
    <div role="group" aria-label={`Usulan ${u.kode}`} className="flex flex-col gap-1 rounded border border-blue-300 bg-white p-2">
      <div className="font-semibold">{baca}</div>
      <div className="flex flex-wrap gap-2">
        {rak ? <button type="button" onClick={() => o.pakaiUsulan(p.id, l.id, u.id)} className="min-h-10 rounded bg-blue-800 px-4 font-semibold text-white">Pakai</button>
          : area.map((a) => <button key={a} type="button" onClick={() => o.pakaiUsulan(p.id, l.id, u.id, a)}
            className="min-h-10 rounded bg-blue-800 px-3 font-semibold text-white">Pakai di {a}</button>)}
        <button type="button" onClick={() => o.lewatiUsulan(p.id, l.id, u.id)} className="min-h-10 rounded border border-slate-400 bg-white px-3 font-semibold">Abaikan</button>
      </div>
    </div>
  );
}
