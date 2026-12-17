// Dedicated empty local database only. No production credentials consumed.
import postgres from "postgres";
import { readFile, readdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { costs } from "./src/cost-api.mjs";
const sql = postgres({
  host: "127.0.0.1",
  port: 55439,
  database: "postgres",
  username: "postgres",
  password: "test",
  prepare: false,
});
try {
  await sql
    .begin(async (tx) => {
      await tx`create role anon`;
      await tx`create role authenticated`;
      const dir = new URL("../supabase/migrations/", import.meta.url);
      for (const file of (await readdir(dir)).sort())
        await tx.unsafe(await readFile(new URL(file, dir), "utf8"));
      const [{ id: user }] =
        await tx`insert into user_profiles(auth_provider,auth_subject) values('supabase','test') returning id`;
      const [{ id: org }] =
        await tx`insert into organizations(name) values('test') returning id`;
      const [{ id: project }] =
        await tx`insert into projects(organization_id,code,name,status) values(${org},'TEST','test','planning') returning id`;
      await tx`insert into organization_memberships values(${org},${user},'warehouse','active')`;
      const call = (actor, event, version = 0) =>
        costs(
          { begin: (fn) => fn(tx) },
          new Request(
            `http://test/v1/costs?project=${project}`,
            event
              ? { method: "POST", body: JSON.stringify({ event, version }) }
              : {},
          ),
          actor,
          (data, status = 200) => ({ data, status }),
        );
      const portfolio = () =>
        costs(
          { begin: (fn) => fn(tx) },
          new Request(`http://test/v1/costs?project=${project}&view=portfolio`),
          user,
          (data, status = 200) => ({ data, status }),
        );
      assert.equal((await portfolio()).status, 403);
      await tx`insert into projects(organization_id,code,name,status) values(${org},'OTHER','second','planning')`;
      await tx`with other as (insert into organizations(name) values('private') returning id) insert into projects(organization_id,code,name,status) select id,'PRIVATE','private','planning' from other`;
      const depot = { type: "warehouse", doc: "G2", name: "Site" };
      assert.equal((await call(crypto.randomUUID())).status, 403);
      assert.equal((await call(user, depot)).status, 403);
      await tx`update organization_memberships set role='manager' where user_id=${user}`;
      assert.deepEqual(
        (await portfolio()).data.projects.map((p) => p.code),
        ["OTHER", "TEST"],
      );
      assert.equal((await call(user, depot)).status, 200);
      assert.equal((await call(user, depot)).status, 409);
      assert.equal((await call(user, depot, 1)).status, 400);
      assert.deepEqual((await call(user)).data.rows[0].payload, depot);
      await tx`update organization_memberships set role='owner' where user_id=${user}`;
      const [{ id: reviewer }] =
        await tx`insert into user_profiles(auth_provider,auth_subject) values('supabase','reviewer') returning id`;
      await tx`insert into organization_memberships values(${org},${reviewer},'manager','active')`;
      const plan = {
        type: "plan",
        id: "A",
        doc: "P",
        name: "Bata",
        category: "Material",
        factor: 1,
        volume: 10,
        unit: "buah",
        work: "Dinding",
        workUnit: "m2",
        price: 1000,
      };
      assert.equal((await call(user, plan, 1)).status, 200);
      assert.equal(
        (await call(user, { type: "approve", doc: "OK" }, 2)).status,
        200,
      );
      assert.equal(
        (
          await call(
            user,
            {
              type: "count",
              doc: "O",
              location: "G2",
              id: "A",
              quantity: 2,
              reason: "Fisik",
            },
            3,
          )
        ).status,
        200,
      );
      const review = {
        type: "reconcile",
        count: "O",
        doc: "REV",
        reason: "Sesuai",
        decision: "Setujui",
      };
      assert.equal((await call(user, review, 4)).status, 403);
      assert.equal(
        (await call(reviewer, review, 4)).data.summary.inventory,
        2000,
      );
      await assert.rejects(
        tx.savepoint((t) => t`delete from project_cost_events`),
        /append only/,
      );
      throw Error("rollback-test");
    })
    .catch((e) => {
      if (e.message !== "rollback-test") throw e;
    });
  console.log(
    "PostgreSQL migrations, project access, roles, version, replay and immutability passed",
  );
} finally {
  await sql.end();
}
