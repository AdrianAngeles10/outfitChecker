// Only used for display names. Stores that are not listed still work.
const STORES: [suffix: string, name: string][] = [
  ["hm.com", "H&M"],
  ["zara.com", "Zara"],
  ["uniqlo.com", "Uniqlo"],
  ["mango.com", "Mango"],
  ["cos.com", "COS"],
  ["cosstores.com", "COS"],
  ["stories.com", "& Other Stories"],
  ["oldnavy.gap.com", "Old Navy"],
  ["oldnavy.com", "Old Navy"],
  ["oldnavy.gapcanada.ca", "Old Navy"],
  ["urbanoutfitters.com", "Urban Outfitters"],
  ["asos.com", "ASOS"],
];

export function storeName(url: string): string {
  const host = new URL(url).hostname.toLowerCase();
  const hit = STORES.find(([s]) => host === s || host.endsWith("." + s));
  return hit ? hit[1] : host.replace(/^www\d?\./, "");
}
