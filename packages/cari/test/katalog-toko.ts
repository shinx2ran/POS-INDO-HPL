// A hand-written catalogue shaped like a real building-material shop's names (spec 8.5.7, 10.5):
// vendor codes in HPL names ("HPL TK 001 AB Putih Glossy 0,8mm"), accessories and mouldings named
// after what they fit ("List Plafon PVC Putih 4m", "Cutter HPL Pisau Kait"), inch sizes and
// fractions, Toqoo-era old names, a kategori in teksTambahan that groups MDF and blockboard under
// "Plywood", two store-2 copies and one inactive item. About 300 items. Written for the 7 Dec review
// of the search; the synthetic catalogue (katalog-sintetis.ts) has none of these traits. Brand-like
// and vendor words are made up or generic trade words, not trademarks. Codes are PREFIX-nnnn in
// the order below, and each item's id is its code.
import type { ItemCari } from "../src/index.ts";

export interface ItemToko extends ItemCari {
  kategori: string;
  /** Toqoo IDs: carried by the row, never searched (rev 3.4, decision 140). */
  kodeToqoo: readonly string[];
}

const CV = "cv";
const T2 = "toko2";
type Baris = { -readonly [K in keyof ItemToko]: ItemToko[K] };
const items: Baris[] = [];
const nomor: Record<string, number> = {};
let toqooSeq = 100200;

function tambah(pref: string, nama: string, kategori: string, extra: { ukuran?: string; tebal?: string; toqoo?: string; toko?: string } = {}): string {
  nomor[pref] = (nomor[pref] ?? 0) + 1;
  const kode = `${pref}-${String(nomor[pref]).padStart(4, "0")}`;
  const tambahan = [kategori, extra.ukuran ?? "", extra.tebal ? `${extra.tebal} mm` : ""].filter((s) => s !== "").join(" ");
  const it: Baris = {
    id: kode,
    kode,
    nama,
    kategori,
    tokoId: extra.toko ?? CV,
    teksTambahan: tambahan,
    kodeToqoo: [String(toqooSeq++)],
    ...(extra.toqoo === undefined ? {} : { namaLain: [extra.toqoo] }),
  };
  items.push(it);
  return kode;
}

// ---------- HPL (44 + one store-2 copy) ----------
const hpl: [string, string, string][] = [
  ["TK 001 AB", "Putih", "Glossy"],
  ["TK 001 S", "Putih", "Doff"],
  ["TK 002 AB", "Hitam", "Glossy"],
  ["TK 002 S", "Hitam", "Doff"],
  ["TK 003 S", "Abu-abu", "Doff"],
  ["TK 004 AB", "Cream", "Glossy"],
  ["TK 005 S", "Merah Maroon", "Doff"],
  ["TK 006 AB", "Biru Navy", "Glossy"],
  ["TK 007 S", "Kuning", "Doff"],
  ["TK 008 S", "Hijau Army", "Doff"],
  ["TK 101 W", "Walnut", "Serat"],
  ["TK 102 W", "Jati Emas", "Serat"],
  ["TK 103 W", "Oak Natural", "Serat"],
  ["TK 104 W", "Sonokeling", "Serat"],
  ["TK 105 W", "Mahoni", "Doff"],
  ["TK 106 W", "Maple", "Doff"],
  ["TK 107 W", "Ash Grey", "Serat"],
  ["TK 108 W", "Pinus", "Doff"],
  ["TK 109 W", "Cherry", "Glossy"],
  ["TK 110 W", "Walnut Gelap", "Doff"],
  ["TK 201 M", "Marmer Putih", "Super Glossy"],
  ["TK 202 M", "Marmer Hitam", "Super Glossy"],
  ["TK 203 M", "Marmer Cream", "Glossy"],
  ["TK 204 M", "Granit Abu", "Doff"],
  ["TK 205 C", "Beton Semen", "Doff"],
  ["TK 206 C", "Terrazzo", "Doff"],
  ["8801 HG", "Putih Susu", "High Gloss"],
  ["8802 HG", "Hitam Pekat", "High Gloss"],
  ["8803 HG", "Merah Cabe", "High Gloss"],
  ["8804 SM", "Abu Muda", "Suede Matt"],
  ["8805 SM", "Coklat Tua", "Suede Matt"],
  ["8806 SM", "Putih Tulang", "Suede Matt"],
  ["KM 77 DF", "Putih", "Doff"],
  ["KM 78 DF", "Hitam", "Doff"],
  ["KM 79 GL", "Putih", "Glossy"],
  ["KM 80 TX", "Kayu Jati", "Texture"],
  ["KM 81 TX", "Kayu Walnut", "Texture"],
  ["KM 82 TX", "Kayu Oak", "Texture"],
];
for (const [k, w, f] of hpl) {
  const tebal = k.startsWith("88") ? "1" : "0,8";
  tambah("HPL", `HPL ${k} ${w} ${f} ${tebal}mm`, "HPL", { ukuran: "1220x2440", tebal, toqoo: `HPL ${k.replace(/ /g, "")}` });
}
// Metallic / special
tambah("HPL", "HPL Metal Gold Brush 1mm", "HPL", { ukuran: "1220x2440", tebal: "1" });
tambah("HPL", "HPL Metal Silver Brush 1mm", "HPL", { ukuran: "1220x2440", tebal: "1" });
tambah("HPL", "HPL Cermin Mirror Gold", "HPL", { ukuran: "1220x2440", tebal: "1" });
tambah("HPL", "HPL Anti Gores Putih Doff 0,7mm", "HPL", { ukuran: "1220x2440", tebal: "0,7" });
tambah("HPL", "HPL Postforming Putih 0,6mm", "HPL", { ukuran: "1220x3050", tebal: "0,6" });
tambah("HPL", "HPL Ukuran Besar Putih Doff 1300x3050", "HPL", { ukuran: "1300x3050", tebal: "0,8" });

// ---------- Plywood / triplek / multiplek / MDF / blockboard (about 45) ----------
const ply: [string, string, string?][] = [
  ["Triplek 3mm Meranti", "3", "TRIPLEK 3MM"],
  ["Triplek 4mm Meranti", "4", "TRIPLEK 4MM"],
  ["Triplek 2,7mm Lokal", "2.7", "TRIPLEK TIPIS"],
  ["Plywood 6mm Meranti", "6", "TRIPLEK 6MM"],
  ["Plywood 9mm Meranti", "9", "TRIPLEK 9MM"],
  ["Plywood 9mm Sengon", "9", "TRIPLEK 9 SENGON"],
  ["Plywood 12mm Meranti", "12", "TRIPLEK 12MM"],
  ["Plywood 15mm Meranti", "15"],
  ["Plywood 18mm Meranti", "18", "TRIPLEK 18MM"],
  ["Plywood 18mm Falcata", "18"],
  ["Multiplek 9mm Albasia", "9", "MULTIPLEK 9"],
  ["Multiplek 12mm Albasia", "12", "MULTIPLEK 12"],
  ["Multiplek 15mm Albasia", "15", "MULTIPLEK 15"],
  ["Multiplek 18mm Albasia", "18", "MULTIPLEK 18"],
  ["Multiplek 12mm Film Faced (Phenolic)", "12"],
  ["Multiplek 18mm Film Faced (Phenolic)", "18", "MULTIPLEK COR 18"],
  ["Plywood Teakwood 3mm Jati", "3", "TEAKWOOD"],
  ["Plywood Teakwood 4mm Jati", "4"],
  ["Plywood Melamin Putih 3mm", "3", "TRIPLEK MELAMIN"],
  ["Blockboard 15mm Meranti", "15"],
  ["Blockboard 18mm Meranti", "18", "BLOCKBOARD 18"],
  ["Blockboard 18mm Sengon", "18"],
  ["MDF 3mm", "3"],
  ["MDF 6mm", "6"],
  ["MDF 9mm", "9"],
  ["MDF 12mm", "12"],
  ["MDF 15mm", "15"],
  ["MDF 18mm", "18"],
  ["MDF HMR 18mm Hijau (Tahan Air)", "18"],
  ["Particle Board 15mm Melamin Putih", "15"],
  ["Particle Board 18mm Melamin Putih", "18"],
  ["Plywood 19mm Meranti Kelas A", "19"],
  ["Plywood 9mm Meranti Kelas B", "9"],
  ["Plywood 1,5mm Lokal", "1.5"],
];
for (const [n, t, tq] of ply) {
  tambah(n.startsWith("MDF") ? "MDF" : n.startsWith("Block") ? "BLK" : n.startsWith("Particle") ? "PB" : "PLY", n, "Plywood", {
    ukuran: "1220x2440",
    tebal: t,
    toqoo: tq,
  });
}

// ---------- PVC board (about 14) ----------
for (const t of ["2", "3", "5", "8", "10", "12", "15", "18"]) {
  tambah("PVC", `PVC Board ${t}mm Putih 122x244`, "PVC Board", { ukuran: "122x244", tebal: t, toqoo: t === "3" ? "PAPAN PVC 3" : undefined });
}
tambah("PVC", "PVC Board 18mm Putih 122x244 Premium", "PVC Board", { ukuran: "122x244", tebal: "18" });
tambah("PVC", "PVC Foam Board 5mm Hitam", "PVC Board", { ukuran: "122x244", tebal: "5" });
tambah("PVC", "PVC Board Motif Kayu 8mm", "PVC Board", { ukuran: "122x244", tebal: "8" });
tambah("PVC", "PVC Sheet Lembaran 1mm Bening", "PVC Board", { ukuran: "100x200", tebal: "1" });

// ---------- Wall panel (about 20) ----------
const wp = [
  "Wall Panel WPC Fluted 16cm x 2,9m Walnut",
  "Wall Panel WPC Fluted 16cm x 2,9m Putih",
  "Wall Panel WPC Fluted 16cm x 2,9m Abu",
  "Wall Panel WPC Fluted 16cm x 2,9m Hitam",
  "Wall Panel WPC Fluted 16cm x 2,9m Jati",
  "Wall Panel WPC Kisi 20cm x 3m Oak",
  "Wall Panel PVC Marmer 122x244 Putih Carrara",
  "Wall Panel PVC Marmer 122x244 Hitam Emas",
  "Wall Panel PVC Marmer 122x244 Cream",
  "Wall Panel 3D Gelombang 50x50 Putih",
  "Wall Panel 3D Kotak 50x50 Putih",
  "Wallpanel Bambu 60x60",
  "Wall Panel Akustik Felt 60x60 Abu",
  "Wall Panel Batu Alam Motif 30x60",
  "List Wall Panel WPC Penutup Ujung",
  "List Wall Panel WPC Sudut Luar",
];
for (const n of wp) tambah(n.startsWith("List") ? "LIS" : "WPN", n, "Wall Panel", { toqoo: n.includes("Fluted") ? "WALLPANEL WPC" : undefined });

// ---------- Plafon (about 25) ----------
const plafon = [
  ["Plafon PVC 20cm x 4m Putih Polos", "PLAFON PVC PUTIH 4M"],
  ["Plafon PVC 20cm x 6m Putih Polos", "PLAFON PVC PUTIH 6M"],
  ["Plafon PVC 20cm x 4m Putih Garis Emas", undefined],
  ["Plafon PVC 20cm x 4m Motif Kayu Jati", "PLAFON KAYU"],
  ["Plafon PVC 20cm x 6m Motif Kayu Jati", undefined],
  ["Plafon PVC 20cm x 4m Motif Kayu Walnut", undefined],
  ["Plafon PVC 25cm x 4m Putih Doff", undefined],
  ["Plafon PVC 25cm x 6m Putih Doff", undefined],
  ["Plafon PVC 20cm x 4m Abu Polos", undefined],
  ["Plafon PVC 20cm x 3m Marmer Putih", undefined],
  ["Plafon Gypsum 9mm 120x240", "GYPSUM 9MM"],
  ["Plafon Gypsum 12mm 120x240", undefined],
  ["Plafon Gypsum Tahan Air 9mm", undefined],
  ["Plafond Kalsium Silikat 4mm 120x240", "KALSI 4"],
  ["Plafond Kalsium Silikat 6mm 120x240", "KALSI 6"],
  ["List Plafon PVC Putih 4m", "LIS PLAFON PVC"],
  ["List Plafon PVC Emas 4m", undefined],
  ["List Plafon PVC Kayu 4m", undefined],
  ["List Plafon Gypsum Profil 10cm", "LIS GYPSUM 10"],
  ["List Plafon Gypsum Profil 15cm", undefined],
  ["List Plafon Gypsum Polos 8cm", undefined],
  ["Hollow Galvalum 2x4 Plafon 4m", "HOLLOW 2X4"],
  ["Hollow Galvalum 4x4 Plafon 4m", "HOLLOW 4X4"],
  ["Kompon Gypsum 20 kg", "KOMPON"],
  ["Tali Rami Gypsum 1 kg", undefined],
];
for (const [n, tq] of plafon) tambah(n!.startsWith("List") ? "LIS" : "PLF", n!, "Plafon", { toqoo: tq });

// ---------- Edging / list (about 25) ----------
for (const [w, d] of [
  ["Putih", "22"], ["Putih", "30"], ["Putih", "40"], ["Hitam", "22"], ["Hitam", "30"], ["Abu", "22"], ["Walnut", "22"], ["Walnut", "30"],
  ["Jati", "22"], ["Oak", "22"], ["Cream", "22"], ["Merah", "22"],
] as const) {
  tambah("EDG", `Edging PVC ${w} ${d}mm x 1mm (roll 100m)`, "Edging", { toqoo: w === "Putih" && d === "22" ? "EDGING PUTIH 2,2" : undefined });
}
tambah("EDG", "Edging PVC Putih 22mm x 2mm (roll 50m)", "Edging");
tambah("EDG", "Edging Aluminium Silver 22mm", "Edging");
tambah("EDG", "Edging Aluminium Gold 22mm", "Edging");
tambah("LIS", "List Siku Aluminium 2cm", "List");
tambah("LIS", "List Siku PVC Putih 2,5cm", "List");
tambah("LIS", "List T Aluminium Gold 1cm", "List");
tambah("LIS", "List U Aluminium Silver 18mm", "List");
tambah("LIS", "List Kayu Meranti 2x3cm", "List");
tambah("LIS", "Lis Profil Kayu Pinus 4cm", "List");
tambah("LIS", "List Lantai Vinyl Hitam 8cm", "List");

// ---------- Lem (about 20) ----------
const lem: [string, string?][] = [
  ["Lem Kuning Kaleng 600 gr", "LEM KUNING KECIL"],
  ["Lem Kuning Kaleng 3 kg", "LEM KUNING BESAR"],
  ["Lem Kuning Galon 15 kg", undefined],
  ["Lem Kuning Tube 70 gr", undefined],
  ["Lem Putih PVAc 1 kg", "LEM PUTIH 1KG"],
  ["Lem Putih PVAc 5 kg Ember", undefined],
  ["Lem Putih PVAc 15 kg Ember", undefined],
  ["Lem Kayu Tahan Air D3 1 kg", undefined],
  ["Lem Kontak Serbaguna Kaleng 650 gr", "LEM KONTAK KALENG KECIL"],
  ["Lem Kontak Serbaguna Kaleng 3 kg", undefined],
  ["Lem HPL Semprot Spray Glue 500 ml", undefined],
  ["Lem Silikon Bening 300 ml", "SILIKON BENING"],
  ["Lem Silikon Putih 300 ml", undefined],
  ["Lem Silikon Hitam 300 ml", undefined],
  ["Lem Tembak Glue Stick Besar (1 kg)", "LEM LILIN"],
  ["Lem Tembak Glue Stick Kecil (1 kg)", undefined],
  ["Lem Pipa PVC 100 gr", undefined],
  ["Lem Epoxy Dua Komponen 100 gr", undefined],
  ["Lem Korea Wallpaper 1 kg", undefined],
  ["Lem Tetes Cepat Kering 20 gr", "LEM TETES"],
  ["Lem Gypsum Kompon Lem 5 kg", undefined],
  ["Lem Kuning 600 gr Toko2", undefined],
];
for (const [n, tq] of lem) tambah("LEM", n.replace(" Toko2", ""), "Lem", { toqoo: tq, toko: n.endsWith("Toko2") ? T2 : CV });

// ---------- Engsel (about 15) ----------
const engsel: [string, string?][] = [
  ["Engsel Sendok Biasa 35mm", "ENGSEL SENDOK"],
  ["Engsel Sendok Slow Motion 35mm", "ENGSEL SLOW"],
  ["Engsel Sendok Slow Motion 35mm Bengkok Sedang", undefined],
  ["Engsel Sendok Slow Motion 35mm Bengkok Penuh", undefined],
  ["Engsel Sendok Clip On Soft Close", undefined],
  ["Engsel Pintu 4 inch Stainless", "ENGSEL PINTU 4"],
  ["Engsel Pintu 3 inch Stainless", "ENGSEL PINTU 3"],
  ["Engsel Pintu 4\" Kuningan Antik", undefined],
  ["Engsel Kupu-kupu 2 inch", "ENGSEL KUPU"],
  ["Engsel Kupu-kupu 3 inch", undefined],
  ["Engsel Piano 1 m", "ENGSEL PANJANG"],
  ["Engsel Lemari Kaca", undefined],
  ["Engsel Lipat Meja", undefined],
  ["Engsel Pintu Lemari Minimalis Hitam", undefined],
];
for (const [n, tq] of engsel) tambah("ENG", n, "Engsel", { toqoo: tq });

// ---------- Rel laci (about 12) ----------
for (const p of ["25", "30", "35", "40", "45", "50"]) tambah("REL", `Rel Laci Double Track ${p}cm`, "Rel Laci", { toqoo: p === "35" ? "REL LACI 35" : undefined });
for (const p of ["35", "40", "45", "50"]) tambah("REL", `Rel Laci Full Extension Ball Bearing ${p}cm`, "Rel Laci");
tambah("REL", "Rel Laci Tandem Push Open 45cm", "Rel Laci");
tambah("REL", "Rel Pintu Sliding Lemari 2m", "Rel");
tambah("REL", "Rel Gorden Aluminium 2m", "Rel");

// ---------- Sekrup (about 18) ----------
const sekrup: [string, string?][] = [
  ["Sekrup Gypsum 6x1", "SKRUP GYPSUM 1"],
  ["Sekrup Gypsum 6x1,5", "SKRUP GYPSUM 1,5"],
  ["Sekrup Gypsum 6x2", undefined],
  ["Sekrup Gypsum 6x3", undefined],
  ["Sekrup Kayu 8x1", undefined],
  ["Sekrup Kayu 8x2", undefined],
  ["Sekrup Kayu 10x3", undefined],
  ["Sekrup Roofing 12x50 mm", "SKRUP ROOFING"],
  ["Sekrup Baja Ringan 10x16", "SKRUP BAJA RINGAN"],
  ["Sekrup Fiser Tembok S6 + Sekrup", undefined],
  ["Sekrup Fiser Plastik S8", undefined],
  ["Baut Angkur Dinding 8mm", undefined],
  ["Sekrup Pengunci Rakitan Lemari", "PENGUNCI RAKITAN"],
  ["Sekrup Konfirmat 7x50", undefined],
  ["Baut Sambung Lemari 5mm", undefined],
  ["Dowel Kayu 8x30", "DOWEL"],
];
for (const [n, tq] of sekrup) tambah("SKR", n, "Sekrup", { toqoo: tq });

// ---------- Paku (about 15) ----------
for (const [n, tq] of [
  ["Paku Biasa 1 inch (1 kg)", "PAKU 1"],
  ["Paku Biasa 1,5 inch (1 kg)", undefined],
  ["Paku Biasa 2 inch (1 kg)", "PAKU 2"],
  ["Paku Biasa 3 inch (1 kg)", "PAKU 3"],
  ["Paku Biasa 4 inch (1 kg)", undefined],
  ["Paku Biasa 5 inch (1 kg)", undefined],
  ["Paku Beton 3cm", undefined],
  ["Paku Beton 5cm", "PAKU BETON"],
  ["Paku Beton 7cm", undefined],
  ["Paku Tembak F15 (dus)", undefined],
  ["Paku Tembak F30 (dus)", "PAKU TEMBAK F30"],
  ["Paku Tembak F50 (dus)", undefined],
  ["Paku Tembak T50 (dus)", undefined],
  ["Paku Payung Seng", undefined],
  ["Paku Kayu Kecil 1/2 inch", undefined],
] as const)
  tambah("PKU", n, "Paku", { toqoo: tq });

// ---------- Cat / finishing (about 25) ----------
for (const [n, tq] of [
  ["Cat Kayu Besi Putih 1 kg", "CAT KAYU PUTIH"],
  ["Cat Kayu Besi Hitam 1 kg", "CAT KAYU HITAM"],
  ["Cat Kayu Besi Merah 1 kg", undefined],
  ["Cat Kayu Besi Coklat 1 kg", undefined],
  ["Cat Kayu Besi Putih 0,5 kg", undefined],
  ["Cat Dasar Kayu Meni 1 kg", undefined],
  ["Cat Tembok Putih 5 kg", "CAT TEMBOK 5"],
  ["Cat Tembok Putih 25 kg (Pail)", undefined],
  ["Cat Semprot Hitam Doff 300 ml", "SEMPROT HITAM"],
  ["Cat Semprot Putih 300 ml", undefined],
  ["Cat Semprot Silver 300 ml", undefined],
  ["Melamine Clear Gloss 1 Liter", "MELAMIN"],
  ["Melamine Clear Doff 1 Liter", undefined],
  ["Melamine Sanding Sealer 1 Liter", undefined],
  ["Vernis Kayu Bening 1 Liter", "PERNIS"],
  ["Plitur Kayu Jati 1 Liter", undefined],
  ["Wood Stain Walnut 1 Liter", undefined],
  ["Thinner A Super 1 Liter", "TINER A"],
  ["Thinner Biasa 1 Liter", undefined],
  ["Dempul Kayu Putih 500 gr", "DEMPUL KAYU"],
  ["Dempul Kayu Jati 500 gr", undefined],
  ["Amplas Kertas 120", "AMPLAS 120"],
  ["Amplas Kertas 240", undefined],
  ["Amplas Roll 100", undefined],
  ["Kuas Cat 2 inch", "KUAS 2"],
  ["Kuas Cat 3 inch", undefined],
  ["Roll Cat 9 inch", undefined],
] as const)
  tambah("CAT", n, "Cat", { toqoo: tq });

// ---------- Handle / accessories (about 25) ----------
for (const [n, tq] of [
  ["Handle Tarikan Lemari Hitam 96mm", "HANDLE HITAM"],
  ["Handle Tarikan Lemari Hitam 128mm", undefined],
  ["Handle Tarikan Lemari Gold 128mm", undefined],
  ["Handle Tarikan Aluminium Profil 3m", undefined],
  ["Handle Pintu Stainless 30cm", undefined],
  ["Kunci Lemari Laci 22mm", "KUNCI LACI"],
  ["Kunci Lemari Kaca", undefined],
  ["Kunci Pintu Set Stainless", undefined],
  ["Roda Kursi 2 inch", "RODA 2"],
  ["Roda Lemari 3 inch Rem", undefined],
  ["Kaki Meja Besi 70cm Hitam", undefined],
  ["Kaki Sofa Kayu 10cm", undefined],
  ["Siku Rak L 4 inch", "SIKU 4"],
  ["Siku Rak L 6 inch", undefined],
  ["Penyangga Rak Ambalan 20cm", undefined],
  ["Pegangan Rak Kaca", undefined],
  ["Magnet Pintu Lemari", "MAGNET"],
  ["Piston Lemari Atas 80N", undefined],
  ["Gantungan Baju Oval Lemari 1m", "PIPA GANTUNGAN"],
  ["Lampu LED Lemari Sensor", undefined],
  ["Lakban Bening 2 inch", "LAKBAN"],
  ["Lakban Kertas Masking 1 inch", undefined],
  ["Mata Bor Kayu 8mm", undefined],
  ["Mata Bor Engsel 35mm", "BOR ENGSEL"],
  ["Mata Gergaji Circular 7 inch", undefined],
  ["Mata Gergaji Potong HPL 10 inch", undefined],
  ["Cutter HPL Pisau Kait", "PISAU HPL"],
  ["Doorstop Pintu Stainless", undefined],
] as const)
  tambah("AKS", n, "Aksesoris", { toqoo: tq });

// A few store-2 copies (same names, other store) to test the badge / duplicates.
tambah("PLY", "Plywood 9mm Meranti", "Plywood", { ukuran: "1220x2440", tebal: "9", toko: T2 });
tambah("HPL", "HPL TK 001 S Putih Doff 0,8mm", "HPL", { ukuran: "1220x2440", tebal: "0,8", toko: T2 });
// One inactive item.
const nonaktif = tambah("LEM", "Lem Kuning Lama (Tidak Dijual)", "Lem");
items.find((x) => x.kode === nonaktif)!.aktif = false;

export const KATALOG_TOKO: readonly ItemToko[] = items;
export const TOKO_CV_UJI = CV;
export const TOKO_2_UJI = T2;
