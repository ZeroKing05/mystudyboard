/**
 * The ONNX Runtime wasm the natural voice runs on. It is part of the voice download (so it never comes down
 * unasked, e.g. on mobile data), and the worker reads it from the voice cache rather than the network. Devices
 * with WebGPU get the build that runs both WebGPU and plain WASM; the rest get the smaller WASM-only build.
 */
import wasmUrl from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import asyncifyUrl from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import type { Backend } from "./neuralSpeaker";
import type { PackExtra } from "./pack";

/** Sizes of the two builds, measured when the app is built (see vite.config.ts). */
declare const __ORT_WASM_BYTES__: { wasm: number; asyncify: number };

/** The backend to try first on this device. */
export const preferredBackend = (): Backend => ("gpu" in navigator ? "webgpu" : "wasm");

/** The wasm file for a backend, as an absolute URL with its size. */
export function ortWasm(backend: Backend): PackExtra {
  const webgpu = backend === "webgpu";
  return {
    url: new URL(webgpu ? asyncifyUrl : wasmUrl, self.location.href).pathname,
    bytes: webgpu ? __ORT_WASM_BYTES__.asyncify : __ORT_WASM_BYTES__.wasm,
  };
}

/** Every engine file the natural voice may need on this device: what the voice download includes. */
export function engineFiles(): PackExtra[] {
  return preferredBackend() === "webgpu" ? [ortWasm("webgpu"), ortWasm("wasm")] : [ortWasm("wasm")];
}
