import { describe, expect, it } from "vitest";
import { cutFlatBackground } from "../src/lib/cutout";
import { findLinks, placeItem, totals, type OutfitItem } from "../src/lib/outfit";

function picture(bg: (x: number, y: number) => number[], w = 40, h = 40) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = x >= 10 && x < 30 && y >= 5 && y < 35 ? [30, 60, 120] : bg(x, y);
    px.set([...c, 255], (y * w + x) * 4);
  }
  return px;
}
describe("cutFlatBackground", () => {
  it("cuts a grey studio backdrop and trims", () => {
    const r = cutFlatBackground(picture(() => [238, 238, 240]), 40, 40)!;
    expect(r.box).toEqual({ x: 10, y: 5, w: 20, h: 30 });
    expect(r.pixels[3]).toBe(0);
    expect(r.pixels[(20 * 40 + 20) * 4 + 3]).toBe(255);
  });
  it("leaves busy photos alone", () => expect(cutFlatBackground(picture((x, y) => [(x * 97) % 255, (y * 61) % 255, (x * y) % 255]), 40, 40)).toBeNull());
  it("leaves an all-white picture alone", () => expect(cutFlatBackground(new Uint8ClampedArray(6400).fill(255), 40, 40)).toBeNull());
});
it("finds links in share text", () => {
  expect(findLinks("Look! https://a.com/x, https://b.com/y?z=1\nhttps://a.com/x")).toEqual(["https://a.com/x", "https://b.com/y?z=1"]);
  expect(findLinks("www.zara.com/us/en/p1.html")).toEqual(["https://www.zara.com/us/en/p1.html"]);
  expect(findLinks("hello")).toEqual([]);
});
it("puts bottoms below tops", () => expect(placeItem("Wide Jeans", 1.4, 0).y).toBeGreaterThan(placeItem("Rib T-shirt", 1.1, 0).y));
it("keeps currencies apart", () => {
  const i = (price: number | null, currency: string) => ({ price, currency }) as OutfitItem;
  expect(totals([i(10, "USD"), i(5, "USD"), i(7, "GBP"), i(null, "USD")])).toEqual([{ currency: "USD", sum: 15 }, { currency: "GBP", sum: 7 }]);
});
