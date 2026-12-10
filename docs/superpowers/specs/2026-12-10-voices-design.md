# Natural Greek voices, Wolfie's personality, no Greeklish — design

Status: approved by owner (voices chosen by ear from samples, 2026-12-10)

## Why

On the owner's device Zoe spoke with a man's voice: the app borrows whatever Greek voices the device has
and hands them out by index, and one of them was male. The owner wants open-source voices that are female
for the six teachers and male for Wolfie, that sound natural (Meta's MMS voice was rejected as
"too robotic"), and that work the same on every friend's tablet.

## Decisions taken with the owner

- **Engine:** Pocket TTS Greek (`myned-ai/pocket-tts-greek`, CC BY 4.0, ~110 M parameters, from Kyutai's
  Pocket TTS, MIT code). It runs in the browser, on the device. No server. No Gemini quota.
- **Teachers:** Pocket TTS female voices. The owner rated them "perfect". She also liked JOY (Piper), which
  stays only as a documented alternative, not built.
- **Wolfie:** Pocket TTS voice **Nikos** ("male, adult, deep, upbeat and friendly"), sample F.
- **Wolfie's words:** friendly and direct. He asks his questions politely («Μπορείς να μου πεις τι είναι η
  νιτροποίηση;»). No filler, no doubled words («πες μου, πες μου»), never a bark («Γουφ»).
- **Backup voice:** while the voice model downloads, or if the device is too slow or fails, the device's own
  voice is used. Teachers only get female device voices, and Wolfie only gets male ones. If the device has
  none of the right kind, use its default Greek voice with the tutor's pitch.
- **No Greeklish:** everything the AI writes or says is in the Greek alphabet. That holds even when the
  student types in Greeklish, which the AI still understands.

## Goals / non-goals / anti-goals

- Goals: the right gender for every character on every device; a natural sound; working offline after the
  one-time download; the lesson never stalls because of the voice.
- Non-goals: voice cloning in the app (voices are prepared ahead of time); choosing voices in Settings;
  English voices.
- Anti-goals: a teacher who sounds male; a lesson that waits silently for speech; a download the user did not
  agree to on mobile data; Wolfie barking or repeating words.

## Approaches considered

1. Filter the device voices by name, female for teachers and male for Wolfie. Free and instant, but it depends
   on what each device has. **Kept as the backup.**
2. Piper voices JOY and Rapunzelina (female, about 63 MB each, light). They have no male Greek voice. Pitch-
   shifting one down for Wolfie sounds wrong. The owner liked JOY, but Pocket TTS covers both genders with one
   model. **Not built.**
3. Meta MMS Greek (male, small). **Rejected by the owner: robotic.**
4. Pocket TTS Greek for everyone (chosen). It is natural and has both genders in one model, so there is one
   download. Cost: about 7× heavier than Piper, so speed on a tablet is the main risk (see "Risks").
5. Gemini TTS with the user's key. It would use up the free daily quota fast. **Rejected.**

## How it works (builder's outline)

- **Model files:** export the Greek model to ONNX: text conditioner, flow LM, flow net, Mimi decoder and
  latent input, following the published FP32 pack `MaTsaou/pocket-tts-greek-onnx`. Quantize the big graphs to
  int8 to keep the download about 100–150 MB. Precompute one voice state per character offline with the Python
  `pocket-tts` package. Host everything on the app's own GitHub Pages site under `voices/`, outside the
  service worker's precache. Store the files on the device with the Cache API after the first download.
- **Voices per character:**
  - Four built-in female voices (Eleni, Athina, Katerina, Sophia), plus two female voices taken from Google
    FLEURS Greek (CC BY 4.0) so each teacher sounds distinct.
  - Nikos for Wolfie.
  - Builder's call, owner can change: Nora→Eleni (calm, warm), Lulu→Katerina (upbeat), Athena→Athina (clear),
    Iris→Sophia (bright), Zoe and Mia→the two FLEURS voices.
- **Runtime:**
  - A Web Worker runs `onnxruntime-web` (WASM, SIMD, threads when allowed). The worker exposes
    `synthesize(text, voiceId) → Float32Array` and streams chunks.
  - The `Speaker` gains a neural backend with the same interface as today (`speak`, `stop`, `pause`, `resume`)
    and plays audio through Web Audio.
  - The engine already knows the section's steps. The speaker pre-synthesizes the next one or two `say` lines
    while the current one plays.
  - Sampling temperature is about 0.5. At 0.65 words were dropped or doubled in tests.
- **Text clean-up before speaking:** chemistry and maths symbols in `say` are spelled out
  (`NH₄⁺` → «αμμώνιο»), and numbers become words. The prompts already ask for spoken text, and the model card
  advises words over digits.
- **Download consent:** the first time a lesson starts, a small card offers «Κατέβασε τις φωνές
  (~N MB, μία φορά)», recommended on Wi-Fi. Until it is done, the backup voice speaks. Settings get
  «Φυσικές φωνές: ενεργές/ανενεργές» and «Διαγραφή φωνών».
- **Speed guard:** the app measures how fast the device synthesizes during the first lines. If the voice
  can't keep up (it would make the lesson wait), it switches to the backup voice for that session and says so
  once.
- **Wolfie's personality:** rewrite Wolfie's persona and prompts. He is friendly and polite («Μπορείς να μου
  πεις…;», «Θα μου εξηγήσεις…;»), direct, with no filler, no repeated words and no «Γουφ». Add a validator that
  removes immediate word repeats and «γουφ» from Wolfie's `say` text.
- **No Greeklish:**
  - Every prompt says to always write in the Greek alphabet, even if the student writes Greeklish, and to
    understand Greeklish input.
  - The validator treats a `say` or written text that is mostly Latin letters as bad output, which triggers
    the existing single retry. It ignores formulas, chemical symbols, units and short Latin terms in
    parentheses.
- **Credits:** README and Settings credit Kyutai Pocket TTS, myned-ai Pocket TTS Greek (CC BY 4.0), Mozilla
  Common Voice and Google FLEURS (CC BY 4.0).

## Risks and how we learn early

- **Tablet speed:** unknown. The first task ships a test page (`/mystudyboard/voice-test.html`) that the owner
  opens on her Lenovo. It downloads the voices, speaks a sentence and shows the speed. If the tablet is too slow
  even with int8 and threads, the fallbacks are, in order:
  - Piper JOY for teachers, with the device male voice for Wolfie (needs the owner's OK).
  - Device voices only.
- **Download size:** if int8 hurts quality, keep FP32 for the decoder only. Report the final size to the owner.

## Left to the builder

The ONNX export and quantization details, the worker protocol, the cache layout, the exact pitch of each
teacher, and the wording of the Greek strings. Each of these gets a ledger ruling.
