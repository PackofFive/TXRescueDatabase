"use client";

import { useEffect, useState, type FormEvent } from "react";

type Status = "awaiting_recipient" | "pledged" | "payment_requested" | "received" | "cancelled" | "unfulfilled";
type Pledge = {
  id: string;
  animal_name: string;
  amount_cents: number;
  status: Status;
  recipient_name?: string | null;
  donor_email?: string;
  payment_instructions: string | null;
  payment_due_at: string | null;
  reminder_due?: boolean;
  can_confirm_unfulfilled?: boolean;
  counts_toward_restriction?: boolean;
};
type FollowThrough = {
  unfulfilled_count: number;
  review: { status: "pending" | "approved" | "declined"; decision_note: string | null } | null;
};

const statusLabels: Record<Status, string> = {
  awaiting_recipient: "Awaiting receiving rescue",
  pledged: "Pledged",
  payment_requested: "Payment requested",
  received: "Received",
  cancelled: "Cancelled",
  unfulfilled: "Unfulfilled",
};
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export default function PledgeList({ recipient = false }: { recipient?: boolean }) {
  const [pledges, setPledges] = useState<Pledge[]>([]);
  const [loading, setLoading] = useState(true);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [followThrough, setFollowThrough] = useState<FollowThrough | null>(null);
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
    setFollowThrough(body.followThrough ?? null);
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

  function requestPayment(event: FormEvent<HTMLFormElement>, id: string, editing: boolean) {
    event.preventDefault();
    if (editing && !window.confirm("Update the instructions and restart the donor's 14-day payment window?")) return;
    void update(id, editing ? "edit_instructions" : "request_payment", new FormData(event.currentTarget).get("instructions"));
  }

  async function requestReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const reason = new FormData(event.currentTarget).get("reason");
    setBusy("review");
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/pledges/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setMessage("Your pledge restriction review was requested.");
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not request a review.");
    } finally {
      setBusy(null);
    }
  }

  return <section style={{ maxWidth: 800, margin: "24px auto", padding: "0 16px", color: "#1E3A5F" }}>
    <h1>{recipient ? "Donation Pledges" : "My Pledges"}</h1>
    {recipient && <p>Share your rescue’s payment instructions here. Record receipt after the full pledged amount arrives.</p>}
    {loading && <p role="status">Loading pledges…</p>}
    {needsSignIn && <p><a href="/login?portal=pet-owner&next=%2Fpledges">Sign in</a> to see your pledges.</p>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {followThrough && followThrough.unfulfilled_count >= 2 && <section>
      <h2>New pledges paused</h2>
      <p>{followThrough.unfulfilled_count} confirmed unfulfilled pledges count toward this restriction in the past six months. Contact the receiving rescue for payment questions.</p>
      {followThrough.review?.status === "pending" ? <p role="status">Your review request is pending.</p> :
        <form onSubmit={requestReview}>
          <label style={{ display: "grid", gap: 6 }}>
            Why should we review your pledge restriction?
            <textarea name="reason" minLength={10} maxLength={2000} required rows={3} />
          </label>
          <button disabled={busy !== null}>Request review</button>
        </form>}
    </section>}
    {followThrough?.review?.decision_note && <p>Latest review decision: {followThrough.review.status === "approved" ? "Restriction lifted." : "Review declined."} {followThrough.review.decision_note}</p>}
    {!loading && !needsSignIn && !error && pledges.length === 0 && <p>No pledges yet.</p>}
    {pledges.map(pledge => <article key={pledge.id} style={{ border: "1px solid #DCE4EC", padding: 16, marginBottom: 12, overflowWrap: "anywhere" }}>
      <h2>{pledge.animal_name}</h2>
      <p>{currency.format(pledge.amount_cents / 100)} · {statusLabels[pledge.status]}</p>
      {pledge.recipient_name && <p>Receiving rescue: {pledge.recipient_name}</p>}
      {recipient && pledge.donor_email && <p>Donor: {pledge.donor_email}</p>}
      {pledge.payment_instructions && pledge.status !== "cancelled" && <p style={{ whiteSpace: "pre-wrap" }}>{pledge.payment_instructions}</p>}
      {pledge.payment_due_at && ["payment_requested", "unfulfilled"].includes(pledge.status) &&
        <p>Payment due {new Date(pledge.payment_due_at).toLocaleString()}</p>}
      {pledge.reminder_due && <p role="status"><strong>Payment reminder.</strong> Your pledge is due within the next seven days. Use the receiving rescue’s instructions above.</p>}
      {pledge.counts_toward_restriction && <p>This pledge counts toward your pledge restriction for six months from the date the rescue confirmed it was unfulfilled.</p>}
      {recipient && ["pledged", "awaiting_recipient", "payment_requested"].includes(pledge.status) && <form onSubmit={event => requestPayment(event, pledge.id, pledge.status === "payment_requested")}>
        <label style={{ display: "grid", gap: 6, marginBottom: 8 }}>
          Payment instructions
          <textarea name="instructions" required maxLength={1000} rows={3} defaultValue={pledge.payment_instructions ?? ""} />
        </label>
        <button disabled={busy !== null}>{pledge.status === "payment_requested" ? "Update instructions and restart deadline" : "Request payment"}</button>
      </form>}
      {recipient && ["payment_requested", "unfulfilled"].includes(pledge.status) && <button disabled={busy !== null} onClick={() => {
        if (window.confirm("Record that your rescue received the full pledged amount?")) void update(pledge.id, "record_receipt");
      }}>Record payment received</button>}
      {recipient && pledge.can_confirm_unfulfilled && <button disabled={busy !== null} onClick={() => {
        if (window.confirm("Confirm the payment deadline has passed and no payment arrived. Leave it open if payment is partial or disputed.")) {
          void update(pledge.id, "confirm_unfulfilled");
        }
      }}>Confirm unfulfilled pledge</button>}
      {!recipient && ["awaiting_recipient", "pledged"].includes(pledge.status) && <button disabled={busy !== null} onClick={() => {
        if (window.confirm("Cancel this pledge?")) void update(pledge.id, "cancel");
      }}>Cancel pledge</button>}
    </article>)}
  </section>;
}
