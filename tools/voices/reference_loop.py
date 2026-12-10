"""Reference Pocket TTS Greek host loop on the ONNX graphs (Python onnxruntime).

This is the executable specification that src/voice/pocket.ts ports. It mirrors
pocket_tts 4.0.1 (TTSModel._generate / _autoregressive_generation / _decode_audio_worker)
with the Greek config: no space padding, ';' kept, no terminal punctuation appended,
first letter capitalised, 16 Mimi steps per latent, EOS threshold -4, >= 6 frames before EOS.
"""
import math
import numpy as np
import onnxruntime as ort

SAMPLE_RATE = 24000
FRAME_SAMPLES = 1920
LATENT_DIM = 32
EOS_THRESHOLD = -4.0
MIN_FRAMES_BEFORE_EOS = 6
MIMI_STEPS_PER_LATENT = 16
MIMI_CONTEXT = 250
TOKENS_PER_SECOND = 3.0
GEN_SECONDS_PADDING = 2.0
FRAME_RATE = 12.5
LAYERS = 6


def prepare_text(text: str) -> tuple[str, int]:
    """pocket_tts prepare_text_prompt with the Greek config; returns (text, frames_after_eos)."""
    text = text.strip()
    if not text:
        raise ValueError("empty text")
    text = text.replace("\n", " ").replace("\r", " ").replace("  ", " ")
    frames_after_eos = 3 if len(text.split()) <= 4 else 1
    if not text[0].isupper():
        text = text[0].upper() + text[1:]
    return text, frames_after_eos + 2


class Graphs:
    def __init__(self, folder: str, names: dict[str, str] | None = None):
        names = names or {}
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 4
        def load(n):
            return ort.InferenceSession(f"{folder}/{names.get(n, n + '.onnx')}", opts, providers=["CPUExecutionProvider"])
        self.text = load("text_conditioner")
        self.latent_in = load("latent_input")
        self.lm = load("flow_lm_main")
        self.flow = load("flow_net")
        self.mimi = load("mimi_decoder")
        self.mimi_state_shapes = [(i.name, i.shape) for i in self.mimi.get_inputs()[2:]]
        self.emb_std = None
        self.emb_mean = None


def voice_past(state: dict) -> list[np.ndarray]:
    """Voice state (pocket_tts ModelState as safetensors) -> past KV per layer, sliced to offset."""
    past = []
    for i in range(LAYERS):
        cache = state[f"transformer.layers.{i}.self_attn/cache"]
        off = int(state[f"transformer.layers.{i}.self_attn/offset"][0])
        past.append(np.ascontiguousarray(cache[:, :, :off]).astype(np.float32))
    return past


def lm_step(g: Graphs, x: np.ndarray, past: list[np.ndarray]):
    feeds = {"x": x}
    feeds.update({f"past_{i}": p for i, p in enumerate(past)})
    out = g.lm.run(None, feeds)
    return out[0], float(out[1].reshape(-1)[-1]), out[2:]


def generate_latents(g: Graphs, sp, voice_state: dict, text: str, temp: float, rng: np.random.Generator):
    prepared, frames_after_eos = prepare_text(text)
    ids = sp.encode(prepared)
    emb = g.text.run(None, {"tokens": np.array([ids], dtype=np.int64)})[0]
    _, _, past = lm_step(g, emb, voice_past(voice_state))
    max_gen_len = math.ceil((len(ids) / TOKENS_PER_SECOND + GEN_SECONDS_PADDING) * FRAME_RATE)
    latent = np.full((1, 1, LATENT_DIM), np.nan, dtype=np.float32)
    latents, eos_step = [], None
    for step in range(max_gen_len):
        x = g.latent_in.run(None, {"latent": latent})[0]
        cond, eos_logit, past = lm_step(g, x, past)
        noise = (rng.standard_normal((1, LATENT_DIM)) * math.sqrt(temp)).astype(np.float32)
        vel = g.flow.run(None, {"cond": cond[-1:], "s": np.zeros((1, 1), np.float32),
                                "t": np.ones((1, 1), np.float32), "x": noise})[0]
        nxt = noise + vel
        if eos_logit > EOS_THRESHOLD and eos_step is None and step >= MIN_FRAMES_BEFORE_EOS:
            eos_step = step
        if eos_step is not None and step >= eos_step + frames_after_eos:
            break
        latents.append(nxt[0])
        latent = nxt[None, :, :]
    return {"prepared": prepared, "ids": ids, "eos_step": eos_step, "latents": np.array(latents, np.float32)}


def decode(g: Graphs, latents: np.ndarray, denorm: tuple[np.ndarray, np.ndarray] | None) -> np.ndarray:
    """Mimi decode frame by frame with a fresh state; 5 ms fade-in like pocket_tts."""
    state = {}
    for name, shape in g.mimi_state_shapes:
        dims = [0 if isinstance(d, str) else d for d in shape]
        state[name] = np.zeros(dims, np.float32)
    audio = []
    for k, lat in enumerate(latents):
        x = lat[None, None, :]
        if denorm is not None:
            x = x * denorm[0] + denorm[1]
        feeds = {"latent": x.astype(np.float32), "pos": np.array(k * MIMI_STEPS_PER_LATENT, np.int64)}
        feeds.update(state)
        out = g.mimi.run(None, feeds)
        audio.append(out[0].reshape(-1))
        for (name, _), new in zip(g.mimi_state_shapes, out[1:]):
            state[name] = new
    pcm = np.concatenate(audio) if audio else np.zeros(0, np.float32)
    n = min(SAMPLE_RATE // 200, pcm.size)
    pcm[:n] *= np.linspace(0, 1, SAMPLE_RATE // 200, dtype=np.float32)[:n]
    return pcm
