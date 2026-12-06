# Spike report: SQL Connect emulator on local PostgreSQL 16 (6 Dec 2026)

Everything below was run in this session. Scripts, SQL, project and logs are in
`/tmp/claude-0/s/762637706252/scratchpad/p1/spike/`. Evidence files are under `spike/logs/`.

**Setup:** firebase-tools 15.38.1 (from `scratchpad/proto`), SQL Connect emulator 3.4.29, Auth emulator, PostgreSQL 16.15 on 127.0.0.1:54329 with `log_statement=all` and `timezone=UTC`, Node 22.23.5, firebase 12.19.0 (@firebase/data-connect 0.7.4), firebase-admin 14.5.1, pg 8.23.1. Emulator started by `spike/start-emu.sh` with `FIREBASE_DATACONNECT_POSTGRESQL_STRING=postgresql://postgres@127.0.0.1:54329/posdb?sslmode=disable`. `dataconnect.yaml` has `schemaValidation: "COMPATIBLE"` directly under `postgresql:`.

**Change from the brief: where the PG data lives.** The sandbox resets `/tmp/claude-0` to mode 700 before each command, so the `postgres` OS user cannot reach the scratchpad. The first cluster in `spike/pgdata` crashed at its first checkpoint (`PANIC: could not open file ".../pgdata/global/pg_control": Permission denied`). I moved it to `/var/lib/postgresql/16/p1-spike-pgdata`, the postgres user's home. `spike/pgdata` is now a symlink to that folder. I tried a bind mount and the permission system refused it. A copy of the server log is in `spike/logs/pg16-server.log.gz`. Both the emulator and PostgreSQL are stopped.
Start command:
```
runuser -u postgres -- /usr/lib/postgresql/16/bin/pg_ctl -D /var/lib/postgresql/16/p1-spike-pgdata -l /var/lib/postgresql/16/p1-spike-pgdata/server.log \
  -o "-p 54329 -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c timezone=UTC -c log_timezone=UTC -c log_statement=all -c max_connections=100" start
```

## Summary

| Q | Verdict | One line |
|---|---|---|
| Q1 | **PARTLY** | Tables are created in PG16. With COMPATIBLE, extra tables, extra columns, triggers, functions and non-unique indexes survive. **But on every emulator start or schema reload, hand-written CHECK and UNIQUE constraints on managed tables are DROPPED, and a hand-changed FK is reset to CASCADE.** |
| Q2 | **WORKS** (one caveat) | `Float @col(dataType: "numeric(14,3)")` gives a `numeric(14,3)` column, an exact sum in the DB, and a JSON number on the wire. The value is written through `::double precision`. `String` + numeric compiles but every insert fails. |
| Q3 | **WORKS** (emulator only) | All the call forms work: SELECT fn, INSERT…SELECT fn…RETURNING, `_execute` SELECT fn, and `$4::jsonb` from a String or an Any variable. A RAISE rolls back the whole `@transaction`. An `{ok:false}` answer commits. |
| Q4 | **WORKS** | Generated insert into the request table, with `uid_expr: "auth.uid"`. A BEFORE INSERT trigger runs the routine. A nested `query { … kunci_expr: "response…" }` returns the answer **in the same request**. A retry with the same key gets `ALREADY_EXISTS`; the device then reads its own row. |
| Q5 | **WORKS** | The emulator accepts any token without checking the signature. `@auth(expr)` works with `auth.token` claims. Store-scoped reads work through a `@check` on the membership row, a relational filter, native SQL joined on `auth.uid`, or a claim list (UUIDs written without dashes). |
| Q6 | **WORKS** | 30 connections, 150 and 300 calls: numbers distinct and gap-free, stock identities hold, FIFO kept, 0 deadlocks. A control run proves the harness does detect deadlocks: 126 of 150 calls deadlocked when locks were taken in cart order. |
| Q7 | **WORKS** | The inner `BEGIN … EXCEPTION` undoes the partial work, and the `daftar_galat` row persists through route A and through route B's trigger. |
| Q8 | **WORKS** | `(now() AT TIME ZONE 'Asia/Jakarta')::date` is correct through the emulator and in PG16. The session TimeZone is UTC. `@default(sql: …)` with the WIB date works. A few pitfalls are listed under Q8. |

---

## Q1. Tables, naming, and what survives a restart — PARTLY

**Tables are created in the external PG16.** On the first start, the emulator's `dataconnect-debug.log` showed `Running migration SQL: Step 1: CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`, then 26 CREATE TABLE and CREATE INDEX steps. The same statements appear in the PG log. (`logs/dc-debug-01-first-start.log`)

**Generated names and types** (excerpts from the migration log):
```
CREATE TABLE "public"."keanggotaan_toko" ("pengguna_uid" text NOT NULL, "toko_id" uuid NOT NULL, "aktif" boolean NOT NULL DEFAULT true, "peran" text NOT NULL,
  PRIMARY KEY ("pengguna_uid", "toko_id"),
  CONSTRAINT "keanggotaan_toko_pengguna_uid_fkey" FOREIGN KEY ("pengguna_uid") REFERENCES "public"."pengguna" ("uid") ON DELETE CASCADE, ...)
CREATE INDEX "keanggotaan_toko_penggunaUid_idx" ON "public"."keanggotaan_toko" ("pengguna_uid")
CREATE TABLE "public"."barang" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "toko_id" uuid NOT NULL, ..., "stok" numeric(14,3) NOT NULL DEFAULT 0::double precision, PRIMARY KEY ("id"), CONSTRAINT "barang_toko_id_fkey" ... ON DELETE CASCADE)
CREATE TABLE "public"."mutasi_stok" (... "lapisan_id" uuid NULL, ... CONSTRAINT "mutasi_stok_lapisan_id_fkey" FOREIGN KEY ("lapisan_id") REFERENCES "public"."lapisan_stok" ("id") ON DELETE SET NULL ...)
CREATE TABLE "public"."permintaan_aksi" ("kunci" uuid NOT NULL, "toko_id" uuid NOT NULL, "aksi" text NOT NULL, "dibuat_pada" timestamptz NOT NULL, "jawaban" jsonb NULL, "muatan" jsonb NOT NULL, "uid" text NOT NULL, PRIMARY KEY ("kunci"), ...)
CREATE UNIQUE INDEX "toko_kode_uidx" ON "public"."toko" ("kode")
CREATE UNIQUE INDEX "nota_tokoId_kunci_uidx" ON "public"."nota" ("toko_id", "kunci")      -- from @unique(fields: ["toko","kunci"])
```
- Table names: snake_case of the type (`KeanggotaanToko` → `keanggotaan_toko`). Column names: snake_case of the field (`qtySisa` → `qty_sisa`).
- A reference becomes `<field>_<key of target>`: `toko: Toko!` → `toko_id`; `pengguna: Pengguna!` (where Pengguna has `key: "uid"`) → `pengguna_uid`.
- A required reference gets `ON DELETE CASCADE`; an optional one gets `ON DELETE SET NULL`. Every FK column gets an index named in camelCase, for example `"barang_tokoId_idx"`. Hand-written SQL must quote those names.
- The primary key is an unnamed `PRIMARY KEY (...)`, so PostgreSQL names it `<table>_pkey`. Composite keys made of references work, for example `@table(key: ["pengguna","toko"])` and `@table(key: ["toko","tanggal"])`.
- Type mapping: String → text, Int → integer, Int64 → bigint, Any → jsonb, Timestamp → timestamptz, Date → date, UUID → uuid with default `uuid_generate_v4()`.
- **`@default(expr: "request.time")` and `@default(expr: "auth.uid")` create no SQL DEFAULT.** SQL Connect fills them at insert time. A routine that inserts into such a table must supply those columns itself. Use `@default(sql: "now()")` for columns that routines also write.

**What survives a restart or reload (COMPATIBLE correctly placed).** I compared catalog snapshots taken before and after each restart. Files: `logs/snapshot*-*.txt` and `logs/dc-debug-0[2-4]*.log`.
- Restart with the schema unchanged:
  ```
  Running migration SQL:
  Step 1: ALTER TABLE "public"."keanggotaan_toko" DROP CONSTRAINT "keanggotaan_peran_valid"
  Step 2: ALTER TABLE "public"."lapisan_stok" DROP CONSTRAINT "lapisan_stok_sisa_valid"
  Step 3: DROP INDEX "public"."nota_toko_kunci_uidx"
  Step 4: ALTER TABLE "public"."nota_baris" DROP CONSTRAINT "nota_baris_qty_positif"
  ```
- Hot reload after adding one field to `Barang`, with more hand-made variants in place:
  ```
  Step 1: ALTER TABLE "public"."barang" DROP CONSTRAINT "barang_kode_tidak_kosong", ADD COLUMN "kode_djp" text NULL     -- a NOT VALID CHECK, dropped too
  Step 5: ALTER TABLE "public"."nota" DROP CONSTRAINT "nota_toko_kunci_key"                                             -- a hand-made UNIQUE constraint
  Step 6: ALTER TABLE "public"."nota_baris" DROP CONSTRAINT "nota_baris_qty_positif", DROP CONSTRAINT "nota_baris_nota_id_fkey",
          ADD CONSTRAINT "nota_baris_nota_id_fkey" FOREIGN KEY ("nota_id") REFERENCES "public"."nota" ("id") ON DELETE CASCADE  -- my RESTRICT reset to CASCADE
  ```

| Hand-written object | Survives? |
|---|---|
| Extra tables (`rahasia_pengguna`, `jejak_aksi`), including their own CHECK constraints | yes |
| Extra column on a managed table (`nota.catatan_db`); a column whose field was removed from schema.gql (`uji_qty.qty_teks`) | yes |
| Functions; normal triggers (BEFORE/AFTER, row and TRUNCATE); constraint triggers | yes |
| Non-unique indexes, partial or plain (`lapisan_stok_fifo_idx`, `nota_tanggal_idx`) | yes |
| CHECK constraint on a managed table (valid or NOT VALID) | **dropped** |
| UNIQUE constraint or unique index on a managed table | **dropped** (declare it with `@unique(fields: [...])` in schema.gql instead) |
| FK on a managed table changed by hand (CASCADE → RESTRICT) | **reset to CASCADE** |

- **Final state (rules v2: triggers instead of CHECKs, `@unique` in schema.gql).** Restarting twice gave `FINAL SNAPSHOT IDENTICAL` and no "Running migration" line at all (`logs/snapshot3-7…`, `logs/snapshot3-8…`).
- **Contrast run** on a separate database (`spike/contrast.sh`, `logs/q1-contrast-strict-misplaced-compat.txt`):
  - With `STRICT`, and also with the key **misplaced under `cloudSql:`**, the emulator dropped everything extra: `ALTER TABLE "public"."toko" DROP CONSTRAINT "toko_cek", DROP COLUMN "kolom_tangan"` and `DROP TABLE "public"."ekstra"`.
  - With COMPATIBLE in the right place, it only ran `DROP CONSTRAINT "toko_cek"`.

**What to do:**
1. Write row rules on managed tables as BEFORE triggers. `sql/001_aturan.sql` v2 does this with `cek_baris()`. I checked that they refuse bad writes (`logs/q1-rules-functional-2.txt`): `CEK_GAGAL: nota_baris.qty harus > 0` and `HANYA_TAMBAH: DELETE pada tabel nota ditolak`. A cascaded `DELETE FROM toko` is also refused by the append-only trigger on `nota`.
2. Declare uniqueness in schema.gql with `@unique(fields: [...])`.
3. Re-apply the numbered SQL files after every migrate, and add a CI snapshot test like `sql/snapshot3.sql`.
4. **Trial week:** check whether `firebase dataconnect:sql:diff` / `sql:migrate` against Cloud SQL also proposes `DROP CONSTRAINT` for hand-made CHECKs. Not tested here; my guess is that it uses the same engine.

## Q2. Exact decimal quantity — WORKS (one caveat)

```graphql
qty: Float! @col(dataType: "numeric(14,3)")      # column: "qty" numeric(14,3) NOT NULL
```

What `node t_q2_qty.mjs` showed (`logs/q2-qty.txt`):
- **Insert.** The emulator binds `$2 ::double precision` and PostgreSQL rounds into `numeric(14,3)`:
  - 0.1 → `0.100`, 2.675 → `2.675`, 1.0005 → `1.001`, 1/3 → `0.333`
  - 12345678901.123 → `12345678901.123`, 99999999999.999 → `99999999999.999`
  - 100000000000 → `"numeric value out of range"`, code `OUT_OF_RANGE`
  - the string "2.5" → `$qty is invalid Float`
- **Storage is exact.** `SELECT sum(qty)` over 0.1 and 0.2 gives `0.300`.
- **What the client receives** is a JSON number: `"qty":1.5`, `"qty":0.1`, `"qty":99999999999.999`.
  - The generated read is `jsonb_build_object('qty', "qty")`, so the DB returns the exact decimal and the server re-encodes it as a float64.
  - The generated aggregate `qty_sum` is `SUM("qty")` in SQL and arrived as `112345678906.931`.
  - Native SQL returns `"qty":1.5`; add `qty::text` to get `"1.500"`.
  - The trip through float64 is safe up to 15 significant digits, and numeric(14,3) has at most 14.
- **Alternative tried: `String @col(dataType: "numeric(14,3)")`.** It compiles, and the migration added a `numeric(14,3)` column. Every insert fails: `column "qty_teks" is of type numeric but expression is of type text` (42804). **DOES NOT WORK** (`logs/q2b-teks.txt`).
- **Recommendation:**
  - Keep `Float + numeric(14,3)` for reading.
  - Write every quantity through the routines, with the quantity as text in the jsonb payload: `(e->>'qty')::numeric` is exact. The 60-line test sent `"0.05"` strings.
  - The other alternative, `Int64` in thousandths, was not tested.
- **Side finding:** generated list queries add `LIMIT 100` by themselves (`... ORDER BY "label" ASC LIMIT 100`).

## Q3. Route A: native SQL calling the routine — WORKS (on the emulator)

Routine shape (`sql/002_rutin.sql`):
- `simpan_nota(p_uid text, p_toko uuid, p_kunci uuid, p_muatan jsonb) RETURNS jsonb` raises on a refusal.
- `jalankan_aksi(p_uid, p_toko, p_aksi, p_kunci, p_muatan) RETURNS jsonb` is a wrapper that never raises for a refusal (see Q7).
- The membership and role check, the idempotency on `(toko_id, kunci)`, the counter row and the FIFO all sit inside `simpan_nota`.

```graphql
mutation A1_SelectString($toko: UUID!, $kunci: UUID!, $muatan: String!) @auth(level: USER) @transaction {
  hasil: _executeReturningFirst(
    sql: "SELECT jalankan_aksi($1::text, $2::uuid, 'simpan_nota', $3::uuid, $4::jsonb) AS jawaban"
    params: [{ _expr: "auth.uid" }, $toko, $kunci, $muatan]
  )
}
```

Results (`node t_q3_routeA.mjs`, `logs/q3-routeA.txt`):

| Form | Result |
|---|---|
| A1 `_executeReturningFirst` "SELECT fn(..., $4::jsonb)", `$muatan: String!` (web SDK) | `{"hasil":{"jawaban":{"nomor":"INV-261206-001",...,"ok":true,"total_rp":"1800000"}}}`; the payload held `Pak "Budi" O'Neil; DROP TABLE nota; -- \ backslash` and saved fine |
| A1 again with the same `kunci` | `"ulang":true`, same nomor, no new rows |
| A2 same SQL, `$muatan: Any!` (a JSON object), **60 lines** | ok, `INV-261206-002`, 19 ms; bound as `$4 ::jsonb::jsonb` (the String form binds as `$4 ::text::jsonb`) |
| A3 `INSERT INTO jejak_aksi (...) SELECT $3::uuid, $1::text, 'simpan_nota', jalankan_aksi(...) RETURNING kunci, jawaban` | ok, returns both columns |
| A4 `_execute` "SELECT jalankan_aksi(...)" | `{"n":1}` (row count only); the nota was written |
| A5 `@transaction`: step 1 inserts a marker row, step 2 `simpan_nota` RAISEs | both fields null, `"message":"raise exception","code":"FAILED_PRECONDITION"`; the PG text `STOK_KURANG` appears only in `debugDetails`; marker row present? **0**; counter and stock unchanged |
| A5b the same **without** `@transaction` | marker row present? **1** (step 1 committed on its own) |
| A8 refusal through the wrapper | `{"jawaban":{"kode":"STOK_KURANG","ok":false,"pesan":"Stok tidak cukup, kurang 96.500"}}`, HTTP 200, no `errors`; the `daftar_galat` row persists |
| A9 non-member, A10 store-2 item on a store-1 nota | `BUKAN_ANGGOTA` / `BARANG_BUKAN_TOKO_INI` as `ok:false` |
| A11 broken JSON text | `"Invalid data"`, FAILED_PRECONDITION (22P02) |

**How the emulator executes these** (seen in the PG log):
- **One native field** is one autocommit statement: `WITH "cte_0" AS (SELECT jalankan_aksi(...) AS jawaban) SELECT row_to_json(...) LIMIT 1`.
- **Several native fields under `@transaction`** are merged into one SQL statement, `WITH "cte_0" AS (INSERT ...), "cte_1" AS (SELECT simpan_nota(...)) SELECT jsonb_build_object(...)`. All steps share one snapshot, and an error is reported on the first field's path.
- **When a later field binds `{ _expr: "response.a.kunci" }`**, the emulator instead runs `BEGIN READ WRITE; stmt1; stmt2; COMMIT`. Step b then saw step a's row (`{"b":{"terlihat":1}}`).
- **A generated insert followed by a native field** also works (A7).
- **A GraphQL `@check` in the same `@transaction` as the routine** (A13, `logs/q5b-check-mutation.txt`) is merged into the same statement. The routine runs first; the `@check` is evaluated on the result afterwards and causes a `ROLLBACK`. So `@check` vetoes the commit; it does not stop the routine from executing. The membership check inside the routine must stay.

**Build check:** the toolkit's `dataconnect-emulator-3.4.29 build --config_dir=proj/dataconnect` (works offline when `--project_id` is left out) accepted every native SQL form with no warning. Its only warnings were `INSECURE: ... lacks proper authorization based on "auth.uid"`, for operations that never mention `auth.uid`.

**Not proven: production.** Native SQL is Preview, and the hosted service may validate differently. Test A1, A2 and A3 on the real project in the trial week.

## Q4. Route B: the request table — WORKS, answer in the same request

```graphql
type PermintaanAksi @table(key: "kunci") {
  kunci: UUID!
  uid: String! @default(expr: "auth.uid")
  toko: Toko!
  aksi: String!
  muatan: Any!
  jawaban: Any
  dibuatPada: Timestamp! @default(expr: "request.time")
}

mutation B1_Kirim($kunci: UUID!, $toko: UUID!, $muatan: Any!) @auth(level: USER) @transaction {
  permintaanAksi_insert(data: { kunci: $kunci, tokoId: $toko, aksi: "simpan_nota", muatan: $muatan, uid_expr: "auth.uid" })
  query {
    permintaanAksi(key: { kunci_expr: "response.permintaanAksi_insert.kunci" }) { kunci uid jawaban dibuatPada }
  }
}

query B_JawabanSaya($kunci: UUID!) @auth(level: USER) {
  permintaanAksis(where: { kunci: { eq: $kunci }, uid: { eq_expr: "auth.uid" } }) { kunci aksi jawaban dibuatPada }
}
```
```sql
CREATE OR REPLACE FUNCTION permintaan_aksi_bi() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.dibuat_pada := now();
  NEW.jawaban := jalankan_aksi(NEW.uid, NEW.toko_id, NEW.aksi, NEW.kunci, NEW.muatan);
  RETURN NEW;
END $$;
CREATE TRIGGER permintaan_aksi_bi BEFORE INSERT ON permintaan_aksi FOR EACH ROW EXECUTE FUNCTION permintaan_aksi_bi();
```

Results (`node t_q4_routeB.mjs`, `logs/q4-routeB.txt`, `logs/q4b-uidexpr.txt`):
- **B1 through the web SDK:**
  ```
  {"permintaanAksi_insert":{"kunci":"9e1b…"},"query":{"permintaanAksi":{"jawaban":{"nomor":"INV-261206-005",...,"ok":true,...},"uid":"uid-kasir1"}}}
  ```
  - The answer comes back **in the same request**. The PG log shows `BEGIN READ WRITE; WITH … INSERT INTO "public"."permintaan_aksi" … ($5 ::text = uid); SELECT jsonb_build_object('permintaanAksi', …); COMMIT`.
  - The `uid_expr: "auth.uid"` form is verified too: `"uid":"uid-kasir1"`, `INV-261206-029`.
- **Use `uid_expr: "auth.uid"` explicitly.** With only `@default(expr: "auth.uid")`, the build check flags the operation `INSECURE: ... lacks proper authorization based on "auth.uid"`. With `uid_expr` the warning is gone (`logs/fdc-build-offline-2.json`).
- **Retry with the same `kunci`:**
  ```
  "message":"violates SQL unique constraint: permintaan_aksi_pkey","code":"ALREADY_EXISTS"
  ```
  The whole operation is rolled back, and no second nota is made. The device must then read the answer with `B_JawabanSaya` in a second call:
  - the same user gets the row with its answer;
  - **another user (pemilik) gets `[]`**.
- **Refusal:** the row gets `jawaban = {"ok":false,"kode":"STOK_KURANG",...}` in the same request. No nota, no counter change, and the `daftar_galat` row persists.
- **AFTER INSERT variant** (`sql/004_route_b_after.sql`): the trigger does `UPDATE … SET jawaban = jalankan_aksi(...)`, and the append-only trigger is `WHEN (pg_trigger_depth() = 0)`. It also works and returns the answer in the same request. A top-level UPDATE is still refused: `HANYA_TAMBAH: UPDATE pada tabel permintaan_aksi_after ditolak`. BEFORE INSERT is simpler.
- **Speed on the local emulator:** 10 sequential saves took 35 ms by route A and 42 ms by route B. This says nothing about latency over the shop's connection.

## Q5. Auth in the emulator — WORKS

Results (`node t_q5_auth.mjs`, `logs/q5-auth.txt`, `logs/q5c-claims.txt`):
- **ID tokens and signature checks:**
  - An Auth-emulator ID token has the header `{"alg":"none","typ":"JWT"}` and an empty signature.
  - The SQL Connect emulator accepted a **hand-made unsigned token** and also an **RS256 token with a garbage signature** (`{"saya":{"uid":"uid-pemilik"}}`). The emulator does not verify signatures, so it can never test token security.
  - With no token: HTTP 401 `unauthenticated: this operation requires a signed-in user`.
- **Three working ways for a test to act as a given uid:**
  1. Admin SDK against the Auth emulator: `createUser({uid, email, password})` and `setCustomUserClaims`. Then the web SDK runs `connectAuthEmulator` and `signInWithEmailAndPassword`, with `connectDataConnectEmulator(dc,'127.0.0.1',9399)`. The SDK sends the token in `X-Firebase-Auth-Token`. Helpers are in `spike/lib.mjs`. Auth-emulator users live in memory and must be re-created after each restart.
  2. A hand-made JWT, `{alg:none}` with `sub` and `user_id` = uid plus claims, in the header `X-Firebase-Auth-Token`.
  3. Admin SDK `getDataConnect({serviceId:'pos', location:'asia-southeast2', connector:'kasir'}).executeQuery('SiapaSaya', undefined, {impersonate:{authClaims:{sub:'uid-kasir1'}}})` with `DATA_CONNECT_EMULATOR_HOST=127.0.0.1:9399` gave `{"saya":{"uid":"uid-kasir1"}}`.
- **Claims in `@auth(expr)`:** `@auth(expr: "auth.token.peran == 'PEMILIK'")` let the owner in (`{"tokos":[{"kode":"INV"},{"kode":"TK2"}]}`) and refused the kasir with HTTP 403. The SDK surfaced that as `DataConnectError code=other: unauthorized`, not `partial-error`.
  - CEL pitfalls: `auth.uid != nil` → `undeclared reference to 'nil'`; `auth.uid != null` → `no matching overload`. Use `has(auth.token.x)`. An invalid expression is only reported at request time.
- **`@auth` cannot look up the database.** Four patterns that do scope by store, all run:
  ```graphql
  # (1) explicit refusal: membership row + @check; later fields are aborted
  query BarangToko_Check($toko: UUID!) @auth(level: USER) {
    anggota: keanggotaanToko(key: { penggunaUid_expr: "auth.uid", tokoId: $toko })
      @check(expr: "this != null", message: "BUKAN_ANGGOTA") @redact { peran }
    barangs(where: { tokoId: { eq: $toko } }, orderBy: { kode: ASC }) { kode nama stok }
  }
  # (2) silent scoping: relational filter (non-member gets [])
  query BarangToko_Filter($toko: UUID!) @auth(level: USER) {
    barangs(where: { tokoId: { eq: $toko }, toko: { keanggotaanTokos_on_toko: { exist: { penggunaUid: { eq_expr: "auth.uid" }, aktif: { eq: true } } } } }) { kode nama stok }
  }
  # (3) native SQL join on the server-side uid
  query BarangToko_Native($toko: UUID!) @auth(level: USER) {
    rows: _select(sql: "SELECT b.kode, b.nama, b.stok::text AS stok FROM barang b JOIN keanggotaan_toko k ON k.toko_id = b.toko_id AND k.aktif WHERE k.pengguna_uid = $1 AND b.toko_id = $2::uuid ORDER BY b.kode",
                  params: [{ _expr: "auth.uid" }, $toko])
  }
  # (4) claim list, no DB lookup (the claim must hold the UUID WITHOUT dashes)
  query BarangToko_Claim($toko: UUID!) @auth(expr: "has(auth.token.toko) && vars.toko in auth.token.toko") { ... }
  ```
  - Kasir1 on TOKO1 (a member): (1), (2) and (3) return HPL-001 and LEM-01.
  - Kasir1 on TOKO2 (not a member):
    - (1) gives `"BUKAN_ANGGOTA (aborted)"`, `PERMISSION_DENIED`, and `barangs` aborted;
    - (2) returns `{"barangs":[]}`;
    - (3) returns `{"rows":[]}`.
  - Pattern (4):
    - claim `["11111111-1111-…"]` with dashes: **403** even for its own store;
    - claim `["1111…1111"]` without dashes: **200**;
    - another store: 403.
    - UUID variables are normalised to 32 hex characters inside CEL.
  - The same `@check` pattern inside a `@transaction` mutation is A13 under Q3: it rolls back after the fact.

## Q6. Concurrency on plain PG16 (node + pg, 30 connections) — WORKS

Locking order inside `simpan_nota`:
1. Lock the items in id order: `PERFORM 1 FROM barang WHERE id IN (...) ORDER BY id FOR UPDATE`.
2. Take the number from the counter row:
   ```sql
   INSERT INTO penghitung_nota AS c (toko_id, tanggal, terakhir) VALUES (p_toko, v_tgl, 1)
   ON CONFLICT (toko_id, tanggal) DO UPDATE SET terakhir = c.terakhir + 1 RETURNING terakhir INTO v_no;
   ```
3. Per line, lock the layers with `SELECT … FROM lapisan_stok WHERE barang_id = $1 AND qty_sisa > 0 ORDER BY urutan FOR UPDATE` and deduct FIFO.

Test: `node t_q6_conc.mjs <rounds> <store>` (`logs/q6-conc.txt`, `logs/q6-conc-run2.txt`). Each round sends 30 simultaneous `SELECT jalankan_aksi(...)` calls on 30 separate pg connections. Each cart has 1 to 4 random lines over 5 items, with random 3-decimal quantities. Each item starts with 3 layers of 40. Results:
```
calls: 10 rounds x 30 simultaneous connections = 300; finished in 565 ms
ok: 146, refused: 154 {"STOK_KURANG":154}, thrown errors: 0 []
nota numbers: distinct=146 of 146; contiguous 1..146: true; first CN4-261206-001 last CN4-261206-146
stock identities checked in SQL numeric (120 - terjual = sisa lapisan = barang.stok, terjual = keluar mutasi): ALL HOLD
FIFO violations (an older layer still has stock while a newer one was used): 0
counter row: [{"tanggal":"2026-12-06T00:00:00.000Z","terakhir":146}]
daftar_galat rows for store CN4: 154 (refusals: 154)
deadlock detected lines: 0          (grep of the PG log)
```
- **First run** (150 calls): 131 ok, 19 refused, numbers 1..131 distinct and gap-free, 0 deadlocks.
  - The script's first identity check printed "BROKEN" because of a JavaScript float comparison (`120 - 119.267`).
  - The same check redone in SQL numeric gives `semua_cocok = t` (`logs/q6-recheck-run1.txt`). The script now checks in SQL.
- **Refusals leave no gaps,** because the counter increment is undone with the inner savepoint.
- **Control experiments:**
  - Same routine without step 1 (`sql/090_…`): still no deadlock, because the counter row is taken before any layer, so it serialises all saves of one store and day.
  - Locking item rows in cart order (`sql/091_kontrol_kunci.sql`, `node t_q6_control.mjs`): `150 calls, ok=24, errors={"40P01":126}`.
  - The same with the rows sorted by id: `ok=150, errors={}`. So the harness does detect deadlocks, and the fixed order is what prevents them.
- **Design notes:**
  - The per-store, per-day counter row is effectively a store-wide lock held until commit. That is fine for two stations.
  - Keep "items sorted, then counter".
  - For the February two-store cart, take the two counter rows in a fixed order (by `toko_id`).
- **Concurrency cannot be tested through the emulator.** It used one database backend for every operation (PG log: all emulator statements came from pid 5939) and ran `BEGIN READ WRITE` at the default READ COMMITTED level.

## Q7. Error log that survives a refusal — WORKS (both routes)

```sql
CREATE OR REPLACE FUNCTION jalankan_aksi(p_uid text, p_toko uuid, p_aksi text, p_kunci uuid, p_muatan jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE v_hasil jsonb; v_state text; v_msg text; v_detail text; v_kode text;
BEGIN
  BEGIN                                   -- inner block = savepoint
    CASE p_aksi WHEN 'simpan_nota' THEN v_hasil := simpan_nota(p_uid, p_toko, p_kunci, p_muatan);
                ELSE PERFORM tolak('AKSI_TIDAK_DIKENAL', 'Aksi tidak dikenal'); END CASE;
    RETURN v_hasil;
  EXCEPTION WHEN OTHERS THEN              -- partial work of the block is already undone here
    GET STACKED DIAGNOSTICS v_state = RETURNED_SQLSTATE, v_msg = MESSAGE_TEXT, v_detail = PG_EXCEPTION_DETAIL;
    IF v_state LIKE '40%' THEN RAISE; END IF;   -- deadlock/serialization: let the caller retry
    v_kode := CASE WHEN v_state = 'P0001' THEN v_msg ELSE 'GALAT_' || v_state END;
    INSERT INTO daftar_galat (kode, pesan, uid, toko_id, aksi, kunci, detail)
    VALUES (v_kode, coalesce(nullif(v_detail, ''), v_msg), p_uid, p_toko, p_aksi, p_kunci, jsonb_build_object('sqlstate', v_state, 'message', v_msg));
    RETURN jsonb_build_object('ok', false, 'kode', v_kode, 'pesan', coalesce(nullif(v_detail, ''), v_msg));
  END;
END $$;
```
(Refusals are raised as `RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='STOK_KURANG', DETAIL='Stok tidak cukup …'`.)

- **Route A (A8)**, a cart of HPL 1 then LEM 100:
  - returned `ok:false STOK_KURANG`;
  - `daftar_galat for k8: [{"kode":"STOK_KURANG","pesan":"Stok tidak cukup, kurang 96.500","uid":"uid-kasir1","aksi":"simpan_nota"}]`;
  - HPL stock stayed 14.500, the counter stayed 4, and no nota lines were added. The HPL line that was already processed was undone.
- **Route B** (same cart, through the trigger):
  - the slip row holds `{"ok":false,"kode":"STOK_KURANG",...}`;
  - `daftar_galat k2: [{"kode":"STOK_KURANG",...}]`;
  - HPL stayed 12.500 and the counter stayed 5.
- In Q6 every refusal under load was logged: 154 `daftar_galat` rows for 154 refusals.
- **Limits:**
  - The log row is part of the outer transaction. If something later in the same request rolls back, the log row goes too. This happened in A13, where a GraphQL `@check` failed after the routine had run.
  - In route B, a duplicate `kunci` makes the whole insert fail. The original row and answer stay; nothing new is logged.

## Q8. Time zone — WORKS

- **Through the emulator** (`query WaktuDb`, `_selectFirst`; `node t_q8_tz.mjs`, `logs/q8-tz.txt`):
  ```
  {"tz_sesi":"UTC","now_teks":"2026-12-06 11:06:29.203899+00","tgl_wib":"2026-12-06","current_date_sesi":"2026-12-06","via_fungsi":"2026-12-06",
   "uji_batas":"2027-02-01","uji_batas_sebelum":"2027-01-31"}
  ```
  - `uji_batas` = `('2027-01-31 17:30:00+00'::timestamptz AT TIME ZONE 'Asia/Jakarta')::date` → 1 Feb.
  - 16:59:59Z → 31 Jan.
- **Directly on PG16:** the same values.
  - `pg_timezone_names` has `Asia/Jakarta | WIB | 07:00:00 | is_dst=false`.
  - Inside one transaction `now()` is frozen (`true`) and `clock_timestamp()` moves (`true`).
- **`@default(sql: "(now() AT TIME ZONE 'Asia/Jakarta')::date")` on a Date field works.** The emulator puts the expression straight into the INSERT: `...,(now() AT TIME ZONE 'Asia/Jakarta')::date)`. Reads return `"tanggalWib":"2026-12-06"`.

Things to know:
1. The emulator's session TimeZone is UTC, and Cloud SQL's default is also UTC. So `current_date`, `now()::date` and `date_trunc('day', now())` give the UTC date. Always use `tanggal_wib(now())`, which is `(p AT TIME ZONE 'Asia/Jakarta')::date`, or the same expression inline.
2. `AT TIME ZONE` on a timestamp **without** time zone goes the other way: `'2027-01-31 17:30'::timestamp AT TIME ZONE 'Asia/Jakarta'` → `2027-01-31 10:30:00+00`. Keep every column `timestamptz`; the generated Timestamp columns already are.
3. `now()` is the transaction's start time, so every row of one save shares it. That is good for one nota. For the 00:00 and 23:30 tests, pass the time in, for example `tanggal_wib(p_waktu)`.
4. node-pg converts a `date` into a JS Date at local midnight (`2026-12-06T00:00:00.000Z` here). On a WIB machine that would be the previous day at 17:00Z. Route C (a pg server function) should cast dates to text or set a type parser for OID 1082.
5. SQL Connect returns Timestamp values as UTC (`to_char(... AT TIME ZONE 'UTC', ...Z)`). The app formats them in WIB for display.
6. From the docs, not tested here: a `Date` `@default(expr: "request.time")` is truncated to the UTC date. Do not use it for business dates.

## Error shapes seen on the wire (useful for the app's error handling)

| Cause | HTTP | What the client sees |
|---|---|---|
| RAISE P0001 in a routine | 200 | field error `"message":"raise exception"`, `code` FAILED_PRECONDITION; PG text only in `debugDetails` (may be hidden in production); SDK: `DataConnectOperationError code=partial-error` |
| unique violation | 200 | `"violates SQL unique constraint: permintaan_aksi_pkey"`, code ALREADY_EXISTS |
| bad JSON / numeric overflow | 200 | `"Invalid data"` FAILED_PRECONDITION / `"numeric value out of range"` OUT_OF_RANGE |
| `@auth` refused | 401 / 403 | SDK: `DataConnectError code=other` (the same class and code as a network failure) |
| `@check` refused | 200 | `"BUKAN_ANGGOTA (aborted)"` PERMISSION_DENIED, later fields `(aborted)`, mutation fields `(rolled back)` |

So return refusals as data (`{ok:false, kode}`), as both routes do. That never depends on debugDetails.

## Files
- **Project:** `spike/proj/firebase.json`, `spike/proj/dataconnect/dataconnect.yaml`, `spike/proj/dataconnect/schema/schema.gql`, `spike/proj/dataconnect/connector/ops.gql`
- **SQL:**
  - `spike/sql/001_aturan.sql` — rules v2: triggers, extra tables, indexes, append-only
  - `spike/sql/002_rutin.sql` — `tanggal_wib`, `tolak`, `simpan_nota`, `jalankan_aksi`, the route B trigger
  - `spike/sql/003_varian_cek.sql` — the variants used for the drop test
  - `spike/sql/004_route_b_after.sql`
  - `spike/sql/010_seed.sql`
  - `spike/sql/090_*.sql` and `spike/sql/091_*.sql` — Q6 controls
  - `spike/sql/snapshot*.sql`
- **Scripts:** `spike/start-emu.sh`, `spike/stop-emu.sh`, `spike/psql.sh`, `spike/contrast.sh`, `spike/lib.mjs`, `spike/t_setup_users.mjs`, `spike/t_q2_qty.mjs`, `spike/t_q2b_teks.mjs`, `spike/t_q3_routeA.mjs`, `spike/t_q4_routeB.mjs`, `spike/t_q4b_uidexpr.mjs`, `spike/t_q5_auth.mjs`, `spike/t_q5b_check_mutation.mjs`, `spike/t_q5c_claims.mjs`, `spike/t_q6_conc.mjs`, `spike/t_q6_control.mjs`, `spike/t_q8_tz.mjs`
- **Order to rerun:**
  1. Start PG with the `pg_ctl` line in this report's setup, using `-D /var/lib/postgresql/16/p1-spike-pgdata`.
  2. `./start-emu.sh name`.
  3. `node t_setup_users.mjs`.
  4. Apply `sql/001`, `002`, `004` and `010` with `./psql.sh -f`.
  5. Run the `t_*.mjs` scripts. `t_q6_conc.mjs` needs a store digit not used before, for example `node t_q6_conc.mjs 10 6`.
