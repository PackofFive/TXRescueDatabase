import { sql } from "./db";
import { sendPlainTextEmail } from "./email";
import { shelterReturnHref, type ShelterReturnAction } from "./shelter-return-links";

export async function notifyShelterReturn(transferId: string, action: ShelterReturnAction, origin: string): Promise<boolean> {
  const toShelter = action !== "confirm";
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
        case when ${toShelter} then transfer.from_org_id else transfer.to_org_id end
      join users account on account.id = membership.user_id
      where handback.transfer_id = ${transferId}::uuid
        and membership.status = 'active' and membership.access_level in ('owner', 'administrator')
        and (not ${toShelter} or membership.shelter_express_access is true)
        and account.status = 'approved' and nullif(trim(account.email), '') is not null
      order by case
        when not ${toShelter} and membership.user_id = handback.requested_by then 0
        when membership.access_level = 'owner' then 1 else 2 end,
        membership.granted_at, membership.user_id
      limit 1
    `;
    if (!recipient?.email) {
      console.warn("No eligible recipient for a shelter return email.");
      return false;
    }

    const link = new URL("/login", origin);
    link.searchParams.set("portal", toShelter ? "shelter" : "organization");
    link.searchParams.set("next", shelterReturnHref(toShelter ? "shelter" : "rescue", transferId));
    const notices = {
      request: {
        subject: "Animal return requested in Shelter Express",
        summary: `${recipient.rescue_name} requested the return of ${recipient.animal_name}.`,
        detail: "Confirm receipt in Shelter Express after the animal arrives.",
      },
      confirm: {
        subject: "Shelter confirmed receipt of a returned animal",
        summary: `${recipient.shelter_name} confirmed receipt of ${recipient.animal_name}.`,
        detail: "The custody return is complete. Your closed rescue case remains available in Rescue Manager.",
      },
      cancel: {
        subject: "Animal return cancelled in Shelter Express",
        summary: `${recipient.rescue_name} cancelled the return request for ${recipient.animal_name}.`,
        detail: "The rescue still has custody. The cancelled request is available in Shelter Returns.",
      },
    };
    const notice = notices[action];
    const { sent } = await sendPlainTextEmail(recipient.email, notice.subject, [
      notice.summary, notice.detail, `Open the private return record:\n${link.href}`,
    ].join("\n\n"));
    if (!sent) console.warn("Shelter return email could not be sent.");
    return sent;
  } catch {
    console.warn("Shelter return email could not be sent.");
    return false;
  }
}
