import { createVisitorOfferStatusToken } from "./auth";
import { sql } from "./db";
import { sendRescueTagDecisionEmail } from "./rescue-tag-email";
import { sendVisitorOfferEmail } from "./visitor-offer-email";

export type ClosedOffer = {
  id: string;
  contact_email: string;
  offer_type: string;
};

export async function notifyClosedOffers({
  offers, shelterId, animalName, origin, decision,
}: {
  offers: ClosedOffer[];
  shelterId: string;
  animalName: string;
  origin: string;
  decision: "listing_resolved" | "placed_with_another_rescue";
}): Promise<number> {
  let failures = 0;
  for (let offset = 0; offset < offers.length; offset += 5) {
    const batch = await Promise.all(offers.slice(offset, offset + 5).map(async (offer) => {
      const input = { to: offer.contact_email, animalName, origin };
      let sent = false;
      try {
        sent = offer.offer_type === "tag_request"
          ? await sendRescueTagDecisionEmail({ ...input, offerId: offer.id, decision })
          : await sendVisitorOfferEmail({
              ...input,
              token: await createVisitorOfferStatusToken(offer.id),
              event: decision === "placed_with_another_rescue" ? "closed_after_transfer" : "listing_resolved",
            });
      } catch {
        // The offer is already closed. Record the failed notice without undoing it.
      }
      if (!sent) {
        try {
          await sql`
            insert into shelter_offer_activity (offer_id, org_id, action, note)
            values (${offer.id}::uuid, ${shelterId}::uuid, 'note_added', 'Automatic closure email could not be sent.')
          `;
        } catch {
          console.error("Could not record automatic offer closure email failure.");
        }
      }
      return sent;
    }));
    failures += batch.filter((sent) => !sent).length;
  }
  return failures;
}
