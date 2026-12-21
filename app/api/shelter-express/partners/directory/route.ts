import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireEffectiveOrg } from "@/lib/auth";
import { sql } from "@/lib/db";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "private, no-store" };
const organizationIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest) {
  const targetId = request.nextUrl.searchParams.get("organizationId");
  if (!targetId || !organizationIdPattern.test(targetId)) {
    return NextResponse.json({ note: null }, { status: 400, headers });
  }

  try {
    const { orgId, session } = await requireEffectiveOrg();
    const [partner] = await sql`
      select relationship.relationship_status, relationship.private_notes,
        relationship.next_review_at::text, relationship.archived_at is not null as archived
      from shelter_rescue_partners relationship
      join organizations shelter on shelter.id = relationship.shelter_org_id
      join organization_memberships membership on membership.org_id = shelter.id
      where relationship.shelter_org_id = ${orgId}::uuid
        and relationship.rescue_org_id = ${targetId}::uuid
        and membership.user_id = ${session.id}::uuid
        and membership.status = 'active'
        and (membership.access_level in ('owner', 'administrator') or membership.shelter_express_access)
        and shelter.archived_at is null
        and shelter.org_type in ('Shelter', 'Municipal Shelter', 'Private Shelter', 'Animal Control')
    `;
    return NextResponse.json({ note: partner ?? null }, { headers });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ note: null }, { status: error.status, headers });
    }
    console.error("Directory shelter partner lookup failed", error);
    return NextResponse.json({ note: null }, { status: 500, headers });
  }
}
