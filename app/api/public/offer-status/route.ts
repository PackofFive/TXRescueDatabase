import { NextRequest, NextResponse } from "next/server";
import { verifyVisitorOfferStatusToken } from "@/lib/auth";
import { isShelterExpressOrganization } from "@/lib/organization-types";
import { sql } from "@/lib/db";

export const runtime = "edge";
const headers = { "Cache-Control": "no-store" };

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);

  try {
    const offerId = await verifyVisitorOfferStatusToken(body?.token);
    if (offerId) {
      const [offer] = await sql`
        select case when offer.status = 'closed' and exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Withdrawn by visitor'
        ) then 'withdrawn_by_visitor'
        when offer.status = 'closed' and exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'auto_closed_after_transfer'
        ) then 'closed_after_transfer'
        when offer.status = 'closed' and exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Listing resolved'
        ) then 'listing_resolved'
        when offer.status = 'closed' and exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Closed without completion'
        ) then 'closed_without_completion'
        when offer.status = 'closed' and (
          select activity.note = 'Help completed' and activity.new_status = 'closed'
          from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
          order by activity.created_at desc, activity.id desc
          limit 1
        ) then 'help_completed' else offer.status end as status,
        (offer.status in ('new', 'reviewing', 'contacted', 'accepted')
          and offer.transfer_completed_at is null and nullif(trim(offer.contact_email), '') is not null) as open,
        organization.org_type
        from animal_help_offers offer
        join animals animal on animal.id = offer.animal_id
        left join organizations organization on organization.id = coalesce(offer.source_org_id, animal.current_org_id)
        where offer.id = ${offerId}::uuid and offer.offer_type <> 'tag_request'
      `;
      if (offer) return NextResponse.json({
        status: offer.status,
        canWithdraw: offer.open && isShelterExpressOrganization(offer.org_type),
      }, { headers });
    }
    return NextResponse.json({ error: "This offer status link is unavailable." }, { status: 404, headers });
  } catch {
    return NextResponse.json({ error: "Offer status could not be loaded. Please try again." }, { status: 500, headers });
  }
}
