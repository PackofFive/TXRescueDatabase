import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireAdminFresh, requireUser } from "@/lib/auth";
import { sql } from "@/lib/db";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const reviewers: Parameters<typeof requireAdminFresh>[0] = ["platform_owner", "case_administrator"];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function respond(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown) {
  return error instanceof AuthError
    ? respond({ error: error.message }, error.status)
    : respond({ error: "The pledge review request could not be completed." }, 500);
}

export async function GET() {
  try {
    await requireAdminFresh(reviewers);
    const reviews = await sql`
      select review.id, review.reason, review.requested_at, donor.email,
        count_recent_unfulfilled_pledges(review.donor_user_id) as unfulfilled_count,
        coalesce((
          select json_agg(json_build_object('animal_name', coalesce(animal.name, animal.temporary_name, 'Unnamed animal'),
            'rescue_name', rescue.name, 'confirmed_at', pledge.unfulfilled_at) order by pledge.unfulfilled_at desc)
          from animal_donation_pledges pledge
          join animals animal on animal.id = pledge.animal_id
          join organizations rescue on rescue.id = pledge.recipient_org_id
          where pledge.donor_user_id = review.donor_user_id and pledge.status = 'unfulfilled'
            and pledge.unfulfilled_at > now() - interval '6 months'
            and pledge.unfulfilled_at > coalesce((
              select max(prior.reviewed_at) from animal_donation_pledge_reviews prior
              where prior.donor_user_id = review.donor_user_id and prior.status = 'approved'
            ), '-infinity'::timestamptz)
        ), '[]'::json) as counted_pledges
      from animal_donation_pledge_reviews review join users donor on donor.id = review.donor_user_id
      where review.status = 'pending' order by review.requested_at
    `;
    return respond({ reviews });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const donor = await requireUser();
    if (request.headers.get("origin") && request.headers.get("origin") !== request.nextUrl.origin) {
      return respond({ error: "Request rejected." }, 403);
    }
    const body = await request.json().catch(() => null);
    const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
    if (reason.length < 10 || reason.length > 2000) return respond({ error: "Enter a reason from 10 to 2,000 characters." }, 400);
    const rows = await sql`
      insert into animal_donation_pledge_reviews (donor_user_id, reason)
      select ${donor.id}::uuid, ${reason} where count_recent_unfulfilled_pledges(${donor.id}::uuid) >= 2
      on conflict (donor_user_id) where status = 'pending' do nothing returning id
    `;
    return rows.length ? respond({ ok: true }, 201) : respond({ error: "A review is already pending or your pledge access is open." }, 409);
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const reviewer = await requireAdminFresh(reviewers);
    if (request.headers.get("origin") && request.headers.get("origin") !== request.nextUrl.origin) {
      return respond({ error: "Request rejected." }, 403);
    }
    const { id, decision, note } = (await request.json().catch(() => null)) ?? {};
    const cleanNote = typeof note === "string" ? note.trim() : "";
    if (typeof id !== "string" || !uuid.test(id) || !["approved", "declined"].includes(decision)
      || cleanNote.length < 10 || cleanNote.length > 2000) {
      return respond({ error: "Choose a decision and enter an explanation from 10 to 2,000 characters." }, 400);
    }
    const rows = await sql`
      update animal_donation_pledge_reviews
      set status = ${decision}, reviewed_at = clock_timestamp(), reviewed_by = ${reviewer.id}::uuid, decision_note = ${cleanNote}
      where id = ${id}::uuid and status = 'pending' returning id
    `;
    return rows.length ? respond({ ok: true }) : respond({ error: "This review has already been resolved or is unavailable." }, 409);
  } catch (error) {
    return failure(error);
  }
}
