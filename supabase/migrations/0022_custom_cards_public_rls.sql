-- Crée la table `public.custom_cards` si elle n'existe pas encore et autorise
-- la lecture des cartes publiques (`is_public = true`) à tous les utilisateurs.

create table if not exists public.custom_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  card_data jsonb not null,
  is_public boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.custom_cards enable row level security;

drop policy if exists "custom_cards_select_public" on public.custom_cards;
create policy "custom_cards_select_public"
  on public.custom_cards
  for select
  to anon, authenticated
  using (is_public = true or auth.uid() = user_id);

drop policy if exists "custom_cards_insert_own" on public.custom_cards;
create policy "custom_cards_insert_own"
  on public.custom_cards
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "custom_cards_update_own" on public.custom_cards;
create policy "custom_cards_update_own"
  on public.custom_cards
  for update
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "custom_cards_delete_own" on public.custom_cards;
create policy "custom_cards_delete_own"
  on public.custom_cards
  for delete
  to authenticated
  using (auth.uid() = user_id);
