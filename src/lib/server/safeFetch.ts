import dns from "node:dns";
import type { LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch } from "undici";
import { LinkError } from "./errors";

// This server opens addresses typed by strangers. Everything here exists so
// that can never be used to reach machines on a private network.

const MAX_REDIRECTS = 5;
// We identify ourselves honestly. If a store refuses, the app offers the
// "add a photo" route instead of trying to get around the refusal.
const USER_AGENT = process.env.FETCH_USER_AGENT ?? "OutfitChecker/0.1 (link preview)";

export type AddressCheck = (ip: string) => boolean;

export const isPublicAddress: AddressCheck = (ip) => {
  try {
    return ipaddr.process(ip).range() === "unicast"; // process() unwraps ::ffff:10.0.0.1
  } catch {
    return false;
  }
};

/** The check runs inside the connection's own lookup, so the address we
 *  approve is the address we connect to (no DNS rebinding gap). */
function makeAgent(allow: AddressCheck) {
  const lookup: LookupFunction = (host, options, cb) => {
    dns.lookup(host, { ...options, all: true }, (err, addresses) => {
      if (err) return cb(err, "", 4);
      if (!addresses.length || !addresses.every((a) => allow(a.address)))
        return cb(new Error("PRIVATE_ADDRESS"), "", 4);
      if (options.all) return cb(null, addresses);
      cb(null, addresses[0].address, addresses[0].family);
    });
  };
  return new Agent({ connect: { lookup, timeout: 5000 } });
}
const publicAgent = makeAgent(isPublicAddress);

export function parseUrl(raw: string, allow: AddressCheck = isPublicAddress): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new LinkError("invalid_url");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const strict = allow === isPublicAddress;
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || (strict && url.port))
    throw new LinkError("invalid_url");
  // Literal IPs skip DNS lookup, so check them here.
  if (ipaddr.isValid(host) ? !allow(host) : strict && !host.includes("."))
    throw new LinkError("invalid_url");
  return url;
}

export type Fetched = { url: string; status: number; contentType: string; body: Buffer };

export async function safeFetch(
  raw: string,
  opts: { maxBytes: number; accept: string; allow?: AddressCheck; timeoutMs?: number },
): Promise<Fetched> {
  const allow = opts.allow ?? isPublicAddress;
  const dispatcher = allow === isPublicAddress ? publicAgent : makeAgent(allow);
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 10_000);
  let url = parseUrl(raw, allow);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetch(url, {
        dispatcher,
        signal,
        redirect: "manual",
        headers: {
          "user-agent": USER_AGENT,
          accept: opts.accept,
          "accept-language": "en-US,en;q=0.8",
        },
      });
      const next = res.status >= 300 && res.status < 400 && res.headers.get("location");
      if (next) {
        await res.body?.cancel();
        url = parseUrl(new URL(next, url).href, allow); // every hop is re-checked
        continue;
      }
      const chunks: Uint8Array[] = [];
      let size = 0;
      if (res.body) {
        for await (const chunk of res.body) {
          size += chunk.byteLength;
          if (size > opts.maxBytes) throw new LinkError("unreachable", "response too large");
          chunks.push(chunk);
        }
      }
      return {
        url: url.href,
        status: res.status,
        contentType: (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(),
        body: Buffer.concat(chunks),
      };
    }
    throw new LinkError("unreachable", "too many redirects");
  } catch (e) {
    if (e instanceof LinkError) throw e;
    if (signal.aborted) throw new LinkError("timeout");
    const cause = (e as { cause?: Error }).cause;
    if (cause?.message === "PRIVATE_ADDRESS") throw new LinkError("invalid_url");
    throw new LinkError("unreachable", cause?.message ?? String(e));
  }
}
