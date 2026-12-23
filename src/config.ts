/**
 * Configuration & routing for domain-mail-mcp.
 *
 * Two routing modes:
 *  1. RapidAPI mode (default, production for end users): every request goes to the
 *     RapidAPI gateway (https://<api>.p.rapidapi.com) with the user's RAPIDAPI_KEY,
 *     so usage is billed on the user's RapidAPI subscription.
 *  2. Direct mode (development / testing): requests go straight to our Cloudflare
 *     Workers. Enabled by DIRECT_MODE=true or by setting any *_BASE_URL override.
 *
 * Environment is read on every tool call (not at startup), so a missing key never
 * crashes the server: the tool call returns an actionable setup message instead.
 */

export type ApiId = "mailauth" | "emailcheck" | "domainintel";

export interface ApiDefinition {
  id: ApiId;
  label: string;
  /** Env var holding the RapidAPI host for this API. */
  rapidApiHostEnv: string;
  /** Live RapidAPI gateway host (X-RapidAPI-Host) of the public listing. */
  defaultRapidApiHost: string;
  /** Env var overriding the direct base URL. */
  baseUrlEnv: string;
  /** Live Cloudflare Worker origin. */
  defaultDirectBaseUrl: string;
  /** Public RapidAPI Hub listing URL. */
  listingUrl: string;
}

/** Live RapidAPI hosts and public Hub listings (overridable via the *_RAPIDAPI_HOST env vars). */
export const APIS: Record<ApiId, ApiDefinition> = {
  mailauth: {
    id: "mailauth",
    label: "MailAuth Check",
    rapidApiHostEnv: "MAILAUTH_RAPIDAPI_HOST",
    defaultRapidApiHost: "mailauth-check-api.p.rapidapi.com",
    baseUrlEnv: "MAILAUTH_BASE_URL",
    defaultDirectBaseUrl: "https://mailauth-api.egltd.workers.dev",
    listingUrl: "https://rapidapi.com/elnekaveapis/api/mailauth-check-api",
  },
  emailcheck: {
    id: "emailcheck",
    label: "EmailCheck",
    rapidApiHostEnv: "EMAILCHECK_RAPIDAPI_HOST",
    defaultRapidApiHost: "emailcheck-api1.p.rapidapi.com",
    baseUrlEnv: "EMAILCHECK_BASE_URL",
    defaultDirectBaseUrl: "https://emailcheck-api.egltd.workers.dev",
    listingUrl: "https://rapidapi.com/elnekaveapis/api/emailcheck-api1",
  },
  domainintel: {
    id: "domainintel",
    label: "DomainIntel",
    rapidApiHostEnv: "DOMAININTEL_RAPIDAPI_HOST",
    defaultRapidApiHost: "domainintel-api.p.rapidapi.com",
    baseUrlEnv: "DOMAININTEL_BASE_URL",
    defaultDirectBaseUrl: "https://domainintel-api.egltd.workers.dev",
    listingUrl: "https://rapidapi.com/elnekaveapis/api/domainintel-api",
  },
};

export const RAPIDAPI_SIGNUP_URL = "https://rapidapi.com/auth/sign-up";
export const RAPIDAPI_APPS_URL = "https://rapidapi.com/developer/apps";
export const DEFAULT_TIMEOUT_MS = 30_000;

export type Route =
  | { ok: true; mode: "rapidapi" | "direct"; api: ApiId; baseUrl: string; headers: Record<string, string>; timeoutMs: number }
  | { ok: false; message: string };

function clean(v: string | undefined): string | undefined {
  const t = v?.trim();
  return t ? t : undefined;
}

function isTruthy(v: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes((v ?? "").trim().toLowerCase());
}

function stripTrailingSlash(u: string): string {
  return u.replace(/\/+$/, "");
}

/** Accepts "host", "https://host" or "http://host:port" and returns { baseUrl, host }. */
function normalizeRapidHost(raw: string): { baseUrl: string; host: string } {
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  const u = new URL(withScheme);
  return { baseUrl: stripTrailingSlash(`${u.protocol}//${u.host}${u.pathname}`), host: u.host };
}

export function isDirectMode(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isTruthy(env.DIRECT_MODE)) return true;
  return (Object.values(APIS) as ApiDefinition[]).some((a) => clean(env[a.baseUrlEnv]) !== undefined);
}

export function getRapidApiKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return clean(env.RAPIDAPI_KEY);
}

export function setupMessage(): string {
  const listings = (Object.values(APIS) as ApiDefinition[])
    .map((a) => `   - ${a.label}: ${a.listingUrl}`)
    .join("\n");
  return [
    "RAPIDAPI_KEY is not set, so this tool cannot call the API.",
    "",
    "domain-mail-mcp uses your own RapidAPI key: each call is billed to your RapidAPI plan (free Basic plans are available).",
    "",
    "How to fix:",
    ` 1. Create a free RapidAPI account: ${RAPIDAPI_SIGNUP_URL}`,
    " 2. Subscribe to the API(s) you want to use:",
    listings,
    ` 3. Copy your key from ${RAPIDAPI_APPS_URL} (Apps -> Authorization -> X-RapidAPI-Key).`,
    ' 4. Add it to this MCP server\'s environment: "env": { "RAPIDAPI_KEY": "<your-rapidapi-key>" } and restart the MCP client.',
    "",
    "Developers testing against the origin directly can set DIRECT_MODE=true instead.",
  ].join("\n");
}

export function resolveRoute(api: ApiId, env: NodeJS.ProcessEnv = process.env): Route {
  const def = APIS[api];
  const timeoutRaw = Number(clean(env.REQUEST_TIMEOUT_MS));
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? timeoutRaw : DEFAULT_TIMEOUT_MS;

  if (isDirectMode(env)) {
    const baseUrl = stripTrailingSlash(clean(env[def.baseUrlEnv]) ?? def.defaultDirectBaseUrl);
    const headers: Record<string, string> = {};
    const admin = clean(env.ADMIN_API_KEY);
    if (admin) headers["X-API-Key"] = admin;
    return { ok: true, mode: "direct", api, baseUrl, headers, timeoutMs };
  }

  const key = getRapidApiKey(env);
  if (!key) return { ok: false, message: setupMessage() };

  const { baseUrl, host } = normalizeRapidHost(clean(env[def.rapidApiHostEnv]) ?? def.defaultRapidApiHost);
  return {
    ok: true,
    mode: "rapidapi",
    api,
    baseUrl,
    headers: { "X-RapidAPI-Key": key, "X-RapidAPI-Host": host },
    timeoutMs,
  };
}

export function describeMode(env: NodeJS.ProcessEnv = process.env): string {
  if (isDirectMode(env)) return "direct (development) mode -> Cloudflare Workers origins";
  if (getRapidApiKey(env)) return "RapidAPI mode (RAPIDAPI_KEY set)";
  return "RapidAPI mode, RAPIDAPI_KEY missing (tool calls will return setup instructions)";
}
