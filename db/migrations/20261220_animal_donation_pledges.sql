begin;

create table if not exists animal_donation_pledges (
  id uuid primary key default gen_random_uuid(),
  animal_id uuid not null references animals(id) on delete restrict,
  donor_user_id uuid not null references users(id) on delete restrict,
  source_org_id uuid not null references organizations(id) on delete restrict,
  recipient_org_id uuid references organizations(id) on delete restrict,
  amount_cents integer not null check (amount_cents between 100 and 1000000),
  status text not null check (status in ('awaiting_recipient', 'pledged', 'payment_requested', 'received', 'cancelled')),
  payment_instructions text check (char_length(payment_instructions) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (donor_user_id, animal_id),
  check (status <> 'awaiting_recipient' or recipient_org_id is null),
  check (status not in ('pledged', 'payment_requested', 'received') or recipient_org_id is not null),
  check (status not in ('payment_requested', 'received') or nullif(trim(payment_instructions), '') is not null)
);

create index if not exists animal_donation_pledges_recipient_idx
  on animal_donation_pledges (recipient_org_id, created_at desc);

create index if not exists animal_donation_pledges_animal_idx
  on animal_donation_pledges (animal_id, source_org_id) where status = 'awaiting_recipient';

create table if not exists animal_donation_pledge_events (
  id uuid primary key default gen_random_uuid(),
  pledge_id uuid not null references animal_donation_pledges(id) on delete restrict,
  actor_user_id uuid not null references users(id) on delete restrict,
  old_status text,
  new_status text not null,
  created_at timestamptz not null default now()
);

create index if not exists animal_donation_pledge_events_pledge_idx
  on animal_donation_pledge_events (pledge_id, created_at);

commit;
