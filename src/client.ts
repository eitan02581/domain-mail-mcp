import { APIS, resolveRoute, type ApiId } from "./config.js";

export const VERSION = "0.1.0";
const USER_AGENT = "domain-mail-mcp/" + VERSION;

export interface ApiResult {
  ok: boolean;
  text: string;
}

type Query = Record<string, string | undefined>;

export interface CallSpec {
  api: ApiId;
  method: "GET" | "POST";
  path: string;
  query?: Query;
  body?: unknown;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function parseMaybeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function buildUrl(baseUrl: string, path: string, query?: Query): string {
  const url = new URL(baseUrl + path);
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, v);
  }
  return url.toString();
}

function errorHint(status: number, mode: "rapidapi" | "direct", api: ApiId): string | undefined {
  const def = APIS[api];
  if (mode === "rapidapi") {
    if (status === 401 || status === 403) {
      return "RapidAPI rejected the request. Check that RAPIDAPI_KEY is correct and that you are subscribed to " + def.label + " (" + def.listingUrl + "). Also verify " + def.rapidApiHostEnv + " matches the listing's X-RapidAPI-Host.";
    }
    if (status === 429) {
      return "RapidAPI rate limit or monthly quota reached for " + def.label + ". Wait and retry, or upgrade your RapidAPI plan (" + def.listingUrl + ").";
    }
    if (status === 404) {
      return "Endpoint not found on the RapidAPI gateway. Check that " + def.rapidApiHostEnv + " is the exact X-RapidAPI-Host of the " + def.label + " listing.";
    }
  } else if (status === 401 || status === 403) {
    return "The origin requires credentials. In direct mode set ADMIN_API_KEY (sent as X-API-Key) if the Worker enforces the RapidAPI proxy secret.";
  }
  if (status >= 500) return "Upstream error. Retry in a few seconds.";
  return undefined;
}

/** Perform one API call with routing, timeout and a small retry for transient network/5xx failures. */
export async function callApi(spec: CallSpec): Promise<ApiResult> {
  const route = resolveRoute(spec.api);
  if (!route.ok) return { ok: false, text: route.message };

  const url = buildUrl(route.baseUrl, spec.path, spec.query);
  const host = new URL(url).host;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": USER_AGENT,
    ...route.headers,
  };
  let body: string | undefined;
  if (spec.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(spec.body);
  }

  const maxAttempts = 3;
  let lastNetworkError = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, { method: spec.method, headers, body, signal: AbortSignal.timeout(route.timeoutMs) });
    } catch (err) {
      const e = err as Error & { cause?: { code?: string } };
      lastNetworkError =
        e.name === "TimeoutError"
          ? "timed out after " + route.timeoutMs + " ms"
          : e.message + (e.cause?.code ? " (" + e.cause.code + ")" : "");
      if (attempt < maxAttempts) {
        await sleep(300 * attempt);
        continue;
      }
      return {
        ok: false,
        text: "Network error calling " + APIS[spec.api].label + " (" + route.mode + " mode, " + host + "): " + lastNetworkError,
      };
    }

    const text = await res.text();
    if (res.status >= 500 && attempt < maxAttempts) {
      await sleep(300 * attempt);
      continue;
    }

    const data = parseMaybeJson(text);
    if (!res.ok) {
      const hint = errorHint(res.status, route.mode, spec.api);
      const payload = {
        error: APIS[spec.api].label + " returned HTTP " + res.status,
        ...(hint ? { hint } : {}),
        response: data,
      };
      return { ok: false, text: pretty(payload) };
    }
    return { ok: true, text: typeof data === "string" ? data : pretty(data) };
  }
  return { ok: false, text: "Request failed: " + (lastNetworkError || "unknown error") };
}
