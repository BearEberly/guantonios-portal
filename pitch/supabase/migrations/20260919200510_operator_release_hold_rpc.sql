create or replace function public.reservation_demo_release_hold(payload jsonb, secret text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_hold uuid;
  v_status text;
  v_actor text := left(coalesce(nullif(btrim(payload->>'actor'), ''), 'operator-demo'), 80);
  v_table_code text;
begin
  select api_secret_hash into v_hash from reservation_demo.demo_config where id = 1;
  if secret is null or v_hash is null or reservation_demo.hash_secret(secret) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;
  if jsonb_typeof(payload) is distinct from 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid_payload');
  end if;

  begin
    v_hold := (payload->>'holdId')::uuid;
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_hold');
  end;

  if coalesce(payload->>'holdToken', '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_hold');
  end if;

  perform reservation_demo.expire_holds();

  select h.status into v_status
  from reservation_demo.holds h
  where h.id = v_hold
    and h.hold_token_hash = reservation_demo.hash_secret(payload->>'holdToken');

  if not found then
    return jsonb_build_object('ok', false, 'error', 'hold_expired_or_unauthorized');
  end if;

  if v_status = 'consumed' then
    return jsonb_build_object('ok', false, 'error', 'hold_already_consumed');
  end if;

  if v_status = 'released' then
    return jsonb_build_object('ok', true, 'holdId', v_hold, 'status', 'released', 'recovered', true);
  end if;

  if v_status <> 'held' then
    return jsonb_build_object('ok', false, 'error', 'hold_expired_or_released');
  end if;

  select t.code into v_table_code
  from reservation_demo.allocations a
  join reservation_demo.demo_tables t on t.id = a.table_id
  where a.hold_id = v_hold
  limit 1;

  update reservation_demo.allocations
    set status = 'released'
    where hold_id = v_hold and status = 'held';

  update reservation_demo.holds
    set status = 'released'
    where id = v_hold and status = 'held';

  insert into reservation_demo.audit_events (actor, action, hold_id, detail)
  values (v_actor, 'hold_released', v_hold, jsonb_build_object('source', coalesce(payload->>'source', 'operator_lock_closed'), 'tableCode', v_table_code));

  return jsonb_build_object('ok', true, 'holdId', v_hold, 'status', 'released', 'tableCode', v_table_code);
end;
$$;

revoke all on function public.reservation_demo_release_hold(jsonb, text) from public;
grant execute on function public.reservation_demo_release_hold(jsonb, text) to anon;
grant execute on function public.reservation_demo_release_hold(jsonb, text) to authenticated;
comment on function public.reservation_demo_release_hold(jsonb, text) is 'Releases a synthetic reservation hold when an operator closes a visible iPad reservation lock. Requires the server-held demo secret and the hold token.';
