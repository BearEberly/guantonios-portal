-- Add persisted preview-only Texts thread activity to the protected operator audit stream.

create or replace function public.reservation_demo_operator_audit(payload jsonb, secret text)
returns jsonb
language plpgsql
security definer
set search_path = reservation_demo, public, extensions, pg_temp
as $$
declare
  v_hash text;
  v_operator boolean := lower(coalesce(payload->>'operator', 'false')) in ('true', '1', 'yes', 'y');
  v_operation text := left(coalesce(nullif(btrim(payload->>'operation'), ''), 'operator_action'), 80);
  v_allowed_operations text[] := array[
    'operator_status',
    'operator_edit',
    'operator_service',
    'operator_floor',
    'operator_pacing',
    'operator_waitlist',
    'operator_guest',
    'operator_notify',
    'operator_shift_note',
    'operator_message_preview',
    'operator_guest_reply_preview',
    'operator_message_read'
  ];
  v_actor jsonb := case when jsonb_typeof(payload->'actor') = 'object' then payload->'actor' else '{}'::jsonb end;
  v_actor_id text := left(regexp_replace(coalesce(nullif(btrim(v_actor->>'id'), ''), 'operator-demo'), '[^A-Za-z0-9_-]', '', 'g'), 48);
  v_actor_name text := left(coalesce(nullif(btrim(v_actor->>'name'), ''), 'Operator'), 80);
  v_actor_role text := left(coalesce(nullif(btrim(v_actor->>'role'), ''), 'Staff'), 80);
  v_manager_approved boolean := lower(coalesce(v_actor->>'managerApproved', 'false')) in ('true', '1', 'yes', 'y');
  v_manager_approver_name text := left(nullif(btrim(v_actor->>'managerApproverName'), ''), 80);
  v_manager_approver_role text := left(nullif(btrim(v_actor->>'managerApproverRole'), ''), 80);
  v_reference text := left(nullif(btrim(payload->>'reference'), ''), 32);
  v_service_date text := nullif(left(btrim(coalesce(payload->>'serviceDate', '')), 10), '');
  v_note text := nullif(left(btrim(coalesce(payload->>'note', '')), 240), '');
  v_target_key text := nullif(left(btrim(coalesce(payload->>'targetKey', '')), 96), '');
  v_label text := nullif(left(btrim(coalesce(payload->>'label', '')), 80), '');
  v_body text := nullif(left(btrim(coalesce(payload->>'body', '')), 500), '');
  v_side text := lower(left(btrim(coalesce(payload->>'side', '')), 20));
  v_triage text := nullif(left(btrim(coalesce(payload->>'triage', '')), 160), '');
  v_booking reservation_demo.bookings%rowtype;
  v_detail jsonb;
  v_event reservation_demo.audit_events%rowtype;
begin
  select api_secret_hash into v_hash from reservation_demo.demo_config where id = 1;
  if v_hash is null or reservation_demo.hash_secret(secret) <> v_hash or not v_operator then
    return jsonb_build_object('ok', false, 'error', 'operator_unauthorized');
  end if;

  if not (v_operation = any(v_allowed_operations)) then
    return jsonb_build_object('ok', false, 'error', 'operator_audit_operation_not_allowed');
  end if;

  if v_operation = 'operator_shift_note' then
    if v_service_date is null or v_service_date !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
      return jsonb_build_object('ok', false, 'error', 'invalid_service_date');
    end if;
    if v_note is null then
      return jsonb_build_object('ok', false, 'error', 'shift_note_required');
    end if;
  end if;

  if v_operation in ('operator_message_preview', 'operator_guest_reply_preview') then
    if v_target_key is null then
      return jsonb_build_object('ok', false, 'error', 'message_target_required');
    end if;
    if v_body is null then
      return jsonb_build_object('ok', false, 'error', 'message_body_required');
    end if;
    if v_operation = 'operator_message_preview' then
      v_side := 'operator';
    elsif v_operation = 'operator_guest_reply_preview' then
      v_side := 'guest';
    end if;
  end if;

  if v_operation = 'operator_message_read' and v_target_key is null then
    return jsonb_build_object('ok', false, 'error', 'message_target_required');
  end if;

  if v_side not in ('operator', 'guest', 'system') then
    v_side := null;
  end if;

  if v_actor_id = '' then
    v_actor_id := 'operator-demo';
  end if;

  if v_reference is not null then
    select * into v_booking
    from reservation_demo.bookings
    where reference = v_reference;
  end if;

  v_detail := jsonb_strip_nulls(jsonb_build_object(
    'operation', v_operation,
    'op', nullif(left(coalesce(payload->>'op', ''), 40), ''),
    'status', nullif(left(coalesce(payload->>'status', ''), 40), ''),
    'tableCode', nullif(left(coalesce(payload->>'tableCode', ''), 40), ''),
    'tableBlockId', nullif(left(coalesce(payload->>'tableBlockId', ''), 64), ''),
    'pacingRuleId', nullif(left(coalesce(payload->>'pacingRuleId', ''), 64), ''),
    'waitlistId', nullif(left(coalesce(payload->>'waitlistId', ''), 64), ''),
    'notifyRequestId', nullif(left(coalesce(payload->>'notifyRequestId', ''), 64), ''),
    'serviceStage', nullif(left(coalesce(payload->>'serviceStage', ''), 40), ''),
    'partySize', case when coalesce(payload->>'partySize', '') ~ '^[0-9]{1,2}$' then (payload->>'partySize')::integer else null end,
    'section', nullif(left(coalesce(payload->>'section', ''), 40), ''),
    'reference', v_reference,
    'serviceDate', v_service_date,
    'note', v_note,
    'targetKey', v_target_key,
    'label', v_label,
    'body', v_body,
    'side', v_side,
    'triage', v_triage,
    'actorId', v_actor_id,
    'actorName', v_actor_name,
    'actorRole', v_actor_role,
    'managerApproved', v_manager_approved,
    'managerApproverName', v_manager_approver_name,
    'managerApproverRole', v_manager_approver_role
  ));

  insert into reservation_demo.audit_events (actor, action, booking_id, detail)
  values (left(v_actor_name || ' · ' || v_actor_role, 160), v_operation, v_booking.id, v_detail)
  returning * into v_event;

  return jsonb_build_object(
    'ok', true,
    'auditEvent', jsonb_build_object(
      'id', v_event.id,
      'actor', v_event.actor,
      'action', v_event.action,
      'bookingReference', v_booking.reference,
      'detail', v_event.detail,
      'createdAt', v_event.created_at
    ),
    'demo', true
  );
exception when others then
  return jsonb_build_object('ok', false, 'error', 'operator_audit_error', 'code', sqlstate);
end;
$$;

revoke all on function public.reservation_demo_operator_audit(jsonb, text) from public;
grant execute on function public.reservation_demo_operator_audit(jsonb, text) to anon, authenticated;

comment on function public.reservation_demo_operator_audit(jsonb,text) is 'Server-secret-gated operator audit append RPC for synthetic iPad actions, including shift notes and preview-only Texts thread activity.';
