# domain-mail-mcp

**Give your AI agent instant domain & email intelligence: SPF/DKIM/DMARC/MX deliverability audits with copy-paste DNS fixes, email validation with disposable & typo detection, and RDAP/WHOIS, DNS & security-header intel, all in one MCP server.**

[![eitan02581/domain-mail-mcp MCP server](https://glama.ai/mcp/servers/eitan02581/domain-mail-mcp/badges/score.svg)](https://glama.ai/mcp/servers/eitan02581/domain-mail-mcp)
[![MCP](https://img.shields.io/badge/MCP-stdio-blue)](https://modelcontextprotocol.io)
[![Tools](https://img.shields.io/badge/tools-13-success)](#tools)
[![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-ESM-3178c6)](https://www.typescriptlang.org)
[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-eitan02581-domain-mail-mcp-f7e3a760/badge.svg)](https://www.tensorblock.co/mcp/servers/github-eitan02581-domain-mail-mcp-f7e3a760)


Works with **Claude Desktop, Cursor, Windsurf, Cline, n8n** and any MCP client that supports stdio servers. Every tool is read-only (DNS, RDAP and HTTP header lookups only) and answers in tens to a few hundred milliseconds from Cloudflare's edge.

## Glama listing

[domain-mail-mcp on Glama](https://glama.ai/mcp/servers/eitan02581/domain-mail-mcp) lets you browse the server's 13 tools, check its quality score, and try it online with [MCP Inspector](https://glama.ai/mcp/inspector) before installing it.

## Why

- **"Why do my emails land in spam?"** -> `audit_email_auth` returns a 0-100 score, A+ to F grade, prioritized issues and DNS records ready to paste.
- **"Is this lead list clean?"** -> `validate_email` / `batch_validate_emails` catch typos (`gmial.com` -> `gmail.com`), disposable domains, role accounts and dead MX.
- **"Who owns this domain and is it safe?"** -> `domain_intel`, `domain_rdap`, `domain_dns`, `check_security_headers`.

## Tools

| Tool | API | What it does | Key inputs |
|---|---|---|---|
| `audit_email_auth` | MailAuth Check | Full audit: SPF, DMARC, DKIM, MX, MTA-STS, TLS-RPT, BIMI + score, grade, issues, fix records | `domain`, `selectors?` |
| `check_spf` | MailAuth Check | Deep SPF: multiple records, recursive lookup count vs. 10, all-policy, ptr, fixes | `domain` |
| `check_dmarc` | MailAuth Check | Deep DMARC: tag parsing, duplicates/invalid, enforcement level, upgrade records | `domain` |
| `check_dkim` | MailAuth Check | DKIM selector discovery (18 common + custom), key size, revoked/test keys | `domain`, `selectors?` |
| `check_mx` | MailAuth Check | MX records, Null MX, mail provider identification, primary MX | `domain` |
| `batch_audit_email_auth` | MailAuth Check | Full audit for up to 20 domains | `domains[]`, `selectors?` |
| `validate_email` | EmailCheck | Syntax, MX/Null MX, disposable, role, free provider, typo suggestion, score, verdict | `email` |
| `check_disposable_email` | EmailCheck | Disposable/temporary detection (12,696-domain list + heuristics) | `email?` or `domain?` |
| `batch_validate_emails` | EmailCheck | Validate up to 50 addresses | `emails[]` |
| `domain_intel` | DomainIntel | Combined RDAP + DNS + email security (+ headers on request) | `domain`, `include?` |
| `domain_rdap` | DomainIntel | RDAP/WHOIS registration, registrar, domain age, expiry, status, DNSSEC | `domain` |
| `domain_dns` | DomainIntel | A, AAAA, CNAME, MX, NS, TXT, CAA, SOA + provider hints | `domain` |
| `check_security_headers` | DomainIntel | HSTS, CSP, XFO, XCTO, Referrer-Policy, Permissions-Policy score & grade | `domain` |

## Get an API key (RapidAPI)

The server calls the APIs through RapidAPI with **your** RapidAPI key, so usage is billed to your RapidAPI plan (free Basic plans available).

1. Sign up free at <https://rapidapi.com/auth/sign-up>.
2. Subscribe to the APIs you need:
   - **MailAuth Check**: <https://rapidapi.com/elnekaveapis/api/mailauth-check-api>
   - **EmailCheck**: <https://rapidapi.com/elnekaveapis/api/emailcheck-api1>
   - **DomainIntel**: <https://rapidapi.com/elnekaveapis/api/domainintel-api>
3. Copy your key from <https://rapidapi.com/developer/apps> (Apps -> Authorization -> `X-RapidAPI-Key`).
4. Put it in `RAPIDAPI_KEY` in your MCP client config (below).

### Plans (RapidAPI)

| API | RapidAPI host | Basic (free) | Pro | Ultra | Mega |
|---|---|---|---|---|---|
| [MailAuth Check](https://rapidapi.com/elnekaveapis/api/mailauth-check-api) | `mailauth-check-api.p.rapidapi.com` | 100 req/mo | $9.99 - 10,000 req/mo | $24.99 - 50,000 req/mo | $59.99 - 200,000 req/mo |
| [EmailCheck](https://rapidapi.com/elnekaveapis/api/emailcheck-api1) | `emailcheck-api1.p.rapidapi.com` | 250 req/mo | $7.99 - 15,000 req/mo | $19.99 - 75,000 req/mo | $49.99 - 300,000 req/mo |
| [DomainIntel](https://rapidapi.com/elnekaveapis/api/domainintel-api) | `domainintel-api.p.rapidapi.com` | 150 req/mo | $8.99 - 10,000 req/mo | $24.99 - 50,000 req/mo | $59.99 - 200,000 req/mo |

Source code: <https://github.com/eitan02581/domain-mail-mcp>

If `RAPIDAPI_KEY` is missing, the server still starts and each tool call returns these setup steps instead of failing silently.

## Installation

### Claude Desktop

Edit `claude_desktop_config.json` (macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`, Windows: `%APPDATA%\Claude\claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "domain-mail": {
      "command": "npx",
      "args": ["-y", "domain-mail-mcp"],
      "env": {
        "RAPIDAPI_KEY": "<your-rapidapi-key>"
      }
    }
  }
}
```

### Cursor

Add to `~/.cursor/mcp.json` (global) or `.cursor/mcp.json` (project):

```json
{
  "mcpServers": {
    "domain-mail": {
      "command": "npx",
      "args": ["-y", "domain-mail-mcp"],
      "env": {
        "RAPIDAPI_KEY": "<your-rapidapi-key>"
      }
    }
  }
}
```

### Windsurf

Add to `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "domain-mail": {
      "command": "npx",
      "args": ["-y", "domain-mail-mcp"],
      "env": {
        "RAPIDAPI_KEY": "<your-rapidapi-key>"
      }
    }
  }
}
```

### Cline

In Cline's MCP settings (`cline_mcp_settings.json`), use the same `mcpServers` entry as above.

### n8n

Use the **MCP Client Tool** node with transport **stdio**, command `npx`, arguments `-y domain-mail-mcp`, and set the environment variable `RAPIDAPI_KEY`.

### Docker

```bash
docker build -t domain-mail-mcp .
docker run -i --rm -e RAPIDAPI_KEY=<your-rapidapi-key> domain-mail-mcp
```

> If the package is not installed from npm, replace `"npx", ["-y", "domain-mail-mcp"]` with `"node", ["/absolute/path/to/mcp-server/lib/index.js"]` after running `npm install && npm run build`.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `RAPIDAPI_KEY` | none | Your RapidAPI key. Required unless direct mode is enabled. |
| `MAILAUTH_RAPIDAPI_HOST` | `mailauth-check-api.p.rapidapi.com` | `X-RapidAPI-Host` of the MailAuth Check listing. |
| `EMAILCHECK_RAPIDAPI_HOST` | `emailcheck-api1.p.rapidapi.com` | `X-RapidAPI-Host` of the EmailCheck listing. |
| `DOMAININTEL_RAPIDAPI_HOST` | `domainintel-api.p.rapidapi.com` | `X-RapidAPI-Host` of the DomainIntel listing. |
| `DIRECT_MODE` | `false` | `true` routes straight to the Cloudflare Workers origins (development/testing). |
| `MAILAUTH_BASE_URL` | `https://mailauth-api.egltd.workers.dev` | Direct-mode override (setting any `*_BASE_URL` enables direct mode). |
| `EMAILCHECK_BASE_URL` | `https://emailcheck-api.egltd.workers.dev` | Direct-mode override. |
| `DOMAININTEL_BASE_URL` | `https://domainintel-api.egltd.workers.dev` | Direct-mode override. |
| `ADMIN_API_KEY` | none | Direct mode only: sent as `X-API-Key` if the origins enforce the RapidAPI proxy secret. |
| `REQUEST_TIMEOUT_MS` | `30000` | Per-request timeout. |

**Routing:** by default requests go to `https://<api>.p.rapidapi.com/...` with `X-RapidAPI-Key` and `X-RapidAPI-Host`. With `DIRECT_MODE=true` (or a `*_BASE_URL` override) they go to the Workers origins, optionally with `X-API-Key: $ADMIN_API_KEY`. Direct mode takes precedence over `RAPIDAPI_KEY`.

## Example prompts

- "Audit stripe.com's email authentication and tell me what DNS records to change."
- "Check these emails for typos and disposable domains: john@gmial.com, a@mailinator.com, info@stripe.com"
- "How old is github.com, who is the registrar, and what is its security-headers grade?"

## Development

```bash
npm install
npm run build      # compiles src/ -> lib/
DIRECT_MODE=true node lib/index.js
npm test           # end-to-end MCP JSON-RPC tests over stdio (includes live calls in direct mode)
```

Project layout:

```
src/config.ts   routing modes, env vars, RapidAPI host defaults, setup message
src/client.ts   HTTP client: headers, timeouts, retries, error mapping
src/tools.ts    the 13 MCP tools (Zod schemas + descriptions)
src/index.ts    stdio entry point
lib/            compiled JavaScript (npm run build)
test/           end-to-end test suite
```

## License

[MIT](LICENSE) (c) 2026 Eitan Elnekave
