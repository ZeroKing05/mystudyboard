"""Builds MyStudyBoard's voice pack (public/voices) and golden fixtures (tests/fixtures/voices).

Usage (from the repo root, in a venv with tools/voices/requirements.txt, ffmpeg on PATH):
    HF_HUB_DISABLE_XET=1 python tools/voices/build_pack.py --cache /tmp/msb-voice-cache [--check]

Steps: download the pinned Pocket TTS Greek ONNX pack and verify it, quantize the large graphs to
int8, compute one voice state per character with pocket-tts, export the tokenizer as JSON, write
the manifest, and write golden fixtures produced by reference_loop.py on the int8 graphs.
"""
import argparse
import csv
import glob
import hashlib
import io
import json
import math
import os
import shutil
import subprocess
import sys
import tarfile
import urllib.request

import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
import reference_loop as R  # noqa: E402

PACK_REPO = "MaTsaou/pocket-tts-greek-onnx"
PACK_REV = "57b5be221c9b5ecf498ceac722522526ced82619"
PACK_SHA256 = {
    "flow_lm_main.onnx": "4ce2e2f501d19adae8a2760287bf04f61ecb6fcb3b3a8fb39c362e13ab5bf127",
    "flow_net.onnx": "779de8503d1f1cde48811e1c89bf2a33aac3a080828c47200b77edf6ff96f964",
    "mimi_decoder.onnx": "c42e84ae52eb2e1614c5c9c53b35ac61160ee1e5abbff556699c77c25052ebdd",
    "text_conditioner.onnx": "f2f2db403a9bf4dd89359aed243b8b9e5eb8789b02dc727277adfbe4d9db73a9",
    "latent_input.onnx": "bc76e544854c1fc25169b2c5161f2c087c8f66da3396c7845a248b3a7f4681ce",
    "tokenizer.model": "33f5bc407cab4d5277fee30cd880bb637f5d59a2e699938864e166caca95a361",
    "athina.state.safetensors": "8a65cf24f476009c0618b4945ca37808616e683c423e3f3d5bce13494df3ca4c",
}
QUANTIZE = ["flow_lm_main", "flow_net", "text_conditioner"]
KEEP_FP32 = ["mimi_decoder", "latent_input"]
GREEK_CFG = "hf://myned-ai/pocket-tts-greek/greek.yaml"
BUILTIN = ["eleni", "athina", "katerina", "sophia", "nikos"]
FLEURS = "https://huggingface.co/datasets/google/fleurs/resolve/main/data/el_gr"
VERSION = "pocket-greek-int8-v1"
MAX_FILE_BYTES = 95 * 1024 * 1024
MAX_PACK_BYTES = 160 * 1024 * 1024

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(REPO, "public", "voices")
FIXTURES = os.path.join(REPO, "tests", "fixtures", "voices")

GOLDEN_TEXTS = [
    "Καλημέρα! Σήμερα θα μάθουμε πώς απομακρύνεται το άζωτο από τα λύματα.",
    "Μπορείς να μου πεις τι είναι η νιτροποίηση;",
    "ναι",
]
CHUNK_TEXTS = GOLDEN_TEXTS + [
    "Η νιτροποίηση γίνεται σε δύο στάδια, πρώτα η αμμωνία γίνεται νιτρώδη και μετά νιτρικά, "
    "με τη βοήθεια αερόβιων βακτηρίων που χρειάζονται οξυγόνο. Η απονιτροποίηση γίνεται χωρίς "
    "οξυγόνο, σε ανοξικές συνθήκες, όπου τα βακτήρια μετατρέπουν τα νιτρικά σε αέριο άζωτο που "
    "φεύγει στην ατμόσφαιρα. Έτσι το άζωτο απομακρύνεται από τα λύματα και δεν προκαλεί "
    "ευτροφισμό στα ποτάμια, στις λίμνες και στη θάλασσα, κάτι πολύ σημαντικό για το περιβάλλον.",
]
EXTRA_TOKENIZER_TEXTS = [
    "NH₄⁺ → NO₂⁻ → NO₃⁻", "Το 2024 είχε 3 στάδια; Ναι!", "  δύο   κενά ", "25% και 3,5 mg/L",
    "Τι είναι η νιτροποίηση;", "Ξέχασες: αερόβιες συνθήκες (O₂)", "😀 Μπράβο!", "ΑΖΩΤΟ, άζωτο, Άζωτο.",
    "ti einai i nitropoiisi", "Λύματα – «ευτροφισμός» … τέλος",
]


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def fetch(url, dest):
    if not os.path.exists(dest):
        print("download", url, flush=True)
        tmp = dest + ".part"
        with urllib.request.urlopen(url) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f)
        os.replace(tmp, dest)
    return dest


def download_pack(cache):
    folder = os.path.join(cache, "pack")
    os.makedirs(folder, exist_ok=True)
    for name, digest in PACK_SHA256.items():
        path = fetch(f"https://huggingface.co/{PACK_REPO}/resolve/{PACK_REV}/{name}", os.path.join(folder, name))
        if sha256(path) != digest:
            os.remove(path)
            raise SystemExit(f"SHA-256 mismatch for {name}")
    return folder


def quantize(pack, out):
    from onnxruntime.quantization import QuantType, quantize_dynamic

    for g in QUANTIZE:
        ops = ["MatMul", "Gemm"] + (["Gather"] if g == "text_conditioner" else [])
        quantize_dynamic(f"{pack}/{g}.onnx", f"{out}/{g}.onnx", weight_type=QuantType.QInt8,
                         op_types_to_quantize=ops)
    for g in KEEP_FP32:
        shutil.copy(f"{pack}/{g}.onnx", f"{out}/{g}.onnx")


def median_f0(pcm, sr):
    pcm = pcm.astype(np.float32)
    pcm = pcm / (np.abs(pcm).max() + 1e-9)
    n, hop, f0 = int(sr * 0.04), int(sr * 0.01), []
    for i in range(0, len(pcm) - n, hop):
        fr = pcm[i:i + n] - pcm[i:i + n].mean()
        if np.sqrt((fr ** 2).mean()) < 0.05:
            continue
        ac = np.correlate(fr, fr, "full")[n - 1:]
        lo, hi = sr // 400, sr // 70
        k = lo + int(np.argmax(ac[lo:hi]))
        if ac[k] > 0.45 * ac[0]:
            f0.append(sr / k)
    return float(np.median(f0)) if f0 else 0.0


def to_pcm24k(src, dest):
    subprocess.run(["ffmpeg", "-v", "quiet", "-y", "-i", src, "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le",
                    "-af", "loudnorm=I=-20", dest], check=True)
    return dest


def read_wav(path):
    import scipy.io.wavfile as w

    sr, x = w.read(path)
    return sr, x.astype(np.float32)


def snr_db(pcm, sr):
    n = int(sr * 0.04)
    rms = np.array([np.sqrt((pcm[i:i + n] ** 2).mean()) for i in range(0, len(pcm) - n, n)])
    return 20 * math.log10(np.percentile(rms, 90) / (np.percentile(rms, 10) + 1e-6))


def pick_fleurs_women(cache):
    """Two female FLEURS el_gr test-split clips (>= 10 s, SNR >= 28 dB after loudness normalisation):
    the lowest- and the highest-pitched, so they are two different speakers. FLEURS Greek has few
    female speakers (median F0 182-222 Hz), so pitch distance to the built-in voices can't be enforced."""
    tsv = fetch(f"{FLEURS}/test.tsv", os.path.join(cache, "fleurs-test.tsv"))
    tgz = fetch(f"{FLEURS}/audio/test.tar.gz", os.path.join(cache, "fleurs-test.tar.gz"))
    folder = os.path.join(cache, "fleurs-test")
    if not glob.glob(f"{folder}/**/*.wav", recursive=True):
        with tarfile.open(tgz) as t:
            t.extractall(folder, filter="data")
    files = {os.path.basename(p): p for p in glob.glob(f"{folder}/**/*.wav", recursive=True)}
    rows = [r for r in csv.reader(open(tsv, encoding="utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE)
            if len(r) == 7 and r[6] == "FEMALE" and r[1] in files]
    cands = []
    for r in sorted(rows, key=lambda r: r[1]):
        pcm_path = to_pcm24k(files[r[1]], os.path.join(cache, "fleurs-test-" + r[1]))
        sr, x = read_wav(pcm_path)
        dur, snr = len(x) / sr, snr_db(x / 32768.0, sr)
        if dur >= 10 and snr >= 28:
            cands.append((r[1], pcm_path, median_f0(x, sr), dur, snr))
    if len(cands) < 2:
        raise SystemExit("not enough clean female FLEURS clips")
    cands.sort(key=lambda c: (c[2], -c[4], c[0]))
    return [cands[0], cands[-1]]


def state_arrays(model, source, tmp):
    from pocket_tts.models.model_state import export_model_state
    from safetensors.numpy import load_file

    export_model_state(model.get_state_for_audio_prompt(source), tmp)
    return load_file(tmp)


def write_state(arrs, path):
    """Little-endian float16 blob: layers 0..5, each KV cache [2,1,frames,16,64] sliced to its offset."""
    past = R.voice_past(arrs)
    frames = past[0].shape[2]
    with open(path, "wb") as f:
        for p in past:
            assert p.shape == (2, 1, frames, 16, 64), p.shape
            f.write(p.astype("<f2").tobytes())
    return frames


def tokenizer_json(model_path):
    from sentencepiece import sentencepiece_model_pb2 as pb

    m = pb.ModelProto()
    m.ParseFromString(open(model_path, "rb").read())
    ns = m.normalizer_spec
    return {
        "pieces": [[p.piece, p.score, p.type] for p in m.pieces],
        "unkId": m.trainer_spec.unk_id,
        "byteFallback": m.trainer_spec.byte_fallback,
        "addDummyPrefix": ns.add_dummy_prefix,
        "removeExtraWhitespaces": ns.remove_extra_whitespaces,
        "normalizer": ns.name,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", required=True)
    ap.add_argument("--check", action="store_true", help="also run the quality gates")
    a = ap.parse_args()
    os.makedirs(a.cache, exist_ok=True)
    pack = download_pack(a.cache)

    if os.path.isdir(OUT):
        shutil.rmtree(OUT)
    os.makedirs(f"{OUT}/states")
    os.makedirs(FIXTURES, exist_ok=True)
    quantize(pack, OUT)
    with open(f"{OUT}/tokenizer.json", "w", encoding="utf-8") as f:
        json.dump(tokenizer_json(f"{pack}/tokenizer.model"), f, ensure_ascii=False, separators=(",", ":"))

    import torch
    from pocket_tts import TTSModel
    from safetensors.numpy import load_file

    torch.manual_seed(0)
    model = TTSModel.load_model(config=GREEK_CFG, temp=0.0)
    builtin_f0, voices, sources = {}, [], {}
    for name in BUILTIN:
        src = f"hf://myned-ai/pocket-tts-greek/voices/{name}.wav"
        from pocket_tts.utils.utils import download_if_necessary

        sr, x = read_wav(to_pcm24k(str(download_if_necessary(src)), os.path.join(a.cache, f"{name}.wav")))
        builtin_f0[name] = median_f0(x, sr)
        sources[name] = src
    women = pick_fleurs_women(a.cache)
    print('built-in F0:', {k: round(v) for k, v in builtin_f0.items()})
    for i, (wav, path, f0, dur, snr) in enumerate(women, 1):
        sources[f"fleurs_f{i}"] = path
        print(f"fleurs_f{i}: {wav} F0 {f0:.0f} Hz, {dur:.1f} s, SNR {snr:.0f} dB")
    for vid, src in sources.items():
        arrs = state_arrays(model, src, os.path.join(a.cache, f"{vid}.state.safetensors"))
        if vid == "athina":
            ref = load_file(f"{pack}/athina.state.safetensors")
            for k in ref:
                if k.endswith("/cache"):
                    off = int(ref[k.replace("/cache", "/offset")][0])
                    diff = np.abs(arrs[k][:, :, :off] - ref[k][:, :, :off]).max()
                    assert diff < 1e-4, f"athina state differs from the pack: {diff}"
        frames = write_state(arrs, f"{OUT}/states/{vid}.bin")
        voices.append({"id": vid, "file": f"states/{vid}.bin", "frames": frames,
                       "source": os.path.basename(src) if vid.startswith("fleurs") else src})

    files = []
    for path in sorted(glob.glob(f"{OUT}/**/*", recursive=True)):
        if os.path.isfile(path) and not path.endswith("manifest.json"):
            size = os.path.getsize(path)
            assert size < MAX_FILE_BYTES, f"{path} is {size} bytes"
            files.append({"name": os.path.relpath(path, OUT), "bytes": size, "sha256": sha256(path)})
    total = sum(f["bytes"] for f in files)
    assert total <= MAX_PACK_BYTES, f"pack is {total} bytes"
    g = R.Graphs(OUT)
    manifest = {
        "version": VERSION, "sampleRate": R.SAMPLE_RATE, "frameSamples": R.FRAME_SAMPLES,
        "latentDim": R.LATENT_DIM, "eosThreshold": R.EOS_THRESHOLD,
        "minFramesBeforeEos": R.MIN_FRAMES_BEFORE_EOS, "mimiStepsPerLatent": R.MIMI_STEPS_PER_LATENT,
        "tokensPerSecond": R.TOKENS_PER_SECOND, "genSecondsPadding": R.GEN_SECONDS_PADDING,
        "frameRate": R.FRAME_RATE, "layers": R.LAYERS, "stateDtype": "float16",
        "mimiState": [{"name": n, "shape": [d if isinstance(d, int) else 0 for d in s]} for n, s in g.mimi_state_shapes],
        "files": files, "totalBytes": total, "voices": voices,
        "source": {"pack": f"{PACK_REPO}@{PACK_REV}", "model": "myned-ai/pocket-tts-greek"},
    }
    with open(f"{OUT}/manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    print(f"pack: {len(files)} files, {total / 1e6:.1f} MB")

    write_golden(g, pack, model)
    if a.check:
        check_quality(g, model, a.cache)


def load_state_bin(vid):
    raw = np.fromfile(f"{OUT}/states/{vid}.bin", dtype="<f2").astype(np.float32)
    frames = raw.size // (R.LAYERS * 2 * 16 * 64)
    past = raw.reshape(R.LAYERS, 2, 1, frames, 16, 64)
    return {**{f"transformer.layers.{i}.self_attn/cache": past[i] for i in range(R.LAYERS)},
            **{f"transformer.layers.{i}.self_attn/offset": np.array([frames]) for i in range(R.LAYERS)}}


def write_golden(g, pack, model):
    import sentencepiece as spm
    from pocket_tts.models.text_chunking import split_into_best_sentences

    sp = spm.SentencePieceProcessor(model_file=f"{pack}/tokenizer.model")
    st = load_state_bin("athina")
    synth = []
    for text in GOLDEN_TEXTS:
        r = R.generate_latents(g, sp, st, text, 0.0, np.random.default_rng(0))
        pcm = R.decode(g, r["latents"], None)
        synth.append({"text": text, "prepared": r["prepared"], "tokenIds": r["ids"], "eosFrame": r["eos_step"],
                      "frames": int(len(r["latents"])), "audioRms": float(np.sqrt((pcm ** 2).mean())),
                      "firstLatents": r["latents"][:3].round(6).tolist()})
    chunks = [{"text": t, "chunks": split_into_best_sentences(model.flow_lm.conditioner.tokenizer, t, 50, False,
                                                              False, False, True, {})} for t in CHUNK_TEXTS]
    rows = []
    for split in ["dev", "test"]:
        path = fetch(f"{FLEURS}/{split}.tsv", os.path.join(os.path.dirname(pack), f"fleurs-{split}.tsv"))
        rows += [r for r in csv.reader(open(path, encoding="utf-8"), delimiter="\t", quoting=csv.QUOTE_NONE) if len(r) == 7]
    texts = list(dict.fromkeys([r[2] for r in rows]))[:190] + EXTRA_TOKENIZER_TEXTS
    tok = [{"text": t, "ids": sp.encode(t)} for t in texts]
    with open(f"{FIXTURES}/golden.json", "w", encoding="utf-8") as f:
        json.dump({"synth": synth, "chunks": chunks, "tokenizer": tok}, f, ensure_ascii=False)
    print(f"golden: {len(synth)} synth, {len(chunks)} chunk, {len(tok)} tokenizer cases")


def check_quality(g, model, cache):
    """Gate 1: fp32 pack loop vs PyTorch (SNR). Gate 2: Whisper on int8 output at temperature 0.5."""
    import sentencepiece as spm
    from faster_whisper import WhisperModel

    sp = spm.SentencePieceProcessor(model_file=f"{cache}/pack/tokenizer.model")
    fp32 = R.Graphs(f"{cache}/pack")
    st = load_state_bin("athina")
    ref_state = model.get_state_for_audio_prompt(f"{cache}/pack/athina.state.safetensors")
    for text in GOLDEN_TEXTS[:2]:
        ref = model.generate_audio(ref_state, text, copy_state=True).numpy()
        r = R.generate_latents(fp32, sp, st, text, 0.0, np.random.default_rng(0))
        pcm = R.decode(fp32, r["latents"], None)
        n = min(len(pcm), len(ref))
        snr = 10 * math.log10((ref[:n] ** 2).sum() / (((pcm[:n] - ref[:n]) ** 2).sum() + 1e-12))
        print(f"gate1 fp32 loop vs PyTorch: SNR {snr:.1f} dB, frames {len(r['latents'])} vs {len(ref) / 1920:.0f}")
    asr = WhisperModel("small", device="cpu", compute_type="int8")
    import scipy.signal as sg

    for vid in ["athina", "nikos", "fleurs_f1", "fleurs_f2"]:
        st = load_state_bin(vid)
        for text in GOLDEN_TEXTS[:1] + ["Η απονιτροποίηση γίνεται χωρίς οξυγόνο, σε ανοξικές συνθήκες.",
                                                 "Έχω μια ερώτηση για σένα. Μπορείς να μου πεις τι είναι η νιτροποίηση;"]:
            r = R.generate_latents(g, sp, st, text, 0.5, np.random.default_rng(1))
            pcm = R.decode(g, r["latents"], None)
            audio16 = sg.resample_poly(pcm, 2, 3).astype(np.float32)
            heard = " ".join(s.text.strip() for s in asr.transcribe(audio16, language="el", beam_size=5)[0])
            print(f"gate2 {vid}: {text!r} -> {heard!r}")


if __name__ == "__main__":
    main()
