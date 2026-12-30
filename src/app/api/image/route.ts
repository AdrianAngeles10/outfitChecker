import { allowRequest } from "@/lib/server/rateLimit";
import { safeFetch } from "@/lib/server/safeFetch";
import { isSigned } from "@/lib/server/sign";

const TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/avif", "image/gif"]);

/** Store photos have to come through our own address, otherwise the browser
 *  refuses to let the canvas cut them out or export them. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const url = q.get("u") ?? "";
  if (!isSigned(url, q.get("s") ?? "")) return new Response("Bad signature", { status: 403 });
  if (!allowRequest(req, "image", 120)) return new Response("Slow down", { status: 429 });
  try {
    const img = await safeFetch(url, { maxBytes: 15_000_000, accept: "image/webp,image/png,image/jpeg" });
    if (img.status !== 200 || !TYPES.has(img.contentType)) return new Response("Not an image", { status: 502 });
    return new Response(new Uint8Array(img.body), {
      headers: {
        "content-type": img.contentType,
        "cache-control": "public, max-age=86400",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'",
      },
    });
  } catch {
    return new Response("Could not load image", { status: 502 });
  }
}
