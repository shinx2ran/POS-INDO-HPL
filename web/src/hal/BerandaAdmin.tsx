// [rev 3.47] (decisions 328, 329) The admin's home: the back-office role has no till, so it lands here (App's fallback). It names the
// active store and links to the pages an admin may open there: the purchase screens while the store's admin_penuh is on; elsewhere
// an admin of the store does payroll only (a later phase). Later phases add work lists here.
import { Link, Navigate } from "react-router";
import { adalahAdmin, bolehPajak, bolehPembelian } from "../komponen/Kerangka.tsx";
import { Judul, PesanInfo } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";

const KARTU_BELI: { ke: string; judul: string; isi: string; pajak?: boolean }[] = [
  { ke: "/supplier", judul: "Supplier", isi: "Daftar supplier, tambah dan ubah data supplier." },
  { ke: "/pembelian/baru", judul: "Pembelian baru", isi: "Catat nota supplier. Disimpan setelah pemilik menyetujui." },
  { ke: "/pembelian/ongkir", judul: "Tagihan ongkir", isi: "Catat tagihan ekspedisi dan bagi ongkirnya ke barang." },
  { ke: "/utang", judul: "Utang supplier", isi: "Sisa tagihan tiap supplier dan pembayarannya dari rekening." },
  { ke: "/laporan/ppn", judul: "PPN masukan", isi: "Daftar faktur pajak masukan toko ini.", pajak: true },
];

export function BerandaAdmin() {
  const { tokoAktif } = useApp();
  if (!tokoAktif) return null;
  if (!adalahAdmin(tokoAktif)) return <Navigate to="/kasir" replace />;
  const beli = bolehPembelian(tokoAktif);
  const kartu = beli ? KARTU_BELI.filter((k) => !k.pajak || bolehPajak(tokoAktif)) : [];
  return (
    <div className="flex max-w-4xl flex-col gap-3">
      <Judul>Beranda admin</Judul>
      <p className="text-sm text-slate-600">Toko: <span className="font-semibold" data-testid="beranda-admin-toko">{tokoAktif.toko.nama}</span></p>
      {!beli ? <PesanInfo>Di toko ini admin hanya mengurus gaji (menyusul).</PesanInfo> : null}
      {kartu.length ? (
        <ul aria-label="Pekerjaan admin" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {kartu.map((k) => (
            <li key={k.ke}>
              <Link to={k.ke} className="flex h-full flex-col gap-1 rounded bg-white p-4 shadow-sm hover:bg-slate-50">
                <span className="font-semibold text-blue-900">{k.judul}</span>
                <span className="text-sm text-slate-600">{k.isi}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
