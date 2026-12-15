// [rev 3.47] (decisions 328, 329) The admin's home: the back-office role has no till, so it lands here (App's fallback). It names the
// active store and links to the pages an admin may open there: the purchase screens while the store's admin_penuh is on; elsewhere
// an admin of the store does payroll only (a later phase). Later phases add work lists here.
// [rev 3.48] (decisions 332-335, spec 8.4) Where the admin may read class pajak: two tiles with this month's counts of the faktur check,
// "Faktur belum dicek" and "Menunggu faktur", each linking to "Cek faktur pajak" with that status.
// [rev 3.48] (decision 336) The tiles count "4 bulan terakhir" (this month and the 3 before, WIB) and show the total; under it
// "Supplier: <n>" and "Ekspedisi: <n>", each a link (only when n > 0) to that tab with that status and the period "4 bulan terakhir".
// [rev 3.49] (spec 8.4) Where the admin may read class admin (admin_penuh): two tiles, "Saldo kas kantor" (SaldoKasKantor, a link to
// /kas-kantor) and "Biaya bulan ini" (this month's BiayaKantor rows, cancellations included, summed; a link to /biaya).
// [rev 3.50] (decision 357) Where the admin may read class pembelian (admin_penuh): two tiles, "PO menunggu persetujuan" (PoMenunggu) and
// "PO terbuka" (DaftarPo with status disetujui, every month), each a count linking to "Pesanan pembelian (PO)" with that status and every month.
// [rev 3.51] (decision 372) For every admin (payroll needs no admin_penuh): "Slip gaji bulan ini", two counts of this month's period (WIB) from
// SlipGajiPeriode, "Dibuat" (the slips not cancelled) and "Belum dibayar", each a link to "Gaji karyawan".
import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router";
import { bacaBiayaKantor, totalBiaya } from "../data/biaya.ts";
import { periodeDari } from "../data/gaji.ts";
import { bacaDaftarPo } from "../data/po.ts";
import { bacaCekFaktur, PERIODE_EMPAT_BULAN, rentangBulan, rentangEmpatBulan, TAB_CEK } from "../data/cek-faktur.ts";
import type { JenisCekFaktur, StatusCekFaktur } from "../data/jenis-laporan.ts";
import { rupiah, tanggalWib } from "../data/waktu.ts";
import { useBaca } from "../komponen/kirim.ts";
import { adalahAdmin, bolehKantor, bolehPajak, bolehPembelian } from "../komponen/Kerangka.tsx";
import { Judul, PesanInfo } from "../komponen/umum.tsx";
import { useApp } from "../konteks.tsx";
import { AWAL_SEMUA_PO, PERIODE_SEMUA_PO } from "./Po.tsx";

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
      {!beli ? <PesanInfo>Di toko ini admin hanya mengurus gaji karyawan.</PesanInfo> : null}
      <UbinGaji key={`gaji-${tokoAktif.toko.id}`} toko={tokoAktif.toko.id} />
      {beli ? <UbinPo key={`po-${tokoAktif.toko.id}`} toko={tokoAktif.toko.id} /> : null}
      {bolehKantor(tokoAktif) ? <UbinKantor key={`kantor-${tokoAktif.toko.id}`} toko={tokoAktif.toko.id} /> : null}
      {beli && bolehPajak(tokoAktif) ? <UbinFaktur key={tokoAktif.toko.id} toko={tokoAktif.toko.id} /> : null}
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

const UBIN: { status: StatusCekFaktur; judul: string }[] = [
  { status: "belum_dicek", judul: "Faktur belum dicek" },
  { status: "menunggu_faktur", judul: "Menunggu faktur" },
];

/** The counts of one tile: the total and each tab's, as text ("+" when the read was cut short). */
type Hitungan = { total: string; per: Record<JenisCekFaktur, { n: number; teks: string }> };

/** The screen on a tab with a status and the period "4 bulan terakhir". */
const tautanCek = (jenis: JenisCekFaktur, status: StatusCekFaktur) => {
  const p = new URLSearchParams();
  if (jenis === "ongkir") p.set("jenis", "ongkir");
  p.set("status", status);
  p.set("periode", PERIODE_EMPAT_BULAN);
  return `/pajak/cek-faktur?${p.toString()}`;
};

/** The counts of the two statuses of VCekFaktur over "4 bulan terakhir" (posting date, WIB): the total of both tabs, then each tab's
 *  ("Supplier", "Ekspedisi") as a link to it; "–" when the read failed. */
function UbinFaktur({ toko }: { toko: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const [jumlah, setJumlah] = useState<Partial<Record<StatusCekFaktur, Hitungan | null>>>({});
  useEffect(() => {
    let hidup = true;
    const r = rentangEmpatBulan(tanggalWib(new Date()).slice(0, 7))!;
    for (const u of UBIN) {
      void baca(() => bacaCekFaktur(adapter, toko, { dari: r.dari, sampai: r.sampai, status: u.status })).then((h) => {
        if (!hidup) return;
        if (!h.ok) { setJumlah((x) => ({ ...x, [u.status]: null })); return; }
        const plus = h.nilai.terpotong ? "+" : "";
        const hitung = (j: JenisCekFaktur) => {
          const n = h.nilai.baris.filter((b) => b.jenis === j).length;
          return { n, teks: `${n}${plus}` };
        };
        setJumlah((x) => ({ ...x, [u.status]: { total: `${h.nilai.baris.length}${plus}`, per: { pembelian: hitung("pembelian"), ongkir: hitung("ongkir") } } }));
      });
    }
    return () => { hidup = false; };
  }, [adapter, baca, toko]);
  return (
    <ul aria-label="Faktur pajak 4 bulan terakhir" className="grid grid-cols-2 gap-3 sm:max-w-md">
      {UBIN.map((u) => {
        const j = jumlah[u.status];
        return (
          <li key={u.status} aria-label={u.judul} className="flex h-full flex-col gap-1 rounded bg-white p-4 shadow-sm">
            <span className="text-sm text-slate-600">{u.judul}</span>
            <span className="text-2xl font-bold text-blue-900" data-testid={`ubin-${u.status}`}>{j === undefined ? "…" : j === null ? "–" : j.total}</span>
            {j ? (
              <span className="flex flex-col text-sm">
                {TAB_CEK.map((t) => {
                  const x = j.per[t.jenis];
                  const teks = `${t.label}: ${x.teks}`;
                  return x.n > 0
                    ? <Link key={t.jenis} to={tautanCek(t.jenis, u.status)} className="text-blue-700 underline">{teks}</Link>
                    : <span key={t.jenis} className="text-slate-500">{teks}</span>;
                })}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** The office cash balance and this month's expenses (WIB, cancellations as a minus); "–" when a read failed, "+" when the list was cut short. */
function UbinKantor({ toko }: { toko: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const [saldo, setSaldo] = useState<string | null | undefined>(undefined);
  const [biaya, setBiaya] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let hidup = true;
    void baca(() => adapter.saldoKasKantor(toko)).then((h) => { if (hidup) setSaldo(h.ok ? rupiah(h.nilai.saldo) : null); });
    const r = rentangBulan(tanggalWib(new Date()).slice(0, 7))!;
    void baca(() => bacaBiayaKantor(adapter, toko, r.dari, r.sampai)).then((h) => {
      if (hidup) setBiaya(h.ok ? `${rupiah(totalBiaya(h.nilai.baris))}${h.nilai.terpotong ? "+" : ""}` : null);
    });
    return () => { hidup = false; };
  }, [adapter, baca, toko]);
  const ubin = [
    { ke: "/kas-kantor", judul: "Saldo kas kantor", nilai: saldo, id: "ubin-saldo-kas-kantor" },
    { ke: "/biaya", judul: "Biaya bulan ini", nilai: biaya, id: "ubin-biaya-bulan-ini" },
  ];
  return (
    <ul aria-label="Kas kantor dan biaya" className="grid grid-cols-2 gap-3 sm:max-w-md">
      {ubin.map((u) => (
        <li key={u.ke} aria-label={u.judul}>
          <Link to={u.ke} className="flex h-full flex-col gap-1 rounded bg-white p-4 shadow-sm hover:bg-slate-50">
            <span className="text-sm text-slate-600">{u.judul}</span>
            <span className="text-2xl font-bold text-blue-900" data-testid={u.id}>{u.nilai === undefined ? "…" : u.nilai === null ? "–" : u.nilai}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** The most POs a tile counts; more shows "+" (PoMenunggu reads at most 100). */
const BATAS_UBIN_PO = 100;
/** The awaiting and the open POs of the store (every month); "–" when a read failed, "+" when there are more than counted. */
function UbinPo({ toko }: { toko: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const [menunggu, setMenunggu] = useState<string | null | undefined>(undefined);
  const [terbuka, setTerbuka] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let hidup = true;
    void baca(() => adapter.poMenunggu(toko)).then((h) => {
      if (hidup) setMenunggu(h.ok ? `${h.nilai.length}${h.nilai.length >= BATAS_UBIN_PO ? "+" : ""}` : null);
    });
    void baca(() => bacaDaftarPo(adapter, toko, { status: "disetujui", dari: AWAL_SEMUA_PO, sampai: tanggalWib(new Date()) }, BATAS_UBIN_PO, 0)).then((h) => {
      if (hidup) setTerbuka(h.ok ? `${h.nilai.baris.length}${h.nilai.lagi ? "+" : ""}` : null);
    });
    return () => { hidup = false; };
  }, [adapter, baca, toko]);
  const ubin = [
    { ke: `/po?status=menunggu&periode=${PERIODE_SEMUA_PO}`, judul: "PO menunggu persetujuan", nilai: menunggu, id: "ubin-po-menunggu" },
    { ke: `/po?status=disetujui&periode=${PERIODE_SEMUA_PO}`, judul: "PO terbuka", nilai: terbuka, id: "ubin-po-terbuka" },
  ];
  return (
    <ul aria-label="Pesanan pembelian" className="grid grid-cols-2 gap-3 sm:max-w-md">
      {ubin.map((u) => (
        <li key={u.id} aria-label={u.judul}>
          <Link to={u.ke} className="flex h-full flex-col gap-1 rounded bg-white p-4 shadow-sm hover:bg-slate-50">
            <span className="text-sm text-slate-600">{u.judul}</span>
            <span className="text-2xl font-bold text-blue-900" data-testid={u.id}>{u.nilai === undefined ? "…" : u.nilai === null ? "–" : u.nilai}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** [rev 3.51] This month's slips of the store (SlipGajiPeriode, at most 500): made (not cancelled) and not paid yet; "–" when the read failed. */
function UbinGaji({ toko }: { toko: string }) {
  const { adapter } = useApp();
  const baca = useBaca();
  const [hitung, setHitung] = useState<{ dibuat: number; belum: number } | null | undefined>(undefined);
  useEffect(() => {
    let hidup = true;
    void baca(() => adapter.slipGajiPeriode(toko, periodeDari(tanggalWib(new Date())))).then((h) => {
      if (!hidup) return;
      setHitung(h.ok ? { dibuat: h.nilai.filter((s) => s.status !== "dibatalkan").length, belum: h.nilai.filter((s) => s.status === "belum_dibayar").length } : null);
    });
    return () => { hidup = false; };
  }, [adapter, baca, toko]);
  const teks = (n: number | undefined) => (hitung === undefined ? "…" : hitung === null || n === undefined ? "–" : String(n));
  const ubin = [
    { judul: "Dibuat", nilai: teks(hitung?.dibuat), id: "ubin-slip-dibuat" },
    { judul: "Belum dibayar", nilai: teks(hitung?.belum), id: "ubin-slip-belum-dibayar" },
  ];
  return (
    <section aria-label="Slip gaji bulan ini" className="flex flex-col gap-1">
      <h2 className="text-sm font-semibold text-slate-700">Slip gaji bulan ini</h2>
      <ul className="grid grid-cols-2 gap-3 sm:max-w-md">
        {ubin.map((u) => (
          <li key={u.id} aria-label={u.judul}>
            <Link to="/gaji" className="flex h-full flex-col gap-1 rounded bg-white p-4 shadow-sm hover:bg-slate-50">
              <span className="text-sm text-slate-600">{u.judul}</span>
              <span className="text-2xl font-bold text-blue-900" data-testid={u.id}>{u.nilai}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
