// A minimal client for the Cloud Storage JSON API: list, download, upload. Used by tools/muat-dari-wadah.mjs, whose
// output is a PUBLIC job log: an error here carries a short fixed message and the HTTP status only, never a response
// body, an address or the text of an underlying error.
const API = "https://storage.googleapis.com";
/** The largest object read or written. */
export const BATAS_BYTE = 20 * 1024 * 1024;
const BATAS_WAKTU_MS = 120_000;
/** [rev 3.56] The waits before the 2nd to the 5th try after a temporary failure. */
const JEDA_MS = [1000, 2000, 4000, 8000];

/** A Cloud Storage problem whose message is one of this file's own fixed texts, so it may be printed. */
export class GalatWadah extends Error {
  /**
   * @param {string} pesan
   * @param {number} [status] the HTTP status, when there was an answer
   * @param {boolean} [sementara] trying again may help
   */
  constructor(pesan, status, sementara = false) {
    super(status === undefined ? pesan : `${pesan} (HTTP ${status})`);
    this.status = status;
    this.sementara = sementara;
    /** [rev 3.56] The request was sent to Cloud Storage. */
    this.terkirim = true;
    /** [rev 3.56] An upload: some try got no answer or a 5xx, so the object may have been stored all the same. */
    this.mungkinTersimpan = false;
  }
}

const tidur = (ms) => new Promise((selesai) => setTimeout(selesai, ms));

/** @type {import("firebase-admin/app").Credential | undefined} */
let kredensial;
/** The access token of the workflow's sign-in (application default credential; it caches and renews by itself). */
export async function tokenBawaan() {
  if (!kredensial) {
    const { applicationDefault } = await import("firebase-admin/app");
    kredensial = applicationDefault();
  }
  return (await kredensial.getAccessToken()).access_token;
}

/**
 * @param {string} wadah the bucket's name
 * @param {{ ambil?: typeof fetch, token?: () => Promise<string>, jeda?: (ms: number) => Promise<unknown> }} [opsi]
 */
export function bukaWadah(wadah, { ambil = fetch, token = tokenBawaan, jeda = tidur } = {}) {
  const b = encodeURIComponent(wadah);

  /**
   * [rev 3.56] Runs one storage call (request and answer) again after a temporary failure: no access token, 408, 429, 5xx, no
   * answer or an answer cut off. All three calls may be repeated: an upload never overwrites, so a repeated one is stored once.
   * @template T
   * @param {() => Promise<T>} kerja
   * @returns {Promise<T>}
   */
  async function ulangi(kerja) {
    for (let i = 0; ; i++) {
      try {
        return await kerja();
      } catch (err) {
        if (!(err instanceof GalatWadah && err.sementara) || i >= JEDA_MS.length) throw err;
        await jeda(JEDA_MS[i]);
      }
    }
  }

  /** One signed request; anything but a 2xx answer is a GalatWadah. */
  async function minta(url, kerja, init = {}) {
    let t;
    try {
      t = await token();
    } catch {
      // [rev 3.56] one failed token request, such as a dropped connection, lost the report of a real load
      throw Object.assign(new GalatWadah("no Google access token", undefined, true), { terkirim: false });
    }
    let r;
    try {
      r = await ambil(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(BATAS_WAKTU_MS) });
    } catch {
      throw new GalatWadah(`${kerja}: no answer from Cloud Storage`, undefined, true);
    }
    if (!r.ok) {
      await r.body?.cancel().catch(() => {});
      throw new GalatWadah(`${kerja}: refused by Cloud Storage`, r.status, r.status === 408 || r.status === 429 || r.status >= 500);
    }
    return r;
  }

  return {
    /**
     * Every object whose name starts with `awalan`, all pages.
     * @param {string} awalan
     * @returns {Promise<{ nama: string, diunggah: Date, ukuran: number, generasi: string }[]>} full object name, upload time
     *   ([rev 3.56] timeCreated: `updated` also moves when only the metadata changes), bytes, generation (the version of its content)
     */
    async daftar(awalan) {
      const hasil = [];
      let halaman;
      do {
        const q = new URLSearchParams({ prefix: awalan, fields: "items(name,timeCreated,size,generation),nextPageToken" });
        if (halaman) q.set("pageToken", halaman);
        const j = await ulangi(async () => {
          const r = await minta(`${API}/storage/v1/b/${b}/o?${q}`, "list");
          try {
            return await r.json();
          } catch {
            throw new GalatWadah("list: the answer was cut off or is not JSON", r.status, true); // a parse error would quote the body
          }
        });
        for (const o of j.items ?? []) hasil.push({ nama: o.name, diunggah: new Date(o.timeCreated), ukuran: Number(o.size), generasi: o.generation });
        halaman = j.nextPageToken;
      } while (halaman);
      return hasil;
    },

    /**
     * One object's bytes; refused above BATAS_BYTE, counted while reading (the size header may be missing).
     * @param {string} nama full object name
     * @param {string} generasi [rev 3.56] the generation the listing gave; a 404 when the object was replaced or removed since
     * @returns {Promise<Buffer>}
     */
    unduh(nama, generasi) {
      return ulangi(async () => {
        const r = await minta(`${API}/storage/v1/b/${b}/o/${encodeURIComponent(nama)}?${new URLSearchParams({ alt: "media", generation: generasi })}`, "download");
        const terlaluBesar = () => new GalatWadah("download: the object is larger than 20 MB");
        if (Number(r.headers.get("content-length") ?? 0) > BATAS_BYTE) {
          await r.body?.cancel().catch(() => {});
          throw terlaluBesar();
        }
        const potongan = [];
        let n = 0;
        try {
          for await (const p of r.body ?? []) {
            n += p.length;
            if (n > BATAS_BYTE) throw terlaluBesar();
            potongan.push(p);
          }
        } catch (err) {
          if (err instanceof GalatWadah) throw err;
          throw new GalatWadah("download: the answer was cut off", r.status, true);
        }
        return Buffer.concat(potongan);
      });
    },

    /**
     * Writes one new object. [rev 3.56] It never overwrites (ifGenerationMatch=0). A retry that finds the name taken (412) means
     * that the earlier try was stored and only its answer was lost; on the first try that was sent the name belongs to something else.
     * An error says in `mungkinTersimpan` whether one of the tries may have been stored.
     * @param {string} nama full object name
     * @param {Buffer | string} isi
     * @param {string} [jenis] content type
     */
    async unggah(nama, isi, jenis = "text/plain; charset=utf-8") {
      const data = Buffer.from(isi);
      if (data.length > BATAS_BYTE) throw new GalatWadah("upload: the object is larger than 20 MB");
      const q = new URLSearchParams({ uploadType: "media", name: nama, ifGenerationMatch: "0" });
      let terkirim = false;
      let mungkinTersimpan = false;
      await ulangi(async () => {
        try {
          const r = await minta(`${API}/upload/storage/v1/b/${b}/o?${q}`, "upload", { method: "POST", headers: { "content-type": jenis }, body: data });
          await r.body?.cancel().catch(() => {});
        } catch (err) {
          if (terkirim && err instanceof GalatWadah && err.status === 412) return;
          if (err instanceof GalatWadah) {
            terkirim ||= err.terkirim;
            mungkinTersimpan ||= err.terkirim && (err.status === undefined || err.status >= 500);
            err.mungkinTersimpan = mungkinTersimpan;
          }
          throw err;
        }
      });
    },
  };
}
