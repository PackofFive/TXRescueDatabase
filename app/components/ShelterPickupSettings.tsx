"use client";

import { useState, type FormEvent } from "react";
import type { ShelterPickupContact } from "@/lib/shelter-pickup-contact";

export default function ShelterPickupSettings({ contact, canEdit }: {
  contact: ShelterPickupContact;
  canEdit: boolean;
}) {
  const [email, setEmail] = useState(contact.email ?? "");
  const [bookingUrl, setBookingUrl] = useState(contact.bookingUrl ?? "");
  const [instructions, setInstructions] = useState(contact.instructions ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/org-profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save_shelter_pickup", email, bookingUrl, instructions }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Pickup details could not be saved.");
      setMessage("Pickup details saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Pickup details could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby="shelter-pickup-settings" style={panel}>
      <h2 id="shelter-pickup-settings" style={{ margin: 0, color: "#1E3A5F" }}>Rescue pickup</h2>
      <p>Approved rescues see these details in their tag and approval email. Leave the pickup email blank to use your shelter’s public email.</p>
      <form onSubmit={save} style={{ display: "grid", gap: 12 }}>
        <label style={label}>Pickup email
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} readOnly={!canEdit} maxLength={254} style={field} />
        </label>
        <label style={label}>Pickup booking link
          <input type="url" value={bookingUrl} onChange={(event) => setBookingUrl(event.target.value)} readOnly={!canEdit} maxLength={2048} placeholder="https://" style={field} />
        </label>
        <label style={label}>Pickup instructions
          <textarea rows={3} value={instructions} onChange={(event) => setInstructions(event.target.value)} readOnly={!canEdit} maxLength={1000} style={field} />
        </label>
        {canEdit && <button type="submit" disabled={saving} style={button}>{saving ? "Saving…" : "Save pickup details"}</button>}
        {message && <p role="status" style={{ margin: 0 }}>{message}</p>}
        {error && <p role="alert" style={{ margin: 0, color: "#A9362B" }}>{error}</p>}
      </form>
    </section>
  );
}

const panel = { margin: "16px 0", padding: 20, border: "1px solid #DCE4EC", background: "#FFFFFF", color: "#4A5D75" };
const label = { display: "grid", gap: 6, color: "#1E3A5F" };
const field = { width: "100%", minWidth: 0, padding: "10px 12px", border: "1px solid #DCE4EC", borderRadius: 6, font: "inherit", color: "#1E3A5F" };
const button = { justifySelf: "start", padding: "10px 15px", font: "inherit", border: 0, borderRadius: 6, color: "#FFFFFF", background: "#1E3A5F" };
