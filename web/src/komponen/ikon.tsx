// Line icons of the sidebar: small original inline SVGs (20px, stroke 1.5, currentColor, rounded caps), decorative only
// (aria-hidden: the label next to each one is its name). No icon library, no files.
import type { ReactNode } from "react";

function Svg({ children, ukuran = 20 }: { children: ReactNode; ukuran?: number }) {
  return (
    <svg width={ukuran} height={ukuran} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
  );
}

export type Ikon = () => ReactNode;

/** Kasir: a cash register. */
export const IkonKasir: Ikon = () => (
  <Svg><rect x="6" y="3.5" width="12" height="5" rx="1" /><path d="M12 8.5v3.5M4.5 12h15l-1.2 8H5.7z" /><path d="M9 15.5h.01M12 15.5h.01M15 15.5h.01" /></Svg>
);
/** Persetujuan: a shield with a check. */
export const IkonPersetujuan: Ikon = () => (
  <Svg><path d="M12 3l7 3v5.5c0 4.2-2.8 7.8-7 9.5-4.2-1.7-7-5.3-7-9.5V6z" /><path d="M8.8 12l2.3 2.3 4.2-4.6" /></Svg>
);
/** PENJUALAN: a receipt. */
export const IkonPenjualan: Ikon = () => (
  <Svg><path d="M6 3.5h12V21l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z" /><path d="M9 8h6M9 12h6" /></Svg>
);
/** Riwayat: a clock with a return arrow. */
export const IkonRiwayat: Ikon = () => (
  <Svg><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4.5v4h4M12 7.5V12l3 2" /></Svg>
);
/** Arsip nota: a document in a box. */
export const IkonArsipNota: Ikon = () => (
  <Svg><path d="M4 4.5h16v4H4zM5.5 8.5V19a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V8.5" /><path d="M9.5 12.5h5" /></Svg>
);
/** Arsip surat jalan: a document with a truck. */
export const IkonArsipSuratJalan: Ikon = () => (
  <Svg><path d="M13 3.5H6.5A1.5 1.5 0 0 0 5 5v6M13 3.5L17 7.5V9" /><path d="M13 3.5v4h4" /><path d="M3 12.5h9v6.5H3zM12 14.5h3l2.5 2.5V19H12" /><circle cx="6" cy="19.5" r="1.3" /><circle cx="15" cy="19.5" r="1.3" /></Svg>
);
/** Ditahan: a pause in a circle. */
export const IkonDitahan: Ikon = () => (
  <Svg><circle cx="12" cy="12" r="8.5" /><path d="M10 9v6M14 9v6" /></Svg>
);
/** Daftar cetak: a printer. */
export const IkonCetak: Ikon = () => (
  <Svg><path d="M7 8V3.5h10V8" /><rect x="3.5" y="8" width="17" height="8.5" rx="2" /><path d="M7 14h10v6.5H7z" /></Svg>
);
/** Pelanggan: a person. */
export const IkonPelanggan: Ikon = () => (
  <Svg><circle cx="12" cy="8" r="3.5" /><path d="M5 20.5c0-3.6 3-6 7-6s7 2.4 7 6" /></Svg>
);
/** KEUANGAN: a wallet. */
export const IkonKeuangan: Ikon = () => (
  <Svg><rect x="3.5" y="7.5" width="17" height="12" rx="2.5" /><path d="M6 7.5l10-3.5 1.2 3.5M16.5 13.5h4" /><path d="M15 13.5h.01" /></Svg>
);
/** Kas harian: a cash drawer with a note. */
export const IkonKas: Ikon = () => (
  <Svg><path d="M6.5 12V5.5h11V12" /><rect x="3.5" y="12" width="17" height="7.5" rx="1.5" /><circle cx="12" cy="8.8" r="1.4" /><path d="M10 15.8h4" /></Svg>
);
/** Bayar tempo: a calendar with a coin (money to receive). */
export const IkonTempo: Ikon = () => (
  <Svg><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /><circle cx="12" cy="15" r="2.4" /></Svg>
);
/** Utang supplier: a document with an arrow going out (money to pay). */
export const IkonUtang: Ikon = () => (
  <Svg><path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5V8z" /><path d="M14 3.5V8h4.5" /><path d="M9.5 15l4-4M10.5 11h3v3" /></Svg>
);
/** PEMBELIAN: a delivery truck. */
export const IkonTruk: Ikon = () => (
  <Svg><path d="M2.5 6.5h11v10h-11zM13.5 10h4l3 3v3.5h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></Svg>
);
/** Pembelian: a shopping cart. */
export const IkonKeranjang: Ikon = () => (
  <Svg><path d="M3 4h2.5l2 11h10l2-8H6.5" /><circle cx="9.5" cy="19" r="1.2" /><circle cx="16.5" cy="19" r="1.2" /></Svg>
);
/** Supplier: a building. */
export const IkonGedung: Ikon = () => (
  <Svg><path d="M5 20.5V4.5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v16M15 9.5h3a1 1 0 0 1 1 1v10M3.5 20.5h17M8.5 7.5h3M8.5 11h3M8.5 14.5h3" /></Svg>
);
/** BARANG & STOK: a box. */
export const IkonKotak: Ikon = () => (
  <Svg><path d="M12 3l8 4v10l-8 4-8-4V7z" /><path d="M4 7l8 4 8-4M12 11v10" /></Svg>
);
/** Barang: a price tag. */
export const IkonLabel: Ikon = () => (
  <Svg><path d="M3.5 4.5v7.6c0 .3.1.5.3.7l8.4 8.4a1 1 0 0 0 1.4 0l7-7a1 1 0 0 0 0-1.4L12.2 3.8a1 1 0 0 0-.7-.3H4.5a1 1 0 0 0-1 1z" /><circle cx="8" cy="8" r="1.3" /></Svg>
);
/** Stok opname: a clipboard with a check. */
export const IkonOpname: Ikon = () => (
  <Svg><rect x="5" y="4.5" width="14" height="16.5" rx="2" /><rect x="9" y="2.8" width="6" height="3.4" rx="1" /><path d="M8.8 13.5l2.2 2.2 4.2-4.6" /></Svg>
);
/** Hitung stok: a clipboard with a pencil. */
export const IkonHitungStok: Ikon = () => (
  <Svg><rect x="5" y="4.5" width="14" height="16.5" rx="2" /><rect x="9" y="2.8" width="6" height="3.4" rx="1" /><path d="M8.5 17.5l.6-2.4 5.2-5.2 1.8 1.8-5.2 5.2z" /></Svg>
);
/** Penyesuaian stok: sliders. */
export const IkonPenyesuaian: Ikon = () => (
  <Svg><path d="M4 8h9M17 8h3M4 16h3M11 16h9" /><circle cx="15" cy="8" r="2" /><circle cx="9" cy="16" r="2" /></Svg>
);
/** Laporan: a bar chart. */
export const IkonLaporan: Ikon = () => (
  <Svg><rect x="5" y="12" width="3.5" height="8.5" rx=".6" /><rect x="10.3" y="4.5" width="3.5" height="16" rx=".6" /><rect x="15.5" y="8.5" width="3.5" height="12" rx=".6" /></Svg>
);
/** PENGATURAN: a gear. */
export const IkonGigi: Ikon = () => (
  <Svg><path d="M10.07 5.37L10.56 2.91L13.44 2.91L13.93 5.37L15.32 5.95L17.41 4.56L19.44 6.59L18.05 8.68L18.63 10.07L21.09 10.56L21.09 13.44L18.63 13.93L18.05 15.32L19.44 17.41L17.41 19.44L15.32 18.05L13.93 18.63L13.44 21.09L10.56 21.09L10.07 18.63L8.68 18.05L6.59 19.44L4.56 17.41L5.95 15.32L5.37 13.93L2.91 13.44L2.91 10.56L5.37 10.07L5.95 8.68L4.56 6.59L6.59 4.56L8.68 5.95Z" /><circle cx="12" cy="12" r="2.6" /></Svg>
);
/** Pengaturan nota: a document with a pen. */
export const IkonNota: Ikon = () => (
  <Svg><path d="M11.5 20.5H7A1.5 1.5 0 0 1 5.5 19V5A1.5 1.5 0 0 1 7 3.5h7L18.5 8v3" /><path d="M14 3.5V8h4.5M9 12h4M9 15.5h2" /><path d="M13.5 20.5l.5-2.5 5.5-5.5 2 2-5.5 5.5z" /></Svg>
);
/** Riwayat perubahan: a list with a clock. */
export const IkonDaftarWaktu: Ikon = () => (
  <Svg><path d="M4 6h11M4 11h6M4 16h4" /><circle cx="16.5" cy="16" r="4.5" /><path d="M16.5 13.7V16l1.5 1" /></Svg>
);
/** Galat: a warning triangle. */
export const IkonGalat: Ikon = () => (
  <Svg><path d="M12 3.5l9.5 16.5h-19z" /><path d="M12 10v4.5M12 17.3h.01" /></Svg>
);
/** PIN: a padlock. */
export const IkonGembok: Ikon = () => (
  <Svg><rect x="5" y="10.5" width="14" height="9.5" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5M12 14.5v2" /></Svg>
);
/** Keluar: a door with an arrow. */
export const IkonKeluar: Ikon = () => (
  <Svg><path d="M10 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H10" /><path d="M14 8l4 4-4 4M18 12H9" /></Svg>
);
/** The small arrow at the right of a group row (turned by CSS when the group is open). */
export const IkonPanah: Ikon = () => (
  <Svg ukuran={14}><path d="M9 6l6 6-6 6" /></Svg>
);
