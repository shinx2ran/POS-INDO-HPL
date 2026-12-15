// [rev 3.24] (decision 295) "Anggota toko": the owner sees who works in the store, changes a member's role and
// switches a membership off or on (ubah_keanggotaan, 4.5). The database decides (owner only; PEMILIK_TERAKHIR when
// the store would be left without an active owner). The screen never changes the signed-in owner's own row: taking
// one's own access away by a slip is not undone from the app. A new person (the sign-in account and the user row)
// is still made with the owner's tool; this screen only works on people the store already has.
// Each change is one setting sent whole (the role, or on/off), so sending it again after a lost answer is harmless;
// the list is read again after every send, whatever its outcome.
import { useCallback, useEffect, useState } from "react";
import type { Jawaban } from "@pos/kontrak";
import type { AnggotaToko } from "../data/jenis.ts";
import { kunciBaru } from "../data/kirim.ts";
import { Konfirmasi } from "../komponen/Konfirmasi.tsx";
import { useBaca, useKirim } from "../komponen/kirim.ts";
import { Judul, PesanInfo, PesanTolak, Tombol } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

type Peran = AnggotaToko["peran"];
export const NAMA_PERAN: Record<Peran, string> = { pemilik: "Pemilik", kasir_senior: "Kasir senior", kasir: "Kasir", konsultan: "Konsultan", admin: "Admin" };
const URUT_PERAN: Peran[] = ["pemilik", "kasir_senior", "kasir", "admin", "konsultan"];
/** What the role may do, said in the confirmation so a role is not given by guesswork. */
export const ARTI_PERAN: Record<Peran, string> = {
  pemilik: "Pemilik boleh semuanya: melihat harga modal dan laporan, menyetujui, mengubah pengaturan, harga, dan anggota toko.",
  kasir_senior: "Kasir senior menjual seperti kasir, boleh menyetujui permintaan kasir dengan PIN sampai batas yang Anda atur, dan boleh menyesuaikan stok. Bila \"Pembelian oleh kasir senior\" menyala di Pengaturan toko, ia juga boleh mencatat pembelian dan membayar supplier.",
  kasir: "Kasir menjual, menerima pembayaran dan mengelola laci kas. Diskon besar, koreksi dan pembatalan perlu persetujuan.",
  konsultan: "Konsultan hanya melihat: data pajak, rincian nota dan laporan yang diizinkan. Tidak bisa menjual atau mengubah apa pun.",
  // [rev 3.47] (decisions 328, 329)
  admin: "Mengurus pembelian, faktur pajak, biaya dan gaji. Tidak bisa membuka kasir.",
};

type Ubah = { a: AnggotaToko; peran: Peran } | { a: AnggotaToko; aktif: boolean };

export function Anggota() {
  const { tokoAktif } = useApp();
  const toko = tokoAktif?.toko ?? null;
  if (!toko) return null;
  if (tokoAktif?.peran !== "pemilik") return <PesanInfo warna="kuning">Hanya pemilik yang boleh mengatur anggota toko.</PesanInfo>;
  return <DaftarAnggota key={toko.id} tokoId={toko.id} namaToko={toko.nama} />;   // a fresh list per store: the two stores never mix
}

function DaftarAnggota({ tokoId, namaToko }: { tokoId: string; namaToko: string }) {
  const { adapter, saya } = useApp();
  const baca = useBaca();
  const kirim = useKirim();
  const [daftar, setDaftar] = useState<AnggotaToko[] | null>(null);
  const [galatMuat, setGalatMuat] = useState<string | null>(null);
  const [ubah, setUbah] = useState<Ubah | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const [tolak, setTolak] = useState<Jawaban | null>(null);
  const [info, setInfo] = useState<{ teks: string; warna: "hijau" | "kuning" } | null>(null);

  const muat = useCallback(async () => {
    const h = await baca(() => adapter.anggotaToko(tokoId));
    if (h.ok) { setDaftar(h.nilai); setGalatMuat(null); } else setGalatMuat(h.pesan);
    return h.ok;
  }, [adapter, baca, tokoId]);
  useEffect(() => { void muat(); }, [muat]);

  const jalankan = async () => {
    if (!ubah || sibuk) return;
    const u = ubah;
    setUbah(null);
    setTolak(null);
    setInfo(null);
    setSibuk(true);
    try {
      const h = await kirim("ubah_keanggotaan", tokoId, kunciBaru(), { versi: 1, pengguna_uid: u.a.uid, ...("peran" in u ? { peran: u.peran } : { aktif: u.aktif }) });
      if (h.jenis === "jawaban" && h.jawaban.ok) {
        setInfo({ teks: "peran" in u ? `${u.a.nama} sekarang ${NAMA_PERAN[u.peran]}.` : u.aktif ? `${u.a.nama} aktif lagi di toko ini.` : `${u.a.nama} dinonaktifkan di toko ini.`, warna: "hijau" });
      } else if (h.jenis === "jawaban") setTolak(h.jawaban);
      else if (h.jenis === "masuk_ulang") {
        // the sign-in is refused: a reload would fail the same way and be shown as a lost connection, which it is not
        setInfo({ teks: "Sesi masuk tidak berlaku lagi. Keluar lalu masuk lagi. Perubahan tidak tersimpan.", warna: "kuning" });
        return;
      }
      const termuat = await muat();
      if (h.jenis === "periksa") {
        setInfo({
          teks: termuat
            ? "Tidak ada koneksi saat mengirim. Perubahan belum tentu tersimpan: lihat daftar di bawah, ulangi bila belum berubah."
            : "Tidak ada koneksi. Perubahan belum tentu tersimpan, dan daftar di bawah belum diperbarui: tekan Coba lagi, lalu ulangi bila belum berubah.",
          warna: "kuning",
        });
      }
    } finally {
      setSibuk(false);
    }
  };

  const pemilikAktif = (daftar ?? []).filter((a) => a.peran === "pemilik" && a.aktif && a.penggunaAktif).length;

  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <Judul>Anggota toko</Judul>
      <p className="text-sm text-slate-600">Toko: <strong>{namaToko}</strong>. Peran dan status di sini hanya berlaku untuk toko ini.</p>
      {info ? <PesanInfo warna={info.warna}>{info.teks}</PesanInfo> : null}
      <PesanTolak jawaban={tolak} />
      {galatMuat ? <PesanInfo warna="kuning"><span>{galatMuat}.</span>{" "}<Tombol varian="kedua" onClick={() => void muat()}>Coba lagi</Tombol></PesanInfo> : null}
      {daftar === null && !galatMuat ? <p className="text-sm text-slate-500">Memuat…</p> : null}
      {daftar ? (
        <div className="overflow-x-auto rounded bg-white p-4">
          <table className="w-full text-sm" aria-label="Daftar anggota">
            <thead>
              <tr className="text-left"><th className="p-2">Nama</th><th className="p-2">Peran</th><th className="p-2">Status</th><th className="p-2"></th></tr>
            </thead>
            <tbody>
              {daftar.map((a) => {
                const sendiri = a.uid === saya?.uid;
                const kunci = sibuk || sendiri || !a.penggunaAktif;
                return (
                  <tr key={a.uid} className="border-t border-slate-200" data-testid={`anggota-${a.uid}`}>
                    <td className="p-2">{a.nama}{sendiri ? <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs">Anda</span> : null}</td>
                    <td className="p-2">
                      {sendiri || !a.aktif || !a.penggunaAktif ? NAMA_PERAN[a.peran] : (
                        <select aria-label={`Peran ${a.nama}`} className="rounded border border-slate-300 px-2 py-1" value={a.peran} disabled={kunci}
                          onChange={(e) => { if (e.target.value !== a.peran) setUbah({ a, peran: e.target.value as Peran }); }}>
                          {URUT_PERAN.map((p) => <option key={p} value={p}>{NAMA_PERAN[p]}</option>)}
                        </select>
                      )}
                    </td>
                    <td className="p-2">{!a.penggunaAktif ? "Akun dimatikan" : a.aktif ? "Aktif" : "Nonaktif"}</td>
                    <td className="p-2 text-right">
                      {sendiri || !a.penggunaAktif ? null : a.aktif
                        ? <Tombol varian="bahaya" disabled={kunci} onClick={() => setUbah({ a, aktif: false })} aria-label={`Nonaktifkan ${a.nama}`}>Nonaktifkan</Tombol>
                        : <Tombol varian="kedua" disabled={kunci} onClick={() => setUbah({ a, aktif: true })} aria-label={`Aktifkan ${a.nama}`}>Aktifkan</Tombol>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-3 text-xs text-slate-500">
            Baris Anda sendiri tidak bisa diubah di sini. Pemilik aktif toko ini: {pemilikAktif}. Menambah orang baru (akun masuk) belum bisa dari layar ini.
          </p>
        </div>
      ) : null}

      {ubah ? (
        "peran" in ubah ? (
          <Konfirmasi judul={`Ubah peran ${ubah.a.nama}?`} ya="Ya, ubah peran" onYa={() => void jalankan()} onBatal={() => setUbah(null)} bahaya={ubah.peran === "pemilik"}>
            <p>{NAMA_PERAN[ubah.a.peran]} → <strong>{NAMA_PERAN[ubah.peran]}</strong> di {namaToko}.</p>
            <p>{ARTI_PERAN[ubah.peran]}</p>
            <p>Berlaku langsung.</p>
          </Konfirmasi>
        ) : ubah.aktif ? (
          <Konfirmasi judul={`Aktifkan ${ubah.a.nama}?`} ya="Ya, aktifkan" onYa={() => void jalankan()} onBatal={() => setUbah(null)}>
            <p>{ubah.a.nama} bisa membuka {namaToko} lagi sebagai <strong>{NAMA_PERAN[ubah.a.peran]}</strong>.</p>
            <p>{ARTI_PERAN[ubah.a.peran]}</p>
          </Konfirmasi>
        ) : (
          <Konfirmasi judul={`Nonaktifkan ${ubah.a.nama}?`} ya="Ya, nonaktifkan" onYa={() => void jalankan()} onBatal={() => setUbah(null)} bahaya>
            <p>{ubah.a.nama} langsung tidak bisa menjual, menyetujui atau membuka data {namaToko}. Nota dan catatan yang sudah ia buat tetap ada.</p>
            <p>Di toko lain ia tidak berubah. Bisa diaktifkan lagi kapan saja.</p>
          </Konfirmasi>
        )
      ) : null}
    </div>
  );
}
