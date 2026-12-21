begin;

create table shelter_custody_returns (
  transfer_id uuid primary key references animal_transfer_events(id) on delete restrict,
  requested_by uuid not null references users(id) on delete restrict,
  requested_at timestamptz not null default now(),
  confirmed_by uuid references users(id) on delete restrict,
  confirmed_at timestamptz,
  shelter_animal_id uuid unique references animals(id) on delete restrict,
  check ((confirmed_by is null and confirmed_at is null and shelter_animal_id is null)
      or (confirmed_by is not null and confirmed_at is not null and shelter_animal_id is not null))
);

create function process_shelter_custody_return(
  p_transfer uuid, p_org uuid, p_actor uuid, p_action text
) returns uuid language plpgsql as $$
declare
  original animal_transfer_events%rowtype;
  source animals%rowtype;
  handback shelter_custody_returns%rowtype;
  received uuid;
  event_time timestamptz;
begin
  select * into original from animal_transfer_events where id = p_transfer;
  if not found or p_action not in ('request', 'confirm') or
     p_org is distinct from (case when p_action = 'request' then original.to_org_id else original.from_org_id end) then
    raise exception using errcode = '42501', message = 'Return unavailable for this organization.';
  end if;

  perform 1 from organization_memberships m
  join organizations o on o.id = m.org_id
  where m.org_id = p_org and m.user_id = p_actor and m.status = 'active'
    and m.access_level in ('owner', 'administrator') and o.archived_at is null
  for share of m;
  if not found then
    raise exception using errcode = '42501', message = 'An organization owner or administrator must complete this action.';
  end if;

  select * into source from animals where id = original.animal_id for update;
  select * into handback from shelter_custody_returns where transfer_id = p_transfer;
  if handback.confirmed_at is not null then return handback.shelter_animal_id; end if;

  if source.current_org_id is distinct from original.to_org_id
    or source.outcome_status is distinct from 'returned_to_shelter'
    or not exists (select 1 from animal_outcomes o where o.animal_id = source.id
      and o.org_id = original.to_org_id and o.outcome_type = 'returned_to_shelter' and o.reopened_at is null)
    or exists (select 1 from animal_transfer_events t where t.animal_id = source.id
      and t.completed_at > original.completed_at)
    or not exists (select 1 from organizations o where o.id = original.from_org_id
      and o.archived_at is null and o.org_type in ('Shelter','Municipal Shelter','Private Shelter','Animal Control'))
  then
    raise exception using errcode = 'P0001', message = 'The current rescue must record Returned to Shelter before a custody return.';
  end if;

  if p_action = 'request' then
    insert into shelter_custody_returns(transfer_id, requested_by) values (p_transfer, p_actor)
    on conflict (transfer_id) do nothing;
    return null;
  end if;
  if handback.transfer_id is null then
    raise exception using errcode = 'P0001', message = 'The rescue must request the return before receipt can be confirmed.';
  end if;

  event_time := clock_timestamp();
  -- Give the shelter a private intake draft. Preserve the rescue's closed file
  -- and its private notes, documents and history under its original access rules.
  insert into animals (name, temporary_name, species, breed_or_type, sex, birth_date,
    current_org_id, custody, placement, visibility, urgency, public_share_enabled, created_by)
  values (source.name, original.animal_snapshot ->> 'temporaryName', source.species,
    source.breed_or_type, source.sex, source.birth_date,
    original.from_org_id, 'other', 'other', 'private', 'urgent', false, p_actor)
  returning id into received;

  update animals set custody = 'other', public_share_enabled = false, updated_at = event_time
  where id = source.id;
  insert into animal_custody_events(animal_id, event_type, org_id, recorded_by, started_at)
  values (source.id, 'transfer', original.from_org_id, p_actor, event_time),
         (received, 'transfer', original.from_org_id, p_actor, event_time);

  with revoked as (
    update care_partner_animal_assignments set status = 'revoked', ended_at = event_time,
      updated_at = event_time, end_reason = 'Animal custody changed.'
    where animal_id = source.id and status = 'active' returning id
  )
  insert into care_partner_animal_assignment_events
    (assignment_id, event_type, old_status, new_status, note, system_generated)
  select id, 'assignment_revoked_custody_changed', 'active', 'revoked',
    'Animal returned to its original shelter. A new assignment is required.', true
  from revoked;

  update shelter_custody_returns set confirmed_by = p_actor, confirmed_at = event_time,
    shelter_animal_id = received where transfer_id = p_transfer;
  return received;
end;
$$;

-- A confirmed handback is permanent. The shelter intake is the active record.
create function preserve_confirmed_shelter_return() returns trigger language plpgsql as $$
begin
  if new.outcome_status is distinct from 'returned_to_shelter' and exists (
    select 1 from animal_transfer_events t join shelter_custody_returns r on r.transfer_id = t.id
    where t.animal_id = old.id and r.confirmed_at is not null
  ) then
    raise exception using errcode = 'P0R01', message = 'This case is closed by a confirmed shelter custody return.';
  end if;
  return new;
end;
$$;

create trigger preserve_confirmed_shelter_return
before update of outcome_status on animals for each row execute function preserve_confirmed_shelter_return();

-- Outcome changes write the outcome row before the animal summary. Serialize
-- them against receipt so a reopen cannot partially update a returned case.
create function preserve_confirmed_shelter_return_outcome() returns trigger language plpgsql as $$
begin
  if new.reopened_at is distinct from old.reopened_at or new.outcome_type is distinct from old.outcome_type then
    perform 1 from animals where id = old.animal_id for update;
    if exists (
      select 1 from animal_transfer_events t join shelter_custody_returns r on r.transfer_id = t.id
      where t.animal_id = old.animal_id and t.to_org_id = old.org_id and r.confirmed_at is not null
    ) then
      raise exception using errcode = 'P0R01', message = 'This case is closed by a confirmed shelter custody return.';
    end if;
  end if;
  return new;
end;
$$;

create trigger preserve_confirmed_shelter_return_outcome
before update of outcome_type, reopened_at on animal_outcomes
for each row execute function preserve_confirmed_shelter_return_outcome();

commit;
