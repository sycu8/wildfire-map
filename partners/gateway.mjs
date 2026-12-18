import { startMeter, measured, record, countItems } from "./usage.mjs";
import { body, CaseError } from "../pipeline/src/incidents/model.ts";
import { json, object } from "./common.mjs";
import { admin, authorize, register, deliver } from "./access.mjs";
import { tools, valid } from "./tools.mjs";
import { sponsorship } from "./sponsorship.mjs";
import { portal } from "./portal.mjs";
const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const resource = "https://chayrung.vn/mcp";
const metadata = "https://chayrung.vn/.well-known/oauth-protected-resource/mcp";
async function handle(req, env, meter) {
  const url = new URL(req.url),
    path = url.pathname,
    origin = req.headers.get("Origin");
  if (origin && origin !== url.origin) return json({ error: "forbidden" }, 403);
  if (path === "/dong-hanh" || path === "/dong-hanh/") {
    if (!["GET","HEAD"].includes(req.method))
      return json({ error: "method" }, 405, { Allow: "GET, HEAD" });
    const page = sponsorship(url.searchParams.get("lang") === "en");
    return req.method === "HEAD" ? new Response(null, { headers: page.headers }) : page;
  }
  if (
    path === "/mcp" &&
    req.method === "GET" &&
    !req.headers.get("Accept")?.includes("text/event-stream")
  )
    return portal(env, url.searchParams.get("lang") === "en", url.searchParams.get("tier"));
  if (
    path === "/.well-known/oauth-protected-resource/mcp" &&
    req.method === "GET" &&
    env.ISSUER &&
    env.JWKS
  )
    return json({
      resource,
      authorization_servers: [env.ISSUER],
      scopes_supported: ["firetrace:read"],
      bearer_methods_supported: ["header"],
    });
  if (path === "/api/ops/partners") return admin(req, env);
  if (!["/mcp", "/mcp/register", "/mcp/v1"].includes(path))
    return json({ error: "not_found" }, 404);
  if (req.method !== "POST")
    return json({ error: "method" }, 405, { Allow: "POST" });
  if (url.search) return json({ error: "invalid_request" }, 400);
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  if (!(await env.LIMIT.limit({ key: path + ":" + ip })).success)
    return json({ error: "rate_limit" }, 429, { "Retry-After": "60" });
  if (path === "/mcp/register") return register(req, env);
  meter.channel = path === "/mcp" ? "MCP" : "API";
  const scope = await authorize(
    req,
    { ...env, AUTH: measured(env.AUTH, meter) },
    meter,
  );
  if (!scope)
    return json({ error: "unauthorized" }, 401, {
      "WWW-Authenticate":
        env.ISSUER && env.JWKS
          ? 'Bearer resource_metadata="' +
            metadata +
            '", scope="firetrace:read"'
          : 'Bearer realm="FireTrace"',
    });
  if (env.ENABLED !== "true") return json({ error: "pilot_closed" }, 503);
  const version = req.headers.get("MCP-Protocol-Version");
  if (version && !versions.includes(version))
    return json({ error: "unsupported_version" }, 400);
  const rpc = path === "/mcp";
  let v;
  try {
    v = await body(req);
  } catch (e) {
    if (rpc && e.code === "invalid_json")
      return json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        },
        400,
      );
    throw e;
  }
  const id =
    typeof v.id === "string" || Number.isSafeInteger(v.id) ? v.id : null;
  const result = (value) => json({ jsonrpc: "2.0", id, result: value });
  const error = (code, message) => {
    meter.failed = true;
    return json(
      { jsonrpc: "2.0", id, error: { code, message } },
      code === -32600 ? 400 : 200,
    );
  };
  if (
    rpc &&
    ["initialize", "ping", "tools/list", "notifications/initialized"].includes(
      v.method,
    )
  )
    meter.tool = v.method;
  if (rpc) {
    if (v.jsonrpc !== "2.0" || typeof v.method !== "string")
      return error(-32600, "Invalid request");
    if (!Object.hasOwn(v, "id") && v.method.startsWith("notifications/"))
      return new Response(null, {
        status: 202,
        headers: { "Cache-Control": "no-store" },
      });
    if (id === null) return error(-32600, "Invalid request");
    if (v.method === "initialize")
      return result({
        protocolVersion: versions.includes(v.params?.protocolVersion)
          ? v.params.protocolVersion
          : versions[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "FireTrace", version: "1.0.0" },
        instructions:
          "Use coverage and timestamps. Missing observations never establish safety. FT-RI-1 is experimental.",
      });
    if (v.method === "ping") return result({});
    if (v.method === "tools/list") return result({ tools });
    if (v.method !== "tools/call") return error(-32601, "Method not found");
  }
  const params = rpc ? v.params : v;
  if (!object(params) || !valid(params.name, params.arguments ?? {}))
    return rpc
      ? error(-32602, "Invalid parameters")
      : json({ error: "invalid_arguments" }, 400);
  // Never forward the request, token, coordinates in URLs, or a caller-supplied scope.
  meter.tool = params.name;
  const upstream = await env.READ.fetch("https://read.internal/", {
    method: "POST",
    body: JSON.stringify({
      name: params.name,
      args: params.arguments ?? {},
      scope,
    }),
  });
  const data = await upstream.json();
  meter.read += Number(upstream.headers.get("X-FT-Rows-Read") ?? 0);
  meter.written += Number(upstream.headers.get("X-FT-Rows-Written") ?? 0);
  meter.records = countItems(data);
  meter.failed = !upstream.ok;
  if (!rpc) return json(data, upstream.status);
  return result({
    isError: !upstream.ok,
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
  });
}
export default {
  async fetch(req, env, ctx) {
    const meter = startMeter();
    let response;
    try {
      response = await handle(req, env, meter);
    } catch (e) {
      response =
        e instanceof CaseError
          ? json(
              { error: e.code },
              e.status,
              e.status === 429 ? { "Retry-After": "60" } : {},
            )
          : json({ error: "unavailable" }, 503);
    }
    if (meter.id) {
      const task = record(env.AUTH, meter, response.clone()).catch(() =>
        console.warn("partner_usage_unavailable"),
      );
      if (ctx) ctx.waitUntil(task);
      else await task;
    }
    return response;
  },
  async scheduled(event, env) {
    await deliver(env);
  },
};
