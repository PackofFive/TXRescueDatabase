import { NextRequest, NextResponse } from "next/server";
import { sql } from "@/lib/db";
import { AuthError, createVisitorOfferStatusToken, requireOrgAccess, requireUser } from "@/lib/auth";
import { notifyShelterOfNewOffer } from "@/lib/shelter-offer-email";
import { sendVisitorOfferEmail } from "@/lib/visitor-offer-email";
import { isUrgentHelpType } from "@/lib/urgent-help";
import { isRescueManagerOrganization, isShelterExpressOrganization } from "@/lib/organization-types";

export const runtime = "edge";
const noStore = { "Cache-Control": "no-store" };

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id: animalId } = await params;
    const body = await req.json().catch(() => null);
    const { offerType, organizationName, contactName, contactEmail, contactPhone, city, postalCode, availability, householdInfo, message } = body ?? {};
    const valid = ["rescue_interest","tag_request","foster","transport","medical_support","donation","other"];

    if (!valid.includes(offerType)) return NextResponse.json({ error: "Please choose how you can help." }, { status: 400 });
    if (!contactName?.trim() || !contactEmail?.trim() || !contactPhone?.trim()) {
      return NextResponse.json({ error: "Name, email, and phone are required." }, { status: 400 });
    }
    const listedHelpType = body?.listedHelpType ?? null;
    if (listedHelpType !== null && (!isUrgentHelpType(listedHelpType) || listedHelpType !== offerType)) {
      return NextResponse.json({ error: "Choose a valid help type for this offer." }, { status: 400, headers: noStore });
    }
    const submissionKey = body?.submissionKey ?? null;
    if (submissionKey !== null && (typeof submissionKey !== "string"
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submissionKey))) {
      return NextResponse.json({ error: "The submission reference is invalid. Open a fresh form and try again." }, { status: 400 });
    }
    let verifiedOrganizationName: string | null = null;
    let requestingOrgId: string | null = null;
    let requestingUserId: string | null = null;
    if (offerType === "tag_request") {
      const user = await requireUser();
      if (!user.orgId) throw new AuthError("A Rescue Manager organization is required to request a rescue tag.", 403);
      const organizationRows = await sql`
        select name, org_type
        from organizations
        where id = ${user.orgId}::uuid and archived_at is null
        limit 1
      `;
      const organization = organizationRows[0];
      if (!organization || !isRescueManagerOrganization(organization.org_type)) {
        throw new AuthError("Only an approved Rescue Manager organization can request a rescue tag.", 403);
      }
      await requireOrgAccess(user.orgId);
      verifiedOrganizationName = String(organization.name);
      requestingOrgId = user.orgId;
      requestingUserId = user.id;
    }
    if (offerType === "rescue_interest" && !organizationName?.trim()) {
      return NextResponse.json({ error: "Rescue organization name is required for rescue and tag offers." }, { status: 400 });
    }

    // The reference is private to the form. For tag requests, the original rescue account must also match.
    async function savedSubmission() {
      if (!submissionKey) return null;
      const [saved] = await sql`
        select id, status, created_at, offer_type, contact_email, requesting_org_id, requesting_user_id, visitor_receipt_sent
        from animal_help_offers where animal_id = ${animalId}::uuid and submission_key = ${submissionKey}::uuid
        limit 1
      `;
      if (!saved) return null;
      if (saved.offer_type !== offerType || saved.contact_email !== contactEmail.trim()
        || saved.requesting_org_id !== requestingOrgId || saved.requesting_user_id !== requestingUserId) {
        return NextResponse.json({ error: "This submission reference belongs to a different offer. Open a fresh form to send a new offer." }, { status: 409, headers: noStore });
      }
      return NextResponse.json({
        offer: { id: saved.id, status: saved.status, created_at: saved.created_at },
        statusToken: offerType === "tag_request" ? null : await createVisitorOfferStatusToken(saved.id),
        emailSent: saved.visitor_receipt_sent,
        replayed: true,
      }, { headers: noStore });
    }

    const replay = await savedSubmission();
    if (replay) return replay;

    const available = await sql`
      select animal.id, animal.current_org_id, animal.urgency, organization.org_type,
        coalesce(nullif(animal.public_name, ''), nullif(animal.name, ''), nullif(animal.temporary_name, ''), 'the animal') as animal_name
      from animals animal
      join organizations organization on organization.id = animal.current_org_id
      where animal.id=${animalId} and animal.public_share_enabled=true and animal.outcome_status is null
        and organization.archived_at is null
      limit 1
    `;
    if (!available[0]) return (await savedSubmission()) ?? NextResponse.json({ error: "Animal profile is not available." }, { status: 404 });
    if (offerType === "tag_request") {
      if (!isShelterExpressOrganization(available[0].org_type)) {
        return NextResponse.json({ error: "Rescue tags can only be requested for Shelter Express animals." }, { status: 400 });
      }
      const approvedTag = await sql`
        select id
        from animal_help_offers
        where animal_id = ${animalId}::uuid
          and offer_type = 'tag_request'
          and status = 'accepted'
          and transfer_completed_at is null
        limit 1
      `;
      if (approvedTag[0]) {
        return (await savedSubmission()) ?? NextResponse.json({ error: "This animal already has an approved rescue tag awaiting transfer. You may still offer foster, transport, or other help." }, { status: 409 });
      }
      const existing = await sql`
        select id, status
        from animal_help_offers
        where animal_id = ${animalId}::uuid
          and requesting_org_id = ${requestingOrgId}::uuid
          and offer_type = 'tag_request'
          and status not in ('declined', 'closed')
          and transfer_completed_at is null
        order by created_at desc
        limit 1
      `;
      if (existing[0]) {
        return (await savedSubmission()) ?? NextResponse.json({ error: "Your rescue already has an active tag request for this animal. View it under Shelter Tags." }, { status: 409 });
      }
    }

    const offerId = crypto.randomUUID();
    const statusToken = offerType === "tag_request" ? null : await createVisitorOfferStatusToken(offerId);
    const listing = available[0];
    const shelterListing = isShelterExpressOrganization(listing.org_type);
    const requestedNeed = shelterListing ? listedHelpType : null;
    const [result] = await sql`
      with current_listing as (
        select animal.id, animal.current_org_id, animal.urgent_help_types
        from animals animal
        join organizations organization on organization.id = animal.current_org_id
        where animal.id = ${animalId}::uuid
          and animal.current_org_id = ${listing.current_org_id}::uuid
          and animal.public_share_enabled = true and animal.outcome_status is null
          and organization.archived_at is null
        for share of animal
      ), saved_offer as (
        insert into animal_help_offers
          (id, animal_id, offer_type, contact_name, contact_email, contact_phone, city, postal_code, availability, household_info, message, requesting_org_id, requesting_user_id, source_org_id, submission_key)
        select ${offerId}::uuid, current_listing.id, ${offerType}, ${contactName.trim()}, ${contactEmail.trim()}, ${contactPhone.trim()},
           ${city || null}, ${postalCode || null}, ${availability || null},
           ${["rescue_interest", "tag_request"].includes(offerType) ? `Rescue organization: ${verifiedOrganizationName ?? organizationName.trim()}${householdInfo?.trim() ? `\n\n${householdInfo.trim()}` : ""}` : householdInfo || null},
           ${message || null}, ${requestingOrgId}::uuid, ${requestingUserId}::uuid,
           case when ${shelterListing} then current_listing.current_org_id end, ${submissionKey}::uuid
        from current_listing
        where ${requestedNeed}::text is null or ${requestedNeed}::text = any(current_listing.urgent_help_types)
        on conflict (animal_id, submission_key) where submission_key is not null do nothing
        returning id, status, created_at
      )
      select row_to_json(saved_offer) as offer, current_listing.urgent_help_types
      from current_listing left join saved_offer on true
    `;
    if (!result?.offer) {
      const confirmed = await savedSubmission();
      if (confirmed) return confirmed;
      if (result && requestedNeed) {
        return NextResponse.json({
          error: "This help type is no longer listed as needed.",
          code: "help_need_changed",
          currentHelpTypes: (result.urgent_help_types ?? []).filter(isUrgentHelpType),
        }, { status: 409, headers: noStore });
      }
      return NextResponse.json({ error: "Animal profile is not available." }, { status: 404, headers: noStore });
    }
    const notifyShelter = shelterListing
      && (listing.urgency === "urgent" || listing.urgency === "critical");
    const [emailSent] = await Promise.all([
      statusToken ? sendVisitorOfferEmail({
        to: contactEmail.trim(),
        animalName: listing.animal_name,
        origin: req.nextUrl.origin,
        token: statusToken,
        event: "received",
      }).catch(() => false) : null,
      notifyShelter ? notifyShelterOfNewOffer({
        shelterId: listing.current_org_id,
        animalName: listing.animal_name,
        origin: req.nextUrl.origin,
        offerId,
        offerType,
      }) : null,
    ]);
    if (submissionKey && emailSent !== null) {
      await sql`update animal_help_offers set visitor_receipt_sent = ${emailSent} where id = ${offerId}::uuid`
        .catch(() => console.warn("Visitor offer receipt status could not be saved."));
    }
    return NextResponse.json({ offer: result.offer, statusToken, emailSent }, { status: 201, headers: noStore });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("POST animal help offer failed:", err);
    return NextResponse.json({ error: "Couldn't submit your offer to help." }, { status: 500 });
  }
}
