// Approvals at the counter (4.5 minta_persetujuan, putuskan_persetujuan through the PIN function).
// Step 1: the cashier gives a reason and sends minta_persetujuan (the database computes nilai_banding).
// Step 2: an approver (kasir_senior or pemilik of this store) picks their name and types their PIN at
// the till, or decides from their own phone (Persetujuan screen) and the cashier then continues.
import type { Jawaban } from "@pos/kontrak";
import { useEffect, useState } from "react";
import { kunciBaru } from "../data/kirim.ts";
import type { Penyetuju } from "../data/jenis.ts";
import { labelTempat } from "../data/label-laporan.ts";
import { JENIS_IDENTITAS } from "../data/pelanggan-form.ts";
import { rupiah } from "../data/waktu.ts";
import { useApp } from "../konteks.tsx";
import { useKirim } from "./kirim.ts";
import { PesanInfo, PesanTolak, Tombol } from "./umum.tsx";

export const JUDUL_JENIS: Record<string, string> = {
  koreksi: "Koreksi nota", batalkan: "Batalkan nota", harga_manual: "Harga manual", diskon: "Diskon nota", ongkir: "Ongkos kirim",
  tingkat_murah: "Tingkat harga lebih murah", tempo_lewat: "Tempo di atas limit / jatuh tempo", kas_keluar: "Kas keluar", nota_kertas: "Nota kertas",
  // [rev 3.8] the purchase kinds (4.6, 4.8): only the owner decides them
  // [rev 3.47] (decision 330) asked by a kasir senior or an admin
  pembelian: "Pembelian (oleh kasir senior atau admin)", pembagian_ongkir: "Tagihan ongkir (oleh kasir senior atau admin)",
  bayar_supplier: "Bayar supplier (oleh kasir senior atau admin)",
  koreksi_pembelian: "Koreksi pembelian", batalkan_pembelian: "Batalkan pembelian", batalkan_pembagian_ongkir: "Batalkan tagihan ongkir",
  batalkan_pembayaran_supplier: "Batalkan pembayaran supplier",
  // [rev 3.12] the stock adjustment (4.5, decision 229): only the owner decides it
  penyesuaian_stok: "Penyesuaian stok",
  // [rev 3.49] (decision 344) an admin's office expense above the free limit: only the owner decides it
  biaya: "Biaya (oleh admin)",
  // [rev 3.49] (decision 348) a cashier's transfer from the drawer to the office cash above the free limit: only the owner decides it
  pindah_uang: "Pindah ke kas kantor",
  // [rev 3.51] (decision 379) an admin's payment of pay slips (bayar_gaji): only the owner decides it
  gaji: "Bayar gaji (oleh admin)",
  // [rev 3.54] (decision 400) a commission payment by someone who is not the owner: only the owner decides it
  komisi: "Bayar komisi",
};

/** [rev 3.54] (decision 400) What a 'komisi' request asks the owner to approve, from its rincian: PPh 21 is bruto minus neto_tampil,
 *  "Diterima" is neto_tampil. The name and identity are those the database stored in the request (what the approval is bound to);
 *  `namaCadangan` is the caller's name for a rincian without them (the till's own payload, an older request). The nota's number is the
 *  caller's too. */
export function teksRincianKomisi(rincian: Record<string, unknown>, namaCadangan: string, nomorNota: string | null): string {
  const { penerima_nama: nama, jenis_identitas: jenis, nomor_identitas: nomor, bruto, neto_tampil: neto, tempat, catatan } = rincian;
  return [
    `Penerima ${typeof nama === "string" && nama !== "" ? nama : namaCadangan}`,
    typeof nomor === "string" && nomor !== "" ? `${JENIS_IDENTITAS.find((j) => j.kunci === jenis)?.nama ?? "Nomor identitas"} ${nomor}` : null,
    typeof bruto === "number" ? `Komisi ${rupiah(bruto)}` : null,
    typeof bruto === "number" && typeof neto === "number" ? `PPh 21 ${rupiah(bruto - neto)}` : null,
    typeof neto === "number" ? `Diterima ${rupiah(neto)}` : null,
    typeof tempat === "string" ? `Bayar dari ${labelTempat(tempat)}` : null,
    nomorNota ? `Nota ${nomorNota}` : null,
    typeof catatan === "string" && catatan !== "" ? `Catatan ${catatan}` : null,
  ].filter((x) => x !== null).join(" · ");
}

/**
 * [rev 3.8] The kinds only pemilik decides: a senior's decision is refused at putuskan_persetujuan (PERAN_TIDAK_BOLEH for
 * the purchase kinds, PERSETUJUAN_SENDIRI_DILARANG for penyesuaian_stok), so no senior is offered as the approver.
 */
export const JENIS_HANYA_PEMILIK: ReadonlySet<string> = new Set(["pembelian", "pembagian_ongkir", "bayar_supplier", "koreksi_pembelian",
  "batalkan_pembelian", "batalkan_pembagian_ongkir", "batalkan_pembayaran_supplier", "penyesuaian_stok", "biaya", "pindah_uang", "gaji", "komisi"]);

export const PESAN_PIN_TERKUNCI = "Terlalu banyak salah PIN. Coba lagi dalam 15 menit.";

/** Decide one request with an approver's PIN at the till. */
export function FormPin({ toko, permintaanId, jenisAksi, onSelesai }: {
  toko: string; permintaanId: string; jenisAksi: string; onSelesai: (keputusan: "disetujui" | "ditolak") => void;
}) {
  const hanyaPemilik = JENIS_HANYA_PEMILIK.has(jenisAksi);
  const { adapter } = useApp();
  const [penyetuju, setPenyetuju] = useState<Penyetuju[]>([]);
  const [uid, setUid] = useState("");
  const [pin, setPin] = useState("");
  const [catatan, setCatatan] = useState("");
  const [pesan, setPesan] = useState<string | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [sibuk, setSibuk] = useState(false);

  useEffect(() => {
    adapter.penyetuju(toko).then((semua) => {
      // [rev 3.8] a purchase kind is decided by the owner only: no senior is offered
      const p = hanyaPemilik ? semua.filter((x) => x.peran === "pemilik") : semua;
      setPenyetuju(p);
      if (p.length === 1) setUid(p[0]!.uid);
    }).catch(() => setPesan("Daftar penyetuju tidak bisa dibaca"));
  }, [adapter, toko, hanyaPemilik]);

  const putuskan = async (keputusan: "disetujui" | "ditolak") => {
    setPesan(null);
    setTolak(null);
    if (!uid) return setPesan("Pilih nama penyetuju");
    if (!/^[0-9]{6}$/.test(pin)) return setPesan("PIN 6 angka");
    if (jenisAksi === "tempo_lewat" && keputusan === "disetujui" && !catatan.trim()) return setPesan("Alasan penyetuju wajib untuk tempo");
    setSibuk(true);
    try {
      const j = await adapter.putuskanPersetujuan({
        toko, kunci: kunciBaru(), permintaan_id: permintaanId, keputusan, cara: "pin_di_kasir", catatan: catatan.trim() || null, penyetuju_uid: uid, pin,
      });
      if (!j.ok) setTolak(j);
      else if (j.data?.terkunci) setPesan(PESAN_PIN_TERKUNCI);
      else if (j.data?.cocok === false) setPesan("PIN salah");
      else onSelesai(keputusan);
    } catch {
      setPesan("Tidak ada koneksi");
    } finally {
      setSibuk(false);
      setPin("");
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col text-sm">Penyetuju
        <select aria-label="Penyetuju" className="rounded border border-slate-300 px-2 py-1" value={uid} onChange={(e) => setUid(e.target.value)}>
          <option value="">– pilih –</option>
          {penyetuju.map((p) => <option key={p.uid} value={p.uid}>{p.nama} ({p.peran === "pemilik" ? "Pemilik" : "Kasir senior"})</option>)}
        </select>
      </label>
      <label className="flex flex-col text-sm">PIN penyetuju
        <input aria-label="PIN penyetuju" type="password" inputMode="numeric" autoComplete="off" maxLength={6} className="rounded border border-slate-300 px-2 py-1 tracking-widest"
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label className="flex flex-col text-sm">Catatan penyetuju{jenisAksi === "tempo_lewat" ? " (wajib)" : ""}
        <input aria-label="Catatan penyetuju" className="rounded border border-slate-300 px-2 py-1" maxLength={200} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
      </label>
      {pesan ? <PesanInfo warna="kuning">{pesan}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      <div className="flex gap-2">
        <Tombol disabled={sibuk} onClick={() => putuskan("disetujui")}>Setujui</Tombol>
        <Tombol varian="bahaya" disabled={sibuk} onClick={() => putuskan("ditolak")}>Tolak</Tombol>
      </div>
    </div>
  );
}

/** The whole counter flow: reason -> request -> PIN (or phone) -> approved id back to the caller. */
export function DialogPersetujuan({ toko, jenisAksi, notaId = null, rujukanId = null, rincian, keterangan, alasanAwal = "", onDisetujui, onTutup }: {
  toko: string; jenisAksi: string; notaId?: string | null; rincian: Record<string, unknown>; keterangan?: string;
  /** [rev 3.8] the purchase, freight bill or payment a reversal kind is for */
  rujukanId?: string | null;
  /** the reason already typed on the screen (Koreksi, Batalkan), offered again here */
  alasanAwal?: string;
  onDisetujui: (persetujuanId: string) => void; onTutup: () => void;
}) {
  const kirim = useKirim();
  const [alasan, setAlasan] = useState(alasanAwal);
  // 6.3 rule 1: one key per request, kept only until its ok answer; a new request after a rejection gets a new key
  const [kunci, setKunci] = useState(kunciBaru);
  const [permintaan, setPermintaan] = useState<{ id: string; nilai: number | null } | null>(null);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const minta = async () => {
    setTolak(null);
    if (!alasan.trim()) return setInfo("Alasan wajib diisi");
    setSibuk(true);
    const h = await kirim<{ permintaan_persetujuan: { id: string; nilai_banding: number | null } }>("minta_persetujuan", toko, kunci, {
      versi: 1, jenis_aksi: jenisAksi, nota_id: notaId, alasan: alasan.trim(), rincian, ...(rujukanId ? { rujukan_id: rujukanId } : {}),
    });
    setSibuk(false);
    if (h.jenis === "jawaban" && h.jawaban.ok && h.jawaban.data) {
      setPermintaan({ id: h.jawaban.data.permintaan_persetujuan.id, nilai: h.jawaban.data.permintaan_persetujuan.nilai_banding });
      setKunci(kunciBaru());
      setInfo(null);
    } else if (h.jenis === "jawaban") setTolak(h.jawaban);
    else setInfo(h.jenis === "masuk_ulang" ? "Masuk ulang" : "Tidak ada koneksi");
  };

  return (
    <div role="dialog" aria-label="Persetujuan" className="dialog-latar fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4"
      onKeyDown={(e) => { if (e.key === "Escape") onTutup(); }}>
      <div className="dialog-panel w-full max-w-md rounded bg-white p-4 shadow-xl">
        <h2 className="mb-1 text-lg font-bold">Perlu persetujuan: {JUDUL_JENIS[jenisAksi] ?? jenisAksi}</h2>
        {keterangan ? <p className="mb-2 text-sm text-slate-600">{keterangan}</p> : null}
        {!permintaan ? (
          <div className="flex flex-col gap-2">
            <label className="flex flex-col text-sm">Alasan
              <input aria-label="Alasan" autoFocus maxLength={200} className="rounded border border-slate-300 px-2 py-1" value={alasan} onChange={(e) => setAlasan(e.target.value)} />
            </label>
            {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}
            <PesanTolak jawaban={tolak} />
            <div className="flex gap-2">
              <Tombol disabled={sibuk} onClick={minta}>Minta persetujuan</Tombol>
              <Tombol varian="kedua" onClick={onTutup}>Batal</Tombol>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <PesanInfo>Permintaan terkirim{permintaan.nilai !== null ? ` (nilai ${rupiah(permintaan.nilai)})` : ""}. {JENIS_HANYA_PEMILIK.has(jenisAksi) ? "Pemilik" : "Penyetuju"} ketik PIN di sini, atau setujui dari ponsel. Berlaku 30 menit.</PesanInfo>
            <FormPin toko={toko} permintaanId={permintaan.id} jenisAksi={jenisAksi}
              onSelesai={(k) => (k === "disetujui" ? onDisetujui(permintaan.id) : (setInfo("Permintaan ditolak"), setPermintaan(null)))} />
            <div className="flex gap-2 border-t pt-2">
              <Tombol varian="kedua" onClick={() => onDisetujui(permintaan.id)}>Sudah disetujui dari ponsel</Tombol>
              <Tombol varian="kedua" onClick={onTutup}>Tutup</Tombol>
            </div>
            {info ? <PesanInfo warna="kuning">{info}</PesanInfo> : null}
          </div>
        )}
      </div>
    </div>
  );
}
