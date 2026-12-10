// @vitest-environment node
import { describe, it, expect } from "vitest";
import { createPackStore, PACK_CACHE, type CacheStorageLike } from "../../src/voice/pack";

const BASE = "/mystudyboard/voices/";
const enc = new TextEncoder();

async function sha(bytes: Uint8Array) {
  const d = await crypto.subtle.digest("SHA-256", bytes as BufferSource);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function fixture() {
  const bodies: Record<string, Uint8Array> = {
    "a.onnx": enc.encode("graph a"),
    "states/x.bin": enc.encode("voice x"),
    "tokenizer.json": enc.encode("{}"),
  };
  const files = await Promise.all(
    Object.entries(bodies).map(async ([name, b]) => ({ name, bytes: b.length, sha256: await sha(b) })),
  );
  const manifest = { version: "t1", files, totalBytes: files.reduce((a, f) => a + f.bytes, 0), voices: [] };
  return { bodies, manifest };
}

function fakeCaches(opts: { quotaAfter?: number } = {}) {
  const stores = new Map<string, Map<string, Response>>();
  let puts = 0;
  const caches: CacheStorageLike = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name)!;
      return {
        async match(url: string) { return m.get(url)?.clone(); },
        async put(url: string, res: Response) {
          if (opts.quotaAfter !== undefined && puts >= opts.quotaAfter) {
            throw new DOMException("full", "QuotaExceededError");
          }
          puts++;
          m.set(url, res);
        },
        async delete(url: string) { return m.delete(url); },
      };
    },
    async delete(name) { return stores.delete(name); },
  };
  return { caches, stores };
}

function fakeFetch(bodies: Record<string, Uint8Array>, manifest: object, broken: string[] = []) {
  const asked: string[] = [];
  const f = async (url: string) => {
    asked.push(url);
    const name = url.slice(BASE.length);
    if (name === "manifest.json") return new Response(JSON.stringify(manifest));
    const b = bodies[name];
    if (!b) return new Response("", { status: 404 });
    return new Response((broken.includes(name) ? enc.encode("tampered!") : b) as BodyInit);
  };
  return { f, asked };
}

describe("voice pack store", () => {
  it("is empty at first, downloads with progress, and then is ready with every file", async () => {
    const { bodies, manifest } = await fixture();
    const { caches } = fakeCaches();
    const store = createPackStore(caches, fakeFetch(bodies, manifest).f, BASE);
    expect(await store.status()).toBe("none");
    const progress: number[] = [];
    await store.download((done, total) => progress.push(done / total));
    expect(progress.at(-1)).toBe(1);
    expect(await store.status()).toBe("ready");
    const files = await store.files();
    expect([...files.keys()].sort()).toEqual(["a.onnx", "states/x.bin", "tokenizer.json"]);
    expect(new TextDecoder().decode(files.get("states/x.bin"))).toBe("voice x");
    expect((await store.manifest())?.version).toBe("t1");
  });

  it("does not keep a file whose hash is wrong, and stays partial", async () => {
    const { bodies, manifest } = await fixture();
    const { caches } = fakeCaches();
    const store = createPackStore(caches, fakeFetch(bodies, manifest, ["states/x.bin"]).f, BASE);
    await expect(store.download(() => {})).rejects.toThrow(/Δοκίμασε ξανά/);
    expect(await store.status()).toBe("partial");
    expect((await store.files()).has("states/x.bin")).toBe(false);
  });

  it("rejects in Greek when the device is full and keeps the files already checked", async () => {
    const { bodies, manifest } = await fixture();
    const { caches } = fakeCaches({ quotaAfter: 2 });
    const store = createPackStore(caches, fakeFetch(bodies, manifest).f, BASE);
    await expect(store.download(() => {})).rejects.toThrow(/χώρος/);
    expect(await store.status()).toBe("partial");
    expect((await store.files()).size).toBe(1);
  });

  it("downloads only the files still missing on a second try", async () => {
    const { bodies, manifest } = await fixture();
    const { caches } = fakeCaches();
    await createPackStore(caches, fakeFetch(bodies, manifest, ["states/x.bin"]).f, BASE).download(() => {}).catch(() => {});
    const second = fakeFetch(bodies, manifest);
    await createPackStore(caches, second.f, BASE).download(() => {});
    expect(second.asked.filter((u) => !u.endsWith("manifest.json"))).toEqual([BASE + "states/x.bin", BASE + "tokenizer.json"]);
  });

  it("remove deletes the whole cache", async () => {
    const { bodies, manifest } = await fixture();
    const { caches, stores } = fakeCaches();
    const store = createPackStore(caches, fakeFetch(bodies, manifest).f, BASE);
    await store.download(() => {});
    await store.remove();
    expect(stores.has(PACK_CACHE)).toBe(false);
    expect(await store.status()).toBe("none");
  });
});
