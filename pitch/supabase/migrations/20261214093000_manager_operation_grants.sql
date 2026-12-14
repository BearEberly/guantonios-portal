-- Bind sensitive operator approvals to one exact operation and request.
-- The edge function authenticates the separate manager credential, while this
-- private table makes the short-lived grant single-use across workers.

create table if not exists reservation_demo.manager_approval_grants (
  grant_id uuid primary key,
  grant_hash text not null unique,
  operation text not null check (length(operation) between 1 and 80),
  request_hash text not null check (length(request_hash) between 32 and 128),
  actor_id text not null check (length(actor_id) between 1 and 80),
  approver_id text not null check (length(approver_id) between 1 and 80),
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  check (approver_id <> actor_id)
);

alter table reservation_demo.manager_approval_grants enable row level security;
revoke all on reservation_demo.manager_approval_grants from public, anon, authenticated;

create index if not exists manager_approval_grants_expiry_idx
  on reservation_demo.manager_approval_grants(expires_at, used_at);

create or replace function public.reservation_demo_manager_grant_create(payload jsonb, secret text)
returns jsonb
language plpgsql
security definer
set search_path = reservation_demo, public, extensions, pg_temp
as $$
declare
  v_hash text;
  v_grant_id uuid;
  v_operation text := left(coalesce(nullif(btrim(payload->>'operation'), ''), ''), 80);
  v_request_hash text := nullif(btrim(payload->>'requestHash'), '');
  v_actor_id text := left(coalesce(nullif(btrim(payload->>'actorId'), ''), ''), 80);
  v_approver_id text := left(coalesce(nullif(btrim(payload->>'approverId'), ''), ''), 80);
  v_seconds integer := greatest(30, least(120, coalesce((payload->>'expiresInSeconds')::integer, 60)));
  v_expires_at timestamptz := now() + make_interval(secs => v_seconds);
begin
  select api_secret_hash into v_hash from reservation_demo.demo_config where id = 1;
  if v_hash is null or reservation_demo.hash_secret(secret) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;
  if v_operation = '' or v_request_hash is null or length(v_request_hash) < 32 or v_actor_id = '' or v_approver_id = '' or v_actor_id = v_approver_id then
    return jsonb_build_object('ok', false, 'error', 'invalid_manager_grant');
  end if;

  v_grant_id := (payload->>'grantId')::uuid;
  insert into reservation_demo.manager_approval_grants(grant_id, grant_hash, operation, request_hash, actor_id, approver_id, expires_at)
  values (v_grant_id, reservation_demo.hash_secret(v_grant_id::text), v_operation, v_request_hash, v_actor_id, v_approver_id, v_expires_at);

  return jsonb_build_object(
    'ok', true,
    'grantId', v_grant_id,
    'operation', v_operation,
    'expiresAt', v_expires_at
  );
exception when others then
  return jsonb_build_object('ok', false, 'error', 'manager_grant_create_failed');
end;
$$;

create or replace function public.reservation_demo_manager_grant_consume(payload jsonb, secret text)
returns jsonb
language plpgsql
security definer
set search_path = reservation_demo, public, extensions, pg_temp
as $$
declare
  v_hash text;
  v_grant reservation_demo.manager_approval_grants%rowtype;
  v_grant_id uuid;
  v_operation text := left(coalesce(nullif(btrim(payload->>'operation'), ''), ''), 80);
  v_request_hash text := nullif(btrim(payload->>'requestHash'), '');
  v_actor_id text := left(coalesce(nullif(btrim(payload->>'actorId'), ''), ''), 80);
  v_approver_id text := left(coalesce(nullif(btrim(payload->>'approverId'), ''), ''), 80);
begin
  select api_secret_hash into v_hash from reservation_demo.demo_config where id = 1;
  if v_hash is null or reservation_demo.hash_secret(secret) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;
  begin
    v_grant_id := (payload->>'grantId')::uuid;
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'manager_approval_required');
  end;

  select * into v_grant
  from reservation_demo.manager_approval_grants
  where grant_hash = reservation_demo.hash_secret(v_grant_id::text)
  for update;

  if not found
     or v_grant.used_at is not null
     or v_grant.expires_at <= now()
     or v_grant.operation <> v_operation
     or v_grant.request_hash <> coalesce(v_request_hash, '')
     or v_grant.actor_id <> v_actor_id
     or v_grant.approver_id <> v_approver_id then
    return jsonb_build_object('ok', false, 'error', 'manager_approval_required');
  end if;

  update reservation_demo.manager_approval_grants
  set used_at = now()
  where grant_id = v_grant.grant_id and used_at is null;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'manager_approval_required');
  end if;
  return jsonb_build_object('ok', true, 'grantId', v_grant.grant_id, 'operation', v_grant.operation);
exception when others then
  return jsonb_build_object('ok', false, 'error', 'manager_approval_required');
end;
$$;

revoke all on function public.reservation_demo_manager_grant_create(jsonb, text) from public, anon, authenticated;
revoke all on function public.reservation_demo_manager_grant_consume(jsonb, text) from public, anon, authenticated;
grant execute on function public.reservation_demo_manager_grant_create(jsonb, text) to anon, authenticated;
grant execute on function public.reservation_demo_manager_grant_consume(jsonb, text) to anon, authenticated;
