// Talks to public/garment-worker.mjs.
const SIZE = 768;
export const MODEL_SIZE = SIZE;

type Job = { resolve: (m: Uint8Array) => void; reject: (e: Error) => void };
let worker: Worker | null = null;
let nextId = 0;
const jobs = new Map<number, Job>();
let onProgress: ((v: number) => void) | null = null;

export const watchDownload = (fn: ((v: number) => void) | null) => { onProgress = fn; };

function start() {
  if (worker) return worker;
  const w = new Worker("/garment-worker.mjs", { type: "module" });
  w.onmessage = ({ data }) => {
    if (data.type === "progress") return onProgress?.(data.value);
    const job = jobs.get(data.id);
    jobs.delete(data.id);
    if (data.type === "done") job?.resolve(data.maps);
    else job?.reject(new Error(data.message));
  };
  w.onerror = () => {
    for (const j of jobs.values()) j.reject(new Error("worker failed"));
    jobs.clear();
    w.terminate();
    worker = null;
  };
  return (worker = w);
}

/** Starts the one-time download early, while the person is still choosing. */
export const warmUp = () => start().postMessage({ type: "warm" });

// One photo often gives several pieces, so remember the last answer.
let last: { src: string; maps: Promise<Uint8Array> } | null = null;

export function findClothes(src: string, picture: CanvasImageSource): Promise<Uint8Array> {
  if (last?.src === src) return last.maps;
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(picture, 0, 0, SIZE, SIZE);
  const rgba = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const maps = new Promise<Uint8Array>((resolve, reject) => {
    const id = nextId++;
    jobs.set(id, { resolve, reject });
    start().postMessage({ type: "segment", id, rgba });
  });
  last = { src, maps };
  maps.catch(() => { if (last?.maps === maps) last = null; });
  return maps;
}
