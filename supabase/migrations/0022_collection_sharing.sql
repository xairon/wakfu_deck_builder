-- =============================================================================
-- Wakfu Deck Builder — collection publique (opt-in)
-- =============================================================================
-- Permet à un utilisateur de rendre SA collection consultable publiquement
-- (lecture anon incluse), à l'URL /collection/publique/<pseudo>. Opt-in,
-- désactivé par défaut. Le pseudo (public.profiles.username) sert d'adresse —
-- il faut donc en avoir défini un (cf. ProfileView.vue) avant de pouvoir
-- partager sa collection.
-- Idempotent : rejouable sans danger. À appliquer dans le SQL Editor.
-- =============================================================================

alter table public.profiles
  add column if not exists collection_public boolean not null default false;

-- 0013_admin_roles.sql a révoqué INSERT/UPDATE sur `profiles` au niveau TABLE
-- puis ré-accordé colonne par colonne (user_id, username) — une colonne
-- ajoutée après coup n'hérite donc d'AUCUN droit d'écriture : sans ce grant,
-- l'interrupteur Publique/Privée échoue en « permission denied for column
-- collection_public ». On n'ouvre QUE cette colonne (`role` reste fermé), et
-- la policy "profiles_update_own" (0004) limite toujours l'écriture à sa
-- propre ligne. Idempotent (un grant déjà présent est un no-op).
grant update (collection_public) on public.profiles to authenticated;

-- Deuxième policy SELECT sur `collections`, cumulative avec
-- "collections_select_own" (0001_init.sql) : Postgres combine en OR les
-- policies permissives d'une même table/action — on n'y touche donc pas.
drop policy if exists "collections_select_public" on public.collections;
create policy "collections_select_public" on public.collections
  for select using (
    exists (
      select 1 from public.profiles p
      where p.user_id = collections.user_id
        and p.collection_public = true
    )
  );
