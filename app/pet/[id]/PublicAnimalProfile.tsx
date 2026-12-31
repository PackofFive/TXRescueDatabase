"use client";

import { UrgentHelpNeeds } from "@/app/components/UrgentHelpTypes";

import { UrgentDeadline } from "@/app/components/UrgentDeadline";

import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { isRescueManagerOrganization, isShelterExpressOrganization } from "@/lib/organization-types";

type Organization = {
  id: string;
  name: string;
  type: string | null;
  city: string | null;
  state: string | null;
  website: string | null;
  email: string | null;
  phone: string | null;
};

type PublicAnimal = {
  id: string;
  name: string | null;
  species: string | null;
  breed_or_type: string | null;
  birth_date: string | null;
  sex: string | null;
  weight_lbs: string | number | null;

  public_summary: string | null;
  urgent_help_types?: string[];
  urgent_deadline_at?: string | null;
  public_need: string | null;
  external_listing_url: string | null;

  outcome_status: string | null;
  outcome_date: string | null;
  public_outcome_message: string | null;
  show_on_success_wall: boolean;

  active_help_offer_count: number;
  tag_pending: boolean;

  photo: {
    id: string;
    url: string;
    source: string | null;
    visibility: string | null;
  } | null;

  organization: Organization;
};

type ProfileResult =
  | { id: string; status: "loaded"; animal: PublicAnimal }
  | { id: string; status: "unavailable" | "failed" };

const urgentListPath = "/urgent-animals";
const localOrigin = "https://packoffive.invalid";

function getReturnUrl(value: string | null) {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020\u007f]/.test(value)) return null;
  try {
    const url = new URL(value, localOrigin);
    return url.origin === localOrigin && !url.pathname.startsWith("//") ? url : null;
  } catch {
    return null;
  }
}

export default function PublicAnimalPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const animalId = typeof params?.id === "string" ? params.id : "";
  const returnUrl = getReturnUrl(searchParams.get("returnTo"));
  const returnTo = returnUrl ? `${returnUrl.pathname}${returnUrl.search}${returnUrl.hash}` : null;
  const urgentReturn = returnUrl?.pathname === urgentListPath || returnUrl?.pathname === `${urgentListPath}/`;

  const [result, setResult] = useState<ProfileResult | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [canRequestRescueTag, setCanRequestRescueTag] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    async function loadAnimal() {
      try {
        const response = await fetch(`/api/public/animals/${encodeURIComponent(animalId)}`, { cache: "no-store", signal });
        if (signal.aborted) return;
        if (!response.ok) {
          setResult({ id: animalId, status: response.status === 404 || response.status === 410 ? "unavailable" : "failed" });
          return;
        }
        const data = await response.json();
        if (!signal.aborted) {
          setResult(data?.animal ? { id: animalId, status: "loaded", animal: data.animal } : { id: animalId, status: "failed" });
        }
      } catch {
        if (!signal.aborted) setResult({ id: animalId, status: "failed" });
      }
    }

    if (animalId) void loadAnimal();
    return () => controller.abort();
  }, [animalId, attempt]);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        setCanRequestRescueTag(
          Array.isArray(data.user?.availablePortals) &&
          data.user.availablePortals.includes("organization")
        );
      })
      .catch(() => setCanRequestRescueTag(false));
  }, []);

  if (animalId && result?.id !== animalId) {
    return <p role="status">Loading animal profile…</p>;
  }

  if (result?.status !== "loaded") {
    const canRetry = result?.status === "failed";
    return <section style={unavailablePanel} aria-labelledby="profile-unavailable">
      <h1 id="profile-unavailable" style={unavailableHeading}>{canRetry ? "Couldn’t load animal profile" : "Profile unavailable"}</h1>
      <p style={unavailableText}>
        {canRetry ? "The profile couldn’t be loaded right now. Try again in a moment." : "This animal’s public profile is not currently available."}
      </p>
      <div style={recoveryActions}>
        {canRetry ? <button type="button" onClick={() => { setResult(null); setAttempt(value => value + 1); }} style={retryButton}>Retry</button> : null}
        <a href={urgentReturn && returnTo ? returnTo : urgentListPath} style={canRetry ? secondaryButton : primaryButton}>
          {urgentReturn ? "Back to urgent shelter animals" : "Browse urgent shelter animals"}
        </a>
        <a href="/adoptable" style={secondaryButton}>Browse adoptable pets</a>
      </div>
    </section>;
  }

  const { animal } = result;
  const adopted =
    animal.outcome_status?.toLowerCase() === "adopted";

  const displayName =
    animal.name || "Animal";

  const organizationLocation = [
    animal.organization.city,
    animal.organization.state,
  ]
    .filter(Boolean)
    .join(", ");

  const age =
    calculateAge(animal.birth_date);

  return (
    <section
      style={{
        maxWidth: 980,
        margin: "0 auto",
      }}
    >
      {/* RETURN NAVIGATION */}

      {returnTo ? (
        <a
          href={returnTo}
          style={textLink}
        >
          ← Back
        </a>
      ) : (
        <a
          href={`/organizations/${encodeURIComponent(
            animal.organization.id
          )}/adoptable`}
          style={textLink}
        >
          ← More animals from {animal.organization.name}
        </a>
      )}

      {/* ADOPTED BANNER */}

      {adopted && (
        <div
          style={{
            marginTop: 18,
            background: "#EEF4F0",
            border: "1px solid #C9DDD1",
            borderRadius: 10,
            padding: 16,
            color: "#2F6F4E",
          }}
        >
          <strong
            style={{
              fontSize: 17,
            }}
          >
            Adopted
          </strong>

          {animal.outcome_date && (
            <div
              style={{
                fontSize: 12.5,
                marginTop: 3,
              }}
            >
              Adopted {formatDate(animal.outcome_date)}
            </div>
          )}

          {animal.public_outcome_message && (
            <p
              style={{
                margin: "8px 0 0",
                lineHeight: 1.55,
                color: "#3F684F",
              }}
            >
              {animal.public_outcome_message}
            </p>
          )}
        </div>
      )}

      {/* MAIN PROFILE */}

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "minmax(260px, 380px) minmax(0, 1fr)",
          gap: 28,
          marginTop: 20,
          alignItems: "start",
        }}
      >
        <div>
          {animal.photo?.url ? (
            <img
              src={animal.photo.url}
              alt={displayName}
              style={{
                width: "100%",
                aspectRatio: "4 / 3",
                objectFit: "cover",
                borderRadius: 12,
                border: "1px solid #E7E5E1",
                background: "#F2F2F0",
              }}
            />
          ) : (
            <div
              style={{
                width: "100%",
                aspectRatio: "4 / 3",
                display: "grid",
                placeItems: "center",
                borderRadius: 12,
                border: "1px solid #E7E5E1",
                background: "#F2F2F0",
                color: "#8A8782",
              }}
            >
              No public photo
            </div>
          )}
        </div>

        <div>
          <p
            style={{
              margin: 0,
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: ".08em",
              color: "#6B6862",
              textTransform: "uppercase",
            }}
          >
            {adopted
              ? "Success Story"
              : "Public Animal Profile"}
          </p>

          <h1
            style={{
              color: "#17233C",
              fontSize: 36,
              margin: "6px 0 8px",
            }}
          >
            {displayName}
          </h1>

          <p
            style={{
              margin: "0 0 15px",
              color: "#6B6862",
              fontSize: 15,
            }}
          >
            {[
              age,
              animal.breed_or_type || animal.species,
              animal.sex,
              animal.weight_lbs != null
                ? `${animal.weight_lbs} lb`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>

          <a
            href={`/organizations#org-${encodeURIComponent(
              animal.organization.id
            )}`}
            style={{
              color: "#C05621",
              textDecoration: "none",
              fontWeight: 700,
              fontSize: 13.5,
            }}
          >
            {animal.organization.name}
          </a>

          {organizationLocation && (
            <span
              style={{
                marginLeft: 6,
                color: "#6B6862",
                fontSize: 13,
              }}
            >
              · {organizationLocation}
            </span>
          )}

          {/* CURRENT NEED */}

          {!animal.outcome_status && isShelterExpressOrganization(animal.organization.type) && (
            <>
              <UrgentDeadline value={animal.urgent_deadline_at}/>
              <UrgentHelpNeeds value={animal.urgent_help_types} offerPath={`/pet/${encodeURIComponent(animal.id)}/help`}/>
            </>
          )}

          {!adopted && animal.public_need && (
            <div
              style={{
                marginTop: 20,
                background: "#FFF8F5",
                border: "1px solid #F0D3C9",
                borderRadius: 9,
                padding: 14,
              }}
            >
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 800,
                  color: "#A04B35",
                  textTransform: "uppercase",
                  letterSpacing: ".05em",
                  marginBottom: 5,
                }}
              >
                Current Need
              </div>

              <div
                style={{
                  color: "#3F3D39",
                  lineHeight: 1.55,
                }}
              >
                {animal.public_need}
              </div>
            </div>
          )}

          {/* PUBLIC SUMMARY */}

          {animal.public_summary && (
            <div
              style={{
                marginTop: 22,
              }}
            >
              <h2
                style={{
                  color: "#17233C",
                  fontSize: 18,
                  margin: "0 0 7px",
                }}
              >
                About {displayName}
              </h2>

              <p
                style={{
                  margin: 0,
                  color: "#4F4D49",
                  fontSize: 14,
                  lineHeight: 1.7,
                  whiteSpace: "pre-wrap",
                }}
              >
                {animal.public_summary}
              </p>
            </div>
          )}

          {/* ACTIONS */}

          {!adopted && animal.tag_pending ? (
            <div style={{marginTop:20,padding:14,background:"#EEF4F0",border:"1px solid #C9DDD1",borderRadius:9,color:"#2F6F4E",lineHeight:1.5}}>
              <strong>Rescue tag approved—transfer pending.</strong>
              <div style={{marginTop:4,fontSize:13}}>Additional foster, transport, medical, donation, or other help may still be offered.</div>
            </div>
          ) : null}

          {!adopted && (
            <div
              style={{
                display: "flex",
                gap: 9,
                flexWrap: "wrap",
                marginTop: 24,
              }}
            >
              {canRequestRescueTag && !animal.tag_pending ? (
                <a
                  href={`/pet/${encodeURIComponent(
                    animal.id
                  )}/help?type=tag_request`}
                  style={primaryButton}
                >
                  Request Rescue Tag
                </a>
              ) : null}

              <a
                href={`/pet/${encodeURIComponent(
                  animal.id
                )}/help?type=foster`}
                style={canRequestRescueTag && !animal.tag_pending ? secondaryButton : primaryButton}
              >
                Offer Foster / Other Help
              </a>

              {(!animal.outcome_status || animal.outcome_status === "active") &&
                (isRescueManagerOrganization(animal.organization.type) || isShelterExpressOrganization(animal.organization.type)) && (
                  <a href={`/pet/${encodeURIComponent(animal.id)}/pledge`} style={secondaryButton}>
                    Pledge a Donation
                  </a>
                )}

              {animal.external_listing_url && (
                <a
                  href={animal.external_listing_url}
                  target="_blank"
                  rel="noreferrer"
                  style={secondaryButton}
                >
                  Adoption Listing
                </a>
              )}
            </div>
          )}
          {!adopted && !animal.tag_pending && isShelterExpressOrganization(animal.organization.type) && !canRequestRescueTag && (
            <p style={{ marginTop: 12, fontSize: 14 }}>
              Only approved rescues signed in to Rescue Manager can request a tag.
            </p>
          )}
        </div>
      </div>

      {/* MANAGING ORGANIZATION */}

      <section
        style={{
          marginTop: 34,
          padding: 18,
          background: "#F7F7F5",
          border: "1px solid #E7E5E1",
          borderRadius: 10,
        }}
      >
        <p
          style={{
            margin: 0,
            fontSize: 11.5,
            color: "#6B6862",
            textTransform: "uppercase",
            letterSpacing: ".05em",
            fontWeight: 800,
          }}
        >
          Managing Organization
        </p>

        <h2
          style={{
            margin: "5px 0 5px",
            color: "#17233C",
            fontSize: 18,
          }}
        >
          {animal.organization.name}
        </h2>

        {organizationLocation && (
          <p
            style={{
              margin: "0 0 10px",
              color: "#6B6862",
              fontSize: 13,
            }}
          >
            {organizationLocation}
          </p>
        )}

        <div
          style={{
            display: "flex",
            gap: 12,
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <a
            href={`/organizations/${encodeURIComponent(
              animal.organization.id
            )}/adoptable`}
            style={textLink}
          >
            View Adoptable Pets
          </a>

          {animal.organization.website && (
            <a
              href={withProtocol(
                animal.organization.website
              )}
              target="_blank"
              rel="noreferrer"
              style={textLink}
            >
              Organization Website
            </a>
          )}
        </div>
      </section>
    </section>
  );
}

function calculateAge(
  birthDate: string | null
) {
  if (!birthDate) {
    return null;
  }

  const birth =
    new Date(birthDate);

  if (
    Number.isNaN(
      birth.getTime()
    )
  ) {
    return null;
  }

  const now =
    new Date();

  let years =
    now.getFullYear() -
    birth.getFullYear();

  if (
    now.getMonth() <
      birth.getMonth() ||
    (now.getMonth() ===
      birth.getMonth() &&
      now.getDate() <
        birth.getDate())
  ) {
    years--;
  }

  if (years >= 1) {
    return `${years} yr${
      years === 1 ? "" : "s"
    }`;
  }

  let months =
    (now.getFullYear() -
      birth.getFullYear()) *
      12 +
    now.getMonth() -
    birth.getMonth();

  if (
    now.getDate() <
    birth.getDate()
  ) {
    months--;
  }

  months =
    Math.max(months, 0);

  return months >= 1
    ? `${months} mo`
    : "Under 1 mo";
}

function formatDate(
  value: string
) {
  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return value;
  }

  return date.toLocaleDateString(
    [],
    {
      month: "long",
      day: "numeric",
      year: "numeric",
    }
  );
}

function withProtocol(
  value: string
) {
  return /^https?:\/\//i.test(
    value
  )
    ? value
    : `https://${value}`;
}

const unavailablePanel: React.CSSProperties = { maxWidth: 760, margin: "20px auto", padding: "0 16px" };
const unavailableHeading: React.CSSProperties = { color: "#17233C" };
const unavailableText: React.CSSProperties = { color: "#6B6862" };
const recoveryActions: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap" };

const primaryButton:
  React.CSSProperties = {
    display: "inline-block",
    background: "#17233C",
    color: "#fff",
    borderRadius: 8,
    padding: "10px 15px",
    textDecoration: "none",
    fontWeight: 700,
    fontSize: 13.5,
  };

const retryButton: React.CSSProperties = { ...primaryButton, border: "1px solid transparent", cursor: "pointer", fontFamily: "inherit" };

const secondaryButton:
  React.CSSProperties = {
    display: "inline-block",
    background: "#fff",
    color: "#17233C",
    border: "1px solid #D8D6D2",
    borderRadius: 8,
    padding: "10px 15px",
    textDecoration: "none",
    fontWeight: 700,
    fontSize: 13.5,
  };

const textLink:
  React.CSSProperties = {
    color: "#C05621",
    textDecoration: "none",
    fontWeight: 600,
    fontSize: 13,
  };
