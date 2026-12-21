"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useParams } from "next/navigation";

type Listing = { animalName: string; recipientName: string | null; organizationId: string };

export default function AnimalPledgePage() {
  const { id } = useParams<{ id: string }>();
  const [listing, setListing] = useState<Listing | null>(null);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [signIn, setSignIn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/pledges?animal=${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        setListing(body.listing);
      })
      .catch(error => { if (!controller.signal.aborted) setError(error.message || "Could not load this pledge page."); });
    return () => controller.abort();
  }, [id]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!listing || busy) return;
    const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
    if (!match) {
      setError("Enter a dollar amount with up to two decimal places.");
      return;
    }
    const amountCents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
    setBusy(true);
    setError("");
    setSignIn(false);
    try {
      const response = await fetch("/api/pledges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ animalId: id, organizationId: listing.organizationId, amountCents }),
      });
      const body = await response.json();
      if (response.status === 401) {
        setSignIn(true);
        return;
      }
      if (!response.ok) throw new Error(body.error);
      setSaved(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save your pledge.");
    } finally {
      setBusy(false);
    }
  }

  return <section style={{ maxWidth: 640, margin: "32px auto", padding: "0 20px", color: "#1E3A5F" }}>
    <a href={`/pet/${encodeURIComponent(id)}`}>← Back to animal profile</a>
    <h1>{listing ? `Pledge a donation for ${listing.animalName}` : "Pledge a donation"}</h1>
    {error && <p role="alert">{error}</p>}
    {!listing && !error && <p role="status">Loading pledge details…</p>}
    {saved ? <section>
      <p role="status">Your pledge is saved. Check My Pledges for its status and payment instructions when available.</p>
      <a href="/pledges">My Pledges</a>
    </section> : listing && <form onSubmit={submit} style={{ display: "grid", gap: 16, justifyItems: "start" }}>
      <p>{listing.recipientName
        ? `${listing.recipientName} will receive your pledge.`
        : "Your pledge will wait for a rescue to receive this animal and confirm payment instructions."} Payment happens separately through the receiving rescue.</p>
      <label style={{ display: "grid", gap: 6 }}>
        Pledge amount (USD)
        <input type="number" min="1" max="10000" step="0.01" required value={amount} onChange={event => setAmount(event.target.value)} />
      </label>
      <button type="submit" disabled={busy}>{busy ? "Saving…" : "Make pledge"}</button>
      {signIn && <p role="status"><a href={`/login?portal=pet-owner&next=${encodeURIComponent(`/pet/${encodeURIComponent(id)}/pledge`)}`}>Sign in</a> or <a href="/register?portal=pet-owner">create a Pack of Five account</a> to make a pledge.</p>}
    </form>}
  </section>;
}
