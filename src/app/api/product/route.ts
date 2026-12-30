import { LinkError } from "@/lib/server/errors";
import { getProduct } from "@/lib/server/getProduct";
import { allowRequest } from "@/lib/server/rateLimit";
import { signedImagePath } from "@/lib/server/sign";
import type { ClientProduct, ErrorCode } from "@/lib/types";

export const maxDuration = 20;

const STATUS: Partial<Record<ErrorCode, number>> = { invalid_url: 400, rate_limited: 429, not_found: 404 };
const fail = (code: ErrorCode) => Response.json({ error: code }, { status: STATUS[code] ?? 502 });

export async function POST(req: Request) {
  if (!allowRequest(req, "product", 30)) return fail("rate_limited");
  const body = await req.json().catch(() => null);
  if (typeof body?.url !== "string" || body.url.length > 2000) return fail("invalid_url");
  try {
    const { images, ...rest } = await getProduct(body.url);
    const product: ClientProduct = { ...rest, photos: images.map(signedImagePath) };
    return Response.json(product);
  } catch (e) {
    if (e instanceof LinkError) return fail(e.code);
    console.error(e);
    return fail("unreachable");
  }
}
