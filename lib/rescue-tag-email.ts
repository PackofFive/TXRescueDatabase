import { sendPlainTextEmail } from "./email";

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

export async function sendRescueTagDecisionEmail({ to, animalName, origin, offerId, decision }: {
  to: string;
  animalName: string;
  origin: string;
  offerId: string;
  decision: keyof typeof decisions;
}): Promise<boolean> {
  const requestUrl = new URL("/portal/shelter-tags", origin);
  requestUrl.searchParams.set("request", offerId);
  const { subject, instructions } = decisions[decision];
  const { sent } = await sendPlainTextEmail(to, subject, [
    `Rescue tag request for ${animalName}`,
    instructions,
    `Open the request in Shelter Tags:\n${requestUrl.href}`,
  ].join("\n\n"));
  return sent;
}
