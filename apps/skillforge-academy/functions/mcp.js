/**
 * CORS-enabled Streamable HTTP MCP 2025-06-18 server for SkillForge Academy.
 * Runs natively as a Cloudflare Pages Function at `/mcp` and is mounted at the
 * identical route by local `scripts/serve_dual.mjs`.
 */

import { TRACKS, computeDeterministicQuote, formatUsd } from "../catalog.js";

const PROTOCOL_VERSION = "2025-06-18";

const MCP_TOOLS = [
  {
    name: "list_skillforge_tracks",
    description: "List all 8 SkillForge Academy tracks with ask prices, SLA delivery days, seats, imagery, excerpts, categories, and open-license attribution terms.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        licenseFilter: {
          type: "string",
          description: "Optional license filter such as Apache-2.0, CC-BY-4.0, or MIT.",
        },
        category: {
          type: "string",
          description: "Optional group filter such as Multi-Agent, Protocols & MCP, UI & AG-UI, or Trust & Security.",
        },
        query: {
          type: "string",
          description: "Optional keyword search against title, excerpt, or license.",
        },
        page: {
          type: "integer",
          minimum: 1,
          default: 1,
        },
        pageSize: {
          type: "integer",
          minimum: 1,
          maximum: 24,
          default: 8,
        },
      },
    },
  },
  {
    name: "compute_bundle_quote",
    description: "Deterministically calculate a multi-seat / sandbox bundle quote and SHA-256 quote digest.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["trackId", "seats"],
      properties: {
        trackId: { type: "string", enum: TRACKS.map((t) => t.id) },
        seats: { type: "integer", minimum: 1, maximum: 25 },
        includeSandboxAddon: { type: "boolean", default: false },
      },
    },
  },
  {
    name: "verify_attribution_policy",
    description: "Verify whether a track satisfies AI Commons attribution and open-license policy requirements.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["trackId", "requireOpenLicense"],
      properties: {
        trackId: { type: "string", enum: TRACKS.map((t) => t.id) },
        requireOpenLicense: { type: "boolean" },
      },
    },
  },
];

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Authorization",
    "Access-Control-Expose-Headers": "Mcp-Session-Id",
    ...extra,
  };
}

async function sha256Short(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

async function executeTool(name, args) {
  if (name === "list_skillforge_tracks") {
    const licFilter = String(args?.licenseFilter || "").trim().toLowerCase();
    const catFilter = String(args?.category || "").trim().toLowerCase();
    const q = String(args?.query || "").trim().toLowerCase();
    const filtered = TRACKS.filter((t) => {
      if (licFilter && !t.license.toLowerCase().includes(licFilter)) return false;
      if (catFilter && catFilter !== "all" && String(t.group || "").toLowerCase() !== catFilter) return false;
      if (q && !`${t.title} ${t.excerpt || ""} ${t.license} ${t.group || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const pageSize = Math.max(1, Math.min(24, Math.trunc(Number(args?.pageSize || 8))));
    const page = Math.max(1, Math.trunc(Number(args?.page || 1)));
    const start = (page - 1) * pageSize;
    const items = filtered.slice(start, start + pageSize).map((t) => ({
      id: t.id,
      title: t.title,
      category: t.category,
      group: t.group || "",
      excerpt: t.excerpt || "",
      image: t.image || "",
      askCents: t.askCents,
      askDisplay: formatUsd(t.askCents),
      floorCents: t.floorCents,
      deliveryDays: t.deliveryDays,
      seatsAvailable: t.seatsAvailable,
      license: t.license,
      attributionText: t.attributionText,
    }));
    return {
      ok: true,
      origin: "skillforge-academy",
      page,
      pageSize,
      total: filtered.length,
      tracks: items,
    };
  }

  if (name === "compute_bundle_quote") {
    const res = computeDeterministicQuote(args?.trackId, args?.seats, Boolean(args?.includeSandboxAddon));
    if (!res.ok) return { ok: false, error: res.reason };
    const digest = await sha256Short(JSON.stringify(res.quote));
    return { ok: true, quote: res.quote, quoteDigest: digest };
  }

  if (name === "verify_attribution_policy") {
    const track = TRACKS.find((t) => t.id === args?.trackId);
    if (!track) return { ok: false, error: `Track "${args?.trackId}" not found.` };
    const openLicenses = new Set(["Apache-2.0", "CC-BY-4.0", "MIT"]);
    const compliant = !args?.requireOpenLicense || openLicenses.has(track.license);
    return {
      ok: true,
      trackId: track.id,
      license: track.license,
      attributionRequired: track.attributionRequired,
      attributionText: track.attributionText,
      compliant,
    };
  }

  throw new Error(`Unknown MCP tool "${name}".`);
}

function jsonRpcResponse(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function jsonRpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

/**
 * Core Fetch-API handler for Streamable HTTP MCP 2025-06-18 requests.
 *
 * :param request: Standard Fetch Request.
 * :return: Standard Fetch Response (JSON or SSE stream).
 */
export async function handleMcpRequest(request) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  if (request.method === "GET") {
    return new Response(
      JSON.stringify({
        service: "SkillForge Academy MCP Server",
        protocol: PROTOCOL_VERSION,
        transport: "streamable-http",
        tools: MCP_TOOLS.map((t) => t.name),
      }),
      { status: 200, headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" }) }
    );
  }

  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405, headers: corsHeaders() });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify(jsonRpcError(null, -32700, "Invalid JSON payload")), {
      status: 400,
      headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" }),
    });
  }

  const { id, method, params } = body || {};
  const sessionId = request.headers.get("Mcp-Session-Id") || `sf-mcp-${crypto.randomUUID().slice(0, 8)}`;

  if (method === "notifications/initialized") {
    return new Response(null, { status: 202, headers: corsHeaders({ "Mcp-Session-Id": sessionId }) });
  }

  if (method === "initialize") {
    return new Response(
      JSON.stringify(
        jsonRpcResponse(id, {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: { listChanged: false } },
          serverInfo: {
            name: "skillforge-academy-mcp",
            title: "SkillForge Academy Streamable MCP",
            version: "1.0.0",
          },
        })
      ),
      {
        status: 200,
        headers: corsHeaders({
          "Content-Type": "application/json; charset=utf-8",
          "Mcp-Session-Id": sessionId,
        }),
      }
    );
  }

  if (method === "tools/list") {
    return new Response(JSON.stringify(jsonRpcResponse(id, { tools: MCP_TOOLS })), {
      status: 200,
      headers: corsHeaders({
        "Content-Type": "application/json; charset=utf-8",
        "Mcp-Session-Id": sessionId,
      }),
    });
  }

  if (method === "tools/call") {
    const toolName = params?.name;
    const toolArgs = params?.arguments || {};
    const accept = request.headers.get("Accept") || "";
    const wantsSse = accept.includes("text/event-stream");

    try {
      const output = await executeTool(toolName, toolArgs);
      const rpcResult = jsonRpcResponse(id, {
        content: [{ type: "text", text: JSON.stringify(output) }],
        isError: output?.ok === false,
      });

      if (wantsSse) {
        const enc = new TextEncoder();
        const stream = new ReadableStream({
          start(controller) {
            const progressNotice = {
              jsonrpc: "2.0",
              method: "notifications/progress",
              params: {
                progress: 1,
                total: 1,
                message: `SkillForge MCP evaluated ${toolName}`,
              },
            };
            controller.enqueue(enc.encode(`data: ${JSON.stringify(progressNotice)}\n\n`));
            controller.enqueue(enc.encode(`data: ${JSON.stringify(rpcResult)}\n\n`));
            controller.close();
          },
        });
        return new Response(stream, {
          status: 200,
          headers: corsHeaders({
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-store",
            "Mcp-Session-Id": sessionId,
          }),
        });
      }

      return new Response(JSON.stringify(rpcResult), {
        status: 200,
        headers: corsHeaders({
          "Content-Type": "application/json; charset=utf-8",
          "Mcp-Session-Id": sessionId,
        }),
      });
    } catch (err) {
      return new Response(JSON.stringify(jsonRpcError(id, -32602, err.message)), {
        status: 200,
        headers: corsHeaders({
          "Content-Type": "application/json; charset=utf-8",
          "Mcp-Session-Id": sessionId,
        }),
      });
    }
  }

  return new Response(JSON.stringify(jsonRpcError(id, -32601, `Method "${method}" not found`)), {
    status: 404,
    headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" }),
  });
}

export async function onRequest(context) {
  return handleMcpRequest(context.request);
}
