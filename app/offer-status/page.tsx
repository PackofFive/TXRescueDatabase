"use client";

import { useEffect, useState } from "react";

const statusLabels: Record<string, string> = {
  new: "Received",
  reviewing: "Under review",
  contacted: "Shelter marked as contacted",
  accepted: "Shelter is moving forward",
  declined: "Declined",
  closed: "Closed",
  help_completed: "Help completed",
  closed_after_transfer: "Closed after transfer to a rescue",
  listing_resolved: "Listing resolved",
};

export default function OfferStatusPage() {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    async function loadStatus() {
      try {
        const response = await fetch("/api/public/offer-status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: window.location.hash.slice(1) }),
          cache: "no-store",
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setStatus(statusLabels[data.status] ?? "Status unavailable");
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "Offer status could not be loaded.");
        }
      }
    }
    void loadStatus();
    return () => controller.abort();
  }, []);

  return (
    <section style={{ maxWidth: 680, margin: "0 auto", padding: "32px 16px", color: "#213F67" }}>
      <h1>Offer status</h1>
      {error ? <p role="alert">{error}</p> : <p role="status">{status ?? "Loading offer status…"}</p>}
      {status && <p>Keep this link private. Anyone with the link can see this status.</p>}
      <a href="/urgent-animals">Browse urgent shelter animals</a>
    </section>
  );
}
