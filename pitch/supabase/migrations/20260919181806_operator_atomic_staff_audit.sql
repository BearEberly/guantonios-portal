-- Store protected operator staff attribution in the same transaction as each mutation.

create or replace function reservation_demo.operator_actor_label(payload jsonb)
returns text
language plpgsql
stable
set search_path = reservation_demo, pg_catalog, pg_temp
as $$
declare
  v_detail jsonb := reservation_demo.operator_actor_detail(payload, '{}'::jsonb);
  v_staff_name text := left(coalesce(nullif(btrim(v_detail->>'staffName'), ''), 'Operator demo'), 80);
  v_staff_role text := left(coalesce(nullif(btrim(v_detail->>'staffRole'), ''), 'Operator'), 80);
begin
  return left(v_staff_name || case when v_staff_role <> '' then ' · ' || v_staff_role else '' end, 160);
end;
$$;

revoke all on function reservation_demo.operator_actor_label(jsonb) from public, anon, authenticated;
comment on function reservation_demo.operator_actor_label(jsonb) is 'Formats the protected synthetic operator staff actor label for atomic audit inserts.';

do $$
declare
  v_function_name text;
  v_sql text;
begin
  foreach v_function_name in array array[
    'reservation_demo_operator_status',
    'reservation_demo_operator_service',
    'reservation_demo_operator_edit',
    'reservation_demo_operator_waitlist',
    'reservation_demo_operator_guest',
    'reservation_demo_operator_floor',
    'reservation_demo_operator_pacing',
    'reservation_demo_operator_notify'
  ] loop
    select pg_get_functiondef(('public.' || v_function_name || '(jsonb,text)')::regprocedure)
    into v_sql;

    v_sql := replace(
      v_sql,
      'values (''operator-demo'',',
      'values (reservation_demo.operator_actor_label(payload),'
    );

    v_sql := replace(
      v_sql,
      $old$values (reservation_demo.operator_actor_label(payload), 'table_blocked', jsonb_build_object('tableCode', v_table.code, 'tableBlockId', v_block.id, 'reason', v_reason));$old$,
      $new$values (reservation_demo.operator_actor_label(payload), 'operator_floor', reservation_demo.operator_actor_detail(payload, jsonb_build_object('op', 'block', 'tableCode', v_table.code, 'tableBlockId', v_block.id, 'reason', v_reason)));$new$
    );

    v_sql := replace(
      v_sql,
      $old$values (reservation_demo.operator_actor_label(payload), 'table_block_cleared', jsonb_build_object('tableBlockId', v_block.id));$old$,
      $new$values (reservation_demo.operator_actor_label(payload), 'operator_floor', reservation_demo.operator_actor_detail(payload, jsonb_build_object('op', 'clear', 'tableCode', v_table.code, 'tableBlockId', v_block.id)));$new$
    );

    v_sql := replace(
      v_sql,
      $old$values (reservation_demo.operator_actor_label(payload), 'pacing_rule_set', jsonb_build_object('pacingRuleId', v_rule.id, 'slotTime', to_char(v_rule.slot_time, 'HH24:MI'), 'maxCovers', v_rule.max_covers));$old$,
      $new$values (reservation_demo.operator_actor_label(payload), 'operator_pacing', reservation_demo.operator_actor_detail(payload, jsonb_build_object('op', 'set', 'pacingRuleId', v_rule.id, 'slotTime', to_char(v_rule.slot_time, 'HH24:MI'), 'maxCovers', v_rule.max_covers)));$new$
    );

    v_sql := replace(
      v_sql,
      $old$values (reservation_demo.operator_actor_label(payload), 'pacing_rule_cleared', jsonb_build_object('pacingRuleId', v_rule.id));$old$,
      $new$values (reservation_demo.operator_actor_label(payload), 'operator_pacing', reservation_demo.operator_actor_detail(payload, jsonb_build_object('op', 'clear', 'pacingRuleId', v_rule.id)));$new$
    );

    v_sql := replace(
      v_sql,
      $old$values (reservation_demo.operator_actor_label(payload), 'notify_request_status', jsonb_build_object('notifyRequestId', v_request.id, 'status', v_status));$old$,
      $new$values (reservation_demo.operator_actor_label(payload), 'operator_notify', reservation_demo.operator_actor_detail(payload, jsonb_build_object('op', 'status', 'notifyRequestId', v_request.id, 'status', v_status)));$new$
    );

    execute v_sql;
  end loop;
end;
$$;
