alter table public.animals
  add column if not exists urgent_deadline_at timestamptz;
