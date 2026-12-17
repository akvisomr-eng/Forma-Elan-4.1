import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const slug = "forma-erp";
const endpoint = `https://api.supabase.com/v1/projects/rmrjeigtempmjrxlimxi/functions/deploy?slug=${slug}`;

export async function deploy(source, token, send = fetch) {
  if (
    !token?.trim() ||
    !source.includes("Deno.serve(") ||
    !source.includes("/auth/v1/user")
  ) {
    throw Error("Missing deployment token or authenticated Edge entrypoint");
  }
  const body = new FormData();
  // Auth is verified by the handler using Supabase Auth before database access.
  body.set(
    "metadata",
    JSON.stringify({
      name: slug,
      entrypoint_path: "index.ts",
      verify_jwt: false,
    }),
  );
  body.set(
    "file",
    new Blob([source], { type: "application/typescript" }),
    "index.ts",
  );
  const response = await send(endpoint, {
    method: "POST",
    body,
    headers: { Authorization: `Bearer ${token.trim()}` },
    redirect: "error",
    signal: AbortSignal.timeout(90000),
  });
  // Never echo response bodies: errors can contain source or credentials.
  if (!response.ok) {
    const reason = {
      400: "Invalid function source or metadata",
      401: "Invalid or expired Supabase access token",
      403: "Token lacks deployment permissions",
      404: "Project or endpoint not found",
      413: "Bundle too large",
      429: "Rate limit exceeded",
    };
    throw Error(
      `Deployment HTTP ${response.status}: ${reason[response.status] ?? "Check Supabase deployment logs"}`,
    );
  }
  const data = await response.json();
  if (data.slug !== slug || data.status !== "ACTIVE")
    throw Error("Function not confirmed active");
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    await deploy(
      await readFile(process.argv[2], "utf8"),
      process.env.SUPABASE_ACCESS_TOKEN,
    );
    console.log("Deployment accepted: forma-erp");
  } catch (err) {
    console.error(
      "::error::" +
        (/^(Deployment HTTP|Missing deployment|Function not confirmed)/.test(
          err.message,
        )
          ? err.message
          : "Deployment transport or response error"),
    );
    process.exitCode = 1;
  }
}
