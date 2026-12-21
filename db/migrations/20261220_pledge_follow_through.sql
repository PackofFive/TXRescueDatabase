begin;

alter table animal_donation_pledges
  add column payment_requested_at timestamptz,
  add column unfulfilled_at timestamptz;

alter table animal_donation_pledges drop constraint animal_donation_pledges_status_check;
alter table animal_donation_pledges add constraint animal_donation_pledges_status_check
  check (status in ('awaiting_recipient', 'pledged', 'payment_requested', 'received', 'cancelled', 'unfulfilled'));

update animal_donation_pledges set payment_requested_at = now() where status = 'payment_requested';

alter table animal_donation_pledges add constraint animal_donation_pledges_follow_through_check
  check (
    (status <> 'payment_requested' or payment_requested_at is not null)
    and (status <> 'unfulfilled' or (
      unfulfilled_at is not null and payment_requested_at is not null
      and unfulfilled_at >= payment_requested_at + interval '336 hours'
      and recipient_org_id is not null and nullif(trim(payment_instructions), '') is not null
    ))
  );

create index animal_donation_pledges_unfulfilled_idx
  on animal_donation_pledges (donor_user_id, unfulfilled_at desc) where status = 'unfulfilled';

create table animal_donation_pledge_reviews (
  id uuid primary key default gen_random_uuid(),
  donor_user_id uuid not null references users(id) on delete restrict,
  reason text not null check (char_length(trim(reason)) between 10 and 2000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references users(id) on delete restrict,
  decision_note text check (char_length(trim(decision_note)) between 10 and 2000),
  check (status = 'pending' or (reviewed_at is not null and reviewed_by is not null and decision_note is not null))
);

create unique index animal_donation_pledge_reviews_one_pending
  on animal_donation_pledge_reviews (donor_user_id) where status = 'pending';

create index animal_donation_pledge_reviews_donor_idx
  on animal_donation_pledge_reviews (donor_user_id, reviewed_at desc);

create function count_recent_unfulfilled_pledges(p_donor uuid)
returns integer language sql volatile as $$
  select count(*)::integer
  from animal_donation_pledges pledge
  where pledge.donor_user_id = p_donor and pledge.status = 'unfulfilled'
    and pledge.unfulfilled_at > now() - interval '6 months'
    and pledge.unfulfilled_at > coalesce((
      select max(reviewed_at) from animal_donation_pledge_reviews
      where donor_user_id = p_donor and status = 'approved'
    ), '-infinity'::timestamptz);
$$;

create function enforce_pledge_follow_through()
returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    perform 1 from users where id = new.donor_user_id for update;
    if count_recent_unfulfilled_pledges(new.donor_user_id) >= 2 then
      raise exception using errcode = 'P0001', message = 'pledge_follow_through_block';
    end if;
  elsif old.status is distinct from new.status
    and (new.status = 'unfulfilled' or old.status = 'unfulfilled') then
    perform 1 from users where id = new.donor_user_id for update;
  end if;
  return new;
end;
$$;

create trigger animal_donation_pledges_enforce_follow_through
before insert or update of status on animal_donation_pledges
for each row execute function enforce_pledge_follow_through();

commit;
