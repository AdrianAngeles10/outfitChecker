import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryCache } from "../src/lib/server/cache";
import { extractProduct, parsePrice } from "../src/lib/server/extract";
import { cleanUrl, getProduct } from "../src/lib/server/getProduct";
import { isPublicAddress, safeFetch } from "../src/lib/server/safeFetch";
import { isSigned, signedImagePath } from "../src/lib/server/sign";
import { storeName } from "../src/lib/stores";

const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const page = (body: string, status = 200, contentType = "text/html") => async (url: string) =>
  ({ url, status, contentType, body: Buffer.from(body) });

describe("extractProduct", () => {
  it("reads a Product with protocol-relative images and entities", () => {
    const p = extractProduct(ld({ "@type": "Product", name: "Knit &amp; Rib Top", image: ["//img.x.com/a.jpg", "/b.jpg"], offers: [{ price: "24.99", priceCurrency: "USD" }] }), "https://www2.hm.com/p/1");
    expect(p).toMatchObject({ store: "H&M", name: "Knit & Rib Top", price: 24.99, currency: "USD", images: ["https://img.x.com/a.jpg", "https://www2.hm.com/b.jpg"] });
  });
  it("picks the variant in the link", () => {
    const v = (c: string, price: number) => ({ "@type": "Product", name: `Tee ${c}`, image: `https://i.com/${c}.jpg`, offers: { url: `https://s.com/tee?color=${c}`, price, priceCurrency: "GBP" } });
    const p = extractProduct(ld({ "@graph": [{ "@type": "ProductGroup", name: "Tee", hasVariant: [v("red", 10), v("blue", 12)] }] }), "https://s.com/tee?color=blue");
    expect(p).toMatchObject({ name: "Tee blue", price: 12 });
  });
  it("ignores related products", () => {
    const p = extractProduct(ld({ "@type": "ItemList", itemListElement: [{ "@type": "Product", name: "Other", image: "https://i.com/o.jpg" }] }), "https://s.com/x");
    expect(p).toBeNull();
  });
  it.each([
    ["nesting", "<div>".repeat(1_000_000)], ["open metas", '<meta a="'.repeat(600_000)], ["open comments", "<!--".repeat(1_000_000)],
    ["spaces", "<meta" + " ".repeat(5_000_000)], ["many metas", ('<meta' + " x".repeat(4000)).repeat(600)], ["open scripts", "<script>".repeat(700_000)],
    ["titles", "<title></title>".repeat(300_000)], ["open brackets", "<".repeat(5_000_000)],
  ])("stays fast on hostile %s", (_, html) => {
    const t = Date.now();
    expect(extractProduct(html, "https://s.com/x")).toBeNull();
    expect(Date.now() - t).toBeLessThan(2000);
  });
  it("copes with messy but real markup", () => {
    const p = extractProduct(`<!-- <meta property="og:title" content="Wrong"> --><script>var a='<meta property="og:title" content="Wrong too">'</script><svg><title>icon</title></svg>
      <META content='Tee > "Basic" &amp; more' data-x property=og:title /><meta property="og:image" content="https://i.com/a.jpg?w=1&amp;h=2"/>
      <SCRIPT type="application/ld+json" id=x>{"@type":"Organization"}</SCRIPT>`, "https://s.com/x");
    expect(p).toMatchObject({ name: 'Tee > "Basic" & more', images: ["https://i.com/a.jpg?w=1&h=2"] });
  });
  it("falls back to social tags, and survives broken JSON", () => {
    const p = extractProduct(`<script type="application/ld+json">{oops</script><meta property="og:title" content="Linen shirt"><meta property="og:image" content="https://i.com/l.jpg"><meta property="product:price:amount" content="39,95"><meta property="product:price:currency" content="eur">`, "https://shop.mango.com/x");
    expect(p).toMatchObject({ store: "Mango", name: "Linen shirt", price: 39.95, currency: "EUR" });
  });
});

it.each([["1,299.00", 1299], ["1.299,00", 1299], ["1,299", 1299], ["29,99", 29.99], ["$45", 45], [19.5, 19.5], ["", null], [undefined, null]])("price %s", (a, b) => expect(parsePrice(a)).toBe(b));

it("names stores without matching lookalikes", () => {
  expect(storeName("https://oldnavy.gap.com/x")).toBe("Old Navy");
  expect(storeName("https://notzara.com/x")).toBe("notzara.com");
});

describe("getProduct", () => {
  const ok = `<title>T</title><meta property="og:image" content="https://i.com/l.jpg">`;
  const run = (f: ReturnType<typeof page>) => getProduct("https://s.com/a?utm_source=x", { fetchPage: f, cache: new MemoryCache() });
  it("strips tracking", () => expect(cleanUrl("https://s.com/a?utm_source=x&color=2#z")).toBe("https://s.com/a?color=2"));
  it("reports blocked", async () => {
    await expect(run(page("", 403))).rejects.toMatchObject({ code: "blocked" });
    await expect(run(page("<title>Access Denied</title>"))).rejects.toMatchObject({ code: "blocked" });
  });
  it("reports missing and empty pages", async () => {
    await expect(run(page("", 404))).rejects.toMatchObject({ code: "not_found" });
    await expect(run(page("<p>hi</p>"))).rejects.toMatchObject({ code: "no_product" });
  });
  it("accepts direct image links", async () => expect((await run(page("x", 200, "image/jpeg"))).images).toHaveLength(1));
  it("caches", async () => {
    let n = 0;
    const cache = new MemoryCache();
    const fetchPage = async (u: string) => (n++, page(ok)(u));
    await getProduct("https://s.com/a", { fetchPage, cache });
    await getProduct("https://s.com/a?utm_medium=y", { fetchPage, cache });
    expect(n).toBe(1);
  });
});

describe("safety", () => {
  it.each(["127.0.0.1", "10.0.0.1", "192.168.1.1", "169.254.169.254", "::1", "::ffff:10.0.0.1", "fd00::1", "0.0.0.0", "100.64.0.1"])("%s is private", (ip) => expect(isPublicAddress(ip)).toBe(false));
  it("8.8.8.8 is public", () => expect(isPublicAddress("8.8.8.8")).toBe(true));
  it.each(["http://127.0.0.1/", "http://2130706433/", "http://[::1]/", "http://localhost/", "http://localhost.localdomain/", "file:///etc/passwd", "https://a:b@s.com/", "https://s.com:8080/", "nope"])("refuses %s", async (u) => {
    await expect(safeFetch(u, { maxBytes: 10, accept: "*/*" })).rejects.toMatchObject({ code: expect.stringMatching(/invalid_url|unreachable/) });
  });
  it("only accepts its own signatures", () => {
    const q = new URLSearchParams(signedImagePath("https://i.com/a.jpg").split("?")[1]);
    expect(isSigned(q.get("u")!, q.get("s")!)).toBe(true);
    expect(isSigned("https://i.com/b.jpg", q.get("s")!)).toBe(false);
  });
});

describe("safeFetch over a real connection", () => {
  let base = "";
  const srv = http.createServer((req, res) => {
    if (req.url === "/go") return res.writeHead(302, { location: "/end" }).end();
    if (req.url === "/evil") return res.writeHead(302, { location: "http://10.0.0.1/" }).end();
    if (req.url === "/big") return res.end("x".repeat(5000));
    if (req.url === "/slow") return;
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("hi");
  });
  beforeAll(async () => {
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
    base = `http://localhost:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(() => { srv.closeAllConnections(); srv.close(); });
  const opts = { maxBytes: 1000, accept: "*/*", allow: (ip: string) => ip === "127.0.0.1" || ip === "::1", timeoutMs: 1000 };
  it("follows redirects", async () => expect(await safeFetch(base + "/go", opts)).toMatchObject({ status: 200, contentType: "text/html", url: base + "/end" }));
  it("re-checks redirects", async () => await expect(safeFetch(base + "/evil", opts)).rejects.toMatchObject({ code: "invalid_url" }));
  it("caps size", async () => await expect(safeFetch(base + "/big", opts)).rejects.toMatchObject({ code: "unreachable" }));
  it("times out", async () => await expect(safeFetch(base + "/slow", opts)).rejects.toMatchObject({ code: "timeout" }));
  it("refuses a hostname that resolves to a private address", async () => {
    await expect(safeFetch(base + "/end", { ...opts, allow: () => false })).rejects.toMatchObject({ code: "invalid_url" });
  });
});
