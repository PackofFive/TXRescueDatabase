begin;

create or replace function close_shelter_help_offers_on_transfer()
returns trigger
language plpgsql
as $$
begin
  -- Legacy visitor offers belonged to the current shelter before custody changed.
  -- Retain that ownership even for offers that were already closed or declined.
  update animal_help_offers
  set source_org_id = new.from_org_id
  where animal_id = new.animal_id
    and offer_type <> 'tag_request'
    and source_org_id is null;

  with open_offers as (
    select id, status
    from animal_help_offers
    where animal_id = new.animal_id
      and source_org_id = new.from_org_id
      and offer_type <> 'tag_request'
      and status in ('new', 'reviewing', 'contacted', 'accepted')
      and transfer_completed_at is null
    for update
  ), closed_offers as (
    update animal_help_offers offer
    set status = 'closed', updated_at = new.completed_at
    from open_offers
    where offer.id = open_offers.id
    returning offer.id, open_offers.status as previous_status
  )
  insert into shelter_offer_activity
    (offer_id, org_id, action, previous_status, new_status, note, created_at)
  select id, new.from_org_id, 'auto_closed_after_transfer', previous_status, 'closed',
    'Automatically closed because the animal transferred to a rescue.', new.completed_at
  from closed_offers;

  return new;
end;
$$;

drop trigger if exists shelter_transfer_close_help_offers on animal_transfer_events;
create trigger shelter_transfer_close_help_offers
after insert on animal_transfer_events
for each row execute function close_shelter_help_offers_on_transfer();

commit;
