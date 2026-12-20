create table if not exists users (
  id text primary key,
  email text not null unique,
  name text not null,
  password_hash text not null,
  hosted_sub text unique,
  created_at timestamptz not null
);

create table if not exists sessions (
  id text primary key,
  user_id text not null references users(id),
  token_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null
);

create table if not exists workspaces (
  id text primary key,
  slug text not null unique,
  name text not null,
  created_at timestamptz not null
);

create table if not exists workspace_members (
  workspace_id text not null references workspaces(id),
  user_id text not null references users(id),
  role text not null,
  created_at timestamptz not null,
  primary key (workspace_id, user_id)
);

create table if not exists access_tokens (
  id text primary key,
  user_id text not null references users(id),
  name text not null,
  token_hash text not null unique,
  created_at timestamptz not null,
  last_used_at timestamptz
);

alter table people add column if not exists workspace_id text;
alter table projects add column if not exists workspace_id text;
alter table projects add column if not exists repository_id text;
alter table issues add column if not exists workspace_id text;
alter table issue_notes add column if not exists workspace_id text;
alter table reviews add column if not exists workspace_id text;
alter table reviews add column if not exists repository_id text;
alter table pipeline_runs add column if not exists workspace_id text;
alter table pipeline_runs add column if not exists log_text text not null default '';
alter table pipeline_runs add column if not exists repository_id text;
alter table pipeline_runs add column if not exists executed boolean not null default false;
alter table deployments add column if not exists workspace_id text;
alter table services add column if not exists workspace_id text;
alter table services add column if not exists last_source text not null default 'stored';
alter table services add column if not exists stale boolean not null default false;
alter table metric_points add column if not exists workspace_id text;
alter table events add column if not exists workspace_id text;
alter table alert_rules add column if not exists workspace_id text;
alter table alert_firings add column if not exists workspace_id text;
alter table enterprise_inquiries add column if not exists workspace_id text;
alter table billing_state add column if not exists workspace_id text;
alter table workspace_meta add column if not exists workspace_id text;

create table if not exists repositories (
  id text primary key,
  workspace_id text not null references workspaces(id),
  project_id text references projects(id),
  name text not null,
  summary text not null default '',
  default_branch text not null default 'main',
  created_at timestamptz not null,
  unique (workspace_id, name)
);

create table if not exists build_definitions (
  id text primary key,
  workspace_id text not null references workspaces(id),
  repository_id text not null unique references repositories(id),
  steps text not null,
  timeout_seconds integer not null default 60,
  allow_network boolean not null default false,
  updated_at timestamptz not null
);

create table if not exists monitors (
  id text primary key,
  workspace_id text not null references workspaces(id),
  project_id text not null references projects(id),
  service_id text references services(id),
  name text not null,
  kind text not null,
  url text not null default '',
  token_hash text not null default '',
  interval_seconds integer not null default 30,
  last_seen_at timestamptz,
  last_status text not null default 'unknown',
  last_latency_ms integer,
  last_cpu double precision,
  last_memory double precision,
  last_disk double precision,
  created_at timestamptz not null
);

create index if not exists sessions_user_idx on sessions (user_id);
create index if not exists workspace_members_user_idx on workspace_members (user_id);
create index if not exists repositories_workspace_idx on repositories (workspace_id);
create index if not exists monitors_workspace_idx on monitors (workspace_id);

alter table projects drop constraint if exists projects_key_key;
create unique index if not exists projects_workspace_key_uidx on projects (workspace_id, key);

alter table workspace_meta drop constraint if exists workspace_meta_pkey;
create unique index if not exists workspace_meta_workspace_key_uidx on workspace_meta (workspace_id, key);
