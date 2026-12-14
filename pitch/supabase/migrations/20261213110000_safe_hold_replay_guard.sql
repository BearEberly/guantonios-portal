-- Do not return a released or expired hold from the idempotency envelope.
-- Confirm results remain replayable after commit; hold results must remain live.

create or replace function public.reservation_demo_api_safe(payload jsonb, secret text)
returns jsonb
language plpgsql
security definer
set search_path = reservation_demo, public, extensions, pg_temp
as $$
declare
  v_hash text;
  v_op text := coalesce(payload->>'op', '');
  v_key text := nullif(payload->>'idempotencyKey', '');
  v_request_hash text;
  v_previous reservation_demo.safe_operation_attempts%rowtype;
  v_result jsonb;
begin
  select api_secret_hash into v_hash from reservation_demo.demo_config where id = 1;
  if v_hash is null or reservation_demo.hash_secret(secret) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  if v_op not in ('hold', 'confirm') then
    return public.reservation_demo_api(payload, secret);
  end if;
  if v_key is null or length(v_key) < 12 or length(v_key) > 160 then
    return jsonb_build_object('ok', false, 'error', 'missing_idempotency_key');
  end if;

  v_request_hash := reservation_demo.hash_secret(
    jsonb_strip_nulls(payload - 'holdToken' - 'manageToken')::text
    || '|' || reservation_demo.hash_secret(coalesce(payload->>'holdToken', ''))
  );

  select * into v_previous
  from reservation_demo.safe_operation_attempts
  where idempotency_key = v_key
  for update;
  if found then
    if v_previous.operation <> v_op or v_previous.request_hash <> v_request_hash then
      return jsonb_build_object('ok', false, 'error', 'idempotency_key_reused');
    end if;
    if v_op = 'hold' and not exists (
      select 1
      from reservation_demo.holds h
      where h.id = nullif(v_previous.result->>'holdId', '')::uuid
        and h.status = 'held'
        and h.expires_at > now()
    ) then
      return jsonb_build_object('ok', false, 'error', 'hold_expired_or_released');
    end if;
    return v_previous.result || jsonb_build_object('recovered', true);
  end if;

  v_result := public.reservation_demo_api(payload, secret);
  if v_result->>'ok' = 'true' then
    begin
      insert into reservation_demo.safe_operation_attempts(idempotency_key, operation, request_hash, result)
      values (v_key, v_op, v_request_hash, v_result);
    exception when unique_violation then
      select * into v_previous
      from reservation_demo.safe_operation_attempts
      where idempotency_key = v_key
      for update;
      if v_previous.operation <> v_op or v_previous.request_hash <> v_request_hash then
        return jsonb_build_object('ok', false, 'error', 'idempotency_key_reused');
      end if;
      if v_op = 'hold' and not exists (
        select 1
        from reservation_demo.holds h
        where h.id = nullif(v_previous.result->>'holdId', '')::uuid
          and h.status = 'held'
          and h.expires_at > now()
      ) then
        return jsonb_build_object('ok', false, 'error', 'hold_expired_or_released');
      end if;
      return v_previous.result || jsonb_build_object('recovered', true);
    end;
  end if;
  return v_result;
exception when others then
  return jsonb_build_object('ok', false, 'error', 'booking_operation_failed');
end;
$$;

revoke all on function public.reservation_demo_api_safe(jsonb, text) from public, anon, authenticated;
grant execute on function public.reservation_demo_api_safe(jsonb, text) to anon, authenticated;
