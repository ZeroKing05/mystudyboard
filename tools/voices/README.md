# Voice pack builder

Builds `public/voices/` (the natural Greek voices) and `tests/fixtures/voices/golden.json` (the numbers the
TypeScript port must match). You only run this when the pack changes; the app just downloads the files.

## Run

```bash
python -m venv venv
venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu
venv/bin/pip install -r tools/voices/requirements.txt
HF_HUB_DISABLE_XET=1 venv/bin/python -I tools/voices/build_pack.py --cache /path/to/cache --check
```

`ffmpeg` must be on the PATH. The cache folder keeps downloads between runs.

## What it does

1. Downloads the ONNX export `MaTsaou/pocket-tts-greek-onnx` at a pinned revision and checks every file's SHA-256.
2. Quantises `flow_lm_main`, `flow_net` and `text_conditioner` to int8 (`text_conditioner` including its
   embedding Gather). `mimi_decoder` and `latent_input` stay float32.
3. Writes `tokenizer.json` (SentencePiece pieces, scores and types; identity normaliser, byte fallback).
4. Makes one voice state per character with `pocket_tts` and stores it as float16 (`states/<id>.bin`, layers 0–5,
   K and V, `[2, 1, frames, 16, 64]`):

   | Character | Voice | Source |
   |---|---|---|
   | Νόρα | `eleni` | built-in `myned-ai/pocket-tts-greek` voice |
   | Λούλου | `katerina` | built-in |
   | Αθηνά | `athina` | built-in |
   | Ίρις | `sophia` | built-in |
   | Ζωή | `fleurs_f1` | FLEURS el_gr test clip `12742747956724181801.wav` (186 Hz, 14.5 s, 29 dB SNR) |
   | Μία | `fleurs_f2` | FLEURS el_gr test clip `17130699631335244890.wav` (220 Hz, 10.2 s, 30 dB SNR) |
   | Wolfie | `nikos` | built-in |

   The FLEURS clips are the lowest- and highest-pitched female clips of at least 10 s with SNR ≥ 28 dB after
   loudness normalisation.
5. Writes `manifest.json` (constants, file list with sizes and hashes, voices).
6. Writes the golden fixtures: 3 synthesis cases (temperature 0), 4 chunking cases and 200 tokenizer cases
   (FLEURS el_gr dev and test sentences plus symbols, digits, emoji and Greeklish).
7. With `--check`: gate 1 compares the float32 ONNX loop to PyTorch `pocket_tts`; gate 2 runs Whisper on int8
   output at temperature 0.5 for four voices.

`reference_loop.py` is the executable spec of the generation loop that `src/voice/pocket.ts` ports.

## Results (last build)

Pack: 13 files, 158.9 MB (largest `flow_lm_main.onnx` 72.3 MB). Rebuilding gives byte-identical files.

Gate 1, float32 ONNX loop vs PyTorch at temperature 0 (athina): SNR 36.7 dB and 48.2 dB, same frame counts (60, 30).

Gate 2, Whisper small on int8 output at temperature 0.5 (Whisper's spelling slips such as ο/ω or η/ι are not
errors, since they sound the same):

| Voice | «Καλημέρα! Σήμερα θα μάθουμε…» | «Η απονιτροποίηση γίνεται…» | «Έχω μια ερώτηση για σένα. Μπορείς…» |
|---|---|---|---|
| athina | λύματα → ρήματα | απονιτροποίηση → απονητροπής | clear |
| nikos | λύματα → λήματα | απονιτροποίηση → απονητροπής | clear (νιτροποίηση → τροπίηση) |
| fleurs_f1 | Καλημέρα, πώς, λύματα misheard | οξυγόνο → οξυβόνω | clear |
| fleurs_f2 | πώς, λύματα misheard | clear | clear (νιτροποίηση → τροπίηση) |

Whisper small mishears the same domain words for every voice, so the owner's ear is the real check, on the voice
test page.

## Known weakness

A very short line that starts straight with a question such as «Μπορείς να μου πεις…» or «Μου λες…» can come out
slurred (the same happens in PyTorch, so it is the model, not the export). With one short sentence before the
question it is clear: 18 of 18 Whisper checks against 15 of 18. That is why Wolfie opens with a friendly sentence.

## Licences

- Model: `myned-ai/pocket-tts-greek`, CC BY 4.0, based on Kyutai Pocket TTS (code MIT).
- ONNX export: `MaTsaou/pocket-tts-greek-onnx`.
- Voice prompts for Ζωή and Μία: Google FLEURS, CC BY 4.0.
