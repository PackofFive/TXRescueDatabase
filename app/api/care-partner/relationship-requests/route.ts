import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireEffectiveOrg } from "@/lib/auth";
import { sql } from "@/lib/db";
import { isRescueManagerOrganization, isShelterExpressOrganization } from "@/lib/organization-types";

export const runtime = "edge";
export const dynamic = "force-dynamic";

async function requireReviewer() {
  const { session, orgId } = await requireEffectiveOrg();
  const [org] = await sql`select org_type from organizations where id = ${orgId}::uuid and archived_at is null`;
  if (!org || (!isRescueManagerOrganization(org.org_type) && !isShelterExpressOrganization(org.org_type))) {
    throw new AuthError("Rescue or shelter access required.", 403);
  }
  if (session.role !== "admin") {
    const [member] = await sql`
      select 1 from organization_memberships
      where user_id = ${session.id}::uuid and org_id = ${orgId}::uuid
        and status = 'active' and access_level in ('owner', 'administrator')
    `;
    if (!member) throw new AuthError("Owner or administrator access is required.", 403);
  }
  return { session, orgId };
}

export async function GET() {
  try {
    const { orgId } = await requireReviewer();
    const relationships = await sql`
      select r.id, r.status, r.request_message, r.created_at, r.updated_at, r.reviewed_at,
        p.id as care_partner_org_id, p.name as care_partner_name,
        p.care_partner_category, p.care_partner_services, p.care_partner_review_status
      from care_partner_relationships r join organizations p on p.id = r.care_partner_org_id
      where r.partner_org_id = ${orgId}::uuid
      order by case r.status when 'requested' then 0 when 'active' then 1 else 2 end, r.updated_at desc
    `;
    return NextResponse.json({ relationships }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Care Partner requests could not be loaded." }, { status: 500 });
  }
}

const actions = new Map([
  ["approve", { from: ["requested"], to: "active", event: "relationship_approved" }],
  ["decline", { from: ["requested"], to: "declined", event: "relationship_declined" }],
  ["suspend", { from: ["active"], to: "suspended", event: "relationship_suspended" }],
  ["reactivate", { from: ["suspended"], to: "active", event: "relationship_reactivated" }],
  ["end", { from: ["active", "suspended"], to: "ended", event: "relationship_ended" }],
]);

export async function POST(req: NextRequest) {
  try {
    const origin = req.headers.get("origin");
    if (origin && origin !== req.nextUrl.origin) return NextResponse.json({ error: "Request rejected." }, { status: 403 });
    const { session, orgId } = await requireReviewer();
    const body = await req.json().catch(() => null);
    const id = typeof body?.relationshipId === "string" ? body.relationshipId.trim() : "";
    const action = actions.get(body?.action);
    const note = typeof body?.note === "string" ? body.note.trim().slice(0, 2000) : "";
    if (!action || note.length < 10 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      return NextResponse.json({ error: "Choose a relationship action and include a private decision note of at least 10 characters." }, { status: 400 });
    }
    const [current] = await sql`select status from care_partner_relationships where id = ${id}::uuid and partner_org_id = ${orgId}::uuid`;
    if (!current || !action.from.includes(current.status)) {
      return NextResponse.json({ error: "That relationship action is no longer available." }, { status: 409 });
    }
    const [result] = await sql`
      with changed as (
        update care_partner_relationships r
        set status = ${action.to}, reviewed_by = ${session.id}::uuid, reviewed_at = now(), updated_at = now(),
          started_at = case when ${action.to} = 'active' then coalesce(r.started_at, now()) else r.started_at end,
          ended_at = case when ${action.to} in ('declined','ended') then now() else r.ended_at end
        from organizations p
        where r.id = ${id}::uuid and r.partner_org_id = ${orgId}::uuid and r.status = ${current.status}
          and p.id = r.care_partner_org_id and p.archived_at is null
          and (${action.to} <> 'active' or p.care_partner_review_status = 'verified')
        returning r.id
      ), recorded as (
        insert into care_partner_relationship_events (relationship_id, event_type, old_status, new_status, note, actor_user_id)
        select id, ${action.event}, ${current.status}, ${action.to}, ${note}, ${session.id}::uuid from changed
      ), revoked as (
        update care_partner_animal_assignments a
        set status = 'revoked', ended_by = ${session.id}::uuid, ended_at = now(), updated_at = now(), end_reason = ${note}
        where a.relationship_id in (select id from changed) and a.status = 'active' and ${action.to} in ('suspended','ended')
        returning a.id
      ), audit as (
        insert into care_partner_animal_assignment_events (assignment_id, event_type, old_status, new_status, note, actor_user_id)
        select id, 'assignment_revoked_relationship_closed', 'active', 'revoked', ${note}, ${session.id}::uuid from revoked
      )
      select id from changed
    `;
    if (!result) return NextResponse.json({ error: "The relationship changed or the provider is no longer verified." }, { status: 409 });
    return NextResponse.json({ ok: true, status: action.to });
  } catch (error) {
    if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "The Care Partner request could not be reviewed." }, { status: 500 });
  }
}
