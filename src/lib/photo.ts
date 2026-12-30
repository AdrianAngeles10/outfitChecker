import { cutFlatBackground } from "./cutout";

const MAX_SIDE = 900;

export type Photo = {
  original: string;
  originalAspect: number;
  cutout: string | null;
  cutoutAspect: number;
};

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d", { willReadFrequently: true })!] as const;
}

export async function readPhoto(blob: Blob): Promise<Photo> {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const [c, ctx] = canvas(w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const original = c.toDataURL("image/webp", 0.9);
  const cut = cutFlatBackground(ctx.getImageData(0, 0, w, h).data, w, h);
  if (!cut) return { original, originalAspect: h / w, cutout: null, cutoutAspect: h / w };

  ctx.putImageData(new ImageData(cut.pixels, w, h), 0, 0);
  const { box } = cut;
  const [t, tctx] = canvas(box.w, box.h);
  tctx.drawImage(c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
  return { original, originalAspect: h / w, cutout: t.toDataURL("image/webp", 0.92), cutoutAspect: box.h / box.w };
}
