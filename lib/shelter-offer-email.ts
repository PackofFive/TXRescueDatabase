import { sql } from "./db";
import { sendPlainTextEmail } from "./email";
import { urgentHelpTypes } from "./urgent-help";

export async function notifyShelterOfNewOffer({
  shelterId, animalName, offerId, offerType, origin,
}: {
  shelterId: string;
  animalName: string;
  offerId: string;
  offerType: string;
  origin: string;
}): Promise<void> {
  try {
    const [recipient] = await sql`
      select account.email
      from organization_memberships membership
      join users account on account.id = membership.user_id
      where membership.org_id = ${shelterId}::uuid
        and membership.status = 'active'
        and membership.shelter_express_access is true
        and membership.access_level in ('owner', 'administrator')
        and account.status = 'approved' and nullif(trim(account.email), '') is not null
      order by case when membership.access_level = 'owner' then 0 else 1 end,
        membership.granted_at, membership.user_id
      limit 1
    `;
    if (!recipient?.email) return;
    const offerUrl = new URL("/shelter-express/offers", origin);
    offerUrl.searchParams.set("offerId", offerId);
    const label = offerType === "tag_request" ? "Rescue tag request"
      : urgentHelpTypes.find((option) => option.value === offerType)?.label ?? "Help offer";
    const { sent } = await sendPlainTextEmail(recipient.email, "New urgent animal offer in Shelter Express", [
      `${label} for ${animalName}`,
      `Sign in to review the offer in Shelter Express:\n${offerUrl.href}`,
    ].join("\n\n"));
    if (!sent) console.warn("Shelter offer notification could not be sent.");
  } catch {
    console.warn("Shelter offer notification could not be sent.");
  }
}
