alter table billing_state add column if not exists paypal_subscription_id text;
alter table billing_state add column if not exists paypal_plan_key text;
alter table billing_state add column if not exists paypal_status text;
alter table billing_state add column if not exists paypal_checked_at timestamptz;

create table if not exists paypal_catalog (
  plan_key text primary key,
  paypal_plan_id text not null,
  updated_at timestamptz not null
);
