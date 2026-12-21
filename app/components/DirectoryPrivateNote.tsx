"use client";

import { FormEvent, useEffect, useState } from "react";

type Note = { note: string; revision: number };
const notes = {
  rescue: { endpoint: "/api/rescue/directory-notes", title: "Private rescue note", label: "Private rescue directory note", visibility: "Visible to owners and administrators of your rescue." },
  carePartner: { endpoint: "/api/care-partner/directory-notes", title: "Private Care Partner note", label: "Private Care Partner directory note", visibility: "Visible to owners and administrators of your Care Partner organization." },
  volunteer: { endpoint: "/api/volunteer/directory-notes", title: "Private volunteer note", label: "Private volunteer directory note", visibility: "Only you can see this note." },
  petOwner: { endpoint: "/api/pet-owner/directory-notes", title: "Private pet owner note", label: "Private pet owner directory note", visibility: "Only you can see this note." },
};

export default function DirectoryPrivateNote({
  organizationId, kind,
}: { organizationId: string; kind: keyof typeof notes }) {
  const { endpoint, title, label, visibility } = notes[kind];
  const [record, setRecord] = useState<Note | null>(null);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const request = new AbortController();
    fetch(`${endpoint}?organizationId=${encodeURIComponent(organizationId)}`, {
      cache: "no-store",
      signal: request.signal,
    }).then(async (response) => {
      if (!response.ok) return;
      const body = await response.json();
      if (!request.signal.aborted) setRecord(body.record);
    }).catch(() => {
      // Keep the public listing usable if the private note cannot load.
    });
    return () => request.abort();
  }, [endpoint, organizationId]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!record || saving) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId, note: draft.trim(), revision: record.revision }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "The note could not be saved.");
      setRecord(body.record);
      setEditing(false);
      setMessage("Private note saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The note could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  if (!record) return null;

  return (
    <section aria-label={label} onKeyDown={(event) => event.stopPropagation()}
      style={{ marginTop: 16, padding: 14, border: "1px solid #DCE4EC", background: "#E1F3EC" }}>
      <h3 style={{ margin: "0 0 8px" }}>{title}</h3>
      <p>{visibility}</p>
      {editing ? (
        <form onSubmit={save}>
          <label style={{ display: "grid", gap: 6 }}>
            Note for this organization
            <textarea rows={4} maxLength={5000} value={draft} onChange={(event) => setDraft(event.target.value)}
              disabled={saving} style={{ width: "100%", boxSizing: "border-box", font: "inherit" }} />
          </label>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button type="submit" disabled={saving || draft.trim() === record.note}>Save private note</button>
            <button type="button" disabled={saving} onClick={() => { setEditing(false); setError(""); }}>Cancel</button>
          </div>
        </form>
      ) : (
        <>
          {record.note && <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{record.note}</p>}
          <button type="button" onClick={() => { setDraft(record.note); setEditing(true); setMessage(""); }}>
            {record.note ? "Edit private note" : "Add private note"}
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
