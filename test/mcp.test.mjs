// End-to-end tests: spawn the compiled MCP server over stdio and speak real MCP JSON-RPC.
// Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER = path.resolve(here, "..", "lib", "index.js");

const EXPECTED_TOOLS = [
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
];

/** Minimal MCP stdio client speaking newline-delimited JSON-RPC 2.0. */
class McpStdioClient {
  constructor(env = {}) {
    this.nextId = 1;
    this.pending = new Map();
    this.buffer = "";
    this.stderr = "";
    this.stdoutNonJson = [];
    const cleanEnv = { ...process.env };
    for (const k of [
      "RAPIDAPI_KEY", "DIRECT_MODE", "ADMIN_API_KEY",
      "MAILAUTH_BASE_URL", "EMAILCHECK_BASE_URL", "DOMAININTEL_BASE_URL",
      "MAILAUTH_RAPIDAPI_HOST", "EMAILCHECK_RAPIDAPI_HOST", "DOMAININTEL_RAPIDAPI_HOST",
    ]) delete cleanEnv[k];
    this.proc = spawn(process.execPath, [SERVER], { env: { ...cleanEnv, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", (chunk) => this.onData(chunk));
    this.proc.stderr.setEncoding("utf8");
    this.proc.stderr.on("data", (c) => (this.stderr += c));
  }

  onData(chunk) {
    this.buffer += chunk;
    let idx;
    while ((idx = this.buffer.indexOf("\n")) >= 0) {
      const line = this.buffer.slice(0, idx).trim();
      this.buffer = this.buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        this.stdoutNonJson.push(line);
        continue;
      }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error("JSON-RPC error " + msg.error.code + ": " + msg.error.message));
        else resolve(msg.result);
      }
    }
  }

  request(method, params = {}, timeoutMs = 60000) {
    const id = this.nextId++;
    const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Timeout waiting for " + method + ". stderr: " + this.stderr));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.proc.stdin.write(payload);
    });
  }

  notify(method, params = {}) {
    this.proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }

  async initialize() {
    const result = await this.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "domain-mail-mcp-e2e", version: "0.0.1" },
    });
    this.notify("notifications/initialized");
    return result;
  }

  async callTool(name, args = {}) {
    return this.request("tools/call", { name, arguments: args });
  }

  close() {
    this.proc.stdin.end();
    this.proc.kill();
  }
}

function textOf(result) {
  return (result.content || []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
}

function parseJsonText(result) {
  const t = textOf(result);
  try {
    return JSON.parse(t);
  } catch {
    assert.fail("Tool result is not JSON: " + t.slice(0, 500));
  }
}

// ---------------------------------------------------------------- tool registry
test("initialize + tools/list: all 13 tools registered with valid JSON Schemas", async () => {
  const c = new McpStdioClient({});
  try {
    const init = await c.initialize();
    assert.equal(init.serverInfo.name, "domain-mail-mcp");
    assert.ok(init.capabilities.tools, "server advertises tools capability");
    assert.ok(init.protocolVersion, "protocol version negotiated");

    const { tools } = await c.request("tools/list");
    const names = tools.map((t) => t.name).sort();
    assert.deepEqual(names, [...EXPECTED_TOOLS].sort());
    assert.equal(tools.length, 13);

    for (const t of tools) {
      assert.ok(typeof t.description === "string" && t.description.length > 60, t.name + " has a useful description");
      assert.equal(t.inputSchema.type, "object", t.name + " inputSchema is an object schema");
      assert.ok(t.inputSchema.properties && typeof t.inputSchema.properties === "object", t.name + " has properties");
      for (const [p, s] of Object.entries(t.inputSchema.properties)) {
        assert.ok(s.type || s.enum || s.anyOf, t.name + "." + p + " has a type");
        assert.ok(typeof s.description === "string" && s.description.length > 0, t.name + "." + p + " is described");
      }
      assert.equal(t.annotations?.readOnlyHint, true, t.name + " is marked read-only");
    }
    const required = Object.fromEntries(tools.map((t) => [t.name, t.inputSchema.required || []]));
    assert.deepEqual(required.audit_email_auth, ["domain"]);
    assert.deepEqual(required.validate_email, ["email"]);
    assert.deepEqual(required.batch_validate_emails, ["emails"]);
    assert.deepEqual(required.batch_audit_email_auth, ["domains"]);
    assert.deepEqual(required.domain_intel, ["domain"]);
    assert.deepEqual(c.stdoutNonJson, [], "stdout carries only JSON-RPC");
  } finally {
    c.close();
  }
});

// ---------------------------------------------------------------- missing key
test("missing RAPIDAPI_KEY: server starts and tool calls return an actionable setup message", async () => {
  const c = new McpStdioClient({});
  try {
    await c.initialize();
    const { tools } = await c.request("tools/list");
    assert.equal(tools.length, 13, "tools are listed even without a key");
    for (const [name, args] of [
      ["audit_email_auth", { domain: "stripe.com" }],
      ["validate_email", { email: "john@gmial.com" }],
      ["domain_intel", { domain: "github.com" }],
    ]) {
      const res = await c.callTool(name, args);
      assert.equal(res.isError, true, name + " flagged as error");
      const msg = textOf(res);
      assert.match(msg, /RAPIDAPI_KEY is not set/);
      assert.match(msg, /https:\/\/rapidapi\.com\/auth\/sign-up/);
      assert.match(msg, /DIRECT_MODE=true/);
    }
    assert.equal(c.proc.exitCode, null, "server did not crash");
    assert.match(c.stderr, /RAPIDAPI_KEY missing/);
  } finally {
    c.close();
  }
});

test("invalid arguments are rejected by the schema without calling upstream", async () => {
  const c = new McpStdioClient({ DIRECT_MODE: "true" });
  try {
    await c.initialize();
    let rejected = false;
    try {
      const res = await c.callTool("batch_validate_emails", { emails: [] });
      rejected = res.isError === true;
    } catch {
      rejected = true;
    }
    assert.ok(rejected, "empty emails array rejected");
    const res2 = await c.callTool("check_disposable_email", {});
    assert.equal(res2.isError, true);
    assert.match(textOf(res2), /email.*domain/);
  } finally {
    c.close();
  }
});

// ---------------------------------------------------------------- direct live calls
test("DIRECT_MODE=true: live calls return real structured JSON", async (t) => {
  const c = new McpStdioClient({ DIRECT_MODE: "true" });
  try {
    await c.initialize();

    let t0 = Date.now();
    const audit = await c.callTool("audit_email_auth", { domain: "stripe.com" });
    assert.notEqual(audit.isError, true, textOf(audit));
    const a = parseJsonText(audit);
    assert.equal(a.domain, "stripe.com");
    assert.equal(typeof a.score, "number");
    assert.match(a.grade, /^[A-F][+]?$/);
    for (const k of ["spf", "dmarc", "dkim", "mx"]) assert.equal(typeof a[k], "object", "audit has " + k);
    assert.ok(Array.isArray(a.issues) && Array.isArray(a.fix_records));
    t.diagnostic("audit_email_auth stripe.com -> score " + a.score + " grade " + a.grade + " (" + (Date.now() - t0) + " ms incl. MCP overhead)");

    t0 = Date.now();
    const val = await c.callTool("validate_email", { email: "john@gmial.com" });
    assert.notEqual(val.isError, true, textOf(val));
    const v = parseJsonText(val);
    assert.equal(v.input, "john@gmial.com");
    assert.equal(v.did_you_mean, "john@gmail.com");
    assert.equal(typeof v.valid, "boolean");
    assert.equal(typeof v.domain_checks, "object");
    t.diagnostic("validate_email john@gmial.com -> did_you_mean " + v.did_you_mean + ", reason " + v.reason + " (" + (Date.now() - t0) + " ms)");

    t0 = Date.now();
    const intel = await c.callTool("domain_intel", { domain: "github.com" });
    assert.notEqual(intel.isError, true, textOf(intel));
    const d = parseJsonText(intel);
    assert.equal(d.domain, "github.com");
    assert.equal(d.registered, true);
    assert.ok(d.rdap && typeof d.rdap === "object", "intel has rdap");
    assert.ok(d.dns && Array.isArray(d.dns.a), "intel has dns.a");
    t.diagnostic("domain_intel github.com -> registrar " + d.rdap.registrar + ", age_days " + d.rdap.age_days + " (" + (Date.now() - t0) + " ms)");
  } finally {
    c.close();
  }
});

test("DIRECT_MODE=true: every remaining tool works live", async (t) => {
  const c = new McpStdioClient({ DIRECT_MODE: "true" });
  const calls = [
    ["check_spf", { domain: "google.com" }, (j) => j.spf && typeof j.spf.found === "boolean"],
    ["check_dmarc", { domain: "google.com" }, (j) => j.dmarc && typeof j.dmarc.found === "boolean"],
    ["check_dkim", { domain: "google.com", selectors: ["google"] }, (j) => j.dkim && Array.isArray(j.dkim.selectors_checked)],
    ["check_mx", { domain: "google.com" }, (j) => j.mx && Array.isArray(j.mx.records)],
    ["batch_audit_email_auth", { domains: ["google.com", "github.com"] }, (j) => JSON.stringify(j).includes("github.com")],
    ["check_disposable_email", { domain: "mailinator.com" }, (j) => JSON.stringify(j).includes("disposable")],
    ["check_disposable_email", { email: "a@gmail.com" }, (j) => JSON.stringify(j).includes("disposable")],
    ["batch_validate_emails", { emails: ["user@gmail.com", "john@gmial.com"] }, (j) => JSON.stringify(j).includes("gmial.com")],
    ["domain_rdap", { domain: "github.com" }, (j) => j.rdap || j.registered !== undefined],
    ["domain_dns", { domain: "github.com" }, (j) => j.dns && Array.isArray(j.dns.ns)],
    ["check_security_headers", { domain: "github.com" }, (j) => JSON.stringify(j).includes("grade") || JSON.stringify(j).includes("score")],
    ["domain_intel", { domain: "https://www.cloudflare.com/", include: ["dns"] }, (j) => j.dns && !j.rdap],
  ];
  try {
    await c.initialize();
    for (const [name, args, check] of calls) {
      const t0 = Date.now();
      const res = await c.callTool(name, args);
      assert.notEqual(res.isError, true, name + " failed: " + textOf(res).slice(0, 400));
      const j = parseJsonText(res);
      assert.ok(check(j), name + " unexpected shape: " + JSON.stringify(j).slice(0, 300));
      t.diagnostic(name + " " + JSON.stringify(args) + " ok (" + (Date.now() - t0) + " ms)");
    }
  } finally {
    c.close();
  }
});

test("upstream 4xx errors are surfaced as tool errors with the API error body", async () => {
  const c = new McpStdioClient({ DIRECT_MODE: "true" });
  try {
    await c.initialize();
    const res = await c.callTool("audit_email_auth", { domain: "not a domain!!" });
    assert.equal(res.isError, true);
    const j = parseJsonText(res);
    assert.match(j.error, /HTTP 4\d\d/);
    assert.ok(j.response, "includes upstream response");
  } finally {
    c.close();
  }
});

// ---------------------------------------------------------------- RapidAPI routing (mock gateway)
let mock;
let mockPort;
const seen = [];
before(async () => {
  mock = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body });
      if (req.headers["x-rapidapi-key"] === "bad-key") {
        res.writeHead(403, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: "You are not subscribed to this API." }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ mock: true, path: req.url, body: body ? JSON.parse(body) : null }));
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  mockPort = mock.address().port;
});
after(() => mock.close());

test("RapidAPI mode: sends X-RapidAPI-Key + X-RapidAPI-Host to each API's configured host", async () => {
  const c2 = new McpStdioClient({
    RAPIDAPI_KEY: "test-rapid-key",
    MAILAUTH_RAPIDAPI_HOST: "http://127.0.0.1:" + mockPort,
    EMAILCHECK_RAPIDAPI_HOST: "http://127.0.0.1:" + mockPort,
    DOMAININTEL_RAPIDAPI_HOST: "http://127.0.0.1:" + mockPort,
  });
  try {
    seen.length = 0;
    await c2.initialize();
    const r1 = await c2.callTool("check_spf", { domain: "stripe.com", selectors: undefined });
    assert.notEqual(r1.isError, true, textOf(r1));
    const r2 = await c2.callTool("batch_validate_emails", { emails: ["a@b.com"] });
    assert.notEqual(r2.isError, true, textOf(r2));
    const r3 = await c2.callTool("domain_dns", { domain: "github.com" });
    assert.notEqual(r3.isError, true, textOf(r3));

    assert.equal(seen.length, 3);
    assert.equal(seen[0].url, "/v1/spf?domain=stripe.com");
    assert.equal(seen[1].method, "POST");
    assert.equal(seen[1].url, "/v1/batch");
    assert.deepEqual(JSON.parse(seen[1].body), { emails: ["a@b.com"] });
    assert.equal(seen[2].url, "/v1/dns?domain=github.com");
    for (const s of seen) {
      assert.equal(s.headers["x-rapidapi-key"], "test-rapid-key");
      assert.equal(s.headers["x-rapidapi-host"], "127.0.0.1:" + mockPort);
      assert.equal(s.headers["x-api-key"], undefined);
    }

    // Rejected key -> helpful error
    const c3 = new McpStdioClient({ RAPIDAPI_KEY: "bad-key", MAILAUTH_RAPIDAPI_HOST: "http://127.0.0.1:" + mockPort });
    try {
      await c3.initialize();
      const bad = await c3.callTool("check_mx", { domain: "stripe.com" });
      assert.equal(bad.isError, true);
      const j = parseJsonText(bad);
      assert.match(j.error, /HTTP 403/);
      assert.match(j.hint, /subscribed to MailAuth Check/);
    } finally {
      c3.close();
    }
  } finally {
    c2.close();
  }
});

test("DIRECT_MODE / *_BASE_URL overrides take precedence and send ADMIN_API_KEY as X-API-Key", async () => {
  const c = new McpStdioClient({
    RAPIDAPI_KEY: "ignored-key",
    MAILAUTH_BASE_URL: "http://127.0.0.1:" + mockPort + "/",
    ADMIN_API_KEY: "admin-secret",
  });
  try {
    seen.length = 0;
    await c.initialize();
    const r = await c.callTool("check_dmarc", { domain: "stripe.com" });
    assert.notEqual(r.isError, true, textOf(r));
    // Other APIs fall back to their default direct origins when only one *_BASE_URL is set.
    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "/v1/dmarc?domain=stripe.com");
    assert.equal(seen[0].headers["x-api-key"], "admin-secret");
    assert.equal(seen[0].headers["x-rapidapi-key"], undefined);
  } finally {
    c.close();
  }
});
