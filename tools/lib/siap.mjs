// Is each store ready to sell? (spec 11.2, the rehearsal days and before the first selling day.) Reads only: one
// READ ONLY transaction, always rolled back. Used by tools/periksa-siap.mjs.
//
// The rows are printed in a PUBLIC job log, so every text is a fixed sentence. Only counts of items and staff and the
// dates of tahap.mjs / saldo-awal.mjs may be put in one: never a name, an amount, a uid, an NPWP, an address or a code.
import { HARI_JUAL_PERTAMA } from "./saldo-awal.mjs";
import { AWALAN_BATCH_GLADI, MULAI_JUAL_ASLI, NAMA_NOTA_GLADI, NAMA_NOTA_KOSONG, NAMA_NOTA_LATIHAN, TOKO_PRODUKSI } from "./tahap.mjs";

/**
 * @typedef {"CV" | "TOKO2"} KodeToko
 * @typedef {"gladi" | "latihan" | "asli"} Mode
 * @typedef {{ toko: KodeToko | null, kunci: string, ok: boolean, teks: string }} Baris
 * @typedef {{ toko: KodeToko, mode: Mode | null, hari: string | null }} ModeToko mode and hari are null when the store does not exist
 */

/** The mode a nota header stands for. @returns {Mode} */
export function modeDari(namaNota) {
  if (namaNota === NAMA_NOTA_GLADI) return "gladi";
  if (namaNota === NAMA_NOTA_LATIHAN) return "latihan";
  return "asli";
}

/**
 * The mode a store is judged in. [rev 3.56] On production from MULAI_JUAL_ASLI on it is always the real mode: a rehearsal
 * header then means that production was not emptied, and it must not switch off the checks that say so. The practice text
 * is never right on production.
 * @returns {Mode}
 */
function modeDinilai(namaNota, lingkungan, hariIni) {
  const m = modeDari(namaNota);
  return lingkungan === "produksi" && (hariIni >= MULAI_JUAL_ASLI || m === "latihan") ? "asli" : m;
}

// A header typed by hand with other capitals, spaces or dashes ("Gladi – bukan nota asli") puts the store in real
// mode, but it is still not a real header.
const polos = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const BUKAN_NAMA_ASLI = ["", ...[NAMA_NOTA_KOSONG, NAMA_NOTA_GLADI, NAMA_NOTA_LATIHAN].map(polos)];

const SQL_FAKTA = `
  WITH anggota AS (
    SELECT k.pengguna_uid AS uid, k.peran FROM keanggotaan_toko k JOIN pengguna p ON p.uid = k.pengguna_uid AND p.aktif
     WHERE k.toko_id = $1::uuid AND k.aktif
  ), barang_aktif AS (
    SELECT b.id FROM barang b WHERE b.toko_id = $1::uuid AND b.aktif
  ), satuan_aktif AS (
    -- [rev 3.56] every unit the cashier can choose, with its Standar price in force on the selling day (as _harga_berlaku)
    SELECT s.barang_id, (SELECT h.harga FROM harga h WHERE h.satuan_jual_id = s.id AND h.tingkat = 'standar'
                            AND tanggal_wib(h.dibuat_pada) <= $2::date ORDER BY h.dibuat_pada DESC LIMIT 1) AS harga
      FROM satuan_jual s JOIN barang_aktif b ON b.id = s.barang_id WHERE s.aktif
  )
  SELECT t.aktif, t.stok_minus,
         coalesce(btrim(t.alamat), '') <> '' AS alamat, coalesce(btrim(t.telepon), '') <> '' AS telepon,
         coalesce(btrim(t.npwp), '') <> '' AS npwp,
         (SELECT pp.pkp FROM _pengaturan_pajak_berlaku(t.id, $2::date) pp) AS pkp,
         (SELECT count(*)::int FROM barang_aktif) AS barang,
         (SELECT count(*)::int FROM barang_aktif b WHERE NOT EXISTS (SELECT 1 FROM satuan_aktif s WHERE s.barang_id = b.id)) AS tanpa_satuan,
         (SELECT count(*)::int FROM satuan_aktif WHERE harga IS NULL) AS tanpa_harga,
         (SELECT count(*)::int FROM satuan_aktif WHERE harga = 0) AS harga_nol,
         EXISTS (SELECT 1 FROM batch_saldo_awal b WHERE b.toko_id = t.id AND b.jenis = 'stok') AS stok_awal,
         EXISTS (SELECT 1 FROM batch_saldo_awal b WHERE b.toko_id = t.id AND b.jenis = 'stok' AND b.jumlah_baris > 0) AS stok_berisi,
         EXISTS (SELECT 1 FROM batch_saldo_awal b WHERE b.toko_id = t.id AND b.jenis = 'piutang_awal') AS piutang_awal,
         (EXISTS (SELECT 1 FROM batch_saldo_awal b WHERE b.toko_id = t.id AND b.jenis = 'modal_awal')
          OR EXISTS (SELECT 1 FROM sesi_kas s WHERE s.toko_terbuka = t.id)) AS modal_awal,
         (SELECT count(*)::int FROM anggota a WHERE a.peran IN ('kasir', 'kasir_senior')
             AND NOT EXISTS (SELECT 1 FROM keanggotaan_toko k WHERE k.pengguna_uid = a.uid AND k.peran = 'pemilik' AND k.aktif)) AS kasir,
         (SELECT count(*)::int FROM anggota a WHERE a.peran IN ('pemilik', 'kasir_senior')) AS penyetuju,
         (SELECT count(*)::int FROM anggota a WHERE a.peran IN ('pemilik', 'kasir_senior')
             AND NOT EXISTS (SELECT 1 FROM rahasia_pengguna r WHERE r.pengguna_uid = a.uid AND r.pin_hash IS NOT NULL)) AS tanpa_pin,
         EXISTS (SELECT 1 FROM batch_saldo_awal b WHERE b.toko_id = t.id AND starts_with(upper(b.nomor_batch), $3)) AS batch_gladi,
         EXISTS (SELECT 1 FROM sesi_kas s WHERE s.toko_id = t.id AND s.tanggal < $4::date) AS sesi_lama,
         EXISTS (SELECT 1 FROM nota n WHERE n.toko_id = t.id AND n.tanggal < $4::date) AS nota_lama
    FROM toko t WHERE t.id = $1::uuid`;

/** The rows of one store that exists. */
function barisToko(kode, mode, hari, t, f) {
  /** @type {Baris[]} */
  const baris = [];
  const tambah = (kunci, ok, ya, tidak) => baris.push({ toko: kode, kunci, ok, teks: ok ? ya : tidak });
  const asli = mode === "asli";

  tambah("toko", f.aktif, "The store exists and is active", "The store is switched off");
  if (t.mulai_jual > hari) tambah("mulai_jual", false, "", "The first selling date is after the selling day");
  else tambah("mulai_jual", !asli || t.mulai_jual === MULAI_JUAL_ASLI, "The first selling date is set", `The first selling date is not ${MULAI_JUAL_ASLI}`);
  if (asli) tambah("nama_nota", !BUKAN_NAMA_ASLI.includes(polos(t.nama_nota)), "The nota header is filled", "The nota header is not the real store name yet");
  else tambah("nama_nota", true, `The nota header is the ${mode === "gladi" ? "rehearsal" : "practice"} text (not for real selling)`, "");
  tambah("alamat_telepon", f.alamat && f.telepon, "The address and phone are filled",
    f.telepon ? "The address is not filled" : f.alamat ? "The phone is not filled" : "The address and phone are not filled");
  if (kode === "CV") {
    // only a store known to be non-PKP may sell without its NPWP on the nota
    if (!f.npwp && f.pkp === false) tambah("npwp", true, "Reminder: the NPWP is not filled (needed once the store is PKP)", "");
    else tambah("npwp", f.npwp, "The NPWP is filled", "The NPWP is not filled");
  }
  // [rev 3.56] the second store is the owner's non-PKP store: with PKP on, its notas would be booked with PPN
  if (kode === "TOKO2" && f.pkp) tambah("pajak", false, "", "The second store is set to PKP; it must be non-PKP");
  else tambah("pajak", f.pkp !== null, `A tax setting is in force on the selling day (PKP: ${f.pkp ? "yes) (check that the PKP date in the app is the date on the PKP letter)" : "no)"}`,
    "No tax setting is in force on the selling day");
  tambah("barang", f.barang > 0, `Active items: ${f.barang}`, "There are no active items");
  // without items there is no unit or price to check: the row above already says it
  if (f.barang > 0) {
    tambah("satuan", f.tanpa_satuan === 0, "Every active item has an active selling unit", `Active items without an active selling unit: ${f.tanpa_satuan}`);
    tambah("harga", f.tanpa_harga === 0, "Every active selling unit has a Standar price", `Active selling units without a Standar price: ${f.tanpa_harga}`);
    tambah("harga_nol", f.harga_nol === 0, "No active selling unit has a Standar price of 0", `Active selling units with a Standar price of 0: ${f.harga_nol}`);
  }
  // [rev 3.56] only the CV may open without stock (decision 326); the second store holds all the old stock
  if (f.stok_awal && !f.stok_berisi) {
    tambah("stok_awal", kode === "CV", "An opening stock batch is loaded (empty: the CV opens without stock)", "The opening stock batch of the second store is empty");
  } else tambah("stok_awal", f.stok_awal, "An opening stock batch is loaded", "No opening stock batch is loaded");
  tambah("modal_awal", f.modal_awal, "The cash float is loaded or a drawer session is open", "No cash float is loaded and no drawer session is open");
  // [rev 3.56] an empty debts list is legitimate, so a missing batch is only a reminder
  if (asli) {
    tambah("piutang_awal", true, f.piutang_awal ? "An opening debts batch is loaded"
      : "Reminder: NO opening debts batch is loaded (right only if nobody owes this store from before the start)", "");
  }
  if (kode === "TOKO2") tambah("stok_minus", f.stok_minus === "blokir", "Selling below zero stock is blocked", "Selling below zero stock is not blocked");
  tambah("kasir", f.kasir > 0, `Active cashiers besides the owner: ${f.kasir}`, "There is no active cashier besides the owner");
  tambah("pin", f.penyetuju > 0 && f.tanpa_pin === 0, "Every active owner and senior cashier has a PIN",
    f.penyetuju > 0 ? `Active owners and senior cashiers without a PIN: ${f.tanpa_pin}` : "There is no active owner or senior cashier");
  if (asli) {
    tambah("batch_gladi", !f.batch_gladi, "No rehearsal batch is left", "A rehearsal batch is still loaded (production was not emptied)");
    // [rev 3.56] a rehearsal loaded under the tool's own batch numbers that sold nothing leaves only its drawer as a sign.
    // The batches themselves are not judged by their date: the real stock may be loaded on 31 Dec.
    tambah("sesi_lama", !f.sesi_lama, `No drawer session is dated before ${MULAI_JUAL_ASLI}`,
      "A drawer session from before the first selling day exists: rehearsal data was not emptied");
    tambah("nota_lama", !f.nota_lama, `No nota is dated before ${MULAI_JUAL_ASLI}`, `A nota is dated before ${MULAI_JUAL_ASLI} (production was not emptied)`);
  }
  return baris;
}

/**
 * The last line. [rev 3.56] A bare SIAP means real selling only: the rehearsal and the practice copy name themselves.
 * @param {string} lingkungan @param {ModeToko[]} mode @param {Baris[]} baris
 */
function barisAkhir(lingkungan, mode, baris) {
  const n = baris.filter((b) => !b.ok).length;
  if (n > 0) return `BELUM SIAP (${n} rows)`;
  if (mode.some((m) => m.mode === "gladi")) return "SIAP UNTUK GLADI (rehearsal only: NOT ready for real selling)";
  if (lingkungan === "latihan" || mode.some((m) => m.mode === "latihan")) return "SIAP UNTUK LATIHAN (practice only: NOT ready for real selling)";
  return "SIAP";
}

/**
 * Checks both stores and the database rules on one connection that is not inside a transaction. Writes nothing.
 * @param {import("pg").Client} klien
 * @param {{ lingkungan: string, hariIni?: string }} opsi lingkungan is the argument of periksa_aturan and decides
 *   the mode on production; hariIni (YYYY-MM-DD) replaces today's WIB date, for the tests only
 * @returns {Promise<{ mode: ModeToko[], baris: Baris[], akhir: string }>} akhir is the last line to print
 */
export async function periksaSiap(klien, { lingkungan, hariIni }) {
  /** @type {ModeToko[]} */
  const mode = [];
  /** @type {Baris[]} */
  const baris = [];
  // REPEATABLE READ: every row describes the same moment, also while somebody is working
  await klien.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await klien.query("SET LOCAL lock_timeout = '15s'");
    const hari = hariIni ?? (await klien.query("SELECT tanggal_wib(now())::text AS h")).rows[0].h;
    const toko = (await klien.query("SELECT id, kode, nama_nota, mulai_jual::text AS mulai_jual FROM toko")).rows;
    for (const { kode } of TOKO_PRODUKSI) {
      const t = toko.find((x) => x.kode === kode);
      if (!t) {
        mode.push({ toko: kode, mode: null, hari: null });
        baris.push({ toko: kode, kunci: "toko", ok: false, teks: "The store does not exist yet" });
        continue;
      }
      const m = modeDinilai(t.nama_nota, lingkungan, hari);
      const pertama = HARI_JUAL_PERTAMA[kode];
      const jual = m === "asli" && pertama > hari ? pertama : hari; // ISO dates compare as text
      mode.push({ toko: kode, mode: m, hari: jual });
      const f = (await klien.query(SQL_FAKTA, [t.id, jual, AWALAN_BATCH_GLADI, MULAI_JUAL_ASLI])).rows[0];
      baris.push(...barisToko(kode, m, jual, t, f));
    }
    // [rev 3.56] compared by the headers themselves, also when production already judges both stores in real mode
    const jenis = TOKO_PRODUKSI.flatMap(({ kode }) => toko.filter((x) => x.kode === kode).map((x) => modeDari(x.nama_nota)));
    if (jenis.length === TOKO_PRODUKSI.length) {
      const sama = new Set(jenis).size === 1;
      baris.push({ toko: null, kunci: "mode_sama", ok: sama, teks: sama ? "Both stores are in the same mode" : "The two stores are in different modes: their nota headers are not of the same kind" });
    }
    const ada = (await klien.query("SELECT to_regprocedure('periksa_aturan(text)') IS NOT NULL AS ada")).rows[0].ada;
    const aturan = ada && (await klien.query("SELECT periksa_aturan($1) ->> 'ok' = 'true' AS ok", [lingkungan])).rows[0].ok === true;
    baris.push({ toko: null, kunci: "aturan", ok: aturan, teks: aturan ? "The database rules are complete (periksa_aturan)" : "The database rules are not complete (periksa_aturan is not ok)" });
  } finally {
    await klien.query("ROLLBACK").catch(() => {});
  }
  return { mode, baris, akhir: barisAkhir(lingkungan, mode, baris) };
}
