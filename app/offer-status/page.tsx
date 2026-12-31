"use client";

import { useEffect, useState } from "react";

const statusLabels: Record<string, string> = {
  new: "Received",
  reviewing: "Under review",
  contacted: "Shelter marked as contacted",
  accepted: "Shelter is moving forward",
  declined: "Declined",
  closed: "Closed",
  closed_without_completion: "Closed without completion",
  help_completed: "Help completed",
  closed_after_transfer: "Closed after transfer to a rescue",
  listing_resolved: "Listing resolved",
  withdrawn_by_visitor: "Withdrawn by visitor",
};

export default function OfferStatusPage() {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [canWithdraw, setCanWithdraw] = useState(false);
  const [handoff, setHandoff] = useState<{ instructions: string; emailHref: string | null } | null>(null);
  const [working, setWorking] = useState(false);
  const [sent, setSent] = useState(false);
  const [actionError, setActionError] = useState("");

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("withdraw") === "1") {
      setConfirming(true);
      return;
    }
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
        setCanWithdraw(data.canWithdraw === true);
        setHandoff(data.handoff ?? null);
      } catch (reason) {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error ? reason.message : "Offer status could not be loaded.");
        }
      }
    }
    void loadStatus();
    return () => controller.abort();
  }, []);

  async function withdraw(action: "request" | "confirm") {
    setWorking(true);
    setActionError("");
    try {
      const response = await fetch("/api/public/offer-status/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, token: window.location.hash.slice(1) }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (action === "request" && response.status === 409) setCanWithdraw(false);
        throw new Error(data.error);
      }
      if (action === "request") setSent(true);
      else setStatus(statusLabels.withdrawn_by_visitor);
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : "Please try again.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <section style={{ maxWidth: 680, margin: "0 auto", padding: "32px 16px", color: "#213F67" }}>
      <h1>{confirming ? "Withdraw your offer" : "Offer status"}</h1>
      {error && <p role="alert">{error}</p>}
      {!error && (!confirming || status) && <p role="status">{status ?? "Loading offer status…"}</p>}
      {!confirming && handoff && <section aria-label="Coordinate with the shelter">
        <p>{handoff.instructions}</p>
        {handoff.emailHref && <p><a href={handoff.emailHref}>Email the shelter</a></p>}
      </section>}
      {!confirming && status && <p>Keep this link private. Anyone with the link can see this status.</p>}
      {confirming && !status && <p>Confirm to close your offer and notify the shelter.</p>}
      {actionError && <p role="alert">{actionError}</p>}
      {sent && <p role="status">Check the email you used for your offer. Your offer stays open until you confirm.</p>}
      {confirming && !status && <p><button type="button" disabled={working} onClick={() => void withdraw("confirm")}>
        {working ? "Confirming…" : "Confirm withdrawal"}
      </button></p>}
      {!confirming && canWithdraw && !sent && <p><button type="button" disabled={working} onClick={() => void withdraw("request")}>
        {working ? "Sending…" : "Withdraw my offer"}
      </button></p>}
      <a href="/urgent-animals">Browse urgent shelter animals</a>
    </section>
  );
}
