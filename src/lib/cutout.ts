/** Makes a flat studio background transparent by flooding in from the edges.
 *  Returns null when the background isn't flat (street shots) or the result
 *  looks wrong, so the caller keeps the original photo. Pure function. */
export function cutFlatBackground(px: Uint8ClampedArray, w: number, h: number) {
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);

  const clear = border.filter((i) => px[i * 4 + 3] < 20).length;
  const alreadyCut = clear > border.length * 0.5;

  const median = [0, 1, 2].map((c) => border.map((i) => px[i * 4 + c]).sort((a, b) => a - b)[border.length >> 1]);
  const fromBg = (i: number) =>
    Math.max(...[0, 1, 2].map((c) => Math.abs(px[i * 4 + c] - median[c])));
  const flat = border.filter((i) => fromBg(i) < 24).length;
  if (!alreadyCut && flat < border.length * 0.6) return null;

  const out = new Uint8ClampedArray(px);
  if (!alreadyCut) {
    const gone = new Uint8Array(w * h);
    const stack = border.filter((i) => fromBg(i) < 16);
    for (const i of stack) gone[i] = 1;
    const step = (from: number, to: number) => {
      if (gone[to]) return;
      // Close to the backdrop colour, or a soft shadow fading gradually from it.
      const jump = Math.max(...[0, 1, 2].map((c) => Math.abs(px[from * 4 + c] - px[to * 4 + c])));
      const d = fromBg(to);
      if (d < 14 || (d < 34 && jump < 4)) {
        gone[to] = 1;
        stack.push(to);
      }
    };
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      if (x > 0) step(i, i - 1);
      if (x < w - 1) step(i, i + 1);
      if (i >= w) step(i, i - w);
      if (i < w * (h - 1)) step(i, i + w);
    }
    const removed = gone.reduce((n, g) => n + g, 0) / (w * h);
    if (removed < 0.05 || removed > 0.96) return null;
    for (let i = 0; i < w * h; i++) {
      if (gone[i]) out[i * 4 + 3] = 0;
      else {
        const x = i % w;
        const n = (x > 0 ? gone[i - 1] : 0) + (x < w - 1 ? gone[i + 1] : 0) + (i >= w ? gone[i - w] : 0) + (i < w * (h - 1) ? gone[i + w] : 0);
        if (n) out[i * 4 + 3] = n > 1 ? 110 : 170; // soften the edge
      }
    }
  }

  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (out[(y * w + x) * 4 + 3] > 20) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  return { pixels: out, box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}
