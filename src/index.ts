#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { describeMode } from "./config.js";
import { VERSION } from "./client.js";
import { registerTools } from "./tools.js";

async function main(): Promise<void> {
  const server = new McpServer(
    { name: "domain-mail-mcp", version: VERSION },
    {
      instructions:
        "Domain & email intelligence tools: email authentication audits (SPF, DKIM, DMARC, MX, MTA-STS, TLS-RPT, BIMI), email validation & disposable detection, and domain intelligence (RDAP/WHOIS, DNS, HTTP security headers). Calls are billed to the user's RapidAPI plan via RAPIDAPI_KEY.",
    },
  );
  registerTools(server);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // stdout is reserved for JSON-RPC; log to stderr only.
  console.error("[domain-mail-mcp] v" + VERSION + " ready on stdio - " + describeMode());
}

main().catch((err) => {
  console.error("[domain-mail-mcp] fatal:", err);
  process.exit(1);
});
