export const STAGE = { width: 900, height: 1100 };

export type OutfitItem = {
  id: string;
  name: string;
  store: string;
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

type Slot = { x: number; y: number; w: number; h: number; words: RegExp };
// First match wins, so "shirt dress" lands as a dress and "trouser belt" as an accessory.
const SLOTS: Slot[] = [
  { x: 740, y: 130, w: 210, h: 200, words: /\b(hat|cap|beanie|beret|scarf|sunglasses|belt|necklace|earrings?|gloves)\b/i },
  { x: 730, y: 640, w: 270, h: 300, words: /\b(bag|tote|backpack|clutch|purse|crossbody)\b/i },
  { x: 700, y: 950, w: 310, h: 230, words: /\b(shoes?|sneakers?|trainers?|boots?|loafers?|heels?|sandals?|flats|pumps|mules|clogs)\b/i },
  { x: 330, y: 540, w: 480, h: 900, words: /\b(dress|jumpsuit|romper|playsuit|gown)\b/i },
  { x: 330, y: 780, w: 400, h: 580, words: /\b(jeans?|trousers?|pants|chinos?|leggings|joggers|sweatpants|shorts|skirt|culottes)\b/i },
  { x: 680, y: 350, w: 380, h: 480, words: /\b(jacket|coat|blazer|parka|cardigan|gilet|vest|trench|puffer|overshirt)\b/i },
  { x: 310, y: 280, w: 420, h: 430, words: /\b(top|t-?shirt|tee|shirt|blouse|sweater|jumper|hoodie|sweatshirt|knit|polo|tank|cami|bodysuit)\b/i },
];

export function placeItem(name: string, aspect: number, count: number) {
  const slot = SLOTS.find((s) => s.words.test(name)) ??
    { x: 300 + (count % 3) * 150, y: 320 + (count % 4) * 150, w: 340, h: 400 };
  return { x: slot.x, y: slot.y, width: Math.min(slot.w, slot.h / aspect), rotation: 0 };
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
