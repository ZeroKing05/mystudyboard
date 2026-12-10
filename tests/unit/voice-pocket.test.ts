// @vitest-environment node
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import * as ortNode from "onnxruntime-node";
import { createPocketSynth, type Manifest, type OrtLike, type PocketSynth } from "../../src/voice/pocket";

const dir = new URL("../../public/voices/", import.meta.url);
const manifest: Manifest = JSON.parse(readFileSync(new URL("manifest.json", dir), "utf-8"));
const golden: {
  synth: { text: string; tokenIds: number[]; eosFrame: number | null; frames: number; audioRms: number;
    firstLatents: number[][] }[];
} = JSON.parse(readFileSync(new URL("../fixtures/voices/golden.json", import.meta.url), "utf-8"));

const files = new Map(manifest.files.map((f) => [f.name, new Uint8Array(readFileSync(new URL(f.name, dir)))]));

/** onnxruntime-node with a counter on every graph run. */
let runs = 0;
const counted: OrtLike = {
  Tensor: ortNode.Tensor as unknown as OrtLike["Tensor"],
  InferenceSession: {
    async create(bytes, opts) {
      const s = await ortNode.InferenceSession.create(bytes, opts as ortNode.InferenceSession.SessionOptions);
      return {
        inputNames: s.inputNames,
        outputNames: s.outputNames,
        run: (feeds: Record<string, unknown>) => {
          runs++;
          return s.run(feeds as ortNode.InferenceSession.FeedsType);
        },
        release: () => s.release(),
      };
    },
  },
};

const rms = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);

describe("createPocketSynth", () => {
  let synth: PocketSynth;
  beforeAll(async () => {
    synth = await createPocketSynth({ ort: counted, manifest, files, temperature: 0 });
  }, 60_000);

  for (const [i, g] of golden.synth.entries()) {
    it(`matches the Python loop on golden text ${i + 1}`, async () => {
      const r = await synth.synthesize(g.text, "athina");
      expect(r.chunks).toHaveLength(1);
      const c = r.chunks[0];
      expect(c.ids).toEqual(g.tokenIds);
      if (g.eosFrame === null) expect(c.eosFrame).toBeNull();
      else expect(Math.abs((c.eosFrame ?? -99) - g.eosFrame)).toBeLessThanOrEqual(1);
      expect(Math.abs(c.frames - g.frames)).toBeLessThanOrEqual(2);
      c.firstLatents.forEach((row, k) =>
        row.forEach((v, j) => expect(Math.abs(v - g.firstLatents[k][j])).toBeLessThan(2e-2)),
      );
      expect(r.pcm.length).toBe(c.frames * manifest.frameSamples);
      expect(Math.abs(rms(r.pcm) / g.audioRms - 1)).toBeLessThan(0.1);
      expect(r.computeMs).toBeGreaterThan(0);
    }, 120_000);
  }

  it("streams audio every 4 frames, in order, adding up to the whole", async () => {
    const parts: Float32Array[] = [];
    const r = await synth.synthesize(golden.synth[0].text, "nikos", (pcm) => parts.push(pcm));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.slice(0, -1).every((p) => p.length === 4 * manifest.frameSamples)).toBe(true);
    const joined = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (joined.set(p, at), at + p.length), 0);
    expect(joined).toEqual(r.pcm);
  }, 120_000);

  it("rejects with AbortError when aborted and stops running the graphs", async () => {
    const ctl = new AbortController();
    const done = synth.synthesize(golden.synth[0].text, "eleni", () => ctl.abort(), ctl.signal);
    await expect(done).rejects.toMatchObject({ name: "AbortError" });
    const after = runs;
    await new Promise((r) => setTimeout(r, 200));
    expect(runs).toBe(after);
  }, 120_000);

  it("rejects an unknown voice", async () => {
    await expect(synth.synthesize("Γεια", "nobody")).rejects.toThrow(/nobody/);
  });

  it("gives empty audio for empty text", async () => {
    expect((await synth.synthesize("  ", "athina")).pcm.length).toBe(0);
  });

  it("keeps working after the caller empties the file map, so the raw model bytes can be freed", async () => {
    const mine = new Map(files);
    const own = await createPocketSynth({ ort: counted, manifest, files: mine, temperature: 0 });
    mine.clear();
    const r = await own.synthesize("Γεια σου.", "nikos");
    expect(r.pcm.length).toBeGreaterThan(0);
    own.dispose();
  }, 60_000);
});
