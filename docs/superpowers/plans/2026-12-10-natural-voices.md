# Natural Greek Voices Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** All six teachers speak with natural female Greek voices and Wolfie with the male voice Nikos. Speech
runs on the device with Pocket TTS Greek, and falls back to gender-correct device voices. Wolfie asks friendly,
direct questions, and no AI output is in Greeklish.

**Architecture:**
- An offline Python tool builds a voice pack (int8 ONNX graphs, tokenizer vocab, one voice state per character,
  golden fixtures). The pack is committed under `public/voices/`.
- A TypeScript synthesizer runs the Pocket TTS loop on `onnxruntime-web` inside a Web Worker. A neural `Speaker`
  plays its audio with the existing `Speaker` interface, so the engine barely changes.
- Prompt and validator changes cover Wolfie's style and Greeklish.

**Tech Stack:** Python 3 (pocket-tts 4.0.1, torch CPU, onnxruntime, onnx, sentencepiece) for the tool only;
`onnxruntime-web` in the browser and `onnxruntime-node` in tests; Web Audio; the existing Vite/Preact/Vitest/
Playwright stack.

**Spec:** `docs/superpowers/specs/2026-12-10-voices-design.md`

## Global Constraints

- **Model:** `myned-ai/pocket-tts-greek`, 6-layer, CC BY 4.0. ONNX graphs from `MaTsaou/pocket-tts-greek-onnx`
  (CC BY 4.0), pinned to a commit revision and checked against the README's SHA-256 values.
- **Voice map:**

  | Character | Voice |
  |---|---|
  | Nora | `eleni` |
  | Lulu | `katerina` |
  | Athena | `athina` |
  | Iris | `sophia` |
  | Zoe | `fleurs_f1` |
  | Mia | `fleurs_f2` |
  | Wolfie | `nikos` |

  The two FLEURS voices are female clips from `google/fleurs` el_gr (CC BY 4.0), each ≥ 10 s with SNR ≥ 38 dB,
  chosen so their median F0 differs from the built-in voices by ≥ 15 Hz.
- **Generation:**
  - Constants: sample rate 24000, frame 1920 samples, latent dim 32, EOS threshold −4.0, min 6 frames before
    EOS.
  - Temperature 0.5 for all characters. 0.65 dropped and doubled words in tests.
  - Frames after EOS are taken from pocket-tts `prepare_text_prompt`.
  - Chunks are ≤ 50 tokens. The first letter is capitalised and the Greek `;` is kept.
- **Files:** every committed pack file is < 95 MB. The whole pack is ≤ 160 MB. The pack lives under
  `public/voices/`, is excluded from the service worker's precache, and is stored on the device with the Cache
  API, cache name `msb-voices-v1`.
- **Consent:** nothing downloads without the user's tap. Download card copy is
  «Κατέβασε τις φυσικές φωνές (≈N MB, μία φορά). Καλύτερα με Wi-Fi.»
- **Backup voices:**
  - Teachers use only device voices whose name matches the female list. Wolfie uses only the male list.
  - Female list: `Athina|Melina|Μελίνα|Αθηνά|Maria|Μαρία|female|γυναικ`.
  - Male list: `Stefanos|Στέφανος|Nestoras|Νέστορας|Nikos|Νίκος|male|ανδρ`.
  - Google voices whose name gives no gender count as female, because Google's default Greek voice is female.
  - If no voice of the right kind exists, use the default voice with the tutor's pitch.
- **Speed guard:** if synthesis of the first three lines runs slower than real time × 1.15 (compute time divided
  by audio time > 1.15, counting time already buffered), switch to the backup voice for the session. Show
  «Η συσκευή είναι αργή για τις φυσικές φωνές — χρησιμοποιώ τη φωνή της συσκευής.» once.
- **Wolfie's speech:** polite, friendly and direct («Μπορείς να μου πεις…;»). No filler, never `γουφ` in any
  case or spelling, and no immediate repetition of a word or of a 2–3 word phrase.
- **Greeklish:** a `say` or written `text` counts as Greeklish when, after removing formulas, chemical symbols,
  units, digits and parenthesised Latin terms, ≥ 40 % of its remaining letters (and ≥ 8 letters) are Latin.
  Greeklish output is `bad_output` and gets the existing single retry.
- **Credits** (README «Ευχαριστίες» and Settings): Kyutai Pocket TTS (MIT), myned-ai Pocket TTS Greek
  (CC BY 4.0), MaTsaou ONNX pack (CC BY 4.0), Mozilla Common Voice (CC0), Google FLEURS (CC BY 4.0).

## Review Focus

1. **The tablet can't keep up.** The lesson must never wait silently. The speed guard switches to the device
   voice and says so once. Tested in Task 5.
2. **Download interrupted or out of storage** (quota error, offline mid-download). Keep speaking with the
   backup voice. Never leave a half-written cache that later loads as broken: verify sizes and SHA-256 before
   use. Tested in Task 6.
3. **Text the model reads badly:** digits, `NH₄⁺`, `→`, `%`, very short lines, and a line > 50 tokens.
   Formulas become words, numbers become Greek words, and long lines split into chunks with no lost words.
   Tested in Task 3.
4. **Pause, stop and «Επανάληψη» during neural playback:** pause suspends audio, and stop cancels queued
   synthesis and playback. A stale prefetched line must never be spoken after the user asks a question. Tested in
   Task 5.
5. **Student types in Greeklish** («ti einai i nitropoiisi»). The answer is understood and the reply is in the
   Greek alphabet. Formulas such as `NO₂⁻` are not flagged as Greeklish. Tested in Task 8.

---

### Task 1: Voice pack builder and golden fixtures

**Files:**
- Create: `tools/voices/requirements.txt`, `tools/voices/build_pack.py`, `tools/voices/reference_loop.py`,
  `tools/voices/README.md`
- Create (generated, committed): `public/voices/manifest.json`, `public/voices/*.onnx`,
  `public/voices/tokenizer.json`, `public/voices/states/<voice>.bin`
- Create (generated, committed): `tests/fixtures/voices/golden.json`

**Interfaces:**
- Produces `public/voices/manifest.json`:
  `{ version, sampleRate, frameSamples, latentDim, eosThreshold, minFramesBeforeEos, layers,
  files: {name, bytes, sha256}[], voices: {id: string, file: string, frames: number}[],
  mimiState: {name, shape}[] }`
- Produces `tokenizer.json`: `{ pieces: [piece: string, score: number][], unkId: number,
  normalizer: "nmt_nfkc" }`
- Produces `states/<voice>.bin`, a little-endian float32 blob. Layout: for layer 0..5, the KV cache
  `[2,1,frames,16,64]`. Voice frames are recorded in `manifest.voices[].frames`.
- Produces `golden.json`:
  - For 3 sentences, run at temperature 0 with voice `athina`:
    `{ text, chunks: string[], tokenIds: number[][], eosFrame: number[], frames: number, audioRms: number,
    firstLatents: number[][] }`.
  - Generated by `reference_loop.py` running the same int8 graphs with Python onnxruntime.
  - Plus 200 Greek sentences with their SentencePiece ids:
    `{ tokenizer: {text: string, ids: number[]}[] }`.

- [ ] **Step 1:**
  - `build_pack.py` downloads the pinned ONNX pack and verifies each SHA-256 against the README.
  - It applies `onnxruntime.quantization.quantize_dynamic` (QInt8, MatMul/Gemm only) to `flow_lm_main`,
    `flow_net` and `text_conditioner`. It keeps `mimi_decoder` and `latent_input` FP32.
  - It writes the manifest with sizes and hashes.
- [ ] **Step 2:**
  - Compute voice states with `pocket_tts` 4.0.1 (`get_state_for_audio_prompt`) for the voice map.
  - FLEURS clips are converted to 24 kHz PCM16 first.
  - Write them in the layout above, checking shapes against the FP32 pack's `athina.state.safetensors`, where
    the `athina` state must match within 1e-4.
- [ ] **Step 3:**
  - `reference_loop.py` implements the host loop from the pack README in Python onnxruntime.
  - Gate: at temperature 0, its audio for 3 sentences must match `pocket_tts` PyTorch with the same voice
    within SNR ≥ 25 dB, with equal frame counts ± 2.
  - Run Whisper small (faster-whisper) on int8 output. Gate: ≤ 1 word error per sentence across the 3.
  - Record both results in `tools/voices/README.md`.
- [ ] **Step 4:**
  - Run it. Expected: the pack is built, every file is < 95 MB and the total is ≤ 160 MB.
  - Write the golden fixtures and the 200 tokenizer cases. Sentences come from FLEURS transcripts plus the
    app's lecture fixture.
- [ ] **Step 5:** Commit with `feat(voices): Pocket TTS Greek voice pack and golden fixtures`.

### Task 2: SentencePiece tokenizer in TypeScript

**Files:** Create `src/voice/tokenizer.ts`. Test: `tests/unit/voice-tokenizer.test.ts`.

**Interfaces:** Produces `createTokenizer(json: TokenizerJson): { encode(text: string): number[] }`. It uses
unigram Viterbi over pieces, NFKC normalization, collapses whitespace, prefixes `▁`, and falls back to byte or
`unkId`.

- [ ] **Step 1:** Write the test: for every one of the 200 golden cases, `encode(text)` equals `ids` exactly.
- [ ] **Step 2:** Run `npx vitest run tests/unit/voice-tokenizer.test.ts`. Expected: FAIL, module missing.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run it. Expected: PASS, 200/200.
- [ ] **Step 5:** Commit with `feat(voices): SentencePiece tokenizer`.

### Task 3: Speakable text and chunking

**Files:** Create `src/voice/text.ts`. Test: `tests/unit/voice-text.test.ts`.

**Interfaces:**
- Produces `speakable(text: string): string`. It turns formulas, symbols and units into words, numbers into
  Greek words, and removes emoji and markdown.
- Produces `prepareChunks(text: string, encode): {text: string, framesAfterEos: number}[]`. It is ported from
  pocket-tts `prepare_text_prompt` and `text_chunking.py`: first letter capitalised, chunks ≤ 50 tokens split at
  sentence and then comma boundaries.

- [ ] **Step 1:** Tests:
  - `speakable("NH₄⁺ → NO₂⁻")` contains «αμμώνιο» and «νιτρώδη».
  - `speakable("25%")` is «είκοσι πέντε τοις εκατό».
  - `speakable("Το 2024 είχε 3 στάδια")` has no digits.
  - `prepareChunks` of the 3 golden texts equals `golden.chunks`.
  - A 140-token paragraph gives chunks each ≤ 50 tokens whose concatenated words equal the input words.
  - `prepareChunks("ναι")` gives one chunk.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement it, with a small table of chemistry symbols for the lecture domain (NH₄⁺, NO₂⁻,
  NO₃⁻, N₂, O₂, CO₂, H₂O) plus a generic letter-by-letter fallback.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit with `feat(voices): speakable text and chunking`.

### Task 4: Pocket synthesizer (runtime-agnostic)

**Files:** Create `src/voice/pocket.ts`. Test: `tests/unit/voice-pocket.test.ts` (node environment,
onnxruntime-node).

**Interfaces:**
- Consumes the Task 1 manifest, Task 2 `createTokenizer` and Task 3 `prepareChunks`.
- Produces:
  ```ts
  interface OrtLike {
    InferenceSession: { create(bytes: Uint8Array, opts?: object): Promise<Session> };
    Tensor: new (type: string, data: any, dims: number[]) => any;
  }
  createPocketSynth(opts: { ort: OrtLike; manifest: Manifest; files: Map<string, Uint8Array>;
    temperature?: number; random?: () => number })
    : Promise<{ synthesize(text: string, voice: string,
                           onChunk?: (pcm: Float32Array) => void, signal?: AbortSignal)
                  : Promise<{ pcm: Float32Array; computeMs: number }>;
                dispose(): void }>
  ```

- [ ] **Step 1:** Tests, loading the real pack from `public/voices` and running at temperature 0:
  - Token ids, EOS frame (± 1) and total frames (± 2) match `golden.json`.
  - `firstLatents` match within 2e-2.
  - Audio RMS is within 10 %.
  - Aborting via `signal` rejects with `AbortError` and stops calling the graphs.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:**
  - Implement the loop exactly as `reference_loop.py`: KV caches grow per step, LSD uses one step, noise is
    Gaussian with σ = √temperature via Box–Muller on `random`.
  - Mimi decoding is streamed per frame, with a fresh state per chunk, and `onChunk` is called every 4 frames.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit with `feat(voices): Pocket TTS synthesis loop`.

### Task 5: Voice worker, neural speaker, speed guard, test page

**Files:**
- Create: `src/voice/worker.ts`, `src/voice/neuralSpeaker.ts`, `voice-test.html`, `src/voice/voiceTest.ts`
- Modify: `src/speech/speech.ts` (`Speaker` gains `prepare`), `src/lesson/engine.ts` (prefetch `say` of the next
  two steps), `src/data/tutors.ts` (`voice.neural: string`, `voice.gender: "female"|"male"`),
  `vite.config.ts` (second entry `voice-test.html`; exclude `voices/**` from precache)
- Test: `tests/unit/neural-speaker.test.ts`, `tests/unit/engine.test.ts` (prefetch case)

**Interfaces:**
- Worker protocol:
  - In: `{type:"init", backend:"webgpu"|"wasm"}`, `{type:"say", id, text, voice}`, `{type:"cancel", id}`.
  - Out: `{type:"ready", backend}`, `{type:"chunk", id, pcm}`, `{type:"done", id, computeMs, audioMs}`,
    `{type:"error", id?, message}`.
- `createNeuralSpeaker({ worker, audio: AudioContextLike, fallback: Speaker, onSlow: () => void })`
  returns `Speaker & { prepare(text: string, tutor: Tutor): void }`.
- `Speaker.prepare?(text, tutor)` is optional. The device speaker ignores it.

- [ ] **Step 1:** Tests with a fake worker and fake AudioContext:
  - `speak` resolves after the last chunk has played.
  - `prepare` then `speak` of the same text sends one `say`.
  - `stop` sends `cancel` for every pending id and resolves the open `speak`.
  - After `stop`, a late `chunk` for a cancelled id is ignored.
  - `pause` calls `suspend` and `resume` calls `resume`.
  - A `done` with `computeMs/audioMs > 1.15` on three lines calls `onSlow` once and routes the following
    `speak` calls to `fallback`.
  - A worker `error` routes that line to `fallback`.
  - Engine test: while step k plays, `prepare` was called with `say` of step k+1.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:**
  - Implement it. The worker imports `onnxruntime-web`. It tries WebGPU when `navigator.gpu` exists, otherwise
    WASM SIMD with 1 thread, because GitHub Pages can't send COOP/COEP headers. Ruling recorded.
  - It reads the pack from the Cache API.
  - `voice-test.html` lets the user download the pack, shows progress, speaks one Athena and one Wolfie
    sentence on each backend, and shows `computeMs/audioMs` per backend in big text.
- [ ] **Step 4:** Run the unit tests, then `npx vite build`. Expected: PASS and the build succeeds.
- [ ] **Step 5:** Commit with `feat(voices): neural speaker in a worker with speed guard and test page`.
  Push so the owner can open `https://zeroking05.github.io/mystudyboard/voice-test.html` on her tablet, and ask
  her for the numbers. Keep executing; her result only matters if both backends are > 1.15 (then the ledger
  records the fallback decision for her).

### Task 6: Download manager, consent card, settings, device-voice gender filter

**Files:**
- Create: `src/voice/pack.ts`, `src/ui/components/VoiceCard.tsx`
- Modify: `src/speech/speech.ts` (gender filter), `src/ui/HomeScreen.tsx` (Settings: «Φυσικές φωνές»,
  «Διαγραφή φωνών», credits), `src/ui/LessonScreen.tsx` and `src/ui/WolfieScreen.tsx` (card plus speaker wiring),
  `src/ui/strings.ts`
- Test: `tests/unit/voice-pack.test.ts`, `tests/unit/speech.test.ts`, `tests/e2e/voices.spec.ts`

**Interfaces:**
- `createPackStore(caches: CacheStorageLike, fetchImpl)` returns:
  - `{ status(): Promise<"none"|"partial"|"ready">, download(onProgress): Promise<void>, files(): Promise<Map>,
    remove(): Promise<void> }`
  - `download` verifies size and SHA-256 per file and deletes a file that fails.
- `pickDeviceVoice(voices, gender, index)` returns `SpeechSynthesisVoice | null`.

- [ ] **Step 1:** Tests:
  - A file with a bad hash is not kept and status stays `"partial"`.
  - A quota error mid-download rejects with a Greek message and keeps the earlier verified files.
  - `pickDeviceVoice` returns no male voice for `female`:

    | Device voices | Gender | Picked |
    |---|---|---|
    | Stefanos, Google Ελληνικά | female | Google Ελληνικά |
    | Stefanos, Google Ελληνικά | male | Stefanos |
    | only Stefanos | female | `null` |

  - e2e with a mocked pack (tiny fake files via route) and a fake worker:
    - The card appears on the first lesson.
    - Tapping it downloads and the card disappears.
    - Refusing keeps the device voice and the lesson plays.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run `npx vitest run && npx playwright test --trace off`. Expected: all pass.
- [ ] **Step 5:** Commit with `feat(voices): download consent, settings and gender-correct device voices`.

### Task 7: Wolfie's personality

**Files:**
- Modify: `src/data/tutors.ts` (Wolfie `style`), `src/ai/prompts.ts` (Wolfie instructions), `src/ai/schema.ts`
  (`cleanWolfieSay`), `src/ai/tutorAi.ts` (apply it to Wolfie outputs)
- Test: `tests/unit/schema.test.ts`, `tests/unit/tutorAi.test.ts`

**Interfaces:** Produces `cleanWolfieSay(s: string): string`. It removes every `γουφ`/`woof`/`γαβ` token in any
case and spelling, and collapses immediately repeated words or 2–3-word phrases. If the cleaned text's first
sentence is a question (it ends in `;`/`?` before any `.`/`!`), it prepends the opener «Έχω μια ερώτηση για σένα.»
(Pocket TTS slurs short lines that open on «Μπορείς…»/«Μου λες…»; with an opener sentence 18/18 ASR checks pass).

- [ ] **Step 1:** Tests:
  - `cleanWolfieSay("Γουφ γουφ! Πες μου, πες μου τι είναι;")` is «Έχω μια ερώτηση για σένα. Πες μου τι είναι;».
  - `cleanWolfieSay("Τέλεια! Μπορείς να μου πεις τι είναι;")` is unchanged.
  - The Wolfie prompt asks for one short friendly sentence before the question.
  - The Wolfie prompts contain «Μπορείς να μου πεις» and «μην επαναλαμβάνεις λέξεις», and do not contain «Γουφ».
  - `wolfieQuestions` output goes through `cleanWolfieSay`.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit with `feat: friendly, direct Wolfie without barking or repeats`.

### Task 8: No Greeklish

**Files:** Modify `src/ai/prompts.ts` (`GREEK_ONLY`), `src/ai/schema.ts` (`isGreeklish`, used in
`normalizeStep`, which throws `bad_output` when any `say` or written text is Greeklish). Test:
`tests/unit/schema.test.ts`, `tests/unit/tutorAi.test.ts`.

**Interfaces:** Produces `isGreeklish(s: string): boolean`, using the rule in Global Constraints.

- [ ] **Step 1:** Tests:
  - `isGreeklish("Ti einai i nitropoiisi kai giati xreiazetai oxygono")` is true.
  - `isGreeklish("Η αμμωνία (NH₄⁺) γίνεται NO₂⁻ με O₂")` is false.
  - `isGreeklish("pH 7")` is false.
  - A step whose `say` is Greeklish makes `normalizeSection` throw `bad_output`.
  - `GREEK_ONLY` mentions «ελληνικό αλφάβητο» and «Greeklish».
  - `answerQuestion` with question «ti einai i nitropoiisi» sends it unchanged, and the system prompt contains
    the Greeklish rule.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement it.
- [ ] **Step 4:** Run it. Expected: PASS.
- [ ] **Step 5:** Commit with `feat: always Greek alphabet, reject Greeklish output`.

### Task 9: Credits, README, full suite, deploy check

**Files:** Modify `README.md` (voices section, download size, credits), `docs/design.md` (pointer to the voice
spec), `.github/workflows/deploy.yml` (no LFS; checks that the pack files exist).

- [ ] **Step 1:** Run `npx vitest run && npx playwright test --trace off`. Expected: all pass.
- [ ] **Step 2:** Run `npx vite build`. Then check that `dist/voices/manifest.json` exists and that `dist/sw.js`
  does not mention `voices/`.
- [ ] **Step 3:** Commit with `docs: voices, credits`. Push, and confirm the deploy workflow succeeds.
