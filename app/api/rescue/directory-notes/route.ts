import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireEffectiveOrg } from "@/lib/auth";
import { sql } from "@/lib/db";
import { isRescueManagerOrganization, ORGANIZATION_TYPES } from "@/lib/organization-types";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const rescueTypes = ["Rescue", ...ORGANIZATION_TYPES.map(({ value }) => value).filter(isRescueManagerOrganization)];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown) {
  if (error instanceof AuthError) return reply({ error: error.message }, error.status);
  console.error("Private rescue directory note request failed", error);
  return reply({ error: "The private directory note could not be loaded or saved." }, 500);
}

export async function GET(request: NextRequest) {
  const target = request.nextUrl.searchParams.get("organizationId");
  if (!target || !uuid.test(target)) return reply({ error: "Choose a directory listing." }, 400);

  try {
    const { orgId, session } = await requireEffectiveOrg();
    const [record] = await sql`
      select coalesce(notes.note, '') as note, coalesce(notes.revision, 0) as revision
      from organization_memberships member
      join organizations rescue on rescue.id = member.org_id
      join organizations listing on listing.id = ${target}::uuid and listing.archived_at is null
      left join rescue_directory_notes notes on notes.rescue_org_id = rescue.id and notes.directory_org_id = listing.id
      where rescue.id = ${orgId}::uuid and rescue.archived_at is null and rescue.org_type = any(${rescueTypes}::text[])
        and member.user_id = ${session.id}::uuid and member.status = 'active'
        and member.access_level in ('owner', 'administrator')
    `;
    return record ? reply({ record }) : reply({ error: "This private directory view is unavailable." }, 403);
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { orgId, session } = await requireEffectiveOrg();
    const origin = request.headers.get("origin");
    if (origin && origin !== request.nextUrl.origin) return reply({ error: "Request rejected." }, 403);
    const body = await request.json().catch(() => null);
    const { organizationId, note, revision } = body ?? {};
    if (typeof organizationId !== "string" || !uuid.test(organizationId) || typeof note !== "string"
      || !Number.isInteger(revision) || revision < 0 || revision >= 2147483647
      || Array.from(note).length > 5000 || note.includes("\0")) {
      return reply({ error: "Choose a listing and enter a note of up to 5,000 characters." }, 400);
    }

    const [result] = await sql`
      with authorized as materialized (
        select rescue.id as rescue_id, listing.id as listing_id
        from organization_memberships member
        join organizations rescue on rescue.id = member.org_id
        join organizations listing on listing.id = ${organizationId}::uuid and listing.archived_at is null
        where rescue.id = ${orgId}::uuid and rescue.archived_at is null and rescue.org_type = any(${rescueTypes}::text[])
          and member.user_id = ${session.id}::uuid and member.status = 'active'
          and member.access_level in ('owner', 'administrator')
        for share of member, rescue, listing
      ), updated as (
        update rescue_directory_notes current
        set note = ${note}, revision = current.revision + 1, updated_by = ${session.id}::uuid, updated_at = now()
        from authorized
        where current.rescue_org_id = authorized.rescue_id and current.directory_org_id = authorized.listing_id
          and current.revision = ${revision}::int
        returning current.note, current.revision
      ), created as (
        insert into rescue_directory_notes (rescue_org_id, directory_org_id, note, updated_by)
        select rescue_id, listing_id, ${note}, ${session.id}::uuid from authorized where ${revision}::int = 0
        on conflict (rescue_org_id, directory_org_id) do nothing
        returning note, revision
      )
      select exists(select 1 from authorized) as allowed,
        (select row_to_json(saved) from (select * from updated union all select * from created) saved) as record
    `;
    if (!result.allowed) return reply({ error: "This private directory view is unavailable." }, 403);
    if (!result.record) return reply({ error: "Someone updated this note. Copy your edits, reopen the listing, and review the latest note before saving." }, 409);
    return reply({ record: result.record });
  } catch (error) {
    return failure(error);
  }
}
