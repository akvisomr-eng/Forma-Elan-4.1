import { ledger } from "../../src/costs.mjs";
import { parseJsonBody, isUuid } from "./validation.mjs";
export async function costs(sql, request, user, json) {
  const project = new URL(request.url).searchParams.get("project");
  if (!isUuid(project)) return json({ error: "Proyek tidak valid" }, 400);
  const write = request.method === "POST";
  const body = write ? parseJsonBody(await request.text()) : null;
  if (write && !body.ok) return json({ error: body.error }, 400);
  return sql.begin(async (tx) => {
    const [m] =
      await tx`select p.organization_id,m.role from projects p join organization_memberships m using(organization_id)
    where p.id=${project} and m.user_id=${user} and m.status='active' for update of p,m`;
    if (!m) return json({ error: "Akses ditolak" }, 403);
    const rows =
      await tx`select seq,actor,recorded_at,payload from project_cost_events where project_id=${project} order by seq`;
    const events = rows.map((r) => r.payload);
    if (write) {
      const { version, event } = body.value;
      if (version !== rows.length)
        return json({ error: "Muat ulang data proyek" }, 409);
      if (!event || typeof event.type !== "string")
        return json({ error: "Dokumen tidak valid" }, 400);
      const role = new Map([
        ["plan", "estimator"],
        ["approve", "manager"],
        ["extension", "manager"],
        ["supplier", "procurement"],
        ["requisition", "warehouse"],
        ["purchase", "procurement"],
        ["delivery", "warehouse"],
        ["issue", "warehouse"],
        ["warehouse", "manager"],
        ["transfer", "warehouse"],
        ["count", "warehouse"],
        ["return", "warehouse"],
        ["reconcile", "manager"],
        ["service", "finance"],
        ["payment", "finance"],
        ["customer", "sales"],
        ["contract", "manager"],
        ["invoice", "finance"],
        ["advance", "finance"],
        ["receipt", "finance"],
        ["release", "manager"],
        ["cogs", "finance"],
        ["reverseCogs", "manager"],
      ]);
      if (
        !role.has(event.type) ||
        (m.role !== "owner" && role.get(event.type) !== m.role)
      )
        return json({ error: "Peran tidak sesuai" }, 403);
      if (
        event.type === "reconcile" &&
        rows.some((r) => r.payload.doc === event.count && r.actor === user)
      )
        return json(
          { error: "Pemeriksa harus berbeda dari petugas opname" },
          403,
        );
      events.push(event);
      try {
        ledger(events, { validateAppend: true });
      } catch (err) {
        return json({ error: err.message }, 400);
      }
      const [saved] =
        await tx`insert into project_cost_events(organization_id,project_id,seq,document,actor,payload)
     values(${m.organization_id},${project},${version + 1},${event.doc},${user},${tx.json(event)}) returning seq,actor,recorded_at,payload`;
      rows.push(saved);
    }
    return json({ rows, summary: ledger(events) });
  });
}
