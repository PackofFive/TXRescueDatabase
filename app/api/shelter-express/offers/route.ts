import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireEffectiveOrg } from "@/lib/auth";
import { sql } from "@/lib/db";
import { isShelterExpressOrganization } from "@/lib/organization-types";
import { coveredHelpActivityNotes, markShelterHelpCovered } from "@/lib/shelter-covered-help";
import { isUrgentHelpType } from "@/lib/urgent-help";

import { sendRescueTagDecisionEmail } from "@/lib/rescue-tag-email";
import { deliverVisitorDecisionEmail, retryVisitorDecisionEmail } from "@/lib/shelter-visitor-decision-email";
import { visitorOfferHandoff } from "@/lib/visitor-offer-handoff";
import { shelterPickupDetails } from "@/lib/shelter-pickup-contact";

export const runtime = "edge";
export const dynamic = "force-dynamic";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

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
        case when visitor_email.decision_id is not null then json_build_object(
          'decisionId', visitor_email.decision_id, 'state', visitor_email.state, 'canRetry', visitor_email.can_retry
        ) end as visitor_email,
        help_completion.id is not null as help_completed,
        case when help_completion.org_id = ${orgId}::uuid and animal.current_org_id = ${orgId}::uuid
          and animal.urgency in ('urgent', 'critical') and coalesce(animal.outcome_status, '') = ''
          and offer.transfer_completed_at is null and offer.offer_type = any(animal.urgent_help_types)
          then json_build_object('type', offer.offer_type, 'decisionId', help_completion.id,
            'offerVersion', offer.updated_at::text, 'listingVersion', animal.updated_at::text)
        end as coverable_help_need,
        case when animal.current_org_id = ${orgId}::uuid
          and animal.urgency in ('urgent', 'critical') and coalesce(animal.outcome_status, '') = ''
          and offer.transfer_completed_at is null
          and not coalesce(offer.offer_type = any(animal.urgent_help_types), false)
        then exists (
          select 1
          from animal_help_offers completed_offer
          join shelter_offer_activity activity on activity.offer_id = completed_offer.id
          where completed_offer.animal_id = offer.animal_id
            and completed_offer.offer_type = offer.offer_type and completed_offer.status = 'closed'
            and coalesce(completed_offer.source_org_id, animal.current_org_id) = ${orgId}::uuid
            and activity.org_id = ${orgId}::uuid and activity.action = 'note_added'
            and activity.note = (${JSON.stringify(coveredHelpActivityNotes)}::jsonb ->> offer.offer_type)
        ) else false end as help_need_covered,
        case when offer.offer_type = 'tag_request' then (
          select max(activity.created_at)
          from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.org_id = ${orgId}::uuid
            and activity.action = 'status_changed' and activity.new_status = 'accepted'
        ) end as approved_at,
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
        exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Withdrawn by visitor'
        ) as withdrawn_by_visitor,
        exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Closed without completion'
        ) as closed_without_completion,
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
        animal.urgency,
        case when animal.current_org_id = ${orgId}::uuid then (
          animal.public_share_enabled is true
          and coalesce(animal.urgency in ('urgent', 'critical'), false)
          and coalesce(animal.outcome_status, '') = ''
        ) end as urgent_listing_published
      from animal_help_offers offer
      join animals animal on animal.id = offer.animal_id
      left join lateral (
        select id, org_id, action, new_status, note from shelter_offer_activity
        where offer_id = offer.id and offer.status = 'closed' and offer.offer_type <> 'tag_request'
          and action in ('status_changed', 'auto_closed_after_transfer')
        order by created_at desc, id desc
        limit 1
      ) help_completion on help_completion.action = 'status_changed'
        and help_completion.new_status = 'closed' and help_completion.note = 'Help completed'
      left join animal_transfer_events transfer on transfer.offer_id = offer.id
      left join shelter_current_visitor_decision_email visitor_email
        on visitor_email.offer_id = offer.id and visitor_email.org_id = ${orgId}::uuid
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
          when activity.actor_user_id is null and activity.note in (
            'Automatic closure email could not be sent.', 'Shelter withdrawal email could not be sent.'
          ) then 'System'
          when activity.action = 'status_changed' and activity.new_status = 'closed'
            and activity.note = 'Withdrawn by rescue' then 'Requesting rescue'
          when activity.action = 'status_changed' and activity.new_status = 'closed'
            and activity.note = 'Withdrawn by visitor' then 'Visitor'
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
    const closeWithoutCompletion = body?.action === "close_without_completion";
    const note = typeof body?.note === "string" ? body.note.trim() : "";
    if (note.length > 1000 && body?.action === "withdraw_approval") {
      return NextResponse.json({ error: "Keep the withdrawal reason to 1,000 characters." }, { status: 400 });
    }
    if (closeWithoutCompletion && (status !== "closed" || note.length > 1000)) {
      return NextResponse.json({ error: "Choose Closed and keep the private reason to 1,000 characters." }, { status: 400 });
    }
    if (!offerId) {
      return NextResponse.json({ error: "Choose a valid offer." }, { status: 400 });
    }
    if (body?.action === "mark_help_covered") {
      const { type, decisionId, offerVersion, listingVersion } = body.need ?? {};
      if (!uuid.test(offerId) || typeof decisionId !== "string" || !uuid.test(decisionId)
        || !isUrgentHelpType(type)
        || ![offerVersion, listingVersion].every((value) => typeof value === "string" && value.length > 0 && value.length <= 60)) {
        return NextResponse.json({ error: "Choose a current completed offer and a listed help need." }, { status: 400 });
      }
      const result = await markShelterHelpCovered(orgId, session.id, offerId, { type, decisionId, offerVersion, listingVersion });
      if (!result) return NextResponse.json({
        error: "The offer or listing has changed. Refresh to check the current help needs.",
      }, { status: 409 });
      return NextResponse.json({
        listingVersion: result.listing_version,
        activity: { ...result.activity, actor_email: session.email },
      });
    }
    if (body?.action === "retry_visitor_email") {
      const decisionId = typeof body.decisionId === "string" ? body.decisionId : "";
      if (![offerId, decisionId].every((id) => uuid.test(id))) {
        return NextResponse.json({ error: "Choose a valid offer email." }, { status: 400 });
      }
      const visitorEmail = await retryVisitorDecisionEmail(orgId, offerId, decisionId);
      if (!visitorEmail) {
        return NextResponse.json({ error: "This email is no longer current. Refresh the offer to see its latest decision." }, { status: 409 });
      }
      return NextResponse.json({ visitorEmail });
    }
    if (action === "save_note" && !note) {
      return NextResponse.json({ error: "Enter a private note before saving." }, { status: 400 });
    }
    if (action === "change_status" && !["new", "reviewing", "contacted", "accepted", "declined", "closed"].includes(status)) {
      return NextResponse.json({ error: "Choose a valid offer and status." }, { status: 400 });
    }
    const currentRows = await sql`
      select offer.id, offer.status, offer.offer_type, offer.contact_email, offer.transfer_completed_at,
        coalesce(nullif(animal.public_name, ''), nullif(animal.name, ''), nullif(animal.temporary_name, ''), 'the animal') as animal_name,
        animal.temporary_name as shelter_animal_id, offer.availability,
        shelter.shelter_pickup_email, shelter.shelter_pickup_booking_url, shelter.shelter_pickup_instructions,
        case when shelter.archived_at is null then shelter.public_email end as shelter_public_email,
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
        exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Withdrawn by visitor'
        ) as withdrawn_by_visitor,
        exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Closed without completion'
        ) as closed_without_completion,
        exists (
          select 1 from shelter_offer_activity closure
          where closure.offer_id = offer.id
            and closure.action = 'auto_closed_after_transfer'
        ) as placed_with_another_rescue
      from animal_help_offers offer
      join animals animal on animal.id = offer.animal_id
      join organizations shelter on shelter.id = coalesce(offer.source_org_id, animal.current_org_id)
      where offer.id = ${offerId}::uuid
        and coalesce(offer.source_org_id, animal.current_org_id) = ${orgId}::uuid
      limit 1
    `;
    if (!currentRows[0]) return NextResponse.json({ error: "Offer not found." }, { status: 404 });
    if (currentRows[0].transfer_completed_at) {
      return NextResponse.json({ error: "Completed transfer records are read-only." }, { status: 409 });
    }
    if (action === "change_status" && currentRows[0].listing_resolved) {
      return NextResponse.json({ error: "This offer closed when the listing was resolved. A new offer is needed." }, { status: 409 });
    }
    if (action === "change_status" && currentRows[0].withdrawn_by_rescue) {
      return NextResponse.json({ error: "The rescue withdrew this request. A new tag request is needed." }, { status: 409 });
    }
    if (action === "change_status" && currentRows[0].withdrawn_by_visitor) {
      return NextResponse.json({ error: "The visitor withdrew this offer. A new offer is needed." }, { status: 409 });
    }
    if (action === "change_status" && currentRows[0].closed_without_completion) {
      if (closeWithoutCompletion && currentRows[0].status === "closed") {
        return NextResponse.json({ offer: { id: offerId, status: "closed" }, closedWithoutCompletion: true });
      }
      return NextResponse.json({ error: "This offer closed without completion. A new offer is needed." }, { status: 409 });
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

    const current = currentRows[0];
    const withdrawing = body?.action === "withdraw_approval";
    if (withdrawing && (current.offer_type !== "tag_request" || current.status !== "accepted" || status !== "reviewing")) {
      return NextResponse.json({ error: "Only a tag awaiting transfer can have its approval withdrawn." }, { status: 409 });
    }
    if (closeWithoutCompletion && (current.offer_type === "tag_request" || current.status !== "accepted")) {
      return NextResponse.json({ error: "Only help offers that are moving forward can be closed without completing." }, { status: 409 });
    }
    const helpCompleted = !closeWithoutCompletion && current.offer_type !== "tag_request" && current.status === "accepted" && status === "closed";
    const activityNote = closeWithoutCompletion ? "Closed without completion"
      : withdrawing ? note || null : helpCompleted ? "Help completed" : null;
    const privateReason = closeWithoutCompletion ? note : "";
    if (current.status === status) return NextResponse.json({ offer: { id: offerId, status } });

    const visitorEmailPayload = current.offer_type !== "tag_request" && ["accepted", "declined", "closed"].includes(status)
      ? JSON.stringify({
          to: current.contact_email,
          animalName: current.animal_name,
          origin: request.nextUrl.origin,
          event: closeWithoutCompletion ? "closed_without_completion" : helpCompleted ? "help_completed" : status,
          handoff: status === "accepted" ? visitorOfferHandoff({
            publicEmail: current.shelter_public_email,
            animalName: current.animal_name,
            offerType: current.offer_type,
          }) : undefined,
        })
      : null;

    const [updated] = await sql`
      with changed as (
        update animal_help_offers set status = ${status}, updated_at = now()
        where id = ${offerId}::uuid and status = ${current.status} and transfer_completed_at is null
        returning id, status, internal_notes, updated_at
      ), recorded as (
        insert into shelter_offer_activity
          (offer_id, org_id, actor_user_id, action, previous_status, new_status, note)
        select id, ${orgId}::uuid, ${session.id}::uuid, 'status_changed', ${current.status}, status, ${activityNote}
        from changed
        returning id, offer_id, action, previous_status, new_status, note, created_at
      ), private_reason as (
        insert into shelter_offer_activity (offer_id, org_id, actor_user_id, action, note)
        select offer_id, ${orgId}::uuid, ${session.id}::uuid, 'note_added', ${privateReason}::text
        from recorded where ${privateReason}::text <> ''
        returning id, offer_id, action, previous_status, new_status, note, created_at
      ), visitor_email as (
        insert into shelter_visitor_decision_email (decision_id, payload, state)
        select id, ${visitorEmailPayload}::jsonb, 'sending'
        from recorded where ${visitorEmailPayload}::jsonb is not null
        returning decision_id, payload, attempted_at::text
      )
      select row_to_json(changed) as offer, row_to_json(recorded) as activity,
        row_to_json(private_reason) as private_activity, row_to_json(visitor_email) as visitor_email
      from changed join recorded on recorded.offer_id = changed.id
      left join private_reason on private_reason.offer_id = changed.id
      left join visitor_email on visitor_email.decision_id = recorded.id
    `;
    if (!updated && closeWithoutCompletion) {
      const [closed] = await sql`
        select 1 from shelter_offer_activity
        where offer_id = ${offerId}::uuid and org_id = ${orgId}::uuid
          and action = 'status_changed' and new_status = 'closed' and note = 'Closed without completion'
      `;
      if (closed) return NextResponse.json({ offer: { id: offerId, status: "closed" }, closedWithoutCompletion: true });
    }
    if (!updated) {
      return NextResponse.json({ error: "This offer changed while you were reviewing it. Refresh and try again." }, { status: 409 });
    }

    let emailSent: boolean | null = null;
    if (current.offer_type === "tag_request") {
      const decision = status === "accepted" ? "approved" : status === "declined" ? "declined"
        : current.status === "accepted" && status === "reviewing" ? "approval_withdrawn" : null;
      if (decision) {
        try {
          emailSent = await sendRescueTagDecisionEmail({
            to: current.contact_email,
            animalName: current.animal_name,
            origin: request.nextUrl.origin,
            offerId,
            decision,
            pickup: decision === "approved" ? shelterPickupDetails({ ...current, animal_name: current.animal_name }) : undefined,
          });
        } catch {
          emailSent = false;
        }
      }
    }
    const visitorEmail = updated.visitor_email
      ? await deliverVisitorDecisionEmail(offerId, updated.visitor_email)
      : null;
    if (visitorEmail) emailSent = visitorEmail.state === "sent";
    return NextResponse.json({
      offer: updated.offer,
      activity: { ...updated.activity, actor_email: session.email },
      privateActivity: updated.private_activity ? { ...updated.private_activity, actor_email: session.email } : null,
      emailSent, visitorEmail, helpCompleted, closedWithoutCompletion: closeWithoutCompletion,
    });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "The offer could not be updated." }, { status: 500 });
  }
}
