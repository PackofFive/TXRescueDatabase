"use client";

import { useEffect, useState, type FormEvent } from "react";

type Review = {
  id: string;
  email: string;
  reason: string;
  requested_at: string;
  unfulfilled_count: number;
  counted_pledges: { animal_name: string; rescue_name: string; confirmed_at: string }[];
};

export default function PledgeReviewsPage() {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/pledges/review", { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        setReviews(body.reviews);
      })
      .catch(reason => { if (!controller.signal.aborted) setError(reason.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  async function resolve(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch("/api/pledges/review", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, decision: fields.get("decision"), note: fields.get("note") }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setReviews(current => current.filter(review => review.id !== id));
      setMessage("Review decision saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save the review decision.");
    } finally {
      setBusy(false);
    }
  }

  return <section style={{ maxWidth: 800 }}>
    <h1>Pledge Restriction Reviews</h1>
    <p>Review pledge access here. Refer payment disputes to the receiving rescue.</p>
    {loading && <p role="status">Loading reviews…</p>}
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {!loading && !error && reviews.length === 0 && <p>No pending reviews.</p>}
    {reviews.map(review => <article key={review.id} style={{ border: "1px solid #DCE4EC", padding: 16, marginBottom: 16, overflowWrap: "anywhere" }}>
      <h2>{review.email}</h2>
      <p>Requested {new Date(review.requested_at).toLocaleString()} · {review.unfulfilled_count} counted pledges</p>
      <p style={{ whiteSpace: "pre-wrap" }}>{review.reason}</p>
      {review.counted_pledges.length > 0 && <ul>{review.counted_pledges.map((pledge, index) =>
        <li key={`${pledge.confirmed_at}-${index}`}>{pledge.animal_name} · {pledge.rescue_name} · {new Date(pledge.confirmed_at).toLocaleDateString()}</li>
      )}</ul>}
      <form onSubmit={event => resolve(event, review.id)} style={{ display: "grid", gap: 10, justifyItems: "start" }}>
        <label>Decision <select name="decision" defaultValue="" required>
          <option value="" disabled>Select a decision</option>
          <option value="approved">Lift restriction and clear prior counts</option>
          <option value="declined">Decline review</option>
        </select></label>
        <label style={{ display: "grid", gap: 6, width: "100%" }}>Explanation visible to the donor
          <textarea name="note" minLength={10} maxLength={2000} required rows={3} />
        </label>
        <button disabled={busy}>Save decision</button>
      </form>
    </article>)}
  </section>;
}
