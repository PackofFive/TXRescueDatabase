import type { Metadata } from "next";
import { sql } from "@/lib/db";
import PublicAnimalProfile from "./PublicAnimalProfile";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const genericPreview = {
  title: "Pack of Five Rescue Network",
  description: "Explore animal listings and find ways to help through Pack of Five.",
};

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const metadataBase = new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://txrescuedatabase.pages.dev");
  const generic: Metadata = {
    ...genericPreview,
    metadataBase,
    openGraph: { ...genericPreview, type: "website" },
    twitter: { ...genericPreview, card: "summary" },
  };

  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return generic;

  try {
    const [animal] = await sql`
      select coalesce(nullif(trim(a.public_name), ''), nullif(trim(a.name), ''), nullif(trim(a.temporary_name), '')) as name,
        o.name as organization_name,
        coalesce(nullif(trim(a.public_need), ''), nullif(trim(a.public_summary), '')) as description,
        photo.id is not null as has_photo
      from animals a
      join organizations o on o.id = a.current_org_id and o.archived_at is null
      left join animal_documents photo on photo.id = a.primary_photo_document_id
        and photo.animal_id = a.id and photo.org_id = a.current_org_id
        and photo.visibility = 'public' and photo.content_type in ('image/jpeg', 'image/png', 'image/webp')
      where a.id = ${id}::uuid and a.public_share_enabled is true and a.outcome_status is null
    `;
    if (!animal?.name) return generic;

    const title = `${animal.name} · Pack of Five`;
    const description = [animal.organization_name, animal.description].filter(Boolean)
      .join(" · ").replace(/\s+/g, " ").slice(0, 200);
    const images = animal.has_photo ? [`/api/public/animals/${id}/photo`] : undefined;
    return {
      metadataBase,
      title,
      description,
      openGraph: { title, description, images, type: "website", url: `/pet/${id}` },
      twitter: { title, description, images, card: images ? "summary_large_image" : "summary" },
    };
  } catch (error) {
    console.error("Could not load public animal preview metadata:", error);
    return generic;
  }
}

export default function PublicAnimalPage() {
  return <PublicAnimalProfile />;
}
