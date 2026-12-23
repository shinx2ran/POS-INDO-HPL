// Rehearsal ("gladi") and real ("asli") settings of the production stores, shared by the owner tools
// (tools/pasang-awal.mjs, tools/kosongkan-produksi.mjs, tools/periksa-siap.mjs). Spec 11.2 steps 1 and 3.
// Nothing here is the shop's real identity: the repository is public. The owner types the real store name,
// NPWP, address, phone and bank account in the app (Pengaturan toko).

/** The nota header of the practice copy (tools/pasang-awal.mjs TOKO_LATIHAN). */
export const NAMA_NOTA_LATIHAN = "LATIHAN - BUKAN NOTA ASLI";
/** The nota header during the production dress rehearsal (spec 11.2 step 1). */
export const NAMA_NOTA_GLADI = "GLADI - BUKAN NOTA ASLI";
/** The nota header of a real store until the owner types the real one: wrong on purpose, so it cannot be missed. */
export const NAMA_NOTA_KOSONG = "NAMA TOKO BELUM DIISI";
/** The rehearsal starts selling on the day it is set up, at the latest on this day (spec 11.2 step 1). */
export const MULAI_JUAL_GLADI_PALING_LAMBAT = "2026-12-28";
/** mulai_jual of both real stores (spec 11.2 step 3, decision 284). */
export const MULAI_JUAL_ASLI = "2027-01-01";
/** Opening-load batches of the rehearsal start with this (GLADI-1, GLADI-STOK-1; spec 11.2 step 1). */
export const AWALAN_BATCH_GLADI = "GLADI";
/** The two stores: the same codes and nota prefixes as the practice copy. Names are neutral placeholders. */
export const TOKO_PRODUKSI = /** @type {const} */ ([
  { kode: "CV", nama: "CV", awalan_nota: "CV" },
  { kode: "TOKO2", nama: "Toko Kedua", awalan_nota: "TD" },
]);
