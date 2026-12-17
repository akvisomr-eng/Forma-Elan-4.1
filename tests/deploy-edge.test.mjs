import assert from "node:assert/strict";
import test from "node:test";
import { deploy } from "../scripts/deploy-edge.mjs";
const source = "Deno.serve( /* /auth/v1/user */ )";
test("deploy sends only the bundled entrypoint and metadata", async () => {
  await deploy(source, "test", async (url, opts) => {
    assert.equal(new URL(url).hostname, "api.supabase.com");
    assert.equal(opts.headers.Authorization, "Bearer test");
    assert.equal(opts.redirect, "error");
    const form = await new Request(url, opts).formData();
    assert.equal(
      form.get("file").name,
      JSON.parse(form.get("metadata")).entrypoint_path,
    );
    assert.equal(await form.get("file").text(), source);
    return Response.json(
      { slug: "forma-erp", status: "ACTIVE" },
      { status: 201 },
    );
  });
});
test("deploy rejects missing auth and redacts API responses", async () => {
  await assert.rejects(deploy("", "test"), /Missing/);
  await assert.rejects(
    deploy(
      source,
      "test",
      async () => new Response("private", { status: 403 }),
    ),
    (e) => e.message.includes("403") && !e.message.includes("private"),
  );
});
