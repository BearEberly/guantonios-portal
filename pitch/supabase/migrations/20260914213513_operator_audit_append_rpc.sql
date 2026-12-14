-- Add durable staff attribution to protected operator actions and expose recent audit rows.

create index if not exists audit_events_booking_created_at_idx
  on reservation_demo.audit_events (booking_id, created_at desc)
  where booking_id is not null;

create index if not exists audit_events_created_at_idx
  on reservation_demo.audit_events (created_at desc);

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
    'operator_notify'
  ];
  v_actor jsonb := case when jsonb_typeof(payload->'actor') = 'object' then payload->'actor' else '{}'::jsonb end;
  v_actor_id text := left(regexp_replace(coalesce(nullif(btrim(v_actor->>'id'), ''), 'operator-demo'), '[^A-Za-z0-9_-]', '', 'g'), 48);
  v_actor_name text := left(coalesce(nullif(btrim(v_actor->>'name'), ''), 'Operator'), 80);
  v_actor_role text := left(coalesce(nullif(btrim(v_actor->>'role'), ''), 'Staff'), 80);
  v_manager_approved boolean := lower(coalesce(v_actor->>'managerApproved', 'false')) in ('true', '1', 'yes', 'y');
  v_manager_approver_name text := left(nullif(btrim(v_actor->>'managerApproverName'), ''), 80);
  v_manager_approver_role text := left(nullif(btrim(v_actor->>'managerApproverRole'), ''), 80);
  v_reference text := left(nullif(btrim(payload->>'reference'), ''), 32);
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

create or replace function public.reservation_demo_operator_list(payload jsonb, secret text)
returns jsonb
language plpgsql
security definer
set search_path = reservation_demo, public, extensions, pg_temp
as $$
declare
  v_hash text;
  v_operator boolean := coalesce((payload->>'operator')::boolean, false);
  v_venue uuid;
begin
  select api_secret_hash into v_hash from reservation_demo.demo_config where id = 1;
  if v_hash is null or reservation_demo.hash_secret(secret) <> v_hash or not v_operator then
    return jsonb_build_object('ok', false, 'error', 'operator_unauthorized');
  end if;

  select id into v_venue from reservation_demo.venues where slug = 'guantonios-demo';

  return jsonb_build_object(
    'ok', true,
    'bookings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'reference', b.reference,
        'status', b.status,
        'partySize', b.party_size,
        'section', b.section,
        'startsAt', b.starts_at,
        'endsAt', b.ends_at,
        'tableCode', reservation_demo.booking_table_code(b.id),
        'tableCodes', to_jsonb(reservation_demo.booking_table_codes(b.id)),
        'serviceStage', b.service_stage,
        'serviceStageUpdatedAt', b.service_stage_updated_at,
        'turnRisk', reservation_demo.booking_turn_risk(b.status, b.service_stage, b.ends_at),
        'guestLabel', b.guest_label,
        'contact', b.contact_placeholder,
        'operatorNote', coalesce(b.operator_note, ''),
        'guestProfileId', gp.id,
        'guestTags', coalesce(to_jsonb(gp.tags), '[]'::jsonb),
        'guestPreferences', coalesce(to_jsonb(gp.preferences), '[]'::jsonb),
        'visitCount', coalesce((
          select count(*)::integer
          from reservation_demo.bookings vb
          where vb.guest_profile_id = gp.id and vb.status not in ('cancelled','no_show')
        ), 0),
        'privateNotePreview', case when gp.private_note <> '' then left(gp.private_note, 90) else '' end,
        'createdAt', b.created_at
      ) order by b.starts_at, b.created_at)
      from reservation_demo.bookings b
      left join reservation_demo.guest_profiles gp on gp.id = b.guest_profile_id
    ), '[]'::jsonb),
    'holds', coalesce((
      select jsonb_agg(jsonb_build_object('id', h.id, 'partySize', h.party_size, 'section', h.section, 'startsAt', h.starts_at, 'expiresAt', h.expires_at, 'status', h.status) order by h.created_at desc)
      from reservation_demo.holds h
      where h.created_at > now() - interval '2 hours'
    ), '[]'::jsonb),
    'notifications', coalesce((
      select jsonb_agg(jsonb_build_object('eventType', n.event_type, 'status', n.status, 'adapter', n.adapter, 'preview', n.preview, 'createdAt', n.created_at) order by n.created_at desc)
      from reservation_demo.notification_events n
    ), '[]'::jsonb),
    'auditEvents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', recent.id,
        'actor', recent.actor,
        'action', recent.action,
        'bookingReference', b.reference,
        'detail', recent.detail,
        'createdAt', recent.created_at
      ) order by recent.created_at desc)
      from (
        select ae.*
        from reservation_demo.audit_events ae
        left join reservation_demo.bookings ab on ab.id = ae.booking_id
        where ae.created_at > now() - interval '48 hours'
          and (ae.booking_id is null or ab.venue_id = v_venue)
        order by ae.created_at desc
        limit 80
      ) recent
      left join reservation_demo.bookings b on b.id = recent.booking_id
    ), '[]'::jsonb),
    'demo', true
  );
end;
$$;
