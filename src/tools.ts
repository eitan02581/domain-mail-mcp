import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { callApi, type CallSpec } from "./client.js";

const DOMAIN_DESC =
  'Domain to check, e.g. "stripe.com". URLs (https://example.com/path), email addresses (user@example.com), ports and trailing dots are accepted and normalized.';
const SELECTORS_DESC =
  "Optional extra DKIM selectors to check in addition to the 18 common selectors (google, default, selector1, selector2, k1, s1, s2, dkim, mail, mandrill, mailgun, pm, amazonses, resend, zoho, protonmail, sendgrid, mimecast). Max 30.";

const domain = z.string().trim().min(1).max(300).describe(DOMAIN_DESC);
const selectors = z.array(z.string().trim().min(1).max(63)).max(30).optional().describe(SELECTORS_DESC);

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

async function run(spec: CallSpec): Promise<ToolResult> {
  try {
    const r = await callApi(spec);
    return r.ok ? { content: [{ type: "text", text: r.text }] } : { content: [{ type: "text", text: r.text }], isError: true };
  } catch (err) {
    return { content: [{ type: "text", text: "Unexpected error: " + (err as Error).message }], isError: true };
  }
}

const sections = z.enum(["rdap", "dns", "headers"]);

export const TOOL_NAMES = [
  "audit_email_auth",
  "check_spf",
  "check_dmarc",
  "check_dkim",
  "check_mx",
  "batch_audit_email_auth",
  "validate_email",
  "check_disposable_email",
  "batch_validate_emails",
  "domain_intel",
  "domain_rdap",
  "domain_dns",
  "check_security_headers",
] as const;

export function registerTools(server: McpServer): void {
  // ---------------- MailAuth Check ----------------
  server.registerTool(
    "audit_email_auth",
    {
      title: "Audit domain email authentication",
      description:
        'Full email authentication & deliverability audit of a domain (MailAuth Check). Checks SPF (including the recursive DNS-lookup count vs. the RFC 7208 limit of 10), DMARC (policy, enforcement, reporting), DKIM (selector discovery, key size, revoked/test keys), MX (provider, Null MX), plus MTA-STS, TLS-RPT and BIMI. Returns a 0-100 score, an A+ to F grade, a one-line summary, prioritized issues and ready-to-paste DNS fix records. Use it to answer "why do my emails go to spam?" or to review a domain before sending campaigns.',
      inputSchema: { domain, selectors },
      annotations: readOnly,
    },
    async ({ domain, selectors }) =>
      run({ api: "mailauth", method: "GET", path: "/v1/audit", query: { domain, selectors: selectors?.join(",") } }),
  );

  server.registerTool(
    "check_spf",
    {
      title: "Check SPF record",
      description:
        "Deep SPF analysis for a domain (MailAuth Check): detects missing or multiple SPF records, resolves include/redirect chains and counts DNS lookups against the limit of 10, reports the all-qualifier policy (-all / ~all / ?all / +all), deprecated ptr usage, issues and suggested SPF fix records.",
      inputSchema: { domain },
      annotations: readOnly,
    },
    async ({ domain }) => run({ api: "mailauth", method: "GET", path: "/v1/spf", query: { domain } }),
  );

  server.registerTool(
    "check_dmarc",
    {
      title: "Check DMARC record",
      description:
        "Deep DMARC analysis for a domain (MailAuth Check): parses all DMARC tags (p, sp, pct, rua, ruf, adkim, aspf...), detects missing, duplicate or invalid records, reports the enforcement level (none / quarantine / reject), checks external report authorization, and returns issues plus upgrade records to move toward enforcement.",
      inputSchema: { domain },
      annotations: readOnly,
    },
    async ({ domain }) => run({ api: "mailauth", method: "GET", path: "/v1/dmarc", query: { domain } }),
  );

  server.registerTool(
    "check_dkim",
    {
      title: "Check DKIM selectors",
      description:
        "DKIM selector discovery and key analysis for a domain (MailAuth Check): probes 18 common selectors plus any you supply, and reports for each found key the algorithm, key size (flags weak 1024-bit keys), revoked keys and test mode, with issues and fix records.",
      inputSchema: { domain, selectors },
      annotations: readOnly,
    },
    async ({ domain, selectors }) =>
      run({ api: "mailauth", method: "GET", path: "/v1/dkim", query: { domain, selectors: selectors?.join(",") } }),
  );

  server.registerTool(
    "check_mx",
    {
      title: "Check MX records & mail provider",
      description:
        "MX analysis for a domain (MailAuth Check): lists MX records with priorities, detects Null MX (domain accepts no mail), identifies the mail provider (Google Workspace, Microsoft 365, etc.) and resolves the primary MX host.",
      inputSchema: { domain },
      annotations: readOnly,
    },
    async ({ domain }) => run({ api: "mailauth", method: "GET", path: "/v1/mx", query: { domain } }),
  );

  server.registerTool(
    "batch_audit_email_auth",
    {
      title: "Batch audit email authentication",
      description:
        "Run the full email authentication audit (SPF, DKIM, DMARC, MX, MTA-STS, TLS-RPT, BIMI, score, grade, issues, fixes) for up to 20 domains in one call (MailAuth Check). Ideal for auditing a list of customer, partner or competitor domains.",
      inputSchema: {
        domains: z.array(z.string().trim().min(1).max(300)).min(1).max(20).describe("1 to 20 domains to audit."),
        selectors,
      },
      annotations: readOnly,
    },
    async ({ domains, selectors }) =>
      run({ api: "mailauth", method: "POST", path: "/v1/batch", body: { domains, ...(selectors?.length ? { selectors } : {}) } }),
  );

  // ---------------- EmailCheck ----------------
  server.registerTool(
    "validate_email",
    {
      title: "Validate email address",
      description:
        'Validate one email address (EmailCheck): RFC syntax, MX / Null MX / implicit MX and NXDOMAIN checks, disposable/temporary domain detection, role-based address detection (info@, support@...), free-provider detection, typo correction ("did you mean", e.g. gmial.com -> gmail.com), canonical form, SPF/DMARC presence, a 0-100 score and a deliverability verdict. No SMTP probing, so it is fast and privacy-friendly. Use before adding contacts to a CRM or mailing list.',
      inputSchema: { email: z.string().trim().min(1).max(320).describe('Email address to validate, e.g. "john@gmial.com".') },
      annotations: readOnly,
    },
    async ({ email }) => run({ api: "emailcheck", method: "GET", path: "/v1/validate", query: { email } }),
  );

  server.registerTool(
    "check_disposable_email",
    {
      title: "Check disposable / temporary email",
      description:
        'Check whether an email address or a domain belongs to a disposable / temporary email provider (EmailCheck), using a bundled list of 12,696 known disposable domains plus heuristics. Provide either "email" or "domain". Useful to block throwaway sign-ups and trial abuse.',
      inputSchema: {
        email: z.string().trim().min(1).max(320).optional().describe("Email address whose domain is checked."),
        domain: z.string().trim().min(1).max(300).optional().describe('Domain to check, e.g. "mailinator.com".'),
      },
      annotations: readOnly,
    },
    async ({ email, domain }) => {
      if (!email && !domain) {
        return { content: [{ type: "text" as const, text: 'Provide either "email" or "domain".' }], isError: true };
      }
      return run({ api: "emailcheck", method: "GET", path: "/v1/disposable", query: { email, domain } });
    },
  );

  server.registerTool(
    "batch_validate_emails",
    {
      title: "Batch validate email addresses",
      description:
        "Validate up to 50 email addresses in one call (EmailCheck). Returns per-address syntax, MX, disposable, role, free-provider, typo suggestion, score and deliverability, plus a summary. Ideal for cleaning a lead or newsletter list.",
      inputSchema: {
        emails: z.array(z.string().trim().min(1).max(320)).min(1).max(50).describe("1 to 50 email addresses to validate."),
      },
      annotations: readOnly,
    },
    async ({ emails }) => run({ api: "emailcheck", method: "POST", path: "/v1/batch", body: { emails } }),
  );

  // ---------------- DomainIntel ----------------
  server.registerTool(
    "domain_intel",
    {
      title: "Domain intelligence report",
      description:
        'Full domain intelligence report (DomainIntel): RDAP/WHOIS registration data (registrar, creation/expiry dates, domain age, EPP status, nameservers, DNSSEC), a DNS snapshot (A, AAAA, CNAME, MX, NS, TXT, CAA, SOA) with hosting/DNS/mail provider hints, an email-security summary (SPF/DMARC/MX) and, when requested, an HTTP security-headers audit with score and grade. Use "include" to fetch only some sections.',
      inputSchema: {
        domain,
        include: z
          .array(sections)
          .min(1)
          .max(3)
          .optional()
          .describe("Sections to include: any of rdap, dns, headers. Default: all sections."),
      },
      annotations: readOnly,
    },
    async ({ domain, include }) =>
      run({ api: "domainintel", method: "GET", path: "/v1/intel", query: { domain, include: include?.join(",") } }),
  );

  server.registerTool(
    "domain_rdap",
    {
      title: "RDAP / WHOIS registration & domain age",
      description:
        "RDAP registration lookup for a domain (DomainIntel), with WHOIS fallback for TLDs without RDAP (.io, .co, ...): registrar and IANA ID, created / updated / expiry dates, age in days, days until expiry, EPP status codes, nameservers and DNSSEC. Useful for domain age checks, expiry monitoring and fraud/lead scoring.",
      inputSchema: { domain },
      annotations: readOnly,
    },
    async ({ domain }) => run({ api: "domainintel", method: "GET", path: "/v1/rdap", query: { domain } }),
  );

  server.registerTool(
    "domain_dns",
    {
      title: "DNS snapshot",
      description:
        "DNS snapshot for a domain (DomainIntel): A, AAAA, CNAME, MX, NS, TXT, CAA and SOA records, whether the domain exists, provider hints (DNS host, hosting, mail provider) and an email-security summary (SPF/DMARC presence and DMARC policy).",
      inputSchema: { domain },
      annotations: readOnly,
    },
    async ({ domain }) => run({ api: "domainintel", method: "GET", path: "/v1/dns", query: { domain } }),
  );

  server.registerTool(
    "check_security_headers",
    {
      title: "HTTP security headers audit",
      description:
        "HTTP security-headers audit for a website (DomainIntel): follows redirects, checks HTTPS enforcement, and grades HSTS, Content-Security-Policy, X-Frame-Options, X-Content-Type-Options, Referrer-Policy and Permissions-Policy with a 0-100 score and A+ to F grade, listing missing headers, issues and copy-paste header recommendations.",
      inputSchema: { domain },
      annotations: readOnly,
    },
    async ({ domain }) => run({ api: "domainintel", method: "GET", path: "/v1/headers", query: { domain } }),
  );
}
