import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { MAX_JSON_BYTES } from "./validation.mjs";
import api, { getSql } from "./index.mjs";

if (
  process.env.SUPABASE_URL &&
  (!process.env.SUPABASE_DB_URL || !process.env.SUPABASE_PUBLISHABLE_KEY)
) {
  throw new Error("Incomplete Supabase configuration");
}
const production = process.env.NODE_ENV === "production";
const { APP_ORIGIN, SUPABASE_URL, SUPABASE_DB_URL, SUPABASE_PUBLISHABLE_KEY } =
  process.env;
if (production) {
  if (
    !APP_ORIGIN?.startsWith("https://") ||
    new URL(APP_ORIGIN).origin !== APP_ORIGIN ||
    !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(SUPABASE_URL) ||
    !SUPABASE_PUBLISHABLE_KEY?.startsWith("sb_publishable_") ||
    !/^postgres(ql)?:\/\//.test(SUPABASE_DB_URL) ||
    new URL(SUPABASE_DB_URL).search
  )
    throw Error("Invalid production configuration");
}
createServer(async (req, res) => {
  try {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    if (production) {
      res.setHeader(
        "Content-Security-Policy",
        `default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ${SUPABASE_URL}; frame-ancestors ${req.url === "/field-survey.html" ? "'self'" : "'none'"}; img-src 'self' blob:; media-src 'self' blob:; base-uri 'none'; form-action 'self'`,
      );
      if (req.headers.origin && req.headers.origin !== APP_ORIGIN)
        return res.writeHead(403).end();
    }
    if (
      req.method === "GET" &&
      ["/field-survey.html", "/src/design.js", "/src/survey.js"].includes(
        req.url,
      )
    ) {
      res.setHeader(
        "Content-Type",
        req.url.endsWith(".js")
          ? "text/javascript"
          : "text/html; charset=utf-8",
      );
      return res.end(
        await readFile(new URL("../../_site" + req.url, import.meta.url)),
      );
    }
    if (req.url === "/ready" && req.method === "GET") {
      try {
        if (!SUPABASE_URL) throw Error();
        const [state] =
          await getSql()`select has_table_privilege(current_user,'public.project_cost_events','INSERT') and has_table_privilege(current_user,'public.project_cost_events','SELECT') and (select relrowsecurity from pg_class where oid='public.project_cost_events'::regclass) as ok`;
        if (!state.ok) throw Error();
        await getSql()`select e.payload from public.project_cost_events e join public.projects p on p.id=e.project_id join public.organization_memberships m on m.organization_id=p.organization_id join public.user_profiles u on u.id=m.user_id limit 0`;
        return res.writeHead(200).end("ready");
      } catch {
        return res.writeHead(503).end("not ready");
      }
    }
    if (
      req.method === "GET" &&
      ["/", "/rab.html", "/src/rab.mjs", "/src/costs.mjs"].includes(req.url)
    ) {
      const js = req.url.endsWith(".mjs");
      res.setHeader(
        "Content-Type",
        js ? "text/javascript" : "text/html; charset=utf-8",
      );
      const source = await readFile(
        new URL("../.." + (js ? req.url : "/rab.html"), import.meta.url),
        "utf8",
      );
      return res.end(
        production && !js
          ? source.replace(
              '<html lang="id"',
              '<html data-live="true" lang="id"',
            )
          : source,
      );
    }
    if (
      req.url === "/auth-config" &&
      process.env.SUPABASE_URL &&
      process.env.SUPABASE_PUBLISHABLE_KEY?.startsWith("sb_publishable_")
    )
      return res.end(
        JSON.stringify({
          url: process.env.SUPABASE_URL,
          key: process.env.SUPABASE_PUBLISHABLE_KEY,
        }),
      );
    let body;
    if (req.method === "POST") {
      const chunks = [];
      let length = 0;
      for await (const chunk of req) {
        length += chunk.length;
        if (length > MAX_JSON_BYTES) return res.writeHead(413).end();
        chunks.push(chunk);
      }
      body = Buffer.concat(chunks);
    }
    const request = new Request(`http://api.internal${req.url}`, {
      method: req.method,
      headers: req.headers,
      body,
      duplex: "half",
    });
    const response = await api.fetch(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(400).end();
  }
}).listen(Number(process.env.PORT || 8080), "0.0.0.0");
