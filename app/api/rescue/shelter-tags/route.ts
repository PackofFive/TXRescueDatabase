import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireEffectiveOrg } from "@/lib/auth";
import { sql } from "@/lib/db";
import { notifyClosedOffers, type ClosedOffer } from "@/lib/offer-closure-email";
import { isShelterExpressOrganization } from "@/lib/organization-types";
import { notifyShelterOfApprovedTagWithdrawal, notifyShelterOfTransferReceipt } from "@/lib/shelter-offer-email";
import { shelterPickupDetails } from "@/lib/shelter-pickup-contact";

export const runtime = "edge";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { orgId } = await requireEffectiveOrg();
    const organizationRows = await sql`select org_type from organizations where id = ${orgId}::uuid limit 1`;
    if (!organizationRows[0] || isShelterExpressOrganization(organizationRows[0].org_type)) {
      throw new AuthError("Rescue Manager access is required.", 403);
    }
    const requests = await sql`
      select offer.id, offer.animal_id, offer.status, offer.created_at, offer.updated_at, offer.message,
        offer.status = 'reviewing' and coalesce((
          select activity.previous_status = 'accepted' and activity.new_status = 'reviewing'
          from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
          order by activity.created_at desc, activity.id desc
          limit 1
        ), false) as approval_withdrawn,
        exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Listing resolved'
        ) as listing_resolved,
        exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Withdrawn by rescue'
        ) as withdrawn_by_rescue,
        offer.transfer_completed_at, offer.availability, offer.contact_name, offer.contact_email, offer.contact_phone,
        animal.temporary_name as shelter_animal_id,
        shelter.shelter_pickup_email, shelter.shelter_pickup_booking_url, shelter.shelter_pickup_instructions,
        shelter.public_email as shelter_public_email,
        transfer.id as transfer_id,
        transfer.animal_snapshot as transfer_animal_snapshot,
        transfer.snapshot_captured_at,
        coalesce(transfer.from_organization_name, shelter.name) as source_organization_name,
        coalesce(transfer.to_organization_name, receiving.name) as receiving_organization_name,
        confirmed_by.email as transfer_confirmed_by_email,
        exists (
          select 1
          from shelter_offer_activity activity
          where activity.offer_id = offer.id
            and activity.action = 'auto_closed_after_transfer'
        ) as placed_with_another_rescue,
        coalesce(nullif(transfer.animal_snapshot ->> 'publicName', ''), nullif(transfer.animal_snapshot ->> 'name', ''), nullif(transfer.animal_snapshot ->> 'temporaryName', ''), nullif(animal.public_name, ''), nullif(animal.name, ''), nullif(animal.temporary_name, ''), 'Unnamed animal') as animal_name,
        coalesce(nullif(transfer.animal_snapshot ->> 'publicSpecies', ''), nullif(transfer.animal_snapshot ->> 'species', ''), nullif(animal.public_species, ''), nullif(animal.species, '')) as species,
        coalesce(nullif(transfer.animal_snapshot ->> 'publicBreedOrType', ''), nullif(transfer.animal_snapshot ->> 'breedOrType', ''), nullif(animal.public_breed_or_type, ''), nullif(animal.breed_or_type, '')) as breed_or_type,
        animal.urgency, animal.public_share_enabled, animal.outcome_status,
        coalesce(transfer.from_organization_name, shelter.name) as shelter_name, shelter.city as shelter_city, shelter.state as shelter_state
      from animal_help_offers offer
      join animals animal on animal.id = offer.animal_id
      join organizations shelter on shelter.id = coalesce(offer.source_org_id, animal.current_org_id)
      left join animal_transfer_events transfer on transfer.offer_id = offer.id
      left join organizations receiving on receiving.id = transfer.to_org_id
      left join users confirmed_by on confirmed_by.id = transfer.completed_by
      where offer.requesting_org_id = ${orgId}::uuid and offer.offer_type = 'tag_request'
      order by offer.created_at desc
    `;
    const visibleRequests = requests.map((row) => {
      const { shelter_pickup_email, shelter_pickup_booking_url, shelter_pickup_instructions,
        shelter_public_email, ...request } = row;
      return {
        ...request,
        pickup: row.status === "accepted" && !row.transfer_completed_at ? shelterPickupDetails({
          animal_name: row.animal_name, shelter_animal_id: row.shelter_animal_id,
          availability: row.availability, shelter_pickup_email, shelter_pickup_booking_url,
          shelter_pickup_instructions, shelter_public_email,
        }) : null,
      };
    });
    return NextResponse.json({ requests: visibleRequests }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("GET Rescue Manager shelter tags failed:", error);
    return NextResponse.json({ error: "Shelter tag requests could not be loaded." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { orgId, session } = await requireEffectiveOrg();
    const organizationRows = await sql`select name, org_type from organizations where id = ${orgId}::uuid limit 1`;
    if (!organizationRows[0] || isShelterExpressOrganization(organizationRows[0].org_type)) {
      throw new AuthError("Rescue Manager access is required.", 403);
    }
    const body = await request.json().catch(() => null);
    const offerId = typeof body?.offerId === "string" ? body.offerId : "";
    if (offerId && body?.action === "withdraw") {
      const [withdrawn] = await sql`
        with candidate as (
          select offer.id, offer.status, coalesce(offer.source_org_id, animal.current_org_id) as shelter_id,
            coalesce(nullif(animal.public_name, ''), nullif(animal.name, ''),
              nullif(animal.temporary_name, ''), 'the animal') as animal_name
          from animal_help_offers offer
          join animals animal on animal.id = offer.animal_id
          where offer.id = ${offerId}::uuid and offer.requesting_org_id = ${orgId}::uuid
            and offer.offer_type = 'tag_request' and offer.transfer_completed_at is null
            and offer.status in ('new', 'reviewing', 'contacted', 'accepted')
          for update of offer
        ), changed as (
          update animal_help_offers offer set status = 'closed', updated_at = now()
          from candidate where offer.id = candidate.id
          returning offer.id, candidate.status as previous_status, candidate.shelter_id, candidate.animal_name
        ), recorded as (
          insert into shelter_offer_activity
            (offer_id, org_id, actor_user_id, action, previous_status, new_status, note)
          select id, shelter_id, ${session.id}::uuid, 'status_changed', previous_status, 'closed', 'Withdrawn by rescue'
          from changed returning offer_id
        )
        select changed.* from changed join recorded on recorded.offer_id = changed.id
      `;
      if (!withdrawn) {
        return NextResponse.json({ error: "This request is no longer eligible for withdrawal. Refresh to see its latest status." }, { status: 409 });
      }
      if (withdrawn.previous_status === "accepted") {
        await notifyShelterOfApprovedTagWithdrawal({
          shelterId: withdrawn.shelter_id,
          rescueName: organizationRows[0].name || "The requesting rescue",
          animalName: withdrawn.animal_name,
          offerId,
          origin: request.nextUrl.origin,
        });
      }
      return NextResponse.json({ withdrawn: true });
    }
    const confirmed = body?.confirmed === true;
    if (!offerId || !confirmed) {
      return NextResponse.json({ error: "Confirm that the physical transfer has been completed." }, { status: 400 });
    }
    const rows = await sql`
      select * from complete_shelter_tag_transfer(
        ${offerId}::uuid, ${orgId}::uuid, ${session.id}::uuid
      )
    `;
    // The transfer function succeeds only once. Its closure audit rows share the event timestamp.
    await notifyShelterOfTransferReceipt(offerId, orgId, request.nextUrl.origin);
    try {
      const notices = await sql`
        select offer.id, offer.contact_email, offer.offer_type, transfer.from_org_id,
          coalesce(nullif(animal.name, ''), nullif(animal.temporary_name, ''), 'the animal') as animal_name
        from animal_transfer_events transfer
        join animals animal on animal.id = transfer.animal_id
        join animal_help_offers offer on offer.animal_id = transfer.animal_id
        join shelter_offer_activity activity on activity.offer_id = offer.id
          and activity.org_id = transfer.from_org_id
          and activity.action = 'auto_closed_after_transfer'
          and activity.created_at = transfer.completed_at
        where transfer.offer_id = ${offerId}::uuid and transfer.to_org_id = ${orgId}::uuid
          and offer.id <> transfer.offer_id
      `;
      if (notices.length) {
        await notifyClosedOffers({
          offers: notices as ClosedOffer[],
          shelterId: notices[0].from_org_id,
          animalName: notices[0].animal_name,
          origin: request.nextUrl.origin,
          decision: "placed_with_another_rescue",
        });
      }
    } catch {
      console.error("Could not process competing offer closure notices after a completed transfer.");
    }
    return NextResponse.json({ transfer: rows[0] });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    const message = error instanceof Error ? error.message : "The transfer could not be completed.";
    console.error("POST Rescue Manager shelter transfer failed:", error);
    return NextResponse.json({ error: message.replace(/^.*?: /, "") }, { status: 400 });
  }
}
