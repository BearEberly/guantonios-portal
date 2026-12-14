-- Read-only readiness and availability RPCs.
-- These functions deliberately do not call ensure_seed(), expire_holds(), or any other writer.

create or replace function reservation_demo.read_only_available_options(
  p_date date,
  p_time time,
  p_party integer,
  p_section text default null
)
returns jsonb
language plpgsql
security definer
set search_path = reservation_demo, public, extensions, pg_temp
as $$
declare
  v_venue uuid;
  v_service reservation_demo.service_days%rowtype;
  v_start timestamptz;
  v_end timestamptz;
  v_options jsonb := '[]'::jsonb;
  v_opt record;
begin
  select id into v_venue from reservation_demo.venues where slug = 'guantonios-demo';
  select * into v_service from reservation_demo.service_days where venue_id = v_venue and service_date = p_date;

  if not found or v_service.status <> 'open' then
    return '[]'::jsonb;
  end if;
  if p_party < 1 or p_party > 8 then
    return '[]'::jsonb;
  end if;
  if p_section is not null and p_section not in ('indoor', 'outdoor') then
    return '[]'::jsonb;
  end if;
  if p_time < v_service.booking_start or p_time > v_service.booking_end then
    return '[]'::jsonb;
  end if;
  if not reservation_demo.pacing_allows_booking(v_venue, p_date, p_time, p_party, null, null) then
    return '[]'::jsonb;
  end if;

  v_start := reservation_demo.slot_start_at(p_date, p_time);
  v_end := v_start + ((v_service.turn_minutes::text || ' minutes')::interval);

  for v_opt in
    select t.id, t.code, t.section, t.min_party, t.max_party
    from reservation_demo.demo_tables t
    where t.venue_id = v_venue
      and t.active
      and t.min_party <= p_party
      and t.max_party >= p_party
      and (p_section is null or t.section = p_section)
      and not exists (
        select 1
        from reservation_demo.allocations a
        left join reservation_demo.holds h on h.id = a.hold_id
        where a.table_id = t.id
          and a.status in ('held', 'confirmed', 'checked_in', 'seated')
          and tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(v_start, v_end, '[)')
          and (a.status <> 'held' or (h.status = 'held' and h.expires_at > now()))
      )
      and not exists (
        select 1
        from reservation_demo.table_blocks tb
        where tb.table_id = t.id
          and tb.status = 'active'
          and tstzrange(tb.starts_at, tb.ends_at, '[)') && tstzrange(v_start, v_end, '[)')
      )
    order by t.max_party asc, t.display_order asc
  loop
    v_options := v_options || jsonb_build_array(jsonb_build_object(
      'tableId', v_opt.id,
      'tableCode', v_opt.code,
      'section', v_opt.section,
      'capacity', v_opt.max_party,
      'startsAt', v_start,
      'endsAt', v_end
    ));
  end loop;
  return v_options;
end;
$$;

create or replace function public.reservation_demo_readiness(secret text)
returns jsonb
language plpgsql
security definer
set search_path = reservation_demo, public, extensions, pg_temp
as $$
declare
  v_hash text;
  v_venue reservation_demo.venues%rowtype;
begin
  select api_secret_hash into v_hash from reservation_demo.demo_config where id = 1;
  if v_hash is null or reservation_demo.hash_secret(secret) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  select * into v_venue from reservation_demo.venues where slug = 'guantonios-demo';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'venue_not_configured');
  end if;

  return jsonb_build_object(
    'ok', true,
    'demo', true,
    'venue', jsonb_build_object('name', v_venue.name, 'timezone', v_venue.timezone),
    'schemaVersion', (select schema_version from reservation_demo.demo_config where id = 1),
    'today', reservation_demo.local_now()
  );
end;
$$;

create or replace function public.reservation_demo_search(payload jsonb, secret text)
returns jsonb
language plpgsql
security definer
set search_path = reservation_demo, public, extensions, pg_temp
as $$
declare
  v_hash text;
  v_date date;
  v_time time;
  v_party integer;
  v_section text;
  v_today date := reservation_demo.local_now();
  v_venue uuid;
  v_service reservation_demo.service_days%rowtype;
  v_slots jsonb := '[]'::jsonb;
  v_options jsonb;
  v_offset integer;
  v_candidate time;
  v_offsets integer[] := array[0, -30, 30, -60, 60];
begin
  select api_secret_hash into v_hash from reservation_demo.demo_config where id = 1;
  if v_hash is null or reservation_demo.hash_secret(secret) <> v_hash then
    return jsonb_build_object('ok', false, 'error', 'unauthorized');
  end if;

  begin
    v_date := (payload->>'date')::date;
    v_time := (payload->>'time')::time;
    v_party := (payload->>'partySize')::integer;
    v_section := nullif(payload->>'section', '');
  exception when others then
    return jsonb_build_object('ok', false, 'error', 'invalid_search');
  end;

  if v_date < v_today or v_date > v_today + 30 or v_party < 1 or v_party > 8 then
    return jsonb_build_object('ok', true, 'available', false, 'reason', 'outside_demo_window', 'slots', '[]'::jsonb);
  end if;
  if v_section is not null and v_section not in ('indoor', 'outdoor') then
    return jsonb_build_object('ok', false, 'error', 'invalid_section');
  end if;

  select id into v_venue from reservation_demo.venues where slug = 'guantonios-demo';
  select * into v_service from reservation_demo.service_days where venue_id = v_venue and service_date = v_date;
  if not found or v_service.status <> 'open' then
    return jsonb_build_object('ok', true, 'available', false, 'reason', 'closed', 'slots', '[]'::jsonb);
  end if;

  foreach v_offset in array v_offsets loop
    v_candidate := (v_time + (v_offset::text || ' minutes')::interval)::time;
    if v_candidate >= v_service.booking_start and v_candidate <= v_service.booking_end then
      v_options := reservation_demo.read_only_available_options(v_date, v_candidate, v_party, v_section);
      if jsonb_array_length(v_options) > 0 then
        v_slots := v_slots || jsonb_build_array(jsonb_build_object(
          'slotId', to_char(v_date, 'YYYY-MM-DD') || 'T' || to_char(v_candidate, 'HH24:MI') || ':' || coalesce(v_section, 'any'),
          'date', v_date,
          'time', to_char(v_candidate, 'HH24:MI'),
          'displayTime', to_char(v_candidate, 'FMHH12:MI AM'),
          'partySize', v_party,
          'seating', (select jsonb_agg(distinct jsonb_build_object('section', o->>'section', 'label', initcap(o->>'section'))) from jsonb_array_elements(v_options) o),
          'exact', v_offset = 0,
          'startsAt', (v_options->0)->>'startsAt',
          'endsAt', (v_options->0)->>'endsAt'
        ));
      end if;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'available', jsonb_array_length(v_slots) > 0, 'reason', case when jsonb_array_length(v_slots) > 0 then null else 'sold_out' end, 'slots', v_slots);
end;
$$;

revoke all on function reservation_demo.read_only_available_options(date, time, integer, text) from public, anon, authenticated;
revoke all on function public.reservation_demo_readiness(text) from public, anon, authenticated;
revoke all on function public.reservation_demo_search(jsonb, text) from public, anon, authenticated;
grant execute on function public.reservation_demo_readiness(text) to anon, authenticated;
grant execute on function public.reservation_demo_search(jsonb, text) to anon, authenticated;
