-- Comptage des visiteurs uniques par jour, mois et année.
-- Chaque visiteur est identifié par un UUID anonyme stocké en localStorage.

create table if not exists public.site_visits (
  visit_date date not null default current_date,
  visitor_id text not null,
  created_at timestamptz not null default now(),
  primary key (visit_date, visitor_id)
);

alter table public.site_visits enable row level security;

-- Enregistre une visite pour la journée en cours (idempotent).
create or replace function public.record_site_visit(p_visitor_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_visitor_id is null or length(trim(p_visitor_id)) = 0 then
    return;
  end if;

  insert into public.site_visits (visit_date, visitor_id)
  values (current_date, left(trim(p_visitor_id), 64))
  on conflict (visit_date, visitor_id) do nothing;
end;
$$;

-- Retourne le nombre de visiteurs uniques sur le jour, le mois et l'année en cours.
create or replace function public.get_site_visit_stats()
returns jsonb
language sql
security definer
stable
set search_path = public
as $$
  select jsonb_build_object(
    'day', (
      select count(distinct visitor_id)
      from public.site_visits
      where visit_date = current_date
    ),
    'month', (
      select count(distinct visitor_id)
      from public.site_visits
      where visit_date >= date_trunc('month', current_date)::date
    ),
    'year', (
      select count(distinct visitor_id)
      from public.site_visits
      where visit_date >= date_trunc('year', current_date)::date
    )
  );
$$;

grant execute on function public.record_site_visit(text) to anon, authenticated;
grant execute on function public.get_site_visit_stats() to anon, authenticated;
