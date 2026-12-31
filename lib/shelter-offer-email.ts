import { sql } from "./db";
import { sendPlainTextEmail } from "./email";
import { urgentHelpTypes } from "./urgent-help";

async function shelterNotificationRecipient(shelterId: string): Promise<string | undefined> {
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
  return recipient?.email;
}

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
    const recipient = await shelterNotificationRecipient(shelterId);
    if (!recipient) return;
    const offerUrl = new URL("/shelter-express/offers", origin);
    offerUrl.searchParams.set("offerId", offerId);
    const label = offerType === "tag_request" ? "Rescue tag request"
      : urgentHelpTypes.find((option) => option.value === offerType)?.label ?? "Help offer";
    const { sent } = await sendPlainTextEmail(recipient, "New urgent animal offer in Shelter Express", [
      `${label} for ${animalName}`,
      `Sign in to review the offer in Shelter Express:\n${offerUrl.href}`,
    ].join("\n\n"));
    if (!sent) console.warn("Shelter offer notification could not be sent.");
  } catch {
    console.warn("Shelter offer notification could not be sent.");
  }
}

export async function notifyShelterOfApprovedTagWithdrawal({
  shelterId, rescueName, animalName, offerId, origin,
}: {
  shelterId: string;
  rescueName: string;
  animalName: string;
  offerId: string;
  origin: string;
}): Promise<void> {
  try {
    const recipient = await shelterNotificationRecipient(shelterId);
    if (!recipient) throw new Error("No eligible Shelter Express notification recipient.");

    const signInUrl = new URL("/login", origin);
    signInUrl.searchParams.set("portal", "shelter");
    signInUrl.searchParams.set("next", `/shelter-express/offers?offerId=${encodeURIComponent(offerId)}`);
    const { sent } = await sendPlainTextEmail(recipient, "Approved rescue tag withdrawn in Shelter Express", [
      `${rescueName} withdrew its approved rescue tag for ${animalName}.`,
      "Review the listing in Shelter Express to coordinate the next placement.",
      `Open the private request in Closed:\n${signInUrl.href}`,
    ].join("\n\n"));
    if (!sent) throw new Error("Shelter withdrawal email could not be sent.");
  } catch {
    console.warn("Shelter withdrawal email could not be sent.");
    try {
      await sql`
        insert into shelter_offer_activity (offer_id, org_id, action, note)
        values (${offerId}::uuid, ${shelterId}::uuid, 'note_added', 'Shelter withdrawal email could not be sent.')
      `;
    } catch {
      console.error("Could not record the failed shelter withdrawal email.");
    }
  }
}

export async function notifyShelterOfTransferReceipt(offerId: string, rescueId: string, origin: string): Promise<void> {
  try {
    const [transfer] = await sql`
      select event.from_org_id,
        coalesce(nullif(event.animal_snapshot ->> 'publicName', ''),
          nullif(event.animal_snapshot ->> 'name', ''),
          nullif(event.animal_snapshot ->> 'temporaryName', ''), 'the animal') as animal_name,
        coalesce(nullif(event.to_organization_name, ''), rescue.name, 'The receiving rescue') as rescue_name
      from animal_transfer_events event
      join organizations rescue on rescue.id = event.to_org_id
      where event.offer_id = ${offerId}::uuid and event.to_org_id = ${rescueId}::uuid
    `;
    if (!transfer) throw new Error("Completed transfer record unavailable.");
    const recipient = await shelterNotificationRecipient(transfer.from_org_id);
    if (!recipient) throw new Error("No eligible Shelter Express notification recipient.");

    const recordPath = `/shelter-express/transfers/${encodeURIComponent(offerId)}`;
    const signInUrl = new URL("/login", origin);
    signInUrl.searchParams.set("portal", "shelter");
    signInUrl.searchParams.set("next", recordPath);
    const { sent } = await sendPlainTextEmail(recipient, "Animal receipt confirmed in Shelter Express", [
      `${transfer.rescue_name} confirmed receipt of ${transfer.animal_name}.`,
      `Open the private custody record in Shelter Express:\n${signInUrl.href}`,
    ].join("\n\n"));
    if (!sent) throw new Error("Shelter receipt email could not be sent.");
  } catch {
    console.warn("Shelter transfer receipt email could not be sent.");
    try {
      await sql`
        insert into shelter_offer_activity (offer_id, org_id, action, note)
        select offer_id, from_org_id, 'note_added', 'Automatic shelter receipt email could not be sent.'
        from animal_transfer_events
        where offer_id = ${offerId}::uuid and to_org_id = ${rescueId}::uuid
      `;
    } catch {
      console.error("Could not record the failed shelter transfer receipt email.");
    }
  }
}

export async function notifyShelterOfVisitorWithdrawal({
  shelterId, animalName, offerId, origin,
}: {
  shelterId: string;
  animalName: string;
  offerId: string;
  origin: string;
}): Promise<void> {
  try {
    const recipient = await shelterNotificationRecipient(shelterId);
    if (!recipient) throw new Error("No eligible Shelter Express notification recipient.");

    const signInUrl = new URL("/login", origin);
    signInUrl.searchParams.set("portal", "shelter");
    signInUrl.searchParams.set("next", `/shelter-express/offers?offerId=${encodeURIComponent(offerId)}`);
    const { sent } = await sendPlainTextEmail(recipient, "Visitor help offer withdrawn in Shelter Express", [
      `A visitor withdrew their offer to help ${animalName}.`,
      `Open the private offer in Closed:\n${signInUrl.href}`,
    ].join("\n\n"), `visitor-offer-withdrawn/${offerId}`);
    if (!sent) throw new Error("Shelter withdrawal email could not be sent.");
  } catch {
    console.warn("Shelter withdrawal email could not be sent.");
    try {
      await sql`
        insert into shelter_offer_activity (offer_id, org_id, action, note)
        values (${offerId}::uuid, ${shelterId}::uuid, 'note_added', 'Shelter withdrawal email could not be sent.')
      `;
    } catch {
      console.error("Could not record the failed shelter withdrawal email.");
    }
  }
}
