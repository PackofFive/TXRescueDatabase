import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireEffectiveOrg } from "@/lib/auth";
import { sql } from "@/lib/db";
import { isShelterExpressOrganization } from "@/lib/organization-types";

export const runtime = "edge";
export const dynamic = "force-dynamic";

async function requireShelterOrganization(orgId:string){
  const rows=await sql`select org_type from organizations where id=${orgId}::uuid limit 1`;
  if(!rows[0]||!isShelterExpressOrganization(rows[0].org_type)){
    throw new AuthError("Shelter Express access is required.",403);
  }
}

export async function GET() {
  try {
    const { orgId } = await requireEffectiveOrg();
    await requireShelterOrganization(orgId);
    const offers = await sql`
      select offer.id, offer.animal_id, offer.offer_type, offer.contact_name,
        offer.contact_email, offer.contact_phone, offer.city, offer.postal_code,
        offer.availability, offer.household_info, offer.message, offer.status,
        offer.created_at, offer.updated_at, offer.internal_notes, offer.transfer_completed_at,
        exists (
          select 1 from shelter_offer_activity closure
          where closure.offer_id = offer.id
            and closure.action = 'auto_closed_after_transfer'
        ) as placed_with_another_rescue,
        requesting_org.name as requesting_organization_name,
        coalesce(transfer.to_organization_name, receiving_org.name) as receiving_organization_name,
        transfer.animal_snapshot as transfer_animal_snapshot,
        transfer.snapshot_captured_at,
        coalesce(confirmed_by.email, 'Former staff member') as transfer_confirmed_by_email,
        coalesce(
          nullif(transfer.animal_snapshot ->> 'publicName', ''),
          nullif(transfer.animal_snapshot ->> 'name', ''),
          nullif(transfer.animal_snapshot ->> 'temporaryName', ''),
          nullif(animal.name, ''),
          nullif(animal.temporary_name, ''),
          'Unnamed animal'
        ) as animal_name,
        animal.urgency
      from animal_help_offers offer
      join animals animal on animal.id = offer.animal_id
      left join animal_transfer_events transfer on transfer.offer_id = offer.id
      left join organizations requesting_org on requesting_org.id = offer.requesting_org_id
      left join organizations receiving_org on receiving_org.id = transfer.to_org_id
      left join users confirmed_by on confirmed_by.id = transfer.completed_by
      where coalesce(offer.source_org_id, animal.current_org_id) = ${orgId}::uuid
      order by case offer.status when 'new' then 0 when 'reviewing' then 1 when 'contacted' then 2 else 3 end,
        offer.created_at desc
    `;
    const activities = offers.length ? await sql`
      select activity.id, activity.offer_id, activity.action, activity.previous_status,
        activity.new_status, activity.note, activity.created_at,
        case
          when activity.action = 'auto_closed_after_transfer' then 'System'
          else coalesce(account.email, 'Former staff member')
        end as actor_email
      from shelter_offer_activity activity
      left join users account on account.id = activity.actor_user_id
      where activity.org_id = ${orgId}::uuid
      order by activity.created_at desc
    ` : [];
    return NextResponse.json({ offers, activities });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Offers could not be loaded." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { orgId, session } = await requireEffectiveOrg();
    await requireShelterOrganization(orgId);
    const body = await request.json().catch(() => null);
    const offerId = typeof body?.offerId === "string" ? body.offerId : "";
    const status = typeof body?.status === "string" ? body.status : "";
    const action = body?.action === "save_note" ? "save_note" : "change_status";
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (!offerId) {
      return NextResponse.json({ error: "Choose a valid offer." }, { status: 400 });
    }
    if (action === "save_note" && !note) {
      return NextResponse.json({ error: "Enter a private note before saving." }, { status: 400 });
    }
    if (action === "change_status" && !["new", "reviewing", "contacted", "accepted", "declined", "closed"].includes(status)) {
      return NextResponse.json({ error: "Choose a valid offer and status." }, { status: 400 });
    }
    const currentRows = await sql`
      select offer.id, offer.status, offer.offer_type, offer.transfer_completed_at,
        exists (
          select 1 from shelter_offer_activity closure
          where closure.offer_id = offer.id
            and closure.action = 'auto_closed_after_transfer'
        ) as placed_with_another_rescue
      from animal_help_offers offer
      join animals animal on animal.id = offer.animal_id
      where offer.id = ${offerId}::uuid
        and coalesce(offer.source_org_id, animal.current_org_id) = ${orgId}::uuid
      limit 1
    `;
    if (!currentRows[0]) return NextResponse.json({ error: "Offer not found." }, { status: 404 });
    if (currentRows[0].transfer_completed_at) {
      return NextResponse.json({ error: "Completed transfer records are read-only." }, { status: 409 });
    }
    if (action === "change_status" && currentRows[0].placed_with_another_rescue) {
      return NextResponse.json({ error: "This request closed after the animal transferred to another rescue and cannot be reopened." }, { status: 409 });
    }
    if (
      action === "change_status" &&
      currentRows[0].offer_type === "tag_request" &&
      currentRows[0].status === "accepted" &&
      status === "closed"
    ) {
      return NextResponse.json({ error: "This tag cannot be closed before the receiving rescue confirms the transfer. Withdraw approval instead if plans changed." }, { status: 409 });
    }
    if (
      action === "change_status" &&
      currentRows[0].offer_type === "tag_request" &&
      status === "accepted"
    ) {
      const approvedRows = await sql`
        select id
        from animal_help_offers
        where animal_id = (
          select animal_id from animal_help_offers where id = ${offerId}::uuid
        )
          and id <> ${offerId}::uuid
          and offer_type = 'tag_request'
          and status = 'accepted'
          and transfer_completed_at is null
        limit 1
      `;
      if (approvedRows[0]) {
        return NextResponse.json({ error: "Another rescue is already approved for this animal. Withdraw that approval before approving a different rescue." }, { status: 409 });
      }
    }

    if (action === "save_note") {
      const rows = await sql`
        update animal_help_offers set internal_notes = ${note}, updated_at = now()
        where id = ${offerId}::uuid returning id, status, internal_notes, updated_at
      `;
      const activity = await sql`
        insert into shelter_offer_activity (offer_id, org_id, actor_user_id, action, note)
        values (${offerId}::uuid, ${orgId}::uuid, ${session.id}::uuid, 'note_added', ${note})
        returning id, offer_id, action, previous_status, new_status, note, created_at
      `;
      return NextResponse.json({ offer: rows[0], activity: { ...activity[0], actor_email: session.email } });
    }

    const rows = await sql`
      update animal_help_offers set status = ${status}, updated_at = now()
      where id = ${offerId}::uuid returning id, status, internal_notes, updated_at
    `;
    const activity = await sql`
      insert into shelter_offer_activity
        (offer_id, org_id, actor_user_id, action, previous_status, new_status)
      values
        (${offerId}::uuid, ${orgId}::uuid, ${session.id}::uuid, 'status_changed', ${currentRows[0].status}, ${status})
      returning id, offer_id, action, previous_status, new_status, note, created_at
    `;
    return NextResponse.json({ offer: rows[0], activity: { ...activity[0], actor_email: session.email } });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "The offer could not be updated." }, { status: 500 });
  }
}
