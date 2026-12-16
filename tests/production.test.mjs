import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
const env = { NODE_ENV: "production" };
test("production refuses to start without settings", () => {
  const result = spawnSync(process.execPath, ["backend/src/server.mjs"], {
    env,
    timeout: 3000,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr.toString(), /Invalid production configuration/);
});
test("production login boundary, private DB settings and offline readiness", async (t) => {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const PORT = String(socket.address().port);
  socket.close();
  await once(socket, "close");
  const child = spawn(process.execPath, ["backend/src/server.mjs"], {
    env: {
      ...env,
      PORT,
      APP_ORIGIN: "https://test.invalid",
      SUPABASE_URL: "https://test.supabase.co",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      SUPABASE_DB_URL: "postgres://127.0.0.1:1/test",
    },
  });
  t.after(() => child.kill());
  const url = `http://127.0.0.1:${PORT}`;
  let page;
  for (let i = 0; i < 50; i++) {
    try {
      page = await fetch(url);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 60));
    }
  }
  assert.match(await page.text(), /data-live="true"/);
  assert.equal((await fetch(url + "/ready")).status, 503);
  assert.equal((await fetch(url + "/health")).status, 200);
  assert.equal(
    (
      await fetch(url + "/v1/costs", {
        headers: { origin: "https://wrong.invalid" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(url + "/v1/costs", {
        method: "POST",
        body: "a".repeat(66000),
      })
    ).status,
    413,
  );
  assert.deepEqual(
    Object.keys(await (await fetch(url + "/auth-config")).json()).sort(),
    ["key", "url"],
  );
});
