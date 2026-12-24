import { NextRequest, NextResponse } from "next/server";
import {
  AuthError,
  getSession,
  hashPassword,
  requireEffectiveOrg,
} from "@/lib/auth";
import { sql } from "@/lib/db";
import { sendOrganizationTeamInviteEmail, sendClaimCaseEmail } from "@/lib/email";
import { getRequestContext } from "@cloudflare/next-on-pages";
import { findOrganizationForEmail, OrganizationMembershipConflictError } from "@/lib/organization-membership";
import { validPickupBookingUrl, validPickupEmail } from "@/lib/shelter-pickup-contact";
import { isShelterExpressOrganization } from "@/lib/organization-types";

export const runtime = "edge";
export const dynamic = "force-dynamic";

type LogoBucket = {
  put: (key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }) => Promise<unknown>;
  delete: (key: string) => Promise<void>;
};
type Env = { MEDICAL_FILES: LogoBucket };
const LOGO_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_LOGO_SIZE = 2 * 1024 * 1024;

function createInviteToken() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

function normalizeEmail(value: unknown) {
  return String(value ?? "").trim().toLowerCase();
}

function csvCell(value: unknown) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

async function resolveAccess(
  session: Awaited<ReturnType<typeof requireEffectiveOrg>>["session"],
  orgId: string
) {
  if (session.role === "admin") {
    return {
      level: "platform_admin",
      canEditOrganizationProfile: true,
      canManageOrganizationAccess: true,
    };
  }

  const membershipRows = await sql`
    select access_level
    from organization_memberships
    where org_id = ${orgId}::uuid
      and user_id = ${session.id}::uuid
      and status = 'active'
    limit 1
  `;

  const level = membershipRows[0]?.access_level
    ? String(membershipRows[0].access_level)
    : null;

  return {
    level,
    canEditOrganizationProfile:
      level === "owner" || level === "administrator",
    canManageOrganizationAccess: level === "owner",
  };
}

export async function GET(request: NextRequest) {
  try {
    const inviteToken = request.nextUrl.searchParams.get("inviteToken")?.trim() ?? "";
    if (inviteToken) {
      if (!/^[a-f0-9]{64}$/i.test(inviteToken)) {
        return NextResponse.json({ error: "This invitation link is invalid." }, { status: 400 });
      }
      const tokenHash = await hashToken(inviteToken);
      const inviteRows = await sql`
        select invite.email, invite.access_level, invite.shelter_express_access,
               invite.status, invite.expires_at, organization.name as organization_name,
               organization.org_type,
               exists(select 1 from users account where lower(account.email) = lower(invite.email)) as account_exists
        from organization_access_invites invite
        join organizations organization on organization.id = invite.org_id
        where invite.token_hash = ${tokenHash}
        limit 1
      `;
      const invite = inviteRows[0];
      if (!invite || invite.status !== "sent" || new Date(String(invite.expires_at)).getTime() <= Date.now()) {
        return NextResponse.json({ error: "This invitation is invalid or has expired." }, { status: 404 });
      }
      const invitationIsShelter = isShelterExpressOrganization(invite.org_type);
      const portalAccessLabel = invitationIsShelter
        ? (invite.shelter_express_access === true ? "Shelter Express" : "organization team membership (Shelter Express not included)")
        : "Rescue Manager";
      return NextResponse.json({
        invite: {
          email: invite.email,
          accessLevel: invite.access_level,
          shelterExpressAccess: invite.shelter_express_access === true,
          organizationName: invite.organization_name,
          expiresAt: invite.expires_at,
          accountExists: invite.account_exists === true,
          portalAccessLabel,
        },
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const { session, orgId } = await requireEffectiveOrg();

    const access = await resolveAccess(session, orgId);

    if (request.nextUrl.searchParams.get("team") === "true") {
      if (!access.canManageOrganizationAccess) {
        throw new AuthError(
          "Organization Owner access is required to manage team access.",
          403
        );
      }

      const organizationTypeRows=await sql`select org_type from organizations where id=${orgId}::uuid limit 1`;
      const shelterExpressOrganization=isShelterExpressOrganization(organizationTypeRows[0]?.org_type);

      if (request.nextUrl.searchParams.get("format") === "csv") {
        const historyRows = await sql`
          select entry.created_at, entry.action, entry.previous_access_level,
                 entry.new_access_level, affected.email as affected_email,
                 actor.email as actor_email, entry.reason
          from organization_access_audit entry
          left join users affected on affected.id = entry.affected_user_id
          left join users actor on actor.id = entry.actor_user_id
          where entry.org_id = ${orgId}::uuid
          order by entry.created_at desc
        `;
        const header = ["Date", "Action", "Affected account", "Changed by", "Previous access", "New access", "Reason"];
        const csv = [
          header.map(csvCell).join(","),
          ...historyRows.map((entry) => [
            entry.created_at,
            entry.action,
            entry.affected_email,
            entry.actor_email,
            entry.previous_access_level,
            entry.new_access_level,
            entry.reason,
          ].map(csvCell).join(",")),
        ].join("\n");
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="pack-of-five-access-history-${new Date().toISOString().slice(0, 10)}.csv"`,
            "Cache-Control": "no-store",
          },
        });
      }

      if (request.nextUrl.searchParams.get("format") === "invites-csv") {
        const invitationRows = await sql`
          select invite.created_at, invite.email, invite.access_level,
                 invite.shelter_express_access, invite.status, invite.expires_at,
                 invite.accepted_at, invite.cancelled_at, inviter.email as invited_by_email
          from organization_access_invites invite
          join users inviter on inviter.id = invite.invited_by
          where invite.org_id = ${orgId}::uuid
          order by invite.created_at desc
        `;
        const header = ["Created", "Invited email", "Access level", "Shelter Express", "Status", "Expires", "Accepted", "Cancelled", "Invited by"];
        const csv = [
          header.map(csvCell).join(","),
          ...invitationRows.map((invite) => [
            invite.created_at,
            invite.email,
            invite.access_level,
            invite.shelter_express_access === true ? "Yes" : "No",
            invite.status,
            invite.expires_at,
            invite.accepted_at,
            invite.cancelled_at,
            invite.invited_by_email,
          ].map(csvCell).join(",")),
        ].join("\n");
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="pack-of-five-invitation-history-${new Date().toISOString().slice(0, 10)}.csv"`,
            "Cache-Control": "no-store",
          },
        });
      }

      if (request.nextUrl.searchParams.get("format") === "team-csv") {
        const rosterRows = await sql`
          select account.email, membership.access_level, membership.status,
                 membership.shelter_express_access, membership.granted_at,
                 membership.suspended_at, membership.removed_at, membership.updated_at
          from organization_memberships membership
          join users account on account.id = membership.user_id
          where membership.org_id = ${orgId}::uuid
          order by lower(account.email), membership.updated_at desc
        `;
        const header = ["Email", "Access level", "Status", "Shelter Express", "Granted", "Suspended", "Removed", "Last updated"];
        const csv = [
          header.map(csvCell).join(","),
          ...rosterRows.map((member) => [
            member.email,
            member.access_level,
            member.status,
            member.shelter_express_access === true ? "Yes" : "No",
            member.granted_at,
            member.suspended_at,
            member.removed_at,
            member.updated_at,
          ].map(csvCell).join(",")),
        ].join("\n");
        return new NextResponse(csv, {
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="pack-of-five-team-roster-${new Date().toISOString().slice(0, 10)}.csv"`,
            "Cache-Control": "no-store",
          },
        });
      }

      const members = await sql`
        select
          membership.id,
          membership.user_id,
          membership.access_level,
          membership.status,
          membership.granted_at,
          membership.updated_at,
          membership.suspended_at,
          membership.removed_at,
          membership.shelter_express_access,
          account.email
        from organization_memberships membership
        join users account on account.id = membership.user_id
        where membership.org_id = ${orgId}::uuid
        order by
          case membership.status when 'active' then 0 else 1 end,
          case membership.access_level
            when 'owner' then 0
            when 'administrator' then 1
            when 'contributor' then 2
            else 3
          end,
          lower(account.email)
      `;

      const audit = await sql`
        select
          entry.id,
          entry.action,
          entry.previous_access_level,
          entry.new_access_level,
          entry.reason,
          entry.created_at,
          affected.email as affected_email,
          actor.email as actor_email
        from organization_access_audit entry
        left join users affected on affected.id = entry.affected_user_id
        left join users actor on actor.id = entry.actor_user_id
        where entry.org_id = ${orgId}::uuid
        order by entry.created_at desc
        limit 50
      `;

      await sql`
        update organization_access_invites
        set status = 'expired', updated_at = now()
        where org_id = ${orgId}::uuid
          and status = 'sent'
          and expires_at <= now()
      `;

      const invites = await sql`
        select
          invite.id,
          invite.email,
          invite.access_level,
          invite.shelter_express_access,
          invite.status,
          invite.expires_at,
          invite.accepted_at,
          invite.cancelled_at,
          invite.created_at,
          inviter.email as invited_by_email
        from organization_access_invites invite
        join users inviter on inviter.id = invite.invited_by
        where invite.org_id = ${orgId}::uuid
        order by invite.created_at desc
        limit 100
      `;

      return NextResponse.json(
        { access, members, audit, invites, shelterExpressOrganization },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const rows = await sql`
      select
        id,
        name,
        org_type,
        species,
        focus,
        specialty,
        c3_status,
        city,
        county,
        state,
        service_area,
        region,
        statewide,
        intake_status,
        intake_restrictions,
        intake_form_url,
        website,
        social_media,
        public_email,
        public_phone,
        shelter_pickup_email,
        shelter_pickup_booking_url,
        shelter_pickup_instructions,
        resource_status,
        last_verified,
        updated_at
        ,logo_storage_key is not null as has_logo
        ,logo_updated_at
        ,(
          select row_to_json(review_row)
          from (
            select id, status, reason, response_due_at, created_at
            from organization_lifecycle_reviews
            where org_id = organizations.id
              and review_type = 'owner_requested_closure'
            order by created_at desc limit 1
          ) review_row
        ) as closure_request
      from organizations
      where id = ${orgId}::uuid
      limit 1
    `;

    if (!rows[0]) {
      return NextResponse.json(
        { error: "Organization profile not found." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        organization: rows[0],
        access,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }

    console.error("GET /api/org-profile failed:", error);

    return NextResponse.json(
      { error: "Couldn't load the organization profile." },
      { status: 500 }
    );
  }
}

async function uploadOrganizationLogo(request: NextRequest) {
  try {
    const { session, orgId } = await requireEffectiveOrg();
    const access = await resolveAccess(session, orgId);
    if (!access.canEditOrganizationProfile) throw new AuthError("Owner or Administrator access is required to change the organization logo.", 403);

    const formData = await request.formData();
    const file = formData.get("logo");
    if (!(file instanceof File)) return NextResponse.json({ error: "Choose a logo image." }, { status: 400 });
    if (!LOGO_TYPES.has(file.type)) return NextResponse.json({ error: "Use a JPG, PNG, or WebP image." }, { status: 400 });
    if (file.size <= 0 || file.size > MAX_LOGO_SIZE) return NextResponse.json({ error: "The logo must be smaller than 2 MB." }, { status: 400 });

    const env = getRequestContext().env as unknown as Env;
    if (!env.MEDICAL_FILES) return NextResponse.json({ error: "Secure file storage is not configured." }, { status: 503 });
    const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const storageKey = `organization-logos/${orgId}/${crypto.randomUUID()}.${extension}`;
    const previous = await sql`select logo_storage_key from organizations where id = ${orgId}::uuid limit 1`;

    await env.MEDICAL_FILES.put(storageKey, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
    await sql`
      update organizations set logo_storage_key = ${storageKey}, logo_content_type = ${file.type}, logo_updated_at = now(), updated_at = now()
      where id = ${orgId}::uuid
    `;
    const previousKey = previous[0]?.logo_storage_key ? String(previous[0].logo_storage_key) : "";
    if (previousKey && previousKey !== storageKey) await env.MEDICAL_FILES.delete(previousKey).catch(() => undefined);

    return NextResponse.json({ ok: true, logoUrl: `/api/orgs?logo=${encodeURIComponent(orgId)}&v=${Date.now()}` });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("PUT /api/org-profile logo failed:", error);
    return NextResponse.json({ error: "The organization logo could not be uploaded." }, { status: 500 });
  }
}

export async function DELETE() {
  try {
    const { session, orgId } = await requireEffectiveOrg();
    const access = await resolveAccess(session, orgId);
    if (!access.canEditOrganizationProfile) throw new AuthError("Owner or Administrator access is required to remove the organization logo.", 403);

    const rows = await sql`select logo_storage_key from organizations where id = ${orgId}::uuid limit 1`;
    const storageKey = rows[0]?.logo_storage_key ? String(rows[0].logo_storage_key) : "";
    await sql`
      update organizations set logo_storage_key = null, logo_content_type = null, logo_updated_at = now(), updated_at = now()
      where id = ${orgId}::uuid
    `;
    if (storageKey) {
      const env = getRequestContext().env as unknown as Env;
      await env.MEDICAL_FILES?.delete(storageKey).catch(() => undefined);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error("DELETE /api/org-profile logo failed:", error);
    return NextResponse.json({ error: "The organization logo could not be removed." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  if (request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) {
    return uploadOrganizationLogo(request);
  }
  try {
    const { session, orgId } = await requireEffectiveOrg();
    const access = await resolveAccess(session, orgId);

    const body = await request.json().catch(() => null);

    if (body?.action === "save_shelter_pickup") {
      if (!access.canEditOrganizationProfile) {
        throw new AuthError("An organization owner or administrator must update pickup details.", 403);
      }
      const [organization] = await sql`select org_type from organizations where id = ${orgId}::uuid and archived_at is null`;
      if (!isShelterExpressOrganization(organization?.org_type)) {
        throw new AuthError("Shelter Express access is required.", 403);
      }
      if ([body.email, body.bookingUrl, body.instructions].some((value) => typeof value !== "string")) {
        return NextResponse.json({ error: "Enter valid pickup contact details." }, { status: 400 });
      }
      const email = body.email.trim();
      const bookingUrl = body.bookingUrl.trim();
      const instructions = body.instructions.trim();
      if (email && (email.length > 254 || !validPickupEmail(email))) {
        return NextResponse.json({ error: "Enter a valid pickup email address." }, { status: 400 });
      }
      if (bookingUrl && (bookingUrl.length > 2048 || !validPickupBookingUrl(bookingUrl))) {
        return NextResponse.json({ error: "Enter a valid HTTPS booking link." }, { status: 400 });
      }
      if (instructions.length > 1000) {
        return NextResponse.json({ error: "Keep pickup instructions to 1,000 characters." }, { status: 400 });
      }
      await sql`
        update organizations set shelter_pickup_email = ${email || null},
          shelter_pickup_booking_url = ${bookingUrl || null}, shelter_pickup_instructions = ${instructions || null}
        where id = ${orgId}::uuid and archived_at is null
      `;
      return NextResponse.json({ ok: true });
    }

    if (body?.action === "request_closure") {
      if (access.level !== "owner") throw new AuthError("Only the Organization Owner may request closure.", 403);
      const reason = typeof body?.reason === "string" ? body.reason.trim().slice(0, 3000) : "";
      if (reason.length < 20 || body?.confirmation !== "CLOSE MY ORGANIZATION") {
        return NextResponse.json({ error: "Explain the closure and type CLOSE MY ORGANIZATION exactly." }, { status: 400 });
      }
      const existing = await sql`select id from organization_lifecycle_reviews where org_id=${orgId}::uuid and status in ('waiting_owner','ready_decision') limit 1`;
      if (existing[0]) return NextResponse.json({ error: "This organization already has an open closure or dormancy review." }, { status: 409 });
      const orgRows = await sql`select name from organizations where id=${orgId}::uuid limit 1`;
      const rows = await sql`
        insert into organization_lifecycle_reviews (org_id,review_type,status,reason,owner_email,owner_contacted_at,owner_response_received_at,response_due_at,initiated_by)
        values (${orgId}::uuid,'owner_requested_closure','ready_decision',${reason},${session.email},now(),now(),now()+interval '7 days',${session.id}::uuid)
        returning id,response_due_at
      `;
      const reference=String(rows[0].id);
      const due=new Date(String(rows[0].response_due_at)).toLocaleDateString("en-US");
      const subject=`Closure request received — ${String(orgRows[0]?.name??"your organization")}`;
      const message=`Pack of Five received your request to close and archive this organization listing.\n\nReference: ${reference}\nReview date: ${due}\nReason recorded: ${reason}\n\nThe listing remains active during the review period. Historical records will be preserved if the request is approved. Contact Pack of Five promptly if you did not make this request.`;
      const delivery=await sendClaimCaseEmail(session.email,subject,message);
      await sql`update organization_lifecycle_reviews set opening_email_status=${delivery.sent?"sent":"failed"},updated_at=now() where id=${reference}`;
      return NextResponse.json({ok:true,reference,message:delivery.sent?"Closure request submitted. A receipt was emailed to you.":"Closure request submitted. Email delivery is pending."});
    }

    if (!access.canManageOrganizationAccess) {
      throw new AuthError(
        "Organization Owner access is required to invite team members.",
        403
      );
    }

    const email = normalizeEmail(body?.email);
    const accessLevel = String(body?.accessLevel ?? "").trim();
    const shelterExpressAccess = body?.shelterExpressAccess === true;

    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      return NextResponse.json(
        { error: "Enter a valid email address." },
        { status: 400 }
      );
    }

    if (!["administrator", "contributor", "viewer"].includes(accessLevel)) {
      return NextResponse.json(
        { error: "Choose Administrator, Contributor, or Viewer access." },
        { status: 400 }
      );
    }

    const existingMembers = await sql`
      select membership.id
      from organization_memberships membership
      join users account on account.id = membership.user_id
      where membership.org_id = ${orgId}::uuid
        and lower(account.email) = ${email}
        and membership.status in ('active', 'invited')
      limit 1
    `;

    if (existingMembers[0]) {
      return NextResponse.json(
        { error: "This person already has active or pending organization access." },
        { status: 409 }
      );
    }

    const otherOrganization = await findOrganizationForEmail(email, orgId);
    if (otherOrganization) {
      return NextResponse.json(
        { error: `This login is already connected to ${otherOrganization}. Each login may manage only one organization.` },
        { status: 409 }
      );
    }

    await sql`
      update organization_access_invites
      set status = 'expired', updated_at = now()
      where org_id = ${orgId}::uuid
        and lower(email) = ${email}
        and status = 'sent'
        and expires_at <= now()
    `;

    const activeInvites = await sql`
      select id
      from organization_access_invites
      where org_id = ${orgId}::uuid
        and lower(email) = ${email}
        and status = 'sent'
      limit 1
    `;

    if (activeInvites[0]) {
      return NextResponse.json(
        { error: "An active invitation already exists. Use Resend Invitation instead." },
        { status: 409 }
      );
    }

    const token = createInviteToken();
    const tokenHash = await hashToken(token);
    const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);

    const organizations = await sql`
      select name, org_type from organizations where id = ${orgId}::uuid limit 1
    `;
    const organizationName = String(organizations[0]?.name ?? "Your rescue organization");
    const shelterOrganization = isShelterExpressOrganization(organizations[0]?.org_type);
    if (shelterExpressAccess && !shelterOrganization) {
      return NextResponse.json(
        { error: "Shelter Express access can only be included in invitations from a shelter organization." },
        { status: 400 }
      );
    }
    const portalAccessLabel = shelterOrganization
      ? (shelterExpressAccess ? "Shelter Express" : "organization team membership (Shelter Express not included)")
      : "Rescue Manager";

    const rows = await sql`
      insert into organization_access_invites (
        org_id, email, access_level, shelter_express_access, token_hash, status,
        invited_by, expires_at
      ) values (
        ${orgId}::uuid, ${email}, ${accessLevel}, ${shelterExpressAccess}, ${tokenHash}, 'sent',
        ${session.id}::uuid, ${expiresAt.toISOString()}::timestamptz
      )
      returning id, email, access_level, shelter_express_access, status, expires_at, created_at
    `;

    try {
      const inviteUrl = `${request.nextUrl.origin}/accept-organization-invite?token=${token}`;
      await sendOrganizationTeamInviteEmail(
        email,
        organizationName,
        accessLevel.replaceAll("_", " "),
        portalAccessLabel,
        inviteUrl,
        expiresAt
      );
    } catch (emailError) {
      await sql`
        update organization_access_invites
        set status = 'cancelled', cancelled_at = now(), updated_at = now()
        where id = ${String(rows[0].id)}::uuid
      `;
      throw emailError;
    }

    const invitedAccounts = await sql`
      select id from users where lower(email) = ${email} limit 1
    `;

    await sql`
      insert into organization_access_audit (
        org_id, affected_user_id, actor_user_id, action,
        previous_access_level, new_access_level, reason
      ) values (
        ${orgId}::uuid,
        ${invitedAccounts[0]?.id ? String(invitedAccounts[0].id) : null}::uuid,
        ${session.id}::uuid,
        'invitation_sent',
        null,
        ${accessLevel},
        ${`Invitation sent to ${email}`}
      )
    `;

    return NextResponse.json({ invite: rows[0] }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof OrganizationMembershipConflictError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("POST /api/org-profile failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Couldn't send the team invitation." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { session, orgId } = await requireEffectiveOrg();
    const access = await resolveAccess(session, orgId);

    if (!access.canManageOrganizationAccess) {
      throw new AuthError(
        "Organization Owner access is required to manage team access.",
        403
      );
    }

    const body = await request.json().catch(() => null);
    const action = String(body?.action ?? "").trim();
    const inviteId = String(body?.inviteId ?? "").trim();

    if (action === "change_shelter_express") {
      const organizationTypeRows=await sql`select org_type from organizations where id=${orgId}::uuid limit 1`;
      if(!organizationTypeRows[0]||!isShelterExpressOrganization(organizationTypeRows[0].org_type)){
        throw new AuthError("Shelter Express access can only be assigned within a shelter organization.",403);
      }
      const membershipId = String(body?.membershipId ?? "").trim();
      const enabled = body?.enabled === true;

      if (!membershipId) {
        return NextResponse.json({ error: "Choose a team member." }, { status: 400 });
      }

      const targetRows = await sql`
        select membership.id, membership.user_id, membership.access_level, membership.shelter_express_access,
               account.email
        from organization_memberships membership
        join users account on account.id = membership.user_id
        where membership.id = ${membershipId}::uuid
          and membership.org_id = ${orgId}::uuid
          and membership.status = 'active'
        limit 1
      `;
      const target = targetRows[0];

      if (!target) {
        return NextResponse.json({ error: "Active team member not found." }, { status: 404 });
      }

      if (String(target.access_level) === "owner" && !enabled) {
        return NextResponse.json(
          { error: "The shelter owner must retain Shelter Express access. Transfer ownership before removing this access." },
          { status: 409 }
        );
      }

      await sql`
        update organization_memberships
        set shelter_express_access = ${enabled}, updated_at = now()
        where id = ${membershipId}::uuid and org_id = ${orgId}::uuid
      `;

      await sql`
        insert into organization_access_audit (
          org_id, membership_id, affected_user_id, actor_user_id,
          action, reason
        ) values (
          ${orgId}::uuid, ${membershipId}::uuid, ${String(target.user_id)}::uuid,
          ${session.id}::uuid, 'shelter_express_access_changed',
          ${enabled ? "Shelter Express access granted" : "Shelter Express access removed"}
        )
      `;

      const organizationRows = await sql`
        select name from organizations where id = ${orgId}::uuid limit 1
      `;
      const organizationName = String(organizationRows[0]?.name ?? "your shelter");
      await sendClaimCaseEmail(
        String(target.email),
        `Shelter Express access ${enabled ? "granted" : "removed"} — ${organizationName}`,
        enabled
          ? `You can now use Shelter Express for ${organizationName}. Your organization role remains ${String(target.access_level).replaceAll("_", " ")}.\n\nIf you were not expecting this change, contact the Organization Owner or Pack of Five.`
          : `Your Shelter Express workspace access for ${organizationName} was removed. Your organization team membership and role remain unchanged.\n\nIf you were not expecting this change, contact the Organization Owner or Pack of Five.`
      );

      return NextResponse.json({ result: { ok: true, shelterExpressAccess: enabled } });
    }

    if (["cancel_invite", "resend_invite", "change_invite_shelter_express", "change_invite_level"].includes(action)) {
      if (!inviteId) {
        return NextResponse.json({ error: "Choose an invitation." }, { status: 400 });
      }

      const inviteRows = await sql`
        select invite.*, organization.name as organization_name, organization.org_type
        from organization_access_invites invite
        join organizations organization on organization.id = invite.org_id
        where invite.id = ${inviteId}::uuid
          and invite.org_id = ${orgId}::uuid
        limit 1
      `;
      const invite = inviteRows[0];
      if (!invite) return NextResponse.json({ error: "Invitation not found." }, { status: 404 });
      if (invite.status === "accepted") return NextResponse.json({ error: "An accepted invitation cannot be changed." }, { status: 409 });

      if (action === "change_invite_level") {
        if (invite.status !== "sent") {
          return NextResponse.json({ error: "Only a pending invitation can be changed." }, { status: 409 });
        }
        const requestedLevel = String(body?.newAccessLevel ?? "").trim();
        if (!["administrator", "contributor", "viewer"].includes(requestedLevel)) {
          return NextResponse.json({ error: "Choose Administrator, Contributor, or Viewer access." }, { status: 400 });
        }
        await sql`
          update organization_access_invites
          set access_level = ${requestedLevel}, updated_at = now()
          where id = ${inviteId}::uuid and org_id = ${orgId}::uuid
        `;
        await sql`
          insert into organization_access_audit (org_id, actor_user_id, action, previous_access_level, new_access_level, reason)
          values (${orgId}::uuid, ${session.id}::uuid, 'invitation_access_changed', ${String(invite.access_level)}, ${requestedLevel}, ${`Invitation access changed for ${String(invite.email)}`})
        `;
        return NextResponse.json({ result: { ok: true, accessLevel: requestedLevel } });
      }

      if (action === "change_invite_shelter_express") {
        if (invite.status !== "sent") {
          return NextResponse.json({ error: "Only a pending invitation can be changed." }, { status: 409 });
        }
        const organizationTypeRows = await sql`select org_type from organizations where id = ${orgId}::uuid limit 1`;
        if (!organizationTypeRows[0] || !isShelterExpressOrganization(organizationTypeRows[0].org_type)) {
          throw new AuthError("Shelter Express access can only be assigned within a shelter organization.", 403);
        }
        const enabled = body?.enabled === true;
        await sql`
          update organization_access_invites
          set shelter_express_access = ${enabled}, updated_at = now()
          where id = ${inviteId}::uuid and org_id = ${orgId}::uuid
        `;
        await sql`
          insert into organization_access_audit (org_id, actor_user_id, action, new_access_level, reason)
          values (${orgId}::uuid, ${session.id}::uuid, 'invitation_shelter_express_changed', ${String(invite.access_level)}, ${`Shelter Express access ${enabled ? "added to" : "removed from"} invitation for ${String(invite.email)}`})
        `;
        return NextResponse.json({ result: { ok: true, shelterExpressAccess: enabled } });
      }

      if (action === "cancel_invite") {
        await sql`
          update organization_access_invites
          set status = 'cancelled', cancelled_at = now(), updated_at = now()
          where id = ${inviteId}::uuid
        `;
        await sql`
          insert into organization_access_audit (org_id, actor_user_id, action, new_access_level, reason)
          values (${orgId}::uuid, ${session.id}::uuid, 'invitation_cancelled', ${String(invite.access_level)}, ${`Invitation cancelled for ${String(invite.email)}`})
        `;
        await sendClaimCaseEmail(
          String(invite.email),
          `Invitation cancelled — ${String(invite.organization_name)}`,
          `The pending invitation to join ${String(invite.organization_name)} on Pack of Five was cancelled by the Organization Owner. The invitation link can no longer be used, and no organization access was created from it.\n\nIf you believe this was a mistake, contact the organization and ask its owner to send a new invitation.`
        );
        return NextResponse.json({ result: { ok: true } });
      }

      const lastInvitationUpdate = new Date(String(invite.updated_at ?? invite.created_at)).getTime();
      const resendWaitMs = 60_000 - (Date.now() - lastInvitationUpdate);
      if (resendWaitMs > 0) {
        return NextResponse.json(
          { error: `Please wait ${Math.ceil(resendWaitMs / 1000)} seconds before resending this invitation.` },
          { status: 429 }
        );
      }

      const token = createInviteToken();
      const tokenHash = await hashToken(token);
      const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000);
      const inviteUrl = `${request.nextUrl.origin}/accept-organization-invite?token=${token}`;
      const portalAccessLabel = isShelterExpressOrganization(invite.org_type)
        ? (invite.shelter_express_access === true ? "Shelter Express" : "organization team membership (Shelter Express not included)")
        : "Rescue Manager";
      await sendOrganizationTeamInviteEmail(String(invite.email), String(invite.organization_name), String(invite.access_level).replaceAll("_", " "), portalAccessLabel, inviteUrl, expiresAt);
      await sql`
        update organization_access_invites
        set token_hash = ${tokenHash}, status = 'sent', expires_at = ${expiresAt.toISOString()}::timestamptz,
            cancelled_at = null, updated_at = now()
        where id = ${inviteId}::uuid
      `;
      await sql`
        insert into organization_access_audit (org_id, actor_user_id, action, new_access_level, reason)
        values (${orgId}::uuid, ${session.id}::uuid, 'invitation_resent', ${String(invite.access_level)}, ${`Invitation resent to ${String(invite.email)}`})
      `;
      return NextResponse.json({ result: { ok: true } });
    }

    const membershipId = String(body?.membershipId ?? "").trim();
    const newAccessLevel = body?.newAccessLevel
      ? String(body.newAccessLevel).trim()
      : null;
    const reason = body?.reason ? String(body.reason).trim() : null;
    let ownershipTargetEmail: string | null = null;

    if (!membershipId) {
      return NextResponse.json(
        { error: "Choose a team member." },
        { status: 400 }
      );
    }

    if (!["change_level", "suspend", "restore", "remove", "transfer_ownership"].includes(action)) {
      return NextResponse.json(
        { error: "Choose a valid access action." },
        { status: 400 }
      );
    }

    if (["suspend", "remove", "transfer_ownership"].includes(action) && !reason) {
      return NextResponse.json(
        { error: "A reason is required for this security-sensitive action." },
        { status: 400 }
      );
    }

    if (action === "transfer_ownership") {
      const confirmationEmail = normalizeEmail(body?.confirmationEmail);
      const targetEmailRows = await sql`
        select lower(account.email) as email
        from organization_memberships membership
        join users account on account.id = membership.user_id
        where membership.id = ${membershipId}::uuid
          and membership.org_id = ${orgId}::uuid
          and membership.status = 'active'
        limit 1
      `;
      if (!targetEmailRows[0]) {
        return NextResponse.json({ error: "The selected new owner is not an active team member." }, { status: 404 });
      }
      if (!confirmationEmail || confirmationEmail !== String(targetEmailRows[0].email)) {
        return NextResponse.json(
          { error: "Type the new owner's email exactly to confirm the ownership transfer." },
          { status: 400 }
        );
      }
      ownershipTargetEmail = String(targetEmailRows[0].email);
    }

    const affectedMemberRows = await sql`
      select account.email, membership.access_level, membership.status
      from organization_memberships membership
      join users account on account.id = membership.user_id
      where membership.id = ${membershipId}::uuid
        and membership.org_id = ${orgId}::uuid
      limit 1
    `;
    const affectedMember = affectedMemberRows[0] ?? null;

    const rows = await sql`
      select pof_manage_organization_access(
        ${orgId}::uuid,
        ${session.id}::uuid,
        ${membershipId}::uuid,
        ${action},
        ${newAccessLevel},
        ${reason}
      ) as result
    `;

    if (action === "transfer_ownership") {
      const organizationTypeRows = await sql`
        select org_type from organizations where id = ${orgId}::uuid limit 1
      `;
      if (organizationTypeRows[0] && isShelterExpressOrganization(organizationTypeRows[0].org_type)) {
        const newOwnerRows = await sql`
          update organization_memberships
          set shelter_express_access = true, updated_at = now()
          where id = ${membershipId}::uuid
            and org_id = ${orgId}::uuid
            and access_level = 'owner'
            and status = 'active'
          returning user_id
        `;
        if (newOwnerRows[0]) {
          await sql`
            insert into organization_access_audit (
              org_id, membership_id, affected_user_id, actor_user_id, action, reason
            ) values (
              ${orgId}::uuid, ${membershipId}::uuid, ${String(newOwnerRows[0].user_id)}::uuid,
              ${session.id}::uuid, 'shelter_express_access_changed',
              'Shelter Express access granted automatically with ownership transfer'
            )
          `;
        }
      }

      const organizationRows = await sql`
        select name from organizations where id = ${orgId}::uuid limit 1
      `;
      const organizationName = String(organizationRows[0]?.name ?? "the organization");
      if (ownershipTargetEmail) {
        await Promise.all([
          sendClaimCaseEmail(
            ownershipTargetEmail,
            `You are now the owner of ${organizationName}`,
            `Organization ownership for ${organizationName} was transferred to your Pack of Five account. You now control organization settings, team access, and future ownership transfers.\n\nReason recorded: ${reason ?? "Not provided"}\n\nIf you were not expecting this change, contact Pack of Five immediately.`
          ),
          sendClaimCaseEmail(
            session.email,
            `Ownership transferred for ${organizationName}`,
            `Your ownership of ${organizationName} was transferred to ${ownershipTargetEmail}. Your owner-level control has ended.\n\nReason recorded: ${reason ?? "Not provided"}\n\nIf you did not authorize this change, contact Pack of Five immediately.`
          ),
        ]);
      }
    }

    if (action !== "transfer_ownership" && affectedMember?.email) {
      const organizationRows = await sql`
        select name from organizations where id = ${orgId}::uuid limit 1
      `;
      const organizationName = String(organizationRows[0]?.name ?? "your organization");
      const changeDescription = action === "change_level"
        ? `Your organization role changed from ${String(affectedMember.access_level).replaceAll("_", " ")} to ${String(newAccessLevel).replaceAll("_", " ")}.`
        : action === "suspend"
          ? "Your organization access was suspended."
          : action === "remove"
            ? "Your organization access was removed."
            : "Your organization access was restored.";
      await sendClaimCaseEmail(
        String(affectedMember.email),
        `Access changed for ${organizationName}`,
        `${changeDescription}\n\nOrganization: ${organizationName}\nReason recorded: ${reason ?? "No reason was required for this change."}\n\nIf you were not expecting this change, contact the Organization Owner or Pack of Five.`
      );
    }

    return NextResponse.json({ result: rows[0]?.result ?? { ok: true } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }

    console.error("PATCH /api/org-profile failed:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Couldn't update organization access.",
      },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const token = String(body?.token ?? "").trim();
    const password = String(body?.password ?? "");
    if (!token || !/^[a-f0-9]{64}$/i.test(token)) {
      return NextResponse.json({ error: "This invitation link is invalid." }, { status: 400 });
    }

    const tokenHash = await hashToken(token);
    const inviteNoticeRows = await sql`
      select invite.email, invite.access_level, invite.shelter_express_access,
             organization.name as organization_name, organization.org_type,
             inviter.email as inviter_email
      from organization_access_invites invite
      join organizations organization on organization.id = invite.org_id
      join users inviter on inviter.id = invite.invited_by
      where invite.token_hash = ${tokenHash}
        and invite.status = 'sent'
        and invite.expires_at > now()
      limit 1
    `;
    const inviteNotice = inviteNoticeRows[0] ?? null;
    const session = await getSession();
    let rows;

    if (session) {
      if (session.status !== "approved") {
        throw new AuthError("An approved account is required.", 403);
      }

      rows = await sql`
        select pof_accept_organization_invite(
          ${tokenHash},
          ${session.id}::uuid
        ) as result
      `;
    } else {
      if (password.length < 12) {
        return NextResponse.json(
          { error: "Create a password with at least 12 characters." },
          { status: 400 }
        );
      }

      if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/[0-9]/.test(password)) {
        return NextResponse.json(
          { error: "Include an uppercase letter, lowercase letter, and number in your password." },
          { status: 400 }
        );
      }

      const passwordHash = await hashPassword(password);
      rows = await sql`
        select pof_create_account_from_organization_invite(
          ${tokenHash},
          ${passwordHash}
        ) as result
      `;
    }

    if (inviteNotice) {
      const portalAccessLabel = isShelterExpressOrganization(inviteNotice.org_type)
        ? (inviteNotice.shelter_express_access === true ? "Shelter Express" : "organization team membership (Shelter Express not included)")
        : "Rescue Manager";
      await Promise.all([
        sendClaimCaseEmail(
          String(inviteNotice.email),
          `Team invitation accepted — ${String(inviteNotice.organization_name)}`,
          `Your Pack of Five team invitation for ${String(inviteNotice.organization_name)} was accepted successfully.\n\nOrganization role: ${String(inviteNotice.access_level).replaceAll("_", " ")}\nWorkspace access: ${portalAccessLabel}\n\nUse your existing Pack of Five password for every portal connected to this login. If you did not accept this invitation, contact Pack of Five immediately.`
        ),
        sendClaimCaseEmail(
          String(inviteNotice.inviter_email),
          `Invitation accepted by ${String(inviteNotice.email)}`,
          `${String(inviteNotice.email)} accepted the invitation to join ${String(inviteNotice.organization_name)}.\n\nOrganization role: ${String(inviteNotice.access_level).replaceAll("_", " ")}\nWorkspace access: ${portalAccessLabel}\n\nYou can review or change this person's permissions from Team & Access.`
        ),
      ]);
    }

    return NextResponse.json({ result: rows[0]?.result ?? { ok: true } });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof OrganizationMembershipConflictError || (error instanceof Error && error.message.includes("Each login may manage only one organization"))) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("PUT /api/org-profile failed:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Couldn't accept the invitation." },
      { status: 500 }
    );
  }
}
