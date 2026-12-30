import { cutFlatBackground } from "./cutout";
import { garmentMask } from "./garmentMask";
import { KINDS, type Kind } from "./kinds";
import { findClothes, MODEL_SIZE } from "./segment";

const MAX_SIDE = 1400;

/** Fractions of the photo, 0 to 1. */
export type Box = { x: number; y: number; w: number; h: number };
export type Piece = {
  cutout: string | null;
  aspect: number;
  /** false when the piece wasn't in the photo and we fell back. */
  found: boolean;
};

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext("2d", { willReadFrequently: true })!] as const;
}

export async function openPhoto(blob: Blob): Promise<string> {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const [c, ctx] = canvas(bmp.width * k, bmp.height * k);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL("image/webp", 0.92);
}

export async function loadImage(src: string) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}

function trimmed(c: HTMLCanvasElement, box: Box): Pick<Piece, "cutout" | "aspect"> {
  const [t, ctx] = canvas(box.w, box.h);
  ctx.drawImage(c, box.x, box.y, box.w, box.h, 0, 0, t.width, t.height);
  return { cutout: t.toDataURL("image/webp", 0.92), aspect: t.height / t.width };
}

async function cutGarment(src: string, img: HTMLImageElement, kind: Kind) {
  const mask = garmentMask(await findClothes(src, img), MODEL_SIZE, kind);
  if (!mask) return null;
  // Let the browser scale the mask up smoothly, then use it as opacity.
  const [m, mctx] = canvas(MODEL_SIZE, MODEL_SIZE);
  const data = mctx.createImageData(MODEL_SIZE, MODEL_SIZE);
  let x0 = MODEL_SIZE, y0 = MODEL_SIZE, x1 = 0, y1 = 0;
  for (let i = 0; i < mask.length; i++) {
    data.data[i * 4 + 3] = mask[i];
    if (mask[i] > 20) {
      const x = i % MODEL_SIZE;
      const y = (i / MODEL_SIZE) | 0;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
    }
  }
  mctx.putImageData(data, 0, 0);
  const [c, ctx] = canvas(img.naturalWidth, img.naturalHeight);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(m, 0, 0, c.width, c.height);
  ctx.globalCompositeOperation = "source-in";
  ctx.drawImage(img, 0, 0);
  const sx = c.width / MODEL_SIZE;
  const sy = c.height / MODEL_SIZE;
  return trimmed(c, { x: x0 * sx, y: y0 * sy, w: (x1 - x0) * sx, h: (y1 - y0) * sy });
}

/** Cuts one piece of clothing out of a photo. */
export async function cutPiece(src: string, kind: Kind, box: Box | null = null): Promise<Piece> {
  const img = await loadImage(src);
  if (KINDS[kind].automatic && !box) {
    const piece = await cutGarment(src, img, kind);
    if (piece) return { ...piece, found: true };
  }
  const area = box ?? { x: 0, y: 0, w: 1, h: 1 };
  const [c, ctx] = canvas(area.w * img.naturalWidth, area.h * img.naturalHeight);
  ctx.drawImage(img, area.x * img.naturalWidth, area.y * img.naturalHeight, c.width, c.height, 0, 0, c.width, c.height);
  const found = !KINDS[kind].automatic || !!box;
  const flat = cutFlatBackground(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  if (flat) {
    ctx.putImageData(new ImageData(flat.pixels, c.width, c.height), 0, 0);
    return { ...trimmed(c, flat.box), found };
  }
  if (box) return { cutout: c.toDataURL("image/webp", 0.92), aspect: c.height / c.width, found };
  return { cutout: null, aspect: c.height / c.width, found };
}
