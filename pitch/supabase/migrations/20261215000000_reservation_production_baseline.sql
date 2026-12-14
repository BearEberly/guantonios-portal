-- Guantonio's production reservation foundation.
-- This migration is intentionally configuration-free. It creates no venue,
-- staff, guest, service, or reservation rows. Apply only after the private
-- rulebook and live-schema rehearsal are approved.

create schema if not exists reservation;

revoke all on schema reservation from public;
revoke all on schema reservation from anon;
revoke all on schema reservation from authenticated;
grant usage on schema reservation to postgres;
grant usage on schema reservation to service_role;

create table if not exists reservation.venues (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug = lower(slug) and length(slug) between 2 and 80),
  name text not null check (length(btrim(name)) between 2 and 160),
  timezone text not null default 'America/Los_Angeles',
  website_host text not null check (length(btrim(website_host)) between 3 and 255),
  address text,
  phone text,
  default_dining_minutes integer not null default 90 check (default_dining_minutes between 15 and 360),
  hold_minutes integer not null default 10 check (hold_minutes between 2 and 30),
  min_party_size integer not null default 1 check (min_party_size between 1 and 100),
  max_party_size integer not null default 8 check (max_party_size between min_party_size and 100),
  booking_window_days integer not null default 30 check (booking_window_days between 1 and 365),
  booking_lead_minutes integer not null default 120 check (booking_lead_minutes between 0 and 10080),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists reservation.sections (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  online_enabled boolean not null default false,
  sms_enabled boolean not null default false,
  staff_only boolean not null default false,
  sort_order integer not null default 0,
  active boolean not null default true,
  unique (venue_id, name)
);

create table if not exists reservation.tables (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  section_id uuid not null references reservation.sections(id) on delete restrict,
  code text not null check (length(btrim(code)) between 1 and 40),
  shape text not null default 'rectangle' check (shape in ('circle', 'square', 'rectangle', 'booth', 'bar')),
  min_covers integer not null check (min_covers between 1 and 100),
  max_covers integer not null check (max_covers between min_covers and 100),
  sort_order integer not null default 0,
  active boolean not null default true,
  online_enabled boolean not null default false,
  unique (venue_id, code)
);

create table if not exists reservation.table_combinations (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  section_id uuid not null references reservation.sections(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  min_covers integer not null check (min_covers between 1 and 100),
  max_covers integer not null check (max_covers between min_covers and 100),
  active boolean not null default true,
  unique (venue_id, name)
);

create table if not exists reservation.table_combination_members (
  combination_id uuid not null references reservation.table_combinations(id) on delete cascade,
  table_id uuid not null references reservation.tables(id) on delete restrict,
  primary key (combination_id, table_id)
);

create table if not exists reservation.service_templates (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 80),
  days smallint[] not null check (cardinality(days) > 0),
  start_time time not null,
  end_time time not null check (end_time > start_time),
  party_min integer not null check (party_min between 1 and 100),
  party_max integer not null check (party_max between party_min and 100),
  dining_minutes integer not null check (dining_minutes between 15 and 360),
  cleanup_minutes integer not null default 0 check (cleanup_minutes between 0 and 120),
  booking_window_days integer not null check (booking_window_days between 1 and 365),
  booking_lead_minutes integer not null check (booking_lead_minutes between 0 and 10080),
  active boolean not null default true,
  online_booking_enabled boolean not null default false,
  unique (venue_id, name)
);

create table if not exists reservation.service_instances (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  template_id uuid references reservation.service_templates(id) on delete set null,
  service_date date not null,
  start_at timestamptz not null,
  end_at timestamptz not null,
  booking_open_at timestamptz,
  booking_close_at timestamptz,
  party_min integer not null check (party_min between 1 and 100),
  party_max integer not null check (party_max between party_min and 100),
  dining_minutes integer not null check (dining_minutes between 15 and 360),
  online_booking_enabled boolean not null default false,
  is_closed boolean not null default false,
  closure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, service_date, start_at),
  check (end_at > start_at),
  check (booking_close_at is null or booking_open_at is null or booking_close_at > booking_open_at)
);

create table if not exists reservation.guests (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  first_name text not null check (length(btrim(first_name)) between 1 and 120),
  last_name text,
  email text,
  phone text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists reservation.holds (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  service_instance_id uuid not null references reservation.service_instances(id) on delete cascade,
  hold_token_hash text not null,
  idempotency_key text not null,
  request_hash text not null,
  party_size integer not null check (party_size between 1 and 100),
  section_id uuid references reservation.sections(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'held' check (status in ('held', 'consumed', 'expired', 'released')),
  criteria jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, idempotency_key),
  check (ends_at > starts_at)
);

create table if not exists reservation.reservations (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  service_instance_id uuid not null references reservation.service_instances(id) on delete restrict,
  guest_id uuid not null references reservation.guests(id) on delete restrict,
  hold_id uuid references reservation.holds(id) on delete set null,
  reference text not null unique,
  management_token_hash text not null,
  idempotency_key text,
  party_size integer not null check (party_size between 1 and 100),
  section_id uuid references reservation.sections(id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  source text not null check (source in ('WEBSITE', 'STAFF', 'PHONE', 'WALK_IN', 'WAITLIST', 'SMS', 'IMPORTED')),
  status text not null default 'CONFIRMED' check (status in ('HELD', 'CONFIRMED', 'CHECKED_IN', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW')),
  metadata jsonb not null default '{}'::jsonb,
  sms_consent jsonb not null default '{}'::jsonb,
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  unique (venue_id, idempotency_key)
);

create table if not exists reservation.allocations (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  service_instance_id uuid not null references reservation.service_instances(id) on delete cascade,
  table_id uuid not null references reservation.tables(id) on delete restrict,
  reservation_id uuid references reservation.reservations(id) on delete cascade,
  hold_id uuid references reservation.holds(id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null check (status in ('HELD', 'CONFIRMED', 'CHECKED_IN', 'SEATED', 'COMPLETED', 'RELEASED', 'EXPIRED', 'CANCELLED', 'NO_SHOW')),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (((reservation_id is not null)::integer + (hold_id is not null)::integer) = 1)
);

alter table reservation.allocations drop constraint if exists reservation_allocations_no_active_overlap;
alter table reservation.allocations add constraint reservation_allocations_no_active_overlap
  exclude using gist (
    table_id with =,
    tstzrange(starts_at, ends_at, '[)') with &&
  ) where (status in ('HELD', 'CONFIRMED', 'CHECKED_IN', 'SEATED'));

create table if not exists reservation.idempotency_commands (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  idempotency_key text not null,
  operation text not null,
  request_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  unique (venue_id, idempotency_key)
);

create table if not exists reservation.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  reservation_id uuid references reservation.reservations(id) on delete cascade,
  event_type text not null check (event_type in ('CONFIRMATION', 'REMINDER', 'CANCELLATION', 'WAITLIST_READY', 'SYSTEM')),
  channel text not null check (channel in ('SMS', 'EMAIL')),
  destination_hash text,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'PENDING' check (status in ('PENDING', 'PROCESSING', 'SENT', 'DELIVERED', 'FAILED', 'CANCELLED')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  provider_message_id text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists reservation.audit_events (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references reservation.venues(id) on delete cascade,
  reservation_id uuid references reservation.reservations(id) on delete set null,
  actor_type text not null check (actor_type in ('GUEST', 'STAFF', 'MANAGER', 'SYSTEM', 'PROVIDER')),
  actor_id text,
  action text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table reservation.venues enable row level security;
alter table reservation.sections enable row level security;
alter table reservation.tables enable row level security;
alter table reservation.table_combinations enable row level security;
alter table reservation.table_combination_members enable row level security;
alter table reservation.service_templates enable row level security;
alter table reservation.service_instances enable row level security;
alter table reservation.guests enable row level security;
alter table reservation.holds enable row level security;
alter table reservation.reservations enable row level security;
alter table reservation.allocations enable row level security;
alter table reservation.idempotency_commands enable row level security;
alter table reservation.notification_outbox enable row level security;
alter table reservation.audit_events enable row level security;

revoke all on all tables in schema reservation from public, anon, authenticated;
revoke all on all sequences in schema reservation from public, anon, authenticated;
revoke all on all functions in schema reservation from public, anon, authenticated;
grant select, insert, update, delete on all tables in schema reservation to service_role;
grant usage, select on all sequences in schema reservation to service_role;

comment on schema reservation is 'Private Guantonio production reservation data. No demo seed or public table grants.';
comment on table reservation.allocations is 'Physical table occupancy. The exclusion constraint protects active overlapping assignments.';
comment on table reservation.idempotency_commands is 'Replay-safe command responses keyed by venue and client idempotency key.';
comment on table reservation.notification_outbox is 'Durable notification work. Booking correctness does not depend on provider delivery.';
