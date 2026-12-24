// The operation allowlist lint (spec 7.2, 7.4): parses every .gql operation and lists each rule broken.
// Used by operasi.test.ts on dataconnect/connector/*.gql and on deliberately bad fixtures.
import {
  type ArgumentNode,
  type DirectiveNode,
  type FieldNode,
  Kind,
  type OperationDefinitionNode,
  type SelectionSetNode,
  type ValueNode,
  parse,
  print,
} from "graphql";

export const KLAIM = "has(auth.token.pos_anggota) && auth.token.pos_anggota == true";
/** Native SQL fields (7.2). Generated fields such as permintaanAksi_insert are not in this list. */
const NATIVE = new Set(["_execute", "_executeReturning", "_executeReturningFirst", "_select", "_selectFirst",
  "_insert", "_upsert", "_update", "_delete"]);
/** Client operations allowed to use native SQL (7.2), besides server.gql under NO_ACCESS. The 8.2 reads that
 *  use native SQL join this list with their screens; milestone 1b has none. */
export const NATIVE_BOLEH = new Set(["AksiLangsung", "AksiLangsungDml"]);
/** Object keys that carry a caller identity or a route: never fed by a variable outside server.gql NO_ACCESS. */
const KUNCI_IDENTITAS = new Set(["uidPemanggil", "jalur", "uid", "penggunaUid", "pengguna", "diubahOleh", "dibuatOleh"]);
const NAMA_TERLARANG_KLIEN = ["putuskan_persetujuan", "simpan_pengguna", "jalankan_aksi_server", "rahasia_pengguna",
  "_proses_aksi", "pasang_awal", "kunci_urut"];   // [rev 3.56] kunci_urut: the lock counters (2.3.57), also as _kunci_urut
const NAMA_TERLARANG = ["_jalankan_aksi_pada", "jalankan_aksi_pipa"];
/** [rev 3] The keyed hashes of a count link and its devices (7.6): no operation selects them, and only server.gql
 *  NO_ACCESS may filter on one (CariTautan). */
const KOLOM_HASH = new Set(["kodeHash", "perangkatHash", "perangkatKirimHash"]);

export interface Berkas {
  nama: string;
  teks: string;
}

interface Operasi {
  berkas: string;
  nama: string;
  node: OperationDefinitionNode;
  noAccess: boolean;
  expr: string | null;
}

const arg = (args: readonly ArgumentNode[] | undefined, nama: string) => args?.find((a) => a.name.value === nama)?.value;
const teks = (v: ValueNode | undefined) => (v?.kind === Kind.STRING || v?.kind === Kind.ENUM ? v.value : null);
const objek = (v: ValueNode | undefined): Map<string, ValueNode> =>
  new Map(v?.kind === Kind.OBJECT ? v.fields.map((f) => [f.name.value, f.value]) : []);
/** A value is {_expr: "auth.uid"}. */
const dariAuthUid = (v: ValueNode | undefined) => teks(objek(v).get("_expr")) === "auth.uid";

function semuaField(ss: SelectionSetNode | undefined, keluar: FieldNode[] = []): FieldNode[] {
  for (const s of ss?.selections ?? []) {
    if (s.kind === Kind.FIELD) {
      keluar.push(s);
      semuaField(s.selectionSet, keluar);
    } else if (s.kind === Kind.INLINE_FRAGMENT) semuaField(s.selectionSet, keluar);
  }
  return keluar;
}

/** Every (key, value) of the object arguments of a field, at any depth. */
function semuaKunci(v: ValueNode, keluar: [string, ValueNode][] = []): [string, ValueNode][] {
  if (v.kind === Kind.OBJECT) for (const f of v.fields) {
    keluar.push([f.name.value, f.value]);
    semuaKunci(f.value, keluar);
  } else if (v.kind === Kind.LIST) for (const x of v.values) semuaKunci(x, keluar);
  return keluar;
}

/** Splits at commas outside parentheses and quotes. */
function pisah(s: string): string[] {
  const hasil: string[] = [];
  let dalam = 0, kutip = false, awal = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "'") kutip = !kutip;
    else if (!kutip && c === "(") dalam++;
    else if (!kutip && c === ")") dalam--;
    else if (!kutip && dalam === 0 && c === ",") {
      hasil.push(s.slice(awal, i).trim());
      awal = i + 1;
    }
  }
  hasil.push(s.slice(awal).trim());
  return hasil;
}

/** The param a "$n" or "$n::type" expression refers to. */
function paramDari(ekspresi: string | undefined, params: ValueNode | undefined): ValueNode | undefined {
  const m = ekspresi?.match(/^\$(\d+)(::\w+)?$/);
  if (!m || params?.kind !== Kind.LIST) return undefined;
  return params.values[Number(m[1]) - 1];
}

export function bacaOperasi(daftar: Berkas[]): Operasi[] {
  const hasil: Operasi[] = [];
  for (const b of daftar) {
    for (const d of parse(b.teks).definitions) {
      if (d.kind !== Kind.OPERATION_DEFINITION) continue;
      const auth = d.directives?.find((x: DirectiveNode) => x.name.value === "auth");
      hasil.push({ berkas: b.nama, nama: d.name?.value ?? "(tanpa nama)", node: d,
        noAccess: teks(arg(auth?.arguments, "level")) === "NO_ACCESS", expr: teks(arg(auth?.arguments, "expr")) });
    }
  }
  return hasil;
}

/** Every broken rule, as "<operation>: <rule>". Empty when the operations pass. */
export function periksaOperasi(daftar: Berkas[]): string[] {
  const salah: string[] = [];
  for (const op of bacaOperasi(daftar)) {
    const t = (pesan: string) => salah.push(`${op.nama}: ${pesan}`);
    const server = op.berkas === "server.gql" && op.noAccess;
    const sumber = print(op.node);
    const field = semuaField(op.node.selectionSet);

    // @auth: the claim expression on every client operation; server.gql only NO_ACCESS
    if (!op.noAccess && op.expr !== KLAIM) t("@auth is not the pos_anggota claim expression");
    if (op.berkas === "server.gql" && !op.noAccess) t("a server.gql operation without @auth(level: NO_ACCESS)");

    // names that never appear in a client operation, and names that appear in none
    for (const n of NAMA_TERLARANG) if (new RegExp(`\\b${n}\\b`).test(sumber)) t(`mentions ${n}`);
    if (!op.noAccess) for (const n of NAMA_TERLARANG_KLIEN) if (new RegExp(`\\b${n}\\b`).test(sumber)) t(`mentions ${n} without NO_ACCESS`);

    // variables carrying an identity or a route
    if (!server) {
      for (const v of op.node.variableDefinitions ?? []) {
        if (/uid|pemanggil|jalur|pengguna/i.test(v.variable.name.value)) t(`variable $${v.variable.name.value} outside server.gql NO_ACCESS`);
      }
    }

    for (const f of field) {
      const nama = f.name.value;
      if (KOLOM_HASH.has(nama)) t(`selects ${nama}`);
      if (!server) {
        for (const a of f.arguments ?? []) for (const [k] of semuaKunci(a.value)) if (KOLOM_HASH.has(k)) t(`${nama}: filters on ${k} outside server.gql NO_ACCESS`);
      }
      // keys fed by a variable
      if (!server) {
        for (const a of f.arguments ?? []) {
          for (const [k, v] of semuaKunci(a.value)) {
            if (KUNCI_IDENTITAS.has(k) && v.kind === Kind.VARIABLE) t(`${nama}: key ${k} fed by $${v.name.value}`);
          }
        }
      }
      // every list field has a limit
      if (f.selectionSet && /(s|s_on_\w+)$/.test(nama) && !NATIVE.has(nama) && !arg(f.arguments, "limit")) {
        t(`${nama}: a list field without limit`);
      }
      // native SQL only where allowed
      if (NATIVE.has(nama) && !server && !NATIVE_BOLEH.has(op.nama)) t(`${nama}: native SQL outside the allowlist`);
      const sql = teks(arg(f.arguments, "sql"));
      const params = arg(f.arguments, "params");
      if (sql) {
        // jalankan_aksi: AksiLangsung only, its uid param from auth.uid
        const panggil = sql.match(/\bjalankan_aksi\s*\(([^)]*)\)/);
        if (panggil) {
          if (op.nama !== "AksiLangsung") t("jalankan_aksi outside AksiLangsung");
          if (!dariAuthUid(paramDari(pisah(panggil[1]!)[1], params))) t("jalankan_aksi: the uid param is not {_expr: \"auth.uid\"}");
        }
        if (/\bjalankan_aksi_server\b/.test(sql) && !(op.nama === "AksiLangsungServer" && server)) t("jalankan_aksi_server outside AksiLangsungServer");
        // a native slip insert: AksiLangsungDml only, jalur 'B', uid from auth.uid
        const sisip = sql.match(/INSERT\s+INTO\s+(?:public\.)?permintaan_aksi\s*\(([^)]*)\)\s*VALUES\s*\((.*)\)\s*(RETURNING|$)/is);
        if (/INSERT\s+INTO\s+(public\.)?permintaan_aksi/i.test(sql)) {
          if (op.nama !== "AksiLangsungDml") t("a native insert into permintaan_aksi outside AksiLangsungDml");
          if (!sisip) t("a native insert into permintaan_aksi the lint cannot read");
          else {
            const kolom = pisah(sisip[1]!).map((x) => x.toLowerCase());
            const nilai = pisah(sisip[2]!);
            const di = (k: string) => nilai[kolom.indexOf(k)];
            if (di("jalur") !== "'B'") t("native slip: jalur is not the literal 'B'");
            if (!dariAuthUid(paramDari(di("uid_pemanggil"), params))) t("native slip: uid_pemanggil is not {_expr: \"auth.uid\"}");
          }
        }
      }
      // a generated slip insert: AjukanAksi (B, auth.uid), AjukanAksiServer (S), BuatTautanServer (S,
      // buat_tautan_hitung), AjukanAksiTautan (H), the last three in server.gql under NO_ACCESS
      if (/^permintaanAksi_(insert|insertMany|upsert|upsertMany|update|updateMany)$/.test(nama)) {
        const data = objek(arg(f.arguments, "data"));
        const jalur = teks(data.get("jalur"));
        const aksi = teks(data.get("aksi"));
        const boleh =
          (op.nama === "AjukanAksi" && op.berkas === "aksi.gql" && nama === "permintaanAksi_insert" && jalur === "B"
            && teks(data.get("uidPemanggil_expr")) === "auth.uid" && !data.has("uidPemanggil"))
          || (server && nama === "permintaanAksi_insert" && op.nama === "AjukanAksiServer" && jalur === "S")
          || (server && nama === "permintaanAksi_insert" && op.nama === "BuatTautanServer" && jalur === "S" && aksi === "buat_tautan_hitung")
          || (server && nama === "permintaanAksi_insert" && op.nama === "AjukanAksiTautan" && jalur === "H");
        if (!boleh) t(`${nama}: writes a request slip outside the allowlist`);
      }
    }
  }
  return salah;
}
