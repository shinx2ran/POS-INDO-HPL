// A minimal client for the Cloud Storage JSON API: list, download, upload. Used by tools/muat-dari-wadah.mjs, whose
// output is a PUBLIC job log: an error here carries a short fixed message and the HTTP status only, never a response
// body, an address or the text of an underlying error.
const API = "https://storage.googleapis.com";
/** The largest object read or written. */
export const BATAS_BYTE = 20 * 1024 * 1024;
const BATAS_WAKTU_MS = 120_000;

/** A Cloud Storage problem whose message is one of this file's own fixed texts, so it may be printed. */
export class GalatWadah extends Error {
  /** @param {string} pesan @param {number} [status] the HTTP status, when there was an answer */
  constructor(pesan, status) {
    super(status === undefined ? pesan : `${pesan} (HTTP ${status})`);
    this.status = status;
  }
}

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
 * @param {{ ambil?: typeof fetch, token?: () => Promise<string> }} [opsi]
 */
export function bukaWadah(wadah, { ambil = fetch, token = tokenBawaan } = {}) {
  const b = encodeURIComponent(wadah);

  /** One signed request; anything but a 2xx answer is a GalatWadah. */
  async function minta(url, kerja, init = {}) {
    let t;
    try {
      t = await token();
    } catch {
      throw new GalatWadah("no Google access token");
    }
    let r;
    try {
      r = await ambil(url, { ...init, headers: { ...init.headers, authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(BATAS_WAKTU_MS) });
    } catch {
      throw new GalatWadah(`${kerja}: no answer from Cloud Storage`);
    }
    if (!r.ok) {
      await r.body?.cancel().catch(() => {});
      throw new GalatWadah(`${kerja}: refused by Cloud Storage`, r.status);
    }
    return r;
  }

  return {
    /**
     * Every object whose name starts with `awalan`, all pages.
     * @param {string} awalan
     * @returns {Promise<string[]>} full object names
     */
    async daftar(awalan) {
      const nama = [];
      let halaman;
      do {
        const q = new URLSearchParams({ prefix: awalan, fields: "items(name),nextPageToken" });
        if (halaman) q.set("pageToken", halaman);
        const r = await minta(`${API}/storage/v1/b/${b}/o?${q}`, "list");
        let j;
        try {
          j = await r.json();
        } catch {
          throw new GalatWadah("list: the answer was cut off or is not JSON", r.status); // a parse error would quote the body
        }
        for (const o of j.items ?? []) nama.push(o.name);
        halaman = j.nextPageToken;
      } while (halaman);
      return nama;
    },

    /**
     * One object's bytes; refused above BATAS_BYTE, counted while reading (the size header may be missing).
     * @param {string} nama full object name
     * @returns {Promise<Buffer>}
     */
    async unduh(nama) {
      const r = await minta(`${API}/storage/v1/b/${b}/o/${encodeURIComponent(nama)}?alt=media`, "download");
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
        throw new GalatWadah("download: the answer was cut off", r.status);
      }
      return Buffer.concat(potongan);
    },

    /**
     * Writes one object.
     * @param {string} nama full object name
     * @param {Buffer | string} isi
     * @param {string} [jenis] content type
     */
    async unggah(nama, isi, jenis = "text/plain; charset=utf-8") {
      const data = Buffer.from(isi);
      if (data.length > BATAS_BYTE) throw new GalatWadah("upload: the object is larger than 20 MB");
      const q = new URLSearchParams({ uploadType: "media", name: nama });
      const r = await minta(`${API}/upload/storage/v1/b/${b}/o?${q}`, "upload", { method: "POST", headers: { "content-type": jenis }, body: data });
      await r.body?.cancel().catch(() => {});
    },
  };
}
