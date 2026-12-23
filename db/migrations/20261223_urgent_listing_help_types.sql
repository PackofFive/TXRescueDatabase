alter table public.animals
  add column if not exists urgent_help_types text[] not null default '{}';
