import type { Kind } from "./kinds";

const SURE = 128;

/** Labels connected areas. Returns each pixel's area number and the sizes. */
function areas(on: (i: number) => boolean, n: number) {
  const label = new Int32Array(n * n).fill(-1);
  const sizes: number[] = [];
  const touchesEdge: boolean[] = [];
  const stack: number[] = [];
  for (let s = 0; s < n * n; s++) {
    if (label[s] >= 0 || !on(s)) continue;
    const id = sizes.length;
    let size = 0;
    let edge = false;
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % n;
      const y = (i / n) | 0;
      size++;
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1) edge = true;
      for (const j of [x > 0 ? i - 1 : -1, x < n - 1 ? i + 1 : -1, y > 0 ? i - n : -1, y < n - 1 ? i + n : -1])
        if (j >= 0 && label[j] < 0 && on(j)) {
          label[j] = id;
          stack.push(j);
        }
    }
    sizes.push(size);
    touchesEdge.push(edge);
  }
  return { label, sizes, touchesEdge };
}

/** Turns the model's three maps (top, bottom, full) into one n x n opacity
 *  mask for the piece asked for, or null when that piece isn't in the photo. */
export function garmentMask(maps: Uint8Array, n: number, kind: Kind): Uint8Array | null {
  const px = n * n;
  const [top, bottom, full] = [0, 1, 2].map((c) => maps.subarray(c * px, (c + 1) * px));
  const both = () => Uint8Array.from(top, (t, i) => Math.min(255, t + bottom[i]));
  // The model sometimes calls a long coat or skirt a full-length piece, and a
  // two-tone dress a top and bottom, so there is a second place to look.
  const tries: (() => Uint8Array)[] =
    kind === "dress" ? [() => full, both]
    : kind === "bottom" || kind === "skirt" ? [() => bottom, () => full]
    : kind === "top" || kind === "jacket" ? [() => top, () => full]
    : [];

  const enough = px * 0.008;
  const map = tries.map((t) => t()).find((m) => m.reduce((c, v) => c + (v >= SURE ? 1 : 0), 0) > enough);
  if (!map) return null;

  // Drop specks, but keep real second parts (a leg behind a bag, an open jacket).
  const found = areas((i) => map[i] >= SURE, n);
  const biggest = Math.max(...found.sizes);
  const keep = new Uint8Array(px);
  for (let i = 0; i < px; i++) if (found.label[i] >= 0 && found.sizes[found.label[i]] >= biggest * 0.08) keep[i] = 1;

  // Fill pinholes such as buttons and logos.
  const gaps = areas((i) => !keep[i], n);
  const hole = (i: number) => gaps.label[i] >= 0 && !gaps.touchesEdge[gaps.label[i]] && gaps.sizes[gaps.label[i]] < px * 0.002;

  const out = new Uint8Array(px);
  for (let i = 0; i < px; i++) {
    if (hole(i)) {
      out[i] = 255;
      continue;
    }
    const x = i % n;
    const near = keep[i] || (x > 0 && keep[i - 1]) || (x < n - 1 && keep[i + 1]) || (i >= n && keep[i - n]) || (i < px - n && keep[i + n]);
    if (!near) continue;
    // Pull the edge in slightly so no halo of the old background shows.
    const t = Math.min(1, Math.max(0, (map[i] / 255 - 0.45) / 0.35));
    out[i] = Math.round(255 * t * t * (3 - 2 * t));
  }
  return out;
}
