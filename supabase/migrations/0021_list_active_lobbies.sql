-- RPC publique (security definer) pour lister les parties en attente ou en cours
-- afin que les spectateurs puissent les découvrir malgré la RLS de `games`.

create or replace function public.list_active_lobbies()
returns table (
  id uuid,
  code text,
  status text,
  seat_a uuid,
  seat_b uuid,
  created_at timestamptz
)
language sql
security definer
stable
set search_path = public
as $$
  select g.id, g.code, g.status, g.seat_a, g.seat_b, g.created_at
  from public.games g
  where g.status in ('lobby', 'active', 'started')
    and g.created_at > now() - interval '2 hours'
  order by g.created_at desc
  limit 20;
$$;

grant execute on function public.list_active_lobbies() to anon, authenticated;
