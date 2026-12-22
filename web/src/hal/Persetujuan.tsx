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
// [rev 3.54] (decision 400) A commission payment by someone who is not the owner ('komisi'): the recipient's name and identity as the
// database stored them in the request, the figures, the place, the nota and the note; the nota's number is read by id the same way (and the
// name too, for a request without one).
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { Jawaban } from "@pos/kontrak";
import type { SlipGaji } from "../data/gaji.ts";
import type { Persetujuan as P } from "../data/jenis.ts";
import type { PoRingkas } from "../data/po.ts";
import { kunciBaru } from "../data/kirim.ts";
import { labelTempat } from "../data/label-laporan.ts";
import { saring } from "../data/saring.ts";
import { rupiah, tanggalTampil, waktuTampil } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { FormPin, JUDUL_JENIS, teksRincianKomisi } from "../komponen/Persetujuan.tsx";
import { SaringDaftar, TidakCocok } from "../komponen/SaringDaftar.tsx";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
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

/** [rev 3.54] The names a 'komisi' request refers to, by id (undefined: not read yet; null: the store has none). */
interface AcuanKomisi { penerima: Record<string, string | null>; nota: Record<string, string | null> }

/** The ids a 'komisi' request still has to be read by (null when there is nothing to read): the recipient's only without a stored name. */
const idRincianKomisi = (p: P): { penerima: string | null; nota: string | null } => {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const bernama = typeof r.penerima_nama === "string" && r.penerima_nama !== "";
  return { penerima: !bernama && typeof r.penerima_id === "string" ? r.penerima_id : null, nota: typeof r.nota_id === "string" ? r.nota_id : null };
};

function RincianKomisi({ p, acuan }: { p: P; acuan: AcuanKomisi }) {
  const id = idRincianKomisi(p);
  const sebut = (x: string | null | undefined) => (x === undefined ? "memuat…" : x ?? "tidak ditemukan");
  return (
    <div className="text-xs text-slate-600" data-testid="rincian-komisi">
      {teksRincianKomisi((p.rincian ?? {}) as Record<string, unknown>, sebut(id.penerima ? acuan.penerima[id.penerima] : null), id.nota ? sebut(acuan.nota[id.nota]) : null)}
    </div>
  );
}

/** [rev 3.8] What a purchase request is for, from its rincian (the senior's payload or the replacement). */
function RincianPembelian({ p, kategori, slip, komisi }: { p: P; kategori: Record<string, string>; slip: Record<string, SlipGaji | null>; komisi: AcuanKomisi }) {
  if (p.jenisAksi === "biaya" || p.jenisAksi === "pindah_uang") return <RincianKantor p={p} kategori={kategori} />;
  if (p.jenisAksi === "gaji") return <RincianGaji p={p} slip={slip} />;
  if (p.jenisAksi === "komisi") return <RincianKomisi p={p} acuan={komisi} />;
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? null) as Record<string, unknown> | null;
  // [rev 3.13] a paper nota: the approver sees the number and the date written on the paper (decision 228 binds both)
  if (p.jenisAksi === "nota_kertas" && typeof r.nomor_kertas === "string") {
    return <div className="text-xs text-slate-600">Nomor nota kertas {r.nomor_kertas} · tanggal {tanggalTampil(String(r.tanggal_kertas ?? ""))}</div>;
  }
  const nomor = (r.nomor_nota ?? r.nomor_tagihan ?? pg?.nomor_nota ?? null) as string | null;
  const baris = (r.baris ?? pg?.baris ?? null) as unknown[] | null;
  const alokasi = (r.alokasi ?? null) as unknown[] | null;
  if (!nomor && !baris && !alokasi) return null;
  return (
    <div className="text-xs text-slate-600">
      {nomor ? <>Nomor {nomor}</> : null}{baris ? <> · {baris.length} baris</> : null}{alokasi ? <> · {alokasi.length} tagihan</> : null}
      {r.tempat ? <> · dari {labelTempat(String(r.tempat)).toLowerCase()}</> : null}
    </div>
  );
}

/** The document number a request names in its rincian (the same fields RincianPembelian shows). */
function nomorRincian(p: P): string | null {
  const r = (p.rincian ?? {}) as Record<string, unknown>;
  const pg = (r.pengganti ?? null) as Record<string, unknown> | null;
  const n = r.nomor_kertas ?? r.nomor_nota ?? r.nomor_tagihan ?? r.nomor ?? pg?.nomor_nota ?? null;
  return typeof n === "string" ? n : null;
}

export function HalPersetujuan() {
  const { adapter, tokoAktif, saya, tandaiKoneksi } = useApp();
  const baca = useBaca();
  const toko = tokoAktif?.toko.id ?? null;
  const [daftar, setDaftar] = useState<P[] | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  /** [rev 3.50] (decision 365) the refusal of the owner's decision of a PO, with its number */
  const [tolakPo, setTolakPo] = useState<{ nomor: string; jawaban: Jawaban } | null>(null);
  /** [rev 3.50] the finished PO decisions to show ("PO <nomor> disetujui/ditolak"): several may finish at once (also those that landed while
   *  the page was closed), so each is kept, not only the last */
  const [pesanPo, setPesanPo] = useState<string[]>([]);
  const [pin, setPin] = useState<string | null>(null);
  const [catatan, setCatatan] = useState("");
  const [cari, setCari] = useState("");
  /** [rev 3.49] the store's expense category names by id, read (owner only) when a 'biaya' request names one not known yet */
  const [kategori, setKategori] = useState<Record<string, string>>({});
  /** [rev 3.50] the owner's waiting purchase orders (null until read; a failed read keeps the last list) */
  const [poMenunggu, setPoMenunggu] = useState<PoRingkas[] | null>(null);
  const kategoriDiminta = useRef(new Set<string>());
  /** [rev 3.51] the slips a 'gaji' request names, by id, read (owner only) when not known yet; null: not found in this store */
  const [slipGaji, setSlipGaji] = useState<Record<string, SlipGaji | null>>({});
  const slipDiminta = useRef(new Set<string>());
  /** [rev 3.54] the recipients and notas a 'komisi' request names, read (owner only) when not known yet */
  const [komisi, setKomisi] = useState<AcuanKomisi>({ penerima: {}, nota: {} });
  const komisiDiminta = useRef(new Set<string>());

  const pemilik = tokoAktif?.peran === "pemilik";
  const muat = useCallback(async () => {
    if (!toko) return;
    // [rev 3.8] the owner also sees the kinds only the owner decides (PersetujuanMenungguPemilik)
    const h = await baca(async () => {
      const [a, b] = await Promise.all([adapter.persetujuanMenunggu(toko), pemilik ? adapter.persetujuanMenungguPemilik(toko) : Promise.resolve([])]);
      return [...b, ...a].sort((x, y) => y.dibuatPada.localeCompare(x.dibuatPada));
    });
    if (h.ok) setDaftar(h.nilai);
    else setPesan(h.pesan);
    // [rev 3.50] the waiting POs: the owner only (putuskan_po is the owner's); a read of its own, so a failure does not hide the requests
    if (pemilik) {
      const hp = await baca(() => adapter.poMenunggu(toko));
      if (hp.ok) setPoMenunggu(hp.nilai);
    }
  }, [adapter, baca, toko, pemilik]);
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

  useEffect(() => {
    if (!toko || !pemilik) return;
    // side reads, never cancelled by the next refresh; a failed one shows "memuat…" and is asked again on the next refresh
    const baca1 = (jenis: keyof AcuanKomisi, id: string | null, f: (id: string) => Promise<string | null>) => {
      if (!id || komisiDiminta.current.has(id)) return;
      komisiDiminta.current.add(id);
      f(id).then((nama) => setKomisi((x) => ({ ...x, [jenis]: { ...x[jenis], [id]: nama } }))).catch(() => { komisiDiminta.current.delete(id); });
    };
    for (const p of daftar ?? []) {
      if (p.jenisAksi !== "komisi") continue;
      const id = idRincianKomisi(p);
      baca1("penerima", id.penerima, (x) => adapter.pelangganById(toko, x).then((c) => c?.nama ?? null));
      baca1("nota", id.nota, (x) => adapter.notaById(toko, x).then((n) => n?.nomor ?? null));
    }
  }, [adapter, toko, pemilik, daftar]);

  const putuskan = async (p: P, keputusan: "disetujui" | "ditolak") => {
    if (!toko) return;
    setTolak(null);
    setPesanPo([]);
    try {
      const j = await adapter.putuskanPersetujuan({ toko, kunci: kunciBaru(), permintaan_id: p.id, keputusan, cara: "ponsel", catatan: catatan.trim() || null });
      tandaiKoneksi(false);
      if (j.ok) {
        setPesan(keputusan === "disetujui" ? "Disetujui" : "Ditolak");
        setCatatan("");
      } else setTolak(j);
      void muat();
    } catch {
      tandaiKoneksi(true);
      setPesan("Tidak ada koneksi");
    }
  };

  if (!toko) return null;
  const bolehPutus = PERAN_PENYETUJU.has(tokoAktif?.peran ?? "");
  // [rev 3.50] (decision 365) the waiting POs, then those no longer waiting whose decision is still open in this tab (read on every render)
  const poTampil = pemilik ? [...(poMenunggu ?? [])] : [];
  if (pemilik && saya) for (const p of poPutusTerbuka(saya.uid, toko)) if (!poTampil.some((x) => x.id === p.id)) poTampil.push(p);
  const tampil = saring(daftar ?? [], cari, (p) => [JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi, p.notaNomor, nomorRincian(p), p.nilaiBanding, p.alasan, p.dimintaOlehNama, waktuTampil(p.dibuatPada)]);
  return (
    <div className="max-w-5xl">
      <Judul kanan={<Tombol varian="kedua" onClick={muat}>Muat ulang</Tombol>}>Persetujuan</Judul>
      {pesan ? <PesanInfo>{pesan}</PesanInfo> : null}
      {pesanPo.map((t) => <PesanInfo key={t}>{t}</PesanInfo>)}
      <PesanTolak jawaban={tolak} />
      {tolakPo ? <PesanTolak jawaban={tolakPo.jawaban}><div className="text-sm">PO {tolakPo.nomor}</div></PesanTolak> : null}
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
                  <KeputusanPo toko={toko} po={po} onSelesai={(teks) => { setTolakPo(null); setPesan(null); setPesanPo((x) => [...x.filter((y) => y !== teks), teks]); void muat(); }}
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
      <ul className="flex flex-col gap-2" aria-label="Permintaan persetujuan">
        {tampil.map((p) => (
          <li key={p.id} className="rounded bg-white p-3">
            <div className="flex justify-between">
              <b>{JUDUL_JENIS[p.jenisAksi] ?? p.jenisAksi}{p.notaNomor ? ` · ${p.notaNomor}` : ""}</b>
              <span>{p.nilaiBanding !== null ? rupiah(p.nilaiBanding) : ""}</span>
            </div>
            <div className="text-sm">{p.alasan}</div>
            <RincianPembelian p={p} kategori={kategori} slip={slipGaji} komisi={komisi} />
            <div className="text-xs text-slate-500">dari {p.dimintaOlehNama ?? "?"} · {waktuTampil(p.dibuatPada)} · berlaku s.d. {waktuTampil(p.kedaluwarsaPada)}</div>
            {bolehPutus && p.dimintaOleh !== saya?.uid ? (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input aria-label="Catatan" placeholder="Catatan" className="rounded border px-2 py-1 text-sm" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
                <Tombol onClick={() => putuskan(p, "disetujui")}>Setujui</Tombol>
                <Tombol varian="bahaya" onClick={() => putuskan(p, "ditolak")}>Tolak</Tombol>
              </div>
            ) : (
              <div className="mt-2">
                {pin === p.id ? <FormPin toko={toko} permintaanId={p.id} jenisAksi={p.jenisAksi} onSelesai={() => { setPin(null); void muat(); }} />
                  : <Tombol varian="kedua" onClick={() => setPin(p.id)}>Putuskan dengan PIN</Tombol>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
