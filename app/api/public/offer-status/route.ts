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
        select status from animal_help_offers
        where id = ${offerId}::uuid and offer_type <> 'tag_request'
      `;
      if (offer) return NextResponse.json({ status: offer.status }, { headers });
    }
    return NextResponse.json({ error: "This offer status link is unavailable." }, { status: 404, headers });
  } catch {
    return NextResponse.json({ error: "Offer status could not be loaded. Please try again." }, { status: 500, headers });
  }
}
