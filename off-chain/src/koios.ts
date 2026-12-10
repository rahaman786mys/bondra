import { KoiosProvider } from "@meshsdk/core";

/**
 * A Koios provider Mesh can actually talk to.
 *
 * Mesh's KoiosProvider uses axios; the public Koios endpoints reject that
 * client (403 "Unauthorized Auth Token") while the same requests over `fetch`
 * return 200. Rather than fork Mesh's mapping code, this swaps the axios
 * adapter on the provider instance for a fetch transport — every method
 * (UTxOs, protocol parameters, evaluate via /ogmios, submit) keeps working.
 *
 * It also maps the one endpoint Mesh's `get()` cannot know about:
 * `blocks/latest` → Koios `/tip`, so `chainTime()` works on a keyless endpoint.
 *
 * Browser-safe: only `fetch` is used, so the UI imports this too.
 */

type AxiosishConfig = {
  url?: string;
  baseURL?: string;
  method?: string;
  headers?: Record<string, unknown>;
  data?: unknown;
};

function headersOf(config: AxiosishConfig): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(config.headers ?? {})) {
    if (typeof v !== "string") continue;
    if (k.toLowerCase() === "authorization" && /^\s*(bearer\s*)?(undefined)?\s*$/i.test(v)) continue;
    out[k] = v;
  }
  return out;
}

async function fetchAdapter(config: AxiosishConfig) {
  const base = config.baseURL ?? "";
  const raw = config.url ?? "";
  const joined = /^https?:\/\//.test(raw)
    ? raw
    : `${base.replace(/\/+$/, "")}/${raw.replace(/^\/+/, "")}`;
  const url = joined;
  const method = (config.method ?? "get").toUpperCase();
  const headers = headersOf(config);

  let body: string | Uint8Array | undefined;
  const data = config.data;
  if (data !== undefined && method !== "GET" && method !== "HEAD") {
    if (typeof data === "string") {
      body = data;
    } else if (data instanceof Uint8Array) {
      body = data;
    } else {
      body = JSON.stringify(data);
      headers["Content-Type"] ??= "application/json";
    }
  }

  const res = await fetch(url, { method, headers, body: body as never });
  const text = await res.text();
  let payload: unknown = text;
  try {
    payload = text.length > 0 ? JSON.parse(text) : null;
  } catch {
    /* keep the raw text (e.g. a submitted tx hash) */
  }

  const responseHeaders: Record<string, string> = {};
  res.headers.forEach((v, k) => {
    responseHeaders[k] = v;
  });

  if (!res.ok) {
    const err = new Error(`Koios request failed (${res.status})`) as Error & {
      response?: unknown;
      config?: unknown;
      isAxiosError?: boolean;
    };
    err.response = { status: res.status, data: payload, headers: responseHeaders, config };
    err.config = config;
    err.isAxiosError = true;
    throw err;
  }

  return { data: payload, status: res.status, statusText: res.statusText, headers: responseHeaders, config };
}

/** Wrap a KoiosProvider with a fetch transport and the `/tip` mapping. */
export function createKoiosProvider(baseUrl: string): KoiosProvider {
  const provider = new KoiosProvider(baseUrl);
  const internal = provider as unknown as {
    _axiosInstance: { defaults: { adapter: unknown; baseURL?: string } };
  };
  // KoiosProvider interprets a bare string as a network name and builds a
  // remote URL. Force the baseURL back to what the caller gave us (which may
  // be a same-origin proxy path like "/koios").
  internal._axiosInstance.defaults.baseURL = baseUrl;
  internal._axiosInstance.defaults.adapter = fetchAdapter;

  const originalGet = provider.get.bind(provider);
  provider.get = async (endpoint: string) => {
    if (endpoint === "blocks/latest") {
      const tip = (await originalGet("tip")) as { block_time?: number; abs_slot?: number; block_height?: number; hash?: string }[];
      const head = Array.isArray(tip) ? tip[0] : tip;
      return { time: head?.block_time, slot: head?.abs_slot, height: head?.block_height, hash: head?.hash };
    }
    return originalGet(endpoint);
  };

  return provider;
}
