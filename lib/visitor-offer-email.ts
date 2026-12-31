import { sendPlainTextEmail } from "./email";

const statusMessage = {
  closed_after_transfer: "The animal transferred to a rescue, and the shelter closed your offer. Thank you for offering to help.",
  listing_resolved: "The shelter resolved this listing and closed your offer. Thank you for offering to help.",
  received: "Your offer was received and is waiting for the organization to review it.",
  accepted: "The organization is moving forward with your offer. Check the status page for the latest update.",
  declined: "The organization declined your offer. Thank you for offering to help.",
  closed: "The organization closed your offer. Thank you for offering to help.",
  closed_without_completion: "The shelter closed this offer without marking the help complete. Thank you for offering to help.",
  help_completed: "The shelter marked your help as complete. Thank you for helping.",
};

export type VisitorOfferEmailEvent = keyof typeof statusMessage;

export async function sendVisitorOfferEmail({ to, animalName, origin, token, event, handoff, idempotencyKey }: {
  to: string;
  animalName: string;
  origin: string;
  token: string;
  event: VisitorOfferEmailEvent;
  idempotencyKey?: string;
  handoff?: { instructions: string; email: string | null };
}): Promise<boolean> {
  const statusUrl = new URL("/offer-status", origin);
  statusUrl.hash = token;
  const subject = event === "received" ? "Pack of Five received your offer"
    : event === "listing_resolved" ? "Pack of Five listing resolved"
    : event === "closed_after_transfer" ? "Pack of Five offer closed after transfer"
    : event === "closed_without_completion" ? "Pack of Five offer closed without completion"
    : event === "accepted" ? "Pack of Five offer moving forward" : "Pack of Five offer status updated";
  const { sent } = await sendPlainTextEmail(to, subject, [
    `Your offer to help ${animalName}`,
    statusMessage[event],
    ...(event === "accepted" && handoff ? [
      handoff.instructions,
      ...(handoff.email ? [`Shelter email: ${handoff.email}`] : []),
    ] : []),
    `Check your offer status:\n${statusUrl.href}`,
    "Keep this link private. Anyone with it can see the offer status.",
  ].join("\n\n"), idempotencyKey);
  return sent;
}
