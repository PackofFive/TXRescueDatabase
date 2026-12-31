begin;

alter table animal_help_offers
  add column if not exists submission_key uuid,
  add column if not exists visitor_receipt_sent boolean;

create unique index if not exists animal_help_offers_submission_retry_idx
  on animal_help_offers (animal_id, submission_key)
  where submission_key is not null;

commit;
