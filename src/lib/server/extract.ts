import { decodeHTML } from "entities";
import type { Product } from "../types";
import { storeName } from "../stores";

type Node = Record<string, unknown>;
const MAX_IMAGES = 10;

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null ? [] : [v]);
const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown) =>
  typeof v === "string" ? decodeHTML(v).replace(/\s+/g, " ").trim() : "";

function hasType(n: Node, type: string) {
  return asArray(n["@type"]).some((t) => typeof t === "string" && t.split("/").pop() === type);
}

/** "1,299.00", "29,99", "1.299,00", "1,299" and 29.99 all parse correctly. */
export function parsePrice(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v >= 0 ? v : null;
  if (typeof v !== "string") return null;
  let s = v.replace(/[^\d.,]/g, "");
  if (!s) return null;
  const last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  if (last >= 0) {
    const decimals = s.length - last - 1;
    const both = s.includes(".") && s.includes(",");
    // Three digits after a lone separator means thousands, not decimals.
    const isDecimal = decimals !== 3 || both;
    s = isDecimal
      ? s.slice(0, last).replace(/[.,]/g, "") + "." + s.slice(last + 1)
      : s.replace(/[.,]/g, "");
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function imageUrls(v: unknown): string[] {
  return asArray(v).flatMap((i) => {
    if (typeof i === "string") return [i];
    if (isNode(i)) return imageUrls(i.contentUrl ?? i.url);
    return [];
  });
}

function readOffer(v: unknown): { price: number | null; currency: string | null } {
  for (const o of asArray(v)) {
    if (!isNode(o)) continue;
    const spec = asArray(o.priceSpecification).find(isNode);
    const price = parsePrice(o.price ?? o.lowPrice ?? spec?.price);
    if (price !== null) {
      const c = o.priceCurrency ?? spec?.priceCurrency;
      return { price, currency: typeof c === "string" ? c.toUpperCase() : null };
    }
    if (o.offers) {
      const nested = readOffer(o.offers);
      if (nested.price !== null) return nested;
    }
  }
  return { price: null, currency: null };
}

/** Walks only containers that hold the page's own product, so
 *  "you may also like" items are never mistaken for it. */
function findProducts(v: unknown, depth = 0): Node[] {
  if (depth > 5) return [];
  return asArray(v).flatMap((n) => {
    if (!isNode(n)) return [];
    if (hasType(n, "Product") || hasType(n, "ProductGroup")) return [n];
    return [...findProducts(n["@graph"], depth + 1), ...findProducts(n.mainEntity, depth + 1)];
  });
}

function parseJsonLd(raw: string): unknown {
  const s = raw.trim().replace(/^<!--|-->$/g, "");
  try {
    return JSON.parse(s);
  } catch {
    try {
      return JSON.parse(s.replace(/[\u0000-\u001f]+/g, " ")); // raw line breaks inside strings
    } catch {
      return null;
    }
  }
}

function matchesUrl(n: Node, page: URL): boolean {
  const offer = asArray(n.offers).find(isNode);
  for (const u of [n.url, n["@id"], offer?.url]) {
    if (typeof u !== "string") continue;
    try {
      const c = new URL(u, page);
      if (c.pathname !== page.pathname) continue;
      if ([...c.searchParams].every(([k, val]) => page.searchParams.get(k) === val)) return true;
    } catch {}
  }
  return false;
}

const MAX_TAGS = 3000;
const MAX_TAG_LENGTH = 10_000;

/** Reads the attributes of the tag whose name ends at `at`. */
function readTag(html: string, at: number) {
  const src = html.slice(at, at + MAX_TAG_LENGTH);
  const attr = /[\s/]*([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/y;
  const attrs: Record<string, string> = {};
  let end = 0;
  for (let m = attr.exec(src); m; m = attr.exec(src)) {
    attrs[m[1].toLowerCase()] ??= decodeHTML(m[2] ?? m[3] ?? m[4] ?? "").trim();
    end = attr.lastIndex;
  }
  const close = src.indexOf(">", end);
  return { attrs, end: at + (close < 0 ? src.length : close + 1) };
}

/** Collects only meta tags, the title and JSON-LD, in one pass with hard
 *  limits. General HTML parsers can be tied up for minutes by a hostile,
 *  deeply nested page (there is a test for this). */
function scan(html: string) {
  const tags = new Map<string, string[]>();
  const jsonLd: string[] = [];
  let title = "";
  const open = /<(?:!--|(meta|title|script|style|noscript|svg)(?=[\s>/]))/gi;
  const closers: Record<string, RegExp> = { title: /<\/title/gi, script: /<\/script/gi, style: /<\/style/gi, svg: /<\/svg/gi };

  for (let n = 0, m = open.exec(html); m && n < MAX_TAGS; n++, m = open.exec(html)) {
    const name = m[1]?.toLowerCase();
    if (!name) {
      const end = html.indexOf("-->", open.lastIndex);
      if (end < 0) break;
      open.lastIndex = end + 3;
      continue;
    }
    const tag = readTag(html, open.lastIndex);
    open.lastIndex = tag.end;
    if (name === "meta") {
      const { content, property, name: metaName, itemprop } = tag.attrs;
      if (!content) continue;
      for (const key of new Set([property, metaName, itemprop])) {
        if (!key) continue;
        const list = tags.get(key) ?? [];
        if (list.length < 20) tags.set(key, [...list, content]);
      }
      continue;
    }
    const closer = closers[name];
    if (!closer) continue; // noscript: keep reading inside it
    closer.lastIndex = tag.end;
    const close = closer.exec(html);
    if (!close) break;
    const inner = html.slice(tag.end, close.index);
    if (name === "title") title ||= inner;
    if (name === "script" && tag.attrs.type?.toLowerCase().startsWith("application/ld+json")) jsonLd.push(inner);
    open.lastIndex = closer.lastIndex;
  }
  return { tags, title, jsonLd };
}

export function extractProduct(html: string, pageUrl: string): Product | null {
  const { tags, title, jsonLd } = scan(html);
  const page = new URL(pageUrl);
  const meta = (...names: string[]) => names.map((n) => tags.get(n)?.[0]).find(Boolean) ?? "";

  const products = jsonLd.flatMap((raw) => findProducts(parseJsonLd(raw)));
  const main = products.find((p) => matchesUrl(p, page)) ?? products[0];
  const variants = main ? asArray(main.hasVariant).filter(isNode) : [];
  const variant = variants.find((v) => matchesUrl(v, page)) ?? variants[0];

  let offer = readOffer(variant?.offers);
  if (offer.price === null) offer = readOffer(main?.offers);
  if (offer.price === null) {
    offer = {
      price: parsePrice(meta("product:price:amount", "og:price:amount", "price")),
      currency: meta("product:price:currency", "og:price:currency", "priceCurrency").toUpperCase() || null,
    };
  }

  const social = ["og:image", "og:image:secure_url", "twitter:image"].flatMap((n) => tags.get(n) ?? []);
  const images = [...imageUrls(variant?.image), ...imageUrls(main?.image), ...social]
    .flatMap((src) => {
      try {
        const u = new URL(src.trim(), page);
        return src.trim() && /^https?:$/.test(u.protocol) ? [u.href] : [];
      } catch {
        return [];
      }
    })
    .filter((u, i, all) => all.indexOf(u) === i)
    .slice(0, MAX_IMAGES);

  const name = text(variant?.name) || text(main?.name) || text(meta("og:title", "twitter:title")) || text(title);
  if (!images.length || !name) return null;
  return { url: pageUrl, store: storeName(pageUrl), name, ...offer, images };
}
