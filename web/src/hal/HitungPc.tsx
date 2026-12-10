// Hitung stok (4.9 kirim_hitung_pc, decision 291): a cashier, a senior or the owner types the quantities of a running stock count
// on the PC, without a phone link. The count is blind: the read gives no stock and no cost, and the screen shows none.
//   * the typed quantities of (user, store, count, area) are kept in localStorage as they are typed (data/hitung-pc.ts) and
//     removed only after a confirmed send;
//   * an area is sent once, when finished, under ONE request key per intent (komponen/niat.ts: the key is kept after a refusal,
//     frozen with its payload when the outcome is unknown, ended at ok); [rev 3.22] (decision 292) any counter may revise any area, whoever
//     counted it: the sheet starts from the area's count that the review uses (data/hitung-pc.ts kirimanBerlaku, the twin of
//     _baris_hitung_berlaku) and a later send replaces it, so the confirmation says so;
//   * stock changes only when the owner approves the count (setujui_opname), never here.
import { bacaQty, type Jawaban, PESAN_KODE } from "@pos/kontrak";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { BATAS_CATATAN_PC, type DrafPc, bacaDrafLengkap, cocokBarangPc, drafDariKiriman, hapusDraf, kirimanBerlaku, kunciDraf, susunBarisPc, tulisDraf, type BarisPc } from "../data/hitung-pc.ts";
import { pesanTerlaluBanyak } from "../data/hitung.ts";
import { type BarangHitungPc, type DataHitungPc, type KirimanPc, type OpnameRingkas } from "../data/opname.ts";
import { qtyTampil, waktuTampil } from "../data/waktu.ts";
import { Konfirmasi } from "../komponen/Konfirmasi.tsx";
import { useBaca } from "../komponen/kirim.ts";
import { type HasilTulis, useNiat } from "../komponen/niat.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

const NAMA_NIAT = "hitung-pc";
const BATAS_TAMPIL = 50;
const nama = (opname: string, area: string) => `kirim:${opname}:${area}`;
const teksQtySalah = (q: { kode: string; pesan?: string }): string =>
  q.pesan ?? (q.kode === "KETIKAN_SALAH" ? "Tulis angka saja, misalnya 12 atau 12,5" : PESAN_KODE[q.kode] ?? q.kode);

/** What a kept send shows beside its frozen banner. */
interface Tampil { opname: string; area: string; jumlah: number }
interface Rencana { opname: string; area: string; baris: BarisPc[]; kiriman: KirimanPc | null }
/** What the sheet hands over at "Kirim hitungan area ini": the rows, the whole draft, and the count the sheet was started against. */
interface Ajuan { baris: BarisPc[]; draf: DrafPc; awalId: string | null }
/** The area was counted by someone else since the sheet was opened: the reload that showed it, and what the user was about to send. */
interface Bentrok { opname: string; area: string; ajuan: Ajuan; kiriman: KirimanPc; segar: DataHitungPc }

/** The screen is for kasir, kasir_senior and pemilik (4.5: the roles of kirim_hitung_pc); the database refuses anyone else as well. */
export function HalHitungPc() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (tokoAktif.peran !== "kasir" && tokoAktif.peran !== "kasir_senior" && tokoAktif.peran !== "pemilik") {
    return <PesanInfo warna="kuning">Halaman hitung stok hanya untuk kasir, kasir senior dan pemilik.</PesanInfo>;
  }
  return <HitungPc key={tokoAktif.toko.id} toko={tokoAktif.toko.id} />;
}

function HitungPc({ toko }: { toko: string }) {
  const { adapter, saya } = useApp();
  const baca = useBaca();
  const niat = useNiat(toko, { simpan: NAMA_NIAT });
  const uid = saya?.uid ?? "";
  const [param] = useSearchParams();
  const [data, setData] = useState<DataHitungPc | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [opnameId, setOpnameId] = useState<string | null>(param.get("opname"));
  const [areaPilih, setAreaPilih] = useState<string | null>(null);
  const [berhasil, setBerhasil] = useState<Tampil | null>(null);
  const [rencana, setRencana] = useState<Rencana | null>(null);
  const [bentrok, setBentrok] = useState<Bentrok | null>(null);
  /** the read before a send is running */
  const [memeriksa, setMemeriksa] = useState(false);
  /** bumped when a draft was cleared outside the sheet: the sheet starts again from the storage */
  const [versi, setVersi] = useState(0);
  const hidup = useRef(true);
  useEffect(() => {
    hidup.current = true;
    return () => { hidup.current = false; };
  }, []);

  const muat = useCallback(async () => {
    const h = await baca(() => adapter.hitungPc(toko));
    if (!hidup.current) return;
    if (h.ok) { setData(h.nilai); setPesan(null); } else setPesan(h.pesan);
  }, [adapter, baca, toko]);
  useEffect(() => { void muat(); }, [muat]);

  const opname: OpnameRingkas | null = data ? (data.opname.find((o) => o.stokOpnameId === opnameId) ?? data.opname[0] ?? null) : null;
  const area = opname ? (areaPilih && opname.area.includes(areaPilih) ? areaPilih : opname.area[0] ?? "") : "";
  const kirimanOpname = useMemo(() => (data && opname ? data.kiriman.filter((k) => k.stokOpnameId === opname.stokOpnameId) : []), [data, opname]);
  const barangPeta = useMemo(() => new Map((data?.barang ?? []).map((b) => [b.id, b])), [data]);

  // an ok answer that landed while this screen was closed: shown once, and that area's draft is cleared
  useEffect(() => {
    if (!opname) return;
    for (const a of opname.area) {
      const x = niat.hasilTertunda(nama(opname.stokOpnameId, a));
      if (!x) continue;
      niat.buangHasilTertunda(nama(opname.stokOpnameId, a));
      hapusDraf(kunciDraf(uid, toko, opname.stokOpnameId, a));
      const t = x.tampil as Tampil | undefined;
      if (t) setBerhasil(t);
      setVersi((v) => v + 1);
    }
    // once per count, when it is known
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opname?.stokOpnameId]);

  const beku = (a: string) => (opname ? niat.tidakPasti(nama(opname.stokOpnameId, a)) : false);
  const bekuAda = opname ? opname.area.filter(beku) : [];

  const selesaiOk = (t: Tampil) => {
    hapusDraf(kunciDraf(uid, toko, t.opname, t.area));
    setTolak(null);
    setInfo(null);
    if (hidup.current) { setBerhasil(t); setVersi((v) => v + 1); }
    void muat();
  };
  const urus = (h: HasilTulis<unknown>, t: Tampil) => {
    const n = nama(t.opname, t.area);
    if (h.jenis === "ok") { niat.selesai(n); selesaiOk(t); }
    else if (h.jenis === "tolak") {
      setTolak(h.jawaban);
      if (h.jawaban.kode === "OPNAME_TIDAK_TERBUKA" || h.jawaban.kode === "OPNAME_TIDAK_DITEMUKAN") void muat();
    } else if (h.jenis === "masuk_ulang") setInfo("Masuk ulang");
    // "periksa": frozen; the banner offers the same request again
  };

  /**
   * "Kirim hitungan area ini": first read the counts again. When the count that applies to the area is not the one the sheet started from, someone
   * counted it meanwhile: nothing is sent until the user chooses (a send replaces the area's count whole). A failed read blocks the send.
   */
  const periksaDulu = async (opnameId: string, a: string, ajuan: Ajuan) => {
    setTolak(null);
    setMemeriksa(true);
    const h = await baca(() => adapter.hitungPc(toko));
    if (!hidup.current) return;
    setMemeriksa(false);
    if (!h.ok) { setPesan(h.pesan); return; }
    setPesan(null);
    const segar = h.nilai;
    const sekarang = kirimanBerlaku(segar.kiriman.filter((k) => k.stokOpnameId === opnameId), a);
    // a count that no longer applies (withdrawn) leaves nothing to overwrite: the normal confirmation
    if (sekarang && sekarang.id !== ajuan.awalId) { setBentrok({ opname: opnameId, area: a, ajuan, kiriman: sekarang, segar }); return; }
    setData(segar);
    setRencana({ opname: opnameId, area: a, baris: ajuan.baris, kiriman: sekarang });
  };
  const muatTerbaru = (b: Bentrok) => {
    hapusDraf(kunciDraf(uid, toko, b.opname, b.area));
    setBentrok(null);
    setBerhasil(null);
    setData(b.segar);
    setVersi((v) => v + 1);
  };
  const tetapKirim = (b: Bentrok) => {
    // the typing is kept with the count it now knows, so that backing out of the confirmation does not ask again
    tulisDraf(kunciDraf(uid, toko, b.opname, b.area), b.ajuan.draf, b.kiriman.id);
    setBentrok(null);
    setData(b.segar);
    setRencana({ opname: b.opname, area: b.area, baris: b.ajuan.baris, kiriman: b.kiriman });
  };

  const kirim = async (r: Rencana) => {
    setRencana(null);
    setTolak(null);
    setInfo(null);
    setBerhasil(null);
    const t: Tampil = { opname: r.opname, area: r.area, jumlah: r.baris.length };
    urus(await niat.tulis(nama(r.opname, r.area), "kirim_hitung_pc", { versi: 1, stok_opname_id: r.opname, baris: r.baris }, t), t);
  };
  const ulang = async (a: string) => {
    if (!opname) return;
    const t = niat.tampilnya(nama(opname.stokOpnameId, a)) as Tampil | undefined;
    setInfo(null);
    const h = await niat.ulang(nama(opname.stokOpnameId, a), "kirim_hitung_pc");
    if (t) urus(h, t);
  };
  const periksa = async (a: string) => {
    if (!opname) return;
    const n = nama(opname.stokOpnameId, a);
    const t = niat.tampilnya(n) as Tampil | undefined;
    setInfo(null);
    try {
      const j = await niat.periksa(n);
      if (j === "sibuk") return;
      if (j && t) return urus({ jenis: "ok", jawaban: j }, t);
      setInfo("Belum tercatat di server. Aman dikirim ulang (permintaan yang sama).");
    } catch {
      setInfo("Tidak ada koneksi");
    }
  };

  if (data === null) return pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : <p className="text-slate-500">Memuat…</p>;
  if (!opname) {
    return (
      <div className="flex max-w-3xl flex-col gap-3">
        <Judul>Hitung stok</Judul>
        <PesanInfo>Belum ada stok opname yang berjalan. Pemilik memulainya dari menu Stok opname.</PesanInfo>
      </div>
    );
  }
  const dibuka = opname.status === "dibuka";
  const berisi = (a: string) => kirimanBerlaku(kirimanOpname, a) !== null;
  const bekuArea = beku(area);
  const kirimanArea = kirimanBerlaku(kirimanOpname, area);

  return (
    <div className="flex max-w-4xl flex-col gap-3">
      <Judul>Hitung stok</Judul>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}
      {data.opname.length > 1 ? (
        <label className="flex flex-col text-sm">Opname
          <select aria-label="Pilih opname" className="rounded border border-slate-300 bg-white px-2 py-1" value={opname.stokOpnameId}
            onChange={(e) => { setOpnameId(e.target.value); setAreaPilih(null); setBerhasil(null); }}>
            {data.opname.map((o) => <option key={o.stokOpnameId} value={o.stokOpnameId}>{o.judul}</option>)}
          </select>
        </label>
      ) : <p className="text-sm text-slate-700">Opname: <span className="font-semibold">{opname.judul}</span></p>}
      <p className="text-sm text-slate-600">Stok baru berubah setelah pemilik menyetujui hasil opname.</p>
      {!dibuka ? <PesanInfo warna="kuning">Penghitungan sudah ditutup oleh pemilik. Hitungan baru tidak bisa dikirim.</PesanInfo> : null}
      {bekuAda.map((a) => (
        <PesanInfo key={a} warna="kuning">
          <div className="font-semibold">Pengiriman area {a} belum pasti</div>
          <div>{niat.sibuk ? "Permintaan sebelumnya masih dikirim. Tunggu sebentar." : "Tidak ada koneksi atau jawaban tidak sampai. Isian area ini dikunci. Kirim ulang permintaan yang sama, atau periksa apakah sudah tercatat."}</div>
          <div className="mt-2 flex gap-2">
            <Tombol disabled={niat.sibuk} onClick={() => void ulang(a)}>Kirim ulang</Tombol>
            <Tombol varian="kedua" disabled={niat.sibuk} onClick={() => void periksa(a)}>Periksa</Tombol>
            {a !== area ? <Tombol varian="kedua" onClick={() => setAreaPilih(a)}>Buka area {a}</Tombol> : null}
          </div>
        </PesanInfo>
      ))}
      {berhasil ? <PesanInfo warna="hijau">Hitungan area {berhasil.area} terkirim ({berhasil.jumlah} barang). Menunggu persetujuan pemilik.</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />

      {opname.area.length > 1 ? (
        <div role="group" aria-label="Area" className="flex flex-wrap gap-2">
          {opname.area.map((a) => (
            <Tombol key={a} varian={a === area ? "pilih" : "kedua"} aria-pressed={a === area} onClick={() => { setAreaPilih(a); setTolak(null); setBerhasil(null); }}>
              {a}{berisi(a) ? " (sudah dihitung)" : ""}
            </Tombol>
          ))}
        </div>
      ) : <p className="text-sm">Area: <span className="font-semibold">{area}</span></p>}

      {dibuka ? (
        <Lembar key={`${opname.stokOpnameId}/${area}/${versi}/${kirimanArea?.id ?? ""}`} awal={kirimanArea} uid={uid} toko={toko} opnameId={opname.stokOpnameId} area={area} barang={data.barang}
          terkunci={bekuArea || niat.sibuk || memeriksa} onKirim={(ajuan) => void periksaDulu(opname.stokOpnameId, area, ajuan)} />
      ) : null}

      <DaftarKiriman kiriman={kirimanOpname} area={opname.area} barang={barangPeta} />

      {bentrok ? (
        <Konfirmasi judul="Area ini sudah dihitung orang lain" ya="Muat hitungan terbaru" onYa={() => muatTerbaru(bentrok)} onBatal={() => setBentrok(null)}
          lain={{ label: "Tetap kirim isian saya", onKlik: () => tetapKirim(bentrok) }}>
          <p>Area {bentrok.area} sudah dihitung oleh {bentrok.kiriman.namaPenghitung} ({waktuTampil(bentrok.kiriman.dipakaiPada)}) sejak lembar ini dibuka. Kalau Anda mengirim isian ini, hitungan itu diganti seluruhnya.</p>
        </Konfirmasi>
      ) : null}

      {rencana ? (
        <Konfirmasi judul="Kirim hitungan area ini?" ya="Kirim" onYa={() => void kirim(rencana)} onBatal={() => setRencana(null)} nonaktif={niat.sibuk}>
          <p>Kirim {rencana.baris.length} barang untuk area {rencana.area}? Setelah dikirim, hitungan area ini menunggu persetujuan pemilik.</p>
          {rencana.kiriman ? (
            <p className="font-semibold text-amber-800">Area ini sudah dihitung oleh {rencana.kiriman.namaPenghitung} ({waktuTampil(rencana.kiriman.dipakaiPada)}). Kiriman baru menggantikan hitungan itu untuk area ini.</p>
          ) : null}
        </Konfirmasi>
      ) : null}
    </div>
  );
}

/** The count sheet of one area: search, the items with a quantity box and a note, the running summary and the send button. */
function Lembar({ uid, toko, opnameId, area, barang, awal, terkunci, onKirim }: {
  awal: KirimanPc | null; uid: string; toko: string; opnameId: string; area: string; barang: BarangHitungPc[]; terkunci: boolean; onKirim: (ajuan: Ajuan) => void;
}) {
  const kunci = kunciDraf(uid, toko, opnameId, area);
  // a stored draft always wins; with none, the sheet starts from the rows of the send that counts for this area, whoever typed them
  // (kept in memory only: it is written to the device by the first edit)
  // `awalId` is the count this sheet was started against (kept with the stored draft; null for a sheet that started empty or an old draft)
  const [mulai] = useState(() => {
    const simpan = bacaDrafLengkap(kunci);
    if (Object.keys(simpan.draf).length > 0) return { draf: simpan.draf, diambil: false, awalId: simpan.awal };
    if (!awal) return { draf: {}, diambil: false, awalId: null };
    const dari = drafDariKiriman(awal.baris, area);
    return { draf: dari, diambil: Object.keys(dari).length > 0, awalId: awal.id };
  });
  const [mengerti, setMengerti] = useState(false);
  const [draf, setDraf] = useState<DrafPc>(mulai.draf);
  const drafRef = useRef(draf);
  const [cari, setCari] = useState("");
  const [hanyaIsi, setHanyaIsi] = useState(false);
  const [tampil, setTampil] = useState(BATAS_TAMPIL);

  const ubah = useCallback((id: string, bidang: "teks" | "catatan", nilai: string) => {
    const lama = drafRef.current[id] ?? { teks: "", catatan: "" };
    const baru = { ...drafRef.current };
    const x = { ...lama, [bidang]: nilai };
    if (x.teks === "" && x.catatan === "") delete baru[id]; else baru[id] = x;
    drafRef.current = baru;
    tulisDraf(kunci, baru, mulai.awalId);
    setDraf(baru);
  }, [kunci, mulai.awalId]);

  const { baris, salah, terlaluBanyak, hilang } = useMemo(() => susunBarisPc(barang, draf, area), [barang, draf, area]);
  const cocok = useMemo(() => barang.filter((b) => {
    if (hanyaIsi && !(draf[b.id]?.teks.trim())) return false;
    return cocokBarangPc(b, cari);
  }), [barang, draf, cari, hanyaIsi]);
  const adaDraf = Object.keys(draf).length > 0;

  const ke = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const semua = [...(e.currentTarget.closest("ul")?.querySelectorAll<HTMLInputElement>("input[data-qty]") ?? [])];
    semua[semua.indexOf(e.currentTarget) + 1]?.focus();
  }, []);

  return (
    <section aria-label="Lembar hitung" className="flex flex-col gap-2 rounded bg-white p-3">
      <fieldset disabled={terkunci} className="flex flex-col gap-2">
        <input type="search" aria-label="Cari barang" placeholder="Cari kode, nama, merek, kategori atau nama lama" autoComplete="off" value={cari}
          onChange={(e) => { setCari(e.target.value); setTampil(BATAS_TAMPIL); }} className="rounded border border-slate-300 px-3 py-2" />
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span data-testid="ringkas-isi">{baris.length} barang diisi</span>
          <button type="button" aria-pressed={hanyaIsi} onClick={() => { setHanyaIsi((v) => !v); setTampil(BATAS_TAMPIL); }}
            className={`rounded border px-3 py-1 font-semibold ${hanyaIsi ? "border-blue-800 bg-blue-100" : "border-slate-300 bg-white"}`}>Sudah diisi</button>
        </div>
        <p className="text-xs text-slate-600">Barang yang jumlahnya dikosongkan tidak ikut dikirim. Tulis 0 bila barang sudah dilihat dan ternyata tidak ada. Satuan: satuan dasar barang.</p>
        {mulai.diambil && awal ? <p className="text-xs text-blue-800">Isian diambil dari hitungan terakhir area ini (oleh {awal.namaPenghitung}, {waktuTampil(awal.dipakaiPada)}). Ubah yang perlu, lalu kirim lagi.</p> : null}
        <ul aria-label="Daftar barang" className="flex flex-col divide-y divide-slate-200">
          {cocok.slice(0, tampil).map((b) => <BarisBarang key={b.id} b={b} isian={draf[b.id]} ubah={ubah} ke={ke} />)}
        </ul>
        {cocok.length === 0 ? <p className="text-slate-600">Tidak ada barang yang cocok.</p> : null}
        {cocok.length > tampil ? <Tombol varian="kedua" onClick={() => setTampil((n) => n + BATAS_TAMPIL)}>Tampilkan lebih banyak</Tombol> : null}
      </fieldset>
      {salah.length > 0 ? <PesanInfo warna="kuning">Ada {salah.length} isian yang belum benar. Perbaiki dulu.</PesanInfo> : null}
      {terlaluBanyak ? <PesanInfo warna="kuning">{pesanTerlaluBanyak(baris.length)}</PesanInfo> : null}
      {hilang.length > 0 ? (
        <div className="flex flex-col gap-1">
          <PesanInfo warna="kuning">{`${hilang.length} barang dari hitungan sebelumnya tidak ada di daftar barang aktif dan tidak ikut dikirim: ${hilang.slice(0, 5).map((id) => id.slice(0, 8)).join(", ")}${hilang.length > 5 ? ", dan lainnya" : ""}.`}</PesanInfo>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={mengerti} onChange={(e) => setMengerti(e.target.checked)} />Saya mengerti, kirim tanpa barang itu
          </label>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Tombol disabled={terkunci || baris.length === 0 || salah.length > 0 || terlaluBanyak || (hilang.length > 0 && !mengerti)} onClick={() => onKirim({ baris, draf, awalId: mulai.awalId })}>Kirim hitungan area ini</Tombol>
        {adaDraf ? <span className="text-xs text-slate-500">Draf tersimpan di perangkat ini</span> : null}
      </div>
    </section>
  );
}

const BarisBarang = memo(function BarisBarang({ b, isian, ubah, ke }: {
  b: BarangHitungPc; isian: { teks: string; catatan: string } | undefined; ubah: (id: string, bidang: "teks" | "catatan", nilai: string) => void;
  ke: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  const hasil = isian ? bacaQty(isian.teks, b.qtyPecahanBoleh, 1) : null;
  return (
    <li className="flex flex-col gap-1 py-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="min-w-0">
          <span className="break-words font-semibold">{b.nama}</span>
          <span className="ml-2 text-xs text-slate-600">{b.kode}{b.merek ? ` · ${b.merek}` : ""}{b.qtyPecahanBoleh ? " · boleh pecahan" : ""}</span>
          {b.namaToqoo.length ? <div className="text-xs text-slate-500">Nama lama: {b.namaToqoo.join(", ")}</div> : null}
        </div>
        <div className="flex items-center gap-2">
          <input data-qty aria-label={`Jumlah ${b.nama}`} inputMode="decimal" autoComplete="off" placeholder="Jumlah" value={isian?.teks ?? ""}
            onChange={(e) => ubah(b.id, "teks", e.target.value)} onKeyDown={ke} aria-invalid={hasil?.jenis === "salah"}
            className={`w-28 rounded border px-2 py-1 text-right ${hasil?.jenis === "salah" ? "border-red-600" : "border-slate-400"}`} />
          <span className="w-12 text-sm font-semibold">{b.satuanDasar}</span>
        </div>
      </div>
      <input aria-label={`Catatan ${b.nama}`} placeholder="Catatan (boleh kosong)" maxLength={BATAS_CATATAN_PC} value={isian?.catatan ?? ""}
        onChange={(e) => ubah(b.id, "catatan", e.target.value)} className="rounded border border-slate-200 px-2 py-0.5 text-sm" />
      {hasil?.jenis === "salah" ? <p role="alert" className="text-sm font-semibold text-red-700">{teksQtySalah(hasil)}</p> : null}
    </li>
  );
});

/**
 * Every send of this count (PC calls of every user and used phone links), newest first; each opens read-only. Per area, the send
 * `kirimanBerlaku` picks is "Dipakai", the others "Diganti hitungan lain"; a withdrawn one counts for nothing. A send of two areas can
 * be used for one and replaced for the other, so that is told per area.
 */
function DaftarKiriman({ kiriman, area, barang }: { kiriman: KirimanPc[]; area: string[]; barang: Map<string, BarangHitungPc> }) {
  const urut = [...kiriman].sort((x, y) => (y.dipakaiPada ?? "").localeCompare(x.dipakaiPada ?? ""));
  const dipakai = new Map(area.map((a) => [a, kirimanBerlaku(kiriman, a)?.id ?? null]));
  /** the areas this send has rows for, in the count's order, split by whether it is the one that counts */
  const status = (k: KirimanPc) => {
    const ada = area.filter((a) => k.baris.some((r) => r.area === a));
    return { dipakai: ada.filter((a) => dipakai.get(a) === k.id), diganti: ada.filter((a) => dipakai.get(a) !== k.id) };
  };
  const tanda = (k: KirimanPc) => {
    if (k.ditarikPada) return [<span key="t" className="ml-2 text-amber-800">Ditarik pemilik, tidak dihitung</span>];
    const { dipakai: pakai, diganti } = status(k);
    const satu = pakai.length === 0 || diganti.length === 0;
    return [
      pakai.length ? <span key="p" className="ml-2 text-green-800">{satu ? "Dipakai" : `Dipakai: ${pakai.join(", ")}`}</span> : null,
      diganti.length ? <span key="d" className="ml-2 text-slate-600">{satu ? "Diganti hitungan lain" : `Diganti hitungan lain: ${diganti.join(", ")}`}</span> : null,
    ];
  };
  return (
    <section aria-label="Kiriman hitungan" className="flex flex-col gap-2 rounded bg-white p-3">
      <h2 className="font-semibold">Kiriman hitungan</h2>
      {urut.length === 0 ? <p className="text-sm text-slate-500">Belum ada kiriman.</p> : urut.map((k) => (
        <details key={k.id} className="rounded border border-slate-200 p-2">
          <summary className="cursor-pointer text-sm">
            <span className="font-semibold">{k.namaPenghitung}</span> · <span className="font-semibold">{k.area.join(", ")}</span> · {waktuTampil(k.dipakaiPada)} · {k.baris.length} barang
            <span className="ml-2 text-slate-600">{k.diketikDiPc ? "Diketik di PC" : "Dari ponsel"}</span>
            {k.hitungUlang ? <span className="ml-2 text-slate-600">Hitung ulang</span> : null}
            {tanda(k)}
          </summary>
          <table aria-label={`Isi kiriman ${k.area.join(", ")}`} className="mt-2 w-full text-sm">
            <thead><tr className="border-b text-left"><th className="p-1">Barang</th><th>Area</th><th className="text-right">Jumlah</th><th className="pl-3">Catatan</th></tr></thead>
            <tbody>
              {k.baris.map((r) => {
                const b = barang.get(r.barangId);
                return (
                  <tr key={r.noBaris} className="border-b">
                    <td className="p-1">{b?.nama ?? r.barangId.slice(0, 8)}</td><td>{r.area}</td>
                    <td className="text-right">{qtyTampil(r.qtyDasar)} {b?.satuanDasar ?? ""}</td><td className="pl-3">{r.catatan ?? ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </details>
      ))}
    </section>
  );
}

/** The owner's detail screen links here with the count preselected. */
export const jalurHitungPc = (opnameId: string) => `/opname/hitung?opname=${opnameId}`;
