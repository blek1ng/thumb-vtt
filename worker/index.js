// Serve os arquivos do bucket R2 em /thumbs/<request_id>/<arquivo>
// Só aceita GET/HEAD e só o prefixo "thumbs/".

const ALLOWED_PREFIX = "thumbs/";

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": env.ALLOWED_ORIGIN || "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(env);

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