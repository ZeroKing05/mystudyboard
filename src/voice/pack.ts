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

/** A file outside the pack that the natural voice also needs (the ONNX Runtime wasm), checked by size. */
export interface PackExtra {
  url: string;
  bytes: number;
}

export interface PackStore {
  status(): Promise<PackStatus>;
  manifest(): Promise<Manifest | null>;
  /**
   * Downloads what is missing. `onProgress(doneBytes, totalBytes)`. A second call while one runs joins it, so
   * the same files are never fetched twice.
   */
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
  extras: PackExtra[] = [],
): PackStore {
  const url = (name: string) => base + name;
  const extraBytes = extras.reduce((a, x) => a + x.bytes, 0);
  let running: Promise<void> | null = null;
  const listeners = new Set<(done: number, total: number) => void>();
  const progress = (done: number, total: number) => listeners.forEach((l) => l(done, total));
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

  async function extrasPresent(): Promise<PackExtra[]> {
    const cache = await open();
    const have: PackExtra[] = [];
    for (const x of extras) if (await cache.match(x.url)) have.push(x);
    return have;
  }

  async function run() {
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
    const put = async (key: string, body: BodyInit) => {
      try {
        await cache.put(key, new Response(body));
      } catch (e) {
        throw new Error(isQuota(e) ? MSG_FULL : MSG_BROKEN);
      }
    };
    const fetchBytes = async (key: string) => {
      try {
        const res = await fetchImpl(key);
        if (!res.ok) throw new Error(String(res.status));
        return new Uint8Array(await res.arrayBuffer());
      } catch {
        throw new Error(MSG_NETWORK);
      }
    };
    await put(url("manifest.json"), JSON.stringify(m));
    const have = new Set((await present(m)).map((f) => f.name));
    const haveExtra = new Set((await extrasPresent()).map((x) => x.url));
    const total = m.totalBytes + extraBytes;
    let done =
      m.files.filter((f) => have.has(f.name)).reduce((a, f) => a + f.bytes, 0) +
      extras.filter((x) => haveExtra.has(x.url)).reduce((a, x) => a + x.bytes, 0);
    progress(done, total);
    for (const x of extras) {
      if (haveExtra.has(x.url)) continue;
      const bytes = await fetchBytes(x.url);
      if (bytes.length !== x.bytes) throw new Error(MSG_BROKEN);
      await put(x.url, bytes as BodyInit);
      done += x.bytes;
      progress(done, total);
    }
    for (const f of m.files) {
      if (have.has(f.name)) continue;
      const bytes = await fetchBytes(url(f.name));
      if (bytes.length !== f.bytes || (await sha256(bytes)) !== f.sha256) {
        await cache.delete(url(f.name));
        throw new Error(MSG_BROKEN);
      }
      await put(url(f.name), bytes as BodyInit);
      done += f.bytes;
      progress(done, total);
    }
  }

  return {
    manifest,

    async status() {
      const m = await manifest();
      if (!m) return "none";
      const have = (await present(m)).length + (await extrasPresent()).length;
      const all = m.files.length + extras.length;
      return have === all ? "ready" : have ? "partial" : "none";
    },

    download(onProgress) {
      listeners.add(onProgress);
      running ??= run().finally(() => {
        running = null;
        listeners.clear();
      });
      return running;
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
