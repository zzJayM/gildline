create table if not exists billing_state (
  id text primary key,
  trial_started_at timestamptz not null,
  plan text not null default 'trial',
  updated_at timestamptz not null
);

create table if not exists enterprise_inquiries (
  id text primary key,
  name text not null,
  organization text not null,
  reply_address text not null default '',
  message text not null,
  created_at timestamptz not null
);

create index if not exists enterprise_inquiries_created_idx on enterprise_inquiries (created_at);
