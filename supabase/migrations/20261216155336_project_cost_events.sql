create table public.project_cost_events(
 organization_id uuid not null, project_id uuid not null,
 seq integer not null check(seq>0), document text not null check(btrim(document)<>''),
 actor uuid not null references public.user_profiles, recorded_at timestamptz not null default now(),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 primary key(project_id,seq), unique(project_id,document),
 foreign key(project_id,organization_id) references public.projects(id,organization_id));
alter table public.project_cost_events enable row level security;
revoke all on public.project_cost_events from anon,authenticated;
create function public.reject_cost_edit() returns trigger language plpgsql set search_path='' as $$ begin raise exception 'append only'; end $$;
create trigger cost_history before update or delete on public.project_cost_events for each row execute function public.reject_cost_edit();
