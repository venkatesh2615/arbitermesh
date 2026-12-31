/**
 * Dual-origin local development server with full WWAW CORS headers and
 * live Streamable HTTP /mcp routing on Origin 2 (http://127.0.0.1:8081/mcp).
 */

import {DatabaseSync} from 'node:sqlite';
import {schema, onRequest as api} from '../apps/skillforge-academy/functions/exchange.js';
import http from "node:http";
import path from "node:path";
import { readFile, realpath, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { handleMcpRequest } from "../apps/skillforge-academy/functions/mcp.js";
import { handleLlmRelayRequest } from "../apps/arbitermesh-desk/functions/api/llm-relay/[[path]].js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const WORKER_CSP = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";

function isPublicCorsPath(relPath) {
  return (
    relPath === "agent-manifest.json" ||
    relPath === "links.json" ||
    relPath === "agent-mcp.json" ||
    relPath.endsWith(".network.json") ||
    relPath.startsWith(".well-known/") ||
    relPath.startsWith("bridge/") ||
    relPath.startsWith("vendor/arbiter-kit/")
  );
}

async function createStaticServer({ folder, host, port, mcpEnabled = false, llmRelayEnabled = false }) {
  const db = mcpEnabled ? new DatabaseSync(':memory:') : null;
  db?.exec(schema);
  const realRoot = await realpath(folder);
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "/", `http://${host}:${port}`);
    if (llmRelayEnabled && reqUrl.pathname.startsWith("/api/llm-relay/")) {
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const bodyText = Buffer.concat(chunks).toString("utf8");
        const webReq = new Request(reqUrl.href, {
          method: req.method,
          headers: req.headers,
          body: req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" ? undefined : bodyText,
        });
        const webRes = await handleLlmRelayRequest(webReq);
        const headers = Object.fromEntries(webRes.headers.entries());
        res.writeHead(webRes.status, headers);
        if (webRes.body) {
          const reader = webRes.body.getReader();
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
        }
        res.end();
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }
    if (mcpEnabled && reqUrl.pathname === "/exchange") {
      const data=[];
      for await(const chunk of req) data.push(chunk);
      const request=new Request(reqUrl.href,{headers:req.headers,method:req.method,body:req.method==="POST"?Buffer.concat(data):undefined});
      const response=await api({request,env:{PROVIDER:port===8082?"orbit":"skillforge",DB:{
        prepare(sql){const st=db.prepare(sql);return {bind:(...args)=>({first:()=>st.get(...args),run:()=>st.run(...args)})}}
      }}});
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(await response.text());return;
    }
    if (mcpEnabled && port!==8082 && reqUrl.pathname === "/mcp") {
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const bodyText = Buffer.concat(chunks).toString("utf8");
        const webReq = new Request(reqUrl.href, {
          method: req.method,
          headers: req.headers,
          body: req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" ? undefined : bodyText,
        });
        const webRes = await handleMcpRequest(webReq);
        const headers = Object.fromEntries(webRes.headers.entries());
        res.writeHead(webRes.status, headers);
        if (webRes.body) {
          const reader = webRes.body.getReader();
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            res.write(Buffer.from(value));
          }
        }
        res.end();
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    let rel = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, "");
    if (!rel || rel.endsWith("/")) rel += "index.html";
    const candidate = path.resolve(realRoot, rel);
    if (!candidate.startsWith(realRoot)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    try {
      const info = await stat(candidate);
      const finalPath = info.isDirectory() ? path.join(candidate, "index.html") : candidate;
      const body = await readFile(finalPath);
      const ext = path.extname(finalPath).toLowerCase();
      const headers = {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
        "Cache-Control": "no-store",
      };
      if (isPublicCorsPath(rel)) {
        headers["Access-Control-Allow-Origin"] = "*";
        headers["Access-Control-Allow-Methods"] = "GET, OPTIONS";
        headers["Access-Control-Allow-Headers"] = "Content-Type";
      }
      if (rel === "runtime/sandbox-worker.js") {
        headers["Content-Security-Policy"] = WORKER_CSP;
      }
      if (req.method === "OPTIONS") {
        res.writeHead(204, headers);
        res.end();
        return;
      }
      res.writeHead(200, headers);
      res.end(body);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  return server;
}

await createStaticServer({
  folder: path.join(root, "apps", "arbitermesh-desk"),
  host: "127.0.0.1",
  port: 8080,
  mcpEnabled: false,
  llmRelayEnabled: true,
});

await createStaticServer({
  folder: path.join(root, "apps", "skillforge-academy"),
  host: "127.0.0.1",
  port: 8081,
  mcpEnabled: true,
});

console.log("Origin 1 (ArbiterMesh Desk):   http://127.0.0.1:8080/");
console.log("Origin 2 (SkillForge Academy): http://127.0.0.1:8081/  (+ /mcp)");

await createStaticServer({folder:path.join(root,"apps","orbit-labs"),host:"127.0.0.1",port:8082,mcpEnabled:true});
console.log("Orbit Labs: http://127.0.0.1:8082/");
