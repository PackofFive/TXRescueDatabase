import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireEffectiveOrg, requireUser } from "@/lib/auth";
import { sql } from "@/lib/db";
import { isRescueManagerOrganization, ORGANIZATION_TYPES } from "@/lib/organization-types";

const rescueTypes = ["Rescue", ...ORGANIZATION_TYPES.map(({ value }) => value).filter(isRescueManagerOrganization)];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Only these fixed definitions supply SQL identifiers and conditions. Request
// data and session identifiers are passed as query parameters.
const sources = {
  rescue: {
    table: "rescue_directory_notes",
    ownerColumn: "rescue_org_id",
    types: rescueTypes,
    eligibility: "",
  },
  volunteer: {
    table: "volunteer_directory_notes",
    ownerColumn: "volunteer_user_id",
    accessQuery: `
      select profile.user_id as owner_id, listing.id as listing_id
      from volunteer_profiles profile
      join volunteer_organization_relationships relationship on relationship.volunteer_id = profile.id
      join organizations listing on listing.id = $1::uuid and listing.archived_at is null
      where profile.user_id = $2::uuid and relationship.status = 'approved'
        and relationship.portal_access_level <> 'none'
    `,
    accessLocks: "profile, relationship, listing",
  },
  petOwner: {
    table: "pet_owner_directory_notes",
    ownerColumn: "pet_owner_user_id",
    accessQuery: `
      select profile.user_id as owner_id, listing.id as listing_id
      from pet_owner_profiles profile
      join organizations listing on listing.id = $1::uuid and listing.archived_at is null
      where profile.user_id = $2::uuid
    `,
    accessLocks: "profile, listing",
  },
  carePartner: {
    table: "care_partner_directory_notes",
    ownerColumn: "care_partner_org_id",
    types: ["Veterinary / Care Partner"],
    eligibility: "and owner.care_partner_review_status = 'verified'",
  },
};

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown) {
  if (error instanceof AuthError) return reply({ error: error.message }, error.status);
  console.error("Private directory note request failed", error);
  return reply({ error: "The private directory note could not be loaded or saved." }, 500);
}

export function privateDirectoryNoteHandlers(kind: keyof typeof sources) {
  const source = sources[kind];
  const { table, ownerColumn } = source;
  const accessQuery = "types" in source ? `
    select owner.id as owner_id, listing.id as listing_id
    from organization_memberships member
    join organizations owner on owner.id = member.org_id
    join organizations listing on listing.id = $1::uuid and listing.archived_at is null
    where owner.id = $3::uuid and owner.archived_at is null and owner.org_type = any($4::text[])
      and member.user_id = $2::uuid and member.status = 'active'
      and member.access_level in ('owner', 'administrator') ${source.eligibility}
  ` : source.accessQuery;
  const accessLocks = "types" in source ? "member, owner, listing" : source.accessLocks;

  async function accessParameters(target: string) {
    if ("types" in source) {
      const { orgId, session } = await requireEffectiveOrg();
      return [target, session.id, orgId, source.types];
    }
    const session = await requireUser();
    return [target, session.id];
  }

  async function GET(request: NextRequest) {
    const target = request.nextUrl.searchParams.get("organizationId");
    if (!target || !uuid.test(target)) return reply({ error: "Choose a directory listing." }, 400);

    try {
      const parameters = await accessParameters(target);
      const [record] = await sql(`
        select coalesce(notes.note, '') as note, coalesce(notes.revision, 0) as revision
        from (select distinct owner_id, listing_id from (${accessQuery}) eligible) authorized
        left join ${table} notes on notes.${ownerColumn} = authorized.owner_id
          and notes.directory_org_id = authorized.listing_id
      `, parameters);
      return record ? reply({ record }) : reply({ error: "This private directory view is unavailable." }, 403);
    } catch (error) {
      return failure(error);
    }
  }

  async function PATCH(request: NextRequest) {
    try {
      const origin = request.headers.get("origin");
      if (origin && origin !== request.nextUrl.origin) return reply({ error: "Request rejected." }, 403);
      const { organizationId, note, revision } = await request.json().catch(() => null) ?? {};
      if (typeof organizationId !== "string" || !uuid.test(organizationId) || typeof note !== "string"
        || !Number.isInteger(revision) || revision < 0 || revision >= 2147483647
        || Array.from(note).length > 5000 || note.includes("\0")) {
        return reply({ error: "Choose a listing and enter a note of up to 5,000 characters." }, 400);
      }

      const parameters = await accessParameters(organizationId);
      const noteParam = `$${parameters.length + 1}`;
      const revisionParam = `$${parameters.length + 2}::int`;
      const [result] = await sql(`
        with eligible as materialized (
          ${accessQuery}
          for share of ${accessLocks}
        ), authorized as (
          select distinct owner_id, listing_id from eligible
        ), updated as (
          update ${table} current
          set note = ${noteParam}, revision = current.revision + 1, updated_by = $2::uuid, updated_at = now()
          from authorized
          where current.${ownerColumn} = authorized.owner_id and current.directory_org_id = authorized.listing_id
            and current.revision = ${revisionParam}
          returning current.note, current.revision
        ), created as (
          insert into ${table} (${ownerColumn}, directory_org_id, note, updated_by)
          select owner_id, listing_id, ${noteParam}, $2::uuid from authorized where ${revisionParam} = 0
          on conflict (${ownerColumn}, directory_org_id) do nothing
          returning note, revision
        )
        select exists(select 1 from authorized) as allowed,
          (select row_to_json(saved) from (select * from updated union all select * from created) saved) as record
      `, [...parameters, note, revision]);
      if (!result.allowed) return reply({ error: "This private directory view is unavailable." }, 403);
      if (!result.record) return reply({ error: "Someone updated this note. Copy your edits, reopen the listing, and review the latest note before saving." }, 409);
      return reply({ record: result.record });
    } catch (error) {
      return failure(error);
    }
  }

  return { GET, PATCH };
}
