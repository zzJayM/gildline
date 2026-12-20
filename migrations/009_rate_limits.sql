create table if not exists auth_rate_events (
  id text primary key,
  kind text not null,
  rate_key text not null,
  created_at timestamptz not null
);

create index if not exists auth_rate_events_lookup
  on auth_rate_events (kind, rate_key, created_at);
