import type { Kind } from "./kinds";

export const STAGE = { width: 900, height: 1100 };

export type OutfitItem = {
  id: string;
  name: string;
  store: string;
  /** Missing on outfits saved before pieces had a kind. */
  kind?: Kind;
  url: string | null;
  price: number | null;
  currency: string | null;
  priceIsManual: boolean;
  photos: string[];
  photoIndex: number;
  /** Data URLs, so a saved outfit still opens if the store removes the photo. */
  original: string;
  cutout: string | null;
  useCutout: boolean;
  aspect: number; // height / width of whichever picture is showing
  x: number; // centre point, in STAGE units
  y: number;
  width: number;
  rotation: number;
};

const WAIST = 490;
type Slot = { x: number; w: number; h: number; y?: number; bottomAt?: number; topAt?: number };
const SLOTS: Record<Kind, Slot> = {
  hat: { x: 740, y: 130, w: 210, h: 200 },
  bag: { x: 740, y: 690, w: 250, h: 280 },
  shoes: { x: 710, y: 980, w: 290, h: 190 },
  dress: { x: 330, y: 540, w: 480, h: 900 },
  // Tops end and bottoms start at the waist, so they meet like a worn outfit.
  top: { x: 330, w: 400, h: 430, bottomAt: WAIST + 20 },
  bottom: { x: 330, w: 380, h: 600, topAt: WAIST - 10 },
  skirt: { x: 330, w: 380, h: 520, topAt: WAIST - 10 },
  jacket: { x: 690, y: 340, w: 380, h: 480 },
  other: { x: 450, y: 550, w: 380, h: 480 },
};

export function placeItem(kind: Kind, aspect: number) {
  const s = SLOTS[kind];
  const width = Math.min(s.w, s.h / aspect);
  const half = (width * aspect) / 2;
  const y = s.bottomAt !== undefined ? s.bottomAt - half : s.topAt !== undefined ? s.topAt + half : s.y!;
  return { x: s.x, y, width, rotation: 0 };
}

export function totals(items: OutfitItem[]): { currency: string; sum: number }[] {
  const by = new Map<string, number>();
  for (const i of items) if (i.price !== null) by.set(i.currency ?? "", (by.get(i.currency ?? "") ?? 0) + i.price);
  return [...by].map(([currency, sum]) => ({ currency, sum }));
}

export function money(amount: number, currency: string | null) {
  try {
    if (currency) return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {}
  return amount.toFixed(2);
}

/** Pulls every link out of pasted text, including app "share" messages. */
export function findLinks(text: string): string[] {
  const found = text.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  const cleaned = found.map((l) => l.replace(/[),.;!]+$/, ""));
  if (!cleaned.length) {
    const bare = text.trim();
    if (/^[\w-]+(\.[\w-]+)+\/\S+$/.test(bare)) cleaned.push("https://" + bare);
  }
  return [...new Set(cleaned)];
}
