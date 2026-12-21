import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireEffectiveOrg, requireUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { isRescueManagerOrganization, isShelterExpressOrganization, ORGANIZATION_TYPES } from "@/lib/organization-types";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const recipientTypes = ["Rescue", ...ORGANIZATION_TYPES.map(({ value }) => value).filter(isRescueManagerOrganization)];

function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown) {
  if (error instanceof AuthError) return json({ error: error.message }, error.status);
  if (typeof error === "object" && error !== null && "message" in error
    && error.message === "pledge_follow_through_block") {
    return json({ error: "New pledges are paused after two confirmed unfulfilled pledges in six months. You can request a review in My Pledges." }, 403);
  }
  return json({ error: "The pledge request could not be completed." }, 500);
}

async function recipientContext() {
  const { session, orgId } = await requireEffectiveOrg();
  const rows = await sql`
    select organization.id from organizations organization
    join organization_memberships membership on membership.org_id = organization.id
    where organization.id = ${orgId}::uuid and organization.archived_at is null
      and organization.org_type = any(${recipientTypes}::text[])
      and membership.user_id = ${session.id}::uuid and membership.status = 'active'
      and membership.access_level in ('owner', 'administrator')
  `;
  if (!rows.length) throw new AuthError("Rescue owner or administrator access is required.", 403);
  return { session, orgId };
}

async function publicListing(animalId: string) {
  const rows = await sql`
    select animal.id, coalesce(animal.name, animal.temporary_name, 'Unnamed animal') as animal_name,
      organization.id as org_id, organization.name as org_name, organization.org_type
    from animals animal join organizations organization on organization.id = animal.current_org_id
    where animal.id = ${animalId}::uuid and animal.public_share_enabled = true
      and coalesce(animal.outcome_status, 'active') = 'active' and organization.archived_at is null
  `;
  const listing = rows[0];
  if (!listing || !(isShelterExpressOrganization(listing.org_type) || isRescueManagerOrganization(listing.org_type))) {
    throw new AuthError("This animal is not accepting pledges.", 404);
  }
  return listing;
}

export async function GET(request: NextRequest) {
  try {
    const animalId = request.nextUrl.searchParams.get("animal");
    if (animalId !== null) {
      if (!UUID.test(animalId)) return json({ error: "Animal not found." }, 404);
      const listing = await publicListing(animalId);
      const awaitingRecipient = isShelterExpressOrganization(listing.org_type);
      return json({ listing: { animalName: listing.animal_name, recipientName: awaitingRecipient ? null : listing.org_name, organizationId: listing.org_id } });
    }
    if (request.nextUrl.searchParams.get("view") === "recipient") {
      const { orgId } = await recipientContext();
      const pledges = await sql`
        select pledge.id, pledge.amount_cents, pledge.status, pledge.created_at, pledge.payment_instructions,
          pledge.payment_requested_at + interval '336 hours' as payment_due_at,
          coalesce(pledge.status = 'payment_requested' and now() >= pledge.payment_requested_at + interval '336 hours', false) as can_confirm_unfulfilled,
          coalesce(animal.name, animal.temporary_name, 'Unnamed animal') as animal_name,
          case when pledge.recipient_org_id = ${orgId}::uuid then donor.email end as donor_email
        from animal_donation_pledges pledge
        join users donor on donor.id = pledge.donor_user_id
        join animals animal on animal.id = pledge.animal_id
        where pledge.recipient_org_id = ${orgId}::uuid
          or (pledge.status = 'awaiting_recipient' and animal.current_org_id = ${orgId}::uuid
            and exists (
              select 1 from animal_transfer_events transfer where transfer.animal_id = pledge.animal_id
                and transfer.from_org_id = pledge.source_org_id and transfer.to_org_id = ${orgId}::uuid
            ))
        order by pledge.created_at desc
      `;
      return json({ pledges });
    }
    const donor = await requireUser();
    const pledges = await sql`
      select pledge.id, pledge.amount_cents, pledge.status, pledge.created_at, pledge.payment_instructions,
        pledge.payment_requested_at + interval '336 hours' as payment_due_at,
        coalesce(pledge.status = 'payment_requested' and now() >= pledge.payment_requested_at + interval '168 hours'
          and now() < pledge.payment_requested_at + interval '336 hours', false) as reminder_due,
        coalesce(pledge.status = 'unfulfilled' and pledge.unfulfilled_at > now() - interval '6 months'
          and pledge.unfulfilled_at > coalesce((
            select max(reviewed_at) from animal_donation_pledge_reviews
            where donor_user_id = ${donor.id}::uuid and status = 'approved'
          ), '-infinity'::timestamptz), false) as counts_toward_restriction,
        coalesce(animal.name, animal.temporary_name, 'Unnamed animal') as animal_name,
        recipient.name as recipient_name
      from animal_donation_pledges pledge
      join animals animal on animal.id = pledge.animal_id
      left join organizations recipient on recipient.id = pledge.recipient_org_id
      where pledge.donor_user_id = ${donor.id}::uuid
      order by pledge.created_at desc
    `;
    const [followThrough] = await sql`
      select count_recent_unfulfilled_pledges(${donor.id}::uuid) as unfulfilled_count,
        (select json_build_object('status', status, 'decision_note', decision_note)
         from animal_donation_pledge_reviews where donor_user_id = ${donor.id}::uuid
         order by requested_at desc limit 1) as review
    `;
    return json({ pledges, followThrough });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const donor = await requireUser();
    const origin = request.headers.get("origin");
    if (origin && origin !== request.nextUrl.origin) return json({ error: "Request rejected." }, 403);
    const body = await request.json().catch(() => null);
    const { animalId, organizationId, amountCents } = body ?? {};
    if (typeof animalId !== "string" || !UUID.test(animalId) || typeof organizationId !== "string" || !UUID.test(organizationId)
      || !Number.isInteger(amountCents) || amountCents < 100 || amountCents > 1000000) {
      return json({ error: "Enter a pledge amount from $1 to $10,000." }, 400);
    }

    const existing = await sql`
      select id, amount_cents, status from animal_donation_pledges
      where donor_user_id = ${donor.id}::uuid and animal_id = ${animalId}::uuid
    `;
    if (existing[0]) return existing[0].amount_cents === amountCents && existing[0].status !== "cancelled"
      ? json({ pledge: existing[0] }) : json({ error: "You already have a pledge record for this animal. See My Pledges for its status." }, 409);

    const listing = await publicListing(animalId);
    if (listing.org_id !== organizationId) return json({ error: "This animal's organization changed. Reload the pledge page to review the recipient." }, 409);
    const awaitingRecipient = isShelterExpressOrganization(listing.org_type);
    const rows = await sql`
      with created as (
        insert into animal_donation_pledges
          (animal_id, donor_user_id, source_org_id, recipient_org_id, amount_cents, status)
        select animal.id, ${donor.id}::uuid, organization.id,
          ${awaitingRecipient ? null : organizationId}::uuid, ${amountCents},
          ${awaitingRecipient ? "awaiting_recipient" : "pledged"}
        from animals animal join organizations organization on organization.id = animal.current_org_id
        where animal.id = ${animalId}::uuid and organization.id = ${organizationId}::uuid
          and organization.org_type = ${listing.org_type} and organization.archived_at is null
          and animal.public_share_enabled = true and coalesce(animal.outcome_status, 'active') = 'active'
        for share of animal, organization
        on conflict (donor_user_id, animal_id) do nothing
        returning id, amount_cents, status
      ), logged as (
        insert into animal_donation_pledge_events (pledge_id, actor_user_id, new_status)
        select id, ${donor.id}::uuid, status from created
      )
      select * from created
    `;
    if (rows[0]) return json({ pledge: rows[0] }, 201);
    const retry = await sql`
      select id, amount_cents, status from animal_donation_pledges
      where donor_user_id = ${donor.id}::uuid and animal_id = ${animalId}::uuid
    `;
    if (retry[0]?.amount_cents === amountCents && retry[0].status !== "cancelled") return json({ pledge: retry[0] });
    return json({ error: "The listing changed or a pledge already exists. Check My Pledges before trying again." }, 409);
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== request.nextUrl.origin) return json({ error: "Request rejected." }, 403);
    const { id, action, paymentInstructions } = (await request.json().catch(() => null)) ?? {};
    if (typeof id !== "string" || !UUID.test(id)) return json({ error: "Pledge not found." }, 404);
    if (action === "cancel") {
      const donor = await requireUser();
      const rows = await sql`
        with previous as (
          select id, status from animal_donation_pledges where id = ${id}::uuid
            and donor_user_id = ${donor.id}::uuid and status in ('awaiting_recipient', 'pledged')
          for update
        ), changed as (
          update animal_donation_pledges pledge set status = 'cancelled', updated_at = now()
          from previous where pledge.id = previous.id
          returning pledge.id, pledge.status, previous.status as old_status
        ), logged as (
          insert into animal_donation_pledge_events (pledge_id, actor_user_id, old_status, new_status)
          select id, ${donor.id}::uuid, old_status, status from changed
        ) select id from changed
      `;
      return rows.length ? json({ ok: true }) : json({ error: "This pledge can no longer be cancelled." }, 409);
    }
    if (!["request_payment", "record_receipt", "confirm_unfulfilled", "edit_instructions"].includes(action)) {
      return json({ error: "Choose a pledge action." }, 400);
    }
    const instructions = typeof paymentInstructions === "string" ? paymentInstructions.trim() : "";
    const editing = action === "edit_instructions";
    const requesting = action === "request_payment";
    const confirming = action === "confirm_unfulfilled";
    if ((requesting || editing) && (!instructions || instructions.length > 1000)) {
      return json({ error: "Enter payment instructions of up to 1,000 characters." }, 400);
    }
    const { session, orgId } = await recipientContext();
    const nextStatus = requesting || editing ? "payment_requested" : confirming ? "unfulfilled" : "received";
    const currentStatuses = requesting ? ["pledged"] : action === "record_receipt" ? ["payment_requested", "unfulfilled"] : ["payment_requested"];
    const rows = await sql`
      with previous as (
        select pledge.id, pledge.status from animal_donation_pledges pledge
        where pledge.id = ${id}::uuid and (
          (pledge.recipient_org_id = ${orgId}::uuid
            and pledge.status = any(${currentStatuses}::text[])
            and (not ${confirming}::boolean or now() >= pledge.payment_requested_at + interval '336 hours')
            and (not ${editing}::boolean or pledge.payment_instructions is distinct from ${instructions}))
          or (${requesting}::boolean and pledge.status = 'awaiting_recipient'
            and exists (
              select 1 from animal_transfer_events transfer join animals animal on animal.id = transfer.animal_id
              where transfer.animal_id = pledge.animal_id and transfer.from_org_id = pledge.source_org_id
                and transfer.to_org_id = ${orgId}::uuid and animal.current_org_id = ${orgId}::uuid
            ))
        ) for update
      ), changed as (
        update animal_donation_pledges pledge
        set status = ${nextStatus}, updated_at = now(),
          recipient_org_id = coalesce(pledge.recipient_org_id, ${orgId}::uuid),
          payment_instructions = coalesce(${requesting || editing ? instructions : null}::text, pledge.payment_instructions),
          payment_requested_at = case when ${requesting || editing}::boolean then now() else pledge.payment_requested_at end,
          unfulfilled_at = case when ${confirming}::boolean then now() else pledge.unfulfilled_at end
        from previous where pledge.id = previous.id
        returning pledge.id, pledge.status, previous.status as old_status
      ), logged as (
        insert into animal_donation_pledge_events (pledge_id, actor_user_id, old_status, new_status)
        select id, ${session.id}::uuid, old_status, status from changed
      ) select id from changed
    `;
    return rows.length ? json({ ok: true }) : json({ error: "This pledge is no longer available for that action." }, 409);
  } catch (error) {
    return failure(error);
  }
}
