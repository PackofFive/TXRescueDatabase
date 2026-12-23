import { sql } from "./db";
import { sendPlainTextEmail } from "./email";
import { shelterReturnHref } from "./shelter-return-links";

export async function notifyShelterReturn(transferId: string, action: "request" | "confirm", origin: string): Promise<boolean> {
  const requested = action === "request";
  try {
    const [recipient] = await sql`
      select account.email, shelter.name as shelter_name, rescue.name as rescue_name,
        coalesce(nullif(transfer.animal_snapshot ->> 'publicName', ''),
          nullif(transfer.animal_snapshot ->> 'name', ''),
          nullif(transfer.animal_snapshot ->> 'temporaryName', ''), 'the animal') as animal_name
      from shelter_custody_returns handback
      join animal_transfer_events transfer on transfer.id = handback.transfer_id
      join organizations shelter on shelter.id = transfer.from_org_id
      join organizations rescue on rescue.id = transfer.to_org_id
      join organization_memberships membership on membership.org_id =
        case when ${requested} then transfer.from_org_id else transfer.to_org_id end
      join users account on account.id = membership.user_id
      where handback.transfer_id = ${transferId}::uuid
        and membership.status = 'active' and membership.access_level in ('owner', 'administrator')
        and (not ${requested} or membership.shelter_express_access is true)
        and account.status = 'approved' and nullif(trim(account.email), '') is not null
      order by case
        when not ${requested} and membership.user_id = handback.requested_by then 0
        when membership.access_level = 'owner' then 1 else 2 end,
        membership.granted_at, membership.user_id
      limit 1
    `;
    if (!recipient?.email) {
      console.warn("No eligible recipient for a shelter return email.");
      return false;
    }

    const link = new URL("/login", origin);
    link.searchParams.set("portal", requested ? "shelter" : "organization");
    link.searchParams.set("next", shelterReturnHref(requested ? "shelter" : "rescue", transferId));
    const { sent } = await sendPlainTextEmail(recipient.email,
      requested ? "Animal return requested in Shelter Express" : "Shelter confirmed receipt of a returned animal",
      [
        requested
          ? `${recipient.rescue_name} requested the return of ${recipient.animal_name}.`
          : `${recipient.shelter_name} confirmed receipt of ${recipient.animal_name}.`,
        requested
          ? "Confirm receipt in Shelter Express after the animal arrives."
          : "The custody return is complete. Your closed rescue case remains available in Rescue Manager.",
        `Open the private return record:\n${link.href}`,
      ].join("\n\n"));
    if (!sent) console.warn("Shelter return email could not be sent.");
    return sent;
  } catch {
    console.warn("Shelter return email could not be sent.");
    return false;
  }
}
