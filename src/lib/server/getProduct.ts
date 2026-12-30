import type { Product } from "../types";
import { storeName } from "../stores";
import { productCache, type ProductCache } from "./cache";
import { LinkError } from "./errors";
import { extractProduct } from "./extract";
import { parseUrl, safeFetch, type Fetched } from "./safeFetch";

const TRACKING = /^(utm_|gclid|fbclid|msclkid|srsltid|mc_|_ga)/i;

export function cleanUrl(raw: string): string {
  const url = parseUrl(raw.trim());
  url.hash = "";
  for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
  return url.href;
}

type Deps = { fetchPage?: (url: string) => Promise<Fetched>; cache?: ProductCache };
const fetchPage = (url: string) =>
  safeFetch(url, { maxBytes: 6_000_000, accept: "text/html,application/xhtml+xml,image/*;q=0.8" });

/** The one entry point for turning a link into a product. To add a paid
 *  extraction API or affiliate feed, try it here before giving up. */
export async function getProduct(raw: string, deps: Deps = {}): Promise<Product> {
  const cache = deps.cache ?? productCache;
  const url = cleanUrl(raw);
  const cached = await cache.get(url);
  if (cached) return cached;

  const page = await (deps.fetchPage ?? fetchPage)(url);
  if (page.status === 404 || page.status === 410) throw new LinkError("not_found");
  if ([401, 403, 429, 503].includes(page.status)) throw new LinkError("blocked", `HTTP ${page.status}`);
  if (page.status >= 400) throw new LinkError("unreachable", `HTTP ${page.status}`);

  let product: Product | null;
  if (page.contentType.startsWith("image/")) {
    // Someone pasted "Copy image address". Useful when a store blocks its pages.
    product = { url, store: storeName(url), name: "Photo from link", price: null, currency: null, images: [page.url] };
  } else {
    const html = page.body.toString("utf8");
    product = extractProduct(html, page.url);
    if (!product) {
      const wall = /access denied|just a moment|captcha|are you (a )?human|pardon our interruption/i.test(html.slice(0, 20_000));
      throw new LinkError(wall ? "blocked" : "no_product");
    }
    product.url = url;
  }
  await cache.set(url, product);
  return product;
}
