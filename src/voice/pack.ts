/**
 * The natural-voice pack on the device: downloaded only when the user taps, checked file by file
 * (size and SHA-256), kept with the Cache API outside the service worker's precache.
 */
import type { Manifest } from "./pocket";

export const PACK_CACHE = "msb-voices-v1";

interface CacheLike {
  match(url: string): Promise<Response | undefined>;
  put(url: string, res: Response): Promise<void>;
  delete(url: string): Promise<boolean>;
}

export interface CacheStorageLike {
  open(name: string): Promise<CacheLike>;
  delete(name: string): Promise<boolean>;
}

export type PackStatus = "none" | "partial" | "ready";

export interface PackStore {
  status(): Promise<PackStatus>;
  manifest(): Promise<Manifest | null>;
  /** Downloads what is missing. `onProgress(doneBytes, totalBytes)`. */
  download(onProgress: (done: number, total: number) => void): Promise<void>;
  files(): Promise<Map<string, Uint8Array>>;
  remove(): Promise<void>;
}

export const MSG_BROKEN = "Ένα αρχείο φωνής δεν κατέβηκε σωστά. Δοκίμασε ξανά.";
export const MSG_FULL = "Δεν υπάρχει αρκετός χώρος στη συσκευή για τις φωνές. Άδειασε λίγο χώρο και δοκίμασε ξανά.";
export const MSG_NETWORK = "Η λήψη των φωνών διακόπηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.";

async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const isQuota = (e: unknown) =>
  e instanceof Error && (e.name === "QuotaExceededError" || /quota/i.test(e.message));

export function createPackStore(
  caches: CacheStorageLike,
  fetchImpl: (url: string) => Promise<Response>,
  base: string,
): PackStore {
  const url = (name: string) => base + name;
  const open = () => caches.open(PACK_CACHE);

  async function manifest(): Promise<Manifest | null> {
    const res = await (await open()).match(url("manifest.json"));
    return res ? ((await res.json()) as Manifest) : null;
  }

  async function present(m: Manifest): Promise<Manifest["files"]> {
    const cache = await open();
    const have: Manifest["files"] = [];
    for (const f of m.files) if (await cache.match(url(f.name))) have.push(f);
    return have;
  }

  return {
    manifest,

    async status() {
      const m = await manifest();
      if (!m) return "none";
      const have = await present(m);
      return have.length === m.files.length ? "ready" : have.length ? "partial" : "none";
    },

    async download(onProgress) {
      const cache = await open();
      let m: Manifest;
      try {
        const res = await fetchImpl(url("manifest.json"));
        if (!res.ok) throw new Error(String(res.status));
        m = (await res.json()) as Manifest;
      } catch {
        throw new Error(MSG_NETWORK);
      }
      const old = await manifest();
      if (old && old.version !== m.version) {
        for (const f of old.files) await cache.delete(url(f.name));
      }
      const put = async (name: string, body: BodyInit) => {
        try {
          await cache.put(url(name), new Response(body));
        } catch (e) {
          throw new Error(isQuota(e) ? MSG_FULL : MSG_BROKEN);
        }
      };
      await put("manifest.json", JSON.stringify(m));
      const have = new Set((await present(m)).map((f) => f.name));
      let done = m.files.filter((f) => have.has(f.name)).reduce((a, f) => a + f.bytes, 0);
      onProgress(done, m.totalBytes);
      for (const f of m.files) {
        if (have.has(f.name)) continue;
        let bytes: Uint8Array;
        try {
          const res = await fetchImpl(url(f.name));
          if (!res.ok) throw new Error(String(res.status));
          bytes = new Uint8Array(await res.arrayBuffer());
        } catch {
          throw new Error(MSG_NETWORK);
        }
        if (bytes.length !== f.bytes || (await sha256(bytes)) !== f.sha256) {
          await cache.delete(url(f.name));
          throw new Error(MSG_BROKEN);
        }
        await put(f.name, bytes as BodyInit);
        done += f.bytes;
        onProgress(done, m.totalBytes);
      }
    },

    async files() {
      const m = await manifest();
      const out = new Map<string, Uint8Array>();
      if (!m) return out;
      const cache = await open();
      for (const f of m.files) {
        const res = await cache.match(url(f.name));
        if (res) out.set(f.name, new Uint8Array(await res.arrayBuffer()));
      }
      return out;
    },

    async remove() {
      await caches.delete(PACK_CACHE);
    },
  };
}
