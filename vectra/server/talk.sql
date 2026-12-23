-- The TALK meeting point. It only introduces two phones to each other: it holds each phone's connection
-- notes until the other one collects them, then deletes them. Voices never come through here.
create table if not exists public.talk_rooms (
  room text primary key, a text, b text, a_seen timestamptz, b_seen timestamptz, expires timestamptz not null
);
create table if not exists public.talk_notes (
  id bigint generated always as identity primary key,
  room text not null references public.talk_rooms(room) on delete cascade,
  side char(1) not null, body text not null
);
create index if not exists talk_notes_room on public.talk_notes (room, side, id);
create table if not exists public.talk_tries (who text, at timestamptz, n int not null default 1, primary key (who, at));

-- Only the site's own server may touch any of this
alter table public.talk_rooms enable row level security;
alter table public.talk_notes enable row level security;
alter table public.talk_tries enable row level security;
revoke all on public.talk_rooms, public.talk_notes, public.talk_tries from public, anon, authenticated;
grant all on public.talk_rooms, public.talk_notes, public.talk_tries to service_role;

create or replace function public.talk_link(p_op text, p_room text, p_key text, p_send jsonb, p_after bigint, p_who text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.talk_rooms; me char(1); tries int; code boolean := p_room !~ '^ch-'; t timestamptz := clock_timestamp(); out_notes jsonb; seen timestamptz;
begin
  if p_room !~ '^([A-Z]{3,8}-[0-9]{3}|ch-[0-9a-f]{32})$' or p_key !~ '^[0-9a-f]{32}$' then return '{"err":"bad"}'; end if;

  if p_op in ('open', 'join') then
    -- stops anyone guessing their way through codes
    insert into public.talk_tries as q (who, at) values (p_who, date_trunc('minute', t)) on conflict (who, at) do update set n = q.n + 1 returning n into tries;
    if tries > 20 then return '{"err":"slow"}'; end if;
    delete from public.talk_tries where at < t - interval '10 minutes';
    delete from public.talk_rooms where expires < t;
    if p_op = 'open' or not code then
      insert into public.talk_rooms (room, a, a_seen, expires) values (p_room, p_key, t, t + interval '15 minutes') on conflict (room) do nothing;
      if found then return '{"side":"a"}'; end if;
      if p_op = 'open' then return '{"err":"taken"}'; end if;
    end if;
    select * into r from public.talk_rooms where room = p_room for update;
    if not found then return '{"err":"none"}'; end if;
    if r.a = p_key then me := 'a';
    elsif r.b = p_key or r.b is null then me := 'b';
    elsif not code and r.a_seen < t - interval '20 seconds' then me := 'a';
    elsif not code and r.b_seen < t - interval '20 seconds' then me := 'b';
    else return '{"err":"full"}'; end if;
    delete from public.talk_notes where room = p_room and side = me;
    if me = 'a' then update public.talk_rooms set a = p_key, a_seen = t, expires = greatest(expires, t + interval '15 minutes') where room = p_room;
    else update public.talk_rooms set b = p_key, b_seen = t, expires = t + interval '6 hours' where room = p_room; end if;
    return jsonb_build_object('side', me);
  end if;

  select * into r from public.talk_rooms where room = p_room and expires > t for update;
  if not found then return '{"err":"gone"}'; end if;
  if r.a = p_key then me := 'a'; seen := r.b_seen; elsif r.b = p_key then me := 'b'; seen := r.a_seen; else return '{"err":"gone"}'; end if;
  if p_op = 'leave' then delete from public.talk_rooms where room = p_room; return '{"ok":true}'; end if;
  if p_op <> 'swap' then return '{"err":"bad"}'; end if;

  if me = 'a' then update public.talk_rooms set a_seen = t where room = p_room; else update public.talk_rooms set b_seen = t where room = p_room; end if;
  delete from public.talk_notes where room = p_room and side = me and id <= p_after;
  if jsonb_typeof(p_send) = 'array' and jsonb_array_length(p_send) between 1 and 40 and (select count(*) from public.talk_notes where room = p_room) < 200 then
    insert into public.talk_notes (room, side, body) select p_room, case me when 'a' then 'b' else 'a' end, x from jsonb_array_elements_text(p_send) with ordinality as q(x, i) where length(x) <= 16000 order by i;
  end if;
  select coalesce(jsonb_agg(jsonb_build_array(n.id, n.body) order by n.id), '[]') into out_notes from public.talk_notes n where n.room = p_room and n.side = me;
  return jsonb_build_object('peer', coalesce(seen > t - interval '8 seconds', false), 'notes', out_notes);
end $$;
revoke execute on function public.talk_link(text, text, text, jsonb, bigint, text) from public, anon, authenticated;
grant execute on function public.talk_link(text, text, text, jsonb, bigint, text) to service_role;
