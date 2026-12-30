// Runs the clothing model away from the page so the page never freezes.
// Plain JavaScript on purpose: it is served as is, not bundled.
import * as ort from "/ort/ort.wasm.min.mjs";

const MODEL = "/models/garments-v1.onnx"; // rename the file when the model changes
const CACHE = "garment-model";
const SIZE = 768;

ort.env.logLevel = "error";
ort.env.wasm.wasmPaths = "/ort/";
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(8, Math.max(1, navigator.hardwareConcurrency || 1)) : 1;

async function download() {
  const cache = await caches.open(CACHE).catch(() => null);
  const hit = await cache?.match(MODEL);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(MODEL);
  if (!res.ok) throw new Error(`model ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 44_300_000;
  const reader = res.body.getReader();
  const parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    postMessage({ type: "progress", value: Math.min(1, got / total) });
  }
  const blob = new Blob(parts);
  await cache?.put(MODEL, new Response(blob)).catch(() => {});
  return blob.arrayBuffer();
}

let session;
const load = () => (session ??= download()
  .then((bytes) => ort.InferenceSession.create(bytes, { executionProviders: ["wasm"], logSeverityLevel: 3 }))
  .catch((e) => { session = undefined; throw e; }));

/** Returns three SIZE x SIZE maps (top, bottom, full) of 0-255 confidence. */
async function segment(rgba) {
  const s = await load();
  const n = SIZE * SIZE;
  const input = new Float32Array(3 * n);
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) input[c * n + i] = rgba[i * 4 + c] / 127.5 - 1;
  const out = await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]) });
  const logits = out[s.outputNames[0]].data;
  const maps = new Uint8Array(3 * n);
  for (let i = 0; i < n; i++) {
    const e = [0, 1, 2, 3].map((c) => Math.exp(Math.min(40, Math.max(-40, logits[c * n + i]))));
    const sum = e[0] + e[1] + e[2] + e[3];
    for (let c = 0; c < 3; c++) maps[c * n + i] = Math.round((255 * e[c + 1]) / sum);
  }
  return maps;
}

let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  if (data.type === "warm") return void load().catch(() => {});
  queue = queue.then(async () => {
    try {
      const maps = await segment(data.rgba);
      postMessage({ type: "done", id: data.id, maps }, [maps.buffer]);
    } catch (e) {
      postMessage({ type: "failed", id: data.id, message: String(e) });
    }
  });
};
