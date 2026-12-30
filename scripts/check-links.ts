// npm run check-links : tries every link in links.txt and prints what each store returns.
import { existsSync, readFileSync } from "node:fs";
import { LinkError } from "../src/lib/server/errors";
import { getProduct } from "../src/lib/server/getProduct";
import { storeName } from "../src/lib/stores";

async function main() {
  const text = existsSync("links.txt") ? readFileSync("links.txt", "utf8") : "";
  const links = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
    .map((l) => (/^https?:\/\//i.test(l) ? l : `https://${l}`)); // browsers often hide the https:// part
  if (!links.length) return console.log("Add product links to links.txt, one per line, then run this again.");
  const rows = [];
  for (const link of links) {
    let store = link.slice(0, 30);
    try {
      store = storeName(link);
      const p = await getProduct(link);
      rows.push({ store, result: "ok", name: p.name.slice(0, 40), price: p.price === null ? "missing" : `${p.price} ${p.currency ?? ""}`, photos: p.images.length });
    } catch (e) {
      const why = e instanceof LinkError ? (e.message === e.code ? e.code : `${e.code} (${e.message})`) : "invalid_url";
      rows.push({ store, result: why, name: "", price: "", photos: 0 });
    }
  }
  console.table(rows);
  console.log(`${rows.filter((r) => r.result === "ok").length} of ${rows.length} links worked.`);
}
main();
