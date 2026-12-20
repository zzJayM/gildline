create table if not exists paypal_webhook_events (
  transmission_id text primary key,
  received_at timestamptz not null
);
