create table if not exists people (
  id text primary key,
  name text not null,
  role text not null
);

create table if not exists projects (
  id text primary key,
  key text not null unique,
  name text not null,
  summary text not null,
  accent text not null,
  created_at timestamptz not null
);

create table if not exists issues (
  id text primary key,
  project_id text not null references projects(id),
  number integer not null,
  title text not null,
  body text not null default '',
  status text not null,
  priority text not null,
  assignee_id text references people(id),
  labels text not null default '',
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (project_id, number)
);

create table if not exists issue_notes (
  id text primary key,
  issue_id text not null references issues(id),
  author_id text references people(id),
  body text not null,
  created_at timestamptz not null
);

create table if not exists reviews (
  id text primary key,
  project_id text not null references projects(id),
  number integer not null,
  title text not null,
  summary text not null default '',
  author_id text references people(id),
  reviewer_id text references people(id),
  source_ref text not null,
  target_ref text not null,
  status text not null,
  issue_id text references issues(id),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (project_id, number)
);

create table if not exists pipeline_runs (
  id text primary key,
  project_id text not null references projects(id),
  name text not null,
  status text not null,
  started_at timestamptz not null,
  duration_ms integer not null,
  ref text not null default '',
  commit_label text not null default '',
  triggered_by text not null default ''
);

create table if not exists deployments (
  id text primary key,
  project_id text not null references projects(id),
  environment text not null,
  status text not null,
  deployed_at timestamptz not null
);

create table if not exists services (
  id text primary key,
  project_id text not null references projects(id),
  name text not null,
  status text not null,
  latency_ms integer not null,
  error_rate double precision not null,
  checked_at timestamptz not null
);

create table if not exists metric_points (
  id text primary key,
  project_id text references projects(id),
  service_id text references services(id),
  name text not null,
  value double precision not null,
  recorded_at timestamptz not null
);

create table if not exists events (
  id text primary key,
  project_id text references projects(id),
  service_id text references services(id),
  level text not null,
  message text not null,
  source text not null default '',
  recorded_at timestamptz not null
);

create table if not exists alert_rules (
  id text primary key,
  name text not null,
  kind text not null,
  project_id text references projects(id),
  threshold double precision not null,
  window_minutes integer not null,
  enabled boolean not null default true,
  created_at timestamptz not null
);

create table if not exists alert_firings (
  id text primary key,
  rule_id text not null references alert_rules(id),
  status text not null,
  message text not null,
  fired_at timestamptz not null,
  resolved_at timestamptz
);

create table if not exists workspace_meta (
  key text primary key,
  value text not null
);

create index if not exists issues_project_status_idx on issues (project_id, status);
create index if not exists reviews_status_idx on reviews (status, updated_at);
create index if not exists pipeline_runs_started_idx on pipeline_runs (started_at);
create index if not exists events_recorded_idx on events (recorded_at);
create index if not exists metric_points_recorded_idx on metric_points (recorded_at);
create index if not exists alert_firings_status_idx on alert_firings (status, fired_at);
