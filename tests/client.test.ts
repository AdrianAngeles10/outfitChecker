import { describe, expect, it } from "vitest";
import { cutFlatBackground } from "../src/lib/cutout";
import { garmentMask } from "../src/lib/garmentMask";
import { guessKind } from "../src/lib/kinds";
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
it("puts bottoms below tops, meeting at the waist", () => {
  const top = placeItem("top", 1.1);
  const pants = placeItem("bottom", 2.2);
  expect(top.y + (top.width * 1.1) / 2).toBeGreaterThan(pants.y - (pants.width * 2.2) / 2);
  expect(pants.y).toBeGreaterThan(top.y);
});

it.each([["Wide High Jeans", "bottom"], ["Denim jacket", "jacket"], ["Cotton shirt dress", "dress"], ["Ribbed Tops", "top"], ["Pleated midi skirt", "skirt"], ["Canvas tote bag", "bag"], ["Chelsea boots", "shoes"], ["Gift card", null]])("guesses %s", (name, kind) => expect(guessKind(name)).toBe(kind));

describe("garmentMask", () => {
  const n = 100;
  const maps = (areas: [channel: number, x: number, y: number, w: number, h: number][]) => {
    const m = new Uint8Array(3 * n * n);
    for (const [c, x, y, w, h] of areas) for (let j = y; j < y + h; j++) m.fill(255, c * n * n + j * n + x, c * n * n + j * n + x + w);
    return m;
  };
  const at = (m: Uint8Array | null, x: number, y: number) => m![y * n + x];
  const worn = maps([[0, 30, 10, 40, 30], [1, 30, 40, 40, 50]]);
  it("keeps only the pants", () => {
    const m = garmentMask(worn, n, "bottom");
    expect([at(m, 50, 60), at(m, 50, 20), at(m, 5, 60)]).toEqual([255, 0, 0]);
  });
  it("keeps only the top", () => {
    const m = garmentMask(worn, n, "top");
    expect([at(m, 50, 60), at(m, 50, 20)]).toEqual([0, 255]);
  });
  it("says when the piece isn't there", () => expect(garmentMask(maps([[0, 30, 10, 40, 30]]), n, "bottom")).toBeNull());
  it("drops specks and keeps separate legs", () => {
    const m = garmentMask(maps([[1, 30, 40, 15, 50], [1, 55, 40, 15, 50], [1, 2, 2, 3, 3]]), n, "bottom");
    expect([at(m, 35, 60), at(m, 60, 60), at(m, 3, 3)]).toEqual([255, 255, 0]);
  });
  it("fills pinholes", () => {
    const x = maps([[1, 30, 40, 40, 50]]);
    x[n * n + 60 * n + 50] = 0;
    expect(at(garmentMask(x, n, "bottom"), 50, 60)).toBe(255);
  });
});
it("keeps currencies apart", () => {
  const i = (price: number | null, currency: string) => ({ price, currency }) as OutfitItem;
  expect(totals([i(10, "USD"), i(5, "USD"), i(7, "GBP"), i(null, "USD")])).toEqual([{ currency: "USD", sum: 15 }, { currency: "GBP", sum: 7 }]);
});
