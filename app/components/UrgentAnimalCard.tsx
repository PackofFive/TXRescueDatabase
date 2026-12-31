import { UrgentDeadline } from "@/app/components/UrgentDeadline";
import { UrgentHelpNeeds } from "@/app/components/UrgentHelpTypes";

export type UrgentAnimalCardData = {
  name: string | null;
  species: string | null;
  breed_or_type: string | null;
  urgency: "urgent" | "critical";
  public_need: string | null;
  public_summary: string | null;
  urgent_help_types?: string[];
  urgent_deadline_at?: string | null;
  photo_url: string | null;
  organization_name: string;
  organization_city: string | null;
  organization_county: string | null;
  organization_state: string | null;
};

export function UrgentAnimalCard({ animal, href, photoAlt = "" }: { animal: UrgentAnimalCardData; href?: string; photoAlt?: string }) {
  const critical = animal.urgency === "critical";
  const description = animal.public_need || animal.public_summary;
  return <article style={{ ...card, borderTopColor: critical ? C.red : C.coral }}>
    {animal.photo_url ? <img src={animal.photo_url} alt={photoAlt} style={photo}/> : (
      <div aria-hidden="true" style={{ ...photo, display: "grid", placeItems: "center", background: "#F3F6F8", fontSize: 36 }}>🐾</div>
    )}
    <div style={cardBody}>
      <div style={cardHead}>
        <h2 style={cardTitle}>{animal.name || "Unnamed animal"}</h2>
        <span style={{ ...badge, color: critical ? C.red : "#A7472E" }}>{animal.urgency.toUpperCase()}</span>
      </div>
      <p style={meta}>{[animal.species, animal.breed_or_type].filter(Boolean).join(" · ") || "Animal details pending"}</p>
      <p style={shelter}>{animal.organization_name}</p>
      <p style={meta}>{[animal.organization_city, animal.organization_county, animal.organization_state].filter(Boolean).join(" · ")}</p>
      <UrgentDeadline value={animal.urgent_deadline_at}/>
      <UrgentHelpNeeds value={animal.urgent_help_types}/>
      {description ? <p style={need}>{description}</p> : null}
      {href ? <a href={href} style={profileLink}>View Animal &amp; Ways to Help</a> : null}
    </div>
  </article>;
}

const C = { navy: "#1E3A5F", coral: "#E85C56", red: "#B9362B", muted: "#4A5D75", border: "#DCE4EC", white: "#FFF" };
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.border}`, borderTop: "5px solid", borderRadius: 10, overflow: "hidden" };
const photo: React.CSSProperties = { width: "100%", height: 210, objectFit: "cover" };
const cardBody: React.CSSProperties = { padding: 17 };
const cardHead: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: 10, alignItems: "start" };
const cardTitle: React.CSSProperties = { margin: 0, color: C.navy, fontSize: 22 };
const badge: React.CSSProperties = { background: "#FFE7DE", borderRadius: 999, padding: "5px 8px", fontSize: 10, fontWeight: 900, letterSpacing: ".05em" };
const meta: React.CSSProperties = { margin: "5px 0", color: C.muted, fontSize: 13 };
const shelter: React.CSSProperties = { margin: "14px 0 0", color: C.navy, fontWeight: 850 };
const need: React.CSSProperties = { color: C.muted, lineHeight: 1.5, whiteSpace: "pre-line", display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" };
const profileLink: React.CSSProperties = { display: "inline-block", marginTop: 8, padding: "10px 13px", background: C.navy, color: C.white, textDecoration: "none", fontWeight: 850, borderRadius: 7 };
