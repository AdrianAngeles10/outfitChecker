import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// The image route only serves addresses this server signed, so it can't be
// used as a free proxy for the rest of the internet.
let devSecret: string | undefined;
function secret() {
  if (process.env.IMAGE_SIGNING_SECRET) return process.env.IMAGE_SIGNING_SECRET;
  if (process.env.NODE_ENV === "production") throw new Error("Set IMAGE_SIGNING_SECRET (see .env.example)");
  return (devSecret ??= randomBytes(32).toString("hex"));
}
const mac = (url: string) => createHmac("sha256", secret()).update(url).digest("base64url");

export const signedImagePath = (url: string) => `/api/image?u=${encodeURIComponent(url)}&s=${mac(url)}`;

export function isSigned(url: string, sig: string) {
  const a = Buffer.from(mac(url));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
