import { createVisitorOfferStatusToken } from "./auth";
import { sql } from "./db";
import { sendVisitorOfferEmail, type VisitorOfferEmailEvent } from "./visitor-offer-email";

export type VisitorDecisionEmail = {
  decisionId: string;
  state: "sending" | "sent" | "failed";
  canRetry: boolean;
};

type DecisionPayload = {
  to: string;
  origin: string;
  animalName: string;
  event: VisitorOfferEmailEvent;
  handoff?: { instructions: string; email: string | null };
};

type Delivery = {
  decision_id: string;
  attempted_at: string;
  payload: DecisionPayload;
};

export async function deliverVisitorDecisionEmail(offerId: string, delivery: Delivery): Promise<VisitorDecisionEmail> {
  let sent = false;
  try {
    sent = await sendVisitorOfferEmail({
      ...delivery.payload,
      token: await createVisitorOfferStatusToken(offerId),
      idempotencyKey: `shelter-visitor-decision/${delivery.decision_id}`,
    });
  } catch {
    // Leave the offer decision in place if signing or sending fails.
  }
  const [saved] = await sql`
    update shelter_visitor_decision_email
    set state = ${sent ? "sent" : "failed"}
    where decision_id = ${delivery.decision_id}::uuid and attempted_at = ${delivery.attempted_at}::timestamptz
    returning state, state = 'failed' and created_at > now() - interval '23 hours' as can_retry
  `;
  return {
    decisionId: delivery.decision_id,
    state: saved?.state ?? "sending",
    canRetry: saved?.can_retry === true,
  };
}

export async function retryVisitorDecisionEmail(orgId: string, offerId: string, decisionId: string): Promise<VisitorDecisionEmail | null> {
  const [delivery] = await sql`
    with current_decision as (
      select current_email.decision_id
      from shelter_current_visitor_decision_email current_email
      join animal_help_offers offer on offer.id = current_email.offer_id
      join shelter_offer_activity activity on activity.id = current_email.decision_id
      where offer.id = ${offerId}::uuid and current_email.org_id = ${orgId}::uuid
        and current_email.decision_id = ${decisionId}::uuid and current_email.can_retry
        and offer.status = activity.new_status
        and offer.transfer_completed_at is null
      for update of offer
    )
    update shelter_visitor_decision_email delivery
    set state = 'sending', attempted_at = clock_timestamp()
    from current_decision
    where delivery.decision_id = current_decision.decision_id
      and delivery.created_at > now() - interval '23 hours'
      and (delivery.state = 'failed' or (
        delivery.state = 'sending' and delivery.attempted_at <= now() - interval '2 minutes'
      ))
    returning delivery.decision_id, delivery.payload, delivery.attempted_at::text
  `;
  if (delivery) return deliverVisitorDecisionEmail(offerId, delivery as Delivery);

  const [current] = await sql`
    select state, can_retry from shelter_current_visitor_decision_email
    where offer_id = ${offerId}::uuid and org_id = ${orgId}::uuid and decision_id = ${decisionId}::uuid
  `;
  return current ? { decisionId, state: current.state, canRetry: current.can_retry } : null;
}
