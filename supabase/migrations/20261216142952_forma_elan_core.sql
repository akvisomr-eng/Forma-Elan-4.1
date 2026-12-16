create table public.user_profiles(id uuid primary key default gen_random_uuid(),auth_provider text not null,auth_subject text unique not null,full_name text,email text,is_active boolean not null default true,updated_at timestamptz default now());
create table public.organizations(id uuid primary key default gen_random_uuid(),name text not null,email text);
create table public.organization_memberships(organization_id uuid references public.organizations,user_id uuid references public.user_profiles,role text not null,status text not null,primary key(organization_id,user_id));
create table public.projects(id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations,code text not null,name text not null,service_type text,site_address text,project_manager_id uuid references public.user_profiles,status text not null,created_at timestamptz default now(),unique(organization_id,code),unique(id,organization_id));
alter table public.projects enable row level security;
alter table public.user_profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
