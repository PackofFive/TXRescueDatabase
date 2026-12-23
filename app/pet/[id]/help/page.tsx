"use client";

import { isUrgentHelpType } from "@/lib/urgent-help";

import { FormEvent, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { isShelterExpressOrganization } from "@/lib/organization-types";

type Animal = {
  id: string;
  name: string | null;
  tag_pending: boolean;
  organization: { name: string; type: string | null };
};

type Account = {
  orgName?: string | null;
  availablePortals?: string[];
};

const COLORS = {
  navy: "#213F67",
  coral: "#EB5A57",
  muted: "#4E6380",
  border: "#D9E2EC",
  mint: "#DDF2EA",
  pink: "#F7DDE3",
};

export default function OfferHelpPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const animalId = params?.id as string;
  const [animal, setAnimal] = useState<Animal | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [statusUrl, setStatusUrl] = useState("");
  const [statusEmailSent, setStatusEmailSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [accountChecked, setAccountChecked] = useState(false);
  const requestedType = searchParams.get("type");
  const initialType = isUrgentHelpType(requestedType) ? requestedType : "";
  const [offerType, setOfferType] = useState(initialType);
  const shelterAnimal = isShelterExpressOrganization(animal?.organization.type);
  const canRequestRescueTag = Boolean(account?.availablePortals?.includes("organization") && shelterAnimal && !animal?.tag_pending);

  useEffect(() => {
    if (!animalId) return;
    fetch(`/api/public/animals/${encodeURIComponent(animalId)}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "This animal profile is not available.");
        setAnimal(data.animal);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "This animal profile is not available."))
      .finally(() => setLoading(false));
  }, [animalId]);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => setAccount(data.user ?? null))
      .catch(() => setAccount(null))
      .finally(() => setAccountChecked(true));
  }, []);

  useEffect(() => {
    if (!accountChecked) return;
    if (requestedType === "tag_request" && canRequestRescueTag) {
      setOfferType("tag_request");
    } else if (offerType === "tag_request" && !canRequestRescueTag) {
      setOfferType("");
    }
  }, [accountChecked, canRequestRescueTag, requestedType, offerType]);

  useEffect(() => {
    if (!submitted || offerType !== "tag_request") return;
    const redirect = window.setTimeout(() => {
      window.location.assign("/portal/shelter-tags");
    }, 1800);
    return () => window.clearTimeout(redirect);
  }, [submitted, offerType]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    const form = new FormData(event.currentTarget);
    const response = await fetch(`/api/public/animals/${encodeURIComponent(animalId)}/offers`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offerType: form.get("offerType"),
        organizationName: form.get("organizationName"),
        contactName: form.get("contactName"),
        contactEmail: form.get("contactEmail"),
        contactPhone: form.get("contactPhone"),
        city: form.get("city"),
        postalCode: form.get("postalCode"),
        availability: form.get("availability"),
        householdInfo: form.get("householdInfo"),
        message: form.get("message"),
      }),
    });
    const data = await response.json().catch(() => ({}));
    setSubmitting(false);

    if (!response.ok) {
      setError(data.error || "Your offer could not be submitted. Please try again.");
      return;
    }
    if (typeof data.statusToken === "string") {
      const url = new URL("/offer-status", window.location.origin);
      url.hash = data.statusToken;
      setStatusUrl(url.toString());
      setStatusEmailSent(data.emailSent === true);
    }
    setSubmitted(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  if (loading) return <main style={page}><p>Loading…</p></main>;

  if (!animal) {
    return <main style={page}><h1 style={title}>Profile unavailable</h1><p style={body}>{error}</p><a href="/adoptable" style={link}>Browse animals</a></main>;
  }

  const name = animal.name || "this animal";
  const isTagRequest = offerType === "tag_request";

  if (submitted) {
    const tagWasSubmitted = offerType === "tag_request";
    return (
      <div style={page}>
        <section style={{ ...panel, background: COLORS.mint }}>
          <p style={eyebrow}>{tagWasSubmitted ? "Tag request sent" : "Offer sent"}</p>
          <h1 style={title}>{tagWasSubmitted ? `Your rescue tag request for ${name} was sent.` : `Thank you for offering to help ${name}.`}</h1>
          <p style={body}>{animal.organization.name} received your contact information and offer. Submitting an offer does not confirm placement or transfer custody; the organization will contact you about next steps.</p>
          {statusUrl && (
            <div style={label}>
              <a href={statusUrl} style={primaryLink}>Check your offer status</a>
              <label style={label}>Save this private link to check later
                <input value={statusUrl} type="text" readOnly style={input} onFocus={(event) => event.currentTarget.select()} />
              </label>
              <span style={fieldHelp}>
                {statusEmailSent ? "We emailed you this link. " : "We couldn’t email this link. Save it here. "}
                Anyone with the link can see the offer status. Keep it private.
              </span>
            </div>
          )}
          <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
            {tagWasSubmitted ? <a href="/portal/shelter-tags" style={primaryLink}>View Request in Shelter Tags</a> : null}
            <a href={`/pet/${encodeURIComponent(animalId)}`} style={tagWasSubmitted ? link : primaryLink}>Return to {name}&apos;s profile</a>
          </div>
          {tagWasSubmitted ? <p style={{...fieldHelp,margin:0}}>Taking you to Shelter Tags…</p> : null}
        </section>
      </div>
    );
  }

  return (
    <main style={page}>
      <a href={`/pet/${encodeURIComponent(animalId)}`} style={link}>← Back to {name}&apos;s profile</a>
      <p style={{ ...eyebrow, marginTop: 24 }}>{offerType === "tag_request" ? "Rescue tag request" : "Offer foster care or help"}</p>
      <h1 style={title}>{isTagRequest ? `Request a rescue tag for ${name}` : `How can you help ${name}?`}</h1>
      <p style={body}>{isTagRequest
        ? `Share your rescue contact and proposed pickup timing with ${animal.organization.name} so they can review your request.`
        : `Send your offer directly to ${animal.organization.name}. They will review it and contact you if it may be a good fit.`}</p>
      {animal.tag_pending?<div style={{padding:16,background:COLORS.mint,border:`1px solid ${COLORS.border}`,color:COLORS.navy,lineHeight:1.5}}><strong>Rescue tag approved.</strong> This animal is awaiting transfer to another rescue. Foster, transport, medical, donation, and other help may still be offered.</div>:null}

      <form onSubmit={submit} style={panel}>
        <label style={label}>How can you help? *
          <select name="offerType" required value={offerType} onChange={(event) => setOfferType(event.target.value)} style={input}>
            <option value="" disabled>Select one…</option>
            <option value="rescue_interest">General rescue placement inquiry</option>
            {canRequestRescueTag ? <option value="tag_request">Rescue tag request</option> : null}
            <option value="foster">Foster care</option>
            <option value="transport">Transportation</option>
            <option value="medical_support">Medical support</option>
            <option value="donation">Donation or supplies</option>
            <option value="other">Other help</option>
          </select>
        </label>
        {shelterAnimal && !isTagRequest && (
          <p style={{ ...fieldHelp, margin: 0 }}>
            Only approved rescues signed in to Rescue Manager can request a tag. Visitors can offer foster care, transport, or other help.
          </p>
        )}

        {["rescue_interest", "tag_request"].includes(offerType) ? (
          <label style={label}>Rescue organization name *
            <input name="organizationName" required readOnly={offerType === "tag_request"} defaultValue={offerType === "tag_request" ? account?.orgName ?? "" : ""} style={input} placeholder="Organization you are authorized to represent" />
            <span style={fieldHelp}>The shelter will verify your organization and authority before approving placement or a tag.</span>
          </label>
        ) : null}

        <div style={columns}>
          <label style={label}>{isTagRequest ? "Rescue contact name" : "Your name"} *<input name="contactName" required autoComplete="name" style={input} /></label>
          <label style={label}>{isTagRequest ? "Rescue contact email" : "Email"} *<input name="contactEmail" type="email" required autoComplete="email" style={input} /></label>
        </div>
        <div style={columns}>
          <label style={label}>{isTagRequest ? "Rescue contact phone" : "Phone"} *<input name="contactPhone" type="tel" required autoComplete="tel" style={input} /></label>
          <label style={label}>City<input name="city" autoComplete="address-level2" style={input} /></label>
        </div>
        <label style={label}>ZIP code<input name="postalCode" inputMode="numeric" autoComplete="postal-code" style={input} /></label>
        <label style={label}>
          {isTagRequest ? "Proposed pickup timing" : "When are you available?"}
          <textarea name="availability" rows={3} style={input} placeholder={isTagRequest ? "Share your earliest pickup date or time window, if known." : "Include dates, times, or how soon you can help."} />
        </label>
        {!isTagRequest && (
          <label style={label}>Household or relevant experience<textarea name="householdInfo" rows={3} style={input} placeholder="Optional details that may help the organization review your offer." /></label>
        )}
        <label style={label}>Message<textarea name="message" rows={4} style={input} placeholder={`Anything else ${animal.organization.name} should know?`} /></label>

        <div style={{ padding: 16, background: COLORS.pink, color: COLORS.navy, lineHeight: 1.5 }}>
          {isTagRequest
            ? `Your request goes privately to ${animal.organization.name}. The shelter must approve it. Custody changes after the rescue receives the animal and confirms the transfer.`
            : `Your information is sent privately to ${animal.organization.name}. An offer is not an approval, reservation, rescue tag, or transfer of custody.`}
        </div>
        {error ? <p role="alert" style={{ margin: 0, color: "#B63A2B", fontWeight: 700 }}>{error}</p> : null}
        <button type="submit" disabled={submitting} style={button}>{submitting ? "Sending…" : offerType === "tag_request" ? "Send Rescue Tag Request" : "Send Offer to Help"}</button>
      </form>
    </main>
  );
}

const page: React.CSSProperties = { width: "100%", maxWidth: 820, margin: "0 auto", padding: "24px 16px 56px", boxSizing: "border-box" };
const eyebrow: React.CSSProperties = { margin: "0 0 8px", color: COLORS.coral, fontSize: 13, fontWeight: 800, letterSpacing: ".1em", textTransform: "uppercase" };
const title: React.CSSProperties = { margin: "0 0 10px", color: COLORS.navy, fontSize: "clamp(32px, 7vw, 52px)", lineHeight: 1.05 };
const body: React.CSSProperties = { maxWidth: 700, color: COLORS.muted, fontSize: 18, lineHeight: 1.55 };
const panel: React.CSSProperties = { display: "grid", gap: 17, marginTop: 24, padding: "clamp(18px, 4vw, 28px)", border: `1px solid ${COLORS.border}`, background: "#fff" };
const columns: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 16 };
const label: React.CSSProperties = { display: "grid", gap: 7, color: COLORS.navy, fontWeight: 800 };
const input: React.CSSProperties = { width: "100%", boxSizing: "border-box", padding: "12px 13px", border: `1px solid ${COLORS.border}`, background: "#fff", color: COLORS.navy, font: "inherit" };
const fieldHelp: React.CSSProperties = { color: COLORS.muted, fontSize: 13, fontWeight: 500, lineHeight: 1.45 };
const button: React.CSSProperties = { justifySelf: "start", padding: "13px 20px", border: 0, background: COLORS.navy, color: "#fff", font: "inherit", fontWeight: 800, cursor: "pointer" };
const link: React.CSSProperties = { color: COLORS.navy, fontWeight: 800, textDecoration: "underline" };
const primaryLink: React.CSSProperties = { ...button, display: "inline-block", textDecoration: "none", marginTop: 6 };
