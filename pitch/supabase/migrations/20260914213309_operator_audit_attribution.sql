-- Preserve staff-attributed audit helpers used by the protected operator RPCs.
-- The following migration appends user-visible audit events and exposes them in the operator list response.

create index if not exists audit_events_booking_created_idx
  on reservation_demo.audit_events(booking_id, created_at desc)
  where booking_id is not null;

create or replace function reservation_demo.operator_actor_detail(payload jsonb, detail jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor jsonb := case when jsonb_typeof(payload->'actor') = 'object' then payload->'actor' else '{}'::jsonb end;
  v_staff_id text := left(regexp_replace(coalesce(nullif(btrim(v_actor->>'id'), ''), 'operator-demo'), '[^A-Za-z0-9_-]', '', 'g'), 48);
  v_staff_name text := left(coalesce(nullif(btrim(v_actor->>'name'), ''), 'Operator demo'), 80);
  v_staff_role text := left(coalesce(nullif(btrim(v_actor->>'role'), ''), 'Operator'), 80);
  v_staff_initials text := upper(left(regexp_replace(coalesce(nullif(btrim(v_actor->>'initials'), ''), 'OP'), '[^A-Za-z0-9]', '', 'g'), 4));
  v_manager_approved_by text := left(coalesce(nullif(btrim(v_actor->>'managerApprovedBy'), ''), nullif(btrim(v_actor->>'managerApproverName'), '')), 80);
  v_staff_can_approve boolean := lower(coalesce(v_actor->>'canApprove', 'false')) in ('true','1','yes','y');
begin
  if v_staff_id = '' then
    v_staff_id := 'operator-demo';
  end if;
  if v_staff_initials = '' then
    v_staff_initials := 'OP';
  end if;

  return coalesce(detail, '{}'::jsonb) || jsonb_strip_nulls(jsonb_build_object(
    'staffId', v_staff_id,
    'staffName', v_staff_name,
    'staffRole', v_staff_role,
    'staffInitials', v_staff_initials,
    'staffCanApprove', v_staff_can_approve,
    'managerApprovedBy', v_manager_approved_by
  ));
end;
$$;

create or replace function reservation_demo.audit_event_payload(p_event_id uuid)
returns jsonb
language sql
stable
set search_path = reservation_demo, pg_temp
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', ae.id,
    'actor', ae.actor,
    'action', ae.action,
    'createdAt', ae.created_at,
    'staffId', coalesce(ae.detail->>'staffId', ae.detail->>'actorId'),
    'staffName', coalesce(ae.detail->>'staffName', ae.detail->>'actorName'),
    'staffRole', coalesce(ae.detail->>'staffRole', ae.detail->>'actorRole'),
    'staffInitials', ae.detail->>'staffInitials',
    'managerApprovedBy', coalesce(ae.detail->>'managerApprovedBy', ae.detail->>'managerApproverName'),
    'status', ae.detail->>'status',
    'tableCode', ae.detail->>'tableCode',
    'serviceStage', ae.detail->>'serviceStage',
    'partySize', ae.detail->>'partySize',
    'section', ae.detail->>'section',
    'startsAt', ae.detail->>'startsAt',
    'detail', ae.detail
  ))
  from reservation_demo.audit_events ae
  where ae.id = p_event_id;
$$;

revoke all on function reservation_demo.operator_actor_detail(jsonb, jsonb) from public, anon, authenticated;
revoke all on function reservation_demo.audit_event_payload(uuid) from public, anon, authenticated;

comment on function reservation_demo.operator_actor_detail(jsonb, jsonb) is 'Sanitizes protected operator staff attribution and merges it into audit detail for the synthetic reservation demo.';
comment on function reservation_demo.audit_event_payload(uuid) is 'Private helper that formats a synthetic reservation demo audit event for the protected operator list RPC.';
