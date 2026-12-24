import { NextRequest, NextResponse } from "next/server";
import { verifyVisitorOfferStatusToken } from "@/lib/auth";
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
          where activity.offer_id = offer.id and activity.action = 'auto_closed_after_transfer'
        ) then 'closed_after_transfer'
        when offer.status = 'closed' and exists (
          select 1 from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
            and activity.new_status = 'closed' and activity.note = 'Listing resolved'
        ) then 'listing_resolved'
        when offer.status = 'closed' and (
          select activity.note = 'Help completed' and activity.new_status = 'closed'
          from shelter_offer_activity activity
          where activity.offer_id = offer.id and activity.action = 'status_changed'
          order by activity.created_at desc, activity.id desc
          limit 1
        ) then 'help_completed' else offer.status end as status
        from animal_help_offers offer
        where id = ${offerId}::uuid and offer_type <> 'tag_request'
      `;
      if (offer) return NextResponse.json({ status: offer.status }, { headers });
    }
    return NextResponse.json({ error: "This offer status link is unavailable." }, { status: 404, headers });
  } catch {
    return NextResponse.json({ error: "Offer status could not be loaded. Please try again." }, { status: 500, headers });
  }
}
