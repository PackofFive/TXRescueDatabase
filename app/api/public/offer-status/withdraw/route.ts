import { NextRequest, NextResponse } from "next/server";
import {
  createVisitorOfferWithdrawalToken,
  verifyVisitorOfferStatusToken,
  verifyVisitorOfferWithdrawalToken,
} from "@/lib/auth";
import { sql } from "@/lib/db";
import { sendPlainTextEmail } from "@/lib/email";
import { shelterExpressOrganizationTypes } from "@/lib/organization-types";
import { notifyShelterOfVisitorWithdrawal } from "@/lib/shelter-offer-email";

export const runtime = "edge";
const headers = { "Cache-Control": "no-store" };
const openStatuses = ["new", "reviewing", "contacted", "accepted"];
const emailWindowSeconds = 15 * 60;

function errorResponse(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers });
}

async function requestConfirmation(token: unknown, origin: string) {
  const offerId = await verifyVisitorOfferStatusToken(token);
  if (!offerId) return errorResponse("This offer status link is unavailable.", 404);

  const [offer] = await sql`
    select offer.contact_email
    from animal_help_offers offer
    join animals animal on animal.id = offer.animal_id
    join organizations shelter on shelter.id = coalesce(offer.source_org_id, animal.current_org_id)
    where offer.id = ${offerId}::uuid and offer.offer_type <> 'tag_request'
      and offer.status = any(${openStatuses}::text[]) and offer.transfer_completed_at is null
      and shelter.org_type = any(${shelterExpressOrganizationTypes}::text[])
      and nullif(trim(offer.contact_email), '') is not null
  `;
  if (!offer) return errorResponse("This offer is no longer open for withdrawal.", 409);

  const window = Math.floor(Date.now() / 1000 / emailWindowSeconds);
  const expiresAt = (window + 2) * emailWindowSeconds;
  const confirmationUrl = new URL("/offer-status?withdraw=1", origin);
  confirmationUrl.hash = await createVisitorOfferWithdrawalToken(offerId, expiresAt);
  const { sent } = await sendPlainTextEmail(offer.contact_email, "Confirm withdrawal of your Pack of Five offer", [
    "Open this link and select Confirm withdrawal to close your offer and notify the shelter.",
    confirmationUrl.href,
    "If you did not request this, you can ignore the email. Your offer stays open until you confirm.",
  ].join("\n\n"), `visitor-withdrawal-confirmation/${offerId}/${window}`);
  if (!sent) return errorResponse("The confirmation email could not be sent. Please try again.", 502);
  return NextResponse.json({ sent: true }, { headers });
}

async function confirmWithdrawal(token: unknown, origin: string) {
  const offerId = await verifyVisitorOfferWithdrawalToken(token);
  if (!offerId) return errorResponse("This confirmation link is invalid or expired. Request a new one from your original offer status link.", 404);

  const [changed] = await sql`
    with current_offer as (
      select offer.id, offer.status, shelter.id as shelter_id,
        coalesce(nullif(animal.public_name, ''), nullif(animal.name, ''),
          nullif(animal.temporary_name, ''), 'the animal') as animal_name
      from animal_help_offers offer
      join animals animal on animal.id = offer.animal_id
      join organizations shelter on shelter.id = coalesce(offer.source_org_id, animal.current_org_id)
      where offer.id = ${offerId}::uuid and offer.offer_type <> 'tag_request'
        and offer.status = any(${openStatuses}::text[]) and offer.transfer_completed_at is null
        and shelter.org_type = any(${shelterExpressOrganizationTypes}::text[])
      for update of offer
    ), changed as (
      update animal_help_offers offer set status = 'closed', updated_at = now()
      from current_offer original
      where offer.id = original.id
      returning offer.id, original.status, original.shelter_id, original.animal_name
    ), recorded as (
      insert into shelter_offer_activity (offer_id, org_id, action, previous_status, new_status, note)
      select id, shelter_id, 'status_changed', status, 'closed', 'Withdrawn by visitor'
      from changed
      returning offer_id
    )
    select changed.shelter_id, changed.animal_name from changed
    join recorded on recorded.offer_id = changed.id
  `;
  if (changed) {
    await notifyShelterOfVisitorWithdrawal({
      offerId, origin, shelterId: changed.shelter_id, animalName: changed.animal_name,
    });
  } else {
    const [withdrawn] = await sql`
      select 1 from shelter_offer_activity activity
      join animal_help_offers offer on offer.id = activity.offer_id
      where activity.offer_id = ${offerId}::uuid and offer.status = 'closed'
        and activity.action = 'status_changed' and activity.new_status = 'closed'
        and activity.note = 'Withdrawn by visitor'
    `;
    if (!withdrawn) return errorResponse("This offer is no longer open for withdrawal.", 409);
  }
  return NextResponse.json({ status: "withdrawn_by_visitor" }, { headers });
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  try {
    if (body?.action === "request") return await requestConfirmation(body.token, request.nextUrl.origin);
    if (body?.action === "confirm") return await confirmWithdrawal(body.token, request.nextUrl.origin);
    return errorResponse("Choose a withdrawal action.", 400);
  } catch {
    return errorResponse("Your request could not be completed. Please try again.", 500);
  }
}
