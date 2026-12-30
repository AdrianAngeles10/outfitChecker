// Per-process counter: enough for one server. Move to Upstash Redis before a
// public launch on Vercel, where each instance would keep its own count.
const WINDOW_MS = 60_000;
const hits = new Map<string, { n: number; reset: number }>();

export function allowRequest(req: Request, bucket: string, limit: number): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "local";
  const now = Date.now();
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  const key = `${bucket}:${ip}`;
  const cur = hits.get(key);
  if (!cur || cur.reset < now) {
    hits.set(key, { n: 1, reset: now + WINDOW_MS });
    return true;
  }
  return ++cur.n <= limit;
}
