"use client";

import { useEffect, useState } from "react";

type PartnerNote = {
  relationship_status: string;
  private_notes: string | null;
  next_review_at: string | null;
  archived: boolean;
};

export default function DirectoryShelterPartnerNote({ organizationId }: { organizationId: string }) {
  const [note, setNote] = useState<PartnerNote | null>(null);

  useEffect(() => {
    const request = new AbortController();
    fetch(`/api/shelter-express/partners/directory?organizationId=${encodeURIComponent(organizationId)}`, {
      cache: "no-store",
      signal: request.signal,
    }).then(async (response) => {
      if (!response.ok) return;
      const data = await response.json();
      if (!request.signal.aborted) setNote(data.note ?? null);
    }).catch(() => {
      // The public listing is available when the private view cannot be loaded.
    });
    return () => request.abort();
  }, [organizationId]);

  if (!note) return null;
  const status = note.relationship_status.replaceAll("_", " ");

  return (
    <section aria-label="Private shelter partner record" style={{ marginTop: 16, padding: 14, border: "1px solid #DCE4EC", background: "#E1F3EC" }}>
      <h3 style={{ margin: "0 0 8px" }}>Private shelter partner record</h3>
      <p style={{ margin: "0 0 8px" }}>Status: {status}{note.archived ? " · Archived" : ""}</p>
      {note.next_review_at && <p style={{ margin: "0 0 8px" }}>Next review: {note.next_review_at}</p>}
      {note.private_notes && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{note.private_notes}</p>}
      <a href="/shelter-express/partners" onClick={(event) => event.stopPropagation()}>Manage rescue partners</a>
    </section>
  );
}
