export type Kind = "top" | "jacket" | "bottom" | "skirt" | "dress" | "shoes" | "bag" | "hat" | "other";

type Info = {
  button: string;
  /** Used in sentences: "Cutting out the pants". */
  noun: string;
  /** true: the model can find it. false: the person draws a box. */
  automatic: boolean;
  words: RegExp | null;
};

export const KINDS: Record<Kind, Info> = {
  top: { button: "Top", noun: "top", automatic: true, words: /\b(top|t-?shirt|tee|shirt|blouse|sweater|jumper|hoodie|sweatshirt|knit|polo|tank|cami|bodysuit)s?\b/i },
  jacket: { button: "Jacket or coat", noun: "jacket", automatic: true, words: /\b(jacket|coat|blazer|parka|cardigan|gilet|vest|trench|puffer|overshirt)s?\b/i },
  bottom: { button: "Pants or shorts", noun: "pants", automatic: true, words: /\b(jeans?|trousers?|pants?|chinos?|leggings|joggers|sweatpants|shorts|culottes)\b/i },
  skirt: { button: "Skirt", noun: "skirt", automatic: true, words: /\bskirts?\b/i },
  dress: { button: "Dress or jumpsuit", noun: "dress", automatic: true, words: /\b(dress|dresses|jumpsuit|romper|playsuit|gown)s?\b/i },
  shoes: { button: "Shoes", noun: "shoes", automatic: false, words: /\b(shoe|sneaker|trainer|boot|loafer|heel|sandal|flat|pump|mule|clog)s?\b/i },
  bag: { button: "Bag", noun: "bag", automatic: false, words: /\b(bag|tote|backpack|clutch|purse|crossbody)s?\b/i },
  hat: { button: "Hat", noun: "hat", automatic: false, words: /\b(hat|cap|beanie|beret|scarf|sunglasses|belt|necklace|earrings?|gloves)s?\b/i },
  other: { button: "Something else", noun: "item", automatic: false, words: null },
};

// Most specific first, so "shirt dress" is a dress and "denim jacket" a jacket.
const GUESS_ORDER: Kind[] = ["bag", "shoes", "dress", "skirt", "jacket", "bottom", "top", "hat"];

export function guessKind(name: string): Kind | null {
  return GUESS_ORDER.find((k) => KINDS[k].words!.test(name)) ?? null;
}
