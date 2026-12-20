alter table repositories add column if not exists source_url text not null default '';

create table if not exists github_imports (
  id text primary key,
  workspace_id text not null,
  repository_id text not null,
  project_id text not null,
  source_url text not null,
  owner_name text not null,
  repo_name text not null,
  issue_count integer not null,
  review_count integer not null,
  created_at timestamptz not null
);

create table if not exists release_checks (
  id text primary key,
  workspace_id text not null,
  deployment_id text not null unique,
  status text not null,
  summary text not null,
  before_error_rate double precision,
  after_error_rate double precision,
  before_latency_ms double precision,
  after_latency_ms double precision,
  before_samples integer not null,
  after_samples integer not null,
  checked_at timestamptz not null
);

create table if not exists status_pages (
  id text primary key,
  workspace_id text not null,
  project_id text not null,
  slug text not null,
  title text not null,
  published boolean not null default false,
  updated_at timestamptz not null,
  unique (workspace_id, slug)
);

create table if not exists status_page_services (
  status_page_id text not null references status_pages(id),
  service_id text not null,
  workspace_id text not null,
  primary key (status_page_id, service_id)
);

create index if not exists github_imports_workspace_idx on github_imports (workspace_id);
create index if not exists release_checks_workspace_idx on release_checks (workspace_id);
create index if not exists status_pages_workspace_idx on status_pages (workspace_id);
