create table if not exists review_comments (
  id text primary key,
  workspace_id text not null,
  review_id text not null references reviews(id),
  author_user_id text not null,
  author_name text not null,
  path text not null,
  line integer not null,
  body text not null,
  created_at timestamptz not null
);

create table if not exists review_approvals (
  review_id text not null references reviews(id),
  user_id text not null,
  user_name text not null,
  workspace_id text not null default '',
  created_at timestamptz not null,
  primary key (review_id, user_id)
);

create table if not exists branch_rules (
  id text primary key,
  workspace_id text not null,
  repository_id text not null references repositories(id),
  branch text not null,
  protect_pushes boolean not null default true,
  required_approvals integer not null default 1,
  unique (repository_id, branch)
);

create table if not exists ssh_keys (
  id text primary key,
  user_id text not null references users(id),
  name text not null,
  public_key text not null,
  fingerprint text not null,
  created_at timestamptz not null
);

alter table deployments add column if not exists run_id text;
alter table deployments add column if not exists repository_id text;
alter table deployments add column if not exists commit_sha text not null default '';
alter table deployments add column if not exists url text not null default '';
alter table deployments add column if not exists triggered_by text not null default '';
alter table deployments add column if not exists log_text text not null default '';

create table if not exists packages (
  id text primary key,
  workspace_id text not null,
  name text not null,
  version text not null,
  kind text not null,
  filename text not null,
  size_bytes integer not null,
  digest text not null,
  created_at timestamptz not null,
  unique (workspace_id, kind, name, version)
);

create table if not exists sites (
  id text primary key,
  workspace_id text not null,
  repository_id text not null references repositories(id),
  name text not null,
  branch text not null,
  folder text not null default '',
  published boolean not null default false,
  updated_at timestamptz not null,
  unique (workspace_id, name)
);

create table if not exists scan_runs (
  id text primary key,
  workspace_id text not null,
  repository_id text not null references repositories(id),
  ref text not null,
  status text not null,
  summary text not null,
  checks text not null,
  started_at timestamptz not null,
  finished_at timestamptz
);

create table if not exists scan_findings (
  id text primary key,
  workspace_id text not null,
  scan_id text not null references scan_runs(id),
  kind text not null,
  severity text not null,
  path text not null,
  line integer,
  message text not null
);

create table if not exists data_sources (
  id text primary key,
  workspace_id text not null,
  name text not null,
  kind text not null,
  endpoint text not null default '',
  secret text not null default '',
  database_name text not null default '',
  username text not null default '',
  created_at timestamptz not null,
  unique (workspace_id, name)
);

create table if not exists alert_channels (
  id text primary key,
  workspace_id text not null,
  kind text not null,
  label text not null,
  destination text not null default '',
  secret text not null default '',
  enabled boolean not null default true,
  created_at timestamptz not null
);

create table if not exists alert_deliveries (
  id text primary key,
  workspace_id text not null,
  firing_id text not null,
  channel_id text,
  kind text not null,
  status text not null,
  detail text not null,
  created_at timestamptz not null
);

create table if not exists traces (
  id text primary key,
  workspace_id text not null,
  trace_id text not null,
  root_name text not null,
  started_at timestamptz not null,
  duration_ms integer not null,
  status text not null,
  unique (workspace_id, trace_id)
);

create table if not exists spans (
  id text primary key,
  workspace_id text not null,
  trace_id text not null,
  span_id text not null,
  parent_span_id text,
  service text not null,
  name text not null,
  started_at timestamptz not null,
  duration_ms integer not null,
  status text not null
);

create table if not exists dashboard_folders (
  id text primary key,
  workspace_id text not null,
  name text not null,
  created_at timestamptz not null
);

create table if not exists dashboards (
  id text primary key,
  workspace_id text not null,
  folder_id text,
  name text not null,
  definition text not null,
  visibility text not null default 'workshop',
  created_by text not null,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table if not exists dashboard_grants (
  dashboard_id text not null references dashboards(id),
  user_id text not null,
  workspace_id text not null default '',
  access text not null,
  primary key (dashboard_id, user_id)
);

create table if not exists installed_plugins (
  id text primary key,
  workspace_id text not null,
  plugin_id text not null,
  name text not null,
  version text not null,
  manifest text not null,
  installed_at timestamptz not null,
  unique (workspace_id, plugin_id)
);

create index if not exists review_comments_review_idx on review_comments (review_id);
create index if not exists spans_trace_idx on spans (workspace_id, trace_id);
create index if not exists scan_findings_scan_idx on scan_findings (scan_id);
