import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import api from "./index.mjs";

if (
  process.env.SUPABASE_URL &&
  (!process.env.SUPABASE_DB_URL || !process.env.SUPABASE_PUBLISHABLE_KEY)
) {
  throw new Error("Incomplete Supabase configuration");
}
createServer(async (req, res) => {
  try {
    if (
      req.method === "GET" &&
      ["/", "/rab.html", "/src/rab.mjs", "/src/costs.mjs"].includes(req.url)
    ) {
      const js = req.url.endsWith(".mjs");
      res.setHeader(
        "Content-Type",
        js ? "text/javascript" : "text/html; charset=utf-8",
      );
      return res.end(
        await readFile(
          new URL("../.." + (js ? req.url : "/rab.html"), import.meta.url),
        ),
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
    const request = new Request(`http://api.internal${req.url}`, {
      method: req.method,
      headers: req.headers,
      body: req.method === "POST" ? Readable.toWeb(req) : undefined,
      duplex: "half",
    });
    const response = await api.fetch(request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(400).end();
  }
}).listen(Number(process.env.PORT || 8080), "0.0.0.0");
