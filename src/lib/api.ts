import type { ClientProduct, ErrorCode } from "./types";

export class ApiError extends Error {
  constructor(public code: ErrorCode) {
    super(code);
  }
}

export async function fetchProduct(url: string): Promise<ClientProduct> {
  let res: Response;
  try {
    res = await fetch("/api/product", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    });
  } catch {
    throw new ApiError("unreachable");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) throw new ApiError(body?.error ?? "unreachable");
  return body;
}

export async function fetchPhoto(path: string): Promise<Blob> {
  const res = await fetch(path).catch(() => null);
  if (!res?.ok) throw new ApiError("bad_image");
  return res.blob();
}

export function explain(code: ErrorCode, store: string): string {
  switch (code) {
    case "blocked": return `${store} doesn't let other sites read this page.`;
    case "not_found": return `${store} says this page no longer exists. Check the link.`;
    case "no_product": return "No product found on this page. Check that the link opens a single item.";
    case "invalid_url": return "This isn't a link to a public web page.";
    case "timeout": return `${store} took too long to answer.`;
    case "rate_limited": return "Too many links in a minute. Wait a moment, then try again.";
    case "bad_image": return `Found the item, but ${store} wouldn't share its photo.`;
    default: return `Couldn't reach ${store}.`;
  }
}
