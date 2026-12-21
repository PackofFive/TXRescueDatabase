"use client";

import { useEffect, useState, type FormEvent } from "react";

type Status = "awaiting_recipient" | "pledged" | "payment_requested" | "received" | "cancelled";
type Pledge = {
  id: string;
  animal_name: string;
  amount_cents: number;
  status: Status;
  recipient_name?: string | null;
  donor_email?: string;
  payment_instructions: string | null;
};

const statusLabels: Record<Status, string> = {
  awaiting_recipient: "Awaiting receiving rescue",
  pledged: "Pledged",
  payment_requested: "Payment requested",
  received: "Received",
  cancelled: "Cancelled",
};
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export default function PledgeList({ recipient = false }: { recipient?: boolean }) {
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const endpoint = recipient ? "/api/pledges?view=recipient" : "/api/pledges";

  async function load(signal?: AbortSignal) {
    const response = await fetch(endpoint, { signal, cache: "no-store" });
    const body = await response.json();
    if (response.status === 401) {
      setNeedsSignIn(true);
      return;
    }
    if (!response.ok) throw new Error(body.error || "Could not load pledges.");
    setPledges(body.pledges);
  }

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [endpoint]);

  async function update(id: string, action: string, paymentInstructions?: FormDataEntryValue | null) {
    if (busy) return;
    setBusy(id);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/pledges", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, action, paymentInstructions }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setMessage("Pledge updated.");
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not update this pledge.");
    } finally {
      setBusy(null);
    }
  }

  function requestPayment(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    void update(id, "request_payment", new FormData(event.currentTarget).get("instructions"));
  }

  return <section style={{ maxWidth: 800, margin: "24px auto", padding: "0 16px", color: "#1E3A5F" }}>
    <h1>{recipient ? "Donation Pledges" : "My Pledges"}</h1>
    {recipient && <p>Share your rescue’s payment instructions here. Record receipt after the full pledged amount arrives.</p>}
    {loading && <p role="status">Loading pledges…</p>}
    {needsSignIn && <p><a href="/login?portal=pet-owner&next=%2Fpledges">Sign in</a> to see your pledges.</p>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!loading && !needsSignIn && !error && pledges.length === 0 && <p>No pledges yet.</p>}
    {pledges.map(pledge => <article key={pledge.id} style={{ border: "1px solid #DCE4EC", padding: 16, marginBottom: 12, overflowWrap: "anywhere" }}>
      <h2>{pledge.animal_name}</h2>
      <p>{currency.format(pledge.amount_cents / 100)} · {statusLabels[pledge.status]}</p>
      {pledge.recipient_name && <p>Receiving rescue: {pledge.recipient_name}</p>}
      {recipient && pledge.donor_email && <p>Donor: {pledge.donor_email}</p>}
      {pledge.payment_instructions && pledge.status !== "cancelled" && <p style={{ whiteSpace: "pre-wrap" }}>{pledge.payment_instructions}</p>}
      {recipient && (pledge.status === "pledged" || pledge.status === "awaiting_recipient") && <form onSubmit={event => requestPayment(event, pledge.id)}>
        <label style={{ display: "grid", gap: 6, marginBottom: 8 }}>
          Payment instructions
          <textarea name="instructions" required maxLength={1000} rows={3} />
        </label>
        <button disabled={busy !== null}>Request payment</button>
      </form>}
      {recipient && pledge.status === "payment_requested" && <button disabled={busy !== null} onClick={() => {
        if (window.confirm("Record that your rescue received the full pledged amount?")) void update(pledge.id, "record_receipt");
      }}>Record payment received</button>}
      {!recipient && !["received", "cancelled"].includes(pledge.status) && <button disabled={busy !== null} onClick={() => {
        if (window.confirm("Cancel this pledge?")) void update(pledge.id, "cancel");
      }}>Cancel pledge</button>}
    </article>)}
  </section>;
}
