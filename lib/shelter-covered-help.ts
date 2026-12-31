import { sql } from "./db";
import { urgentHelpTypes, type UrgentHelpType } from "./urgent-help";

export type CoverableHelpNeed = {
  type: UrgentHelpType;
  decisionId: string;
  offerVersion: string;
  listingVersion: string;
};

export const coveredHelpActivityNotes = Object.fromEntries(
  urgentHelpTypes.map(({ value, label }) => [value, `${label} marked covered on the urgent listing.`]),
) as Record<UrgentHelpType, string>;

export async function markShelterHelpCovered(
  orgId: string,
  actorId: string,
  offerId: string,
  need: CoverableHelpNeed,
) {
  const activityNote = coveredHelpActivityNotes[need.type];
  if (!activityNote) return null;

  const [result] = await sql`
    with completed_offer as (
      select offer.id, offer.animal_id
      from animal_help_offers offer
      join lateral (
        select id, org_id, action, new_status, note
        from shelter_offer_activity
        where offer_id = offer.id and action in ('status_changed', 'auto_closed_after_transfer')
        order by created_at desc, id desc
        limit 1
      ) decision on decision.id = ${need.decisionId}::uuid
        and decision.org_id = ${orgId}::uuid and decision.action = 'status_changed'
        and decision.new_status = 'closed' and decision.note = 'Help completed'
      where offer.id = ${offerId}::uuid and offer.offer_type = ${need.type}
        and offer.status = 'closed' and offer.transfer_completed_at is null
        and (offer.source_org_id is null or offer.source_org_id = ${orgId}::uuid)
        and offer.updated_at::text = ${need.offerVersion}
      for update of offer
    ), changed as (
      update animals animal
      set urgent_help_types = array_remove(animal.urgent_help_types, ${need.type}),
          updated_at = clock_timestamp()
      from completed_offer
      where animal.id = completed_offer.animal_id and animal.current_org_id = ${orgId}::uuid
        and animal.urgency in ('urgent', 'critical') and coalesce(animal.outcome_status, '') = ''
        and animal.updated_at::text = ${need.listingVersion}
        and ${need.type} = any(animal.urgent_help_types)
      returning completed_offer.id as offer_id, animal.updated_at::text as listing_version
    ), recorded as (
      insert into shelter_offer_activity (offer_id, org_id, actor_user_id, action, note)
      select offer_id, ${orgId}::uuid, ${actorId}::uuid, 'note_added',
        ${activityNote}
      from changed
      returning id, offer_id, action, previous_status, new_status, note, created_at
    )
    select changed.listing_version, row_to_json(recorded) as activity
    from changed join recorded using (offer_id)
  `;
  return result ?? null;
}
