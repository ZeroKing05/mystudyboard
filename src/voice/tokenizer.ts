/**
 * SentencePiece unigram encoder for the Pocket TTS Greek vocabulary, matching
 * `SentencePieceProcessor.encode` on the model built by tools/voices/build_pack.py.
 */

/** Piece types as SentencePiece numbers them. */
const NORMAL = 1;
const USER_DEFINED = 4;
const BYTE = 6;
/** SentencePiece's penalty for an unknown character, below the lowest piece score. */
const UNK_PENALTY = 10;
const SPACE = "▁";

export interface TokenizerJson {
  /** [piece, score, type] in id order. */
  pieces: [string, number, number][];
  unkId: number;
  byteFallback: boolean;
  addDummyPrefix: boolean;
  removeExtraWhitespaces: boolean;
  normalizer: string;
}

export interface Tokenizer {
  encode(text: string): number[];
  /** SentencePiece decode: pieces joined, ▁ read as a space, the dummy-prefix space dropped. */
  decode(ids: number[]): string;
}

const f32 = Math.fround;

export function createTokenizer(json: TokenizerJson): Tokenizer {
  if (json.normalizer !== "identity") throw new Error(`unsupported normalizer ${json.normalizer}`);
  const ids = new Map<string, number>();
  const bytes = new Map<number, number>();
  let minScore = Infinity;
  let maxScore = -Infinity;
  let maxLen = 1;
  json.pieces.forEach(([piece, score, type], id) => {
    if (type === NORMAL || type === USER_DEFINED) {
      ids.set(piece, id);
      maxLen = Math.max(maxLen, Array.from(piece).length);
    }
    if (type === NORMAL) {
      minScore = Math.min(minScore, score);
      maxScore = Math.max(maxScore, score);
    }
    if (type === BYTE) bytes.set(parseInt(piece.slice(3, 5), 16), id);
  });
  const unkScore = f32(minScore - UNK_PENALTY);
  const encoder = new TextEncoder();

  function normalize(text: string): string {
    if (!text) return "";
    let t = text;
    if (json.removeExtraWhitespaces) t = t.trim().replace(/ +/g, " ");
    if (!t) return "";
    if (json.addDummyPrefix) t = " " + t;
    return t.replaceAll(" ", SPACE);
  }

  function encode(text: string): number[] {
    const chars = Array.from(normalize(text));
    const n = chars.length;
    if (n === 0) return [];
    // best[i]: best path covering chars[0..i)
    const score = new Array<number>(n + 1).fill(-Infinity);
    const from = new Array<number>(n + 1).fill(-1);
    const via = new Array<number>(n + 1).fill(-1);
    score[0] = 0;
    for (let i = 0; i < n; i++) {
      if (from[i] === -1 && i > 0) continue;
      let single = false;
      let piece = "";
      for (let len = 1; len <= maxLen && i + len <= n; len++) {
        piece += chars[i + len - 1];
        const id = ids.get(piece);
        if (id === undefined) continue;
        const [, s, type] = json.pieces[id];
        const pieceScore = type === USER_DEFINED ? len * maxScore - 0.1 : s;
        const candidate = f32(pieceScore + score[i]);
        if (from[i + len] === -1 || candidate > score[i + len]) {
          score[i + len] = candidate;
          from[i + len] = i;
          via[i + len] = id;
        }
        if (len === 1) single = true;
      }
      if (!single) {
        const candidate = f32(unkScore + score[i]);
        if (from[i + 1] === -1 || candidate > score[i + 1]) {
          score[i + 1] = candidate;
          from[i + 1] = i;
          via[i + 1] = json.unkId;
        }
      }
    }
    const path: [number, number][] = [];
    for (let end = n; end > 0; end = from[end]) path.push([from[end], end]);
    path.reverse();
    const out: number[] = [];
    for (const [start, end] of path) {
      const id = via[end];
      if (id === json.unkId && json.byteFallback) {
        for (const b of encoder.encode(chars.slice(start, end).join(""))) out.push(bytes.get(b) ?? json.unkId);
      } else out.push(id);
    }
    return out;
  }

  const decoder = new TextDecoder();
  const byteOf = new Map<number, number>();
  for (const [b, id] of bytes) byteOf.set(id, b);

  function decode(list: number[]): string {
    let text = "";
    let pending: number[] = [];
    const flush = () => {
      if (pending.length) text += decoder.decode(new Uint8Array(pending));
      pending = [];
    };
    for (const id of list) {
      const b = byteOf.get(id);
      if (b !== undefined) {
        pending.push(b);
        continue;
      }
      flush();
      const [piece, , type] = json.pieces[id] ?? ["", 0, 0];
      if (id === json.unkId) text += " \u2047 ";
      else if (type === NORMAL || type === USER_DEFINED) text += piece;
    }
    flush();
    text = text.replaceAll(SPACE, " ");
    return json.addDummyPrefix && text.startsWith(" ") ? text.slice(1) : text;
  }

  return { encode, decode };
}
