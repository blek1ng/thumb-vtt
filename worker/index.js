// Serve os arquivos do bucket R2 em /thumbs/<request_id>/<arquivo>
// Só aceita GET/HEAD e só o prefixo "thumbs/".

const ALLOWED_PREFIX = "thumbs/";
const LOCALHOST_REGEX = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGIN || "*")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""));
  const isLocal = env.ALLOW_LOCALHOST === "true" && LOCALHOST_REGEX.test(origin);

  const headers = {
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };

  if (allowed.includes("*")) {
    headers["Access-Control-Allow-Origin"] = "*";
  } else if (allowed.includes(origin) || isLocal) {
    headers["Access-Control-Allow-Origin"] = origin;
  }

  return headers;
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: cors });
    }

    let key;
    try {
      key = decodeURIComponent(new URL(request.url).pathname.slice(1));
    } catch {
      return new Response("Bad request", { status: 400, headers: cors });
    }

    if (!key.startsWith(ALLOWED_PREFIX) || key.includes("..")) {
      return new Response("Not found", { status: 404, headers: cors });
    }

    // onlyIf: se o navegador mandar If-None-Match, o R2 devolve sem corpo (304)
    const obj = await env.BUCKET.get(key, { onlyIf: request.headers });
    if (!obj) {
      return new Response("Not found", { status: 404, headers: cors });
    }

    const headers = new Headers(cors);
    obj.writeHttpMetadata(headers);
    headers.set("ETag", obj.httpEtag);
    headers.set("Cache-Control", "public, max-age=31536000, immutable");

    // Sem "body" => condição não atendida => 304
    if (!("body" in obj)) {
      return new Response(null, { status: 304, headers });
    }

    return new Response(request.method === "HEAD" ? null : obj.body, { headers });
  },
};