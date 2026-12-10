/** voice-test.html: download the pack, measure each backend on this device, and listen to every voice. */
import { createPackStore } from "./pack";
import { engineFiles } from "./ortWasm";
import { TUTORS, type Tutor } from "../data/tutors";
import { SLOW_RATIO, type Backend, type WorkerIn, type WorkerOut } from "./neuralSpeaker";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const store = createPackStore(
  caches,
  (u) => fetch(u),
  `${import.meta.env.BASE_URL}voices/`,
  engineFiles(),
);
const LINES: [string, string][] = [
  ["athina", "Καλημέρα! Σήμερα θα μάθουμε πώς απομακρύνεται το άζωτο από τα λύματα."],
  ["nikos", "Έχω μια ερώτηση για σένα. Μπορείς να μου πεις τι είναι η νιτροποίηση;"],
];
const SAMPLE = "Γεια σου! Είμαι εδώ για να μάθουμε μαζί, βήμα βήμα.";
const NAMES: Record<string, string> = { nora: "Νόρα", lulu: "Λούλου", athena: "Αθηνά", iris: "Ίρις", zoe: "Ζωή", mia: "Μία", wolfie: "Wolfie" };

let audio: AudioContext | null = null;
const ctx = () => (audio ??= new AudioContext());
let player: Promise<VoiceWorker> | null = null;

interface VoiceWorker {
  backend: Backend;
  say(text: string, voice: string): Promise<{ ratio: number; firstMs: number }>;
}

/** Plays chunks back to back as they arrive. */
function playChunk(pcm: Float32Array, at: { t: number }) {
  const c = ctx();
  const buf = c.createBuffer(1, pcm.length, 24000);
  buf.copyToChannel(pcm as Float32Array<ArrayBuffer>, 0);
  const src = c.createBufferSource();
  src.buffer = buf;
  src.connect(c.destination);
  at.t = Math.max(at.t, c.currentTime + 0.05);
  src.start(at.t);
  at.t += pcm.length / 24000;
}

function startWorker(backend: Backend): Promise<VoiceWorker> {
  const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const send = (m: WorkerIn) => w.postMessage(m);
  let nextId = 1;
  const waiting = new Map<number, (m: WorkerOut) => void>();
  return new Promise((resolve, reject) => {
    w.onmessage = ({ data }: MessageEvent<WorkerOut>) => {
      if (data.type === "ready") {
        resolve({
          backend: data.backend,
          say(text, voice) {
            const id = nextId++;
            const at = { t: 0 };
            const t0 = performance.now();
            let firstMs = 0;
            return new Promise((done, fail) => {
              waiting.set(id, (m) => {
                if (m.type === "chunk") {
                  firstMs ||= performance.now() - t0;
                  playChunk(m.pcm, at);
                } else if (m.type === "done") done({ ratio: m.computeMs / m.audioMs, firstMs });
                else if (m.type === "error") fail(new Error(m.message));
              });
              send({ type: "say", id, text, voice });
            });
          },
        });
      } else if (data.type === "error" && data.id === undefined) {
        reject(new Error(data.message));
        w.terminate();
      } else if ("id" in data && data.id !== undefined) waiting.get(data.id)?.(data);
    };
    send({ type: "init", backend });
  });
}

const fmt = (x: number) => x.toFixed(2).replace(".", ",");

async function refreshPack() {
  const status = await store.status();
  const m = await store.manifest();
  const mb = Math.round(((m?.totalBytes ?? 159e6) + engineFiles().reduce((a, f) => a + f.bytes, 0)) / 1e6);
  const btn = $<HTMLButtonElement>("download");
  $("pack").textContent =
    status === "ready" ? "✓ Οι φωνές είναι στη συσκευή." : status === "partial" ? "Οι φωνές κατέβηκαν μισές." : "Οι φωνές δεν έχουν κατέβει ακόμα.";
  btn.hidden = status === "ready";
  btn.textContent = `Κατέβασε τις φυσικές φωνές (≈${mb} MB, μία φορά). Καλύτερα με Wi-Fi.`;
  $<HTMLButtonElement>("run").disabled = status !== "ready";
  document.querySelectorAll<HTMLButtonElement>("#voices button").forEach((b) => (b.disabled = status !== "ready"));
}

$("download").onclick = async () => {
  const bar = $<HTMLProgressElement>("progress");
  bar.hidden = false;
  $<HTMLButtonElement>("download").disabled = true;
  try {
    await store.download((done, total) => {
      bar.value = done / total;
      $("pack").textContent = `Κατεβαίνουν… ${Math.round((100 * done) / total)}%`;
    });
  } catch (e) {
    alert((e as Error).message);
  }
  $<HTMLButtonElement>("download").disabled = false;
  bar.hidden = true;
  await refreshPack();
};

$("run").onclick = async () => {
  ctx();
  const out = $("results");
  out.innerHTML = "";
  const wanted: Backend[] = "gpu" in navigator ? ["webgpu", "wasm"] : ["wasm"];
  for (const backend of wanted) {
    const box = document.createElement("div");
    out.append(box);
    box.innerHTML = `<p>${backend === "webgpu" ? "Κάρτα γραφικών (WebGPU)" : "Επεξεργαστής (WASM)"}: φορτώνει…</p>`;
    try {
      const w = await startWorker(backend);
      if (w.backend !== backend) {
        box.innerHTML = `<p>WebGPU δεν δούλεψε εδώ.</p>`;
        continue;
      }
      const rows: string[] = [];
      let worst = 0;
      for (const [voice, text] of LINES) {
        const r = await w.say(text, voice);
        worst = Math.max(worst, r.ratio);
        rows.push(`${voice === "nikos" ? "Wolfie" : "Αθηνά"}: ${fmt(r.ratio)}× · πρώτος ήχος σε ${fmt(r.firstMs / 1000)} δ`);
      }
      const ok = worst <= SLOW_RATIO;
      box.innerHTML = `<p>${backend === "webgpu" ? "WebGPU" : "WASM"}</p><div class="big ${ok ? "ok" : "bad"}">${fmt(worst)}× ${ok ? "✓ αρκετά γρήγορο" : "✗ αργό"}</div><small>${rows.join("<br>")}</small>`;
      if (ok && !player) player = Promise.resolve(w);
    } catch (e) {
      box.innerHTML = `<p class="bad">Σφάλμα: ${(e as Error).message}</p>`;
    }
  }
};

function voiceButton(t: Tutor) {
  const b = document.createElement("button");
  b.className = "soft";
  b.textContent = `${t.icon} ${NAMES[t.id] ?? t.name}`;
  b.onclick = async () => {
    ctx();
    b.disabled = true;
    try {
      player ??= startWorker("gpu" in navigator ? "webgpu" : "wasm");
      await (await player).say(t.isWolfie ? LINES[1][1] : SAMPLE, t.voice.neural);
    } catch (e) {
      alert((e as Error).message);
    }
    b.disabled = false;
  };
  return b;
}

$("voices").append(...TUTORS.map(voiceButton));
void refreshPack();
