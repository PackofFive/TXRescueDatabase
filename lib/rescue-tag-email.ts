import { sendPlainTextEmail } from "./email";
import type { ShelterPickupDetails } from "./shelter-pickup-contact";

const decisions = {
  listing_resolved: {
    subject: "Pack of Five listing resolved",
    instructions: "The shelter resolved this listing and closed your tag request. You can find it in Transfer History.",
  },
  placed_with_another_rescue: {
    subject: "Pack of Five rescue tag closed after placement",
    instructions: "The animal has been placed, and your tag request is closed. You can find it in Transfer History.",
  },
  approved: {
    subject: "Pack of Five rescue tag approved",
    instructions: "The shelter approved your rescue tag. Coordinate pickup with the shelter, then choose Confirm Animal Received only after the animal is physically in your rescue’s care.",
  },
  declined: {
    subject: "Pack of Five rescue tag declined",
    instructions: "The shelter declined your rescue tag request. You can find the request in Transfer History.",
  },
  approval_withdrawn: {
    subject: "Pack of Five rescue tag approval withdrawn",
    instructions: "The shelter withdrew approval and your request is back under review. Check with the shelter before arranging pickup.",
  },
};

export async function sendRescueTagDecisionEmail({ to, animalName, origin, offerId, decision, pickup }: {
  to: string;
  animalName: string;
  origin: string;
  offerId: string;
  decision: keyof typeof decisions;
  pickup?: ShelterPickupDetails;
}): Promise<boolean> {
  const requestUrl = new URL("/portal/shelter-tags", origin);
  requestUrl.searchParams.set("request", offerId);
  const { subject, instructions } = decisions[decision];
  const pickupLines = decision === "approved" && pickup ? [
    pickup.instructions ? `Shelter pickup instructions:\n${pickup.instructions}` : "",
    pickup.bookingUrl ? `Book pickup:\n${pickup.bookingUrl}` : "",
    pickup.email ? `Shelter pickup contact: ${pickup.email}` : "",
    pickup.emailHref ? `Open a prefilled pickup email:\n${pickup.emailHref}` : "",
  ].filter(Boolean) : [];
  const { sent } = await sendPlainTextEmail(to, subject, [
    `Rescue tag request for ${animalName}`,
    instructions,
    ...pickupLines,
    `Open the request in Shelter Tags:\n${requestUrl.href}`,
  ].join("\n\n"));
  return sent;
}
