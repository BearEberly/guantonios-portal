-- Add durable staff provenance for operator visit-note edits.
-- This migration patches the protected edit RPC after the atomic staff audit migration.

do $$
declare
  v_sql text;
begin
  select pg_get_functiondef('public.reservation_demo_operator_edit(jsonb,text)'::regprocedure)
  into v_sql;

  if position('v_note_changed boolean' in v_sql) = 0 then
    v_sql := replace(
      v_sql,
      E'  v_note text;\n  v_start timestamptz;',
      E'  v_note text;\n  v_note_changed boolean;\n  v_start timestamptz;'
    );
  end if;

  if position('v_note_changed := ' in v_sql) = 0 then
    v_sql := replace(
      v_sql,
      E'  if v_party < 1 or v_party > 12 or v_section not in (''indoor'',''outdoor'') then',
      E'  v_note_changed := v_note is distinct from coalesce(v_booking.operator_note, '''');\n\n  if v_party < 1 or v_party > 12 or v_section not in (''indoor'',''outdoor'') then'
    );
  end if;

  if position('operatorNoteChanged' in v_sql) = 0 then
    v_sql := replace(
      v_sql,
$old$v_audit_detail := reservation_demo.operator_actor_detail(payload, jsonb_build_object(
        'tableCode', v_candidate.code,
        'partySize', v_party,
        'section', v_candidate.section,
        'startsAt', v_start
      ));$old$,
$new$v_audit_detail := reservation_demo.operator_actor_detail(payload, jsonb_build_object(
        'tableCode', v_candidate.code,
        'partySize', v_party,
        'section', v_candidate.section,
        'startsAt', v_start,
        'operatorNoteChanged', v_note_changed
      ));$new$
    );
  end if;

  if position('operatorNoteChanged' in v_sql) = 0 then
    v_sql := replace(
      v_sql,
$old$values (reservation_demo.operator_actor_label(payload), 'operator_reservation_edit', v_booking.id, jsonb_build_object(
        'tableCode', v_candidate.code,
        'partySize', v_party,
        'section', v_candidate.section,
        'startsAt', v_start
      ));$old$,
$new$values (reservation_demo.operator_actor_label(payload), 'operator_reservation_edit', v_booking.id, reservation_demo.operator_actor_detail(payload, jsonb_build_object(
        'tableCode', v_candidate.code,
        'partySize', v_party,
        'section', v_candidate.section,
        'startsAt', v_start,
        'operatorNoteChanged', v_note_changed
      )));$new$
    );
  end if;

  if position('v_note_changed boolean' in v_sql) = 0
    or position('v_note_changed := ' in v_sql) = 0
    or position('operatorNoteChanged' in v_sql) = 0
    or position('reservation_demo.operator_actor_detail(payload' in v_sql) = 0 then
    raise exception 'reservation_demo_operator_edit note audit provenance patch did not match current function definition';
  end if;

  execute v_sql;
end;
$$;
