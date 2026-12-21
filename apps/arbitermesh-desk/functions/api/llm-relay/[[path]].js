/**
 * Stateless Edge LLM Relay for enterprise Azure OpenAI / Azure AI Foundry endpoints.
 * Untouched runtime/llm.js posts standard OpenAI chat-completions requests with
 * `Authorization: Bearer <key>`; this adapter translates them in-memory into
 * Azure `api-key` auth and deployment query URLs without storing or logging keys.
 */

const ALLOWED_AZURE_HOST = /^[a-z0-9-]+\.(?:openai\.azure\.com|services\.ai\.azure\.com)$/i;
const SAFE_SEGMENT = /^[a-zA-Z0-9._-]{1,80}$/;

function corsHeaders(extra = {}) {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Cache-Control": "no-store",
    ...extra,
  };
}

/**
 * Parse `/api/llm-relay/azure/<resourceHost>/<deployment>/<apiVersion>/chat/completions`.
 *
 * :param pathname: Request URL pathname.
 * :return: Parsed Azure target tuple or null if invalid.
 */
export function parseAzureRelayPath(pathname) {
  const match = String(pathname || "").match(
    /^\/api\/llm-relay\/azure\/([^/]+)\/([^/]+)\/([^/]+)\/chat\/completions$/
  );
  if (!match) return null;
  const resourceHost = decodeURIComponent(match[1]);
  const deployment = decodeURIComponent(match[2]);
  const apiVersion = decodeURIComponent(match[3]);
  if (!ALLOWED_AZURE_HOST.test(resourceHost)) return null;
  if (!SAFE_SEGMENT.test(deployment) || !SAFE_SEGMENT.test(apiVersion)) return null;
  return { resourceHost, deployment, apiVersion };
}

/**
 * Forward an OpenAI-compatible browser runtime call to Azure OpenAI.
 *
 * :param request: Standard Fetch API Request.
 * :param fetchImpl: Optional fetch override for unit testing.
 * :return: Fetch API Response preserving SSE streaming when requested.
 */
export async function handleLlmRelayRequest(request, fetchImpl = fetch) {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  const url = new URL(request.url);

  // Optional CORS helper for listing OpenAI models directly from browser key vault.
  if (url.pathname === "/api/llm-relay/openai/models") {
    if (request.method !== "GET") {
      return new Response(JSON.stringify({ error: "Method not allowed" }), {
        status: 405,
        headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" }),
      });
    }
    const auth = request.headers.get("Authorization") || "";
    const apiKey = auth.replace(/^Bearer\s+/i, "").trim();
    if (!apiKey) {
      return new Response(JSON.stringify({ error: "Missing Authorization Bearer API key." }), {
        status: 401,
        headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" }),
      });
    }
    const upstreamResp = await fetchImpl("https://api.openai.com/v1/models", {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    const contentType = upstreamResp.headers.get("Content-Type") || "application/json; charset=utf-8";
    return new Response(upstreamResp.body, {
      status: upstreamResp.status,
      headers: corsHeaders({ "Content-Type": contentType }),
    });
  }

  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" }),
    });
  }

  const target = parseAzureRelayPath(url.pathname);
  if (!target) {
    return new Response(
      JSON.stringify({
        error: "Invalid Azure relay path or disallowed host (must be *.openai.azure.com or *.services.ai.azure.com).",
      }),
      { status: 400, headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" }) }
    );
  }

  const auth = request.headers.get("Authorization") || "";
  const apiKey = auth.replace(/^Bearer\s+/i, "").trim();
  if (!apiKey) {
    return new Response(JSON.stringify({ error: "Missing Authorization Bearer API key." }), {
      status: 401,
      headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" }),
    });
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: "Malformed JSON request body." }), {
      status: 400,
      headers: corsHeaders({ "Content-Type": "application/json; charset=utf-8" }),
    });
  }

  // Azure deployments identify the model in the URL path; forward only standard OpenAI fields.
  const upstreamBody = {
    messages: payload.messages || [],
    stream: Boolean(payload.stream),
  };
  if (Array.isArray(payload.tools) && payload.tools.length) {
    upstreamBody.tools = payload.tools;
    upstreamBody.tool_choice = payload.tool_choice || "auto";
  }
  if (typeof payload.temperature === "number") upstreamBody.temperature = payload.temperature;
  if (typeof payload.max_tokens === "number") upstreamBody.max_tokens = payload.max_tokens;
  if (typeof payload.max_completion_tokens === "number") {
    upstreamBody.max_completion_tokens = payload.max_completion_tokens;
  }

  const upstreamUrl =
    `https://${target.resourceHost}/openai/deployments/${encodeURIComponent(target.deployment)}` +
    `/chat/completions?api-version=${encodeURIComponent(target.apiVersion)}`;

  const upstreamResp = await fetchImpl(upstreamUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify(upstreamBody),
  });

  const contentType = upstreamResp.headers.get("Content-Type") || "application/json; charset=utf-8";
  return new Response(upstreamResp.body, {
    status: upstreamResp.status,
    headers: corsHeaders({ "Content-Type": contentType }),
  });
}

export async function onRequest(context) {
  return handleLlmRelayRequest(context.request);
}
