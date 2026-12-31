begin;

create table if not exists shelter_visitor_decision_email (
  decision_id uuid primary key references shelter_offer_activity(id) on delete restrict,
  payload jsonb not null,
  state text not null check (state in ('sending', 'sent', 'failed')),
  created_at timestamptz not null default now(),
  attempted_at timestamptz not null default now()
);

create or replace view shelter_current_visitor_decision_email as
select offer.id as offer_id, decision.org_id, delivery.decision_id,
  case when delivery.state = 'sending' and delivery.created_at <= now() - interval '23 hours'
    then 'failed' else delivery.state end as state,
  delivery.created_at > now() - interval '23 hours'
    and (delivery.state = 'failed' or (
      delivery.state = 'sending' and delivery.attempted_at <= now() - interval '2 minutes'
    )) as can_retry
from animal_help_offers offer
join lateral (
  select activity.id, activity.org_id, activity.new_status
  from shelter_offer_activity activity
  where activity.offer_id = offer.id
    and activity.action in ('status_changed', 'auto_closed_after_transfer')
  order by activity.created_at desc, activity.id desc
  limit 1
) decision on decision.new_status = offer.status
join shelter_visitor_decision_email delivery on delivery.decision_id = decision.id
where offer.offer_type <> 'tag_request' and offer.transfer_completed_at is null;

commit;
