import { ledger, indicators } from "../../src/costs.mjs";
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
    if (
      !write &&
      new URL(request.url).searchParams.get("view") === "portfolio"
    ) {
      if (!["owner", "manager", "finance"].includes(m.role))
        return json({ error: "Akses portofolio ditolak" }, 403);
      const projects =
        await tx`select p.code,p.name,coalesce(jsonb_agg(e.payload order by e.seq) filter(where e.seq is not null),'[]'::jsonb) events from projects p left join project_cost_events e on e.project_id=p.id and e.organization_id=p.organization_id where p.organization_id=${m.organization_id} group by p.id order by p.code`;
      return json({
        projects: projects.map(({ code, name, events }) => ({
          code,
          name,
          ...indicators(ledger(events)),
        })),
      });
    }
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
        ["bankLine", "finance"],
        ["bankImport", "finance"],
        ["bankMatch", "finance"],
        ["bankUndo", "manager"],
        ["bankVoid", "manager"],
        ["surveyDesign", "surveyor"],
        ["crew", "hr"],
        ["timesheet", "hr"],
        ["payroll", "finance"],
        ["remit", "finance"],
        ["asset", "finance"],
        ["depreciate", "finance"],
        ["close", "manager"],
        ["plan", "estimator"],
        ["surveyPlan", "estimator"],
        ["surveyFinal", "estimator"],
        ["cancelFinal", "estimator"],
        ["approve", "manager"],
        ["extension", "manager"],
        ["supplier", "procurement"],
        ["materialQuote", "procurement"],
        ["packQuote", "procurement"],
        ["withdrawQuote", "procurement"],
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
        ["workOrder", "manager"],
        ["workStage", "manager"],
        ["quotation", "sales"],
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
      if (
        ["asset", "depreciate", "timesheet"].includes(event.type) &&
        event.period > new Date().toISOString().slice(0, 7)
      )
        return json({ error: "Periode mendatang tidak dapat diposting" }, 400);
      if (
        event.type === "close" &&
        event.period >= new Date().toISOString().slice(0, 7)
      )
        return json({ error: "Tutup bulan yang sudah berakhir saja" }, 400);
      if (
        event.type === "payroll" &&
        rows.some((r) => r.payload.doc === event.reference && r.actor === user)
      )
        return json(
          { error: "Petugas posting dan pembuat rekap harus berbeda" },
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
