begin;

create table care_partner_directory_notes (
  care_partner_org_id uuid not null references organizations(id) on delete restrict,
  directory_org_id uuid not null references organizations(id) on delete restrict,
  note text not null check (char_length(note) <= 5000),
  revision integer not null default 1 check (revision > 0),
  updated_by uuid not null references users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  primary key (care_partner_org_id, directory_org_id)
);

commit;
