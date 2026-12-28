import { lookup } from "node:dns";
import { isIP, type LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch as request } from "undici";

export function publicAddress(address: string) {
  return isIP(address) !== 0 && ipaddr.process(address).range() === "unicast";
}

function localDevelopment(hostname: string) {
  return (
    process.env.NODE_ENV === "development" &&
    (hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "[::1]")
  );
}

export function providerAddressAllowed(value: string) {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.hash || url.search) {
      return false;
    }
    if (localDevelopment(url.hostname)) {
      return url.protocol === "http:" || url.protocol === "https:";
    }
    const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
    if (
      url.protocol !== "https:" ||
      host === "localhost" ||
      host.endsWith(".localhost")
    ) {
      return false;
    }
    return isIP(host) ? publicAddress(host) : host.includes(".");
  } catch {
    return false;
  }
}

// Enforce the policy at TCP connection time as well as on the saved URL.
// Pass exactly the checked DNS answers to the socket, without re-resolving.
const resolveProvider: LookupFunction = (hostname, options, done) => {
  lookup(hostname, { ...options, all: true }, (error, rows) => {
    if (
      error ||
      !rows.length ||
      rows.some(
        ({ address }) =>
          !publicAddress(address) &&
          !(
            localDevelopment(hostname) &&
            (address === "127.0.0.1" || address === "::1")
          )
      )
    ) {
      done(error ?? new Error("Provider address is unavailable"), []);
      return;
    }
    if (options.all) {
      done(null, rows);
    } else {
      done(null, rows[0].address, rows[0].family);
    }
  });
};

const dispatcher = new Agent({
  connect: { lookup: resolveProvider, timeout: 10_000 },
  connections: 8,
});

export function providerFetch(baseURL: string): typeof fetch {
  if (!providerAddressAllowed(baseURL)) {
    throw new Error("Invalid provider address");
  }
  const origin = new URL(baseURL).origin;
  return async (input, init) => {
    const url = new URL(
      typeof input === "string" || input instanceof URL ? input : input.url
    );
    if (url.origin !== origin || url.username || url.password) {
      throw new Error("Unexpected model endpoint");
    }
    // The SDK supplies a URL and fetch init. Undici uses the same web streams,
    // but also accepts a dispatcher, which the Next.js fetch wrapper may drop.
    const response = await request(url, {
      ...(init as Parameters<typeof request>[1]),
      dispatcher,
      redirect: "error",
    });
    return new Response(response.body as ReadableStream<Uint8Array> | null, {
      status: response.status,
      statusText: response.statusText,
      headers: Array.from(response.headers.entries()),
    });
  };
}
