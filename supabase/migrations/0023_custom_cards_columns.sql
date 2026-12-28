alter table public.custom_cards
  add column if not exists main_type text,
  add column if not exists image_url text;
