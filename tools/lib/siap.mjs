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
const BUKAN_NAMA_ASLI = [NAMA_NOTA_KOSONG, NAMA_NOTA_GLADI, NAMA_NOTA_LATIHAN, "BUKAN NOTA ASLI", "BELUM DIISI"].map(polos);
/**
 * [rev 3.56] A real header holds none of those texts, also not with other words around them, nor the word GLADI or
 * LATIHAN on its own ("GLADIOL" is a name).
 */
const namaAsli = (s) => polos(s) !== "" && !BUKAN_NAMA_ASLI.some((x) => polos(s).includes(x)) && !/\b(GLADI|LATIHAN)\b/.test(String(s).toUpperCase());

/** The real opening stock is loaded from this day on (WIB); an older batch is probably the rehearsal's. */
const STOK_ASLI_PALING_AWAL = "2026-12-31";
/** How a wrong opening load is put right; after the first nota of 2027 production cannot be emptied any more. */
const KOSONGKAN = "empty production and load it again before the first nota of 2027, or report it to the builder";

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
         (SELECT pp.berlaku_mulai < $4::date FROM _pengaturan_pajak_berlaku(t.id, $2::date) pp) AS pajak_lama,
         -- [rev 3.56] a PKP row that takes over later: of rows with one start date only the newest counts, as in the app
         EXISTS (SELECT 1 FROM pengaturan_pajak pp WHERE pp.toko_id = t.id AND pp.berlaku_mulai > $2::date
             AND (SELECT q.pkp FROM _pengaturan_pajak_berlaku(t.id, pp.berlaku_mulai) q)) AS pkp_nanti,
         EXISTS (SELECT 1 FROM pengaturan_pajak pp WHERE pp.toko_id = t.id AND pp.berlaku_mulai <= $5::date) AS pajak_awal,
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
         (SELECT count(*)::int FROM anggota a WHERE a.peran = 'pemilik') AS pemilik,
         (SELECT count(*)::int FROM anggota a WHERE a.peran IN ('pemilik', 'kasir_senior')) AS penyetuju,
         (SELECT count(*)::int FROM anggota a WHERE a.peran IN ('pemilik', 'kasir_senior')
             AND NOT EXISTS (SELECT 1 FROM rahasia_pengguna r WHERE r.pengguna_uid = a.uid AND r.pin_hash IS NOT NULL)) AS tanpa_pin,
         EXISTS (SELECT 1 FROM batch_saldo_awal b WHERE b.toko_id = t.id AND starts_with(upper(b.nomor_batch), $3)) AS batch_gladi,
         EXISTS (SELECT 1 FROM sesi_kas s WHERE s.toko_id = t.id AND s.tanggal < $4::date) AS sesi_lama,
         EXISTS (SELECT 1 FROM nota n WHERE n.toko_id = t.id AND n.tanggal < $4::date) AS nota_lama,
         -- [rev 3.56] active: no event that ended it (kejadian_nota.nota_akhir, set on 'diganti' and 'dibatalkan' only)
         (SELECT count(*)::int FROM nota n WHERE n.toko_id = t.id AND n.tanggal >= $4::date AND n.tanggal < $6::date
             AND NOT EXISTS (SELECT 1 FROM kejadian_nota k WHERE k.nota_akhir = n.id)) AS nota_uji,
         (SELECT count(*)::int FROM pembelian p WHERE p.toko_id = t.id AND p.jenis = 'pembelian' AND p.tanggal < $4::date
             AND NOT EXISTS (SELECT 1 FROM pembelian b WHERE b.membalik_pembelian_id = p.id)) AS pembelian_lama,
         (SELECT count(*)::int FROM batch_saldo_awal b WHERE b.toko_id = t.id AND b.jenis = 'stok' AND tanggal_wib(b.dibuat_pada) < $7::date) AS stok_dini
    FROM toko t WHERE t.id = $1::uuid`;

/**
 * The rows of one store that exists. hari is the selling day it is judged for; hariAwal is the first day from today on
 * that a sale is possible (a test nota), at the latest hari.
 */
function barisToko(kode, mode, hari, hariAwal, t, f) {
  /** @type {Baris[]} */
  const baris = [];
  const tambah = (kunci, ok, ya, tidak) => baris.push({ toko: kode, kunci, ok, teks: ok ? ya : tidak });
  const asli = mode === "asli";

  tambah("toko", f.aktif, "The store exists and is active", "The store is switched off");
  if (t.mulai_jual > hari) tambah("mulai_jual", false, "", "The first selling date is after the selling day");
  else tambah("mulai_jual", !asli || t.mulai_jual === MULAI_JUAL_ASLI, "The first selling date is set", `The first selling date is not ${MULAI_JUAL_ASLI}`);
  if (asli) tambah("nama_nota", namaAsli(t.nama_nota), "The nota header is filled",
    "The nota header is not the real store name yet (it is empty, or it holds a rehearsal, practice or not-filled text): correct it in Pengaturan toko");
  else tambah("nama_nota", true, `The nota header is the ${mode === "gladi" ? "rehearsal" : "practice"} text (not for real selling)`, "");
  tambah("alamat_telepon", f.alamat && f.telepon, "The address and phone are filled",
    f.telepon ? "The address is not filled" : f.alamat ? "The phone is not filled" : "The address and phone are not filled");
  if (kode === "CV") {
    // only a store known to be non-PKP may sell without its NPWP on the nota
    if (!f.npwp && f.pkp === false) tambah("npwp", true, "Reminder: the NPWP is not filled (needed once the store is PKP)", "");
    else tambah("npwp", f.npwp, "The NPWP is filled", "The NPWP is not filled");
  }
  // [rev 3.56] the second store is the owner's non-PKP store: with PKP on, its notas would be booked with PPN
  if (kode === "TOKO2" && f.pkp) {
    tambah("pajak", false, "", "The second store is set to PKP on the selling day; it must be non-PKP (probably meant for the CV): "
      + "add a Non-PKP setting to the second store in Pengaturan pajak with the same start date, or starting today if that date is past");
  } else if (kode === "CV" && asli && f.pkp && f.pajak_lama) {
    // [rev 3.56] the CV becomes PKP in January 2027, so an older PKP row can only be the rehearsal's
    tambah("pajak", false, "", `The PKP setting in force starts before ${MULAI_JUAL_ASLI}: left over from the rehearsal. In Pengaturan pajak of the CV add the right setting, `
      + "starting today (Non-PKP until the date on the tax office's letter)");
  } else {
    tambah("pajak", f.pkp !== null, `A tax setting is in force on the selling day (PKP: ${f.pkp ? "yes) (check that the PKP date in the app is the date on the PKP letter)" : "no)"}`,
      "No tax setting is in force on the selling day");
  }
  // [rev 3.56] settings cannot be changed or removed: of two with the same start date the newest counts
  if (f.pkp_nanti) {
    tambah("pajak_nanti", kode === "CV", "Reminder: a PKP setting that starts later is entered: compare its start date in Pengaturan pajak with the date on the tax office's letter",
      "A PKP setting that starts later is entered for the second store, which must stay non-PKP (probably meant for the CV): add a Non-PKP setting with the same start date to the second store in Pengaturan pajak");
  }
  // [rev 3.56] only days still to come: a setting cannot be entered for a day that is past, and no sale is made on it
  if (f.pkp !== null && hariAwal < hari) {
    const awal = hariAwal === t.mulai_jual;
    tambah("pajak_awal", f.pajak_awal, "A tax setting is also in force on the days before the selling day (for the test nota)",
      awal ? "No tax setting is in force on the first selling date: a sale on that day, such as the test nota, would be refused. Add a setting that starts on that day in Pengaturan pajak"
        : "No tax setting is in force today: a sale today, such as the test nota, would be refused. Add a setting that starts today in Pengaturan pajak");
  }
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
  if (asli && kode === "TOKO2") {
    // [rev 3.56] spec 11.2 step 6: no opening debts are loaded for the second store
    tambah("piutang_awal", !f.piutang_awal, "No opening debts batch is loaded (right: none is planned for the second store)",
      `An opening debts batch is loaded in the second store, where none is planned: were the CV's debts loaded into the wrong store? If so, ${KOSONGKAN}`);
  } else if (asli) {
    tambah("piutang_awal", true, f.piutang_awal ? "An opening debts batch is loaded"
      : "Reminder: NO opening debts batch is loaded (right only if nobody owes this store from before the start)", "");
  }
  if (kode === "TOKO2") tambah("stok_minus", f.stok_minus === "blokir", "Selling below zero stock is blocked", "Selling below zero stock is not blocked");
  tambah("kasir", f.kasir > 0, `Active cashiers besides the owner: ${f.kasir}`, "There is no active cashier besides the owner");
  // [rev 3.56] counted apart from the senior cashiers, who can approve but not manage the store
  tambah("pemilik", f.pemilik > 0, `Active owners: ${f.pemilik}`, "There is no active owner in this store: report it to the builder");
  tambah("pin", f.penyetuju > 0 && f.tanpa_pin === 0, "Every active owner and senior cashier has a PIN",
    f.penyetuju > 0 ? `Active owners and senior cashiers without a PIN: ${f.tanpa_pin}` : "There is no active owner or senior cashier");
  if (asli) {
    tambah("batch_gladi", !f.batch_gladi, "No rehearsal batch is left", "A rehearsal batch is still loaded (production was not emptied)");
    // [rev 3.56] a rehearsal loaded under the tool's own batch numbers that sold nothing leaves only its drawer as a sign.
    // The batches themselves are not judged by their date: the real stock may be loaded on 31 Dec.
    tambah("sesi_lama", !f.sesi_lama, `No drawer session is dated before ${MULAI_JUAL_ASLI}`,
      `A drawer session dated before ${MULAI_JUAL_ASLI} exists: rehearsal data was not emptied, or the cash float was loaded before 1 January. The way out: ${KOSONGKAN}`);
    tambah("nota_lama", !f.nota_lama, `No nota is dated before ${MULAI_JUAL_ASLI}`, `A nota is dated before ${MULAI_JUAL_ASLI} (production was not emptied)`);
    // [rev 3.56] the shop is closed on those days, so every active nota is a test
    tambah("nota_uji", f.nota_uji === 0, "No test nota from before the first selling day is still an active sale",
      `Notas from before the first selling day that are still active sales: ${f.nota_uji} (the test nota of 1 January is still a sale: cancel it in Riwayat)`);
    // [rev 3.56] reminders only: real goods can arrive on 31 December
    tambah("pembelian_lama", true, f.pembelian_lama === 0 ? `No purchase is dated before ${MULAI_JUAL_ASLI}`
      : `Reminder: purchases dated before ${MULAI_JUAL_ASLI}: ${f.pembelian_lama} (right only if real goods came in then; otherwise rehearsal data was not emptied)`, "");
    tambah("stok_dini", true, f.stok_dini === 0 ? `No opening stock batch was loaded before ${STOK_ASLI_PALING_AWAL}`
      : `Reminder: opening stock batches loaded before ${STOK_ASLI_PALING_AWAL}: ${f.stok_dini} (right only if that was the real count; otherwise rehearsal data was not emptied)`, "");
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
      const awal = t.mulai_jual > hari ? t.mulai_jual : hari;
      const f = (await klien.query(SQL_FAKTA, [t.id, jual, AWALAN_BATCH_GLADI, MULAI_JUAL_ASLI, awal, pertama, STOK_ASLI_PALING_AWAL])).rows[0];
      baris.push(...barisToko(kode, m, jual, awal, t, f));
    }
    // [rev 3.56] compared by the headers themselves, also when production already judges both stores in real mode
    const jenis = TOKO_PRODUKSI.flatMap(({ kode }) => toko.filter((x) => x.kode === kode).map((x) => modeDari(x.nama_nota)));
    if (jenis.length === TOKO_PRODUKSI.length) {
      const sama = new Set(jenis).size === 1;
      baris.push({ toko: null, kunci: "mode_sama", ok: sama, teks: sama ? "Both stores are in the same mode" : "The two stores are in different modes: their nota headers are not of the same kind" });
    }
    // [rev 3.56] two stores never print the same name. Judged once both headers are real ones: a header that is not has
    // its own row, and the rehearsal prints one text in both stores on purpose.
    const nama = TOKO_PRODUKSI.flatMap(({ kode }) => toko.filter((x) => x.kode === kode && namaAsli(x.nama_nota)).map((x) => polos(x.nama_nota)));
    if (nama.length === TOKO_PRODUKSI.length) {
      const beda = new Set(nama).size === nama.length;
      baris.push({ toko: null, kunci: "nama_beda", ok: beda, teks: beda ? "The two stores print different names on the nota" : "Both stores print the same name on the nota: correct the header of the wrong store in Pengaturan toko" });
    }
    const ada = (await klien.query("SELECT to_regprocedure('periksa_aturan(text)') IS NOT NULL AS ada")).rows[0].ada;
    const aturan = ada && (await klien.query("SELECT periksa_aturan($1) ->> 'ok' = 'true' AS ok", [lingkungan])).rows[0].ok === true;
    baris.push({ toko: null, kunci: "aturan", ok: aturan, teks: aturan ? "The database rules are complete (periksa_aturan)" : "The database rules are not complete (periksa_aturan is not ok)" });
  } finally {
    await klien.query("ROLLBACK").catch(() => {});
  }
  return { mode, baris, akhir: barisAkhir(lingkungan, mode, baris) };
}
