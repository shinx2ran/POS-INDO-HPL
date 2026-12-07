// The operation allowlist lint (spec 7.2, 7.4, 10.4) over every .gql file of the connector, plus
// deliberately bad fixtures that must fail. It needs no emulator (it parses the files), but lives with
// the emulator tests as 10.4 places it.
// Milestone 1b has no 8.2 catalogue or report reads yet: the KatalogKasir field count, the 8.1 (b)
// deny-list and the PersetujuanMenunggu filter checks come with those queries.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AKAR } from "../../tools/lib/koneksi.mjs";
import { KLAIM, bacaOperasi, periksaOperasi } from "./operasi-lint.ts";

const FOLDER = path.join(AKAR, "dataconnect", "connector");
const BERKAS = fs.readdirSync(FOLDER).filter((f) => f.endsWith(".gql")).sort()
  .map((nama) => ({ nama, teks: fs.readFileSync(path.join(FOLDER, nama), "utf8") }));
const AUTH = `@auth(expr: "${KLAIM}")`;

describe("the connector's operations", () => {
  it("pass the allowlist lint", () => {
    expect(periksaOperasi(BERKAS)).toEqual([]);
  });
  it("are the operations of 7.1, 7.2, 7.4 and SiapaSaya, in their files", () => {
    const ops = bacaOperasi(BERKAS).map((o) => `${o.berkas}:${o.nama}`).sort();
    expect(ops).toEqual(["aksi.gql:AjukanAksi", "aksi.gql:AksiLangsung", "aksi.gql:AksiLangsungDml", "aksi.gql:JawabanAksi",
      "baca.gql:SiapaSaya", "server.gql:AjukanAksiServer", "server.gql:AksiLangsungServer", "server.gql:AmbilHashPin"]);
  });
});

describe("bad fixtures fail", () => {
  const satu = (teks: string, nama = "aksi.gql") => periksaOperasi([{ nama, teks }]);
  it("a $pemanggil variable feeding uidPemanggil and a jalur variable", () => {
    const s = satu(`mutation Jahat($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!, $pemanggil: String!, $jalur: String!)
      ${AUTH} { permintaanAksi_insert(data: { aksi: $aksi, tokoId: $toko, kunci: $kunci, muatan: $muatan, uidPemanggil: $pemanggil, jalur: $jalur }) }`);
    expect(s).toEqual(expect.arrayContaining([
      "Jahat: variable $pemanggil outside server.gql NO_ACCESS",
      "Jahat: variable $jalur outside server.gql NO_ACCESS",
      "Jahat: permintaanAksi_insert: key uidPemanggil fed by $pemanggil",
      "Jahat: permintaanAksi_insert: key jalur fed by $jalur",
      "Jahat: permintaanAksi_insert: writes a request slip outside the allowlist",
    ]));
  });
  it("AjukanAksi with jalur S, or in another file", () => {
    const op = (j: string) => `mutation AjukanAksi($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!) ${AUTH} {
      permintaanAksi_insert(data: { aksi: $aksi, tokoId: $toko, kunci: $kunci, muatan: $muatan, uidPemanggil_expr: "auth.uid", jalur: "${j}" }) }`;
    expect(satu(op("B"))).toEqual([]);
    expect(satu(op("S"))).toEqual(["AjukanAksi: permintaanAksi_insert: writes a request slip outside the allowlist"]);
    expect(satu(op("B"), "baca.gql")).toEqual(["AjukanAksi: permintaanAksi_insert: writes a request slip outside the allowlist"]);
  });
  it("AksiLangsung with the uid from a variable, or jalankan_aksi elsewhere", () => {
    expect(satu(`mutation AksiLangsung($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!, $siapa: String!) ${AUTH} {
      hasil: _executeReturningFirst(sql: "SELECT jalankan_aksi($1::text, $2::text, $3::uuid, $4::uuid, $5::jsonb) AS jawaban",
        params: [$aksi, $siapa, $toko, $kunci, $muatan]) }`)).toEqual(["AksiLangsung: jalankan_aksi: the uid param is not {_expr: \"auth.uid\"}"]);
    expect(satu(`mutation Lain($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!) ${AUTH} {
      hasil: _executeReturningFirst(sql: "SELECT jalankan_aksi($1::text, $2::text, $3::uuid, $4::uuid, $5::jsonb) AS jawaban",
        params: [$aksi, { _expr: "auth.uid" }, $toko, $kunci, $muatan]) }`)).toEqual([
      "Lain: _executeReturningFirst: native SQL outside the allowlist", "Lain: jalankan_aksi outside AksiLangsung"]);
  });
  it("AksiLangsungDml with jalur S or a uid variable", () => {
    const dml = (jalur: string, uid: string) => `mutation AksiLangsungDml($aksi: String!, $toko: UUID!, $kunci: UUID!, $muatan: Any!, $u: String) ${AUTH} {
      hasil: _executeReturningFirst(sql: "INSERT INTO permintaan_aksi (id, kunci, toko_id, aksi, muatan, uid_pemanggil, jalur, dibuat_pada) VALUES (gen_random_uuid(), $3::uuid, $2::uuid, $1::text, $4::jsonb, $5::text, ${jalur}, now()) RETURNING jawaban"
        params: [$aksi, $toko, $kunci, $muatan, ${uid}]) }`;
    expect(satu(dml("'S'", `{ _expr: "auth.uid" }`))).toContain("AksiLangsungDml: native slip: jalur is not the literal 'B'");
    expect(satu(dml("'B'", "$u"))).toContain("AksiLangsungDml: native slip: uid_pemanggil is not {_expr: \"auth.uid\"}");
  });
  it("level: USER, no @auth, a server operation outside NO_ACCESS, names that belong to no client operation", () => {
    expect(satu(`query A @auth(level: USER) { pengguna(key: { uid_expr: "auth.uid" }) { uid } }`))
      .toEqual(["A: @auth is not the pos_anggota claim expression"]);
    expect(satu(`query B { pengguna(key: { uid_expr: "auth.uid" }) { uid } }`)).toEqual(["B: @auth is not the pos_anggota claim expression"]);
    expect(satu(`mutation C($uid: String!) ${AUTH} { hasil: _executeReturningFirst(sql: "SELECT jalankan_aksi_server($1::text)", params: [$uid]) }`, "server.gql"))
      .toEqual(expect.arrayContaining(["C: a server.gql operation without @auth(level: NO_ACCESS)",
        "C: mentions jalankan_aksi_server without NO_ACCESS", "C: jalankan_aksi_server outside AksiLangsungServer"]));
    expect(satu(`query D @auth(level: NO_ACCESS) { x: _selectFirst(sql: "SELECT _jalankan_aksi_pada(now())", params: []) }`, "server.gql"))
      .toEqual(["D: mentions _jalankan_aksi_pada"]);
    expect(satu(`query E ${AUTH} { x: _selectFirst(sql: "SELECT pin_hash FROM rahasia_pengguna", params: []) }`))
      .toEqual(expect.arrayContaining(["E: mentions rahasia_pengguna without NO_ACCESS", "E: _selectFirst: native SQL outside the allowlist"]));
  });
  it("a list field without limit; a pengguna key fed by a variable", () => {
    expect(satu(`query F($t: UUID!) ${AUTH} { permintaanAksis(where: { tokoId: { eq: $t } }) { id } }`))
      .toEqual(["F: permintaanAksis: a list field without limit"]);
    expect(satu(`query G($p: String!) ${AUTH} { pengguna(key: { uid: $p }) { uid } }`))
      .toEqual(["G: pengguna: key uid fed by $p"]);
  });
});
