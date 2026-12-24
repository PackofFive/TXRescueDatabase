import { NextRequest, NextResponse } from "next/server";
import { AuthError, requireEffectiveOrg } from "@/lib/auth";
import { sql, sqlTransaction } from "@/lib/db";
import { notifyShelterReturn } from "@/lib/shelter-return-email";
import { shelterReturnIdPattern } from "@/lib/shelter-return-links";

export const runtime = "edge";

function reply(data: object, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

function failure(error: unknown) {
  if (error instanceof AuthError) return reply({ error: error.message }, error.status);
  const code = (error as { code?: string } | null)?.code;
  if ((code === "42501" || code === "P0001") && error instanceof Error) {
    return reply({ error: error.message }, code === "42501" ? 403 : 409);
  }
  console.error("Shelter custody return failed", error);
  return reply({ error: "The custody return could not be processed." }, 500);
}

export async function GET() {
  try {
    const { orgId, session } = await requireEffectiveOrg();
    const returns = await sql`
      select t.id, case when t.to_org_id = ${orgId}::uuid then t.animal_id end as animal_id, shelter.name as shelter_name, rescue.name as rescue_name,
        coalesce(t.animal_snapshot ->> 'name', t.animal_snapshot ->> 'publicName', 'Transferred animal') as animal_name,
        r.requested_at, r.confirmed_at, r.cancelled_at,
        case when t.from_org_id = ${orgId}::uuid then r.shelter_animal_id end as shelter_animal_id,
        case when t.to_org_id = ${orgId}::uuid then 'rescue' else 'shelter' end as side,
        (r.transfer_id is null and t.to_org_id = ${orgId}::uuid and a.current_org_id = t.to_org_id
          and a.outcome_status = 'returned_to_shelter'
          and not exists (select 1 from animal_transfer_events newer
            where newer.animal_id = t.animal_id and newer.completed_at > t.completed_at)) as can_request
      from animal_transfer_events t
      join animals a on a.id = t.animal_id
      join organizations shelter on shelter.id = t.from_org_id
      join organizations rescue on rescue.id = t.to_org_id
      left join shelter_custody_returns r on r.transfer_id = t.id
      where (t.to_org_id = ${orgId}::uuid or (t.from_org_id = ${orgId}::uuid and r.requested_at is not null))
        and exists (select 1 from organization_memberships m where m.org_id = ${orgId}::uuid
          and m.user_id = ${session.id}::uuid and m.status = 'active'
          and m.access_level in ('owner', 'administrator'))
        and (r.requested_at is not null or (a.current_org_id = t.to_org_id
          and a.outcome_status = 'returned_to_shelter'))
      order by coalesce(r.requested_at, t.completed_at) desc
    `;
    return reply({ returns });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const { orgId, session } = await requireEffectiveOrg();
    const origin = request.headers.get("origin");
    if (origin && origin !== request.nextUrl.origin) return reply({ error: "Request rejected." }, 403);
    const body = await request.json().catch(() => null);
    const transferId: unknown = body?.transferId;
    const action: unknown = body?.action;
    if (typeof transferId !== "string" || !shelterReturnIdPattern.test(transferId) || (action !== "request" && action !== "confirm" && action !== "cancel")) {
      return reply({ error: "Choose a transfer and a valid return action." }, 400);
    }
    // Use the same animal lock as the custody function before reading the prior
    // state. Each saved transition can notify only once.
    const [, before] = await sqlTransaction((tx) => [
      tx`
        select animal.id
        from animal_transfer_events transfer
        join animals animal on animal.id = transfer.animal_id
        where transfer.id = ${transferId}::uuid and
          ${orgId}::uuid = case when ${action} = 'confirm' then transfer.from_org_id else transfer.to_org_id end
        for update of animal
      `,
      tx`
        select requested_at, confirmed_at, cancelled_at from shelter_custody_returns
        where transfer_id = ${transferId}::uuid
      `,
      tx`
        select process_shelter_custody_return(${transferId}::uuid, ${orgId}::uuid, ${session.id}::uuid, ${action})
      `,
    ], { isolationLevel: "ReadCommitted" });
    const recordedAt = { request: "requested_at", confirm: "confirmed_at", cancel: "cancelled_at" } as const;
    const repeated = before[0]?.[recordedAt[action]];
    const emailSent = repeated ? null : await notifyShelterReturn(transferId, action, request.nextUrl.origin);
    return reply({ ok: true, emailSent });
  } catch (error) {
    return failure(error);
  }
}
