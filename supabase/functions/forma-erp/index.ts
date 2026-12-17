import postgres from "npm:postgres@3.4.7";
import { costs } from "../../../backend/src/cost-api.mjs";
const origin = "https://akvisomr-eng.github.io";
const headers = {
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization,apikey,content-type",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Cache-Control": "no-store",
};
const json = (body: unknown, status = 200) =>
  Response.json(body, { headers, status });
const db = postgres(Deno.env.get("SUPABASE_DB_URL")!, {
  prepare: false,
  max: 1,
  idle_timeout: 10,
  connect_timeout: 8,
});
Deno.serve(async (req) => {
  if (req.headers.get("origin") !== origin)
    return json({ error: "Origin ditolak" }, 403);
  if (req.method === "OPTIONS")
    return new Response(null, { headers, status: 204 });
  if (!["GET", "POST"].includes(req.method))
    return json({ error: "Metode ditolak" }, 405);
  try {
    const authorization = req.headers.get("authorization") || "";
    if (!/^Bearer \S+$/.test(authorization))
      return json({ error: "Silakan masuk" }, 401);
    const auth = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", {
      headers: { authorization, apikey: Deno.env.get("SUPABASE_ANON_KEY")! },
      redirect: "error",
    });
    if (!auth.ok) return json({ error: "Sesi berakhir" }, 401);
    const u = await auth.json();
    if (
      !u.id ||
      !u.email_confirmed_at ||
      u.is_anonymous ||
      u.role !== "authenticated"
    )
      return json({ error: "Verifikasi email diperlukan" }, 403);
    const url = new URL(req.url);
    if (url.searchParams.get("view") === "projects") {
      return await db.begin(async (tx) => {
        if (req.method === "POST") {
          const data = await req.json();
          const valid = (s: unknown) =>
            typeof s === "string" && s.trim().length > 0 && s.length <= 120;
          if (!valid(data.company) || !valid(data.name))
            return json({ error: "Lengkapi nama perusahaan dan proyek" }, 400);
          await tx`select pg_advisory_xact_lock(hashtextextended(${u.id},0))`;
          const [profile] =
            await tx`insert into public.user_profiles(auth_provider,auth_subject,email) values('supabase',${u.id},${u.email}) on conflict(auth_subject) do update set email=excluded.email where user_profiles.auth_provider='supabase' and user_profiles.is_active returning id`;
          if (!profile) return json({ error: "Profil tidak aktif" }, 403);
          if (
            (
              await tx`select 1 from public.organization_memberships where user_id=${profile.id}`
            ).length
          )
            return json({ error: "Akun sudah memiliki organisasi" }, 409);
          const [org] =
            await tx`insert into public.organizations(name) values(${data.company.trim()}) returning id`;
          await tx`insert into public.organization_memberships values(${org.id},${profile.id},'owner','active')`;
          await tx`insert into public.projects(organization_id,code,name,status,project_manager_id) values(${org.id},'FE-001',${data.name.trim()},'planning',${profile.id})`;
        }
        const projects =
          await tx`select p.id,p.code,p.name,o.name company from public.projects p join public.organizations o on o.id=p.organization_id join public.organization_memberships m on m.organization_id=o.id join public.user_profiles u on u.id=m.user_id where u.auth_provider='supabase' and u.auth_subject=${u.id} and u.is_active and m.status='active' order by o.name,p.name`;
        return json({ projects });
      });
    }
    const [profile] =
      await db`select id from public.user_profiles where auth_subject=${u.id} and auth_provider='supabase' and is_active`;
    if (!profile) return json({ error: "Profil tidak tersedia" }, 403);
    return await costs(db, req, profile.id, json);
  } catch {
    return json({ error: "Permintaan tidak dapat diproses" }, 500);
  }
});
